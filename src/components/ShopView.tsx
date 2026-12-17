import React, { useState } from 'react';
import { Coins, PackageOpen, Sparkles } from 'lucide-react';
import { soundEngine } from '../audio/sound';
import {
  getCollectionStats,
  openCardPack,
  PACK_PRICE,
  PackResultCard,
  PlayerProfile,
} from '../store/collection';
import { CardView } from './CardView';

interface ShopViewProps {
  profile: PlayerProfile;
  onUpdateProfile: (next: PlayerProfile) => void;
}

const PACKS = [
  {
    id: 'standard' as const,
    name: 'ソウルメモリー基本パック',
    subtitle: '全121種（6色＋ファイナルフラッシュ）から5枚封入！',
    gradient: 'linear-gradient(135deg, #1e1b4b, #312e81 45%, #581c87)',
    border: '#818cf8',
  },
  {
    id: 'red_blue' as const,
    name: '紅蓮＆蒼穹ブースター',
    subtitle: 'ファイター(赤)＆マジシャン(青)＋無色カードが出やすい！',
    gradient: 'linear-gradient(135deg, #7f1d1d, #1e3a8a)',
    border: '#38bdf8',
  },
  {
    id: 'green_pink' as const,
    name: '翠森＆桜舞ブースター',
    subtitle: 'サモナー(緑)＆ダンサー(桃)＋無色カードが出やすい！',
    gradient: 'linear-gradient(135deg, #14532d, #831843)',
    border: '#34d399',
  },
  {
    id: 'white_black' as const,
    name: '聖光＆冥府ブースター',
    subtitle: 'プリースト(白)＆ネクロマンサー(黒)＋無色カードが出やすい！',
    gradient: 'linear-gradient(135deg, #334155, #4c1d95)',
    border: '#c084fc',
  },
];

export const ShopView: React.FC<ShopViewProps> = ({ profile, onUpdateProfile }) => {
  const [pulled, setPulled] = useState<PackResultCard[] | null>(null);
  const [revealed, setRevealed] = useState<boolean[]>([false, false, false, false, false]);

  const stats = getCollectionStats(profile);

  const handleBuyPack = (packId: (typeof PACKS)[number]['id']) => {
    const res = openCardPack(profile, packId);
    if (!res) return;
    soundEngine.playSe('packOpen');
    onUpdateProfile(res.nextProfile);
    setPulled(res.pulled);
    setRevealed([false, false, false, false, false]);
  };

  const revealIndex = (idx: number) => {
    if (!revealed[idx] && pulled?.[idx]) {
      const rar = pulled[idx].card.rarity;
      soundEngine.playSe(rar === 'UR' || rar === 'SR' ? 'packHighRarity' : 'select');
    }
    setRevealed((prev) => prev.map((v, i) => (i === idx ? true : v)));
  };

  const revealAll = () => {
    if (pulled?.some((p) => p.card.rarity === 'UR' || p.card.rarity === 'SR')) {
      soundEngine.playSe('packHighRarity');
    } else {
      soundEngine.playSe('packOpen');
    }
    setRevealed([true, true, true, true, true]);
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
            1パック <strong>{PACK_PRICE}コイン</strong>（5枚入り・5枚目は R 以上確定！）。CPUバトルでコインを稼いで全121種をコンプリートしよう！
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
            <Coins size={15} /> {profile.coins} コイン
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
        {PACKS.map((pack) => (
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

            <button
              className="btn btn-gold"
              disabled={profile.coins < PACK_PRICE}
              onClick={() => handleBuyPack(pack.id)}
            >
              <Coins size={15} /> {PACK_PRICE}コインで開封する
            </button>
          </div>
        ))}
      </div>

      {/* Pack Opening Reveal Stage */}
      {pulled && (
        <div
          className="glass-panel"
          style={{
            marginTop: 22,
            padding: 22,
            textAlign: 'center',
            borderColor: 'rgba(251, 191, 36, 0.5)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 16,
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <h3 style={{ margin: 0 }}>✨ パック開封！ カードをクリックしてめくろう</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-primary btn-sm" onClick={revealAll}>
                すべてめくる
              </button>
              <button className="btn btn-sm" onClick={() => setPulled(null)}>
                閉じる
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              gap: 14,
              justifyContent: 'center',
              flexWrap: 'wrap',
              padding: '8px 0',
            }}
          >
            {pulled.map((item, idx) => (
              <div
                key={`${item.card.id}_${idx}`}
                className="pack-card-slot"
                onClick={() => revealIndex(idx)}
              >
                {revealed[idx] ? (
                  <div>
                    <CardView
                      card={item.card}
                      playable={item.card.rarity === 'SR' || item.card.rarity === 'UR'}
                      ownedBadge={`所持 ${item.newCount}`}
                    />
                    <div
                      style={{
                        marginTop: 6,
                        fontSize: 11,
                        fontWeight: 900,
                        color: item.isNew ? '#fde047' : '#94a3b8',
                      }}
                    >
                      {item.isNew ? '★ NEW!' : `通算 ${item.newCount}枚目`}
                    </div>
                  </div>
                ) : (
                  <div className="pack-card-back">
                    <Sparkles
                      size={28}
                      color={
                        item.card.rarity === 'UR'
                          ? '#fde047'
                          : item.card.rarity === 'SR'
                          ? '#e879f9'
                          : '#818cf8'
                      }
                    />
                    <span className="font-display" style={{ fontSize: 12 }}>
                      SOUL MEMORY
                    </span>
                    <span style={{ fontSize: 10, color: '#94a3b8' }}>クリックで開封</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
