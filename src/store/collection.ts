import { ALL_CARDS, CARD_MAP, PREBUILT_DECKS } from '../../shared/cards';
import { CardDef } from '../../shared/types';

export interface SavedDeck {
  id: string;
  name: string;
  cards: string[];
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
}

const STORAGE_KEY = 'soul_memory_tcg_profile_v1';
export const PACK_PRICE = 100;

export function buildStarterOwnedCards(): Record<string, number> {
  const owned: Record<string, number> = {};
  // Ensure every card used in the 4 prebuilt decks is owned in sufficient quantity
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
    coins: 300, // Start with 300 coins so player can open 3 packs right away!
    wins: 0,
    losses: 0,
    ownedCards: buildStarterOwnedCards(),
    decks,
    activeDeckId: decks[0].id,
    unlockAllTestMode: false,
  };
}

export function loadProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultProfile();
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const fallback = createDefaultProfile();
    return {
      playerName: parsed.playerName || fallback.playerName,
      coins: typeof parsed.coins === 'number' ? parsed.coins : fallback.coins,
      wins: typeof parsed.wins === 'number' ? parsed.wins : 0,
      losses: typeof parsed.losses === 'number' ? parsed.losses : 0,
      ownedCards: parsed.ownedCards ?? fallback.ownedCards,
      decks: parsed.decks && parsed.decks.length > 0 ? parsed.decks : fallback.decks,
      activeDeckId: parsed.activeDeckId || fallback.activeDeckId,
      unlockAllTestMode: !!parsed.unlockAllTestMode,
    };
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

function pickRandomByRarity(pool: CardDef[]): CardDef {
  return pool[Math.floor(Math.random() * pool.length)];
}

export function openCardPack(
  profile: PlayerProfile,
  packType: 'standard' | 'red_blue' | 'green_pink' | 'white_black' = 'standard'
): { nextProfile: PlayerProfile; pulled: PackResultCard[] } | null {
  if (profile.coins < PACK_PRICE) return null;

  const filterPool = (cards: CardDef[]): CardDef[] => {
    if (packType === 'red_blue') {
      return cards.filter((c) => c.color === 'red' || c.color === 'blue' || c.color === 'rainbow');
    }
    if (packType === 'green_pink') {
      return cards.filter((c) => c.color === 'green' || c.color === 'pink' || c.color === 'rainbow');
    }
    if (packType === 'white_black') {
      return cards.filter((c) => c.color === 'white' || c.color === 'black' || c.color === 'rainbow');
    }
    return cards;
  };

  const pool = filterPool(ALL_CARDS);
  const byRarity = {
    C: pool.filter((c) => c.rarity === 'C'),
    R: pool.filter((c) => c.rarity === 'R'),
    SR: pool.filter((c) => c.rarity === 'SR'),
    UR: pool.filter((c) => c.rarity === 'UR'),
  };

  const rollCard = (guaranteedHigh: boolean): CardDef => {
    const r = Math.random();
    if (guaranteedHigh) {
      if (r < 0.14 && byRarity.UR.length > 0) return pickRandomByRarity(byRarity.UR);
      if (r < 0.45 && byRarity.SR.length > 0) return pickRandomByRarity(byRarity.SR);
      return pickRandomByRarity(byRarity.R.length > 0 ? byRarity.R : pool);
    } else {
      if (r < 0.04 && byRarity.UR.length > 0) return pickRandomByRarity(byRarity.UR);
      if (r < 0.18 && byRarity.SR.length > 0) return pickRandomByRarity(byRarity.SR);
      if (r < 0.5 && byRarity.R.length > 0) return pickRandomByRarity(byRarity.R);
      return pickRandomByRarity(byRarity.C.length > 0 ? byRarity.C : pool);
    }
  };

  const nextOwned = { ...profile.ownedCards };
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

  const nextProfile: PlayerProfile = {
    ...profile,
    coins: profile.coins - PACK_PRICE,
    ownedCards: nextOwned,
  };

  return { nextProfile, pulled };
}
