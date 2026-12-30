import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { chooseCpuAction } from '../shared/ai';
import {
  ALL_CARDS,
  CARD_MAP,
  CPU_OPPONENTS,
  parseLogTextWithCards,
  PREBUILT_DECKS,
  TOWER_OPPONENTS,
} from '../shared/cards';
import {
  applyAction,
  canPlayCard,
  canPlayCardViaOverflow,
  canUnitAttack,
  createInitialGameState,
  getEffectDamageBonus,
  getEffectivePlayCost,
  getEffectiveSoulReq,
  getSoulCounts,
  getTotalSoulCount,
  getUnitEffectivePower,
  getUnitKeywords,
  sanitizeStateForPlayer,
  validateDeck,
} from '../shared/engine';
import { BASE_COLORS, COLOR_META, DEFAULT_RULES, GameState, MAX_LIFE, STARTING_LIFE } from '../shared/types';
import { soundEngine } from '../src/audio/sound';
import {
  BattleBoard,
  evaluateAntiCheatMetaWarning,
  evaluateTurnPassWarning,
} from '../src/components/BattleBoard';
import { CardBack } from '../src/components/CardBack';
import {
  CardView,
  createLongPressController,
  LONG_PRESS_DELAY_MS,
  LONG_PRESS_MOVE_THRESHOLD_PX,
} from '../src/components/CardView';
import { DeckBuilder } from '../src/components/DeckBuilder';
import {
  buildStarterOwnedCards,
  createDefaultProfile,
  getPackDropRates,
  loadProfile,
  PACK_CATALOG,
} from '../src/store/collection';

function makeDeckOf(cardId: string, count = 40): string[] {
  return Array.from({ length: count }, () => cardId);
}

function finishBothMulligans(state: GameState): GameState {
  let s = applyAction(state, { type: 'MULLIGAN', playerId: 0, returnInstanceIds: [] }).state;
  s = applyAction(s, { type: 'MULLIGAN', playerId: 1, returnInstanceIds: [] }).state;
  return s;
}

function addSoulCards(state: GameState, playerId: 0 | 1, cardIds: string[]): void {
  cardIds.forEach((cardId, idx) => {
    state.players[playerId].soulZone.push({
      instanceId: `test_soul_${playerId}_${idx}_${state.nextInstanceSeq++}`,
      cardId,
      owner: playerId,
    });
  });
}

describe('Card Pool & Deck Validation (121 Cards)', () => {
  it('contains exactly 121 cards: 20 per each of 6 classes + 1 colorless rainbow_s01 (ファイナルフラッシュ)', () => {
    expect(ALL_CARDS.length).toBe(121);
    const ids = new Set(ALL_CARDS.map((c) => c.id));
    expect(ids.size).toBe(121);

    for (const color of BASE_COLORS) {
      const count = ALL_CARDS.filter((c) => c.color === color).length;
      expect(count, `Expected 20 cards for ${color}`).toBe(20);
    }

    const finalFlash = CARD_MAP['rainbow_s01'];
    expect(finalFlash).toBeDefined();
    expect(finalFlash).toMatchObject({
      id: 'rainbow_s01',
      name: 'ファイナルフラッシュ',
      color: 'rainbow',
      cardClass: '無色',
      type: 'spell',
      cost: 6,
      soulReq: { red: 1, blue: 1, green: 1, pink: 1, white: 1, black: 1 },
      rarity: 'UR',
      effects: [{ type: 'winGame' }],
      text: '無色（ソウルに置いても増えない）。唱えたとき、ゲームに勝利する。',
    });
    expect(ALL_CARDS.filter((c) => c.color === 'rainbow')).toHaveLength(1);
  });

  it('enforces exact rarity quota (48C / 36R / 24SR / 13UR) globally, per class, for trump cards, starter ownership, and pack drop rates', () => {
    expect(ALL_CARDS.length).toBe(121);

    // Global rarity counts across all 121 cards
    expect(ALL_CARDS.filter((c) => c.rarity === 'C')).toHaveLength(48);
    expect(ALL_CARDS.filter((c) => c.rarity === 'R')).toHaveLength(36);
    expect(ALL_CARDS.filter((c) => c.rarity === 'SR')).toHaveLength(24);
    expect(ALL_CARDS.filter((c) => c.rarity === 'UR')).toHaveLength(13);

    // Per-color rarity counts for all 6 color classes (8C / 6R / 4SR / 2UR = 20 per class)
    for (const color of BASE_COLORS) {
      const classCards = ALL_CARDS.filter((c) => c.color === color);
      expect(classCards, `${color} total cards`).toHaveLength(20);
      expect(classCards.filter((c) => c.rarity === 'C'), `${color} C count`).toHaveLength(8);
      expect(classCards.filter((c) => c.rarity === 'R'), `${color} R count`).toHaveLength(6);
      expect(classCards.filter((c) => c.rarity === 'SR'), `${color} SR count`).toHaveLength(4);
      expect(classCards.filter((c) => c.rarity === 'UR'), `${color} UR count`).toHaveLength(2);
    }

    // Colorless Final Flash & all 6 iconic class trump units remain UR
    expect(CARD_MAP['rainbow_s01'].rarity).toBe('UR');
    const signatureTrumps = [
      'red_u05',
      'blue_u12',
      'green_u12',
      'pink_u12',
      'white_u12',
      'black_u12',
    ] as const;
    for (const trumpId of signatureTrumps) {
      expect(CARD_MAP[trumpId]?.rarity, `${trumpId} must remain UR`).toBe('UR');
    }

    // Every default starter deck remains 100% owned with zero missing cards
    const starterOwned = buildStarterOwnedCards();
    const defaultProfile = createDefaultProfile();
    for (const preset of PREBUILT_DECKS) {
      const needed: Record<string, number> = {};
      for (const cardId of preset.cards) {
        needed[cardId] = (needed[cardId] ?? 0) + 1;
      }
      for (const [cardId, count] of Object.entries(needed)) {
        expect(
          starterOwned[cardId] ?? 0,
          `${preset.id} missing ${cardId} in starterOwned`
        ).toBeGreaterThanOrEqual(count);
        expect(
          defaultProfile.ownedCards[cardId] ?? 0,
          `${preset.id} missing ${cardId} in defaultProfile`
        ).toBeGreaterThanOrEqual(count);
      }
    }

    // Pack drop-rate helpers reflect the exact new counts and sum to 100% for every pack type
    for (const pack of PACK_CATALOG) {
      const rates = getPackDropRates(pack.id);
      expect(rates.normalSlotTotal, `${pack.id} normalSlotTotal`).toBeCloseTo(100, 10);
      expect(rates.guaranteedSlotTotal, `${pack.id} guaranteedSlotTotal`).toBeCloseTo(100, 10);
      if (pack.id === 'standard') {
        expect(rates.byRarity.C.cardCount).toBe(48);
        expect(rates.byRarity.R.cardCount).toBe(36);
        expect(rates.byRarity.SR.cardCount).toBe(24);
        expect(rates.byRarity.UR.cardCount).toBe(13);
      } else {
        expect(rates.byRarity.C.cardCount).toBe(16);
        expect(rates.byRarity.R.cardCount).toBe(12);
        expect(rates.byRarity.SR.cardCount).toBe(8);
        expect(rates.byRarity.UR.cardCount).toBe(4);
      }
    }
  });

  it('has zero remaining user-facing メモリー or マナサージ terminology in card texts or deck/CPU descriptions', () => {
    for (const card of ALL_CARDS) {
      expect(card.name).not.toContain('メモリー');
      expect(card.text).not.toContain('メモリー');
      expect(card.flavor ?? '').not.toContain('メモリー');
      expect(card.name).not.toContain('マナサージ');
      expect(card.text).not.toContain('マナサージ');
      expect(card.flavor ?? '').not.toContain('マナサージ');
    }
    for (const preset of PREBUILT_DECKS) {
      expect(preset.name).not.toContain('メモリー');
      expect(preset.description).not.toContain('メモリー');
    }
    for (const cpu of [...CPU_OPPONENTS, ...TOWER_OPPONENTS]) {
      expect(cpu.name).not.toContain('メモリー');
      expect(cpu.title).not.toContain('メモリー');
      expect(cpu.description).not.toContain('メモリー');
    }
    for (const meta of Object.values(COLOR_META)) {
      expect(meta.label).not.toContain('メモリー');
      expect(meta.className).not.toContain('メモリー');
      expect(meta.role).not.toContain('メモリー');
    }
  });

  it('describes Green (サモナー) and Blue (マジシャン) class specialties accurately', () => {
    expect(COLOR_META.green.className).toBe('サモナー');
    expect(COLOR_META.green.role).toContain('強力なフィールド');
    expect(COLOR_META.blue.className).toBe('マジシャン');
    expect(COLOR_META.blue.role).toContain('ドロー');
    expect(COLOR_META.blue.role).toContain('バウンス');
    expect(COLOR_META.blue.role).toContain('エナジー増加');
    expect(COLOR_META.blue.role).not.toContain('メモリー');
  });

  it('uses ウィザード as the Black class name everywhere with zero remaining ネクロマンサー strings', () => {
    expect(COLOR_META.black.className).toBe('ウィザード');
    const blackCards = ALL_CARDS.filter((c) => c.color === 'black');
    expect(blackCards).toHaveLength(20);
    for (const card of blackCards) {
      expect(card.cardClass).toBe('ウィザード');
    }
    for (const card of ALL_CARDS) {
      expect(card.cardClass).not.toContain('ネクロマンサー');
      expect(card.name).not.toContain('ネクロマンサー');
      expect(card.text).not.toContain('ネクロマンサー');
    }
    for (const preset of PREBUILT_DECKS) {
      expect(preset.name).not.toContain('ネクロマンサー');
      expect(preset.description).not.toContain('ネクロマンサー');
    }
    for (const cpu of [...CPU_OPPONENTS, ...TOWER_OPPONENTS]) {
      expect(cpu.name).not.toContain('ネクロマンサー');
      expect(cpu.title).not.toContain('ネクロマンサー');
      expect(cpu.description).not.toContain('ネクロマンサー');
    }
  });

  it('has zero unimplemented effect or passive types across all 121 cards', () => {
    const implementedEffects = new Set([
      'draw',
      'memoryGain',
      'soulChargeFromDeck',
      'soulChargeFromHand',
      'buffUnit',
      'buffAllUnits',
      'debuffUnit',
      'healLife',
      'dealDamage',
      'millSelf',
      'reviveFromGrave',
      'cheatPlayFromHand',
      'cheatPlayFromSoul',
      'destroyUnitWithPowerAtMost',
      'destroyUnitWithPowerAtMostMaxAlly',
      'destroyEnemyBySoulPower',
      'sendUnitToDeckBottom',
      'untapUnit',
      'tapEnemyUnit',
      'grantKeywordAllAllies',
      'returnFromGraveToHand',
      'bounceUnit',
      'buffSelfByGraveyard',
      'buffSelfBySoul',
      'debuffByGraveyard',
      'drawBySoul',
      'healPerAlly',
      'damagePerAlly',
      'soulToHand',
      'recruitFromDeck',
      'winGame',
    ]);
    const implementedPassives = new Set([
      'allyPowerAura',
      'enemyPowerAura',
      'onSummonBuff',
      'graveyardPowerBonus',
      'soulPowerBonus',
      'startOfTurnDraw',
      'startOfTurnHeal',
      'startOfTurnMemory',
      'startOfTurnSoulFromDeck',
      'startOfTurnMill',
      'startOfTurnBuffAll',
      'grantKeywordToAllies',
      'antiCheatSummonToDeckBottom',
      'taxEnemySpellCost',
      'effectDamageBonus',
    ]);

    for (const card of ALL_CARDS) {
      for (const eff of card.effects) {
        expect(implementedEffects.has(eff.type), `Unknown effect ${eff.type} on ${card.id}`).toBe(
          true
        );
      }
      for (const p of card.passives) {
        expect(implementedPassives.has(p.type), `Unknown passive ${p.type} on ${card.id}`).toBe(
          true
        );
      }
    }
  });

  it('includes all exact 16 updated cards and balance parameters', () => {
    // 1-2. Black updates
    expect(CARD_MAP['black_s05']).toMatchObject({
      name: 'インフェルノ・サモン',
      cost: 5,
      type: 'spell',
      soulReq: { black: 5 },
    });
    expect(CARD_MAP['black_s02']).toMatchObject({
      name: '闇の供物',
      cost: 1,
      type: 'spell',
      soulReq: { black: 1 },
      effects: [
        { type: 'millSelf', amount: 2 },
        { type: 'draw', amount: 1 },
      ],
      text: '山札の上から2枚を墓地に落とし、1ドローする。',
    });

    // 3-5. Pink updates
    expect(CARD_MAP['pink_u12']).toMatchObject({
      name: '瞬姫カルメン',
      color: 'pink',
      type: 'unit',
      cost: 1,
      power: 1,
      soulReq: { pink: 5 },
      effects: [
        { type: 'grantKeywordAllAllies', keyword: '速攻' },
        { type: 'buffAllUnits', amount: 3, target: 'ally', duration: 'permanent' },
      ],
      text: '登場時：自分のユニット全体に速攻を付与し、パワー+3する。',
      rarity: 'UR',
    });
    expect(CARD_MAP['pink_u10']).toMatchObject({
      name: '美しき指揮者セレナ',
      color: 'pink',
      type: 'unit',
      cost: 4,
      power: 7,
      soulReq: { pink: 3 },
      passives: [],
      effects: [
        {
          type: 'recruitFromDeck',
          exactCost: 1,
          colorFilter: 'pink',
          cardTypeFilter: 'unit',
          maxCount: 2,
          optional: true,
        },
      ],
      text: '登場時：自分の山札から、コスト1の桃ユニットを2体までバトル場に出す。',
    });
    expect(CARD_MAP['pink_u07']).toMatchObject({
      name: '薔薇園のプリマドンナ',
      color: 'pink',
      type: 'unit',
      cost: 3,
      power: 4,
      soulReq: { pink: 2 },
      passives: [],
      effects: [
        {
          type: 'recruitFromDeck',
          exactCost: 1,
          colorFilter: 'pink',
          cardTypeFilter: 'unit',
          maxCount: 1,
          optional: true,
        },
      ],
      text: '登場時：自分の山札から、コスト1の桃ユニットを1体バトル場に出す。',
    });
    expect(CARD_MAP['pink_s01']).toMatchObject({
      name: 'ハーモニー・ステップ',
      color: 'pink',
      type: 'spell',
      cost: 0,
      soulReq: { pink: 3 },
      effects: [{ type: 'buffAllUnits', amount: 1, target: 'ally', duration: 'turn' }],
      text: 'このターン中、自分のユニット全体のパワーを+1する。',
    });

    // 6-16. Red updates
    expect(CARD_MAP['red_u02']).toMatchObject({
      name: '剛腕の蛮戦士',
      type: 'unit',
      cost: 2,
      soulReq: { red: 2 },
      power: 8,
      effects: [],
      passives: [],
    });
    expect(CARD_MAP['red_u03']).toMatchObject({
      name: '烈火の重剣士',
      type: 'unit',
      cost: 3,
      soulReq: { red: 3 },
      power: 12,
      effects: [],
      passives: [],
    });
    expect(CARD_MAP['red_u04']).toMatchObject({
      name: '覇王の狂戦士',
      type: 'unit',
      cost: 4,
      soulReq: { red: 5 },
      power: 20,
      effects: [],
      passives: [],
    });
    expect(CARD_MAP['red_u05']).toMatchObject({
      name: '剣豪スカーレット',
      type: 'unit',
      cost: 5,
      soulReq: { red: 7 },
      power: 30,
      effects: [],
      passives: [],
    });
    expect(CARD_MAP['red_u06']).toMatchObject({
      name: '疾風の赤槍兵',
      type: 'unit',
      cost: 1,
      soulReq: { red: 3 },
      power: 5,
      keywords: ['速攻'],
    });
    expect(CARD_MAP['red_u09']).toMatchObject({
      name: '業火の処刑人',
      type: 'unit',
      cost: 3,
      soulReq: { red: 2 },
      power: 6,
      effects: [{ type: 'destroyUnitWithPowerAtMost', maxPower: 8, target: 'enemy', optional: true }],
      text: '登場時：パワー8以下の相手ユニット1体を破壊する。',
    });
    expect(CARD_MAP['red_u10']).toMatchObject({
      name: '紅蓮の斥候兵',
      type: 'unit',
      cost: 2,
      soulReq: { red: 1 },
      power: 4,
      effects: [{ type: 'draw', amount: 1 }],
    });
    expect(CARD_MAP['red_u11']).toMatchObject({
      name: '紅蓮の猛将ヴァルカン',
      type: 'unit',
      cost: 3,
      soulReq: { red: 5 },
      power: 10,
      keywords: ['速攻'],
    });
    expect(CARD_MAP['red_u12']).toMatchObject({
      name: '闘魂の連撃王',
      type: 'unit',
      cost: 3,
      soulReq: { red: 4 },
      power: 8,
      effects: [{ type: 'untapUnit', target: 'ally', optional: true }],
    });
    expect(CARD_MAP['red_u13']).toMatchObject({
      name: '炎帝ドラグーン',
      type: 'unit',
      cost: 5,
      soulReq: { red: 5 },
      power: 10,
      effects: [{ type: 'destroyUnitWithPowerAtMost', maxPower: 12, target: 'enemy', all: true }],
    });
    expect(CARD_MAP['red_f02']).toMatchObject({
      name: '炎の宴',
      type: 'field',
      cost: 3,
      soulReq: { red: 3 },
      effects: [],
      passives: [{ type: 'effectDamageBonus', amount: 3 }],
    });

    // Blue balance updates (5 cards)
    expect(CARD_MAP['blue_s01']).toMatchObject({
      name: '湧き出る力',
      type: 'spell',
      cost: 0,
      soulReq: { blue: 3 },
      effects: [{ type: 'memoryGain', amount: 1 }],
      text: '自分のエナジーを+1する。',
    });
    expect(CARD_MAP['blue_u10']).toMatchObject({
      name: '刻律のアルカナメイジ',
      type: 'unit',
      cost: 4,
      power: 5,
      soulReq: { blue: 3 },
      effects: [{ type: 'memoryGain', amount: 3 }],
      text: '登場時：エナジーを+3する。',
    });
    expect(CARD_MAP['blue_u02']).toMatchObject({
      name: '時空の魔術師クロノ',
      type: 'unit',
      cost: 2,
      power: 2,
      soulReq: { blue: 1 },
      effects: [{ type: 'memoryGain', amount: 2 }],
      text: '登場時：エナジーを+2する。',
    });
    expect(CARD_MAP['blue_s05']).toMatchObject({
      name: 'アストラル・リワインド',
      type: 'spell',
      cost: 3,
      soulReq: { blue: 3 },
      effects: [
        { type: 'draw', amount: 2 },
        { type: 'memoryGain', amount: 2 },
      ],
      text: '2ドローし、自分のエナジーを+2する。',
    });
    expect(CARD_MAP['blue_u12']).toMatchObject({
      name: '星詠みの大賢者',
      type: 'unit',
      cost: 5,
      power: 20,
      soulReq: { blue: 7 },
      keywords: ['オーバーフロー'],
      overflow: { type: 'cardsPlayedThisTurnAtLeast', count: 5 },
      text: 'OF：このターン、自分がカードを5枚以上プレイしていた場合、このカードをバトル場に登場させる。',
    });
    expect(CARD_MAP['green_u12']).toMatchObject({
      name: '世界樹の創世獣ユグドラ',
      cost: 10,
      power: 20,
      soulReq: { green: 5 },
      costReduction: { type: 'perTotalSoul', amount: 1 },
      text: 'このカードは自分のソウル数だけコストが減少する。',
    });
    expect(CARD_MAP['white_u12']).toMatchObject({
      name: '聖光の裁定天使セラフィム',
      cost: 5,
      power: 10,
      soulReq: { white: 4 },
    });

    // Green & Blue updates + standardized card texts
    expect(CARD_MAP['green_u02']).toMatchObject({
      name: '翡翠の呼び手シルフ',
      cost: 2,
      power: 3,
      soulReq: { green: 1 },
      text: '登場時：自分のソウルからコスト1以下の緑ユニット1体をバトル場に出す。',
    });
    expect(CARD_MAP['green_u06']).toMatchObject({
      name: '緑林の獣使い',
      cost: 3,
      power: 7,
      soulReq: { green: 2 },
      text: '登場時：自分のソウルからコスト2以下の緑ユニット1体をバトル場に出す。',
    });
    expect(CARD_MAP['green_u09']).toMatchObject({
      name: '森羅の門番',
      cost: 4,
      power: 10,
      soulReq: { green: 3 },
      effects: [
        {
          type: 'cheatPlayFromSoul',
          maxCost: 3,
          colorFilter: 'green',
          cardTypeFilter: 'unit',
          triggerOnEnter: false,
          optional: true,
        },
      ],
      text: '登場時：自分のソウルからコスト3以下の緑ユニット1体をバトル場に出す。',
    });
    expect(CARD_MAP['green_u11']).toMatchObject({
      name: '万象の大召喚師エルドラ',
      cost: 5,
      power: 13,
      soulReq: { green: 4 },
      text: '登場時：自分のソウルからコスト4以下のユニット1体をバトル場に出す。',
    });
    expect(CARD_MAP['green_s03']).toMatchObject({
      name: '自然の摂理',
      cost: 2,
      soulReq: { green: 2 },
      text: '自分のソウル数の2倍以下のパワーを持つ相手ユニット1体を破壊する。',
    });
    expect(CARD_MAP['green_s04']).toMatchObject({
      name: '自然の召喚陣',
      cost: 2,
      soulReq: { green: 2 },
      effects: [
        {
          type: 'cheatPlayFromSoul',
          maxCost: 3,
          colorFilter: 'green',
          cardTypeFilter: 'unit',
          triggerOnEnter: false,
        },
        { type: 'soulChargeFromDeck', amount: 1 },
      ],
      text: '自分のソウルからコスト3以下の緑ユニット1体をバトル場に出し、その後、山札の上から1枚を自分のソウルに置く。',
    });
    expect(CARD_MAP['green_s05']).toMatchObject({
      name: '大樹の捕縛',
      cost: 2,
      soulReq: { green: 3 },
      text: '相手ユニット1体を持ち主の山札の下に送る。',
    });
    expect(CARD_MAP['blue_u11']).toMatchObject({
      name: '蒼穹の秘術師',
      cost: 4,
      power: 8,
      soulReq: { blue: 2 },
      text: '登場時：手札からコスト2以下の青スペル1枚を唱える。',
    });
    expect(CARD_MAP['black_u12']).toMatchObject({
      name: '冥界皇帝ハデス',
      cost: 5,
      power: 10,
      soulReq: { black: 5 },
      effects: [
        { type: 'buffAllUnits', amount: -4, target: 'enemy', duration: 'turn' },
        { type: 'reviveFromGrave', maxCost: 4, maxCount: 1, optional: true },
      ],
      text: '登場時：このターンの間、相手ユニット全体のパワーを-4し、自分の墓地からコスト4以下のユニットを1体蘇生する。',
    });
  });

  it('removes 踏み倒し wording from all card texts and standardizes phrasing across all 121 cards', () => {
    for (const card of ALL_CARDS) {
      expect(card.text, `Unexpected 踏み倒し in ${card.id}: ${card.text}`).not.toContain('踏み倒');
      // Verify no abbreviated '1ドロー。' or '2ドロー。' remains
      expect(card.text, `Abbreviated draw phrasing in ${card.id}`).not.toMatch(/[0-9]ドロー。/);
    }
  });

  it('ensures all 6 classes have light draw (Cost 1-2) and White/Pink/Green each have 2-3 removal cards', () => {
    for (const color of BASE_COLORS) {
      const lightDraws = ALL_CARDS.filter(
        (c) =>
          c.color === color &&
          c.cost >= 1 &&
          c.cost <= 2 &&
          c.effects.some((e) => e.type === 'draw')
      );
      expect(
        lightDraws.length,
        `Expected at least 1 light draw card (Cost 1-2) for ${color}`
      ).toBeGreaterThanOrEqual(1);
    }

    const removalTypes = new Set([
      'destroyUnitWithPowerAtMost',
      'destroyUnitWithPowerAtMostMaxAlly',
      'destroyEnemyBySoulPower',
      'sendUnitToDeckBottom',
      'bounceUnit',
      'debuffUnit',
    ]);
    for (const color of ['white', 'pink', 'green'] as const) {
      const removals = ALL_CARDS.filter(
        (c) => c.color === color && c.effects.some((e) => removalTypes.has(e.type))
      );
      expect(removals.length, `Expected 2-3 removal cards for ${color}`).toBeGreaterThanOrEqual(2);
      expect(removals.length, `Expected 2-3 removal cards for ${color}`).toBeLessThanOrEqual(3);
    }

    // White has at least 2 distinct opponent meta cards (including anti-cheat summon meta)
    const whiteMetaCards = ALL_CARDS.filter(
      (c) =>
        c.color === 'white' &&
        c.passives.some(
          (p) => p.type === 'antiCheatSummonToDeckBottom' || p.type === 'taxEnemySpellCost'
        )
    );
    expect(whiteMetaCards.length).toBeGreaterThanOrEqual(2);
    expect(
      whiteMetaCards.some((c) => c.passives.some((p) => p.type === 'antiCheatSummonToDeckBottom'))
    ).toBe(true);
  });

  it('validates all 6 beginner starter decks, 6 arena CPU decks, and 6 full-power Spiral Tower decks as legal 40-card decks', () => {
    expect(PREBUILT_DECKS.length).toBe(6);
    expect(PREBUILT_DECKS.map((p) => p.colors[0])).toEqual([
      'red',
      'blue',
      'green',
      'pink',
      'white',
      'black',
    ]);
    for (const preset of PREBUILT_DECKS) {
      expect(validateDeck(preset.cards).valid, preset.name).toBe(true);
      expect(preset.cards.length).toBe(40);
      const urCount = preset.cards.filter((id) => CARD_MAP[id].rarity === 'UR').length;
      const srCount = preset.cards.filter((id) => CARD_MAP[id].rarity === 'SR').length;
      expect(urCount, `${preset.name} must have 0 UR cards`).toBe(0);
      expect(srCount, `${preset.name} must have at most 1 SR card`).toBeLessThanOrEqual(1);
    }

    expect(CPU_OPPONENTS.length).toBe(7);
    expect(TOWER_OPPONENTS.length).toBe(6);
    expect(CPU_OPPONENTS.some((c) => c.id === 'cpu_rainbow_boss')).toBe(false);
    expect(TOWER_OPPONENTS.some((c) => c.id === 'cpu_rainbow_boss')).toBe(false);

    for (let i = 0; i < 6; i++) {
      const cpu = CPU_OPPONENTS[i];
      const tower = TOWER_OPPONENTS[i];
      expect(validateDeck(cpu.deck).valid, cpu.name).toBe(true);
      expect(validateDeck(tower.deck).valid, tower.name).toBe(true);
      expect(cpu.id).not.toBe(tower.id);
      expect(cpu.accentColor).toBe(tower.accentColor);
      expect(cpu.rewardCoins).toBeGreaterThanOrEqual(120);
      expect(cpu.rewardCoins).toBeLessThanOrEqual(200);

      // Tower opponents must have strictly stronger rarity composition than normal arena CPU opponents
      const cpuHighRarity = cpu.deck.filter((id) => ['SR', 'UR'].includes(CARD_MAP[id].rarity)).length;
      const towerHighRarity = tower.deck.filter((id) => ['SR', 'UR'].includes(CARD_MAP[id].rarity)).length;
      const cpuUr = cpu.deck.filter((id) => CARD_MAP[id].rarity === 'UR').length;
      const towerUr = tower.deck.filter((id) => CARD_MAP[id].rarity === 'UR').length;
      expect(towerUr, `${tower.name} should have more UR than ${cpu.name}`).toBeGreaterThan(cpuUr);
      expect(
        towerHighRarity,
        `${tower.name} should have more SR/UR than ${cpu.name}`
      ).toBeGreaterThan(cpuHighRarity);
    }

    const arcadia = CPU_OPPONENTS[6];
    expect(arcadia).toMatchObject({
      id: 'cpu_arcadia',
      name: 'アルカディア',
      title: '6色デッキ',
      difficulty: '上級',
      rewardCoins: 240,
      accentColor: 'rainbow',
      description: '全6色のカードと「ファイナルフラッシュ」を使うデッキ。',
    });
    expect(validateDeck(arcadia.deck).valid).toBe(true);
    expect(arcadia.deck.length).toBe(40);
    expect(arcadia.deck.filter((id) => id === 'rainbow_s01').length).toBeGreaterThanOrEqual(2);
  });

  it('enforces White power nerfs and Green buffs while preserving owner-specified cards', () => {
    // Owner-preserved White cards
    expect(CARD_MAP['white_u01']).toMatchObject({ cost: 1, power: 3, keywords: ['ブロッカー'] });
    expect(CARD_MAP['white_u02']).toMatchObject({ cost: 2, power: 5, effects: [{ type: 'healLife', amount: 2 }] });
    expect(CARD_MAP['white_s01']).toMatchObject({ cost: 0, effects: [{ type: 'healLife', amount: 5 }] });

    // Nerfed White cards
    expect(CARD_MAP['white_u04'].power).toBe(4);
    expect(CARD_MAP['white_u05'].power).toBe(3);
    expect(CARD_MAP['white_u06']).toMatchObject({
      power: 5,
      passives: [{ type: 'allyPowerAura', amount: 1, keywordFilter: 'ブロッカー' }],
      text: 'ブロッカー。パッシブ：自分のブロッカー全てのパワーを+1する。',
    });
    expect(CARD_MAP['white_u07'].power).toBe(4);
    expect(CARD_MAP['white_u08'].power).toBe(4);
    expect(CARD_MAP['white_u09'].power).toBe(9);
    expect(CARD_MAP['white_u10'].power).toBe(7);
    expect(CARD_MAP['white_u11'].power).toBe(7);
    expect(CARD_MAP['white_u12'].power).toBe(10);

    // Owner-preserved Green cards
    expect(CARD_MAP['green_u01']).toMatchObject({ cost: 1, power: 1 });
    expect(CARD_MAP['green_u02']).toMatchObject({ cost: 2, power: 3 });
    expect(CARD_MAP['green_u12']).toMatchObject({ cost: 10, power: 20, soulReq: { green: 5 } });
    expect(CARD_MAP['green_s01']).toMatchObject({ cost: 0, soulReq: { green: 3 } });
    expect(CARD_MAP['green_s05']).toMatchObject({ cost: 2, soulReq: { green: 3 } });

    // Buffed Green cards
    expect(CARD_MAP['green_u03'].power).toBe(4);
    expect(CARD_MAP['green_u04'].power).toBe(5);
    expect(CARD_MAP['green_u05'].power).toBe(6);
    expect(CARD_MAP['green_u06'].power).toBe(7);
    expect(CARD_MAP['green_u07']).toMatchObject({
      cost: 3,
      power: 5,
      soulReq: { green: 3 },
      keywords: ['ブロッカー'],
      text: 'ブロッカー。パッシブ：自分のソウル1枚につき、このユニットのパワーを+1する。',
    });
    expect(CARD_MAP['green_u08'].power).toBe(6);
    expect(CARD_MAP['green_u09'].power).toBe(10);
    expect(CARD_MAP['green_u10'].power).toBe(12);
    expect(CARD_MAP['green_u11'].power).toBe(13);
    expect(CARD_MAP['green_f02']).toMatchObject({
      passives: [{ type: 'allyPowerAura', amount: 3, colorFilter: 'green' }],
      text: '登場時：山札の上から1枚を自分のソウルに置く。パッシブ：自分の緑ユニット全てのパワーを+3する。',
    });
  });

  it('enforces Red, Black, and Blue balance fine-tuning while preserving owner-specified cards', () => {
    // Red light trim (2 cards)
    expect(CARD_MAP['red_u09']).toMatchObject({
      power: 6,
      effects: [{ type: 'destroyUnitWithPowerAtMost', maxPower: 8, target: 'enemy', optional: true }],
      text: '登場時：パワー8以下の相手ユニット1体を破壊する。',
    });
    expect(CARD_MAP['red_u10']).toMatchObject({
      power: 4,
      effects: [{ type: 'draw', amount: 1 }],
    });

    // Black midrange recovery (3 cards)
    expect(CARD_MAP['black_u06'].power).toBe(7);
    expect(CARD_MAP['black_u07'].power).toBe(8);
    expect(CARD_MAP['black_u09'].power).toBe(10);

    // Blue board power & field tuning
    expect(CARD_MAP['blue_u05'].power).toBe(3);
    expect(CARD_MAP['blue_u06'].power).toBe(6);
    expect(CARD_MAP['blue_u07'].power).toBe(4);
    expect(CARD_MAP['blue_u08'].power).toBe(7);
    expect(CARD_MAP['blue_u09'].power).toBe(9);
    expect(CARD_MAP['blue_u11'].power).toBe(8);
    expect(CARD_MAP['blue_f01']).toMatchObject({
      cost: 2,
      soulReq: { blue: 2 },
      effects: [{ type: 'draw', amount: 1 }],
      passives: [{ type: 'startOfTurnDraw', amount: 1 }],
      text: '登場時：1ドローする。パッシブ：自分のターン開始時、追加で1ドローする。',
    });
    expect(CARD_MAP['blue_f03']).toMatchObject({
      cost: 4,
      soulReq: { blue: 3 },
      effects: [{ type: 'draw', amount: 1 }],
      passives: [
        { type: 'startOfTurnMemory', amount: 1 },
        { type: 'allyPowerAura', amount: 2, colorFilter: 'blue' },
      ],
      text: '登場時：1ドローする。パッシブ：自分のターン開始時、エナジーを+1する。自分の青ユニット全てのパワーを+2する。',
    });

    // Owner-preserved Blue & Black cards remain unchanged
    expect(CARD_MAP['blue_s01']).toMatchObject({ cost: 0, soulReq: { blue: 3 }, effects: [{ type: 'memoryGain', amount: 1 }] });
    expect(CARD_MAP['blue_u02']).toMatchObject({ cost: 2, power: 2, effects: [{ type: 'memoryGain', amount: 2 }] });
    expect(CARD_MAP['blue_u10']).toMatchObject({ cost: 4, power: 5, effects: [{ type: 'memoryGain', amount: 3 }] });
    expect(CARD_MAP['blue_s05']).toMatchObject({ cost: 3, soulReq: { blue: 3 }, effects: [{ type: 'draw', amount: 2 }, { type: 'memoryGain', amount: 2 }] });
    expect(CARD_MAP['blue_u12']).toMatchObject({ cost: 5, power: 20, soulReq: { blue: 7 }, overflow: { type: 'cardsPlayedThisTurnAtLeast', count: 5 } });
    expect(CARD_MAP['black_u02']).toMatchObject({ cost: 2, power: 4, keywords: ['ブロッカー'] });
    expect(CARD_MAP['black_u04']).toMatchObject({ cost: 2, power: 1, soulReq: { black: 2 } });
    expect(CARD_MAP['black_u12']).toMatchObject({ cost: 5, power: 10, soulReq: { black: 5 } });
  });

  it('enforces Blue (3 cards) and Pink (6 cards) balance adjustments', () => {
    // Blue (3 cards)
    expect(CARD_MAP['blue_s02']).toMatchObject({
      name: '知恵の閃き',
      type: 'spell',
      cost: 1,
      soulReq: { blue: 2 },
      effects: [{ type: 'draw', amount: 2 }],
      text: '2ドローする。',
    });
    expect(CARD_MAP['blue_u07']).toMatchObject({
      name: '魔力炉の設計士',
      type: 'unit',
      cost: 3,
      power: 4,
      soulReq: { blue: 2 },
      effects: [
        { type: 'memoryGain', amount: 2 },
        { type: 'draw', amount: 1 },
      ],
      text: '登場時：エナジーを+2し、1ドローする。',
    });
    expect(CARD_MAP['blue_u05']).toMatchObject({
      name: '蒼流の召喚士',
      type: 'unit',
      cost: 2,
      power: 3,
      soulReq: { blue: 1 },
      effects: [{ type: 'bounceUnit', target: 'enemy', maxCost: 2, optional: true }],
      text: '登場時：コスト2以下の相手ユニット1体を手札に戻す。',
    });

    // Pink (6 cards)
    expect(CARD_MAP['pink_s02']).toMatchObject({
      name: 'スポットライト',
      type: 'spell',
      cost: 1,
      soulReq: { pink: 1 },
      effects: [
        { type: 'buffUnit', amount: 2, target: 'ally', duration: 'permanent' },
        { type: 'draw', amount: 1 },
      ],
      text: '自分のユニット1体のパワーを+2し、1ドローする。',
    });
    expect(CARD_MAP['pink_u03']).toMatchObject({
      name: 'リボン振りのチアリーダー',
      type: 'unit',
      cost: 1,
      power: 1,
      soulReq: { pink: 1 },
      passives: [{ type: 'allyPowerAura', amount: 1, excludeSelf: true }],
      text: 'パッシブ：このユニット以外の自分のユニット全てのパワーを+1する。',
    });
    expect(CARD_MAP['pink_u04']).toMatchObject({
      name: '華麗なる伴奏者',
      type: 'unit',
      cost: 2,
      power: 3,
      soulReq: { pink: 2 },
      effects: [{ type: 'buffAllUnits', amount: 1, target: 'ally', duration: 'permanent' }],
      text: '登場時：自分のユニット全体のパワーを+1する。',
    });
    expect(CARD_MAP['pink_u09']).toMatchObject({
      name: '紅蓮華の剣舞姫',
      type: 'unit',
      cost: 3,
      power: 5,
      soulReq: { pink: 3 },
      effects: [{ type: 'destroyUnitWithPowerAtMostMaxAlly', target: 'enemy', optional: true }],
      text: '登場時：自分のバトル場の最大パワー以下の相手ユニット1体を破壊する。',
    });
    expect(CARD_MAP['pink_f01']).toMatchObject({
      name: '桜吹雪のステージ',
      type: 'field',
      cost: 2,
      soulReq: { pink: 2 },
      effects: [],
      passives: [{ type: 'onSummonBuff', amount: 2 }],
      text: 'パッシブ：自分がバトル場に出すユニットのパワーを+2する。',
    });
    expect(CARD_MAP['pink_f03']).toMatchObject({
      name: '王立グランドシアター',
      type: 'field',
      cost: 4,
      soulReq: { pink: 4 },
      effects: [],
      passives: [
        { type: 'allyPowerAura', amount: 2 },
        { type: 'onSummonBuff', amount: 1 },
      ],
      text: 'パッシブ：自分のユニット全てのパワーを+2し、自分がバトル場に出すユニットのパワーをさらに+1する。',
    });
  });
});

describe('Core Rules Engine', () => {
  it('performs Mulligan, starts Turn 1 at Memory 0 with 40 Life and no Turn-1 draw', () => {
    expect(STARTING_LIFE).toBe(40);
    expect(MAX_LIFE).toBe(50);
    expect(DEFAULT_RULES.startingLife).toBe(40);
    expect(DEFAULT_RULES.maxLife).toBe(50);
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: makeDeckOf('red_u01'),
      player1Deck: makeDeckOf('blue_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });

    expect(state.phase).toBe('mulligan');
    expect(state.players[0].life).toBe(40);
    expect(state.players[0].maxLife).toBe(50);
    expect(state.players[1].life).toBe(40);
    expect(state.players[1].maxLife).toBe(50);
    expect(state.players[0].hand.length).toBe(5);

    const toSwap = state.players[0].hand.slice(0, 3).map((c) => c.instanceId);
    state = applyAction(state, { type: 'MULLIGAN', playerId: 0, returnInstanceIds: toSwap }).state;
    expect(state.phase).toBe('mulligan'); // waiting for P1
    expect(state.players[0].hand.length).toBe(5);

    state = applyAction(state, { type: 'MULLIGAN', playerId: 1, returnInstanceIds: [] }).state;
    expect(state.phase).toBe('main');
    expect(state.turnNumber).toBe(1);
    expect(state.activePlayer).toBe(0);
    expect(state.memory).toBe(0);
    expect(state.cardsPlayedThisTurn).toBe(0);
    expect(state.players[0].hand.length).toBe(5); // Turn 1 first player skips draw
  });

  it('caps player life healing at MAX_LIFE (50) across healLife and startOfTurnHeal effects', () => {
    const p0Deck = [
      'white_s01', // Cost 0 / White 2 / healLife 5
      'white_s01',
      'white_s04', // Cost 2 / White 2 / healLife 6 + draw 1
      'white_f01', // Cost 1 / White 2 / startOfTurnHeal 2
      'white_u01',
      ...Array(35).fill('white_u01'),
    ];
    let state = createInitialGameState({
      player0Name: 'Healer',
      player1Name: 'Target',
      player0Deck: p0Deck,
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    state.memory = 5;
    state.players[0].soulZone.push(
      { instanceId: 'ws_cap_1', cardId: 'white_u01', owner: 0 },
      { instanceId: 'ws_cap_2', cardId: 'white_u01', owner: 0 },
      { instanceId: 'ws_cap_3', cardId: 'white_u01', owner: 0 }
    );

    expect(state.players[0].life).toBe(40);
    expect(state.players[0].maxLife).toBe(50);

    // 1. Heal +6 from 40 -> 46
    const s04 = state.players[0].hand.find((c) => c.cardId === 'white_s04')!;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: s04.instanceId }).state;
    expect(state.players[0].life).toBe(46);

    // 2. Heal +5 from 46 -> clamped at 50 (only 4 healed, never exceeds MAX_LIFE)
    const s01a = state.players[0].hand.find((c) => c.cardId === 'white_s01')!;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: s01a.instanceId }).state;
    expect(state.players[0].life).toBe(MAX_LIFE);
    expect(state.logs[state.logs.length - 1].text).toContain('4回復');
    expect(state.logs[state.logs.length - 1].text).toContain('50/50');

    // 3. Heal +5 again at 50 -> stays 50 and logs cap message naturally
    const s01b = state.players[0].hand.find((c) => c.cardId === 'white_s01')!;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: s01b.instanceId }).state;
    expect(state.players[0].life).toBe(MAX_LIFE);
    expect(state.logs[state.logs.length - 1].text).toContain('上限');
    expect(state.logs[state.logs.length - 1].text).toContain('50/50');

    // 4. Play white_f01 (startOfTurnHeal +2), drop life to 49, pass turns -> startOfTurnHeal clamps at 50
    const f01 = state.players[0].hand.find((c) => c.cardId === 'white_f01')!;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: f01.instanceId }).state;
    state.players[0].life = 49;
    state = applyAction(state, { type: 'END_TURN', playerId: 0 }).state;
    state = applyAction(state, { type: 'END_TURN', playerId: 1 }).state;
    expect(state.players[0].life).toBe(MAX_LIFE);
    expect(state.logs.some((l) => l.text.includes('1回復（現在 50/50）'))).toBe(true);

    // 5. Pass turns again while already at 50 -> startOfTurnHeal still stays at 50
    state = applyAction(state, { type: 'END_TURN', playerId: 0 }).state;
    state = applyAction(state, { type: 'END_TURN', playerId: 1 }).state;
    expect(state.players[0].life).toBe(MAX_LIFE);
    expect(state.logs.some((l) => l.text.includes('既に上限（50/50）'))).toBe(true);

    // 6. Verify BattleBoard HUD renders life with /50 max cap
    const boardHtml = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state,
        viewerId: 0,
        mode: 'cpu',
        onAction: () => {},
        onExit: () => {},
      })
    );
    expect(boardHtml).toContain('/50');
    expect(boardHtml).toContain('初期ライフ40');
  });

  it('enforces mandatory minimum 1 matching Soul for all 6-color cards and Soul Charge (+1 draw, once per turn)', () => {
    // Verify getEffectiveSoulReq enforces >= 1 own color for all 120 colored cards
    for (const card of ALL_CARDS) {
      const effReq = getEffectiveSoulReq(card);
      if (card.color !== 'rainbow') {
        expect(effReq[card.color], `Card ${card.id} must require at least 1 ${card.color} soul`).toBeGreaterThanOrEqual(1);
      }
    }

    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['red_u01', 'red_s01', 'red_u01', 'red_u01', 'red_u01', ...makeDeckOf('red_u01', 35)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);

    // With 0 Red Soul, even Red Cost 1 unit (red_u01) CANNOT be played!
    const unitId = state.players[0].hand[0].instanceId;
    const spellId = state.players[0].hand[1].instanceId;
    expect(canPlayCard(state, 0, unitId).ok).toBe(false);
    expect(canPlayCard(state, 0, spellId).ok).toBe(false);

    // Soul charge 1 red card -> hand stays 5 (lose 1, draw 1), soulZone becomes 1, graveyard stays 0
    const chargeId = state.players[0].hand[2].instanceId;
    const res1 = applyAction(state, { type: 'SOUL_CHARGE', playerId: 0, handInstanceId: chargeId });
    expect(res1.error).toBeUndefined();
    state = res1.state;
    expect(state.players[0].soulZone.length).toBe(1);
    expect(state.players[0].graveyard.length).toBe(0);
    expect(state.players[0].hand.length).toBe(5);

    // Now Red Cost 1 unit CAN be played (1 Red Soul), while red_s01 (needs 2 Red Soul) still cannot!
    expect(canPlayCard(state, 0, unitId).ok).toBe(true);
    expect(canPlayCard(state, 0, spellId).ok).toBe(false);

    // Second Soul Charge same turn is blocked
    const res2 = applyAction(state, {
      type: 'SOUL_CHARGE',
      playerId: 0,
      handInstanceId: state.players[0].hand[3].instanceId,
    });
    expect(res2.error).toBeDefined();

    // Actually play red_u01 now that Red Soul is 1
    const playRes = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: unitId });
    expect(playRes.error).toBeUndefined();
    expect(playRes.state.players[0].battlefield.length).toBe(1);
  });

  it('enforces Final Flash (rainbow_s01): colorless 0-Soul charge, 6-color Soul requirement, and immediate winGame on cast', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['rainbow_s01', 'rainbow_s01', 'red_u01', 'blue_u01', 'green_u01', ...makeDeckOf('red_u01', 35)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);

    // 1. Soul charging rainbow_s01 adds 0 to all 6 color soul counts and 0 to total soul count
    const firstFfId = state.players[0].hand[0].instanceId;
    const chargeRes = applyAction(state, {
      type: 'SOUL_CHARGE',
      playerId: 0,
      handInstanceId: firstFfId,
    });
    expect(chargeRes.error).toBeUndefined();
    state = chargeRes.state;
    expect(state.players[0].soulZone.length).toBe(1);
    expect(getSoulCounts(state.players[0])).toEqual({
      red: 0,
      blue: 0,
      green: 0,
      pink: 0,
      white: 0,
      black: 0,
    });
    expect(getTotalSoulCount(state.players[0])).toBe(0);

    // 2. Requires 1 of each of the 6 colors (missing 1 color blocks casting even with sufficient energy)
    const secondFfId = state.players[0].hand[0].instanceId;
    state.memory = 2; // cost 6 -> 2 - 6 = -4 >= -5
    addSoulCards(state, 0, ['red_u01', 'blue_u01', 'green_u01', 'pink_u01', 'white_u01']);
    expect(canPlayCard(state, 0, secondFfId).ok).toBe(false);

    // Add the 6th color (black) -> now meets all 6 soul requirements, but memory 0 still fails cost 6
    addSoulCards(state, 0, ['black_u01']);
    state.memory = 0;
    expect(canPlayCard(state, 0, secondFfId).ok).toBe(false);

    // With memory >= 1 and all 6 colors of Soul, casting ファイナルフラッシュ immediately wins the game!
    state.memory = 1;
    expect(canPlayCard(state, 0, secondFfId).ok).toBe(true);
    const playRes = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: secondFfId,
    });
    expect(playRes.error).toBeUndefined();
    expect(playRes.state.phase).toBe('gameover');
    expect(playRes.state.winner).toBe(0);
    expect(playRes.state.winReason).toContain('ファイナルフラッシュ');
  });

  it('safely strips unknown/removed card IDs from legacy localStorage profiles while preserving valid rainbow_s01', () => {
    // Deck containing unknown card ID is rejected by validateDeck; valid deck with rainbow_s01 passes
    const invalidDeck = ['legacy_removed_card', ...makeDeckOf('red_u01', 39)];
    expect(validateDeck(invalidDeck).valid).toBe(false);
    const validRainbowDeck = ['rainbow_s01', ...PREBUILT_DECKS[0].cards.slice(1)];
    expect(validateDeck(validRainbowDeck).valid).toBe(true);

    // Mock localStorage containing a legacy unknown card ID alongside valid rainbow_s01
    const storageMap = new Map<string, string>();
    const mockLocalStorage = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => storageMap.set(k, v),
      removeItem: (k: string) => storageMap.delete(k),
      clear: () => storageMap.clear(),
    };
    const prevLS = (globalThis as Record<string, unknown>).localStorage;
    (globalThis as Record<string, unknown>).localStorage = mockLocalStorage;
    try {
      mockLocalStorage.setItem(
        'soul_memory_tcg_profile_v1',
        JSON.stringify({
          playerName: 'LegacyPlayer',
          coins: 500,
          wins: 3,
          losses: 1,
          ownedCards: { legacy_removed_card: 4, rainbow_s01: 2, red_u01: 4 },
          decks: [
            {
              id: 'legacy_deck',
              name: 'Old Rainbow',
              cards: ['legacy_removed_card', 'rainbow_s01', 'red_u01'],
            },
          ],
          activeDeckId: 'legacy_deck',
        })
      );
      const loaded = loadProfile();
      expect(loaded.playerName).toBe('LegacyPlayer');
      expect(loaded.coins).toBe(500);
      expect(loaded.wins).toBe(3);
      expect(loaded.losses).toBe(1);
      expect(loaded.ownedCards['legacy_removed_card']).toBeUndefined();
      expect(loaded.ownedCards['rainbow_s01']).toBe(2);
      expect(loaded.ownedCards['red_u01']).toBe(4);
      expect(loaded.decks[0].cards).toEqual(['rainbow_s01', 'red_u01']);
      // Legacy save is automatically migrated to the new SOUL ENERGY storage key
      const migratedRaw = mockLocalStorage.getItem('soul_energy_tcg_profile_v1');
      expect(migratedRaw).not.toBeNull();
      expect(JSON.parse(migratedRaw!).coins).toBe(500);
    } finally {
      if (prevLS === undefined) {
        delete (globalThis as Record<string, unknown>).localStorage;
      } else {
        (globalThis as Record<string, unknown>).localStorage = prevLS;
      }
    }
  });

  it('enforces Battle Zone limits: max 7 Units and max 3 Fields', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: [
        ...makeDeckOf('red_u01', 10),
        ...makeDeckOf('red_f01', 5),
        ...makeDeckOf('red_u01', 25),
      ],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['red_u01', 'red_u01']);

    // Put 8 red_u01 in hand and give plenty of memory via reset between plays
    while (state.players[0].hand.length < 8) {
      state.players[0].hand.push(state.players[0].deck.shift()!);
    }

    // Play 7 units -> all 7 succeed!
    for (let i = 0; i < 7; i++) {
      state.memory = 5;
      const uid = state.players[0].hand[0].instanceId;
      const res = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: uid });
      expect(res.error, `Unit #${i + 1} should succeed`).toBeUndefined();
      state = res.state;
    }
    expect(state.players[0].battlefield.length).toBe(7);

    // 8th unit MUST be blocked!
    state.memory = 5;
    const eighthUnit = state.players[0].hand[0].instanceId;
    expect(canPlayCard(state, 0, eighthUnit).ok).toBe(false);
    expect(canPlayCard(state, 0, eighthUnit).reason).toContain('バトル場');

    // Now test max 3 Fields
    state.players[0].hand = [];
    for (let i = 0; i < 4; i++) {
      state.players[0].hand.push({
        instanceId: `field_${i}`,
        cardId: 'red_f01',
        owner: 0,
      });
    }

    for (let i = 0; i < 3; i++) {
      state.memory = 5;
      const fid = state.players[0].hand[0].instanceId;
      const res = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: fid });
      expect(res.error, `Field #${i + 1} should succeed`).toBeUndefined();
      state = res.state;
    }
    expect(state.players[0].fieldZone.length).toBe(3);

    // 4th field MUST be blocked!
    state.memory = 5;
    const fourthField = state.players[0].hand[0].instanceId;
    expect(canPlayCard(state, 0, fourthField).ok).toBe(false);
    expect(canPlayCard(state, 0, fourthField).reason).toContain('バトル場');
  });

  it('resolves updated Blue OF unit 星詠みの大賢者 (Cost 5 / Blue 7 / Power 20): OF blocked at <5 plays, free & ignores Blue 7 Soul at >=5 plays', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: [
        'blue_u12', // 星詠みの大賢者 (Cost 5 / Blue 7 / Power 20)
        'blue_s01', // 湧き出る力 (Cost 0 / Blue 3 / +1 energy)
        'blue_s01',
        'blue_s01',
        'blue_s01',
        'blue_u02', // 時空の魔術師クロノ (Cost 2 / Blue 1 / Power 2 / +2 energy)
        ...makeDeckOf('blue_u01', 34),
      ],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    // Give ONLY 2 Blue Soul first -> verify blue_s01 (now Blue 3) is blocked at Blue 2!
    addSoulCards(state, 0, ['blue_u01', 'blue_u01']);
    // Draw 1 extra card so we have 5 playable cards + blue_u12 in hand
    state.players[0].hand.push(state.players[0].deck.shift()!);

    const ofCardId = state.players[0].hand[0].instanceId;
    const firstSurgeId = state.players[0].hand.find((c) => c.cardId === 'blue_s01')!.instanceId;
    expect(state.players[0].hand[0].cardId).toBe('blue_u12');
    expect(canPlayCard(state, 0, firstSurgeId).ok).toBe(false);

    // Add 3rd Blue Soul -> blue_s01 is now playable, while blue_u12 normal play (Blue 7) is still blocked!
    addSoulCards(state, 0, ['blue_u01']);
    expect(canPlayCard(state, 0, firstSurgeId).ok).toBe(true);

    // Initially cardsPlayedThisTurn is 0 -> neither normal play (Blue 3 < 7) nor OF works
    expect(canPlayCard(state, 0, ofCardId).ok).toBe(false);
    expect(canPlayCardViaOverflow(state, 0, ofCardId).ok).toBe(false);

    // Play 4 cards (4x blue_s01) -> cardsPlayedThisTurn becomes 4 -> OF STILL blocked!
    for (let i = 0; i < 4; i++) {
      const sId = state.players[0].hand.find((c) => c.cardId === 'blue_s01')!.instanceId;
      const r = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: sId });
      expect(r.error).toBeUndefined();
      state = r.state;
    }
    expect(state.cardsPlayedThisTurn).toBe(4);
    expect(canPlayCardViaOverflow(state, 0, ofCardId).ok).toBe(false);
    const earlyOfRes = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: ofCardId,
      useOverflow: true,
    });
    expect(earlyOfRes.error).toBeDefined();

    // Play 5th card (blue_u02, Cost 2, Power 2, +2 memory) -> cardsPlayedThisTurn becomes 5!
    const fifthId = state.players[0].hand.find((c) => c.cardId === 'blue_u02')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: fifthId }).state;
    expect(state.cardsPlayedThisTurn).toBe(5);
    const chronoUnit = state.players[0].battlefield.find((u) => u.cardId === 'blue_u02')!;
    expect(getUnitEffectivePower(state, 0, chronoUnit)).toBe(2);

    // Drop memory to 0 (and Blue Soul is still only 3, NOT 7!) -> OF MUST succeed at Cost 0 & Blue 7 Soul ignored!
    state.memory = 0;
    expect(canPlayCard(state, 0, ofCardId).ok).toBe(false); // Normal still requires Blue 7
    expect(canPlayCardViaOverflow(state, 0, ofCardId).ok).toBe(true);

    const ofRes = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: ofCardId,
      useOverflow: true,
    });
    expect(ofRes.error).toBeUndefined();
    state = ofRes.state;

    // Memory stayed 0 (Cost 0!), turn did NOT end, and Power 20 unit is in Battle Zone!
    expect(state.activePlayer).toBe(0);
    expect(state.memory).toBe(0);
    expect(state.cardsPlayedThisTurn).toBe(6);
    const summonedOf = state.players[0].battlefield.find((u) => u.cardId === 'blue_u12');
    expect(summonedOf).toBeDefined();
    expect(getUnitEffectivePower(state, 0, summonedOf!)).toBe(20);

    // End turn -> cardsPlayedThisTurn resets to 0 on next turn
    state = applyAction(state, { type: 'END_TURN', playerId: 0 }).state;
    expect(state.cardsPlayedThisTurn).toBe(0);
  });

  it('enforces updated Blue balance stats in engine resolution (blue_s01 Blue 3, blue_u02 P2, blue_u10 P5 +3 energy, blue_s05 2 draw +2 energy, blue_u12 Blue 7)', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: [
        'blue_s01', // Cost 0 / Blue 3 / +1 energy
        'blue_u02', // Cost 2 / Blue 1 / Power 2 / +2 energy
        'blue_u10', // Cost 4 / Blue 3 / Power 5 / +3 energy
        'blue_s05', // Cost 3 / Blue 3 / 2 draw +2 energy
        'blue_u12', // Cost 5 / Blue 7 / Power 20
        ...makeDeckOf('blue_u01', 35),
      ],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);

    // 1. blue_s01 requires Blue 3 (blocked at Blue 2, allowed at Blue 3, gives +1 energy)
    addSoulCards(state, 0, ['blue_u01', 'blue_u01']);
    const s01Id = state.players[0].hand.find((c) => c.cardId === 'blue_s01')!.instanceId;
    expect(canPlayCard(state, 0, s01Id).ok).toBe(false);
    addSoulCards(state, 0, ['blue_u01']);
    expect(canPlayCard(state, 0, s01Id).ok).toBe(true);
    state.memory = 0;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: s01Id }).state;
    expect(state.memory).toBe(1);

    // 2. blue_u02 has Power 2 and grants +2 energy (Cost 2 -> net 0)
    const u02Id = state.players[0].hand.find((c) => c.cardId === 'blue_u02')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: u02Id }).state;
    expect(state.memory).toBe(1);
    const u02Unit = state.players[0].battlefield.find((u) => u.cardId === 'blue_u02')!;
    expect(getUnitEffectivePower(state, 0, u02Unit)).toBe(2);

    // 3. blue_u10 has Power 5 and grants +3 energy (Cost 4 -> net -1)
    const u10Id = state.players[0].hand.find((c) => c.cardId === 'blue_u10')!.instanceId;
    state.memory = 2;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: u10Id }).state;
    expect(state.memory).toBe(1);
    const u10Unit = state.players[0].battlefield.find((u) => u.cardId === 'blue_u10')!;
    expect(getUnitEffectivePower(state, 0, u10Unit)).toBe(5);

    // 4. blue_s05 draws exactly 2 cards and grants +2 energy (Cost 3 -> net -1)
    const s05Id = state.players[0].hand.find((c) => c.cardId === 'blue_s05')!.instanceId;
    state.memory = 2;
    const handBeforeS05 = state.players[0].hand.length;
    const deckBeforeS05 = state.players[0].deck.length;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: s05Id }).state;
    expect(state.memory).toBe(1); // 2 - 3 + 2
    expect(state.players[0].deck.length).toBe(deckBeforeS05 - 2);
    expect(state.players[0].hand.length).toBe(handBeforeS05 - 1 + 2); // played 1, drew 2

    // 5. blue_u12 normal play requires Blue 7 (blocked at Blue 6, allowed at Blue 7)
    const u12Id = state.players[0].hand.find((c) => c.cardId === 'blue_u12')!.instanceId;
    addSoulCards(state, 0, ['blue_u01', 'blue_u01', 'blue_u01']); // now 6 Blue Soul
    state.memory = 5;
    expect(canPlayCard(state, 0, u12Id).ok).toBe(false);
    addSoulCards(state, 0, ['blue_u01']); // now 7 Blue Soul
    expect(canPlayCard(state, 0, u12Id).ok).toBe(true);
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: u12Id }).state;
    const u12Unit = state.players[0].battlefield.find((u) => u.cardId === 'blue_u12')!;
    expect(getUnitEffectivePower(state, 0, u12Unit)).toBe(20);
  });

  it('applies Red 0-cost spell temporary +3 buff this turn and reverts it at end of turn', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['red_u01', 'red_s01', ...makeDeckOf('red_u01', 38)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['red_u01', 'red_u01']);
    state.memory = 2;

    // Summon red_u01 (base Power 5)
    const unitHandId = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: unitHandId }).state;
    const unit = state.players[0].battlefield[0];
    expect(getUnitEffectivePower(state, 0, unit)).toBe(5);

    // Play red_s01 (ブレイズオーバードライブ: Cost 0, +3 this turn)
    const spellHandId = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: spellHandId }).state;
    expect(state.pendingPrompt?.type).toBe('selectUnit');

    state = applyAction(state, {
      type: 'RESPOND_SELECT_UNIT',
      playerId: 0,
      unitId: unit.instanceId,
    }).state;

    // Power is boosted to 8 (5 + 3) during this turn
    expect(state.players[0].battlefield[0].turnPowerMod).toBe(3);
    expect(getUnitEffectivePower(state, 0, state.players[0].battlefield[0])).toBe(8);

    // End turn -> temporary +3 buff expires and power reverts to 5!
    state = applyAction(state, { type: 'END_TURN', playerId: 0 }).state;
    expect(state.players[0].battlefield[0].turnPowerMod).toBe(0);
    expect(getUnitEffectivePower(state, 0, state.players[0].battlefield[0])).toBe(5);
  });

  it('requires Pink Soul 3 for pink_s01 (ハーモニー・ステップ), applies temporary +1 to all friendly units this turn, and reverts cleanly at end of turn', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['pink_u05', 'pink_u05', 'pink_s01', ...makeDeckOf('pink_u05', 37)],
      player1Deck: ['red_u01', ...makeDeckOf('red_u01', 39)],
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    // Start with only 2 Pink Soul — NOT enough for pink_s01 (requires Pink 3)
    addSoulCards(state, 0, ['pink_u01', 'pink_u01']);
    state.memory = 5;

    // Summon two friendly units: 2x pink_u05 (Power 3, no power-buff ETB, no 速攻)
    const unit1HandId = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: unit1HandId }).state;
    const unit2HandId = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: unit2HandId }).state;

    // Put an enemy unit on P1's battlefield to verify enemy units are unaffected
    state.players[1].battlefield.push({
      instanceId: 'enemy_u1',
      cardId: 'red_u01',
      owner: 1,
      tapped: false,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 0,
      turnPowerMod: 0,
      grantedKeywords: [],
    });

    const basePow0 = getUnitEffectivePower(state, 0, state.players[0].battlefield[0]);
    const basePow1 = getUnitEffectivePower(state, 0, state.players[0].battlefield[1]);
    const enemyBasePow = getUnitEffectivePower(state, 1, state.players[1].battlefield[0]);
    expect(basePow0).toBe(3);
    expect(basePow1).toBe(3);

    const spellHandId = state.players[0].hand.find((c) => c.cardId === 'pink_s01')!.instanceId;

    // Blocked at Pink Soul 2
    expect(getEffectiveSoulReq(CARD_MAP['pink_s01'])).toEqual({ pink: 3 });
    expect(canPlayCard(state, 0, spellHandId).ok).toBe(false);

    // Allowed once Pink Soul reaches 3
    addSoulCards(state, 0, ['pink_u01']);
    expect(canPlayCard(state, 0, spellHandId).ok).toBe(true);

    // AI avoids wasting pink_s01 when no friendly units can attack this turn
    state.soulChargedThisTurn = true;
    const aiStateNoAttackers = JSON.parse(JSON.stringify(state)) as GameState;
    aiStateNoAttackers.players[0].hand = [
      aiStateNoAttackers.players[0].hand.find((c) => c.cardId === 'pink_s01')!,
    ];
    aiStateNoAttackers.players[0].battlefield.forEach((u) => {
      u.summoningSick = true;
      u.tapped = false;
    });
    expect(chooseCpuAction(aiStateNoAttackers, 0)?.type).toBe('END_TURN');

    // AI plays pink_s01 before attacking when friendly units can attack this turn
    const aiStateReadyAttackers = JSON.parse(JSON.stringify(aiStateNoAttackers)) as GameState;
    aiStateReadyAttackers.players[0].battlefield.forEach((u) => {
      u.summoningSick = false;
    });
    expect(chooseCpuAction(aiStateReadyAttackers, 0)).toEqual({
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: spellHandId,
    });

    // Play pink_s01 (Cost 0) -> memory unchanged, all friendly units get +1 turnPowerMod this turn
    const memBefore = state.memory;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: spellHandId }).state;
    expect(state.memory).toBe(memBefore);
    expect(state.players[0].battlefield[0].powerMod).toBe(0);
    expect(state.players[0].battlefield[1].powerMod).toBe(0);
    expect(state.players[0].battlefield[0].turnPowerMod).toBe(1);
    expect(state.players[0].battlefield[1].turnPowerMod).toBe(1);
    expect(getUnitEffectivePower(state, 0, state.players[0].battlefield[0])).toBe(basePow0 + 1);
    expect(getUnitEffectivePower(state, 0, state.players[0].battlefield[1])).toBe(basePow1 + 1);
    expect(getUnitEffectivePower(state, 1, state.players[1].battlefield[0])).toBe(enemyBasePow);

    // End turn -> temporary +1 buff expires and all friendly units revert cleanly!
    state = applyAction(state, { type: 'END_TURN', playerId: 0 }).state;
    expect(state.players[0].battlefield[0].turnPowerMod).toBe(0);
    expect(state.players[0].battlefield[1].turnPowerMod).toBe(0);
    expect(getUnitEffectivePower(state, 0, state.players[0].battlefield[0])).toBe(basePow0);
    expect(getUnitEffectivePower(state, 0, state.players[0].battlefield[1])).toBe(basePow1);
  });

  it('enforces 5-0-5 Energy Gauge: auto turn end, Blue +2 energy keeps turn, manual pass sets opponent energy to 2, and uses エナジー in all logs', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['blue_u02', 'red_u03', ...makeDeckOf('red_u01', 38)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['blue_u01', 'red_u01', 'red_u01', 'red_u01']);

    // Play Blue Cost 2 Unit (ETB +2 energy) at energy 0 -> drops to -2 then +2 back to 0 -> turn CONTINUES!
    const blueU02 = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: blueU02 }).state;
    expect(state.activePlayer).toBe(0);
    expect(state.memory).toBe(0);

    // Play Red Cost 3 Unit (red_u03, Red 3) at energy 0 -> drops to -3 -> auto ends turn, P1 starts at energy +3 and draws 1!
    const redU03 = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: redU03 }).state;
    expect(state.activePlayer).toBe(1);
    expect(state.memory).toBe(3);
    expect(state.players[1].hand.length).toBe(6);

    // Manual END_TURN (pass) by P1 at energy >= 0 -> P0 starts at energy +2!
    state = applyAction(state, { type: 'END_TURN', playerId: 1 }).state;
    expect(state.activePlayer).toBe(0);
    expect(state.memory).toBe(2);

    // Verify all engine logs use エナジー and zero メモリー!
    for (const log of state.logs) {
      expect(log.text).not.toContain('メモリー');
    }
    expect(state.logs.some((l) => l.text.includes('エナジー'))).toBe(true);
  });

  it('enforces Summoning Sickness, Duel Masters tap/untap combat, and Blocker interception', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['red_u01', ...makeDeckOf('red_u01', 39)],
      player1Deck: ['white_u01', 'red_u02', ...makeDeckOf('red_u01', 38)],
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['red_u01']);
    addSoulCards(state, 1, ['white_u01']);

    // P0 plays red_u01 (Cost 1, Power 5) -> turn auto ends (memory -1 -> P1 starts at 1)
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: state.players[0].hand[0].instanceId,
    }).state;
    expect(state.activePlayer).toBe(1);

    // P1 plays white_u01 (Cost 1, Power 3, Blocker) at memory 1 -> memory becomes 0 -> still P1's turn!
    const whiteId = state.players[1].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 1, handInstanceId: whiteId }).state;
    expect(state.activePlayer).toBe(1);
    expect(state.memory).toBe(0);

    // Summoning sickness: P1's white_u01 CANNOT attack player right away
    const p1Blocker = state.players[1].battlefield[0];
    const sickRes = applyAction(state, {
      type: 'ATTACK',
      playerId: 1,
      attackerInstanceId: p1Blocker.instanceId,
      target: { kind: 'player' },
    });
    expect(sickRes.error).toBeDefined();

    // P1 passes turn -> P0's red_u01 clears summoning sickness!
    state = applyAction(state, { type: 'END_TURN', playerId: 1 }).state;
    const p0Unit = state.players[0].battlefield[0];
    expect(p0Unit.summoningSick).toBe(false);

    // P0 CANNOT attack P1's untapped white_u01 directly!
    const illegalAtk = applyAction(state, {
      type: 'ATTACK',
      playerId: 0,
      attackerInstanceId: p0Unit.instanceId,
      target: { kind: 'unit', unitId: p1Blocker.instanceId },
    });
    expect(illegalAtk.error).toBeDefined();

    // P0 attacks P1 directly -> P1 gets interactive Blocker prompt!
    state = applyAction(state, {
      type: 'ATTACK',
      playerId: 0,
      attackerInstanceId: p0Unit.instanceId,
      target: { kind: 'player' },
    }).state;
    expect(state.pendingPrompt?.type).toBe('blocker');
    expect(state.pendingPrompt?.playerId).toBe(1);

    // P1 blocks with white_u01 (Power 3) vs red_u01 (Power 5) -> white_u01 dies to graveyard, P1 takes 0 life damage!
    state = applyAction(state, {
      type: 'RESPOND_BLOCKER',
      playerId: 1,
      blockerUnitId: p1Blocker.instanceId,
    }).state;
    expect(state.players[1].life).toBe(40);
    expect(state.players[1].battlefield.length).toBe(0);
    expect(state.players[1].graveyard.length).toBe(1);
    expect(state.players[0].battlefield.length).toBe(1);
    expect(state.players[0].battlefield[0].tapped).toBe(true);
  });

  it('enforces 0-Power Destruction Rule (Black 腐食の呪い -5 kills Power 3 unit to Graveyard)', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['blue_u01', ...makeDeckOf('red_u01', 39)],
      player1Deck: ['black_s03', ...makeDeckOf('black_u01', 39)],
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['blue_u01']);
    addSoulCards(state, 1, ['black_u01']);

    // P0 plays blue_u01 (Cost 1, Power 3)
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: state.players[0].hand[0].instanceId,
    }).state;
    expect(state.players[0].battlefield.length).toBe(1);
    const p0UnitId = state.players[0].battlefield[0].instanceId;

    // P1 plays black_s03 (腐食の呪い: Cost 1, -5 enemy unit) at memory 1 -> triggers selectUnit prompt
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 1,
      handInstanceId: state.players[1].hand[0].instanceId,
    }).state;
    expect(state.pendingPrompt?.type).toBe('selectUnit');

    state = applyAction(state, {
      type: 'RESPOND_SELECT_UNIT',
      playerId: 1,
      unitId: p0UnitId,
    }).state;

    // P0's Power 3 unit dropped to <= 0 -> immediately destroyed to Graveyard!
    expect(state.players[0].battlefield.length).toBe(0);
    expect(state.players[0].graveyard.some((c) => c.instanceId === p0UnitId)).toBe(true);
  });

  it('enforces updated black_u02 (呪詛の影使い): Cost 2 / Black 1 / Power 4 / Blocker with no on-enter debuff', () => {
    expect(CARD_MAP['black_u02']).toMatchObject({
      id: 'black_u02',
      name: '呪詛の影使い',
      color: 'black',
      type: 'unit',
      cost: 2,
      power: 4,
      soulReq: { black: 1 },
      keywords: ['ブロッカー'],
      effects: [],
      passives: [],
      text: 'ブロッカー',
    });

    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['blue_u01', ...makeDeckOf('red_u01', 39)],
      player1Deck: ['black_u02', ...makeDeckOf('black_u01', 39)],
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['blue_u01']);
    addSoulCards(state, 1, ['black_u01']);

    // P0 plays blue_u01 (Power 3) -> memory becomes -1 -> P1 starts at memory 1
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: state.players[0].hand[0].instanceId,
    }).state;
    expect(state.activePlayer).toBe(1);

    // P1 plays black_u02 (Cost 2 / Black 1 / Power 4 / Blocker) -> NO selectUnit debuff prompt!
    const playRes = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 1,
      handInstanceId: state.players[1].hand[0].instanceId,
    });
    expect(playRes.error).toBeUndefined();
    state = playRes.state;
    expect(state.pendingPrompt).toBeNull();

    // P0's blue_u01 survived untouched at Power 3; P1's black_u02 has Power 4 and Blocker!
    expect(state.players[0].battlefield.length).toBe(1);
    expect(getUnitEffectivePower(state, 0, state.players[0].battlefield[0])).toBe(3);
    const shadowCaster = state.players[1].battlefield[0];
    expect(shadowCaster.cardId).toBe('black_u02');
    expect(getUnitEffectivePower(state, 1, shadowCaster)).toBe(4);
    expect(getUnitKeywords(state, 1, shadowCaster)).toContain('ブロッカー');

    // Now it's P0's turn -> P0 attacks player with blue_u01 (Power 3) -> P1 gets Blocker prompt with black_u02!
    expect(state.activePlayer).toBe(0);
    state = applyAction(state, {
      type: 'ATTACK',
      playerId: 0,
      attackerInstanceId: state.players[0].battlefield[0].instanceId,
      target: { kind: 'player' },
    }).state;
    expect(state.pendingPrompt?.type).toBe('blocker');
    if (state.pendingPrompt?.type === 'blocker') {
      expect(state.pendingPrompt.blockerCandidateIds).toContain(shadowCaster.instanceId);
    }

    // P1 blocks with black_u02 (Power 4) vs blue_u01 (Power 3) -> blue_u01 dies, black_u02 survives!
    state = applyAction(state, {
      type: 'RESPOND_BLOCKER',
      playerId: 1,
      blockerUnitId: shadowCaster.instanceId,
    }).state;
    expect(state.players[0].battlefield.length).toBe(0);
    expect(state.players[1].battlefield.length).toBe(1);
    expect(state.players[1].battlefield[0].cardId).toBe('black_u02');
    expect(state.players[1].life).toBe(40);
  });

  it('resolves Pink Cost 2 passive (+1 on summon) and Green Cost 2 Soul-zone deploy (バトル場に出す suppresses ETB!)', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['pink_u02', 'green_u02', ...makeDeckOf('green_u03', 38)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    // Put Pink Soul + Green Cost 1 Unit (green_u03: 翠玉の種まき人, which has an ETB soulChargeFromDeck 1!) into Soul Zone!
    addSoulCards(state, 0, ['pink_u01', 'green_u03']);
    state.memory = 5;

    const soulGreen1Id = state.players[0].soulZone[1].instanceId;
    const deckBefore = state.players[0].deck.length;

    // Play pink_u02 (Cost 2, Power 1, passive: +1 to summoned units)
    const pinkId = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: pinkId }).state;

    // Play green_u02 (Cost 2, Power 3 -> becomes Power 4 from Pink passive! ETB: put Cost<=1 green unit from Soul into Battle Zone)
    const green2Id = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: green2Id }).state;
    expect(state.pendingPrompt?.type).toBe('selectSoulCard');

    // Choose green_u03 (翠玉の種まき人) directly from Soul Zone!
    state = applyAction(state, {
      type: 'RESPOND_SELECT_SOUL',
      playerId: 0,
      instanceId: soulGreen1Id,
    }).state;

    // CRITICAL RULING: 「バトル場に出す」 does NOT trigger green_u03's ETB (no Soul added from deck)!
    expect(state.pendingPrompt).toBeNull();
    expect(state.players[0].soulZone.some((c) => c.instanceId === soulGreen1Id)).toBe(false);
    expect(state.players[0].soulZone.length).toBe(1); // Only pink_u01 remains; green_u03 ETB did NOT add from deck!
    expect(state.players[0].deck.length).toBe(deckBefore); // Deck untouched!

    // Pink's passive onSummonBuff (+1) STILL applies to units put into Battle Zone!
    expect(state.players[0].battlefield.length).toBe(3);
    const g2Unit = state.players[0].battlefield[1];
    const g1Unit = state.players[0].battlefield[2];
    expect(g1Unit.cardId).toBe('green_u03');
    expect(getUnitEffectivePower(state, 0, g2Unit)).toBe(4);
    expect(getUnitEffectivePower(state, 0, g1Unit)).toBe(5); // base 4 + 1 from pink_u02
  });

  it('enforces start-of-turn untap and White UR Trump (Cost 5 / White 4 / Power 10) tapping & freezing all opponent units', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['white_u12', ...makeDeckOf('white_u01', 39)],
      player1Deck: ['red_u01', 'red_u02', ...makeDeckOf('red_u01', 38)],
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['white_u01', 'white_u01', 'white_u01', 'white_u01']);
    addSoulCards(state, 1, ['red_u01', 'red_u01']);

    // P0 passes -> P1 starts at memory 2 and plays red_u01 (Cost 1) and red_u02 (Cost 2)
    state = applyAction(state, { type: 'END_TURN', playerId: 0 }).state;
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 1,
      handInstanceId: state.players[1].hand[0].instanceId,
    }).state;
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 1,
      handInstanceId: state.players[1].hand[0].instanceId,
    }).state;
    // P1 auto-ends turn at memory -1 -> P0 starts at memory 1 with 2 untapped enemy units on P1's board
    expect(state.activePlayer).toBe(0);
    expect(state.players[1].battlefield.length).toBe(2);
    expect(state.players[1].battlefield.every((u) => !u.tapped && !u.skipNextUntap)).toBe(true);

    // P0 plays White UR Trump white_u12 (Cost 5 / White 4 / Power 12) at memory 1 -> drops to -4 -> auto-ends turn after ETB!
    const trumpId = state.players[0].hand[0].instanceId;
    const playRes = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: trumpId,
    });
    expect(playRes.error).toBeUndefined();
    state = playRes.state;

    // Now it's P1's turn start! Because White UR Trump tapped & froze both units:
    // Both P1 units MUST STILL BE TAPPED on P1's turn, and their skipNextUntap flag MUST now be cleared!
    expect(state.activePlayer).toBe(1);
    expect(state.players[0].battlefield[0].cardId).toBe('white_u12');
    expect(getUnitEffectivePower(state, 0, state.players[0].battlefield[0])).toBe(10);
    expect(state.players[1].battlefield.every((u) => u.tapped)).toBe(true);
    expect(state.players[1].battlefield.every((u) => !u.skipNextUntap)).toBe(true);
    // Tapped units CANNOT attack!
    expect(canUnitAttack(state, 1, state.players[1].battlefield[0])).toBe(false);

    // P1 passes -> P0's turn -> P0 passes -> P1's NEXT turn start: both units MUST untap normally!
    state = applyAction(state, { type: 'END_TURN', playerId: 1 }).state;
    expect(state.activePlayer).toBe(0);
    state = applyAction(state, { type: 'END_TURN', playerId: 0 }).state;
    expect(state.activePlayer).toBe(1);
    expect(state.players[1].battlefield.every((u) => !u.tapped)).toBe(true);
    expect(canUnitAttack(state, 1, state.players[1].battlefield[0])).toBe(true);
  });

  it('resolves 瞬姫カルメン (Cost 1 / Pink 5 / Power 1) granting BOTH 速攻 AND +3 power to all friendly units including herself', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['red_u01', 'pink_u12', ...makeDeckOf('pink_u01', 38)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['red_u01', 'pink_u01', 'pink_u01', 'pink_u01', 'pink_u01', 'pink_u01']);
    state.memory = 5;

    // Summon red_u01 (Power 5, no haste) -> summoningSick = true -> CANNOT attack this turn!
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: state.players[0].hand[0].instanceId,
    }).state;
    const redUnit = state.players[0].battlefield[0];
    expect(redUnit.summoningSick).toBe(true);
    expect(canUnitAttack(state, 0, redUnit)).toBe(false);

    // Summon 瞬姫カルメン pink_u12 (Cost 1 / Pink 5 / Power 1) -> grants 速攻 AND +3 power to ALL friendly units!
    const pinkTrumpHandId = state.players[0].hand[0].instanceId;
    const res = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: pinkTrumpHandId,
    });
    expect(res.error).toBeUndefined();
    state = res.state;

    const updatedRedUnit = state.players[0].battlefield[0];
    const pinkTrumpUnit = state.players[0].battlefield[1];
    expect(getUnitKeywords(state, 0, updatedRedUnit)).toContain('速攻');
    expect(getUnitKeywords(state, 0, pinkTrumpUnit)).toContain('速攻');
    expect(getUnitEffectivePower(state, 0, updatedRedUnit)).toBe(8); // 5 + 3
    expect(getUnitEffectivePower(state, 0, pinkTrumpUnit)).toBe(4); // 1 + 3
    expect(canUnitAttack(state, 0, updatedRedUnit)).toBe(true);
    expect(canUnitAttack(state, 0, pinkTrumpUnit)).toBe(true);

    // Both summoning-sick units attack immediately for 8 + 4 = 12 damage!
    state = applyAction(state, {
      type: 'ATTACK',
      playerId: 0,
      attackerInstanceId: updatedRedUnit.instanceId,
      target: { kind: 'player' },
    }).state;
    state = applyAction(state, {
      type: 'ATTACK',
      playerId: 0,
      attackerInstanceId: pinkTrumpUnit.instanceId,
      target: { kind: 'player' },
    }).state;
    expect(state.players[1].life).toBe(40 - 8 - 4);
  });

  it('resolves 美しき指揮者セレナ (recruit up to 2) & 薔薇園のプリマドンナ (recruit 1): shuffles deck, SUPPRESSES ETB (バトル場に出す), and STILL triggers White Anti-Cheat Meta', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: [
        'pink_u10', // 美しき指揮者セレナ
        'pink_u07', // 薔薇園のプリマドンナ
        'pink_u04',
        'pink_u05',
        'pink_u04',
        // Deck starts here:
        'pink_u01', // Cost 1 Pink (ETB +2 buff — MUST NOT fire via バトル場に出す!)
        'pink_u03', // Cost 1 Pink (Passive Aura +1 to other allies — DOES apply!)
        'pink_u01', // Cost 1 Pink (ETB +2 buff — MUST NOT fire!)
        'red_u01',  // Cost 1 Red (NOT eligible!)
        'pink_u02', // Cost 2 Pink (NOT eligible!)
        ...makeDeckOf('pink_u04', 30),
      ],
      player1Deck: makeDeckOf('white_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['pink_u01', 'pink_u01', 'pink_u01']);
    state.memory = 5;

    // 1. Play 美しき指揮者セレナ -> opens selectDeck prompt with ONLY the 3 Cost-1 Pink units in deck, maxSelect = 2!
    const serenaId = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: serenaId }).state;
    expect(state.pendingPrompt?.type).toBe('selectDeck');
    if (state.pendingPrompt?.type !== 'selectDeck') return;
    expect(state.pendingPrompt.maxSelect).toBe(2);
    expect(state.pendingPrompt.candidateCards.length).toBe(3);
    expect(
      state.pendingPrompt.candidateCards.every(
        (c) => CARD_MAP[c.cardId].color === 'pink' && CARD_MAP[c.cardId].cost === 1
      )
    ).toBe(true);

    // Verify PvP sanitization hides selectDeck candidateCards from opponent!
    const sanitizedForOpp = sanitizeStateForPlayer(state, 1);
    expect(sanitizedForOpp.pendingPrompt?.type).toBe('selectDeck');
    if (sanitizedForOpp.pendingPrompt?.type === 'selectDeck') {
      expect(sanitizedForOpp.pendingPrompt.candidateCards).toEqual([]);
    }

    // Choose 1x pink_u01 (ETB +2) and 1x pink_u03 (Aura +1)
    const u01Pick = state.pendingPrompt.candidateCards.find((c) => c.cardId === 'pink_u01')!.instanceId;
    const u03Pick = state.pendingPrompt.candidateCards.find((c) => c.cardId === 'pink_u03')!.instanceId;
    const serenaUnitId = state.players[0].battlefield[0].instanceId;

    state = applyAction(state, {
      type: 'RESPOND_SELECT_DECK',
      playerId: 0,
      instanceIds: [u01Pick, u03Pick],
    }).state;

    // CRITICAL RULING: pink_u01's ETB (+2 buff) MUST NOT fire (no selectUnit prompt)!
    expect(state.pendingPrompt).toBeNull();
    expect(state.players[0].battlefield.length).toBe(3);
    const serenaUnit = state.players[0].battlefield.find((u) => u.instanceId === serenaUnitId)!;
    // Serena base 7 + 0 (no ETB from pink_u01!) + 1 (pink_u03 passive aura) = 8!
    expect(getUnitEffectivePower(state, 0, serenaUnit)).toBe(8);

    // 2. Now place White Anti-Cheat Meta (white_f03) on P1's fieldZone and play 薔薇園のプリマドンナ!
    state.players[1].fieldZone.push({
      instanceId: 'p1_meta_f03',
      cardId: 'white_f03',
      owner: 1,
    });
    state.memory = 5;
    const primaId = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: primaId }).state;
    expect(state.pendingPrompt?.type).toBe('selectDeck');
    if (state.pendingPrompt?.type !== 'selectDeck') return;
    expect(state.pendingPrompt.maxSelect).toBe(1);
    const lastU01Id = state.pendingPrompt.candidateCards[0].instanceId;

    // Recruit last pink_u01 -> ETB (+2 buff) does NOT fire, AND White meta immediately sends pink_u01 to deck bottom & shuffles!
    const deckCountBeforeRecruit = state.players[0].deck.length;
    state = applyAction(
      state,
      {
        type: 'RESPOND_SELECT_DECK',
        playerId: 0,
        instanceIds: [lastU01Id],
      },
      () => 0.5
    ).state;

    expect(state.pendingPrompt).toBeNull();
    // Serena stays at 8 (no ETB buff), Prima Donna stays on board (normal cast), recruited pink_u01 returned to deck & shuffled!
    expect(getUnitEffectivePower(state, 0, state.players[0].battlefield.find((u) => u.instanceId === serenaUnitId)!)).toBe(8);
    expect(state.players[0].battlefield.some((u) => u.cardId === 'pink_u07')).toBe(true);
    expect(state.players[0].battlefield.some((u) => u.instanceId === lastU01Id)).toBe(false);
    expect(state.players[0].deck.length).toBe(deckCountBeforeRecruit);
    expect(state.players[0].deck.some((c) => c.instanceId === lastU01Id)).toBe(true);
    expect(state.players[0].deck[state.players[0].deck.length - 1].instanceId).not.toBe(lastU01Id);
    expect(
      state.logs.some(
        (l) => l.text.includes('秩序の聖結界') && l.text.includes('山札の下に送りシャッフルした')
      )
    ).toBe(true);
  });

  it('resolves 炎帝ドラグーン sweeping ALL enemy units with power <= 12 while sparing units with power > 12', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['red_u13', ...makeDeckOf('red_u01', 39)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['red_u01', 'red_u01', 'red_u01', 'red_u01', 'red_u01']);
    state.memory = 5;

    // Opponent has 3 units: Power 5 (red_u01), Power 12 (red_u03), Power 20 (red_u04)
    state.players[1].battlefield.push(
      {
        instanceId: 'opp_p5',
        cardId: 'red_u01',
        owner: 1,
        tapped: false,
        skipNextUntap: false,
        summoningSick: false,
        powerMod: 0,
        turnPowerMod: 0,
        grantedKeywords: [],
      },
      {
        instanceId: 'opp_p12',
        cardId: 'red_u03',
        owner: 1,
        tapped: false,
        skipNextUntap: false,
        summoningSick: false,
        powerMod: 0,
        turnPowerMod: 0,
        grantedKeywords: [],
      },
      {
        instanceId: 'opp_p20',
        cardId: 'red_u04',
        owner: 1,
        tapped: false,
        skipNextUntap: false,
        summoningSick: false,
        powerMod: 0,
        turnPowerMod: 0,
        grantedKeywords: [],
      }
    );

    const dragoonId = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: dragoonId }).state;

    // No single-target prompt! Both <=12 enemy units destroyed, P20 survives!
    expect(state.pendingPrompt).toBeNull();
    expect(state.players[1].battlefield.map((u) => u.instanceId)).toEqual(['opp_p20']);
    expect(state.players[1].graveyard.map((c) => c.instanceId)).toEqual(['opp_p5', 'opp_p12']);
    expect(getUnitEffectivePower(state, 0, state.players[0].battlefield[0])).toBe(10);
  });

  it('resolves 炎の宴 (+3 card-effect damage to opponent player) without altering normal unit combat damage', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['red_f02', 'red_s02', 'red_u07', 'red_s04', 'red_u06', ...makeDeckOf('red_u01', 35)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['red_u01', 'red_u01', 'red_u01', 'red_u01']);
    state.memory = 5;

    // Play 炎の宴 (red_f02, Cost 3, Red 3)
    const feastId = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: feastId }).state;
    expect(getEffectDamageBonus(state, 0)).toBe(3);

    // 1. 火炎弾 (red_s02): base 2 + 3 = 5 damage! (Life 40 -> 35)
    state.memory = 5;
    const fireballId = state.players[0].hand.find((c) => c.cardId === 'red_s02')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: fireballId }).state;
    expect(state.players[1].life).toBe(35);

    // 2. 火花散らす突撃兵 (red_u07): base 2 + 3 = 5 damage! (Life 35 -> 30)
    state.memory = 5;
    const sparkId = state.players[0].hand.find((c) => c.cardId === 'red_u07')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: sparkId }).state;
    expect(state.players[1].life).toBe(30);

    // 3. 疾風の赤槍兵 (red_u06, Cost 1, Red 3, Power 5, 速攻) direct combat attack -> STILL deals exact Power 5 (NOT 8)! (Life 30 -> 25)
    state.memory = 5;
    const spearId = state.players[0].hand.find((c) => c.cardId === 'red_u06')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: spearId }).state;
    const spearUnit = state.players[0].battlefield.find((u) => u.cardId === 'red_u06')!;
    state = applyAction(state, {
      type: 'ATTACK',
      playerId: 0,
      attackerInstanceId: spearUnit.instanceId,
      target: { kind: 'player' },
    }).state;
    expect(state.players[1].life).toBe(25);

    // 4. メテオストライク (red_s04): base 7 + 3 = 10 damage! (Life 25 -> 15)
    state.memory = 5;
    const meteorId = state.players[0].hand.find((c) => c.cardId === 'red_s04')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: meteorId }).state;
    expect(state.players[1].life).toBe(15);
  });

  it('resolves updated 闇の供物 (black_s02) milling exactly 2 cards and drawing 1', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['black_s02', ...makeDeckOf('black_u01', 39)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['black_u01']);
    state.memory = 5;

    const handBefore = state.players[0].hand.length;
    const deckBefore = state.players[0].deck.length;
    const offeringId = state.players[0].hand[0].instanceId;

    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: offeringId }).state;
    // Graveyard: 1 (black_s02 itself) + 2 milled = 3
    expect(state.players[0].graveyard.length).toBe(3);
    // Deck: -2 milled - 1 drawn = -3
    expect(state.players[0].deck.length).toBe(deckBefore - 3);
    // Hand: -1 played + 1 drawn = same count
    expect(state.players[0].hand.length).toBe(handBefore);
  });

  it('enforces White Anti-Cheat Meta exact resolution order: Hades -> revives Necrolord -> Necrolord ETB resolves FIRST -> Necrolord & revived unit sent to deck bottom', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['black_u12', ...makeDeckOf('black_u04', 39)],
      player1Deck: ['white_u05', ...makeDeckOf('white_u01', 39)],
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['black_u01', 'black_u01', 'black_u01', 'black_u01', 'black_u01']);
    addSoulCards(state, 1, ['white_u01', 'white_u01']);

    // Put White anti-cheat meta unit (white_u05, base Power 3 + 3 buff = Power 6 so it survives Hades -4 & Necrolord -1 aura!)
    state.players[1].battlefield.push({
      instanceId: 'p1_meta_unit',
      cardId: 'white_u05',
      owner: 1,
      tapped: false,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 3,
      turnPowerMod: 0,
      grantedKeywords: [],
    });

    // Put Necrolord (black_u11, Cost 4) and Skeleton (black_u01, Cost 1, ETB mill 2) into P0's Graveyard
    const necroInst = { instanceId: 'grave_necro', cardId: 'black_u11', owner: 0 as const };
    const skelInst = { instanceId: 'grave_skel', cardId: 'black_u01', owner: 0 as const };
    state.players[0].graveyard.push(necroInst, skelInst);

    const deckBefore = state.players[0].deck.length;
    state.memory = 5;

    // 1. P0 plays 冥界皇帝ハデス (normal paid cast!) -> Hades stays on board, debuffs enemy -4 (white_u05 survives at P1), prompts revive <= 4
    const hadesHandId = state.players[0].hand[0].instanceId;
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: hadesHandId,
    }).state;
    expect(state.players[0].battlefield.some((u) => u.cardId === 'black_u12')).toBe(true);
    expect(state.pendingPrompt?.type).toBe('selectGraveCard');

    // 2. P0 chooses Necrolord (black_u11) to revive (cheated!)
    // CRITICAL: Necrolord's own ETB (revive <= 3) MUST activate FIRST before White meta sends Necrolord to deck bottom!
    state = applyAction(state, {
      type: 'RESPOND_SELECT_GRAVE',
      playerId: 0,
      instanceIds: ['grave_necro'],
    }).state;
    expect(state.pendingPrompt?.type).toBe('selectGraveCard');
    if (state.pendingPrompt?.type === 'selectGraveCard') {
      expect(state.pendingPrompt.sourceCardId).toBe('black_u11');
      expect(state.pendingPrompt.candidateInstanceIds).toContain('grave_skel');
    }
    // Necrolord is STILL on the battlefield while its ETB prompt is active!
    expect(state.players[0].battlefield.some((u) => u.instanceId === 'grave_necro')).toBe(true);

    // 3. P0 chooses Skeleton (black_u01, ETB mill 2) to revive (also cheated!)
    // Use deterministic RNG so Necrolord's deck shuffle is reproducible and non-flaky
    state = applyAction(
      state,
      {
        type: 'RESPOND_SELECT_GRAVE',
        playerId: 0,
        instanceIds: ['grave_skel'],
      },
      () => 0.5
    ).state;

    // Now ALL effects & meta triggers have resolved!
    expect(state.pendingPrompt).toBeNull();
    // Hades (normal paid cast) MUST REMAIN on the battlefield!
    expect(state.players[0].battlefield.length).toBe(1);
    expect(state.players[0].battlefield[0].cardId).toBe('black_u12');
    // Skeleton's ETB (mill 2) MUST have resolved! (2 cards milled into P0's graveyard)
    expect(state.players[0].graveyard.length).toBe(2);
    // BOTH Necrolord AND Skeleton MUST have been sent to P0's deck and shuffled (NOT on battlefield)!
    const p0Deck = state.players[0].deck;
    expect(p0Deck.length).toBe(deckBefore - 2 + 2); // -2 milled, +2 returned to deck
    expect(p0Deck.some((c) => c.instanceId === 'grave_necro')).toBe(true);
    expect(p0Deck.some((c) => c.instanceId === 'grave_skel')).toBe(true);
    // Shuffled: Skeleton is no longer sitting unshuffled at the very bottom
    expect(p0Deck[p0Deck.length - 1].instanceId).not.toBe('grave_skel');
    // Verify log order: Necrolord revived -> Skeleton revived -> Necrolord deck bottom+shuffle -> Skeleton mill 2 -> Skeleton deck bottom+shuffle
    const logTexts = state.logs.map((l) => l.text);
    const idxNecroRevive = logTexts.findIndex((t) => t.includes('冥王の側近ネクロロード') && t.includes('蘇生'));
    const idxSkelRevive = logTexts.findIndex((t) => t.includes('墓守のスケルトン') && t.includes('蘇生'));
    const idxNecroMeta = logTexts.findIndex((t) => t.includes('冥王の側近ネクロロード') && t.includes('山札の下に送りシャッフルした'));
    const idxSkelMill = logTexts.findIndex((t) => t.includes('2枚を墓地に落とした'));
    const idxSkelMeta = logTexts.findIndex((t) => t.includes('墓守のスケルトン') && t.includes('山札の下に送りシャッフルした'));
    expect(idxNecroRevive).toBeGreaterThan(-1);
    expect(idxSkelRevive).toBeGreaterThan(idxNecroRevive);
    expect(idxNecroMeta).toBeGreaterThan(idxSkelRevive);
    expect(idxSkelMill).toBeGreaterThan(idxNecroMeta);
    expect(idxSkelMeta).toBeGreaterThan(idxSkelMill);
  });

  it('applies White Anti-Cheat Meta to OF and Green Soul-summons, while NOT affecting normal paid casts (including Soul-discounted Yggdra)', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: [
        'green_u12', // Yggdra (normal discounted cast -> NOT cheated!)
        'blue_u12', // OF unit (OF cast -> CHEATED!)
        'green_u02', // Normal cast -> summons green_u03 from Soul Zone (CHEATED!)
        'blue_s01',
        'blue_s01',
        ...makeDeckOf('blue_s01', 35),
      ],
      player1Deck: makeDeckOf('white_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    // Give P0 10 Green Soul (so Yggdra costs 0 via normal cast!) + a green_u03 in Soul Zone + 2 Blue Soul
    addSoulCards(state, 0, [
      'green_u03',
      'green_u01',
      'green_u01',
      'green_u01',
      'green_u01',
      'green_u01',
      'green_u01',
      'green_u01',
      'green_u01',
      'green_u01',
      'blue_u01',
      'blue_u01',
    ]);
    // Place White anti-cheat meta FIELD (white_f03) on P1's fieldZone
    state.players[1].fieldZone.push({
      instanceId: 'p1_meta_field',
      cardId: 'white_f03',
      owner: 1,
    });
    state.memory = 5;

    // 1. Play Yggdra via normal PLAY_CARD (cost reduced from 10 to 0 by Soul!) -> MUST STAY on battlefield!
    const yggdraHandId = state.players[0].hand[0].instanceId;
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: yggdraHandId,
    }).state;
    expect(state.players[0].battlefield.some((u) => u.cardId === 'green_u12')).toBe(true);

    // 2. Play green_u02 normally (stays on board!) and deploy green_u03 from Soul Zone (バトル場に出す)!
    // green_u03's ETB (soulChargeFromDeck 1) does NOT fire, AND White meta STILL sends green_u03 to bottom of deck!
    const green02HandId = state.players[0].hand.find((c) => c.cardId === 'green_u02')!.instanceId;
    const soulTargetId = state.players[0].soulZone[0].instanceId; // green_u03
    const soulCountBefore = state.players[0].soulZone.length;
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: green02HandId,
    }).state;
    expect(state.pendingPrompt?.type).toBe('selectSoulCard');
    const deckIdsBeforeSoulDeploy = state.players[0].deck.map((c) => c.instanceId);
    state = applyAction(
      state,
      {
        type: 'RESPOND_SELECT_SOUL',
        playerId: 0,
        instanceId: soulTargetId,
      },
      () => 0.5
    ).state;
    // green_u02 (normal cast) stays; green_u03 (Soul deploy) did NOT fire its ETB AND went to deck + shuffled!
    expect(state.players[0].battlefield.some((u) => u.cardId === 'green_u02')).toBe(true);
    expect(state.players[0].battlefield.some((u) => u.instanceId === soulTargetId)).toBe(false);
    expect(state.players[0].soulZone.length).toBe(soulCountBefore - 1); // -1 deployed, NO +1 ETB!
    expect(state.players[0].deck.length).toBe(deckIdsBeforeSoulDeploy.length + 1);
    expect(state.players[0].deck.some((c) => c.instanceId === soulTargetId)).toBe(true);
    expect(state.players[0].deck[state.players[0].deck.length - 1].instanceId).not.toBe(soulTargetId);
    expect(state.players[0].deck.map((c) => c.instanceId)).not.toEqual([
      ...deckIdsBeforeSoulDeploy,
      soulTargetId,
    ]);
    expect(
      state.logs.some(
        (l) => l.text.includes('翠玉の種まき人') && l.text.includes('山札の下に送りシャッフルした')
      )
    ).toBe(true);

    // 3. Play blue_u12 via OF (5+ cards played this turn) -> CHEATED -> sent to deck bottom & shuffled!
    state.cardsPlayedThisTurn = 5;
    const ofHandId = state.players[0].hand.find((c) => c.cardId === 'blue_u12')!.instanceId;
    const deckIdsBeforeOf = state.players[0].deck.map((c) => c.instanceId);
    state = applyAction(
      state,
      {
        type: 'PLAY_CARD',
        playerId: 0,
        handInstanceId: ofHandId,
        useOverflow: true,
      },
      () => 0.5
    ).state;
    expect(state.players[0].battlefield.some((u) => u.cardId === 'blue_u12')).toBe(false);
    expect(state.players[0].deck.length).toBe(deckIdsBeforeOf.length + 1);
    expect(state.players[0].deck.some((c) => c.instanceId === ofHandId)).toBe(true);
    expect(state.players[0].deck[state.players[0].deck.length - 1].instanceId).not.toBe(ofHandId);
    expect(state.players[0].deck.map((c) => c.instanceId)).not.toEqual([
      ...deckIdsBeforeOf,
      ofHandId,
    ]);
    expect(
      state.logs.some(
        (l) => l.text.includes('星詠みの大賢者') && l.text.includes('山札の下に送りシャッフルした')
      )
    ).toBe(true);
  });

  it('enforces White spell-tax meta (静寂の修道女) increasing opponent spell cost by +1', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['blue_s01', 'red_u01', ...makeDeckOf('blue_s01', 38)],
      player1Deck: makeDeckOf('white_u07'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['blue_u01', 'blue_u01', 'red_u01']);

    // Without white_u07: blue_s01 costs 0
    expect(getEffectivePlayCost(state, 0, CARD_MAP['blue_s01'])).toBe(0);

    // Place white_u07 (taxEnemySpellCost +1) on P1's battlefield
    state.players[1].battlefield.push({
      instanceId: 'p1_tax',
      cardId: 'white_u07',
      owner: 1,
      tapped: false,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 0,
      turnPowerMod: 0,
      grantedKeywords: [],
    });

    // Opponent's spell now costs 1 (0 + 1), while unit cost is unaffected!
    expect(getEffectivePlayCost(state, 0, CARD_MAP['blue_s01'])).toBe(1);
    expect(getEffectivePlayCost(state, 0, CARD_MAP['red_u01'])).toBe(1);
  });

  it('resolves new White/Pink/Green removal effects (deck-bottom, max-ally KO, soul-power KO) and guards legacy saved profiles', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['white_s03', 'pink_u09', 'green_s03', ...makeDeckOf('red_u01', 37)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['white_u01', 'white_u01', 'pink_u01', 'pink_u01', 'pink_u01', 'green_u01', 'green_u01']);
    state.memory = 5;

    // Give P1 3 units: 1 tapped Power 7, 1 untapped Power 6, 1 untapped Power 10 (total soul = 6 -> soul*2 = 12)
    state.players[1].battlefield.push(
      {
        instanceId: 'e_tapped',
        cardId: 'red_u02', // Power 7
        owner: 1,
        tapped: true,
        skipNextUntap: false,
        summoningSick: false,
        powerMod: 0,
        turnPowerMod: 0,
        grantedKeywords: [],
      },
      {
        instanceId: 'e_p6',
        cardId: 'white_u04', // Power 6
        owner: 1,
        tapped: false,
        skipNextUntap: false,
        summoningSick: false,
        powerMod: 0,
        turnPowerMod: 0,
        grantedKeywords: [],
      },
      {
        instanceId: 'e_p10',
        cardId: 'red_u03', // Power 10
        owner: 1,
        tapped: false,
        skipNextUntap: false,
        summoningSick: false,
        powerMod: 0,
        turnPowerMod: 0,
        grantedKeywords: [],
      }
    );

    // 1. White removal white_s03: sends tapped enemy unit to bottom of owner's deck!
    const whiteS03 = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: whiteS03 }).state;
    expect(state.pendingPrompt?.type).toBe('selectUnit');
    if (state.pendingPrompt?.type === 'selectUnit') {
      expect(state.pendingPrompt.candidateUnitIds).toEqual(['e_tapped']);
    }
    state = applyAction(state, { type: 'RESPOND_SELECT_UNIT', playerId: 0, unitId: 'e_tapped' }).state;
    expect(state.players[1].battlefield.some((u) => u.instanceId === 'e_tapped')).toBe(false);
    expect(state.players[1].deck[state.players[1].deck.length - 1].instanceId).toBe('e_tapped');

    // 2. Pink removal pink_u09 (Power 5, Soul Pink 3): destroys enemy unit with power <= max ally power (5 -> hits e_p6 Power 4, not e_p10 Power 12)
    state.memory = 5;
    const pinkU09 = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: pinkU09 }).state;
    expect(state.pendingPrompt?.type).toBe('selectUnit');
    if (state.pendingPrompt?.type === 'selectUnit') {
      expect(state.pendingPrompt.candidateUnitIds).toEqual(['e_p6']);
    }
    state = applyAction(state, { type: 'RESPOND_SELECT_UNIT', playerId: 0, unitId: 'e_p6' }).state;
    expect(state.players[1].battlefield.some((u) => u.instanceId === 'e_p6')).toBe(false);
    expect(state.players[1].graveyard.some((c) => c.instanceId === 'e_p6')).toBe(true);

    // 3. Green removal green_s03: destroys enemy unit with power <= totalSoul * 2 (6 * 2 = 12 -> hits e_p10!)
    state.memory = 5;
    const greenS03 = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: greenS03 }).state;
    expect(state.pendingPrompt?.type).toBe('selectUnit');
    if (state.pendingPrompt?.type === 'selectUnit') {
      expect(state.pendingPrompt.candidateUnitIds).toEqual(['e_p10']);
    }
    state = applyAction(state, { type: 'RESPOND_SELECT_UNIT', playerId: 0, unitId: 'e_p10' }).state;
    expect(state.players[1].battlefield.length).toBe(0);

    // 4. Save compatibility: loadProfile safely handles Node (no localStorage) without crashing
    const profile = loadProfile();
    expect(profile.decks.length).toBeGreaterThan(0);
    expect(validateDeck(profile.decks[0].cards).valid).toBe(true);
  });

  it('resolves インフェルノ・サモン (mass deploy up to 7-unit Battle Zone limit WITHOUT triggering ETBs)', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['black_s05', ...makeDeckOf('black_u01', 39)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);

    // Put 5 Black cards into Soul Zone and 7 black_u01 (ETB mill 2!) units into Graveyard
    for (let i = 0; i < 5; i++) {
      state.players[0].soulZone.push(state.players[0].deck.shift()!);
    }
    const graveUnits: string[] = [];
    for (let i = 0; i < 7; i++) {
      const c = state.players[0].deck.shift()!;
      state.players[0].graveyard.push(c);
      graveUnits.push(c.instanceId);
    }

    const deckBeforeInferno = state.players[0].deck.length;
    const infernoId = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: infernoId }).state;
    expect(state.pendingPrompt?.type).toBe('selectGraveCard');
    if (state.pendingPrompt?.type === 'selectGraveCard') {
      expect(state.pendingPrompt.maxSelect).toBe(7);
    }

    state = applyAction(state, {
      type: 'RESPOND_SELECT_GRAVE',
      playerId: 0,
      instanceIds: graveUnits,
    }).state;
    expect(state.players[0].battlefield.length).toBe(7);
    // CRITICAL RULING: 「バトル場に出す」 suppresses black_u01's mill-2 ETB! Deck count is unchanged!
    expect(state.players[0].deck.length).toBe(deckBeforeInferno);
    // Only black_s05 itself is in the graveyard (0 cards milled!)
    expect(state.players[0].graveyard.length).toBe(1);
    expect(state.players[0].graveyard[0].cardId).toBe('black_s05');
  });

  it('enforces updated Green & Blue card mechanics: 森羅の門番 (Green-only Soul deploy), 緑林の獣使い (Power 5), 大樹の捕縛 (Cost 2), 蒼穹の秘術師 (cheat-cast Blue spell)', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['green_u09', 'green_u06', 'green_s05', 'blue_u11', 'blue_s02', ...makeDeckOf('green_u01', 35)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    // Soul: 4 green cards (including green_u07 Cost 3 Green, leaving 3 green Soul after deploy!) + 1 non-green Cost 3 unit (red_u03) + 2 blue cards
    addSoulCards(state, 0, [
      'green_u07',
      'red_u03',
      'green_u01',
      'green_u01',
      'green_u01',
      'blue_u01',
      'blue_u01',
    ]);
    state.memory = 5;

    const soulGreen3Id = state.players[0].soulZone[0].instanceId; // green_u07 (Cost 3 Green)
    const soulRed3Id = state.players[0].soulZone[1].instanceId; // red_u03 (Cost 3 Red — NOT eligible for 森羅の門番!)

    // 1. Play 森羅の門番 (green_u09) -> ONLY Green Cost <= 3 units in Soul are eligible (NOT red_u03!)
    const gatekeeperId = state.players[0].hand.find((c) => c.cardId === 'green_u09')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: gatekeeperId }).state;
    expect(state.pendingPrompt?.type).toBe('selectSoulCard');
    if (state.pendingPrompt?.type === 'selectSoulCard') {
      expect(state.pendingPrompt.candidateInstanceIds).toContain(soulGreen3Id);
      expect(state.pendingPrompt.candidateInstanceIds).not.toContain(soulRed3Id);
    }
    state = applyAction(state, { type: 'RESPOND_SELECT_SOUL', playerId: 0, instanceId: soulGreen3Id }).state;
    expect(state.players[0].battlefield.some((u) => u.cardId === 'green_u07')).toBe(true);

    // 2. Play 緑林の獣使い (green_u06) -> verify Power is 7!
    state.memory = 5;
    const beastTamerId = state.players[0].hand.find((c) => c.cardId === 'green_u06')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: beastTamerId }).state;
    if (state.pendingPrompt?.type === 'selectSoulCard') {
      state = applyAction(state, { type: 'RESPOND_SELECT_SOUL', playerId: 0, instanceId: null }).state;
    }
    const beastTamerUnit = state.players[0].battlefield.find((u) => u.cardId === 'green_u06')!;
    expect(getUnitEffectivePower(state, 0, beastTamerUnit)).toBe(7);

    // 3. Play 大樹の捕縛 (green_s05) at Cost 2 (memory 2 -> 0, turn continues!)
    state.players[1].battlefield.push({
      instanceId: 'opp_target_u',
      cardId: 'red_u04',
      owner: 1,
      tapped: false,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 0,
      turnPowerMod: 0,
      grantedKeywords: [],
    });
    state.memory = 2;
    const snareId = state.players[0].hand.find((c) => c.cardId === 'green_s05')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: snareId }).state;
    expect(state.pendingPrompt?.type).toBe('selectUnit');
    state = applyAction(state, { type: 'RESPOND_SELECT_UNIT', playerId: 0, unitId: 'opp_target_u' }).state;
    expect(state.activePlayer).toBe(0);
    expect(state.memory).toBe(0); // Cost 2!
    expect(state.players[1].battlefield.length).toBe(0);
    expect(state.players[1].deck[state.players[1].deck.length - 1].instanceId).toBe('opp_target_u');

    // 4. Play 蒼穹の秘術師 (blue_u11) -> cheat-casts blue_s02 (知恵の閃き, Cost 1 Blue spell, 2 draw) for free!
    state.memory = 5;
    const archmageId = state.players[0].hand.find((c) => c.cardId === 'blue_u11')!.instanceId;
    const drawSpellId = state.players[0].hand.find((c) => c.cardId === 'blue_s02')!.instanceId;
    const deckBeforeCast = state.players[0].deck.length;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: archmageId }).state;
    expect(state.pendingPrompt?.type).toBe('selectHandCard');
    state = applyAction(state, { type: 'RESPOND_SELECT_HAND', playerId: 0, instanceId: drawSpellId }).state;
    expect(state.memory).toBe(1); // Paid 4 for blue_u11, 0 for blue_s02!
    expect(state.players[0].deck.length).toBe(deckBeforeCast - 2);
  });

  it('evaluates Turn-Pass confirmation warnings for attackable units and unspent Soul Charge across all 3 cases and hand-size edge cases', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: makeDeckOf('red_u01'),
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);

    // Case A: No attackable units, Soul Charge NOT yet performed, 5 cards in hand -> Only Soul Charge warning
    const onlySoulEnd = evaluateTurnPassWarning(state, 0, 'endTurn');
    expect(onlySoulEnd).not.toBeNull();
    expect(onlySoulEnd?.hasAttackableUnit).toBe(false);
    expect(onlySoulEnd?.hasUnspentSoulCharge).toBe(true);
    expect(onlySoulEnd?.message).toBe(
      'まだソウルチャージを行っていませんが、相手にターンを渡してもよろしいですか？'
    );

    // Case B: Add ready (non-summoning-sick) unit -> BOTH attackable unit AND unspent Soul Charge!
    state.players[0].battlefield.push({
      instanceId: 'ready_u1',
      cardId: 'red_u01',
      owner: 0,
      tapped: false,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 0,
      turnPowerMod: 0,
      grantedKeywords: [],
    });
    const bothWarn = evaluateTurnPassWarning(state, 0, 'endTurn');
    expect(bothWarn?.hasAttackableUnit).toBe(true);
    expect(bothWarn?.hasUnspentSoulCharge).toBe(true);
    expect(bothWarn?.message).toBe(
      '攻撃可能なユニットが存在し、まだソウルチャージを行っていませんが、相手にターンを渡してもよろしいですか？'
    );

    // Case C: Perform Soul Charge -> Only attackable unit warning!
    state.soulChargedThisTurn = true;
    const onlyAtkWarn = evaluateTurnPassWarning(state, 0, 'endTurn');
    expect(onlyAtkWarn?.hasAttackableUnit).toBe(true);
    expect(onlyAtkWarn?.hasUnspentSoulCharge).toBe(false);
    expect(onlyAtkWarn?.message).toBe(
      '攻撃可能なユニットが存在しますが、相手にターンを渡してもよろしいですか？'
    );

    // Case D: Tap attacker & Soul Charge done -> NO warning!
    state.players[0].battlefield[0].tapped = true;
    expect(evaluateTurnPassWarning(state, 0, 'endTurn')).toBeNull();

    // Case E: Hand size edge case for playCard vs endTurn (1 card in hand, Soul Charge unspent, no attackers)
    state.soulChargedThisTurn = false;
    state.players[0].hand = [state.players[0].hand[0]];
    expect(evaluateTurnPassWarning(state, 0, 'endTurn')?.hasUnspentSoulCharge).toBe(true);
    expect(evaluateTurnPassWarning(state, 0, 'playCard')).toBeNull(); // Playing your only card -> no Soul Charge warning!

    // With 2 cards in hand -> playCard DOES warn about unspent Soul Charge!
    state.players[0].hand.push(state.players[0].deck.shift()!);
    const playCardSoulWarn = evaluateTurnPassWarning(state, 0, 'playCard');
    expect(playCardSoulWarn?.hasUnspentSoulCharge).toBe(true);
    expect(playCardSoulWarn?.message).toBe(
      'まだソウルチャージを行っていませんが、相手にターンを渡してもよろしいですか？'
    );
  });

  it('resolves updated 冥界皇帝ハデス (Cost 5 / Black 5 / Power 10): temporary -4 debuff kills <=4, reverts at end of turn, and revived unit triggers ETB', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['black_u12', ...makeDeckOf('black_u04', 39)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    state.memory = 5;

    const hadesHandId = state.players[0].hand[0].instanceId;

    // 4 Black Soul -> blocked (Hades now requires Black 5!)
    addSoulCards(state, 0, ['black_u01', 'black_u01', 'black_u01', 'black_u01']);
    expect(canPlayCard(state, 0, hadesHandId).ok).toBe(false);

    // 5 Black Soul -> playable!
    addSoulCards(state, 0, ['black_u01']);
    expect(canPlayCard(state, 0, hadesHandId).ok).toBe(true);

    // Put 2 enemy units: Power 3 (killed immediately by -4) and Power 7 (survives at Power 3 this turn, reverts to 7 at end of turn!)
    state.players[1].battlefield.push(
      {
        instanceId: 'enemy_p3',
        cardId: 'blue_u01', // Power 3
        owner: 1,
        tapped: false,
        skipNextUntap: false,
        summoningSick: false,
        powerMod: 0,
        turnPowerMod: 0,
        grantedKeywords: [],
      },
      {
        instanceId: 'enemy_p7',
        cardId: 'blue_u08', // Power 7
        owner: 1,
        tapped: false,
        skipNextUntap: false,
        summoningSick: false,
        powerMod: 0,
        turnPowerMod: 0,
        grantedKeywords: [],
      }
    );

    // Put black_u01 (Cost 1, ETB mill 2) in P0's graveyard
    state.players[0].graveyard.push({
      instanceId: 'grave_skel_hades',
      cardId: 'black_u01',
      owner: 0,
    });
    const deckBefore = state.players[0].deck.length;

    // Play Hades at memory 5 -> drops to 0 (turn continues so we can inspect mid-turn -4!)
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: hadesHandId,
    }).state;

    // Power 3 enemy unit immediately destroyed; Power 7 enemy unit dropped to Power 3 via turnPowerMod = -4!
    expect(state.players[1].battlefield.map((u) => u.instanceId)).toEqual(['enemy_p7']);
    expect(state.players[1].graveyard.some((c) => c.instanceId === 'enemy_p3')).toBe(true);
    expect(state.players[1].battlefield[0].turnPowerMod).toBe(-4);
    expect(state.players[1].battlefield[0].powerMod).toBe(0);
    expect(getUnitEffectivePower(state, 1, state.players[1].battlefield[0])).toBe(3);

    // Hades itself has Power 10!
    const hadesUnit = state.players[0].battlefield.find((u) => u.cardId === 'black_u12')!;
    expect(getUnitEffectivePower(state, 0, hadesUnit)).toBe(10);

    // Revive black_u01 -> its ETB (mill 2) MUST trigger!
    expect(state.pendingPrompt?.type).toBe('selectGraveCard');
    state = applyAction(state, {
      type: 'RESPOND_SELECT_GRAVE',
      playerId: 0,
      instanceIds: ['grave_skel_hades'],
    }).state;
    expect(state.pendingPrompt).toBeNull();
    expect(state.players[0].battlefield.some((u) => u.instanceId === 'grave_skel_hades')).toBe(true);
    expect(state.players[0].deck.length).toBe(deckBefore - 2); // ETB milled 2 cards!
    expect(state.players[0].graveyard.length).toBe(2);

    // End turn -> enemy_p7's temporary -4 debuff clears and Power returns to 7!
    state = applyAction(state, { type: 'END_TURN', playerId: 0 }).state;
    const survivingEnemy = state.players[1].battlefield.find((u) => u.instanceId === 'enemy_p7')!;
    expect(survivingEnemy.turnPowerMod).toBe(0);
    expect(getUnitEffectivePower(state, 1, survivingEnemy)).toBe(7);
  });

  it('evaluates Anti-Cheat Meta pre-play warnings accurately for バトル場に出す, 蘇生, and OF activations', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: makeDeckOf('red_u01'),
      player1Deck: makeDeckOf('white_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);

    // Without opponent anti-cheat meta -> no warnings!
    expect(evaluateAntiCheatMetaWarning(state, 0, CARD_MAP['green_u02'], false)).toBeNull();
    expect(evaluateAntiCheatMetaWarning(state, 0, CARD_MAP['black_u12'], false)).toBeNull();
    expect(evaluateAntiCheatMetaWarning(state, 0, CARD_MAP['blue_u12'], true)).toBeNull();

    // Place 聖律の審判騎士 (white_u05) on opponent's battlefield
    state.players[1].battlefield.push({
      instanceId: 'opp_meta_knight',
      cardId: 'white_u05',
      owner: 1,
      tapped: false,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 0,
      turnPowerMod: 0,
      grantedKeywords: [],
    });

    // 1. 「バトル場に出す」系 -> deploy warning
    for (const id of ['green_u02', 'green_u06', 'green_u09', 'green_u11', 'green_s04', 'pink_u07', 'pink_u10', 'black_s05']) {
      const warn = evaluateAntiCheatMetaWarning(state, 0, CARD_MAP[id], false);
      expect(warn, `Expected deploy meta warning for ${id}`).not.toBeNull();
      expect(warn?.category).toBe('deploy');
      expect(warn?.metaCardName).toBe('聖律の審判騎士');
      expect(warn?.message).toBe('この効果でバトル場に出したカードは山札の下に送られますがよろしいですか？');
    }

    // 2. 「蘇生する」系 -> revive warning
    for (const id of ['black_u06', 'black_u11', 'black_u12', 'black_s01']) {
      const warn = evaluateAntiCheatMetaWarning(state, 0, CARD_MAP[id], false);
      expect(warn, `Expected revive meta warning for ${id}`).not.toBeNull();
      expect(warn?.category).toBe('revive');
      expect(warn?.message).toBe('この効果で蘇生したカードは山札の下に送られますがよろしいですか？');
    }

    // 3. OF発動 -> overflow warning; normal play of blue_u12 -> NO warning!
    const ofWarn = evaluateAntiCheatMetaWarning(state, 0, CARD_MAP['blue_u12'], true);
    expect(ofWarn?.category).toBe('overflow');
    expect(ofWarn?.message).toBe('この効果で登場したカードは山札の下に送られますがよろしいですか？');
    expect(evaluateAntiCheatMetaWarning(state, 0, CARD_MAP['blue_u12'], false)).toBeNull();

    // 4. Non-unit-cheating cards (normal unit, Yggdra discount, Blue spell-cheat) -> NO warning!
    expect(evaluateAntiCheatMetaWarning(state, 0, CARD_MAP['red_u01'], false)).toBeNull();
    expect(evaluateAntiCheatMetaWarning(state, 0, CARD_MAP['green_u12'], false)).toBeNull();
    expect(evaluateAntiCheatMetaWarning(state, 0, CARD_MAP['blue_u11'], false)).toBeNull();

    // 5. Also works when meta is on opponent's fieldZone (秩序の聖結界 white_f03)
    state.players[1].battlefield = [];
    state.players[1].fieldZone.push({
      instanceId: 'opp_meta_field',
      cardId: 'white_f03',
      owner: 1,
    });
    const fieldWarn = evaluateAntiCheatMetaWarning(state, 0, CARD_MAP['pink_u10'], false);
    expect(fieldWarn?.metaCardName).toBe('秩序の聖結界');
    expect(fieldWarn?.message).toBe('この効果でバトル場に出したカードは山札の下に送られますがよろしいですか？');
  });

  it('resolves new Green trump unit 世界樹の創世獣ユグドラ (Base Cost 10 / Green 5 / Power 20) dynamic Soul cost reduction', () => {
    const trumpDef = CARD_MAP['green_u12'];
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['green_u12', 'green_u12', ...makeDeckOf('green_u01', 38)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    state.memory = 0;

    const handTrumpId = state.players[0].hand[0].instanceId;

    // 0 Soul -> effective cost 10 (not playable at memory 0, and missing Green 5)
    expect(getEffectivePlayCost(state, 0, trumpDef)).toBe(10);
    expect(canPlayCard(state, 0, handTrumpId).ok).toBe(false);

    // 5 Green Soul -> effective cost is 5 (playable at energy 0 -> lands on -5!)
    addSoulCards(state, 0, ['green_u01', 'green_u01', 'green_u01', 'green_u01', 'green_u01']);
    expect(getTotalSoulCount(state.players[0])).toBe(5);
    expect(getEffectivePlayCost(state, 0, trumpDef)).toBe(5);
    expect(canPlayCard(state, 0, handTrumpId).ok).toBe(true);

    // 5 Green + 2 Red = 7 valid Total Soul -> effective cost is 3!
    addSoulCards(state, 0, ['red_u01', 'red_u01']);
    expect(getTotalSoulCount(state.players[0])).toBe(7);
    expect(getEffectivePlayCost(state, 0, trumpDef)).toBe(3);

    // Play at memory 0 with effective cost 3 -> memory becomes -3 -> auto ends turn -> P1 starts at memory +3
    const playAt3 = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: handTrumpId,
    });
    expect(playAt3.error).toBeUndefined();
    expect(playAt3.state.activePlayer).toBe(1);
    expect(playAt3.state.memory).toBe(3);
    expect(playAt3.state.players[0].battlefield.length).toBe(1);
    expect(getUnitEffectivePower(playAt3.state, 0, playAt3.state.players[0].battlefield[0])).toBe(20);

    // Test 10+ total Soul -> effective cost clamps to 0 (playable at memory 0 without ending turn!)
    addSoulCards(state, 0, ['blue_u01', 'pink_u01', 'white_u01', 'black_u01']); // 11 total valid Soul
    expect(getTotalSoulCount(state.players[0])).toBe(11);
    expect(getEffectivePlayCost(state, 0, trumpDef)).toBe(0);
    const playAt0 = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: handTrumpId,
    });
    expect(playAt0.error).toBeUndefined();
    expect(playAt0.state.activePlayer).toBe(0); // Turn continues!
    expect(playAt0.state.memory).toBe(0);
    expect(playAt0.state.players[0].battlefield[0].cardId).toBe('green_u12');

    // CPU also plays discounted green_u12 accurately!
    const cpuAction = chooseCpuAction(state, 0);
    expect(cpuAction).not.toBeNull();
    expect(cpuAction?.type === 'PLAY_CARD' || cpuAction?.type === 'SOUL_CHARGE').toBe(true);
  });

  it('populates cardId on Battle Log entries and resolves card mentions via parseLogTextWithCards', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['red_u01', 'red_u02', ...makeDeckOf('red_u01', 38)],
      player1Deck: ['blue_u01', ...makeDeckOf('blue_u01', 39)],
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);

    // Soul charge -> log carries cardId
    const scCard = state.players[0].hand[1];
    state = applyAction(state, {
      type: 'SOUL_CHARGE',
      playerId: 0,
      handInstanceId: scCard.instanceId,
    }).state;
    const scLog = state.logs[state.logs.length - 1];
    expect(scLog.cardId).toBe(scCard.cardId);

    // Play unit -> play log carries cardId
    const playCard = state.players[0].hand[0];
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: playCard.instanceId,
    }).state;
    const playLog = state.logs.find((l) => l.kind === 'play');
    expect(playLog).toBeDefined();
    expect(playLog?.cardId).toBe('red_u01');

    // Multi-card battle log mention parsing
    const segments = parseLogTextWithCards(
      '⚔️ バトル発生！「紅蓮の徒弟」(P:5) VS 「世界樹の創世獣ユグドラ」(P:20)'
    );
    const matchedCards = segments.filter((s) => s.card).map((s) => s.card!.id);
    expect(matchedCards).toEqual(['red_u01', 'green_u12']);
  });

  it('renders Blocker shield emblem and soft yellow aura overlay on both innate and passive-granted Blocker cards', () => {
    // 1. Innate blocker card (white_u01) renders shield overlay & yellow aura
    const innateHtml = renderToStaticMarkup(
      React.createElement(CardView, { card: CARD_MAP['white_u01'] })
    );
    expect(innateHtml).toContain('is-blocker');
    expect(innateHtml).toContain('blocker-aura-layer');
    expect(innateHtml).toContain('blocker-shield-overlay');
    expect(innateHtml).toContain('blocker-shield-emblem');

    // 2. Non-blocker card (red_u01) without passive does NOT render blocker overlay
    const normalHtml = renderToStaticMarkup(
      React.createElement(CardView, { card: CARD_MAP['red_u01'] })
    );
    expect(normalHtml).not.toContain('is-blocker');
    expect(normalHtml).not.toContain('blocker-shield-overlay');

    // 3. Battlefield unit granted Blocker by passive field (white_f02) renders shield overlay via effectiveKeywords
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['red_u01', ...makeDeckOf('white_u01', 39)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    state.players[0].battlefield.push({
      instanceId: 'u_red_1',
      cardId: 'red_u01',
      owner: 0,
      tapped: false,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 0,
      turnPowerMod: 0,
      grantedKeywords: [],
    });
    state.players[0].fieldZone.push({
      instanceId: 'f_white_02',
      cardId: 'white_f02',
      owner: 0,
    });

    const grantedUnit = state.players[0].battlefield[0];
    const effKw = getUnitKeywords(state, 0, grantedUnit);
    expect(effKw).toContain('ブロッカー');

    const grantedHtml = renderToStaticMarkup(
      React.createElement(CardView, {
        card: CARD_MAP['red_u01'],
        unit: grantedUnit,
        effectivePower: getUnitEffectivePower(state, 0, grantedUnit),
        effectiveKeywords: effKw,
        size: 'compact',
      })
    );
    expect(grantedHtml).toContain('is-blocker');
    expect(grantedHtml).toContain('blocker-aura-layer');
    expect(grantedHtml).toContain('blocker-shield-overlay');
    expect(grantedHtml).toContain('blocker-shield-emblem');
  });

  it('renders minimal pulsing red lightning overlay for 速攻 (innate & Carmen-granted in BattleBoard) and circular magic-circle overlay for オーバーフロー', () => {
    // 1. Innate 速攻 card (red_u06) renders red lightning overlay
    const hasteHtml = renderToStaticMarkup(
      React.createElement(CardView, { card: CARD_MAP['red_u06'] })
    );
    expect(hasteHtml).toContain('is-haste');
    expect(hasteHtml).toContain('data-haste="true"');
    expect(hasteHtml).toContain('haste-aura-layer');
    expect(hasteHtml).toContain('haste-lightning-overlay');
    expect(hasteHtml).toContain('haste-lightning-emblem');
    expect(hasteHtml).not.toContain('overflow-circle-overlay');

    // 2. Innate オーバーフロー card (blue_u12) renders circular magic-circle overlay
    const overflowHtml = renderToStaticMarkup(
      React.createElement(CardView, { card: CARD_MAP['blue_u12'] })
    );
    expect(overflowHtml).toContain('is-overflow');
    expect(overflowHtml).toContain('data-overflow="true"');
    expect(overflowHtml).toContain('overflow-aura-layer');
    expect(overflowHtml).toContain('overflow-circle-overlay');
    expect(overflowHtml).toContain('overflow-circle-emblem');
    expect(overflowHtml).not.toContain('haste-lightning-overlay');

    // 3. Normal card (red_u01) renders neither haste nor overflow overlay
    const plainHtml = renderToStaticMarkup(
      React.createElement(CardView, { card: CARD_MAP['red_u01'] })
    );
    expect(plainHtml).not.toContain('haste-lightning-overlay');
    expect(plainHtml).not.toContain('overflow-circle-overlay');

    // 4. Multi-keyword card (Blocker + granted 速攻) layers cleanly with has-multi-keyword-overlay
    const multiHtml = renderToStaticMarkup(
      React.createElement(CardView, {
        card: CARD_MAP['black_u02'],
        effectiveKeywords: ['ブロッカー', '速攻'],
      })
    );
    expect(multiHtml).toContain('is-blocker');
    expect(multiHtml).toContain('is-haste');
    expect(multiHtml).toContain('has-multi-keyword-overlay');
    expect(multiHtml).toContain('blocker-shield-emblem');
    expect(multiHtml).toContain('haste-lightning-emblem');

    // 5. BattleBoard SSR renders dynamic 速攻 red lightning overlay when granted by 瞬姫カルメン (pink_u12)
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['black_u02', 'pink_u12', ...makeDeckOf('pink_u01', 38)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['black_u01', 'pink_u01', 'pink_u01', 'pink_u01', 'pink_u01', 'pink_u01']);
    state.memory = 5;

    // Summon black_u02 (Blocker, no innate haste)
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: state.players[0].hand[0].instanceId,
    }).state;

    // Before Carmen: BattleBoard should NOT render haste-lightning-overlay on battlefield
    const boardBeforeCarmen = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state,
        viewerId: 0,
        mode: 'cpu',
        onAction: () => {},
        onExit: () => {},
      })
    );
    expect(boardBeforeCarmen).toContain('blocker-shield-emblem');
    expect(boardBeforeCarmen).not.toContain('haste-lightning-emblem');

    // Play 瞬姫カルメン (pink_u12) -> grants 速攻 to both black_u02 and pink_u12!
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: state.players[0].hand[0].instanceId,
    }).state;

    const boardAfterCarmen = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state,
        viewerId: 0,
        mode: 'cpu',
        onAction: () => {},
        onExit: () => {},
      })
    );
    expect(boardAfterCarmen).toContain('is-haste');
    expect(boardAfterCarmen).toContain('haste-lightning-overlay');
    expect(boardAfterCarmen).toContain('haste-lightning-emblem');
    expect(boardAfterCarmen).toContain('has-multi-keyword-overlay');
  });

  it('renders DeckBuilder cleanly in both catalog mode and visual deck card overview mode (デッキ一覧を確認)', () => {
    const profile = loadProfile();

    // 1. Default catalog mode shows prominent deck overview toggle buttons
    const catalogHtml = renderToStaticMarkup(
      React.createElement(DeckBuilder, {
        profile,
        onUpdateProfile: () => {},
      })
    );
    expect(catalogHtml).toContain('デッキ一覧を見る (40/40)');
    expect(catalogHtml).toContain('デッキ一覧を確認 (40/40)');

    // 2. Visual Deck Card Overview mode shows card grid, quantity badges, type breakdown, color chips, cost curve, and quick +/- controls
    const overviewHtml = renderToStaticMarkup(
      React.createElement(DeckBuilder, {
        profile,
        onUpdateProfile: () => {},
        initialView: 'overview',
      })
    );
    expect(overviewHtml).toContain('デッキ一覧を確認');
    expect(overviewHtml).toContain('deck-overview-grid');
    expect(overviewHtml).toContain('deck-qty-badge');
    expect(overviewHtml).toContain('×4');
    expect(overviewHtml).toContain('ユニット');
    expect(overviewHtml).toContain('スペル');
    expect(overviewHtml).toContain('フィールド');
    expect(overviewHtml).toContain('コストカーブ');
    expect(overviewHtml).toContain('カラー構成');
    expect(overviewHtml).toContain('カードカタログに戻る');
    expect(overviewHtml).toContain('deck-overview-qty-btn');
  });

  it('guards Web Audio soundEngine safely in Node/Vitest environment (3-mode lobby/battle/tower BGM priority, UI clicks & mute sync)', () => {
    expect(() => {
      soundEngine.playSe('select');
      soundEngine.playSe('uiClick');
      soundEngine.playSe('uiTab');
      soundEngine.playSe('uiCancel');
      soundEngine.playSe('playOverflow');
      soundEngine.playSe('turnChange');
      soundEngine.playSe('turnChangeMine');
      soundEngine.playSe('turnChangeOpp');

      // Track switching across all 3 tracks: none -> lobby -> battle -> tower (highest priority) -> lobby -> none
      expect(soundEngine.getCurrentBgmTrack()).toBe('none');
      soundEngine.startLobbyBgm();
      expect(soundEngine.getCurrentBgmTrack()).toBe('lobby');
      soundEngine.startBattleBgm();
      expect(soundEngine.getCurrentBgmTrack()).toBe('battle');
      soundEngine.startBattleBgm('tower');
      expect(soundEngine.getCurrentBgmTrack()).toBe('tower');
      soundEngine.stopBattleBgm();
      expect(soundEngine.getCurrentBgmTrack()).toBe('lobby');

      // Direct tower helpers & priority over battle/lobby
      soundEngine.startBattleBgm('battle');
      expect(soundEngine.getCurrentBgmTrack()).toBe('battle');
      soundEngine.startTowerBgm();
      expect(soundEngine.getCurrentBgmTrack()).toBe('tower');
      soundEngine.stopTowerBgm();
      expect(soundEngine.getCurrentBgmTrack()).toBe('battle');
      soundEngine.stopBattleBgm();
      expect(soundEngine.getCurrentBgmTrack()).toBe('lobby');
      soundEngine.stopLobbyBgm();
      expect(soundEngine.getCurrentBgmTrack()).toBe('none');

      // Delegated UI click suppression when a dedicated SE just fired
      soundEngine.playSe('packOpen');
      expect(soundEngine.playUiClickIfQuiet('uiClick', 60)).toBe(false);
      expect(soundEngine.playUiClickIfQuiet('uiTab', 0)).toBe(true);

      // Mute sync across lobby / battle / tower
      soundEngine.startLobbyBgm();
      soundEngine.startBattleBgm('tower');
      soundEngine.toggleBgmMute();
      expect(soundEngine.getSettings().bgmMuted).toBe(true);
      soundEngine.toggleBgmMute();
      expect(soundEngine.getSettings().bgmMuted).toBe(false);
      expect(soundEngine.getCurrentBgmTrack()).toBe('tower');
      soundEngine.stopBattleBgm();
      expect(soundEngine.getCurrentBgmTrack()).toBe('lobby');
      soundEngine.stopLobbyBgm();

      soundEngine.toggleSeMute();
      expect(soundEngine.getSettings().seMuted).toBe(true);
      expect(soundEngine.playUiClickIfQuiet('uiClick', 0)).toBe(false);
      soundEngine.toggleSeMute();
      expect(soundEngine.getSettings().seMuted).toBe(false);
    }).not.toThrow();
  });

  it('enforces updated 秩序の聖結界 (white_f03: White 3, no +1 power aura), 聖律の審判騎士 (white_u05), and 屍肉あさりのグール (black_u04: Black 2, base Power 1)', () => {
    // 1. Verify exact card definitions & updated texts
    expect(CARD_MAP['white_u05']).toMatchObject({
      name: '聖律の審判騎士',
      type: 'unit',
      cost: 2,
      power: 3,
      soulReq: { white: 1 },
      keywords: ['ブロッカー'],
      passives: [{ type: 'antiCheatSummonToDeckBottom' }],
      text: 'ブロッカー。パッシブ：相手がコストを支払わずにユニットをバトル場に出したとき、そのユニットを持ち主の山札の下に送り、シャッフルする（登場時効果がある場合は解決後）。',
    });
    expect(CARD_MAP['white_f03']).toMatchObject({
      name: '秩序の聖結界',
      type: 'field',
      cost: 3,
      soulReq: { white: 3 },
      passives: [{ type: 'antiCheatSummonToDeckBottom' }],
      text: 'パッシブ：相手がコストを支払わずにユニットをバトル場に出したとき、そのユニットを持ち主の山札の下に送り、シャッフルする（登場時効果がある場合は解決後）。',
    });
    expect(CARD_MAP['black_u04']).toMatchObject({
      name: '屍肉あさりのグール',
      type: 'unit',
      cost: 2,
      power: 1,
      soulReq: { black: 2 },
      passives: [{ type: 'graveyardPowerBonus', perCard: 1, target: 'self' }],
      text: 'パッシブ：自分の墓地のカード1枚につき、このユニットのパワーを+1する。',
    });

    // 2. Verify white_f03 requires White Soul 3 (blocked at White 2, playable at White 3) & does NOT grant +1 power to friendly White units
    let whiteState = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['white_f03', 'white_u05', ...makeDeckOf('white_u01', 38)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    whiteState = finishBothMulligans(whiteState);
    whiteState.memory = 5;
    addSoulCards(whiteState, 0, ['white_u01', 'white_u01']); // Only White 2

    const f03Id = whiteState.players[0].hand[0].instanceId;
    const u05Id = whiteState.players[0].hand[1].instanceId;
    expect(canPlayCard(whiteState, 0, f03Id).ok).toBe(false);

    // Add 3rd White Soul -> white_f03 is now playable!
    addSoulCards(whiteState, 0, ['white_u01']);
    expect(canPlayCard(whiteState, 0, f03Id).ok).toBe(true);
    whiteState = applyAction(whiteState, { type: 'PLAY_CARD', playerId: 0, handInstanceId: f03Id }).state;
    whiteState.memory = 5;
    whiteState = applyAction(whiteState, { type: 'PLAY_CARD', playerId: 0, handInstanceId: u05Id }).state;

    expect(whiteState.players[0].fieldZone.some((f) => f.cardId === 'white_f03')).toBe(true);
    const knightUnit = whiteState.players[0].battlefield.find((u) => u.cardId === 'white_u05')!;
    // Base power 3 with NO +1 aura from white_f03
    expect(getUnitEffectivePower(whiteState, 0, knightUnit)).toBe(3);

    // 3. Verify black_u04 requires Black Soul 2 (blocked at Black 1, playable at Black 2), base Power 1, +1 per graveyard card
    let blackState = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['black_u04', ...makeDeckOf('black_u01', 39)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    blackState = finishBothMulligans(blackState);
    blackState.memory = 5;
    addSoulCards(blackState, 0, ['black_u01']); // Only Black 1

    const ghoulHandId = blackState.players[0].hand[0].instanceId;
    expect(canPlayCard(blackState, 0, ghoulHandId).ok).toBe(false);

    // Add 2nd Black Soul -> black_u04 is now playable!
    addSoulCards(blackState, 0, ['black_u01']);
    expect(canPlayCard(blackState, 0, ghoulHandId).ok).toBe(true);
    blackState = applyAction(blackState, { type: 'PLAY_CARD', playerId: 0, handInstanceId: ghoulHandId }).state;

    const ghoulUnit = blackState.players[0].battlefield.find((u) => u.cardId === 'black_u04')!;
    // 0 cards in graveyard -> base Power 1
    expect(blackState.players[0].graveyard.length).toBe(0);
    expect(getUnitEffectivePower(blackState, 0, ghoulUnit)).toBe(1);

    // 3 cards in graveyard -> Power 1 + 3 = 4
    blackState.players[0].graveyard.push(
      { instanceId: 'g1', cardId: 'black_u01', owner: 0 },
      { instanceId: 'g2', cardId: 'black_u01', owner: 0 },
      { instanceId: 'g3', cardId: 'black_u01', owner: 0 }
    );
    expect(getUnitEffectivePower(blackState, 0, ghoulUnit)).toBe(4);
  });

  it('resolves buffed green_s04 (自然の召喚陣: soul summon + 1 deck-to-soul keeping soul count), green_f02 (+3 aura), and nerfed white_u06 (P5, Blocker +1 aura)', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['green_s04', 'green_f02', ...makeDeckOf('green_u03', 38)],
      player1Deck: ['white_u06', 'white_u04', ...makeDeckOf('white_u01', 38)],
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['green_u07', 'green_u01']); // 2 Green Soul
    addSoulCards(state, 1, ['white_u01', 'white_u01']);
    state.memory = 5;

    const soulCountBefore = state.players[0].soulZone.length;
    const deckBefore = state.players[0].deck.length;
    const soulTargetId = state.players[0].soulZone[0].instanceId; // green_u07 (Cost 3 Green)

    // Play green_s04 (自然の召喚陣) -> summons green_u07 from Soul, then adds top 1 deck card to Soul!
    const summonCircleId = state.players[0].hand.find((c) => c.cardId === 'green_s04')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: summonCircleId }).state;
    expect(state.pendingPrompt?.type).toBe('selectSoulCard');
    state = applyAction(state, { type: 'RESPOND_SELECT_SOUL', playerId: 0, instanceId: soulTargetId }).state;

    expect(state.pendingPrompt).toBeNull();
    expect(state.players[0].battlefield.some((u) => u.cardId === 'green_u07')).toBe(true);
    expect(state.players[0].soulZone.length).toBe(soulCountBefore); // Net soul count preserved!
    expect(state.players[0].deck.length).toBe(deckBefore - 1); // Top 1 card moved from deck to soul!

    // Play green_f02 (精霊の聖域) -> adds +1 soul from deck AND grants +3 power aura to green allies
    state.memory = 5;
    const sanctuaryId = state.players[0].hand.find((c) => c.cardId === 'green_f02')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: sanctuaryId }).state;
    const treant = state.players[0].battlefield.find((u) => u.cardId === 'green_u07')!;
    // green_u07 base P5 + 3 soul (+3) + green_f02 (+3) = 11!
    expect(state.players[0].soulZone.length).toBe(3);
    expect(getUnitEffectivePower(state, 0, treant)).toBe(11);

    // End turn -> P1 plays white_u06 (P5, Blocker +1 aura) and white_u04 (P4, Blocker)
    state = applyAction(state, { type: 'END_TURN', playerId: 0 }).state;
    state.memory = 5;
    const paladinId = state.players[1].hand.find((c) => c.cardId === 'white_u06')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 1, handInstanceId: paladinId }).state;
    state.memory = 5;
    const shieldKnightId = state.players[1].hand.find((c) => c.cardId === 'white_u04')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 1, handInstanceId: shieldKnightId }).state;

    const paladin = state.players[1].battlefield.find((u) => u.cardId === 'white_u06')!;
    const shieldKnight = state.players[1].battlefield.find((u) => u.cardId === 'white_u04')!;
    expect(getUnitEffectivePower(state, 1, paladin)).toBe(6); // base 5 + 1 Blocker aura
    expect(getUnitEffectivePower(state, 1, shieldKnight)).toBe(5); // base 4 + 1 Blocker aura
  });

  it('resolves buffed Green cards: green_f03 (万色共鳴の祭壇), green_f01 (豊穣の霊樹林), and green_u07 (ソウル・トレント Blocker)', () => {
    // 1. Verify exact card definitions & texts
    expect(CARD_MAP['green_f03']).toMatchObject({
      id: 'green_f03',
      name: '万色共鳴の祭壇',
      color: 'green',
      type: 'field',
      cost: 3,
      soulReq: { green: 3 },
      effects: [{ type: 'soulChargeFromDeck', amount: 2 }],
      passives: [
        { type: 'startOfTurnSoulFromDeck', amount: 1 },
        { type: 'soulPowerBonus', perCard: 1, target: 'allAllies', targetColorFilter: 'green' },
      ],
      text: '登場時：山札の上から2枚を自分のソウルに置く。パッシブ：自分のターン開始時、山札の上から1枚を自分のソウルに置く。自分のソウル1枚につき、自分の緑ユニット全てのパワーを+1する。',
    });
    expect(CARD_MAP['green_f01']).toMatchObject({
      id: 'green_f01',
      name: '豊穣の霊樹林',
      color: 'green',
      type: 'field',
      cost: 2,
      soulReq: { green: 1 },
      effects: [{ type: 'soulChargeFromDeck', amount: 1 }],
      passives: [{ type: 'startOfTurnSoulFromDeck', amount: 1 }],
      text: '登場時：山札の上から1枚を自分のソウルに置く。パッシブ：自分のターン開始時、山札の上から1枚を自分のソウルに置く。',
    });
    expect(CARD_MAP['green_u07']).toMatchObject({
      id: 'green_u07',
      name: 'ソウル・トレント',
      color: 'green',
      type: 'unit',
      cost: 3,
      power: 5,
      soulReq: { green: 3 },
      keywords: ['ブロッカー'],
      passives: [{ type: 'soulPowerBonus', perCard: 1, target: 'self' }],
      text: 'ブロッカー。パッシブ：自分のソウル1枚につき、このユニットのパワーを+1する。',
    });

    // 2. Test green_f01 (requires Green 1, immediately adds +1 Soul from deck on enter)
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['green_f01', 'green_f03', 'green_u07', 'green_u03', 'red_u01', ...makeDeckOf('green_u01', 35)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['green_u01']); // Only 1 Green Soul!
    state.memory = 5;

    const f01Id = state.players[0].hand.find((c) => c.cardId === 'green_f01')!.instanceId;
    const f03Id = state.players[0].hand.find((c) => c.cardId === 'green_f03')!.instanceId;
    expect(canPlayCard(state, 0, f01Id).ok).toBe(true); // Green 1 is enough!
    expect(canPlayCard(state, 0, f03Id).ok).toBe(false); // Needs Green 3!

    const deckBeforeF01 = state.players[0].deck.length;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: f01Id }).state;
    expect(state.players[0].fieldZone.some((f) => f.cardId === 'green_f01')).toBe(true);
    expect(state.players[0].soulZone.length).toBe(2); // 1 + 1 on enter!
    expect(state.players[0].deck.length).toBe(deckBeforeF01 - 1);

    // Still only 2 Green Soul -> green_f03 and green_u07 (both Green 3) still blocked
    expect(canPlayCard(state, 0, f03Id).ok).toBe(false);
    const u07Id = state.players[0].hand.find((c) => c.cardId === 'green_u07')!.instanceId;
    expect(canPlayCard(state, 0, u07Id).ok).toBe(false);

    // 3. Summon green_u07 (ソウル・トレント) and a non-green unit (red_u01)
    addSoulCards(state, 0, ['red_u01', 'green_u01']); // Now 3 Green + 1 Red = 4 Total Valid Soul!
    state.memory = 5;
    expect(canPlayCard(state, 0, u07Id).ok).toBe(true);
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: u07Id }).state;
    state.memory = 5;
    const redUnitId = state.players[0].hand.find((c) => c.cardId === 'red_u01')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: redUnitId }).state;
    state.memory = 5;
    const greenU03Id = state.players[0].hand.find((c) => c.cardId === 'green_u03')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: greenU03Id }).state;
    // green_u03 ETB adds +1 Soul from deck -> now 5 Total Valid Soul!
    expect(getTotalSoulCount(state.players[0])).toBe(5);

    const treantBefore = state.players[0].battlefield.find((u) => u.cardId === 'green_u07')!;
    const greenBefore = state.players[0].battlefield.find((u) => u.cardId === 'green_u03')!;
    const redBefore = state.players[0].battlefield.find((u) => u.cardId === 'red_u01')!;
    expect(getUnitKeywords(state, 0, treantBefore)).toContain('ブロッカー');
    expect(getUnitEffectivePower(state, 0, treantBefore)).toBe(5 + 5); // base 5 + 5 soul
    expect(getUnitEffectivePower(state, 0, greenBefore)).toBe(4); // base 4
    expect(getUnitEffectivePower(state, 0, redBefore)).toBe(5); // base 5

    // 4. Play green_f03 (万色共鳴の祭壇) -> adds 2 cards from deck to Soul (5 -> 7) and buffs all friendly Green units by +totalValidSoul!
    state.memory = 5;
    // Verify AI proactively prioritizes playing green_f03 when affordable!
    const aiCheckState = JSON.parse(JSON.stringify(state)) as GameState;
    aiCheckState.soulChargedThisTurn = true;
    aiCheckState.players[0].hand = [
      { instanceId: 'ai_u06', cardId: 'green_u06', owner: 0 },
      aiCheckState.players[0].hand.find((c) => c.cardId === 'green_f03')!,
    ];
    expect(chooseCpuAction(aiCheckState, 0)).toEqual({
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: f03Id,
    });

    const deckBeforeF03 = state.players[0].deck.length;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: f03Id }).state;
    expect(state.players[0].deck.length).toBe(deckBeforeF03 - 2);
    expect(getTotalSoulCount(state.players[0])).toBe(7);

    const treantAfter = state.players[0].battlefield.find((u) => u.cardId === 'green_u07')!;
    const greenAfter = state.players[0].battlefield.find((u) => u.cardId === 'green_u03')!;
    const redAfter = state.players[0].battlefield.find((u) => u.cardId === 'red_u01')!;
    // green_u07: base 5 + self soulPowerBonus (+7) + green_f03 soulPowerBonus (+7) = 19!
    expect(getUnitEffectivePower(state, 0, treantAfter)).toBe(19);
    // green_u03: base 4 + green_f03 soulPowerBonus (+7) = 11!
    expect(getUnitEffectivePower(state, 0, greenAfter)).toBe(11);
    // red_u01 (non-green ally): unaffected by green_f03 -> stays 5!
    expect(getUnitEffectivePower(state, 0, redAfter)).toBe(5);

    // 5. Turn cycle: P0 ends turn -> P1 attacks with a ready unit -> P0 can block with green_u07 (ブロッカー)!
    state = applyAction(state, { type: 'END_TURN', playerId: 0 }).state;
    state.players[1].battlefield.push({
      instanceId: 'p1_atk',
      cardId: 'red_u03', // Power 12
      owner: 1,
      tapped: false,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 0,
      turnPowerMod: 0,
      grantedKeywords: [],
    });
    state = applyAction(state, {
      type: 'ATTACK',
      playerId: 1,
      attackerInstanceId: 'p1_atk',
      target: { kind: 'player' },
    }).state;
    expect(state.pendingPrompt?.type).toBe('blocker');
    if (state.pendingPrompt?.type === 'blocker') {
      expect(state.pendingPrompt.blockerCandidateIds).toContain(treantAfter.instanceId);
    }
    state = applyAction(state, {
      type: 'RESPOND_BLOCKER',
      playerId: 0,
      blockerUnitId: treantAfter.instanceId,
    }).state;
    // Treant (P19) destroys Red P12 attacker and P0 takes 0 damage!
    expect(state.players[0].life).toBe(40);
    expect(state.players[1].battlefield.length).toBe(0);
    expect(state.players[0].battlefield.some((u) => u.instanceId === treantAfter.instanceId)).toBe(true);

    // 6. P1 ends turn -> P0's turn start triggers BOTH green_f01 (+1) and green_f03 (+1) startOfTurnSoulFromDeck (Soul 7 -> 9)!
    state = applyAction(state, { type: 'END_TURN', playerId: 1 }).state;
    expect(state.activePlayer).toBe(0);
    expect(getTotalSoulCount(state.players[0])).toBe(9);
    expect(
      getUnitEffectivePower(
        state,
        0,
        state.players[0].battlefield.find((u) => u.cardId === 'green_u03')!
      )
    ).toBe(4 + 9);
    expect(
      getUnitEffectivePower(
        state,
        0,
        state.players[0].battlefield.find((u) => u.cardId === 'green_u07')!
      )
    ).toBe(5 + 9 + 9);
  });

  it('resolves buffed Red red_f03 (覇者の戦場): Red 4, ETB KO <=8 (or clean enter if none), +4 all allies, passive 速攻 to Red allies with Haste overlay', () => {
    // 1. Verify exact card definition & text
    expect(CARD_MAP['red_f03']).toMatchObject({
      id: 'red_f03',
      name: '覇者の戦場',
      color: 'red',
      type: 'field',
      cost: 4,
      soulReq: { red: 4 },
      effects: [{ type: 'destroyUnitWithPowerAtMost', maxPower: 8, target: 'enemy', optional: true }],
      passives: [
        { type: 'allyPowerAura', amount: 4 },
        { type: 'grantKeywordToAllies', keyword: '速攻', colorFilter: 'red' },
      ],
      text: '登場時：パワー8以下の相手ユニット1体を破壊する。パッシブ：自分のユニット全てのパワーを+4し、自分の赤ユニット全てに速攻を付与する。',
    });

    // 2. Test Red 4 requirement, ETB KO <=8, +4 aura, and passive 速攻 on freshly summoned Red units (red_u05 & red_u01)
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['red_f03', 'red_u05', 'red_u01', 'blue_u01', 'red_f03', ...makeDeckOf('red_u01', 35)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    state.memory = 5;

    const firstFieldId = state.players[0].hand[0].instanceId;

    // Blocked at Red 3!
    addSoulCards(state, 0, ['red_u01', 'red_u01', 'red_u01']);
    expect(canPlayCard(state, 0, firstFieldId).ok).toBe(false);

    // Playable at Red 4 (plus give 3 more Red Soul + 1 Blue Soul for red_u05 & blue_u01 tests)
    addSoulCards(state, 0, ['red_u01', 'red_u01', 'red_u01', 'red_u01', 'blue_u01']);
    expect(canPlayCard(state, 0, firstFieldId).ok).toBe(true);

    // Put 2 enemy units: Power 8 (red_u02 — eligible!) and Power 12 (red_u03 — NOT eligible!)
    state.players[1].battlefield.push(
      {
        instanceId: 'opp_p8',
        cardId: 'red_u02',
        owner: 1,
        tapped: false,
        skipNextUntap: false,
        summoningSick: false,
        powerMod: 0,
        turnPowerMod: 0,
        grantedKeywords: [],
      },
      {
        instanceId: 'opp_p12',
        cardId: 'red_u03',
        owner: 1,
        tapped: false,
        skipNextUntap: false,
        summoningSick: false,
        powerMod: 0,
        turnPowerMod: 0,
        grantedKeywords: [],
      }
    );

    // Verify AI proactively prioritizes red_f03 over a vanilla unit and auto-picks opp_p8!
    const aiState = JSON.parse(JSON.stringify(state)) as GameState;
    aiState.soulChargedThisTurn = true;
    aiState.players[0].hand = [
      { instanceId: 'ai_u04', cardId: 'red_u04', owner: 0 },
      aiState.players[0].hand.find((c) => c.instanceId === firstFieldId)!,
    ];
    expect(chooseCpuAction(aiState, 0)).toEqual({
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: firstFieldId,
    });

    // Play red_f03 -> selectUnit prompt contains ONLY opp_p8!
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: firstFieldId }).state;
    expect(state.pendingPrompt?.type).toBe('selectUnit');
    if (state.pendingPrompt?.type === 'selectUnit') {
      expect(state.pendingPrompt.candidateUnitIds).toEqual(['opp_p8']);
    }

    // AI auto-picks opp_p8 cleanly
    expect(chooseCpuAction(state, 0)).toEqual({
      type: 'RESPOND_SELECT_UNIT',
      playerId: 0,
      unitId: 'opp_p8',
    });

    state = applyAction(state, {
      type: 'RESPOND_SELECT_UNIT',
      playerId: 0,
      unitId: 'opp_p8',
    }).state;
    expect(state.pendingPrompt).toBeNull();
    expect(state.players[1].battlefield.map((u) => u.instanceId)).toEqual(['opp_p12']);
    expect(state.players[1].graveyard.some((c) => c.instanceId === 'opp_p8')).toBe(true);

    // 3. Play freshly summoned Red units (剣豪スカーレット red_u05 & 紅蓮の徒弟 red_u01) AND a Blue unit (blue_u01)
    state.memory = 5;
    const scarletHandId = state.players[0].hand.find((c) => c.cardId === 'red_u05')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: scarletHandId }).state;

    state.memory = 5;
    const apprenticeHandId = state.players[0].hand.find((c) => c.cardId === 'red_u01')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: apprenticeHandId }).state;

    state.memory = 5;
    const blueHandId = state.players[0].hand.find((c) => c.cardId === 'blue_u01')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: blueHandId }).state;

    const scarletUnit = state.players[0].battlefield.find((u) => u.cardId === 'red_u05')!;
    const apprenticeUnit = state.players[0].battlefield.find((u) => u.cardId === 'red_u01')!;
    const blueUnit = state.players[0].battlefield.find((u) => u.cardId === 'blue_u01')!;

    // All friendly units get +4 power!
    expect(getUnitEffectivePower(state, 0, scarletUnit)).toBe(34); // 30 + 4
    expect(getUnitEffectivePower(state, 0, apprenticeUnit)).toBe(9); // 5 + 4
    expect(getUnitEffectivePower(state, 0, blueUnit)).toBe(7); // 3 + 4

    // Friendly Red units gain 速攻 and can attack immediately, while non-Red unit does NOT gain 速攻!
    expect(getUnitKeywords(state, 0, scarletUnit)).toContain('速攻');
    expect(getUnitKeywords(state, 0, apprenticeUnit)).toContain('速攻');
    expect(getUnitKeywords(state, 0, blueUnit)).not.toContain('速攻');
    expect(canUnitAttack(state, 0, scarletUnit)).toBe(true);
    expect(canUnitAttack(state, 0, apprenticeUnit)).toBe(true);
    expect(canUnitAttack(state, 0, blueUnit)).toBe(false);

    // BattleBoard SSR renders the red lightning Haste overlay on passively hasted Red units!
    const boardHtml = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state,
        viewerId: 0,
        mode: 'cpu',
        onAction: () => {},
        onExit: () => {},
      })
    );
    expect(boardHtml).toContain('is-haste');
    expect(boardHtml).toContain('haste-lightning-overlay');
    expect(boardHtml).toContain('haste-lightning-emblem');

    // Freshly summoned 剣豪スカーレット attacks immediately for 34 damage! (Life 40 -> 6)
    state = applyAction(state, {
      type: 'ATTACK',
      playerId: 0,
      attackerInstanceId: scarletUnit.instanceId,
      target: { kind: 'player' },
    }).state;
    expect(state.players[1].life).toBe(6);

    // 4. Play a second red_f03 when NO enemy unit has power <= 8 (only opp_p12 remains) -> enters cleanly with no prompt!
    state.memory = 5;
    const secondFieldId = state.players[0].hand.find((c) => c.cardId === 'red_f03')!.instanceId;
    const secondRes = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: secondFieldId,
    });
    expect(secondRes.error).toBeUndefined();
    expect(secondRes.state.pendingPrompt).toBeNull();
    expect(secondRes.state.players[0].fieldZone.filter((f) => f.cardId === 'red_f03').length).toBe(2);
    // Double red_f03 stacks +4 + +4 = +8 power on apprenticeUnit (5 + 8 = 13)!
    const stackedApprentice = secondRes.state.players[0].battlefield.find(
      (u) => u.cardId === 'red_u01'
    )!;
    expect(getUnitEffectivePower(secondRes.state, 0, stackedApprentice)).toBe(13);
  });

  it('verifies blue_f01 draws 1 on enter and blue_f03 grants +2 power aura to Blue units', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['blue_f01', 'blue_f03', 'blue_u05', 'red_u01', 'blue_u01', ...makeDeckOf('blue_u01', 35)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['blue_u01', 'blue_u01', 'blue_u01', 'red_u01']);
    state.memory = 10;

    // 1. Play blue_f01 (蒼き魔導図書館) -> draws 1 immediately on enter (hand stays 5, deck -1)
    const handBeforeF01 = state.players[0].hand.length;
    const deckBeforeF01 = state.players[0].deck.length;
    const f01Id = state.players[0].hand.find((c) => c.cardId === 'blue_f01')!.instanceId;
    const f01Res = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: f01Id });
    expect(f01Res.error).toBeUndefined();
    state = f01Res.state;
    expect(state.players[0].fieldZone.some((f) => f.cardId === 'blue_f01')).toBe(true);
    expect(state.players[0].hand.length).toBe(handBeforeF01); // -1 played + 1 drawn on enter
    expect(state.players[0].deck.length).toBe(deckBeforeF01 - 1);

    // 2. Play blue_u05 (Power 3) and red_u01 (Power 5) before blue_f03
    const blueUnitId = state.players[0].hand.find((c) => c.cardId === 'blue_u05')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: blueUnitId }).state;
    const redUnitId = state.players[0].hand.find((c) => c.cardId === 'red_u01')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: redUnitId }).state;

    const blueUnitBefore = state.players[0].battlefield.find((u) => u.cardId === 'blue_u05')!;
    const redUnitBefore = state.players[0].battlefield.find((u) => u.cardId === 'red_u01')!;
    expect(getUnitEffectivePower(state, 0, blueUnitBefore)).toBe(3);
    expect(getUnitEffectivePower(state, 0, redUnitBefore)).toBe(5);

    // 3. Play blue_f03 (星辰の天文台) -> draws 1 on enter and buffs allied Blue units by +2 (not Red)
    state.memory = 6;
    const handBeforeF03 = state.players[0].hand.length;
    const f03Id = state.players[0].hand.find((c) => c.cardId === 'blue_f03')!.instanceId;
    const f03Res = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: f03Id });
    expect(f03Res.error).toBeUndefined();
    state = f03Res.state;
    expect(state.players[0].fieldZone.some((f) => f.cardId === 'blue_f03')).toBe(true);
    expect(state.players[0].hand.length).toBe(handBeforeF03); // -1 played + 1 drawn on enter

    const blueUnitAfter = state.players[0].battlefield.find((u) => u.cardId === 'blue_u05')!;
    const redUnitAfter = state.players[0].battlefield.find((u) => u.cardId === 'red_u01')!;
    expect(getUnitEffectivePower(state, 0, blueUnitAfter)).toBe(5); // 3 + 2 aura
    expect(getUnitEffectivePower(state, 0, redUnitAfter)).toBe(5); // non-Blue unaffected

    // 4. End P0 turn & P1 turn -> at start of P0's next turn, blue_f01 passive draws +1 extra (total +2 draw)
    const handBeforePass = state.players[0].hand.length;
    state = applyAction(state, { type: 'END_TURN', playerId: 0 }).state;
    state = applyAction(state, { type: 'END_TURN', playerId: 1 }).state;
    expect(state.activePlayer).toBe(0);
    expect(state.players[0].hand.length).toBe(handBeforePass + 2); // 1 normal draw + 1 blue_f01 passive
  });

  it('verifies adjusted Blue & Pink runtime behavior (blue_s02 soul 2, pink_s02 +2 buff & draw, pink_f03 soul 4 with no onEnter and +2 aura/+1 onSummon)', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['blue_s02', 'pink_u03', 'pink_s02', 'pink_f03', 'pink_u04', ...makeDeckOf('pink_u03', 35)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    state.memory = 10;

    // 1. blue_s02 requires 2 Blue Soul (blocked at 1, allowed at 2)
    addSoulCards(state, 0, ['blue_u01']);
    const blueS02Id = state.players[0].hand.find((c) => c.cardId === 'blue_s02')!.instanceId;
    expect(canPlayCard(state, 0, blueS02Id).ok).toBe(false);
    addSoulCards(state, 0, ['blue_u01']);
    expect(canPlayCard(state, 0, blueS02Id).ok).toBe(true);

    // 2. Play pink_u03 (base Power 1, Soul Pink 1) and buff it with pink_s02 (+2 permanent + 1 draw)
    addSoulCards(state, 0, ['pink_u01']);
    const pinkU03Id = state.players[0].hand.find((c) => c.cardId === 'pink_u03')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: pinkU03Id }).state;
    const cheerleader = state.players[0].battlefield.find((u) => u.cardId === 'pink_u03')!;
    expect(getUnitEffectivePower(state, 0, cheerleader)).toBe(1);

    const deckBeforeS02 = state.players[0].deck.length;
    const pinkS02Id = state.players[0].hand.find((c) => c.cardId === 'pink_s02')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: pinkS02Id }).state;
    expect(state.pendingPrompt?.type).toBe('selectUnit');
    state = applyAction(state, { type: 'RESPOND_SELECT_UNIT', playerId: 0, unitId: cheerleader.instanceId }).state;
    expect(state.players[0].deck.length).toBe(deckBeforeS02 - 1);
    const cheerleaderBuffed = state.players[0].battlefield.find((u) => u.instanceId === cheerleader.instanceId)!;
    expect(cheerleaderBuffed.powerMod).toBe(2);
    expect(getUnitEffectivePower(state, 0, cheerleaderBuffed)).toBe(3); // 1 base + 2 permanent

    // 3. pink_f03 requires 4 Pink Soul (blocked at 3, allowed at 4); no onEnter buff; +2 aura to existing, +1 onSummon to newly summoned
    addSoulCards(state, 0, ['pink_u01', 'pink_u01']); // total 3 Pink soul
    const pinkF03Id = state.players[0].hand.find((c) => c.cardId === 'pink_f03')!.instanceId;
    expect(canPlayCard(state, 0, pinkF03Id).ok).toBe(false);
    addSoulCards(state, 0, ['pink_u01']); // total 4 Pink soul
    expect(canPlayCard(state, 0, pinkF03Id).ok).toBe(true);

    state.memory = 10;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: pinkF03Id }).state;
    const cheerleaderAfterF03 = state.players[0].battlefield.find((u) => u.instanceId === cheerleader.instanceId)!;
    // No onEnter +2 buff -> powerMod remains 2; +2 passive aura -> effective power = 1 + 2 (mod) + 2 (aura) = 5
    expect(cheerleaderAfterF03.powerMod).toBe(2);
    expect(getUnitEffectivePower(state, 0, cheerleaderAfterF03)).toBe(5);

    // Summon pink_u04 (base Power 3, onEnter +1 to all allies):
    // receives +1 from pink_f03 onSummonBuff, +1 from its own onEnter buffAllUnits -> powerMod = 2
    // plus +2 aura from pink_f03 and +1 aura from pink_u03 -> effective power = 3 + 2 + 2 + 1 = 8
    const pinkU04Id = state.players[0].hand.find((c) => c.cardId === 'pink_u04')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: pinkU04Id }).state;
    const accompanist = state.players[0].battlefield.find((u) => u.cardId === 'pink_u04')!;
    expect(accompanist.powerMod).toBe(2); // +1 onSummonBuff (pink_f03) + 1 buffAllUnits (pink_u04)
    expect(getUnitEffectivePower(state, 0, accompanist)).toBe(8);
  });

  it('supports long-press hand card zoom (~380ms) with click suppression, 10px move cancel, and BattleBoard hints', () => {
    expect(LONG_PRESS_DELAY_MS).toBeGreaterThanOrEqual(350);
    expect(LONG_PRESS_DELAY_MS).toBeLessThanOrEqual(400);
    expect(LONG_PRESS_MOVE_THRESHOLD_PX).toBe(10);

    // Deterministic timer harness
    let nextId = 1;
    const timers = new Map<number, { fn: () => void; ms: number }>();
    const setTimer = (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { fn, ms });
      return id as unknown as ReturnType<typeof setTimeout>;
    };
    const clearTimer = (id: ReturnType<typeof setTimeout>) => {
      timers.delete(id as unknown as number);
    };
    const flushDelay = (targetMs: number) => {
      for (const [id, entry] of [...timers.entries()]) {
        if (entry.ms === targetMs) {
          timers.delete(id);
          entry.fn();
        }
      }
    };

    let longPressCount = 0;
    const ctrl = createLongPressController({
      onLongPress: () => {
        longPressCount += 1;
      },
      setTimer,
      clearTimer,
    });

    // 1. Short tap/click: release before timer fires -> no long press, click NOT suppressed
    ctrl.onPointerDown({ pointerId: 1, pointerType: 'touch', button: 0, clientX: 100, clientY: 100 });
    expect(timers.size).toBe(1);
    ctrl.onPointerEnd({ pointerId: 1 });
    expect(timers.size).toBe(0);
    expect(longPressCount).toBe(0);
    expect(ctrl.consumeSuppressedClick()).toBe(false);

    // 2. Long press (with <10px touch jitter): fires onLongPress & suppresses the trailing click
    ctrl.onPointerDown({ pointerId: 2, pointerType: 'touch', button: 0, clientX: 100, clientY: 100 });
    ctrl.onPointerMove({ pointerId: 2, clientX: 106, clientY: 106 }); // ~8.5px < 10px
    expect(timers.size).toBe(1);
    flushDelay(LONG_PRESS_DELAY_MS);
    expect(longPressCount).toBe(1);
    ctrl.onPointerEnd({ pointerId: 2 });
    expect(ctrl.consumeSuppressedClick()).toBe(true); // Trailing click suppressed!
    expect(ctrl.consumeSuppressedClick()).toBe(false); // One-shot suppression consumed!

    // 3. Long press followed by NO click on card (pointerup on modal) -> next fresh short press still works!
    ctrl.onPointerDown({ pointerId: 3, pointerType: 'mouse', button: 0, clientX: 50, clientY: 50 });
    flushDelay(LONG_PRESS_DELAY_MS);
    expect(longPressCount).toBe(2);
    // Fresh click sequence starts cleanly
    ctrl.onPointerDown({ pointerId: 4, pointerType: 'mouse', button: 0, clientX: 50, clientY: 50 });
    ctrl.onPointerEnd({ pointerId: 4 });
    expect(ctrl.consumeSuppressedClick()).toBe(false);

    // 4. Pointer move >= 10px cancels timer
    ctrl.onPointerDown({ pointerId: 5, pointerType: 'touch', button: 0, clientX: 100, clientY: 100 });
    ctrl.onPointerMove({ pointerId: 5, clientX: 108, clientY: 106 }); // exact 10px (64 + 36 = 100)
    expect(timers.size).toBe(0);
    flushDelay(LONG_PRESS_DELAY_MS);
    expect(longPressCount).toBe(2);

    // 5. Non-primary mouse button (right click) ignored
    ctrl.onPointerDown({ pointerId: 6, pointerType: 'mouse', button: 2, clientX: 100, clientY: 100 });
    expect(timers.size).toBe(0);
    ctrl.dispose();

    // 6. SSR verification: BattleBoard renders long-press hints & long-pressable hand cards in both Mulligan and Main phases
    const mulliganState = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: makeDeckOf('red_u01'),
      player1Deck: makeDeckOf('blue_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    const mulliganHtml = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state: mulliganState,
        viewerId: 0,
        mode: 'cpu',
        onAction: () => {},
        onExit: () => {},
      })
    );
    expect(mulliganHtml).toContain('長押しで拡大');
    expect(mulliganHtml).toContain('long-pressable');

    const mainState = finishBothMulligans(mulliganState);
    const mainHtml = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state: mainState,
        viewerId: 0,
        mode: 'cpu',
        onAction: () => {},
        onExit: () => {},
      })
    );
    expect(mainHtml).toContain('長押しで拡大');
    expect(mainHtml).toContain('hand-tray-zoom-hint');
    expect(mainHtml).toContain('long-pressable');
  });

  it('renders AAA DCG BattleBoard tabletop UI (CardBack, opponent face-down hand, 3D deck stacks, soul/graveyard piles & right-flank turn-end)', () => {
    // 1. Standalone CardBack renders ornate SVG crest cleanly
    const cardBackHtml = renderToStaticMarkup(
      React.createElement(CardBack, { size: 'normal', tone: 'player' })
    );
    expect(cardBackHtml).toContain('data-card-back="true"');
    expect(cardBackHtml).toContain('card-back-svg');
    expect(cardBackHtml).toContain('card-back-tone-player');

    // 2. Full BattleBoard SSR with populated Soul Zone, Graveyard, low deck warning, and opponent hand
    let state = createInitialGameState({
      player0Name: 'ユウキ',
      player1Name: 'ライバル',
      player0Deck: makeDeckOf('red_u01', 40),
      player1Deck: makeDeckOf('blue_u01', 40),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['red_u01', 'red_u01', 'blue_u01']);
    addSoulCards(state, 1, ['blue_u01']);
    state.players[0].graveyard.push({
      instanceId: 'grave_top_me',
      cardId: 'red_u05', // 剣豪スカーレット (Power 30)
      owner: 0,
    });
    // Trim player 0 deck to 4 cards (low-deck warning <=5) and player 1 deck to 0 (empty deck frame)
    state.players[0].deck = state.players[0].deck.slice(0, 4);
    state.players[1].deck = [];

    const html = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state,
        viewerId: 0,
        mode: 'cpu',
        bgmTrack: 'tower',
        onAction: () => {},
        onExit: () => {},
      })
    );

    // Opponent hand tray renders face-down CardBacks matching oppHandCount (5) + numeric pill
    expect(html).toContain('data-zone="opp-hand"');
    expect(html).toContain('相手手札 5枚');
    const oppHandCardBackMatches = html.match(/data-card-back-size="opp-hand"/g) ?? [];
    expect(oppHandCardBackMatches.length).toBe(state.players[1].hand.length);

    // Physical Deck stacks for both sides: low-deck glow for P0 (4 cards) & empty dashed frame for P1 (0 cards)
    expect(html).toContain('data-zone="deck"');
    expect(html).toContain('山札 4');
    expect(html).toContain('is-low-deck');
    expect(html).toContain('山札 0');
    expect(html).toContain('deck-empty');

    // Graveyard pile shows top card face-up mini preview (剣豪スカーレット)
    expect(html).toContain('data-zone="graveyard"');
    expect(html).toContain('grave-top-card');
    expect(html).toContain('剣豪スカーレット');
    expect(html).toContain('墓地 1');

    // Soul Zone piles show physical stack + total soul + prominent color-coded pips
    expect(html).toContain('data-zone="soul"');
    expect(html).toContain('ソウル 3');
    expect(html).toContain('piles-soul-breakdown');
    expect(html).toContain('soul-pile-core');

    // Classic right-flank DCG Turn-End button & upgraded player hand slots
    expect(html).toContain('dcg-end-turn-btn');
    expect(html).toContain('YOUR TURN');
    expect(html).toContain('ターン終了');
    expect(html).toContain('hand-card-slot');
  });

  it('completes full simulated CPU vs CPU games cleanly on both CPU_OPPONENTS and TOWER_OPPONENTS', () => {
    const matchups: Array<[number, number]> = [
      [0, 1], // Red vs Blue
      [2, 3], // Green vs Pink
      [4, 5], // White vs Black
      [0, 4], // Red vs White
      [1, 5], // Blue vs Black
      [2, 0], // Green vs Red
    ];

    for (const roster of [CPU_OPPONENTS, TOWER_OPPONENTS]) {
      for (const [idxA, idxB] of matchups) {
        let state = createInitialGameState({
          player0Name: roster[idxA].name,
          player1Name: roster[idxB].name,
          player0Deck: roster[idxA].deck,
          player1Deck: roster[idxB].deck,
          firstPlayer: 0,
        });

        let steps = 0;
        while (state.phase !== 'gameover' && steps < 900) {
          steps++;
          let actor: 0 | 1;
          if (state.phase === 'mulligan') {
            actor = !state.players[0].mulliganDone ? 0 : 1;
          } else if (state.pendingPrompt !== null) {
            actor = state.pendingPrompt.playerId;
          } else {
            actor = state.activePlayer;
          }
          const action = chooseCpuAction(state, actor);
          expect(action, `AI returned null at step ${steps}`).not.toBeNull();
          const res = applyAction(state, action!);
          expect(res.error, `AI illegal move at step ${steps}: ${res.error}`).toBeUndefined();
          state = res.state;
        }

        expect(state.phase).toBe('gameover');
        expect(state.winner === 0 || state.winner === 1).toBe(true);
      }
    }
  });
});
