/**
 * OtaNativeModule
 * ───────────────
 * Thin JS wrapper around the native TurboModule (`OtaUpdateModule`).
 * Fails closed on `verifyRelease` if the native module is not linked.
 */

import { Platform } from 'react-native';
import NativeOtaUpdateModule, { type Spec } from './NativeOtaUpdateModule';

export type NativeOtaInterface = Spec;

function createStubModule(): Spec {
  const noop = () => Promise.resolve(undefined as unknown as void);
  const noopNull = () => Promise.resolve(null);
  return {
    getPendingBundlePath: noopNull,
    setPendingBundle: noop,
    clearPendingBundle: noop,
    getActiveBundlePath: noopNull,
    setActiveBundlePath: noop,
    clearActiveBundlePath: noop,
    setPreviousBundlePath: noop,
    getPreviousBundlePath: noopNull,
    incrementCrashCount: noop,
    getCrashCount: () => Promise.resolve(0),
    resetCrashCount: noop,
    verifyRelease: () =>
      Promise.reject(new Error('[OtaSDK] native module missing; cannot verify release')),
    commitSequence: noop,
    restartApp: noop,
    getOrCreateOtaDir: () =>
      Promise.reject(new Error('[OtaSDK] native module missing; cannot access OTA directory')),
    writeBase64File: () =>
      Promise.reject(new Error('[OtaSDK] native module missing; cannot write file')),
    sha256File: () =>
      Promise.reject(new Error('[OtaSDK] native module missing; cannot hash file')),
    unzipFile: () =>
      Promise.reject(new Error('[OtaSDK] native module missing; cannot unzip file')),
  };
}

let warnedMissing = false;

function getNativeModule(): Spec {
  if (NativeOtaUpdateModule) {
    return NativeOtaUpdateModule;
  }
  if (!warnedMissing) {
    warnedMissing = true;
    console.warn(
      '[OtaSDK] OtaUpdateModule TurboModule not found. ' +
        'Make sure react-native-ota-kit is linked, New Architecture is enabled, and you have rebuilt the app.',
    );
  }
  return createStubModule();
}

export const OtaNativeModule: Spec = new Proxy({} as Spec, {
  get(_target, prop: keyof Spec) {
    return (...args: unknown[]) => {
      const mod = getNativeModule();
      const fn = mod[prop] as ((...a: unknown[]) => unknown) | undefined;
      return fn ? fn.apply(mod, args) : Promise.resolve(null);
    };
  },
});

/** Convenience: is the SDK running on a supported platform? */
export const isSupported = Platform.OS === 'android' || Platform.OS === 'ios';
