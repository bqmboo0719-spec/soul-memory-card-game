import React, { useId } from 'react';
import { getEffectiveSoulReq } from '../../shared/engine';
import {
  BASE_COLORS,
  CardDef,
  COLOR_META,
  Keyword,
  UnitInstance,
} from '../../shared/types';

interface CardViewProps {
  card: CardDef;
  unit?: UnitInstance;
  effectiveCost?: number;
  effectivePower?: number;
  effectiveKeywords?: Keyword[];
  size?: 'normal' | 'compact' | 'mini';
  playable?: boolean;
  selected?: boolean;
  targetable?: boolean;
  blockerHighlight?: boolean;
  dimmed?: boolean;
  ownedBadge?: string;
  onClick?: () => void;
  onZoom?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

const TYPE_LABEL = {
  unit: 'ユニット',
  spell: 'スペル',
  field: 'フィールド',
};

export const CardView: React.FC<CardViewProps> = ({
  card,
  unit,
  effectiveCost,
  effectivePower,
  effectiveKeywords,
  size = 'normal',
  playable = false,
  selected = false,
  targetable = false,
  blockerHighlight = false,
  dimmed = false,
  ownedBadge,
  onClick,
  onZoom,
  onMouseEnter,
  onMouseLeave,
}) => {
  const svgUid = useId().replace(/:/g, '');
  const meta = COLOR_META[card.color];
  const keywords = effectiveKeywords ?? card.keywords;
  const isBlocker = keywords.includes('ブロッカー');
  const basePower = card.power ?? 0;
  const dispPower = effectivePower ?? basePower;
  const dispCost = effectiveCost ?? card.cost;
  const isCostReduced = effectiveCost !== undefined && effectiveCost < card.cost;
  const isCostIncreased = effectiveCost !== undefined && effectiveCost > card.cost;

  const effectiveSoulReq = getEffectiveSoulReq(card);
  const soulEntries = BASE_COLORS.filter((c) => (effectiveSoulReq[c] ?? 0) > 0).map((c) => ({
    color: c,
    count: effectiveSoulReq[c]!,
  }));

  const classes = [
    'tcg-card',
    size === 'compact' ? 'compact' : size === 'mini' ? 'mini' : '',
    isBlocker ? 'is-blocker' : '',
    onClick ? 'clickable' : '',
    playable ? 'playable' : '',
    selected ? 'selected' : '',
    targetable ? 'targetable' : '',
    blockerHighlight ? 'blocker-highlight' : '',
    unit?.tapped ? 'tapped' : '',
    unit?.skipNextUntap ? 'frozen' : '',
    card.color === 'rainbow' ? 'rainbow-card' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const powerClass =
    unit && effectivePower !== undefined
      ? effectivePower > basePower
        ? 'power-badge buffed'
        : effectivePower < basePower
        ? 'power-badge debuffed'
        : 'power-badge'
      : 'power-badge';

  return (
    <div
      className={classes}
      data-blocker={isBlocker ? 'true' : undefined}
      style={{
        background: meta.bgGrad,
        opacity: dimmed ? 0.52 : 1,
      }}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {/* Blocker visual layers (non-blocking pointer-events: none) */}
      {isBlocker && (
        <>
          <div className="blocker-aura-layer" aria-hidden="true" />
          <div className="blocker-shield-overlay" aria-hidden="true">
            <svg
              className="blocker-shield-emblem"
              viewBox="0 0 64 74"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <linearGradient
                  id={`blk-fill-${svgUid}`}
                  x1="32"
                  y1="4"
                  x2="32"
                  y2="70"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#fef9c3" stopOpacity="0.28" />
                  <stop offset="55%" stopColor="#facc15" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="#eab308" stopOpacity="0.08" />
                </linearGradient>
                <linearGradient
                  id={`blk-stroke-${svgUid}`}
                  x1="12"
                  y1="6"
                  x2="52"
                  y2="68"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#fef9c3" stopOpacity="0.92" />
                  <stop offset="50%" stopColor="#fde047" stopOpacity="0.82" />
                  <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.72" />
                </linearGradient>
              </defs>
              <path
                d="M32 4L56 13.5V34.5C56 50.8 45.6 63.4 32 70C18.4 63.4 8 50.8 8 34.5V13.5L32 4Z"
                fill={`url(#blk-fill-${svgUid})`}
                stroke={`url(#blk-stroke-${svgUid})`}
                strokeWidth="3"
                strokeLinejoin="round"
              />
              <path
                d="M32 11.5L49.5 18.5V34C49.5 46.8 41.6 56.9 32 62.4C22.4 56.9 14.5 46.8 14.5 34V18.5L32 11.5Z"
                stroke="#fef9c3"
                strokeOpacity="0.45"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
              <path
                d="M32 19V54M20 32.5H44"
                stroke="#fef9c3"
                strokeOpacity="0.32"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </>
      )}

      {/* Unit battlefield status tags */}
      {unit && (
        <div className="unit-status-strip">
          {unit.summoningSick && !keywords.includes('速攻') && (
            <span className="status-tag sick">召喚酔い</span>
          )}
          {unit.skipNextUntap && (
            <span
              className="status-tag frozen-tag"
              title="凍結中：次のターン開始時にアンタップできません"
            >
              ❄ 凍結
            </span>
          )}
          {unit.tapped && <span className="status-tag tapped-tag">タップ</span>}
        </div>
      )}

      {/* Zoom inspect icon button */}
      {onZoom && (
        <button
          type="button"
          className="card-zoom-btn"
          title={`「${card.name}」の詳細を拡大表示`}
          aria-label={`${card.name}の詳細を拡大表示`}
          onClick={(e) => {
            e.stopPropagation();
            onZoom();
          }}
        >
          🔍
        </button>
      )}

      {/* Top row: Cost, Type, Rarity */}
      <div className="card-header-section">
        <div className="card-top-row">
          <span
            className={`cost-orb ${
              isCostReduced ? 'cost-reduced' : isCostIncreased ? 'cost-increased' : ''
            }`}
            title={
              isCostReduced
                ? `コスト軽減中: 基本コスト ${card.cost} → ${dispCost}`
                : isCostIncreased
                ? `コスト増加中: 基本コスト ${card.cost} → ${dispCost}`
                : `コスト: ${card.cost}`
            }
          >
            {dispCost}
          </span>
          <span className="card-type-pill">{TYPE_LABEL[card.type]}</span>
          <span className={`rarity-badge rarity-${card.rarity}`}>{card.rarity}</span>
        </div>

        <div className="card-name" title={card.name}>
          {card.name}
        </div>

        {/* Soul requirements & Colorless indicator */}
        {(soulEntries.length > 0 || card.color === 'rainbow') && (
          <div className="card-soul-row">
            {card.color === 'rainbow' && (
              <span
                className="colorless-pip"
                title="無色カード：ソウルゾーンに置いてもソウルはたまりません"
              >
                無色(加算なし)
              </span>
            )}
            {soulEntries.map(({ color, count }) => (
              <span key={color} className="soul-pip" title={`必要ソウル: ${COLOR_META[color].label} ${count}`}>
                <span
                  className="soul-dot"
                  style={{ background: COLOR_META[color].hex }}
                />
                {COLOR_META[color].jpColor}
                {count}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Effect Text */}
      <div className="card-text-box">{card.text}</div>

      {/* Bottom row: Keywords & Power / Owned */}
      <div className="card-bottom-row">
        <div className="keyword-chips">
          {keywords.map((kw) => (
            <span
              key={kw}
              className={`keyword-chip ${
                kw === 'ブロッカー'
                  ? 'blocker'
                  : kw === '速攻'
                  ? 'haste'
                  : kw === 'オーバーフロー'
                  ? 'overflow'
                  : ''
              }`}
              title={
                kw === 'オーバーフロー'
                  ? 'オーバーフロー(OF)：条件を満たすとコスト0・ソウル無視でバトル場へ登場できる'
                  : undefined
              }
            >
              {kw === 'ブロッカー' ? '🛡ブロッカー' : kw === '速攻' ? '⚡速攻' : '✦OF'}
            </span>
          ))}
          {ownedBadge && (
            <span
              style={{
                fontSize: 9.5,
                fontWeight: 800,
                padding: '1px 5px',
                borderRadius: 4,
                background: 'rgba(0,0,0,0.72)',
                color: '#fde68a',
              }}
            >
              {ownedBadge}
            </span>
          )}
        </div>
        {card.type === 'unit' && (
          <span
            className={powerClass}
            title={`基本パワー: ${basePower}${
              unit?.turnPowerMod
                ? ` / このターン ${unit.turnPowerMod > 0 ? '+' : ''}${unit.turnPowerMod}`
                : ''
            }`}
          >
            P {dispPower}
          </span>
        )}
      </div>
    </div>
  );
};
