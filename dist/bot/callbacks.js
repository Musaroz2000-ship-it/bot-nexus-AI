import { MODEL_CATALOG, isFreeModel } from '../ai/model-registry.js';
import { loadUserAccess, canUsePaidModels, clearUserOpenRouterKey, } from '../services/user-access.js';
import { apiKeyMenu } from './menus.js';
import { mainMenu, chatMenu, agentMenu, cyberMenu, devMenu, memoryMenu, projectsMenu, settingsMenu, modelListKeyboard, } from './menus.js';
import { sessionOf, replyError, formatUsage } from './handlers.js';
import { ensureUser } from './users.js';
export async function handleCallback(ctx, core) {
    const data = ctx.callbackQuery?.data;
    if (!data)
        return;
    const from = ctx.from;
    if (!from)
        return;
    const user = await ensureUser(core.prisma, from);
    const session = await sessionOf(ctx);
    await ctx.answerCallbackQuery().catch(() => undefined);
    try {
        if (data === 'noop')
            return;
        if (data.startsWith('menu:')) {
            return void (await showMenu(ctx, core, data.slice('menu:'.length)));
        }
        if (data.startsWith('confirm:') || data.startsWith('cancel:')) {
            const [action, taskId] = data.split(':');
            if (!taskId)
                return;
            if (action === 'cancel') {
                await core.prisma.task.updateMany({
                    where: { id: BigInt(taskId), userId: user.id, status: 'awaiting_confirmation' },
                    data: { status: 'cancelled' },
                });
                await ctx.editMessageText('❌ Операция отменена.');
                await core.audit.record({
                    userId: user.id,
                    action: 'task.cancelled',
                    target: taskId,
                    severity: 'warning',
                });
                return;
            }
            const task = await core.tasks.confirmTask(BigInt(taskId), user.id);
            await ctx.editMessageText(task ? '✅ Подтверждено. Задача запущена.' : 'Задача не найдена.');
            return;
        }
        if (data.startsWith('setmodel:')) {
            const [, kind, modelId] = data.split(':');
            if (!kind || !modelId)
                return;
            const access = await loadUserAccess(core.prisma, core.env, user.id);
            if (!isFreeModel(modelId) && !canUsePaidModels(access)) {
                await ctx.editMessageText(`🔒 Модель ${modelId} — платная. Доступны: свой ключ OpenRouter (🔑 в настройках), активная подписка или админство.\n\nБесплатные модели помечены «(free)» и работают без ключа.`, { reply_markup: settingsMenu() });
                return;
            }
            await core.prisma.userSettings.upsert({
                where: { userId: user.id },
                create: { userId: user.id, [`${kind}Model`]: modelId },
                update: { [`${kind}Model`]: modelId },
            });
            await ctx.editMessageText(`✅ Модель ${kind} → ${modelId}`);
            return;
        }
        switch (data) {
            case 'chat:clear':
                session.history = [];
                await ctx.editMessageText('🧹 Контекст диалога очищен.', { reply_markup: chatMenu() });
                return;
            case 'agent:new':
                session.flow = 'agent';
                await ctx.editMessageText('🤖 Опишите цель для агента (одним сообщением).');
                return;
            case 'agent:list': {
                const runs = await core.prisma.agentRun.findMany({
                    where: { userId: user.id, status: 'active' },
                    orderBy: { createdAt: 'desc' },
                    take: 5,
                });
                await ctx.editMessageText(runs.length === 0
                    ? 'Активных задач агента нет.'
                    : runs.map((r) => `#${r.id} — ${r.goal.slice(0, 60)} [${r.state}]`).join('\n'), { reply_markup: agentMenu() });
                return;
            }
            case 'agent:resume': {
                const runs = await core.prisma.agentRun.findMany({
                    where: { userId: user.id, status: 'active' },
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                });
                if (runs.length === 0) {
                    await ctx.editMessageText('Нет незавершённых задач.', { reply_markup: agentMenu() });
                    return;
                }
                await ctx.editMessageText('🔄 Возобновляю задачу агента...');
                const result = await core.registry.require('agent').handleTask({
                    taskId: 0n,
                    userId: user.id,
                    module: 'agent',
                    title: 'resume',
                    payload: { action: 'resume', runId: runs[0].id.toString() },
                    confirmed: true,
                    reportProgress: async () => undefined,
                });
                await ctx.editMessageText(result.summary.slice(0, 3500), { reply_markup: agentMenu() });
                return;
            }
            case 'cyber:scan':
                session.flow = 'cyber';
                session.data = { ...session.data, cyberAction: 'scan' };
                await ctx.editMessageText('🛡 Укажите цель (домен или IP). Активные проверки — только для целей, на которые у вас есть разрешение.');
                return;
            case 'cyber:code':
                session.flow = 'cyber';
                session.data = { ...session.data, cyberAction: 'code_scan' };
                await ctx.editMessageText('🧪 Пришлите код или укажите проект для статического анализа.');
                return;
            case 'dev:generate':
                session.flow = 'dev_generate';
                await ctx.editMessageText('✨ Опишите, какой код сгенерировать (язык по умолчанию — TypeScript).');
                return;
            case 'dev:create':
                session.flow = 'dev_project';
                await ctx.editMessageText('🏗 Формат: <имя_проекта> | <язык: typescript/javascript/python/gdscript/sql/html/css> | <описание задачи>');
                return;
            case 'dev:loc': {
                await ctx.editMessageText('📊 Считаю строки кода...');
                const result = await core.registry.require('dev').handleTask({
                    taskId: 0n,
                    userId: user.id,
                    module: 'dev',
                    title: 'loc',
                    payload: { action: 'loc', projectName: 'default' },
                    confirmed: true,
                    reportProgress: async () => undefined,
                });
                await ctx.editMessageText(result.summary.slice(0, 3500), { reply_markup: devMenu() });
                return;
            }
            case 'dev:review':
            case 'dev:docs':
            case 'dev:analyze':
            case 'dev:commit':
            case 'dev:zip':
                await ctx.editMessageText(data === 'dev:commit'
                    ? 'ℹ️ Используйте Projects → анализ, затем подтверждённый git-коммит через задачу.'
                    : 'ℹ️ Эта операция выполняется через очередь задач: создайте проект (🏗), затем повторите.', { reply_markup: devMenu() });
                return;
            case 'memory:save':
                session.flow = 'memory_save';
                await ctx.editMessageText('🧠 Формат: <заголовок> | <текст заметки>');
                return;
            case 'memory:search':
                session.flow = 'memory_search';
                await ctx.editMessageText('🔎 Что найти в памяти?');
                return;
            case 'memory:list': {
                const module = core.registry.require('memory');
                const result = await module.handleTask({
                    taskId: 0n,
                    userId: user.id,
                    module: 'memory',
                    title: 'list',
                    payload: { action: 'list' },
                    confirmed: true,
                    reportProgress: async () => undefined,
                });
                await ctx.editMessageText(result.summary.slice(0, 3500), { reply_markup: memoryMenu() });
                return;
            }
            case 'settings:usage': {
                const summary = await core.usage.monthSummary(user.id);
                await ctx.editMessageText([
                    `📈 Расходы за текущий месяц:`,
                    `Токены: ${formatUsage(summary.totalTokens)} (prompt ${formatUsage(summary.promptTokens)} / completion ${formatUsage(summary.completionTokens)})`,
                    `Стоимость: ~$${summary.costUsd.toFixed(4)}`,
                    '',
                    ...summary.byModel.map((m) => `• ${m.model}: ${formatUsage(m.totalTokens)} tok, ~$${m.costUsd.toFixed(4)}`),
                ].join('\n'), { reply_markup: settingsMenu() });
                return;
            }
            case 'settings:key': {
                const access = await loadUserAccess(core.prisma, core.env, user.id);
                const lines = [
                    '🔑 Собственный ключ OpenRouter',
                    '',
                    access.hasOwnKey
                        ? `Ключ подключён (${access.keyHint}). Платные модели тарифицируются на ваш ключ OpenRouter.`
                        : 'Ключ не подключён. Без него доступны только бесплатные модели «(free)».',
                    '',
                    'Ключ хранится зашифрованным (AES-256-GCM) и используется только для ваших запросов.',
                ];
                if (access.isAdmin)
                    lines.push('', '👑 Вы администратор: платные модели доступны на ключ сервера.');
                if (access.subscriptionActive && access.subscriptionUntil) {
                    lines.push('', `💳 Подписка активна до ${access.subscriptionUntil.toLocaleDateString('ru-RU')}.`);
                }
                await ctx.editMessageText(lines.join('\n'), { reply_markup: apiKeyMenu(access.hasOwnKey) });
                return;
            }
            case 'settings:key_add':
                session.flow = 'settings_key';
                await ctx.editMessageText('🔑 Пришлите ваш ключ OpenRouter одним сообщением (формат sk-or-...).\nПолучить: openrouter.ai/keys\nОтмена: /cancel');
                return;
            case 'settings:key_del':
                await clearUserOpenRouterKey(core.prisma, user.id);
                await core.audit.record({ userId: user.id, action: 'user.key.removed', severity: 'info' });
                await ctx.editMessageText('🗑 Ключ удалён. Доступны только бесплатные модели.', {
                    reply_markup: apiKeyMenu(false),
                });
                return;
            case 'settings:sub': {
                const access = await loadUserAccess(core.prisma, core.env, user.id);
                const status = access.isAdmin
                    ? '👑 Администратор — полный доступ.'
                    : access.subscriptionActive && access.subscriptionUntil
                        ? `💳 Подписка активна до ${access.subscriptionUntil.toLocaleDateString('ru-RU')}.`
                        : access.hasOwnKey
                            ? '🔑 Работаете на своём ключе — платные модели доступны.'
                            : '🆓 Бесплатный tier: только модели «(free)».\nДля платных моделей добавьте свой ключ OpenRouter (🔑) или оформите подписку у администратора.';
                await ctx.editMessageText(`💳 Подписка NEXUS AI\n\n${status}`, {
                    reply_markup: settingsMenu(),
                });
                return;
            }
            default:
                if (data.startsWith('settings:model:')) {
                    const kind = data.slice('settings:model:'.length);
                    const models = MODEL_CATALOG.filter((m) => kind === 'embedding' ? m.module === 'embedding' : m.module !== 'embedding');
                    await ctx.editMessageText(`Выберите модель (${kind}):`, {
                        reply_markup: modelListKeyboard(models, kind),
                    });
                    return;
                }
                await ctx.editMessageText('Неизвестное действие.', { reply_markup: mainMenu() });
        }
    }
    catch (error) {
        await replyError(ctx, error);
    }
}
async function showMenu(ctx, core, menu) {
    switch (menu) {
        case 'main':
            await ctx.editMessageText('🧠 NEXUS AI — главное меню:', { reply_markup: mainMenu() });
            return;
        case 'chat':
            await ctx.editMessageText('💬 Режим чата. Просто напишите сообщение.', {
                reply_markup: chatMenu(),
            });
            return;
        case 'agent':
            await ctx.editMessageText('🤖 Агент: планирование, инструменты, отчёты.', {
                reply_markup: agentMenu(),
            });
            return;
        case 'cyber':
            await ctx.editMessageText('🛡 Cyber Lab: DNS, TLS, HTTP, анализ кода.', {
                reply_markup: cyberMenu(),
            });
            return;
        case 'dev':
            await ctx.editMessageText('👨‍💻 Developer: генерация, проекты, анализ, git.', {
                reply_markup: devMenu(),
            });
            return;
        case 'memory':
            await ctx.editMessageText('🧠 Долговременная память.', { reply_markup: memoryMenu() });
            return;
        case 'projects':
            await ctx.editMessageText('📁 Проекты.', { reply_markup: projectsMenu() });
            return;
        case 'search': {
            await ctx.editMessageText('🌐 Веб-поиск встроен в AGENT: создайте задачу агента с web_search. Также доступен инструмент в агенте автоматически.', { reply_markup: mainMenu() });
            return;
        }
        case 'settings':
            await ctx.editMessageText('⚙️ Настройки.', { reply_markup: settingsMenu() });
            return;
        case 'status': {
            const settings = await core.prisma.userSettings.findUnique({
                where: { userId: ctx.from.id ? (await ensureUser(core.prisma, ctx.from)).id : 0n },
            });
            await ctx.editMessageText([
                '📊 NEXUS AI Status',
                `Модули: ${core.registry
                    .list()
                    .map((m) => m.name)
                    .join(', ')}`,
                `AI настроен: ${core.ai.configured ? 'да' : 'нет'}`,
                `Модель чата: ${settings?.chatModel ?? 'по умолчанию'}`,
            ].join('\n'), { reply_markup: mainMenu() });
            return;
        }
        default:
            await ctx.editMessageText('🧠 NEXUS AI — главное меню:', { reply_markup: mainMenu() });
    }
}
//# sourceMappingURL=callbacks.js.map