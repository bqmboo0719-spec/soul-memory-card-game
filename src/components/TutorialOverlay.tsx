import React, { useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  LogOut,
  Sparkles,
} from 'lucide-react';
import { canUnitAttack } from '../../shared/engine';
import { ClientGameState, GameState, PlayerId } from '../../shared/types';

export interface TutorialStepDef {
  step: 1 | 2 | 3 | 4 | 5 | 6;
  shortLabel: string;
  title: string;
  hint: string;
}

export const TUTORIAL_STEPS: readonly TutorialStepDef[] = [
  {
    step: 1,
    shortLabel: 'マリガン',
    title: 'STEP 1：マリガン',
    hint: 'いらないカードをタップして引き直すか、そのまま「確定」しよう',
  },
  {
    step: 2,
    shortLabel: 'ソウルチャージ',
    title: 'STEP 2：ソウルチャージ（1ターン1回）',
    hint: '手札を1枚選んで「ソウルチャージ」し、色の条件を満たそう',
  },
  {
    step: 3,
    shortLabel: 'ユニット召喚',
    title: 'STEP 3：エナジーでユニット召喚',
    hint: '上部の共有エナジーゲージ（5-0-5）を見てカードを「プレイ」！',
  },
  {
    step: 4,
    shortLabel: 'ターン終了',
    title: 'STEP 4：ターン終了とエナジーの駆け引き',
    hint: '行動し終えたら右側の「ターン終了」で相手へ（使いすぎると相手に多くエナジーが渡る！）',
  },
  {
    step: 5,
    shortLabel: 'アタック',
    title: 'STEP 5：アタック＆バトル',
    hint: '次のターン、緑に光る味方ユニットを選んで相手プレイヤー（初期ライフ40）やタップ済み敵ユニットを攻撃しよう！',
  },
  {
    step: 6,
    shortLabel: '勝利へ',
    title: 'STEP 6：勝利を目指そう！',
    hint: '自由に戦って勝利すればチュートリアル完了！クリアすると報酬300コインがプレゼントボックスに届きます！',
  },
];

export interface TutorialProgressSnapshot {
  currentStep: 1 | 2 | 3 | 4 | 5 | 6;
  stepDef: TutorialStepDef;
  contextTip: string | null;
  hasSoulCharged: boolean;
  hasPlayedCard: boolean;
  hasAttacked: boolean;
}

export function computeTutorialProgress(
  state: GameState | ClientGameState,
  viewerId: PlayerId
): TutorialProgressSnapshot {
  const me = state.players[viewerId];
  const isMyTurn = state.phase === 'main' && state.activePlayer === viewerId;

  const hasSoulCharged =
    me.soulZone.length > 0 ||
    (isMyTurn && state.soulChargedThisTurn) ||
    state.logs.some((l) => l.playerId === viewerId && l.text.includes('ソウルチャージ'));

  const hasPlayedCard =
    me.battlefield.length > 0 ||
    me.fieldZone.length > 0 ||
    state.logs.some((l) => l.kind === 'play' && l.playerId === viewerId);

  const hasAttacked = state.logs.some(
    (l) =>
      l.playerId === viewerId &&
      l.kind === 'combat' &&
      (l.text.includes('攻撃宣言') ||
        l.text.includes('ダイレクトアタック') ||
        l.text.includes('バトル発生'))
  );

  const hasReadyAttacker =
    isMyTurn && me.battlefield.some((u) => canUnitAttack(state, viewerId, u));

  let currentStep: 1 | 2 | 3 | 4 | 5 | 6;
  let contextTip: string | null = null;

  if (state.phase === 'mulligan' && !me.mulliganDone) {
    currentStep = 1;
    contextTip = 'コスト1〜2の軽いカードを残すと1ターン目から動きやすくなります！';
  } else if (state.phase === 'gameover') {
    currentStep = 6;
    contextTip =
      state.winner === viewerId
        ? '🎉 お見事！チュートリアル実践バトルに勝利しました！'
        : 'もう一度挑戦して、基本の流れを掴んでみましょう！';
  } else if (!hasSoulCharged) {
    currentStep = 2;
    contextTip = isMyTurn
      ? '下の自分の手札から1枚クリック → 緑の「ソウルチャージ (+1ドロー)」を押そう！'
      : '相手のターン終了を待っています…';
  } else if (!hasPlayedCard) {
    currentStep = 3;
    contextTip = isMyTurn
      ? '光っている手札をクリック → 青の「プレイ」ボタンで召喚してみよう！'
      : '相手のターン終了を待っています…';
  } else if (state.turnNumber <= 2 && !hasAttacked) {
    currentStep = 4;
    contextTip = isMyTurn
      ? '右側の「ターン終了」を押すと相手にエナジー2を渡してターン交代します。'
      : 'コストを払ってエナジーが相手側に移ると自動ターン終了！指南役ルミナの行動を見守ろう。';
  } else if (!hasAttacked) {
    currentStep = 5;
    contextTip = !isMyTurn
      ? 'もうすぐあなたのターン！次は味方ユニットでアタックしてみよう！'
      : hasReadyAttacker
      ? '緑に光る味方ユニットをクリック → 左上の相手ライフ枠（またはタップ済み敵ユニット）をクリック！'
      : 'まずはソウルチャージ＆ユニット召喚！召喚したユニットは「速攻」以外は次のターンから攻撃できます。';
  } else {
    currentStep = 6;
    contextTip = isMyTurn
      ? '毎ターン「ソウルチャージ → 展開 → アタック」を意識して相手ライフを0にしよう！'
      : '指南役ルミナのターン中…次のターンで一気に勝負を決めよう！';
  }

  return {
    currentStep,
    stepDef: TUTORIAL_STEPS[currentStep - 1],
    contextTip,
    hasSoulCharged,
    hasPlayedCard,
    hasAttacked,
  };
}

export interface TutorialOverlayProps {
  state: GameState | ClientGameState;
  viewerId: PlayerId;
  onExitTutorial: () => void;
  initialCollapsed?: boolean;
}

export const TutorialOverlay: React.FC<TutorialOverlayProps> = ({
  state,
  viewerId,
  onExitTutorial,
  initialCollapsed = false,
}) => {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const progress = computeTutorialProgress(state, viewerId);

  return (
    <div
      className={`tutorial-guide-bar ${collapsed ? 'is-collapsed' : ''}`}
      data-testid="tutorial-overlay"
      data-tutorial-step={progress.currentStep}
      role="region"
      aria-label="チュートリアルガイド"
    >
      <div className="tutorial-guide-top">
        <div className="tutorial-guide-left">
          <span className="tutorial-step-pill font-display">
            <BookOpen size={13} />
            STEP {progress.currentStep} / {TUTORIAL_STEPS.length}
          </span>
          <strong className="tutorial-step-title">{progress.stepDef.title}</strong>
        </div>

        {/* Stepper dots */}
        <div className="tutorial-step-track" aria-label="チュートリアル進捗">
          {TUTORIAL_STEPS.map((item) => {
            const isDone = item.step < progress.currentStep || state.phase === 'gameover';
            const isCurrent = item.step === progress.currentStep && state.phase !== 'gameover';
            return (
              <span
                key={item.step}
                className={`tutorial-step-dot ${
                  isCurrent ? 'is-current' : isDone ? 'is-done' : ''
                }`}
                title={`${item.title}：${item.hint}`}
              >
                {isDone ? <Check size={10} /> : item.step}
              </span>
            );
          })}
        </div>

        <div className="tutorial-guide-controls">
          <button
            type="button"
            className="btn btn-sm tutorial-toggle-btn"
            onClick={() => setCollapsed((v) => !v)}
          >
            {collapsed ? (
              <>
                <ChevronDown size={13} /> ガイドを表示
              </>
            ) : (
              <>
                <ChevronUp size={13} /> ガイドを隠す
              </>
            )}
          </button>
          <button
            type="button"
            className="btn btn-sm tutorial-exit-btn"
            onClick={onExitTutorial}
          >
            <LogOut size={13} /> 途中終了
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="tutorial-guide-body">
          <div className="tutorial-hint-bubble">
            <Sparkles size={15} color="#fde047" style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              <div className="tutorial-hint-main">{progress.stepDef.hint}</div>
              {progress.contextTip && (
                <div className="tutorial-hint-sub">{progress.contextTip}</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
