import { describe, expect, it } from 'vitest';
import { chooseCpuAction } from '../shared/ai';
import {
  ALL_CARDS,
  CARD_MAP,
  CPU_OPPONENTS,
  parseLogTextWithCards,
  PREBUILT_DECKS,
} from '../shared/cards';
import {
  applyAction,
  canPlayCard,
  canPlayCardViaOverflow,
  createInitialGameState,
  getEffectivePlayCost,
  getEffectiveSoulReq,
  getSoulCounts,
  getTotalSoulCount,
  getUnitEffectivePower,
  validateDeck,
} from '../shared/engine';
import { BASE_COLORS, GameState } from '../shared/types';
import { soundEngine } from '../src/audio/sound';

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
  it('contains exactly 121 cards: 20 per each of 6 classes + 1 Colorless Final Flash', () => {
    expect(ALL_CARDS.length).toBe(121);
    const ids = new Set(ALL_CARDS.map((c) => c.id));
    expect(ids.size).toBe(121);

    for (const color of BASE_COLORS) {
      const count = ALL_CARDS.filter((c) => c.color === color).length;
      expect(count, `Expected 20 cards for ${color}`).toBe(20);
    }
    const colorlessCards = ALL_CARDS.filter((c) => c.color === 'rainbow');
    expect(colorlessCards.length).toBe(1);
    expect(colorlessCards[0].name).toBe('ファイナルフラッシュ');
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
      'destroyUnitWithPowerAtMost',
      'untapUnit',
      'tapEnemyUnit',
      'returnFromGraveToHand',
      'bounceUnit',
      'buffSelfByGraveyard',
      'buffSelfBySoul',
      'debuffByGraveyard',
      'drawBySoul',
      'healPerAlly',
      'damagePerAlly',
      'soulToHand',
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

  it('includes all exact owner-specified cards and updated balance parameters', () => {
    // Cost 0 Spells (including updated Red 0-cost spell: +3 this turn)
    expect(CARD_MAP['red_s01']).toMatchObject({
      cost: 0,
      type: 'spell',
      soulReq: { red: 2 },
      effects: [{ type: 'buffUnit', amount: 3, target: 'ally', duration: 'turn' }],
    });
    expect(CARD_MAP['blue_s01']).toMatchObject({ cost: 0, type: 'spell', soulReq: { blue: 2 } });
    expect(CARD_MAP['green_s01']).toMatchObject({ cost: 0, type: 'spell', soulReq: { green: 3 } });
    expect(CARD_MAP['pink_s01']).toMatchObject({ cost: 0, type: 'spell', soulReq: { pink: 2 } });
    expect(CARD_MAP['white_s01']).toMatchObject({ cost: 0, type: 'spell', soulReq: { white: 2 } });
    expect(CARD_MAP['black_s01']).toMatchObject({ cost: 0, type: 'spell', soulReq: { black: 2 } });

    // Cost 1 Units
    expect(CARD_MAP['red_u01']).toMatchObject({ cost: 1, power: 5, type: 'unit' });
    expect(CARD_MAP['blue_u01']).toMatchObject({ cost: 1, power: 3, type: 'unit' });
    expect(CARD_MAP['green_u01']).toMatchObject({ cost: 1, power: 1, type: 'unit' });
    expect(CARD_MAP['pink_u01']).toMatchObject({ cost: 1, power: 2, type: 'unit' });
    expect(CARD_MAP['white_u01']).toMatchObject({
      cost: 1,
      power: 3,
      type: 'unit',
      keywords: ['ブロッカー'],
    });
    expect(CARD_MAP['black_u01']).toMatchObject({ cost: 1, power: 3, type: 'unit' });

    // Cost 2 Units
    expect(CARD_MAP['red_u02']).toMatchObject({ cost: 2, power: 7, type: 'unit' });
    expect(CARD_MAP['blue_u02']).toMatchObject({ cost: 2, power: 3, type: 'unit' });
    expect(CARD_MAP['green_u02']).toMatchObject({ cost: 2, power: 3, type: 'unit' });
    expect(CARD_MAP['pink_u02']).toMatchObject({ cost: 2, power: 1, type: 'unit' });
    expect(CARD_MAP['white_u02']).toMatchObject({ cost: 2, power: 5, type: 'unit' });
    expect(CARD_MAP['black_u02']).toMatchObject({ cost: 2, power: 3, type: 'unit' });

    // Updated Red Power Adjustments
    expect(CARD_MAP['red_u03']).toMatchObject({ cost: 3, power: 10, type: 'unit' });
    expect(CARD_MAP['red_u04']).toMatchObject({
      name: '覇王の狂戦士',
      cost: 4,
      power: 12,
      type: 'unit',
    });
    expect(CARD_MAP['red_u05']).toMatchObject({
      name: '終焉の破壊神ギガブレイズ',
      cost: 5,
      power: 15,
      type: 'unit',
    });

    // New Blue Cost 5 / Blue Soul 5 / Power 20 OF Unit
    expect(CARD_MAP['blue_u12']).toMatchObject({
      name: '星詠みの大賢者',
      color: 'blue',
      cost: 5,
      power: 20,
      type: 'unit',
      soulReq: { blue: 5 },
      keywords: ['オーバーフロー'],
      overflow: { type: 'cardsPlayedThisTurnAtLeast', count: 5 },
    });

    // New Green Cost 10 / Green Soul 5 / Power 20 Soul-Discount Trump Unit
    expect(CARD_MAP['green_u12']).toMatchObject({
      name: '世界樹の創世獣ユグドラ',
      color: 'green',
      cardClass: 'サモナー',
      cost: 10,
      power: 20,
      type: 'unit',
      soulReq: { green: 5 },
      costReduction: { type: 'perTotalSoul', amount: 1 },
    });

    // Signature Spells
    expect(CARD_MAP['black_s05']).toMatchObject({
      name: 'インフェルノサイン',
      cost: 5,
      type: 'spell',
      soulReq: { black: 5 },
    });
    expect(CARD_MAP['rainbow_s01']).toMatchObject({
      name: 'ファイナルフラッシュ',
      cost: 6,
      type: 'spell',
      soulReq: { red: 1, blue: 1, green: 1, pink: 1, white: 1, black: 1 },
    });
  });

  it('validates all prebuilt decks and all 7 CPU opponent decks as legal 40-card decks', () => {
    expect(CPU_OPPONENTS.length).toBeGreaterThanOrEqual(7);
    for (const preset of PREBUILT_DECKS) {
      expect(validateDeck(preset.cards).valid, preset.name).toBe(true);
    }
    for (const cpu of CPU_OPPONENTS) {
      expect(validateDeck(cpu.deck).valid, cpu.name).toBe(true);
    }
  });
});

describe('Core Rules Engine', () => {
  it('performs Mulligan, starts Turn 1 at Memory 0 with 30 Life and no Turn-1 draw', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: makeDeckOf('red_u01'),
      player1Deck: makeDeckOf('blue_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });

    expect(state.phase).toBe('mulligan');
    expect(state.players[0].life).toBe(30);
    expect(state.players[1].life).toBe(30);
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

  it('enforces Colorless card (ファイナルフラッシュ) adds 0 Soul to all colors when placed in Soul Zone', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['rainbow_s01', 'red_u01', 'rainbow_s01', ...makeDeckOf('red_u01', 37)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);

    // Soul Charge ファイナルフラッシュ (colorless)
    const ffInHand = state.players[0].hand[0].instanceId;
    const scRes = applyAction(state, { type: 'SOUL_CHARGE', playerId: 0, handInstanceId: ffInHand });
    expect(scRes.error).toBeUndefined();
    state = scRes.state;

    // Card is in Soul Zone, hand still drew 1, BUT all 6 Soul counts & total Soul remain 0!
    expect(state.players[0].soulZone.length).toBe(1);
    expect(getTotalSoulCount(state.players[0])).toBe(0);
    const counts = getSoulCounts(state.players[0]);
    for (const col of BASE_COLORS) {
      expect(counts[col]).toBe(0);
    }

    // Because Soul is still 0, red_u01 CANNOT be played!
    const redUnitId = state.players[0].hand[0].instanceId;
    expect(canPlayCard(state, 0, redUnitId).ok).toBe(false);

    // Casting the second ファイナルフラッシュ still requires all 6 colors (R1/B1/G1/P1/W1/K1) + Memory >= 1
    const secondFf = state.players[0].hand[1].instanceId;
    state.memory = 1;
    expect(canPlayCard(state, 0, secondFf).ok).toBe(false);

    addSoulCards(state, 0, ['red_u01', 'blue_u01', 'green_u01', 'pink_u01', 'white_u01', 'black_u01']);
    expect(getTotalSoulCount(state.players[0])).toBe(6);
    expect(canPlayCard(state, 0, secondFf).ok).toBe(true);
    const winRes = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: secondFf });
    expect(winRes.state.phase).toBe('gameover');
    expect(winRes.state.winner).toBe(0);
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

  it('resolves new Blue OF unit 星詠みの大賢者 (Cost 5 / Blue 5 / Power 20): OF blocked at <5 plays, free & ignores Soul at >=5 plays', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: [
        'blue_u12', // 星詠みの大賢者
        'blue_s01', // Cost 0 +1 memory
        'blue_s01',
        'blue_s01',
        'blue_s01',
        'blue_u02', // Cost 2 +2 memory
        ...makeDeckOf('blue_u01', 34),
      ],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    // Give ONLY 2 Blue Soul (NOT enough for Blue 5 normal play!)
    addSoulCards(state, 0, ['blue_u01', 'blue_u01']);
    // Draw 1 extra card so we have 5 playable cards + blue_u12 in hand
    state.players[0].hand.push(state.players[0].deck.shift()!);

    const ofCardId = state.players[0].hand[0].instanceId;
    expect(state.players[0].hand[0].cardId).toBe('blue_u12');

    // Initially cardsPlayedThisTurn is 0 -> neither normal play (Blue 2 < 5) nor OF works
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

    // Play 5th card (blue_u02, Cost 2, +2 memory) -> cardsPlayedThisTurn becomes 5!
    const fifthId = state.players[0].hand.find((c) => c.cardId === 'blue_u02')!.instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: fifthId }).state;
    expect(state.cardsPlayedThisTurn).toBe(5);

    // Drop memory to 0 (and Blue Soul is still only 2, NOT 5!) -> OF MUST succeed at Cost 0 & Soul ignored!
    state.memory = 0;
    expect(canPlayCard(state, 0, ofCardId).ok).toBe(false); // Normal still requires Blue 5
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

  it('enforces 5-0-5 Memory Gauge: auto turn end, Blue +2 memory keeps turn, manual pass sets opponent memory to 2', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['blue_u02', 'red_u03', ...makeDeckOf('red_u01', 38)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['blue_u01', 'red_u01']);

    // Play Blue Cost 2 Unit (ETB +2 memory) at memory 0 -> drops to -2 then +2 back to 0 -> turn CONTINUES!
    const blueU02 = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: blueU02 }).state;
    expect(state.activePlayer).toBe(0);
    expect(state.memory).toBe(0);

    // Play Red Cost 3 Unit at memory 0 -> drops to -3 -> auto ends turn, P1 starts at memory +3 and draws 1!
    const redU03 = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: redU03 }).state;
    expect(state.activePlayer).toBe(1);
    expect(state.memory).toBe(3);
    expect(state.players[1].hand.length).toBe(6);

    // Manual END_TURN (pass) by P1 at memory >= 0 -> P0 starts at memory +2!
    state = applyAction(state, { type: 'END_TURN', playerId: 1 }).state;
    expect(state.activePlayer).toBe(0);
    expect(state.memory).toBe(2);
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
    expect(state.players[1].life).toBe(30);
    expect(state.players[1].battlefield.length).toBe(0);
    expect(state.players[1].graveyard.length).toBe(1);
    expect(state.players[0].battlefield.length).toBe(1);
    expect(state.players[0].battlefield[0].tapped).toBe(true);
  });

  it('enforces 0-Power Destruction Rule (Black Cost 2 -3 kills Power 3 unit to Graveyard)', () => {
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

    // P0 plays blue_u01 (Cost 1, Power 3)
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: state.players[0].hand[0].instanceId,
    }).state;
    expect(state.players[0].battlefield.length).toBe(1);
    const p0UnitId = state.players[0].battlefield[0].instanceId;

    // P1 plays black_u02 (Cost 2, ETB -3 enemy unit) at memory 1 -> triggers selectUnit prompt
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

    // P0's Power 3 unit dropped to 0 -> immediately destroyed to Graveyard!
    expect(state.players[0].battlefield.length).toBe(0);
    expect(state.players[0].graveyard.some((c) => c.instanceId === p0UnitId)).toBe(true);
  });

  it('resolves Pink Cost 2 passive (+1 on summon) and Green Cost 2 cheat-play (bypassing Soul 1)', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['pink_u02', 'green_u02', 'green_u01', ...makeDeckOf('green_u03', 37)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);
    addSoulCards(state, 0, ['pink_u01', 'green_u01']);
    state.memory = 5;

    // Play pink_u02 (Cost 2, Power 1, passive: +1 to summoned units)
    const pinkId = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: pinkId }).state;

    // Play green_u02 (Cost 2, Power 3 -> becomes Power 4 from Pink passive! ETB: cheat-play Cost 1 green)
    const green2Id = state.players[0].hand[0].instanceId;
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 0, handInstanceId: green2Id }).state;
    expect(state.pendingPrompt?.type).toBe('selectHandCard');

    const green1Id = state.players[0].hand[0].instanceId; // green_u01 (Cost 1, Power 1 -> becomes Power 2!)
    state = applyAction(state, {
      type: 'RESPOND_SELECT_HAND',
      playerId: 0,
      instanceId: green1Id,
    }).state;

    // green_u01 triggers optional soulChargeFromHand -> skip it
    expect(state.pendingPrompt?.type).toBe('selectHandCard');
    state = applyAction(state, {
      type: 'RESPOND_SELECT_HAND',
      playerId: 0,
      instanceId: null,
    }).state;

    expect(state.players[0].battlefield.length).toBe(3);
    const g2Unit = state.players[0].battlefield[1];
    const g1Unit = state.players[0].battlefield[2];
    expect(getUnitEffectivePower(state, 0, g2Unit)).toBe(4);
    expect(getUnitEffectivePower(state, 0, g1Unit)).toBe(2);
  });

  it('resolves インフェルノサイン (mass revive up to 7-unit Battle Zone limit)', () => {
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['black_s05', ...makeDeckOf('black_u01', 39)],
      player1Deck: makeDeckOf('red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = finishBothMulligans(state);

    // Put 5 Black cards into Soul Zone and 7 units into Graveyard
    for (let i = 0; i < 5; i++) {
      state.players[0].soulZone.push(state.players[0].deck.shift()!);
    }
    const graveUnits: string[] = [];
    for (let i = 0; i < 7; i++) {
      const c = state.players[0].deck.shift()!;
      state.players[0].graveyard.push(c);
      graveUnits.push(c.instanceId);
    }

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

    // 5 Green Soul -> effective cost is 5 (playable at memory 0 -> lands on -5!)
    addSoulCards(state, 0, ['green_u01', 'green_u01', 'green_u01', 'green_u01', 'green_u01']);
    expect(getTotalSoulCount(state.players[0])).toBe(5);
    expect(getEffectivePlayCost(state, 0, trumpDef)).toBe(5);
    expect(canPlayCard(state, 0, handTrumpId).ok).toBe(true);

    // Colorless cards (ファイナルフラッシュ) in Soul Zone MUST NOT reduce cost!
    addSoulCards(state, 0, ['rainbow_s01', 'rainbow_s01']);
    expect(state.players[0].soulZone.length).toBe(7);
    expect(getTotalSoulCount(state.players[0])).toBe(5);
    expect(getEffectivePlayCost(state, 0, trumpDef)).toBe(5);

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

  it('guards Web Audio soundEngine safely in Node/Vitest environment (including turn-change SFX)', () => {
    expect(() => {
      soundEngine.playSe('select');
      soundEngine.playSe('playOverflow');
      soundEngine.playSe('turnChange');
      soundEngine.playSe('turnChangeMine');
      soundEngine.playSe('turnChangeOpp');
      soundEngine.startBattleBgm();
      soundEngine.toggleBgmMute();
      soundEngine.toggleBgmMute();
      soundEngine.toggleSeMute();
      soundEngine.toggleSeMute();
      soundEngine.stopBattleBgm();
    }).not.toThrow();
  });

  it('completes full simulated CPU vs CPU games cleanly under the new minimum-1-Soul & OF rules', () => {
    const matchups: Array<[number, number]> = [
      [0, 1], // Red vs Blue (with OF unit!)
      [2, 5], // Green vs Black
    ];

    for (const [idxA, idxB] of matchups) {
      let state = createInitialGameState({
        player0Name: CPU_OPPONENTS[idxA].name,
        player1Name: CPU_OPPONENTS[idxB].name,
        player0Deck: CPU_OPPONENTS[idxA].deck,
        player1Deck: CPU_OPPONENTS[idxB].deck,
        firstPlayer: 0,
      });

      let steps = 0;
      while (state.phase !== 'gameover' && steps < 700) {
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
  });
});
