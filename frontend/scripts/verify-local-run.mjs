// P45-5. Foreground one-shot local checks. No host, account or signing options.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { runLocal, testWrongChain } from './local-controller.mjs'
import { checkInterfaces, verifiedSetup, verifyDeployment } from './verify-deployment.mjs'
import { deploymentPlan } from './deploy-local.mjs'

const root = new URL('../../', import.meta.url)
const active = new URL('frontend/public/generated/deployment.local.json', root)
const directory = new URL('.local/evidence/', root)
function save(label, data) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const file = label + '-' + randomUUID() + '.json'
  writeFileSync(new URL(file, directory), JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  console.log(file)
}
function stopped() {
  for (const path of [active, new URL('.local/session.json', root), new URL('.local/deployment.lock', root)])
    assert(!existsSync(path), 'Session cleanup incomplete')
}
async function main() {
  const [mode, prior] = process.argv.slice(2)
  assert.equal(process.argv.length, mode === 'seeded' ? 4 : 3)
  if (mode === 'seeded') assert.match(prior, /^empty-[a-f0-9-]{36}\.json$/)
  stopped()
  checkInterfaces()
  if (mode === 'wrong-chain') {
    const result = await testWrongChain()
    stopped()
    console.log(result)
    save(mode, result)
    return
  }
  assert(['empty', 'seeded'].includes(mode))
  const plan = deploymentPlan(mode)
  const negatives = {}
  const result = await runLocal(async (session, _signal, publish) => {
    const { read } = session
    console.log('Verified owned local chain', await read('eth_chainId'), await read('web3_clientVersion'))
    if (mode === 'seeded') {
      const old = JSON.parse(readFileSync(new URL(prior, directory), 'utf8')).manifest
      assert.equal(old.fixture, 'empty')
      assert.notEqual(session.deploymentId, old.deploymentId)
      const receipt = await read('eth_getTransactionReceipt', [old.deploymentTxHash])
      const code = await read('eth_getCode', [old.poolAddress, 'latest'])
      assert.equal(receipt, null)
      assert.equal(code, '0x')
      await assert.rejects(verifyDeployment(old, session), /Stale deployment ID/)
      if (session.genesis !== old.genesisBlockHash) {
        await assert.rejects(verifyDeployment({ ...old, deploymentId: session.deploymentId }, session), /Genesis mismatch/)
        negatives.genesis = 'rejected'
      }
      negatives.stale = { priorDeploymentId: old.deploymentId, rejected: true, receipt, code }
    }
    const verified = await verifiedSetup(session, plan.execute, publish)
    const current = JSON.parse(readFileSync(active, 'utf8'))
    assert.deepEqual(verified.manifest, current)
    const { block, hash } = await verifyDeployment(current, session)
    assert.equal(hash, verified.state.hash)
    const invalid = '0x' + 'ff'.repeat(32)
    const copies = {
      abi: [{ abiVersion: 'sha256:' + '0'.repeat(64) }, /abiVersion/],
      code: [{ codeHashes: { ...current.codeHashes, pool: invalid } }, /Runtime code mismatch/],
      pair: [{ tokenAAddress: current.tokenBAddress, tokenBAddress: current.tokenAAddress }, /creation receipt/],
      receipt: [{ deploymentTxHash: invalid }, /creation receipt/],
      chain: [{ chainId: 31338 }, /chainId/],
      endpoint: [{ rpcUrl: current.rpcUrl + '/' }, /rpcUrl/],
    }
    for (const [label, [patch, reason]] of Object.entries(copies)) {
      await assert.rejects(verifyDeployment({ ...current, ...patch }, session), reason)
      negatives[label] = 'rejected'
    }
    assert.deepEqual(JSON.parse(readFileSync(active, 'utf8')), current)
    const head = await read('eth_getBlockByNumber', ['latest', false])
    assert.equal(head.hash, hash)
    assert.equal(BigInt(block), BigInt(mode === 'empty' ? 9 : 12))
    const nonces = await Promise.all(session.accounts.map(who => read('eth_getTransactionCount', [who, 'pending'])))
    assert.deepEqual(nonces.map(Number), [9, mode === 'empty' ? 0 : 3, 0, 0])
    const receipts = []
    for (const anchor of verified.evidence) {
      const r = await read('eth_getTransactionReceipt', [anchor.transactionHash])
      assert.equal(r.status, '0x1')
      assert.equal(r.blockHash, anchor.blockHash)
      receipts.push({ ...anchor, status: r.status, from: r.from, to: r.to, contractAddress: r.contractAddress })
    }
    await session.validate()
    return { ...verified, evidence: receipts, negatives, nonces: nonces.map(Number), revalidated: true }
  }, { authorize: plan.authorize })
  stopped()
  save(mode, result)
  console.log(mode, result.deploymentId, result.state, negatives)
}
await main()
