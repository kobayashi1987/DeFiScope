import type { Result } from "../domain/errors.js";
import type { Outcome } from "../domain/lifecycle.js";
import type { Intent, PoolSnapshot, ReviewedIntent } from "../domain/models.js";
import type { AccountContext, Bps } from "../domain/types.js";

export interface WritePort {
  review(intent: Intent, snapshot: PoolSnapshot, context: AccountContext,
    limits: Readonly<{ toleranceBps: Bps; durationSeconds: bigint }>): Promise<Result<ReviewedIntent>>;
  execute(review: ReviewedIntent, context: AccountContext): Promise<Outcome>;
}
