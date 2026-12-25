import Privy, { getUserEmbeddedEthereumWallet } from "@privy-io/js-sdk-core";
import { bsc } from "viem/chains";
import type { EIP1193Provider } from "viem";
export async function emailLogin(email: string) {
  email = email.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    throw Error("Check the email address.");
  if (!window.isSecureContext) throw Error("Use a secure site to sign in.");
  const prefix = "mintshade.login:";
  const client = new Privy({
    appId: import.meta.env.VITE_PRIVY_APP_ID,
    supportedChains: [bsc],
    storage: {
      get: (k) => JSON.parse(localStorage.getItem(prefix + k) || "null"),
      put: (k, v) => localStorage.setItem(prefix + k, JSON.stringify(v)),
      del: (k) => localStorage.removeItem(prefix + k),
      getKeys: () =>
        Object.keys(localStorage)
          .filter((k) => k.startsWith(prefix))
          .map((k) => k.slice(prefix.length)),
    },
  });
  await client.initialize();
  const frame = document.createElement("iframe");
  frame.hidden = true;
  const src = await client.embeddedWallet.getURLAsync();
  const origin = new URL(src).origin;
  frame.referrerPolicy = "no-referrer";
  const receive = (event: MessageEvent) => {
    if (event.origin !== origin || event.source !== frame.contentWindow) return;
    if (typeof event.data !== "string")
      return client.embeddedWallet.onMessage(event.data);
    let parsed;
    try {
      parsed = JSON.parse(event.data);
    } catch {
      return;
    }
    client.embeddedWallet.onMessage(parsed);
  };
  window.addEventListener("message", receive);
  client.setMessagePoster({
    postMessage: (message) => frame.contentWindow?.postMessage(message, origin),
    reload: () => {
      frame.src = src;
    },
  });
  frame.src = src;
  document.body.appendChild(frame);
  const destroy = () => {
    frame.remove();
    window.removeEventListener("message", receive);
    void client.auth.logout().catch(() => {});
  };
  let provider: EIP1193Provider | undefined;
  try {
    await client.auth.email.sendCode(email);
  } catch (e) {
    destroy();
    throw e;
  }
  return {
    destroy,
    verify: async (code: string) => {
      if (provider) return provider;
      const { user } = await client.auth.email.loginWithCode(
        email,
        code.trim(),
      );
      const wallet =
        getUserEmbeddedEthereumWallet(user) ||
        (await client.embeddedWallet.createEthereumWallet({})).wallet;
      provider = (await client.embeddedWallet.getProvider(
        wallet,
      )) as unknown as EIP1193Provider;
      return provider;
    },
  };
}
