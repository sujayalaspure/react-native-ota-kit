/**
 * ota bundle
 * ──────────
 * Builds a React Native JS bundle for Android and/or iOS,
 * then packages the bundle + assets into a ZIP file ready for upload.
 *
 * Options:
 *   --platform   android | ios | both (default: both)
 *   --label      release label, e.g. v1.2.3-hotfix1 (required)
 *   --entry      JS entry file (default: index.js)
 *   --out        output directory (default: ./ota-output, relative to the RN project root)
 *   --dev        include React dev bundle (default: false)
 *   --root       path to the React Native project root (default: current working directory)
 */

import { Command } from 'commander';
import { execFileSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import archiver from 'archiver';
import { createHash } from 'crypto';
import chalk from 'chalk';
import ora from 'ora';
import { LABEL_RE } from '../signing';
import {
  askBoolean,
  askText,
  createPrompter,
  PromptCancelledError,
  PromptIO,
} from '../prompts';

export type PlatformOption = 'android' | 'ios' | 'both';

export interface RawBundleOptions {
  label?: string;
  platform: string;
  entry: string;
  out: string;
  root: string;
  dev: boolean;
}

export interface ResolvedBundleOptions {
  label: string;
  platform: PlatformOption;
  entry: string;
  out: string;
  root: string;
  dev: boolean;
}

const VALID_PLATFORMS: readonly PlatformOption[] = ['android', 'ios', 'both'];

function validateLabel(value: string): string | null {
  if (!LABEL_RE.test(value)) {
    return `Invalid label "${value}". Allowed: letters, digits, ".", "_", "-" (max 64).`;
  }
  return null;
}

function validatePlatform(value: string): string | null {
  if (!VALID_PLATFORMS.includes(value as PlatformOption)) {
    return `Invalid platform "${value}". Choose "android", "ios", or "both".`;
  }
  return null;
}

function validateNonEmpty(fieldName: string) {
  return (value: string): string | null => {
    if (!value.trim()) {
      return `${fieldName} cannot be empty.`;
    }
    return null;
  };
}

export async function resolveBundleOptions(
  rawOpts: RawBundleOptions,
  getSource: (key: string) => string | undefined,
  io: PromptIO = {},
): Promise<ResolvedBundleOptions> {
  const input = io.input ?? process.stdin;
  const output = io.output ?? process.stdout;
  const isInteractive =
    io.isInteractive ?? Boolean((input as NodeJS.ReadStream).isTTY && (output as NodeJS.WriteStream).isTTY);

  const isCli = (key: keyof RawBundleOptions) => getSource(key) === 'cli';

  const rawLabel = rawOpts.label?.trim();
  const labelError = rawLabel !== undefined ? validateLabel(rawLabel) : null;
  const labelValid = Boolean(isCli('label') && rawLabel && labelError === null);

  const normPlatform = rawOpts.platform.trim().toLowerCase();
  const platformError = validatePlatform(normPlatform);
  const platformValid = isCli('platform') && platformError === null;

  const trimmedEntry = rawOpts.entry.trim();
  const entryValid = isCli('entry') && trimmedEntry.length > 0;

  const trimmedOut = rawOpts.out.trim();
  const outValid = isCli('out') && trimmedOut.length > 0;

  const trimmedRoot = rawOpts.root.trim();
  const rootValid = isCli('root') && trimmedRoot.length > 0;

  const devProvided = isCli('dev');

  if (!isInteractive) {
    if (!rawLabel) {
      throw new Error("Missing required option '-l, --label <label>'.");
    }
    if (labelError) {
      throw new Error(labelError);
    }
    if (platformError) {
      throw new Error(platformError);
    }
    if (!trimmedEntry) {
      throw new Error('JS entry file cannot be empty.');
    }
    if (!trimmedOut) {
      throw new Error('Output directory cannot be empty.');
    }
    if (!trimmedRoot) {
      throw new Error('React Native project root cannot be empty.');
    }
    return {
      label: rawLabel,
      platform: normPlatform as PlatformOption,
      entry: trimmedEntry,
      out: trimmedOut,
      root: trimmedRoot,
      dev: Boolean(rawOpts.dev),
    };
  }

  if (labelValid && platformValid && entryValid && outValid && rootValid && devProvided) {
    return {
      label: rawLabel!,
      platform: normPlatform as PlatformOption,
      entry: trimmedEntry,
      out: trimmedOut,
      root: trimmedRoot,
      dev: Boolean(rawOpts.dev),
    };
  }

  const onError = (msg: string) => console.error(chalk.red(`❌ ${msg}`));
  const prompter = createPrompter(input, output);

  try {
    console.log(chalk.bold('\n📦 OTA Bundle Setup') + chalk.gray(' (press Enter to accept defaults)\n'));

    let label = rawLabel ?? '';
    if (!labelValid) {
      if (isCli('label') && labelError) {
        onError(labelError);
      }
      label = await askText(prompter, 'Release label (e.g. v1.2.3-hotfix1)', {
        validate: validateLabel,
        onError,
      });
    }

    let platform = normPlatform;
    if (!platformValid) {
      if (isCli('platform') && platformError) {
        onError(platformError);
      }
      platform = await askText(prompter, 'Platform (android | ios | both)', {
        defaultValue: 'both',
        transform: (v) => v.trim().toLowerCase(),
        validate: validatePlatform,
        onError,
      });
    }

    let entry = trimmedEntry;
    if (!entryValid) {
      if (isCli('entry')) {
        onError('JS entry file cannot be empty.');
      }
      entry = await askText(prompter, 'JS entry file', {
        defaultValue: 'index.js',
        validate: validateNonEmpty('JS entry file'),
        onError,
      });
    }

    let out = trimmedOut;
    if (!outValid) {
      if (isCli('out')) {
        onError('Output directory cannot be empty.');
      }
      out = await askText(prompter, 'Output directory (relative to RN root)', {
        defaultValue: 'ota-output',
        validate: validateNonEmpty('Output directory'),
        onError,
      });
    }

    let root = trimmedRoot;
    if (!rootValid) {
      if (isCli('root')) {
        onError('React Native project root cannot be empty.');
      }
      root = await askText(prompter, 'React Native project root', {
        defaultValue: process.cwd(),
        validate: validateNonEmpty('React Native project root'),
        onError,
      });
    }

    const dev = devProvided
      ? Boolean(rawOpts.dev)
      : await askBoolean(prompter, 'Include React dev warnings?', false, onError);

    return {
      label,
      platform: platform as PlatformOption,
      entry,
      out,
      root,
      dev,
    };
  } finally {
    prompter.close();
  }
}

export const bundleCommand = new Command('bundle')
  .description('Build and zip a React Native OTA bundle')
  .option('-l, --label <label>', 'Release label, e.g. v1.2.3-hotfix1')
  .option('-p, --platform <platform>', 'android | ios | both', 'both')
  .option('-e, --entry <file>', 'JS entry file', 'index.js')
  .option('-o, --out <dir>', 'Output directory (relative to RN root)', 'ota-output')
  .option('-r, --root <dir>', 'Path to React Native project root', process.cwd())
  .option('--dev', 'Include React dev warnings (not recommended for releases)', false)
  .action(async (rawOpts: RawBundleOptions, cmd: Command) => {
    let resolved: ResolvedBundleOptions;
    try {
      resolved = await resolveBundleOptions(rawOpts, (key) => cmd.getOptionValueSource(key));
    } catch (err: any) {
      if (err instanceof PromptCancelledError) {
        console.log(chalk.gray('\nCancelled.'));
        process.exit(130);
      }
      console.error(chalk.red(`❌ ${err.message}`));
      process.exit(1);
    }

    const { label, platform, entry, out: outDirRel, dev, root: rnRoot } = resolved;
    const platforms: Array<'android' | 'ios'> =
      platform === 'both' ? ['android', 'ios'] : [platform];

    const absoluteRnRoot = path.resolve(rnRoot);
    const absoluteOut = path.resolve(absoluteRnRoot, outDirRel);
    fs.mkdirSync(absoluteOut, { recursive: true });

    console.log(chalk.bold(`\n📦 OTA Bundle — ${chalk.cyan(label)}`));
    console.log(`   RN Root   : ${absoluteRnRoot}`);
    console.log(`   Platforms : ${platforms.join(', ')}`);
    console.log(`   Entry     : ${entry}`);
    console.log(`   Output    : ${absoluteOut}\n`);

    for (const plt of platforms) {
      await buildPlatform({ platform: plt, label, entry, outDir: absoluteOut, dev, rnRoot: absoluteRnRoot });
    }

    console.log(chalk.green('\n✅ Bundle complete.\n'));
  });

// ─── Build for one platform ───────────────────────────────────────────────────

async function buildPlatform(opts: {
  platform: 'android' | 'ios';
  label: string;
  entry: string;
  outDir: string;
  dev: boolean;
  rnRoot: string;
}) {
  const { platform, label, entry, outDir, dev, rnRoot } = opts;
  const bundleFile = platform === 'android' ? 'index.android.bundle' : 'main.jsbundle';
  const platformDir = path.join(outDir, `${label}-${platform}`);
  const bundleOutput = path.join(platformDir, bundleFile);
  const assetsOutput = path.join(platformDir, 'assets');

  fs.mkdirSync(platformDir, { recursive: true });

  // ── Step 1: react-native bundle ──────────────────────────────────────────
  const spinner = ora(`[${platform}] Bundling JS…`).start();

  // Resolve React Native CLI from the host app's node_modules (supports hoisted & local installs)
  let cliPath: string;
  try {
    cliPath = require.resolve('react-native/cli.js', { paths: [rnRoot] });
  } catch {
    spinner.fail(`[${platform}] Could not resolve react-native/cli.js from ${rnRoot}`);
    process.exit(1);
  }

  try {
    execFileSync(
      process.execPath,
      [
        cliPath,
        'bundle',
        '--platform',
        platform,
        '--dev',
        String(dev),
        '--entry-file',
        path.join(rnRoot, entry),
        '--bundle-output',
        bundleOutput,
        '--assets-dest',
        assetsOutput,
        '--reset-cache',
      ],
      {
        stdio: 'pipe',
        cwd: rnRoot, // MUST run from RN project root
      },
    );
    spinner.succeed(`[${platform}] Bundle created: ${bundleFile}`);
  } catch (err: any) {
    spinner.fail(`[${platform}] Bundle failed`);
    const stderr = err.stderr?.toString() ?? '';
    const stdout = err.stdout?.toString() ?? '';
    console.error(stderr || stdout || err.message);
    process.exit(1);
  }

  // ── Step 2: Write metadata.json ───────────────────────────────────────────
  const metadataPath = path.join(platformDir, 'metadata.json');
  fs.writeFileSync(
    metadataPath,
    JSON.stringify({ label, platform, bundleFile, builtAt: new Date().toISOString() }, null, 2),
  );

  // ── Step 3: ZIP ───────────────────────────────────────────────────────────
  const zipPath = path.join(outDir, `${label}-${platform}.zip`);
  const zipSpinner = ora(`[${platform}] Creating ZIP…`).start();
  await zipDirectory(platformDir, zipPath);
  zipSpinner.succeed(`[${platform}] ZIP created`);

  // ── Step 4: Compute hash ──────────────────────────────────────────────────
  const hash = sha256File(zipPath);
  const size = fs.statSync(zipPath).size;

  // Save manifest for publish command
  const manifestPath = path.join(outDir, `${label}-${platform}.manifest.json`);
  fs.writeFileSync(
    manifestPath,
    JSON.stringify({ label, platform, zipPath, hash, size }, null, 2),
  );

  console.log(chalk.gray(`   [${platform}] ZIP: ${zipPath}`));
  console.log(chalk.gray(`   [${platform}] SHA-256: ${hash}`));
  console.log(chalk.gray(`   [${platform}] Size: ${(size / 1024).toFixed(1)} KB`));
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function zipDirectory(sourceDir: string, outPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(outPath);
    const archive = archiver('zip', { zlib: { level: 9 } });
    output.on('close', resolve);
    archive.on('error', reject);
    archive.pipe(output);
    archive.directory(sourceDir, false);
    archive.finalize();
  });
}

function sha256File(filePath: string): string {
  const data = fs.readFileSync(filePath);
  return createHash('sha256').update(data).digest('hex');
}
