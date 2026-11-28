import type { NexusCore } from '../../core/nexus-core.js';
import type { NexusModule, TaskExecutionContext, TaskResult } from '../../core/types.js';
import { MemoryService } from './memory-service.js';
import { ValidationError } from '../../utils/errors.js';

export interface MemoryTaskPayload {
  action: 'save' | 'search' | 'list' | 'delete' | 'update';
  title?: string;
  content?: string;
  query?: string;
  category?: string;
  entryId?: string;
  tags?: string[];
}

export class MemoryModule implements NexusModule {
  public readonly name = 'memory' as const;
  public readonly description =
    'Long-term memory: preferences, notes, project knowledge, semantic search';
  public readonly dangerousOperations: string[] = [];

  private service: MemoryService | null = null;

  constructor(private readonly core: NexusCore) {}

  public getService(): MemoryService {
    if (!this.service) {
      this.service = new MemoryService(
        this.core.prisma,
        this.core.ai,
        this.core.env.OPENROUTER_EMBEDDING_MODEL,
      );
    }
    return this.service;
  }

  public async handleTask(ctx: TaskExecutionContext): Promise<TaskResult> {
    const payload = ctx.payload as unknown as MemoryTaskPayload;
    const service = this.getService();

    switch (payload.action) {
      case 'save': {
        const entry = await service.save({
          userId: ctx.userId,
          title: payload.title ?? 'Untitled',
          content: payload.content ?? '',
          category: payload.category,
          tags: payload.tags,
          source: 'task',
        });
        return { summary: `Сохранено в память: «${entry.title}»` };
      }
      case 'search': {
        const results = await service.searchSemantic(ctx.userId, payload.query ?? '');
        return {
          summary:
            results.length === 0
              ? 'По памяти ничего не найдено.'
              : results
                  .map((r) => `• [${r.category}] ${r.title} — ${r.content.slice(0, 200)}`)
                  .join('\n'),
          data: { results },
        };
      }
      case 'list': {
        const entries = await service.list(ctx.userId, payload.category, 20);
        return {
          summary:
            entries.length === 0
              ? 'Память пуста.'
              : entries.map((e) => `• #${e.id} [${e.kind}/${e.category}] ${e.title}`).join('\n'),
        };
      }
      case 'delete': {
        if (!payload.entryId) throw new ValidationError('entryId is required');
        const deleted = await service.delete(ctx.userId, BigInt(payload.entryId));
        return { summary: deleted ? 'Запись удалена.' : 'Запись не найдена.' };
      }
      case 'update': {
        if (!payload.entryId) throw new ValidationError('entryId is required');
        const updated = await service.update(ctx.userId, BigInt(payload.entryId), {
          title: payload.title,
          content: payload.content,
          category: payload.category,
          tags: payload.tags,
        });
        return {
          summary: updated ? `Запись #${payload.entryId} обновлена.` : 'Запись не найдена.',
        };
      }
      default:
        throw new ValidationError(`Unknown memory action: ${String(payload.action)}`);
    }
  }
}
