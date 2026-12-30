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
  Lock,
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
import { BASE_COLORS, BaseColor, CardDef, Color, COLOR_META, Rarity } from '../../shared/types';
import {
  getCollectionStats,
  getTotalPackTickets,
  MULTI_PACK_PRICE,
  PACK_PRICE,
  PlayerProfile,
} from '../store/collection';
import { OnboardingState } from '../store/onboarding';
import { PvpProfile } from '../store/pvpProfile';
import { getSpiralTowerReward, SPIRAL_TOWER_FLOORS } from '../store/spiralTower';
import { useCardInspectGestures } from './CardInspectorContext';
import { CardView } from './CardView';

export const FAVORITE_CARD_STORAGE_KEY = 'soul_energy_favorite_card_v1';
export const DEFAULT_FAVORITE_CARD_ID = 'red_u05';

export const CLASS_TRUMP_CARD_IDS: readonly string[] = [
  'red_u05', // 剣豪・武蔵 (ファイター)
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

const COLOR_SORT_RANK: Record<Color, number> = {
  red: 0,
  blue: 1,
  green: 2,
  pink: 3,
  white: 4,
  black: 5,
  rainbow: 6,
};

const TRUMP_INDEX_MAP: ReadonlyMap<string, number> = new Map(
  CLASS_TRUMP_CARD_IDS.map((id, idx) => [id, idx])
);

const EMPTY_ACE_THEME = {
  hex: '#38bdf8',
  glow: 'rgba(56, 189, 248, 0.5)',
  label: 'SOUL ENERGY',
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

export function getEffectiveOwnedCollection(profile: PlayerProfile): Record<string, number> {
  if (!profile.unlockAllTestMode) {
    return profile.ownedCards;
  }
  const allOwned: Record<string, number> = {};
  for (const card of ALL_CARDS) {
    allOwned[card.id] = Math.max(4, profile.ownedCards[card.id] ?? 0);
  }
  return allOwned;
}

export function isCardOwned(
  cardId: string | null | undefined,
  collection: Record<string, number>
): boolean {
  if (typeof cardId !== 'string') return false;
  const trimmed = cardId.trim();
  if (!trimmed || !CARD_MAP[trimmed]) return false;
  const count = collection[trimmed];
  return typeof count === 'number' && Number.isFinite(count) && count > 0;
}

function compareFavoriteFallbackPriority(a: CardDef, b: CardDef): number {
  const rarityDiff = RARITY_SORT_RANK[b.rarity] - RARITY_SORT_RANK[a.rarity];
  if (rarityDiff !== 0) return rarityDiff;

  const aTrumpIdx = TRUMP_INDEX_MAP.get(a.id);
  const bTrumpIdx = TRUMP_INDEX_MAP.get(b.id);
  if (aTrumpIdx !== undefined && bTrumpIdx !== undefined) {
    return aTrumpIdx - bTrumpIdx;
  }
  if (aTrumpIdx !== undefined) return -1;
  if (bTrumpIdx !== undefined) return 1;

  const costDiff = b.cost - a.cost;
  if (costDiff !== 0) return costDiff;

  const powerDiff = (b.power ?? -1) - (a.power ?? -1);
  if (powerDiff !== 0) return powerDiff;

  const colorDiff = COLOR_SORT_RANK[a.color] - COLOR_SORT_RANK[b.color];
  if (colorDiff !== 0) return colorDiff;

  return a.id.localeCompare(b.id);
}

function comparePickerCards(a: CardDef, b: CardDef): number {
  const rarityDiff = RARITY_SORT_RANK[b.rarity] - RARITY_SORT_RANK[a.rarity];
  if (rarityDiff !== 0) return rarityDiff;

  const colorDiff = COLOR_SORT_RANK[a.color] - COLOR_SORT_RANK[b.color];
  if (colorDiff !== 0) return colorDiff;

  const costDiff = b.cost - a.cost;
  if (costDiff !== 0) return costDiff;

  const powerDiff = (b.power ?? -1) - (a.power ?? -1);
  if (powerDiff !== 0) return powerDiff;

  return a.id.localeCompare(b.id);
}

/**
 * Resolves the active HomeLobby Favorite Card strictly to an owned card.
 * - Returns `favoriteCardId` if it exists in CARD_MAP and `(collection[id] ?? 0) > 0`.
 * - Otherwise selects the best owned card (UR > SR > R > C, iconic trump, cost, power, deterministic ID).
 * - Returns `null` if the player owns 0 valid cards.
 */
export function resolveOwnedFavoriteCardId(
  favoriteCardId: string | null | undefined,
  collection: Record<string, number>
): string | null {
  if (isCardOwned(favoriteCardId, collection)) {
    return favoriteCardId!.trim();
  }
  const ownedPool = ALL_CARDS.filter((card) => isCardOwned(card.id, collection));
  if (ownedPool.length === 0) return null;
  ownedPool.sort(compareFavoriteFallbackPriority);
  return ownedPool[0].id;
}

export function loadFavoriteCardId(
  collection: Record<string, number>,
  storage: Storage | null = getFavoriteCardStorage()
): string | null {
  let storedId: string | null = null;
  if (storage) {
    try {
      const raw = storage.getItem(FAVORITE_CARD_STORAGE_KEY);
      if (raw) {
        const trimmed = raw.trim();
        if (CARD_MAP[trimmed]) {
          storedId = trimmed;
        } else if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
          try {
            const parsed = JSON.parse(trimmed);
            if (typeof parsed === 'string' && CARD_MAP[parsed.trim()]) {
              storedId = parsed.trim();
            }
          } catch {
            // Ignore malformed JSON string
          }
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return resolveOwnedFavoriteCardId(storedId, collection);
}

/**
 * Persists a Favorite Card ID ONLY when it is currently owned in `collection`.
 * Unowned or invalid IDs are rejected (never written to storage) and return `null`.
 */
export function saveFavoriteCardId(
  cardId: string,
  collection: Record<string, number>,
  storage: Storage | null = getFavoriteCardStorage()
): string | null {
  if (!isCardOwned(cardId, collection)) {
    return null;
  }
  const validId = cardId.trim();
  if (storage) {
    try {
      storage.setItem(FAVORITE_CARD_STORAGE_KEY, validId);
    } catch {
      // Ignore storage quota / security errors
    }
  }
  return validId;
}

export function getSelectableFavoriteCards(profile: PlayerProfile): {
  ownedCards: CardDef[];
  unownedCards: CardDef[];
} {
  const collection = getEffectiveOwnedCollection(profile);
  const ownedCards: CardDef[] = [];
  const unownedCards: CardDef[] = [];
  for (const card of ALL_CARDS) {
    if (isCardOwned(card.id, collection)) {
      ownedCards.push(card);
    } else {
      unownedCards.push(card);
    }
  }
  ownedCards.sort(comparePickerCards);
  unownedCards.sort(comparePickerCards);
  return { ownedCards, unownedCards };
}

interface AceMote {
  id: string;
  left: string;
  top: string;
  size: number;
  delay: string;
  duration: string;
  ultraOnly?: boolean;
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
  // Extra luminous sparks rendered in Ultra quality
  { id: 'm9', left: '34%', top: '22%', size: 4, delay: '-1.1s', duration: '7.4s', ultraOnly: true },
  { id: 'm10', left: '66%', top: '58%', size: 5, delay: '-3.7s', duration: '8.2s', ultraOnly: true },
  { id: 'm11', left: '28%', top: '72%', size: 4, delay: '-4.9s', duration: '7.9s', ultraOnly: true },
  { id: 'm12', left: '88%', top: '32%', size: 5, delay: '-2.4s', duration: '9.1s', ultraOnly: true },
  { id: 'm13', left: '52%', top: '18%', size: 4, delay: '-5.2s', duration: '8.6s', ultraOnly: true },
  { id: 'm14', left: '11%', top: '40%', size: 5, delay: '-0.7s', duration: '7.7s', ultraOnly: true },
];

export type FavoritePickerOwnershipFilter = 'owned' | 'all';

interface LockedFavoriteOptionProps {
  card: CardDef;
}

const LockedFavoriteOption: React.FC<LockedFavoriteOptionProps> = ({ card }) => {
  const inspectGestures = useCardInspectGestures({
    getRequest: (fromLongPress) => ({
      card,
      ownedCount: 0,
      contextBadge: { label: '未所持（ロック中）', tone: 'neutral' },
      fromLongPress,
    }),
  });

  return (
    <div
      className="home-picker-locked-wrap long-pressable"
      data-inspectable="true"
      title="未所持のため選択できません（長押し・右クリックでカード効果を確認できます）"
      onPointerDown={inspectGestures.onPointerDown}
      onPointerMove={inspectGestures.onPointerMove}
      onPointerUp={inspectGestures.onPointerUp}
      onPointerCancel={inspectGestures.onPointerCancel}
      onPointerLeave={inspectGestures.onPointerLeave}
      onContextMenu={inspectGestures.onContextMenu}
    >
      <button
        type="button"
        disabled
        aria-disabled="true"
        className="home-picker-item is-locked"
        data-testid={`favorite-option-${card.id}`}
        data-owned="false"
        title="未所持のため選択できません（パック開封で入手できます）"
        aria-label={`${card.name}（未所持のため選択不可）`}
      >
        <span className="home-picker-locked-tag">
          <Lock size={10} /> 未所持
        </span>
        <CardView card={card} size="compact" dimmed disableInspector />
      </button>
    </div>
  );
};

export interface HomeLobbyProps {
  profile: PlayerProfile;
  pvpProfile: PvpProfile;
  onboarding: OnboardingState;
  welcomeGiftClaimed: boolean;
  favoriteCardId: string | null;
  onChangeFavoriteCard: (cardId: string) => void;
  onNavigate: (mode: 'cpu' | 'tower' | 'pvp' | 'deck' | 'shop' | 'rules') => void;
  onStartTutorial: () => void;
  onOpenGiftBox: () => void;
  onDismissBeginnerGuide: () => void;
  onReturnToTitle: () => void;
  initialPickerOpen?: boolean;
  initialPickerOwnershipFilter?: FavoritePickerOwnershipFilter;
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
  initialPickerOwnershipFilter = 'owned',
}) => {
  const [pickerOpen, setPickerOpen] = useState(initialPickerOpen);
  const [pickerColorFilter, setPickerColorFilter] = useState<BaseColor | 'all'>('all');
  const [pickerOwnershipFilter, setPickerOwnershipFilter] = useState<FavoritePickerOwnershipFilter>(
    initialPickerOwnershipFilter
  );

  const effectiveCollection = useMemo(() => getEffectiveOwnedCollection(profile), [profile]);
  const resolvedFavoriteId = useMemo(
    () => resolveOwnedFavoriteCardId(favoriteCardId, effectiveCollection),
    [favoriteCardId, effectiveCollection]
  );
  const favoriteCard = resolvedFavoriteId ? CARD_MAP[resolvedFavoriteId] ?? null : null;
  const aceMeta = favoriteCard ? COLOR_META[favoriteCard.color] : EMPTY_ACE_THEME;

  const stats = getCollectionStats(profile);
  const totalPackTickets = getTotalPackTickets(profile);
  const rankTier = getRankTier(pvpProfile.rating);
  const topTowerReward = getSpiralTowerReward(SPIRAL_TOWER_FLOORS);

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
  const filteredOwned = useMemo(
    () =>
      pickerColorFilter === 'all'
        ? selectable.ownedCards
        : selectable.ownedCards.filter((c) => c.color === pickerColorFilter),
    [selectable.ownedCards, pickerColorFilter]
  );
  const filteredUnowned = useMemo(
    () =>
      pickerColorFilter === 'all'
        ? selectable.unownedCards
        : selectable.unownedCards.filter((c) => c.color === pickerColorFilter),
    [selectable.unownedCards, pickerColorFilter]
  );
  const filteredTotalPoolCount = filteredOwned.length + filteredUnowned.length;

  const handleSelectFavorite = (cardId: string) => {
    if (!isCardOwned(cardId, effectiveCollection)) return;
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
          <div className="home-ace-light-rays" aria-hidden="true" />
          <div className="home-ace-ring" aria-hidden="true" />
          <div className="home-ace-ring is-inner" aria-hidden="true" />

          {/* Floating Energy Motes (respects reducedMotion & graphicsQuality) */}
          <div className="home-ace-motes" aria-hidden="true">
            {ACE_MOTES.map((m) => (
              <span
                key={m.id}
                className={`home-ace-mote${m.ultraOnly ? ' is-ultra-mote' : ''}`}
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
              {favoriteCard ? (
                <>
                  <span className="font-display home-ace-class-en">
                    {favoriteCard.cardClass} · {aceMeta.label}
                  </span>
                  <span className={`rarity-badge rarity-${favoriteCard.rarity}`}>
                    {favoriteCard.rarity}
                  </span>
                </>
              ) : (
                <span className="font-display home-ace-class-en">
                  COLLECTION · 未所持
                </span>
              )}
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

          {/* Centerpiece Oversized Favorite Ace Card (Native 1:1 HiDPI size, zero CSS scale blur!) */}
          <div className="home-ace-pedestal-wrap">
            {favoriteCard ? (
              <div className="home-ace-card-stage" data-testid="favorite-ace-card-frame">
                <div className="home-ace-card-glow" aria-hidden="true" />
                <div className="home-ace-card-float">
                  <div className="home-ace-card-native" data-native-crisp="true">
                    <CardView
                      card={favoriteCard}
                      size="zoom"
                      inspectRequest={{
                        contextBadge: { label: '推しカード', tone: 'ally' },
                        ownedCount: effectiveCollection[favoriteCard.id] ?? 0,
                      }}
                      onClick={() => setPickerOpen(true)}
                    />
                  </div>
                </div>
                <div className="home-ace-floor-reflection" aria-hidden="true" />
                <div className="home-ace-pedestal-base" aria-hidden="true" />
              </div>
            ) : (
              <div className="home-ace-empty-stage" data-testid="favorite-ace-empty">
                <div className="home-ace-empty-icon" aria-hidden="true">
                  <PackageOpen size={34} />
                </div>
                <div className="home-ace-empty-title">所持カードがありません</div>
                <p className="home-ace-empty-desc">
                  パックを開封して、最初の推しカードを手に入れよう！
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  data-testid="favorite-ace-open-shop-btn"
                  onClick={() => onNavigate('shop')}
                >
                  <PackageOpen size={15} />
                  <span>パックショップへ</span>
                </button>
              </div>
            )}
          </div>

          {/* Bottom-Left Caption Overlay + Change Ace Button */}
          <div className="home-ace-caption">
            <div className="home-ace-caption-copy">
              <div className="home-ace-kicker font-display">
                <Sparkles size={12} />
                <span>FAVORITE ACE</span>
              </div>
              <h1 className="home-ace-name" data-testid="favorite-ace-name">
                {favoriteCard ? favoriteCard.name : '推しカード未設定'}
              </h1>
              <p className="home-ace-flavor" data-testid="favorite-ace-flavor">
                {favoriteCard
                  ? favoriteCard.flavor
                    ? `「${favoriteCard.flavor}」`
                    : favoriteCard.text
                  : '所持しているカードからホームロビーの推しカードを設定できます。'}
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
                <span className="home-tower-reward-badge">
                  最大 {topTowerReward.coins.toLocaleString()}🪙＋{topTowerReward.packs}パック
                </span>
              )}
            </div>

            <div className="home-panel-tower-main">
              <div>
                <div className="home-panel-tower-title">
                  🗼 螺旋の塔（全{SPIRAL_TOWER_FLOORS}階層・{SPIRAL_TOWER_FLOORS}連戦イベント）
                </div>
                <div className="home-panel-sub">
                  {profile.spiralTowerRun
                    ? `第${profile.spiralTowerRun.wins + 1}階層へ挑戦中（使用デッキ: ${profile.spiralTowerRun.deckName}）`
                    : `本気6色NPC ${SPIRAL_TOWER_FLOORS}連戦・最上階10F制覇で${topTowerReward.coins.toLocaleString()}コイン＋${topTowerReward.packs}パック`}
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
                <p className="home-picker-desc" data-testid="favorite-picker-owned-summary">
                  所持カードから選択（{stats.uniqueOwned} / {stats.totalCards}種）· 未所持のカードは選択できません（長押し・右クリックで全カードの効果確認可）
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

            <div className="home-picker-controls">
              <div
                className="home-picker-ownership-toggle"
                role="group"
                aria-label="所持フィルター"
              >
                <button
                  type="button"
                  className={`home-picker-toggle-btn ${
                    pickerOwnershipFilter === 'owned' ? 'active' : ''
                  }`}
                  data-testid="favorite-filter-owned"
                  aria-pressed={pickerOwnershipFilter === 'owned'}
                  onClick={() => setPickerOwnershipFilter('owned')}
                >
                  所持のみ（{stats.uniqueOwned}種）
                </button>
                <button
                  type="button"
                  className={`home-picker-toggle-btn ${
                    pickerOwnershipFilter === 'all' ? 'active' : ''
                  }`}
                  data-testid="favorite-filter-all"
                  aria-pressed={pickerOwnershipFilter === 'all'}
                  onClick={() => setPickerOwnershipFilter('all')}
                >
                  <Lock size={12} />
                  <span>すべて表示（未所持ロック）</span>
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
            </div>

            <div className="home-picker-body">
              <div className="home-picker-section" data-testid="favorite-picker-owned-section">
                <h3 className="home-picker-section-title">
                  🃏 所持カードから選択（{filteredOwned.length} / {filteredTotalPoolCount}種）
                </h3>
                {filteredOwned.length > 0 ? (
                  <div className="home-picker-grid">
                    {filteredOwned.map((card) => {
                      const isCurrent = card.id === resolvedFavoriteId;
                      const ownedCount = effectiveCollection[card.id] ?? 0;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          className={`home-picker-item ${isCurrent ? 'is-selected' : ''}`}
                          data-testid={`favorite-option-${card.id}`}
                          data-owned="true"
                          aria-label={`${card.name}を推しカードに設定（所持数 ${ownedCount}枚）`}
                          onClick={() => handleSelectFavorite(card.id)}
                        >
                          <span
                            className="home-picker-owned-badge"
                            data-testid={`favorite-owned-count-${card.id}`}
                          >
                            ×{ownedCount}
                          </span>
                          {isCurrent && (
                            <span className="home-picker-selected-tag">★ 設定中</span>
                          )}
                          <CardView
                            card={card}
                            size="compact"
                            inspectRequest={{ ownedCount }}
                          />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="home-picker-empty" data-testid="favorite-picker-empty-owned">
                    <p className="home-picker-empty-text">
                      {stats.uniqueOwned === 0
                        ? '所持カードがありません。パックショップでパックを開封してカードを手に入れよう！'
                        : 'このクラスの所持カードはまだありません。パック開封で仲間を増やそう！'}
                    </p>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        setPickerOpen(false);
                        onNavigate('shop');
                      }}
                    >
                      <PackageOpen size={14} /> パックショップへ
                    </button>
                  </div>
                )}
              </div>

              {pickerOwnershipFilter === 'all' && filteredUnowned.length > 0 && (
                <div className="home-picker-section" data-testid="favorite-picker-unowned-section">
                  <h3 className="home-picker-section-title is-locked-heading">
                    🔒 未所持のカード（{filteredUnowned.length}種 · パック開封で解放）
                  </h3>
                  <div className="home-picker-grid">
                    {filteredUnowned.map((card) => (
                      <LockedFavoriteOption key={card.id} card={card} />
                    ))}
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
