# NEXUS AI

Модульная AI-платформа для Telegram на Node.js 22 + TypeScript. Ядро **NEXUS CORE** объединяет четыре модуля:

| Модуль | Назначение |
|---|---|
| 🛡 **CYBER** | DNS/IP-анализ, TLS/SSL-проверка, HTTP-заголовки, статический сканер кода (секреты, SQL-инъекции, eval, weak crypto), рекомендации по устранению |
| 🤖 **AGENT** | Автономный агент: LLM-планирование, реестр инструментов (веб-поиск, браузер, GitHub, память, DNS), повторные попытки, сохранение прогресса, возобновление, отчёты |
| 👨‍💻 **DEV** | Генерация кода, создание проектов (JS/TS/Python/GDScript/SQL/HTML/CSS), подсчёт LOC, ревью/рефакторинг, генерация документации, git-коммиты, ZIP-архивы, запуск кода в изолированной Docker-песочнице |
| 🧠 **MEMORY** | Долговременная память: PostgreSQL + pgvector, семантический поиск (HNSW), CRUD, категоризация, теги, изоляция по пользователям |

Инфраструктура: **grammY** (Telegram), **Fastify** (API), **PostgreSQL + Prisma**, **Redis + BullMQ** (очереди), **OpenRouter** (LLM, модели переключаются на лету), **Docker**.

## Быстрый старт

```bash
git clone https://github.com/Musaroz2000-ship-it/bot-nexus-AI.git
cd bot-nexus-AI
cp .env.example .env          # заполните TELEGRAM_BOT_TOKEN и OPENROUTER_API_KEY
npm install
npm run db:generate           # prisma generate
./scripts/setup-db.sh         # расширения pgvector + схема (нужен запущенный PostgreSQL)
npm run dev
```

Минимум для запуска: PostgreSQL с расширением `vector` (образ `pgvector/pgvector:pg16`), Redis (опционален — без него задачи выполняются inline), токен бота, ключ OpenRouter.

## Команды бота

`/start` — главное меню · `/help` — справка · `/models` — модели и расход · `/memory` — память · `/projects` — проекты · `/settings` — настройки · `/status` — статус

Меню: AI Chat · AI Agent · Cyber Lab · Developer · Memory · Projects · Web Search · Settings. Inline-кнопки, подтверждение опасных операций, отправка файлов, статический анализ присланных документов.

## Разработка

```bash
npm run lint          # ESLint
npm run format:check  # Prettier
npm run typecheck     # tsc --noEmit
npm test              # Vitest (53 теста, без внешних сервисов)
npm run build         # tsc -> dist/
```

## Docker-развёртывание

```bash
cp .env.example .env   # заполните секреты
docker compose up -d --build
docker compose exec app bash scripts/setup-db.sh
curl http://127.0.0.1:3000/health
```

`docker-compose.yml` поднимает `pgvector/pgvector:pg16`, Redis 7 и приложение; задачи — через BullMQ; песочница пользовательского кода использует Docker-сокет хоста (см. раздел «Безопасность»).

## Структура

```
src/
├── bot/           # grammY: команды, меню, callback-роутер, сессии
├── core/          # NEXUS CORE: реестр модулей, менеджер задач
├── modules/
│   ├── cyber/     # DNS, TLS, HTTP-заголовки, сканер кода, политика целей
│   ├── agent/     # планировщик, инструменты, цикл агента
│   ├── dev/       # генерация, проекты, LOC, git, zip, песочница
│   └── memory/    # pgvector-память, семантический поиск
├── ai/            # OpenRouter-клиент, реестр моделей, учёт расходов
├── integrations/  # GitHub REST, браузер (fetch), веб-поиск
├── security/      # rate limiting, prompt-injection фильтр, аудит-журнал
├── database/      # Prisma, Redis
├── workers/       # BullMQ-воркер задач
├── api/           # Fastify REST API
├── services/      # чат-сервис
├── config/        # zod-валидация окружения
└── utils/         # логгер (pino, redact секретов), ошибки
prisma/schema.prisma
tests/             # Vitest
scripts/           # setup-db.sh, deploy.sh
```

## Безопасность

- Секреты — только в переменных окружения; pino редактирует токены/ключи в логах.
- Whitelist Telegram ID (`TELEGRAM_ALLOWED_USER_IDS`), отдельные админы.
- Rate limiting на бота и API.
- Фильтр prompt injection: эвристики + оборачивание недоверенного контента.
- Опасные операции (активные сканы, git-коммиты, запуск кода, запуск агента) требуют подтверждения inline-кнопкой.
- Пользовательский код — только в Docker-контейнере: `--network none`, `--read-only`, лимиты памяти/CPU/PID, non-root, таймаут. Без Docker исполнение **отказывается**, а не выполняется на хосте.
- Изоляция данных пользователей на уровне всех запросов (`userId` в каждом where).
- Аудит-журнал (`audit_logs`), сканирование секретов в CI (gitleaks), `npm audit` в CI.
- Проверка целей сканирования: allowlist + обязательное подтверждение; приватные адреса помечаются.

Дополнительно: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/BILLING.md](docs/BILLING.md) (BYOK, подписки, бесплатный tier), [docs/SECURITY.md](docs/SECURITY.md), [docs/ROADMAP.md](docs/ROADMAP.md).

## Лицензия

MIT
