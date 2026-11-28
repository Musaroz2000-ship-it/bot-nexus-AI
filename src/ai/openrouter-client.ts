import { estimateCostUsd } from './model-registry.js';
import { UpstreamError } from '../utils/errors.js';
import { childLogger } from '../utils/logger.js';

const log = childLogger('openrouter');

export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatOptions {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  userId?: bigint;
  module?: string;
}

export interface ChatResult {
  content: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
}

export interface EmbeddingResult {
  embedding: number[];
  model: string;
  totalTokens: number;
}

interface OpenRouterChoice {
  message?: { content?: string | null };
}

interface OpenRouterChatResponse {
  model?: string;
  choices?: OpenRouterChoice[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

interface OpenRouterEmbeddingResponse {
  data?: Array<{ embedding?: number[] }>;
  usage?: { total_tokens?: number };
}

interface OpenRouterErrorResponse {
  error?: { message?: string; code?: number };
}

export interface UsageSink {
  record(event: {
    userId?: bigint;
    module: string;
    model: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costUsd: number;
  }): Promise<void>;
}

export class OpenRouterClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly usageSink: UsageSink | null;
  private readonly maxRetries = 3;

  constructor(params: { baseUrl: string; apiKey: string; usageSink?: UsageSink | null }) {
    this.baseUrl = params.baseUrl.replace(/\/$/, '');
    this.apiKey = params.apiKey;
    this.usageSink = params.usageSink ?? null;
  }

  public get configured(): boolean {
    return this.apiKey.length > 0 && !this.apiKey.startsWith('put-');
  }

  public withKey(apiKey: string): OpenRouterClient {
    return new OpenRouterClient({
      baseUrl: this.baseUrl,
      apiKey,
      usageSink: this.usageSink,
    });
  }

  public async chat(options: ChatOptions): Promise<ChatResult> {
    if (!this.configured) {
      throw new UpstreamError(
        'OpenRouter API key is not configured',
        'AI не настроен: задайте OPENROUTER_API_KEY в переменных окружения.',
      );
    }

    const body: Record<string, unknown> = {
      model: options.model,
      messages: options.messages,
      temperature: options.temperature ?? 0.4,
      max_tokens: options.maxTokens ?? 2048,
    };
    if (options.jsonMode) {
      body.response_format = { type: 'json_object' };
    }

    const response = await this.requestWithRetry<OpenRouterChatResponse>('/chat/completions', body);
    const choice = response.choices?.[0];
    const content = choice?.message?.content ?? '';

    const promptTokens = response.usage?.prompt_tokens ?? 0;
    const completionTokens = response.usage?.completion_tokens ?? 0;
    const totalTokens = response.usage?.total_tokens ?? promptTokens + completionTokens;
    const model = response.model ?? options.model;
    const costUsd = estimateCostUsd(model, promptTokens, completionTokens);

    if (this.usageSink) {
      await this.usageSink
        .record({
          userId: options.userId,
          module: options.module ?? 'general',
          model,
          promptTokens,
          completionTokens,
          totalTokens,
          costUsd,
        })
        .catch((error) => log.error({ err: error }, 'failed to record usage'));
    }

    return { content, model, promptTokens, completionTokens, totalTokens, costUsd };
  }

  public async embed(input: string, model: string): Promise<EmbeddingResult> {
    if (!this.configured) {
      throw new UpstreamError(
        'OpenRouter API key is not configured',
        'AI не настроен: задайте OPENROUTER_API_KEY.',
      );
    }
    const response = await this.requestWithRetry<OpenRouterEmbeddingResponse>('/embeddings', {
      model,
      input,
    });
    const embedding = response.data?.[0]?.embedding;
    if (!embedding || !Array.isArray(embedding)) {
      throw new UpstreamError('OpenRouter returned no embedding vector');
    }
    const totalTokens = response.usage?.total_tokens ?? 0;
    return { embedding, model, totalTokens };
  }

  private async requestWithRetry<T>(path: string, body: Record<string, unknown>): Promise<T> {
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= this.maxRetries; attempt += 1) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 120_000);
        try {
          const response = await fetch(`${this.baseUrl}${path}`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${this.apiKey}`,
              'Content-Type': 'application/json',
              'HTTP-Referer': 'https://github.com/Musaroz2000-ship-it/bot-nexus-AI',
              'X-Title': 'NEXUS AI',
            },
            body: JSON.stringify(body),
            signal: controller.signal,
          });

          if (response.status === 429 || response.status >= 500) {
            lastError = new UpstreamError(`OpenRouter HTTP ${response.status}`);
            await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
            continue;
          }

          const payload = (await response.json()) as
            OpenRouterChatResponse | OpenRouterErrorResponse;

          if (!response.ok) {
            const message =
              (payload as OpenRouterErrorResponse).error?.message ??
              `OpenRouter HTTP ${response.status}`;
            throw new UpstreamError(message, `Ошибка AI-провайдера: ${message}`);
          }

          return payload as T;
        } finally {
          clearTimeout(timeout);
        }
      } catch (error) {
        if (
          error instanceof UpstreamError &&
          error.userMessage.startsWith('Ошибка AI-провайдера')
        ) {
          throw error;
        }
        lastError = error instanceof Error ? error : new Error(String(error));
        log.warn({ attempt, err: lastError.message }, 'openrouter request failed, retrying');
        await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      }
    }

    throw new UpstreamError(
      lastError?.message ?? 'OpenRouter request failed after retries',
      'AI-провайдер недоступен после нескольких попыток. Попробуйте позже.',
    );
  }
}
