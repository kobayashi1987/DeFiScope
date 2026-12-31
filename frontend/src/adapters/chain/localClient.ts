import { createClient, custom, defineChain, rpcSchema } from "viem";
import { localChain } from "../../config/localChain.js";
import { readTimeoutMs, validateDeployment } from "../../config/loadDeployment.js";
import { ok, type Result } from "../../domain/errors.js";

const methods = [
  "eth_chainId", "eth_accounts", "eth_getBlockByNumber", "eth_getTransactionByHash",
  "eth_getTransactionReceipt", "eth_getCode", "eth_call", "eth_getLogs",
] as const;

// Keep an execution revert distinct from transport failures without exposing provider data.
export const executionReverted = Symbol("execution reverted");

type Method = typeof methods[number];
type Schema = [{ Method: Method; Parameters: readonly unknown[]; ReturnType: unknown }];
export type ReadTransport = (method: Method, params: readonly unknown[]) => Promise<unknown>;

export function createLocalClient(input: unknown, fetcher: typeof fetch = fetch): Result<ReadTransport> {
  const config = validateDeployment(input);
  if (!config.ok) return config;
  const { chainId, rpcUrl } = config.value;
  const chain = defineChain({
    id: chainId, name: localChain.name,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
  let sequence = 0;
  // Use a custom Viem transport to check JSON-RPC correlation before returning
  // raw quantities. Never expose the underlying client or accept a caller URL.
  const request: ReadTransport = async (method, params) => {
    if (!methods.includes(method)) throw new Error("Unsupported read");
    const id = ++sequence;
    const response = await fetcher(rpcUrl, {
      method: "POST", redirect: "error", credentials: "omit", cache: "no-store",
      headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(readTimeoutMs),
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    if (!response.ok || response.redirected) throw new Error("Local transport unavailable");
    const body: unknown = await response.json();
    if (!body || typeof body !== "object" || !("jsonrpc" in body) || body.jsonrpc !== "2.0" ||
        !("id" in body) || body.id !== id)
      throw new Error("Invalid local RPC envelope");
    if ("error" in body && !("result" in body) && method === "eth_call") {
      const error = body.error;
      if (error && typeof error === "object" && "code" in error && "message" in error &&
          typeof error.message === "string" && (error.code === 3 ||
          (error.code === -32000 && /^execution reverted(?:$|:)/i.test(error.message))))
        return executionReverted;
    }
    if (!("result" in body) || "error" in body)
      throw new Error("Invalid local RPC response");
    return body.result;
  };
  const client = createClient({
    chain, type: "publicClient", ccipRead: false, cacheTime: 0, rpcSchema: rpcSchema<Schema>(),
    transport: custom({ request: ({ method, params }: { method: Method; params: readonly unknown[] }) =>
      request(method, params) }, { retryCount: 0 }),
  });
  return ok((method, params) => client.request({ method, params }));
}
