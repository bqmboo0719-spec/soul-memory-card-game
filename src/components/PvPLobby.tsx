import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy,
  Flame,
  Globe,
  History,
  KeyRound,
  Radio,
  RefreshCw,
  Swords,
  Trophy,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { validateDeck } from '../../shared/engine';
import {
  getNextRankTier,
  getRankTier,
  PVP_COIN_REWARDS,
  PVP_MODE_META,
  RANK_TIER_MAP,
} from '../../shared/rating';
import {
  ClientGameState,
  ClientToServerMessage,
  GameAction,
  LeaderboardEntry,
  PlayerId,
  PvpMatchMode,
  PvpPlayerRatingInfo,
  PvpQueueMode,
  PvpRatingResult,
  QueueCounts,
  ServerToClientMessage,
} from '../../shared/types';
import { PlayerProfile } from '../store/collection';
import {
  applyPvpMatchResult,
  loadPvpProfile,
  PvpProfile,
  savePvpProfile,
} from '../store/pvpProfile';
import { BattleBoard } from './BattleBoard';

interface PvPLobbyProps {
  profile: PlayerProfile;
  onUpdateProfile: (next: PlayerProfile) => void;
  onRecordResult: (won: boolean, coinReward?: number) => void;
  initialPvpProfile?: PvpProfile;
  confirmTurnEnd?: boolean;
}

interface ActiveMatchMeta {
  matchId: string;
  matchMode: PvpMatchMode;
  playersInfo: [PvpPlayerRatingInfo, PvpPlayerRatingInfo];
}

const RECONNECT_DELAYS_MS = [2000, 3500, 5000];

function formatMatchTime(ts: number): string {
  try {
    const d = new Date(ts);
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${mo}/${day} ${hh}:${mm}`;
  } catch {
    return '';
  }
}

export const PvPLobby: React.FC<PvPLobbyProps> = ({
  profile,
  onUpdateProfile,
  onRecordResult,
  initialPvpProfile,
  confirmTurnEnd = true,
}) => {
  const [pvpProfile, setPvpProfile] = useState<PvpProfile>(
    () => initialPvpProfile ?? loadPvpProfile()
  );
  const pvpProfileRef = useRef<PvpProfile>(pvpProfile);
  pvpProfileRef.current = pvpProfile;

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);
  const recordedFallbackRef = useRef<boolean>(false);
  const sessionRef = useRef<{ sessionId: string; roomCode: string } | null>(null);
  const myPlayerIdRef = useRef<PlayerId>(0);
  const matchStateRef = useRef<ClientGameState | null>(null);
  const onRecordResultRef = useRef(onRecordResult);
  onRecordResultRef.current = onRecordResult;

  const [connected, setConnected] = useState(false);
  const [statusText, setStatusText] = useState<string>('サーバーへ接続中...');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [createdRoomCode, setCreatedRoomCode] = useState<string | null>(null);
  const [inQueueMode, setInQueueMode] = useState<PvpQueueMode | null>(null);
  const [queueCounts, setQueueCounts] = useState<QueueCounts>({
    rankedWaiting: 0,
    casualWaiting: 0,
  });
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [oppReconnectNotice, setOppReconnectNotice] = useState<string | null>(null);

  const [matchState, setMatchState] = useState<ClientGameState | null>(null);
  matchStateRef.current = matchState;
  const [matchMeta, setMatchMeta] = useState<ActiveMatchMeta | null>(null);
  const [ratingResult, setRatingResult] = useState<PvpRatingResult | null>(null);
  const [opponentLeftAfterEnd, setOpponentLeftAfterEnd] = useState(false);
  const [myPlayerId, setMyPlayerId] = useState<PlayerId>(0);
  const [rematchReqByOpp, setRematchReqByOpp] = useState(false);
  const [rematchSentByMe, setRematchSentByMe] = useState(false);

  const activeDeck =
    profile.decks.find((d) => d.id === profile.activeDeckId) ?? profile.decks[0];
  const deckValidation = validateDeck(activeDeck?.cards ?? []);

  const fetchLeaderboardHttp = useCallback(async () => {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    setLeaderboardLoading(true);
    try {
      const res = await fetch('/api/leaderboard', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        entries?: LeaderboardEntry[];
        queueCounts?: QueueCounts;
      };
      if (unmountedRef.current) return;
      if (Array.isArray(data.entries)) {
        setLeaderboard(data.entries);
      }
      if (data.queueCounts) {
        setQueueCounts(data.queueCounts);
      }
    } catch {
      // Ignore network errors while offline; WS refresh will recover
    } finally {
      if (!unmountedRef.current) {
        setLeaderboardLoading(false);
      }
    }
  }, []);

  const requestLeaderboard = useCallback(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'GET_LEADERBOARD' } satisfies ClientToServerMessage));
    } else {
      void fetchLeaderboardHttp();
    }
  }, [fetchLeaderboardHttp]);

  const applyRatingResultOnce = useCallback(
    (result: PvpRatingResult) => {
      setRatingResult(result);
      const { nextProfile, applied } = applyPvpMatchResult(pvpProfileRef.current, result);
      if (applied) {
        pvpProfileRef.current = nextProfile;
        setPvpProfile(nextProfile);
        savePvpProfile(nextProfile);
        recordedFallbackRef.current = true;
        onRecordResultRef.current(result.won, result.coinReward);
        requestLeaderboard();
      }
    },
    [requestLeaderboard]
  );

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const connectSocket = useCallback(
    (isManual = false) => {
      if (unmountedRef.current) return;
      clearReconnectTimer();

      if (isManual) {
        reconnectAttemptRef.current = 0;
      }

      const prevWs = wsRef.current;
      if (
        prevWs &&
        (prevWs.readyState === WebSocket.OPEN || prevWs.readyState === WebSocket.CONNECTING)
      ) {
        try {
          prevWs.onclose = null;
          prevWs.close();
        } catch {
          // ignore
        }
      }

      setStatusText(isManual ? '手動で再接続中...' : 'サーバーへ接続中...');
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const wsUrl = `${protocol}://${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current || wsRef.current !== ws) return;
        reconnectAttemptRef.current = 0;
        setConnected(true);
        setStatusText('オンラインサーバー接続済');
        setErrorMsg(null);

        // Refresh leaderboard & queue counts immediately on connect
        ws.send(JSON.stringify({ type: 'GET_LEADERBOARD' } satisfies ClientToServerMessage));

        // Automatically reattach to an active room or match if we hold a session token
        if (sessionRef.current) {
          ws.send(
            JSON.stringify({
              type: 'RECONNECT',
              sessionId: sessionRef.current.sessionId,
              roomCode: sessionRef.current.roomCode,
            } satisfies ClientToServerMessage)
          );
        }
      };

      ws.onclose = () => {
        if (unmountedRef.current || wsRef.current !== ws) return;
        setConnected(false);

        const attemptIdx = Math.min(reconnectAttemptRef.current, RECONNECT_DELAYS_MS.length - 1);
        const delayMs = RECONNECT_DELAYS_MS[attemptIdx];
        reconnectAttemptRef.current += 1;
        setStatusText(
          `切断されました（${(delayMs / 1000).toFixed(1).replace(/\.0$/, '')}秒後に自動再接続...）`
        );

        clearReconnectTimer();
        reconnectTimerRef.current = window.setTimeout(() => {
          connectSocket(false);
        }, delayMs);
      };

      ws.onerror = () => {
        if (unmountedRef.current || wsRef.current !== ws) return;
        setConnected(false);
        setErrorMsg('WebSocketサーバーに接続できません（自動再接続を試行中）');
      };

      ws.onmessage = (event) => {
        if (unmountedRef.current || wsRef.current !== ws) return;
        let msg: ServerToClientMessage;
        try {
          msg = JSON.parse(event.data as string) as ServerToClientMessage;
        } catch {
          return;
        }

        if (msg.type === 'LEADERBOARD') {
          setLeaderboard(msg.entries);
          setQueueCounts(msg.queueCounts);
          setLeaderboardLoading(false);
        } else if (msg.type === 'ROOM_CREATED') {
          sessionRef.current = { sessionId: msg.sessionId, roomCode: msg.roomCode };
          myPlayerIdRef.current = msg.playerId;
          setMyPlayerId(msg.playerId);
          setCreatedRoomCode(msg.roomCode);
          setInQueueMode(null);
          setErrorMsg(null);
          setOppReconnectNotice(null);
        } else if (msg.type === 'QUEUE_JOINED') {
          sessionRef.current = null;
          setInQueueMode(msg.mode ?? 'casual');
          if (msg.queueCounts) setQueueCounts(msg.queueCounts);
          setCreatedRoomCode(null);
          setErrorMsg(null);
        } else if (msg.type === 'QUEUE_LEFT') {
          setInQueueMode(null);
          if (msg.queueCounts) setQueueCounts(msg.queueCounts);
        } else if (msg.type === 'MATCH_STARTED') {
          sessionRef.current = { sessionId: msg.sessionId, roomCode: msg.roomCode };
          myPlayerIdRef.current = msg.playerId;
          setMatchState(msg.state);
          setMatchMeta({
            matchId: msg.matchId,
            matchMode: msg.matchMode,
            playersInfo: msg.playersInfo,
          });
          setRatingResult(null);
          setOpponentLeftAfterEnd(false);
          setMyPlayerId(msg.playerId);
          setCreatedRoomCode(null);
          setInQueueMode(null);
          setRematchReqByOpp(false);
          setRematchSentByMe(false);
          setErrorMsg(null);
          setOppReconnectNotice(null);
          recordedFallbackRef.current = false;
        } else if (msg.type === 'RECONNECTED') {
          sessionRef.current = { sessionId: msg.sessionId, roomCode: msg.roomCode };
          myPlayerIdRef.current = msg.playerId;
          setMatchState(msg.state);
          setMatchMeta({
            matchId: msg.matchId,
            matchMode: msg.matchMode,
            playersInfo: msg.playersInfo,
          });
          setMyPlayerId(msg.playerId);
          setCreatedRoomCode(null);
          setInQueueMode(null);
          setErrorMsg(null);
          setOppReconnectNotice(null);
          if (msg.ratingResult) {
            applyRatingResultOnce(msg.ratingResult);
          }
        } else if (msg.type === 'STATE_UPDATE') {
          setMatchState(msg.state);
          setErrorMsg(null);
          if (msg.ratingResult) {
            applyRatingResultOnce(msg.ratingResult);
          } else if (msg.state.phase === 'gameover' && !recordedFallbackRef.current) {
            recordedFallbackRef.current = true;
            onRecordResultRef.current(msg.state.winner === myPlayerIdRef.current);
          }
        } else if (msg.type === 'REMATCH_REQUESTED') {
          setRematchReqByOpp(true);
        } else if (msg.type === 'OPPONENT_RECONNECTING') {
          setOppReconnectNotice(
            `相手の接続が一時切断されました（再接続を最大${msg.graceSeconds}秒待機中...）`
          );
        } else if (msg.type === 'OPPONENT_RECONNECTED') {
          setOppReconnectNotice(null);
        } else if (msg.type === 'OPPONENT_DISCONNECTED') {
          sessionRef.current = null;
          setOppReconnectNotice(null);
          if (msg.ratingResult && msg.state) {
            // Opponent forfeited mid-match -> stay on gameover overlay so player sees Victory & Rating Delta
            setMatchState(msg.state);
            setOpponentLeftAfterEnd(true);
            applyRatingResultOnce(msg.ratingResult);
          } else if (matchStateRef.current?.phase === 'gameover') {
            // Match was already over -> keep result modal open, disable rematch
            setOpponentLeftAfterEnd(true);
          } else {
            setErrorMsg('相手が切断またはルームを退出しました。');
            setMatchState(null);
            setMatchMeta(null);
            setRatingResult(null);
            setCreatedRoomCode(null);
            setInQueueMode(null);
          }
        } else if (msg.type === 'ERROR') {
          if (msg.message.includes('再接続先の')) {
            sessionRef.current = null;
            setMatchState(null);
            setMatchMeta(null);
            setRatingResult(null);
            setCreatedRoomCode(null);
            setOppReconnectNotice(null);
          }
          setErrorMsg(msg.message);
        }
      };
    },
    [applyRatingResultOnce, clearReconnectTimer]
  );

  useEffect(() => {
    unmountedRef.current = false;
    void fetchLeaderboardHttp();
    connectSocket(false);
    return () => {
      unmountedRef.current = true;
      clearReconnectTimer();
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [clearReconnectTimer, connectSocket, fetchLeaderboardHttp]);

  const send = (msg: ClientToServerMessage) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setErrorMsg('サーバーに接続されていません。再接続をお待ちください。');
      return;
    }
    wsRef.current.send(JSON.stringify(msg));
  };

  if (matchState) {
    const connectionBanner = !connected
      ? {
          text: `${statusText}（対戦枠は最大60秒間保持されます）`,
          tone: 'warn' as const,
          onReconnect: () => connectSocket(true),
        }
      : oppReconnectNotice
      ? {
          text: oppReconnectNotice,
          tone: 'info' as const,
        }
      : null;

    return (
      <BattleBoard
        state={matchState}
        viewerId={myPlayerId}
        mode="pvp"
        confirmTurnEnd={confirmTurnEnd}
        pvpMatchMode={matchMeta?.matchMode}
        pvpPlayersInfo={matchMeta?.playersInfo ?? null}
        pvpRatingResult={ratingResult}
        resultBanner={
          opponentLeftAfterEnd && matchState.phase === 'gameover'
            ? '相手が退出しました（ロビーへ戻って次の対戦へ進めます）'
            : undefined
        }
        rematchRequestedByOpp={rematchReqByOpp}
        rematchSentByMe={rematchSentByMe}
        errorToast={errorMsg}
        connectionBanner={connectionBanner}
        onAction={(action: GameAction) => send({ type: 'ACTION', action })}
        onRematch={
          opponentLeftAfterEnd
            ? undefined
            : () => {
                if (!activeDeck) return;
                setRematchSentByMe(true);
                send({ type: 'REMATCH', deck: activeDeck.cards });
              }
        }
        onExit={() => {
          sessionRef.current = null;
          setOppReconnectNotice(null);
          send({ type: 'LEAVE_ROOM' });
          setMatchState(null);
          setMatchMeta(null);
          setRatingResult(null);
          setOpponentLeftAfterEnd(false);
          setCreatedRoomCode(null);
          setInQueueMode(null);
          requestLeaderboard();
        }}
      />
    );
  }

  const tier = getRankTier(pvpProfile.rating);
  const nextTier = getNextRankTier(pvpProfile.rating);
  const rankedTotal = pvpProfile.rankedWins + pvpProfile.rankedLosses;
  const rankedWinRate =
    rankedTotal > 0 ? Math.round((pvpProfile.rankedWins / rankedTotal) * 100) : null;
  const tierProgressPct = nextTier
    ? Math.max(
        0,
        Math.min(
          100,
          Math.round(
            ((pvpProfile.rating - tier.minRating) / (nextTier.minRating - tier.minRating)) * 100
          )
        )
      )
    : 100;

  return (
    <div className="page-container" style={{ maxWidth: 1080 }}>
      {/* HEADER + CONNECTION STATUS */}
      <div className="glass-panel" style={{ padding: '18px 22px', marginBottom: 16 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 22 }}>
              <Globe size={20} style={{ verticalAlign: 'middle', marginRight: 8, color: '#38bdf8' }} />
              オンライン 1vs1 対戦（SOUL ENERGY PvP）
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#94a3b8' }}>
              レートを懸けた真剣勝負「レートマッチ」、気軽に遊べる「通常マッチ」、合言葉の「ルームマッチ」の3モードに対応！
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 12px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 800,
                background: connected ? 'rgba(16,185,129,0.18)' : 'rgba(244,63,94,0.18)',
                border: `1px solid ${connected ? '#34d399' : '#fb7185'}`,
                color: connected ? '#6ee7b7' : '#fda4af',
              }}
            >
              {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
              {statusText}
            </span>
            {!connected && (
              <button className="btn btn-sm btn-gold" onClick={() => connectSocket(true)}>
                <RefreshCw size={13} /> 再接続
              </button>
            )}
          </div>
        </div>
      </div>

      {/* PLAYER RANK CARD */}
      <div
        className="glass-panel pvp-rank-card"
        style={{
          borderColor: tier.borderColor,
          boxShadow: `0 10px 30px rgba(0, 0, 0, 0.45), 0 0 24px ${tier.glow}`,
        }}
      >
        <div className="pvp-rank-identity">
          <div
            className="pvp-rank-emblem"
            style={{
              background: tier.badgeBg,
              borderColor: tier.borderColor,
              boxShadow: `0 0 22px ${tier.glow}`,
            }}
            aria-label={`ランク帯 ${tier.name}`}
          >
            <span className="pvp-rank-emblem-icon">{tier.emblem}</span>
          </div>
          <div className="pvp-rank-title-col">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span
                className="pvp-tier-pill"
                style={{
                  background: tier.badgeBg,
                  borderColor: tier.borderColor,
                  color: tier.color,
                }}
              >
                {tier.emblem} {tier.name}
              </span>
              <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 700 }}>
                プレイヤーランクカード
              </span>
            </div>
            <div className="pvp-rank-rating-row">
              <span className="pvp-rank-rating-value font-display" style={{ color: tier.color }}>
                {pvpProfile.rating}
              </span>
              <span className="pvp-rank-rating-unit font-display">RATING</span>
            </div>
            <div className="pvp-rank-progress-wrap">
              <div className="pvp-rank-progress-bar">
                <div
                  className="pvp-rank-progress-fill"
                  style={{ width: `${tierProgressPct}%`, background: tier.color }}
                />
              </div>
              <span className="pvp-rank-progress-label">
                {nextTier
                  ? `次のランク ${nextTier.emblem}${nextTier.name} まで あと ${Math.max(
                      1,
                      nextTier.minRating - pvpProfile.rating
                    )}`
                  : '👑 最高ランク「マスター」到達！'}
              </span>
            </div>
          </div>
        </div>

        <div className="pvp-rank-stats-grid">
          <div className="pvp-stat-tile">
            <span className="pvp-stat-label">最高レート</span>
            <strong className="pvp-stat-value font-display" style={{ color: '#fde047' }}>
              {pvpProfile.peakRating}
            </strong>
            <span className="pvp-stat-sub">{getRankTier(pvpProfile.peakRating).name}</span>
          </div>
          <div className="pvp-stat-tile">
            <span className="pvp-stat-label">レート戦績</span>
            <strong className="pvp-stat-value">
              {pvpProfile.rankedWins}勝 {pvpProfile.rankedLosses}敗
            </strong>
            <span className="pvp-stat-sub">
              勝率 {rankedWinRate !== null ? `${rankedWinRate}%` : '—'}
            </span>
          </div>
          <div className="pvp-stat-tile">
            <span className="pvp-stat-label">連勝記録</span>
            <strong className="pvp-stat-value" style={{ color: '#fb923c' }}>
              <Flame size={15} style={{ verticalAlign: 'middle', marginRight: 2 }} />
              {pvpProfile.winStreak}連勝
            </strong>
            <span className="pvp-stat-sub">最高 {pvpProfile.bestStreak}連勝</span>
          </div>
          <div className="pvp-stat-tile">
            <span className="pvp-stat-label">通常マッチ戦績</span>
            <strong className="pvp-stat-value">
              {pvpProfile.casualWins}勝 {pvpProfile.casualLosses}敗
            </strong>
            <span className="pvp-stat-sub">フリー対戦</span>
          </div>
        </div>
      </div>

      {/* PLAYER NAME & DECK SELECTOR */}
      <div className="glass-panel" style={{ padding: '16px 20px', marginBottom: 16 }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: 12,
          }}
        >
          <div>
            <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 5 }}>
              プレイヤー名
            </label>
            <input
              className="input-field"
              style={{ width: '100%' }}
              value={profile.playerName}
              maxLength={20}
              onChange={(e) => onUpdateProfile({ ...profile, playerName: e.target.value })}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 5 }}>
              使用デッキ
            </label>
            <select
              className="select-field"
              style={{ width: '100%' }}
              value={activeDeck?.id ?? ''}
              onChange={(e) => onUpdateProfile({ ...profile, activeDeckId: e.target.value })}
            >
              {profile.decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.cards.length}/40)
                </option>
              ))}
            </select>
            {!deckValidation.valid && (
              <div style={{ fontSize: 11.5, color: '#fda4af', marginTop: 4 }}>
                ⚠ {deckValidation.errors[0]}
              </div>
            )}
          </div>
        </div>

        {errorMsg && (
          <div
            style={{
              marginTop: 12,
              padding: '9px 12px',
              borderRadius: 9,
              background: 'rgba(244,63,94,0.18)',
              border: '1px solid rgba(251,113,133,0.55)',
              color: '#fecdd3',
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            ⚠ {errorMsg}
          </div>
        )}
      </div>

      {/* WAITING ROOM / QUEUE BANNER */}
      {createdRoomCode && (
        <div
          className="glass-panel"
          style={{
            padding: 24,
            marginBottom: 16,
            textAlign: 'center',
            borderColor: '#38bdf8',
          }}
        >
          <div style={{ fontSize: 13, color: '#7dd3fc', fontWeight: 800 }}>
            <Radio size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            ルーム作成完了！ 対戦相手の参加を待っています...（レート変動なし）
          </div>
          <div
            className="font-display"
            style={{
              fontSize: 38,
              fontWeight: 900,
              letterSpacing: '0.18em',
              margin: '12px 0',
              color: '#fde047',
            }}
          >
            {createdRoomCode}
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
            <button
              className="btn btn-primary"
              onClick={() => navigator.clipboard?.writeText(createdRoomCode)}
            >
              <Copy size={14} /> コードをコピー
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                sessionRef.current = null;
                send({ type: 'LEAVE_ROOM' });
                setCreatedRoomCode(null);
              }}
            >
              ルームを閉じる
            </button>
          </div>
        </div>
      )}

      {inQueueMode && (
        <div
          className="glass-panel"
          style={{
            padding: 24,
            marginBottom: 16,
            textAlign: 'center',
            borderColor: inQueueMode === 'ranked' ? '#fbbf24' : '#38bdf8',
          }}
        >
          <div
            style={{
              fontSize: 17,
              fontWeight: 900,
              color: inQueueMode === 'ranked' ? '#fef08a' : '#bae6fd',
            }}
          >
            {inQueueMode === 'ranked'
              ? '🏆 レートマッチ待機中... 近いレートの対戦相手を探しています'
              : '⚔️ 通常マッチ待機中... フリー対戦の相手を探しています'}
          </div>
          <div style={{ fontSize: 12.5, color: '#94a3b8', marginTop: 6 }}>
            {inQueueMode === 'ranked'
              ? `現在レート ${pvpProfile.rating}（${tier.name}） / レート待機中: ${queueCounts.rankedWaiting}人`
              : `レート変動なし / 通常待機中: ${queueCounts.casualWaiting}人`}
          </div>
          <div style={{ marginTop: 14 }}>
            <button className="btn btn-danger" onClick={() => send({ type: 'CANCEL_QUEUE' })}>
              マッチングをキャンセル
            </button>
          </div>
        </div>
      )}

      {/* 3-MODE SELECTOR */}
      {!createdRoomCode && !inQueueMode && (
        <div className="pvp-mode-grid">
          {/* 1. RANKED MATCH */}
          <div className="glass-panel pvp-mode-card mode-ranked">
            <div>
              <div className="pvp-mode-header">
                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 7, fontSize: 17 }}>
                  <Trophy size={18} color="#fbbf24" /> 🏆 レートマッチ（ランク戦）
                </h3>
                <span className="pvp-queue-pill ranked">
                  待機中 {queueCounts.rankedWaiting}人
                </span>
              </div>
              <div className="pvp-mode-tags">
                <span className="pvp-mode-tag gold">レート変動あり (Elo)</span>
                <span className="pvp-mode-tag reward">
                  勝利 +{PVP_COIN_REWARDS.ranked.win} / 敗北 +{PVP_COIN_REWARDS.ranked.lose}コイン
                </span>
              </div>
              <p className="pvp-mode-desc">
                近いレートのプレイヤーと真剣勝負！勝敗に応じてEloレートと6段階ランク帯が変動し、ランキングTOP20に記録されます。
              </p>
            </div>
            <button
              className="btn btn-gold"
              style={{ width: '100%' }}
              disabled={!connected || !deckValidation.valid || !activeDeck}
              onClick={() =>
                activeDeck &&
                send({
                  type: 'QUICK_MATCH',
                  mode: 'ranked',
                  playerName: profile.playerName || 'プレイヤー',
                  deck: activeDeck.cards,
                  playerId: pvpProfile.playerId,
                  rating: pvpProfile.rating,
                })
              }
            >
              <Trophy size={15} /> レートマッチに参加する
            </button>
          </div>

          {/* 2. CASUAL MATCH */}
          <div className="glass-panel pvp-mode-card mode-casual">
            <div>
              <div className="pvp-mode-header">
                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 7, fontSize: 17 }}>
                  <Swords size={18} color="#38bdf8" /> ⚔️ 通常マッチ（フリー戦）
                </h3>
                <span className="pvp-queue-pill casual">
                  待機中 {queueCounts.casualWaiting}人
                </span>
              </div>
              <div className="pvp-mode-tags">
                <span className="pvp-mode-tag neutral">レート変動なし</span>
                <span className="pvp-mode-tag reward">
                  勝利 +{PVP_COIN_REWARDS.casual.win} / 敗北 +{PVP_COIN_REWARDS.casual.lose}コイン
                </span>
              </div>
              <p className="pvp-mode-desc">
                レートを気にせず新デッキの試運転や気軽な対戦が楽しめるフリーマッチ！レートマッチとは独立した専用キューでマッチングします。
              </p>
            </div>
            <button
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={!connected || !deckValidation.valid || !activeDeck}
              onClick={() =>
                activeDeck &&
                send({
                  type: 'QUICK_MATCH',
                  mode: 'casual',
                  playerName: profile.playerName || 'プレイヤー',
                  deck: activeDeck.cards,
                  playerId: pvpProfile.playerId,
                  rating: pvpProfile.rating,
                })
              }
            >
              <Swords size={15} /> 通常マッチに参加する
            </button>
          </div>

          {/* 3. ROOM MATCH */}
          <div className="glass-panel pvp-mode-card mode-room">
            <div>
              <div className="pvp-mode-header">
                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 7, fontSize: 17 }}>
                  <KeyRound size={18} color="#a78bfa" /> 🔑 ルームマッチ（合言葉対戦）
                </h3>
              </div>
              <div className="pvp-mode-tags">
                <span className="pvp-mode-tag neutral">レート変動なし</span>
                <span className="pvp-mode-tag neutral">フレンド対戦</span>
              </div>
              <p className="pvp-mode-desc">
                6桁の合言葉で友人や別タブとプライベート対戦。勝利時 +{PVP_COIN_REWARDS.room.win}コイン。
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                className="btn"
                style={{ width: '100%' }}
                disabled={!connected || !deckValidation.valid || !activeDeck}
                onClick={() =>
                  activeDeck &&
                  send({
                    type: 'CREATE_ROOM',
                    playerName: profile.playerName || 'プレイヤー',
                    deck: activeDeck.cards,
                    playerId: pvpProfile.playerId,
                    rating: pvpProfile.rating,
                  })
                }
              >
                <Users size={15} /> 新しくルームを作成する
              </button>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input-field font-display"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    textTransform: 'uppercase',
                    letterSpacing: '0.12em',
                  }}
                  placeholder="合言葉 (例: AB3K9P)"
                  maxLength={8}
                  value={roomCodeInput}
                  onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                />
                <button
                  className="btn btn-emerald"
                  disabled={
                    !connected ||
                    !deckValidation.valid ||
                    !activeDeck ||
                    roomCodeInput.trim().length < 4
                  }
                  onClick={() =>
                    activeDeck &&
                    send({
                      type: 'JOIN_ROOM',
                      roomCode: roomCodeInput.trim().toUpperCase(),
                      playerName: profile.playerName || 'プレイヤー',
                      deck: activeDeck.cards,
                      playerId: pvpProfile.playerId,
                      rating: pvpProfile.rating,
                    })
                  }
                >
                  参加
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LEADERBOARD (TOP 20) & RECENT MATCHES */}
      <div className="pvp-hub-grid">
        {/* TOP 20 LEADERBOARD */}
        <div className="glass-panel pvp-hub-panel">
          <div className="pvp-hub-header">
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 7, fontSize: 16 }}>
              <Trophy size={16} color="#fbbf24" /> レートランキング (TOP 20)
            </h3>
            <button
              className="btn btn-sm"
              onClick={() => {
                setLeaderboardLoading(true);
                requestLeaderboard();
              }}
              disabled={leaderboardLoading}
            >
              <RefreshCw size={12} /> 更新
            </button>
          </div>

          {leaderboard.length === 0 ? (
            <div className="pvp-empty-state">
              まだレートマッチの記録がありません。レートマッチを1戦完了するとランキングに掲載されます！
            </div>
          ) : (
            <div className="pvp-leaderboard-list">
              {leaderboard.map((entry, idx) => {
                const rank = idx + 1;
                const entryTier = RANK_TIER_MAP[entry.tier] ?? getRankTier(entry.rating);
                const isMe = entry.playerId === pvpProfile.playerId;
                const total = entry.wins + entry.losses;
                const rate = total > 0 ? Math.round((entry.wins / total) * 100) : 0;
                return (
                  <div
                    key={entry.playerId}
                    className={`pvp-lb-row ${isMe ? 'is-me' : ''} ${
                      rank <= 3 ? `rank-top-${rank}` : ''
                    }`}
                  >
                    <span className="pvp-lb-rank font-display">
                      {rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`}
                    </span>
                    <div className="pvp-lb-player">
                      <div className="pvp-lb-name-line">
                        <span className="pvp-lb-name">{entry.name}</span>
                        {isMe && <span className="pvp-lb-me-badge">あなた</span>}
                      </div>
                      <div className="pvp-lb-meta">
                        <span style={{ color: entryTier.color, fontWeight: 800 }}>
                          {entryTier.emblem} {entryTier.name}
                        </span>
                        <span>
                          {entry.wins}勝{entry.losses}敗 ({rate}%)
                        </span>
                        {entry.winStreak >= 2 && (
                          <span style={{ color: '#fb923c', fontWeight: 800 }}>
                            🔥{entry.winStreak}連勝
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="pvp-lb-rating font-display" style={{ color: entryTier.color }}>
                      {entry.rating}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* RECENT MATCHES */}
        <div className="glass-panel pvp-hub-panel">
          <div className="pvp-hub-header">
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 7, fontSize: 16 }}>
              <History size={16} color="#38bdf8" /> 直近の対戦履歴
            </h3>
            <span style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 700 }}>
              最新 {pvpProfile.recentMatches.length}/15戦
            </span>
          </div>

          {pvpProfile.recentMatches.length === 0 ? (
            <div className="pvp-empty-state">
              まだオンライン対戦の履歴がありません。レートマッチ・通常マッチ・ルームマッチをプレイすると記録されます。
            </div>
          ) : (
            <div className="pvp-history-list">
              {pvpProfile.recentMatches.map((m) => {
                const modeInfo = PVP_MODE_META[m.mode];
                const deltaStr =
                  m.mode === 'ranked'
                    ? m.ratingDelta > 0
                      ? `+${m.ratingDelta}`
                      : m.ratingDelta < 0
                      ? `${m.ratingDelta}`
                      : '±0'
                    : '±0';
                return (
                  <div
                    key={m.matchId}
                    className={`pvp-history-row ${m.won ? 'is-win' : 'is-lose'}`}
                  >
                    <span className={`pvp-history-outcome font-display ${m.won ? 'win' : 'lose'}`}>
                      {m.won ? 'WIN' : 'LOSE'}
                    </span>
                    <div className="pvp-history-body">
                      <div className="pvp-history-top">
                        <span className={`pvp-history-mode mode-${m.mode}`}>
                          {modeInfo.icon} {modeInfo.shortLabel}
                        </span>
                        <span className="pvp-history-opp">vs {m.opponentName}</span>
                      </div>
                      <div className="pvp-history-time">{formatMatchTime(m.timestamp)}</div>
                    </div>
                    <div className="pvp-history-delta-col">
                      <span
                        className={`pvp-history-delta font-display ${
                          m.mode !== 'ranked'
                            ? 'delta-flat'
                            : m.ratingDelta > 0
                            ? 'delta-up'
                            : m.ratingDelta < 0
                            ? 'delta-down'
                            : 'delta-flat'
                        }`}
                      >
                        {deltaStr}
                      </span>
                      {m.mode === 'ranked' && (
                        <span className="pvp-history-after font-display">{m.ratingAfter}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
