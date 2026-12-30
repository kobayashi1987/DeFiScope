import { TOKEN_UNIT } from "./constants.js";
import { invalid, ok } from "./errors.js";
import type { Result } from "./errors.js";
import type { Raw } from "./types.js";
import { raw } from "./validation.js";

// Bound the entire draft before trimming, matching or constructing a bigint.
export function parseAmount(text: unknown): Result<Raw> {
  if (typeof text !== "string") return invalid("amount", "InvalidType");
  if (text.length > 128) return invalid("amount", "LimitExceeded");
  const parts = /^([0-9]+)(?:\.([0-9]{1,18}))?$/.exec(text.trim());
  if (!parts?.[1]) return invalid("amount", "InvalidAmount");
  const fraction = (parts[2] ?? "").padEnd(18, "0");
  return raw(BigInt(parts[1]) * TOKEN_UNIT + BigInt(fraction));
}

export function formatAmount(value: Raw): Result<string> {
  const amount = raw(value);
  if (!amount.ok) return amount;
  const whole = (value / TOKEN_UNIT).toString();
  const fraction = (value % TOKEN_UNIT).toString().padStart(18, "0").replace(/0+$/, "");
  return ok(fraction ? whole + "." + fraction : whole);
}
