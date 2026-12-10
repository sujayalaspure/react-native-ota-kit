# CLI Reference (`ota`)

`react-native-ota-kit` ships the `ota` CLI binary (`npx ota <command>`). All commands default to the current working directory (`process.cwd()`).

---

## `ota keygen`

Generate or inspect the ECDSA P-256 release signing keypair.

```bash
npx ota keygen
npx ota keygen --show-public
npx ota keygen --force
```

- Private key path: `~/.ota/signing-key.pem` (override with `OTA_SIGNING_KEY_PATH`).

---

## `ota bundle`

Build React Native JS bundle(s) + assets and package them into platform ZIPs + `.manifest.json` files.

```bash
npx ota bundle --label v1.0.1 --platform both
# Or run interactively without options (or with partial options) to be prompted for missing fields:
npx ota bundle
```

Options:
- `-l, --label <label>` (required in non-interactive mode; prompted otherwise): Release label (`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`)
- `-p, --platform <platform>`: `android | ios | both` (default: `both`)
- `-e, --entry <file>`: JS entry file (default: `index.js`)
- `-o, --out <dir>`: Output directory relative to `--root` (default: `ota-output`)
- `-r, --root <dir>`: React Native project root (default: `process.cwd()`)
- `--dev`: Include dev bundle (default: `false`)

---

## `ota publish`

Sign each built ZIP with ECDSA P-256 (`rn-ota-v2`) and upload it to `POST /v1/releases`.

1. Create `ota.config.json` in your RN project root:
   ```json
   {
     "serverUrl": "http://localhost:3000",
     "channel": "production",
     "appVersion": ">=1.0.0"
   }
   ```
2. Export `OTA_SECRET` and publish:
   ```bash
   export OTA_SECRET="local-dev-ota-secret-do-not-use-in-prod"
   npx ota publish --label v1.0.1 --platform both
   ```

Options:
- `-l, --label <label>` (required): Must match the label passed to `ota bundle`
- `-p, --platform <platform>`: `android | ios | both` (default: `both`)
- `-c, --config <path>`: Path to `ota.config.json` (default: `./ota.config.json`)
- `-o, --out <dir>`: Output directory matching `ota bundle` (default: `ota-output`)
- `--root <dir>`: React Native project root (default: `process.cwd()`)
- `--mandatory`: Mark release mandatory (default: `false`)
- `--sequence <n>`: Strictly increasing positive safe integer for anti-downgrade protection (default: `Date.now()`)

---

## Local End-to-End Testing with `test-server`

In this repository:
```bash
# Terminal 1: start the lightweight JSON/disk test server
yarn test-server

# Terminal 2: bundle & publish from example/
cd example
export OTA_SECRET="local-dev-ota-secret-do-not-use-in-prod"
npx ota bundle --label v1.0.1 --platform android
npx ota publish --label v1.0.1 --platform android
```
