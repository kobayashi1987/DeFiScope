import type { Result } from "../domain/errors.js";
import type { TrackedTransaction, TransactionKind } from "../domain/lifecycle.js";
import type { AccountContext, Hash } from "../domain/types.js";

export interface TrackerPort {
  register(hash: Hash, context: AccountContext, kind: TransactionKind, submittedAt: bigint):
    Promise<Result<TrackedTransaction>>;
  refresh(hash: Hash, context: AccountContext): Promise<Result<TrackedTransaction>>;
  list(context: AccountContext): Promise<Result<readonly TrackedTransaction[]>>;
  subscribe(context: AccountContext, listener: (change:
    | Readonly<{ type: "updated"; transaction: TrackedTransaction }>
    | Readonly<{ type: "invalidated" }>) => void): () => void;
}
