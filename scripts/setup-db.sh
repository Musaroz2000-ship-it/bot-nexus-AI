#!/usr/bin/env bash
# Prepares the NEXUS AI database: pgvector/pg_trgm extensions + vector index.
# Usage: DATABASE_URL=postgresql://... ./scripts/setup-db.sh
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
PGPASSWORD="${PGPASSWORD:-}"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
SQL

npx prisma db push --skip-generate

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
CREATE INDEX IF NOT EXISTS memory_embedding_idx
  ON memory_entries USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS memory_content_trgm_idx
  ON memory_entries USING gin (content gin_trgm_ops);
SQL

echo "NEXUS AI database is ready."
