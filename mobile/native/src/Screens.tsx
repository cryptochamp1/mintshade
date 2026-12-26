import React, { useRef, useState } from "react";
import {
  Alert,
  Linking,
  Share,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Clipboard from "expo-clipboard";
import QRCode from "react-native-qrcode-svg";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  BriefcaseBusiness,
  ChartNoAxesCombined,
  Coins,
  Eye,
  EyeOff,
  FilePlus2,
  History,
  House,
  Landmark,
  Package,
  Plus,
  QrCode,
  ReceiptText,
  ScanLine,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  WalletCards,
  type LucideIcon,
} from "./icons";
import { Card, CTA, Row, Tap, color, s } from "./design";
import {
  checkout,
  short,
  type Funds,
  type EventRow,
  type Route,
} from "./policy";
import type { Rate } from "./rates";

export const tabs = ["Home", "Payments", "Scan", "Earn", "Business"] as const;
export type Tab = (typeof tabs)[number];
export type Page = Tab | "Settings" | "Receive" | "Activity";
export type Command = Route | "Invoice" | "Sync" | "Mask" | "Unmask" | "Logout";
type Common = {
  funds: Funds;
  rate?: Rate;
  rows: EventRow[];
  go: (r: Command) => void;
  page: (p: Page) => void;
};
const icons = [House, WalletCards, ScanLine, TrendingUp, BriefcaseBusiness];
export function Dock({
  page,
  select,
}: {
  page: Page;
  select: (p: Tab) => void;
}) {
  return (
    <View
      style={[
        s.spread,
        {
          backgroundColor: "white",
          borderTopWidth: 1,
          borderColor: color.line,
          gap: 0,
          paddingHorizontal: 6,
          paddingVertical: 8,
        },
      ]}
    >
      {tabs.map((name, i) => {
        const active = name === page,
          Icon = icons[i];
        return (
          <Tap
            key={name}
            label={name}
            run={() => select(name)}
            style={{
              alignItems: "center",
              flex: 1,
              gap: 5,
              paddingVertical: 4,
            }}
          >
            {i === 2 ? (
              <View
                style={{
                  marginTop: -11,
                  backgroundColor: color.ink,
                  padding: 9,
                  borderRadius: 15,
                }}
              >
                <Icon size={22} color={color.mint} />
              </View>
            ) : (
              <Icon
                size={23}
                color={active ? color.green : color.sub}
                strokeWidth={active ? 2.5 : 1.8}
              />
            )}
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                fontSize: 11,
                fontWeight: active ? "800" : "500",
                color: active ? color.green : color.sub,
              }}
            >
              {name}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
}

function Group({
  items,
  go,
}: {
  items: [LucideIcon, string, string, Command][];
  go: Common["go"];
}) {
  return (
    <View style={s.panel}>
      {items.map(([icon, title, hint, to], i) => (
        <View key={title}>
          {i > 0 && <View style={s.line} />}
          <Row icon={icon} title={title} hint={hint} run={() => go(to)} />
        </View>
      ))}
    </View>
  );
}
function value(raw: string, hidden: boolean, places = 6) {
  if (hidden) return "••••";
  if (!raw) return "—";
  if (raw.startsWith("<")) return raw;
  const [whole, frac = ""] = raw.split(".");
  if (Number(raw) > 0 && Number(raw) < 10 ** -places)
    return "<" + (10 ** -places).toFixed(places);
  return whole + (frac ? "." + frac.slice(0, places) : "");
}
export function Activity({
  rows,
  hidden,
}: {
  rows: EventRow[];
  hidden: boolean;
}) {
  return (
    <View style={s.panel}>
      {rows.length === 0 ? (
        <Row
          icon={History}
          title="No activity saved yet"
          hint="Open Orders to check payment updates."
        />
      ) : (
        rows.map(({ status, time, key, amount }, i) => (
          <View key={key}>
            {i > 0 && <View style={s.line} />}
            <Row
              icon={key.length === 8 ? ReceiptText : ArrowUpRight}
              title={status === "Broadcast" ? "Transaction sent" : status}
              hint={
                (hidden
                  ? ""
                  : (key.length === 8 ? "Order " + key : short(key)) + " · ") +
                new Date(time).toLocaleDateString()
              }
              extra={
                amount ? (
                  <Text style={[s.text, { maxWidth: "46%" }]}>
                    {hidden ? "••••" : amount + " USDT"}
                  </Text>
                ) : undefined
              }
            />
          </View>
        ))
      )}
    </View>
  );
}
export function Home({ funds: f, rate, page, go, rows }: Common) {
  const active = !!f.address;
  const headline = Math.min(
    31,
    Math.floor((useWindowDimensions().width - 86) / 8.8),
  );
  const actions: [LucideIcon, string, () => void][] = [
    [ArrowUpRight, "Send", () => go("Send")],
    [
      ArrowDownLeft,
      "Receive",
      () => (active ? page("Receive") : go("Deposit")),
    ],
    [ArrowLeftRight, "Swap", () => go("Swap")],
    [FilePlus2, "Invoice", () => go("Invoice")],
  ];
  return (
    <>
      <Card>
        <View style={s.spread}>
          <View style={s.row}>
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: "#F2BE44",
              }}
            />
            <Text style={[s.label, { color: "#D6F6E9" }]}>BNB SMART CHAIN</Text>
          </View>
          {active ? (
            <Tap
              label={f.hidden ? "Show amounts" : "Hide amounts"}
              run={() => go(f.hidden ? "Unmask" : "Mask")}
              style={{ padding: 8 }}
            >
              {f.hidden ? <EyeOff color="white" /> : <Eye color="white" />}
            </Tap>
          ) : (
            <ShieldCheck color={color.mint} />
          )}
        </View>
        {active ? (
          <>
            <Text style={{ color: "#C1DCD4" }}>Public balance</Text>
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              style={{
                fontSize: 36,
                color: "white",
                fontWeight: "700",
                letterSpacing: -1,
              }}
            >
              {value(f.usdt, f.hidden)}{" "}
              <Text style={{ fontSize: 19 }}>USDT</Text>
            </Text>
            <View style={{ height: 1, backgroundColor: "#FFFFFF33" }} />
            <View style={s.spread}>
              <Text style={{ color: "white" }}>Private USDT</Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{
                  color: color.mint,
                  fontWeight: "700",
                  maxWidth: "64%",
                }}
              >
                {!f.privateUsd && !f.hidden
                  ? "Sync to check"
                  : value(f.privateUsd, f.hidden) + " ppUSDT"}
              </Text>
            </View>
            <Tap
              label="Sync private notes"
              style={s.spread}
              run={() => go("Sync")}
            >
              <Text style={{ color: "#C1DCD4", fontSize: 12 }}>
                {f.hidden ? "Hidden" : value(f.gas, false, 10) + " BNB for gas"}
              </Text>
              <Text
                style={{
                  color: color.mint,
                  fontWeight: "600",
                  paddingVertical: 6,
                }}
              >
                Sync notes
              </Text>
            </Tap>
          </>
        ) : (
          <>
            <Text
              style={{
                color: "white",
                fontSize: headline,
                fontWeight: "700",
                letterSpacing: -1,
                lineHeight: headline + 6,
                marginTop: 10,
              }}
            >
              Private payments.{"\n"}Built for business.
            </Text>
            <Text
              style={{
                color: "#CEE9DD",
                fontSize: 15,
                lineHeight: 22,
                marginBottom: 12,
              }}
            >
              Pay in USDT, collect invoices and earn on your private balance.
            </Text>
            <CTA label="Sign in with email" light run={() => go("Deposit")} />
          </>
        )}
      </Card>
      <View style={s.spread}>
        {actions.map(([Icon, name, run]) => (
          <Tap
            label={name}
            style={{
              flex: 1,
              alignItems: "center",
              gap: 7,
              paddingVertical: 5,
            }}
            key={name}
            run={run}
          >
            <View
              style={[
                s.icon,
                {
                  backgroundColor: "white",
                  height: 53,
                  width: 53,
                  borderRadius: 19,
                  borderWidth: 1,
                  borderColor: color.line,
                },
              ]}
            >
              <Icon color={color.green} size={23} />
            </View>
            <Text style={[s.text, { fontSize: 13 }]}>{name}</Text>
          </Tap>
        ))}
      </View>
      <View style={s.panel}>
        <Row
          icon={TrendingUp}
          title="Earn on private USDT"
          hint={
            rate
              ? rate.apy.toFixed(2) + "% estimated APY · Variable"
              : "Explore Aave yield"
          }
          run={() => page("Earn")}
        />
        <View style={s.line} />
        <Row
          icon={ShieldCheck}
          title="Privacy Center"
          hint="Review your privacy and backups"
          run={() => go("Privacy Center")}
        />
      </View>
      <View style={s.spread}>
        <Text style={s.title}>Recent activity</Text>
        <Tap label="View activity" run={() => page("Activity")}>
          <Text style={s.link}>View all</Text>
        </Tap>
      </View>
      <Activity rows={rows.slice(0, 3)} hidden={f.hidden} />
      <Text style={s.sub}>
        Mainnet · Real funds. Verify every address and quote before approving.
      </Text>
    </>
  );
}

export function Payments({ go, page, funds }: Common) {
  return (
    <>
      <Text style={s.headline}>Payments</Text>
      <CTA label="Scan a payment QR" run={() => page("Scan")} />
      <View style={s.panel}>
        <Row
          icon={QrCode}
          title="Receive USDT"
          hint="Show your public BNB Chain address"
          run={() => (funds.address ? page("Receive") : go("Deposit"))}
        />
      </View>
      <Group
        go={go}
        items={[
          [
            ArrowUpRight,
            "Send privately",
            "Use a registered recipient",
            "Send",
          ],
          [
            ReceiptText,
            "Request a payment",
            "Generate a private payment link",
            "Request",
          ],
          [ArrowLeftRight, "Swap", "Check live swap options", "Swap"],
          [Plus, "Deposit", "Add funds to Privacy Pools", "Deposit"],
          [
            ArrowDownLeft,
            "Withdraw",
            "Move assets to a public address",
            "Withdraw",
          ],
        ]}
      />
      <Text style={s.sub}>
        Public transfers reveal the amount and addresses. For a private
        purchase, scan the merchant’s invoice and choose Private USDT at
        checkout.
      </Text>
    </>
  );
}
export function Business({ go }: Common) {
  return (
    <>
      <Text style={s.headline}>Business</Text>
      <CTA label="New invoice" run={() => go("Invoice")} />
      <Group
        go={go}
        items={[
          [
            ReceiptText,
            "Orders",
            "Verify payments and release deliveries",
            "Orders",
          ],
          [Package, "Products", "Manage products and fulfillment", "Products"],
          [Users, "Customers", "Contacts and recurring billing", "Customers"],
          [
            ChartNoAxesCombined,
            "Reports",
            "Revenue and CSV exports",
            "Reports",
          ],
        ]}
      />
      <Group
        go={go}
        items={[
          [
            Sparkles,
            "Mintshade Copilot",
            "Draft invoices and check your business",
            "Copilot",
          ],
          [Landmark, "Treasury", "Review and convert receipts", "Treasury"],
          [Banknote, "Payroll", "Prepare payouts", "Payroll"],
          [
            BriefcaseBusiness,
            "Team & API",
            "Manage workspace access",
            "Team & API",
          ],
          [
            Wallet,
            "Merchant overview",
            "View cash flow and payment settings",
            "Overview",
          ],
        ]}
      />
    </>
  );
}
export function Earn({
  go,
  rate,
  funds: f,
  refresh,
}: {
  go: Common["go"];
  rate?: Rate;
  funds: Funds;
  refresh: () => void;
}) {
  const [input, setInput] = useState<"Add USDT" | "Redeem">("Add USDT");
  return (
    <>
      <Text style={s.headline}>Earn</Text>
      <Card>
        <Text style={[s.label, { color: "#CCFCE2" }]}>ESTIMATED APY</Text>
        <Text style={{ fontSize: 43, fontWeight: "700", color: "white" }}>
          {rate ? rate.apy.toFixed(2) + "%" : "—"}
        </Text>
        <Text style={{ color: color.mint }}>Variable yield · Aave v3</Text>
        <View style={{ height: 1, backgroundColor: "#FFFFFF44" }} />
        <Text style={{ color: "white" }}>
          1 ppUSDT ≈ {rate ? rate.price.toFixed(6) : "—"} USDT
        </Text>
      </Card>
      <View style={s.panel}>
        <Row
          icon={Coins}
          title="Active shares"
          hint={
            f.hidden
              ? "Hidden"
              : f.privateUsd
                ? value(f.privateUsd, false) + " ppUSDT"
                : f.address
                  ? "Sync your private notes"
                  : "Sign in to check your position"
          }
          run={() => go("Sync")}
        />
      </View>
      <View
        style={[
          s.row,
          { backgroundColor: color.line, borderRadius: 16, padding: 4 },
        ]}
      >
        {(["Add USDT", "Redeem"] as const).map((v) => (
          <Tap
            key={v}
            label={v}
            style={{
              flex: 1,
              alignItems: "center",
              backgroundColor: input === v ? "white" : "transparent",
              padding: 13,
              borderRadius: 13,
            }}
            run={() => setInput(v)}
          >
            <Text style={s.text}>{v}</Text>
          </Tap>
        ))}
      </View>
      <Text style={s.sub}>
        {input === "Add USDT"
          ? "USDT deposits must cover at least 10 shares. Screening may delay access. Yield is variable and carries protocol risk."
          : "Redemption uses one active note at a time. The destination and payout become public. Review the minimum received and gas first."}
      </Text>
      <CTA
        label={
          input === "Add USDT"
            ? "Review deposit options"
            : "Review redemption options"
        }
        run={() => go(input === "Add USDT" ? "Earn" : "Redeem")}
      />
      <Tap label="Refresh rate" run={refresh}>
        <Text style={s.link}>
          {rate
            ? "Updated " + new Date(rate.at).toLocaleTimeString() + " · Refresh"
            : "Check live rate"}
        </Text>
      </Tap>
    </>
  );
}

export function Receive({ address }: { address: string }) {
  return (
    <>
      <Text style={s.headline}>Receive USDT</Text>
      <View style={[s.panel, { padding: 24, alignItems: "center", gap: 20 }]}>
        <Text style={s.label}>BNB SMART CHAIN · BEP-20</Text>
        <QRCode size={190} value={address} color={color.ink} />
        <Text
          selectable
          style={[s.text, { textAlign: "center", lineHeight: 22 }]}
        >
          {address}
        </Text>
      </View>
      <Text style={s.sub}>
        This is a public wallet address. Only send supported assets on BNB Smart
        Chain. Use a private invoice to shield a payment.
      </Text>
      <CTA
        label="Copy address"
        run={() => {
          void Clipboard.setStringAsync(address).then(() =>
            Alert.alert("Address copied"),
          );
        }}
      />
      <CTA
        light
        label="Share public address"
        run={() => {
          void Share.share({ message: address });
        }}
      />
    </>
  );
}
export function Scanner({ open }: { open: (s: string) => void }) {
  const [permission, request] = useCameraPermissions();
  const live = useRef(true);
  function accept(text: string) {
    if (!live.current) return;
    live.current = false;
    const again = () => {
      live.current = true;
    };
    if (!checkout(text)) {
      Alert.alert(
        "Unrecognized code",
        "Scan a payment QR from mintshade.vercel.app.",
        [{ text: "Try again", onPress: again }],
      );
      return;
    }
    Alert.alert(
      "Open Mintshade checkout?",
      "Check the merchant and amount before signing. Scanning alone moves no funds.",
      [
        { text: "Cancel", onPress: again },
        {
          text: "Review",
          onPress: () => {
            again();
            open(text);
          },
        },
      ],
    );
  }
  return (
    <>
      <Text style={s.headline}>Scan to pay</Text>
      <View
        style={{
          aspectRatio: 1,
          borderRadius: 28,
          backgroundColor: color.ink,
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {permission?.granted ? (
          <CameraView
            style={{ width: "100%", height: "100%" }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={(r) => accept(r.data)}
          />
        ) : (
          <ScanLine color={color.mint} size={92} />
        )}
      </View>
      <Text style={s.sub}>
        Scan a Mintshade QR to review the invoice. Camera frames stay on your
        phone.
      </Text>
      {!permission?.granted && (
        <CTA
          label={
            permission?.canAskAgain === false
              ? "Open camera settings"
              : "Allow camera"
          }
          run={() => {
            if (permission?.canAskAgain === false) void Linking.openSettings();
            else void request();
          }}
        />
      )}
      <CTA
        light
        label="Paste checkout link"
        run={() => {
          void Clipboard.getStringAsync()
            .then(accept)
            .catch(() => Alert.alert("Clipboard unavailable"));
        }}
      />
    </>
  );
}
