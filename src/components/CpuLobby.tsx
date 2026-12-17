import React from 'react';
import { Bot, Coins, Swords } from 'lucide-react';
import { CPU_OPPONENTS, CpuOpponent } from '../../shared/cards';
import { validateDeck } from '../../shared/engine';
import { COLOR_META } from '../../shared/types';
import { PlayerProfile } from '../store/collection';

interface CpuLobbyProps {
  profile: PlayerProfile;
  onSelectDeck: (deckId: string) => void;
  onStartBattle: (opponent: CpuOpponent, deckCards: string[]) => void;
}

export const CpuLobby: React.FC<CpuLobbyProps> = ({
  profile,
  onSelectDeck,
  onStartBattle,
}) => {
  const activeDeck =
    profile.decks.find((d) => d.id === profile.activeDeckId) ?? profile.decks[0];
  const deckValidation = validateDeck(activeDeck?.cards ?? []);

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
            <Bot size={20} style={{ verticalAlign: 'middle', marginRight: 8 }} />
            CPU バトルアリーナ（全7体のライバル）
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#94a3b8' }}>
            6クラスの代表と、6色ファイナルフラッシュを操る最終ボスに挑戦！ 勝利するとコインを獲得できます。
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

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
          gap: 14,
        }}
      >
        {CPU_OPPONENTS.map((opp) => {
          const meta = COLOR_META[opp.accentColor];
          return (
            <div
              key={opp.id}
              className="glass-panel"
              style={{
                padding: 18,
                borderColor: meta.hex,
                boxShadow: `0 6px 24px rgba(0,0,0,0.4), inset 0 0 28px ${meta.glow.replace('0.55', '0.12')}`,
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
                      background:
                        opp.difficulty === 'BOSS'
                          ? 'linear-gradient(90deg, #f59e0b, #ec4899)'
                          : 'rgba(15,23,42,0.85)',
                      color: opp.difficulty === 'BOSS' ? '#111827' : meta.hex,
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
