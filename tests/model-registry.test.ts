import { describe, expect, it } from 'vitest';
import {
  MODEL_CATALOG,
  estimateCostUsd,
  findModel,
  defaultModuleModels,
} from '../src/ai/model-registry.js';

describe('model registry', () => {
  it('contains chat, agent, dev and embedding models', () => {
    const modules = MODEL_CATALOG.map((m) => m.module);
    expect(modules).toContain('chat');
    expect(modules).toContain('agent');
    expect(modules).toContain('dev');
    expect(modules).toContain('embedding');
  });

  it('finds models by id', () => {
    expect(findModel('openrouter/auto')?.label).toContain('Auto');
    expect(findModel('does/not-exist')).toBeUndefined();
  });

  it('estimates cost from token usage', () => {
    const cost = estimateCostUsd('google/gemini-2.0-flash-001', 1_000_000, 1_000_000);
    expect(cost).toBeCloseTo(0.1 + 0.4, 6);
    expect(estimateCostUsd('unknown/model', 1000, 1000)).toBe(0);
  });

  it('provides per-module defaults', () => {
    const defaults = defaultModuleModels();
    expect(defaults.chat).toBeTruthy();
    expect(defaults.agent).toBeTruthy();
    expect(defaults.dev).toBeTruthy();
    expect(defaults.embedding).toBeTruthy();
    expect(defaults.chat).not.toBe(defaults.dev);
  });
});
