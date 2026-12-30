import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { args, runLocal } from './local-controller.mjs'
import { RPC, openSession } from './local-rpc.mjs'

const accounts = ['1', '2', '3', '4'].map(n => '0x' + n.repeat(40))
const hash = '0x' + 'a'.repeat(64)
const other = '0x' + 'b'.repeat(64)
const tx = { from: accounts[0], data: '0x6000' }
const receipt = { transactionHash: hash, status: '0x1', blockNumber: '0x1', blockHash: other }
const refuse = () => assert.fail('Unexpected ready state')

// No subprocesses, sockets, wallets or real chain state.
function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), 'defiscope-test-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const child = Object.assign(new EventEmitter(), {
    pid: 4321, exitCode: null, signalCode: null,
    kill(sig) { this.signalCode = sig; this.emit('exit') },
  })
  const calls = []
  const data = {
    eth_chainId: '0x7a69', web3_clientVersion: 'anvil/v1.7.1',
    eth_accounts: accounts, eth_getBlockByNumber: { hash }, eth_blockNumber: '0x0',
    eth_getBalance: '0x1', eth_getTransactionCount: '0x0',
    eth_sendTransaction: hash, eth_getTransactionReceipt: receipt,
  }
  const host = {
    count: 0, listener: 'p4321\nn127.0.0.1:8545',
    launch() { ++this.count; return child },
    listeners() { return this.count ? this.listener : '' },
    stamp: () => 'first',
  }
  const rpc = async (name, params) => {
    calls.push(name)
    if (name === 'eth_getBlockByNumber' && params[0] === '0x1')
      return { hash: other, transactions: [hash] }
    if (data[name] instanceof Error) throw data[name]
    return data[name]
  }
  const active = join(base, 'frontend/public/generated/deployment.local.json')
  mkdirSync(dirname(active), { recursive: true })
  return { base, host, rpc, data, child, calls, active,
    authorize: candidate => candidate.from === tx.from && candidate.data === tx.data,
    lock: join(base, '.local/deployment.lock'),
    writes: () => calls.filter(n => n === 'eth_sendTransaction').length }
}

test('launch arguments are fixed, local and quiet', () => {
  assert.deepEqual(args, ['--host','127.0.0.1','--port','8545','--chain-id','31337',
    '--hardfork','cancun','--no-cors','--quiet'])
})
test('URL variants fail before launch or transport', async t => {
  const f = fixture(t)
  for (const url of ['http://localhost:8545','http://example.invalid','https://127.0.0.1:8545',
    'http://user@127.0.0.1:8545','http://127.0.0.1:8546',RPC+'/',RPC+'?x',RPC+'#x',RPC+' ',null]) {
    await assert.rejects(runLocal(refuse, { ...f, url }), /Forbidden RPC endpoint/)
  }
  assert.equal(f.host.count, 0)
  assert.deepEqual(f.calls, [])
})
test('direct transport refuses redirects without following them', async () => {
  let count = 0
  const connect = (options, respond) => {
    count++
    assert.equal(options.hostname, '127.0.0.1')
    assert.equal(options.port, 8545)
    assert.equal(options.agent, false)
    const req = new EventEmitter()
    req.end = () => respond(Object.assign(new EventEmitter(), { statusCode: 307, destroy() {} }))
    return req
  }
  await assert.rejects(openSession({
    url: RPC, connect, signal: new AbortController().signal, assertOwner() {},
  }), /unavailable/)
  assert.equal(count, 1)
})
test('occupied port never attaches or signals another process', async t => {
  const f = fixture(t)
  f.host.listeners = () => 'p999\nn127.0.0.1:8545'
  await assert.rejects(runLocal(refuse, f), /Occupied/)
  assert.equal(f.host.count, 0)
  assert.equal(f.child.signalCode, null)
})
for (const listener of ['p4321\nn*:8545','p999\nn127.0.0.1:8545','p4321\nn127.0.0.1:8545\nn*:8545']) {
  test('reject unexpected listener ' + JSON.stringify(listener), async t => {
    const f = fixture(t)
    f.host.listener = listener
    await assert.rejects(runLocal(refuse, f), /incorrect listener/)
    assert.equal(f.calls.length, 0)
    assert.equal(f.child.signalCode, 'SIGTERM')
  })
}
test('readiness has a deadline and releases the lock', async t => {
  const f = fixture(t)
  f.host.listener = ''
  await assert.rejects(runLocal(refuse, { ...f, timeout: 5 }), /timeout/)
  assert.equal(existsSync(f.lock), false)
  assert.equal(f.child.signalCode, 'SIGTERM')
})
test('exclusive lock protects active session and stop invalidates its manifest', async t => {
  const f = fixture(t)
  writeFileSync(f.active, 'previous')
  await runLocal(async session => {
    assert.match(session.deploymentId, /^[0-9a-f-]{36}$/)
    assert.equal(existsSync(f.active), false)
    writeFileSync(f.active, 'current')
    await assert.rejects(runLocal(refuse, f), { code: 'EEXIST' })
    assert.equal(existsSync(f.active), true)
    assert.equal(f.host.count, 1)
  }, f)
  assert.equal(existsSync(f.active), false)
  assert.equal(existsSync(f.lock), false)
})
test('unexpected exit invalidates active config without another kill', async t => {
  const f = fixture(t)
  await assert.rejects(runLocal(async () => {
    writeFileSync(f.active, 'current')
    f.child.exitCode = 1
    f.child.emit('exit')
    await new Promise(() => {})
  }, f), /exited/)
  assert.equal(existsSync(f.active), false)
  assert.equal(f.child.signalCode, null)
})
test('operator cancellation stops only the owned child', async t => {
  const f = fixture(t)
  const controller = new AbortController()
  await assert.rejects(runLocal(async () => controller.abort(), { ...f, signal: controller.signal }), /interrupted/)
  assert.equal(f.child.signalCode, 'SIGTERM')
})
for (const [field, value] of [
  ['eth_chainId','0x7a6a'], ['web3_clientVersion','other'], ['eth_blockNumber','0x1'],
  ['eth_accounts',accounts.map(() => accounts[0])], ['eth_getBalance','0x0'],
  ['eth_getTransactionCount','0x1'], ['eth_getBlockByNumber',null],
]) {
  test('reject initial ' + field + ' mismatch', async t => {
    const f = fixture(t)
    f.data[field] = value
    await assert.rejects(runLocal(refuse, f), /chain|client|fresh|accounts|account|genesis/)
    assert.equal(f.writes(), 0)
  })
}
for (const field of ['eth_chainId','web3_clientVersion','eth_getBlockByNumber','eth_accounts','stamp']) {
  test('recheck ' + field + ' immediately before send', async t => {
    const f = fixture(t)
    await runLocal(async session => {
      if (field === 'stamp') f.host.stamp = () => 'different'
      else f.data[field] = { eth_chainId: '0x7a6a', web3_clientVersion: 'other',
        eth_getBlockByNumber: { hash: other }, eth_accounts: [...accounts].reverse() }[field]
      await assert.rejects(session.send(tx), /chain|client|identity|ownership/)
    }, f)
    assert.equal(f.writes(), 0)
  })
}
test('read API denies writes and admin methods and send rejects unauthorized actors', async t => {
  const f = fixture(t)
  await runLocal(async session => {
    for (const method of ['eth_sendTransaction','wallet_sendTransaction','anvil_reset','eth_sign'])
      await assert.rejects(session.read(method), /Forbidden/)
    await assert.rejects(session.send({ ...tx, from: accounts[2] }), /Forbidden/)
  }, f)
  assert.equal(f.writes(), 0)
})
for (const [title, key, value] of [
  ['timeout','eth_sendTransaction',new Error('timeout')],
  ['missing hash','eth_sendTransaction',null],
  ['replacement','eth_getTransactionReceipt',{ ...receipt, transactionHash: other }],
  ['revert','eth_getTransactionReceipt',{ ...receipt, status: '0x0' }],
  ['noncanonical','eth_getTransactionReceipt',{ ...receipt, blockHash: hash }],
]) {
  test(title + ' stops further submissions', async t => {
    const f = fixture(t)
    f.data[key] = value
    await runLocal(async session => {
      await assert.rejects(session.send(tx), /timeout|hash|receipt/)
      await assert.rejects(session.send(tx), /invalidated/)
    }, f)
    assert.equal(f.writes(), 1)
  })
}
test('successful receipt anchors the next send and overlapping writes are refused', async t => {
  const f = fixture(t)
  await runLocal(async session => {
    const first = session.send(tx)
    await assert.rejects(session.send(tx), /in progress/)
    assert.deepEqual(await first, receipt)
    f.data.eth_getTransactionReceipt = null
    await assert.rejects(session.send(tx), /receipt/)
  }, f)
  assert.equal(f.writes(), 1)
})
test('standalone controller has no authorized writes', async t => {
  const f = fixture(t)
  delete f.authorize
  await runLocal(async session => {
    await assert.rejects(session.send(tx), /not authorized/)
  }, f)
  assert.equal(f.writes(), 0)
})
test('a different operation cannot reuse authorization', async t => {
  const f = fixture(t)
  await runLocal(async session => {
    await assert.rejects(session.send({ ...tx, data: '0x1234' }), /not authorized/)
  }, f)
  assert.equal(f.writes(), 0)
})
test('a stale lock is never adopted or removed', async t => {
  const f = fixture(t)
  mkdirSync(dirname(f.lock))
  writeFileSync(f.lock, 'old')
  await assert.rejects(runLocal(refuse, f), { code: 'EEXIST' })
  assert.equal(existsSync(f.lock), true)
  assert.equal(f.host.count, 0)
})
test('setup failure invalidates partial configuration and closes the session', async t => {
  const f = fixture(t)
  let expired
  await assert.rejects(runLocal(async session => {
    expired = session
    writeFileSync(f.active, 'partial')
    throw new Error('setup failed')
  }, f), /setup failed/)
  assert.equal(existsSync(f.active), false)
  await assert.rejects(expired.read('eth_accounts'), /interrupted/)
  await assert.rejects(expired.send(tx), /interrupted/)
  assert.equal(f.writes(), 0)
})
test('missing receipt expires without resubmission', async t => {
  const f = fixture(t)
  f.data.eth_getTransactionReceipt = null
  await runLocal(async session => {
    await assert.rejects(session.send(tx), /Receipt timeout/)
    await assert.rejects(session.send(tx), /invalidated/)
  }, f)
  assert.equal(f.writes(), 1)
})
test('fresh runs rotate IDs and keep only public metadata during ownership', async t => {
  const f = fixture(t)
  const metadata = join(f.base, '.local/session.json')
  const ids = new Set()
  for (let i = 0; i < 2; i++) {
    const next = fixture(t)
    await runLocal(async session => {
      const entry = JSON.parse(readFileSync(metadata, 'utf8'))
      assert.deepEqual(entry, {
        deploymentId: session.deploymentId, pid: next.child.pid, stamp: 'first',
        rpcUrl: RPC, chainId: 31337,
      })
      ids.add(entry.deploymentId)
    }, { ...next, base: f.base })
    assert.equal(existsSync(metadata), false)
  }
  assert.equal(ids.size, 2)
})

test('verified publication is scoped to the owned run and invalidated on shutdown', async t => {
  const { mock } = await import('./mock-ledger.mjs')
  const { deploymentPlan } = await import('./deploy-local.mjs')
  const { verifiedSetup } = await import('./verify-deployment.mjs')
  const f = fixture(t)
  const plan = deploymentPlan('empty')
  const ledger = mock()
  await runLocal(async (session, _signal, publish) => {
    assert.equal(existsSync(f.active), false)
    const result = await verifiedSetup(session, plan.execute, publish)
    assert.deepEqual(JSON.parse(readFileSync(f.active, 'utf8')), result.manifest)
    assert.deepEqual(readdirSync(dirname(f.active)), ['deployment.local.json'])
    assert.throws(() => publish(result.manifest), /Cannot publish/)
  }, { ...f, rpc: ledger.rpc, authorize: plan.authorize })
  assert.equal(existsSync(f.active), false)
})

test('failed serialization leaves no active or temporary file', async t => {
  const f = fixture(t)
  await assert.rejects(runLocal(async (session, _signal, publish) => {
    publish({ deploymentId: session.deploymentId, invalid: 1n })
  }, f), /BigInt/)
  assert.deepEqual(readdirSync(dirname(f.active)), [])
})

test('macOS listener with one numeric file descriptor belongs to this child', async t => {
  const f = fixture(t)
  f.host.listener = 'p4321\nf24\nn127.0.0.1:8545'
  await runLocal(async () => {}, f)
  assert.equal(f.child.signalCode, 'SIGTERM')
})
test('macOS descriptor never permits a second listener', async t => {
  const f = fixture(t)
  f.host.listener = 'p4321\nf24\nn127.0.0.1:8545\nf25\nn*:8545'
  await assert.rejects(runLocal(refuse, f), /incorrect listener/)
  assert.equal(f.calls.length, 0)
})
