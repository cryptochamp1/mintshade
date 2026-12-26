// The rate request carries no wallet address. Spending always requires a fresh SDK review.
const token = "0x6C17bE9c864254CA4b2d36223f31AdE94B4d64c2";
const router = "0x9929Ad2Edc2E0B5D59C3f5b2910812D0c8b84E16";
const pool = "0x6807dc923806fE8Fd134338EABCA509979a7e0cB";
const usdt = "55d398326f99059fF775485246999027B3197955";
const endpoints = [
  "https://bsc.blockrazor.xyz",
  "https://bsc.api.pocket.network",
];
export type Rate = { price: number; apy: number; at: number };
export async function getRate(): Promise<Rate> {
  for (const url of endpoints) {
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 12000);
    try {
      let id = 0;
      async function request(method: string, params: unknown[]) {
        const response = await fetch(url, {
          method: "POST",
          signal: controller.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: ++id, jsonrpc: "2.0", method, params }),
        });
        const data = await response.json();
        if (!response.ok || !data.result || data.error)
          throw Error("Read failed");
        return data.result;
      }
      const [chain, head] = await Promise.all([
        request("eth_chainId", []),
        request("eth_getBlockByNumber", ["latest", false]),
      ]);
      const at = Number(head.timestamp) * 1000;
      if (
        Number(chain) !== 56 ||
        !Number.isSafeInteger(at) ||
        Math.abs(Date.now() - at) > 600000 ||
        !/^0x[0-9a-f]+$/i.test(head.number)
      )
        throw Error("Stale data");
      const call = (to: string, data: string) =>
        request("eth_call", [{ to, data }, head.number]);
      const [quote, fee, asset, reserve] = await Promise.all([
        call(router, "0xec211840" + "de0b6b3a7640000".padStart(64, "0")),
        call(token, "0x24a9d853"),
        call(token, "0x38d52e0f"),
        call(pool, "0x35ea6a75" + usdt.padStart(64, "0")),
      ]);
      const word = (value: string, i = 0) => {
        const hex = value.slice(2 + 64 * i, 66 + 64 * i);
        if (!/^[\da-f]{64}$/i.test(hex)) throw Error("Invalid response");
        return BigInt("0x" + hex);
      };
      if (
        !word(asset) ||
        word(asset) !== word(reserve, 8) ||
        word(fee) > 10000n ||
        !word(quote)
      )
        throw Error("Invalid backing");
      const apr =
        (Number(word(reserve, 2)) / 1e27) * (1 - Number(word(fee)) / 10000);
      const apy = 100 * Math.expm1(31536000 * Math.log1p(apr / 31536000));
      if (!Number.isFinite(apy)) throw Error("Invalid APY");
      return { price: Number(word(quote)) / 1e18, apy, at };
    } catch {
    } finally {
      clearTimeout(timer);
    }
  }
  throw Error("BNB Chain rate unavailable");
}
