import { Icon } from "../../components/Icon";
import { Actions, Amount, Metrics } from "../../components/Placeholders";
import { DEFAULT_DEADLINE_SECONDS, DEFAULT_TOLERANCE_BPS } from "../../domain/constants";

export function Swap() {
  return (
    <div className="panels">
      <form className="card" aria-label="Swap tokens">
        <fieldset disabled>
          <legend className="sr-only">Swap direction</legend>
          <Amount label="You pay" token="A" />
          <span className="direction"><Icon name="down" /></span>
          <Amount label="You receive" token="B" />
          <Actions labels={["Review swap", "Execute"]} />
        </fieldset>
      </form>
      <section className="card summary">
        <h2><Icon name="details" />Quote details</h2>
        <p className="status">A swap quote requires an input amount. Trading is disabled.</p>
        <Metrics labels={["Exchange rate", "Estimated fee", "Price impact", "Minimum received"]} />
        <h2 className="divider"><Icon name="settings" />Swap defaults</h2>
        <dl>
          <div><dt>Slippage tolerance</dt><dd>{DEFAULT_TOLERANCE_BPS.toString()} bps</dd></div>
          <div><dt>Expiry</dt><dd>{(DEFAULT_DEADLINE_SECONDS / 60n).toString()} min</dd></div>
        </dl>
      </section>
    </div>
  );
}
