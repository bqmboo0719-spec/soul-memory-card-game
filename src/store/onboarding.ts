import { chooseCpuAction } from '../../shared/ai';
import { CpuOpponent } from '../../shared/cards';
import { GameAction, GameState, PlayerId } from '../../shared/types';

export const ONBOARDING_STORAGE_KEY = 'soul_energy_onboarding_v1';

export interface OnboardingState {
  tutorialCompleted: boolean;
  tutorialCompletedAt: number | null;
  tutorialSkipped: boolean;
  openedTenPack: boolean;
  guideDismissed: boolean;
}

export function createDefaultOnboardingState(): OnboardingState {
  return {
    tutorialCompleted: false,
    tutorialCompletedAt: null,
    tutorialSkipped: false,
    openedTenPack: false,
    guideDismissed: false,
  };
}

function getBrowserStorage(): Storage | null {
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

export function loadOnboardingState(
  storage: Storage | null = getBrowserStorage()
): OnboardingState {
  if (!storage) return createDefaultOnboardingState();
  try {
    const raw = storage.getItem(ONBOARDING_STORAGE_KEY);
    if (!raw) return createDefaultOnboardingState();
    const parsed = JSON.parse(raw) as Partial<OnboardingState>;
    const tutorialCompleted = Boolean(parsed.tutorialCompleted);
    return {
      tutorialCompleted,
      tutorialCompletedAt:
        tutorialCompleted &&
        typeof parsed.tutorialCompletedAt === 'number' &&
        Number.isFinite(parsed.tutorialCompletedAt)
          ? parsed.tutorialCompletedAt
          : null,
      tutorialSkipped: Boolean(parsed.tutorialSkipped),
      openedTenPack: Boolean(parsed.openedTenPack),
      guideDismissed: Boolean(parsed.guideDismissed),
    };
  } catch {
    return createDefaultOnboardingState();
  }
}

export function saveOnboardingState(
  state: OnboardingState,
  storage: Storage | null = getBrowserStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function markTutorialCompleted(
  state: OnboardingState,
  now = Date.now()
): { nextState: OnboardingState; newlyCompleted: boolean } {
  if (state.tutorialCompleted) {
    return { nextState: state, newlyCompleted: false };
  }
  return {
    nextState: {
      ...state,
      tutorialCompleted: true,
      tutorialCompletedAt: now,
    },
    newlyCompleted: true,
  };
}

export function shouldAutoStartTutorial(state: OnboardingState): boolean {
  return !state.tutorialCompleted && !state.tutorialSkipped;
}

export function markTutorialSkipped(state: OnboardingState): OnboardingState {
  if (state.tutorialSkipped) return state;
  return { ...state, tutorialSkipped: true };
}

export function markTenPackOpened(state: OnboardingState): OnboardingState {
  if (state.openedTenPack) return state;
  return { ...state, openedTenPack: true };
}

export function dismissOnboardingGuide(state: OnboardingState): OnboardingState {
  if (state.guideDismissed) return state;
  return { ...state, guideDismissed: true };
}

function repeatCards(entries: [string, number][]): string[] {
  const list: string[] = [];
  for (const [id, count] of entries) {
    for (let i = 0; i < count; i++) {
      list.push(id);
    }
  }
  return list;
}

/**
 * Clean, beginner-friendly 40-card Mono-Red Fighter deck for the interactive tutorial battle.
 * Features straightforward units, clear Soul-1 requirements, Haste, buffs, and simple spells.
 */
export const TUTORIAL_PLAYER_DECK: string[] = repeatCards([
  ['red_u01', 4], // コスト1 / パワー5 (赤1)
  ['red_u07', 4], // コスト1 / パワー3 / 登場時2ダメージ (赤1)
  ['red_u02', 4], // コスト2 / パワー8 (赤2)
  ['red_u08', 4], // コスト2 / パワー4 / 登場時味方+3 (赤1)
  ['red_u10', 4], // コスト2 / パワー4 / 登場時1ドロー (赤1)
  ['red_u03', 4], // コスト3 / パワー12 (赤3)
  ['red_u06', 4], // コスト1 / パワー5 / 速攻 (赤3)
  ['red_s02', 4], // コスト1 / 2ダメージ＋1ドロー (赤1)
  ['red_s03', 4], // コスト2 / パワー8以下破壊 (赤2)
  ['red_f01', 4], // コスト2 / 自分の赤ユニット全体+2 (赤1)
]);

/**
 * Gentle Tutorial Opponent: 「指南役ルミナ」
 * Uses a light, low-power Blue training deck with zero oppressive bounce/UR finishers
 * so brand-new players can practice Soul Charge, Energy Gauge, and Combat comfortably and win cleanly.
 */
export const TUTORIAL_OPPONENT: CpuOpponent = {
  id: 'tutorial_lumina',
  name: '指南役ルミナ',
  title: 'チュートリアル指南役',
  difficulty: '初級',
  rewardCoins: 0, // One-time 300-coin completion reward is delivered idempotently via Gift Box
  accentColor: 'blue',
  description:
    '基本ルールを優しく教えてくれる指南役。ソウルチャージ・エナジーゲージ・アタックの流れを実践バトルで体験しよう！',
  deck: repeatCards([
    ['blue_u01', 4], // コスト1 / パワー3 / 1ドロー
    ['blue_u03', 4], // コスト1 / パワー2 / 相手1体タップ
    ['blue_u04', 4], // コスト2 / パワー4 / 1ドロー
    ['blue_u02', 4], // コスト2 / パワー2 / エナジー+2
    ['blue_u06', 4], // コスト3 / パワー6 / 2ドロー
    ['blue_s01', 4], // コスト0 / エナジー+1
    ['blue_s02', 4], // コスト1 / 2ドロー
    ['blue_s03', 4], // コスト1 / タップ＋1ドロー
    ['blue_u07', 4], // コスト3 / パワー4 / エナジー+2＋1ドロー
    ['blue_f01', 4], // コスト2 / 図書館ドロー
  ]),
};

/**
 * Gentle AI wrapper for Tutorial Battle:
 * - Always resolves mulligan & prompts cleanly.
 * - Caps plays per turn to 1 card so the board stays approachable for beginners.
 * - Avoids overwhelming early aggression so players can comfortably learn and win.
 */
export function chooseTutorialCpuAction(
  state: GameState,
  cpuId: PlayerId
): GameAction | null {
  if (state.phase === 'gameover') return null;

  // Always let base AI handle mulligan and interactive prompts cleanly
  if (state.phase === 'mulligan' || state.pendingPrompt !== null) {
    return chooseCpuAction(state, cpuId);
  }

  if (state.activePlayer !== cpuId) return null;

  const baseAction = chooseCpuAction(state, cpuId);
  if (!baseAction) return null;

  // Keep tutorial pacing gentle: once Lumina has played 1 card this turn, prefer attacking or ending turn
  if (baseAction.type === 'PLAY_CARD' && state.cardsPlayedThisTurn >= 1) {
    const me = state.players[cpuId];
    // Attack with at most 1 modest unit if available, otherwise pass turn politely
    const readyUnit = me.battlefield.find((u) => !u.tapped && !u.summoningSick);
    if (readyUnit && state.turnNumber >= 4) {
      return {
        type: 'ATTACK',
        playerId: cpuId,
        attackerInstanceId: readyUnit.instanceId,
        target: { kind: 'player' },
      };
    }
    return { type: 'END_TURN', playerId: cpuId };
  }

  return baseAction;
}
