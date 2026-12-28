# DeFiScope

**A Decentralized Token Exchange with Liquidity and Risk Analytics**

SC6105 Software Engineering

DeFiScope is a course project for exploring how token swaps and liquidity changes affect pool prices and risk. The planned exchange lets users connect a wallet, review quotes, set slippage limits and deadlines, manage liquidity, and inspect transaction outcomes and pool history.

**Stage 4.3 · G43 approved.** [DemoToken](contracts/src/DemoToken.sol) is a fixed-supply ERC-20 for local tests. Its constructor accepts raw units and credits the specified recipient once. The [G43 report](docs/G43.md) covers the ABI, tests and review findings. Local deployment is scheduled for Stage 4.5.

G42 remains conditionally approved. Complete the [security checkpoint](docs/G42.md#security-remediation-checkpoint-before-wallet-integration) before wallet integration. All development and demonstrations are restricted to a local blockchain and test tokens only.

Use the [isolated toolchain](docs/toolchain.md) and [runbook](docs/runbook.md) to reproduce the checks. See the [G42 report](docs/G42.md) for build evidence and dependency findings.

## Architecture and proposed stack

The proposed stack uses Solidity and Foundry for the contracts, Anvil for the local chain, and React with TypeScript for the frontend. The AMMPool contract will manage the pool. DemoToken will supply test assets. Frontend workflows will coordinate wallet and chain access through ports and adapters. The domain module will calculate quotes and risk metrics independently of React, wallet providers and RPC calls.

| Location | Responsibility |
| --- | --- |
| `contracts/` | Contract sources, libraries, deployment scripts and contract tests |
| `frontend/` | Application, feature views, components, workflows, domain logic, adapters and frontend tests |
| `scripts/` | Project automation and deployment coordination |
| `tests/` | Integration and system verification |
| `docs/` | Baselines, decisions, traceability, implementation evidence and runbook |
| `.github/workflows/` | Reserved for continuous integration |

## Roadmap

1. Review the Stage 4.3 DemoToken implementation and test evidence.
2. Develop and test the pool, liquidity operations and swaps.
3. Deploy locally and generate contract integration artifacts.
4. Build the frontend mathematics, adapters, workflows and user interfaces.
5. Verify end-to-end scenarios against the SRS.

## Project records

The [traceability matrix](docs/traceability.md) links the Submission 2 SRS, Stage 1 Requirements Baseline, Stage 2 System Architecture and Stage 3 Detailed Design to planned work. It records which original references still need verification. See the [runbook](docs/runbook.md) for workspace checks and the [implementation log](docs/implementation-log.md) for G41 evidence.
