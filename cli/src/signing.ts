/**
 * signing.ts
 * ──────────
 * Release signing with ECDSA P-256 / SHA-256.
 *
 * The private key lives only on the publisher's machine (default
 * ~/.ota/signing-key.pem, override with OTA_SIGNING_KEY_PATH). The matching
 * public key is compiled into the native app, which refuses any bundle whose
 * signature does not verify. The OTA server never sees the private key, so a
 * leaked OTA_SECRET or a compromised server/storage bucket cannot ship code to
 * devices: not new code, and (thanks to `sequence`) not an older signed bundle
 * either.
 *
 * Signed message v2 (UTF-8, newline-separated — must match the native
 * verifiers in OtaUpdateModule.kt and OtaSecurity.swift):
 *
 *   rn-ota-v2
 *   <label>            [A-Za-z0-9][A-Za-z0-9._-]{0,63}
 *   <platform>         android | ios
 *   <channel>          same charset as label
 *   <sequence>         positive integer, decimal, no leading zeros. Devices
 *                      refuse any release whose sequence is not greater than
 *                      the highest one they have installed (anti-downgrade).
 *   <appVersionRange>  native app versions this bundle supports, e.g. ">=1.0.0"
 *                      (see APP_VERSION_RANGE_RE). Devices refuse a bundle
 *                      whose signed range excludes their native version.
 *   <sha256 hex>       lowercase SHA-256 of the release ZIP
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

export const DEFAULT_SIGNING_KEY_PATH = path.join(os.homedir(), '.ota', 'signing-key.pem');

/** Allowed label / channel syntax. Also enforced by the server and the device. */
export const LABEL_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/**
 * Supported appVersion range syntax: "*", or one or more space-separated
 * comparators that must all hold, each an optional operator (>=, <=, >, <, =)
 * followed by MAJOR.MINOR.PATCH. Examples: ">=1.0.0", ">=1.2.0 <2.0.0", "1.4.2".
 * The device-side checker (packages/ota-sdk/src/utils/versionRange.ts)
 * understands exactly this grammar.
 */
export const APP_VERSION_RANGE_RE =
  /^(\*|(>=|<=|>|<|=)?\d{1,9}\.\d{1,9}\.\d{1,9}( (>=|<=|>|<|=)?\d{1,9}\.\d{1,9}\.\d{1,9})*)$/;

export function signingKeyPath(): string {
  return process.env.OTA_SIGNING_KEY_PATH || DEFAULT_SIGNING_KEY_PATH;
}

export interface SignedReleaseFields {
  label: string;
  platform: 'android' | 'ios';
  channel: string;
  sequence: number;
  appVersionRange: string;
  hash: string;
}

export function buildSignedMessage(p: SignedReleaseFields): string {
  if (!LABEL_RE.test(p.label)) throw new Error(`label "${p.label}" must match ${LABEL_RE}`);
  if (!LABEL_RE.test(p.channel)) throw new Error(`channel "${p.channel}" must match ${LABEL_RE}`);
  if (p.platform !== 'android' && p.platform !== 'ios') throw new Error('platform must be android or ios');
  if (!Number.isSafeInteger(p.sequence) || p.sequence <= 0) {
    throw new Error('sequence must be a positive integer');
  }
  if (!APP_VERSION_RANGE_RE.test(p.appVersionRange)) {
    throw new Error(
      `appVersion range "${p.appVersionRange}" is not supported. Use "*" or space-separated ` +
        'comparators like ">=1.0.0" or ">=1.2.0 <2.0.0".',
    );
  }
  if (!/^[0-9a-fA-F]{64}$/.test(p.hash)) throw new Error('hash must be a SHA-256 hex digest');
  return [
    'rn-ota-v2',
    p.label,
    p.platform,
    p.channel,
    String(p.sequence),
    p.appVersionRange,
    p.hash.toLowerCase(),
  ].join('\n');
}

/** Returns a base64 DER-encoded ECDSA signature over the release message. */
export function signRelease(keyPem: string, p: SignedReleaseFields): string {
  const key = crypto.createPrivateKey(keyPem);
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
    throw new Error('Signing key must be an EC P-256 (prime256v1) private key');
  }
  const sig = crypto.sign('sha256', Buffer.from(buildSignedMessage(p), 'utf8'), {
    key,
    dsaEncoding: 'der',
  });
  return sig.toString('base64');
}

/** Base64 SPKI DER of the public key — the value to embed in the native app. */
export function publicKeyBase64(keyPem: string): string {
  const pub = crypto.createPublicKey(keyPem);
  return (pub.export({ type: 'spki', format: 'der' }) as Buffer).toString('base64');
}

export function loadSigningKey(): string {
  const p = signingKeyPath();
  if (!fs.existsSync(p)) {
    throw new Error(`Signing key not found at ${p}. Run \`ota keygen\` or set OTA_SIGNING_KEY_PATH.`);
  }
  return fs.readFileSync(p, 'utf8');
}
