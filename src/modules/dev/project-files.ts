import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

export interface ProjectFile {
  name: string;
  content: string;
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '__pycache__', '.venv']);
const MAX_FILES = 30;
const MAX_FILE_BYTES = 64 * 1024;
const TEXT_EXT = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.py',
  '.gd',
  '.sql',
  '.html',
  '.css',
  '.json',
  '.yml',
  '.yaml',
  '.md',
  '.sh',
  '.txt',
  '.toml',
  '.cfg',
]);

export async function readProjectFiles(root: string, maxFiles = MAX_FILES): Promise<ProjectFile[]> {
  const files: ProjectFile[] = [];
  const queue = [root];
  while (queue.length > 0 && files.length < maxFiles) {
    const current = queue.shift()!;
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        queue.push(full);
        continue;
      }
      if (!TEXT_EXT.has(path.extname(entry.name).toLowerCase())) continue;
      try {
        const info = await stat(full);
        if (info.size > MAX_FILE_BYTES) continue;
        const content = await readFile(full, 'utf8');
        files.push({ name: path.relative(root, full), content });
      } catch {
        continue;
      }
    }
  }
  return files;
}

export async function listProjectTree(root: string, depth = 3): Promise<string[]> {
  const lines: string[] = [];
  const walk = async (dir: string, level: number, prefix: string): Promise<void> => {
    if (level > depth || lines.length > 300) return;
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name.startsWith('.'))
        continue;
      lines.push(`${prefix}${entry.isDirectory() ? '📁' : '📄'} ${entry.name}`);
      if (entry.isDirectory()) {
        await walk(path.join(dir, entry.name), level + 1, `${prefix}  `);
      }
    }
  };
  await walk(root, 1, '');
  return lines;
}
