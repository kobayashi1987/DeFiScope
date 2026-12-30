# C12 local deployment decision

The P45-1 plan was approved for local testing. The original Stage 2 and ADR-09 mapping remains PENDING. See the [gate evidence](../G45.md).

## Ownership and signing

Use one foreground Node controller under `frontend/scripts/` so the scripts share the pinned Viem dependency. Forge builds production artifacts. Viem encodes calls, decodes receipts and hashes runtime bytes. A direct HTTP request to the fixed IPv4 loopback endpoint sends each authorized transaction once. This avoids a higher-level wallet-method fallback. Only the owned Anvil process signs using discovered disposable accounts. No key import, fork, remote fallback or browser wallet.

The controller checks a lock, child handle, parent and start time, listener, client, genesis, chain and accounts. It rechecks prior receipt anchors before dependent sends. Process exit and normal shutdown retire the public configuration. A missing receipt or ambiguous send halts the sequence. Each mined transaction stands on its own. A failed later approval cannot undo earlier funding.

## Fixtures and identity

Start fresh sessions in sequence. Both deploy two fixed-supply tokens and one pool with integrated LP shares. Supply and role allocations are local fixture choices. Only the seeded run issues two exact approvals and calls addLiquidity. The initial snapshot checks balances, allowances, reserves and LP ownership. Persistent validation permits subsequent trades and liquidity changes.

Keep the generated TypeScript ABI in version control. Hash the compact UTF-8 JSON object containing AMMPool and DemoToken with SHA-256, sorting object keys recursively and preserving array order. Verify each runtime with Ethereum Keccak-256 over actual bytes, including deployed immutables. Use the pool creation block for history. Publish by same-directory rename after successful setup and verification under the lock.

A fresh UUID distinguishes managed runs. Receipt hashes and addresses can repeat. Even all public checks together cannot distinguish identical observable histories or authenticate a dishonest RPC. Future consumers must revalidate the current manifest and wallet context, invalidate caches on change and disable actions on missing or inconsistent data. No stale fallback. Browser integration is outside G45.
