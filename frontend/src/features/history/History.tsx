import { Icon } from "../../components/Icon";

export function History() {
  return (
    <div className="panels equal">
      <section className="card">
        <h2><Icon name="History" />Event history</h2>
        <p>Pool events have not been loaded. The chain adapter is unavailable.</p>
      </section>
      <section className="card">
        <h2><Icon name="details" />Tracked transactions</h2>
        <p>Transaction tracking is unavailable. No receipts have been requested.</p>
      </section>
    </div>
  );
}
