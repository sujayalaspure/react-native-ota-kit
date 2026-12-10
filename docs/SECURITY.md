# Security & Verification Architecture

`react-native-ota-kit` follows a **zero-trust server** security model: the OTA backend and storage bucket are treated as **untrusted** for code integrity. Even if the server database, storage bucket, or `OTA_SECRET` is compromised, an attacker cannot ship unauthorized JavaScript to devices or roll devices back to an older vulnerable release.

---

## Threat Model & Guarantees

| Threat | Mitigation | Enforcement Layer |
| --- | --- | --- |
| Tampered or unsigned bundle served by compromised server/CDN | Offline ECDSA P-256 signature (`rn-ota-v2`) verified against compiled-in public key (fail-closed) | Native (`OtaUpdateModule.kt` / `OtaSecurity.swift`) |
| Replaying an older signed bundle with a known bug (downgrade attack) | Monotonic `sequence` floor (`ota_min_sequence`) persisted on device | Native (`OtaBundleManager`) |
| Swapping an Android bundle onto iOS or staging bundle onto production | Platform & channel are bound inside the signed payload; native checks its own OS | Native + CLI (`signing.ts`) |
| Shipping a JS bundle meant for a different native app version | Signed `appVersionRange` checked fail-closed against `config.appVersion` | JS (`versionRange.ts`) + Native |
| Zip-slip path traversal / symlink overwrite / zip bombs | Canonical path prefix check, symlink check, and size caps during extraction | Native (`ZipInputStream` / `OtaZipExtractor`) |
| Leaking `OtaConfig.headers` auth tokens to third-party CDNs / S3 | `isSameOrigin()` restricts headers strictly to `serverUrl`'s scheme + host | JS (`OtaClient.ts`) |
| Crash-looping update bricking the app | Native crash counter triggers automatic rollback after `crashThreshold` (default `3`) | Native + JS (`crashGuard.ts`) |
| iCloud/Finder backup bundle tampering on iOS | `<Application Support>/ota/` sets `isExcludedFromBackup = true` | Native (`OtaBundleManager.swift`) |

---

## 1. Keypair Management (`ota keygen`)

Every app has an **ECDSA P-256 (`prime256v1`)** keypair generated locally via `npx ota keygen`:

- **Private signing key:**
  - Stored on the publisher/CI machine at `~/.ota/signing-key.pem` (override with `OTA_SIGNING_KEY_PATH`).
  - Written in PKCS#8 PEM format with directory mode `0700` and file mode `0600`.
  - **Never** commit it to git and **never** upload it to the OTA server.
- **Public verification key:**
  - Exported as a base64 SPKI DER string (`publicKeyBase64()`).
  - Compiled directly into the native app binary:
    - **Android:** `android/app/src/main/res/values/strings.xml` → `<string name="ota_public_key" translatable="false">...</string>`
      Looked up dynamically on the host app's package via `resources.getIdentifier("ota_public_key", "string", reactApplicationContext.packageName)`.
    - **iOS:** `ios/<YourApp>/Info.plist` → `<key>OtaPublicKey</key><string>...</string>`
      Read via `Bundle.main.object(forInfoDictionaryKey: "OtaPublicKey")`.
  - **Fail-closed default:** If the public key is empty, missing, or malformed, both Android and iOS reject every OTA update.

---

## 2. Release Signing Format (`rn-ota-v2`)

When you run `npx ota publish`, [cli/src/commands/publish.ts](../cli/src/commands/publish.ts) hashes the exact ZIP bytes on disk and signs a newline-separated UTF-8 payload ([cli/src/signing.ts](../cli/src/signing.ts)) using ECDSA P-256 / SHA-256 (`dsaEncoding: 'der'`, base64-encoded):

```text
rn-ota-v2
<label>
<platform>
<channel>
<sequence>
<appVersionRange>
<sha256 hex>
```

### Field Constraints & Purpose

| Field | Format / Validation | Why It Is Signed |
| --- | --- | --- |
| `label` | `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` | Prevents directory traversal (`../`) and label spoofing |
| `platform` | `android` \| `ios` | Native verifier hardcodes its own OS (`android` in Kotlin, `ios` in Swift) |
| `channel` | `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` | Prevents serving a `staging` release to `production` devices |
| `sequence` | Positive safe integer (`1..9007199254740991`) | Prevents replay/downgrade to older signed releases |
| `appVersionRange` | `*` or space-separated comparators (`>=`, `<=`, `>`, `<`, `=`) + `MAJOR.MINOR.PATCH` | Prevents incompatible JS bundles running on older/newer native binaries |
| `sha256 hex` | 64-char lowercase hex digest of the ZIP file | Computed directly by native code from the downloaded ZIP on disk |

---

## 3. Anti-Downgrade Protection (`sequence` & `ota_min_sequence`)

### What `sequence` Is
`sequence` is a monotonically increasing positive safe integer attached to every release:
- In `POST /v1/releases` (`multipart/form-data`), the CLI sends `sequence` as a positive integer string (`^[1-9]\d{0,15}$`), defaulting to `Date.now()` (or `--sequence <n>`).
- In `GET /v1/check-update`, the backend returns `release.sequence` as a JSON integer (`BIGINT` / 64-bit safe integer) verbatim without altering it.

### How Devices Enforce It
1. Both platforms persist `ota_min_sequence` natively (`SharedPreferences` `ota_prefs` on Android; `UserDefaults.standard` on iOS), starting at `0`.
2. During `verifyRelease(...)`, native code checks `sequence > minSequence`. If `sequence <= minSequence`, verification throws and refuses the update.
3. Once a verified release is staged in `applyUpdate()`, JS calls `OtaNativeModule.commitSequence(release.sequence)`, which atomically raises `ota_min_sequence` (and never lowers it).

> **Operational note for rollbacks:** Because devices refuse any `sequence <= ota_min_sequence`, you cannot roll back by re-activating an old release record on the server. Instead, publish the known-good JS code again under a new label with `ota publish` — it receives a new, higher `sequence`.

---

## 4. End-to-End Device Verification Pipeline

When `OtaClient.downloadRelease()` receives a release from `GET /v1/check-update`, it runs these checks **in order**:

```text
1. Pre-download JS validation (OtaClient.ts)
   ├── release.label matches LABEL_RE
   ├── release.sequence is a finite positive safe integer
   └── satisfiesAppVersionRange(config.appVersion, release.minAppVersion) is true

2. Download (OtaClient.ts)
   ├── fetch(release.downloadUrl)
   │     (OtaConfig.headers sent ONLY if isSameOrigin(downloadUrl, serverUrl))
   └── writeBase64File(zipPath, base64)

3. Integrity & Authenticity (Native)
   ├── verifyHash(zipPath, release.hash)
   └── OtaNativeModule.verifyRelease(zipPath, label, channel, sequence, minAppVersion, signature)
         ├── Host public key present & valid P-256 SPKI DER
         ├── signature present & valid DER ECDSA
         ├── label, channel, appVersionRange pass strict regexes
         ├── sequence > ota_min_sequence
         ├── Recompute SHA-256 of zipPath directly in native code
         └── Verify P-256 signature over `rn-ota-v2\n...`
   └── JS confirms returned signedHash === release.hash

4. Safe Extraction (Native)
   ├── Android: ZipInputStream canonical path prefix check
   └── iOS: OtaZipExtractor path, symlink, encrypted/ZIP64, and size-cap checks

5. Stage & Lock Floor
   ├── setPending(label, bundlePath)
   └── commitSequence(sequence)
```

---

## 5. ZIP Extraction Hardening

Because an unpatched ZIP extractor can overwrite arbitrary app files via `../` entries, both platforms enforce strict extraction guards before writing files:

- **Android (`OtaUpdateModule.kt`):**
  - Resolves `outFile.canonicalPath` and verifies `outFile.canonicalPath.startsWith(destCanonical + File.separator)` on every entry (rejects zip-slip).
- **iOS (`OtaZipExtractor` in `OtaSecurity.swift`):**
  - Pure-Swift extractor using Apple's `Compression` framework (no external binary).
  - Rejects encrypted entries and ZIP64 archives.
  - Enforces decompression caps against zip bombs: `maxEntrySize = 200 MiB`, `maxTotalSize = 500 MiB`.
  - Rejects empty names, leading `/`, `\`, NUL bytes, `.` or `..` path components, and any standardized path escaping `destDir`.
  - Refuses to overwrite pre-existing symlinks.
  - Stores extracted bundles in `<Application Support>/ota/<label>/` with `isExcludedFromBackup = true`.

---

## 6. Network, Auth Headers & Binary Security

- **Origin-scoped `OtaConfig.headers`:** Custom auth headers configured in `OtaConfig.headers` are sent to `serverUrl` (`/v1/check-update`, `/v1/report`), and forwarded to `downloadUrl` **only if `isSameOrigin(downloadUrl, serverUrl)` is true** (matching scheme and host). Redirecting or pointing `downloadUrl` to a separate CDN or presigned S3/GCS bucket never leaks API auth headers.
- **No `OTA_SECRET` in config files:** `ota publish` reads `OTA_SECRET` strictly from the environment (never `ota.config.json`), and servers compare it using timing-safe SHA-256 digest checks (`crypto.timingSafeEqual`).
- **HTTPS in release builds:** Production builds must serve OTA endpoints and bundle URLs over `https://` (`usesCleartextTraffic = "false"` on Android release; `NSAllowsArbitraryLoads = false` on iOS).
- **Release APK signing:** Never ship production Android builds signed with the public `debug.keystore`; configure your private release keystore in `~/.gradle/gradle.properties` (`OTA_RELEASE_STORE_FILE`, etc.).

---

## 7. CrashGuard & Automated Rollback

- `initCrashGuard(threshold)` runs in `index.js` **before** `AppRegistry.registerComponent`, incrementing `ota_crash_count` in native storage on every cold start.
- If a newly activated bundle crashes `threshold` consecutive times (default `3`) before `<OtaProvider>` mounts and runs `markSuccessfulLaunch()`, CrashGuard calls `otaStorage.rollback()`, resets the counter, and restarts/reloads into `previousBundlePath` (or the shipped APK/IPA bundle if none exists).
- Backends implementing `POST /v1/report` can monitor rollback rates and automatically deactivate any release whose rollback rate reaches `30%`.
