import { Bot, session } from 'grammy';
import { mainMenu, confirmKeyboard } from './menus.js';
import { sessionOf, authorize, checkRate, replyError, formatUsage } from './handlers.js';
import { handleCallback } from './callbacks.js';
import { ensureUser } from './users.js';
import { emptySession } from './session.js';
import { NexusError } from '../utils/errors.js';
import { childLogger } from '../utils/logger.js';
import { loadUserAccess, saveUserOpenRouterKey, grantSubscription, revokeSubscription, } from '../services/user-access.js';
const log = childLogger('bot');
const HELP_TEXT = [
    '🧠 NEXUS AI — платформа-помощник с модулями:',
    '',
    '• 💬 AI Chat — диалог с LLM (OpenRouter, модель настраивается)',
    '• 🤖 AI Agent — автономное выполнение задач с инструментами',
    '• 🛡 Cyber Lab — DNS/TLS/HTTP-анализ, статический сканер кода',
    '• 👨‍💻 Developer — генерация кода, проекты, LOC, ревью, git, ZIP',
    '• 🧠 Memory — долговременная память (pgvector, семантический поиск)',
    '',
    'Команды:',
    '/start — главное меню',
    '/help — эта справка',
    '/models — доступные модели',
    '/memory — работа с памятью',
    '/projects — проекты',
    '/settings — настройки',
    '/status — статус системы',
    '/cancel — отменить текущий ввод',
    '',
    'Администратору:',
    '/grant <telegram_id> <дней> — выдать подписку',
    '/revoke <telegram_id> — отозвать подписку',
    '',
    '⚠️ Активные проверки — только для целей, на которые у вас есть разрешение.',
].join('\n');
export async function startBot(core) {
    const bot = new Bot(core.env.TELEGRAM_BOT_TOKEN);
    bot.use(session({
        initial: emptySession,
    }));
    bot.use(async (ctx, next) => {
        const userId = await authorize(ctx, core);
        if (userId === null)
            return;
        const allowed = await checkRate(ctx, core, userId);
        if (!allowed)
            return;
        await next();
    });
    bot.command('start', async (ctx) => {
        await ctx.reply('🧠 Добро пожаловать в NEXUS AI!\nВыберите раздел:', {
            reply_markup: mainMenu(),
        });
    });
    bot.command('help', (ctx) => ctx.reply(HELP_TEXT));
    bot.command('cancel', async (ctx) => {
        const session = await sessionOf(ctx);
        session.flow = null;
        await ctx.reply('↩️ Ввод отменён.', { reply_markup: mainMenu() });
    });
    bot.command('models', async (ctx) => {
        const userId = (await ensureUser(core.prisma, ctx.from)).id;
        const access = await loadUserAccess(core.prisma, core.env, userId);
        const settings = await core.prisma.userSettings.findUnique({ where: { userId } });
        const usage = await core.usage.monthSummary(userId);
        const tier = access.isAdmin
            ? '👑 админ (ключ сервера)'
            : access.hasOwnKey
                ? `🔑 свой ключ (${access.keyHint})`
                : access.subscriptionActive
                    ? '💳 подписка (ключ сервера)'
                    : '🆓 бесплатные модели';
        await ctx.reply([
            '🧠 Модели:',
            `• Чат: ${settings?.chatModel ?? core.env.OPENROUTER_CHAT_MODEL}`,
            `• Агент: ${settings?.agentModel ?? core.env.OPENROUTER_AGENT_MODEL}`,
            `• DEV: ${settings?.devModel ?? core.env.OPENROUTER_DEV_MODEL}`,
            `• Embeddings: ${core.env.OPENROUTER_EMBEDDING_MODEL}`,
            '',
            `Тариф: ${tier}`,
            `Расход за месяц: ${formatUsage(usage.totalTokens)} токенов (~$${usage.costUsd.toFixed(4)})`,
            '',
            'Сменить модель: /settings → Модели.',
        ].join('\n'));
    });
    bot.command('memory', async (ctx) => {
        const session = await sessionOf(ctx);
        session.flow = 'memory_search';
        const result = await core.registry
            .require('memory')
            .handleTask({
            taskId: 0n,
            userId: (await ensureUser(core.prisma, ctx.from)).id,
            module: 'memory',
            title: 'list',
            payload: { action: 'list' },
            confirmed: true,
            reportProgress: async () => undefined,
        })
            .catch(() => ({ summary: 'Память недоступна.' }));
        await ctx.reply(`🧠 Ваша память:\n\n${result.summary.slice(0, 3000)}`);
    });
    bot.command('projects', async (ctx) => {
        const userId = (await ensureUser(core.prisma, ctx.from)).id;
        const projects = await core.prisma.project.findMany({
            where: { userId },
            orderBy: { updatedAt: 'desc' },
            take: 10,
        });
        await ctx.reply(projects.length === 0
            ? '📁 Проектов пока нет. Создайте: Developer → Создать проект.'
            : projects.map((p) => `• ${p.name} (${p.language}, v${p.version})`).join('\n'));
    });
    bot.command('settings', async (ctx) => {
        const userId = (await ensureUser(core.prisma, ctx.from)).id;
        const settings = await core.prisma.userSettings.findUnique({ where: { userId } });
        const access = await loadUserAccess(core.prisma, core.env, userId);
        await ctx.reply([
            '⚙️ Настройки:',
            `• Чат: ${settings?.chatModel ?? 'по умолчанию'}`,
            `• Агент: ${settings?.agentModel ?? 'по умолчанию'}`,
            `• DEV: ${settings?.devModel ?? 'по умолчанию'}`,
            `• Ключ: ${access.hasOwnKey ? access.keyHint : 'нет'}`,
            `• Подписка: ${access.isAdmin
                ? 'админ'
                : access.subscriptionActive && access.subscriptionUntil
                    ? `до ${access.subscriptionUntil.toLocaleDateString('ru-RU')}`
                    : 'нет'}`,
        ].join('\n'), {
            reply_markup: {
                inline_keyboard: [[{ text: 'Открыть меню настроек', callback_data: 'menu:settings' }]],
            },
        });
    });
    bot.command('grant', async (ctx) => {
        const telegramId = String(ctx.from?.id ?? '');
        if (!core.isUserAdmin(telegramId)) {
            await ctx.reply('⛔ Команда доступна только администратору.');
            return;
        }
        const [, target, daysRaw] = ctx.message?.text.split(/\s+/) ?? [];
        const days = Number(daysRaw ?? '30');
        if (!target || !Number.isInteger(days) || days <= 0 || days > 3650) {
            await ctx.reply('ℹ️ Формат: /grant <telegram_id> <дней>, например /grant 123456789 30');
            return;
        }
        const until = await grantSubscription(core.prisma, target, days);
        await core.audit.record({
            action: 'subscription.granted',
            target,
            severity: 'info',
        });
        await ctx.reply(`✅ Подписка для ${target} до ${until.toLocaleDateString('ru-RU')}.`);
    });
    bot.command('revoke', async (ctx) => {
        const telegramId = String(ctx.from?.id ?? '');
        if (!core.isUserAdmin(telegramId)) {
            await ctx.reply('⛔ Команда доступна только администратору.');
            return;
        }
        const target = ctx.message?.text.split(/\s+/)[1];
        if (!target) {
            await ctx.reply('ℹ️ Формат: /revoke <telegram_id>');
            return;
        }
        const revoked = await revokeSubscription(core.prisma, target);
        await core.audit.record({
            action: 'subscription.revoked',
            target,
            severity: 'warning',
        });
        await ctx.reply(revoked ? `✅ Подписка ${target} отозвана.` : `Подписка ${target} не найдена.`);
    });
    bot.command('status', async (ctx) => {
        const userId = (await ensureUser(core.prisma, ctx.from)).id;
        const tasks = await core.tasks.listUserTasks(userId, 5);
        await ctx.reply([
            '📊 NEXUS AI Status',
            `Модули: ${core.registry
                .list()
                .map((m) => m.name)
                .join(', ')}`,
            `AI: ${core.ai.configured ? 'подключён' : 'не настроен'}`,
            '',
            'Последние задачи:',
            tasks.length === 0
                ? '— нет —'
                : tasks
                    .map((t) => `#${t.id} [${t.module}] ${t.title.slice(0, 40)} — ${t.status}`)
                    .join('\n'),
        ].join('\n'));
    });
    bot.on('callback_query:data', async (ctx) => {
        await handleCallback(ctx, core);
    });
    bot.on('message:text', async (ctx) => {
        const userId = (await ensureUser(core.prisma, ctx.from)).id;
        const session = await sessionOf(ctx);
        const text = ctx.message.text.trim();
        try {
            if (text.startsWith('/')) {
                await ctx.reply('Неизвестная команда. /help — список команд.');
                return;
            }
            switch (session.flow) {
                case 'chat': {
                    const answer = await core.chat.reply(userId, text, session.history);
                    session.history.push({ role: 'user', content: text });
                    session.history.push({ role: 'assistant', content: answer });
                    if (session.history.length > 16)
                        session.history = session.history.slice(-16);
                    await ctx.reply(answer.slice(0, 4000), {
                        reply_markup: {
                            inline_keyboard: [[{ text: '🧹 Очистить контекст', callback_data: 'chat:clear' }]],
                        },
                    });
                    return;
                }
                case 'agent': {
                    session.flow = null;
                    await ctx.reply('🤖 Ставлю задачу агенту в очередь...');
                    const task = await core.tasks.createTask({
                        userId,
                        module: 'agent',
                        title: text.slice(0, 100),
                        payload: { action: 'run', goal: text },
                    });
                    if (task.status === 'awaiting_confirmation') {
                        await ctx.reply(`⚠️ Агент может выполнять внешние действия.\nПодтвердите запуск задачи #${task.id}: «${text.slice(0, 120)}»`, { reply_markup: confirmKeyboard(task.id.toString(), 'задача агента') });
                        return;
                    }
                    await ctx.reply(`✅ Задача #${task.id} запущена. О результате уведомлю.`);
                    return;
                }
                case 'cyber': {
                    session.flow = null;
                    const action = (session.data['cyberAction'] ?? 'scan');
                    if (action === 'code_scan') {
                        const result = await core.registry.require('cyber').handleTask({
                            taskId: 0n,
                            userId,
                            module: 'cyber',
                            title: 'code_scan',
                            payload: { action: 'code_scan', code: text.slice(0, 30000) },
                            confirmed: true,
                            reportProgress: async () => undefined,
                        });
                        await ctx.reply(result.summary.slice(0, 4000));
                        return;
                    }
                    const task = await core.tasks.createTask({
                        userId,
                        module: 'cyber',
                        title: `Скан ${text.slice(0, 60)}`,
                        payload: { action: 'scan', target: text, active: true },
                    });
                    if (task.status === 'awaiting_confirmation') {
                        await ctx.reply(`⚠️ Активное сканирование затрагивает внешний хост.\nПодтвердите, что у вас есть разрешение проверять «${text.slice(0, 100)}» (задача #${task.id}).`, { reply_markup: confirmKeyboard(task.id.toString(), 'активное сканирование') });
                        return;
                    }
                    await ctx.reply(`✅ Задача #${task.id} запущена.`);
                    return;
                }
                case 'dev_generate': {
                    session.flow = null;
                    await ctx.reply('✨ Генерирую код...');
                    const result = await core.registry.require('dev').handleTask({
                        taskId: 0n,
                        userId,
                        module: 'dev',
                        title: 'generate',
                        payload: { action: 'generate', task: text },
                        confirmed: true,
                        reportProgress: async () => undefined,
                    });
                    for (const artifact of (result.artifacts ?? []).slice(0, 5)) {
                        const buffer = Buffer.from(artifact.content, 'utf8');
                        await ctx.replyWithDocument(new (await import('grammy')).InputFile(buffer, artifact.name));
                    }
                    await ctx.reply(result.summary.slice(0, 3000));
                    return;
                }
                case 'dev_project': {
                    session.flow = null;
                    const [name, language, description] = text.split('|').map((part) => part.trim());
                    const task = await core.tasks.createTask({
                        userId,
                        module: 'dev',
                        title: `Проект ${name ?? 'unnamed'}`,
                        payload: {
                            action: 'create_project',
                            projectName: name,
                            language: language ?? 'typescript',
                            task: description ?? '',
                        },
                    });
                    if (task.status === 'awaiting_confirmation') {
                        await ctx.reply(`⚠️ Подтвердите создание проекта #${task.id}.`, {
                            reply_markup: confirmKeyboard(task.id.toString(), 'создание проекта'),
                        });
                        return;
                    }
                    await ctx.reply(`✅ Проект создаётся (задача #${task.id}).`);
                    return;
                }
                case 'memory_save': {
                    session.flow = null;
                    const [title, ...rest] = text.split('|').map((part) => part.trim());
                    const result = await core.registry.require('memory').handleTask({
                        taskId: 0n,
                        userId,
                        module: 'memory',
                        title: 'save',
                        payload: {
                            action: 'save',
                            title: title ?? text.slice(0, 50),
                            content: rest.join(' | ') || text,
                        },
                        confirmed: true,
                        reportProgress: async () => undefined,
                    });
                    await ctx.reply(`🧠 ${result.summary}`);
                    return;
                }
                case 'memory_search': {
                    session.flow = null;
                    const result = await core.registry.require('memory').handleTask({
                        taskId: 0n,
                        userId,
                        module: 'memory',
                        title: 'search',
                        payload: { action: 'search', query: text },
                        confirmed: true,
                        reportProgress: async () => undefined,
                    });
                    await ctx.reply(`🔎 ${result.summary.slice(0, 3500)}`);
                    return;
                }
                case 'settings_key': {
                    session.flow = null;
                    const saved = await saveUserOpenRouterKey(core.prisma, core.env, userId, text);
                    await core.audit.record({ userId, action: 'user.key.set', severity: 'info' });
                    await ctx.reply(`✅ Ключ сохранён (${saved.hint}${saved.label ? `, «${saved.label}»` : ''}).\nПлатные модели теперь тарифицируются на ваш ключ OpenRouter.`, { reply_markup: mainMenu() });
                    return;
                }
                default: {
                    session.flow = 'chat';
                    const answer = await core.chat.reply(userId, text, session.history);
                    session.history.push({ role: 'user', content: text });
                    session.history.push({ role: 'assistant', content: answer });
                    if (session.history.length > 16)
                        session.history = session.history.slice(-16);
                    await ctx.reply(answer.slice(0, 4000));
                }
            }
        }
        catch (error) {
            await replyError(ctx, error);
        }
    });
    bot.on('message:voice', async (ctx) => {
        await ctx.reply('🎙 Голосовые сообщения: расшифровка речи пока не настроена (нужен STT-провайдер). Напишите текстом.');
    });
    bot.on('message:document', async (ctx) => {
        const userId = (await ensureUser(core.prisma, ctx.from)).id;
        try {
            const document = ctx.message.document;
            if (document.file_size && document.file_size > 20 * 1024 * 1024) {
                await ctx.reply('Файл слишком большой (макс. 20 МБ).');
                return;
            }
            const file = await ctx.getFile();
            const buffer = await fetch(`https://api.telegram.org/file/bot${core.env.TELEGRAM_BOT_TOKEN}/${file.file_path}`).then((response) => response.arrayBuffer());
            const content = Buffer.from(buffer).toString('utf8').slice(0, 200_000);
            const result = await core.registry.require('cyber').handleTask({
                taskId: 0n,
                userId,
                module: 'cyber',
                title: 'file_scan',
                payload: { action: 'code_scan', code: content },
                confirmed: true,
                reportProgress: async () => undefined,
            });
            await ctx.reply(`🧪 Статический анализ файла ${document.file_name ?? ''}:\n\n${result.summary.slice(0, 3500)}`);
        }
        catch (error) {
            await replyError(ctx, error);
        }
    });
    bot.catch((error) => {
        const err = error.error;
        log.error({ err }, 'bot error');
        if (err instanceof NexusError) {
            log.error({ code: err.code }, 'nexus error detail');
        }
    });
    bot.start({
        onStart: (me) => log.info({ username: me.username }, 'telegram bot started'),
    });
    return bot;
}
export async function stopBot(bot) {
    if (bot)
        await bot.stop().catch(() => undefined);
}
//# sourceMappingURL=index.js.map