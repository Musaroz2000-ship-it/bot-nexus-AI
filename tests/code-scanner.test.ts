import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scanCode, formatFindings } from '../src/modules/cyber/code-scanner.js';

let root: string;

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'nexus-scan-test-'));
  await mkdir(path.join(root, 'app'), { recursive: true });
  await mkdir(path.join(root, 'node_modules'), { recursive: true });
  await writeFile(
    path.join(root, 'app', 'vulnerable.js'),
    [
      'const apiKey = "sk-live-abcdef1234567890";',
      'const q = "SELECT * FROM users WHERE id = " + req.params.id;',
      'eval(userInput);',
      'db.query(`SELECT ${x}`);',
      'element.innerHTML = data;',
      'createHash("md5").update(password);',
    ].join('\n'),
    'utf8',
  );
  await writeFile(
    path.join(root, 'node_modules', 'dep.js'),
    'const secret = "aaaaaaaaaaaaaaaaaaaa";',
    'utf8',
  );
  await writeFile(path.join(root, 'app', 'clean.ts'), 'export const ok = 1;\n', 'utf8');
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('code scanner', () => {
  it('finds planted vulnerabilities', async () => {
    const result = await scanCode(root);
    const rules = result.findings.map((f) => f.rule);
    expect(rules).toContain('hardcoded-secret');
    expect(rules).toContain('sql-concat');
    expect(rules).toContain('eval-usage');
    expect(rules).toContain('dangerous-html');
    expect(rules).toContain('weak-crypto');
    expect(result.filesScanned).toBeGreaterThanOrEqual(2);
  });

  it('skips node_modules', async () => {
    const result = await scanCode(root);
    expect(result.findings.some((f) => f.file.includes('node_modules'))).toBe(false);
  });

  it('summarizes by severity', async () => {
    const result = await scanCode(root);
    expect(result.summary['critical']).toBeGreaterThan(0);
    expect(result.summary['high']).toBeGreaterThan(0);
  });

  it('formats findings with recommendations', async () => {
    const result = await scanCode(root);
    const text = formatFindings(result.findings);
    expect(text).toContain('[CRITICAL]');
    expect(text).toContain('переменные окружения');
  });

  it('returns empty text for a clean project', async () => {
    const empty = await mkdtemp(path.join(tmpdir(), 'nexus-clean-'));
    try {
      const result = await scanCode(empty);
      expect(result.findings).toHaveLength(0);
      expect(formatFindings(result.findings)).toContain('не найдено');
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });
});
