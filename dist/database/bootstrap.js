import { childLogger } from '../utils/logger.js';
const log = childLogger('db-bootstrap');
/**
 * Prepares the database at application startup (for PaaS deploys where
 * `scripts/setup-db.sh` and the Prisma CLI are unavailable):
 *  1. enables pgvector / pg_trgm extensions (best-effort, needs privileges);
 *  2. applies the schema DDL directly (idempotent, matches prisma/schema.prisma);
 *  3. adds any missing columns on existing tables (ALTER ... IF NOT EXISTS);
 *  4. creates the HNSW / GIN indexes (best-effort).
 */
export async function bootstrapDatabase(prisma) {
    await tryExtensions(prisma);
    await applySchema(prisma);
    const vectorReady = await isVectorReady(prisma);
    if (vectorReady) {
        await tryIndexes(prisma);
        log.info('database bootstrap complete (pgvector available)');
    }
    else {
        log.warn('pgvector is NOT available: MEMORY semantic search will fail. Use a Postgres with pgvector (Neon, Supabase, pgvector/pgvector image).');
    }
    return vectorReady;
}
async function tryExtensions(prisma) {
    for (const ext of ['vector', 'pg_trgm']) {
        try {
            await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS ${ext}`);
        }
        catch (error) {
            log.warn({ err: error instanceof Error ? error.message.slice(0, 200) : error, ext }, 'extension setup skipped');
        }
    }
}
const TABLE_DDL = [
    `CREATE TABLE IF NOT EXISTS "users" (
    "id" BIGSERIAL PRIMARY KEY,
    "telegram_id" TEXT NOT NULL UNIQUE,
    "username" TEXT,
    "first_name" TEXT,
    "language_code" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL
  )`,
    `CREATE TABLE IF NOT EXISTS "user_settings" (
    "id" BIGSERIAL PRIMARY KEY,
    "user_id" BIGINT NOT NULL UNIQUE,
    "chat_model" TEXT,
    "agent_model" TEXT,
    "dev_model" TEXT,
    "embedding_model" TEXT,
    "openrouter_key_enc" TEXT,
    "openrouter_key_hint" TEXT,
    "subscription_until" TIMESTAMPTZ(3),
    "token_limit_month" INTEGER NOT NULL DEFAULT 0,
    "notifications" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(3) NOT NULL
  )`,
    `CREATE TABLE IF NOT EXISTS "memory_entries" (
    "id" BIGSERIAL PRIMARY KEY,
    "user_id" BIGINT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'general',
    "kind" TEXT NOT NULL DEFAULT 'note',
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "source" TEXT,
    "importance" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL
  )`,
    // NOTE: Prisma field maxAttempts has NO @map, so the DB column must be "maxAttempts" (camelCase).
    `CREATE TABLE IF NOT EXISTS "tasks" (
    "id" BIGSERIAL PRIMARY KEY,
    "user_id" BIGINT NOT NULL,
    "module" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "priority" INTEGER NOT NULL DEFAULT 5,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "result" JSONB,
    "error" TEXT,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3)
  )`,
    `CREATE TABLE IF NOT EXISTS "task_steps" (
    "id" BIGSERIAL PRIMARY KEY,
    "task_id" BIGINT NOT NULL,
    "index" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "output" JSONB,
    "error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL
  )`,
    `CREATE TABLE IF NOT EXISTS "agent_runs" (
    "id" BIGSERIAL PRIMARY KEY,
    "user_id" BIGINT NOT NULL,
    "task_id" BIGINT,
    "goal" TEXT NOT NULL,
    "plan" JSONB,
    "state" TEXT NOT NULL DEFAULT 'planning',
    "transcript" JSONB NOT NULL DEFAULT '[]',
    "iterations" INTEGER NOT NULL DEFAULT 0,
    "max_iter" INTEGER NOT NULL DEFAULT 12,
    "status" TEXT NOT NULL DEFAULT 'active',
    "report" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL
  )`,
    `CREATE TABLE IF NOT EXISTS "projects" (
    "id" BIGSERIAL PRIMARY KEY,
    "user_id" BIGINT NOT NULL,
    "name" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'typescript',
    "path" TEXT,
    "github_url" TEXT,
    "version" TEXT NOT NULL DEFAULT '0.1.0',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL
  )`,
    `CREATE TABLE IF NOT EXISTS "usage_records" (
    "id" BIGSERIAL PRIMARY KEY,
    "user_id" BIGINT NOT NULL,
    "module" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "prompt_tokens" INTEGER NOT NULL,
    "completion_tokens" INTEGER NOT NULL,
    "total_tokens" INTEGER NOT NULL,
    "cost_usd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
    `CREATE TABLE IF NOT EXISTS "audit_logs" (
    "id" BIGSERIAL PRIMARY KEY,
    "user_id" BIGINT,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "details" JSONB,
    "severity" TEXT NOT NULL DEFAULT 'info',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
];
/**
 * Idempotent column additions for tables that already existed from an older DDL.
 * CREATE TABLE IF NOT EXISTS does not add new columns to existing tables.
 * Column names and types must match prisma/schema.prisma (including @map).
 */
const COLUMN_DDL = [
    // tasks — critical: Prisma expects camelCase "maxAttempts" (no @map on the field)
    `ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "maxAttempts" INTEGER NOT NULL DEFAULT 3`,
    `ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "progress" INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "confirmed" BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "started_at" TIMESTAMPTZ(3)`,
    `ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "finished_at" TIMESTAMPTZ(3)`,
    `ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "result" JSONB`,
    `ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "error" TEXT`,
    `ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "payload" JSONB NOT NULL DEFAULT '{}'`,
    `ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "priority" INTEGER NOT NULL DEFAULT 5`,
    // memory_entries
    `ALTER TABLE "memory_entries" ADD COLUMN IF NOT EXISTS "category" TEXT NOT NULL DEFAULT 'general'`,
    `ALTER TABLE "memory_entries" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'note'`,
    `ALTER TABLE "memory_entries" ADD COLUMN IF NOT EXISTS "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]`,
    `ALTER TABLE "memory_entries" ADD COLUMN IF NOT EXISTS "source" TEXT`,
    `ALTER TABLE "memory_entries" ADD COLUMN IF NOT EXISTS "importance" INTEGER NOT NULL DEFAULT 1`,
    // agent_runs
    `ALTER TABLE "agent_runs" ADD COLUMN IF NOT EXISTS "max_iter" INTEGER NOT NULL DEFAULT 12`,
    `ALTER TABLE "agent_runs" ADD COLUMN IF NOT EXISTS "iterations" INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE "agent_runs" ADD COLUMN IF NOT EXISTS "transcript" JSONB NOT NULL DEFAULT '[]'`,
    `ALTER TABLE "agent_runs" ADD COLUMN IF NOT EXISTS "plan" JSONB`,
    `ALTER TABLE "agent_runs" ADD COLUMN IF NOT EXISTS "report" TEXT`,
    `ALTER TABLE "agent_runs" ADD COLUMN IF NOT EXISTS "task_id" BIGINT`,
    // user_settings
    `ALTER TABLE "user_settings" ADD COLUMN IF NOT EXISTS "openrouter_key_enc" TEXT`,
    `ALTER TABLE "user_settings" ADD COLUMN IF NOT EXISTS "openrouter_key_hint" TEXT`,
    `ALTER TABLE "user_settings" ADD COLUMN IF NOT EXISTS "subscription_until" TIMESTAMPTZ(3)`,
    `ALTER TABLE "user_settings" ADD COLUMN IF NOT EXISTS "token_limit_month" INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE "user_settings" ADD COLUMN IF NOT EXISTS "notifications" BOOLEAN NOT NULL DEFAULT true`,
    // projects
    `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "github_url" TEXT`,
    `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "path" TEXT`,
    `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "version" TEXT NOT NULL DEFAULT '0.1.0'`,
    `ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "language" TEXT NOT NULL DEFAULT 'typescript'`,
];
const FOREIGN_KEY_DDL = [
    `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_user_id_fkey') THEN
       ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_fkey"
         FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
     END IF;
   END $$`,
    `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'memory_entries_user_id_fkey') THEN
       ALTER TABLE "memory_entries" ADD CONSTRAINT "memory_entries_user_id_fkey"
         FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
     END IF;
   END $$`,
    `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_user_id_fkey') THEN
       ALTER TABLE "tasks" ADD CONSTRAINT "tasks_user_id_fkey"
         FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
     END IF;
   END $$`,
    `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_steps_task_id_fkey') THEN
       ALTER TABLE "task_steps" ADD CONSTRAINT "task_steps_task_id_fkey"
         FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
     END IF;
   END $$`,
    `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agent_runs_user_id_fkey') THEN
       ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_user_id_fkey"
         FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
     END IF;
   END $$`,
    `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_user_id_fkey') THEN
       ALTER TABLE "projects" ADD CONSTRAINT "projects_user_id_fkey"
         FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
     END IF;
   END $$`,
    `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'usage_records_user_id_fkey') THEN
       ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_user_id_fkey"
         FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
     END IF;
   END $$`,
    `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_user_id_fkey') THEN
       ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey"
         FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
     END IF;
   END $$`,
];
const INDEX_DDL = [
    `CREATE INDEX IF NOT EXISTS "user_settings_user_id_idx" ON "user_settings"("user_id")`,
    `CREATE INDEX IF NOT EXISTS "memory_entries_user_id_category_idx" ON "memory_entries"("user_id", "category")`,
    `CREATE INDEX IF NOT EXISTS "memory_entries_user_id_kind_idx" ON "memory_entries"("user_id", "kind")`,
    `CREATE INDEX IF NOT EXISTS "tasks_user_id_status_idx" ON "tasks"("user_id", "status")`,
    `CREATE INDEX IF NOT EXISTS "tasks_status_priority_idx" ON "tasks"("status", "priority")`,
    `CREATE INDEX IF NOT EXISTS "task_steps_task_id_index_idx" ON "task_steps"("task_id", "index")`,
    `CREATE INDEX IF NOT EXISTS "agent_runs_user_id_status_idx" ON "agent_runs"("user_id", "status")`,
    `CREATE INDEX IF NOT EXISTS "projects_user_id_name_idx" ON "projects"("user_id", "name")`,
    `CREATE INDEX IF NOT EXISTS "usage_records_user_id_created_at_idx" ON "usage_records"("user_id", "created_at")`,
    `CREATE INDEX IF NOT EXISTS "audit_logs_user_id_created_at_idx" ON "audit_logs"("user_id", "created_at")`,
    `CREATE INDEX IF NOT EXISTS "audit_logs_action_idx" ON "audit_logs"("action")`,
];
async function applySchema(prisma) {
    for (const statement of [...TABLE_DDL, ...COLUMN_DDL, ...FOREIGN_KEY_DDL, ...INDEX_DDL]) {
        try {
            await prisma.$executeRawUnsafe(statement);
        }
        catch (error) {
            log.warn({ err: error instanceof Error ? error.message.slice(0, 200) : error }, 'schema statement skipped');
        }
    }
    log.info('schema DDL applied');
}
async function isVectorReady(prisma) {
    try {
        const rows = await prisma.$queryRaw `
      SELECT EXISTS (
        SELECT 1 FROM pg_extension WHERE extname = 'vector'
      ) OR EXISTS (
        SELECT 1 FROM pg_available_extensions WHERE name = 'vector'
      ) AS available
    `;
        const available = rows[0]?.available === true;
        if (!available)
            return false;
        await prisma.$executeRawUnsafe(`SELECT '[1]'::vector`);
        return true;
    }
    catch {
        return false;
    }
}
async function tryIndexes(prisma) {
    const statements = [
        `ALTER TABLE "memory_entries" ADD COLUMN IF NOT EXISTS "embedding" vector(1536)`,
        `CREATE INDEX IF NOT EXISTS memory_embedding_idx ON memory_entries USING hnsw (embedding vector_cosine_ops)`,
        `CREATE INDEX IF NOT EXISTS memory_content_trgm_idx ON memory_entries USING gin (content gin_trgm_ops)`,
    ];
    for (const statement of statements) {
        try {
            await prisma.$executeRawUnsafe(statement);
        }
        catch (error) {
            log.warn({ err: error instanceof Error ? error.message.slice(0, 200) : error }, 'index creation skipped');
        }
    }
}
//# sourceMappingURL=bootstrap.js.map
