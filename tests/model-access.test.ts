import { describe, expect, it } from 'vitest';
import { FREE_MODULE_MODELS, isFreeModel, MODEL_CATALOG } from '../src/ai/model-registry.js';
import {
  canUsePaidModels,
  hasActiveSubscription,
  resolveModelForAccess,
  resolveModuleModel,
  type UserAccess,
} from '../src/services/user-access.js';

function access(overrides: Partial<UserAccess> = {}): UserAccess {
  return {
    userId: 1n,
    telegramId: '42',
    isAdmin: false,
    subscriptionUntil: null,
    subscriptionActive: false,
    hasOwnKey: false,
    keyHint: null,
    ownKey: null,
    chatModel: null,
    agentModel: null,
    devModel: null,
    ...overrides,
  };
}

const ENV_DEFAULTS = {
  chat: 'google/gemini-2.0-flash-001',
  agent: 'anthropic/claude-3.5-sonnet',
  dev: 'qwen/qwen-2.5-coder-32b-instruct',
};

describe('model tier access', () => {
  it('catalog contains free entries', () => {
    expect(MODEL_CATALOG.filter((m) => m.inputPricePerMillion === 0).length).toBeGreaterThanOrEqual(
      4,
    );
    expect(isFreeModel(FREE_MODULE_MODELS.chat)).toBe(true);
    expect(isFreeModel(FREE_MODULE_MODELS.agent)).toBe(true);
    expect(isFreeModel(FREE_MODULE_MODELS.dev)).toBe(true);
  });

  it('treats unknown paid models as paid', () => {
    expect(isFreeModel('anthropic/claude-3.5-sonnet')).toBe(false);
  });

  it('free user falls back to the free model for each module', () => {
    for (const module of ['chat', 'agent', 'dev'] as const) {
      const model = resolveModuleModel(access(), module, null, ENV_DEFAULTS[module]);
      expect(model).toBe(FREE_MODULE_MODELS[module]);
    }
  });

  it('free user with a paid chosen model is downgraded to free', () => {
    const model = resolveModuleModel(
      access(),
      'chat',
      'anthropic/claude-3.5-sonnet',
      ENV_DEFAULTS.chat,
    );
    expect(model).toBe(FREE_MODULE_MODELS.chat);
  });

  it('subscriber keeps paid models', () => {
    const subscriber = access({
      subscriptionActive: true,
      subscriptionUntil: new Date(Date.now() + 86_400_000),
    });
    expect(canUsePaidModels(subscriber)).toBe(true);
    expect(
      resolveModuleModel(subscriber, 'agent', 'anthropic/claude-3.5-sonnet', ENV_DEFAULTS.agent),
    ).toBe('anthropic/claude-3.5-sonnet');
  });

  it('user with own key keeps paid models', () => {
    const byok = access({ hasOwnKey: true, ownKey: 'sk-or-v1-test', keyHint: '****test' });
    expect(canUsePaidModels(byok)).toBe(true);
    expect(
      resolveModuleModel(byok, 'dev', 'qwen/qwen-2.5-coder-32b-instruct', ENV_DEFAULTS.dev),
    ).toBe('qwen/qwen-2.5-coder-32b-instruct');
  });

  it('admin keeps paid models without key or subscription', () => {
    const admin = access({ isAdmin: true });
    expect(canUsePaidModels(admin)).toBe(true);
    expect(resolveModelForAccess(admin, 'openai/gpt-4o-mini')).toBe('openai/gpt-4o-mini');
  });

  it('resolveModelForAccess downgrades paid model for free users', () => {
    expect(resolveModelForAccess(access(), 'openai/gpt-4o-mini')).toBe(FREE_MODULE_MODELS.chat);
    expect(resolveModelForAccess(access(), 'meta-llama/llama-3.3-70b-instruct:free')).toBe(
      'meta-llama/llama-3.3-70b-instruct:free',
    );
  });

  it('expired subscription is inactive', () => {
    expect(hasActiveSubscription(new Date(Date.now() - 1000))).toBe(false);
    expect(hasActiveSubscription(new Date(Date.now() + 1000))).toBe(true);
    expect(hasActiveSubscription(null)).toBe(false);
  });
});
