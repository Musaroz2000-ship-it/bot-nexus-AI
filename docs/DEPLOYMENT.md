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

## Вариант 3 — PaaS-панели с деплоем из GitHub (Kerit Cloud и подобные)

Панели, где вы подключаете GitHub-репозиторий и приложение собирается само.

### Что важно знать

- **Postgres с pgvector обязателен.** У большинства панелей своего Postgres нет — возьмите бесплатный внешний: [Neon](https://neon.tech) или [Supabase](https://supabase.com) (оба поддерживают `vector`; в Supabase включите расширение в разделе Database → Extensions).
- **Redis необязателен** — без него задачи выполняются inline (медленнее, но работает). Если панель даёт Redis (например, Upstash) — укажите `REDIS_URL`.
- **Песочница кода (DEV → запуск)** на таких панелях не работает (нет Docker внутри) — модуль корректно откажет. Остальные функции полностью работоспособны.
- Бот работает через **long polling** — открывать входящие порты для Telegram не нужно. Порт нужен только для healthcheck/API: панель обычно сама задаёт `PORT`.

### Настройки в панели

| Параметр | Значение |
|---|---|
| Репозиторий | `Musaroz2000-ship-it/bot-nexus-AI`, ветка `main` |
| Build command | `npm install && npm run build` |
| Start command | `npm start` |
| Node version | 22 |

### Переменные окружения в панели

```
NODE_ENV=production
TELEGRAM_BOT_TOKEN=...
OPENROUTER_API_KEY=...
DATABASE_URL=postgresql://...   # от Neon/Supabase, обязательно с ?sslmode=require при необходимости
API_HOST=0.0.0.0
AUTO_DB_PUSH=true
TELEGRAM_ALLOWED_USER_IDS=<ваш Telegram ID>
RATE_LIMIT_PER_MINUTE=30
```

`AUTO_DB_PUSH=true` — схема БД применится автоматически при первом старте (расширения + `prisma db push` + индексы), вручную запускать `setup-db.sh` не нужно. После первого успешного старта можно отключить.

### Запуск

1. Задайте переменные → нажмите Deploy.
2. Смотрите логи: дождитесь `telegram bot started` / `api server started`.
3. Проверьте `https://<ваш-домен>/health` → `{"status":"ok"}`.
4. Напишите боту `/start` в Telegram.
