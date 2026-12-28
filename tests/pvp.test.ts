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

  it('rejects decks referencing unknown card IDs and accepts valid decks with rainbow_s01 on room creation', async () => {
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

    const validRainbowDeck = ['rainbow_s01', ...PREBUILT_DECKS[0].cards.slice(1)];
    c.send({ type: 'CREATE_ROOM', playerName: 'Tester', deck: validRainbowDeck });
    const okMsg = await c.nextMessage();
    expect(okMsg.type).toBe('ROOM_CREATED');

    c.close();
  });
});
