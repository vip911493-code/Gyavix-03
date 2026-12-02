import React from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, Clock, Crosshair, FastForward, Gift, Heart, Shield, Skull, Sparkles } from 'lucide-react';
import { BOSS_DEFS } from '../game/bosses';
import { ViewportState } from '../game/fullscreen';
import { BossHudSnapshot } from '../game/types';

interface BossHudOverlayProps {
  boss: BossHudSnapshot | null;
  playerHp: number;
  playerMaxHp: number;
  shieldActive: boolean;
  timeFrozen: boolean;
  viewport: ViewportState;
  onSkipIntro: () => void;
}

export const BossHudOverlay: React.FC<BossHudOverlayProps> = ({
  boss,
  playerHp,
  playerMaxHp,
  shieldActive,
  timeFrozen,
  viewport,
  onSkipIntro,
}) => {
  if (!boss) return null;

  const hpPct = Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100));
  const playerPct = Math.max(0, Math.min(100, (playerHp / Math.max(1, playerMaxHp)) * 100));
  const isCompact = viewport.isCompactLandscape || viewport.height <= 460;
  const bossDef = BOSS_DEFS.find((b) => b.id === boss.id);
  const phaseLabel =
    boss.phase === 3 ? 'PHASE III' : boss.phase === 2 ? 'PHASE II' : 'PHASE I';

  return (
    <>
      {/* Top-center Boss Health Bar, Player Health Bar & Battle Instructions */}
      {!boss.introActive && !boss.defeated && (
        <div
          className={`fixed ${
            isCompact ? 'top-11' : 'top-14 sm:top-16'
          } left-1/2 -translate-x-1/2 z-20 pointer-events-none w-[min(470px,88vw)] flex flex-col items-center gap-1`}
        >
          <div className="w-full bg-[#081122]/92 border border-rose-500/45 rounded-xl px-3 py-1.5 sm:py-2 shadow-[0_4px_24px_rgba(244,63,94,0.22)]">
            <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs mb-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <Skull className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span className="font-mono-num text-[10px] font-bold text-cyan-300 shrink-0">
                  W{String(boss.worldNumber).padStart(2, '0')}
                </span>
                <span className="font-display font-bold text-slate-100 tracking-wider truncate">
                  {boss.name}
                </span>
                <span
                  className={`text-[10px] font-display font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                    boss.phase === 3
                      ? 'bg-amber-500/25 text-amber-200 border-amber-400/60'
                      : boss.phase === 2
                        ? 'bg-rose-500/25 text-rose-200 border-rose-400/50'
                        : 'bg-rose-500/18 text-rose-300 border-rose-500/35'
                  }`}
                >
                  {phaseLabel}
                </span>
              </div>

              <span className="font-mono-num font-bold text-rose-200 shrink-0">
                {Math.ceil(boss.hp)}/{boss.maxHp}
              </span>
            </div>

            {/* Boss HP Track with Phase Threshold Ticks */}
            <div className="relative w-full h-2.5 rounded-full bg-slate-900 border border-slate-700/80 overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  boss.phase === 3
                    ? 'bg-gradient-to-r from-amber-400 via-rose-500 to-fuchsia-400'
                    : boss.phase === 2
                      ? 'bg-gradient-to-r from-rose-500 via-amber-400 to-rose-400'
                      : 'bg-gradient-to-r from-rose-600 via-rose-500 to-cyan-400'
                }`}
                style={{ width: `${hpPct}%` }}
              />
              {boss.maxPhases >= 3 ? (
                <>
                  <span className="absolute inset-y-0 left-[34%] w-0.5 bg-slate-950/75" />
                  <span className="absolute inset-y-0 left-[67%] w-0.5 bg-slate-950/75" />
                </>
              ) : (
                <span className="absolute inset-y-0 left-1/2 w-0.5 bg-slate-950/75" />
              )}
            </div>

            {/* Player Health Bar + Quick Combat Tip */}
            <div className="mt-1.5 flex items-center justify-between gap-2.5 text-[10px] sm:text-[11px]">
              <div className="flex items-center gap-1.5 shrink-0">
                <Heart
                  className={`w-3 h-3 ${
                    playerHp <= 1 ? 'text-rose-400 animate-pulse' : 'text-emerald-400'
                  }`}
                />
                <span className="font-display font-bold text-slate-300">PLAYER HP</span>
                <div className="w-16 sm:w-20 h-1.5 rounded-full bg-slate-900 border border-slate-700 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      playerHp <= 1
                        ? 'bg-rose-500'
                        : playerHp === 2
                          ? 'bg-amber-400'
                          : 'bg-emerald-400'
                    }`}
                    style={{ width: `${playerPct}%` }}
                  />
                </div>
                <span className="font-mono-num font-bold text-emerald-200">
                  {playerHp}/{playerMaxHp}
                </span>
              </div>

              {!isCompact && (
                <div className="text-cyan-200/85 truncate text-right" title={boss.battleTip}>
                  {boss.battleTip}
                </div>
              )}
            </div>
          </div>

          {/* Attack Warning, Exposed Core Opening & Active Power Status */}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {boss.exposedRemaining > 0 && (
              <div className="flex items-center gap-1.5 px-3 py-0.5 sm:py-1 rounded-lg bg-amber-950/95 border border-amber-300/85 text-amber-200 shadow-[0_0_18px_rgba(251,191,36,0.45)]">
                <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0 animate-pulse" />
                <span className="font-display font-bold text-[10px] sm:text-xs tracking-wider uppercase">
                  CORE EXPOSED ({boss.exposedRemaining.toFixed(1)}s) · BLAST (Q) OR DASH!
                </span>
              </div>
            )}

            {boss.warningLabel && boss.exposedRemaining <= 0 && (
              <motion.div
                key={boss.warningLabel}
                initial={{ opacity: 0, y: -4, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                className="flex items-center gap-1.5 px-3 py-0.5 sm:py-1 rounded-lg bg-rose-950/95 border border-rose-400/80 text-rose-200 shadow-[0_0_20px_rgba(244,63,94,0.45)]"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="font-display font-bold text-[10px] sm:text-xs tracking-wider uppercase">
                  WARNING: {boss.warningLabel}
                </span>
              </motion.div>
            )}

            {boss.minionsActive > 0 && (
              <div className="flex items-center gap-1 px-2 py-0.5 sm:py-1 rounded-lg bg-sky-950/90 border border-sky-400/70 text-sky-200 text-[10px] sm:text-[11px] font-display font-bold">
                <Crosshair className="w-3 h-3 text-sky-400" />
                <span>{boss.minionsActive} DRONE{boss.minionsActive > 1 ? 'S' : ''}</span>
              </div>
            )}

            {shieldActive && (
              <div className="flex items-center gap-1 px-2.5 py-0.5 sm:py-1 rounded-lg bg-emerald-950/90 border border-emerald-400/70 text-emerald-200 text-[10px] sm:text-[11px] font-display font-bold">
                <Shield className="w-3 h-3 text-emerald-400" />
                <span>SHIELD</span>
              </div>
            )}

            {timeFrozen && (
              <div className="flex items-center gap-1 px-2.5 py-0.5 sm:py-1 rounded-lg bg-violet-950/90 border border-violet-400/70 text-violet-200 text-[10px] sm:text-[11px] font-display font-bold">
                <Clock className="w-3 h-3 text-violet-300" />
                <span>FROZEN</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Cinematic Skippable Boss Introduction Overlay */}
      {boss.introActive && (
        <div className="fixed inset-0 z-25 pointer-events-none flex items-center justify-center bg-[#040712]/50">
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto max-w-md w-[90vw] bg-[#081022]/95 border border-rose-500/60 rounded-2xl p-5 text-center shadow-[0_0_55px_rgba(244,63,94,0.32)]"
          >
            <div className="text-xs font-display font-bold text-rose-400 tracking-[0.18em] uppercase">
              WORLD {String(boss.worldNumber).padStart(2, '0')} BOSS · {boss.title}
            </div>
            <h2 className="font-display font-bold text-2xl sm:text-3xl text-slate-100 mt-1.5 tracking-wider">
              {boss.name}
            </h2>
            <p className="text-xs sm:text-sm text-cyan-200 mt-2 leading-relaxed">
              {boss.battleTip}
            </p>
            {bossDef && (
              <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500/12 border border-amber-400/45 text-[11px] font-semibold text-amber-200">
                <Gift className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>Reward: {bossDef.uniqueRewardName}</span>
              </div>
            )}
            <div className="mt-4">
              <button
                type="button"
                onClick={onSkipIntro}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/60 text-rose-100 font-display font-bold text-xs tracking-wider transition-colors cursor-pointer whitespace-nowrap"
              >
                <FastForward className="w-3.5 h-3.5" />
                <span>ENGAGE NOW ({boss.introRemaining.toFixed(1)}s)</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </>
  );
};
