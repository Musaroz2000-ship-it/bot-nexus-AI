# Модель безопасности NEXUS AI

## Секреты
- Только переменные окружения / `.env` (в `.gitignore`). В репозитории — `.env.example` с плейсхолдерами.
- Логгер pino редактирует `apiKey`, `token`, `password`, `authorization`.
- CI: gitleaks сканирует каждый push/PR на утечки секретов; `npm audit --audit-level=critical` блокирует сборку.

## Доступ
- `TELEGRAM_ALLOWED_USER_IDS` — whitelist (пусто = открыто всем, для приватного бота заполните).
- `TELEGRAM_ADMIN_USER_IDS` — административные операции.
- REST API: опциональный bearer `API_TOKEN`; по умолчанию слушает только `127.0.0.1`.

## Ввод данных
- Zod-схемы для всего окружения; валидация имён проектов (без path traversal — `userProjectDir` запрещает выход за каталог пользователя).
- URL-инструменты принимают только http/https.
- Цели сканирования: строгая валидация домена/IP, allowlist + подтверждение, детект приватных диапазонов.

## Prompt injection
- `src/security/prompt-injection.ts`: эвристические правила (игнорирование инструкций, выуживание system prompt, обход фильтров, эксфильтрация) с оценкой риска; риск ≥ 5 → отказ.
- Весь недоверенный контент (страницы, файлы, код) оборачивается в `<untrusted_data>` и фильтруется перед отправкой в LLM.

## Подтверждение опасных операций
Статус задачи `awaiting_confirmation` + inline-кнопки для: активных сетевых сканов, запуска агента, git-коммитов, запуска кода, создания проектов. Отмена также журналируется.

## Изоляция исполнения
Пользовательский код выполняется **только** в Docker: `--network none`, `--read-only`, `--cap-drop ALL`, `no-new-privileges`, лимиты memory/CPU/pids, non-root, tmpfs 32MB, жёсткий таймаут. При отсутствии Docker — отказ (исполнение на хосте не допускается).

## Изоляция данных
- Все запросы памяти/проектов/задач фильтруются по `userId` (`assertUserId`).
- Файлы проектов: `data/projects/user-<id>/`.
- `ON DELETE CASCADE` по пользователю — удаление аккаунта стирает его данные.

## Журналирование
`audit_logs` — append-only: действие, цель, severity (info/warning/critical). Записываются: сканы, подтверждения/отмены, срабатывания rate limit, создание проектов.

## Rate limiting
- Бот: скользящее окно `RATE_LIMIT_PER_MINUTE` на пользователя (событие пишется в аудит).
- API: `@fastify/rate-limit`.
- OpenRouter: ретраи с backoff на 429/5xx.

## Резервное копирование
`pg_dump` + tar проектов, см. `docs/DEPLOYMENT.md`. Восстановление: `gunzip -c backup.sql.gz | docker compose exec -T postgres psql -U nexus nexus`.

## Известные остаточные риски
- Advisories в dev-цепочке (prisma CLI → effect/deepmerge-ts; archiver → readdir-glob/minimatch) — в runtime-образ они не попадают (`npm ci --omit=dev`); ожидается Prisma 7.
- Docker-сокет, проброшенный в контейнер приложения, требует доверия к хосту; при повышенных требованиях вынесите песочницу в отдельный сервис.
- Голосовые сообщения не расшифровываются (нет STT-провайдера) — см. ROADMAP.
