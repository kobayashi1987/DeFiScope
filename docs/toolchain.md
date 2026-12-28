# DeFiScope local toolchain

P42-B verified the macOS ARM64 tools below. The local installation lives under the Git-ignored `.runtime/` directory and must be provisioned separately on a fresh checkout.

## Use the tools

From the repository root, open a temporary project shell in Zsh. Run `exit` to return to the previous environment.

```zsh
DEFISCOPE_TOOLS="$PWD/.runtime"
env NVM_DIR="$DEFISCOPE_TOOLS/nvm" \
  PATH="$DEFISCOPE_TOOLS/nvm/versions/node/v$(cat .nvmrc)/bin:$DEFISCOPE_TOOLS/foundry/v1.7.1:$DEFISCOPE_TOOLS/solidity/0.8.36:$PATH" \
  zsh -f
```

Check the paths with `which node npm forge anvil cast solc`. Each should resolve inside this repository's `.runtime/`. The isolated shell skips personal Zsh startup files. The Node binary includes npm, so no global npm installation is required.

| Check | Verified version |
| --- | --- |
| `node --version` | v22.24.0 |
| `npm --version` | 10.9.9 |
| `forge --version`, `anvil --version`, `cast --version` | 1.7.1, commit `4072e48705af9d93e3c0f6e29e93b5e9a40caed8` |
| `solc --version` | 0.8.36+commit.8a079791 |

## Reproduce the installation on macOS ARM64

Download the listed artifacts and compare each SHA-256 digest using `shasum -a 256` before extraction. Use empty destination directories relative to the repository root.

| Artifact | Installation | SHA-256 |
| --- | --- | --- |
| [Node.js ARM64 archive](https://nodejs.org/dist/v22.24.0/node-v22.24.0-darwin-arm64.tar.gz) | Extract with the leading directory stripped into `.runtime/nvm/versions/node/v22.24.0/` | `3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b` |
| [Foundry ARM64 archive](https://github.com/foundry-rs/foundry/releases/download/v1.7.1/foundry_v1.7.1_darwin_arm64.tar.gz) | Extract into `.runtime/foundry/v1.7.1/` | `eacdc67718fac857cad9e19c7f6729dd80de731d09df81856391d093cfcab547` |
| [Solidity universal binary](https://raw.githubusercontent.com/ethereum/solc-bin/gh-pages/macosx-amd64/solc-macosx-amd64-v0.8.36+commit.8a079791) | Save as `.runtime/solidity/0.8.36/solc` and make executable | `d4abcf0b3e24b7948ddfd64c374d26c3214648717777790ecb936979054a129d` |

## Solidity scaffold (P42-C)

Run these commands from the project shell at the repository root.

```sh
cd contracts
forge config
forge remappings
forge build
forge test --offline --match-path test/ToolchainSmoke.t.sol -vv
```

Foundry uses the isolated compiler directly at `../.runtime/solidity/0.8.36/solc` with Cancun and offline mode enabled. The smoke test uses Forge Standard Library assertions to check an OpenZeppelin string conversion. It needs no RPC endpoint or running node.

The following source snapshots under `contracts/lib/` contain upstream Solidity files and root licenses. The revisions pin their contents without Git submodules.

| Library | Release | Upstream revision | Included paths |
| --- | --- | --- | --- |
| forge-std | v1.16.2 | [bf647bd6046f2f7da30d0c2bf435e5c76a780c1b](https://github.com/foundry-rs/forge-std/tree/bf647bd6046f2f7da30d0c2bf435e5c76a780c1b) | `src/**/*.sol`, `LICENSE-APACHE`, `LICENSE-MIT` |
| openzeppelin-contracts | v5.4.0 | [c64a1edb67b6e3f4a15cca8909c9482ad33a02b0](https://github.com/OpenZeppelin/openzeppelin-contracts/tree/c64a1edb67b6e3f4a15cca8909c9482ad33a02b0) | `contracts/**/*.sol`, `LICENSE` |
