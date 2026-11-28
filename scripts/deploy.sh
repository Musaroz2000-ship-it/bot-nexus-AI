#!/usr/bin/env bash
# Deployment helper for a Linux server with Docker + Docker Compose.
# Usage: ./scripts/deploy.sh [--pull]
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ ! -f .env ]]; then
  echo "ERROR: .env not found. Copy .env.example to .env and fill in the secrets first."
  exit 1
fi

if [[ "${1:-}" == "--pull" ]]; then
  git pull --ff-only
fi

docker compose pull || true
docker compose build --pull
docker compose up -d

docker compose exec -T app bash scripts/setup-db.sh || \
  docker compose run --rm --entrypoint bash app scripts/setup-db.sh

echo "NEXUS AI deployed. Check: docker compose ps"
