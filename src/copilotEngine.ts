// Pure, offline logic. No raw wallet/session data, network, telemetry or persistent training.
export type Draft = {
  title: string;
  price?: number;
  desc?: string;
  privateNote?: string;
  delivery?: "Manual" | "File";
  due?: string;
};
export type Insights = {
  balances: Record<"BNB" | "USDT" | "ppUSDT", number>;
  orders: ReadonlyArray<{ time: number; price: number; status: string }>;
  hide: boolean;
  pendingInvoices?: number;
  payrollUSDT?: number;
  live?: boolean;
  publicWallet?: { usdt: string; bnb: string };
  shareWei?: string;
  backupVerified?: boolean;
  privateOrders?: number;
  lastSync?: number;
  registered?: boolean;
};

const normalized = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "");
const words = (text: string) =>
  normalized(text)
    .toLowerCase()
    .match(/\p{L}[\p{L}'’-]*/gu) ?? [];
// Train a multinomial naive Bayes classifier from short, fixed, non-user examples.
// Unknown tokens (including client names) never enter its vocabulary. Abstain on ties.
function train<K extends string>(examples: Record<K, string[]>) {
  const labels = Object.keys(examples) as K[];
  const dictionary = new Set<string>();
  const corpus = labels.map((label) => {
    const tokens = examples[label].flatMap(words);
    const counts = new Map<string, number>();
    for (const t of tokens) {
      dictionary.add(t);
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return { label, counts, n: tokens.length };
  });
  return (input: string): K | undefined => {
    const tokens = words(input).filter((t) => dictionary.has(t));
    if (!tokens.length) return;
    const ranking = corpus
      .map((c) => ({
        label: c.label,
        score: tokens.reduce(
          (s, t) =>
            s +
            Math.log(((c.counts.get(t) ?? 0) + 1) / (c.n + dictionary.size)),
          0,
        ),
      }))
      .sort((a, b) => b.score - a.score);
    if (ranking[0].score - ranking[1].score < 0.25) return;
    return ranking[0].label;
  };
}

const classifyItem = train({
  "Monthly retainer": [
    "monthly retainer",
    "ongoing retainer",
    "retainer recurring",
    "anticipo mensual",
  ],
  "Design services": [
    "graphic design",
    "logo branding identity",
    "artwork illustration",
    "diseño diseño tasarım",
  ],
  Consultation: [
    "consultation coaching",
    "workshop session",
    "consulting meeting advice",
    "asesoría danışmanlık",
  ],
  "Software services": [
    "software code development",
    "website development",
    "engineering app coding",
    "desarrollo yazılım",
  ],
  "Editorial services": [
    "copywriting editing",
    "translation editorial",
    "writing article content",
    "traducción metin",
  ],
  "Digital resources": [
    "file download",
    "guide kit pack",
    "template ebook book pdf",
    "plantilla şablon",
  ],
  Photography: [
    "photography photos",
    "photo shoot",
    "pictures portraits",
    "fotografía fotoğraf",
  ],
});
export const neutralTitle = (s: string) =>
  classifyItem(s) ?? "Professional services";

const detectIntent = train({
  revenue: [
    "total sales received",
    "revenue earned payments",
    "net sales income",
    "earnings made make earn",
    "ventas facturación gelir",
  ],
  deliveries: [
    "paid orders awaiting delivery",
    "deliveries waiting delivery",
    "unfulfilled orders deliver",
    "entrega teslimat",
  ],
  refunds: [
    "refunds refunded",
    "returned payments",
    "refund total",
    "reembolsos iade",
  ],
  open: [
    "open outstanding invoices",
    "unpaid payment requests",
    "pending invoices",
    "pendientes açık",
  ],
  balance: [
    "wallet balances assets",
    "cash treasury reserves",
    "balance balance available",
    "holdings funds balance",
    "saldo bakiye",
  ],
  payroll: ["payroll budget", "team salaries", "salary wages", "nómina maaş"],
  count: [
    "orders count",
    "many orders sold",
    "purchases volume",
    "pedidos sipariş",
  ],
  sync: [
    "sync notes",
    "payment missing",
    "payment pending",
    "received stuck submitted pending",
    "not showing detected retry",
  ],
  expired: [
    "expired quote",
    "timed out timeout",
    "expire expiry deadline",
    "stale quote",
  ],
  backup: [
    "backup recovery",
    "restore wallet",
    "lost phone device",
    "keys recover password",
  ],
  fee: [
    "fees amount",
    "insufficient balance",
    "insufficient notes",
    "split notes limit",
    "not enough gas",
  ],
  blocked: [
    "reserved attempt",
    "wallet rejected",
    "locked interrupted",
    "duplicate payment",
  ],
  visibility: [
    "privacy public",
    "visible private",
    "who sees",
    "exposure safety",
  ],
  yield: [
    "yield shares ppusdt",
    "aave savings apy apr",
    "interest risks earning",
  ],
  conversion: ["swap swaps tokens slippage", "exchange conversion quote swap"],
  exit: [
    "withdraw withdrawal exit",
    "cashout redemption redeem",
    "redeem shares withdraw",
  ],
  connect: [
    "wallet registration",
    "BNB chain network",
    "connect login embedded",
    "signatures register",
    "connection sign",
  ],
});
type Intent = NonNullable<ReturnType<typeof detectIntent>>;
export type Advice = { heading: string; body: string; page: string };
const help: Partial<Record<Intent, Advice>> = {
  sync: {
    heading: "Check the merchant wallet",
    body: "Open Private orders and sync from the original wallet. Wait for screening and chain confirmations. A submission message or screenshot cannot verify payment. Never send twice to clear a pending status.",
    page: "Private orders",
  },
  expired: {
    heading: "Request a fresh quote",
    body: "Check for a prior payment first. The merchant can refresh an expired, unreserved invoice in Private orders. A reserved attempt needs investigation before a new payment.",
    page: "Private orders",
  },
  backup: {
    heading: "Recover from a backup",
    body: "Keep your latest encrypted backup and password separately. Restore with the original signer on a fresh profile. Wallet access alone may leave payment requests undiscoverable.",
    page: "Wallet",
  },
  fee: {
    heading: "Check the largest active note",
    body: "Sync notes first. A single active note must cover the entire payment plus the relay fee. Multiple smaller notes cannot be combined in this build. Public funding needs gas.",
    page: "Wallet",
  },
  blocked: {
    heading: "Pause and check both sides",
    body: "Keep the original link private. The payer should check transaction history and the merchant should sync. A locked attempt may already have settled. Do not retry until reconciled.",
    page: "Private orders",
  },
  visibility: {
    heading: "Review what is visible",
    body: "A relayed transfer within the pool shields the parties and amount from public observers. Funding, exits and timing can still reveal activity. Anyone with the link may collect a file.",
    page: "Privacy Center",
  },
  yield: {
    heading: "Understand yield-bearing shares",
    body: "In Earn, Add USDT converts public USDT to shielded ppUSDT shares. Received ppUSDT already earns variable yield. Redeem to USDT makes your wallet, recipient and payout public. The underlying Aave v3 market rate changes. Check the share value, available liquidity, fees and protocol risk before depositing.",
    page: "Earn",
  },
  conversion: {
    heading: "Review the swap destination",
    body: "A swap spends shielded BNB and delivers public USDT. The recipient and output are visible. Review the quote, network, fees and minimum output before signing. Never resend an uncertain swap.",
    page: "Swap",
  },
  exit: {
    heading: "Choose an exit carefully",
    body: "A withdrawal sends the selected asset to a public address. Withdrawing ppUSDT delivers shares. Redeeming those shares for public USDT reveals the sender, recipient and amount. Check gas and the expected output.",
    page: "Privacy Center",
  },
  connect: {
    heading: "Check the wallet connection",
    body: "Use a supported wallet in a secure browser on BNB Smart Chain mainnet. Confirm the network and that key derivation signatures match. Public registration can cost gas and is separate from paying an invoice.",
    page: "Wallet",
  },
};

export function sensitive(text: string) {
  const s = normalized(text);
  return (
    /(?:https?:|www\.|#(?:pay|shop)\/|\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/\s]|$)|\S+@\S+|\b0x[a-f\d]{8,}|[a-z0-9_+\/=.-]{32,}|\+?\d(?:[ ().-]*\d){8,}|(?:seed|recovery|secret|mnemonic)\s+(?:phrase|words)|\b(?:api.?key|password|passphrase|otp|pin|private.?key|access.?token|bearer|paymentid|note.?secret|wallet.?address)\s*(?:[:=]|\s+[a-z\d]{4,})|-----begin|data:|[\u202a-\u202e])/i.test(
      s,
    ) || /(?:^|[\s,])(?:[a-z]{2,10}[ ,\n]+){11,}[a-z]{2,10}\b/i.test(s)
  );
}
export const rejected =
  "Remove links, contact details, recovery words and credentials. Only short, non-sensitive text belongs here.";
export function privacyHints(title: string) {
  const warnings: string[] = [];
  if (sensitive(title)) warnings.push("Check for a contact, secret or link.");
  if (
    /\b(client|internal|confidential|private|project|account|patient|salary|employee|contract|case|nda|legal)\b/i.test(
      title,
    )
  )
    warnings.push("This may reveal a business relationship.");
  if (/\d/.test(title))
    warnings.push("Numbers can identify a contract or case.");
  if (/\b[A-Z][a-z]+\s+[A-Z][a-z]+\b|\b[A-Z]{3,}\b/.test(title))
    warnings.push("Check for identifying names.");
  return warnings;
}
const money = (v: number) =>
  v.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + " USDT";
export function draftInvoice(message: string) {
  if (!message.trim())
    throw Error("Describe the work and a single amount in USDT.");
  if (message.length > 500 || sensitive(message)) throw Error(rejected);
  const request = normalized(message).trim();
  // Isolate merchant-only text first. Nothing in a note may affect any buyer-facing field.
  const note = request.match(
    /(?<!\p{L})(?:internal(?: note)?|private note|merchant note|nota interna|özel not)\b\s*[:\-]?\s*([\s\S]*)$/iu,
  );
  const text = note ? request.slice(0, note.index).trim() : request;
  if (!text) throw Error("Add the invoice details before the internal note.");
  if (note && note[1].length > 140)
    throw Error("Keep the merchant note under 141 characters.");
  // Only reuse recognized service names. Copying arbitrary prompt text can
  // expose client names or internal references on a buyer-facing invoice.
  const serviceNames = [
    "Logo design",
    "Website design",
    "Graphic design",
    "Video editing",
    "Software development",
    "Photo editing",
    "Brand identity",
    "Product photography",
    "Content writing",
  ];
  const service = serviceNames.find((name) =>
    new RegExp("\\b" + name + "\\b", "i").test(text.replace(/\s+/g, " ")),
  );
  const draft: Draft = {
    title: service ?? neutralTitle(text),
    delivery: "Manual",
  };
  if (note?.[1]) draft.privateNote = note[1].trim();
  const notices: string[] = [];
  const dates = text.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
  if (dates.length === 1) {
    const d = new Date(dates[0] + "T00:00:00Z");
    if (
      Number.isFinite(+d) &&
      d.toISOString().slice(0, 10) === dates[0] &&
      dates[0] >= new Date().toISOString().slice(0, 10) &&
      /\b(?:due|before|by|vencimiento|hasta|son tarih)\s*[: ]?\s*\d{4}-\d{2}-\d{2}\b/i.test(
        text,
      )
    )
      draft.due = dates[0];
  }
  if (dates.length && !draft.due) notices.push("Check the due date manually.");
  const body = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, "");
  const parsed = body.match(
    /(?:\b(\d{1,8}(?:\.\d{1,2})?)\s*USDT\b|\bUSDT\s*(\d{1,8}(?:\.\d{1,2})?)\b)/i,
  );
  const n = Number(parsed?.[1] ?? parsed?.[2]);
  if (
    parsed &&
    n >= 0.01 &&
    n <= 10_000_000 &&
    !/[\d$€£¥₺%]|\b(?:btc|usd|eur|usdc|bnb|ppusdt|try|eth|discount|plus|tax|minus|installment|partial|deposit|split|half|refund|excl|balance|paid|usdt)\b/i.test(
      body.replace(parsed[0], ""),
    ) &&
    !/[.+–—−-]\s*$|,$/.test(body.slice(0, parsed.index)) &&
    !/^\s*[.,]\d/.test(body.slice((parsed.index ?? 0) + parsed[0].length))
  )
    draft.price = n;
  else
    notices.push(
      "Amount left blank. Enter one positive USDT total with up to two decimal places.",
    );
  if (/\b(?:attach(?:ment)?|send file|download|archivo|dosya)\b/i.test(text))
    draft.delivery = "File";
  return { draft, notices };
}
const unavailable =
  "No reliable figure is available for that question. Choose a suggested question or review your orders.";
export function advise(
  raw: string,
  c: Insights,
  assistance = false,
  now = Date.now(),
): Advice {
  const shop = c.live ? "Private orders" : "Store";
  const scope = c.live ? "Private orders on this device" : "Demo orders";
  const unknown = {
    heading: "Check the source",
    body: unavailable,
    page: shop,
  };
  if (!raw.trim() || sensitive(raw) || raw.length > 220)
    return {
      ...unknown,
      body: raw.trim() ? rejected : "Choose a question below.",
    };
  if (
    /\b(?:send|sign|pay|transfer|withdraw|swap|link|approve|delete|publish|buy|sell|refund)\b\s+(?:(?:me|to|all|my|the|this)\b|\d)/i.test(
      raw,
    )
  )
    return {
      heading: "Read-only assistance",
      body: "Use a reviewed wallet or order action for financial changes. Copilot can only explain and prepare drafts.",
      page: "Wallet",
    };
  if (
    c.live &&
    /\b(?:backed[ -]?up|backup (?:status|health|verified|valid|current|checked)|(?:have|check|verify|verified|need) (?:a |my |the )?(?:wallet |encrypted )?backup)\b/i.test(
      normalized(raw),
    )
  ) {
    return {
      heading: c.backupVerified
        ? "Backup checked this session"
        : "Backup not verified this session",
      body: c.backupVerified
        ? "An encrypted backup passed verification in this session. Save a fresh backup after payments or changes."
        : "Open Backup & recovery and use Check backup on your latest encrypted file. Mintshade cannot see files saved on your device.",
      page: "Recovery",
    };
  }
  const intent = detectIntent(raw);
  if (!intent) return unknown;
  const support = help[intent];
  if (support) return support;
  if (assistance)
    return {
      heading: "Find wallet help",
      body: "Select the issue that best matches your situation. Never paste private payment links or wallet credentials.",
      page: "Wallet",
    };
  if (c.hide)
    return {
      heading: "Amounts hidden",
      body: "Unhide balances in your workspace before asking for a financial summary.",
      page: "Privacy Center",
    };
  if (
    /\b(?:last|previous|this|today|week|weekly|month|monthly|year|yearly|day|daily|yesterday|quarter|quarterly|january|february|march|april|may|june|july|august|september|october|november|december)\b|\d/i.test(
      raw,
    ) &&
    !/(?:last|past) (7|30) days?\b/i.test(raw)
  )
    return {
      heading: "Choose a supported date range",
      body: "Ask about all recorded orders, the last 7 days or the last 30 days.",
      page: shop,
    };
  const days = Number(raw.match(/(?:last|past) (7|30) days?\b/i)?.[1] ?? 0);
  const rows = c.orders.filter(
    (o) =>
      Number.isFinite(o.price) &&
      o.price >= 0 &&
      Number.isFinite(o.time) &&
      (!days || (o.time >= now - days * 86400000 && o.time <= now)),
  );
  const collected = c.live
    ? ["Verified", "Delivered"]
    : ["Verified", "Delivered", "Paid", "Awaiting delivery"];
  const paid = rows.filter((o) => collected.includes(o.status));
  const sum = (orders: typeof rows) =>
    orders.reduce((n, s) => n + Math.round(s.price * 100), 0) / 100;
  const period = days
    ? (c.live ? " · Updated in the last " : " · Created in the last ") +
      days +
      " days"
    : " · All recorded dates";
  const answer = (heading: string, body: string, page = shop) => ({
    heading,
    body,
    page,
  });
  if (days && ["balance", "payroll", "open"].includes(intent))
    return {
      heading: "Current figures only",
      body: "Balances, planned payroll and invoice queues are current snapshots.",
      page: "Wallet",
    };
  if (intent === "payroll")
    return c.payrollUSDT === undefined
      ? unknown
      : answer(
          "Planned payroll",
          money(c.payrollUSDT) +
            " · Scheduled amounts only. No payout is initiated.",
          "Payments",
        );
  if (intent === "balance" && c.live) {
    const plan = planTreasury(c, "", "");
    if (!plan)
      return answer(
        "Sync balances",
        "Open the wallet to refresh your active notes.",
        "Wallet",
      );
    return answer(
      c.publicWallet ? "Wallet balances" : "Shielded balances",
      (c.publicWallet
        ? "Public wallet · " +
          c.publicWallet.usdt +
          " USDT and " +
          c.publicWallet.bnb +
          " BNB. Private balance · "
        : "") +
        c.balances.BNB +
        " BNB · " +
        plan.balance +
        " shares. Active notes only. A current redemption quote is needed for the underlying value. Note sizes and relay fees can limit how much you pay.",
      "Treasury",
    );
  }
  if (intent === "balance")
    return answer(
      "Current balances",
      c.balances.USDT +
        " USDT · " +
        c.balances.BNB +
        " BNB · " +
        c.balances.ppUSDT +
        " ppUSDT shares. A single payment can be smaller than your balance because of note sizes and relay fees.",
      "Wallet",
    );
  if (intent === "open" && c.pendingInvoices !== undefined)
    return answer(
      "Pending invoices",
      c.pendingInvoices +
        " awaiting payment or review. Check each status before following up.",
      c.live ? "Private orders" : "Payments",
    );
  if (!rows.length) {
    if (!days && intent === "count" && c.privateOrders !== undefined)
      return answer(
        "Private orders",
        c.privateOrders +
          " recorded on this device. Refresh orders for current status.",
      );
    return answer(
      "No matching records",
      scope + period + ". No matching order amounts were supplied.",
    );
  }
  if (intent === "revenue" && c.live)
    return answer(
      money(sum(paid)),
      scope +
        period +
        ". Invoice face value of " +
        paid.length +
        " verified or delivered orders. Check Reports for USDT and private share receipts. Redeemable value and fees can differ.",
    );
  if (intent === "revenue")
    return answer(
      money(sum(paid)),
      scope +
        period +
        ". Total invoice face value for " +
        paid.length +
        " paid or verified orders, excluding refunds. This excludes fees and changes in share value.",
    );
  if (intent === "refunds" && c.live)
    return answer(
      "Refund history unavailable",
      "Private order status does not establish a refund. Check the original transfer and supporting records.",
    );
  if (intent === "refunds") {
    const returned = rows.filter((o) => o.status === "Refunded");
    return answer(
      money(sum(returned)),
      scope +
        period +
        ". " +
        returned.length +
        " marked refunded. Only recorded refunds are counted.",
    );
  }
  if (intent === "deliveries")
    return answer(
      paid.filter((o) =>
        ["Verified", "Paid", "Awaiting delivery"].includes(o.status),
      ).length + " to review",
      scope +
        period +
        ". Paid or verified orders without a delivery confirmation.",
    );
  if (intent === "count")
    return answer(
      rows.length + " recorded",
      scope + period + ". Includes unpaid and refunded orders.",
    );
  return unknown;
}

// Use the native 18-decimal share units in the live wallet and cents for the
// simulated cash account. This calculator never converts shares into USDT.
export function planTreasury(c: Insights, reserve: string, bills: string) {
  if (c.hide) return;
  const decimals = c.live ? 18 : 2;
  const unit = c.live ? "ppUSDT" : "USDT";
  const scale = 10n ** BigInt(decimals);
  const valid = (s: string) =>
    !s ||
    (c.live ? /^\d{1,25}(?:\.\d{1,18})?$/ : /^\d{1,12}(?:\.\d{1,2})?$/).test(s);
  function units(s: string) {
    const [whole, fraction = ""] = s.split(".");
    return (
      BigInt(whole || "0") * scale + BigInt(fraction.padEnd(decimals, "0"))
    );
  }
  function format(v: bigint) {
    const integer = (v / scale).toLocaleString("en-US");
    const raw = (v % scale).toString().padStart(decimals, "0");
    const fraction = c.live ? raw.replace(/0+$/, "") : raw;
    return integer + (fraction ? "." + fraction : "") + " " + unit;
  }
  const fallback = c.live ? c.balances.ppUSDT : c.balances.USDT;
  const exact = c.live ? c.shareWei : undefined;
  if (exact !== undefined && !/^\d{1,78}$/.test(exact)) return;
  if (
    exact === undefined &&
    (!Number.isFinite(fallback) || fallback < 0 || fallback >= 1e21)
  )
    return;
  const current =
    exact !== undefined
      ? BigInt(exact)
      : units(
          c.live && valid(String(fallback))
            ? String(fallback)
            : fallback.toFixed(decimals),
        );
  const difference =
    valid(reserve) && valid(bills)
      ? current - units(reserve) - units(bills)
      : undefined;
  return {
    balance: format(current),
    decimals,
    unit,
    shortfall: difference !== undefined && difference < 0n,
    remaining:
      difference === undefined
        ? undefined
        : format(difference < 0n ? -difference : difference),
  };
}
