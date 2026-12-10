import { PassThrough } from 'stream';
import {
  RawBundleOptions,
  resolveBundleOptions,
} from '../cli/src/commands/bundle';
import { PromptCancelledError } from '../cli/src/prompts';

function makeDefaults(overrides: Partial<RawBundleOptions> = {}): RawBundleOptions {
  return {
    label: undefined,
    platform: 'both',
    entry: 'index.js',
    out: 'ota-output',
    root: '/app',
    dev: false,
    ...overrides,
  };
}

function runPrompted(
  rawOpts: RawBundleOptions,
  cliKeys: Array<keyof RawBundleOptions>,
  lines: string[],
  endAfter = false,
) {
  const input = new PassThrough();
  const output = new PassThrough();
  let capturedOutput = '';
  output.on('data', (chunk) => {
    capturedOutput += chunk.toString();
  });

  const sourceSet = new Set<string>(cliKeys);
  const promise = resolveBundleOptions(
    rawOpts,
    (k) => (sourceSet.has(k) ? 'cli' : 'default'),
    { input, output, isInteractive: true },
  );

  for (const line of lines) {
    input.write(`${line}\n`);
  }
  if (endAfter) {
    input.end();
  }

  return promise.then((resolved) => ({ resolved, output: capturedOutput }));
}

describe('ota bundle interactive prompting', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('asks for all fields one by one when no options are provided', async () => {
    const { resolved, output } = await runPrompted(makeDefaults(), [], [
      'v1.2.3',
      'android',
      'src/index.ts',
      'dist-ota',
      '/tmp/rn-app',
      'y',
    ]);

    expect(resolved).toEqual({
      label: 'v1.2.3',
      platform: 'android',
      entry: 'src/index.ts',
      out: 'dist-ota',
      root: '/tmp/rn-app',
      dev: true,
    });

    expect(output).toContain('Release label');
    expect(output).toContain('Platform');
    expect(output).toContain('JS entry file');
    expect(output).toContain('Output directory');
    expect(output).toContain('React Native project root');
    expect(output).toContain('Include React dev warnings?');
  });

  test('accepts defaults when user presses Enter on optional fields', async () => {
    const { resolved } = await runPrompted(makeDefaults(), [], [
      'v1.0.0',
      '',
      '',
      '',
      '',
      '',
    ]);

    expect(resolved).toEqual({
      label: 'v1.0.0',
      platform: 'both',
      entry: 'index.js',
      out: 'ota-output',
      root: process.cwd(),
      dev: false,
    });
  });

  test('skips fields already provided via CLI and prompts only for remaining fields', async () => {
    const { resolved, output } = await runPrompted(
      makeDefaults({ platform: 'ios', out: 'custom-out' }),
      ['platform', 'out'],
      ['v2.0.0', 'app.js', '/my/rn', 'n'],
    );

    expect(resolved).toEqual({
      label: 'v2.0.0',
      platform: 'ios',
      entry: 'app.js',
      out: 'custom-out',
      root: '/my/rn',
      dev: false,
    });

    expect(output).toContain('Release label');
    expect(output).not.toContain('Platform');
    expect(output).toContain('JS entry file');
    expect(output).not.toContain('Output directory');
    expect(output).toContain('React Native project root');
    expect(output).toContain('Include React dev warnings?');
  });

  test('re-prompts on invalid interactive answers', async () => {
    const { resolved } = await runPrompted(makeDefaults(), [], [
      '',
      'bad/label',
      'v1.0.1',
      'web',
      'IOS',
      '',
      '',
      '',
      'maybe',
      'yes',
    ]);

    expect(resolved).toEqual({
      label: 'v1.0.1',
      platform: 'ios',
      entry: 'index.js',
      out: 'ota-output',
      root: process.cwd(),
      dev: true,
    });
  });

  test('re-prompts instead of failing when CLI-provided label or platform is invalid in interactive mode', async () => {
    const { resolved, output } = await runPrompted(
      makeDefaults({ label: '../bad', platform: 'desktop' }),
      ['label', 'platform'],
      ['v1.0.2', 'android', '', '', '', ''],
    );

    expect(resolved.label).toBe('v1.0.2');
    expect(resolved.platform).toBe('android');
    expect(output).toContain('Release label');
    expect(output).toContain('Platform');
  });

  test('does not prompt when all options are validly provided via CLI', async () => {
    const { resolved, output } = await runPrompted(
      makeDefaults({
        label: 'v1.0.0',
        platform: 'android',
        entry: 'index.js',
        out: 'ota-output',
        root: '/app',
        dev: false,
      }),
      ['label', 'platform', 'entry', 'out', 'root', 'dev'],
      [],
    );

    expect(resolved).toEqual({
      label: 'v1.0.0',
      platform: 'android',
      entry: 'index.js',
      out: 'ota-output',
      root: '/app',
      dev: false,
    });
    expect(output).toBe('');
  });

  test('non-interactive mode fails when label is missing, and uses defaults when label is given', async () => {
    await expect(
      resolveBundleOptions(makeDefaults(), () => 'default', { isInteractive: false }),
    ).rejects.toThrow("Missing required option '-l, --label <label>'.");

    const resolved = await resolveBundleOptions(
      makeDefaults({ label: 'v1.0.0' }),
      (k) => (k === 'label' ? 'cli' : 'default'),
      { isInteractive: false },
    );

    expect(resolved).toEqual({
      label: 'v1.0.0',
      platform: 'both',
      entry: 'index.js',
      out: 'ota-output',
      root: '/app',
      dev: false,
    });
  });

  test('throws PromptCancelledError if input stream closes mid-prompt', async () => {
    await expect(runPrompted(makeDefaults(), [], [], true)).rejects.toBeInstanceOf(
      PromptCancelledError,
    );
  });
});
