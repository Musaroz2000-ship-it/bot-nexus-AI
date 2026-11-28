import { tokenLimitPerUser } from '../config/tokens.js';
export class UsageTracker {
    prisma;
    constructor(prisma) {
        this.prisma = prisma;
    }
    async record(event) {
        if (!event.userId)
            return;
        await this.prisma.usageRecord.create({
            data: {
                userId: event.userId,
                module: event.module,
                model: event.model,
                promptTokens: event.promptTokens,
                completionTokens: event.completionTokens,
                totalTokens: event.totalTokens,
                costUsd: event.costUsd,
            },
        });
    }
    async monthSummary(userId, now = new Date()) {
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const records = await this.prisma.usageRecord.findMany({
            where: { userId, createdAt: { gte: monthStart } },
            select: {
                model: true,
                promptTokens: true,
                completionTokens: true,
                totalTokens: true,
                costUsd: true,
            },
        });
        const summary = {
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            costUsd: 0,
            byModel: [],
        };
        const perModel = new Map();
        for (const record of records) {
            summary.promptTokens += record.promptTokens;
            summary.completionTokens += record.completionTokens;
            summary.totalTokens += record.totalTokens;
            summary.costUsd += record.costUsd;
            const current = perModel.get(record.model) ?? { totalTokens: 0, costUsd: 0 };
            current.totalTokens += record.totalTokens;
            current.costUsd += record.costUsd;
            perModel.set(record.model, current);
        }
        summary.byModel = [...perModel.entries()].map(([model, stats]) => ({
            model,
            ...stats,
        }));
        return summary;
    }
    async checkTokenBudget(userId, userLimitOverride, now = new Date()) {
        const limit = userLimitOverride > 0 ? userLimitOverride : tokenLimitPerUser();
        if (limit <= 0) {
            return { withinBudget: true, used: 0, limit: 0 };
        }
        const summary = await this.monthSummary(userId, now);
        return {
            withinBudget: summary.totalTokens < limit,
            used: summary.totalTokens,
            limit,
        };
    }
}
//# sourceMappingURL=usage-tracker.js.map