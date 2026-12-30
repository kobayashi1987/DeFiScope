import { useEffect, useRef, useSyncExternalStore } from "react";
import { Icon } from "../components/Icon";
import { localChain } from "../config/localChain";
import { Analytics } from "../features/analytics/Analytics";
import { History } from "../features/history/History";
import { Liquidity } from "../features/liquidity/Liquidity";
import { Swap } from "../features/swap/Swap";

const routes = [
  { name: "Swap", hash: "#/swap", Page: Swap },
  { name: "Liquidity", hash: "#/liquidity", Page: Liquidity },
  { name: "Analytics", hash: "#/analytics", Page: Analytics },
  { name: "History", hash: "#/history", Page: History },
] as const;

function subscribe(change: () => void) {
  window.addEventListener("hashchange", change);
  return () => window.removeEventListener("hashchange", change);
}

const currentHash = () => window.location.hash;

export function App() {
  const hash = useSyncExternalStore(subscribe, currentHash);
  return <AppShell hash={hash} />;
}

export function AppShell({ hash }: { hash: string }) {
  const { name, Page } = routes.find(route => route.hash === hash) ?? routes[0];
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(name);

  useEffect(() => {
    document.title = name + " · DeFiScope";
    if (previous.current !== name) heading.current?.focus();
    previous.current = name;
  }, [name]);

  return (
    <>
      <header>
        <div className="bar">
          <div className="brand"><span className="scope" aria-hidden="true" />DeFiScope</div>
          <nav aria-label="Main">
            {routes.map(route => (
              <a key={route.hash} href={route.hash} aria-current={route.name === name ? "page" : undefined}>
                <Icon name={route.name} />{route.name}
              </a>
            ))}
          </nav>
          <span className="wallet"><Icon name="wallet" />Wallet integration not enabled</span>
        </div>
        <p className="warning"><Icon name="warning" />Local testing only. Do not use real assets.</p>
      </header>
      <main>
        <div className="title-row">
          <h1 ref={heading} tabIndex={-1}>{name}</h1>
          <p className="network"><Icon name="network" />Expected network
            <strong>{localChain.name} · {localChain.id}</strong> (unverified)
          </p>
        </div>
        <Page />
      </main>
    </>
  );
}
