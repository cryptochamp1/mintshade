import { fallback, http } from "viem";

// Only public reads use these transports. Signing and broadcasts stay with the
// wallet/relayer. An explicit RPC override never spills over to public services.
export const defaultRpc = "https://bsc.blockrazor.xyz";
export const backupRpc = "https://bsc.api.pocket.network";
export const logPage = 500n;
const primaryPage = 25n;

/** @returns {import("viem").Transport} */
export function bscTransport(url) {
  if (url && url !== defaultRpc)
    return http(url, { retryCount: 1, timeout: 15000 });
  const [primary, backup] = [defaultRpc, backupRpc].map((endpoint) =>
    http(endpoint, { retryCount: 0, timeout: 9000 }),
  );
  const normal = fallback([primary, backup], { retryCount: 0, rank: false });
  return (config) => {
    const transport = normal(config);
    const wide = backup(config);
    const narrow = primary(config);
    return {
      ...transport,
      async request(args, options) {
        const filter = args.params?.[0];
        if (
          args.method !== "eth_getLogs" ||
          !/^0x[0-9a-f]+$/i.test(filter?.fromBlock) ||
          !/^0x[0-9a-f]+$/i.test(filter?.toBlock)
        )
          return transport.request(args, options);
        const first = BigInt(filter.fromBlock),
          last = BigInt(filter.toBlock);
        if (last < first || last - first < primaryPage)
          return transport.request(args, options);
        // Pocket supports longer spans. Re-read the entire failed span on
        // BlockRazor in inclusive 25-block pages. Never return partial data.
        const logs = [];
        async function read(rpc, start, end) {
          const page = await rpc.request(
            {
              ...args,
              params: [
                {
                  ...filter,
                  fromBlock: "0x" + start.toString(16),
                  toBlock: "0x" + end.toString(16),
                },
              ],
            },
            options,
          );
          if (!Array.isArray(page)) throw Error("Invalid BNB log response.");
          logs.push(...page);
        }
        for (let start = first; start <= last; start += logPage) {
          const end = start + logPage - 1n < last ? start + logPage - 1n : last;
          try {
            await read(wide, start, end);
          } catch {
            for (let lo = start; lo <= end; lo += primaryPage)
              await read(
                narrow,
                lo,
                lo + primaryPage - 1n < end ? lo + primaryPage - 1n : end,
              );
          }
        }
        return logs;
      },
    };
  };
}
