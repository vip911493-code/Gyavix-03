import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createGravityServer } from '../server.ts';
import {
  normalizePlayerIdInput,
  orderedPairId,
  PLAYER_ID_REGEX,
  sanitizeCallsignInput,
} from '../src/game/friendsService.ts';

interface Msg {
  type: string;
  [key: string]: unknown;
}

class TestWsClient {
  public ws: WebSocket;
  public queue: Msg[] = [];
  private waiters: Array<{
    pred: (m: Msg) => boolean;
    resolve: (m: Msg) => void;
    reject: (e: Error) => void;
    timer: NodeJS.Timeout;
  }> = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString('utf8')) as Msg;
      const idx = this.waiters.findIndex((w) => w.pred(parsed));
      if (idx !== -1) {
        const w = this.waiters.splice(idx, 1)[0];
        clearTimeout(w.timer);
        w.resolve(parsed);
      } else {
        this.queue.push(parsed);
      }
    });
  }

  async waitOpen(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise<void>((resolve, reject) => {
      this.ws.once('open', () => resolve());
      this.ws.once('error', (err) => reject(err));
    });
  }

  send(payload: unknown) {
    this.ws.send(JSON.stringify(payload));
  }

  async waitFor(pred: (m: Msg) => boolean, label: string, timeoutMs = 4000): Promise<Msg> {
    const existingIdx = this.queue.findIndex(pred);
    if (existingIdx !== -1) {
      return this.queue.splice(existingIdx, 1)[0];
    }
    return new Promise<Msg>((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.waiters.findIndex((w) => w.timer === timer);
        if (i !== -1) this.waiters.splice(i, 1);
        reject(new Error(`Timed out waiting for: ${label}`));
      }, timeoutMs);
      this.waiters.push({ pred, resolve, reject, timer });
    });
  }

  close() {
    this.ws.close();
  }
}

async function runTests() {
  // 1. Verify Player ID normalization & pair ID determinism
  assert.equal(normalizePlayerIdInput('7k9p2m'), 'GRV-7K9P2M');
  assert.equal(normalizePlayerIdInput('grv-7k9p2m'), 'GRV-7K9P2M');
  assert.ok(PLAYER_ID_REGEX.test('GRV-7K9P2M'));
  assert.equal(orderedPairId('uid_b', 'uid_a'), 'uid_a_uid_b');
  assert.equal(sanitizeCallsignInput('  Nova\nPilot  '), 'Nova Pilot');

  // 2. Boot real Express + WebSocket server on ephemeral port with strict token verifier
  const TOKEN_MAP = new Map<string, string>([
    ['token_alpha', 'uid_alpha'],
    ['token_beta', 'uid_beta'],
  ]);

  const server = await createGravityServer({
    enableVite: false,
    verifyToken: async (idToken: string) => {
      const uid = TOKEN_MAP.get(idToken);
      if (!uid) throw new Error('Invalid token');
      return { uid };
    },
  });

  await new Promise<void>((resolve) => {
    server.httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.httpServer.address();
  assert.ok(addr && typeof addr === 'object');
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws/multiplayer`;

  const clientA = new TestWsClient(wsUrl);
  const clientB = new TestWsClient(wsUrl);

  try {
    await Promise.all([clientA.waitOpen(), clientB.waitOpen()]);
    await clientA.waitFor((m) => m.type === 'welcome', 'welcome A');
    await clientB.waitFor((m) => m.type === 'welcome', 'welcome B');

    // 3. Reject forged auth token
    clientA.send({
      type: 'auth_firebase',
      idToken: 'forged_token',
      playerId: 'GRV-AAAA11',
      callsign: 'Spoofer',
    });
    const authErr = await clientA.waitFor((m) => m.type === 'auth_error', 'auth_error');
    assert.ok(String(authErr.message).includes('authentication failed'));

    // 4. Authenticate Pilot A and Pilot B
    clientA.send({
      type: 'auth_firebase',
      idToken: 'token_alpha',
      playerId: 'GRV-ALPHA1',
      callsign: 'Nova',
    });
    const authOkA = await clientA.waitFor((m) => m.type === 'auth_ok', 'auth_ok A');
    assert.equal(authOkA.uid, 'uid_alpha');

    clientB.send({
      type: 'auth_firebase',
      idToken: 'token_beta',
      playerId: 'GRV-BETA22',
      callsign: 'Vortex',
    });
    const authOkB = await clientB.waitFor((m) => m.type === 'auth_ok', 'auth_ok B');
    assert.equal(authOkB.uid, 'uid_beta');

    // 5. Subscribe to presence & verify Online / In-Game / Offline transitions
    clientA.send({ type: 'subscribe_presence', friendUids: ['uid_beta'] });
    const snap = await clientA.waitFor((m) => m.type === 'presence_snapshot', 'presence_snapshot');
    const statuses = snap.statuses as Array<{ uid: string; status: string }>;
    assert.equal(statuses[0].uid, 'uid_beta');
    assert.equal(statuses[0].status, 'online');

    clientB.send({ type: 'presence_update', status: 'in-game', levelNumber: 12 });
    const inGameUpdate = await clientA.waitFor(
      (m) =>
        m.type === 'friend_presence_update' &&
        (m.info as { status?: string }).status === 'in-game',
      'friend_presence_update in-game',
    );
    assert.equal((inGameUpdate.info as { levelNumber?: number }).levelNumber, 12);

    // 6. Test friend request push notification
    clientA.send({
      type: 'notify_friend_event',
      toUid: 'uid_beta',
      kind: 'friend_request',
    });
    const reqPush = await clientB.waitFor((m) => m.type === 'social_push', 'social_push');
    assert.equal(reqPush.kind, 'friend_request');
    assert.equal(reqPush.fromUid, 'uid_alpha');

    // 7. Create room, reject mismatched invite, send valid invite, accept & join room
    clientA.send({
      type: 'create_room',
      name: 'Nova',
      appearance: {
        skinId: 'vanguard',
        armorId: 'standard-mk1',
        effectId: 'cryo-cyan',
        primaryColorId: 'skin-default',
        accentColorId: 'effect-default',
      },
      levelNumber: 7,
    });
    const joinedA = await clientA.waitFor((m) => m.type === 'room_joined', 'room_joined A');
    const roomCode = (joinedA.room as { code: string }).code;
    assert.match(roomCode, /^\d{6}$/);

    // Mismatched room code invite must be rejected by server
    clientA.send({
      type: 'send_game_invite',
      toUid: 'uid_beta',
      inviteId: 'inv_bad_1',
      roomCode: '999999',
      levelNumber: 7,
    });
    const mismatchErr = await clientA.waitFor(
      (m) => m.type === 'room_error' && m.code === 'ROOM_MISMATCH',
      'ROOM_MISMATCH',
    );
    assert.equal(mismatchErr.code, 'ROOM_MISMATCH');

    // Valid room invite
    clientA.send({
      type: 'send_game_invite',
      toUid: 'uid_beta',
      inviteId: 'inv_good_1',
      roomCode,
      levelNumber: 7,
    });
    const inviteRecv = await clientB.waitFor(
      (m) => m.type === 'game_invite_received',
      'game_invite_received',
    );
    assert.equal((inviteRecv.invite as { roomCode: string }).roomCode, roomCode);
    assert.equal((inviteRecv.invite as { levelNumber: number }).levelNumber, 7);

    // Accept invite & join room
    clientB.send({
      type: 'respond_game_invite',
      toUid: 'uid_alpha',
      inviteId: 'inv_good_1',
      response: 'accepted',
      roomCode,
    });
    const invResp = await clientA.waitFor(
      (m) => m.type === 'game_invite_response',
      'game_invite_response',
    );
    assert.equal(invResp.response, 'accepted');

    clientB.send({
      type: 'join_room',
      code: roomCode,
      name: 'Vortex',
      appearance: {
        skinId: 'vanguard',
        armorId: 'standard-mk1',
        effectId: 'cryo-cyan',
        primaryColorId: 'skin-default',
        accentColorId: 'effect-default',
      },
    });
    const joinedB = await clientB.waitFor((m) => m.type === 'room_joined', 'room_joined B');
    assert.equal((joinedB.room as { members: unknown[] }).members.length, 2);

    // 8. Test room text chat & server spam protection
    clientA.send({ type: 'room_chat', text: 'Ready to shift gravity!' });
    const chatRecvB = await clientB.waitFor(
      (m) => m.type === 'room_chat_message',
      'room_chat_message on B',
    );
    assert.equal((chatRecvB.message as { text: string }).text, 'Ready to shift gravity!');

    // Rapid second message within 700ms triggers spam cooldown error
    clientA.send({ type: 'room_chat', text: 'Spam burst!' });
    const spamErr = await clientA.waitFor((m) => m.type === 'chat_error', 'chat_error spam');
    assert.ok(String(spamErr.message).toLowerCase().includes('slow down'));

    // 9. Disconnect Pilot B -> Pilot A receives real-time Offline presence update
    clientB.close();
    const offlineUpdate = await clientA.waitFor(
      (m) =>
        m.type === 'friend_presence_update' &&
        (m.info as { status?: string }).status === 'offline',
      'friend_presence_update offline',
    );
    assert.equal((offlineUpdate.info as { uid: string }).uid, 'uid_beta');

    console.log('ALL SOCIAL INTEGRATION TESTS PASSED');
  } finally {
    clientA.close();
    clientB.close();
    await server.close();
  }
}

runTests().catch((err) => {
  console.error('SOCIAL INTEGRATION TEST FAILED:', err);
  process.exit(1);
});
