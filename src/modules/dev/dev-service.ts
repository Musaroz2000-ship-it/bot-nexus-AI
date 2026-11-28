import type { NexusCore } from '../../core/nexus-core.js';
import type { ChatMessage } from '../../ai/openrouter-client.js';
import { sanitizeUntrusted } from '../../security/prompt-injection.js';

export const SUPPORTED_LANGUAGES = [
  'javascript',
  'typescript',
  'python',
  'gdscript',
  'sql',
  'html',
  'css',
] as const;

export type DevLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export interface GenerateCodeInput {
  userId: bigint;
  task: string;
  language: DevLanguage;
  contextFiles?: Array<{ name: string; content: string }>;
}

export interface CodeReviewResult {
  summary: string;
  issues: string[];
}

const SYSTEM_PROMPT = `You are NEXUS DEV, an expert software engineer inside a Telegram AI platform.
Rules:
- Produce complete, runnable files, not snippets.
- Prefer standard library and minimal dependencies.
- Follow the target language idioms; include minimal error handling.
- Answer in the user's language for explanations, but keep code identifiers in English.`;

export class DevService {
  constructor(private readonly core: NexusCore) {}

  public async generateCode(
    input: GenerateCodeInput,
  ): Promise<{ files: Array<{ name: string; content: string }>; explanation: string }> {
    const model = await this.resolveModel(input.userId, 'dev');
    const contextBlock =
      input.contextFiles && input.contextFiles.length > 0
        ? `\n\nExisting files:\n${input.contextFiles
            .map((f) => `--- ${f.name} ---\n${sanitizeUntrusted(f.content.slice(0, 4000))}`)
            .join('\n')}`
        : '';

    const messages: ChatMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: `Create a complete solution. Language: ${input.language}.
Return STRICT JSON: {"files": [{"name": "...", "content": "..."}], "explanation": "..."}

Task: ${sanitizeUntrusted(input.task)}${contextBlock}`,
      },
    ];

    const response = await this.core.ai.chat({
      model,
      messages,
      jsonMode: true,
      userId: input.userId,
      module: 'dev',
      maxTokens: 4096,
    });

    return parseGeneratedFiles(response.content);
  }

  public async reviewCode(
    userId: bigint,
    files: Array<{ name: string; content: string }>,
    goal: string,
  ): Promise<CodeReviewResult> {
    const model = await this.resolveModel(userId, 'dev');
    const codeBlock = files
      .map((f) => `--- ${f.name} ---\n${sanitizeUntrusted(f.content.slice(0, 6000))}`)
      .join('\n');

    const response = await this.core.ai.chat({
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
      const parsed = JSON.parse(response.content) as Partial<CodeReviewResult>;
      return {
        summary: parsed.summary ?? 'Обзор завершён.',
        issues: Array.isArray(parsed.issues) ? parsed.issues.map(String) : [],
      };
    } catch {
      return { summary: response.content.slice(0, 2000), issues: [] };
    }
  }

  public async generateDocumentation(
    userId: bigint,
    files: Array<{ name: string; content: string }>,
    projectName: string,
  ): Promise<string> {
    const model = await this.resolveModel(userId, 'dev');
    const codeBlock = files
      .map((f) => `--- ${f.name} ---\n${sanitizeUntrusted(f.content.slice(0, 4000))}`)
      .join('\n');

    const response = await this.core.ai.chat({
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

  private async resolveModel(userId: bigint, module: 'dev' | 'chat'): Promise<string> {
    const settings = await this.core.prisma.userSettings.findUnique({
      where: { userId },
    });
    const defaults = {
      dev: this.core.env.OPENROUTER_DEV_MODEL,
      chat: this.core.env.OPENROUTER_CHAT_MODEL,
    };
    if (module === 'dev') return settings?.devModel ?? defaults.dev;
    return settings?.chatModel ?? defaults.chat;
  }
}

export function parseGeneratedFiles(content: string): {
  files: Array<{ name: string; content: string }>;
  explanation: string;
} {
  const jsonStart = content.indexOf('{');
  const jsonEnd = content.lastIndexOf('}');
  if (jsonStart === -1 || jsonEnd === -1) {
    return { files: [{ name: 'output.txt', content }], explanation: '' };
  }
  try {
    const parsed = JSON.parse(content.slice(jsonStart, jsonEnd + 1)) as {
      files?: Array<{ name?: unknown; content?: unknown }>;
      explanation?: unknown;
    };
    const files = (parsed.files ?? [])
      .filter(
        (f): f is { name: string; content: string } =>
          typeof f.name === 'string' && typeof f.content === 'string',
      )
      .map((f) => ({ name: sanitizeFileName(f.name), content: f.content }));
    if (files.length === 0) {
      return { files: [{ name: 'output.txt', content }], explanation: '' };
    }
    return {
      files,
      explanation: typeof parsed.explanation === 'string' ? parsed.explanation : '',
    };
  } catch {
    return { files: [{ name: 'output.txt', content }], explanation: '' };
  }
}

export function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/\\/g, '/').replace(/\.\.+/g, '.').replace(/^\/+/, '');
  return cleaned.length > 0 ? cleaned : 'file.txt';
}
