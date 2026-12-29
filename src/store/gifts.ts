import {
  GiftRewards,
  grantGiftRewards,
  PACK_CATALOG,
  PackType,
  PlayerProfile,
} from './collection';

export const CLAIMED_GIFTS_STORAGE_KEY = 'soul_energy_claimed_gifts_v1';

export type GiftUnlockCondition = 'tutorial_completed';

export interface OfficialGift {
  id: string;
  title: string;
  sender: string;
  description: string;
  publishedAt: string;
  rewards: GiftRewards;
  badge?: string;
  unlockCondition?: GiftUnlockCondition;
}

export interface ClaimedGiftRecord {
  giftId: string;
  claimedAt: number;
}

export interface GiftAvailabilityContext {
  tutorialCompleted?: boolean;
}

/**
 * Extensible Official Distribution Catalog (DCG Present Box).
 * Append new campaign / maintenance / season gifts here with unique IDs
 * and every player will receive them automatically and idempotently.
 */
export const OFFICIAL_GIFTS: OfficialGift[] = [
  {
    id: 'welcome_standard_30packs',
    title: '新規プレイヤー応援！基本パック30連プレゼント',
    sender: 'SOUL ENERGY 運営チーム',
    description:
      'SOUL ENERGY TCGへようこそ！まずは基本パック30パック（150枚分）を受け取って、ショップで10連開封を楽しもう！',
    publishedAt: '2026-04-01',
    badge: '新規応援',
    rewards: {
      packTickets: {
        standard: 30,
      },
    },
  },
  {
    id: 'tutorial_clear_reward',
    title: 'チュートリアル達成報酬！',
    sender: '指南役ルミナ / 運営チーム',
    description:
      'チュートリアル実践バトルのクリアおめでとうございます！基本ルールを習得したお祝いとして300コインをお届けします。',
    publishedAt: '2026-04-01',
    badge: '達成報酬',
    unlockCondition: 'tutorial_completed',
    rewards: {
      coins: 300,
    },
  },
];

export const OFFICIAL_GIFT_MAP: Record<string, OfficialGift> = Object.fromEntries(
  OFFICIAL_GIFTS.map((g) => [g.id, g])
);

function getBrowserStorage(): Storage | null {
  try {
    const candidate =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage
        : typeof globalThis !== 'undefined'
        ? (globalThis as unknown as { localStorage?: Storage }).localStorage
        : undefined;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function'
    ) {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
}

export function loadClaimedGiftRecords(
  storage: Storage | null = getBrowserStorage()
): ClaimedGiftRecord[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(CLAIMED_GIFTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];

    const seen = new Set<string>();
    const records: ClaimedGiftRecord[] = [];
    for (const entry of parsed) {
      if (typeof entry === 'string' && entry.trim() && !seen.has(entry)) {
        seen.add(entry);
        records.push({ giftId: entry, claimedAt: Date.now() });
      } else if (
        entry &&
        typeof entry === 'object' &&
        typeof (entry as Partial<ClaimedGiftRecord>).giftId === 'string'
      ) {
        const giftId = (entry as ClaimedGiftRecord).giftId;
        if (!giftId.trim() || seen.has(giftId)) continue;
        seen.add(giftId);
        const rawTs = (entry as Partial<ClaimedGiftRecord>).claimedAt;
        records.push({
          giftId,
          claimedAt: typeof rawTs === 'number' && Number.isFinite(rawTs) ? rawTs : Date.now(),
        });
      }
    }
    return records;
  } catch {
    return [];
  }
}

export function saveClaimedGiftRecords(
  records: ClaimedGiftRecord[],
  storage: Storage | null = getBrowserStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(CLAIMED_GIFTS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

export function isGiftUnlocked(
  gift: OfficialGift,
  ctx: GiftAvailabilityContext = {}
): boolean {
  if (!gift.unlockCondition) return true;
  if (gift.unlockCondition === 'tutorial_completed') {
    return Boolean(ctx.tutorialCompleted);
  }
  return false;
}

export function getAvailableGifts(ctx: GiftAvailabilityContext = {}): OfficialGift[] {
  return OFFICIAL_GIFTS.filter((gift) => isGiftUnlocked(gift, ctx));
}

export function isGiftClaimed(records: ClaimedGiftRecord[], giftId: string): boolean {
  return records.some((r) => r.giftId === giftId);
}

export function getUnclaimedGifts(
  claimedRecords: ClaimedGiftRecord[],
  ctx: GiftAvailabilityContext = {}
): OfficialGift[] {
  const claimedSet = new Set(claimedRecords.map((r) => r.giftId));
  return getAvailableGifts(ctx).filter((gift) => !claimedSet.has(gift.id));
}

export function getClaimedGiftHistory(
  claimedRecords: ClaimedGiftRecord[]
): Array<{ gift: OfficialGift; claimedAt: number }> {
  const history: Array<{ gift: OfficialGift; claimedAt: number }> = [];
  for (const rec of claimedRecords) {
    const gift = OFFICIAL_GIFT_MAP[rec.giftId];
    if (gift) {
      history.push({ gift, claimedAt: rec.claimedAt });
    }
  }
  return history.sort((a, b) => b.claimedAt - a.claimedAt);
}

export function claimGift(
  profile: PlayerProfile,
  claimedRecords: ClaimedGiftRecord[],
  giftId: string,
  options: GiftAvailabilityContext & { now?: number } = {}
): {
  nextProfile: PlayerProfile;
  nextClaimed: ClaimedGiftRecord[];
  claimedGift: OfficialGift | null;
  alreadyClaimed: boolean;
} {
  const gift = OFFICIAL_GIFT_MAP[giftId];
  if (!gift) {
    return {
      nextProfile: profile,
      nextClaimed: claimedRecords,
      claimedGift: null,
      alreadyClaimed: false,
    };
  }

  if (isGiftClaimed(claimedRecords, giftId)) {
    return {
      nextProfile: profile,
      nextClaimed: claimedRecords,
      claimedGift: null,
      alreadyClaimed: true,
    };
  }

  if (!isGiftUnlocked(gift, options)) {
    return {
      nextProfile: profile,
      nextClaimed: claimedRecords,
      claimedGift: null,
      alreadyClaimed: false,
    };
  }

  const nextProfile = grantGiftRewards(profile, gift.rewards);
  const nextClaimed: ClaimedGiftRecord[] = [
    ...claimedRecords,
    { giftId: gift.id, claimedAt: options.now ?? Date.now() },
  ];

  return {
    nextProfile,
    nextClaimed,
    claimedGift: gift,
    alreadyClaimed: false,
  };
}

export function claimAllGifts(
  profile: PlayerProfile,
  claimedRecords: ClaimedGiftRecord[],
  options: GiftAvailabilityContext & { now?: number } = {}
): {
  nextProfile: PlayerProfile;
  nextClaimed: ClaimedGiftRecord[];
  claimedGifts: OfficialGift[];
  totalCoins: number;
  totalTicketsByPack: Partial<Record<PackType, number>>;
} {
  const unclaimed = getUnclaimedGifts(claimedRecords, options);
  if (unclaimed.length === 0) {
    return {
      nextProfile: profile,
      nextClaimed: claimedRecords,
      claimedGifts: [],
      totalCoins: 0,
      totalTicketsByPack: {},
    };
  }

  const timestamp = options.now ?? Date.now();
  let currentProfile = profile;
  let currentClaimed = claimedRecords;
  const claimedGifts: OfficialGift[] = [];
  let totalCoins = 0;
  const totalTicketsByPack: Partial<Record<PackType, number>> = {};

  for (const gift of unclaimed) {
    const res = claimGift(currentProfile, currentClaimed, gift.id, {
      ...options,
      now: timestamp,
    });
    if (res.claimedGift) {
      currentProfile = res.nextProfile;
      currentClaimed = res.nextClaimed;
      claimedGifts.push(res.claimedGift);
      if (res.claimedGift.rewards.coins) {
        totalCoins += res.claimedGift.rewards.coins;
      }
      if (res.claimedGift.rewards.packTickets) {
        for (const pack of PACK_CATALOG) {
          const qty = res.claimedGift.rewards.packTickets[pack.id];
          if (qty && qty > 0) {
            totalTicketsByPack[pack.id] = (totalTicketsByPack[pack.id] ?? 0) + qty;
          }
        }
      }
    }
  }

  return {
    nextProfile: currentProfile,
    nextClaimed: currentClaimed,
    claimedGifts,
    totalCoins,
    totalTicketsByPack,
  };
}
