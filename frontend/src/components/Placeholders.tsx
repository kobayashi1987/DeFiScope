import { Icon } from "./Icon";

export function Amount({ label, token }: { label: string; token: "A" | "B" | "LP" }) {
  return (
    <label className="amount">
      {label}
      <span className="amount-row">
        <input disabled inputMode="decimal" placeholder="—" />
        <span className="token"><span aria-hidden="true" className={"coin coin-" + token}>{token}</span>
          {token === "LP" ? "LP shares" : "Token " + token}
        </span>
      </span>
    </label>
  );
}

export function Metrics({ labels }: { labels: string[] }) {
  return (
    <dl>
      {labels.map(label => <div key={label}><dt>{label}</dt>
        <dd><span aria-hidden="true">—</span><span className="sr-only">Unavailable</span></dd>
      </div>)}
    </dl>
  );
}

export function Actions({ labels }: { labels: string[] }) {
  return (
    <>
      <div className="actions">
        {labels.map(label => <button key={label} type="button" disabled><Icon name="lock" />{label}</button>)}
      </div>
      <p className="reason">Inputs and actions require wallet and chain integration.</p>
    </>
  );
}

export function PositionNotice() {
  return <p>Connect wallet to view your position. Wallet access is unavailable in this stage.</p>;
}
