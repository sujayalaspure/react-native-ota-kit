# Frozen Backend API Contract

Any backend team implementing an OTA server for `react-native-ota-kit` **must preserve these 4 HTTP endpoints and JSON shapes**. See [`openapi.yaml`](./openapi.yaml) for the formal OpenAPI 3.0.3 specification.

---

## Design Principles for Backend Implementers

1. **The backend never holds the signing private key.**
   - `ota publish` signs the ZIP locally (`rn-ota-v2`) and sends `signature`, `sequence`, `hash`, `label`, `channel`, `appVersion`, and `platform`.
   - The backend **stores and relays** `signature` and `sequence` verbatim without modifying them.
2. **Multi-app routing (Phase 1):**
   - Route per app via distinct `serverUrl` base paths (e.g. `https://ota.company.com/app-a`) or custom request headers passed through `OtaConfig.headers`.
3. **Origin-safe auth headers:**
   - The SDK sends `OtaConfig.headers` only to `serverUrl`'s own origin (`GET /v1/check-update`, `POST /v1/report`), and also to `downloadUrl` **only if `downloadUrl` shares the same scheme + host as `serverUrl`**. If `downloadUrl` points to a CDN/S3/GCS presigned URL on another origin, auth headers are withheld automatically.

---

## Endpoints Summary

| Method & Path | Auth | Caller | Purpose |
| --- | --- | --- | --- |
| `GET /v1/check-update` | Optional (`OtaConfig.headers`) | Mobile SDK | Check whether a newer active release exists |
| `GET /v1/download/:fileName` | Optional (same-origin) or Presigned URL | Mobile SDK | Download release ZIP (or 302 redirect to CDN/bucket) |
| `POST /v1/report` | Optional (`OtaConfig.headers`) | Mobile SDK | Report `'installed'`, `'rollback'`, or `'failed'` |
| `POST /v1/releases` | `x-ota-secret` | `ota publish` CLI | Upload and activate a signed release ZIP |
| `GET /v1/releases` | `x-ota-secret` | Admin / CI | List releases (optional `?channel=`) |
| `DELETE /v1/releases/:id` | `x-ota-secret` | Admin / CI | Deactivate a release |

---

## Exact Contracts

### 1. `GET /v1/check-update`
Query params:
- `appVersion` (required, e.g. `"1.0.0"`)
- `platform` (required, `"android" | "ios"`)
- `currentLabel` (optional, currently running label or `""`)
- `channel` (optional, default `"production"`)

Responses (`200 OK`):
- No update:
  ```json
  { "hasUpdate": false }
  ```
- Update available:
  ```json
  {
    "hasUpdate": true,
    "release": {
      "id": "uuid",
      "label": "v1.0.1",
      "downloadUrl": "https://cdn.example.com/v1.0.1-android.zip",
      "hash": "<64-char lowercase sha256 hex>",
      "signature": "<base64 ECDSA P-256 DER signature>",
      "sequence": 1735689600000,
      "size": 1048576,
      "mandatory": false,
      "minAppVersion": ">=1.0.0",
      "platform": "android",
      "channel": "production",
      "createdAt": "2026-12-10T12:00:00.000Z"
    }
  }
  ```

### 2. `POST /v1/releases`
Headers: `x-ota-secret: <secret>`  
Body (`multipart/form-data`):
- `bundle`: ZIP binary
- `label`: string matching `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`
- `appVersion`: semver range string (`"*"` or comparators like `">=1.0.0"`)
- `channel`: string matching `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`
- `platform`: `"android" | "ios" | "both"`
- `mandatory`: `"true" | "false"`
- `hash`: SHA-256 hex of `bundle`
- `sequence`: positive integer string
- `signature`: base64 DER ECDSA P-256 signature

Response (`201 Created`):
```json
{
  "release": {
    "id": "uuid",
    "label": "v1.0.1",
    "appVersion": ">=1.0.0",
    "channel": "production",
    "platform": "android",
    "hash": "<sha256 hex>",
    "size": 1048576,
    "mandatory": false
  }
}
```

### 3. `POST /v1/report`
Body (`application/json`):
```json
{
  "releaseId": "uuid",
  "status": "installed",
  "platform": "android",
  "appVersion": "1.0.0",
  "deviceId": "optional-device-id"
}
```
`status` must be `'installed' | 'rollback' | 'failed'`.  
Response (`200 OK`): `{ "ok": true }`
