import { CPU_OPPONENTS, CpuOpponent, TOWER_OPPONENTS } from '../../shared/cards';
import { validateDeck } from '../../shared/engine';
import {
  grantRandomRewardPacks,
  PlayerProfile,
  RewardPackOpening,
  SpiralTowerRun,
} from './collection';

export const SPIRAL_TOWER_ENTRY_FEE = 300;
export const SPIRAL_TOWER_FLOORS = 10;

export interface SpiralTowerRewardTier {
  wins: number;
  coins: number;
  packs: number;
  floorCoins: number;
  floorPacks: number;
  label: string;
  subLabel: string;
  highlight?: string;
  isMilestone?: boolean;
}

export const SPIRAL_TOWER_REWARDS: SpiralTowerRewardTier[] = [
  {
    wins: 0,
    coins: 80,
    packs: 0,
    floorCoins: 0,
    floorPacks: 0,
    label: '0勝',
    subLabel: '1F敗退',
  },
  {
    wins: 1,
    coins: 120,
    packs: 0,
    floorCoins: 120,
    floorPacks: 0,
    label: '1勝',
    subLabel: '1F突破（2F敗退）',
  },
  {
    wins: 2,
    coins: 270,
    packs: 0,
    floorCoins: 150,
    floorPacks: 0,
    label: '2勝',
    subLabel: '2F突破（3F敗退）',
  },
  {
    wins: 3,
    coins: 450,
    packs: 1,
    floorCoins: 180,
    floorPacks: 1,
    label: '3勝',
    subLabel: '3F突破（4F敗退）',
    highlight: '黒字転換！',
    isMilestone: true,
  },
  {
    wins: 4,
    coins: 650,
    packs: 1,
    floorCoins: 200,
    floorPacks: 0,
    label: '4勝',
    subLabel: '4F突破（5F敗退）',
  },
  {
    wins: 5,
    coins: 900,
    packs: 2,
    floorCoins: 250,
    floorPacks: 1,
    label: '5勝',
    subLabel: '5F突破（6F敗退）',
    highlight: '折り返し報酬！',
    isMilestone: true,
  },
  {
    wins: 6,
    coins: 1180,
    packs: 2,
    floorCoins: 280,
    floorPacks: 0,
    label: '6勝',
    subLabel: '6F突破（7F敗退）',
  },
  {
    wins: 7,
    coins: 1500,
    packs: 3,
    floorCoins: 320,
    floorPacks: 1,
    label: '7勝',
    subLabel: '7F突破（8F敗退）',
    highlight: '後半マイルストーン！',
    isMilestone: true,
  },
  {
    wins: 8,
    coins: 1860,
    packs: 3,
    floorCoins: 360,
    floorPacks: 0,
    label: '8勝',
    subLabel: '8F突破（9F敗退）',
  },
  {
    wins: 9,
    coins: 2280,
    packs: 4,
    floorCoins: 420,
    floorPacks: 1,
    label: '9勝',
    subLabel: '9F突破（10F敗退）',
    highlight: '最上階前哨戦！',
    isMilestone: true,
  },
  {
    wins: 10,
    coins: 3180,
    packs: 8,
    floorCoins: 900,
    floorPacks: 4,
    label: '10連勝',
    subLabel: '最上階 10F 制覇！',
    highlight: '最上階制覇・大報酬！',
    isMilestone: true,
  },
];

export type SpiralTowerOutcome =
  | {
      status: 'advanced';
      clearedFloor: number;
      wins: number;
      nextFloor: number;
      defeatedOpponentId: string;
      nextOpponentId: string;
      floorCoins: number;
      floorPacks: number;
    }
  | {
      status: 'cleared';
      wins: number;
      defeatedOpponentId: string;
      rewardCoins: number;
      rewardPacks: RewardPackOpening[];
      totalClears: number;
    }
  | {
      status: 'defeated';
      wins: number;
      failedFloor: number;
      defeatedByOpponentId: string;
      rewardCoins: number;
      rewardPacks: RewardPackOpening[];
      retired?: boolean;
    };

export function getSpiralTowerReward(wins: number): SpiralTowerRewardTier {
  const clamped = Math.max(0, Math.min(SPIRAL_TOWER_FLOORS, Math.floor(wins)));
  return SPIRAL_TOWER_REWARDS[clamped];
}

export function getTowerOpponentById(opponentId: string): CpuOpponent | undefined {
  return (
    TOWER_OPPONENTS.find((opp) => opp.id === opponentId) ??
    CPU_OPPONENTS.find((opp) => opp.id === opponentId)
  );
}

export function getCpuOpponentById(opponentId: string): CpuOpponent | undefined {
  return getTowerOpponentById(opponentId);
}

function shuffleOpponentIds(ids: string[], rng: () => number): string[] {
  const copy = [...ids];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1)) % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Draws a 10-floor opponent schedule exclusively from the 6 full-power class NPC decks in TOWER_OPPONENTS:
 * - Floors 1–6: shuffled permutation of all 6 colors (every color appears once in the first 6 floors).
 * - Floors 7–10: 4 distinct shuffled colors from the 6 classes, guaranteed so Floor 7 !== Floor 6
 *   (no back-to-back duplicate opponents anywhere across all 10 floors).
 */
export function drawSpiralTowerOpponents(rng: () => number = Math.random): string[] {
  const allIds = TOWER_OPPONENTS.map((opp) => opp.id);
  const firstSix = shuffleOpponentIds(allIds, rng);
  const floor6Id = firstSix[firstSix.length - 1];

  const secondPool = shuffleOpponentIds(allIds, rng);
  if (secondPool.length > 1 && secondPool[0] === floor6Id) {
    const swapIdx = 1 + (Math.floor(rng() * (secondPool.length - 1)) % (secondPool.length - 1));
    const tmp = secondPool[0];
    secondPool[0] = secondPool[swapIdx];
    secondPool[swapIdx] = tmp;
  }

  const remainingCount = Math.max(0, SPIRAL_TOWER_FLOORS - firstSix.length);
  return [...firstSix, ...secondPool.slice(0, remainingCount)];
}

export function startSpiralTowerRun(
  profile: PlayerProfile,
  deckId: string,
  rng: () => number = Math.random
):
  | { ok: true; nextProfile: PlayerProfile; run: SpiralTowerRun }
  | { ok: false; error: string } {
  if (profile.spiralTowerRun) {
    return { ok: false, error: '進行中の螺旋の塔があります。先に挑戦を完了してください。' };
  }

  const deck = profile.decks.find((d) => d.id === deckId);
  if (!deck) {
    return { ok: false, error: '使用するデッキが見つかりません。' };
  }

  const validation = validateDeck(deck.cards);
  if (!validation.valid) {
    return { ok: false, error: `デッキが不正です: ${validation.errors[0]}` };
  }

  if (profile.coins < SPIRAL_TOWER_ENTRY_FEE) {
    return {
      ok: false,
      error: `コインが不足しています（参加費 ${SPIRAL_TOWER_ENTRY_FEE} コイン）`,
    };
  }

  const opponentIds = drawSpiralTowerOpponents(rng);
  const run: SpiralTowerRun = {
    id: `tower_${Date.now()}_${Math.floor(rng() * 100000)}`,
    deckId: deck.id,
    deckName: deck.name,
    deckCards: [...deck.cards],
    opponentIds,
    wins: 0,
    startedAt: Date.now(),
  };

  const nextProfile: PlayerProfile = {
    ...profile,
    coins: profile.coins - SPIRAL_TOWER_ENTRY_FEE,
    activeDeckId: deck.id,
    spiralTowerRun: run,
  };

  return { ok: true, nextProfile, run };
}

export function resolveSpiralTowerMatch(
  profile: PlayerProfile,
  won: boolean,
  rng: () => number = Math.random
): { nextProfile: PlayerProfile; outcome: SpiralTowerOutcome } | null {
  const run = profile.spiralTowerRun;
  if (!run) return null;

  const currentFloorIdx = run.wins;
  const currentOpponentId = run.opponentIds[currentFloorIdx];

  if (won) {
    const newWins = run.wins + 1;
    const nextBestWins = Math.max(profile.spiralTowerBestWins, newWins);

    if (newWins < SPIRAL_TOWER_FLOORS) {
      const unlockedTier = getSpiralTowerReward(newWins);
      const updatedRun: SpiralTowerRun = {
        ...run,
        wins: newWins,
      };
      const nextProfile: PlayerProfile = {
        ...profile,
        wins: profile.wins + 1,
        spiralTowerRun: updatedRun,
        spiralTowerBestWins: nextBestWins,
      };
      return {
        nextProfile,
        outcome: {
          status: 'advanced',
          clearedFloor: newWins,
          wins: newWins,
          nextFloor: newWins + 1,
          defeatedOpponentId: currentOpponentId,
          nextOpponentId: run.opponentIds[newWins],
          floorCoins: unlockedTier.floorCoins,
          floorPacks: unlockedTier.floorPacks,
        },
      };
    }

    // 10 Consecutive Wins — Top Floor Complete Clear!
    const reward = getSpiralTowerReward(SPIRAL_TOWER_FLOORS);
    const { nextOwned, packs } = grantRandomRewardPacks(profile.ownedCards, reward.packs, rng);
    const totalClears = profile.spiralTowerClears + 1;
    const nextProfile: PlayerProfile = {
      ...profile,
      coins: profile.coins + reward.coins,
      wins: profile.wins + 1,
      ownedCards: nextOwned,
      spiralTowerRun: null,
      spiralTowerClears: totalClears,
      spiralTowerBestWins: SPIRAL_TOWER_FLOORS,
    };
    return {
      nextProfile,
      outcome: {
        status: 'cleared',
        wins: SPIRAL_TOWER_FLOORS,
        defeatedOpponentId: currentOpponentId,
        rewardCoins: reward.coins,
        rewardPacks: packs,
        totalClears,
      },
    };
  }

  // Defeat — Run ends immediately & awards current win-tier reward
  const reward = getSpiralTowerReward(run.wins);
  const { nextOwned, packs } = grantRandomRewardPacks(profile.ownedCards, reward.packs, rng);
  const nextProfile: PlayerProfile = {
    ...profile,
    coins: profile.coins + reward.coins,
    losses: profile.losses + 1,
    ownedCards: nextOwned,
    spiralTowerRun: null,
    spiralTowerBestWins: Math.max(profile.spiralTowerBestWins, run.wins),
  };

  return {
    nextProfile,
    outcome: {
      status: 'defeated',
      wins: run.wins,
      failedFloor: currentFloorIdx + 1,
      defeatedByOpponentId: currentOpponentId,
      rewardCoins: reward.coins,
      rewardPacks: packs,
    },
  };
}

export function retireSpiralTowerRun(
  profile: PlayerProfile,
  rng: () => number = Math.random
): { nextProfile: PlayerProfile; outcome: SpiralTowerOutcome } | null {
  const run = profile.spiralTowerRun;
  if (!run) return null;

  const reward = getSpiralTowerReward(run.wins);
  const { nextOwned, packs } = grantRandomRewardPacks(profile.ownedCards, reward.packs, rng);
  const currentOpponentId = run.opponentIds[run.wins];

  const nextProfile: PlayerProfile = {
    ...profile,
    coins: profile.coins + reward.coins,
    ownedCards: nextOwned,
    spiralTowerRun: null,
    spiralTowerBestWins: Math.max(profile.spiralTowerBestWins, run.wins),
  };

  return {
    nextProfile,
    outcome: {
      status: 'defeated',
      wins: run.wins,
      failedFloor: run.wins + 1,
      defeatedByOpponentId: currentOpponentId,
      rewardCoins: reward.coins,
      rewardPacks: packs,
      retired: true,
    },
  };
}
