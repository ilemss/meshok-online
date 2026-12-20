# Задачи разработки (`docs/tasks.md`)

* **T-01:** Каркас репозитория, `AGENTS.md`, `docs/*`, `docker-compose.yml`, `.env.example`.
* **T-02:** Модуль конфигурации и схема PostgreSQL (`backend/app/config.py`, `backend/app/db.py`, `backend/app/migrations.py`).
* **T-03:** Авторизация (`initData` HMAC-SHA256 + `DEV_AUTH` + Bearer-токены) и бизнес-логика комнат/раундов/атомарного розыгрыша (`backend/app/auth.py`, `backend/app/service.py`).
* **T-04:** FastAPI роуты, WebSocket Hub с мгновенным resync и тесты `pytest` (`backend/app/main.py`, `backend/tests/test_unit.py`, `backend/tests/test_integration.py`).
* **T-05:** Каркас `frontend/` (`React 19 + Vite + TypeScript + Tailwind CSS`), API-клиент с `sessionStorage`-токеном и WebSocket-клиент.
* **T-06:** Экраны и состояния `P1` (DEV-переключатель / TG-заглушка, первый вход «Создать / Войти», экран комнаты с `1+1`, экран отказа 3-му, переключатель комнат, обработка ошибок без потери ввода).
* **T-07:** Сквозной E2E-тест `Playwright` (`frontend/tests/p1.spec.ts`) в 2 контекста + 3-й гость.
* **T-08:** Проверка тестов ручной поломкой (`P1`), финальный прогон всех команд из `AGENTS.md` и аудит диффа.
