import { useState } from "react";
import { formatAmount } from "../domain/amounts";
import { formatRational, position, price } from "../domain/valuation";
import type { Result } from "../domain/errors";
import type { Observation, ReadStore, View } from "./readStore";

function display(value?: Result<string>) {
  return value?.ok ? value.value : "Unavailable";
}
function amount(value?: bigint) {
  return display(value === undefined ? undefined : formatAmount(value));
}
function Stamp({ observation }: { observation: Observation }) {
  const { data, status, message } = observation;
  const block = data?.block;
  return <p className="stamp" role="status">
    {{ ready: "Verified", unavailable: "Unavailable", loading: "Checking", stale: "Stale" }[status]}
    {block && <> · Block {block.blockNumber.toString()} · <span title={block.blockHash}>
      <span aria-hidden="true">{block.blockHash.slice(0, 10)}…</span>
      <span className="sr-only">{block.blockHash}</span></span></>}
    {message && <> · {message}</>}
  </p>;
}
function walletText({ wallet, choices }: View) {
  switch (wallet.status) {
    case "verifiedReadOnly": return "Verified read-only · Chain " + wallet.context.chainId;
    case "connecting": return "Waiting for wallet permission";
    case "verifying": return "Verifying wallet and local deployment";
    case "disconnected": return choices.length ? "Disconnected" : "No injected wallet detected";
    case "wrongChain": return "Observed chain " + wallet.observedChainId +
      ". Select local chain 31337 manually at 127.0.0.1:8545.";
    case "unverified": return wallet.error.code === "WRONG_DEPLOYMENT"
      ? "Wrong deployment. Check the local node and retry reads." : "Unverified · " + wallet.error.message;
  }
}

export function ReadPanel({ view, store, analytics }: { view: View; store: ReadStore; analytics: boolean }) {
  const { wallet, choices, pool, personal } = view;
  const [selection, select] = useState("");
  const selected = choices.length === 1 ? choices[0]?.id : choices.find(x => x.id === selection)?.id;
  const active = wallet.status !== "disconnected" && wallet.status !== "unverified";
  const verified = wallet.status === "verifiedReadOnly";
  const provider = choices.find(choice => choice.id === (verified ? wallet.providerId : selected));
  const data = pool.data;
  const rate = data && price(data, data.tokenA);
  const owner = personal.data?.position;
  const claims = personal.data && position(personal.data, owner);
  const share = claims?.ok && formatRational(claims.value.fraction, 4, "percent");
  return <div className="panels equal observations">
    <section className="card">
      <div className="read-controls">
        <h2>Public pool</h2>
        <button type="button" onClick={store.refresh} disabled={pool.status === "loading" ||
          pool.refreshing}>Retry reads</button>
      </div>
      <Stamp observation={pool} />
      <dl>
        <div><dt>Token A reserve</dt><dd>{amount(data?.reserveA)}</dd></div>
        <div><dt>Token B reserve</dt><dd>{amount(data?.reserveB)}</dd></div>
        <div><dt>LP share supply</dt><dd>{amount(data?.totalShares)}</dd></div>
        <div><dt>Indicative price · B per A</dt><dd>{display(rate?.ok ? formatRational(rate.value, 8) : undefined)}</dd></div>
      </dl>
    </section>
    <section className="card">
      <div className="read-controls">
        <h2>Wallet</h2>
        {!active && choices.length > 1 && <select aria-label="Wallet provider" value={selected ?? ""}
          onChange={event => select(event.target.value)}>
          <option value="">Choose provider</option>
          {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.name} · {choice.id.slice(0, 8)}</option>)}
        </select>}
        {active || wallet.status === "unverified" ?
          <button type="button" onClick={store.disconnect}>Disconnect locally</button> : null}
        {!active && <button type="button" disabled={!selected || pool.status !== "ready"}
          onClick={() => selected && void store.connect(selected)}>Connect wallet</button>}
      </div>
      <p className="stamp" role="status">{provider && <>{provider.name} · </>}{walletText(view)}</p>
      {verified && <>
        <p className="account">{wallet.context.account}</p>
        <Stamp observation={personal} />
      </>}
      <dl>
        <div><dt>Token A balance</dt><dd>{amount(owner?.balanceA)}</dd></div>
        <div><dt>Token B balance</dt><dd>{amount(owner?.balanceB)}</dd></div>
        <div><dt>LP balance</dt><dd>{amount(owner?.lpBalance)}</dd></div>
        {analytics && <>
          <div><dt>Pool share</dt><dd>{share && share.ok ? share.value + "%" : "Unavailable"}</dd></div>
          <div><dt>Token A claim</dt><dd>{amount(claims?.ok ? claims.value.amountA : undefined)}</dd></div>
          <div><dt>Token B claim</dt><dd>{amount(claims?.ok ? claims.value.amountB : undefined)}</dd></div>
        </>}
      </dl>
    </section>
  </div>;
}
