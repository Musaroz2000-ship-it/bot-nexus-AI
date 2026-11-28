import type { Context } from 'grammy';
import type { NexusCore } from '../core/nexus-core.js';
import { emptySession, type NexusSessionData } from './session.js';
import { ensureUser } from './users.js';
import { AccessDeniedError, NexusError, ValidationError } from '../utils/errors.js';

type SessionAccessor = {
  session: { data?: NexusSessionData; set(data: NexusSessionData): void };
};

export async function sessionOf(ctx: Context): Promise<NexusSessionData> {
  const accessor = ctx as unknown as SessionAccessor;
  if (!accessor.session) {
    accessor.session = { set: () => undefined } as SessionAccessor['session'];
  }
  if (!accessor.session.data) {
    accessor.session.data = emptySession();
  }
  return accessor.session.data;
}

export interface BotContext {
  core: NexusCore;
  ctx: Context;
}

export async function authorize(ctx: Context, core: NexusCore): Promise<bigint | null> {
  const from = ctx.from;
  if (!from || from.is_bot) return null;
  if (!core.isUserAllowed(String(from.id))) {
    await ctx.reply('⛔ Доступ к этому боту ограничен.');
    return null;
  }
  const user = await ensureUser(core.prisma, from);
  return user.id;
}

export async function checkRate(ctx: Context, core: NexusCore, userId: bigint): Promise<boolean> {
  const result = core.rateLimiter.check(`tg:${userId}`);
  if (!result.allowed) {
    await ctx.reply(`⏳ Слишком много запросов. Повторите через ${result.retryAfterSeconds} c.`);
    await core.audit.record({ userId, action: 'rate_limit.hit', severity: 'warning' });
    return false;
  }
  return true;
}

export async function replyError(ctx: Context, error: unknown): Promise<void> {
  if (error instanceof NexusError) {
    await ctx.reply(`⚠️ ${error.userMessage}`);
    return;
  }
  if (error instanceof ValidationError) {
    await ctx.reply(`⚠️ ${error.message}`);
    return;
  }
  if (error instanceof AccessDeniedError) {
    await ctx.reply(`⛔ ${error.userMessage}`);
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  await ctx.reply(`❌ Ошибка: ${message.slice(0, 300)}`);
}

export function formatUsage(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
}
