import { describe, expect, it, vi } from 'vitest';
import { TaskManager } from '../src/core/task-manager.js';
import { ModuleRegistry } from '../src/core/module-registry.js';
import type { NexusModule, TaskExecutionContext, TaskResult } from '../src/core/types.js';

function fakePrisma() {
  const tasks = new Map<bigint, Record<string, unknown>>();
  let nextId = 1n;
  return {
    task: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = nextId++;
        const row = { id, ...data, payload: data.payload ?? {} };
        tasks.set(id, row);
        return row;
      }),
      findUnique: vi.fn(
        async ({ where }: { where: { id: bigint } }) => tasks.get(where.id) ?? null,
      ),
      findFirst: vi.fn(async ({ where }: { where: { id?: bigint; userId?: bigint } }) => {
        for (const row of tasks.values()) {
          if (where.id !== undefined && row.id !== where.id) continue;
          if (where.userId !== undefined && row.userId !== where.userId) continue;
          return row;
        }
        return null;
      }),
      findMany: vi.fn(async () => [...tasks.values()]),
      update: vi.fn(
        async ({ where, data }: { where: { id: bigint }; data: Record<string, unknown> }) => {
          const row = tasks.get(where.id) ?? {};
          const updated = { ...row, ...data };
          tasks.set(where.id, updated);
          return updated;
        },
      ),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
  } as unknown as import('../generated/prisma/index.js').PrismaClient;
}

function fakeModule(overrides?: Partial<NexusModule>): NexusModule {
  return {
    name: 'cyber',
    description: 'test',
    dangerousOperations: [],
    handleTask: async (ctx: TaskExecutionContext): Promise<TaskResult> => {
      await ctx.reportProgress(50);
      return { summary: 'ok' };
    },
    ...overrides,
  } as NexusModule;
}

describe('task manager', () => {
  it('creates a confirmed task and executes it', async () => {
    const prisma = fakePrisma();
    const registry = new ModuleRegistry();
    registry.register(fakeModule());
    const manager = new TaskManager(prisma, registry);

    const task = await manager.createTask({
      userId: 1n,
      module: 'cyber',
      title: 'test scan',
      payload: { action: 'scan', target: 'example.com' },
    });
    expect(task.status).toBe('queued');
    expect(task.confirmed).toBe(true);

    const result = await manager.execute(task.id);
    expect(result?.summary).toBe('ok');
    const stored = await prisma.task.findUnique({ where: { id: task.id } });
    expect(stored?.status).toBe('done');
  });

  it('holds dangerous tasks for confirmation', async () => {
    const prisma = fakePrisma();
    const registry = new ModuleRegistry();
    registry.register(fakeModule({ name: 'agent', dangerousOperations: ['external actions'] }));
    const manager = new TaskManager(prisma, registry);

    const task = await manager.createTask({
      userId: 1n,
      module: 'agent',
      title: 'agent run',
      payload: { action: 'run', goal: 'g' },
    });
    expect(task.status).toBe('awaiting_confirmation');
    expect(task.confirmed).toBe(false);

    const confirmed = await manager.confirmTask(task.id, 1n);
    expect(confirmed?.status).toBe('queued');
    expect(confirmed?.confirmed).toBe(true);
  });

  it('marks failed tasks when the module throws', async () => {
    const prisma = fakePrisma();
    const registry = new ModuleRegistry();
    registry.register(
      fakeModule({
        handleTask: async () => {
          throw new Error('boom');
        },
      }),
    );
    const manager = new TaskManager(prisma, registry);
    const task = await manager.createTask({
      userId: 1n,
      module: 'cyber',
      title: 't',
      confirmed: true,
    });
    task.maxAttempts = 1;
    await prisma.task.update({ where: { id: task.id }, data: { maxAttempts: 1 } });

    const result = await manager.execute(task.id);
    expect(result).toBeNull();
    const stored = await prisma.task.findUnique({ where: { id: task.id } });
    expect(stored?.status).toBe('failed');
    expect(stored?.error).toBe('boom');
  });

  it('fails tasks for unregistered modules', async () => {
    const prisma = fakePrisma();
    const manager = new TaskManager(prisma, new ModuleRegistry());
    const task = await manager.createTask({
      userId: 1n,
      module: 'dev',
      title: 't',
      confirmed: true,
    });
    await manager.execute(task.id);
    const stored = await prisma.task.findUnique({ where: { id: task.id } });
    expect(stored?.status).toBe('failed');
  });
});
