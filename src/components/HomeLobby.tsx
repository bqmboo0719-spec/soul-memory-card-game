import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronRight,
  Circle,
  Coins,
  Crown,
  GraduationCap,
  Home,
  Layers,
  PackageOpen,
  RefreshCw,
  Sparkles,
  Swords,
  Ticket,
  Trophy,
  X,
} from 'lucide-react';
import { ALL_CARDS, CARD_MAP } from '../../shared/cards';
import { getRankTier } from '../../shared/rating';
import { BASE_COLORS, BaseColor, CardDef, COLOR_META, Rarity } from '../../shared/types';
import {
  getCollectionStats,
  getOwnedCount,
  getTotalPackTickets,
  MULTI_PACK_PRICE,
  PACK_PRICE,
  PlayerProfile,
} from '../store/collection';
import { OnboardingState } from '../store/onboarding';
import { PvpProfile } from '../store/pvpProfile';
import { SPIRAL_TOWER_FLOORS } from '../store/spiralTower';
import { CardView } from './CardView';

export const FAVORITE_CARD_STORAGE_KEY = 'soul_energy_favorite_card_v1';
export const DEFAULT_FAVORITE_CARD_ID = 'red_u05';

export const CLASS_TRUMP_CARD_IDS: readonly string[] = [
  'red_u05', // 剣豪スカーレット (ファイター)
  'blue_u12', // 星詠みの大賢者 (マジシャン)
  'green_u12', // 世界樹の創世獣ユグドラ (サモナー)
  'pink_u12', // 瞬姫カルメン (ダンサー)
  'white_u12', // 聖光の裁定天使セラフィム (プリースト)
  'black_u12', // 冥界皇帝ハデス (ウィザード)
];

const RARITY_SORT_RANK: Record<Rarity, number> = {
  UR: 3,
  SR: 2,
  R: 1,
  C: 0,
};

function getFavoriteCardStorage(): Storage | null {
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

export function resolveValidFavoriteCardId(rawCardId: unknown): string {
  if (typeof rawCardId === 'string') {
    const trimmed = rawCardId.trim();
    if (trimmed && CARD_MAP[trimmed]) {
      return trimmed;
    }
  }
  return CARD_MAP[DEFAULT_FAVORITE_CARD_ID] ? DEFAULT_FAVORITE_CARD_ID : ALL_CARDS[0].id;
}

export function loadFavoriteCardId(
  storage: Storage | null = getFavoriteCardStorage()
): string {
  if (!storage) return resolveValidFavoriteCardId(DEFAULT_FAVORITE_CARD_ID);
  try {
    const raw = storage.getItem(FAVORITE_CARD_STORAGE_KEY);
    if (!raw) return resolveValidFavoriteCardId(DEFAULT_FAVORITE_CARD_ID);
    const trimmed = raw.trim();
    if (CARD_MAP[trimmed]) return trimmed;
    // Handle JSON-encoded string defensively if ever written that way
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      try {
        const parsed = JSON.parse(trimmed);
        return resolveValidFavoriteCardId(parsed);
      } catch {
        return resolveValidFavoriteCardId(DEFAULT_FAVORITE_CARD_ID);
      }
    }
    return resolveValidFavoriteCardId(DEFAULT_FAVORITE_CARD_ID);
  } catch {
    return resolveValidFavoriteCardId(DEFAULT_FAVORITE_CARD_ID);
  }
}

export function saveFavoriteCardId(
  cardId: string,
  storage: Storage | null = getFavoriteCardStorage()
): string {
  const validId = resolveValidFavoriteCardId(cardId);
  if (!storage) return validId;
  try {
    storage.setItem(FAVORITE_CARD_STORAGE_KEY, validId);
  } catch {
    // Ignore storage quota / security errors
  }
  return validId;
}

export function getSelectableFavoriteCards(profile: PlayerProfile): {
  trumpCards: CardDef[];
  ownedCards: CardDef[];
} {
  const trumpSet = new Set<string>(CLASS_TRUMP_CARD_IDS);
  const trumpCards = CLASS_TRUMP_CARD_IDS.map((id) => CARD_MAP[id]).filter(Boolean);
  const ownedCards = ALL_CARDS.filter(
    (card) => getOwnedCount(profile, card.id) > 0 && !trumpSet.has(card.id)
  ).sort(
    (a, b) =>
      RARITY_SORT_RANK[b.rarity] - RARITY_SORT_RANK[a.rarity] ||
      b.cost - a.cost ||
      a.name.localeCompare(b.name, 'ja')
  );
  return { trumpCards, ownedCards };
}

interface AceMote {
  id: string;
  left: string;
  top: string;
  size: number;
  delay: string;
  duration: string;
}

const ACE_MOTES: readonly AceMote[] = [
  { id: 'm1', left: '14%', top: '78%', size: 6, delay: '0s', duration: '8.5s' },
  { id: 'm2', left: '26%', top: '34%', size: 8, delay: '-2.2s', duration: '10.2s' },
  { id: 'm3', left: '72%', top: '26%', size: 7, delay: '-4.1s', duration: '9.4s' },
  { id: 'm4', left: '84%', top: '68%', size: 9, delay: '-1.5s', duration: '11s' },
  { id: 'm5', left: '44%', top: '86%', size: 5, delay: '-5.8s', duration: '8.8s' },
  { id: 'm6', left: '62%', top: '74%', size: 6, delay: '-3.3s', duration: '9.9s' },
  { id: 'm7', left: '19%', top: '56%', size: 5, delay: '-6.4s', duration: '10.8s' },
  { id: 'm8', left: '78%', top: '44%', size: 6, delay: '-2.9s', duration: '9.2s' },
];

export interface HomeLobbyProps {
  profile: PlayerProfile;
  pvpProfile: PvpProfile;
  onboarding: OnboardingState;
  welcomeGiftClaimed: boolean;
  favoriteCardId: string;
  onChangeFavoriteCard: (cardId: string) => void;
  onNavigate: (mode: 'cpu' | 'tower' | 'pvp' | 'deck' | 'shop' | 'rules') => void;
  onStartTutorial: () => void;
  onOpenGiftBox: () => void;
  onDismissBeginnerGuide: () => void;
  onReturnToTitle: () => void;
  initialPickerOpen?: boolean;
}

export const HomeLobby: React.FC<HomeLobbyProps> = ({
  profile,
  pvpProfile,
  onboarding,
  welcomeGiftClaimed,
  favoriteCardId,
  onChangeFavoriteCard,
  onNavigate,
  onStartTutorial,
  onOpenGiftBox,
  onDismissBeginnerGuide,
  onReturnToTitle,
  initialPickerOpen = false,
}) => {
  const [pickerOpen, setPickerOpen] = useState(initialPickerOpen);
  const [pickerColorFilter, setPickerColorFilter] = useState<BaseColor | 'all'>('all');

  const resolvedFavoriteId = resolveValidFavoriteCardId(favoriteCardId);
  const favoriteCard = CARD_MAP[resolvedFavoriteId] ?? CARD_MAP[DEFAULT_FAVORITE_CARD_ID];
  const aceMeta = COLOR_META[favoriteCard.color];

  const stats = getCollectionStats(profile);
  const totalPackTickets = getTotalPackTickets(profile);
  const rankTier = getRankTier(pvpProfile.rating);

  const activeDeck =
    profile.decks.find((d) => d.id === profile.activeDeckId) ?? profile.decks[0] ?? null;
  const activeDeckCount = activeDeck?.cards.length ?? 0;
  const isActiveDeckReady = activeDeckCount === 40;

  const onboardingStepsDoneCount =
    (welcomeGiftClaimed ? 1 : 0) +
    (onboarding.openedTenPack ? 1 : 0) +
    (onboarding.tutorialCompleted ? 1 : 0);
  const showBeginnerGuide = !onboarding.guideDismissed && onboardingStepsDoneCount < 3;

  const selectable = useMemo(() => getSelectableFavoriteCards(profile), [profile]);
  const filteredTrumps = useMemo(
    () =>
      pickerColorFilter === 'all'
        ? selectable.trumpCards
        : selectable.trumpCards.filter((c) => c.color === pickerColorFilter),
    [selectable.trumpCards, pickerColorFilter]
  );
  const filteredOwned = useMemo(
    () =>
      pickerColorFilter === 'all'
        ? selectable.ownedCards
        : selectable.ownedCards.filter((c) => c.color === pickerColorFilter),
    [selectable.ownedCards, pickerColorFilter]
  );

  const handleSelectFavorite = (cardId: string) => {
    onChangeFavoriteCard(cardId);
    setPickerOpen(false);
  };

  const lobbyThemeStyle = {
    '--ace-hex': aceMeta.hex,
    '--ace-glow': aceMeta.glow,
  } as React.CSSProperties;

  return (
    <main
      className="home-lobby"
      data-testid="home-lobby"
      style={lobbyThemeStyle}
      aria-label="SOUL ENERGY ホームロビー"
    >
      {/* Dynamic Class-Tinted Ambient Backdrop */}
      <div className="home-lobby-ambient" aria-hidden="true" />

      {/* Main Split DCG Lobby Stage */}
      <div className="home-lobby-stage">
        {/* LEFT COLUMN (~54%): FAVORITE ACE SHOWCASE */}
        <section
          className="home-ace-stage"
          data-testid="favorite-ace-showcase"
          aria-label="お気に入り切り札ショーケース"
        >
          <div className="home-ace-spotlight" aria-hidden="true" />
          <div className="home-ace-ring" aria-hidden="true" />
          <div className="home-ace-ring is-inner" aria-hidden="true" />

          {/* Floating Energy Motes (respects reducedMotion) */}
          <div className="home-ace-motes" aria-hidden="true">
            {ACE_MOTES.map((m) => (
              <span
                key={m.id}
                className="home-ace-mote"
                style={{
                  left: m.left,
                  top: m.top,
                  width: m.size,
                  height: m.size,
                  backgroundColor: aceMeta.hex,
                  boxShadow: `0 0 ${m.size * 2.4}px ${aceMeta.glow}, 0 0 ${m.size}px rgba(255,255,255,0.6)`,
                  animationDelay: m.delay,
                  animationDuration: m.duration,
                }}
              />
            ))}
          </div>

          {/* Top Bar Inside Ace Stage: Class Crest + Compact Floating Beginner Guide */}
          <div className="home-ace-top-strip">
            <div className="home-ace-class-chip">
              <span
                className="home-ace-class-dot"
                style={{ backgroundColor: aceMeta.hex, boxShadow: `0 0 10px ${aceMeta.glow}` }}
              />
              <span className="font-display home-ace-class-en">
                {favoriteCard.cardClass} · {aceMeta.label}
              </span>
              <span className={`rarity-badge rarity-${favoriteCard.rarity}`}>
                {favoriteCard.rarity}
              </span>
            </div>

            <div className="home-ace-pool-tag font-display">
              ALL {ALL_CARDS.length} CARDS · 6 CLASSES
            </div>
          </div>

          {/* Compact Beginner 3-Step Onboarding Pill Card (ONLY when incomplete & not dismissed) */}
          {showBeginnerGuide && (
            <aside
              className="home-onboarding-floating"
              data-testid="beginner-guide-card"
              aria-label="はじめてのSOUL ENERGY ガイド"
            >
              <div className="home-onboarding-head">
                <div className="home-onboarding-title-wrap">
                  <span className="onboarding-guide-badge">🔰 初心者ガイド</span>
                  <span className="home-onboarding-title">はじめてのSOUL ENERGY ガイド</span>
                  <span className="onboarding-progress-pill font-display">
                    {onboardingStepsDoneCount} / 3
                  </span>
                </div>
                <button
                  type="button"
                  className="home-onboarding-dismiss"
                  onClick={onDismissBeginnerGuide}
                  title="初心者ガイドを非表示にする"
                  aria-label="初心者ガイドを非表示にする"
                >
                  <X size={13} />
                </button>
              </div>

              <div className="home-onboarding-steps">
                <button
                  type="button"
                  className={`home-onboarding-chip ${welcomeGiftClaimed ? 'is-done' : ''}`}
                  onClick={onOpenGiftBox}
                >
                  {welcomeGiftClaimed ? (
                    <CheckCircle2 size={14} color="#34d399" />
                  ) : (
                    <Circle size={14} color="#fbbf24" />
                  )}
                  <span className="home-onboarding-chip-label">
                    🎁 プレゼントボックスで基本パック30連を受け取る
                  </span>
                  <ChevronRight size={13} className="home-onboarding-chip-arrow" />
                </button>

                <button
                  type="button"
                  className={`home-onboarding-chip ${onboarding.openedTenPack ? 'is-done' : ''}`}
                  onClick={() => onNavigate('shop')}
                >
                  {onboarding.openedTenPack ? (
                    <CheckCircle2 size={14} color="#34d399" />
                  ) : (
                    <Circle size={14} color="#38bdf8" />
                  )}
                  <span className="home-onboarding-chip-label">
                    ✨ パックショップで10連開封を体験する
                  </span>
                  <ChevronRight size={13} className="home-onboarding-chip-arrow" />
                </button>

                <button
                  type="button"
                  className={`home-onboarding-chip ${onboarding.tutorialCompleted ? 'is-done' : ''}`}
                  onClick={onStartTutorial}
                >
                  {onboarding.tutorialCompleted ? (
                    <CheckCircle2 size={14} color="#34d399" />
                  ) : (
                    <Circle size={14} color="#a855f7" />
                  )}
                  <span className="home-onboarding-chip-label">
                    📖 チュートリアルバトルをクリアする
                  </span>
                  <ChevronRight size={13} className="home-onboarding-chip-arrow" />
                </button>
              </div>
            </aside>
          )}

          {/* Centerpiece Oversized Favorite Ace Card */}
          <div className="home-ace-pedestal-wrap">
            <div className="home-ace-card-stage" data-testid="favorite-ace-card-frame">
              <div className="home-ace-card-glow" aria-hidden="true" />
              <div className="home-ace-card-float">
                <div className="home-ace-card-scale">
                  <CardView
                    card={favoriteCard}
                    onClick={() => setPickerOpen(true)}
                  />
                </div>
              </div>
              <div className="home-ace-pedestal-base" aria-hidden="true" />
            </div>
          </div>

          {/* Bottom-Left Caption Overlay + Change Ace Button */}
          <div className="home-ace-caption">
            <div className="home-ace-caption-copy">
              <div className="home-ace-kicker font-display">
                <Sparkles size={12} />
                <span>FAVORITE ACE</span>
              </div>
              <h1 className="home-ace-name" data-testid="favorite-ace-name">
                {favoriteCard.name}
              </h1>
              <p className="home-ace-flavor" data-testid="favorite-ace-flavor">
                {favoriteCard.flavor
                  ? `「${favoriteCard.flavor}」`
                  : favoriteCard.text}
              </p>
            </div>

            <button
              type="button"
              className="home-ace-change-btn"
              data-testid="change-favorite-card-btn"
              onClick={() => setPickerOpen(true)}
            >
              <RefreshCw size={14} />
              <span>推しカード変更</span>
            </button>
          </div>
        </section>

        {/* RIGHT COLUMN (~46%): BOLD CLICKABLE GAME MODE PANELS */}
        <section className="home-mode-column" aria-label="ゲームモード選択">
          {/* 1. Hero Primary Battle Panels (Online PvP + CPU Arena) */}
          <div className="home-battle-stack">
            <button
              type="button"
              className="home-panel home-panel-pvp"
              data-testid="home-pvp-panel"
              onClick={() => onNavigate('pvp')}
            >
              <span className="home-panel-sheen" aria-hidden="true" />
              <div className="home-panel-pvp-top">
                <span className="home-panel-kicker font-display">
                  <Swords size={13} /> BATTLE // ONLINE 1VS1
                </span>
                <span
                  className="home-rank-chip"
                  style={{
                    background: rankTier.badgeBg,
                    borderColor: rankTier.borderColor,
                    color: rankTier.color,
                  }}
                >
                  <span>{rankTier.emblem}</span>
                  <span>{rankTier.name}</span>
                  <strong className="font-display">{pvpProfile.rating}</strong>
                </span>
              </div>
              <div className="home-panel-pvp-body">
                <div>
                  <div className="home-panel-pvp-title">⚔️ オンライン対戦</div>
                  <div className="home-panel-pvp-sub">
                    レート戦・通常戦・合言葉マッチで全国のプレイヤーと激突！
                  </div>
                </div>
                <span className="home-panel-go-circle" aria-hidden="true">
                  <ChevronRight size={22} />
                </span>
              </div>
            </button>

            <button
              type="button"
              className="home-panel home-panel-cpu"
              data-testid="home-cpu-panel"
              onClick={() => onNavigate('cpu')}
            >
              <div className="home-panel-icon-badge is-cpu" aria-hidden="true">
                <Bot size={22} />
              </div>
              <div className="home-panel-body-grow">
                <div className="home-panel-row-title">
                  <span>🤖 CPUアリーナ（6色練習・コイン稼ぎ）</span>
                </div>
                <div className="home-panel-sub">
                  6クラスのAI相手にいつでもデッキ試運転＆勝利コイン獲得
                </div>
              </div>
              <ChevronRight size={19} className="home-panel-arrow" />
            </button>
          </div>

          {/* 2. Featured Event Banner: Spiral Tower */}
          <button
            type="button"
            className={`home-panel home-panel-tower ${
              profile.spiralTowerRun ? 'is-in-progress' : ''
            }`}
            data-testid="home-tower-panel"
            onClick={() => onNavigate('tower')}
          >
            <div className="home-panel-tower-head">
              <span className="home-tower-kicker font-display">
                <Crown size={13} /> FEATURED EVENT · {SPIRAL_TOWER_FLOORS}-WIN GAUNTLET
              </span>
              {profile.spiralTowerRun ? (
                <span className="home-tower-live-badge" data-testid="home-tower-live-badge">
                  現在 {profile.spiralTowerRun.wins}勝 / 進行中！
                </span>
              ) : profile.spiralTowerClears > 0 ? (
                <span className="home-tower-record-badge">
                  👑 制覇 {profile.spiralTowerClears}回
                </span>
              ) : (
                <span className="home-tower-reward-badge">最大 1200🪙＋4パック</span>
              )}
            </div>

            <div className="home-panel-tower-main">
              <div>
                <div className="home-panel-tower-title">
                  🗼 螺旋の塔（5連戦イベント）
                </div>
                <div className="home-panel-sub">
                  {profile.spiralTowerRun
                    ? `第${profile.spiralTowerRun.wins + 1}層へ挑戦中（使用デッキ: ${profile.spiralTowerRun.deckName}）`
                    : '本気6色NPC連戦・5連勝で1200コイン＋4パック'}
                </div>
              </div>
              <ChevronRight size={20} className="home-panel-arrow" />
            </div>
          </button>

          {/* 3. 2-Column Utility Tiles: Deck Builder & Pack Shop */}
          <div className="home-utility-grid">
            <button
              type="button"
              className="home-panel home-tile home-tile-deck"
              data-testid="home-deck-panel"
              onClick={() => onNavigate('deck')}
            >
              <div className="home-tile-head">
                <span className="home-tile-icon is-deck">
                  <Layers size={18} />
                </span>
                <span
                  className={`home-deck-count-pill font-display ${
                    isActiveDeckReady ? 'is-valid' : 'is-incomplete'
                  }`}
                >
                  {activeDeckCount}/40
                </span>
              </div>
              <div className="home-tile-title">🃏 デッキ編成</div>
              <div className="home-tile-meta" title={activeDeck?.name ?? 'デッキ未選択'}>
                {activeDeck?.name ?? 'マイデッキ'}
              </div>
              <div className="home-tile-footer">
                <span>6色自由混色・編集へ</span>
                <ChevronRight size={15} />
              </div>
            </button>

            <button
              type="button"
              className={`home-panel home-tile home-tile-shop ${
                totalPackTickets > 0 ? 'has-tickets' : ''
              }`}
              data-testid="home-shop-panel"
              onClick={() => onNavigate('shop')}
            >
              <div className="home-tile-head">
                <span className="home-tile-icon is-shop">
                  <PackageOpen size={18} />
                </span>
                {totalPackTickets > 0 ? (
                  <span
                    className="home-ticket-highlight-pill"
                    data-testid="home-shop-ticket-badge"
                  >
                    <Ticket size={12} /> 🎟️ 無料チケット {totalPackTickets}枚！
                  </span>
                ) : (
                  <span className="home-coin-mini-pill">
                    <Coins size={12} /> {profile.coins}
                  </span>
                )}
              </div>
              <div className="home-tile-title">✨ パックショップ</div>
              <div className="home-tile-meta">
                {totalPackTickets > 0
                  ? `無料チケットで今すぐパック開封！（所持 ${profile.coins}コイン）`
                  : `${PACK_PRICE}コイン / 10連${MULTI_PACK_PRICE}コイン`}
              </div>
              <div className="home-tile-footer">
                <span>{totalPackTickets > 0 ? 'チケットを使う' : 'パックを開封する'}</span>
                <ChevronRight size={15} />
              </div>
            </button>
          </div>
        </section>
      </div>

      {/* SLEEK BOTTOM LOBBY DOCK */}
      <footer className="home-lobby-dock" data-testid="home-lobby-dock">
        <div className="home-dock-stats" aria-label="プレイヤー戦績とコレクション状況">
          <span className="home-dock-stat" data-testid="home-dock-collection">
            <Layers size={13} color="#38bdf8" />
            <span>
              図鑑 <strong>{stats.uniqueOwned}</strong> / {stats.totalCards}
            </span>
          </span>
          <span className="home-dock-sep" aria-hidden="true">
            ·
          </span>
          <span className="home-dock-stat" data-testid="home-dock-record">
            <Trophy size={13} color="#fbbf24" />
            <span>
              <strong>{profile.wins}勝</strong> {profile.losses}敗
            </span>
          </span>
          <span className="home-dock-sep" aria-hidden="true">
            ·
          </span>
          <span className="home-dock-stat" data-testid="home-dock-rating">
            <span>{rankTier.emblem}</span>
            <span>
              現在レート <strong className="font-display">{pvpProfile.rating}</strong>
            </span>
          </span>
        </div>

        <div className="home-dock-links">
          <button
            type="button"
            className="home-dock-btn is-tutorial"
            data-testid="home-tutorial-btn"
            onClick={onStartTutorial}
          >
            <GraduationCap size={14} />
            <span>📖 チュートリアル</span>
            {onboarding.tutorialCompleted && (
              <span className="btn-mini-done">クリア済</span>
            )}
          </button>

          <button
            type="button"
            className="home-dock-btn"
            data-testid="home-rules-btn"
            onClick={() => onNavigate('rules')}
          >
            <BookOpen size={14} />
            <span>📘 ルール・6大クラス解説</span>
          </button>

          <button
            type="button"
            className="home-dock-btn"
            data-testid="home-title-btn"
            onClick={onReturnToTitle}
          >
            <Home size={14} />
            <span>🏠 タイトルへ</span>
          </button>
        </div>
      </footer>

      {/* LIGHTWEIGHT FAVORITE ACE PICKER MODAL */}
      {pickerOpen && (
        <div
          className="modal-backdrop home-picker-backdrop"
          data-testid="favorite-picker-modal"
          role="dialog"
          aria-modal="true"
          aria-label="推しカード（お気に入り切り札）を選択"
          onClick={() => setPickerOpen(false)}
        >
          <div
            className="modal-card home-picker-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="home-picker-header">
              <div>
                <div className="home-ace-kicker font-display">
                  <Sparkles size={12} /> FAVORITE ACE SELECTOR
                </div>
                <h2 className="home-picker-title">推しカードを変更</h2>
                <p className="home-picker-desc">
                  6大クラスの切り札UR、または所持中のカードからホームロビーの主役を選べます。
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setPickerOpen(false)}
                aria-label="閉じる"
              >
                <X size={15} /> 閉じる
              </button>
            </div>

            <div className="home-picker-filters" role="tablist" aria-label="クラス色で絞り込み">
              <button
                type="button"
                className={`home-picker-filter-btn ${
                  pickerColorFilter === 'all' ? 'active' : ''
                }`}
                onClick={() => setPickerColorFilter('all')}
              >
                すべて
              </button>
              {BASE_COLORS.map((col) => {
                const meta = COLOR_META[col];
                return (
                  <button
                    key={col}
                    type="button"
                    className={`home-picker-filter-btn ${
                      pickerColorFilter === col ? 'active' : ''
                    }`}
                    onClick={() => setPickerColorFilter(col)}
                  >
                    <span
                      className="home-picker-dot"
                      style={{ backgroundColor: meta.hex }}
                    />
                    {meta.className}
                  </button>
                );
              })}
            </div>

            <div className="home-picker-body">
              {filteredTrumps.length > 0 && (
                <div className="home-picker-section">
                  <h3 className="home-picker-section-title">
                    👑 6大クラス切り札 UR（いつでも選択可能）
                  </h3>
                  <div className="home-picker-grid">
                    {filteredTrumps.map((card) => {
                      const isCurrent = card.id === resolvedFavoriteId;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          className={`home-picker-item ${isCurrent ? 'is-selected' : ''}`}
                          data-testid={`favorite-option-${card.id}`}
                          onClick={() => handleSelectFavorite(card.id)}
                        >
                          {isCurrent && (
                            <span className="home-picker-selected-tag">★ 設定中</span>
                          )}
                          <CardView card={card} size="compact" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {filteredOwned.length > 0 && (
                <div className="home-picker-section">
                  <h3 className="home-picker-section-title">
                    🃏 所持中のカード（{filteredOwned.length}種）
                  </h3>
                  <div className="home-picker-grid">
                    {filteredOwned.map((card) => {
                      const isCurrent = card.id === resolvedFavoriteId;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          className={`home-picker-item ${isCurrent ? 'is-selected' : ''}`}
                          data-testid={`favorite-option-${card.id}`}
                          onClick={() => handleSelectFavorite(card.id)}
                        >
                          {isCurrent && (
                            <span className="home-picker-selected-tag">★ 設定中</span>
                          )}
                          <CardView card={card} size="compact" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
