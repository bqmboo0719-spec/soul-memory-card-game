import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ALL_CARDS } from '../shared/cards';
import { soundEngine } from '../src/audio/sound';
import {
  CardSlotHitBox,
  collectSwipeFlipIndices,
  DEFAULT_UPGRADE_CHANCE,
  determinePackIntroPlan,
  evaluatePackHorizontalSweep,
  findHitPackCardIndex,
  getDowngradedAuraRarity,
  getHighestRarity,
  getIntroBeatCopy,
  getIntroVisualTierForBeat,
  getPackAuraMeta,
  isPackGesturePointerPressed,
  OpeningPackItem,
  PACK_DRAG_TEAR_THRESHOLD_PX,
  PACK_INTRO_DURATION_MS,
  PACK_INTRO_REDUCED_DURATION_MS,
  PACK_INTRO_UR_DIRECT_CHANCE,
  PackOpeningModal,
  playRarityFlipSfx,
  preparePackCardSlots,
  shouldTriggerCardSweepFlip,
} from '../src/components/PackOpeningModal';
import { ShopView } from '../src/components/ShopView';
import { SpiralTowerView } from '../src/components/SpiralTowerView';
import {
  createDefaultProfile,
  getPackDropRates,
  getPackPool,
  MULTI_PACK_COUNT,
  MULTI_PACK_PRICE,
  openCardPack,
  openCardPacks,
  PACK_CATALOG,
  PACK_GUARANTEED_SLOT_PERCENT,
  PACK_INFO_MAP,
  PACK_NORMAL_SLOT_PERCENT,
  PACK_PRICE,
  PackResultCard,
  rollPackCards,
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

  it('enforces 1-pack (150 coins) and 10-pack (1500 coins) pricing with exact deduction and collection persistence', () => {
    expect(PACK_PRICE).toBe(150);
    expect(MULTI_PACK_COUNT).toBe(10);
    expect(MULTI_PACK_PRICE).toBe(1500);

    // 1-pack purchase: fails cleanly below 150 coins, succeeds at 150 coins and adds 5 cards
    const tooPoorForSingle = { ...createDefaultProfile(), coins: 149 };
    expect(openCardPack(tooPoorForSingle, 'standard', makeSeededRng(1))).toBeNull();
    expect(openCardPacks(tooPoorForSingle, 'standard', 1, makeSeededRng(1))).toBeNull();

    const exactSingle = { ...createDefaultProfile(), coins: 150 };
    const totalBeforeSingle = Object.values(exactSingle.ownedCards).reduce((a, b) => a + b, 0);
    const singleRes = openCardPack(exactSingle, 'standard', makeSeededRng(7));
    expect(singleRes).not.toBeNull();
    expect(singleRes!.nextProfile.coins).toBe(0);
    expect(singleRes!.pulled.length).toBe(5);
    expect(['R', 'SR', 'UR']).toContain(singleRes!.pulled[4].card.rarity);
    const totalAfterSingle = Object.values(singleRes!.nextProfile.ownedCards).reduce(
      (a, b) => a + b,
      0
    );
    expect(totalAfterSingle).toBe(totalBeforeSingle + 5);

    // 10-pack purchase: fails cleanly below 1500 coins, succeeds at >= 1500 coins and adds 50 cards
    const tooPoorForTen = { ...createDefaultProfile(), coins: 1499 };
    expect(openCardPacks(tooPoorForTen, 'red_blue', MULTI_PACK_COUNT, makeSeededRng(2))).toBeNull();

    const baseProfile = { ...createDefaultProfile(), coins: 1650 };
    const totalBefore = Object.values(baseProfile.ownedCards).reduce((a, b) => a + b, 0);

    const res = openCardPacks(baseProfile, 'red_blue', MULTI_PACK_COUNT, makeSeededRng(99));
    expect(res).not.toBeNull();
    expect(res!.nextProfile.coins).toBe(1650 - MULTI_PACK_PRICE);
    expect(res!.nextProfile.coins).toBe(150);
    expect(res!.packs.length).toBe(10);
    const totalAfter = Object.values(res!.nextProfile.ownedCards).reduce((a, b) => a + b, 0);
    expect(totalAfter).toBe(totalBefore + 50);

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
    expect(html).toContain('クリックしたまま横にドラッグ／スワイプして開封（クリックも可）');
    expect(html).not.toContain('なぞって');
    expect(html).toContain('pack-tear-arrow');
    expect(html).toContain('pack-tear-cutline-glow');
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
    expect(html).toContain('クリックしたまま横にドラッグ／スワイプして連続開封！（クリックも可）');
    expect(html).not.toContain('マウスでなぞって');
    for (let idx = 0; idx < 5; idx++) {
      expect(html).toContain(`data-pack-card-index="${idx}"`);
    }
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

  it('renders Stage 3 (complete) and Stage 4 (batchSummary) for single-pack, 4-pack, and 10-pack queues', () => {
    const singleHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [makeOpeningPack('green_pink')],
        onClose: () => {},
        onBuyAgain: () => {},
        buyAgainLabel: 'もう一度引く (150コイン)',
        initialStage: 'complete',
      })
    );
    expect(singleHtml).toContain('data-pack-stage="complete"');
    expect(singleHtml).toContain('もう一度引く (150コイン)');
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

    // 10-pack shop queue & 50-card batchSummary verification
    const tenPacks = Array.from({ length: MULTI_PACK_COUNT }, () => makeOpeningPack('standard'));
    const tenSealedHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: tenPacks,
        onClose: () => {},
        contextLabel: 'パックショップ',
        initialStage: 'sealed',
        initialPackIndex: 0,
      })
    );
    expect(tenSealedHtml).toContain('PACK 1 / 10');
    expect(tenSealedHtml).toContain('スキップ（一気に結果を見る）');

    const tenCompleteHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: tenPacks,
        onClose: () => {},
        contextLabel: 'パックショップ',
        initialStage: 'complete',
        initialPackIndex: 0,
      })
    );
    expect(tenCompleteHtml).toContain('PACK 1 / 10');
    expect(tenCompleteHtml).toContain('次のパックを開封 (残り9パック)');
    expect(tenCompleteHtml).toContain('残りをまとめて結果表示');

    const tenBatchHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: tenPacks,
        onClose: () => {},
        onBuyAgain: () => {},
        buyAgainLabel: `もう一度${MULTI_PACK_COUNT}パック引く (${MULTI_PACK_PRICE}コイン)`,
        contextLabel: 'パックショップ',
        initialStage: 'batchSummary',
      })
    );
    expect(tenBatchHtml).toContain('data-pack-stage="batchSummary"');
    expect(tenBatchHtml).toContain('全10パック 開封結果まとめ（計 50枚）');
    expect(tenBatchHtml).toContain('PACK 1 / 10');
    expect(tenBatchHtml).toContain('PACK 10 / 10');
    expect(tenBatchHtml).toContain('もう一度10パック引く (1500コイン)');
    expect(tenBatchHtml.match(/pack-batch-card-item/g)?.length).toBe(50);
    expect(tenBatchHtml).not.toContain('SOUL MEMORY');
    expect(tenBatchHtml).not.toContain('メモリー');
  });

  it('deterministically plans ~9.6s cinematic pack summoning intros across C/R, SR, UR-direct, UR-fakeout, and 10-pack batches', () => {
    const cCard = ALL_CARDS.find((c) => c.rarity === 'C')!;
    const rCard = ALL_CARDS.find((c) => c.rarity === 'R')!;
    const srCard = ALL_CARDS.find((c) => c.rarity === 'SR')!;
    const urCard = ALL_CARDS.find((c) => c.rarity === 'UR')!;

    // 1. C/R-only batch -> standard-blue (~9.6s)
    const cOnlyPlan = determinePackIntroPlan([[cCard, cCard, cCard, cCard, cCard]], () => 0.1);
    expect(cOnlyPlan).toMatchObject({
      highestRarity: 'C',
      variant: 'standard-blue',
      initialTier: 'blue',
      finalTier: 'blue',
      isUr: false,
      isFakeout: false,
      totalDurationMs: PACK_INTRO_DURATION_MS,
    });
    expect(cOnlyPlan.totalDurationMs).toBeGreaterThanOrEqual(9500);
    expect(cOnlyPlan.totalDurationMs).toBeLessThanOrEqual(10000);

    const rOnlyPlan = determinePackIntroPlan([[cCard, cCard, cCard, cCard, rCard]], () => 0.9);
    expect(rOnlyPlan).toMatchObject({
      highestRarity: 'R',
      variant: 'standard-blue',
      initialTier: 'blue',
      finalTier: 'blue',
      totalDurationMs: 9600,
    });

    // 2. SR-highest batch -> sr-purple
    const srPlan = determinePackIntroPlan([[cCard, cCard, rCard, srCard, rCard]], () => 0.1);
    expect(srPlan).toMatchObject({
      highestRarity: 'SR',
      variant: 'sr-purple',
      initialTier: 'purple',
      finalTier: 'purple',
      isUr: false,
      isFakeout: false,
      totalDurationMs: 9600,
    });

    // 3. UR-highest batch -> ~65% ur-gold, ~35% ur-fakeout
    expect(PACK_INTRO_UR_DIRECT_CHANCE).toBeCloseTo(0.65, 5);
    const urGoldPlan = determinePackIntroPlan([[cCard, rCard, srCard, urCard, rCard]], () => 0.25);
    expect(urGoldPlan).toMatchObject({
      highestRarity: 'UR',
      variant: 'ur-gold',
      initialTier: 'gold',
      finalTier: 'gold',
      isUr: true,
      isFakeout: false,
      totalDurationMs: 9600,
    });
    expect(getIntroVisualTierForBeat(urGoldPlan, 1)).toBe('blue');
    expect(getIntroVisualTierForBeat(urGoldPlan, 2)).toBe('gold');
    expect(getIntroVisualTierForBeat(urGoldPlan, 3)).toBe('gold');
    expect(getIntroVisualTierForBeat(urGoldPlan, 4)).toBe('gold');

    const urFakeoutPurple = determinePackIntroPlan([[cCard, urCard]], () => 0.72);
    expect(urFakeoutPurple).toMatchObject({
      highestRarity: 'UR',
      variant: 'ur-fakeout',
      initialTier: 'purple',
      finalTier: 'gold',
      isUr: true,
      isFakeout: true,
      totalDurationMs: 9600,
    });
    expect(getIntroVisualTierForBeat(urFakeoutPurple, 2)).toBe('purple');
    expect(getIntroVisualTierForBeat(urFakeoutPurple, 3)).toBe('gold');
    expect(getIntroBeatCopy(urFakeoutPurple, 2).urBannerText).toBeNull();
    expect(getIntroBeatCopy(urFakeoutPurple, 3).urBannerText).toContain('昇格!! ULTRA RARE 確定!!');

    const urFakeoutBlue = determinePackIntroPlan([[cCard, urCard]], () => 0.91);
    expect(urFakeoutBlue).toMatchObject({
      highestRarity: 'UR',
      variant: 'ur-fakeout',
      initialTier: 'blue',
      finalTier: 'gold',
      isUr: true,
      isFakeout: true,
    });

    // 4. Multi-pack batch scan: UR in pack #7 of a 10-pack batch triggers UR intro!
    const tenPackCards = Array.from({ length: 10 }, (_, idx) =>
      idx === 6 ? [cCard, cCard, cCard, rCard, urCard] : [cCard, cCard, cCard, cCard, rCard]
    );
    const batchUrPlan = determinePackIntroPlan(tenPackCards, () => 0.3);
    expect(batchUrPlan.highestRarity).toBe('UR');
    expect(batchUrPlan.variant).toBe('ur-gold');

    // 5. Seeded statistical check (~65% ur-gold / ~35% ur-fakeout)
    const rng = makeSeededRng(7777);
    let directCount = 0;
    const trials = 600;
    for (let i = 0; i < trials; i++) {
      if (determinePackIntroPlan([[urCard]], rng).variant === 'ur-gold') directCount++;
    }
    expect(directCount).toBeGreaterThan(340);
    expect(directCount).toBeLessThan(440);

    // 6. Reduced motion cleanly shortens duration
    const reducedPlan = determinePackIntroPlan([[urCard]], () => 0.1, { reducedMotion: true });
    expect(reducedPlan.reducedMotion).toBe(true);
    expect(reducedPlan.totalDurationMs).toBe(PACK_INTRO_REDUCED_DURATION_MS);
    expect(reducedPlan.totalDurationMs).toBeLessThan(PACK_INTRO_DURATION_MS);
  });

  it('renders Stage 0 (intro) cleanly across default mount, UR golden pillar, UR fake-out reversal, SR purple, and landing beat', () => {
    const info = PACK_INFO_MAP.standard;
    const cCard = ALL_CARDS.find((c) => c.rarity === 'C')!;
    const rCard = ALL_CARDS.find((c) => c.rarity === 'R')!;
    const srCard = ALL_CARDS.find((c) => c.rarity === 'SR')!;

    // Default initialStage is now 'intro' with skip controls & Beat 1 soul convergence
    const defaultIntroHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [makeOpeningPack('standard')],
        onClose: () => {},
        rng: () => 0.2,
      })
    );
    expect(defaultIntroHtml).toContain('data-pack-stage="intro"');
    expect(defaultIntroHtml).toContain('data-intro-stage="true"');
    expect(defaultIntroHtml).toContain('data-intro-variant="ur-gold"');
    expect(defaultIntroHtml).toContain('data-intro-highest-rarity="UR"');
    expect(defaultIntroHtml).toContain('data-intro-beat="1"');
    expect(defaultIntroHtml).toContain('SOUL ENERGY CONVERGING...');
    expect(defaultIntroHtml).toContain('演出スキップ');
    expect(defaultIntroHtml).toContain('すべてスキップ（結果へ）');
    expect(defaultIntroHtml).not.toContain('SOUL MEMORY');
    expect(defaultIntroHtml).not.toContain('メモリー');

    // Beat 3 UR-direct: golden pillar & ULTRA RARE SIGNAL
    const urGoldBeat3Html = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [makeOpeningPack('standard')],
        onClose: () => {},
        initialStage: 'intro',
        initialIntroBeat: 3,
        rng: () => 0.15,
      })
    );
    expect(urGoldBeat3Html).toContain('data-intro-variant="ur-gold"');
    expect(urGoldBeat3Html).toContain('data-intro-tier="gold"');
    expect(urGoldBeat3Html).toContain('data-intro-pillar="gold"');
    expect(urGoldBeat3Html).toContain('data-intro-ur-signal="true"');
    expect(urGoldBeat3Html).toContain('ULTRA RARE SIGNAL');
    expect(urGoldBeat3Html).toContain('data-intro-pack-vessel="true"');

    // Beat 2 UR-fakeout: decoy color with NO early UR spoiler
    const urFakeoutBeat2Html = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [makeOpeningPack('standard')],
        onClose: () => {},
        initialStage: 'intro',
        initialIntroBeat: 2,
        rng: () => 0.72,
      })
    );
    expect(urFakeoutBeat2Html).toContain('data-intro-variant="ur-fakeout"');
    expect(urFakeoutBeat2Html).toContain('data-intro-tier="purple"');
    expect(urFakeoutBeat2Html).toContain('data-intro-ur-signal="false"');
    expect(urFakeoutBeat2Html).not.toContain('ULTRA RARE 確定');

    // Beat 3 UR-fakeout: lightning crack & dramatic gold reversal banner!
    const urFakeoutBeat3Html = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [makeOpeningPack('standard')],
        onClose: () => {},
        initialStage: 'intro',
        initialIntroBeat: 3,
        rng: () => 0.72,
      })
    );
    expect(urFakeoutBeat3Html).toContain('data-intro-variant="ur-fakeout"');
    expect(urFakeoutBeat3Html).toContain('data-intro-tier="gold"');
    expect(urFakeoutBeat3Html).toContain('data-intro-fakeout-triggered="true"');
    expect(urFakeoutBeat3Html).toContain('data-intro-fakeout-crack="true"');
    expect(urFakeoutBeat3Html).toContain('昇格!! ULTRA RARE 確定!!');

    // SR-only pack Beat 2: mystic royal purple resonance + lightning arcs
    const srOnlyPack: OpeningPackItem = {
      packType: 'standard',
      packName: info.name,
      shortName: info.shortName,
      subtitle: info.subtitle,
      gradient: info.gradient,
      border: info.border,
      pulled: [
        { card: cCard, isNew: false, newCount: 2 },
        { card: cCard, isNew: false, newCount: 3 },
        { card: rCard, isNew: false, newCount: 2 },
        { card: rCard, isNew: false, newCount: 3 },
        { card: srCard, isNew: true, newCount: 1 },
      ],
    };
    const srBeat2Html = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [srOnlyPack],
        onClose: () => {},
        initialStage: 'intro',
        initialIntroBeat: 2,
      })
    );
    expect(srBeat2Html).toContain('data-intro-variant="sr-purple"');
    expect(srBeat2Html).toContain('data-intro-tier="purple"');
    expect(srBeat2Html).toContain('pack-intro-purple-arcs');
    expect(srBeat2Html).not.toContain('SOUL MEMORY');
    expect(srBeat2Html).not.toContain('メモリー');
  });
});

describe('Pack Opening Pressed-Click Drag & Touch Swipe Gesture Helpers', () => {
  it('distinguishes pressed primary mouse / active touch from unpressed hover cleanly', () => {
    // Unpressed mouse hover (buttons === 0) is NEVER treated as pressed
    expect(isPackGesturePointerPressed('mouse', 0, false)).toBe(false);
    expect(isPackGesturePointerPressed('mouse', 0, true)).toBe(false);
    // Secondary/middle mouse buttons without primary button do NOT trigger pack gestures
    expect(isPackGesturePointerPressed('mouse', 2, false)).toBe(false);
    expect(isPackGesturePointerPressed('mouse', 4, true)).toBe(false);
    // Primary mouse button held down IS pressed
    expect(isPackGesturePointerPressed('mouse', 1, false)).toBe(true);
    expect(isPackGesturePointerPressed('mouse', 1, true)).toBe(true);
    // Active touch / pen drag IS pressed; idle touch is not
    expect(isPackGesturePointerPressed('touch', 0, true)).toBe(true);
    expect(isPackGesturePointerPressed('touch', 1, false)).toBe(true);
    expect(isPackGesturePointerPressed('touch', 0, false)).toBe(false);
    expect(isPackGesturePointerPressed('pen', 1, false)).toBe(true);
  });

  it('never tears the sealed pack on unpressed mouse hover and tears cleanly on pressed drag / touch swipe >= 48px', () => {
    // 1. Hover-only mode NEVER anchors, previews, or triggers pack tear even with large horizontal movement
    const hoverStart = evaluatePackHorizontalSweep({
      mode: 'hover',
      anchorX: null,
      anchorY: null,
      clientX: 200,
      clientY: 180,
    });
    expect(hoverStart.anchorX).toBeNull();
    expect(hoverStart.triggered).toBe(false);
    expect(hoverStart.progress).toBe(0);

    const hoverLongLtr = evaluatePackHorizontalSweep({
      mode: 'hover',
      anchorX: 100,
      anchorY: 180,
      clientX: 350,
      clientY: 182,
    });
    expect(hoverLongLtr.anchorX).toBeNull();
    expect(hoverLongLtr.triggered).toBe(false);
    expect(hoverLongLtr.progress).toBe(0);

    const hoverLongRtl = evaluatePackHorizontalSweep({
      mode: 'hover',
      anchorX: 350,
      anchorY: 180,
      clientX: 100,
      clientY: 182,
    });
    expect(hoverLongRtl.triggered).toBe(false);
    expect(hoverLongRtl.progress).toBe(0);

    // Drag mode with isPressed: false also NEVER triggers
    const unpressedDrag = evaluatePackHorizontalSweep({
      mode: 'drag',
      isPressed: false,
      anchorX: 150,
      anchorY: 200,
      clientX: 150 + PACK_DRAG_TEAR_THRESHOLD_PX + 80,
      clientY: 202,
    });
    expect(unpressedDrag.triggered).toBe(false);
    expect(unpressedDrag.progress).toBe(0);
    expect(unpressedDrag.anchorX).toBeNull();

    // 2. Pressed drag / touch swipe: first point anchors without tearing
    const dragAnchor = evaluatePackHorizontalSweep({
      mode: 'drag',
      isPressed: true,
      anchorX: null,
      anchorY: null,
      clientX: 150,
      clientY: 200,
    });
    expect(dragAnchor.anchorX).toBe(150);
    expect(dragAnchor.anchorY).toBe(200);
    expect(dragAnchor.triggered).toBe(false);
    expect(dragAnchor.progress).toBe(0.08);

    // 3. Partial pressed drag (< 48px) reports direction & progress without tearing
    const shortDrag = evaluatePackHorizontalSweep({
      mode: 'drag',
      isPressed: true,
      anchorX: 150,
      anchorY: 200,
      clientX: 150 + PACK_DRAG_TEAR_THRESHOLD_PX - 1,
      clientY: 202,
    });
    expect(shortDrag.triggered).toBe(false);
    expect(shortDrag.moved).toBe(true);
    expect(shortDrag.direction).toBe('ltr');
    expect(shortDrag.progress).toBeGreaterThan(0.5);
    expect(shortDrag.progress).toBeLessThan(1);

    // 4. Pressed drag / touch swipe >= 48px triggers pack tear cleanly (both LTR and RTL)
    const fullLtrDrag = evaluatePackHorizontalSweep({
      mode: 'drag',
      isPressed: true,
      anchorX: 150,
      anchorY: 200,
      clientX: 150 + PACK_DRAG_TEAR_THRESHOLD_PX,
      clientY: 204,
    });
    expect(fullLtrDrag.triggered).toBe(true);
    expect(fullLtrDrag.direction).toBe('ltr');
    expect(fullLtrDrag.progress).toBe(1);

    const fullRtlDrag = evaluatePackHorizontalSweep({
      mode: 'drag',
      isPressed: true,
      anchorX: 300,
      anchorY: 200,
      clientX: 300 - PACK_DRAG_TEAR_THRESHOLD_PX - 4,
      clientY: 202,
    });
    expect(fullRtlDrag.triggered).toBe(true);
    expect(fullRtlDrag.direction).toBe('rtl');
    expect(fullRtlDrag.progress).toBe(1);
  });

  it('blocks unpressed mouse hover card flips and flips cards continuously on pressed drag / touch swipe', () => {
    // 1. Unpressed hover NEVER flips a face-down card
    expect(
      shouldTriggerCardSweepFlip({
        mode: 'hover',
        cardIndex: 2,
        revealed: false,
        upgrading: false,
      })
    ).toBe(false);

    expect(
      shouldTriggerCardSweepFlip({
        mode: 'swipe',
        isPressed: false,
        cardIndex: 2,
        revealed: false,
        upgrading: false,
      })
    ).toBe(false);

    // 2. Active pressed drag / touch swipe flips an unrevealed, non-upgrading card
    expect(
      shouldTriggerCardSweepFlip({
        mode: 'swipe',
        isPressed: true,
        cardIndex: 2,
        revealed: false,
        upgrading: false,
      })
    ).toBe(true);

    // 3. Already-revealed or upgrading cards NEVER trigger flip
    expect(
      shouldTriggerCardSweepFlip({
        mode: 'swipe',
        isPressed: true,
        cardIndex: 1,
        revealed: true,
        upgrading: false,
      })
    ).toBe(false);
    expect(
      shouldTriggerCardSweepFlip({
        mode: 'swipe',
        isPressed: true,
        cardIndex: 3,
        revealed: false,
        upgrading: true,
      })
    ).toBe(false);
    expect(
      shouldTriggerCardSweepFlip({
        mode: 'swipe',
        isPressed: true,
        cardIndex: -1,
        revealed: false,
        upgrading: false,
      })
    ).toBe(false);

    // 4. Pressed drag / touch continuous horizontal swipe across 5 card hit boxes
    const boxes: CardSlotHitBox[] = [0, 1, 2, 3, 4].map((index) => ({
      index,
      left: 40 + index * 160,
      right: 182 + index * 160,
      top: 160,
      bottom: 358,
    }));

    expect(findHitPackCardIndex(100, 240, boxes)).toBe(0);
    expect(findHitPackCardIndex(190, 240, boxes)).toBeNull(); // gap between card 0 & 1
    expect(findHitPackCardIndex(720, 240, boxes)).toBe(4);

    // Unpressed hover path across all 5 cards flips NOTHING
    const allFacedown = [0, 1, 2, 3, 4].map(() => ({ revealed: false, upgrading: false }));
    const ltrPath = [
      { x: 60, y: 240 },
      { x: 110, y: 240 }, // same card 0
      { x: 240, y: 240 }, // card 1
      { x: 400, y: 240 }, // card 2
      { x: 560, y: 240 }, // card 3
      { x: 720, y: 240 }, // card 4
    ];
    expect(collectSwipeFlipIndices(ltrPath, boxes, allFacedown, { isPressed: false })).toEqual([]);

    // Suppose card 1 is already revealed and card 3 is currently upgrading:
    // Pressed drag / swipe left-to-right across all 5 cards flips ONLY unflipped cards [0, 2, 4] without duplicates
    const slotStates = [
      { revealed: false, upgrading: false },
      { revealed: true, upgrading: false },
      { revealed: false, upgrading: false },
      { revealed: false, upgrading: true },
      { revealed: false, upgrading: false },
    ];
    expect(collectSwipeFlipIndices(ltrPath, boxes, slotStates, { isPressed: true })).toEqual([0, 2, 4]);

    // Pressed drag / swipe right-to-left across all unflipped cards produces exact reverse sequence [4, 3, 2, 1, 0]
    const rtlPath = [
      { x: 730, y: 250 },
      { x: 580, y: 250 },
      { x: 420, y: 250 },
      { x: 260, y: 250 },
      { x: 100, y: 250 },
    ];
    expect(collectSwipeFlipIndices(rtlPath, boxes, allFacedown, { isPressed: true })).toEqual([
      4, 3, 2, 1, 0,
    ]);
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
      expect(() => soundEngine.playPackIntroSwell()).not.toThrow();
      expect(() => soundEngine.playPackIntroCharge('blue')).not.toThrow();
      expect(() => soundEngine.playPackIntroCharge('purple')).not.toThrow();
      expect(() => soundEngine.playPackIntroCharge('gold')).not.toThrow();
      expect(() => soundEngine.playPackIntroUrFanfare()).not.toThrow();
      expect(() => soundEngine.playPackLanding()).not.toThrow();
      expect(() => soundEngine.stopPackIntroAudio()).not.toThrow();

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
      expect(() => soundEngine.playPackIntroSwell()).not.toThrow();
      expect(() => soundEngine.playPackIntroCharge('gold')).not.toThrow();
      expect(() => soundEngine.playPackIntroUrFanfare()).not.toThrow();
      expect(() => soundEngine.playPackLanding()).not.toThrow();
      expect(() => soundEngine.stopPackIntroAudio()).not.toThrow();
    } finally {
      if (soundEngine.getSettings().seMuted !== prevMuted) {
        soundEngine.toggleSeMute();
      }
    }
  });
});

describe('ShopView & SpiralTowerView Integration SSR Checks', () => {
  it('renders ShopView cleanly with 1-pack (150 coins) and 10-pack (1500 coins) purchase options and no stale 5-pack UI', () => {
    const richProfile = { ...createDefaultProfile(), coins: 1500 };
    const html = renderToStaticMarkup(
      React.createElement(ShopView, {
        profile: richProfile,
        onUpdateProfile: () => {},
      })
    );
    expect(html).toContain('カードパックショップ');
    expect(html).toContain('1パック <strong>150コイン</strong>');
    expect(html).toContain('10パック <strong>1500コイン</strong>');
    expect(html).toContain('1パック開封 (150コイン)');
    expect(html).toContain('10パック開封 (1500コイン)');
    expect(html).toContain('ソウルエナジー基本パック');
    expect(html).not.toContain('5パック');
    expect(html).not.toMatch(/(?<!\d)100コイン/);
    expect(html).not.toMatch(/(?<!\d)450コイン/);
    expect(html).not.toMatch(/(?<!\d)500コイン/);
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');

    // Verify disabled state boundaries: 1499 coins enables 1-pack but disables 10-pack
    const midProfile = { ...createDefaultProfile(), coins: 1499 };
    const midHtml = renderToStaticMarkup(
      React.createElement(ShopView, {
        profile: midProfile,
        onUpdateProfile: () => {},
      })
    );
    expect(midHtml).toMatch(/class="btn btn-gold"[^>]*>[^<]*<svg[\s\S]*?1パック開封 \(150コイン\)/);
    expect(midHtml).not.toMatch(/class="btn btn-gold" disabled=""/);
    expect(midHtml).toMatch(/class="btn btn-primary" disabled=""/);

    // Drop rate summary is rendered directly on pack cards with exact probabilities
    expect(html).toContain('提供割合（排出確率）');
    expect(html).toContain('通常枠 (1〜4枚目)');
    expect(html).toContain('5枚目 (R以上確定)');
    expect(html).toContain('4.0%');
    expect(html).toContain('14.0%');
    expect(html).toContain('32.0%');
    expect(html).toContain('50.0%');
    expect(html).toContain('31.0%');
    expect(html).toContain('55.0%');
    expect(html).toContain('提供割合・詳細');
    expect(html).toContain('提供割合・収録カード一覧を見る');
  });

  it('computes pack drop rates summing to exactly 100% and matching rollPackCards boundary logic', () => {
    for (const pack of PACK_CATALOG) {
      const rates = getPackDropRates(pack.id);
      const pool = getPackPool(pack.id);

      expect(rates.totalCardsInPool).toBe(pool.length);
      expect(rates.normalSlotTotal).toBeCloseTo(100, 10);
      expect(rates.guaranteedSlotTotal).toBeCloseTo(100, 10);

      // Exact match with single-source-of-truth slot percentages
      expect(rates.byRarity.UR.normalSlotRate).toBe(PACK_NORMAL_SLOT_PERCENT.UR);
      expect(rates.byRarity.SR.normalSlotRate).toBe(PACK_NORMAL_SLOT_PERCENT.SR);
      expect(rates.byRarity.R.normalSlotRate).toBe(PACK_NORMAL_SLOT_PERCENT.R);
      expect(rates.byRarity.C.normalSlotRate).toBe(PACK_NORMAL_SLOT_PERCENT.C);

      expect(rates.byRarity.UR.guaranteedSlotRate).toBe(PACK_GUARANTEED_SLOT_PERCENT.UR);
      expect(rates.byRarity.SR.guaranteedSlotRate).toBe(PACK_GUARANTEED_SLOT_PERCENT.SR);
      expect(rates.byRarity.R.guaranteedSlotRate).toBe(PACK_GUARANTEED_SLOT_PERCENT.R);
      expect(rates.byRarity.C.guaranteedSlotRate).toBe(PACK_GUARANTEED_SLOT_PERCENT.C);

      // Per-card rate * cardCount reconstructs the exact rarity total
      let totalPoolFromGroups = 0;
      for (const entry of rates.orderedRarities) {
        expect(entry.cardCount).toBeGreaterThan(0);
        totalPoolFromGroups += entry.cardCount;
        expect(entry.perCardNormalRate * entry.cardCount).toBeCloseTo(entry.normalSlotRate, 10);
        expect(entry.perCardGuaranteedRate * entry.cardCount).toBeCloseTo(
          entry.guaranteedSlotRate,
          10
        );
      }
      expect(totalPoolFromGroups).toBe(pool.length);
    }

    // Verify rollPackCards exact boundary cutoffs match getPackDropRates
    const rollWithFixedR = (normalR: number, guaranteedR: number) => {
      const seq = [
        normalR, 0.0, // slot 1
        normalR, 0.0, // slot 2
        normalR, 0.0, // slot 3
        normalR, 0.0, // slot 4
        guaranteedR, 0.0, // slot 5 (guaranteed R+)
      ];
      let i = 0;
      return rollPackCards({}, 'standard', () => seq[i++] ?? 0).pulled;
    };

    expect(rollWithFixedR(0.0399, 0.1399)[0].card.rarity).toBe('UR');
    expect(rollWithFixedR(0.0399, 0.1399)[4].card.rarity).toBe('UR');

    expect(rollWithFixedR(0.04, 0.14)[0].card.rarity).toBe('SR');
    expect(rollWithFixedR(0.1799, 0.4499)[0].card.rarity).toBe('SR');
    expect(rollWithFixedR(0.1799, 0.4499)[4].card.rarity).toBe('SR');

    expect(rollWithFixedR(0.18, 0.45)[0].card.rarity).toBe('R');
    expect(rollWithFixedR(0.4999, 0.9999)[0].card.rarity).toBe('R');
    expect(rollWithFixedR(0.4999, 0.9999)[4].card.rarity).toBe('R');

    expect(rollWithFixedR(0.5, 0.9999)[0].card.rarity).toBe('C');
    expect(rollWithFixedR(0.9999, 0.9999)[0].card.rarity).toBe('C');
  });

  it('renders ShopView drop rate details modal cleanly with per-card rates and 100.0% totals', () => {
    const profile = { ...createDefaultProfile(), coins: 1500 };
    const redBlueRates = getPackDropRates('red_blue');
    const html = renderToStaticMarkup(
      React.createElement(ShopView, {
        profile,
        onUpdateProfile: () => {},
        initialRateModalPack: 'red_blue',
      })
    );

    expect(html).toContain('data-testid="pack-rate-modal"');
    expect(html).toContain('提供割合・排出確率詳細');
    expect(html).toContain('紅蓮＆蒼穹ブースター');
    expect(html).toContain(`全${redBlueRates.totalCardsInPool}種収録`);
    expect(html).toContain('100.0%');
    expect(html).toContain(`${redBlueRates.byRarity.UR.perCardNormalRate.toFixed(3)}%`);
    expect(html).toContain(`${redBlueRates.byRarity.UR.perCardGuaranteedRate.toFixed(3)}%`);
    expect(html).toContain('収録カード別 1枚あたり排出率');
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');
  });

  it('renders SpiralTowerView reward pack opening showcase cleanly on 10-win clear', () => {
    const rng = makeSeededRng(888);
    let profile = { ...createDefaultProfile(), coins: 500 };
    const started = startSpiralTowerRun(profile, profile.activeDeckId, rng);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    profile = started.nextProfile;

    let outcome = resolveSpiralTowerMatch(profile, true, rng)!.outcome;
    profile = resolveSpiralTowerMatch(started.nextProfile, true, rng)!.nextProfile;
    for (let i = 0; i < 9; i++) {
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
    expect(html).toContain('螺旋の塔 最上階 10F 制覇！（10連勝）');
    expect(html).toContain('報酬パックを開封する（8パック）');
    expect(html).toContain('PACK 1 / 8');
    expect(html).toContain('PACK 8 / 8');
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');
  });

  it('renders revealed illustrated UR cards in PackOpeningModal complete & batchSummary with Full-Art and universal inspectable hooks', () => {
    const completeHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [makeOpeningPack('standard')],
        onClose: () => {},
        initialStage: 'complete',
      })
    );
    expect(completeHtml).toContain('data-full-art="true"');
    expect(completeHtml).toContain('data-inspectable="true"');
    expect(completeHtml).toContain('card-full-art-bg');
    expect(completeHtml).not.toContain('SOUL MEMORY');
    expect(completeHtml).not.toContain('メモリー');

    const batchHtml = renderToStaticMarkup(
      React.createElement(PackOpeningModal, {
        packs: [makeOpeningPack('standard'), makeOpeningPack('red_blue')],
        onClose: () => {},
        initialStage: 'batchSummary',
      })
    );
    expect(batchHtml).toContain('data-full-art="true"');
    expect(batchHtml).toContain('data-inspectable="true"');
    expect(batchHtml).toContain('card-full-art-bg');
  });
});
