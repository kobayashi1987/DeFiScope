import type { Result } from "../domain/errors.js";
import type { SubmitResult } from "../domain/lifecycle.js";
import type { AccountContext, Call, SessionState } from "../domain/types.js";

export interface WalletPort {
  connect(): Promise<Result<AccountContext>>;
  disconnect(): Promise<Result<void>>;
  getContext(): Promise<Result<SessionState>>;
  requestWrite(call: Call, context: AccountContext): Promise<SubmitResult>;
  subscribeContext(listener: (state: SessionState) => void): () => void;
}
