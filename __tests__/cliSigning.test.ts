import crypto from 'crypto';
import {
  buildSignedMessage,
  publicKeyBase64,
  signRelease,
} from '../cli/src/signing';

describe('CLI signing (rn-ota-v2)', () => {
  test('signs and verifies payload with ECDSA P-256', () => {
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
    const pubB64 = publicKeyBase64(privPem);

    const fields = {
      label: 'v1.0.1',
      platform: 'android' as const,
      channel: 'production',
      sequence: 42,
      appVersionRange: '>=1.0.0',
      hash: 'a'.repeat(64),
    };

    const sigB64 = signRelease(privPem, fields);
    const pubKey = crypto.createPublicKey({
      key: Buffer.from(pubB64, 'base64'),
      format: 'der',
      type: 'spki',
    });

    const ok = crypto.verify(
      'sha256',
      Buffer.from(buildSignedMessage(fields), 'utf8'),
      { key: pubKey, dsaEncoding: 'der' },
      Buffer.from(sigB64, 'base64'),
    );

    expect(ok).toBe(true);
  });

  test('rejects invalid label or sequence', () => {
    expect(() =>
      buildSignedMessage({
        label: '../bad',
        platform: 'ios',
        channel: 'production',
        sequence: 1,
        appVersionRange: '*',
        hash: 'b'.repeat(64),
      }),
    ).toThrow();

    expect(() =>
      buildSignedMessage({
        label: 'v1.0.1',
        platform: 'ios',
        channel: 'production',
        sequence: 0,
        appVersionRange: '*',
        hash: 'b'.repeat(64),
      }),
    ).toThrow();
  });
});
