# Архитектура NEXUS AI

## Обзор

```
Telegram (grammY) ─┐
REST API (Fastify) ─┼──> NEXUS CORE ──> TaskManager ──> BullMQ (Redis) ──> TaskWorker
                    │        │
                    │        ├── ModuleRegistry
                    │        │     ├── CYBER  (анализ целей, сканер кода)
                    │        │     ├── AGENT  (планировщик + инструменты)
                    │        │     ├── DEV    (генерация, проекты, песочница)
                    │        │     └── MEMORY (pgvector-память)
                    │        ├── OpenRouterClient (LLM, embeddings, учёт расхода)
                    │        └── Security (rate limit, prompt-injection, аудит)
                    └── PostgreSQL (Prisma)
```

## NEXUS CORE

- `core/nexus-core.ts` — контейнер зависимостей: env, prisma, redis, ai, audit, rate limiter, реестр модулей, менеджер задач. Проверка доступа пользователя (`TELEGRAM_ALLOWED_USER_IDS`).
- `core/module-registry.ts` — реестр модулей с единым интерфейсом `NexusModule { name, description, dangerousOperations, handleTask(ctx) }`.
- `core/task-manager.ts` — жизненный цикл задач: `queued → running → done | failed | cancelled | awaiting_confirmation`. Опасные модули/операции создают задачу в статусе `awaiting_confirmation`; подтверждение inline-кнопкой переводит её в очередь. Прогресс пишется в БД; прерванные задачи возобновляются при старте (`resumeInterrupted`). Ретраи: до `maxAttempts` с экспоненциальным backoff (BullMQ).

## Задачи

Задача = строка в `tasks` + job в BullMQ-очереди `nexus-tasks`. Если Redis недоступен — inline-выполнение с тем же контрактом. Воркер (`workers/task-worker.ts`) дергает `TaskManager.execute`, который маршрутизирует задачу в модуль.

## CYBER

- `dns-analyzer` — A/AAAA/MX/TXT/NS, проверка SPF/DMARC, риск email-spoofing.
- `tls-analyzer` — реальное TLS-рукопожатие (node:tls), протокол, шифр, издатель, сроки, self-signed.
- `http-analyzer` — security-заголовки (HSTS, CSP, X-Frame-Options, ...), cookies, оценка score.
- `code-scanner` — 11 правил (секреты, AWS-ключи, приватные ключи, SQL-конкатенация, eval, innerHTML, weak crypto, отключенный TLS, wildcard CORS и др.) с рекомендациями.
- `target-policy` — тип цели, allowlist (`CYBER_ALLOWED_TARGETS`), обязательное подтверждение для активных проверок, обнаружение приватных адресов.

## AGENT

1. Фильтр prompt injection на цели.
2. `planner.ts` — LLM строит план (1–6 шагов) строго из реестра инструментов; последний шаг — `report`.
3. `tools.ts` — инструменты: `web_search`, `fetch_page`, `memory_save`, `memory_search`, `dev_loc`, `cyber_dns`, `github_repo`, `report`. Опасные инструменты помечены и требуют подтверждения.
4. `agent-service.ts` — исполнение с 2 попытками на шаг, транскрипт и прогресс пишутся в `agent_runs` после каждого шага → краш процесса не теряет работу; `resumeRun` продолжает. Финальный отчёт — LLM-резюме транскрипта.

## DEV

- `dev-service` — генерация/ревью/документация через LLM (strict JSON, парсинг с fallback).
- `project-manager` — каркас проектов для 7 языков; жёсткая валидация имени; каталоги `data/projects/user-<id>/` (изоляция).
- `loc-counter` — LOC/комментарии/пустые по языкам.
- `sandbox.ts` — исполнение кода только через Docker: `--network none`, `--read-only`, tmpfs /tmp, лимиты memory/cpu/pids, `no-new-privileges`, `cap-drop ALL`, non-root, таймаут. Docker недоступен → ошибка, исполнение на хосте запрещено.
- `git-tools` — status/add/commit/init/log через `execFile` с таймаутом (без shell).
- `zip-tools` — архив проекта (archiver, без node_modules/.git).

## MEMORY

- Записи `memory_entries` с колонкой `vector(1536)`; embedding через OpenRouter, нормализация размерности (truncate/pad) под фиксированный HNSW-индекс.
- Семантический поиск — `embedding <=> query` (cosine distance), fallback на text-поиск (ILIKE/теги), если AI недоступен.
- Все запросы фильтруются по `userId`; CRUD: save/list/search/update/delete.

## AI / OpenRouter

- `openrouter-client.ts` — chat + embeddings, ретраи (429/5xx, экспоненциально), таймаут 120s, JSON-режим, учёт токенов/стоимости через `UsageSink`.
- `model-registry.ts` — каталог моделей с ценами; модели по модулям (chat/agent/dev/embedding), персональные переопределения в `user_settings`, смена через Telegram.
- `usage-tracker.ts` — запись каждого запроса в `usage_records`, месячная сводка, мягкие лимиты токенов (`TOKEN_LIMIT_PER_USER` / на пользователя).

## API (Fastify)

`GET /health`, `GET /status`, `POST /tasks`, `GET /tasks/:id`, `GET /memory/search?q=`. Опциональный bearer-токен (`API_TOKEN`), rate limiting, CORS выключен (origin: false). Слушает только `127.0.0.1` по умолчанию.

## База данных

Модели: `User`, `UserSettings`, `MemoryEntry` (pgvector), `Task`, `TaskStep`, `AgentRun`, `Project`, `UsageRecord`, `AuditLog`. Схема применяется через `prisma db push` (см. `scripts/setup-db.sh`, который также включает расширения и создаёт HNSW/GIN-индексы).
