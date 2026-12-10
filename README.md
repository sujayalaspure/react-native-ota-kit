# react-native-ota-kit

Plug-and-play Over-The-Air (OTA) JavaScript bundle & asset updates for React Native (**New Architecture**, `react-native >= 0.76.0`).

- **Autolinked TurboModule** for Android (`com.otakit`) and iOS (`ReactNativeOtaKit.podspec`)
- **Fail-closed ECDSA P-256 signing** (`rn-ota-v2`) + anti-downgrade `sequence` enforcement
- **CrashGuard** automatic rollback on boot crash loops
- **Headless by default** (`OtaProvider`, `useOtaUpdate`, `OtaClient`) with an optional `<OtaBanner />` UI component
- **Built-in CLI** (`npx ota keygen | bundle | publish`)
- **Backend-agnostic**: fixed 4-endpoint REST API contract so any backend team can implement or host the server

---

## Quick Start

1. **Install**
   ```bash
   yarn add react-native-ota-kit
   cd ios && pod install
   ```
2. **Generate signing keys**
   ```bash
   npx ota keygen
   ```
3. **Add the 1-line native bundle hooks + public key** (see [docs/SETUP.md](./docs/SETUP.md)).
4. **Wrap your app**
   ```js
   // index.js
   import { AppRegistry } from 'react-native';
   import { initCrashGuard } from 'react-native-ota-kit';
   import App from './App';
   import { name as appName } from './app.json';

   initCrashGuard(3);
   AppRegistry.registerComponent(appName, () => App);
   ```
   ```tsx
   // App.tsx
   import { OtaProvider, OtaBanner } from 'react-native-ota-kit';

   export default function App() {
     return (
       <OtaProvider
         config={{
           serverUrl: 'https://ota.yourcompany.com',
           channel: 'production',
           appVersion: '1.0.0',
         }}
       >
         <YourApp />
         {/* Optional drop-in UI banner; omit to run 100% headless */}
         <OtaBanner />
       </OtaProvider>
     );
   }
   ```

---

## Repository Structure

| Path | Purpose |
| --- | --- |
| `src/` | Library TypeScript source + Codegen TurboModule spec |
| `android/` | Autolinked Android TurboModule (`com.otakit`) |
| `ios/` | Autolinked iOS TurboModule (`ReactNativeOtaKit.podspec`) |
| `cli/` | Bundled `ota` CLI (`keygen`, `bundle`, `publish`) |
| `example/` | Sample RN 0.84.0 host app consuming `react-native-ota-kit` |
| `test-server/` | Lightweight local Express server (JSON + disk) for testing only |
| `docs/` | Setup guide, CLI reference, and frozen backend OpenAPI contract |

---

## Documentation

- [Full Project Guide & Walkthrough](./docs/README.md)
- [Architecture, Flow Diagrams & Design Decisions](./docs/ARCHITECTURE.md)
- [Security, Signing & Verification](./docs/SECURITY.md)
- [Host App Integration Guide](./docs/SETUP.md)
- [CLI Usage & Release Signing](./docs/CLI.md)
- [Frozen Backend API Contract](./docs/API_CONTRACT.md) & [OpenAPI 3.0 Spec](./docs/openapi.yaml)
