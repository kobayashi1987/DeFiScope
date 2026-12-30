import test from "node:test";
import assert from "node:assert/strict";
import { MAX_RAW, UINT256_MAX } from "../../src/domain/constants.js";
import {
  address, blockRef, deserializeRaw, economicCall, hash, hex, operationAmount,
  rational, raw, serializeRaw, tolerance,
} from "../../src/domain/validation.js";
import { account, block, valid } from "./fixtures.js";

test("FE46-03 canonical decimal storage preserves uint256 without numeric rounding", () => {
  for (const n of [0n, 1n, (1n << 53n) + 1n, MAX_RAW, MAX_RAW + 1n, UINT256_MAX]) {
    const text = valid(serializeRaw(n));
    assert.equal(text, String(n));
    assert.equal(valid(deserializeRaw(JSON.parse(JSON.stringify(text)))), n);
  }
  for (const bad of ["", " 1", "+1", "-1", "01", "0x10", "1e2", "1.0", "1\n", "１", 1, null,
    "9".repeat(10000), (UINT256_MAX + 1n).toString()]) assert.equal(deserializeRaw(bad).ok, false);
});
test("FE46-03 uint256 storage differs from positive uint112 operations", () => {
  for (const bad of [-1n, UINT256_MAX + 1n, 1, "1", true, null]) assert.equal(raw(bad).ok, false);
  assert.equal(serializeRaw(-1n).ok, false);
  assert.equal(operationAmount(0n).ok, false);
  assert.equal(valid(operationAmount(MAX_RAW)), MAX_RAW);
  assert.equal(operationAmount(MAX_RAW + 1n).ok, false);
  assert.equal(valid(raw(UINT256_MAX)), UINT256_MAX);
});
test("FE46-03 hex widths, case and address role restrictions", () => {
  assert.equal(valid(address("0x" + "AB".repeat(20))), account);
  const zero = "0x" + "0".repeat(40);
  assert.equal(address(zero).ok, false);
  assert.equal(valid(address(zero, true)), zero);
  assert.equal(valid(hash("0x" + "EF".repeat(32))), block.blockHash);
  assert.equal(valid(hex("0x")), "0x");
  for (const bad of ["0x1", "0xz1", "00", " 0x12", null, 2]) assert.equal(hex(bad).ok, false);
  for (const bad of ["0x", account + "00", account.slice(2), "0x" + "g".repeat(40)]) assert.equal(address(bad).ok, false);
  for (const bad of [account, block.blockHash + "00", "0x" + "z".repeat(64)]) assert.equal(hash(bad).ok, false);
});
test("FE46-03 pool call requires target, four static words and zero native value", () => {
  const data = "0xb1f05280" + "00".repeat(128);
  assert.equal(valid(economicCall(account, data, 0n)).data, data);
  for (const bad of ["0x", "0xb1f05280", data + "01", data.slice(0, -1)])
    assert.equal(economicCall(account, bad, 0n).ok, false);
  assert.equal(economicCall(account, data, 1n).ok, false);
  assert.equal(economicCall("0x" + "00".repeat(20), data, 0n).ok, false);
});
test("FE46-03 rational and tolerance contracts enforce their own domains", () => {
  assert.equal(valid(rational(0n, 1n)).numerator, 0n);
  assert.equal(rational(-1n, 2n).ok, false);
  assert.equal(rational(2n, 0n).ok, false);
  for (const bad of [-1n, 10000n, 0.5, NaN, "50"]) assert.equal(tolerance(bad).ok, false);
  for (const v of [0n, 50n, 9999n]) assert.equal(valid(tolerance(v)), v);
});
test("FE46-05 block references require exact timestamp, number and hash", () => {
  assert.deepEqual(valid(blockRef(block)), block);
  for (const bad of [null, {}, { ...block, blockHash: "0x" }, { ...block, timestamp: -1n },
    { ...block, blockNumber: 12 }, { ...block, timestamp: UINT256_MAX + 1n }])
    assert.equal(blockRef(bad).ok, false);
});
