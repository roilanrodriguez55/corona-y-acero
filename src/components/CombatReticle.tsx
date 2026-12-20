import type { AttackDirection, CombatState, UnitClassId, WeaponKind } from '../../shared/types';
import { WEAPON_SPECS } from '../../shared/types';

interface CombatReticleProps {
  attackDir: AttackDirection;
  blockDir: AttackDirection;
  incomingDir: AttackDirection | null;
  incomingUrgency: number;
  combatState: CombatState;
  localChargeRatio: number;
  weapon: WeaponKind;
  classId: UnitClassId;
  arrows: number;
  bowZooming: boolean;
  couchedReady: boolean;
  riposteReady: boolean;
  feedback: { text: string; kind: 'hit' | 'parry' | 'chamber' | 'kick' | 'speed'; age: number } | null;
}

const DIR_LABELS: Record<AttackDirection, string> = {
  up: 'Alto',
  down: 'Estocada',
  left: 'Izquierda',
  right: 'Derecha',
};

export function CombatReticle({
  attackDir,
  blockDir,
  incomingDir,
  incomingUrgency,
  combatState,
  localChargeRatio,
  weapon,
  classId,
  arrows,
  bowZooming,
  couchedReady,
  riposteReady,
  feedback,
}: CombatReticleProps) {
  const isBlocking = combatState === 'block';
  const isWindup = combatState === 'windup' || localChargeRatio > 0.02;
  const activeDir = isBlocking ? blockDir : attackDir;
  const spec = WEAPON_SPECS[weapon];
  const chargeRatio = Math.max(0, Math.min(1, localChargeRatio));

  // Dedicated dynamic archery sight when holding a bow
  if (spec.isRanged) {
    const spread = 24 - chargeRatio * 16;
    const fullDraw = chargeRatio >= 0.85;
    const tickColor = arrows <= 0 ? '#f87171' : fullDraw ? '#bef264' : bowZooming ? '#fde68a' : '#f3efe6';

    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center">
        <div className="relative h-28 w-28">
          <svg viewBox="0 0 120 120" className="h-full w-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
            {isWindup && (
              <circle
                cx="60"
                cy="60"
                r="22"
                fill="none"
                stroke={fullDraw ? '#bef264' : '#e7b85d'}
                strokeWidth="2.2"
                strokeDasharray={`${chargeRatio * 138.2} 138.2`}
                transform="rotate(-90 60 60)"
              />
            )}
            <circle cx="60" cy="60" r={bowZooming ? 1.8 : 2.3} fill={tickColor} />
            {/* 4 converging sight ticks */}
            <line x1="60" y1={60 - spread - 9} x2="60" y2={60 - spread} stroke={tickColor} strokeWidth="2" strokeLinecap="round" />
            <line x1="60" y1={60 + spread} x2="60" y2={60 + spread + 9} stroke={tickColor} strokeWidth="2" strokeLinecap="round" />
            <line x1={60 - spread - 9} y1="60" x2={60 - spread} y2="60" stroke={tickColor} strokeWidth="2" strokeLinecap="round" />
            <line x1={60 + spread} y1="60" x2={60 + spread + 9} y2="60" stroke={tickColor} strokeWidth="2" strokeLinecap="round" />
          </svg>

          <div className="mt-0.5 text-center text-[11px] font-medium tracking-wide drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
            {arrows <= 0 ? (
              <span className="text-[#fca5a5]">Sin flechas · Pulsa Q</span>
            ) : isWindup ? (
              <span style={{ color: fullDraw ? '#bef264' : '#fde68a' }}>
                {fullDraw ? 'Tensión máxima' : 'Tensando arco'}
              </span>
            ) : bowZooming ? (
              <span className="text-[#fde68a]">Puntería · {arrows}</span>
            ) : (
              <span className="text-[#f3efe6]/75">Clic der. · Zoom</span>
            )}
          </div>

          {incomingDir && (
            <div className="absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-semibold text-[#fbbf24] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
              Ataque · {DIR_LABELS[incomingDir]}
            </div>
          )}

          {feedback && (
            <div
              className="absolute -bottom-10 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs font-semibold tracking-wide drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]"
              style={{
                opacity: Math.max(0, 1 - feedback.age / 0.95),
                transform: `translate(-50%, ${-feedback.age * 16}px)`,
                color: feedback.kind === 'speed' ? '#bef264' : feedback.kind === 'kick' ? '#fdba74' : '#fca5a5',
              }}
            >
              {feedback.text}
            </div>
          )}
        </div>
      </div>
    );
  }

  const arrowColor = (dir: AttackDirection) => {
    if (incomingDir === dir && incomingUrgency > 0) {
      return incomingUrgency > 0.8 ? '#f87171' : '#fbbf24';
    }
    if (activeDir === dir) {
      if (isBlocking) return '#93c5fd';
      if (isWindup) return '#e7b85d';
      if (couchedReady || riposteReady) return '#fde047';
      return '#f3efe6';
    }
    return 'rgba(243, 239, 230, 0.24)';
  };

  const arrowOpacity = (dir: AttackDirection) => {
    if (incomingDir === dir) return 1;
    if (activeDir === dir) return 0.96;
    return 0.42;
  };

  const isSpearBracing = isBlocking && weapon === 'spear' && classId === 'spearman';

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center">
      <div className="relative h-28 w-28">
        {/* 4-Way Mount & Blade Directional Chevrons */}
        <svg viewBox="0 0 120 120" className="h-full w-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
          {/* Charge ring during windup */}
          {isWindup && (
            <circle
              cx="60"
              cy="60"
              r="20"
              fill="none"
              stroke={riposteReady ? '#fde047' : '#e7b85d'}
              strokeWidth="2.5"
              strokeDasharray={`${chargeRatio * 125.6} 125.6`}
              transform="rotate(-90 60 60)"
            />
          )}

          {/* Center dot */}
          <circle
            cx="60"
            cy="60"
            r={couchedReady ? 3.5 : 2.1}
            fill={isBlocking ? '#93c5fd' : couchedReady || riposteReady ? '#fde047' : '#f3efe6'}
          />

          {/* UP */}
          <path
            d="M46 28 L60 12 L74 28 L66 28 L60 21 L54 28 Z"
            fill={arrowColor('up')}
            opacity={arrowOpacity('up')}
          />
          {/* DOWN */}
          <path
            d="M46 92 L60 108 L74 92 L66 92 L60 99 L54 92 Z"
            fill={arrowColor('down')}
            opacity={arrowOpacity('down')}
          />
          {/* LEFT */}
          <path
            d="M28 46 L12 60 L28 74 L28 66 L21 60 L28 54 Z"
            fill={arrowColor('left')}
            opacity={arrowOpacity('left')}
          />
          {/* RIGHT */}
          <path
            d="M92 46 L108 60 L92 74 L92 66 L99 60 L92 54 Z"
            fill={arrowColor('right')}
            opacity={arrowOpacity('right')}
          />
        </svg>

        {/* Active direction / unit-state caption */}
        <div className="mt-0.5 whitespace-nowrap text-center text-[11px] font-medium tracking-wide drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
          {couchedReady ? (
            <span className="text-[#fde047]">Lanza en ristre</span>
          ) : isSpearBracing ? (
            <span className="text-[#93c5fd]">Pica antijinete</span>
          ) : isBlocking ? (
            <span className="text-[#93c5fd]">Guardia · {DIR_LABELS[blockDir]}</span>
          ) : isWindup ? (
            <span className="text-[#e7b85d]">Carga · {DIR_LABELS[attackDir]}</span>
          ) : riposteReady ? (
            <span className="text-[#fde047]">Contraataque listo</span>
          ) : (
            <span className="text-[#f3efe6]/80">{DIR_LABELS[attackDir]}</span>
          )}
        </div>

        {/* Incoming warning label */}
        {incomingDir && (
          <div className="absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-semibold text-[#fbbf24] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
            Ataque · {DIR_LABELS[incomingDir]}
          </div>
        )}

        {/* Combat feedback (hit / chamber / parry / speed bonus / unit callout) */}
        {feedback && (
          <div
            className="absolute -bottom-10 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs font-semibold tracking-wide drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]"
            style={{
              opacity: Math.max(0, 1 - feedback.age / 0.95),
              transform: `translate(-50%, ${-feedback.age * 16}px)`,
              color:
                feedback.kind === 'chamber'
                  ? '#fcd34d'
                  : feedback.kind === 'parry'
                  ? '#93c5fd'
                  : feedback.kind === 'kick'
                  ? '#fdba74'
                  : feedback.kind === 'speed'
                  ? '#fde68a'
                  : '#fca5a5',
            }}
          >
            {feedback.text}
          </div>
        )}
      </div>
    </div>
  );
}
