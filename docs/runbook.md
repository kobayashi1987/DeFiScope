# DeFiScope runbook

Run these checks from the DeFiScope root. The physical path and Git root should agree. Review the configured remotes and check for nested repositories.

```sh
pwd -P
git rev-parse --show-toplevel
find . -mindepth 2 -name .git -print
git remote -v
git status --short --branch --untracked-files=all
git diff --stat
git diff --cached --stat
git ls-files --cached --others --exclude-standard
```

Review untracked files through status and inspect their contents directly. The diff commands cover tracked and staged changes.

## Ignore rules

Each path in the first command should be ignored. The second command should print nothing and exit with status 1 because all listed files should be eligible for tracking.

```sh
git check-ignore -v --no-index .env frontend/node_modules/ contracts/out/ contracts/broadcast/ coverage/ anvil-state.json runtime-manifest.json
git check-ignore --no-index .env.example README.md frontend/package-lock.json frontend/pnpm-lock.yaml frontend/yarn.lock contracts/foundry.lock
```

## Local configuration

The public template uses chain ID `31337` and RPC endpoint `http://127.0.0.1:8545`. Use a local chain and test tokens only. Keep credentials out of the template.

## G43 DemoToken verification

Activate the [isolated toolchain](toolchain.md) and start at the repository root. These checks run in Foundry's local test EVM without a running node. The forced build refreshes generated artifacts and cache.

```sh
cd contracts
forge --version
solc --version
forge fmt --check src/DemoToken.sol test/DemoToken.t.sol test/ToolchainSmoke.t.sol
forge build --offline --force
forge inspect src/DemoToken.sol:DemoToken abi --json --offline
forge inspect src/DemoToken.sol:DemoToken methods --json --offline
forge test --offline --match-path test/DemoToken.t.sol -vv
forge test --offline --match-path test/DemoToken.t.sol --match-test 'testFuzz_' -vv
forge test --offline -vv
forge coverage --offline --report summary
```

Compare the ABI and suite counts with [G43](G43.md). Confirm every [DT group](traceability.md#c11-component-verification) appears, both fuzz properties run and the smoke test passes. Treat a filter matching zero tests as a failed check. Record any failing seed and counterexample before retrying.

## G42 builds

Activate the [isolated shell](toolchain.md) and run the following from the repository root. Use a fresh copy of the frontend for the installation check because `npm ci` replaces its working directory's installed packages.

```sh
cd contracts
forge config
forge remappings
forge build --offline --force
forge test --offline --match-path test/ToolchainSmoke.t.sol -vv
cd ../frontend
npm ci --ignore-scripts --no-audit --no-fund
npm ls --depth=0
npm run typecheck
npm run build
```

With a populated cache, add `--offline` to the install command. Verify that `npm ls --all` exits successfully and `npm ls use-sync-external-store` shows 1.4.0 under Valtio. Run `npm audit` separately and follow the [pre-wallet security checkpoint](G42.md#security-remediation-checkpoint-before-wallet-integration). Use `npm run preview` to serve the built shell at `http://127.0.0.1:5173`. Stop it with Ctrl+C. The shell displays the local chain configuration without connecting to Anvil.

## G44A read-only verification

Start at the repository root. Use the isolated binaries. These commands require no node, deployment or wallet. Run the subshell so the working directory returns to the root.

```sh
(
  set -e
  cd contracts
  F=../.runtime/foundry/v1.7.1/forge
  "$F" --version
  ../.runtime/solidity/0.8.36/solc --version
  "$F" config --json
  "$F" remappings
  git diff --exit-code 74503fa -- lib foundry.toml remappings.txt ../frontend
  "$F" fmt --check src/AMMPool.sol src/libraries/AMMMath.sol test/AMMPoolPreview.t.sol test/AMMMath.t.sol
  "$F" build --offline --force
  for field in abi methods storageLayout
  do
    "$F" inspect src/AMMPool.sol:AMMPool "$field" --json --offline
  done
  "$F" inspect src/AMMPool.sol:AMMPool abi --json --offline | python3 -B test/check_amm_events.py
  for suite in AMMPoolPreview AMMMath DemoToken ToolchainSmoke
  do
    runs=256
    case "$suite" in AMM*) runs=1024 ;; esac
    "$F" test --offline -vv --fuzz-seed 0x44a --match-path "test/$suite.t.sol" --fuzz-runs "$runs"
  done
  "$F" test --offline -vv --fuzz-seed 0x44a
)
```

Expect 37 preview, 7 math, 18 DemoToken and 1 smoke test, with 63 full-suite passes. All 23 vectors are permanent. The seven focused AMM properties run 1,024 cases each. The full suite repeats them at 256 cases each.

The Python 3 standard-library check reads the compiled ABI and verifies the three economic events, including names and indexed fields. Forge checks signature hashes separately. For a quick rerun of the two corrective regressions, run this from the repository root.

```sh
(cd contracts && ../.runtime/foundry/v1.7.1/forge test --offline --match-test 'test_G44_(CapRouting|AP15)' -vv)
```

Both should pass. See the [G44A report](G44A.md) for the error priority and synthetic fixture limits.
