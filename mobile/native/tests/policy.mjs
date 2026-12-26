import assert from "node:assert/strict";
import test from "node:test";
import {
  amount,
  allowedPage,
  checkout,
  start,
  eventRow,
  mergeRows,
  validAddress,
} from "../src/policy.ts";
import { runInNewContext } from "node:vm";
import { openCheckout, navigate, adapter } from "../src/adapter.ts";
import { getRate } from "../src/rates.ts";
test("scan accepts payment fragments only on the exact checkout host", () => {
  const good = start + "#pay/test-=_?id=abc&foo=1";
  assert(checkout(good));
  assert(allowedPage(good));
  assert(!checkout(start));
  assert(allowedPage(start));
  for (const url of [
    "http://mintshade.vercel.app/#pay/1",
    good + "\n",
    good + "#second",
    start + "?q=123#pay/1",
    start + "#pay/",
    good.replace(".app/", ".app.attacker.com/"),
    good.replace(".app/", ".app@other.invalid/"),
    good.replace(".app/", ".app:8443/"),
    good.replace("#pay/", "bad/#pay/"),
    good + "x".repeat(12100),
    "javascript:void(0)",
    "0x123",
    123,
    null,
  ]) {
    assert(!allowedPage(url));
    assert(!checkout(url));
    assert.throws(() => openCheckout(url));
  }
});
test("arbitrary navigation or wallet transactions cannot be dispatched", () => {
  for (const cmd of [
    "Confirm",
    "Sign",
    "Pay",
    "Withdraw;doSomething()",
    "__proto__",
    "Register wallet",
  ])
    assert.throws(() => navigate(cmd));
  for (const cmd of [
    "Invoice",
    "Orders",
    "Redeem",
    "Sync",
    "Earn",
    "Mask",
    "Logout",
  ])
    assert(navigate(cmd).includes(JSON.stringify(cmd)));
  assert.doesNotThrow(() => new Function(adapter));
  assert.doesNotMatch(
    adapter,
    /querySelector|setInterval|localStorage|sessionStorage|eth_sendTransaction|signTypedData|\.sign-in input/,
  );
});
test("offline entries discard secrets, resolve states monotonically, coalesce alerts", () => {
  const sensitive = {
    key: "FEEDC0DE",
    status: "Submitted",
    amount: "25.00",
    email: "rejected",
    capability: "private",
  };
  const initial = eventRow(sensitive, 5);
  assert.deepEqual(initial, {
    key: "FEEDC0DE",
    status: "Submitted",
    amount: "25.00",
    time: 5,
  });
  assert(!eventRow({ ...sensitive, key: "invalid" }));
  assert(!eventRow({ ...sensitive, status: "Open" }));
  const changed = mergeRows(
    [initial],
    [eventRow({ ...sensitive, status: "Verified", amount: "" }, 6)],
  );
  assert(changed.notify);
  assert.equal(changed.events[0].amount, "25.00");
  const done = mergeRows(changed.events, [
    eventRow({ ...sensitive, status: "Delivered" }, 7),
  ]);
  assert(!done.notify);
  assert.deepEqual(mergeRows(done.events, [initial]), done);
  assert(!mergeRows([], [done.events[0]]).notify);
  assert(!mergeRows([initial], [initial]).notify);
  const many = Array.from({ length: 80 }, (_, i) =>
    eventRow({ ...sensitive, key: String(i).padStart(8, "0") }, i),
  );
  assert.equal(mergeRows([], many).events.length, 50);
  assert(validAddress("0x" + "1".repeat(40)));
  assert(!validAddress("0x123"));
  assert.equal(amount("1.234567891234567891"), "1.234567891234567891");
  assert.equal(amount("100 USD"), "");
});
test("rate reads chain 56 at a single fresh block and checks Aave backing", async () => {
  const real = global.fetch;
  const hex = (n) => BigInt(n).toString(16).padStart(64, "0");
  const reads = [];
  let wrong = false;
  global.fetch = async (_, request) => {
    const { method, params } = JSON.parse(request.body);
    if (method === "eth_chainId") return Response.json({ result: "0x38" });
    if (method === "eth_getBlockByNumber")
      return Response.json({
        result: { timestamp: Math.floor(Date.now() / 1000), number: "0x99" },
      });
    assert.equal(method, "eth_call");
    assert.equal(params[1], "0x99");
    reads.push(params[0].data);
    const handlers = {
      "0xec211840": hex(10n ** 18n),
      "0x24a9d853": hex(100),
      "0x38d52e0f": hex(wrong ? 3 : 1),
      "0x35ea6a75":
        hex(0).repeat(2) + hex(10n ** 25n) + hex(0).repeat(5) + hex(1),
    };
    return Response.json({
      result: "0x" + handlers[params[0].data.slice(0, 10)],
    });
  };
  try {
    const r = await getRate();
    assert.equal(r.price, 1);
    assert(r.apy > 0.99 && r.apy < 1);
    assert.equal(reads.length, 4);
    wrong = true;
    await assert.rejects(getRate);
  } finally {
    global.fetch = real;
  }
});

test("checkout uses one active wallet listener and drops duplicate balance snapshots", () => {
  const messages = [],
    routes = [];
  const window = {
    ReactNativeWebView: {
      postMessage: (data) => messages.push(JSON.parse(data)),
    },
    dispatchEvent() {},
  };
  const scope = {
    window,
    top: window,
    location: new URL(start),
    Event,
    HTMLAnchorElement: class {},
    document: {
      addEventListener() {},
      createElement() {
        return {};
      },
      head: { appendChild() {} },
    },
    setTimeout() {
      return 1;
    },
    clearTimeout() {},
  };
  runInNewContext(adapter, scope);
  const bridge = window.__mintshadeMobileV1;
  const off = bridge.subscribe(() => assert.fail("inactive listener"));
  const stop = bridge.subscribe((...args) => routes.push(args));
  off();
  bridge.publish({ kind: "wallet", hidden: true });
  bridge.publish({ kind: "wallet", hidden: true });
  const link = start + "#pay/abc_DEF-123";
  runInNewContext(openCheckout(link), scope);
  runInNewContext(navigate("CloseCheckout"), scope);
  stop();
  runInNewContext(openCheckout(link), scope);
  assert.deepEqual(routes, [
    ["Checkout", link],
    ["CloseCheckout", undefined],
  ]);
  assert.deepEqual(
    messages.map((m) => m.kind),
    ["ready", "wallet", "unavailable"],
  );
});
