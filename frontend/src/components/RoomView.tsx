import { useState, type FormEvent } from "react";
import { ArrowLeft, Check, Copy, Dices, EyeOff, Lock, Sparkles, Wifi, WifiOff, X } from "lucide-react";
import type { RoomState } from "../types";
import { SackVisual } from "./SackVisual";

interface RoomViewProps {
  room: RoomState;
  wsConnected: boolean;
  onBack: () => void;
  onAddMovie: (title: string) => Promise<boolean>;
  onDrawMovie: () => Promise<void>;
  submittingMovie: boolean;
  drawing: boolean;
  error: string | null;
}

export function RoomView({
  room,
  wsConnected,
  onBack,
  onAddMovie,
  onDrawMovie,
  submittingMovie,
  drawing,
  error,
}: RoomViewProps) {
  const [movieTitle, setMovieTitle] = useState("");
  const [copied, setCopied] = useState(false);
  const [isShaking, setIsShaking] = useState(false);
  const [droppingNote, setDroppingNote] = useState(false);
  const [dismissedDrawKey, setDismissedDrawKey] = useState<string | null>(null);

  const lastDrawKey = room.last_draw
    ? `${room.last_draw.round_number}:${room.last_draw.title}`
    : null;

  const inviteUrl = `${window.location.origin}/?startapp=${room.invite_code}`;

  function triggerShake() {
    setIsShaking(true);
    window.setTimeout(() => setIsShaking(false), 600);
  }

  async function handleCopyInvite() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be restricted in non-HTTPS contexts; invite code remains visible.
    }
  }

  async function handleAddSubmit(event: FormEvent) {
    event.preventDefault();
    if (submittingMovie) return;
    const success = await onAddMovie(movieTitle);
    if (success) {
      setMovieTitle("");
      setDroppingNote(true);
      window.setTimeout(() => {
        setDroppingNote(false);
        triggerShake();
      }, 650);
    }
  }

  async function handleDrawClick() {
    triggerShake();
    await onDrawMovie();
  }

  const drawDisabledReason =
    room.member_count < 2
      ? "Ждём второго партнёра по ссылке-приглашению"
      : !room.can_draw
        ? "Оба партнёра должны добавить по 1 фильму в текущем раунде"
        : null;

  return (
    <div className="space-y-4 animate-fadeIn">
      <div className="glass-panel flex items-center justify-between gap-2 rounded-2xl px-3 py-2 text-xs">
        <div className="flex items-center gap-2 text-slate-300">
          <button
            type="button"
            data-testid="room-back-btn"
            onClick={onBack}
            title="На главную"
            aria-label="Назад"
            className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-slate-200 transition hover:bg-white/10"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Назад</span>
          </button>
          <span>
            Код:{" "}
            <strong data-testid="invite-code" className="font-mono text-amber-300">
              {room.invite_code}
            </strong>
          </span>
          <button
            type="button"
            data-testid="copy-invite-btn"
            onClick={() => void handleCopyInvite()}
            className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-slate-200 transition hover:bg-white/10"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-amber-400" />}
            {copied ? "Скопировано" : "Ссылка"}
          </button>
        </div>

        <div
          data-testid="ws-status"
          className={`inline-flex items-center gap-1.5 font-medium ${
            wsConnected ? "text-emerald-400" : "text-amber-400"
          }`}
        >
          {wsConnected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          {wsConnected ? "Онлайн" : "Обновление..."}
        </div>
      </div>

      <SackVisual
        count={room.bag_count}
        isShaking={isShaking}
        droppingNote={droppingNote}
        onShakeClick={triggerShake}
      />

      {room.last_draw && lastDrawKey !== dismissedDrawKey && (
        <div
          data-testid="last-draw-card"
          className="bg-paper-texture relative rounded-2xl border-2 border-[#d3a554] p-5 text-center text-stone-900 shadow-2xl animate-unfold"
        >
          <button
            type="button"
            data-testid="dismiss-draw-card-btn"
            onClick={() => setDismissedDrawKey(lastDrawKey)}
            aria-label="Скрыть записку"
            className="absolute right-2.5 top-2.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-stone-500 transition hover:bg-stone-900/10 hover:text-stone-800"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="flex items-center justify-between pr-6 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            <span>#раунд {room.last_draw.round_number}</span>
            <span className="text-amber-800">🎬 Сегодня смотрим</span>
          </div>
          <div
            className="my-2 border-y border-stone-300/80 py-3 font-serif text-2xl font-bold tracking-tight text-stone-900 break-words"
          >
            «<span data-testid="last-draw-title">{room.last_draw.title}</span>»
          </div>
          <p className="text-xs text-stone-600">
            Записка убрана из мешка. Остальные варианты ждут следующих вечеров.
          </p>
        </div>
      )}

      <div className="glass-panel rounded-3xl p-5 shadow-2xl">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold uppercase tracking-wider text-amber-300/90">
            Раунд #{room.round_number}
          </span>
          <span className="inline-flex items-center gap-1 text-slate-400">
            <EyeOff className="h-3.5 w-3.5" />
            Названия скрыты
          </span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          {room.members.map((member) => (
            <div
              key={member.user_id}
              data-testid={`member-status-${member.is_me ? "me" : "partner"}`}
              className={`rounded-2xl border px-3 py-2.5 text-xs transition ${
                member.has_added_in_round
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                  : "border-white/10 bg-black/30 text-slate-300"
              }`}
            >
              <div className="truncate font-semibold text-white">
                {member.display_name} {member.is_me ? "(Вы)" : ""}
              </div>
              <div className="mt-0.5 text-[11px]">
                {member.has_added_in_round ? "✓ Фильм добавлен" : "⏳ Ждём фильм"}
              </div>
            </div>
          ))}
          {room.member_count < 2 && (
            <div
              data-testid="waiting-partner-badge"
              className="rounded-2xl border border-dashed border-amber-500/30 bg-amber-500/5 px-3 py-2.5 text-xs text-amber-200/80"
            >
              <div className="font-semibold">Второй партнёр</div>
              <div className="mt-0.5 text-[11px] text-amber-300/70">Ожидает входа по коду</div>
            </div>
          )}
        </div>

        <div className="mt-4 border-t border-white/10 pt-4">
          {!room.my_added_in_round ? (
            <form onSubmit={handleAddSubmit} className="space-y-2.5">
              <label htmlFor="movie-title-input" className="block text-xs font-medium text-slate-300">
                Ваш 1 фильм на этот раунд (партнёр не увидит название):
              </label>
              <div className="flex gap-2">
                <input
                  id="movie-title-input"
                  data-testid="movie-title-input"
                  type="text"
                  value={movieTitle}
                  onChange={(e) => setMovieTitle(e.target.value)}
                  placeholder="Например, Интерстеллар"
                  maxLength={200}
                  disabled={submittingMovie}
                  className="ym-disable-keys ym-hide-content min-h-[46px] flex-1 rounded-xl border border-white/15 bg-[#141620] px-3.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none disabled:opacity-60"
                />
                <button
                  type="submit"
                  data-testid="add-movie-btn"
                  disabled={submittingMovie}
                  className="min-h-[46px] rounded-xl border border-amber-500/40 bg-amber-500/20 px-4 text-sm font-bold text-amber-200 transition hover:bg-amber-500/30 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submittingMovie ? "..." : "Бросить"}
                </button>
              </div>
            </form>
          ) : (
            <div
              data-testid="my-added-confirmation"
              className="flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-3 text-xs text-emerald-200"
            >
              <Lock className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>Ваш фильм в этом раунде уже в мешке. Название скрыто до розыгрыша.</span>
            </div>
          )}
        </div>

        <div className="mt-4">
          <button
            type="button"
            data-testid="draw-movie-btn"
            disabled={!room.can_draw || drawing}
            onClick={() => void handleDrawClick()}
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 px-4 text-sm font-extrabold text-stone-950 shadow-xl shadow-amber-500/20 transition hover:from-amber-300 hover:to-yellow-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-white/10 disabled:bg-none disabled:text-slate-400 disabled:shadow-none"
          >
            <Dices className="h-5 w-5" />
            <span>{drawing ? "Тянем записку..." : "Вытянуть фильм!"}</span>
            {room.can_draw && !drawing && <Sparkles className="h-4 w-4" />}
          </button>
          {drawDisabledReason && (
            <p data-testid="draw-disabled-reason" className="mt-2 text-center text-xs text-slate-400">
              {drawDisabledReason}
            </p>
          )}
        </div>

        {error && (
          <p
            data-testid="room-error"
            className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200"
          >
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
