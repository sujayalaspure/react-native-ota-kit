/**
 * signing.ts
 * ──────────
 * Release signing with ECDSA P-256 / SHA-256.
 *
 * The private key lives only on the publisher's machine (default
 * ~/.ota/signing-key.pem, override with OTA_SIGNING_KEY_PATH). The matching
 * public key is compiled into the native app, which refuses any bundle whose
 * signature does not verify. The OTA server never sees the private key, so a
 * leaked OTA_SECRET or a compromised server/storage bucket can no longer ship
 * code to devices.
 *
 * Signed message (UTF-8, newline-separated — must match the native verifiers):
 *   rn-ota-v1\n<label>\n<platform>\n<channel>\n<sha256 hex, lowercase>
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

export const DEFAULT_SIGNING_KEY_PATH = path.join(os.homedir(), '.ota', 'signing-key.pem');

export function signingKeyPath(): string {
  return process.env.OTA_SIGNING_KEY_PATH || DEFAULT_SIGNING_KEY_PATH;
}

export function buildSignedMessage(p: {
  label: string;
  platform: 'android' | 'ios';
  channel: string;
  hash: string;
}): string {
  for (const [k, v] of Object.entries(p)) {
    if (v.includes('\n')) throw new Error(`${k} must not contain newlines`);
  }
  return ['rn-ota-v1', p.label, p.platform, p.channel, p.hash.toLowerCase()].join('\n');
}

/** Returns a base64 DER-encoded ECDSA signature over the release message. */
export function signRelease(
  keyPem: string,
  p: Parameters<typeof buildSignedMessage>[0],
): string {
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
