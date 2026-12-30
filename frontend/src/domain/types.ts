import type { LOCAL_CHAIN_ID } from "./constants.js";

export type Raw = bigint;
export type Bps = bigint;
declare const brand: unique symbol;
type Branded<T, Name extends string> = T & { readonly [brand]: Name };
export type Address = Branded<`0x${string}`, "Address">;
export type Hash = Branded<`0x${string}`, "Hash">;
export type Hex = Branded<`0x${string}`, "Hex">;
export type DeploymentId = Branded<string, "DeploymentId">;
export type Identity = Readonly<{ deploymentId: DeploymentId; chainId: typeof LOCAL_CHAIN_ID }>;
export type SessionContext = Identity & Readonly<{ generation: number; account?: Address }>;
export type AccountContext = SessionContext & Readonly<{ account: Address }>;
export type SessionState =
  | { readonly status: "disconnected" | "unverified" }
  | { readonly status: "wrongChain"; readonly observedChainId: bigint }
  | { readonly status: "connected"; readonly context: AccountContext };
export type BlockRef = Readonly<{ blockNumber: bigint; blockHash: Hash; timestamp: bigint }>;
export type BlockRange = Readonly<{ fromInclusive: bigint; toInclusive: bigint }>;
export type Rational = Readonly<{ numerator: bigint; denominator: bigint }>;
export type Call = Readonly<{ target: Address; data: Hex; value: 0n }>;
