import { ConfigurationError } from '../../utils/errors.js';
import { childLogger } from '../../utils/logger.js';
const log = childLogger('github');
const API_BASE = 'https://api.github.com';
export class GitHubClient {
    token;
    constructor(token) {
        this.token = token;
    }
    get configured() {
        return this.token.length > 0;
    }
    headers() {
        const headers = {
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'user-agent': 'NEXUS-AI/0.1',
        };
        if (this.configured)
            headers.Authorization = `Bearer ${this.token}`;
        return headers;
    }
    async request(method, path, body) {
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
            throw new ConfigurationError(`GitHub API ${response.status}: ${text.slice(0, 300)}`, 'Ошибка GitHub API. Проверьте GITHUB_TOKEN и права доступа.');
        }
        return (await response.json());
    }
    async getRepo(owner, repo) {
        const data = await this.request('GET', `/repos/${owner}/${repo}`);
        return {
            fullName: data.full_name,
            description: data.description,
            stars: data.stargazers_count,
            defaultBranch: data.default_branch,
            language: data.language,
            updatedAt: data.updated_at,
        };
    }
    async listFiles(owner, repo, ref) {
        const data = await this.request('GET', `/repos/${owner}/${repo}/git/trees/${ref ?? 'HEAD'}?recursive=1`);
        return data
            .filter((item) => item.type === 'blob')
            .map((item) => ({ path: item.path, sha: item.sha, size: item.size }));
    }
    async getFileContent(owner, repo, filePath, ref) {
        const data = await this.request('GET', `/repos/${owner}/${repo}/contents/${filePath}${ref ? `?ref=${ref}` : ''}`);
        if (data.encoding === 'base64' && data.content) {
            return Buffer.from(data.content, 'base64').toString('utf8');
        }
        return data.content ?? '';
    }
    async createBranch(owner, repo, branch, fromRef) {
        const source = await this.request('GET', `/repos/${owner}/${repo}/git/ref/heads/${fromRef}`);
        await this.request('POST', `/repos/${owner}/${repo}/git/refs`, {
            ref: `refs/heads/${branch}`,
            sha: source.object.sha,
        });
    }
    async commitFile(owner, repo, branch, filePath, content, message) {
        let sha;
        try {
            const existing = await this.request('GET', `/repos/${owner}/${repo}/contents/${filePath}?ref=${branch}`);
            sha = existing.sha;
        }
        catch {
            sha = undefined;
        }
        const result = await this.request('PUT', `/repos/${owner}/${repo}/contents/${filePath}`, {
            message,
            content: Buffer.from(content, 'utf8').toString('base64'),
            branch,
            ...(sha ? { sha } : {}),
        });
        return result.commit.sha;
    }
}
//# sourceMappingURL=github-client.js.map