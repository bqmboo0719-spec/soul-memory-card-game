import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ALL_CARDS } from '../shared/cards';
import { applyAction, createInitialGameState, sanitizeStateForPlayer } from '../shared/engine';
import { GameState } from '../shared/types';
import { BattleBoard } from '../src/components/BattleBoard';
import { computeCpuStepDelayMs, detectBattleFeedback } from '../src/components/battleFeedback';
import { MemoryGauge } from '../src/components/MemoryGauge';

const INDEX_CSS = fs.readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf8');

function setupMainPhaseState(p0CardId: string, p1CardId: string, firstPlayer: 0 | 1 = 0): GameState {
  let state = createInitialGameState({
    player0Name: 'ユウキ',
    player1Name: 'CPUライバル',
    player0Deck: Array.from({ length: 40 }, () => p0CardId),
    player1Deck: Array.from({ length: 40 }, () => p1CardId),
    firstPlayer,
    skipShuffle: true,
  });
  state = applyAction(state, { type: 'MULLIGAN', playerId: 0, returnInstanceIds: [] }).state;
  state = applyAction(state, { type: 'MULLIGAN', playerId: 1, returnInstanceIds: [] }).state;
  return state;
}

describe('Battle Feedback Delta Detection (CPU, Tutorial, and Online PvP)', () => {
  const simpleUnit = ALL_CARDS.find((c) => c.type === 'unit' && c.cost <= 2 && c.color === 'red')!;
  const energyGainSpell = ALL_CARDS.find((c) => c.name === '湧き出る力')!;
  const damageSpell = ALL_CARDS.find((c) => c.name === '火炎弾')!;
  const healCard = ALL_CARDS.find(
    (c) => c.effects.some((e) => e.type === 'healLife') && Object.keys(c.soulReq).length <= 1
  )!;

  it('detects soul charge and draw simultaneously on SOUL_CHARGE (and generates opponent toast)', () => {
    const prev = setupMainPhaseState(simpleUnit.id, simpleUnit.id, 1);
    const oppHandCard = prev.players[1].hand[0];
    const next = applyAction(prev, {
      type: 'SOUL_CHARGE',
      playerId: 1,
      handInstanceId: oppHandCard.instanceId,
    }).state;

    // Works on both full GameState and sanitized Online PvP ClientGameState
    for (const [p, n] of [
      [prev, next],
      [sanitizeStateForPlayer(prev, 0), sanitizeStateForPlayer(next, 0)],
    ] as const) {
      const delta = detectBattleFeedback(p, n, 0);
      expect(delta.soulCharges).toEqual([{ side: 'opp', amount: 1 }]);
      expect(delta.draws).toEqual([{ side: 'opp', amount: 1 }]);
      expect(delta.actionToast).not.toBeNull();
      expect(delta.actionToast?.tone).toBe('soul');
      expect(delta.actionToast?.text).toContain('ソウルチャージ');
    }
  });

  it('detects energy gain from card effects (湧き出る力) and synthetic memory deltas', () => {
    const prev = setupMainPhaseState(energyGainSpell.id, simpleUnit.id, 0);
    // Satisfy soul requirement (blue: 3)
    prev.players[0].soulZone.push(
      { instanceId: 's_blue_1', cardId: energyGainSpell.id, owner: 0 },
      { instanceId: 's_blue_2', cardId: energyGainSpell.id, owner: 0 },
      { instanceId: 's_blue_3', cardId: energyGainSpell.id, owner: 0 }
    );
    prev.memory = 1;

    const handCard = prev.players[0].hand[0];
    const res = applyAction(prev, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: handCard.instanceId,
    });
    expect(res.error).toBeUndefined();

    const delta = detectBattleFeedback(prev, res.state, 0);
    expect(delta.energyGain).toEqual({ side: 'me', amount: 1 });
    expect(delta.energyShifted).toBe('me');
    expect(delta.actionToast?.tone).toBe('energy');
    expect(delta.actionToast?.text).toContain('エナジー +1');

    // Synthetic snapshot delta without logs
    const synthNext: GameState = { ...prev, memory: prev.memory + 2 };
    const synthDelta = detectBattleFeedback(prev, synthNext, 0);
    expect(synthDelta.energyGain).toEqual({ side: 'me', amount: 2 });
    expect(synthDelta.energyShifted).toBe('me');
  });

  it('detects life damage (normal and heavy >= 6) from direct attacks and effect damage', () => {
    // 1. Effect damage via 火炎弾
    const prevSpell = setupMainPhaseState(damageSpell.id, simpleUnit.id, 0);
    prevSpell.players[0].soulZone.push(
      { instanceId: 's_red_1', cardId: damageSpell.id, owner: 0 },
      { instanceId: 's_red_2', cardId: damageSpell.id, owner: 0 }
    );
    prevSpell.memory = 3;
    const nextSpell = applyAction(prevSpell, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: prevSpell.players[0].hand[0].instanceId,
    }).state;

    const spellDelta = detectBattleFeedback(prevSpell, nextSpell, 0);
    expect(spellDelta.lifeDamages.length).toBe(1);
    expect(spellDelta.lifeDamages[0].side).toBe('opp');
    expect(spellDelta.lifeDamages[0].amount).toBeGreaterThan(0);
    expect(spellDelta.actionToast?.tone).toBe('damage');

    // 2. Heavy direct attack (>= 6 power)
    const prevAtk = setupMainPhaseState(simpleUnit.id, simpleUnit.id, 0);
    prevAtk.players[0].battlefield.push({
      instanceId: 'heavy_attacker',
      cardId: simpleUnit.id,
      owner: 0,
      tapped: false,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 8,
      turnPowerMod: 0,
      grantedKeywords: [],
    });
    const nextAtk = applyAction(prevAtk, {
      type: 'ATTACK',
      playerId: 0,
      attackerInstanceId: 'heavy_attacker',
      target: { kind: 'player' },
    }).state;

    const atkDelta = detectBattleFeedback(prevAtk, nextAtk, 0);
    expect(atkDelta.hasAttack).toBe(true);
    expect(atkDelta.attackingUnitId).toBe('heavy_attacker');
    expect(atkDelta.lifeDamages).toEqual([
      {
        side: 'opp',
        amount: prevAtk.players[1].life - nextAtk.players[1].life,
        heavy: true,
      },
    ]);
  });

  it('detects life heal and unit destruction cleanly', () => {
    // 1. Life heal
    const prevHeal = setupMainPhaseState(healCard.id, simpleUnit.id, 0);
    prevHeal.players[0].life = 30;
    prevHeal.players[0].soulZone.push(
      { instanceId: 's_w1', cardId: healCard.id, owner: 0 },
      { instanceId: 's_w2', cardId: healCard.id, owner: 0 }
    );
    prevHeal.memory = 4;
    const nextHeal = applyAction(prevHeal, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: prevHeal.players[0].hand[0].instanceId,
    }).state;

    const healDelta = detectBattleFeedback(prevHeal, nextHeal, 0);
    expect(healDelta.lifeHeals.length).toBe(1);
    expect(healDelta.lifeHeals[0].side).toBe('me');
    expect(healDelta.lifeHeals[0].amount).toBeGreaterThan(0);

    // 2. Unit clash & destruction
    const prevClash = setupMainPhaseState(simpleUnit.id, simpleUnit.id, 0);
    prevClash.players[0].battlefield.push({
      instanceId: 'my_unit',
      cardId: simpleUnit.id,
      owner: 0,
      tapped: false,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 5,
      turnPowerMod: 0,
      grantedKeywords: [],
    });
    prevClash.players[1].battlefield.push({
      instanceId: 'opp_tapped_unit',
      cardId: simpleUnit.id,
      owner: 1,
      tapped: true,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 0,
      turnPowerMod: 0,
      grantedKeywords: [],
    });
    const nextClash = applyAction(prevClash, {
      type: 'ATTACK',
      playerId: 0,
      attackerInstanceId: 'my_unit',
      target: { kind: 'unit', unitId: 'opp_tapped_unit' },
    }).state;

    const clashDelta = detectBattleFeedback(prevClash, nextClash, 0);
    expect(clashDelta.hasAttack).toBe(true);
    expect(clashDelta.destroyedOppCount).toBe(1);
    expect(clashDelta.destroyedMyCount).toBe(0);
    expect(clashDelta.actionToast?.tone).toBe('clash');
  });

  it('detects mandatory turn-start draw on Turn 2+ without false positives during mulligan', () => {
    const mulliganState = createInitialGameState({
      player0Name: 'ユウキ',
      player1Name: 'CPUライバル',
      player0Deck: Array.from({ length: 40 }, () => simpleUnit.id),
      player1Deck: Array.from({ length: 40 }, () => simpleUnit.id),
      firstPlayer: 0,
      skipShuffle: true,
    });
    const afterP0Mulligan = applyAction(mulliganState, {
      type: 'MULLIGAN',
      playerId: 0,
      returnInstanceIds: [mulliganState.players[0].hand[0].instanceId],
    }).state;
    const mulliganDelta = detectBattleFeedback(mulliganState, afterP0Mulligan, 0);
    expect(mulliganDelta.draws).toEqual([]);
    expect(mulliganDelta.energyGain).toBeNull();

    // Advance from Turn 1 -> Turn 2 via END_TURN
    const turn1 = setupMainPhaseState(simpleUnit.id, simpleUnit.id, 0);
    const turn2 = applyAction(turn1, { type: 'END_TURN', playerId: 0 }).state;
    const turn2Delta = detectBattleFeedback(turn1, turn2, 0);
    expect(turn2Delta.turnChanged).toBe(true);
    expect(turn2Delta.draws).toEqual([{ side: 'opp', amount: 1 }]);
    expect(turn2Delta.energyGain).toBeNull(); // Manual turn-pass isn't an effect energy gain
  });
});

describe('Readable CPU Battle Pacing & BattleBoard VFX Integration', () => {
  const simpleUnit = ALL_CARDS.find((c) => c.type === 'unit' && c.cost <= 2)!;

  it('computes calm, readable CPU step delays (~1150ms turn/handoff, ~1200ms soul charge, ~1450ms play, ~1550ms combat)', () => {
    const mulligan = createInitialGameState({
      player0Name: 'ユウキ',
      player1Name: 'CPU',
      player0Deck: Array.from({ length: 40 }, () => simpleUnit.id),
      player1Deck: Array.from({ length: 40 }, () => simpleUnit.id),
      firstPlayer: 1,
      skipShuffle: true,
    });
    expect(computeCpuStepDelayMs(mulligan, null, false)).toBeLessThan(400);

    const mainState = setupMainPhaseState(simpleUnit.id, simpleUnit.id, 1);
    const afterTurnStart = computeCpuStepDelayMs(mainState, null, false);
    const afterSoulCharge = computeCpuStepDelayMs(
      { ...mainState, logs: [] },
      'SOUL_CHARGE',
      false
    );
    const afterPlayCard = computeCpuStepDelayMs(
      { ...mainState, logs: [] },
      'PLAY_CARD',
      false
    );
    const afterOverflowPlay = computeCpuStepDelayMs(
      { ...mainState, logs: [] },
      'PLAY_OVERFLOW',
      false
    );
    const afterAttack = computeCpuStepDelayMs(
      { ...mainState, logs: [] },
      'ATTACK',
      false
    );
    const afterEndTurn = computeCpuStepDelayMs(
      { ...mainState, logs: [] },
      'END_TURN',
      false
    );
    const tutorialStep = computeCpuStepDelayMs(
      { ...mainState, logs: [] },
      'SOUL_CHARGE',
      true
    );

    expect(afterTurnStart).toBeGreaterThanOrEqual(1050);
    expect(afterTurnStart).toBeLessThanOrEqual(1200);
    expect(afterSoulCharge).toBeGreaterThanOrEqual(1150);
    expect(afterSoulCharge).toBeLessThanOrEqual(1300);
    expect(afterPlayCard).toBeGreaterThanOrEqual(1400);
    expect(afterPlayCard).toBeLessThanOrEqual(1550);
    expect(afterOverflowPlay).toBeGreaterThan(afterPlayCard);
    expect(afterAttack).toBeGreaterThanOrEqual(1500);
    expect(afterAttack).toBeLessThanOrEqual(1650);
    expect(afterEndTurn).toBeGreaterThanOrEqual(1100);
    expect(afterEndTurn).toBeLessThanOrEqual(1250);
    expect(tutorialStep).toBeGreaterThan(afterSoulCharge);
  });

  it('renders BattleBoard and MemoryGauge VFX markup cleanly in SSR and defines all keyframes in src/index.css', () => {
    const state = setupMainPhaseState(simpleUnit.id, simpleUnit.id, 0);
    const boardHtml = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state,
        viewerId: 0,
        mode: 'cpu',
        onAction: () => {},
        onExit: () => {},
      })
    );
    expect(boardHtml).toContain('data-life-owner="me"');
    expect(boardHtml).toContain('data-life-owner="opp"');
    expect(boardHtml).toContain('data-zone="energy-gauge"');
    expect(boardHtml).toContain('memory-slider-indicator');
    expect(boardHtml).toContain('data-zone="deck"');
    expect(boardHtml).toContain('data-zone="soul"');
    expect(boardHtml).not.toContain('メモリー');
    expect(boardHtml).not.toContain('SOUL MEMORY');

    const gaugeGainHtml = renderToStaticMarkup(
      React.createElement(MemoryGauge, {
        activeMemory: 3,
        activePlayer: 0,
        viewerId: 0,
        energyFeedback: { key: 1, kind: 'gain', side: 'me', amount: 2 },
      })
    );
    expect(gaugeGainHtml).toContain('is-energy-gain');
    expect(gaugeGainHtml).toContain('+2 エナジー');
    expect(gaugeGainHtml).toContain('memory-slider-indicator');

    // Verify CSS keyframes, smooth 550ms gauge transition, and reduced-motion rules exist
    expect(INDEX_CSS).toContain('.memory-slider-indicator');
    expect(INDEX_CSS).toContain('550ms cubic-bezier');
    expect(INDEX_CSS).toContain('@keyframes battleFloatPopUp');
    expect(INDEX_CSS).toContain('@keyframes battleDamagePopUp');
    expect(INDEX_CSS).toContain('@keyframes lifeHitShake');
    expect(INDEX_CSS).toContain('@keyframes lifeHitShakeHeavy');
    expect(INDEX_CSS).toContain('@keyframes lifeHealPulse');
    expect(INDEX_CSS).toContain('@keyframes energyGainPulse');
    expect(INDEX_CSS).toContain('@keyframes drawPilePulse');
    expect(INDEX_CSS).toContain('@keyframes soulPilePulse');
    expect(INDEX_CSS).toContain('@keyframes clashLaneFlash');
    expect(INDEX_CSS).toContain('@keyframes battleActionToastAnim');
    expect(INDEX_CSS).toContain('.app-shell.reduced-motion .life-badge.life-hit-shake');
    expect(INDEX_CSS).toContain('.app-shell.reduced-motion .battle-float-pop');
    expect(INDEX_CSS).toContain('.app-shell.reduced-motion .memory-slider-indicator');
  });
});
