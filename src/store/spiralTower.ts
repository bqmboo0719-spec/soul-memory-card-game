import { CPU_OPPONENTS, CpuOpponent, TOWER_OPPONENTS } from '../../shared/cards';
import { validateDeck } from '../../shared/engine';
import {
  grantRandomRewardPacks,
  PlayerProfile,
  RewardPackOpening,
  SpiralTowerRun,
} from './collection';

export const SPIRAL_TOWER_ENTRY_FEE = 300;
export const SPIRAL_TOWER_FLOORS = 5;

export interface SpiralTowerRewardTier {
  wins: number;
  coins: number;
  packs: number;
  label: string;
  subLabel: string;
  highlight?: string;
}

export const SPIRAL_TOWER_REWARDS: SpiralTowerRewardTier[] = [
  {
    wins: 0,
    coins: 50,
    packs: 0,
    label: '0勝',
    subLabel: '1F敗退',
  },
  {
    wins: 1,
    coins: 120,
    packs: 0,
    label: '1勝',
    subLabel: '2F敗退',
  },
  {
    wins: 2,
    coins: 220,
    packs: 0,
    label: '2勝',
    subLabel: '3F敗退',
  },
  {
    wins: 3,
    coins: 400,
    packs: 1,
    label: '3勝',
    subLabel: '4F敗退',
    highlight: '黒字転換！',
  },
  {
    wins: 4,
    coins: 700,
    packs: 2,
    label: '4勝',
    subLabel: '5F敗退',
    highlight: '大黒字！',
  },
  {
    wins: 5,
    coins: 1200,
    packs: 4,
    label: '5連勝',
    subLabel: '完全制覇！',
    highlight: '完全制覇ボーナス！',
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
    }
  | {
      status: 'cleared';
      wins: 5;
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

/**
 * Randomly draws 5 distinct full-power opponents (shuffled without duplicates)
 * exclusively from the 6 competitive class NPC decks in TOWER_OPPONENTS.
 */
export function drawSpiralTowerOpponents(rng: () => number = Math.random): string[] {
  const ids = TOWER_OPPONENTS.map((opp) => opp.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1)) % (i + 1);
    const tmp = ids[i];
    ids[i] = ids[j];
    ids[j] = tmp;
  }
  return ids.slice(0, SPIRAL_TOWER_FLOORS);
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
        },
      };
    }

    // 5 Consecutive Wins — Complete Clear!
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
        wins: 5,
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
