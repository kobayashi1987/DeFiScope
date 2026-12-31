import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { decodeFunctionData, encodeFunctionResult } from 'viem'
import { deploymentPlan } from '../../scripts/deploy-local.mjs'
import { openSession, RPC } from '../../scripts/local-rpc.mjs'
import { mock } from '../../scripts/mock-ledger.mjs'
import { verifiedSetup } from '../../scripts/verify-deployment.mjs'
import { AMMPoolAbi, DemoTokenAbi } from '../../build/adapter-test/src/generated/abi.js'
import { loadDeployment } from '../../build/adapter-test/src/config/loadDeployment.js'
import { createLocalClient } from '../../build/adapter-test/src/adapters/chain/localClient.js'
import { verifyDeployment, verifyLocalDeployment } from '../../build/adapter-test/src/adapters/chain/deploymentVerifier.js'

// Generate independent G45 ledgers entirely in memory. Only their read side is
// available to the verifier, and only after all simulated setup has completed.
async function fixture(kind = 'seeded') {
  const ledger = mock()
  const plan = deploymentPlan(kind)
  const session = await openSession({ url: RPC, assertOwner() {}, signal: new AbortController().signal,
    deploymentId: randomUUID(), rpc: ledger.rpc, authorize: plan.authorize })
  const { manifest } = await verifiedSetup(session, plan.execute, () => {})
  return { manifest, rpc: ledger.rpc }
}
const local = await fixture()
const wallet = await fixture()
const { manifest: m } = local
const scope = { generation: 7, isCurrent: () => true }
const bad = '0x' + 'ff'.repeat(32)
const path = '/generated/deployment.local.json'
const allowed = ['eth_chainId', 'eth_accounts', 'eth_getTransactionReceipt', 'eth_getTransactionByHash',
  'eth_getCode', 'eth_getBlockByNumber', 'eth_call']

function channel(ledger, alter = (_, value) => value) {
  const trace = []
  const read = async (method, params) => {
    trace.push({ method, params })
    assert.ok(allowed.includes(method))
    const result = structuredClone(await ledger.rpc(method, params))
    return alter(method, result, params, trace)
  }
  return { read, trace }
}
function success(result) {
  assert.equal(result.ok, true, JSON.stringify(result.error))
  return result.value
}
function failure(result, code) {
  assert.equal(result.ok, false)
  assert.equal(result.error.code, code)
  return result.error
}
function server(read, config = () => m) {
  const calls = []
  let loads = 0
  const fetcher = async (url, options) => {
    calls.push({ url, options })
    if (url === path) return Response.json(config(++loads))
    assert.equal(url, RPC)
    const { method, params, id } = JSON.parse(options.body)
    return Response.json({ jsonrpc: '2.0', id, result: await read(method, params) })
  }
  return { calls, fetcher }
}

test('CGA02 absent, redirected, malformed and failed responses never create a fallback', async () => {
  for (const response of [new Response(null, { status: 404 }), { ok: true, redirected: true },
    new Response('<html>missing</html>'), new Response('null')]) {
    const result = await loadDeployment(async () => response)
    failure(result, response.ok && !response.redirected ? 'WRONG_DEPLOYMENT' : 'NOT_AVAILABLE')
  }
  const error = failure(await loadDeployment(async () => { throw Error('sensitive') }), 'NOT_AVAILABLE')
  assert.doesNotMatch(error.message, /sensitive/)
})

test('CGA02 invalid G45 fields stop before any RPC or selected provider access', async () => {
  const ch = channel(local)
  for (const patch of [{ rpcUrl: RPC + '/' }, { rpcUrl: 'https://example.invalid' },
    { rpcUrl: 'http://127.0.0.1:8545@localhost' }, { chainId: 1 }, { schemaVersion: 2 },
    { abiVersion: 'sha256:' + '0'.repeat(64) }, { tokenAAddress: m.tokenBAddress },
    { poolAddress: '0x' + '00'.repeat(20) }, { genesisBlockHash: '0x1' },
    { deploymentBlock: '03' }, { tokenDeployments: {} }, { extra: true }]) {
    const input = { ...m, ...patch }
    const http = server(ch.read, () => input)
    failure(createLocalClient(input, http.fetcher), 'WRONG_DEPLOYMENT')
    failure(await verifyLocalDeployment(scope, ch.read, http.fetcher), 'WRONG_DEPLOYMENT')
    assert.deepEqual(http.calls.map(x => x.url), [path])
  }
  assert.equal(ch.trace.length, 0)
})

test('CGA02–04 fixed manifest and Viem POST policy, complete public provenance', async () => {
  const ch = channel(local)
  const http = server(ch.read)
  const verified = success(await verifyLocalDeployment(scope, undefined, http.fetcher))
  assert.equal(verified.channel, 'public')
  assert.equal(verified.generation, 7)
  assert.deepEqual(verified.manifest, m)
  assert.equal(verified.block.blockNumber, 12n)
  assert.equal(verified.block.timestamp, 1800000012n)
  assert.equal(http.calls.filter(x => x.url === path).length, 2)
  for (const { url, options } of http.calls) {
    assert.equal(options.cache, 'no-store')
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    assert.ok(options.signal instanceof AbortSignal)
    if (url === path) assert.equal(options.mode, 'same-origin')
    else {
      assert.equal(url, RPC)
      assert.equal(options.method, 'POST')
      assert.deepEqual(Object.keys(options.headers), ['Content-Type'])
    }
  }
  assert.equal(ch.trace[0].method, 'eth_chainId')
  assert.deepEqual(ch.trace.slice(-2).map(x => x.method), ['eth_chainId', 'eth_getBlockByNumber'])
})

test('CGA02 changed run or identity with unchanged ID cannot publish', async () => {
  for (const patch of [{ deploymentId: randomUUID() }, { codeHashes: { ...m.codeHashes, pool: bad } },
    { fixture: 'empty' }]) {
    const http = server(channel(local).read, n => n === 1 ? m : { ...m, ...patch })
    failure(await verifyLocalDeployment(scope, undefined, http.fetcher), 'STALE_CONTEXT')
  }
})

test('CGA03 wrong or noncanonical chain stops at first request', async () => {
  for (const value of ['0x1', '0x07a69', 31337, '0x7a69junk', null]) {
    const ch = channel(local, () => value)
    failure(await verifyDeployment(m, scope, ch.read), value === '0x1' ? 'WRONG_CHAIN' : 'RPC_ERROR')
    assert.deepEqual(ch.trace, [{ method: 'eth_chainId', params: [] }])
  }
})

test('CGA03 read allowlist, no retry, no raw diagnostics or mismatched RPC envelopes', async () => {
  for (const payload of [{ jsonrpc: '2.0', id: 99, result: '0x7a69' }, { id: 1, result: '0x7a69' },
    { jsonrpc: '2.0', id: 1, error: { message: 'sensitive' } }]) {
    let calls = 0
    const client = success(createLocalClient(m, async () => { calls++; return Response.json(payload) }))
    await assert.rejects(client('eth_sendTransaction', []))
    assert.equal(calls, 0)
    const error = failure(await verifyDeployment(m, scope, client), 'RPC_ERROR')
    assert.doesNotMatch(error.message, /sensitive/)
    assert.equal(calls, 1)
  }
})

test('CGA04 empty deployment is verified independently of funding and seed state', async () => {
  const empty = await fixture('empty')
  const value = success(await verifyDeployment(empty.manifest, scope, channel(empty).read))
  assert.equal(value.block.blockNumber, 9n)
  assert.equal(value.manifest.deploymentBlock, '3')
})

for (const [label, txHash] of [['A', m.tokenDeployments.tokenA.txHash],
  ['B', m.tokenDeployments.tokenB.txHash], ['pool', m.deploymentTxHash]]) {
  test('CGA05 ' + label + ' creation evidence is mandatory and canonical', async () => {
    for (const [target, change] of [
      ['eth_getTransactionReceipt', () => null],
      ['eth_getTransactionReceipt', x => ({ ...x, status: '0x0' })],
      ['eth_getTransactionReceipt', x => ({ ...x, blockHash: bad })],
      ['eth_getTransactionReceipt', x => ({ ...x, transactionHash: bad })],
      ['eth_getTransactionReceipt', x => ({ ...x, contractAddress: '0x' + 'ff'.repeat(20) })],
      ['eth_getTransactionByHash', x => ({ ...x, from: m.poolAddress })],
      ['eth_getTransactionByHash', x => ({ ...x, to: m.poolAddress })],
      ['eth_getTransactionByHash', x => ({ ...x, value: '0x1' })],
      ['eth_getTransactionByHash', x => ({ ...x, input: '0xff' + x.input.slice(4) })],
      ['eth_getTransactionByHash', x => ({ ...x, input: x.input.slice(0, -2) + 'ff' })],
    ]) {
      const ch = channel(local, (method, x, [id]) => method === target && id === txHash ? change(x) : x)
      failure(await verifyDeployment(m, scope, ch.read), 'WRONG_DEPLOYMENT')
    }
  })
}

test('CGA05 genesis, canonical membership and all runtime code hashes are required', async () => {
  for (const [method, id, patch] of [
    ['eth_getBlockByNumber', '0x0', { hash: bad }],
    ['eth_getBlockByNumber', '0x1', { transactions: [] }],
    ['eth_getBlockByNumber', '0x2', { hash: bad }],
    ['eth_getBlockByNumber', '0x3', { number: '0x4' }],
  ]) {
    const ch = channel(local, (name, x, [arg]) => name === method && arg === id ? { ...x, ...patch } : x)
    failure(await verifyDeployment(m, scope, ch.read), 'WRONG_DEPLOYMENT')
  }
  for (const target of [m.tokenAAddress, m.tokenBAddress, m.poolAddress]) {
    for (const code of ['0x', null, '0x6001']) {
      const ch = channel(local, (name, x, [to]) => name === 'eth_getCode' && to === target ? code : x)
      failure(await verifyDeployment(m, scope, ch.read), 'WRONG_DEPLOYMENT')
    }
  }
})

test('CGA05 each token and pool getter must match the approved ABI value', async () => {
  for (const to of [m.tokenAAddress, m.tokenBAddress, m.poolAddress]) {
    const pool = to === m.poolAddress
    const abi = pool ? AMMPoolAbi : DemoTokenAbi
    const wrong = pool ? { tokenA: m.tokenBAddress, tokenB: m.tokenAAddress, feeBps: 31,
      maxRaw: 1n, decimals: 17, name: 'wrong', symbol: 'wrong' }
      : { totalSupply: 1n, decimals: 17, name: 'wrong', symbol: 'wrong' }
    for (const [functionName, result] of Object.entries(wrong)) {
      const ch = channel(local, (name, x, [call]) => {
        if (name !== 'eth_call' || call.to !== to || decodeFunctionData({ abi, data: call.data }).functionName !== functionName) return x
        return encodeFunctionResult({ abi, functionName, result })
      })
      failure(await verifyDeployment(m, scope, ch.read), 'WRONG_DEPLOYMENT')
    }
  }
})

test('CGA06 independent public and selected-provider checks use one exact mined anchor', async () => {
  const a = channel(local)
  const b = channel(wallet)
  const value = success(await verifyDeployment(m, scope, a.read, b.read))
  assert.equal(value.channel, 'public+wallet')
  for (const { trace } of [a, b]) {
    assert.equal(trace[0].method, 'eth_chainId')
    for (const method of ['eth_getTransactionReceipt', 'eth_getTransactionByHash', 'eth_getCode'])
      assert.equal(trace.filter(x => x.method === method).length, 3)
    assert.equal(trace.filter(x => x.method === 'eth_call').length, 15)
    for (const { method, params } of trace) {
      if (method === 'eth_call' || method === 'eth_getCode') assert.equal(params[1], '0xc')
    }
    assert.deepEqual(trace.at(-1), { method: 'eth_getBlockByNumber', params: ['0xc', false] })
    assert.equal(trace.at(-2).method, 'eth_chainId')
  }
  assert.ok(!b.trace.some(x => x.method === 'eth_accounts' || x.params[0] === 'latest'))
  failure(await verifyDeployment(m, scope, a.read, a.read), 'WRONG_DEPLOYMENT')
})

test('CGA06 wrong wallet network never receives account, code or contract calls', async () => {
  const b = channel(wallet, () => '0x1')
  failure(await verifyDeployment(m, scope, channel(local).read, b.read), 'WRONG_CHAIN')
  assert.deepEqual(b.trace, [{ method: 'eth_chainId', params: [] }])
})

test('CGA06 wallet lag, divergent hash or timestamp, missing receipt and wrong code fail closed', async () => {
  for (const [target, change, error] of [
    ['eth_getBlockByNumber', () => null, 'NOT_AVAILABLE'],
    ['eth_getBlockByNumber', x => ({ ...x, hash: bad }), 'STALE_CONTEXT'],
    ['eth_getBlockByNumber', x => ({ ...x, timestamp: '0x1' }), 'STALE_CONTEXT'],
    ['eth_getTransactionReceipt', () => null, 'WRONG_DEPLOYMENT'],
    ['eth_getCode', () => '0x1234', 'WRONG_DEPLOYMENT'],
    ['eth_call', () => { throw Error('sensitive') }, 'RPC_ERROR'],
  ]) {
    const b = channel(wallet, (method, x) => method === target ? change(x) : x)
    const result = await verifyDeployment(m, scope, channel(local).read, b.read)
    assert.doesNotMatch(failure(result, error).message, /sensitive/)
  }
})

test('CGA06 recheck both channels after reads and reject mid-flight network or anchor changes', async () => {
  for (const changeWallet of [false, true]) {
    for (const target of ['eth_chainId', 'eth_getBlockByNumber']) {
      const alter = (method, x, [tag], trace) => {
        if (method !== target || !trace.some(r => r.method === 'eth_call')) return x
        if (method === 'eth_chainId') return '0x1'
        return tag === '0xc' ? { ...x, hash: bad } : x
      }
      const a = channel(local, changeWallet ? undefined : alter)
      const b = channel(wallet, changeWallet ? alter : undefined)
      failure(await verifyDeployment(m, scope, a.read, b.read),
        target === 'eth_chainId' ? 'WRONG_CHAIN' : 'STALE_CONTEXT')
    }
  }
})

test('CGA06 invalidated selection drops late verification before any further read', async () => {
  let current = true
  const ch = channel(local, (_, x) => { current = false; return x })
  failure(await verifyDeployment(m, { generation: 8, isCurrent: () => current }, ch.read), 'STALE_CONTEXT')
  assert.equal(ch.trace.length, 1)
})

test('CGA02 losing the manifest at publication never reuses an earlier success', async () => {
  const http = server(channel(local).read)
  let loads = 0
  const fetcher = (url, options) => {
    if (url === path && ++loads === 2) return new Response(null, { status: 404 })
    return http.fetcher(url, options)
  }
  failure(await verifyLocalDeployment(scope, undefined, fetcher), 'NOT_AVAILABLE')
  assert.equal(loads, 2)
})

test('CGA06 stalled selected provider has a finite deadline and no retries', { timeout: 10000 }, async () => {
  let attempts = 0
  const stalled = () => { attempts++; return new Promise(() => {}) }
  failure(await verifyDeployment(m, scope, channel(local).read, stalled), 'RPC_ERROR')
  assert.equal(attempts, 1)
})
