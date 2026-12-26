import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowDownLeft,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  BatteryFull,
  Bell,
  BriefcaseBusiness,
  ChevronDown,
  CircleCheck,
  Eye,
  House,
  Menu,
  ReceiptText,
  ScanLine,
  Share,
  ShieldCheck,
  Signal,
  SquarePlus,
  TrendingUp,
  WalletCards,
  Wifi,
  X,
} from "lucide-react";
import { Logo, Modal } from "./ui";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./landing.css";

const navigation = [
  ["Features", "#features"],
  ["How it works", "#how-it-works"],
  ["Privacy", "#privacy"],
  ["FAQ", "#faq"],
];
export const landingSections = [
  "",
  "#home",
  "#mobile",
  ...navigation.map(([, href]) => href),
];
const apk = "./downloads/Mintshade-0.2.1-Android-test.apk";
const github = "https://github.com/cryptochamp1/mintshade";
type Platform = "Android" | "iPhone";

function Brand() {
  return (
    <a href="#home" aria-label="Mintshade home">
      <Logo />
    </a>
  );
}
function Launch({ children = "Launch app" }: { children?: string }) {
  return (
    <a className="ms-btn ms-primary" href="#app">
      {children}
      <ArrowUpRight />
    </a>
  );
}
function Bnb() {
  return (
    <svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
      <path d="M6.8 11.7 16 2.5l9.2 9.2-3.4 3.4L16 9.3l-5.8 5.8ZM6.8 20.3 16 29.5l9.2-9.2-3.4-3.4L16 22.7l-5.8-5.8ZM2 16l3.4-3.4L8.8 16l-3.4 3.4ZM12.6 16l3.4-3.4 3.4 3.4-3.4 3.4Zm10.6 0 3.4-3.4L30 16l-3.4 3.4Z" />
    </svg>
  );
}
function Tether() {
  return (
    <svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
      <path d="M5 5h22v5h-8.5v5h-5v-5H5zm8.5 10h5v13h-5z" />
      <ellipse
        cx="16"
        cy="15.5"
        rx="14"
        ry="3.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </svg>
  );
}

function Technology() {
  return (
    <div className="ms-tech" aria-label="Mintshade technology">
      <div className="ms-width">
        <span className="ms-bnb">
          <Bnb /> BNB CHAIN
        </span>
        <span className="ms-pools">
          <svg
            viewBox="0 0 32 32"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.7"
            aria-hidden="true"
          >
            {[7, 14, 21].map((y) => (
              <path key={y} d={`M2 ${y + 2}q6-7 14-2t14-2`} />
            ))}
          </svg>
          Privacy Pools
        </span>
        <span className="ms-aave">
          <svg viewBox="0 0 38 32" fill="currentColor" aria-hidden="true">
            <path d="M1 21a18 18 0 0 1 36 0h-7a11 11 0 0 0-22 0Z" />
            <circle cx="14" cy="22" r="3.7" />
            <circle cx="24" cy="22" r="3.7" />
          </svg>
          Aave
        </span>
        <span className="ms-tether">
          <i>
            <Tether />
          </i>
          tether
        </span>
        <span className="ms-privy">
          <svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
            <path d="M2 16A14 14 0 0 1 30 16ZM2 19h28a15 15 0 0 1-28 0" />
            <path d="M14 11h4v5h-4z" fill="white" />
          </svg>
          Privy
        </span>
      </div>
    </div>
  );
}

function PhonePreview() {
  return (
    <div className="ms-device" aria-hidden="true">
      <div className="ms-phone">
        <div className="ms-glass">
          <div className="ms-status">
            9:41 <span />
            <div>
              <Signal />
              <Wifi />
              <BatteryFull />
            </div>
          </div>
          <div className="ms-toolbar">
            <Logo />
            <Bell />
          </div>
          <div className="ms-total">
            <div>
              Private balance <Eye />
            </div>
            <strong>
              $12,480<span>.50</span>
            </strong>
            <small>
              <TrendingUp /> +2.48% <span>this month</span>
            </small>
            <svg
              viewBox="0 0 300 70"
              preserveAspectRatio="none"
              className="ms-chart"
            >
              <defs>
                <linearGradient id="ms-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="#42ecab" stopOpacity=".38" />
                  <stop offset="1" stopColor="#42ecab" stopOpacity=".02" />
                </linearGradient>
              </defs>
              <path
                d="M0 55L14 51 26 53 39 45 46 47 60 40 76 42 88 34 98 37 109 32 120 38 133 35 141 38 156 28 166 31 183 22 191 24 204 17 213 18 226 25 239 20 251 23 261 15 271 17 284 8 292 11 300 5V70H0Z"
                fill="url(#ms-fill)"
              />
              <path
                d="M0 55L14 51 26 53 39 45 46 47 60 40 76 42 88 34 98 37 109 32 120 38 133 35 141 38 156 28 166 31 183 22 191 24 204 17 213 18 226 25 239 20 251 23 261 15 271 17 284 8 292 11 300 5"
                fill="none"
                stroke="#69f4bd"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="ms-quick">
            {(
              [
                [ArrowUpRight, "Send"],
                [ArrowDownLeft, "Receive"],
                [ArrowLeftRight, "Swap"],
                [ReceiptText, "Invoice"],
              ] as const
            ).map(([Icon, name]) => (
              <div key={name}>
                <i>
                  <Icon />
                </i>
                {name}
              </div>
            ))}
          </div>
          <div className="ms-assets">Assets</div>
          {(
            [
              ["Private USDT", "ppUSDT", "$12,480.50"],
              ["Tether", "USDT", "$624.18"],
              ["BNB", "BNB Chain", "$42.05"],
            ] as const
          ).map(([name, token, amount], i) => (
            <div className="ms-token" key={name}>
              <i>
                {i === 2 ? <Bnb /> : <Tether />}
                {i === 0 && <ShieldCheck />}
              </i>
              <div>
                {name}
                <small>{token}</small>
              </div>
              <span>{amount}</span>
            </div>
          ))}
          <div className="ms-dock">
            {(
              [
                [House, "Home"],
                [WalletCards, "Payments"],
                [ScanLine, "Scan"],
                [TrendingUp, "Earn"],
                [BriefcaseBusiness, "Business"],
              ] as const
            ).map(([Icon, name]) => (
              <div key={name}>
                <Icon />
                {name}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="ms-float">
        <i>
          <ArrowDownLeft />
        </i>
        <div>
          <span>Payment received</span>
          <strong>+250.00 USDT</strong>
        </div>
        <CircleCheck />
      </div>
    </div>
  );
}

function StoreMark({ os }: { os: Platform }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
      {os === "iPhone" ? (
        <path d="M17.1 1c.15 1.4-.5 2.8-1.35 3.76-.89 1.01-2.32 1.78-3.71 1.67-.17-1.38.51-2.77 1.36-3.67C14.35 1.74 15.9 1.04 17.1 1ZM20.94 16.75c-.4 1.26-.96 2.3-1.66 3.34-1 1.46-2.02 2.91-3.63 2.94-1.58.03-2.1-.94-3.91-.94-1.8 0-2.39.91-3.89.97-1.56.06-2.76-1.57-3.76-3.02C2.05 17.1.48 11.7 2.61 8.75c1.1-1.54 2.92-2.43 4.79-2.46 1.5-.03 2.92 1.01 3.84 1.01.93 0 2.68-1.25 4.53-1.06.77.03 2.95.31 4.35 2.36-3.59 2.14-3.34 6.7.82 8.15Z" />
      ) : (
        <path
          fillRule="evenodd"
          d="M1 18.8a11 11 0 0 1 5.6-9.6L4.36 5.3a.56.56 0 0 1 .97-.56l2.3 3.97a11.4 11.4 0 0 1 8.74 0l2.3-3.97a.56.56 0 0 1 .97.56l-2.25 3.9A11 11 0 0 1 23 18.8ZM7.1 15.5a1.05 1.05 0 1 0 0-2.1 1.05 1.05 0 0 0 0 2.1Zm9.8 0a1.05 1.05 0 1 0 0-2.1 1.05 1.05 0 0 0 0 2.1Z"
        />
      )}
    </svg>
  );
}
function MobileInstall({
  close,
  initial,
}: {
  close: () => void;
  initial: Platform;
}) {
  const [os, select] = useState<Platform>(initial);
  const android = os === "Android";
  return (
    <Modal title="Get Mintshade" close={close}>
      <div className="ms-switch">
        {(["Android", "iPhone"] as const).map((p) => (
          <button key={p} aria-pressed={os === p} onClick={() => select(p)}>
            <StoreMark os={p} />
            {p === "Android" ? p : "iOS"}
          </button>
        ))}
      </div>
      <div className="ms-install">
        <div className="ms-qr">
          <QRCodeSVG
            value={
              location.origin +
              location.pathname +
              (android ? "#mobile" : "#app")
            }
            size={126}
            level="M"
            fgColor="#092f24"
          />
          <span>
            Scan with your {os} to open {android ? "this page" : "the app"}.
          </span>
        </div>
        {android ? (
          <>
            <h3>Android test build</h3>
            <p>Version 0.2.1 · 40.7 MB · Android 7+ (ARM)</p>
            <a className="ms-btn ms-primary" download href={apk}>
              <ArrowDownToLine />
              Download APK
            </a>
            <p>
              This build uses real funds on BNB Chain. Test with an unfunded
              wallet first. Back up your wallet before updating.
            </p>
            <a href={apk + ".sha256"} download>
              Download SHA-256 checksum
            </a>
          </>
        ) : (
          <>
            <h3>Install the iOS web app</h3>
            <p>
              Use Mintshade in Safari or add it to your Home Screen. A native
              iOS app isn’t available yet.
            </p>
            <ol>
              <li>Open the app in Safari on your iPhone.</li>
              <li>
                Tap <Share /> <b>Share</b>, then <SquarePlus />{" "}
                <b>Add to Home Screen</b>.
              </li>
              <li>
                Enable <b>Open as Web App</b> if shown, then tap <b>Add</b>.
              </li>
            </ol>
            <Launch>Open web app</Launch>
          </>
        )}
      </div>
    </Modal>
  );
}

const guides = [
  [
    [
      "Create an invoice",
      "Set a price in USDT and attach a file or choose manual delivery.",
    ],
    [
      "Share the checkout link",
      "Save an encrypted backup. Send the unique link directly to your customer.",
    ],
    [
      "Verify and deliver",
      "Sync the payment in Orders. Once verified, your online wallet can release the encrypted file.",
    ],
  ],
  [
    [
      "Check the invoice",
      "Confirm the seller, item, amount and quote expiry before you connect.",
    ],
    [
      "Choose your balance",
      "Pay from screened private shares, or use standard USDT if the seller accepts it.",
    ],
    [
      "Review and pay",
      "Check fees and confirm once. Return to the same link for your receipt and any delivered files.",
    ],
  ],
];
const questions = [
  [
    "Do I need a browser wallet?",
    "You can sign in by email with Privy to open an embedded wallet, or connect a compatible browser wallet. Use the same account each time and save an encrypted backup before changing devices.",
  ],
  [
    "What’s the difference between USDT and private USDT?",
    "USDT is a public token. Private USDT uses yield-bearing shares called ppUSDT inside Privacy Pools. The share price can change, so Mintshade quotes how many shares cover an invoice. Yield varies and funds are at risk.",
  ],
  [
    "Can I pay in USDT if the seller prefers private USDT?",
    "Yes, when the seller enables standard USDT at checkout. The payment is public. The seller can deposit those receipts into private shares later in Treasury, subject to the minimum and gas fees. A seller who receives private shares can also redeem them publicly.",
  ],
  [
    "How do I make my first private payment?",
    "Register your wallet and fund it through Earn. Wait for screening to finish, then sync your notes. You need one active note large enough for the payment and relay fee. Registration and deposits are public and require BNB for gas.",
  ],
  [
    "What happens if I lose my phone?",
    "Sign in with your original wallet and restore your latest encrypted backup from Backup & recovery. Keep your password and backup safe. Signing in alone cannot recover all private requests or local business records.",
  ],
];
function LandingDetails({ install }: { install: (os: Platform) => void }) {
  const [buyer, chooseBuyer] = useState(false);
  return (
    <>
      <section id="features" className="ms-width ms-section">
        <h2>
          One wallet, <em>more control.</em>
        </h2>
        <div className="ms-feature-grid">
          <div>
            <ShieldCheck />
            <h3>Private payments</h3>
            <p>
              Send and receive stablecoins inside Privacy Pools without
              publishing the payment amount or either wallet address.
            </p>
            <a href="#privacy">
              What stays private <ArrowRight />
            </a>
          </div>
          <div>
            <ReceiptText />
            <h3>Merchant checkout</h3>
            <p>
              Price an invoice in USDT, verify payment on BNB Chain and release
              digital products to the buyer.
            </p>
            <a href="#how-it-works">
              Explore checkout <ArrowRight />
            </a>
          </div>
          <div>
            <TrendingUp />
            <h3>Earn on your balance</h3>
            <p>
              Hold Aave-backed ppUSDT shares and spend them privately. Yield is
              variable and your capital is at risk.
            </p>
            <a href="#wallet">
              Open wallet <ArrowUpRight />
            </a>
          </div>
        </div>
      </section>
      <section className="ms-width ms-section ms-guide" id="how-it-works">
        <div>
          <h2>
            How it <em>works.</em>
          </h2>
          <div className="ms-switch">
            <button aria-pressed={!buyer} onClick={() => chooseBuyer(false)}>
              Get paid
            </button>
            <button aria-pressed={buyer} onClick={() => chooseBuyer(true)}>
              Pay an invoice
            </button>
          </div>
        </div>
        <ol aria-live="polite">
          {guides[buyer ? 1 : 0].map(([t, b], i) => (
            <li key={t}>
              <span>0{i + 1}</span>
              <div>
                <h3>{t}</h3>
                <p>{b}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <section className="ms-privacy" id="privacy">
        <div className="ms-width ms-section">
          <h2>
            Who can see <em>what?</em>
          </h2>
          <div>
            <h3>On BNB Chain</h3>
            <p>
              A relayed transfer inside Privacy Pools shields the payer,
              recipient and amount. Deposits, public withdrawals and regular
              USDT transfers are visible. Timing and network metadata can still
              reveal connections.
            </p>
            <h3>At checkout</h3>
            <p>
              The merchant can match a payment to an invoice. Anyone with the
              link can see the order and collect its released file. Share it
              only with the intended buyer.
            </p>
            <a
              href="https://docs.privacypools.com/"
              target="_blank"
              rel="noreferrer"
            >
              Read the Privacy Pools docs <ArrowUpRight />
            </a>
          </div>
        </div>
      </section>
      <section className="ms-width ms-section ms-faq" id="faq">
        <h2>
          Common <em>questions.</em>
        </h2>
        <div>
          {questions.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <ChevronDown />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
      <section className="ms-get">
        <div className="ms-width">
          <h2>
            Take Mintshade <em>with you.</em>
          </h2>
          <div className="ms-ctas">
            <button
              className="ms-btn ms-primary"
              onClick={() => install("Android")}
            >
              <StoreMark os="Android" />
              Android APK
            </button>
            <button
              className="ms-btn ms-white"
              onClick={() => install("iPhone")}
            >
              <StoreMark os="iPhone" />
              iOS web app
            </button>
          </div>
        </div>
      </section>
      <footer className="ms-width">
        <Brand />
        <div>
          <a href={github} target="_blank" rel="noreferrer">
            GitHub <ArrowUpRight />
          </a>
          <a href="#faq">FAQ</a>
          <a href="#app">
            Launch app <ArrowUpRight />
          </a>
        </div>
      </footer>
    </>
  );
}

export function Landing({ section }: { section: string }) {
  const [menu, toggle] = useState(false);
  const [platform, install] = useState<Platform>();
  const preferred: Platform =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
      ? "iPhone"
      : "Android";
  useEffect(() => {
    if (section === "#mobile") install(preferred);
    else if (section)
      document.getElementById(section.slice(1))?.scrollIntoView();
    toggle(false);
  }, [section, preferred]);
  useEffect(() => {
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") toggle(false);
    };
    window.addEventListener("keydown", dismiss);
    return () => {
      window.removeEventListener("keydown", dismiss);
      window.scrollTo(0, 0);
    };
  }, []);
  return (
    <div className="ms-home">
      <main>
        <section className="ms-hero" id="home">
          <header className="ms-width">
            <Brand />
            <nav
              aria-label="Main navigation"
              id="ms-nav"
              className={menu ? "is-open" : ""}
            >
              {navigation.map(([name, url]) => (
                <a key={url} href={url} onClick={() => toggle(false)}>
                  {name}
                </a>
              ))}
            </nav>
            <Launch />
            <button
              type="button"
              className="ms-menu"
              aria-expanded={menu}
              aria-controls="ms-nav"
              aria-label={menu ? "Close menu" : "Open menu"}
              onClick={() => toggle(!menu)}
            >
              {menu ? <X /> : <Menu />}
            </button>
          </header>
          <div className="ms-width ms-hero-body" onClick={() => toggle(false)}>
            <div className="ms-lead">
              <span className="ms-network">
                <i>
                  <Bnb />
                </i>
                Built on BNB Chain
              </span>
              <h1>
                Private payments,
                <br />
                <em>made simple.</em>
              </h1>
              <p>
                Send stablecoins, get paid and earn yield with a private wallet
                built for people and businesses.
              </p>
              <div className="ms-ctas">
                <Launch />
                <button
                  className="ms-btn ms-white"
                  onClick={() => install(preferred)}
                >
                  <ArrowDownToLine />
                  Download app
                </button>
              </div>
            </div>
            <PhonePreview />
          </div>
        </section>
        <Technology />
        <LandingDetails install={install} />
      </main>
      {platform && (
        <MobileInstall
          initial={platform}
          close={() => {
            install(undefined);
            if (location.hash === "#mobile")
              history.replaceState(
                null,
                "",
                location.pathname + location.search,
              );
          }}
        />
      )}
    </div>
  );
}
