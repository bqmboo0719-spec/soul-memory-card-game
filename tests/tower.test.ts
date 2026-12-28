import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { chooseCpuAction } from '../shared/ai';
import {
  ALL_CARDS,
  CARD_MAP,
  CPU_OPPONENTS,
  PREBUILT_DECKS,
  TOWER_OPPONENTS,
} from '../shared/cards';
import {
  analyzeDeckOwnership,
  DECK_CODE_PREFIX,
  decodeDeckCode,
  encodeDeckCode,
} from '../shared/deckCode';
import { applyAction, createInitialGameState, validateDeck } from '../shared/engine';
import { CpuLobby } from '../src/components/CpuLobby';
import { DeckBuilder } from '../src/components/DeckBuilder';
import { SpiralTowerView } from '../src/components/SpiralTowerView';
import {
  addMissingStarterDecks,
  buildStarterOwnedCards,
  createDefaultProfile,
  getOwnedCount,
  loadProfile,
  PACK_CATALOG,
  REWARD_PACK_POOL,
  rollPackCards,
  saveProfile,
} from '../src/store/collection';
import {
  drawSpiralTowerOpponents,
  getSpiralTowerReward,
  getTowerOpponentById,
  resolveSpiralTowerMatch,
  retireSpiralTowerRun,
  SPIRAL_TOWER_ENTRY_FEE,
  SPIRAL_TOWER_FLOORS,
  SPIRAL_TOWER_REWARDS,
  startSpiralTowerRun,
} from '../src/store/spiralTower';

function makeSeededRng(seed = 123456): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function countTotalOwnedCopies(owned: Record<string, number>): number {
  return Object.values(owned).reduce((sum, n) => sum + n, 0);
}

describe('6-Class Starter Decks, Weaker CPU Arena & Full-Power Spiral Tower Roster', () => {
  it('provides 6 beginner starter decks (one per class) with 0 UR and <=1 SR, covered by buildStarterOwnedCards() without wiping custom decks', () => {
    expect(PREBUILT_DECKS.length).toBe(6);
    expect(PREBUILT_DECKS.map((p) => p.colors[0])).toEqual([
      'red',
      'blue',
      'green',
      'pink',
      'white',
      'black',
    ]);

    const starterOwned = buildStarterOwnedCards();
    // No UR cards should be given away for free in starter ownership
    for (const card of ALL_CARDS) {
      if (card.rarity === 'UR') {
        expect(starterOwned[card.id] ?? 0, `Starter must not grant UR ${card.id}`).toBe(0);
      }
    }

    for (const preset of PREBUILT_DECKS) {
      const check = validateDeck(preset.cards);
      expect(check.valid, `${preset.name}: ${check.errors.join(', ')}`).toBe(true);
      expect(preset.cards.length).toBe(40);
      const urCount = preset.cards.filter((id) => CARD_MAP[id].rarity === 'UR').length;
      const srCount = preset.cards.filter((id) => CARD_MAP[id].rarity === 'SR').length;
      expect(urCount).toBe(0);
      expect(srCount).toBeLessThanOrEqual(1);

      // Starter ownership must cover every copy needed by all 6 starter decks
      const counts: Record<string, number> = {};
      for (const id of preset.cards) counts[id] = (counts[id] ?? 0) + 1;
      for (const [id, needed] of Object.entries(counts)) {
        expect(starterOwned[id] ?? 0, `Owned copies for ${id}`).toBeGreaterThanOrEqual(needed);
      }
    }

    // addMissingStarterDecks preserves custom user decks while adding missing starter presets
    const customOnlyProfile = {
      ...createDefaultProfile(),
      ownedCards: { red_u01: 4 },
      decks: [{ id: 'custom_1', name: '俺の最強デッキ', cards: [...PREBUILT_DECKS[0].cards] }],
      activeDeckId: 'custom_1',
    };
    const { nextProfile, addedCount } = addMissingStarterDecks(customOnlyProfile);
    expect(addedCount).toBe(6);
    expect(nextProfile.decks[0].id).toBe('custom_1');
    expect(nextProfile.decks[0].name).toBe('俺の最強デッキ');
    expect(nextProfile.decks.length).toBe(7);
    // Calling a second time is idempotent
    const second = addMissingStarterDecks(nextProfile);
    expect(second.addedCount).toBe(0);
    expect(second.nextProfile.decks.length).toBe(7);
  });

  it('contains 7 valid CPU_OPPONENTS (6 class rivals + Arcadia without BOSS fluff) and 6 full-power TOWER_OPPONENTS', () => {
    expect(CPU_OPPONENTS.length).toBe(7);
    expect(CPU_OPPONENTS.map((c) => c.id)).toEqual([
      'cpu_red',
      'cpu_blue',
      'cpu_green',
      'cpu_pink',
      'cpu_white',
      'cpu_black',
      'cpu_arcadia',
    ]);
    expect(TOWER_OPPONENTS.length).toBe(6);
    expect(TOWER_OPPONENTS.map((c) => c.id)).toEqual([
      'tower_red',
      'tower_blue',
      'tower_green',
      'tower_pink',
      'tower_white',
      'tower_black',
    ]);
    expect([...CPU_OPPONENTS, ...TOWER_OPPONENTS].some((c) => c.id === 'cpu_rainbow_boss')).toBe(
      false
    );
    expect(TOWER_OPPONENTS.some((c) => c.name.includes('アルカディア'))).toBe(false);

    for (let i = 0; i < 6; i++) {
      const cpu = CPU_OPPONENTS[i];
      const tower = TOWER_OPPONENTS[i];
      expect(validateDeck(cpu.deck).valid, cpu.name).toBe(true);
      expect(validateDeck(tower.deck).valid, tower.name).toBe(true);
      expect(cpu.deck.length).toBe(40);
      expect(tower.deck.length).toBe(40);
      expect(cpu.rewardCoins).toBeGreaterThanOrEqual(120);
      expect(cpu.rewardCoins).toBeLessThanOrEqual(200);

      // Tower opponents are strictly higher rarity/power than normal CPU arena opponents
      const cpuHigh = cpu.deck.filter((id) => ['SR', 'UR'].includes(CARD_MAP[id].rarity)).length;
      const towerHigh = tower.deck.filter((id) => ['SR', 'UR'].includes(CARD_MAP[id].rarity)).length;
      const cpuUr = cpu.deck.filter((id) => CARD_MAP[id].rarity === 'UR').length;
      const towerUr = tower.deck.filter((id) => CARD_MAP[id].rarity === 'UR').length;
      expect(cpuUr, `${cpu.name} arena deck should not pack UR bombs`).toBe(0);
      expect(towerUr, `${tower.name} tower deck should include UR finishers`).toBeGreaterThanOrEqual(2);
      expect(towerHigh).toBeGreaterThan(cpuHigh);
    }

    // Arcadia: clean, simple 6-color 上級 deck (no BOSS / FINAL BOSS / 超越者 fluff)
    const arcadia = CPU_OPPONENTS[6];
    expect(arcadia.name).toBe('アルカディア');
    expect(arcadia.title).toBe('6色デッキ');
    expect(arcadia.difficulty).toBe('上級');
    expect(arcadia.accentColor).toBe('rainbow');
    expect(arcadia.rewardCoins).toBe(240);
    expect(arcadia.description).toBe('全6色のカードと「ファイナルフラッシュ」を使うデッキ。');
    expect(`${arcadia.name} ${arcadia.title} ${arcadia.difficulty} ${arcadia.description}`).not.toMatch(
      /FINAL BOSS|BOSS|超越者/
    );
    expect(validateDeck(arcadia.deck).valid, arcadia.name).toBe(true);
    expect(arcadia.deck.length).toBe(40);
    expect(arcadia.deck.filter((id) => id === 'rainbow_s01').length).toBeGreaterThanOrEqual(2);
    // Contains all 6 base colors
    for (const color of ['red', 'blue', 'green', 'pink', 'white', 'black'] as const) {
      expect(
        arcadia.deck.some((id) => CARD_MAP[id].color === color),
        `Arcadia deck must include ${color}`
      ).toBe(true);
    }

    // Standard pack can pull rainbow_s01 (ファイナルフラッシュ)
    const packRng = makeSeededRng(20261229);
    let pulledFinalFlash = false;
    for (let i = 0; i < 600; i++) {
      const { pulled } = rollPackCards({}, 'standard', packRng);
      if (pulled.some((p) => p.card.id === 'rainbow_s01')) {
        pulledFinalFlash = true;
        break;
      }
    }
    expect(pulledFinalFlash).toBe(true);
  });

  it('preserves signature full-power rebalanced cards in each TOWER_OPPONENTS deck', () => {
    const byId = Object.fromEntries(TOWER_OPPONENTS.map((c) => [c.id, c.deck]));

    // Red: buffed vanilla ladder, haste, removal, draw, burn synergy, and 覇者の戦場
    for (const id of ['red_u02', 'red_u03', 'red_u04', 'red_u05', 'red_u06', 'red_u11', 'red_u09', 'red_u13', 'red_u10', 'red_s02', 'red_f02', 'red_f03']) {
      expect(byId['tower_red']).toContain(id);
    }

    // Blue: post-nerf Blue draw/energy/bounce/tap + 星辰の天文台 + buffed midrange threats + OF 星詠みの大賢者
    for (const id of ['blue_u02', 'blue_u05', 'blue_u08', 'blue_u09', 'blue_u10', 'blue_s01', 'blue_s05', 'blue_f03', 'blue_u12']) {
      expect(byId['tower_blue']).toContain(id);
    }
    expect(byId['tower_blue'].filter((id) => id === 'blue_f03').length).toBe(2);

    // Green: soul-ramp + buffed fields & Blocker Treant + soul-zone deploys + removal + Yggdra
    for (const id of ['green_u01', 'green_u03', 'green_u04', 'green_s02', 'green_u07', 'green_u08', 'green_f01', 'green_f03', 'green_u02', 'green_u06', 'green_u09', 'green_s04', 'green_s05', 'green_s03', 'green_u12']) {
      expect(byId['tower_green']).toContain(id);
    }

    // Pink: Cost-1 dancers + deck recruiters + buff/removal + Carmen
    for (const id of ['pink_u01', 'pink_u03', 'pink_u07', 'pink_u10', 'pink_s02', 'pink_u09', 'pink_s04', 'pink_u12']) {
      expect(byId['tower_pink']).toContain(id);
    }

    // White: defense & anti-cheat meta + crisp removal + Seraphim
    for (const id of ['white_u01', 'white_u04', 'white_u05', 'white_u07', 'white_u08', 'white_f03', 'white_s03', 'white_u11', 'white_s05', 'white_u12']) {
      expect(byId['tower_white']).toContain(id);
    }

    // Black: mill + Blocker Shadow + adjusted Ghoul + ETB revivers + Hades + Inferno Summon
    for (const id of ['black_u01', 'black_u03', 'black_u05', 'black_s02', 'black_f01', 'black_u02', 'black_u04', 'black_u06', 'black_s01', 'black_u11', 'black_u12', 'black_s05']) {
      expect(byId['tower_black']).toContain(id);
    }
  });

  it('simulates full CPU-vs-CPU games across CPU_OPPONENTS (including Arcadia) and TOWER_OPPONENTS without illegal actions', () => {
    const cpuPairs: Array<[number, number]> = [
      [0, 1],
      [2, 3],
      [4, 5],
      [6, 0],
      [2, 6],
    ];
    const towerPairs: Array<[number, number]> = [
      [0, 1],
      [2, 3],
      [4, 5],
    ];
    for (const [roster, pairs] of [
      [CPU_OPPONENTS, cpuPairs],
      [TOWER_OPPONENTS, towerPairs],
    ] as const) {
      for (const [a, b] of pairs) {
        let state = createInitialGameState({
          player0Name: roster[a].name,
          player1Name: roster[b].name,
          player0Deck: roster[a].deck,
          player1Deck: roster[b].deck,
          firstPlayer: 0,
        });
        let steps = 0;
        while (state.phase !== 'gameover' && steps < 900) {
          steps++;
          const actor =
            state.phase === 'mulligan'
              ? !state.players[0].mulliganDone
                ? 0
                : 1
              : state.pendingPrompt !== null
              ? state.pendingPrompt.playerId
              : state.activePlayer;
          const action = chooseCpuAction(state, actor);
          expect(action).not.toBeNull();
          const res = applyAction(state, action!);
          expect(res.error, res.error).toBeUndefined();
          state = res.state;
        }
        expect(state.phase).toBe('gameover');
      }
    }
  });
});

describe('Spiral Tower (螺旋の塔) 5-Match Gauntlet Logic & Persistence', () => {
  it('matches exact calibrated reward table for 0~5 wins and entry fee 300 coins', () => {
    expect(SPIRAL_TOWER_ENTRY_FEE).toBe(300);
    expect(SPIRAL_TOWER_FLOORS).toBe(5);
    expect(SPIRAL_TOWER_REWARDS.map((r) => [r.wins, r.coins, r.packs])).toEqual([
      [0, 50, 0],
      [1, 120, 0],
      [2, 220, 0],
      [3, 400, 1],
      [4, 700, 2],
      [5, 1200, 4],
    ]);
    expect(getSpiralTowerReward(5)).toMatchObject({ coins: 1200, packs: 4 });
    expect(getSpiralTowerReward(0)).toMatchObject({ coins: 50, packs: 0 });
  });

  it('draws 5 distinct opponents exclusively from TOWER_OPPONENTS without duplicates', () => {
    const towerIds = new Set(TOWER_OPPONENTS.map((c) => c.id));
    const cpuIds = new Set(CPU_OPPONENTS.map((c) => c.id));
    const rng = makeSeededRng(42);
    for (let trial = 0; trial < 30; trial++) {
      const drawn = drawSpiralTowerOpponents(rng);
      expect(drawn.length).toBe(5);
      expect(new Set(drawn).size).toBe(5);
      for (const id of drawn) {
        expect(towerIds.has(id)).toBe(true);
        expect(cpuIds.has(id)).toBe(false);
        expect(getTowerOpponentById(id)?.id).toBe(id);
      }
    }
  });

  it('enforces 300-coin entry fee and valid 40-card deck checks on startSpiralTowerRun()', () => {
    const rng = makeSeededRng(100);
    const poorProfile = { ...createDefaultProfile(), coins: 299 };
    const poorRes = startSpiralTowerRun(poorProfile, poorProfile.activeDeckId, rng);
    expect(poorRes.ok).toBe(false);

    const badDeckProfile = {
      ...createDefaultProfile(),
      coins: 500,
      decks: [{ id: 'bad', name: 'Bad', cards: ['red_u01', 'red_u02'] }],
      activeDeckId: 'bad',
    };
    const badRes = startSpiralTowerRun(badDeckProfile, 'bad', rng);
    expect(badRes.ok).toBe(false);

    const okProfile = { ...createDefaultProfile(), coins: 500 };
    const okRes = startSpiralTowerRun(okProfile, okProfile.activeDeckId, rng);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      const towerIdSet = new Set(TOWER_OPPONENTS.map((o) => o.id));
      expect(okRes.nextProfile.coins).toBe(200);
      expect(okRes.run.opponentIds.length).toBe(5);
      expect(new Set(okRes.run.opponentIds).size).toBe(5);
      expect(okRes.run.opponentIds.every((id) => towerIdSet.has(id))).toBe(true);
      expect(okRes.run.wins).toBe(0);

      // Cannot start a second run while one is active
      const dupRes = startSpiralTowerRun(
        { ...okRes.nextProfile, coins: 1000 },
        okRes.nextProfile.activeDeckId,
        rng
      );
      expect(dupRes.ok).toBe(false);
    }
  });

  it('awards 1,200 coins + 4 random packs (20 cards added to ownedCards) and increments clears on 5 consecutive wins', () => {
    const rng = makeSeededRng(777);
    let profile = { ...createDefaultProfile(), coins: 350 };
    const copiesBefore = countTotalOwnedCopies(profile.ownedCards);

    const startRes = startSpiralTowerRun(profile, profile.activeDeckId, rng);
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    profile = startRes.nextProfile;
    expect(profile.coins).toBe(50);

    // Win floors 1..4 -> advances each time
    for (let floor = 1; floor <= 4; floor++) {
      const step = resolveSpiralTowerMatch(profile, true, rng);
      expect(step).not.toBeNull();
      expect(step!.outcome.status).toBe('advanced');
      if (step!.outcome.status === 'advanced') {
        expect(step!.outcome.clearedFloor).toBe(floor);
        expect(step!.outcome.nextFloor).toBe(floor + 1);
      }
      profile = step!.nextProfile;
      expect(profile.spiralTowerRun?.wins).toBe(floor);
      expect(profile.spiralTowerBestWins).toBe(floor);
    }

    // Win floor 5 -> Complete Clear!
    const finalStep = resolveSpiralTowerMatch(profile, true, rng);
    expect(finalStep).not.toBeNull();
    expect(finalStep!.outcome.status).toBe('cleared');
    if (finalStep!.outcome.status === 'cleared') {
      expect(finalStep!.outcome.wins).toBe(5);
      expect(finalStep!.outcome.rewardCoins).toBe(1200);
      expect(finalStep!.outcome.rewardPacks.length).toBe(4);
      expect(finalStep!.outcome.totalClears).toBe(1);

      for (const pack of finalStep!.outcome.rewardPacks) {
        expect(REWARD_PACK_POOL).toContain(pack.packType);
        expect(pack.pulled.length).toBe(5);
        // 5th card in every pack is guaranteed R/SR/UR
        expect(['R', 'SR', 'UR']).toContain(pack.pulled[4].card.rarity);
      }
    }

    const clearedProfile = finalStep!.nextProfile;
    expect(clearedProfile.coins).toBe(50 + 1200);
    expect(clearedProfile.spiralTowerRun).toBeNull();
    expect(clearedProfile.spiralTowerClears).toBe(1);
    expect(clearedProfile.spiralTowerBestWins).toBe(5);
    expect(countTotalOwnedCopies(clearedProfile.ownedCards)).toBe(copiesBefore + 20);
  });

  it('ends run immediately on defeat and awards exact current win-tier coins & random packs', () => {
    const rng = makeSeededRng(999);
    let profile = { ...createDefaultProfile(), coins: 400 };
    const copiesBefore = countTotalOwnedCopies(profile.ownedCards);

    const started = startSpiralTowerRun(profile, profile.activeDeckId, rng);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    profile = started.nextProfile; // 100 coins left

    // Win 3 matches (3 wins -> 400 coins + 1 random pack guaranteed)
    for (let i = 0; i < 3; i++) {
      profile = resolveSpiralTowerMatch(profile, true, rng)!.nextProfile;
    }
    expect(profile.spiralTowerRun?.wins).toBe(3);

    // Lose on Floor 4 -> ends immediately with 3-win reward (400 coins + 1 pack = 5 cards)
    const lossRes = resolveSpiralTowerMatch(profile, false, rng);
    expect(lossRes).not.toBeNull();
    expect(lossRes!.outcome.status).toBe('defeated');
    if (lossRes!.outcome.status === 'defeated') {
      expect(lossRes!.outcome.wins).toBe(3);
      expect(lossRes!.outcome.failedFloor).toBe(4);
      expect(lossRes!.outcome.rewardCoins).toBe(400);
      expect(lossRes!.outcome.rewardPacks.length).toBe(1);
    }

    const ended = lossRes!.nextProfile;
    expect(ended.spiralTowerRun).toBeNull();
    expect(ended.coins).toBe(100 + 400);
    expect(ended.spiralTowerClears).toBe(0);
    expect(ended.spiralTowerBestWins).toBe(3);
    expect(countTotalOwnedCopies(ended.ownedCards)).toBe(copiesBefore + 5);
  });

  it('persists active Spiral Tower run across localStorage save/load and sanitizes stale/invalid runs', () => {
    const storageMap = new Map<string, string>();
    const mockLS = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => storageMap.set(k, v),
      removeItem: (k: string) => storageMap.delete(k),
      clear: () => storageMap.clear(),
    };
    const prevLS = (globalThis as Record<string, unknown>).localStorage;
    (globalThis as Record<string, unknown>).localStorage = mockLS;

    try {
      const rng = makeSeededRng(2026);
      const started = startSpiralTowerRun(
        { ...createDefaultProfile(), coins: 600 },
        PREBUILT_DECKS[0].id,
        rng
      );
      expect(started.ok).toBe(true);
      if (!started.ok) return;

      const after2Wins = resolveSpiralTowerMatch(
        resolveSpiralTowerMatch(started.nextProfile, true, rng)!.nextProfile,
        true,
        rng
      )!.nextProfile;
      saveProfile(after2Wins);

      const reloaded = loadProfile();
      expect(reloaded.spiralTowerRun).not.toBeNull();
      expect(reloaded.spiralTowerRun?.wins).toBe(2);
      expect(reloaded.spiralTowerRun?.opponentIds).toEqual(after2Wins.spiralTowerRun?.opponentIds);
      expect(reloaded.spiralTowerBestWins).toBe(2);

      // Retire run awards 2-win reward (220 coins + 0 packs) cleanly
      const retired = retireSpiralTowerRun(reloaded, rng);
      expect(retired?.outcome.status).toBe('defeated');
      expect(retired?.nextProfile.coins).toBe(reloaded.coins + 220);
      expect(retired?.nextProfile.spiralTowerRun).toBeNull();

      // Legacy persisted run using cpu_* opponentIds is preserved cleanly and resolves via fallback
      mockLS.setItem(
        'soul_energy_tcg_profile_v1',
        JSON.stringify({
          ...reloaded,
          spiralTowerRun: {
            ...reloaded.spiralTowerRun,
            opponentIds: ['cpu_red', 'cpu_blue', 'cpu_green', 'cpu_pink', 'cpu_white'],
          },
        })
      );
      const legacyReloaded = loadProfile();
      expect(legacyReloaded.spiralTowerRun).not.toBeNull();
      expect(getTowerOpponentById(legacyReloaded.spiralTowerRun!.opponentIds[0])?.id).toBe('cpu_red');

      // Legacy/corrupt run referencing removed cpu_rainbow_boss is sanitized to null
      mockLS.setItem(
        'soul_energy_tcg_profile_v1',
        JSON.stringify({
          ...reloaded,
          spiralTowerRun: {
            ...reloaded.spiralTowerRun,
            opponentIds: ['cpu_red', 'cpu_blue', 'cpu_green', 'cpu_pink', 'cpu_rainbow_boss'],
          },
        })
      );
      const sanitized = loadProfile();
      expect(sanitized.spiralTowerRun).toBeNull();
    } finally {
      if (prevLS === undefined) {
        delete (globalThis as Record<string, unknown>).localStorage;
      } else {
        (globalThis as Record<string, unknown>).localStorage = prevLS;
      }
    }
  });

  it('renders SpiralTowerView (entry, climb, and clear pack-opening modal) and updated CpuLobby via SSR cleanly', () => {
    const rng = makeSeededRng(555);
    const baseProfile = { ...createDefaultProfile(), coins: 500 };

    // 1. Updated CpuLobby SSR: 7 rivals (6 class rivals + clean Arcadia), no BOSS/FINAL BOSS fluff, Spiral Tower promo banner
    const lobbyHtml = renderToStaticMarkup(
      React.createElement(CpuLobby, {
        profile: baseProfile,
        onSelectDeck: () => {},
        onStartBattle: () => {},
        onOpenSpiralTower: () => {},
      })
    );
    expect(lobbyHtml).toContain('全7体のライバル');
    expect(lobbyHtml).toContain('練習・コイン稼ぎ向け');
    expect(lobbyHtml).toContain('本気NPC 5連戦・高報酬イベント');
    expect(lobbyHtml).toContain('アルカディア');
    expect(lobbyHtml).toContain('6色デッキ');
    expect(lobbyHtml).toContain('全6色のカードと「ファイナルフラッシュ」を使うデッキ。');
    expect(lobbyHtml).not.toContain('FINAL BOSS');
    expect(lobbyHtml).not.toContain('BOSS //');
    expect(lobbyHtml).not.toContain('超越者');
    expect(lobbyHtml).toContain('螺旋の塔');

    // 2. SpiralTowerView Entry Screen SSR
    const entryHtml = renderToStaticMarkup(
      React.createElement(SpiralTowerView, {
        profile: baseProfile,
        recentOutcome: null,
        onDismissOutcome: () => {},
        onSelectDeck: () => {},
        onUpdateProfile: () => {},
        onStartFloorBattle: () => {},
      })
    );
    expect(entryHtml).toContain('螺旋の塔');
    expect(entryHtml).toContain('本気NPC 5連戦・高報酬イベント');
    expect(entryHtml).toContain('300 コインで螺旋の塔に挑む');
    expect(entryHtml).toContain('1,200 コイン');
    expect(entryHtml).toContain('パック 4個');
    expect(entryHtml).toContain('1パック=150コイン相当');
    expect(entryHtml).toContain('+1,500相当');

    // 3. SpiralTowerView Active Climb Screen SSR
    const started = startSpiralTowerRun(baseProfile, baseProfile.activeDeckId, rng);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const after1Win = resolveSpiralTowerMatch(started.nextProfile, true, rng)!;

    const climbHtml = renderToStaticMarkup(
      React.createElement(SpiralTowerView, {
        profile: after1Win.nextProfile,
        recentOutcome: after1Win.outcome,
        onDismissOutcome: () => {},
        onSelectDeck: () => {},
        onUpdateProfile: () => {},
        onStartFloorBattle: () => {},
      })
    );
    expect(climbHtml).toContain('第1層 突破');
    expect(climbHtml).toContain('次の階層へ挑む');
    expect(climbHtml).toContain('5F 頂上');

    // 4. SpiralTowerView 5-Win Clear Result & Reward Pack Opening Modal SSR
    let p = after1Win.nextProfile;
    let finalOutcome = after1Win.outcome;
    for (let i = 0; i < 4; i++) {
      const step = resolveSpiralTowerMatch(p, true, rng)!;
      p = step.nextProfile;
      finalOutcome = step.outcome;
    }
    expect(finalOutcome.status).toBe('cleared');

    const clearHtml = renderToStaticMarkup(
      React.createElement(SpiralTowerView, {
        profile: p,
        recentOutcome: finalOutcome,
        onDismissOutcome: () => {},
        onSelectDeck: () => {},
        onUpdateProfile: () => {},
        onStartFloorBattle: () => {},
      })
    );
    expect(clearHtml).toContain('螺旋の塔 完全制覇！');
    expect(clearHtml).toContain('+1,200 コイン獲得！');
    expect(clearHtml).toContain('ランダムパック 4個獲得！');
    expect(clearHtml).toContain('PACK 4 / 4');
    expect(PACK_CATALOG.length).toBeGreaterThanOrEqual(4);
  });
});

describe('Deck Code Export / Import (encodeDeckCode / decodeDeckCode)', () => {
  it('round-trips all 7 NPC decks (including Arcadia with rainbow_s01) and prebuilt decks compactly with Japanese names and deterministic output', () => {
    for (const opp of CPU_OPPONENTS) {
      const code = encodeDeckCode(opp.deck, opp.name);
      expect(code.startsWith(DECK_CODE_PREFIX)).toBe(true);
      // Compact enough for Discord single-line sharing
      expect(code.length).toBeLessThan(120);
      expect(code).not.toMatch(/\s/);

      // Deterministic regardless of input card order
      const reversedCode = encodeDeckCode([...opp.deck].reverse(), opp.name);
      expect(reversedCode).toBe(code);

      const decoded = decodeDeckCode(code);
      expect(decoded.ok).toBe(true);
      if (decoded.ok) {
        expect(decoded.name).toBe(opp.name);
        expect(decoded.totalCount).toBe(40);
        expect(decoded.isCompleteDeck).toBe(true);
        expect(validateDeck(decoded.cards).valid).toBe(true);
        expect([...decoded.cards].sort()).toEqual([...opp.deck].sort());
      }
    }

    // Explicit round-trip check for a 40-card deck containing rainbow_s01
    const arcadia = CPU_OPPONENTS.find((c) => c.id === 'cpu_arcadia')!;
    const rainbowCode = encodeDeckCode(arcadia.deck, 'アルカディア6色');
    const rainbowDecoded = decodeDeckCode(rainbowCode);
    expect(rainbowDecoded.ok).toBe(true);
    if (rainbowDecoded.ok) {
      expect(rainbowDecoded.cards.filter((id) => id === 'rainbow_s01').length).toBe(3);
      expect(rainbowDecoded.name).toBe('アルカディア6色');
    }

    // Also supports codes without a deck name and Discord backtick-wrapped paste
    const nameless = encodeDeckCode(PREBUILT_DECKS[0].cards);
    expect(nameless).not.toContain('.');
    const fromDiscord = decodeDeckCode(`  \`${nameless}\`  `);
    expect(fromDiscord.ok).toBe(true);
    if (fromDiscord.ok) {
      expect(fromDiscord.name).toBeUndefined();
      expect(fromDiscord.totalCount).toBe(40);
    }
  });

  it('rejects malformed, tampered, empty, unknown-ID, >4-copy, and >40-card deck codes', () => {
    expect(decodeDeckCode('').ok).toBe(false);
    expect(decodeDeckCode('INVALID:abcd').ok).toBe(false);
    expect(decodeDeckCode('SE1:').ok).toBe(false);
    expect(decodeDeckCode('SE1:!!!notbase64!!!').ok).toBe(false);

    // Tampered checksum
    const valid = encodeDeckCode(PREBUILT_DECKS[0].cards, 'テスト');
    const tamperedChar = valid[5] === 'A' ? 'B' : 'A';
    const tampered = valid.slice(0, 5) + tamperedChar + valid.slice(6);
    expect(decodeDeckCode(tampered).ok).toBe(false);

    // Truncated code
    expect(decodeDeckCode(valid.slice(0, 12)).ok).toBe(false);

    // Encode validation guards: unknown ID, >4 copies, >40 cards, empty
    expect(() => encodeDeckCode([])).toThrow();
    expect(() => encodeDeckCode(['nonexistent_card'])).toThrow();
    expect(() => encodeDeckCode(['red_u01', 'red_u01', 'red_u01', 'red_u01', 'red_u01'])).toThrow();
    const fortyOne = [...PREBUILT_DECKS[0].cards, 'blue_u01'];
    expect(() => encodeDeckCode(fortyOne)).toThrow();

    // Craft a synthetic SE1 code with valid checksum but out-of-range cardIndex (e.g., index 999 > 119)
    const badIndexBytes = new Uint8Array([0, (999 >> 8) & 0x3f, 999 & 0xff]);
    let acc = 0x5a;
    for (let i = 1; i < badIndexBytes.length; i++) acc = ((acc * 31) ^ badIndexBytes[i]) & 0xff;
    badIndexBytes[0] = acc;
    const b64 = Buffer.from(badIndexBytes)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const unknownIdxRes = decodeDeckCode(`SE1:${b64}`);
    expect(unknownIdxRes.ok).toBe(false);
    if (!unknownIdxRes.ok) {
      expect(unknownIdxRes.error).toContain('存在しないカードID');
    }

    // Craft a synthetic SE1 code with duplicate entries totaling 5 copies of card 0 (>4 copies!)
    const dupBytes = new Uint8Array([
      0,
      (3 << 6) | 0, // 4 copies of card 0
      0,
      (0 << 6) | 0, // +1 copy of card 0 = 5 copies
      0,
    ]);
    acc = 0x5a;
    for (let i = 1; i < dupBytes.length; i++) acc = ((acc * 31) ^ dupBytes[i]) & 0xff;
    dupBytes[0] = acc;
    const dupB64 = Buffer.from(dupBytes)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const overCopyRes = decodeDeckCode(`SE1:${dupB64}`);
    expect(overCopyRes.ok).toBe(false);
    if (!overCopyRes.ok) {
      expect(overCopyRes.error).toContain('上限(4枚)');
    }

    // Craft a synthetic SE1 code with 44 total cards (11 distinct cards x 4 copies > 40 cards!)
    const over40Bytes = new Uint8Array(1 + 11 * 2);
    for (let k = 0; k < 11; k++) {
      over40Bytes[1 + k * 2] = (3 << 6) | ((k >> 8) & 0x3f);
      over40Bytes[2 + k * 2] = k & 0xff;
    }
    acc = 0x5a;
    for (let i = 1; i < over40Bytes.length; i++) acc = ((acc * 31) ^ over40Bytes[i]) & 0xff;
    over40Bytes[0] = acc;
    const over40B64 = Buffer.from(over40Bytes)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const over40Res = decodeDeckCode(`SE1:${over40B64}`);
    expect(over40Res.ok).toBe(false);
    if (!over40Res.ok) {
      expect(over40Res.error).toContain('40枚');
    }
  });

  it('analyzes unowned cards accurately and renders DeckBuilder export/import controls via SSR', () => {
    const profile = createDefaultProfile();
    // Pick a deck containing UR cards not owned in starter collection (e.g., white_u12 x3)
    const testCards = [ALL_CARDS[0].id, 'white_u12', 'white_u12', 'white_u12'];
    const normalAnalysis = analyzeDeckOwnership(testCards, (id) => getOwnedCount(profile, id));
    expect(normalAnalysis.totalMissingCopies).toBeGreaterThanOrEqual(3);

    const unlockedProfile = { ...profile, unlockAllTestMode: true };
    const unlockedAnalysis = analyzeDeckOwnership(testCards, (id) =>
      getOwnedCount(unlockedProfile, id)
    );
    expect(unlockedAnalysis.totalMissingCopies).toBe(0);

    const html = renderToStaticMarkup(
      React.createElement(DeckBuilder, {
        profile,
        onUpdateProfile: () => {},
      })
    );
    expect(html).toContain('デッキコード発行（コピー）');
    expect(html).toContain('デッキコードから読み込み');
    expect(html).toContain('初期6色デッキを追加');
    expect(html).toContain('全121種');
    expect(html).toContain('無色');
    expect(html).toContain('ファイナルフラッシュ');
  });
});
