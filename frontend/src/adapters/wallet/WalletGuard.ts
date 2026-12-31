import { sameContext } from "../../domain/context.js";
import { ok, type AppError, type Result } from "../../domain/errors.js";
import type { AccountContext, Address, BlockRef, SessionContext } from "../../domain/types.js";
import type { WalletPort } from "../../ports/wallet.js";

export type WalletStatus =
  | Readonly<{ status: "disconnected" | "connecting" | "verifying" }>
  | Readonly<{ status: "unverified"; error: AppError }>
  | Readonly<{ status: "wrongChain"; observedChainId: bigint; observedAccount?: Address }>
  | Readonly<{ status: "verifiedReadOnly"; context: AccountContext; block: BlockRef; providerId: string; manifestKey: string }>;

export class WalletGuard {
  constructor(private readonly inspect: () => WalletStatus) {}

  ready(expected?: SessionContext): Result<AccountContext> {
    const state = this.inspect();
    switch (state.status) {
      case "verifiedReadOnly":
        if (expected && !sameContext(expected, state.context))
          return { ok: false, error: { code: "STALE_CONTEXT", message: "Wallet context changed" } };
        return ok(state.context);
      case "unverified": return { ok: false, error: state.error };
      case "wrongChain": return { ok: false, error: { code: "WRONG_CHAIN", message: "Select local chain 31337" } };
      case "disconnected": return { ok: false, error: { code: "DISCONNECTED", message: "Connect a wallet" } };
      default: return { ok: false, error: { code: "NOT_AVAILABLE", message: "Wallet verification pending" } };
    }
  }

  // No provider dependency, even for verified sessions and malformed calls.
  readonly requestWrite: WalletPort["requestWrite"] = async () => ({
    status: "blocked", error: { code: "NOT_IMPLEMENTED", message: "Writes are disabled in Stage 4.7A" },
  });
}
