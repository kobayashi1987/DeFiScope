import { AMMPoolAbi, DemoTokenAbi, abiVersion } from "../generated/abi.js";
import { parseDeploymentManifest } from "./deploymentManifest.js";
import type { DeploymentManifest } from "./deploymentManifest.js";
import { invalid, ok } from "../domain/errors.js";
import type { Result } from "../domain/errors.js";
import type { Pair } from "../domain/models.js";
import type { Identity } from "../domain/types.js";
import { address, isDeploymentId } from "../domain/validation.js";
import { LOCAL_CHAIN_ID } from "../domain/constants.js";

// Project only public fields from the G45 parser. A parsed manifest alone
// never establishes a connected session or verifies live contract identity.
export function configuredPool(manifest: DeploymentManifest): Result<Identity & Pair> {
  const { deploymentId, chainId } = manifest;
  if (!isDeploymentId(deploymentId) || chainId !== LOCAL_CHAIN_ID)
    return invalid("deployment", "InvalidContext");
  const pool = address(manifest.poolAddress);
  const a = address(manifest.tokenAAddress);
  const b = address(manifest.tokenBAddress);
  if (!pool.ok || !a.ok || !b.ok || new Set([pool.value, a.value, b.value]).size !== 3)
    return invalid("pair", "InvalidAddress");
  return ok({ deploymentId, chainId, poolAddress: pool.value, tokenA: a.value, tokenB: b.value });
}

// Offline composition only. The caller supplies the public manifest data.
// The G45 parser rejects schema or ABI version mismatches before projection.
export const contractBindings = {
  pool: AMMPoolAbi,
  token: DemoTokenAbi,
  abiVersion,
  parse(input: unknown) {
    return configuredPool(parseDeploymentManifest(input, abiVersion));
  },
} as const;
