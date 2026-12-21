# 📊 Аналитика, события и политика ПДн

## 1. Инструменты
1. **Таблица `events` в PostgreSQL (Supabase):** продуктовая воронка без зависимости от блокировщиков рекламы.
   * Поля: `id`, `event_name`, `session_id`, `utm_source`, `created_at`.
2. **Яндекс Метрика:** внешняя аналитика трафика, источников (`UTM`) и поведения на лендинге.
   * На поля ввода (коды мешков, названия фильмов) ставятся классы `ym-disable-keys` и `ym-hide-content`.
   * Проверка работы: открыть сайт с `?utm_source=test` и увидеть визит в «Посетители сейчас».

## 2. Список событий (воронка `P1`)
| Событие | Где срабатывает | Зачем нужно |
| --- | --- | --- |
| `landing_view` | Открытие главной страницы | Охват и переходы по `UTM` |
| `sack_created` | Создание нового мешка | Начало сценария Партнёром 1 |
| `sack_joined` | Вход по коду приглашения | Подключение Партнёра 2 |
| `movie_added` | Добавление фильма в раунд | Выполнение условия `1+1` |
| `draw_completed` | Успешный розыгрыш фильма | Ключевое действие (activation) |
| `feedback_sent` | Отправка формы «Отзыв» | Качественная обратная связь |

## 3. Главная метрика и SQL-запрос под текущую схему
* **Текущий ориентир (отношение событий):** `draw_completed / sack_created`.
* **Ограничение текущей схемы `events`:** хранятся только `id`, `event_name`, `session_id`, `utm_source`, `created_at` (без `room_id`, `round_number` и события повторного визита `session_start`). Поэтому точный подсчёт уникальных **пар**, **2+ раундов** и **возвратов за месяц** станет возможен после расширения схемы следующей итерацией.

```sql
SELECT
  COALESCE(utm_source, '(direct)') AS source,
  COUNT(*) FILTER (WHERE event_name = 'landing_view') AS landing_views,
  COUNT(*) FILTER (WHERE event_name = 'sack_created') AS sacks_created,
  COUNT(*) FILTER (WHERE event_name = 'sack_joined') AS sacks_joined,
  COUNT(*) FILTER (WHERE event_name = 'movie_added') AS movies_added,
  COUNT(*) FILTER (WHERE event_name = 'draw_completed') AS draws_completed,
  COUNT(*) FILTER (WHERE event_name = 'feedback_sent') AS feedback_sent
FROM events
GROUP BY COALESCE(utm_source, '(direct)')
ORDER BY landing_views DESC;
```

## 4. Состав данных и согласие (ПДн / cookie)
* **Что собирается:** анонимный `session_id` (UUID), код комнаты, добавленные названия фильмов, обезличенные события воронки (`events`) и технические данные счётчика Яндекс Метрики (cookie, IP, user-agent).
* **Что НЕ собирается:** ФИО, email, номер телефона, пароли.
* **Согласие пользователя:**
  * уведомление о cookie и Яндекс Метрике на первом экране;
  * ссылка на короткую «Политику конфиденциальности» в футере;
  * при наличии формы обратной связи с контактом — чекбокс согласия **без предвыбранной галочки**.

## 5. Сбор отзывов
* В интерфейсе размещается кнопка **«Отзыв»** с одним коротким вопросом: *«Что чуть не заставило вас бросить?»* (текст сохраняется в БД / форму).
