import React from 'react';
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
  const meta = COLOR_META[card.color];
  const keywords = effectiveKeywords ?? card.keywords;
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
      style={{
        background: meta.bgGrad,
        opacity: dimmed ? 0.52 : 1,
      }}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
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
      <div>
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
                kw === '速攻' ? 'haste' : kw === 'オーバーフロー' ? 'overflow' : ''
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
