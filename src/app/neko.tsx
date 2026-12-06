export type Mood = "fed" | "hungry" | "waiting";

const LABEL: Record<Mood, string> = {
  fed: "The lucky cat is happy and beckoning: the agent is paying its own way.",
  hungry: "The lucky cat looks worried: the agent is spending more than it earns.",
  waiting: "The lucky cat is asleep: the agent is waiting for its first leftovers.",
};

/**
 * Lint's maneki-neko, the beckoning lucky cat of Japanese shops, and the agent's face.
 * It waves when the agent pays its own way, worries when it doesn't, and naps while it waits.
 */
export function Neko({ mood, size = 120 }: { mood: Mood; size?: number }) {
  return (
    <svg className={`neko neko-${mood}`} width={size} height={size * 1.15} viewBox="0 0 120 138" role="img" aria-label={LABEL[mood]}>
      {/* raised, beckoning paw (behind the head so it pivots from the shoulder) */}
      <g className="neko-paw">
        <path d="M84 92 C 82 70, 86 44, 92 30 C 96 22, 108 24, 108 34 C 108 52, 102 76, 98 94 Z" fill="var(--neko-fur)" stroke="var(--neko-line)" strokeWidth="2.5" />
        <ellipse cx="100" cy="33" rx="4" ry="3" fill="var(--neko-pink)" />
        <circle cx="95" cy="28" r="2" fill="var(--neko-pink)" />
        <circle cx="101" cy="26" r="2" fill="var(--neko-pink)" />
        <circle cx="106" cy="29" r="2" fill="var(--neko-pink)" />
      </g>

      {/* body */}
      <ellipse cx="58" cy="104" rx="38" ry="32" fill="var(--neko-fur)" stroke="var(--neko-line)" strokeWidth="2.5" />

      {/* koban coin held at the front, stamped 福 (good fortune) */}
      <ellipse cx="44" cy="108" rx="13" ry="17" fill="var(--neko-gold)" stroke="var(--neko-line)" strokeWidth="2" />
      <text x="44" y="114" textAnchor="middle" fontSize="15" fill="var(--neko-line)" fontFamily="var(--font-brush), serif">
        福
      </text>
      <ellipse cx="30" cy="100" rx="9" ry="7" fill="var(--neko-fur)" stroke="var(--neko-line)" strokeWidth="2" />

      {/* ears */}
      <path d="M26 44 L 24 12 L 50 30 Z" fill="var(--neko-fur)" stroke="var(--neko-line)" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M30 38 L 29 19 L 44 30 Z" fill="var(--neko-pink)" />
      <path d="M90 44 L 92 12 L 66 30 Z" fill="var(--neko-fur)" stroke="var(--neko-line)" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M86 38 L 87 19 L 72 30 Z" fill="var(--neko-pink)" />

      {/* head, with a calico patch */}
      <ellipse cx="58" cy="52" rx="36" ry="30" fill="var(--neko-fur)" stroke="var(--neko-line)" strokeWidth="2.5" />
      <path d="M70 24 C 82 26, 90 34, 92 44 C 84 42, 76 36, 70 24 Z" fill="var(--neko-patch)" />
      <path d="M30 30 C 36 26, 42 25, 46 26 C 42 32, 36 34, 30 30 Z" fill="var(--neko-dark)" />

      {/* face */}
      {mood === "fed" && (
        <g className="neko-eyes" fill="none" stroke="var(--neko-line)" strokeWidth="2.5" strokeLinecap="round">
          <path d="M38 52 Q 44 45 50 52" />
          <path d="M66 52 Q 72 45 78 52" />
        </g>
      )}
      {mood === "hungry" && (
        <g className="neko-eyes">
          <circle cx="44" cy="50" r="5" fill="var(--neko-line)" />
          <circle cx="72" cy="50" r="5" fill="var(--neko-line)" />
          <circle cx="45.5" cy="48.5" r="1.6" fill="var(--neko-fur)" />
          <circle cx="73.5" cy="48.5" r="1.6" fill="var(--neko-fur)" />
          <path d="M96 40 C 99 46, 100 50, 97 52 C 94 50, 94 46, 96 40 Z" fill="var(--neko-sweat)" />
        </g>
      )}
      {mood === "waiting" && (
        <g className="neko-eyes" fill="none" stroke="var(--neko-line)" strokeWidth="2.5" strokeLinecap="round">
          <path d="M38 50 Q 44 55 50 50" />
          <path d="M66 50 Q 72 55 78 50" />
        </g>
      )}
      <ellipse cx="36" cy="60" rx="6" ry="3.5" fill="var(--neko-pink)" opacity="0.7" />
      <ellipse cx="80" cy="60" rx="6" ry="3.5" fill="var(--neko-pink)" opacity="0.7" />
      <path d="M55 58 L 61 58 L 58 62 Z" fill="var(--neko-pink)" stroke="var(--neko-line)" strokeWidth="1" />
      {mood === "hungry" ? (
        <path d="M52 68 Q 58 64 64 68" fill="none" stroke="var(--neko-line)" strokeWidth="2" strokeLinecap="round" />
      ) : (
        <path d="M51 64 Q 54.5 68 58 64 Q 61.5 68 65 64" fill="none" stroke="var(--neko-line)" strokeWidth="2" strokeLinecap="round" />
      )}
      <g stroke="var(--neko-line)" strokeWidth="1.5" strokeLinecap="round">
        <line x1="20" y1="56" x2="34" y2="59" />
        <line x1="20" y1="64" x2="34" y2="63" />
        <line x1="82" y1="59" x2="96" y2="56" />
        <line x1="82" y1="63" x2="96" y2="64" />
      </g>

      {/* red collar and golden bell */}
      <path d="M30 76 Q 58 90 86 76" fill="none" stroke="var(--neko-red)" strokeWidth="7" strokeLinecap="round" />
      <circle cx="58" cy="86" r="7" fill="var(--neko-gold)" stroke="var(--neko-line)" strokeWidth="2" />
      <line x1="58" y1="87" x2="58" y2="92" stroke="var(--neko-line)" strokeWidth="1.5" />

      {mood === "waiting" && (
        <text className="neko-zzz" x="92" y="20" fontSize="14" fill="var(--muted)" fontFamily="var(--font-dot), monospace">
          z z
        </text>
      )}
    </svg>
  );
}
