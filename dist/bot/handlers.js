import { emptySession } from './session.js';
import { ensureUser } from './users.js';
import { AccessDeniedError, NexusError, ValidationError } from '../utils/errors.js';
export async function sessionOf(ctx) {
    const accessor = ctx;
    if (!accessor.session) {
        accessor.session = { set: () => undefined };
    }
    if (!accessor.session.data) {
        accessor.session.data = emptySession();
    }
    return accessor.session.data;
}
export async function authorize(ctx, core) {
    const from = ctx.from;
    if (!from || from.is_bot)
        return null;
    if (!core.isUserAllowed(String(from.id))) {
        await ctx.reply('⛔ Доступ к этому боту ограничен.');
        return null;
    }
    const user = await ensureUser(core.prisma, from);
    return user.id;
}
export async function checkRate(ctx, core, userId) {
    const result = core.rateLimiter.check(`tg:${userId}`);
    if (!result.allowed) {
        await ctx.reply(`⏳ Слишком много запросов. Повторите через ${result.retryAfterSeconds} c.`);
        await core.audit.record({ userId, action: 'rate_limit.hit', severity: 'warning' });
        return false;
    }
    return true;
}
export async function replyError(ctx, error) {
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
export function formatUsage(value) {
    if (value >= 1_000_000)
        return `${(value / 1_000_000).toFixed(2)}M`;
    if (value >= 1_000)
        return `${(value / 1_000).toFixed(1)}K`;
    return String(value);
}
//# sourceMappingURL=handlers.js.map