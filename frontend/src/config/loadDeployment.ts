import { ok, type Result } from "../domain/errors.js";
import { abiVersion } from "../generated/abi.js";
import { parseDeploymentManifest, type DeploymentManifest } from "./deploymentManifest.js";
import { localChain } from "./localChain.js";

export const readTimeoutMs = 5_000;

// The G45 parser reconstructs every field in canonical order. Compare the
// complete parsed records on reload, including the run ID and creation anchors.
export function validateDeployment(input: unknown): Result<DeploymentManifest> {
  try {
    const manifest = parseDeploymentManifest(input, abiVersion);
    if (manifest.rpcUrl !== localChain.rpcUrl || manifest.chainId !== localChain.id)
      throw new Error();
    return ok(manifest);
  } catch {
    return { ok: false, error: { code: "WRONG_DEPLOYMENT", message: "Invalid local deployment configuration" } };
  }
}

export async function loadDeployment(fetcher: typeof fetch = fetch): Promise<Result<DeploymentManifest>> {
  try {
    const response = await fetcher("/generated/deployment.local.json", {
      mode: "same-origin", redirect: "error", cache: "no-store", credentials: "omit",
      signal: AbortSignal.timeout(readTimeoutMs),
    });
    if (!response.ok || response.redirected) throw new Error();
    const text = await response.text();
    try {
      return validateDeployment(JSON.parse(text));
    } catch {
      return { ok: false, error: { code: "WRONG_DEPLOYMENT", message: "Invalid manifest JSON" } };
    }
  } catch {
    return { ok: false, error: { code: "NOT_AVAILABLE", message: "Local deployment manifest unavailable" } };
  }
}
