import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter, getEventListeners } from 'node:events'
import { build } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { deploymentPlan } from '../../scripts/deploy-local.mjs'
import { openSession, RPC } from '../../scripts/local-rpc.mjs'
import { mock } from '../../scripts/mock-ledger.mjs'
import { verifiedSetup } from '../../scripts/verify-deployment.mjs'
import { ReadStore, cacheKey } from '../../build/adapter-test/src/app/readStore.js'

await build({ configFile: false, logLevel: 'error', build: {
  ssr: 'src/app/App.tsx', outDir: 'build/adapter-test', emptyOutDir: false,
  rollupOptions: { output: { entryFileNames: 'shell.mjs' } },
} })
const { AppShell } = await import('../../build/adapter-test/shell.mjs')
const render = (store, hash = '#/swap') => renderToStaticMarkup(createElement(AppShell, { store, hash }))

async function fixture(kind = 'seeded') {
  const ledger = mock()
  const plan = deploymentPlan(kind)
  const session = await openSession({ url: RPC, assertOwner() {}, signal: new AbortController().signal,
    deploymentId: randomUUID(), rpc: ledger.rpc, authorize: plan.authorize })
  const { manifest } = await verifiedSetup(session, plan.execute, () => {})
  return { manifest, rpc: ledger.rpc, accounts: session.accounts }
}
const local = await fixture()
const wallet = await fixture()
const [, A, B] = local.accounts

function setup(chain = local) {
  const host = new EventTarget()
  // The G45 ledger accepts contract calls only at its final setup height.
  // Model one additional empty block with unchanged contract state.
  function rpc(ledger, method, params) {
    if (method === 'eth_call' && params[1] === '0xd') {
      assert.equal(opts.emptyBlock, true)
      return ledger.rpc(method, [params[0], '0xc'])
    }
    return ledger.rpc(method, params)
  }
  const provider = new EventEmitter()
  const opts = { config: chain.manifest, chain: '0x7a69', account: A, prompts: 0,
    alter: (_, value) => value }
  provider.request = ({ method, params }) => {
    if (method === 'eth_chainId') return opts.chain
    if (method === 'eth_requestAccounts') opts.prompts++
    if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [opts.account]
    return rpc(wallet, method, params)
  }
  host.ethereum = provider
  const fetcher = async (url, options) => {
    if (url === '/generated/deployment.local.json')
      return Response.json(await opts.alter('config', opts.config, options.signal))
    assert.equal(url, RPC)
    const { method, id, params } = JSON.parse(options.body)
    const result = await opts.alter(method, structuredClone(await rpc(chain, method, params)), options.signal, params)
    return Response.json({ id, result, jsonrpc: '2.0' })
  }
  const store = new ReadStore(host, fetcher)
  function wait(predicate) {
    if (predicate(store.snapshot())) return Promise.resolve()
    return new Promise(resolve => {
      const off = store.subscribe(() => {
        if (predicate(store.snapshot())) { off(); resolve() }
      })
    })
  }
  function pause(target) {
    const entered = Promise.withResolvers()
    const release = Promise.withResolvers()
    opts.alter = async (method, value, signal) => {
      if (method === target) {
        opts.alter = (_, x) => x
        entered.resolve({ signal })
        await release.promise // deliberately ignore cancellation
      }
      return value
    }
    return { entered: entered.promise, release: release.resolve }
  }
  const ready = () => wait(v => v.pool.status === 'ready')
  const owned = () => wait(v => v.personal.status === 'ready')
  return { host, provider, opts, store, pause, ready, owned }
}

test('CGA16 pending configuration cannot replace a newer deployment, even with the same run ID', async () => {
  const { store, opts, pause, ready } = setup()
  const stop = store.mount()
  await ready()
  const original = store.snapshot().pool.key
  const gate = pause('config')
  const earlier = store.refresh()
  const { signal } = await gate.entered
  opts.config = { ...opts.config, fixture: 'empty' }
  await store.refresh()
  const current = store.snapshot().pool
  assert.equal(signal.aborted, true)
  assert.equal(current.status, 'ready')
  assert.notEqual(current.key, original)
  gate.release()
  await earlier
  assert.equal(store.snapshot().pool, current)
  stop()
})

test('CGA16 account A-B-A clears old balances before async work and ignores late A', async () => {
  const { store, opts, provider, pause, ready, owned } = setup()
  const stop = store.mount()
  await ready()
  await store.connect('injected')
  await owned()
  const original = store.snapshot()
  const gate = pause('eth_call')
  const delayed = store.refreshPersonal()
  const { signal } = await gate.entered
  for (const account of [B, A]) {
    opts.account = account
    provider.emit('accountsChanged', [account])
    assert.equal(store.snapshot().personal.data, undefined)
    assert.ok(!render(store).includes(original.personal.data.context.account))
    await owned()
    const view = store.snapshot()
    assert.equal(view.personal.data.context.account, account)
    assert.equal(view.pool, original.pool)
    assert.equal(view.personal.data.position.lpBalance, account === A ? 1000n * 10n**18n : 0n)
  }
  assert.ok(signal.aborted)
  const final = store.snapshot().personal
  assert.notEqual(final.key, original.personal.key)
  gate.release()
  await delayed
  assert.equal(store.snapshot().personal, final)
  store.disconnect()
  assert.equal(store.snapshot().personal.data, undefined)
  assert.equal(opts.prompts, 1)
  stop()
})

test('CGA17 reverse completion, latest revision wins in each scope', async () => {
  const { store, pause, ready, owned } = setup()
  const stop = store.mount()
  await ready()
  for (const scope of ['pool', 'personal']) {
    if (scope === 'personal') { await store.connect('injected'); await owned() }
    const refresh = () => scope === 'pool' ? store.refresh() : store.refreshPersonal()
    const gate = pause('eth_call')
    const older = refresh()
    await gate.entered
    await refresh()
    const newer = store.snapshot()[scope]
    assert.equal(newer.status, 'ready')
    gate.release()
    await older
    assert.equal(store.snapshot()[scope], newer)
  }
  stop()
})

test('CGA18 exact cache identities, stale data with block, recovery and chain reset', async () => {
  const { store, opts, ready, owned } = setup()
  const stop = store.mount()
  await ready()
  const { data } = store.snapshot().pool
  assert.ok(Object.isFrozen(data.block))
  const big = { ...data.block, blockNumber: 2n**100n + 1n }
  const key = cacheKey(data.context, 1, null, big)
  assert.ok(JSON.parse(key).includes(big.blockNumber.toString()))
  assert.ok(JSON.parse(key).includes(big.blockHash))
  opts.alter = method => { if (method !== 'config') throw Error(); return opts.config }
  await store.refresh()
  assert.equal(store.snapshot().pool.data, data)
  assert.match(render(store), /Stale · Block 12/)
  opts.alter = (_, value) => value
  await store.refresh()
  assert.equal(store.snapshot().pool.status, 'ready')
  await store.connect('injected')
  await owned()
  opts.alter = (method, value) => {
    if (method === 'eth_getBlockByNumber' && value.number === '0xc') value.hash = '0x' + 'fe'.repeat(32)
    return value
  }
  await store.refresh()
  assert.equal(store.snapshot().personal.data, undefined)
  assert.equal(store.snapshot().pool.data, undefined)
  assert.equal(store.snapshot().wallet.status, 'unverified')
  stop()
})

test('CGA23 public zero, missing data, wrong network and independent verified balances', async () => {
  const empty = setup(await fixture('empty'))
  delete empty.host.ethereum
  const cleanup = empty.store.mount()
  await empty.ready()
  const zero = render(empty.store)
  assert.match(zero, /No injected wallet/)
  assert.match(zero, /Token A reserve<\/dt><dd>0</)
  assert.match(zero, /B per A<\/dt><dd>Unavailable/)
  cleanup()
  const { store, opts, ready, owned, host, provider } = setup()
  store.mount()()
  const stop = store.mount()
  assert.equal(getEventListeners(host, 'eip6963:announceProvider').length, 1)
  await ready()
  assert.equal(opts.prompts, 0)
  const pool = store.snapshot().pool
  opts.chain = '0x1'
  await store.connect('injected')
  assert.equal(store.snapshot().pool, pool)
  assert.match(render(store), /Observed chain 1/)
  opts.chain = '0x7a69'
  provider.emit('chainChanged', opts.chain)
  await owned()
  assert.equal(provider.listenerCount('accountsChanged'), 1)
  for (const name of ['swap','liquidity','analytics','history']) {
    const html = render(store, '#/' + name)
    assert.match(html, /Local testing only/)
    assert.match(html, /Verified read-only/)
    assert.match(html, /LP balance<\/dt><dd>1000</)
    assert.match(html, /1\.00000000/)
    assert.ok(html.includes(A))
    assert.match(html, /Disconnect locally/)
    assert.match(html, /Retry reads/)
    for (const [, attrs, label] of html.matchAll(/<button([^>]*)>(.*?)<\/button>/g))
      if (!['Disconnect locally','Retry reads'].includes(label)) assert.match(attrs, /disabled/)
  }
  opts.config = null
  await store.refresh()
  assert.doesNotMatch(render(store), /<dd>1000</)
  stop()
  assert.deepEqual(provider.eventNames(), [])
  assert.equal(getEventListeners(host, 'eip6963:announceProvider').length, 0)
})

test('CGA18 public RPC loss marks both observations stale, retry restores only this account', async () => {
  const { store, opts, ready, owned } = setup()
  const stop = store.mount()
  await ready()
  await store.connect('injected')
  await owned()
  const original = store.snapshot()
  opts.alter = (method, value) => {
    if (method === 'eth_chainId') throw Error()
    return value
  }
  await store.refresh()
  for (const scope of ['pool','personal']) {
    assert.equal(store.snapshot()[scope].status, 'stale')
    assert.equal(store.snapshot()[scope].key, original[scope].key)
  }
  opts.alter = (_, value) => value
  await store.refresh()
  await owned()
  assert.equal(store.snapshot().personal.data.context.account, A)
  assert.equal(opts.prompts, 1)
  stop()
})

test('CGA16/18 a newer wallet anchor marks the public block stale, manifest rotation clears both', async () => {
  const { store, opts, ready, owned } = setup()
  const stop = store.mount()
  await ready()
  opts.emptyBlock = true
  opts.alter = (method, value, _, params) => {
    if (method === 'eth_getBlockByNumber' && params[0] === 'latest')
      return local.rpc(method, ['0xd', false])
    return value
  }
  await store.connect('injected')
  await owned()
  assert.equal(store.snapshot().pool.status, 'stale')
  assert.equal(store.snapshot().personal.data.block.blockNumber, 13n)
  store.disconnect()
  opts.config = { ...opts.config, deploymentId: randomUUID() }
  await store.connect('injected')
  assert.equal(store.snapshot().pool.data, undefined)
  assert.equal(store.snapshot().personal.data, undefined)
  stop()
})

test('CGA08 CGA09 K03 K04 both traders retain funding in seeded and empty G45 fixtures', async () => {
  for (const chain of [local, await fixture('empty')]) {
    const { store, opts, provider, ready, owned } = setup(chain)
    const stop = store.mount()
    await ready()
    const pool = store.snapshot().pool.data
    const reserve = chain === local ? 1000n * 10n**18n : 0n
    assert.deepEqual([pool.reserveA, pool.reserveB, pool.totalShares, pool.physical.balanceA,
      pool.physical.balanceB], Array(5).fill(reserve))
    const traders = chain.accounts.slice(2, 4)
    assert.equal(new Set(traders).size, 2)
    // Use the fixture's own identity for the empty chain.
    const request = provider.request
    if (chain !== local) {
      const emptyWallet = await fixture('empty')
      provider.request = args => ['eth_chainId','eth_requestAccounts','eth_accounts'].includes(args.method)
        ? request(args) : emptyWallet.rpc(args.method, args.params)
    }
    for (const account of traders) {
      opts.account = account
      await store.connect('injected')
      await owned()
      const { position } = store.snapshot().personal.data
      assert.equal(position.context.account, account)
      assert.deepEqual([position.balanceA, position.balanceB, position.lpBalance, position.allowanceA,
        position.allowanceB], [10000n * 10n**18n, 10000n * 10n**18n, 0n, 0n, 0n])
      store.disconnect()
    }
    stop()
  }
})

test('CGA17 K10 delayed block 12 cannot overwrite block 13 in the same public epoch', async () => {
  const { store, opts, ready, pause } = setup()
  const stop = store.mount()
  await ready()
  const original = store.snapshot().pool.data
  assert.equal(original.block.blockNumber, 12n)
  const gate = pause('eth_call')
  const earlier = store.refresh()
  await gate.entered
  opts.emptyBlock = true
  opts.alter = (method, value, _, params) => method === 'eth_getBlockByNumber' && params[0] === 'latest'
    ? local.rpc(method, ['0xd', false]) : value
  await store.refresh()
  const newer = store.snapshot().pool
  assert.equal(newer.status, 'ready')
  assert.equal(newer.data.context.generation, original.context.generation)
  assert.equal(newer.data.block.blockNumber, 13n)
  gate.release()
  await earlier
  assert.equal(store.snapshot().pool, newer)
  stop()
})
