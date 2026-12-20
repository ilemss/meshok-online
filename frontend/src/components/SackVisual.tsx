import { Film, Lock, Sparkles } from "lucide-react";

interface SackVisualProps {
  count: number;
  isShaking: boolean;
  droppingNote: boolean;
  onShakeClick: () => void;
  compact?: boolean;
}

function getFilmWord(count: number): string {
  const mod100 = count % 100;
  if (mod100 >= 11 && mod100 <= 14) return "записок";
  const mod10 = count % 10;
  if (mod10 === 1) return "записка";
  if (mod10 >= 2 && mod10 <= 4) return "записки";
  return "записок";
}

export function SackVisual({
  count,
  isShaking,
  droppingNote,
  onShakeClick,
  compact = false,
}: SackVisualProps) {
  return (
    <div className="relative flex select-none flex-col items-center justify-center py-1">
      {droppingNote && (
        <div className="pointer-events-none absolute top-0 z-30 animate-paper-drop">
          <div className="flex h-8 w-16 rotate-12 items-center justify-center rounded-sm border border-amber-200/80 bg-[#fdfbf7] shadow-xl">
            <div className="h-0.5 w-10 rounded bg-amber-800/25" />
          </div>
        </div>
      )}

      <div
        role="button"
        tabIndex={0}
        onClick={onShakeClick}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onShakeClick();
          }
        }}
        title="Нажмите, чтобы встряхнуть мешок"
        className={`group relative cursor-pointer transition-transform duration-300 active:scale-95 ${
          isShaking ? "animate-shake" : "hover:scale-[1.03]"
        }`}
      >
        <div className="pointer-events-none absolute inset-0 scale-110 rounded-full bg-gradient-to-t from-amber-600/25 via-orange-500/10 to-transparent blur-3xl" />

        <svg
          viewBox="0 0 260 290"
          className={
            compact
              ? "h-32 w-28 overflow-visible drop-shadow-2xl"
              : "h-48 w-44 overflow-visible drop-shadow-2xl sm:h-56 sm:w-48"
          }
        >
          <defs>
            <linearGradient id="sackGradient" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#bf813b" />
              <stop offset="35%" stopColor="#9a5f27" />
              <stop offset="70%" stopColor="#7a461b" />
              <stop offset="100%" stopColor="#573111" />
            </linearGradient>

            <linearGradient id="foldGradient" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#d19349" />
              <stop offset="50%" stopColor="#8d531f" />
              <stop offset="100%" stopColor="#4f2b0f" />
            </linearGradient>

            <radialGradient id="sackShadow" cx="50%" cy="50%" r="50%">
              <stop offset="60%" stopColor="transparent" />
              <stop offset="100%" stopColor="rgba(25, 12, 4, 0.6)" />
            </radialGradient>

            <filter id="shadowFilter" x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="8" stdDeviation="6" floodOpacity="0.5" floodColor="#000" />
            </filter>
          </defs>

          <path
            d="M 68 82 C 45 95, 30 115, 38 135 C 44 147, 58 138, 52 125 C 48 115, 60 95, 75 88"
            stroke="#e2c59b"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
            filter="url(#shadowFilter)"
          />
          <circle cx="38" cy="135" r="4.5" fill="#c49a62" />

          <path
            d="M 192 82 C 215 95, 230 115, 222 135 C 216 147, 202 138, 208 125 C 212 115, 200 95, 185 88"
            stroke="#e2c59b"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
            filter="url(#shadowFilter)"
          />
          <circle cx="222" cy="135" r="4.5" fill="#c49a62" />

          <path
            d="M 80 85 C 35 110, 20 185, 32 225 C 42 260, 85 275, 130 275 C 175 275, 218 260, 228 225 C 240 185, 225 110, 180 85 Z"
            fill="url(#sackGradient)"
            filter="url(#shadowFilter)"
          />
          <path
            d="M 80 85 C 35 110, 20 185, 32 225 C 42 260, 85 275, 130 275 C 175 275, 218 260, 228 225 C 240 185, 225 110, 180 85 Z"
            fill="url(#sackShadow)"
          />

          <path
            d="M 60 140 Q 95 190 105 245"
            stroke="rgba(0,0,0,0.25)"
            strokeWidth="3.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M 200 140 Q 165 190 155 245"
            stroke="rgba(0,0,0,0.25)"
            strokeWidth="3.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M 130 115 Q 130 180 130 260"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="2.5"
            strokeDasharray="4 6"
            fill="none"
          />

          <g transform="translate(90, 155)">
            <rect
              x="0"
              y="0"
              width="80"
              height="55"
              rx="10"
              fill="#522d13"
              stroke="#dfb175"
              strokeWidth="2"
              strokeDasharray="4 3"
              filter="url(#shadowFilter)"
            />
            <text x="40" y="25" textAnchor="middle" fontSize="18" fill="#dfb175">
              🎬
            </text>
            <text
              x="40"
              y="43"
              textAnchor="middle"
              fontSize="11"
              fontWeight="bold"
              fill="#ebd2a9"
              letterSpacing="1"
            >
              КИНО
            </text>
          </g>

          <path
            d="M 72 84 Q 130 96 188 84"
            stroke="#f5e1c4"
            strokeWidth="7"
            strokeLinecap="round"
            fill="none"
            filter="url(#shadowFilter)"
          />
          <path
            d="M 75 84 Q 130 96 185 84"
            stroke="#75471d"
            strokeWidth="2"
            strokeDasharray="2 4"
            fill="none"
          />

          <path
            d="M 70 85 C 62 70, 68 45, 82 48 C 92 50, 100 68, 108 55 C 116 42, 130 42, 138 56 C 146 70, 158 50, 168 50 C 180 50, 186 68, 192 85 Q 130 92 70 85 Z"
            fill="url(#foldGradient)"
            stroke="#452309"
            strokeWidth="1.5"
            filter="url(#shadowFilter)"
          />
          <ellipse cx="130" cy="58" rx="28" ry="8" fill="rgba(25, 10, 3, 0.7)" />

          {count > 0 && (
            <g transform="translate(122, 45) rotate(-8)">
              <rect
                x="0"
                y="0"
                width="16"
                height="14"
                rx="2"
                fill="#fffef7"
                stroke="#e0d6c2"
                strokeWidth="1"
              />
              <line x1="3" y1="4" x2="13" y2="4" stroke="#c2b69e" strokeWidth="1" />
              <line x1="3" y1="7" x2="10" y2="7" stroke="#c2b69e" strokeWidth="1" />
            </g>
          )}
          {count > 1 && (
            <g transform="translate(136, 47) rotate(14)">
              <rect
                x="0"
                y="0"
                width="14"
                height="12"
                rx="2"
                fill="#faf4e8"
                stroke="#d5c8b0"
                strokeWidth="1"
              />
              <line x1="2" y1="4" x2="11" y2="4" stroke="#b0a38b" strokeWidth="1" />
            </g>
          )}
        </svg>

        {!compact && (
          <div className="absolute -bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-amber-500/40 bg-gradient-to-r from-amber-950/90 via-[#271910]/95 to-amber-950/90 px-4 py-1.5 text-amber-200 shadow-xl backdrop-blur-md">
            <Film className="h-4 w-4 text-amber-400" />
            <span className="text-sm font-semibold tracking-wide">
              <strong data-testid="bag-count" className="mr-1 text-base text-white">
                {count}
              </strong>
              <span className="text-amber-200/85">{getFilmWord(count)}</span>
            </span>
            <Lock className="h-3.5 w-3.5 text-amber-400/80" />
          </div>
        )}
      </div>

      {!compact && (
        <p className="mt-4 flex items-center gap-1.5 text-center text-[11px] text-slate-400">
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <span>Нажмите на мешок, чтобы перемешать записки</span>
        </p>
      )}
    </div>
  );
}
