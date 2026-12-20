# Ревью и проверки (`work/review.md`)

## Итог проверок (`2026-12-14`, после финальных правок)
* **Бэкенд (`py -m pytest backend/tests -v`):** `7 passed` (`2.26s`) — 4 unit-теста (`normalize_movie_title`, `normalize_invite_code`, `can_draw_round`, `verify_telegram_init_data`) и 3 интеграционных теста против реального PostgreSQL 16 (2-раундовый жизненный цикл + приватность в REST/WS, отказ 3-му участнику + запрет WS, гонка одновременного `draw` -> строго `[200, 409]`).
* **Фронтенд (`npm --prefix frontend run check`):** `tsc --noEmit && vite build` прошёл без ошибок (`3.31s`).
* **E2E (`npm --prefix frontend run test:e2e`):** `1 passed` (`2.6s` тест, `9.8s` общий прогон) — 3 изолированных контекста браузера (`Партнёр 1`, `Партнёр 2`, `Гость 3`), проверка онбординга, входа по `?startapp=`, блокировки 3-го, сохранения текста в поле ввода при ошибке пробелов, скрытости названия от партнёра, синхронизации `1+1` и розыгрыша по WebSocket, блокировки нового раунда и сохранения остатка после перезагрузки.

## Проверка поломкой (ручная мутация)
* В `backend/app/domain.py` (`can_draw_round`) временно изменили `< MAX_ROOM_MEMBERS` на `< 1` (допущен ранний розыгрыш при 1 фильме).
* Запуск `py -m pytest backend/tests -v` упал в `2` проверках: `test_can_draw_round_state_machine` и `test_full_two_round_lifecycle_privacy_and_duplicates` (`assert True is False` на `can_draw`). После проверки изменение откатили и перезапустили всю матрицу тестов.

## Что поймано при сборке и ревью
1. Внешний `<script src="https://telegram.org/js/telegram-web-app.js">` в `index.html` вешал событие `load` браузера на 30 секунд; заменён на неблокируемую динамическую подгрузку только при наличии `tgWebAppData` в `location.hash`.
2. Убрано избыточное ограничение `max_length=300` в `AddMovieIn` (`schemas.py`), чтобы длинные названия стабильно обрабатывались русской ошибкой `normalize_movie_title`, а в `frontend/src/api.ts` добавлен разбор массивов `detail` от FastAPI.
3. Выбрана схема хранения Bearer-токена в `sessionStorage` вместо общей cookie, чтобы две вкладки одного браузера на локальном демо не затирали авторизацию друг друга.

## Не покрыто в текущем прогоне
* Живой мобильный клиент Telegram WebView и публичный HTTPS-деплой (проверка подписи `initData` покрыта unit-тестом, выкладка — на паре 14).
