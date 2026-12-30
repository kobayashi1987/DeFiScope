import assert from 'node:assert/strict'
import test from 'node:test'
import { deploymentPlan } from './deploy-local.mjs'
import { openSession, RPC } from './local-rpc.mjs'
import { mock, phases, seed, unit, a, b } from './mock-ledger.mjs'

async function run(ledger, fixture) {
  const plan = deploymentPlan(fixture)
  const session = await openSession({ url: RPC, assertOwner() {}, signal: new AbortController().signal,
    deploymentId: 'test-only', rpc: ledger.rpc, authorize: plan.authorize })
  return plan.execute(session)
}

test('empty deployment has nine ordered writes and never approves', async () => {
  const ledger = mock()
  const { evidence, state } = await run(ledger, 'empty')
  assert.deepEqual(evidence.map(e => e.phase), phases.slice(0, 9))
  assert.equal(ledger.writes.length, 9)
  assert.deepEqual(state.reserves, ['0','0'])
  assert.deepEqual(state.tokens[0].balances, [970000n,10000n,10000n,10000n,0n].map(v => String(v * unit)))
})
test('default seeded deployment verifies all twelve payloads and both quote directions', async () => {
  const ledger = mock()
  const { evidence, state } = await run(ledger)
  assert.deepEqual(evidence.map(e => e.phase), phases)
  assert.equal(ledger.writes.length, 12)
  assert.deepEqual(state.reserves, [String(seed),String(seed)])
  assert.deepEqual(state.lpBalances, ['0',String(seed),'0','0','0'])
  assert.deepEqual(ledger.reads.filter(([fn, tag]) => fn === 'quoteSwap' && tag === '0xc'),
    [['quoteSwap','0xc',a,10n*unit],['quoteSwap','0xc',b,10n*unit]])
})
test('unknown fixture rejected', () => assert.throws(() => deploymentPlan('other'), /Unknown/))
for (const [fault, count, error] of [
  ['timeout',4,/timeout/], ['no hash',2,/Missing transaction/], ['replacement',3,/receipt/],
  ['bad input',1,/transaction mismatch/], ['bad sender',4,/transaction mismatch/],
  ['bad target',4,/transaction mismatch/], ['duplicate',2,/creation address/],
  ['code',1,/runtime code/], ['pair',3,/pool state/], ['gas',3,/gas/],
  ['bad grant',5,/Funding mismatch/], ['approval',11,/receipt/], ['allowance',11,/allowance/],
  ['seed revert',12,/receipt/], ['missing event',12,/seed events/], ['chain',10,/Wrong chain/],
  ['surplus',12,/funding/], ['unspent',12,/allowance/], ['quote',12,/quote/],
  ['changed head',12,/Snapshot block changed/], ['wrong emitter',12,/seed events/],
  ['bad revert',9,/Unexpected read failure/],
]) {
  test(fault + ' stops without retry or next send', async () => {
    const ledger = mock(fault)
    await assert.rejects(run(ledger), error)
    assert.equal(ledger.writes.length, count)
  })
}
