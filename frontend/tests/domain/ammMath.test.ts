import test from "node:test";
import assert from "node:assert/strict";
import { canonicalB, checkDeadline, deadline, isqrt, minBound, previewAdd, previewRemove, quoteExactIn }
  from "../../src/domain/ammMath.js";
import { MAX_RAW as M, TOKEN_UNIT as U, UINT256_MAX } from "../../src/domain/constants.js";
import type { Result, ValidationReason } from "../../src/domain/errors.js";
import { block, other, position, snapshot, valid } from "./fixtures.js";

const { tokenA: a, tokenB: b } = snapshot;
const pool = (reserveA: bigint, reserveB: bigint, totalShares: bigint) =>
  ({ ...snapshot, reserveA, reserveB, totalShares });
const empty = pool(0n, 0n, 0n);
const seeded = pool(1000n * U, 1000n * U, 1000n * U);
function rejects(result: Result<unknown>, reason: ValidationReason) {
  assert.ok(!result.ok && result.error.code === "VALIDATION");
  assert.equal(result.error.reason, reason);
}

test("FV06 seeded quote, default minimum and preserved context", () => {
  const before = structuredClone(seeded);
  const q = valid(quoteExactIn(Object.freeze(seeded), a, 10n * U));
  assert.equal(q.amountOut, 9871580343970612988n);
  assert.equal(valid(minBound(q.amountOut)), 9822222442250759923n);
  assert.equal(q.source, "indicative");
  assert.deepEqual(q.block, block);
  assert.deepEqual(q.context, seeded.context);
  assert.notEqual(q.context, seeded.context);
  assert.deepEqual(seeded, before);
  assert.equal(q.projected.reserveB, 990128419656029387012n);
});
test("FV07–08 asymmetric inputs retain full input in the canonical reserve order", () => {
  const p = pool(1000n, 2000n, 1414n);
  const forward = valid(quoteExactIn(p, a, 100n));
  assert.equal(forward.tokenOut, b);
  assert.equal(forward.amountOut, 181n);
  assert.deepEqual(forward.projected, { reserveA: 1100n, reserveB: 1819n, totalShares: 1414n });
  const reverse = valid(quoteExactIn(p, b, 100n));
  assert.equal(reverse.tokenOut, a);
  assert.equal(reverse.amountOut, 47n);
  assert.deepEqual(reverse.projected, { reserveA: 953n, reserveB: 2100n, totalShares: 1414n });
});
test("FV09–10 dust and no premature fee division", () => {
  rejects(quoteExactIn(pool(10n, 10n, 10n), a, 1n), "ZeroOutput");
  assert.equal(valid(quoteExactIn(pool(10n, 10n, 10n), a, 2n)).amountOut, 1n);
  assert.equal(valid(quoteExactIn(pool(1n, 10n, 3n), a, 1n)).amountOut, 4n);
});
test("FV11–12 capacity equality, overflow and extreme skew", () => {
  const full = pool(M - 1000n, M, M - 501n);
  assert.equal(valid(quoteExactIn(full, a, 1000n)).amountOut, 997n);
  rejects(quoteExactIn(full, a, 1001n), "LimitExceeded");
  const q = valid(quoteExactIn(pool(1n, M, (1n << 56n) - 1n), a, M - 1n));
  assert.equal(q.amountOut, M - 2n);
  assert.equal(q.projected.reserveB, 2n);
  assert.equal(q.projected.reserveA, M);
});
test("FV13 reject unsupported tokens, bad limits, fee, pair and accounting", () => {
  rejects(quoteExactIn(empty, a, 1n), "EmptyPool");
  rejects(quoteExactIn(snapshot, other, 1n), "UnsupportedToken");
  rejects(quoteExactIn(snapshot, a, UINT256_MAX), "LimitExceeded");
  rejects(quoteExactIn(snapshot, a, 0n), "InvalidAmount");
  for (const patch of [{ feeBps: 31n }, { maxRaw: M + 1n }, { reserveA: 0n }, { totalShares: M + 1n },
    { reserveB: -1n }, { tokenA: b }, { poolAddress: a }]) {
    const bad = { ...snapshot, ...patch };
    rejects(quoteExactIn(bad, a, 1n), "InvalidPoolState");
    rejects(previewAdd(bad, 3n, 5n), "InvalidPoolState");
    rejects(previewRemove(bad, 1n), "InvalidPoolState");
  }
});
test("FV14 initial floor root and independent sides", () => {
  assert.equal(valid(isqrt(0n)), 0n);
  assert.equal(valid(isqrt(1n)), 1n);
  rejects(isqrt(-1n), "InvalidAmount");
  assert.equal(valid(previewAdd(empty, 1000n * U, 1000n * U)).shares, 1000n * U);
  assert.equal(valid(previewAdd(empty, 2n, 3n)).shares, 2n);
  assert.equal(valid(previewAdd(empty, M, M)).shares, M);
  rejects(canonicalB(empty, 1n), "EmptyPool");
  rejects(previewAdd(empty, 0n, 3n), "InvalidAmount");
  rejects(previewAdd(empty, M + 1n, 1n), "LimitExceeded");
});
test("FV15 funded ratio uses exactly the ceiling, no refund or adjustment", () => {
  assert.equal(valid(canonicalB(snapshot, 2n)), 4n);
  assert.equal(valid(previewAdd(snapshot, 2n, 4n)).shares, 2n);
  for (const value of [3n, 5n]) rejects(previewAdd(snapshot, 2n, value), "InvalidRatio");
});
test("FV16–18 post-state caps and synthetic zero mint", () => {
  const p = pool(M - 1000n, M - 1000n, M - 1000n);
  assert.equal(valid(previewAdd(p, 1000n, 1000n)).shares, 1000n);
  rejects(canonicalB(p, 1001n), "LimitExceeded");
  const scarceB = pool(M - 10n, M - 1n, M - 6n);
  rejects(canonicalB(scarceB, 1n), "LimitExceeded");
  rejects(previewAdd(scarceB, 1n, 1n), "LimitExceeded");
  rejects(previewAdd(pool(100n, 100n, 1n), 1n, 1n), "ZeroOutput");
  rejects(previewAdd(pool(1n, 1n, M - 1n), 1n, 1n), "LimitExceeded");
});
test("FV19 partial and full redemption are independent of caller ownership", () => {
  const p = { ...pool(5n, 9n, 5n), position };
  const partial = valid(previewRemove(p, 2n));
  assert.deepEqual([partial.amountA, partial.amountB], [2n, 3n]);
  const full = valid(previewRemove(p, 5n));
  assert.deepEqual([full.amountA, full.amountB], [5n, 9n]);
});
test("FV20 and FV29 withdrawal side rejects dust or invalid shares", () => {
  const p = pool(1n, 4n, 2n);
  rejects(previewRemove(p, 1n), "ZeroOutput");
  rejects(previewRemove(p, 0n), "InvalidAmount");
  rejects(previewRemove(p, 3n), "InsufficientShares");
  rejects(previewRemove(empty, 1n), "EmptyPool");
});
test("FV21–22 positive minima, exact equality and invalid tolerance", () => {
  assert.equal(valid(minBound(90n, 0n)), 90n);
  assert.equal(valid(minBound(90n, 50n)), 89n);
  rejects(minBound(90n, 9999n), "ZeroOutput");
  rejects(minBound(1n, 50n), "ZeroOutput");
  rejects(minBound(0n, 50n), "InvalidAmount");
  for (const t of [-1n, 10000n]) rejects(minBound(90n, t), "InvalidTolerance");
  // @ts-expect-error deliberately cross the runtime boundary with a fractional number
  rejects(minBound(90n, 0.5), "InvalidTolerance");
});
test("FV23 block-based expiry, equality and uint256 overflow", () => {
  const expiry = valid(deadline(1700000000n));
  assert.equal(expiry, 1700001200n);
  assert.ok(checkDeadline(expiry, expiry).ok);
  rejects(checkDeadline(expiry + 1n, expiry), "InvalidDeadline");
  rejects(deadline(1n, 0n), "InvalidDeadline");
  rejects(deadline(-1n, 1200n), "InvalidDeadline");
  assert.equal(valid(deadline(UINT256_MAX - 1n, 1n)), UINT256_MAX);
  rejects(deadline(UINT256_MAX, 1n), "InvalidDeadline");
});
test("FV28 same-block donations excluded and either deficit fails closed", () => {
  const x = seeded.reserveA;
  const donated = { ...seeded, physical: { block, balanceA: x + 7n, balanceB: x + 11n } };
  const q = valid(quoteExactIn(donated, a, 10n * U));
  assert.equal(q.source, "local");
  assert.equal(q.amountOut, 9871580343970612988n);
  assert.equal(valid(previewAdd(donated, 100n * U, 100n * U)).shares, 100n * U);
  assert.equal(valid(previewRemove(donated, 100n * U)).amountA, 100n * U);
  for (const side of ["balanceA", "balanceB"]) {
    const bad = { ...donated, physical: { ...donated.physical, [side]: x - 1n } };
    rejects(quoteExactIn(bad, a, 10n * U), "ReserveDeficit");
    rejects(canonicalB(bad, U), "ReserveDeficit");
    rejects(previewAdd(bad, U, U), "ReserveDeficit");
    rejects(previewRemove(bad, U), "ReserveDeficit");
  }
});

test("G44B LV01–03 second deposit and redemption reproduce recorded amounts", () => {
  const deposit = 100n * U;
  const minted = valid(previewAdd(seeded, deposit, deposit)).shares;
  assert.equal(minted, deposit);
  const funded = pool(seeded.reserveA + deposit, seeded.reserveB + deposit, seeded.totalShares + minted);
  const payout = valid(previewRemove(funded, minted));
  assert.deepEqual([payout.amountA, payout.amountB], [deposit, deposit]);
});

test("G44C SV13 reverse swap uses the first swap's projected reserves", () => {
  const initial = pool(1000n, 1000n, 1000n);
  const first = valid(quoteExactIn(initial, a, 100n));
  assert.equal(first.amountOut, 90n);
  const reverse = valid(quoteExactIn({ ...initial, ...first.projected }, b, first.amountOut));
  assert.equal(reverse.amountOut, 98n);
  assert.deepEqual(reverse.projected, { reserveA: 1002n, reserveB: 1000n, totalShares: 1000n });
});
