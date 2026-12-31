import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter, getEventListeners } from 'node:events'
import { WalletSession } from '../../build/adapter-test/src/adapters/wallet/WalletSession.js'
import { deploymentPlan } from '../../scripts/deploy-local.mjs'
import { openSession, RPC } from '../../scripts/local-rpc.mjs'
import { mock } from '../../scripts/mock-ledger.mjs'
import { verifiedSetup } from '../../scripts/verify-deployment.mjs'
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

const A = '0x' + 'ab'.repeat(20)
const B = '0x' + 'cd'.repeat(20)
const prompt = 'eth_requestAccounts'
const reads = ['eth_accounts', 'eth_chainId', 'eth_getBlockByNumber', 'eth_getTransactionReceipt',
  'eth_getTransactionByHash', 'eth_getCode', 'eth_call']
const events = ['accountsChanged', 'chainChanged', 'disconnect', 'connect']
class Provider extends EventEmitter {
  addresses = [A, B]
  chain = '0x7a69'
  trace = []
  alter = (_, value) => value
  async request({ method, params }) {
    this.trace.push(method)
    const value = method === prompt || method === 'eth_accounts' ? this.addresses
      : method === 'eth_chainId' ? this.chain : await wallet.rpc(method, params)
    return this.alter(method, structuredClone(value))
  }
  get prompts() { return this.trace.filter(x => x === prompt).length }
}
function setup(provider = new Provider()) {
  const host = new EventTarget()
  host.ethereum = provider
  const trace = []
  const config = { current: local.manifest }
  const fetcher = async (url, options) => {
    if (url === '/generated/deployment.local.json')
      return config.current ? Response.json(config.current) : new Response(null, { status: 404 })
    assert.equal(url, RPC)
    const { id, method, params } = JSON.parse(options.body)
    trace.push(method)
    return Response.json({ jsonrpc: '2.0', id, result: await local.rpc(method, params) })
  }
  const session = new WalletSession(host, fetcher)
  return { host, provider, session, config, trace, fetcher }
}
function announce(host, provider, uuid = randomUUID(), name = 'Local') {
  host.dispatchEvent(new CustomEvent('eip6963:announceProvider',
    { detail: { provider, info: { name, uuid, icon: '<script>' } } }))
  return uuid
}
function failed(result, code) {
  assert.equal(result.ok, false)
  assert.equal(result.error.code, code)
}
async function blocked(session, provider) {
  const before = [...provider.trace]
  const result = await session.requestWrite({ target: A, value: 10n, data: '0xdead' }, session.guard.ready().value)
  assert.equal(result.status, 'blocked')
  assert.equal(result.error.code, 'NOT_IMPLEMENTED')
  assert.deepEqual(provider.trace, before)
  assert.ok(before.every(method => reads.includes(method) || method === prompt))
}
function settled(session) {
  return new Promise(resolve => {
    const off = session.subscribeContext(state => {
      if (['verifying', 'connecting'].includes(session.status().status)) return
      off()
      resolve(state)
    })
  })
}
function pause(provider, target) {
  const entered = Promise.withResolvers()
  const release = Promise.withResolvers()
  provider.alter = async (method, value) => {
    if (method === target) {
      provider.alter = (_, x) => x
      entered.resolve()
      await release.promise
    }
    return value
  }
  return { entered: entered.promise, release: release.resolve }
}

test('CGA11/22 discovery filters metadata, requires choice and rejects UUID conflicts', async () => {
  const { session, host } = setup(null)
  failed(await session.connect(), 'WALLET_ABSENT')
  const first = new Provider(), second = new Provider()
  await blocked(session, first)
  announce(host, first, randomUUID(), '<img>')
  announce(host, first, 'invalid')
  announce(host, {})
  assert.deepEqual(session.choices(), [])
  const id = announce(host, first)
  announce(host, first, id)
  announce(host, first)
  const other = announce(host, second)
  assert.deepEqual(session.choices(), [{ id, name: 'Local' }, { id: other, name: 'Local' }])
  failed(await session.connect(), 'NOT_AVAILABLE')
  assert.deepEqual(first.trace, [])
  assert.ok(session.selectProvider(id).ok)
  assert.equal(second.eventNames().length, 0)
  assert.ok((await session.connect()).ok)
  announce(host, second, id)
  failed(session.guard.ready(), 'STALE_CONTEXT')
  assert.deepEqual(first.eventNames(), [])
  assert.deepEqual(second.trace, [])
})

test('CGA12/22 one explicit prompt, two independent identity traces, guard never writes', async () => {
  const { provider, session, trace } = setup()
  assert.deepEqual(provider.trace, [])
  const pending = session.connect()
  failed(await session.connect(), 'NOT_AVAILABLE')
  await blocked(session, provider)
  const result = await pending
  assert.equal(result.ok, true, result.error?.message)
  assert.equal(result.value.account, A)
  assert.deepEqual(session.guard.ready(), result)
  assert.equal((await session.getContext()).value.status, 'connected')
  assert.ok(Object.isFrozen(result.value))
  for (const method of reads) {
    assert.ok(trace.includes(method), method)
    assert.ok(provider.trace.includes(method), method)
  }
  assert.deepEqual(provider.trace.slice(-2), ['eth_chainId', 'eth_accounts'])
  await blocked(session, provider)
  assert.ok((await session.connect()).ok)
  assert.equal(provider.prompts, 1)
  for (const event of events) assert.equal(provider.listenerCount(event), 1)
})

test('CGA13 sanitized permission and read failures, no automatic retry', async () => {
  for (const [code, expected] of [[4001,'REJECTED'], [4100,'DISCONNECTED'], [4200,'NOT_AVAILABLE'],
    [4900,'DISCONNECTED'], [4901,'WRONG_CHAIN'], [-32601,'NOT_AVAILABLE'], [-1,'RPC_ERROR']]) {
    const { provider, session } = setup()
    provider.alter = (method, value) => {
      if (method === (code === 4200 ? 'eth_call' : prompt)) throw { code, message: 'private' }
      return value
    }
    failed(await session.connect(), expected)
    failed(session.guard.ready(), expected)
    assert.ok(!JSON.stringify(session.status()).includes('private'))
    assert.equal(provider.prompts, 1)
    await blocked(session, provider)
  }
  for (const addresses of [[], [A,A], ['0x'+'00'.repeat(20)], null, [A, 'bad']]) {
    const { session, provider } = setup()
    provider.addresses = addresses
    failed(await session.connect(), addresses?.length === 0 ? 'DISCONNECTED' : 'RPC_ERROR')
    assert.deepEqual(provider.trace, [prompt])
  }
})

test('CGA13/22 malformed chain, lag, wrong deployment and final silent changes fail closed', async () => {
  for (const [target, replacement] of [['eth_chainId','0x07a69'], ['eth_getCode','0x00'],
    ['eth_getBlockByNumber',null], ['eth_accounts',[B]], ['eth_chainId','0x1']]) {
    const { session, provider } = setup()
    let count = 0
    provider.alter = (method, value) => method === target &&
      ++count === (target === 'eth_accounts' ? 2 : replacement === '0x1' ? 4 : 1) ? replacement : value
    const result = await session.connect()
    assert.equal(result.ok, false, target)
    assert.equal(session.guard.ready().ok, false)
    await blocked(session, provider)
  }
})

test('CGA14/22 wrong chain stops reads, live events invalidate synchronously and reverify', async () => {
  const { provider, session, trace } = setup()
  provider.chain = '0x1'
  failed(await session.connect(), 'WRONG_CHAIN')
  assert.deepEqual(provider.trace, [prompt, 'eth_chainId'])
  assert.deepEqual(trace, [])
  await blocked(session, provider)
  provider.chain = '0x7a69'
  for (const [event, data] of [['chainChanged', provider.chain], ['connect',{chainId:provider.chain}],
    ['accountsChanged',[B]]]) {
    if (event === 'accountsChanged') provider.addresses = [B]
    const next = settled(session)
    provider.emit(event, data)
    assert.equal(session.guard.ready().ok, false)
    assert.equal((await next).context.account, provider.addresses[0])
  }
  provider.emit('accountsChanged', [])
  assert.equal(session.status().status, 'disconnected')
  assert.equal(provider.prompts, 1)
  assert.deepEqual(provider.eventNames(), [])
})

test('CGA14 invalid events and provider disconnect remove personal context', async () => {
  for (const [event, data] of [['accountsChanged', [null]], ['chainChanged', 1], ['connect', {}],
    ['disconnect', {code:4900}]]) {
    const { session, provider } = setup()
    assert.ok((await session.connect()).ok)
    provider.emit(event, data)
    failed(session.guard.ready(), event === 'disconnect' ? 'DISCONNECTED' : 'RPC_ERROR')
    assert.deepEqual(provider.eventNames(), [])
  }
})

test('CGA15 disconnect, replacement and cleanup discard pending permission and stale listeners', async () => {
  for (const action of ['disconnect', 'dispose', 'replace']) {
    const { session, provider, host, fetcher } = setup()
    const gate = pause(provider, prompt)
    const pending = session.connect()
    await gate.entered
    const late = provider.listeners('accountsChanged')[0]
    if (action === 'replace') {
      host.ethereum = new Provider()
      assert.equal(session.status().status, 'unverified')
    } else await session[action]()
    late([B])
    gate.release()
    failed(await pending, 'STALE_CONTEXT')
    assert.deepEqual(provider.eventNames(), [])
    assert.equal(session.guard.ready().ok, false)
    session.dispose()
    assert.equal(getEventListeners(host, 'eip6963:announceProvider').length, 0)
    const remount = new WalletSession(host, fetcher)
    assert.deepEqual(host.ethereum.eventNames(), [])
    remount.dispose()
    assert.equal(provider.prompts, 1)
  }
})

test('CGA15 event during permission uses fresh account without another prompt', async () => {
  const { provider, session } = setup()
  const gate = pause(provider, prompt)
  const pending = session.connect()
  await gate.entered
  provider.addresses = [B]
  provider.emit('accountsChanged', [B])
  gate.release()
  assert.equal((await pending).value.account, B)
  assert.equal(provider.prompts, 1)
})

test('CGA16 late verification cannot restore earlier A after A-B-A', async () => {
  const { provider, session } = setup()
  const first = (await session.connect()).value
  const gate = pause(provider, 'eth_call')
  const delayed = session.refresh()
  await gate.entered
  for (const value of [B,A]) {
    const next = settled(session)
    provider.addresses = [value]
    provider.emit('accountsChanged', [value])
    assert.equal((await next).context.account, value)
  }
  const final = session.guard.ready().value
  assert.ok(final.generation > first.generation)
  failed(session.guard.ready(first), 'STALE_CONTEXT')
  gate.release()
  failed(await delayed, 'STALE_CONTEXT')
  assert.deepEqual(session.guard.ready().value, final)
})

test('CGA16 config absent, rotated or explicitly invalidated during verification', async () => {
  const { provider, session, config } = setup()
  config.current = null
  failed(await session.connect(), 'NOT_AVAILABLE')
  assert.deepEqual(provider.trace, [])
  config.current = local.manifest
  const gate = pause(provider, 'eth_call')
  const pending = session.connect()
  await gate.entered
  config.current = wallet.manifest
  gate.release()
  failed(await pending, 'STALE_CONTEXT')
  config.current = local.manifest
  assert.ok((await session.refresh()).ok)
  session.invalidate()
  failed(session.guard.ready(), 'STALE_CONTEXT')
})

test('CGA11/15 synchronous discovery and explicit replacement detach the old provider', async () => {
  const host = new EventTarget()
  const first = new Provider(), second = new Provider()
  const a = randomUUID(), b = randomUUID()
  host.addEventListener('eip6963:requestProvider', () => {
    announce(host, first, a)
    announce(host, second, b)
  })
  const { fetcher, session: temporary } = setup()
  temporary.dispose()
  for (let mount = 0; mount < 2; mount++) {
    const session = new WalletSession(host, fetcher)
    assert.equal(session.choices().length, 2)
    assert.equal(first.prompts, mount)
    assert.ok(session.selectProvider(a).ok)
    assert.ok((await session.connect()).ok)
    const late = first.listeners('disconnect')[0]
    assert.ok(session.selectProvider(b).ok)
    assert.deepEqual(first.eventNames(), [])
    assert.equal(session.guard.ready().ok, false)
    assert.equal(second.prompts, mount)
    assert.ok((await session.connect()).ok)
    late()
    assert.equal(session.status().providerId, b)
    for (const event of events) assert.equal(second.listenerCount(event), 1)
    session.dispose()
    assert.deepEqual(second.eventNames(), [])
    assert.equal(getEventListeners(host, 'eip6963:announceProvider').length, 0)
  }
})
