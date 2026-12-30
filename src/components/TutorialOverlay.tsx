import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  LogOut,
  Play,
  Sparkles,
} from 'lucide-react';
import { canUnitAttack } from '../../shared/engine';
import { ClientGameState, GameState, PlayerId } from '../../shared/types';

export type TutorialStepNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface TutorialBadgeSpec {
  kind: 'cost' | 'soul' | 'power' | 'energy' | 'haste' | 'blocker' | 'overflow';
  pill: string;
  label: string;
  description: string;
}

export interface TutorialStepDef {
  step: TutorialStepNumber;
  shortLabel: string;
  title: string;
  hint: string;
  details: readonly string[];
  badges?: readonly TutorialBadgeSpec[];
  showEnergyDiagram?: boolean;
}

export interface TutorialPrimerPage {
  index: number;
  tabLabel: string;
  title: string;
  lead: string;
  bullets: readonly string[];
  badges?: readonly TutorialBadgeSpec[];
  showEnergyDiagram?: boolean;
}

const CARD_ANATOMY_BADGES: readonly TutorialBadgeSpec[] = [
  {
    kind: 'cost',
    pill: '1',
    label: '左上の数字 ＝ コスト',
    description: 'カードをプレイするために消費する「エナジー」の数。',
  },
  {
    kind: 'soul',
    pill: '●赤1',
    label: '色のアイコン ＝ ソウル必要条件',
    description: '自分のソウルゾーンにその色のカードが何枚あれば出せるか（例：赤1・赤2）。',
  },
  {
    kind: 'power',
    pill: 'P 5',
    label: '右下の数字 ＝ パワー',
    description: '相手ライフへのダメージ量＆ユニット同士のバトルの強さ！（パワー0になると破壊される）',
  },
];

export const TUTORIAL_PRIMER_PAGES: readonly TutorialPrimerPage[] = [
  {
    index: 0,
    tabLabel: '1. カードの読み方',
    title: 'カードの3つの数字（コスト・ソウル必要条件・パワー）',
    lead: '手札のカードには大切な3つの情報が書かれています。バトル前に場所だけ覚えよう！',
    badges: CARD_ANATOMY_BADGES,
    bullets: [
      '左上の丸い数字「コスト」は、プレイ時に共有エナジーを相手側へ押し込む量です。',
      '色のアイコン（例：赤1・赤2）は「ソウル必要条件」。同じ色のソウルがその枚数以上あると出せます。',
      '右下の「P（パワー）」は相手ライフに与えるダメージであり、バトルの強さ。パワーが0以下になると破壊されます。',
    ],
  },
  {
    index: 1,
    tabLabel: '2. ソウル ＆ 共有エナジー',
    title: 'ソウルチャージ ＆ 共有エナジー（5-0-5）で相手にターンが渡る仕組み',
    lead: 'SOUL ENERGY最大の特徴！毎ターンの「ソウル」と「共有エナジーの綱引き」を覚えよう。',
    showEnergyDiagram: true,
    bullets: [
      '【ソウルシステム（1ターン1回）】手札を1枚「ソウルチャージ」するとソウルゾーンに置かれ＋1ドロー！ソウルは消費されずにずっと残り、枚数が増えるほど強いカードのソウル必要条件（赤2・赤3…）を満たせます。',
      '【共有エナジーゲージ（5〜0〜5）】画面中央のゲージは相手との綱引き！カードのコストを払うとその分ゲージが相手側へ押し込まれます。',
      '【重要：相手にターンが渡る仕組み！】エナジーが0を下回って相手側へ越えると、その行動のあと自動で相手にターンが渡ります！（しかも押し込んだ分だけ、次の相手ターンに相手が使えるエナジーが増えます！）',
    ],
  },
  {
    index: 2,
    tabLabel: '3. アタック ＆ 勝利条件',
    title: 'アタック・召喚酔い・タップ・ブロッカー・勝利条件',
    lead: '相手ライフ40を0にすれば勝利！攻撃と防御の基本をチェックしよう。',
    badges: [
      {
        kind: 'haste',
        pill: '⚡速攻',
        label: '速攻（赤い稲妻マーク）',
        description: '場に出したターンでも召喚酔いせず、すぐ攻撃OK！',
      },
      {
        kind: 'blocker',
        pill: '🛡ブロッカー',
        label: 'ブロッカー（黄色い盾マーク）',
        description: '相手の攻撃を代わりに受け止められる頼れる守り役！',
      },
      {
        kind: 'overflow',
        pill: '✦OF',
        label: 'オーバーフロー (OF)',
        description: '条件達成でコスト0＆ソウル必要条件無視で登場できる切り札！',
      },
    ],
    bullets: [
      '場に出したばかりのユニットはそのターン攻撃できません（召喚酔い／⚡速攻持ちはすぐ攻撃OK）。',
      '次のターンに緑枠で光るユニットを選び、相手プレイヤーへ直接攻撃するとパワー分のダメージ！相手ライフ40を0にすれば勝利！',
      '攻撃したユニットは横向き（タップ）になり、タップ済みの相手ユニットには攻撃してパワー比べのバトルができます。',
    ],
  },
];

export const TUTORIAL_STEPS: readonly TutorialStepDef[] = [
  {
    step: 1,
    shortLabel: 'カードの見方',
    title: 'STEP 1：ようこそ & カードの読み方（コスト・必要ソウル・パワー）',
    hint: 'カードの「左上のコスト」「色のソウル必要条件」「右下のパワー」を確認しよう！',
    badges: CARD_ANATOMY_BADGES,
    details: [
      '左上の数字 ＝ コスト：カードをプレイするために消費する「エナジー」の数。',
      '色のアイコン（例：赤1・赤2）＝ ソウル必要条件：自分のソウルゾーンにその色のカードが何枚あれば出せるか。',
      '右下の数字 ＝ パワー：相手ライフへ与えるダメージ量であり、ユニット同士のバトルでの強さ！（パワー0になると破壊される）',
    ],
  },
  {
    step: 2,
    shortLabel: 'マリガン',
    title: 'STEP 2：マリガン（初期手札の引き直し）',
    hint: '最初はコスト1〜2の軽いカードや、ソウルに置きたい色のカードを残すのがおすすめ！',
    details: [
      '戻したいカードをクリックして選び（0〜5枚）、確定ボタンを押すと山札に戻して同じ枚数を引き直せます。',
      '手札がコスト1〜2中心ならそのまま「キープして対戦開始」でもOK！',
      '先攻1ターン目は「エナジー0開始・ドローなし」からスタートします。',
    ],
  },
  {
    step: 3,
    shortLabel: 'ソウルチャージ',
    title: 'STEP 3：ソウルシステム（ソウルチャージ：1ターン1回）',
    hint: '手札を1枚選んで「ソウルチャージ (+1ドロー)」し、色のソウル必要条件を満たそう！',
    badges: [
      {
        kind: 'soul',
        pill: '●赤1 → 赤2',
        label: 'ソウルは永続ストック',
        description: 'ソウルチャージで置いたカードは消費されずずっと残ります！',
      },
    ],
    details: [
      '手札を1枚選んで「ソウルチャージ」すると、ソウルゾーンに置かれ＋1枚ドローできます。',
      'ソウルは消費されずにずっと残り、その色の枚数が増えるほど強いカードのソウル必要条件（例：赤2・赤3）を満たせるようになります！',
      '6色のカードは通常、同じ色のソウルが最低1枚以上必要です。毎ターン1回忘れずにチャージしよう！',
    ],
  },
  {
    step: 4,
    shortLabel: '共有エナジー',
    title: 'STEP 4：共有エナジー（5-0-5）＆ 相手にターンが渡る仕組み',
    hint: 'コストを払ってユニットを召喚し、中央の共有エナジーゲージが動く様子を見てみよう！',
    showEnergyDiagram: true,
    details: [
      '画面中央の共有エナジーゲージ（5〜0〜5）は相手との綱引きです！',
      'カードのコストを払うとその分ゲージが相手側へ押し込まれます。',
      '重要：エナジーが0を下回って相手側へ越えると、その行動のあと自動で相手にターンが渡ります！（しかも押し込んだ分だけ、次の相手ターンに相手が使えるエナジーが増えます！）',
    ],
  },
  {
    step: 5,
    shortLabel: 'ターン終了',
    title: 'STEP 5：ターン終了と相手ターン',
    hint: '行動を終えたら右側の「ターン終了」で相手へ交代（0を下回っていれば自動で相手にターンが渡ります）！',
    showEnergyDiagram: true,
    details: [
      'エナジーが0以上の状態で行動を終えたら、右側の「ターン終了」ボタンで相手へ渡せます。',
      'エナジーを0より多く残していても、手動でパスして相手へ渡すときは相手側に最低限のエナジー（2）が渡ります。',
      'コスト支払いによってエナジーが0を下回った場合は、自動で相手にターンが渡って相手のターンが始まります！',
    ],
  },
  {
    step: 6,
    shortLabel: 'アタック',
    title: 'STEP 6：アタック・召喚酔い・タップ・ブロッカー・勝利条件',
    hint: '次のターンに緑枠で光るユニットを選び、相手プレイヤー（ライフ40）やタップ済み敵ユニットを攻撃しよう！',
    badges: [
      {
        kind: 'haste',
        pill: '⚡速攻',
        label: '召喚酔い無視',
        description: '場に出たターンからすぐ攻撃OK！',
      },
      {
        kind: 'blocker',
        pill: '🛡ブロッカー',
        label: '攻撃を肩代わり',
        description: '相手の攻撃を代わりに受け止められる！',
      },
      {
        kind: 'power',
        pill: 'P 比較',
        label: 'パワー勝負＆勝利条件',
        description: '直接攻撃でパワー分ダメージ！相手ライフ40を0で勝利！',
      },
    ],
    details: [
      '場に出したばかりのユニットはそのターン攻撃できません（召喚酔い／赤い稲妻マークの速攻持ちはすぐ攻撃OK！）。',
      '次のターンに緑枠で光るユニットを選び、相手プレイヤーへ直接攻撃するとパワー分のダメージ！（相手ライフ40を0にすれば勝利！）',
      '攻撃したユニットは横向き（タップ）になり、タップ済みの相手ユニットには攻撃してパワー比べのバトル（高い方が勝ち・同値は相打ち）ができます。黄色い盾マークのブロッカーは相手の攻撃を代わりに受け止められます！',
    ],
  },
  {
    step: 7,
    shortLabel: '実戦＆勝利',
    title: 'STEP 7：仕上げ実戦＆勝利（スペル・フィールド・OFのワンポイント）',
    hint: '自由に戦って指南役ルミナに勝利しよう！クリアで300コイン報酬がプレゼントボックスに届きます！',
    badges: [
      {
        kind: 'cost',
        pill: 'スペル',
        label: '使い切り魔法',
        description: '使うと即座に効果を発動して墓地へ送られるカード。',
      },
      {
        kind: 'soul',
        pill: 'フィールド',
        label: '永続支援（最大3枚）',
        description: '場に残り続け、味方の強化やドローなどで支え続けるカード。',
      },
      {
        kind: 'overflow',
        pill: '✦OF',
        label: 'オーバーフロー',
        description: '条件達成でコスト0＆ソウル必要条件無視で登場できる切り札！',
      },
    ],
    details: [
      'スペル（使い切り魔法）：火力除去やドローなどで戦況を一気に動かせる！',
      'フィールド（永続支援）：バトル場左側に残り続け、味方全体のパワーを底上げできる！',
      'OF（オーバーフロー）：指定条件を満たすと、コスト無視・ソウル無視で切り札をバトル場へ召喚可能！毎ターン「ソウルチャージ → 展開 → アタック」で勝利を目指そう！',
    ],
  },
];

export interface TutorialProgressSnapshot {
  currentStep: TutorialStepNumber;
  stepDef: TutorialStepDef;
  contextTip: string | null;
  hasSoulCharged: boolean;
  hasPlayedCard: boolean;
  hasAttacked: boolean;
  autoPassedTurn: boolean;
}

export interface ComputeTutorialProgressOptions {
  introCompleted?: boolean;
}

export function computeTutorialProgress(
  state: GameState | ClientGameState,
  viewerId: PlayerId,
  options?: ComputeTutorialProgressOptions
): TutorialProgressSnapshot {
  const me = state.players[viewerId];
  const isMyTurn = state.phase === 'main' && state.activePlayer === viewerId;
  const introCompleted =
    options?.introCompleted ?? (state.phase !== 'mulligan' || me.mulliganDone);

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

  const autoPassedTurn = state.logs.some((l) => l.text.includes('ターン自動終了'));

  const hasReadyAttacker =
    isMyTurn && me.battlefield.some((u) => canUnitAttack(state, viewerId, u));

  let currentStep: TutorialStepNumber;
  let contextTip: string | null = null;

  if (state.phase === 'gameover') {
    currentStep = 7;
    contextTip =
      state.winner === viewerId
        ? '🎉 お見事！チュートリアル実践バトルに勝利しました！報酬300コインを受け取ろう！'
        : '💡 もう一度挑戦して、ソウルチャージ→展開→アタックの流れを掴もう！';
  } else if (state.phase === 'mulligan' && !me.mulliganDone && !introCompleted) {
    currentStep = 1;
    contextTip = 'まずはカードの3つの数字とルールを確認してから「実戦チュートリアルへ進む」を押そう！';
  } else if (state.phase === 'mulligan') {
    currentStep = 2;
    contextTip = me.mulliganDone
      ? 'マリガン完了！指南役ルミナの準備を待っています…'
      : '最初はコスト1〜2の軽いカードや、ソウルに置きたい色のカードを残して「確定」を押そう！';
  } else if (!hasSoulCharged) {
    currentStep = 3;
    contextTip = isMyTurn
      ? '下の自分の手札から1枚クリック → 緑の「ソウルチャージ (+1ドロー)」を押してみよう！'
      : '相手のターン終了を待っています…';
  } else if (!hasPlayedCard) {
    currentStep = 4;
    contextTip = isMyTurn
      ? '光っている手札をクリック → 青の「プレイ」ボタンで召喚し、中央の共有エナジーゲージの動きを見てみよう！'
      : '相手のターン終了を待っています…';
  } else if (state.turnNumber <= 2 && !hasAttacked) {
    currentStep = 5;
    contextTip = isMyTurn
      ? 'エナジーが0以上残っています！右側の「ターン終了」を押すと相手にエナジー2を渡して交代します。'
      : '✨ コストを払ってエナジーが0を下回ったため、自動で相手にターンが渡りました！指南役ルミナの動きを見守ろう。';
  } else if (!hasAttacked) {
    currentStep = 6;
    contextTip = !isMyTurn
      ? 'もうすぐあなたのターン！次は味方ユニットでアタックしてみよう！'
      : hasReadyAttacker
      ? '緑枠で光る味方ユニットをクリック → 左上の相手ライフ枠（直接攻撃）またはタップ済み敵ユニットをクリック！'
      : '出したばかりのユニットは「召喚酔い」で次のターンから攻撃OK（「⚡速攻」は即攻撃可能）。ソウルチャージ＆展開を進めよう！';
  } else {
    currentStep = 7;
    contextTip = isMyTurn
      ? '毎ターン「ソウルチャージ → 展開 → アタック」で攻め切り、相手ライフ40を0にしよう！'
      : '指南役ルミナのターン中…次の自分のターンで一気に勝負を決めよう！';
  }

  return {
    currentStep,
    stepDef: TUTORIAL_STEPS[currentStep - 1],
    contextTip,
    hasSoulCharged,
    hasPlayedCard,
    hasAttacked,
    autoPassedTurn,
  };
}

export interface TutorialOverlayProps {
  state: GameState | ClientGameState;
  viewerId: PlayerId;
  onExitTutorial: () => void;
  onSkipTutorial?: () => void;
  introOpen?: boolean;
  onCloseIntro?: () => void;
  onOpenIntro?: () => void;
  initialCollapsed?: boolean;
  initialDetailExpanded?: boolean;
  initialStepView?: TutorialStepNumber;
  initialPrimerPage?: number;
}

const MiniEnergySeesawDiagram: React.FC = () => (
  <div className="tutorial-energy-diagram" aria-label="共有エナジー5-0-5の仕組み図">
    <div className="tutorial-energy-side is-me">
      <span className="tutorial-energy-side-label">自分側（余裕）</span>
      <span className="tutorial-energy-nums font-display">5 · 4 · 3 · 2 · 1</span>
    </div>
    <div className="tutorial-energy-zero font-display">0</div>
    <div className="tutorial-energy-side is-opp">
      <span className="tutorial-energy-nums font-display">1 · 2 · 3 · 4 · 5</span>
      <span className="tutorial-energy-side-label">相手側（0を越えるとターン交代！）</span>
    </div>
  </div>
);

const TutorialBadgeLegend: React.FC<{ badges: readonly TutorialBadgeSpec[] }> = ({ badges }) => (
  <div className="tutorial-badge-grid">
    {badges.map((badge, idx) => (
      <div key={`${badge.kind}-${idx}`} className="tutorial-badge-item">
        <span className={`tutorial-mini-pill kind-${badge.kind}`}>{badge.pill}</span>
        <div className="tutorial-badge-copy">
          <div className="tutorial-badge-label">{badge.label}</div>
          <div className="tutorial-badge-desc">{badge.description}</div>
        </div>
      </div>
    ))}
  </div>
);

export const TutorialOverlay: React.FC<TutorialOverlayProps> = ({
  state,
  viewerId,
  onExitTutorial,
  onSkipTutorial,
  introOpen,
  onCloseIntro,
  onOpenIntro,
  initialCollapsed = false,
  initialDetailExpanded = true,
  initialStepView,
  initialPrimerPage = 0,
}) => {
  const [internalIntroOpen, setInternalIntroOpen] = useState<boolean>(
    introOpen ?? (state.phase === 'mulligan' && !state.players[viewerId].mulliganDone)
  );
  const isIntroOpen = introOpen !== undefined ? introOpen : internalIntroOpen;

  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [detailExpanded, setDetailExpanded] = useState(initialDetailExpanded);
  const [primerPage, setPrimerPage] = useState<number>(
    Math.max(0, Math.min(TUTORIAL_PRIMER_PAGES.length - 1, initialPrimerPage))
  );
  const [manualStepView, setManualStepView] = useState<TutorialStepNumber | null>(
    initialStepView ?? null
  );

  const progress = computeTutorialProgress(state, viewerId, {
    introCompleted: !isIntroOpen,
  });

  // Automatically sync back to live step whenever the player advances to a new step
  useEffect(() => {
    setManualStepView(null);
  }, [progress.currentStep]);

  const closeIntro = () => {
    if (onCloseIntro) {
      onCloseIntro();
    } else {
      setInternalIntroOpen(false);
    }
  };

  const openIntro = () => {
    setPrimerPage(0);
    if (onOpenIntro) {
      onOpenIntro();
    } else {
      setInternalIntroOpen(true);
    }
  };

  const handleSkip = onSkipTutorial ?? onExitTutorial;

  const displayedStepNum: TutorialStepNumber = manualStepView ?? progress.currentStep;
  const displayedStepDef = TUTORIAL_STEPS[displayedStepNum - 1];
  const isViewingLiveStep = displayedStepNum === progress.currentStep;

  const handlePrevStep = () => {
    const prev = Math.max(1, displayedStepNum - 1) as TutorialStepNumber;
    setManualStepView(prev === progress.currentStep ? null : prev);
    setCollapsed(false);
    setDetailExpanded(true);
  };

  const handleNextStep = () => {
    const next = Math.min(TUTORIAL_STEPS.length, displayedStepNum + 1) as TutorialStepNumber;
    setManualStepView(next === progress.currentStep ? null : next);
    setCollapsed(false);
    setDetailExpanded(true);
  };

  const activePrimer = TUTORIAL_PRIMER_PAGES[primerPage] ?? TUTORIAL_PRIMER_PAGES[0];
  const isLastPrimerPage = primerPage >= TUTORIAL_PRIMER_PAGES.length - 1;

  return (
    <>
      {/* PART 1: OPENING WELCOME & VISUAL RULE PRIMER CARD */}
      {isIntroOpen && (
        <div
          className="modal-backdrop tutorial-welcome-backdrop"
          data-testid="tutorial-welcome-modal"
          role="dialog"
          aria-modal="true"
          aria-label="SOUL ENERGY TCG チュートリアルへようこそ！"
        >
          <div className="modal-card tutorial-welcome-card">
            <div className="tutorial-welcome-head">
              <div>
                <div className="tutorial-welcome-kicker font-display">
                  BEGINNER INTERACTIVE TUTORIAL
                </div>
                <h2 className="tutorial-welcome-title">
                  📖 SOUL ENERGY TCG チュートリアルへようこそ！
                </h2>
                <p className="tutorial-welcome-sub">
                  指南役ルミナとの優しい実戦バトルで、カードの読み方・ソウル・共有エナジー・アタックを楽しくマスターしよう！（クリアで300コイン報酬）
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm tutorial-skip-btn"
                data-testid="tutorial-welcome-skip-btn"
                onClick={handleSkip}
              >
                <LogOut size={13} /> チュートリアルをスキップしてホームへ
              </button>
            </div>

            {/* Primer slide tabs */}
            <div className="tutorial-primer-tabs" role="tablist" aria-label="基本ルールガイド">
              {TUTORIAL_PRIMER_PAGES.map((page) => (
                <button
                  key={page.index}
                  type="button"
                  role="tab"
                  aria-selected={primerPage === page.index}
                  className={`tutorial-primer-tab ${primerPage === page.index ? 'is-active' : ''}`}
                  onClick={() => setPrimerPage(page.index)}
                >
                  {page.tabLabel}
                </button>
              ))}
            </div>

            {/* Active visual primer body */}
            <div className="tutorial-primer-body" data-testid="tutorial-primer-body">
              <div className="tutorial-primer-page-title">{activePrimer.title}</div>
              <p className="tutorial-primer-lead">{activePrimer.lead}</p>

              {activePrimer.badges && <TutorialBadgeLegend badges={activePrimer.badges} />}
              {activePrimer.showEnergyDiagram && <MiniEnergySeesawDiagram />}

              <ul className="tutorial-detail-list">
                {activePrimer.bullets.map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>
            </div>

            {/* Quick 3-point summary always visible at a glance */}
            <div className="tutorial-quick-summary" aria-label="3大ルール要点">
              <div className="tutorial-quick-chip">
                <strong>💎 ソウル（永続）</strong>
                <span>1ターン1回チャージで＋1ドロー。消費されずに残り、色のソウル必要条件を満たす！</span>
              </div>
              <div className="tutorial-quick-chip">
                <strong>⚡ 共有エナジー（5-0-5）</strong>
                <span>コストを払って0を下回ると、その行動のあと自動で相手にターンが渡る！</span>
              </div>
              <div className="tutorial-quick-chip">
                <strong>⚔ パワー ＆ 勝利</strong>
                <span>ユニットのパワーで攻撃し、相手ライフ40を0にすれば勝利！（パワー0で破壊）</span>
              </div>
            </div>

            {/* Primer Footer Navigation */}
            <div className="tutorial-welcome-footer">
              <div className="tutorial-stepper-group">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={primerPage <= 0}
                  onClick={() => setPrimerPage((p) => Math.max(0, p - 1))}
                >
                  <ChevronLeft size={14} /> 前へ
                </button>
                <span className="tutorial-page-indicator font-display">
                  {primerPage + 1} / {TUTORIAL_PRIMER_PAGES.length}
                </span>
                {!isLastPrimerPage && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() =>
                      setPrimerPage((p) => Math.min(TUTORIAL_PRIMER_PAGES.length - 1, p + 1))
                    }
                  >
                    次へ <ChevronRight size={14} />
                  </button>
                )}
              </div>

              <div className="tutorial-welcome-actions">
                <button
                  type="button"
                  className="btn btn-primary tutorial-start-live-btn"
                  data-testid="tutorial-start-live-btn"
                  onClick={closeIntro}
                >
                  <Play size={15} fill="currentColor" />
                  {state.phase === 'mulligan'
                    ? '実戦チュートリアルを始める（マリガンへ）'
                    : '実戦バトルへ戻る'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PART 2: NON-BLOCKING INTERACTIVE TOP GUIDE BAR */}
      <div
        className={`tutorial-guide-bar ${collapsed ? 'is-collapsed' : ''}`}
        data-testid="tutorial-overlay"
        data-tutorial-step={progress.currentStep}
        data-viewing-step={displayedStepNum}
        role="region"
        aria-label="チュートリアルガイド"
      >
        <div className="tutorial-guide-top">
          <div className="tutorial-guide-left">
            <span className="tutorial-step-pill font-display">
              <BookOpen size={13} />
              STEP {displayedStepNum} / {TUTORIAL_STEPS.length}
            </span>
            <strong className="tutorial-step-title">{displayedStepDef.title}</strong>
            {!isViewingLiveStep && (
              <button
                type="button"
                className="tutorial-live-return-pill"
                onClick={() => setManualStepView(null)}
              >
                閲覧中 → 進行中 STEP {progress.currentStep} に戻る
              </button>
            )}
          </div>

          {/* Clickable 7-step progress dots + Prev/Next stepper */}
          <div className="tutorial-step-nav">
            <button
              type="button"
              className="btn btn-sm tutorial-nav-arrow"
              data-testid="tutorial-step-prev"
              disabled={displayedStepNum <= 1}
              onClick={handlePrevStep}
              title="前の解説を見る"
            >
              ◀ 前へ
            </button>
            <div className="tutorial-step-track" aria-label="チュートリアル進捗">
              {TUTORIAL_STEPS.map((item) => {
                const isDone = item.step < progress.currentStep || state.phase === 'gameover';
                const isCurrent = item.step === progress.currentStep && state.phase !== 'gameover';
                const isSelected = item.step === displayedStepNum;
                return (
                  <button
                    key={item.step}
                    type="button"
                    className={`tutorial-step-dot ${
                      isCurrent ? 'is-current' : isDone ? 'is-done' : ''
                    } ${isSelected ? 'is-viewing' : ''}`}
                    title={`${item.title}：${item.hint}`}
                    onClick={() => {
                      setManualStepView(item.step === progress.currentStep ? null : item.step);
                      setCollapsed(false);
                    }}
                  >
                    {isDone && !isSelected ? <Check size={10} /> : item.step}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="btn btn-sm tutorial-nav-arrow"
              data-testid="tutorial-step-next"
              disabled={displayedStepNum >= TUTORIAL_STEPS.length}
              onClick={handleNextStep}
              title="次の解説を見る"
            >
              次へ ▶
            </button>
          </div>

          <div className="tutorial-guide-controls">
            <button
              type="button"
              className="btn btn-sm tutorial-detail-toggle-btn"
              data-testid="tutorial-detail-toggle"
              onClick={() => {
                if (collapsed) {
                  setCollapsed(false);
                  setDetailExpanded(true);
                } else {
                  setDetailExpanded((v) => !v);
                }
              }}
            >
              {detailExpanded && !collapsed ? '📖 解説をたたむ' : '📖 解説を詳しく見る'}
            </button>
            <button
              type="button"
              className="btn btn-sm tutorial-primer-reopen-btn"
              onClick={openIntro}
              title="カードの見方・基本ルールまとめをもう一度見る"
            >
              ルールおさらい
            </button>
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
              className="btn btn-sm tutorial-skip-btn"
              data-testid="tutorial-skip-btn"
              onClick={handleSkip}
              title="チュートリアルをスキップしてホーム画面へ移動します"
            >
              <LogOut size={13} /> チュートリアルをスキップしてホームへ
            </button>
          </div>
        </div>

        {!collapsed && (
          <div className="tutorial-guide-body">
            <div className="tutorial-hint-bubble">
              <Sparkles size={15} color="#fde047" style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="tutorial-hint-content">
                <div className="tutorial-hint-main">{displayedStepDef.hint}</div>
                {isViewingLiveStep && progress.contextTip && (
                  <div className="tutorial-hint-sub">{progress.contextTip}</div>
                )}

                {detailExpanded && (
                  <div className="tutorial-detail-panel" data-testid="tutorial-detail-panel">
                    {displayedStepDef.badges && (
                      <TutorialBadgeLegend badges={displayedStepDef.badges} />
                    )}
                    {displayedStepDef.showEnergyDiagram && <MiniEnergySeesawDiagram />}
                    <ul className="tutorial-detail-list">
                      {displayedStepDef.details.map((line, idx) => (
                        <li key={idx}>{line}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
};
