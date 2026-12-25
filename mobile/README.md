# Mintshade on phones

Run `npm ci`, `npm run circuits` and `npm run build` from the repository root with Node 24. Both apps default to bundled assets. The bundled mode supports local walkthroughs. Shared checkout, order tracking and merchant delivery require a running HTTPS service. Both clients keep a separate WebView storage area, so restore an encrypted backup when moving between a browser and the app.

## Android

Use JDK 21, Android platform 35 and Build Tools 35.0.0. Set `ANDROID_HOME` to the SDK folder. Run `npm run android` to generate `build/android/Mintshade-debug.apk`. Install it on a test phone using `adb install -r build/android/Mintshade-debug.apk`, or open the APK from Files. The script uses a development signing key. Keep that key out of release builds and source control.

For a hosted build set a dedicated DNS name at packaging time.

```sh
MINTSHADE_HOST=checkout.example.com npm run android
```

Replace the example with the hostname you control. The app uses the HTTPS root on the standard port. The Android build generates an exact-host App Link filter for `/` and `/index.html` only. Local builds register no web links.

To verify Android App Links, serve `/.well-known/assetlinks.json` directly over HTTPS from that hostname. Use a signing certificate for the installed build. Obtain its SHA-256 fingerprint with `apksigner verify --print-certs`. Keep a test signing identity on a separate test domain.

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "app.mintshade.wallet",
    "sha256_cert_fingerprints": ["YOUR_CERTIFICATE_SHA256"]
  }
}]
```

Check verification using `adb shell pm get-app-links app.mintshade.wallet` on Android 12 or later. Test with a synthetic order. Never paste a real payment link into shell commands or logs.

## iPhone and iPad

Open `mobile/ios/Mintshade.xcodeproj` on a Mac with Xcode 16 or later. Choose a team and bundle identifier, attach a test device and select Run. Archive and sign through Xcode for TestFlight or a device distribution. An Android APK cannot run on iOS.

For HTTPS mode set `AppOrigin.productionHost` in `Mintshade.swift` to the same dedicated DNS name used by the order service. Leave it empty for the bundled client. To open verified links in the app, enable Associated Domains under Signing & Capabilities, add `applinks:checkout.example.com` with your hostname, and publish `/.well-known/apple-app-site-association` on that host. Use your Apple team and app identity.

```json
{
  "applinks": {
    "details": [{
      "appIDs": ["TEAMID.app.mintshade.wallet"],
      "components": [
        {"/": "/", "#": "pay/*"},
        {"/": "/", "#": "shop/*"},
        {"/": "/index.html", "#": "pay/*"},
        {"/": "/index.html", "#": "shop/*"}
      ]
    }]
  }
}
```

## Checkout and recovery

- Serve the web build, circuits, order API and business API at the same HTTPS origin. Use the reverse proxy for the two association files. Serve those files directly as JSON without redirects or authentication. The configured host controls the code loaded by the wallet. Restrict deployments to trusted maintainers.
- A payment link uses the existing encoded `#pay/` fragment. Pass it privately and keep it unchanged. The app rejects incoming links containing credentials, a query before the fragment, a foreign host or a different scheme. Opening an invoice starts no transaction. Link handling still depends on OS verification and the browser's link preferences.
- Configure the web service's Privy app ID, embedded Ethereum wallet, email authentication and allowed HTTPS origin for embedded sign-in. Validate provider support on each target device. Native shells do not inject a browser extension. An external wallet needs a compatible wallet browser.
- Android and iOS route local backup, receipt, ledger and supported attachment downloads to system file pickers. They accept up to 12 MiB per export. Larger exports need the hosted browser. Confirm the file exists, then verify the encrypted JSON and keep the password separately before relying on it. Cancelling the picker produces no saved backup. Plain receipts, ledgers and delivered files may contain sensitive details.
- The app hides its view in the iOS app switcher and sets the Android secure window flag. Neither feature protects files once exported. Use a private location and review any cloud synchronization settings.

## Checks

Run `node --test mobile/android/bridge.test.mjs` with Chromium available at `CHROME_PATH` or `/usr/bin/chromium`. It tests Android manifest selection and the shared JavaScript export code using simulated native channels. It cannot establish device behavior.

Before distribution, test hosted sign-in, cross-device checkout, rejection of an invalid link, export, picker cancellation, backup restoration, backgrounding during checkout, and an offline launch on physical devices. Verify the chosen wallet produces repeatable signatures and the HTTPS origin can reach the required SDK services.
