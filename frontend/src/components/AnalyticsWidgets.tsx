import { useEffect, useState } from "react";
import { sendFeedback } from "../analytics";

const COOKIE_ACK_KEY = "meshok_online_cookie_ack";
export const OPEN_PRIVACY_EVENT = "meshok:open-privacy";

export function AnalyticsWidgets() {
  const [cookieAck, setCookieAck] = useState(
    () => window.localStorage.getItem(COOKIE_ACK_KEY) === "1",
  );
  const [showPrivacy, setShowPrivacy] = useState(false);

  useEffect(() => {
    const onOpenPrivacy = () => setShowPrivacy(true);
    window.addEventListener(OPEN_PRIVACY_EVENT, onOpenPrivacy);
    return () => window.removeEventListener(OPEN_PRIVACY_EVENT, onOpenPrivacy);
  }, []);
  const [showFeedback, setShowFeedback] = useState(false);
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSent, setFeedbackSent] = useState(false);

  function acceptCookies() {
    window.localStorage.setItem(COOKIE_ACK_KEY, "1");
    setCookieAck(true);
  }

  async function handleSubmitFeedback(e: React.FormEvent) {
    e.preventDefault();
    setFeedbackError(null);
    if (!consent) {
      setFeedbackError("Поставьте галочку согласия на обработку обращения.");
      return;
    }
    if (!message.trim()) {
      setFeedbackError("Напишите пару слов в поле отзыва.");
      return;
    }
    setSubmitting(true);
    try {
      await sendFeedback(message, consent);
      setFeedbackSent(true);
      setMessage("");
      setConsent(false);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : "Не удалось отправить отзыв.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="fixed bottom-4 right-4 z-40 flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setShowFeedback(true);
            setFeedbackSent(false);
            setFeedbackError(null);
          }}
          className="rounded-full border border-white/15 bg-[#222532]/90 px-3.5 py-2 text-xs font-semibold text-slate-100 shadow-lg backdrop-blur hover:bg-white/10"
        >
          Отзыв
        </button>
      </div>

      {!cookieAck && (
        <div className="fixed bottom-4 left-4 right-24 z-40 max-w-md rounded-2xl border border-white/15 bg-[#222532]/95 p-3 text-xs text-slate-300 shadow-xl backdrop-blur">
          <p className="leading-relaxed">
            Мы используем cookie и Яндекс Метрику для анонимной аналитики.{" "}
            <button
              type="button"
              onClick={() => setShowPrivacy(true)}
              className="underline decoration-amber-400/70 underline-offset-2 hover:text-white"
            >
              Подробнее
            </button>
          </p>
          <button
            type="button"
            onClick={acceptCookies}
            className="mt-2 rounded-xl bg-white/10 px-3 py-1 text-xs font-semibold text-white hover:bg-white/20"
          >
            Понятно
          </button>
        </div>
      )}

      {showFeedback && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#222532] p-5 text-slate-100 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Короткий отзыв</h2>
              <button
                type="button"
                onClick={() => setShowFeedback(false)}
                className="rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-white/10 hover:text-white"
              >
                Закрыть
              </button>
            </div>
            {feedbackSent ? (
              <p className="mt-4 rounded-2xl border border-emerald-500/30 bg-emerald-950/50 p-3 text-sm text-emerald-200">
                Спасибо! Отзыв сохранён.
              </p>
            ) : (
              <form onSubmit={handleSubmitFeedback} className="mt-3 space-y-3">
                <label className="block text-xs text-slate-300">
                  Что чуть не заставило вас бросить?
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    rows={3}
                    maxLength={1000}
                    placeholder="Любая мелочь: непонятная кнопка, сбой или идея..."
                    className="ym-disable-keys ym-hide-content mt-1.5 w-full rounded-2xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                </label>
                <label className="flex items-start gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-0.5 accent-amber-400"
                  />
                  <span>
                    Согласен на анонимное сохранение этого отзыва (
                    <button
                      type="button"
                      onClick={() => setShowPrivacy(true)}
                      className="underline underline-offset-2 hover:text-white"
                    >
                      политика
                    </button>
                    ).
                  </span>
                </label>
                {feedbackError && (
                  <p className="rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
                    {feedbackError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[42px] w-full items-center justify-center rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 px-4 text-sm font-extrabold text-stone-950 disabled:opacity-60"
                >
                  {submitting ? "Отправляем..." : "Отправить"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {showPrivacy && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#222532] p-5 text-xs leading-relaxed text-slate-300 shadow-2xl">
            <h2 className="text-base font-bold text-white">Политика конфиденциальности</h2>
            <p className="mt-2">
              «Мешок онлайн» <strong className="text-white">не собирает</strong> ФИО, email, номер телефона или пароли.
            </p>
            <p className="mt-2">
              Для работы сервиса сохраняются только анонимный идентификатор сессии (UUID), коды комнат, названия фильмов и обезличенные события воронки.
            </p>
            <p className="mt-2">
              Для оценки посещаемости может использоваться Яндекс Метрика (cookie и технические данные браузера).
            </p>
            <button
              type="button"
              onClick={() => setShowPrivacy(false)}
              className="mt-4 w-full rounded-2xl bg-white/10 py-2 text-xs font-semibold text-white hover:bg-white/20"
            >
              Закрыть
            </button>
          </div>
        </div>
      )}
    </>
  );
}
