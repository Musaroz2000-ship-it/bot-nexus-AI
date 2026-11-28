import type { PrismaClient, MemoryEntry } from '../../../generated/prisma/index.js';
import type { OpenRouterClient } from '../../ai/openrouter-client.js';
import { assertUserId } from '../../database/prisma.js';
import { ValidationError } from '../../utils/errors.js';
import { analyzePromptInjection } from '../../security/prompt-injection.js';

export interface MemorySearchResult {
  id: string;
  title: string;
  content: string;
  category: string;
  kind: string;
  importance: number;
  score: number;
  createdAt: Date;
}

export interface SaveMemoryInput {
  userId: bigint;
  title: string;
  content: string;
  category?: string;
  kind?: string;
  tags?: string[];
  importance?: number;
  source?: string;
}

export const EMBEDDING_DIMENSION = 1536;

/**
 * pgvector requires a fixed dimension for the HNSW index, so every embedding
 * is normalized to EMBEDDING_DIMENSION (truncated or zero-padded).
 */
export function normalizeVector(embedding: number[], dimension = EMBEDDING_DIMENSION): number[] {
  if (embedding.length === dimension) return embedding;
  if (embedding.length > dimension) return embedding.slice(0, dimension);
  return [...embedding, ...new Array(dimension - embedding.length).fill(0)];
}

export function toVectorLiteral(embedding: number[]): string {
  return `[${normalizeVector(embedding).join(',')}]`;
}

export class MemoryService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly ai: OpenRouterClient,
    private readonly embeddingModel: string,
  ) {}

  public async save(input: SaveMemoryInput): Promise<MemoryEntry> {
    assertUserId(input.userId);
    if (input.title.trim().length === 0) {
      throw new ValidationError('Memory title must not be empty');
    }
    const injection = analyzePromptInjection(input.content);
    if (injection.risky) {
      throw new ValidationError(
        'Memory content rejected by prompt-injection filter',
        'Текст отклонён фильтром безопасности (похоже на prompt injection).',
      );
    }

    let embedding: number[] | null = null;
    if (this.ai.configured) {
      try {
        const result = await this.ai.embed(
          `${input.title}\n${input.content}`.slice(0, 8000),
          this.embeddingModel,
        );
        embedding = result.embedding;
      } catch {
        embedding = null;
      }
    }

    const vectorLiteral = embedding ? toVectorLiteral(embedding) : null;

    const entry = await this.prisma.$queryRaw<Array<{ id: bigint }>>`
      INSERT INTO memory_entries ("userId", category, kind, title, content, tags, importance, source, embedding, "updatedAt")
      VALUES (${input.userId}, ${input.category ?? 'general'}, ${input.kind ?? 'note'},
              ${input.title}, ${input.content}, ${input.tags ?? []}::text[],
              ${input.importance ?? 1}, ${input.source ?? null},
              ${vectorLiteral}::vector, NOW())
      RETURNING id
    `;

    const created = await this.prisma.memoryEntry.findUniqueOrThrow({
      where: { id: entry[0]!.id },
    });
    return created;
  }

  public async list(userId: bigint, category?: string, limit = 20): Promise<MemoryEntry[]> {
    assertUserId(userId);
    return this.prisma.memoryEntry.findMany({
      where: { userId, ...(category ? { category } : {}) },
      orderBy: [{ importance: 'desc' }, { updatedAt: 'desc' }],
      take: limit,
    });
  }

  public async searchSemantic(
    userId: bigint,
    query: string,
    limit = 5,
  ): Promise<MemorySearchResult[]> {
    assertUserId(userId);
    if (!this.ai.configured) {
      return this.searchText(userId, query, limit);
    }

    let embedding: number[];
    try {
      embedding = (await this.ai.embed(query, this.embeddingModel)).embedding;
    } catch {
      return this.searchText(userId, query, limit);
    }
    const vectorLiteral = toVectorLiteral(embedding);

    const rows = await this.prisma.$queryRaw<
      Array<{
        id: bigint;
        title: string;
        content: string;
        category: string;
        kind: string;
        importance: number;
        distance: number;
        createdAt: Date;
      }>
    >`
      SELECT id, title, content, category, kind, importance,
             embedding <=> ${vectorLiteral}::vector AS distance,
             "createdAt"
      FROM memory_entries
      WHERE "userId" = ${userId} AND embedding IS NOT NULL
      ORDER BY embedding <=> ${vectorLiteral}::vector
      LIMIT ${limit}
    `;

    return rows.map((row) => ({
      id: row.id.toString(),
      title: row.title,
      content: row.content,
      category: row.category,
      kind: row.kind,
      importance: row.importance,
      score: 1 - row.distance,
      createdAt: row.createdAt,
    }));
  }

  public async searchText(userId: bigint, query: string, limit = 5): Promise<MemorySearchResult[]> {
    assertUserId(userId);
    const entries = await this.prisma.memoryEntry.findMany({
      where: {
        userId,
        OR: [
          { title: { contains: query, mode: 'insensitive' } },
          { content: { contains: query, mode: 'insensitive' } },
          { tags: { has: query.toLowerCase() } },
        ],
      },
      take: limit,
      orderBy: { updatedAt: 'desc' },
    });
    return entries.map((entry) => ({
      id: entry.id.toString(),
      title: entry.title,
      content: entry.content,
      category: entry.category,
      kind: entry.kind,
      importance: entry.importance,
      score: 1,
      createdAt: entry.createdAt,
    }));
  }

  public async update(
    userId: bigint,
    entryId: bigint,
    patch: {
      title?: string;
      content?: string;
      category?: string;
      importance?: number;
      tags?: string[];
    },
  ): Promise<MemoryEntry | null> {
    assertUserId(userId);
    const existing = await this.prisma.memoryEntry.findFirst({
      where: { id: entryId, userId },
    });
    if (!existing) return null;

    const needsReindex =
      (patch.title !== undefined || patch.content !== undefined) && this.ai.configured;
    let vectorLiteral: string | null = null;
    if (needsReindex) {
      const title = patch.title ?? existing.title;
      const content = patch.content ?? existing.content;
      try {
        const result = await this.ai.embed(
          `${title}\n${content}`.slice(0, 8000),
          this.embeddingModel,
        );
        vectorLiteral = toVectorLiteral(result.embedding);
      } catch {
        vectorLiteral = null;
      }
    }

    if (vectorLiteral) {
      await this.prisma.$executeRaw`
        UPDATE memory_entries
        SET title = COALESCE(${patch.title ?? null}, title),
            content = COALESCE(${patch.content ?? null}, content),
            category = COALESCE(${patch.category ?? null}, category),
            importance = COALESCE(${patch.importance ?? null}, importance),
            tags = COALESCE(${patch.tags ?? null}::text[], tags),
            embedding = ${vectorLiteral}::vector,
            "updatedAt" = NOW()
        WHERE id = ${entryId} AND "userId" = ${userId}
      `;
    } else {
      await this.prisma.memoryEntry.updateMany({
        where: { id: entryId, userId },
        data: {
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.content !== undefined ? { content: patch.content } : {}),
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.importance !== undefined ? { importance: patch.importance } : {}),
          ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
        },
      });
    }

    return this.prisma.memoryEntry.findFirst({ where: { id: entryId, userId } });
  }

  public async delete(userId: bigint, entryId: bigint): Promise<boolean> {
    assertUserId(userId);
    const result = await this.prisma.memoryEntry.deleteMany({
      where: { id: entryId, userId },
    });
    return result.count > 0;
  }

  public async preferences(userId: bigint): Promise<MemoryEntry[]> {
    assertUserId(userId);
    return this.prisma.memoryEntry.findMany({
      where: { userId, kind: 'preference' },
      orderBy: { updatedAt: 'desc' },
      take: 20,
    });
  }
}
