import { sanitizeUntrusted } from '../../security/prompt-injection.js';
export const SUPPORTED_LANGUAGES = [
    'javascript',
    'typescript',
    'python',
    'gdscript',
    'sql',
    'html',
    'css',
];
const SYSTEM_PROMPT = `You are NEXUS DEV, an expert software engineer inside a Telegram AI platform.
Rules:
- Produce complete, runnable files, not snippets.
- Prefer standard library and minimal dependencies.
- Follow the target language idioms; include minimal error handling.
- Answer in the user's language for explanations, but keep code identifiers in English.`;
export class DevService {
    core;
    constructor(core) {
        this.core = core;
    }
    async generateCode(input) {
        const { client, model } = await this.core.aiForUser(input.userId, 'dev');
        const contextBlock = input.contextFiles && input.contextFiles.length > 0
            ? `\n\nExisting files:\n${input.contextFiles
                .map((f) => `--- ${f.name} ---\n${sanitizeUntrusted(f.content.slice(0, 4000))}`)
                .join('\n')}`
            : '';
        const messages = [
            { role: 'system', content: SYSTEM_PROMPT },
            {
                role: 'user',
                content: `Create a complete solution. Language: ${input.language}.
Return STRICT JSON: {"files": [{"name": "...", "content": "..."}], "explanation": "..."}

Task: ${sanitizeUntrusted(input.task)}${contextBlock}`,
            },
        ];
        const response = await client.chat({
            model,
            messages,
            jsonMode: true,
            userId: input.userId,
            module: 'dev',
            maxTokens: 4096,
        });
        return parseGeneratedFiles(response.content);
    }
    async reviewCode(userId, files, goal) {
        const { client, model } = await this.core.aiForUser(userId, 'dev');
        const codeBlock = files
            .map((f) => `--- ${f.name} ---\n${sanitizeUntrusted(f.content.slice(0, 6000))}`)
            .join('\n');
        const response = await client.chat({
            model,
            messages: [
                {
                    role: 'system',
                    content: `${SYSTEM_PROMPT}\nYou are now reviewing existing code for bugs, security issues and refactoring opportunities.`,
                },
                {
                    role: 'user',
                    content: `Review goal: ${sanitizeUntrusted(goal)}
Return STRICT JSON: {"summary": "...", "issues": ["..."]}

Code:
${codeBlock}`,
                },
            ],
            jsonMode: true,
            userId,
            module: 'dev',
            maxTokens: 2048,
        });
        try {
            const parsed = JSON.parse(response.content);
            return {
                summary: parsed.summary ?? 'Обзор завершён.',
                issues: Array.isArray(parsed.issues) ? parsed.issues.map(String) : [],
            };
        }
        catch {
            return { summary: response.content.slice(0, 2000), issues: [] };
        }
    }
    async generateDocumentation(userId, files, projectName) {
        const { client, model } = await this.core.aiForUser(userId, 'dev');
        const codeBlock = files
            .map((f) => `--- ${f.name} ---\n${sanitizeUntrusted(f.content.slice(0, 4000))}`)
            .join('\n');
        const response = await client.chat({
            model,
            messages: [
                { role: 'system', content: SYSTEM_PROMPT },
                {
                    role: 'user',
                    content: `Write a README.md in Markdown for project "${projectName}". Include: purpose, structure, setup, usage.

Code:
${codeBlock}`,
                },
            ],
            userId,
            module: 'dev',
            maxTokens: 2048,
        });
        return response.content;
    }
}
export function parseGeneratedFiles(content) {
    const jsonStart = content.indexOf('{');
    const jsonEnd = content.lastIndexOf('}');
    if (jsonStart === -1 || jsonEnd === -1) {
        return { files: [{ name: 'output.txt', content }], explanation: '' };
    }
    try {
        const parsed = JSON.parse(content.slice(jsonStart, jsonEnd + 1));
        const files = (parsed.files ?? [])
            .filter((f) => typeof f.name === 'string' && typeof f.content === 'string')
            .map((f) => ({ name: sanitizeFileName(f.name), content: f.content }));
        if (files.length === 0) {
            return { files: [{ name: 'output.txt', content }], explanation: '' };
        }
        return {
            files,
            explanation: typeof parsed.explanation === 'string' ? parsed.explanation : '',
        };
    }
    catch {
        return { files: [{ name: 'output.txt', content }], explanation: '' };
    }
}
export function sanitizeFileName(name) {
    const cleaned = name.replace(/\\/g, '/').replace(/\.\.+/g, '.').replace(/^\/+/, '');
    return cleaned.length > 0 ? cleaned : 'file.txt';
}
//# sourceMappingURL=dev-service.js.map