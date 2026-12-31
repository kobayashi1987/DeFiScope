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

With a populated cache, add `--offline` to the install command. Verify that `npm ls --all` exits successfully and `npm ls viem isows ws` shows Viem 2.58.15 and isows 1.0.7 sharing ws 8.23.4. Run `npm audit --prefer-online --json` and `npm audit --omit=dev --prefer-online --json` with registry access and follow the [pre-wallet security checkpoint](G42.md#security-remediation-checkpoint-before-wallet-integration). Use `npm run preview` to serve the built shell at `http://127.0.0.1:5173`. Stop it with Ctrl+C. The shell displays the local chain configuration without connecting to Anvil.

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

## G45 local deployment

Start at the repository root on macOS with the [pinned tools](toolchain.md), Python 3 and the locked frontend dependencies already installed. The controller uses macOS `/bin/ps` and `/usr/sbin/lsof`. Use port 5173 for the [Web Preview](http://127.0.0.1:5173/). Port 8545 is reserved for local RPC. The preview needs no node.

### Offline verification

Run this subshell in Zsh. Expected totals are 139 Forge tests and 107 Node tests. The final build must work without an active deployment. A stale ABI causes the check to stop. After confirming the production build and reviewing interface changes, regenerate with `.runtime/nvm/versions/node/v22.24.0/bin/node frontend/scripts/export-abi.mjs` and repeat the checks. On a clean checkout the generated module should already be present.

```zsh
(
set -eo pipefail
export PATH="$PWD/.runtime/nvm/versions/node/v22.24.0/bin:$PWD/.runtime/foundry/v1.7.1:$PATH"
node -v
npm -v
for tool in forge cast anvil; do "$tool" --version | head -1; done
.runtime/solidity/0.8.36/solc --version
git diff --exit-code 90e13c9 -- contracts
git diff --exit-code 74503fa -- .nvmrc frontend/package.json frontend/package-lock.json contracts/lib contracts/foundry.toml contracts/remappings.txt
(
cd contracts
forge fmt --check
forge build --offline --force
forge inspect src/AMMPool.sol:AMMPool abi --offline --json | python3 -B test/check_amm_events.py
forge test --offline --fuzz-runs 1024 --fuzz-seed 0x44c -vv
)
for f in frontend/scripts/*.mjs; do node --check "$f"; done
node frontend/scripts/export-abi.mjs --check
node --permission --allow-fs-read='*' --allow-fs-write="$(node -p 'require("node:os").tmpdir()')/*" --experimental-test-isolation=none --test --test-reporter=spec frontend/scripts/*.test.mjs
test ! -e frontend/public/generated/deployment.local.json
(
cd frontend
npm --offline run typecheck
npm --offline run build
test ! -e dist/generated/deployment.local.json
)
)
```

### Authorized local sessions

Only use these commands for an authorized disposable local run. Each invocation owns its process. Never run them concurrently. The foreground diagnostic command below starts an empty blockchain without deploying contracts. Wait for the ready message. In a second terminal check `lsof -nP -iTCP:8545 -sTCP:LISTEN` for one IPv4 loopback listener and compare its PID with `.local/session.json`. Stop with Ctrl+C in the original terminal **before** running any fixture. This standalone command was not part of the P45-6 replay.

```sh
.runtime/nvm/versions/node/v22.24.0/bin/node frontend/scripts/local-controller.mjs start
```

For the complete fixture sequence use the commands below. Each command starts a fresh process, performs its checks, stops its child and releases the lock. Stop on any error. The negative fixture allows only the initial chain read. The empty fixture performs nine writes. The seeded command requires the empty evidence **filename** as its final argument. Replace the sample filename with the one just printed on your machine. The sample is the exact P45-5 invocation.

```sh
N=.runtime/nvm/versions/node/v22.24.0/bin/node
RUN=frontend/scripts/verify-local-run.mjs
"$N" "$RUN" wrong-chain
"$N" "$RUN" empty
"$N" "$RUN" seeded empty-9d35e1cc-a27f-45ae-8577-3bd3b14acb91.json
```

Expect 31338 rejection with zero writes, then empty block 9 and seeded block 12. The runner reads back the published file and calls `verifyDeployment` while its node is active. The read checks are built into these commands. No separate verify or stop script is needed. Expect the [recorded balances and previews](G45.md#fixture-results), with new run IDs and potentially different hashes. No swap is submitted.

After each run inspect the printed JSON file under `.local/evidence/`. The pool creation anchor is block 3. Successful receipts have status `0x1`. Verify the absence of `.local/deployment.lock`, `.local/session.json` and `frontend/public/generated/deployment.local.json`. A final listener check should return no row. Inactive JSON under `.local/` is historical only. Never copy it into the public directory or bundle a previous build's runtime configuration.

### Failure handling

If the port is occupied, leave the listener alone. If the lock is stale or ownership is uncertain, stop and investigate before another run. Use Ctrl+C only in the verified operator terminal. Never kill by name, take over a process or reset someone else's chain. On an unknown transaction outcome, preserve available public hashes, record the incomplete phase and do not resubmit. The runner writes its final summary only on success. After confirming teardown, a separately authorized fresh run starts from scratch. Never restore an old manifest. No wallet, private key, external provider or state dump is required.

## G46 offline frontend

Start at the repository root with the [isolated project shell](toolchain.md#use-the-tools) and existing locked dependencies. No wallet, Anvil or deployment is needed. If an active deployment owns a manifest, preserve it and wait for normal teardown before testing the absent-file case.

```sh
(
  set -e
  cd frontend
  node --version
  npm --version
  test ! -e public/generated/deployment.local.json
  npm --offline ls --all --json > /dev/null
  npm --offline ls viem isows ws
  npm --offline run typecheck
  npm --offline run typecheck:domain
  npm --offline run test:domain
  npm --offline run test:architecture
  node scripts/export-abi.mjs --check
  npm --offline run build
  test ! -e dist/generated/deployment.local.json
)
```

Expect Node 22.24.0, npm 10.9.9, Viem 2.58.15 using ws 8.23.4 after [Option A](G42.md#option-a-applied-to-main), 52 domain passes, two architecture passes and the [G46 ABI digest](G46.md#verification-record). The type-only tests must compile and are never executed. The test compiler emits under `frontend/build/domain-test/`. The browser build writes `frontend/dist/`. Inspect extraneous entries separately with `npm --offline ls --depth=0`. No automatic prune or install is part of this check.

For the two earlier regression suites, run these commands from the root in the same shell. These are offline tests only.

```sh
(cd contracts && forge test --offline)
node --permission --allow-fs-read='*' --allow-fs-write="$(node -p 'require("node:os").tmpdir()')/*" --experimental-test-isolation=none --test --test-reporter=spec frontend/scripts/*.test.mjs
```

Expect 139 Solidity and 107 controller, deployment and manifest passes. The following historical React smoke test applies only to the G46 checkout. Use the [G47A suite](#g47a-read-only-verification) for the current AppShell.

```sh
(
  set -e
  cd frontend
  node_modules/.bin/vite build --ssr src/app/App.tsx --outDir build/g46-shell
  node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AppShell } from './build/g46-shell/App.js'
globalThis.fetch = () => { throw Error('Unexpected fetch') }
for (const [hash, page, count] of [['', 'Swap', 4], ['#/swap', 'Swap', 4],
  ['#/liquidity', 'Liquidity', 5], ['#/analytics', 'Analytics', 0], ['#/history', 'History', 0]]) {
  const html = renderToStaticMarkup(createElement(AppShell, { hash }))
  assert.equal(html.match(/aria-current/g).length, 1)
  assert.equal(html.match(/href="#\//g).length, 4)
  assert.ok(html.includes('href="#/' + page.toLowerCase() + '" aria-current="page"'))
  for (const text of ['Local testing only', 'Wallet integration not enabled', '(unverified)'])
    assert.ok(html.includes(text))
  const controls = html.match(/<(input|button)\b[^>]*>/g) || []
  assert.equal(controls.length, count)
  assert.ok(controls.every(tag => tag.includes('disabled')))
  console.log(hash || 'default', page, 'PASS')
}
JS
)
```

For interactive review, reuse the existing DeFiScope server or run `npm --offline run dev` from `frontend/`. Open [Swap](http://127.0.0.1:5173/). Tab to Liquidity and press Enter. Check heading focus, the active link, named disabled fields and visible reasons. Visit Analytics and History, then use Back, Forward and reload. Verify the warning and unverified network persist at desktop and mobile widths. A missing snapshot must not display an account, quote, balance or receipt. Stop only your own server with Ctrl+C. See [G46](G46.md) for the evidence and limitations.

## G47A read-only verification

Use the [isolated project shell](toolchain.md#use-the-tools) at the repository root with existing locked dependencies. These commands reproduce the offline run. Check that no active session owns a runtime manifest before building. If present, preserve it and defer the absent-manifest check. The earlier G46 static shell example targets its historical interface. The current adapter suite renders AppShell with its read store.

```sh
(
  set -e
  node --version
  npm --version
  forge --version
  solc --version
  git diff --exit-code 2ff8a50 -- contracts frontend/src/config/deploymentManifest.ts frontend/src/generated/abi.ts
  git diff --exit-code 6c00ab0 -- frontend/src/domain frontend/src/ports
  git diff --exit-code 069b15a -- frontend/package-lock.json
  (cd contracts && forge build --offline && forge test --offline)
  node --permission --allow-fs-read='*' --allow-fs-write="$(node -p 'require("node:os").tmpdir()')/*" --experimental-test-isolation=none --test --test-reporter=spec frontend/scripts/*.test.mjs
  cd frontend
  test ! -e public/generated/deployment.local.json
  npm --offline ls --all --json > /dev/null
  npm --offline ls react react-dom viem isows ws typescript vite
  npm --offline run typecheck
  npm --offline run typecheck:domain
  npm --offline run test:domain
  npm --offline run test:architecture
  npm --offline run test:adapters
  node scripts/export-abi.mjs --check
  node scripts/export-creation.mjs --check
  npm --offline run build
  test ! -e dist/generated/deployment.local.json
  cd ..
  git diff --check
  git diff --cached --check
  git status --short --branch --untracked-files=all
)
```

Expected exits are zero. Expect 139 contract, 107 G45, 52 domain, 2 architecture and 57 adapter passes. Review [warnings and fixture comparisons](G47A.md) and [CGA coverage](traceability.md#g47a-read-only-verification). The adapter suite includes the React server render, delayed requests and direct blocked-write spy. No active wallet or RPC is needed.

### CGA24 preflight and evidence

From the root inspect `ls -la frontend/public/generated` and `lsof -nP -iTCP:8545 -sTCP:LISTEN`. A missing manifest or absent authorized G45 process blocks live verification. A listener alone cannot prove identity. Do not reuse retired manifests or start, reset or seed a node as part of this check.

Only after approval for an existing verified G45 session, verify ownership and the runtime manifest under the [G45 procedure](#g45-local-deployment). Record the public deployment ID, mined height, hash and timestamp from the verified gateway. Obtain addresses from the verified manifest. Set BLOCK to the displayed decimal height and POOL, A and B to those addresses. These independent reads passed at the [authorized corrective checkpoint](G47A.md#cga24-live-public-verification). G45 disables CORS. A server-side check does not verify the browser transport. The [separate Chrome verification](G47A.md#cga24-browser-follow-up) used a one-time exception for the exact origin http://127.0.0.1:5173. That authorization has ended. The default G45 command keeps CORS disabled.

The one-off local harness ran from frontend with `../.runtime/nvm/versions/node/v22.24.0/bin/node build/cga24.mjs`. It is an ignored local artifact, not a checkout command. Do not rerun without fresh deployment authorization. To reproduce the sequence on an authorized isolated run, compile with the adapter suite above. Within the existing G45 runLocal callback, use deploymentPlan('seeded') and verifiedSetup once, verify the published manifest against the session, then run the read checks before returning so ownership checks and cleanup stay active. Load the published JSON for the frontend manifest path. Send only allowlisted reads to the fixed RPC. Verify public identity, readSnapshot at the verified block, quoteExactIn for 10U, readPoolLogs from creation through the seed and readReceipt using the prior event actor. Render AppShell with ReadStore and no wallet. Use the seed transaction hash as SEED_TX. Compare with these Cast checks inside the same session.

```sh
(
  set -e
  RPC=http://127.0.0.1:8545
  cast chain-id --rpc-url "$RPC"
  cast block "${BLOCK:?}" --rpc-url "$RPC" --json
  cast call "${POOL:?}" 'getReserves()(uint256,uint256)' --block "$BLOCK" --rpc-url "$RPC"
  cast call "$POOL" 'totalSupply()(uint256)' --block "$BLOCK" --rpc-url "$RPC"
  cast call "${A:?}" 'balanceOf(address)(uint256)' "$POOL" --block "$BLOCK" --rpc-url "$RPC"
  cast call "${B:?}" 'balanceOf(address)(uint256)' "$POOL" --block "$BLOCK" --rpc-url "$RPC"
  cast call "$POOL" 'quoteSwap(address,uint256)(uint256)' "$A" 10000000000000000000 --block "$BLOCK" --rpc-url "$RPC"
  cast receipt "${SEED_TX:?}" --rpc-url "$RPC" --json
  cast block "$BLOCK" --rpc-url "$RPC" --json
)
```

Stop on wrong chain, changed hash or mismatched deployment. Compare raw values, G46 quote and, where present, a prior seed receipt and LiquidityAdded log at canonical blocks. Do not generate new transactions. Record actual values separately from K01–14. With separate approval and an available disposable local provider, the user selects Connect and controls account consent. Verify both channels, compare token and LP balances and pool allowances at the wallet anchor, then disconnect locally and check that public data remains. No signing, credentials or automatic network switching. Preserve unrelated processes.
