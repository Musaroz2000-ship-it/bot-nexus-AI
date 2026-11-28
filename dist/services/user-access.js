import { isFreeModel, FREE_MODULE_MODELS } from '../ai/model-registry.js';
import { decryptSecret, encryptSecret, keyHint } from '../security/secret-box.js';
import { UpstreamError, ValidationError } from '../utils/errors.js';
const KEY_PATTERN = /^sk-or-[A-Za-z0-9-]{20,}$/;
export function hasActiveSubscription(subscriptionUntil) {
    return (subscriptionUntil !== null && subscriptionUntil !== undefined && subscriptionUntil > new Date());
}
export function canUsePaidModels(access) {
    return access.isAdmin || access.hasOwnKey || access.subscriptionActive;
}
export function resolveModelForAccess(access, requestedModel) {
    if (isFreeModel(requestedModel))
        return requestedModel;
    if (access.isAdmin || access.hasOwnKey || access.subscriptionActive) {
        return requestedModel;
    }
    return FREE_MODULE_MODELS.chat;
}
export function resolveModuleModel(access, module, chosenModel, envDefault) {
    const requested = chosenModel ?? envDefault;
    if (isFreeModel(requested))
        return requested;
    if (access.isAdmin || access.hasOwnKey || access.subscriptionActive) {
        return requested;
    }
    return FREE_MODULE_MODELS[module];
}
export async function loadUserAccess(prisma, env, userId) {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { settings: true },
    });
    if (!user) {
        throw new ValidationError('Пользователь не найден.');
    }
    const settings = user.settings;
    let ownKey = null;
    if (settings?.openrouterKeyEnc && env.USER_KEYS_SECRET.length >= 16) {
        try {
            ownKey = decryptSecret(settings.openrouterKeyEnc, env.USER_KEYS_SECRET);
        }
        catch {
            ownKey = null;
        }
    }
    const subscriptionUntil = settings?.subscriptionUntil ?? null;
    const telegramId = user.telegramId;
    const isAdmin = env.TELEGRAM_ADMIN_USER_IDS.split(',')
        .map((id) => id.trim())
        .includes(telegramId);
    return {
        userId,
        telegramId,
        isAdmin,
        subscriptionUntil,
        subscriptionActive: hasActiveSubscription(subscriptionUntil),
        hasOwnKey: ownKey !== null,
        keyHint: settings?.openrouterKeyHint ?? null,
        ownKey,
        chatModel: settings?.chatModel ?? null,
        agentModel: settings?.agentModel ?? null,
        devModel: settings?.devModel ?? null,
    };
}
export async function validateOpenRouterKey(baseUrl, apiKey) {
    if (!KEY_PATTERN.test(apiKey.trim())) {
        return { valid: false };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
        const response = await fetch(`${baseUrl.replace(/\/$/, '')}/auth/key`, {
            headers: { Authorization: `Bearer ${apiKey.trim()}` },
            signal: controller.signal,
        });
        if (!response.ok)
            return { valid: false };
        const payload = (await response.json());
        return {
            valid: true,
            label: payload.data?.label,
            usageUsd: payload.data?.usage,
            limitUsd: payload.data?.limit ?? null,
        };
    }
    catch {
        throw new UpstreamError('OpenRouter key check failed', 'Не удалось проверить ключ на стороне OpenRouter. Попробуйте позже.');
    }
    finally {
        clearTimeout(timeout);
    }
}
export async function saveUserOpenRouterKey(prisma, env, userId, apiKey) {
    if (env.USER_KEYS_SECRET.length < 16) {
        throw new ValidationError('Хранение пользовательских ключей отключено: задайте USER_KEYS_SECRET (минимум 16 символов) в переменных окружения сервера.');
    }
    const key = apiKey.trim();
    if (!KEY_PATTERN.test(key)) {
        throw new ValidationError('Ключ OpenRouter должен иметь вид sk-or-... Скопируйте его целиком из openrouter.ai/keys.');
    }
    const check = await validateOpenRouterKey(env.OPENROUTER_BASE_URL, key);
    if (!check.valid) {
        throw new ValidationError('OpenRouter отклонил этот ключ. Проверьте его на openrouter.ai/keys.');
    }
    const encrypted = encryptSecret(key, env.USER_KEYS_SECRET);
    const hint = keyHint(key);
    await prisma.userSettings.upsert({
        where: { userId },
        create: { userId, openrouterKeyEnc: encrypted, openrouterKeyHint: hint },
        update: { openrouterKeyEnc: encrypted, openrouterKeyHint: hint },
    });
    return { hint, label: check.label };
}
export async function clearUserOpenRouterKey(prisma, userId) {
    await prisma.userSettings.updateMany({
        where: { userId },
        data: { openrouterKeyEnc: null, openrouterKeyHint: null },
    });
}
export async function grantSubscription(prisma, telegramId, days) {
    const until = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    const user = await prisma.user.upsert({
        where: { telegramId },
        create: {
            telegramId,
            settings: { create: { subscriptionUntil: until } },
        },
        update: {},
        include: { settings: true },
    });
    await prisma.userSettings.upsert({
        where: { userId: user.id },
        create: { userId: user.id, subscriptionUntil: until },
        update: { subscriptionUntil: until },
    });
    return until;
}
export async function revokeSubscription(prisma, telegramId) {
    const user = await prisma.user.findUnique({ where: { telegramId } });
    if (!user)
        return false;
    const result = await prisma.userSettings.updateMany({
        where: { userId: user.id },
        data: { subscriptionUntil: null },
    });
    return result.count > 0;
}
//# sourceMappingURL=user-access.js.map