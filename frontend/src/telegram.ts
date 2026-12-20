interface TelegramWebApp {
  initData?: string;
  initDataUnsafe?: {
    start_param?: string;
  };
  ready?: () => void;
  expand?: () => void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

export function notifyTelegramReady(): void {
  const wa = window.Telegram?.WebApp;
  wa?.ready?.();
  wa?.expand?.();

  if (!wa && window.location.hash.includes("tgWebAppData")) {
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-web-app.js";
    script.async = true;
    script.onload = () => {
      window.Telegram?.WebApp?.ready?.();
      window.Telegram?.WebApp?.expand?.();
    };
    document.head.appendChild(script);
  }
}

export function getTelegramInitData(): string {
  const fromSdk = window.Telegram?.WebApp?.initData?.trim();
  if (fromSdk) {
    return fromSdk;
  }
  const hash = window.location.hash.replace(/^#/, "");
  if (hash) {
    const params = new URLSearchParams(hash);
    const fromHash = params.get("tgWebAppData")?.trim();
    if (fromHash) {
      return fromHash;
    }
  }
  return "";
}

export function getStartInviteCode(): string {
  const tgStart = window.Telegram?.WebApp?.initDataUnsafe?.start_param?.trim();
  if (tgStart) {
    return tgStart.toUpperCase();
  }
  const params = new URLSearchParams(window.location.search);
  const paramCode =
    params.get("startapp") || params.get("tgWebAppStartParam") || params.get("invite") || "";
  return paramCode.trim().toUpperCase();
}

export function clearStartInviteFromUrl(): void {
  const url = new URL(window.location.href);
  if (
    url.searchParams.has("startapp") ||
    url.searchParams.has("tgWebAppStartParam") ||
    url.searchParams.has("invite")
  ) {
    url.searchParams.delete("startapp");
    url.searchParams.delete("tgWebAppStartParam");
    url.searchParams.delete("invite");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  }
}
