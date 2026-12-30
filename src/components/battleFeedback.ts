import { CARD_MAP, parseLogTextWithCards } from '../../shared/cards';
import { opponentOf } from '../../shared/engine';
import {
  CardDef,
  ClientGameState,
  GameAction,
  GameState,
  LogEntry,
  PlayerId,
  PlayerState,
  SanitizedPlayerState,
} from '../../shared/types';

export type BattleSide = 'me' | 'opp';

export interface SideAmountEvent {
  side: BattleSide;
  amount: number;
}

export interface LifeDamageEvent {
  side: BattleSide;
  amount: number;
  heavy: boolean;
}

export interface ActionToastPayload {
  tone: 'opp' | 'me' | 'damage' | 'heal' | 'energy' | 'soul' | 'clash';
  icon: string;
  text: string;
}

export interface BattleFeedbackDelta {
  draws: SideAmountEvent[];
  energyGain: SideAmountEvent | null;
  energyShifted: BattleSide | null;
  lifeDamages: LifeDamageEvent[];
  lifeHeals: SideAmountEvent[];
  soulCharges: SideAmountEvent[];
  hasAttack: boolean;
  attackingUnitId: string | null;
  destroyedMyCount: number;
  destroyedOppCount: number;
  latestPlayLog: LogEntry | null;
  hasOverflowLog: boolean;
  turnChanged: boolean;
  actionToast: ActionToastPayload | null;
}

function getHandCount(player: PlayerState | SanitizedPlayerState): number {
  return 'handCount' in player ? player.handCount : player.hand.length;
}

function getDeckCount(player: PlayerState | SanitizedPlayerState): number {
  return 'deckCount' in player ? player.deckCount : player.deck.length;
}

function sideOf(pid: PlayerId, viewerId: PlayerId): BattleSide {
  return pid === viewerId ? 'me' : 'opp';
}

function resolveCardFromLog(log: LogEntry): CardDef | undefined {
  if (log.cardId && CARD_MAP[log.cardId]) {
    return CARD_MAP[log.cardId];
  }
  return parseLogTextWithCards(log.text).find((seg) => seg.card)?.card;
}

/**
 * Computes a calm, comfortable DCG CPU step delay (ms) based on the current game state
 * and the previous CPU action type so every turn banner, soul charge, card play cut-in,
 * attack clash, life damage popup, and turn handoff is effortless to read.
 */
export function computeCpuStepDelayMs(
  state: GameState,
  lastCpuActionType: GameAction['type'] | 'PLAY_OVERFLOW' | null = null,
  isTutorial = false
): number {
  if (state.phase === 'mulligan') {
    return 300;
  }

  const tutorialBonus = isTutorial ? 150 : 0;

  if (state.pendingPrompt !== null) {
    return 1150 + tutorialBonus;
  }

  const lastLog = state.logs.length > 0 ? state.logs[state.logs.length - 1] : null;
  if (lastLog?.kind === 'turn') {
    return 1150 + tutorialBonus;
  }

  if (lastCpuActionType === 'PLAY_OVERFLOW') {
    return 1650 + tutorialBonus;
  }

  if (lastCpuActionType === 'ATTACK' || lastCpuActionType === 'RESPOND_BLOCKER') {
    return 1550 + tutorialBonus;
  }

  if (lastCpuActionType === 'PLAY_CARD') {
    return 1450 + tutorialBonus;
  }

  if (lastCpuActionType === 'SOUL_CHARGE') {
    return 1200 + tutorialBonus;
  }

  if (lastCpuActionType === 'END_TURN') {
    return 1150 + tutorialBonus;
  }

  if (lastLog?.kind === 'combat') {
    return 1550 + tutorialBonus;
  }

  if (lastLog?.kind === 'play') {
    return 1450 + tutorialBonus;
  }

  // Turn start / initial think beat or simple setup step
  return 1150 + tutorialBonus;
}

/**
 * Pure state-delta detector comparing two consecutive GameState / ClientGameState
 * snapshots. Works identically across CPU battles, Spiral Tower, Tutorial, and Online PvP.
 */
export function detectBattleFeedback(
  prev: GameState | ClientGameState,
  next: GameState | ClientGameState,
  viewerId: PlayerId
): BattleFeedbackDelta {
  const empty: BattleFeedbackDelta = {
    draws: [],
    energyGain: null,
    energyShifted: null,
    lifeDamages: [],
    lifeHeals: [],
    soulCharges: [],
    hasAttack: false,
    attackingUnitId: null,
    destroyedMyCount: 0,
    destroyedOppCount: 0,
    latestPlayLog: null,
    hasOverflowLog: false,
    turnChanged: false,
    actionToast: null,
  };

  if (prev.phase === 'gameover') {
    return empty;
  }

  const oppId = opponentOf(viewerId);
  const prevLastLogId = prev.logs.length > 0 ? prev.logs[prev.logs.length - 1].id : 0;
  const newLogs = next.logs.filter((l) => l.id > prevLastLogId);

  const playLogs = newLogs.filter((l) => l.kind === 'play');
  const latestPlayLog = playLogs.length > 0 ? playLogs[playLogs.length - 1] : null;
  const hasOverflowLog = playLogs.some(
    (l) => l.viaOverflow || l.text.includes('オーバーフロー(OF)')
  );

  const turnChanged =
    next.phase === 'main' &&
    (prev.phase !== 'main' ||
      next.turnNumber > prev.turnNumber ||
      next.activePlayer !== prev.activePlayer);

  // Ignore pure mulligan swaps before main phase begins
  if (prev.phase === 'mulligan' && next.phase === 'mulligan') {
    return empty;
  }

  // 1. Life Damage & Life Heal deltas
  const lifeDamages: LifeDamageEvent[] = [];
  const lifeHeals: SideAmountEvent[] = [];
  for (const pid of [0, 1] as PlayerId[]) {
    const delta = next.players[pid].life - prev.players[pid].life;
    if (delta < 0) {
      const amount = -delta;
      lifeDamages.push({
        side: sideOf(pid, viewerId),
        amount,
        heavy: amount >= 6,
      });
    } else if (delta > 0) {
      lifeHeals.push({
        side: sideOf(pid, viewerId),
        amount: delta,
      });
    }
  }

  // 2. Soul Charge deltas
  const soulCharges: SideAmountEvent[] = [];
  for (const pid of [0, 1] as PlayerId[]) {
    const soulDelta = next.players[pid].soulZone.length - prev.players[pid].soulZone.length;
    if (soulDelta > 0) {
      soulCharges.push({
        side: sideOf(pid, viewerId),
        amount: soulDelta,
      });
    }
  }

  // 3. Draw deltas (combines log precision for cantrips/SC + state-delta fallback)
  const draws: SideAmountEvent[] = [];
  if (prev.phase === 'main') {
    for (const pid of [0, 1] as PlayerId[]) {
      const prevDeck = getDeckCount(prev.players[pid]);
      const nextDeck = getDeckCount(next.players[pid]);
      const prevHand = getHandCount(prev.players[pid]);
      const nextHand = getHandCount(next.players[pid]);
      const deckDrop = Math.max(0, prevDeck - nextDeck);
      const handGain = Math.max(0, nextHand - prevHand);

      let drawnFromLogs = 0;
      for (const log of newLogs) {
        if (log.playerId !== pid) continue;
        const m = log.text.match(/(\d+)枚ドロー/);
        if (m) {
          drawnFromLogs += Number(m[1]);
        }
      }

      // Mandatory 1-card turn-start draw (Turn 2+) has no dedicated "ドロー" log line
      const gotMandatoryTurnDraw =
        turnChanged && next.turnNumber > 1 && next.activePlayer === pid && deckDrop > 0;

      let totalDrawn = drawnFromLogs + (gotMandatoryTurnDraw ? 1 : 0);

      // Pure snapshot fallback when logs aren't populated (e.g. synthetic state diff)
      if (totalDrawn === 0 && newLogs.length === 0 && deckDrop > 0 && handGain > 0) {
        totalDrawn = Math.min(deckDrop, handGain);
      }

      // Clamp to actual deck decrease if deck shrunk (protects against empty deck)
      if (totalDrawn > 0 && deckDrop > 0) {
        totalDrawn = Math.min(totalDrawn, deckDrop);
      }

      if (totalDrawn > 0) {
        draws.push({
          side: sideOf(pid, viewerId),
          amount: totalDrawn,
        });
      }
    }
  }

  // 4. Energy Gain & Energy Gauge Shift deltas
  let energyGain: SideAmountEvent | null = null;
  let energyShifted: BattleSide | null = null;

  if (prev.phase === 'main') {
    let loggedGainAmount = 0;
    let loggedGainPlayer: PlayerId | null = null;
    for (const log of newLogs) {
      // Ignore manual turn-pass message ("相手にエナジー+2")
      if (log.text.includes('相手にエナジー+')) continue;
      const m = log.text.match(/エナジー(?:が)?\+(\d+)/);
      if (m) {
        loggedGainAmount += Number(m[1]);
        loggedGainPlayer = log.playerId ?? next.activePlayer;
      }
    }

    if (loggedGainAmount > 0 && loggedGainPlayer !== null) {
      energyGain = {
        side: sideOf(loggedGainPlayer, viewerId),
        amount: loggedGainAmount,
      };
    } else if (
      !turnChanged &&
      prev.activePlayer === next.activePlayer &&
      next.memory > prev.memory
    ) {
      // Pure state-delta fallback (e.g., synthetic tests or direct memory increase)
      energyGain = {
        side: sideOf(next.activePlayer, viewerId),
        amount: next.memory - prev.memory,
      };
    }

    const prevViewerMem = prev.activePlayer === viewerId ? prev.memory : -prev.memory;
    const nextViewerMem = next.activePlayer === viewerId ? next.memory : -next.memory;
    if (prevViewerMem !== nextViewerMem) {
      energyShifted = nextViewerMem > prevViewerMem ? 'me' : 'opp';
    }
  }

  // 5. Attack / Clash & Unit Destruction deltas
  const hasAttack =
    newLogs.some(
      (l) =>
        l.text.includes('攻撃宣言') ||
        l.text.includes('ダイレクトアタック') ||
        l.text.includes('バトル発生')
    ) ||
    (prev.pendingPrompt?.type === 'blocker' && next.pendingPrompt === null);

  let attackingUnitId: string | null = null;
  if (hasAttack) {
    for (const pid of [0, 1] as PlayerId[]) {
      const prevMap = new Map(prev.players[pid].battlefield.map((u) => [u.instanceId, u]));
      for (const u of next.players[pid].battlefield) {
        const before = prevMap.get(u.instanceId);
        if (before && !before.tapped && u.tapped) {
          attackingUnitId = u.instanceId;
          break;
        }
      }
      if (attackingUnitId) break;
    }
  }

  const countDestroyedFor = (pid: PlayerId): number => {
    const prevBoardIds = new Set(prev.players[pid].battlefield.map((u) => u.instanceId));
    const nextBoardIds = new Set(next.players[pid].battlefield.map((u) => u.instanceId));
    const prevGraveIds = new Set(prev.players[pid].graveyard.map((c) => c.instanceId));
    let count = 0;
    for (const g of next.players[pid].graveyard) {
      if (!prevGraveIds.has(g.instanceId) && prevBoardIds.has(g.instanceId) && !nextBoardIds.has(g.instanceId)) {
        count++;
      }
    }
    return count;
  };

  let destroyedMyCount = countDestroyedFor(viewerId);
  let destroyedOppCount = countDestroyedFor(oppId);
  if (destroyedMyCount === 0 && destroyedOppCount === 0) {
    const destroyLogs = newLogs.filter((l) => l.text.includes('が破壊され'));
    if (destroyLogs.length > 0) {
      // Attribute fallback destroy count if graveyard comparison didn't capture it
      const oppName = next.players[oppId].name;
      for (const dl of destroyLogs) {
        if (dl.text.includes(oppName)) {
          destroyedOppCount++;
        } else {
          destroyedMyCount++;
        }
      }
    }
  }

  // 6. Unobtrusive Action Banner / Mini-Feed Toast
  let actionToast: ActionToastPayload | null = null;
  const oppName = next.players[oppId].name;
  const meName = next.players[viewerId].name;
  const oppSoulCharge = soulCharges.find((s) => s.side === 'opp');
  const oppDraw = draws.find((d) => d.side === 'opp');
  const meDraw = draws.find((d) => d.side === 'me');
  const blockerLog = newLogs.find((l) => l.text.includes('がブロック'));

  if (lifeDamages.length > 0) {
    const hit = lifeDamages[0];
    const victimLabel = hit.side === 'me' ? meName : oppName;
    actionToast = {
      tone: 'damage',
      icon: '💥',
      text: `${victimLabel}に ${hit.amount} ダメージ！`,
    };
  } else if (blockerLog) {
    const actorIsOpp = blockerLog.playerId === oppId;
    const card = resolveCardFromLog(blockerLog);
    actionToast = {
      tone: 'clash',
      icon: '🛡️',
      text: card
        ? `${actorIsOpp ? oppName : meName}の「${card.name}」がブロック！`
        : `${actorIsOpp ? oppName : meName}がブロック！`,
    };
  } else if (destroyedMyCount + destroyedOppCount > 0) {
    const total = destroyedMyCount + destroyedOppCount;
    actionToast = {
      tone: 'clash',
      icon: '⚔️',
      text: total > 1 ? `ユニット ${total}体が破壊された！` : 'バトルでユニットを撃破！',
    };
  } else if (energyGain) {
    const who = energyGain.side === 'opp' ? oppName : meName;
    actionToast = {
      tone: 'energy',
      icon: '⚡',
      text: `${who}のエナジー +${energyGain.amount}`,
    };
  } else if (lifeHeals.length > 0) {
    const heal = lifeHeals[0];
    const who = heal.side === 'opp' ? oppName : meName;
    actionToast = {
      tone: 'heal',
      icon: '💚',
      text: `${who}のライフ +${heal.amount} 回復`,
    };
  } else if (oppSoulCharge) {
    actionToast = {
      tone: 'soul',
      icon: '💎',
      text:
        oppDraw && oppDraw.amount > 0
          ? `${oppName}がソウルチャージ (+${oppDraw.amount}ドロー)`
          : `${oppName}がソウルチャージ (+${oppSoulCharge.amount})`,
    };
  } else if (latestPlayLog && latestPlayLog.playerId === oppId) {
    const card = resolveCardFromLog(latestPlayLog);
    const kindLabel = card?.type === 'spell' ? 'スペル発動' : card?.type === 'field' ? 'フィールド展開' : 'プレイ';
    actionToast = {
      tone: 'opp',
      icon: hasOverflowLog ? '⚡' : '✨',
      text: card
        ? `${oppName}が「${card.name}」を${hasOverflowLog ? 'OF発動' : kindLabel}`
        : `${oppName}がカードをプレイ`,
    };
  } else if (oppDraw && !turnChanged) {
    actionToast = {
      tone: 'opp',
      icon: '🃏',
      text: `${oppName}が ${oppDraw.amount}枚ドロー`,
    };
  } else if (meDraw && !turnChanged && meDraw.amount >= 2) {
    actionToast = {
      tone: 'me',
      icon: '🃏',
      text: `${meDraw.amount}枚ドロー！`,
    };
  }

  return {
    draws,
    energyGain,
    energyShifted,
    lifeDamages,
    lifeHeals,
    soulCharges,
    hasAttack,
    attackingUnitId,
    destroyedMyCount,
    destroyedOppCount,
    latestPlayLog,
    hasOverflowLog,
    turnChanged,
    actionToast,
  };
}
