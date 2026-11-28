import { ConfigurationError } from '../../utils/errors.js';
import { childLogger } from '../../utils/logger.js';

const log = childLogger('github');

export interface RepoInfo {
  fullName: string;
  description: string | null;
  stars: number;
  defaultBranch: string;
  language: string | null;
  updatedAt: string;
}

export interface RepoFile {
  path: string;
  sha: string;
  size: number;
}

const API_BASE = 'https://api.github.com';

export class GitHubClient {
  private readonly token: string;

  constructor(token: string) {
    this.token = token;
  }

  public get configured(): boolean {
    return this.token.length > 0;
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'user-agent': 'NEXUS-AI/0.1',
    };
    if (this.configured) headers.Authorization = `Bearer ${this.token}`;
    return headers;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: Record<string, unknown>,
  ): Promise<T> {
    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: this.headers(),
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 404) {
      throw new ConfigurationError(`GitHub: not found: ${path}`, 'Ресурс GitHub не найден.');
    }
    if (!response.ok) {
      const text = await response.text();
      log.error({ status: response.status, path }, 'github api error');
      throw new ConfigurationError(
        `GitHub API ${response.status}: ${text.slice(0, 300)}`,
        'Ошибка GitHub API. Проверьте GITHUB_TOKEN и права доступа.',
      );
    }
    return (await response.json()) as T;
  }

  public async getRepo(owner: string, repo: string): Promise<RepoInfo> {
    const data = await this.request<{
      full_name: string;
      description: string | null;
      stargazers_count: number;
      default_branch: string;
      language: string | null;
      updated_at: string;
    }>('GET', `/repos/${owner}/${repo}`);
    return {
      fullName: data.full_name,
      description: data.description,
      stars: data.stargazers_count,
      defaultBranch: data.default_branch,
      language: data.language,
      updatedAt: data.updated_at,
    };
  }

  public async listFiles(owner: string, repo: string, ref?: string): Promise<RepoFile[]> {
    const data = await this.request<
      Array<{ path: string; sha: string; size: number; type: string }>
    >('GET', `/repos/${owner}/${repo}/git/trees/${ref ?? 'HEAD'}?recursive=1`);
    return data
      .filter((item) => item.type === 'blob')
      .map((item) => ({ path: item.path, sha: item.sha, size: item.size }));
  }

  public async getFileContent(
    owner: string,
    repo: string,
    filePath: string,
    ref?: string,
  ): Promise<string> {
    const data = await this.request<{ content?: string; encoding: string }>(
      'GET',
      `/repos/${owner}/${repo}/contents/${filePath}${ref ? `?ref=${ref}` : ''}`,
    );
    if (data.encoding === 'base64' && data.content) {
      return Buffer.from(data.content, 'base64').toString('utf8');
    }
    return data.content ?? '';
  }

  public async createBranch(
    owner: string,
    repo: string,
    branch: string,
    fromRef: string,
  ): Promise<void> {
    const source = await this.request<{ object: { sha: string } }>(
      'GET',
      `/repos/${owner}/${repo}/git/ref/heads/${fromRef}`,
    );
    await this.request('POST', `/repos/${owner}/${repo}/git/refs`, {
      ref: `refs/heads/${branch}`,
      sha: source.object.sha,
    });
  }

  public async commitFile(
    owner: string,
    repo: string,
    branch: string,
    filePath: string,
    content: string,
    message: string,
  ): Promise<string> {
    let sha: string | undefined;
    try {
      const existing = await this.request<{ sha: string }>(
        'GET',
        `/repos/${owner}/${repo}/contents/${filePath}?ref=${branch}`,
      );
      sha = existing.sha;
    } catch {
      sha = undefined;
    }
    const result = await this.request<{ commit: { sha: string } }>(
      'PUT',
      `/repos/${owner}/${repo}/contents/${filePath}`,
      {
        message,
        content: Buffer.from(content, 'utf8').toString('base64'),
        branch,
        ...(sha ? { sha } : {}),
      },
    );
    return result.commit.sha;
  }
}
