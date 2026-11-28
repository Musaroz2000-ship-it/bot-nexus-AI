import { webSearch } from '../../integrations/search/web-search.js';
import { fetchPage } from '../../integrations/browser/fetcher.js';
import { GitHubClient } from '../../integrations/github/github-client.js';
import { analyzeDns } from '../cyber/dns-analyzer.js';
import { countLines } from '../dev/loc-counter.js';
import { MemoryService } from '../memory/memory-service.js';
import { resolveProjectPath } from '../dev/project-manager.js';
import { ValidationError } from '../../utils/errors.js';

export interface ToolContext {
  userId: bigint;
  memory: MemoryService;
  github: GitHubClient;
}

export interface ToolOutput {
  ok: boolean;
  content: string;
  dangerous: boolean;
}

type ToolHandler = (ctx: ToolContext, input: string) => Promise<ToolOutput>;

const DANGEROUS_TOOLS = new Set<string>([]);

export const TOOL_HANDLERS: Record<string, ToolHandler> = {
  async web_search(_ctx, input) {
    if (!input.trim()) return { ok: false, content: 'Empty search query', dangerous: false };
    const results = await webSearch(input.trim(), 5);
    const content =
      results.length === 0
        ? 'No results.'
        : results.map((r) => `${r.title}\n${r.url}\n${r.snippet}`).join('\n---\n');
    return { ok: true, content, dangerous: false };
  },

  async fetch_page(_ctx, input) {
    const url = input.trim();
    if (!/^https?:\/\//i.test(url)) {
      return { ok: false, content: 'URL must start with http(s)://', dangerous: false };
    }
    const page = await fetchPage(url);
    return { ok: true, content: `Title: ${page.title ?? '?'}\n${page.text}`, dangerous: false };
  },

  async memory_save(ctx, input) {
    if (!input.trim()) return { ok: false, content: 'Empty note', dangerous: false };
    const [title, ...rest] = input.split('\n');
    const entry = await ctx.memory.save({
      userId: ctx.userId,
      title: (title ?? 'note').slice(0, 100),
      content: rest.join('\n') || (title ?? ''),
      kind: 'note',
      source: 'agent',
    });
    return { ok: true, content: `Saved memory #${entry.id}`, dangerous: false };
  },

  async memory_search(ctx, input) {
    const results = await ctx.memory.searchSemantic(ctx.userId, input.trim(), 5);
    const content =
      results.length === 0
        ? 'No memories found.'
        : results.map((r) => `[${r.category}] ${r.title}: ${r.content.slice(0, 300)}`).join('\n');
    return { ok: true, content, dangerous: false };
  },

  async dev_loc(ctx, _input) {
    const root = await resolveProjectPath(ctx.userId, 'default').catch(() => null);
    if (!root) return { ok: false, content: 'No default project exists yet.', dangerous: false };
    const report = await countLines(root);
    return {
      ok: true,
      content: `Files: ${report.totalFiles}, code lines: ${report.totalCode}`,
      dangerous: false,
    };
  },

  async cyber_dns(_ctx, input) {
    const target = input.trim().split(/\s+/)[0] ?? '';
    if (!target) return { ok: false, content: 'No domain given', dangerous: false };
    const dns = await analyzeDns(target);
    return {
      ok: dns.resolved,
      content: dns.resolved ? `Addresses: ${dns.addresses.join(', ')}` : 'Domain does not resolve.',
      dangerous: false,
    };
  },

  async github_repo(ctx, input) {
    const [owner, repo] = input.trim().split('/');
    if (!owner || !repo) {
      return { ok: false, content: 'Expected owner/repo', dangerous: false };
    }
    const info = await ctx.github.getRepo(owner, repo.replace(/\.git$/, ''));
    return {
      ok: true,
      content: `${info.fullName}: ${info.description ?? 'no description'}, stars: ${info.stars}, language: ${info.language ?? '?'}, default branch: ${info.defaultBranch}`,
      dangerous: false,
    };
  },

  async report(_ctx, input) {
    return { ok: true, content: input, dangerous: false };
  },
};

export async function runTool(tool: string, ctx: ToolContext, input: string): Promise<ToolOutput> {
  const handler = TOOL_HANDLERS[tool];
  if (!handler) {
    throw new ValidationError(`Unknown agent tool: ${tool}`);
  }
  return handler(ctx, input);
}

export function isDangerousTool(tool: string): boolean {
  return DANGEROUS_TOOLS.has(tool);
}
