import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Link2,
  LogOut,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { COOP_MISSIONS, getCoopMissionByNumber } from '../game/coopMissions';
import { SHOP_ITEMS } from '../game/economy';
import { FriendshipRecord } from '../game/friendsService';
import { LEVELS } from '../game/levels';
import { MultiplayerSnapshot } from '../game/multiplayerClient';
import {
  ConnectionStatus,
  MultiplayerRoom,
  PresenceInfo,
  RoomMode,
} from '../game/multiplayerTypes';
import { CoopMissionStat, PlayerAppearance } from '../game/types';
import { getWorldForLevel } from '../game/worlds';

interface MultiplayerModalProps {
  snapshot: MultiplayerSnapshot;
  playerName: string;
  equipped: PlayerAppearance;
  initialJoinCode?: string | null;
  initialMode?: RoomMode;
  coopStats?: Record<string, CoopMissionStat>;
  hasReconnectSession?: boolean;
  friends?: FriendshipRecord[];
  presenceByUid?: Record<string, PresenceInfo>;
  isSignedIn?: boolean;
  onChangePlayerName: (name: string) => void;
  onConnect: () => void;
  onReconnectRoom?: () => void;
  onCreateRoom: (levelNumber: number, mode: RoomMode) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onSetReady: (ready: boolean) => void;
  onSelectLevel: (levelNumber: number, mode?: RoomMode) => void;
  onSetRoomMode?: (mode: RoomMode) => void;
  onStartGame: () => void;
  onInviteFriend?: (friendUid: string, friendCallsign: string) => Promise<void>;
  onOpenFriends?: () => void;
  onSendChat: (text: string) => boolean;
  onDismissChatError: () => void;
  onDismissError: () => void;
  onDismissNotice: () => void;
  onClose: () => void;
}

function getConnectionMeta(status: ConnectionStatus, latencyMs: number | null) {
  switch (status) {
    case 'connected':
      return {
        label: latencyMs !== null ? `Online · ${latencyMs}ms` : 'Online',
        dotClass: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]',
        badgeClass: 'bg-emerald-500/12 border-emerald-400/45 text-emerald-200',
        Icon: Wifi,
      };
    case 'connecting':
    case 'reconnecting':
      return {
        label: status === 'reconnecting' ? 'Reconnecting...' : 'Connecting...',
        dotClass: 'bg-amber-400 animate-pulse',
        badgeClass: 'bg-amber-500/12 border-amber-400/45 text-amber-200',
        Icon: RefreshCw,
      };
    case 'error':
      return {
        label: 'Connection Error',
        dotClass: 'bg-rose-400',
        badgeClass: 'bg-rose-500/12 border-rose-400/45 text-rose-200',
        Icon: WifiOff,
      };
    default:
      return {
        label: 'Offline',
        dotClass: 'bg-slate-400',
        badgeClass: 'bg-slate-800/80 border-slate-600/60 text-slate-300',
        Icon: WifiOff,
      };
  }
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  snapshot,
  playerName,
  equipped,
  initialJoinCode,
  initialMode = 'versus',
  coopStats = {},
  hasReconnectSession = false,
  friends = [],
  presenceByUid = {},
  isSignedIn = false,
  onChangePlayerName,
  onConnect,
  onReconnectRoom,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSetReady,
  onSelectLevel,
  onSetRoomMode,
  onStartGame,
  onInviteFriend,
  onOpenFriends,
  onSendChat,
  onDismissChatError,
  onDismissError,
  onDismissNotice,
  onClose,
}) => {
  const [nameDraft, setNameDraft] = useState(playerName);
  const [joinCode, setJoinCode] = useState(initialJoinCode ?? '');
  const [createMode, setCreateMode] = useState<RoomMode>(initialMode);
  const [createLevelNum, setCreateLevelNum] = useState(1);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [invitedUids, setInvitedUids] = useState<Record<string, boolean>>({});
  const [inviteStatusMsg, setInviteStatusMsg] = useState<string | null>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNameDraft(playerName);
  }, [playerName]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [snapshot.chatMessages.length]);

  useEffect(() => {
    if (initialJoinCode && /^\d{6}$/.test(initialJoinCode)) {
      setJoinCode(initialJoinCode);
    }
  }, [initialJoinCode]);

  const room: MultiplayerRoom | null = snapshot.room;
  useEffect(() => {
    if (!room) {
      setCreateMode(initialMode);
      setCreateLevelNum((prev) =>
        initialMode === 'coop' ? Math.max(1, Math.min(COOP_MISSIONS.length, prev)) : prev,
      );
    }
  }, [initialMode, room]);

  const connMeta = getConnectionMeta(snapshot.connectionStatus, snapshot.latencyMs);
  const ConnIcon = connMeta.Icon;

  const localMember = useMemo(
    () => room?.members.find((m) => m.clientId === snapshot.clientId) ?? null,
    [room, snapshot.clientId],
  );
  const isHost = Boolean(room && snapshot.clientId && room.hostId === snapshot.clientId);
  const bothPresent = (room?.members.length ?? 0) === 2;
  const allReady = Boolean(
    room && bothPresent && room.members.every((m) => m.ready && m.connected),
  );

  const activeMode: RoomMode = room ? room.mode : createMode;
  const activeLevelNum = room ? room.levelNumber : createLevelNum;
  const selectedCoopMission =
    activeMode === 'coop' ? getCoopMissionByNumber(activeLevelNum) : null;
  const selectedCoopStat = selectedCoopMission ? coopStats[selectedCoopMission.id] : undefined;
  const selectedLevel =
    selectedCoopMission ??
    LEVELS.find((l) => l.number === activeLevelNum) ??
    LEVELS[0];
  const selectedWorld = getWorldForLevel(selectedLevel.number, selectedLevel.id);

  const equippedSkinLabel =
    SHOP_ITEMS.find((i) => i.skinId === equipped.skinId)?.name ?? 'Aegis Vanguard';

  const commitName = () => {
    const cleaned = nameDraft.trim().slice(0, 18);
    if (cleaned && cleaned !== playerName) {
      onChangePlayerName(cleaned);
    } else if (!cleaned) {
      setNameDraft(playerName);
    }
  };

  const handleCopyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleCopyInviteLink = async () => {
    if (!room) return;
    const url = `${window.location.origin}/?room=${room.code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const onlineFriends = useMemo(
    () =>
      friends.filter((f) => {
        const st = presenceByUid[f.friendUid]?.status;
        return st === 'online' || st === 'in-game';
      }),
    [friends, presenceByUid],
  );

  const handleSubmitChat = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatDraft.trim();
    if (!trimmed) return;
    const sent = onSendChat(trimmed);
    if (sent) {
      setChatDraft('');
    }
  };

  return (
    <div className="fixed inset-0 z-40 safe-area-screen flex items-center justify-center bg-[#04070e]/92">
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-full max-w-3xl max-h-[94%] flex flex-col bg-[#081020] border border-cyan-500/45 rounded-2xl p-4 sm:p-6 shadow-[0_0_55px_rgba(6,182,212,0.2)] overflow-hidden"
      >
        {/* Top-Right Close Button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          aria-label="Close online multiplayer"
          className="absolute top-3.5 right-3.5 z-20 flex items-center justify-center w-10 h-10 rounded-full bg-[#0e1c36] hover:bg-rose-500/25 border border-slate-600/80 hover:border-rose-400 text-slate-100 hover:text-white active:scale-90 transition-all cursor-pointer touch-manipulation"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="pr-12 pb-3 border-b border-cyan-500/20 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/45 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5 text-cyan-300" />
            </div>
            <div>
              <div
                className={`text-[11px] font-display font-semibold tracking-wider ${
                  activeMode === 'coop' ? 'text-emerald-400' : 'text-cyan-400'
                }`}
              >
                {activeMode === 'coop'
                  ? 'ONLINE CO-OP PUZZLES · 20 MISSIONS'
                  : 'REAL-TIME 2P VERSUS · 100 SECTORS'}
              </div>
              <h2 className="font-display font-bold text-lg sm:text-xl text-slate-100 leading-tight">
                {activeMode === 'coop' ? 'CO-OP MISSION LOBBY' : 'ONLINE MULTIPLAYER'}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold ${connMeta.badgeClass}`}
            >
              <span className={`w-2 h-2 rounded-full ${connMeta.dotClass}`} />
              <ConnIcon
                className={`w-3.5 h-3.5 ${
                  snapshot.connectionStatus === 'connecting' ||
                  snapshot.connectionStatus === 'reconnecting'
                    ? 'animate-spin'
                    : ''
                }`}
              />
              <span>{connMeta.label}</span>
            </div>
            {(snapshot.connectionStatus === 'disconnected' ||
              snapshot.connectionStatus === 'error') && (
              <button
                type="button"
                onClick={onConnect}
                className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-xs font-display font-semibold cursor-pointer"
              >
                Reconnect
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 scroll-area pr-1 mt-3.5 space-y-3.5">
          {/* Error & Notice Banners */}
          {snapshot.lastError && (
            <div className="flex items-start justify-between gap-2 rounded-xl bg-rose-500/15 border border-rose-400/60 px-3.5 py-2.5 text-xs sm:text-sm text-rose-100">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{snapshot.lastError}</span>
              </div>
              <button
                type="button"
                onClick={onDismissError}
                aria-label="Dismiss error"
                className="text-rose-300 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {snapshot.notice && (
            <div className="flex items-start justify-between gap-2 rounded-xl bg-amber-500/15 border border-amber-400/55 px-3.5 py-2.5 text-xs sm:text-sm text-amber-100">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{snapshot.notice}</span>
              </div>
              <button
                type="button"
                onClick={onDismissNotice}
                aria-label="Dismiss notice"
                className="text-amber-300 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Player Profile Strip */}
          <div className="rounded-xl bg-[#0c172c] border border-slate-700/80 p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex-1 min-w-[200px]">
              <label
                htmlFor="mp-player-name"
                className="block text-[11px] font-display font-semibold tracking-wider text-slate-400 mb-1"
              >
                PILOT CALLSIGN
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="mp-player-name"
                  type="text"
                  maxLength={18}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={commitName}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitName();
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  placeholder="Enter pilot name..."
                  className="w-full max-w-[240px] px-3 py-1.5 rounded-lg bg-[#060d1c] border border-cyan-500/40 focus:border-cyan-300 focus:outline-none text-sm font-semibold text-slate-100"
                />
                {nameDraft.trim() !== playerName && nameDraft.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={commitName}
                    className="px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-display font-bold text-xs cursor-pointer"
                  >
                    Save
                  </button>
                )}
              </div>
            </div>
            <div className="text-right text-xs">
              <div className="text-slate-400">Equipped Rig</div>
              <div className="font-display font-semibold text-cyan-300">{equippedSkinLabel}</div>
            </div>
          </div>

          {/* STATE A: CREATE OR JOIN ROOM */}
          {!room ? (
            <div className="space-y-3">
              {hasReconnectSession && onReconnectRoom && (
                <div className="rounded-xl bg-emerald-500/14 border border-emerald-400/60 p-3 flex flex-wrap items-center justify-between gap-2.5">
                  <div>
                    <div className="text-xs font-display font-bold text-emerald-300">
                      ACTIVE MISSION SESSION DETECTED
                    </div>
                    <div className="text-[11px] text-slate-200">
                      Your slot is reserved during the 60s reconnect window. Rejoin your partner now!
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onReconnectRoom}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-display font-bold text-xs cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>REJOIN MISSION</span>
                  </button>
                </div>
              )}

              {/* Mode Switcher: Co-op Missions (20) vs Versus (100) */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#071021] border border-slate-700/80">
                <button
                  type="button"
                  onClick={() => {
                    setCreateMode('coop');
                    setCreateLevelNum((prev) =>
                      Math.max(1, Math.min(COOP_MISSIONS.length, prev)),
                    );
                  }}
                  className={`py-2 px-3 rounded-lg font-display font-bold text-xs tracking-wide transition-all cursor-pointer ${
                    createMode === 'coop'
                      ? 'bg-emerald-500/22 border border-emerald-400/70 text-emerald-200 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  CO-OP MISSIONS (20 PUZZLES)
                </button>
                <button
                  type="button"
                  onClick={() => setCreateMode('versus')}
                  className={`py-2 px-3 rounded-lg font-display font-bold text-xs tracking-wide transition-all cursor-pointer ${
                    createMode === 'versus'
                      ? 'bg-sky-500/22 border border-sky-400/70 text-sky-200 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  VERSUS RACE (100 SECTORS)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Create Room Card */}
                <div className="rounded-xl bg-[#0b162a] border border-cyan-500/40 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div
                      className={`flex items-center gap-2 font-display font-bold text-sm tracking-wide ${
                        createMode === 'coop' ? 'text-emerald-300' : 'text-cyan-300'
                      }`}
                    >
                      <Plus className="w-4 h-4" />
                      <span>
                        {createMode === 'coop' ? 'HOST CO-OP MISSION' : 'CREATE VERSUS ROOM'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      {createMode === 'coop'
                        ? 'Launch a 2-player cooperative puzzle mission with simultaneous switches, bridges, and revives.'
                        : 'Host a 2-player race session with a unique 6-digit Room Code and invite a friend.'}
                    </p>

                    <label
                      htmlFor="mp-create-sector"
                      className="block text-[11px] font-display font-semibold text-slate-300 mt-3 mb-1"
                    >
                      {createMode === 'coop' ? 'CO-OP MISSION (01–20)' : 'STARTING SECTOR (1–100)'}
                    </label>
                    <select
                      id="mp-create-sector"
                      value={createLevelNum}
                      onChange={(e) => setCreateLevelNum(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg bg-[#060d1c] border border-slate-700 focus:border-cyan-400 focus:outline-none text-xs sm:text-sm text-slate-100"
                    >
                      {createMode === 'coop'
                        ? COOP_MISSIONS.map((m) => {
                            const stat = coopStats[m.id];
                            return (
                              <option key={m.id} value={m.number}>
                                Co-op {String(m.number).padStart(2, '0')} · {m.name}
                                {stat?.completed ? ` [★${stat.stars}]` : ''}
                              </option>
                            );
                          })
                        : LEVELS.map((lvl) => (
                            <option key={lvl.id} value={lvl.number}>
                              Sector {String(lvl.number).padStart(2, '0')} · {lvl.name}
                              {lvl.boss ? ' [BOSS]' : ''}
                            </option>
                          ))}
                    </select>

                    {selectedCoopMission ? (
                      <div className="mt-2 rounded-lg bg-[#071122] border border-emerald-500/30 p-2 text-[11px] space-y-1">
                        <div className="flex items-center justify-between text-emerald-300 font-semibold">
                          <span>{selectedCoopMission.subtitle}</span>
                          {selectedCoopStat?.completed && (
                            <span className="font-mono-num text-amber-300">
                              Best {selectedCoopStat.bestTime.toFixed(1)}s · ★{selectedCoopStat.stars}
                            </span>
                          )}
                        </div>
                        <div className="text-slate-300 leading-snug">
                          {selectedCoopMission.objective}
                        </div>
                      </div>
                    ) : (
                      <div className={`text-[11px] mt-1 font-medium ${selectedWorld.uiTextClass}`}>
                        World {selectedWorld.number}: {selectedWorld.name}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={snapshot.connectionStatus === 'connecting'}
                    onClick={() => {
                      commitName();
                      onCreateRoom(createLevelNum, createMode);
                    }}
                    className={`w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl disabled:opacity-50 active:scale-[0.98] text-slate-950 font-display font-bold text-sm tracking-wide transition-all cursor-pointer ${
                      createMode === 'coop'
                        ? 'bg-gradient-to-r from-emerald-400 to-cyan-400 hover:from-emerald-300 hover:to-cyan-300'
                        : 'bg-gradient-to-r from-cyan-400 to-sky-500 hover:from-cyan-300 hover:to-sky-400'
                    }`}
                  >
                    <Plus className="w-4 h-4" />
                    <span>{createMode === 'coop' ? 'HOST CO-OP MISSION' : 'CREATE ROOM'}</span>
                  </button>
                </div>

              {/* Join Room Card */}
              <div className="rounded-xl bg-[#0b162a] border border-violet-500/40 p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-violet-300 font-display font-bold text-sm tracking-wide">
                    <Users className="w-4 h-4" />
                    <span>JOIN ROOM</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    Enter your friend&apos;s 6-digit Room Code to enter their gravity chamber.
                  </p>

                  <label
                    htmlFor="mp-join-code"
                    className="block text-[11px] font-display font-semibold text-slate-300 mt-3 mb-1"
                  >
                    6-DIGIT ROOM CODE
                  </label>
                  <input
                    id="mp-join-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.replace(/\D+/g, '').slice(0, 6))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && joinCode.length === 6) {
                        commitName();
                        onJoinRoom(joinCode);
                      }
                    }}
                    placeholder="000000"
                    className="w-full px-3 py-2.5 rounded-lg bg-[#060d1c] border border-violet-500/45 focus:border-violet-300 focus:outline-none font-mono-num text-xl font-bold tracking-[0.35em] text-center text-white"
                  />
                </div>

                <button
                  type="button"
                  disabled={snapshot.connectionStatus === 'connecting'}
                  onClick={() => {
                    commitName();
                    onJoinRoom(joinCode);
                  }}
                  className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 hover:from-violet-400 hover:to-fuchsia-400 disabled:opacity-50 active:scale-[0.98] text-white font-display font-bold text-sm tracking-wide transition-all cursor-pointer"
                >
                  <Users className="w-4 h-4" />
                  <span>JOIN ROOM</span>
                </button>
              </div>
              </div>
            </div>
          ) : (
            /* STATE B: INSIDE ACTIVE ROOM */
            <div className="space-y-3.5">
              {/* Room Code & Invite Share Bar */}
              <div className="rounded-xl bg-gradient-to-r from-[#0c1a34] to-[#131838] border border-cyan-400/50 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] font-display font-semibold tracking-wider text-cyan-300">
                    ROOM CODE · SHARE WITH FRIEND
                  </div>
                  <div className="font-mono-num text-2xl sm:text-3xl font-bold tracking-[0.28em] text-white mt-0.5">
                    {room.code}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-lg bg-[#091326] hover:bg-[#112242] border border-cyan-400/50 text-cyan-200 font-display font-semibold text-xs cursor-pointer active:scale-95 transition-all"
                  >
                    {copiedCode ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedCode ? 'CODE COPIED' : 'COPY CODE'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className="flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-lg bg-[#091326] hover:bg-[#1a1f45] border border-violet-400/50 text-violet-200 font-display font-semibold text-xs cursor-pointer active:scale-95 transition-all"
                  >
                    {copiedLink ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedLink ? 'LINK COPIED' : 'INVITE LINK'}</span>
                  </button>
                </div>
              </div>

              {/* 2 Player Slots */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[0, 1].map((slotIdx) => {
                  const member = room.members[slotIdx];
                  if (!member) {
                    return (
                      <div
                        key={`empty-${slotIdx}`}
                        className="rounded-xl border border-dashed border-slate-700 bg-[#081224]/60 p-4 flex flex-col items-center justify-center text-center min-h-[104px]"
                      >
                        <Users className="w-5 h-5 text-slate-500 mb-1.5" />
                        <div className="text-xs font-display font-semibold text-slate-300">
                          Waiting for Player 2...
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Send Room Code <span className="font-mono-num text-cyan-300">{room.code}</span>
                        </div>
                      </div>
                    );
                  }

                  const isMe = member.clientId === snapshot.clientId;
                  const skinName =
                    SHOP_ITEMS.find((i) => i.skinId === member.appearance.skinId)?.name ??
                    'Aegis Vanguard';

                  return (
                    <div
                      key={member.clientId}
                      className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2 ${
                        member.ready
                          ? 'bg-emerald-500/8 border-emerald-400/55'
                          : 'bg-[#0c172c] border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {member.isHost && (
                              <Crown
                                className="w-4 h-4 text-amber-400 shrink-0"
                                aria-label="Room Host"
                              />
                            )}
                            <span className="font-display font-bold text-sm text-slate-100 truncate">
                              {member.name}
                            </span>
                            {isMe && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200">
                                YOU
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {member.isHost ? 'Host' : 'Challenger'} · {skinName}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 text-[11px] font-semibold shrink-0">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              member.connected ? 'bg-emerald-400' : 'bg-slate-500'
                            }`}
                          />
                          <span className={member.connected ? 'text-emerald-300' : 'text-slate-400'}>
                            {member.connected ? 'ONLINE' : 'OFFLINE'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                        <span className="text-[11px] text-slate-400">Match Status</span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-display font-bold ${
                            member.ready ? 'text-emerald-300' : 'text-slate-400'
                          }`}
                        >
                          {member.ready ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                              READY
                            </>
                          ) : (
                            'NOT READY'
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Mission / Sector & Mode Selection (Host Editable, Guest Read-Only) */}
              <div className="rounded-xl bg-[#0b162a] border border-slate-700/80 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-display font-bold px-2 py-0.5 rounded border ${
                        room.mode === 'coop'
                          ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                          : 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                      }`}
                    >
                      {room.mode === 'coop' ? 'CO-OP MODE' : 'VERSUS MODE'}
                    </span>
                    <span className="text-[11px] font-display font-semibold tracking-wider text-slate-400">
                      {selectedCoopMission
                        ? selectedCoopMission.subtitle
                        : `WORLD ${selectedWorld.number} (${selectedWorld.name})`}
                    </span>
                  </div>

                  {isHost && onSetRoomMode && (
                    <div className="flex items-center gap-1 rounded-lg bg-[#060d1c] border border-slate-700 p-0.5">
                      <button
                        type="button"
                        onClick={() => onSetRoomMode('coop')}
                        className={`px-2 py-1 rounded text-[10px] font-display font-bold cursor-pointer ${
                          room.mode === 'coop'
                            ? 'bg-emerald-500/25 text-emerald-200'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        CO-OP (20)
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetRoomMode('versus')}
                        className={`px-2 py-1 rounded text-[10px] font-display font-bold cursor-pointer ${
                          room.mode === 'versus'
                            ? 'bg-sky-500/25 text-sky-200'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        VERSUS
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-display font-bold text-sm text-slate-100">
                      {selectedCoopMission
                        ? `Co-op ${String(selectedCoopMission.number).padStart(2, '0')} · ${selectedCoopMission.name}`
                        : `Sector ${String(selectedLevel.number).padStart(2, '0')} · ${selectedLevel.name}${
                            selectedLevel.boss ? ` · Boss: ${selectedLevel.boss.name}` : ''
                          }`}
                    </div>
                    {selectedCoopMission && (
                      <div className="text-[11px] text-slate-300 mt-1 space-y-0.5">
                        <div>{selectedCoopMission.objective}</div>
                        {selectedCoopMission.coopRoleHint && (
                          <div className="text-emerald-300/90">
                            Tip: {selectedCoopMission.coopRoleHint}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {isHost ? (
                    <select
                      aria-label={
                        room.mode === 'coop'
                          ? 'Select co-op mission'
                          : 'Select multiplayer sector'
                      }
                      value={room.levelNumber}
                      onChange={(e) => onSelectLevel(Number(e.target.value), room.mode)}
                      className="px-3 py-2 rounded-lg bg-[#060d1c] border border-cyan-500/45 focus:border-cyan-300 focus:outline-none text-xs sm:text-sm text-slate-100 max-w-full"
                    >
                      {room.mode === 'coop'
                        ? COOP_MISSIONS.map((m) => {
                            const stat = coopStats[m.id];
                            return (
                              <option key={m.id} value={m.number}>
                                Co-op {String(m.number).padStart(2, '0')} · {m.name}
                                {stat?.completed ? ` [★${stat.stars}]` : ''}
                              </option>
                            );
                          })
                        : LEVELS.map((lvl) => (
                            <option key={lvl.id} value={lvl.number}>
                              Sector {String(lvl.number).padStart(2, '0')} · {lvl.name}
                              {lvl.boss ? ' [BOSS]' : ''}
                            </option>
                          ))}
                    </select>
                  ) : (
                    <span className="text-xs font-display font-semibold text-cyan-300">
                      Host controls {room.mode === 'coop' ? 'mission' : 'sector'}
                    </span>
                  )}
                </div>
              </div>

              {/* Direct Online Friend Invites (while waiting for Player 2) */}
              {!bothPresent && (
                <div className="rounded-xl bg-[#0b162a] border border-teal-500/35 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-display font-bold text-teal-300">
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>INVITE ONLINE FRIENDS</span>
                    </div>
                    {onOpenFriends && (
                      <button
                        type="button"
                        onClick={onOpenFriends}
                        className="text-[11px] font-display font-semibold text-cyan-300 hover:text-cyan-200 cursor-pointer"
                      >
                        Open Friends Hub →
                      </button>
                    )}
                  </div>
                  {inviteStatusMsg && (
                    <div className="text-[11px] text-emerald-300 font-medium">
                      {inviteStatusMsg}
                    </div>
                  )}
                  {!isSignedIn ? (
                    <div className="text-[11px] text-slate-400">
                      Sign in via <span className="text-teal-300 font-semibold">Friends</span> in the lobby to invite online friends with one click.
                    </div>
                  ) : onlineFriends.length === 0 ? (
                    <div className="text-[11px] text-slate-400">
                      No friends currently online. Share the 6-digit Room Code or invite link above.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {onlineFriends.map((friend) => {
                        const alreadyInvited = Boolean(invitedUids[friend.friendUid]);
                        const p = presenceByUid[friend.friendUid];
                        return (
                          <button
                            key={friend.pairId}
                            type="button"
                            disabled={alreadyInvited || !onInviteFriend}
                            onClick={() => {
                              if (!onInviteFriend) return;
                              setInvitedUids((prev) => ({ ...prev, [friend.friendUid]: true }));
                              void onInviteFriend(friend.friendUid, friend.friendCallsign)
                                .then(() => {
                                  setInviteStatusMsg(`Invite sent to ${friend.friendCallsign}!`);
                                })
                                .catch((err) => {
                                  setInvitedUids((prev) => ({
                                    ...prev,
                                    [friend.friendUid]: false,
                                  }));
                                  setInviteStatusMsg(
                                    err instanceof Error
                                      ? err.message
                                      : 'Could not send invite.',
                                  );
                                });
                            }}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#081224] hover:bg-teal-500/20 disabled:opacity-60 border border-teal-400/45 text-xs font-display font-semibold text-slate-100 cursor-pointer"
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${
                                p?.status === 'in-game' ? 'bg-amber-400' : 'bg-emerald-400'
                              }`}
                            />
                            <span>{friend.friendCallsign}</span>
                            <span className="text-[10px] text-teal-300">
                              {alreadyInvited ? 'Sent ✓' : 'Invite'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Multiplayer Room Text Chat with Server Spam Protection */}
              <div className="rounded-xl bg-[#091326] border border-slate-700/80 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[11px] font-display font-bold tracking-wider text-cyan-300">
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>ROOM CHAT</span>
                  </div>
                  <span className="text-[10px] text-slate-400">Anti-spam protected</span>
                </div>

                <div className="max-h-[124px] min-h-[56px] overflow-y-auto scroll-area space-y-1.5 pr-1 text-xs">
                  {snapshot.chatMessages.length === 0 ? (
                    <div className="text-slate-500 italic py-2">
                      No messages yet. Say hello to your teammate!
                    </div>
                  ) : (
                    snapshot.chatMessages.map((msg) => {
                      const isMine = msg.clientId === snapshot.clientId;
                      return (
                        <div
                          key={msg.id}
                          className={`rounded-lg px-2.5 py-1.5 ${
                            isMine
                              ? 'bg-cyan-500/12 border border-cyan-500/30 text-slate-100'
                              : 'bg-slate-800/60 border border-slate-700/60 text-slate-200'
                          }`}
                        >
                          <span
                            className={`font-display font-bold mr-1.5 ${
                              isMine ? 'text-cyan-300' : 'text-violet-300'
                            }`}
                          >
                            {msg.name}:
                          </span>
                          <span className="break-words">{msg.text}</span>
                        </div>
                      );
                    })
                  )}
                  <div ref={chatBottomRef} />
                </div>

                {snapshot.chatError && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-500/15 border border-amber-400/50 px-2.5 py-1.5 text-[11px] text-amber-200">
                    <span>{snapshot.chatError}</span>
                    <button
                      type="button"
                      onClick={onDismissChatError}
                      aria-label="Dismiss chat warning"
                      className="text-amber-300 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <form onSubmit={handleSubmitChat} className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={160}
                    value={chatDraft}
                    onChange={(e) => setChatDraft(e.target.value)}
                    placeholder="Type a message (max 160 chars)..."
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[#060d1c] border border-slate-700 focus:border-cyan-400 focus:outline-none text-xs text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={!chatDraft.trim()}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-display font-bold text-xs cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send</span>
                  </button>
                </form>
              </div>

              {/* Action Controls: Ready, Start Game (Host), Leave Room */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onLeaveRoom}
                  className="flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0e1a30] hover:bg-rose-500/20 border border-slate-700 hover:border-rose-400/60 text-slate-200 hover:text-rose-200 font-display font-semibold text-xs sm:text-sm transition-all cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>LEAVE ROOM</span>
                </button>

                <div className="flex flex-wrap items-center gap-2.5 ml-auto">
                  {localMember && (
                    <button
                      type="button"
                      onClick={() => onSetReady(!localMember.ready)}
                      className={`flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl border font-display font-bold text-xs sm:text-sm tracking-wide transition-all cursor-pointer active:scale-95 ${
                        localMember.ready
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 hover:bg-emerald-500/30'
                          : 'bg-[#10203d] border-cyan-400/60 text-cyan-200 hover:bg-[#162b52]'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>{localMember.ready ? 'READY ✓' : 'READY UP'}</span>
                    </button>
                  )}

                  {isHost && (
                    <button
                      type="button"
                      disabled={!allReady}
                      onClick={onStartGame}
                      className="flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 hover:from-amber-300 hover:to-yellow-300 disabled:from-slate-700 disabled:via-slate-700 disabled:to-slate-700 disabled:text-slate-400 text-slate-950 font-display font-bold text-xs sm:text-sm tracking-wider transition-all cursor-pointer disabled:cursor-not-allowed active:scale-95"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>START GAME</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Helpful Readiness Hint */}
              <div className="text-center text-[11px] sm:text-xs text-slate-400">
                {!bothPresent
                  ? 'Waiting for Player 2 to join using the 6-digit Room Code.'
                  : !allReady
                    ? 'Both players must click Ready Up before the host can start the match.'
                    : isHost
                      ? 'Both pilots ready! Click Start Game to launch together.'
                      : 'Both pilots ready! Waiting for the host to launch the match.'}
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
