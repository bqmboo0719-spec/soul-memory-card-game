import { getCardDef } from './cards';
import {
  canPlayCard,
  canPlayCardViaOverflow,
  canSoulCharge,
  canUnitAttack,
  getEffectivePlayCost,
  getEffectiveSoulReq,
  getLegalAttackTargets,
  getSoulCounts,
  getTotalSoulCount,
  getUnitEffectivePower,
  opponentOf,
  unitHasKeyword,
} from './engine';
import { BaseColor, GameAction, GameState, PlayerId } from './types';

/**
 * Competent CPU AI for Soul Energy TCG.
 * Evaluates mulligan, soul charging (prioritizing missing soul colors),
 * card play order (energy-gainers & low-cost combos first),
 * combat (lethal checks, favorable trades on tapped units), and Blocker defense.
 */
export function chooseCpuAction(state: GameState, cpuId: PlayerId): GameAction | null {
  if (state.phase === 'gameover') return null;

  const me = state.players[cpuId];
  const oppId = opponentOf(cpuId);
  const opp = state.players[oppId];

  // 1. Mulligan
  if (state.phase === 'mulligan') {
    if (me.mulliganDone) return null;
    // Return cards with cost >= 4 or unplayable early spells (like Inferno Summon)
    const toReturn = me.hand
      .filter((c) => {
        const def = getCardDef(c.cardId);
        if (def.id === 'black_s05') return true;
        if (def.cost >= 4) return true;
        if (def.type === 'spell' && Object.keys(def.soulReq).length >= 2) return true;
        return false;
      })
      .map((c) => c.instanceId);
    return { type: 'MULLIGAN', playerId: cpuId, returnInstanceIds: toReturn };
  }

  // 2. Pending prompts belonging to CPU
  if (state.pendingPrompt !== null) {
    if (state.pendingPrompt.playerId !== cpuId) return null;
    const prompt = state.pendingPrompt;

    if (prompt.type === 'blocker') {
      const attacker = opp.battlefield.find((u) => u.instanceId === prompt.attackerId);
      const atkPow = attacker ? getUnitEffectivePower(state, oppId, attacker) : 0;

      const blockers = prompt.blockerCandidateIds
        .map((id) => me.battlefield.find((u) => u.instanceId === id)!)
        .filter(Boolean)
        .map((u) => ({ unit: u, pow: getUnitEffectivePower(state, cpuId, u) }));

      // If attacking player:
      if (prompt.originalTarget.kind === 'player') {
        // 1) Can a blocker kill attacker cleanly (pow > atkPow)? Pick smallest winner
        const cleanWinners = blockers
          .filter((b) => b.pow > atkPow)
          .sort((a, b) => a.pow - b.pow);
        if (cleanWinners.length > 0) {
          return {
            type: 'RESPOND_BLOCKER',
            playerId: cpuId,
            blockerUnitId: cleanWinners[0].unit.instanceId,
          };
        }
        // 2) Would the attack kill us or deal heavy damage (>= 7)? Chump block or trade!
        if (atkPow >= me.life || atkPow >= 7) {
          const sorted = blockers.sort((a, b) => {
            // Prefer trading (pow === atkPow) over chump dying
            const aTrade = a.pow >= atkPow ? 1 : 0;
            const bTrade = b.pow >= atkPow ? 1 : 0;
            if (aTrade !== bTrade) return bTrade - aTrade;
            return a.pow - b.pow;
          });
          if (sorted.length > 0) {
            return {
              type: 'RESPOND_BLOCKER',
              playerId: cpuId,
              blockerUnitId: sorted[0].unit.instanceId,
            };
          }
        }
        // 3) Trade favorably if blocker is cheaper/equal and kills attacker
        const traders = blockers
          .filter((b) => b.pow === atkPow && atkPow >= 5)
          .sort((a, b) => a.pow - b.pow);
        if (traders.length > 0) {
          return {
            type: 'RESPOND_BLOCKER',
            playerId: cpuId,
            blockerUnitId: traders[0].unit.instanceId,
          };
        }
        return { type: 'RESPOND_BLOCKER', playerId: cpuId, blockerUnitId: null };
      } else {
        // Attacking one of our tapped units: intercept if a blocker can cleanly win
        const cleanWinners = blockers
          .filter((b) => b.pow > atkPow)
          .sort((a, b) => a.pow - b.pow);
        if (cleanWinners.length > 0) {
          return {
            type: 'RESPOND_BLOCKER',
            playerId: cpuId,
            blockerUnitId: cleanWinners[0].unit.instanceId,
          };
        }
        return { type: 'RESPOND_BLOCKER', playerId: cpuId, blockerUnitId: null };
      }
    }

    if (prompt.type === 'selectUnit') {
      const eff = prompt.effect;
      const scored = prompt.candidateUnitIds.map((uid) => {
        const allyUnit = me.battlefield.find((u) => u.instanceId === uid);
        const enemyUnit = opp.battlefield.find((u) => u.instanceId === uid);
        const ownerId = allyUnit ? cpuId : oppId;
        const unit = (allyUnit ?? enemyUnit)!;
        const pow = getUnitEffectivePower(state, ownerId, unit);
        const def = getCardDef(unit.cardId);

        let score = 0;
        if (eff.type === 'buffUnit') {
          // Prefer untapped/ready ally with good power
          const ready =
            allyUnit !== undefined &&
            !allyUnit.tapped &&
            (!allyUnit.summoningSick || unitHasKeyword(state, cpuId, allyUnit, '速攻'));
          score = allyUnit ? pow + (ready ? 5 : 0) : -100;
        } else if (eff.type === 'untapUnit') {
          score = allyUnit ? pow + (unit.tapped ? 10 : -5) : -100;
        } else if (eff.type === 'debuffUnit' || eff.type === 'debuffByGraveyard') {
          const amount =
            eff.type === 'debuffUnit'
              ? eff.amount
              : Math.min(me.graveyard.length * eff.perCard, eff.maxAmount ?? 99);
          // Huge bonus for lethal 0-power kill!
          if (enemyUnit) {
            score = pow <= amount ? 100 + pow : pow;
          } else {
            score = -100;
          }
        } else if (
          eff.type === 'destroyUnitWithPowerAtMost' ||
          eff.type === 'destroyUnitWithPowerAtMostMaxAlly' ||
          eff.type === 'destroyEnemyBySoulPower' ||
          eff.type === 'sendUnitToDeckBottom' ||
          eff.type === 'bounceUnit'
        ) {
          score = enemyUnit ? pow * 2 + def.cost * 3 : -100;
        } else if (eff.type === 'tapEnemyUnit') {
          score = enemyUnit
            ? pow * 2 + (def.keywords.includes('ブロッカー') ? 8 : 0) + (eff.freeze ? 6 : 0)
            : -100;
        }
        return { uid, score };
      });
      scored.sort((a, b) => b.score - a.score);
      if (scored.length > 0 && (scored[0].score > 0 || !prompt.optional)) {
        return { type: 'RESPOND_SELECT_UNIT', playerId: cpuId, unitId: scored[0].uid };
      }
      return { type: 'RESPOND_SELECT_UNIT', playerId: cpuId, unitId: null };
    }

    if (prompt.type === 'selectHandCard') {
      const eff = prompt.effect;
      if (eff.type === 'cheatPlayFromHand') {
        // Pick highest value cheat-playable card
        const sorted = [...prompt.candidateInstanceIds].sort((a, b) => {
          const ca = getCardDef(me.hand.find((h) => h.instanceId === a)!.cardId);
          const cb = getCardDef(me.hand.find((h) => h.instanceId === b)!.cardId);
          return cb.cost * 5 + (cb.power ?? 0) - (ca.cost * 5 + (ca.power ?? 0));
        });
        return {
          type: 'RESPOND_SELECT_HAND',
          playerId: cpuId,
          instanceId: sorted[0] ?? null,
        };
      }
      if (eff.type === 'soulChargeFromHand') {
        const bestId = pickBestSoulChargeCard(state, cpuId, prompt.candidateInstanceIds);
        return {
          type: 'RESPOND_SELECT_HAND',
          playerId: cpuId,
          instanceId: bestId,
        };
      }
      return { type: 'RESPOND_SELECT_HAND', playerId: cpuId, instanceId: null };
    }

    if (prompt.type === 'selectGraveCard') {
      // Pick strongest units from graveyard up to maxSelect
      const sorted = [...prompt.candidateInstanceIds].sort((a, b) => {
        const ca = getCardDef(me.graveyard.find((g) => g.instanceId === a)!.cardId);
        const cb = getCardDef(me.graveyard.find((g) => g.instanceId === b)!.cardId);
        return cb.cost * 5 + (cb.power ?? 0) - (ca.cost * 5 + (ca.power ?? 0));
      });
      return {
        type: 'RESPOND_SELECT_GRAVE',
        playerId: cpuId,
        instanceIds: sorted.slice(0, prompt.maxSelect),
      };
    }

    if (prompt.type === 'selectSoulCard') {
      const sorted = [...prompt.candidateInstanceIds].sort((a, b) => {
        const ca = getCardDef(me.soulZone.find((s) => s.instanceId === a)!.cardId);
        const cb = getCardDef(me.soulZone.find((s) => s.instanceId === b)!.cardId);
        return cb.cost * 5 + (cb.power ?? 0) - (ca.cost * 5 + (ca.power ?? 0));
      });
      if (prompt.effect.type === 'cheatPlayFromSoul') {
        if (sorted[0]) {
          return { type: 'RESPOND_SELECT_SOUL', playerId: cpuId, instanceId: sorted[0] };
        }
        return { type: 'RESPOND_SELECT_SOUL', playerId: cpuId, instanceId: null };
      }
      // soulToHand: only return high-impact cards if we have surplus soul
      if (getTotalSoulCount(me) >= 4 && sorted[0]) {
        return { type: 'RESPOND_SELECT_SOUL', playerId: cpuId, instanceId: sorted[0] };
      }
      return { type: 'RESPOND_SELECT_SOUL', playerId: cpuId, instanceId: null };
    }

    if (prompt.type === 'selectDeck') {
      // Pick the best Cost-1 units from deck (recruited via 「バトル場に出す」 so ETB does not fire — strongly prefer passive aura buffers like リボン振りのチアリーダー!)
      const sorted = [...prompt.candidateCards].sort((a, b) => {
        const scoreCard = (cardId: string) => {
          const def = getCardDef(cardId);
          let s = (def.power ?? 0) * 3 + def.cost * 2;
          if (def.id === 'pink_u03') s += 24; // Passive aura +1 to all other allies
          if (def.passives.length > 0) s += 10;
          return s;
        };
        return scoreCard(b.cardId) - scoreCard(a.cardId);
      });
      return {
        type: 'RESPOND_SELECT_DECK',
        playerId: cpuId,
        instanceIds: sorted.slice(0, prompt.maxSelect).map((c) => c.instanceId),
      };
    }
  }

  // 3. Active Player Turn Actions
  if (state.activePlayer !== cpuId) return null;

  // 3b. Soul Charge (once per turn — mandatory to unlock minimum 1 Soul for colored cards!)
  const currentSouls = getSoulCounts(me);
  const needsBaseSoul = me.hand.some((c) => {
    const def = getCardDef(c.cardId);
    return def.color !== 'rainbow' && currentSouls[def.color] === 0;
  });
  if (
    canSoulCharge(state, cpuId) &&
    me.deck.length >= 2 &&
    (me.hand.length >= 2 || needsBaseSoul)
  ) {
    const bestSoulId = pickBestSoulChargeCard(
      state,
      cpuId,
      me.hand.map((c) => c.instanceId)
    );
    if (bestSoulId) {
      return { type: 'SOUL_CHARGE', playerId: cpuId, handInstanceId: bestSoulId };
    }
  }

  // 3b-1. Immediate winGame spell (e.g., ファイナルフラッシュ) — cast before spending energy elsewhere!
  const instantWinCard = me.hand.find((c) => {
    const def = getCardDef(c.cardId);
    return (
      def.effects.some((e) => e.type === 'winGame') &&
      canPlayCard(state, cpuId, c.instanceId).ok
    );
  });
  if (instantWinCard) {
    return {
      type: 'PLAY_CARD',
      playerId: cpuId,
      handInstanceId: instantWinCard.instanceId,
    };
  }

  // 3b-2. Overflow (OF) immediate free play! (Cost 0, ignores Soul!)
  const overflowPlayable = me.hand
    .filter((c) => canPlayCardViaOverflow(state, cpuId, c.instanceId).ok)
    .map((c) => ({ instance: c, def: getCardDef(c.cardId) }))
    .sort((a, b) => (b.def.power ?? 0) - (a.def.power ?? 0));
  if (overflowPlayable.length > 0) {
    return {
      type: 'PLAY_CARD',
      playerId: cpuId,
      handInstanceId: overflowPlayable[0].instance.instanceId,
      useOverflow: true,
    };
  }

  // 3c. Attack BEFORE ending turn with a memory-spending card if we have ready attackers!
  // First check if we have 0-cost buffs or memory gainers we should play before attacking
  const readyAttackersNow = me.battlefield.filter((u) => canUnitAttack(state, cpuId, u));
  const isTurnOnlyAllyBuffSpell = (def: ReturnType<typeof getCardDef>): boolean =>
    def.type === 'spell' &&
    def.effects.length === 1 &&
    ((def.effects[0].type === 'buffUnit' &&
      def.effects[0].target === 'ally' &&
      def.effects[0].duration === 'turn') ||
      (def.effects[0].type === 'buffAllUnits' &&
        def.effects[0].target === 'ally' &&
        def.effects[0].amount > 0 &&
        def.effects[0].duration === 'turn'));

  const isTurnOnlyAllAllyBuffSpell = (def: ReturnType<typeof getCardDef>): boolean =>
    def.type === 'spell' &&
    def.effects.length === 1 &&
    def.effects[0].type === 'buffAllUnits' &&
    def.effects[0].target === 'ally' &&
    def.effects[0].amount > 0 &&
    def.effects[0].duration === 'turn';

  const playableCards = me.hand
    .filter((c) => {
      if (!canPlayCard(state, cpuId, c.instanceId).ok) return false;
      const def = getCardDef(c.cardId);
      // Avoid wasting turn-only ally buff spells (single or all-friendly) when we have no ready attacker
      if (isTurnOnlyAllyBuffSpell(def) && readyAttackersNow.length === 0) {
        return false;
      }
      return true;
    })
    .map((c) => ({ instance: c, def: getCardDef(c.cardId) }));

  // Play free/memory-gaining cards that keep memory >= 0 first!
  const nonTurnEndingCards = playableCards.filter(({ def }) => {
    const effCost = getEffectivePlayCost(state, cpuId, def);
    const memGain = def.effects.reduce(
      (sum, e) => sum + (e.type === 'memoryGain' ? e.amount : 0),
      0
    );
    return state.memory - effCost + memGain >= 0;
  });

  const scoreTrumpFieldBonus = (def: ReturnType<typeof getCardDef>): number => {
    if (def.type !== 'field') return 0;
    if (def.id === 'green_f03') {
      const greenAllies = me.battlefield.filter((u) => getCardDef(u.cardId).color === 'green').length;
      return 45 + greenAllies * 6 + (getTotalSoulCount(me) + 2) * 2;
    }
    if (def.id === 'green_f01') {
      return 22 + (getTotalSoulCount(me) < 6 ? 10 : 0);
    }
    if (def.id === 'red_f03') {
      const hasKillTarget = opp.battlefield.some(
        (u) => getUnitEffectivePower(state, oppId, u) <= 8
      );
      const hasSickRedAlly = me.battlefield.some(
        (u) =>
          getCardDef(u.cardId).color === 'red' &&
          u.summoningSick &&
          !u.tapped &&
          !unitHasKeyword(state, cpuId, u, '速攻')
      );
      return 48 + (hasKillTarget ? 26 : 0) + me.battlefield.length * 8 + (hasSickRedAlly ? 30 : 0);
    }
    return 0;
  };

  if (nonTurnEndingCards.length > 0) {
    // Sort by: memory gainers first, then cost-0 plays, then fields/units;
    // play turn-only all-friendly buffs AFTER units/fields/haste-granters so newly played attackers also get buffed!
    nonTurnEndingCards.sort((a, b) => {
      const score = (def: ReturnType<typeof getCardDef>) => {
        const effCost = getEffectivePlayCost(state, cpuId, def);
        if (isTurnOnlyAllAllyBuffSpell(def)) {
          return 5 + Math.min(readyAttackersNow.length, 6) * 2;
        }
        let s = 0;
        if (def.effects.some((e) => e.type === 'winGame')) s += 1000;
        if (def.effects.some((e) => e.type === 'memoryGain')) s += 50;
        if (
          def.effects.some((e) => e.type === 'grantKeywordAllAllies' && e.keyword === '速攻') &&
          me.battlefield.some((u) => u.summoningSick && !u.tapped)
        ) {
          s += 75;
        }
        if (def.id === 'black_s05') s += 80;
        if (effCost === 0) s += 30;
        if (def.type === 'field') s += 25 + scoreTrumpFieldBonus(def);
        if (def.type === 'unit') s += 20 + effCost * 3 + (def.power ?? 0) * 1.5;
        if (def.type === 'spell') s += 18 + effCost * 2;
        return s;
      };
      return score(b.def) - score(a.def);
    });
    return {
      type: 'PLAY_CARD',
      playerId: cpuId,
      handInstanceId: nonTurnEndingCards[0].instance.instanceId,
    };
  }

  // 3d. Attack with ready units BEFORE playing a card that passes memory < 0!
  const readyAttackers = me.battlefield.filter((u) => canUnitAttack(state, cpuId, u));
  if (readyAttackers.length > 0) {
    // Check if total power is lethal to opponent (and opponent has no blockers)
    const oppUntappedBlockers = opp.battlefield.filter((u) => !u.tapped);
    const legalTargets = getLegalAttackTargets(state, cpuId);
    const tappedEnemies = legalTargets
      .filter((t): t is { kind: 'unit'; unitId: string } => t.kind === 'unit')
      .map((t) => {
        const u = opp.battlefield.find((e) => e.instanceId === t.unitId)!;
        return { unit: u, pow: getUnitEffectivePower(state, oppId, u) };
      });

    // Sort attackers: highest power first for direct attacks or favorable trades
    const attackersWithPow = readyAttackers
      .map((u) => ({ unit: u, pow: getUnitEffectivePower(state, cpuId, u) }))
      .sort((a, b) => b.pow - a.pow);

    const totalReadyPower = attackersWithPow.reduce((s, a) => s + a.pow, 0);

    // If lethal directly, swing face!
    if (totalReadyPower >= opp.life && oppUntappedBlockers.length === 0) {
      return {
        type: 'ATTACK',
        playerId: cpuId,
        attackerInstanceId: attackersWithPow[0].unit.instanceId,
        target: { kind: 'player' },
      };
    }

    // Look for clean favorable trade against a tapped enemy unit
    for (const atk of attackersWithPow) {
      const killable = tappedEnemies
        .filter((e) => atk.pow > e.pow)
        .sort((a, b) => b.pow - a.pow);
      if (killable.length > 0 && killable[0].pow >= 4) {
        return {
          type: 'ATTACK',
          playerId: cpuId,
          attackerInstanceId: atk.unit.instanceId,
          target: { kind: 'unit', unitId: killable[0].unit.instanceId },
        };
      }
    }

    // Otherwise attack opponent player if attacker won't just die uselessly to a bigger untapped blocker
    // (or swing anyway if we have board pressure)
    return {
      type: 'ATTACK',
      playerId: cpuId,
      attackerInstanceId: attackersWithPow[0].unit.instanceId,
      target: { kind: 'player' },
    };
  }

  // 3e. Play the best card even if it passes memory to opponent (memory < 0)
  if (playableCards.length > 0) {
    playableCards.sort((a, b) => {
      const score = (def: ReturnType<typeof getCardDef>) => {
        const effCost = getEffectivePlayCost(state, cpuId, def);
        let s = 0;
        if (def.effects.some((e) => e.type === 'winGame')) s += 1000;
        if (def.id === 'black_s05') s += 90 + me.graveyard.length * 5;
        if (
          def.effects.some((e) => e.type === 'tapEnemyUnit' && e.all && e.freeze) &&
          opp.battlefield.length >= 1
        ) {
          s += 45 + opp.battlefield.length * 8;
        }
        if (def.type === 'unit') s += 30 + effCost * 4 + (def.power ?? 0) * 2;
        if (def.type === 'field') s += 35 + effCost * 4 + scoreTrumpFieldBonus(def);
        if (def.type === 'spell') s += 25 + effCost * 3;
        // Slight penalty for giving opponent 5 memory if a cheaper play is close in value
        const oppMem = Math.max(0, -(state.memory - effCost));
        s -= oppMem * 2;
        return s;
      };
      return score(b.def) - score(a.def);
    });
    return {
      type: 'PLAY_CARD',
      playerId: cpuId,
      handInstanceId: playableCards[0].instance.instanceId,
    };
  }

  // 3f. End turn manually if nothing left to do
  return { type: 'END_TURN', playerId: cpuId };
}

function pickBestSoulChargeCard(
  state: GameState,
  cpuId: PlayerId,
  candidateIds: string[]
): string | null {
  const me = state.players[cpuId];
  const soulCounts = getSoulCounts(me);

  // Count how many cards of each base color are in hand
  const handColorCounts: Record<BaseColor, number> = {
    red: 0,
    blue: 0,
    green: 0,
    pink: 0,
    white: 0,
    black: 0,
  };
  for (const h of me.hand) {
    const d = getCardDef(h.cardId);
    if (d.color !== 'rainbow') {
      handColorCounts[d.color]++;
    }
  }

  let bestId: string | null = null;
  let bestScore = -Infinity;

  for (const id of candidateIds) {
    const inst = me.hand.find((c) => c.instanceId === id);
    if (!inst) continue;
    const def = getCardDef(inst.cardId);

    // Never soul-charge colorless cards (they add 0 Soul!) or Inferno Sign when avoidable
    if (def.color === 'rainbow') continue;
    if (def.id === 'black_s05' && me.hand.length > 2) continue;

    let score = 0;
    const col = def.color as BaseColor;
    const current = soulCounts[col];

    // CRITICAL: Colored cards require at least 1 matching Soul to be played!
    if (current === 0) {
      if (handColorCounts[col] >= 2) {
        score += 70; // Charging 1 immediately unlocks the remaining cards of this color in hand!
      } else {
        score += 40;
      }
    } else if (current < 2) {
      score += 22;
    } else if (current < 4) {
      score += 10;
    } else {
      score += 2;
    }

    // Check if other cards in hand still need more Soul of this color
    const maxNeededInHand = me.hand.reduce((max, h) => {
      if (h.instanceId === id) return max;
      const req = getEffectiveSoulReq(getCardDef(h.cardId));
      return Math.max(max, req[col] ?? 0);
    }, 0);
    if (current < maxNeededInHand) {
      score += 14;
    }

    // Prefer charging duplicates or currently unplayable / high-cost cards so we keep cheap plays!
    const dupeCount = me.hand.filter((h) => h.cardId === def.id).length;
    if (dupeCount >= 2) score += 14;
    if (!canPlayCard(state, cpuId, id).ok) score += 10;
    if (def.cost >= 4 && state.turnNumber <= 3) score += 12;
    if (def.cost === 1 && current === 0 && handColorCounts[col] >= 2) score -= 12;

    // Avoid charging OF finishers when we're actively building play count
    if (def.overflow && state.cardsPlayedThisTurn >= 2) score -= 25;

    // Avoid charging Soul-cost-reduction trump units once we are close to casting them
    if (def.costReduction && getTotalSoulCount(me) >= 4) score -= 30;

    // Avoid charging trump fields (万色共鳴の祭壇 / 覇者の戦場) once we are close to casting them
    if (def.id === 'green_f03' && dupeCount === 1 && soulCounts.green >= 2) score -= 28;
    if (def.id === 'red_f03' && dupeCount === 1 && soulCounts.red >= 3) score -= 28;

    // Slight penalty for charging 0-cost plays that are already active
    if (getEffectivePlayCost(state, cpuId, def) === 0 && canPlayCard(state, cpuId, id).ok) {
      score -= 15;
    }

    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }

  return bestId;
}
