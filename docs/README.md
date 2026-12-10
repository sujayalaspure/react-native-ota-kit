# react-native-ota-kit — Project Overview & Guide

A self-hosted, plug-and-play Over-The-Air (OTA) update framework for React Native (**New Architecture**, `react-native >= 0.76.0`). Built from scratch with no CodePush or Expo Updates dependency — combining an autolinked TurboModule SDK, a release-signing CLI, an example host app, and a frozen backend API contract so any backend team can implement or host the server.

---

## Why We Built This

Mobile releases normally require building a new APK/IPA and waiting on App Store or Google Play review — even for tiny JavaScript bug fixes, copy tweaks, or UI adjustments. Managed OTA platforms (like CodePush before retirement or hosted SaaS solutions) either disappeared, lock you into someone else's cloud, or don't fit internal company infrastructure.

`react-native-ota-kit` solves this cleanly:
1. **Plug-and-play for any React Native app** — autolinked Android & iOS TurboModules (`com.otakit` / `ReactNativeOtaKit.podspec`), plus a 1-line cold-start bundle hook per platform.
2. **Backend-agnostic** — the 4-endpoint HTTP contract ([API_CONTRACT.md](./API_CONTRACT.md) & [openapi.yaml](./openapi.yaml)) is frozen so your backend team can implement it in any stack (Node, Go, Java, Python, S3/CDN, etc.), while `test-server/` provides a lightweight local JSON/disk server for testing this repo.
3. **Zero-trust server security** — the private signing key (`~/.ota/signing-key.pem`) never touches the backend. Every release ZIP is signed offline with ECDSA P-256 (`rn-ota-v2`) and verified natively inside the mobile binary alongside an anti-downgrade `sequence` floor.
4. **Automatic crash protection** — CrashGuard tracks consecutive boot failures natively and automatically rolls back to the previous working bundle (or shipped APK/IPA bundle) before a bad JS update can brick users.

---

## Whole-Project Structure

```
react-native-ota-kit/
├── src/                         # Publishable JS/TS SDK + Codegen TurboModule spec (compiled -> lib/)
├── android/                     # Autolinked Android library (com.otakit)
├── ios/                         # Autolinked iOS pod (ReactNativeOtaKit.podspec)
├── cli/                         # Bundled `ota` CLI (keygen, bundle, publish)
├── react-native.config.js       # Autolinking metadata
├── ReactNativeOtaKit.podspec    # CocoaPods spec
│
├── example/                     # Standalone RN 0.84.0 host app consuming "react-native-ota-kit": "file:.."
├── test-server/                 # Lightweight Express test server (JSON store + ./uploads, no external DB)
└── docs/                        # Architecture, Setup, CLI, and OpenAPI backend contract
```

---

## How It Works — End-to-End Flow

```
Developer / CI            ota CLI              OTA Backend           User's Device
      │                      │                      │                       │
      │── npx ota keygen ───▶│ (offline P-256 key)  │                       │
      │   embed public key   │                      │                       │
      │   in APK / IPA       │                      │                       │
      │                      │                      │                       │
      │── npx ota bundle ───▶│                      │                       │
      │   (Metro + ZIP +     │                      │                       │
      │    SHA-256 manifest) │                      │                       │
      │                      │                      │                       │
      │── npx ota publish ──▶│── POST /v1/releases ▶│                       │
      │   (sign rn-ota-v2)   │  (ZIP + sig + seq)   │                       │
      │                      │                      │                       │
      │                      │                      │◀─ GET /v1/check-update│
      │                      │                      │   (on app mount)      │
      │                      │                      │── { hasUpdate: true }▶│
      │                      │                      │                       │
      │                      │                      │◀─ GET /v1/download/...│
      │                      │                      │── ZIP stream ────────▶│
      │                      │                      │                       │ verify SHA-256
      │                      │                      │                       │ verify ECDSA P-256
      │                      │                      │                       │ check sequence > floor
      │                      │                      │                       │ zip-slip-safe unzip
      │                      │                      │                       │ stage as pending
      │                      │                      │                       │
      │                      │                      │◀─ POST /v1/report ────│ ("installed")
      │                      │                      │                       │
      │                      │                      │  [next cold start]    │
      │                      │                      │    load new bundle ──▶│ ✅
```

### Update Strategies

Configure in `<OtaProvider config={{ ... }}>`:

| Strategy | Behavior |
| --- | --- |
| `BACKGROUND` *(default)* | Downloads silently. New bundle activates on the next cold start. |
| `IMMEDIATE` | Downloads, then immediately restarts/reloads the app into the new bundle. |
| `ON_RESUME` | Downloads and applies automatically when the app returns to the foreground. |

### Rollback & Crash Guard

- **Device-side CrashGuard:** Every cold start increments a persistent native crash counter (`initCrashGuard(3)` in `index.js`). Once `<OtaProvider>` mounts cleanly, `markSuccessfulLaunch()` promotes any pending bundle and resets the counter to `0`. If a broken bundle crashes 3 times before reaching mount, CrashGuard automatically restores the previous bundle (or falls back to the shipped APK/IPA bundle) and restarts.
- **Server-side auto-deactivation:** Backends implementing the contract (like `test-server/`) can track `POST /v1/report` events and auto-deactivate a release when its rollback rate crosses `30%`.

---

## Local Testing in This Repository

### 1. Install dependencies

```bash
yarn bootstrap
# (runs yarn install in root, example/, and test-server/)
```

### 2. Start the lightweight local test server

```bash
yarn test-server
# Starts http://localhost:3000 with JSON persistence (test-server/data/store.json)
```

Verify health:
```bash
curl http://localhost:3000/health
```

### 3. Generate signing keys (first time)

```bash
npx ota keygen
```

Paste the printed public key into:
- `example/android/app/src/main/res/values/strings.xml` (`ota_public_key`)
- `example/ios/RNAppOta/Info.plist` (`OtaPublicKey`)

### 4. Run the example app

**Android:**
```bash
yarn example:android
```

**iOS** (first time — install CocoaPods):
```bash
cd example/ios && bundle install && bundle exec pod install && cd ../..
yarn example:ios
```

### 5. Bundle & publish a test OTA update

```bash
cd example
export OTA_SECRET="local-dev-ota-secret-do-not-use-in-prod"

npx ota bundle --label v1.0.1 --platform android
npx ota publish --label v1.0.1 --platform android
```

| Environment | `serverUrl` in `example/App.tsx` |
| --- | --- |
| Android emulator | `http://10.0.2.2:3000` |
| iOS simulator | `http://localhost:3000` |
| Physical device (same Wi-Fi) | `http://<your-LAN-IP>:3000` |

> Plain `http://` only works in debug builds. Production/release builds require `https://` unless explicitly configured otherwise.

---

## Building a Release APK (`example/`)

To test OTA on a release Android build (where JS is bundled inside the APK rather than served by Metro):

```bash
cd example/android
./gradlew assembleRelease -PallowDebugSigning=true
adb install app/build/outputs/apk/release/app-release.apk
```

For real production apps, configure your release keystore in `~/.gradle/gradle.properties` (`OTA_RELEASE_STORE_FILE`, `OTA_RELEASE_STORE_PASSWORD`, `OTA_RELEASE_KEY_ALIAS`, `OTA_RELEASE_KEY_PASSWORD`) instead of `-PallowDebugSigning=true`.

---

## Debugging

### Optional In-App Update Banner (`<OtaBanner />`)

The library is headless by default, or you can drop in `<OtaBanner />` inside `<OtaProvider>`:

| Status | Color | Default Text |
| --- | --- | --- |
| `CHECKING` | Blue | "Checking for updates…" |
| `UPDATE_AVAILABLE` | Amber | "Update found! Downloading…" |
| `DOWNLOADING` | Amber | "Downloading update…" + progress bar |
| `READY_TO_INSTALL` | Green | "Update ready — restart to apply" + Restart button |
| `INSTALLING` | Purple | "Installing update, restarting…" |
| `ROLLED_BACK` | Red | "Update rolled back" (auto-hides after 5s) |
| `ERROR` | Red | "Update failed: `<reason>`" (auto-hides after 5s) |

### JS Logs (`[OTA]`)

All JS SDK transitions log with `[OTA]`:
```text
[OTA] Status → CHECKING
[OTA] Checking for update — channel: production, platform: android, appVersion: 1.0.0
[OTA] Update available — label: v1.0.1, size: 376.1 KB, mandatory: false
[OTA] Status → DOWNLOADING (v1.0.1)
[OTA] Hash verified OK.
[OTA] Signature verified OK.
[OTA] Bundle extracted — path: .../ota/v1.0.1/index.android.bundle
[OTA] Status → READY_TO_INSTALL
```

### Android Native Logs (`adb logcat -s OTA`)

```bash
adb logcat -s OTA
```
```text
OTA  D  No active OTA bundle — loading from APK asset.
OTA  D  writeBase64File — wrote 385029 bytes to .../update.zip
OTA  D  sha256File — result: eac5894...
OTA  D  verifyRelease — signature OK for v1.0.1
OTA  D  unzipFile — extracted 3 files to .../ota/v1.0.1
OTA  D  Active OTA bundle: .../ota/v1.0.1/index.android.bundle
```

---

## Further Documentation

- [Architecture & Deep Technical Internals](./ARCHITECTURE.md)
- [Security, Signing & Verification](./SECURITY.md)
- [Host App Integration Guide](./SETUP.md)
- [CLI Reference](./CLI.md)
- [Frozen Backend API Contract](./API_CONTRACT.md) & [OpenAPI 3.0 Spec](./openapi.yaml)
