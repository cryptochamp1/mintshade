import { fallback, http } from "viem";

// Only public reads use these transports. Signing and broadcasts stay with the
// wallet/relayer. An explicit RPC override never spills over to public services.
export const defaultRpc = "https://bsc.blockrazor.xyz";
export const backupRpc = "https://bsc-mainnet.gateway.tatum.io";
export function bscTransport(url) {
  if (url && url !== defaultRpc)
    return http(url, { retryCount: 1, timeout: 15000 });
  return fallback(
    [defaultRpc, backupRpc].map((endpoint) =>
      http(endpoint, { retryCount: 0, timeout: 9000 }),
    ),
    { retryCount: 0, rank: false },
  );
}
