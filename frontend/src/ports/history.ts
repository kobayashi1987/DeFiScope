import type { Result } from "../domain/errors.js";
import type { PoolEvent } from "../domain/models.js";
import type { Address, BlockRange, SessionContext } from "../domain/types.js";

export interface HistoryPort {
  listEvents(context: SessionContext, range: BlockRange,
    filter?: Readonly<{ actor?: Address; kind?: PoolEvent["kind"] }>): Promise<Result<readonly PoolEvent[]>>;
}
