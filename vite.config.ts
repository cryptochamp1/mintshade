import { postgres } from "./server/database.mjs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { shop } from "./server/shop.mjs";
import { privateOrders } from "./server/private.mjs";
import { teamApi } from "./server/business.mjs";
function attach(server: any) {
  const pg = process.env.DATABASE_URL
    ? postgres(process.env.DATABASE_URL)
    : undefined;
  if (pg) server.httpServer?.once("close", () => pg.close());
  const team = teamApi(pg);
  server.middlewares.use("/api/business", team);
  server.httpServer?.once("close", team.close);
  const orders = privateOrders(pg);
  server.middlewares.use("/api/private", orders);
  server.httpServer?.once("close", orders.close);
  if (process.env.ENABLE_DEMO === "0" || process.env.VITE_LIVE_ONLY === "1")
    return;
  const demo = shop(pg);
  server.middlewares.use("/api", demo);
  server.httpServer?.once("close", demo.close);
}
export default defineConfig({
  base: "./",
  plugins: [
    react(),
    nodePolyfills({
      include: [
        "buffer",
        "process",
        "events",
        "util",
        "stream",
        "assert",
        "path",
        "crypto",
        "os",
        "string_decoder",
      ],
      globals: { Buffer: true, global: true, process: true },
    }),
    { name: "shop", configureServer: attach, configurePreviewServer: attach },
  ],
  server: {
    port: 3000,
    fs: {
      deny: [
        "**/.local/**",
        "**/.vercel/**",
        "**/*.db*",
        "**/*.pem",
        "**/.env*",
        "**/.git/**",
        "**/*.keystore",
      ],
    },
  },
  preview: { port: 3000 },
  build: { target: "es2022", chunkSizeWarningLimit: 800 },
  // Prebundle the SDK so Vite serves its CommonJS dependencies as browser modules.
  optimizeDeps: { include: ["@0xbow/privacy-pools-v2-sdk"] },
});
