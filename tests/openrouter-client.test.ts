import { describe, expect, it, vi, afterEach } from 'vitest';
import { OpenRouterClient } from '../src/ai/openrouter-client.js';

const goodResponse = {
  model: 'google/gemini-2.0-flash-001',
  choices: [{ message: { content: 'Ответ' } }],
  usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeClient(sink?: unknown): OpenRouterClient {
  return new OpenRouterClient({
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'test-key',
    usageSink: (sink as never) ?? null,
  });
}

describe('openrouter client', () => {
  it('returns content and usage on success', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(goodResponse), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const client = makeClient();
    const result = await client.chat({
      model: 'google/gemini-2.0-flash-001',
      messages: [{ role: 'user', content: 'привет' }],
    });

    expect(result.content).toBe('Ответ');
    expect(result.totalTokens).toBe(30);
    expect(result.promptTokens).toBe(10);
    expect(result.costUsd).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries on 5xx and succeeds', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('boom', { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(goodResponse), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const client = makeClient();
    const result = await client.chat({
      model: 'm',
      messages: [{ role: 'user', content: 'x' }],
    });
    expect(result.content).toBe('Ответ');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('records usage through the sink', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify(goodResponse), { status: 200 })),
    );
    const recorded: Array<Record<string, unknown>> = [];
    const sink = { record: async (event: Record<string, unknown>) => void recorded.push(event) };

    const client = makeClient(sink);
    await client.chat({
      model: 'google/gemini-2.0-flash-001',
      messages: [{ role: 'user', content: 'x' }],
      userId: 42n,
      module: 'chat',
    });

    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ userId: 42n, module: 'chat', totalTokens: 30 });
  });

  it('throws a user-friendly error for API errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 402 }),
        ),
    );
    const client = makeClient();
    await expect(
      client.chat({ model: 'm', messages: [{ role: 'user', content: 'x' }] }),
    ).rejects.toThrow(/quota exceeded/);
  });

  it('refuses to work without a key', async () => {
    const client = new OpenRouterClient({ baseUrl: 'https://x', apiKey: '' });
    await expect(
      client.chat({ model: 'm', messages: [{ role: 'user', content: 'x' }] }),
    ).rejects.toThrow(/not configured/);
  });

  it('parses embeddings', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ data: [{ embedding: [0.1, 0.2] }], usage: { total_tokens: 5 } }),
            { status: 200 },
          ),
        ),
    );
    const client = makeClient();
    const result = await client.embed('hello', 'qwen/qwen3-embedding-0.6b');
    expect(result.embedding).toEqual([0.1, 0.2]);
    expect(result.totalTokens).toBe(5);
  });
});
