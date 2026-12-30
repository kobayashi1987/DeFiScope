import { FEE_BPS, LOCAL_CHAIN_ID, MAX_RAW } from "./constants.js";
import { invalid, ok } from "./errors.js";
import type { Result } from "./errors.js";
import type { PoolEvent, PoolSnapshot, Position, SnapshotRef } from "./models.js";
import type { BlockRef, SessionContext } from "./types.js";
import { address, blockRef, isDeploymentId, isUint } from "./validation.js";

export function sessionContext(input: unknown): Result<SessionContext> {
  if (!input || typeof input !== "object" || !("deploymentId" in input) ||
      !("chainId" in input) || !("generation" in input)) return invalid("context", "InvalidContext");
  const { deploymentId, chainId, generation } = input;
  if (chainId !== LOCAL_CHAIN_ID)
    return { ok: false, error: { code: "WRONG_CHAIN", message: "Expected local chain 31337" } };
  if (!isDeploymentId(deploymentId) || typeof generation !== "number" ||
      !Number.isSafeInteger(generation) || generation < 0) return invalid("context", "InvalidContext");
  const context = { deploymentId, chainId: LOCAL_CHAIN_ID, generation } as const;
  if (!("account" in input)) return ok(context);
  const account = address(input.account);
  return account.ok ? ok({ ...context, account: account.value }) : account;
}

export function sameContext(a: SessionContext, b: SessionContext): boolean {
  return a.deploymentId === b.deploymentId && a.chainId === b.chainId &&
    a.generation === b.generation && a.account === b.account;
}

export function sameBlock(a: BlockRef, b: BlockRef): boolean {
  return a.blockNumber === b.blockNumber && a.blockHash === b.blockHash && a.timestamp === b.timestamp;
}

export function sameSnapshot(a: SnapshotRef, b: SnapshotRef): boolean {
  return sameContext(a.context, b.context) && sameBlock(a.block, b.block) && a.poolAddress === b.poolAddress;
}

function stale(): Result<never> {
  return { ok: false, error: { code: "STALE_CONTEXT", message: "Snapshot provenance changed" } };
}

export function checkPosition(snapshot: PoolSnapshot, position: Position): Result<Position> {
  if (!sameSnapshot(snapshot, position)) return stale();
  if (!address(position.context.account).ok || !isUint(position.lpBalance) ||
      position.lpBalance > snapshot.totalShares ||
      ![position.balanceA, position.balanceB, position.allowanceA, position.allowanceB].every(isUint))
    return invalid("position", "InvalidPosition");
  return ok(position);
}

// Consistency checks on normalized domain records, not verification of live chain identity.
export function checkSnapshot(snapshot: PoolSnapshot): Result<PoolSnapshot> {
  const { context, block, tokenA, tokenB, poolAddress, physical, position } = snapshot;
  const session = sessionContext(context);
  if (!session.ok) return session;
  const ref = blockRef(block);
  if (!ref.ok) return ref;
  if (!sameContext(context, session.value) || !sameBlock(block, ref.value)) return stale();
  const addresses = [tokenA, tokenB, poolAddress];
  const values = [snapshot.reserveA, snapshot.reserveB, snapshot.totalShares];
  if (!addresses.every(a => address(a).ok && a === a.toLowerCase()) || new Set(addresses).size !== 3 ||
      snapshot.feeBps !== FEE_BPS || snapshot.maxRaw !== MAX_RAW ||
      !values.every(v => isUint(v) && v <= MAX_RAW) ||
      !(values.every(v => v === 0n) || values.every(v => v > 0n)))
    return invalid("pool", "InvalidPoolState");
  if (physical) {
    if (!sameBlock(physical.block, block)) return stale();
    if (!isUint(physical.balanceA) || !isUint(physical.balanceB)) return invalid("physical", "InvalidAmount");
    if (physical.balanceA < snapshot.reserveA || physical.balanceB < snapshot.reserveB)
      return invalid("physical", "ReserveDeficit");
  }
  if (position) {
    const checked = checkPosition(snapshot, position);
    if (!checked.ok) return checked;
  }
  return ok(snapshot);
}

export function historyKey(event: Pick<PoolEvent, "deploymentId" | "chainId" | "txHash" | "logIndex">): string {
  return JSON.stringify([event.deploymentId, event.chainId, event.txHash, event.logIndex.toString()]);
}
