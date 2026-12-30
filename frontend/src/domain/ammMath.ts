import { BPS, DEFAULT_DEADLINE_SECONDS, DEFAULT_TOLERANCE_BPS, MAX_RAW, UINT256_MAX } from "./constants.js";
import { checkSnapshot } from "./context.js";
import { invalid, ok } from "./errors.js";
import type { Result } from "./errors.js";
import type { AddQuote, PoolSnapshot, RemoveQuote, SwapQuote } from "./models.js";
import type { Address, Bps, Raw } from "./types.js";
import { isUint, operationAmount, tolerance } from "./validation.js";

export type SwapPreview = SwapQuote & Readonly<{
  projected: Pick<PoolSnapshot, "reserveA" | "reserveB" | "totalShares">;
}>;

function provenance(pool: PoolSnapshot) {
  return {
    context: { ...pool.context }, block: { ...pool.block }, poolAddress: pool.poolAddress,
    source: pool.physical ? "local" : "indicative",
  } as const;
}

export function funded(pool: PoolSnapshot): Result<PoolSnapshot> {
  const state = checkSnapshot(pool);
  if (!state.ok) return state;
  return pool.totalShares === 0n ? invalid("pool", "EmptyPool") : state;
}

export function quoteExactIn(pool: PoolSnapshot, tokenIn: Address, amountIn: Raw): Result<SwapPreview> {
  const state = funded(pool);
  if (!state.ok) return state;
  if (tokenIn !== pool.tokenA && tokenIn !== pool.tokenB) return invalid("tokenIn", "UnsupportedToken");
  const input = operationAmount(amountIn);
  if (!input.ok) return input;
  const forward = tokenIn === pool.tokenA;
  const x = forward ? pool.reserveA : pool.reserveB;
  const y = forward ? pool.reserveB : pool.reserveA;
  if (amountIn > MAX_RAW - x) return invalid("amountIn", "LimitExceeded");

  // Keep the effective input scaled until the single floor division.
  const feeNumerator = 3n * amountIn;
  const scaled = 1000n * amountIn - feeNumerator;
  const denominator = 1000n * x + scaled;
  const amountOut = scaled * y / denominator;
  if (amountOut === 0n) return invalid("amountOut", "ZeroOutput");
  if (amountOut >= y) return invalid("amountOut", "InvalidPoolState");
  return ok({
    ...provenance(pool), kind: "swap", tokenIn, amountIn,
    tokenOut: forward ? pool.tokenB : pool.tokenA, amountOut,
    // Continuous raw input fee and size-only impact, independent of output rounding.
    fee: { numerator: feeNumerator, denominator: 1000n },
    impact: { numerator: scaled, denominator },
    projected: {
      reserveA: forward ? x + amountIn : y - amountOut,
      reserveB: forward ? y - amountOut : x + amountIn,
      totalShares: pool.totalShares,
    },
  });
}

export function isqrt(n: bigint): Result<bigint> {
  if (typeof n !== "bigint") return invalid("radicand", "InvalidType");
  if (n < 0n) return invalid("radicand", "InvalidAmount");
  // Maintain lo² <= n < hi². Adjacent endpoints prove lo is the floor root.
  let lo = 0n;
  let hi = n + 1n;
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n;
    if (mid * mid <= n) lo = mid;
    else hi = mid;
  }
  return ok(lo);
}

// Called with validated positive reserves and a positive A amount within headroom.
function requiredB(pool: PoolSnapshot, a: Raw): Result<Raw> {
  const b = (a * pool.reserveB + pool.reserveA - 1n) / pool.reserveA;
  return b <= MAX_RAW - pool.reserveB ? ok(b) : invalid("amountB", "LimitExceeded");
}

export function canonicalB(pool: PoolSnapshot, a: Raw): Result<Raw> {
  const state = funded(pool);
  if (!state.ok) return state;
  const input = operationAmount(a);
  if (!input.ok) return input;
  if (a > MAX_RAW - pool.reserveA) return invalid("amountA", "LimitExceeded");
  return requiredB(pool, a);
}

export function previewAdd(pool: PoolSnapshot, amountA: Raw, amountB: Raw): Result<AddQuote> {
  const state = checkSnapshot(pool);
  if (!state.ok) return state;
  for (const value of [amountA, amountB]) {
    const amount = operationAmount(value);
    if (!amount.ok) return amount;
  }
  const { reserveA, reserveB, totalShares } = pool;
  if (amountA > MAX_RAW - reserveA || amountB > MAX_RAW - reserveB)
    return invalid("reserves", "LimitExceeded");

  let shares: Raw;
  if (totalShares === 0n) {
    const initial = isqrt(amountA * amountB);
    if (!initial.ok) return initial;
    shares = initial.value;
  } else {
    const required = requiredB(pool, amountA);
    if (!required.ok) return required;
    if (amountB !== required.value) return invalid("amountB", "InvalidRatio");
    const fromA = amountA * totalShares / reserveA;
    const fromB = amountB * totalShares / reserveB;
    shares = fromA < fromB ? fromA : fromB;
  }
  if (shares === 0n) return invalid("shares", "ZeroOutput");
  if (shares > MAX_RAW - totalShares) return invalid("shares", "LimitExceeded");
  return ok({ ...provenance(pool), kind: "add", amountA, amountB, shares });
}

export function previewRemove(pool: PoolSnapshot, shares: Raw): Result<RemoveQuote> {
  const state = funded(pool);
  if (!state.ok) return state;
  const amount = operationAmount(shares);
  if (!amount.ok) return amount;
  if (shares > pool.totalShares) return invalid("shares", "InsufficientShares");
  const amountA = shares * pool.reserveA / pool.totalShares;
  const amountB = shares * pool.reserveB / pool.totalShares;
  if (amountA === 0n || amountB === 0n) return invalid("withdrawal", "ZeroOutput");
  return ok({ ...provenance(pool), kind: "remove", amountA, amountB, shares });
}

export function minBound(value: Raw, bps: Bps = DEFAULT_TOLERANCE_BPS): Result<Raw> {
  const amount = operationAmount(value);
  if (!amount.ok) return amount;
  const checked = tolerance(bps);
  if (!checked.ok) return checked;
  const minimum = value * (BPS - bps) / BPS;
  return minimum > 0n ? ok(minimum) : invalid("minimum", "ZeroOutput");
}

export function deadline(timestamp: bigint, duration: bigint = DEFAULT_DEADLINE_SECONDS): Result<bigint> {
  if (!isUint(timestamp) || !isUint(duration) || duration === 0n || duration > UINT256_MAX - timestamp)
    return invalid("deadline", "InvalidDeadline");
  return ok(timestamp + duration);
}

export function checkDeadline(currentTimestamp: bigint, expiresAt: bigint): Result<void> {
  if (!isUint(currentTimestamp) || !isUint(expiresAt) || currentTimestamp > expiresAt)
    return invalid("deadline", "InvalidDeadline");
  return ok(undefined);
}
