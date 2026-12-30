import { funded, quoteExactIn } from "./ammMath.js";
import { TOKEN_UNIT } from "./constants.js";
import { checkPosition } from "./context.js";
import { invalid, ok } from "./errors.js";
import type { Result } from "./errors.js";
import type { PoolSnapshot, Position, PositionClaims, Price, SwapEstimate } from "./models.js";
import type { Address, Rational, Raw } from "./types.js";
import { rational } from "./validation.js";

// Both assets have 18 decimals. Price is output tokens per input token.
export function price(pool: PoolSnapshot, tokenIn: Address): Result<Price> {
  const state = funded(pool);
  if (!state.ok) return state;
  if (tokenIn !== pool.tokenA && tokenIn !== pool.tokenB) return invalid("tokenIn", "UnsupportedToken");
  const forward = tokenIn === pool.tokenA;
  return ok({
    tokenIn, tokenOut: forward ? pool.tokenB : pool.tokenA,
    numerator: forward ? pool.reserveB : pool.reserveA,
    denominator: forward ? pool.reserveA : pool.reserveB,
  });
}

// Require a valid preview, including a nonzero payout. The fee is not a separate transfer.
export function feeImpact(pool: PoolSnapshot, tokenIn: Address, amountIn: Raw):
  Result<Pick<SwapEstimate, "fee" | "impact">> {
  const quote = quoteExactIn(pool, tokenIn, amountIn);
  if (!quote.ok) return quote;
  const { fee, impact } = quote.value;
  return ok({ fee, impact });
}

export function position(pool: PoolSnapshot, owner: Position | undefined): Result<PositionClaims> {
  const state = funded(pool);
  if (!state.ok) return state;
  if (!pool.context.account)
    return { ok: false, error: { code: "DISCONNECTED", message: "Connect wallet to view LP position" } };
  if (!owner)
    return { ok: false, error: { code: "NOT_AVAILABLE", message: "LP balance unavailable" } };
  const checked = checkPosition(pool, owner);
  if (!checked.ok) return checked;
  const shares = owner.lpBalance;
  if (pool.position && pool.position.lpBalance !== shares) return invalid("lpBalance", "InvalidPosition");
  // Descriptive claims can round to zero even when a withdrawal would revert.
  return ok({
    context: { ...owner.context }, block: { ...pool.block }, poolAddress: pool.poolAddress,
    fraction: { numerator: shares, denominator: pool.totalShares },
    amountA: shares * pool.reserveA / pool.totalShares,
    amountB: shares * pool.reserveB / pool.totalShares,
  });
}

// Display only. Round nonnegative values half up after exact unit conversion.
// Percent returns the numeric part of a percentage. Raw token fees are scaled by 10^18.
export function formatRational(value: Rational, digits: number, unit: "ratio" | "percent" | "token" = "ratio"):
  Result<string> {
  if (!value || !rational(value.numerator, value.denominator).ok) return invalid("value", "InvalidRatio");
  if (!Number.isInteger(digits) || digits < 0 || digits > 18) return invalid("digits", "LimitExceeded");
  if (unit !== "ratio" && unit !== "percent" && unit !== "token") return invalid("unit", "InvalidType");
  const scale = 10n ** BigInt(digits);
  const n = value.numerator * (unit === "percent" ? 100n : 1n);
  const d = value.denominator * (unit === "token" ? TOKEN_UNIT : 1n);
  const rounded = (2n * n * scale + d) / (2n * d);
  const whole = (rounded / scale).toString();
  return ok(digits === 0 ? whole : whole + "." + (rounded % scale).toString().padStart(digits, "0"));
}

// Plain decimal scenario text only. Floating point never represents token amounts.
export function parseScenarioRatio(text: unknown): Result<number> {
  if (typeof text !== "string" || text.length > 512 || !/^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/.test(text.trim()))
    return invalid("ratio", "InvalidRatioScenario");
  return positiveRatio(Number(text));
}

function positiveRatio(ratio: number): Result<number> {
  return Number.isFinite(ratio) && ratio > 0 ? ok(ratio) : invalid("ratio", "InvalidRatioScenario");
}

// Hypothetical equal-value constant-product LP versus holding, assuming fee-free
// rebalancing and no gas or other costs. Precision can round to 0 near parity
// and -1 at extreme relative prices. This does not measure realized returns.
export function impermanentLoss(ratio: number): Result<number> {
  const checked = positiveRatio(ratio);
  if (!checked.ok) return checked;
  const root = Math.sqrt(ratio);
  const s = ratio <= 1 ? root : 1 / root;
  const delta = 1 - s;
  return ok(delta === 0 ? 0 : -(delta * delta) / (1 + s * s));
}
