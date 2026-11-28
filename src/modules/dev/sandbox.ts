import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { loadEnv } from '../../config/env.js';
import { ConfigurationError } from '../../utils/errors.js';
import { childLogger } from '../../utils/logger.js';

const log = childLogger('sandbox');

export interface SandboxRunOptions {
  language: 'javascript' | 'typescript' | 'python';
  code: string;
  stdin?: string;
  timeoutSeconds?: number;
  files?: Array<{ name: string; content: string }>;
  networkDisabled?: boolean;
}

export interface SandboxRunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  workdir: string;
  durationMs: number;
}

const RUNNERS: Record<SandboxRunOptions['language'], { bin: string; args: string[] }> = {
  javascript: { bin: 'node', args: ['main.js'] },
  typescript: { bin: 'npx', args: ['--yes', 'tsx', 'main.ts'] },
  python: { bin: 'python3', args: ['main.py'] },
};

/**
 * Executes user code in an isolated Docker container:
 * no network, read-only filesystem except a single workdir, memory/CPU caps,
 * non-root user, hard timeout. If Docker is unavailable the code is NOT
 * executed on the host — we refuse instead (security requirement).
 */
export async function runInSandbox(options: SandboxRunOptions): Promise<SandboxRunResult> {
  const env = loadEnv();
  const started = Date.now();
  const workdir = await mkdtemp(path.join(tmpdir(), 'nexus-sandbox-'));

  const entry = { javascript: 'main.js', typescript: 'main.ts', python: 'main.py' }[
    options.language
  ];
  await writeFile(path.join(workdir, entry), options.code, 'utf8');
  for (const file of options.files ?? []) {
    const target = path.join(workdir, path.basename(file.name));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, file.content, 'utf8');
  }

  const runner = RUNNERS[options.language];
  const timeoutSeconds = options.timeoutSeconds ?? env.SANDBOX_TIMEOUT_SECONDS;
  const networkFlag = options.networkDisabled === false ? [] : ['--network', 'none'];

  const dockerArgs = [
    'run',
    '--rm',
    '--interactive',
    ...networkFlag,
    '--memory',
    `${env.SANDBOX_MEMORY_MB}m`,
    '--cpus',
    '0.5',
    '--pids-limit',
    '64',
    '--read-only',
    '--tmpfs',
    '/tmp:rw,size=32m',
    '--security-opt',
    'no-new-privileges',
    '--cap-drop',
    'ALL',
    '--user',
    '1000:1000',
    '-v',
    `${workdir}:/workspace:rw`,
    '-w',
    '/workspace',
    env.SANDBOX_DOCKER_IMAGE,
    runner.bin,
    ...runner.args,
  ];

  const result = await execDocker(dockerArgs, options.stdin ?? '', timeoutSeconds * 1000, workdir);
  return { ...result, workdir, durationMs: Date.now() - started };
}

async function execDocker(
  args: string[],
  stdin: string,
  timeoutMs: number,
  cleanupDir: string,
): Promise<SandboxRunResult> {
  return new Promise<SandboxRunResult>((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'] });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
      if (stdout.length > 100_000) child.kill('SIGKILL');
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 50_000) child.kill('SIGKILL');
    });

    child.on('error', (error) => {
      clearTimeout(timer);
      void rm(cleanupDir, { recursive: true, force: true });
      resolve({
        exitCode: null,
        stdout: '',
        stderr: `Sandbox unavailable (docker not running?): ${error.message}`,
        timedOut: false,
        durationMs: 0,
        workdir: '',
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      void rm(cleanupDir, { recursive: true, force: true }).catch((error) =>
        log.warn({ err: error }, 'sandbox cleanup failed'),
      );
      resolve({
        exitCode: code,
        stdout: stdout.slice(0, 20_000),
        stderr: stderr.slice(0, 10_000),
        timedOut,
        durationMs: 0,
        workdir: '',
      });
    });

    child.stdin.on('error', () => {
      /* ignore EPIPE */
    });
    child.stdin.end(stdin);
  });
}

export async function assertDockerAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn('docker', ['info', '--format', 'ok'], { stdio: 'ignore' });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });
}

export function sandboxUnavailableError(): ConfigurationError {
  return new ConfigurationError(
    'Docker is not available; user code execution is refused on the host',
    'Изолированная песочница недоступна (Docker не запущен). Выполнение пользовательского кода на основном сервере запрещено.',
  );
}
