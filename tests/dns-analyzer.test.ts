import { describe, expect, it } from 'vitest';
import { extractText } from '../src/integrations/browser/fetcher.js';

describe('browser fetcher: html extraction', () => {
  it('extracts title and visible text', () => {
    const html = [
      '<html><head><title>Test Page</title></head><body>',
      '<script>alert(1)</script>',
      '<style>body{}</style>',
      '<h1>Hello</h1><p>World &amp; more</p>',
      '</body></html>',
    ].join('');
    const result = extractText(html);
    expect(result.title).toBe('Test Page');
    expect(result.text).toContain('Hello');
    expect(result.text).toContain('World & more');
    expect(result.text).not.toContain('alert');
  });

  it('keeps line structure for block elements', () => {
    const html = '<div>one</div><div>two</div>';
    const result = extractText(html);
    expect(result.text).toContain('one');
    expect(result.text).toContain('two');
  });
});
