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
  calculateEloChange,
  clampInitialSyncRating,
  getPvpCoinReward,
  getRankTier,
} from '../shared/rating';
import {
  ClientToServerMessage,
  GameState,
  LeaderboardEntry,
  PlayerId,
  PvpMatchMode,
  PvpPlayerRatingInfo,
  PvpQueueMode,
  PvpRatingResult,
  QueueCounts,
  ServerToClientMessage,
} from '../shared/types';

interface ClientSlot {
  ws: WebSocket | null;
  sessionId: string;
  profileId: string;
  playerId: PlayerId;
  name: string;
  deck: string[];
  ratingAtStart: number;
  rematchReady: boolean;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

interface Room {
  code: string;
  matchId: string;
  matchMode: PvpMatchMode;
  players: [ClientSlot | null, ClientSlot | null];
  state: GameState | null;
  settled: boolean;
  results: [PvpRatingResult | null, PvpRatingResult | null];
}

interface QueueEntry {
  ws: WebSocket;
  mode: PvpQueueMode;
  profileId: string;
  name: string;
  deck: string[];
  rating: number;
  enqueuedAt: number;
}

interface ServerPlayerRecord {
  playerId: string;
  name: string;
  rating: number;
  wins: number;
  losses: number;
  winStreak: number;
  hasRankedMatch: boolean;
  updatedAt: number;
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

function sanitizeProfileId(raw: unknown): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim().slice(0, 64);
    if (trimmed.length >= 3) return trimmed;
  }
  return `anon_${crypto.randomUUID()}`;
}

function sendMsg(ws: WebSocket | null, msg: ServerToClientMessage): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

export function selectClosestRatingPair<T extends { rating: number; enqueuedAt: number }>(
  queue: T[]
): [number, number] | null {
  if (queue.length < 2) return null;
  let bestPair: [number, number] = [0, 1];
  let bestDiff = Math.abs(queue[0].rating - queue[1].rating);
  let bestEnqueuedSum = queue[0].enqueuedAt + queue[1].enqueuedAt;

  for (let i = 0; i < queue.length; i++) {
    for (let j = i + 1; j < queue.length; j++) {
      const diff = Math.abs(queue[i].rating - queue[j].rating);
      const enqueuedSum = queue[i].enqueuedAt + queue[j].enqueuedAt;
      if (diff < bestDiff || (diff === bestDiff && enqueuedSum < bestEnqueuedSum)) {
        bestDiff = diff;
        bestEnqueuedSum = enqueuedSum;
        bestPair = [i, j];
      }
    }
  }
  return bestPair;
}

export const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
};

export function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? 'application/octet-stream';
}

export interface PvpServerOptions {
  port?: number;
  serveStatic?: boolean;
  staticDir?: string;
  heartbeatIntervalMs?: number;
  reconnectGraceMs?: number;
}

export function createPvpServer(options?: PvpServerOptions) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const distDir = path.resolve(options?.staticDir ?? path.resolve(__dirname, '..', 'dist'));
  const serveStatic = options?.serveStatic ?? true;
  const heartbeatIntervalMs = options?.heartbeatIntervalMs ?? 20_000;
  const reconnectGraceMs = options?.reconnectGraceMs ?? 60_000;

  const rooms = new Map<string, Room>();
  const socketToRoom = new Map<WebSocket, { roomCode: string; playerId: PlayerId }>();
  const sessionToRoom = new Map<string, { roomCode: string; playerId: PlayerId }>();
  const isAliveMap = new WeakMap<WebSocket, boolean>();
  const rankedQueue: QueueEntry[] = [];
  const casualQueue: QueueEntry[] = [];
  const playerRatings = new Map<string, ServerPlayerRecord>();

  function pruneClosedEntries(queue: QueueEntry[]): void {
    for (let i = queue.length - 1; i >= 0; i--) {
      if (queue[i].ws.readyState !== WebSocket.OPEN) {
        queue.splice(i, 1);
      }
    }
  }

  function getQueueCounts(): QueueCounts {
    pruneClosedEntries(rankedQueue);
    pruneClosedEntries(casualQueue);
    return {
      rankedWaiting: rankedQueue.length,
      casualWaiting: casualQueue.length,
    };
  }

  function getOrInitPlayerRecord(
    profileId: string,
    name: string,
    clientRating?: number
  ): ServerPlayerRecord {
    const existing = playerRatings.get(profileId);
    if (existing) {
      existing.name = name;
      return existing;
    }
    const created: ServerPlayerRecord = {
      playerId: profileId,
      name,
      rating: clampInitialSyncRating(clientRating),
      wins: 0,
      losses: 0,
      winStreak: 0,
      hasRankedMatch: false,
      updatedAt: Date.now(),
    };
    playerRatings.set(profileId, created);
    return created;
  }

  function getLeaderboard(limit = 20): LeaderboardEntry[] {
    return Array.from(playerRatings.values())
      .filter((r) => r.hasRankedMatch)
      .sort((a, b) => {
        if (b.rating !== a.rating) return b.rating - a.rating;
        if (b.wins !== a.wins) return b.wins - a.wins;
        if (a.losses !== b.losses) return a.losses - b.losses;
        return b.updatedAt - a.updatedAt;
      })
      .slice(0, limit)
      .map((r) => ({
        playerId: r.playerId,
        name: r.name,
        rating: r.rating,
        tier: getRankTier(r.rating).id,
        wins: r.wins,
        losses: r.losses,
        winStreak: r.winStreak,
      }));
  }

  function buildPlayersInfo(room: Room): [PvpPlayerRatingInfo, PvpPlayerRatingInfo] {
    const fallbackInfo = (pid: PlayerId): PvpPlayerRatingInfo => ({
      playerId: `unknown_${pid}`,
      name: `プレイヤー${pid + 1}`,
      rating: clampInitialSyncRating(undefined),
      tier: getRankTier(clampInitialSyncRating(undefined)).id,
    });
    const makeInfo = (slot: ClientSlot | null, pid: PlayerId): PvpPlayerRatingInfo => {
      if (!slot) return fallbackInfo(pid);
      const rec = playerRatings.get(slot.profileId);
      const rating = rec ? rec.rating : slot.ratingAtStart;
      return {
        playerId: slot.profileId,
        name: slot.name,
        rating,
        tier: getRankTier(rating).id,
      };
    };
    return [makeInfo(room.players[0], 0), makeInfo(room.players[1], 1)];
  }

  function settleMatch(
    room: Room,
    winnerId: PlayerId,
    reason?: string
  ): [PvpRatingResult, PvpRatingResult] | null {
    if (room.settled) return null;
    const p0 = room.players[0];
    const p1 = room.players[1];
    if (!p0 || !p1) return null;

    room.settled = true;
    const loserId: PlayerId = winnerId === 0 ? 1 : 0;
    const winnerSlot = room.players[winnerId]!;
    const loserSlot = room.players[loserId]!;

    const winnerRec = getOrInitPlayerRecord(winnerSlot.profileId, winnerSlot.name, winnerSlot.ratingAtStart);
    const loserRec = getOrInitPlayerRecord(loserSlot.profileId, loserSlot.name, loserSlot.ratingAtStart);

    const winnerBefore = winnerRec.rating;
    const loserBefore = loserRec.rating;
    const winnerTierBefore = getRankTier(winnerBefore);
    const loserTierBefore = getRankTier(loserBefore);

    let winnerResult: PvpRatingResult;
    let loserResult: PvpRatingResult;

    if (room.matchMode === 'ranked') {
      const elo = calculateEloChange(winnerBefore, loserBefore);
      const sameProfile = winnerSlot.profileId === loserSlot.profileId;

      winnerRec.rating = elo.winnerAfter;
      winnerRec.wins += 1;
      winnerRec.winStreak += 1;
      winnerRec.hasRankedMatch = true;
      winnerRec.updatedAt = Date.now();

      if (!sameProfile) {
        loserRec.rating = elo.loserAfter;
        loserRec.losses += 1;
        loserRec.winStreak = 0;
        loserRec.hasRankedMatch = true;
        loserRec.updatedAt = Date.now();
      }

      const winnerTierAfter = getRankTier(elo.winnerAfter);
      const loserTierAfter = getRankTier(elo.loserAfter);

      winnerResult = {
        matchId: room.matchId,
        matchMode: 'ranked',
        won: true,
        opponentName: loserSlot.name,
        ratingBefore: winnerBefore,
        ratingAfter: elo.winnerAfter,
        ratingDelta: elo.winnerDelta,
        tierBefore: winnerTierBefore.id,
        tierAfter: winnerTierAfter.id,
        promoted: winnerTierAfter.order > winnerTierBefore.order,
        coinReward: getPvpCoinReward('ranked', true),
        winStreak: winnerRec.winStreak,
        reason,
      };

      loserResult = {
        matchId: room.matchId,
        matchMode: 'ranked',
        won: false,
        opponentName: winnerSlot.name,
        ratingBefore: loserBefore,
        ratingAfter: elo.loserAfter,
        ratingDelta: elo.loserDelta,
        tierBefore: loserTierBefore.id,
        tierAfter: loserTierAfter.id,
        promoted: false,
        coinReward: getPvpCoinReward('ranked', false),
        winStreak: 0,
        reason,
      };
    } else {
      winnerResult = {
        matchId: room.matchId,
        matchMode: room.matchMode,
        won: true,
        opponentName: loserSlot.name,
        ratingBefore: winnerBefore,
        ratingAfter: winnerBefore,
        ratingDelta: 0,
        tierBefore: winnerTierBefore.id,
        tierAfter: winnerTierBefore.id,
        promoted: false,
        coinReward: getPvpCoinReward(room.matchMode, true),
        winStreak: winnerRec.winStreak,
        reason,
      };

      loserResult = {
        matchId: room.matchId,
        matchMode: room.matchMode,
        won: false,
        opponentName: winnerSlot.name,
        ratingBefore: loserBefore,
        ratingAfter: loserBefore,
        ratingDelta: 0,
        tierBefore: loserTierBefore.id,
        tierAfter: loserTierBefore.id,
        promoted: false,
        coinReward: getPvpCoinReward(room.matchMode, false),
        winStreak: loserRec.winStreak,
        reason,
      };
    }

    const pair: [PvpRatingResult, PvpRatingResult] =
      winnerId === 0 ? [winnerResult, loserResult] : [loserResult, winnerResult];
    room.results = pair;
    return pair;
  }

  const httpServer = http.createServer((req, res) => {
    const reqUrl = (req.url ?? '/').split('?')[0];

    if (reqUrl === '/api/health') {
      const counts = getQueueCounts();
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(
        JSON.stringify({
          ok: true,
          rooms: rooms.size,
          queue: counts.rankedWaiting + counts.casualWaiting,
          rankedWaiting: counts.rankedWaiting,
          casualWaiting: counts.casualWaiting,
        })
      );
      return;
    }

    if (reqUrl === '/api/leaderboard') {
      const counts = getQueueCounts();
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(
        JSON.stringify({
          entries: getLeaderboard(20),
          queueCounts: counts,
          updatedAt: Date.now(),
        })
      );
      return;
    }

    if (serveStatic && fs.existsSync(distDir)) {
      let decodedUrl = reqUrl;
      try {
        decodedUrl = decodeURIComponent(reqUrl);
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }

      const relPath = decodedUrl === '/' ? 'index.html' : decodedUrl.replace(/^\/+/, '');
      let filePath = path.resolve(distDir, relPath);
      const isInsideDist = filePath === distDir || filePath.startsWith(distDir + path.sep);
      const isExistingFile =
        isInsideDist && fs.existsSync(filePath) && !fs.statSync(filePath).isDirectory();

      if (!isExistingFile) {
        if (decodedUrl.startsWith('/audio/')) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
          return;
        }
        filePath = path.join(distDir, 'index.html');
      }

      if (fs.existsSync(filePath) && !fs.statSync(filePath).isDirectory()) {
        const stat = fs.statSync(filePath);
        const totalSize = stat.size;
        const contentType = getMimeType(filePath);
        const rangeHeader = req.headers.range;

        if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
          const [, rawStart, rawEnd] = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i) ?? [];
          let start = rawStart ? Number.parseInt(rawStart, 10) : 0;
          let end = rawEnd ? Number.parseInt(rawEnd, 10) : totalSize - 1;

          if (!rawStart && rawEnd) {
            const suffixLength = Number.parseInt(rawEnd, 10);
            start = Math.max(0, totalSize - suffixLength);
            end = totalSize - 1;
          }

          if (
            !Number.isFinite(start) ||
            !Number.isFinite(end) ||
            start < 0 ||
            end < start ||
            start >= totalSize
          ) {
            res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
            res.end();
            return;
          }

          end = Math.min(end, totalSize - 1);
          const chunkSize = end - start + 1;
          res.writeHead(206, {
            'Content-Type': contentType,
            'Content-Range': `bytes ${start}-${end}/${totalSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunkSize,
          });
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          fs.createReadStream(filePath, { start, end }).pipe(res);
          return;
        }

        res.writeHead(200, {
          'Content-Type': contentType,
          'Accept-Ranges': 'bytes',
          'Content-Length': totalSize,
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        fs.createReadStream(filePath).pipe(res);
        return;
      }
    }

    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('SOUL ENERGY PvP WebSocket Server Running. Connect via /ws or run Vite dev server.');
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
    for (const queue of [rankedQueue, casualQueue]) {
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i].ws === ws) {
          queue.splice(i, 1);
        }
      }
    }
  }

  function destroyRoom(roomCode: string, notifyOtherOf?: PlayerId): void {
    const room = rooms.get(roomCode);
    if (!room) return;
    rooms.delete(roomCode);

    // If an active match ends due to disconnect / forfeit, settle rating before notifying remaining player
    if (
      notifyOtherOf !== undefined &&
      room.state !== null &&
      room.state.phase !== 'gameover' &&
      !room.settled &&
      room.players[0] &&
      room.players[1]
    ) {
      const winnerId: PlayerId = notifyOtherOf === 0 ? 1 : 0;
      const disconnectedName = room.players[notifyOtherOf]?.name ?? '相手';
      const forfeitReason = `${disconnectedName} が切断したため不戦勝！`;
      room.state = {
        ...room.state,
        phase: 'gameover',
        winner: winnerId,
        winReason: forfeitReason,
      };
      settleMatch(room, winnerId, forfeitReason);
    }

    for (const pid of [0, 1] as PlayerId[]) {
      const slot = room.players[pid];
      if (!slot) continue;
      clearSlotTimer(slot);
      sessionToRoom.delete(slot.sessionId);
      if (slot.ws) {
        socketToRoom.delete(slot.ws);
        if (notifyOtherOf !== undefined && pid !== notifyOtherOf) {
          const result = room.results[pid];
          sendMsg(slot.ws, {
            type: 'OPPONENT_DISCONNECTED',
            matchMode: room.matchMode,
            ...(result && room.state
              ? {
                  ratingResult: result,
                  state: sanitizeStateForPlayer(room.state, pid),
                }
              : {}),
          });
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
    p0.ratingAtStart = getOrInitPlayerRecord(p0.profileId, p0.name, p0.ratingAtStart).rating;
    p1.ratingAtStart = getOrInitPlayerRecord(p1.profileId, p1.name, p1.ratingAtStart).rating;

    room.matchId = crypto.randomUUID();
    room.settled = false;
    room.results = [null, null];

    const state = createInitialGameState({
      player0Name: p0.name,
      player1Name: p1.name,
      player0Deck: p0.deck,
      player1Deck: p1.deck,
    });
    room.state = state;
    const playersInfo = buildPlayersInfo(room);

    sendMsg(p0.ws, {
      type: 'MATCH_STARTED',
      roomCode: room.code,
      matchId: room.matchId,
      matchMode: room.matchMode,
      playerId: 0,
      opponentName: p1.name,
      playersInfo,
      state: sanitizeStateForPlayer(state, 0),
      sessionId: p0.sessionId,
    });
    sendMsg(p1.ws, {
      type: 'MATCH_STARTED',
      roomCode: room.code,
      matchId: room.matchId,
      matchMode: room.matchMode,
      playerId: 1,
      opponentName: p0.name,
      playersInfo,
      state: sanitizeStateForPlayer(state, 1),
      sessionId: p1.sessionId,
    });
  }

  function pairQueueEntries(first: QueueEntry, second: QueueEntry, mode: PvpQueueMode): void {
    const code = generateRoomCode(new Set(rooms.keys()));
    const s0 = generateSessionId();
    const s1 = generateSessionId();
    const room: Room = {
      code,
      matchId: '',
      matchMode: mode,
      players: [
        {
          ws: first.ws,
          sessionId: s0,
          profileId: first.profileId,
          playerId: 0,
          name: first.name,
          deck: first.deck,
          ratingAtStart: first.rating,
          rematchReady: false,
          disconnectTimer: null,
        },
        {
          ws: second.ws,
          sessionId: s1,
          profileId: second.profileId,
          playerId: 1,
          name: second.name,
          deck: second.deck,
          ratingAtStart: second.rating,
          rematchReady: false,
          disconnectTimer: null,
        },
      ],
      state: null,
      settled: false,
      results: [null, null],
    };
    rooms.set(code, room);
    socketToRoom.set(first.ws, { roomCode: code, playerId: 0 });
    socketToRoom.set(second.ws, { roomCode: code, playerId: 1 });
    sessionToRoom.set(s0, { roomCode: code, playerId: 0 });
    sessionToRoom.set(s1, { roomCode: code, playerId: 1 });
    startMatch(room);
  }

  function broadcastState(room: Room): void {
    if (!room.state) return;
    if (room.state.phase === 'gameover' && room.state.winner !== null && !room.settled) {
      settleMatch(room, room.state.winner, room.state.winReason ?? undefined);
    }

    for (const pid of [0, 1] as PlayerId[]) {
      const slot = room.players[pid];
      if (slot?.ws) {
        const ratingResult = room.results[pid];
        sendMsg(slot.ws, {
          type: 'STATE_UPDATE',
          state: sanitizeStateForPlayer(room.state, pid),
          matchMode: room.matchMode,
          ...(ratingResult ? { ratingResult } : {}),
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

      if (msg.type === 'GET_LEADERBOARD') {
        sendMsg(ws, {
          type: 'LEADERBOARD',
          entries: getLeaderboard(20),
          queueCounts: getQueueCounts(),
        });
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
          const existingResult = room.results[slot.playerId];
          sendMsg(ws, {
            type: 'RECONNECTED',
            roomCode: room.code,
            matchId: room.matchId,
            matchMode: room.matchMode,
            playerId: slot.playerId,
            opponentName: other?.name ?? '相手',
            playersInfo: buildPlayersInfo(room),
            state: sanitizeStateForPlayer(room.state, slot.playerId),
            sessionId: slot.sessionId,
            ...(existingResult ? { ratingResult: existingResult } : {}),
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
        const name = (msg.playerName || 'プレイヤー1').slice(0, 20);
        const profileId = sanitizeProfileId(msg.playerId);
        const rec = getOrInitPlayerRecord(profileId, name, msg.rating);

        const room: Room = {
          code,
          matchId: '',
          matchMode: 'room',
          players: [
            {
              ws,
              sessionId,
              profileId,
              playerId: 0,
              name,
              deck: msg.deck,
              ratingAtStart: rec.rating,
              rematchReady: false,
              disconnectTimer: null,
            },
            null,
          ],
          state: null,
          settled: false,
          results: [null, null],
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
        const name = (msg.playerName || 'プレイヤー2').slice(0, 20);
        const profileId = sanitizeProfileId(msg.playerId);
        const rec = getOrInitPlayerRecord(profileId, name, msg.rating);

        room.players[1] = {
          ws,
          sessionId,
          profileId,
          playerId: 1,
          name,
          deck: msg.deck,
          ratingAtStart: rec.rating,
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

        const mode: PvpQueueMode = msg.mode === 'ranked' ? 'ranked' : 'casual';
        const name = (msg.playerName || 'プレイヤー').slice(0, 20);
        const profileId = sanitizeProfileId(msg.playerId);
        const rec = getOrInitPlayerRecord(profileId, name, msg.rating);

        const entry: QueueEntry = {
          ws,
          mode,
          profileId,
          name,
          deck: msg.deck,
          rating: rec.rating,
          enqueuedAt: Date.now(),
        };

        const targetQueue = mode === 'ranked' ? rankedQueue : casualQueue;
        pruneClosedEntries(targetQueue);
        targetQueue.push(entry);

        if (targetQueue.length >= 2) {
          if (mode === 'ranked') {
            const best = selectClosestRatingPair(targetQueue);
            if (best) {
              const [i, j] = best;
              const highIdx = Math.max(i, j);
              const lowIdx = Math.min(i, j);
              const second = targetQueue.splice(highIdx, 1)[0];
              const first = targetQueue.splice(lowIdx, 1)[0];
              pairQueueEntries(first, second, 'ranked');
              return;
            }
          } else {
            const first = targetQueue.shift()!;
            const second = targetQueue.shift()!;
            pairQueueEntries(first, second, 'casual');
            return;
          }
        }

        sendMsg(ws, {
          type: 'QUEUE_JOINED',
          mode,
          queueCounts: getQueueCounts(),
        });
        return;
      }

      if (msg.type === 'CANCEL_QUEUE') {
        removeFromQueue(ws);
        sendMsg(ws, { type: 'QUEUE_LEFT', queueCounts: getQueueCounts() });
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
        rankedQueue.length = 0;
        casualQueue.length = 0;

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
    console.log(`[SOUL ENERGY] Server listening on http://0.0.0.0:${port} (WS: /ws)`);
  });
}
