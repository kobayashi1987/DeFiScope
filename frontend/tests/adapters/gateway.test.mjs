import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { decodeFunctionData, encodeFunctionData, encodeFunctionResult, encodeEventTopics,
  encodeAbiParameters, toHex, maxUint256 } from 'viem'
import { deploymentPlan } from '../../scripts/deploy-local.mjs'
import { openSession, RPC } from '../../scripts/local-rpc.mjs'
import { mock } from '../../scripts/mock-ledger.mjs'
import { verifiedSetup } from '../../scripts/verify-deployment.mjs'
import { AMMPoolAbi as abi, DemoTokenAbi as token } from '../../build/adapter-test/src/generated/abi.js'
import { createChainGateway } from '../../build/adapter-test/src/adapters/chain/ChainGateway.js'
import { quoteExactIn } from '../../build/adapter-test/src/domain/ammMath.js'
import { price } from '../../build/adapter-test/src/domain/valuation.js'

// Only G45 identity evidence comes from the in-memory ledger. Economic values,
// replies and expected observations are defined here, independently of C05.
const ledger = mock()
const plan = deploymentPlan('seeded')
const session = await openSession({ url: RPC, assertOwner() {}, signal: new AbortController().signal,
  deploymentId: randomUUID(), rpc: ledger.rpc, authorize: plan.authorize })
const { manifest: m } = await verifiedSetup(session, plan.execute, () => {})
const { poolAddress: pool, tokenAAddress: a, tokenBAddress: b } = m
const context = { chainId: 31337, generation: 2, deploymentId: m.deploymentId }
const owner = { ...context, account: session.accounts[1] }
const trader = { ...context, account: session.accounts[2] }
const digest = n => toHex(n, { size: 32 })
const block = { blockNumber: 12n, blockHash: digest(13), timestamp: 1800000012n }
const tx = digest(112)
const U = 10n ** 18n
const seed = 1000n * U
const allowed = ['eth_chainId','eth_accounts','eth_getBlockByNumber','eth_getTransactionReceipt',
  'eth_getTransactionByHash','eth_getCode','eth_call','eth_getLogs']

function good(result) {
  assert.equal(result.ok, true, JSON.stringify(result.error))
  return result.value
}
function fails(result, code, reason) {
  assert.equal(result.ok, false)
  assert.equal(result.error.code, code)
  if (reason) assert.equal(result.error.reason, reason)
}

function gateway({ change = () => undefined, current = () => true, config = () => m } = {}) {
  const trace = []
  const fetcher = async (url, options) => {
    if (url === '/generated/deployment.local.json') return Response.json(config())
    assert.equal(url, RPC)
    const { method, params, id } = JSON.parse(options.body)
    const call = { method, params }
    trace.push(call)
    assert.ok(allowed.includes(method))
    if (method === 'eth_call') {
      const { to, data, from } = params[0]
      const contract = to === pool ? abi : token
      Object.assign(call, decodeFunctionData({ abi: contract, data }), { to, from })
    }
    const patch = change(call, trace)
    if (patch?.error) return Response.json({ jsonrpc: '2.0', id, error: patch.error })
    let result = patch
    if (result === undefined) {
      const { to, functionName: fn, args } = call
      if (fn === 'getReserves') result = toHex(seed, { size: 32 }) + toHex(seed, { size: 32 }).slice(2)
      else if (fn === 'totalSupply' && to === pool) result = digest(seed)
      else if (fn === 'balanceOf') {
        const account = args[0].toLowerCase()
        const lp = account === owner.account
        result = digest(to === pool ? (lp ? seed : 0n) : account === pool ? seed : (lp ? 9000n : 10000n) * U)
      } else if (fn === 'allowance') result = digest(0n)
      else if (method === 'eth_getLogs') result = []
      else result = await ledger.rpc(method, params)
    }
    return Response.json({ jsonrpc: '2.0', id, result })
  }
  return { port: good(createChainGateway(m, current, fetcher)), trace }
}

test('CGA07 K01 K05 verified public reads at N, no synthetic account or position', async () => {
  const { port, trace } = gateway()
  assert.deepEqual(good(await port.verifyDeployment(context)), block)
  const p = good(await port.readSnapshot(context))
  assert.deepEqual(p.block, block)
  assert.deepEqual(p.context, context)
  assert.equal('position' in p, false)
  assert.deepEqual([p.reserveA,p.reserveB,p.totalShares,p.feeBps,p.maxRaw], [seed,seed,seed,30n,2n**112n-1n])
  assert.deepEqual(p.physical, { block, balanceA: seed, balanceB: seed })
  assert.equal(good(quoteExactIn(p, a, 10n*U)).amountOut, 9871580343970612988n)
  const balances = trace.filter(x => x.functionName === 'balanceOf')
  assert.deepEqual(balances.map(x => [x.to, x.args[0]]), [[a,pool],[b,pool]])
  assert.ok(!trace.some(x => x.functionName === 'allowance'))
  for (const x of trace.filter(x => ['eth_getCode','eth_call'].includes(x.method))) assert.equal(x.params[1], '0xc')
})

test('CGA08 K04 verified empty balances are zero and price unavailable', async () => {
  const { port } = gateway({ change: ({ functionName: fn, to }) => {
    if (fn === 'getReserves') return toHex(0n,{size:64})
    if (fn === 'balanceOf' || (fn === 'totalSupply' && to === pool)) return digest(0)
  } })
  const p = good(await port.readSnapshot(context))
  assert.deepEqual([p.reserveA,p.reserveB,p.totalShares,p.physical.balanceB], [0n,0n,0n,0n])
  fails(price(p,a),'VALIDATION','EmptyPool')
})

test('CGA08 K06 K07 donations excluded and deficits, mixed states and caps rejected', async () => {
  const covered = gateway({change: ({functionName: fn,to}) =>
    fn === 'balanceOf' ? digest(seed + (to === a ? 7n : 11n)) : undefined })
  const p = good(await covered.port.readSnapshot(context))
  assert.equal(p.physical.balanceA,seed+7n)
  assert.equal(p.physical.balanceB,seed+11n)
  assert.equal(good(quoteExactIn(p,a,10n*U)).amountOut,9871580343970612988n)
  for (const target of [a,b]) {
    const { port } = gateway({change: x => x.to === target && x.functionName === 'balanceOf' ? digest(seed-1n) : undefined})
    fails(await port.readSnapshot(context),'VALIDATION','ReserveDeficit')
  }
  for (const supply of [0n, 2n**112n]) {
    const { port } = gateway({change: x => x.to === pool && x.functionName === 'totalSupply' ? digest(supply) : undefined})
    fails(await port.readSnapshot(context),'VALIDATION','InvalidPoolState')
  }
})

test('CGA09 K02 K03 LP and trader balances, exact owner and allowance spender', async () => {
  const { port, trace } = gateway()
  for (const identity of [owner,trader]) {
    const lp = identity === owner
    const balance = (lp ? 9000n : 10000n) * U
    const p = good(await port.readSnapshot(identity,block))
    assert.deepEqual(p.position,{ context: identity, block, poolAddress:pool, balanceA:balance,
      balanceB:balance, lpBalance:lp ? seed : 0n, allowanceA:0n, allowanceB:0n })
    assert.deepEqual(good(await port.readPosition(identity,block)),p.position)
  }
  const approvals = trace.filter(x => x.functionName === 'allowance')
  assert.equal(approvals.length,8)
  assert.deepEqual(approvals.map(x=>x.to),[a,b,a,b,a,b,a,b])
  for (const [i,x] of approvals.entries()) assert.deepEqual(x.args,[i<4 ? owner.account : trader.account,pool])
  for (const x of trace.filter(x => x.method === 'eth_call')) assert.equal(x.params[1],'0xc')
})

test('CGA09 uint256 preserved, no LP overclaim or wrong allowance target', async () => {
  const {port} = gateway({change: x => ['balanceOf','allowance'].includes(x.functionName) && x.to !== pool ?
    digest(maxUint256) : undefined})
  assert.equal(good(await port.readPosition(owner,block)).balanceB,maxUint256)
  assert.equal(good(await port.readAllowance(owner,b,pool,block)),maxUint256)
  fails(await port.readAllowance(owner,pool,pool,block),'VALIDATION')
  fails(await port.readAllowance(owner,a,b,block),'VALIDATION')
  const over = gateway({change:x=>x.to===pool && x.functionName==='balanceOf' ? digest(seed+1n) : undefined})
  fails(await over.port.readPosition(owner,block),'VALIDATION','InvalidPosition')
})

test('CGA10 K11 advancing head retains requested original block, including later reads', async () => {
  const {port,trace} = gateway({change:({method,params},calls)=>{
    if (method==='eth_getBlockByNumber' && params[0]==='latest' && calls.some(x=>x.functionName==='getReserves'))
      return {number:'0xd',hash:digest(14),timestamp:toHex(block.timestamp+1n)}
  }})
  assert.deepEqual(good(await port.readSnapshot(context)).block,block)
  assert.deepEqual(good(await port.readPosition(owner,block)).block,block)
  assert.ok(trace.filter(x=>x.method==='eth_call').every(x=>x.params[1]==='0xc'))
})

test('CGA10 K12 reorg, failed call, malformed data and changed identity discard the batch', async () => {
  const changed = gateway({change:(x,trace)=>{
    if (x.method==='eth_getBlockByNumber' && x.params[0]==='0xc' && trace.some(t=>t.functionName==='getReserves'))
      return {number:'0xc',hash:digest(99),timestamp:toHex(block.timestamp)}
  }})
  fails(await changed.port.readSnapshot(context),'STALE_CONTEXT')
  for (const response of [null,'0x','0x01',toHex(0n,{size:33}),{error:{code:-32603,message:'private'}}]) {
    const {port} = gateway({change:x=>x.functionName==='allowance' && x.to===b ? response : undefined})
    fails(await port.readSnapshot(owner),'RPC_ERROR')
  }
  const reset = gateway({change:(x,t)=>x.method==='eth_getCode' && t.some(c=>c.functionName==='getReserves')?'0x6002':undefined})
  fails(await reset.port.readSnapshot(context),'WRONG_DEPLOYMENT')
  let loads=0
  const rotated=gateway({config:()=>++loads===1?m:{...m,deploymentId:randomUUID()}})
  fails(await rotated.port.readSnapshot(context),'STALE_CONTEXT')
})

test('CGA10 stale account and incorrect block provenance cannot publish', async () => {
  const {port,trace} = gateway({current:c=>c.account===owner.account && c.generation===2})
  fails(await port.readPosition(trader,block),'STALE_CONTEXT')
  fails(await port.readSnapshot({...owner,generation:1}),'STALE_CONTEXT')
  assert.equal(trace.length,0)
  fails(await port.readPosition(owner,{...block,timestamp:0n}),'STALE_CONTEXT')
  fails(await port.readSnapshot(owner,{...block,blockHash:digest(123)}),'STALE_CONTEXT')
  let active=true
  const late=gateway({current:()=>active,change:x=>{if(x.functionName==='balanceOf')active=false}})
  fails(await late.port.readSnapshot(owner),'STALE_CONTEXT')
})

const call = (target, functionName, args) => ({
  target, value: 0n, data: encodeFunctionData({ abi: target === pool ? abi : token, functionName, args }),
})
const swap = call(pool,'swapExactIn',[a,100n,90n,block.timestamp])
test('CGA19 exact simulation calls for both swaps, liquidity and token approvals never send', async () => {
  for (const [target, functionName, args, result] of [
    [pool,'swapExactIn',[a,100n,90n,block.timestamp],91n],
    [pool,'swapExactIn',[b,50n,10n,block.timestamp],40n],
    [pool,'addLiquidity',[10n,10n,9n,block.timestamp],10n],
    [pool,'removeLiquidity',[2n,1n,1n,block.timestamp],[2n,2n]],
    [a,'approve',[pool,100n],true], [b,'approve',[pool,5n],true],
  ]) {
    const input = call(target,functionName,args)
    const {port,trace} = gateway({change:x=>x.from?
      encodeFunctionResult({abi:target===pool?abi:token,functionName,result}):undefined})
    good(await port.simulate(input,owner,block))
    const simulation = trace.filter(x=>x.from)
    assert.equal(simulation.length,1)
    assert.equal(simulation[0].method,'eth_call')
    assert.deepEqual(simulation[0].params,[{to:target,data:input.data,from:owner.account,value:'0x0'},'0xc'])
    assert.ok(trace.every(x=>allowed.includes(x.method)))
  }
})

test('CGA19 invalid target, selector, spender, token, amounts, value and expiry rejected before simulation', async () => {
  const {port,trace} = gateway()
  for (const input of [
    {...swap,target:trader.account}, {...swap,value:1n}, {...swap,data:swap.data+'00'},
    {...swap,data:'0xdeadbeef'+swap.data.slice(10)}, {...swap,data:'0xff'+swap.data.slice(4)},
    call(a,'transfer',[pool,1n]), call(b,'approve',[a,1n]), call(a,'approve',[pool,maxUint256]),
    call(pool,'swapExactIn',[pool,1n,1n,block.timestamp]), call(pool,'swapExactIn',[a,1n,0n,block.timestamp]),
    call(pool,'removeLiquidity',[1n,1n,1n,block.timestamp-1n]),
  ]) fails(await port.simulate(input,owner,block),'VALIDATION','InvalidCalldata')
  fails(await port.simulate(swap,context,block),'VALIDATION')
  fails(await port.simulate(swap,{...owner,deploymentId:randomUUID()},block),'WRONG_DEPLOYMENT')
  assert.equal(trace.filter(x=>x.from).length,0)
})

test('CGA19 simulation distinguishes typed reverts from malformed returns and ordinary RPC errors', async () => {
  for (const [reply,code] of [[{error:{code:3,message:'execution reverted: sensitive'}},'CONTRACT_REVERT'],
    [{error:{code:-32000,message:'execution reverted'}},'CONTRACT_REVERT'],
    [{error:{code:-32603,message:'sensitive'}},'RPC_ERROR'],['0x','RPC_ERROR'],[digest(0),'RPC_ERROR']]) {
    const {port} = gateway({change:x=>x.from?reply:undefined})
    const result = await port.simulate(swap,owner,block)
    fails(result,code)
    assert.doesNotMatch(result.error.message,/sensitive/)
  }
})

const mined = { transactionHash:tx, blockNumber:'0xc', blockHash:block.blockHash, status:'0x1',
  from:owner.account, to:pool }
test('CGA20 K13 canonical receipt, reverted, unresolved and RPC failure stay distinct', async () => {
  const read = reply => gateway({change:x=>x.method==='eth_getTransactionReceipt' && x.params[0]===tx?
    reply:undefined}).port.readReceipt(tx,owner)
  assert.equal(good(await read(null)),null)
  for (const [status,label] of [['0x1','success'],['0x0','reverted']])
    assert.deepEqual(good(await read({...mined,status})),{context:owner,hash:tx,block,status:label})
  fails(await read({error:{code:-32000,message:'failed'}}),'RPC_ERROR')
  fails(await read({...mined,status:'0x2'}),'RPC_ERROR')
  for (const patch of [{transactionHash:digest(991)},{blockHash:badHash()},{blockNumber:'0xd'},
    {from:trader.account},{to:trader.account}]) fails(await read({...mined,...patch}),'STALE_CONTEXT')
  const {port,trace}=gateway()
  fails(await port.readReceipt(tx,{...owner,deploymentId:randomUUID()}),'WRONG_DEPLOYMENT')
  assert.equal(trace.length,0)
})

function badHash() { return digest(999) }
function event(eventName='LiquidityAdded') {
  const swapEvent = eventName==='Swap'
  const values = swapEvent ? [100n,90n] : [seed,seed,seed]
  return { address:pool, blockNumber:'0xc', blockHash:block.blockHash, transactionHash:tx,
    logIndex:'0x1', removed:false,
    topics:encodeEventTopics({abi,eventName,args:{actor:owner.account,...(swapEvent?{tokenIn:a}:{})}}),
    data:encodeAbiParameters(values.map(()=>({type:'uint256'})),values) }
}
const range = {fromInclusive:3n,toInclusive:12n}

test('CGA21 K14 bounded pool-only filters and canonical provenance for all three economic events', async () => {
  for (const [name,kind] of [['Swap','swap'],['LiquidityAdded','add'],['LiquidityRemoved','remove']]) {
    const {port,trace}=gateway({change:x=>x.method==='eth_getLogs'?[event(name)]:undefined})
    const events=good(await port.readPoolLogs(context,range))
    const fields = kind==='swap'?{tokenIn:a,amountIn:100n,amountOut:90n}:{amountA:seed,amountB:seed,shares:seed}
    assert.deepEqual(events,[{kind,chainId:31337,deploymentId:m.deploymentId,poolAddress:pool,
      actor:owner.account,txHash:tx,block,logIndex:1n,...fields}])
    assert.deepEqual(trace.find(x=>x.method==='eth_getLogs').params,[{address:pool,fromBlock:'0x3',toBlock:'0xc',
      topics:[['Swap','LiquidityAdded','LiquidityRemoved'].map(n=>event(n).topics[0])]}])
  }
  assert.deepEqual(good(await gateway().port.readPoolLogs(context,range)),[])
})

test('CGA21 invalid range, wrong emitter, removed, malformed or noncanonical logs never become empty history', async () => {
  const {port,trace}=gateway()
  for (const [fromInclusive,toInclusive] of [[2n,12n],[3n,13n],[5n,4n],[3n,2003n]])
    fails(await port.readPoolLogs(context,{fromInclusive,toInclusive}),'VALIDATION')
  assert.equal(trace.filter(x=>x.method==='eth_getLogs').length,0)
  for (const patch of [{removed:true},{removed:undefined},{address:b},{blockNumber:'0xd'},
    {transactionHash:badHash()},{blockHash:badHash()},{logIndex:null},{topics:[]},
    {topics:[badHash(),event().topics[1]]},{data:'0x12'}]) {
    const source=gateway({change:x=>x.method==='eth_getLogs'?[event(),{...event(),...patch}]:undefined})
    assert.equal((await source.port.readPoolLogs(context,range)).ok,false)
  }
  const failed=gateway({change:x=>x.method==='eth_getLogs'?{error:{code:-32000,message:'unavailable'}}:undefined})
  fails(await failed.port.readPoolLogs(context,range),'RPC_ERROR')
})

test('CGA09 CGA19 missing mandatory references cannot fall back to latest or an ambient account', async () => {
  const { port, trace } = gateway()
  fails(await port.readPosition(owner, undefined), 'VALIDATION', 'InvalidBlock')
  fails(await port.readAllowance(owner, a, pool, undefined), 'VALIDATION', 'InvalidBlock')
  fails(await port.simulate(swap, owner, undefined), 'VALIDATION', 'InvalidBlock')
  fails(await port.readPosition(context, block), 'VALIDATION', 'InvalidContext')
  assert.equal(trace.length, 0)
})

test('CGA21 inclusive 2,000-block limit applies even when the verified head is far ahead', async () => {
  const { port, trace } = gateway({ change: ({ method, params, functionName, to }) => {
    if (method === 'eth_getBlockByNumber' && ['latest',toHex(3000)].includes(params[0]))
      return { number: toHex(3000), hash: digest(3001), timestamp: toHex(1800003000) }
    if (method === 'eth_call') {
      const contract = to === pool ? abi : token
      const letter = to === a ? 'A' : 'B'
      const result = { name: to === pool ? 'DeFiScope LP Token' : 'DeFiScope Demo '+letter,
        symbol: to === pool ? 'DSLP' : 'DEMO-'+letter, decimals: 18, totalSupply: 1000000n*U,
        tokenA: a, tokenB: b, feeBps: 30, maxRaw: 2n**112n-1n }[functionName]
      return encodeFunctionResult({abi:contract,functionName,result})
    }
  }})
  assert.deepEqual(good(await port.readPoolLogs(context, {fromInclusive:3n,toInclusive:2002n})), [])
  fails(await port.readPoolLogs(context, {fromInclusive:3n,toInclusive:2003n}), 'VALIDATION', 'InvalidBlock')
  assert.equal(trace.filter(x=>x.method==='eth_getLogs').length, 1)
})
