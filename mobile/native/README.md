# Mintshade Mobile

A React Native and Expo client for Android and iOS. The app ID on both platforms is `app.mintshade.mobile`. It installs separately from the original Android shell. The website has its own build and dependencies.

## Running the app

Use Node 24 and npm in this directory.

```sh
npm ci
npm run typecheck
npm test
npx expo prebuild --no-install
```

- For Android, install JDK 17, Android SDK 35, Build Tools 35.0.0, NDK 27.1.12297006 and CMake 3.22.1. Set ANDROID_HOME and run `npm run android` with an emulator or authorized test phone connected.
- For iOS, use a Mac with Xcode, CocoaPods and an iOS simulator or development signing team. Run `npx pod-install` and `npm run ios`. For a phone, open the generated workspace and configure its signing team.
- Native projects are generated from app.json and the lockfile. Avoid hand-editing generated directories. The current app uses Expo SDK 53 and the React Native legacy architecture.
- To validate both production JavaScript bundles, run `npx expo export --platform android --platform ios`.

### Android device test

Set MINTSHADE_ANDROID_KEYSTORE to the absolute path of a private test keystore outside the repository. Supply MINTSHADE_STORE_PASSWORD, MINTSHADE_KEY_ALIAS and MINTSHADE_KEY_PASSWORD through the build environment. From the generated android directory, build a standalone test APK for both 64-bit and 32-bit ARM phones.

```sh
NODE_ENV=production ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
adb install -r app/build/outputs/apk/release/app-release.apk
```

The release build is unsigned if no keystore is specified. Use a private, stable test keystore for repeat installation. Never use the template key or this test build for store distribution. Configure an upload key and store signing separately for production. Back up the wallet before removing any installed copy. Uninstalling clears local records.

## Boundaries and data

Home, Payments, Scan, Earn, Business, Settings, recent activity, the receive QR and the animated introduction use native views. Swipe between the main tabs or use the bottom navigation. Earn uses public BNB Chain reads to estimate the variable Aave rate and share price. This request sends no wallet address. A current quote inside the wallet is required before spending.

The authenticated workspace uses the existing HTTPS Privy email and embedded wallet session on [mintshade.vercel.app](https://mintshade.vercel.app) inside a WebView. It requires internet access. Privacy Pools v2 runs in that session, including proof preparation, sync, review and signing. Scanned, pasted and tapped payment links use the same WebView and active wallet. Settings → External wallet opens the website in MetaMask in a separate session. The mobile app does not inject a wallet, process an OTP, hold a Privy app secret or authorize payment on scan. Keep this web origin trusted. A deployment there can change the financial workflows.

The wallet publishes structured account and order updates to the app. Hidden balances are omitted. It can open tools, request a note sync, toggle masking and sign out. It has no command that signs or confirms a transaction. Test the adapter whenever the website changes. The native balance and activity views are informational. Use the current wallet review and verified order state for settlement. A public receive QR exposes the public wallet address. Camera scanning accepts HTTPS Mintshade payment fragments only.

- Enabling device lock also enables an offline cache of up to 50 observed order updates and transaction broadcasts. The app uses device SecureStore for a random key and AES-GCM for the cache file. Dates are observation times. A broadcast alone does not establish finality. The list is incomplete when the app has not seen the relevant wallet or Orders screen.
- Device lock gates the app UI after backgrounding. The OS handles biometrics and device credentials. Anyone who knows the phone passcode can unlock the app. Signing out, resetting the lock or disabling it clears cached activity. A locked user can reset the local lock, discarding offline history and closing the session. Back up encrypted merchant and wallet records separately.
- Payment alerts are opt-in local notifications when the app observes a payment status change in Orders. No server push service is configured. Closed apps cannot monitor payment status. Notification text omits amounts and identities.
- App exports use the system share sheet. Check the destination file before relying on it. Exported files are outside the app lock. Mobile WebView data is separate from Chrome and the previous shell. Restore the latest encrypted backup with the matching wallet when needed.

## Android App Links

The domain serves the signing certificate fingerprint at /.well-known/assetlinks.json. Update the association for each trusted signing identity, including Play App Signing when applicable. Android matches the root and /index.html paths. The app validates the payment fragment and asks before opening a checkout. Browser preferences and the sending app can affect link handling. On Android 12 or later, use `adb shell pm get-app-links app.mintshade.mobile` to check verification on a device.

From the repository root, run `node tests/mobile-session.mjs` to exercise the production wallet in a browser with a simulated native bridge, disposable signer and fixture invoice. This does not test phone hardware or actual Privy OTP delivery.

## No-spend physical test

1. Open the app on Wi-Fi. Check the launch animation, five tabs, swipe gestures and haptics. Use a fresh unfunded test account.
2. Sign in by email. Compare the wallet address to the same test account on the web. Close payment and registration reviews without approving.
3. Open Earn, switch between deposit and redemption and check the rate refresh. Test masking and small screens.
4. Check denial and approval of camera permission. Reject a foreign QR and review a test Mintshade checkout. Tap the same link from another app while signed in. Check the Review prompt, wallet continuity and Back. Close before payment.
5. Check invoice drafts, Orders, device exports and cancellation. Verify a saved backup from Recovery.
6. Enable device lock, background the app and test biometrics, passcode fallback, cancellation and offline startup. Verify recent observations and check that signing out clears them.
7. Verify local alerts using test event fixtures. Never pay twice when a status update is delayed.
