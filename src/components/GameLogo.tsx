import React, { useId } from 'react';

export interface GameLogoProps {
  variant?: 'hero' | 'compact' | 'mark';
  className?: string;
}

interface CrystalPetal {
  id: string;
  angle: number;
  light: string;
  main: string;
  dark: string;
}

// Authentic 6-color Soul Energy prism petals arranged radially around the central golden core
const SOUL_PETALS: readonly CrystalPetal[] = [
  { id: 'red', angle: 0, light: '#fca5a5', main: '#ef4444', dark: '#991b1b' },
  { id: 'blue', angle: 60, light: '#93c5fd', main: '#3b82f6', dark: '#1d4ed8' },
  { id: 'green', angle: 120, light: '#86efac', main: '#22c55e', dark: '#15803d' },
  { id: 'pink', angle: 180, light: '#f9a8d4', main: '#ec4899', dark: '#9d174d' },
  { id: 'white', angle: 240, light: '#ffffff', main: '#e2e8f0', dark: '#64748b' },
  { id: 'black', angle: 300, light: '#d8b4fe', main: '#a855f7', dark: '#581c87' },
];

export const GameLogo: React.FC<GameLogoProps> = ({ variant = 'hero', className = '' }) => {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');

  const goldGradId = `${uid}-gold`;
  const wingGradId = `${uid}-wing`;
  const coreGradId = `${uid}-core`;
  const textGradId = `${uid}-text`;
  const auraGradId = `${uid}-aura`;
  const glowFilterId = `${uid}-glow`;

  const renderPrismCore = (cx: number, cy: number, scale = 1) => (
    <g transform={`translate(${cx} ${cy}) scale(${scale})`}>
      {/* Ambient radiant halo */}
      <circle cx="0" cy="0" r="54" fill={`url(#${auraGradId})`} opacity="0.82" />

      {/* Outer metallic geometric orbit ring */}
      <circle
        cx="0"
        cy="0"
        r="45"
        fill="none"
        stroke={`url(#${goldGradId})`}
        strokeWidth="1.5"
        strokeDasharray="10 4 2 4"
        opacity="0.72"
      />
      <polygon
        points="0,-51 44,-25.5 44,25.5 0,51 -44,25.5 -44,-25.5"
        fill="rgba(7, 11, 24, 0.72)"
        stroke={`url(#${goldGradId})`}
        strokeWidth="1.8"
      />

      {/* 6 Faceted Soul Energy Crystal Petals */}
      {SOUL_PETALS.map((petal) => (
        <g key={petal.id} transform={`rotate(${petal.angle})`}>
          {/* Left facet (highlight) */}
          <polygon
            points="0,-43 0,-15 -10.5,-24"
            fill={petal.light}
            stroke="rgba(255,255,255,0.45)"
            strokeWidth="0.6"
          />
          {/* Right facet (rich base color) */}
          <polygon
            points="0,-43 10.5,-24 0,-15"
            fill={petal.main}
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="0.6"
          />
          {/* Inner shadow base facet */}
          <polygon
            points="-10.5,-24 0,-15 10.5,-24 0,-19.5"
            fill={petal.dark}
            opacity="0.9"
          />
          {/* Vertex energy node */}
          <circle cx="0" cy="-46.5" r="2.3" fill={petal.light} />
        </g>
      ))}

      {/* Inner hexagonal bezel */}
      <polygon
        points="0,-19 16.5,-9.5 16.5,9.5 0,19 -16.5,9.5 -16.5,-9.5"
        fill="#0b1120"
        stroke={`url(#${goldGradId})`}
        strokeWidth="2"
      />

      {/* Central Golden Energy Core Prism */}
      <polygon
        points="0,-14.5 12.5,-7.2 12.5,7.2 0,14.5 -12.5,7.2 -12.5,-7.2"
        fill={`url(#${coreGradId})`}
        stroke="#fef9c3"
        strokeWidth="1.1"
      />
      {/* Core specular highlight star */}
      <polygon
        points="0,-10 2.4,-2.4 10,0 2.4,2.4 0,10 -2.4,2.4 -10,0 -2.4,-2.4"
        fill="#ffffff"
        opacity="0.92"
      />
    </g>
  );

  if (variant === 'mark') {
    return (
      <svg
        className={`game-logo-mark ${className}`.trim()}
        viewBox="0 0 120 120"
        role="img"
        aria-label="SOUL ENERGY クレスト"
        data-testid="game-logo-mark"
      >
        <defs>
          <radialGradient id={auraGradId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.45" />
            <stop offset="55%" stopColor="#38bdf8" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={goldGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="48%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
          <radialGradient id={coreGradId} cx="38%" cy="34%" r="68%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="35%" stopColor="#fef08a" />
            <stop offset="72%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#b45309" />
          </radialGradient>
        </defs>
        {renderPrismCore(60, 60, 1.02)}
      </svg>
    );
  }

  if (variant === 'compact') {
    return (
      <span
        className={`game-logo-compact ${className}`.trim()}
        data-testid="game-logo-compact"
      >
        <svg
          className="game-logo-compact-icon"
          viewBox="0 0 120 120"
          width="30"
          height="30"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={auraGradId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.45" />
              <stop offset="60%" stopColor="#38bdf8" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={goldGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fef08a" />
              <stop offset="50%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#38bdf8" />
            </linearGradient>
            <radialGradient id={coreGradId} cx="38%" cy="34%" r="68%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="35%" stopColor="#fef08a" />
              <stop offset="75%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#b45309" />
            </radialGradient>
          </defs>
          {renderPrismCore(60, 60, 1.04)}
        </svg>
        <span className="game-logo-compact-text font-display">SOUL ENERGY TCG</span>
      </span>
    );
  }

  return (
    <div
      className={`game-logo-hero ${className}`.trim()}
      data-testid="game-logo"
      role="img"
      aria-label="SOUL ENERGY TRADING CARD GAME"
    >
      <svg
        className="game-logo-hero-svg"
        viewBox="0 0 560 228"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <radialGradient id={auraGradId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fde047" stopOpacity="0.52" />
            <stop offset="45%" stopColor="#38bdf8" stopOpacity="0.22" />
            <stop offset="80%" stopColor="#a855f7" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#090d1a" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={goldGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fef9c3" />
            <stop offset="35%" stopColor="#fbbf24" />
            <stop offset="70%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
          <linearGradient id={wingGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.2" />
            <stop offset="35%" stopColor="#60a5fa" stopOpacity="0.82" />
            <stop offset="68%" stopColor="#fde047" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.9" />
          </linearGradient>
          <radialGradient id={coreGradId} cx="38%" cy="32%" r="68%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="32%" stopColor="#fef08a" />
            <stop offset="70%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#b45309" />
          </radialGradient>
          <linearGradient id={textGradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="46%" stopColor="#e0f2fe" />
            <stop offset="72%" stopColor="#bae6fd" />
            <stop offset="100%" stopColor="#fde68a" />
          </linearGradient>
          <filter id={glowFilterId} x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="4" stdDeviation="6" floodColor="#0284c7" floodOpacity="0.52" />
          </filter>
        </defs>

        {/* Left & Right Emblem Wings */}
        <g opacity="0.94">
          {/* Left Wing Blades */}
          <path
            d="M 226 68 L 112 36 L 138 56 L 78 54 L 128 74 L 106 84 L 222 84 Z"
            fill="rgba(15, 23, 42, 0.82)"
            stroke={`url(#${wingGradId})`}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M 218 74 L 140 53 L 154 67 L 116 68 L 216 79 Z"
            fill={`url(#${wingGradId})`}
            opacity="0.28"
          />
          <line
            x1="44"
            y1="88"
            x2="206"
            y2="88"
            stroke={`url(#${wingGradId})`}
            strokeWidth="1.2"
            opacity="0.7"
          />
          <polygon points="36,88 42,84 48,88 42,92" fill="#38bdf8" />

          {/* Right Wing Blades (mirrored) */}
          <g transform="translate(560 0) scale(-1 1)">
            <path
              d="M 226 68 L 112 36 L 138 56 L 78 54 L 128 74 L 106 84 L 222 84 Z"
              fill="rgba(15, 23, 42, 0.82)"
              stroke={`url(#${wingGradId})`}
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path
              d="M 218 74 L 140 53 L 154 67 L 116 68 L 216 79 Z"
              fill={`url(#${wingGradId})`}
              opacity="0.28"
            />
            <line
              x1="44"
              y1="88"
              x2="206"
              y2="88"
              stroke={`url(#${wingGradId})`}
              strokeWidth="1.2"
              opacity="0.7"
            />
            <polygon points="36,88 42,84 48,88 42,92" fill="#ec4899" />
          </g>
        </g>

        {/* Central 6-Color Soul Energy Crystal Prism Crest */}
        {renderPrismCore(280, 72, 1.08)}

        {/* Sharp Bold Title Wordmark: SOUL ENERGY */}
        <g filter={`url(#${glowFilterId})`}>
          <text
            x="280"
            y="174"
            textAnchor="middle"
            fontFamily="'Orbitron', 'M PLUS 1p', sans-serif"
            fontWeight="900"
            fontSize="50"
            letterSpacing="6"
            fill={`url(#${textGradId})`}
            stroke="rgba(15, 23, 42, 0.85)"
            strokeWidth="2"
            paintOrder="stroke"
          >
            SOUL ENERGY
          </text>
        </g>

        {/* Decorative Underline Accent with 6-Color Energy Micro-Segments */}
        <g transform="translate(280 189)">
          <line x1="-186" y1="0" x2="-92" y2="0" stroke="rgba(148, 163, 184, 0.45)" strokeWidth="1.2" />
          <line x1="92" y1="0" x2="186" y2="0" stroke="rgba(148, 163, 184, 0.45)" strokeWidth="1.2" />
          <rect x="-78" y="-2" width="22" height="4" rx="2" fill="#ef4444" />
          <rect x="-52" y="-2" width="22" height="4" rx="2" fill="#3b82f6" />
          <rect x="-26" y="-2" width="22" height="4" rx="2" fill="#22c55e" />
          <rect x="4" y="-2" width="22" height="4" rx="2" fill="#ec4899" />
          <rect x="30" y="-2" width="22" height="4" rx="2" fill="#f8fafc" />
          <rect x="56" y="-2" width="22" height="4" rx="2" fill="#a855f7" />
        </g>

        {/* Crisp Subtitle: TRADING CARD GAME */}
        <text
          x="280"
          y="214"
          textAnchor="middle"
          fontFamily="'Orbitron', 'M PLUS 1p', sans-serif"
          fontWeight="800"
          fontSize="13.5"
          letterSpacing="7.5"
          fill="#fde68a"
        >
          TRADING CARD GAME
        </text>
      </svg>
    </div>
  );
};
