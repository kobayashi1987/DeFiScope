import type { AppError, Result } from "../../src/domain/errors.js";
import type { Outcome, ReceiptRef, SubmitResult, TrackedTransaction } from "../../src/domain/lifecycle.js";
import type { PoolSnapshot, ReviewedIntent } from "../../src/domain/models.js";
import type { AccountContext, Address, Hash } from "../../src/domain/types.js";
import type { HistoryPort } from "../../src/ports/history.js";
import type { MathPort } from "../../src/ports/math.js";
import type { ReadPort } from "../../src/ports/read.js";
import type { TrackerPort } from "../../src/ports/tracker.js";
import type { WalletPort } from "../../src/ports/wallet.js";
import type { WritePort } from "../../src/ports/write.js";
import { configuredPool } from "../../src/config/contractBindings.js";
import type { parseDeploymentManifest } from "../../src/config/deploymentManifest.js";
// Compile-only contracts. Each negative case must produce its own diagnostic.

declare const context: AccountContext, hash: Hash, receipt: ReceiptRef, snapshot: PoolSnapshot;
declare const review: ReviewedIntent, writer: WritePort;
declare function outcome(value: Outcome): void;
declare function submit(value: SubmitResult): void;
declare function track(value: TrackedTransaction): void;
declare function check(value: Result<Address>): void;
const unknownError = { code: "SUBMISSION_UNKNOWN", message: "Uncertain" } as const;
const base = { context, kind: "approval", submittedAt: 2n } as const;
track({ ...base, hash, status: "pending" });
submit({ status: "submitted", context, hash });
outcome({ status: "unknown", context, error: unknownError });
if (receipt.status === "success") outcome({ status: "confirmed", hash, context, receipt });
check({ ok: true, value: context.account });
writer.execute(review, context);
// @ts-expect-error confirmation requires a receipt
outcome({ status: "confirmed", context, hash });
// @ts-expect-error reverted evidence cannot establish success
outcome({ status: "confirmed", context, hash, receipt: { ...receipt, status: "reverted" } });
// @ts-expect-error unknown without hash is not trackable
track({ ...base, status: "unknown", error: unknownError });
// @ts-expect-error submitted requires hash
submit({ status: "submitted", context });
// @ts-expect-error explicit rejection cannot contain a submitted hash
submit({ status: "rejected", hash, error: { code: "REJECTED", message: "Declined" } });
// @ts-expect-error pending has no receipt
outcome({ status: "pending", context, hash, receipt });
// @ts-expect-error hash is not an address
check({ ok: true, value: hash });
// @ts-expect-error economic amounts cannot replace reviewed calls
writer.execute(1n, context);
// @ts-expect-error snapshot provenance is immutable
snapshot.block.timestamp = 0n;
// @ts-expect-error economic call cannot carry native value
review.call.value = 1n;
// @ts-expect-error an observed wrong chain cannot be a verified context
const wrong: AccountContext = { ...context, chainId: 1 };
void wrong;

export type Ports = [WalletPort, ReadPort, MathPort, WritePort, TrackerPort, HistoryPort];
type AssertNever<T extends never> = T;
export type CoveredErrors = AssertNever<Exclude<AppError["code"],
  "VALIDATION" | "WRONG_CHAIN" | "WRONG_DEPLOYMENT" | "STALE_CONTEXT" | "WALLET_ABSENT" |
  "DISCONNECTED" | "REJECTED" | "CONTRACT_REVERT" | "RPC_ERROR" | "SUBMISSION_UNKNOWN" |
  "NOT_AVAILABLE" | "NOT_IMPLEMENTED">>;
export type CoveredOutcomes = AssertNever<Exclude<Outcome["status"],
  "pending" | "confirmed" | "reverted" | "unknown" | "rejected" | "blocked">>;

// A parsed G45 configuration can supply public identity, never an account session.
declare const parsed: ReturnType<typeof parseDeploymentManifest>;
const configured = configuredPool(parsed);
if (configured.ok) {
  check({ ok: true, value: configured.value.poolAddress });
  // @ts-expect-error configuration alone cannot authorize a write
  writer.execute(review, configured.value);
}
