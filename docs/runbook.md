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

## G44B liquidity verification

Run from the repository root in Zsh or Bash with the G42 isolated tools and Python 3. No RPC, wallet or deployment is needed. The G44A section above describes the historical baseline. Use the counts below for Stage 4.4B.

```sh
(
  set -eo pipefail
  cd contracts
  F=../.runtime/foundry/v1.7.1/forge
  "$F" --version
  ../.runtime/solidity/0.8.36/solc --version
  "$F" config --json
  "$F" remappings
  git diff --exit-code 74503fa -- lib foundry.toml remappings.txt ../frontend
  git diff --exit-code 1c5d7e8 -- src/DemoToken.sol src/libraries
  "$F" fmt --check src/AMMPool.sol test/AMMPoolPreview.t.sol test/AMMPoolLiquidity.t.sol test/helpers/CallbackToken.sol
  "$F" build --offline --force
  for field in abi methods storageLayout
  do
    "$F" inspect src/AMMPool.sol:AMMPool "$field" --json --offline
  done
  "$F" inspect src/AMMPool.sol:AMMPool abi --json --offline | python3 -B test/check_amm_events.py
  for suite in AMMPoolLiquidity AMMPoolPreview AMMMath DemoToken ToolchainSmoke
  do
    runs=256
    if [ "$suite" = AMMPoolLiquidity ]; then runs=1024; fi
    "$F" test --offline -vv --fuzz-seed 0x44b --match-path "test/$suite.t.sol" --fuzz-runs "$runs"
  done
  "$F" test --offline -vv --fuzz-seed 0x44b
  "$F" test --offline --match-test 'test_LB14_LV19|test_LB07_SecondLegAllowanceRollback' -vvvv
)
```

Expect 36, 37, 7, 18 and 1 focused passes and 99 full-suite passes. Check each suite has a nonzero count. The two trace tests should show the first A transfer before the B failure. For LV19 the LP burn precedes A and the successful retry follows fault removal. Use the snapshot assertions to verify rollback. An attempted transfer in a reverted trace does not establish settlement.

### Compare the G44A and G44B interfaces

From the root, recompile the baseline pool in memory using the unchanged local imports. Compare complete ABI entries independently of ordering. Only the four errors in the [report](G44B.md) should be added.

```sh
(
  cd contracts || exit 1
  python3 -B - <<'PY'
import json
from pathlib import Path
from subprocess import check_output

src = "src/AMMPool.sol"
baseline = check_output(["git", "show", "1c5d7e8:contracts/" + src], text=True)
request = {
    "language": "Solidity",
    "sources": {src: {"content": baseline}},
    "settings": {
        "remappings": Path("remappings.txt").read_text().splitlines(),
        "evmVersion": "cancun",
        "outputSelection": {"*": {"*": ["abi"]}},
    },
}
output = check_output(["../.runtime/solidity/0.8.36/solc", "--base-path", ".", "--standard-json"],
                      input=json.dumps(request), text=True)
old = json.loads(output)["contracts"][src]["AMMPool"]["abi"]
new = json.loads(check_output(["../.runtime/foundry/v1.7.1/forge", "inspect",
                               src + ":AMMPool", "abi", "--json", "--offline"]))
extra = [entry for entry in new if entry not in old]
assert all(entry in new for entry in old)
assert len(new) == len(old) + 4 and len(extra) == 4
assert all(entry["type"] == "error" for entry in extra)
assert {(e["name"], tuple(i["type"] for i in e["inputs"])) for e in extra} == {
    ("DeadlineExpired", ()), ("SlippageExceeded", ()), ("UnexpectedTransferDelta", ()),
    ("SafeERC20FailedOperation", ("address",)),
}
print("All G44A entries preserved. Four expected errors added.")
PY
)
```

## G44C swap verification

Use this section for the current tree. G44A and G44B counts, stub checks and ABI comparisons above describe their respective commits. From the repository root with the [isolated tools](toolchain.md), run locally in Bash or Zsh. No RPC, signing or broadcast is involved.

```sh
(
set -eo pipefail
git status -sb --untracked-files=all
git diff --stat
git diff --check
git diff --exit-code 74503fa -- contracts/lib contracts/foundry.toml contracts/remappings.txt frontend/package*.json .nvmrc
git diff --exit-code ae5daa1 -- contracts/src/libraries contracts/src/DemoToken.sol
cd contracts
F=../.runtime/foundry/v1.7.1/forge
$F --version
../.runtime/solidity/0.8.36/solc --version
$F fmt --check
$F build --offline --force
$F inspect src/AMMPool.sol:AMMPool abi --offline
$F inspect src/AMMPool.sol:AMMPool abi --offline --json | python3 -B test/check_amm_events.py
$F test --offline --match-path test/AMMPoolSwap.t.sol --fuzz-runs 1024 --fuzz-seed 0x44c -vv
$F test --offline --match-path test/AMMPoolLiquidity.t.sol --fuzz-runs 1024 --fuzz-seed 0x44c -vv
$F test --offline --fuzz-runs 1024 --fuzz-seed 0x44c -vv
$F test --offline --match-test 'test_SC13_' -vvvv
)
```

Expect three matching economic events, 39 swap tests, 37 liquidity tests and 139 total tests. The two SC13 traces should each show an input pull, a 90-unit payout reverting with `PayoutBlocked()` and a successful retry. The test checks snapshot equality before retry. The focused runs repeat cases in the full suite.

### Compare all three pool interfaces

From the repository root, compare complete compiled entries including constructor, mutability, parameter and return types, indexed flags and errors. Use the Forge table above for selectors and event topics.

```sh
(
cd contracts || exit 1
python3 -B - <<'PY'
import json
from pathlib import Path
from subprocess import check_output

src = "src/AMMPool.sol"
def compile_at(rev):
    source = check_output(["git", "show", rev + ":contracts/" + src], text=True)
    settings = {"remappings": Path("remappings.txt").read_text().splitlines(),
                "evmVersion": "cancun", "outputSelection": {"*": {"*": ["abi"]}}}
    req = {"language": "Solidity", "sources": {src: {"content": source}}, "settings": settings}
    result = check_output(["../.runtime/solidity/0.8.36/solc", "--base-path", ".", "--standard-json"],
                          input=json.dumps(req), text=True)
    return json.loads(result)["contracts"][src]["AMMPool"]["abi"]

a, b = map(compile_at, ["1c5d7e8", "ae5daa1"])
c = json.loads(check_output(["../.runtime/foundry/v1.7.1/forge", "inspect",
                             src + ":AMMPool", "abi", "--offline", "--json"]))
assert len(a) == 44 and len(b) == 48 and len(c) == 47
assert all(e in b for e in a + c)
assert [e for e in b if e not in c] == [{"type":"error","name":"NotImplemented","inputs":[]}]
assert {(e["type"], e["name"], tuple(i["type"] for i in e["inputs"])) for e in b if e not in a} == {
    ("error","DeadlineExpired",()), ("error","SlippageExceeded",()),
    ("error","UnexpectedTransferDelta",()), ("error","SafeERC20FailedOperation",("address",))}
print("G44A to G44B added four errors. G44C removed only NotImplemented().")
PY
)
```
