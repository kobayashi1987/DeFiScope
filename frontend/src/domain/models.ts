import type { AppError } from "./errors.js";
import type { AccountContext, Address, BlockRef, Bps, Call, Hash, Identity, Rational, Raw, SessionContext } from "./types.js";

export type Availability<T> =
  | { readonly status: "unavailable"; readonly error: AppError }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly value: T }
  | { readonly status: "stale"; readonly previous: T };

export type Pair = Readonly<{ poolAddress: Address; tokenA: Address; tokenB: Address }>;
export type PoolState = Pair & Readonly<{
  reserveA: Raw; reserveB: Raw; totalShares: Raw; feeBps: Bps; maxRaw: Raw;
}>;
export type SnapshotRef = Readonly<{ context: SessionContext; block: BlockRef; poolAddress: Address }>;
export type Position = SnapshotRef & Readonly<{
  context: AccountContext; balanceA: Raw; balanceB: Raw; lpBalance: Raw;
  allowanceA: Raw; allowanceB: Raw;
}>;
export type PoolSnapshot = SnapshotRef & PoolState & Readonly<{
  physical?: Readonly<{ block: BlockRef; balanceA: Raw; balanceB: Raw }>;
  position?: Position;
}>;
export type Amounts = Readonly<{ amountA: Raw; amountB: Raw }>;
export type SwapTerms = Readonly<{ tokenIn: Address; amountIn: Raw }>;
export type SwapEstimate = Readonly<{ tokenOut: Address; amountOut: Raw; fee: Rational; impact: Rational }>;
export type PositionClaims = SnapshotRef & Amounts & Readonly<{ context: AccountContext; fraction: Rational }>;
export type Price = Rational & Readonly<{ tokenIn: Address; tokenOut: Address }>;
type QuoteRef = SnapshotRef & Readonly<{ source: "indicative" | "local" | "contract" }>;
export type SwapQuote = QuoteRef & SwapTerms & SwapEstimate & { readonly kind: "swap" };
export type AddQuote = QuoteRef & Amounts & Readonly<{ kind: "add"; shares: Raw }>;
export type RemoveQuote = QuoteRef & Amounts & Readonly<{ kind: "remove"; shares: Raw }>;
export type Quote = SwapQuote | AddQuote | RemoveQuote;

export type Intent =
  | (SwapTerms & { readonly kind: "swap" })
  | (Amounts & { readonly kind: "add" })
  | Readonly<{ kind: "remove"; shares: Raw }>;

type Review = Readonly<{
  context: AccountContext; block: BlockRef; poolAddress: Address; actor: Address;
  toleranceBps: Bps; deadline: bigint; call: Call; fingerprint: Hash;
}>;
export type ReviewedIntent = Review & (
  | (SwapTerms & Readonly<{ kind: "swap"; quote: SwapQuote; minOut: Raw }>)
  | (Amounts & Readonly<{ kind: "add"; quote: AddQuote; minShares: Raw }>)
  | Readonly<{ kind: "remove"; quote: RemoveQuote; shares: Raw; minA: Raw; minB: Raw }>
);

type EventRef = Identity & Readonly<{
  poolAddress: Address; block: BlockRef; txHash: Hash; logIndex: bigint; actor: Address;
}>;
export type PoolEvent = EventRef & (
  | (SwapTerms & Readonly<{ kind: "swap"; amountOut: Raw }>)
  | (Amounts & Readonly<{ kind: "add"; shares: Raw }>)
  | (Amounts & Readonly<{ kind: "remove"; shares: Raw }>)
);
