export interface ModelInfo {
  id: string;
  label: string;
  module: 'chat' | 'agent' | 'dev' | 'embedding' | 'general';
  contextWindow: number;
  inputPricePerMillion: number;
  outputPricePerMillion: number;
  multimodal: boolean;
}

/**
 * Curated catalog of OpenRouter models. Any model id available on OpenRouter
 * can be selected at runtime; this catalog only provides pricing hints and
 * sensible defaults. Prices are USD per 1M tokens (approximate).
 */
export const MODEL_CATALOG: ModelInfo[] = [
  {
    id: 'openrouter/auto',
    label: 'Auto (best match)',
    module: 'general',
    contextWindow: 200_000,
    inputPricePerMillion: 1,
    outputPricePerMillion: 2,
    multimodal: true,
  },
  {
    id: 'google/gemini-2.0-flash-001',
    label: 'Gemini 2.0 Flash',
    module: 'chat',
    contextWindow: 1_000_000,
    inputPricePerMillion: 0.1,
    outputPricePerMillion: 0.4,
    multimodal: true,
  },
  {
    id: 'anthropic/claude-3.5-sonnet',
    label: 'Claude 3.5 Sonnet',
    module: 'agent',
    contextWindow: 200_000,
    inputPricePerMillion: 3,
    outputPricePerMillion: 15,
    multimodal: true,
  },
  {
    id: 'openai/gpt-4o-mini',
    label: 'GPT-4o mini',
    module: 'chat',
    contextWindow: 128_000,
    inputPricePerMillion: 0.15,
    outputPricePerMillion: 0.6,
    multimodal: true,
  },
  {
    id: 'qwen/qwen-2.5-coder-32b-instruct',
    label: 'Qwen 2.5 Coder 32B',
    module: 'dev',
    contextWindow: 128_000,
    inputPricePerMillion: 0.13,
    outputPricePerMillion: 0.2,
    multimodal: false,
  },
  {
    id: 'deepseek/deepseek-chat',
    label: 'DeepSeek V3',
    module: 'general',
    contextWindow: 64_000,
    inputPricePerMillion: 0.14,
    outputPricePerMillion: 0.28,
    multimodal: false,
  },
  {
    id: 'meta-llama/llama-3.3-70b-instruct',
    label: 'Llama 3.3 70B',
    module: 'general',
    contextWindow: 128_000,
    inputPricePerMillion: 0.12,
    outputPricePerMillion: 0.3,
    multimodal: false,
  },
  {
    id: 'qwen/qwen3-embedding-0.6b',
    label: 'Qwen3 Embedding 0.6B',
    module: 'embedding',
    contextWindow: 32_000,
    inputPricePerMillion: 0.02,
    outputPricePerMillion: 0,
    multimodal: false,
  },
  {
    id: 'meta-llama/llama-3.3-70b-instruct:free',
    label: 'Llama 3.3 70B (free)',
    module: 'chat',
    contextWindow: 128_000,
    inputPricePerMillion: 0,
    outputPricePerMillion: 0,
    multimodal: false,
  },
  {
    id: 'deepseek/deepseek-chat-v3-0324:free',
    label: 'DeepSeek V3 0324 (free)',
    module: 'general',
    contextWindow: 64_000,
    inputPricePerMillion: 0,
    outputPricePerMillion: 0,
    multimodal: false,
  },
  {
    id: 'qwen/qwen-2.5-coder-32b-instruct:free',
    label: 'Qwen 2.5 Coder 32B (free)',
    module: 'dev',
    contextWindow: 32_000,
    inputPricePerMillion: 0,
    outputPricePerMillion: 0,
    multimodal: false,
  },
  {
    id: 'google/gemini-2.0-flash-exp:free',
    label: 'Gemini 2.0 Flash (free)',
    module: 'chat',
    contextWindow: 1_048_576,
    inputPricePerMillion: 0,
    outputPricePerMillion: 0,
    multimodal: true,
  },
];

export type AiUserModule = 'chat' | 'agent' | 'dev';

export const FREE_MODULE_MODELS: Record<AiUserModule, string> = {
  chat: 'meta-llama/llama-3.3-70b-instruct:free',
  agent: 'deepseek/deepseek-chat-v3-0324:free',
  dev: 'qwen/qwen-2.5-coder-32b-instruct:free',
};

export function isFreeModel(modelId: string): boolean {
  if (modelId.endsWith(':free')) return true;
  const info = findModel(modelId);
  return info !== undefined && info.inputPricePerMillion === 0 && info.outputPricePerMillion === 0;
}

export interface ModuleModelSettings {
  chat: string;
  agent: string;
  dev: string;
  embedding: string;
}

export function defaultModuleModels(): ModuleModelSettings {
  return {
    chat: 'google/gemini-2.0-flash-001',
    agent: 'anthropic/claude-3.5-sonnet',
    dev: 'qwen/qwen-2.5-coder-32b-instruct',
    embedding: 'qwen/qwen3-embedding-0.6b',
  };
}

export function findModel(id: string): ModelInfo | undefined {
  return MODEL_CATALOG.find((model) => model.id === id);
}

export function estimateCostUsd(
  modelId: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const info = findModel(modelId);
  if (!info) return 0;
  return (
    (promptTokens / 1_000_000) * info.inputPricePerMillion +
    (completionTokens / 1_000_000) * info.outputPricePerMillion
  );
}
