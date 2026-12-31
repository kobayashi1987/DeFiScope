import { createChainGateway } from "../adapters/chain/ChainGateway.js";
import { WalletSession } from "../adapters/wallet/WalletSession.js";
import type { WalletStatus } from "../adapters/wallet/WalletGuard.js";
import type { ProviderChoice } from "../adapters/wallet/providerDiscovery.js";
import type { DeploymentManifest } from "../config/deploymentManifest.js";
import { loadDeployment } from "../config/loadDeployment.js";
import { sameBlock, sameContext } from "../domain/context.js";
import type { AppError } from "../domain/errors.js";
import type { PoolSnapshot } from "../domain/models.js";
import type { BlockRef, DeploymentId, SessionContext } from "../domain/types.js";

type Scope = "pool" | "personal";
export type Observation = Readonly<{
  status: "loading" | "unavailable" | "ready" | "stale";
  data?: PoolSnapshot;
  key?: string;
  message?: string;
  refreshing?: boolean;
}>;
export type View = Readonly<{
  pool: Observation;
  personal: Observation;
  wallet: WalletStatus;
  choices: readonly ProviderChoice[];
}>;
const unavailable: Observation = { status: "unavailable" };
const loading: Observation = { status: "loading" };
const initial: View = { pool: loading, personal: unavailable, wallet: { status: "disconnected" }, choices: [] };

export function cacheKey(context: SessionContext, epoch: number, provider: string | null, block: BlockRef) {
  return JSON.stringify([context.deploymentId, context.chainId, epoch, provider, context.account ?? null,
    context.generation, context.account ? "position" : "snapshot", block.blockNumber.toString(), block.blockHash]);
}

function freezeSnapshot(value: PoolSnapshot) {
  Object.freeze(value.context);
  Object.freeze(value.block);
  if (value.position) {
    Object.freeze(value.position.context);
    Object.freeze(value.position.block);
    Object.freeze(value.position);
  }
  if (value.physical) {
    Object.freeze(value.physical.block);
    Object.freeze(value.physical);
  }
  return Object.freeze(value);
}

// One retained observation per scope. Revisions also reject transports that ignore abort.
class Requests {
  private controller = new AbortController();
  private revision = 0;
  cancel() {
    ++this.revision;
    this.controller.abort();
  }
  start(fetcher: typeof fetch) {
    this.cancel();
    this.controller = new AbortController();
    const { signal } = this.controller;
    const ticket = this.revision;
    const read: typeof fetch = (url, options) => fetcher(url, {
      ...options, signal: options?.signal ? AbortSignal.any([signal, options.signal]) : signal,
    });
    return { read, current: () => this.revision === ticket && !signal.aborted };
  }
}

function pending(last: Observation, failure?: string): Observation {
  return last.data ? { ...last, status: "stale", refreshing: !failure,
    message: failure ?? "Refreshing reads" } : loading;
}

export class ReadStore {
  private view = initial;
  private readonly listeners = new Set<() => void>();
  private readonly requests = { pool: new Requests(), personal: new Requests() };
  private session?: WalletSession;
  private config: DeploymentManifest | undefined;
  private epoch = 0;

  constructor(private readonly host: EventTarget, private readonly fetcher: typeof fetch = fetch) {}

  snapshot = () => this.view;
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => { this.listeners.delete(notify); };
  };
  private publish(change: Partial<View>) {
    this.view = { ...this.view, ...change };
    for (const listener of this.listeners) listener();
  }

  mount = () => {
    const session = this.session = new WalletSession(this.host, this.fetcher);
    const choices = () => this.publish({ choices: session.choices() });
    const off = session.subscribeChoices(choices);
    session.subscribeContext(() => {
      this.requests.personal.cancel();
      const wallet = session.status();
      this.publish({ wallet, personal: unavailable });
      if (wallet.status === "verifiedReadOnly") void this.refreshPersonal();
    });
    choices();
    void this.refresh();
    return () => {
      off();
      this.requests.pool.cancel();
      this.requests.personal.cancel();
      session.dispose();
      delete this.session;
      this.config = undefined;
      this.view = initial;
    };
  };

  async connect(id: string) {
    const session = this.session;
    if (!session) return;
    const selected = session.selectProvider(id);
    const result = selected.ok ? await session.connect() : selected;
    if (!result.ok && this.session === session && session.status().status === "disconnected" &&
        result.error.code !== "STALE_CONTEXT")
      this.publish({ choices: session.choices(), wallet: { status: "unverified", error: result.error } });
  }
  disconnect = () => { void this.session?.disconnect(); };

  private reset(config: DeploymentManifest | undefined, pool: Observation) {
    ++this.epoch;
    this.config = config;
    this.requests.personal.cancel();
    this.publish({ pool, personal: unavailable });
    if (this.session?.status().status !== "disconnected") this.session?.invalidate();
  }

  private failed(scope: Scope, error: AppError) {
    const last = this.view[scope];
    const failure: Observation = { status: "unavailable", message: error.message };
    if (["STALE_CONTEXT", "WRONG_DEPLOYMENT", "WRONG_CHAIN", "NOT_AVAILABLE"].includes(error.code)) {
      this.requests.pool.cancel();
      this.reset(undefined, failure);
    } else {
      const observation = last.data ? pending(last, error.message) : failure;
      if (scope === "pool") {
        this.requests.personal.cancel();
        const prior = this.view.personal;
        this.publish({ pool: observation, personal: prior.data ? pending(prior, error.message) : failure });
      } else this.publish({ personal: observation });
    }
  }

  refresh = async () => {
    const session = this.session;
    if (!session) return;
    const request = this.requests.pool.start(this.fetcher);
    this.publish({ pool: pending(this.view.pool), choices: session.choices() });
    const loaded = await loadDeployment(request.read);
    if (!request.current()) return;
    if (!loaded.ok) return this.failed("pool", loaded.error);
    const config = loaded.value;
    if (JSON.stringify(config) !== JSON.stringify(this.config)) this.reset(config, loading);
    const context = { chainId: config.chainId, deploymentId: config.deploymentId as DeploymentId,
      generation: this.epoch };
    const gateway = createChainGateway(config, request.current, request.read);
    if (!gateway.ok) return this.failed("pool", gateway.error);
    const result = await gateway.value.readSnapshot(context);
    if (!request.current()) return;
    if (!result.ok) return this.failed("pool", result.error);
    const data = freezeSnapshot(result.value);
    const prior = this.view.pool.data;
    if (prior && (data.block.blockNumber < prior.block.blockNumber ||
        (data.block.blockNumber === prior.block.blockNumber && !sameBlock(data.block, prior.block)))) {
      this.reset(undefined, { status: "unavailable", message: "Local chain changed. Retry reads." });
      return;
    }
    const wallet = session.status();
    if (wallet.status === "verifiedReadOnly" && !sameBlock(wallet.block, data.block)) {
      this.requests.personal.cancel();
      this.publish({ personal: unavailable });
    }
    this.publish({ pool: { status: "ready", data, key: cacheKey(context, this.epoch, null, data.block) } });
    if (wallet.status === "verifiedReadOnly" || wallet.status === "wrongChain" || wallet.status === "unverified")
      await session.refresh();
  };

  async refreshPersonal() {
    const session = this.session;
    const wallet = session?.status();
    const config = this.config;
    if (!session || !config || wallet?.status !== "verifiedReadOnly") return;
    const publicBlock = this.view.pool.data?.block;
    if (wallet.manifestKey !== JSON.stringify(config) || (publicBlock &&
        (wallet.block.blockNumber < publicBlock.blockNumber ||
        (wallet.block.blockNumber === publicBlock.blockNumber && !sameBlock(wallet.block, publicBlock))))) {
      this.requests.pool.cancel();
      this.reset(undefined, { status: "unavailable", message: "Deployment or block changed. Retry reads." });
      return;
    }
    if (publicBlock && wallet.block.blockNumber > publicBlock.blockNumber && this.view.pool.status === "ready")
      this.publish({ pool: pending(this.view.pool, "Newer block observed. Retry reads.") });
    const { context, providerId, block } = wallet;
    const request = this.requests.personal.start(this.fetcher);
    const epoch = this.epoch;
    const current = () => request.current() && epoch === this.epoch && session.guard.ready(context).ok;
    const gateway = createChainGateway(config, current, request.read);
    if (!gateway.ok) return this.failed("personal", gateway.error);
    this.publish({ personal: pending(this.view.personal) });
    const result = await gateway.value.readSnapshot(context, block);
    if (!current()) return;
    if (!result.ok) return this.failed("personal", result.error);
    const data = freezeSnapshot(result.value);
    if (!sameBlock(data.block, block) || !sameContext(data.context, context) || !data.position)
      return session.invalidate();
    this.publish({ personal: { status: "ready", data, key: cacheKey(context, epoch, providerId, block) } });
  }
}
