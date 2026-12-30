import React from 'react';
import { Sparkles, X } from 'lucide-react';
import { getEffectiveSoulReq } from '../../shared/engine';
import { BASE_COLORS, CardType, COLOR_META } from '../../shared/types';
import {
  CardInspectionRequest,
  useCardInspector,
} from './CardInspectorContext';
import { CardView } from './CardView';

const CARD_TYPE_LABEL: Record<CardType, string> = {
  unit: 'ユニット',
  spell: 'スペル',
  field: 'フィールド',
};

export interface CardInspectorModalProps {
  /** Optional explicit request override (for direct rendering/testing outside provider) */
  request?: CardInspectionRequest | null;
  /** Optional explicit close callback override */
  onClose?: () => void;
}

export const CardInspectorModal: React.FC<CardInspectorModalProps> = ({
  request: propRequest,
  onClose: propOnClose,
}) => {
  const ctx = useCardInspector();
  const activeRequest = propRequest !== undefined ? propRequest : ctx.inspected;
  const handleClose = propOnClose ?? ctx.closeInspector;

  if (!activeRequest) return null;

  const {
    card,
    unit,
    effectiveCost,
    effectivePower,
    effectiveKeywords,
    powerBreakdown,
    contextBadge,
    ownedCount,
    inDeckCount,
    inDeck,
    isNew,
    artVariant = 'normal',
    actions,
  } = activeRequest;

  const meta = COLOR_META[card.color];
  const req = getEffectiveSoulReq(card);
  const reqCols = BASE_COLORS.filter((c) => (req[c] ?? 0) > 0);
  const basePower = card.power ?? 0;
  const dispPower = effectivePower ?? basePower;
  const dispCost = effectiveCost ?? card.cost;
  const keywords = effectiveKeywords ?? card.keywords;
  const isCostReduced = effectiveCost !== undefined && effectiveCost < card.cost;
  const isCostIncreased = effectiveCost !== undefined && effectiveCost > card.cost;

  const classDisplay =
    card.color === 'rainbow'
      ? meta.label
      : `${meta.jpColor} / ${card.cardClass}`;

  return (
    <div
      className="modal-backdrop card-inspector-backdrop"
      data-testid="card-inspector-modal"
      data-inspected-card-id={card.id}
      role="dialog"
      aria-modal="true"
      aria-label={`${card.name} のカード効果詳細`}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          ctx.resetBackdropIgnore();
        }
      }}
      onClick={() => {
        if (ctx.consumeBackdropIgnore()) return;
        handleClose();
      }}
    >
      <div
        className="modal-card card-inspector-card"
        style={{ '--inspector-accent': meta.hex } as React.CSSProperties}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Meta Header Bar */}
        <div className="card-inspector-header">
          <div className="card-inspector-header-tags">
            {contextBadge && (
              <span
                className={`card-inspector-context-pill tone-${contextBadge.tone}`}
                data-testid="inspector-context-badge"
              >
                {contextBadge.label}
              </span>
            )}
            {isNew && <span className="pack-new-badge">★ NEW!</span>}
            <span
              className="card-inspector-class-tag"
              style={{
                color: meta.hex,
                borderColor: `${meta.hex}66`,
              }}
            >
              <span
                className="soul-dot"
                style={{
                  background: card.color === 'rainbow' ? meta.bgGrad : meta.hex,
                }}
              />
              {classDisplay}
            </span>
            <span className="card-type-pill">{CARD_TYPE_LABEL[card.type]}</span>
            <span className={`rarity-badge rarity-${card.rarity}`}>
              {card.rarity}
            </span>
          </div>

          <button
            type="button"
            className="btn btn-sm card-inspector-close-btn"
            data-testid="card-inspector-close-btn"
            aria-label="カード詳細を閉じる"
            onClick={handleClose}
          >
            <X size={14} /> 閉じる
          </button>
        </div>

        {/* Main Split Body: Left/Top Full-Art Showcase + Right/Bottom Rich Details */}
        <div className="card-inspector-layout">
          <div className="card-inspector-showcase">
            <div className="card-inspector-showcase-glow" aria-hidden="true" />
            <CardView
              card={card}
              unit={unit ?? undefined}
              size="zoom"
              artVariant={artVariant}
              effectiveCost={effectiveCost}
              effectivePower={card.type === 'unit' ? dispPower : undefined}
              effectiveKeywords={keywords}
              inDeck={Boolean(inDeck)}
              ownedBadge={
                ownedCount !== undefined
                  ? inDeckCount !== undefined
                    ? `所持${ownedCount} / 採用${inDeckCount}`
                    : `所持 ${ownedCount}`
                  : undefined
              }
              disableInspector
            />
          </div>

          <div className="card-inspector-details">
            <h2 className="card-inspector-title" data-testid="inspector-card-name">
              {card.name}
            </h2>

            {/* Core Stat Chips: Cost / Soul Req / Power / Ownership */}
            <div className="card-inspector-stats" data-testid="inspector-stats">
              <div
                className={`card-inspector-stat-chip ${
                  isCostReduced ? 'is-buffed' : isCostIncreased ? 'is-debuffed' : ''
                }`}
              >
                <span className="stat-chip-label">コスト</span>
                <strong className="stat-chip-value font-display">
                  {dispCost}
                  {dispCost !== card.cost && (
                    <span className="stat-chip-base"> (基本 {card.cost})</span>
                  )}
                </strong>
              </div>

              {reqCols.length > 0 && (
                <div className="card-inspector-stat-chip">
                  <span className="stat-chip-label">必要ソウル</span>
                  <span className="stat-chip-soul-list">
                    {reqCols.map((c) => (
                      <span
                        key={c}
                        className="soul-pip"
                        style={{ borderColor: COLOR_META[c].hex }}
                      >
                        <span
                          className="soul-dot"
                          style={{ background: COLOR_META[c].hex }}
                        />
                        {COLOR_META[c].jpColor} × {req[c]}
                      </span>
                    ))}
                  </span>
                </div>
              )}

              {card.color === 'rainbow' && (
                <div className="card-inspector-stat-chip">
                  <span className="colorless-pip">無色（ソウル加算なし）</span>
                </div>
              )}

              {card.type === 'unit' && (
                <div
                  className={`card-inspector-stat-chip is-power ${
                    unit && dispPower > basePower
                      ? 'is-buffed'
                      : unit && dispPower < basePower
                      ? 'is-debuffed'
                      : ''
                  }`}
                  data-testid="inspector-power-chip"
                >
                  <span className="stat-chip-label">パワー</span>
                  <strong className="stat-chip-value font-display">
                    {dispPower}
                    {unit && dispPower !== basePower && (
                      <span className="stat-chip-base"> / 基本 {basePower}</span>
                    )}
                  </strong>
                </div>
              )}

              {ownedCount !== undefined && (
                <div className="card-inspector-stat-chip">
                  <span className="stat-chip-label">所持数</span>
                  <strong className="stat-chip-value">
                    {ownedCount}枚
                    {inDeckCount !== undefined ? `（デッキ採用 ${inDeckCount}/4）` : ''}
                  </strong>
                </div>
              )}
            </div>

            {/* Live Battle Power Breakdown (if modified in battle) */}
            {card.type === 'unit' &&
              unit &&
              powerBreakdown &&
              (powerBreakdown.permMod !== 0 ||
                powerBreakdown.turnMod !== 0 ||
                powerBreakdown.passiveMod !== 0) && (
                <div className="card-inspector-power-breakdown">
                  <span>基本 {powerBreakdown.base}</span>
                  {powerBreakdown.permMod !== 0 && (
                    <span
                      style={{
                        color: powerBreakdown.permMod > 0 ? '#6ee7b7' : '#fda4af',
                      }}
                    >
                      永続{' '}
                      {powerBreakdown.permMod > 0
                        ? `+${powerBreakdown.permMod}`
                        : powerBreakdown.permMod}
                    </span>
                  )}
                  {powerBreakdown.turnMod !== 0 && (
                    <span
                      style={{
                        color: powerBreakdown.turnMod > 0 ? '#fde047' : '#fda4af',
                      }}
                    >
                      ターン中{' '}
                      {powerBreakdown.turnMod > 0
                        ? `+${powerBreakdown.turnMod}`
                        : powerBreakdown.turnMod}
                    </span>
                  )}
                  {powerBreakdown.passiveMod !== 0 && (
                    <span
                      style={{
                        color: powerBreakdown.passiveMod > 0 ? '#7dd3fc' : '#fda4af',
                      }}
                    >
                      パッシブ{' '}
                      {powerBreakdown.passiveMod > 0
                        ? `+${powerBreakdown.passiveMod}`
                        : powerBreakdown.passiveMod}
                    </span>
                  )}
                </div>
              )}

            {/* Keywords & Live Battle Status Badges */}
            {(keywords.length > 0 || unit) && (
              <div className="card-inspector-badges" data-testid="inspector-status-badges">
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
                  >
                    {kw === 'ブロッカー'
                      ? '🛡 ブロッカー'
                      : kw === '速攻'
                      ? '⚡ 速攻'
                      : '✦ オーバーフロー'}
                  </span>
                ))}
                {unit && (
                  <>
                    <span
                      className={`status-tag ${unit.tapped ? 'tapped-tag' : 'untapped-tag'}`}
                    >
                      {unit.tapped ? 'タップ中' : 'アンタップ'}
                    </span>
                    {unit.summoningSick && !keywords.includes('速攻') && (
                      <span className="status-tag sick">召喚酔い</span>
                    )}
                    {unit.skipNextUntap && (
                      <span className="status-tag frozen-tag">
                        ❄ 凍結中（次ターン開始時アンタップ不可）
                      </span>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Full Ability / Effect Text Panel */}
            <div className="card-inspector-effect-panel" data-testid="inspector-effect-panel">
              <div className="card-inspector-section-label">
                <Sparkles size={12} /> 能力・効果
              </div>
              <div className="card-inspector-effect-text" data-testid="inspector-effect-text">
                {card.text}
              </div>
            </div>

            {/* Flavor Text */}
            {card.flavor && (
              <blockquote
                className="card-inspector-flavor"
                data-testid="inspector-flavor-text"
              >
                「{card.flavor}」
              </blockquote>
            )}

            {/* Optional Contextual Actions (e.g. Battle quick-attack or DeckBuilder +/-) */}
            {actions && actions.length > 0 && (
              <div className="card-inspector-actions">
                {actions.map((act, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className={`btn btn-sm ${
                      act.tone === 'primary'
                        ? 'btn-primary'
                        : act.tone === 'danger'
                        ? 'btn-danger'
                        : act.tone === 'gold'
                        ? 'btn-gold'
                        : ''
                    }`}
                    disabled={act.disabled}
                    onClick={act.onClick}
                  >
                    {act.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer Hint */}
        <div className="card-inspector-footer">
          <span className="card-inspector-hint">
            画面外クリック・ESC・×ボタンで閉じる
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleClose}
          >
            × 閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
