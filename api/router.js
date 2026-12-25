import { Readable } from "node:stream";
import { postgres } from "../server/database.mjs";
import { teamApi } from "../server/business.mjs";
import { shop } from "../server/shop.mjs";
import { privateOrders } from "../server/private.mjs";

let services;
function handlers() {
  if (!services) {
    const db = postgres(process.env.DATABASE_URL, { serverless: true });
    services = {
      private: privateOrders(db),
      business: teamApi(db),
      store: shop(db),
    };
  }
  return services;
}

function fail(status, error) {
  return Response.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
async function handle(request) {
  try {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    const allowed = process.env.PUBLIC_ORIGIN
      ? new URL(process.env.PUBLIC_ORIGIN).origin
      : url.origin;
    if (origin && origin !== allowed)
      return fail(403, "Use the configured origin");
    // Some Node adapters retain the original URL after a rewrite.
    const path =
      url.pathname === "/api/router"
        ? url.searchParams.get("msroute")
        : url.pathname.slice(5);
    if (!path || !url.pathname.startsWith("/api/"))
      return fail(404, "Unknown endpoint");
    const [prefix, id, extra] = path.split("/");
    if (extra !== undefined) return fail(404, "Unknown endpoint");
    let route, resource;
    if (prefix === "private" && /^[a-f0-9]{32}$/.test(id)) {
      route = "private";
      resource = "/" + id;
    } else if (prefix === "business" && (!id || id === "events")) {
      route = "business";
      resource = "/" + (id || "");
    } else if (
      ["manage", "update", "shop"].includes(prefix) &&
      /^[a-f0-9-]{32,36}$/.test(id)
    ) {
      if (process.env.ENABLE_DEMO === "0" || process.env.VITE_LIVE_ONLY === "1")
        return fail(404, "Demo store disabled");
      route = "store";
      resource = "/" + prefix + "/" + id;
      const offer = url.searchParams.get("offer");
      if (offer) resource += "?offer=" + encodeURIComponent(offer);
    } else return fail(404, "Unknown endpoint");
    if (Number(request.headers.get("content-length")) > 4300000)
      return fail(413, "Request too large.");
    const req = request.body
      ? Readable.fromWeb(request.body)
      : Readable.from([]);
    req.url = resource;
    req.headers = Object.fromEntries(request.headers);
    req.method = request.method;
    const headers = new Headers({ "Cache-Control": "no-store" });
    let response;
    const res = {
      statusCode: 200,
      setHeader: (k, v) => headers.set(k, v),
      writeHead(status, values) {
        this.statusCode = status;
        for (const [k, v] of Object.entries(values)) headers.set(k, v);
      },
      end(body) {
        response =
          Buffer.byteLength(body) > 4400000
            ? fail(413, "Response too large.")
            : new Response(body, { status: this.statusCode, headers });
      },
    };
    await handlers()[route](req, res);
    return response || fail(500, "No service response.");
  } catch {
    return fail(503, "Merchant service unavailable.");
  }
}
export const GET = handle;
export const POST = handle;
