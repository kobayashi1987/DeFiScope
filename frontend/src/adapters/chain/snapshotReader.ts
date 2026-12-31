import { decodeFunctionResult, encodeFunctionData, toHex, type Hex } from "viem";
import { FEE_BPS, MAX_RAW } from "../../domain/constants.js";
import { checkSnapshot } from "../../domain/context.js";
import type { Result } from "../../domain/errors.js";
import type { PoolSnapshot, Position } from "../../domain/models.js";
import type { AccountContext, Address, SessionContext } from "../../domain/types.js";
import { AMMPoolAbi, DemoTokenAbi } from "../../generated/abi.js";
import { bytes, malformed, type VerifiedDeployment } from "./deploymentVerifier.js";
import type { ReadTransport } from "./localClient.js";

export type Observation = Readonly<{
  read: ReadTransport;
  deployment: VerifiedDeployment;
  context: SessionContext;
}>;

async function query({ read, deployment }: Observation, to: Address, data: Hex, words = 1) {
  const raw = bytes(await read("eth_call", [{ to, data }, toHex(deployment.block.blockNumber)]));
  if (raw.length !== 2 + 64 * words) malformed();
  return raw;
}

async function balance(obs: Observation, token: Address, owner: Address) {
  const abi = token === obs.deployment.poolAddress ? AMMPoolAbi : DemoTokenAbi;
  const functionName = "balanceOf";
  const data = await query(obs, token, encodeFunctionData({ abi, functionName, args: [owner] }));
  return decodeFunctionResult({ abi, functionName, data });
}

export async function allowance(obs: Observation, token: Address, owner: Address) {
  const abi = DemoTokenAbi;
  const functionName = "allowance";
  const data = await query(obs, token, encodeFunctionData({
    abi, functionName, args: [owner, obs.deployment.poolAddress],
  }));
  return decodeFunctionResult({ abi, functionName, data });
}

async function position(obs: Observation, context: AccountContext): Promise<Position> {
  const { tokenA, tokenB, poolAddress, block } = obs.deployment;
  const [balanceA, balanceB, lpBalance, allowanceA, allowanceB] = await Promise.all([
    balance(obs, tokenA, context.account), balance(obs, tokenB, context.account),
    balance(obs, poolAddress, context.account), allowance(obs, tokenA, context.account),
    allowance(obs, tokenB, context.account),
  ]);
  return { context, block, poolAddress, balanceA, balanceB, lpBalance, allowanceA, allowanceB };
}

export async function snapshot(obs: Observation): Promise<Result<PoolSnapshot>> {
  const { context, deployment } = obs;
  const { tokenA, tokenB, poolAddress, block } = deployment;
  const abi = AMMPoolAbi;
  const [reserves, supply, balanceA, balanceB, owned] = await Promise.all([
    query(obs, poolAddress, encodeFunctionData({ abi, functionName: "getReserves" }), 2),
    query(obs, poolAddress, encodeFunctionData({ abi, functionName: "totalSupply" })),
    balance(obs, tokenA, poolAddress), balance(obs, tokenB, poolAddress),
    context.account ? position(obs, { ...context, account: context.account }) : undefined,
  ]);
  const [reserveA, reserveB] = decodeFunctionResult({ abi, functionName: "getReserves", data: reserves });
  const totalShares = decodeFunctionResult({ abi, functionName: "totalSupply", data: supply });
  // The verifier checked both immutable constants at this same block.
  return checkSnapshot({
    context, block, tokenA, tokenB, poolAddress, reserveA, reserveB, totalShares,
    feeBps: FEE_BPS, maxRaw: MAX_RAW, physical: { block, balanceA, balanceB },
    ...(owned ? { position: owned } : {}),
  });
}
