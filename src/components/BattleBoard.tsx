import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Coins,
  Eye,
  Flag,
  Flame,
  Heart,
  Layers,
  RefreshCw,
  RotateCcw,
  Shield,
  Skull,
  Sparkles,
  Swords,
  X,
  Zap,
} from 'lucide-react';
import { CARD_MAP, getCardDef, parseLogTextWithCards } from '../../shared/cards';
import {
  canPlayCard,
  canPlayCardViaOverflow,
  canSoulCharge,
  canUnitAttack,
  getEffectivePlayCost,
  getEffectiveSoulReq,
  getSoulCounts,
  getTotalSoulCount,
  getUnitEffectivePower,
  getUnitKeywords,
  opponentOf,
} from '../../shared/engine';
import {
  BASE_COLORS,
  CardDef,
  CardInstance,
  ClientGameState,
  COLOR_META,
  GameAction,
  GameState,
  PlayerId,
  PlayerState,
} from '../../shared/types';
import { soundEngine } from '../audio/sound';
import { CardView } from './CardView';
import { MemoryGauge } from './MemoryGauge';

interface BattleBoardProps {
  state: GameState | ClientGameState;
  viewerId: PlayerId;
  mode: 'cpu' | 'pvp';
  rewardCoins?: number;
  rematchRequestedByOpp?: boolean;
  rematchSentByMe?: boolean;
  errorToast?: string | null;
  connectionBanner?: {
    text: string;
    tone: 'warn' | 'info';
    onReconnect?: () => void;
  } | null;
  onAction: (action: GameAction) => void;
  onExit: () => void;
  onRematch?: () => void;
}

const CARD_TYPE_LABEL: Record<CardDef['type'], string> = {
  unit: 'ユニット',
  spell: 'スペル',
  field: 'フィールド',
};

interface PlayCutInState {
  key: number;
  card: CardDef;
  playerId: PlayerId;
  playerName: string;
  isMe: boolean;
  viaOverflow: boolean;
}

interface TurnBannerState {
  key: number;
  turnNumber: number;
  isMyTurn: boolean;
  activePlayerName: string;
}

export const BattleBoard: React.FC<BattleBoardProps> = ({
  state,
  viewerId,
  mode,
  rewardCoins,
  rematchRequestedByOpp,
  rematchSentByMe,
  errorToast,
  connectionBanner,
  onAction,
  onExit,
  onRematch,
}) => {
  const oppId = opponentOf(viewerId);
  const me = state.players[viewerId];
  const opp = state.players[oppId];

  const [hoveredCard, setHoveredCard] = useState<CardDef | null>(null);
  const [selectedHandId, setSelectedHandId] = useState<string | null>(null);
  const [selectedAttackerId, setSelectedAttackerId] = useState<string | null>(null);
  const [mulliganSelected, setMulliganSelected] = useState<string[]>([]);
  const [graveSelected, setGraveSelected] = useState<string[]>([]);
  const [inspectZone, setInspectZone] = useState<{
    title: string;
    cards: CardInstance[];
  } | null>(null);
  const [playCutIn, setPlayCutIn] = useState<PlayCutInState | null>(null);
  const [turnBanner, setTurnBanner] = useState<TurnBannerState | null>(null);

  const cutInTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const turnDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const turnHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Battle BGM lifecycle
  useEffect(() => {
    if (state.phase === 'gameover') {
      soundEngine.stopBattleBgm();
    } else {
      soundEngine.startBattleBgm();
    }
  }, [state.phase]);

  useEffect(() => {
    return () => {
      soundEngine.stopBattleBgm();
      if (cutInTimerRef.current) clearTimeout(cutInTimerRef.current);
      if (turnDelayTimerRef.current) clearTimeout(turnDelayTimerRef.current);
      if (turnHideTimerRef.current) clearTimeout(turnHideTimerRef.current);
    };
  }, []);

  // State-driven Sound Effects, Card Play Cut-In, and Turn Change Banner
  // (works reliably for both local player, CPU, and Online PvP opponent actions)
  const prevAudioSnapRef = useRef<{
    phase: GameState['phase'];
    turnNumber: number;
    activePlayer: PlayerId;
    p0Life: number;
    p1Life: number;
    lastLogId: number;
  } | null>(null);

  useEffect(() => {
    const lastLogId = state.logs.length > 0 ? state.logs[state.logs.length - 1].id : 0;
    const prev = prevAudioSnapRef.current;
    prevAudioSnapRef.current = {
      phase: state.phase,
      turnNumber: state.turnNumber,
      activePlayer: state.activePlayer,
      p0Life: state.players[0].life,
      p1Life: state.players[1].life,
      lastLogId,
    };

    if (!prev) return;

    if (prev.phase !== 'gameover' && state.phase === 'gameover') {
      if (turnDelayTimerRef.current) clearTimeout(turnDelayTimerRef.current);
      soundEngine.playSe(state.winner === viewerId ? 'victory' : 'defeat');
      return;
    }

    const newLogs = state.logs.filter((l) => l.id > prev.lastLogId);
    const playLogs = newLogs.filter((l) => l.kind === 'play');
    const latestPlayLog = playLogs.length > 0 ? playLogs[playLogs.length - 1] : null;
    const hasOverflowLog = playLogs.some(
      (l) => l.viaOverflow || l.text.includes('オーバーフロー(OF)')
    );
    const hasSoulChargeLog = newLogs.some((l) => l.text.includes('ソウルチャージ'));
    const hasDestroyLog = newLogs.some((l) => l.text.includes('が破壊され'));
    const hasAttackLog = newLogs.some(
      (l) =>
        l.text.includes('攻撃宣言') ||
        l.text.includes('ダイレクトアタック') ||
        l.text.includes('バトル発生')
    );

    const lifeHealed =
      state.players[0].life > prev.p0Life || state.players[1].life > prev.p1Life;
    const lifeDamaged =
      state.players[0].life < prev.p0Life || state.players[1].life < prev.p1Life;

    // 1. Trigger Center Card Play Cut-In Animation for ANY played card (self or opponent, normal or OF)
    if (latestPlayLog) {
      const resolvedCard =
        (latestPlayLog.cardId ? CARD_MAP[latestPlayLog.cardId] : undefined) ??
        parseLogTextWithCards(latestPlayLog.text).find((seg) => seg.card)?.card;
      if (resolvedCard) {
        const actorId: PlayerId = latestPlayLog.playerId ?? state.activePlayer;
        const viaOverflow = Boolean(
          latestPlayLog.viaOverflow || latestPlayLog.text.includes('オーバーフロー(OF)')
        );
        if (cutInTimerRef.current) clearTimeout(cutInTimerRef.current);
        setPlayCutIn({
          key: latestPlayLog.id,
          card: resolvedCard,
          playerId: actorId,
          playerName: state.players[actorId].name,
          isMe: actorId === viewerId,
          viaOverflow,
        });
        cutInTimerRef.current = setTimeout(
          () => setPlayCutIn(null),
          viaOverflow ? 1200 : 1100
        );
      }
    }

    // 2. Action SFX
    if (hasOverflowLog) {
      soundEngine.playSe('playOverflow');
    } else if (hasDestroyLog) {
      soundEngine.playSe('destroy');
    } else if (hasAttackLog) {
      soundEngine.playSe('attack');
    } else if (lifeDamaged) {
      soundEngine.playSe('damage');
    } else if (lifeHealed) {
      soundEngine.playSe('heal');
    } else if (hasSoulChargeLog) {
      soundEngine.playSe('soulCharge');
    } else if (latestPlayLog) {
      const playedCard = latestPlayLog.cardId ? CARD_MAP[latestPlayLog.cardId] : undefined;
      if (playedCard?.type === 'field') {
        soundEngine.playSe('playField');
      } else if (playedCard?.type === 'unit' || latestPlayLog.text.includes('バトル場')) {
        soundEngine.playSe('playUnit');
      } else {
        soundEngine.playSe('playSpell');
      }
    }

    // 3. Turn Change Banner & Dedicated SFX (independent of card play SFX, including Turn 1 after mulligan!)
    const turnChanged =
      state.phase === 'main' &&
      (prev.phase !== 'main' ||
        state.turnNumber > prev.turnNumber ||
        state.activePlayer !== prev.activePlayer);

    if (turnChanged) {
      const nextIsMyTurn = state.activePlayer === viewerId;
      const nextTurnNumber = state.turnNumber;
      const nextActiveName = state.players[state.activePlayer].name;
      const bannerKey = Date.now() + nextTurnNumber;
      const delayMs = latestPlayLog ? 450 : 0;

      if (turnDelayTimerRef.current) clearTimeout(turnDelayTimerRef.current);
      if (turnHideTimerRef.current) clearTimeout(turnHideTimerRef.current);

      const triggerTurnCue = () => {
        soundEngine.playSe(nextIsMyTurn ? 'turnChangeMine' : 'turnChangeOpp');
        setTurnBanner({
          key: bannerKey,
          turnNumber: nextTurnNumber,
          isMyTurn: nextIsMyTurn,
          activePlayerName: nextActiveName,
        });
        turnHideTimerRef.current = setTimeout(() => setTurnBanner(null), 950);
      };

      if (delayMs > 0) {
        turnDelayTimerRef.current = setTimeout(triggerTurnCue, delayMs);
      } else {
        triggerTurnCue();
      }
    }
  }, [state, viewerId]);

  const isMyTurn = state.phase === 'main' && state.activePlayer === viewerId;
  const prompt = state.pendingPrompt;
  const isMyPrompt = prompt !== null && prompt.playerId === viewerId;

  // Validate selections still exist
  const selectedHandCard = useMemo(
    () => me.hand.find((c) => c.instanceId === selectedHandId) ?? null,
    [me.hand, selectedHandId]
  );
  const selectedHandDef = selectedHandCard ? getCardDef(selectedHandCard.cardId) : null;
  const selectedEffectiveCost = selectedHandDef
    ? getEffectivePlayCost(state, viewerId, selectedHandDef)
    : 0;
  const selectedPlayCheck = selectedHandCard
    ? canPlayCard(state, viewerId, selectedHandCard.instanceId)
    : { ok: false, reason: '' };
  const selectedOverflowCheck = selectedHandCard
    ? canPlayCardViaOverflow(state, viewerId, selectedHandCard.instanceId)
    : { ok: false, reason: '' };

  const activeAttacker = useMemo(
    () =>
      selectedAttackerId
        ? me.battlefield.find(
            (u) => u.instanceId === selectedAttackerId && canUnitAttack(state, viewerId, u)
          ) ?? null
        : null,
    [me.battlefield, selectedAttackerId, state, viewerId]
  );

  // Preview card on Memory Gauge: prefer hovered hand card, else selected hand card
  const memoryPreviewCard = useMemo(() => {
    if (!isMyTurn || prompt !== null) return null;
    if (hoveredCard && me.hand.some((c) => c.cardId === hoveredCard.id)) {
      return hoveredCard;
    }
    return selectedHandDef;
  }, [hoveredCard, isMyTurn, me.hand, prompt, selectedHandDef]);

  const memoryPreviewEffectiveCost = useMemo(() => {
    if (!memoryPreviewCard) return undefined;
    return getEffectivePlayCost(state, viewerId, memoryPreviewCard);
  }, [memoryPreviewCard, state, viewerId]);

  const mySoulCounts = getSoulCounts(me as PlayerState);
  const oppSoulCounts = getSoulCounts(opp as PlayerState);
  const myTotalSoul = getTotalSoulCount(me as PlayerState);
  const oppTotalSoul = getTotalSoulCount(opp as PlayerState);
  const myColorlessInSoul = me.soulZone.length - myTotalSoul;
  const oppColorlessInSoul = opp.soulZone.length - oppTotalSoul;

  const oppHandCount = 'handCount' in opp ? opp.handCount : opp.hand.length;
  const oppDeckCount = 'deckCount' in opp ? opp.deckCount : opp.deck.length;
  const myDeckCount = 'deckCount' in me ? me.deckCount : me.deck.length;

  const toggleMulliganCard = (id: string) => {
    soundEngine.playSe('select');
    setMulliganSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleConfirmMulligan = () => {
    soundEngine.playSe('select');
    onAction({
      type: 'MULLIGAN',
      playerId: viewerId,
      returnInstanceIds: mulliganSelected,
    });
    setMulliganSelected([]);
  };

  const handlePlaySelected = (useOverflow = false) => {
    if (!selectedHandCard || !selectedHandDef) return;
    onAction({
      type: 'PLAY_CARD',
      playerId: viewerId,
      handInstanceId: selectedHandCard.instanceId,
      useOverflow,
    });
    setSelectedHandId(null);
    setSelectedAttackerId(null);
  };

  const handleSoulChargeSelected = () => {
    if (!selectedHandCard) return;
    onAction({
      type: 'SOUL_CHARGE',
      playerId: viewerId,
      handInstanceId: selectedHandCard.instanceId,
    });
    setSelectedHandId(null);
    setSelectedAttackerId(null);
  };

  const handleClickUnit = (ownerId: PlayerId, unitId: string) => {
    // 1. If selectUnit prompt for me
    if (isMyPrompt && prompt?.type === 'selectUnit') {
      if (prompt.candidateUnitIds.includes(unitId)) {
        onAction({ type: 'RESPOND_SELECT_UNIT', playerId: viewerId, unitId });
      }
      return;
    }

    // 2. If attacking mode & clicked enemy tapped unit
    if (activeAttacker && ownerId === oppId) {
      const targetUnit = opp.battlefield.find((u) => u.instanceId === unitId);
      if (targetUnit && targetUnit.tapped) {
        onAction({
          type: 'ATTACK',
          playerId: viewerId,
          attackerInstanceId: activeAttacker.instanceId,
          target: { kind: 'unit', unitId },
        });
        setSelectedAttackerId(null);
      }
      return;
    }

    // 3. Clicking own unit selects/deselects attacker
    if (ownerId === viewerId && isMyTurn && !prompt) {
      const unit = me.battlefield.find((u) => u.instanceId === unitId);
      if (unit && canUnitAttack(state, viewerId, unit)) {
        soundEngine.playSe('select');
        setSelectedHandId(null);
        setSelectedAttackerId((prev) => (prev === unitId ? null : unitId));
      }
    }
  };

  const handleAttackOpponentPlayer = () => {
    if (!activeAttacker) return;
    onAction({
      type: 'ATTACK',
      playerId: viewerId,
      attackerInstanceId: activeAttacker.instanceId,
      target: { kind: 'player' },
    });
    setSelectedAttackerId(null);
  };

  const renderSoulBadges = (counts: Record<string, number>) => {
    const activeColors = BASE_COLORS.filter((c) => counts[c] > 0);
    if (activeColors.length === 0) {
      return <span style={{ color: '#64748b', fontSize: 11 }}>なし</span>;
    }
    return (
      <span className="soul-summary-badges">
        {activeColors.map((c) => (
          <span
            key={c}
            className="soul-pip"
            style={{ borderColor: COLOR_META[c].hex }}
          >
            <span className="soul-dot" style={{ background: COLOR_META[c].hex }} />
            {COLOR_META[c].jpColor}
            {counts[c]}
          </span>
        ))}
      </span>
    );
  };

  const inspectedCard = hoveredCard ?? selectedHandDef;

  return (
    <div className="battle-shell">
      {/* LEFT MAIN ARENA */}
      <div className="battle-main">
        {/* Top bar: Turn info & Surrender */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              className="font-display"
              style={{
                padding: '4px 10px',
                borderRadius: 8,
                background: 'rgba(56,189,248,0.16)',
                border: '1px solid rgba(56,189,248,0.45)',
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              TURN {state.turnNumber}
            </span>
            <span style={{ fontSize: 13, fontWeight: 800 }}>
              {state.phase === 'mulligan'
                ? 'マリガンフェイズ'
                : isMyTurn
                ? '🔵 あなたのターン'
                : `🔴 ${opp.name} のターン`}
            </span>
            {state.phase === 'main' && (
              <span
                className={`play-count-pill ${state.cardsPlayedThisTurn >= 5 ? 'of-ready' : ''}`}
                title="このターンにターンプレイヤーが手札からプレイしたカード枚数（5枚以上でOF発動条件達成）"
              >
                <Zap size={13} />
                このターンのプレイ枚数: {state.cardsPlayedThisTurn}枚
              </span>
            )}
            {errorToast && (
              <span
                style={{
                  fontSize: 12,
                  color: '#fda4af',
                  background: 'rgba(225,29,72,0.2)',
                  padding: '3px 10px',
                  borderRadius: 7,
                  border: '1px solid rgba(244,63,94,0.5)',
                }}
              >
                ⚠ {errorToast}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn-sm"
              onClick={() => {
                if (state.phase === 'gameover') {
                  onExit();
                } else if (window.confirm('降参して対戦を終了しますか？')) {
                  onAction({ type: 'SURRENDER', playerId: viewerId });
                }
              }}
            >
              <Flag size={13} />
              {state.phase === 'gameover' ? '戻る' : '降参'}
            </button>
          </div>
        </div>

        {/* PVP CONNECTION / RECONNECT BANNER */}
        {connectionBanner && (
          <div
            className="prompt-banner"
            style={{
              background:
                connectionBanner.tone === 'warn'
                  ? 'rgba(245, 158, 11, 0.2)'
                  : 'rgba(56, 189, 248, 0.16)',
              borderColor:
                connectionBanner.tone === 'warn'
                  ? 'rgba(251, 191, 36, 0.65)'
                  : 'rgba(56, 189, 248, 0.5)',
            }}
          >
            <span>🔌 {connectionBanner.text}</span>
            {connectionBanner.onReconnect && (
              <button className="btn btn-sm btn-gold" onClick={connectionBanner.onReconnect}>
                <RefreshCw size={13} /> 再接続
              </button>
            )}
          </div>
        )}

        {/* OPPONENT HUD */}
        <div
          className={`player-hud ${
            state.phase === 'main' && state.activePlayer === oppId ? 'active-turn' : ''
          } ${activeAttacker ? 'attack-target-player' : ''}`}
          onClick={activeAttacker ? handleAttackOpponentPlayer : undefined}
          title={activeAttacker ? 'クリックして相手プレイヤーへダイレクトアタック！' : undefined}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="life-badge">
              <Heart size={16} fill="#f43f5e" color="#fda4af" />
              {opp.life}
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 14 }}>
                {opp.name}
                {activeAttacker && (
                  <span style={{ marginLeft: 8, color: '#fda4af', fontSize: 12 }}>
                    ⚔️ クリックして直接攻撃！
                  </span>
                )}
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                手札 {oppHandCount}枚 ／ 山札 {oppDeckCount}枚
              </div>
            </div>
          </div>

          <div className="zone-pills">
            <button
              className="zone-btn"
              onClick={(e) => {
                e.stopPropagation();
                setInspectZone({
                  title: `${opp.name} のソウルゾーン (有効ソウル ${oppTotalSoul} / 全${opp.soulZone.length}枚)`,
                  cards: opp.soulZone,
                });
              }}
            >
              <Sparkles size={13} color="#38bdf8" />
              ソウル ({oppTotalSoul}) {renderSoulBadges(oppSoulCounts)}
              {oppColorlessInSoul > 0 && (
                <span className="colorless-pip">無色{oppColorlessInSoul}(加算なし)</span>
              )}
            </button>
            <button
              className="zone-btn"
              onClick={(e) => {
                e.stopPropagation();
                setInspectZone({
                  title: `${opp.name} の墓地 (${opp.graveyard.length}枚)`,
                  cards: opp.graveyard,
                });
              }}
            >
              <Skull size={13} color="#c084fc" />
              墓地 ({opp.graveyard.length})
            </button>
          </div>
        </div>

        {/* OPPONENT BATTLEFIELD & FIELDS */}
        <div className="arena-side">
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <div style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 800, marginBottom: 2 }}>
              相手のバトル場（ユニット {opp.battlefield.length}/{state.rules.maxBattlefieldUnits}）
            </div>
            <div className="unit-lane">
              {opp.battlefield.length === 0 ? (
                <div style={{ color: '#475569', fontSize: 12, margin: 'auto' }}>
                  相手のバトル場にユニットなし（最大{state.rules.maxBattlefieldUnits}体）
                </div>
              ) : (
                opp.battlefield.map((u) => {
                  const def = getCardDef(u.cardId);
                  const effPow = getUnitEffectivePower(state, oppId, u);
                  const effKw = getUnitKeywords(state, oppId, u);
                  const isSelectTarget =
                    isMyPrompt &&
                    prompt?.type === 'selectUnit' &&
                    prompt.candidateUnitIds.includes(u.instanceId);
                  const isAttackTarget = Boolean(activeAttacker && u.tapped);
                  return (
                    <CardView
                      key={u.instanceId}
                      card={def}
                      unit={u}
                      effectivePower={effPow}
                      effectiveKeywords={effKw}
                      size="compact"
                      targetable={isSelectTarget || isAttackTarget}
                      onClick={
                        isSelectTarget || isAttackTarget
                          ? () => handleClickUnit(oppId, u.instanceId)
                          : undefined
                      }
                      onMouseEnter={() => setHoveredCard(def)}
                    />
                  );
                })
              )}
            </div>
          </div>
          <div className="field-lane">
            <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 800 }}>
              バトル場フィールド ({opp.fieldZone.length}/{state.rules.maxFieldCards})
            </div>
            {opp.fieldZone.length === 0 && (
              <div style={{ fontSize: 10, color: '#475569' }}>なし</div>
            )}
            {opp.fieldZone.map((f) => {
              const def = getCardDef(f.cardId);
              return (
                <div
                  key={f.instanceId}
                  className="field-chip"
                  style={{ background: COLOR_META[def.color].bgGrad }}
                  onMouseEnter={() => setHoveredCard(def)}
                  title={def.text}
                >
                  <div>{def.name}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* SHARED 5-0-5 MEMORY GAUGE */}
        <MemoryGauge
          activeMemory={state.memory}
          activePlayer={state.activePlayer}
          viewerId={viewerId}
          previewCard={memoryPreviewCard}
          previewEffectiveCost={memoryPreviewEffectiveCost}
        />

        {/* INTERACTIVE BANNERS (Targeting / Attacking / Waiting for Opp Prompt) */}
        {activeAttacker && (
          <div className="prompt-banner">
            <span>
              <Swords size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              「{getCardDef(activeAttacker.cardId).name}」で攻撃宣言：相手プレイヤー または
              タップ状態の相手ユニットを選択してください
            </span>
            <button
              className="btn btn-sm"
              onClick={() => setSelectedAttackerId(null)}
            >
              <X size={13} /> キャンセル
            </button>
          </div>
        )}

        {isMyPrompt && prompt?.type === 'selectUnit' && (
          <div className="prompt-banner">
            <span>🎯 {prompt.message}</span>
            {prompt.optional && (
              <button
                className="btn btn-sm"
                onClick={() =>
                  onAction({
                    type: 'RESPOND_SELECT_UNIT',
                    playerId: viewerId,
                    unitId: null,
                  })
                }
              >
                選択せずスキップ
              </button>
            )}
          </div>
        )}

        {prompt !== null && !isMyPrompt && (
          <div
            className="prompt-banner"
            style={{
              background: 'rgba(56, 189, 248, 0.14)',
              borderColor: 'rgba(56, 189, 248, 0.45)',
            }}
          >
            <span>
              ⏳ {opp.name} が
              {prompt.type === 'blocker' ? 'ブロッカーの使用' : 'カード効果の対象'}
              を選択しています...
            </span>
          </div>
        )}

        {/* MY BATTLEFIELD & FIELDS */}
        <div className="arena-side">
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <div style={{ fontSize: 10.5, color: '#7dd3fc', fontWeight: 800, marginBottom: 2 }}>
              自分のバトル場（ユニット {me.battlefield.length}/{state.rules.maxBattlefieldUnits}）
            </div>
            <div className="unit-lane">
              {me.battlefield.length === 0 ? (
                <div style={{ color: '#475569', fontSize: 12, margin: 'auto' }}>
                  自分のバトル場にユニットなし（手札からプレイしよう / 最大{state.rules.maxBattlefieldUnits}体）
                </div>
              ) : (
                me.battlefield.map((u) => {
                  const def = getCardDef(u.cardId);
                  const effPow = getUnitEffectivePower(state, viewerId, u);
                  const effKw = getUnitKeywords(state, viewerId, u);
                  const canAtk = canUnitAttack(state, viewerId, u);
                  const isSelectTarget =
                    isMyPrompt &&
                    prompt?.type === 'selectUnit' &&
                    prompt.candidateUnitIds.includes(u.instanceId);
                  const isBlockerOpt =
                    isMyPrompt &&
                    prompt?.type === 'blocker' &&
                    prompt.blockerCandidateIds.includes(u.instanceId);

                  return (
                    <CardView
                      key={u.instanceId}
                      card={def}
                      unit={u}
                      effectivePower={effPow}
                      effectiveKeywords={effKw}
                      size="compact"
                      playable={canAtk && !prompt}
                      selected={activeAttacker?.instanceId === u.instanceId}
                      targetable={isSelectTarget}
                      blockerHighlight={isBlockerOpt}
                      onClick={
                        isSelectTarget || canAtk
                          ? () => handleClickUnit(viewerId, u.instanceId)
                          : undefined
                      }
                      onMouseEnter={() => setHoveredCard(def)}
                    />
                  );
                })
              )}
            </div>
          </div>
          <div className="field-lane">
            <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 800 }}>
              バトル場フィールド ({me.fieldZone.length}/{state.rules.maxFieldCards})
            </div>
            {me.fieldZone.length === 0 && (
              <div style={{ fontSize: 10, color: '#475569' }}>なし</div>
            )}
            {me.fieldZone.map((f) => {
              const def = getCardDef(f.cardId);
              return (
                <div
                  key={f.instanceId}
                  className="field-chip"
                  style={{ background: COLOR_META[def.color].bgGrad }}
                  onMouseEnter={() => setHoveredCard(def)}
                  title={def.text}
                >
                  <div>{def.name}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* MY HUD & TURN CONTROLS */}
        <div className={`player-hud ${isMyTurn ? 'active-turn' : ''}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="life-badge">
              <Heart size={16} fill="#f43f5e" color="#fda4af" />
              {me.life}
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 14 }}>{me.name}（あなた）</div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                手札 {me.hand.length}枚 ／ 山札 {myDeckCount}枚 ／ ソウルチャージ:{' '}
                <strong style={{ color: state.soulChargedThisTurn ? '#64748b' : '#34d399' }}>
                  {state.soulChargedThisTurn ? '済' : '可 (1ターン1回)'}
                </strong>
              </div>
            </div>
          </div>

          <div className="zone-pills">
            <button
              className="zone-btn"
              onClick={() =>
                setInspectZone({
                  title: `あなたのソウルゾーン (有効ソウル ${myTotalSoul} / 全${me.soulZone.length}枚)`,
                  cards: me.soulZone,
                })
              }
            >
              <Sparkles size={13} color="#38bdf8" />
              ソウル ({myTotalSoul}) {renderSoulBadges(mySoulCounts)}
              {myColorlessInSoul > 0 && (
                <span className="colorless-pip">無色{myColorlessInSoul}(加算なし)</span>
              )}
            </button>
            <button
              className="zone-btn"
              onClick={() =>
                setInspectZone({
                  title: `あなたの墓地 (${me.graveyard.length}枚)`,
                  cards: me.graveyard,
                })
              }
            >
              <Skull size={13} color="#c084fc" />
              墓地 ({me.graveyard.length})
            </button>

            <button
              className="btn btn-gold btn-sm"
              disabled={!isMyTurn || prompt !== null || state.memory < 0}
              onClick={() => {
                setSelectedHandId(null);
                setSelectedAttackerId(null);
                onAction({ type: 'END_TURN', playerId: viewerId });
              }}
              title="手動パス：相手の開始メモリーを2にしてターン終了します"
            >
              ターン終了 (パス → 相手メモリー2)
            </button>
          </div>
        </div>

        {/* MY HAND TRAY */}
        <div className="hand-tray">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              minHeight: 34,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 800, color: '#cbd5e1' }}>
              あなたの手札 ({me.hand.length}枚)
              {!selectedHandCard && isMyTurn && !prompt && (
                <span style={{ marginLeft: 10, fontWeight: 500, color: '#94a3b8' }}>
                  カードをクリックしてプレイまたはソウルチャージ
                </span>
              )}
            </div>

            {selectedHandCard && selectedHandDef && isMyTurn && !prompt && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: '#fde68a' }}>
                  選択中: 「{selectedHandDef.name}」
                </span>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={!selectedPlayCheck.ok}
                  onClick={() => handlePlaySelected(false)}
                  title={selectedPlayCheck.reason}
                >
                  <Flame size={13} /> プレイ (コスト{selectedEffectiveCost}
                  {selectedEffectiveCost !== selectedHandDef.cost
                    ? ` ← ${selectedHandDef.cost}`
                    : ''}
                  )
                </button>
                {selectedHandDef.overflow && (
                  <button
                    className={`btn btn-sm ${selectedOverflowCheck.ok ? 'btn-overflow' : ''}`}
                    disabled={!selectedOverflowCheck.ok}
                    onClick={() => handlePlaySelected(true)}
                    title={
                      selectedOverflowCheck.ok
                        ? 'オーバーフロー(OF)：コスト0・ソウル条件無視でバトル場に登場させます！'
                        : selectedOverflowCheck.reason
                    }
                  >
                    <Zap size={13} /> OF発動 (コスト0・ソウル無視)
                    {!selectedOverflowCheck.ok &&
                      ` [${state.cardsPlayedThisTurn}/${selectedHandDef.overflow.count}]`}
                  </button>
                )}
                <button
                  className="btn btn-emerald btn-sm"
                  disabled={!canSoulCharge(state, viewerId)}
                  onClick={handleSoulChargeSelected}
                  title={
                    selectedHandDef.color === 'rainbow'
                      ? '注意：無色カードはソウルゾーンに置いてもソウルがたまりません'
                      : undefined
                  }
                >
                  <Sparkles size={13} /> ソウルチャージ (+1ドロー)
                </button>
                {!selectedPlayCheck.ok && !selectedOverflowCheck.ok && selectedPlayCheck.reason && (
                  <span style={{ fontSize: 11, color: '#fda4af' }}>
                    ({selectedPlayCheck.reason})
                  </span>
                )}
                <button
                  className="btn btn-sm"
                  onClick={() => setSelectedHandId(null)}
                >
                  解除
                </button>
              </div>
            )}
          </div>

          <div className="hand-cards">
            {me.hand.length === 0 ? (
              <div style={{ color: '#64748b', fontSize: 12, padding: 14 }}>手札がありません</div>
            ) : (
              me.hand.map((cardInst) => {
                const def = getCardDef(cardInst.cardId);
                const effCost = getEffectivePlayCost(state, viewerId, def);
                const playCheck = canPlayCard(state, viewerId, cardInst.instanceId);
                const ofCheck = canPlayCardViaOverflow(state, viewerId, cardInst.instanceId);
                const isSelected = selectedHandId === cardInst.instanceId;
                return (
                  <CardView
                    key={cardInst.instanceId}
                    card={def}
                    effectiveCost={effCost}
                    playable={playCheck.ok || ofCheck.ok}
                    selected={isSelected}
                    onClick={() => {
                      if (!isMyTurn || prompt) return;
                      soundEngine.playSe('select');
                      setSelectedAttackerId(null);
                      setSelectedHandId((prev) =>
                        prev === cardInst.instanceId ? null : cardInst.instanceId
                      );
                    }}
                    onMouseEnter={() => setHoveredCard(def)}
                  />
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* RIGHT SIDEBAR: CARD INSPECTOR & BATTLE LOG */}
      <div className="battle-sidebar">
        <div className="glass-panel inspector-box">
          <div
            style={{
              fontSize: 11,
              fontWeight: 800,
              color: '#94a3b8',
              marginBottom: 8,
              display: 'flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <Eye size={13} /> カード詳細プレビュー
          </div>
          {inspectedCard ? (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    color: COLOR_META[inspectedCard.color].hex,
                  }}
                >
                  {inspectedCard.cardClass} / {COLOR_META[inspectedCard.color].label}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span className="card-type-pill">{CARD_TYPE_LABEL[inspectedCard.type]}</span>
                  <span className={`rarity-badge rarity-${inspectedCard.rarity}`}>
                    {inspectedCard.rarity}
                  </span>
                </div>
              </div>
              <div style={{ fontSize: 16, fontWeight: 900, marginTop: 4 }}>
                {inspectedCard.name}
              </div>
              {(() => {
                const inspectedEffCost = getEffectivePlayCost(state, viewerId, inspectedCard);
                const hasDiscount = inspectedEffCost < inspectedCard.cost;
                const hasTax = inspectedEffCost > inspectedCard.cost;
                return (
                  <div
                    style={{
                      display: 'flex',
                      gap: 10,
                      marginTop: 6,
                      fontSize: 12,
                      color: '#cbd5e1',
                      fontWeight: 700,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>
                      コスト: {inspectedCard.cost}
                      {hasDiscount && (
                        <strong style={{ color: '#34d399', marginLeft: 5 }}>
                          (現在 {inspectedEffCost})
                        </strong>
                      )}
                      {hasTax && (
                        <strong style={{ color: '#fda4af', marginLeft: 5 }}>
                          (現在 {inspectedEffCost} ↑)
                        </strong>
                      )}
                    </span>
                    {inspectedCard.type === 'unit' && <span>基本パワー: {inspectedCard.power}</span>}
                  </div>
                );
              })()}
              {inspectedCard.keywords.length > 0 && (
                <div className="keyword-chips" style={{ marginTop: 6 }}>
                  {inspectedCard.keywords.map((kw) => (
                    <span
                      key={kw}
                      className={`keyword-chip ${
                        kw === '速攻' ? 'haste' : kw === 'オーバーフロー' ? 'overflow' : ''
                      }`}
                    >
                      {kw === 'ブロッカー' ? '🛡ブロッカー' : kw === '速攻' ? '⚡速攻' : '✦オーバーフロー'}
                    </span>
                  ))}
                </div>
              )}
              {(() => {
                const req = getEffectiveSoulReq(inspectedCard);
                const cols = BASE_COLORS.filter((c) => (req[c] ?? 0) > 0);
                return (
                  <>
                    {cols.length > 0 && (
                      <div style={{ marginTop: 6, display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{ fontSize: 11, color: '#94a3b8' }}>必要ソウル:</span>
                        {cols.map((c) => (
                          <span key={c} className="soul-pip" style={{ borderColor: COLOR_META[c].hex }}>
                            <span className="soul-dot" style={{ background: COLOR_META[c].hex }} />
                            {COLOR_META[c].label} {req[c]}
                          </span>
                        ))}
                      </div>
                    )}
                    {inspectedCard.color === 'rainbow' && (
                      <div style={{ marginTop: 6, fontSize: 11, color: '#fde68a', fontWeight: 700 }}>
                        ※ 無色カード：ソウルゾーンに置いてもソウルはたまりません
                      </div>
                    )}
                    {inspectedCard.overflow && (
                      <div style={{ marginTop: 6, fontSize: 11, color: '#7dd3fc', fontWeight: 700 }}>
                        ✦ オーバーフロー(OF)：条件達成時、コスト0・ソウル条件無視でバトル場に登場可能
                      </div>
                    )}
                  </>
                );
              })()}
              <div
                style={{
                  marginTop: 8,
                  padding: 8,
                  borderRadius: 8,
                  background: 'rgba(5, 8, 18, 0.7)',
                  border: '1px solid rgba(148,163,184,0.2)',
                  fontSize: 12,
                  lineHeight: 1.5,
                }}
              >
                {inspectedCard.text}
              </div>
              {inspectedCard.flavor && (
                <div
                  style={{
                    marginTop: 6,
                    fontSize: 11,
                    fontStyle: 'italic',
                    color: '#94a3b8',
                  }}
                >
                  “{inspectedCard.flavor}”
                </div>
              )}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: '#64748b', paddingTop: 20 }}>
              カードやバトルログ内のカード名にカーソルを合わせる（またはクリックする）と詳細な能力が表示されます。
            </div>
          )}
        </div>

        <div className="glass-panel log-box">
          <div
            style={{
              fontSize: 11,
              fontWeight: 800,
              color: '#94a3b8',
              marginBottom: 4,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
            }}
          >
            <span>
              <Layers size={12} style={{ verticalAlign: 'middle', marginRight: 5 }} />
              バトルログ
            </span>
            <span style={{ fontSize: 9.5, fontWeight: 600, color: '#64748b' }}>
              カード名ホバー/クリックで詳細
            </span>
          </div>
          {[...state.logs].reverse().map((log) => {
            const segments = parseLogTextWithCards(log.text);
            const fallbackCard = log.cardId ? CARD_MAP[log.cardId] : undefined;
            const hasInlineCard = segments.some((seg) => Boolean(seg.card));
            return (
              <div
                key={log.id}
                className={`log-entry kind-${log.kind} ${fallbackCard ? 'has-card-ref' : ''}`}
                onMouseEnter={() => {
                  if (fallbackCard && !hasInlineCard) {
                    setHoveredCard(fallbackCard);
                  }
                }}
                onClick={() => {
                  if (fallbackCard && !hasInlineCard) {
                    setHoveredCard(fallbackCard);
                  }
                }}
                title={
                  fallbackCard && !hasInlineCard
                    ? `関連カード「${fallbackCard.name}」の詳細を表示`
                    : undefined
                }
              >
                {log.turn > 0 && (
                  <span style={{ color: '#64748b', marginRight: 5 }}>[T{log.turn}]</span>
                )}
                {segments.map((seg, idx) =>
                  seg.card ? (
                    <span
                      key={idx}
                      role="button"
                      tabIndex={0}
                      className="log-card-mention"
                      style={{
                        borderBottomColor: COLOR_META[seg.card.color].hex,
                        color:
                          seg.card.color === 'white'
                            ? '#f8fafc'
                            : seg.card.color === 'rainbow'
                            ? '#fde047'
                            : '#f1f5f9',
                        backgroundColor: `${COLOR_META[seg.card.color].hex}22`,
                      }}
                      onMouseEnter={() => setHoveredCard(seg.card!)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setHoveredCard(seg.card!);
                        soundEngine.playSe('select');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setHoveredCard(seg.card!);
                        }
                      }}
                      title={`「${seg.card.name}」の詳細をプレビュー`}
                    >
                      {seg.text}
                    </span>
                  ) : (
                    <React.Fragment key={idx}>{seg.text}</React.Fragment>
                  )
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ================= NON-BLOCKING ANIMATION OVERLAYS ================= */}

      {/* A. CENTER CARD PLAY CUT-IN OVERLAY */}
      {playCutIn && (
        <div
          key={playCutIn.key}
          className={`play-cutin-overlay ${playCutIn.viaOverflow ? 'is-overflow' : ''}`}
          aria-hidden="true"
        >
          <div
            className="play-cutin-stage"
            style={
              {
                '--cutin-color': COLOR_META[playCutIn.card.color].hex,
                '--cutin-glow': COLOR_META[playCutIn.card.color].glow,
              } as React.CSSProperties
            }
          >
            <div className="play-cutin-aura" />
            <div className={`play-cutin-label ${playCutIn.isMe ? 'mine' : 'opp'}`}>
              {playCutIn.isMe ? '🔵 あなたのプレイ' : `🔴 相手のプレイ（${playCutIn.playerName}）`}
            </div>
            {playCutIn.viaOverflow && (
              <div className="play-cutin-of-badge font-display">
                ⚡ OVERFLOW ACTIVATED!
              </div>
            )}
            <div className="play-cutin-card-frame">
              <CardView card={playCutIn.card} />
            </div>
          </div>
        </div>
      )}

      {/* B. TURN CHANGE BANNER OVERLAY */}
      {turnBanner && (
        <div
          key={turnBanner.key}
          className="turn-banner-overlay"
          aria-hidden="true"
        >
          <div className={`turn-banner-bar ${turnBanner.isMyTurn ? 'your-turn' : 'opp-turn'}`}>
            <div className="turn-banner-title font-display">
              {turnBanner.isMyTurn ? 'YOUR TURN' : 'OPPONENT TURN'} — TURN {turnBanner.turnNumber}
            </div>
            <div className="turn-banner-sub">
              {turnBanner.isMyTurn
                ? `${turnBanner.activePlayerName}（あなた）のターン`
                : `${turnBanner.activePlayerName} のターン`}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODALS ================= */}

      {/* 1. MULLIGAN MODAL */}
      {state.phase === 'mulligan' && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h2 style={{ margin: '0 0 6px', fontSize: 20 }}>
              🔄 マリガン選択（初期手札5枚）
            </h2>
            {me.mulliganDone ? (
              <div style={{ padding: '24px 0', textAlign: 'center', color: '#7dd3fc' }}>
                <p style={{ fontSize: 15, fontWeight: 800 }}>
                  マリガン完了！ 相手のマリガン完了を待っています...
                </p>
              </div>
            ) : (
              <>
                <p style={{ margin: '0 0 14px', fontSize: 13, color: '#94a3b8' }}>
                  山札に戻して引き直したいカードを好きな枚数（0〜5枚）クリックで選択してください。
                  <br />
                  先攻：<strong>{state.players[state.firstPlayer].name}</strong>（1ターン目ドローなし・メモリー0開始）
                </p>
                <div
                  style={{
                    display: 'flex',
                    gap: 10,
                    flexWrap: 'wrap',
                    justifyContent: 'center',
                    marginBottom: 18,
                  }}
                >
                  {me.hand.map((c) => {
                    const def = getCardDef(c.cardId);
                    const isMarked = mulliganSelected.includes(c.instanceId);
                    return (
                      <div key={c.instanceId} style={{ textAlign: 'center' }}>
                        <CardView
                          card={def}
                          selected={isMarked}
                          onClick={() => toggleMulliganCard(c.instanceId)}
                        />
                        <div
                          style={{
                            marginTop: 5,
                            fontSize: 11,
                            fontWeight: 800,
                            color: isMarked ? '#fbbf24' : '#64748b',
                          }}
                        >
                          {isMarked ? '✓ 戻して引き直す' : 'キープ'}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
                  <button className="btn btn-primary" onClick={handleConfirmMulligan}>
                    <Check size={15} />
                    {mulliganSelected.length === 0
                      ? 'このままキープして対戦開始'
                      : `${mulliganSelected.length}枚入れ替えて対戦開始`}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* 2. BLOCKER INTERCEPTION MODAL */}
      {isMyPrompt && prompt?.type === 'blocker' && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h2 style={{ margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Shield color="#34d399" /> ブロッカー発動確認
            </h2>
            {(() => {
              const atkUnit = opp.battlefield.find((u) => u.instanceId === prompt.attackerId);
              const atkDef = atkUnit ? getCardDef(atkUnit.cardId) : null;
              const atkPow = atkUnit ? getUnitEffectivePower(state, oppId, atkUnit) : 0;
              return (
                <p style={{ fontSize: 13, color: '#cbd5e1', marginTop: 0 }}>
                  相手の <strong>「{atkDef?.name}」(パワー {atkPow})</strong> が
                  {prompt.originalTarget.kind === 'player'
                    ? 'あなたへのダイレクトアタック'
                    : 'あなたのタップ状態のユニットへの攻撃'}
                  を宣言しました！
                  <br />
                  アンタップ状態のブロッカーをタップして攻撃を肩代わりできます。
                </p>
              );
            })()}
            <div
              style={{
                display: 'flex',
                gap: 12,
                flexWrap: 'wrap',
                justifyContent: 'center',
                margin: '16px 0',
              }}
            >
              {prompt.blockerCandidateIds.map((uid) => {
                const u = me.battlefield.find((b) => b.instanceId === uid);
                if (!u) return null;
                const def = getCardDef(u.cardId);
                return (
                  <CardView
                    key={uid}
                    card={def}
                    unit={u}
                    effectivePower={getUnitEffectivePower(state, viewerId, u)}
                    effectiveKeywords={getUnitKeywords(state, viewerId, u)}
                    blockerHighlight
                    onClick={() =>
                      onAction({
                        type: 'RESPOND_BLOCKER',
                        playerId: viewerId,
                        blockerUnitId: uid,
                      })
                    }
                  />
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <button
                className="btn btn-danger"
                onClick={() =>
                  onAction({
                    type: 'RESPOND_BLOCKER',
                    playerId: viewerId,
                    blockerUnitId: null,
                  })
                }
              >
                ブロックしない
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. SELECT HAND CARD MODAL (Soul charge from hand / Cheat play) */}
      {isMyPrompt && prompt?.type === 'selectHandCard' && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h2 style={{ margin: '0 0 10px', fontSize: 18 }}>✨ {prompt.message}</h2>
            <div
              style={{
                display: 'flex',
                gap: 10,
                flexWrap: 'wrap',
                justifyContent: 'center',
                margin: '14px 0',
              }}
            >
              {prompt.candidateInstanceIds.map((cid) => {
                const c = me.hand.find((h) => h.instanceId === cid);
                if (!c) return null;
                return (
                  <CardView
                    key={cid}
                    card={getCardDef(c.cardId)}
                    playable
                    onClick={() =>
                      onAction({
                        type: 'RESPOND_SELECT_HAND',
                        playerId: viewerId,
                        instanceId: cid,
                      })
                    }
                  />
                );
              })}
            </div>
            {prompt.optional && (
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <button
                  className="btn"
                  onClick={() =>
                    onAction({
                      type: 'RESPOND_SELECT_HAND',
                      playerId: viewerId,
                      instanceId: null,
                    })
                  }
                >
                  選ばずにスキップ
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. SELECT GRAVEYARD CARD MODAL (Single revive or Inferno Sign multi-select!) */}
      {isMyPrompt && prompt?.type === 'selectGraveCard' && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>💀 {prompt.message}</h2>
            <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 0 }}>
              選択中: {graveSelected.length} / 最大 {prompt.maxSelect}枚
            </p>
            <div
              style={{
                display: 'flex',
                gap: 10,
                flexWrap: 'wrap',
                justifyContent: 'center',
                margin: '14px 0',
              }}
            >
              {prompt.candidateInstanceIds.map((cid) => {
                const c = me.graveyard.find((g) => g.instanceId === cid);
                if (!c) return null;
                const isSel = graveSelected.includes(cid);
                return (
                  <CardView
                    key={cid}
                    card={getCardDef(c.cardId)}
                    selected={isSel}
                    playable={!isSel && graveSelected.length < prompt.maxSelect}
                    onClick={() => {
                      if (prompt.maxSelect === 1) {
                        setGraveSelected([cid]);
                      } else {
                        setGraveSelected((prev) =>
                          prev.includes(cid)
                            ? prev.filter((x) => x !== cid)
                            : prev.length < prompt.maxSelect
                            ? [...prev, cid]
                            : prev
                        );
                      }
                    }}
                  />
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
              {prompt.maxSelect > 1 && (
                <button
                  className="btn btn-gold"
                  onClick={() =>
                    setGraveSelected(prompt.candidateInstanceIds.slice(0, prompt.maxSelect))
                  }
                >
                  空き枠分すべて選択 ({prompt.maxSelect}体)
                </button>
              )}
              <button
                className="btn btn-primary"
                disabled={graveSelected.length === 0 && !prompt.optional}
                onClick={() => {
                  onAction({
                    type: 'RESPOND_SELECT_GRAVE',
                    playerId: viewerId,
                    instanceIds: graveSelected,
                  });
                  setGraveSelected([]);
                }}
              >
                <Check size={14} /> 決定 ({graveSelected.length}枚)
              </button>
              {prompt.optional && (
                <button
                  className="btn"
                  onClick={() => {
                    setGraveSelected([]);
                    onAction({
                      type: 'RESPOND_SELECT_GRAVE',
                      playerId: viewerId,
                      instanceIds: [],
                    });
                  }}
                >
                  スキップ
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 5. SELECT SOUL CARD MODAL (Green Soul-Zone Summon or Soul-to-Hand) */}
      {isMyPrompt && prompt?.type === 'selectSoulCard' && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>
              {prompt.effect.type === 'cheatPlayFromSoul' ? '🌿' : '✨'} {prompt.message}
            </h2>
            <p style={{ margin: '0 0 10px', fontSize: 12, color: '#94a3b8' }}>
              {prompt.effect.type === 'cheatPlayFromSoul'
                ? '選択したカードをソウルゾーンから取り除き、コストを支払わずバトル場に登場させます。'
                : '選択したカードをソウルゾーンから手札に戻します。'}
            </p>
            <div
              style={{
                display: 'flex',
                gap: 10,
                flexWrap: 'wrap',
                justifyContent: 'center',
                margin: '14px 0',
              }}
            >
              {prompt.candidateInstanceIds.map((cid) => {
                const c = me.soulZone.find((s) => s.instanceId === cid);
                if (!c) return null;
                const def = getCardDef(c.cardId);
                return (
                  <CardView
                    key={cid}
                    card={def}
                    playable
                    onMouseEnter={() => setHoveredCard(def)}
                    onClick={() =>
                      onAction({
                        type: 'RESPOND_SELECT_SOUL',
                        playerId: viewerId,
                        instanceId: cid,
                      })
                    }
                  />
                );
              })}
            </div>
            {prompt.optional && (
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <button
                  className="btn"
                  onClick={() =>
                    onAction({
                      type: 'RESPOND_SELECT_SOUL',
                      playerId: viewerId,
                      instanceId: null,
                    })
                  }
                >
                  選ばずにスキップ
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. ZONE INSPECTOR MODAL */}
      {inspectZone && (
        <div className="modal-backdrop" onClick={() => setInspectZone(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 14,
              }}
            >
              <h3 style={{ margin: 0 }}>{inspectZone.title}</h3>
              <button className="btn btn-sm" onClick={() => setInspectZone(null)}>
                <X size={14} /> 閉じる
              </button>
            </div>
            {inspectZone.cards.length === 0 ? (
              <p style={{ color: '#94a3b8', textAlign: 'center', padding: 20 }}>
                カードはありません。
              </p>
            ) : (
              <div
                style={{
                  display: 'flex',
                  gap: 10,
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                }}
              >
                {inspectZone.cards.map((c) => (
                  <CardView key={c.instanceId} card={getCardDef(c.cardId)} size="compact" />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 7. GAMEOVER RESULT MODAL */}
      {state.phase === 'gameover' && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 480, textAlign: 'center' }}>
            <div style={{ fontSize: 48, marginBottom: 6 }}>
              {state.winner === viewerId ? '🏆' : '💀'}
            </div>
            <h1
              className="font-display"
              style={{
                margin: '0 0 8px',
                fontSize: 32,
                color: state.winner === viewerId ? '#fde047' : '#fb7185',
              }}
            >
              {state.winner === viewerId ? 'VICTORY!' : 'DEFEAT'}
            </h1>
            <p style={{ fontSize: 14, color: '#cbd5e1', margin: '0 0 14px' }}>
              {state.winReason}
            </p>
            {mode === 'cpu' && state.winner === viewerId && rewardCoins && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 18px',
                  borderRadius: 999,
                  background: 'rgba(251, 191, 36, 0.2)',
                  border: '1px solid #facc15',
                  color: '#fef08a',
                  fontWeight: 900,
                  marginBottom: 18,
                }}
              >
                <Coins size={18} /> +{rewardCoins} コイン獲得！
              </div>
            )}
            {mode === 'pvp' && rematchRequestedByOpp && !rematchSentByMe && (
              <p style={{ color: '#38bdf8', fontWeight: 700, fontSize: 13 }}>
                相手が再戦を希望しています！
              </p>
            )}
            {mode === 'pvp' && rematchSentByMe && (
              <p style={{ color: '#94a3b8', fontSize: 13 }}>
                相手の再戦承認を待っています...
              </p>
            )}
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 10 }}>
              {onRematch && (
                <button
                  className="btn btn-primary"
                  disabled={mode === 'pvp' && rematchSentByMe}
                  onClick={onRematch}
                >
                  <RotateCcw size={15} />
                  {mode === 'pvp' ? '再戦を申し込む' : 'もう1戦する'}
                </button>
              )}
              <button className="btn" onClick={onExit}>
                ロビーに戻る
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
