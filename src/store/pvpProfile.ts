import { clampInitialSyncRating, INITIAL_RATING, MIN_RATING } from '../../shared/rating';
import { PvpMatchMode, PvpRatingResult } from '../../shared/types';

export const PVP_PROFILE_STORAGE_KEY = 'soul_energy_pvp_profile_v1';
export const MAX_RECENT_MATCHES = 15;
const MAX_APPLIED_MATCH_IDS = 60;

export interface PvpRecentMatch {
  matchId: string;
  mode: PvpMatchMode;
  opponentName: string;
  won: boolean;
  ratingDelta: number;
  ratingAfter: number;
  timestamp: number;
}

export interface PvpProfile {
  playerId: string;
  rating: number;
  peakRating: number;
  rankedWins: number;
  rankedLosses: number;
  winStreak: number;
  bestStreak: number;
  casualWins: number;
  casualLosses: number;
  recentMatches: PvpRecentMatch[];
  appliedMatchIds: string[];
}

function generatePlayerId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `p_${globalThis.crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `p_${ts}_${rand}`;
}

export function createDefaultPvpProfile(playerId?: string): PvpProfile {
  return {
    playerId: playerId && playerId.trim().length >= 3 ? playerId.trim() : generatePlayerId(),
    rating: INITIAL_RATING,
    peakRating: INITIAL_RATING,
    rankedWins: 0,
    rankedLosses: 0,
    winStreak: 0,
    bestStreak: 0,
    casualWins: 0,
    casualLosses: 0,
    recentMatches: [],
    appliedMatchIds: [],
  };
}

function safeNonNegInt(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
}

function sanitizeRecentMatches(raw: unknown): PvpRecentMatch[] {
  if (!Array.isArray(raw)) return [];
  const validModes: PvpMatchMode[] = ['ranked', 'casual', 'room'];
  return raw
    .filter(
      (item): item is Partial<PvpRecentMatch> =>
        Boolean(item && typeof item === 'object' && typeof (item as PvpRecentMatch).matchId === 'string')
    )
    .map((item) => ({
      matchId: String(item.matchId),
      mode: validModes.includes(item.mode as PvpMatchMode) ? (item.mode as PvpMatchMode) : 'casual',
      opponentName:
        typeof item.opponentName === 'string' && item.opponentName.trim()
          ? item.opponentName.slice(0, 20)
          : '相手',
      won: Boolean(item.won),
      ratingDelta:
        typeof item.ratingDelta === 'number' && Number.isFinite(item.ratingDelta)
          ? Math.round(item.ratingDelta)
          : 0,
      ratingAfter: clampInitialSyncRating(item.ratingAfter),
      timestamp:
        typeof item.timestamp === 'number' && Number.isFinite(item.timestamp)
          ? item.timestamp
          : Date.now(),
    }))
    .slice(0, MAX_RECENT_MATCHES);
}

function getBrowserStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadPvpProfile(): PvpProfile {
  const storage = getBrowserStorage();
  if (!storage) {
    return createDefaultPvpProfile('ssr_player');
  }
  try {
    const raw = storage.getItem(PVP_PROFILE_STORAGE_KEY);
    if (!raw) {
      const created = createDefaultPvpProfile();
      savePvpProfile(created);
      return created;
    }
    const parsed = JSON.parse(raw) as Partial<PvpProfile>;
    const rating =
      typeof parsed.rating === 'number' && Number.isFinite(parsed.rating)
        ? Math.max(MIN_RATING, Math.round(parsed.rating))
        : INITIAL_RATING;
    const peakRating =
      typeof parsed.peakRating === 'number' && Number.isFinite(parsed.peakRating)
        ? Math.max(rating, Math.round(parsed.peakRating))
        : Math.max(rating, INITIAL_RATING);
    const winStreak = safeNonNegInt(parsed.winStreak);
    const bestStreak = Math.max(winStreak, safeNonNegInt(parsed.bestStreak));
    const recentMatches = sanitizeRecentMatches(parsed.recentMatches);
    const appliedMatchIds = Array.isArray(parsed.appliedMatchIds)
      ? parsed.appliedMatchIds
          .filter((id): id is string => typeof id === 'string' && id.length > 0)
          .slice(0, MAX_APPLIED_MATCH_IDS)
      : recentMatches.map((m) => m.matchId);

    const playerId =
      typeof parsed.playerId === 'string' && parsed.playerId.trim().length >= 3
        ? parsed.playerId.trim().slice(0, 64)
        : generatePlayerId();

    return {
      playerId,
      rating,
      peakRating,
      rankedWins: safeNonNegInt(parsed.rankedWins),
      rankedLosses: safeNonNegInt(parsed.rankedLosses),
      winStreak,
      bestStreak,
      casualWins: safeNonNegInt(parsed.casualWins),
      casualLosses: safeNonNegInt(parsed.casualLosses),
      recentMatches,
      appliedMatchIds,
    };
  } catch {
    return createDefaultPvpProfile();
  }
}

export function savePvpProfile(profile: PvpProfile): void {
  const storage = getBrowserStorage();
  if (!storage) return;
  try {
    storage.setItem(PVP_PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyPvpMatchResult(
  profile: PvpProfile,
  result: PvpRatingResult,
  now = Date.now()
): { nextProfile: PvpProfile; applied: boolean } {
  if (
    !result.matchId ||
    profile.appliedMatchIds.includes(result.matchId) ||
    profile.recentMatches.some((m) => m.matchId === result.matchId)
  ) {
    return { nextProfile: profile, applied: false };
  }

  let rating = profile.rating;
  let peakRating = profile.peakRating;
  let rankedWins = profile.rankedWins;
  let rankedLosses = profile.rankedLosses;
  let winStreak = profile.winStreak;
  let bestStreak = profile.bestStreak;
  let casualWins = profile.casualWins;
  let casualLosses = profile.casualLosses;

  if (result.matchMode === 'ranked') {
    rating = Math.max(MIN_RATING, Math.round(result.ratingAfter));
    peakRating = Math.max(peakRating, rating);
    if (result.won) {
      rankedWins += 1;
      winStreak += 1;
      bestStreak = Math.max(bestStreak, winStreak);
    } else {
      rankedLosses += 1;
      winStreak = 0;
    }
  } else if (result.matchMode === 'casual') {
    if (result.won) {
      casualWins += 1;
    } else {
      casualLosses += 1;
    }
  }

  const recentEntry: PvpRecentMatch = {
    matchId: result.matchId,
    mode: result.matchMode,
    opponentName: result.opponentName || '相手',
    won: result.won,
    ratingDelta: result.matchMode === 'ranked' ? result.ratingDelta : 0,
    ratingAfter: result.matchMode === 'ranked' ? rating : profile.rating,
    timestamp: now,
  };

  const nextProfile: PvpProfile = {
    ...profile,
    rating,
    peakRating,
    rankedWins,
    rankedLosses,
    winStreak,
    bestStreak,
    casualWins,
    casualLosses,
    recentMatches: [recentEntry, ...profile.recentMatches].slice(0, MAX_RECENT_MATCHES),
    appliedMatchIds: [result.matchId, ...profile.appliedMatchIds].slice(0, MAX_APPLIED_MATCH_IDS),
  };

  return { nextProfile, applied: true };
}
