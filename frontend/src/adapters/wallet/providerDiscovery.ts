export type ProviderListener = (value: unknown) => void;
export interface InjectedProvider {
  request(args: { method: string; params?: readonly unknown[] }): Promise<unknown>;
  on(event: string, listener: ProviderListener): void;
  removeListener(event: string, listener: ProviderListener): void;
}

export type ProviderChoice = Readonly<{ id: string; name: string }>;

function compatible(value: unknown): value is InjectedProvider {
  return !!value && typeof value === "object" &&
    "request" in value && typeof value.request === "function" &&
    "on" in value && typeof value.on === "function" &&
    "removeListener" in value && typeof value.removeListener === "function";
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// One instance per page, created explicitly by composition. Metadata is a
// display hint only. Neither icon URLs nor HTML are passed to the caller.
export class ProviderDiscovery {
  readonly #entries = new Map<string, { name: string; provider: InjectedProvider }>();
  readonly #seen = new WeakSet<InjectedProvider>();
  readonly #conflicts = new Set<string>();
  readonly #listeners = new Set<() => void>();
  #disposed = false;

  constructor(private readonly host: EventTarget) {
    host.addEventListener("eip6963:announceProvider", this.#announce);
    host.dispatchEvent(new Event("eip6963:requestProvider"));
  }

  #announce = (event: Event) => {
    if (this.#disposed) return;
    try {
      const detail: unknown = "detail" in event ? event.detail : undefined;
      if (!detail || typeof detail !== "object" || !("info" in detail) || !("provider" in detail)) return;
      const { info, provider } = detail;
      if (!compatible(provider) || !info || typeof info !== "object" ||
          !("uuid" in info) || !("name" in info)) return;
      const { uuid: identifier, name } = info;
      if (typeof identifier !== "string" || !uuid.test(identifier) ||
          typeof name !== "string" || !name.trim() || name.length > 80 ||
          /[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name)) return;
      const id = identifier.toLowerCase();
      if (this.#conflicts.has(id)) return;
      const existing = this.#entries.get(id);
      if (existing && existing.provider !== provider) {
        // Never silently transfer an existing selection to another object.
        this.#entries.delete(id);
        this.#conflicts.add(id);
      } else {
        if (this.#seen.has(provider)) return;
        this.#seen.add(provider);
        this.#entries.set(id, { name: name.trim(), provider });
      }
    } catch {
      return; // Untrusted metadata may contain throwing accessors.
    }
    for (const notify of this.#listeners) notify();
  };

  #fallback() {
    if (this.#disposed || this.#entries.size || this.#conflicts.size) return;
    try {
      const value = "ethereum" in this.host ? this.host.ethereum : undefined;
      if (compatible(value)) return value;
    } catch {
      return;
    }
  }

  choices(): readonly ProviderChoice[] {
    if (this.#fallback()) return [{ id: "injected", name: "Injected wallet" }];
    return Array.from(this.#entries, ([id, { name }]) => ({ id, name }));
  }

  // Adapter-internal lookup. WalletSession exposes only choices and IDs.
  resolve(id: string) {
    return id === "injected" ? this.#fallback() : this.#entries.get(id)?.provider;
  }

  subscribe(listener: () => void) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  dispose() {
    this.#disposed = true;
    this.host.removeEventListener("eip6963:announceProvider", this.#announce);
    this.#entries.clear();
    for (const notify of this.#listeners) notify();
    this.#listeners.clear();
  }
}
