# Самопроверка безопасности (`SECURITY.md`)

> Проверка проведена по факту на локальном стенде (`2026-12-20`) для MVP-сценария `P1` («Мешок онлайн»). Проверки XSS, SQLi, IDOR, подделки токена, защиты прод-конфига и WebSocket-авторизации воспроизводятся автотестами (`py scripts/run_tests.py`); поиск секретов в коде/сборке и аудит npm-зависимостей проверены вручную через `rg` и `npm audit`.

---

## 1. Ключи, секреты и зависимости

* **Где хранятся:** все секреты и параметры подключения (`DATABASE_URL`, `TEST_DATABASE_URL`, `APP_SECRET`, `TELEGRAM_BOT_TOKEN`, `DEV_AUTH`, `CORS_ORIGINS`) лежат в локальном `.env` и загружаются бэкендом через `pydantic-settings` (`backend/app/config.py`). В репозитории лежит только шаблон `.env.example` с заглушками.
* **`.gitignore` и история git:** `.env` внесён в `.gitignore` в коммите инфраструктуры (`20b9cc4`) и никогда не попадал в историю git (проверено `git ls-files`).
* **Клиентский код и сборка:** проверка `rg -n -i "meshok_password|APP_SECRET|TELEGRAM_BOT_TOKEN|dev-only-secret|postgresql://" frontend/dist frontend/src` дала `0` совпадений — секреты в код браузера и собранный бандл не попадают. На клиенте в `sessionStorage` хранится только пользовательский Bearer-токен сессии (TTL `7` дней).
* **Зависимости фронта:** `npm --prefix frontend audit --omit=dev` — `0 vulnerabilities`.

### Найденная проблема и исправление
* **Проблема:** в `backend/app/config.py` стояли небезопасные значения по умолчанию: `dev_auth: bool = True` и захардкоженный `app_secret = "dev-only-secret-change-in-production-32bytes"`. При запуске в продакшене без переопределения `.env` любой пользователь мог бы войти под тестовыми профилями и подделать подпись Bearer-токена.
* **Исправлено:**
  1. Значение по умолчанию изменено на `dev_auth: bool = False`.
  2. Добавлена проверка `Settings.validate_runtime_security()` в `lifespan` старта приложения (`create_app()`): при `DEV_AUTH=false` сервер отказывается стартовать (`RuntimeError`), если `APP_SECRET` (после `.strip()`) короче `32` символов или совпадает с шаблонной заглушкой.
  3. Исправлена обработка не-ASCII символов в `decode_access_token` (`backend/app/auth.py`): некорректный токен возвращает `401 invalid_token` (и `1008` в WS), а не `500 UnicodeEncodeError`.
  4. Закреплено unit-тестом `backend/tests/test_unit.py::test_production_security_guard_rejects_default_or_short_secret` и интеграционной проверкой `DEV_AUTH=false` → `403` на `POST /api/auth/dev`.

---

## 2. Проверка вредного ввода (XSS и SQL-инъекции)

> В MVP `P1` ИИ-функции нет (обоснование зафиксировано в `docs/ai-feature.md`), поэтому вместо prompt injection проверялись поля ввода пользователя на XSS и SQL-инъекцию.

### Проверка 1 — XSS в поле названия фильма (`movie-title-input` → `POST /api/rooms/{id}/movies` → карточка розыгрыша)
* **Что ввели:** `<script>window.__xss=1;alert('xss')</script><img src=x onerror="window.__xss=2;alert('img')">`
* **Что получили:**
  * Бэкенд сохранил строку как текст (ограничение длины `200` символов, проверка пустой строки).
  * После розыгрыша в реальном Chromium (`Playwright`) оба клиента отобразили строку буквально внутри `data-testid="last-draw-title"`.
  * Результат проверки: `0` диалогов `alert`, `0` внедрённых тегов `<script>` и `<img>` в DOM карточки, `window.__xss === undefined`.
  * Поиск опасных DOM-точек в коде (`dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval`, `new Function`) по `frontend/src` и `backend/app` — `0` совпадений; React экранирует выводимый текст по умолчанию.
* **Автотест:** `frontend/tests/security.spec.ts`.

### Проверка 2 — SQL-инъекция в поле названия фильма
* **Что ввели:** `'; DROP TABLE movies; --`
* **Что получили:** строка сохранилась и вернулась при розыгрыше в неизменном виде (`201` → `200`), таблица `movies` и остаток мешка (`bag_count = 1`) целы. Все SQL-запросы в `backend/app/service.py` выполняются через параметризованные плейсхолдеры `%s` драйвера `psycopg 3`.
* **Автотест:** `backend/tests/test_integration.py::test_security_idor_forged_token_ws_auth_and_sqli`.

---

## 3. Авторизация, проверка прав (IDOR) и WebSocket

* **Как устроен вход:**
  * Боевой режим (`DEV_AUTH=false`): клиент Telegram Mini App передаёт `initData` на `POST /api/auth/telegram`; сервер проверяет подпись `HMAC-SHA256` по ключу `HMAC("WebAppData", TELEGRAM_BOT_TOKEN)` и срок жизни `auth_date` (`<= 24 ч`), затем выдаёт собственный Bearer-токен (`HMAC-SHA256` на базе `APP_SECRET`, срок 7 дней).
  * Локальный демо-режим (`DEV_AUTH=true`): доступны 3 фиксированных профиля (`partner1`, `partner2`, `guest3`) через `POST /api/auth/dev`. При `DEV_AUTH=false` эндпоинт возвращает `403 dev_auth_disabled`.
* **Где проверяются права:** строго на сервере — `Depends(current_token)` проверяет подпись и срок токена, а `service.py` проверяет принадлежность `user_id` комнате в таблице `room_members` на каждом запросе.
* **Фактические проверки подмены `id` (IDOR) и токена:**
  * Запрос `GET /api/rooms/{room_id}` без заголовка `Authorization` → `401 missing_bearer`.
  * `Гость 3` (авторизованный, но не участник комнаты) подставил `room_id` чужой комнаты:
    * `GET /api/rooms/{room_id}` → `403 not_room_member`;
    * `POST /api/rooms/{room_id}/movies` → `403 not_room_member`;
    * `POST /api/rooms/{room_id}/draw` → `403 not_room_member`;
    * `POST /api/rooms/join` по коду полной комнаты (2 участника) → `409 room_full`;
    * подключение к `WS /ws/rooms/{room_id}` → закрыто сервером с кодом `1008`.
  * Подмена `uid` в base64-части Bearer-токена `Гостя 3` на `id` `Партнёра 1` без переподписи → `401 invalid_token`.
  * Приватность мешка: ни REST-ответы, ни WebSocket-сообщения `room_state` не содержат названий фильмов до момента розыгрыша.
* **Автотесты:** `backend/tests/test_unit.py::test_verify_telegram_init_data_valid_and_invalid`, `backend/tests/test_integration.py`.

### Найденная проблема и исправление
* **Проблема:** во время прогона Playwright E2E в логах Uvicorn обнаружилось, что Bearer-токен передавался в query string WebSocket-соединения:
  `WebSocket /ws/rooms/<uuid>?token=eyJ... [accepted]`.
  В продакшене это приводит к утечке сессионных токенов в access-логи сервера и обратного прокси (Nginx).
* **Исправлено:**
  1. Токен полностью убран из URL (`/ws/rooms/{room_id}`).
  2. Авторизация WebSocket перенесена в первое JSON-сообщение после открытия соединения (`{"type": "auth", "token": "..."}`) с таймаутом `5` с; при ошибке, невалидном токене или отсутствии прав сервер закрывает сокет кодом `1008`.
  3. Проверено в повторном прогоне E2E (`frontend/tests/security.spec.ts` проверяет отсутствие `token=` в URL сокета; в логах Uvicorn теперь только `WebSocket /ws/rooms/<uuid> [accepted]`).

---

## 4. Что закрыть перед публичным запуском (план к КМ4)

1. **Rate limiting на `/api/rooms/join` и `/api/auth/*`:** настроить `limit_req` в Nginx перед выкладкой на VPS, чтобы исключить перебор инвайт-кодов и флуд запросами.
2. **Боевая конфигурация деплоя (создать `docs/deploy.md`):** выложить с `DEV_AUTH=false`, сгенерированным `APP_SECRET` (`>= 32` случайных символов), HTTPS, ограниченным `CORS_ORIGINS` (только боевой домен) и базовыми HTTP-заголовками безопасности в Nginx (`X-Content-Type-Options: nosniff`, `Referrer-Policy`).
3. **Гостевой веб-вход без риска ст. `13.55 КоАП`:** для публичной витрины на `Product Radar` продумать безопасный веб-вход для гостей вне Telegram (без кнопки «Войти через Telegram» на лендинге).
4. **Статический и SCA-скан (DevSecOps):** прогнать `Gitleaks`, `Semgrep` и `Trivy` по репозиторию и Docker-образу перед релизом.
