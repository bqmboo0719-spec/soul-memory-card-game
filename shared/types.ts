export type Color = 'red' | 'blue' | 'green' | 'pink' | 'white' | 'black' | 'rainbow';
export type BaseColor = Exclude<Color, 'rainbow'>;

export type CardClass =
  | 'ファイター'
  | 'マジシャン'
  | 'サモナー'
  | 'ダンサー'
  | 'プリースト'
  | 'ウィザード'
  | '無色';

export type CardType = 'unit' | 'spell' | 'field';
export type Rarity = 'C' | 'R' | 'SR' | 'UR';
export type Keyword = 'ブロッカー' | '速攻' | 'オーバーフロー';
export type PlayerId = 0 | 1;

export type OverflowCondition = {
  type: 'cardsPlayedThisTurnAtLeast';
  count: number;
};

export type CostReductionDef = {
  type: 'perTotalSoul';
  amount: number;
};

export type SoulRequirement = Partial<Record<BaseColor, number>>;

export type EffectDef =
  | { type: 'draw'; amount: number }
  | { type: 'memoryGain'; amount: number }
  | { type: 'soulChargeFromDeck'; amount: number }
  | { type: 'soulChargeFromHand'; maxCount: number; optional?: boolean }
  | {
      type: 'buffUnit';
      amount: number;
      target: 'ally' | 'any';
      duration?: 'permanent' | 'turn';
      optional?: boolean;
    }
  | {
      type: 'buffAllUnits';
      amount: number;
      target: 'ally' | 'enemy';
      colorFilter?: BaseColor;
      duration?: 'permanent' | 'turn';
    }
  | {
      type: 'debuffUnit';
      amount: number;
      target: 'enemy' | 'any';
      duration?: 'permanent' | 'turn';
      optional?: boolean;
    }
  | { type: 'healLife'; amount: number }
  | { type: 'dealDamage'; amount: number }
  | { type: 'millSelf'; amount: number }
  | {
      type: 'reviveFromGrave';
      maxCost?: number;
      maxCount: number;
      allUpToBoardLimit?: boolean;
      colorFilter?: BaseColor;
      triggerOnEnter?: boolean;
      optional?: boolean;
    }
  | {
      type: 'cheatPlayFromHand';
      maxCost: number;
      colorFilter?: BaseColor;
      cardTypeFilter?: CardType;
      ignoreSoulReq?: boolean;
      optional?: boolean;
    }
  | {
      type: 'cheatPlayFromSoul';
      maxCost: number;
      colorFilter?: BaseColor;
      cardTypeFilter?: CardType;
      triggerOnEnter?: boolean;
      optional?: boolean;
    }
    | {
      type: 'destroyUnitWithPowerAtMost';
      maxPower: number;
      target: 'enemy' | 'any';
      all?: boolean;
      optional?: boolean;
    }
  | {
      type: 'destroyUnitWithPowerAtMostMaxAlly';
      target: 'enemy';
      optional?: boolean;
    }
  | {
      type: 'destroyEnemyBySoulPower';
      perSoul: number;
      colorFilter?: BaseColor;
      optional?: boolean;
    }
  | {
      type: 'sendUnitToDeckBottom';
      target: 'enemy' | 'any';
      tappedOnly?: boolean;
      maxPower?: number;
      optional?: boolean;
    }
  | { type: 'untapUnit'; target: 'ally'; all?: boolean; optional?: boolean }
  | { type: 'tapEnemyUnit'; all?: boolean; freeze?: boolean; optional?: boolean }
  | { type: 'grantKeywordAllAllies'; keyword: Keyword; colorFilter?: BaseColor }
  | {
      type: 'returnFromGraveToHand';
      maxCount: number;
      cardTypeFilter?: CardType;
      optional?: boolean;
    }
  | { type: 'bounceUnit'; target: 'enemy'; maxCost?: number; optional?: boolean }
  | { type: 'buffSelfByGraveyard'; perCard: number; maxBonus?: number }
  | { type: 'buffSelfBySoul'; perCard: number; colorFilter?: BaseColor; maxBonus?: number }
  | { type: 'debuffByGraveyard'; perCard: number; maxAmount?: number; optional?: boolean }
  | { type: 'drawBySoul'; colorFilter?: BaseColor; divisor: number; maxDraw?: number }
  | { type: 'healPerAlly'; perAlly: number }
  | { type: 'damagePerAlly'; perAlly: number }
  | { type: 'soulToHand'; optional?: boolean }
  | {
      type: 'recruitFromDeck';
      exactCost?: number;
      maxCost?: number;
      colorFilter?: BaseColor;
      cardTypeFilter?: CardType;
      maxCount: number;
      triggerOnEnter?: boolean;
      optional?: boolean;
    }
  | { type: 'winGame' };

export type PassiveDef =
  | {
      type: 'allyPowerAura';
      amount: number;
      colorFilter?: BaseColor;
      keywordFilter?: Keyword;
      excludeSelf?: boolean;
    }
  | { type: 'enemyPowerAura'; amount: number }
  | { type: 'onSummonBuff'; amount: number; colorFilter?: BaseColor }
  | { type: 'graveyardPowerBonus'; perCard: number; target: 'self' | 'allAllies' }
  | {
      type: 'soulPowerBonus';
      perCard: number;
      colorFilter?: BaseColor;
      target: 'self' | 'allAllies';
      targetColorFilter?: BaseColor;
    }
  | { type: 'startOfTurnDraw'; amount: number }
  | { type: 'startOfTurnHeal'; amount: number }
  | { type: 'startOfTurnMemory'; amount: number }
  | { type: 'startOfTurnSoulFromDeck'; amount: number }
  | { type: 'startOfTurnMill'; amount: number }
  | { type: 'startOfTurnBuffAll'; amount: number }
  | { type: 'grantKeywordToAllies'; keyword: Keyword; colorFilter?: BaseColor }
  | { type: 'antiCheatSummonToDeckBottom' }
  | { type: 'taxEnemySpellCost'; amount: number }
  | { type: 'effectDamageBonus'; amount: number };

export interface CardDef {
  id: string;
  name: string;
  color: Color;
  cardClass: CardClass;
  type: CardType;
  cost: number;
  power?: number; // Units only
  soulReq: SoulRequirement;
  keywords: Keyword[];
  overflow?: OverflowCondition;
  costReduction?: CostReductionDef;
  effects: EffectDef[];
  passives: PassiveDef[];
  rarity: Rarity;
  text: string;
  flavor?: string;
}

export interface CardInstance {
  instanceId: string;
  cardId: string;
  owner: PlayerId;
}

export interface UnitInstance extends CardInstance {
  tapped: boolean;
  skipNextUntap: boolean;
  summoningSick: boolean;
  powerMod: number; // permanent buffs/debuffs
  turnPowerMod: number; // until end of turn
  grantedKeywords: Keyword[];
}

export interface FieldInstance extends CardInstance {}

export interface PlayerState {
  id: PlayerId;
  name: string;
  life: number;
  maxLife: number;
  deck: CardInstance[];
  hand: CardInstance[];
  soulZone: CardInstance[];
  graveyard: CardInstance[];
  battlefield: UnitInstance[];
  fieldZone: FieldInstance[];
  mulliganDone: boolean;
}

export interface RulesConfig {
  startingLife: number;
  maxLife: number;
  victoryMode: 'life';
  maxBattlefieldUnits: number;
  maxFieldCards: number;
  maxMemory: number;
  minMemory: number;
  passOpponentMemory: number;
  deckSize: number;
  maxCopiesPerCard: number;
}

export const STARTING_LIFE = 40;
export const MAX_LIFE = 50;

export const DEFAULT_RULES: RulesConfig = {
  startingLife: STARTING_LIFE,
  maxLife: MAX_LIFE,
  victoryMode: 'life',
  maxBattlefieldUnits: 7,
  maxFieldCards: 3,
  maxMemory: 5,
  minMemory: -5,
  passOpponentMemory: 2,
  deckSize: 40,
  maxCopiesPerCard: 4,
};

export type QueuedEffect =
  | {
      kind?: 'effect';
      playerId: PlayerId;
      sourceCardId: string;
      sourceUnitInstanceId?: string;
      effect: EffectDef;
    }
  | {
      kind: 'antiCheatReturn';
      metaOwnerId: PlayerId;
      metaSourceCardId: string;
      targetOwnerId: PlayerId;
      targetUnitInstanceId: string;
    };

export type PendingPrompt =
  | {
      type: 'blocker';
      playerId: PlayerId; // defending player
      attackerId: string;
      attackerOwner: PlayerId;
      originalTarget: { kind: 'player' } | { kind: 'unit'; unitId: string };
      blockerCandidateIds: string[];
    }
  | {
      type: 'selectUnit';
      playerId: PlayerId;
      sourceCardId: string;
      sourceUnitInstanceId?: string;
      effect: EffectDef;
      candidateUnitIds: string[];
      optional: boolean;
      message: string;
    }
  | {
      type: 'selectHandCard';
      playerId: PlayerId;
      sourceCardId: string;
      effect: EffectDef;
      candidateInstanceIds: string[];
      optional: boolean;
      message: string;
    }
  | {
      type: 'selectGraveCard';
      playerId: PlayerId;
      sourceCardId: string;
      effect: EffectDef;
      candidateInstanceIds: string[];
      maxSelect: number;
      optional: boolean;
      message: string;
    }
  | {
      type: 'selectSoulCard';
      playerId: PlayerId;
      sourceCardId: string;
      effect: EffectDef;
      candidateInstanceIds: string[];
      optional: boolean;
      message: string;
    }
  | {
      type: 'selectDeck';
      playerId: PlayerId;
      sourceCardId: string;
      effect: EffectDef;
      candidateCards: CardInstance[];
      maxSelect: number;
      optional: boolean;
      message: string;
    };

export interface LogEntry {
  id: number;
  turn: number;
  playerId: PlayerId | null;
  text: string;
  kind: 'info' | 'play' | 'combat' | 'effect' | 'turn' | 'win';
  cardId?: string;
  relatedCardIds?: string[];
  viaOverflow?: boolean;
}

export interface GameState {
  phase: 'mulligan' | 'main' | 'gameover';
  rules: RulesConfig;
  turnNumber: number;
  activePlayer: PlayerId;
  firstPlayer: PlayerId;
  /**
   * Shared 5-0-5 memory gauge from the active player's perspective.
   * Range: -5 .. +5.
   * Positive = active player's side; 0 = center; Negative = opponent's side (auto-ends turn after card resolution).
   */
  memory: number;
  soulChargedThisTurn: boolean;
  cardsPlayedThisTurn: number;
  players: [PlayerState, PlayerState];
  pendingPrompt: PendingPrompt | null;
  effectQueue: QueuedEffect[];
  checkTurnEndAfterQueue: boolean;
  winner: PlayerId | null;
  winReason: string | null;
  logs: LogEntry[];
  nextInstanceSeq: number;
  nextLogSeq: number;
}

export type GameAction =
  | { type: 'MULLIGAN'; playerId: PlayerId; returnInstanceIds: string[] }
  | { type: 'SOUL_CHARGE'; playerId: PlayerId; handInstanceId: string }
  | { type: 'PLAY_CARD'; playerId: PlayerId; handInstanceId: string; useOverflow?: boolean }
  | {
      type: 'ATTACK';
      playerId: PlayerId;
      attackerInstanceId: string;
      target: { kind: 'player' } | { kind: 'unit'; unitId: string };
    }
  | { type: 'RESPOND_BLOCKER'; playerId: PlayerId; blockerUnitId: string | null }
  | { type: 'RESPOND_SELECT_UNIT'; playerId: PlayerId; unitId: string | null }
  | { type: 'RESPOND_SELECT_HAND'; playerId: PlayerId; instanceId: string | null }
  | { type: 'RESPOND_SELECT_GRAVE'; playerId: PlayerId; instanceIds: string[] }
  | { type: 'RESPOND_SELECT_SOUL'; playerId: PlayerId; instanceId: string | null }
  | { type: 'RESPOND_SELECT_DECK'; playerId: PlayerId; instanceIds: string[] }
  | { type: 'END_TURN'; playerId: PlayerId }
  | { type: 'SURRENDER'; playerId: PlayerId };

// Sanitized state sent to a player over WebSocket (hides opponent hand & deck contents)
export interface SanitizedPlayerState extends Omit<PlayerState, 'hand' | 'deck'> {
  hand: CardInstance[];
  handCount: number;
  deckCount: number;
}

export interface ClientGameState extends Omit<GameState, 'players'> {
  players: [SanitizedPlayerState, SanitizedPlayerState];
}

export type PvpMatchMode = 'ranked' | 'casual' | 'room';
export type PvpQueueMode = 'ranked' | 'casual';
export type RankTierId = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond' | 'master';

export interface PvpPlayerRatingInfo {
  playerId: string;
  name: string;
  rating: number;
  tier: RankTierId;
}

export interface PvpRatingResult {
  matchId: string;
  matchMode: PvpMatchMode;
  won: boolean;
  opponentName: string;
  ratingBefore: number;
  ratingAfter: number;
  ratingDelta: number;
  tierBefore: RankTierId;
  tierAfter: RankTierId;
  promoted: boolean;
  coinReward: number;
  winStreak: number;
  reason?: string;
}

export interface LeaderboardEntry {
  playerId: string;
  name: string;
  rating: number;
  tier: RankTierId;
  wins: number;
  losses: number;
  winStreak: number;
}

export interface QueueCounts {
  rankedWaiting: number;
  casualWaiting: number;
}

// WebSocket PvP protocol
export type ClientToServerMessage =
  | { type: 'CREATE_ROOM'; playerName: string; deck: string[]; playerId?: string; rating?: number }
  | {
      type: 'JOIN_ROOM';
      roomCode: string;
      playerName: string;
      deck: string[];
      playerId?: string;
      rating?: number;
    }
  | {
      type: 'QUICK_MATCH';
      playerName: string;
      deck: string[];
      mode?: PvpQueueMode;
      playerId?: string;
      rating?: number;
    }
  | { type: 'RECONNECT'; sessionId: string; roomCode?: string }
  | { type: 'CANCEL_QUEUE' }
  | { type: 'LEAVE_ROOM' }
  | { type: 'GET_LEADERBOARD' }
  | { type: 'ACTION'; action: GameAction }
  | { type: 'REMATCH'; deck: string[] };

export type ServerToClientMessage =
  | { type: 'ROOM_CREATED'; roomCode: string; playerId: PlayerId; sessionId: string }
  | { type: 'QUEUE_JOINED'; mode?: PvpQueueMode; queueCounts?: QueueCounts }
  | { type: 'QUEUE_LEFT'; queueCounts?: QueueCounts }
  | {
      type: 'MATCH_STARTED';
      roomCode: string;
      matchId: string;
      matchMode: PvpMatchMode;
      playerId: PlayerId;
      opponentName: string;
      playersInfo: [PvpPlayerRatingInfo, PvpPlayerRatingInfo];
      state: ClientGameState;
      sessionId: string;
    }
  | {
      type: 'RECONNECTED';
      roomCode: string;
      matchId: string;
      matchMode: PvpMatchMode;
      playerId: PlayerId;
      opponentName: string;
      playersInfo: [PvpPlayerRatingInfo, PvpPlayerRatingInfo];
      state: ClientGameState;
      sessionId: string;
      ratingResult?: PvpRatingResult;
    }
  | {
      type: 'STATE_UPDATE';
      state: ClientGameState;
      matchMode?: PvpMatchMode;
      ratingResult?: PvpRatingResult;
    }
  | { type: 'OPPONENT_RECONNECTING'; graceSeconds: number }
  | { type: 'OPPONENT_RECONNECTED' }
  | {
      type: 'OPPONENT_DISCONNECTED';
      matchMode?: PvpMatchMode;
      ratingResult?: PvpRatingResult;
      state?: ClientGameState;
    }
  | { type: 'LEADERBOARD'; entries: LeaderboardEntry[]; queueCounts: QueueCounts }
  | { type: 'REMATCH_REQUESTED'; byPlayerId: PlayerId }
  | { type: 'ERROR'; message: string };

export const BASE_COLORS: BaseColor[] = ['red', 'blue', 'green', 'pink', 'white', 'black'];

export const COLOR_META: Record<
  Color,
  {
    label: string;
    jpColor: string;
    className: CardClass;
    hex: string;
    glow: string;
    bgGrad: string;
    role: string;
  }
> = {
  red: {
    label: 'レッド',
    jpColor: '赤',
    className: 'ファイター',
    hex: '#ef4444',
    glow: 'rgba(239, 68, 68, 0.55)',
    bgGrad: 'linear-gradient(145deg, #450a0a 0%, #991b1b 55%, #1c0505 100%)',
    role: '超高パワー・一撃必殺のアタッカー',
  },
  blue: {
    label: 'ブルー',
    jpColor: '青',
    className: 'マジシャン',
    hex: '#3b82f6',
    glow: 'rgba(59, 130, 246, 0.55)',
    bgGrad: 'linear-gradient(145deg, #0c1f4a 0%, #1d4ed8 55%, #07122b 100%)',
    role: 'ドロー・バウンス・エナジー増加の手数コンボ',
  },
  green: {
    label: 'グリーン',
    jpColor: '緑',
    className: 'サモナー',
    hex: '#22c55e',
    glow: 'rgba(34, 197, 94, 0.55)',
    bgGrad: 'linear-gradient(145deg, #052e16 0%, #15803d 55%, #031a0d 100%)',
    role: 'ソウル操作・ソウルからの展開・強力なフィールド',
  },
  pink: {
    label: 'ピンク',
    jpColor: '桃',
    className: 'ダンサー',
    hex: '#ec4899',
    glow: 'rgba(236, 72, 153, 0.55)',
    bgGrad: 'linear-gradient(145deg, #4a0728 0%, #be185d 55%, #240414 100%)',
    role: 'バフ・パッシブ強化・全体速攻の疾風連撃',
  },
  white: {
    label: 'ホワイト',
    jpColor: '白',
    className: 'プリースト',
    hex: '#f8fafc',
    glow: 'rgba(241, 245, 249, 0.55)',
    bgGrad: 'linear-gradient(145deg, #334155 0%, #94a3b8 55%, #1e293b 100%)',
    role: 'ブロッカー・凍結・踏み倒しメタによる鉄壁防御',
  },
  black: {
    label: 'ブラック',
    jpColor: '黒',
    className: 'ウィザード',
    hex: '#a855f7',
    glow: 'rgba(168, 85, 247, 0.55)',
    bgGrad: 'linear-gradient(145deg, #1e0b36 0%, #581c87 55%, #0e051a 100%)',
    role: '墓地肥やし・蘇生・パワー減少除去',
  },
  rainbow: {
    label: '無色',
    jpColor: '無色',
    className: '無色',
    hex: '#f59e0b',
    glow: 'rgba(251, 191, 36, 0.75)',
    bgGrad:
      'linear-gradient(135deg, #ef4444 0%, #f59e0b 20%, #22c55e 40%, #3b82f6 60%, #a855f7 80%, #ec4899 100%)',
    role: '無色（ソウルに置いても増えない）',
  },
};
