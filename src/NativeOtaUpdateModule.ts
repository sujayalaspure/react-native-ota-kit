import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface Spec extends TurboModule {
  getPendingBundlePath(): Promise<string | null>;
  setPendingBundle(path: string): Promise<void>;
  clearPendingBundle(): Promise<void>;

  getActiveBundlePath(): Promise<string | null>;
  setActiveBundlePath(path: string): Promise<void>;
  clearActiveBundlePath(): Promise<void>;

  setPreviousBundlePath(path: string | null): Promise<void>;
  getPreviousBundlePath(): Promise<string | null>;

  incrementCrashCount(): Promise<void>;
  getCrashCount(): Promise<number>;
  resetCrashCount(): Promise<void>;

  verifyRelease(
    zipPath: string,
    label: string,
    channel: string,
    sequence: number,
    appVersionRange: string,
    signature: string | null,
  ): Promise<string>;

  commitSequence(sequence: number): Promise<void>;

  restartApp(): Promise<void>;

  getOrCreateOtaDir(label: string): Promise<string>;
  writeBase64File(path: string, base64Data: string): Promise<void>;
  sha256File(path: string): Promise<string>;
  unzipFile(zipPath: string, destDir: string): Promise<void>;
}

export default TurboModuleRegistry.get<Spec>('OtaUpdateModule');
