import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ALL_CARDS, CARD_MAP } from '../shared/cards';
import { applyAction, createInitialGameState } from '../shared/engine';
import {
  CARD_ART_REGISTRY,
  getCardArt,
  getRegisteredCardArtIds,
  hasCardArt,
} from '../src/assets/cardArt';
import { BattleBoard } from '../src/components/BattleBoard';
import { CardView } from '../src/components/CardView';
import { HomeLobby } from '../src/components/HomeLobby';
import { createDefaultProfile } from '../src/store/collection';
import { createDefaultOnboardingState } from '../src/store/onboarding';
import { createDefaultPvpProfile } from '../src/store/pvpProfile';

const BATCH_1_TRUMP_UR_IDS = [
  'red_u05',
  'blue_u12',
  'green_u12',
  'pink_u12',
  'white_u12',
  'black_u12',
] as const;

const BATCH_2_UR_IDS = [
  'red_u13',
  'blue_f03',
  'green_u11',
  'pink_s05',
  'white_f03',
  'black_s05',
] as const;

const ALL_UR_IDS = [...BATCH_1_TRUMP_UR_IDS, ...BATCH_2_UR_IDS] as const;

describe('Card Rename (red_u05 -> 剣豪武蔵) & Full UR Card Artwork System (12/12 UR)', () => {
  it('renames red_u05 to 剣豪武蔵 while keeping all stats intact and leaving zero スカーレット references', () => {
    const musashi = CARD_MAP['red_u05'];
    expect(musashi).toBeDefined();
    expect(musashi).toMatchObject({
      id: 'red_u05',
      name: '剣豪武蔵',
      color: 'red',
      cardClass: 'ファイター',
      type: 'unit',
      cost: 5,
      power: 30,
      soulReq: { red: 7 },
      rarity: 'UR',
      text: '能力なし',
      keywords: [],
      effects: [],
      passives: [],
    });
    expect(musashi.flavor).toContain('剣豪');
    expect(ALL_CARDS.length).toBe(120);

    for (const card of ALL_CARDS) {
      expect(card.name).not.toContain('スカーレット');
      expect(card.text).not.toContain('スカーレット');
      expect(card.flavor ?? '').not.toContain('スカーレット');
    }

    const cardsTs = fs.readFileSync(
      path.resolve(__dirname, '../shared/cards.ts'),
      'utf8'
    );
    expect(cardsTs).not.toContain('スカーレット');
    expect(cardsTs).not.toContain('剣豪スカーレット');
  });

  it('registers all 12 UR cards (Batch 1 + Batch 2) with valid physical files in public/cards/ and supports SEC fallback', () => {
    const publicDir = path.resolve(__dirname, '../public');
    const registeredIds = getRegisteredCardArtIds();
    const allUrCards = ALL_CARDS.filter((c) => c.rarity === 'UR');

    expect(allUrCards).toHaveLength(12);
    expect(registeredIds.length).toBeGreaterThanOrEqual(12);
    expect(new Set(ALL_UR_IDS)).toEqual(new Set(allUrCards.map((c) => c.id)));

    for (const card of allUrCards) {
      const id = card.id;
      expect(CARD_ART_REGISTRY[id]).toBeDefined();
      expect(registeredIds).toContain(id);
      expect(hasCardArt(id)).toBe(true);
      const art = getCardArt(id);
      expect(art).not.toBeNull();
      expect(art!.src).toBe(`/cards/${id}.jpg`);
      expect(art!.objectPosition).toBeTruthy();

      // SEC variant falls back cleanly to normal art when secSrc is not yet added
      const secFallback = getCardArt(id, 'sec');
      expect(secFallback).toEqual(art);
    }

    // Every registered card art ID must map to an existing card & non-empty JPEG file on disk
    for (const [cardId, entry] of Object.entries(CARD_ART_REGISTRY)) {
      expect(CARD_MAP[cardId]).toBeDefined();
      const relPath = entry.src.replace(/^\/+/, '');
      const fullPath = path.join(publicDir, relPath);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(10_000);
      const header = fs.readFileSync(fullPath).subarray(0, 3);
      expect(header[0]).toBe(0xff);
      expect(header[1]).toBe(0xd8);
      expect(header[2]).toBe(0xff);
    }

    // Unillustrated & unknown cards return null cleanly
    expect(hasCardArt('red_u01')).toBe(false);
    expect(getCardArt('red_u01')).toBeNull();
    expect(getCardArt('non_existent_card')).toBeNull();
  });

  it('renders CardView SSR with <img> for all 12 UR cards across unit, spell, and field types, and without <img> for unillustrated cards', () => {
    const musashi = CARD_MAP['red_u05'];
    const sizes = ['normal', 'compact', 'mini', 'zoom'] as const;

    for (const size of sizes) {
      const html = renderToStaticMarkup(
        React.createElement(CardView, {
          card: musashi,
          size,
        })
      );
      expect(html).toContain('has-art');
      expect(html).toContain('data-has-art="true"');
      expect(html).toContain('card-art-frame');
      expect(html).toContain('<img');
      expect(html).toContain('src="/cards/red_u05.jpg"');
      expect(html).toContain('alt="剣豪武蔵"');
      expect(html).toContain('object-position:50% 24%');
      expect(html).toContain('card-rarity-ur');
      expect(html).not.toContain('card-in-current-deck');
      if (size !== 'normal') {
        expect(html).toContain(size);
      }
    }

    // All 12 UR cards (Batch 1 + Batch 2) render their respective image paths and framing
    for (const id of ALL_UR_IDS) {
      const card = CARD_MAP[id];
      const art = getCardArt(id)!;
      const html = renderToStaticMarkup(React.createElement(CardView, { card }));
      expect(html).toContain('has-art');
      expect(html).toContain('data-has-art="true"');
      expect(html).toContain('card-art-frame');
      expect(html).toContain('<img');
      expect(html).toContain(`src="/cards/${id}.jpg"`);
      expect(html).toContain(`alt="${card.name}"`);
      expect(html).toContain(`object-position:${art.objectPosition}`);
      expect(html).toContain('card-rarity-ur');
    }

    // Explicit SSR verification across unit, spell, and field illustrated cards in all sizes
    const typedSamples = [
      { id: 'red_u13', typeLabel: 'ユニット', expectPower: true },
      { id: 'green_u11', typeLabel: 'ユニット', expectPower: true },
      { id: 'pink_s05', typeLabel: 'スペル', expectPower: false },
      { id: 'black_s05', typeLabel: 'スペル', expectPower: false },
      { id: 'blue_f03', typeLabel: 'フィールド', expectPower: false },
      { id: 'white_f03', typeLabel: 'フィールド', expectPower: false },
    ] as const;

    for (const sample of typedSamples) {
      const card = CARD_MAP[sample.id];
      for (const size of sizes) {
        const html = renderToStaticMarkup(
          React.createElement(CardView, { card, size })
        );
        expect(html).toContain('<img');
        expect(html).toContain(`src="/cards/${sample.id}.jpg"`);
        expect(html).toContain(`alt="${card.name}"`);
        expect(html).toContain(sample.typeLabel);
        expect(html).toContain('has-art');
        if (sample.expectPower) {
          expect(html).toContain('power-badge');
        } else {
          expect(html).not.toContain('power-badge');
        }
      }
    }

    // Unillustrated card renders cleanly without <img> or card-art-frame
    const apprentice = CARD_MAP['red_u01'];
    const unillustratedHtml = renderToStaticMarkup(
      React.createElement(CardView, { card: apprentice })
    );
    expect(unillustratedHtml).toContain('紅蓮の徒弟');
    expect(unillustratedHtml).not.toContain('<img');
    expect(unillustratedHtml).not.toContain('card-art-frame');
    expect(unillustratedHtml).not.toContain('data-has-art');
  });

  it('renders artwork cleanly in HomeLobby Favorite Ace Showcase and BattleBoard (hand, battlefield, graveyard)', () => {
    const baseProfile = createDefaultProfile();
    const profileWithMusashi = {
      ...baseProfile,
      ownedCards: { ...baseProfile.ownedCards, red_u05: 1 },
    };

    const homeHtml = renderToStaticMarkup(
      React.createElement(HomeLobby, {
        profile: profileWithMusashi,
        pvpProfile: createDefaultPvpProfile('p_art_test'),
        onboarding: createDefaultOnboardingState(),
        welcomeGiftClaimed: true,
        favoriteCardId: 'red_u05',
        onChangeFavoriteCard: () => {},
        onNavigate: () => {},
        onStartTutorial: () => {},
        onOpenGiftBox: () => {},
        onDismissBeginnerGuide: () => {},
        onReturnToTitle: () => {},
      })
    );
    expect(homeHtml).toContain('剣豪武蔵');
    expect(homeHtml).toContain('src="/cards/red_u05.jpg"');
    expect(homeHtml).toContain('tcg-card card-rarity-ur zoom has-art');

    // BattleBoard with illustrated units in hand, battlefield, and graveyard
    let state = createInitialGameState({
      player0Name: 'ユウキ',
      player1Name: 'ライバル',
      player0Deck: Array.from({ length: 40 }, (_, i) =>
        i % 2 === 0 ? 'red_u05' : 'blue_u12'
      ),
      player1Deck: Array.from({ length: 40 }, () => 'black_u12'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = applyAction(state, { type: 'MULLIGAN', playerId: 0, returnInstanceIds: [] }).state;
    state = applyAction(state, { type: 'MULLIGAN', playerId: 1, returnInstanceIds: [] }).state;
    state.players[0].battlefield.push({
      instanceId: 'u_musashi_bf',
      cardId: 'red_u05',
      owner: 0,
      tapped: false,
      skipNextUntap: false,
      summoningSick: false,
      powerMod: 0,
      turnPowerMod: 0,
      grantedKeywords: [],
    });
    state.players[0].graveyard.push({
      instanceId: 'g_hades',
      cardId: 'black_u12',
      owner: 0,
    });

    const boardHtml = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state,
        viewerId: 0,
        mode: 'cpu',
        onAction: () => {},
        onExit: () => {},
      })
    );
    expect(boardHtml).toContain('src="/cards/red_u05.jpg"');
    expect(boardHtml).toContain('src="/cards/blue_u12.jpg"');
    expect(boardHtml).toContain('src="/cards/black_u12.jpg"');
    expect(boardHtml).toContain('grave-top-art');
  });

  it('serves JPEG/WEBP static card artwork MIME types in server/index.ts', () => {
    const serverSrc = fs.readFileSync(
      path.resolve(__dirname, '../server/index.ts'),
      'utf8'
    );
    expect(serverSrc).toContain("'.jpg': 'image/jpeg'");
    expect(serverSrc).toContain("'.jpeg': 'image/jpeg'");
    expect(serverSrc).toContain("'.webp': 'image/webp'");
  });
});
