import { CardDef, Rarity } from '../../shared/types';

export type PackIntroVariant = 'standard-blue' | 'sr-purple' | 'ur-gold' | 'ur-fakeout';
export type PackIntroColorTier = 'blue' | 'purple' | 'gold';
export type PackIntroBeat = 1 | 2 | 3 | 4;

export const PACK_INTRO_DURATION_MS = 9600;
export const PACK_INTRO_REDUCED_DURATION_MS = 2400;
export const PACK_INTRO_UR_DIRECT_CHANCE = 0.65;

export interface PackIntroBeatTimings {
  beat2StartMs: number;
  beat3StartMs: number;
  beat4StartMs: number;
  totalDurationMs: number;
}

export const PACK_INTRO_BEATS_STANDARD: PackIntroBeatTimings = {
  beat2StartMs: 2600,
  beat3StartMs: 5200,
  beat4StartMs: 7800,
  totalDurationMs: PACK_INTRO_DURATION_MS,
};

export const PACK_INTRO_BEATS_REDUCED: PackIntroBeatTimings = {
  beat2StartMs: 550,
  beat3StartMs: 1150,
  beat4StartMs: 1850,
  totalDurationMs: PACK_INTRO_REDUCED_DURATION_MS,
};

export interface PackIntroPlan {
  highestRarity: Rarity;
  variant: PackIntroVariant;
  initialTier: PackIntroColorTier;
  finalTier: PackIntroColorTier;
  isUr: boolean;
  isFakeout: boolean;
  reducedMotion: boolean;
  totalDurationMs: number;
  beats: PackIntroBeatTimings;
}

export interface PackIntroPlanOptions {
  reducedMotion?: boolean;
}

export interface PackIntroBeatCopy {
  kicker: string;
  title: string;
  subtitle: string;
  urBannerText: string | null;
}

const INTRO_RARITY_RANK: Record<Rarity, number> = {
  C: 0,
  R: 1,
  SR: 2,
  UR: 3,
};

/**
 * Scans all cards across every queued pack in an opening batch (1 pack or 10 packs)
 * and determines the cinematic ~9.6s summoning intro variant, color progression, and beat timings.
 *
 * Rarity color tiers follow the game's clean palette (no rainbow clutter):
 * - C / R: crisp cyan-blue (`standard-blue`)
 * - SR: mystic royal purple (`sr-purple`)
 * - UR: ~65% radiant gold (`ur-gold`), ~35% dramatic blue/purple -> gold reversal (`ur-fakeout`)
 */
export function determinePackIntroPlan(
  packs: ReadonlyArray<ReadonlyArray<Pick<CardDef, 'rarity'>>>,
  rng: () => number = Math.random,
  options?: PackIntroPlanOptions
): PackIntroPlan {
  let highestRarity: Rarity = 'C';
  for (const pack of packs) {
    for (const card of pack) {
      if (INTRO_RARITY_RANK[card.rarity] > INTRO_RARITY_RANK[highestRarity]) {
        highestRarity = card.rarity;
        if (highestRarity === 'UR') break;
      }
    }
    if (highestRarity === 'UR') break;
  }

  const reducedMotion = Boolean(options?.reducedMotion);
  const beats = reducedMotion ? PACK_INTRO_BEATS_REDUCED : PACK_INTRO_BEATS_STANDARD;

  if (highestRarity === 'UR') {
    const rawRoll = rng();
    const roll = Number.isFinite(rawRoll) ? Math.max(0, Math.min(0.999999, rawRoll)) : 0;
    if (roll < PACK_INTRO_UR_DIRECT_CHANCE) {
      return {
        highestRarity,
        variant: 'ur-gold',
        initialTier: 'gold',
        finalTier: 'gold',
        isUr: true,
        isFakeout: false,
        reducedMotion,
        totalDurationMs: beats.totalDurationMs,
        beats,
      };
    }
    // Fake-out starts looking like blue or purple during Beat 2 before shattering into gold at Beat 3
    const decoyTier: PackIntroColorTier = roll < 0.825 ? 'purple' : 'blue';
    return {
      highestRarity,
      variant: 'ur-fakeout',
      initialTier: decoyTier,
      finalTier: 'gold',
      isUr: true,
      isFakeout: true,
      reducedMotion,
      totalDurationMs: beats.totalDurationMs,
      beats,
    };
  }

  if (highestRarity === 'SR') {
    return {
      highestRarity,
      variant: 'sr-purple',
      initialTier: 'purple',
      finalTier: 'purple',
      isUr: false,
      isFakeout: false,
      reducedMotion,
      totalDurationMs: beats.totalDurationMs,
      beats,
    };
  }

  return {
    highestRarity,
    variant: 'standard-blue',
    initialTier: 'blue',
    finalTier: 'blue',
    isUr: false,
    isFakeout: false,
    reducedMotion,
    totalDurationMs: beats.totalDurationMs,
    beats,
  };
}

/**
 * Resolves the active visual color tier for a given beat in the intro sequence.
 * Beat 1 always begins with cool Soul Energy convergence (`blue`);
 * Beat 2 reveals the initial premonition tier (decoy color for `ur-fakeout`, gold for `ur-gold`);
 * Beats 3 & 4 display the true awakened `finalTier`.
 */
export function getIntroVisualTierForBeat(
  plan: PackIntroPlan,
  beat: PackIntroBeat
): PackIntroColorTier {
  if (beat === 1) return 'blue';
  if (beat === 2) return plan.initialTier;
  return plan.finalTier;
}

/**
 * Returns dramatic Japanese + English DCG callout text for each beat of the pack summoning intro.
 */
export function getIntroBeatCopy(plan: PackIntroPlan, beat: PackIntroBeat): PackIntroBeatCopy {
  if (beat === 1) {
    return {
      kicker: 'SOUL ENERGY CONVERGING...',
      title: 'ソウル収束中...',
      subtitle: '6属性のソウルエナジーが中心核へ集結する',
      urBannerText: null,
    };
  }

  if (beat === 2) {
    if (plan.variant === 'ur-gold') {
      return {
        kicker: 'ULTRA RARE SIGNAL DETECTED',
        title: '黄金の波動が共鳴している!!',
        subtitle: '極限のソウルエナジー反応を検知！',
        urBannerText: 'ULTRA RARE SIGNAL',
      };
    }
    if (plan.initialTier === 'purple') {
      return {
        kicker: 'HIGH ENERGY RESONANCE',
        title: '紫紺の魔力が激しく共鳴する...',
        subtitle: '強大なエナジー反応を捕捉',
        urBannerText: null,
      };
    }
    return {
      kicker: 'SOUL RESONANCE // CHARGING',
      title: '蒼きエナジーが結晶化していく...',
      subtitle: 'パック召喚シーケンス進行中',
      urBannerText: null,
    };
  }

  if (beat === 3) {
    if (plan.variant === 'ur-fakeout') {
      return {
        kicker: 'LIMIT BREAK // ULTRA RARE SIGNAL',
        title: '昇格!! ULTRA RARE 確定!!',
        subtitle: '次元を裂く黄金の光柱が降臨する!!',
        urBannerText: '昇格!! ULTRA RARE 確定!!',
      };
    }
    if (plan.variant === 'ur-gold') {
      return {
        kicker: 'ULTRA RARE SIGNAL // AWAKENING',
        title: '黄金の光柱 降臨!! ULTRA RARE 確定!!',
        subtitle: 'まばゆき黄金の輝きがパックを包み込む!!',
        urBannerText: 'ULTRA RARE SIGNAL',
      };
    }
    if (plan.variant === 'sr-purple') {
      return {
        kicker: 'SUPER RARE SIGNAL // AWAKENING',
        title: '紫電覚醒!! 高レアリティ反応!!',
        subtitle: '双輪の紫紺オーラとともにパックが降下する',
        urBannerText: null,
      };
    }
    return {
      kicker: 'SUMMONING COMPLETE // DESCENT',
      title: 'ソウルエナジー結晶化完了！',
      subtitle: 'ブースターパックがステージへ降下する',
      urBannerText: null,
    };
  }

  // Beat 4: Pack landing & standby handoff
  if (plan.finalTier === 'gold') {
    return {
      kicker: 'ULTRA RARE AURA LOCKED',
      title: 'パック着地 — 開封スタンバイ！',
      subtitle: '黄金の余韻を纏うパックを切り裂け！',
      urBannerText: 'ULTRA RARE SIGNAL',
    };
  }
  if (plan.finalTier === 'purple') {
    return {
      kicker: 'SUPER RARE AURA LOCKED',
      title: 'パック着地 — 開封スタンバイ！',
      subtitle: '紫紺の波動を纏うパックを切り裂け！',
      urBannerText: null,
    };
  }
  return {
    kicker: 'PACK LANDED // STANDBY',
    title: 'パック着地 — 開封スタンバイ！',
    subtitle: '準備完了！スワイプまたはクリックで開封',
    urBannerText: null,
  };
}
