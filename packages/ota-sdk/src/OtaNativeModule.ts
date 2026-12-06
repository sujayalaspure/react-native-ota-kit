/**
 * OtaNativeModule
 * ───────────────
 * Thin JS wrapper around the native TurboModule (Android / iOS).
 * The actual native code lives in:
 *   Android → packages/ota-sdk/android/.../OtaUpdateModule.kt
 *   iOS     → packages/ota-sdk/ios/OtaUpdateModule.swift
 *
 * Both platforms expose identical JS-callable methods.
 */

import { NativeModules, Platform } from 'react-native';

interface NativeOtaInterface {
  /** Returns the absolute path of the bundle pending activation, or null */
  getPendingBundlePath(): Promise<string | null>;
  /** Saves a pending bundle path to persistent native storage */
  setPendingBundle(path: string): Promise<void>;
  /** Clears the pending bundle (used after successful activation) */
  clearPendingBundle(): Promise<void>;

  /** Returns the absolute path of the currently active OTA bundle, or null */
  getActiveBundlePath(): Promise<string | null>;
  /** Saves the active bundle path after first-boot activation */
  setActiveBundlePath(path: string): Promise<void>;
  /** Clears the active bundle path (reverts to APK-bundled JS) */
  clearActiveBundlePath(): Promise<void>;

  /** Stores the previous bundle path for rollback */
  setPreviousBundlePath(path: string | null): Promise<void>;
  getPreviousBundlePath(): Promise<string | null>;

  /** JS-crash counter — called on every cold start before registerComponent */
  incrementCrashCount(): Promise<void>;
  getCrashCount(): Promise<number>;
  resetCrashCount(): Promise<void>;

  /**
   * Verifies the release ZIP's signature (rn-ota-v2) against the public key
   * compiled into the native app, and that `sequence` is greater than the
   * highest sequence this device has installed. Resolves with the file's
   * SHA-256 hex; rejects if the signature is missing or invalid, no key is
   * configured, or the release would be a downgrade/replay.
   */
  verifyRelease(
    zipPath: string,
    label: string,
    channel: string,
    sequence: number,
    appVersionRange: string,
    signature: string | null,
  ): Promise<string>;

  /**
   * Raises the device's installed-sequence floor to `sequence` (never lowers
   * it). Called once a verified release has been staged.
   */
  commitSequence(sequence: number): Promise<void>;

  /** Restarts the React Native runtime to pick up a new bundle */
  restartApp(): Promise<void>;
}

function getNativeModule(): NativeOtaInterface {
  const mod = NativeModules.OtaUpdateModule as NativeOtaInterface | undefined;
  if (!mod) {
    // Return a no-op stub so the app doesn't crash if the native module
    // hasn't been linked yet (e.g. running in Jest or web).
    console.warn(
      '[OtaSDK] OtaUpdateModule native module not found. ' +
        'Make sure the SDK is properly linked and you have rebuilt the app.',
    );
    const noop = () => Promise.resolve(null as any);
    return {
      getPendingBundlePath: noop,
      setPendingBundle: noop,
      clearPendingBundle: noop,
      getActiveBundlePath: noop,
      setActiveBundlePath: noop,
      clearActiveBundlePath: noop,
      setPreviousBundlePath: noop,
      getPreviousBundlePath: noop,
      incrementCrashCount: noop,
      getCrashCount: () => Promise.resolve(0),
      resetCrashCount: noop,
      // Fail closed: never "verify" a release without the native module.
      verifyRelease: () => Promise.reject(new Error('[OtaSDK] native module missing; cannot verify release')),
      commitSequence: noop,
      restartApp: noop,
    };
  }
  return mod;
}

export const OtaNativeModule: NativeOtaInterface = new Proxy(
  {} as NativeOtaInterface,
  {
    get(_target, prop: string) {
      return (...args: any[]) =>
        (getNativeModule() as any)[prop]?.(...args) ?? Promise.resolve(null);
    },
  },
);

/** Convenience: is the SDK running on a supported platform? */
export const isSupported =
  Platform.OS === 'android' || Platform.OS === 'ios';
