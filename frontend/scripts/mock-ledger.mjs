import assert from 'node:assert/strict'
import {
  decodeAbiParameters, decodeFunctionData, encodeAbiParameters, encodeEventTopics,
  encodeFunctionResult, toFunctionSelector, toHex, zeroAddress,
} from 'viem'
import { loadArtifacts } from './deploy-local.mjs'

const { token, pool } = loadArtifacts()
const [operator, lp, trader1, trader2, a, b, pair] = [1,2,3,4,5,6,7].map(i => toHex(i, { size: 20 }))
const accounts = [operator, lp, trader1, trader2]
const unit = 10n ** 18n
const total = 1_000_000n * unit
const allocation = 10_000n * unit
const seed = 1_000n * unit
const digest = i => toHex(i, { size: 32 })
const stamp = 1800000000
const rawQuote = 997n * 10n * unit * seed / (1000n * seed + 997n * 10n * unit)
const phases = ['D1','D2','D3','F1','F2','F3','F4','F5','F6','S1','S2','S3']

function logs(transactionHash, blockHash) {
  return [
    ['Transfer', { from: zeroAddress, to: lp }, [seed]],
    ['LiquidityAdded', { actor: lp }, [seed, seed, seed]],
  ].map(([eventName, args, values]) => ({
    address: pair, transactionHash, blockHash,
    topics: encodeEventTopics({ abi: pool.abi, eventName, args }),
    data: encodeAbiParameters(values.map(() => ({ type: 'uint256' })), values),
  }))
}

// Only a simulated RPC ledger. Decode the real compiler payloads and check the
// entire write sequence against an independent list before applying each change.
export function mock(fault = '') {
  const writes = []
  const receipts = new Map()
  const transactions = new Map()
  const balances = { [a]: { [operator]: total }, [b]: { [operator]: total }, [pair]: {} }
  const approvals = { [a]: 0n, [b]: 0n }
  const reads = []
  const expected = [
    [token, ['DeFiScope Demo A', 'DEMO-A', total, operator]],
    [token, ['DeFiScope Demo B', 'DEMO-B', total, operator]],
    [pool, [a, b]],
    ...[lp, trader1, trader2].flatMap(who => [a, b].map(asset => [asset, 'transfer', [who, allocation]])),
    [a, 'approve', [pair, seed]], [b, 'approve', [pair, seed]],
    [pair, 'addLiquidity', [seed, seed, seed, BigInt(stamp + 11 + 1200)]],
  ]
  function submit(tx) {
    const n = writes.push(tx)
    const [target, name, args] = expected[n - 1]
    assert.equal(tx.from, n <= 9 ? operator : lp)
    assert.equal(tx.to, n <= 3 ? undefined : target)
    if (n <= 3) {
      assert.ok(tx.data.startsWith(target.bytecode))
      const inputs = target.abi.find(e => e.type === 'constructor').inputs
      assert.deepEqual(decodeAbiParameters(inputs, '0x' + tx.data.slice(target.bytecode.length)), name)
    } else {
      assert.deepEqual(decodeFunctionData({ abi: target === pair ? pool.abi : token.abi, data: tx.data }),
        { functionName: name, args })
      if (name === 'transfer') {
        balances[target][operator] -= allocation
        balances[target][args[0]] = allocation
      } else if (name === 'approve') {
        approvals[target] = seed
      } else {
        for (const asset of [a,b]) {
          balances[asset][lp] -= seed
          balances[asset][pair] = seed
          approvals[asset] = 0n
        }
        balances[pair][lp] = seed
      }
    }
    const transactionHash = digest(n + 100)
    const blockHash = digest(n + 1)
    const common = { blockHash, blockNumber: toHex(n), from: tx.from, to: tx.to ?? null }
    const receipt = { ...common, transactionHash, status: '0x1',
      contractAddress: [a,b,pair][n - 1] ?? null, logs: n === 12 ? logs(transactionHash, blockHash) : [] }
    const mined = { ...common, hash: transactionHash, input: tx.data, value: '0x0', chainId: '0x7a69' }
    if (fault === 'timeout' && n === 4) throw new Error('timeout')
    if (fault === 'no hash' && n === 2) return null
    if (fault === 'replacement' && n === 3) receipt.transactionHash = digest(999)
    if (fault === 'bad input' && n === 1) mined.input = '0x00'
    if (fault === 'bad sender' && n === 4) mined.from = trader1
    if (fault === 'bad target' && n === 4) mined.to = pair
    if (fault === 'duplicate' && n === 2) receipt.contractAddress = a
    if (fault === 'bad grant' && n === 5) balances[b][lp]--
    if (fault === 'approval' && n === 11) receipt.status = '0x0'
    if (fault === 'allowance' && n === 11) approvals[a] = 0n
    if (fault === 'seed revert' && n === 12) receipt.status = '0x0'
    if (fault === 'wrong emitter' && n === 12) receipt.logs[1].address = a
    if (fault === 'missing event' && n === 12) receipt.logs.pop()
    if (fault === 'surplus' && n === 12) balances[a][pair]++
    if (fault === 'unspent' && n === 12) approvals[b] = seed
    receipts.set(transactionHash, receipt)
    transactions.set(transactionHash, mined)
    return transactionHash
  }

  function call({ to, data }, tag) {
    assert.equal(tag, toHex(writes.length))
    const abi = to === pair ? pool.abi : token.abi
    const { functionName, args = [] } = decodeFunctionData({ abi, data })
    reads.push([functionName, tag, ...args])
    const seeded = writes.length === 12
    const amount = seeded ? seed : 0n
    if (!seeded && ['quoteSwap','previewRemoveLiquidity'].includes(functionName)) {
      if (fault === 'bad revert') throw new Error('Unexpected read failure')
      throw Object.assign(new Error('empty'), { data: toFunctionSelector('InsufficientLiquidity()') })
    }
    if (functionName === 'allowance') assert.equal(args[1], pair)
    const value = {
      name: to === pair ? 'DeFiScope LP Token' : 'DeFiScope Demo ' + (to === a ? 'A' : 'B'),
      symbol: to === pair ? 'DSLP' : to === a ? 'DEMO-A' : 'DEMO-B',
      decimals: 18, totalSupply: to === pair ? amount : total,
      tokenA: fault === 'pair' ? b : a, tokenB: b, feeBps: 30, maxRaw: (1n << 112n) - 1n,
      getReserves: [amount, amount], balanceOf: balances[to][args[0]] ?? 0n,
      allowance: args[0] === lp ? approvals[to] : 0n,
      quoteSwap: fault === 'quote' ? 1n : rawQuote,
      previewAddLiquidity: args[0], previewRemoveLiquidity: [args[0], args[0]],
    }[functionName]
    return encodeFunctionResult({ abi, functionName, result: value })
  }

  async function rpc(method, [x, y] = []) {
    const n = writes.length
    switch (method) {
      case 'web3_clientVersion': return 'anvil/v1.7.1'
      case 'eth_accounts': return accounts
      case 'eth_chainId': return fault === 'chain' && n === 10 ? '0x7a6a' : '0x7a69'
      case 'eth_blockNumber': return toHex(n)
      case 'eth_getTransactionCount': return '0x0'
      case 'eth_estimateGas': return '0x12345'
      case 'eth_gasPrice': return '0x3b9aca00'
      case 'eth_getBalance': return fault === 'gas' && n === 3 ? '0x1' : toHex(unit)
      case 'eth_getBlockByNumber': {
        if (fault === 'changed head' && n === 12 && x === 'latest' && reads.some(([fn,tag]) => fn === 'previewRemoveLiquidity' && tag === '0xc'))
          return { hash: digest(900) }
        const i = x === 'latest' ? n : Number(x)
        return { number: toHex(i), hash: digest(i + 1), timestamp: toHex(stamp + i),
          transactions: i ? [digest(100 + i)] : [] }
      }
      case 'eth_sendTransaction': return submit(x)
      case 'eth_getTransactionReceipt': return receipts.get(x)
      case 'eth_getTransactionByHash': return transactions.get(x)
      case 'eth_getCode': return fault === 'code' ? '0x' : '0x6000'
      case 'eth_call': return call(x, y)
      default: assert.fail('Unexpected RPC ' + method)
    }
  }
  return { rpc, writes, reads }
}

export { unit, seed, phases, a, b }
