import * as readline from 'readline';

export interface PromptIO {
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  isInteractive?: boolean;
}

export class PromptCancelledError extends Error {
  constructor() {
    super('Prompt cancelled');
    this.name = 'PromptCancelledError';
  }
}

export interface Prompter {
  ask(question: string): Promise<string>;
  close(): void;
}

export function createPrompter(
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
): Prompter {
  const rl = readline.createInterface({ input, output });
  const bufferedLines: string[] = [];
  let pendingResolve: ((line: string) => void) | null = null;
  let pendingReject: ((err: Error) => void) | null = null;
  let closed = false;

  rl.on('line', (line) => {
    if (pendingResolve) {
      const resolve = pendingResolve;
      pendingResolve = null;
      pendingReject = null;
      resolve(line);
    } else {
      bufferedLines.push(line);
    }
  });

  const cancel = () => {
    closed = true;
    if (pendingReject) {
      const reject = pendingReject;
      pendingResolve = null;
      pendingReject = null;
      reject(new PromptCancelledError());
    }
  };

  rl.on('SIGINT', cancel);
  rl.on('close', cancel);

  return {
    ask(question: string): Promise<string> {
      output.write(question);
      if (bufferedLines.length > 0) {
        return Promise.resolve(bufferedLines.shift()!);
      }
      if (closed) {
        return Promise.reject(new PromptCancelledError());
      }
      return new Promise<string>((resolve, reject) => {
        pendingResolve = resolve;
        pendingReject = reject;
      });
    },
    close() {
      closed = true;
      rl.close();
    },
  };
}

export async function askText(
  prompter: Prompter,
  label: string,
  opts: {
    defaultValue?: string;
    validate?: (value: string) => string | null;
    transform?: (value: string) => string;
    onError?: (message: string) => void;
  } = {},
): Promise<string> {
  const { defaultValue, validate, transform = (v) => v.trim(), onError = (msg) => console.error(msg) } = opts;
  const suffix = defaultValue !== undefined ? ` [${defaultValue}]` : '';
  const question = `${label}${suffix}: `;

  while (true) {
    const raw = await prompter.ask(question);
    const trimmed = raw.trim();
    const candidate = trimmed === '' && defaultValue !== undefined ? defaultValue : transform(raw);

    if (!candidate && defaultValue === undefined) {
      onError('Value is required.');
      continue;
    }

    if (validate) {
      const error = validate(candidate);
      if (error) {
        onError(error);
        continue;
      }
    }

    return candidate;
  }
}

export async function askBoolean(
  prompter: Prompter,
  label: string,
  defaultValue: boolean,
  onError: (message: string) => void = (msg) => console.error(msg),
): Promise<boolean> {
  const hint = defaultValue ? 'Y/n' : 'y/N';
  const question = `${label} (${hint}): `;

  while (true) {
    const raw = (await prompter.ask(question)).trim().toLowerCase();
    if (raw === '') {
      return defaultValue;
    }
    if (raw === 'y' || raw === 'yes' || raw === 'true') {
      return true;
    }
    if (raw === 'n' || raw === 'no' || raw === 'false') {
      return false;
    }
    onError('Please enter y or n.');
  }
}
