import type { Result } from "../domain/errors.js";
import type {
  AddQuote, PoolSnapshot, Position, PositionClaims, Price, RemoveQuote, SwapQuote,
} from "../domain/models.js";
import type { Address, Bps, Rational, Raw } from "../domain/types.js";

// Contract only. Composition outside the domain will supply C05.
export interface MathPort {
  parseAmount(text: string): Result<Raw>;
  formatAmount(value: Raw): Result<string>;
  quoteExactIn(snapshot: PoolSnapshot, tokenIn: Address, amountIn: Raw): Result<SwapQuote>;
  previewAdd(snapshot: PoolSnapshot, amountA: Raw, amountB: Raw): Result<AddQuote>;
  canonicalB(snapshot: PoolSnapshot, amountA: Raw): Result<Raw>;
  previewRemove(snapshot: PoolSnapshot, shares: Raw): Result<RemoveQuote>;
  minBound(value: Raw, tolerance: Bps): Result<Raw>;
  deadline(blockTimestamp: bigint, durationSeconds: bigint): Result<bigint>;
  price(snapshot: PoolSnapshot, tokenIn: Address): Result<Price>;
  feeImpact(snapshot: PoolSnapshot, tokenIn: Address, amountIn: Raw):
    Result<Readonly<{ fee: Rational; impact: Rational }>>;
  position(snapshot: PoolSnapshot, position: Position): Result<PositionClaims>;
  impermanentLoss(ratio: number): Result<number>;
}
