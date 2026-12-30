import { Actions, Amount, PositionNotice } from "../../components/Placeholders";

export function Liquidity() {
  return (
    <>
      <PositionNotice />
      <div className="panels equal">
        <form className="card" aria-label="Add liquidity">
          <h2>Add liquidity</h2>
          <Amount label="Deposit amount" token="A" />
          <Amount label="Required deposit" token="B" />
          <p>Canonical deposit and LP share preview unavailable.</p>
          <Actions labels={["Add liquidity"]} />
        </form>
        <form className="card" aria-label="Remove liquidity">
          <h2>Remove liquidity</h2>
          <Amount label="Shares to burn" token="LP" />
          <p>Token A and Token B withdrawal preview unavailable.</p>
          <Actions labels={["Remove liquidity"]} />
        </form>
      </div>
    </>
  );
}
