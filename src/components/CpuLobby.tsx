import React from 'react';
import { Bot, Coins, Crown, Flame, Swords } from 'lucide-react';
import { CPU_OPPONENTS, CpuOpponent } from '../../shared/cards';
import { validateDeck } from '../../shared/engine';
import { COLOR_META } from '../../shared/types';
import { PlayerProfile } from '../store/collection';
import {
  getSpiralTowerReward,
  SPIRAL_TOWER_ENTRY_FEE,
  SPIRAL_TOWER_FLOORS,
} from '../store/spiralTower';

interface CpuLobbyProps {
  profile: PlayerProfile;
  onSelectDeck: (deckId: string) => void;
  onStartBattle: (opponent: CpuOpponent, deckCards: string[]) => void;
  onOpenSpiralTower?: () => void;
}

export const CpuLobby: React.FC<CpuLobbyProps> = ({
  profile,
  onSelectDeck,
  onStartBattle,
  onOpenSpiralTower,
}) => {
  const activeDeck =
    profile.decks.find((d) => d.id === profile.activeDeckId) ?? profile.decks[0];
  const deckValidation = validateDeck(activeDeck?.cards ?? []);
  const activeTowerRun = profile.spiralTowerRun;
  const milestone3Reward = getSpiralTowerReward(3);
  const topTowerReward = getSpiralTowerReward(SPIRAL_TOWER_FLOORS);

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
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11,
              fontWeight: 800,
              color: '#6ee7b7',
              background: 'rgba(16, 185, 129, 0.16)',
              border: '1px solid rgba(52, 211, 153, 0.45)',
              borderRadius: 999,
              padding: '2px 10px',
              marginBottom: 6,
            }}
          >
            練習・コイン稼ぎ向け // 初期6色デッキでも勝利可能！
          </div>
          <h2 style={{ margin: 0, fontSize: 21 }}>
            <Bot size={20} style={{ verticalAlign: 'middle', marginRight: 8 }} />
            CPU バトルアリーナ（全{CPU_OPPONENTS.length}体のライバル）
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#94a3b8' }}>
            赤・青・緑・桃・白・黒の6クラス代表に挑戦！ コインを稼いでパックを開封し、デッキを強化して螺旋の塔へ挑もう。
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: '#cbd5e1', fontWeight: 700 }}>使用デッキ:</span>
          <select
            className="select-field"
            value={activeDeck?.id ?? ''}
            onChange={(e) => onSelectDeck(e.target.value)}
          >
            {profile.decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.cards.length}/40)
              </option>
            ))}
          </select>
          {!deckValidation.valid && (
            <span style={{ fontSize: 12, color: '#fda4af', fontWeight: 700 }}>
              ⚠ {deckValidation.errors[0]}
            </span>
          )}
        </div>
      </div>

      {/* SPIRAL TOWER EVENT PROMO BANNER */}
      {onOpenSpiralTower && (
        <div
          className="glass-panel tower-promo-banner"
          style={{
            padding: '16px 20px',
            marginBottom: 18,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 14,
          }}
        >
          <div style={{ maxWidth: 740 }}>
            <div
              className="font-display"
              style={{
                fontSize: 11,
                fontWeight: 900,
                color: '#fde047',
                letterSpacing: '0.14em',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                marginBottom: 4,
              }}
            >
              <Crown size={13} /> 本気NPC {SPIRAL_TOWER_FLOORS}連戦・高報酬イベント // HIGH-STAKES GAUNTLET
            </div>
            <h3 style={{ margin: '0 0 4px', fontSize: 18, display: 'flex', alignItems: 'center', gap: 7 }}>
              <Flame size={18} color="#fbbf24" />
              螺旋の塔（全{SPIRAL_TOWER_FLOORS}階層・本気NPC {SPIRAL_TOWER_FLOORS}連戦イベント）
              {activeTowerRun && (
                <span className="tower-active-mini-badge">
                  挑戦中 第{activeTowerRun.wins + 1}階層
                </span>
              )}
            </h3>
            <p style={{ margin: 0, fontSize: 12.5, color: '#e2e8f0', lineHeight: 1.5 }}>
              通常アリーナより遥かに強力な<strong>本気構築（UR・SR満載）の6クラスNPC</strong>と全{SPIRAL_TOWER_FLOORS}階層連戦！
              参加費 <strong>{SPIRAL_TOWER_ENTRY_FEE}コイン</strong>、3勝で黒字転換（{milestone3Reward.coins}コイン＋{milestone3Reward.packs}パック）、<strong>{SPIRAL_TOWER_FLOORS}連勝・最上階10F制覇で{topTowerReward.coins.toLocaleString()}コイン＋ランダムパック{topTowerReward.packs}個</strong>を獲得！
            </p>
          </div>
          <button className="btn btn-gold" onClick={onOpenSpiralTower}>
            <Crown size={15} />
            {activeTowerRun
              ? `螺旋の塔を再開（第${activeTowerRun.wins + 1}階層へ）`
              : '螺旋の塔に挑む'}
          </button>
        </div>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
          gap: 14,
        }}
      >
        {CPU_OPPONENTS.map((opp) => {
          const meta = COLOR_META[opp.accentColor];
          const isRainbow = opp.accentColor === 'rainbow';
          return (
            <div
              key={opp.id}
              className="glass-panel"
              style={{
                padding: 18,
                ...(isRainbow
                  ? {
                      border: '1.5px solid transparent',
                      background:
                        'linear-gradient(rgba(15, 23, 42, 0.92), rgba(15, 23, 42, 0.92)) padding-box, linear-gradient(135deg, rgba(239, 68, 68, 0.65), rgba(245, 158, 11, 0.65), rgba(34, 197, 94, 0.65), rgba(59, 130, 246, 0.65), rgba(168, 85, 247, 0.65), rgba(236, 72, 153, 0.65)) border-box',
                      boxShadow: '0 6px 24px rgba(0,0,0,0.4)',
                    }
                  : {
                      borderColor: meta.hex,
                      boxShadow: `0 6px 24px rgba(0,0,0,0.4), inset 0 0 28px ${meta.glow.replace('0.55', '0.12')}`,
                    }),
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                  }}
                >
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 900,
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: 'rgba(15,23,42,0.85)',
                      color: meta.hex,
                      border: `1px solid ${meta.hex}`,
                    }}
                  >
                    {opp.difficulty} // {opp.title}
                  </span>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: 12,
                      fontWeight: 800,
                      color: '#fde68a',
                    }}
                  >
                    <Coins size={14} /> +{opp.rewardCoins}
                  </span>
                </div>

                <h3 style={{ margin: '0 0 6px', fontSize: 18 }}>{opp.name}</h3>
                <p style={{ margin: 0, fontSize: 12.5, color: '#cbd5e1', lineHeight: 1.5 }}>
                  {opp.description}
                </p>
              </div>

              <button
                className="btn btn-primary"
                disabled={!deckValidation.valid || !activeDeck}
                onClick={() => activeDeck && onStartBattle(opp, activeDeck.cards)}
              >
                <Swords size={15} /> この相手に挑む
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
