import test from "node:test";
import assert from "node:assert/strict";
import { receiptOutcome, submissionOutcome } from "../../src/domain/lifecycle.js";
import { block, context, other, txHash, valid } from "./fixtures.js";

const original = { hash: txHash, context };
const receipt = { ...original, block, status: "success" } as const;
test("FE46-04 submitted stays pending until receipt evidence matches", () => {
  assert.deepEqual(submissionOutcome({ ...original, status: "submitted" }), { ...original, status: "pending" });
  assert.equal(valid(receiptOutcome(original, receipt)).status, "confirmed");
  assert.equal(valid(receiptOutcome(original, { ...receipt, status: "reverted" })).status, "reverted");
});
test("FE46-04 replacement, changed context and invalid receipt blocks fail", () => {
  for (const patch of [{ hash: block.blockHash }, { context: { ...context, account: other } },
    { context: { ...context, generation: 99 } }, { block: { ...block, blockNumber: -1n } }])
    assert.equal(receiptOutcome(original, { ...receipt, ...patch }).ok, false);
});
test("FE46-04 unknown retains original context and only a known hash", () => {
  const uncertain = { status: "submissionUnknown", context,
    error: { code: "SUBMISSION_UNKNOWN", message: "No response" } } as const;
  const unknown = submissionOutcome(uncertain);
  assert.equal(unknown.status, "unknown");
  assert.equal("hash" in unknown, false);
  assert.deepEqual(submissionOutcome({ ...uncertain, hash: txHash }),
    { ...uncertain, hash: txHash, status: "unknown" });
});
test("FE46-04 blocked and rejected are pre-submission outcomes", () => {
  const rejected = { status: "rejected", error: { code: "REJECTED", message: "Declined" } } as const;
  const blocked = { status: "blocked", error: { code: "STALE_CONTEXT", message: "Changed" } } as const;
  assert.deepEqual(submissionOutcome(rejected), rejected);
  assert.deepEqual(submissionOutcome(blocked), blocked);
});
