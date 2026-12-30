import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, openSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { HOST, PORT, RPC, checkEndpoint, openSession, verifyWrongChain } from './local-rpc.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const binary = join(root, '.runtime/foundry/v1.7.1/anvil')
const env = Object.freeze({ PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LC_ALL: 'C' })
export const args = Object.freeze([
  '--host', HOST, '--port', String(PORT), '--chain-id', '31337',
  '--hardfork', 'cancun', '--no-cors', '--quiet',
])

function inspect(command, argv, allowEmpty = false) {
  const r = spawnSync(command, argv, { env, timeout: 1500, encoding: 'utf8' })
  if (allowEmpty && r.status === 1 && !r.stdout && !r.stderr) return ''
  if (r.status !== 0 || r.error || r.stderr) throw new Error('Process inspection failed')
  return r.stdout.trim()
}

export function checkListener(output, pid) {
  if (!output) return false
  const lines = output.split('\n')
  // macOS lsof emits the file descriptor between the PID and socket name.
  if (lines.length === 3 && /^f[0-9]+$/.test(lines[1])) lines.splice(1, 1)
  if (!pid || lines.length !== 2 || lines[0] !== 'p' + pid || lines[1] !== 'n' + HOST + ':' + PORT)
    throw new Error('Occupied port or incorrect listener')
  return true
}

const system = {
  listeners: () => inspect('/usr/sbin/lsof', ['-nP', '-iTCP:8545', '-sTCP:LISTEN', '-Fpn'], true),
  stamp(pid) {
    const line = inspect('/bin/ps', ['-p', String(pid), '-o', 'ppid=,lstart='])
    if (!line.startsWith(process.pid + ' ')) throw new Error('Unexpected process parent')
    return line
  },
  launch: () => spawn(binary, args, { cwd: root, env, stdio: 'ignore', shell: false }),
}

function acquire(base, id) {
  const dir = join(base, '.local')
  const lock = join(dir, 'deployment.lock')
  const metadata = join(dir, 'session.json')
  let recorded
  const manifest = join(base, 'frontend/public/generated/deployment.local.json')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (!lstatSync(dir).isDirectory()) throw new Error('Invalid controller directory')
  writeFileSync(lock, id, { flag: 'wx', mode: 0o600 })
  function check() {
    if (readFileSync(lock, 'utf8') !== id) throw new Error('Deployment lock changed')
  }
  function record(pid, stamp) {
    check()
    const entry = JSON.stringify({ deploymentId: id, pid, stamp, rpcUrl: RPC, chainId: 31337 })
    writeFileSync(metadata, entry, { flag: 'wx', mode: 0o600 })
    recorded = entry
  }
  function invalidate() {
    check()
    if (!existsSync(manifest)) return
    if (!lstatSync(manifest).isFile()) throw new Error('Unexpected configuration file')
    // Preserve previous managed data privately. Never reload it as an active deployment.
    renameSync(manifest, join(dir, 'inactive-' + randomUUID() + '.json'))
  }
  function publish(value) {
    check()
    if (!recorded || value.deploymentId !== id || existsSync(manifest))
      throw new Error('Cannot publish outside the current session')
    const parent = join(base, 'frontend/public/generated')
    mkdirSync(parent, { recursive: true })
    const temp = join(parent, '.' + randomUUID() + '.local.json')
    const fd = openSync(temp, 'wx', 0o600)
    try {
      try { writeFileSync(fd, JSON.stringify(value, null, 2) + '\n') }
      finally { closeSync(fd) }
      check()
      renameSync(temp, manifest)
    } finally {
      if (existsSync(temp)) unlinkSync(temp)
    }
  }
  function release() {
    check()
    if (recorded && readFileSync(metadata, 'utf8') === recorded) unlinkSync(metadata)
    unlinkSync(lock)
  }
  return { check, invalidate, record, release, publish }
}

const alive = child => child.exitCode === null && child.signalCode === null
async function stop(child, closed) {
  for (const sig of ['SIGTERM', 'SIGKILL']) {
    if (!alive(child)) return
    // Only the original, still-live ChildProcess handle. Never signal a PID from disk.
    child.kill(sig)
    await Promise.race([closed, delay(1500, undefined, { ref: false })])
  }
  if (alive(child)) throw new Error('Owned node did not stop')
}

// The negative fixture has no deployment callback or transaction capability.
const negativeProbe = Symbol('wrong-chain')
export function testWrongChain() {
  return runLocal(negativeProbe, {
    host: { ...system, launch: () => spawn(binary, args.map(arg => arg === '31337' ? '31338' : arg),
      { cwd: root, env, stdio: 'ignore', shell: false }) },
  })
}

// Dependencies are supplied only by offline tests. The command line accepts no overrides.
export async function runLocal(work, {
  base = root, host = system, url = RPC, rpc, authorize, timeout = 10000, signal,
} = {}) {
  checkEndpoint(url)
  const deploymentId = randomUUID()
  const lock = acquire(base, deploymentId)
  const cancel = new AbortController()
  const abort = () => cancel.abort(new Error('Controller interrupted'))
  const stopSignal = cancel.signal
  const interrupted = new Promise((_, reject) => {
    stopSignal.addEventListener('abort', () => reject(stopSignal.reason), { once: true })
  })
  // Startup can fail before the work callback enters the race.
  interrupted.catch(() => {})
  let child, closed, readyTimer, watchdog
  process.on('SIGINT', abort)
  process.on('SIGTERM', abort)
  signal?.addEventListener('abort', abort, { once: true })
  try {
    if (signal?.aborted) abort()
    stopSignal.throwIfAborted()
    lock.invalidate()
    checkListener(host.listeners())
    child = host.launch()
    closed = new Promise(resolve => child.once('exit', resolve))
    child.once('error', () => cancel.abort(new Error('Local child failed')))
    child.once('exit', () => cancel.abort(new Error('Local child exited')))
    if (!child.pid) throw new Error('Cannot start local node')
    const stamp = host.stamp(child.pid)
    const owned = () => {
      stopSignal.throwIfAborted()
      lock.check()
      if (!alive(child) || host.stamp(child.pid) !== stamp) throw new Error('Lost child ownership')
      return checkListener(host.listeners(), child.pid)
    }
    const assertOwner = () => {
      if (!owned()) throw new Error('Missing owned listener')
    }
    readyTimer = setTimeout(() => cancel.abort(new Error('Readiness timeout')), timeout)
    while (!owned()) await Promise.race([interrupted, delay(75)])
    if (work === negativeProbe)
      return await Promise.race([interrupted, verifyWrongChain({ signal: stopSignal, assertOwner })])
    const session = await Promise.race([
      interrupted, openSession({ url, assertOwner, rpc, authorize, signal: stopSignal, deploymentId }),
    ])
    clearTimeout(readyTimer)
    lock.record(child.pid, stamp)
    watchdog = setInterval(() => {
      try { assertOwner() } catch { cancel.abort(new Error('Lost local node')) }
    }, 1000)
    const publish = value => {
      assertOwner()
      lock.publish(value)
    }
    return await Promise.race([interrupted, work(session, stopSignal, publish)])
  } finally {
    clearTimeout(readyTimer)
    clearInterval(watchdog)
    abort()
    try {
      try { lock.invalidate() } finally {
        if (child?.pid) await stop(child, closed)
      }
    } finally {
      process.off('SIGINT', abort)
      process.off('SIGTERM', abort)
      signal?.removeEventListener('abort', abort)
      if (!child?.pid || !alive(child)) lock.release()
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length !== 3 || process.argv[2] !== 'start') {
    console.error('Expected local-controller.mjs start')
    process.exitCode = 2
  } else {
    runLocal(async ({ deploymentId }, signal) => {
      console.log('Local session ready', deploymentId)
      await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
    }).catch(error => {
      if (error.message !== 'Controller interrupted') {
        console.error('Local session failed. Check isolated tools, lock, port and node identity.')
        process.exitCode = 1
      }
    })
  }
}
