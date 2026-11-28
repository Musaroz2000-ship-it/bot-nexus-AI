import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/index.js';
import { ConfigurationError, ValidationError } from '../utils/errors.js';
import { childLogger } from '../utils/logger.js';

const log = childLogger('db');

let prismaInstance: PrismaClient | null = null;

export async function getPrisma(): Promise<PrismaClient> {
  if (prismaInstance) return prismaInstance;
  try {
    const { PrismaClient } = await import('../../generated/prisma/index.js');
    prismaInstance = new PrismaClient({
      log: ['warn', 'error'],
    });
    return prismaInstance;
  } catch (error) {
    throw new ConfigurationError(
      `Prisma client is not available: ${String(error)}`,
      'База данных не инициализирована. Выполните: npm run db:generate',
    );
  }
}

export async function connectPrisma(): Promise<PrismaClient> {
  const prisma = await getPrisma();
  await prisma.$connect();
  log.info('database connected');
  return prisma;
}

export async function disconnectPrisma(): Promise<void> {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
    log.info('database disconnected');
  }
}

/** Per-user data isolation guard: every memory/project query must filter by userId. */
export function assertUserId(userId: bigint): bigint {
  if (typeof userId !== 'bigint' || userId <= 0n) {
    throw new ValidationError('userId is required for user-scoped queries');
  }
  return userId;
}

export function newCorrelationId(): string {
  return randomUUID();
}
