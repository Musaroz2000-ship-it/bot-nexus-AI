import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import type { NexusCore } from '../core/nexus-core.js';
import { isNexusModuleName } from '../core/types.js';
import { ValidationError } from '../utils/errors.js';
import { childLogger } from '../utils/logger.js';

const log = childLogger('api');

export async function startApi(core: NexusCore): Promise<ReturnType<typeof Fastify> | null> {
  if (!core.env.API_ENABLED) {
    log.info('api disabled');
    return null;
  }

  const app = Fastify({ logger: false });

  await app.register(cors, { origin: false });
  await app.register(rateLimit, {
    max: core.env.RATE_LIMIT_PER_MINUTE,
    timeWindow: '1 minute',
  });

  app.addHook('onRequest', async (request, reply) => {
    if (request.url.startsWith('/health')) return;
    if (!core.env.API_TOKEN) return;
    const auth = request.headers.authorization ?? '';
    if (auth !== `Bearer ${core.env.API_TOKEN}`) {
      await reply.code(401).send({ error: 'unauthorized' });
    }
  });

  app.get('/health', async () => ({ status: 'ok', time: new Date().toISOString() }));

  app.get('/status', async () => {
    const queued = await core.prisma.task.count({ where: { status: 'queued' } });
    const running = await core.prisma.task.count({ where: { status: 'running' } });
    return {
      modules: core.registry.list().map((m) => m.name),
      ai: core.ai.configured ? 'configured' : 'not-configured',
      tasks: { queued, running },
    };
  });

  app.post<{
    Body: { module: string; title: string; payload?: Record<string, unknown>; confirmed?: boolean };
  }>('/tasks', async (request, reply) => {
    const { module, title, payload, confirmed } = request.body ?? {};
    if (!module || !isNexusModuleName(module)) {
      throw new ValidationError('module must be one of: cyber, agent, dev, memory, chat');
    }
    if (!title) throw new ValidationError('title is required');
    const userId = await ensureApiUser(core);
    const task = await core.tasks.createTask({
      userId,
      module,
      title,
      payload: payload ?? {},
      confirmed: confirmed ?? false,
    });
    return reply.code(201).send({
      id: task.id.toString(),
      status: task.status,
      module: task.module,
    });
  });

  app.get<{ Params: { id: string } }>('/tasks/:id', async (request, reply) => {
    const userId = await ensureApiUser(core);
    const task = await core.tasks.getTask(BigInt(request.params.id), userId);
    if (!task) return reply.code(404).send({ error: 'not found' });
    return {
      id: task.id.toString(),
      status: task.status,
      module: task.module,
      progress: task.progress,
      result: task.result,
      error: task.error,
    };
  });

  app.get<{ Querystring: { q: string } }>('/memory/search', async (request, _reply) => {
    const q = request.query.q;
    if (!q) throw new ValidationError('query parameter q is required');
    const userId = await ensureApiUser(core);
    const module = core.registry.require('memory');
    const result = await module.handleTask({
      taskId: 0n,
      userId,
      module: 'memory',
      title: 'search',
      payload: { action: 'search', query: q },
      confirmed: true,
      reportProgress: async () => undefined,
    });
    return { query: q, summary: result.summary };
  });

  app.setErrorHandler((error, _request, reply) => {
    log.error({ err: error }, 'api error');
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    const message = error instanceof Error ? error.message : String(error);
    reply.code(status).send({ error: message.slice(0, 300) });
  });

  await app.listen({ port: core.env.API_PORT, host: core.env.API_HOST });
  log.info({ port: core.env.API_PORT, host: core.env.API_HOST }, 'api server started');
  return app;
}

let apiUserId: bigint | null = null;

async function ensureApiUser(core: NexusCore): Promise<bigint> {
  if (apiUserId) return apiUserId;
  const user = await core.prisma.user.upsert({
    where: { telegramId: 'api-service' },
    create: { telegramId: 'api-service', username: 'api', settings: { create: {} } },
    update: {},
  });
  apiUserId = user.id;
  return user.id;
}

export async function stopApi(app: ReturnType<typeof Fastify> | null): Promise<void> {
  if (app) await app.close();
}
