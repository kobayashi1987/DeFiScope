import { loadDeployment, validateDeployment } from "../../config/loadDeployment.js";
import type { DeploymentManifest } from "../../config/deploymentManifest.js";
import { sameContext, sessionContext } from "../../domain/context.js";
import { invalid, ok, type Result } from "../../domain/errors.js";
import type { AccountContext, BlockRef, SessionContext } from "../../domain/types.js";
import { blockRef, hash } from "../../domain/validation.js";
import type { ReadPort } from "../../ports/read.js";
import { bounded, stale, VerificationError, verifyDeployment } from "./deploymentVerifier.js";
import { inRange, poolLogs, receipt } from "./evidence.js";
import { createLocalClient, type ReadTransport } from "./localClient.js";
import { simulate } from "./simulation.js";
import { allowance, snapshot, type Observation } from "./snapshotReader.js";

// The caller owns session generation and consent. Account-bearing contexts must
// be approved by its current verified-session predicate, never ambient state.
type Current = (context: SessionContext) => boolean;
type Read<T> = (obs: Observation) => Promise<Result<T>>;

export function createChainGateway(input: unknown, current: Current, fetcher: typeof fetch = fetch): Result<ReadPort> {
  const parsed = validateDeployment(input);
  if (!parsed.ok) return parsed;
  const client = createLocalClient(parsed.value, fetcher);
  if (!client.ok) return client;
  return ok(new ChainGateway(parsed.value, client.value, current, fetcher));
}

class ChainGateway implements ReadPort {
  constructor(private readonly manifest: DeploymentManifest, private readonly transport: ReadTransport,
    private readonly current: Current, private readonly fetcher: typeof fetch) {}

  private async observe<T>(input: SessionContext, requested: BlockRef | undefined, work: Read<T>): Promise<Result<T>> {
    const parsed = sessionContext(input);
    if (!parsed.ok) return parsed;
    const context = parsed.value;
    if (context.deploymentId !== this.manifest.deploymentId)
      return { ok: false, error: { code: "WRONG_DEPLOYMENT", message: "Inactive deployment" } };
    const requestedRef = requested === undefined ? undefined : blockRef(requested);
    if (requestedRef && !requestedRef.ok) return requestedRef;
    const isCurrent = () => sameContext(input, context) && this.current(context);
    const scope = { generation: context.generation, isCurrent };
    const checkConfig = async () => {
      if (!isCurrent()) stale();
      const config = await loadDeployment(this.fetcher);
      if (!isCurrent()) stale();
      if (!config.ok) return config;
      if (JSON.stringify(config.value) !== JSON.stringify(this.manifest)) stale();
      return ok(undefined);
    };
    try {
      const initial = await checkConfig();
      if (!initial.ok) return initial;
      const start = await verifyDeployment(this.manifest,
        requestedRef ? { ...scope, anchor: requestedRef.value } : scope, this.transport);
      if (!start.ok) return start;
      const result = await work({ context, deployment: start.value, read: bounded(this.transport, scope) });
      // Repeat identity at N even if latest moved. Only a still-canonical N
      // can be published. No cross-request cache or implicit upgrade to latest.
      const end = await verifyDeployment(this.manifest, { ...scope, anchor: start.value.block }, this.transport);
      if (!end.ok) return end;
      const final = await checkConfig();
      if (!final.ok) return final;
      if (!isCurrent()) stale();
      return result;
    } catch (error) {
      if (error instanceof VerificationError)
        return { ok: false, error: { code: error.code, message: error.message } };
      return { ok: false, error: { code: "RPC_ERROR", message: "Unable to validate the local read" } };
    }
  }

  private accountRead<T>(context: AccountContext, block: BlockRef,
    work: (obs: Observation, owner: AccountContext) => Promise<Result<T>>) {
    if (!context?.account) return Promise.resolve(invalid("account", "InvalidContext"));
    if (!block) return Promise.resolve(invalid("block", "InvalidBlock"));
    return this.observe(context, block, obs => {
      const account = obs.context.account;
      if (!account) return Promise.resolve(invalid("account", "InvalidContext"));
      return work(obs, { ...obs.context, account });
    });
  }

  verifyDeployment: ReadPort["verifyDeployment"] = context =>
    this.observe(context, undefined, async obs => ok(obs.deployment.block));

  readSnapshot: ReadPort["readSnapshot"] = (context, block) => this.observe(context, block, snapshot);

  readPosition: ReadPort["readPosition"] = (context, block) =>
    this.accountRead(context, block, async obs => {
      const result = await snapshot(obs);
      if (!result.ok) return result;
      return result.value.position ? ok(result.value.position) : invalid("position", "InvalidPosition");
    });

  readAllowance: ReadPort["readAllowance"] = (context, token, pool, block) =>
    this.accountRead(context, block, async (obs, owner) => {
      const { tokenA, tokenB, poolAddress } = obs.deployment;
      if (pool !== poolAddress || (token !== tokenA && token !== tokenB))
        return invalid("allowance", "UnsupportedToken");
      return ok(await allowance(obs, token, owner.account));
    });

  simulate: ReadPort["simulate"] = (call, context, block) => {
    const copy = { ...call };
    return this.accountRead(context, block, obs => simulate(obs, copy));
  };

  readReceipt: ReadPort["readReceipt"] = (tx, context) =>
    this.observe(context, undefined, async obs => {
      if (!obs.context.account) return invalid("account", "InvalidContext");
      const id = hash(tx);
      if (!id.ok || BigInt(id.value) === 0n) return invalid("transaction", "InvalidHash");
      return ok(await receipt(obs, { ...obs.context, account: obs.context.account }, id.value));
    });

  readPoolLogs: ReadPort["readPoolLogs"] = (context, range) => {
    const copy = { ...range };
    return this.observe(context, undefined, async obs =>
      inRange(obs, copy) ? ok(await poolLogs(obs, copy)) : invalid("range", "InvalidBlock"));
  };
}
