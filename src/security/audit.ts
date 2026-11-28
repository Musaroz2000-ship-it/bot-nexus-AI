import type { PrismaClient, Prisma } from '../../generated/prisma/index.js';
import { childLogger } from '../utils/logger.js';

const log = childLogger('audit');

export type AuditSeverity = 'info' | 'warning' | 'critical';

export interface AuditEvent {
  userId?: bigint | null;
  action: string;
  target?: string | null;
  details?: Record<string, unknown>;
  severity?: AuditSeverity;
}

/**
 * Append-only activity journal. Never stores secrets: callers must redact
 * tokens/keys before passing details.
 */
export class AuditLog {
  constructor(private readonly prisma: PrismaClient) {}

  public async record(event: AuditEvent): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          userId: event.userId ?? null,
          action: event.action,
          target: event.target ?? null,
          details: (event.details ?? {}) as unknown as Prisma.InputJsonValue,
          severity: event.severity ?? 'info',
        },
      });
    } catch (error) {
      log.error({ err: error, action: event.action }, 'failed to write audit log');
    }
  }
}
