import test from "node:test";
import assert from "node:assert/strict";
import { canonicalB, isqrt, minBound, previewAdd, previewRemove, quoteExactIn } from "../../src/domain/ammMath.js";
import { formatAmount, parseAmount } from "../../src/domain/amounts.js";
import { MAX_RAW as M, UINT256_MAX } from "../../src/domain/constants.js";
import type { Result, ValidationReason } from "../../src/domain/errors.js";
import { snapshot, valid } from "./fixtures.js";

const runs = 1024;
// Reproducible test inputs only. Each group restarts at the same seed.
function generator() {
  let state = 0x4603n;
  return (limit: bigint) => {
    let bits = 0n;
    for (let j = 0; j < 4; j++) {
      state = BigInt.asUintN(64, state * 6364136223846793005n + 1442695040888963407n);
      bits = (bits << 64n) | state;
    }
    return bits * limit >> 256n;
  };
}

function expectError(result: Result<unknown>, reason: ValidationReason) {
  assert.ok(!result.ok && result.error.code === "VALIDATION");
  assert.equal(result.error.reason, reason);
}

for (const forward of [true, false]) {
  test("FE46-19 1024 independent swap floors, product and caps " + (forward ? "A to B" : "B to A"), t => {
    const next = generator();
    let dust = 0;
    for (let i = 0; i < runs; i++) {
      const x = 1n + next(M - 1n);
      const y = i % 8 === 0 ? 1n : 1n + next(M);
      const d = i % 8 === 1 ? M - x : 1n + next(M - x);
      const pool = Object.freeze({ ...snapshot, reserveA: forward ? x : y, reserveB: forward ? y : x,
        totalShares: valid(isqrt(x * y)) });
      const token = forward ? pool.tokenA : pool.tokenB;
      const result = quoteExactIn(pool, token, d);
      const den = 1000n * x + 997n * d;
      const scaledProduct = 1000n * x * y;
      const ref = y - scaledProduct / den - (scaledProduct % den === 0n ? 0n : 1n);
      expectError(quoteExactIn(pool, token, M - x + 1n), "LimitExceeded");
      if (ref === 0n) {
        expectError(result, "ZeroOutput");
        dust++;
        continue;
      }
      const { amountOut: q, projected: p } = valid(result);
      const num = 997n * d * y;
      assert.equal(q, ref);
      assert.ok(q * den <= num && num < (q + 1n) * den);
      assert.ok(q > 0n && q < y);
      assert.equal(forward ? p.reserveA : p.reserveB, x + d);
      assert.equal(forward ? p.reserveB : p.reserveA, y - q);
      assert.equal(p.totalShares, pool.totalShares);
      assert.ok(p.reserveA * p.reserveB > x * y);
      assert.ok(den * (y - q) >= scaledProduct);
    }
    assert.ok(dust > 0 && dust < runs);
    t.diagnostic(dust + " zero-output rejections");
  });
}

test("FE46-19 1024 square roots bounded by adjacent squares", () => {
  const next = generator();
  for (let i = 0; i < runs; i++) {
    const root = 1n + next(M - 1n);
    const n = i % 4 === 3 ? next(M * M + 1n) : root * root + BigInt(i % 4) - 1n;
    const r = valid(isqrt(n));
    assert.ok(r * r <= n && n < (r + 1n) * (r + 1n));
  }
});

test("FE46-19 1024 canonical ceilings, mint bounds and non-dilution", t => {
  const next = generator();
  let accepted = 0;
  for (let i = 0; i < runs; i++) {
    const x = 1n + next(M - 1n);
    const y = 1n + next(M);
    const s = valid(isqrt(x * y));
    const pool = Object.freeze({ ...snapshot, reserveA: x, reserveB: y, totalShares: s });
    const a = i % 8 === 0 ? 1n : 1n + next(M - x);
    const b = a * y / x + (a * y % x === 0n ? 0n : 1n);
    const canonical = canonicalB(pool, a);
    const result = previewAdd(pool, a, b);
    if (b > M - y) {
      expectError(canonical, "LimitExceeded");
      expectError(result, "LimitExceeded");
      continue;
    }
    assert.equal(valid(canonical), b);
    assert.ok((b - 1n) * x < a * y && a * y <= b * x);
    const ref = a * s / x;
    if (ref === 0n || ref > M - s) {
      expectError(result, ref === 0n ? "ZeroOutput" : "LimitExceeded");
      continue;
    }
    const { shares: m } = valid(result);
    assert.equal(m, ref);
    assert.ok((x + a) * s >= x * (s + m) && (y + b) * s >= y * (s + m));
    if (b < M - y) expectError(previewAdd(pool, a, b + 1n), "InvalidRatio");
    accepted++;
  }
  assert.ok(accepted > 0 && accepted < runs);
  t.diagnostic(accepted + " accepted additions");
});

test("FE46-19 1024 partial/full redemption floor bounds and dust", t => {
  const next = generator();
  let dust = 0;
  for (let i = 0; i < runs; i++) {
    const x = i % 8 === 0 ? 1n : 1n + next(M);
    const y = 1n + next(M);
    const s = valid(isqrt(x * y));
    const ell = i % 8 === 1 ? s : 1n + next(s);
    const result = previewRemove({ ...snapshot, reserveA: x, reserveB: y, totalShares: s }, ell);
    if (ell * x < s || ell * y < s) {
      expectError(result, "ZeroOutput");
      dust++;
      continue;
    }
    const { amountA, amountB } = valid(result);
    for (const [claim, reserve] of [[amountA, x], [amountB, y]] as const) {
      assert.ok(claim * s <= ell * reserve && ell * reserve < (claim + 1n) * s);
      if (ell === s) assert.equal(claim, reserve);
      else assert.ok(claim < reserve && (reserve - claim) * s >= reserve * (s - ell));
    }
  }
  assert.ok(dust > 0 && dust < runs);
  t.diagnostic(dust + " dust rejections");
});

test("FE46-19 1024 integer minima including dust", () => {
  const next = generator();
  for (let i = 0; i < runs; i++) {
    const value = i % 8 === 0 ? 1n : 1n + next(M);
    const t = next(10000n);
    const result = minBound(value, t);
    const scaled = value * (10000n - t);
    if (scaled < 10000n) expectError(result, "ZeroOutput");
    else {
      const m = valid(result);
      assert.ok(0n < m && m <= value && m * 10000n <= scaled && scaled < (m + 1n) * 10000n);
    }
  }
});

test("FE46-19 1024 uint256 exact format and parse round trips", () => {
  const next = generator();
  for (let i = 0; i < runs; i++) {
    const amount = next(UINT256_MAX + 1n);
    const text = valid(formatAmount(amount));
    assert.match(text, /^(0|[1-9][0-9]*)(\.[0-9]{0,17}[1-9])?$/);
    assert.equal(valid(parseAmount(text)), amount);
  }
});
