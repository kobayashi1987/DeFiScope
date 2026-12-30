type Hex = `0x${string}`;
type Creation = { block: string; blockHash: Hex; txHash: Hex };

export type DeploymentManifest = {
  schemaVersion: 1;
  deploymentId: string;
  fixture: "empty" | "seeded";
  chainId: 31337;
  rpcUrl: "http://127.0.0.1:8545";
  genesisBlockHash: Hex;
  deploymentBlock: string;
  deploymentBlockHash: Hex;
  deploymentTxHash: Hex;
  tokenAAddress: Hex;
  tokenBAddress: Hex;
  poolAddress: Hex;
  codeHashes: { tokenA: Hex; tokenB: Hex; pool: Hex };
  tokenDeployments: { tokenA: Creation; tokenB: Creation };
  abiVersion: string;
};

export class ManifestError extends Error {
  constructor(field: string) {
    super("Invalid deployment manifest field " + field);
    this.name = "ManifestError";
  }
}

function exact(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype ||
      Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) {
    throw new ManifestError(keys.join(", "));
  }
}

function hex(value: unknown, size = 32): Hex {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]+$/.test(value) ||
      value.length !== 2 + size * 2 || BigInt(value) === 0n) throw new ManifestError("hex");
  return value.toLowerCase() as Hex;
}

function block(value: unknown): string {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]*)$/.test(value) ||
      value.length > 78 || BigInt(value) >= 2n ** 256n) throw new ManifestError("block");
  return value;
}

function creation(value: unknown): Creation {
  exact(value, ["block", "blockHash", "txHash"]);
  return { block: block(value.block), blockHash: hex(value.blockHash), txHash: hex(value.txHash) };
}

export function parseDeploymentManifest(input: unknown, expectedVersion: string): DeploymentManifest {
  exact(input, [
    "schemaVersion", "deploymentId", "fixture", "chainId", "rpcUrl", "genesisBlockHash",
    "deploymentBlock", "deploymentBlockHash", "deploymentTxHash", "tokenAAddress",
    "tokenBAddress", "poolAddress", "codeHashes", "tokenDeployments", "abiVersion",
  ]);
  if (input.schemaVersion !== 1) throw new ManifestError("schemaVersion");
  if (input.chainId !== 31337) throw new ManifestError("chainId");
  if (input.rpcUrl !== "http://127.0.0.1:8545") throw new ManifestError("rpcUrl");
  if (input.fixture !== "seeded" && input.fixture !== "empty") throw new ManifestError("fixture");
  if (typeof input.deploymentId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.deploymentId))
    throw new ManifestError("deploymentId");
  if (input.abiVersion !== expectedVersion || !/^sha256:[0-9a-f]{64}$/.test(expectedVersion))
    throw new ManifestError("abiVersion");

  const tokenAAddress = hex(input.tokenAAddress, 20);
  const tokenBAddress = hex(input.tokenBAddress, 20);
  const poolAddress = hex(input.poolAddress, 20);
  if (new Set([tokenAAddress, tokenBAddress, poolAddress]).size !== 3) throw new ManifestError("addresses");

  const { codeHashes, tokenDeployments } = input;
  exact(codeHashes, ["tokenA", "tokenB", "pool"]);
  exact(tokenDeployments, ["tokenA", "tokenB"]);
  const tokenA = creation(tokenDeployments.tokenA);
  const tokenB = creation(tokenDeployments.tokenB);
  const deploymentBlock = block(input.deploymentBlock);
  const deploymentTxHash = hex(input.deploymentTxHash);
  if (!(0n < BigInt(tokenA.block) && BigInt(tokenA.block) < BigInt(tokenB.block) &&
        BigInt(tokenB.block) < BigInt(deploymentBlock)) ||
      new Set([tokenA.txHash, tokenB.txHash, deploymentTxHash]).size !== 3)
    throw new ManifestError("creation order");

  return {
    schemaVersion: 1, deploymentId: input.deploymentId, fixture: input.fixture,
    chainId: input.chainId, rpcUrl: input.rpcUrl, abiVersion: expectedVersion,
    genesisBlockHash: hex(input.genesisBlockHash), deploymentBlock,
    deploymentBlockHash: hex(input.deploymentBlockHash), deploymentTxHash,
    tokenAAddress, tokenBAddress, poolAddress,
    codeHashes: { tokenA: hex(codeHashes.tokenA), tokenB: hex(codeHashes.tokenB), pool: hex(codeHashes.pool) },
    tokenDeployments: { tokenA, tokenB },
  };
}
