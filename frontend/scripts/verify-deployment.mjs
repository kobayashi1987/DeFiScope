import { decodeFunctionResult, encodeDeployData, encodeFunctionData, keccak256, toHex } from 'viem'
import { parseDeploymentManifest } from '../src/config/deploymentManifest.ts'
import { abiVersion } from '../src/generated/abi.ts'
import { checkExport } from './export-abi.mjs'
import { loadArtifacts } from './deploy-local.mjs'
import { RPC } from './local-rpc.mjs'

export class IdentityError extends Error {
  constructor(reason) {
    super(reason)
    this.name = 'IdentityError'
  }
}

function requireMatch(condition, reason) {
  if (!condition) throw new IdentityError(reason)
}

const same = (x, y) => typeof x === 'string' && typeof y === 'string' && x.toLowerCase() === y.toLowerCase()
const isHash = value => typeof value === 'string' && /^0x[0-9a-f]{64}$/i.test(value)
const ref = entry => ({ block: entry.blockNumber, blockHash: entry.blockHash, txHash: entry.transactionHash })

function fromSetup(result) {
  const { deploymentId, fixture, genesis, contracts, evidence, state } = result
  const phases = ['D1','D2','D3','F1','F2','F3','F4','F5','F6']
  if (fixture === 'seeded') phases.push('S1','S2','S3')
  requireMatch(evidence.length === phases.length && phases.every((phase, i) => evidence[i].phase === phase) &&
    evidence.at(-1).blockHash === state.hash && evidence.at(-1).blockNumber === state.block, 'Incomplete setup')
  const [a, b, pool] = contracts
  const creation = evidence[2]
  return {
    schemaVersion: 1, deploymentId, fixture, chainId: 31337, rpcUrl: RPC, abiVersion,
    genesisBlockHash: genesis, deploymentBlock: creation.blockNumber,
    deploymentBlockHash: creation.blockHash, deploymentTxHash: creation.transactionHash,
    tokenAAddress: a.address, tokenBAddress: b.address, poolAddress: pool.address,
    codeHashes: { tokenA: a.codeHash, tokenB: b.codeHash, pool: pool.codeHash },
    tokenDeployments: { tokenA: ref(evidence[0]), tokenB: ref(evidence[1]) },
  }
}

export function checkInterfaces() {
  const artifacts = loadArtifacts()
  requireMatch(checkExport(artifacts) === abiVersion, 'Loaded ABI version changed')
  return artifacts
}

// Only use the read capability of the current managed session. A manifest cannot
// choose a transport, and its schema is checked before the first RPC request.
export async function verifyDeployment(input, session) {
  const manifest = parseDeploymentManifest(input, abiVersion)
  const { read, validate, accounts } = session
  requireMatch(manifest.deploymentId === session.deploymentId, 'Stale deployment ID')
  const { token, pool } = checkInterfaces()
  const block = tag => read('eth_getBlockByNumber', [tag, false])
  try {
    await validate()
    requireMatch(await read('eth_chainId') === '0x7a69', 'Wrong chain')
    requireMatch(same((await block('0x0'))?.hash, manifest.genesisBlockHash) &&
      same(session.genesis, manifest.genesisBlockHash), 'Genesis mismatch')
    const head = await block('latest')
    requireMatch(isHash(head?.hash) && /^0x[1-9a-f][0-9a-f]*$/i.test(head.number) &&
      BigInt(head.number) >= BigInt(manifest.deploymentBlock), 'Invalid verification block')
    const { tokenAAddress: a, tokenBAddress: b, poolAddress: p, tokenDeployments, codeHashes } = manifest
    const operator = accounts[0]
    const supply = 1_000_000n * 10n ** 18n

    async function verifyCreation(address, anchor, artifact, args, expectedCode) {
      const tag = toHex(BigInt(anchor.block))
      const receipt = await read('eth_getTransactionReceipt', [anchor.txHash])
      const tx = await read('eth_getTransactionByHash', [anchor.txHash])
      const canonical = await block(tag)
      requireMatch(receipt?.status === '0x1' && same(receipt.contractAddress, address) &&
        same(receipt.transactionHash, anchor.txHash) && same(tx?.hash, anchor.txHash) &&
        [tx, receipt].every(item => item.to === null && same(item.from, operator) &&
          item.blockNumber === tag && same(item.blockHash, anchor.blockHash)), 'Invalid creation receipt')
      requireMatch(canonical?.number === tag && same(canonical.hash, anchor.blockHash) &&
        Array.isArray(canonical.transactions) && canonical.transactions.some(id => same(id, anchor.txHash)),
      'Noncanonical creation block')
      requireMatch(tx.value === '0x0' && (tx.chainId == null || tx.chainId === '0x7a69') &&
        same(tx.input, encodeDeployData({ ...artifact, args })), 'Creation calldata mismatch')
      const code = await read('eth_getCode', [address, head.number])
      requireMatch(typeof code === 'string' && /^0x([0-9a-f]{2})+$/i.test(code) &&
        keccak256(code) === expectedCode, 'Runtime code mismatch')
    }

    async function getter(to, abi, functionName, expected) {
      const data = encodeFunctionData({ abi, functionName })
      const result = await read('eth_call', [{ to, data }, head.number])
      const actual = decodeFunctionResult({ abi, functionName, data: result })
      requireMatch(functionName === 'tokenA' || functionName === 'tokenB'
        ? same(actual, expected) : actual === expected, 'Unexpected ' + functionName)
    }

    for (const [key, address, suffix] of [['tokenA', a, 'A'], ['tokenB', b, 'B']]) {
      const name = 'DeFiScope Demo ' + suffix
      const symbol = 'DEMO-' + suffix
      await verifyCreation(address, tokenDeployments[key], token, [name, symbol, supply, operator], codeHashes[key])
      for (const [method, value] of Object.entries({ name, symbol, decimals: 18, totalSupply: supply }))
        await getter(address, token.abi, method, value)
    }
    await verifyCreation(p, { block: manifest.deploymentBlock, blockHash: manifest.deploymentBlockHash,
      txHash: manifest.deploymentTxHash }, pool, [a, b], codeHashes.pool)
    const fixed = { tokenA: a, tokenB: b, feeBps: 30, maxRaw: (1n << 112n) - 1n,
      name: 'DeFiScope LP Token', symbol: 'DSLP', decimals: 18 }
    for (const [method, value] of Object.entries(fixed)) await getter(p, pool.abi, method, value)
    await validate()
    requireMatch(same((await block(head.number))?.hash, head.hash), 'Verification block changed')
    return { manifest, block: BigInt(head.number).toString(), hash: head.hash }
  } catch (error) {
    if (error instanceof IdentityError) throw error
    throw new IdentityError('Managed node unavailable or invalid RPC response')
  }
}

// Deployment owns all setup writes. Publication is synchronous under the controller lock.
export async function verifiedSetup(session, execute, publish) {
  checkInterfaces()
  const result = await execute(session)
  const verified = await verifyDeployment(fromSetup(result), session)
  requireMatch(verified.block === result.state.block && same(verified.hash, result.state.hash) &&
    same((await session.read('eth_getBlockByNumber', ['latest', false]))?.hash, verified.hash),
  'Setup snapshot changed before publication')
  publish(verified.manifest)
  return { ...result, manifest: verified.manifest }
}
