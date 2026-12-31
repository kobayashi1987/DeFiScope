# Requirements and architecture traceability

The [SC6105 project discussion](https://chatgpt.com/c/6afc4919-9b30-83ec-a909-d418c0e8fc04) and [Branch01 Stage 4.1 instructions](https://chatgpt.com/c/6b3116a5-cf34-83ee-a809-7a8ccf2c959a) were accessible. Branch01 sections 4 and 7 supply the provisional allocations below. **All mappings are PENDING verification against the original documents.** Component results below do not establish end-to-end application acceptance.

## Reference register

| Reference | Filename from the project discussion | Access status |
| --- | --- | --- |
| Submission 2 SRS | `DeFiScope_Software_Requirements_Specification.docx` and `DeFiScope_SRS_Black_and_White.docx` | Both unavailable. Approved version pending confirmation |
| Stage 1 Requirements Baseline | `DeFiScope_Submission_3_Stage_1_Baseline.docx` | Unavailable |
| Stage 2 System Architecture | `DeFiScope_Submission_3_Stage_2_System_Architecture.docx` | Unavailable |
| Stage 3 Detailed Design | `DeFiScope_Submission_3_Stage_3_Detailed_Design.docx` | Unavailable |
| Stage 4 Implementation Playbook | `DeFiScope_Stage_4_Implementation_Playbook.md` | Unavailable. Section 4 and Step 4.1 cross-check pending |
| Stage 4.3 Codex Playbook | `DeFiScope_Stage_4_3_Codex_Playbook.md` | Standalone file unavailable. Branch01 test matrix accessible. Original verification PENDING |
| Stage 4.4A Codex Playbook | `DeFiScope_Stage_4_4A_Codex_Playbook.md` | Supplied directly for P44A-5. AP and V identifiers checked against this copy. Earlier document mappings PENDING. |
| Stage 4.4B Codex Playbook | `DeFiScope_Stage_4_4B_Codex_Playbook.md` | Supplied for Stage 4.4B. LB and LV identifiers verified against this copy. Original mappings PENDING. |
| Stage 4.5 Codex Playbook | `DeFiScope_Stage_4_5_Codex_Playbook.md` | Supplied for Stage 4.5. D45 and G45 checked against this copy. Original mappings PENDING. |
| Stage 4.7A Codex Playbook | `DeFiScope_Stage_4_7A_Codex_Playbook.md` | CGA, K and G47A identifiers checked against the supplied copy. Original mappings PENDING. |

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

Paths describe the planned layout. C10–C12 have local implementation evidence below. Functional acceptance tests remain NOT RUN.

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
| C11 | DemoToken | [DemoToken.sol](../contracts/src/DemoToken.sol) · [G43 verification](G43.md) |
| C12 | Deployment and Configuration | `frontend/scripts/`, `frontend/src/config/`, `frontend/src/generated/` · [G45](G45.md) |

## C11 component verification

The [Branch01 Stage 4.3 matrix](https://chatgpt.com/c/6b3116a5-cf34-83ee-a809-7a8ccf2c959a) defines these group IDs. Results refer to the local [Foundry suite](../contracts/test/DemoToken.t.sol) on 2026-12-28. Cross-checks against the original Stage 2 C11 description, Stage 3 CD01 diagram, playbooks and SRS remain **PENDING**.

| ID | Behavior checked | Foundry test functions | Result |
| --- | --- | --- | --- |
| DT01 | Metadata, recipient allocation, one raw unit and zero supply | `test_DT01_MetadataAndInitialAllocation`, `test_DT01_RawUnitsAndZeroSupply` | PASS |
| DT02 | Independent DEMO-A and DEMO-B balances, allowances and supplies | `test_DT02_IndependentInstances` | PASS |
| DT03 | Constructor Transfer log, emitter, indexed addresses and amount | `test_DT03_ConstructorMintEvent` | PASS |
| DT04 | Partial transfer and full balance depletion | `test_DT04_TransferAndDrainRemainingBalance` | PASS |
| DT05 | Zero transfer from an empty account and self-transfer | `test_DT05_SelfTransfer`, `test_DT05_ZeroTransferFromEmptyAccount` | PASS |
| DT06 | Insufficient balance error and preserved state | `test_DT06_InsufficientBalance` | PASS |
| DT07 | Approval, replacement and revocation with events | `test_DT07_ApproveReplaceRevoke` | PASS |
| DT08 | Delegated spending and exact allowance exhaustion | `test_DT08_FiniteAllowanceAndExactExhaustion` | PASS |
| DT09 | Unauthorized and excessive delegated spending | `test_DT09_UnauthorizedAndExcessiveSpending` | PASS |
| DT10 | Rollback of finite allowance after balance failure | `test_DT10_BalanceFailureRollsBackAllowance` | PASS |
| DT11 | Maximum allowance preserved after spending | `test_DT11_InfiniteAllowance` | PASS |
| DT12 | Zero constructor recipient, transfer receiver and spender | `test_DT12_ZeroRecipient`, `test_DT12_ZeroSpender` | PASS |
| DT13 | Rejected mint, burn and burnFrom calls | `test_DT13_NoExternalSupplyControls` | PASS |
| DT14 | Bounded direct transfer conservation, 256 runs | `testFuzz_DT14_TransferConservation` | PASS |
| DT15 | Bounded finite delegated spending and conservation, 256 runs | `testFuzz_DT15_DelegatedTransferConservation` | PASS |

## C10 component verification

Historical G44A evidence at 1c5d7e8. For current liquidity behavior see [G44B](#g44b-liquidity-verification).

The supplied Stage 4.4A playbook defines AP01–AP16. These differ from the local AM01–AM16 grouping. The [G44A report](G44A.md#reference-vectors) gives V01–V23 inputs and results. All AM and G44 tests are permanent in [AMMPoolPreview](../contracts/test/AMMPoolPreview.t.sol) and [AMMMath](../contracts/test/AMMMath.t.sol).

| ID | Test or inspection | Result |
| --- | --- | --- |
| AP01 | test_AM01_PairAndMetadata, test_AM03_EmptyPool, immutable declarations and getter ABI | PASS |
| AP02 | test_AM02_InvalidPairs and real DemoToken setup. Optional metadata probes outside approved constructor | PASS |
| AP03 | test_AM03_EmptyPool, test_AM07_InvalidSwaps, test_AM08_InitialLiquidity, test_AM14_InputLimits, V09–11 | PASS |
| AP04 | test_AM13_InconsistentState, test_AM14_InvalidStoredQuantities | PASS |
| AP05 | test_AM05_Forward, test_AM05_SwapRounding, test_AM06_Reverse, test_AM07_InvalidSwaps, V01–08 | PASS |
| AP06 | test_AM08_InitialLiquidity, test_AM10_InvalidDeposits, test_AM14_LargeProducts, V09–11 | PASS |
| AP07 | test_AM09_CanonicalDeposit, test_AM09_FundedLiquidity, test_AM10_InvalidDeposits, test_AM14_ProjectedLimits, test_G44_CapRouting and V12–18 cover canonical deposits and all three caps | PASS |
| AP08 | test_AM11_RedemptionWithoutOwnership, test_AM12_InvalidRedemptions, V19–23 | PASS |
| AP09 | testFuzz_AM15_PriceAndInvariant and testFuzz_G44_AP09, oriented quote and dust/cap handling | PASS |
| AP10 | testFuzz_AM16_InitialShares, testFuzz_AM16_DepositRounding and testFuzz_G44_AP10, valid mint and rejection properties. Required-B routing tracked under AP07 | PASS |
| AP11 | testFuzz_AM16_Redemption and testFuzz_G44_AP11, remaining reserves, full exit and dust | PASS |
| AP12 | test_G44_V09_AP12 before initialization and test_AM13_DonationsExcluded after synthetic funding | PASS |
| AP13 | test_AM13_Shortfalls, getter assertions in setAccounting and rejection of all three previews on either deficit | PASS |
| AP14 | test_AM04_WritesDisabled and test_G44_AP14, LP and unrelated caller, no logs, unchanged accounting, token balances and allowances | PASS |
| AP15 | test_G44_AP15_EventSignatures, [compiled event check](../contracts/test/check_amm_events.py), ABI, methods and storageLayout inspection against §2.2 | PASS |
| AP16 | DemoTokenTest DT01–15 and ToolchainSmokeTest. Temporary stubs listed in G44A | PASS |

### Pending original mappings

These associations follow §8 of the supplied playbook only. Every original mapping remains **PENDING**. Application and E2E-01–08 tests remain **NOT RUN**.

| Provisional references | Local component evidence | Outstanding |
| --- | --- | --- |
| C10, CD01 | AP01–04, AP14–15 | LP issuance and burning |
| FR-02.2, S02, BR-02, SD11 | AP05, AP09, V01–08 | Actual swaps and C03/C05 comparison |
| FR-03, S05–07 | Quote and limit checks only | minOut, deadlines, stale UI |
| FR-04.1/04.2/04.4, L01/L02/L04, BR-03/04, SD12/13 | AP06–08, AP10–11, V09–23 | Ownership, deposits, withdrawals, minima and settlement |
| FR-05.1, A01 | Accounted getter | Same-block analytics and unavailable-state handling |
| SEC-01/03, QUAL-01/02, ADR-04/05 | AP04, AP09–14 | Transfer deltas, non-reentrant writes, Stage 5 stateful, performance, security and coverage checks |
| FR-06.1, A03 | Fixed fee in AP05 and AP09 | Independent TypeScript fee/impact model and UI |

## G44B liquidity verification

The [Stage 4.4B evidence](G44B.md#execution-vectors) follows the supplied playbook §§5–6. Names below resolve in [AMMPoolLiquidity.t.sol](../contracts/test/AMMPoolLiquidity.t.sol). Normal funded cases use actual deposits. LB13–16 include isolated faults. LB20 also includes the G43, G44A and toolchain suites and the [event checker](../contracts/test/check_amm_events.py).

The G44A test test_AM04_WritesDisabled became test_AM04_SwapDisabled. It and test_G44_AP14 retain swap rejection and drop the obsolete add/remove rejection assertions. LB01–12 exercise successful writes and their rejection conditions. The G44A historical figures describe the earlier commit.

| Group | Evidence | Test functions | Result |
| --- | --- | --- | --- |
| LB01 | Initial mint and event LV01 | `test_LB01_LB02_TwoProviders` | PASS |
| LB02 | Second provider LV02 | `test_LB01_LB02_TwoProviders` | PASS |
| LB03 | Canonical rounding LV04–07 | `test_LB03_RoundedDeposit`, `test_LB03_LB08_RoundingRemainsForFinalHolder` | PASS |
| LB04 | Invalid inputs and stale ratio LV08 | `test_LB04_InvalidAmounts`, `test_LB04_StaleRatio` | PASS |
| LB05 | A/B bounds LV10–12 | `test_LB05_ExactCap`, `test_LB05_RequiredBCapacity`, `test_LB05_ReserveAOnlyAboveCap` | PASS |
| LB06 | Deposit minima, expiry and stale share quote LV17 | `test_LB06_MinimumAndDeadline`, `test_LB06_StaleSharesAtSameRatio` | PASS |
| LB07 | Balance and approval failures LV18 | `test_LB07_SecondLegAllowanceRollback`, `test_LB07_SecondLegBalanceRollback`, `test_LB07_FirstLegAllowanceAndBalance` | PASS |
| LB08 | Partial burn, payouts and events LV03, LV06–07 | `test_LB08_SecondProviderExit`, `test_LB03_LB08_RoundingRemainsForFinalHolder` | PASS |
| LB09 | Ownership, transfer and dust LV09, LV16 | `test_LB09_AllowanceDoesNotGrantRedemptionButTransferDoes`, `test_LB09_EmptyZeroExcessAndDust` | PASS |
| LB10 | Payout minima and expiry LV17 | `test_LB10_MinimaAndDeadline` | PASS |
| LB11 | Full exit and reinitialization LV11 | `test_LB11_CapFullExitAndReinitialize` | PASS |
| LB12 | Donation isolation LV13–15 | `test_LB12_DonationBeforeInit`, `test_LB12_PhysicalSurplusAboveCap`, `test_LB12_DonationSurvivesFullExitAndReinitialization`, `test_LB12_FundedDonationAndPartialExit` | PASS |
| LB13 | Both deficit directions | `test_LB13_DeficitOnEitherSide` | PASS |
| LB14 | First and second payout failures LV19 | `test_LB14_FirstPayoutFailure`, `test_LB14_LV19_SecondPayoutRollsBackBurnAndFirstPayout` | PASS |
| LB15 | False return, no movement and cross-asset interference | `test_LB15_FalseReturnOnPayout`, `test_LB15_SuccessWithoutMovement`, `test_LB15_SecondLegDisturbsFirstAsset` | PASS |
| LB16 | Both nested calls during both outer operations | `test_LB16_CrossFunctionCallbacks` | PASS |
| LB17 | Reachable liquidity states, rounding, caps, surplus and S² ≤ xy | `testFuzz_LB17_InitialMintAndFullExit`, `testFuzz_LB17_FundedRoundTrip`, `testFuzz_LB17_PartialExitOrDust`, `testFuzz_LB17_InvalidRatioAndDust` | PASS |
| LB18 | Funded quotes and observer previews | `test_LB18_FundedObserver` | PASS |
| LB19 | Funded swap rejection and unchanged state | `test_LB19_FundedSwapDisabled` | PASS |
| LB20 | LP transferFrom, prior suites and ABI review | `test_LB20_DelegatedLPTransferPreservesBacking` | PASS |

### Provisional component associations

All original references below remain **PENDING**. The supplied playbook suggests these associations. Parent FR, E2E and NFR acceptance remains unverified.

| Provisional design or requirement | Local evidence | Remaining work |
| --- | --- | --- |
| C10, C11, CD01, SD12/13, BR-03/04 | LB01–20, LV01–19 | Original document verification and full integration |
| FR-04.1 / L01 | LB01, LB04–05 | Initial deposit UI and E2E-05 |
| FR-04.2 / L02 | LB02–05 | Ratio disclosure and stale preview UI |
| FR-04.3 / L03 | LB06–07 | Approval coordination and wallet |
| FR-04.4 / L04 | LB08, LB11, LB18 | Position and withdrawal UI |
| FR-04.5 / L05 | LB08–11, LB14–16 | Review flow and E2E-06 |
| FR-04.6 / L06 | State and event checks, LV18–19 | Refresh, receipts and history |
| SEC-01/03, QUAL-01/02, ADR-04/05 | LB07, LB09, LB12–17 | Swap guard and Stage 5 security, stateful invariants, performance and coverage |
| FR-05.1–05.3, FR-07 | Accounted reserves and liquidity logs | Metrics and event history UI |
| FR-02.2 | LB18, LB19 | Swap execution and frontend comparison |

## G44C swap verification

[Report and SV01–21 observations](G44C.md) · [Commands](runbook.md#g44c-swap-verification). SC and SV identify local checks. All original document mappings remain **PENDING**, including Stage 2 §8.

Names refer to [swap tests](../contracts/test/AMMPoolSwap.t.sol) except AM in [previews](../contracts/test/AMMPoolPreview.t.sol) and LB or SC22 in [liquidity](../contracts/test/AMMPoolLiquidity.t.sol). SV tags in names identify the corresponding vectors. SC21 uses CLI evidence. Earlier matrices are historical. AM04 now checks quote immutability, AP14 rejects dust, LB19 executes a funded swap and LB16 includes nested swaps.

| Group | Component evidence | Executed checks | Local result |
| --- | --- | --- | --- |
| SC01 | Pair, fee, cap and LP metadata | `test_AM01_PairAndMetadata`<br>`test_AM02_InvalidPairs`<br>`test_AM04_QuoteLeavesAccountingUnchanged` | PASS |
| SC02 | Funded A to B | `test_SC02_SV02_Forward` | PASS |
| SC03 | Funded B to A | `test_SC03_SV03_Reverse` | PASS |
| SC04 | Precision and dust | `test_SC04_SV01_DecimalPrecision`<br>`test_SC04_SV04_DustRejected`<br>`test_SC04_SV05_OneUnitOutput`<br>`test_SC04_SV06_NoPrematureFeeRounding` | PASS |
| SC05 | Unsupported assets | `test_SC05_SV18_UnsupportedInputs` | PASS |
| SC06 | Empty and donated empty | `test_SC06_SV16_EmptyAndDonatedEmpty` | PASS |
| SC07 | Amount and cap | `test_SC07_SV18_InvalidAmounts`<br>`test_SC07_SV07_SV08_InputCapacity`<br>`test_SC07_SV09_ExtremeRatio` | PASS |
| SC08 | Minimum output | `test_SC08_SV10_ExactMinimum`<br>`test_SC08_SV11_SV18_MinimumBounds`<br>`test_SC08_SV17_ReviewedMinimum` | PASS |
| SC09 | Inclusive deadline | `test_SC09_SV19_DeadlineEquality`<br>`test_SC09_SV19_ExpiredByOneSecond` | PASS |
| SC10 | Stale quote | `test_SC10_SV12_InterveningTrade` | PASS |
| SC11 | Caller funding | `test_SC11_AllowanceAndBalanceFailures` | PASS |
| SC12 | Approvals | `test_SC12_FiniteAllowanceOnly`<br>`test_SC12_InfiniteAllowanceAndUnrelatedApprovals` | PASS |
| SC13 | Payout rollback | `test_SC13_SV20_ForwardRollback`<br>`test_SC13_ReverseRollback` | PASS |
| SC14 | False, no-op and short transfers | `test_SC14_FalseInput`<br>`test_SC14_FalseOutput`<br>`test_SC14_NoOpInput`<br>`test_SC14_NoOpOutput`<br>`test_SC14_ShortCreditOnEitherLeg` | PASS |
| SC15 | Deficit rejection | `test_SC15_SV21_DeficitB`<br>`test_SC15_DeficitA` | PASS |
| SC16 | Surplus isolation | `test_SC16_SV14_SV15_DonationAndFullExit`<br>`test_SC16_PreInitAndBetweenTrades` | PASS |
| SC17 | Round trip | `test_SC17_SV13_RoundTripAndExit` | PASS |
| SC18 | Independent pricing and product | `testFuzz_SC18_Forward`<br>`testFuzz_SC18_Reverse`<br>`test_SC18_DustBothDirectionsPreservesSurplus` | PASS |
| SC19 | Invalid bounds and retry | `testFuzz_SC19_ForwardBounds`<br>`testFuzz_SC19_ReverseBounds` | PASS |
| SC20 | Callbacks and drift | `test_SC20_BothSwapLegsRejectAllNestedWrites`<br>`test_SC20_CrossAssetDriftRevertsAndGuardRecovers`<br>`test_LB16_SC20_CrossFunctionCallbacks` | PASS |
| SC21 | Compiled ABI and events | `forge inspect`<br>`check_amm_events.py`<br>`G44A/B/C ABI comparison` | PASS |
| SC22 | Post-trade LP lifecycle | `test_SC22_PostSwapLiquidityLifecycle`<br>`test_LB19_FundedSwapPreservesLP` | PASS |

### Provisional component allocation

| Reference | Local evidence | Pending verification and integration |
| --- | --- | --- |
| BR-01/02, C10, CD01, SD11 | SC02–19, exact amounts, fee and accounting | Original mapping, UI and stateful tests |
| FR-02.1 / S01 | SC05–07, SC11–12, caller and token checks | Decimal parsing and wallet balances |
| FR-02.2 / S02 | SC02–04, SC18, quote parity | Block-specific display |
| FR-02.3 / S03 | SC11–12, allowances | Wallet approval, rejection and context |
| FR-02.4 / S04 | SC02–03, SC13–14, atomic settlement | Signing, receipt and E2E-02 |
| FR-03.1 / S05 | SC08–09, minimum and deadline | User review and confirmation |
| FR-03.2 / S06 | SC04, SC08–10, SC19, stale and expired calls | Adverse price and expiry E2E-03/04 |
| FR-03.3 / S07 | SC10, fresh quote against signed minimum | Invalidate UI on input, account, chain or tolerance change |
| BR-03/04, FR-04, SD12/13 | SC17, SC22 and LB regressions | Position display and E2E-05/06 |
| BR-05/06, FR-05/06/07 | SC02–04, SC16–18, SC21, reserves and logs | Analytics, history, gas and finality |
| SEC-01/03, QUAL-01/02, ADR-04/05 | SC05–20, guards, rounding, rollback and coverage of reserves | Stage 5 coverage, stateful invariants, security review and performance thresholds |

## G45 deployment verification

[Gate report](G45.md) · [Reproduction](runbook.md#g45-local-deployment) · [C12 decision](decisions/local-deployment.md)

Live entries refer to the approved P45-5 [runner](../frontend/scripts/verify-local-run.mjs) and [setup assertions](../frontend/scripts/deploy-local.mjs). P45-6 reran offline checks only. Test names below are searchable in [controller](../frontend/scripts/local-controller.test.mjs), [deployment](../frontend/scripts/deployment.test.mjs) and [manifest](../frontend/scripts/manifest.test.mjs) suites. Each PASS is limited to the stated evidence.

| ID | Result and source | Check or test name |
| --- | --- | --- |
| D45-01 | PASS · offline | Pinned tool and G44C Git comparison, forced build, 139 Forge tests |
| D45-02 | PASS · mock | URL variants fail before launch or transport · direct transport refuses redirects without following them |
| D45-03 | PASS · live and mock | Owned listener, identity and accounts in both fixtures. Mock only for occupied port never attaches or signals another process and duplicate listener refusal |
| D45-04 | PASS · live | wrong-chain recorded only eth_chainId on 31338, zero writes |
| D45-05 | PASS · live | D1/D2, demo and verifyCreation check constructor, supply, addresses and code |
| D45-06 | PASS · live | D3, checkPool checks pair, LP metadata, fee, cap and empty state |
| D45-07 | PASS · live | F1–F6, funding receipt checks and snapshot conservation |
| D45-08 | PASS · live | S1–S3, finite approvals, Transfer mint and LiquidityAdded, consumed allowances |
| D45-09 | PASS · live and mock | Block 9, snapshot(false) · empty deployment has nine ordered writes and never approves |
| D45-10 | PASS · live and mock | Block 12, snapshot(true) · default seeded deployment verifies all twelve payloads and both quote directions |
| D45-11 | PASS · offline | full production ABI arrays and generated bytes match two independent renders · fingerprint ignores object key order but preserves ABI array order and event indexing |
| D45-12 | PASS · offline and live | reject invalid chainId before any RPC · exact decimal blocks retain bigint precision · both archived schemas |
| D45-13 | PASS · live | verifyDeployment reread both current manifests before shutdown, including all three creation anchors |
| D45-14 | PASS · live | Old ID and genesis rejected. Prior pool code absent and receipt missing before second deployment |
| D45-15 | PASS · live and mock | Six mutated copies per fixture. Mock read-only identity rejects unavailable, missing code, pair and reorg cases |
| D45-16 | PASS · mock | missing receipt expires without resubmission · approval stops without retry or next send · identity failure after successful setup prevents publication · failed serialization leaves no active or temporary file |
| D45-17 | PASS · inspection | Git ignore checks, generated source comparison, scoped sensitive-data review |
| D45-18 | PASS · live | Two independent fresh starts, common D1–F6 setup, different UUIDs, explicit teardown and fixture-specific results. Same-mode repeat not run |
| D45-19 | PASS · offline | npm typecheck and production build with generated ABI present and no active manifest |
| D45-20 | PASS · documentation | Gate, runbook, C12 decision, implementation log and pending coverage below. G45 approved by the user |

### Provisional Stage 4.5 allocation

All original SRS and Stage 1–3 mappings remain **PENDING**. No browser, wallet, end-to-end or full NFR acceptance follows from these component checks.

| Reference | Component evidence | Remaining verification |
| --- | --- | --- |
| C12, ADR-09, Stage 2 manifest and §8 | D45-02–04, D45-11–16, D45-18 | Original ABI and schema, public and wallet provider identity in G47A |
| BR-01/03, C10/C11, FR-04 | D45-05–09 | LP UI, E2E-05/06 and Stage 5 |
| BR-02, FR-02 | D45-10 and G44C | Signed swap flow and E2E-02/03/04 |
| FR-01.1–01.5, SAFE-01 | D45-02–04, D45-13–16 | Wallet session, wrong-network UI and stale context |
| FR-05.1/05.2, FR-07 | D45-07/08/10/13 | Analytics, receipt history and coherent UI snapshots |
| SEC-02 | D45-02/03/17 | Wallet signing inspection and Stage 5 |
| NFR-05, QUAL-04 | D45-01/11/17–20 | Independent clean checkout at G410 and Stage 5 |
| SEC-01/03, QUAL-01/02 | G44C regression and D45-08/10 | Coverage, stateful invariants and security review |

## G46 frontend verification

All original SRS, baseline, architecture, design and ADR mappings remain **PENDING**. This is supplemental component evidence from the Stage 4.6 playbook. See [G46](G46.md) for the vector outcomes, gate results, warnings and [runbook](runbook.md#g46-offline-frontend) for reproduction.

Paths below are relative to `frontend/tests/`. Domain tests use the named FV or FE46 prefix in `domain/*.test.ts`. PASS applies only to the check shown. Browser evidence was collected at P46-5 and reviewed at P46-6.

| Check | Evidence and scope | Result |
| --- | --- | --- |
| FE46-01 | G42 pins and G45 ABI/schema diff, direct versions and build | PASS with local extras documented |
| FE46-02 | architecture.test.mjs domain import graph and 29-file source review | PASS |
| FE46-03 | validation, canonical decimal storage, bounds, hex and call shape | PASS |
| FE46-04 | lifecycle, receipt matching and uncertain submissions, types/contracts.type-test.ts negative cases | PASS |
| FE46-05 | context and validation, account, generation, block, deficits and scoped event keys | PASS |
| FE46-06 | architecture.test.mjs six interfaces, readonly contracts and MathPort composition | PASS |
| FE46-07 | amounts FV01–03 and FV05, properties uint256 round trips | PASS |
| FE46-08 | amounts FV04–05 and validation storage versus operation limits | PASS |
| FE46-09 | ammMath FV06, FV13, FV28 and valuation FV28 input preservation | PASS |
| FE46-10 | ammMath FV06–08, properties both swap directions, G44C SV13 | PASS |
| FE46-11 | ammMath FV09–13 dust, limits, token and pool rejection | PASS |
| FE46-12 | ammMath FV14 and properties adjacent squares | PASS |
| FE46-13 | ammMath FV14–18, G44B LV01–03 and properties canonical ceilings | PASS |
| FE46-14 | ammMath FV19–20, FV29 and properties redemption floors | PASS |
| FE46-15 | ammMath FV21–23 and properties integer minima | PASS |
| FE46-16 | valuation FV24, display ties, invalid denominators and unavailable quotes | PASS |
| FE46-17 | valuation FV25, FV28–29 ownership, provenance and dust | PASS |
| FE46-18 | valuation FV26–27 hypothetical loss and reciprocal symmetry | PASS |
| FE46-19 | properties seven deterministic groups and valuation magnitude sweep | PASS |
| FE46-20 | types/abi.type-test.ts, runtime export identity, G45 parser and absent-manifest build | PASS |
| FE46-21 | P46-5 Tab, Enter, active links, Back, Forward, reload and mobile width, P46-6 static renders | PASS |
| FE46-22 | P46-5 accessible names and unavailable states, P46-6 disabled markup, import and fetch checks | PASS |
| FE46-23 | Strict checks, Node suites, Vite build and shell evidence | PASS |
| FE46-24 | Implementation log, frontend decisions, runbook, this matrix and gate report | PASS for documentation, G46 approved |

| Provisional references | G46 component evidence | Verification still pending |
| --- | --- | --- |
| C01, DM01–05, QUAL-03 | FE46-20–23 shell and navigation | Full dialogues, accessibility audit and E2E |
| C05, BR-01/02, FR-02.1/02.2, S01/S02 | FE46-07–11/19 exact swap arithmetic | Live snapshot and signed swaps |
| BR-02, FR-03.1/03.2, S05/S06 | FE46-15 tolerance and expiry | Stale review, execution, expiry and receipts |
| BR-03/04, FR-04.1–04.5, L01–L05 | FE46-12–14/19 LP arithmetic | Ownership, allowance, deposit and removal workflows, E2E-05/06 |
| BR-05, FR-05/06, A01–A04 | FE46-16–18 rational analytics and hypothetical loss | Same-block live metrics and scenario UI |
| FR-01/07, BR-06, ADR-07–10 | FE46-03–06 context, lifecycle and ports | Gateway, wallet session, coordinator, tracker and history |
| SAFE-01–03, SEC-02, QUAL-01/04 | FE46-02/03/07–20/22 bounds, no provider and test-only warning | Wallet-only write enforcement, live guards and security review |
| NFR-01–05, QUAL-02/05 | FE46-19/23 focused tests and build | Independent clean checkout, coverage, E2E, performance and security at G410 and Stage 5 |

## G47A read-only verification

**All original mappings remain PENDING.** Identifiers follow the supplied Stage 4.7A playbook and Branch01. [Gate report](G47A.md) · [Runbook](runbook.md#g47a-read-only-verification). CGA24 is the separate [live public comparison](G47A.md#cga24-live-public-verification). Other PASS entries describe offline tests. Live wallet checks remain pending.

| Provisional requirement and component | Checks | Remaining verification |
| --- | --- | --- |
| FR-01.1 / W01, SD01 DM01 C02 | CGA11–15, 23, 24 · discovery, account permission, chain and cleanup | Live wallet compatibility and E2E |
| FR-01.2 / W02, SAFE-01 | CGA02–06, 14, 22 · independent identity and write guard | Live wallet identity and future pre-sign validation |
| FR-01.3 / W03 | CGA07–09, 23, 24 · balances, allowances, LP and display | Connected wallet values and full analytics |
| FR-01.4 / W04 | CGA14–18 · account, deployment and request invalidation | Review and pending transaction invalidation |
| FR-01.5 / W05, QUAL-05 | CGA10–11, 13, 18, 23 · failure messages, stale state and recovery | Transaction recovery |
| FR-02.2, FR-05.1/05.2, C05/C06 | CGA07–09, 24 · tagged snapshots and indicative math | Swap and liquidity workflows |
| FR-07, BR-06, C08/C09 | CGA19–21 · simulation, receipt and log foundations | Tracker and history workflows |
| SEC-02, ADR-08/09 | CGA01–06, 11–18, 22, 25 · channel isolation, generation, blocked writes | G42 compatibility and Stage 5 security review |
| C01/C12, NFR | CGA01–02, 23–25 · shell, manifest and build | Full accessibility, E2E, performance and coverage |

### CGA01–25 execution index

Combined cases support multiple checks. See the exact test names below.

| Check | Evidence | Result |
| --- | --- | --- |
| CGA01 | Pins, lock, preserved sources and compiler export checks | PASS |
| CGA02 | Missing, malformed, rotated or nonlocal config | PASS |
| CGA03 | Chain ID and RPC envelope, early stop | PASS |
| CGA04 | Public creation, code and getter identity | PASS |
| CGA05 | Wrong node despite matching ID | PASS |
| CGA06 | Independent wallet anchor, lag, timeout and replacement | PASS |
| CGA07 | Same-block public reserves and supply | PASS |
| CGA08 | Empty, donation, deficit and caps | PASS |
| CGA09 | LP and both traders, exact balances and spender | PASS |
| CGA10 | Advancing head, reorg and partial failure | PASS |
| CGA11 | Absent and multiple injected providers | PASS |
| CGA12 | Explicit connection and one permission request | PASS |
| CGA13 | Provider errors and malformed responses | PASS |
| CGA14 | Live event handlers exercised by mock providers | PASS |
| CGA15 | Pending disconnect, replacement, cleanup and remount | PASS |
| CGA16 | Account ABA, config change and late result | PASS |
| CGA17 | Reverse completion and delayed block 12 | PASS |
| CGA18 | Exact keys, stale scope, reset and retry | PASS |
| CGA19 | Exact simulation, invalid calls and typed reverts | PASS |
| CGA20 | Canonical receipt, null, revert and RPC failure | PASS |
| CGA21 | Bounded events, empty and malformed logs | PASS |
| CGA22 | Direct blocked write, zero outbound signing or sending | PASS |
| CGA23 | Four routes, provider status, zero vs missing and disabled actions | PASS |
| CGA24 | Fresh G45 public reads, G46 quote, seed event and receipt at block 12 matched Cast | PASS live public and [Chrome preview](G47A.md#cga24-browser-follow-up) · wallet NOT RUN |
| CGA25 | Source graph, restricted endpoints, build, checks and evidence | PASS offline |

<details>
<summary>57 passing adapter tests in execution order</summary>


[acceptance.test.mjs](../frontend/tests/adapters/acceptance.test.mjs)

1. CGA01 installed direct dependencies and lock agree with approved exact pins
2. CGA25 frontend source graph has no cycles, remote endpoints or wallet write methods

[gateway.test.mjs](../frontend/tests/adapters/gateway.test.mjs)

3. CGA07 K01 K05 verified public reads at N, no synthetic account or position
4. CGA08 K04 verified empty balances are zero and price unavailable
5. CGA08 K06 K07 donations excluded and deficits, mixed states and caps rejected
6. CGA09 K02 K03 LP and trader balances, exact owner and allowance spender
7. CGA09 uint256 preserved, no LP overclaim or wrong allowance target
8. CGA10 K11 advancing head retains requested original block, including later reads
9. CGA10 K12 reorg, failed call, malformed data and changed identity discard the batch
10. CGA10 stale account and incorrect block provenance cannot publish
11. CGA19 exact simulation calls for both swaps, liquidity and token approvals never send
12. CGA19 invalid target, selector, spender, token, amounts, value and expiry rejected before simulation
13. CGA19 simulation distinguishes typed reverts from malformed returns and ordinary RPC errors
14. CGA20 K13 canonical receipt, reverted, unresolved and RPC failure stay distinct
15. CGA21 K14 bounded pool-only filters and canonical provenance for all three economic events
16. CGA21 invalid range, wrong emitter, removed, malformed or noncanonical logs never become empty history
17. CGA09 CGA19 missing mandatory references cannot fall back to latest or an ambient account
18. CGA21 inclusive 2,000-block limit applies even when the verified head is far ahead

[identity.test.mjs](../frontend/tests/adapters/identity.test.mjs)

19. CGA02 absent, redirected, malformed and failed responses never create a fallback
20. CGA02 invalid G45 fields stop before any RPC or selected provider access
21. CGA02–04 fixed manifest and Viem POST policy, complete public provenance
22. CGA02 changed run or identity with unchanged ID cannot publish
23. CGA03 wrong or noncanonical chain stops at first request
24. CGA03 read allowlist, no retry, no raw diagnostics or mismatched RPC envelopes
25. CGA04 empty deployment is verified independently of funding and seed state
26. CGA05 A creation evidence is mandatory and canonical
27. CGA05 B creation evidence is mandatory and canonical
28. CGA05 pool creation evidence is mandatory and canonical
29. CGA05 genesis, canonical membership and all runtime code hashes are required
30. CGA05 each token and pool getter must match the approved ABI value
31. CGA06 independent public and selected-provider checks use one exact mined anchor
32. CGA06 wrong wallet network never receives account, code or contract calls
33. CGA06 wallet lag, divergent hash or timestamp, missing receipt and wrong code fail closed
34. CGA06 recheck both channels after reads and reject mid-flight network or anchor changes
35. CGA06 invalidated selection drops late verification before any further read
36. CGA02 losing the manifest at publication never reuses an earlier success
37. CGA06 stalled selected provider has a finite deadline and no retries

[integration.test.mjs](../frontend/tests/adapters/integration.test.mjs)

38. CGA16 pending configuration cannot replace a newer deployment, even with the same run ID
39. CGA16 account A-B-A clears old balances before async work and ignores late A
40. CGA17 reverse completion, latest revision wins in each scope
41. CGA18 exact cache identities, stale data with block, recovery and chain reset
42. CGA23 public zero, missing data, wrong network and independent verified balances
43. CGA18 public RPC loss marks both observations stale, retry restores only this account
44. CGA16/18 a newer wallet anchor marks the public block stale, manifest rotation clears both
45. CGA08 CGA09 K03 K04 both traders retain funding in seeded and empty G45 fixtures
46. CGA17 K10 delayed block 12 cannot overwrite block 13 in the same public epoch

[wallet.test.mjs](../frontend/tests/adapters/wallet.test.mjs)

47. CGA11/22 discovery filters metadata, requires choice and rejects UUID conflicts
48. CGA12/22 one explicit prompt, two independent identity traces, guard never writes
49. CGA13 sanitized permission and read failures, no automatic retry
50. CGA13/22 malformed chain, lag, wrong deployment and final silent changes fail closed
51. CGA14/22 wrong chain stops reads, live events invalidate synchronously and reverify
52. CGA14 invalid events and provider disconnect remove personal context
53. CGA15 disconnect, replacement and cleanup discard pending permission and stale listeners
54. CGA15 event during permission uses fresh account without another prompt
55. CGA16 late verification cannot restore earlier A after A-B-A
56. CGA16 config absent, rotated or explicitly invalidated during verification
57. CGA11/15 synchronous discovery and explicit replacement detach the old provider

</details>
