import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/index.js';
import type { Env } from '../src/config/env.js';
import { saveUserOpenRouterKey, validateOpenRouterKey } from '../src/services/user-access.js';
import { decryptSecret } from '../src/security/secret-box.js';

const SECRET = 'unit-test-secret-0123456789abcdef';

function fakeEnv(overrides: Partial<Env> = {}): Env {
  return {
    USER_KEYS_SECRET: SECRET,
    OPENROUTER_BASE_URL: 'https://openrouter.ai/api/v1',
    ...overrides,
  } as Env;
}

function fakePrisma(captured: { args?: unknown } = {}): PrismaClient {
  return {
    userSettings: {
      upsert: async (args: unknown) => {
        captured.args = args;
        return {};
      },
    },
  } as unknown as PrismaClient;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('validateOpenRouterKey', () => {
  it('rejects malformed keys without network', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect((await validateOpenRouterKey('https://openrouter.ai/api/v1', 'garbage')).valid).toBe(
      false,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts a key confirmed by OpenRouter', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ data: { label: 'my-key', usage: 0.5, limit: null } }), {
            status: 200,
          }),
      ),
    );
    const result = await validateOpenRouterKey(
      'https://openrouter.ai/api/v1',
      'sk-or-v1-abcdefgh1234567890',
    );
    expect(result.valid).toBe(true);
    expect(result.label).toBe('my-key');
  });

  it('rejects a key refused by OpenRouter', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":{"code":401}}', { status: 401 })),
    );
    const result = await validateOpenRouterKey(
      'https://openrouter.ai/api/v1',
      'sk-or-v1-abcdefgh1234567890',
    );
    expect(result.valid).toBe(false);
  });
});

describe('saveUserOpenRouterKey', () => {
  it('encrypts the key before storing and returns a masked hint', async () => {
    const captured: { args?: unknown } = {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ data: { label: 'beta' } }), { status: 200 })),
    );
    const result = await saveUserOpenRouterKey(
      fakePrisma(captured),
      fakeEnv(),
      7n,
      'sk-or-v1-zzzz9999888877776666',
    );
    expect(result.hint).toBe('****6666');
    expect(result.label).toBe('beta');
    const args = captured.args as {
      create: { openrouterKeyEnc: string; openrouterKeyHint: string };
      update: { openrouterKeyEnc: string };
    };
    expect(args.create.openrouterKeyHint).toBe('****6666');
    expect(args.create.openrouterKeyEnc).not.toContain('sk-or');
    expect(decryptSecret(args.create.openrouterKeyEnc, SECRET)).toBe(
      'sk-or-v1-zzzz9999888877776666',
    );
  });

  it('refuses to store keys when USER_KEYS_SECRET is missing', async () => {
    await expect(
      saveUserOpenRouterKey(
        fakePrisma(),
        fakeEnv({ USER_KEYS_SECRET: '' }),
        7n,
        'sk-or-v1-zzzz9999888877776666',
      ),
    ).rejects.toThrow(/USER_KEYS_SECRET/);
  });
});
