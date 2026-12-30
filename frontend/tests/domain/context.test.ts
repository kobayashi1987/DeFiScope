import test from "node:test";
import assert from "node:assert/strict";
import { MAX_RAW, UINT256_MAX } from "../../src/domain/constants.js";
import {
  checkSnapshot, checkPosition, historyKey, sameContext, sessionContext,
} from "../../src/domain/context.js";
import { account, block, context, other, position, publicContext, snapshot, txHash, valid } from "./fixtures.js";

const second = valid(sessionContext({ ...context, deploymentId: "abcdef12-abcd-4abc-aabb-123456789abc" }));
test("FE46-05 normalized account, explicit wrong chain and bounded generation", () => {
  assert.equal(valid(sessionContext({ ...context, account: "0x" + "AB".repeat(20) })).account, account);
  const wrong = sessionContext({ ...context, chainId: 1 });
  assert.ok(!wrong.ok && wrong.error.code === "WRONG_CHAIN");
  for (const generation of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1, "0"])
    assert.equal(sessionContext({ ...context, generation }).ok, false);
  for (const bad of [null, {}, { ...context, deploymentId: "unknown" }, { ...context, account: undefined }])
    assert.equal(sessionContext(bad).ok, false);
});
test("FE46-05 public snapshot has no synthetic account or position", () => {
  const publicSnapshot = valid(checkSnapshot({ ...snapshot, context: publicContext }));
  assert.equal(publicSnapshot.position, undefined);
  assert.equal(checkPosition(publicSnapshot, position).ok, false);
  assert.equal(valid(checkSnapshot({ ...snapshot, position })).position?.lpBalance, 0n);
  assert.equal(checkPosition(snapshot, { ...position, allowanceA: UINT256_MAX }).ok, true);
});
test("FE46-05 stale account, deployment, generation, pool or block rejected", () => {
  for (const changed of [second, publicContext, { ...context, generation: 1 }, { ...context, account: other }])
    assert.equal(sameContext(context, changed), false);
  for (const changed of [{ ...position, context: { ...context, account: other } },
    { ...position, context: { ...context, generation: 1 } }, { ...position, poolAddress: other },
    ...[{ ...block, blockHash: txHash }, { ...block, blockNumber: 13n }, { ...block, timestamp: 119n }]
      .map(ref => ({ ...position, block: ref }))]) {
    const result = checkSnapshot({ ...snapshot, position: changed });
    assert.ok(!result.ok && result.error.code === "STALE_CONTEXT");
  }
});
test("FE46-05 mixed states, excessive LP ownership, wrong pair and deficits fail", () => {
  const physical = { block, balanceA: 4n, balanceB: 7n };
  assert.equal(checkSnapshot({ ...snapshot, physical }).ok, true);
  assert.equal(checkSnapshot({ ...snapshot, reserveA: 0n, reserveB: 0n, totalShares: 0n }).ok, true);
  for (const patch of [{ reserveB: 0n }, { totalShares: MAX_RAW + 1n }, { tokenB: snapshot.tokenA },
    { feeBps: 31n }, { maxRaw: 1n }, { physical: { ...physical, balanceA: 2n } },
    { physical: { ...physical, block: { ...block, blockHash: txHash } } },
    { position: { ...position, lpBalance: 4n } }, { position: { ...position, allowanceB: -1n } }])
    assert.equal(checkSnapshot({ ...snapshot, ...patch }).ok, false);
});
test("FE46-05 event identity includes deployment, chain, transaction and log index", () => {
  const event = { ...context, txHash, logIndex: 2n };
  const key = historyKey(event);
  assert.deepEqual(JSON.parse(key), [context.deploymentId, 31337, txHash, "2"]);
  assert.notEqual(key, historyKey({ ...event, deploymentId: second.deploymentId }));
  assert.notEqual(key, historyKey({ ...event, txHash: block.blockHash }));
  assert.notEqual(key, historyKey({ ...event, logIndex: 3n }));
});
