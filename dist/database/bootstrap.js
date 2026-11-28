import { spawn } from 'node:child_process';
import { childLogger } from '../utils/logger.js';
const log = childLogger('db-bootstrap');
/**
 * Prepares the database at application startup (for PaaS deploys where
 * `scripts/setup-db.sh` cannot be run manually):
 *  1. enables pgvector / pg_trgm extensions (best-effort, needs privileges);
 *  2. applies the Prisma schema via `prisma db push` (idempotent);
 *  3. creates the HNSW / GIN indexes (best-effort).
 */
export async function bootstrapDatabase(prisma) {
    await tryExtensions(prisma);
    await runPrismaPush();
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
async function runPrismaPush() {
    await new Promise((resolve) => {
        const child = spawn('npx', ['prisma', 'db', 'push', '--skip-generate'], {
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: 120_000,
        });
        let output = '';
        child.stdout.on('data', (chunk) => (output += chunk));
        child.stderr.on('data', (chunk) => (output += chunk));
        child.on('error', (error) => {
            log.warn({ err: error.message }, 'prisma db push could not start');
            resolve();
        });
        child.on('close', (code) => {
            if (code === 0) {
                log.info('prisma db push applied');
            }
            else {
                log.error({ code, output: output.slice(-1000) }, 'prisma db push failed');
            }
            resolve();
        });
    });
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