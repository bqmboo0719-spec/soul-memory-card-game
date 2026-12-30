import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { selectClosestRatingPair } from '../server/index';
import { PREBUILT_DECKS } from '../shared/cards';
import { createInitialGameState } from '../shared/engine';
import {
  calculateEloChange,
  clampInitialSyncRating,
  getNextRankTier,
  getPvpCoinReward,
  getRankTier,
  INITIAL_RATING,
  K_FACTOR,
  MIN_RATING,
  RANK_TIERS,
} from '../shared/rating';
import { BattleBoard } from '../src/components/BattleBoard';
import { PvPLobby } from '../src/components/PvPLobby';
import { createDefaultProfile } from '../src/store/collection';
import {
  applyPvpMatchResult,
  createDefaultPvpProfile,
  loadPvpProfile,
  MAX_RECENT_MATCHES,
} from '../src/store/pvpProfile';

describe('Shared Rating & Rank Tier Module (shared/rating.ts)', () => {
  it('exports expected rating constants and 6 ordered rank tiers', () => {
    expect(INITIAL_RATING).toBe(1500);
    expect(MIN_RATING).toBe(800);
    expect(K_FACTOR).toBe(32);
    expect(RANK_TIERS.map((t) => t.id)).toEqual([
      'bronze',
      'silver',
      'gold',
      'platinum',
      'diamond',
      'master',
    ]);
  });

  it('classifies all 6 rank tier boundaries accurately', () => {
    expect(getRankTier(0).id).toBe('bronze');
    expect(getRankTier(800).id).toBe('bronze');
    expect(getRankTier(1399).id).toBe('bronze');
    expect(getRankTier(1399).name).toBe('ブロンズ');

    expect(getRankTier(1400).id).toBe('silver');
    expect(getRankTier(1500).id).toBe('silver');
    expect(getRankTier(1549).id).toBe('silver');
    expect(getRankTier(1500).name).toBe('シルバー');

    expect(getRankTier(1550).id).toBe('gold');
    expect(getRankTier(1699).id).toBe('gold');
    expect(getRankTier(1550).name).toBe('ゴールド');

    expect(getRankTier(1700).id).toBe('platinum');
    expect(getRankTier(1849).id).toBe('platinum');
    expect(getRankTier(1700).name).toBe('プラチナ');

    expect(getRankTier(1850).id).toBe('diamond');
    expect(getRankTier(1999).id).toBe('diamond');
    expect(getRankTier(1850).name).toBe('ダイヤモンド');

    expect(getRankTier(2000).id).toBe('master');
    expect(getRankTier(2650).id).toBe('master');
    expect(getRankTier(2000).name).toBe('マスター');

    expect(getNextRankTier(1500)?.id).toBe('gold');
    expect(getNextRankTier(2000)).toBeNull();
  });

  it('computes Elo changes for equal ratings, underdog upsets, heavy favorites, and MIN_RATING floor clamp', () => {
    // Equal rating: +16 / -16
    const equal = calculateEloChange(1500, 1500);
    expect(equal).toEqual({
      winnerAfter: 1516,
      winnerDelta: 16,
      loserAfter: 1484,
      loserDelta: -16,
    });

    // Underdog upset (1300 beats 1700): larger gain
    const upset = calculateEloChange(1300, 1700);
    expect(upset.winnerDelta).toBeGreaterThan(24);
    expect(upset.winnerAfter).toBe(1300 + upset.winnerDelta);
    expect(upset.loserDelta).toBe(-upset.winnerDelta);
    expect(upset.loserAfter).toBe(1700 - upset.winnerDelta);

    // Favorite wins (1700 beats 1300): smaller gain
    const favorite = calculateEloChange(1700, 1300);
    expect(favorite.winnerDelta).toBeGreaterThanOrEqual(1);
    expect(favorite.winnerDelta).toBeLessThan(8);
    expect(favorite.winnerAfter).toBe(1700 + favorite.winnerDelta);

    // Extreme mismatch still guarantees minimum +1 on win
    const extreme = calculateEloChange(2800, 1000);
    expect(extreme.winnerDelta).toBe(1);
    expect(extreme.winnerAfter).toBe(2801);
    expect(extreme.loserAfter).toBe(999);
    expect(extreme.loserDelta).toBe(-1);

    // Floor clamp at MIN_RATING (800) when losing 16 points from 805 or 800
    const clampedPartial = calculateEloChange(805, 805);
    expect(clampedPartial.loserAfter).toBe(MIN_RATING);
    expect(clampedPartial.loserDelta).toBe(-5);

    const clampedAtFloor = calculateEloChange(800, 800);
    expect(clampedAtFloor.loserAfter).toBe(MIN_RATING);
    expect(clampedAtFloor.loserDelta).toBe(0);
  });

  it('clamps initial sync ratings to [800, 3000] and returns consistent PvP coin rewards', () => {
    expect(clampInitialSyncRating(undefined)).toBe(INITIAL_RATING);
    expect(clampInitialSyncRating(NaN)).toBe(INITIAL_RATING);
    expect(clampInitialSyncRating(200)).toBe(800);
    expect(clampInitialSyncRating(9999)).toBe(3000);
    expect(clampInitialSyncRating(1642.6)).toBe(1643);

    expect(getPvpCoinReward('ranked', true)).toBe(225);
    expect(getPvpCoinReward('ranked', false)).toBe(60);
    expect(getPvpCoinReward('casual', true)).toBe(120);
    expect(getPvpCoinReward('casual', false)).toBe(40);
    expect(getPvpCoinReward('room', true)).toBe(45);
    expect(getPvpCoinReward('room', false)).toBe(0);
  });

  it('selects the closest-rating pair when 3+ players are waiting in ranked queue', () => {
    const queue = [
      { id: 'a', rating: 1200, enqueuedAt: 1 },
      { id: 'b', rating: 1850, enqueuedAt: 2 },
      { id: 'c', rating: 1810, enqueuedAt: 3 },
      { id: 'd', rating: 1500, enqueuedAt: 4 },
    ];
    expect(selectClosestRatingPair(queue)).toEqual([1, 2]);
  });
});

describe('Client PvP Profile Store (src/store/pvpProfile.ts)', () => {
  it('loads safely in Node/SSR environment and applies ranked/casual results idempotently by matchId', () => {
    const loaded = loadPvpProfile();
    expect(loaded.rating).toBe(INITIAL_RATING);
    expect(loaded.peakRating).toBe(INITIAL_RATING);

    let prof = createDefaultPvpProfile('tester_1');
    const rankedWin = {
      matchId: 'match_1',
      matchMode: 'ranked' as const,
      won: true,
      opponentName: 'ライバルA',
      ratingBefore: 1500,
      ratingAfter: 1516,
      ratingDelta: 16,
      tierBefore: 'silver' as const,
      tierAfter: 'silver' as const,
      promoted: false,
      coinReward: 150,
      winStreak: 1,
    };

    const first = applyPvpMatchResult(prof, rankedWin, 1000);
    expect(first.applied).toBe(true);
    expect(first.nextProfile.rating).toBe(1516);
    expect(first.nextProfile.peakRating).toBe(1516);
    expect(first.nextProfile.rankedWins).toBe(1);
    expect(first.nextProfile.winStreak).toBe(1);
    expect(first.nextProfile.bestStreak).toBe(1);
    expect(first.nextProfile.recentMatches).toHaveLength(1);

    // Re-applying the same matchId is a no-op
    const duplicate = applyPvpMatchResult(first.nextProfile, rankedWin, 2000);
    expect(duplicate.applied).toBe(false);
    expect(duplicate.nextProfile.rating).toBe(1516);
    expect(duplicate.nextProfile.rankedWins).toBe(1);
    expect(duplicate.nextProfile.recentMatches).toHaveLength(1);

    // Casual loss does not alter rating or ranked streak
    const casualLoss = applyPvpMatchResult(
      first.nextProfile,
      {
        matchId: 'match_2',
        matchMode: 'casual',
        won: false,
        opponentName: 'フリー相手',
        ratingBefore: 1516,
        ratingAfter: 1516,
        ratingDelta: 0,
        tierBefore: 'silver',
        tierAfter: 'silver',
        promoted: false,
        coinReward: 25,
        winStreak: 1,
      },
      3000
    );
    expect(casualLoss.applied).toBe(true);
    expect(casualLoss.nextProfile.rating).toBe(1516);
    expect(casualLoss.nextProfile.casualLosses).toBe(1);
    expect(casualLoss.nextProfile.winStreak).toBe(1);

    // Caps recentMatches at 15
    prof = casualLoss.nextProfile;
    for (let i = 0; i < 20; i++) {
      const res = applyPvpMatchResult(
        prof,
        {
          matchId: `bulk_${i}`,
          matchMode: 'casual',
          won: true,
          opponentName: `相手${i}`,
          ratingBefore: 1516,
          ratingAfter: 1516,
          ratingDelta: 0,
          tierBefore: 'silver',
          tierAfter: 'silver',
          promoted: false,
          coinReward: 80,
          winStreak: 1,
        },
        4000 + i
      );
      prof = res.nextProfile;
    }
    expect(prof.recentMatches.length).toBe(MAX_RECENT_MATCHES);
  });
});

describe('Competitive PvP UI SSR Rendering', () => {
  it('renders PvPLobby with Ranked, Casual, Room modes, Rank Tier Card, Leaderboard, and History', () => {
    const profile = createDefaultProfile();
    const pvpProfile = {
      ...createDefaultPvpProfile('player_ssr_1'),
      rating: 1620,
      peakRating: 1710,
      rankedWins: 12,
      rankedLosses: 8,
      winStreak: 3,
      bestStreak: 5,
      casualWins: 4,
      casualLosses: 2,
    };

    const html = renderToStaticMarkup(
      React.createElement(PvPLobby, {
        profile,
        onUpdateProfile: () => {},
        onRecordResult: () => {},
        initialPvpProfile: pvpProfile,
      })
    );

    expect(html).toContain('レートマッチ（ランク戦）');
    expect(html).toContain('通常マッチ（フリー戦）');
    expect(html).toContain('ルームマッチ（合言葉対戦）');
    expect(html).toContain('ゴールド');
    expect(html).toContain('1620');
    expect(html).toContain('1710');
    expect(html).toContain('レートランキング (TOP 20)');
    expect(html).toContain('直近の対戦履歴');
    expect(html).toContain('レート変動なし');
    expect(html).not.toMatch(/メモリー|SOUL MEMORY/);
  });

  it('renders BattleBoard PvP Ranked HUD and promotion gameover summary cleanly', () => {
    const baseState = createInitialGameState({
      player0Name: 'アリス',
      player1Name: 'ボブ',
      player0Deck: PREBUILT_DECKS[0].cards,
      player1Deck: PREBUILT_DECKS[1].cards,
    });
    const gameoverState = {
      ...baseState,
      phase: 'gameover' as const,
      winner: 0 as const,
      winReason: '相手のライフが0になった！',
    };

    const html = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state: gameoverState,
        viewerId: 0,
        mode: 'pvp',
        pvpMatchMode: 'ranked',
        pvpPlayersInfo: [
          { playerId: 'p0', name: 'アリス', rating: 1540, tier: 'silver' },
          { playerId: 'p1', name: 'ボブ', rating: 1540, tier: 'silver' },
        ],
        pvpRatingResult: {
          matchId: 'm_promo',
          matchMode: 'ranked',
          won: true,
          opponentName: 'ボブ',
          ratingBefore: 1540,
          ratingAfter: 1556,
          ratingDelta: 16,
          tierBefore: 'silver',
          tierAfter: 'gold',
          promoted: true,
          coinReward: 225,
          winStreak: 2,
        },
        onAction: () => {},
        onExit: () => {},
      })
    );

    expect(html).toContain('レートマッチ');
    expect(html).toContain('ランクアップ');
    expect(html).toContain('1540');
    expect(html).toContain('1556');
    expect(html).toContain('+16');
    expect(html).toContain('+225 コイン獲得');
    expect(html).not.toMatch(/メモリー|SOUL MEMORY/);
  });
});
