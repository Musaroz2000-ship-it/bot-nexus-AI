import 'dotenv/config';
import { z } from 'zod';

const stringList = (value: string): string[] =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  TELEGRAM_BOT_TOKEN: z.string().default(''),
  TELEGRAM_ALLOWED_USER_IDS: z.string().default(''),
  TELEGRAM_ADMIN_USER_IDS: z.string().default(''),
  TELEGRAM_OPEN_ACCESS: z
    .string()
    .default('false')
    .transform((value) => value === 'true' || value === '1'),

  USER_KEYS_SECRET: z.string().default(''),

  DATABASE_URL: z.string().default('postgresql://nexus:nexus@localhost:5432/nexus?schema=public'),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  OPENROUTER_API_KEY: z.string().default(''),
  OPENROUTER_BASE_URL: z.string().default('https://openrouter.ai/api/v1'),
  OPENROUTER_DEFAULT_MODEL: z.string().default('openrouter/auto'),
  OPENROUTER_CHAT_MODEL: z.string().default('google/gemini-2.0-flash-001'),
  OPENROUTER_AGENT_MODEL: z.string().default('anthropic/claude-3.5-sonnet'),
  OPENROUTER_DEV_MODEL: z.string().default('qwen/qwen-2.5-coder-32b-instruct'),
  OPENROUTER_EMBEDDING_MODEL: z.string().default('qwen/qwen3-embedding-0.6b'),
  TOKEN_LIMIT_PER_USER: z.coerce.number().int().min(0).default(0),

  GITHUB_TOKEN: z.string().default(''),
  GITHUB_DEFAULT_OWNER: z.string().default(''),
  GITHUB_DEFAULT_BRANCH: z.string().default('main'),

  API_ENABLED: z
    .string()
    .default('true')
    .transform((value) => value === 'true' || value === '1'),
  API_PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .default(
      process.env.PORT
        ? Number(process.env.PORT)
        : process.env.SERVER_PORT
          ? Number(process.env.SERVER_PORT)
          : 3000,
    ),
  AUTO_DB_PUSH: z
    .string()
    .default('false')
    .transform((value) => value === 'true' || value === '1'),
  API_HOST: z.string().default('127.0.0.1'),
  API_TOKEN: z.string().default(''),

  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(30),

  SANDBOX_DOCKER_IMAGE: z.string().default('node:22-slim'),
  SANDBOX_TIMEOUT_SECONDS: z.coerce.number().int().min(5).max(600).default(60),
  SANDBOX_MEMORY_MB: z.coerce.number().int().min(64).max(4096).default(256),

  CYBER_ALLOWED_TARGETS: z.string().default(''),
  PROJECTS_DIR: z.string().default('./data/projects'),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

export function loadEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export function allowedTelegramIds(env: Env): Set<string> {
  return new Set(stringList(env.TELEGRAM_ALLOWED_USER_IDS));
}

export function adminTelegramIds(env: Env): Set<string> {
  return new Set(stringList(env.TELEGRAM_ADMIN_USER_IDS));
}

export function cyberAllowedTargets(env: Env): Set<string> {
  return new Set(stringList(env.CYBER_ALLOWED_TARGETS).map((t) => t.toLowerCase()));
}

export function isConfigured(env: Env): { telegram: boolean; openrouter: boolean } {
  return {
    telegram: env.TELEGRAM_BOT_TOKEN.length > 0 && !env.TELEGRAM_BOT_TOKEN.startsWith('put-'),
    openrouter: env.OPENROUTER_API_KEY.length > 0 && !env.OPENROUTER_API_KEY.startsWith('put-'),
  };
}
