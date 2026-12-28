import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ALL_CARDS } from '../shared/cards';
import { soundEngine } from '../src/audio/sound';
import {
  DEFAULT_UPGRADE_CHANCE,
  getDowngradedAuraRarity,
  getHighestRarity,
  getPackAuraMeta,
  OpeningPackItem,
  PackOpeningModal,
  playRarityFlipSfx,
  preparePackCardSlots,
} from '../src/components/PackOpeningModal';
import { ShopView } from '../src/components/ShopView';
import { SpiralTowerView } from '../src/components/SpiralTowerView';
import {
  createDefaultProfile,
  openCardPacks,
  PACK_INFO_MAP,
  PACK_PRICE,
  PackResultCard,
} from '../src/store/collection';
import { resolveSpiralTowerMatch, startSpiralTowerRun } from '../src/store/spiralTower';

function makeSeededRng(seed = 20260401): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function makeSamplePulls(): PackResultCard[] {
  const cCard = ALL_CARDS.find((c) => c.rarity === 'C')!;
  const rCard = ALL_CARDS.find((c) => c.rarity === 'R')!;
  const srCard = ALL_CARDS.find((c) => c.rarity === 'SR')!;
  const urCard = ALL_CARDS.find((c) => c.rarity === 'UR')!;
  const cCard2 = ALL_CARDS.filter((c) => c.rarity === 'C')[1]!;
  return [
    { card: cCard, isNew: false, newCount: 3 },
    { card: cCard2, isNew: false, newCount: 2 },
    { card: rCard, isNew: true, newCount: 1 },
    { card: srCard, isNew: true, newCount: 1 },
    { card: urCard, isNew: true, newCount: 1 },
  ];
}

function makeOpeningPack(packType: 'standard' | 'red_blue' | 'green_pink' | 'white_black' = 'standard'): OpeningPackItem {
  const info = PACK_INFO_MAP[packType];
  return {
    packType,
    packName: info.name,
    shortName: info.shortName,
    subtitle: info.subtitle,
    gradient: info.gradient,
    border: info.border,
    pulled: makeSamplePulls(),
  };
}

describe('Pack Opening Logic, Multi-Pack Store & Upgrade Mechanics', () => {
  it('computes downgraded aura tiers, highest rarity, and aura metadata accurately', () => {
    expect(getDowngradedAuraRarity('C')).toBe('C');
    expect(getDowngradedAuraRarity('R')).toBe('R');
    expect(getDowngradedAuraRarity('SR')).toBe('R');
    expect(getDowngradedAuraRarity('UR')).toBe('SR');

    const pulls = makeSamplePulls();
    expect(getHighestRarity([pulls[0], pulls[1]])).toBe('C');
    expect(getHighestRarity([pulls[0], pulls[2]])).toBe('R');
    expect(getHighestRarity([pulls[0], pulls[3]])).toBe('SR');
    expect(getHighestRarity(pulls)).toBe('UR');

    expect(getPackAuraMeta('C').auraClass).toBe('aura-c');
    expect(getPackAuraMeta('R').auraClass).toBe('aura-r');
    expect(getPackAuraMeta('SR').auraClass).toBe('aura-sr');
    expect(getPackAuraMeta('UR').auraClass).toBe('aura-ur');
  });

  it('deterministically applies 昇格演出 (upgrade surprise) only to SR and UR cards', () => {
    const pulls = makeSamplePulls();

    // 100% upgrade chance -> only SR & UR upgrade; C & R never upgrade
    const alwaysUpgrade = preparePackCardSlots(pulls, () => 0.0, 1.0);
    expect(alwaysUpgrade[0]).toMatchObject({ trueRarity: 'C', initialAuraRarity: 'C', willUpgrade: false });
    expect(alwaysUpgrade[1]).toMatchObject({ trueRarity: 'C', initialAuraRarity: 'C', willUpgrade: false });
    expect(alwaysUpgrade[2]).toMatchObject({ trueRarity: 'R', initialAuraRarity: 'R', willUpgrade: false });
    expect(alwaysUpgrade[3]).toMatchObject({ trueRarity: 'SR', initialAuraRarity: 'R', willUpgrade: true });
    expect(alwaysUpgrade[4]).toMatchObject({ trueRarity: 'UR', initialAuraRarity: 'SR', willUpgrade: true });

    // 0% upgrade chance -> all cards show true rarity aura immediately
    const neverUpgrade = preparePackCardSlots(pulls, () => 0.0, 0.0);
    expect(neverUpgrade.every((s) => !s.willUpgrade && s.initialAuraRarity === s.trueRarity)).toBe(true);

    // Default upgrade chance (~30%) produces realistic ~25-35% upgrades over many rolls
    expect(DEFAULT_UPGRADE_CHANCE).toBeGreaterThanOrEqual(0.25);
    expect(DEFAULT_UPGRADE_CHANCE).toBeLessThanOrEqual(0.35);
    const rng = makeSeededRng(12345);
    let upgradeCount = 0;
    const trials = 400;
    for (let i = 0; i < trials; i++) {
      const slots = preparePackCardSlots([pulls[4]], rng);
      if (slots[0].willUpgrade) upgradeCount++;
    }
    expect(upgradeCount).toBeGreaterThan(80);
    expect(upgradeCount).toBeLessThan(160);
  });

  it('supports multi-pack purchase via openCardPacks with exact coin deduction and collection persistence', () => {
    const baseProfile = { ...createDefaultProfile(), coins: 650 };
    const totalBefore = Object.values(baseProfile.ownedCards).reduce((a, b) => a + b, 0);

    // Insufficient coins for 7 packs
    expect(openCardPacks(baseProfile, 'standard', 7, makeSeededRng(1))).toBeNull();

    // Buy 5 packs (500 coins, 25 cards)
    const res = openCardPacks(baseProfile, 'red_blue', 5, makeSeededRng(99));
    expect(res).not.toBeNull();
    expect(res!.nextProfile.coins).toBe(650 - PACK_PRICE * 5);
    expect(res!.packs.length).toBe(5);
    const totalAfter = Object.values(res!.nextProfile.ownedCards).reduce((a, b) => a + b, 0);
    expect(totalAfter).toBe(totalBefore + 25);

    for (const pack of res!.packs) {
      expect(pack.packType).toBe('red_blue');
      expect(pack.pulled.length).toBe(5);
      expect(['R', 'SR', 'UR']).toContain(pack.pulled[4].card.rarity);
    }
  });
});

describe('PackOpeningModal SSR Rendering Across All Stages', () => {
  it('renders Stage 1 (sealed) with foil pack, tear trigger, and skip button without legacy branding', () => {
    const html = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [makeOpeningPack('standard')],
        onClose: () => {},
        contextLabel: 'パックショップ',
        initialStage: 'sealed',
      })
    );

    expect(html).toContain('data-pack-stage="sealed"');
    expect(html).toContain('ソウルエナジー基本パック');
    expect(html).toContain('スワイプまたはクリックで開封');
    expect(html).toContain('開封する / スラッシュ！');
    expect(html).toContain('スキップ（一気に結果を見る）');
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');
  });

  it('renders Stage 2 (revealing) with face-down CardBacks, rarity auras, upgrade metadata, and NEW! badges', () => {
    // Force upgrade on SR & UR so SR shows aura-r (willUpgrade=true) and UR shows aura-sr (willUpgrade=true)
    const html = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [makeOpeningPack('red_blue')],
        onClose: () => {},
        initialStage: 'revealing',
        initialRevealedIndices: [2], // reveal R card (isNew: true) while keeping others face-down
        rng: () => 0.05,
        upgradeChance: 1.0,
      })
    );

    expect(html).toContain('data-pack-stage="revealing"');
    expect(html).toContain('data-card-back="true"');
    expect(html).toContain('aura-c');
    expect(html).toContain('aura-r');
    expect(html).toContain('aura-sr');
    expect(html).toContain('data-will-upgrade="true"');
    expect(html).toContain('すべて一気にめくる');
    expect(html).toContain('★ NEW!');

    // Without upgrades, UR card directly shows aura-ur while face-down
    const noUpgradeHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [makeOpeningPack('standard')],
        onClose: () => {},
        initialStage: 'revealing',
        upgradeChance: 0.0,
      })
    );
    expect(noUpgradeHtml).toContain('aura-ur');
    expect(noUpgradeHtml).not.toContain('data-will-upgrade="true"');
  });

  it('renders Stage 3 (complete) for both single-pack (with buy-again) and multi-pack queue', () => {
    const singleHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [makeOpeningPack('green_pink')],
        onClose: () => {},
        onBuyAgain: () => {},
        buyAgainLabel: 'もう一度引く (100コイン)',
        initialStage: 'complete',
      })
    );
    expect(singleHtml).toContain('data-pack-stage="complete"');
    expect(singleHtml).toContain('もう一度引く (100コイン)');
    expect(singleHtml).toContain('閉じる');
    expect(singleHtml).toContain('★ NEW! 3枚');

    const multiPacks = [
      makeOpeningPack('standard'),
      makeOpeningPack('red_blue'),
      makeOpeningPack('green_pink'),
      makeOpeningPack('white_black'),
    ];
    const multiCompleteHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: multiPacks,
        onClose: () => {},
        contextLabel: '螺旋の塔 完全制覇報酬',
        initialStage: 'complete',
        initialPackIndex: 0,
      })
    );
    expect(multiCompleteHtml).toContain('PACK 1 / 4');
    expect(multiCompleteHtml).toContain('次のパックを開封 (残り3パック)');
    expect(multiCompleteHtml).toContain('残りをまとめて結果表示');

    const batchHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: multiPacks,
        onClose: () => {},
        initialStage: 'batchSummary',
      })
    );
    expect(batchHtml).toContain('data-pack-stage="batchSummary"');
    expect(batchHtml).toContain('全4パック 開封結果まとめ（計 20枚）');
    expect(batchHtml).toContain('PACK 4 / 4');
  });
});

describe('Pack Opening Web Audio SFX Node/SSR Safety', () => {
  it('executes all 6 pack SFX methods and playRarityFlipSfx without throwing in Node/SSR', () => {
    const prevMuted = soundEngine.getSettings().seMuted;
    try {
      // Unmuted in Node (no window/AudioContext)
      if (soundEngine.getSettings().seMuted) {
        soundEngine.toggleSeMute();
      }
      expect(() => soundEngine.playPackTear()).not.toThrow();
      expect(() => soundEngine.playPackFlipC()).not.toThrow();
      expect(() => soundEngine.playPackFlipR()).not.toThrow();
      expect(() => soundEngine.playPackFlipSR()).not.toThrow();
      expect(() => soundEngine.playPackFlipUR()).not.toThrow();
      expect(() => soundEngine.playPackUpgrade()).not.toThrow();

      expect(() => playRarityFlipSfx('C')).not.toThrow();
      expect(() => playRarityFlipSfx('R')).not.toThrow();
      expect(() => playRarityFlipSfx('SR')).not.toThrow();
      expect(() => playRarityFlipSfx('UR')).not.toThrow();

      // Muted
      soundEngine.toggleSeMute();
      expect(soundEngine.getSettings().seMuted).toBe(true);
      expect(() => soundEngine.playPackTear()).not.toThrow();
      expect(() => soundEngine.playPackFlipUR()).not.toThrow();
      expect(() => soundEngine.playPackUpgrade()).not.toThrow();
    } finally {
      if (soundEngine.getSettings().seMuted !== prevMuted) {
        soundEngine.toggleSeMute();
      }
    }
  });
});

describe('ShopView & SpiralTowerView Integration SSR Checks', () => {
  it('renders ShopView cleanly with 1-pack and 5-pack purchase options', () => {
    const profile = { ...createDefaultProfile(), coins: 600 };
    const html = renderToStaticMarkup(
      React.createElement(ShopView, {
        profile,
        onUpdateProfile: () => {},
      })
    );
    expect(html).toContain('カードパックショップ');
    expect(html).toContain('1パック開封 (100コイン)');
    expect(html).toContain('5パックまとめ買い (500コイン)');
    expect(html).toContain('ソウルエナジー基本パック');
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');
  });

  it('renders SpiralTowerView reward pack opening showcase cleanly on 5-win clear', () => {
    const rng = makeSeededRng(888);
    let profile = { ...createDefaultProfile(), coins: 500 };
    const started = startSpiralTowerRun(profile, profile.activeDeckId, rng);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    profile = started.nextProfile;

    let outcome = resolveSpiralTowerMatch(profile, true, rng)!.outcome;
    profile = resolveSpiralTowerMatch(started.nextProfile, true, rng)!.nextProfile;
    for (let i = 0; i < 4; i++) {
      const step = resolveSpiralTowerMatch(profile, true, rng)!;
      profile = step.nextProfile;
      outcome = step.outcome;
    }
    expect(outcome.status).toBe('cleared');

    const html = renderToStaticMarkup(
      React.createElement(SpiralTowerView, {
        profile,
        recentOutcome: outcome,
        onDismissOutcome: () => {},
        onSelectDeck: () => {},
        onUpdateProfile: () => {},
        onStartFloorBattle: () => {},
      })
    );
    expect(html).toContain('螺旋の塔 完全制覇！');
    expect(html).toContain('報酬パックを開封する（4パック）');
    expect(html).toContain('PACK 1 / 4');
    expect(html).toContain('PACK 4 / 4');
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');
  });
});
