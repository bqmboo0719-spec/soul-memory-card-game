import React, { useState } from 'react';
import { Coins, Layers, PackageOpen, Sparkles } from 'lucide-react';
import {
  getCollectionStats,
  MULTI_PACK_COUNT,
  MULTI_PACK_PRICE,
  openCardPacks,
  PACK_CATALOG,
  PACK_INFO_MAP,
  PACK_PRICE,
  PackType,
  PlayerProfile,
} from '../store/collection';
import { OpeningPackItem, PackOpeningModal } from './PackOpeningModal';

interface ShopViewProps {
  profile: PlayerProfile;
  onUpdateProfile: (next: PlayerProfile) => void;
}

interface ShopOpeningSession {
  sessionId: number;
  packId: PackType;
  count: number;
  packs: OpeningPackItem[];
}

export const ShopView: React.FC<ShopViewProps> = ({ profile, onUpdateProfile }) => {
  const [openingSession, setOpeningSession] = useState<ShopOpeningSession | null>(null);

  const stats = getCollectionStats(profile);

  const handleBuyPacks = (packId: PackType, count: number) => {
    const res = openCardPacks(profile, packId, count);
    if (!res) return;
    onUpdateProfile(res.nextProfile);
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

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ fontSize: 13, color: '#cbd5e1' }}>
            図鑑コンプ率:{' '}
            <strong style={{ color: '#38bdf8' }}>
              {stats.uniqueOwned} / {stats.totalCards}種 (
              {Math.round((stats.uniqueOwned / stats.totalCards) * 100)}%)
            </strong>
          </div>
          <span className="coin-pill">
            <Coins size={15} /> {profile.coins.toLocaleString()} コイン
          </span>
        </div>
      </div>

      {/* Pack Shelf */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: 16,
        }}
      >
        {PACK_CATALOG.map((pack) => (
          <div
            key={pack.id}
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
                  marginBottom: 8,
                }}
              >
                <Sparkles size={12} color="#fde047" /> 5枚封入・R以上1枚確定
              </div>
              <h3 style={{ margin: '0 0 6px', fontSize: 18 }}>{pack.name}</h3>
              <p style={{ margin: 0, fontSize: 12.5, color: '#e2e8f0', lineHeight: 1.45 }}>
                {pack.subtitle}
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                className="btn btn-gold"
                disabled={profile.coins < PACK_PRICE}
                onClick={() => handleBuyPacks(pack.id, 1)}
              >
                <Coins size={15} /> 1パック開封 ({PACK_PRICE}コイン)
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={profile.coins < MULTI_PACK_PRICE}
                onClick={() => handleBuyPacks(pack.id, MULTI_PACK_COUNT)}
              >
                <Layers size={15} /> {MULTI_PACK_COUNT}パック開封 ({MULTI_PACK_PRICE}コイン)
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Theatrical Pack Opening Modal */}
      {openingSession && (
        <PackOpeningModal
          key={openingSession.sessionId}
          packs={openingSession.packs}
          contextLabel="パックショップ"
          onClose={() => setOpeningSession(null)}
          onBuyAgain={() => handleBuyPacks(openingSession.packId, openingSession.count)}
          buyAgainLabel={
            openingSession.count === 1
              ? `もう一度引く (${PACK_PRICE}コイン)`
              : `もう一度${openingSession.count}パック引く (${PACK_PRICE * openingSession.count}コイン)`
          }
          buyAgainDisabled={profile.coins < PACK_PRICE * openingSession.count}
        />
      )}
    </div>
  );
};
