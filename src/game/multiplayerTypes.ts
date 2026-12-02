import { GravityDir, PlayerAppearance, Vec3Tuple } from './types';

export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export type RoomStatus = 'waiting' | 'playing' | 'finished';

export type RoomMode = 'versus' | 'coop';

export type PresenceStatus = 'online' | 'in-game' | 'offline';

export interface PresenceInfo {
  uid: string;
  status: PresenceStatus;
  levelNumber?: number;
  roomCode?: string | null;
  updatedAt: number;
}

export interface RoomChatMessage {
  id: string;
  clientId: string;
  uid?: string;
  name: string;
  text: string;
  ts: number;
}

export interface LiveGameInvitePush {
  inviteId: string;
  fromUid: string;
  fromPlayerId: string;
  fromCallsign: string;
  roomCode: string;
  levelNumber: number;
  mode?: RoomMode;
  createdAt: number;
}

export interface MultiplayerMember {
  clientId: string;
  uid?: string;
  playerId?: string;
  name: string;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  appearance: PlayerAppearance;
  score: number;
  finished: boolean;
  finishTime: number | null;
  deaths: number;
}

export interface CoopRoomStateSync {
  latchedSwitches: string[];
  heldSwitches: string[];
  completedSyncGroups: string[];
  openedDoors: string[];
  collectedCrystalIds: string[];
  collectedCoinIds: string[];
  downedPlayers: Record<string, Vec3Tuple>;
  playersAtPortal: string[];
  revivesCount: number;
  bothDowned?: boolean;
}

export interface MultiplayerRoom {
  code: string;
  mode: RoomMode;
  status: RoomStatus;
  levelNumber: number;
  hostId: string;
  startedAt: number | null;
  winnerId: string | null;
  members: MultiplayerMember[];
  chatHistory?: RoomChatMessage[];
  coopState?: CoopRoomStateSync;
}

export interface RemotePlayerSyncState {
  clientId: string;
  name: string;
  pos: Vec3Tuple;
  vel: Vec3Tuple;
  gravity: GravityDir;
  grounded: boolean;
  facingYaw: number;
  squash: number;
  appearance: PlayerAppearance;
  shieldActive?: boolean;
  timeFrozen?: boolean;
  dashActive?: boolean;
  dead?: boolean;
  score?: number;
  crystalsCollected?: number;
  ts: number;
}

export type MultiplayerGameEvent =
  | { kind: 'jump'; pos: Vec3Tuple; gravity: GravityDir }
  | { kind: 'gravity_shift'; pos: Vec3Tuple; gravity: GravityDir }
  | { kind: 'crystal'; crystalId: string; pos: Vec3Tuple }
  | { kind: 'respawn'; pos: Vec3Tuple; gravity: GravityDir; deaths: number }
  | { kind: 'finish'; elapsedTime: number; score: number; deaths: number; crystalsCollected: number };

export type ClientToServerMessage =
  | {
      type: 'auth_firebase';
      idToken: string;
      playerId: string;
      callsign: string;
    }
  | {
      type: 'presence_update';
      status: 'online' | 'in-game';
      levelNumber?: number;
      callsign?: string;
    }
  | {
      type: 'subscribe_presence';
      friendUids: string[];
    }
  | {
      type: 'send_game_invite';
      toUid: string;
      inviteId: string;
      roomCode: string;
      levelNumber: number;
    }
  | {
      type: 'respond_game_invite';
      toUid: string;
      inviteId: string;
      response: 'accepted' | 'declined';
      roomCode: string;
    }
  | {
      type: 'notify_friend_event';
      toUid: string;
      kind: 'friend_request' | 'friend_accepted' | 'friend_removed';
    }
  | {
      type: 'room_chat';
      text: string;
    }
  | {
      type: 'create_room';
      name: string;
      appearance: PlayerAppearance;
      levelNumber?: number;
      mode?: RoomMode;
    }
  | {
      type: 'join_room';
      code: string;
      name: string;
      appearance: PlayerAppearance;
    }
  | {
      type: 'rejoin_room';
      code: string;
      reconnectToken: string;
    }
  | { type: 'leave_room' }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'update_profile'; name?: string; appearance?: PlayerAppearance }
  | { type: 'select_level'; levelNumber: number; mode?: RoomMode }
  | { type: 'set_room_mode'; mode: RoomMode }
  | { type: 'start_game'; levelNumber?: number; mode?: RoomMode }
  | { type: 'return_to_lobby' }
  | { type: 'player_state'; state: Omit<RemotePlayerSyncState, 'clientId' | 'name'> }
  | { type: 'player_event'; event: MultiplayerGameEvent }
  | { type: 'coop_switches_held'; heldSwitchIds: string[]; latchedSwitchIds?: string[] }
  | { type: 'coop_collect'; kind: 'crystal' | 'coin'; id: string; value?: number }
  | { type: 'coop_downed'; pos: Vec3Tuple }
  | { type: 'coop_revive'; targetClientId?: string }
  | { type: 'coop_portal_state'; atPortal: boolean }
  | { type: 'coop_restart_mission' }
  | { type: 'ping'; ts: number };

export type ServerToClientMessage =
  | { type: 'welcome'; clientId: string }
  | { type: 'auth_ok'; uid: string; playerId: string }
  | { type: 'auth_error'; message: string }
  | { type: 'presence_snapshot'; statuses: PresenceInfo[] }
  | { type: 'friend_presence_update'; info: PresenceInfo }
  | { type: 'game_invite_received'; invite: LiveGameInvitePush }
  | {
      type: 'game_invite_response';
      inviteId: string;
      fromUid: string;
      fromCallsign: string;
      response: 'accepted' | 'declined';
      roomCode: string;
    }
  | {
      type: 'social_push';
      fromUid: string;
      fromCallsign: string;
      kind: 'friend_request' | 'friend_accepted' | 'friend_removed';
    }
  | { type: 'room_chat_message'; message: RoomChatMessage }
  | { type: 'chat_error'; message: string; retryAfterMs?: number }
  | { type: 'room_joined'; clientId: string; room: MultiplayerRoom; reconnectToken?: string }
  | { type: 'room_state'; room: MultiplayerRoom }
  | { type: 'left_room' }
  | { type: 'room_error'; code: string; message: string }
  | {
      type: 'game_started';
      levelNumber: number;
      mode: RoomMode;
      startedAt: number;
      room: MultiplayerRoom;
      coopState?: CoopRoomStateSync;
    }
  | {
      type: 'game_rejoined';
      levelNumber: number;
      mode: RoomMode;
      startedAt: number;
      elapsedTime: number;
      room: MultiplayerRoom;
      coopState?: CoopRoomStateSync;
    }
  | { type: 'returned_to_lobby'; room: MultiplayerRoom }
  | { type: 'peer_state'; state: RemotePlayerSyncState }
  | { type: 'peer_event'; clientId: string; name: string; event: MultiplayerGameEvent }
  | { type: 'peer_disconnected'; clientId: string; name: string; reason: 'left' | 'disconnected' }
  | { type: 'peer_reconnecting'; clientId: string; name: string; graceSeconds: number }
  | { type: 'peer_reconnected'; clientId: string; name: string }
  | { type: 'coop_state_sync'; coopState: CoopRoomStateSync }
  | {
      type: 'coop_mission_completed';
      room: MultiplayerRoom;
      coopState: CoopRoomStateSync;
      sharedTimeSeconds: number;
      stars: number;
    }
  | { type: 'coop_both_downed'; room: MultiplayerRoom; coopState: CoopRoomStateSync }
  | {
      type: 'coop_mission_restarted';
      levelNumber: number;
      startedAt: number;
      room: MultiplayerRoom;
      coopState: CoopRoomStateSync;
    }
  | { type: 'match_result'; room: MultiplayerRoom }
  | { type: 'pong'; ts: number; serverTs: number };
