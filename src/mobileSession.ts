import { useLayoutEffect } from "react";

// Only the first-party phone shell installs this endpoint. No provider, login
// data, transaction methods, invoice links or note objects are exported.
type MobileEvent =
  | { kind: "signedOut" | "unavailable" | "closed" | "opened" | "invalid" }
  | {
      kind: "wallet";
      address: string;
      hidden: boolean;
      busy: boolean;
      usdt: string;
      gas: string;
      privateUsd: string;
      rows: { key: string; status: string; amount: string }[];
    };
interface Phone {
  publish(event: MobileEvent): void;
  subscribe(handler: (action: string, url?: string) => void): () => void;
}
export function phone() {
  if (
    typeof window === "undefined" ||
    window !== window.top ||
    location.origin !== "https://mintshade.vercel.app"
  )
    return;
  const host = window as Window & {
    ReactNativeWebView?: { postMessage: (msg: string) => void };
    __mintshadeMobileV1?: Phone;
  };
  return host.ReactNativeWebView ? host.__mintshadeMobileV1 : undefined;
}
export function useMobileSession(
  snapshot: () => MobileEvent | undefined,
  handle: (action: string, url?: string) => void,
) {
  useLayoutEffect(() => {
    if (
      typeof window === "undefined" ||
      location.origin !== "https://mintshade.vercel.app"
    )
      return;
    let disconnect: (() => void) | undefined;
    const bind = () => {
      const device = phone();
      if (!device) return;
      disconnect?.();
      const event = snapshot();
      if (event) device.publish(event);
      disconnect = device.subscribe(handle);
    };
    bind();
    window.addEventListener("mintshade:attach", bind);
    return () => {
      window.removeEventListener("mintshade:attach", bind);
      disconnect?.();
    };
  });
}
