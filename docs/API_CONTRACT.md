# Frozen Backend API Contract

Any backend team implementing an OTA server for `react-native-ota-kit` **must preserve these endpoints, request parameters, and JSON shapes**. See [`openapi.yaml`](./openapi.yaml) for the formal OpenAPI 3.0.3 specification, and [`test-server/`](../test-server/src/server.ts) for a minimal reference implementation.

---

## Design Principles for Backend Implementers

1. **Zero-trust server (no private key on backend):**
   - `ota publish` signs the release ZIP locally (`rn-ota-v2`) and uploads `signature` and `sequence` alongside `label`, `channel`, `appVersion`, `platform`, and `hash`.
   - The backend **stores and relays `signature` and `sequence` verbatim** without modifying them.
2. **Multi-app routing:**
   - Route per app via distinct `serverUrl` base paths (e.g. `https://ota.company.com/app-a`) or custom request headers passed through `OtaConfig.headers`.
3. **Origin-safe auth headers:**
   - The SDK forwards `OtaConfig.headers` to `serverUrl` (`GET /v1/check-update`, `POST /v1/report`) and to `downloadUrl` **only when `downloadUrl` shares the exact scheme + host as `serverUrl`**. If `downloadUrl` points to a CDN or presigned S3/GCS URL on another origin, auth headers are withheld automatically.
4. **Error payload shape:**
   - All `4xx`/`5xx` error responses return JSON `{ "error": "<human-readable message>" }`.

---

## Endpoints Summary

| # | Method & Path | Auth | Caller | Purpose |
| --- | --- | --- | --- | --- |
| 1 | `GET /health` | None | Load balancer / Dev | Server health check |
| 2 | `GET /v1/check-update` | Optional (`OtaConfig.headers`) | Mobile SDK | Check whether a newer compatible active release exists |
| 3 | `GET /v1/download/:fileName` | Optional (same-origin) or Presigned URL | Mobile SDK | Stream release ZIP or `302` redirect to CDN/object storage |
| 4 | `POST /v1/report` | Optional (`OtaConfig.headers`) | Mobile SDK | Record `'installed'`, `'rollback'`, or `'failed'` and auto-deactivate bad releases |
| 5 | `POST /v1/releases` | `x-ota-secret` | `ota publish` CLI | Upload and activate a signed release ZIP |
| 6 | `GET /v1/releases` | `x-ota-secret` | Admin / CI | List releases (optional `?channel=` filter) |
| 7 | `DELETE /v1/releases/:id` | `x-ota-secret` | Admin / CI | Deactivate a release so new devices stop receiving it |

---

## Detailed Endpoint Contracts

### 1. `GET /health`

Liveness check used by load balancers, CI, and local development.

- **Auth:** None
- **Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "ts": "2026-12-10T15:30:00.000Z"
  }
  ```

---

### 2. `GET /v1/check-update`

Polled by `OtaClient.checkForUpdate()` on app mount or manual refresh.

- **Auth:** Optional custom headers from `OtaConfig.headers`
- **Query Parameters:**

| Param | Required | Type | Description |
| --- | --- | --- | --- |
| `appVersion` | Yes | string | Semver of the installed native binary, e.g. `"1.0.0"` |
| `platform` | Yes | `"android" \| "ios"` | Caller platform |
| `currentLabel` | No | string | Label of the currently running OTA bundle (or `""` if on shipped APK/IPA bundle) |
| `channel` | No | string | Deployment channel (defaults to `"production"`) |

- **Server Selection Rules:**
  1. Require `appVersion` and `platform`; otherwise return `400 Bad Request`.
  2. Filter releases where:
     - `active === true`
     - `channel === req.query.channel`
     - `platform === req.query.platform || platform === "both"`
     - `created_at > currentRelease.created_at` (if `currentLabel` matches a known release; otherwise all active releases qualify). Comparing `created_at` avoids lexicographical bugs like `"v1.0.10" < "v1.0.9"`.
  3. Order newest first (`created_at DESC`) and select the latest release.
  4. Verify `semver.satisfies(appVersion, release.app_version)` if `app_version` is set; if it does not satisfy, return `{ "hasUpdate": false }`.
  5. Compute `downloadUrl` (either `<serverBaseUrl>/v1/download/<fileName>` or a direct/presigned CDN URL).

- **Responses:**
  - **`200 OK` — Up to date:**
    ```json
    { "hasUpdate": false }
    ```
  - **`200 OK` — Update available:**
    ```json
    {
      "hasUpdate": true,
      "release": {
        "id": "d290f1ee-6c54-4b01-90e6-d701748f0851",
        "label": "v1.0.1",
        "downloadUrl": "https://ota.company.com/v1/download/v1.0.1-android.zip",
        "hash": "a97480ff0e41faaec060aef625d4289ba49196897837c6906d4cb8826d412145",
        "signature": "MEUCIQDx...base64-der...",
        "sequence": 1735689600000,
        "size": 377900,
        "mandatory": false,
        "minAppVersion": ">=1.0.0",
        "platform": "android",
        "channel": "production",
        "createdAt": "2026-12-10T12:00:00.000Z"
      }
    }
    ```
  - **`400 Bad Request`:**
    ```json
    { "error": "appVersion and platform are required" }
    ```

---

### 3. `GET /v1/download/:fileName`

Serves the release ZIP archive referenced by `release.downloadUrl`.

- **Auth:** Optional (same-origin `OtaConfig.headers` only) or presigned URL when redirecting to object storage
- **Path Parameters:**
  - `fileName` — sanitized filename (e.g. `v1.0.1-android.zip`; implementations **must** strip path traversal via `path.basename`)
- **Responses:**
  - **`200 OK`:** Binary ZIP stream with headers:
    - `Content-Type: application/zip`
    - `Content-Length: <bytes>`
    - `Content-Disposition: attachment; filename="<fileName>"`
  - **`302 Found`:** Redirect (`Location: <cdn-or-presigned-url>`) when hosted in external object storage
  - **`404 Not Found`:**
    ```json
    { "error": "File not found" }
    ```

---

### 4. `POST /v1/report`

Called fire-and-forget by `OtaClient.reportInstall()` after staging a bundle or triggering a rollback.

- **Auth:** Optional custom headers from `OtaConfig.headers`
- **Request Body (`application/json`):**
  ```json
  {
    "releaseId": "d290f1ee-6c54-4b01-90e6-d701748f0851",
    "status": "installed",
    "platform": "android",
    "appVersion": "1.0.0",
    "deviceId": "optional-device-id"
  }
  ```

| Field | Required | Type | Allowed Values / Notes |
| --- | --- | --- | --- |
| `releaseId` | Yes | string | UUID of the release being reported |
| `status` | Yes | string | `"installed" \| "rollback" \| "failed"` |
| `platform` | Yes | string | `"android" \| "ios"` |
| `appVersion` | No | string | Native app version |
| `deviceId` | No | string \| null | Optional device identifier |

- **Server Side Effects (Recommended):**
  - Recompute `rollback_rate = rollbacks / (installed + rollbacks)` for `releaseId`.
  - If `rollback_rate >= 0.30` (30%) and the release is active, automatically set `active = false` so new devices stop downloading the faulty release.

- **Responses:**
  - **`200 OK`:** `{ "ok": true }`
  - **`400 Bad Request`:** `{ "error": "releaseId, status, platform are required" }` or `{ "error": "status must be one of: installed, rollback, failed" }`
  - **`404 Not Found`:** `{ "error": "Release not found" }`

---

### 5. `POST /v1/releases`

Called by `npx ota publish` to upload and activate a signed OTA bundle.

- **Auth:** `x-ota-secret: <secret>` (verified with constant-time comparison)
- **Request Body (`multipart/form-data`):**

| Field | Required | Format / Validation | Description |
| --- | --- | --- | --- |
| `bundle` | Yes | binary (`application/zip`) | Release ZIP containing JS bundle, `assets/`, and `metadata.json` |
| `label` | Yes | `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` | Unique release label, e.g. `"v1.0.1"` |
| `appVersion` | Yes | `"*"` or semver comparators (`">=1.0.0"`) | Native binary compatibility range |
| `channel` | No | `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` | Deployment channel (default `"production"`) |
| `platform` | Yes | `"android" \| "ios" \| "both"` | Target platform |
| `mandatory` | No | `"true" \| "false"` | Whether update is marked mandatory (default `"false"`) |
| `hash` | No | 64-char hex | Expected SHA-256 of `bundle`; if provided, server verifies it matches uploaded bytes |
| `sequence` | Yes | `^[1-9]\d{0,15}$` (safe positive integer) | Anti-downgrade sequence number sent as a string in `multipart/form-data` |
| `signature` | Yes | Base64 (`^[A-Za-z0-9+/]+={0,2}$`, max 200 chars) | Offline ECDSA P-256 DER signature (`rn-ota-v2`) |

- **Responses:**
  - **`201 Created`:**
    ```json
    {
      "release": {
        "id": "d290f1ee-6c54-4b01-90e6-d701748f0851",
        "label": "v1.0.1",
        "appVersion": ">=1.0.0",
        "channel": "production",
        "platform": "android",
        "hash": "a97480ff0e41faaec060aef625d4289ba49196897837c6906d4cb8826d412145",
        "size": 377900,
        "mandatory": false
      }
    }
    ```
  - **`400 Bad Request`:** Missing file/fields, invalid regex/sequence/platform, or SHA-256 `hash` mismatch
  - **`401 Unauthorized`:** Missing or invalid `x-ota-secret`
  - **`409 Conflict`:** Release with `label` already exists

---

### 6. `GET /v1/releases`

Lists published releases (most recent first) for admin tooling, dashboards, or CI inspection.

- **Auth:** `x-ota-secret: <secret>`
- **Query Parameters:**
  - `channel` (optional): Filter releases by channel name
- **Responses:**
  - **`200 OK`:**
    ```json
    {
      "releases": [
        {
          "id": "d290f1ee-6c54-4b01-90e6-d701748f0851",
          "label": "v1.0.1",
          "app_version": ">=1.0.0",
          "channel": "production",
          "platform": "android",
          "bundle_path": "v1.0.1-android.zip",
          "hash": "a97480ff0e41faaec060aef625d4289ba49196897837c6906d4cb8826d412145",
          "size": 377900,
          "mandatory": false,
          "signature": "MEUCIQDx...",
          "sequence": 1735689600000,
          "active": true,
          "rollback_rate": 0,
          "created_at": "2026-12-10T12:00:00.000Z"
        }
      ]
    }
    ```
  - **`401 Unauthorized`:** Missing or invalid `x-ota-secret`

---

### 7. `DELETE /v1/releases/:id`

Deactivates a release (`active = false`) so no further devices receive it from `GET /v1/check-update`. Existing devices that already staged it are unaffected unless a newer release with a higher `sequence` is published.

- **Auth:** `x-ota-secret: <secret>`
- **Path Parameters:**
  - `id` — Release UUID
- **Responses:**
  - **`200 OK`:**
    ```json
    {
      "ok": true,
      "message": "Release \"v1.0.1\" deactivated"
    }
    ```
  - **`401 Unauthorized`:** Missing or invalid `x-ota-secret`
  - **`404 Not Found`:** `{ "error": "Release not found" }`

---

## Minimum Backend Data Model

Any SQL/NoSQL database implementing this contract needs two logical collections/tables:

1. **`releases`**: `id` (PK), `label` (unique), `app_version`, `channel`, `platform`, `bundle_path`, `hash`, `size`, `mandatory` (boolean), `signature`, `sequence` (64-bit integer), `active` (boolean), `rollback_rate` (float), `created_at` (timestamp).
2. **`install_reports`**: `id` (PK), `release_id` (FK → `releases.id`), `device_id` (nullable), `platform`, `status` (`installed | rollback | failed`), `app_version` (nullable), `created_at` (timestamp).
