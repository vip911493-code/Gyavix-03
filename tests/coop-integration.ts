import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createGravityServer } from '../server.ts';
import { COOP_MISSIONS } from '../src/game/coopMissions.ts';
import { getWorldForLevel } from '../src/game/worlds.ts';
import { CoopRoomStateSync } from '../src/game/multiplayerTypes.ts';
import { Vec3Tuple } from '../src/game/types.ts';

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

function insideBounds(
  pos: Vec3Tuple,
  b: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number },
): boolean {
  return (
    pos.x >= b.minX &&
    pos.x <= b.maxX &&
    pos.y >= b.minY &&
    pos.y <= b.maxY &&
    pos.z >= b.minZ &&
    pos.z <= b.maxZ
  );
}

function validateAll20Missions() {
  assert.equal(COOP_MISSIONS.length, 20, 'Must define exactly 20 Co-op missions');
  const seenIds = new Set<string>();

  for (let i = 0; i < COOP_MISSIONS.length; i++) {
    const m = COOP_MISSIONS[i];
    const expectedNum = i + 1;
    const expectedId = `coop-${String(expectedNum).padStart(2, '0')}`;
    assert.equal(m.number, expectedNum, `Mission ${m.id} number mismatch`);
    assert.equal(m.id, expectedId, `Mission ${m.id} id mismatch`);
    assert.equal(m.isCoop, true, `Mission ${m.id} must have isCoop=true`);
    assert.ok(m.parTime > 0, `Mission ${m.id} parTime must be positive`);
    assert.ok(m.platforms.length >= 2, `Mission ${m.id} needs platforms`);

    assert.ok(!seenIds.has(m.id), `Duplicate mission id ${m.id}`);
    seenIds.add(m.id);

    const world = getWorldForLevel(m.number, m.id);
    assert.ok(world && world.number >= 1 && world.number <= 10, `Invalid world for ${m.id}`);

    // Bounds checks
    assert.ok(insideBounds(m.spawnPos, m.bounds), `${m.id} spawnPos out of bounds`);
    if (m.spawnPosP2) {
      assert.ok(insideBounds(m.spawnPosP2, m.bounds), `${m.id} spawnPosP2 out of bounds`);
    }
    assert.ok(insideBounds(m.portalPos, m.bounds), `${m.id} portalPos out of bounds`);

    const switchIds = new Set((m.switches ?? []).map((s) => s.id));
    assert.ok(switchIds.size >= 2, `${m.id} must have at least 2 switches`);

    for (const s of m.switches ?? []) {
      assert.ok(insideBounds(s.pos, m.bounds), `${m.id} switch ${s.id} out of bounds`);
    }
    for (const c of m.crystals) {
      assert.ok(insideBounds(c.pos, m.bounds), `${m.id} crystal ${c.id} out of bounds`);
    }
    for (const coin of m.coins ?? []) {
      assert.ok(insideBounds(coin.pos, m.bounds), `${m.id} coin ${coin.id} out of bounds`);
    }
    for (const cp of m.checkpoints) {
      assert.ok(insideBounds(cp.pos, m.bounds), `${m.id} checkpoint ${cp.id} out of bounds`);
    }

    // Simultaneous switch groups must reference 2 distinct valid switch IDs
    assert.ok(
      m.coopSimultaneousGroups && m.coopSimultaneousGroups.length >= 1,
      `${m.id} must have at least 1 simultaneous switch group`,
    );
    for (const grp of m.coopSimultaneousGroups) {
      assert.equal(grp.switchIds.length, 2, `${m.id} group ${grp.id} must have 2 switchIds`);
      assert.notEqual(
        grp.switchIds[0],
        grp.switchIds[1],
        `${m.id} group ${grp.id} switchIds must be distinct`,
      );
      assert.ok(switchIds.has(grp.switchIds[0]), `${m.id} missing switch ${grp.switchIds[0]}`);
      assert.ok(switchIds.has(grp.switchIds[1]), `${m.id} missing switch ${grp.switchIds[1]}`);
    }

    // Portal unlock switches & doors & cooperative bridges must reference valid switch IDs
    for (const swId of m.portalUnlockSwitches ?? []) {
      assert.ok(switchIds.has(swId), `${m.id} portalUnlockSwitches unknown id ${swId}`);
    }
    for (const d of m.doors ?? []) {
      for (const req of d.requiredSwitchIds) {
        assert.ok(switchIds.has(req), `${m.id} door ${d.id} unknown requiredSwitchId ${req}`);
      }
      for (const alt of d.alternateUnlockSwitchIds ?? []) {
        assert.ok(switchIds.has(alt), `${m.id} door ${d.id} unknown alternateUnlockSwitchId ${alt}`);
      }
    }
    for (const p of m.platforms) {
      for (const req of p.requiredSwitchIds ?? []) {
        assert.ok(switchIds.has(req), `${m.id} platform ${p.id} unknown requiredSwitchId ${req}`);
      }
      for (const alt of p.alternateUnlockSwitchIds ?? []) {
        assert.ok(switchIds.has(alt), `${m.id} platform ${p.id} unknown alternateUnlockSwitchId ${alt}`);
      }
    }
  }
}

const DEFAULT_APPEARANCE = {
  skinId: 'vanguard',
  armorId: 'standard-mk1',
  effectId: 'cryo-cyan',
  primaryColorId: 'skin-default',
  accentColorId: 'effect-default',
};

async function runTests() {
  // 1. Validate all 20 Co-op missions geometrically & structurally
  validateAll20Missions();

  // 2. Boot real Express + WebSocket server with short reconnect grace for automated test
  const TOKEN_MAP = new Map<string, string>([
    ['token_alice', 'uid_alice'],
    ['token_bob', 'uid_bob'],
  ]);

  const server = await createGravityServer({
    enableVite: false,
    reconnectGraceMs: 5000,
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
    const welA = await clientA.waitFor((m) => m.type === 'welcome', 'welcome A');
    const welB = await clientB.waitFor((m) => m.type === 'welcome', 'welcome B');
    const aliceId = String(welA.clientId);
    const bobId = String(welB.clientId);

    clientA.send({
      type: 'auth_firebase',
      idToken: 'token_alice',
      playerId: 'GRV-ALICE1',
      callsign: 'Alice',
    });
    clientB.send({
      type: 'auth_firebase',
      idToken: 'token_bob',
      playerId: 'GRV-BOB002',
      callsign: 'Bob',
    });
    await clientA.waitFor((m) => m.type === 'auth_ok', 'auth_ok A');
    await clientB.waitFor((m) => m.type === 'auth_ok', 'auth_ok B');

    // 3. Create Co-op room (mode: 'coop', mission 1) & invite friend Bob
    clientA.send({
      type: 'create_room',
      name: 'Alice',
      appearance: DEFAULT_APPEARANCE,
      levelNumber: 1,
      mode: 'coop',
    });
    const joinedA = await clientA.waitFor((m) => m.type === 'room_joined', 'room_joined A');
    const roomA = joinedA.room as { code: string; mode: string; levelNumber: number };
    assert.equal(roomA.mode, 'coop');
    assert.equal(roomA.levelNumber, 1);
    assert.ok(typeof joinedA.reconnectToken === 'string' && joinedA.reconnectToken.length >= 16);

    clientA.send({
      type: 'send_game_invite',
      toUid: 'uid_bob',
      inviteId: 'inv-coop-1',
      roomCode: roomA.code,
      levelNumber: 1,
    });
    const invRecv = await clientB.waitFor(
      (m) => m.type === 'game_invite_received',
      'game_invite_received B',
    );
    assert.equal((invRecv.invite as { roomCode: string }).roomCode, roomA.code);

    clientB.send({
      type: 'respond_game_invite',
      toUid: 'uid_alice',
      inviteId: 'inv-coop-1',
      response: 'accepted',
      roomCode: roomA.code,
    });
    await clientA.waitFor((m) => m.type === 'game_invite_response', 'invite response A');

    // Bob joins using room code
    clientB.send({
      type: 'join_room',
      code: roomA.code,
      name: 'Bob',
      appearance: DEFAULT_APPEARANCE,
    });
    const joinedB = await clientB.waitFor((m) => m.type === 'room_joined', 'room_joined B');
    const bobReconnectToken = String(joinedB.reconnectToken);
    assert.ok(bobReconnectToken.length >= 16);
    assert.equal((joinedB.room as { mode: string }).mode, 'coop');
    // Verify serialized room never leaks reconnectToken
    const roomStateForA = await clientA.waitFor((m) => m.type === 'room_state', 'room_state A');
    assert.equal(
      JSON.stringify(roomStateForA.room).includes(bobReconnectToken),
      false,
      'reconnectToken must never leak to peer',
    );

    // 4. Both ready & start Co-op Mission 02 (test reversible bridge plate + latch first!)
    clientA.send({ type: 'select_level', levelNumber: 2, mode: 'coop' });
    await clientB.waitFor(
      (m) => m.type === 'room_state' && (m.room as { levelNumber: number }).levelNumber === 2,
      'select_level 2 B',
    );

    clientA.send({ type: 'set_ready', ready: true });
    clientB.send({ type: 'set_ready', ready: true });
    await clientA.waitFor(
      (m) =>
        m.type === 'room_state' &&
        (m.room as { members: Array<{ ready: boolean }> }).members.every((x) => x.ready),
      'both ready A',
    );

    clientA.send({ type: 'start_game', levelNumber: 2, mode: 'coop' });
    const startedA = await clientA.waitFor((m) => m.type === 'game_started', 'game_started A');
    const startedB = await clientB.waitFor((m) => m.type === 'game_started', 'game_started B');
    assert.equal(startedA.mode, 'coop');
    assert.equal(startedB.levelNumber, 2);

    // 5. Bridge plate held (c2-hold) & released (reversible), then latched permanently (c2-latch)
    clientA.send({ type: 'coop_switches_held', heldSwitchIds: ['c2-hold'], latchedSwitchIds: [] });
    const syncHold = await clientB.waitFor(
      (m) =>
        m.type === 'coop_state_sync' &&
        (m.coopState as CoopRoomStateSync).heldSwitches.includes('c2-hold'),
      'coop hold sync',
    );
    assert.equal((syncHold.coopState as CoopRoomStateSync).latchedSwitches.includes('c2-hold'), false);

    clientA.send({ type: 'coop_switches_held', heldSwitchIds: [], latchedSwitchIds: [] });
    await clientB.waitFor(
      (m) =>
        m.type === 'coop_state_sync' &&
        !(m.coopState as CoopRoomStateSync).heldSwitches.includes('c2-hold'),
      'coop release sync',
    );

    clientB.send({ type: 'coop_switches_held', heldSwitchIds: [], latchedSwitchIds: ['c2-latch'] });
    const syncLatch = await clientA.waitFor(
      (m) =>
        m.type === 'coop_state_sync' &&
        (m.coopState as CoopRoomStateSync).latchedSwitches.includes('c2-latch'),
      'coop latch sync',
    );
    assert.ok((syncLatch.coopState as CoopRoomStateSync).latchedSwitches.includes('c2-latch'));

    // 6. Simultaneous switch lock enforcement on Mission 02 (c2-sync-a & c2-sync-b)
    // Alice alone holds c2-sync-a -> sync-02 must NOT complete!
    clientA.send({
      type: 'coop_switches_held',
      heldSwitchIds: ['c2-sync-a'],
      latchedSwitchIds: [],
    });
    const syncOneOnly = await clientB.waitFor(
      (m) =>
        m.type === 'coop_state_sync' &&
        (m.coopState as CoopRoomStateSync).heldSwitches.includes('c2-sync-a'),
      'coop one-sided sync',
    );
    assert.equal((syncOneOnly.coopState as CoopRoomStateSync).completedSyncGroups.length, 0);

    // Even if Alice tries to claim holding BOTH switches herself, server enforces distinct players!
    clientA.send({
      type: 'coop_switches_held',
      heldSwitchIds: ['c2-sync-a', 'c2-sync-b'],
      latchedSwitchIds: [],
    });
    const syncSpoof = await clientB.waitFor(
      (m) =>
        m.type === 'coop_state_sync' &&
        (m.coopState as CoopRoomStateSync).heldSwitches.includes('c2-sync-b'),
      'coop same-player spoof check',
    );
    assert.equal(
      (syncSpoof.coopState as CoopRoomStateSync).completedSyncGroups.length,
      0,
      'Single player must not satisfy 2-player simultaneous switch group',
    );

    // Now Alice holds c2-sync-a AND Bob holds c2-sync-b simultaneously -> unlocks sync-02 & door!
    clientA.send({ type: 'coop_switches_held', heldSwitchIds: ['c2-sync-a'], latchedSwitchIds: [] });
    clientB.send({ type: 'coop_switches_held', heldSwitchIds: ['c2-sync-b'], latchedSwitchIds: [] });
    const syncBoth = await clientA.waitFor(
      (m) =>
        m.type === 'coop_state_sync' &&
        (m.coopState as CoopRoomStateSync).completedSyncGroups.includes('sync-02'),
      'coop simultaneous lock completed',
    );
    assert.ok((syncBoth.coopState as CoopRoomStateSync).openedDoors.includes('c2-door'));

    // 7. Shared crystal collection & Teammate Downed + Revive
    clientA.send({ type: 'coop_collect', kind: 'crystal', id: 'c2-cr1', value: 140 });
    await clientB.waitFor(
      (m) =>
        m.type === 'coop_state_sync' &&
        (m.coopState as CoopRoomStateSync).collectedCrystalIds.includes('c2-cr1'),
      'coop crystal sync',
    );

    clientB.send({ type: 'coop_downed', pos: { x: 2, y: -3, z: 0 } });
    await clientA.waitFor(
      (m) =>
        m.type === 'coop_state_sync' &&
        Boolean((m.coopState as CoopRoomStateSync).downedPlayers[bobId]),
      'coop downed B sync',
    );

    clientA.send({ type: 'coop_revive', targetClientId: bobId });
    const revivedSync = await clientB.waitFor(
      (m) =>
        m.type === 'coop_state_sync' &&
        !(m.coopState as CoopRoomStateSync).downedPlayers[bobId] &&
        (m.coopState as CoopRoomStateSync).revivesCount === 1,
      'coop revive sync',
    );
    assert.equal((revivedSync.coopState as CoopRoomStateSync).revivesCount, 1);

    // 8. Mid-mission disconnect & reconnect via reconnectToken
    clientB.close();
    const reconnectingNotice = await clientA.waitFor(
      (m) => m.type === 'peer_reconnecting',
      'peer_reconnecting A',
    );
    assert.equal(reconnectingNotice.name, 'Bob');

    const clientB2 = new TestWsClient(wsUrl);
    try {
      await clientB2.waitOpen();
      await clientB2.waitFor((m) => m.type === 'welcome', 'welcome B2');
      clientB2.send({
        type: 'auth_firebase',
        idToken: 'token_bob',
        playerId: 'GRV-BOB002',
        callsign: 'Bob',
      });
      await clientB2.waitFor((m) => m.type === 'auth_ok', 'auth_ok B2');

      clientB2.send({
        type: 'rejoin_room',
        code: roomA.code,
        reconnectToken: bobReconnectToken,
      });

      const rejoinedB = await clientB2.waitFor(
        (m) => m.type === 'game_rejoined',
        'game_rejoined B2',
      );
      await clientA.waitFor((m) => m.type === 'peer_reconnected', 'peer_reconnected A');

      const restoredCoop = rejoinedB.coopState as CoopRoomStateSync;
      assert.ok(restoredCoop.completedSyncGroups.includes('sync-02'), 'Sync group preserved on reconnect');
      assert.ok(restoredCoop.collectedCrystalIds.includes('c2-cr1'), 'Collected crystal preserved on reconnect');
      assert.equal(restoredCoop.revivesCount, 1, 'Revive count preserved on reconnect');

      // 9. Both players enter unlocked portal together -> coop_mission_completed
      clientA.send({ type: 'coop_portal_state', atPortal: true });
      await clientB2.waitFor(
        (m) =>
          m.type === 'coop_state_sync' &&
          (m.coopState as CoopRoomStateSync).playersAtPortal.includes(aliceId),
        'alice at portal sync',
      );

      clientB2.send({ type: 'coop_portal_state', atPortal: true });
      const completedA = await clientA.waitFor(
        (m) => m.type === 'coop_mission_completed',
        'coop_mission_completed A',
      );
      const completedB = await clientB2.waitFor(
        (m) => m.type === 'coop_mission_completed',
        'coop_mission_completed B2',
      );
      assert.ok((completedA.stars as number) >= 1 && (completedA.stars as number) <= 3);
      assert.equal(completedA.stars, completedB.stars, 'Both players receive identical Co-op stars');

      // 10. Verify both-downed failure & shared mission restart
      clientA.send({ type: 'coop_restart_mission' });
      await clientA.waitFor((m) => m.type === 'coop_mission_restarted', 'coop_mission_restarted A');
      await clientB2.waitFor((m) => m.type === 'coop_mission_restarted', 'coop_mission_restarted B2');

      clientA.send({ type: 'coop_downed', pos: { x: -9, y: -3, z: 0 } });
      clientB2.send({ type: 'coop_downed', pos: { x: -8, y: -3, z: 0 } });
      await clientA.waitFor((m) => m.type === 'coop_both_downed', 'coop_both_downed A');
      await clientB2.waitFor((m) => m.type === 'coop_both_downed', 'coop_both_downed B2');
    } finally {
      clientB2.close();
    }

    console.log('ALL 20 CO-OP MISSIONS & ONLINE CO-OP INTEGRATION TESTS PASSED');
  } finally {
    clientA.close();
    clientB.close();
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
  }
}

runTests()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('Co-op integration test failed:', err);
    process.exit(1);
  });
