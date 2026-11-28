import { Worker, type Job } from 'bullmq';
import type { NexusCore } from '../core/nexus-core.js';
import { TASK_QUEUE } from '../core/task-manager.js';
import { getRedis } from '../database/redis.js';
import { childLogger } from '../utils/logger.js';

const log = childLogger('worker');

export interface TaskJobData {
  taskId: string;
}

export async function startTaskWorker(core: NexusCore): Promise<Worker<TaskJobData> | null> {
  const redis = getRedis();
  if (!redis) {
    log.warn('redis unavailable; tasks run inline, no background worker');
    return null;
  }

  const worker = new Worker<TaskJobData>(
    TASK_QUEUE,
    async (job: Job<TaskJobData>) => {
      const taskId = BigInt(job.data.taskId);
      log.info({ taskId: job.data.taskId, attempt: job.attemptsMade + 1 }, 'processing task');
      const result = await core.tasks.execute(taskId);
      return result ? { summary: result.summary.slice(0, 5000) } : { summary: '' };
    },
    {
      connection: redis.duplicate(),
      concurrency: 2,
    },
  );

  worker.on('completed', (job) => log.info({ jobId: job.id }, 'job completed'));
  worker.on('failed', (job, error) => log.error({ jobId: job?.id, err: error }, 'job failed'));

  log.info('bullmq worker started');
  return worker;
}

export async function stopTaskWorker(worker: Worker<TaskJobData> | null): Promise<void> {
  if (worker) await worker.close();
}
