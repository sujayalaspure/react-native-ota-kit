# react-native-ota-kit — Full System Architecture

## Overview

`react-native-ota-kit` is an autolinked, New-Architecture-only Over-The-Air (OTA) update framework for React Native (`>= 0.76.0`). It delivers cryptographically signed JS bundle and asset updates to mobile devices without going through the App Store or Google Play, as long as the native binary remains unchanged.

The system consists of five parts across this repository (plus any company backend implementing the frozen API contract):

| Component | Language | Location | Role |
| --- | --- | --- | --- |
| **OTA SDK (JS/TS)** | TypeScript | `src/` (`lib/` built) | Update check, download, state machine, CrashGuard, `OtaProvider`, `useOtaUpdate`, optional `OtaBanner`, Codegen spec |
| **Native Android** | Kotlin | `android/` (`com.otakit`) | Autolinked `BaseReactPackage` TurboModule, `SharedPreferences` bundle state, ECDSA P-256 verifier, `ZipInputStream` extractor, `AlarmManager` restart |
| **Native iOS** | ObjC++ + Swift | `ios/` (`ReactNativeOtaKit.podspec`) | Autolinked `RCTTurboModule`, `UserDefaults` bundle state, `CryptoKit` P-256 verifier, `Compression` ZIP extractor, in-process reload |
| **OTA CLI (`ota`)** | TypeScript (Node) | `cli/` (`cli/dist/`) | `keygen`, `bundle`, and signed `publish` commands |
| **Example Host App** | React Native 0.84 | `example/` | Minimal RN New Architecture app proving plug-and-play autolinking |
| **Local Test Server** | TypeScript (Express) | `test-server/` | Lightweight JSON + local-disk test server implementing the frozen 4-endpoint contract |

---

## High-Level Architecture Diagram

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                        Developer / CI Environment                            │
│                                                                              │
│  ┌──────────────────────┐    sign rn-ota-v2     ┌─────────────────────────┐  │
│  │  ota CLI (cli/)      │ ────────────────────▶ │  OTA Backend Server     │  │
│  │  • ota keygen        │  POST /v1/releases    │  (Frozen 4-endpoint API │  │
│  │  • ota bundle        │  (ZIP + sig + seq)    │   contract; test-server │  │
│  │  • ota publish       │                       │   for local dev)        │  │
│  └──────────────────────┘                       └────────────┬────────────┘  │
└──────────────────────────────────────────────────────────────┼───────────────┘
                                                               │ HTTPS
                            ┌──────────────────────────────────┴──────────────────────────────────┐
                            │                                                                     │
             ┌──────────────▼──────────────┐                                       ┌──────────────▼──────────────┐
             │       Android Device        │                                       │         iOS Device          │
             │                             │                                       │                             │
             │  ┌───────────────────────┐  │                                       │  ┌───────────────────────┐  │
             │  │ Host App              │  │                                       │  │ Host App              │  │
             │  │  MainApplication.kt   │  │                                       │  │  AppDelegate.swift    │  │
             │  │  R.string.ota_public_ │  │                                       │  │  Info.plist          │  │
             │  │  key                  │  │                                       │  │  OtaPublicKey         │  │
             │  └──────────┬────────────┘  │                                       │  └──────────┬────────────┘  │
             │             │ 1-line hook   │                                       │             │ 1-line hook   │
             │  ┌──────────▼────────────┐  │                                       │  ┌──────────▼────────────┐  │
             │  │ Native Module         │  │                                       │  │ Native Module         │  │
             │  │ (com.otakit)          │  │                                       │  │ (ReactNativeOtaKit)   │  │
             │  │  OtaBundleManager.kt  │  │                                       │  │  OtaBundleManager     │  │
             │  │  OtaUpdateModule.kt   │  │                                       │  │  OtaUpdateModule.mm   │  │
             │  │  OtaUpdatePackage.kt  │  │                                       │  │  OtaSecurity.swift    │  │
             │  └──────────┬────────────┘  │                                       │  └──────────┬────────────┘  │
             │             │ JSI TurboModule (RNOtaKitSpec)                        │             │               │
             │  ┌──────────▼───────────────────────────────────────────────────────▼──────────┐  │
             │  │                              JS Layer (src/ -> lib/)                        │  │
             │  │   NativeOtaUpdateModule.ts  •  OtaClient.ts  •  OtaStorage.ts               │  │
             │  │   crashGuard.ts             •  OtaUpdater.tsx (OtaProvider / useOtaUpdate)  │  │
             │  │   OtaBanner.tsx (optional drop-in UI)                                       │  │
             │  └─────────────────────────────────────────────────────────────────────────────┘  │
             └───────────────────────────────────────────────────────────────────────────────────┘
```

---

## Component Breakdown

### 1. OTA CLI (`cli/`)
- **`ota keygen`**: Generates an ECDSA P-256 (`prime256v1`) keypair into `~/.ota/signing-key.pem` (`0600`) and prints the base64 SPKI DER public key for embedding into Android (`strings.xml`) and iOS (`Info.plist`).
- **`ota bundle`**: Runs `react-native bundle` from `process.cwd()` (or `--root`), writes `metadata.json`, zips the bundle + `assets/`, computes SHA-256, and writes `<label>-<platform>.manifest.json`.
- **`ota publish`**: Reads `ota.config.json`, signs the `rn-ota-v2` payload with the offline private key, and uploads the ZIP + `signature` + `sequence` via Node's native `fetch` / `FormData` / `File` to `POST /v1/releases` with `x-ota-secret`.

### 2. Backend Contract & Local Test Server (`test-server/`)
- **Frozen 4-endpoint contract** ([openapi.yaml](./openapi.yaml)):
  - `GET /v1/check-update` — compares release recency (`created_at > currentLabel.created_at`), filters by `channel`, `platform`, and `appVersion` semver range.
  - `GET /v1/download/:fileName` — streams ZIP or 302-redirects to CDN/bucket.
  - `POST /v1/report` — records `'installed' | 'rollback' | 'failed'` and auto-deactivates releases if rollback rate reaches 30%.
  - `GET / POST / DELETE /v1/releases` — admin/CLI release management (`x-ota-secret`).
- **`test-server/`**: Minimal Express + JSON file (`data/store.json`) + local disk (`./uploads`) implementation strictly for local testing without Postgres or external services.

### 3. OTA SDK — JS Layer (`src/`)
Compiled via `react-native-builder-bob` into `lib/commonjs`, `lib/module`, and `lib/typescript`.

| File | Role |
| --- | --- |
| `NativeOtaUpdateModule.ts` | RN New Architecture Codegen `TurboModule` spec (`RNOtaKitSpec`) |
| `OtaNativeModule.ts` | Safe proxy over `TurboModuleRegistry.get('OtaUpdateModule')` with fail-closed stub |
| `OtaClient.ts` | HTTP update check, `arrayBuffer()` download, SHA-256 + ECDSA verification, extraction, staging, rollback, reporting |
| `OtaStorage.ts` | Reads/writes active, pending, and previous bundle paths via native storage; derives labels from path segments |
| `crashGuard.ts` | `initCrashGuard(threshold)` before `registerComponent` + `markSuccessfulLaunch()` after root mount |
| `OtaUpdater.tsx` | Headless `<OtaProvider>` (auto-marks launch successful by default) + `useOtaUpdate()` hook + `AppState` `ON_RESUME` listener |
| `OtaBanner.tsx` | Optional animated top status banner using `useOtaUpdate()` |
| `utils/versionRange.ts` | Fail-closed semver comparator evaluator matching `cli/src/signing.ts` |
| `utils/fileUtils.ts` | Wrappers for `getOrCreateOtaDir`, `sha256File`, `unzipFile` |

### 4. Native Layer — Android vs iOS

| Aspect | Android (`com.otakit`) | iOS (`ReactNativeOtaKit`) |
| --- | --- | --- |
| Autolinking | `react-native.config.js` + `BaseReactPackage` | `ReactNativeOtaKit.podspec` (`install_modules_dependencies`) |
| Codegen Spec | `NativeOtaUpdateModuleSpec` (generated Java class) | `NativeOtaUpdateModuleSpec` (`RNOtaKitSpec.h` ObjC++ protocol) |
| Bundle manager | `OtaBundleManager` Kotlin `object` | `OtaBundleManager` `@objc` Swift singleton |
| Persistent storage | `SharedPreferences` (`ota_prefs`) | `UserDefaults.standard` |
| Persistent keys | `ota_active_bundle_path`, `ota_pending_bundle_path`, `ota_previous_bundle_path`, `ota_crash_count`, `ota_min_sequence` | Same keys |
| Bundle selection point | `MainApplication.kt` → `OtaBundleManager.getActiveBundlePath(this)` | `AppDelegate.swift` → `OtaBundleManager.shared.activeBundleURL` |
| Debug bundle | Metro dev server (unchanged) | `RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")` |
| Release fallback | `jsBundleFilePath = null` → `assets://index.android.bundle` | `Bundle.main.url(forResource: "main", withExtension: "jsbundle")` |
| Public key lookup | `resources.getIdentifier("ota_public_key", "string", packageName)` | `Bundle.main.object(forInfoDictionaryKey: "OtaPublicKey")` |
| Signature check | `SHA256withECDSA` (`java.security`) | `CryptoKit` `P256.Signing.PublicKey` |
| File write | Base64 decode → `FileOutputStream` | Base64 decode → atomic `Data.write(to:)` |
| SHA-256 | `MessageDigest("SHA-256")` | `CryptoKit` `SHA256.hash(data:)` |
| ZIP extraction | `ZipInputStream` with canonical path zip-slip guard | `OtaZipExtractor` (`Compression` framework) with path, symlink, and zip-bomb caps |
| Restart mechanism | `AlarmManager` 300ms relaunch + `Process.killProcess()` | `RCTTriggerReloadCommandListeners(@"OTA Update")` in-process JS reload |
| On-device bundle dir | `<filesDir>/ota/<label>/` | `<Application Support>/ota/<label>/` (excluded from iCloud backups) |

---

## Detailed Data Flows

### A. Publishing & Signing an Update

```
Developer edits JS / assets
        │
        ▼
npx ota bundle --label v1.0.2 --platform android|ios
        │
        ▼  Metro bundler (from process.cwd())
index.android.bundle / main.jsbundle + assets/ + metadata.json
        │
        ▼  archiver + SHA-256
ota-output/v1.0.2-android.zip + v1.0.2-android.manifest.json
        │
        ▼
npx ota publish --label v1.0.2 --platform android|ios
        │
        ▼  offline ECDSA P-256 signature over:
        │  rn-ota-v2\n<label>\n<platform>\n<channel>\n<sequence>\n<appVersionRange>\n<sha256>
        │
        ▼  POST /v1/releases (multipart/form-data, x-ota-secret)
OTA Backend → stores ZIP, signature, sequence, hash, metadata
```

---

### B. Cold Start — Native Bundle Selection

#### Android (Kotlin — runs before JS)

```
App process starts
        │
        ▼
MainApplication.reactHost (lazy)
        │
        ▼
OtaBundleManager.getActiveBundlePath(this)   // lazy-inits SharedPreferences
        │
        ├── file exists on disk? → getDefaultReactHost(jsBundleFilePath = path)
        │                          React Native loads OTA bundle ✅
        │
        └── null or missing?     → getDefaultReactHost(jsBundleFilePath = null)
                                   React Native loads APK asset ✅
```

#### iOS (Swift — runs before JS)

```
App launches
        │
        ▼
AppDelegate → RCTReactNativeFactory.startReactNative(...)
        │
        ▼
ReactNativeDelegate.bundleURL()
        │
        ├── DEBUG   → RCTBundleURLProvider → Metro dev server URL
        │
        └── RELEASE → OtaBundleManager.shared.activeBundleURL
                        │
                        ├── URL on disk? → return otaURL (.../ota/v1.0.2/main.jsbundle) ✅
                        │
                        └── nil/missing → Bundle.main.url(forResource: "main", withExtension: "jsbundle") ✅
```

---

### C. Crash Guard — Startup Safety & Auto-Rollback

Runs in `index.js` **before** `AppRegistry.registerComponent`:

```
JS starts
        │
        ▼
initCrashGuard(threshold = 3)
        │
        ▼
OtaNativeModule.incrementCrashCount()
  Android → SharedPreferences  |  iOS → UserDefaults
        │
        ▼
count >= threshold (3)?
        │
        ├── YES → otaStorage.rollback() + resetCrashCount() + restartApp()
        │           Android: AlarmManager → Process.killProcess() (full cold restart)
        │           iOS:     RCTTriggerReloadCommandListeners      (in-process reload)
        │
        └── NO  → continue app startup
                   │
                   ▼
             <OtaProvider> mounts (autoMarkLaunched = true)
                   │
                   ▼
             markSuccessfulLaunch()
                   ├─ pendingBundlePath exists?
                   │    ├─ YES → activatePending()
                   │    │        (old active → previous, pending → active, clear pending)
                   │    └─ NO  → keep current active
                   └─ resetCrashCount() → 0
```

---

### D. Checking, Verifying & Staging an Update

```
OtaProvider mounts (or checkForUpdate() called)
        │
        ▼
GET /v1/check-update?appVersion=1.0.0&currentLabel=v1.0.1&platform=android|ios&channel=production
        │
        ├── { hasUpdate: false } → status = UP_TO_DATE
        │
        └── { hasUpdate: true, release }
              │
              ▼  Pre-download client validation
              │  • label matches ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
              │  • sequence is positive safe integer
              │  • satisfiesAppVersionRange(config.appVersion, release.minAppVersion)
              │
              ▼  status = DOWNLOADING
              │  fetch(release.downloadUrl) → resp.arrayBuffer()
              │  (OtaConfig.headers sent ONLY if downloadUrl matches serverUrl origin)
              │
              ▼  writeBase64File(zipPath, base64)
              │  Android: FileOutputStream | iOS: Data.write(to:)
              │
              ▼  verifyHash(zipPath, release.hash)
              │
              ▼  verifyRelease(zipPath, label, channel, sequence, minAppVersion, signature)
              │    • Fail-closed if host public key missing/empty
              │    • Fail-closed if signature missing or invalid ECDSA P-256
              │    • Fail-closed if sequence <= minSequence (anti-downgrade)
              │
              ▼  unzipFile(zipPath, otaDir)
              │    • Zip-slip & symlink & size-cap checks on every entry
              │
              ▼  setPending(label, bundlePath) + commitSequence(sequence)
              │
              └── BACKGROUND / ON_RESUME → status = READY_TO_INSTALL
                  IMMEDIATE              → status = INSTALLING → restartApp()
```

---

### E. SDK Status State Machine (`useOtaUpdate().status`)

```
┌──────┐
│ IDLE │
└──┬───┘
   │ checkForUpdate()
   ▼
┌──────────┐
│ CHECKING │
└────┬─────┘
     ├──── no update ────► ┌────────────┐
     │                     │ UP_TO_DATE │
     │                     └────────────┘
     ├──── error ────────► ┌───────┐
     │                     │ ERROR │
     │                     └───────┘
     ▼ update found
┌──────────────────┐
│ UPDATE_AVAILABLE │ (auto-downloads for BACKGROUND / IMMEDIATE)
└────────┬─────────┘
         │
         ▼
┌─────────────┐  progress 0..100
│ DOWNLOADING │
└──────┬──────┘
       ├── error ──────────────────────────► ERROR
       ├── IMMEDIATE ──────────────────────► INSTALLING ──► restartApp()
       └── BACKGROUND / ON_RESUME ─────────► READY_TO_INSTALL
                                                 │
                                                 ├─ applyNow() / ON_RESUME / next cold start
                                                 ▼
                                            crash × threshold ──► ROLLED_BACK
```

---

## Storage Layers

| Data | Android | iOS | Notes |
| --- | --- | --- | --- |
| Active bundle path | `SharedPreferences` (`ota_prefs`) | `UserDefaults.standard` | Read natively before JS boots |
| Pending bundle path | `SharedPreferences` (`ota_prefs`) | `UserDefaults.standard` | Promoted to active on `markSuccessfulLaunch()` |
| Previous bundle path | `SharedPreferences` (`ota_prefs`) | `UserDefaults.standard` | Rollback target |
| Crash counter | `SharedPreferences` (`ota_prefs`) | `UserDefaults.standard` | Incremented in `index.js`, reset on healthy mount |
| Anti-downgrade floor | `SharedPreferences` (`ota_prefs`) | `UserDefaults.standard` | `ota_min_sequence`, monotonic (`commitSequence`) |
| Bundle ZIP & extracted files | `<filesDir>/ota/<label>/` | `<Application Support>/ota/<label>/` | Excluded from iCloud/Finder backups on iOS |
| Active label | JS memory (`OtaStorage`) | JS memory (`OtaStorage`) | Derived from parent folder name (`.../ota/<label>/...`) |

---

## Key Technical Design Decisions

### Why `SharedPreferences` (Android) / `UserDefaults` (iOS) instead of AsyncStorage?
Native startup (`MainApplication.reactHost` / `AppDelegate.bundleURL()`) must choose which JS bundle file to load **before** the JavaScript engine initializes. `SharedPreferences` and `UserDefaults` are synchronous, zero-dependency, and immediately readable at native process launch.

### Why `arrayBuffer()` instead of `ReadableStream`?
Hermes on React Native does not expose `Response.body` as a Web `ReadableStream` / `getReader()`. `resp.arrayBuffer()` is reliably supported across both Android and iOS Hermes runtimes.

### Why derive release labels from directory paths?
Native storage stores only validated file paths (`.../ota/<label>/index.android.bundle`). Deriving the label from the path keeps the native schema minimal and avoids out-of-sync native/JS metadata.

### Why `created_at` comparison on the server instead of `label !=`?
String labels are not reliably sortable (e.g. `"v1.0.10"` < `"v1.0.9"` lexicographically). Comparing publication timestamps (`created_at`) ensures devices only receive releases published *after* their running label, while the device's signed `sequence` floor prevents replay/downgrade even if the server misbehaves.

### Why `AlarmManager` on Android vs `RCTTriggerReloadCommandListeners` on iOS?
- **Android** evaluates `jsBundleFilePath` once when `ReactHost` initializes; applying a new bundle requires scheduling a 300ms relaunch via `AlarmManager` and terminating the current process (`Process.killProcess`).
- **iOS** App Store review guidelines forbid calling `exit(0)`. Calling `RCTTriggerReloadCommandListeners(@"OTA Update")` reloads the React Native runtime in-place, which re-invokes `ReactNativeDelegate.bundleURL()` and picks up the new OTA `URL`.

### Why offline ECDSA P-256 signing (`rn-ota-v2`) + `sequence` floor?
Separating code signing from bundle hosting means a compromised OTA server, S3 bucket, or leaked `OTA_SECRET` **cannot** ship unauthorized JS to devices or roll devices back to an older vulnerable bundle. Every update must pass SHA-256 verification, ECDSA P-256 signature verification against the binary's compiled public key, `sequence > minSequence`, `appVersion` range satisfaction, and zip-slip / symlink extraction checks.

### Why origin-scoped `OtaConfig.headers`?
`OtaClient` sends configured auth headers to `serverUrl` (`/v1/check-update`, `/v1/report`), and forwards them to `downloadUrl` **only when scheme and host match `serverUrl`**. If `downloadUrl` points to a third-party CDN or presigned S3/GCS URL, custom auth headers are automatically withheld so credentials never leak to third-party origins.

---

## Further Reading

- [Security, Signing & Verification](./SECURITY.md)
- [Host App Integration Guide](./SETUP.md)
- [Frozen Backend API Contract](./API_CONTRACT.md) & [OpenAPI 3.0 Spec](./openapi.yaml)
