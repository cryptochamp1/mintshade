import { postgres } from "./database.mjs";
import { createServer } from "node:http";
import { readFileSync, statSync, createReadStream } from "node:fs";
import { resolve, sep, extname } from "node:path";
import { pathToFileURL } from "node:url";
import { privateOrders } from "./private.mjs";
import { shop } from "./shop.mjs";
import { teamApi } from "./business.mjs";

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".apk": "application/vnd.android.package-archive",
  ".sha256": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};
// Serve a single built origin. No request URLs, headers, credentials or invoice fragments are logged.
export function application({
  root = resolve("dist"),
  data = resolve(".local"),
  publicOrigin,
  enableDemo = true,
  databaseURL,
  apiHandler,
} = {}) {
  readFileSync(resolve(root, "index.html"));
  const pg = !apiHandler && databaseURL ? postgres(databaseURL) : null;
  const backend = pg || data;
  const orders = apiHandler ? null : privateOrders(backend),
    business = apiHandler ? null : teamApi(backend),
    store = !apiHandler && enableDemo ? shop(backend) : null;
  const api = [
    ["/api/private", orders],
    ["/api/business", business],
    ["/api", store],
  ];
  const origin = publicOrigin && new URL(publicOrigin).origin;
  const server = createServer(
    { requestTimeout: 30000, headersTimeout: 12000 },
    async (req, res) => {
      const fail = (code, message) => {
        res.writeHead(code, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify({ error: message }));
      };
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Frame-Options", "DENY");
      res.setHeader(
        "Permissions-Policy",
        "camera=(), microphone=(), geolocation=()",
      );
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' blob: data:; connect-src 'self' https: wss: blob:; frame-src https://*.privy.io https://privy.io; worker-src 'self' blob:",
      );
      try {
        if (!req.url.startsWith("/") || req.url.startsWith("//"))
          return fail(400, "Invalid path");
        if (req.url.startsWith("/api/")) {
          if (
            req.headers.origin &&
            req.headers.origin !== (origin || "http://" + req.headers.host)
          )
            return fail(403, "Use the configured origin");
          if (apiHandler) return await apiHandler(req, res);
          const [path, handler] = api.find(
            ([path]) => req.url === path || req.url.startsWith(path + "/"),
          );
          if (!handler) return fail(404, "Demo store disabled");
          req.url = req.url.slice(path.length) || "/";
          await handler(req, res);
          return;
        }
        if (req.method !== "GET" && req.method !== "HEAD")
          return fail(405, "GET required");
        let pathname = decodeURIComponent(req.url.split("?")[0]);
        if (pathname === "/") pathname = "/index.html";
        if (
          pathname.includes("\\") ||
          pathname.split("/").some((s) => s.startsWith("."))
        )
          return fail(404, "Unknown file");
        const file = resolve(root, "." + pathname);
        const stat =
          file.startsWith(root + sep) &&
          statSync(file, { throwIfNoEntry: false });
        if (!stat || !stat.isFile()) {
          const missing = resolve(root, "404.html");
          if (
            !req.headers.accept?.includes("text/html") ||
            !statSync(missing, { throwIfNoEntry: false })?.isFile()
          )
            return fail(404, "Unknown file");
          res.writeHead(404, {
            "Content-Type": types[".html"],
            "Cache-Control": "no-store",
          });
          return res.end(
            req.method === "HEAD" ? undefined : readFileSync(missing),
          );
        }
        res.writeHead(200, {
          "Content-Type": types[extname(file)] || "application/octet-stream",
          "Cache-Control": pathname.startsWith("/assets/")
            ? "public,max-age=31536000,immutable"
            : "no-cache",
          "Content-Length": stat.size,
        });
        if (req.method === "HEAD") return res.end();
        createReadStream(file)
          .on("error", () => res.destroy())
          .pipe(res);
      } catch {
        if (!res.headersSent) fail(400, "Invalid request");
        else res.destroy();
      }
    },
  );
  server.once("close", () => {
    pg?.close();
    orders?.close();
    business?.close();
    store?.close?.();
  });
  return server;
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST || "127.0.0.1",
    port = Number(process.env.PORT ?? 3000);
  const server = application({
    data: resolve(process.env.MINTSHADE_DATA || ".local"),
    publicOrigin: process.env.PUBLIC_ORIGIN,
    databaseURL: process.env.DATABASE_URL,
    enableDemo:
      process.env.ENABLE_DEMO !== "0" && process.env.VITE_LIVE_ONLY !== "1",
  });
  server.listen(port, host, () =>
    console.log("Mintshade listening on " + host + ":" + server.address().port),
  );
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => server.close());
}
