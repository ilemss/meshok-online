# Трекер задач (`work/tasks.md`)

- [x] T-01: Каркас репозитория, `AGENTS.md`, `docs/*`, `docker-compose.yml`
- [x] T-02: Конфигурация и схема PostgreSQL (`backend/app/config.py`, `backend/app/db.py`)
- [x] T-03: Auth (`initData` + `DEV`) и логика комнат/раундов (`backend/app/auth.py`, `backend/app/domain.py`, `backend/app/service.py`)
- [x] T-04: FastAPI REST + WebSocket Hub + unit/integration тесты (`9 passed`, включая security/IDOR/SQLi)
- [x] T-05: Каркас `frontend/` (`React + Vite + Tailwind`)
- [x] T-06: UI сценариев `P1`, WS-синхронизация и состояния ошибок (`tsc --noEmit && vite build` passed)
- [x] T-07: E2E-тесты `Playwright` (`frontend/tests/p1.spec.ts` + `security.spec.ts` — `2 passed`)
- [x] T-08: Проверка поломкой, аудит безопасности (`SECURITY.md`), единый раннер `scripts/run_tests.py` и ревью
