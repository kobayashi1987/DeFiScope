export type ValidationReason =
  | "InvalidType" | "InvalidAmount" | "LimitExceeded" | "InvalidAddress"
  | "InvalidHash" | "InvalidCalldata" | "InvalidContext" | "InvalidBlock"
  | "InvalidPoolState" | "InvalidPosition" | "InvalidReceipt" | "InvalidRatio"
  | "UnsupportedToken" | "EmptyPool" | "InsufficientShares" | "ZeroOutput"
  | "ReserveDeficit" | "InvalidTolerance" | "InvalidDeadline" | "InvalidRatioScenario";

type Failure<C extends string> = { readonly code: C; readonly message: string };
export type AppError =
  | (Failure<"VALIDATION"> & { readonly field: string; readonly reason: ValidationReason })
  | Failure<"WRONG_CHAIN"> | Failure<"WRONG_DEPLOYMENT"> | Failure<"STALE_CONTEXT">
  | Failure<"WALLET_ABSENT"> | Failure<"DISCONNECTED"> | Failure<"REJECTED">
  | Failure<"CONTRACT_REVERT"> | Failure<"RPC_ERROR"> | Failure<"SUBMISSION_UNKNOWN">
  | Failure<"NOT_AVAILABLE"> | Failure<"NOT_IMPLEMENTED">;

export type Result<T, E = AppError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function invalid(field: string, reason: ValidationReason): Result<never> {
  return { ok: false, error: { code: "VALIDATION", message: "Invalid " + field, field, reason } };
}

export function unreachable(value: never): never {
  void value;
  throw new Error("Unexpected domain variant");
}
