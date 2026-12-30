import { sameContext } from "./context.js";
import { invalid, ok, unreachable } from "./errors.js";
import type { AppError, Result } from "./errors.js";
import type { AccountContext, BlockRef, Hash } from "./types.js";
import { blockRef, hash } from "./validation.js";

export type TransactionKind = "approval" | "swap" | "add" | "remove";
type Origin = Readonly<{ context: AccountContext }>;
type Known = Origin & Readonly<{ hash: Hash }>;
type Receipt<S extends "success" | "reverted"> = Known & Readonly<{ status: S; block: BlockRef }>;
export type ReceiptRef = Receipt<"success"> | Receipt<"reverted">;

type Rejected = Readonly<{
  status: "rejected"; error: Extract<AppError, { code: "REJECTED" }>; hash?: never; receipt?: never;
}>;
type Blocked = Readonly<{
  status: "blocked"; error: Exclude<AppError, { code: "REJECTED" | "SUBMISSION_UNKNOWN" }>;
  hash?: never; receipt?: never;
}>;
type Uncertain = Origin & Readonly<{
  error: Extract<AppError, { code: "SUBMISSION_UNKNOWN" }>; hash?: Hash; receipt?: never;
}>;

export type SubmitResult =
  | (Known & Readonly<{ status: "submitted"; receipt?: never }>)
  | Rejected | Blocked
  | (Uncertain & { readonly status: "submissionUnknown" });

type KnownOutcome = Known & (
  | Readonly<{ status: "pending"; receipt?: never }>
  | Readonly<{ status: "confirmed"; receipt: Receipt<"success"> }>
  | Readonly<{ status: "reverted"; receipt: Receipt<"reverted"> }>
  | Readonly<{ status: "unknown"; error: AppError; receipt?: never }>
);
export type Outcome = KnownOutcome | Rejected | Blocked
  | (Uncertain & { readonly status: "unknown" });
export type TrackedTransaction = KnownOutcome & Readonly<{
  kind: TransactionKind; submittedAt: bigint;
}>;

export function submissionOutcome(submission: SubmitResult): Outcome {
  switch (submission.status) {
    case "submitted": return { ...submission, status: "pending" };
    case "submissionUnknown": return { ...submission, status: "unknown" };
    case "rejected":
    case "blocked": return submission;
    default: return unreachable(submission);
  }
}

// Pure evidence matching only. Refreshing balances is separate from receipt status.
export function receiptOutcome(original: Known, receipt: ReceiptRef): Result<KnownOutcome> {
  if (!sameContext(original.context, receipt.context))
    return { ok: false, error: { code: "STALE_CONTEXT", message: "Receipt context mismatch" } };
  if (!hash(original.hash).ok || receipt.hash !== original.hash || !blockRef(receipt.block).ok)
    return invalid("receipt", "InvalidReceipt");
  const { context, hash: txHash } = original;
  if (receipt.status === "success") return ok({ context, hash: txHash, status: "confirmed", receipt });
  if (receipt.status === "reverted") return ok({ context, hash: txHash, status: "reverted", receipt });
  return invalid("receipt", "InvalidReceipt");
}
