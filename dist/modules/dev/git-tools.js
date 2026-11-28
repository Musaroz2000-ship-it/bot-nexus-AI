import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ValidationError } from '../../utils/errors.js';
const run = promisify(execFile);
async function git(cwd, args) {
    return run('git', args, { cwd, timeout: 30_000, maxBuffer: 10 * 1024 * 1024 }).then((result) => result.stdout);
}
export async function gitStatus(cwd) {
    const branch = (await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
    const changes = (await git(cwd, ['status', '--porcelain'])).trim();
    return { branch, changes, clean: changes.length === 0 };
}
export async function gitAddCommit(cwd, message) {
    if (message.trim().length === 0) {
        throw new ValidationError('Commit message must not be empty');
    }
    await git(cwd, ['add', '-A']);
    const result = await git(cwd, ['commit', '-m', message.slice(0, 500)]).catch((error) => {
        const text = String(error);
        if (text.includes('nothing to commit'))
            return 'Nothing to commit';
        throw error;
    });
    return result.trim();
}
export async function gitInit(cwd) {
    await git(cwd, ['init']).catch(() => undefined);
}
export async function gitLog(cwd, limit = 10) {
    return git(cwd, ['log', '--oneline', `-${limit}`]).catch(() => 'No commits yet');
}
//# sourceMappingURL=git-tools.js.map