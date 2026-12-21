# 🚀 Деплой «Мешок онлайн» (`Render` + `Supabase`)

## 1. Выбранная схема и обоснование
* **Backend (`FastAPI` + `WebSocket`) и Frontend (`React 19 / Vite`):** **Render** (открывается из РФ без VPN, быстрый бесплатный деплой из GitHub).
* **База данных (`PostgreSQL`):** **Supabase** (бесплатная PostgreSQL, не удаляется через 30/90 дней, удобный просмотр таблицы `events` и бэкапы). Регион Render и Supabase выбирается **один и тот же** (например, `Frankfurt`), чтобы не добавлять лишнюю задержку.
* **Защита от сна (cold start):** бесплатный **UptimeRobot** пингует `/health` каждые 5–10 минут (лёгкий эндпоинт без тяжёлых запросов, при необходимости с `SELECT 1`, чтобы не засыпал и проект Supabase).

## 2. Позиция по 152-ФЗ и локализации ПДн
* В нашей БД **не хранятся** ФИО, email, телефон и другие прямые персональные данные — только анонимные идентификаторы сессий, коды мешков и названия фильмов.
* Для публичного MVP/защиты используется связка `Render` + `Supabase` (серверы вне РФ).
* **План при росте / сборе ПДн:** переезд бэкенда и БД на хостинг в РФ (`Timeweb Cloud` / `Yandex Cloud` / VPS).

## 3. Переменные окружения (без значений)

### Backend (Render Web Service)
* `DATABASE_URL` — строка подключения PostgreSQL из Supabase
* `APP_SECRET` — случайный секрет длиной не менее 32 символов
* `TELEGRAM_BOT_TOKEN` — токен бота (если включена авторизация через Telegram)
* `TELEGRAM_BOT_USERNAME` — username бота (например, `meshok_online_bot`)
* `DEV_AUTH` — строго `false` в продакшене
* `CORS_ORIGINS` — публичный URL фронтенда (без trailing slash)

### Frontend (Render Static Site)
* `VITE_API_URL` — публичный URL бэкенда (`https://...`)
* `VITE_YM_ID` — идентификатор счётчика Яндекс Метрики (если подключается)

## 4. Команды сборки и запуска
* **Backend build:** `pip install -r backend/requirements.txt`
* **Backend start:** `uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port $PORT`
* **Frontend build:** `npm --prefix frontend install && npm --prefix frontend run build`
* **Frontend publish directory:** `frontend/dist`

## 5. Проверка после деплоя и бэкапы
1. Открыть публичный URL в **инкогнито на телефоне** без VPN.
2. Пройти полный сценарий `P1`: создать мешок → войти по коду во втором окне → добавить `1+1` → нажать «Вытянуть фильм!» → убедиться, что результат пришёл по WebSocket (`wss://`).
3. Проверить, что `DEV_AUTH=false` (тестовые профили недоступны).
4. **Бэкап БД:** в Supabase включён экспорт / `pg_dump` по `DATABASE_URL` в локальный архив вне git.
