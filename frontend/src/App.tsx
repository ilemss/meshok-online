import { useCallback, useEffect, useState } from "react";
import { Layers, LogOut, ShieldAlert } from "lucide-react";
import {
  ApiError,
  addMovie,
  buildRoomWsUrl,
  createRoom,
  drawMovie,
  getAuthConfig,
  getMe,
  getRoom,
  getStoredToken,
  joinRoom,
  listRooms,
  loginDev,
  loginGuest,
  loginTelegram,
  setStoredToken,
} from "./api";
import { trackEvent } from "./analytics";
import { OPEN_PRIVACY_EVENT } from "./components/AnalyticsWidgets";
import { OnboardingView } from "./components/OnboardingView";
import { RoomsModal } from "./components/RoomsModal";
import { RoomView } from "./components/RoomView";
import {
  clearStartInviteFromUrl,
  getStartInviteCode,
  getTelegramInitData,
  notifyTelegramReady,
} from "./telegram";
import type { AuthConfig, DevProfileKey, RoomState, RoomSummary, User } from "./types";

export function App() {
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [activeRoom, setActiveRoom] = useState<RoomState | null>(null);
  const [pendingInvite, setPendingInvite] = useState<string>(() => getStartInviteCode());

  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [submittingMovie, setSubmittingMovie] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [showRoomsModal, setShowRoomsModal] = useState(false);

  const [globalError, setGlobalError] = useState<string | null>(null);
  const [roomFullMessage, setRoomFullMessage] = useState<string | null>(null);

  const hydrateAfterAuth = useCallback(
    async (activeToken: string, inviteCodeToJoin: string) => {
      const userRooms = await listRooms(activeToken);
      setRooms(userRooms);

      if (inviteCodeToJoin) {
        try {
          const joined = await joinRoom(activeToken, inviteCodeToJoin);
          setActiveRoom(joined);
          trackEvent("sack_joined");
          setRoomFullMessage(null);
          setPendingInvite("");
          clearStartInviteFromUrl();
          setRooms(await listRooms(activeToken));
          return;
        } catch (err) {
          clearStartInviteFromUrl();
          setPendingInvite("");
          if (err instanceof ApiError && err.code === "room_full") {
            setRoomFullMessage(err.detail);
            return;
          }
          setGlobalError(err instanceof Error ? err.message : "Не удалось войти по приглашению.");
        }
      }

      if (userRooms.length > 0) {
        const latest = await getRoom(activeToken, userRooms[0].id);
        setActiveRoom(latest);
      } else {
        setActiveRoom(null);
      }
    },
    [],
  );

  useEffect(() => {
    notifyTelegramReady();
    let cancelled = false;

    async function boot() {
      try {
        const authCfg = await getAuthConfig();
        if (cancelled) return;
        setConfig(authCfg);

        const initialInvite = getStartInviteCode();
        setPendingInvite(initialInvite);

        const savedToken = getStoredToken();
        if (savedToken) {
          try {
            const me = await getMe(savedToken);
            if (cancelled) return;
            setToken(savedToken);
            setUser(me);
            await hydrateAfterAuth(savedToken, initialInvite);
            return;
          } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
              setStoredToken(null);
            } else {
              throw err;
            }
          }
        }

        const initData = getTelegramInitData();
        if (initData) {
          const session = await loginTelegram(initData);
          if (cancelled) return;
          setStoredToken(session.access_token);
          setToken(session.access_token);
          setUser(session.user);
          await hydrateAfterAuth(session.access_token, initialInvite);
        }
      } catch (err) {
        if (!cancelled) {
          setGlobalError(err instanceof Error ? err.message : "Ошибка загрузки приложения.");
        }
      } finally {
        if (!cancelled) setBooting(false);
      }
    }

    void boot();
    return () => {
      cancelled = true;
    };
  }, [hydrateAfterAuth]);

  const activeRoomId = activeRoom?.id ?? null;

  useEffect(() => {
    if (!token || !activeRoomId) {
      setWsConnected(false);
      return;
    }

    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempt = 0;
    let hadDisconnect = false;

    const resyncRoom = () => {
      void getRoom(token, activeRoomId)
        .then((fresh) => {
          if (!disposed) {
            setActiveRoom(fresh);
          }
        })
        .catch((err) => {
          if (!disposed) {
            setGlobalError(
              err instanceof Error ? err.message : "Не удалось обновить состояние комнаты.",
            );
          }
        });
    };

    const connect = () => {
      if (disposed) return;
      const ws = new WebSocket(buildRoomWsUrl(activeRoomId));
      socket = ws;

      ws.onopen = () => {
        if (disposed || socket !== ws) return;
        ws.send(JSON.stringify({ type: "auth", token }));

        if (hadDisconnect) {
          hadDisconnect = false;
          resyncRoom();
        }

        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send("ping");
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        if (disposed || socket !== ws) return;
        try {
          const data = JSON.parse(event.data as string) as { type?: string; room?: RoomState };
          if (data.type === "room_state" && data.room && data.room.id === activeRoomId) {
            setWsConnected(true);
            attempt = 0;
            setActiveRoom(data.room);
          }
        } catch {
          // Ignore malformed control frames.
        }
      };

      ws.onclose = (event) => {
        if (disposed || socket !== ws) return;
        setWsConnected(false);
        hadDisconnect = true;
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (event.code === 1008) {
          return;
        }
        const delay = Math.min(1000 * 2 ** attempt, 5000);
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };
    };

    const handleResume = () => {
      if (disposed) return;
      resyncRoom();
      if (
        !socket ||
        (socket.readyState !== WebSocket.OPEN && socket.readyState !== WebSocket.CONNECTING)
      ) {
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        connect();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        handleResume();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("online", handleResume);
    connect();

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("online", handleResume);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      socket?.close();
    };
  }, [token, activeRoomId]);

  async function handleGuestLogin() {
    setBusy(true);
    setGlobalError(null);
    try {
      const session = await loginGuest();
      setStoredToken(session.access_token);
      setToken(session.access_token);
      setUser(session.user);
      await hydrateAfterAuth(session.access_token, pendingInvite);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Не удалось выполнить вход.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDevLogin(devKey: DevProfileKey) {
    setBusy(true);
    setGlobalError(null);
    try {
      const session = await loginDev(devKey);
      setStoredToken(session.access_token);
      setToken(session.access_token);
      setUser(session.user);
      await hydrateAfterAuth(session.access_token, pendingInvite);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Не удалось выполнить вход.");
    } finally {
      setBusy(false);
    }
  }

  function handleLogout() {
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setRooms([]);
    setActiveRoom(null);
    setRoomFullMessage(null);
    setGlobalError(null);
  }

  async function handleCreateRoom() {
    if (!token) return;
    setBusy(true);
    setGlobalError(null);
    setRoomFullMessage(null);
    try {
      const created = await createRoom(token);
      setActiveRoom(created);
      trackEvent("sack_created");
      setShowRoomsModal(false);
      setRooms(await listRooms(token));
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Не удалось создать мешок.");
    } finally {
      setBusy(false);
    }
  }

  async function handleJoinRoom(code: string) {
    if (!token) return;
    setBusy(true);
    setGlobalError(null);
    setRoomFullMessage(null);
    try {
      const joined = await joinRoom(token, code);
      setActiveRoom(joined);
      trackEvent("sack_joined");
      setShowRoomsModal(false);
      setRooms(await listRooms(token));
    } catch (err) {
      if (err instanceof ApiError && err.code === "room_full") {
        setShowRoomsModal(false);
        setRoomFullMessage(err.detail);
      } else {
        setGlobalError(err instanceof Error ? err.message : "Не удалось войти в мешок.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSelectRoom(roomId: string) {
    if (!token) return;
    setBusy(true);
    setGlobalError(null);
    setRoomFullMessage(null);
    try {
      const loaded = await getRoom(token, roomId);
      setActiveRoom(loaded);
      setShowRoomsModal(false);
      setRooms(await listRooms(token));
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Не удалось открыть мешок.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMovie(title: string): Promise<boolean> {
    if (!token || !activeRoom) return false;
    setSubmittingMovie(true);
    setGlobalError(null);
    try {
      const updated = await addMovie(token, activeRoom.id, title);
      setActiveRoom(updated);
      trackEvent("movie_added");
      return true;
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Не удалось добавить фильм.");
      return false;
    } finally {
      setSubmittingMovie(false);
    }
  }

  async function handleDrawMovie() {
    if (!token || !activeRoom) return;
    setDrawing(true);
    setGlobalError(null);
    try {
      const updated = await drawMovie(token, activeRoom.id);
      setActiveRoom(updated);
      trackEvent("draw_completed");
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Не удалось вытянуть фильм.");
    } finally {
      setDrawing(false);
    }
  }

  async function handleOpenRoomsModal() {
    setGlobalError(null);
    setShowRoomsModal(true);
    if (token) {
      try {
        setRooms(await listRooms(token));
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : "Не удалось обновить список мешков.");
      }
    }
  }

  const backdropGlow = (
    <div className="pointer-events-none fixed inset-x-0 top-0 -z-10 mx-auto h-80 max-w-md rounded-full bg-amber-500/10 blur-3xl" />
  );

  if (booting) {
    return (
      <main className="relative mx-auto flex min-h-screen max-w-md items-center justify-center p-4">
        {backdropGlow}
        <div className="text-sm text-amber-200/70">Загружаем мешок...</div>
      </main>
    );
  }

  if (!user && !config) {
    return (
      <main className="relative mx-auto flex min-h-screen max-w-md items-center justify-center p-4">
        {backdropGlow}
        <div
          data-testid="boot-error-screen"
          className="glass-panel w-full rounded-3xl p-6 text-center shadow-2xl"
        >
          <div className="mb-2 text-3xl">🍿</div>
          <h1 className="text-xl font-bold text-white">Не удалось подключиться</h1>
          <p className="mt-2 text-sm text-slate-300">
            {globalError || "Нет связи с сервером. Проверьте подключение и попробуйте снова."}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex min-h-[46px] w-full items-center justify-center rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 px-4 text-sm font-extrabold text-stone-950 shadow-lg hover:from-amber-300 hover:to-yellow-400"
          >
            Повторить
          </button>
        </div>
      </main>
    );
  }

  if (!user && config && !config.dev_auth) {
    const botLink = pendingInvite
      ? `https://t.me/${config.bot_username}?startapp=${encodeURIComponent(pendingInvite)}`
      : `https://t.me/${config.bot_username}`;
    return (
      <main className="relative min-h-screen w-full bg-[#181a24] text-slate-100">
        {backdropGlow}
        <div
          data-testid="telegram-only-fallback"
          className="relative z-10 mx-auto max-w-6xl px-5 py-8 sm:px-8 lg:px-10"
        >
          {/* Header */}
          <header className="flex items-center justify-between border-b border-white/10 pb-5">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl" aria-hidden="true">🍿</span>
              <span className="text-lg font-extrabold tracking-tight text-white">Мешок онлайн</span>
            </div>
            <div className="flex items-center gap-3">
              <a
                href="#how"
                className="hidden text-sm font-medium text-slate-300 transition hover:text-white sm:inline"
              >
                Как работает
              </a>
              <a
                href="#faq"
                className="hidden text-sm font-medium text-slate-300 transition hover:text-white sm:inline"
              >
                Вопросы
              </a>
              <button
                type="button"
                disabled={busy}
                onClick={handleGuestLogin}
                className="rounded-xl bg-amber-400 px-4 py-2 text-sm font-bold text-stone-950 transition hover:bg-amber-300 disabled:opacity-60"
              >
                Открыть
              </button>
            </div>
          </header>

          {/* Hero: О продукте */}
          <section className="grid items-center gap-10 py-14 lg:grid-cols-12 lg:py-20">
            <div className="lg:col-span-7">
              <p className="text-sm font-semibold uppercase tracking-wider text-amber-400">
                Сервис для пар · бесплатно
              </p>
              <h1 className="mt-3 text-4xl font-extrabold leading-[1.1] tracking-tight text-white sm:text-5xl lg:text-6xl">
                Фильм на вечер выбирает мешок, а не спор
              </h1>
              <p className="mt-5 max-w-2xl text-lg leading-relaxed text-slate-300">
                Вы и ваш партнёр втайне добавляете по одному фильму в общий закрытый список. Сервис случайно вытягивает один вариант — честно, без торга и бесконечного скролла.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGuestLogin}
                  className="inline-flex min-h-[54px] items-center justify-center rounded-2xl bg-amber-400 px-7 text-base font-extrabold text-stone-950 transition hover:bg-amber-300 disabled:opacity-60"
                >
                  {busy ? "Заходим..." : "Начать в браузере"}
                </button>
                <a
                  href={botLink}
                  className="inline-flex min-h-[54px] items-center justify-center rounded-2xl border border-white/20 px-6 text-base font-semibold text-white transition hover:bg-white/10"
                >
                  Открыть в Telegram
                </a>
              </div>
              <p className="mt-4 text-sm text-slate-400">
                Без регистрации, ФИО, email и паролей — вход за 1 клик по анонимной сессии.
              </p>
              {globalError && (
                <p className="mt-4 max-w-md rounded-xl border border-rose-500/40 bg-rose-950/60 px-4 py-3 text-sm text-rose-200">
                  {globalError}
                </p>
              )}
            </div>

            {/* Product preview mockup */}
            <div className="lg:col-span-5">
              <div className="rounded-3xl border border-white/15 bg-[#222532] p-6 shadow-2xl">
                <div className="flex items-center justify-between border-b border-white/10 pb-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Ваш мешок
                    </p>
                    <p className="mt-0.5 text-lg font-bold text-white">Раунд 2 · 4 фильма внутри</p>
                  </div>
                  <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
                    1+1 готово
                  </span>
                </div>
                <div className="mt-5 space-y-3">
                  <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-black/30 px-4 py-3">
                    <span className="text-base font-medium text-white">Вы</span>
                    <span className="text-sm font-semibold text-emerald-300">Фильм скрыт ✓</span>
                  </div>
                  <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-black/30 px-4 py-3">
                    <span className="text-base font-medium text-white">Партнёр</span>
                    <span className="text-sm font-semibold text-emerald-300">Фильм скрыт ✓</span>
                  </div>
                </div>
                <div className="mt-5 rounded-2xl bg-amber-400 py-3.5 text-center text-base font-extrabold text-stone-950">
                  Вытянуть фильм!
                </div>
              </div>
            </div>
          </section>

          {/* Что решает */}
          <section className="border-t border-white/10 py-14">
            <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Что решает «Мешок онлайн»
            </h2>
            <div className="mt-8 grid gap-6 md:grid-cols-2">
              <div className="rounded-2xl border border-rose-500/25 bg-rose-950/20 p-6">
                <p className="text-sm font-bold uppercase tracking-wider text-rose-300">
                  Как обычно
                </p>
                <ul className="mt-4 space-y-3 text-base leading-relaxed text-slate-200">
                  <li>— Полчаса споров и «давай что-нибудь другое»</li>
                  <li>— Один всегда уступает, второй выбирает</li>
                  <li>— Списки фильмов теряются в чатах и заметках</li>
                </ul>
              </div>
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-950/20 p-6">
                <p className="text-sm font-bold uppercase tracking-wider text-emerald-300">
                  С мешком
                </p>
                <ul className="mt-4 space-y-3 text-base leading-relaxed text-slate-200">
                  <li>— Выбор занимает меньше минуты и не требует торга</li>
                  <li>— Названия скрыты до розыгрыша — шансы равны</li>
                  <li>— Невыпавшие фильмы копятся на следующие вечера</li>
                </ul>
              </div>
            </div>
          </section>

          {/* Как работает */}
          <section id="how" className="border-t border-white/10 py-14">
            <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Как это работает
            </h2>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              <div className="rounded-2xl border border-white/15 bg-[#222532] p-6">
                <p className="text-3xl font-black text-amber-400">01</p>
                <h3 className="mt-3 text-xl font-bold text-white">Создайте комнату</h3>
                <p className="mt-2 text-base leading-relaxed text-slate-300">
                  Нажмите «Начать в браузере», создайте мешок и скиньте короткий код партнёру.
                </p>
              </div>
              <div className="rounded-2xl border border-white/15 bg-[#222532] p-6">
                <p className="text-3xl font-black text-amber-400">02</p>
                <h3 className="mt-3 text-xl font-bold text-white">Добавьте тайно по 1 фильму</h3>
                <p className="mt-2 text-base leading-relaxed text-slate-300">
                  Впишите свой вариант. Партнёр увидит только, что вы готовы — название останется секретом.
                </p>
              </div>
              <div className="rounded-2xl border border-white/15 bg-[#222532] p-6">
                <p className="text-3xl font-black text-amber-400">03</p>
                <h3 className="mt-3 text-xl font-bold text-white">Вытяните один случайный</h3>
                <p className="mt-2 text-base leading-relaxed text-slate-300">
                  Жмите «Вытянуть фильм!». Результат появится сразу на обоих экранах без перезагрузки.
                </p>
              </div>
            </div>
          </section>

          {/* Частые вопросы (accordion) */}
          <section id="faq" className="border-t border-white/10 py-14">
            <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Частые вопросы
            </h2>
            <div className="mt-8 space-y-3">
              <details className="group rounded-2xl border border-white/15 bg-[#222532] px-6 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between text-lg font-semibold text-white">
                  <span>Нужно ли регистрироваться или оставлять почту?</span>
                  <span className="ml-4 text-xl text-amber-400 transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-base leading-relaxed text-slate-300">
                  Нет. Для входа достаточно нажать «Начать в браузере». Мы не просим ФИО, email или телефон — всё работает анонимно.
                </p>
              </details>
              <details className="group rounded-2xl border border-white/15 bg-[#222532] px-6 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between text-lg font-semibold text-white">
                  <span>Может ли зайти третий человек?</span>
                  <span className="ml-4 text-xl text-amber-400 transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-base leading-relaxed text-slate-300">
                  Нет, один мешок рассчитан строго на двоих. Третий пользователь увидит экран отказа и сможет создать собственный мешок.
                </p>
              </details>
              <details className="group rounded-2xl border border-white/15 bg-[#222532] px-6 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between text-lg font-semibold text-white">
                  <span>Увидит ли партнёр мой фильм до розыгрыша?</span>
                  <span className="ml-4 text-xl text-amber-400 transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-base leading-relaxed text-slate-300">
                  Нет. Названия фильмов скрыты до момента розыгрыша — никто не сможет подсмотреть.
                </p>
              </details>
              <details className="group rounded-2xl border border-white/15 bg-[#222532] px-6 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between text-lg font-semibold text-white">
                  <span>Что будет, если мы нажмём «Вытянуть» одновременно?</span>
                  <span className="ml-4 text-xl text-amber-400 transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-base leading-relaxed text-slate-300">
                  Сработает ровно один выбор, и оба экрана покажут один и тот же фильм.
                </p>
              </details>
            </div>
          </section>

          {/* Bottom CTA */}
          <section className="border-t border-white/10 py-14 text-center">
            <h2 className="text-2xl font-extrabold text-white sm:text-3xl">
              Готовы выбрать фильм за 1 минуту?
            </h2>
            <p className="mt-3 text-base text-slate-300">
              Откройте мешок прямо сейчас — ссылка на комнату будет готова сразу.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={handleGuestLogin}
              className="mt-6 inline-flex min-h-[54px] items-center justify-center rounded-2xl bg-amber-400 px-8 text-base font-extrabold text-stone-950 transition hover:bg-amber-300 disabled:opacity-60"
            >
              {busy ? "Заходим..." : "Начать в браузере"}
            </button>
          </section>

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pb-12 pt-6 text-xs text-slate-400">
            <span>«Мешок онлайн» — выбор фильма для пар без споров</span>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event(OPEN_PRIVACY_EVENT))}
              className="underline decoration-white/30 underline-offset-2 transition hover:text-white"
            >
              Политика конфиденциальности
            </button>
          </footer>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="relative mx-auto flex min-h-screen max-w-md items-center justify-center p-4">
        {backdropGlow}
        <div className="glass-panel w-full rounded-3xl p-6 shadow-2xl">
          <div className="mb-1 text-2xl">🍿</div>
          <h1 className="text-xl font-bold text-white">Мешок онлайн (DEV)</h1>
          <p className="mt-1 text-sm text-slate-300">
            Выберите тестовый профиль для локального показа на двух устройствах:
          </p>
          {pendingInvite && (
            <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              После входа откроется приглашение: <strong>{pendingInvite}</strong>
            </p>
          )}
          <div className="mt-5 space-y-2.5">
            {(
              [
                ["partner1", "Войти как Партнёр 1"],
                ["partner2", "Войти как Партнёр 2"],
                ["guest3", "Войти как Гость 3"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                data-testid={`dev-login-${key}`}
                disabled={busy}
                onClick={() => void handleDevLogin(key)}
                className="min-h-[46px] w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-sm font-semibold text-white transition hover:border-amber-400/50 hover:bg-amber-500/10 disabled:opacity-50"
              >
                {label}
              </button>
            ))}
          </div>
          {globalError && (
            <p className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
              {globalError}
            </p>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="relative mx-auto flex min-h-screen max-w-md flex-col px-4 py-4">
      {backdropGlow}
      <header className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/15 text-lg shadow">
            🍿
          </span>
          <div>
            <h1 className="text-base font-extrabold tracking-tight text-white">Мешок онлайн</h1>
            <div data-testid="current-user-name" className="text-[11px] text-amber-200/75">
              {user.display_name}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {rooms.length > 0 && (
            <button
              type="button"
              data-testid="open-rooms-modal-btn"
              onClick={() => void handleOpenRoomsModal()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20"
            >
              <Layers className="h-3.5 w-3.5 text-amber-400" />
              Мои мешки ({rooms.length})
            </button>
          )}
          {config?.dev_auth && (
            <button
              type="button"
              data-testid="logout-btn"
              onClick={handleLogout}
              title="Сменить аккаунт"
              className="inline-flex min-h-[36px] items-center rounded-xl border border-white/10 bg-white/5 px-2.5 text-xs text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </header>

      {roomFullMessage ? (
        <div
          data-testid="room-full-screen"
          className="glass-panel rounded-3xl border-rose-500/40 p-6 text-center shadow-2xl"
        >
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-300">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="text-base font-bold text-white">Доступ в комнату ограничен</h2>
          <p className="mt-2 text-sm text-slate-300">{roomFullMessage}</p>
          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              data-testid="create-own-after-full-btn"
              disabled={busy}
              onClick={() => void handleCreateRoom()}
              className="min-h-[46px] w-full rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 px-4 text-sm font-extrabold text-stone-950 hover:from-amber-300 hover:to-yellow-400 disabled:opacity-50"
            >
              Создать свой мешок
            </button>
            {rooms.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSelectRoom(rooms[0].id)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 bg-white/5 px-4 text-xs font-medium text-slate-200 hover:bg-white/10"
              >
                Вернуться в свой мешок
              </button>
            )}
          </div>
        </div>
      ) : activeRoom ? (
        <RoomView
          key={activeRoom.id}
          room={activeRoom}
          wsConnected={wsConnected}
          onBack={() => setActiveRoom(null)}
          onAddMovie={handleAddMovie}
          onDrawMovie={handleDrawMovie}
          submittingMovie={submittingMovie}
          drawing={drawing}
          error={globalError}
        />
      ) : (
        <OnboardingView
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          busy={busy}
          error={globalError}
        />
      )}

      {showRoomsModal && (
        <RoomsModal
          rooms={rooms}
          activeRoomId={activeRoom?.id ?? null}
          busy={busy}
          error={globalError}
          onSelectRoom={handleSelectRoom}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onClose={() => {
            setGlobalError(null);
            setShowRoomsModal(false);
          }}
        />
      )}
    </main>
  );
}
