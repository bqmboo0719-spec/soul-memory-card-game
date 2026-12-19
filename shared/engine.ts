import { CARD_MAP, getCardDef } from './cards';
import {
  BASE_COLORS,
  BaseColor,
  CardDef,
  CardInstance,
  ClientGameState,
  DEFAULT_RULES,
  EffectDef,
  GameAction,
  GameState,
  Keyword,
  LogEntry,
  MAX_LIFE,
  PassiveDef,
  PlayerId,
  PlayerState,
  QueuedEffect,
  RulesConfig,
  SanitizedPlayerState,
  SoulRequirement,
  UnitInstance,
} from './types';

export function opponentOf(playerId: PlayerId): PlayerId {
  return playerId === 0 ? 1 : 0;
}

export function cloneState(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

export function shuffleArray<T>(items: T[], rng: () => number = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function validateDeck(
  cardIds: string[],
  rules: RulesConfig = DEFAULT_RULES
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (cardIds.length !== rules.deckSize) {
    errors.push(`デッキはちょうど${rules.deckSize}枚にしてください（現在${cardIds.length}枚）`);
  }
  const counts: Record<string, number> = {};
  for (const id of cardIds) {
    if (!CARD_MAP[id]) {
      errors.push(`存在しないカードID: ${id}`);
      continue;
    }
    counts[id] = (counts[id] ?? 0) + 1;
    if (counts[id] > rules.maxCopiesPerCard) {
      errors.push(`${CARD_MAP[id].name} は最大${rules.maxCopiesPerCard}枚までです`);
    }
  }
  return { valid: errors.length === 0, errors };
}

function addLog(
  state: GameState,
  text: string,
  kind: LogEntry['kind'] = 'info',
  playerId: PlayerId | null = null,
  meta?: { cardId?: string; relatedCardIds?: string[]; viaOverflow?: boolean }
): void {
  const entry: LogEntry = {
    id: state.nextLogSeq++,
    turn: state.turnNumber,
    playerId,
    text,
    kind,
  };
  if (meta?.cardId) entry.cardId = meta.cardId;
  if (meta?.relatedCardIds && meta.relatedCardIds.length > 0) {
    entry.relatedCardIds = meta.relatedCardIds;
  }
  if (meta?.viaOverflow) entry.viaOverflow = true;
  state.logs.push(entry);
  if (state.logs.length > 150) {
    state.logs.shift();
  }
}

export function createInitialGameState(params: {
  player0Name: string;
  player1Name: string;
  player0Deck: string[];
  player1Deck: string[];
  firstPlayer?: PlayerId;
  rules?: Partial<RulesConfig>;
  rng?: () => number;
  skipShuffle?: boolean;
}): GameState {
  const rules: RulesConfig = { ...DEFAULT_RULES, ...(params.rules ?? {}) };
  const rng = params.rng ?? Math.random;
  const firstPlayer: PlayerId = params.firstPlayer ?? (rng() < 0.5 ? 0 : 1);

  let seq = 1;
  const makeDeck = (owner: PlayerId, cardIds: string[]): CardInstance[] => {
    const instances: CardInstance[] = cardIds.map((cardId) => ({
      instanceId: `c_${seq++}`,
      cardId,
      owner,
    }));
    return params.skipShuffle ? instances : shuffleArray(instances, rng);
  };

  const makePlayer = (id: PlayerId, name: string, deckIds: string[]): PlayerState => {
    const deck = makeDeck(id, deckIds);
    const hand = deck.splice(0, 5);
    return {
      id,
      name,
      life: rules.startingLife,
      maxLife: rules.maxLife,
      deck,
      hand,
      soulZone: [],
      graveyard: [],
      battlefield: [],
      fieldZone: [],
      mulliganDone: false,
    };
  };

  const state: GameState = {
    phase: 'mulligan',
    rules,
    turnNumber: 0,
    activePlayer: firstPlayer,
    firstPlayer,
    memory: 0,
    soulChargedThisTurn: false,
    cardsPlayedThisTurn: 0,
    players: [
      makePlayer(0, params.player0Name, params.player0Deck),
      makePlayer(1, params.player1Name, params.player1Deck),
    ],
    pendingPrompt: null,
    effectQueue: [],
    checkTurnEndAfterQueue: false,
    winner: null,
    winReason: null,
    logs: [],
    nextInstanceSeq: seq,
    nextLogSeq: 1,
  };

  addLog(
    state,
    `対戦開始！ 先攻は ${state.players[firstPlayer].name}。マリガンを選択してください。`,
    'turn',
    null
  );

  return state;
}

// =========================================================================
// Zone, Soul, Keyword & Effective Power Helpers
// =========================================================================

export function getSoulCounts(player: Pick<PlayerState, 'soulZone'>): Record<BaseColor, number> {
  const counts: Record<BaseColor, number> = {
    red: 0,
    blue: 0,
    green: 0,
    pink: 0,
    white: 0,
    black: 0,
  };
  for (const card of player.soulZone) {
    const def = getCardDef(card.cardId);
    if (def.color !== 'rainbow') {
      counts[def.color]++;
    }
  }
  return counts;
}

export function getTotalSoulCount(player: Pick<PlayerState, 'soulZone'>): number {
  const counts = getSoulCounts(player);
  let total = 0;
  for (const color of BASE_COLORS) {
    total += counts[color];
  }
  return total;
}

export function getEffectivePlayCost(
  state: GameState | ClientGameState,
  playerId: PlayerId,
  cardDef: CardDef
): number {
  let cost = cardDef.cost;
  if (cardDef.costReduction?.type === 'perTotalSoul') {
    const totalSoul = getTotalSoulCount(state.players[playerId]);
    cost -= totalSoul * cardDef.costReduction.amount;
  }
  if (cardDef.type === 'spell') {
    const opp = state.players[opponentOf(playerId)] as PlayerState;
    const oppPassives = getAllPassivesForPlayer(opp);
    for (const { passive } of oppPassives) {
      if (passive.type === 'taxEnemySpellCost') {
        cost += passive.amount;
      }
    }
  }
  return Math.max(0, cost);
}

export function getEffectiveSoulReq(def: CardDef): SoulRequirement {
  const req: SoulRequirement = { ...def.soulReq };
  if (def.color !== 'rainbow') {
    req[def.color] = Math.max(1, req[def.color] ?? 0);
  }
  return req;
}

export function meetsSoulReq(player: PlayerState, req: SoulRequirement): boolean {
  const counts = getSoulCounts(player);
  for (const color of BASE_COLORS) {
    const need = req[color] ?? 0;
    if (counts[color] < need) return false;
  }
  return true;
}

function getAllPassivesForPlayer(
  player: PlayerState
): Array<{ sourceId: string; sourceCardId: string; passive: PassiveDef }> {
  const list: Array<{ sourceId: string; sourceCardId: string; passive: PassiveDef }> = [];
  for (const field of player.fieldZone) {
    const def = getCardDef(field.cardId);
    for (const passive of def.passives) {
      list.push({ sourceId: field.instanceId, sourceCardId: field.cardId, passive });
    }
  }
  for (const unit of player.battlefield) {
    const def = getCardDef(unit.cardId);
    for (const passive of def.passives) {
      list.push({ sourceId: unit.instanceId, sourceCardId: unit.cardId, passive });
    }
  }
  return list;
}

export function getUnitKeywords(
  state: GameState | ClientGameState,
  ownerId: PlayerId,
  unit: UnitInstance
): Keyword[] {
  const def = getCardDef(unit.cardId);
  const kwSet = new Set<Keyword>(def.keywords);
  if (unit.grantedKeywords) {
    for (const kw of unit.grantedKeywords) {
      kwSet.add(kw);
    }
  }
  const owner = state.players[ownerId];
  const passives = getAllPassivesForPlayer(owner as PlayerState);
  for (const { passive } of passives) {
    if (passive.type === 'grantKeywordToAllies') {
      if (!passive.colorFilter || def.color === passive.colorFilter) {
        kwSet.add(passive.keyword);
      }
    }
  }
  return Array.from(kwSet);
}

export function unitHasKeyword(
  state: GameState | ClientGameState,
  ownerId: PlayerId,
  unit: UnitInstance,
  keyword: Keyword
): boolean {
  return getUnitKeywords(state, ownerId, unit).includes(keyword);
}

export function getUnitEffectivePower(
  state: GameState | ClientGameState,
  ownerId: PlayerId,
  unit: UnitInstance
): number {
  const def = getCardDef(unit.cardId);
  let power = (def.power ?? 0) + unit.powerMod + unit.turnPowerMod;
  const owner = state.players[ownerId] as PlayerState;
  const opp = state.players[opponentOf(ownerId)] as PlayerState;
  const unitKeywords = getUnitKeywords(state, ownerId, unit);

  // Ally passives
  const allyPassives = getAllPassivesForPlayer(owner);
  for (const { sourceId, passive } of allyPassives) {
    if (passive.type === 'allyPowerAura') {
      if (passive.excludeSelf && sourceId === unit.instanceId) continue;
      if (passive.colorFilter && def.color !== passive.colorFilter) continue;
      if (passive.keywordFilter && !unitKeywords.includes(passive.keywordFilter)) continue;
      power += passive.amount;
    } else if (passive.type === 'graveyardPowerBonus') {
      if (passive.target === 'allAllies' || sourceId === unit.instanceId) {
        power += owner.graveyard.length * passive.perCard;
      }
    } else if (passive.type === 'soulPowerBonus') {
      if (passive.target === 'allAllies' || sourceId === unit.instanceId) {
        if (passive.targetColorFilter && def.color !== passive.targetColorFilter) continue;
        const soulCount = passive.colorFilter
          ? getSoulCounts(owner)[passive.colorFilter]
          : getTotalSoulCount(owner);
        power += soulCount * passive.perCard;
      }
    }
  }

  // Enemy passives
  const enemyPassives = getAllPassivesForPlayer(opp);
  for (const { passive } of enemyPassives) {
    if (passive.type === 'enemyPowerAura') {
      power -= passive.amount;
    }
  }

  return power;
}

export function getEffectDamageBonus(
  state: GameState | ClientGameState,
  playerId: PlayerId
): number {
  let bonus = 0;
  const passives = getAllPassivesForPlayer(state.players[playerId] as PlayerState);
  for (const { passive } of passives) {
    if (passive.type === 'effectDamageBonus') {
      bonus += passive.amount;
    }
  }
  return bonus;
}

// =========================================================================
// Win Conditions & Modular Victory Check
// =========================================================================

function declareWinner(state: GameState, winner: PlayerId, reason: string): void {
  if (state.phase === 'gameover') return;
  state.phase = 'gameover';
  state.winner = winner;
  state.winReason = reason;
  state.pendingPrompt = null;
  state.effectQueue = [];
  state.checkTurnEndAfterQueue = false;
  addLog(state, `🏆 ${state.players[winner].name} の勝利！（${reason}）`, 'win', winner);
}

function checkLifeVictory(state: GameState): void {
  if (state.phase === 'gameover') return;
  if (state.rules.victoryMode === 'life') {
    if (state.players[0].life <= 0 && state.players[1].life <= 0) {
      declareWinner(state, state.activePlayer, '同時撃破によりターンプレイヤー勝利');
    } else if (state.players[0].life <= 0) {
      declareWinner(state, 1, `${state.players[0].name}のライフが0以下になった`);
    } else if (state.players[1].life <= 0) {
      declareWinner(state, 0, `${state.players[1].name}のライフが0以下になった`);
    }
  }
}

function drawCards(state: GameState, playerId: PlayerId, amount: number): void {
  const player = state.players[playerId];
  for (let i = 0; i < amount; i++) {
    if (state.phase === 'gameover') return;
    if (player.deck.length === 0) {
      declareWinner(state, opponentOf(playerId), `${player.name}のデッキ切れ`);
      return;
    }
    const card = player.deck.shift()!;
    player.hand.push(card);
  }
}

function destroyUnit(state: GameState, ownerId: PlayerId, unitId: string, reason?: string): void {
  const owner = state.players[ownerId];
  const idx = owner.battlefield.findIndex((u) => u.instanceId === unitId);
  if (idx === -1) return;
  const [unit] = owner.battlefield.splice(idx, 1);
  owner.graveyard.push({
    instanceId: unit.instanceId,
    cardId: unit.cardId,
    owner: unit.owner,
  });
  const def = getCardDef(unit.cardId);
  addLog(
    state,
    `${owner.name}の「${def.name}」が破壊され墓地へ送られた${reason ? `（${reason}）` : ''}。`,
    'combat',
    ownerId,
    { cardId: unit.cardId }
  );
}

function sendUnitToDeckBottom(
  state: GameState,
  ownerId: PlayerId,
  unitId: string,
  reason?: string,
  metaSourceCardId?: string,
  shuffleDeck = false,
  rng: () => number = Math.random
): boolean {
  const owner = state.players[ownerId];
  const idx = owner.battlefield.findIndex((u) => u.instanceId === unitId);
  if (idx === -1) return false;
  const [unit] = owner.battlefield.splice(idx, 1);
  // Deck top is index 0 (shift), so deck bottom is push()
  owner.deck.push({
    instanceId: unit.instanceId,
    cardId: unit.cardId,
    owner: unit.owner,
  });
  if (shuffleDeck) {
    owner.deck = shuffleArray(owner.deck, rng);
  }
  const def = getCardDef(unit.cardId);
  if (metaSourceCardId) {
    const metaDef = getCardDef(metaSourceCardId);
    addLog(
      state,
      `⚖️ 「${metaDef.name}」のメタ効果発動！コストを支払わずに出た「${def.name}」を${owner.name}の山札の下に送りシャッフルした！`,
      'effect',
      opponentOf(ownerId),
      { cardId: metaSourceCardId, relatedCardIds: [metaSourceCardId, unit.cardId] }
    );
  } else {
    addLog(
      state,
      `${owner.name}の「${def.name}」を山札の下に送った${reason ? `（${reason}）` : ''}。`,
      'effect',
      ownerId,
      { cardId: unit.cardId }
    );
  }
  enforceZeroPowerDestruction(state);
  return true;
}

export function findOpponentAntiCheatMeta(
  state: GameState | ClientGameState,
  summonedOwnerId: PlayerId
): { metaOwnerId: PlayerId; metaSourceCardId: string } | null {
  const oppId = opponentOf(summonedOwnerId);
  const oppPassives = getAllPassivesForPlayer(state.players[oppId] as PlayerState);
  for (const { sourceCardId, passive } of oppPassives) {
    if (passive.type === 'antiCheatSummonToDeckBottom') {
      return { metaOwnerId: oppId, metaSourceCardId: sourceCardId };
    }
  }
  return null;
}

export function enforceZeroPowerDestruction(state: GameState): void {
  for (let pass = 0; pass < 20; pass++) {
    const toDestroy: Array<{ ownerId: PlayerId; unitId: string }> = [];
    for (const pid of [0, 1] as PlayerId[]) {
      for (const unit of state.players[pid].battlefield) {
        if (getUnitEffectivePower(state, pid, unit) <= 0) {
          toDestroy.push({ ownerId: pid, unitId: unit.instanceId });
        }
      }
    }
    if (toDestroy.length === 0) break;
    for (const item of toDestroy) {
      destroyUnit(state, item.ownerId, item.unitId, 'パワー0以下');
    }
  }
}

// =========================================================================
// Playability & Legality Helpers (Used by Engine, AI, and UI)
// =========================================================================

export function canPayMemory(
  state: GameState | ClientGameState,
  cost: number
): boolean {
  return state.memory - cost >= state.rules.minMemory;
}

export function getCandidateUnitsForEffect(
  state: GameState | ClientGameState,
  playerId: PlayerId,
  effect: EffectDef
): string[] {
  const ally = state.players[playerId];
  const enemy = state.players[opponentOf(playerId)];

  switch (effect.type) {
    case 'buffUnit': {
      const pool =
        effect.target === 'ally'
          ? ally.battlefield
          : [...ally.battlefield, ...enemy.battlefield];
      return pool.map((u) => u.instanceId);
    }
    case 'debuffUnit': {
      const pool =
        effect.target === 'enemy'
          ? enemy.battlefield
          : [...enemy.battlefield, ...ally.battlefield];
      return pool.map((u) => u.instanceId);
    }
    case 'debuffByGraveyard': {
      return enemy.battlefield.map((u) => u.instanceId);
    }
    case 'destroyUnitWithPowerAtMost': {
      const candidates: string[] = [];
      const checkPlayer = (pid: PlayerId) => {
        for (const u of state.players[pid].battlefield) {
          if (getUnitEffectivePower(state, pid, u) <= effect.maxPower) {
            candidates.push(u.instanceId);
          }
        }
      };
      checkPlayer(opponentOf(playerId));
      if (effect.target === 'any') checkPlayer(playerId);
      return candidates;
    }
    case 'destroyUnitWithPowerAtMostMaxAlly': {
      if (ally.battlefield.length === 0) return [];
      const maxAllyPower = Math.max(
        ...ally.battlefield.map((u) => getUnitEffectivePower(state, playerId, u))
      );
      return enemy.battlefield
        .filter((u) => getUnitEffectivePower(state, opponentOf(playerId), u) <= maxAllyPower)
        .map((u) => u.instanceId);
    }
    case 'destroyEnemyBySoulPower': {
      const soulCount = effect.colorFilter
        ? getSoulCounts(ally)[effect.colorFilter]
        : getTotalSoulCount(ally);
      const maxPow = soulCount * effect.perSoul;
      return enemy.battlefield
        .filter((u) => getUnitEffectivePower(state, opponentOf(playerId), u) <= maxPow)
        .map((u) => u.instanceId);
    }
    case 'sendUnitToDeckBottom': {
      const candidates: string[] = [];
      const checkPlayer = (pid: PlayerId) => {
        for (const u of state.players[pid].battlefield) {
          if (effect.tappedOnly && !u.tapped) continue;
          if (
            effect.maxPower !== undefined &&
            getUnitEffectivePower(state, pid, u) > effect.maxPower
          ) {
            continue;
          }
          candidates.push(u.instanceId);
        }
      };
      checkPlayer(opponentOf(playerId));
      if (effect.target === 'any') checkPlayer(playerId);
      return candidates;
    }
    case 'untapUnit': {
      return ally.battlefield.filter((u) => u.tapped).map((u) => u.instanceId);
    }
    case 'tapEnemyUnit': {
      return enemy.battlefield
        .filter((u) => (effect.freeze ? !u.tapped || !u.skipNextUntap : !u.tapped))
        .map((u) => u.instanceId);
    }
    case 'bounceUnit': {
      return enemy.battlefield
        .filter((u) => {
          const def = getCardDef(u.cardId);
          return effect.maxCost === undefined || def.cost <= effect.maxCost;
        })
        .map((u) => u.instanceId);
    }
    default:
      return [];
  }
}

export function getCandidateGraveForEffect(
  state: GameState | ClientGameState,
  playerId: PlayerId,
  effect: EffectDef
): string[] {
  const player = state.players[playerId];
  if (effect.type === 'reviveFromGrave') {
    if (player.battlefield.length >= state.rules.maxBattlefieldUnits) return [];
    return player.graveyard
      .filter((c) => {
        const def = getCardDef(c.cardId);
        if (def.type !== 'unit') return false;
        if (effect.maxCost !== undefined && def.cost > effect.maxCost) return false;
        if (effect.colorFilter && def.color !== effect.colorFilter) return false;
        return true;
      })
      .map((c) => c.instanceId);
  }
  if (effect.type === 'returnFromGraveToHand') {
    return player.graveyard
      .filter((c) => {
        const def = getCardDef(c.cardId);
        if (effect.cardTypeFilter && def.type !== effect.cardTypeFilter) return false;
        return true;
      })
      .map((c) => c.instanceId);
  }
  return [];
}

export function getCandidateHandForEffect(
  state: GameState | ClientGameState,
  playerId: PlayerId,
  effect: EffectDef,
  excludeInstanceId?: string
): string[] {
  const player = state.players[playerId];
  if (effect.type === 'soulChargeFromHand') {
    return player.hand
      .filter((c) => c.instanceId !== excludeInstanceId)
      .map((c) => c.instanceId);
  }
  if (effect.type === 'cheatPlayFromHand') {
    return player.hand
      .filter((c) => {
        if (c.instanceId === excludeInstanceId) return false;
        const def = getCardDef(c.cardId);
        if (def.cost > effect.maxCost) return false;
        if (effect.colorFilter && def.color !== effect.colorFilter) return false;
        if (effect.cardTypeFilter && def.type !== effect.cardTypeFilter) return false;
        // Cheat-play effects bypass minimum Soul 1 / Soul requirements
        if (def.type === 'unit' && player.battlefield.length >= state.rules.maxBattlefieldUnits) {
          return false;
        }
        if (def.type === 'field' && player.fieldZone.length >= state.rules.maxFieldCards) {
          return false;
        }
        if (def.type === 'spell') {
          return hasMandatorySpellTargets(state, playerId, def, c.instanceId);
        }
        return true;
      })
      .map((c) => c.instanceId);
  }
  return [];
}

export function getCandidateSoulForEffect(
  state: GameState | ClientGameState,
  playerId: PlayerId,
  effect: EffectDef
): string[] {
  const player = state.players[playerId];
  if (effect.type === 'soulToHand') {
    return player.soulZone.map((c) => c.instanceId);
  }
  if (effect.type === 'cheatPlayFromSoul') {
    const requiredType = effect.cardTypeFilter ?? 'unit';
    return player.soulZone
      .filter((c) => {
        const def = getCardDef(c.cardId);
        if (def.cost > effect.maxCost) return false;
        if (effect.colorFilter && def.color !== effect.colorFilter) return false;
        if (requiredType && def.type !== requiredType) return false;
        if (def.type === 'unit' && player.battlefield.length >= state.rules.maxBattlefieldUnits) {
          return false;
        }
        if (def.type === 'field' && player.fieldZone.length >= state.rules.maxFieldCards) {
          return false;
        }
        if (def.type === 'spell') {
          return hasMandatorySpellTargets(state, playerId, def, c.instanceId);
        }
        return true;
      })
      .map((c) => c.instanceId);
  }
  return [];
}

export function getCandidateDeckForEffect(
  state: GameState,
  playerId: PlayerId,
  effect: EffectDef
): CardInstance[] {
  const player = state.players[playerId];
  if (effect.type === 'recruitFromDeck') {
    if (player.battlefield.length >= state.rules.maxBattlefieldUnits) return [];
    const requiredType = effect.cardTypeFilter ?? 'unit';
    return player.deck.filter((c) => {
      const def = getCardDef(c.cardId);
      if (requiredType && def.type !== requiredType) return false;
      if (effect.colorFilter && def.color !== effect.colorFilter) return false;
      if (effect.exactCost !== undefined && def.cost !== effect.exactCost) return false;
      if (effect.maxCost !== undefined && def.cost > effect.maxCost) return false;
      return true;
    });
  }
  return [];
}

function hasMandatorySpellTargets(
  state: GameState | ClientGameState,
  playerId: PlayerId,
  def: CardDef,
  selfInstanceId?: string
): boolean {
  for (const eff of def.effects) {
    if (
      eff.type === 'buffUnit' ||
      eff.type === 'debuffUnit' ||
      (eff.type === 'destroyUnitWithPowerAtMost' && !eff.all) ||
      eff.type === 'destroyUnitWithPowerAtMostMaxAlly' ||
      eff.type === 'destroyEnemyBySoulPower' ||
      eff.type === 'sendUnitToDeckBottom' ||
      eff.type === 'bounceUnit' ||
      (eff.type === 'untapUnit' && !eff.all) ||
      (eff.type === 'tapEnemyUnit' && !eff.all)
    ) {
      if (!eff.optional && getCandidateUnitsForEffect(state, playerId, eff).length === 0) {
        return false;
      }
    }
    if (eff.type === 'reviveFromGrave' && !eff.optional) {
      if (getCandidateGraveForEffect(state, playerId, eff).length === 0) {
        return false;
      }
    }
    if (eff.type === 'cheatPlayFromHand' && !eff.optional) {
      if (getCandidateHandForEffect(state, playerId, eff, selfInstanceId).length === 0) {
        return false;
      }
    }
    if (eff.type === 'cheatPlayFromSoul' && !eff.optional) {
      if (getCandidateSoulForEffect(state, playerId, eff).length === 0) {
        return false;
      }
    }
  }
  return true;
}

export function meetsOverflowCondition(
  state: GameState | ClientGameState,
  playerId: PlayerId,
  def: CardDef
): boolean {
  if (!def.overflow) return false;
  if (state.activePlayer !== playerId) return false;
  if (def.overflow.type === 'cardsPlayedThisTurnAtLeast') {
    return state.cardsPlayedThisTurn >= def.overflow.count;
  }
  return false;
}

export function canPlayCardViaOverflow(
  state: GameState | ClientGameState,
  playerId: PlayerId,
  handInstanceId: string
): { ok: boolean; reason?: string } {
  if (state.phase !== 'main') return { ok: false, reason: 'メインフェイズではありません' };
  if (state.activePlayer !== playerId) return { ok: false, reason: '自分のターンではありません' };
  if (state.pendingPrompt) return { ok: false, reason: '処理中の選択を完了してください' };
  if (state.memory < 0) return { ok: false, reason: 'エナジー不足です' };

  const player = state.players[playerId];
  const card = player.hand.find((c) => c.instanceId === handInstanceId);
  if (!card) return { ok: false, reason: '手札にカードがありません' };

  const def = getCardDef(card.cardId);
  if (!def.overflow) {
    return { ok: false, reason: 'このカードはオーバーフロー(OF)を持っていません' };
  }
  if (!meetsOverflowCondition(state, playerId, def)) {
    return {
      ok: false,
      reason: `OF条件未達（このターンのプレイ枚数 ${state.cardsPlayedThisTurn}/${def.overflow.count}枚）`,
    };
  }
  if (def.type === 'unit' && player.battlefield.length >= state.rules.maxBattlefieldUnits) {
    return {
      ok: false,
      reason: `バトル場のユニット枠が満員です（最大${state.rules.maxBattlefieldUnits}体）`,
    };
  }
  if (def.type === 'field' && player.fieldZone.length >= state.rules.maxFieldCards) {
    return {
      ok: false,
      reason: `バトル場のフィールド枠が満員です（最大${state.rules.maxFieldCards}枚）`,
    };
  }
  if (def.type === 'spell' && !hasMandatorySpellTargets(state, playerId, def, card.instanceId)) {
    return { ok: false, reason: '有効な対象がありません' };
  }
  return { ok: true };
}

export function canPlayCard(
  state: GameState | ClientGameState,
  playerId: PlayerId,
  handInstanceId: string
): { ok: boolean; reason?: string } {
  if (state.phase !== 'main') return { ok: false, reason: 'メインフェイズではありません' };
  if (state.activePlayer !== playerId) return { ok: false, reason: '自分のターンではありません' };
  if (state.pendingPrompt) return { ok: false, reason: '処理中の選択を完了してください' };
  if (state.memory < 0) return { ok: false, reason: 'エナジー不足です' };

  const player = state.players[playerId];
  const card = player.hand.find((c) => c.instanceId === handInstanceId);
  if (!card) return { ok: false, reason: '手札にカードがありません' };

  const def = getCardDef(card.cardId);
  const effectiveCost = getEffectivePlayCost(state, playerId, def);
  if (!canPayMemory(state, effectiveCost)) {
    const costLabel =
      effectiveCost < def.cost
        ? `${effectiveCost} (軽減前${def.cost})`
        : effectiveCost > def.cost
        ? `${effectiveCost} (増加前${def.cost})`
        : `${effectiveCost}`;
    return { ok: false, reason: `エナジー不足（必要: 相手5以内 / コスト${costLabel}）` };
  }
  const effectiveSoulReq = getEffectiveSoulReq(def);
  if (!meetsSoulReq(player as PlayerState, effectiveSoulReq)) {
    return { ok: false, reason: 'ソウル条件を満たしていません' };
  }
  if (def.type === 'unit' && player.battlefield.length >= state.rules.maxBattlefieldUnits) {
    return {
      ok: false,
      reason: `バトル場のユニット枠が満員です（最大${state.rules.maxBattlefieldUnits}体）`,
    };
  }
  if (def.type === 'field' && player.fieldZone.length >= state.rules.maxFieldCards) {
    return {
      ok: false,
      reason: `バトル場のフィールド枠が満員です（最大${state.rules.maxFieldCards}枚）`,
    };
  }
  if (def.type === 'spell' && !hasMandatorySpellTargets(state, playerId, def, card.instanceId)) {
    return { ok: false, reason: '有効な対象がありません' };
  }
  return { ok: true };
}

export function canSoulCharge(
  state: GameState | ClientGameState,
  playerId: PlayerId
): boolean {
  if (state.phase !== 'main') return false;
  if (state.activePlayer !== playerId) return false;
  if (state.pendingPrompt !== null) return false;
  if (state.memory < 0) return false;
  if (state.soulChargedThisTurn) return false;
  if (state.players[playerId].hand.length === 0) return false;
  return true;
}

export function canUnitAttack(
  state: GameState | ClientGameState,
  playerId: PlayerId,
  unit: UnitInstance
): boolean {
  if (state.phase !== 'main') return false;
  if (state.activePlayer !== playerId) return false;
  if (state.pendingPrompt !== null) return false;
  if (state.memory < 0) return false;
  if (unit.tapped) return false;
  if (unit.summoningSick && !unitHasKeyword(state, playerId, unit, '速攻')) return false;
  return true;
}

export function getLegalAttackTargets(
  state: GameState | ClientGameState,
  playerId: PlayerId
): Array<{ kind: 'player' } | { kind: 'unit'; unitId: string }> {
  const opp = state.players[opponentOf(playerId)];
  const targets: Array<{ kind: 'player' } | { kind: 'unit'; unitId: string }> = [
    { kind: 'player' },
  ];
  for (const unit of opp.battlefield) {
    if (unit.tapped) {
      targets.push({ kind: 'unit', unitId: unit.instanceId });
    }
  }
  return targets;
}

// =========================================================================
// Turn Lifecycle
// =========================================================================

function startFirstTurn(state: GameState): void {
  state.phase = 'main';
  state.turnNumber = 1;
  state.activePlayer = state.firstPlayer;
  state.memory = 0;
  state.soulChargedThisTurn = false;
  state.cardsPlayedThisTurn = 0;
  addLog(
    state,
    `--- ターン1：${state.players[state.activePlayer].name} のターン（エナジー 0 / 先攻1ターン目ドローなし）---`,
    'turn',
    state.activePlayer
  );
}

function isGameOver(state: GameState): boolean {
  return state.phase === 'gameover';
}

function advanceTurn(state: GameState, nextStartMemory: number): void {
  if (isGameOver(state)) return;

  // Clear end-of-turn temporary modifiers
  for (const pid of [0, 1] as PlayerId[]) {
    for (const u of state.players[pid].battlefield) {
      u.turnPowerMod = 0;
    }
  }

  state.activePlayer = opponentOf(state.activePlayer);
  state.turnNumber += 1;
  state.memory = Math.max(0, Math.min(state.rules.maxMemory, nextStartMemory));
  state.soulChargedThisTurn = false;
  state.cardsPlayedThisTurn = 0;
  state.checkTurnEndAfterQueue = false;

  const active = state.players[state.activePlayer];

  // Active phase: untap (except frozen/skipNextUntap units) & clear summoning sickness
  let frozenSkippedCount = 0;
  for (const u of active.battlefield) {
    if (u.skipNextUntap) {
      u.skipNextUntap = false;
      frozenSkippedCount++;
    } else {
      u.tapped = false;
    }
    u.summoningSick = false;
  }

  addLog(
    state,
    `--- ターン${state.turnNumber}：${active.name} のターン（開始エナジー +${state.memory}）---`,
    'turn',
    state.activePlayer
  );

  if (frozenSkippedCount > 0) {
    addLog(
      state,
      `❄️ 凍結効果により、${active.name}のユニット${frozenSkippedCount}体はターン開始時にアンタップしなかった（凍結解除）。`,
      'effect',
      state.activePlayer
    );
  }

  // Draw phase
  drawCards(state, state.activePlayer, 1);
  if (isGameOver(state)) return;

  // Trigger start-of-turn passives on Fields & Units
  const passives = getAllPassivesForPlayer(active);
  for (const { sourceCardId, passive } of passives) {
    if (isGameOver(state)) return;
    if (passive.type === 'startOfTurnDraw') {
      drawCards(state, state.activePlayer, passive.amount);
      addLog(
        state,
        `ターン開始効果：${active.name}は${passive.amount}枚ドローした。`,
        'effect',
        state.activePlayer,
        { cardId: sourceCardId }
      );
    } else if (passive.type === 'startOfTurnHeal') {
      const cap = state.rules.maxLife ?? MAX_LIFE;
      const before = active.life;
      active.life = Math.min(cap, active.life + passive.amount);
      const healed = Math.max(0, active.life - before);
      addLog(
        state,
        healed > 0
          ? `ターン開始効果：${active.name}のライフが${healed}回復（現在 ${active.life}/${cap}）。`
          : `ターン開始効果：${active.name}のライフは既に上限（${active.life}/${cap}）。`,
        'effect',
        state.activePlayer,
        { cardId: sourceCardId }
      );
    } else if (passive.type === 'startOfTurnMemory') {
      state.memory = Math.min(state.rules.maxMemory, state.memory + passive.amount);
      addLog(
        state,
        `ターン開始効果：エナジー+${passive.amount}（現在 ${state.memory}）。`,
        'effect',
        state.activePlayer,
        { cardId: sourceCardId }
      );
    } else if (passive.type === 'startOfTurnSoulFromDeck') {
      let colorlessCount = 0;
      let moved = 0;
      for (let i = 0; i < passive.amount; i++) {
        if (active.deck.length > 0) {
          const c = active.deck.shift()!;
          active.soulZone.push(c);
          moved++;
          if (getCardDef(c.cardId).color === 'rainbow') colorlessCount++;
        }
      }
      if (moved > 0) {
        const note = colorlessCount > 0 ? `（うち無色${colorlessCount}枚はソウル加算なし）` : '';
        addLog(
          state,
          `ターン開始効果：山札から${moved}枚ソウルチャージ${note}。`,
          'effect',
          state.activePlayer,
          { cardId: sourceCardId }
        );
      }
    } else if (passive.type === 'startOfTurnMill') {
      let milled = 0;
      for (let i = 0; i < passive.amount; i++) {
        if (active.deck.length > 0) {
          active.graveyard.push(active.deck.shift()!);
          milled++;
        }
      }
      if (milled > 0) {
        addLog(
          state,
          `ターン開始効果：山札から${milled}枚墓地に落とした。`,
          'effect',
          state.activePlayer,
          { cardId: sourceCardId }
        );
      }
    } else if (passive.type === 'startOfTurnBuffAll') {
      for (const u of active.battlefield) {
        u.powerMod += passive.amount;
      }
      if (active.battlefield.length > 0) {
        addLog(
          state,
          `ターン開始効果：味方ユニット全体のパワー+${passive.amount}。`,
          'effect',
          state.activePlayer,
          { cardId: sourceCardId }
        );
      }
    }
  }

  enforceZeroPowerDestruction(state);
}

// =========================================================================
// Summoning & Effect Resolution Queue
// =========================================================================

function putUnitIntoBattleZone(
  state: GameState,
  playerId: PlayerId,
  card: CardInstance,
  options: { triggerOnEnter: boolean; prependQueue?: boolean; cheated?: boolean }
): UnitInstance | null {
  const player = state.players[playerId];
  if (player.battlefield.length >= state.rules.maxBattlefieldUnits) return null;

  const def = getCardDef(card.cardId);

  // Collect existing onSummonBuff passives BEFORE adding the new unit
  let summonBonus = 0;
  const existingPassives = getAllPassivesForPlayer(player);
  for (const { passive } of existingPassives) {
    if (passive.type === 'onSummonBuff') {
      if (!passive.colorFilter || def.color === passive.colorFilter) {
        summonBonus += passive.amount;
      }
    }
  }

  const unit: UnitInstance = {
    instanceId: card.instanceId,
    cardId: card.cardId,
    owner: playerId,
    tapped: false,
    skipNextUntap: false,
    summoningSick: !def.keywords.includes('速攻'),
    powerMod: summonBonus,
    turnPowerMod: 0,
    grantedKeywords: [],
  };
  player.battlefield.push(unit);

  if (summonBonus > 0) {
    addLog(
      state,
      `パッシブ効果により「${def.name}」のパワーが+${summonBonus}された！`,
      'effect',
      playerId,
      { cardId: card.cardId }
    );
  }

  const newItems: QueuedEffect[] = [];
  if (options.triggerOnEnter && def.effects.length > 0) {
    for (const effect of def.effects) {
      newItems.push({
        kind: 'effect',
        playerId,
        sourceCardId: def.id,
        sourceUnitInstanceId: unit.instanceId,
        effect,
      });
    }
  }

  // White Anti-Cheat Meta: triggers on cost-bypassing summons (both バトル場に出す and 登場させる/蘇生する),
  // resolving AFTER this unit's own ETB effects if any were triggered!
  if (options.cheated) {
    const antiCheat = findOpponentAntiCheatMeta(state, playerId);
    if (antiCheat) {
      newItems.push({
        kind: 'antiCheatReturn',
        metaOwnerId: antiCheat.metaOwnerId,
        metaSourceCardId: antiCheat.metaSourceCardId,
        targetOwnerId: playerId,
        targetUnitInstanceId: unit.instanceId,
      });
    }
  }

  if (newItems.length > 0) {
    if (options.prependQueue) {
      state.effectQueue.unshift(...newItems);
    } else {
      state.effectQueue.push(...newItems);
    }
  }

  enforceZeroPowerDestruction(state);
  return unit;
}

function playCardInternal(
  state: GameState,
  playerId: PlayerId,
  handInstanceId: string,
  options: { free?: boolean; viaOverflow?: boolean; prependQueue?: boolean } = {}
): void {
  const player = state.players[playerId];
  const idx = player.hand.findIndex((c) => c.instanceId === handInstanceId);
  if (idx === -1) return;

  const [card] = player.hand.splice(idx, 1);
  const def = getCardDef(card.cardId);

  if (playerId === state.activePlayer) {
    state.cardsPlayedThisTurn += 1;
  }

  if (options.viaOverflow) {
    addLog(
      state,
      `⚡ ${player.name}はオーバーフロー(OF)で「${def.name}」をバトル場に登場させた！（コスト0・ソウル無視）`,
      'play',
      playerId,
      { cardId: def.id, viaOverflow: true }
    );
  } else if (!options.free) {
    const effectiveCost = getEffectivePlayCost(state, playerId, def);
    state.memory -= effectiveCost;
    const zoneNote = def.type === 'spell' ? 'をプレイ' : 'をバトル場へプレイ';
    const costNote =
      effectiveCost !== def.cost
        ? `コスト${effectiveCost}←${def.cost}`
        : `コスト${effectiveCost}`;
    addLog(
      state,
      `${player.name}は「${def.name}」(${costNote})${zoneNote}！（エナジー: ${state.memory}）`,
      'play',
      playerId,
      { cardId: def.id }
    );
  } else {
    const zoneNote = def.type === 'spell' ? 'をコストを支払わず唱えた' : 'をコストを支払わずバトル場に登場させた';
    addLog(
      state,
      `${player.name}は「${def.name}」${zoneNote}！`,
      'play',
      playerId,
      { cardId: def.id }
    );
  }

  if (def.type === 'unit') {
    putUnitIntoBattleZone(state, playerId, card, {
      triggerOnEnter: true,
      prependQueue: options.prependQueue,
      cheated: Boolean(options.free || options.viaOverflow),
    });
  } else if (def.type === 'field') {
    player.fieldZone.push({
      instanceId: card.instanceId,
      cardId: card.cardId,
      owner: playerId,
    });
    if (def.effects.length > 0) {
      const newItems = def.effects.map((effect) => ({
        playerId,
        sourceCardId: def.id,
        effect,
      }));
      if (options.prependQueue) {
        state.effectQueue.unshift(...newItems);
      } else {
        state.effectQueue.push(...newItems);
      }
    }
    enforceZeroPowerDestruction(state);
  } else {
    // Spell moves to graveyard and queues its effects
    player.graveyard.push(card);
    if (def.effects.length > 0) {
      const newItems = def.effects.map((effect) => ({
        playerId,
        sourceCardId: def.id,
        effect,
      }));
      if (options.prependQueue) {
        state.effectQueue.unshift(...newItems);
      } else {
        state.effectQueue.push(...newItems);
      }
    }
  }
}

function findUnitLocation(
  state: GameState,
  unitId: string
): { ownerId: PlayerId; unit: UnitInstance } | null {
  for (const pid of [0, 1] as PlayerId[]) {
    const unit = state.players[pid].battlefield.find((u) => u.instanceId === unitId);
    if (unit) return { ownerId: pid, unit };
  }
  return null;
}

function applyTargetedUnitEffect(
  state: GameState,
  playerId: PlayerId,
  effect: EffectDef,
  unitId: string
): void {
  const loc = findUnitLocation(state, unitId);
  if (!loc) return;
  const { ownerId, unit } = loc;
  const def = getCardDef(unit.cardId);

  switch (effect.type) {
    case 'buffUnit': {
      if (effect.duration === 'turn') {
        unit.turnPowerMod += effect.amount;
        addLog(
          state,
          `このターン中、「${def.name}」のパワーが+${effect.amount}された！`,
          'effect',
          playerId,
          { cardId: unit.cardId }
        );
      } else {
        unit.powerMod += effect.amount;
        addLog(state, `「${def.name}」のパワーが+${effect.amount}された！`, 'effect', playerId, {
          cardId: unit.cardId,
        });
      }
      break;
    }
    case 'debuffUnit': {
      if (effect.duration === 'turn') {
        unit.turnPowerMod -= effect.amount;
      } else {
        unit.powerMod -= effect.amount;
      }
      addLog(state, `「${def.name}」のパワーが-${effect.amount}された！`, 'effect', playerId, {
        cardId: unit.cardId,
      });
      break;
    }
    case 'debuffByGraveyard': {
      const graveCount = state.players[playerId].graveyard.length;
      const raw = graveCount * effect.perCard;
      const amount = effect.maxAmount !== undefined ? Math.min(raw, effect.maxAmount) : raw;
      unit.powerMod -= amount;
      addLog(
        state,
        `墓地${graveCount}枚の怨念で「${def.name}」のパワーが-${amount}された！`,
        'effect',
        playerId,
        { cardId: unit.cardId }
      );
      break;
    }
    case 'destroyUnitWithPowerAtMost': {
      if (getUnitEffectivePower(state, ownerId, unit) <= effect.maxPower) {
        destroyUnit(state, ownerId, unit.instanceId, 'カード効果');
      }
      break;
    }
    case 'destroyUnitWithPowerAtMostMaxAlly': {
      const ally = state.players[playerId];
      if (ally.battlefield.length > 0) {
        const maxAllyPow = Math.max(
          ...ally.battlefield.map((u) => getUnitEffectivePower(state, playerId, u))
        );
        if (getUnitEffectivePower(state, ownerId, unit) <= maxAllyPow) {
          destroyUnit(state, ownerId, unit.instanceId, 'カード効果');
        }
      }
      break;
    }
    case 'destroyEnemyBySoulPower': {
      const ally = state.players[playerId];
      const soulCount = effect.colorFilter
        ? getSoulCounts(ally)[effect.colorFilter]
        : getTotalSoulCount(ally);
      if (getUnitEffectivePower(state, ownerId, unit) <= soulCount * effect.perSoul) {
        destroyUnit(state, ownerId, unit.instanceId, 'カード効果');
      }
      break;
    }
    case 'sendUnitToDeckBottom': {
      sendUnitToDeckBottom(state, ownerId, unit.instanceId, 'カード効果');
      break;
    }
    case 'untapUnit': {
      unit.tapped = false;
      addLog(state, `「${def.name}」をアンタップした！`, 'effect', playerId, {
        cardId: unit.cardId,
      });
      break;
    }
    case 'tapEnemyUnit': {
      unit.tapped = true;
      if (effect.freeze) {
        unit.skipNextUntap = true;
        addLog(
          state,
          `❄️ 「${def.name}」をタップし、次のターン開始時アンタップ不可（凍結）にした！`,
          'effect',
          playerId,
          { cardId: unit.cardId }
        );
      } else {
        addLog(state, `「${def.name}」をタップした！`, 'effect', playerId, {
          cardId: unit.cardId,
        });
      }
      break;
    }
    case 'bounceUnit': {
      const owner = state.players[ownerId];
      const idx = owner.battlefield.findIndex((u) => u.instanceId === unitId);
      if (idx !== -1) {
        const [removed] = owner.battlefield.splice(idx, 1);
        owner.hand.push({
          instanceId: removed.instanceId,
          cardId: removed.cardId,
          owner: removed.owner,
        });
        addLog(state, `「${def.name}」を${owner.name}の手札に戻した！`, 'effect', playerId, {
          cardId: unit.cardId,
        });
      }
      break;
    }
  }

  enforceZeroPowerDestruction(state);
}

function processEffectQueue(state: GameState, rng: () => number = Math.random): void {
  while (state.effectQueue.length > 0 && state.phase === 'main' && state.pendingPrompt === null) {
    const item = state.effectQueue.shift()!;
    if (item.kind === 'antiCheatReturn') {
      sendUnitToDeckBottom(
        state,
        item.targetOwnerId,
        item.targetUnitInstanceId,
        'コスト踏み倒しメタ',
        item.metaSourceCardId,
        true,
        rng
      );
      continue;
    }

    const { playerId, sourceCardId, sourceUnitInstanceId, effect } = item;
    const player = state.players[playerId];
    const opp = state.players[opponentOf(playerId)];
    const sourceDef = getCardDef(sourceCardId);

    switch (effect.type) {
      case 'winGame': {
        declareWinner(state, playerId, `「${sourceDef.name}」の効果発動！`);
        return;
      }
      case 'draw': {
        drawCards(state, playerId, effect.amount);
        addLog(state, `${player.name}は${effect.amount}枚ドローした。`, 'effect', playerId, {
          cardId: sourceCardId,
        });
        break;
      }
      case 'memoryGain': {
        state.memory = Math.min(state.rules.maxMemory, state.memory + effect.amount);
        addLog(
          state,
          `${player.name}のエナジーが+${effect.amount}（現在 ${state.memory}）！`,
          'effect',
          playerId,
          { cardId: sourceCardId }
        );
        break;
      }
      case 'soulChargeFromDeck': {
        let moved = 0;
        let colorlessCount = 0;
        for (let i = 0; i < effect.amount; i++) {
          if (player.deck.length > 0) {
            const c = player.deck.shift()!;
            player.soulZone.push(c);
            moved++;
            if (getCardDef(c.cardId).color === 'rainbow') colorlessCount++;
          }
        }
        const note = colorlessCount > 0 ? `（※無色${colorlessCount}枚はソウル加算なし）` : '';
        addLog(
          state,
          `${player.name}は山札の上から${moved}枚をソウルゾーンに置いた${note}。`,
          'effect',
          playerId,
          { cardId: sourceCardId }
        );
        break;
      }
      case 'healLife': {
        const cap = state.rules.maxLife ?? MAX_LIFE;
        const before = player.life;
        player.life = Math.min(cap, player.life + effect.amount);
        const healed = Math.max(0, player.life - before);
        addLog(
          state,
          healed > 0
            ? `${player.name}のライフが${healed}回復した（現在 ${player.life}/${cap}）。`
            : `${player.name}のライフは既に上限のため回復しなかった（現在 ${player.life}/${cap}）。`,
          'effect',
          playerId,
          { cardId: sourceCardId }
        );
        break;
      }
      case 'dealDamage': {
        const bonus = getEffectDamageBonus(state, playerId);
        const totalDamage = effect.amount + bonus;
        opp.life -= totalDamage;
        const bonusNote = bonus > 0 ? `（基本${effect.amount}+効果強化${bonus}）` : '';
        addLog(
          state,
          `${opp.name}に${totalDamage}ダメージ${bonusNote}！（残りライフ ${opp.life}）`,
          'effect',
          playerId,
          { cardId: sourceCardId }
        );
        checkLifeVictory(state);
        break;
      }
      case 'millSelf': {
        let milled = 0;
        for (let i = 0; i < effect.amount; i++) {
          if (player.deck.length > 0) {
            player.graveyard.push(player.deck.shift()!);
            milled++;
          }
        }
        addLog(
          state,
          `${player.name}は山札の上から${milled}枚を墓地に落とした。`,
          'effect',
          playerId,
          { cardId: sourceCardId }
        );
        break;
      }
      case 'buffAllUnits': {
        const targetPlayer = effect.target === 'ally' ? player : opp;
        for (const u of targetPlayer.battlefield) {
          const uDef = getCardDef(u.cardId);
          if (effect.colorFilter && uDef.color !== effect.colorFilter) continue;
          if (effect.duration === 'turn') {
            u.turnPowerMod += effect.amount;
          } else {
            u.powerMod += effect.amount;
          }
        }
        const sign = effect.amount >= 0 ? `+${effect.amount}` : `${effect.amount}`;
        const durationNote = effect.duration === 'turn' ? 'このターン中、' : '';
        addLog(
          state,
          `${durationNote}${targetPlayer.name}のユニット全体のパワーが${sign}された！`,
          'effect',
          playerId,
          { cardId: sourceCardId }
        );
        enforceZeroPowerDestruction(state);
        break;
      }
      case 'buffSelfByGraveyard': {
        if (sourceUnitInstanceId) {
          const unit = player.battlefield.find((u) => u.instanceId === sourceUnitInstanceId);
          if (unit) {
            const raw = player.graveyard.length * effect.perCard;
            const bonus = effect.maxBonus !== undefined ? Math.min(raw, effect.maxBonus) : raw;
            unit.powerMod += bonus;
            addLog(
              state,
              `墓地${player.graveyard.length}枚により「${sourceDef.name}」のパワー+${bonus}！`,
              'effect',
              playerId,
              { cardId: sourceCardId }
            );
          }
        }
        break;
      }
      case 'buffSelfBySoul': {
        if (sourceUnitInstanceId) {
          const unit = player.battlefield.find((u) => u.instanceId === sourceUnitInstanceId);
          if (unit) {
            const count = effect.colorFilter
              ? getSoulCounts(player)[effect.colorFilter]
              : getTotalSoulCount(player);
            const raw = count * effect.perCard;
            const bonus = effect.maxBonus !== undefined ? Math.min(raw, effect.maxBonus) : raw;
            unit.powerMod += bonus;
            addLog(
              state,
              `ソウル${count}枚により「${sourceDef.name}」のパワー+${bonus}！`,
              'effect',
              playerId,
              { cardId: sourceCardId }
            );
          }
        }
        break;
      }
      case 'drawBySoul': {
        const count = effect.colorFilter
          ? getSoulCounts(player)[effect.colorFilter]
          : getTotalSoulCount(player);
        const raw = Math.floor(count / effect.divisor);
        const amount = effect.maxDraw !== undefined ? Math.min(raw, effect.maxDraw) : raw;
        if (amount > 0) {
          drawCards(state, playerId, amount);
          addLog(state, `ソウル${count}枚により${amount}枚ドローした！`, 'effect', playerId, {
            cardId: sourceCardId,
          });
        }
        break;
      }
      case 'healPerAlly': {
        const amount = player.battlefield.length * effect.perAlly;
        if (amount > 0) {
          const cap = state.rules.maxLife ?? MAX_LIFE;
          const before = player.life;
          player.life = Math.min(cap, player.life + amount);
          const healed = Math.max(0, player.life - before);
          addLog(
            state,
            healed > 0
              ? `味方${player.battlefield.length}体によりライフが${healed}回復（現在 ${player.life}/${cap}）！`
              : `味方${player.battlefield.length}体の回復効果：ライフは既に上限（現在 ${player.life}/${cap}）。`,
            'effect',
            playerId,
            { cardId: sourceCardId }
          );
        }
        break;
      }
      case 'damagePerAlly': {
        const baseAmount = player.battlefield.length * effect.perAlly;
        if (baseAmount > 0) {
          const bonus = getEffectDamageBonus(state, playerId);
          const totalDamage = baseAmount + bonus;
          opp.life -= totalDamage;
          const bonusNote = bonus > 0 ? `（基本${baseAmount}+効果強化${bonus}）` : '';
          addLog(
            state,
            `味方${player.battlefield.length}体により${opp.name}に${totalDamage}ダメージ${bonusNote}！（残りライフ ${opp.life}）`,
            'effect',
            playerId,
            { cardId: sourceCardId }
          );
          checkLifeVictory(state);
        }
        break;
      }
      case 'untapUnit': {
        if (effect.all) {
          for (const u of player.battlefield) {
            u.tapped = false;
          }
          addLog(state, `${player.name}のユニット全てをアンタップした！`, 'effect', playerId, {
            cardId: sourceCardId,
          });
        } else {
          const candidates = getCandidateUnitsForEffect(state, playerId, effect);
          if (candidates.length > 0) {
            state.pendingPrompt = {
              type: 'selectUnit',
              playerId,
              sourceCardId,
              sourceUnitInstanceId,
              effect,
              candidateUnitIds: candidates,
              optional: !!effect.optional,
              message: `「${sourceDef.name}」：アンタップする味方ユニットを選択してください`,
            };
            return;
          }
        }
        break;
      }
      case 'tapEnemyUnit': {
        if (effect.all) {
          for (const u of opp.battlefield) {
            u.tapped = true;
            if (effect.freeze) {
              u.skipNextUntap = true;
            }
          }
          addLog(
            state,
            effect.freeze
              ? `❄️ ${opp.name}のユニット全てをタップし、次の相手ターン開始時アンタップ不可（凍結）にした！`
              : `${opp.name}のユニット全てをタップした！`,
            'effect',
            playerId,
            { cardId: sourceCardId }
          );
        } else {
          const candidates = getCandidateUnitsForEffect(state, playerId, effect);
          if (candidates.length > 0) {
            state.pendingPrompt = {
              type: 'selectUnit',
              playerId,
              sourceCardId,
              sourceUnitInstanceId,
              effect,
              candidateUnitIds: candidates,
              optional: !!effect.optional,
              message: effect.freeze
                ? `「${sourceDef.name}」：タップ＆凍結する相手ユニットを選択してください`
                : `「${sourceDef.name}」：タップする相手ユニットを選択してください`,
            };
            return;
          }
        }
        break;
      }
      case 'grantKeywordAllAllies': {
        let count = 0;
        for (const u of player.battlefield) {
          const uDef = getCardDef(u.cardId);
          if (effect.colorFilter && uDef.color !== effect.colorFilter) continue;
          if (!u.grantedKeywords) u.grantedKeywords = [];
          if (!u.grantedKeywords.includes(effect.keyword)) {
            u.grantedKeywords.push(effect.keyword);
          }
          count++;
        }
        addLog(
          state,
          `⚡ ${player.name}の味方ユニット全体（${count}体）に「${effect.keyword}」を付与した！`,
          'effect',
          playerId,
          { cardId: sourceCardId }
        );
        break;
      }
      case 'destroyUnitWithPowerAtMost': {
        if (effect.all) {
          const targets: Array<{ ownerId: PlayerId; unitId: string }> = [];
          const checkPlayer = (pid: PlayerId) => {
            for (const u of state.players[pid].battlefield) {
              if (getUnitEffectivePower(state, pid, u) <= effect.maxPower) {
                targets.push({ ownerId: pid, unitId: u.instanceId });
              }
            }
          };
          checkPlayer(opponentOf(playerId));
          if (effect.target === 'any') checkPlayer(playerId);
          if (targets.length > 0) {
            for (const t of targets) {
              destroyUnit(state, t.ownerId, t.unitId, `「${sourceDef.name}」の効果`);
            }
            enforceZeroPowerDestruction(state);
          } else {
            addLog(
              state,
              `「${sourceDef.name}」の効果：パワー${effect.maxPower}以下の相手ユニットはいなかった。`,
              'effect',
              playerId,
              { cardId: sourceCardId }
            );
          }
          break;
        }
        const candidates = getCandidateUnitsForEffect(state, playerId, effect);
        if (candidates.length > 0) {
          state.pendingPrompt = {
            type: 'selectUnit',
            playerId,
            sourceCardId,
            sourceUnitInstanceId,
            effect,
            candidateUnitIds: candidates,
            optional: !!effect.optional,
            message: `「${sourceDef.name}」：パワー${effect.maxPower}以下の破壊対象ユニットを選択`,
          };
          return;
        }
        break;
      }
      case 'buffUnit':
      case 'debuffUnit':
      case 'debuffByGraveyard':
      case 'destroyUnitWithPowerAtMostMaxAlly':
      case 'destroyEnemyBySoulPower':
      case 'sendUnitToDeckBottom':
      case 'bounceUnit': {
        const candidates = getCandidateUnitsForEffect(state, playerId, effect);
        if (candidates.length > 0) {
          const label =
            effect.type === 'buffUnit'
              ? `パワー+${effect.amount}するユニットを選択`
              : effect.type === 'debuffUnit'
              ? `パワー-${effect.amount}するユニットを選択`
              : effect.type === 'debuffByGraveyard'
              ? `墓地枚数分パワー減少させる相手ユニットを選択`
              : effect.type === 'destroyUnitWithPowerAtMostMaxAlly'
              ? `味方最大パワー以下の破壊対象相手ユニットを選択`
              : effect.type === 'destroyEnemyBySoulPower'
              ? `ソウル数×${effect.perSoul}以下の破壊対象相手ユニットを選択`
              : effect.type === 'sendUnitToDeckBottom'
              ? `${effect.tappedOnly ? 'タップ状態の' : ''}相手ユニットを山札の下に送る対象を選択`
              : `手札に戻す相手ユニットを選択`;
          state.pendingPrompt = {
            type: 'selectUnit',
            playerId,
            sourceCardId,
            sourceUnitInstanceId,
            effect,
            candidateUnitIds: candidates,
            optional: !!effect.optional,
            message: `「${sourceDef.name}」：${label}`,
          };
          return;
        }
        break;
      }
      case 'soulChargeFromHand': {
        const candidates = getCandidateHandForEffect(state, playerId, effect);
        if (candidates.length > 0) {
          state.pendingPrompt = {
            type: 'selectHandCard',
            playerId,
            sourceCardId,
            effect,
            candidateInstanceIds: candidates,
            optional: !!effect.optional,
            message: `「${sourceDef.name}」：手札からソウルゾーンに置くカードを選択してください`,
          };
          return;
        }
        break;
      }
      case 'cheatPlayFromHand': {
        const candidates = getCandidateHandForEffect(state, playerId, effect);
        if (candidates.length > 0) {
          state.pendingPrompt = {
            type: 'selectHandCard',
            playerId,
            sourceCardId,
            effect,
            candidateInstanceIds: candidates,
            optional: !!effect.optional,
            message:
              effect.cardTypeFilter === 'spell'
                ? `「${sourceDef.name}」：手札から唱えるスペルを選択してください`
                : `「${sourceDef.name}」：手札からコストを支払わずプレイするカードを選択してください`,
          };
          return;
        }
        break;
      }
      case 'reviveFromGrave': {
        const freeSlots = state.rules.maxBattlefieldUnits - player.battlefield.length;
        const candidates = getCandidateGraveForEffect(state, playerId, effect);
        if (freeSlots <= 0 || candidates.length === 0) break;

        const maxSelect = effect.allUpToBoardLimit
          ? Math.min(freeSlots, candidates.length)
          : Math.min(effect.maxCount, freeSlots, candidates.length);

        const triggerOnEnter = effect.triggerOnEnter ?? !effect.allUpToBoardLimit;
        state.pendingPrompt = {
          type: 'selectGraveCard',
          playerId,
          sourceCardId,
          effect,
          candidateInstanceIds: candidates,
          maxSelect,
          optional: !!effect.optional,
          message: !triggerOnEnter
            ? `「${sourceDef.name}」：墓地からバトル場に出すユニットを選択してください（最大${maxSelect}体）`
            : effect.allUpToBoardLimit
            ? `「${sourceDef.name}」：墓地から蘇生するユニットを選択してください（最大${maxSelect}体）`
            : `「${sourceDef.name}」：墓地から蘇生するユニットを${maxSelect}体選択してください`,
        };
        return;
      }
      case 'returnFromGraveToHand': {
        const candidates = getCandidateGraveForEffect(state, playerId, effect);
        if (candidates.length > 0) {
          state.pendingPrompt = {
            type: 'selectGraveCard',
            playerId,
            sourceCardId,
            effect,
            candidateInstanceIds: candidates,
            maxSelect: Math.min(effect.maxCount, candidates.length),
            optional: !!effect.optional,
            message: `「${sourceDef.name}」：墓地から手札に戻すカードを選択してください`,
          };
          return;
        }
        break;
      }
      case 'cheatPlayFromSoul': {
        const candidates = getCandidateSoulForEffect(state, playerId, effect);
        if (candidates.length > 0) {
          state.pendingPrompt = {
            type: 'selectSoulCard',
            playerId,
            sourceCardId,
            effect,
            candidateInstanceIds: candidates,
            optional: !!effect.optional,
            message: `「${sourceDef.name}」：ソウルからバトル場に出すユニットを選択してください`,
          };
          return;
        }
        break;
      }
      case 'soulToHand': {
        const candidates = getCandidateSoulForEffect(state, playerId, effect);
        if (candidates.length > 0) {
          state.pendingPrompt = {
            type: 'selectSoulCard',
            playerId,
            sourceCardId,
            effect,
            candidateInstanceIds: candidates,
            optional: !!effect.optional,
            message: `「${sourceDef.name}」：ソウルゾーンから手札に戻すカードを選択してください`,
          };
          return;
        }
        break;
      }
      case 'recruitFromDeck': {
        const freeSlots = state.rules.maxBattlefieldUnits - player.battlefield.length;
        const candidates = getCandidateDeckForEffect(state, playerId, effect);
        if (freeSlots <= 0 || candidates.length === 0) {
          addLog(
            state,
            `「${sourceDef.name}」の効果：山札にバトル場へ出せる対象ユニットがいなかった。`,
            'effect',
            playerId,
            { cardId: sourceCardId }
          );
          break;
        }
        const maxSelect = Math.min(effect.maxCount, freeSlots, candidates.length);
        state.pendingPrompt = {
          type: 'selectDeck',
          playerId,
          sourceCardId,
          effect,
          candidateCards: candidates.map((c) => ({ ...c })),
          maxSelect,
          optional: !!effect.optional,
          message:
            maxSelect > 1
              ? `「${sourceDef.name}」：山札からバトル場に出すユニットを選択してください（最大${maxSelect}体）`
              : `「${sourceDef.name}」：山札からバトル場に出すユニットを1体選択してください`,
        };
        return;
      }
    }
  }

  // If queue is empty and no pending prompt, check auto turn end when memory < 0
  if (
    state.phase === 'main' &&
    state.pendingPrompt === null &&
    state.effectQueue.length === 0 &&
    state.checkTurnEndAfterQueue
  ) {
    state.checkTurnEndAfterQueue = false;
    if (state.memory < 0) {
      const oppMemory = Math.min(state.rules.maxMemory, -state.memory);
      addLog(
        state,
        `エナジーが相手側(${oppMemory})に渡ったため、ターン自動終了！`,
        'turn',
        state.activePlayer
      );
      advanceTurn(state, oppMemory);
    }
  }
}

// =========================================================================
// Combat Resolution
// =========================================================================

function resolveCombat(
  state: GameState,
  attackerOwner: PlayerId,
  attackerId: string,
  target: { kind: 'player' } | { kind: 'unit'; unitId: string }
): void {
  const atkPlayer = state.players[attackerOwner];
  const defOwner = opponentOf(attackerOwner);
  const defPlayer = state.players[defOwner];

  const attacker = atkPlayer.battlefield.find((u) => u.instanceId === attackerId);
  if (!attacker) return;

  const atkDef = getCardDef(attacker.cardId);
  const atkPow = getUnitEffectivePower(state, attackerOwner, attacker);

  if (target.kind === 'player') {
    const dmg = Math.max(0, atkPow);
    defPlayer.life -= dmg;
    addLog(
      state,
      `⚔️ ${atkPlayer.name}の「${atkDef.name}」(パワー${atkPow})が${defPlayer.name}へダイレクトアタック！ ${dmg}ダメージ！（残りライフ ${defPlayer.life}）`,
      'combat',
      attackerOwner,
      { cardId: attacker.cardId }
    );
    checkLifeVictory(state);
  } else {
    const defender = defPlayer.battlefield.find((u) => u.instanceId === target.unitId);
    if (!defender) return;
    const defDef = getCardDef(defender.cardId);
    const defPow = getUnitEffectivePower(state, defOwner, defender);

    addLog(
      state,
      `⚔️ バトル発生！「${atkDef.name}」(P:${atkPow}) VS 「${defDef.name}」(P:${defPow})`,
      'combat',
      attackerOwner,
      { cardId: attacker.cardId, relatedCardIds: [attacker.cardId, defender.cardId] }
    );

    if (atkPow > defPow) {
      destroyUnit(state, defOwner, defender.instanceId, 'バトル敗北');
    } else if (atkPow < defPow) {
      destroyUnit(state, attackerOwner, attacker.instanceId, 'バトル敗北');
    } else {
      destroyUnit(state, defOwner, defender.instanceId, '相打ち');
      destroyUnit(state, attackerOwner, attacker.instanceId, '相打ち');
    }

    enforceZeroPowerDestruction(state);
  }
}

// =========================================================================
// Main Action Dispatcher (Pure - returns new GameState)
// =========================================================================

export function applyAction(
  prevState: GameState,
  action: GameAction,
  rng: () => number = Math.random
): { state: GameState; error?: string } {
  const state = cloneState(prevState);

  if (action.type === 'SURRENDER') {
    if (state.phase === 'gameover') return { state };
    declareWinner(state, opponentOf(action.playerId), `${state.players[action.playerId].name}の降参`);
    return { state };
  }

  if (state.phase === 'gameover') {
    return { state: prevState, error: 'ゲームは既に終了しています' };
  }

  // ---- MULLIGAN PHASE ----
  if (action.type === 'MULLIGAN') {
    if (state.phase !== 'mulligan') {
      return { state: prevState, error: 'マリガンフェイズではありません' };
    }
    const player = state.players[action.playerId];
    if (player.mulliganDone) {
      return { state: prevState, error: 'マリガンは完了しています' };
    }
    const uniqueIds = Array.from(new Set(action.returnInstanceIds));
    const returned: CardInstance[] = [];
    for (const id of uniqueIds) {
      const idx = player.hand.findIndex((c) => c.instanceId === id);
      if (idx !== -1) {
        returned.push(player.hand.splice(idx, 1)[0]);
      }
    }
    if (returned.length > 0) {
      player.deck.push(...returned);
      player.deck = shuffleArray(player.deck, rng);
      for (let i = 0; i < returned.length; i++) {
        if (player.deck.length > 0) {
          player.hand.push(player.deck.shift()!);
        }
      }
    }
    player.mulliganDone = true;
    addLog(
      state,
      `${player.name}はマリガンで${returned.length}枚入れ替えた。`,
      'info',
      action.playerId
    );

    if (state.players[0].mulliganDone && state.players[1].mulliganDone) {
      startFirstTurn(state);
    }
    return { state };
  }

  if (state.phase !== 'main') {
    return { state: prevState, error: 'マリガン完了を待っています' };
  }

  // ---- PENDING PROMPTS ----
  if (state.pendingPrompt !== null) {
    const prompt = state.pendingPrompt;

    if (prompt.type === 'blocker') {
      if (action.type !== 'RESPOND_BLOCKER' || action.playerId !== prompt.playerId) {
        return { state: prevState, error: 'ブロッカー選択待ちです' };
      }
      state.pendingPrompt = null;

      let finalTarget = prompt.originalTarget;
      if (action.blockerUnitId !== null) {
        if (!prompt.blockerCandidateIds.includes(action.blockerUnitId)) {
          return { state: prevState, error: '無効なブロッカーです' };
        }
        const defender = state.players[prompt.playerId];
        const blocker = defender.battlefield.find((u) => u.instanceId === action.blockerUnitId);
        if (blocker) {
          blocker.tapped = true;
          const bDef = getCardDef(blocker.cardId);
          addLog(
            state,
            `🛡️ ${defender.name}の「${bDef.name}」がブロック！`,
            'combat',
            prompt.playerId,
            { cardId: blocker.cardId }
          );
          finalTarget = { kind: 'unit', unitId: blocker.instanceId };
        }
      }

      resolveCombat(state, prompt.attackerOwner, prompt.attackerId, finalTarget);
      return { state };
    }

    if (prompt.type === 'selectUnit') {
      if (action.type !== 'RESPOND_SELECT_UNIT' || action.playerId !== prompt.playerId) {
        return { state: prevState, error: 'ユニット対象選択待ちです' };
      }
      if (action.unitId === null) {
        if (!prompt.optional) {
          return { state: prevState, error: '対象の選択は必須です' };
        }
        state.pendingPrompt = null;
        processEffectQueue(state, rng);
        return { state };
      }
      if (!prompt.candidateUnitIds.includes(action.unitId)) {
        return { state: prevState, error: '無効な対象ユニットです' };
      }
      state.pendingPrompt = null;
      applyTargetedUnitEffect(state, prompt.playerId, prompt.effect, action.unitId);
      processEffectQueue(state, rng);
      return { state };
    }

    if (prompt.type === 'selectHandCard') {
      if (action.type !== 'RESPOND_SELECT_HAND' || action.playerId !== prompt.playerId) {
        return { state: prevState, error: '手札選択待ちです' };
      }
      if (action.instanceId === null) {
        if (!prompt.optional) {
          return { state: prevState, error: '手札の選択は必須です' };
        }
        state.pendingPrompt = null;
        processEffectQueue(state, rng);
        return { state };
      }
      if (!prompt.candidateInstanceIds.includes(action.instanceId)) {
        return { state: prevState, error: '無効な手札カードです' };
      }
      state.pendingPrompt = null;
      const player = state.players[prompt.playerId];

      if (prompt.effect.type === 'soulChargeFromHand') {
        const idx = player.hand.findIndex((c) => c.instanceId === action.instanceId);
        if (idx !== -1) {
          const [card] = player.hand.splice(idx, 1);
          player.soulZone.push(card);
          const cDef = getCardDef(card.cardId);
          const colorlessNote = cDef.color === 'rainbow' ? '（※無色のためソウル加算なし）' : '';
          addLog(
            state,
            `${player.name}は効果で「${cDef.name}」をソウルゾーンに置いた${colorlessNote}。`,
            'effect',
            prompt.playerId,
            { cardId: card.cardId }
          );
        }
      } else if (prompt.effect.type === 'cheatPlayFromHand') {
        playCardInternal(state, prompt.playerId, action.instanceId, {
          free: true,
          prependQueue: true,
        });
      }

      processEffectQueue(state, rng);
      return { state };
    }

    if (prompt.type === 'selectGraveCard') {
      if (action.type !== 'RESPOND_SELECT_GRAVE' || action.playerId !== prompt.playerId) {
        return { state: prevState, error: '墓地カード選択待ちです' };
      }
      const uniqueIds = Array.from(new Set(action.instanceIds)).filter((id) =>
        prompt.candidateInstanceIds.includes(id)
      );
      if (uniqueIds.length === 0 && !prompt.optional) {
        return { state: prevState, error: '1枚以上選択してください' };
      }
      if (uniqueIds.length > prompt.maxSelect) {
        return { state: prevState, error: `最大${prompt.maxSelect}枚まで選択できます` };
      }

      state.pendingPrompt = null;
      const player = state.players[prompt.playerId];

      if (prompt.effect.type === 'reviveFromGrave') {
        const triggerOnEnter = prompt.effect.triggerOnEnter ?? !prompt.effect.allUpToBoardLimit;
        for (const id of uniqueIds) {
          const idx = player.graveyard.findIndex((c) => c.instanceId === id);
          if (idx === -1) continue;
          if (player.battlefield.length >= state.rules.maxBattlefieldUnits) break;
          const [card] = player.graveyard.splice(idx, 1);
          const cDef = getCardDef(card.cardId);
          addLog(
            state,
            triggerOnEnter
              ? `💀 ${player.name}は墓地から「${cDef.name}」をバトル場に蘇生した！`
              : `💀 ${player.name}は墓地から「${cDef.name}」をバトル場に出した！`,
            'effect',
            prompt.playerId,
            { cardId: card.cardId }
          );
          putUnitIntoBattleZone(state, prompt.playerId, card, {
            triggerOnEnter,
            prependQueue: false,
            cheated: true,
          });
        }
      } else if (prompt.effect.type === 'returnFromGraveToHand') {
        for (const id of uniqueIds) {
          const idx = player.graveyard.findIndex((c) => c.instanceId === id);
          if (idx === -1) continue;
          const [card] = player.graveyard.splice(idx, 1);
          player.hand.push(card);
          const cDef = getCardDef(card.cardId);
          addLog(
            state,
            `${player.name}は墓地から「${cDef.name}」を手札に戻した。`,
            'effect',
            prompt.playerId,
            { cardId: card.cardId }
          );
        }
      }

      processEffectQueue(state, rng);
      return { state };
    }

    if (prompt.type === 'selectSoulCard') {
      if (action.type !== 'RESPOND_SELECT_SOUL' || action.playerId !== prompt.playerId) {
        return { state: prevState, error: 'ソウルゾーン選択待ちです' };
      }
      if (action.instanceId === null) {
        if (!prompt.optional) {
          return { state: prevState, error: 'カードの選択は必須です' };
        }
        state.pendingPrompt = null;
        processEffectQueue(state, rng);
        return { state };
      }
      if (!prompt.candidateInstanceIds.includes(action.instanceId)) {
        return { state: prevState, error: '無効なソウルカードです' };
      }
      state.pendingPrompt = null;
      const player = state.players[prompt.playerId];
      const idx = player.soulZone.findIndex((c) => c.instanceId === action.instanceId);
      if (idx !== -1) {
        const [card] = player.soulZone.splice(idx, 1);
        const cDef = getCardDef(card.cardId);
        if (prompt.effect.type === 'cheatPlayFromSoul') {
          const triggerOnEnter = prompt.effect.triggerOnEnter ?? false;
          if (cDef.type === 'unit') {
            addLog(
              state,
              `🌿 ${player.name}はソウルから「${cDef.name}」をバトル場に出した！`,
              'effect',
              prompt.playerId,
              { cardId: card.cardId }
            );
            putUnitIntoBattleZone(state, prompt.playerId, card, {
              triggerOnEnter,
              prependQueue: false,
              cheated: true,
            });
          } else if (cDef.type === 'field') {
            player.fieldZone.push({
              instanceId: card.instanceId,
              cardId: card.cardId,
              owner: prompt.playerId,
            });
            addLog(
              state,
              `🌿 ${player.name}はソウルから「${cDef.name}」をバトル場に出した！`,
              'effect',
              prompt.playerId,
              { cardId: card.cardId }
            );
            if (triggerOnEnter) {
              for (const effect of cDef.effects) {
                state.effectQueue.push({
                  kind: 'effect',
                  playerId: prompt.playerId,
                  sourceCardId: cDef.id,
                  effect,
                });
              }
            }
            enforceZeroPowerDestruction(state);
          } else {
            player.graveyard.push(card);
            addLog(
              state,
              `🌿 ${player.name}はソウルから「${cDef.name}」を唱えた！`,
              'effect',
              prompt.playerId,
              { cardId: card.cardId }
            );
            for (const effect of cDef.effects) {
              state.effectQueue.push({
                kind: 'effect',
                playerId: prompt.playerId,
                sourceCardId: cDef.id,
                effect,
              });
            }
          }
        } else {
          player.hand.push(card);
          addLog(
            state,
            `${player.name}はソウルゾーンから「${cDef.name}」を手札に戻した。`,
            'effect',
            prompt.playerId,
            { cardId: card.cardId }
          );
        }
      }
      processEffectQueue(state, rng);
      return { state };
    }

    if (prompt.type === 'selectDeck') {
      if (action.type !== 'RESPOND_SELECT_DECK' || action.playerId !== prompt.playerId) {
        return { state: prevState, error: '山札カード選択待ちです' };
      }
      const allowedIds = new Set(prompt.candidateCards.map((c) => c.instanceId));
      const uniqueIds = Array.from(new Set(action.instanceIds)).filter((id) =>
        allowedIds.has(id)
      );
      if (uniqueIds.length === 0 && !prompt.optional) {
        return { state: prevState, error: '1枚以上選択してください' };
      }
      if (uniqueIds.length > prompt.maxSelect) {
        return { state: prevState, error: `最大${prompt.maxSelect}体まで選択できます` };
      }

      state.pendingPrompt = null;
      const player = state.players[prompt.playerId];
      const recruitedCards: CardInstance[] = [];

      for (const id of uniqueIds) {
        const idx = player.deck.findIndex((c) => c.instanceId === id);
        if (idx === -1) continue;
        if (player.battlefield.length + recruitedCards.length >= state.rules.maxBattlefieldUnits) {
          break;
        }
        const [card] = player.deck.splice(idx, 1);
        recruitedCards.push(card);
      }

      // Shuffle deck after searching, BEFORE summoned units' ETB / anti-cheat deck-bottom returns resolve
      player.deck = shuffleArray(player.deck, rng);

      if (recruitedCards.length > 0) {
        const triggerOnEnter =
          prompt.effect.type === 'recruitFromDeck'
            ? (prompt.effect.triggerOnEnter ?? false)
            : false;
        for (const card of recruitedCards) {
          const cDef = getCardDef(card.cardId);
          addLog(
            state,
            `🌸 ${player.name}は山札から「${cDef.name}」をバトル場に出した！（山札をシャッフル）`,
            'effect',
            prompt.playerId,
            { cardId: card.cardId }
          );
          putUnitIntoBattleZone(state, prompt.playerId, card, {
            triggerOnEnter,
            prependQueue: false,
            cheated: true,
          });
        }
      } else {
        addLog(
          state,
          `${player.name}は山札からユニットを出さずに山札をシャッフルした。`,
          'effect',
          prompt.playerId,
          { cardId: prompt.sourceCardId }
        );
      }

      processEffectQueue(state, rng);
      return { state };
    }
  }

  // ---- MAIN PHASE ACTIONS (Active Player Only) ----
  if (action.playerId !== state.activePlayer) {
    return { state: prevState, error: '自分のターンではありません' };
  }

  if (action.type === 'SOUL_CHARGE') {
    if (!canSoulCharge(state, action.playerId)) {
      return { state: prevState, error: '今ターンはソウルチャージできません' };
    }
    const player = state.players[action.playerId];
    const idx = player.hand.findIndex((c) => c.instanceId === action.handInstanceId);
    if (idx === -1) {
      return { state: prevState, error: '手札にそのカードがありません' };
    }
    const [card] = player.hand.splice(idx, 1);
    player.soulZone.push(card);
    state.soulChargedThisTurn = true;
    const def = getCardDef(card.cardId);
    const colorlessNote = def.color === 'rainbow' ? '（※無色のためソウル加算なし）' : '';
    addLog(
      state,
      `✨ ${player.name}は「${def.name}」をソウルチャージし、1枚ドローした${colorlessNote}！`,
      'info',
      action.playerId,
      { cardId: card.cardId }
    );
    drawCards(state, action.playerId, 1);
    return { state };
  }

  if (action.type === 'PLAY_CARD') {
    if (action.useOverflow) {
      const ofCheck = canPlayCardViaOverflow(state, action.playerId, action.handInstanceId);
      if (!ofCheck.ok) {
        return { state: prevState, error: ofCheck.reason };
      }
      state.checkTurnEndAfterQueue = true;
      playCardInternal(state, action.playerId, action.handInstanceId, {
        free: true,
        viaOverflow: true,
      });
      processEffectQueue(state, rng);
      return { state };
    }

    const check = canPlayCard(state, action.playerId, action.handInstanceId);
    if (!check.ok) {
      return { state: prevState, error: check.reason };
    }
    state.checkTurnEndAfterQueue = true;
    playCardInternal(state, action.playerId, action.handInstanceId, { free: false });
    processEffectQueue(state, rng);
    return { state };
  }

  if (action.type === 'ATTACK') {
    const attacker = state.players[action.playerId].battlefield.find(
      (u) => u.instanceId === action.attackerInstanceId
    );
    if (!attacker) {
      return { state: prevState, error: '攻撃ユニットが見つかりません' };
    }
    if (!canUnitAttack(state, action.playerId, attacker)) {
      return { state: prevState, error: 'このユニットは攻撃できません（タップ済または召喚酔い）' };
    }

    const defOwner = opponentOf(action.playerId);
    const defPlayer = state.players[defOwner];

    if (action.target.kind === 'unit') {
      const targetUnitId = action.target.unitId;
      const targetUnit = defPlayer.battlefield.find(
        (u) => u.instanceId === targetUnitId
      );
      if (!targetUnit) {
        return { state: prevState, error: '攻撃対象の相手ユニットが存在しません' };
      }
      if (!targetUnit.tapped) {
        return { state: prevState, error: 'アンタップ状態の相手ユニットには攻撃できません' };
      }
    }

    // Tap attacker
    attacker.tapped = true;

    // Check defender untapped Blockers
    const blockerCandidates = defPlayer.battlefield
      .filter((u) => !u.tapped && unitHasKeyword(state, defOwner, u, 'ブロッカー'))
      .map((u) => u.instanceId);

    if (blockerCandidates.length > 0) {
      const atkDef = getCardDef(attacker.cardId);
      addLog(
        state,
        `⚔️ ${state.players[action.playerId].name}の「${atkDef.name}」が攻撃宣言！（ブロッカー確認中）`,
        'combat',
        action.playerId,
        { cardId: attacker.cardId }
      );
      state.pendingPrompt = {
        type: 'blocker',
        playerId: defOwner,
        attackerId: attacker.instanceId,
        attackerOwner: action.playerId,
        originalTarget: action.target,
        blockerCandidateIds: blockerCandidates,
      };
      return { state };
    }

    resolveCombat(state, action.playerId, attacker.instanceId, action.target);
    return { state };
  }

  if (action.type === 'END_TURN') {
    if (state.memory < 0) {
      return { state: prevState, error: 'ターン終了処理中です' };
    }
    addLog(
      state,
      `${state.players[action.playerId].name}がターン終了（パス）を宣言！ 相手にエナジー+${state.rules.passOpponentMemory}。`,
      'turn',
      action.playerId
    );
    advanceTurn(state, state.rules.passOpponentMemory);
    return { state };
  }

  return { state: prevState, error: '未対応のアクションです' };
}

// =========================================================================
// Client Projection (Hides opponent hand & deck for authoritative PvP)
// =========================================================================

export function sanitizeStateForPlayer(
  state: GameState,
  viewerId: PlayerId
): ClientGameState {
  const sanitizePlayer = (p: PlayerState): SanitizedPlayerState => {
    const isViewer = p.id === viewerId;
    return {
      id: p.id,
      name: p.name,
      life: p.life,
      maxLife: p.maxLife,
      hand: isViewer ? p.hand : [],
      handCount: p.hand.length,
      deckCount: p.deck.length,
      soulZone: p.soulZone,
      graveyard: p.graveyard,
      battlefield: p.battlefield,
      fieldZone: p.fieldZone,
      mulliganDone: p.mulliganDone,
    };
  };

  // Also hide pendingPrompt details if it's opponent's private hand or deck choice
  let pendingPrompt = state.pendingPrompt;
  if (
    pendingPrompt &&
    pendingPrompt.playerId !== viewerId &&
    pendingPrompt.type === 'selectHandCard'
  ) {
    pendingPrompt = {
      ...pendingPrompt,
      candidateInstanceIds: [],
    };
  } else if (
    pendingPrompt &&
    pendingPrompt.playerId !== viewerId &&
    pendingPrompt.type === 'selectDeck'
  ) {
    pendingPrompt = {
      ...pendingPrompt,
      candidateCards: [],
    };
  }

  return {
    phase: state.phase,
    rules: state.rules,
    turnNumber: state.turnNumber,
    activePlayer: state.activePlayer,
    firstPlayer: state.firstPlayer,
    memory: state.memory,
    soulChargedThisTurn: state.soulChargedThisTurn,
    cardsPlayedThisTurn: state.cardsPlayedThisTurn,
    players: [sanitizePlayer(state.players[0]), sanitizePlayer(state.players[1])],
    pendingPrompt,
    effectQueue: state.effectQueue,
    checkTurnEndAfterQueue: state.checkTurnEndAfterQueue,
    winner: state.winner,
    winReason: state.winReason,
    logs: state.logs,
    nextInstanceSeq: state.nextInstanceSeq,
    nextLogSeq: state.nextLogSeq,
  };
}
