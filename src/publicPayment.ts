import {
  createPublicClient,
  createWalletClient,
  custom,
  encodeFunctionData,
  erc20Abi,
  isAddressEqual,
  isHash,
  keccak256,
  parseEventLogs,
  toHex,
  type EIP1193Provider,
  type Hex,
  type Address,
  type PublicClient,
} from "viem";
import { bsc } from "viem/chains";
import { units, usdt } from "./paymentTerms.ts";
import { bscTransport } from "./bscRpc.mjs";
import type { Checkout } from "./settlement";

const reader = createPublicClient({
  chain: bsc,
  transport: bscTransport(import.meta.env?.VITE_BSC_RPC),
});
type Terms = Pick<Checkout, "price" | "payTo" | "currentFragment">;
export function transferData(link: Terms) {
  if (!link.payTo || !link.price)
    throw Error("Standard payment unavailable for this link.");
  const transfer = encodeFunctionData({
    abi: erc20Abi,
    functionName: "transfer",
    args: [link.payTo, units(link.price)],
  });
  // BSC USDT accepts trailing calldata. Bind this transfer to exactly one signed
  // quote without publishing its access key, product, order code or buyer data.
  return (transfer +
    keccak256(toHex("mintshade:56:" + link.currentFragment)).slice(2)) as Hex;
}

export async function publicWallet(provider: EIP1193Provider) {
  const client = createWalletClient({
    chain: bsc,
    transport: custom(provider, { retryCount: 0 }),
  });
  const [account] = await client.requestAddresses();
  if (!account) throw Error("Select a wallet.");
  if ((await client.getChainId()) !== 56) await client.switchChain({ id: 56 });
  const check = async () => {
    const [active] = await client.getAddresses();
    if (
      !active ||
      !isAddressEqual(account, active) ||
      (await client.getChainId()) !== 56
    )
      throw Error("Wallet or network changed. Reconnect on BNB Smart Chain.");
  };
  await check();
  return {
    account,
    async prepare(link: Checkout) {
      await check();
      const data = transferData(link);
      if (isAddressEqual(account, link.payTo!))
        throw Error("Use a different wallet from the merchant.");
      const amount = units(link.price!);
      const balance = await reader.readContract({
        address: usdt,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [account],
      });
      if (balance < amount)
        throw Error("Insufficient USDT on BNB Smart Chain.");
      const tx = { account, to: usdt, value: 0n, data } as const;
      const [result, gas, price, bnb] = await Promise.all([
        reader.call(tx),
        reader.estimateGas(tx),
        reader.getGasPrice(),
        reader.getBalance({ address: account }),
      ]);
      if (result.data !== toHex(1n, { size: 32 }))
        throw Error("USDT simulation did not succeed.");
      if (bnb < gas * price) throw Error("Add BNB for network gas.");
      return {
        cost: gas * price,
        async send() {
          await check();
          if (
            Date.now() >= link.deadline ||
            location.hash !== "#pay/" + link.fragment
          )
            throw Error("Order changed. Check with the merchant.");
          return client.sendTransaction(tx);
        },
      };
    },
  };
}
export type PublicWallet = Awaited<ReturnType<typeof publicWallet>>;

export async function verifyPublic(
  link: Terms,
  hash: string,
  owner: Address,
  rpc: Pick<
    PublicClient,
    | "getTransaction"
    | "getTransactionReceipt"
    | "getBlock"
    | "getBlockNumber"
    | "getChainId"
  > = reader,
) {
  if (!link.payTo || !isAddressEqual(link.payTo, owner) || !isHash(hash))
    throw Error("Payment reference or receiving wallet mismatch.");
  const data = transferData(link);
  const [tx, receipt, network] = await Promise.all([
    rpc.getTransaction({ hash }),
    rpc.getTransactionReceipt({ hash }),
    rpc.getChainId(),
  ]);
  if (
    network !== 56 ||
    tx.chainId !== 56 ||
    !tx.to ||
    !receipt.to ||
    !isAddressEqual(tx.to, usdt) ||
    !isAddressEqual(receipt.to, usdt) ||
    tx.value !== 0n ||
    tx.hash !== hash ||
    receipt.transactionHash !== hash ||
    receipt.status !== "success" ||
    !isAddressEqual(tx.from, receipt.from) ||
    isAddressEqual(tx.from, owner) ||
    tx.input.toLowerCase() !== data.toLowerCase() ||
    tx.blockHash !== receipt.blockHash ||
    tx.blockNumber !== receipt.blockNumber
  )
    throw Error("Transaction does not match this USDT invoice.");
  const transfers = parseEventLogs({
    abi: erc20Abi,
    eventName: "Transfer",
    logs: receipt.logs.filter(
      (l) =>
        !l.removed &&
        l.transactionHash === hash &&
        l.blockHash === receipt.blockHash &&
        isAddressEqual(l.address, usdt),
    ),
  });
  const event = transfers[0]?.args;
  if (
    transfers.length !== 1 ||
    !event ||
    !isAddressEqual(event.from, tx.from) ||
    !isAddressEqual(event.to, owner) ||
    event.value !== units(link.price!)
  )
    throw Error("USDT transfer log mismatch.");
  const [head, block] = await Promise.all([
    rpc.getBlockNumber({ cacheTime: 0 }),
    rpc.getBlock({ blockNumber: receipt.blockNumber }),
  ]);
  if (head < receipt.blockNumber + 2n || block.hash !== receipt.blockHash)
    throw Error("Waiting for three BNB Chain confirmations.");
}
