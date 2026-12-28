import {
  ALL_CARDS,
  CARD_MAP,
  CPU_OPPONENTS,
  PREBUILT_DECKS,
  TOWER_OPPONENTS,
} from '../../shared/cards';
import { CardDef } from '../../shared/types';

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
  opponentIds: string[]; // 5 distinct opponent IDs from TOWER_OPPONENTS (fallback: CPU_OPPONENTS)
  wins: number; // 0..4 while run is active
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
}

export type PackType = 'standard' | 'red_blue' | 'green_pink' | 'white_black';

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
    subtitle: `全${ALL_CARDS.length}種（6クラス＋無色）から5枚封入！`,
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
    coins: 300, // Start with 300 coins so player can open 2 packs or enter Spiral Tower right away!
    wins: 0,
    losses: 0,
    ownedCards: buildStarterOwnedCards(),
    decks,
    activeDeckId: decks[0].id,
    unlockAllTestMode: false,
    spiralTowerRun: null,
    spiralTowerClears: 0,
    spiralTowerBestWins: 0,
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

export function loadProfile(): PlayerProfile {
  try {
    let raw = localStorage.getItem(STORAGE_KEY);
    let migratedFromLegacy = false;
    if (!raw) {
      raw = localStorage.getItem(LEGACY_STORAGE_KEY);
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

    // Guard persisted Spiral Tower run against corrupted data or removed opponents/cards
    // Accepts TOWER_OPPONENTS IDs (and legacy CPU_OPPONENTS IDs for seamless backward compatibility)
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
      const distinctOppIds = new Set(oppIds);
      const deckCards = Array.isArray(r.deckCards)
        ? r.deckCards.filter((id): id is string => typeof id === 'string' && Boolean(CARD_MAP[id]))
        : [];
      if (
        oppIds.length === 5 &&
        distinctOppIds.size === 5 &&
        deckCards.length === 40 &&
        typeof r.wins === 'number' &&
        Number.isInteger(r.wins) &&
        r.wins >= 0 &&
        r.wins < 5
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
          ? Math.min(5, Math.floor(parsed.spiralTowerBestWins))
          : 0,
    };
    if (migratedFromLegacy) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(loadedProfile));
      } catch {
        // Ignore storage quota errors during migration
      }
    }
    return loadedProfile;
  } catch {
    return createDefaultProfile();
  }
}

export function saveProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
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

function pickRandomByRarity(pool: CardDef[], rng: () => number): CardDef {
  return pool[Math.floor(rng() * pool.length) % pool.length];
}

function filterPackPool(packType: PackType): CardDef[] {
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

export function rollPackCards(
  ownedCards: Record<string, number>,
  packType: PackType = 'standard',
  rng: () => number = Math.random
): { nextOwned: Record<string, number>; pulled: PackResultCard[] } {
  const pool = filterPackPool(packType);
  const byRarity = {
    C: pool.filter((c) => c.rarity === 'C'),
    R: pool.filter((c) => c.rarity === 'R'),
    SR: pool.filter((c) => c.rarity === 'SR'),
    UR: pool.filter((c) => c.rarity === 'UR'),
  };

  const rollCard = (guaranteedHigh: boolean): CardDef => {
    const r = rng();
    if (guaranteedHigh) {
      if (r < 0.14 && byRarity.UR.length > 0) return pickRandomByRarity(byRarity.UR, rng);
      if (r < 0.45 && byRarity.SR.length > 0) return pickRandomByRarity(byRarity.SR, rng);
      return pickRandomByRarity(byRarity.R.length > 0 ? byRarity.R : pool, rng);
    } else {
      if (r < 0.04 && byRarity.UR.length > 0) return pickRandomByRarity(byRarity.UR, rng);
      if (r < 0.18 && byRarity.SR.length > 0) return pickRandomByRarity(byRarity.SR, rng);
      if (r < 0.5 && byRarity.R.length > 0) return pickRandomByRarity(byRarity.R, rng);
      return pickRandomByRarity(byRarity.C.length > 0 ? byRarity.C : pool, rng);
    }
  };

  const nextOwned = { ...ownedCards };
  const pulled: PackResultCard[] = [];

  for (let i = 0; i < 5; i++) {
    const card = rollCard(i === 4); // 5th card guaranteed R/SR/UR!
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
