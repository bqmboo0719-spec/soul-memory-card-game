import React, { useEffect, useMemo, useState } from 'react';
import { Coins, Info, Layers, PackageOpen, Sparkles, Ticket, X } from 'lucide-react';
import { CardDef, COLOR_META, Rarity } from '../../shared/types';
import {
  buyPackWithTicketOrCoins,
  formatDropRatePercent,
  getCollectionStats,
  getPackDropRates,
  getPackTickets,
  getTotalPackTickets,
  MULTI_PACK_COUNT,
  MULTI_PACK_PRICE,
  PACK_CATALOG,
  PACK_INFO_MAP,
  PACK_PRICE,
  PackType,
  PlayerProfile,
} from '../store/collection';
import { useCardInspectGestures, useCardInspector } from './CardInspectorContext';
import { OpeningPackItem, PackOpeningModal } from './PackOpeningModal';

interface ShopViewProps {
  profile: PlayerProfile;
  onUpdateProfile: (next: PlayerProfile) => void;
  onTenPackOpened?: () => void;
  initialRateModalPack?: PackType | null;
}

interface ShopOpeningSession {
  sessionId: number;
  packId: PackType;
  count: number;
  packs: OpeningPackItem[];
}

interface DropRateCardRowProps {
  card: CardDef;
  perCardNormalRate: number;
  perCardGuaranteedRate: number;
}

const DropRateCardRow: React.FC<DropRateCardRowProps> = ({
  card,
  perCardNormalRate,
  perCardGuaranteedRate,
}) => {
  const { inspectCard } = useCardInspector();
  const inspectGestures = useCardInspectGestures({
    getRequest: (fromLongPress) => ({
      card,
      fromLongPress,
    }),
  });

  return (
    <div
      className="pack-rate-card-row"
      data-inspectable="true"
      title={`${card.name} の効果詳細を見る（クリック・長押し・右クリック）`}
      onClick={(e) => {
        if (inspectGestures.consumeSuppressedClick()) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        inspectCard({ card, fromLongPress: false });
      }}
      onPointerDown={inspectGestures.onPointerDown}
      onPointerMove={inspectGestures.onPointerMove}
      onPointerUp={inspectGestures.onPointerUp}
      onPointerCancel={inspectGestures.onPointerCancel}
      onPointerLeave={inspectGestures.onPointerLeave}
      onContextMenu={inspectGestures.onContextMenu}
    >
      <div className="pack-rate-card-info">
        <span
          className="soul-dot"
          style={{
            background:
              card.color === 'rainbow'
                ? COLOR_META[card.color].bgGrad
                : COLOR_META[card.color].hex,
            flexShrink: 0,
          }}
        />
        <span className="pack-rate-card-cost">C{card.cost}</span>
        <span className="pack-rate-card-name">{card.name}</span>
      </div>
      <div className="pack-rate-card-odds">
        <span>通常 {perCardNormalRate.toFixed(3)}%</span>
        <span>
          確定{' '}
          {perCardGuaranteedRate > 0 ? `${perCardGuaranteedRate.toFixed(3)}%` : '—'}
        </span>
      </div>
    </div>
  );
};

export const ShopView: React.FC<ShopViewProps> = ({
  profile,
  onUpdateProfile,
  onTenPackOpened,
  initialRateModalPack = null,
}) => {
  const [openingSession, setOpeningSession] = useState<ShopOpeningSession | null>(null);
  const [rateModalPack, setRateModalPack] = useState<PackType | null>(initialRateModalPack);
  const [rateRarityFilter, setRateRarityFilter] = useState<'ALL' | Rarity>('ALL');
  const { isOpen: isInspectorOpen } = useCardInspector();

  const stats = getCollectionStats(profile);
  const totalTickets = getTotalPackTickets(profile);

  const packRatesMap = useMemo(
    () =>
      Object.fromEntries(
        PACK_CATALOG.map((p) => [p.id, getPackDropRates(p.id)])
      ) as Record<PackType, ReturnType<typeof getPackDropRates>>,
    []
  );

  useEffect(() => {
    if (!rateModalPack) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isInspectorOpen) {
        setRateModalPack(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rateModalPack, isInspectorOpen]);

  const handleBuyPacks = (packId: PackType, count: number) => {
    const res = buyPackWithTicketOrCoins(profile, packId, count);
    if (!res) return;
    onUpdateProfile(res.nextProfile);
    if (count >= MULTI_PACK_COUNT) {
      onTenPackOpened?.();
    }
    const info = PACK_INFO_MAP[packId];
    const openingPacks: OpeningPackItem[] = res.packs.map((p) => ({
      packType: p.packType,
      packName: p.packName,
      shortName: p.shortName,
      subtitle: info.subtitle,
      gradient: p.gradient,
      border: p.border,
      pulled: p.pulled,
    }));
    setOpeningSession((prev) => ({
      sessionId: (prev?.sessionId ?? 0) + 1,
      packId,
      count,
      packs: openingPacks,
    }));
  };

  const activeRateDetail = rateModalPack ? packRatesMap[rateModalPack] : null;
  const activeRatePackInfo = rateModalPack ? PACK_INFO_MAP[rateModalPack] : null;

  return (
    <div className="page-container">
      <div
        className="glass-panel"
        style={{
          padding: '16px 20px',
          marginBottom: 18,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 21 }}>
            <PackageOpen size={20} style={{ verticalAlign: 'middle', marginRight: 8 }} />
            カードパックショップ
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#94a3b8' }}>
            1パック <strong>{PACK_PRICE}コイン</strong> ／ {MULTI_PACK_COUNT}パック{' '}
            <strong>{MULTI_PACK_PRICE}コイン</strong>
            （1パック5枚入り・5枚目は R 以上確定！）。CPUバトルや螺旋の塔でコインを稼いで全{stats.totalCards}種をコンプリートしよう！
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 13, color: '#cbd5e1' }}>
            図鑑コンプ率:{' '}
            <strong style={{ color: '#38bdf8' }}>
              {stats.uniqueOwned} / {stats.totalCards}種 (
              {Math.round((stats.uniqueOwned / stats.totalCards) * 100)}%)
            </strong>
          </div>
          {totalTickets > 0 && (
            <span className="ticket-pill" data-testid="shop-total-tickets">
              <Ticket size={14} /> チケット合計 {totalTickets}パック
            </span>
          )}
          <span className="coin-pill">
            <Coins size={15} /> {profile.coins.toLocaleString()} コイン
          </span>
        </div>
      </div>

      {/* Pack Shelf */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(275px, 1fr))',
          gap: 16,
        }}
      >
        {PACK_CATALOG.map((pack) => {
          const rates = packRatesMap[pack.id];
          const tickets = getPackTickets(profile, pack.id);
          const canUseSingleTicket = tickets >= 1;
          const canUseMultiTicket = tickets >= MULTI_PACK_COUNT;
          return (
            <div
              key={pack.id}
              className={`shop-pack-card ${tickets > 0 ? 'has-tickets' : ''}`}
              data-pack-id={pack.id}
              style={{
                background: pack.gradient,
                border: `2px solid ${pack.border}`,
                borderRadius: 16,
                padding: 20,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 14,
                boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
              }}
            >
              <div>
                {tickets > 0 && (
                  <div className="pack-ticket-badge" data-testid={`pack-ticket-badge-${pack.id}`}>
                    <Ticket size={13} />
                    <span>🎟️ 所持チケット: {tickets}パック</span>
                  </div>
                )}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    flexWrap: 'wrap',
                    marginBottom: 8,
                  }}
                >
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: 11,
                      fontWeight: 800,
                      padding: '3px 8px',
                      borderRadius: 999,
                      background: 'rgba(0,0,0,0.45)',
                    }}
                  >
                    <Sparkles size={12} color="#fde047" /> 5枚封入・5枚目 R 以上確定
                  </div>
                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 800,
                      padding: '2px 7px',
                      borderRadius: 999,
                      background: 'rgba(15, 23, 42, 0.6)',
                      color: '#cbd5e1',
                    }}
                  >
                    収録 {rates.totalCardsInPool}種
                  </span>
                </div>
                <h3 style={{ margin: '0 0 6px', fontSize: 18 }}>{pack.name}</h3>
                <p style={{ margin: 0, fontSize: 12.5, color: '#e2e8f0', lineHeight: 1.45 }}>
                  {pack.subtitle}
                </p>

                {/* Drop Rate Summary Box */}
                <div
                  className="pack-rate-summary"
                  aria-label={`${pack.name}の提供割合サマリー`}
                >
                  <div className="pack-rate-summary-head">
                    <span>提供割合（排出確率）</span>
                    <button
                      type="button"
                      className="pack-rate-detail-link"
                      onClick={() => setRateModalPack(pack.id)}
                    >
                      <Info size={12} /> 提供割合・詳細
                    </button>
                  </div>

                  <div className="pack-rate-slot-block">
                    <span className="pack-rate-slot-label">通常枠 (1〜4枚目)</span>
                    <div className="pack-rate-pills">
                      {rates.orderedRarities.map((r) => (
                        <span
                          key={r.rarity}
                          className={`pack-rate-pill rate-${r.rarity.toLowerCase()}`}
                        >
                          <strong>{r.rarity}</strong> {formatDropRatePercent(r.normalSlotRate, 1)}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="pack-rate-slot-block">
                    <span className="pack-rate-slot-label">5枚目 (R以上確定)</span>
                    <div className="pack-rate-pills">
                      {rates.orderedRarities
                        .filter((r) => r.guaranteedSlotRate > 0)
                        .map((r) => (
                          <span
                            key={r.rarity}
                            className={`pack-rate-pill rate-${r.rarity.toLowerCase()}`}
                          >
                            <strong>{r.rarity}</strong>{' '}
                            {formatDropRatePercent(r.guaranteedSlotRate, 1)}
                          </span>
                        ))}
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {canUseSingleTicket ? (
                  <button
                    type="button"
                    className="btn btn-ticket"
                    onClick={() => handleBuyPacks(pack.id, 1)}
                  >
                    <Ticket size={15} /> チケットで1パック開封（無料）
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-gold"
                    disabled={profile.coins < PACK_PRICE}
                    onClick={() => handleBuyPacks(pack.id, 1)}
                  >
                    <Coins size={15} /> 1パック開封 ({PACK_PRICE}コイン)
                  </button>
                )}
                {canUseMultiTicket ? (
                  <button
                    type="button"
                    className="btn btn-ticket-multi"
                    onClick={() => handleBuyPacks(pack.id, MULTI_PACK_COUNT)}
                  >
                    <Layers size={15} /> チケットで{MULTI_PACK_COUNT}パック開封（無料）
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={profile.coins < MULTI_PACK_PRICE}
                    onClick={() => handleBuyPacks(pack.id, MULTI_PACK_COUNT)}
                  >
                    <Layers size={15} /> {MULTI_PACK_COUNT}パック開封 ({MULTI_PACK_PRICE}コイン)
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm pack-rate-modal-btn"
                  onClick={() => setRateModalPack(pack.id)}
                >
                  <Info size={13} /> 提供割合・収録カード一覧を見る
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Drop Rate Details Modal */}
      {activeRateDetail && activeRatePackInfo && (
        <div
          className="modal-backdrop"
          data-testid="pack-rate-modal"
          role="dialog"
          aria-modal="true"
          aria-label={`${activeRateDetail.packName} 提供割合詳細`}
          onClick={() => setRateModalPack(null)}
        >
          <div
            className="modal-card pack-rate-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header-bar">
              <div>
                <h3 style={{ margin: 0, fontSize: 18, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Info size={18} color="#38bdf8" />
                  提供割合・排出確率詳細
                </h3>
                <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 3 }}>
                  {activeRateDetail.packName}（全{activeRateDetail.totalCardsInPool}種収録 ／ 1パック
                  {activeRateDetail.cardsPerPack}枚入り）
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setRateModalPack(null)}
              >
                <X size={14} /> 閉じる
              </button>
            </div>

            {/* Pack Switcher Tabs */}
            <div className="pack-rate-tabs" role="tablist" aria-label="パック切り替え">
              {PACK_CATALOG.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={p.id === activeRateDetail.packType}
                  className={`btn btn-sm ${p.id === activeRateDetail.packType ? 'btn-primary' : ''}`}
                  style={
                    p.id === activeRateDetail.packType
                      ? { borderColor: p.border }
                      : undefined
                  }
                  onClick={() => {
                    setRateModalPack(p.id);
                    setRateRarityFilter('ALL');
                  }}
                >
                  {p.shortName}
                </button>
              ))}
            </div>

            {/* Dedicated Scrollable Modal Body (prevents flex squishing & vertical clipping) */}
            <div className="pack-rate-modal-body" data-testid="pack-rate-modal-body">
              {/* Section 1: Rarity Summary Table */}
              <div className="pack-rate-section">
                <div className="pack-rate-section-title">
                  レアリティ別 提供割合（{activeRatePackInfo.name}）
                </div>
                <div className="pack-rate-table-wrap">
                  <table className="pack-rate-table">
                    <thead>
                      <tr>
                        <th>レア度</th>
                        <th>収録種数</th>
                        <th>通常枠 (1〜4枚目)</th>
                        <th>1枚あたり (通常)</th>
                        <th>5枚目 (R以上確定)</th>
                        <th>1枚あたり (確定)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeRateDetail.orderedRarities.map((row) => (
                        <tr key={row.rarity}>
                          <td>
                            <span className={`rarity-badge rarity-${row.rarity}`}>
                              {row.rarity}
                            </span>
                          </td>
                          <td>{row.cardCount}種</td>
                          <td className="rate-num">
                            {formatDropRatePercent(row.normalSlotRate, 1)}
                          </td>
                          <td className="rate-num rate-sub">
                            {row.perCardNormalRate > 0
                              ? `${row.perCardNormalRate.toFixed(3)}%`
                              : '—'}
                          </td>
                          <td className="rate-num">
                            {formatDropRatePercent(row.guaranteedSlotRate, 1)}
                          </td>
                          <td className="rate-num rate-sub">
                            {row.perCardGuaranteedRate > 0
                              ? `${row.perCardGuaranteedRate.toFixed(3)}%`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>合計</td>
                        <td>{activeRateDetail.totalCardsInPool}種</td>
                        <td className="rate-num">
                          {formatDropRatePercent(activeRateDetail.normalSlotTotal, 1)}
                        </td>
                        <td className="rate-num rate-sub">—</td>
                        <td className="rate-num">
                          {formatDropRatePercent(activeRateDetail.guaranteedSlotTotal, 1)}
                        </td>
                        <td className="rate-num rate-sub">—</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Section 2: Per-Card Drop Rates Grouped by Rarity */}
              <div className="pack-rate-section">
                <div className="pack-rate-section-head">
                  <div className="pack-rate-section-title">
                    収録カード別 1枚あたり排出率
                  </div>
                  <div
                    className="pack-rate-rarity-filters"
                    role="tablist"
                    aria-label="レアリティ絞り込み"
                  >
                    {(['ALL', 'UR', 'SR', 'R', 'C'] as const).map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        role="tab"
                        aria-selected={rateRarityFilter === tier}
                        className={`pack-rate-rarity-tab ${
                          rateRarityFilter === tier ? 'is-active' : ''
                        } ${tier !== 'ALL' ? `tier-${tier.toLowerCase()}` : ''}`}
                        onClick={() => setRateRarityFilter(tier)}
                      >
                        {tier === 'ALL' ? 'すべて' : tier}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="pack-rate-card-groups">
                  {activeRateDetail.orderedRarities
                    .filter((group) => rateRarityFilter === 'ALL' || group.rarity === rateRarityFilter)
                    .map((group) => (
                      <div
                        key={group.rarity}
                        className="pack-rate-card-group"
                        data-rate-rarity-group={group.rarity}
                      >
                        <div className="pack-rate-group-header">
                          <span className={`rarity-badge rarity-${group.rarity}`}>
                            {group.rarity}
                          </span>
                          <span className="pack-rate-group-meta">
                            {group.cardCount}種 ／ 通常枠 合計
                            {formatDropRatePercent(group.normalSlotRate, 1)}（1枚あたり{' '}
                            {group.perCardNormalRate.toFixed(3)}%）／ 確定枠 合計
                            {formatDropRatePercent(group.guaranteedSlotRate, 1)}
                            {group.perCardGuaranteedRate > 0
                              ? `（1枚あたり ${group.perCardGuaranteedRate.toFixed(3)}%）`
                              : ''}
                          </span>
                        </div>
                        <div className="pack-rate-card-list">
                          {group.cards.map((card) => (
                            <DropRateCardRow
                              key={card.id}
                              card={card}
                              perCardNormalRate={group.perCardNormalRate}
                              perCardGuaranteedRate={group.perCardGuaranteedRate}
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
              </div>

              <div className="pack-rate-footnote">
                <div>
                  ※ 1〜4枚目は通常枠、5枚目はR以上確定枠として各枠ごとに独立抽選されます（同一パック内で同じカードが重複して排出される場合があります）。
                </div>
                <div>
                  ※ 同一レアリティ内の収録カードはすべて均等確率で抽選されます。1枚あたりの数値は小数点第4位を四捨五入して表示しています。
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Theatrical Pack Opening Modal */}
      {openingSession && (() => {
        const remainingSessionTickets = getPackTickets(profile, openingSession.packId);
        const canBuyAgainWithTicket = remainingSessionTickets >= openingSession.count;
        const buyAgainLabel = canBuyAgainWithTicket
          ? openingSession.count === 1
            ? `チケットでもう一度引く（無料・残り${remainingSessionTickets}）`
            : `チケットでもう一度${openingSession.count}パック引く（無料・残り${remainingSessionTickets}）`
          : openingSession.count === 1
          ? `もう一度引く (${PACK_PRICE}コイン)`
          : `もう一度${openingSession.count}パック引く (${PACK_PRICE * openingSession.count}コイン)`;
        const buyAgainDisabled =
          !canBuyAgainWithTicket && profile.coins < PACK_PRICE * openingSession.count;

        return (
          <PackOpeningModal
            key={openingSession.sessionId}
            packs={openingSession.packs}
            contextLabel="パックショップ"
            onClose={() => setOpeningSession(null)}
            onBuyAgain={() => handleBuyPacks(openingSession.packId, openingSession.count)}
            buyAgainLabel={buyAgainLabel}
            buyAgainDisabled={buyAgainDisabled}
          />
        );
      })()}
    </div>
  );
};
