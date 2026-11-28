import { randomUUID } from 'node:crypto';
import { ConfigurationError, ValidationError } from '../utils/errors.js';
import { childLogger } from '../utils/logger.js';
const log = childLogger('db');
let prismaInstance = null;
export async function getPrisma() {
    if (prismaInstance)
        return prismaInstance;
    try {
        const { PrismaClient } = await import('../../generated/prisma/index.js');
        prismaInstance = new PrismaClient({
            log: ['warn', 'error'],
        });
        return prismaInstance;
    }
    catch (error) {
        throw new ConfigurationError(`Prisma client is not available: ${String(error)}`, 'База данных не инициализирована. Выполните: npm run db:generate');
    }
}
export async function connectPrisma() {
    const prisma = await getPrisma();
    await prisma.$connect();
    log.info('database connected');
    return prisma;
}
export async function disconnectPrisma() {
    if (prismaInstance) {
        await prismaInstance.$disconnect();
        prismaInstance = null;
        log.info('database disconnected');
    }
}
/** Per-user data isolation guard: every memory/project query must filter by userId. */
export function assertUserId(userId) {
    if (typeof userId !== 'bigint' || userId <= 0n) {
        throw new ValidationError('userId is required for user-scoped queries');
    }
    return userId;
}
export function newCorrelationId() {
    return randomUUID();
}
//# sourceMappingURL=prisma.js.map