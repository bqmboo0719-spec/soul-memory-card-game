import React, { useId } from 'react';
import { getEffectiveSoulReq } from '../../shared/engine';
import {
  BASE_COLORS,
  CardDef,
  COLOR_META,
  Keyword,
  UnitInstance,
} from '../../shared/types';
import { CardArtVariant, getCardArt } from '../assets/cardArt';
import {
  CardInspectionRequest,
  createLongPressController,
  LONG_PRESS_DELAY_MS,
  LONG_PRESS_MOVE_THRESHOLD_PX,
  LongPressControllerOptions,
  LongPressPointerEventLike,
  useCardInspectGestures,
} from './CardInspectorContext';

export {
  createLongPressController,
  LONG_PRESS_DELAY_MS,
  LONG_PRESS_MOVE_THRESHOLD_PX,
};
export type { LongPressControllerOptions, LongPressPointerEventLike };

export interface CardViewProps {
  card: CardDef;
  unit?: UnitInstance;
  effectiveCost?: number;
  effectivePower?: number;
  effectiveKeywords?: Keyword[];
  overflowReady?: boolean;
  size?: 'normal' | 'compact' | 'mini' | 'zoom';
  variant?: 'default' | 'detail';
  artVariant?: CardArtVariant;
  playable?: boolean;
  inDeck?: boolean;
  selected?: boolean;
  targetable?: boolean;
  blockerHighlight?: boolean;
  dimmed?: boolean;
  ownedBadge?: string;
  disableInspector?: boolean;
  inspectRequest?: Partial<Omit<CardInspectionRequest, 'card'>>;
  onClick?: () => void;
  onZoom?: () => void;
  onLongPress?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

const TYPE_LABEL = {
  unit: 'ユニット',
  spell: 'スペル',
  field: 'フィールド',
} as const;

export const CardView: React.FC<CardViewProps> = ({
  card,
  unit,
  effectiveCost,
  effectivePower,
  effectiveKeywords,
  overflowReady = false,
  size = 'normal',
  variant = 'default',
  artVariant = 'normal',
  playable = false,
  inDeck = false,
  selected = false,
  targetable = false,
  blockerHighlight = false,
  dimmed = false,
  ownedBadge,
  disableInspector = false,
  inspectRequest,
  onClick,
  onZoom,
  onLongPress,
  onMouseEnter,
  onMouseLeave,
}) => {
  const svgUid = useId().replace(/:/g, '');

  const meta = COLOR_META[card.color];
  const keywords = effectiveKeywords ?? card.keywords;
  const isBlocker = keywords.includes('ブロッカー');
  const isHaste = keywords.includes('速攻');
  const isOverflow = keywords.includes('オーバーフロー') || Boolean(card.overflow);
  const keywordOverlayCount = Number(isBlocker) + Number(isHaste) + Number(isOverflow);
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

  const rarityClass = `card-rarity-${card.rarity.toLowerCase()}`;
  const art = getCardArt(card.id, artVariant);
  const isFullArt = Boolean(art);

  const inspectEnabled = !disableInspector;
  const inspectGestures = useCardInspectGestures({
    enabled: inspectEnabled,
    ignoreTarget: (target) =>
      Boolean((target as HTMLElement | null)?.closest?.('.card-zoom-btn')),
    onInspect: onLongPress
      ? (fromLongPress) => {
          if (!fromLongPress && onZoom) {
            onZoom();
          } else {
            onLongPress();
          }
        }
      : undefined,
    getRequest: (fromLongPress) => ({
      card,
      unit: unit ?? undefined,
      effectiveCost,
      effectivePower: card.type === 'unit' ? dispPower : undefined,
      effectiveKeywords: keywords,
      artVariant,
      inDeck,
      ...inspectRequest,
      fromLongPress,
    }),
  });

  const classes = [
    'tcg-card',
    rarityClass,
    size === 'compact'
      ? 'compact'
      : size === 'mini'
      ? 'mini'
      : size === 'zoom'
      ? 'zoom'
      : '',
    art ? 'has-art' : '',
    isFullArt ? 'full-art' : '',
    variant === 'detail' ? 'variant-detail' : '',
    isBlocker ? 'is-blocker' : '',
    isHaste ? 'is-haste' : '',
    isOverflow ? 'is-overflow' : '',
    overflowReady ? 'overflow-ready' : '',
    keywordOverlayCount > 1 ? 'has-multi-keyword-overlay' : '',
    onClick || inspectEnabled ? 'clickable' : '',
    inspectEnabled ? 'long-pressable' : '',
    playable ? 'playable' : '',
    inDeck ? 'card-in-current-deck' : '',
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

  const keywordOverlayNodes = (
    <>
      {/* Overflow (OF) minimal circular magic-circle visual layers (non-blocking) */}
      {isOverflow && (
        <>
          <div className="overflow-aura-layer" aria-hidden="true" />
          <div className="overflow-circle-overlay" aria-hidden="true">
            <svg
              className="overflow-circle-emblem"
              viewBox="0 0 80 80"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <radialGradient id={`of-fill-${svgUid}`} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0.16" />
                  <stop offset="55%" stopColor="#a855f7" stopOpacity="0.08" />
                  <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
                </radialGradient>
                <linearGradient
                  id={`of-stroke-${svgUid}`}
                  x1="10"
                  y1="8"
                  x2="70"
                  y2="72"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#bae6fd" stopOpacity="0.95" />
                  <stop offset="50%" stopColor="#38bdf8" stopOpacity="0.88" />
                  <stop offset="100%" stopColor="#c084fc" stopOpacity="0.9" />
                </linearGradient>
              </defs>
              <circle
                cx="40"
                cy="40"
                r="34"
                fill={`url(#of-fill-${svgUid})`}
                stroke={`url(#of-stroke-${svgUid})`}
                strokeWidth="1.5"
              />
              <circle
                cx="40"
                cy="40"
                r="29"
                stroke={`url(#of-stroke-${svgUid})`}
                strokeWidth="1"
                strokeOpacity="0.68"
                strokeDasharray="3.5 4.5"
              />
              <path
                d="M40 11L65.1 54.5H14.9L40 11Z"
                stroke={`url(#of-stroke-${svgUid})`}
                strokeWidth="1.15"
                strokeOpacity="0.78"
                strokeLinejoin="round"
              />
              <path
                d="M40 69L14.9 25.5H65.1L40 69Z"
                stroke={`url(#of-stroke-${svgUid})`}
                strokeWidth="1.15"
                strokeOpacity="0.72"
                strokeLinejoin="round"
              />
              <circle
                cx="40"
                cy="40"
                r="18.5"
                stroke="#e0f2fe"
                strokeWidth="1"
                strokeOpacity="0.58"
              />
              <circle cx="40" cy="6" r="1.5" fill="#bae6fd" fillOpacity="0.9" />
              <circle cx="74" cy="40" r="1.5" fill="#7dd3fc" fillOpacity="0.85" />
              <circle cx="40" cy="74" r="1.5" fill="#c084fc" fillOpacity="0.9" />
              <circle cx="6" cy="40" r="1.5" fill="#a78bfa" fillOpacity="0.85" />
              <circle cx="40" cy="40" r="2.1" fill="#e0f2fe" fillOpacity="0.75" />
            </svg>
          </div>
        </>
      )}

      {/* Blocker minimal yellow shield visual layers (non-blocking) */}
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
                  <stop offset="0%" stopColor="#fef9c3" stopOpacity="0.22" />
                  <stop offset="55%" stopColor="#facc15" stopOpacity="0.11" />
                  <stop offset="100%" stopColor="#eab308" stopOpacity="0.05" />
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
                  <stop offset="50%" stopColor="#fde047" stopOpacity="0.84" />
                  <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.76" />
                </linearGradient>
              </defs>
              <path
                d="M32 4L56 13.5V34.5C56 50.8 45.6 63.4 32 70C18.4 63.4 8 50.8 8 34.5V13.5L32 4Z"
                fill={`url(#blk-fill-${svgUid})`}
                stroke={`url(#blk-stroke-${svgUid})`}
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
              <path
                d="M32 11.5L49.5 18.5V34C49.5 46.8 41.6 56.9 32 62.4C22.4 56.9 14.5 46.8 14.5 34V18.5L32 11.5Z"
                stroke="#fef9c3"
                strokeOpacity="0.42"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
              <path
                d="M32 19V54M20 32.5H44"
                stroke="#fef9c3"
                strokeOpacity="0.28"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </>
      )}

      {/* Haste (速攻) minimal red lightning-bolt visual layers (non-blocking) */}
      {isHaste && (
        <>
          <div className="haste-aura-layer" aria-hidden="true" />
          <div className="haste-lightning-overlay" aria-hidden="true">
            <svg
              className="haste-lightning-emblem"
              viewBox="0 0 64 76"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <linearGradient
                  id={`hst-fill-${svgUid}`}
                  x1="34"
                  y1="5"
                  x2="28"
                  y2="71"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#fecdd3" stopOpacity="0.26" />
                  <stop offset="50%" stopColor="#f43f5e" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="#be123c" stopOpacity="0.06" />
                </linearGradient>
                <linearGradient
                  id={`hst-stroke-${svgUid}`}
                  x1="18"
                  y1="6"
                  x2="46"
                  y2="70"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#ffe4e6" stopOpacity="0.94" />
                  <stop offset="45%" stopColor="#fb7185" stopOpacity="0.9" />
                  <stop offset="100%" stopColor="#e11d48" stopOpacity="0.86" />
                </linearGradient>
              </defs>
              <path
                d="M38 5L14 40H31L25 71L50 35H33L38 5Z"
                fill={`url(#hst-fill-${svgUid})`}
                stroke={`url(#hst-stroke-${svgUid})`}
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <path
                d="M35 16L22 37H33L29 59"
                stroke="#ffe4e6"
                strokeOpacity="0.46"
                strokeWidth="1.15"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </>
      )}
    </>
  );

  const unitStatusNode = unit ? (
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
  ) : null;

  return (
    <div
      className={classes}
      data-card-id={card.id}
      data-rarity={card.rarity}
      data-has-art={art ? 'true' : undefined}
      data-full-art={isFullArt ? 'true' : undefined}
      data-art-variant={art ? artVariant : undefined}
      data-inspectable={inspectEnabled ? 'true' : undefined}
      data-in-current-deck={inDeck ? 'true' : undefined}
      data-blocker={isBlocker ? 'true' : undefined}
      data-haste={isHaste ? 'true' : undefined}
      data-overflow={isOverflow ? 'true' : undefined}
      style={{
        background: meta.bgGrad,
        opacity: dimmed ? 0.52 : 1,
      }}
      onClick={(e) => {
        if (inspectGestures.consumeSuppressedClick()) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        onClick?.();
      }}
      onPointerDown={inspectGestures.onPointerDown}
      onPointerMove={inspectGestures.onPointerMove}
      onPointerUp={inspectGestures.onPointerUp}
      onPointerCancel={inspectGestures.onPointerCancel}
      onPointerLeave={inspectGestures.onPointerLeave}
      onContextMenu={inspectGestures.onContextMenu}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {isFullArt && art ? (
        /* ===============================================================
           SHADOWVERSE-STYLE FULL-ART CARD FACE
           Edge-to-edge artwork + crisp minimal HUD (Cost / Rarity / Name / Class & Soul / Power)
           NO inline ability text box (full effect available via long-press / right-click everywhere!)
           =============================================================== */
        <>
          <div className="card-art-frame card-full-art-bg">
            <img
              className="card-art-img"
              src={art.src}
              alt={card.name}
              loading={size === 'zoom' ? 'eager' : 'lazy'}
              decoding="async"
              draggable={false}
              style={art.objectPosition ? { objectPosition: art.objectPosition } : undefined}
            />
          </div>

          {keywordOverlayNodes}
          {unitStatusNode}

          {/* Optional hover-reveal zoom icon button (non-cluttering on full-art) */}
          {onZoom && (
            <button
              type="button"
              className="card-zoom-btn"
              title={`「${card.name}」の効果詳細を表示（長押し・右クリックでも可）`}
              aria-label={`${card.name}の詳細を拡大表示`}
              onClick={(e) => {
                e.stopPropagation();
                onZoom();
              }}
            >
              🔍
            </button>
          )}

          {/* Top Edge HUD: Cost Orb (left) & Type + Rarity Badge (right) */}
          <div className="card-full-art-top">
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

            <div className="card-full-art-top-right">
              <span className="card-type-pill">{TYPE_LABEL[card.type]}</span>
              <span className={`rarity-badge rarity-${card.rarity}`}>{card.rarity}</span>
            </div>
          </div>

          {/* Slim Corner Strip for Owned Count or Compact Keyword Icons (never crowds center art) */}
          {(ownedBadge || keywords.length > 0) && (
            <div className="card-full-art-corner-tags">
              {ownedBadge && <span className="card-owned-pill">{ownedBadge}</span>}
              {keywords.length > 0 && (
                <div className="card-full-art-kw-row">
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
                          : kw
                      }
                    >
                      {kw === 'ブロッカー'
                        ? size === 'zoom'
                          ? '🛡ブロッカー'
                          : '🛡'
                        : kw === '速攻'
                        ? size === 'zoom'
                          ? '⚡速攻'
                          : '⚡'
                        : '✦OF'}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Bottom Sleek Dark Gradient Footer: Name + Soul/Class + Power */}
          <div className="card-full-art-footer">
            <div className="card-name" title={card.name}>
              {card.name}
            </div>

            <div className="card-full-art-meta-row">
              <div className="card-full-art-pills">
                {card.color === 'rainbow' && (
                  <span
                    className="colorless-pip"
                    title="無色カード：ソウルゾーンに置いてもソウルはたまりません"
                  >
                    無色
                  </span>
                )}
                {soulEntries.map(({ color, count }) => (
                  <span
                    key={color}
                    className="soul-pip"
                    title={`必要ソウル: ${COLOR_META[color].label} ${count}`}
                  >
                    <span
                      className="soul-dot"
                      style={{ background: COLOR_META[color].hex }}
                    />
                    {COLOR_META[color].jpColor}
                    {count}
                  </span>
                ))}
                {card.color !== 'rainbow' && (
                  <span
                    className="card-class-pill"
                    style={{ borderColor: `${meta.hex}88` }}
                    title={`クラス: ${card.cardClass}（${meta.label}）`}
                  >
                    {card.cardClass}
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

            {variant === 'detail' && (
              <div className="card-detail-inline-text">{card.text}</div>
            )}
          </div>
        </>
      ) : (
        /* ===============================================================
           UNILLUSTRATED CARD FALLBACK LAYOUT
           Keeps clear readable layout until illustration batch arrives,
           with the exact same universal long-press & right-click inspection!
           =============================================================== */
        <>
          {keywordOverlayNodes}
          {unitStatusNode}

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
                  <span
                    key={color}
                    className="soul-pip"
                    title={`必要ソウル: ${COLOR_META[color].label} ${count}`}
                  >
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
              {ownedBadge && <span className="card-owned-pill">{ownedBadge}</span>}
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
        </>
      )}
    </div>
  );
};
