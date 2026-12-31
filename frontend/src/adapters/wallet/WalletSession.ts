import { loadDeployment } from "../../config/loadDeployment.js";
import { LOCAL_CHAIN_ID } from "../../domain/constants.js";
import { ok, type AppError, type Result } from "../../domain/errors.js";
import type { AccountContext, Address, SessionState } from "../../domain/types.js";
import type { WalletPort } from "../../ports/wallet.js";
import { verifyDeployment } from "../chain/deploymentVerifier.js";
import { createLocalClient, type ReadTransport } from "../chain/localClient.js";
import { ProviderDiscovery, type InjectedProvider, type ProviderListener } from "./providerDiscovery.js";
import { accounts, chainId, providerError, WalletFailure, walletReader } from "./walletTransport.js";
import { WalletGuard, type WalletStatus } from "./WalletGuard.js";

type Selection = {
  id: string;
  provider: InjectedProvider;
  listeners: Map<string, ProviderListener>;
  permitted: boolean;
  prompting: boolean;
};
const stale: AppError = { code: "STALE_CONTEXT", message: "Wallet context changed" };
const absent: AppError = { code: "WALLET_ABSENT", message: "Choose an available wallet" };
const disconnected: AppError = { code: "DISCONNECTED", message: "No account connected" };
const fail = (error: AppError): Result<never> => ({ ok: false, error });
function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new WalletFailure(result.error);
  return result.value;
}
function portState(state: WalletStatus): SessionState {
  switch (state.status) {
    case "verifiedReadOnly": return { status: "connected", context: state.context };
    case "disconnected": return { status: "disconnected" };
    case "wrongChain": return { status: "wrongChain", observedChainId: state.observedChainId };
    default: return { status: "unverified" };
  }
}

// Keep generations distinct even when a session is disposed and reconstructed.
let epoch = 0;
const prompts = new WeakSet<InjectedProvider>();

export class WalletSession implements WalletPort {
  readonly #discovery: ProviderDiscovery;
  readonly #subscribers = new Set<(state: SessionState) => void>();
  #selection: Selection | undefined;
  #state: WalletStatus = Object.freeze({ status: "disconnected" });
  #generation = 0;
  #disposed = false;
  readonly guard = new WalletGuard(() => this.status());
  readonly requestWrite = this.guard.requestWrite;

  constructor(host: EventTarget, private readonly fetcher: typeof fetch = fetch) {
    this.#discovery = new ProviderDiscovery(host);
    this.#discovery.subscribe(() => this.#checkSelection());
  }

  subscribeChoices(listener: () => void) { return this.#discovery.subscribe(listener); }
  choices() { return this.#discovery.choices(); }
  status(): WalletStatus {
    this.#checkSelection();
    return this.#state;
  }
  async getContext() { return ok(portState(this.status())); }
  subscribeContext(listener: (state: SessionState) => void) {
    if (!this.#disposed) this.#subscribers.add(listener);
    return () => { this.#subscribers.delete(listener); };
  }

  #publish(state: WalletStatus) {
    if (state.status === "unverified") Object.freeze(state.error);
    this.#state = Object.freeze(state);
    for (const listener of this.#subscribers) {
      if (this.#state !== state) break;
      try { listener(portState(state)); } catch { /* Isolate observers. */ }
    }
  }

  #begin(state: WalletStatus) {
    if (epoch >= Number.MAX_SAFE_INTEGER) {
      this.dispose();
      return -1;
    }
    const generation = this.#generation = ++epoch;
    this.#publish(state);
    return generation;
  }

  #checkSelection() {
    const selected = this.#selection;
    if (selected && this.#discovery.resolve(selected.id) !== selected.provider) this.#clear(stale);
  }

  #clear(error?: AppError) {
    const old = this.#selection;
    this.#selection = undefined;
    if (epoch < Number.MAX_SAFE_INTEGER) this.#generation = ++epoch;
    if (old) for (const [event, listener] of old.listeners) {
      try { old.provider.removeListener(event, listener); } catch { /* Detached by identity. */ }
    }
    this.#publish(error ? { status: "unverified", error } : { status: "disconnected" });
  }

  selectProvider(id: string): Result<void> {
    this.#checkSelection();
    const provider = this.#discovery.resolve(id);
    if (!provider || this.#disposed) return fail(absent);
    if (this.#selection?.provider === provider) return ok(undefined);
    if (this.#selection) this.#clear();
    if (this.#disposed || this.#selection) return fail(stale);
    const selected: Selection = { id, provider, listeners: new Map(), permitted: false, prompting: false };
    this.#selection = selected;
    try {
      for (const event of ["accountsChanged", "chainChanged", "connect", "disconnect"]) {
        const listener = (data: unknown) => this.#event(selected, event, data);
        selected.listeners.set(event, listener);
        provider.on(event, listener);
        if (this.#selection !== selected) return fail(stale);
      }
      return ok(undefined);
    } catch {
      this.#clear(absent);
      return fail(absent);
    }
  }

  #event(selected: Selection, event: string, data: unknown) {
    if (selected !== this.#selection) return;
    try {
      if (event === "disconnect") return this.#clear(disconnected);
      if (event === "accountsChanged") {
        if (!accounts(data).length) return this.#clear();
      } else if (event === "chainChanged") chainId(data);
      else chainId((data as { chainId?: unknown }).chainId);
    } catch {
      return this.#clear(providerError(null));
    }
    // Events invalidate immediately. Only live reads may restore readiness.
    if (selected.prompting) this.#begin({ status: "connecting" });
    else if (selected.permitted) void this.refresh();
    else this.#begin({ status: "disconnected" });
  }

  async disconnect() { this.#clear(); return ok(undefined); }
  invalidate() { this.#clear(stale); }
  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#clear();
    this.#subscribers.clear();
    this.#discovery.dispose();
  }

  async connect(): Promise<Result<AccountContext>> {
    this.#checkSelection();
    if (!this.#selection) {
      const options = this.choices();
      if (!options.length) return fail(absent);
      if (options.length !== 1 || !options[0])
        return fail({ code: "NOT_AVAILABLE", message: "Select one wallet first" });
      const result = this.selectProvider(options[0].id);
      if (!result.ok) return result;
    }
    const selected = this.#selection;
    if (!selected) return fail(stale);
    if (selected.permitted) return this.refresh();
    if (prompts.has(selected.provider))
      return fail({ code: "NOT_AVAILABLE", message: "Account request already pending" });
    prompts.add(selected.provider);
    selected.prompting = true;
    const ticket = this.#begin({ status: "connecting" });
    try {
      const config = unwrap(await loadDeployment(this.fetcher));
      this.#checkSelection();
      if (selected !== this.#selection) return fail(stale);
      const result = await selected.provider.request({ method: "eth_requestAccounts" });
      this.#checkSelection();
      if (selected !== this.#selection) return fail(stale);
      const account = accounts(result)[0];
      if (!account) throw new WalletFailure(disconnected);
      selected.permitted = true;
      selected.prompting = false;
      // A concurrent event supersedes the prompt's account, never its permission.
      return this.#verify(selected, ticket === this.#generation ? account : undefined, JSON.stringify(config));
    } catch (cause) {
      if (selected !== this.#selection) return fail(stale);
      const error = providerError(cause);
      this.#clear(error);
      return fail(error);
    } finally {
      selected.prompting = false;
      prompts.delete(selected.provider);
    }
  }

  async refresh(): Promise<Result<AccountContext>> {
    this.#checkSelection();
    const selected = this.#selection;
    return selected?.permitted ? this.#verify(selected) : fail(disconnected);
  }

  async #verify(selected: Selection, expected?: Address, original?: string): Promise<Result<AccountContext>> {
    const generation = this.#begin({ status: "verifying" });
    const isCurrent = () => {
      this.#checkSelection();
      return this.#selection === selected && this.#generation === generation;
    };
    let failure: AppError | undefined;
    const reader = walletReader(selected.provider, error => { failure = error; });
    const read: ReadTransport = async (method, params) => {
      if (!isCurrent()) throw new WalletFailure(stale);
      const value = await reader(method, params);
      if (!isCurrent()) throw new WalletFailure(stale);
      return value;
    };
    try {
      const config = unwrap(await loadDeployment(this.fetcher));
      if (original && original !== JSON.stringify(config)) throw new WalletFailure(stale);
      const observedChainId = chainId(await read("eth_chainId", []));
      if (!isCurrent()) return fail(stale);
      if (observedChainId !== BigInt(LOCAL_CHAIN_ID)) {
        this.#publish({ status: "wrongChain", observedChainId, ...(expected && { observedAccount: expected }) });
        return fail({ code: "WRONG_CHAIN", message: "Select the local network manually" });
      }
      const account = accounts(await read("eth_accounts", []))[0];
      if (!account) throw new WalletFailure(disconnected);
      if (expected && expected !== account) throw new WalletFailure(stale);
      const local = unwrap(createLocalClient(config, this.fetcher));
      const verified = unwrap(await verifyDeployment(config, { generation, isCurrent }, local, read));
      const latest = unwrap(await loadDeployment(this.fetcher));
      if (JSON.stringify(latest) !== JSON.stringify(config)) throw new WalletFailure(stale);
      if (chainId(await read("eth_chainId", [])) !== BigInt(LOCAL_CHAIN_ID) ||
          accounts(await read("eth_accounts", []))[0] !== account || !isCurrent())
        throw new WalletFailure(stale);
      const context = Object.freeze({ account, chainId: LOCAL_CHAIN_ID, deploymentId: verified.deploymentId, generation });
      this.#publish({ status: "verifiedReadOnly", context, block: Object.freeze(verified.block), providerId: selected.id,
        manifestKey: JSON.stringify(config) });
      return isCurrent() ? ok(context) : fail(stale);
    } catch (cause) {
      if (!isCurrent()) return fail(stale);
      const error = failure ?? providerError(cause);
      if (error.code === "DISCONNECTED") this.#clear(error);
      else this.#publish({ status: "unverified", error });
      return fail(error);
    }
  }
}
