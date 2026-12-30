import test from "node:test";
import assert from "node:assert/strict";
import { math } from "../../src/app/services.js";
import { TOKEN_UNIT as U, MAX_RAW } from "../../src/domain/constants.js";
import { formatRational, parseScenarioRatio } from "../../src/domain/valuation.js";
import { block, context, other, position, publicContext, snapshot, valid } from "./fixtures.js";

const { tokenA: a, tokenB: b } = snapshot;
const pool = { ...snapshot, reserveA: 1000n * U, reserveB: 2000n * U, totalShares: 1414n * U };
const empty = { ...snapshot, reserveA: 0n, reserveB: 0n, totalShares: 0n };
const owner = { ...position, lpBalance: 1n };
const d = 10n * U;

test("FV24 FE46-16 directed price and continuous fee and impact", () => {
  for (const [input, output, x, y] of [[a,b,pool.reserveA,pool.reserveB],[b,a,pool.reserveB,pool.reserveA]] as const) {
    assert.deepEqual(valid(math.price(pool, input)), {
      tokenIn: input, tokenOut: output, numerator: y, denominator: x,
    });
    const quote = valid(math.quoteExactIn(pool, input, d));
    const terms = valid(math.feeImpact(pool, input, d));
    assert.deepEqual(terms, { fee: quote.fee, impact: quote.impact });
    assert.deepEqual(terms.fee, { numerator: 3n * d, denominator: 1000n });
    assert.deepEqual(terms.impact, { numerator: 997n * d, denominator: 1000n * x + 997n * d });
    assert.equal(valid(formatRational(terms.fee, 2, "token")), "0.03");
    assert.equal(valid(formatRational(terms.impact, 6, "percent")), input === a ? "0.987158" : "0.496027");
  }
  assert.deepEqual(valid(math.feeImpact(snapshot, a, 1n)).fee, { numerator: 3n, denominator: 1000n });
});

test("FE46-16 exact half-up display handles ties, carry, limits and invalid denominators", () => {
  const ratio = (numerator: bigint, denominator: bigint) => ({ numerator, denominator });
  assert.equal(valid(formatRational(ratio(1n, 8n), 2)), "0.13");
  assert.equal(valid(formatRational(ratio(199n, 200n), 2)), "1.00");
  assert.equal(valid(formatRational(ratio(MAX_RAW, 1n), 0)), MAX_RAW.toString());
  assert.equal(valid(formatRational(ratio(1n, 1n), 18, "token")), "0.000000000000000001");
  for (const value of [ratio(1n, 0n), ratio(1n, -1n), ratio(-1n, 1n)])
    assert.equal(formatRational(value, 2).ok, false);
  for (const digits of [-1, 0.5, NaN, Infinity, 19]) assert.equal(formatRational(ratio(1n, 2n), digits).ok, false);
});

test("FE46-16 invalid and empty pools, unsupported direction, overflow and dust unavailable", () => {
  for (const p of [empty, { ...pool, reserveB: 0n }, { ...pool, feeBps: 31n }]) {
    assert.equal(math.price(p, a).ok, false);
    assert.equal(math.feeImpact(p, a, d).ok, false);
  }
  assert.equal(math.price(pool, other).ok, false);
  assert.equal(math.feeImpact(pool, other, d).ok, false);
  for (const input of [0n, 1n, MAX_RAW]) assert.equal(math.feeImpact(pool, b, input).ok, false);
});

test("FV25 FE46-17 fractional, zero and full ownership retain provenance", () => {
  for (const [lpBalance, amountA, amountB] of [[1n,1n,1n],[0n,0n,0n],[3n,3n,5n]] as const) {
    assert.deepEqual(valid(math.position(snapshot, { ...owner, lpBalance })), {
      context, block, poolAddress: snapshot.poolAddress, fraction: { numerator: lpBalance, denominator: 3n },
      amountA, amountB,
    });
  }
});

test("FV25 disconnected, missing, stale, contradictory and out-of-range positions unavailable", () => {
  const disconnected = math.position({ ...snapshot, context: publicContext }, undefined);
  assert.ok(!disconnected.ok && disconnected.error.code === "DISCONNECTED");
  const missing = math.position(snapshot, undefined);
  assert.ok(!missing.ok && missing.error.code === "NOT_AVAILABLE");
  assert.equal(math.position(empty, position).ok, false);
  assert.equal(math.position({ ...snapshot, position }, owner).ok, false);
  for (const change of [{ lpBalance: -1n }, { lpBalance: 4n }, { context: { ...context, account: other } },
    { block: { ...block, blockNumber: 13n } }, { poolAddress: other }])
    assert.equal(math.position(snapshot, { ...owner, ...change }).ok, false);
});

test("FV28 accounting ignores donations, rejects deficits and preserves inputs", () => {
  const p = { ...pool, reserveB: pool.reserveA, totalShares: pool.reserveA, position: owner };
  const before = structuredClone(p);
  const extra = { ...p, physical: { block, balanceA: p.reserveA + 7n, balanceB: p.reserveB + 11n } };
  assert.deepEqual(math.price(extra, a), math.price(p, a));
  assert.deepEqual(math.position(extra, owner), math.position(p, owner));
  assert.deepEqual(math.feeImpact(extra, a, d), math.feeImpact(p, a, d));
  assert.equal(valid(math.quoteExactIn(extra, a, d)).amountOut, 9871580343970612988n);
  for (const key of ["balanceA", "balanceB"]) {
    const deficit = { ...p, physical: { ...extra.physical, [key]: p.reserveA - 1n } };
    assert.equal(math.price(deficit, a).ok, false);
    assert.equal(math.position(deficit, owner).ok, false);
    assert.equal(math.feeImpact(deficit, a, d).ok, false);
  }
  assert.deepEqual(p, before);
});

test("FV29 descriptive dust is valid while withdrawal is unavailable", () => {
  const p = { ...snapshot, reserveA: 1n, reserveB: 4n, totalShares: 2n };
  const claims = valid(math.position(p, owner));
  assert.deepEqual([claims.amountA, claims.amountB], [0n, 2n]);
  assert.equal(math.previewRemove(p, 1n).ok, false);
});

test("FV26 FE46-18 hypothetical IL reference values within absolute tolerance 1e-12", () => {
  for (const [r, expected] of [[1,0],[2,-0.0571909584179366],[0.5,-0.0571909584179366],
    [4,-0.2],[0.25,-0.2],[100,-0.801980198019802]] as const)
    assert.ok(Math.abs(valid(math.impermanentLoss(r)) - expected) <= 1e-12);
  assert.equal(valid(math.impermanentLoss(1)), 0);
});

test("FV27 strict decimal scenarios reject noise, overflow and underflow", () => {
  assert.equal(valid(parseScenarioRatio("  .5 ")), 0.5);
  assert.equal(valid(parseScenarioRatio("2.0")), 2);
  for (const text of [null, 1, "", " ", "0", "-1", "1x", "1 2", "0x10", "NaN", "Infinity",
    "1e2", "9".repeat(310), "0." + "0".repeat(330) + "1", "1".repeat(513)])
    assert.equal(parseScenarioRatio(text).ok, false);
  for (const r of [NaN, Infinity, -Infinity, 0, -0, -1]) assert.equal(math.impermanentLoss(r).ok, false);
});

test("FV27 FE46-19 IL stays finite and reciprocal-symmetric across magnitudes", () => {
  for (const r of [Number.MIN_VALUE, Number.MAX_VALUE, 1 + Number.EPSILON, 1 - Number.EPSILON,
    ...Array.from({ length: 1024 }, (_, i) => 10 ** (600 * i / 1023 - 300))]) {
    const loss = valid(math.impermanentLoss(r));
    assert.ok(Number.isFinite(loss) && loss >= -1 && loss <= 0 && !Object.is(loss, -0));
    if (Number.isFinite(1 / r)) assert.ok(Math.abs(loss - valid(math.impermanentLoss(1 / r))) <= 1e-12);
  }
});
