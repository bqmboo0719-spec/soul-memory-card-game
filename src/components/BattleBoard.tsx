import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Coins,
  Eye,
  Flag,
  Flame,
  Heart,
  Layers,
  Maximize2,
  Minimize2,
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
  findOpponentAntiCheatMeta,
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
  PvpMatchMode,
  PvpPlayerRatingInfo,
  PvpRatingResult,
  UnitInstance,
} from '../../shared/types';
import { getRankTier, PVP_MODE_META, RANK_TIER_MAP } from '../../shared/rating';
import { getCardArt } from '../assets/cardArt';
import { BattleBgmVariant, soundEngine } from '../audio/sound';
import {
  ActionToastPayload,
  detectBattleFeedback,
} from './battleFeedback';
import { CardBack } from './CardBack';
import { CardView } from './CardView';
import { EnergyGaugeFeedback, MemoryGauge } from './MemoryGauge';
import { TutorialOverlay } from './TutorialOverlay';

export { computeCpuStepDelayMs, detectBattleFeedback } from './battleFeedback';

interface BattleBoardProps {
  state: GameState | ClientGameState;
  viewerId: PlayerId;
  mode: 'cpu' | 'pvp';
  isTutorial?: boolean;
  confirmTurnEnd?: boolean;
  bgmTrack?: BattleBgmVariant;
  rewardCoins?: number;
  eventBadge?: string;
  resultBanner?: string;
  exitLabel?: string;
  rematchRequestedByOpp?: boolean;
  rematchSentByMe?: boolean;
  pvpMatchMode?: PvpMatchMode;
  pvpPlayersInfo?: [PvpPlayerRatingInfo, PvpPlayerRatingInfo] | null;
  pvpRatingResult?: PvpRatingResult | null;
  errorToast?: string | null;
  connectionBanner?: {
    text: string;
    tone: 'warn' | 'info';
    onReconnect?: () => void;
  } | null;
  onAction: (action: GameAction) => void;
  onExit: () => void;
  onSkipTutorial?: () => void;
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

export interface TurnPassWarning {
  hasAttackableUnit: boolean;
  hasUnspentSoulCharge: boolean;
  attackableCount: number;
  message: string;
}

export function evaluateTurnPassWarning(
  state: GameState | ClientGameState,
  viewerId: PlayerId,
  trigger: 'endTurn' | 'playCard',
  confirmTurnEnd = true
): TurnPassWarning | null {
  if (!confirmTurnEnd) {
    return null;
  }
  if (state.phase !== 'main' || state.activePlayer !== viewerId || state.pendingPrompt !== null) {
    return null;
  }
  const me = state.players[viewerId];
  const attackableCount = me.battlefield.filter((u) => canUnitAttack(state, viewerId, u)).length;
  const hasAttackableUnit = attackableCount > 0;
  const minHandForSoulCharge = trigger === 'playCard' ? 2 : 1;
  const hasUnspentSoulCharge =
    canSoulCharge(state, viewerId) && me.hand.length >= minHandForSoulCharge;

  if (!hasAttackableUnit && !hasUnspentSoulCharge) return null;

  const message =
    hasAttackableUnit && hasUnspentSoulCharge
      ? '攻撃可能なユニットが存在し、まだソウルチャージを行っていませんが、相手にターンを渡してもよろしいですか？'
      : hasAttackableUnit
      ? '攻撃可能なユニットが存在しますが、相手にターンを渡してもよろしいですか？'
      : 'まだソウルチャージを行っていませんが、相手にターンを渡してもよろしいですか？';

  return {
    hasAttackableUnit,
    hasUnspentSoulCharge,
    attackableCount,
    message,
  };
}

export interface AntiCheatMetaWarning {
  category: 'deploy' | 'revive' | 'overflow';
  metaCardId: string;
  metaCardName: string;
  message: string;
}

export function evaluateAntiCheatMetaWarning(
  state: GameState | ClientGameState,
  viewerId: PlayerId,
  cardDef: CardDef,
  useOverflow: boolean
): AntiCheatMetaWarning | null {
  if (state.phase !== 'main' || state.activePlayer !== viewerId || state.pendingPrompt !== null) {
    return null;
  }
  const meta = findOpponentAntiCheatMeta(state, viewerId);
  if (!meta) return null;
  const metaCardName = getCardDef(meta.metaSourceCardId).name;

  if (useOverflow && cardDef.type === 'unit') {
    return {
      category: 'overflow',
      metaCardId: meta.metaSourceCardId,
      metaCardName,
      message: 'この効果で登場したカードは山札の下に送られますがよろしいですか？',
    };
  }

  for (const eff of cardDef.effects) {
    if (eff.type === 'reviveFromGrave') {
      const triggerOnEnter = eff.triggerOnEnter ?? !eff.allUpToBoardLimit;
      if (triggerOnEnter) {
        return {
          category: 'revive',
          metaCardId: meta.metaSourceCardId,
          metaCardName,
          message: 'この効果で蘇生したカードは山札の下に送られますがよろしいですか？',
        };
      }
      return {
        category: 'deploy',
        metaCardId: meta.metaSourceCardId,
        metaCardName,
        message: 'この効果でバトル場に出したカードは山札の下に送られますがよろしいですか？',
      };
    }
    if (
      (eff.type === 'cheatPlayFromSoul' && (eff.cardTypeFilter ?? 'unit') === 'unit') ||
      (eff.type === 'recruitFromDeck' && (eff.cardTypeFilter ?? 'unit') === 'unit')
    ) {
      return {
        category: 'deploy',
        metaCardId: meta.metaSourceCardId,
        metaCardName,
        message: 'この効果でバトル場に出したカードは山札の下に送られますがよろしいですか？',
      };
    }
  }

  return null;
}

type PendingPassConfirm =
  | { kind: 'endTurn'; turnPassWarning: TurnPassWarning; antiCheatWarning: null }
  | {
      kind: 'playCard';
      handInstanceId: string;
      cardName: string;
      useOverflow: boolean;
      turnPassWarning: TurnPassWarning | null;
      antiCheatWarning: AntiCheatMetaWarning | null;
    };

type ZoomedCardState =
  | { kind: 'unit'; ownerId: PlayerId; unitInstanceId: string; card: CardDef }
  | { kind: 'field'; ownerId: PlayerId; card: CardDef }
  | { kind: 'card'; card: CardDef };

export const BattleBoard: React.FC<BattleBoardProps> = ({
  state,
  viewerId,
  mode,
  isTutorial = false,
  confirmTurnEnd = true,
  bgmTrack = 'battle',
  rewardCoins,
  eventBadge,
  resultBanner,
  exitLabel,
  rematchRequestedByOpp,
  rematchSentByMe,
  pvpMatchMode,
  pvpPlayersInfo,
  pvpRatingResult,
  errorToast,
  connectionBanner,
  onAction,
  onExit,
  onSkipTutorial,
  onRematch,
}) => {
  const oppId = opponentOf(viewerId);
  const me = state.players[viewerId];
  const opp = state.players[oppId];

  const [tutorialIntroOpen, setTutorialIntroOpen] = useState<boolean>(
    Boolean(isTutorial && state.phase === 'mulligan' && !me.mulliganDone)
  );

  const [hoveredCard, setHoveredCard] = useState<CardDef | null>(null);
  const [hoveredUnitRef, setHoveredUnitRef] = useState<{
    ownerId: PlayerId;
    unitInstanceId: string;
  } | null>(null);
  const [selectedHandId, setSelectedHandId] = useState<string | null>(null);
  const [selectedAttackerId, setSelectedAttackerId] = useState<string | null>(null);
  const [mulliganSelected, setMulliganSelected] = useState<string[]>([]);
  const [graveSelected, setGraveSelected] = useState<string[]>([]);
  const [deckSelected, setDeckSelected] = useState<string[]>([]);
  const [inspectZone, setInspectZone] = useState<{
    title: string;
    cards: CardInstance[];
  } | null>(null);
  const [promptParked, setPromptParked] = useState(false);
  const [inspectZoneParked, setInspectZoneParked] = useState(false);
  const [confirmPassAction, setConfirmPassAction] = useState<PendingPassConfirm | null>(null);
  const [zoomedCard, setZoomedCard] = useState<ZoomedCardState | null>(null);
  const [playCutIn, setPlayCutIn] = useState<PlayCutInState | null>(null);
  const [turnBanner, setTurnBanner] = useState<TurnBannerState | null>(null);
  const [drawVfx, setDrawVfx] = useState<{
    me: { key: number; amount: number } | null;
    opp: { key: number; amount: number } | null;
  }>({ me: null, opp: null });
  const [soulVfx, setSoulVfx] = useState<{
    me: { key: number; amount: number } | null;
    opp: { key: number; amount: number } | null;
  }>({ me: null, opp: null });
  const [lifeVfx, setLifeVfx] = useState<{
    me: { key: number; kind: 'damage' | 'heal'; amount: number; heavy?: boolean } | null;
    opp: { key: number; kind: 'damage' | 'heal'; amount: number; heavy?: boolean } | null;
  }>({ me: null, opp: null });
  const [energyVfx, setEnergyVfx] = useState<EnergyGaugeFeedback | null>(null);
  const [clashVfx, setClashVfx] = useState<{
    me: { key: number; count: number } | null;
    opp: { key: number; count: number } | null;
  }>({ me: null, opp: null });
  const [actionToast, setActionToast] = useState<(ActionToastPayload & { key: number }) | null>(
    null
  );

  const cutInTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const turnDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const turnHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vfxTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const sfxTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const vfxSeqRef = useRef(0);
  const ignoreNextZoomBackdropClickRef = useRef(false);

  const scheduleVfxSlot = (slot: string, durationMs: number, onExpire: () => void) => {
    const existing = vfxTimersRef.current.get(slot);
    if (existing) clearTimeout(existing);
    const handle = setTimeout(() => {
      vfxTimersRef.current.delete(slot);
      onExpire();
    }, durationMs);
    vfxTimersRef.current.set(slot, handle);
  };

  const scheduleSfxCue = (delayMs: number, fn: () => void) => {
    if (delayMs <= 0) {
      fn();
      return;
    }
    const handle = setTimeout(() => {
      sfxTimersRef.current.delete(handle);
      fn();
    }, delayMs);
    sfxTimersRef.current.add(handle);
  };

  // Battle BGM lifecycle (standard battle track for CPU/PvP, dedicated tower track for Spiral Tower)
  useEffect(() => {
    if (state.phase === 'gameover') {
      soundEngine.stopBattleBgm();
    } else {
      soundEngine.startBattleBgm(bgmTrack);
    }
  }, [state.phase, bgmTrack]);

  useEffect(() => {
    return () => {
      soundEngine.stopBattleBgm();
      if (cutInTimerRef.current) clearTimeout(cutInTimerRef.current);
      if (turnDelayTimerRef.current) clearTimeout(turnDelayTimerRef.current);
      if (turnHideTimerRef.current) clearTimeout(turnHideTimerRef.current);
      for (const t of vfxTimersRef.current.values()) clearTimeout(t);
      vfxTimersRef.current.clear();
      for (const t of sfxTimersRef.current) clearTimeout(t);
      sfxTimersRef.current.clear();
    };
  }, []);

  // State-driven Sound Effects, Action VFX, Card Play Cut-In, and Turn Change Banner
  // (works reliably for local player, CPU, Tutorial, and Online PvP opponent actions)
  const prevStateRef = useRef<GameState | ClientGameState | null>(null);

  useEffect(() => {
    const prev = prevStateRef.current;
    prevStateRef.current = state;

    if (!prev) return;

    const delta = detectBattleFeedback(prev, state, viewerId);
    const nextKey = () => {
      vfxSeqRef.current += 1;
      return Date.now() + vfxSeqRef.current;
    };

    // 1. Trigger calm, readable, non-blocking Action VFX popups & pulses
    for (const d of delta.draws) {
      const k = nextKey();
      setDrawVfx((cur) => ({ ...cur, [d.side]: { key: k, amount: d.amount } }));
      scheduleVfxSlot(`draw:${d.side}`, 1250, () => {
        setDrawVfx((cur) => (cur[d.side]?.key === k ? { ...cur, [d.side]: null } : cur));
      });
    }

    for (const s of delta.soulCharges) {
      const k = nextKey();
      setSoulVfx((cur) => ({ ...cur, [s.side]: { key: k, amount: s.amount } }));
      scheduleVfxSlot(`soul:${s.side}`, 1250, () => {
        setSoulVfx((cur) => (cur[s.side]?.key === k ? { ...cur, [s.side]: null } : cur));
      });
    }

    for (const hit of delta.lifeDamages) {
      const k = nextKey();
      setLifeVfx((cur) => ({
        ...cur,
        [hit.side]: { key: k, kind: 'damage', amount: hit.amount, heavy: hit.heavy },
      }));
      scheduleVfxSlot(`life:${hit.side}`, hit.heavy ? 1450 : 1350, () => {
        setLifeVfx((cur) => (cur[hit.side]?.key === k ? { ...cur, [hit.side]: null } : cur));
      });
    }

    for (const heal of delta.lifeHeals) {
      const k = nextKey();
      setLifeVfx((cur) => ({
        ...cur,
        [heal.side]: { key: k, kind: 'heal', amount: heal.amount },
      }));
      scheduleVfxSlot(`life:${heal.side}`, 1350, () => {
        setLifeVfx((cur) => (cur[heal.side]?.key === k ? { ...cur, [heal.side]: null } : cur));
      });
    }

    if (delta.energyGain) {
      const k = nextKey();
      const gain = delta.energyGain;
      setEnergyVfx({ key: k, kind: 'gain', side: gain.side, amount: gain.amount });
      scheduleVfxSlot('energy', 1320, () => {
        setEnergyVfx((cur) => (cur?.key === k ? null : cur));
      });
    } else if (delta.energyShifted) {
      const k = nextKey();
      const side = delta.energyShifted;
      setEnergyVfx({ key: k, kind: 'shift', side });
      scheduleVfxSlot('energy', 750, () => {
        setEnergyVfx((cur) => (cur?.key === k ? null : cur));
      });
    }

    if (delta.destroyedMyCount > 0) {
      const k = nextKey();
      setClashVfx((cur) => ({ ...cur, me: { key: k, count: delta.destroyedMyCount } }));
      scheduleVfxSlot('clash:me', 1200, () => {
        setClashVfx((cur) => (cur.me?.key === k ? { ...cur, me: null } : cur));
      });
    }
    if (delta.destroyedOppCount > 0) {
      const k = nextKey();
      setClashVfx((cur) => ({ ...cur, opp: { key: k, count: delta.destroyedOppCount } }));
      scheduleVfxSlot('clash:opp', 1200, () => {
        setClashVfx((cur) => (cur.opp?.key === k ? { ...cur, opp: null } : cur));
      });
    }

    if (delta.actionToast) {
      const k = nextKey();
      const toast = delta.actionToast;
      setActionToast({ ...toast, key: k });
      const toastMs = toast.tone === 'me' ? 1700 : 1850;
      scheduleVfxSlot('toast', toastMs, () => {
        setActionToast((cur) => (cur?.key === k ? null : cur));
      });
    }

    // 2. Gameover Victory / Defeat fanfare (keep lethal impact SE right before if damage finished it!)
    if (prev.phase !== 'gameover' && state.phase === 'gameover') {
      if (turnDelayTimerRef.current) clearTimeout(turnDelayTimerRef.current);
      if (delta.lifeDamages.length > 0) {
        const maxDmg = Math.max(...delta.lifeDamages.map((d) => d.amount));
        soundEngine.playLifeDamage(maxDmg);
        scheduleSfxCue(220, () => {
          soundEngine.playSe(state.winner === viewerId ? 'victory' : 'defeat');
        });
      } else {
        soundEngine.playSe(state.winner === viewerId ? 'victory' : 'defeat');
      }
      return;
    }

    // 3. Center Card Play Cut-In Animation for ANY played card (self or opponent, normal or OF)
    const { latestPlayLog, hasOverflowLog } = delta;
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
          viaOverflow ? 1500 : 1380
        );
      }
    }

    // 4. Layered Tactile DCG Action SFX (micro-staggered so compound actions sound crisp)
    const maxDamage =
      delta.lifeDamages.length > 0
        ? Math.max(...delta.lifeDamages.map((d) => d.amount))
        : 0;
    const totalDraws = delta.draws.reduce((sum, d) => sum + d.amount, 0);
    const hasDestroy = delta.destroyedMyCount + delta.destroyedOppCount > 0;
    let primaryFired = false;

    if (hasOverflowLog) {
      soundEngine.playSe('playOverflow');
      primaryFired = true;
    } else if (delta.hasAttack) {
      soundEngine.playAttackClash();
      primaryFired = true;
      if (hasDestroy) {
        scheduleSfxCue(95, () => soundEngine.playUnitDestroy());
      } else if (maxDamage > 0) {
        scheduleSfxCue(75, () => soundEngine.playLifeDamage(maxDamage));
      }
    } else if (latestPlayLog) {
      const playedCard = latestPlayLog.cardId ? CARD_MAP[latestPlayLog.cardId] : undefined;
      if (playedCard?.type === 'field') {
        soundEngine.playSe('playField');
      } else if (playedCard?.type === 'unit' || latestPlayLog.text.includes('バトル場')) {
        soundEngine.playSe('playUnit');
      } else {
        soundEngine.playSe('playSpell');
      }
      primaryFired = true;
    } else if (delta.soulCharges.length > 0 && !delta.turnChanged) {
      soundEngine.playSoulCharge();
      primaryFired = true;
    }

    // Secondary / consequence SFX cues
    if (!delta.hasAttack) {
      if (maxDamage > 0) {
        scheduleSfxCue(primaryFired ? 120 : 0, () => soundEngine.playLifeDamage(maxDamage));
        primaryFired = true;
      } else if (hasDestroy) {
        scheduleSfxCue(primaryFired ? 115 : 0, () => soundEngine.playUnitDestroy());
        primaryFired = true;
      }
    }

    if (delta.lifeHeals.length > 0 && maxDamage === 0) {
      scheduleSfxCue(primaryFired ? 125 : 0, () => soundEngine.playLifeHeal());
      primaryFired = true;
    }

    if (delta.energyGain) {
      const gainAmt = delta.energyGain.amount;
      scheduleSfxCue(primaryFired ? 115 : 0, () => soundEngine.playEnergyGain(gainAmt));
      primaryFired = true;
    }

    if (delta.soulCharges.length > 0 && (latestPlayLog || delta.turnChanged)) {
      scheduleSfxCue(primaryFired ? 130 : 0, () => soundEngine.playSoulCharge());
      primaryFired = true;
    }

    if (totalDraws > 0 && !delta.turnChanged) {
      scheduleSfxCue(primaryFired ? 115 : 0, () => soundEngine.playCardDraw(totalDraws));
    }

    // 5. Turn Change Banner & Dedicated SFX (independent of card play SFX, including Turn 1 after mulligan!)
    if (delta.turnChanged) {
      const nextIsMyTurn = state.activePlayer === viewerId;
      const nextTurnNumber = state.turnNumber;
      const nextActiveName = state.players[state.activePlayer].name;
      const bannerKey = nextKey();
      const delayMs = latestPlayLog ? 650 : 0;

      if (turnDelayTimerRef.current) clearTimeout(turnDelayTimerRef.current);
      if (turnHideTimerRef.current) clearTimeout(turnHideTimerRef.current);

      const triggerTurnCue = () => {
        soundEngine.playSe(nextIsMyTurn ? 'turnChangeMine' : 'turnChangeOpp');
        if (totalDraws > 0) {
          scheduleSfxCue(150, () => soundEngine.playCardDraw(totalDraws));
        }
        setTurnBanner({
          key: bannerKey,
          turnNumber: nextTurnNumber,
          isMyTurn: nextIsMyTurn,
          activePlayerName: nextActiveName,
        });
        turnHideTimerRef.current = setTimeout(() => setTurnBanner(null), 1320);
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

  const promptKey = prompt
    ? `${prompt.type}:${prompt.playerId}:${
        'sourceCardId' in prompt ? prompt.sourceCardId : prompt.attackerId
      }:${state.turnNumber}:${state.logs.length}`
    : null;

  // Automatically reset parked state & multi-select buffers when a prompt arrives or resolves
  useEffect(() => {
    setPromptParked(false);
    setGraveSelected([]);
    setDeckSelected([]);
  }, [promptKey]);

  // Automatically reset zone inspector parked state when opening/closing a zone
  useEffect(() => {
    setInspectZoneParked(false);
  }, [inspectZone]);

  // Close tutorial intro automatically if match ends
  useEffect(() => {
    if (state.phase === 'gameover' && tutorialIntroOpen) {
      setTutorialIntroOpen(false);
    }
  }, [state.phase, tutorialIntroOpen]);

  // Clear turn-pass confirmation if turn/phase/prompt changes
  useEffect(() => {
    setConfirmPassAction(null);
  }, [state.phase, state.activePlayer, state.turnNumber, promptKey]);

  // Escape key closes zoomed card modal or turn-pass confirmation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmPassAction) {
          setConfirmPassAction(null);
        } else if (zoomedCard) {
          setZoomedCard(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmPassAction, zoomedCard]);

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

  const executePlayCard = (handInstanceId: string, useOverflow = false) => {
    onAction({
      type: 'PLAY_CARD',
      playerId: viewerId,
      handInstanceId,
      useOverflow,
    });
    setSelectedHandId(null);
    setSelectedAttackerId(null);
  };

  const executeEndTurn = () => {
    setSelectedHandId(null);
    setSelectedAttackerId(null);
    onAction({ type: 'END_TURN', playerId: viewerId });
  };

  const handlePlaySelected = (useOverflow = false) => {
    if (!selectedHandCard || !selectedHandDef) return;
    const antiCheatWarning = evaluateAntiCheatMetaWarning(
      state,
      viewerId,
      selectedHandDef,
      useOverflow
    );
    let turnPassWarning: TurnPassWarning | null = null;
    if (!useOverflow && confirmTurnEnd) {
      const guaranteedEnergyGain = selectedHandDef.effects.reduce(
        (sum, e) => sum + (e.type === 'memoryGain' ? e.amount : 0),
        0
      );
      const projectedEnergy = Math.min(
        state.rules.maxMemory,
        state.memory - selectedEffectiveCost + guaranteedEnergyGain
      );
      if (projectedEnergy < 0) {
        turnPassWarning = evaluateTurnPassWarning(state, viewerId, 'playCard', confirmTurnEnd);
      }
    }
    if (antiCheatWarning || turnPassWarning) {
      soundEngine.playSe('select');
      setConfirmPassAction({
        kind: 'playCard',
        handInstanceId: selectedHandCard.instanceId,
        cardName: selectedHandDef.name,
        useOverflow,
        turnPassWarning,
        antiCheatWarning,
      });
      return;
    }
    executePlayCard(selectedHandCard.instanceId, useOverflow);
  };

  const handleRequestEndTurn = () => {
    const turnPassWarning = evaluateTurnPassWarning(state, viewerId, 'endTurn', confirmTurnEnd);
    if (turnPassWarning) {
      soundEngine.playSe('select');
      setConfirmPassAction({ kind: 'endTurn', turnPassWarning, antiCheatWarning: null });
      return;
    }
    executeEndTurn();
  };

  const handleConfirmPassTurn = () => {
    if (!confirmPassAction) return;
    const pending = confirmPassAction;
    setConfirmPassAction(null);
    if (pending.kind === 'endTurn') {
      executeEndTurn();
    } else {
      executePlayCard(pending.handInstanceId, pending.useOverflow);
    }
  };

  const openZoomUnit = (ownerId: PlayerId, unit: UnitInstance) => {
    const def = getCardDef(unit.cardId);
    soundEngine.playSe('select');
    setHoveredCard(def);
    setHoveredUnitRef({ ownerId, unitInstanceId: unit.instanceId });
    ignoreNextZoomBackdropClickRef.current = false;
    setZoomedCard({
      kind: 'unit',
      ownerId,
      unitInstanceId: unit.instanceId,
      card: def,
    });
  };

  const openZoomField = (ownerId: PlayerId, def: CardDef) => {
    soundEngine.playSe('select');
    setHoveredCard(def);
    setHoveredUnitRef(null);
    ignoreNextZoomBackdropClickRef.current = false;
    setZoomedCard({
      kind: 'field',
      ownerId,
      card: def,
    });
  };

  const openZoomCard = (def: CardDef, fromLongPress = false) => {
    soundEngine.playSe('select');
    setHoveredCard(def);
    setHoveredUnitRef(null);
    ignoreNextZoomBackdropClickRef.current = fromLongPress;
    setZoomedCard({
      kind: 'card',
      card: def,
    });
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

    // 2. If attacking mode & clicked enemy tapped unit -> attack it; otherwise zoom inspect enemy unit
    if (ownerId === oppId) {
      const targetUnit = opp.battlefield.find((u) => u.instanceId === unitId);
      if (!targetUnit) return;
      if (activeAttacker && targetUnit.tapped) {
        onAction({
          type: 'ATTACK',
          playerId: viewerId,
          attackerInstanceId: activeAttacker.instanceId,
          target: { kind: 'unit', unitId },
        });
        setSelectedAttackerId(null);
      } else {
        openZoomUnit(oppId, targetUnit);
      }
      return;
    }

    // 3. Clicking own unit: if attackable during own turn without prompt -> select/deselect attacker; otherwise zoom inspect!
    if (ownerId === viewerId) {
      const unit = me.battlefield.find((u) => u.instanceId === unitId);
      if (!unit) return;
      if (isMyTurn && !prompt && canUnitAttack(state, viewerId, unit)) {
        soundEngine.playSe('select');
        setSelectedHandId(null);
        setSelectedAttackerId((prev) => (prev === unitId ? null : unitId));
      } else {
        openZoomUnit(viewerId, unit);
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

  const renderSoulBadges = (counts: Record<string, number>, compact = false) => {
    const activeColors = BASE_COLORS.filter((c) => counts[c] > 0);
    if (activeColors.length === 0) {
      return <span className="soul-empty-label">ソウルなし</span>;
    }
    return (
      <span className={`soul-summary-badges ${compact ? 'is-compact' : ''}`}>
        {activeColors.map((c) => (
          <span
            key={c}
            className="soul-pip"
            style={{ borderColor: COLOR_META[c].hex }}
            title={`${COLOR_META[c].label}ソウル: ${counts[c]}`}
          >
            <span className="soul-dot" style={{ background: COLOR_META[c].hex }} />
            {COLOR_META[c].jpColor}
            {counts[c]}
          </span>
        ))}
      </span>
    );
  };

  const renderPilesDock = (opts: {
    owner: 'me' | 'opp';
    ownerLabel: string;
    deckCount: number;
    graveyard: CardInstance[];
    soulZone: CardInstance[];
    soulCounts: Record<string, number>;
    totalSoul: number;
    colorlessCount: number;
    drawPop: { key: number; amount: number } | null;
    soulPop: { key: number; amount: number } | null;
  }) => {
    const {
      owner,
      ownerLabel,
      deckCount,
      graveyard,
      soulZone,
      soulCounts,
      totalSoul,
      colorlessCount,
      drawPop,
      soulPop,
    } = opts;
    const isMeOwner = owner === 'me';
    const deckLayers = deckCount === 0 ? 0 : Math.min(5, Math.max(1, Math.ceil(deckCount / 8)));
    const isLowDeck = deckCount > 0 && deckCount <= 5;
    const isEmptyDeck = deckCount === 0;
    const topGraveInst = graveyard.length > 0 ? graveyard[graveyard.length - 1] : null;
    const topGraveDef = topGraveInst ? getCardDef(topGraveInst.cardId) : null;
    const graveLayers = graveyard.length <= 1 ? 0 : Math.min(3, graveyard.length - 1);
    const soulLayers = soulZone.length <= 1 ? 0 : Math.min(3, soulZone.length - 1);
    const activeSoulColors = BASE_COLORS.filter((c) => soulCounts[c] > 0);

    const openSoulInspector = (e: React.MouseEvent) => {
      e.stopPropagation();
      soundEngine.playSe('select');
      setInspectZone({
        title: `${ownerLabel}のソウルゾーン (有効ソウル ${totalSoul} / 全${soulZone.length}枚)`,
        cards: soulZone,
      });
    };

    const openGraveInspector = (e: React.MouseEvent) => {
      e.stopPropagation();
      soundEngine.playSe('select');
      setInspectZone({
        title: `${ownerLabel}の墓地 (${graveyard.length}枚)`,
        cards: graveyard,
      });
    };

    return (
      <div className={`table-piles-dock ${isMeOwner ? 'my-piles' : 'opp-piles'}`}>
        <div className="table-piles-row">
          {/* 1. SOUL ZONE PILE */}
          <button
            type="button"
            className={`table-pile soul-pile ${soulZone.length > 0 ? 'has-cards' : 'is-empty'} ${
              soulPop ? 'is-soul-pulse' : ''
            }`}
            data-zone="soul"
            data-owner={owner}
            data-count={totalSoul}
            onClick={openSoulInspector}
            title={`${ownerLabel}のソウルゾーンを確認（有効ソウル ${totalSoul} / 全${soulZone.length}枚）`}
          >
            {soulPop && (
              <span key={soulPop.key} className="battle-float-pop is-soul-pop" aria-hidden="true">
                💎 +{soulPop.amount} ソウル
              </span>
            )}
            <div className="pile-stack-stage">
              {soulZone.length > 0 ? (
                <>
                  {Array.from({ length: soulLayers }).map((_, idx) => (
                    <span
                      key={idx}
                      className="pile-depth-layer soul-depth"
                      style={{
                        transform: `translate(${(soulLayers - idx) * 1.5}px, ${(soulLayers - idx) * 1.5}px)`,
                      }}
                      aria-hidden="true"
                    />
                  ))}
                  <CardBack size="pile" tone="soul" className="pile-top-cardback">
                    <div className="soul-pile-core">
                      <Sparkles size={15} className="soul-pile-icon" />
                      <span className="soul-pile-total font-display">{totalSoul}</span>
                    </div>
                    {activeSoulColors.length > 0 && (
                      <div className="soul-pile-orb-strip" aria-hidden="true">
                        {activeSoulColors.map((c) => (
                          <span
                            key={c}
                            className="soul-pile-orb-dot"
                            style={{
                              background: COLOR_META[c].hex,
                              boxShadow: `0 0 6px ${COLOR_META[c].hex}`,
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </CardBack>
                </>
              ) : (
                <div className="pile-empty-slot soul-empty">
                  <Sparkles size={16} color="#38bdf8" style={{ opacity: 0.5 }} />
                  <span>SOUL</span>
                </div>
              )}
            </div>
            <div className="pile-count-badge soul-badge">
              <Sparkles size={10} color="#7dd3fc" />
              <span>ソウル {totalSoul}</span>
            </div>
          </button>

          {/* 2. GRAVEYARD PILE */}
          <button
            type="button"
            className={`table-pile grave-pile ${graveyard.length > 0 ? 'has-cards' : 'is-empty'}`}
            data-zone="graveyard"
            data-owner={owner}
            data-count={graveyard.length}
            onClick={openGraveInspector}
            onMouseEnter={() => {
              if (topGraveDef) {
                setHoveredCard(topGraveDef);
                setHoveredUnitRef(null);
              }
            }}
            title={
              topGraveDef
                ? `${ownerLabel}の墓地を確認（${graveyard.length}枚／一番上：${topGraveDef.name}）`
                : `${ownerLabel}の墓地を確認（0枚）`
            }
          >
            <div className="pile-stack-stage">
              {topGraveDef ? (
                <>
                  {Array.from({ length: graveLayers }).map((_, idx) => (
                    <span
                      key={idx}
                      className="pile-depth-layer grave-depth"
                      style={{
                        transform: `translate(${(graveLayers - idx) * 1.5}px, ${(graveLayers - idx) * 1.5}px)`,
                      }}
                      aria-hidden="true"
                    />
                  ))}
                  <div
                    className={`grave-top-card card-rarity-${topGraveDef.rarity.toLowerCase()}`}
                    data-rarity={topGraveDef.rarity}
                    style={{
                      background: COLOR_META[topGraveDef.color].bgGrad,
                      borderColor: COLOR_META[topGraveDef.color].hex,
                    }}
                  >
                    {(() => {
                      const topGraveArt = getCardArt(topGraveDef.id);
                      return topGraveArt ? (
                        <img
                          className="grave-top-art"
                          src={topGraveArt.src}
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          decoding="async"
                          style={
                            topGraveArt.objectPosition
                              ? { objectPosition: topGraveArt.objectPosition }
                              : undefined
                          }
                        />
                      ) : null;
                    })()}
                    <div className="grave-top-header">
                      <span className="grave-top-cost">{topGraveDef.cost}</span>
                      <Skull size={10} className="grave-top-skull" />
                    </div>
                    <div className="grave-top-name">{topGraveDef.name}</div>
                    <div className="grave-top-footer">
                      <span className="grave-top-type">{CARD_TYPE_LABEL[topGraveDef.type].slice(0, 2)}</span>
                      {topGraveDef.type === 'unit' && (
                        <span className="grave-top-power">P{topGraveDef.power}</span>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="pile-empty-slot grave-empty">
                  <Skull size={16} color="#c084fc" style={{ opacity: 0.48 }} />
                  <span>GRAVE</span>
                </div>
              )}
            </div>
            <div className="pile-count-badge grave-badge">
              <Skull size={10} color="#d8b4fe" />
              <span>墓地 {graveyard.length}</span>
            </div>
          </button>

          {/* 3. DECK STACK */}
          <div
            className={`table-pile deck-pile ${
              isEmptyDeck ? 'is-empty-deck' : isLowDeck ? 'is-low-deck' : 'has-cards'
            } ${drawPop ? 'is-draw-pulse' : ''}`}
            data-zone="deck"
            data-owner={owner}
            data-count={deckCount}
            title={`${ownerLabel}の山札：残り${deckCount}枚${
              isLowDeck ? '（残りわずか！山札切れに注意）' : isEmptyDeck ? '（山札0枚）' : ''
            }`}
          >
            {drawPop && (
              <span key={drawPop.key} className="battle-float-pop is-draw-pop" aria-hidden="true">
                🃏 +{drawPop.amount} ドロー
              </span>
            )}
            <div className="pile-stack-stage">
              {deckCount > 0 ? (
                <>
                  {Array.from({ length: Math.max(0, deckLayers - 1) }).map((_, idx) => {
                    const depthOffset = (deckLayers - 1 - idx) * 1.8;
                    return (
                      <span
                        key={idx}
                        className="pile-depth-layer deck-depth"
                        style={{
                          transform: `translate(${depthOffset}px, ${depthOffset}px)`,
                        }}
                        aria-hidden="true"
                      />
                    );
                  })}
                  <CardBack
                    size="pile"
                    tone={isMeOwner ? 'player' : 'opponent'}
                    className="pile-top-cardback"
                  />
                </>
              ) : (
                <div className="pile-empty-slot deck-empty">
                  <Layers size={16} color="#fb7185" style={{ opacity: 0.6 }} />
                  <span>EMPTY</span>
                </div>
              )}
            </div>
            <div
              className={`pile-count-badge deck-badge ${
                isEmptyDeck ? 'is-empty' : isLowDeck ? 'is-low' : ''
              }`}
            >
              <Layers size={10} />
              <span>山札 {deckCount}</span>
            </div>
          </div>
        </div>

        {/* Dedicated prominent Soul Color Breakdown Strip */}
        <button
          type="button"
          className="piles-soul-breakdown"
          onClick={openSoulInspector}
          title={`${ownerLabel}のソウル内訳（クリックでソウルゾーン一覧を表示）`}
        >
          {renderSoulBadges(soulCounts, true)}
          {colorlessCount > 0 && (
            <span className="colorless-pip">無色{colorlessCount}</span>
          )}
        </button>
      </div>
    );
  };

  const playableHandCount = useMemo(() => {
    if (!isMyTurn || prompt !== null) return 0;
    return me.hand.filter(
      (c) =>
        canPlayCard(state, viewerId, c.instanceId).ok ||
        canPlayCardViaOverflow(state, viewerId, c.instanceId).ok
    ).length;
  }, [isMyTurn, me.hand, prompt, state, viewerId]);

  const oppHandVisibleCount = Math.min(oppHandCount, 18);
  const oppHandOverlapPx =
    oppHandVisibleCount <= 5
      ? -6
      : oppHandVisibleCount <= 8
      ? -13
      : oppHandVisibleCount <= 12
      ? -19
      : -24;

  const myHandOverlapPx =
    me.hand.length <= 5
      ? 0
      : me.hand.length === 6
      ? -10
      : me.hand.length === 7
      ? -20
      : me.hand.length <= 9
      ? -30
      : -38;

  const canPassTurnNow = isMyTurn && prompt === null && state.memory >= 0;

  const inspectedCard = hoveredCard ?? selectedHandDef;
  const inspectedLiveUnit = hoveredUnitRef
    ? state.players[hoveredUnitRef.ownerId].battlefield.find(
        (u) => u.instanceId === hoveredUnitRef.unitInstanceId
      ) ?? null
    : null;
  const inspectedKeywords =
    inspectedCard &&
    hoveredUnitRef &&
    inspectedLiveUnit &&
    inspectedLiveUnit.cardId === inspectedCard.id
      ? getUnitKeywords(state, hoveredUnitRef.ownerId, inspectedLiveUnit)
      : inspectedCard?.keywords ?? [];
  const cutInKeywords = useMemo(() => {
    if (!playCutIn) return undefined;
    if (playCutIn.card.type !== 'unit') return playCutIn.card.keywords;
    const actorBoard = state.players[playCutIn.playerId].battlefield;
    const latestMatchingUnit = [...actorBoard]
      .reverse()
      .find((u) => u.cardId === playCutIn.card.id);
    return latestMatchingUnit
      ? getUnitKeywords(state, playCutIn.playerId, latestMatchingUnit)
      : playCutIn.card.keywords;
  }, [playCutIn, state]);

  return (
    <div className="battle-shell">
      {/* LEFT MAIN ARENA */}
      <div className="battle-main">
        {/* Top bar: Turn info & Surrender */}
        <div className="battle-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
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
            {mode === 'pvp' && pvpMatchMode && (
              <span className={`pvp-hud-mode-badge mode-${pvpMatchMode}`}>
                <span>{PVP_MODE_META[pvpMatchMode].icon}</span>
                <span>{PVP_MODE_META[pvpMatchMode].label}</span>
              </span>
            )}
            {mode === 'pvp' && pvpMatchMode === 'ranked' && pvpPlayersInfo && (
              <span className="pvp-hud-rating-vs" title="レートマッチ対戦レート">
                <span style={{ color: getRankTier(pvpPlayersInfo[viewerId].rating).color }}>
                  {getRankTier(pvpPlayersInfo[viewerId].rating).emblem}{' '}
                  <strong className="font-display">{pvpPlayersInfo[viewerId].rating}</strong>
                </span>
                <span style={{ color: '#64748b', fontSize: 10, fontWeight: 900 }}>VS</span>
                <span style={{ color: getRankTier(pvpPlayersInfo[oppId].rating).color }}>
                  {getRankTier(pvpPlayersInfo[oppId].rating).emblem}{' '}
                  <strong className="font-display">{pvpPlayersInfo[oppId].rating}</strong>
                </span>
              </span>
            )}
            {eventBadge && (
              <span
                style={{
                  padding: '4px 10px',
                  borderRadius: 8,
                  background: 'linear-gradient(135deg, rgba(217,119,6,0.28), rgba(168,85,247,0.28))',
                  border: '1px solid rgba(251,191,36,0.55)',
                  color: '#fef08a',
                  fontSize: 12,
                  fontWeight: 900,
                }}
              >
                {eventBadge}
              </span>
            )}
            <span className={`turn-owner-pill ${isMyTurn ? 'is-mine' : 'is-opp'}`}>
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
                このターン {state.cardsPlayedThisTurn}枚プレイ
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
                } else if (isTutorial) {
                  if (window.confirm('チュートリアルを途中で終了してホームに戻りますか？')) {
                    onExit();
                  }
                } else if (window.confirm('降参して対戦を終了しますか？')) {
                  onAction({ type: 'SURRENDER', playerId: viewerId });
                }
              }}
            >
              <Flag size={13} />
              {state.phase === 'gameover' ? '戻る' : isTutorial ? 'チュートリアル終了' : '降参'}
            </button>
          </div>
        </div>

        {/* NON-BLOCKING INTERACTIVE TUTORIAL GUIDE BAR */}
        {isTutorial && (
          <TutorialOverlay
            state={state}
            viewerId={viewerId}
            introOpen={tutorialIntroOpen}
            onCloseIntro={() => setTutorialIntroOpen(false)}
            onOpenIntro={() => setTutorialIntroOpen(true)}
            onSkipTutorial={onSkipTutorial ?? onExit}
            onExitTutorial={() => {
              if (
                state.phase === 'gameover' ||
                window.confirm('チュートリアルを途中で終了してホームに戻りますか？')
              ) {
                (onSkipTutorial ?? onExit)();
              }
            }}
          />
        )}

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

        {/* TOP EDGE: OPPONENT HAND TRAY (Face-down CardBack fan/overlap) */}
        <div
          className="opp-hand-tray"
          data-zone="opp-hand"
          data-count={oppHandCount}
        >
          <div className="opp-hand-cards-fan" aria-label={`相手の手札 ${oppHandCount}枚`}>
            {oppHandCount === 0 ? (
              <span className="opp-hand-empty">相手手札なし</span>
            ) : (
              Array.from({ length: oppHandVisibleCount }).map((_, idx) => {
                const mid = (oppHandVisibleCount - 1) / 2;
                const deg = Math.max(-10, Math.min(10, (idx - mid) * 1.45));
                const arcY = Math.min(6, Math.abs(idx - mid) * 0.9);
                return (
                  <div
                    key={idx}
                    className="opp-hand-card-slot"
                    style={{
                      marginLeft: idx === 0 ? 0 : oppHandOverlapPx,
                      transform: `translateY(${arcY}px) rotate(${deg}deg)`,
                      zIndex: idx + 1,
                    }}
                  >
                    <CardBack
                      size="opp-hand"
                      tone="opponent"
                      title={`${opp.name}の手札（裏向き）`}
                    />
                  </div>
                );
              })
            )}
            {oppHandCount > oppHandVisibleCount && (
              <span className="opp-hand-overflow-more">+{oppHandCount - oppHandVisibleCount}</span>
            )}
          </div>
          <div className="opp-hand-count-pill">
            <Layers size={12} color="#fda4af" />
            <span>相手手札 {oppHandCount}枚</span>
          </div>
        </div>

        {/* MAIN SYMMETRIC DCG BATTLE TABLE MAT */}
        <div className="battle-table-mat">
          {/* UNOBTRUSIVE ACTION FEED TOAST (pointer-events: none, zero layout shift) */}
          {actionToast && (
            <div
              key={actionToast.key}
              className={`battle-action-toast tone-${actionToast.tone}`}
              data-testid="battle-action-toast"
              aria-live="polite"
            >
              <span className="battle-action-toast-icon" aria-hidden="true">
                {actionToast.icon}
              </span>
              <span className="battle-action-toast-text">{actionToast.text}</span>
            </div>
          )}

          {/* OPPONENT HALF OF TABLE */}
          <div className="arena-half opp-half">
            {/* Opponent Left Flank: Compact HUD + Field Zone */}
            <div className="arena-flank-left">
              <div
                className={`table-player-hud opp-hud ${
                  state.phase === 'main' && state.activePlayer === oppId ? 'active-turn' : ''
                } ${activeAttacker ? 'attack-target-player' : ''} ${
                  lifeVfx.opp?.kind === 'damage'
                    ? 'hud-hit-flash'
                    : lifeVfx.opp?.kind === 'heal'
                    ? 'hud-heal-flash'
                    : ''
                }`}
                onClick={activeAttacker ? handleAttackOpponentPlayer : undefined}
                title={
                  activeAttacker
                    ? 'クリックして相手プレイヤーへダイレクトアタック！'
                    : `${opp.name}（ライフ ${opp.life}/${opp.maxLife}・初期ライフ${state.rules.startingLife} / 上限${opp.maxLife}）`
                }
              >
                <div className="hud-top-line">
                  <div
                    className={`life-badge ${opp.life <= 10 ? 'life-danger' : ''} ${
                      lifeVfx.opp?.kind === 'damage'
                        ? `life-hit-shake${lifeVfx.opp.heavy ? ' is-heavy-hit' : ''}`
                        : lifeVfx.opp?.kind === 'heal'
                        ? 'life-heal-pulse'
                        : ''
                    }`}
                    data-life-owner="opp"
                    title={`ライフ ${opp.life}/${opp.maxLife}（初期ライフ${state.rules.startingLife}・上限${opp.maxLife}）`}
                  >
                    <Heart size={15} fill="#f43f5e" color="#fda4af" />
                    <span className="font-display">{opp.life}</span>
                    <span className="life-max font-display">/{opp.maxLife}</span>
                    {lifeVfx.opp && (
                      <span
                        key={lifeVfx.opp.key}
                        className={`battle-float-pop ${
                          lifeVfx.opp.kind === 'damage'
                            ? `is-life-damage${lifeVfx.opp.heavy ? ' is-heavy' : ''}`
                            : 'is-life-heal'
                        }`}
                        aria-hidden="true"
                      >
                        {lifeVfx.opp.kind === 'damage'
                          ? `-${lifeVfx.opp.amount}`
                          : `+${lifeVfx.opp.amount}`}
                      </span>
                    )}
                  </div>
                  <div className="hud-identity">
                    <div className="hud-name" title={opp.name}>
                      {opp.name}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                      <div className="hud-role-tag opp-tag">OPPONENT</div>
                      {mode === 'pvp' && pvpMatchMode === 'ranked' && pvpPlayersInfo && (
                        <span
                          className="hud-rank-mini"
                          style={{
                            color: getRankTier(pvpPlayersInfo[oppId].rating).color,
                            borderColor: getRankTier(pvpPlayersInfo[oppId].rating).borderColor,
                          }}
                        >
                          {getRankTier(pvpPlayersInfo[oppId].rating).emblem}{' '}
                          {pvpPlayersInfo[oppId].rating}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {activeAttacker && (
                  <div className="hud-direct-attack-cta">
                    <Swords size={12} /> クリックして直接攻撃！
                  </div>
                )}
              </div>

              <div className="table-field-zone">
                <div className="table-zone-caption">
                  フィールド ({opp.fieldZone.length}/{state.rules.maxFieldCards})
                </div>
                {opp.fieldZone.length === 0 ? (
                  <div className="table-field-empty">フィールドなし</div>
                ) : (
                  <div className="table-field-list">
                    {opp.fieldZone.map((f) => {
                      const def = getCardDef(f.cardId);
                      const fieldArt = getCardArt(def.id);
                      return (
                        <div
                          key={f.instanceId}
                          className={`field-chip card-rarity-${def.rarity.toLowerCase()}${
                            fieldArt ? ' has-art' : ''
                          }`}
                          data-rarity={def.rarity}
                          style={{ background: COLOR_META[def.color].bgGrad }}
                          onClick={() => openZoomField(oppId, def)}
                          onMouseEnter={() => setHoveredCard(def)}
                          title={`クリックで詳細を拡大表示：${def.text}`}
                        >
                          {fieldArt && (
                            <img
                              className="field-chip-art"
                              src={fieldArt.src}
                              alt=""
                              aria-hidden="true"
                              loading="lazy"
                              decoding="async"
                              style={
                                fieldArt.objectPosition
                                  ? { objectPosition: fieldArt.objectPosition }
                                  : undefined
                              }
                            />
                          )}
                          <div className="field-chip-title">{def.name}</div>
                          <span className="field-chip-zoom" aria-hidden="true">
                            🔍
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Opponent Center: Unit Battle Zone */}
            <div className={`arena-center-lane ${clashVfx.opp ? 'is-clash-flash' : ''}`}>
              {clashVfx.opp && (
                <span
                  key={clashVfx.opp.key}
                  className="battle-float-pop is-destroy-pop"
                  aria-hidden="true"
                >
                  💥 {clashVfx.opp.count > 1 ? `${clashVfx.opp.count}体破壊` : '撃破！'}
                </span>
              )}
              <div className="lane-header-row">
                <span className="lane-title opp-lane-title">
                  相手のバトル場（ユニット {opp.battlefield.length}/{state.rules.maxBattlefieldUnits}）
                </span>
              </div>
              <div className="unit-lane">
                {opp.battlefield.length === 0 ? (
                  <div className="unit-lane-empty">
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
                        onClick={() => handleClickUnit(oppId, u.instanceId)}
                        onZoom={() => openZoomUnit(oppId, u)}
                        onMouseEnter={() => {
                          setHoveredCard(def);
                          setHoveredUnitRef({ ownerId: oppId, unitInstanceId: u.instanceId });
                        }}
                      />
                    );
                  })
                )}
              </div>
            </div>

            {/* Opponent Right Flank: Physical Soul / Graveyard / Deck Piles */}
            <div className="arena-flank-right">
              {renderPilesDock({
                owner: 'opp',
                ownerLabel: opp.name,
                deckCount: oppDeckCount,
                graveyard: opp.graveyard,
                soulZone: opp.soulZone,
                soulCounts: oppSoulCounts,
                totalSoul: oppTotalSoul,
                colorlessCount: oppColorlessInSoul,
                drawPop: drawVfx.opp,
                soulPop: soulVfx.opp,
              })}
            </div>
          </div>

          {/* CENTER TABLE DIVIDER: 5-0-5 ENERGY GAUGE + RIGHT-FLANK TURN-END BUTTON */}
          <div className="arena-divider-row">
            <div className="divider-gauge-col">
              <MemoryGauge
                activeMemory={state.memory}
                activePlayer={state.activePlayer}
                viewerId={viewerId}
                previewCard={memoryPreviewCard}
                previewEffectiveCost={memoryPreviewEffectiveCost}
                energyFeedback={energyVfx}
              />
            </div>

            <div className="divider-turn-col">
              <button
                type="button"
                className={`dcg-end-turn-btn ${
                  canPassTurnNow ? 'is-your-turn' : isMyTurn ? 'is-busy' : 'is-opp-turn'
                }`}
                disabled={!canPassTurnNow}
                onClick={handleRequestEndTurn}
                title="手動パス：相手の開始エナジーを2にしてターン終了します"
              >
                <span className="dcg-end-turn-kicker font-display">
                  {state.phase === 'gameover'
                    ? 'GAME OVER'
                    : state.phase === 'mulligan'
                    ? 'MULLIGAN'
                    : canPassTurnNow
                    ? 'YOUR TURN'
                    : isMyTurn
                    ? 'ACTION'
                    : 'OPPONENT TURN'}
                </span>
                <span className="dcg-end-turn-label">ターン終了</span>
                <span className="dcg-end-turn-sub">パス → 相手エナジー2</span>
              </button>
            </div>
          </div>

          {/* INTERACTIVE BANNERS (Targeting / Attacking / Waiting for Opp Prompt) */}
          {activeAttacker && (
            <div className="prompt-banner">
              <span>
                <Swords size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                「{getCardDef(activeAttacker.cardId).name}」で攻撃宣言：相手プレイヤー または
                タップ状態の相手ユニットを選択してください
              </span>
              <button className="btn btn-sm" onClick={() => setSelectedAttackerId(null)}>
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
                {prompt.type === 'blocker'
                  ? 'ブロッカーの使用'
                  : prompt.type === 'selectDeck'
                  ? '山札からの選択'
                  : 'カード効果の対象'}
                を選択しています...
              </span>
            </div>
          )}

          {/* PLAYER HALF OF TABLE */}
          <div className="arena-half my-half">
            {/* Player Left Flank: Compact HUD + Soul Charge Status + Field Zone */}
            <div className="arena-flank-left">
              <div
                className={`table-player-hud my-hud ${isMyTurn ? 'active-turn' : ''} ${
                  lifeVfx.me?.kind === 'damage'
                    ? 'hud-hit-flash'
                    : lifeVfx.me?.kind === 'heal'
                    ? 'hud-heal-flash'
                    : ''
                }`}
              >
                <div className="hud-top-line">
                  <div
                    className={`life-badge ${me.life <= 10 ? 'life-danger' : ''} ${
                      lifeVfx.me?.kind === 'damage'
                        ? `life-hit-shake${lifeVfx.me.heavy ? ' is-heavy-hit' : ''}`
                        : lifeVfx.me?.kind === 'heal'
                        ? 'life-heal-pulse'
                        : ''
                    }`}
                    data-life-owner="me"
                    title={`ライフ ${me.life}/${me.maxLife}（初期ライフ${state.rules.startingLife}・上限${me.maxLife}）`}
                  >
                    <Heart size={15} fill="#f43f5e" color="#fda4af" />
                    <span className="font-display">{me.life}</span>
                    <span className="life-max font-display">/{me.maxLife}</span>
                    {lifeVfx.me && (
                      <span
                        key={lifeVfx.me.key}
                        className={`battle-float-pop ${
                          lifeVfx.me.kind === 'damage'
                            ? `is-life-damage${lifeVfx.me.heavy ? ' is-heavy' : ''}`
                            : 'is-life-heal'
                        }`}
                        aria-hidden="true"
                      >
                        {lifeVfx.me.kind === 'damage'
                          ? `-${lifeVfx.me.amount}`
                          : `+${lifeVfx.me.amount}`}
                      </span>
                    )}
                  </div>
                  <div className="hud-identity">
                    <div className="hud-name" title={`${me.name}（あなた）`}>
                      {me.name}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                      <div className="hud-role-tag my-tag">YOU</div>
                      {mode === 'pvp' && pvpMatchMode === 'ranked' && pvpPlayersInfo && (
                        <span
                          className="hud-rank-mini"
                          style={{
                            color: getRankTier(pvpPlayersInfo[viewerId].rating).color,
                            borderColor: getRankTier(pvpPlayersInfo[viewerId].rating).borderColor,
                          }}
                        >
                          {getRankTier(pvpPlayersInfo[viewerId].rating).emblem}{' '}
                          {pvpPlayersInfo[viewerId].rating}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div
                  className={`hud-sc-pill ${
                    state.soulChargedThisTurn ? 'is-used' : 'is-ready'
                  }`}
                  title={
                    state.soulChargedThisTurn
                      ? 'このターンのソウルチャージは使用済みです'
                      : 'ソウルチャージ可能（1ターン1回：手札1枚をソウルに置いて1ドロー）'
                  }
                >
                  <Sparkles size={11} />
                  <span>
                    ソウルチャージ：{state.soulChargedThisTurn ? '済' : '可 (1回/T)'}
                  </span>
                </div>
              </div>

              <div className="table-field-zone">
                <div className="table-zone-caption">
                  フィールド ({me.fieldZone.length}/{state.rules.maxFieldCards})
                </div>
                {me.fieldZone.length === 0 ? (
                  <div className="table-field-empty">フィールドなし</div>
                ) : (
                  <div className="table-field-list">
                    {me.fieldZone.map((f) => {
                      const def = getCardDef(f.cardId);
                      const fieldArt = getCardArt(def.id);
                      return (
                        <div
                          key={f.instanceId}
                          className={`field-chip card-rarity-${def.rarity.toLowerCase()}${
                            fieldArt ? ' has-art' : ''
                          }`}
                          data-rarity={def.rarity}
                          style={{ background: COLOR_META[def.color].bgGrad }}
                          onClick={() => openZoomField(viewerId, def)}
                          onMouseEnter={() => setHoveredCard(def)}
                          title={`クリックで詳細を拡大表示：${def.text}`}
                        >
                          {fieldArt && (
                            <img
                              className="field-chip-art"
                              src={fieldArt.src}
                              alt=""
                              aria-hidden="true"
                              loading="lazy"
                              decoding="async"
                              style={
                                fieldArt.objectPosition
                                  ? { objectPosition: fieldArt.objectPosition }
                                  : undefined
                              }
                            />
                          )}
                          <div className="field-chip-title">{def.name}</div>
                          <span className="field-chip-zoom" aria-hidden="true">
                            🔍
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Player Center: Unit Battle Zone */}
            <div className={`arena-center-lane ${clashVfx.me ? 'is-clash-flash' : ''}`}>
              {clashVfx.me && (
                <span
                  key={clashVfx.me.key}
                  className="battle-float-pop is-destroy-pop"
                  aria-hidden="true"
                >
                  💥 {clashVfx.me.count > 1 ? `${clashVfx.me.count}体破壊` : '撃破！'}
                </span>
              )}
              <div className="lane-header-row">
                <span className="lane-title my-lane-title">
                  自分のバトル場（ユニット {me.battlefield.length}/{state.rules.maxBattlefieldUnits}）
                </span>
              </div>
              <div className="unit-lane">
                {me.battlefield.length === 0 ? (
                  <div className="unit-lane-empty">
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
                        onClick={() => handleClickUnit(viewerId, u.instanceId)}
                        onZoom={() => openZoomUnit(viewerId, u)}
                        onMouseEnter={() => {
                          setHoveredCard(def);
                          setHoveredUnitRef({ ownerId: viewerId, unitInstanceId: u.instanceId });
                        }}
                      />
                    );
                  })
                )}
              </div>
            </div>

            {/* Player Right Flank: Physical Soul / Graveyard / Deck Piles */}
            <div className="arena-flank-right">
              {renderPilesDock({
                owner: 'me',
                ownerLabel: 'あなた',
                deckCount: myDeckCount,
                graveyard: me.graveyard,
                soulZone: me.soulZone,
                soulCounts: mySoulCounts,
                totalSoul: myTotalSoul,
                colorlessCount: myColorlessInSoul,
                drawPop: drawVfx.me,
                soulPop: soulVfx.me,
              })}
            </div>
          </div>
        </div>

        {/* BOTTOM EDGE: UPGRADED PLAYER HAND TRAY */}
        <div className="hand-tray" data-zone="my-hand" data-count={me.hand.length}>
          <div className="hand-tray-header">
            <div className="hand-tray-title-group">
              <div className="hand-tray-title">
                あなたの手札 ({me.hand.length}枚)
              </div>
              {isMyTurn && !prompt && playableHandCount > 0 && (
                <span className="hand-playable-pill">
                  プレイ可能 {playableHandCount}枚
                </span>
              )}
            </div>
            <span className="hand-tray-zoom-hint">
              🔍 長押しで拡大
            </span>
          </div>

          {isMyTurn && !prompt && (
            selectedHandCard && selectedHandDef ? (
              <div className="hand-action-bar is-active">
                <div className="hand-action-play-group">
                  <span className="hand-selected-name">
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
                  {!selectedPlayCheck.ok && !selectedOverflowCheck.ok && selectedPlayCheck.reason && (
                    <span className="hand-play-reason">
                      ({selectedPlayCheck.reason})
                    </span>
                  )}
                </div>

                <div className="hand-action-secondary-group">
                  <span className="hand-action-divider" aria-hidden="true" />
                  <div className="hand-action-soul-box">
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
                  </div>
                  <button
                    className="btn btn-sm hand-action-cancel-btn"
                    onClick={() => setSelectedHandId(null)}
                  >
                    解除
                  </button>
                </div>
              </div>
            ) : (
              <div className="hand-action-bar is-idle">
                <span className="hand-tray-hint">
                  カードをクリックしてプレイまたはソウルチャージ（長押しで拡大）
                </span>
              </div>
            )
          )}

          <div className={`hand-cards ${me.hand.length >= 6 ? 'is-overlapping' : ''}`}>
            {me.hand.length === 0 ? (
              <div style={{ color: '#64748b', fontSize: 12, padding: 14 }}>手札がありません</div>
            ) : (
              me.hand.map((cardInst, idx) => {
                const def = getCardDef(cardInst.cardId);
                const effCost = getEffectivePlayCost(state, viewerId, def);
                const playCheck = canPlayCard(state, viewerId, cardInst.instanceId);
                const ofCheck = canPlayCardViaOverflow(state, viewerId, cardInst.instanceId);
                const isSelected = selectedHandId === cardInst.instanceId;
                const mid = (me.hand.length - 1) / 2;
                const tiltDeg =
                  me.hand.length <= 2
                    ? 0
                    : Math.max(-4.5, Math.min(4.5, (idx - mid) * 1.1));
                const arcOffsetY =
                  me.hand.length <= 2 ? 0 : Math.min(7, Math.abs(idx - mid) * 1.3);
                return (
                  <div
                    key={cardInst.instanceId}
                    className={`hand-card-slot ${isSelected ? 'is-selected' : ''} ${
                      ofCheck.ok ? 'is-of-ready' : playCheck.ok ? 'is-playable' : ''
                    }`}
                    style={
                      {
                        marginLeft: idx === 0 ? 0 : myHandOverlapPx,
                        '--hand-tilt': `${tiltDeg}deg`,
                        '--hand-arc-y': `${arcOffsetY}px`,
                        zIndex: isSelected ? 35 : idx + 1,
                      } as React.CSSProperties
                    }
                  >
                    <CardView
                      card={def}
                      effectiveCost={effCost}
                      overflowReady={ofCheck.ok}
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
                      onLongPress={() => openZoomCard(def, true)}
                      onMouseEnter={() => {
                        setHoveredCard(def);
                        setHoveredUnitRef(null);
                      }}
                    />
                  </div>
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
                const inspectedArt = getCardArt(inspectedCard.id);
                return inspectedArt ? (
                  <div className="inspector-art-preview">
                    <img
                      src={inspectedArt.src}
                      alt={inspectedCard.name}
                      loading="lazy"
                      decoding="async"
                      style={
                        inspectedArt.objectPosition
                          ? { objectPosition: inspectedArt.objectPosition }
                          : undefined
                      }
                    />
                  </div>
                ) : null;
              })()}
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
              {inspectedKeywords.length > 0 && (
                <div className="keyword-chips" style={{ marginTop: 6 }}>
                  {inspectedKeywords.map((kw) => (
                    <span
                      key={kw}
                      className={`keyword-chip ${
                        kw === 'ブロッカー'
                          ? 'blocker'
                          : kw === '速攻'
                          ? 'haste'
                          : kw === 'オーバーフロー'
                          ? 'overflow'
                          : ''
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
              <CardView
                card={playCutIn.card}
                effectiveKeywords={cutInKeywords}
                overflowReady={playCutIn.viaOverflow}
              />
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
      {state.phase === 'mulligan' && !(isTutorial && tutorialIntroOpen) && (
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
                {isTutorial && (
                  <div className="tutorial-mulligan-tip">
                    🔰 <strong>チュートリアルヒント：</strong>
                    最初は<strong>コスト1〜2の軽いカード</strong>や、ソウルに置きたい色のカードを残すのがおすすめ！
                  </div>
                )}
                <p style={{ margin: '0 0 14px', fontSize: 13, color: '#94a3b8' }}>
                  山札に戻して引き直したいカードを好きな枚数（0〜5枚）クリックで選択してください（長押しで拡大）。
                  <br />
                  先攻：<strong>{state.players[state.firstPlayer].name}</strong>（1ターン目ドローなし・エナジー0開始）
                </p>
                <div
                  className="modal-card-grid"
                  style={{
                    display: 'flex',
                    gap: 10,
                    flexWrap: 'wrap',
                    justifyContent: 'center',
                    marginBottom: 14,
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
                          onLongPress={() => openZoomCard(def, true)}
                          onMouseEnter={() => {
                            setHoveredCard(def);
                            setHoveredUnitRef(null);
                          }}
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
                <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <button className="btn btn-primary" onClick={handleConfirmMulligan}>
                    <Check size={15} />
                    {mulliganSelected.length === 0
                      ? 'このままキープして対戦開始'
                      : `${mulliganSelected.length}枚入れ替えて対戦開始`}
                  </button>
                  {isTutorial && (
                    <button
                      type="button"
                      className="btn tutorial-skip-btn"
                      onClick={() => (onSkipTutorial ?? onExit)()}
                    >
                      チュートリアルをスキップしてホームへ
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* 2. BLOCKER INTERCEPTION MODAL */}
      {isMyPrompt && prompt?.type === 'blocker' && !promptParked && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header-bar">
              <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Shield color="#34d399" /> ブロッカー発動確認
              </h2>
              <button
                className="btn btn-sm btn-park-board"
                onClick={() => {
                  soundEngine.playSe('select');
                  setPromptParked(true);
                }}
              >
                <Minimize2 size={14} /> 盤面を見る（右下に保留）
              </button>
            </div>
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
              className="modal-card-grid"
              style={{
                display: 'flex',
                gap: 12,
                flexWrap: 'wrap',
                justifyContent: 'center',
                margin: '10px 0',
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
                    onZoom={() => openZoomUnit(viewerId, u)}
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
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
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
      {isMyPrompt && prompt?.type === 'selectHandCard' && !promptParked && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header-bar">
              <h2 style={{ margin: 0, fontSize: 18 }}>✨ {prompt.message}</h2>
              <button
                className="btn btn-sm btn-park-board"
                onClick={() => {
                  soundEngine.playSe('select');
                  setPromptParked(true);
                }}
              >
                <Minimize2 size={14} /> 盤面を見る（右下に保留）
              </button>
            </div>
            <div
              className="modal-card-grid"
              style={{
                display: 'flex',
                gap: 10,
                flexWrap: 'wrap',
                justifyContent: 'center',
                margin: '10px 0',
              }}
            >
              {prompt.candidateInstanceIds.map((cid) => {
                const c = me.hand.find((h) => h.instanceId === cid);
                if (!c) return null;
                const def = getCardDef(c.cardId);
                return (
                  <CardView
                    key={cid}
                    card={def}
                    playable
                    onZoom={() => openZoomCard(def)}
                    onLongPress={() => openZoomCard(def, true)}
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

      {/* 4. SELECT GRAVEYARD CARD MODAL (Single revive or Inferno Summon multi-select!) */}
      {isMyPrompt && prompt?.type === 'selectGraveCard' && !promptParked && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header-bar">
              <h2 style={{ margin: 0, fontSize: 18 }}>💀 {prompt.message}</h2>
              <button
                className="btn btn-sm btn-park-board"
                onClick={() => {
                  soundEngine.playSe('select');
                  setPromptParked(true);
                }}
              >
                <Minimize2 size={14} /> 盤面を見る（右下に保留）
              </button>
            </div>
            <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 0 }}>
              選択中: {graveSelected.length} / 最大 {prompt.maxSelect}枚
            </p>
            <div
              className="modal-card-grid"
              style={{
                display: 'flex',
                gap: 10,
                flexWrap: 'wrap',
                justifyContent: 'center',
                margin: '10px 0',
              }}
            >
              {prompt.candidateInstanceIds.map((cid) => {
                const c = me.graveyard.find((g) => g.instanceId === cid);
                if (!c) return null;
                const def = getCardDef(c.cardId);
                const isSel = graveSelected.includes(cid);
                return (
                  <CardView
                    key={cid}
                    card={def}
                    selected={isSel}
                    playable={!isSel && graveSelected.length < prompt.maxSelect}
                    onZoom={() => openZoomCard(def)}
                    onMouseEnter={() => setHoveredCard(def)}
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
      {isMyPrompt && prompt?.type === 'selectSoulCard' && !promptParked && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header-bar">
              <h2 style={{ margin: 0, fontSize: 18 }}>
                {prompt.effect.type === 'cheatPlayFromSoul' ? '🌿' : '✨'} {prompt.message}
              </h2>
              <button
                className="btn btn-sm btn-park-board"
                onClick={() => {
                  soundEngine.playSe('select');
                  setPromptParked(true);
                }}
              >
                <Minimize2 size={14} /> 盤面を見る（右下に保留）
              </button>
            </div>
            <p style={{ margin: '0 0 10px', fontSize: 12, color: '#94a3b8' }}>
              {prompt.effect.type === 'cheatPlayFromSoul'
                ? '選択したユニットをソウルから取り除き、バトル場に出します（登場時効果は発動しません）。'
                : '選択したカードをソウルから手札に戻します。'}
            </p>
            <div
              className="modal-card-grid"
              style={{
                display: 'flex',
                gap: 10,
                flexWrap: 'wrap',
                justifyContent: 'center',
                margin: '10px 0',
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
                    onZoom={() => openZoomCard(def)}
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

      {/* 5b. SELECT DECK CARD MODAL (Pink Deck Recruit: セレナ / プリマドンナ) */}
      {isMyPrompt && prompt?.type === 'selectDeck' && !promptParked && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="modal-header-bar">
              <h2 style={{ margin: 0, fontSize: 18 }}>🌸 {prompt.message}</h2>
              <button
                className="btn btn-sm btn-park-board"
                onClick={() => {
                  soundEngine.playSe('select');
                  setPromptParked(true);
                }}
              >
                <Minimize2 size={14} /> 盤面を見る（右下に保留）
              </button>
            </div>
            <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 0 }}>
              選択中: {deckSelected.length} / 最大 {prompt.maxSelect}体（選択後、山札は自動でシャッフルされます／登場時効果は発動しません）
            </p>
            <div
              className="modal-card-grid"
              style={{
                display: 'flex',
                gap: 10,
                flexWrap: 'wrap',
                justifyContent: 'center',
                margin: '10px 0',
              }}
            >
              {prompt.candidateCards.map((c) => {
                const def = getCardDef(c.cardId);
                const isSel = deckSelected.includes(c.instanceId);
                return (
                  <CardView
                    key={c.instanceId}
                    card={def}
                    selected={isSel}
                    playable={!isSel && deckSelected.length < prompt.maxSelect}
                    onZoom={() => openZoomCard(def)}
                    onMouseEnter={() => setHoveredCard(def)}
                    onClick={() => {
                      soundEngine.playSe('select');
                      if (prompt.maxSelect === 1) {
                        setDeckSelected((prev) =>
                          prev.includes(c.instanceId) ? [] : [c.instanceId]
                        );
                      } else {
                        setDeckSelected((prev) =>
                          prev.includes(c.instanceId)
                            ? prev.filter((x) => x !== c.instanceId)
                            : prev.length < prompt.maxSelect
                            ? [...prev, c.instanceId]
                            : prev
                        );
                      }
                    }}
                  />
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
              {prompt.maxSelect > 1 && prompt.candidateCards.length > 0 && (
                <button
                  className="btn btn-gold"
                  onClick={() =>
                    setDeckSelected(
                      prompt.candidateCards.slice(0, prompt.maxSelect).map((c) => c.instanceId)
                    )
                  }
                >
                  最大数を選択 ({prompt.maxSelect}体)
                </button>
              )}
              <button
                className="btn btn-primary"
                disabled={deckSelected.length === 0 && !prompt.optional}
                onClick={() => {
                  onAction({
                    type: 'RESPOND_SELECT_DECK',
                    playerId: viewerId,
                    instanceIds: deckSelected,
                  });
                  setDeckSelected([]);
                }}
              >
                <Check size={14} /> 決定 ({deckSelected.length}体)
              </button>
              {prompt.optional && (
                <button
                  className="btn"
                  onClick={() => {
                    setDeckSelected([]);
                    onAction({
                      type: 'RESPOND_SELECT_DECK',
                      playerId: viewerId,
                      instanceIds: [],
                    });
                  }}
                >
                  選ばずにスキップ
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 6. ZONE INSPECTOR MODAL */}
      {inspectZone && !inspectZoneParked && (
        <div className="modal-backdrop" onClick={() => setInspectZone(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-bar">
              <h3 style={{ margin: 0 }}>{inspectZone.title}</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-sm btn-park-board"
                  onClick={() => {
                    soundEngine.playSe('select');
                    setInspectZoneParked(true);
                  }}
                >
                  <Minimize2 size={14} /> 盤面を見る（右下に保留）
                </button>
                <button className="btn btn-sm" onClick={() => setInspectZone(null)}>
                  <X size={14} /> 閉じる
                </button>
              </div>
            </div>
            {inspectZone.cards.length === 0 ? (
              <p style={{ color: '#94a3b8', textAlign: 'center', padding: 20 }}>
                カードはありません。
              </p>
            ) : (
              <div
                className="modal-card-grid"
                style={{
                  display: 'flex',
                  gap: 10,
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                }}
              >
                {inspectZone.cards.map((c) => {
                  const def = getCardDef(c.cardId);
                  return (
                    <CardView
                      key={c.instanceId}
                      card={def}
                      size="compact"
                      onClick={() => openZoomCard(def)}
                      onZoom={() => openZoomCard(def)}
                      onMouseEnter={() => setHoveredCard(def)}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PARKED BOTTOM-RIGHT DOCKS (Prompt & Zone Inspector) */}
      {((isMyPrompt &&
        prompt &&
        promptParked &&
        (prompt.type === 'blocker' ||
          prompt.type === 'selectHandCard' ||
          prompt.type === 'selectGraveCard' ||
          prompt.type === 'selectSoulCard' ||
          prompt.type === 'selectDeck')) ||
        (inspectZone && inspectZoneParked)) && (
        <div className="parked-dock-stack">
          {isMyPrompt &&
            prompt &&
            promptParked &&
            prompt.type !== 'selectUnit' && (
              <div className="parked-modal-dock">
                <div style={{ fontSize: 12.5, fontWeight: 900, color: '#fde047' }}>
                  保留中：
                  {prompt.type === 'blocker'
                    ? 'ブロッカー選択'
                    : prompt.type === 'selectGraveCard'
                    ? '墓地回収 / 蘇生選択'
                    : prompt.type === 'selectSoulCard'
                    ? 'ソウル選択'
                    : prompt.type === 'selectDeck'
                    ? '山札リクルート選択'
                    : '手札選択'}
                </div>
                <div style={{ fontSize: 11.5, color: '#cbd5e1', lineHeight: 1.4 }}>
                  盤面・エナジー・各カード詳細（クリックで拡大）を確認できます。
                </div>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    soundEngine.playSe('select');
                    setPromptParked(false);
                  }}
                >
                  <Maximize2 size={14} /> 選択画面に戻る
                </button>
              </div>
            )}

          {inspectZone && inspectZoneParked && (
            <div className="parked-modal-dock zone-dock">
              <div style={{ fontSize: 12, fontWeight: 800, color: '#e9d5ff' }}>
                保留中：{inspectZone.title}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn btn-primary btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => {
                    soundEngine.playSe('select');
                    setInspectZoneParked(false);
                  }}
                >
                  <Maximize2 size={13} /> 選択画面に戻る
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setInspectZone(null);
                    setInspectZoneParked(false);
                  }}
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 7. CONFIRM PLAY / PASS TURN MODAL (Anti-Cheat Meta Warning &/or Turn-Pass Warning) */}
      {confirmPassAction && (
        <div
          className="modal-backdrop confirm-modal-backdrop"
          onClick={() => setConfirmPassAction(null)}
        >
          <div
            className="modal-card"
            style={{
              maxWidth: 480,
              textAlign: 'center',
              borderColor: confirmPassAction.antiCheatWarning
                ? 'rgba(244, 63, 94, 0.72)'
                : 'rgba(251, 191, 36, 0.65)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10 }}>
              <AlertTriangle
                size={36}
                color={confirmPassAction.antiCheatWarning ? '#fb7185' : '#fbbf24'}
              />
            </div>

            {confirmPassAction.antiCheatWarning ? (
              <>
                <h3 style={{ margin: '0 0 10px', fontSize: 17, lineHeight: 1.5, color: '#fda4af' }}>
                  {confirmPassAction.antiCheatWarning.message}
                </h3>
                <p style={{ margin: '0 0 14px', fontSize: 12.5, color: '#cbd5e1', lineHeight: 1.6 }}>
                  相手のバトル場に踏み倒しメタ「
                  <strong>{confirmPassAction.antiCheatWarning.metaCardName}</strong>」が存在します。
                  <br />
                  {confirmPassAction.antiCheatWarning.category === 'deploy'
                    ? '※「バトル場に出す」効果のため登場時効果も発動せず山札の下に送られます。'
                    : '※登場時効果がある場合は解決後に山札の下に送られます。'}
                </p>
                {confirmPassAction.turnPassWarning && (
                  <div
                    style={{
                      margin: '0 0 16px',
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'rgba(251, 191, 36, 0.12)',
                      border: '1px solid rgba(251, 191, 36, 0.45)',
                      textAlign: 'left',
                    }}
                  >
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 800,
                        color: '#fef08a',
                        marginBottom: 4,
                        lineHeight: 1.45,
                      }}
                    >
                      ⚠ {confirmPassAction.turnPassWarning.message}
                    </div>
                    <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.5 }}>
                      {confirmPassAction.turnPassWarning.hasAttackableUnit && (
                        <div>
                          ・攻撃可能な自分のユニットが{' '}
                          <strong>{confirmPassAction.turnPassWarning.attackableCount}体</strong>{' '}
                          います。
                        </div>
                      )}
                      {confirmPassAction.turnPassWarning.hasUnspentSoulCharge && (
                        <div>・このターンはまだソウルチャージを行っていません。</div>
                      )}
                      {confirmPassAction.kind === 'playCard' && (
                        <div>
                          ・「{confirmPassAction.cardName}」をプレイするとエナジーが相手側に渡ります。
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : (
              confirmPassAction.turnPassWarning && (
                <>
                  <h3
                    style={{ margin: '0 0 10px', fontSize: 17, lineHeight: 1.5, color: '#fef08a' }}
                  >
                    {confirmPassAction.turnPassWarning.message}
                  </h3>
                  <p
                    style={{ margin: '0 0 18px', fontSize: 12.5, color: '#cbd5e1', lineHeight: 1.6 }}
                  >
                    {confirmPassAction.turnPassWarning.hasAttackableUnit && (
                      <>
                        攻撃可能な自分のユニットが{' '}
                        <strong>{confirmPassAction.turnPassWarning.attackableCount}体</strong>{' '}
                        います。
                      </>
                    )}
                    {confirmPassAction.turnPassWarning.hasAttackableUnit &&
                      confirmPassAction.turnPassWarning.hasUnspentSoulCharge && <br />}
                    {confirmPassAction.turnPassWarning.hasUnspentSoulCharge && (
                      <>
                        このターンはまだソウルチャージ（手札1枚をソウルに置いて1ドロー）を行っていません。
                      </>
                    )}
                    {confirmPassAction.kind === 'playCard' && (
                      <>
                        <br />「{confirmPassAction.cardName}」をプレイするとエナジーが相手側に渡ります。
                      </>
                    )}
                  </p>
                </>
              )
            )}

            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button className="btn btn-gold" onClick={handleConfirmPassTurn}>
                {confirmPassAction.antiCheatWarning && confirmPassAction.turnPassWarning
                  ? 'はい、プレイしてターンを渡す'
                  : confirmPassAction.antiCheatWarning
                  ? confirmPassAction.kind === 'playCard' && confirmPassAction.useOverflow
                    ? 'はい、OF発動する'
                    : 'はい、プレイする'
                  : 'はい、ターンを渡す'}
              </button>
              <button className="btn" onClick={() => setConfirmPassAction(null)}>
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 8. ZOOMED CARD DETAIL MODAL (Battlefield Units, Fields, and Inspected Cards) */}
      {zoomedCard &&
        (() => {
          const liveUnit =
            zoomedCard.kind === 'unit'
              ? state.players[zoomedCard.ownerId].battlefield.find(
                  (u) => u.instanceId === zoomedCard.unitInstanceId
                ) ?? null
              : null;
          const card = zoomedCard.card;
          const meta = COLOR_META[card.color];
          const basePower = card.power ?? 0;
          const effPower =
            zoomedCard.kind === 'unit' && liveUnit
              ? getUnitEffectivePower(state, zoomedCard.ownerId, liveUnit)
              : basePower;
          const effKeywords =
            zoomedCard.kind === 'unit' && liveUnit
              ? getUnitKeywords(state, zoomedCard.ownerId, liveUnit)
              : card.keywords;
          const effCost = getEffectivePlayCost(
            state,
            zoomedCard.kind === 'card' ? viewerId : zoomedCard.ownerId,
            card
          );
          const req = getEffectiveSoulReq(card);
          const reqCols = BASE_COLORS.filter((c) => (req[c] ?? 0) > 0);
          const permMod = liveUnit?.powerMod ?? 0;
          const turnMod = liveUnit?.turnPowerMod ?? 0;
          const passiveMod = liveUnit ? effPower - basePower - permMod - turnMod : 0;
          const canAttackFromZoom = Boolean(
            zoomedCard.kind === 'unit' &&
              zoomedCard.ownerId === viewerId &&
              liveUnit &&
              isMyTurn &&
              !prompt &&
              canUnitAttack(state, viewerId, liveUnit)
          );

          return (
            <div
              className="modal-backdrop zoom-modal-backdrop"
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) {
                  ignoreNextZoomBackdropClickRef.current = false;
                }
              }}
              onClick={() => {
                if (ignoreNextZoomBackdropClickRef.current) {
                  ignoreNextZoomBackdropClickRef.current = false;
                  return;
                }
                setZoomedCard(null);
              }}
            >
              <div
                className="modal-card zoom-modal-card"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="modal-header-bar">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {zoomedCard.kind !== 'card' && (
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 900,
                          padding: '2px 8px',
                          borderRadius: 6,
                          background:
                            zoomedCard.ownerId === viewerId
                              ? 'rgba(56, 189, 248, 0.2)'
                              : 'rgba(244, 63, 94, 0.2)',
                          border: `1px solid ${
                            zoomedCard.ownerId === viewerId ? '#38bdf8' : '#fb7185'
                          }`,
                          color: zoomedCard.ownerId === viewerId ? '#7dd3fc' : '#fda4af',
                        }}
                      >
                        {zoomedCard.ownerId === viewerId ? '自分のバトル場' : '相手のバトル場'}
                      </span>
                    )}
                    <span style={{ fontSize: 12, fontWeight: 800, color: meta.hex }}>
                      {card.cardClass} / {meta.label}
                    </span>
                    <span className="card-type-pill">{CARD_TYPE_LABEL[card.type]}</span>
                    <span className={`rarity-badge rarity-${card.rarity}`}>{card.rarity}</span>
                  </div>
                  <button className="btn btn-sm" onClick={() => setZoomedCard(null)}>
                    <X size={14} /> 閉じる
                  </button>
                </div>

                <div className="zoom-modal-layout">
                  <div className="zoom-card-showcase">
                    <div className="zoom-card-scale">
                      <CardView
                        card={card}
                        unit={liveUnit ?? undefined}
                        size="zoom"
                        effectiveCost={effCost}
                        effectivePower={card.type === 'unit' ? effPower : undefined}
                        effectiveKeywords={effKeywords}
                      />
                    </div>
                  </div>

                  <div>
                    <h2 style={{ margin: '0 0 8px', fontSize: 22, lineHeight: 1.25 }}>
                      {card.name}
                    </h2>

                    <div
                      style={{
                        display: 'flex',
                        gap: 12,
                        flexWrap: 'wrap',
                        fontSize: 13,
                        fontWeight: 800,
                        color: '#e2e8f0',
                      }}
                    >
                      <span>
                        コスト: {card.cost}
                        {effCost !== card.cost && (
                          <strong
                            style={{
                              marginLeft: 5,
                              color: effCost < card.cost ? '#34d399' : '#fda4af',
                            }}
                          >
                            (現在 {effCost})
                          </strong>
                        )}
                      </span>
                      {reqCols.length > 0 && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          必要ソウル:
                          {reqCols.map((c) => (
                            <span
                              key={c}
                              className="soul-pip"
                              style={{ borderColor: COLOR_META[c].hex, fontSize: 11 }}
                            >
                              <span
                                className="soul-dot"
                                style={{ background: COLOR_META[c].hex }}
                              />
                              {COLOR_META[c].jpColor}
                              {req[c]}
                            </span>
                          ))}
                        </span>
                      )}
                    </div>

                    {/* Power & Breakdown for Units */}
                    {card.type === 'unit' && (
                      <div className="zoom-power-breakdown">
                        <span
                          className={`power-badge ${
                            liveUnit && effPower > basePower
                              ? 'buffed'
                              : liveUnit && effPower < basePower
                              ? 'debuffed'
                              : ''
                          }`}
                          style={{ marginLeft: 0, fontSize: 16, padding: '4px 10px' }}
                        >
                          現在パワー {effPower}
                        </span>
                        <span style={{ color: '#cbd5e1', fontWeight: 700 }}>
                          基本 {basePower}
                          {liveUnit && permMod !== 0 && (
                            <span style={{ color: permMod > 0 ? '#6ee7b7' : '#fda4af' }}>
                              {' '}
                              / 永続 {permMod > 0 ? `+${permMod}` : permMod}
                            </span>
                          )}
                          {liveUnit && turnMod !== 0 && (
                            <span style={{ color: turnMod > 0 ? '#fde047' : '#fda4af' }}>
                              {' '}
                              / ターン中 {turnMod > 0 ? `+${turnMod}` : turnMod}
                            </span>
                          )}
                          {liveUnit && passiveMod !== 0 && (
                            <span style={{ color: passiveMod > 0 ? '#7dd3fc' : '#fda4af' }}>
                              {' '}
                              / パッシブ {passiveMod > 0 ? `+${passiveMod}` : passiveMod}
                            </span>
                          )}
                        </span>
                      </div>
                    )}

                    {/* Keywords & Active Unit Statuses */}
                    {(effKeywords.length > 0 || liveUnit) && (
                      <div
                        style={{
                          display: 'flex',
                          gap: 6,
                          flexWrap: 'wrap',
                          marginTop: 10,
                          alignItems: 'center',
                        }}
                      >
                        {effKeywords.map((kw) => (
                          <span
                            key={kw}
                            className={`keyword-chip ${
                              kw === 'ブロッカー'
                                ? 'blocker'
                                : kw === '速攻'
                                ? 'haste'
                                : kw === 'オーバーフロー'
                                ? 'overflow'
                                : ''
                            }`}
                            style={{ fontSize: 11, padding: '2px 7px' }}
                          >
                            {kw === 'ブロッカー'
                              ? '🛡ブロッカー'
                              : kw === '速攻'
                              ? '⚡速攻'
                              : '✦オーバーフロー'}
                          </span>
                        ))}
                        {liveUnit && (
                          <>
                            <span
                              className={`status-tag ${liveUnit.tapped ? 'tapped-tag' : ''}`}
                              style={{
                                fontSize: 11,
                                padding: '2px 7px',
                                color: liveUnit.tapped ? '#f87171' : '#6ee7b7',
                                borderColor: liveUnit.tapped ? '#ef4444' : '#34d399',
                              }}
                            >
                              {liveUnit.tapped ? 'タップ中' : 'アンタップ'}
                            </span>
                            {liveUnit.summoningSick && !effKeywords.includes('速攻') && (
                              <span
                                className="status-tag sick"
                                style={{ fontSize: 11, padding: '2px 7px' }}
                              >
                                召喚酔い
                              </span>
                            )}
                            {liveUnit.skipNextUntap && (
                              <span
                                className="status-tag frozen-tag"
                                style={{ fontSize: 11, padding: '2px 7px' }}
                              >
                                ❄ 凍結中（次ターン開始時アンタップ不可）
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    {/* Full Effect Text */}
                    <div
                      style={{
                        marginTop: 12,
                        padding: 12,
                        borderRadius: 10,
                        background: 'rgba(5, 8, 18, 0.78)',
                        border: '1px solid rgba(148, 163, 184, 0.25)',
                        fontSize: 13.5,
                        lineHeight: 1.65,
                        color: '#f1f5f9',
                      }}
                    >
                      {card.text}
                    </div>

                    {card.flavor && (
                      <div
                        style={{
                          marginTop: 8,
                          fontSize: 12,
                          fontStyle: 'italic',
                          color: '#94a3b8',
                        }}
                      >
                        “{card.flavor}”
                      </div>
                    )}

                    {/* Quick Attack Action inside Zoom Modal for attackable friendly units */}
                    <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
                      {canAttackFromZoom && liveUnit && (
                        <button
                          className="btn btn-primary"
                          onClick={() => {
                            soundEngine.playSe('select');
                            setSelectedHandId(null);
                            setSelectedAttackerId(liveUnit.instanceId);
                            setZoomedCard(null);
                          }}
                        >
                          <Swords size={15} /> ⚔ このユニットで攻撃する
                        </button>
                      )}
                      <button className="btn" onClick={() => setZoomedCard(null)}>
                        閉じる
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

      {/* 9. GAMEOVER RESULT MODAL */}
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
            {mode === 'pvp' && (pvpRatingResult || pvpMatchMode) && (() => {
              const resolvedMode = pvpRatingResult?.matchMode ?? pvpMatchMode ?? 'casual';
              const modeInfo = PVP_MODE_META[resolvedMode];
              const beforeTier = pvpRatingResult ? RANK_TIER_MAP[pvpRatingResult.tierBefore] : null;
              const afterTier = pvpRatingResult ? RANK_TIER_MAP[pvpRatingResult.tierAfter] : null;
              const delta = pvpRatingResult?.ratingDelta ?? 0;
              const deltaLabel = delta > 0 ? `+${delta}` : delta < 0 ? `${delta}` : '±0';
              return (
                <div className="pvp-result-summary">
                  <div className={`pvp-hud-mode-badge mode-${resolvedMode}`} style={{ marginBottom: 10 }}>
                    <span>{modeInfo.icon}</span>
                    <span>{modeInfo.label}</span>
                  </div>

                  {pvpRatingResult && resolvedMode === 'ranked' && afterTier && beforeTier ? (
                    <div className="pvp-result-rating-card">
                      {pvpRatingResult.promoted && (
                        <div className="pvp-rankup-banner">
                          <span>🎉 ランクアップ！</span>
                          <span>
                            {beforeTier.emblem} {beforeTier.name} → {afterTier.emblem}{' '}
                            {afterTier.name}
                          </span>
                        </div>
                      )}
                      <div className="pvp-result-tier-row">
                        <span
                          className="pvp-tier-pill"
                          style={{
                            background: afterTier.badgeBg,
                            borderColor: afterTier.borderColor,
                            color: afterTier.color,
                          }}
                        >
                          {afterTier.emblem} {afterTier.name}
                        </span>
                        {pvpRatingResult.won && pvpRatingResult.winStreak >= 2 && (
                          <span className="pvp-streak-chip">
                            🔥 {pvpRatingResult.winStreak}連勝！
                          </span>
                        )}
                      </div>
                      <div className="pvp-result-rating-numbers font-display">
                        <span className="pvp-rating-before">{pvpRatingResult.ratingBefore}</span>
                        <span className="pvp-rating-arrow">→</span>
                        <span className="pvp-rating-after">{pvpRatingResult.ratingAfter}</span>
                        <span
                          className={`pvp-rating-delta ${
                            delta > 0 ? 'delta-up' : delta < 0 ? 'delta-down' : 'delta-flat'
                          }`}
                        >
                          ({deltaLabel})
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="pvp-unranked-note">レート変動なし</div>
                  )}

                  {pvpRatingResult && pvpRatingResult.coinReward > 0 && (
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '7px 16px',
                        borderRadius: 999,
                        background: 'rgba(251, 191, 36, 0.2)',
                        border: '1px solid #facc15',
                        color: '#fef08a',
                        fontWeight: 900,
                        marginTop: 10,
                        fontSize: 13.5,
                      }}
                    >
                      <Coins size={16} /> +{pvpRatingResult.coinReward} コイン獲得！
                    </div>
                  )}
                </div>
              );
            })()}
            {resultBanner && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 18px',
                  borderRadius: 999,
                  background:
                    state.winner === viewerId
                      ? 'rgba(251, 191, 36, 0.2)'
                      : 'rgba(244, 63, 94, 0.18)',
                  border:
                    state.winner === viewerId
                      ? '1px solid #facc15'
                      : '1px solid rgba(251, 113, 133, 0.6)',
                  color: state.winner === viewerId ? '#fef08a' : '#fecdd3',
                  fontWeight: 900,
                  marginBottom: 18,
                  fontSize: 13.5,
                }}
              >
                {resultBanner}
              </div>
            )}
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
              <button className={onRematch ? 'btn' : 'btn btn-gold'} onClick={onExit}>
                {exitLabel ?? 'ロビーに戻る'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
