import { childLogger } from '../utils/logger.js';
const log = childLogger('audit');
/**
 * Append-only activity journal. Never stores secrets: callers must redact
 * tokens/keys before passing details.
 */
export class AuditLog {
    prisma;
    constructor(prisma) {
        this.prisma = prisma;
    }
    async record(event) {
        try {
            await this.prisma.auditLog.create({
                data: {
                    userId: event.userId ?? null,
                    action: event.action,
                    target: event.target ?? null,
                    details: (event.details ?? {}),
                    severity: event.severity ?? 'info',
                },
            });
        }
        catch (error) {
            log.error({ err: error, action: event.action }, 'failed to write audit log');
        }
    }
}
//# sourceMappingURL=audit.js.map