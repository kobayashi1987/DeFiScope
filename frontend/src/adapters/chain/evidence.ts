import { decodeEventLog, getAbiItem, toEventSelector, toHex, type Hex } from "viem";
import type { ReceiptRef } from "../../domain/lifecycle.js";
import type { PoolEvent } from "../../domain/models.js";
import type { AccountContext, BlockRange, BlockRef, Hash } from "../../domain/types.js";
import { address, hash, isUint, operationAmount } from "../../domain/validation.js";
import { AMMPoolAbi as abi } from "../../generated/abi.js";
import { blockAt, bytes, malformed, quantity, record, stale } from "./deploymentVerifier.js";
import type { Observation } from "./snapshotReader.js";

const topics = (["Swap", "LiquidityAdded", "LiquidityRemoved"] as const)
  .map(name => toEventSelector(getAbiItem({ abi, name })));

function digest(input: unknown) {
  const result = hash(input);
  if (!result.ok || BigInt(result.value) === 0n) malformed();
  return result.value;
}

function actor(input: unknown) {
  const result = address(input);
  if (!result.ok) malformed();
  return result.value;
}

export function inRange(obs: Observation, range: BlockRange) {
  return range && isUint(range.fromInclusive) && isUint(range.toInclusive) &&
    range.fromInclusive >= BigInt(obs.deployment.manifest.deploymentBlock) &&
    range.toInclusive <= obs.deployment.block.blockNumber &&
    range.toInclusive >= range.fromInclusive && range.toInclusive - range.fromInclusive < 2000n;
}

// Share canonical block reads only within one bounded observation.
function canonicalBlock(obs: Observation) {
  const blocks = new Map<bigint, Awaited<ReturnType<typeof blockAt>>>();
  return async (n: bigint, blockHash: unknown, tx: Hash): Promise<BlockRef> => {
    const block = blocks.get(n) ?? await blockAt(obs.read, toHex(n));
    blocks.set(n, block);
    if (block.ref.blockHash !== digest(blockHash) || !Array.isArray(block.transactions) ||
        !block.transactions.some(id => typeof id === "string" && id.toLowerCase() === tx)) stale();
    return block.ref;
  };
}

export async function receipt(obs: Observation, context: AccountContext, tx: Hash): Promise<ReceiptRef | null> {
  const raw = await obs.read("eth_getTransactionReceipt", [tx]);
  if (raw === null) return null;
  const r = record(raw);
  const n = quantity(r.blockNumber);
  if (digest(r.transactionHash) !== tx || actor(r.from) !== context.account ||
      !inRange(obs, { fromInclusive: n, toInclusive: n })) stale();
  const { tokenA, tokenB, poolAddress, manifest } = obs.deployment;
  if (r.to === null) {
    if (tx !== manifest.deploymentTxHash || actor(r.contractAddress) !== poolAddress) stale();
  } else if (![tokenA, tokenB, poolAddress].includes(actor(r.to))) stale();
  const block = await canonicalBlock(obs)(n, r.blockHash, tx);
  const status = quantity(r.status);
  if (status > 1n) malformed();
  return { context, hash: tx, block, status: status === 1n ? "success" : "reverted" };
}

function decode(topicsIn: unknown, payload: unknown) {
  if (!Array.isArray(topicsIn) || ![2, 3].includes(topicsIn.length)) malformed();
  const [first, ...rest] = topicsIn.map(bytes);
  if (!first || !topics.includes(first) || rest.some(t => !/^0x0{24}[a-f0-9]{40}$/.test(t))) malformed();
  const swap = first === topics[0];
  const data = bytes(payload);
  if (rest.length !== (swap ? 2 : 1) || data.length !== (swap ? 130 : 194)) malformed();
  const eventTopics: [Hex, ...Hex[]] = [first, ...rest];
  return decodeEventLog({ abi, topics: eventTopics, data, strict: true });
}

export async function poolLogs(obs: Observation, range: BlockRange): Promise<readonly PoolEvent[]> {
  const { chainId, deploymentId, poolAddress, tokenA, tokenB } = obs.deployment;
  const logs = await obs.read("eth_getLogs", [{
    address: poolAddress, topics: [topics],
    fromBlock: toHex(range.fromInclusive), toBlock: toHex(range.toInclusive),
  }]);
  if (!Array.isArray(logs)) malformed();
  const canonical = canonicalBlock(obs);
  const events: PoolEvent[] = [];
  for (const entry of logs) {
    const log = record(entry);
    const n = quantity(log.blockNumber);
    if (log.removed !== false || actor(log.address) !== poolAddress ||
        n < range.fromInclusive || n > range.toInclusive) malformed();
    const txHash = digest(log.transactionHash);
    const block = await canonical(n, log.blockHash, txHash);
    const ref = { chainId, deploymentId, poolAddress, block, txHash, logIndex: quantity(log.logIndex) };
    const event = decode(log.topics, log.data);
    if (event.eventName === "Swap") {
      const { amountIn, amountOut } = event.args;
      const tokenIn = actor(event.args.tokenIn);
      if (![tokenA, tokenB].includes(tokenIn) || ![amountIn, amountOut].every(v => operationAmount(v).ok))
        malformed();
      events.push({ ...ref, actor: actor(event.args.actor), kind: "swap", tokenIn, amountIn, amountOut });
    } else if (event.eventName === "LiquidityAdded" || event.eventName === "LiquidityRemoved") {
      const { amountA, amountB, shares } = event.args;
      if (![amountA, amountB, shares].every(v => operationAmount(v).ok)) malformed();
      events.push({ ...ref, actor: actor(event.args.actor), amountA, amountB, shares,
        kind: event.eventName === "LiquidityAdded" ? "add" : "remove" });
    } else malformed();
  }
  return events;
}
