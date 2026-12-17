import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  applyAction,
  createInitialGameState,
  sanitizeStateForPlayer,
  validateDeck,
} from '../shared/engine';
import {
  ClientToServerMessage,
  GameState,
  PlayerId,
  ServerToClientMessage,
} from '../shared/types';

interface ClientSlot {
  ws: WebSocket | null;
  sessionId: string;
  playerId: PlayerId;
  name: string;
  deck: string[];
  rematchReady: boolean;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

interface Room {
  code: string;
  players: [ClientSlot | null, ClientSlot | null];
  state: GameState | null;
}

interface QueueEntry {
  ws: WebSocket;
  name: string;
  deck: string[];
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!existing.has(code)) return code;
  }
  return `R${Date.now().toString(36).slice(-5).toUpperCase()}`;
}

function generateSessionId(): string {
  return crypto.randomUUID();
}

function sendMsg(ws: WebSocket | null, msg: ServerToClientMessage): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

export interface PvpServerOptions {
  port?: number;
  serveStatic?: boolean;
  heartbeatIntervalMs?: number;
  reconnectGraceMs?: number;
}

export function createPvpServer(options?: PvpServerOptions) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const distDir = path.resolve(__dirname, '..', 'dist');
  const serveStatic = options?.serveStatic ?? true;
  const heartbeatIntervalMs = options?.heartbeatIntervalMs ?? 20_000;
  const reconnectGraceMs = options?.reconnectGraceMs ?? 60_000;

  const rooms = new Map<string, Room>();
  const socketToRoom = new Map<WebSocket, { roomCode: string; playerId: PlayerId }>();
  const sessionToRoom = new Map<string, { roomCode: string; playerId: PlayerId }>();
  const isAliveMap = new WeakMap<WebSocket, boolean>();
  const quickQueue: QueueEntry[] = [];

  const httpServer = http.createServer((req, res) => {
    const reqUrl = (req.url ?? '/').split('?')[0];

    if (reqUrl === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          rooms: rooms.size,
          queue: quickQueue.length,
        })
      );
      return;
    }

    if (serveStatic && fs.existsSync(distDir)) {
      let filePath = path.join(distDir, reqUrl === '/' ? 'index.html' : reqUrl);
      if (
        !filePath.startsWith(distDir) ||
        !fs.existsSync(filePath) ||
        fs.statSync(filePath).isDirectory()
      ) {
        filePath = path.join(distDir, 'index.html');
      }
      if (fs.existsSync(filePath)) {
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
        fs.createReadStream(filePath).pipe(res);
        return;
      }
    }

    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('SOUL MEMORY PvP WebSocket Server Running. Connect via /ws or run Vite dev server.');
  });

  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  // Server-side WebSocket heartbeat (ping/pong keepalive for reverse proxies)
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  if (heartbeatIntervalMs > 0) {
    heartbeatTimer = setInterval(() => {
      for (const client of wss.clients) {
        if (isAliveMap.get(client) === false) {
          client.terminate();
          continue;
        }
        isAliveMap.set(client, false);
        try {
          client.ping();
        } catch {
          client.terminate();
        }
      }
    }, heartbeatIntervalMs);
    heartbeatTimer.unref?.();
  }

  function clearSlotTimer(slot: ClientSlot | null): void {
    if (slot && slot.disconnectTimer !== null) {
      clearTimeout(slot.disconnectTimer);
      slot.disconnectTimer = null;
    }
  }

  function removeFromQueue(ws: WebSocket): void {
    const idx = quickQueue.findIndex((q) => q.ws === ws);
    if (idx !== -1) quickQueue.splice(idx, 1);
  }

  function destroyRoom(roomCode: string, notifyOtherOf?: PlayerId): void {
    const room = rooms.get(roomCode);
    if (!room) return;
    rooms.delete(roomCode);

    for (const pid of [0, 1] as PlayerId[]) {
      const slot = room.players[pid];
      if (!slot) continue;
      clearSlotTimer(slot);
      sessionToRoom.delete(slot.sessionId);
      if (slot.ws) {
        socketToRoom.delete(slot.ws);
        if (notifyOtherOf !== undefined && pid !== notifyOtherOf) {
          sendMsg(slot.ws, { type: 'OPPONENT_DISCONNECTED' });
        }
      }
    }
  }

  function leaveCurrentRoomImmediate(ws: WebSocket): void {
    const mapping = socketToRoom.get(ws);
    if (!mapping) return;
    socketToRoom.delete(ws);
    destroyRoom(mapping.roomCode, mapping.playerId);
  }

  function handleSocketDisconnect(ws: WebSocket): void {
    removeFromQueue(ws);
    const mapping = socketToRoom.get(ws);
    if (!mapping) return;
    socketToRoom.delete(ws);

    const room = rooms.get(mapping.roomCode);
    if (!room) return;

    const slot = room.players[mapping.playerId];
    // If another socket already reattached to this slot, ignore stale close
    if (!slot || slot.ws !== ws) return;

    slot.ws = null;

    if (reconnectGraceMs <= 0) {
      destroyRoom(room.code, mapping.playerId);
      return;
    }

    const otherId: PlayerId = mapping.playerId === 0 ? 1 : 0;
    const other = room.players[otherId];
    if (other?.ws) {
      sendMsg(other.ws, {
        type: 'OPPONENT_RECONNECTING',
        graceSeconds: Math.max(1, Math.ceil(reconnectGraceMs / 1000)),
      });
    }

    clearSlotTimer(slot);
    slot.disconnectTimer = setTimeout(() => {
      slot.disconnectTimer = null;
      if (slot.ws === null) {
        destroyRoom(room.code, mapping.playerId);
      }
    }, reconnectGraceMs);
    slot.disconnectTimer.unref?.();
  }

  function startMatch(room: Room): void {
    const p0 = room.players[0];
    const p1 = room.players[1];
    if (!p0 || !p1) return;

    p0.rematchReady = false;
    p1.rematchReady = false;

    const state = createInitialGameState({
      player0Name: p0.name,
      player1Name: p1.name,
      player0Deck: p0.deck,
      player1Deck: p1.deck,
    });
    room.state = state;

    sendMsg(p0.ws, {
      type: 'MATCH_STARTED',
      roomCode: room.code,
      playerId: 0,
      opponentName: p1.name,
      state: sanitizeStateForPlayer(state, 0),
      sessionId: p0.sessionId,
    });
    sendMsg(p1.ws, {
      type: 'MATCH_STARTED',
      roomCode: room.code,
      playerId: 1,
      opponentName: p0.name,
      state: sanitizeStateForPlayer(state, 1),
      sessionId: p1.sessionId,
    });
  }

  function broadcastState(room: Room): void {
    if (!room.state) return;
    for (const pid of [0, 1] as PlayerId[]) {
      const slot = room.players[pid];
      if (slot?.ws) {
        sendMsg(slot.ws, {
          type: 'STATE_UPDATE',
          state: sanitizeStateForPlayer(room.state, pid),
        });
      }
    }
  }

  wss.on('connection', (ws) => {
    isAliveMap.set(ws, true);

    ws.on('pong', () => {
      isAliveMap.set(ws, true);
    });

    ws.on('message', (raw) => {
      isAliveMap.set(ws, true);

      let msg: ClientToServerMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientToServerMessage;
      } catch {
        sendMsg(ws, { type: 'ERROR', message: '不正なメッセージ形式です' });
        return;
      }

      if (msg.type === 'RECONNECT') {
        const sess = sessionToRoom.get(msg.sessionId);
        const requestedCode = msg.roomCode?.trim().toUpperCase();
        if (!sess || (requestedCode && sess.roomCode !== requestedCode)) {
          sendMsg(ws, {
            type: 'ERROR',
            message: '再接続先のセッションが見つかりません（期限切れまたは終了済み）',
          });
          return;
        }
        const room = rooms.get(sess.roomCode);
        const slot = room?.players[sess.playerId];
        if (!room || !slot || slot.sessionId !== msg.sessionId) {
          sessionToRoom.delete(msg.sessionId);
          sendMsg(ws, { type: 'ERROR', message: '再接続先のルームは既に終了しています' });
          return;
        }

        clearSlotTimer(slot);
        if (slot.ws && slot.ws !== ws) {
          socketToRoom.delete(slot.ws);
          try {
            slot.ws.close();
          } catch {
            // ignore
          }
        }

        slot.ws = ws;
        socketToRoom.set(ws, { roomCode: room.code, playerId: slot.playerId });

        if (room.state) {
          const otherId: PlayerId = slot.playerId === 0 ? 1 : 0;
          const other = room.players[otherId];
          sendMsg(ws, {
            type: 'RECONNECTED',
            roomCode: room.code,
            playerId: slot.playerId,
            opponentName: other?.name ?? '相手',
            state: sanitizeStateForPlayer(room.state, slot.playerId),
            sessionId: slot.sessionId,
          });
          if (other?.ws) {
            sendMsg(other.ws, { type: 'OPPONENT_RECONNECTED' });
          }
        } else {
          sendMsg(ws, {
            type: 'ROOM_CREATED',
            roomCode: room.code,
            playerId: slot.playerId,
            sessionId: slot.sessionId,
          });
        }
        return;
      }

      if (msg.type === 'CREATE_ROOM') {
        const check = validateDeck(msg.deck);
        if (!check.valid) {
          sendMsg(ws, { type: 'ERROR', message: `デッキエラー: ${check.errors[0]}` });
          return;
        }
        removeFromQueue(ws);
        leaveCurrentRoomImmediate(ws);

        const code = generateRoomCode(new Set(rooms.keys()));
        const sessionId = generateSessionId();
        const room: Room = {
          code,
          players: [
            {
              ws,
              sessionId,
              playerId: 0,
              name: (msg.playerName || 'プレイヤー1').slice(0, 20),
              deck: msg.deck,
              rematchReady: false,
              disconnectTimer: null,
            },
            null,
          ],
          state: null,
        };
        rooms.set(code, room);
        socketToRoom.set(ws, { roomCode: code, playerId: 0 });
        sessionToRoom.set(sessionId, { roomCode: code, playerId: 0 });
        sendMsg(ws, { type: 'ROOM_CREATED', roomCode: code, playerId: 0, sessionId });
        return;
      }

      if (msg.type === 'JOIN_ROOM') {
        const check = validateDeck(msg.deck);
        if (!check.valid) {
          sendMsg(ws, { type: 'ERROR', message: `デッキエラー: ${check.errors[0]}` });
          return;
        }
        const code = (msg.roomCode || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          sendMsg(ws, { type: 'ERROR', message: `ルーム「${code}」が見つかりません` });
          return;
        }
        if (room.players[1] !== null || room.state !== null) {
          sendMsg(ws, { type: 'ERROR', message: 'このルームは満員または対戦中です' });
          return;
        }
        if (room.players[0]?.ws === ws) {
          sendMsg(ws, { type: 'ERROR', message: '自分のルームには参加できません' });
          return;
        }

        removeFromQueue(ws);
        leaveCurrentRoomImmediate(ws);

        const sessionId = generateSessionId();
        room.players[1] = {
          ws,
          sessionId,
          playerId: 1,
          name: (msg.playerName || 'プレイヤー2').slice(0, 20),
          deck: msg.deck,
          rematchReady: false,
          disconnectTimer: null,
        };
        socketToRoom.set(ws, { roomCode: code, playerId: 1 });
        sessionToRoom.set(sessionId, { roomCode: code, playerId: 1 });
        startMatch(room);
        return;
      }

      if (msg.type === 'QUICK_MATCH') {
        const check = validateDeck(msg.deck);
        if (!check.valid) {
          sendMsg(ws, { type: 'ERROR', message: `デッキエラー: ${check.errors[0]}` });
          return;
        }
        removeFromQueue(ws);
        leaveCurrentRoomImmediate(ws);

        while (quickQueue.length > 0) {
          const opponent = quickQueue.shift()!;
          if (opponent.ws.readyState !== WebSocket.OPEN || opponent.ws === ws) continue;

          const code = generateRoomCode(new Set(rooms.keys()));
          const s0 = generateSessionId();
          const s1 = generateSessionId();
          const room: Room = {
            code,
            players: [
              {
                ws: opponent.ws,
                sessionId: s0,
                playerId: 0,
                name: opponent.name,
                deck: opponent.deck,
                rematchReady: false,
                disconnectTimer: null,
              },
              {
                ws,
                sessionId: s1,
                playerId: 1,
                name: (msg.playerName || 'プレイヤー2').slice(0, 20),
                deck: msg.deck,
                rematchReady: false,
                disconnectTimer: null,
              },
            ],
            state: null,
          };
          rooms.set(code, room);
          socketToRoom.set(opponent.ws, { roomCode: code, playerId: 0 });
          socketToRoom.set(ws, { roomCode: code, playerId: 1 });
          sessionToRoom.set(s0, { roomCode: code, playerId: 0 });
          sessionToRoom.set(s1, { roomCode: code, playerId: 1 });
          startMatch(room);
          return;
        }

        quickQueue.push({
          ws,
          name: (msg.playerName || 'プレイヤー1').slice(0, 20),
          deck: msg.deck,
        });
        sendMsg(ws, { type: 'QUEUE_JOINED' });
        return;
      }

      if (msg.type === 'CANCEL_QUEUE') {
        removeFromQueue(ws);
        sendMsg(ws, { type: 'QUEUE_LEFT' });
        return;
      }

      if (msg.type === 'LEAVE_ROOM') {
        removeFromQueue(ws);
        leaveCurrentRoomImmediate(ws);
        return;
      }

      if (msg.type === 'ACTION') {
        const mapping = socketToRoom.get(ws);
        if (!mapping) {
          sendMsg(ws, { type: 'ERROR', message: '対戦ルームに参加していません' });
          return;
        }
        const room = rooms.get(mapping.roomCode);
        if (!room || !room.state) {
          sendMsg(ws, { type: 'ERROR', message: '対戦が開始されていません' });
          return;
        }

        const sanitizedAction = { ...msg.action, playerId: mapping.playerId };
        const result = applyAction(room.state, sanitizedAction);
        if (result.error) {
          sendMsg(ws, { type: 'ERROR', message: result.error });
          return;
        }
        room.state = result.state;
        broadcastState(room);
        return;
      }

      if (msg.type === 'REMATCH') {
        const mapping = socketToRoom.get(ws);
        if (!mapping) return;
        const room = rooms.get(mapping.roomCode);
        if (!room || !room.players[0] || !room.players[1]) return;

        const check = validateDeck(msg.deck);
        if (!check.valid) {
          sendMsg(ws, { type: 'ERROR', message: `デッキエラー: ${check.errors[0]}` });
          return;
        }

        const slot = room.players[mapping.playerId];
        if (!slot) return;
        slot.deck = msg.deck;
        slot.rematchReady = true;

        const otherId: PlayerId = mapping.playerId === 0 ? 1 : 0;
        const other = room.players[otherId];
        if (other && !other.rematchReady) {
          sendMsg(other.ws, { type: 'REMATCH_REQUESTED', byPlayerId: mapping.playerId });
        }

        if (room.players[0].rematchReady && room.players[1].rematchReady) {
          startMatch(room);
        }
        return;
      }
    });

    ws.on('close', () => {
      handleSocketDisconnect(ws);
    });
  });

  const port = options?.port ?? Number(process.env.PORT ?? 3001);

  return {
    httpServer,
    wss,
    start(): Promise<number> {
      return new Promise((resolve) => {
        httpServer.listen(port, '0.0.0.0', () => {
          const addr = httpServer.address();
          const actualPort = typeof addr === 'object' && addr ? addr.port : port;
          resolve(actualPort);
        });
      });
    },
    stop(): Promise<void> {
      return new Promise((resolve) => {
        if (heartbeatTimer !== null) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        for (const room of rooms.values()) {
          clearSlotTimer(room.players[0]);
          clearSlotTimer(room.players[1]);
        }
        rooms.clear();
        sessionToRoom.clear();
        socketToRoom.clear();

        for (const client of wss.clients) {
          client.terminate();
        }
        wss.close(() => {
          httpServer.close(() => resolve());
        });
      });
    },
  };
}

// Start directly when executed as main entry point
const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const srv = createPvpServer();
  srv.start().then((port) => {
    console.log(`[SOUL MEMORY] Server listening on http://0.0.0.0:${port} (WS: /ws)`);
  });
}
