import type { Result } from "../domain/errors.js";
import type { ReceiptRef } from "../domain/lifecycle.js";
import type { PoolEvent, PoolSnapshot, Position } from "../domain/models.js";
import type { AccountContext, Address, BlockRange, BlockRef, Call, Hash, Raw, SessionContext } from "../domain/types.js";

export interface ReadPort {
  verifyDeployment(context: SessionContext): Promise<Result<BlockRef>>;
  readSnapshot(context: SessionContext, block?: BlockRef): Promise<Result<PoolSnapshot>>;
  readPosition(context: AccountContext, block: BlockRef): Promise<Result<Position>>;
  readAllowance(context: AccountContext, token: Address, pool: Address, block: BlockRef): Promise<Result<Raw>>;
  simulate(call: Call, context: AccountContext, block: BlockRef): Promise<Result<void>>;
  readReceipt(hash: Hash, context: AccountContext): Promise<Result<ReceiptRef | null>>;
  readPoolLogs(context: SessionContext, range: BlockRange): Promise<Result<readonly PoolEvent[]>>;
}
