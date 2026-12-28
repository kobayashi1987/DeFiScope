# Requirements and architecture traceability

The [SC6105 project discussion](https://chatgpt.com/c/6afc4919-9b30-83ec-a909-d418c0e8fc04) and [Branch01 Stage 4.1 instructions](https://chatgpt.com/c/6b3116a5-cf34-83ee-a809-7a8ccf2c959a) were accessible. Branch01 sections 4 and 7 supply the provisional allocations below. **All mappings are PENDING verification against the original documents.** All application requirements are unimplemented.

## Reference register

| Reference | Filename from the project discussion | Access at G41 |
| --- | --- | --- |
| Submission 2 SRS | `DeFiScope_Software_Requirements_Specification.docx` and `DeFiScope_SRS_Black_and_White.docx` | Both unavailable. Approved version pending confirmation |
| Stage 1 Requirements Baseline | `DeFiScope_Submission_3_Stage_1_Baseline.docx` | Unavailable |
| Stage 2 System Architecture | `DeFiScope_Submission_3_Stage_2_System_Architecture.docx` | Unavailable |
| Stage 3 Detailed Design | `DeFiScope_Submission_3_Stage_3_Detailed_Design.docx` | Unavailable |
| Stage 4 Implementation Playbook | `DeFiScope_Stage_4_Implementation_Playbook.md` | Unavailable. Section 4 and Step 4.1 cross-check pending |

The original file links point to a separate sandbox. The baseline directory is reserved for approved references. The project discussion reports eight SRS Appendix B scenarios. Their identifiers and requirement associations remain pending until the approved SRS is available.

## Functional requirements

| Requirement | Implementation steps | Stage 1 verification IDs | SRS scenarios | Application tests |
| --- | --- | --- | --- | --- |
| FR-01 — Wallet | 4.7A | W01–W05 | PENDING | NOT RUN |
| FR-02 — Swaps | 4.4A, 4.4C, 4.6, 4.7B, 4.8A | S01–S04 | PENDING | NOT RUN |
| FR-03 — Slippage and deadlines | 4.4C, 4.7B, 4.8A | S05–S07 | PENDING | NOT RUN |
| FR-04 — Liquidity | 4.4A, 4.4B, 4.8B, 4.8C | L01–L06 | PENDING | NOT RUN |
| FR-05 — Metrics and history | 4.7A, 4.9 | A01–A02, H01–H02 | PENDING | NOT RUN |
| FR-06 — Mathematical analytics | 4.6, 4.8A, 4.9 | A03–A04 | PENDING | NOT RUN |
| FR-07 — Transaction feedback | 4.7B, 4.8A–C, 4.9 | T01–T02 | PENDING | NOT RUN |

## Architectural components

Paths describe planned destinations. Source files are scheduled for later stages.

| ID | Component | Planned location |
| --- | --- | --- |
| C01 | Presentation | `frontend/src/app/`, `frontend/src/features/` |
| C02 | WalletSession and Guard | `frontend/src/adapters/wallet/` |
| C03 | SwapWorkflow | `frontend/src/workflows/` |
| C04 | LiquidityWorkflow | `frontend/src/workflows/` |
| C05 | AMM and Risk Mathematics | `frontend/src/domain/` |
| C06 | ChainGateway | `frontend/src/adapters/chain/` |
| C07 | WriteCoordinator | `frontend/src/workflows/` |
| C08 | TransactionTracker | `frontend/src/workflows/` |
| C09 | EventRepository | `frontend/src/adapters/history/` |
| C10 | AMMPool | `contracts/src/AMMPool.sol` |
| C11 | DemoToken | `contracts/src/DemoToken.sol` |
| C12 | Deployment and Configuration | `contracts/script/`, `scripts/`, `frontend/src/generated/` |
