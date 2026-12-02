import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { multiplayerClient } from './multiplayerClient';

export const PLAYER_ID_REGEX = /^GRV-[A-Z0-9]{6}$/;
export const VALID_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
export const ROOM_CODE_REGEX = /^[0-9]{6}$/;
export const CALLSIGN_MAX_LEN = 18;
export const SKIN_ID_MAX_LEN = 64;

const PLAYER_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface PlayerProfile {
  uid: string;
  playerId: string;
  callsign: string;
  equippedSkinId: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface PlayerDirectoryEntry {
  uid: string;
  playerId: string;
  callsign: string;
  equippedSkinId: string;
}

export interface FriendRequestRecord {
  pairId: string;
  uidA: string;
  uidB: string;
  fromUid: string;
  toUid: string;
  fromPlayerId: string;
  fromCallsign: string;
  toPlayerId: string;
  toCallsign: string;
  status: 'pending';
  createdAtMs: number;
}

export interface FriendshipRecord {
  pairId: string;
  friendUid: string;
  friendPlayerId: string;
  friendCallsign: string;
  friendSkinId?: string;
  createdAtMs: number;
}

export interface GameInviteRecord {
  inviteId: string;
  pairId: string;
  fromUid: string;
  toUid: string;
  fromPlayerId: string;
  fromCallsign: string;
  roomCode: string;
  levelNumber: number;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  createdAtMs: number;
}

export interface RecentPlayerRecord {
  peerUid: string;
  peerPlayerId: string;
  peerCallsign: string;
  peerSkinId: string;
  lastLevelNumber: number;
  lastRoomCode: string;
  lastPlayedAtMs: number;
}

export function orderedPairId(uid1: string, uid2: string): string {
  return uid1 < uid2 ? `${uid1}_${uid2}` : `${uid2}_${uid1}`;
}

export function sanitizeCallsignInput(raw: string, fallback = 'Pilot'): string {
  const cleaned = raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, CALLSIGN_MAX_LEN);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function sanitizeSkinIdInput(raw: string): string {
  const cleaned = raw.trim().slice(0, SKIN_ID_MAX_LEN);
  return VALID_ID_REGEX.test(cleaned) ? cleaned : 'vanguard';
}

export function normalizePlayerIdInput(raw: string): string {
  const upper = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!upper) return '';
  if (upper.startsWith('GRV-')) return upper.slice(0, 10);
  if (/^[A-Z0-9]{6}$/.test(upper)) return `GRV-${upper}`;
  return upper.slice(0, 10);
}

function generateRandomPlayerId(): string {
  let code = '';
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 6; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < 6; i++) {
    code += PLAYER_ID_ALPHABET[bytes[i] % PLAYER_ID_ALPHABET.length];
  }
  return `GRV-${code}`;
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export async function ensurePlayerProfile(
  user: User,
  desiredCallsign: string,
  equippedSkinId: string,
): Promise<PlayerProfile> {
  const uid = user.uid;
  const callsign = sanitizeCallsignInput(
    desiredCallsign || user.displayName || 'Pilot',
    'Pilot',
  );
  const skinId = sanitizeSkinIdInput(equippedSkinId);
  const profilePath = `players/${uid}`;
  const profileRef = doc(db, 'players', uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(profileRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  if (existingSnap.exists()) {
    const data = existingSnap.data();
    const playerId = String(data.playerId ?? '');
    const currentCallsign = String(data.callsign ?? callsign);
    const currentSkinId = String(data.equippedSkinId ?? skinId);

    if (
      PLAYER_ID_REGEX.test(playerId) &&
      (currentCallsign !== callsign || currentSkinId !== skinId)
    ) {
      const dirRef = doc(db, 'playerDirectory', playerId);
      const batch = writeBatch(db);
      batch.update(profileRef, {
        callsign,
        equippedSkinId: skinId,
        updatedAt: serverTimestamp(),
      });
      batch.update(dirRef, {
        callsign,
        equippedSkinId: skinId,
        updatedAt: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, profilePath);
      }
    }

    return {
      uid,
      playerId,
      callsign,
      equippedSkinId: skinId,
      createdAt: toMillis(data.createdAt),
      updatedAt: Date.now(),
    };
  }

  for (let attempt = 0; attempt < 6; attempt++) {
    const candidateId = generateRandomPlayerId();
    const dirRef = doc(db, 'playerDirectory', candidateId);
    try {
      const existingDir = await getDoc(dirRef);
      if (existingDir.exists()) continue;
    } catch {
      // ignore and attempt atomic create
    }

    const batch = writeBatch(db);
    batch.set(profileRef, {
      uid,
      playerId: candidateId,
      callsign,
      equippedSkinId: skinId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(dirRef, {
      uid,
      playerId: candidateId,
      callsign,
      equippedSkinId: skinId,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      return {
        uid,
        playerId: candidateId,
        callsign,
        equippedSkinId: skinId,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    } catch (error) {
      if (attempt === 5) {
        handleFirestoreError(error, OperationType.CREATE, profilePath);
      }
    }
  }

  throw new Error('Could not allocate a unique Player ID.');
}

export async function syncProfileMetadata(
  profile: PlayerProfile,
  nextCallsign: string,
  nextSkinId: string,
): Promise<PlayerProfile> {
  const callsign = sanitizeCallsignInput(nextCallsign, profile.callsign);
  const skinId = sanitizeSkinIdInput(nextSkinId);
  if (callsign === profile.callsign && skinId === profile.equippedSkinId) {
    return profile;
  }

  const profileRef = doc(db, 'players', profile.uid);
  const dirRef = doc(db, 'playerDirectory', profile.playerId);
  const batch = writeBatch(db);
  batch.update(profileRef, {
    callsign,
    equippedSkinId: skinId,
    updatedAt: serverTimestamp(),
  });
  batch.update(dirRef, {
    callsign,
    equippedSkinId: skinId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `players/${profile.uid}`);
  }

  return {
    ...profile,
    callsign,
    equippedSkinId: skinId,
    updatedAt: Date.now(),
  };
}

export async function lookupPlayerById(rawInput: string): Promise<PlayerDirectoryEntry | null> {
  const playerId = normalizePlayerIdInput(rawInput);
  if (!PLAYER_ID_REGEX.test(playerId)) {
    throw new Error('Enter a valid Player ID (example: GRV-7K9P2M).');
  }

  const path = `playerDirectory/${playerId}`;
  try {
    const snap = await getDoc(doc(db, 'playerDirectory', playerId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      uid: String(data.uid),
      playerId: String(data.playerId),
      callsign: String(data.callsign),
      equippedSkinId: String(data.equippedSkinId ?? 'vanguard'),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function sendFriendRequest(
  myProfile: PlayerProfile,
  target: PlayerDirectoryEntry,
): Promise<void> {
  if (target.uid === myProfile.uid) {
    throw new Error('You cannot send a friend request to yourself.');
  }
  const [uidA, uidB] =
    myProfile.uid < target.uid
      ? [myProfile.uid, target.uid]
      : [target.uid, myProfile.uid];
  const pairId = `${uidA}_${uidB}`;

  try {
    const existingFriend = await getDoc(doc(db, 'friendships', pairId));
    if (existingFriend.exists()) {
      throw new Error(`${target.callsign} is already in your Friends list.`);
    }
    const existingReq = await getDoc(doc(db, 'friendRequests', pairId));
    if (existingReq.exists()) {
      const reqData = existingReq.data();
      if (reqData.fromUid === myProfile.uid) {
        throw new Error(`Friend request already sent to ${target.callsign}.`);
      }
      throw new Error(`${target.callsign} already sent you a friend request — check Pending Requests!`);
    }
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, `friendRequests/${pairId}`);
  }

  const path = `friendRequests/${pairId}`;
  try {
    await setDoc(doc(db, 'friendRequests', pairId), {
      pairId,
      uidA,
      uidB,
      fromUid: myProfile.uid,
      toUid: target.uid,
      fromPlayerId: myProfile.playerId,
      fromCallsign: sanitizeCallsignInput(myProfile.callsign),
      toPlayerId: target.playerId,
      toCallsign: sanitizeCallsignInput(target.callsign),
      status: 'pending',
      createdAt: serverTimestamp(),
    });
    multiplayerClient.notifyFriendEvent(target.uid, 'friend_request');
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function acceptFriendRequest(
  myProfile: PlayerProfile,
  req: FriendRequestRecord,
): Promise<void> {
  if (req.toUid !== myProfile.uid) {
    throw new Error('Only the recipient can accept this friend request.');
  }
  const isMyUidA = req.uidA === myProfile.uid;
  const playerAId = isMyUidA ? myProfile.playerId : req.fromPlayerId;
  const playerACallsign = isMyUidA
    ? sanitizeCallsignInput(myProfile.callsign)
    : sanitizeCallsignInput(req.fromCallsign);
  const playerBId = isMyUidA ? req.fromPlayerId : myProfile.playerId;
  const playerBCallsign = isMyUidA
    ? sanitizeCallsignInput(req.fromCallsign)
    : sanitizeCallsignInput(myProfile.callsign);

  const batch = writeBatch(db);
  batch.set(doc(db, 'friendships', req.pairId), {
    pairId: req.pairId,
    uidA: req.uidA,
    uidB: req.uidB,
    playerAId,
    playerACallsign,
    playerBId,
    playerBCallsign,
    acceptedBy: myProfile.uid,
    createdAt: serverTimestamp(),
  });
  batch.delete(doc(db, 'friendRequests', req.pairId));

  try {
    await batch.commit();
    multiplayerClient.notifyFriendEvent(req.fromUid, 'friend_accepted');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `friendships/${req.pairId}`);
  }
}

export async function rejectOrCancelFriendRequest(pairId: string): Promise<void> {
  const path = `friendRequests/${pairId}`;
  try {
    await deleteDoc(doc(db, 'friendRequests', pairId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeFriendship(pairId: string, friendUid: string): Promise<void> {
  const path = `friendships/${pairId}`;
  try {
    await deleteDoc(doc(db, 'friendships', pairId));
    multiplayerClient.notifyFriendEvent(friendUid, 'friend_removed');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function sendGameInvitation(
  myProfile: PlayerProfile,
  friendUid: string,
  roomCode: string,
  levelNumber: number,
): Promise<string> {
  if (!ROOM_CODE_REGEX.test(roomCode)) {
    throw new Error('Invalid 6-digit multiplayer room code.');
  }
  const safeLevel = Math.max(1, Math.min(100, Math.round(levelNumber)));
  const pairId = orderedPairId(myProfile.uid, friendUid);
  const inviteId = `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `gameInvites/${inviteId}`;

  try {
    await setDoc(doc(db, 'gameInvites', inviteId), {
      inviteId,
      pairId,
      fromUid: myProfile.uid,
      toUid: friendUid,
      fromPlayerId: myProfile.playerId,
      fromCallsign: sanitizeCallsignInput(myProfile.callsign),
      roomCode,
      levelNumber: safeLevel,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    multiplayerClient.sendGameInvitePush(friendUid, inviteId, roomCode, safeLevel);
    return inviteId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function respondToGameInvitation(
  invite: GameInviteRecord,
  response: 'accepted' | 'declined',
): Promise<void> {
  const path = `gameInvites/${invite.inviteId}`;
  try {
    await updateDoc(doc(db, 'gameInvites', invite.inviteId), {
      status: response,
      updatedAt: serverTimestamp(),
    });
    multiplayerClient.respondGameInvitePush(
      invite.fromUid,
      invite.inviteId,
      response,
      invite.roomCode,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordRecentTeammate(
  myUid: string,
  peer: {
    uid: string;
    playerId: string;
    callsign: string;
    skinId: string;
    levelNumber: number;
    roomCode: string;
  },
): Promise<void> {
  if (
    !myUid ||
    !peer.uid ||
    peer.uid === myUid ||
    !PLAYER_ID_REGEX.test(peer.playerId) ||
    !ROOM_CODE_REGEX.test(peer.roomCode)
  ) {
    return;
  }
  const path = `players/${myUid}/recentPlayers/${peer.uid}`;
  try {
    await setDoc(doc(db, 'players', myUid, 'recentPlayers', peer.uid), {
      peerUid: peer.uid,
      peerPlayerId: peer.playerId,
      peerCallsign: sanitizeCallsignInput(peer.callsign),
      peerSkinId: sanitizeSkinIdInput(peer.skinId),
      lastLevelNumber: Math.max(1, Math.min(100, Math.round(peer.levelNumber))),
      lastRoomCode: peer.roomCode,
      lastPlayedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal background telemetry for recent players
  }
}

export interface SocialSubscriptionsCallbacks {
  onFriends: (friends: FriendshipRecord[]) => void;
  onIncomingRequests: (requests: FriendRequestRecord[]) => void;
  onOutgoingRequests: (requests: FriendRequestRecord[]) => void;
  onIncomingInvites: (invites: GameInviteRecord[]) => void;
  onOutgoingInvites: (invites: GameInviteRecord[]) => void;
  onRecentPlayers: (recent: RecentPlayerRecord[]) => void;
  onError: (message: string) => void;
}

export function subscribeToSocialGraph(
  uid: string,
  callbacks: SocialSubscriptionsCallbacks,
): () => void {
  const mapFriendsA = new Map<string, FriendshipRecord>();
  const mapFriendsB = new Map<string, FriendshipRecord>();
  const profileCache = new Map<string, { callsign: string; skinId: string }>();

  const emitFriends = () => {
    const merged = new Map<string, FriendshipRecord>();
    for (const [k, v] of mapFriendsA.entries()) merged.set(k, v);
    for (const [k, v] of mapFriendsB.entries()) merged.set(k, v);
    const list = Array.from(merged.values()).map((f) => {
      const cached = profileCache.get(f.friendUid);
      return cached
        ? { ...f, friendCallsign: cached.callsign, friendSkinId: cached.skinId }
        : f;
    });
    list.sort((a, b) => a.friendCallsign.localeCompare(b.friendCallsign));
    callbacks.onFriends(list);

    const friendUids = list.map((f) => f.friendUid);
    multiplayerClient.subscribeFriendPresence(friendUids);

    // Refresh live friend profile callsigns/skins in background
    for (const f of list) {
      if (!profileCache.has(f.friendUid)) {
        void getDoc(doc(db, 'players', f.friendUid))
          .then((snap) => {
            if (snap.exists()) {
              const d = snap.data();
              profileCache.set(f.friendUid, {
                callsign: String(d.callsign ?? f.friendCallsign),
                skinId: String(d.equippedSkinId ?? 'vanguard'),
              });
              const updated = Array.from(merged.values()).map((item) => {
                const c = profileCache.get(item.friendUid);
                return c ? { ...item, friendCallsign: c.callsign, friendSkinId: c.skinId } : item;
              });
              updated.sort((a, b) => a.friendCallsign.localeCompare(b.friendCallsign));
              callbacks.onFriends(updated);
            }
          })
          .catch(() => {
            // ignore transient single-doc read errors
          });
      }
    }
  };

  const unsubFriendsA = onSnapshot(
    query(collection(db, 'friendships'), where('uidA', '==', uid)),
    (snap) => {
      mapFriendsA.clear();
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        mapFriendsA.set(docSnap.id, {
          pairId: docSnap.id,
          friendUid: String(d.uidB),
          friendPlayerId: String(d.playerBId),
          friendCallsign: String(d.playerBCallsign),
          createdAtMs: toMillis(d.createdAt),
        });
      });
      emitFriends();
    },
    (err) => {
      callbacks.onError('Unable to sync friends list.');
      handleFirestoreError(err, OperationType.LIST, 'friendships');
    },
  );

  const unsubFriendsB = onSnapshot(
    query(collection(db, 'friendships'), where('uidB', '==', uid)),
    (snap) => {
      mapFriendsB.clear();
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        mapFriendsB.set(docSnap.id, {
          pairId: docSnap.id,
          friendUid: String(d.uidA),
          friendPlayerId: String(d.playerAId),
          friendCallsign: String(d.playerACallsign),
          createdAtMs: toMillis(d.createdAt),
        });
      });
      emitFriends();
    },
    (err) => {
      callbacks.onError('Unable to sync friends list.');
      handleFirestoreError(err, OperationType.LIST, 'friendships');
    },
  );

  const mapReq = (docSnap: { id: string; data: () => Record<string, unknown> }): FriendRequestRecord => {
    const d = docSnap.data();
    return {
      pairId: docSnap.id,
      uidA: String(d.uidA),
      uidB: String(d.uidB),
      fromUid: String(d.fromUid),
      toUid: String(d.toUid),
      fromPlayerId: String(d.fromPlayerId),
      fromCallsign: String(d.fromCallsign),
      toPlayerId: String(d.toPlayerId),
      toCallsign: String(d.toCallsign),
      status: 'pending',
      createdAtMs: toMillis(d.createdAt),
    };
  };

  const unsubIncomingReq = onSnapshot(
    query(collection(db, 'friendRequests'), where('toUid', '==', uid)),
    (snap) => {
      const list: FriendRequestRecord[] = [];
      snap.forEach((docSnap) => list.push(mapReq(docSnap)));
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      callbacks.onIncomingRequests(list);
    },
    (err) => {
      callbacks.onError('Unable to sync incoming friend requests.');
      handleFirestoreError(err, OperationType.LIST, 'friendRequests');
    },
  );

  const unsubOutgoingReq = onSnapshot(
    query(collection(db, 'friendRequests'), where('fromUid', '==', uid)),
    (snap) => {
      const list: FriendRequestRecord[] = [];
      snap.forEach((docSnap) => list.push(mapReq(docSnap)));
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      callbacks.onOutgoingRequests(list);
    },
    (err) => {
      callbacks.onError('Unable to sync outgoing friend requests.');
      handleFirestoreError(err, OperationType.LIST, 'friendRequests');
    },
  );

  const mapInvite = (docSnap: { id: string; data: () => Record<string, unknown> }): GameInviteRecord => {
    const d = docSnap.data();
    return {
      inviteId: docSnap.id,
      pairId: String(d.pairId),
      fromUid: String(d.fromUid),
      toUid: String(d.toUid),
      fromPlayerId: String(d.fromPlayerId),
      fromCallsign: String(d.fromCallsign),
      roomCode: String(d.roomCode),
      levelNumber: Number(d.levelNumber ?? 1),
      status: (d.status as GameInviteRecord['status']) ?? 'pending',
      createdAtMs: toMillis(d.createdAt),
    };
  };

  const unsubIncomingInvites = onSnapshot(
    query(collection(db, 'gameInvites'), where('toUid', '==', uid)),
    (snap) => {
      const list: GameInviteRecord[] = [];
      snap.forEach((docSnap) => {
        const inv = mapInvite(docSnap);
        if (inv.status === 'pending') list.push(inv);
      });
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      callbacks.onIncomingInvites(list);
    },
    (err) => {
      callbacks.onError('Unable to sync game invitations.');
      handleFirestoreError(err, OperationType.LIST, 'gameInvites');
    },
  );

  const unsubOutgoingInvites = onSnapshot(
    query(collection(db, 'gameInvites'), where('fromUid', '==', uid)),
    (snap) => {
      const list: GameInviteRecord[] = [];
      snap.forEach((docSnap) => {
        const inv = mapInvite(docSnap);
        if (inv.status === 'pending') list.push(inv);
      });
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      callbacks.onOutgoingInvites(list);
    },
    (err) => {
      callbacks.onError('Unable to sync sent game invitations.');
      handleFirestoreError(err, OperationType.LIST, 'gameInvites');
    },
  );

  const unsubRecent = onSnapshot(
    collection(db, 'players', uid, 'recentPlayers'),
    (snap) => {
      const list: RecentPlayerRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        list.push({
          peerUid: docSnap.id,
          peerPlayerId: String(d.peerPlayerId),
          peerCallsign: String(d.peerCallsign),
          peerSkinId: String(d.peerSkinId ?? 'vanguard'),
          lastLevelNumber: Number(d.lastLevelNumber ?? 1),
          lastRoomCode: String(d.lastRoomCode ?? '000000'),
          lastPlayedAtMs: toMillis(d.lastPlayedAt),
        });
      });
      list.sort((a, b) => b.lastPlayedAtMs - a.lastPlayedAtMs);
      callbacks.onRecentPlayers(list.slice(0, 25));
    },
    (err) => {
      callbacks.onError('Unable to sync recent players.');
      handleFirestoreError(err, OperationType.LIST, `players/${uid}/recentPlayers`);
    },
  );

  return () => {
    unsubFriendsA();
    unsubFriendsB();
    unsubIncomingReq();
    unsubOutgoingReq();
    unsubIncomingInvites();
    unsubOutgoingInvites();
    unsubRecent();
  };
}
