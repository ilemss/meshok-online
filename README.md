# 🍿 Мешок онлайн (MVP `P1`)

Веб-сервис (Telegram Mini App) для пар, который снимает спор при выборе фильма на вечер: каждый партнёр втайне добавляет по `1` фильму за раунд в общий закрытый мешок, а сервис случайно вытягивает один вариант. Выпавший фильм убирается, остальные копятся на следующие вечера.

## Ключевой сценарий (`P1`)

1. Партнёр 1 создаёт мешок и отправляет код/ссылку-приглашение.
2. Партнёр 2 входит по приглашению (3-й пользователь получает экран отказа с кнопкой «Создать свой мешок»).
3. Оба партнёра тайно добавляют по `1` фильму в текущий раунд (названия скрыты в REST и WebSocket, пустая строка отклоняется с сохранением ввода, дубликаты разрешены).
4. После `1+1` любой партнёр жмёт «Вытянуть фильм!» — при одновременном нажатии срабатывает ровно один розыгрыш (`SELECT ... FOR UPDATE`), выпавший фильм появляется на обоих экранах в реальном времени по WebSocket, повторный розыгрыш блокируется до нового `1+1`.
5. При возврате в приложение открывается последний активный мешок с сохранённым остатком фильмов.

> **Почему в MVP нет ИИ-функции:** задача полностью детерминированная и не требует LLM — обоснование зафиксировано в [`docs/ai-feature.md`](docs/ai-feature.md).

## Стек

* **Бэкенд:** Python 3.12+ (тестировалось на 3.14), FastAPI, `psycopg 3`, PostgreSQL 16, WebSocket.
* **Фронтенд:** React 19, TypeScript, Vite, Tailwind CSS.
* **Тесты:** `pytest` (unit + integration против реального PostgreSQL), Playwright (E2E в 2–3 параллельных контекстах браузера).

## Структура репозитория

* `backend/app/` — REST API, авторизация (`Telegram initData` HMAC + `DEV`-профили), транзакционная логика раундов и WebSocket-хаб.
* `backend/tests/` — unit-тесты, интеграционные тесты (приватность, гонка `draw`, IDOR, подделка токена, SQLi).
* `frontend/src/` — интерфейс `P1`, синхронизация по WebSocket, неблокирующая загрузка Telegram SDK.
* `frontend/tests/` — Playwright E2E (`p1.spec.ts` и `security.spec.ts`).
* `scripts/run_tests.py` — единый кроссплатформенный скрипт запуска всех проверок одной командой (`scripts/start_e2e_backend.py` автоматически создаёт `meshok_test_db` для E2E на отдельных портах `8001`/`5174`).
* `docs/` — спецификация (`spec.md`), архитектура (`architecture.md`), `adr/adr-001.md`, план тестов (`test-plan.md`), `ai-feature.md`, `plan.md`, `tasks.md`.
* [`SECURITY.md`](SECURITY.md) — результаты самопроверки безопасности (ключи, XSS/SQLi, авторизация/IDOR, найденные и исправленные проблемы).

---

## Быстрый старт (локальный запуск)

### Предварительные требования
* Docker Desktop (для PostgreSQL 16 на порту `5433`)
* Python 3.12+ (`py` / `python3`)
* Node.js 20+ и `npm`

### 1. Подготовка окружения и зависимостей

```bash
cp .env.example .env
py -m pip install -r backend/requirements.txt      # Linux/macOS: python3 -m pip install -r backend/requirements.txt
npm --prefix frontend install
npx --prefix frontend playwright install chromium
```

### 2. Запуск базы данных, бэкенда и фронтенда

Поднять PostgreSQL:

```bash
docker compose up -d --wait
```

Запустить бэкенд (в первом терминале):

```bash
# Windows
py -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload

# Linux / macOS
python3 -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload
```

Запустить фронтенд (во втором терминале):

```bash
npm --prefix frontend run dev
```

Открыть в двух окнах браузера `http://127.0.0.1:5173` (в локальном режиме `DEV_AUTH=true` доступны профили «Партнёр 1», «Партнёр 2» и «Гость 3»).

---

## Запуск всех автотестов одной командой

Запускает контейнер PostgreSQL, unit/integration/security-тесты бэкенда (`pytest`), проверку типов и сборку фронта (`tsc + vite build`) и оба Playwright E2E-сценария (`P1` + `Security XSS/WS`, изолированные на портах `8001`/`5174`, чтобы не конфликтовать с запущенными dev-серверами):

```bash
# Windows
py scripts/run_tests.py

# Linux / macOS
python3 scripts/run_tests.py
```

### Что проверяется
| Уровень | Команда | Покрытие |
| --- | --- | --- |
| Unit (`5` тестов) | `py -m pytest backend/tests/test_unit.py -v` | Валидация названий/кодов, машина состояний раунда, подпись `Telegram initData`, защита прод-конфига (`DEV_AUTH=false` + `APP_SECRET`) |
| Integration (`4` теста) | `py -m pytest backend/tests/test_integration.py -v` | 2-раундовый цикл и приватность REST/WS, отказ 3-му, гонка одновременного `draw`, IDOR (`403`), подделка Bearer-токена (`401`), SQLi и отключение `DEV_AUTH` |
| Static & Build | `npm --prefix frontend run check` | `tsc --noEmit` + `vite build` |
| E2E (`2` теста) | `npm --prefix frontend run test:e2e` | Сквозной `P1` в 3 окнах браузера + проверка XSS (`<script>`/`<img>`) и отсутствия токена в URL WebSocket |
