import { sanitizeUntrusted } from '../../security/prompt-injection.js';

export interface FetchResult {
  url: string;
  finalUrl: string;
  status: number;
  title: string | null;
  text: string;
  truncated: boolean;
}

const MAX_BYTES = 400_000;

export async function fetchPage(url: string): Promise<FetchResult> {
  const parsed = new URL(url);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only http/https URLs are allowed');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'user-agent':
          'Mozilla/5.0 (compatible; NEXUS-AI/0.1; +https://github.com/Musaroz2000-ship-it/bot-nexus-AI)',
        accept: 'text/html,application/xhtml+xml,text/plain',
      },
    });
    const raw = await response.text();
    const clipped = raw.length > MAX_BYTES ? raw.slice(0, MAX_BYTES) : raw;
    const { text, title, truncated } = extractText(clipped);
    return {
      url: parsed.toString(),
      finalUrl: response.url,
      status: response.status,
      title,
      text: text.slice(0, 8000),
      truncated: truncated || raw.length > MAX_BYTES,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function extractText(html: string): {
  text: string;
  title: string | null;
  truncated: boolean;
} {
  const titleMatch = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
  const title = titleMatch ? decodeEntities(titleMatch[1]?.trim() ?? '') : null;

  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeEntities(withoutScripts)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { text, title, truncated: false };
}

function decodeEntities(input: string): string {
  const named: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&nbsp;': ' ',
  };
  return input
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (entity) => named[entity] ?? entity)
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

export function safeWrap(content: string): string {
  return sanitizeUntrusted(content);
}
