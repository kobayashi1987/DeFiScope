import test from "node:test";
import assert from "node:assert/strict";
import { formatAmount, parseAmount } from "../../src/domain/amounts.js";
import { MAX_RAW, TOKEN_UNIT as U, UINT256_MAX } from "../../src/domain/constants.js";
import { valid } from "./fixtures.js";

test("FV01 zero, whole and one raw unit", () => {
  assert.equal(valid(parseAmount("0")), 0n);
  assert.equal(valid(parseAmount("1")), U);
  assert.equal(valid(parseAmount("0.000000000000000001")), 1n);
  assert.equal(valid(formatAmount(0n)), "0");
});
test("FV02 exact 18-place value beyond safe integer precision", () => {
  const amount = valid(parseAmount("123.456789012345678901"));
  assert.equal(amount, 123456789012345678901n);
  assert.equal(valid(formatAmount(amount)), "123.456789012345678901");
});
test("FV03 canonical output and surrounding whitespace", () => {
  assert.equal(valid(parseAmount("1.000000000000000000")), U);
  assert.equal(valid(formatAmount(U)), "1");
  const value = valid(parseAmount("  0001.20\t"));
  assert.equal(value, 1200000000000000000n);
  assert.equal(valid(formatAmount(value)), "1.2");
  assert.equal(valid(parseAmount("0".repeat(127) + "1")), U);
});
test("FV04 draft errors never become zero or truncated quantities", () => {
  for (const text of ["", " ", ".5", "1.", "1.0.0", "-1", "+1", "1e3", "0x10", "1,000",
    "1.0000000000000000001", "1 0", "1\n2", "１", "0".repeat(129), 1n, 1, null, undefined])
    assert.equal(parseAmount(text).ok, false, String(text));
});
test("FV05 general token range includes the uint256 maximum", () => {
  for (const amount of [MAX_RAW, MAX_RAW + 1n, UINT256_MAX])
    assert.equal(valid(parseAmount(valid(formatAmount(amount)))), amount);
  const beyond = UINT256_MAX + 1n;
  assert.equal(parseAmount(String(beyond / U) + "." + String(beyond % U).padStart(18, "0")).ok, false);
  assert.equal(formatAmount(beyond).ok, false);
  assert.equal(formatAmount(-1n).ok, false);
});
