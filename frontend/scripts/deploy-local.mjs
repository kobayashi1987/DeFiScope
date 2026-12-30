import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import {
  decodeEventLog, decodeFunctionResult, encodeDeployData, encodeFunctionData,
  keccak256, toFunctionSelector, toHex, zeroAddress,
} from 'viem'
import { runLocal } from './local-controller.mjs'

const U = 10n ** 18n
const supply = 1_000_000n * U
const grant = 10_000n * U
const seed = 1_000n * U
const quote = 9_871_580_343_970_612_988n
const contracts = new URL('../../contracts/', import.meta.url)
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()

function check(ok, message) {
  if (!ok) throw new Error(message)
}

function quantity(value) {
  check(typeof value === 'string' && /^0x(0|[1-9a-f][0-9a-f]*)$/i.test(value), 'Invalid RPC quantity')
  return BigInt(value)
}

function artifact(name, types) {
  const file = new URL('out/' + name + '.sol/' + name + '.json', contracts)
  const { abi, metadata, bytecode } = JSON.parse(readFileSync(file, 'utf8'))
  // Forge and solc metadata order entries differently. Match each entry exactly once.
  const remaining = [...metadata.output.abi]
  for (const entry of abi) {
    const index = remaining.findIndex(other => isDeepStrictEqual(entry, other))
    check(index >= 0, 'ABI mismatch')
    remaining.splice(index, 1)
  }
  const ctor = abi.filter(item => item.type === 'constructor')
  check(metadata.compiler.version === '0.8.36+commit.8a079791' &&
    metadata.settings.evmVersion === 'cancun' &&
    metadata.settings.compilationTarget['src/' + name + '.sol'] === name &&
    remaining.length === 0 && ctor.length === 1 &&
    isDeepStrictEqual(ctor[0].inputs.map(i => i.type), types) &&
    /^0x([0-9a-f]{2})+$/i.test(bytecode.object), 'Invalid production artifact ' + name)
  for (const [path, source] of Object.entries(metadata.sources)) {
    check(/^(src|lib)\/[\w./-]+\.sol$/.test(path) && !path.includes('..') &&
      keccak256(readFileSync(new URL(path, contracts))) === source.keccak256, 'Stale Forge source')
  }
  return { abi, bytecode: bytecode.object }
}

export function loadArtifacts() {
  return {
    token: artifact('DemoToken', ['string', 'string', 'uint256', 'address']),
    pool: artifact('AMMPool', ['address', 'address']),
  }
}

// One plan per owned session. Only the exact pending transaction may cross the RPC guard.
export function deploymentPlan(fixture = 'seeded') {
  check(['empty', 'seeded'].includes(fixture), 'Unknown fixture')
  const artifacts = loadArtifacts()
  let used = false
  let pending
  const evidence = []
  function authorize(candidate, index) {
    if (!pending || index !== evidence.length || !isDeepStrictEqual(pending, candidate)) return false
    pending = undefined
    return true
  }
  async function execute(session) {
    check(!used, 'Deployment plan already used')
    used = true
    const { accounts, read, send, validate, deploymentId } = session
    const [operator, lp] = accounts
    const { token, pool } = artifacts
    const addresses = new Set(accounts.map(a => a.toLowerCase()))
    const block = tag => read('eth_getBlockByNumber', [tag, false])
    const call = async (contract, tag, functionName, ...args) => {
      const { abi, address: to } = contract
      const data = encodeFunctionData({ abi, functionName, args })
      const result = await read('eth_call', [{ to, data }, tag])
      return decodeFunctionResult({ abi, functionName, data: result })
    }
    const write = (from, contract, functionName, ...args) => ({
      from, to: contract.address, data: encodeFunctionData({ abi: contract.abi, functionName, args }),
    })

    async function submit(phase, intent) {
      const estimate = quantity(await read('eth_estimateGas', [intent]))
      const gas = estimate * 12n / 10n
      const price = quantity(await read('eth_gasPrice'))
      check(estimate > 0n && price > 0n &&
        quantity(await read('eth_getBalance', [intent.from, 'pending'])) >= gas * price,
      'Insufficient local gas')
      const head = await block('latest')
      const last = evidence.at(-1)
      check(head.hash === (last?.blockHash ?? session.genesis) &&
        quantity(head.number) === BigInt(evidence.length), 'Unexpected chain head')
      pending = Object.freeze({ ...intent, gas: toHex(gas) })
      let receipt
      try { receipt = await send(pending) } finally { pending = undefined }
      const { transactionHash, blockNumber, blockHash, contractAddress } = receipt
      const tx = await read('eth_getTransactionByHash', [transactionHash])
      const target = intent.to ?? null
      const matches = obj => same(obj.from, intent.from) &&
        (target === null ? obj.to === null : same(obj.to, target))
      check(tx && tx.hash === transactionHash && matches(tx) && matches(receipt) &&
        tx.blockHash === blockHash && tx.blockNumber === blockNumber &&
        quantity(blockNumber) === BigInt(evidence.length + 1) &&
        quantity(tx.value) === 0n && same(tx.input, intent.data) &&
        (tx.chainId == null || quantity(tx.chainId) === 31337n) &&
        (target === null || contractAddress === null), phase + ' transaction mismatch')
      evidence.push({ phase, transactionHash, blockHash, blockNumber: quantity(blockNumber).toString() })
      return receipt
    }

    async function deploy(phase, artifact, args) {
      const data = encodeDeployData({ ...artifact, args })
      const { contractAddress: address, blockNumber } = await submit(phase, { from: operator, data })
      check(typeof address === 'string' && /^0x[0-9a-f]{40}$/i.test(address) &&
        !same(address, zeroAddress) && !addresses.has(address.toLowerCase()), 'Invalid creation address')
      addresses.add(address.toLowerCase())
      const code = await read('eth_getCode', [address, blockNumber])
      check(/^0x([0-9a-f]{2})+$/i.test(code), 'Missing runtime code')
      return { address, abi: artifact.abi, codeHash: keccak256(code), blockNumber }
    }

    async function checkToken(asset, tag, suffix) {
      const get = (...args) => call(asset, tag, ...args)
      check(await get('name') === 'DeFiScope Demo ' + suffix && await get('symbol') === 'DEMO-' + suffix &&
        await get('decimals') === 18 && await get('totalSupply') === supply, 'Invalid token metadata')
    }

    async function demo(phase, suffix) {
      const name = 'DeFiScope Demo ' + suffix
      const symbol = 'DEMO-' + suffix
      const asset = await deploy(phase, token, [name, symbol, supply, operator])
      await checkToken(asset, asset.blockNumber, suffix)
      check(await call(asset, asset.blockNumber, 'balanceOf', operator) === supply, 'Invalid token initialization')
      return asset
    }

    const a = await demo('D1', 'A')
    const b = await demo('D2', 'B')
    const pair = await deploy('D3', pool, [a.address, b.address])
    const assets = [a, b]
    const at = (tag, ...args) => call(pair, tag, ...args)
    const balances = (asset, tag) => Promise.all([...accounts, pair.address].map(
      owner => call(asset, tag, 'balanceOf', owner)))
    const allowance = (asset, tag, owner) => call(asset, tag, 'allowance', owner, pair.address)

    async function checkPool(tag, amount) {
      const get = (...args) => at(tag, ...args)
      const reserves = await get('getReserves')
      check(same(await get('tokenA'), a.address) && same(await get('tokenB'), b.address) &&
        await get('feeBps') === 30 && await get('maxRaw') === (1n << 112n) - 1n &&
        await get('name') === 'DeFiScope LP Token' && await get('symbol') === 'DSLP' &&
        await get('decimals') === 18 && await get('totalSupply') === amount &&
        isDeepStrictEqual(reserves, [amount, amount]), 'Invalid pool state')
      return reserves
    }

    async function snapshot(seeded, approved = 0) {
      const head = await block('latest')
      const tag = head.number
      const get = (...args) => at(tag, ...args)
      const amount = seeded ? seed : 0n
      const reserves = await checkPool(tag, amount)
      const lpBalances = await balances(pair, tag)
      check(isDeepStrictEqual(lpBalances, [0n, amount, 0n, 0n, 0n]), 'Invalid LP allocation')
      const tokens = []
      for (const [i, asset] of assets.entries()) {
        const amounts = await balances(asset, tag)
        const allowances = await Promise.all(accounts.map(owner => allowance(asset, tag, owner)))
        await checkToken(asset, tag, i === 0 ? 'A' : 'B')
        check(isDeepStrictEqual(amounts, [supply - 3n * grant, grant - amount, grant, grant, amount]) &&
          isDeepStrictEqual(allowances, [0n, i < approved ? seed : 0n, 0n, 0n]), 'Invalid funding or allowance')
        tokens.push({ balances: amounts.map(String), allowances: allowances.map(String) })
      }
      if (seeded) {
        for (const asset of assets) check(await get('quoteSwap', asset.address, 10n * U) === quote, 'Wrong quote')
        check(await get('previewAddLiquidity', 100n * U, 100n * U) === 100n * U &&
          isDeepStrictEqual(await get('previewRemoveLiquidity', 100n * U), [100n * U, 100n * U]),
        'Wrong liquidity preview')
      } else {
        check(await get('previewAddLiquidity', seed, seed) === seed, 'Wrong seed preview')
        for (const args of [['quoteSwap', a.address, U], ['quoteSwap', b.address, U], ['previewRemoveLiquidity', U]]) {
          try { await get(...args) } catch (error) {
            if (error.data === toFunctionSelector('InsufficientLiquidity()')) continue
            throw error
          }
          throw new Error('Expected empty pool rejection')
        }
      }
      check(head.hash === evidence.at(-1).blockHash && (await block(tag)).hash === head.hash &&
        (await block('latest')).hash === head.hash, 'Snapshot block changed')
      return { block: quantity(tag).toString(), hash: head.hash, timestamp: quantity(head.timestamp).toString(),
        reserves: reserves.map(String), lpBalances: lpBalances.map(String), tokens }
    }

    const fresh = pair.blockNumber
    await checkPool(fresh, 0n)
    check(await call(a, fresh, 'balanceOf', pair.address) === 0n &&
      await call(b, fresh, 'balanceOf', pair.address) === 0n, 'Invalid new pool')

    let transfer = 0
    for (const [i, recipient] of accounts.slice(1).entries()) {
      for (const asset of assets) {
        const { blockNumber } = await submit('F' + ++transfer, write(operator, asset, 'transfer', recipient, grant))
        check(await call(asset, blockNumber, 'balanceOf', recipient) === grant &&
          await call(asset, blockNumber, 'balanceOf', operator) === supply - BigInt(i + 1) * grant &&
          await call(asset, blockNumber, 'totalSupply') === supply, 'Funding mismatch')
      }
    }

    let state = await snapshot(false)
    if (fixture === 'seeded') {
      for (const [i, asset] of assets.entries()) {
        const { blockNumber } = await submit('S' + (i + 1), write(lp, asset, 'approve', pair.address, seed))
        check(await allowance(asset, blockNumber, lp) === seed, 'Approval mismatch')
      }
      const before = await snapshot(false, 2)
      const deadline = BigInt(before.timestamp) + 1200n
      const receipt = await submit('S3', write(lp, pair, 'addLiquidity', seed, seed, seed, deadline))
      const events = receipt.logs.filter(log => same(log.address, pair.address)).map(log => {
        check(!log.removed && log.transactionHash === receipt.transactionHash &&
          log.blockHash === receipt.blockHash, 'Unbound seed log')
        return decodeEventLog({ abi: pair.abi, topics: log.topics, data: log.data, strict: true })
      })
      const [mint, added] = events
      check(events.length === 2 && mint.eventName === 'Transfer' && same(mint.args.from, zeroAddress) &&
        same(mint.args.to, lp) && mint.args.value === seed && added.eventName === 'LiquidityAdded' &&
        same(added.args.actor, lp) && added.args.amountA === seed && added.args.amountB === seed &&
        added.args.shares === seed, 'Invalid seed events')
      state = await snapshot(true)
    }
    await validate()
    check((await block('latest')).hash === state.hash, 'Snapshot block changed')
    return { deploymentId, fixture, accounts, genesis: session.genesis, evidence, state,
      contracts: [a, b, pair].map(({ address, codeHash }) => ({ address, codeHash })) }
  }
  return { authorize, execute }
}

// Programmatic entry only. Importing this module never starts a process.
export async function deployLocal(fixture = 'seeded') {
  const { verifiedSetup } = await import('./verify-deployment.mjs')
  const { execute, authorize } = deploymentPlan(fixture)
  return runLocal((session, _signal, publish) => verifiedSetup(session, execute, publish), { authorize })
}
