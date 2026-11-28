import { loadEnv, adminTelegramIds, allowedTelegramIds } from '../config/env.js';
import { OpenRouterClient } from '../ai/openrouter-client.js';
import { UsageTracker } from '../ai/usage-tracker.js';
import { ModuleRegistry } from './module-registry.js';
import { TaskManager } from './task-manager.js';
import { AuditLog } from '../security/audit.js';
import { RateLimiter } from '../security/rate-limiter.js';
import { connectRedis } from '../database/redis.js';
import { connectPrisma, disconnectPrisma } from '../database/prisma.js';
import { bootstrapDatabase } from '../database/bootstrap.js';
import { disconnectRedis } from '../database/redis.js';
import { childLogger } from '../utils/logger.js';
import { MemoryModule } from '../modules/memory/index.js';
import { DevModule } from '../modules/dev/index.js';
import { CyberModule } from '../modules/cyber/index.js';
import { AgentModule } from '../modules/agent/index.js';
import { ChatService } from '../services/chat-service.js';
import { loadUserAccess, resolveModuleModel } from '../services/user-access.js';
const log = childLogger('core');
export class NexusCore {
    env = loadEnv();
    prisma;
    ai;
    usage;
    audit;
    rateLimiter;
    registry = new ModuleRegistry();
    tasks;
    chat;
    constructor(options = {}) {
        this.rateLimiter = new RateLimiter(this.env.RATE_LIMIT_PER_MINUTE);
        this.options = options;
    }
    options;
    async start() {
        this.prisma = await connectPrisma();
        if (this.env.AUTO_DB_PUSH) {
            await bootstrapDatabase(this.prisma);
        }
        const redis = await connectRedis(this.env.REDIS_URL);
        this.usage = new UsageTracker(this.prisma);
        this.ai = new OpenRouterClient({
            baseUrl: this.env.OPENROUTER_BASE_URL,
            apiKey: this.env.OPENROUTER_API_KEY,
            usageSink: this.usage,
        });
        this.audit = new AuditLog(this.prisma);
        this.tasks = new TaskManager(this.prisma, this.registry);
        this.registry.register(new MemoryModule(this));
        this.registry.register(new DevModule(this));
        this.registry.register(new CyberModule(this));
        this.registry.register(new AgentModule(this));
        this.chat = new ChatService(this);
        await this.tasks.resumeInterrupted();
        log.info({ redis: Boolean(redis), modules: this.registry.list().map((m) => m.name) }, 'nexus core started');
        return this;
    }
    async shutdown() {
        await disconnectRedis();
        await disconnectPrisma();
        log.info('nexus core stopped');
    }
    isUserAllowed(telegramId) {
        if (this.isUserAdmin(telegramId))
            return true;
        const allowed = allowedTelegramIds(this.env);
        if (allowed.size === 0)
            return true;
        if (allowed.has(telegramId))
            return true;
        return this.env.TELEGRAM_OPEN_ACCESS;
    }
    async aiForUser(userId, module) {
        const access = await loadUserAccess(this.prisma, this.env, userId);
        const chosen = module === 'chat'
            ? access.chatModel
            : module === 'agent'
                ? access.agentModel
                : access.devModel;
        const envDefault = module === 'chat'
            ? this.env.OPENROUTER_CHAT_MODEL
            : module === 'agent'
                ? this.env.OPENROUTER_AGENT_MODEL
                : this.env.OPENROUTER_DEV_MODEL;
        const model = resolveModuleModel(access, module, chosen, envDefault);
        const client = access.ownKey ? this.ai.withKey(access.ownKey) : this.ai;
        return { client, model, access };
    }
    isUserAdmin(telegramId) {
        return adminTelegramIds(this.env).has(telegramId);
    }
}
//# sourceMappingURL=nexus-core.js.map