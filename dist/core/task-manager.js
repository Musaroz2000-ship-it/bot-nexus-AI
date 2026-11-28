import { isNexusModuleName } from './types.js';
import { NexusError } from '../utils/errors.js';
import { childLogger } from '../utils/logger.js';
import { getRedis } from '../database/redis.js';
const log = childLogger('tasks');
export const TASK_QUEUE = 'nexus-tasks';
export class TaskManager {
    prisma;
    registry;
    constructor(prisma, registry) {
        this.prisma = prisma;
        this.registry = registry;
    }
    async createTask(input) {
        const dangerous = this.isDangerous(input.module, input.payload);
        const needsConfirmation = (input.requiresConfirmation ?? false) || dangerous;
        const confirmed = input.confirmed ?? false;
        if (needsConfirmation && !confirmed) {
            const task = await this.prisma.task.create({
                data: {
                    userId: input.userId,
                    module: input.module,
                    title: input.title,
                    payload: (input.payload ?? {}),
                    status: 'awaiting_confirmation',
                    confirmed: false,
                    priority: input.priority ?? 5,
                },
            });
            log.info({ taskId: String(task.id), module: input.module }, 'task awaiting confirmation');
            return task;
        }
        const task = await this.prisma.task.create({
            data: {
                userId: input.userId,
                module: input.module,
                title: input.title,
                payload: (input.payload ?? {}),
                status: 'queued',
                confirmed: true,
                priority: input.priority ?? 5,
            },
        });
        await this.enqueue(task);
        return task;
    }
    async confirmTask(taskId, userId) {
        const task = await this.prisma.task.findFirst({
            where: { id: taskId, userId, status: 'awaiting_confirmation' },
        });
        if (!task)
            return null;
        const updated = await this.prisma.task.update({
            where: { id: task.id },
            data: { confirmed: true, status: 'queued' },
        });
        await this.enqueue(updated);
        return updated;
    }
    async enqueue(task) {
        const redis = getRedis();
        if (!redis) {
            log.warn({ taskId: String(task.id) }, 'redis unavailable; execute inline');
            void this.execute(task.id).catch((error) => log.error({ err: error, taskId: String(task.id) }, 'inline execution failed'));
            return;
        }
        const { Queue } = await import('bullmq');
        const queue = new Queue(TASK_QUEUE, { connection: redis.duplicate() });
        await queue.add('run', { taskId: task.id.toString() }, {
            attempts: task.maxAttempts,
            backoff: { type: 'exponential', delay: 3000 },
            removeOnComplete: 100,
            removeOnFail: 200,
        });
        await queue.close();
    }
    async execute(taskId) {
        const task = await this.prisma.task.findUnique({ where: { id: taskId } });
        if (!task)
            return null;
        if (!isNexusModuleName(task.module)) {
            await this.fail(task, `Unknown module: ${task.module}`);
            return null;
        }
        const module = this.registry.get(task.module);
        if (!module) {
            await this.fail(task, `Module "${task.module}" is not registered`);
            return null;
        }
        const startedAt = new Date();
        await this.prisma.task.update({
            where: { id: task.id },
            data: { status: 'running', startedAt, attempts: { increment: 1 } },
        });
        const ctx = {
            taskId: task.id,
            userId: task.userId,
            module: task.module,
            title: task.title,
            payload: (task.payload ?? {}),
            confirmed: task.confirmed,
            reportProgress: async (percent, note) => {
                const progress = Math.max(0, Math.min(100, Math.round(percent)));
                await this.prisma.task.update({
                    where: { id: task.id },
                    data: { progress },
                });
                if (note)
                    log.info({ taskId: String(task.id), progress, note }, 'task progress');
            },
        };
        try {
            const result = await module.handleTask(ctx);
            await this.prisma.task.update({
                where: { id: task.id },
                data: {
                    status: 'done',
                    progress: 100,
                    result: (result.data ?? { summary: result.summary }),
                    finishedAt: new Date(),
                },
            });
            log.info({ taskId: String(task.id), module: task.module }, 'task completed');
            return result;
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const canRetry = task.attempts < task.maxAttempts;
            await this.prisma.task.update({
                where: { id: task.id },
                data: {
                    status: canRetry ? 'queued' : 'failed',
                    error: message,
                    finishedAt: canRetry ? null : new Date(),
                },
            });
            log.error({ err: error, taskId: String(task.id), canRetry }, 'task failed');
            if (canRetry) {
                const refreshed = await this.prisma.task.findUnique({ where: { id: task.id } });
                if (refreshed)
                    await this.enqueue(refreshed);
            }
            return null;
        }
    }
    async resumeInterrupted() {
        const stale = await this.prisma.task.findMany({
            where: { status: { in: ['running', 'queued'] } },
            take: 50,
            orderBy: { createdAt: 'asc' },
        });
        for (const task of stale) {
            await this.prisma.task.update({
                where: { id: task.id },
                data: { status: 'queued' },
            });
            await this.enqueue(task);
        }
        if (stale.length > 0) {
            log.info({ count: stale.length }, 'resumed interrupted tasks');
        }
        return stale.length;
    }
    async listUserTasks(userId, limit = 10) {
        return this.prisma.task.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            take: limit,
        });
    }
    async getTask(taskId, userId) {
        return this.prisma.task.findFirst({ where: { id: taskId, userId } });
    }
    isDangerous(module, payload) {
        const registered = this.registry.get(module);
        if (!registered)
            return false;
        if (registered.dangerousOperations.length === 0)
            return false;
        return payload?.['dangerous'] === true || module === 'agent';
    }
    async fail(task, message) {
        await this.prisma.task.update({
            where: { id: task.id },
            data: { status: 'failed', error: message, finishedAt: new Date() },
        });
    }
}
export function taskErrorSummary(error) {
    if (error instanceof NexusError)
        return error.userMessage;
    if (error instanceof Error)
        return error.message;
    return String(error);
}
//# sourceMappingURL=task-manager.js.map