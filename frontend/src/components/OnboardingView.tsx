import { useState, type FormEvent } from "react";
import { PlusCircle, UserPlus } from "lucide-react";
import { SackVisual } from "./SackVisual";

interface OnboardingViewProps {
  onCreateRoom: () => Promise<void>;
  onJoinRoom: (code: string) => Promise<void>;
  busy: boolean;
  error: string | null;
}

export function OnboardingView({
  onCreateRoom,
  onJoinRoom,
  busy,
  error,
}: OnboardingViewProps) {
  const [inviteCode, setInviteCode] = useState("");
  const [shaking, setShaking] = useState(false);

  function extractInviteCode(raw: string): string {
    const trimmed = raw.trim();
    const match = trimmed.match(/[?&]startapp=([A-Za-z0-9_-]+)/i);
    if (match?.[1]) {
      return match[1].toUpperCase();
    }
    return trimmed.toUpperCase();
  }

  async function handleJoinSubmit(event: FormEvent) {
    event.preventDefault();
    const normalized = extractInviteCode(inviteCode);
    if (!normalized || busy) return;
    await onJoinRoom(normalized);
  }

  function triggerShake() {
    setShaking(true);
    window.setTimeout(() => setShaking(false), 600);
  }

  return (
    <div className="space-y-4 animate-fadeIn">
      <div className="glass-panel rounded-3xl p-6 text-center shadow-2xl">
        <div className="mb-1 flex justify-center">
          <SackVisual
            count={2}
            isShaking={shaking}
            droppingNote={false}
            onShakeClick={triggerShake}
            compact
          />
        </div>

        <h2 className="mt-2 text-xl font-bold text-white">Тайный мешок для двоих</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          Каждый втайне кладёт по 1 фильму за раунд, а жребий выбирает один на вечер.
          Невыпавшие фильмы остаются в мешке на следующие просмотры.
        </p>

        <button
          type="button"
          data-testid="create-room-btn"
          disabled={busy}
          onClick={() => void onCreateRoom()}
          className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 px-4 py-3 text-sm font-extrabold text-stone-950 shadow-lg shadow-amber-500/20 transition hover:from-amber-300 hover:to-yellow-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <PlusCircle className="h-4 w-4" />
          {busy ? "Создаём..." : "Создать свой мешок"}
        </button>
      </div>

      <div className="glass-panel rounded-3xl p-5 shadow-xl">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-200">
          <UserPlus className="h-4 w-4 text-amber-400" />
          Присоединиться по коду партнёра
        </h3>
        <form onSubmit={handleJoinSubmit} className="mt-3 flex gap-2">
          <input
            type="text"
            data-testid="join-code-input"
            value={inviteCode}
            onChange={(e) => setInviteCode(extractInviteCode(e.target.value))}
            placeholder="Код или ссылка (AB12CD34)"
            maxLength={128}
            className="ym-disable-keys ym-hide-content min-h-[44px] flex-1 rounded-xl border border-white/15 bg-[#141620] px-3.5 text-sm uppercase tracking-wider text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
          />
          <button
            type="submit"
            data-testid="join-room-btn"
            disabled={busy || !inviteCode.trim()}
            className="min-h-[44px] rounded-xl border border-amber-500/35 bg-amber-500/15 px-4 text-sm font-bold text-amber-200 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-45"
          >
            Войти
          </button>
        </form>
        {error && (
          <p
            data-testid="onboarding-error"
            className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200"
          >
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
