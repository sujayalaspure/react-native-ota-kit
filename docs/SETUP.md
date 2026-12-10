# Host App Setup Guide

`react-native-ota-kit` targets **React Native New Architecture (`react-native >= 0.76.0`)** and uses React Native autolinking.

---

## 1. Install the Library

```bash
yarn add react-native-ota-kit
# or: npm install react-native-ota-kit
```

On iOS:
```bash
cd ios && pod install
```

---

## 2. Generate Your Signing Keypair

Every release ZIP must be signed with an ECDSA P-256 private key and verified natively against the public key compiled into your app binary.

```bash
npx ota keygen
```

- Private key is saved to `~/.ota/signing-key.pem` (`0600`). Back it up securely and **never commit it**.
- Copy the printed base64 SPKI public key for Step 3 and Step 4.

---

## 3. Android Setup

1. **Add your public key** to `android/app/src/main/res/values/strings.xml`:
   ```xml
   <resources>
       <string name="app_name">YourApp</string>
       <string name="ota_public_key" translatable="false">YOUR_BASE64_PUBLIC_KEY</string>
   </resources>
   ```
   *(If left empty, `OtaUpdateModule` fails closed and refuses all OTA updates.)*

2. **Point `MainApplication.kt` at the active OTA bundle** (1-line change):
   ```kotlin
   import com.otakit.OtaBundleManager

   class MainApplication : Application(), ReactApplication {
     override val reactHost: ReactHost by lazy {
       getDefaultReactHost(
         context = applicationContext,
         packageList = PackageList(this).packages,
         jsBundleFilePath = OtaBundleManager.getActiveBundlePath(this),
       )
     }
     ...
   }
   ```
   Autolinking automatically registers `OtaUpdatePackage`. No manual `PackageList` edits are required.

---

## 4. iOS Setup

1. **Add your public key** to `ios/<YourApp>/Info.plist`:
   ```xml
   <key>OtaPublicKey</key>
   <string>YOUR_BASE64_PUBLIC_KEY</string>
   ```

2. **Point `AppDelegate.swift` at the active OTA bundle** (`bundleURL()`):
   ```swift
   import ReactNativeOtaKit

   class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
     override func bundleURL() -> URL? {
   #if DEBUG
       RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
   #else
       if let otaURL = OtaBundleManager.shared.activeBundleURL {
         return otaURL
       }
       return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
   #endif
     }
   }
   ```

---

## 5. JavaScript Setup

### `index.js`

Call `initCrashGuard(threshold)` before `AppRegistry.registerComponent` so crash-looping bundles are rolled back automatically even if `App.tsx` fails to render:

```js
import { AppRegistry } from 'react-native';
import { initCrashGuard } from 'react-native-ota-kit';
import App from './App';
import { name as appName } from './app.json';

initCrashGuard(3);

AppRegistry.registerComponent(appName, () => App);
```

### `App.tsx` (Headless or with `<OtaBanner />`)

`<OtaProvider>` automatically calls `markSuccessfulLaunch()` on mount (override with `autoMarkLaunched={false}` if you want to trigger it manually after custom splash/bootstrap checks).

```tsx
import React from 'react';
import { OtaProvider, OtaBanner, useOtaUpdate } from 'react-native-ota-kit';

const OTA_CONFIG = {
  serverUrl: 'https://ota.yourcompany.com',
  channel: 'production',
  appVersion: '1.0.0',
  strategy: 'BACKGROUND' as const, // 'BACKGROUND' | 'IMMEDIATE' | 'ON_RESUME'
};

function CustomStatus() {
  const { status, progress, checkForUpdate, applyNow, rollback } = useOtaUpdate();
  // Build any custom UI or run headless
  return null;
}

export default function App() {
  return (
    <OtaProvider config={OTA_CONFIG}>
      <CustomStatus />
      {/* Optional drop-in UI banner; remove this line to stay 100% headless */}
      <OtaBanner />
    </OtaProvider>
  );
}
```
