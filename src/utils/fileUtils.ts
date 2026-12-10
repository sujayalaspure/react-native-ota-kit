/**
 * fileUtils.ts
 * ─────────────
 * Filesystem helpers for OTA bundle management.
 * All operations are delegated to the native OtaUpdateModule
 * since React Native JS has no direct filesystem access.
 */

import { OtaNativeModule } from '../OtaNativeModule';

/** Returns/creates the OTA directory for a given label */
export async function getOtaDirectory(label: string): Promise<string> {
  return OtaNativeModule.getOrCreateOtaDir(label);
}

/**
 * Verifies the SHA-256 hash of a file on disk.
 * Returns true if the file matches the expected hex hash.
 */
export async function verifyHash(
  filePath: string,
  expectedHex: string,
): Promise<boolean> {
  const actual = await OtaNativeModule.sha256File(filePath);
  return actual?.toLowerCase() === expectedHex.toLowerCase();
}

/**
 * Unzips an update ZIP and returns the absolute path to the JS bundle file.
 * ZIP is expected to contain:
 *   metadata.json
 *   index.android.bundle  (android) OR main.jsbundle (ios)
 *   assets/...
 */
export async function unzipBundle(
  zipPath: string,
  destDir: string,
  platform: 'android' | 'ios',
): Promise<string> {
  await OtaNativeModule.unzipFile(zipPath, destDir);
  return `${destDir}/${getBundleFileName(platform)}`;
}

/** Returns the assets directory for an OTA label */
export function getOtaAssetsDir(otaDir: string): string {
  return `${otaDir}/assets`;
}

/** Bundle file name per platform */
export function getBundleFileName(platform: 'android' | 'ios'): string {
  return platform === 'android' ? 'index.android.bundle' : 'main.jsbundle';
}
