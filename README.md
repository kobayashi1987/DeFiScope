# DeFiScope

**A Decentralized Token Exchange with Liquidity and Risk Analytics**

SC6105 Software Engineering

DeFiScope is a course project for exploring how token swaps and liquidity changes affect pool prices and risk. The planned exchange lets users connect a wallet, review quotes, set slippage limits and deadlines, manage liquidity, and inspect transaction outcomes and pool history.

**Stage 4.7A · G47A approved.** Offline verification and the live G45 public RPC comparison passed. The disposable node has stopped. The [browser check](docs/G47A.md#cga24-browser-follow-up) passed with a temporary preview-origin exception. Default G45 runs keep CORS disabled. Live wallet checks remain pending. See the [gate report](docs/G47A.md) and [verification commands](docs/runbook.md#g47a-read-only-verification).

**Stage 4.6 · G46 approved.** The [G46 report](docs/G46.md) covers the offline arithmetic, port contracts and four-screen React shell. [Reproduce the checks](docs/runbook.md#g46-offline-frontend).

**Stage 4.5 · G45 approved.** The local deployment checks verified independent empty and seeded pools. Both nodes have stopped. The [G45 report](docs/G45.md) records the results and [runbook](docs/runbook.md#g45-local-deployment) explains how to reproduce them.

## Open the Web Preview

Use [DeFiScope on port 5173](http://127.0.0.1:5173/). If Vite is stopped, run this from the repository root with the [isolated tools](docs/toolchain.md) and installed dependencies.

```sh
(
  export PATH="$PWD/.runtime/nvm/versions/node/v22.24.0/bin:$PATH"
  cd frontend && npm --offline run dev
)
```

Keep that terminal open while viewing the page. Ctrl+C stops Vite. The preview opens on [Swap](http://127.0.0.1:5173/#/swap). Use the navigation links or Tab and Enter to visit [Liquidity](http://127.0.0.1:5173/#/liquidity), [Analytics](http://127.0.0.1:5173/#/analytics) and [History](http://127.0.0.1:5173/#/history). Back and Forward restore the selected view. The shell opens without a wallet or node. Public values require a verified local Anvil deployment on chain 31337. Use Retry reads to reload the configuration. Unavailable values and stale observations are labeled separately from verified zeros. Trading and liquidity controls are disabled.

G42 remains conditionally approved. The [Option A remediation](docs/G42.md#option-a-applied-to-main) is applied. Live disposable-wallet compatibility remains open. All development and demonstrations are restricted to a local blockchain and test tokens only.

Use the [isolated toolchain](docs/toolchain.md) and [runbook](docs/runbook.md) to reproduce the checks. See the [G42 report](docs/G42.md) for build evidence and dependency findings.

## Architecture and proposed stack

The project uses Solidity and Foundry for the contracts, Anvil for the local chain, and React with TypeScript for the frontend. AMMPool manages swaps and LP shares. Two DemoToken instances supply test assets. Frontend workflows will coordinate wallet and chain access through ports and adapters. The domain module calculates quotes and risk metrics independently of React, wallet providers and RPC calls.

| Location | Responsibility |
| --- | --- |
| `contracts/` | Contract sources, libraries and contract tests |
| `frontend/` | Application, feature views, components, workflows, domain logic, adapters and frontend tests |
| `frontend/scripts/` | Local Anvil controller, deployment, ABI export and verification |
| `tests/` | Integration and system verification |
| `docs/` | Baselines, decisions, traceability, implementation evidence and runbook |
| `.github/workflows/` | Reserved for continuous integration |

## Roadmap

1. Completed local deployment verification and recorded the [C12 decision](docs/decisions/local-deployment.md).
2. Complete the outstanding G42 live wallet compatibility checks.
3. Verify end-to-end scenarios against the SRS.

## Project records

The [traceability matrix](docs/traceability.md) links the Submission 2 SRS, Stage 1 Requirements Baseline, Stage 2 System Architecture and Stage 3 Detailed Design to planned work. It records which original references still need verification. See the [runbook](docs/runbook.md) for workspace checks and the [implementation log](docs/implementation-log.md) for checkpoint history.
