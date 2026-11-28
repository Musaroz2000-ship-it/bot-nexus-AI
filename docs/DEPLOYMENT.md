# Развёртывание NEXUS AI на сервере

## Требования

- Ubuntu 22.04+/Debian 12 (или любой Linux с Docker)
- Docker Engine 24+ и Docker Compose v2
- 1+ GB RAM, 10 GB диска
- Открытый исходящий HTTPS (Telegram, OpenRouter, GitHub)

## Необходимые ключи

| Переменная | Где получить | Обязательна |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | [@BotFather](https://t.me/BotFather) | да |
| `OPENROUTER_API_KEY` | [openrouter.ai/keys](https://openrouter.ai/keys) | да (для AI) |
| `GITHUB_TOKEN` | GitHub → Settings → Developer settings → PAT (repo scope) | для GitHub-интеграции |
| `POSTGRES_PASSWORD` | придумайте | да (compose) |
| `API_TOKEN` | придумайте | опционально (REST API) |

## Вариант 1 — Docker Compose (рекомендуется)

```bash
git clone https://github.com/Musaroz2000-ship-it/bot-nexus-AI.git
cd bot-nexus-AI
cp .env.example .env
nano .env                          # заполните секреты
docker compose up -d --build       # postgres + redis + app
docker compose exec app bash scripts/setup-db.sh
docker compose logs -f app
```

Проверка: `curl http://127.0.0.1:3000/health` → `{"status":"ok",...}`.

Обновление:

```bash
./scripts/deploy.sh --pull
```

## Вариант 2 — без Docker (bare metal)

```bash
# Node.js 22, PostgreSQL 16 + pgvector, Redis 7
sudo apt install -y postgresql redis-server
sudo -u postgres psql -c "CREATE USER nexus WITH PASSWORD '...';"
sudo -u postgres psql -c "CREATE DATABASE nexus OWNER nexus;"
sudo -u postgres psql -d nexus -c "CREATE EXTENSION IF NOT EXISTS vector;"

npm ci && npx prisma generate
DATABASE_URL=postgresql://nexus:...@localhost:5432/nexus ./scripts/setup-db.sh
npm run build
node dist/index.js
```

Для production используйте systemd-юнит или pm2: `EnvironmentFile=/opt/nexus/.env`, `ExecStart=/usr/bin/node /opt/nexus/dist/index.js`, `Restart=always`.

## Песочница кода (DEV)

Чтобы работала команда запуска кода, контейнеру приложения нужен доступ к Docker-сокету хоста (уже настроено в compose: `/var/run/docker.sock`). Рекомендуется дополнительно ограничить Docker на хосте (userns-remap, seccomp) — пользовательский код выполняется в сети `none`, read-only FS, с лимитами CPU/RAM/PID.

## Резервное копирование

```bash
# Postgres (включая векторы) + каталог проектов
docker compose exec postgres pg_dump -U nexus nexus | gzip > backup-$(date +%F).sql.gz
tar czf projects-$(date +%F).tgz data/projects/
```

Cron-пример: `0 3 * * * cd /opt/nexus && ./scripts/backup.sh` (создайте скрипт из команд выше + ротация).

## Мониторинг

- `GET /health` — healthcheck (используется Docker).
- `GET /status` — модули, счётчики задач.
- Логи: `docker compose logs -f app` (pino JSON, секреты редактируются).
