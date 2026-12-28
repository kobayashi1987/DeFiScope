import { localChain } from "../config/localChain";

export function App() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col justify-center px-6 py-12 sm:px-12">
      <div className="flex items-center gap-3 text-xl font-semibold tracking-tight">
        <span className="scope" aria-hidden="true" />
        DeFiScope
      </div>
      <h1 className="mt-16 text-4xl font-medium tracking-tight sm:text-6xl">
        Local development
      </h1>
      <p className="mt-5 max-w-md text-lg text-slate-300">
        Wallet connections, swaps and liquidity management are unavailable in this build.
      </p>
      <section className="mt-12 border-t border-white/20 pt-6" aria-labelledby="network">
        <h2 id="network" className="text-sm font-medium text-teal-300">
          Network configuration
        </h2>
        <dl className="mt-5 grid gap-5 sm:grid-cols-[1fr_1fr_2fr]">
          <div>
            <dt>Local chain</dt>
            <dd>{localChain.name}</dd>
          </div>
          <div>
            <dt>Chain ID</dt>
            <dd>{localChain.id}</dd>
          </div>
          <div>
            <dt>RPC endpoint</dt>
            <dd>{localChain.rpcUrl}</dd>
          </div>
        </dl>
        <p className="mt-8 text-sm text-slate-400">Local network and test tokens only.</p>
      </section>
    </main>
  );
}
