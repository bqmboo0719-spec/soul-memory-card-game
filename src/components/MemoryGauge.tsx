import React from 'react';
import { CardDef, PlayerId } from '../../shared/types';

export interface EnergyGaugeFeedback {
  key: number;
  kind: 'gain' | 'shift';
  side: 'me' | 'opp';
  amount?: number;
}

interface MemoryGaugeProps {
  /** state.memory (from activePlayer's perspective, -5..+5) */
  activeMemory: number;
  activePlayer: PlayerId;
  viewerId: PlayerId;
  previewCard?: CardDef | null;
  previewEffectiveCost?: number;
  energyFeedback?: EnergyGaugeFeedback | null;
}

const SLOTS = [5, 4, 3, 2, 1, 0, -1, -2, -3, -4, -5];

export const MemoryGauge: React.FC<MemoryGaugeProps> = ({
  activeMemory,
  activePlayer,
  viewerId,
  previewCard,
  previewEffectiveCost,
  energyFeedback = null,
}) => {
  const isMyTurn = activePlayer === viewerId;
  const viewerMemory = isMyTurn ? activeMemory : -activeMemory;
  const effectiveCost = previewCard ? (previewEffectiveCost ?? previewCard.cost) : 0;

  // Calculate preview landing spot if viewer hovers/selects a card on their turn
  let previewLanding: number | null = null;
  let previewWillEndTurn = false;
  let previewUnplayable = false;

  if (isMyTurn && previewCard && activeMemory >= 0) {
    const rawAfterCost = activeMemory - effectiveCost;
    if (rawAfterCost < -5) {
      previewUnplayable = true;
    } else {
      const memGain = previewCard.effects.reduce(
        (sum, e) => sum + (e.type === 'memoryGain' ? e.amount : 0),
        0
      );
      const afterEffect = Math.min(5, rawAfterCost + memGain);
      previewLanding = afterEffect;
      previewWillEndTurn = afterEffect < 0;
    }
  }

  const wrapClasses = [
    'memory-gauge-wrap',
    energyFeedback?.kind === 'gain' ? `is-energy-gain side-${energyFeedback.side}` : '',
    energyFeedback?.kind === 'shift' ? `is-energy-shift side-${energyFeedback.side}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const clampedMemory = Math.max(-5, Math.min(5, viewerMemory));
  const currentSlotIndex = Math.max(0, SLOTS.indexOf(clampedMemory));
  const sliderSideClass =
    clampedMemory > 0 ? 'my-side' : clampedMemory < 0 ? 'opp-side' : 'center-zero';

  return (
    <div className={wrapClasses} data-zone="energy-gauge">
      {energyFeedback?.kind === 'gain' && energyFeedback.amount && (
        <span
          key={energyFeedback.key}
          className={`battle-float-pop is-energy-gain side-${energyFeedback.side}`}
          aria-hidden="true"
        >
          ⚡ +{energyFeedback.amount} エナジー
        </span>
      )}
      <div className="memory-header">
        <span style={{ color: '#7dd3fc' }}>◀ 自分エナジー (5〜1)</span>
        <span style={{ color: '#e2e8f0' }}>
          エナジーゲージ
          {previewCard && isMyTurn && (
            <span
              style={{
                marginLeft: 10,
                fontSize: 11,
                color: previewUnplayable
                  ? '#fb7185'
                  : previewWillEndTurn
                  ? '#fda4af'
                  : '#fde047',
              }}
            >
              {previewUnplayable
                ? `✕ コスト${effectiveCost}：相手5超過のためプレイ不可`
                : previewWillEndTurn
                ? `プレイ後のエナジー → 相手側 ${Math.abs(previewLanding!)}（効果後にターン自動終了）`
                : `プレイ後のエナジー → 自分側 ${previewLanding}（ターン継続！）`}
            </span>
          )}
        </span>
        <span style={{ color: '#fda4af' }}>相手エナジー (1〜5) ▶</span>
      </div>

      <div className="memory-track">
        <div
          className={`memory-slider-indicator ${sliderSideClass}`}
          style={{ '--slot-index': currentSlotIndex } as React.CSSProperties}
          aria-hidden="true"
        />
        {SLOTS.map((val) => {
          const isCurrent = val === clampedMemory;
          const isPreview = previewLanding !== null && val === previewLanding && !isCurrent;
          const sideClass =
            val > 0 ? 'my-side' : val < 0 ? 'opp-side' : 'center-zero';
          const classes = [
            'memory-cell font-display',
            sideClass,
            isCurrent ? 'current-marker' : '',
            isPreview ? (previewWillEndTurn ? 'preview-endturn' : 'preview-marker') : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <div key={val} className={classes}>
              <span className="memory-cell-val">{Math.abs(val)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
