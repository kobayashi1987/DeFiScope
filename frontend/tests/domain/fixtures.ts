import type { Result } from "../../src/domain/errors.js";
import type { AccountContext } from "../../src/domain/types.js";
import type { PoolSnapshot, Position } from "../../src/domain/models.js";
import { sessionContext } from "../../src/domain/context.js";
import { MAX_RAW } from "../../src/domain/constants.js";
import { address, blockRef, hash } from "../../src/domain/validation.js";

export function valid<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

export const account = valid(address("0x" + "ab".repeat(20)));
export const other = valid(address("0x" + "cd".repeat(20)));
export const publicContext = valid(sessionContext({
  deploymentId: "12345678-1234-4234-8234-123456789abc", chainId: 31337, generation: 0,
}));
export const context: AccountContext = { ...publicContext, account };
export const block = valid(blockRef({ blockNumber: 12n, blockHash: "0x" + "ef".repeat(32), timestamp: 120n }));
export const txHash = valid(hash("0x" + "01".repeat(32)));
export const poolAddress = valid(address("0x" + "12".repeat(20)));
export const position: Position = {
  context, block, poolAddress, balanceA: 0n, balanceB: 0n, lpBalance: 0n, allowanceA: 0n, allowanceB: 0n,
};
export const snapshot: PoolSnapshot = {
  context, block, poolAddress, tokenA: valid(address("0x" + "34".repeat(20))),
  tokenB: valid(address("0x" + "56".repeat(20))), feeBps: 30n, maxRaw: MAX_RAW,
  reserveA: 3n, reserveB: 5n, totalShares: 3n,
};
