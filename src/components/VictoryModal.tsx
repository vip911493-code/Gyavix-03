import React from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  Coins,
  Crown,
  Gem,
  Gift,
  Home,
  RotateCcw,
  ShoppingBag,
  Star,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { POWER_DEFS } from '../game/economy';
import { VictorySummary } from '../game/types';

export interface MultiplayerVictoryInfo {
  roomCode: string;
  peerName: string | null;
  peerFinished: boolean;
  peerFinishTime: number | null;
  isFirstFinisher: boolean | null;
  onReturnToRoom: () => void;
  onLeaveRoom: () => void;
}

interface VictoryModalProps {
  summary: VictorySummary;
  hasNextLevel: boolean;
  multiplayerInfo?: MultiplayerVictoryInfo | null;
  onNextLevel: () => void;
  onReplay: () => void;
  onOpenShop: () => void;
  onOpenRewards: () => void;
  onMainMenu: () => void;
}

export const VictoryModal: React.FC<VictoryModalProps> = ({
  summary,
  hasNextLevel,
  multiplayerInfo,
  onNextLevel,
  onReplay,
  onOpenShop,
  onOpenRewards,
  onMainMenu,
}) => {
  const isBossArena = Boolean(summary.isBossArena);
  const isCoop = Boolean(summary.isCoop);
  const isFinalWorldBoss = Boolean(isBossArena && summary.bossId === 'boss-celestial-omega');
  const isFinale = Boolean(summary.isCampaignFinale);
  const code = String(
    isBossArena ? Math.max(1, summary.levelNumber - 100) : summary.levelNumber,
  ).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-40 safe-area-screen flex items-center justify-center bg-[#04070e]/90">
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className={`relative w-full max-w-lg max-h-[94%] flex flex-col bg-[#081020] rounded-2xl p-4 sm:p-6 overflow-hidden border ${
          isFinale || isFinalWorldBoss
            ? 'border-amber-400/75 shadow-[0_0_65px_rgba(251,191,36,0.28)]'
            : 'border-emerald-400/50 shadow-[0_0_50px_rgba(16,185,129,0.2)]'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onMainMenu();
          }}
          aria-label="Close victory screen"
          className="absolute top-3.5 right-3.5 z-20 flex items-center justify-center w-10 h-10 rounded-full bg-[#0e1c36] hover:bg-rose-500/25 border border-slate-600/80 hover:border-rose-400 text-slate-100 hover:text-white active:scale-90 transition-all cursor-pointer touch-manipulation shadow-[0_2px_12px_rgba(0,0,0,0.45)]"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex-1 min-h-0 scroll-area pr-1.5">
        <div className="px-10 text-center">
          {(isFinale || isFinalWorldBoss) && (
            <motion.div
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="mx-auto mb-2.5 w-12 h-12 rounded-2xl bg-amber-500/18 border border-amber-400/60 flex items-center justify-center shadow-[0_0_24px_rgba(251,191,36,0.35)]"
            >
              <Crown className="w-6 h-6 text-amber-300" />
            </motion.div>
          )}
          <div
            className={`text-xs font-display font-semibold tracking-wider ${
              isFinale || isFinalWorldBoss
                ? 'text-amber-300'
                : isBossArena
                  ? 'text-rose-400'
                  : 'text-emerald-400'
            }`}
          >
            {isCoop
              ? `CO-OP MISSION ${code} CLEARED · ${summary.levelName.toUpperCase()}`
              : isFinale
                ? `SECTOR ${code} · FINAL BOSS ${summary.bossName ?? 'AETHERION INFINITY'} VANQUISHED`
                : isFinalWorldBoss
                  ? `WORLD BOSS 10 · ${summary.bossName ?? 'AETHERION OMEGA'} SHATTERED`
                  : isBossArena
                    ? `BOSS ARENA ${code} · ${summary.bossName ?? summary.levelName.toUpperCase()}`
                    : `SECTOR ${code} CLEARED · ${summary.levelName.toUpperCase()}`}
          </div>
          <h2 className="font-display font-bold text-2xl sm:text-3xl text-slate-100 mt-1 tracking-wide">
            {isCoop
              ? 'MISSION COMPLETE TOGETHER'
              : isFinale
                ? 'BEYOND GRAVITY CONQUERED'
                : isFinalWorldBoss
                  ? 'ULTIMATE BOSS DEFEATED'
                  : isBossArena
                    ? 'BOSS DEFEATED'
                    : hasNextLevel
                      ? 'SECTOR COMPLETE'
                      : 'CAMPAIGN COMPLETE'}
          </h2>
          {isCoop && (
            <p className="text-xs text-emerald-200/95 mt-1.5">
              Cleared with {summary.coopPartnerName ?? 'your teammate'} — both pilots reached the portal and received rewards!
            </p>
          )}
          {isFinale && (
            <p className="text-xs text-cyan-200/90 mt-1.5">
              All 100 Sectors Mastered — You shattered {summary.bossName ?? 'Aetherion Infinity'} and conquered Beyond Gravity!
            </p>
          )}
          {isFinalWorldBoss && (
            <p className="text-xs text-amber-200/95 mt-1.5">
              You survived all 3 Cosmic Phases and defeated the Ultimate World 10 Guardian!
            </p>
          )}
          {!isFinale && summary.isMidMilestone && (
            <p className="text-xs text-amber-200/90 mt-1.5">
              Omega Apex defeated — Sectors 51–100 Advanced Worlds await!
            </p>
          )}

          {/* Star Rating */}
          <div className="flex items-center justify-center gap-3 mt-3">
            {[1, 2, 3].map((idx) => (
              <motion.div
                key={idx}
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.08 * idx, duration: 0.25 }}
              >
                <Star
                  className={`w-8 h-8 sm:w-9 sm:h-9 ${
                    idx <= summary.stars
                      ? 'text-amber-400 fill-amber-400 drop-shadow-[0_0_14px_rgba(251,191,36,0.55)]'
                      : 'text-slate-700'
                  }`}
                />
              </motion.div>
            ))}
          </div>
        </div>

        {/* Crystal & Coin Highlights */}
        <div className="grid grid-cols-3 gap-2.5 mt-4">
          <div className="bg-[#0d172b] border border-sky-500/25 rounded-xl p-2.5 text-center">
            <div className="flex items-center justify-center gap-1 text-[11px] text-slate-400">
              <Gem className="w-3.5 h-3.5 text-sky-400" />
              <span>Crystals</span>
            </div>
            <div className="font-mono-num text-base sm:text-lg font-bold text-slate-100 mt-0.5">
              {summary.crystalsCollected}/{summary.totalCrystals}
            </div>
            {summary.crystalsEarned > 0 && (
              <div className="font-mono-num text-[11px] font-semibold text-sky-300">
                +{summary.crystalsEarned} Wallet
              </div>
            )}
          </div>

          <div className="bg-[#0d172b] border border-yellow-500/25 rounded-xl p-2.5 text-center">
            <div className="flex items-center justify-center gap-1 text-[11px] text-slate-400">
              <Coins className="w-3.5 h-3.5 text-yellow-300" />
              <span>Gold Coins</span>
            </div>
            <div className="font-mono-num text-base sm:text-lg font-bold text-yellow-200 mt-0.5">
              {summary.coinsCollected}/{summary.totalCoins}
            </div>
          </div>

          <div className="bg-[#0d172b] border border-amber-500/35 rounded-xl p-2.5 text-center">
            <div className="flex items-center justify-center gap-1 text-[11px] text-slate-400">
              <Coins className="w-3.5 h-3.5 text-amber-400" />
              <span>Earned</span>
            </div>
            <div className="font-mono-num text-base sm:text-lg font-bold text-amber-300 mt-0.5">
              +{summary.coinsEarned}
            </div>
          </div>
        </div>

        {/* Economy & Score Breakdown */}
        <div className="mt-3.5 pt-3.5 border-t border-slate-800 space-y-1.5 text-xs sm:text-sm">
          {summary.firstClearBonusCoins > 0 && (
            <div className="flex justify-between text-slate-300">
              <span>{summary.isBoss ? 'First Boss Defeat Bonus' : 'First-Clear Sector Bonus'}</span>
              <span className="font-mono-num font-semibold text-amber-300">
                +{summary.firstClearBonusCoins} Coins
              </span>
            </div>
          )}
          {summary.collectibleCoinsEarned > 0 && (
            <div className="flex justify-between text-slate-300">
              <span>New Gold Coins Collected</span>
              <span className="font-mono-num font-semibold text-yellow-300">
                +{summary.collectibleCoinsEarned} Coins
              </span>
            </div>
          )}
          <div className="flex justify-between text-slate-400">
            <span>{summary.isBoss ? 'Boss Victory Bounty' : 'Completion & Star Reward'}</span>
            <span className="font-mono-num text-amber-200">
              +{summary.completionCoinsEarned} Coins
            </span>
          </div>

          <div className="flex justify-between text-slate-400 pt-1 border-t border-slate-800/70">
            <span>Clear Time ({summary.elapsedTime.toFixed(1)}s) · Speed Bonus</span>
            <span className="font-mono-num text-emerald-300">+{summary.timeBonus}</span>
          </div>
          {summary.noDeathBonus > 0 && (
            <div className="flex justify-between text-slate-400">
              <span>Zero Respawns Bonus</span>
              <span className="font-mono-num text-cyan-300">+{summary.noDeathBonus}</span>
            </div>
          )}
          <div className="flex justify-between pt-2 border-t border-slate-800 text-base font-display font-bold text-slate-100">
            <span>
              Total Score {summary.isNewBest ? '· NEW BEST' : ''}
            </span>
            <span className="font-mono-num text-cyan-300">
              {summary.totalScore.toLocaleString()}
            </span>
          </div>
        </div>

        {summary.duplicateRewardsPrevented && (
          <div className="mt-2.5 text-[11px] text-slate-400 text-center">
            Previously claimed first-clear or world collectibles were already credited.
          </div>
        )}

        {summary.bossRewardTitle && (
          <div className="mt-3 rounded-xl bg-emerald-500/12 border border-emerald-400/55 p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-display font-bold text-emerald-300">
              <Gift className="w-4 h-4 text-emerald-300 shrink-0" />
              <span>UNIQUE BOSS REWARD</span>
            </div>
            <div className="text-xs text-emerald-100">{summary.bossRewardTitle}</div>
          </div>
        )}

        {summary.legendaryRewardTitle && (
          <div className="mt-3 rounded-xl bg-amber-500/15 border border-amber-400/65 p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-display font-bold text-amber-300">
              <Crown className="w-4 h-4 text-amber-300 shrink-0" />
              <span>LEGENDARY REWARD UNLOCKED</span>
            </div>
            <div className="text-xs text-amber-100">{summary.legendaryRewardTitle}</div>
          </div>
        )}

        {summary.milestoneRewardText && (
          <div className="mt-3 rounded-xl bg-violet-500/14 border border-violet-400/50 p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-display font-bold text-violet-300">
              <Crown className="w-4 h-4 text-violet-300 shrink-0" />
              <span>WORLD MILESTONE CLEARED</span>
            </div>
            <div className="text-xs text-slate-200">{summary.milestoneRewardText}</div>
          </div>
        )}

        {summary.newlyUnlockedPowers.length > 0 && (
          <div className="mt-3 rounded-xl bg-cyan-500/12 border border-cyan-400/50 p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-display font-bold text-cyan-300">
              <Zap className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>SPECIAL POWER UNLOCKED</span>
            </div>
            {summary.newlyUnlockedPowers.map((pid) => {
              const p = POWER_DEFS[pid];
              return (
                <div key={pid} className="text-xs text-slate-200">
                  <span className="font-semibold text-cyan-200">{p.name}</span> — {p.description}
                </div>
              );
            })}
          </div>
        )}

        {summary.newlyUnlockedAchievements > 0 && (
          <button
            type="button"
            onClick={onOpenRewards}
            className="w-full mt-3 flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/50 text-amber-200 font-display font-semibold text-xs transition-colors cursor-pointer"
          >
            <Award className="w-4 h-4 text-amber-400" />
            <span>
              {summary.newlyUnlockedAchievements} Achievement Reward
              {summary.newlyUnlockedAchievements > 1 ? 's' : ''} Ready — Claim Now
            </span>
          </button>
        )}

        {isCoop && (
          <div className="mt-3 rounded-xl bg-emerald-500/12 border border-emerald-400/55 p-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-display font-bold text-emerald-300">
              <span className="flex items-center gap-1.5">
                <Users className="w-4 h-4 shrink-0" />
                <span>CO-OP TEAMWORK SUMMARY</span>
              </span>
              <span className="text-emerald-200">BOTH PILOTS REWARDED</span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 text-center text-[11px]">
              <div className="rounded-lg bg-[#081224]/80 border border-emerald-500/25 py-1.5 px-2">
                <div className="text-slate-400">Partner</div>
                <div className="font-display font-bold text-slate-100 truncate">
                  {summary.coopPartnerName ?? multiplayerInfo?.peerName ?? 'Teammate'}
                </div>
              </div>
              <div className="rounded-lg bg-[#081224]/80 border border-emerald-500/25 py-1.5 px-2">
                <div className="text-slate-400">Sync Locks</div>
                <div className="font-mono-num font-bold text-cyan-300">
                  {summary.coopSyncGroupsDone ?? 0}
                </div>
              </div>
              <div className="rounded-lg bg-[#081224]/80 border border-emerald-500/25 py-1.5 px-2">
                <div className="text-slate-400">Revives</div>
                <div className="font-mono-num font-bold text-amber-300">
                  {summary.coopRevives ?? 0}
                </div>
              </div>
            </div>
          </div>
        )}

        {multiplayerInfo && !isCoop && (
          <div className="mt-3 rounded-xl bg-sky-500/12 border border-sky-400/50 p-3 space-y-1">
            <div className="flex items-center justify-between text-xs font-display font-bold text-sky-300">
              <span className="flex items-center gap-1.5">
                <Users className="w-4 h-4 shrink-0" />
                <span>ONLINE MATCH · ROOM {multiplayerInfo.roomCode}</span>
              </span>
              {multiplayerInfo.isFirstFinisher !== null && (
                <span className={multiplayerInfo.isFirstFinisher ? 'text-amber-300' : 'text-cyan-200'}>
                  {multiplayerInfo.isFirstFinisher ? '1ST TO PORTAL' : 'COMPLETED'}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-200">
              {multiplayerInfo.peerName
                ? multiplayerInfo.peerFinished
                  ? `${multiplayerInfo.peerName} finished in ${(multiplayerInfo.peerFinishTime ?? 0).toFixed(1)}s.`
                  : `${multiplayerInfo.peerName} is still traversing the chamber...`
                : 'Partner disconnected from room.'}
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap gap-2 mt-4">
          {multiplayerInfo ? (
            <>
              <button
                type="button"
                onClick={multiplayerInfo.onReturnToRoom}
                className="flex-1 min-w-[160px] flex items-center justify-center gap-2 min-h-[46px] py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.97] text-slate-950 font-display font-bold text-sm tracking-wide transition-all cursor-pointer whitespace-nowrap touch-manipulation"
              >
                <Users className="w-4 h-4" />
                <span>RETURN TO ROOM</span>
              </button>
              <button
                type="button"
                onClick={multiplayerInfo.onLeaveRoom}
                className="flex items-center justify-center gap-2 min-h-[46px] py-2.5 px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 active:scale-[0.97] border border-rose-400/50 text-rose-200 font-display font-semibold text-sm transition-all cursor-pointer whitespace-nowrap touch-manipulation"
              >
                <Home className="w-4 h-4" />
                <span>LEAVE ROOM</span>
              </button>
            </>
          ) : (
            <>
              {hasNextLevel && (
                <button
                  type="button"
                  onClick={onNextLevel}
                  className="flex-1 min-w-[140px] flex items-center justify-center gap-2 min-h-[46px] py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.97] text-slate-950 font-display font-bold text-sm tracking-wide transition-all cursor-pointer whitespace-nowrap touch-manipulation"
                >
                  <span>{summary.isBoss ? 'NEXT BOSS' : 'NEXT LEVEL'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onReplay}
                className="flex items-center justify-center gap-2 min-h-[46px] py-2.5 px-4 rounded-xl bg-[#0e1a30] hover:bg-[#142544] active:scale-[0.97] border border-slate-700 text-slate-100 font-display font-semibold text-sm transition-all cursor-pointer whitespace-nowrap touch-manipulation"
              >
                <RotateCcw className="w-4 h-4 text-cyan-300" />
                <span>REPLAY</span>
              </button>
              <button
                type="button"
                onClick={onOpenShop}
                className="flex items-center justify-center gap-2 min-h-[46px] py-2.5 px-4 rounded-xl bg-[#0e1a30] hover:bg-[#142544] active:scale-[0.97] border border-sky-500/40 text-sky-200 font-display font-semibold text-sm transition-all cursor-pointer whitespace-nowrap touch-manipulation"
              >
                <ShoppingBag className="w-4 h-4 text-sky-400" />
                <span>SHOP</span>
              </button>
              <button
                type="button"
                onClick={onMainMenu}
                aria-label="Main Menu"
                className="flex items-center justify-center gap-2 min-h-[46px] py-2.5 px-4 rounded-xl bg-transparent hover:bg-slate-900 active:scale-[0.97] border border-slate-800 text-slate-300 font-display font-semibold text-sm transition-all cursor-pointer whitespace-nowrap touch-manipulation"
              >
                <Home className="w-4 h-4" />
                <span>MENU</span>
              </button>
            </>
          )}
        </div>
        </div>
      </motion.div>
    </div>
  );
};
