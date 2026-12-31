import { decodeFunctionData, decodeFunctionResult, encodeFunctionData, toHex } from "viem";
import { invalid, ok, type Result } from "../../domain/errors.js";
import type { Call } from "../../domain/types.js";
import { operationAmount } from "../../domain/validation.js";
import { AMMPoolAbi, DemoTokenAbi } from "../../generated/abi.js";
import { bytes, malformed } from "./deploymentVerifier.js";
import { executionReverted } from "./localClient.js";
import type { Observation } from "./snapshotReader.js";

const amount = (n: bigint) => operationAmount(n).ok;

function validate({ deployment: d }: Observation, call: Call) {
  if (!call || call.value !== 0n || typeof call.data !== "string") return;
  const { target, data } = call;
  const token = target === d.tokenA || target === d.tokenB;
  if (!token && target !== d.poolAddress) return;
  if (data.length !== (token ? 138 : 266)) return;
  if (token) {
    const abi = DemoTokenAbi;
    const decoded = decodeFunctionData({ abi, data });
    if (decoded.functionName !== "approve") return;
    const [spender, value] = decoded.args;
    if (spender.toLowerCase() !== d.poolAddress || !amount(value)) return;
    if (encodeFunctionData({ abi, ...decoded }) !== data) return;
    return decoded.functionName;
  }
  const abi = AMMPoolAbi;
  const decoded = decodeFunctionData({ abi, data });
  switch (decoded.functionName) {
    case "swapExactIn": {
      const [tokenIn, input, minimum, deadline] = decoded.args;
      if (![d.tokenA, d.tokenB].some(t => t === tokenIn.toLowerCase()) ||
          !amount(input) || !amount(minimum) || deadline < d.block.timestamp) return;
      break;
    }
    case "addLiquidity":
    case "removeLiquidity": {
      const [first, second, third, deadline] = decoded.args;
      if (![first, second, third].every(amount) || deadline < d.block.timestamp) return;
      break;
    }
    default: return;
  }
  if (encodeFunctionData({ abi, ...decoded }) !== data) return;
  return decoded.functionName;
}

export async function simulate(obs: Observation, call: Call): Promise<Result<void>> {
  let functionName;
  try {
    functionName = validate(obs, call);
  } catch {
    return invalid("call", "InvalidCalldata");
  }
  if (!functionName || !obs.context.account) return invalid("call", "InvalidCalldata");
  const response = await obs.read("eth_call", [{
    from: obs.context.account, to: call.target, data: call.data, value: "0x0",
  }, toHex(obs.deployment.block.blockNumber)]);
  if (response === executionReverted)
    return { ok: false, error: { code: "CONTRACT_REVERT", message: "Simulation reverted at the selected block" } };
  const data = bytes(response);
  if (data.length !== (functionName === "removeLiquidity" ? 130 : 66)) malformed();
  if (functionName === "approve") {
    if (BigInt(data) !== 1n) malformed();
  } else {
    const result = decodeFunctionResult({ abi: AMMPoolAbi, functionName, data });
    const outputs = typeof result === "bigint" ? [result] : result;
    if (!outputs.every(amount)) malformed();
  }
  return ok(undefined);
}
