import { describe, expect, it } from 'vitest';
import { parseGeneratedFiles, sanitizeFileName } from '../src/modules/dev/dev-service.js';
import { normalizeVector, toVectorLiteral } from '../src/modules/memory/memory-service.js';
import { userProjectDir } from '../src/modules/dev/project-manager.js';
import { ValidationError } from '../src/utils/errors.js';
import { SUPPORTED_LANGUAGES } from '../src/modules/dev/dev-service.js';

describe('dev: generated file parsing', () => {
  it('parses strict JSON with files', () => {
    const result = parseGeneratedFiles(
      JSON.stringify({
        files: [{ name: 'index.js', content: 'console.log(1);' }],
        explanation: 'done',
      }),
    );
    expect(result.files).toHaveLength(1);
    expect(result.files[0]!.name).toBe('index.js');
    expect(result.explanation).toBe('done');
  });

  it('extracts JSON embedded in prose', () => {
    const result = parseGeneratedFiles(
      'Вот результат:\n{"files":[{"name":"a.py","content":"x=1"}],"explanation":"ok"}\nГотово.',
    );
    expect(result.files[0]!.name).toBe('a.py');
  });

  it('falls back to raw text output', () => {
    const result = parseGeneratedFiles('plain text answer');
    expect(result.files).toHaveLength(1);
    expect(result.files[0]!.content).toBe('plain text answer');
  });
});

describe('dev: file name sanitization', () => {
  it('prevents path traversal', () => {
    expect(sanitizeFileName('../../etc/passwd')).not.toContain('..');
    expect(sanitizeFileName('/abs/path/file.ts')).toBe('abs/path/file.ts');
  });
});

describe('dev: project name validation', () => {
  it('rejects traversal and bad characters', () => {
    expect(() => userProjectDir(1n, '../escape')).toThrow(ValidationError);
    expect(() => userProjectDir(1n, 'bad name!')).toThrow(ValidationError);
    expect(userProjectDir(1n, 'my-app_v2')).toContain('my-app_v2');
  });
});

describe('dev: supported languages', () => {
  it('covers the requested set', () => {
    for (const language of [
      'javascript',
      'typescript',
      'python',
      'gdscript',
      'sql',
      'html',
      'css',
    ]) {
      expect(SUPPORTED_LANGUAGES).toContain(language);
    }
  });
});

describe('memory: vector normalization', () => {
  it('pads short embeddings', () => {
    const result = normalizeVector([0.1, 0.2]);
    expect(result).toHaveLength(1536);
    expect(result[0]).toBeCloseTo(0.1);
    expect(result[1535]).toBe(0);
  });

  it('truncates long embeddings', () => {
    const long = Array.from({ length: 2000 }, (_, i) => i);
    const result = normalizeVector(long);
    expect(result).toHaveLength(1536);
    expect(result[0]).toBe(0);
  });

  it('produces a pgvector literal', () => {
    expect(toVectorLiteral([1, 2, 3])).toMatch(/^\[1,2,3(,0)*\]$/);
  });
});
