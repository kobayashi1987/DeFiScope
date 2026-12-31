import {
  encodeDeployData, encodeFunctionData, encodeFunctionResult, keccak256, toHex,
  type Abi, type Hex,
} from "viem";
import { configuredPool } from "../../config/contractBindings.js";
import type { DeploymentManifest } from "../../config/deploymentManifest.js";
import { loadDeployment, readTimeoutMs, validateDeployment } from "../../config/loadDeployment.js";
import { FEE_BPS, MAX_RAW, TOKEN_UNIT } from "../../domain/constants.js";
import { sameBlock } from "../../domain/context.js";
import { ok, type AppError, type Result } from "../../domain/errors.js";
import type { Pair } from "../../domain/models.js";
import type { BlockRef, Identity } from "../../domain/types.js";
import { address, hash } from "../../domain/validation.js";
import { AMMPoolAbi, DemoTokenAbi } from "../../generated/abi.js";
import { creation } from "../../generated/creation.js";
import { createLocalClient, type ReadTransport } from "./localClient.js";

export type VerifiedDeployment = Readonly<Identity & Pair & {
  manifest: DeploymentManifest;
  generation: number;
  block: BlockRef;
  channel: "public" | "public+wallet";
}>;

type Scope = Readonly<{ generation: number; isCurrent: () => boolean; anchor?: BlockRef }>;
type FailureCode = Extract<AppError["code"], "WRONG_CHAIN" | "WRONG_DEPLOYMENT" | "RPC_ERROR" | "STALE_CONTEXT" | "NOT_AVAILABLE">;
export class VerificationError extends Error {
  constructor(readonly code: FailureCode, message: string) { super(message); }
}
function mismatch(reason: string): never {
  throw new VerificationError("WRONG_DEPLOYMENT", reason);
}
export function stale(): never {
  throw new VerificationError("STALE_CONTEXT", "Verification context or block changed");
}
export function malformed(): never {
  throw new VerificationError("RPC_ERROR", "Malformed local chain response");
}
export function record(value: unknown): Record<string, unknown> {
  if (value === null) mismatch("Required deployment evidence missing");
  if (!value || typeof value !== "object" || Array.isArray(value)) malformed();
  return value as Record<string, unknown>;
}
export function quantity(value: unknown): bigint {
  if (typeof value !== "string" || !/^0x(0|[1-9a-fA-F][0-9a-fA-F]{0,63})$/.test(value)) malformed();
  return BigInt(value);
}
export function bytes(value: unknown): Hex {
  if (typeof value !== "string" || !/^0x(?:[0-9a-fA-F]{2})+$/.test(value)) malformed();
  return value.toLowerCase() as Hex;
}

// Check freshness on both sides of every await, including injected providers
// that cannot be cancelled. No retry or shared public/wallet response cache.
export function bounded(transport: ReadTransport, scope: Scope): ReadTransport {
  return async (method, params) => {
    if (!scope.isCurrent()) stale();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error()), readTimeoutMs);
      });
      return await Promise.race([transport(method, params), timeout]);
    } catch {
      throw new VerificationError("RPC_ERROR", "Deployment read failed or timed out");
    } finally {
      clearTimeout(timer);
      if (!scope.isCurrent()) stale();
    }
  };
}

async function checkChain(read: ReadTransport, manifest: DeploymentManifest) {
  if (quantity(await read("eth_chainId", [])) !== BigInt(manifest.chainId))
    throw new VerificationError("WRONG_CHAIN", "Expected local chain 31337");
}

export async function blockAt(read: ReadTransport, tag: Hex | "latest") {
  const response = await read("eth_getBlockByNumber", [tag, false]);
  if (response === null && tag !== "0x0")
    throw new VerificationError("NOT_AVAILABLE", "Required block unavailable. Refresh after synchronization.");
  const block = record(response);
  const blockNumber = quantity(block.number);
  const digest = hash(block.hash);
  if (!digest.ok || BigInt(digest.value) === 0n) malformed();
  if (tag !== "latest" && blockNumber !== BigInt(tag)) mismatch("Wrong canonical height");
  const ref: BlockRef = { blockNumber, blockHash: digest.value, timestamp: quantity(block.timestamp) };
  return { ref, transactions: block.transactions };
}

async function checkAnchor(read: ReadTransport, anchor: BlockRef) {
  const current = await blockAt(read, toHex(anchor.blockNumber));
  if (!sameBlock(current.ref, anchor)) stale();
}

async function checkCreation(
  read: ReadTransport, tag: Hex, operator: Hex, target: Hex,
  anchor: DeploymentManifest["tokenDeployments"]["tokenA"],
  prefix: typeof creation.token | typeof creation.pool, suffix: Hex, expectedCode: Hex,
) {
  const receipt = record(await read("eth_getTransactionReceipt", [anchor.txHash]));
  const tx = record(await read("eth_getTransactionByHash", [anchor.txHash]));
  const height = BigInt(anchor.block);
  const canonical = await blockAt(read, toHex(height));
  if (quantity(receipt.status) !== 1n || bytes(receipt.contractAddress) !== target ||
      bytes(receipt.transactionHash) !== anchor.txHash || bytes(tx.hash) !== anchor.txHash ||
      ![receipt, tx].every(item => item.to === null && bytes(item.from) === operator &&
        quantity(item.blockNumber) === height && bytes(item.blockHash) === anchor.blockHash) ||
      canonical.ref.blockHash !== anchor.blockHash || !Array.isArray(canonical.transactions) ||
      !canonical.transactions.some(id => typeof id === "string" && id.toLowerCase() === anchor.txHash) ||
      quantity(tx.value) !== 0n || (tx.chainId != null && quantity(tx.chainId) !== 31337n))
    mismatch("Invalid creation transaction, receipt or canonical block");

  const input = bytes(tx.input);
  const boundary = 2 + prefix.bytes * 2;
  if (input.slice(boundary) !== suffix.slice(2) || keccak256(input.slice(0, boundary) as Hex) !== prefix.hash)
    mismatch("Creation code or constructor arguments differ");
  const code = await read("eth_getCode", [target, tag]);
  if (code === "0x" || code === null || keccak256(bytes(code)) !== expectedCode)
    mismatch("Runtime code mismatch");
}

async function getters(read: ReadTransport, tag: Hex, to: Hex, abi: Abi,
  expected: Record<string, string | bigint | number>) {
  for (const [functionName, result] of Object.entries(expected)) {
    const data = encodeFunctionData({ abi, functionName });
    const response = await read("eth_call", [{ to, data }, tag]);
    // Exact canonical ABI equality also rejects truncated and trailing bytes.
    if (bytes(response) !== encodeFunctionResult({ abi, functionName, result }))
      mismatch("Unexpected contract getter " + functionName);
  }
}

async function checkContracts(read: ReadTransport, m: DeploymentManifest, anchor: BlockRef, operator: Hex) {
  const tag = toHex(anchor.blockNumber);
  const genesis = await blockAt(read, "0x0");
  if (genesis.ref.blockHash !== m.genesisBlockHash) mismatch("Genesis mismatch");
  const supply = 1_000_000n * TOKEN_UNIT;
  for (const [key, token, letter] of [
    ["tokenA", m.tokenAAddress, "A"], ["tokenB", m.tokenBAddress, "B"],
  ] as const) {
    const name = "DeFiScope Demo " + letter;
    const symbol = "DEMO-" + letter;
    const args = encodeDeployData({ abi: DemoTokenAbi, bytecode: "0x", args: [name, symbol, supply, operator] });
    await checkCreation(read, tag, operator, token, m.tokenDeployments[key], creation.token, args, m.codeHashes[key]);
    await getters(read, tag, token, DemoTokenAbi, { name, symbol, decimals: 18, totalSupply: supply });
  }
  const args = encodeDeployData({ abi: AMMPoolAbi, bytecode: "0x", args: [m.tokenAAddress, m.tokenBAddress] });
  await checkCreation(read, tag, operator, m.poolAddress, {
    block: m.deploymentBlock, blockHash: m.deploymentBlockHash, txHash: m.deploymentTxHash,
  }, creation.pool, args, m.codeHashes.pool);
  await getters(read, tag, m.poolAddress, AMMPoolAbi, {
    tokenA: m.tokenAAddress, tokenB: m.tokenBAddress, name: "DeFiScope LP Token",
    symbol: "DSLP", decimals: 18, feeBps: FEE_BPS, maxRaw: MAX_RAW,
  });
}

// Public Anvil account zero is the G45 operator. Never request accounts from
// the wallet here. The future session layer owns consent and account selection.
export async function verifyDeployment(input: unknown, scope: Scope, publicRead: ReadTransport,
  walletRead?: ReadTransport): Promise<Result<VerifiedDeployment>> {
  const parsed = validateDeployment(input);
  if (!parsed.ok) return parsed;
  const m = parsed.value;
  const pair = configuredPool(m);
  if (!pair.ok) return pair;
  const generation = scope.generation;
  try {
    if (!Number.isSafeInteger(generation) || generation < 0) stale();
    if (walletRead !== undefined && typeof walletRead !== "function") malformed();
    if (walletRead === publicRead) mismatch("Distinct channels required");
    const local = bounded(publicRead, scope);
    const wallet = walletRead && bounded(walletRead, scope);
    await checkChain(local, m);
    if (wallet) await checkChain(wallet, m);
    const { ref: head } = await blockAt(local, "latest");
    const block = scope.anchor ?? head;
    if (block.blockNumber > head.blockNumber) stale();
    if (scope.anchor) await checkAnchor(local, block);
    if (block.blockNumber < BigInt(m.deploymentBlock)) mismatch("Head predates pool creation");
    const accounts = await local("eth_accounts", []);
    if (!Array.isArray(accounts)) malformed();
    const operator = address(accounts[0]);
    if (!operator.ok) mismatch("Missing local operator");
    await checkContracts(local, m, block, operator.value);
    if (wallet) {
      await checkAnchor(wallet, block);
      await checkContracts(wallet, m, block, operator.value);
      await checkChain(wallet, m);
      await checkAnchor(wallet, block);
    }
    await checkChain(local, m);
    await checkAnchor(local, block);
    if (!scope.isCurrent()) stale();
    return ok({ ...pair.value, manifest: m, generation, block, channel: wallet ? "public+wallet" : "public" });
  } catch (error) {
    if (error instanceof VerificationError)
      return { ok: false, error: { code: error.code, message: error.message } };
    return { ok: false, error: { code: "RPC_ERROR", message: "Deployment verification failed" } };
  }
}

// A complete observation reloads the manifest before publication. No previous
// successful deployment can substitute for a missing or rotated run.
export async function verifyLocalDeployment(scope: Scope, walletRead?: ReadTransport,
  fetcher: typeof fetch = fetch): Promise<Result<VerifiedDeployment>> {
  if (!scope.isCurrent())
    return { ok: false, error: { code: "STALE_CONTEXT", message: "Verification context changed" } };
  const initial = await loadDeployment(fetcher);
  if (!initial.ok) return initial;
  const local = createLocalClient(initial.value, fetcher);
  if (!local.ok) return local;
  const verified = await verifyDeployment(initial.value, scope, local.value, walletRead);
  if (!verified.ok) return verified;
  const current = await loadDeployment(fetcher);
  if (!current.ok) return current;
  if (!scope.isCurrent() || JSON.stringify(current.value) !== JSON.stringify(initial.value))
    return { ok: false, error: { code: "STALE_CONTEXT", message: "Deployment changed during verification" } };
  return verified;
}
