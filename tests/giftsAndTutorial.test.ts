import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { applyAction, createInitialGameState, validateDeck } from '../shared/engine';
import { App } from '../src/App';
import { BattleBoard } from '../src/components/BattleBoard';
import { GiftBoxModal } from '../src/components/GiftBoxModal';
import { ShopView } from '../src/components/ShopView';
import {
  computeTutorialProgress,
  TUTORIAL_PRIMER_PAGES,
  TUTORIAL_STEPS,
  TutorialOverlay,
} from '../src/components/TutorialOverlay';
import {
  buyPackWithTicketOrCoins,
  createDefaultProfile,
  getPackTickets,
  getTotalPackTickets,
  grantGiftRewards,
  loadProfile,
  MULTI_PACK_COUNT,
  openPackWithTicket,
  saveProfile,
} from '../src/store/collection';
import {
  claimAllGifts,
  CLAIMED_GIFTS_STORAGE_KEY,
  claimGift,
  getAvailableGifts,
  getClaimedGiftHistory,
  getUnclaimedGifts,
  loadClaimedGiftRecords,
  OFFICIAL_GIFTS,
  saveClaimedGiftRecords,
} from '../src/store/gifts';
import {
  chooseTutorialCpuAction,
  createDefaultOnboardingState,
  dismissOnboardingGuide,
  loadOnboardingState,
  markTenPackOpened,
  markTutorialCompleted,
  markTutorialSkipped,
  ONBOARDING_STORAGE_KEY,
  saveOnboardingState,
  shouldAutoStartTutorial,
  TUTORIAL_OPPONENT,
  TUTORIAL_PLAYER_DECK,
} from '../src/store/onboarding';
import { clearAllAccountData } from '../src/store/settings';

function makeSeededRng(seed = 20261229): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Official Gift Box & Pack Ticket System', () => {
  it('pre-seeds OFFICIAL_GIFTS with the 30-pack Standard Pack welcome gift', () => {
    const welcome = OFFICIAL_GIFTS.find((g) => g.id === 'welcome_standard_30packs');
    expect(welcome).toBeDefined();
    expect(welcome!.title).toContain('基本パック30連');
    expect(welcome!.sender).toBe('SOUL ENERGY 運営チーム');
    expect(welcome!.rewards.packTickets?.standard).toBe(30);
    expect(welcome!.unlockCondition).toBeUndefined();

    // Available immediately to new players
    const availableForNew = getAvailableGifts({ tutorialCompleted: false });
    expect(availableForNew.some((g) => g.id === 'welcome_standard_30packs')).toBe(true);
    expect(availableForNew.some((g) => g.id === 'tutorial_clear_reward')).toBe(false);
  });

  it('claims welcome gift idempotently, grants 30 standard tickets, and persists safely across storage', () => {
    const storage = createMemoryStorage();
    const baseProfile = createDefaultProfile();
    expect(getPackTickets(baseProfile, 'standard')).toBe(0);

    // First claim -> adds 30 standard pack tickets
    const firstClaim = claimGift(baseProfile, [], 'welcome_standard_30packs', { now: 1700000000000 });
    expect(firstClaim.claimedGift?.id).toBe('welcome_standard_30packs');
    expect(firstClaim.alreadyClaimed).toBe(false);
    expect(getPackTickets(firstClaim.nextProfile, 'standard')).toBe(30);
    expect(getTotalPackTickets(firstClaim.nextProfile)).toBe(30);
    expect(firstClaim.nextProfile.coins).toBe(baseProfile.coins);
    expect(firstClaim.nextClaimed).toHaveLength(1);

    // Second claim -> strictly idempotent (never adds 60!)
    const secondClaim = claimGift(
      firstClaim.nextProfile,
      firstClaim.nextClaimed,
      'welcome_standard_30packs',
      { now: 1700000001000 }
    );
    expect(secondClaim.claimedGift).toBeNull();
    expect(secondClaim.alreadyClaimed).toBe(true);
    expect(getPackTickets(secondClaim.nextProfile, 'standard')).toBe(30);
    expect(secondClaim.nextClaimed).toHaveLength(1);

    // Persist and reload cleanly via storage
    saveProfile(firstClaim.nextProfile, storage);
    saveClaimedGiftRecords(firstClaim.nextClaimed, storage);
    expect(storage.getItem(CLAIMED_GIFTS_STORAGE_KEY)).toContain('welcome_standard_30packs');

    const reloadedProfile = loadProfile(storage);
    const reloadedClaimed = loadClaimedGiftRecords(storage);
    expect(getPackTickets(reloadedProfile, 'standard')).toBe(30);
    expect(getUnclaimedGifts(reloadedClaimed, { tutorialCompleted: false })).toHaveLength(0);
    expect(getClaimedGiftHistory(reloadedClaimed)).toHaveLength(1);

    // SSR/Node safety without storage (null/default in Node)
    expect(() => loadProfile()).not.toThrow();
    expect(() => saveProfile(reloadedProfile)).not.toThrow();
    expect(() => loadClaimedGiftRecords()).not.toThrow();
    expect(() => saveClaimedGiftRecords(reloadedClaimed)).not.toThrow();
  });

  it('opens 10 packs using free tickets (deducting 10 tickets and 0 coins, adding 50 cards) and falls back to coins cleanly', () => {
    const rng = makeSeededRng(777);
    const profileWithZeroCoins = grantGiftRewards(
      { ...createDefaultProfile(), coins: 0 },
      { packTickets: { standard: 30 } }
    );
    const totalCardsBefore = Object.values(profileWithZeroCoins.ownedCards).reduce(
      (a, b) => a + b,
      0
    );

    // 10-pack pull with tickets -> spends 10 tickets, 0 coins, adds 50 cards!
    const tenPull = openPackWithTicket(profileWithZeroCoins, 'standard', MULTI_PACK_COUNT, rng);
    expect(tenPull).not.toBeNull();
    expect(tenPull!.usedTickets).toBe(10);
    expect(tenPull!.spentCoins).toBe(0);
    expect(tenPull!.packs).toHaveLength(10);
    expect(tenPull!.nextProfile.coins).toBe(0);
    expect(getPackTickets(tenPull!.nextProfile, 'standard')).toBe(20);
    const totalCardsAfter10 = Object.values(tenPull!.nextProfile.ownedCards).reduce(
      (a, b) => a + b,
      0
    );
    expect(totalCardsAfter10).toBe(totalCardsBefore + 50);

    // buyPackWithTicketOrCoins uses remaining tickets for another two 10-pulls
    const second10 = buyPackWithTicketOrCoins(tenPull!.nextProfile, 'standard', 10, rng);
    expect(second10?.paymentMethod).toBe('ticket');
    expect(second10?.spentCoins).toBe(0);
    expect(getPackTickets(second10!.nextProfile, 'standard')).toBe(10);

    const third10 = buyPackWithTicketOrCoins(second10!.nextProfile, 'standard', 10, rng);
    expect(third10?.paymentMethod).toBe('ticket');
    expect(getPackTickets(third10!.nextProfile, 'standard')).toBe(0);

    // Once tickets are exhausted and coins === 0, cannot open
    expect(buyPackWithTicketOrCoins(third10!.nextProfile, 'standard', 1, rng)).toBeNull();

    // With 150 coins and 0 tickets, falls back cleanly to coins
    const withCoins = { ...third10!.nextProfile, coins: 150 };
    const coinPull = buyPackWithTicketOrCoins(withCoins, 'standard', 1, rng);
    expect(coinPull?.paymentMethod).toBe('coins');
    expect(coinPull?.spentCoins).toBe(150);
    expect(coinPull?.usedTickets).toBe(0);
    expect(coinPull?.nextProfile.coins).toBe(0);
  });
});

describe('Tutorial Onboarding, Persistence & Reward Unlock', () => {
  it('validates tutorial player and opponent decks and keeps tutorial completion & 450-coin reward idempotent', () => {
    expect(createDefaultProfile().coins).toBe(450);
    expect(TUTORIAL_PLAYER_DECK).toHaveLength(40);
    expect(validateDeck(TUTORIAL_PLAYER_DECK).valid).toBe(true);
    expect(TUTORIAL_OPPONENT.name).toBe('指南役ルミナ');
    expect(TUTORIAL_OPPONENT.deck).toHaveLength(40);
    expect(validateDeck(TUTORIAL_OPPONENT.deck).valid).toBe(true);

    const storage = createMemoryStorage();
    const initial = createDefaultOnboardingState();
    expect(initial.tutorialCompleted).toBe(false);

    // First completion marks tutorialCompleted = true and newlyCompleted = true
    const done1 = markTutorialCompleted(initial, 1700000005000);
    expect(done1.newlyCompleted).toBe(true);
    expect(done1.nextState.tutorialCompleted).toBe(true);

    // Second completion is strictly idempotent
    const done2 = markTutorialCompleted(done1.nextState, 1700000009000);
    expect(done2.newlyCompleted).toBe(false);
    expect(done2.nextState.tutorialCompletedAt).toBe(1700000005000);

    // Persist and reload onboarding state
    const updated = dismissOnboardingGuide(markTenPackOpened(done1.nextState));
    saveOnboardingState(updated, storage);
    expect(storage.getItem(ONBOARDING_STORAGE_KEY)).toContain('"tutorialCompleted":true');
    const reloaded = loadOnboardingState(storage);
    expect(reloaded.tutorialCompleted).toBe(true);
    expect(reloaded.openedTenPack).toBe(true);
    expect(reloaded.guideDismissed).toBe(true);

    // Completing tutorial unlocks the 450-coin tutorial reward in the Gift Box
    const beforeUnlock = claimGift(createDefaultProfile(), [], 'tutorial_clear_reward', {
      tutorialCompleted: false,
    });
    expect(beforeUnlock.claimedGift).toBeNull();

    const afterUnlock = claimAllGifts(createDefaultProfile(), [], {
      tutorialCompleted: true,
      now: 1700000010000,
    });
    expect(afterUnlock.claimedGifts.map((g) => g.id)).toEqual([
      'welcome_standard_30packs',
      'tutorial_clear_reward',
    ]);
    expect(afterUnlock.totalCoins).toBe(450);
    expect(afterUnlock.totalTicketsByPack.standard).toBe(30);
    expect(afterUnlock.nextProfile.coins).toBe(createDefaultProfile().coins + 450);
    expect(getPackTickets(afterUnlock.nextProfile, 'standard')).toBe(30);

    // Claiming all again is strictly idempotent
    const claimAgain = claimAllGifts(afterUnlock.nextProfile, afterUnlock.nextClaimed, {
      tutorialCompleted: true,
    });
    expect(claimAgain.claimedGifts).toHaveLength(0);
    expect(claimAgain.nextProfile.coins).toBe(afterUnlock.nextProfile.coins);
    expect(getPackTickets(claimAgain.nextProfile, 'standard')).toBe(30);

    // Node/SSR safety without storage
    expect(() => loadOnboardingState()).not.toThrow();
    expect(() => saveOnboardingState(updated)).not.toThrow();
  });

  it('auto-starts tutorial for fresh players, stops after completion or skip, and resets cleanly on clearAllAccountData()', () => {
    const storage = createMemoryStorage();
    const fresh = createDefaultOnboardingState();

    // Brand-new player should auto-enter tutorial
    expect(fresh.tutorialCompleted).toBe(false);
    expect(fresh.tutorialSkipped).toBe(false);
    expect(shouldAutoStartTutorial(fresh)).toBe(true);

    // Skipping tutorial marks tutorialSkipped = true and disables auto-start
    const skipped = markTutorialSkipped(fresh);
    expect(skipped.tutorialSkipped).toBe(true);
    expect(shouldAutoStartTutorial(skipped)).toBe(false);
    expect(markTutorialSkipped(skipped)).toBe(skipped); // idempotent

    // Persists tutorialSkipped across storage
    saveOnboardingState(skipped, storage);
    expect(storage.getItem(ONBOARDING_STORAGE_KEY)).toContain('"tutorialSkipped":true');
    const reloadedSkipped = loadOnboardingState(storage);
    expect(reloadedSkipped.tutorialSkipped).toBe(true);
    expect(shouldAutoStartTutorial(reloadedSkipped)).toBe(false);

    // Completing tutorial also disables auto-start
    const completed = markTutorialCompleted(fresh, 1700000020000).nextState;
    expect(shouldAutoStartTutorial(completed)).toBe(false);
    saveOnboardingState(completed, storage);
    expect(shouldAutoStartTutorial(loadOnboardingState(storage))).toBe(false);

    // Account deletion wipes onboarding so a newly reset account auto-starts tutorial again!
    const removedKeys = clearAllAccountData(storage);
    expect(removedKeys).toContain(ONBOARDING_STORAGE_KEY);
    const afterDelete = loadOnboardingState(storage);
    expect(afterDelete.tutorialCompleted).toBe(false);
    expect(afterDelete.tutorialSkipped).toBe(false);
    expect(shouldAutoStartTutorial(afterDelete)).toBe(true);
  });

  it('advances tutorial steps dynamically across live game engine actions (including auto turn pass & attack)', () => {
    let state = createInitialGameState({
      player0Name: '初心者',
      player1Name: TUTORIAL_OPPONENT.name,
      player0Deck: TUTORIAL_PLAYER_DECK,
      player1Deck: TUTORIAL_OPPONENT.deck,
      firstPlayer: 0,
      skipShuffle: true,
    });

    expect(TUTORIAL_STEPS).toHaveLength(7);
    expect(TUTORIAL_PRIMER_PAGES).toHaveLength(3);

    // Step 1: Welcome & Card Reading Primer (before closing intro)
    expect(computeTutorialProgress(state, 0).currentStep).toBe(1);
    // Step 2: Mulligan (after intro closed)
    expect(computeTutorialProgress(state, 0, { introCompleted: true }).currentStep).toBe(2);

    state = applyAction(state, { type: 'MULLIGAN', playerId: 0, returnInstanceIds: [] }).state;
    const cpuMulligan = chooseTutorialCpuAction(state, 1);
    expect(cpuMulligan?.type).toBe('MULLIGAN');
    state = applyAction(state, cpuMulligan!).state;

    // Step 3: Soul System (Soul Charge)
    expect(computeTutorialProgress(state, 0).currentStep).toBe(3);
    const firstCard = state.players[0].hand[0];
    state = applyAction(state, {
      type: 'SOUL_CHARGE',
      playerId: 0,
      handInstanceId: firstCard.instanceId,
    }).state;

    // Step 4: Shared Energy (5-0-5) & Play a Unit
    expect(computeTutorialProgress(state, 0).currentStep).toBe(4);
    const playable =
      state.players[0].hand.find((c) => c.cardId === 'red_u01') ?? state.players[0].hand[0];
    state = applyAction(state, {
      type: 'PLAY_CARD',
      playerId: 0,
      handInstanceId: playable.instanceId,
    }).state;

    // Step 5: Turn End & Opponent Turn (handles auto turn pass when energy pushed < 0!)
    const step5 = computeTutorialProgress(state, 0);
    expect(step5.currentStep).toBe(5);
    expect(step5.autoPassedTurn).toBe(true);
    expect(step5.contextTip).toContain('自動で相手にターンが渡りました');

    // Finish CPU Turn 2 so Turn 3 starts for Player 0
    let guard = 0;
    while (state.activePlayer === 1 && state.phase === 'main' && guard < 10) {
      const act = chooseTutorialCpuAction(state, 1);
      if (!act) break;
      state = applyAction(state, act).state;
      guard++;
    }

    // Step 6: Attack, Summoning Sickness, Tap, Blocker & Win Condition
    expect(state.activePlayer).toBe(0);
    expect(computeTutorialProgress(state, 0).currentStep).toBe(6);

    // Declare direct attack with Turn 1 unit -> advances to Step 7 (Free Play & Victory)
    const attacker = state.players[0].battlefield[0];
    expect(attacker).toBeDefined();
    state = applyAction(state, {
      type: 'ATTACK',
      playerId: 0,
      attackerInstanceId: attacker.instanceId,
      target: { kind: 'player' },
    }).state;
    expect(computeTutorialProgress(state, 0).currentStep).toBe(7);
  });
});

describe('SSR Rendering: GiftBoxModal, ShopView with Tickets, Tutorial BattleBoard & App', () => {
  it('renders GiftBoxModal cleanly across unclaimed, claimed banner, and history tabs without legacy text', () => {
    const unclaimedHtml = renderToStaticMarkup(
      React.createElement(GiftBoxModal, {
        claimedRecords: [],
        tutorialCompleted: false,
        onClaimGift: () => null,
        onClaimAll: () => null,
        onOpenShop: () => {},
        onClose: () => {},
      })
    );
    expect(unclaimedHtml).toContain('data-testid="gift-box-modal"');
    expect(unclaimedHtml).toContain('プレゼントボックス');
    expect(unclaimedHtml).toContain('未受取 (1)');
    expect(unclaimedHtml).toContain('新規プレイヤー応援！基本パック30連プレゼント');
    expect(unclaimedHtml).toContain('基本パックチケット ×30');
    expect(unclaimedHtml).toContain('すべて一括受取 (1)');
    expect(unclaimedHtml).not.toContain('SOUL MEMORY');
    expect(unclaimedHtml).not.toContain('メモリー');

    const noticeHtml = renderToStaticMarkup(
      React.createElement(GiftBoxModal, {
        claimedRecords: [{ giftId: 'welcome_standard_30packs', claimedAt: 1700000000000 }],
        tutorialCompleted: false,
        onClaimGift: () => null,
        onClaimAll: () => null,
        onOpenShop: () => {},
        onClose: () => {},
        initialTab: 'history',
        initialNotice: {
          title: '「新規プレイヤー応援！基本パック30連プレゼント」',
          coins: 0,
          packTickets: { standard: 30 },
        },
      })
    );
    expect(noticeHtml).toContain('data-testid="gift-claim-banner"');
    expect(noticeHtml).toContain('パックショップで今すぐ10連開封する！');
    expect(noticeHtml).toContain('受取履歴 (1)');
    expect(noticeHtml).toContain('受取済み');
    expect(noticeHtml).not.toContain('SOUL MEMORY');
    expect(noticeHtml).not.toContain('メモリー');
  });

  it('renders ShopView with bright pack ticket badge and free 1-pack/10-pack buttons when holding standard tickets', () => {
    const profileWithTickets = grantGiftRewards(
      { ...createDefaultProfile(), coins: 0 },
      { packTickets: { standard: 30 } }
    );
    const html = renderToStaticMarkup(
      React.createElement(ShopView, {
        profile: profileWithTickets,
        onUpdateProfile: () => {},
      })
    );

    expect(html).toContain('data-testid="pack-ticket-badge-standard"');
    expect(html).toContain('🎟️ 所持チケット: 30パック');
    expect(html).toContain('チケットで1パック開封（無料）');
    expect(html).toContain('チケットで10パック開封（無料）');
    expect(html).toContain('チケット合計 30パック');
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');
  });

  it('renders BattleBoard in isTutorial mode with Welcome Primer, Skip button, detailed rule explanations, and zero legacy strings', () => {
    const state = createInitialGameState({
      player0Name: 'プレイヤー',
      player1Name: TUTORIAL_OPPONENT.name,
      player0Deck: TUTORIAL_PLAYER_DECK,
      player1Deck: TUTORIAL_OPPONENT.deck,
      firstPlayer: 0,
      skipShuffle: true,
    });

    const html = renderToStaticMarkup(
      React.createElement(BattleBoard, {
        state,
        viewerId: 0,
        mode: 'cpu',
        isTutorial: true,
        eventBadge: '📖 チュートリアル実践バトル（VS 指南役ルミナ）',
        onAction: () => {},
        onExit: () => {},
        onSkipTutorial: () => {},
      })
    );

    expect(html).toContain('data-testid="tutorial-welcome-modal"');
    expect(html).toContain('SOUL ENERGY TCG チュートリアルへようこそ！');
    expect(html).toContain('チュートリアルをスキップしてホームへ');
    expect(html).toContain('data-testid="tutorial-overlay"');
    expect(html).toContain('data-tutorial-step="1"');
    expect(html).toContain('コスト');
    expect(html).toContain('ソウル必要条件');
    expect(html).toContain('パワー');
    expect(html).toContain('共有エナジー');
    expect(html).toContain('相手にターンが渡る');
    expect(html).toContain('指南役ルミナ');
    expect(html).toContain('📖 解説をたたむ');
    expect(html).toContain('◀ 前へ');
    expect(html).toContain('次へ ▶');
    expect(html).toContain('ガイドを隠す');
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');

    // Verify dedicated Step 4 (Shared Energy & Turn-Pass) and Step 6 (Combat/Blocker/Win) SSR renderings
    const step4Html = renderToStaticMarkup(
      React.createElement(TutorialOverlay, {
        state,
        viewerId: 0,
        introOpen: false,
        initialStepView: 4,
        onExitTutorial: () => {},
        onSkipTutorial: () => {},
      })
    );
    expect(step4Html).toContain('STEP 4：共有エナジー（5-0-5）＆ 相手にターンが渡る仕組み');
    expect(step4Html).toContain('共有エナジーゲージ（5〜0〜5）');
    expect(step4Html).toContain('自動で相手にターンが渡ります');
    expect(step4Html).not.toContain('SOUL MEMORY');
    expect(step4Html).not.toContain('メモリー');

    const step6Html = renderToStaticMarkup(
      React.createElement(TutorialOverlay, {
        state,
        viewerId: 0,
        introOpen: false,
        initialStepView: 6,
        onExitTutorial: () => {},
        onSkipTutorial: () => {},
      })
    );
    expect(step6Html).toContain('召喚酔い');
    expect(step6Html).toContain('ブロッカー');
    expect(step6Html).toContain('相手ライフ40を0');
    expect(step6Html).not.toContain('SOUL MEMORY');
    expect(step6Html).not.toContain('メモリー');
  });

  it('renders App Home SSR cleanly with unread Gift Box badge, Beginner Guide Card, and Tutorial CTA', () => {
    const html = renderToStaticMarkup(React.createElement(App, { initialMode: 'home' }));
    expect(html).toContain('data-testid="nav-gift-btn"');
    expect(html).toContain('data-testid="nav-gift-badge"');
    expect(html).toContain('data-testid="beginner-guide-card"');
    expect(html).toContain('はじめてのSOUL ENERGY ガイド');
    expect(html).toContain('プレゼントボックスで基本パック30連を受け取る');
    expect(html).toContain('📖 チュートリアル');
    expect(html).not.toContain('SOUL MEMORY');
    expect(html).not.toContain('メモリー');
  });
});
