import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Linking,
  PanResponder,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { usePreventScreenCapture } from "expo-screen-capture";
import {
  Bell,
  ChevronLeft,
  Fingerprint,
  KeyRound,
  LockKeyhole,
  LogOut,
  Settings,
  ShieldCheck,
  Trash2,
} from "./src/icons";
import { randomUUID } from "expo-crypto";
import { adapter, navigate, openCheckout } from "./src/adapter";
import {
  start,
  allowedPage,
  checkout as validCheckout,
  amount,
  empty,
  eventRow,
  mergeRows,
  short,
  validAddress,
  type EventRow,
  type Funds,
} from "./src/policy";
import { getRate, type Rate } from "./src/rates";
import { cacheRecords, clearRecords, readRecords } from "./src/vault";
import {
  alertUpdate,
  allowAlerts,
  enabled,
  pref,
  shareExport,
  verifyOwner,
} from "./src/device";
import {
  Activity,
  Business,
  Dock,
  Earn,
  Home,
  Payments,
  Receive,
  Scanner,
  tabs,
  type Page,
  type Command,
} from "./src/Screens";
import { color, CTA, Intro, Mark, Row, s, Tap, tick } from "./src/design";

const webSource = { uri: start };
export default function Root() {
  return (
    <SafeAreaProvider>
      <App />
    </SafeAreaProvider>
  );
}
function App() {
  usePreventScreenCapture();
  const [splash, setSplash] = useState(true),
    [ready, setReady] = useState(false),
    [page, setPage] = useState<Page>("Home");
  const [funds, setFunds] = useState<Funds>(empty),
    [rate, setRate] = useState<Rate>();
  const [alerts, setAlerts] = useState(false),
    [bio, setBio] = useState(false),
    [locked, lock] = useState(true);
  const [rows, setRows] = useState<EventRow[]>([]),
    [offline, setOffline] = useState(false);
  const [session, setSession] = useState(false),
    [panel, show] = useState(false),
    [checkout, setCheckout] = useState(false),
    [failure, fail] = useState(false);
  const [channel] = useState(() => randomUUID());
  const script = React.useMemo(
    () => adapter.replace("__NATIVE_CHANNEL__", channel),
    [channel],
  );
  const linkQueue = useRef(""),
    attached = useRef(false),
    [incoming, receiveLink] = useState("");
  const web = useRef<WebView>(null),
    scroller = useRef<ScrollView>(null);
  const wallet = useRef(""),
    cache = useRef<EventRow[]>([]),
    pending = useRef<Command | undefined>(undefined),
    foreground = useRef(true),
    busy = useRef(false),
    sharing = useRef(false);
  const biometric = useRef(false),
    checking = useRef(false);
  const observed = useRef(new Set<string>());
  const [hidden, cover] = useState(false);
  const label = page === "Home" ? "Mintshade" : page;
  const [title, heading] = useState("Secure wallet");
  const refresh = useCallback(() => {
    void getRate()
      .then(setRate)
      .catch(() => setRate(undefined));
  }, []);
  async function loadCache() {
    try {
      const saved = await readRecords();
      if (saved && (!wallet.current || wallet.current === saved.address)) {
        cache.current = saved.events;
        setRows(saved.events);
        setOffline(!wallet.current);
      } else if (saved && wallet.current) {
        await clearRecords();
      }
    } catch {
      Alert.alert(
        "Activity unavailable",
        "Unlock your wallet to refresh your records.",
      );
    }
  }
  async function unlock() {
    if (checking.current) return;
    checking.current = true;
    try {
      if (!(await verifyOwner())) {
        Alert.alert(
          "Unlock unavailable",
          "Use your fingerprint, Face ID or device credential. You can also reset the local app lock and sign back in.",
        );
        return;
      }
      if (!wallet.current) await loadCache();
      lock(false);
    } catch {
      Alert.alert("Could not unlock");
    } finally {
      checking.current = false;
    }
  }
  useEffect(() => {
    refresh();
    Promise.all([enabled("lock"), enabled("alerts")])
      .then(([b, a]) => {
        biometric.current = b;
        setBio(b);
        setAlerts(a);
        lock(b);
      })
      .catch(() => lock(true))
      .finally(() => setReady(true));
    const state = AppState.addEventListener("change", (state) => {
      foreground.current = state === "active";
      cover(!foreground.current);
      if (state === "background" && biometric.current && !checking.current)
        lock(true);
      if (state === "active") refresh();
    });
    return () => state.remove();
  }, []);
  useEffect(() => {
    scroller.current?.scrollTo({ y: 0, animated: false });
  }, [page]);
  function clearView() {
    wallet.current = "";
    observed.current.clear();
    cache.current = [];
    setRows([]);
    setOffline(false);
    setFunds(empty);
    setSession(false);
    show(false);
    busy.current = false;
    pending.current = undefined;
    setCheckout(false);
    linkQueue.current = "";
    attached.current = false;
    setPage("Home");
    fail(false);
  }
  async function erase() {
    await clearRecords();
    observed.current.clear();
    cache.current = [];
    setRows([]);
    setOffline(false);
  }
  async function logout() {
    if (busy.current) {
      Alert.alert("Finish your current wallet action first");
      return;
    }
    if (wallet.current) {
      web.current?.injectJavaScript(navigate("Logout"));
      return;
    }
    clearView();
  }
  async function toggleBio() {
    if (checking.current) return;
    checking.current = true;
    try {
      if (!(await verifyOwner())) {
        Alert.alert(
          "Device lock required",
          "Set up a screen lock in your device settings first.",
        );
        return;
      }
      if (bio) await erase();
      await pref("lock", !bio);
      biometric.current = !bio;
      setBio(!bio);
      if (!bio && wallet.current)
        await cacheRecords(wallet.current, cache.current);
    } catch {
      Alert.alert(
        "Device protection unavailable",
        "Check your security settings and try again.",
      );
    } finally {
      checking.current = false;
    }
  }
  async function toggleAlerts() {
    try {
      if (!alerts && !(await allowAlerts())) {
        Alert.alert("Allow notifications in your phone settings.");
        return;
      }
      await pref("alerts", !alerts);
      setAlerts(!alerts);
    } catch {
      Alert.alert("Notifications unavailable");
    }
  }
  function execute(cmd: Command) {
    web.current?.injectJavaScript(navigate(cmd));
    if (!["Mask", "Unmask", "Logout"].includes(cmd)) {
      heading(cmd === "Sync" ? "Sync notes" : cmd);
      show(true);
    }
  }
  function go(cmd: Command) {
    if (cmd === "Logout") {
      void logout();
      return;
    }
    if (wallet.current) {
      execute(cmd);
      return;
    }
    pending.current = cmd === "Deposit" && page === "Home" ? undefined : cmd;
    heading("Sign in");
    show(true);
    setSession(true);
  }
  function requestInvoice(url: string) {
    if (!validCheckout(url)) return;
    if (busy.current || checkout || linkQueue.current) {
      Alert.alert("Finish the current review first");
      return;
    }
    pending.current = undefined;
    if (attached.current && web.current)
      web.current.injectJavaScript(openCheckout(url));
    else {
      linkQueue.current = url;
      heading("Opening checkout");
      show(true);
      setSession(true);
    }
  }
  useEffect(() => {
    let mounted = true,
      opened = false;
    function handle(url: string | null) {
      if (!mounted || !validCheckout(url)) return;
      opened = true;
      receiveLink(url);
    }
    const sub = Linking.addEventListener("url", (e) => handle(e.url));
    void Linking.getInitialURL()
      .then((url) => {
        if (!opened) handle(url);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
  useEffect(() => {
    if (!incoming || locked || hidden || splash || !ready) return;
    receiveLink("");
    Alert.alert(
      "Open Mintshade checkout?",
      "Review the invoice in this wallet. No funds move when you open a link.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Review",
          onPress: () => {
            if (foreground.current) requestInvoice(incoming);
          },
        },
      ],
    );
  }, [incoming, locked, hidden, splash, ready]);
  function back() {
    if (checkout) {
      web.current?.injectJavaScript(navigate("CloseCheckout"));
      return true;
    }
    linkQueue.current = "";
    if (panel) {
      if (busy.current) {
        Alert.alert("Finish or close the wallet review first.");
        return true;
      }
      show(false);
      pending.current = undefined;
      return true;
    }
    if (!tabs.some((t) => t === page)) {
      setPage("Home");
      return true;
    }
    return false;
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () =>
      locked ? false : back(),
    );
    return () => sub.remove();
  });
  const swipe = React.useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) =>
          Math.abs(g.dx) > 24 && Math.abs(g.dy) < Math.abs(g.dx) * 0.4,
        onPanResponderRelease: (_, g) => {
          if (Math.abs(g.dx) < 55) return;
          setPage((p) => {
            const i = tabs.findIndex((t) => t === p);
            if (i < 0) return p;
            const next = tabs[i + (g.dx < 0 ? 1 : -1)];
            if (next) tick();
            return next || p;
          });
        },
      }),
    [],
  );
  async function onWalletMessage(e: WebViewMessageEvent) {
    const { url, data } = e.nativeEvent;
    if (!allowedPage(url) || data.length > 19 * 1024 * 1024) return;
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object" || msg.channel !== channel) return;
    if (msg.kind === "export") {
      if (
        sharing.current ||
        locked ||
        !foreground.current ||
        (!panel && !checkout)
      )
        return;
      sharing.current = true;
      try {
        await shareExport(msg.data);
      } catch {
        Alert.alert("Unable to save", "Use the secure site for large files.");
      } finally {
        sharing.current = false;
      }
      return;
    }
    if (msg.kind === "ready") {
      attached.current = true;
      const queued = linkQueue.current;
      linkQueue.current = "";
      if (queued) web.current?.injectJavaScript(openCheckout(queued));
      return;
    }
    if (msg.kind === "updateRequired") {
      clearView();
      Alert.alert(
        "Wallet unavailable",
        "Reconnect to load the latest secure workspace.",
      );
      return;
    }
    if (msg.kind === "opened" || msg.kind === "closed") {
      setCheckout(msg.kind === "opened");
      show(false);
      if (msg.kind === "closed") setPage("Home");
      return;
    }
    if (msg.kind === "invalid") {
      show(false);
      Alert.alert(
        "Invalid checkout",
        "Request a fresh link from the merchant.",
      );
      return;
    }
    if (msg.kind === "signedOut") {
      clearView();
      void clearRecords().catch(() => Alert.alert("Unable to clear history"));
      return;
    }
    if (msg.kind === "unavailable") {
      Alert.alert(
        "Wallet busy",
        "Close any review or finish signing in before switching screens.",
      );
      return;
    }
    if (
      msg.kind !== "wallet" ||
      !validAddress(msg.address) ||
      !Array.isArray(msg.rows)
    )
      return;
    // Wait for the initial unlock and book refresh before routing the pending action.
    if (!wallet.current && msg.busy) return;
    const change = wallet.current !== msg.address;
    if (change) {
      wallet.current = msg.address;
      observed.current.clear();
      cache.current = [];
      setOffline(false);
      setRows([]);
      const requested = pending.current;
      pending.current = undefined;
      if (requested && !checkout) execute(requested);
      else {
        show(false);
        setPage("Home");
      }
      if (biometric.current) await loadCache();
      if (wallet.current !== msg.address) return;
    }
    busy.current = !!msg.busy;
    setFunds({
      address: msg.address,
      hidden: !!msg.hidden,
      usdt: amount(msg.usdt),
      gas: amount(msg.gas),
      privateUsd: amount(msg.privateUsd),
    });
    // An open order can be delivered between two checks, with no Submitted event.
    for (const row of msg.rows.slice(0, 50)) {
      if (
        row &&
        typeof row.key === "string" &&
        /^[A-F0-9]{8}$/.test(row.key) &&
        ["Open", "Reserved"].includes(row.status)
      )
        observed.current.add(row.key);
    }
    const entries = msg.rows
      .slice(0, 50)
      .map((r: unknown) => eventRow(r))
      .filter(Boolean) as EventRow[];
    const result = mergeRows(cache.current, entries);
    for (const row of entries) {
      if (
        ["Verified", "Delivered"].includes(row.status) &&
        observed.current.delete(row.key)
      )
        result.notify = true;
    }
    if (JSON.stringify(cache.current) !== JSON.stringify(result.events)) {
      cache.current = result.events;
      setRows(result.events);
      if (biometric.current)
        void cacheRecords(msg.address, result.events).catch(() =>
          Alert.alert("Unable to save offline activity"),
        );
      if (result.notify && alerts) void alertUpdate().catch(() => {});
    }
  }
  function browser() {
    return (
      <WebView
        ref={web}
        source={webSource}
        injectedJavaScript={script}
        onMessage={(e) => void onWalletMessage(e)}
        onShouldStartLoadWithRequest={(req) => {
          if (req.isTopFrame === false)
            return req.url.startsWith("https://") || req.url === "about:blank";
          if (allowedPage(req.url)) return true;
          if (/^https:\/\/bscscan\.com\/tx\/0x[\da-f]{64}$/i.test(req.url))
            Alert.alert(
              "Open BscScan?",
              "This transaction will be visible to the explorer.",
              [
                { text: "Cancel" },
                { text: "Open", onPress: () => void Linking.openURL(req.url) },
              ],
            );
          return false;
        }}
        originWhitelist={["*"]}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        mixedContentMode="never"
        javaScriptCanOpenWindowsAutomatically={false}
        onOpenWindow={() => {}}
        webviewDebuggingEnabled={false}
        thirdPartyCookiesEnabled
        sharedCookiesEnabled={false}
        domStorageEnabled
        startInLoadingState
        onContentProcessDidTerminate={() => fail(true)}
        onRenderProcessGone={() => fail(true)}
        onError={() => fail(true)}
        renderLoading={() => (
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: color.bg, justifyContent: "center" },
            ]}
          >
            <ActivityIndicator color={color.green} />
          </View>
        )}
      />
    );
  }
  if (splash || !ready) return <Intro finish={() => setSplash(false)} />;
  const props = { funds, rate, rows, go, page: setPage };
  const visible = panel || !!checkout;
  const tabsVisible = tabs.some((t) => t === page);
  const reset = () =>
    Alert.alert(
      "Reset app lock?",
      "Clears offline activity and closes the active wallet. Keep your encrypted backup. You will need to sign in again.",
      [
        { text: "Cancel" },
        {
          text: "Reset",
          style: "destructive",
          onPress: async () => {
            try {
              await erase();
              await pref("lock", false);
              clearView();
              biometric.current = false;
              setBio(false);
              lock(false);
            } catch {
              Alert.alert("Reset failed");
            }
          },
        },
      ],
    );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.bg }}>
      <StatusBar style="dark" />
      <View
        style={s.flex}
        accessibilityElementsHidden={locked || hidden}
        importantForAccessibility={
          locked || hidden ? "no-hide-descendants" : "auto"
        }
      >
        <View
          style={[s.spread, { paddingHorizontal: 20, paddingVertical: 11 }]}
        >
          <View style={s.row}>
            {visible || !tabsVisible ? (
              <Tap label="Back" run={back} style={s.icon}>
                <ChevronLeft color={color.ink} />
              </Tap>
            ) : (
              <Mark />
            )}
            <Text style={s.title}>
              {visible
                ? checkout
                  ? "Checkout"
                  : title
                : tabsVisible
                  ? "Mintshade"
                  : label}
            </Text>
          </View>
          {!visible && page !== "Settings" && (
            <Tap
              label="Settings"
              run={() => setPage("Settings")}
              style={[s.icon, { backgroundColor: "white" }]}
            >
              <Settings size={21} color={color.ink} />
            </Tap>
          )}
        </View>
        <View style={s.flex}>
          {!visible && (
            <View style={s.flex} {...swipe.panHandlers}>
              <ScrollView
                ref={scroller}
                contentContainerStyle={s.body}
                showsVerticalScrollIndicator={false}
              >
                {page === "Home" && <Home {...props} />}
                {page === "Payments" && <Payments {...props} />}
                {page === "Earn" && (
                  <Earn funds={funds} rate={rate} go={go} refresh={refresh} />
                )}
                {page === "Scan" && !locked && !hidden && (
                  <Scanner open={requestInvoice} />
                )}
                {page === "Business" && <Business {...props} />}
                {page === "Receive" && funds.address !== "" && (
                  <Receive address={funds.address} />
                )}
                {page === "Activity" && (
                  <>
                    <Text style={s.title}>
                      {offline ? "Saved on this device" : "Recent payments"}
                    </Text>
                    <Text style={s.sub}>
                      Last observed status for up to 50 orders and wallet
                      broadcasts. Dates show when a change was observed. Confirm
                      final settlement in Orders.
                    </Text>
                    <Activity rows={rows} hidden={funds.hidden} />
                    <CTA label="Check orders" run={() => go("Orders")} />
                  </>
                )}
                {page === "Settings" && (
                  <>
                    <Text style={s.headline}>Privacy & security</Text>
                    <Text style={s.sub}>
                      {funds.address && !funds.hidden
                        ? short(funds.address) + " · "
                        : ""}
                      BNB Smart Chain mainnet
                    </Text>
                    <View style={s.panel}>
                      <Row
                        icon={Fingerprint}
                        title="Device lock"
                        hint={
                          bio
                            ? "On · Biometrics or device credential"
                            : "Off · Also enables encrypted offline history"
                        }
                        run={() => void toggleBio()}
                      />
                      <Row
                        icon={Bell}
                        title="Payment alerts"
                        hint={
                          (alerts ? "On" : "Off") +
                          " · Local alerts when observed orders become paid. No amounts."
                        }
                        run={() => void toggleAlerts()}
                      />
                      {bio && (
                        <Row
                          icon={LockKeyhole}
                          title="Lock now"
                          run={() => lock(true)}
                        />
                      )}
                      <Row
                        icon={Trash2}
                        title="Clear recent activity"
                        hint="Leaves wallet records and backups intact"
                        run={() =>
                          Alert.alert(
                            "Clear recent activity?",
                            "Your local list can refill on the next sync.",
                            [
                              { text: "Cancel" },
                              {
                                text: "Clear",
                                onPress: () =>
                                  void erase().catch(() =>
                                    Alert.alert("Could not clear activity"),
                                  ),
                              },
                            ],
                          )
                        }
                      />
                    </View>
                    <View style={s.panel}>
                      <Row
                        icon={KeyRound}
                        title="External wallet"
                        hint="Open Mintshade in MetaMask"
                        run={() =>
                          Alert.alert(
                            "Open MetaMask?",
                            "Use Connect browser wallet in the MetaMask browser. Your current session and payment links stay here.",
                            [
                              { text: "Cancel" },
                              {
                                text: "Open",
                                onPress: () =>
                                  void Linking.openURL(
                                    "metamask://dapp/mintshade.vercel.app/",
                                  ).catch(() =>
                                    Alert.alert(
                                      "Open your wallet browser",
                                      "Visit https://mintshade.vercel.app/ and select Connect browser wallet.",
                                    ),
                                  ),
                              },
                            ],
                          )
                        }
                      />
                      <Row
                        icon={ShieldCheck}
                        title="Privacy Center"
                        run={() => go("Privacy Center")}
                      />
                      <Row
                        icon={KeyRound}
                        title="Backup & recovery"
                        hint="Use your encrypted backup on a new device"
                        run={() => go("Backup & recovery")}
                      />
                      {session && (
                        <Row
                          icon={LogOut}
                          title="Lock & exit"
                          run={() => void logout()}
                        />
                      )}
                    </View>
                    <Text style={s.sub}>
                      Privy sign-in and Privacy Pools operations run on
                      mintshade.vercel.app inside the app. Your device has its
                      own wallet storage. Keep an encrypted backup before
                      uninstalling.
                    </Text>
                  </>
                )}
              </ScrollView>
              {tabsVisible && <Dock page={page} select={setPage} />}
            </View>
          )}
          {session && (
            <View
              pointerEvents={visible ? "auto" : "none"}
              accessibilityElementsHidden={!visible}
              importantForAccessibility={
                visible ? "auto" : "no-hide-descendants"
              }
              style={[StyleSheet.absoluteFill, { opacity: visible ? 1 : 0 }]}
            >
              {browser()}
            </View>
          )}

          {failure && (
            <View
              style={[
                StyleSheet.absoluteFill,
                s.body,
                { backgroundColor: color.bg, justifyContent: "center" },
              ]}
            >
              <Text style={s.title}>Couldn’t reach Mintshade</Text>
              <Text style={s.sub}>
                Check your connection. Verify any pending payment before trying
                again.
              </Text>
              <CTA label="Return to home" run={clearView} />
            </View>
          )}
        </View>
      </View>
      {(locked || hidden) && (
        <View
          style={[
            StyleSheet.absoluteFill,
            s.body,
            { backgroundColor: color.bg, justifyContent: "center" },
          ]}
        >
          <Mark size={64} />
          <Text style={s.headline}>Mintshade</Text>
          {locked && !hidden && (
            <>
              <CTA label="Unlock Mintshade" run={() => void unlock()} />
              <Tap label="Reset lock" run={reset}>
                <Text style={[s.link, { textAlign: "center", padding: 14 }]}>
                  Reset lock and sign out
                </Text>
              </Tap>
            </>
          )}
        </View>
      )}
    </SafeAreaView>
  );
}
