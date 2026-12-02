import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { COOP_MISSIONS, getCoopMissionByNumber } from './src/game/coopMissions';
import { CoopRoomStateSync, RoomMode } from './src/game/multiplayerTypes';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type GravityDir = 'down' | 'up' | 'left' | 'right';
type RoomStatus = 'waiting' | 'playing' | 'finished';
type PresenceStatus = 'online' | 'in-game' | 'offline';

interface PlayerAppearanceWire {
  skinId: string;
  armorId: string;
  effectId: string;
  primaryColorId: string;
  accentColorId: string;
}

interface Vec3Wire {
  x: number;
  y: number;
  z: number;
}

interface RoomChatMessageWire {
  id: string;
  clientId: string;
  uid?: string;
  name: string;
  text: string;
  ts: number;
}

interface ServerMember {
  clientId: string;
  reconnectToken: string;
  uid?: string;
  playerId?: string;
  name: string;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  disconnectedAt: number | null;
  graceTimer: ReturnType<typeof setTimeout> | null;
  appearance: PlayerAppearanceWire;
  score: number;
  finished: boolean;
  finishTime: number | null;
  deaths: number;
}

interface ServerCoopState {
  heldSwitchesByClient: Map<string, Set<string>>;
  latchedSwitches: Set<string>;
  completedSyncGroups: Set<string>;
  openedDoors: Set<string>;
  collectedCrystalIds: Set<string>;
  collectedCoinIds: Set<string>;
  downedPlayers: Map<string, Vec3Wire>;
  playersAtPortal: Set<string>;
  revivesCount: number;
  bothDowned: boolean;
}

interface ServerRoom {
  code: string;
  mode: RoomMode;
  status: RoomStatus;
  levelNumber: number;
  hostId: string;
  startedAt: number | null;
  winnerId: string | null;
  members: ServerMember[];
  chatHistory: RoomChatMessageWire[];
  coopState: ServerCoopState | null;
  createdAt: number;
  lastActivityAt: number;
}

interface ClientSession {
  clientId: string;
  ws: WebSocket;
  roomCode: string | null;
  isAlive: boolean;
  uid: string | null;
  playerId: string | null;
  callsign: string;
  presenceStatus: 'online' | 'in-game';
  levelNumber: number | undefined;
  watchedUids: Set<string>;
  chatTimestamps: number[];
  lastChatAt: number;
  recentTexts: Array<{ text: string; ts: number }>;
}

interface PresenceSnapshotEntry {
  uid: string;
  status: PresenceStatus;
  levelNumber?: number;
  roomCode?: string | null;
  updatedAt: number;
}

export type TokenVerifier = (idToken: string) => Promise<{ uid: string }>;

const DEFAULT_APPEARANCE_WIRE: PlayerAppearanceWire = {
  skinId: 'vanguard',
  armorId: 'standard-mk1',
  effectId: 'cryo-cyan',
  primaryColorId: 'skin-default',
  accentColorId: 'effect-default',
};

const PORT = Number(process.env.PORT) || 3000;
const MAX_PLAYERS_PER_ROOM = 2;
const MAX_CHAT_HISTORY = 50;
const MAX_CHAT_LENGTH = 160;
const CHAT_MIN_INTERVAL_MS = 700;
const CHAT_WINDOW_MS = 6000;
const CHAT_WINDOW_MAX = 5;
const CHAT_DUPLICATE_WINDOW_MS = 15000;
const CHAT_DUPLICATE_MAX = 3;
const MAX_WATCHED_FRIENDS = 100;

function createDefaultTokenVerifier(): TokenVerifier {
  let projectId: string | undefined;
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        projectId = parsed.projectId;
      }
    }
  } catch {
    // ignore config read issues
  }

  if (projectId) {
    const app = getApps().length ? getApp() : initializeApp({ projectId });
    const adminAuth = getAuth(app);
    return async (idToken: string) => {
      const decoded = await adminAuth.verifyIdToken(idToken);
      return { uid: decoded.uid };
    };
  }

  return async () => {
    throw new Error('Firebase project is not configured on this server.');
  };
}

function sanitizeName(raw: unknown, fallback = 'Pilot'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\r\n\t\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 18);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizePlayerId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return /^GRV-[A-Z0-9]{6}$/.test(cleaned) ? cleaned : null;
}

function sanitizeUid(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  return /^[a-zA-Z0-9_\-]{1,128}$/.test(cleaned) ? cleaned : null;
}

function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CHAT_LENGTH);
}

function sanitizeAppearance(raw: unknown): PlayerAppearanceWire {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_APPEARANCE_WIRE };
  const obj = raw as Record<string, unknown>;
  return {
    skinId: typeof obj.skinId === 'string' ? obj.skinId : DEFAULT_APPEARANCE_WIRE.skinId,
    armorId: typeof obj.armorId === 'string' ? obj.armorId : DEFAULT_APPEARANCE_WIRE.armorId,
    effectId: typeof obj.effectId === 'string' ? obj.effectId : DEFAULT_APPEARANCE_WIRE.effectId,
    primaryColorId:
      typeof obj.primaryColorId === 'string'
        ? obj.primaryColorId
        : DEFAULT_APPEARANCE_WIRE.primaryColorId,
    accentColorId:
      typeof obj.accentColorId === 'string'
        ? obj.accentColorId
        : DEFAULT_APPEARANCE_WIRE.accentColorId,
  };
}

function clampLevelNumber(raw: unknown, mode: RoomMode = 'versus', fallback = 1): number {
  const n = typeof raw === 'number' ? Math.round(raw) : fallback;
  if (!Number.isFinite(n)) return fallback;
  const maxLevel = mode === 'coop' ? COOP_MISSIONS.length : 100;
  return Math.max(1, Math.min(maxLevel, n));
}

function makeReconnectToken(): string {
  return crypto.randomBytes(16).toString('hex');
}

function createInitialCoopState(): ServerCoopState {
  return {
    heldSwitchesByClient: new Map(),
    latchedSwitches: new Set(),
    completedSyncGroups: new Set(),
    openedDoors: new Set(),
    collectedCrystalIds: new Set(),
    collectedCoinIds: new Set(),
    downedPlayers: new Map(),
    playersAtPortal: new Set(),
    revivesCount: 0,
    bothDowned: false,
  };
}

export async function createGravityServer(options?: {
  verifyToken?: TokenVerifier;
  enableVite?: boolean;
  reconnectGraceMs?: number;
}) {
  const verifyToken = options?.verifyToken ?? createDefaultTokenVerifier();
  const enableVite = options?.enableVite ?? true;
  const reconnectGraceMs = options?.reconnectGraceMs ?? 60_000;

  const clients = new Map<string, ClientSession>();
  const sessionsByUid = new Map<string, Set<string>>();
  const rooms = new Map<string, ServerRoom>();

  let nextClientSeq = 1;
  let nextChatSeq = 1;

  function makeClientId(): string {
    nextClientSeq += 1;
    return `p_${Date.now().toString(36)}_${nextClientSeq}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function generateUniqueRoomCode(): string {
    for (let attempt = 0; attempt < 200; attempt++) {
      const code = String(Math.floor(100000 + Math.random() * 900000));
      if (!rooms.has(code)) return code;
    }
    for (let codeNum = 100000; codeNum <= 999999; codeNum++) {
      const code = String(codeNum);
      if (!rooms.has(code)) return code;
    }
    return String(Math.floor(100000 + Math.random() * 900000));
  }

  function serializeCoopState(room: ServerRoom): CoopRoomStateSync | undefined {
    if (room.mode !== 'coop' || !room.coopState) return undefined;
    const cs = room.coopState;
    const heldUnion = new Set<string>();
    for (const set of cs.heldSwitchesByClient.values()) {
      for (const id of set) heldUnion.add(id);
    }
    const downedPlayers: Record<string, Vec3Wire> = {};
    for (const [cid, pos] of cs.downedPlayers.entries()) {
      downedPlayers[cid] = { ...pos };
    }
    return {
      latchedSwitches: Array.from(cs.latchedSwitches),
      heldSwitches: Array.from(heldUnion),
      completedSyncGroups: Array.from(cs.completedSyncGroups),
      openedDoors: Array.from(cs.openedDoors),
      collectedCrystalIds: Array.from(cs.collectedCrystalIds),
      collectedCoinIds: Array.from(cs.collectedCoinIds),
      downedPlayers,
      playersAtPortal: Array.from(cs.playersAtPortal),
      revivesCount: cs.revivesCount,
      bothDowned: cs.bothDowned,
    };
  }

  function serializeRoom(room: ServerRoom) {
    const coopState = serializeCoopState(room);
    return {
      code: room.code,
      mode: room.mode,
      status: room.status,
      levelNumber: room.levelNumber,
      hostId: room.hostId,
      startedAt: room.startedAt,
      winnerId: room.winnerId,
      members: room.members.map((m) => ({
        clientId: m.clientId,
        ...(m.uid ? { uid: m.uid } : {}),
        ...(m.playerId ? { playerId: m.playerId } : {}),
        name: m.name,
        isHost: m.isHost,
        ready: m.ready,
        connected: m.connected,
        appearance: { ...m.appearance },
        score: m.score,
        finished: m.finished,
        finishTime: m.finishTime,
        deaths: m.deaths,
      })),
      chatHistory: room.chatHistory.slice(-MAX_CHAT_HISTORY),
      ...(coopState ? { coopState } : {}),
    };
  }

  function sendJson(ws: WebSocket, payload: unknown) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function broadcastRoom(room: ServerRoom, payload: unknown, excludeClientId?: string) {
    const text = JSON.stringify(payload);
    for (const m of room.members) {
      if (excludeClientId && m.clientId === excludeClientId) continue;
      const client = clients.get(m.clientId);
      if (client && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(text);
      }
    }
  }

  function computePresenceForUid(uid: string): PresenceSnapshotEntry {
    const sessionIds = sessionsByUid.get(uid);
    if (!sessionIds || sessionIds.size === 0) {
      return {
        uid,
        status: 'offline',
        roomCode: null,
        updatedAt: Date.now(),
      };
    }

    let status: PresenceStatus = 'online';
    let levelNumber: number | undefined;
    let roomCode: string | null = null;

    for (const cid of sessionIds) {
      const sess = clients.get(cid);
      if (!sess) continue;
      if (sess.roomCode && !roomCode) {
        roomCode = sess.roomCode;
      }
      if (sess.presenceStatus === 'in-game') {
        status = 'in-game';
        if (typeof sess.levelNumber === 'number') {
          levelNumber = sess.levelNumber;
        }
      }
    }

    return {
      uid,
      status,
      ...(typeof levelNumber === 'number' ? { levelNumber } : {}),
      roomCode,
      updatedAt: Date.now(),
    };
  }

  function notifyPresenceWatchers(targetUid: string) {
    const info = computePresenceForUid(targetUid);
    const payload = JSON.stringify({
      type: 'friend_presence_update',
      info,
    });
    for (const sess of clients.values()) {
      if (sess.uid && sess.watchedUids.has(targetUid) && sess.ws.readyState === WebSocket.OPEN) {
        sess.ws.send(payload);
      }
    }
  }

  function sendToUid(uid: string, payload: unknown): number {
    const sessionIds = sessionsByUid.get(uid);
    if (!sessionIds || sessionIds.size === 0) return 0;
    const text = JSON.stringify(payload);
    let delivered = 0;
    for (const cid of sessionIds) {
      const sess = clients.get(cid);
      if (sess && sess.ws.readyState === WebSocket.OPEN) {
        sess.ws.send(text);
        delivered += 1;
      }
    }
    return delivered;
  }

  function detachSessionAuth(session: ClientSession) {
    if (!session.uid) return;
    const prevUid = session.uid;
    session.uid = null;
    session.playerId = null;
    const set = sessionsByUid.get(prevUid);
    if (set) {
      set.delete(session.clientId);
      if (set.size === 0) {
        sessionsByUid.delete(prevUid);
      }
    }
    notifyPresenceWatchers(prevUid);
  }

  function evaluateCoopState(room: ServerRoom): Set<string> {
    const active = new Set<string>();
    if (room.mode !== 'coop' || !room.coopState) return active;
    const cs = room.coopState;
    const mission = getCoopMissionByNumber(room.levelNumber);

    // Check simultaneous groups across distinct room members
    for (const group of mission.coopSimultaneousGroups ?? []) {
      if (cs.completedSyncGroups.has(group.id)) {
        cs.latchedSwitches.add(group.switchIds[0]);
        cs.latchedSwitches.add(group.switchIds[1]);
        continue;
      }
      const [swA, swB] = group.switchIds;
      const memberHeldEntries = room.members.map((m) => ({
        clientId: m.clientId,
        held: cs.heldSwitchesByClient.get(m.clientId) ?? new Set<string>(),
      }));
      let pairSatisfied = false;
      for (let i = 0; i < memberHeldEntries.length && !pairSatisfied; i++) {
        for (let j = 0; j < memberHeldEntries.length; j++) {
          if (i === j) continue;
          if (memberHeldEntries[i].held.has(swA) && memberHeldEntries[j].held.has(swB)) {
            pairSatisfied = true;
            break;
          }
        }
      }
      if (pairSatisfied) {
        cs.completedSyncGroups.add(group.id);
        cs.latchedSwitches.add(swA);
        cs.latchedSwitches.add(swB);
      }
    }

    for (const swId of cs.latchedSwitches) {
      active.add(swId);
    }
    for (const held of cs.heldSwitchesByClient.values()) {
      for (const swId of held) {
        active.add(swId);
      }
    }

    // Evaluate doors cleanly using mission definitions
    for (const door of mission.doors ?? []) {
      const crystalsMet =
        !door.requiredCrystals || cs.collectedCrystalIds.size >= door.requiredCrystals;
      const altSatisfied = Boolean(
        door.alternateUnlockSwitchIds?.some((id) => active.has(id)),
      );
      const reqSatisfied = door.requiredSwitchIds.every((id) => active.has(id));
      const switchesMet = altSatisfied || reqSatisfied;

      if (door.keepOpenWhileActive) {
        if (switchesMet && crystalsMet) {
          cs.openedDoors.add(door.id);
        } else {
          cs.openedDoors.delete(door.id);
        }
      } else if (switchesMet && crystalsMet) {
        cs.openedDoors.add(door.id);
      }
    }

    return active;
  }

  function clearMemberGraceTimer(member: ServerMember) {
    if (member.graceTimer) {
      clearTimeout(member.graceTimer);
      member.graceTimer = null;
    }
  }

  function finalizeMemberRemoval(room: ServerRoom, clientId: string, reason: 'left' | 'disconnected') {
    const idx = room.members.findIndex((m) => m.clientId === clientId);
    if (idx === -1) return;
    const [removed] = room.members.splice(idx, 1);
    clearMemberGraceTimer(removed);
    room.lastActivityAt = Date.now();

    if (room.coopState) {
      room.coopState.heldSwitchesByClient.delete(clientId);
      room.coopState.downedPlayers.delete(clientId);
      room.coopState.playersAtPortal.delete(clientId);
    }

    if (room.members.length === 0) {
      rooms.delete(room.code);
      return;
    }

    if (room.hostId === clientId) {
      const nextHost = room.members.find((m) => m.connected) ?? room.members[0];
      room.hostId = nextHost.clientId;
    }
    room.members.forEach((m, i) => {
      m.isHost = m.clientId === room.hostId || (i === 0 && !room.hostId);
    });

    if (room.status === 'playing') {
      room.status = 'waiting';
      room.startedAt = null;
      room.winnerId = null;
      room.coopState = null;
      room.members.forEach((m) => {
        m.ready = false;
        m.finished = false;
        m.finishTime = null;
        m.score = 0;
        m.deaths = 0;
      });
    }

    broadcastRoom(room, {
      type: 'peer_disconnected',
      clientId: removed.clientId,
      name: removed.name,
      reason,
    });
    broadcastRoom(room, {
      type: 'room_state',
      room: serializeRoom(room),
    });
  }

  function removeClientFromRoom(session: ClientSession, reason: 'left' | 'disconnected') {
    const code = session.roomCode;
    if (!code) return;
    session.roomCode = null;

    const room = rooms.get(code);
    if (!room) {
      if (session.uid) notifyPresenceWatchers(session.uid);
      return;
    }

    const member = room.members.find((m) => m.clientId === session.clientId);
    if (!member) {
      if (session.uid) notifyPresenceWatchers(session.uid);
      return;
    }

    // Hold slot during an active match if unexpectedly disconnected so player can reconnect seamlessly
    if (reason === 'disconnected' && room.status === 'playing') {
      member.connected = false;
      member.disconnectedAt = Date.now();
      clearMemberGraceTimer(member);

      if (room.coopState) {
        room.coopState.heldSwitchesByClient.delete(member.clientId);
        room.coopState.playersAtPortal.delete(member.clientId);
        evaluateCoopState(room);
      }

      const anyConnected = room.members.some((m) => m.connected);
      const graceSeconds = Math.max(1, Math.round(reconnectGraceMs / 1000));

      member.graceTimer = setTimeout(() => {
        member.graceTimer = null;
        if (!member.connected && rooms.has(room.code)) {
          finalizeMemberRemoval(room, member.clientId, 'disconnected');
        }
      }, reconnectGraceMs);

      if (anyConnected) {
        broadcastRoom(
          room,
          {
            type: 'peer_reconnecting',
            clientId: member.clientId,
            name: member.name,
            graceSeconds,
          },
          member.clientId,
        );
        broadcastRoom(room, {
          type: 'room_state',
          room: serializeRoom(room),
        });
        const coopSnap = serializeCoopState(room);
        if (coopSnap) {
          broadcastRoom(room, {
            type: 'coop_state_sync',
            coopState: coopSnap,
          });
        }
      }
      if (session.uid) notifyPresenceWatchers(session.uid);
      return;
    }

    finalizeMemberRemoval(room, session.clientId, reason);
    if (session.uid) notifyPresenceWatchers(session.uid);
  }

  async function handleMessage(session: ClientSession, rawText: string) {
    let msg: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object') return;
      msg = parsed as Record<string, unknown>;
    } catch {
      sendJson(session.ws, {
        type: 'room_error',
        code: 'BAD_MESSAGE',
        message: 'Invalid multiplayer message payload.',
      });
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';

    if (type === 'ping') {
      sendJson(session.ws, {
        type: 'pong',
        ts: typeof msg.ts === 'number' ? msg.ts : Date.now(),
        serverTs: Date.now(),
      });
      return;
    }

    if (type === 'auth_firebase') {
      const idToken = typeof msg.idToken === 'string' ? msg.idToken.trim() : '';
      const playerId = sanitizePlayerId(msg.playerId);
      const callsign = sanitizeName(msg.callsign, session.callsign || 'Pilot');
      if (!idToken || !playerId) {
        sendJson(session.ws, {
          type: 'auth_error',
          message: 'Valid authentication token and Player ID are required.',
        });
        return;
      }

      try {
        const verified = await verifyToken(idToken);
        const uid = sanitizeUid(verified.uid);
        if (!uid) {
          throw new Error('Invalid UID in verified token.');
        }

        if (session.uid && session.uid !== uid) {
          detachSessionAuth(session);
        }

        session.uid = uid;
        session.playerId = playerId;
        session.callsign = callsign;

        let set = sessionsByUid.get(uid);
        if (!set) {
          set = new Set();
          sessionsByUid.set(uid, set);
        }
        set.add(session.clientId);

        sendJson(session.ws, {
          type: 'auth_ok',
          uid,
          playerId,
        });
        notifyPresenceWatchers(uid);
      } catch {
        sendJson(session.ws, {
          type: 'auth_error',
          message: 'Session authentication failed. Please sign in again.',
        });
      }
      return;
    }

    if (type === 'presence_update') {
      if (!session.uid) {
        sendJson(session.ws, {
          type: 'auth_error',
          message: 'Sign in required to broadcast presence.',
        });
        return;
      }
      session.presenceStatus = msg.status === 'in-game' ? 'in-game' : 'online';
      session.levelNumber =
        typeof msg.levelNumber === 'number'
          ? Math.max(1, Math.min(100, Math.round(msg.levelNumber)))
          : undefined;
      if (typeof msg.callsign === 'string') {
        session.callsign = sanitizeName(msg.callsign, session.callsign);
      }
      notifyPresenceWatchers(session.uid);
      return;
    }

    if (type === 'subscribe_presence') {
      if (!session.uid) {
        sendJson(session.ws, {
          type: 'auth_error',
          message: 'Sign in required to watch friend status.',
        });
        return;
      }
      const rawUids = Array.isArray(msg.friendUids) ? msg.friendUids : [];
      const nextWatched = new Set<string>();
      for (const item of rawUids) {
        const cleanUid = sanitizeUid(item);
        if (cleanUid && cleanUid !== session.uid) {
          nextWatched.add(cleanUid);
          if (nextWatched.size >= MAX_WATCHED_FRIENDS) break;
        }
      }
      session.watchedUids = nextWatched;
      const statuses: PresenceSnapshotEntry[] = [];
      for (const friendUid of nextWatched) {
        statuses.push(computePresenceForUid(friendUid));
      }
      sendJson(session.ws, {
        type: 'presence_snapshot',
        statuses,
      });
      return;
    }

    if (type === 'send_game_invite') {
      if (!session.uid || !session.playerId) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'AUTH_REQUIRED',
          message: 'Sign in required to send friend room invitations.',
        });
        return;
      }
      const toUid = sanitizeUid(msg.toUid);
      const inviteId = sanitizeUid(msg.inviteId);
      const roomCode = typeof msg.roomCode === 'string' ? msg.roomCode.trim() : '';
      if (!toUid || toUid === session.uid || !inviteId || !/^\d{6}$/.test(roomCode)) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'INVALID_INVITE',
          message: 'Invalid invitation parameters.',
        });
        return;
      }
      const room = session.roomCode ? rooms.get(session.roomCode) : undefined;
      if (!room || room.code !== roomCode) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'ROOM_MISMATCH',
          message: 'You must be inside the active room to invite a friend.',
        });
        return;
      }
      if (room.status !== 'waiting' || room.members.length >= MAX_PLAYERS_PER_ROOM) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'ROOM_UNAVAILABLE',
          message: 'Room is full or already in a match.',
        });
        return;
      }

      sendToUid(toUid, {
        type: 'game_invite_received',
        invite: {
          inviteId,
          fromUid: session.uid,
          fromPlayerId: session.playerId,
          fromCallsign: session.callsign || 'Pilot',
          roomCode: room.code,
          levelNumber: room.levelNumber,
          createdAt: Date.now(),
        },
      });
      return;
    }

    if (type === 'respond_game_invite') {
      if (!session.uid) return;
      const toUid = sanitizeUid(msg.toUid);
      const inviteId = sanitizeUid(msg.inviteId);
      const roomCode = typeof msg.roomCode === 'string' ? msg.roomCode.trim() : '';
      const response = msg.response === 'accepted' ? 'accepted' : msg.response === 'declined' ? 'declined' : null;
      if (!toUid || !inviteId || !response || !/^\d{6}$/.test(roomCode)) return;

      sendToUid(toUid, {
        type: 'game_invite_response',
        inviteId,
        fromUid: session.uid,
        fromCallsign: session.callsign || 'Pilot',
        response,
        roomCode,
      });
      return;
    }

    if (type === 'notify_friend_event') {
      if (!session.uid) return;
      const toUid = sanitizeUid(msg.toUid);
      const kind =
        msg.kind === 'friend_request' ||
        msg.kind === 'friend_accepted' ||
        msg.kind === 'friend_removed'
          ? msg.kind
          : null;
      if (!toUid || toUid === session.uid || !kind) return;

      sendToUid(toUid, {
        type: 'social_push',
        fromUid: session.uid,
        fromCallsign: session.callsign || 'Pilot',
        kind,
      });
      return;
    }

    if (type === 'create_room') {
      removeClientFromRoom(session, 'left');
      const code = generateUniqueRoomCode();
      const mode: RoomMode = msg.mode === 'coop' ? 'coop' : 'versus';
      const levelNumber = clampLevelNumber(msg.levelNumber, mode, 1);
      const cleanName = sanitizeName(msg.name, session.callsign || 'Host Pilot');
      if (session.uid) session.callsign = cleanName;
      const reconnectToken = makeReconnectToken();
      const member: ServerMember = {
        clientId: session.clientId,
        reconnectToken,
        ...(session.uid ? { uid: session.uid } : {}),
        ...(session.playerId ? { playerId: session.playerId } : {}),
        name: cleanName,
        isHost: true,
        ready: false,
        connected: true,
        disconnectedAt: null,
        graceTimer: null,
        appearance: sanitizeAppearance(msg.appearance),
        score: 0,
        finished: false,
        finishTime: null,
        deaths: 0,
      };
      const now = Date.now();
      const room: ServerRoom = {
        code,
        mode,
        status: 'waiting',
        levelNumber,
        hostId: session.clientId,
        startedAt: null,
        winnerId: null,
        members: [member],
        chatHistory: [],
        coopState: null,
        createdAt: now,
        lastActivityAt: now,
      };
      rooms.set(code, room);
      session.roomCode = code;

      const snapshot = serializeRoom(room);
      sendJson(session.ws, {
        type: 'room_joined',
        clientId: session.clientId,
        reconnectToken,
        room: snapshot,
      });
      sendJson(session.ws, {
        type: 'room_state',
        room: snapshot,
      });
      if (session.uid) notifyPresenceWatchers(session.uid);
      return;
    }

    if (type === 'join_room') {
      const code = typeof msg.code === 'string' ? msg.code.trim() : '';
      if (!/^\d{6}$/.test(code)) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'INVALID_ROOM_CODE',
          message: 'Please enter a valid 6-digit Room Code.',
        });
        return;
      }

      const room = rooms.get(code);
      if (!room) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'ROOM_NOT_FOUND',
          message: `Room ${code} was not found. Check the code or create a new room.`,
        });
        return;
      }

      if (room.status !== 'waiting') {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'MATCH_IN_PROGRESS',
          message: 'That room already has a match in progress.',
        });
        return;
      }

      const existingMember = room.members.find((m) => m.clientId === session.clientId);
      if (!existingMember && room.members.length >= MAX_PLAYERS_PER_ROOM) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'ROOM_FULL',
          message: `Room ${code} is full (2/2 players already connected).`,
        });
        return;
      }

      let memberToken = existingMember?.reconnectToken;
      if (!existingMember) {
        removeClientFromRoom(session, 'left');
        const cleanName = sanitizeName(msg.name, session.callsign || 'Pilot 2');
        if (session.uid) session.callsign = cleanName;
        memberToken = makeReconnectToken();
        const member: ServerMember = {
          clientId: session.clientId,
          reconnectToken: memberToken,
          ...(session.uid ? { uid: session.uid } : {}),
          ...(session.playerId ? { playerId: session.playerId } : {}),
          name: cleanName,
          isHost: false,
          ready: false,
          connected: true,
          disconnectedAt: null,
          graceTimer: null,
          appearance: sanitizeAppearance(msg.appearance),
          score: 0,
          finished: false,
          finishTime: null,
          deaths: 0,
        };
        room.members.push(member);
        session.roomCode = code;
      }

      room.lastActivityAt = Date.now();
      const snapshot = serializeRoom(room);
      sendJson(session.ws, {
        type: 'room_joined',
        clientId: session.clientId,
        reconnectToken: memberToken,
        room: snapshot,
      });
      broadcastRoom(room, {
        type: 'room_state',
        room: snapshot,
      });
      if (session.uid) notifyPresenceWatchers(session.uid);
      return;
    }

    if (type === 'rejoin_room') {
      const code = typeof msg.code === 'string' ? msg.code.trim() : '';
      const reconnectToken = typeof msg.reconnectToken === 'string' ? msg.reconnectToken.trim() : '';
      if (!/^\d{6}$/.test(code) || reconnectToken.length < 8) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'REJOIN_DENIED',
          message: 'Invalid reconnect session.',
        });
        return;
      }

      const room = rooms.get(code);
      if (!room) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'REJOIN_DENIED',
          message: `Room ${code} has already ended.`,
        });
        return;
      }

      const targetMember = room.members.find((m) => m.reconnectToken === reconnectToken);
      if (!targetMember) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'REJOIN_DENIED',
          message: 'Reconnect token rejected or expired.',
        });
        return;
      }

      if (session.roomCode && session.roomCode !== code) {
        removeClientFromRoom(session, 'left');
      }

      clearMemberGraceTimer(targetMember);
      const oldClientId = targetMember.clientId;
      targetMember.clientId = session.clientId;
      targetMember.connected = true;
      targetMember.disconnectedAt = null;
      if (session.uid) {
        targetMember.uid = session.uid;
        session.callsign = targetMember.name;
      }
      if (session.playerId) {
        targetMember.playerId = session.playerId;
      }
      if (room.hostId === oldClientId) {
        room.hostId = session.clientId;
      }
      if (room.winnerId === oldClientId) {
        room.winnerId = session.clientId;
      }
      if (room.coopState && oldClientId !== session.clientId) {
        const oldHeld = room.coopState.heldSwitchesByClient.get(oldClientId);
        room.coopState.heldSwitchesByClient.delete(oldClientId);
        if (oldHeld) {
          room.coopState.heldSwitchesByClient.set(session.clientId, oldHeld);
        }
        const oldDowned = room.coopState.downedPlayers.get(oldClientId);
        room.coopState.downedPlayers.delete(oldClientId);
        if (oldDowned) {
          room.coopState.downedPlayers.set(session.clientId, oldDowned);
        }
        if (room.coopState.playersAtPortal.delete(oldClientId)) {
          room.coopState.playersAtPortal.add(session.clientId);
        }
      }

      session.roomCode = code;
      room.lastActivityAt = Date.now();
      const snapshot = serializeRoom(room);

      sendJson(session.ws, {
        type: 'room_joined',
        clientId: session.clientId,
        reconnectToken: targetMember.reconnectToken,
        room: snapshot,
      });
      broadcastRoom(
        room,
        {
          type: 'peer_reconnected',
          clientId: targetMember.clientId,
          name: targetMember.name,
        },
        session.clientId,
      );
      broadcastRoom(room, {
        type: 'room_state',
        room: snapshot,
      });

      if (room.status === 'playing') {
        const startedAt = room.startedAt ?? Date.now();
        const elapsedTime = Math.max(0, (Date.now() - startedAt) / 1000);
        sendJson(session.ws, {
          type: 'game_rejoined',
          levelNumber: room.levelNumber,
          mode: room.mode,
          startedAt,
          elapsedTime,
          room: snapshot,
          ...(snapshot.coopState ? { coopState: snapshot.coopState } : {}),
        });
      }

      if (session.uid) notifyPresenceWatchers(session.uid);
      return;
    }

    if (type === 'leave_room') {
      removeClientFromRoom(session, 'left');
      sendJson(session.ws, { type: 'left_room' });
      return;
    }

    const room = session.roomCode ? rooms.get(session.roomCode) : undefined;
    if (!room) {
      sendJson(session.ws, {
        type: 'room_error',
        code: 'NOT_IN_ROOM',
        message: 'You are not connected to an active multiplayer room.',
      });
      return;
    }

    const member = room.members.find((m) => m.clientId === session.clientId);
    if (!member) return;
    room.lastActivityAt = Date.now();

    if (type === 'room_chat') {
      const text = sanitizeChatText(msg.text);
      if (!text) {
        sendJson(session.ws, {
          type: 'chat_error',
          message: 'Message cannot be empty.',
        });
        return;
      }

      const now = Date.now();
      if (now - session.lastChatAt < CHAT_MIN_INTERVAL_MS) {
        const retryAfterMs = CHAT_MIN_INTERVAL_MS - (now - session.lastChatAt);
        sendJson(session.ws, {
          type: 'chat_error',
          message: 'Slow down! Wait a moment before sending another message.',
          retryAfterMs,
        });
        return;
      }

      session.chatTimestamps = session.chatTimestamps.filter((ts) => now - ts < CHAT_WINDOW_MS);
      if (session.chatTimestamps.length >= CHAT_WINDOW_MAX) {
        const oldest = session.chatTimestamps[0];
        const retryAfterMs = Math.max(500, CHAT_WINDOW_MS - (now - oldest));
        sendJson(session.ws, {
          type: 'chat_error',
          message: `Spam protection: max ${CHAT_WINDOW_MAX} messages per 6 seconds.`,
          retryAfterMs,
        });
        return;
      }

      const normalizedLower = text.toLowerCase();
      session.recentTexts = session.recentTexts.filter(
        (entry) => now - entry.ts < CHAT_DUPLICATE_WINDOW_MS,
      );
      const duplicateCount = session.recentTexts.filter(
        (entry) => entry.text === normalizedLower,
      ).length;
      if (duplicateCount >= CHAT_DUPLICATE_MAX - 1) {
        sendJson(session.ws, {
          type: 'chat_error',
          message: 'Spam protection: avoid repeating the same message.',
          retryAfterMs: 3000,
        });
        return;
      }

      session.lastChatAt = now;
      session.chatTimestamps.push(now);
      session.recentTexts.push({ text: normalizedLower, ts: now });

      nextChatSeq += 1;
      const chatMessage: RoomChatMessageWire = {
        id: `msg_${now.toString(36)}_${nextChatSeq}`,
        clientId: member.clientId,
        ...(member.uid ? { uid: member.uid } : {}),
        name: member.name,
        text,
        ts: now,
      };
      room.chatHistory.push(chatMessage);
      if (room.chatHistory.length > MAX_CHAT_HISTORY) {
        room.chatHistory.splice(0, room.chatHistory.length - MAX_CHAT_HISTORY);
      }

      broadcastRoom(room, {
        type: 'room_chat_message',
        message: chatMessage,
      });
      return;
    }

    if (type === 'set_ready') {
      if (room.status !== 'waiting') return;
      member.ready = Boolean(msg.ready);
      broadcastRoom(room, { type: 'room_state', room: serializeRoom(room) });
      return;
    }

    if (type === 'update_profile') {
      if (typeof msg.name === 'string') {
        member.name = sanitizeName(msg.name, member.name);
        if (session.uid) session.callsign = member.name;
      }
      if (msg.appearance) {
        member.appearance = sanitizeAppearance(msg.appearance);
      }
      if (session.uid && session.playerId) {
        member.uid = session.uid;
        member.playerId = session.playerId;
      }
      broadcastRoom(room, { type: 'room_state', room: serializeRoom(room) });
      return;
    }

    if (type === 'set_room_mode') {
      if (room.hostId !== session.clientId) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'HOST_ONLY',
          message: 'Only the room host can switch room mode.',
        });
        return;
      }
      if (room.status !== 'waiting') return;
      const nextMode: RoomMode = msg.mode === 'coop' ? 'coop' : 'versus';
      room.mode = nextMode;
      room.levelNumber = clampLevelNumber(room.levelNumber, nextMode, 1);
      broadcastRoom(room, { type: 'room_state', room: serializeRoom(room) });
      return;
    }

    if (type === 'select_level') {
      if (room.hostId !== session.clientId) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'HOST_ONLY',
          message: 'Only the room host can change the sector.',
        });
        return;
      }
      if (room.status !== 'waiting') return;
      if (msg.mode === 'coop' || msg.mode === 'versus') {
        room.mode = msg.mode;
      }
      room.levelNumber = clampLevelNumber(msg.levelNumber, room.mode, room.levelNumber);
      broadcastRoom(room, { type: 'room_state', room: serializeRoom(room) });
      return;
    }

    if (type === 'start_game') {
      if (room.hostId !== session.clientId) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'HOST_ONLY',
          message: 'Only the room host can start the match.',
        });
        return;
      }
      if (room.members.length < MAX_PLAYERS_PER_ROOM) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'NEED_TWO_PLAYERS',
          message: 'Invite a friend with the 6-digit Room Code — 2 players are required to start.',
        });
        return;
      }
      const allReady = room.members.every((m) => m.ready && m.connected);
      if (!allReady) {
        sendJson(session.ws, {
          type: 'room_error',
          code: 'PLAYERS_NOT_READY',
          message: 'Both players must click Ready before starting.',
        });
        return;
      }

      if (msg.mode === 'coop' || msg.mode === 'versus') {
        room.mode = msg.mode;
      }
      if (typeof msg.levelNumber === 'number') {
        room.levelNumber = clampLevelNumber(msg.levelNumber, room.mode, room.levelNumber);
      } else {
        room.levelNumber = clampLevelNumber(room.levelNumber, room.mode, 1);
      }
      room.status = 'playing';
      room.startedAt = Date.now();
      room.winnerId = null;
      room.coopState = room.mode === 'coop' ? createInitialCoopState() : null;
      for (const m of room.members) {
        m.score = 0;
        m.finished = false;
        m.finishTime = null;
        m.deaths = 0;
      }

      const snapshot = serializeRoom(room);
      broadcastRoom(room, {
        type: 'game_started',
        levelNumber: room.levelNumber,
        mode: room.mode,
        startedAt: room.startedAt,
        room: snapshot,
        ...(snapshot.coopState ? { coopState: snapshot.coopState } : {}),
      });
      return;
    }

    if (type === 'return_to_lobby') {
      room.status = 'waiting';
      room.startedAt = null;
      room.winnerId = null;
      room.coopState = null;
      for (const m of room.members) {
        m.ready = false;
        m.finished = false;
        m.finishTime = null;
        m.score = 0;
        m.deaths = 0;
      }
      const snapshot = serializeRoom(room);
      broadcastRoom(room, { type: 'returned_to_lobby', room: snapshot });
      broadcastRoom(room, { type: 'room_state', room: snapshot });
      return;
    }

    if (type === 'player_state') {
      if (room.status !== 'playing' || !msg.state || typeof msg.state !== 'object') return;
      const raw = msg.state as Record<string, unknown>;
      const pos = raw.pos as Vec3Wire | undefined;
      const vel = raw.vel as Vec3Wire | undefined;
      const gravity = raw.gravity as GravityDir | undefined;
      if (
        !pos ||
        typeof pos.x !== 'number' ||
        typeof pos.y !== 'number' ||
        typeof pos.z !== 'number'
      ) {
        return;
      }

      const relayed = {
        clientId: member.clientId,
        name: member.name,
        pos: { x: pos.x, y: pos.y, z: pos.z },
        vel:
          vel && typeof vel.x === 'number' && typeof vel.y === 'number' && typeof vel.z === 'number'
            ? { x: vel.x, y: vel.y, z: vel.z }
            : { x: 0, y: 0, z: 0 },
        gravity:
          gravity === 'down' || gravity === 'up' || gravity === 'left' || gravity === 'right'
            ? gravity
            : 'down',
        grounded: Boolean(raw.grounded),
        facingYaw: typeof raw.facingYaw === 'number' ? raw.facingYaw : Math.PI / 2,
        squash: typeof raw.squash === 'number' ? raw.squash : 1,
        appearance: raw.appearance ? sanitizeAppearance(raw.appearance) : member.appearance,
        shieldActive: Boolean(raw.shieldActive),
        timeFrozen: Boolean(raw.timeFrozen),
        dashActive: Boolean(raw.dashActive),
        dead: Boolean(raw.dead),
        score: typeof raw.score === 'number' ? raw.score : member.score,
        crystalsCollected: typeof raw.crystalsCollected === 'number' ? raw.crystalsCollected : 0,
        ts: typeof raw.ts === 'number' ? raw.ts : Date.now(),
      };

      if (typeof raw.score === 'number') {
        member.score = raw.score;
      }

      broadcastRoom(
        room,
        {
          type: 'peer_state',
          state: relayed,
        },
        session.clientId,
      );
      return;
    }

    if (type === 'player_event') {
      if (!msg.event || typeof msg.event !== 'object') return;
      const ev = msg.event as Record<string, unknown>;
      const kind = typeof ev.kind === 'string' ? ev.kind : '';

      if (kind === 'finish' && room.status === 'playing') {
        member.finished = true;
        member.finishTime =
          typeof ev.elapsedTime === 'number' ? Math.max(0, ev.elapsedTime) : null;
        member.score = typeof ev.score === 'number' ? ev.score : member.score;
        member.deaths = typeof ev.deaths === 'number' ? ev.deaths : member.deaths;
        if (!room.winnerId) {
          room.winnerId = member.clientId;
        }

        broadcastRoom(
          room,
          {
            type: 'peer_event',
            clientId: member.clientId,
            name: member.name,
            event: ev,
          },
          session.clientId,
        );

        if (room.members.every((m) => m.finished)) {
          room.status = 'finished';
          broadcastRoom(room, { type: 'match_result', room: serializeRoom(room) });
        }
        broadcastRoom(room, { type: 'room_state', room: serializeRoom(room) });
        return;
      }

      broadcastRoom(
        room,
        {
          type: 'peer_event',
          clientId: member.clientId,
          name: member.name,
          event: ev,
        },
        session.clientId,
      );
      return;
    }

    if (type === 'coop_switches_held') {
      if (room.mode !== 'coop' || room.status !== 'playing' || !room.coopState) return;
      const cs = room.coopState;
      const mission = getCoopMissionByNumber(room.levelNumber);
      const switchMap = new Map((mission.switches ?? []).map((sw) => [sw.id, sw]));

      const rawHeld = Array.isArray(msg.heldSwitchIds) ? msg.heldSwitchIds : [];
      const nextHeld = new Set<string>();
      for (const item of rawHeld) {
        if (typeof item !== 'string') continue;
        const sw = switchMap.get(item);
        if (!sw) continue;
        nextHeld.add(item);
        if (!sw.coopSimultaneousGroup && sw.latch !== false) {
          cs.latchedSwitches.add(item);
        }
      }

      const rawLatched = Array.isArray(msg.latchedSwitchIds) ? msg.latchedSwitchIds : [];
      for (const item of rawLatched) {
        if (typeof item !== 'string') continue;
        const sw = switchMap.get(item);
        if (sw && !sw.coopSimultaneousGroup && sw.latch !== false) {
          cs.latchedSwitches.add(item);
        }
      }

      cs.heldSwitchesByClient.set(member.clientId, nextHeld);
      evaluateCoopState(room);
      const coopSnap = serializeCoopState(room);
      if (coopSnap) {
        broadcastRoom(room, { type: 'coop_state_sync', coopState: coopSnap });
      }
      return;
    }

    if (type === 'coop_collect') {
      if (room.mode !== 'coop' || room.status !== 'playing' || !room.coopState) return;
      const cs = room.coopState;
      const id = typeof msg.id === 'string' ? msg.id.trim() : '';
      if (!id) return;
      const mission = getCoopMissionByNumber(room.levelNumber);
      if (msg.kind === 'crystal') {
        const cr = mission.crystals.find((c) => c.id === id);
        if (!cr || cs.collectedCrystalIds.has(id)) return;
        cs.collectedCrystalIds.add(id);
        member.score += cr.value ?? 100;
      } else if (msg.kind === 'coin') {
        const cn = (mission.coins ?? []).find((c) => c.id === id);
        if (!cn || cs.collectedCoinIds.has(id)) return;
        cs.collectedCoinIds.add(id);
        member.score += cn.value ?? 25;
      } else {
        return;
      }

      evaluateCoopState(room);
      const coopSnap = serializeCoopState(room);
      if (coopSnap) {
        broadcastRoom(room, { type: 'coop_state_sync', coopState: coopSnap });
      }
      return;
    }

    if (type === 'coop_downed') {
      if (room.mode !== 'coop' || room.status !== 'playing' || !room.coopState) return;
      const cs = room.coopState;
      const posRaw = msg.pos as Vec3Wire | undefined;
      if (
        !posRaw ||
        typeof posRaw.x !== 'number' ||
        typeof posRaw.y !== 'number' ||
        typeof posRaw.z !== 'number'
      ) {
        return;
      }
      cs.downedPlayers.set(member.clientId, {
        x: posRaw.x,
        y: posRaw.y,
        z: posRaw.z,
      });
      cs.heldSwitchesByClient.delete(member.clientId);
      cs.playersAtPortal.delete(member.clientId);
      member.deaths += 1;

      const allDowned =
        room.members.length >= 2 && room.members.every((m) => cs.downedPlayers.has(m.clientId));
      cs.bothDowned = allDowned;

      evaluateCoopState(room);
      const coopSnap = serializeCoopState(room)!;
      broadcastRoom(room, { type: 'coop_state_sync', coopState: coopSnap });
      if (allDowned) {
        broadcastRoom(room, {
          type: 'coop_both_downed',
          room: serializeRoom(room),
          coopState: coopSnap,
        });
      }
      return;
    }

    if (type === 'coop_revive') {
      if (room.mode !== 'coop' || room.status !== 'playing' || !room.coopState) return;
      const cs = room.coopState;
      if (cs.downedPlayers.has(member.clientId)) return; // downed player cannot self-revive

      const targetId =
        typeof msg.targetClientId === 'string' && cs.downedPlayers.has(msg.targetClientId)
          ? msg.targetClientId
          : Array.from(cs.downedPlayers.keys()).find((cid) => cid !== member.clientId);
      if (!targetId) return;

      cs.downedPlayers.delete(targetId);
      cs.bothDowned = false;
      cs.revivesCount += 1;
      const coopSnap = serializeCoopState(room)!;
      broadcastRoom(room, { type: 'coop_state_sync', coopState: coopSnap });
      return;
    }

    if (type === 'coop_portal_state') {
      if (room.mode !== 'coop' || room.status !== 'playing' || !room.coopState) return;
      const cs = room.coopState;
      const atPortal = Boolean(msg.atPortal) && !cs.downedPlayers.has(member.clientId);
      if (atPortal) {
        cs.playersAtPortal.add(member.clientId);
      } else {
        cs.playersAtPortal.delete(member.clientId);
      }

      const activeSwitches = evaluateCoopState(room);
      const mission = getCoopMissionByNumber(room.levelNumber);
      const reqSwitchesMet = (mission.portalUnlockSwitches ?? []).every((id) =>
        activeSwitches.has(id),
      );
      const reqCrystalsMet =
        !mission.portalRequiredCrystals ||
        cs.collectedCrystalIds.size >= mission.portalRequiredCrystals;
      const bothAtPortal =
        room.members.length >= 2 &&
        room.members.every(
          (m) => cs.playersAtPortal.has(m.clientId) && !cs.downedPlayers.has(m.clientId),
        );

      const coopSnap = serializeCoopState(room)!;
      broadcastRoom(room, { type: 'coop_state_sync', coopState: coopSnap });

      if (bothAtPortal && reqSwitchesMet && reqCrystalsMet) {
        room.status = 'finished';
        const sharedTimeSeconds = room.startedAt
          ? Math.max(0.1, Number(((Date.now() - room.startedAt) / 1000).toFixed(2)))
          : 0;
        const stars =
          sharedTimeSeconds <= mission.parTime * 0.9
            ? 3
            : sharedTimeSeconds <= mission.parTime * 1.45
              ? 2
              : 1;
        for (const m of room.members) {
          m.finished = true;
          m.finishTime = sharedTimeSeconds;
        }
        const roomSnap = serializeRoom(room);
        broadcastRoom(room, {
          type: 'coop_mission_completed',
          room: roomSnap,
          coopState: coopSnap,
          sharedTimeSeconds,
          stars,
        });
        broadcastRoom(room, { type: 'match_result', room: roomSnap });
        broadcastRoom(room, { type: 'room_state', room: roomSnap });
      }
      return;
    }

    if (type === 'coop_restart_mission') {
      if (room.mode !== 'coop') return;
      room.status = 'playing';
      room.startedAt = Date.now();
      room.winnerId = null;
      room.coopState = createInitialCoopState();
      for (const m of room.members) {
        m.score = 0;
        m.finished = false;
        m.finishTime = null;
        m.deaths = 0;
      }
      const roomSnap = serializeRoom(room);
      const coopSnap = serializeCoopState(room)!;
      broadcastRoom(room, {
        type: 'coop_mission_restarted',
        levelNumber: room.levelNumber,
        startedAt: room.startedAt,
        room: roomSnap,
        coopState: coopSnap,
      });
      broadcastRoom(room, { type: 'room_state', room: roomSnap });
    }
  }

  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      rooms: rooms.size,
      clients: clients.size,
      authenticatedUsers: sessionsByUid.size,
    });
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws) => {
    const clientId = makeClientId();
    const session: ClientSession = {
      clientId,
      ws,
      roomCode: null,
      isAlive: true,
      uid: null,
      playerId: null,
      callsign: 'Pilot',
      presenceStatus: 'online',
      levelNumber: undefined,
      watchedUids: new Set(),
      chatTimestamps: [],
      lastChatAt: 0,
      recentTexts: [],
    };
    clients.set(clientId, session);
    sendJson(ws, { type: 'welcome', clientId });

    ws.on('pong', () => {
      session.isAlive = true;
    });

    ws.on('message', (data) => {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      void handleMessage(session, text);
    });

    ws.on('close', () => {
      clients.delete(clientId);
      removeClientFromRoom(session, 'disconnected');
      detachSessionAuth(session);
    });

    ws.on('error', () => {
      clients.delete(clientId);
      removeClientFromRoom(session, 'disconnected');
      detachSessionAuth(session);
    });
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname === '/ws/multiplayer') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  const heartbeatInterval = setInterval(() => {
    for (const [id, session] of clients.entries()) {
      if (!session.isAlive) {
        clients.delete(id);
        removeClientFromRoom(session, 'disconnected');
        detachSessionAuth(session);
        session.ws.terminate();
        continue;
      }
      session.isAlive = false;
      if (session.ws.readyState === WebSocket.OPEN) {
        session.ws.ping();
      }
    }

    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    for (const [code, room] of rooms.entries()) {
      if (room.members.length === 0 || room.lastActivityAt < cutoff) {
        rooms.delete(code);
      }
    }
  }, 15000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  if (enableVite) {
    const isProd = process.env.NODE_ENV === 'production';
    const distDir = path.resolve(__dirname, 'dist');

    if (!isProd || !fs.existsSync(distDir)) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return {
    app,
    httpServer,
    wss,
    close: async () => {
      clearInterval(heartbeatInterval);
      for (const room of rooms.values()) {
        for (const m of room.members) {
          clearMemberGraceTimer(m);
        }
      }
      for (const client of wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  createGravityServer()
    .then(({ httpServer }) => {
      httpServer.listen(PORT, '0.0.0.0', () => {
        console.log(`GRAVYX server listening on http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
