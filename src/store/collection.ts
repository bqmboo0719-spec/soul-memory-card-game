import {
  ALL_CARDS,
  CARD_MAP,
  CPU_OPPONENTS,
  PREBUILT_DECKS,
  TOWER_OPPONENTS,
} from '../../shared/cards';
import { CardDef, Color, Rarity } from '../../shared/types';

export interface SavedDeck {
  id: string;
  name: string;
  cards: string[];
}

export interface SpiralTowerRun {
  id: string;
  deckId: string;
  deckName: string;
  deckCards: string[];
  opponentIds: string[]; // 10 opponent IDs from TOWER_OPPONENTS (Floors 1-6 all 6 classes, 7-10 4 distinct, no adjacent duplicates)
  wins: number; // 0..9 while run is active
  startedAt: number;
}

export interface PlayerProfile {
  playerName: string;
  coins: number;
  wins: number;
  losses: number;
  ownedCards: Record<string, number>;
  decks: SavedDeck[];
  activeDeckId: string;
  unlockAllTestMode: boolean;
  spiralTowerRun: SpiralTowerRun | null;
  spiralTowerClears: number;
  spiralTowerBestWins: number;
  packTickets?: Partial<Record<PackType, number>>;
}

export type PackType = 'standard' | 'red_blue' | 'green_pink' | 'white_black';
export type PackId = PackType;
export type PlayerCollection = PlayerProfile;

export interface GiftRewards {
  coins?: number;
  packTickets?: Partial<Record<PackType, number>>;
}

export interface PackInfo {
  id: PackType;
  name: string;
  shortName: string;
  subtitle: string;
  gradient: string;
  border: string;
}

export const PACK_CATALOG: PackInfo[] = [
  {
    id: 'standard',
    name: 'ソウルエナジー基本パック',
    shortName: '基本パック',
    subtitle: `全${ALL_CARDS.length}種（6クラス×20種）から5枚封入！`,
    gradient: 'linear-gradient(135deg, #1e1b4b, #312e81 45%, #581c87)',
    border: '#818cf8',
  },
  {
    id: 'red_blue',
    name: '紅蓮＆蒼穹ブースター',
    shortName: '紅蓮＆蒼穹',
    subtitle: 'ファイター(赤)＆マジシャン(青)のカードが出やすい！',
    gradient: 'linear-gradient(135deg, #7f1d1d, #1e3a8a)',
    border: '#38bdf8',
  },
  {
    id: 'green_pink',
    name: '翠森＆桜舞ブースター',
    shortName: '翠森＆桜舞',
    subtitle: 'サモナー(緑)＆ダンサー(桃)のカードが出やすい！',
    gradient: 'linear-gradient(135deg, #14532d, #831843)',
    border: '#34d399',
  },
  {
    id: 'white_black',
    name: '聖光＆冥府ブースター',
    shortName: '聖光＆冥府',
    subtitle: 'プリースト(白)＆ウィザード(黒)のカードが出やすい！',
    gradient: 'linear-gradient(135deg, #334155, #4c1d95)',
    border: '#c084fc',
  },
];

// Future-proof pool for random reward packs (Set 2 / Set 3 packs can be appended to PACK_CATALOG)
export const REWARD_PACK_POOL: PackType[] = PACK_CATALOG.map((p) => p.id);

export const PACK_INFO_MAP: Record<PackType, PackInfo> = Object.fromEntries(
  PACK_CATALOG.map((p) => [p.id, p])
) as Record<PackType, PackInfo>;

export const STORAGE_KEY = 'soul_energy_tcg_profile_v1';
export const LEGACY_STORAGE_KEY = 'soul_memory_tcg_profile_v1';
export const PACK_PRICE = 150;
export const MULTI_PACK_COUNT = 10;
export const MULTI_PACK_PRICE = PACK_PRICE * MULTI_PACK_COUNT;

export const PACK_CARDS_PER_PACK = 5;
export const PACK_NORMAL_SLOT_COUNT = 4;
export const PACK_GUARANTEED_SLOT_COUNT = 1;
export const PACK_RARITY_ORDER: readonly Rarity[] = ['UR', 'SR', 'R', 'C'];

/**
 * Single source of truth for pack slot drop probabilities (in exact integer percent, sum === 100).
 * Both rollPackCards() and getPackDropRates() read exclusively from these constants.
 */
export const PACK_NORMAL_SLOT_PERCENT: Readonly<Record<Rarity, number>> = {
  UR: 4,
  SR: 14,
  R: 32,
  C: 50,
};

export const PACK_GUARANTEED_SLOT_PERCENT: Readonly<Record<Rarity, number>> = {
  UR: 14,
  SR: 31,
  R: 55,
  C: 0,
};

export function buildStarterOwnedCards(): Record<string, number> {
  const owned: Record<string, number> = {};
  // Ensure every card used in the 6 class beginner starter decks is owned in sufficient quantity
  for (const preset of PREBUILT_DECKS) {
    const counts: Record<string, number> = {};
    for (const id of preset.cards) {
      counts[id] = (counts[id] ?? 0) + 1;
    }
    for (const [id, count] of Object.entries(counts)) {
      owned[id] = Math.max(owned[id] ?? 0, count);
    }
  }
  // Also grant 2 copies of all C cards across all 6 classes so players can freely mix colors immediately
  for (const card of ALL_CARDS) {
    if (card.rarity === 'C') {
      owned[card.id] = Math.max(owned[card.id] ?? 0, 2);
    }
  }
  return owned;
}

export function createDefaultProfile(): PlayerProfile {
  const decks: SavedDeck[] = PREBUILT_DECKS.map((p) => ({
    id: p.id,
    name: p.name,
    cards: [...p.cards],
  }));
  return {
    playerName: 'プレイヤー',
    coins: 450, // Start with 450 coins (3 packs worth at 150 coins/pack, or Spiral Tower entry + 1 pack)
    wins: 0,
    losses: 0,
    ownedCards: buildStarterOwnedCards(),
    decks,
    activeDeckId: decks[0].id,
    unlockAllTestMode: false,
    spiralTowerRun: null,
    spiralTowerClears: 0,
    spiralTowerBestWins: 0,
    packTickets: {},
  };
}

export function addMissingStarterDecks(
  profile: PlayerProfile
): { nextProfile: PlayerProfile; addedCount: number } {
  const existingIds = new Set(profile.decks.map((d) => d.id));
  const missingDecks: SavedDeck[] = PREBUILT_DECKS.filter((p) => !existingIds.has(p.id)).map(
    (p) => ({
      id: p.id,
      name: p.name,
      cards: [...p.cards],
    })
  );

  const starterOwned = buildStarterOwnedCards();
  const mergedOwned: Record<string, number> = { ...profile.ownedCards };
  let ownedChanged = false;
  for (const [id, count] of Object.entries(starterOwned)) {
    const prev = mergedOwned[id] ?? 0;
    if (count > prev) {
      mergedOwned[id] = count;
      ownedChanged = true;
    }
  }

  if (missingDecks.length === 0 && !ownedChanged) {
    return { nextProfile: profile, addedCount: 0 };
  }

  return {
    nextProfile: {
      ...profile,
      ownedCards: mergedOwned,
      decks: [...profile.decks, ...missingDecks],
    },
    addedCount: missingDecks.length,
  };
}

const VALID_PACK_IDS: ReadonlySet<PackType> = new Set(PACK_CATALOG.map((p) => p.id));

function sanitizePackTickets(raw: unknown): Partial<Record<PackType, number>> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Partial<Record<PackType, number>> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (
      VALID_PACK_IDS.has(key as PackType) &&
      typeof val === 'number' &&
      Number.isFinite(val) &&
      val > 0
    ) {
      result[key as PackType] = Math.floor(val);
    }
  }
  return result;
}

function getProfileStorage(): Storage | null {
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

export function loadProfile(storage: Storage | null = getProfileStorage()): PlayerProfile {
  if (!storage) return createDefaultProfile();
  try {
    let raw = storage.getItem(STORAGE_KEY);
    let migratedFromLegacy = false;
    if (!raw) {
      raw = storage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        migratedFromLegacy = true;
      }
    }
    if (!raw) return createDefaultProfile();
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const fallback = createDefaultProfile();

    // Guard saved ownedCards against any removed/unknown card IDs
    const rawOwned =
      parsed.ownedCards && typeof parsed.ownedCards === 'object'
        ? parsed.ownedCards
        : fallback.ownedCards;
    const sanitizedOwned: Record<string, number> = {};
    for (const [id, count] of Object.entries(rawOwned)) {
      if (CARD_MAP[id] && typeof count === 'number' && count > 0) {
        sanitizedOwned[id] = count;
      }
    }

    // Guard saved decks against any removed/unknown card IDs so BattleBoard/DeckBuilder/CpuLobby never crash
    const rawDecks = Array.isArray(parsed.decks) && parsed.decks.length > 0 ? parsed.decks : fallback.decks;
    const sanitizedDecks: SavedDeck[] = rawDecks
      .filter((d): d is SavedDeck => Boolean(d && typeof d.id === 'string' && Array.isArray(d.cards)))
      .map((d) => ({
        id: d.id,
        name: typeof d.name === 'string' && d.name.trim() ? d.name : 'カスタムデッキ',
        cards: d.cards.filter((id) => typeof id === 'string' && Boolean(CARD_MAP[id])),
      }));
    const finalDecks = sanitizedDecks.length > 0 ? sanitizedDecks : fallback.decks;
    const activeDeckId = finalDecks.some((d) => d.id === parsed.activeDeckId)
      ? (parsed.activeDeckId as string)
      : finalDecks[0].id;

    // Guard persisted Spiral Tower run against legacy 5-floor runs, corrupted data, or removed opponents/cards
    // Accepts TOWER_OPPONENTS IDs (and legacy CPU_OPPONENTS IDs for backward compatibility)
    const TOWER_RUN_FLOORS = 10;
    const validOpponentIds = new Set([
      ...TOWER_OPPONENTS.map((c) => c.id),
      ...CPU_OPPONENTS.map((c) => c.id),
    ]);
    let sanitizedTowerRun: SpiralTowerRun | null = null;
    if (parsed.spiralTowerRun && typeof parsed.spiralTowerRun === 'object') {
      const r = parsed.spiralTowerRun as Partial<SpiralTowerRun>;
      const oppIds = Array.isArray(r.opponentIds)
        ? r.opponentIds.filter((id): id is string => typeof id === 'string' && validOpponentIds.has(id))
        : [];
      const hasNoBackToBackDuplicates = oppIds.every((id, idx) => idx === 0 || id !== oppIds[idx - 1]);
      const deckCards = Array.isArray(r.deckCards)
        ? r.deckCards.filter((id): id is string => typeof id === 'string' && Boolean(CARD_MAP[id]))
        : [];
      if (
        oppIds.length === TOWER_RUN_FLOORS &&
        hasNoBackToBackDuplicates &&
        deckCards.length === 40 &&
        typeof r.wins === 'number' &&
        Number.isInteger(r.wins) &&
        r.wins >= 0 &&
        r.wins < TOWER_RUN_FLOORS
      ) {
        sanitizedTowerRun = {
          id: typeof r.id === 'string' && r.id ? r.id : `tower_${Date.now()}`,
          deckId: typeof r.deckId === 'string' ? r.deckId : activeDeckId,
          deckName: typeof r.deckName === 'string' && r.deckName.trim() ? r.deckName : '使用デッキ',
          deckCards,
          opponentIds: oppIds,
          wins: r.wins,
          startedAt: typeof r.startedAt === 'number' ? r.startedAt : Date.now(),
        };
      }
    }

    const loadedProfile: PlayerProfile = {
      playerName: parsed.playerName || fallback.playerName,
      coins: typeof parsed.coins === 'number' ? parsed.coins : fallback.coins,
      wins: typeof parsed.wins === 'number' ? parsed.wins : 0,
      losses: typeof parsed.losses === 'number' ? parsed.losses : 0,
      ownedCards: Object.keys(sanitizedOwned).length > 0 ? sanitizedOwned : fallback.ownedCards,
      decks: finalDecks,
      activeDeckId,
      unlockAllTestMode: !!parsed.unlockAllTestMode,
      spiralTowerRun: sanitizedTowerRun,
      spiralTowerClears:
        typeof parsed.spiralTowerClears === 'number' && parsed.spiralTowerClears >= 0
          ? Math.floor(parsed.spiralTowerClears)
          : 0,
      spiralTowerBestWins:
        typeof parsed.spiralTowerBestWins === 'number' && parsed.spiralTowerBestWins >= 0
          ? Math.min(TOWER_RUN_FLOORS, Math.floor(parsed.spiralTowerBestWins))
          : 0,
      packTickets: sanitizePackTickets(parsed.packTickets),
    };
    if (migratedFromLegacy) {
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(loadedProfile));
      } catch {
        // Ignore storage quota errors during migration
      }
    }
    return loadedProfile;
  } catch {
    return createDefaultProfile();
  }
}

export function saveProfile(
  profile: PlayerProfile,
  storage: Storage | null = getProfileStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function getPackTickets(profile: PlayerProfile, packId: PackType): number {
  const val = profile.packTickets?.[packId];
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return 0;
  return Math.floor(val);
}

export function getTotalPackTickets(profile: PlayerProfile): number {
  let total = 0;
  for (const pack of PACK_CATALOG) {
    total += getPackTickets(profile, pack.id);
  }
  return total;
}

export function grantGiftRewards(
  profile: PlayerProfile,
  rewards: GiftRewards
): PlayerProfile {
  const coinDelta =
    typeof rewards.coins === 'number' && Number.isFinite(rewards.coins) && rewards.coins > 0
      ? Math.floor(rewards.coins)
      : 0;

  const nextTickets: Partial<Record<PackType, number>> = {
    ...sanitizePackTickets(profile.packTickets),
  };

  if (rewards.packTickets) {
    for (const [key, amount] of Object.entries(rewards.packTickets)) {
      if (
        VALID_PACK_IDS.has(key as PackType) &&
        typeof amount === 'number' &&
        Number.isFinite(amount) &&
        amount > 0
      ) {
        const packId = key as PackType;
        nextTickets[packId] = (nextTickets[packId] ?? 0) + Math.floor(amount);
      }
    }
  }

  return {
    ...profile,
    coins: profile.coins + coinDelta,
    packTickets: nextTickets,
  };
}

export function getOwnedCount(profile: PlayerProfile, cardId: string): number {
  if (profile.unlockAllTestMode) return 4;
  return profile.ownedCards[cardId] ?? 0;
}

export function getCollectionStats(profile: PlayerProfile): {
  uniqueOwned: number;
  totalCards: number;
} {
  const totalCards = ALL_CARDS.length;
  if (profile.unlockAllTestMode) {
    return { uniqueOwned: totalCards, totalCards };
  }
  const uniqueOwned = ALL_CARDS.filter((c) => (profile.ownedCards[c.id] ?? 0) > 0).length;
  return { uniqueOwned, totalCards };
}

export interface PackResultCard {
  card: CardDef;
  isNew: boolean;
  newCount: number;
}

export interface RewardPackOpening {
  packType: PackType;
  packName: string;
  shortName: string;
  gradient: string;
  border: string;
  pulled: PackResultCard[];
}

export interface PackRarityDropRate {
  rarity: Rarity;
  cardCount: number;
  normalSlotRate: number; // percentage 0..100
  guaranteedSlotRate: number; // percentage 0..100
  perCardNormalRate: number; // percentage 0..100
  perCardGuaranteedRate: number; // percentage 0..100
  cards: CardDef[];
}

export interface PackDropRates {
  packType: PackType;
  packName: string;
  totalCardsInPool: number;
  cardsPerPack: number;
  normalSlotCount: number;
  guaranteedSlotCount: number;
  byRarity: Record<Rarity, PackRarityDropRate>;
  orderedRarities: PackRarityDropRate[];
  normalSlotTotal: number;
  guaranteedSlotTotal: number;
}

const POOL_COLOR_ORDER: Record<Color, number> = {
  red: 0,
  blue: 1,
  green: 2,
  pink: 3,
  white: 4,
  black: 5,
  rainbow: 6,
};

function pickRandomByRarity(pool: CardDef[], rng: () => number): CardDef {
  return pool[Math.floor(rng() * pool.length) % pool.length];
}

export function getPackPool(packType: PackType): CardDef[] {
  if (packType === 'red_blue') {
    return ALL_CARDS.filter((c) => c.color === 'red' || c.color === 'blue');
  }
  if (packType === 'green_pink') {
    return ALL_CARDS.filter((c) => c.color === 'green' || c.color === 'pink');
  }
  if (packType === 'white_black') {
    return ALL_CARDS.filter((c) => c.color === 'white' || c.color === 'black');
  }
  return ALL_CARDS;
}

export function getPackDropRates(packType: PackType): PackDropRates {
  const pool = getPackPool(packType);
  const packInfo = PACK_INFO_MAP[packType];
  const sortPoolCards = (cards: CardDef[]) =>
    [...cards].sort(
      (a, b) =>
        POOL_COLOR_ORDER[a.color] - POOL_COLOR_ORDER[b.color] ||
        a.cost - b.cost ||
        a.name.localeCompare(b.name, 'ja')
    );

  const grouped: Record<Rarity, CardDef[]> = {
    UR: sortPoolCards(pool.filter((c) => c.rarity === 'UR')),
    SR: sortPoolCards(pool.filter((c) => c.rarity === 'SR')),
    R: sortPoolCards(pool.filter((c) => c.rarity === 'R')),
    C: sortPoolCards(pool.filter((c) => c.rarity === 'C')),
  };

  // Compute effective slot probabilities mirroring rollPackCards' exact cutoff & fallback behavior
  const normalRates: Record<Rarity, number> = { UR: 0, SR: 0, R: 0, C: 0 };
  let normalCarry = 0;
  for (const rarity of PACK_RARITY_ORDER) {
    const base = PACK_NORMAL_SLOT_PERCENT[rarity];
    if (rarity === 'C') {
      if (grouped.C.length > 0) {
        normalRates.C = base + normalCarry;
      } else {
        // Fallback evenly across entire pool if C bucket were empty
        for (const rKey of PACK_RARITY_ORDER) {
          normalRates[rKey] += ((base + normalCarry) * grouped[rKey].length) / Math.max(1, pool.length);
        }
      }
    } else if (grouped[rarity].length > 0) {
      normalRates[rarity] = base + normalCarry;
      normalCarry = 0;
    } else {
      normalCarry += base;
    }
  }

  const guaranteedRates: Record<Rarity, number> = { UR: 0, SR: 0, R: 0, C: 0 };
  let guaranteedCarry = 0;
  for (const rarity of ['UR', 'SR', 'R'] as const) {
    const base = PACK_GUARANTEED_SLOT_PERCENT[rarity];
    if (rarity === 'R') {
      if (grouped.R.length > 0) {
        guaranteedRates.R = base + guaranteedCarry;
      } else {
        for (const rKey of PACK_RARITY_ORDER) {
          guaranteedRates[rKey] +=
            ((base + guaranteedCarry) * grouped[rKey].length) / Math.max(1, pool.length);
        }
      }
    } else if (grouped[rarity].length > 0) {
      guaranteedRates[rarity] = base + guaranteedCarry;
      guaranteedCarry = 0;
    } else {
      guaranteedCarry += base;
    }
  }

  const orderedRarities: PackRarityDropRate[] = PACK_RARITY_ORDER.map((rarity) => {
    const cards = grouped[rarity];
    const cardCount = cards.length;
    const normalSlotRate = normalRates[rarity];
    const guaranteedSlotRate = guaranteedRates[rarity];
    return {
      rarity,
      cardCount,
      normalSlotRate,
      guaranteedSlotRate,
      perCardNormalRate: cardCount > 0 ? normalSlotRate / cardCount : 0,
      perCardGuaranteedRate: cardCount > 0 ? guaranteedSlotRate / cardCount : 0,
      cards,
    };
  });

  const byRarity = Object.fromEntries(
    orderedRarities.map((entry) => [entry.rarity, entry])
  ) as Record<Rarity, PackRarityDropRate>;

  const normalSlotTotal = orderedRarities.reduce((sum, entry) => sum + entry.normalSlotRate, 0);
  const guaranteedSlotTotal = orderedRarities.reduce(
    (sum, entry) => sum + entry.guaranteedSlotRate,
    0
  );

  return {
    packType,
    packName: packInfo.name,
    totalCardsInPool: pool.length,
    cardsPerPack: PACK_CARDS_PER_PACK,
    normalSlotCount: PACK_NORMAL_SLOT_COUNT,
    guaranteedSlotCount: PACK_GUARANTEED_SLOT_COUNT,
    byRarity,
    orderedRarities,
    normalSlotTotal,
    guaranteedSlotTotal,
  };
}

export function formatDropRatePercent(percent: number, decimals = 2): string {
  if (percent <= 0) return '0%';
  if (Number.isInteger(percent)) return `${percent.toFixed(1)}%`;
  const fixed = percent.toFixed(decimals);
  return `${fixed}%`;
}

export function rollPackCards(
  ownedCards: Record<string, number>,
  packType: PackType = 'standard',
  rng: () => number = Math.random
): { nextOwned: Record<string, number>; pulled: PackResultCard[] } {
  const pool = getPackPool(packType);
  const byRarity = {
    C: pool.filter((c) => c.rarity === 'C'),
    R: pool.filter((c) => c.rarity === 'R'),
    SR: pool.filter((c) => c.rarity === 'SR'),
    UR: pool.filter((c) => c.rarity === 'UR'),
  };

  const normalUrCutoff = PACK_NORMAL_SLOT_PERCENT.UR / 100;
  const normalSrCutoff = (PACK_NORMAL_SLOT_PERCENT.UR + PACK_NORMAL_SLOT_PERCENT.SR) / 100;
  const normalRCutoff =
    (PACK_NORMAL_SLOT_PERCENT.UR + PACK_NORMAL_SLOT_PERCENT.SR + PACK_NORMAL_SLOT_PERCENT.R) / 100;

  const guaranteedUrCutoff = PACK_GUARANTEED_SLOT_PERCENT.UR / 100;
  const guaranteedSrCutoff =
    (PACK_GUARANTEED_SLOT_PERCENT.UR + PACK_GUARANTEED_SLOT_PERCENT.SR) / 100;

  const rollCard = (guaranteedHigh: boolean): CardDef => {
    const r = rng();
    if (guaranteedHigh) {
      if (r < guaranteedUrCutoff && byRarity.UR.length > 0) return pickRandomByRarity(byRarity.UR, rng);
      if (r < guaranteedSrCutoff && byRarity.SR.length > 0) return pickRandomByRarity(byRarity.SR, rng);
      return pickRandomByRarity(byRarity.R.length > 0 ? byRarity.R : pool, rng);
    } else {
      if (r < normalUrCutoff && byRarity.UR.length > 0) return pickRandomByRarity(byRarity.UR, rng);
      if (r < normalSrCutoff && byRarity.SR.length > 0) return pickRandomByRarity(byRarity.SR, rng);
      if (r < normalRCutoff && byRarity.R.length > 0) return pickRandomByRarity(byRarity.R, rng);
      return pickRandomByRarity(byRarity.C.length > 0 ? byRarity.C : pool, rng);
    }
  };

  const nextOwned = { ...ownedCards };
  const pulled: PackResultCard[] = [];

  for (let i = 0; i < PACK_CARDS_PER_PACK; i++) {
    const card = rollCard(i === PACK_CARDS_PER_PACK - 1); // 5th card guaranteed R/SR/UR!
    const prev = nextOwned[card.id] ?? 0;
    const next = prev + 1;
    nextOwned[card.id] = next;
    pulled.push({
      card: CARD_MAP[card.id],
      isNew: prev === 0,
      newCount: next,
    });
  }

  return { nextOwned, pulled };
}

export function openCardPack(
  profile: PlayerProfile,
  packType: PackType = 'standard',
  rng: () => number = Math.random
): { nextProfile: PlayerProfile; pulled: PackResultCard[] } | null {
  if (profile.coins < PACK_PRICE) return null;
  const { nextOwned, pulled } = rollPackCards(profile.ownedCards, packType, rng);
  const nextProfile: PlayerProfile = {
    ...profile,
    coins: profile.coins - PACK_PRICE,
    ownedCards: nextOwned,
  };
  return { nextProfile, pulled };
}

export function openCardPacks(
  profile: PlayerProfile,
  packType: PackType = 'standard',
  count = 1,
  rng: () => number = Math.random
): { nextProfile: PlayerProfile; packs: RewardPackOpening[] } | null {
  const safeCount = Math.max(1, Math.floor(count));
  const totalCost = PACK_PRICE * safeCount;
  if (profile.coins < totalCost) return null;

  const info = PACK_INFO_MAP[packType];
  let currentOwned = { ...profile.ownedCards };
  const packs: RewardPackOpening[] = [];

  for (let i = 0; i < safeCount; i++) {
    const rolled = rollPackCards(currentOwned, packType, rng);
    currentOwned = rolled.nextOwned;
    packs.push({
      packType,
      packName: info.name,
      shortName: info.shortName,
      gradient: info.gradient,
      border: info.border,
      pulled: rolled.pulled,
    });
  }

  const nextProfile: PlayerProfile = {
    ...profile,
    coins: profile.coins - totalCost,
    ownedCards: currentOwned,
  };
  return { nextProfile, packs };
}

export function openPackWithTicket(
  profile: PlayerProfile,
  packType: PackType = 'standard',
  count = 1,
  rng: () => number = Math.random
): {
  nextProfile: PlayerProfile;
  packs: RewardPackOpening[];
  usedTickets: number;
  spentCoins: number;
} | null {
  const safeCount = Math.max(1, Math.floor(count));
  const availableTickets = getPackTickets(profile, packType);
  if (availableTickets < safeCount) return null;

  const info = PACK_INFO_MAP[packType];
  let currentOwned = { ...profile.ownedCards };
  const packs: RewardPackOpening[] = [];

  for (let i = 0; i < safeCount; i++) {
    const rolled = rollPackCards(currentOwned, packType, rng);
    currentOwned = rolled.nextOwned;
    packs.push({
      packType,
      packName: info.name,
      shortName: info.shortName,
      gradient: info.gradient,
      border: info.border,
      pulled: rolled.pulled,
    });
  }

  const nextTickets: Partial<Record<PackType, number>> = {
    ...sanitizePackTickets(profile.packTickets),
  };
  const remaining = availableTickets - safeCount;
  if (remaining > 0) {
    nextTickets[packType] = remaining;
  } else {
    delete nextTickets[packType];
  }

  const nextProfile: PlayerProfile = {
    ...profile,
    ownedCards: currentOwned,
    packTickets: nextTickets,
  };

  return {
    nextProfile,
    packs,
    usedTickets: safeCount,
    spentCoins: 0,
  };
}

export function buyPackWithTicketOrCoins(
  profile: PlayerProfile,
  packType: PackType = 'standard',
  count = 1,
  rng: () => number = Math.random
): {
  nextProfile: PlayerProfile;
  packs: RewardPackOpening[];
  paymentMethod: 'ticket' | 'coins';
  usedTickets: number;
  spentCoins: number;
} | null {
  const safeCount = Math.max(1, Math.floor(count));
  if (getPackTickets(profile, packType) >= safeCount) {
    const ticketRes = openPackWithTicket(profile, packType, safeCount, rng);
    if (ticketRes) {
      return {
        ...ticketRes,
        paymentMethod: 'ticket',
      };
    }
  }
  const coinRes = openCardPacks(profile, packType, safeCount, rng);
  if (!coinRes) return null;
  return {
    ...coinRes,
    paymentMethod: 'coins',
    usedTickets: 0,
    spentCoins: PACK_PRICE * safeCount,
  };
}

/**
 * Grants N random packs drawn from REWARD_PACK_POOL directly into ownedCards
 * (5 cards per pack, 5th guaranteed R/SR/UR) and returns detailed pack results for UI reveal.
 */
export function grantRandomRewardPacks(
  ownedCards: Record<string, number>,
  packCount: number,
  rng: () => number = Math.random
): { nextOwned: Record<string, number>; packs: RewardPackOpening[] } {
  let currentOwned = { ...ownedCards };
  const packs: RewardPackOpening[] = [];
  const count = Math.max(0, Math.floor(packCount));

  for (let i = 0; i < count; i++) {
    const packType =
      REWARD_PACK_POOL[Math.floor(rng() * REWARD_PACK_POOL.length) % REWARD_PACK_POOL.length];
    const info = PACK_INFO_MAP[packType];
    const rolled = rollPackCards(currentOwned, packType, rng);
    currentOwned = rolled.nextOwned;
    packs.push({
      packType,
      packName: info.name,
      shortName: info.shortName,
      gradient: info.gradient,
      border: info.border,
      pulled: rolled.pulled,
    });
  }

  return { nextOwned: currentOwned, packs };
}
