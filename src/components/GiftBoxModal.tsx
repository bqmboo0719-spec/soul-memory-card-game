import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Gift,
  History,
  Inbox,
  PackageOpen,
  Sparkles,
  Ticket,
  X,
} from 'lucide-react';
import { GiftRewards, PACK_INFO_MAP, PackType } from '../store/collection';
import { ClaimedGiftRecord, getClaimedGiftHistory, getUnclaimedGifts, OfficialGift } from '../store/gifts';

export interface GiftClaimNotice {
  title: string;
  coins: number;
  packTickets: Partial<Record<PackType, number>>;
}

export interface GiftBoxModalProps {
  claimedRecords: ClaimedGiftRecord[];
  tutorialCompleted: boolean;
  onClaimGift: (giftId: string) => GiftClaimNotice | null;
  onClaimAll: () => GiftClaimNotice | null;
  onOpenShop: () => void;
  onClose: () => void;
  initialTab?: 'unclaimed' | 'history';
  initialNotice?: GiftClaimNotice | null;
}

function formatClaimedDate(ts: number): string {
  try {
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${y}/${m}/${day} ${hh}:${mm}`;
  } catch {
    return '';
  }
}

function hasPackTickets(tickets?: Partial<Record<PackType, number>>): boolean {
  if (!tickets) return false;
  return Object.values(tickets).some((v) => typeof v === 'number' && v > 0);
}

function getTotalTicketsCount(tickets?: Partial<Record<PackType, number>>): number {
  if (!tickets) return 0;
  return Object.values(tickets).reduce((sum, v) => sum + (typeof v === 'number' && v > 0 ? v : 0), 0);
}

const RewardPills: React.FC<{ rewards: GiftRewards }> = ({ rewards }) => {
  const ticketEntries = Object.entries(rewards.packTickets ?? {}).filter(
    ([, qty]) => typeof qty === 'number' && qty > 0
  ) as Array<[PackType, number]>;

  return (
    <div className="gift-reward-pills">
      {ticketEntries.map(([packId, qty]) => {
        const packInfo = PACK_INFO_MAP[packId];
        return (
          <span key={packId} className="gift-reward-pill is-ticket">
            <Ticket size={13} />
            <span>
              {packInfo ? packInfo.shortName : packId}チケット ×{qty}
            </span>
          </span>
        );
      })}
      {rewards.coins && rewards.coins > 0 && (
        <span className="gift-reward-pill is-coin">
          <Coins size={13} />
          <span>{rewards.coins.toLocaleString()} コイン</span>
        </span>
      )}
    </div>
  );
};

export const GiftBoxModal: React.FC<GiftBoxModalProps> = ({
  claimedRecords,
  tutorialCompleted,
  onClaimGift,
  onClaimAll,
  onOpenShop,
  onClose,
  initialTab = 'unclaimed',
  initialNotice = null,
}) => {
  const [tab, setTab] = useState<'unclaimed' | 'history'>(initialTab);
  const [notice, setNotice] = useState<GiftClaimNotice | null>(initialNotice);

  const unclaimedGifts: OfficialGift[] = getUnclaimedGifts(claimedRecords, { tutorialCompleted });
  const historyEntries = getClaimedGiftHistory(claimedRecords);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSingleClaim = (giftId: string) => {
    const res = onClaimGift(giftId);
    if (res) {
      setNotice(res);
    }
  };

  const handleClaimAll = () => {
    const res = onClaimAll();
    if (res) {
      setNotice(res);
    }
  };

  const noticeHasTickets = hasPackTickets(notice?.packTickets);
  const noticeTotalTickets = getTotalTicketsCount(notice?.packTickets);

  return (
    <div
      className="modal-backdrop"
      data-testid="gift-box-modal"
      role="dialog"
      aria-modal="true"
      aria-label="運営プレゼントボックス"
      onClick={onClose}
    >
      <div
        className="modal-card gift-box-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-header-bar gift-box-header">
          <div>
            <h2 style={{ margin: 0, fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Gift size={20} color="#fbbf24" />
              プレゼントボックス
            </h2>
            <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 3 }}>
              運営からの配布プレゼントや達成報酬を受け取れます
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="プレゼントボックスを閉じる"
            onClick={onClose}
          >
            <X size={14} /> 閉じる
          </button>
        </div>

        {/* Claim Confirmation Toast / Banner */}
        {notice && (
          <div className="gift-claim-banner" data-testid="gift-claim-banner">
            <div className="gift-claim-banner-body">
              <div className="gift-claim-banner-title">
                <CheckCircle2 size={17} color="#34d399" />
                <span>{notice.title}を受け取りました！</span>
              </div>
              <div className="gift-claim-banner-sub">
                {noticeTotalTickets > 0 && (
                  <span>🎟️ パックチケット ×{noticeTotalTickets}パック</span>
                )}
                {noticeTotalTickets > 0 && notice.coins > 0 && <span> ／ </span>}
                {notice.coins > 0 && <span>🪙 {notice.coins.toLocaleString()} コイン</span>}
              </div>
            </div>
            {noticeHasTickets && (
              <button
                type="button"
                className="btn btn-gold btn-sm gift-shop-shortcut-btn"
                onClick={() => {
                  onClose();
                  onOpenShop();
                }}
              >
                <PackageOpen size={14} /> パックショップで今すぐ10連開封する！
              </button>
            )}
          </div>
        )}

        {/* Tabs + Claim All Bar */}
        <div className="gift-box-toolbar">
          <div className="gift-box-tabs" role="tablist" aria-label="プレゼントボックス切り替え">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'unclaimed'}
              className={`btn btn-sm ${tab === 'unclaimed' ? 'btn-primary' : ''}`}
              onClick={() => setTab('unclaimed')}
            >
              <Inbox size={14} /> 未受取 ({unclaimedGifts.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'history'}
              className={`btn btn-sm ${tab === 'history' ? 'btn-primary' : ''}`}
              onClick={() => setTab('history')}
            >
              <History size={14} /> 受取履歴 ({historyEntries.length})
            </button>
          </div>

          {tab === 'unclaimed' && unclaimedGifts.length > 0 && (
            <button
              type="button"
              className="btn btn-gold btn-sm"
              data-testid="gift-claim-all-btn"
              onClick={handleClaimAll}
            >
              <Sparkles size={14} /> すべて一括受取 ({unclaimedGifts.length})
            </button>
          )}
        </div>

        {/* Gift List Body */}
        <div className="gift-list-scroll">
          {tab === 'unclaimed' ? (
            unclaimedGifts.length === 0 ? (
              <div className="gift-empty-state">
                <Gift size={34} color="#64748b" />
                <div style={{ fontWeight: 800, color: '#cbd5e1', marginTop: 8 }}>
                  未受取のプレゼントはありません
                </div>
                <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>
                  運営からの新規配布や達成報酬が届くとここに表示されます。
                </div>
              </div>
            ) : (
              unclaimedGifts.map((gift) => (
                <div
                  key={gift.id}
                  className="gift-item-card"
                  data-gift-id={gift.id}
                >
                  <div className="gift-item-main">
                    <div className="gift-item-meta">
                      {gift.badge && <span className="gift-item-badge">{gift.badge}</span>}
                      <span className="gift-item-sender">{gift.sender}</span>
                      <span className="gift-item-date">{gift.publishedAt}</span>
                    </div>
                    <h3 className="gift-item-title">{gift.title}</h3>
                    <p className="gift-item-desc">{gift.description}</p>
                    <RewardPills rewards={gift.rewards} />
                  </div>
                  <div className="gift-item-actions">
                    <button
                      type="button"
                      className="btn btn-gold btn-sm gift-claim-btn"
                      onClick={() => handleSingleClaim(gift.id)}
                    >
                      <Gift size={14} /> 受け取る
                    </button>
                  </div>
                </div>
              ))
            )
          ) : historyEntries.length === 0 ? (
            <div className="gift-empty-state">
              <History size={32} color="#64748b" />
              <div style={{ fontWeight: 800, color: '#cbd5e1', marginTop: 8 }}>
                まだ受け取ったプレゼントはありません
              </div>
            </div>
          ) : (
            historyEntries.map(({ gift, claimedAt }) => (
              <div
                key={gift.id}
                className="gift-item-card is-claimed"
                data-gift-history-id={gift.id}
              >
                <div className="gift-item-main">
                  <div className="gift-item-meta">
                    <span className="gift-claimed-tag">
                      <CheckCircle2 size={11} /> 受取済み
                    </span>
                    <span className="gift-item-sender">{gift.sender}</span>
                    <span className="gift-item-date">受取日時: {formatClaimedDate(claimedAt)}</span>
                  </div>
                  <h3 className="gift-item-title">{gift.title}</h3>
                  <RewardPills rewards={gift.rewards} />
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
