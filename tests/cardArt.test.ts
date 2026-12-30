import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ALL_CARDS, CARD_MAP } from '../shared/cards';
import { applyAction, canPlayCard, createInitialGameState } from '../shared/engine';
import {
  CARD_ART_REGISTRY,
  getCardArt,
  getRegisteredCardArtIds,
  hasCardArt,
} from '../src/assets/cardArt';
import { BattleBoard } from '../src/components/BattleBoard';
import { CardInspectorProvider } from '../src/components/CardInspectorContext';
import { CardInspectorModal } from '../src/components/CardInspectorModal';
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

describe('Card Rename (red_u05 -> 剣豪・武蔵), Red Soul Buffs & Shadowverse Full-Art Card System (12/12 UR)', () => {
  it('renames red_u05 to 剣豪・武蔵 (soulReq red:5) and buffs red_u04 (soulReq red:4) with zero stale 剣豪武蔵/スカーレット references', () => {
    const musashi = CARD_MAP['red_u05'];
    expect(musashi).toBeDefined();
    expect(musashi).toMatchObject({
      id: 'red_u05',
      name: '剣豪・武蔵',
      color: 'red',
      cardClass: 'ファイター',
      type: 'unit',
      cost: 5,
      power: 30,
      soulReq: { red: 5 },
      rarity: 'UR',
      text: '能力なし',
      keywords: [],
      effects: [],
      passives: [],
    });
    expect(musashi.flavor).toContain('剣豪');

    const berserker = CARD_MAP['red_u04'];
    expect(berserker).toBeDefined();
    expect(berserker).toMatchObject({
      id: 'red_u04',
      name: '覇王の狂戦士',
      color: 'red',
      cardClass: 'ファイター',
      type: 'unit',
      cost: 4,
      power: 20,
      soulReq: { red: 4 },
      rarity: 'R',
      text: '能力なし',
      keywords: [],
      effects: [],
      passives: [],
    });

    expect(ALL_CARDS.length).toBe(120);

    for (const card of ALL_CARDS) {
      expect(card.name).not.toContain('スカーレット');
      expect(card.name).not.toContain('剣豪武蔵');
      expect(card.text).not.toContain('スカーレット');
      expect(card.text).not.toContain('剣豪武蔵');
      expect(card.flavor ?? '').not.toContain('スカーレット');
      expect(card.flavor ?? '').not.toContain('剣豪武蔵');
    }

    const cardsTs = fs.readFileSync(
      path.resolve(__dirname, '../shared/cards.ts'),
      'utf8'
    );
    expect(cardsTs).not.toContain('スカーレット');
    expect(cardsTs).not.toContain('剣豪スカーレット');
    expect(cardsTs).not.toContain('剣豪武蔵');

    // Gameplay soul threshold verification:
    // red_u04 blocked at Red 3, playable at Red 4; red_u05 blocked at Red 4, playable at Red 5
    let state = createInitialGameState({
      player0Name: 'P0',
      player1Name: 'P1',
      player0Deck: ['red_u04', 'red_u05', ...Array.from({ length: 38 }, () => 'red_u01')],
      player1Deck: Array.from({ length: 40 }, () => 'red_u01'),
      firstPlayer: 0,
      skipShuffle: true,
    });
    state = applyAction(state, { type: 'MULLIGAN', playerId: 0, returnInstanceIds: [] }).state;
    state = applyAction(state, { type: 'MULLIGAN', playerId: 1, returnInstanceIds: [] }).state;
    state.memory = 5;

    const u04Id = state.players[0].hand.find((c) => c.cardId === 'red_u04')!.instanceId;
    const u05Id = state.players[0].hand.find((c) => c.cardId === 'red_u05')!.instanceId;

    // 3 Red souls -> both blocked
    for (let i = 0; i < 3; i++) {
      state.players[0].soulZone.push({ instanceId: `rs_${i}`, cardId: 'red_u01', owner: 0 });
    }
    expect(canPlayCard(state, 0, u04Id).ok).toBe(false);
    expect(canPlayCard(state, 0, u05Id).ok).toBe(false);

    // 4 Red souls -> red_u04 playable, red_u05 still blocked
    state.players[0].soulZone.push({ instanceId: 'rs_3', cardId: 'red_u01', owner: 0 });
    expect(canPlayCard(state, 0, u04Id).ok).toBe(true);
    expect(canPlayCard(state, 0, u05Id).ok).toBe(false);

    // 5 Red souls -> both playable!
    state.players[0].soulZone.push({ instanceId: 'rs_4', cardId: 'red_u01', owner: 0 });
    expect(canPlayCard(state, 0, u04Id).ok).toBe(true);
    expect(canPlayCard(state, 0, u05Id).ok).toBe(true);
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

  it('renders Shadowverse-style Full-Art CardView SSR for all 12 UR cards (omitting inline ability text box) and readable fallback for unillustrated cards', () => {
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
      expect(html).toContain('full-art');
      expect(html).toContain('data-has-art="true"');
      expect(html).toContain('data-full-art="true"');
      expect(html).toContain('data-inspectable="true"');
      expect(html).toContain('card-art-frame card-full-art-bg');
      expect(html).toContain('card-full-art-top');
      expect(html).toContain('card-full-art-footer');
      expect(html).toContain('<img');
      expect(html).toContain('src="/cards/red_u05.jpg"');
      expect(html).toContain('alt="剣豪・武蔵"');
      expect(html).toContain('object-position:50% 24%');
      expect(html).toContain('card-rarity-ur');
      expect(html).toContain('cost-orb');
      expect(html).toContain('soul-pip');
      expect(html).toContain('赤5');
      expect(html).toContain('ファイター');
      expect(html).toContain('P 30');
      // Shadowverse full-art face omits inline ability text box!
      expect(html).not.toContain('card-text-box');
      expect(html).not.toContain('card-in-current-deck');
      if (size !== 'normal') {
        expect(html).toContain(size);
      }
    }

    // All 12 UR cards (Batch 1 + Batch 2) render full-art edge-to-edge without inline ability text box
    for (const id of ALL_UR_IDS) {
      const card = CARD_MAP[id];
      const art = getCardArt(id)!;
      const html = renderToStaticMarkup(React.createElement(CardView, { card }));
      expect(html).toContain('has-art');
      expect(html).toContain('full-art');
      expect(html).toContain('data-has-art="true"');
      expect(html).toContain('data-full-art="true"');
      expect(html).toContain('card-art-frame card-full-art-bg');
      expect(html).toContain('<img');
      expect(html).toContain(`src="/cards/${id}.jpg"`);
      expect(html).toContain(`alt="${card.name}"`);
      expect(html).toContain(`object-position:${art.objectPosition}`);
      expect(html).toContain('card-rarity-ur');
      expect(html).not.toContain('card-text-box');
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
        expect(html).toContain('full-art');
        expect(html).not.toContain('card-text-box');
        if (sample.expectPower) {
          expect(html).toContain('power-badge');
        } else {
          expect(html).not.toContain('power-badge');
        }
      }
    }

    // Unillustrated card renders readable fallback with .card-text-box, no <img>, and universal long-press support
    const apprentice = CARD_MAP['red_u01'];
    const unillustratedHtml = renderToStaticMarkup(
      React.createElement(CardView, { card: apprentice })
    );
    expect(unillustratedHtml).toContain('紅蓮の徒弟');
    expect(unillustratedHtml).toContain('card-text-box');
    expect(unillustratedHtml).toContain('data-inspectable="true"');
    expect(unillustratedHtml).toContain('long-pressable');
    expect(unillustratedHtml).not.toContain('<img');
    expect(unillustratedHtml).not.toContain('card-art-frame');
    expect(unillustratedHtml).not.toContain('data-has-art');
    expect(unillustratedHtml).not.toContain('data-full-art');
  });

  it('renders CardInspectorModal with full-art showcase, full ability text, flavor, live battle stats, and status badges', () => {
    const sage = CARD_MAP['blue_u12'];
    const inspectorHtml = renderToStaticMarkup(
      React.createElement(
        CardInspectorProvider,
        {
          initialInspected: {
            card: sage,
            unit: {
              instanceId: 'u_sage_live',
              cardId: 'blue_u12',
              owner: 1,
              tapped: true,
              skipNextUntap: true,
              summoningSick: false,
              powerMod: 4,
              turnPowerMod: -2,
              grantedKeywords: ['ブロッカー'],
            },
            effectiveCost: 4,
            effectivePower: 22,
            effectiveKeywords: ['オーバーフロー', 'ブロッカー'],
            powerBreakdown: { base: 20, permMod: 4, turnMod: -2, passiveMod: 0 },
            contextBadge: { label: '相手のバトル場', tone: 'enemy' },
          },
        },
        React.createElement(CardInspectorModal)
      )
    );

    expect(inspectorHtml).toContain('data-testid="card-inspector-modal"');
    expect(inspectorHtml).toContain('data-inspected-card-id="blue_u12"');
    expect(inspectorHtml).toContain('相手のバトル場');
    expect(inspectorHtml).toContain(sage.name);
    expect(inspectorHtml).toContain(sage.text);
    expect(inspectorHtml).toContain(sage.flavor!);
    expect(inspectorHtml).toContain('src="/cards/blue_u12.jpg"');
    expect(inspectorHtml).toContain('full-art');
    expect(inspectorHtml).toContain('能力・効果');
    expect(inspectorHtml).toContain('ブロッカー');
    expect(inspectorHtml).toContain('オーバーフロー');
    expect(inspectorHtml).toContain('タップ中');
    expect(inspectorHtml).toContain('❄ 凍結中');
    expect(inspectorHtml).toContain('画面外クリック・ESC・×ボタンで閉じる');
    expect(inspectorHtml).not.toContain('SOUL MEMORY');
    expect(inspectorHtml).not.toContain('メモリー');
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
    expect(homeHtml).toContain('剣豪・武蔵');
    expect(homeHtml).toContain('src="/cards/red_u05.jpg"');
    expect(homeHtml).toContain('card-art-img');
    expect(homeHtml).toContain('tcg-card card-rarity-ur zoom has-art full-art');
    expect(homeHtml).toContain('home-ace-card-native');
    expect(homeHtml).toContain('data-native-crisp="true"');
    expect(homeHtml).not.toContain('home-ace-card-scale');

    // Verify CSS uses native crisp sizing for Favorite Ace without blurry upscale transform
    const cssSrc = fs.readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf8');
    expect(cssSrc).not.toContain('.home-ace-card-scale');
    expect(cssSrc).toContain('.home-ace-card-stage .tcg-card.zoom');
    expect(cssSrc).toContain("[data-graphics-quality='ultra'] .card-art-img");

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
