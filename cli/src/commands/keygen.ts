/**
 * ota keygen
 * ──────────
 * Generates the release signing key pair.
 *
 *   private key → ~/.ota/signing-key.pem (or OTA_SIGNING_KEY_PATH), mode 0600.
 *                 Keep it OUT of the repo; back it up somewhere safe.
 *   public key  → printed; paste it into
 *                 android/app/src/main/res/values/strings.xml (ota_public_key)
 *                 ios/<YourApp>/Info.plist                    (OtaPublicKey)
 */

import { Command } from 'commander';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import chalk from 'chalk';
import { publicKeyBase64, signingKeyPath } from '../signing';

export const keygenCommand = new Command('keygen')
  .description('Generate the release signing key pair (ECDSA P-256)')
  .option('--force', 'Overwrite an existing key (old app builds will reject new releases)', false)
  .option('--show-public', 'Only print the public key of the existing private key', false)
  .action((opts) => {
    const keyPath = signingKeyPath();

    if (opts.showPublic) {
      console.log(publicKeyBase64(fs.readFileSync(keyPath, 'utf8')));
      return;
    }

    if (fs.existsSync(keyPath) && !opts.force) {
      console.error(chalk.red(`❌ Key already exists at ${keyPath}. Use --show-public, or --force to replace it.`));
      process.exit(1);
    }

    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;

    fs.mkdirSync(path.dirname(keyPath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(keyPath, pem, { mode: 0o600 });

    console.log(chalk.green(`✅ Private key written to ${keyPath} (keep it secret, back it up, never commit it)`));
    console.log('\nPublic key — set it as `ota_public_key` in android/app/src/main/res/values/strings.xml');
    console.log('and `OtaPublicKey` in ios/<YourApp>/Info.plist, then rebuild the native apps:\n');
    console.log(publicKeyBase64(pem));
  });
