import { formatAmount, parseAmount } from "../domain/amounts.js";
import { canonicalB, deadline, minBound, previewAdd, previewRemove, quoteExactIn } from "../domain/ammMath.js";
import { feeImpact, impermanentLoss, position, price } from "../domain/valuation.js";
import type { MathPort } from "../ports/math.js";

export const math = {
  parseAmount, formatAmount, quoteExactIn, previewAdd, canonicalB, previewRemove,
  minBound, deadline, price, feeImpact, position, impermanentLoss,
} as const satisfies MathPort;
