import { custom } from "viem";
import { readTimeoutMs } from "../../config/loadDeployment.js";
import type { AppError } from "../../domain/errors.js";
import type { Address } from "../../domain/types.js";
import { address } from "../../domain/validation.js";
import type { ReadTransport } from "../chain/localClient.js";
import type { InjectedProvider } from "./providerDiscovery.js";

export class WalletFailure extends Error {
  constructor(readonly error: AppError) { super(error.message); }
}

export function providerError(cause: unknown): AppError {
  if (cause instanceof WalletFailure) return cause.error;
  let code: unknown;
  try {
    if (cause && typeof cause === "object" && "code" in cause) code = cause.code;
  } catch { /* Do not reflect provider diagnostics. */ }
  switch (code) {
    case 4001: return { code: "REJECTED", message: "Account access declined" };
    case 4100: return { code: "DISCONNECTED", message: "Account access unavailable" };
    case 4200: case -32601: return { code: "NOT_AVAILABLE", message: "Wallet does not support this read" };
    case 4900: return { code: "DISCONNECTED", message: "Wallet disconnected" };
    case 4901: return { code: "WRONG_CHAIN", message: "Select the local network manually" };
    default: return { code: "RPC_ERROR", message: "Wallet request failed or returned invalid data" };
  }
}

export function accounts(value: unknown): Address[] {
  if (!Array.isArray(value)) throw new WalletFailure(providerError(null));
  const unique = new Set<Address>();
  for (const item of value) {
    const parsed = address(item);
    if (!parsed.ok || unique.has(parsed.value)) throw new WalletFailure(providerError(null));
    unique.add(parsed.value);
  }
  return [...unique];
}

export function chainId(value: unknown): bigint {
  if (typeof value !== "string" || !/^0x(0|[1-9a-fA-F][0-9a-fA-F]{0,63})$/.test(value))
    throw new WalletFailure(providerError(null));
  return BigInt(value);
}

// Interactive permission is deliberately absent from the read transport.
const allowed = new Set(["eth_accounts", "eth_chainId", "eth_getBlockByNumber",
  "eth_getTransactionReceipt", "eth_getTransactionByHash", "eth_getCode", "eth_call"]);

export function walletReader(provider: InjectedProvider, report: (error: AppError) => void): ReadTransport {
  const transport = custom({
    async request({ method, params }: { method: string; params: readonly unknown[] }) {
      if (!allowed.has(method)) throw new Error("Unsupported wallet read");
      try {
        return await provider.request({ method, params });
      } catch (cause) {
        report(providerError(cause));
        throw new Error("Wallet read failed");
      }
    },
  }, { retryCount: 0 })({});
  return async (method, params) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error()), readTimeoutMs);
      });
      return await Promise.race([transport.request({ method, params }), timeout]);
    } finally {
      clearTimeout(timer);
    }
  };
}
