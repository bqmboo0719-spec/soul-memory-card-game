import { ALL_CARDS, CARD_MAP } from './cards';
import { CardDef, DEFAULT_RULES } from './types';

export const DECK_CODE_PREFIX = 'SE1:';
const MAX_DECK_NAME_LENGTH = 40;

const CARD_INDEX_BY_ID: Record<string, number> = Object.fromEntries(
  ALL_CARDS.map((card, idx) => [card.id, idx])
);

const B64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64URL_LOOKUP: Record<string, number> = Object.fromEntries(
  Array.from(B64URL_ALPHABET).map((ch, idx) => [ch, idx])
);

function bytesToBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;

    out += B64URL_ALPHABET[(b0 >> 2) & 0x3f];
    out += B64URL_ALPHABET[((b0 & 0x03) << 4) | ((b1 >> 4) & 0x0f)];
    if (has1) {
      out += B64URL_ALPHABET[((b1 & 0x0f) << 2) | ((b2 >> 6) & 0x03)];
    }
    if (has2) {
      out += B64URL_ALPHABET[b2 & 0x3f];
    }
  }
  return out;
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!input) return new Uint8Array(0);
  if (input.length % 4 === 1) return null;

  const vals: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const v = B64URL_LOOKUP[input[i]];
    if (v === undefined) return null;
    vals.push(v);
  }

  const outLen = Math.floor((vals.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let oi = 0;
  for (let i = 0; i < vals.length; i += 4) {
    const v0 = vals[i];
    const v1 = vals[i + 1];
    const v2 = i + 2 < vals.length ? vals[i + 2] : 0;
    const v3 = i + 3 < vals.length ? vals[i + 3] : 0;

    out[oi++] = (v0 << 2) | (v1 >> 4);
    if (oi < outLen) out[oi++] = ((v1 & 0x0f) << 4) | (v2 >> 2);
    if (oi < outLen) out[oi++] = ((v2 & 0x03) << 6) | v3;
  }
  return out;
}

function computeChecksum(bytes: Uint8Array, startIndex = 0): number {
  let acc = 0x5a;
  for (let i = startIndex; i < bytes.length; i++) {
    acc = ((acc * 31) ^ bytes[i]) & 0xff;
  }
  return acc;
}

/**
 * Encodes a deck's card IDs and optional deck name into a compact,
 * Discord-friendly deck code of the form `SE1:<cardsB64>` or `SE1:<cardsB64>.<nameB64>`.
 *
 * Binary layout of cards payload:
 *   byte 0: 8-bit checksum over bytes 1..N
 *   bytes 1..N: 2 bytes per distinct card sorted by ALL_CARDS index:
 *     hi = ((count - 1) << 6) | ((cardIndex >> 8) & 0x3f)
 *     lo = cardIndex & 0xff
 */
export function encodeDeckCode(cards: string[], name?: string): string {
  if (cards.length === 0) {
    throw new Error('空のデッキからはデッキコードを発行できません');
  }
  if (cards.length > DEFAULT_RULES.deckSize) {
    throw new Error(`デッキ枚数が${DEFAULT_RULES.deckSize}枚を超えています（${cards.length}枚）`);
  }

  const countsByIndex = new Map<number, number>();
  for (const id of cards) {
    const idx = CARD_INDEX_BY_ID[id];
    if (idx === undefined) {
      throw new Error(`存在しないカードIDが含まれています: ${id}`);
    }
    const next = (countsByIndex.get(idx) ?? 0) + 1;
    if (next > DEFAULT_RULES.maxCopiesPerCard) {
      throw new Error(
        `「${CARD_MAP[id].name}」が${DEFAULT_RULES.maxCopiesPerCard}枚を超えています`
      );
    }
    countsByIndex.set(idx, next);
  }

  const entries = Array.from(countsByIndex.entries()).sort((a, b) => a[0] - b[0]);
  const payload = new Uint8Array(1 + entries.length * 2);
  let offset = 1;
  for (const [cardIndex, count] of entries) {
    payload[offset++] = (((count - 1) & 0x03) << 6) | ((cardIndex >> 8) & 0x3f);
    payload[offset++] = cardIndex & 0xff;
  }
  payload[0] = computeChecksum(payload, 1);

  const cardsPart = bytesToBase64Url(payload);
  const trimmedName = (name ?? '').trim().slice(0, MAX_DECK_NAME_LENGTH);
  if (!trimmedName) {
    return `${DECK_CODE_PREFIX}${cardsPart}`;
  }

  const nameBytes = new TextEncoder().encode(trimmedName);
  const namePart = bytesToBase64Url(nameBytes);
  return `${DECK_CODE_PREFIX}${cardsPart}.${namePart}`;
}

export type DecodeDeckCodeResult =
  | {
      ok: true;
      cards: string[];
      name?: string;
      totalCount: number;
      isCompleteDeck: boolean;
    }
  | {
      ok: false;
      error: string;
    };

export function decodeDeckCode(rawCode: string): DecodeDeckCodeResult {
  const cleaned = (rawCode ?? '').trim().replace(/^[`"'「」『』\s]+|[`"'「」『』\s]+$/g, '');
  if (!cleaned) {
    return { ok: false, error: 'デッキコードを入力してください' };
  }
  if (!cleaned.startsWith(DECK_CODE_PREFIX)) {
    return {
      ok: false,
      error: `デッキコードの形式が正しくありません（${DECK_CODE_PREFIX} で始まるコードを入力してください）`,
    };
  }

  const body = cleaned.slice(DECK_CODE_PREFIX.length);
  const dotParts = body.split('.');
  if (dotParts.length > 2 || !dotParts[0]) {
    return { ok: false, error: 'デッキコードの形式が不正です' };
  }

  const [cardsB64, nameB64] = dotParts;
  const payload = base64UrlToBytes(cardsB64);
  if (!payload || payload.length < 3 || (payload.length - 1) % 2 !== 0) {
    return { ok: false, error: 'デッキコードが破損しているか、文字が欠けています' };
  }

  const expectedChecksum = computeChecksum(payload, 1);
  if (payload[0] !== expectedChecksum) {
    return { ok: false, error: 'デッキコードのチェックサムが一致しません（貼り付けミスがないか確認してください）' };
  }

  const cards: string[] = [];
  const counts: Record<string, number> = {};

  for (let i = 1; i < payload.length; i += 2) {
    const hi = payload[i];
    const lo = payload[i + 1];
    const count = ((hi >> 6) & 0x03) + 1;
    const cardIndex = ((hi & 0x3f) << 8) | lo;

    const def = ALL_CARDS[cardIndex];
    if (!def) {
      return { ok: false, error: `存在しないカードID（#${cardIndex}）が含まれています` };
    }

    const nextCount = (counts[def.id] ?? 0) + count;
    if (nextCount > DEFAULT_RULES.maxCopiesPerCard) {
      return {
        ok: false,
        error: `「${def.name}」が上限(${DEFAULT_RULES.maxCopiesPerCard}枚)を超えています`,
      };
    }
    counts[def.id] = nextCount;

    for (let c = 0; c < count; c++) {
      cards.push(def.id);
    }

    if (cards.length > DEFAULT_RULES.deckSize) {
      return {
        ok: false,
        error: `デッキ枚数が上限(${DEFAULT_RULES.deckSize}枚)を超えています`,
      };
    }
  }

  if (cards.length === 0) {
    return { ok: false, error: 'デッキコードにカードが含まれていません' };
  }

  let decodedName: string | undefined;
  if (nameB64 !== undefined && nameB64.length > 0) {
    const nameBytes = base64UrlToBytes(nameB64);
    if (!nameBytes) {
      return { ok: false, error: 'デッキ名のデコードに失敗しました' };
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(nameBytes).trim();
      if (text) {
        decodedName = text.slice(0, MAX_DECK_NAME_LENGTH);
      }
    } catch {
      return { ok: false, error: 'デッキ名に不正な文字データが含まれています' };
    }
  }

  return {
    ok: true,
    cards,
    name: decodedName,
    totalCount: cards.length,
    isCompleteDeck: cards.length === DEFAULT_RULES.deckSize,
  };
}

export interface MissingCardEntry {
  card: CardDef;
  needed: number;
  owned: number;
  short: number;
}

export function analyzeDeckOwnership(
  cards: string[],
  getOwned: (cardId: string) => number
): { totalMissingCopies: number; missingEntries: MissingCardEntry[] } {
  const counts: Record<string, number> = {};
  for (const id of cards) {
    counts[id] = (counts[id] ?? 0) + 1;
  }

  let totalMissingCopies = 0;
  const missingEntries: MissingCardEntry[] = [];
  for (const [id, needed] of Object.entries(counts)) {
    const def = CARD_MAP[id];
    if (!def) continue;
    const owned = getOwned(id);
    if (needed > owned) {
      const short = needed - owned;
      totalMissingCopies += short;
      missingEntries.push({ card: def, needed, owned, short });
    }
  }

  return { totalMissingCopies, missingEntries };
}
