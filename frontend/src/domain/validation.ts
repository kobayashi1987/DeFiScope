import { BPS, MAX_RAW, UINT256_MAX } from "./constants.js";
import { invalid, ok } from "./errors.js";
import type { Result } from "./errors.js";
import type { Address, BlockRef, Bps, Call, DeploymentId, Hash, Hex, Rational, Raw } from "./types.js";

export function isUint(value: unknown): value is Raw {
  return typeof value === "bigint" && value >= 0n && value <= UINT256_MAX;
}

export function raw(value: unknown): Result<Raw> {
  if (typeof value !== "bigint") return invalid("raw", "InvalidType");
  if (value < 0n) return invalid("raw", "InvalidAmount");
  return value <= UINT256_MAX ? ok(value) : invalid("raw", "LimitExceeded");
}

export function operationAmount(value: unknown): Result<Raw> {
  const amount = raw(value);
  if (!amount.ok) return amount;
  if (amount.value === 0n) return invalid("amount", "InvalidAmount");
  return amount.value <= MAX_RAW ? amount : invalid("amount", "LimitExceeded");
}

// Storage quantities are canonical base-ten integers, independent of token decimals.
export function serializeRaw(value: Raw): Result<string> {
  const checked = raw(value);
  return checked.ok ? ok(checked.value.toString()) : checked;
}

export function deserializeRaw(value: unknown): Result<Raw> {
  if (typeof value !== "string" || value.length > 78 || !/^(0|[1-9][0-9]*)$/.test(value))
    return invalid("decimal", "InvalidAmount");
  return raw(BigInt(value));
}

export function tolerance(value: unknown): Result<Bps> {
  return isUint(value) && value < BPS ? ok(value) : invalid("tolerance", "InvalidTolerance");
}

export function rational(numerator: bigint, denominator: bigint): Result<Rational> {
  return typeof numerator === "bigint" && numerator >= 0n &&
    typeof denominator === "bigint" && denominator > 0n
    ? ok({ numerator, denominator }) : invalid("rational", "InvalidRatio");
}

export function isDeploymentId(value: unknown): value is DeploymentId {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isAddress(value: string): value is Address {
  return /^0x[0-9a-f]{40}$/.test(value);
}

export function address(value: unknown, allowZero = false): Result<Address> {
  if (typeof value !== "string" || !value.startsWith("0x")) return invalid("address", "InvalidAddress");
  const normalized = value.toLowerCase();
  return isAddress(normalized) && (allowZero || BigInt(normalized) !== 0n)
    ? ok(normalized) : invalid("address", "InvalidAddress");
}

function isHash(value: string): value is Hash {
  return /^0x[0-9a-f]{64}$/.test(value);
}

export function hash(value: unknown): Result<Hash> {
  if (typeof value !== "string" || !value.startsWith("0x")) return invalid("hash", "InvalidHash");
  const normalized = value.toLowerCase();
  return isHash(normalized) ? ok(normalized) : invalid("hash", "InvalidHash");
}

function isHex(value: string): value is Hex {
  return /^0x(?:[0-9a-f]{2})*$/.test(value);
}

export function hex(value: unknown): Result<Hex> {
  if (typeof value !== "string" || !value.startsWith("0x")) return invalid("data", "InvalidCalldata");
  const normalized = value.toLowerCase();
  return isHex(normalized) ? ok(normalized) : invalid("data", "InvalidCalldata");
}

// All three G44C pool mutations take four static ABI words. Selector and
// argument equality will be checked by the future encoder at the adapter boundary.
export function economicCall(target: unknown, data: unknown, value: unknown): Result<Call> {
  const to = address(target);
  if (!to.ok) return to;
  const payload = hex(data);
  if (!payload.ok || payload.value.length !== 2 + 8 + 4 * 64 || value !== 0n)
    return invalid("call", "InvalidCalldata");
  return ok({ target: to.value, data: payload.value, value: 0n });
}

export function blockRef(input: unknown): Result<BlockRef> {
  if (!input || typeof input !== "object" || !("blockNumber" in input) ||
      !("timestamp" in input) || !("blockHash" in input)) return invalid("block", "InvalidBlock");
  const { blockNumber, timestamp } = input;
  const digest = hash(input.blockHash);
  if (!isUint(blockNumber) || !isUint(timestamp) || !digest.ok) return invalid("block", "InvalidBlock");
  return ok({ blockNumber, timestamp, blockHash: digest.value });
}
