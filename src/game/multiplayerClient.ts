import {
  ClientToServerMessage,
  ConnectionStatus,
  CoopRoomStateSync,
  LiveGameInvitePush,
  MultiplayerGameEvent,
  MultiplayerRoom,
  PresenceInfo,
  RemotePlayerSyncState,
  RoomChatMessage,
  RoomMode,
  ServerToClientMessage,
} from './multiplayerTypes';
import { PlayerAppearance, Vec3Tuple } from './types';

const PLAYER_NAME_KEY = 'gravyx_player_name';
const RECONNECT_SESSION_KEY = 'gravyx_reconnect_session_v1';

export function getSavedPlayerName(): string {
  try {
    const existing = localStorage.getItem(PLAYER_NAME_KEY)?.trim();
    if (existing) return existing.slice(0, 18);
    const generated = `Pilot-${Math.floor(1000 + Math.random() * 9000)}`;
    localStorage.setItem(PLAYER_NAME_KEY, generated);
    return generated;
  } catch {
    return 'Pilot-1024';
  }
}

export function setSavedPlayerName(name: string): string {
  const cleaned = name.replace(/[\r\n\t\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 18) || 'Pilot';
  try {
    localStorage.setItem(PLAYER_NAME_KEY, cleaned);
  } catch {
    // ignore storage errors
  }
  return cleaned;
}

export interface PeerReconnectingInfo {
  clientId: string;
  name: string;
  graceSeconds: number;
  startedAtMs: number;
}

export interface MultiplayerSnapshot {
  connectionStatus: ConnectionStatus;
  clientId: string | null;
  authenticatedUid: string | null;
  room: MultiplayerRoom | null;
  coopState: CoopRoomStateSync | null;
  peerReconnecting: PeerReconnectingInfo | null;
  lastError: string | null;
  notice: string | null;
  latencyMs: number | null;
  presenceByUid: Record<string, PresenceInfo>;
  chatMessages: RoomChatMessage[];
  chatError: string | null;
}

export type AuthCredentialProvider = () => Promise<{
  idToken: string;
  playerId: string;
  callsign: string;
} | null>;

type SnapshotListener = (snap: MultiplayerSnapshot) => void;
type PeerStateListener = (state: RemotePlayerSyncState) => void;
type PeerEventListener = (ev: {
  clientId: string;
  name: string;
  event: MultiplayerGameEvent;
}) => void;
type GameStartListener = (payload: {
  levelNumber: number;
  mode: RoomMode;
  startedAt: number;
  room: MultiplayerRoom;
  coopState?: CoopRoomStateSync;
}) => void;
type GameRejoinListener = (payload: {
  levelNumber: number;
  mode: RoomMode;
  startedAt: number;
  elapsedTime: number;
  room: MultiplayerRoom;
  coopState?: CoopRoomStateSync;
}) => void;
type CoopStateSyncListener = (coopState: CoopRoomStateSync) => void;
type CoopCompletedListener = (payload: {
  room: MultiplayerRoom;
  coopState: CoopRoomStateSync;
  sharedTimeSeconds: number;
  stars: number;
}) => void;
type CoopBothDownedListener = (payload: {
  room: MultiplayerRoom;
  coopState: CoopRoomStateSync;
}) => void;
type CoopRestartedListener = (payload: {
  levelNumber: number;
  startedAt: number;
  room: MultiplayerRoom;
  coopState: CoopRoomStateSync;
}) => void;
type LobbyReturnListener = (room: MultiplayerRoom) => void;
type MatchResultListener = (room: MultiplayerRoom) => void;
type LiveInviteListener = (invite: LiveGameInvitePush) => void;
type InviteResponseListener = (payload: {
  inviteId: string;
  fromUid: string;
  fromCallsign: string;
  response: 'accepted' | 'declined';
  roomCode: string;
}) => void;
type SocialPushListener = (payload: {
  fromUid: string;
  fromCallsign: string;
  kind: 'friend_request' | 'friend_accepted' | 'friend_removed';
}) => void;

function resolveWebSocketUrl(): string {
  const envUrl = import.meta.env.VITE_MULTIPLAYER_WS_URL;
  if (typeof envUrl === 'string' && envUrl.trim().length > 0) {
    return envUrl.trim();
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/multiplayer`;
}

class MultiplayerClient {
  private ws: WebSocket | null = null;
  private connectPromise: Promise<void> | null = null;
  private manualDisconnect = false;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private authProvider: AuthCredentialProvider | null = null;
  private watchedFriendUids: string[] = [];
  private reconnectSession: { roomCode: string; reconnectToken: string } | null = null;
  private desiredPresence: {
    status: 'online' | 'in-game';
    levelNumber?: number;
    callsign?: string;
  } = { status: 'online' };

  private snapshot: MultiplayerSnapshot = {
    connectionStatus: 'disconnected',
    clientId: null,
    authenticatedUid: null,
    room: null,
    coopState: null,
    peerReconnecting: null,
    lastError: null,
    notice: null,
    latencyMs: null,
    presenceByUid: {},
    chatMessages: [],
    chatError: null,
  };

  private listeners = new Set<SnapshotListener>();
  private peerStateListeners = new Set<PeerStateListener>();
  private peerEventListeners = new Set<PeerEventListener>();
  private gameStartListeners = new Set<GameStartListener>();
  private gameRejoinListeners = new Set<GameRejoinListener>();
  private coopStateSyncListeners = new Set<CoopStateSyncListener>();
  private coopCompletedListeners = new Set<CoopCompletedListener>();
  private coopBothDownedListeners = new Set<CoopBothDownedListener>();
  private coopRestartedListeners = new Set<CoopRestartedListener>();
  private lobbyReturnListeners = new Set<LobbyReturnListener>();
  private matchResultListeners = new Set<MatchResultListener>();
  private liveInviteListeners = new Set<LiveInviteListener>();
  private inviteResponseListeners = new Set<InviteResponseListener>();
  private socialPushListeners = new Set<SocialPushListener>();

  constructor() {
    this.reconnectSession = this.loadReconnectSession();
  }

  private loadReconnectSession(): { roomCode: string; reconnectToken: string } | null {
    try {
      const raw = sessionStorage.getItem(RECONNECT_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { roomCode?: string; reconnectToken?: string };
      if (
        parsed &&
        typeof parsed.roomCode === 'string' &&
        /^\d{6}$/.test(parsed.roomCode) &&
        typeof parsed.reconnectToken === 'string' &&
        parsed.reconnectToken.length >= 8
      ) {
        return { roomCode: parsed.roomCode, reconnectToken: parsed.reconnectToken };
      }
    } catch {
      // ignore sessionStorage access errors
    }
    return null;
  }

  private saveReconnectSession(session: { roomCode: string; reconnectToken: string } | null) {
    this.reconnectSession = session;
    try {
      if (session) {
        sessionStorage.setItem(RECONNECT_SESSION_KEY, JSON.stringify(session));
      } else {
        sessionStorage.removeItem(RECONNECT_SESSION_KEY);
      }
    } catch {
      // ignore sessionStorage errors
    }
  }

  public hasReconnectSession(): boolean {
    return Boolean(this.reconnectSession);
  }

  public getSnapshot(): MultiplayerSnapshot {
    return this.snapshot;
  }

  private setSnapshot(patch: Partial<MultiplayerSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((fn) => fn(this.snapshot));
  }

  public setAuthProvider(provider: AuthCredentialProvider | null) {
    this.authProvider = provider;
  }

  public subscribe(fn: SnapshotListener): () => void {
    this.listeners.add(fn);
    fn(this.snapshot);
    return () => {
      this.listeners.delete(fn);
    };
  }

  public onPeerState(fn: PeerStateListener): () => void {
    this.peerStateListeners.add(fn);
    return () => {
      this.peerStateListeners.delete(fn);
    };
  }

  public onPeerEvent(fn: PeerEventListener): () => void {
    this.peerEventListeners.add(fn);
    return () => {
      this.peerEventListeners.delete(fn);
    };
  }

  public onGameStarted(fn: GameStartListener): () => void {
    this.gameStartListeners.add(fn);
    return () => {
      this.gameStartListeners.delete(fn);
    };
  }

  public onGameRejoined(fn: GameRejoinListener): () => void {
    this.gameRejoinListeners.add(fn);
    return () => {
      this.gameRejoinListeners.delete(fn);
    };
  }

  public onCoopStateSync(fn: CoopStateSyncListener): () => void {
    this.coopStateSyncListeners.add(fn);
    return () => {
      this.coopStateSyncListeners.delete(fn);
    };
  }

  public onCoopMissionCompleted(fn: CoopCompletedListener): () => void {
    this.coopCompletedListeners.add(fn);
    return () => {
      this.coopCompletedListeners.delete(fn);
    };
  }

  public onCoopBothDowned(fn: CoopBothDownedListener): () => void {
    this.coopBothDownedListeners.add(fn);
    return () => {
      this.coopBothDownedListeners.delete(fn);
    };
  }

  public onCoopMissionRestarted(fn: CoopRestartedListener): () => void {
    this.coopRestartedListeners.add(fn);
    return () => {
      this.coopRestartedListeners.delete(fn);
    };
  }

  public onReturnedToLobby(fn: LobbyReturnListener): () => void {
    this.lobbyReturnListeners.add(fn);
    return () => {
      this.lobbyReturnListeners.delete(fn);
    };
  }

  public onMatchResult(fn: MatchResultListener): () => void {
    this.matchResultListeners.add(fn);
    return () => {
      this.matchResultListeners.delete(fn);
    };
  }

  public onLiveGameInvite(fn: LiveInviteListener): () => void {
    this.liveInviteListeners.add(fn);
    return () => {
      this.liveInviteListeners.delete(fn);
    };
  }

  public onGameInviteResponse(fn: InviteResponseListener): () => void {
    this.inviteResponseListeners.add(fn);
    return () => {
      this.inviteResponseListeners.delete(fn);
    };
  }

  public onSocialPush(fn: SocialPushListener): () => void {
    this.socialPushListeners.add(fn);
    return () => {
      this.socialPushListeners.delete(fn);
    };
  }

  public clearError() {
    if (this.snapshot.lastError) {
      this.setSnapshot({ lastError: null });
    }
  }

  public clearNotice() {
    if (this.snapshot.notice) {
      this.setSnapshot({ notice: null });
    }
  }

  public clearChatError() {
    if (this.snapshot.chatError) {
      this.setSnapshot({ chatError: null });
    }
  }

  public async connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.snapshot.clientId) {
      return;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.manualDisconnect = false;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.setSnapshot({
      connectionStatus: this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting',
      lastError: null,
    });

    this.connectPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const url = resolveWebSocketUrl();
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        this.connectPromise = null;
        this.setSnapshot({
          connectionStatus: 'error',
          lastError: 'Unable to open WebSocket connection to multiplayer server.',
        });
        reject(new Error('WebSocket construction failed'));
        return;
      }

      this.ws = ws;

      const timeoutId = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          this.connectPromise = null;
          try {
            ws.close();
          } catch {
            // ignore
          }
          this.setSnapshot({
            connectionStatus: 'error',
            lastError: 'Timed out connecting to multiplayer server. Check your connection and retry.',
          });
          reject(new Error('Connection timeout'));
        }
      }, 6500);

      ws.onopen = () => {
        this.reconnectAttempts = 0;
        this.startHeartbeat();
      };

      ws.onmessage = (evt) => {
        let msg: ServerToClientMessage;
        try {
          msg = JSON.parse(String(evt.data)) as ServerToClientMessage;
        } catch {
          return;
        }

        if (msg.type === 'welcome') {
          this.setSnapshot({
            connectionStatus: 'connected',
            clientId: msg.clientId,
            lastError: null,
          });
          if (!settled) {
            settled = true;
            clearTimeout(timeoutId);
            this.connectPromise = null;
            resolve();
          }
          this.send({ type: 'ping', ts: performance.now() });
          void this.syncAuthIfAvailable().then(() => {
            if (this.reconnectSession && !this.snapshot.room) {
              this.send({
                type: 'rejoin_room',
                code: this.reconnectSession.roomCode,
                reconnectToken: this.reconnectSession.reconnectToken,
              });
            }
          });
          return;
        }

        this.handleServerMessage(msg);
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeoutId);
          this.connectPromise = null;
          this.setSnapshot({
            connectionStatus: 'error',
            lastError: 'Connection error reaching multiplayer server.',
          });
          reject(new Error('WebSocket error'));
        }
      };

      ws.onclose = () => {
        clearTimeout(timeoutId);
        this.stopHeartbeat();
        if (this.ws === ws) {
          this.ws = null;
        }
        this.connectPromise = null;

        if (!settled) {
          settled = true;
          reject(new Error('WebSocket closed before handshake'));
        }

        const hadRoom = Boolean(this.snapshot.room);
        const canRejoin = Boolean(this.reconnectSession && !this.manualDisconnect);
        this.setSnapshot({
          connectionStatus: canRejoin ? 'reconnecting' : 'disconnected',
          clientId: null,
          authenticatedUid: null,
          room: canRejoin ? this.snapshot.room : null,
          coopState: canRejoin ? this.snapshot.coopState : null,
          chatMessages: canRejoin ? this.snapshot.chatMessages : [],
          latencyMs: null,
          notice:
            canRejoin && hadRoom
              ? 'Connection dropped — attempting automatic Co-op/Room reconnect…'
              : this.snapshot.notice,
          lastError:
            !canRejoin && !this.manualDisconnect && hadRoom
              ? 'Disconnected from server — the multiplayer room session ended.'
              : this.snapshot.lastError,
        });

        if (!this.manualDisconnect && this.reconnectAttempts < 5) {
          this.reconnectAttempts += 1;
          const delay = Math.min(4000, 800 * this.reconnectAttempts);
          this.setSnapshot({ connectionStatus: 'reconnecting' });
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            void this.connect().catch(() => {
              // handled by snapshot state
            });
          }, delay);
        }
      };
    });

    return this.connectPromise;
  }

  private async syncAuthIfAvailable(): Promise<void> {
    if (!this.authProvider) return;
    try {
      const creds = await this.authProvider();
      if (!creds) return;
      this.send({
        type: 'auth_firebase',
        idToken: creds.idToken,
        playerId: creds.playerId,
        callsign: creds.callsign,
      });
    } catch {
      // ignore credential fetch errors during reconnect
    }
  }

  public disconnect() {
    this.manualDisconnect = true;
    this.saveReconnectSession(null);
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempts = 0;
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnected');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.connectPromise = null;
    this.setSnapshot({
      connectionStatus: 'disconnected',
      clientId: null,
      authenticatedUid: null,
      room: null,
      coopState: null,
      peerReconnecting: null,
      chatMessages: [],
      chatError: null,
      latencyMs: null,
      presenceByUid: {},
    });
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'ping', ts: performance.now() });
      }
    }, 6000);
  }

  private stopHeartbeat() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private send(msg: ClientToServerMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private handleServerMessage(msg: ServerToClientMessage) {
    switch (msg.type) {
      case 'pong': {
        const rtt = Math.max(1, Math.round(performance.now() - msg.ts));
        this.setSnapshot({ latencyMs: rtt });
        break;
      }
      case 'auth_ok': {
        this.setSnapshot({ authenticatedUid: msg.uid });
        this.send({
          type: 'presence_update',
          status: this.desiredPresence.status,
          levelNumber: this.desiredPresence.levelNumber,
          callsign: this.desiredPresence.callsign,
        });
        if (this.watchedFriendUids.length > 0) {
          this.send({
            type: 'subscribe_presence',
            friendUids: this.watchedFriendUids,
          });
        }
        break;
      }
      case 'auth_error': {
        this.setSnapshot({ authenticatedUid: null });
        break;
      }
      case 'presence_snapshot': {
        const nextPresence = { ...this.snapshot.presenceByUid };
        for (const entry of msg.statuses) {
          nextPresence[entry.uid] = entry;
        }
        this.setSnapshot({ presenceByUid: nextPresence });
        break;
      }
      case 'friend_presence_update': {
        this.setSnapshot({
          presenceByUid: {
            ...this.snapshot.presenceByUid,
            [msg.info.uid]: msg.info,
          },
        });
        break;
      }
      case 'game_invite_received': {
        this.liveInviteListeners.forEach((fn) => fn(msg.invite));
        break;
      }
      case 'game_invite_response': {
        if (msg.response === 'declined') {
          this.setSnapshot({
            notice: `${msg.fromCallsign} declined your room invitation.`,
          });
        }
        this.inviteResponseListeners.forEach((fn) => fn(msg));
        break;
      }
      case 'social_push': {
        this.socialPushListeners.forEach((fn) => fn(msg));
        break;
      }
      case 'room_chat_message': {
        const existingIds = new Set(this.snapshot.chatMessages.map((m) => m.id));
        if (!existingIds.has(msg.message.id)) {
          this.setSnapshot({
            chatMessages: [...this.snapshot.chatMessages, msg.message].slice(-50),
            chatError: null,
          });
        }
        break;
      }
      case 'chat_error': {
        this.setSnapshot({ chatError: msg.message });
        break;
      }
      case 'room_joined': {
        if (msg.reconnectToken) {
          this.saveReconnectSession({
            roomCode: msg.room.code,
            reconnectToken: msg.reconnectToken,
          });
        }
        this.setSnapshot({
          clientId: msg.clientId,
          room: msg.room,
          coopState: msg.room.coopState ?? null,
          peerReconnecting: null,
          chatMessages: msg.room.chatHistory ?? [],
          chatError: null,
          lastError: null,
          notice: null,
        });
        break;
      }
      case 'room_state': {
        this.setSnapshot({
          room: msg.room,
          coopState: msg.room.coopState ?? this.snapshot.coopState,
          chatMessages: msg.room.chatHistory ?? this.snapshot.chatMessages,
          lastError: null,
        });
        break;
      }
      case 'left_room': {
        this.saveReconnectSession(null);
        this.setSnapshot({
          room: null,
          coopState: null,
          peerReconnecting: null,
          chatMessages: [],
          chatError: null,
          lastError: null,
        });
        break;
      }
      case 'room_error': {
        if (msg.code === 'REJOIN_DENIED' || msg.code === 'ROOM_NOT_FOUND') {
          this.saveReconnectSession(null);
          if (msg.code === 'REJOIN_DENIED') {
            this.setSnapshot({ room: null, coopState: null, peerReconnecting: null });
          }
        }
        this.setSnapshot({
          lastError: msg.message,
        });
        break;
      }
      case 'game_started': {
        this.setSnapshot({
          room: msg.room,
          coopState: msg.coopState ?? msg.room.coopState ?? null,
          peerReconnecting: null,
          lastError: null,
          notice: null,
        });
        this.gameStartListeners.forEach((fn) =>
          fn({
            levelNumber: msg.levelNumber,
            mode: msg.mode,
            startedAt: msg.startedAt,
            room: msg.room,
            coopState: msg.coopState,
          }),
        );
        break;
      }
      case 'game_rejoined': {
        this.setSnapshot({
          room: msg.room,
          coopState: msg.coopState ?? msg.room.coopState ?? null,
          peerReconnecting: null,
          lastError: null,
          notice: 'Reconnected to active mission!',
        });
        this.gameRejoinListeners.forEach((fn) =>
          fn({
            levelNumber: msg.levelNumber,
            mode: msg.mode,
            startedAt: msg.startedAt,
            elapsedTime: msg.elapsedTime,
            room: msg.room,
            coopState: msg.coopState,
          }),
        );
        break;
      }
      case 'returned_to_lobby': {
        this.setSnapshot({
          room: msg.room,
          coopState: null,
          peerReconnecting: null,
          lastError: null,
        });
        this.lobbyReturnListeners.forEach((fn) => fn(msg.room));
        break;
      }
      case 'peer_state': {
        this.peerStateListeners.forEach((fn) => fn(msg.state));
        break;
      }
      case 'peer_event': {
        this.peerEventListeners.forEach((fn) =>
          fn({
            clientId: msg.clientId,
            name: msg.name,
            event: msg.event,
          }),
        );
        break;
      }
      case 'peer_reconnecting': {
        this.setSnapshot({
          peerReconnecting: {
            clientId: msg.clientId,
            name: msg.name,
            graceSeconds: msg.graceSeconds,
            startedAtMs: Date.now(),
          },
          notice: `${msg.name} connection dropped — waiting up to ${msg.graceSeconds}s for reconnect…`,
        });
        break;
      }
      case 'peer_reconnected': {
        this.setSnapshot({
          peerReconnecting: null,
          notice: `${msg.name} reconnected to the mission!`,
        });
        break;
      }
      case 'peer_disconnected': {
        const verb = msg.reason === 'left' ? 'left the room' : 'disconnected';
        this.setSnapshot({
          peerReconnecting: null,
          notice: `${msg.name} ${verb}.`,
        });
        break;
      }
      case 'coop_state_sync': {
        this.setSnapshot({ coopState: msg.coopState });
        this.coopStateSyncListeners.forEach((fn) => fn(msg.coopState));
        break;
      }
      case 'coop_mission_completed': {
        this.setSnapshot({
          room: msg.room,
          coopState: msg.coopState,
        });
        this.coopCompletedListeners.forEach((fn) =>
          fn({
            room: msg.room,
            coopState: msg.coopState,
            sharedTimeSeconds: msg.sharedTimeSeconds,
            stars: msg.stars,
          }),
        );
        break;
      }
      case 'coop_both_downed': {
        this.setSnapshot({
          room: msg.room,
          coopState: msg.coopState,
        });
        this.coopBothDownedListeners.forEach((fn) =>
          fn({
            room: msg.room,
            coopState: msg.coopState,
          }),
        );
        break;
      }
      case 'coop_mission_restarted': {
        this.setSnapshot({
          room: msg.room,
          coopState: msg.coopState,
          peerReconnecting: null,
          lastError: null,
        });
        this.coopRestartedListeners.forEach((fn) =>
          fn({
            levelNumber: msg.levelNumber,
            startedAt: msg.startedAt,
            room: msg.room,
            coopState: msg.coopState,
          }),
        );
        break;
      }
      case 'match_result': {
        this.setSnapshot({
          room: msg.room,
        });
        this.matchResultListeners.forEach((fn) => fn(msg.room));
        break;
      }
    }
  }

  public async authenticateWithFirebase(
    idToken: string,
    playerId: string,
    callsign: string,
  ): Promise<boolean> {
    try {
      await this.connect();
    } catch {
      return false;
    }
    return this.send({
      type: 'auth_firebase',
      idToken,
      playerId,
      callsign,
    });
  }

  public updatePresence(status: 'online' | 'in-game', levelNumber?: number, callsign?: string) {
    this.desiredPresence = { status, levelNumber, callsign };
    if (this.snapshot.authenticatedUid) {
      this.send({
        type: 'presence_update',
        status,
        levelNumber,
        callsign,
      });
    }
  }

  public subscribeFriendPresence(friendUids: string[]) {
    this.watchedFriendUids = Array.from(new Set(friendUids)).slice(0, 100);
    if (this.snapshot.authenticatedUid) {
      this.send({
        type: 'subscribe_presence',
        friendUids: this.watchedFriendUids,
      });
    }
  }

  public sendGameInvitePush(
    toUid: string,
    inviteId: string,
    roomCode: string,
    levelNumber: number,
  ) {
    this.send({
      type: 'send_game_invite',
      toUid,
      inviteId,
      roomCode,
      levelNumber,
    });
  }

  public respondGameInvitePush(
    toUid: string,
    inviteId: string,
    response: 'accepted' | 'declined',
    roomCode: string,
  ) {
    this.send({
      type: 'respond_game_invite',
      toUid,
      inviteId,
      response,
      roomCode,
    });
  }

  public notifyFriendEvent(
    toUid: string,
    kind: 'friend_request' | 'friend_accepted' | 'friend_removed',
  ) {
    this.send({
      type: 'notify_friend_event',
      toUid,
      kind,
    });
  }

  public sendRoomChat(text: string): boolean {
    const cleaned = text.trim().slice(0, 160);
    if (!cleaned) {
      this.setSnapshot({ chatError: 'Message cannot be empty.' });
      return false;
    }
    this.clearChatError();
    return this.send({ type: 'room_chat', text: cleaned });
  }

  public async createRoom(
    name: string,
    appearance: PlayerAppearance,
    levelNumber = 1,
    mode: RoomMode = 'versus',
  ): Promise<boolean> {
    try {
      await this.connect();
      await this.syncAuthIfAvailable();
    } catch {
      return false;
    }
    this.clearError();
    this.clearNotice();
    return this.send({
      type: 'create_room',
      name: setSavedPlayerName(name),
      appearance,
      levelNumber,
      mode,
    });
  }

  public async joinRoom(
    code: string,
    name: string,
    appearance: PlayerAppearance,
  ): Promise<boolean> {
    const cleanedCode = code.replace(/\D+/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(cleanedCode)) {
      this.setSnapshot({
        lastError: 'Please enter a valid 6-digit Room Code.',
      });
      return false;
    }
    try {
      await this.connect();
      await this.syncAuthIfAvailable();
    } catch {
      return false;
    }
    this.clearError();
    this.clearNotice();
    return this.send({
      type: 'join_room',
      code: cleanedCode,
      name: setSavedPlayerName(name),
      appearance,
    });
  }

  public async attemptReconnectRoom(): Promise<boolean> {
    const saved = this.reconnectSession ?? this.loadReconnectSession();
    if (!saved) return false;
    this.reconnectSession = saved;
    try {
      await this.connect();
      await this.syncAuthIfAvailable();
    } catch {
      return false;
    }
    return this.send({
      type: 'rejoin_room',
      code: saved.roomCode,
      reconnectToken: saved.reconnectToken,
    });
  }

  public leaveRoom() {
    this.saveReconnectSession(null);
    this.send({ type: 'leave_room' });
    this.setSnapshot({
      room: null,
      coopState: null,
      peerReconnecting: null,
      chatMessages: [],
      chatError: null,
      notice: null,
      lastError: null,
    });
  }

  public setReady(ready: boolean) {
    this.send({ type: 'set_ready', ready });
  }

  public updateProfile(name: string, appearance: PlayerAppearance) {
    this.send({
      type: 'update_profile',
      name: setSavedPlayerName(name),
      appearance,
    });
  }

  public selectLevel(levelNumber: number, mode?: RoomMode) {
    this.send({ type: 'select_level', levelNumber, mode });
  }

  public setRoomMode(mode: RoomMode) {
    this.send({ type: 'set_room_mode', mode });
  }

  public startGame(levelNumber?: number, mode?: RoomMode) {
    this.clearError();
    this.send({ type: 'start_game', levelNumber, mode });
  }

  public returnToLobby() {
    this.send({ type: 'return_to_lobby' });
  }

  public sendPlayerState(state: Omit<RemotePlayerSyncState, 'clientId' | 'name'>) {
    this.send({ type: 'player_state', state });
  }

  public sendPlayerEvent(event: MultiplayerGameEvent) {
    this.send({ type: 'player_event', event });
  }

  public sendCoopSwitchesHeld(heldSwitchIds: string[], latchedSwitchIds?: string[]) {
    this.send({ type: 'coop_switches_held', heldSwitchIds, latchedSwitchIds });
  }

  public sendCoopCollect(kind: 'crystal' | 'coin', id: string, value?: number) {
    this.send({ type: 'coop_collect', kind, id, value });
  }

  public sendCoopDowned(pos: Vec3Tuple) {
    this.send({ type: 'coop_downed', pos });
  }

  public sendCoopRevive(targetClientId?: string) {
    this.send({ type: 'coop_revive', targetClientId });
  }

  public sendCoopPortalState(atPortal: boolean) {
    this.send({ type: 'coop_portal_state', atPortal });
  }

  public restartCoopMission() {
    this.send({ type: 'coop_restart_mission' });
  }
}

export const multiplayerClient = new MultiplayerClient();
