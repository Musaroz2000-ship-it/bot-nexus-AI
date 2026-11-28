import { fetchPage } from '../browser/fetcher.js';
/**
 * Lightweight web search based on DuckDuckGo HTML endpoint (no API key needed).
 * For production-grade search plug in SearxNG, Brave Search or SerpAPI by
 * implementing this same interface.
 */
export async function webSearch(query, limit = 5) {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const page = await fetchPage(url);
    if (!page.text)
        return [];
    const results = [];
    const anchorRe = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let match;
    while ((match = anchorRe.exec(page.text)) !== null && results.length < limit) {
        const rawUrl = match[1] ?? '';
        const title = stripTags(match[2] ?? '');
        const resolved = resolveDdgUrl(rawUrl);
        if (!resolved || !title)
            continue;
        results.push({ title, url: resolved, snippet: '' });
    }
    const snippetRe = /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
    let index = 0;
    let snippetMatch;
    while ((snippetMatch = snippetRe.exec(page.text)) !== null && index < results.length) {
        results[index].snippet = stripTags(snippetMatch[1] ?? '');
        index += 1;
    }
    return results;
}
function resolveDdgUrl(raw) {
    if (raw.startsWith('//duckduckgo.com/l/') || raw.startsWith('/l/')) {
        const uddg = /[?&]uddg=([^&]+)/.exec(raw);
        if (uddg?.[1])
            return decodeURIComponent(uddg[1]);
        return null;
    }
    if (raw.startsWith('http'))
        return raw;
    return null;
}
function stripTags(html) {
    return html
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}
//# sourceMappingURL=web-search.js.map