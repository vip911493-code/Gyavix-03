import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Coins,
  Gem,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  RotateCcw,
  Shield,
  Timer,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { isFullscreenSupported, ViewportState } from '../game/fullscreen';
import { ConnectionStatus, RoomMode } from '../game/multiplayerTypes';
import { GravityDir, HudSnapshot } from '../game/types';

export interface HudMultiplayerInfo {
  roomCode: string;
  mode?: RoomMode;
  connectionStatus: ConnectionStatus;
  peerName: string | null;
  peerOnline: boolean;
  peerFinished: boolean;
  peerFinishTime: number | null;
  latencyMs: number | null;
  notice: string | null;
  peerReconnecting?: { name: string; remainingSeconds: number } | null;
  onCoopRevive?: () => void;
  onCoopStasisRequest?: () => void;
}

interface GameHudProps {
  hud: HudSnapshot;
  coins: number;
  audioEnabled: boolean;
  viewport: ViewportState;
  multiplayerInfo?: HudMultiplayerInfo | null;
  onPause: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
}

const GRAVITY_META: Record<
  GravityDir,
  { label: string; colorClass: string; Icon: React.FC<{ className?: string }> }
> = {
  down: { label: 'DOWN', colorClass: 'text-cyan-300', Icon: ArrowDown },
  up: { label: 'UP', colorClass: 'text-violet-300', Icon: ArrowUp },
  left: { label: 'LEFT', colorClass: 'text-sky-300', Icon: ArrowLeft },
  right: { label: 'RIGHT', colorClass: 'text-amber-300', Icon: ArrowRight },
};

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  coins,
  audioEnabled,
  viewport,
  multiplayerInfo,
  onPause,
  onRestart,
  onToggleMute,
  onToggleFullscreen,
}) => {
  const gMeta = GRAVITY_META[hud.gravity];
  const GravityIcon = gMeta.Icon;
  const levelCode = String(hud.levelNumber).padStart(2, '0');
  const fsSupported = isFullscreenSupported();

  const isCompact = viewport.isCompactLandscape;
  const btnSize = isCompact ? 'w-10 h-10' : 'w-11 h-11';
  const tm = hud.isCoop ? hud.coopTeammate : null;

  return (
    <>
      {/* Projected Co-op Teammate Directional / Status Marker */}
      {tm && (
        <div className="fixed inset-0 z-10 pointer-events-none overflow-hidden">
          <div
            className="absolute flex flex-col items-center gap-0.5 transition-transform duration-75"
            style={{
              left: `${(tm.screenX * 100).toFixed(2)}%`,
              top: `${(tm.screenY * 100).toFixed(2)}%`,
              transform: 'translate(-50%, -50%)',
            }}
          >
            <div
              className={`flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-display font-bold shadow-lg whitespace-nowrap ${
                tm.downed
                  ? 'bg-amber-500/90 border-amber-200 text-slate-950 animate-pulse'
                  : tm.atPortal
                    ? 'bg-emerald-500/85 border-emerald-200 text-slate-950'
                    : 'bg-[#071428]/90 border-cyan-400/70 text-cyan-100'
              }`}
            >
              {!tm.onScreen && (
                <span
                  aria-hidden="true"
                  className="inline-block text-[11px] leading-none"
                  style={{ transform: `rotate(${tm.edgeAngleRad}rad)` }}
                >
                  ▶
                </span>
              )}
              <span>{tm.name}</span>
              <span className="font-mono-num opacity-90">{Math.round(tm.distance)}m</span>
              {tm.downed && <span>· REVIVE</span>}
              {!tm.downed && tm.atPortal && <span>· PORTAL</span>}
            </div>
          </div>
        </div>
      )}

      <div className="fixed inset-x-0 top-0 z-20 safe-area-hud pointer-events-none flex flex-col gap-1.5">
      {/* Landscape HUD: Stats Top-Left, Buttons Top-Right */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        {/* Top-Left Telemetry Cluster */}
        <div
          className={`flex items-center gap-x-2 gap-y-1 bg-[#081122]/88 border border-cyan-500/35 rounded-xl px-2.5 ${
            isCompact ? 'py-1 text-xs' : 'py-1.5 sm:px-3.5 sm:py-2 text-xs sm:text-sm'
          } pointer-events-auto shadow-[0_4px_20px_rgba(6,182,212,0.12)] overflow-x-auto min-w-0 max-w-full`}
        >
          <div className="flex items-center gap-1.5 font-display font-bold text-slate-100 whitespace-nowrap">
            <span
              className={
                hud.boss
                  ? 'text-rose-400'
                  : hud.isCoop
                    ? 'text-emerald-400'
                    : 'text-cyan-400'
              }
            >
              {hud.boss && hud.levelNumber > 100
                ? `BOSS ${String(Math.max(1, hud.levelNumber - 100)).padStart(2, '0')}`
                : hud.isCoop
                  ? `CO-OP ${levelCode}`
                  : `SEC ${levelCode}`}
            </span>
            <span className="hidden md:inline text-slate-200">{hud.levelName}</span>
          </div>

          <span className="text-slate-700" aria-hidden="true">|</span>

          {/* Active Gravity Polarity */}
          <div
            className={`flex items-center gap-1 font-display font-bold whitespace-nowrap ${gMeta.colorClass}`}
          >
            <GravityIcon className="w-3.5 h-3.5" />
            <span>{gMeta.label}</span>
          </div>

          <span className="text-slate-700" aria-hidden="true">|</span>

          {/* Integrity Shields / Player Health */}
          <div
            className="flex items-center gap-1 whitespace-nowrap"
            aria-label={`Player health ${hud.shields} of ${hud.maxShields}`}
          >
            {Array.from({ length: hud.maxShields }).map((_, i) => (
              <Shield
                key={i}
                className={`w-3.5 h-3.5 ${
                  i < hud.shields
                    ? 'text-cyan-400 fill-cyan-400/35'
                    : 'text-slate-700'
                }`}
              />
            ))}
            {hud.boss && (
              <span className="font-mono-num text-[11px] font-bold text-emerald-300 ml-0.5">
                {hud.shields}/{hud.maxShields}
              </span>
            )}
          </div>

          <span className="text-slate-700" aria-hidden="true">|</span>

          {/* Crystal Counter */}
          <div
            className="flex items-center gap-1 whitespace-nowrap"
            title="Sector Energy Crystals"
          >
            <Gem className="w-3.5 h-3.5 text-sky-400" />
            <span className="font-mono-num font-bold text-slate-100">
              {hud.crystalsCollected}/{hud.totalCrystals}
            </span>
          </div>

          {hud.totalCoins > 0 && (
            <>
              <span className="text-slate-700" aria-hidden="true">|</span>
              <div
                className="flex items-center gap-1 whitespace-nowrap"
                title="Sector Gold Coins"
              >
                <Coins className="w-3.5 h-3.5 text-yellow-300" />
                <span className="font-mono-num font-bold text-yellow-200">
                  {hud.coinsCollected}/{hud.totalCoins}
                </span>
              </div>
            </>
          )}

          {hud.totalSwitches > 0 && (
            <>
              <span className="text-slate-700" aria-hidden="true">|</span>
              <div className="flex items-center gap-1 whitespace-nowrap">
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                <span className="font-mono-num font-bold text-slate-100">
                  {hud.switchesActive}/{hud.totalSwitches}
                </span>
              </div>
            </>
          )}

          {hud.isCoop && (hud.coopSyncGroupsTotal ?? 0) > 0 && (
            <>
              <span className="text-slate-700" aria-hidden="true">|</span>
              <div
                className="flex items-center gap-1 whitespace-nowrap text-emerald-300 font-display font-bold"
                title="Simultaneous Co-op Locks Completed"
              >
                <span>
                  SYNC {hud.coopSyncGroupsDone ?? 0}/{hud.coopSyncGroupsTotal}
                </span>
              </div>
            </>
          )}

          {/* Portal Status (campaign sectors) */}
          {(!hud.boss || hud.levelNumber <= 100) && (
            <>
              <span className="hidden sm:inline text-slate-700" aria-hidden="true">|</span>
              <div
                className={`hidden sm:flex items-center gap-1 font-display font-semibold whitespace-nowrap ${
                  hud.portalLocked ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {hud.portalLocked ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <Unlock className="w-3.5 h-3.5" />
                )}
                <span>{hud.portalLocked ? 'Locked' : 'Open'}</span>
              </div>
            </>
          )}

          {/* Score */}
          <span className="hidden md:inline text-slate-700" aria-hidden="true">|</span>
          <div className="hidden md:flex items-center gap-1 whitespace-nowrap">
            <span className="font-mono-num font-bold text-cyan-200">
              {String(hud.score).padStart(4, '0')}
            </span>
          </div>

          {/* Countdown Timer (for Time Challenge & timed extreme sectors) */}
          {hud.timeRemaining != null && (
            <>
              <span className="text-slate-700" aria-hidden="true">|</span>
              <div
                className={`flex items-center gap-1 font-mono-num font-bold whitespace-nowrap px-1.5 py-0.5 rounded-md border ${
                  hud.timeRemaining <= 8
                    ? 'bg-rose-500/20 border-rose-400/70 text-rose-300 animate-pulse'
                    : hud.timeRemaining <= 15
                      ? 'bg-amber-500/18 border-amber-400/60 text-amber-200'
                      : 'bg-cyan-500/12 border-cyan-400/40 text-cyan-200'
                }`}
                title="Remaining Sector Time"
              >
                <Timer className="w-3.5 h-3.5 shrink-0" />
                <span>{Math.max(0, hud.timeRemaining).toFixed(1)}s</span>
              </div>
            </>
          )}

          {/* Clock */}
          <span className="hidden lg:inline text-slate-700" aria-hidden="true">|</span>
          <span className="hidden lg:inline font-mono-num text-slate-300">
            {formatClock(hud.elapsedTime)}
          </span>

          {/* Persistent Total Coins Wallet (visible on all screen sizes) */}
          <span className="text-slate-700" aria-hidden="true">|</span>
          <div
            className="flex items-center gap-1 whitespace-nowrap"
            title="Total Coin Balance"
          >
            <Coins className="w-3.5 h-3.5 text-amber-400" />
            <span className="font-mono-num font-bold text-amber-300">
              {coins.toLocaleString()}
            </span>
          </div>
        </div>

        {/* Top-Right Action Buttons */}
        <div className="flex items-center gap-1 sm:gap-1.5 pointer-events-auto shrink-0">
          {fsSupported && (
            <button
              type="button"
              data-fullscreen-toggle="true"
              onClick={onToggleFullscreen}
              aria-label={viewport.isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className={`flex items-center justify-center ${btnSize} rounded-xl bg-[#081122]/88 border border-cyan-500/35 text-slate-200 hover:border-cyan-400 active:scale-95 transition-all cursor-pointer touch-manipulation`}
            >
              {viewport.isFullscreen ? (
                <Minimize2 className="w-4 h-4 text-cyan-300" />
              ) : (
                <Maximize2 className="w-4 h-4 text-cyan-300" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={audioEnabled ? 'Mute sound' : 'Unmute sound'}
            aria-pressed={!audioEnabled}
            className={`flex items-center justify-center ${btnSize} rounded-xl bg-[#081122]/88 border border-cyan-500/35 text-slate-200 hover:border-cyan-400 active:scale-95 transition-all cursor-pointer touch-manipulation`}
          >
            {audioEnabled ? (
              <Volume2 className="w-4 h-4 text-cyan-300" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-500" />
            )}
          </button>

          <button
            type="button"
            onClick={onRestart}
            aria-label="Restart sector"
            className={`flex items-center justify-center ${btnSize} rounded-xl bg-[#081122]/88 border border-cyan-500/35 text-slate-200 hover:border-amber-400 hover:text-amber-300 active:scale-95 transition-all cursor-pointer touch-manipulation`}
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onPause}
            aria-label="Pause game"
            className={`flex items-center justify-center gap-1.5 ${
              isCompact ? 'h-10 px-2.5' : 'h-11 px-3'
            } rounded-xl bg-[#0c1a34]/95 border border-cyan-400/50 text-slate-100 hover:border-cyan-300 active:scale-95 font-display font-semibold text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap touch-manipulation`}
          >
            <Pause className="w-4 h-4 text-cyan-300" />
            <span className="hidden sm:inline">PAUSE</span>
          </button>
        </div>
      </div>

      {/* Contextual Tutorial Guidance Banner */}
      {hud.activeCueTitle && (
        <div className="mx-auto max-w-md bg-[#081122]/92 border border-cyan-400/45 rounded-xl px-3.5 py-1.5 text-center shadow-lg">
          <div className="font-display font-bold text-xs sm:text-sm text-cyan-300">
            {hud.activeCueTitle}
          </div>
          {hud.activeCueSubtitle && (
            <div className="text-[11px] sm:text-xs text-slate-300 mt-0.5">
              {hud.activeCueSubtitle}
            </div>
          )}
        </div>
      )}

      {/* Portal Unlock Hint */}
      {!hud.activeCueTitle && hud.portalLocked && hud.portalStatusNote && (
        <div className="mx-auto bg-[#081122]/90 border border-rose-500/45 rounded-lg px-3 py-1 text-center text-[11px] sm:text-xs font-medium text-rose-200">
          {hud.portalStatusNote}
        </div>
      )}

      {/* Online Multiplayer Live Peer Status Strip */}
      {multiplayerInfo && (
        <div className="mx-auto flex flex-wrap items-center justify-center gap-2 bg-[#071124]/90 border border-sky-400/45 rounded-xl px-3 py-1 text-[11px] sm:text-xs text-slate-100 shadow-md">
          <span className="flex items-center gap-1.5 font-display font-bold text-sky-300">
            <span
              className={`w-2 h-2 rounded-full ${
                multiplayerInfo.connectionStatus === 'connected'
                  ? 'bg-emerald-400'
                  : multiplayerInfo.connectionStatus === 'reconnecting'
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-rose-400'
              }`}
            />
            <Users className="w-3.5 h-3.5" />
            <span>ROOM {multiplayerInfo.roomCode}</span>
            {multiplayerInfo.latencyMs !== null && (
              <span className="font-mono-num text-[10px] text-slate-400">
                ({multiplayerInfo.latencyMs}ms)
              </span>
            )}
          </span>

          <span className="text-slate-600" aria-hidden="true">|</span>

          {multiplayerInfo.peerReconnecting ? (
            <span className="text-amber-300 font-semibold animate-pulse">
              {multiplayerInfo.peerReconnecting.name} reconnecting ({multiplayerInfo.peerReconnecting.remainingSeconds}s)
            </span>
          ) : multiplayerInfo.peerName ? (
            <span className="flex items-center gap-1.5">
              <span className="text-slate-300">{multiplayerInfo.peerName}</span>
              {multiplayerInfo.peerFinished ? (
                <span className="font-semibold text-emerald-300">
                  Finished
                  {multiplayerInfo.peerFinishTime !== null
                    ? ` (${multiplayerInfo.peerFinishTime.toFixed(1)}s)`
                    : ''}
                </span>
              ) : (
                <span className={multiplayerInfo.peerOnline ? 'text-cyan-300' : 'text-rose-300'}>
                  {multiplayerInfo.peerOnline ? 'Online' : 'Offline'}
                </span>
              )}
            </span>
          ) : (
            <span className="text-amber-300">
              {multiplayerInfo.notice ?? 'Peer left the match'}
            </span>
          )}
        </div>
      )}

      {/* Co-op Mission Live Status Banner & Revive / Stasis Actions */}
      {hud.isCoop && (hud.coopStatusBanner || (hud.coopReviveProgress ?? 0) > 0 || hud.coopCanReviveTeammate || !hud.coopDowned) && (
        <div className="mx-auto flex flex-col items-center gap-1.5">
          {hud.coopStatusBanner && (
            <div
              className={`rounded-xl border px-3.5 py-1 text-center text-xs font-display font-semibold shadow-md ${
                hud.coopDowned || hud.coopTeammate?.downed
                  ? 'bg-amber-500/20 border-amber-400/75 text-amber-100'
                  : 'bg-[#071526]/92 border-emerald-400/55 text-emerald-100'
              }`}
            >
              {hud.coopStatusBanner}
            </div>
          )}

          {(hud.coopReviveProgress ?? 0) > 0 && (
            <div className="w-52 bg-[#081122]/95 border border-emerald-400/70 rounded-lg p-1.5 shadow-lg">
              <div className="flex justify-between text-[10px] font-display font-bold text-emerald-300 mb-1">
                <span>REVIVING TEAMMATE...</span>
                <span className="font-mono-num">
                  {Math.round((hud.coopReviveProgress ?? 0) * 100)}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-400 transition-all duration-75"
                  style={{ width: `${Math.min(100, Math.round((hud.coopReviveProgress ?? 0) * 100))}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 pointer-events-auto">
            {hud.coopCanReviveTeammate && multiplayerInfo?.onCoopRevive && (
              <button
                type="button"
                onClick={multiplayerInfo.onCoopRevive}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 active:scale-95 text-slate-950 font-display font-bold text-xs tracking-wide shadow-[0_0_20px_rgba(52,211,153,0.45)] cursor-pointer touch-manipulation"
              >
                REVIVE PARTNER
              </button>
            )}

            {!hud.coopDowned && !hud.coopWaitingAtPortal && multiplayerInfo?.onCoopStasisRequest && (
              <button
                type="button"
                onClick={multiplayerInfo.onCoopStasisRequest}
                title="Enter Rescue Stasis Pod so your partner can revive you"
                className="px-2.5 py-1 rounded-lg bg-[#081122]/85 hover:bg-amber-500/20 border border-amber-400/45 text-amber-200 font-display font-semibold text-[10px] tracking-wide cursor-pointer touch-manipulation"
              >
                SOS STASIS
              </button>
            )}
          </div>
        </div>
      )}
      </div>
    </>
  );
};
