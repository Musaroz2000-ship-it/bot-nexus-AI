import type { PrismaClient, Task } from '../../generated/prisma/index.js';
import type {
  NexusModuleName,
  NexusTaskPayload,
  TaskExecutionContext,
  TaskResult,
} from './types.js';
import { isNexusModuleName } from './types.js';
import { ModuleRegistry } from './module-registry.js';
import { NexusError } from '../utils/errors.js';
import { childLogger } from '../utils/logger.js';
import { getRedis } from '../database/redis.js';

const log = childLogger('tasks');
export const TASK_QUEUE = 'nexus-tasks';

export interface CreateTaskInput {
  userId: bigint;
  module: NexusModuleName;
  title: string;
  payload?: NexusTaskPayload;
  requiresConfirmation?: boolean;
  confirmed?: boolean;
  priority?: number;
}

export class TaskManager {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly registry: ModuleRegistry,
  ) {}

  public async createTask(input: CreateTaskInput): Promise<Task> {
    const dangerous = this.isDangerous(input.module, input.payload);
    const needsConfirmation = (input.requiresConfirmation ?? false) || dangerous;
    const confirmed = input.confirmed ?? false;

    if (needsConfirmation && !confirmed) {
      const task = await this.prisma.task.create({
        data: {
          userId: input.userId,
          module: input.module,
          title: input.title,
          payload: (input.payload ?? {}) as object,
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
        payload: (input.payload ?? {}) as object,
        status: 'queued',
        confirmed: true,
        priority: input.priority ?? 5,
      },
    });
    await this.enqueue(task);
    return task;
  }

  public async confirmTask(taskId: bigint, userId: bigint): Promise<Task | null> {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, userId, status: 'awaiting_confirmation' },
    });
    if (!task) return null;
    const updated = await this.prisma.task.update({
      where: { id: task.id },
      data: { confirmed: true, status: 'queued' },
    });
    await this.enqueue(updated);
    return updated;
  }

  public async enqueue(task: Task): Promise<void> {
    const redis = getRedis();
    if (!redis) {
      log.warn({ taskId: String(task.id) }, 'redis unavailable; execute inline');
      void this.execute(task.id).catch((error) =>
        log.error({ err: error, taskId: String(task.id) }, 'inline execution failed'),
      );
      return;
    }
    const { Queue } = await import('bullmq');
    const queue = new Queue(TASK_QUEUE, { connection: redis.duplicate() });
    await queue.add(
      'run',
      { taskId: task.id.toString() },
      {
        attempts: task.maxAttempts,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    );
    await queue.close();
  }

  public async execute(taskId: bigint): Promise<TaskResult | null> {
    const task = await this.prisma.task.findUnique({ where: { id: taskId } });
    if (!task) return null;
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

    const ctx: TaskExecutionContext = {
      taskId: task.id,
      userId: task.userId,
      module: task.module as NexusModuleName,
      title: task.title,
      payload: (task.payload ?? {}) as NexusTaskPayload,
      confirmed: task.confirmed,
      reportProgress: async (percent, note) => {
        const progress = Math.max(0, Math.min(100, Math.round(percent)));
        await this.prisma.task.update({
          where: { id: task.id },
          data: { progress },
        });
        if (note) log.info({ taskId: String(task.id), progress, note }, 'task progress');
      },
    };

    try {
      const result = await module.handleTask(ctx);
      await this.prisma.task.update({
        where: { id: task.id },
        data: {
          status: 'done',
          progress: 100,
          result: (result.data ?? { summary: result.summary }) as object,
          finishedAt: new Date(),
        },
      });
      log.info({ taskId: String(task.id), module: task.module }, 'task completed');
      return result;
    } catch (error) {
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
        if (refreshed) await this.enqueue(refreshed);
      }
      return null;
    }
  }

  public async resumeInterrupted(): Promise<number> {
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

  public async listUserTasks(userId: bigint, limit = 10): Promise<Task[]> {
    return this.prisma.task.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  public async getTask(taskId: bigint, userId: bigint): Promise<Task | null> {
    return this.prisma.task.findFirst({ where: { id: taskId, userId } });
  }

  private isDangerous(module: NexusModuleName, payload?: NexusTaskPayload): boolean {
    const registered = this.registry.get(module);
    if (!registered) return false;
    if (registered.dangerousOperations.length === 0) return false;
    return payload?.['dangerous'] === true || module === 'agent';
  }

  private async fail(task: Task, message: string): Promise<void> {
    await this.prisma.task.update({
      where: { id: task.id },
      data: { status: 'failed', error: message, finishedAt: new Date() },
    });
  }
}

export function taskErrorSummary(error: unknown): string {
  if (error instanceof NexusError) return error.userMessage;
  if (error instanceof Error) return error.message;
  return String(error);
}
