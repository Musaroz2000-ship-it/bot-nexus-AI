import type { PrismaClient } from '../../generated/prisma/index.js';
import type { UsageSink } from './openrouter-client.js';
import { tokenLimitPerUser } from '../config/tokens.js';

export interface UsageSummary {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  byModel: Array<{ model: string; totalTokens: number; costUsd: number }>;
}

export class UsageTracker implements UsageSink {
  constructor(private readonly prisma: PrismaClient) {}

  public async record(event: {
    userId?: bigint;
    module: string;
    model: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costUsd: number;
  }): Promise<void> {
    if (!event.userId) return;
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

  public async monthSummary(userId: bigint, now: Date = new Date()): Promise<UsageSummary> {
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

    const summary: UsageSummary = {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      costUsd: 0,
      byModel: [],
    };
    const perModel = new Map<string, { totalTokens: number; costUsd: number }>();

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

  public async checkTokenBudget(
    userId: bigint,
    userLimitOverride: number,
    now: Date = new Date(),
  ): Promise<{ withinBudget: boolean; used: number; limit: number }> {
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
