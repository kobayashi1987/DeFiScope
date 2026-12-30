import { request } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

export const RPC = 'http://127.0.0.1:8545'
export const HOST = '127.0.0.1'
export const PORT = 8545
const hash = /^0x[0-9a-f]{64}$/i
const address = /^0x[0-9a-f]{40}$/i
const reads = new Set([
  'eth_chainId', 'web3_clientVersion', 'eth_accounts', 'eth_getBlockByNumber',
  'eth_getBalance', 'eth_getTransactionCount', 'eth_getTransactionReceipt',
  'eth_getTransactionByHash', 'eth_getCode', 'eth_call', 'eth_estimateGas',
  'eth_gasPrice', 'eth_blockNumber',
])

export function checkEndpoint(url) {
  if (url !== RPC) throw new Error('Forbidden RPC endpoint')
}

// A literal IP, one fresh socket, no agent, URL parsing, proxy, redirect or fallback.
function transport(connect = request, signal) {
  let sequence = 0
  return async (method, params) => {
    const id = ++sequence
    const body = JSON.stringify({ jsonrpc: '2.0', id, method, params })
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Error('Local RPC unavailable or invalid response'))
      const req = connect({
        hostname: HOST, port: PORT, family: 4, path: '/', method: 'POST', agent: false,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
      }, res => {
        res.on('error', fail)
        if (res.statusCode !== 200) {
          res.destroy()
          return fail()
        }
        let data = ''
        res.setEncoding('utf8')
        res.on('data', chunk => {
          data += chunk
          if (data.length > 2_000_000) { res.destroy(); fail() }
        })
        res.on('end', () => {
          try {
            const msg = JSON.parse(data)
            if (msg.id !== id || msg.jsonrpc !== '2.0') return fail()
            if (msg.error) {
              const error = new Error('Local RPC rejected request')
              // Only contract revert bytes may be needed for empty-pool read checks.
              if (method === 'eth_call' && /^0x[0-9a-f]+$/i.test(msg.error.data))
                error.data = msg.error.data
              return reject(error)
            }
            if (!Object.hasOwn(msg, 'result')) return fail()
            resolve(msg.result)
          } catch { fail() }
        })
      })
      req.on('error', fail)
      req.end(body)
    })
  }
}

export async function openSession({
  url, assertOwner, signal, deploymentId, connect, rpc = transport(connect, signal),
  authorize = () => false,
}) {
  checkEndpoint(url)
  const anchors = []
  let busy = false
  let failed = false
  function guard() {
    signal.throwIfAborted()
    if (failed) throw new Error('Session invalidated')
    assertOwner()
  }
  async function read(method, params = []) {
    if (!reads.has(method)) throw new Error('Forbidden RPC method')
    signal.throwIfAborted()
    if (failed) throw new Error('Session invalidated')
    const result = await rpc(method, params)
    signal.throwIfAborted()
    return result
  }
  const block = number => read('eth_getBlockByNumber', [number, false])
  async function identify() {
    guard()
    if (await read('eth_chainId') !== '0x7a69') throw new Error('Wrong chain')
    const client = await read('web3_clientVersion')
    if (typeof client !== 'string' || !/^anvil\/v?1\.7\.1(?:$|[-+ /])/i.test(client))
      throw new Error('Unexpected Anvil client')
    const genesis = (await block('0x0'))?.hash
    if (typeof genesis !== 'string' || !hash.test(genesis) || BigInt(genesis) === 0n) throw new Error('Invalid genesis')
    const accounts = await read('eth_accounts')
    if (!Array.isArray(accounts) || accounts.length < 4 ||
        accounts.some(a => typeof a !== 'string' || !address.test(a) || BigInt(a) === 0n) ||
        new Set(accounts.map(a => a.toLowerCase())).size !== accounts.length)
      throw new Error('Invalid local accounts')
    return { client, genesis, accounts }
  }
  const identity = await identify()
  const accounts = Object.freeze(identity.accounts.slice(0, 4))
  if (await read('eth_blockNumber') !== '0x0') throw new Error('Node is not fresh')
  for (const account of accounts) {
    const balance = await read('eth_getBalance', [account, 'latest'])
    if (!/^0x[0-9a-f]+$/i.test(balance) || BigInt(balance) <= 0n ||
        await read('eth_getTransactionCount', [account, 'pending']) !== '0x0')
      throw new Error('Unfunded or previously used account')
  }
  guard()

  async function verifyReceipt(txHash, receipt) {
    if (receipt?.transactionHash !== txHash || receipt.status !== '0x1' ||
        !hash.test(receipt.blockHash) || !/^0x[0-9a-f]+$/i.test(receipt.blockNumber))
      throw new Error('Failed or mismatched receipt')
    const canonical = await block(receipt.blockNumber)
    if (canonical?.hash !== receipt.blockHash || !Array.isArray(canonical.transactions) ||
        !canonical.transactions.includes(txHash)) throw new Error('Noncanonical receipt')
  }

  async function validate() {
    if (JSON.stringify(await identify()) !== JSON.stringify(identity))
      throw new Error('Node identity changed')
    for (const anchor of anchors) {
      const current = await read('eth_getTransactionReceipt', [anchor.txHash])
      await verifyReceipt(anchor.txHash, current)
      if (current.blockHash !== anchor.blockHash || current.blockNumber !== anchor.blockNumber)
        throw new Error('Receipt anchor changed')
    }
    guard()
  }

  // Internal boundary for the next checkpoint's exact deployment plan. No CLI transaction input.
  async function send(transaction) {
    if (busy) throw new Error('Write in progress')
    busy = true
    try {
      const tx = Object.freeze(structuredClone(transaction))
      if (!accounts.slice(0, 2).includes(tx.from) ||
          Object.keys(tx).some(k => !['from', 'to', 'data', 'gas'].includes(k)) ||
          typeof tx.data !== 'string' || !/^0x(?:[0-9a-f]{2})+$/i.test(tx.data) ||
          (Object.hasOwn(tx, 'gas') && !/^0x[1-9a-f][0-9a-f]*$/i.test(tx.gas)) ||
          (Object.hasOwn(tx, 'to')
            ? typeof tx.to !== 'string' || !address.test(tx.to) || BigInt(tx.to) === 0n ||
              !(tx.from === accounts[0] ? /^0xa9059cbb/ : /^0x(095ea7b3|aebf3e41)/).test(tx.data)
            : tx.from !== accounts[0]))
        throw new Error('Forbidden transaction')
      // The trusted setup plan must match the entire next intent, including target and calldata.
      // No setup plan is installed by the standalone controller.
      if (authorize(tx, anchors.length) !== true) throw new Error('Operation not authorized')
      await validate()
      guard()
      const txHash = await rpc('eth_sendTransaction', [tx])
      if (typeof txHash !== 'string' || !hash.test(txHash) || BigInt(txHash) === 0n) throw new Error('Missing transaction hash')
      for (let i = 0; i < 20; ++i) {
        const receipt = await read('eth_getTransactionReceipt', [txHash])
        if (receipt !== null) {
          await verifyReceipt(txHash, receipt)
          guard()
          anchors.push({ txHash, blockHash: receipt.blockHash, blockNumber: receipt.blockNumber })
          return receipt
        }
        await delay(100, undefined, { signal })
      }
      throw new Error('Receipt timeout')
    } catch (error) {
      failed = true
      throw error
    } finally { busy = false }
  }
  return Object.freeze({ deploymentId, accounts, genesis: identity.genesis, read, validate, send })
}

// Negative fixture only. The real guard must reject the very first chain read.
export async function verifyWrongChain({ signal, assertOwner }) {
  const direct = transport(request, signal)
  const calls = []
  let chain
  async function rpc(method, params) {
    calls.push(method)
    if (method !== 'eth_chainId') throw new Error('Unexpected negative probe method')
    chain = await direct(method, params)
    return chain
  }
  try {
    await openSession({ signal, assertOwner, url: RPC, rpc })
  } catch (error) {
    if (error.message !== 'Wrong chain' || chain !== '0x7a6a' || calls.length !== 1) throw error
    assertOwner()
    return { chainId: Number(BigInt(chain)), calls, writes: 0, rejection: error.message }
  }
  throw new Error('Negative fixture did not reject the chain')
}
