import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy,
  Globe,
  KeyRound,
  Radio,
  RefreshCw,
  Users,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { validateDeck } from '../../shared/engine';
import {
  ClientGameState,
  ClientToServerMessage,
  GameAction,
  PlayerId,
  ServerToClientMessage,
} from '../../shared/types';
import { PlayerProfile } from '../store/collection';
import { BattleBoard } from './BattleBoard';

interface PvPLobbyProps {
  profile: PlayerProfile;
  onUpdateProfile: (next: PlayerProfile) => void;
  onRecordResult: (won: boolean) => void;
}

const RECONNECT_DELAYS_MS = [2000, 3500, 5000];

export const PvPLobby: React.FC<PvPLobbyProps> = ({
  profile,
  onUpdateProfile,
  onRecordResult,
}) => {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);
  const recordedGameRef = useRef<boolean>(false);
  const sessionRef = useRef<{ sessionId: string; roomCode: string } | null>(null);
  const myPlayerIdRef = useRef<PlayerId>(0);
  const onRecordResultRef = useRef(onRecordResult);
  onRecordResultRef.current = onRecordResult;

  const [connected, setConnected] = useState(false);
  const [statusText, setStatusText] = useState<string>('サーバーへ接続中...');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [createdRoomCode, setCreatedRoomCode] = useState<string | null>(null);
  const [inQueue, setInQueue] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [oppReconnectNotice, setOppReconnectNotice] = useState<string | null>(null);

  const [matchState, setMatchState] = useState<ClientGameState | null>(null);
  const [myPlayerId, setMyPlayerId] = useState<PlayerId>(0);
  const [rematchReqByOpp, setRematchReqByOpp] = useState(false);
  const [rematchSentByMe, setRematchSentByMe] = useState(false);

  const activeDeck =
    profile.decks.find((d) => d.id === profile.activeDeckId) ?? profile.decks[0];
  const deckValidation = validateDeck(activeDeck?.cards ?? []);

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
      if (prevWs && (prevWs.readyState === WebSocket.OPEN || prevWs.readyState === WebSocket.CONNECTING)) {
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
        setStatusText(`切断されました（${(delayMs / 1000).toFixed(1).replace(/\.0$/, '')}秒後に自動再接続...）`);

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

        if (msg.type === 'ROOM_CREATED') {
          sessionRef.current = { sessionId: msg.sessionId, roomCode: msg.roomCode };
          myPlayerIdRef.current = msg.playerId;
          setMyPlayerId(msg.playerId);
          setCreatedRoomCode(msg.roomCode);
          setInQueue(false);
          setErrorMsg(null);
          setOppReconnectNotice(null);
        } else if (msg.type === 'QUEUE_JOINED') {
          sessionRef.current = null;
          setInQueue(true);
          setCreatedRoomCode(null);
          setErrorMsg(null);
        } else if (msg.type === 'QUEUE_LEFT') {
          setInQueue(false);
        } else if (msg.type === 'MATCH_STARTED') {
          sessionRef.current = { sessionId: msg.sessionId, roomCode: msg.roomCode };
          myPlayerIdRef.current = msg.playerId;
          setMatchState(msg.state);
          setMyPlayerId(msg.playerId);
          setCreatedRoomCode(null);
          setInQueue(false);
          setRematchReqByOpp(false);
          setRematchSentByMe(false);
          setErrorMsg(null);
          setOppReconnectNotice(null);
          recordedGameRef.current = false;
        } else if (msg.type === 'RECONNECTED') {
          sessionRef.current = { sessionId: msg.sessionId, roomCode: msg.roomCode };
          myPlayerIdRef.current = msg.playerId;
          setMatchState(msg.state);
          setMyPlayerId(msg.playerId);
          setCreatedRoomCode(null);
          setInQueue(false);
          setErrorMsg(null);
          setOppReconnectNotice(null);
        } else if (msg.type === 'STATE_UPDATE') {
          setMatchState(msg.state);
          setErrorMsg(null);
          if (msg.state.phase === 'gameover' && !recordedGameRef.current) {
            recordedGameRef.current = true;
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
          setErrorMsg('相手が切断またはルームを退出しました。');
          setMatchState(null);
          setCreatedRoomCode(null);
          setInQueue(false);
        } else if (msg.type === 'ERROR') {
          // If reconnect failed because session expired, clear local session & return to lobby
          if (msg.message.includes('再接続先の')) {
            sessionRef.current = null;
            setMatchState(null);
            setCreatedRoomCode(null);
            setOppReconnectNotice(null);
          }
          setErrorMsg(msg.message);
        }
      };
    },
    [clearReconnectTimer]
  );

  useEffect(() => {
    unmountedRef.current = false;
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
  }, [clearReconnectTimer, connectSocket]);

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
        rematchRequestedByOpp={rematchReqByOpp}
        rematchSentByMe={rematchSentByMe}
        errorToast={errorMsg}
        connectionBanner={connectionBanner}
        onAction={(action: GameAction) => send({ type: 'ACTION', action })}
        onRematch={() => {
          if (!activeDeck) return;
          setRematchSentByMe(true);
          send({ type: 'REMATCH', deck: activeDeck.cards });
        }}
        onExit={() => {
          sessionRef.current = null;
          setOppReconnectNotice(null);
          send({ type: 'LEAVE_ROOM' });
          setMatchState(null);
          setCreatedRoomCode(null);
          setInQueue(false);
        }}
      />
    );
  }

  return (
    <div className="page-container" style={{ maxWidth: 940 }}>
      <div className="glass-panel" style={{ padding: 22, marginBottom: 16 }}>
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
              <Globe size={20} style={{ verticalAlign: 'middle', marginRight: 8 }} />
              オンライン 1vs1 対戦（リアルタイム WebSocket）
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#94a3b8' }}>
              ルームコードを作成して友人と対戦、またはクイックマッチで即マッチング！（自動再接続・60秒間の対戦復帰に対応）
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

        {/* Player Name & Deck selector */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: 12,
            marginTop: 18,
            paddingTop: 16,
            borderTop: '1px solid rgba(148,163,184,0.18)',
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
              onChange={(e) =>
                onUpdateProfile({ ...profile, playerName: e.target.value })
              }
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
              onChange={(e) =>
                onUpdateProfile({ ...profile, activeDeckId: e.target.value })
              }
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
              marginTop: 14,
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

      {/* Waiting Room / Queue Banner */}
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
            ルーム作成完了！ 対戦相手の参加を待っています...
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

      {inQueue && (
        <div
          className="glass-panel"
          style={{
            padding: 24,
            marginBottom: 16,
            textAlign: 'center',
            borderColor: '#a855f7',
          }}
        >
          <div style={{ fontSize: 16, fontWeight: 800, color: '#e9d5ff' }}>
            ⚡ クイックマッチ待機中... 対戦相手を探しています
          </div>
          <div style={{ marginTop: 14 }}>
            <button
              className="btn btn-danger"
              onClick={() => send({ type: 'CANCEL_QUEUE' })}
            >
              マッチングをキャンセル
            </button>
          </div>
        </div>
      )}

      {/* Matchmaking Actions */}
      {!createdRoomCode && !inQueue && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 14,
          }}
        >
          {/* Quick Match */}
          <div
            className="glass-panel"
            style={{
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 14,
            }}
          >
            <div>
              <h3 style={{ margin: '0 0 6px', display: 'flex', alignItems: 'center', gap: 7 }}>
                <Zap size={18} color="#fbbf24" /> クイックマッチ
              </h3>
              <p style={{ margin: 0, fontSize: 12.5, color: '#94a3b8', lineHeight: 1.5 }}>
                待機中のプレイヤーと自動的にマッチングして即座に対戦を開始します。
              </p>
            </div>
            <button
              className="btn btn-gold"
              disabled={!connected || !deckValidation.valid || !activeDeck}
              onClick={() =>
                activeDeck &&
                send({
                  type: 'QUICK_MATCH',
                  playerName: profile.playerName || 'プレイヤー',
                  deck: activeDeck.cards,
                })
              }
            >
              クイックマッチに参加
            </button>
          </div>

          {/* Create Room */}
          <div
            className="glass-panel"
            style={{
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 14,
            }}
          >
            <div>
              <h3 style={{ margin: '0 0 6px', display: 'flex', alignItems: 'center', gap: 7 }}>
                <Users size={18} color="#38bdf8" /> ルームを作成
              </h3>
              <p style={{ margin: 0, fontSize: 12.5, color: '#94a3b8', lineHeight: 1.5 }}>
                6桁の合言葉（ルームコード）を発行し、友人や別ブラウザタブとプライベート対戦します。
              </p>
            </div>
            <button
              className="btn btn-primary"
              disabled={!connected || !deckValidation.valid || !activeDeck}
              onClick={() =>
                activeDeck &&
                send({
                  type: 'CREATE_ROOM',
                  playerName: profile.playerName || 'プレイヤー',
                  deck: activeDeck.cards,
                })
              }
            >
              ルームを作成する
            </button>
          </div>

          {/* Join Room */}
          <div
            className="glass-panel"
            style={{
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 14,
            }}
          >
            <div>
              <h3 style={{ margin: '0 0 6px', display: 'flex', alignItems: 'center', gap: 7 }}>
                <KeyRound size={18} color="#34d399" /> ルームに参加
              </h3>
              <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#94a3b8', lineHeight: 1.5 }}>
                相手から受け取った6桁のルームコードを入力して対戦に参加します。
              </p>
              <input
                className="input-field font-display"
                style={{ width: '100%', textTransform: 'uppercase', letterSpacing: '0.12em' }}
                placeholder="例: AB3K9P"
                maxLength={8}
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
              />
            </div>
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
                })
              }
            >
              このルームに参加する
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
