import type {
  AuthConfig,
  AuthSession,
  DevProfileKey,
  RoomState,
  RoomSummary,
  User,
} from "./types";

const TOKEN_STORAGE_KEY = "meshok_online_token";
const GUEST_SESSION_KEY = "meshok_online_guest_sid";
const API_BASE_URL = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  code: string;
  detail: string;

  constructor(status: number, code: string, detail: string) {
    super(detail);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export function getStoredToken(): string | null {
  return window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });
  } catch {
    throw new ApiError(0, "network_error", "Нет связи с сервером. Проверьте подключение и попробуйте снова.");
  }

  if (!response.ok) {
    let code = "http_error";
    let detail = `Ошибка сервера (${response.status}).`;
    try {
      const payload = (await response.json()) as {
        code?: string;
        detail?: string | Array<{ msg?: string }>;
      };
      if (payload.code) code = payload.code;
      if (typeof payload.detail === "string") {
        detail = payload.detail;
      } else if (Array.isArray(payload.detail) && payload.detail[0]?.msg) {
        detail = payload.detail[0].msg;
      }
    } catch {
      // Keep generic fallback message if response body is non-JSON.
    }
    throw new ApiError(response.status, code, detail);
  }

  return (await response.json()) as T;
}

export function getAuthConfig(): Promise<AuthConfig> {
  return request<AuthConfig>("/api/auth/config");
}

export function loginDev(devKey: DevProfileKey): Promise<AuthSession> {
  return request<AuthSession>("/api/auth/dev", {
    method: "POST",
    body: JSON.stringify({ dev_key: devKey }),
  });
}

export function loginTelegram(initData: string): Promise<AuthSession> {
  return request<AuthSession>("/api/auth/telegram", {
    method: "POST",
    body: JSON.stringify({ init_data: initData }),
  });
}

export function loginGuest(displayName?: string): Promise<AuthSession> {
  let sessionId = window.localStorage.getItem(GUEST_SESSION_KEY);
  if (!sessionId) {
    sessionId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    window.localStorage.setItem(GUEST_SESSION_KEY, sessionId);
  }
  return request<AuthSession>("/api/auth/guest", {
    method: "POST",
    body: JSON.stringify({
      session_id: sessionId,
      display_name: displayName?.trim() || undefined,
    }),
  });
}

export function getMe(token: string): Promise<User> {
  return request<User>("/api/auth/me", {}, token);
}

export function listRooms(token: string): Promise<RoomSummary[]> {
  return request<RoomSummary[]>("/api/rooms", {}, token);
}

export function createRoom(token: string): Promise<RoomState> {
  return request<RoomState>("/api/rooms", { method: "POST" }, token);
}

export function joinRoom(token: string, inviteCode: string): Promise<RoomState> {
  return request<RoomState>(
    "/api/rooms/join",
    {
      method: "POST",
      body: JSON.stringify({ invite_code: inviteCode }),
    },
    token,
  );
}

export function getRoom(token: string, roomId: string): Promise<RoomState> {
  return request<RoomState>(`/api/rooms/${roomId}`, {}, token);
}

export function addMovie(token: string, roomId: string, title: string): Promise<RoomState> {
  return request<RoomState>(
    `/api/rooms/${roomId}/movies`,
    {
      method: "POST",
      body: JSON.stringify({ title }),
    },
    token,
  );
}

export function drawMovie(token: string, roomId: string): Promise<RoomState> {
  return request<RoomState>(`/api/rooms/${roomId}/draw`, { method: "POST" }, token);
}

export function buildRoomWsUrl(roomId: string): string {
  if (API_BASE_URL) {
    const wsBase = API_BASE_URL.replace(/^http/, "ws");
    return `${wsBase}/ws/rooms/${roomId}`;
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/rooms/${roomId}`;
}
