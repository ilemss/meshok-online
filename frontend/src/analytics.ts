const API_BASE_URL = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");
const YM_ID_RAW = (import.meta.env.VITE_YM_ID ?? "").trim();
const YM_ID = /^\d+$/.test(YM_ID_RAW) ? Number(YM_ID_RAW) : null;
const GUEST_SESSION_KEY = "meshok_online_guest_sid";
const UTM_KEY = "meshok_online_utm_source";

export type AnalyticsEventName =
  | "landing_view"
  | "sack_created"
  | "sack_joined"
  | "movie_added"
  | "draw_completed"
  | "feedback_sent";

declare global {
  interface Window {
    ym?: (...args: unknown[]) => void;
  }
}

export function getOrCreateSessionId(): string {
  let sessionId = window.localStorage.getItem(GUEST_SESSION_KEY);
  if (!sessionId) {
    sessionId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    window.localStorage.setItem(GUEST_SESSION_KEY, sessionId);
  }
  return sessionId;
}

export function getUtmSource(): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get("utm_source");
  if (fromUrl && fromUrl.trim()) {
    const clean = fromUrl.trim().slice(0, 64);
    window.sessionStorage.setItem(UTM_KEY, clean);
    return clean;
  }
  return window.sessionStorage.getItem(UTM_KEY);
}

export function initYandexMetrika(): void {
  if (!YM_ID || window.ym) return;

  const ymFn = function (...args: unknown[]) {
    const fn = ymFn as unknown as { a?: unknown[] };
    fn.a = fn.a || [];
    fn.a.push(args);
  };
  (ymFn as unknown as { l?: number }).l = Date.now();
  window.ym = ymFn;

  const script = document.createElement("script");
  script.async = true;
  script.src = "https://mc.yandex.ru/metrika/tag.js";
  document.head.appendChild(script);

  window.ym(YM_ID, "init", {
    clickmap: true,
    trackLinks: true,
    accurateTrackBounce: true,
    webvisor: false,
  });
}

export function trackEvent(eventName: AnalyticsEventName): void {
  const payload = {
    event_name: eventName,
    session_id: getOrCreateSessionId(),
    utm_source: getUtmSource(),
  };

  void fetch(`${API_BASE_URL}/api/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {
    // Non-blocking analytics call; do not break UX.
  });

  if (YM_ID && typeof window.ym === "function") {
    window.ym(YM_ID, "reachGoal", eventName);
  }
}

export async function sendFeedback(message: string, consentAccepted: boolean): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: message.trim(),
      session_id: getOrCreateSessionId(),
      consent_accepted: consentAccepted,
    }),
  });
  if (!response.ok) {
    let detail = "Не удалось отправить отзыв.";
    try {
      const data = (await response.json()) as { detail?: string };
      if (data.detail) detail = data.detail;
    } catch {
      // Keep default error message.
    }
    throw new Error(detail);
  }
  trackEvent("feedback_sent");
}
