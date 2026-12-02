import React from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, CheckCircle2, Coins, Crown, Gem, Gift, Lock, Skull, Swords, X } from 'lucide-react';
import { BOSS_DEFS, getBossUnlockProgress, isBossUnlocked } from '../game/bosses';
import { getWorldById } from '../game/worlds';
import { BossId, SaveData } from '../game/types';

interface BossSelectModalProps {
  saveData: SaveData;
  onSelectBoss: (bossId: BossId) => void;
  onClose: () => void;
}

export const BossSelectModal: React.FC<BossSelectModalProps> = ({
  saveData,
  onSelectBoss,
  onClose,
}) => {
  const defeatedCount = saveData.defeatedBossIds.length;

  return (
    <div className="fixed inset-0 z-50 safe-area-screen flex items-center justify-center bg-[#04070e]/92">
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-full max-w-5xl h-full max-h-[94%] sm:max-h-[650px] flex flex-col bg-[#081020] border border-rose-500/45 rounded-2xl p-3.5 sm:p-5 shadow-[0_0_55px_rgba(244,63,94,0.2)] overflow-hidden"
      >
        {/* Header */}
        <div className="relative z-20 flex items-center justify-between gap-3 pb-3 border-b border-rose-500/20 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label="Back from boss arenas"
              className="flex items-center gap-1 min-h-[40px] px-2.5 rounded-lg bg-[#0d1930] border border-slate-700 text-slate-200 hover:border-rose-400 hover:text-white active:scale-95 text-xs font-display font-semibold cursor-pointer shrink-0 touch-manipulation"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>BACK</span>
            </button>
            <Skull className="w-5 h-5 text-rose-400 shrink-0 hidden sm:block" />
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base sm:text-xl text-slate-100 tracking-wide truncate">
                10 WORLD BOSS ARENAS
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate">
                Complete each World&apos;s sectors to challenge its guardian and win unique suit gear ({defeatedCount}/{BOSS_DEFS.length} defeated)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Close boss arenas"
            className="relative z-20 flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#0e1c36] hover:bg-rose-500/25 border border-slate-600/80 hover:border-rose-400 text-slate-100 hover:text-white active:scale-90 transition-all cursor-pointer shrink-0 touch-manipulation shadow-[0_2px_12px_rgba(0,0,0,0.45)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Boss Cards */}
        <div className="flex-1 min-h-0 scroll-area pr-1.5 pb-2 mt-3">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 content-start">
          {BOSS_DEFS.map((boss) => {
            const unlocked = isBossUnlocked(saveData, boss);
            const stat = saveData.bossStats[boss.id];
            const defeated = Boolean(stat?.defeated || saveData.defeatedBossIds.includes(boss.id));
            const world = getWorldById(boss.worldId);
            const progress = getBossUnlockProgress(saveData, boss);
            const isFinalBoss = boss.maxPhases >= 3;
            const bossCode = String(boss.number).padStart(2, '0');
            const progressPct = Math.round((progress.completed / Math.max(1, progress.required)) * 100);

            return (
              <div
                key={boss.id}
                className={`flex flex-col justify-between rounded-xl p-4 border transition-colors ${
                  !unlocked
                    ? 'bg-[#070d1a] border-slate-800/80 opacity-85'
                    : isFinalBoss
                      ? 'bg-[#120d26] border-amber-400/60 hover:border-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.12)]'
                      : defeated
                        ? 'bg-[#0b1829] border-emerald-500/45'
                        : 'bg-[#0d1529] border-rose-500/45 hover:border-rose-400/80'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-mono-num text-[11px] font-bold ${isFinalBoss ? 'text-amber-300' : 'text-rose-300'}`}>
                      BOSS {bossCode} · W{String(boss.worldNumber).padStart(2, '0')} · {boss.difficulty.toUpperCase()}
                    </span>
                    {defeated ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : !unlocked ? (
                      <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                    ) : isFinalBoss ? (
                      <Crown className="w-4 h-4 text-amber-300 shrink-0" />
                    ) : null}
                  </div>

                  <div className={`text-[11px] font-semibold mt-0.5 ${world.uiTextClass}`}>
                    {world.name}
                  </div>

                  <h3 className="font-display font-bold text-lg text-slate-100 mt-0.5">
                    {boss.name}
                  </h3>
                  <div className="text-xs font-medium text-cyan-300">{boss.title}</div>

                  <p className="text-xs text-slate-300 leading-relaxed mt-2">
                    {boss.description}
                  </p>
                </div>

                <div className="mt-3.5 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2 text-xs bg-[#081020] border border-slate-800 rounded-lg p-2">
                    <div>
                      <div className="text-[10px] text-slate-400">Hull HP</div>
                      <div className="font-mono-num font-bold text-rose-300">
                        {boss.maxHp} ({boss.maxPhases}P)
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">
                        {stat?.bestTime ? 'Best Clear' : 'Nodes'}
                      </div>
                      <div className="font-mono-num font-bold text-cyan-200">
                        {stat?.bestTime ? `${stat.bestTime.toFixed(1)}s` : `${boss.nodes.length} Active`}
                      </div>
                    </div>
                  </div>

                  {/* Unique Boss Victory Reward */}
                  <div className="flex items-center gap-1.5 text-[11px] bg-[#0a1428] border border-cyan-500/25 rounded-lg px-2.5 py-1.5 text-cyan-200">
                    <Gift className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span className="truncate font-medium">
                      Reward: {boss.uniqueRewardName}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2.5 font-mono-num font-bold">
                      <span className="flex items-center gap-1 text-amber-300">
                        <Coins className="w-3.5 h-3.5 text-amber-400" />
                        +{boss.rewardCoins}
                        {!defeated ? ` (+${boss.firstClearBonusCoins})` : ''}
                      </span>
                      <span className="flex items-center gap-1 text-sky-200">
                        <Gem className="w-3.5 h-3.5 text-sky-400" />
                        +{boss.rewardCrystals}
                      </span>
                    </div>
                  </div>

                  {!unlocked && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-amber-300/90 font-medium">
                        <span>{boss.unlockRequirementText}</span>
                        <span className="font-mono-num">
                          {progress.completed}/{progress.required}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-amber-400/80 transition-all"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={!unlocked}
                    onClick={() => onSelectBoss(boss.id)}
                    className={`w-full flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl font-display font-bold text-xs sm:text-sm tracking-wide transition-colors whitespace-nowrap ${
                      !unlocked
                        ? 'bg-slate-800 border border-slate-700 text-slate-500 cursor-not-allowed'
                        : defeated
                          ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/60 text-emerald-200 cursor-pointer'
                          : isFinalBoss
                            ? 'bg-gradient-to-r from-amber-400 via-rose-500 to-cyan-400 hover:brightness-110 text-slate-950 shadow-[0_0_24px_rgba(251,191,36,0.35)] cursor-pointer'
                            : 'bg-gradient-to-r from-rose-500 to-amber-500 hover:from-rose-400 hover:to-amber-400 text-slate-950 shadow-[0_0_22px_rgba(244,63,94,0.3)] cursor-pointer'
                    }`}
                  >
                    <Swords className="w-4 h-4" />
                    <span>
                      {!unlocked
                        ? 'LOCKED'
                        : defeated
                          ? 'REMATCH BOSS'
                          : isFinalBoss
                            ? 'CHALLENGE FINAL BOSS'
                            : 'FIGHT BOSS'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
          </div>
        </div>
      </motion.div>
    </div>
  );
};
