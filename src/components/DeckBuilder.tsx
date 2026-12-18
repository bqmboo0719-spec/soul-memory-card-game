import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Plus,
  Search,
  Trash2,
  Unlock,
  AlertTriangle,
} from 'lucide-react';
import { ALL_CARDS, CARD_MAP } from '../../shared/cards';
import { validateDeck } from '../../shared/engine';
import {
  BASE_COLORS,
  CardDef,
  CardType,
  Color,
  COLOR_META,
} from '../../shared/types';
import { getOwnedCount, PlayerProfile, SavedDeck } from '../store/collection';
import { CardView } from './CardView';

interface DeckBuilderProps {
  profile: PlayerProfile;
  onUpdateProfile: (next: PlayerProfile) => void;
}

const ALL_COLOR_FILTERS: Array<Color | 'all'> = [
  'all',
  'red',
  'blue',
  'green',
  'pink',
  'white',
  'black',
];

export const DeckBuilder: React.FC<DeckBuilderProps> = ({
  profile,
  onUpdateProfile,
}) => {
  const [selectedDeckId, setSelectedDeckId] = useState<string>(
    profile.activeDeckId || profile.decks[0]?.id || ''
  );
  const [colorFilter, setColorFilter] = useState<Color | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<CardType | 'all'>('all');
  const [costFilter, setCostFilter] = useState<number | 'all'>('all');
  const [searchText, setSearchText] = useState('');
  const [onlyOwned, setOnlyOwned] = useState(false);

  const currentDeck: SavedDeck | undefined =
    profile.decks.find((d) => d.id === selectedDeckId) ?? profile.decks[0];

  const deckCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const id of currentDeck?.cards ?? []) {
      map[id] = (map[id] ?? 0) + 1;
    }
    return map;
  }, [currentDeck]);

  const validation = useMemo(
    () => validateDeck(currentDeck?.cards ?? []),
    [currentDeck]
  );

  const filteredCards = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return ALL_CARDS.filter((c) => {
      if (colorFilter !== 'all' && c.color !== colorFilter) return false;
      if (typeFilter !== 'all' && c.type !== typeFilter) return false;
      if (costFilter !== 'all' && c.cost !== costFilter) return false;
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
  }, [colorFilter, costFilter, onlyOwned, profile, searchText, typeFilter]);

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

  // Cost curve & Color summary
  const costCurve = useMemo(() => {
    const buckets = [0, 0, 0, 0, 0, 0, 0];
    for (const id of currentDeck?.cards ?? []) {
      const c = CARD_MAP[id];
      if (c) buckets[Math.min(6, c.cost)]++;
    }
    return buckets;
  }, [currentDeck]);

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

  const groupedDeckEntries = useMemo(() => {
    return Object.entries(deckCounts)
      .map(([id, count]) => ({ card: CARD_MAP[id], count }))
      .filter((e) => e.card)
      .sort((a, b) => a.card.cost - b.card.cost || a.card.id.localeCompare(b.card.id));
  }, [deckCounts]);

  return (
    <div className="page-container">
      {/* Header & Unlock-All Test Toggle */}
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
          <h2 style={{ margin: 0, fontSize: 20 }}>🃏 デッキ構築（全{ALL_CARDS.length}種・自由混色・40枚制）</h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#94a3b8' }}>
            6色すべて自由に混色可能。同一カードは最大4枚まで。カードをクリックするとデッキに追加できます。
          </p>
        </div>

        <button
          className={`btn ${profile.unlockAllTestMode ? 'btn-gold' : ''}`}
          onClick={() =>
            onUpdateProfile({
              ...profile,
              unlockAllTestMode: !profile.unlockAllTestMode,
            })
          }
          title="ONにすると全120種（破壊神ギガブレイズ・インフェルノ・サモン含む）を各4枚所持扱いで即テストできます"
        >
          <Unlock size={15} />
          全カード解放（テスト用）: {profile.unlockAllTestMode ? 'ON' : 'OFF'}
        </button>
      </div>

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
                    : `${COLOR_META[col].jpColor} ${COLOR_META[col].className}`;
                return (
                  <button
                    key={col}
                    className={`btn btn-sm ${isActive ? 'btn-primary' : ''}`}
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
                        style={{ background: COLOR_META[col].hex }}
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
                {[0, 1, 2, 3, 4, 5, 10].map((c) => (
                  <option key={c} value={c}>
                    コスト {c}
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
            style={{ maxHeight: 680, overflowY: 'auto', padding: '6px 2px' }}
          >
            {filteredCards.map((card) => {
              const owned = getOwnedCount(profile, card.id);
              const inDeck = deckCounts[card.id] ?? 0;
              const canAdd =
                owned > inDeck && inDeck < 4 && (currentDeck?.cards.length ?? 0) < 40;
              return (
                <div key={card.id} style={{ position: 'relative' }}>
                  <CardView
                    card={card}
                    dimmed={owned === 0}
                    playable={inDeck > 0}
                    ownedBadge={`所持${owned} / 採用${inDeck}`}
                    onClick={() => {
                      if (canAdd) addCardToDeck(card);
                    }}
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
            <button className="btn btn-sm btn-primary" onClick={createNewDeck} title="新規デッキ作成">
              <Plus size={14} />
            </button>
            <button className="btn btn-sm" onClick={duplicateDeck} title="デッキ複製">
              <Copy size={14} />
            </button>
            <button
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
                        {cost}:{cnt}
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  {[...BASE_COLORS, 'rainbow' as Color]
                    .filter((c) => colorBreakdown[c] > 0)
                    .map((c) => (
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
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
                        <span
                          style={{
                            fontWeight: 700,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={card.text}
                        >
                          {card.name}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                        <button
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
                          className="btn btn-sm"
                          style={{ padding: '2px 7px' }}
                          disabled={
                            count >= 4 ||
                            count >= getOwnedCount(profile, card.id) ||
                            currentDeck.cards.length >= 40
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
    </div>
  );
};
