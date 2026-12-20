import { useState, type FormEvent } from "react";
import { PlusCircle, X } from "lucide-react";
import type { RoomSummary } from "../types";

interface RoomsModalProps {
  rooms: RoomSummary[];
  activeRoomId: string | null;
  busy: boolean;
  error: string | null;
  onSelectRoom: (roomId: string) => Promise<void>;
  onCreateRoom: () => Promise<void>;
  onJoinRoom: (code: string) => Promise<void>;
  onClose: () => void;
}

export function RoomsModal({
  rooms,
  activeRoomId,
  busy,
  error,
  onSelectRoom,
  onCreateRoom,
  onJoinRoom,
  onClose,
}: RoomsModalProps) {
  const [joinCode, setJoinCode] = useState("");

  async function handleJoin(event: FormEvent) {
    event.preventDefault();
    if (!joinCode.trim() || busy) return;
    await onJoinRoom(joinCode);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-4 backdrop-blur-sm sm:items-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl border border-white/10 bg-[#16151f] p-5 shadow-2xl animate-fadeIn"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-white">Мои мешки ({rooms.length})</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-slate-300 hover:bg-white/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 max-h-56 space-y-2 overflow-y-auto">
          {rooms.map((r) => {
            const isActive = r.id === activeRoomId;
            return (
              <button
                key={r.id}
                type="button"
                disabled={busy}
                onClick={() => void onSelectRoom(r.id)}
                className={`flex w-full items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left text-sm transition ${
                  isActive
                    ? "border-amber-500/50 bg-amber-500/15 text-white"
                    : "border-white/10 bg-white/5 text-slate-300 hover:border-white/20 hover:bg-white/10"
                }`}
              >
                <div>
                  <div className="font-semibold">
                    {r.invite_code}
                    {r.partner_names.length > 0
                      ? ` • ${r.partner_names.join(", ")}`
                      : " • ждём партнёра"}
                  </div>
                  <div className="text-xs text-slate-400">
                    Раунд {r.round_number} • в мешке {r.bag_count}
                  </div>
                </div>
                {isActive && (
                  <span className="rounded-full bg-amber-500/25 px-2.5 py-0.5 text-[11px] font-bold text-amber-200">
                    Открыт
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
          <button
            type="button"
            disabled={busy}
            onClick={() => void onCreateRoom()}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 px-4 text-sm font-extrabold text-stone-950 shadow-lg shadow-amber-500/15 hover:from-amber-300 hover:to-yellow-400 disabled:opacity-50"
          >
            <PlusCircle className="h-4 w-4" />
            Создать новый мешок
          </button>

          <form onSubmit={handleJoin} className="flex gap-2">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="Войти по коду"
              maxLength={16}
              className="min-h-[42px] flex-1 rounded-xl border border-white/10 bg-[#0c0b10] px-3 text-sm uppercase text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !joinCode.trim()}
              className="min-h-[42px] rounded-xl border border-amber-500/35 bg-amber-500/15 px-3.5 text-sm font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              Войти
            </button>
          </form>

          {error && (
            <p className="rounded-xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
