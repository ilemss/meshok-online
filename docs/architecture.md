# Архитектура MVP «Мешок онлайн»

## 1. Выбранный стек и 5 вопросов
* **Бэкенд:** `Python 3.14` + `FastAPI` + `psycopg 3` + `WebSocket`.
* **База данных:** `PostgreSQL 16` (`docker-compose.yml`, порт `5433` локально).
* **Фронтенд:** `React 19` + `Vite` + `TypeScript` + `Tailwind CSS`.

**Обоснование выбора (5 вопросов):**
1. *Укладывается в срок?* Да: минимальная обвязка без ORM и сторонних брокеров, вся схема из 5 таблиц и REST+WS в одном процессе FastAPI.
2. *Опыт команды?* Да: владелец уже работает с `FastAPI + PostgreSQL + React/Vite`.
3. *Локальный запуск и тесты?* Да: `docker compose up -d db` + `uvicorn` + `vite`, единый `pytest` против реального PostgreSQL и `Playwright` против локального сервера.
4. *Отложенные риски?* При переходе на несколько воркеров `uvicorn` в будущем потребуется общий pub/sub (например, `Redis` или `PostgreSQL LISTEN/NOTIFY`) вместо локального `ConnectionManager` в памяти; для `P1` одного воркера достаточно (см. `docs/adr/adr-001.md`).
5. *Не переусложнено?* Да: нет брокеров, микросервисов, лишних библиотек UI и аналитики.

---

## 2. Схема компонентов

```mermaid
flowchart LR
    U1["Telegram WebView / React Tab 1"] -->|REST + Bearer Token| API["FastAPI App"]
    U2["Telegram WebView / React Tab 2"] -->|REST + Bearer Token| API
    U1 <-->|"WS /ws/rooms/{id}"| WSHub["In-Memory WS Hub"]
    U2 <-->|"WS /ws/rooms/{id}"| WSHub
    API -->|"publish state"| WSHub
    API -->|"SQL + SELECT FOR UPDATE"| PG["PostgreSQL 16"]
```

---

## 3. Модель данных PostgreSQL (`backend/app/db.py`)
1. **`users`**: `id` (PK), `telegram_user_id` (BIGINT UNIQUE), `display_name`, `username`, `created_at`.
2. **`rooms`**: `id` (PK, UUID), `invite_code` (VARCHAR(16) UNIQUE), `created_by_user_id` (FK), `created_at`.
3. **`room_members`**: `(room_id, user_id)` (PK), `role` (`creator | partner`), `joined_at`, `last_seen_at`. Лимит `<= 2` участника на комнату проверяется транзакционно под `SELECT ... FOR UPDATE` на строке `rooms`.
4. **`rounds`**: `id` (PK), `room_id` (FK), `round_number` (INT), `status` (`collecting | drawn`), `drawn_movie_id` (FK nullable), `drawn_by_user_id` (FK nullable), `drawn_at` (TIMESTAMPTZ nullable). Уникальность `(room_id, round_number)`.
5. **`movies`**: `id` (PK), `room_id` (FK), `round_id` (FK), `added_by_user_id` (FK), `title` (VARCHAR(200)), `in_bag` (BOOLEAN DEFAULT TRUE), `created_at`.
   * **Жёсткий инвариант:** `UNIQUE (round_id, added_by_user_id)` на уровне БД гарантирует, что один участник не сможет добавить 2 фильма за один раунд даже при гонке запросов.

---

## 4. Контракты API и WebSocket
* `POST /api/auth/dev` — локальный вход (`DEV_AUTH=true`) по `dev_key` (`partner1 | partner2 | guest3`); возвращает подписанный Bearer-токен (изолирован в `sessionStorage` на каждой вкладке) и профиль пользователя.
* `POST /api/auth/telegram` — проверка подписи `initData` (HMAC-SHA256 с ключом бота) и выдача Bearer-токена.
* `GET /api/auth/config` — отдаёт `{ dev_auth: bool, bot_username: str }` для выбора экрана входа или заглушки «Откройте в Telegram».
* `GET /api/rooms` — список комнат пользователя (сортировка по последнему визиту) для мгновенного возврата в последний мешок и переключателя в шапке.
* `POST /api/rooms` — создание комнаты-мешка + 1-й раунд (`collecting`), возвращает состояние комнаты.
* `POST /api/rooms/join` — вход по `invite_code`; возвращает `409` (`room_full`), если в комнате уже 2 других пользователя.
* `GET /api/rooms/{room_id}` — снимок состояния комнаты (используется и при возврате WebView из фона).
* `POST /api/rooms/{room_id}/movies` — добавление фильма в текущий раунд (`collecting`), затем рассылка нового снимка по WebSocket.
* `POST /api/rooms/{room_id}/draw` — атомарный розыгрыш под `SELECT ... FOR UPDATE` на строке `rooms`: выбирает случайный `movies WHERE room_id = $1 AND in_bag = TRUE`, переводит его в `in_bag = FALSE`, закрывает раунд (`drawn`), тут же создаёт следующий раунд (`collecting`) и рассылает снимок по WebSocket.
* `WS /ws/rooms/{room_id}` — канал обновлений комнаты с авторизацией первым JSON-сообщением `{"type": "auth", "token": "..."}` (токен не передаётся в query string и не попадает в access-логи); при успешной авторизации сразу шлёт актуальный снимок состояния, никогда не передаёт названия невыпавших фильмов.

### Инвариант приватности ответа (`RoomState`)
Сервер отдаёт клиенту только: `id`, `invite_code`, `bag_count` (целое число), `members` (имя и `has_added_current_round`), `current_round` (`round_number`, `status`, `can_draw`, `my_added_in_round`), `last_draw` (`round_number`, `title`, `drawn_at`) или `null`. Названия фильмов в мешке (`in_bag = TRUE`) в API не возвращаются никогда.
