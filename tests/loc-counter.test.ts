import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { countLines, formatLocReport } from '../src/modules/dev/loc-counter.js';

let root: string;

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'nexus-loc-test-'));
  await mkdir(path.join(root, 'src'), { recursive: true });
  await writeFile(
    path.join(root, 'src', 'a.ts'),
    [
      '// header comment',
      'export const a = 1;',
      '',
      'export function f() {',
      '  return a;',
      '}',
    ].join('\n'),
    'utf8',
  );
  await writeFile(
    path.join(root, 'src', 'b.py'),
    ['# python comment', 'def main():', "    print('hi')", ''].join('\n'),
    'utf8',
  );
  await writeFile(path.join(root, 'README.md'), '# Title\n\nText\n', 'utf8');
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('loc counter', () => {
  it('counts code, comments and blanks per language', async () => {
    const report = await countLines(root);
    const ts = report.byLanguage.find((l) => l.language === 'TypeScript');
    const py = report.byLanguage.find((l) => l.language === 'Python');
    const md = report.byLanguage.find((l) => l.language === 'Markdown');

    expect(ts).toBeDefined();
    expect(ts!.files).toBe(1);
    expect(ts!.code).toBe(4);
    expect(ts!.comments).toBe(1);
    expect(ts!.blanks).toBe(1);

    expect(py).toBeDefined();
    expect(py!.code).toBe(2);
    expect(py!.comments).toBe(1);

    expect(md).toBeDefined();
    expect(md!.code).toBe(2);
    expect(report.totalCode).toBe(4 + 2 + 2);
  });

  it('formats a readable report', async () => {
    const report = await countLines(root);
    const text = formatLocReport(report);
    expect(text).toContain('TypeScript:');
    expect(text).toContain('Python:');
    expect(text).toContain('всего строк');
  });
});
