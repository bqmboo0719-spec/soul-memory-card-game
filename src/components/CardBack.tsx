import React, { useId } from 'react';

export interface CardBackProps {
  size?: 'normal' | 'compact' | 'mini' | 'opp-hand' | 'pile';
  tone?: 'player' | 'opponent' | 'soul' | 'default';
  className?: string;
  style?: React.CSSProperties;
  title?: string;
  ariaLabel?: string;
  children?: React.ReactNode;
}

export const CardBack: React.FC<CardBackProps> = ({
  size = 'normal',
  tone = 'default',
  className = '',
  style,
  title,
  ariaLabel,
  children,
}) => {
  const uid = useId().replace(/:/g, '');
  const isOpp = tone === 'opponent';
  const isSoul = tone === 'soul';

  const classes = [
    'tcg-card-back',
    `card-back-${size}`,
    `card-back-tone-${tone}`,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const outerAccent = isOpp ? '#f472b6' : isSoul ? '#38bdf8' : '#38bdf8';
  const secondaryAccent = isOpp ? '#fbbf24' : isSoul ? '#c084fc' : '#fbbf24';
  const coreGlow = isOpp ? '#fb7185' : isSoul ? '#7dd3fc' : '#7dd3fc';

  return (
    <div
      className={classes}
      data-card-back="true"
      data-card-back-size={size}
      data-card-back-tone={tone}
      style={style}
      title={title}
      aria-label={ariaLabel}
    >
      <svg
        className="card-back-svg"
        viewBox="0 0 100 140"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={`cb-bg-${uid}`} cx="50%" cy="46%" r="65%">
            <stop offset="0%" stopColor={isOpp ? '#2c1646' : isSoul ? '#10345c' : '#1b285c'} />
            <stop offset="56%" stopColor={isOpp ? '#150d28' : isSoul ? '#0c1c3a' : '#0e1530'} />
            <stop offset="100%" stopColor="#050712" />
          </radialGradient>
          <radialGradient id={`cb-aura-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={coreGlow} stopOpacity="0.46" />
            <stop offset="52%" stopColor={outerAccent} stopOpacity="0.16" />
            <stop offset="100%" stopColor={outerAccent} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`cb-gold-${uid}`} x1="12" y1="8" x2="88" y2="132" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="45%" stopColor={secondaryAccent} />
            <stop offset="100%" stopColor={outerAccent} />
          </linearGradient>
          <linearGradient id={`cb-cyan-${uid}`} x1="50" y1="28" x2="50" y2="112" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#e0f2fe" />
            <stop offset="50%" stopColor={outerAccent} />
            <stop offset="100%" stopColor="#818cf8" />
          </linearGradient>
        </defs>

        {/* Deep obsidian-indigo base */}
        <rect x="0" y="0" width="100" height="140" rx="8" fill={`url(#cb-bg-${uid})`} />

        {/* Subtle geometric lattice lines */}
        <path
          d="M50 10V130M12 70H88"
          stroke={`url(#cb-cyan-${uid})`}
          strokeOpacity="0.16"
          strokeWidth="0.9"
        />
        <path
          d="M22 24L78 116M78 24L22 116"
          stroke={`url(#cb-gold-${uid})`}
          strokeOpacity="0.12"
          strokeWidth="0.8"
        />

        {/* Ornate double filigree frame */}
        <path
          d="M14 7H86L93 14V126L86 133H14L7 126V14L14 7Z"
          stroke={`url(#cb-gold-${uid})`}
          strokeWidth="1.4"
          strokeOpacity="0.85"
        />
        <path
          d="M17 12H83L88 17V123L83 128H17L12 123V17L17 12Z"
          stroke={`url(#cb-cyan-${uid})`}
          strokeWidth="0.85"
          strokeOpacity="0.55"
        />

        {/* Corner accent diamonds */}
        <path d="M16 16L20 13L18 19L16 16Z" fill="#fde047" fillOpacity="0.8" />
        <path d="M84 16L80 13L82 19L84 16Z" fill="#fde047" fillOpacity="0.8" />
        <path d="M16 124L20 127L18 121L16 124Z" fill={outerAccent} fillOpacity="0.8" />
        <path d="M84 124L80 127L82 121L84 124Z" fill={outerAccent} fillOpacity="0.8" />

        {/* Center radial soul glow */}
        <circle cx="50" cy="70" r="34" fill={`url(#cb-aura-${uid})`} />

        {/* Soul Energy Magic Circle & Orbital Rings */}
        <circle
          cx="50"
          cy="70"
          r="27"
          stroke={`url(#cb-gold-${uid})`}
          strokeWidth="1.35"
          strokeOpacity="0.92"
        />
        <circle
          cx="50"
          cy="70"
          r="21.5"
          stroke={`url(#cb-cyan-${uid})`}
          strokeWidth="0.95"
          strokeDasharray="3.2 2.8"
          strokeOpacity="0.85"
        />

        {/* Interlocking diamond star crest */}
        <path
          d="M50 32L67 70L50 108L33 70L50 32Z"
          stroke={`url(#cb-gold-${uid})`}
          strokeWidth="1.5"
          fill={isOpp ? 'rgba(244, 114, 182, 0.08)' : 'rgba(56, 189, 248, 0.1)'}
          strokeLinejoin="round"
        />
        <path
          d="M50 44L74 70L50 96L26 70L50 44Z"
          stroke={`url(#cb-cyan-${uid})`}
          strokeWidth="1.2"
          strokeOpacity="0.85"
          strokeLinejoin="round"
        />

        {/* Radiant Soul Crystal Core */}
        <path
          d="M50 56L59 70L50 84L41 70L50 56Z"
          fill={`url(#cb-cyan-${uid})`}
          fillOpacity="0.82"
          stroke="#fef9c3"
          strokeWidth="1"
        />
        <circle cx="50" cy="70" r="3.4" fill="#ffffff" fillOpacity="0.95" />

        {/* Vertical axis jewel nodes */}
        <circle cx="50" cy="24" r="2.2" fill="#fde047" fillOpacity="0.92" />
        <circle cx="50" cy="116" r="2.2" fill={outerAccent} fillOpacity="0.92" />
        <circle cx="20" cy="70" r="1.6" fill={outerAccent} fillOpacity="0.75" />
        <circle cx="80" cy="70" r="1.6" fill={outerAccent} fillOpacity="0.75" />
      </svg>

      {children && <div className="card-back-overlay">{children}</div>}
    </div>
  );
};
