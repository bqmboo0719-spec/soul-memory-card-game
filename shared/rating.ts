import { PvpMatchMode, PvpQueueMode, RankTierId } from './types';

export type { PvpMatchMode, PvpQueueMode, RankTierId };

export const INITIAL_RATING = 1500;
export const MIN_RATING = 800;
export const MAX_INITIAL_SYNC_RATING = 3000;
export const K_FACTOR = 32;

export const PVP_COIN_REWARDS: Record<PvpMatchMode, { win: number; lose: number }> = {
  ranked: { win: 225, lose: 60 },
  casual: { win: 120, lose: 40 },
  room: { win: 45, lose: 0 },
};

export interface RankTierInfo {
  id: RankTierId;
  order: number;
  name: string;
  emblem: string;
  minRating: number;
  maxRating: number | null;
  color: string;
  badgeBg: string;
  borderColor: string;
  glow: string;
}

export const RANK_TIERS: RankTierInfo[] = [
  {
    id: 'bronze',
    order: 0,
    name: 'ブロンズ',
    emblem: '🥉',
    minRating: 0,
    maxRating: 1399,
    color: '#d97706',
    badgeBg: 'linear-gradient(135deg, rgba(120, 53, 15, 0.55), rgba(180, 83, 9, 0.35))',
    borderColor: 'rgba(217, 119, 6, 0.65)',
    glow: 'rgba(217, 119, 6, 0.35)',
  },
  {
    id: 'silver',
    order: 1,
    name: 'シルバー',
    emblem: '🥈',
    minRating: 1400,
    maxRating: 1549,
    color: '#cbd5e1',
    badgeBg: 'linear-gradient(135deg, rgba(51, 65, 85, 0.72), rgba(148, 163, 184, 0.32))',
    borderColor: 'rgba(203, 213, 225, 0.65)',
    glow: 'rgba(203, 213, 225, 0.35)',
  },
  {
    id: 'gold',
    order: 2,
    name: 'ゴールド',
    emblem: '🥇',
    minRating: 1550,
    maxRating: 1699,
    color: '#fbbf24',
    badgeBg: 'linear-gradient(135deg, rgba(146, 64, 14, 0.65), rgba(245, 158, 11, 0.36))',
    borderColor: 'rgba(251, 191, 36, 0.78)',
    glow: 'rgba(251, 191, 36, 0.45)',
  },
  {
    id: 'platinum',
    order: 3,
    name: 'プラチナ',
    emblem: '💠',
    minRating: 1700,
    maxRating: 1849,
    color: '#38bdf8',
    badgeBg: 'linear-gradient(135deg, rgba(12, 74, 110, 0.7), rgba(56, 189, 248, 0.32))',
    borderColor: 'rgba(56, 189, 248, 0.78)',
    glow: 'rgba(56, 189, 248, 0.45)',
  },
  {
    id: 'diamond',
    order: 4,
    name: 'ダイヤモンド',
    emblem: '💎',
    minRating: 1850,
    maxRating: 1999,
    color: '#c084fc',
    badgeBg: 'linear-gradient(135deg, rgba(88, 28, 135, 0.72), rgba(192, 132, 252, 0.35))',
    borderColor: 'rgba(192, 132, 252, 0.82)',
    glow: 'rgba(192, 132, 252, 0.5)',
  },
  {
    id: 'master',
    order: 5,
    name: 'マスター',
    emblem: '👑',
    minRating: 2000,
    maxRating: null,
    color: '#fde047',
    badgeBg: 'linear-gradient(135deg, rgba(136, 19, 55, 0.75), rgba(217, 119, 6, 0.5), rgba(126, 34, 206, 0.65))',
    borderColor: 'rgba(253, 224, 71, 0.9)',
    glow: 'rgba(253, 224, 71, 0.6)',
  },
];

export const RANK_TIER_MAP: Record<RankTierId, RankTierInfo> = Object.fromEntries(
  RANK_TIERS.map((tier) => [tier.id, tier])
) as Record<RankTierId, RankTierInfo>;

export function getRankTier(rating: number): RankTierInfo {
  const safeRating = Number.isFinite(rating) ? rating : INITIAL_RATING;
  if (safeRating >= 2000) return RANK_TIER_MAP.master;
  if (safeRating >= 1850) return RANK_TIER_MAP.diamond;
  if (safeRating >= 1700) return RANK_TIER_MAP.platinum;
  if (safeRating >= 1550) return RANK_TIER_MAP.gold;
  if (safeRating >= 1400) return RANK_TIER_MAP.silver;
  return RANK_TIER_MAP.bronze;
}

export function getNextRankTier(rating: number): RankTierInfo | null {
  const current = getRankTier(rating);
  return RANK_TIERS.find((t) => t.order === current.order + 1) ?? null;
}

export function clampInitialSyncRating(rating: unknown): number {
  if (typeof rating !== 'number' || !Number.isFinite(rating)) {
    return INITIAL_RATING;
  }
  return Math.max(MIN_RATING, Math.min(MAX_INITIAL_SYNC_RATING, Math.round(rating)));
}

export function getPvpCoinReward(mode: PvpMatchMode, won: boolean): number {
  const rewards = PVP_COIN_REWARDS[mode];
  return won ? rewards.win : rewards.lose;
}

export interface EloChangeResult {
  winnerAfter: number;
  winnerDelta: number;
  loserAfter: number;
  loserDelta: number;
}

export function calculateEloChange(
  winnerRating: number,
  loserRating: number,
  kFactor = K_FACTOR
): EloChangeResult {
  const safeWinner = Number.isFinite(winnerRating) ? Math.round(winnerRating) : INITIAL_RATING;
  const safeLoser = Number.isFinite(loserRating) ? Math.round(loserRating) : INITIAL_RATING;

  const expectedWinner = 1 / (1 + Math.pow(10, (safeLoser - safeWinner) / 400));
  const rawGain = Math.round(kFactor * (1 - expectedWinner));
  const winnerDelta = Math.max(1, rawGain);
  const winnerAfter = safeWinner + winnerDelta;

  const rawLoserAfter = safeLoser - winnerDelta;
  const loserAfter = Math.max(MIN_RATING, rawLoserAfter);
  const loserDelta = loserAfter - safeLoser;

  return {
    winnerAfter,
    winnerDelta,
    loserAfter,
    loserDelta,
  };
}

export const PVP_MODE_META: Record<
  PvpMatchMode,
  { label: string; shortLabel: string; icon: string; rated: boolean }
> = {
  ranked: {
    label: 'レートマッチ',
    shortLabel: 'レート',
    icon: '🏆',
    rated: true,
  },
  casual: {
    label: '通常マッチ',
    shortLabel: '通常',
    icon: '⚔️',
    rated: false,
  },
  room: {
    label: 'ルームマッチ',
    shortLabel: 'ルーム',
    icon: '🔑',
    rated: false,
  },
};
