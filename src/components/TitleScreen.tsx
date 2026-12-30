import React from 'react';
import { Music, Play, Settings, Sparkles } from 'lucide-react';
import { ALL_CARDS } from '../../shared/cards';
import { BASE_COLORS, COLOR_META } from '../../shared/types';
import { DEFAULT_GRAPHICS_QUALITY, GraphicsQuality } from '../store/settings';
import { GameLogo } from './GameLogo';

export interface TitleScreenProps {
  onStart: () => void;
  onOpenSettings: () => void;
  totalCards?: number;
  version?: string;
  playerName?: string;
  bgmMuted?: boolean;
  onToggleBgmMute?: () => void;
  isFirstTimePlayer?: boolean;
  graphicsQuality?: GraphicsQuality;
}

interface EnergyParticle {
  id: string;
  color: string;
  left: string;
  top: string;
  size: number;
  delay: string;
  duration: string;
  ultraOnly?: boolean;
}

// 12 base + 6 Ultra-tier deterministic CSS-driven 6-color Soul Energy particles
const ENERGY_PARTICLES: readonly EnergyParticle[] = [
  { id: 'p-red-1', color: '#ef4444', left: '10%', top: '76%', size: 8, delay: '0s', duration: '9.5s' },
  { id: 'p-blue-1', color: '#3b82f6', left: '20%', top: '26%', size: 10, delay: '-2.1s', duration: '11s' },
  { id: 'p-green-1', color: '#22c55e', left: '31%', top: '84%', size: 7, delay: '-4.2s', duration: '10.2s' },
  { id: 'p-pink-1', color: '#ec4899', left: '72%', top: '80%', size: 9, delay: '-1.3s', duration: '9.8s' },
  { id: 'p-white-1', color: '#f8fafc', left: '84%', top: '24%', size: 7, delay: '-3.6s', duration: '12s' },
  { id: 'p-black-1', color: '#a855f7', left: '90%', top: '68%', size: 10, delay: '-5.4s', duration: '10.8s' },
  { id: 'p-red-2', color: '#ef4444', left: '82%', top: '48%', size: 6, delay: '-6.5s', duration: '11.4s' },
  { id: 'p-blue-2', color: '#3b82f6', left: '14%', top: '52%', size: 7, delay: '-7.2s', duration: '10.4s' },
  { id: 'p-green-2', color: '#22c55e', left: '62%', top: '18%', size: 6, delay: '-2.9s', duration: '12.6s' },
  { id: 'p-pink-2', color: '#ec4899', left: '39%', top: '17%', size: 6, delay: '-4.8s', duration: '11.8s' },
  { id: 'p-white-2', color: '#e2e8f0', left: '54%', top: '88%', size: 8, delay: '-0.8s', duration: '9.2s' },
  { id: 'p-black-2', color: '#a855f7', left: '25%', top: '65%', size: 6, delay: '-3.1s', duration: '13s' },
  // Extra Ultra-tier luminous sparks
  { id: 'p-ultra-1', color: '#fde047', left: '46%', top: '28%', size: 5, delay: '-1.6s', duration: '8.4s', ultraOnly: true },
  { id: 'p-ultra-2', color: '#38bdf8', left: '66%', top: '42%', size: 5, delay: '-3.8s', duration: '9.0s', ultraOnly: true },
  { id: 'p-ultra-3', color: '#f472b6', left: '34%', top: '54%', size: 4, delay: '-5.1s', duration: '8.1s', ultraOnly: true },
  { id: 'p-ultra-4', color: '#c084fc', left: '75%', top: '64%', size: 5, delay: '-2.5s', duration: '9.6s', ultraOnly: true },
  { id: 'p-ultra-5', color: '#fef08a', left: '18%', top: '38%', size: 4, delay: '-4.4s', duration: '7.8s', ultraOnly: true },
  { id: 'p-ultra-6', color: '#6ee7b7', left: '58%', top: '72%', size: 5, delay: '-0.9s', duration: '8.9s', ultraOnly: true },
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  onStart,
  onOpenSettings,
  totalCards = ALL_CARDS.length,
  version = 'Ver 1.0',
  playerName,
  bgmMuted = false,
  onToggleBgmMute,
  isFirstTimePlayer = false,
  graphicsQuality = DEFAULT_GRAPHICS_QUALITY,
}) => {
  return (
    <main
      className="title-screen"
      data-testid="title-screen"
      data-graphics-quality={graphicsQuality}
      aria-label="SOUL ENERGY タイトル画面"
    >
      {/* Atmospheric Arcane Backdrop Layers */}
      <div className="title-backdrop-aura" aria-hidden="true" />
      <div className="title-backdrop-ring" aria-hidden="true" />
      <div className="title-backdrop-ring is-inner" aria-hidden="true" />
      <div className="title-particles" aria-hidden="true">
        {ENERGY_PARTICLES.map((p) => (
          <span
            key={p.id}
            className={`title-particle${p.ultraOnly ? ' is-ultra-mote' : ''}`}
            style={{
              left: p.left,
              top: p.top,
              width: p.size,
              height: p.size,
              backgroundColor: p.color,
              boxShadow: `0 0 ${p.size * 2.4}px ${p.color}, 0 0 ${p.size}px rgba(255,255,255,0.65)`,
              animationDelay: p.delay,
              animationDuration: p.duration,
            }}
          />
        ))}
      </div>

      {/* Top Utility Bar */}
      <header className="title-top-bar">
        <div className="title-version-pill font-display" data-testid="title-version-pill">
          <Sparkles size={13} color="#fde047" />
          <span>
            {version} · 全{totalCards}枚
          </span>
        </div>

        <div className="title-top-actions">
          {onToggleBgmMute && (
            <button
              type="button"
              className={`title-util-btn ${bgmMuted ? 'is-muted' : ''}`}
              onClick={onToggleBgmMute}
              title={bgmMuted ? 'BGMをONにする' : 'BGMをミュートする'}
            >
              <Music size={14} />
              <span>BGM {bgmMuted ? 'OFF' : 'ON'}</span>
            </button>
          )}
          <button
            type="button"
            className="title-util-btn title-settings-btn"
            data-testid="title-settings-btn"
            onClick={onOpenSettings}
            title="音量・表示・アカウント設定を開く"
          >
            <Settings size={15} />
            <span>⚙️ 設定</span>
          </button>
        </div>
      </header>

      {/* Centerpiece Hero */}
      <section className="title-hero-center">
        <GameLogo variant="hero" />

        <p className="title-tagline" data-testid="title-tagline">
          6つのソウルと共有エナジーが交差する本格対戦カードゲーム
        </p>

        {/* Primary Pulsing Start CTA */}
        <div className="title-start-wrap">
          <button
            type="button"
            className="title-start-btn"
            data-testid="title-start-btn"
            onClick={onStart}
          >
            <span className="title-start-sheen" aria-hidden="true" />
            <Play size={22} fill="currentColor" className="title-start-icon" />
            <span className="title-start-labels">
              <span className="title-start-en font-display">GAME START</span>
              <span className="title-start-jp">ゲームスタート</span>
            </span>
          </button>
          <div className="title-start-hint" data-testid="title-start-hint">
            {isFirstTimePlayer
              ? '初回プレイはチュートリアルバトルから始まります（いつでもスキップ可）'
              : 'クリックでサウンドを有効にしてホームへ進みます'}
          </div>
        </div>

        {/* 6 Soul Classes Ribbon */}
        <div className="title-soul-ribbon" aria-label="6つのソウルクラス">
          {BASE_COLORS.map((color) => {
            const meta = COLOR_META[color];
            return (
              <span key={color} className="title-soul-chip">
                <span
                  className="title-soul-dot"
                  style={{
                    backgroundColor: meta.hex,
                    boxShadow: `0 0 8px ${meta.glow}`,
                  }}
                />
                <span>{meta.className}</span>
              </span>
            );
          })}
        </div>
      </section>

      {/* Subtle Bottom Footer */}
      <footer className="title-footer">
        <span className="font-display">5-0-5 SHARED ENERGY GAUGE · 1VS1 ONLINE &amp; CPU TCG</span>
        {playerName && (
          <span className="title-footer-player">プレイヤー: {playerName}</span>
        )}
      </footer>
    </main>
  );
};
