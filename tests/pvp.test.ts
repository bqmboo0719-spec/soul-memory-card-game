import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createPvpServer } from '../server/index';
import { PREBUILT_DECKS } from '../shared/cards';
import { ClientToServerMessage, ServerToClientMessage } from '../shared/types';

class TestWsClient {
  ws: WebSocket;
  queue: ServerToClientMessage[] = [];
  waiters: Array<(msg: ServerToClientMessage) => void> = [];
  pingCount = 0;

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('ping', () => {
      this.pingCount++;
    });
    this.ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as ServerToClientMessage;
      const waiter = this.waiters.shift();
      if (waiter) waiter(msg);
      else this.queue.push(msg);
    });
  }

  waitOpen(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.ws.once('open', () => resolve());
      this.ws.once('error', reject);
    });
  }

  send(msg: ClientToServerMessage): void {
    this.ws.send(JSON.stringify(msg));
  }

  nextMessage(timeoutMs = 5000): Promise<ServerToClientMessage> {
    if (this.queue.length > 0) return Promise.resolve(this.queue.shift()!);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WS message timeout')), timeoutMs);
      this.waiters.push((msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
    });
  }

  close(): void {
    this.ws.close();
  }
}

describe('WebSocket Online PvP Server', () => {
  const srv = createPvpServer({
    port: 0,
    serveStatic: false,
    heartbeatIntervalMs: 80,
    reconnectGraceMs: 350,
  });
  let port = 0;

  beforeAll(async () => {
    port = await srv.start();
  });

  afterAll(async () => {
    await srv.stop();
  });

  it('handles Room Creation, Room Join, private hand sanitization, Mulligan, and Turn actions', async () => {
    const url = `ws://127.0.0.1:${port}/ws`;
    const c0 = new TestWsClient(url);
    const c1 = new TestWsClient(url);
    await Promise.all([c0.waitOpen(), c1.waitOpen()]);

    // Player 0 creates room
    c0.send({
      type: 'CREATE_ROOM',
      playerName: 'Alice',
      deck: PREBUILT_DECKS[0].cards,
    });
    const created = await c0.nextMessage();
    expect(created.type).toBe('ROOM_CREATED');
    if (created.type !== 'ROOM_CREATED') return;
    const roomCode = created.roomCode;
    expect(roomCode.length).toBe(6);
    expect(created.sessionId.length).toBeGreaterThan(8);

    // Player 1 joins room
    c1.send({
      type: 'JOIN_ROOM',
      roomCode,
      playerName: 'Bob',
      deck: PREBUILT_DECKS[1].cards,
    });

    const [m0, m1] = await Promise.all([c0.nextMessage(), c1.nextMessage()]);
    expect(m0.type).toBe('MATCH_STARTED');
    expect(m1.type).toBe('MATCH_STARTED');
    if (m0.type !== 'MATCH_STARTED' || m1.type !== 'MATCH_STARTED') return;

    // Verify private hand sanitization
    expect(m0.state.players[0].hand.length).toBe(5);
    expect(m0.state.players[1].hand.length).toBe(0);
    expect(m0.state.players[1].handCount).toBe(5);

    expect(m1.state.players[1].hand.length).toBe(5);
    expect(m1.state.players[0].hand.length).toBe(0);
    expect(m1.state.players[0].handCount).toBe(5);

    // Both players complete Mulligan
    c0.send({ type: 'ACTION', action: { type: 'MULLIGAN', playerId: 0, returnInstanceIds: [] } });
    await Promise.all([c0.nextMessage(), c1.nextMessage()]);

    c1.send({ type: 'ACTION', action: { type: 'MULLIGAN', playerId: 1, returnInstanceIds: [] } });
    const [u0, u1] = await Promise.all([c0.nextMessage(), c1.nextMessage()]);
    expect(u0.type).toBe('STATE_UPDATE');
    expect(u1.type).toBe('STATE_UPDATE');
    if (u0.type !== 'STATE_UPDATE') return;

    expect(u0.state.phase).toBe('main');
    expect(u0.state.turnNumber).toBe(1);
    expect(u0.state.memory).toBe(0);

    // Active player performs Soul Charge & End Turn
    const active = u0.state.activePlayer;
    const activeClient = active === 0 ? c0 : c1;
    const activeHand =
      active === 0
        ? u0.state.players[0].hand
        : u1.type === 'STATE_UPDATE'
        ? u1.state.players[1].hand
        : [];

    activeClient.send({
      type: 'ACTION',
      action: { type: 'SOUL_CHARGE', playerId: active, handInstanceId: activeHand[0].instanceId },
    });
    const [sc0] = await Promise.all([c0.nextMessage(), c1.nextMessage()]);
    expect(sc0.type).toBe('STATE_UPDATE');
    if (sc0.type === 'STATE_UPDATE') {
      expect(sc0.state.players[active].soulZone.length).toBe(1);
    }

    activeClient.send({
      type: 'ACTION',
      action: { type: 'END_TURN', playerId: active },
    });
    const [et0] = await Promise.all([c0.nextMessage(), c1.nextMessage()]);
    expect(et0.type).toBe('STATE_UPDATE');
    if (et0.type === 'STATE_UPDATE') {
      expect(et0.state.turnNumber).toBe(2);
      expect(et0.state.memory).toBe(2);
    }

    c0.send({ type: 'LEAVE_ROOM' });
    c0.close();
    c1.close();
  });

  it('pairs two players automatically via Quick Match', async () => {
    const url = `ws://127.0.0.1:${port}/ws`;
    const q0 = new TestWsClient(url);
    const q1 = new TestWsClient(url);
    await Promise.all([q0.waitOpen(), q1.waitOpen()]);

    q0.send({ type: 'QUICK_MATCH', playerName: 'Q1', deck: PREBUILT_DECKS[0].cards });
    const queued = await q0.nextMessage();
    expect(queued.type).toBe('QUEUE_JOINED');

    q1.send({ type: 'QUICK_MATCH', playerName: 'Q2', deck: PREBUILT_DECKS[2].cards });
    const [start0, start1] = await Promise.all([q0.nextMessage(), q1.nextMessage()]);
    expect(start0.type).toBe('MATCH_STARTED');
    expect(start1.type).toBe('MATCH_STARTED');

    q0.send({ type: 'LEAVE_ROOM' });
    q0.close();
    q1.close();
  });

  it('sends server ping/pong heartbeats and supports seamless in-match reconnect within grace period', async () => {
    const url = `ws://127.0.0.1:${port}/ws`;
    const c0 = new TestWsClient(url);
    const c1 = new TestWsClient(url);
    await Promise.all([c0.waitOpen(), c1.waitOpen()]);

    // Wait briefly for server heartbeat ping frames (interval 80ms)
    await new Promise((r) => setTimeout(r, 200));
    expect(c0.pingCount).toBeGreaterThanOrEqual(1);
    expect(c0.ws.readyState).toBe(WebSocket.OPEN);

    // Start a match
    c0.send({ type: 'CREATE_ROOM', playerName: 'Host', deck: PREBUILT_DECKS[0].cards });
    const created = await c0.nextMessage();
    expect(created.type).toBe('ROOM_CREATED');
    if (created.type !== 'ROOM_CREATED') return;

    c1.send({
      type: 'JOIN_ROOM',
      roomCode: created.roomCode,
      playerName: 'Guest',
      deck: PREBUILT_DECKS[1].cards,
    });
    const [m0, m1] = await Promise.all([c0.nextMessage(), c1.nextMessage()]);
    expect(m0.type).toBe('MATCH_STARTED');
    expect(m1.type).toBe('MATCH_STARTED');
    if (m0.type !== 'MATCH_STARTED') return;

    // Finish Mulligan
    c0.send({ type: 'ACTION', action: { type: 'MULLIGAN', playerId: 0, returnInstanceIds: [] } });
    await Promise.all([c0.nextMessage(), c1.nextMessage()]);
    c1.send({ type: 'ACTION', action: { type: 'MULLIGAN', playerId: 1, returnInstanceIds: [] } });
    await Promise.all([c0.nextMessage(), c1.nextMessage()]);

    // Player 0 unexpectedly drops connection
    c0.close();

    // Player 1 receives OPPONENT_RECONNECTING (grace window active, match NOT destroyed!)
    const reconnectingNotice = await c1.nextMessage();
    expect(reconnectingNotice.type).toBe('OPPONENT_RECONNECTING');

    // Player 0 reconnects with a fresh WebSocket using sessionId & roomCode before grace expires
    const c0Fresh = new TestWsClient(url);
    await c0Fresh.waitOpen();
    c0Fresh.send({
      type: 'RECONNECT',
      sessionId: m0.sessionId,
      roomCode: created.roomCode,
    });

    const [reconnectedMsg, oppBackMsg] = await Promise.all([
      c0Fresh.nextMessage(),
      c1.nextMessage(),
    ]);
    expect(reconnectedMsg.type).toBe('RECONNECTED');
    expect(oppBackMsg.type).toBe('OPPONENT_RECONNECTED');
    if (reconnectedMsg.type !== 'RECONNECTED') return;

    expect(reconnectedMsg.playerId).toBe(0);
    expect(reconnectedMsg.state.phase).toBe('main');
    expect(reconnectedMsg.state.turnNumber).toBe(1);
    expect(reconnectedMsg.state.players[0].hand.length).toBe(5);
    expect(reconnectedMsg.state.players[1].hand.length).toBe(0);

    // Verify match continues normally after reconnect
    const active = reconnectedMsg.state.activePlayer;
    const activeClient = active === 0 ? c0Fresh : c1;
    activeClient.send({ type: 'ACTION', action: { type: 'END_TURN', playerId: active } });
    const [after0, after1] = await Promise.all([c0Fresh.nextMessage(), c1.nextMessage()]);
    expect(after0.type).toBe('STATE_UPDATE');
    expect(after1.type).toBe('STATE_UPDATE');

    // Now disconnect without reconnecting and verify grace period expires cleanly -> OPPONENT_DISCONNECTED
    c0Fresh.close();
    const reconnectingAgain = await c1.nextMessage();
    expect(reconnectingAgain.type).toBe('OPPONENT_RECONNECTING');
    const expired = await c1.nextMessage(2000);
    expect(expired.type).toBe('OPPONENT_DISCONNECTED');

    c1.close();
  });

  it('rejects decks referencing unknown/removed card IDs (including legacy rainbow_s01) and accepts valid 120-card decks on room creation', async () => {
    const url = `ws://127.0.0.1:${port}/ws`;
    const c = new TestWsClient(url);
    await c.waitOpen();

    const invalidDeck = ['nonexistent_removed_card', ...PREBUILT_DECKS[0].cards.slice(1)];
    c.send({ type: 'CREATE_ROOM', playerName: 'Tester', deck: invalidDeck });
    const msg = await c.nextMessage();
    expect(msg.type).toBe('ERROR');
    if (msg.type === 'ERROR') {
      expect(msg.message).toContain('デッキエラー');
    }

    const removedRainbowDeck = ['rainbow_s01', ...PREBUILT_DECKS[0].cards.slice(1)];
    c.send({ type: 'CREATE_ROOM', playerName: 'Tester', deck: removedRainbowDeck });
    const msg2 = await c.nextMessage();
    expect(msg2.type).toBe('ERROR');
    if (msg2.type === 'ERROR') {
      expect(msg2.message).toContain('デッキエラー');
    }

    c.send({ type: 'CREATE_ROOM', playerName: 'Tester', deck: PREBUILT_DECKS[0].cards });
    const okMsg = await c.nextMessage();
    expect(okMsg.type).toBe('ROOM_CREATED');

    c.close();
  });

  it('keeps ranked and casual queues strictly isolated and exposes waiting counts on /api/leaderboard', async () => {
    const url = `ws://127.0.0.1:${port}/ws`;
    const rankedPlayer = new TestWsClient(url);
    const casualPlayer = new TestWsClient(url);
    await Promise.all([rankedPlayer.waitOpen(), casualPlayer.waitOpen()]);

    rankedPlayer.send({
      type: 'QUICK_MATCH',
      mode: 'ranked',
      playerId: 'iso_ranked_1',
      playerName: 'RankedOnly',
      rating: 1500,
      deck: PREBUILT_DECKS[0].cards,
    });
    const rQueued = await rankedPlayer.nextMessage();
    expect(rQueued.type).toBe('QUEUE_JOINED');
    if (rQueued.type === 'QUEUE_JOINED') {
      expect(rQueued.mode).toBe('ranked');
    }

    casualPlayer.send({
      type: 'QUICK_MATCH',
      mode: 'casual',
      playerId: 'iso_casual_1',
      playerName: 'CasualOnly',
      rating: 1500,
      deck: PREBUILT_DECKS[1].cards,
    });
    const cQueued = await casualPlayer.nextMessage();
    expect(cQueued.type).toBe('QUEUE_JOINED');
    if (cQueued.type === 'QUEUE_JOINED') {
      expect(cQueued.mode).toBe('casual');
      expect(cQueued.queueCounts).toEqual({ rankedWaiting: 1, casualWaiting: 1 });
    }

    // Verify they did NOT match each other via REST /api/leaderboard queueCounts
    const lbRes = await fetch(`http://127.0.0.1:${port}/api/leaderboard`);
    expect(lbRes.status).toBe(200);
    const lbData = (await lbRes.json()) as {
      entries: unknown[];
      queueCounts: { rankedWaiting: number; casualWaiting: number };
    };
    expect(lbData.queueCounts).toEqual({ rankedWaiting: 1, casualWaiting: 1 });

    // Clean up both queues
    rankedPlayer.send({ type: 'CANCEL_QUEUE' });
    casualPlayer.send({ type: 'CANCEL_QUEUE' });
    expect((await rankedPlayer.nextMessage()).type).toBe('QUEUE_LEFT');
    expect((await casualPlayer.nextMessage()).type).toBe('QUEUE_LEFT');

    rankedPlayer.close();
    casualPlayer.close();
  });

  it('settles Elo ratings, promotion, coins, and /api/leaderboard for Ranked matches', async () => {
    const url = `ws://127.0.0.1:${port}/ws`;
    const r0 = new TestWsClient(url);
    const r1 = new TestWsClient(url);
    await Promise.all([r0.waitOpen(), r1.waitOpen()]);

    r0.send({
      type: 'QUICK_MATCH',
      mode: 'ranked',
      playerId: 'ranked_alpha',
      playerName: 'Alpha',
      rating: 1540,
      deck: PREBUILT_DECKS[0].cards,
    });
    expect((await r0.nextMessage()).type).toBe('QUEUE_JOINED');

    r1.send({
      type: 'QUICK_MATCH',
      mode: 'ranked',
      playerId: 'ranked_beta',
      playerName: 'Beta',
      rating: 1540,
      deck: PREBUILT_DECKS[1].cards,
    });

    const [s0, s1] = await Promise.all([r0.nextMessage(), r1.nextMessage()]);
    expect(s0.type).toBe('MATCH_STARTED');
    expect(s1.type).toBe('MATCH_STARTED');
    if (s0.type !== 'MATCH_STARTED' || s1.type !== 'MATCH_STARTED') return;

    expect(s0.matchMode).toBe('ranked');
    expect(s0.playersInfo[0].rating).toBe(1540);
    expect(s0.playersInfo[1].rating).toBe(1540);

    // Player 1 surrenders -> Player 0 (Alpha) wins and promotes Silver -> Gold!
    r1.send({ type: 'ACTION', action: { type: 'SURRENDER', playerId: 1 } });
    const [end0, end1] = await Promise.all([r0.nextMessage(), r1.nextMessage()]);
    expect(end0.type).toBe('STATE_UPDATE');
    expect(end1.type).toBe('STATE_UPDATE');
    if (end0.type !== 'STATE_UPDATE' || end1.type !== 'STATE_UPDATE') return;

    expect(end0.state.phase).toBe('gameover');
    expect(end0.state.winner).toBe(0);
    expect(end0.ratingResult).toBeDefined();
    expect(end0.ratingResult?.matchMode).toBe('ranked');
    expect(end0.ratingResult?.won).toBe(true);
    expect(end0.ratingResult?.ratingBefore).toBe(1540);
    expect(end0.ratingResult?.ratingAfter).toBe(1556);
    expect(end0.ratingResult?.ratingDelta).toBe(16);
    expect(end0.ratingResult?.tierBefore).toBe('silver');
    expect(end0.ratingResult?.tierAfter).toBe('gold');
    expect(end0.ratingResult?.promoted).toBe(true);
    expect(end0.ratingResult?.coinReward).toBe(225);

    expect(end1.ratingResult?.won).toBe(false);
    expect(end1.ratingResult?.ratingBefore).toBe(1540);
    expect(end1.ratingResult?.ratingAfter).toBe(1524);
    expect(end1.ratingResult?.ratingDelta).toBe(-16);
    expect(end1.ratingResult?.promoted).toBe(false);
    expect(end1.ratingResult?.coinReward).toBe(60);

    // Verify /api/leaderboard returns Alpha above Beta
    const lbRes = await fetch(`http://127.0.0.1:${port}/api/leaderboard`);
    const lbJson = (await lbRes.json()) as {
      entries: Array<{ playerId: string; name: string; rating: number; tier: string; wins: number; losses: number }>;
    };
    const alpha = lbJson.entries.find((e) => e.playerId === 'ranked_alpha');
    const beta = lbJson.entries.find((e) => e.playerId === 'ranked_beta');
    expect(alpha).toBeDefined();
    expect(beta).toBeDefined();
    expect(alpha?.rating).toBe(1556);
    expect(alpha?.tier).toBe('gold');
    expect(alpha?.wins).toBe(1);
    expect(beta?.rating).toBe(1524);
    expect(beta?.losses).toBe(1);
    expect(lbJson.entries.indexOf(alpha!)).toBeLessThan(lbJson.entries.indexOf(beta!));

    // Also verify WS GET_LEADERBOARD returns entries
    r0.send({ type: 'GET_LEADERBOARD' });
    const wsLb = await r0.nextMessage();
    expect(wsLb.type).toBe('LEADERBOARD');
    if (wsLb.type === 'LEADERBOARD') {
      expect(wsLb.entries.some((e) => e.playerId === 'ranked_alpha')).toBe(true);
    }

    r0.send({ type: 'LEAVE_ROOM' });
    r0.close();
    r1.close();
  });

  it('settles Casual and Room matches with ratingDelta 0 and never pollutes Ranked leaderboard', async () => {
    const url = `ws://127.0.0.1:${port}/ws`;
    const c0 = new TestWsClient(url);
    const c1 = new TestWsClient(url);
    await Promise.all([c0.waitOpen(), c1.waitOpen()]);

    c0.send({
      type: 'QUICK_MATCH',
      mode: 'casual',
      playerId: 'casual_only_p0',
      playerName: 'CasualP0',
      rating: 1500,
      deck: PREBUILT_DECKS[0].cards,
    });
    expect((await c0.nextMessage()).type).toBe('QUEUE_JOINED');

    c1.send({
      type: 'QUICK_MATCH',
      mode: 'casual',
      playerId: 'casual_only_p1',
      playerName: 'CasualP1',
      rating: 1500,
      deck: PREBUILT_DECKS[2].cards,
    });
    const [m0, m1] = await Promise.all([c0.nextMessage(), c1.nextMessage()]);
    expect(m0.type).toBe('MATCH_STARTED');
    expect(m1.type).toBe('MATCH_STARTED');
    if (m0.type !== 'MATCH_STARTED') return;
    expect(m0.matchMode).toBe('casual');

    c1.send({ type: 'ACTION', action: { type: 'SURRENDER', playerId: 1 } });
    const [end0, end1] = await Promise.all([c0.nextMessage(), c1.nextMessage()]);
    if (end0.type !== 'STATE_UPDATE' || end1.type !== 'STATE_UPDATE') return;
    expect(end0.ratingResult?.matchMode).toBe('casual');
    expect(end0.ratingResult?.ratingDelta).toBe(0);
    expect(end0.ratingResult?.coinReward).toBe(120);
    expect(end1.ratingResult?.ratingDelta).toBe(0);
    expect(end1.ratingResult?.coinReward).toBe(40);

    c0.send({ type: 'LEAVE_ROOM' });
    c0.close();
    c1.close();

    // Room match also produces ratingDelta 0 and does not appear on leaderboard
    const rm0 = new TestWsClient(url);
    const rm1 = new TestWsClient(url);
    await Promise.all([rm0.waitOpen(), rm1.waitOpen()]);

    rm0.send({
      type: 'CREATE_ROOM',
      playerId: 'room_only_p0',
      playerName: 'RoomHost',
      deck: PREBUILT_DECKS[0].cards,
    });
    const created = await rm0.nextMessage();
    if (created.type !== 'ROOM_CREATED') return;

    rm1.send({
      type: 'JOIN_ROOM',
      roomCode: created.roomCode,
      playerId: 'room_only_p1',
      playerName: 'RoomGuest',
      deck: PREBUILT_DECKS[1].cards,
    });
    const [rmStart0] = await Promise.all([rm0.nextMessage(), rm1.nextMessage()]);
    expect(rmStart0.type).toBe('MATCH_STARTED');
    if (rmStart0.type === 'MATCH_STARTED') {
      expect(rmStart0.matchMode).toBe('room');
    }

    rm1.send({ type: 'ACTION', action: { type: 'SURRENDER', playerId: 1 } });
    const [rmEnd0] = await Promise.all([rm0.nextMessage(), rm1.nextMessage()]);
    if (rmEnd0.type === 'STATE_UPDATE') {
      expect(rmEnd0.ratingResult?.matchMode).toBe('room');
      expect(rmEnd0.ratingResult?.ratingDelta).toBe(0);
      expect(rmEnd0.ratingResult?.coinReward).toBe(45);
    }

    rm0.send({ type: 'LEAVE_ROOM' });
    rm0.close();
    rm1.close();

    const lbRes = await fetch(`http://127.0.0.1:${port}/api/leaderboard`);
    const lbJson = (await lbRes.json()) as {
      entries: Array<{ playerId: string }>;
    };
    const ids = lbJson.entries.map((e) => e.playerId);
    expect(ids).not.toContain('casual_only_p0');
    expect(ids).not.toContain('casual_only_p1');
    expect(ids).not.toContain('room_only_p0');
    expect(ids).not.toContain('room_only_p1');
  });

  it('awards Ranked Elo victory when opponent disconnects past grace period mid-match', async () => {
    const url = `ws://127.0.0.1:${port}/ws`;
    const d0 = new TestWsClient(url);
    const d1 = new TestWsClient(url);
    await Promise.all([d0.waitOpen(), d1.waitOpen()]);

    d0.send({
      type: 'QUICK_MATCH',
      mode: 'ranked',
      playerId: 'dc_ranked_winner',
      playerName: 'Stayer',
      rating: 1500,
      deck: PREBUILT_DECKS[0].cards,
    });
    expect((await d0.nextMessage()).type).toBe('QUEUE_JOINED');

    d1.send({
      type: 'QUICK_MATCH',
      mode: 'ranked',
      playerId: 'dc_ranked_loser',
      playerName: 'Quitter',
      rating: 1500,
      deck: PREBUILT_DECKS[1].cards,
    });
    await Promise.all([d0.nextMessage(), d1.nextMessage()]);

    // Quitter closes socket without reconnecting -> grace period expires
    d1.close();
    const notice = await d0.nextMessage();
    expect(notice.type).toBe('OPPONENT_RECONNECTING');

    const forfeit = await d0.nextMessage(2000);
    expect(forfeit.type).toBe('OPPONENT_DISCONNECTED');
    if (forfeit.type === 'OPPONENT_DISCONNECTED') {
      expect(forfeit.matchMode).toBe('ranked');
      expect(forfeit.state?.phase).toBe('gameover');
      expect(forfeit.state?.winner).toBe(0);
      expect(forfeit.ratingResult?.won).toBe(true);
      expect(forfeit.ratingResult?.ratingDelta).toBe(16);
      expect(forfeit.ratingResult?.ratingAfter).toBe(1516);
    }

    d0.close();
  });
});
