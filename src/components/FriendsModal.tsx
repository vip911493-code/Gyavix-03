import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { User as FirebaseUser } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Gamepad2,
  History,
  LogIn,
  LogOut,
  Mail,
  Search,
  Send,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  FriendRequestRecord,
  FriendshipRecord,
  GameInviteRecord,
  lookupPlayerById,
  normalizePlayerIdInput,
  PlayerDirectoryEntry,
  PlayerProfile,
  RecentPlayerRecord,
} from '../game/friendsService';
import { PresenceInfo } from '../game/multiplayerTypes';

export type FriendsTab = 'friends' | 'requests' | 'invites' | 'recent';

interface FriendsModalProps {
  authReady: boolean;
  authUser: FirebaseUser | null;
  profile: PlayerProfile | null;
  profileLoading: boolean;
  friends: FriendshipRecord[];
  incomingRequests: FriendRequestRecord[];
  outgoingRequests: FriendRequestRecord[];
  incomingInvites: GameInviteRecord[];
  outgoingInvites: GameInviteRecord[];
  recentPlayers: RecentPlayerRecord[];
  presenceByUid: Record<string, PresenceInfo>;
  activeRoomCode: string | null;
  initialTab?: FriendsTab;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSendFriendRequest: (target: PlayerDirectoryEntry) => Promise<void>;
  onAcceptFriendRequest: (req: FriendRequestRecord) => Promise<void>;
  onRejectOrCancelRequest: (req: FriendRequestRecord) => Promise<void>;
  onRemoveFriend: (friendship: FriendshipRecord) => Promise<void>;
  onInviteFriendToRoom: (friendUid: string, friendCallsign: string) => Promise<void>;
  onAcceptGameInvite: (invite: GameInviteRecord) => Promise<void>;
  onDeclineGameInvite: (invite: GameInviteRecord) => Promise<void>;
  onClose: () => void;
}

function getPresenceBadge(info?: PresenceInfo) {
  const status = info?.status ?? 'offline';
  if (status === 'in-game') {
    return {
      status,
      label: info?.levelNumber
        ? `IN-GAME · Sector ${String(info.levelNumber).padStart(2, '0')}`
        : 'IN-GAME',
      dotClass: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.85)]',
      textClass: 'text-amber-300',
      order: 1,
    };
  }
  if (status === 'online') {
    return {
      status,
      label: info?.roomCode ? `ONLINE · Room ${info.roomCode}` : 'ONLINE',
      dotClass: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]',
      textClass: 'text-emerald-300',
      order: 0,
    };
  }
  return {
    status: 'offline' as const,
    label: 'OFFLINE',
    dotClass: 'bg-slate-500',
    textClass: 'text-slate-400',
    order: 2,
  };
}

export const FriendsModal: React.FC<FriendsModalProps> = ({
  authReady,
  authUser,
  profile,
  profileLoading,
  friends,
  incomingRequests,
  outgoingRequests,
  incomingInvites,
  outgoingInvites,
  recentPlayers,
  presenceByUid,
  activeRoomCode,
  initialTab = 'friends',
  onSignIn,
  onSignOut,
  onSendFriendRequest,
  onAcceptFriendRequest,
  onRejectOrCancelRequest,
  onRemoveFriend,
  onInviteFriendToRoom,
  onAcceptGameInvite,
  onDeclineGameInvite,
  onClose,
}) => {
  const [tab, setTab] = useState<FriendsTab>(
    incomingInvites.length > 0
      ? 'invites'
      : incomingRequests.length > 0
        ? 'requests'
        : initialTab,
  );
  const [searchInput, setSearchInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<PlayerDirectoryEntry | null>(null);
  const [searchNotFound, setSearchNotFound] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmRemovePairId, setConfirmRemovePairId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const friendUidSet = useMemo(() => new Set(friends.map((f) => f.friendUid)), [friends]);
  const outgoingReqByToUid = useMemo(() => {
    const map = new Map<string, FriendRequestRecord>();
    outgoingRequests.forEach((r) => map.set(r.toUid, r));
    return map;
  }, [outgoingRequests]);
  const incomingReqByFromUid = useMemo(() => {
    const map = new Map<string, FriendRequestRecord>();
    incomingRequests.forEach((r) => map.set(r.fromUid, r));
    return map;
  }, [incomingRequests]);

  const sortedFriends = useMemo(() => {
    return [...friends].sort((a, b) => {
      const pa = getPresenceBadge(presenceByUid[a.friendUid]);
      const pb = getPresenceBadge(presenceByUid[b.friendUid]);
      if (pa.order !== pb.order) return pa.order - pb.order;
      return a.friendCallsign.localeCompare(b.friendCallsign);
    });
  }, [friends, presenceByUid]);

  const onlineFriendCount = useMemo(
    () =>
      friends.filter((f) => {
        const st = presenceByUid[f.friendUid]?.status;
        return st === 'online' || st === 'in-game';
      }).length,
    [friends, presenceByUid],
  );

  const runAction = async (key: string, fn: () => Promise<void>, successMessage?: string) => {
    setBusyKey(key);
    setFeedback(null);
    try {
      await fn();
      if (successMessage) {
        setFeedback({ type: 'ok', text: successMessage });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Action failed. Please try again.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSearchNotFound(false);
    setSearchResult(null);
    setSearching(true);
    try {
      const found = await lookupPlayerById(searchInput);
      if (!found) {
        setSearchNotFound(true);
      } else {
        setSearchResult(found);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to search Player ID.',
      });
    } finally {
      setSearching(false);
    }
  };

  const handleCopyPlayerId = async () => {
    if (!profile) return;
    try {
      await navigator.clipboard.writeText(profile.playerId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // ignore clipboard restrictions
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
          onClick={onClose}
          aria-label="Close friends menu"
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
              <div className="text-[11px] font-display font-semibold tracking-wider text-cyan-400">
                PILOT NETWORK · ONLINE SOCIAL HUB
              </div>
              <h2 className="font-display font-bold text-lg sm:text-xl text-slate-100 leading-tight">
                FRIENDS &amp; INVITATIONS
              </h2>
            </div>
          </div>

          {profile && (
            <div className="flex items-center gap-2">
              <div className="px-2.5 py-1 rounded-lg bg-emerald-500/12 border border-emerald-400/45 text-emerald-200 text-xs font-semibold flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]" />
                <span>
                  {onlineFriendCount}/{friends.length} Online
                </span>
              </div>
              <button
                type="button"
                disabled={busyKey === 'signout'}
                onClick={() => void runAction('signout', onSignOut)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0d1a32] hover:bg-rose-500/20 border border-slate-700 hover:border-rose-400/50 text-slate-300 hover:text-rose-200 text-xs font-display font-semibold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 scroll-area pr-1 mt-3.5 space-y-3.5">
          {!authReady || profileLoading ? (
            <div className="rounded-xl bg-[#0c172c] border border-slate-700/80 p-8 text-center text-sm text-slate-300">
              Connecting to GRAVYX Pilot Network...
            </div>
          ) : !authUser || !profile ? (
            <div className="rounded-xl bg-[#0b162a] border border-cyan-500/40 p-5 sm:p-6 flex flex-col items-center text-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-400/45 flex items-center justify-center">
                <ShieldCheck className="w-6 h-6 text-cyan-300" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg text-white">
                  Sign In to Unlock Online Friends
                </h3>
                <p className="text-xs sm:text-sm text-slate-300 max-w-md mt-1">
                  Get a unique searchable <span className="font-mono-num text-cyan-300">GRV-XXXXXX</span> Player ID, add friends, see live Online / In-Game status, and send room invitations. Your local campaign progress and items remain untouched.
                </p>
              </div>
              {feedback && (
                <div className="w-full max-w-md rounded-lg bg-rose-500/15 border border-rose-400/55 px-3 py-2 text-xs text-rose-100">
                  {feedback.text}
                </div>
              )}
              <button
                type="button"
                disabled={busyKey === 'signin'}
                onClick={() => void runAction('signin', onSignIn)}
                className="flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-sky-500 hover:from-cyan-300 hover:to-sky-400 disabled:opacity-50 text-slate-950 font-display font-bold text-sm tracking-wide cursor-pointer active:scale-95"
              >
                <LogIn className="w-4 h-4" />
                <span>{busyKey === 'signin' ? 'SIGNING IN...' : 'SIGN IN WITH GOOGLE'}</span>
              </button>
            </div>
          ) : (
            <>
              {/* Feedback Banner */}
              {feedback && (
                <div
                  className={`flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm border ${
                    feedback.type === 'ok'
                      ? 'bg-emerald-500/15 border-emerald-400/55 text-emerald-100'
                      : 'bg-rose-500/15 border-rose-400/60 text-rose-100'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{feedback.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFeedback(null)}
                    aria-label="Dismiss feedback"
                    className="opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* My Unique Player ID + Search Bar */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-xl bg-gradient-to-r from-[#0c1a34] to-[#111938] border border-cyan-400/45 p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-display font-semibold tracking-wider text-cyan-300">
                      YOUR UNIQUE PLAYER ID · {profile.callsign}
                    </div>
                    <div className="font-mono-num text-xl sm:text-2xl font-bold tracking-[0.16em] text-white mt-0.5">
                      {profile.playerId}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyPlayerId}
                    className="flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-lg bg-[#091326] hover:bg-[#112242] border border-cyan-400/50 text-cyan-200 font-display font-semibold text-xs cursor-pointer active:scale-95 shrink-0"
                  >
                    {copiedId ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedId ? 'COPIED' : 'COPY ID'}</span>
                  </button>
                </div>

                <form
                  onSubmit={handleSearch}
                  className="rounded-xl bg-[#0b162a] border border-violet-500/40 p-3.5 flex flex-col justify-between gap-2"
                >
                  <label
                    htmlFor="friend-search-id"
                    className="text-[10px] font-display font-semibold tracking-wider text-violet-300"
                  >
                    SEARCH PILOT BY PLAYER ID
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="friend-search-id"
                      type="text"
                      maxLength={10}
                      value={searchInput}
                      onChange={(e) => {
                        setSearchInput(e.target.value.toUpperCase());
                        setSearchNotFound(false);
                      }}
                      placeholder="GRV-7K9P2M"
                      className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#060d1c] border border-violet-500/45 focus:border-violet-300 focus:outline-none font-mono-num text-sm font-bold tracking-wider text-white uppercase"
                    />
                    <button
                      type="submit"
                      disabled={searching || normalizePlayerIdInput(searchInput).length < 6}
                      className="flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-50 text-white font-display font-bold text-xs cursor-pointer shrink-0"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>{searching ? '...' : 'SEARCH'}</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Search Result Card */}
              {searchNotFound && (
                <div className="rounded-xl bg-[#0c172c] border border-slate-700 px-3.5 py-2.5 text-xs text-slate-300">
                  No registered pilot found with ID{' '}
                  <span className="font-mono-num font-bold text-cyan-300">
                    {normalizePlayerIdInput(searchInput)}
                  </span>
                  . Ask your friend to sign in to Friends once to generate their ID.
                </div>
              )}

              {searchResult && (
                <div className="rounded-xl bg-[#0f1d38] border border-violet-400/55 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[10px] font-display font-semibold tracking-wider text-violet-300">
                      PILOT FOUND
                    </div>
                    <div className="font-display font-bold text-sm text-white">
                      {searchResult.callsign}{' '}
                      <span className="font-mono-num text-xs font-normal text-cyan-300">
                        {searchResult.playerId}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {searchResult.uid === profile.uid ? (
                      <span className="text-xs font-display font-semibold text-slate-400">
                        That&apos;s You
                      </span>
                    ) : friendUidSet.has(searchResult.uid) ? (
                      <span className="inline-flex items-center gap-1 text-xs font-display font-bold text-emerald-300">
                        <UserCheck className="w-4 h-4" /> Already Friends
                      </span>
                    ) : outgoingReqByToUid.has(searchResult.uid) ? (
                      <span className="inline-flex items-center gap-1 text-xs font-display font-semibold text-amber-300">
                        <Clock className="w-4 h-4" /> Request Pending
                      </span>
                    ) : incomingReqByFromUid.has(searchResult.uid) ? (
                      <button
                        type="button"
                        disabled={busyKey === `accept-search-${searchResult.uid}`}
                        onClick={() => {
                          const req = incomingReqByFromUid.get(searchResult.uid);
                          if (req) {
                            void runAction(
                              `accept-search-${searchResult.uid}`,
                              () => onAcceptFriendRequest(req),
                              `You and ${searchResult.callsign} are now friends!`,
                            );
                          }
                        }}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-xs cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Accept Incoming Request</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyKey === `send-req-${searchResult.uid}`}
                        onClick={() =>
                          void runAction(
                            `send-req-${searchResult.uid}`,
                            () => onSendFriendRequest(searchResult),
                            `Friend request sent to ${searchResult.callsign}!`,
                          )
                        }
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-display font-bold text-xs cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Send Friend Request</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Navigation Tabs */}
              <div className="grid grid-cols-4 gap-1.5 bg-[#060d1c] p-1 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => setTab('friends')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg font-display font-bold text-[11px] sm:text-xs transition-all cursor-pointer ${
                    tab === 'friends'
                      ? 'bg-cyan-500/20 border border-cyan-400/55 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">FRIENDS ({friends.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTab('requests')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg font-display font-bold text-[11px] sm:text-xs transition-all cursor-pointer ${
                    tab === 'requests'
                      ? 'bg-violet-500/20 border border-violet-400/55 text-violet-200'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">REQUESTS</span>
                  {incomingRequests.length > 0 && (
                    <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 leading-none">
                      {incomingRequests.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setTab('invites')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg font-display font-bold text-[11px] sm:text-xs transition-all cursor-pointer ${
                    tab === 'invites'
                      ? 'bg-emerald-500/20 border border-emerald-400/55 text-emerald-200'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">INVITES</span>
                  {incomingInvites.length > 0 && (
                    <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-emerald-400 text-slate-950 leading-none">
                      {incomingInvites.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setTab('recent')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg font-display font-bold text-[11px] sm:text-xs transition-all cursor-pointer ${
                    tab === 'recent'
                      ? 'bg-sky-500/20 border border-sky-400/55 text-sky-200'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <History className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">RECENT ({recentPlayers.length})</span>
                </button>
              </div>

              {/* TAB 1: FRIENDS LIST */}
              {tab === 'friends' && (
                <div className="space-y-2">
                  {sortedFriends.length === 0 ? (
                    <div className="rounded-xl bg-[#0b162a] border border-slate-800 p-6 text-center text-xs sm:text-sm text-slate-400">
                      No friends added yet. Share your Player ID{' '}
                      <span className="font-mono-num text-cyan-300">{profile.playerId}</span> or
                      search a friend&apos;s ID above!
                    </div>
                  ) : (
                    sortedFriends.map((friend) => {
                      const p = getPresenceBadge(presenceByUid[friend.friendUid]);
                      const canInvite = p.status === 'online' || p.status === 'in-game';
                      const confirming = confirmRemovePairId === friend.pairId;
                      return (
                        <div
                          key={friend.pairId}
                          className="rounded-xl bg-[#0c172c] border border-slate-700/80 p-3 flex flex-wrap items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${p.dotClass}`} />
                              <span className="font-display font-bold text-sm text-white truncate">
                                {friend.friendCallsign}
                              </span>
                              <span className="font-mono-num text-[11px] text-cyan-300">
                                {friend.friendPlayerId}
                              </span>
                            </div>
                            <div className={`text-[11px] font-semibold mt-0.5 ml-4.5 ${p.textClass}`}>
                              {p.label}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 ml-auto">
                            {confirming ? (
                              <>
                                <span className="text-[11px] text-rose-200 font-semibold">
                                  Remove friend?
                                </span>
                                <button
                                  type="button"
                                  disabled={busyKey === `remove-${friend.pairId}`}
                                  onClick={() =>
                                    void runAction(
                                      `remove-${friend.pairId}`,
                                      async () => {
                                        await onRemoveFriend(friend);
                                        setConfirmRemovePairId(null);
                                      },
                                      `Removed ${friend.friendCallsign} from friends.`,
                                    )
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-display font-bold text-xs cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemovePairId(null)}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-display font-semibold text-xs cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={!canInvite || busyKey === `invite-${friend.friendUid}`}
                                  onClick={() =>
                                    void runAction(
                                      `invite-${friend.friendUid}`,
                                      () =>
                                        onInviteFriendToRoom(
                                          friend.friendUid,
                                          friend.friendCallsign,
                                        ),
                                      activeRoomCode
                                        ? `Room ${activeRoomCode} invite sent to ${friend.friendCallsign}!`
                                        : `Created room & invited ${friend.friendCallsign}!`,
                                    )
                                  }
                                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-display font-bold text-xs cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  <span>{canInvite ? 'INVITE' : 'OFFLINE'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemovePairId(friend.pairId)}
                                  aria-label={`Remove ${friend.friendCallsign}`}
                                  className="flex items-center justify-center w-8 h-8 rounded-lg bg-[#081224] hover:bg-rose-500/20 border border-slate-700 hover:border-rose-400/60 text-slate-400 hover:text-rose-200 cursor-pointer"
                                >
                                  <UserMinus className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* TAB 2: FRIEND REQUESTS */}
              {tab === 'requests' && (
                <div className="space-y-3">
                  <div>
                    <div className="text-[11px] font-display font-bold tracking-wider text-violet-300 mb-1.5">
                      INCOMING REQUESTS ({incomingRequests.length})
                    </div>
                    {incomingRequests.length === 0 ? (
                      <div className="rounded-xl bg-[#0b162a] border border-slate-800 p-4 text-xs text-slate-400">
                        No pending incoming friend requests.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {incomingRequests.map((req) => (
                          <div
                            key={req.pairId}
                            className="rounded-xl bg-[#0c172c] border border-violet-500/40 p-3 flex flex-wrap items-center justify-between gap-2"
                          >
                            <div>
                              <div className="font-display font-bold text-sm text-white">
                                {req.fromCallsign}
                              </div>
                              <div className="font-mono-num text-xs text-cyan-300">
                                {req.fromPlayerId}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busyKey === `accept-${req.pairId}`}
                                onClick={() =>
                                  void runAction(
                                    `accept-${req.pairId}`,
                                    () => onAcceptFriendRequest(req),
                                    `${req.fromCallsign} added to your Friends list!`,
                                  )
                                }
                                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-display font-bold text-xs cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Accept</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyKey === `reject-${req.pairId}`}
                                onClick={() =>
                                  void runAction(
                                    `reject-${req.pairId}`,
                                    () => onRejectOrCancelRequest(req),
                                    'Friend request rejected.',
                                  )
                                }
                                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/25 border border-slate-600 hover:border-rose-400 text-slate-200 font-display font-bold text-xs cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="text-[11px] font-display font-bold tracking-wider text-slate-400 mb-1.5">
                      SENT REQUESTS ({outgoingRequests.length})
                    </div>
                    {outgoingRequests.length === 0 ? (
                      <div className="rounded-xl bg-[#0b162a] border border-slate-800 p-4 text-xs text-slate-400">
                        No outgoing pending requests.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {outgoingRequests.map((req) => (
                          <div
                            key={req.pairId}
                            className="rounded-xl bg-[#0b162a] border border-slate-800 p-3 flex items-center justify-between gap-2"
                          >
                            <div>
                              <div className="font-display font-bold text-sm text-slate-200">
                                {req.toCallsign}
                              </div>
                              <div className="font-mono-num text-xs text-slate-400">
                                {req.toPlayerId} · Pending acceptance
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={busyKey === `cancel-${req.pairId}`}
                              onClick={() =>
                                void runAction(
                                  `cancel-${req.pairId}`,
                                  () => onRejectOrCancelRequest(req),
                                  'Cancelled friend request.',
                                )
                              }
                              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/25 border border-slate-700 text-slate-300 font-display font-semibold text-xs cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: GAME INVITATIONS */}
              {tab === 'invites' && (
                <div className="space-y-3">
                  <div>
                    <div className="text-[11px] font-display font-bold tracking-wider text-emerald-300 mb-1.5">
                      PENDING ROOM INVITATIONS ({incomingInvites.length})
                    </div>
                    {incomingInvites.length === 0 ? (
                      <div className="rounded-xl bg-[#0b162a] border border-slate-800 p-4 text-xs text-slate-400">
                        No pending game invitations. Online friends can invite you directly to their room!
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {incomingInvites.map((inv) => (
                          <div
                            key={inv.inviteId}
                            className="rounded-xl bg-[#0c1a30] border border-emerald-400/50 p-3 flex flex-wrap items-center justify-between gap-2.5"
                          >
                            <div className="flex items-center gap-2.5">
                              <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center shrink-0">
                                <Gamepad2 className="w-4 h-4 text-emerald-300" />
                              </div>
                              <div>
                                <div className="font-display font-bold text-sm text-white">
                                  {inv.fromCallsign}{' '}
                                  <span className="font-mono-num text-xs font-normal text-cyan-300">
                                    ({inv.fromPlayerId})
                                  </span>
                                </div>
                                <div className="text-xs text-slate-300">
                                  Sector {String(inv.levelNumber).padStart(2, '0')} · Room{' '}
                                  <span className="font-mono-num font-bold text-emerald-300">
                                    {inv.roomCode}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 ml-auto">
                              <button
                                type="button"
                                disabled={busyKey === `inv-accept-${inv.inviteId}`}
                                onClick={() =>
                                  void runAction(`inv-accept-${inv.inviteId}`, () =>
                                    onAcceptGameInvite(inv),
                                  )
                                }
                                className="flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-display font-bold text-xs cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Accept</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyKey === `inv-decline-${inv.inviteId}`}
                                onClick={() =>
                                  void runAction(
                                    `inv-decline-${inv.inviteId}`,
                                    () => onDeclineGameInvite(inv),
                                    'Invitation declined.',
                                  )
                                }
                                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/25 border border-slate-600 hover:border-rose-400 text-slate-200 font-display font-bold text-xs cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Decline</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {outgoingInvites.length > 0 && (
                    <div>
                      <div className="text-[11px] font-display font-bold tracking-wider text-slate-400 mb-1.5">
                        SENT INVITATIONS ({outgoingInvites.length})
                      </div>
                      <div className="space-y-2">
                        {outgoingInvites.map((inv) => (
                          <div
                            key={inv.inviteId}
                            className="rounded-xl bg-[#0b162a] border border-slate-800 p-3 flex items-center justify-between gap-2 text-xs text-slate-300"
                          >
                            <span>
                              Room <span className="font-mono-num text-cyan-300">{inv.roomCode}</span>{' '}
                              · Sector {String(inv.levelNumber).padStart(2, '0')}
                            </span>
                            <span className="text-amber-300 font-display font-semibold">
                              Waiting for response
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: RECENT PLAYERS */}
              {tab === 'recent' && (
                <div className="space-y-2">
                  {recentPlayers.length === 0 ? (
                    <div className="rounded-xl bg-[#0b162a] border border-slate-800 p-6 text-center text-xs sm:text-sm text-slate-400">
                      No recent multiplayer teammates yet. Play an online match to record teammates here!
                    </div>
                  ) : (
                    recentPlayers.map((rp) => {
                      const isFriend = friendUidSet.has(rp.peerUid);
                      const outgoing = outgoingReqByToUid.has(rp.peerUid);
                      const incoming = incomingReqByFromUid.get(rp.peerUid);
                      const p = getPresenceBadge(presenceByUid[rp.peerUid]);
                      return (
                        <div
                          key={rp.peerUid}
                          className="rounded-xl bg-[#0c172c] border border-slate-700/80 p-3 flex flex-wrap items-center justify-between gap-2.5"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              {isFriend && (
                                <span className={`w-2 h-2 rounded-full ${p.dotClass}`} />
                              )}
                              <span className="font-display font-bold text-sm text-white">
                                {rp.peerCallsign}
                              </span>
                              <span className="font-mono-num text-xs text-cyan-300">
                                {rp.peerPlayerId}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              Last match: Sector {String(rp.lastLevelNumber).padStart(2, '0')} · Room{' '}
                              <span className="font-mono-num">{rp.lastRoomCode}</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 ml-auto">
                            {isFriend ? (
                              <button
                                type="button"
                                disabled={
                                  (p.status !== 'online' && p.status !== 'in-game') ||
                                  busyKey === `recent-inv-${rp.peerUid}`
                                }
                                onClick={() =>
                                  void runAction(
                                    `recent-inv-${rp.peerUid}`,
                                    () => onInviteFriendToRoom(rp.peerUid, rp.peerCallsign),
                                    `Invitation sent to ${rp.peerCallsign}!`,
                                  )
                                }
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-display font-bold text-xs cursor-pointer disabled:cursor-not-allowed"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>
                                  {p.status === 'online' || p.status === 'in-game'
                                    ? 'Invite'
                                    : 'Friend'}
                                </span>
                              </button>
                            ) : incoming ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void runAction(
                                    `recent-acc-${rp.peerUid}`,
                                    () => onAcceptFriendRequest(incoming),
                                    `${rp.peerCallsign} added to Friends!`,
                                  )
                                }
                                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-xs cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Accept Request</span>
                              </button>
                            ) : outgoing ? (
                              <span className="text-xs font-display font-semibold text-amber-300">
                                Request Sent
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={busyKey === `recent-add-${rp.peerUid}`}
                                onClick={() =>
                                  void runAction(
                                    `recent-add-${rp.peerUid}`,
                                    () =>
                                      onSendFriendRequest({
                                        uid: rp.peerUid,
                                        playerId: rp.peerPlayerId,
                                        callsign: rp.peerCallsign,
                                        equippedSkinId: rp.peerSkinId,
                                      }),
                                    `Friend request sent to ${rp.peerCallsign}!`,
                                  )
                                }
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-white font-display font-bold text-xs cursor-pointer"
                              >
                                <UserPlus className="w-3.5 h-3.5" />
                                <span>Add Friend</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
};
