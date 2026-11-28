import { estimateCostUsd } from './model-registry.js';
import { UpstreamError } from '../utils/errors.js';
import { childLogger } from '../utils/logger.js';
const log = childLogger('openrouter');
export class OpenRouterClient {
    baseUrl;
    apiKey;
    usageSink;
    maxRetries = 3;
    constructor(params) {
        this.baseUrl = params.baseUrl.replace(/\/$/, '');
        this.apiKey = params.apiKey;
        this.usageSink = params.usageSink ?? null;
    }
    get configured() {
        return this.apiKey.length > 0 && !this.apiKey.startsWith('put-');
    }
    withKey(apiKey) {
        return new OpenRouterClient({
            baseUrl: this.baseUrl,
            apiKey,
            usageSink: this.usageSink,
        });
    }
    async chat(options) {
        if (!this.configured) {
            throw new UpstreamError('OpenRouter API key is not configured', 'AI не настроен: задайте OPENROUTER_API_KEY в переменных окружения.');
        }
        const body = {
            model: options.model,
            messages: options.messages,
            temperature: options.temperature ?? 0.4,
            max_tokens: options.maxTokens ?? 2048,
        };
        if (options.jsonMode) {
            body.response_format = { type: 'json_object' };
        }
        const response = await this.requestWithRetry('/chat/completions', body);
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
    async embed(input, model) {
        if (!this.configured) {
            throw new UpstreamError('OpenRouter API key is not configured', 'AI не настроен: задайте OPENROUTER_API_KEY.');
        }
        const response = await this.requestWithRetry('/embeddings', {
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
    async requestWithRetry(path, body) {
        let lastError = null;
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
                    const payload = (await response.json());
                    if (!response.ok) {
                        const message = payload.error?.message ??
                            `OpenRouter HTTP ${response.status}`;
                        throw new UpstreamError(message, `Ошибка AI-провайдера: ${message}`);
                    }
                    return payload;
                }
                finally {
                    clearTimeout(timeout);
                }
            }
            catch (error) {
                if (error instanceof UpstreamError &&
                    error.userMessage.startsWith('Ошибка AI-провайдера')) {
                    throw error;
                }
                lastError = error instanceof Error ? error : new Error(String(error));
                log.warn({ attempt, err: lastError.message }, 'openrouter request failed, retrying');
                await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
            }
        }
        throw new UpstreamError(lastError?.message ?? 'OpenRouter request failed after retries', 'AI-провайдер недоступен после нескольких попыток. Попробуйте позже.');
    }
}
//# sourceMappingURL=openrouter-client.js.map