/**
 * ota publish
 * ───────────
 * Uploads a built OTA bundle ZIP to the OTA server.
 *
 * Reads config from ota.config.json (or --config flag) plus
 * the manifest JSON written by `ota bundle`.
 *
 * Options:
 *   --label      release label (matches what was passed to `ota bundle`)
 *   --platform   android | ios | both (default: both)
 *   --config     path to ota.config.json (default: ./ota.config.json)
 *   --mandatory  mark this release as mandatory
 *   --sequence   anti-downgrade sequence number (default: current time in ms).
 *                Devices only accept a release whose sequence is higher than
 *                the one they run, so it must increase with every publish.
 *
 * Credentials come from the environment, never from ota.config.json:
 *   OTA_SECRET            — publish secret (x-ota-secret header)
 *   OTA_SIGNING_KEY_PATH  — release signing key (default ~/.ota/signing-key.pem)
 */

import { Command } from 'commander';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import FormData from 'form-data';
import fetch from 'node-fetch';
import chalk from 'chalk';
import ora from 'ora';
import { APP_VERSION_RANGE_RE, LABEL_RE, loadSigningKey, signRelease } from '../signing';

interface OtaConfig {
  serverUrl: string;
  channel: string;
  appVersion: string;
}

interface BundleManifest {
  label: string;
  platform: 'android' | 'ios';
  zipPath: string;
  hash: string;
  size: number;
}

export const publishCommand = new Command('publish')
  .description('Upload an OTA bundle to the update server')
  .requiredOption('-l, --label <label>', 'Release label (must match what was built)')
  .option('-p, --platform <platform>', 'android | ios | both', 'both')
  .option('-c, --config <path>', 'Path to ota.config.json', path.resolve(__dirname, '..', '..', '..', '..', 'ota.config.json'))
  .option('-o, --out <dir>', 'Build output directory (must match ota bundle --out, relative to RN root)', 'ota-output')
  .option('--root <dir>', 'Path to React Native project root', path.resolve(__dirname, '..', '..', '..', '..'))
  .option('--mandatory', 'Mark this release as mandatory', false)
  .option('--sequence <n>', 'Anti-downgrade sequence number; must increase with every publish (default: now in ms)')
  .action(async (opts) => {
    const { label, platform, config: configPath, out: outDirRel, root: rnRoot, mandatory } = opts;
    if (!LABEL_RE.test(label)) {
      console.error(chalk.red(`❌ Invalid label "${label}". Allowed: letters, digits, ".", "_", "-" (max 64).`));
      process.exit(1);
    }
    const sequence = opts.sequence === undefined ? Date.now() : Number(opts.sequence);
    if (!Number.isSafeInteger(sequence) || sequence <= 0) {
      console.error(chalk.red('❌ --sequence must be a positive integer.'));
      process.exit(1);
    }
    const platforms: Array<'android' | 'ios'> =
      platform === 'both' ? ['android', 'ios'] : [platform as 'android' | 'ios'];
    const outDir = path.resolve(rnRoot, outDirRel);

    // ── Load config ──────────────────────────────────────────────────────────
    const absConfig = path.resolve(configPath);
    if (!fs.existsSync(absConfig)) {
      console.error(chalk.red(`❌ Config not found: ${absConfig}`));
      console.error(chalk.gray('   Create ota.config.json or use --config to specify a path.'));
      process.exit(1);
    }
    const cfg: OtaConfig = JSON.parse(fs.readFileSync(absConfig, 'utf8'));
    if (!LABEL_RE.test(cfg.channel ?? '')) {
      console.error(chalk.red(`❌ Invalid channel "${cfg.channel}" in ${absConfig}.`));
      process.exit(1);
    }
    if (!APP_VERSION_RANGE_RE.test(cfg.appVersion ?? '')) {
      console.error(chalk.red(`❌ Unsupported appVersion range "${cfg.appVersion}" in ${absConfig}.`));
      console.error(chalk.gray('   Use "*" or space-separated comparators, e.g. ">=1.0.0" or ">=1.2.0 <2.0.0".'));
      process.exit(1);
    }

    // ── Credentials ──────────────────────────────────────────────────────────
    const secret = process.env.OTA_SECRET;
    if (!secret) {
      console.error(chalk.red('❌ OTA_SECRET is not set. Export it in your shell (do not put it in ota.config.json).'));
      process.exit(1);
    }
    if ('secret' in (cfg as any)) {
      console.warn(chalk.yellow('⚠️  ota.config.json contains a "secret" field — it is ignored. Remove it from the file.'));
    }
    let signingKey: string;
    try {
      signingKey = loadSigningKey();
    } catch (err: any) {
      console.error(chalk.red(`❌ ${err.message}`));
      process.exit(1);
    }

    console.log(chalk.bold(`\n🚀 OTA Publish — ${chalk.cyan(label)}`));
    console.log(`   Server  : ${cfg.serverUrl}`);
    console.log(`   Channel : ${cfg.channel}`);
    console.log(`   Platforms: ${platforms.join(', ')}`);
    console.log(`   Sequence: ${sequence}\n`);

    for (const plt of platforms) {
      await uploadPlatform({ cfg, secret, signingKey, label, platform: plt, outDir, mandatory, sequence });
    }

    console.log(chalk.green('\n✅ Publish complete.\n'));
  });

// ─── Upload one platform ──────────────────────────────────────────────────────

async function uploadPlatform(opts: {
  cfg: OtaConfig;
  secret: string;
  signingKey: string;
  label: string;
  platform: 'android' | 'ios';
  outDir: string;
  mandatory: boolean;
  sequence: number;
}) {
  const { cfg, secret, signingKey, label, platform, outDir, mandatory, sequence } = opts;
  const absOut = path.resolve(outDir);
  const manifestPath = path.join(absOut, `${label}-${platform}.manifest.json`);

  if (!fs.existsSync(manifestPath)) {
    console.error(chalk.red(`❌ Manifest not found: ${manifestPath}`));
    console.error(chalk.gray('   Run `ota bundle` first.'));
    process.exit(1);
  }

  const manifest: BundleManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  // Sign the hash of the exact bytes we upload, not the manifest's claim.
  const zipHash = crypto.createHash('sha256').update(fs.readFileSync(manifest.zipPath)).digest('hex');
  if (zipHash !== manifest.hash.toLowerCase()) {
    console.error(chalk.red(`❌ ${manifest.zipPath} does not match its manifest hash. Re-run \`ota bundle\`.`));
    process.exit(1);
  }
  const signature = signRelease(signingKey, {
    label,
    platform,
    channel: cfg.channel,
    sequence,
    appVersionRange: cfg.appVersion,
    hash: zipHash,
  });

  const spinner = ora(`[${platform}] Uploading ${(manifest.size / 1024).toFixed(1)} KB…`).start();

  const form = new FormData();
  form.append('bundle', fs.createReadStream(manifest.zipPath), {
    filename: path.basename(manifest.zipPath),
    contentType: 'application/zip',
  });
  form.append('label', label);
  form.append('appVersion', cfg.appVersion);
  form.append('channel', cfg.channel);
  form.append('platform', platform);
  form.append('mandatory', String(mandatory));
  form.append('hash', zipHash);
  form.append('sequence', String(sequence));
  form.append('signature', signature);

  try {
    const resp = await fetch(`${cfg.serverUrl}/v1/releases`, {
      method: 'POST',
      headers: {
        'x-ota-secret': secret,
        ...form.getHeaders(),
      },
      body: form,
    });

    const body = await resp.json() as any;

    if (!resp.ok) {
      spinner.fail(`[${platform}] Upload failed: ${body.error ?? resp.status}`);
      process.exit(1);
    }

    spinner.succeed(`[${platform}] Published — id: ${body.release.id}`);
    console.log(chalk.gray(`   Hash: ${manifest.hash}`));
  } catch (err: any) {
    spinner.fail(`[${platform}] Network error: ${err.message}`);
    process.exit(1);
  }
}
