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
