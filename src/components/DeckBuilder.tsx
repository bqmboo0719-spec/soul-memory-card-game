import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  LayoutGrid,
  Plus,
  Search,
  Share2,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { ALL_CARDS, CARD_MAP } from '../../shared/cards';
import {
  analyzeDeckOwnership,
  decodeDeckCode,
  encodeDeckCode,
} from '../../shared/deckCode';
import { getEffectiveSoulReq, validateDeck } from '../../shared/engine';
import {
  BASE_COLORS,
  CardDef,
  CardType,
  Color,
  COLOR_META,
  Rarity,
} from '../../shared/types';
import {
  addMissingStarterDecks,
  getOwnedCount,
  PlayerProfile,
  SavedDeck,
} from '../store/collection';
import { CardView } from './CardView';

interface DeckBuilderProps {
  profile: PlayerProfile;
  onUpdateProfile: (next: PlayerProfile) => void;
  initialDeckId?: string;
  initialView?: 'catalog' | 'overview';
  initialSort?: CardSortOption;
  initialDeckSort?: CardSortOption;
}

export type CardSortOption =
  | 'default'
  | 'rarity_desc'
  | 'rarity_asc'
  | 'cost_asc'
  | 'cost_desc'
  | 'power_desc'
  | 'name_asc';

export const CARD_RARITY_ORDER: Record<Rarity, number> = {
  C: 0,
  R: 1,
  SR: 2,
  UR: 3,
};

export const CARD_SORT_OPTIONS: ReadonlyArray<{ value: CardSortOption; label: string }> = [
  { value: 'default', label: '並び替え: 標準順' },
  { value: 'rarity_desc', label: 'レア度高い順（UR→SR→R→C）' },
  { value: 'rarity_asc', label: 'レア度低い順（C→R→SR→UR）' },
  { value: 'cost_asc', label: 'コスト低い順' },
  { value: 'cost_desc', label: 'コスト高い順' },
  { value: 'power_desc', label: 'パワー高い順' },
  { value: 'name_asc', label: '名前順' },
];

export const DECK_SORT_OPTIONS: ReadonlyArray<{ value: CardSortOption; label: string }> = [
  { value: 'cost_asc', label: 'コスト低い順' },
  { value: 'cost_desc', label: 'コスト高い順' },
  { value: 'rarity_desc', label: 'レア度高い順（UR→SR→R→C）' },
  { value: 'rarity_asc', label: 'レア度低い順（C→R→SR→UR）' },
  { value: 'power_desc', label: 'パワー高い順' },
  { value: 'name_asc', label: '名前順' },
];

const ALL_COLOR_FILTERS: Array<Color | 'all'> = [
  'all',
  'red',
  'blue',
  'green',
  'pink',
  'white',
  'black',
  'rainbow',
];

const COLOR_SORT_ORDER: Record<Color, number> = {
  red: 0,
  blue: 1,
  green: 2,
  pink: 3,
  white: 4,
  black: 5,
  rainbow: 6,
};

export function compareCards(a: CardDef, b: CardDef, sortBy: CardSortOption): number {
  switch (sortBy) {
    case 'rarity_desc':
      return (
        CARD_RARITY_ORDER[b.rarity] - CARD_RARITY_ORDER[a.rarity] ||
        a.cost - b.cost ||
        COLOR_SORT_ORDER[a.color] - COLOR_SORT_ORDER[b.color] ||
        a.name.localeCompare(b.name, 'ja') ||
        a.id.localeCompare(b.id)
      );
    case 'rarity_asc':
      return (
        CARD_RARITY_ORDER[a.rarity] - CARD_RARITY_ORDER[b.rarity] ||
        a.cost - b.cost ||
        COLOR_SORT_ORDER[a.color] - COLOR_SORT_ORDER[b.color] ||
        a.name.localeCompare(b.name, 'ja') ||
        a.id.localeCompare(b.id)
      );
    case 'cost_asc':
      return (
        a.cost - b.cost ||
        COLOR_SORT_ORDER[a.color] - COLOR_SORT_ORDER[b.color] ||
        CARD_RARITY_ORDER[b.rarity] - CARD_RARITY_ORDER[a.rarity] ||
        a.name.localeCompare(b.name, 'ja') ||
        a.id.localeCompare(b.id)
      );
    case 'cost_desc':
      return (
        b.cost - a.cost ||
        COLOR_SORT_ORDER[a.color] - COLOR_SORT_ORDER[b.color] ||
        CARD_RARITY_ORDER[b.rarity] - CARD_RARITY_ORDER[a.rarity] ||
        a.name.localeCompare(b.name, 'ja') ||
        a.id.localeCompare(b.id)
      );
    case 'power_desc': {
      const powA = a.type === 'unit' ? (a.power ?? 0) : -1;
      const powB = b.type === 'unit' ? (b.power ?? 0) : -1;
      return (
        powB - powA ||
        CARD_RARITY_ORDER[b.rarity] - CARD_RARITY_ORDER[a.rarity] ||
        a.cost - b.cost ||
        COLOR_SORT_ORDER[a.color] - COLOR_SORT_ORDER[b.color] ||
        a.name.localeCompare(b.name, 'ja') ||
        a.id.localeCompare(b.id)
      );
    }
    case 'name_asc':
      return (
        a.name.localeCompare(b.name, 'ja') ||
        a.cost - b.cost ||
        a.id.localeCompare(b.id)
      );
    case 'default':
    default:
      return 0;
  }
}

export function sortCards(cards: readonly CardDef[], sortBy: CardSortOption): CardDef[] {
  if (sortBy === 'default') return [...cards];
  return [...cards].sort((a, b) => compareCards(a, b, sortBy));
}

const CARD_TYPE_LABEL: Record<CardType, string> = {
  unit: 'ユニット',
  spell: 'スペル',
  field: 'フィールド',
};

export function getCurrentDeckCardCounts(
  deck: Pick<SavedDeck, 'cards'> | undefined
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const id of deck?.cards ?? []) {
    map[id] = (map[id] ?? 0) + 1;
  }
  return map;
}

export function isCardInCurrentDeck(
  deckCounts: Readonly<Record<string, number>>,
  cardId: string
): boolean {
  return (deckCounts[cardId] ?? 0) > 0;
}

export const DeckBuilder: React.FC<DeckBuilderProps> = ({
  profile,
  onUpdateProfile,
  initialDeckId,
  initialView = 'catalog',
  initialSort = 'default',
  initialDeckSort = 'cost_asc',
}) => {
  const [selectedDeckId, setSelectedDeckId] = useState<string>(
    initialDeckId || profile.activeDeckId || profile.decks[0]?.id || ''
  );
  const prevActiveDeckIdRef = useRef<string>(profile.activeDeckId);

  useEffect(() => {
    if (profile.activeDeckId !== prevActiveDeckIdRef.current) {
      prevActiveDeckIdRef.current = profile.activeDeckId;
      if (
        profile.activeDeckId &&
        profile.decks.some((d) => d.id === profile.activeDeckId)
      ) {
        setSelectedDeckId(profile.activeDeckId);
      }
    }
  }, [profile.activeDeckId, profile.decks]);
  const [viewMode, setViewMode] = useState<'catalog' | 'overview'>(initialView);
  const [colorFilter, setColorFilter] = useState<Color | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<CardType | 'all'>('all');
  const [costFilter, setCostFilter] = useState<number | 'all'>('all');
  const [rarityFilter, setRarityFilter] = useState<Rarity | 'all'>('all');
  const [catalogSort, setCatalogSort] = useState<CardSortOption>(initialSort);
  const [deckSort, setDeckSort] = useState<CardSortOption>(initialDeckSort);
  const [searchText, setSearchText] = useState('');
  const [onlyOwned, setOnlyOwned] = useState(false);
  const [zoomedCard, setZoomedCard] = useState<CardDef | null>(null);

  // Deck Code export/import state
  const [exportedCode, setExportedCode] = useState<string | null>(null);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importInput, setImportInput] = useState('');
  const [deckCodeNotice, setDeckCodeNotice] = useState<{
    tone: 'success' | 'warn';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!zoomedCard && !importModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setZoomedCard(null);
        setImportModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomedCard, importModalOpen]);

  const currentDeck: SavedDeck | undefined =
    profile.decks.find((d) => d.id === selectedDeckId) ?? profile.decks[0];

  const deckTotalCount = currentDeck?.cards.length ?? 0;

  const deckCounts = useMemo(
    () => getCurrentDeckCardCounts(currentDeck),
    [currentDeck]
  );

  const validation = useMemo(
    () => validateDeck(currentDeck?.cards ?? []),
    [currentDeck]
  );

  const currentOwnership = useMemo(
    () =>
      analyzeDeckOwnership(currentDeck?.cards ?? [], (id) =>
        getOwnedCount(profile, id)
      ),
    [currentDeck, profile]
  );

  const decodedImportPreview = useMemo(() => {
    if (!importInput.trim()) return null;
    return decodeDeckCode(importInput);
  }, [importInput]);

  const importOwnershipPreview = useMemo(() => {
    if (!decodedImportPreview || !decodedImportPreview.ok) return null;
    return analyzeDeckOwnership(decodedImportPreview.cards, (id) =>
      getOwnedCount(profile, id)
    );
  }, [decodedImportPreview, profile]);

  const copyTextToClipboard = async (text: string): Promise<boolean> => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  };

  const handleExportDeckCode = async () => {
    if (!currentDeck || currentDeck.cards.length === 0) return;
    try {
      const code = encodeDeckCode(currentDeck.cards, currentDeck.name);
      setExportedCode(code);
      const copied = await copyTextToClipboard(code);
      setCopiedFeedback(copied);
      setDeckCodeNotice({
        tone: 'success',
        message: copied
          ? `「${currentDeck.name}」のデッキコードを発行し、クリップボードにコピーしました！`
          : `「${currentDeck.name}」のデッキコードを発行しました。下のコードをコピーして共有できます。`,
      });
      if (copied) {
        window.setTimeout(() => setCopiedFeedback(false), 2400);
      }
    } catch (err) {
      setDeckCodeNotice({
        tone: 'warn',
        message: err instanceof Error ? err.message : 'デッキコードの発行に失敗しました',
      });
    }
  };

  const handleImportDeck = (mode: 'new' | 'overwrite') => {
    const decoded = decodeDeckCode(importInput);
    if (!decoded.ok) return;

    const missing = analyzeDeckOwnership(decoded.cards, (id) =>
      getOwnedCount(profile, id)
    );
    const importedName = decoded.name || `インポートデッキ ${profile.decks.length + 1}`;

    if (mode === 'new' || !currentDeck) {
      const id = `deck_${Date.now()}`;
      const newDeck: SavedDeck = {
        id,
        name: importedName,
        cards: [...decoded.cards],
      };
      onUpdateProfile({
        ...profile,
        decks: [...profile.decks, newDeck],
        activeDeckId: id,
      });
      setSelectedDeckId(id);
    } else {
      const nextDecks = profile.decks.map((d) =>
        d.id === currentDeck.id
          ? {
              ...d,
              name: decoded.name || d.name,
              cards: [...decoded.cards],
            }
          : d
      );
      onUpdateProfile({ ...profile, decks: nextDecks });
    }

    setImportModalOpen(false);
    setImportInput('');
    setExportedCode(null);

    if (missing.totalMissingCopies > 0 && !profile.unlockAllTestMode) {
      setDeckCodeNotice({
        tone: 'warn',
        message: `デッキ「${importedName}」（${decoded.totalCount}枚）を読み込みました。未所持カードが${missing.totalMissingCopies}枚含まれます（全カード解放モードONですぐ使用可）。`,
      });
    } else {
      setDeckCodeNotice({
        tone: 'success',
        message: `デッキ「${importedName}」（${decoded.totalCount}枚）を読み込みました！`,
      });
    }
  };

  const filteredCards = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const matched = ALL_CARDS.filter((c) => {
      if (colorFilter !== 'all' && c.color !== colorFilter) return false;
      if (typeFilter !== 'all' && c.type !== typeFilter) return false;
      if (costFilter !== 'all' && c.cost !== costFilter) return false;
      if (rarityFilter !== 'all' && c.rarity !== rarityFilter) return false;
      if (onlyOwned && getOwnedCount(profile, c.id) <= 0) return false;
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !c.text.toLowerCase().includes(q) &&
        !c.cardClass.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    return sortCards(matched, catalogSort);
  }, [catalogSort, colorFilter, costFilter, onlyOwned, profile, rarityFilter, searchText, typeFilter]);

  const updateCurrentDeck = (updater: (deck: SavedDeck) => SavedDeck) => {
    if (!currentDeck) return;
    const nextDecks = profile.decks.map((d) =>
      d.id === currentDeck.id ? updater(d) : d
    );
    onUpdateProfile({ ...profile, decks: nextDecks });
  };

  const addCardToDeck = (card: CardDef) => {
    if (!currentDeck) return;
    const inDeck = deckCounts[card.id] ?? 0;
    const owned = getOwnedCount(profile, card.id);
    if (inDeck >= 4 || inDeck >= owned || currentDeck.cards.length >= 40) return;
    updateCurrentDeck((d) => ({ ...d, cards: [...d.cards, card.id] }));
  };

  const removeCardFromDeck = (cardId: string) => {
    if (!currentDeck) return;
    const idx = currentDeck.cards.lastIndexOf(cardId);
    if (idx === -1) return;
    updateCurrentDeck((d) => {
      const copy = [...d.cards];
      copy.splice(idx, 1);
      return { ...d, cards: copy };
    });
  };

  const handleAddStarterDecks = () => {
    const { nextProfile, addedCount } = addMissingStarterDecks(profile);
    if (addedCount === 0) {
      if (nextProfile !== profile) {
        onUpdateProfile(nextProfile);
      }
      setDeckCodeNotice({
        tone: 'success',
        message: '初期6色デッキはすでにすべてデッキ一覧に含まれています（カスタムデッキは維持されます）。',
      });
      return;
    }
    onUpdateProfile(nextProfile);
    setDeckCodeNotice({
      tone: 'success',
      message: `初期6色スターターデッキを${addedCount}個追加しました！（既存のカスタムデッキはそのまま保持されています）`,
    });
  };

  const createNewDeck = () => {
    const id = `deck_${Date.now()}`;
    const newDeck: SavedDeck = {
      id,
      name: `新規デッキ ${profile.decks.length + 1}`,
      cards: [],
    };
    onUpdateProfile({
      ...profile,
      decks: [...profile.decks, newDeck],
      activeDeckId: id,
    });
    setSelectedDeckId(id);
  };

  const duplicateDeck = () => {
    if (!currentDeck) return;
    const id = `deck_${Date.now()}`;
    const copy: SavedDeck = {
      id,
      name: `${currentDeck.name} (コピー)`,
      cards: [...currentDeck.cards],
    };
    onUpdateProfile({
      ...profile,
      decks: [...profile.decks, copy],
      activeDeckId: id,
    });
    setSelectedDeckId(id);
  };

  const deleteDeck = () => {
    if (!currentDeck || profile.decks.length <= 1) return;
    if (!window.confirm(`デッキ「${currentDeck.name}」を削除しますか？`)) return;
    const remaining = profile.decks.filter((d) => d.id !== currentDeck.id);
    const nextActive = remaining[0].id;
    onUpdateProfile({
      ...profile,
      decks: remaining,
      activeDeckId: nextActive,
    });
    setSelectedDeckId(nextActive);
  };

  // Cost curve, Color & Type summary
  const costCurve = useMemo(() => {
    const buckets = [0, 0, 0, 0, 0, 0, 0];
    for (const id of currentDeck?.cards ?? []) {
      const c = CARD_MAP[id];
      if (c) buckets[Math.min(6, c.cost)]++;
    }
    return buckets;
  }, [currentDeck]);

  const maxCostBucket = useMemo(() => Math.max(1, ...costCurve), [costCurve]);

  const colorBreakdown = useMemo(() => {
    const map: Record<Color, number> = {
      red: 0,
      blue: 0,
      green: 0,
      pink: 0,
      white: 0,
      black: 0,
      rainbow: 0,
    };
    for (const id of currentDeck?.cards ?? []) {
      const c = CARD_MAP[id];
      if (c) map[c.color]++;
    }
    return map;
  }, [currentDeck]);

  const typeBreakdown = useMemo(() => {
    const map: Record<CardType, number> = {
      unit: 0,
      spell: 0,
      field: 0,
    };
    for (const id of currentDeck?.cards ?? []) {
      const c = CARD_MAP[id];
      if (c) map[c.type]++;
    }
    return map;
  }, [currentDeck]);

  const groupedDeckEntries = useMemo(() => {
    return Object.entries(deckCounts)
      .map(([id, count]) => ({ card: CARD_MAP[id], count }))
      .filter((e) => e.card)
      .sort((a, b) => compareCards(a.card, b.card, deckSort));
  }, [deckCounts, deckSort]);

  const activeColors = useMemo(
    () =>
      [...BASE_COLORS, 'rainbow' as Color].filter((c) => colorBreakdown[c] > 0),
    [colorBreakdown]
  );

  return (
    <div className="page-container">
      {/* Header, Deck Overview Toggle & Unlock-All Test Toggle */}
      <div
        className="glass-panel"
        style={{
          padding: '14px 18px',
          marginBottom: 14,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>
            🃏 デッキ構築（全{ALL_CARDS.length}種・自由混色・40枚制）
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#94a3b8' }}>
            {viewMode === 'overview'
              ? '現在選択中のデッキ内カードを一覧表示中。カードクリックで詳細拡大、下の「−」「＋」で枚数調整ができます。'
              : '6色すべて自由に混色可能。同一カードは最大4枚まで。カードをクリックするとデッキに追加できます。'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!currentDeck || deckTotalCount === 0}
            onClick={handleExportDeckCode}
            title="現在選択中のデッキをコンパクトな共有コードとして発行＆コピーします"
          >
            {copiedFeedback ? <Check size={15} /> : <Share2 size={15} />}
            {copiedFeedback ? 'コピー完了！' : 'デッキコード発行（コピー）'}
          </button>

          <button
            type="button"
            className="btn"
            onClick={() => {
              setImportModalOpen(true);
              setImportInput('');
            }}
            title="共有されたデッキコード（SE1:...）を貼り付けてデッキを読み込みます"
          >
            <Download size={15} />
            デッキコードから読み込み
          </button>

          <button
            type="button"
            className={`btn ${viewMode === 'overview' ? 'btn-primary' : 'btn-emerald'}`}
            onClick={() =>
              setViewMode((prev) => (prev === 'overview' ? 'catalog' : 'overview'))
            }
          >
            {viewMode === 'overview' ? (
              <>
                <ArrowLeft size={15} />
                カードカタログに戻る
              </>
            ) : (
              <>
                <LayoutGrid size={15} />
                デッキ一覧を見る ({deckTotalCount}/40)
              </>
            )}
          </button>

          <button
            type="button"
            className="btn"
            onClick={handleAddStarterDecks}
            title="未追加の初期6色スターターデッキ（赤・青・緑・桃・白・黒）を追加します。既存のカスタムデッキは消えません。"
          >
            <Plus size={15} />
            初期6色デッキを追加
          </button>

          <button
            type="button"
            className={`btn ${profile.unlockAllTestMode ? 'btn-gold' : ''}`}
            onClick={() =>
              onUpdateProfile({
                ...profile,
                unlockAllTestMode: !profile.unlockAllTestMode,
              })
            }
            title={`ONにすると全${ALL_CARDS.length}種（ファイナルフラッシュ含む）を各4枚所持扱いで即テストできます`}
          >
            <Unlock size={15} />
            全カード解放（テスト用）: {profile.unlockAllTestMode ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {/* DECK CODE FEEDBACK & EXPORTED CODE BOX */}
      {(exportedCode || deckCodeNotice) && (
        <div
          className={`glass-panel deck-code-banner ${
            deckCodeNotice?.tone === 'warn' ? 'is-warn' : 'is-success'
          }`}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700 }}>
              {deckCodeNotice?.tone === 'warn' ? (
                <AlertTriangle size={16} color="#fbbf24" />
              ) : (
                <CheckCircle2 size={16} color="#34d399" />
              )}
              <span>{deckCodeNotice?.message ?? 'デッキコードを発行しました'}</span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setExportedCode(null);
                setDeckCodeNotice(null);
              }}
            >
              <X size={13} /> 閉じる
            </button>
          </div>

          {exportedCode && (
            <div className="deck-code-output-row">
              <input
                type="text"
                readOnly
                className="input-field deck-code-readonly"
                value={exportedCode}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="発行されたデッキコード"
              />
              <button
                type="button"
                className="btn btn-gold btn-sm"
                onClick={async () => {
                  const ok = await copyTextToClipboard(exportedCode);
                  if (ok) {
                    setCopiedFeedback(true);
                    window.setTimeout(() => setCopiedFeedback(false), 2400);
                  }
                }}
              >
                {copiedFeedback ? <Check size={14} /> : <Copy size={14} />}
                {copiedFeedback ? 'コピー済み' : '再コピー'}
              </button>
            </div>
          )}
        </div>
      )}

      {viewMode === 'overview' ? (
        /* ================= VISUAL DECK CARD OVERVIEW ================= */
        <div className="glass-panel deck-overview-panel" data-testid="deck-overview-view">
          {/* Top Bar: Title, Deck Selector, Validation, Back Button */}
          <div className="deck-overview-topbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: 18, display: 'flex', alignItems: 'center', gap: 7 }}>
                <LayoutGrid size={18} color="#38bdf8" />
                デッキ一覧を確認
              </h3>
              <select
                className="select-field"
                aria-label="編集中のデッキを選択"
                data-testid="deck-overview-selector"
                value={currentDeck?.id ?? ''}
                onChange={(e) => {
                  setSelectedDeckId(e.target.value);
                  onUpdateProfile({ ...profile, activeDeckId: e.target.value });
                }}
              >
                {profile.decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.cards.length}/40)
                  </option>
                ))}
              </select>
              {currentDeck && (
                <span
                  style={{
                    padding: '5px 10px',
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: 800,
                    background: validation.valid
                      ? 'rgba(16, 185, 129, 0.16)'
                      : 'rgba(244, 63, 94, 0.16)',
                    border: `1px solid ${
                      validation.valid
                        ? 'rgba(52, 211, 153, 0.5)'
                        : 'rgba(251, 113, 133, 0.5)'
                    }`,
                    color: validation.valid ? '#6ee7b7' : '#fda4af',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  {validation.valid ? (
                    <>
                      <CheckCircle2 size={14} /> 対戦可能 ({deckTotalCount}/40)
                    </>
                  ) : (
                    <>
                      <AlertTriangle size={14} /> {validation.errors[0]}
                    </>
                  )}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <select
                className="select-field"
                aria-label="デッキ一覧の並び替え"
                value={deckSort}
                onChange={(e) => setDeckSort(e.target.value as CardSortOption)}
              >
                {DECK_SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setViewMode('catalog')}
              >
                <ArrowLeft size={14} /> カタログ編集に戻る
              </button>
            </div>
          </div>

          {/* Summary Bar: Total, Type Breakdown, Color Distribution, Cost Curve */}
          <div className="deck-overview-summary">
            <div className="deck-overview-stat-block">
              <div className="deck-overview-stat-label">デッキ枚数 ／ タイプ内訳</div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                <span
                  className="font-display"
                  style={{
                    fontSize: 22,
                    fontWeight: 900,
                    color: deckTotalCount === 40 ? '#6ee7b7' : '#fde047',
                  }}
                >
                  {deckTotalCount}/40
                </span>
                <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 700 }}>
                  ({groupedDeckEntries.length}種採用)
                </span>
              </div>
              <div className="deck-overview-type-chips">
                <span className="deck-overview-type-chip">
                  ユニット <strong>{typeBreakdown.unit}</strong>
                </span>
                <span className="deck-overview-type-chip">
                  スペル <strong>{typeBreakdown.spell}</strong>
                </span>
                <span className="deck-overview-type-chip">
                  フィールド <strong>{typeBreakdown.field}</strong>
                </span>
              </div>
            </div>

            <div className="deck-overview-stat-block">
              <div className="deck-overview-stat-label">カラー構成</div>
              {activeColors.length === 0 ? (
                <div style={{ fontSize: 12, color: '#64748b' }}>カード未採用</div>
              ) : (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                  {activeColors.map((c) => (
                    <span
                      key={c}
                      className="soul-pip"
                      style={{
                        borderColor: COLOR_META[c].hex,
                        fontSize: 11.5,
                        padding: '3px 8px',
                      }}
                    >
                      <span className="soul-dot" style={{ background: COLOR_META[c].hex }} />
                      {COLOR_META[c].jpColor} {colorBreakdown[c]}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="deck-overview-stat-block">
              <div className="deck-overview-stat-label">コストカーブ (0〜6+)</div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(7, 1fr)',
                  gap: 4,
                  alignItems: 'end',
                  height: 54,
                }}
              >
                {costCurve.map((cnt, cost) => (
                  <div key={cost} style={{ textAlign: 'center' }}>
                    <div
                      style={{
                        height:
                          cnt > 0
                            ? Math.max(4, Math.round((cnt / maxCostBucket) * 34))
                            : 0,
                        background: 'linear-gradient(180deg, #38bdf8, #4f46e5)',
                        borderRadius: '4px 4px 0 0',
                        margin: '0 auto',
                        width: '72%',
                      }}
                    />
                    <div style={{ fontSize: 10, color: '#cbd5e1', fontWeight: 700 }}>
                      {cost === 6 ? '6+' : cost}:{cnt}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Visual Card Grid */}
          {groupedDeckEntries.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '44px 16px',
                color: '#94a3b8',
                background: 'rgba(10, 15, 28, 0.5)',
                borderRadius: 12,
                border: '1px dashed rgba(148, 163, 184, 0.25)',
              }}
            >
              <p style={{ margin: '0 0 12px', fontSize: 14 }}>
                このデッキにはまだカードが入っていません。
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setViewMode('catalog')}
              >
                <ArrowLeft size={14} /> カードカタログから追加する
              </button>
            </div>
          ) : (
            <div className="deck-overview-grid">
              {groupedDeckEntries.map(({ card, count }) => {
                const owned = getOwnedCount(profile, card.id);
                const canAddMore =
                  count < 4 && count < owned && deckTotalCount < 40;
                return (
                  <div key={card.id} className="deck-overview-slot">
                    <div className="deck-overview-card-wrap">
                      <span
                        className="deck-qty-badge"
                        aria-label={`${card.name} 採用枚数 ${count}枚`}
                      >
                        ×{count}
                      </span>
                      <CardView
                        card={card}
                        inDeck={count > 0}
                        onClick={() => setZoomedCard(card)}
                        onZoom={() => setZoomedCard(card)}
                      />
                    </div>
                    <div className="deck-overview-controls">
                      <button
                        type="button"
                        className="deck-overview-qty-btn"
                        aria-label={`${card.name}を1枚減らす`}
                        onClick={() => removeCardFromDeck(card.id)}
                      >
                        −
                      </button>
                      <span className="deck-overview-qty-label">
                        {count} / 所持{owned}
                      </span>
                      <button
                        type="button"
                        className="deck-overview-qty-btn"
                        aria-label={`${card.name}を1枚増やす`}
                        disabled={!canAddMore}
                        onClick={() => addCardToDeck(card)}
                      >
                        ＋
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ================= CATALOG + SIDEBAR EDITOR ================= */
        <div className="deckbuilder-grid">
          {/* LEFT: CARD CATALOG */}
          <div className="glass-panel" style={{ padding: 14 }}>
            {/* Filters */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {ALL_COLOR_FILTERS.map((col) => {
                  const isActive = colorFilter === col;
                  const label =
                    col === 'all'
                      ? `すべて (${ALL_CARDS.length})`
                      : col === 'rainbow'
                      ? '無色'
                      : `${COLOR_META[col].jpColor} ${COLOR_META[col].className}`;
                  return (
                    <button
                      type="button"
                      key={col}
                      className={`btn btn-sm ${isActive ? 'btn-primary' : ''}`}
                      title={col !== 'all' ? COLOR_META[col].role : undefined}
                      style={
                        col !== 'all' && isActive
                          ? { borderColor: COLOR_META[col].hex }
                          : undefined
                      }
                      onClick={() => setColorFilter(col)}
                    >
                      {col !== 'all' && (
                        <span
                          className="soul-dot"
                          style={{
                            background:
                              col === 'rainbow' ? COLOR_META[col].bgGrad : COLOR_META[col].hex,
                          }}
                        />
                      )}
                      {label}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ position: 'relative', flex: '1 1 200px' }}>
                  <Search
                    size={14}
                    style={{
                      position: 'absolute',
                      left: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: '#94a3b8',
                    }}
                  />
                  <input
                    className="input-field"
                    style={{ width: '100%', paddingLeft: 30 }}
                    placeholder="カード名・効果テキストで検索..."
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                  />
                </div>

                <select
                  className="select-field"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as CardType | 'all')}
                >
                  <option value="all">種類: すべて</option>
                  <option value="unit">ユニット</option>
                  <option value="spell">スペル</option>
                  <option value="field">フィールド</option>
                </select>

                <select
                  className="select-field"
                  value={String(costFilter)}
                  onChange={(e) =>
                    setCostFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                  }
                >
                  <option value="all">コスト: すべて</option>
                  {[0, 1, 2, 3, 4, 5, 6, 10].map((c) => (
                    <option key={c} value={c}>
                      コスト {c}
                    </option>
                  ))}
                </select>

                <select
                  className="select-field"
                  aria-label="レア度フィルター"
                  value={rarityFilter}
                  onChange={(e) => setRarityFilter(e.target.value as Rarity | 'all')}
                >
                  <option value="all">レア度: すべて</option>
                  <option value="UR">UR</option>
                  <option value="SR">SR</option>
                  <option value="R">R</option>
                  <option value="C">C</option>
                </select>

                <select
                  className="select-field"
                  aria-label="カード並び替え"
                  data-testid="catalog-sort-select"
                  value={catalogSort}
                  onChange={(e) => setCatalogSort(e.target.value as CardSortOption)}
                >
                  {CARD_SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 12,
                    color: '#cbd5e1',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={onlyOwned}
                    onChange={(e) => setOnlyOwned(e.target.checked)}
                  />
                  所持のみ
                </label>

                <span style={{ fontSize: 12, color: '#94a3b8', marginLeft: 'auto' }}>
                  表示: {filteredCards.length}種
                </span>
              </div>
            </div>

            {/* Card Grid */}
            <div
              className="card-catalog-grid"
              data-testid="deck-catalog-grid"
              style={{ maxHeight: 680, overflowY: 'auto', padding: '16px 10px 18px' }}
            >
              {filteredCards.map((card) => {
                const owned = getOwnedCount(profile, card.id);
                const inDeckCount = deckCounts[card.id] ?? 0;
                const inCurrentDeck = isCardInCurrentDeck(deckCounts, card.id);
                const canAdd =
                  owned > inDeckCount && inDeckCount < 4 && deckTotalCount < 40;
                return (
                  <div key={card.id} style={{ position: 'relative' }}>
                    <CardView
                      card={card}
                      dimmed={owned === 0}
                      inDeck={inCurrentDeck}
                      ownedBadge={`所持${owned} / 採用${inDeckCount}`}
                      onClick={() => {
                        if (canAdd) addCardToDeck(card);
                      }}
                      onZoom={() => setZoomedCard(card)}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT: DECK EDITOR PANEL */}
          <div className="glass-panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <select
                className="select-field"
                aria-label="編集中のデッキを選択"
                data-testid="deck-selector"
                style={{ flex: 1 }}
                value={currentDeck?.id ?? ''}
                onChange={(e) => {
                  setSelectedDeckId(e.target.value);
                  onUpdateProfile({ ...profile, activeDeckId: e.target.value });
                }}
              >
                {profile.decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.cards.length}/40)
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-sm btn-primary" onClick={createNewDeck} title="新規デッキ作成">
                <Plus size={14} />
              </button>
              <button type="button" className="btn btn-sm" onClick={duplicateDeck} title="デッキ複製">
                <Copy size={14} />
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={profile.decks.length <= 1}
                onClick={deleteDeck}
                title="デッキ削除"
              >
                <Trash2 size={14} />
              </button>
            </div>

            {currentDeck && (
              <>
                <input
                  className="input-field"
                  value={currentDeck.name}
                  onChange={(e) =>
                    updateCurrentDeck((d) => ({ ...d, name: e.target.value }))
                  }
                  placeholder="デッキ名を入力"
                />

                {/* Prominent Sidebar Button to Visual Deck Overview */}
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%' }}
                  onClick={() => setViewMode('overview')}
                >
                  <LayoutGrid size={15} />
                  デッキ一覧を確認 ({deckTotalCount}/40)
                </button>

                {/* Validation badge */}
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 9,
                    background: validation.valid
                      ? 'rgba(16, 185, 129, 0.16)'
                      : 'rgba(244, 63, 94, 0.16)',
                    border: `1px solid ${
                      validation.valid ? 'rgba(52, 211, 153, 0.5)' : 'rgba(251, 113, 133, 0.5)'
                    }`,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {validation.valid ? (
                    <span style={{ color: '#6ee7b7', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <CheckCircle2 size={15} /> 対戦可能（40/40枚 OK）
                    </span>
                  ) : (
                    <span style={{ color: '#fda4af', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <AlertTriangle size={15} /> {validation.errors[0]}
                    </span>
                  )}
                </div>

                {!profile.unlockAllTestMode && currentOwnership.totalMissingCopies > 0 && (
                  <div className="deck-missing-notice">
                    <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                    <span>
                      未所持カードが <strong>{currentOwnership.totalMissingCopies}枚</strong>{' '}
                      含まれます（全カード解放モードONですぐ使用可）
                    </span>
                  </div>
                )}

                {/* Cost Curve */}
                <div
                  style={{
                    background: 'rgba(10, 15, 28, 0.7)',
                    padding: 10,
                    borderRadius: 10,
                    border: '1px solid rgba(148,163,184,0.15)',
                  }}
                >
                  <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 800, marginBottom: 6 }}>
                    コストカーブ ／ カラー構成
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(7, 1fr)',
                      gap: 4,
                      alignItems: 'end',
                      height: 54,
                    }}
                  >
                    {costCurve.map((cnt, cost) => (
                      <div key={cost} style={{ textAlign: 'center' }}>
                        <div
                          style={{
                            height: Math.min(34, cnt * 3),
                            background: 'linear-gradient(180deg, #38bdf8, #4f46e5)',
                            borderRadius: '4px 4px 0 0',
                            margin: '0 auto',
                            width: '72%',
                          }}
                        />
                        <div style={{ fontSize: 10, color: '#cbd5e1', fontWeight: 700 }}>
                          {cost === 6 ? '6+' : cost}:{cnt}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    {activeColors.map((c) => (
                      <span
                        key={c}
                        className="soul-pip"
                        style={{ borderColor: COLOR_META[c].hex }}
                      >
                        <span className="soul-dot" style={{ background: COLOR_META[c].hex }} />
                        {COLOR_META[c].jpColor} {colorBreakdown[c]}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Deck Card List Sort Header */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 800 }}>
                    デッキ内カード ({groupedDeckEntries.length}種)
                  </span>
                  <select
                    className="select-field"
                    aria-label="デッキ内カード並び替え"
                    data-testid="deck-sort-select"
                    style={{ padding: '4px 8px', fontSize: 11.5 }}
                    value={deckSort}
                    onChange={(e) => setDeckSort(e.target.value as CardSortOption)}
                  >
                    {DECK_SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Deck Card List */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    maxHeight: 420,
                    overflowY: 'auto',
                  }}
                >
                  {groupedDeckEntries.length === 0 ? (
                    <div style={{ color: '#64748b', fontSize: 12, textAlign: 'center', padding: 20 }}>
                      左のカード一覧をクリックしてデッキに追加してください
                    </div>
                  ) : (
                    groupedDeckEntries.map(({ card, count }) => (
                      <div
                        key={card.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '6px 9px',
                          borderRadius: 8,
                          background: 'rgba(15, 23, 42, 0.85)',
                          borderLeft: `4px solid ${COLOR_META[card.color].hex}`,
                          fontSize: 12,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 7,
                            minWidth: 0,
                            cursor: 'pointer',
                            flex: 1,
                          }}
                          onClick={() => setZoomedCard(card)}
                          title={`${card.name} の詳細を見る`}
                        >
                          <span
                            style={{
                              width: 20,
                              height: 20,
                              borderRadius: '50%',
                              background: '#1e3a8a',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 900,
                              fontSize: 11,
                              flexShrink: 0,
                            }}
                          >
                            {card.cost}
                          </span>
                          <span className={`rarity-badge rarity-${card.rarity}`} style={{ flexShrink: 0 }}>
                            {card.rarity}
                          </span>
                          <span
                            style={{
                              fontWeight: 700,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {card.name}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ padding: '2px 7px' }}
                            onClick={() => removeCardFromDeck(card.id)}
                          >
                            −
                          </button>
                          <span style={{ fontWeight: 900, width: 18, textAlign: 'center' }}>
                            {count}
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ padding: '2px 7px' }}
                            disabled={
                              count >= 4 ||
                              count >= getOwnedCount(profile, card.id) ||
                              deckTotalCount >= 40
                            }
                            onClick={() => addCardToDeck(card)}
                          >
                            ＋
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================= DECK CODE IMPORT MODAL ================= */}
      {importModalOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setImportModalOpen(false)}
        >
          <div
            className="modal-card deck-code-import-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header-bar">
              <h3 style={{ margin: 0, fontSize: 18, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Download size={18} color="#38bdf8" />
                デッキコードから読み込み
              </h3>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setImportModalOpen(false)}
              >
                <X size={14} /> 閉じる
              </button>
            </div>

            <p style={{ margin: '0 0 12px', fontSize: 12.5, color: '#cbd5e1', lineHeight: 1.55 }}>
              Discord等で共有されたデッキコード（<code>SE1:...</code>）を貼り付けてください。
              新規デッキとして追加するか、現在選択中のデッキに上書きできます。
            </p>

            <textarea
              className="input-field deck-code-textarea"
              rows={3}
              value={importInput}
              onChange={(e) => setImportInput(e.target.value)}
              placeholder="SE1:... のデッキコードをここに貼り付け"
              autoFocus
            />

            {/* Live validation & preview */}
            {decodedImportPreview && !decodedImportPreview.ok && (
              <div className="deck-import-error">
                <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                <span>{decodedImportPreview.error}</span>
              </div>
            )}

            {decodedImportPreview && decodedImportPreview.ok && (
              <div className="deck-import-preview">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                    marginBottom: 8,
                  }}
                >
                  <strong style={{ fontSize: 14, color: '#f8fafc' }}>
                    {decodedImportPreview.name ?? '（デッキ名なし）'}
                  </strong>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      color: decodedImportPreview.isCompleteDeck ? '#6ee7b7' : '#fde047',
                    }}
                  >
                    {decodedImportPreview.totalCount} / 40枚
                    {decodedImportPreview.isCompleteDeck ? ' (対戦可能)' : ' (未完成デッキ)'}
                  </span>
                </div>

                {/* Color breakdown preview */}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                  {[...BASE_COLORS, 'rainbow' as Color].map((col) => {
                    const cnt = decodedImportPreview.cards.filter(
                      (id) => CARD_MAP[id]?.color === col
                    ).length;
                    if (cnt === 0) return null;
                    return (
                      <span
                        key={col}
                        className="soul-pip"
                        style={{ borderColor: COLOR_META[col].hex }}
                      >
                        <span
                          className="soul-dot"
                          style={{
                            background:
                              col === 'rainbow' ? COLOR_META[col].bgGrad : COLOR_META[col].hex,
                          }}
                        />
                        {COLOR_META[col].jpColor} {cnt}
                      </span>
                    );
                  })}
                </div>

                {/* Missing owned cards info */}
                {importOwnershipPreview &&
                  importOwnershipPreview.totalMissingCopies > 0 &&
                  !profile.unlockAllTestMode && (
                    <div className="deck-missing-notice" style={{ marginTop: 8 }}>
                      <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                      <div>
                        <div>
                          未所持カードが{' '}
                          <strong>{importOwnershipPreview.totalMissingCopies}枚</strong>{' '}
                          含まれます（全カード解放モードONですぐ使用可）。そのまま取り込めます。
                        </div>
                        <div style={{ fontSize: 11, color: '#fde68a', marginTop: 3 }}>
                          不足例:{' '}
                          {importOwnershipPreview.missingEntries
                            .slice(0, 4)
                            .map((m) => `${m.card.name}(不足${m.short})`)
                            .join(' / ')}
                          {importOwnershipPreview.missingEntries.length > 4
                            ? ` ほか${importOwnershipPreview.missingEntries.length - 4}種`
                            : ''}
                        </div>
                      </div>
                    </div>
                  )}
              </div>
            )}

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 8,
                flexWrap: 'wrap',
                marginTop: 14,
              }}
            >
              <button
                type="button"
                className="btn"
                disabled={!decodedImportPreview?.ok || !currentDeck}
                onClick={() => handleImportDeck('overwrite')}
              >
                現在のデッキに上書き
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!decodedImportPreview?.ok}
                onClick={() => handleImportDeck('new')}
              >
                <Plus size={15} /> 新規デッキとして読み込み
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= ZOOMED CARD DETAIL MODAL ================= */}
      {zoomedCard &&
        (() => {
          const meta = COLOR_META[zoomedCard.color];
          const req = getEffectiveSoulReq(zoomedCard);
          const reqCols = BASE_COLORS.filter((c) => (req[c] ?? 0) > 0);
          const owned = getOwnedCount(profile, zoomedCard.id);
          const inDeck = deckCounts[zoomedCard.id] ?? 0;
          const canAddMore =
            inDeck < 4 && inDeck < owned && deckTotalCount < 40;

          return (
            <div
              className="modal-backdrop zoom-modal-backdrop"
              onClick={() => setZoomedCard(null)}
            >
              <div
                className="modal-card zoom-modal-card"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="modal-header-bar">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12, fontWeight: 800, color: meta.hex }}>
                      {zoomedCard.cardClass === meta.label
                        ? meta.label
                        : `${zoomedCard.cardClass} / ${meta.label}`}
                    </span>
                    <span className="card-type-pill">{CARD_TYPE_LABEL[zoomedCard.type]}</span>
                    <span className={`rarity-badge rarity-${zoomedCard.rarity}`}>
                      {zoomedCard.rarity}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setZoomedCard(null)}
                  >
                    <X size={14} /> 閉じる
                  </button>
                </div>

                <div className="zoom-modal-layout">
                  <div className="zoom-card-showcase">
                    <div className="zoom-card-scale">
                      <CardView
                        card={zoomedCard}
                        inDeck={isCardInCurrentDeck(deckCounts, zoomedCard.id)}
                      />
                    </div>
                  </div>

                  <div>
                    <h2 style={{ margin: '0 0 8px', fontSize: 22, lineHeight: 1.25 }}>
                      {zoomedCard.name}
                    </h2>

                    <div
                      style={{
                        display: 'flex',
                        gap: 12,
                        flexWrap: 'wrap',
                        fontSize: 13,
                        fontWeight: 800,
                        color: '#e2e8f0',
                        alignItems: 'center',
                      }}
                    >
                      <span>コスト: {zoomedCard.cost}</span>
                      {zoomedCard.type === 'unit' && (
                        <span className="power-badge" style={{ marginLeft: 0 }}>
                          P {zoomedCard.power ?? 0}
                        </span>
                      )}
                      {reqCols.length > 0 && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          必要ソウル:
                          {reqCols.map((c) => (
                            <span
                              key={c}
                              className="soul-pip"
                              style={{ borderColor: COLOR_META[c].hex, fontSize: 11 }}
                            >
                              <span
                                className="soul-dot"
                                style={{ background: COLOR_META[c].hex }}
                              />
                              {COLOR_META[c].jpColor}
                              {req[c]}
                            </span>
                          ))}
                        </span>
                      )}
                    </div>

                    {zoomedCard.keywords.length > 0 && (
                      <div className="keyword-chips" style={{ marginTop: 10 }}>
                        {zoomedCard.keywords.map((kw) => (
                          <span
                            key={kw}
                            className={`keyword-chip ${
                              kw === 'ブロッカー'
                                ? 'blocker'
                                : kw === '速攻'
                                ? 'haste'
                                : kw === 'オーバーフロー'
                                ? 'overflow'
                                : ''
                            }`}
                            style={{ fontSize: 11, padding: '2px 7px' }}
                          >
                            {kw === 'ブロッカー'
                              ? '🛡ブロッカー'
                              : kw === '速攻'
                              ? '⚡速攻'
                              : '✦オーバーフロー'}
                          </span>
                        ))}
                      </div>
                    )}

                    <div
                      style={{
                        marginTop: 12,
                        padding: 12,
                        borderRadius: 10,
                        background: 'rgba(5, 8, 18, 0.78)',
                        border: '1px solid rgba(148, 163, 184, 0.25)',
                        fontSize: 13.5,
                        lineHeight: 1.65,
                        color: '#f1f5f9',
                      }}
                    >
                      {zoomedCard.text}
                    </div>

                    {zoomedCard.flavor && (
                      <div
                        style={{
                          marginTop: 8,
                          fontSize: 12,
                          fontStyle: 'italic',
                          color: '#94a3b8',
                        }}
                      >
                        “{zoomedCard.flavor}”
                      </div>
                    )}

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                        marginTop: 14,
                        padding: '10px 12px',
                        borderRadius: 10,
                        background: 'rgba(15, 23, 42, 0.85)',
                        border: '1px solid rgba(148, 163, 184, 0.22)',
                      }}
                    >
                      <span style={{ fontSize: 12.5, fontWeight: 800, color: '#cbd5e1' }}>
                        所持: {owned}枚 ／ デッキ採用: {inDeck}枚
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={inDeck <= 0}
                          onClick={() => removeCardFromDeck(zoomedCard.id)}
                        >
                          − 1枚減らす
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={!canAddMore}
                          onClick={() => addCardToDeck(zoomedCard)}
                        >
                          ＋ 1枚追加
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
};
