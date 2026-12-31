import { Icon } from "../../components/Icon";

export function History() {
  return (
    <div className="panels equal">
      <section className="card">
        <h2><Icon name="History" />Event history</h2>
        <p>Event history is unavailable in this stage.</p>
      </section>
      <section className="card">
        <h2><Icon name="details" />Tracked transactions</h2>
        <p>Transaction tracking is unavailable. No receipts have been requested.</p>
      </section>
    </div>
  );
}
