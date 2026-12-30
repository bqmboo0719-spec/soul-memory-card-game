export type CardArtVariant = 'normal' | 'sec';

export interface CardArtEntry {
  /** Public URL path to the standard card artwork (served from public/cards/). */
  src: string;
  /** CSS object-position value for crisp framing inside CardView art windows. */
  objectPosition?: string;
  /** Optional future Secret Rare (SEC) alternate illustration path. */
  secSrc?: string;
  /** Optional object-position override when rendering SEC alternate artwork. */
  secObjectPosition?: string;
}

/**
 * Single-source-of-truth card artwork registry.
 * Adding or swapping any card illustration is a 1-file drop-in under `public/cards/`
 * plus a 1-line entry below.
 */
export const CARD_ART_REGISTRY: Readonly<Record<string, CardArtEntry>> = {
  // Batch 1 — All 6 Class Trump URs
  red_u05: { src: '/cards/red_u05.jpg', objectPosition: '50% 24%' }, // 剣豪武蔵
  blue_u12: { src: '/cards/blue_u12.jpg', objectPosition: '56% 42%' }, // 星詠みの大賢者
  green_u12: { src: '/cards/green_u12.jpg', objectPosition: '50% 30%' }, // 世界樹の創世獣ユグドラ
  pink_u12: { src: '/cards/pink_u12.jpg', objectPosition: '50% 48%' }, // 瞬姫カルメン
  white_u12: { src: '/cards/white_u12.jpg', objectPosition: '52% 24%' }, // 聖光の裁定天使セラフィム
  black_u12: { src: '/cards/black_u12.jpg', objectPosition: '52% 36%' }, // 冥界皇帝ハデス
};

/**
 * Look up artwork metadata for a card ID.
 * Supports future Secret Rare (`variant: 'sec'`) alternate art with graceful fallback to normal art.
 */
export function getCardArt(
  cardId: string,
  variant: CardArtVariant = 'normal'
): CardArtEntry | null {
  const entry = CARD_ART_REGISTRY[cardId];
  if (!entry) return null;

  if (variant === 'sec' && entry.secSrc) {
    return {
      ...entry,
      src: entry.secSrc,
      objectPosition: entry.secObjectPosition ?? entry.objectPosition,
    };
  }

  return entry;
}

/** Returns true if the given card ID has registered artwork. */
export function hasCardArt(cardId: string): boolean {
  return Object.prototype.hasOwnProperty.call(CARD_ART_REGISTRY, cardId);
}

/** Returns all card IDs that currently have registered artwork. */
export function getRegisteredCardArtIds(): string[] {
  return Object.keys(CARD_ART_REGISTRY);
}
