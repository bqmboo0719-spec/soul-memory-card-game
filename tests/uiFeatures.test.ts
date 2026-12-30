import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ALL_CARDS } from '../shared/cards';
import { applyAction, createInitialGameState } from '../shared/engine';
import { CardDef, Rarity } from '../shared/types';
import { BattleBoard } from '../src/components/BattleBoard';
import {
  CardInspectorProvider,
  createLongPressController,
  LONG_PRESS_DELAY_MS,
  LONG_PRESS_MOVE_THRESHOLD_PX,
} from '../src/components/CardInspectorContext';
import { CardInspectorModal } from '../src/components/CardInspectorModal';
import { CardView } from '../src/components/CardView';
import {
  CARD_RARITY_ORDER,
  DeckBuilder,
  getCurrentDeckCardCounts,
  isCardInCurrentDeck,
  sortCards,
} from '../src/components/DeckBuilder';
import { HomeLobby } from '../src/components/HomeLobby';
import { OpeningPackItem, PackOpeningModal } from '../src/components/PackOpeningModal';
import { ShopView } from '../src/components/ShopView';
import {
  createDefaultProfile,
  getPackDropRates,
  PACK_INFO_MAP,
  PlayerProfile,
} from '../src/store/collection';
import { createDefaultOnboardingState } from '../src/store/onboarding';
import { createDefaultPvpProfile } from '../src/store/pvpProfile';

const INDEX_CSS = fs.readFileSync(
  path.resolve(__dirname, '../src/index.css'),
  'utf8'
);

function findCardByRarity(rarity: Rarity): CardDef {
  const card = ALL_CARDS.find((c) => c.rarity === rarity);
  if (!card) throw new Error(`No card found with rarity ${rarity}`);
  return card;
}

describe('Rarity Card Border Effects & Unclipped Hand Tray UI', () => {
  it('renders CardView with tiered rarity classes and data-rarity attributes for C, R, SR, and UR', () => {
    const rarities: Rarity[] = ['C', 'R', 'SR', 'UR'];
    for (const rarity of rarities) {
      const card = findCardByRarity(rarity);
      const html = renderToStaticMarkup(
        React.createElement(CardView, {
          card,
          playable: true,
          selected: rarity === 'UR',
        })
      );
      expect(html).toContain(`card-rarity-${rarity.toLowerCase()}`);
      expect(html).toContain(`data-rarity="${rarity}"`);
      expect(html).toContain(`rarity-badge rarity-${rarity}`);
      expect(html).toContain(card.name);
    }
  });

  it('renders BattleBoard SSR with hand/battlefield/field/graveyard rarity classes and unclipped hand tray', () => {
    const cCard = findCardByRarity('C');
    const rCard = findCardByRarity('R');
    const srCard = findCardByRarity('SR');
    const urCard = findCardByRarity('UR');
    const fieldCard = ALL_CARDS.find((c) => c.type === 'field')!;

    let state = createInitialGameState({
      player0Name: 'ユウキ',
      player1Name: 'ライバル',
      player0Deck: Array.from({ length: 40 }, (_, i) =>
        [cCard.id, rCard.id, srCard.id, urCard.id][i % 4]
      ),
      player1Deck: Array.from({ length: 40 }, () => cCard.id),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = applyAction(state, { type: 'MULLIGAN', playerId: 0, returnInstanceIds: [] }).state;
    state = applyAction(state, { type: 'MULLIGAN', playerId: 1, returnInstanceIds: [] }).state;

    state.players[0].fieldZone.push({
      instanceId: 'field_test_1',
      cardId: fieldCard.id,
      owner: 0,
    });
    state.players[0].graveyard.push({
      instanceId: 'grave_test_1',
      cardId: urCard.id,
      owner: 0,
    });

    const html = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state,
        viewerId: 0,
        mode: 'cpu',
        onAction: () => {},
        onExit: () => {},
      })
    );

    expect(html).toContain('data-zone="my-hand"');
    expect(html).toContain('hand-cards');
    expect(html).toContain('hand-card-slot');
    expect(html).toContain('card-rarity-c');
    expect(html).toContain('card-rarity-r');
    expect(html).toContain('card-rarity-sr');
    expect(html).toContain('card-rarity-ur');
    expect(html).toContain(`field-chip card-rarity-${fieldCard.rarity.toLowerCase()}`);
    expect(html).toContain(`grave-top-card card-rarity-${urCard.rarity.toLowerCase()}`);
  });

  it('defines tiered rarity border rules (C: none, R: Blue, SR: Purple, UR: Gold), reduced-motion support, and generous hand-tray headroom in src/index.css', () => {
    expect(INDEX_CSS).toContain('.tcg-card.card-rarity-c');
    expect(INDEX_CSS).toContain('.tcg-card.card-rarity-r');
    expect(INDEX_CSS).toContain('.tcg-card.card-rarity-sr');
    expect(INDEX_CSS).toContain('.tcg-card.card-rarity-ur');
    expect(INDEX_CSS).toContain('.tcg-card.card-rarity-sr::before');
    expect(INDEX_CSS).toContain('.tcg-card.card-rarity-sr::after');
    expect(INDEX_CSS).toContain('.tcg-card.card-rarity-ur::before');
    expect(INDEX_CSS).toContain('.tcg-card.card-rarity-ur::after');
    expect(INDEX_CSS).toContain('@media (prefers-reduced-motion: reduce)');

    // Verify owner-specified rarity colors:
    // C: no special border-color/box-shadow override
    const rarityCMatch = INDEX_CSS.match(/\.tcg-card\.card-rarity-c\s*\{([^}]*)\}/);
    expect(rarityCMatch).not.toBeNull();
    expect(rarityCMatch![1]).not.toContain('border-color');
    expect(rarityCMatch![1]).not.toContain('box-shadow');

    // R: Blue
    const rarityRMatch = INDEX_CSS.match(/\.tcg-card\.card-rarity-r\s*\{([^}]*)\}/);
    expect(rarityRMatch).not.toBeNull();
    expect(rarityRMatch![1]).toContain('rgba(96, 165, 250');

    // SR: Purple
    const raritySRMatch = INDEX_CSS.match(/\.tcg-card\.card-rarity-sr\s*\{([^}]*)\}/);
    expect(raritySRMatch).not.toBeNull();
    expect(raritySRMatch![1]).toContain('rgba(192, 132, 252');

    // UR: Gold (no rainbow blue/purple stops)
    const rarityURBeforeMatch = INDEX_CSS.match(/\.tcg-card\.card-rarity-ur::before\s*\{([^}]*)\}/);
    expect(rarityURBeforeMatch).not.toBeNull();
    expect(rarityURBeforeMatch![1]).toContain('rgba(251, 191, 36');
    expect(rarityURBeforeMatch![1]).not.toContain('rgba(186, 230, 253');
    expect(rarityURBeforeMatch![1]).not.toContain('rgba(233, 213, 255');

    // Verify .hand-cards top padding gives generous headroom (>= 48px) and does not pull into action bar
    const handCardsMatch = INDEX_CSS.match(/\.hand-cards\s*\{([^}]+)\}/);
    expect(handCardsMatch).not.toBeNull();
    const handCardsRule = handCardsMatch![1];
    const padMatch = handCardsRule.match(/padding:\s*(\d+)px\s+(\d+)px\s+(\d+)px/);
    expect(padMatch).not.toBeNull();
    expect(Number(padMatch![1])).toBeGreaterThanOrEqual(48);
    expect(Number(padMatch![2])).toBeGreaterThanOrEqual(20);
    expect(Number(padMatch![3])).toBeGreaterThanOrEqual(18);
    expect(handCardsRule).toContain('margin-top: 0');

    // Verify .unit-lane also has generous padding so hovered/selected/tapped units do not clip
    const unitLaneMatch = INDEX_CSS.match(/\.unit-lane\s*\{([^}]+)\}/);
    expect(unitLaneMatch).not.toBeNull();
    const unitPadMatch = unitLaneMatch![1].match(/padding:\s*(\d+)px\s+(\d+)px/);
    expect(unitPadMatch).not.toBeNull();
    expect(Number(unitPadMatch![1])).toBeGreaterThanOrEqual(16);
    expect(Number(unitPadMatch![2])).toBeGreaterThanOrEqual(12);
  });
});

describe('DeckBuilder Rarity Sorting & SSR Integration', () => {
  it('sorts cards accurately by rarity descending (UR->SR->R->C) and ascending (C->R->SR->UR) with stable tie-breakers', () => {
    const originalIds = ALL_CARDS.map((c) => c.id);

    const desc = sortCards(ALL_CARDS, 'rarity_desc');
    expect(desc.length).toBe(ALL_CARDS.length);
    // Input array is never mutated
    expect(ALL_CARDS.map((c) => c.id)).toEqual(originalIds);

    // Strictly non-increasing rarity rank: UR (3) -> SR (2) -> R (1) -> C (0)
    for (let i = 1; i < desc.length; i++) {
      const prevRank = CARD_RARITY_ORDER[desc[i - 1].rarity];
      const currRank = CARD_RARITY_ORDER[desc[i].rarity];
      expect(prevRank).toBeGreaterThanOrEqual(currRank);
      if (prevRank === currRank) {
        expect(desc[i - 1].cost).toBeLessThanOrEqual(desc[i].cost);
      }
    }
    expect(desc[0].rarity).toBe('UR');
    expect(desc[desc.length - 1].rarity).toBe('C');

    const asc = sortCards(ALL_CARDS, 'rarity_asc');
    expect(asc.length).toBe(ALL_CARDS.length);
    // Strictly non-decreasing rarity rank: C (0) -> R (1) -> SR (2) -> UR (3)
    for (let i = 1; i < asc.length; i++) {
      const prevRank = CARD_RARITY_ORDER[asc[i - 1].rarity];
      const currRank = CARD_RARITY_ORDER[asc[i].rarity];
      expect(prevRank).toBeLessThanOrEqual(currRank);
      if (prevRank === currRank) {
        expect(asc[i - 1].cost).toBeLessThanOrEqual(asc[i].cost);
      }
    }
    expect(asc[0].rarity).toBe('C');
    expect(asc[asc.length - 1].rarity).toBe('UR');

    // Cost and power sorts also preserve exact order without interference
    const byCostAsc = sortCards(ALL_CARDS, 'cost_asc');
    for (let i = 1; i < byCostAsc.length; i++) {
      expect(byCostAsc[i - 1].cost).toBeLessThanOrEqual(byCostAsc[i].cost);
    }

    const byPowerDesc = sortCards(ALL_CARDS, 'power_desc');
    const unitIndices = byPowerDesc
      .map((c, idx) => (c.type === 'unit' ? idx : -1))
      .filter((i) => i >= 0);
    const nonUnitIndices = byPowerDesc
      .map((c, idx) => (c.type !== 'unit' ? idx : -1))
      .filter((i) => i >= 0);
    expect(Math.max(...unitIndices)).toBeLessThan(Math.min(...nonUnitIndices));
  });

  it('renders DeckBuilder catalog and overview with rarity sort options and sorted card order', () => {
    const profile = createDefaultProfile();

    const descHtml = renderToStaticMarkup(
      React.createElement(DeckBuilder, {
        profile,
        onUpdateProfile: () => {},
        initialSort: 'rarity_desc',
      })
    );
    expect(descHtml).toContain('レア度高い順（UR→SR→R→C）');
    expect(descHtml).toContain('レア度低い順（C→R→SR→UR）');
    expect(descHtml).toContain('data-testid="catalog-sort-select"');
    expect(descHtml).toContain('data-testid="deck-sort-select"');

    // First rendered card in catalog under rarity_desc must be UR
    const firstDescCardRarity = descHtml.match(/class="tcg-card card-rarity-([a-z]+)/)?.[1];
    expect(firstDescCardRarity).toBe('ur');

    const ascHtml = renderToStaticMarkup(
      React.createElement(DeckBuilder, {
        profile,
        onUpdateProfile: () => {},
        initialSort: 'rarity_asc',
      })
    );
    const firstAscCardRarity = ascHtml.match(/class="tcg-card card-rarity-([a-z]+)/)?.[1];
    expect(firstAscCardRarity).toBe('c');

    // Overview mode also renders the deck sort selector cleanly
    const overviewHtml = renderToStaticMarkup(
      React.createElement(DeckBuilder, {
        profile,
        onUpdateProfile: () => {},
        initialView: 'overview',
        initialDeckSort: 'rarity_desc',
      })
    );
    expect(overviewHtml).toContain('data-testid="deck-overview-view"');
    expect(overviewHtml).toContain('レア度高い順（UR→SR→R→C）');
  });
});

describe('In-Deck Blue Card Rim Scoping (DeckBuilder Only & Currently Edited Deck Only)', () => {
  function extractCardTag(html: string, cardId: string): string {
    const escaped = cardId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`<div[^>]*data-card-id="${escaped}"[^>]*>`);
    const match = html.match(regex);
    if (!match) {
      throw new Error(`Could not find rendered CardView tag for cardId="${cardId}"`);
    }
    return match[0];
  }

  function buildTwoDeckProfile(deckACards: string[], deckBCards: string[], activeDeckId: string): PlayerProfile {
    const base = createDefaultProfile();
    return {
      ...base,
      unlockAllTestMode: true,
      activeDeckId,
      decks: [
        { id: 'deck_a', name: 'デッキA', cards: deckACards },
        { id: 'deck_b', name: 'デッキB', cards: deckBCards },
      ],
    };
  }

  it('highlights ONLY cards in Deck A when editing Deck A, and ONLY cards in Deck B when editing Deck B', () => {
    const cardOnlyInA = ALL_CARDS[0];
    const cardOnlyInB = ALL_CARDS[1];
    const cardInNeither = ALL_CARDS[2];

    const profileA = buildTwoDeckProfile([cardOnlyInA.id, cardOnlyInA.id], [cardOnlyInB.id], 'deck_a');
    const htmlEditingA = renderToStaticMarkup(
      React.createElement(DeckBuilder, {
        profile: profileA,
        onUpdateProfile: () => {},
        initialDeckId: 'deck_a',
      })
    );

    const tagAWhenEditingA = extractCardTag(htmlEditingA, cardOnlyInA.id);
    const tagBWhenEditingA = extractCardTag(htmlEditingA, cardOnlyInB.id);
    const tagNeitherWhenEditingA = extractCardTag(htmlEditingA, cardInNeither.id);

    expect(tagAWhenEditingA).toContain('card-in-current-deck');
    expect(tagAWhenEditingA).toContain('data-in-current-deck="true"');
    expect(tagAWhenEditingA).not.toContain(' playable');

    expect(tagBWhenEditingA).not.toContain('card-in-current-deck');
    expect(tagBWhenEditingA).not.toContain('data-in-current-deck');

    expect(tagNeitherWhenEditingA).not.toContain('card-in-current-deck');
    expect(tagNeitherWhenEditingA).not.toContain('data-in-current-deck');

    // Switch to editing Deck B: Deck A's exclusive card loses the blue rim and Deck B's card gains it
    const profileB = buildTwoDeckProfile([cardOnlyInA.id, cardOnlyInA.id], [cardOnlyInB.id], 'deck_b');
    const htmlEditingB = renderToStaticMarkup(
      React.createElement(DeckBuilder, {
        profile: profileB,
        onUpdateProfile: () => {},
        initialDeckId: 'deck_b',
      })
    );

    const tagAWhenEditingB = extractCardTag(htmlEditingB, cardOnlyInA.id);
    const tagBWhenEditingB = extractCardTag(htmlEditingB, cardOnlyInB.id);
    const tagNeitherWhenEditingB = extractCardTag(htmlEditingB, cardInNeither.id);

    expect(tagBWhenEditingB).toContain('card-in-current-deck');
    expect(tagBWhenEditingB).toContain('data-in-current-deck="true"');
    expect(tagBWhenEditingB).not.toContain(' playable');

    expect(tagAWhenEditingB).not.toContain('card-in-current-deck');
    expect(tagAWhenEditingB).not.toContain('data-in-current-deck');

    expect(tagNeitherWhenEditingB).not.toContain('card-in-current-deck');
    expect(tagNeitherWhenEditingB).not.toContain('data-in-current-deck');
  });

  it('adds the in-deck blue rim immediately when a card is added and removes it when count drops to 0', () => {
    const targetCard = ALL_CARDS[3];
    const otherDeckCard = ALL_CARDS[4];

    // Before adding targetCard to Deck A (only in Deck B)
    const beforeProfile = buildTwoDeckProfile([], [otherDeckCard.id, targetCard.id], 'deck_a');
    const countsBefore = getCurrentDeckCardCounts(beforeProfile.decks[0]);
    expect(isCardInCurrentDeck(countsBefore, targetCard.id)).toBe(false);
    const htmlBefore = renderToStaticMarkup(
      React.createElement(DeckBuilder, {
        profile: beforeProfile,
        onUpdateProfile: () => {},
        initialDeckId: 'deck_a',
      })
    );
    expect(extractCardTag(htmlBefore, targetCard.id)).not.toContain('card-in-current-deck');

    // After adding 1 copy of targetCard to Deck A
    const afterAddProfile = buildTwoDeckProfile([targetCard.id], [otherDeckCard.id, targetCard.id], 'deck_a');
    const countsAfterAdd = getCurrentDeckCardCounts(afterAddProfile.decks[0]);
    expect(isCardInCurrentDeck(countsAfterAdd, targetCard.id)).toBe(true);
    const htmlAfterAdd = renderToStaticMarkup(
      React.createElement(DeckBuilder, {
        profile: afterAddProfile,
        onUpdateProfile: () => {},
        initialDeckId: 'deck_a',
      })
    );
    expect(extractCardTag(htmlAfterAdd, targetCard.id)).toContain('card-in-current-deck');
    expect(extractCardTag(htmlAfterAdd, targetCard.id)).toContain('data-in-current-deck="true"');

    // After removing the last copy of targetCard from Deck A (still present in Deck B)
    const afterRemoveProfile = buildTwoDeckProfile([], [otherDeckCard.id, targetCard.id], 'deck_a');
    const countsAfterRemove = getCurrentDeckCardCounts(afterRemoveProfile.decks[0]);
    expect(isCardInCurrentDeck(countsAfterRemove, targetCard.id)).toBe(false);
    const htmlAfterRemove = renderToStaticMarkup(
      React.createElement(DeckBuilder, {
        profile: afterRemoveProfile,
        onUpdateProfile: () => {},
        initialDeckId: 'deck_a',
      })
    );
    expect(extractCardTag(htmlAfterRemove, targetCard.id)).not.toContain('card-in-current-deck');
    expect(extractCardTag(htmlAfterRemove, targetCard.id)).not.toContain('data-in-current-deck');
  });

  it('never renders the in-deck blue highlight on non-DeckBuilder views (BattleBoard, ShopView, PackOpeningModal, plain CardView)', () => {
    const cCard = findCardByRarity('C');
    const rCard = findCardByRarity('R');
    const srCard = findCardByRarity('SR');
    const urCard = findCardByRarity('UR');

    // 1. Plain CardView (used on Home showcase, etc.)
    for (const card of [cCard, rCard, srCard, urCard]) {
      const plainHtml = renderToStaticMarkup(React.createElement(CardView, { card }));
      expect(plainHtml).not.toContain('card-in-current-deck');
      expect(plainHtml).not.toContain('data-in-current-deck');
    }

    // 2. BattleBoard
    let state = createInitialGameState({
      player0Name: 'ユウキ',
      player1Name: 'ライバル',
      player0Deck: Array.from({ length: 40 }, (_, i) =>
        [cCard.id, rCard.id, srCard.id, urCard.id][i % 4]
      ),
      player1Deck: Array.from({ length: 40 }, () => cCard.id),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = applyAction(state, { type: 'MULLIGAN', playerId: 0, returnInstanceIds: [] }).state;
    state = applyAction(state, { type: 'MULLIGAN', playerId: 1, returnInstanceIds: [] }).state;

    const battleHtml = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state,
        viewerId: 0,
        mode: 'cpu',
        onAction: () => {},
        onExit: () => {},
      })
    );
    expect(battleHtml).not.toContain('card-in-current-deck');
    expect(battleHtml).not.toContain('data-in-current-deck');

    // 3. ShopView
    const shopHtml = renderToStaticMarkup(
      React.createElement(ShopView, {
        profile: createDefaultProfile(),
        onUpdateProfile: () => {},
      })
    );
    expect(shopHtml).not.toContain('card-in-current-deck');
    expect(shopHtml).not.toContain('data-in-current-deck');

    // 4. PackOpeningModal (complete & batchSummary stages) — must NOT show in-deck OR playable blue rim on SR/UR!
    const packInfo = PACK_INFO_MAP.standard;
    const samplePack: OpeningPackItem = {
      packType: 'standard',
      packName: packInfo.name,
      shortName: packInfo.shortName,
      subtitle: packInfo.subtitle,
      gradient: packInfo.gradient,
      border: packInfo.border,
      pulled: [
        { card: cCard, isNew: false, newCount: 2 },
        { card: rCard, isNew: false, newCount: 1 },
        { card: srCard, isNew: true, newCount: 1 },
        { card: urCard, isNew: true, newCount: 1 },
        { card: cCard, isNew: false, newCount: 3 },
      ],
    };

    const packCompleteHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [samplePack],
        onClose: () => {},
        initialStage: 'complete',
      })
    );
    expect(packCompleteHtml).not.toContain('card-in-current-deck');
    expect(packCompleteHtml).not.toContain('data-in-current-deck');
    expect(packCompleteHtml).not.toMatch(/class="tcg-card[^"]*\bplayable\b/);

    const packBatchHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [samplePack, samplePack],
        onClose: () => {},
        initialStage: 'batchSummary',
      })
    );
    expect(packBatchHtml).not.toContain('card-in-current-deck');
    expect(packBatchHtml).not.toContain('data-in-current-deck');
    expect(packBatchHtml).not.toMatch(/class="tcg-card[^"]*\bplayable\b/);

    // 5. CSS rule check
    expect(INDEX_CSS).toContain('.tcg-card.card-in-current-deck');
  });
});

describe('ShopView Drop Rate Details Modal Unclipped Scroll Layout', () => {
  it('renders dedicated scrollable modal body with all UR/SR/R/C groups and every card unclipped across 120-card standard and 40-card color packs', () => {
    const profile = createDefaultProfile();

    for (const packId of ['standard', 'red_blue'] as const) {
      const rates = getPackDropRates(packId);
      const html = renderToStaticMarkup(
        React.createElement(ShopView, {
          profile,
          onUpdateProfile: () => {},
          initialRateModalPack: packId,
        })
      );

      expect(html).toContain('data-testid="pack-rate-modal"');
      expect(html).toContain('data-testid="pack-rate-modal-body"');
      expect(html).toContain('class="pack-rate-modal-body"');
      expect(html).toContain('class="pack-rate-rarity-filters"');

      // All 4 rarity groups (UR / SR / R / C) render in full by default
      for (const rarity of ['UR', 'SR', 'R', 'C'] as const) {
        expect(html).toContain(`data-rate-rarity-group="${rarity}"`);
      }

      // Exact count of card rows matches every card in the pack pool (120 for standard, 40 for color packs)
      const rowMatches = html.match(/class="pack-rate-card-row"/g) ?? [];
      expect(rowMatches.length).toBe(rates.totalCardsInPool);
      expect(html).not.toContain('SOUL MEMORY');
      expect(html).not.toContain('メモリー');
    }
  });

  it('enforces unclipped flex-column modal body scrolling and non-shrinking overflow-visible rarity groups in CSS', () => {
    const modalBlock = INDEX_CSS.match(/\.pack-rate-modal\s*\{[^}]*\}/)?.[0] ?? '';
    expect(modalBlock).toContain('display: flex');
    expect(modalBlock).toContain('flex-direction: column');
    expect(modalBlock).toContain('max-height: 88vh');

    const bodyBlock = INDEX_CSS.match(/\.pack-rate-modal-body\s*\{[^}]*\}/)?.[0] ?? '';
    expect(bodyBlock).toMatch(/flex:\s*1\b/);
    expect(bodyBlock).toContain('min-height: 0');
    expect(bodyBlock).toContain('overflow-y: auto');

    const groupsBlock = INDEX_CSS.match(/\.pack-rate-card-groups\s*\{[^}]*\}/)?.[0] ?? '';
    expect(groupsBlock).toContain('overflow: visible');
    expect(groupsBlock).not.toContain('max-height: 300px');

    const groupBlock = INDEX_CSS.match(/\.pack-rate-card-group\s*\{[^}]*\}/)?.[0] ?? '';
    expect(groupBlock).toContain('flex-shrink: 0');
    expect(groupBlock).toContain('height: auto');
    expect(groupBlock).toContain('overflow: visible');
  });
});

describe('Shadowverse Full-Art CSS & Universal Long-Press Card Inspector Across All Screens', () => {
  it('defines edge-to-edge full-art backdrop and high-z-index CardInspectorModal rules in src/index.css', () => {
    expect(INDEX_CSS).toContain('.card-art-frame.card-full-art-bg');
    expect(INDEX_CSS).toContain('.card-full-art-top');
    expect(INDEX_CSS).toContain('.card-full-art-footer');
    expect(INDEX_CSS).toContain('.card-inspector-backdrop');
    expect(INDEX_CSS).toContain('.card-inspector-card');
    expect(INDEX_CSS).toContain('.card-inspector-layout');

    const bgBlock = INDEX_CSS.match(/\.card-art-frame\.card-full-art-bg\s*\{[^}]*\}/)?.[0] ?? '';
    expect(bgBlock).toContain('position: absolute');
    expect(bgBlock).toContain('inset: 0');
    expect(bgBlock).toContain('width: 100%');
    expect(bgBlock).toContain('height: 100%');

    const backdropBlock = INDEX_CSS.match(/\.card-inspector-backdrop\s*\{[^}]*\}/)?.[0] ?? '';
    expect(backdropBlock).toContain('z-index: 260');
  });

  it('enforces 360ms long-press threshold, 10px move cancel, and one-shot click suppression', () => {
    expect(LONG_PRESS_DELAY_MS).toBe(360);
    expect(LONG_PRESS_MOVE_THRESHOLD_PX).toBe(10);

    let timerSeq = 1;
    const pending = new Map<number, { fn: () => void; ms: number }>();
    const setTimer = (fn: () => void, ms: number) => {
      const id = timerSeq++;
      pending.set(id, { fn, ms });
      return id as unknown as ReturnType<typeof setTimeout>;
    };
    const clearTimer = (id: ReturnType<typeof setTimeout>) => {
      pending.delete(id as unknown as number);
    };

    let fired = 0;
    const ctrl = createLongPressController({
      onLongPress: () => {
        fired += 1;
      },
      setTimer,
      clearTimer,
    });

    // Stationary hold fires at 360ms and suppresses trailing click
    ctrl.onPointerDown({ pointerId: 1, pointerType: 'touch', button: 0, clientX: 50, clientY: 50 });
    ctrl.onPointerMove({ pointerId: 1, clientX: 55, clientY: 55 }); // ~7.1px < 10px
    expect(pending.size).toBe(1);
    for (const [id, item] of [...pending.entries()]) {
      if (item.ms === 360) {
        pending.delete(id);
        item.fn();
      }
    }
    expect(fired).toBe(1);
    ctrl.onPointerEnd({ pointerId: 1 });
    expect(ctrl.consumeSuppressedClick()).toBe(true);
    expect(ctrl.consumeSuppressedClick()).toBe(false);

    // Drag >= 10px cancels long-press cleanly (protects scroll & pack swipe)
    ctrl.onPointerDown({ pointerId: 2, pointerType: 'mouse', button: 0, clientX: 100, clientY: 100 });
    ctrl.onPointerMove({ pointerId: 2, clientX: 111, clientY: 100 }); // 11px >= 10px
    expect(pending.size).toBe(0);
    expect(fired).toBe(1);
    ctrl.dispose();
  });

  it('wires universal inspectable hooks across HomeLobby (including locked cards), DeckBuilder, BattleBoard, and CardInspectorModal', () => {
    const profile = createDefaultProfile();

    // 1. HomeLobby Favorite Showcase + Picker (all mode including locked unowned cards)
    const homeHtml = renderToStaticMarkup(
      React.createElement(
        CardInspectorProvider,
        null,
        React.createElement(HomeLobby, {
          profile,
          pvpProfile: createDefaultPvpProfile('p_insp'),
          onboarding: createDefaultOnboardingState(),
          welcomeGiftClaimed: true,
          favoriteCardId: 'red_u12',
          onChangeFavoriteCard: () => {},
          onNavigate: () => {},
          onStartTutorial: () => {},
          onOpenGiftBox: () => {},
          onDismissBeginnerGuide: () => {},
          onReturnToTitle: () => {},
          initialPickerOpen: true,
          initialPickerOwnershipFilter: 'all',
        }),
        React.createElement(CardInspectorModal)
      )
    );
    expect(homeHtml).toContain('home-picker-locked-wrap');
    expect(homeHtml).toContain('data-inspectable="true"');
    expect(homeHtml).not.toContain('SOUL MEMORY');
    expect(homeHtml).not.toContain('メモリー');

    // 2. DeckBuilder catalog & sidebar deck list rows are universally inspectable
    const deckHtml = renderToStaticMarkup(
      React.createElement(
        CardInspectorProvider,
        null,
        React.createElement(DeckBuilder, {
          profile,
          onUpdateProfile: () => {},
        }),
        React.createElement(CardInspectorModal)
      )
    );
    expect(deckHtml).toContain('deck-list-row');
    expect(deckHtml).toContain('data-inspectable="true"');
    expect(deckHtml).toContain('長押し／右クリックで効果詳細');

    // 3. BattleBoard opponent units, active fields, graveyard top card, and player hand are all inspectable
    const urUnit = ALL_CARDS.find((c) => c.id === 'red_u05')!;
    const urField = ALL_CARDS.find((c) => c.id === 'blue_f03')!;
    let state = createInitialGameState({
      player0Name: 'ユウキ',
      player1Name: 'ライバル',
      player0Deck: Array.from({ length: 40 }, () => urUnit.id),
      player1Deck: Array.from({ length: 40 }, () => urUnit.id),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = applyAction(state, { type: 'MULLIGAN', playerId: 0, returnInstanceIds: [] }).state;
    state = applyAction(state, { type: 'MULLIGAN', playerId: 1, returnInstanceIds: [] }).state;
    state.players[1].battlefield.push({
      instanceId: 'opp_musashi',
      cardId: urUnit.id,
      owner: 1,
      tapped: false,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 0,
      turnPowerMod: 0,
      grantedKeywords: [],
    });
    state.players[1].fieldZone.push({
      instanceId: 'opp_field_1',
      cardId: urField.id,
      owner: 1,
    });
    state.players[0].graveyard.push({
      instanceId: 'my_grave_1',
      cardId: urUnit.id,
      owner: 0,
    });

    const battleHtml = renderToStaticMarkup(
      React.createElement(
        CardInspectorProvider,
        null,
        React.createElement(BattleBoard, {
          state,
          viewerId: 0,
          mode: 'cpu',
          onAction: () => {},
          onExit: () => {},
        }),
        React.createElement(CardInspectorModal)
      )
    );
    expect(battleHtml).toContain('data-full-art="true"');
    expect(battleHtml).toContain('data-inspectable="true"');
    expect(battleHtml).toContain('剣豪・武蔵');
    expect(battleHtml).toContain('星辰の天文台');
    expect(battleHtml).not.toContain('SOUL MEMORY');
    expect(battleHtml).not.toContain('メモリー');
  });
});
