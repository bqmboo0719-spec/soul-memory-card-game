import React, { useEffect, useId, useRef } from 'react';
import { getEffectiveSoulReq } from '../../shared/engine';
import {
  BASE_COLORS,
  CardDef,
  COLOR_META,
  Keyword,
  UnitInstance,
} from '../../shared/types';
import { CardArtVariant, getCardArt } from '../assets/cardArt';

export const LONG_PRESS_DELAY_MS = 380;
export const LONG_PRESS_MOVE_THRESHOLD_PX = 10;

export interface LongPressPointerEventLike {
  pointerId: number;
  pointerType: string;
  button: number;
  clientX: number;
  clientY: number;
}

export interface LongPressControllerOptions {
  delayMs?: number;
  moveThresholdPx?: number;
  onLongPress: () => void;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
}

export function createLongPressController(options: LongPressControllerOptions) {
  const delayMs = options.delayMs ?? LONG_PRESS_DELAY_MS;
  const moveThresholdPx = options.moveThresholdPx ?? LONG_PRESS_MOVE_THRESHOLD_PX;
  const setTimerFn = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimerFn = options.clearTimer ?? ((id) => clearTimeout(id));

  let activePointer: { pointerId: number; startX: number; startY: number } | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let resetSuppressTimerId: ReturnType<typeof setTimeout> | null = null;
  let suppressNextClick = false;

  const clearPendingTimer = () => {
    if (timerId !== null) {
      clearTimerFn(timerId);
      timerId = null;
    }
    activePointer = null;
  };

  const clearResetSuppressTimer = () => {
    if (resetSuppressTimerId !== null) {
      clearTimerFn(resetSuppressTimerId);
      resetSuppressTimerId = null;
    }
  };

  return {
    onPointerDown(e: LongPressPointerEventLike) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      clearPendingTimer();
      clearResetSuppressTimer();
      suppressNextClick = false;
      activePointer = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
      };
      timerId = setTimerFn(() => {
        timerId = null;
        activePointer = null;
        suppressNextClick = true;
        options.onLongPress();
      }, delayMs);
    },

    onPointerMove(e: Pick<LongPressPointerEventLike, 'pointerId' | 'clientX' | 'clientY'>) {
      if (!activePointer || activePointer.pointerId !== e.pointerId) return;
      const dx = e.clientX - activePointer.startX;
      const dy = e.clientY - activePointer.startY;
      if (dx * dx + dy * dy >= moveThresholdPx * moveThresholdPx) {
        clearPendingTimer();
      }
    },

    onPointerEnd(e?: Pick<LongPressPointerEventLike, 'pointerId'>) {
      if (activePointer && (!e || activePointer.pointerId === e.pointerId)) {
        clearPendingTimer();
      }
      if (suppressNextClick) {
        clearResetSuppressTimer();
        resetSuppressTimerId = setTimerFn(() => {
          resetSuppressTimerId = null;
          suppressNextClick = false;
        }, 400);
      }
    },

    consumeSuppressedClick(): boolean {
      if (suppressNextClick) {
        suppressNextClick = false;
        clearResetSuppressTimer();
        return true;
      }
      return false;
    },

    dispose() {
      clearPendingTimer();
      clearResetSuppressTimer();
      suppressNextClick = false;
    },
  };
}

interface CardViewProps {
  card: CardDef;
  unit?: UnitInstance;
  effectiveCost?: number;
  effectivePower?: number;
  effectiveKeywords?: Keyword[];
  overflowReady?: boolean;
  size?: 'normal' | 'compact' | 'mini' | 'zoom';
  artVariant?: CardArtVariant;
  playable?: boolean;
  inDeck?: boolean;
  selected?: boolean;
  targetable?: boolean;
  blockerHighlight?: boolean;
  dimmed?: boolean;
  ownedBadge?: string;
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
};

export const CardView: React.FC<CardViewProps> = ({
  card,
  unit,
  effectiveCost,
  effectivePower,
  effectiveKeywords,
  overflowReady = false,
  size = 'normal',
  artVariant = 'normal',
  playable = false,
  inDeck = false,
  selected = false,
  targetable = false,
  blockerHighlight = false,
  dimmed = false,
  ownedBadge,
  onClick,
  onZoom,
  onLongPress,
  onMouseEnter,
  onMouseLeave,
}) => {
  const svgUid = useId().replace(/:/g, '');
  const onLongPressRef = useRef(onLongPress);
  onLongPressRef.current = onLongPress;
  const globalCleanupRef = useRef<(() => void) | null>(null);
  const longPressControllerRef = useRef<ReturnType<typeof createLongPressController> | null>(null);

  if (!longPressControllerRef.current) {
    longPressControllerRef.current = createLongPressController({
      onLongPress: () => {
        onLongPressRef.current?.();
        if (typeof window !== 'undefined') {
          globalCleanupRef.current?.();
          const handleGlobalPointerEnd = () => {
            longPressControllerRef.current?.onPointerEnd();
            window.removeEventListener('pointerup', handleGlobalPointerEnd);
            window.removeEventListener('pointercancel', handleGlobalPointerEnd);
            globalCleanupRef.current = null;
          };
          globalCleanupRef.current = () => {
            window.removeEventListener('pointerup', handleGlobalPointerEnd);
            window.removeEventListener('pointercancel', handleGlobalPointerEnd);
          };
          window.addEventListener('pointerup', handleGlobalPointerEnd);
          window.addEventListener('pointercancel', handleGlobalPointerEnd);
        }
      },
    });
  }

  useEffect(() => {
    return () => {
      globalCleanupRef.current?.();
      globalCleanupRef.current = null;
      longPressControllerRef.current?.dispose();
    };
  }, []);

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
    isBlocker ? 'is-blocker' : '',
    isHaste ? 'is-haste' : '',
    isOverflow ? 'is-overflow' : '',
    overflowReady ? 'overflow-ready' : '',
    keywordOverlayCount > 1 ? 'has-multi-keyword-overlay' : '',
    onClick || onLongPress ? 'clickable' : '',
    onLongPress ? 'long-pressable' : '',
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

  return (
    <div
      className={classes}
      data-card-id={card.id}
      data-rarity={card.rarity}
      data-has-art={art ? 'true' : undefined}
      data-art-variant={art ? artVariant : undefined}
      data-in-current-deck={inDeck ? 'true' : undefined}
      data-blocker={isBlocker ? 'true' : undefined}
      data-haste={isHaste ? 'true' : undefined}
      data-overflow={isOverflow ? 'true' : undefined}
      style={{
        background: meta.bgGrad,
        opacity: dimmed ? 0.52 : 1,
      }}
      onClick={(e) => {
        if (onLongPress && longPressControllerRef.current?.consumeSuppressedClick()) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        onClick?.();
      }}
      onPointerDown={
        onLongPress
          ? (e) => {
              if ((e.target as HTMLElement | null)?.closest('.card-zoom-btn')) return;
              longPressControllerRef.current?.onPointerDown({
                pointerId: e.pointerId,
                pointerType: e.pointerType,
                button: e.button,
                clientX: e.clientX,
                clientY: e.clientY,
              });
            }
          : undefined
      }
      onPointerMove={
        onLongPress
          ? (e) => {
              longPressControllerRef.current?.onPointerMove({
                pointerId: e.pointerId,
                clientX: e.clientX,
                clientY: e.clientY,
              });
            }
          : undefined
      }
      onPointerUp={
        onLongPress
          ? (e) => {
              longPressControllerRef.current?.onPointerEnd({ pointerId: e.pointerId });
            }
          : undefined
      }
      onPointerCancel={
        onLongPress
          ? (e) => {
              longPressControllerRef.current?.onPointerEnd({ pointerId: e.pointerId });
            }
          : undefined
      }
      onPointerLeave={
        onLongPress
          ? (e) => {
              longPressControllerRef.current?.onPointerEnd({ pointerId: e.pointerId });
            }
          : undefined
      }
      onContextMenu={
        onLongPress
          ? (e) => {
              e.preventDefault();
            }
          : undefined
      }
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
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
                <radialGradient
                  id={`of-fill-${svgUid}`}
                  cx="50%"
                  cy="50%"
                  r="50%"
                >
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

      {/* Dedicated Card Artwork Frame (rendered only when illustration is registered) */}
      {art && (
        <div className="card-art-frame">
          <img
            src={art.src}
            alt={card.name}
            loading="lazy"
            decoding="async"
            style={art.objectPosition ? { objectPosition: art.objectPosition } : undefined}
          />
        </div>
      )}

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
