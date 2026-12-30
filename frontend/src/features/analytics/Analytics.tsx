import { Metrics, PositionNotice } from "../../components/Placeholders";

export function Analytics() {
  return (
    <div className="panels equal">
      <section className="card">
        <h2>Pool metrics</h2>
        <p>Live metrics are unavailable until the chain adapter is enabled.</p>
        <Metrics labels={["Token A reserve", "Token B reserve", "Pool price", "LP share supply"]} />
      </section>
      <section className="card">
        <h2>Your position</h2>
        <PositionNotice />
        <Metrics labels={["Pool share", "Token A claim", "Token B claim"]} />
      </section>
      <section className="card col-span-full">
        <h2>Impermanent loss scenario</h2>
        <p>The planned calculator will compare a hypothetical fee-free LP position with holding both tokens.
          Scenario estimates are unavailable in this stage.</p>
      </section>
    </div>
  );
}
