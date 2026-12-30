import type { contractBindings } from "../../src/config/contractBindings.js";

// Compile-only checks against the generated entries. No handwritten runtime ABI.
type Pool = typeof contractBindings.pool[number];
type Token = typeof contractBindings.token[number];
type Names<T, Kind> = Extract<T, { type: Kind }> extends { name: infer N } ? N : never;
type RequireNames<Available, Required extends Available> = Required;
export type PoolFunctions = RequireNames<Names<Pool, "function">,
  "tokenA" | "tokenB" | "feeBps" | "maxRaw" | "getReserves" | "balanceOf" | "totalSupply" |
  "quoteSwap" | "previewAddLiquidity" | "previewRemoveLiquidity" | "swapExactIn" | "addLiquidity" | "removeLiquidity">;
export type PoolEvents = RequireNames<Names<Pool, "event">, "Swap" | "LiquidityAdded" | "LiquidityRemoved">;
export type TokenFunctions = RequireNames<Names<Token, "function">, "balanceOf" | "allowance" | "approve" | "decimals">;
export type TokenEvents = RequireNames<Names<Token, "event">, "Approval" | "Transfer">;
