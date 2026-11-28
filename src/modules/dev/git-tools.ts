import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ValidationError } from '../../utils/errors.js';

const run = promisify(execFile);

export interface GitStatusResult {
  branch: string;
  changes: string;
  clean: boolean;
}

async function git(cwd: string, args: string[]): Promise<string> {
  return run('git', args, { cwd, timeout: 30_000, maxBuffer: 10 * 1024 * 1024 }).then(
    (result) => result.stdout,
  );
}

export async function gitStatus(cwd: string): Promise<GitStatusResult> {
  const branch = (await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
  const changes = (await git(cwd, ['status', '--porcelain'])).trim();
  return { branch, changes, clean: changes.length === 0 };
}

export async function gitAddCommit(cwd: string, message: string): Promise<string> {
  if (message.trim().length === 0) {
    throw new ValidationError('Commit message must not be empty');
  }
  await git(cwd, ['add', '-A']);
  const result = await git(cwd, ['commit', '-m', message.slice(0, 500)]).catch((error) => {
    const text = String(error);
    if (text.includes('nothing to commit')) return 'Nothing to commit';
    throw error;
  });
  return result.trim();
}

export async function gitInit(cwd: string): Promise<void> {
  await git(cwd, ['init']).catch(() => undefined);
}

export async function gitLog(cwd: string, limit = 10): Promise<string> {
  return git(cwd, ['log', '--oneline', `-${limit}`]).catch(() => 'No commits yet');
}
