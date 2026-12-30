import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Eye,
  Layers,
  PackageOpen,
  RotateCw,
  SkipForward,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { getEffectiveSoulReq } from '../../shared/engine';
import { BASE_COLORS, COLOR_META, Rarity } from '../../shared/types';
import { soundEngine } from '../audio/sound';
import { PackResultCard, PackType } from '../store/collection';
import { CardBack } from './CardBack';
import { CardView } from './CardView';

export interface OpeningPackItem {
  packType: PackType;
  packName: string;
  shortName: string;
  subtitle?: string;
  gradient: string;
  border: string;
  pulled: PackResultCard[];
}

export type PackOpeningStage =
  | 'sealed'
  | 'tearing'
  | 'revealing'
  | 'complete'
  | 'batchSummary';

export interface PackCardSlotState {
  item: PackResultCard;
  trueRarity: Rarity;
  initialAuraRarity: Rarity;
  willUpgrade: boolean;
  revealed: boolean;
  upgrading: boolean;
  upgraded: boolean;
  justFlipped: boolean;
}

export interface PackAuraMeta {
  rarity: Rarity;
  jpName: string;
  auraClass: string;
  accentColor: string;
}

export const DEFAULT_UPGRADE_CHANCE = 0.3;

export const PACK_DRAG_TEAR_THRESHOLD_PX = 48;

export type PackSweepMode = 'drag' | 'hover';
export type PackSweepDirection = 'ltr' | 'rtl';

export interface PackSweepInput {
  mode: PackSweepMode;
  isPressed?: boolean;
  anchorX: number | null;
  anchorY: number | null;
  clientX: number;
  clientY: number;
  thresholdPx?: number;
}

export interface PackSweepEvaluation {
  anchorX: number | null;
  anchorY: number | null;
  direction: PackSweepDirection;
  progress: number;
  triggered: boolean;
  moved: boolean;
}

/**
 * Returns true only when the user is actively holding down the primary mouse button
 * (or actively touch/pen dragging). Unpressed mouse hover (buttons === 0) ALWAYS returns false.
 */
export function isPackGesturePointerPressed(
  pointerType: string,
  buttons: number,
  hasActiveDrag: boolean
): boolean {
  if (pointerType === 'mouse') {
    return (buttons & 1) === 1;
  }
  return hasActiveDrag || buttons > 0;
}

/**
 * Pure gesture evaluator for Stage 1 sealed pack horizontal swipe (pressed-click drag & touch swipe).
 * - Unpressed mouse hover (mode === 'hover' or isPressed === false) NEVER anchors, previews, or tears.
 * - Active pressed drag / touch swipe triggers once horizontal travel reaches >= 48px (LTR or RTL).
 */
export function evaluatePackHorizontalSweep(input: PackSweepInput): PackSweepEvaluation {
  const { mode, anchorX, anchorY, clientX, clientY } = input;
  const isPressed = input.isPressed ?? mode === 'drag';
  const thresholdPx = input.thresholdPx ?? PACK_DRAG_TEAR_THRESHOLD_PX;

  if (mode === 'hover' || !isPressed) {
    return {
      anchorX: null,
      anchorY: null,
      direction: 'ltr',
      progress: 0,
      triggered: false,
      moved: false,
    };
  }

  if (anchorX === null || anchorY === null) {
    return {
      anchorX: clientX,
      anchorY: clientY,
      direction: 'ltr',
      progress: 0.08,
      triggered: false,
      moved: false,
    };
  }

  const signedDx = clientX - anchorX;
  const absDx = Math.abs(signedDx);
  const absDy = Math.abs(clientY - anchorY);
  const direction: PackSweepDirection = signedDx < 0 ? 'rtl' : 'ltr';
  const moved = absDx > 8 || absDy > 8;
  const rawRatio = thresholdPx > 0 ? absDx / thresholdPx : 1;
  const progress = Math.min(1, Math.max(0.08, rawRatio));
  const triggered = absDx >= thresholdPx;

  return {
    anchorX,
    anchorY,
    direction,
    progress,
    triggered,
    moved,
  };
}

export type CardSweepMode = 'hover' | 'swipe';

export interface CardSweepFlipInput {
  mode: CardSweepMode;
  isPressed?: boolean;
  cardIndex: number;
  revealed: boolean;
  upgrading: boolean;
}

/**
 * Pure eligibility check for Stage 2 card flip via pressed-click drag or touch horizontal swipe.
 * - Unpressed mouse hover (mode === 'hover' or isPressed === false) NEVER flips cards.
 * - Already-revealed or currently-upgrading cards NEVER flip again.
 */
export function shouldTriggerCardSweepFlip(input: CardSweepFlipInput): boolean {
  const { mode, cardIndex, revealed, upgrading } = input;
  const isPressed = input.isPressed ?? mode === 'swipe';
  if (mode === 'hover' || !isPressed) return false;
  if (cardIndex < 0 || revealed || upgrading) return false;
  return true;
}

export interface CardSlotHitBox {
  index: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Hit-tests a pointer/touch point against card slot bounding boxes and returns the hit card index.
 */
export function findHitPackCardIndex(
  clientX: number,
  clientY: number,
  boxes: ReadonlyArray<CardSlotHitBox>
): number | null {
  for (const box of boxes) {
    if (
      clientX >= box.left &&
      clientX <= box.right &&
      clientY >= box.top &&
      clientY <= box.bottom
    ) {
      return box.index;
    }
  }
  return null;
}

/**
 * Resolves the ordered, deduplicated list of unflipped card indices hit along an active pressed swipe path.
 */
export function collectSwipeFlipIndices(
  points: ReadonlyArray<{ x: number; y: number }>,
  boxes: ReadonlyArray<CardSlotHitBox>,
  slots: ReadonlyArray<Pick<PackCardSlotState, 'revealed' | 'upgrading'>>,
  options?: { isPressed?: boolean }
): number[] {
  if (options?.isPressed === false) return [];
  const seen = new Set<number>();
  const flipped: number[] = [];
  for (const pt of points) {
    const idx = findHitPackCardIndex(pt.x, pt.y, boxes);
    if (idx === null || seen.has(idx)) continue;
    const slot = slots[idx];
    if (!slot || slot.revealed || slot.upgrading) continue;
    seen.add(idx);
    flipped.push(idx);
  }
  return flipped;
}

export const RARITY_RANK: Record<Rarity, number> = {
  C: 0,
  R: 1,
  SR: 2,
  UR: 3,
};

export function getDowngradedAuraRarity(rarity: Rarity): Rarity {
  if (rarity === 'UR') return 'SR';
  if (rarity === 'SR') return 'R';
  return rarity;
}

export function getHighestRarity(items: PackResultCard[]): Rarity {
  let highest: Rarity = 'C';
  for (const item of items) {
    if (RARITY_RANK[item.card.rarity] > RARITY_RANK[highest]) {
      highest = item.card.rarity;
    }
  }
  return highest;
}

export function getPackAuraMeta(rarity: Rarity): PackAuraMeta {
  switch (rarity) {
    case 'UR':
      return {
        rarity: 'UR',
        jpName: 'ウルトラレア',
        auraClass: 'aura-ur',
        accentColor: '#fde047',
      };
    case 'SR':
      return {
        rarity: 'SR',
        jpName: 'スーパーレア',
        auraClass: 'aura-sr',
        accentColor: '#fbbf24',
      };
    case 'R':
      return {
        rarity: 'R',
        jpName: 'レア',
        auraClass: 'aura-r',
        accentColor: '#38bdf8',
      };
    default:
      return {
        rarity: 'C',
        jpName: 'コモン',
        auraClass: 'aura-c',
        accentColor: '#cbd5e1',
      };
  }
}

export function preparePackCardSlots(
  pulled: PackResultCard[],
  rng: () => number = Math.random,
  upgradeChance = DEFAULT_UPGRADE_CHANCE
): PackCardSlotState[] {
  const clampedChance = Math.max(0, Math.min(1, upgradeChance));
  return pulled.map((item) => {
    const trueRarity = item.card.rarity;
    const canUpgrade = trueRarity === 'SR' || trueRarity === 'UR';
    const willUpgrade = canUpgrade && rng() < clampedChance;
    const initialAuraRarity = willUpgrade ? getDowngradedAuraRarity(trueRarity) : trueRarity;
    return {
      item,
      trueRarity,
      initialAuraRarity,
      willUpgrade,
      revealed: false,
      upgrading: false,
      upgraded: false,
      justFlipped: false,
    };
  });
}

export function playRarityFlipSfx(rarity: Rarity): void {
  switch (rarity) {
    case 'UR':
      soundEngine.playPackFlipUR();
      break;
    case 'SR':
      soundEngine.playPackFlipSR();
      break;
    case 'R':
      soundEngine.playPackFlipR();
      break;
    default:
      soundEngine.playPackFlipC();
      break;
  }
}

function summarizePulls(items: PackResultCard[]): {
  counts: Record<Rarity, number>;
  newCount: number;
} {
  const counts: Record<Rarity, number> = { UR: 0, SR: 0, R: 0, C: 0 };
  let newCount = 0;
  for (const entry of items) {
    counts[entry.card.rarity]++;
    if (entry.isNew) newCount++;
  }
  return { counts, newCount };
}

export interface PackOpeningModalProps {
  packs: OpeningPackItem[];
  onClose: () => void;
  onBuyAgain?: () => void;
  buyAgainLabel?: string;
  buyAgainDisabled?: boolean;
  contextLabel?: string;
  rng?: () => number;
  upgradeChance?: number;
  initialStage?: PackOpeningStage;
  initialRevealedIndices?: number[];
  initialPackIndex?: number;
}

const TYPE_LABEL = {
  unit: 'ユニット',
  spell: 'スペル',
  field: 'フィールド',
} as const;

export const PackOpeningModal: React.FC<PackOpeningModalProps> = ({
  packs,
  onClose,
  onBuyAgain,
  buyAgainLabel,
  buyAgainDisabled = false,
  contextLabel = 'パック開封',
  rng = Math.random,
  upgradeChance = DEFAULT_UPGRADE_CHANCE,
  initialStage = 'sealed',
  initialRevealedIndices,
  initialPackIndex = 0,
}) => {
  const safeInitialPackIdx =
    packs.length > 0 ? Math.max(0, Math.min(packs.length - 1, initialPackIndex)) : 0;

  const [currentPackIndex, setCurrentPackIndex] = useState<number>(safeInitialPackIdx);
  const [stage, setStage] = useState<PackOpeningStage>(initialStage);
  const [slots, setSlots] = useState<PackCardSlotState[]>(() => {
    const pack = packs[safeInitialPackIdx];
    if (!pack) return [];
    const prepared = preparePackCardSlots(pack.pulled, rng, upgradeChance);
    if (initialStage === 'complete' || initialStage === 'batchSummary') {
      return prepared.map((s) => ({ ...s, revealed: true }));
    }
    if (initialRevealedIndices && initialRevealedIndices.length > 0) {
      const revealedSet = new Set(initialRevealedIndices);
      return prepared.map((s, idx) =>
        revealedSet.has(idx) ? { ...s, revealed: true } : s
      );
    }
    return prepared;
  });

  const [zoomedItem, setZoomedItem] = useState<PackResultCard | null>(null);
  const [slashProgress, setSlashProgress] = useState<number>(0);
  const [slashDirection, setSlashDirection] = useState<PackSweepDirection>('ltr');
  const [isDraggingPack, setIsDraggingPack] = useState<boolean>(false);
  const [isSwipingCards, setIsSwipingCards] = useState<boolean>(false);
  const [stageFlashRarity, setStageFlashRarity] = useState<Rarity | 'upgrade' | null>(null);
  const [isRevealingAll, setIsRevealingAll] = useState<boolean>(false);

  const timersRef = useRef<number[]>([]);
  const dragStartRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const suppressNextPackClickRef = useRef<boolean>(false);
  const slotsRef = useRef<PackCardSlotState[]>(slots);
  slotsRef.current = slots;

  const flippedIndicesRef = useRef<Set<number>>(
    new Set(
      slots
        .map((s, idx) => (s.revealed || s.upgrading ? idx : -1))
        .filter((idx) => idx >= 0)
    )
  );
  const cardFanRef = useRef<HTMLDivElement | null>(null);
  const cardSwipeActiveRef = useRef<boolean>(false);
  const cardSwipeStartRef = useRef<{
    x: number;
    y: number;
    startCardIndex: number | null;
  } | null>(null);
  const lastSwipePointRef = useRef<{ x: number; y: number } | null>(null);
  const cardSwipeMovedRef = useRef<boolean>(false);
  const suppressNextCardClickRef = useRef<boolean>(false);

  const clearAllTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    if (typeof window === 'undefined') return;
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
  }, []);

  useEffect(() => {
    return () => {
      clearAllTimers();
    };
  }, [clearAllTimers]);

  // Reset gesture tracking whenever stage or active pack changes
  useEffect(() => {
    if (stage === 'sealed') {
      dragStartRef.current = null;
      suppressNextPackClickRef.current = false;
      setIsDraggingPack(false);
      setSlashProgress(0);
      setSlashDirection('ltr');
    } else if (stage === 'revealing') {
      cardSwipeActiveRef.current = false;
      cardSwipeStartRef.current = null;
      lastSwipePointRef.current = null;
      cardSwipeMovedRef.current = false;
      suppressNextCardClickRef.current = false;
      setIsSwipingCards(false);
    }
  }, [stage, currentPackIndex]);

  // Escape key closes zoom overlay cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && zoomedItem) {
        setZoomedItem(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomedItem]);

  const currentPack = packs[currentPackIndex];
  const remainingPacks = Math.max(0, packs.length - 1 - currentPackIndex);
  const unrevealedCount = slots.filter((s) => !s.revealed).length;
  const anyUpgrading = slots.some((s) => s.upgrading);

  const triggerStageFlash = useCallback(
    (kind: Rarity | 'upgrade', durationMs = 520) => {
      setStageFlashRarity(kind);
      scheduleTimer(() => {
        setStageFlashRarity((prev) => (prev === kind ? null : prev));
      }, durationMs);
    },
    [scheduleTimer]
  );

  // Stage 1 -> Stage 2: Tear open the sealed booster pack
  const handleTearPack = useCallback(() => {
    if (stage !== 'sealed') return;
    clearAllTimers();
    dragStartRef.current = null;
    setIsDraggingPack(false);
    setSlashProgress(1);
    setStage('tearing');
    soundEngine.playPackTear();

    scheduleTimer(() => {
      setStage('revealing');
      setSlashProgress(0);
    }, 520);
  }, [stage, clearAllTimers, scheduleTimer]);

  // Pressed-Click Drag / Touch Horizontal Swipe across the sealed pack foil to slice open
  const handlePackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stage !== 'sealed') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, moved: false };
    setIsDraggingPack(true);
    setSlashProgress(0.08);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic pointer capture errors
    }
  };

  const handlePackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stage !== 'sealed') return;

    // Never tear or show slash progress on unpressed mouse hover!
    const pressed = isPackGesturePointerPressed(
      e.pointerType,
      e.buttons,
      dragStartRef.current !== null
    );
    if (!pressed) {
      if (dragStartRef.current) {
        dragStartRef.current = null;
        setIsDraggingPack(false);
        setSlashProgress(0);
      }
      return;
    }

    // Allow pressed mouse drag that started slightly outside the pack foil to slice cleanly
    if (!dragStartRef.current) {
      dragStartRef.current = { x: e.clientX, y: e.clientY, moved: true };
      setIsDraggingPack(true);
      setSlashProgress(0.08);
      return;
    }

    const res = evaluatePackHorizontalSweep({
      mode: 'drag',
      isPressed: true,
      anchorX: dragStartRef.current.x,
      anchorY: dragStartRef.current.y,
      clientX: e.clientX,
      clientY: e.clientY,
    });
    if (res.moved) {
      dragStartRef.current.moved = true;
    }
    setSlashDirection(res.direction);
    setSlashProgress(res.progress);
    if (res.triggered) {
      dragStartRef.current = null;
      suppressNextPackClickRef.current = true;
      handleTearPack();
    }
  };

  const handlePackPointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    let captured = false;
    try {
      captured = e.currentTarget.hasPointerCapture(e.pointerId);
    } catch {
      captured = false;
    }
    if (!captured) {
      dragStartRef.current = null;
      setIsDraggingPack(false);
      if (stage === 'sealed') {
        setSlashProgress(0);
      }
    }
  };

  const handlePackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const wasMoved = dragStartRef.current.moved;
    dragStartRef.current = null;
    setIsDraggingPack(false);
    setSlashProgress(0);
    if (!wasMoved && stage === 'sealed') {
      suppressNextPackClickRef.current = true;
      handleTearPack();
    }
  };

  // Flip a single card (handles 昇格演出 surprise if willUpgrade is true!)
  const flipSingleCard = useCallback(
    (idx: number) => {
      if (stage !== 'revealing' || isRevealingAll) return;
      if (flippedIndicesRef.current.has(idx)) return;
      const target = slotsRef.current[idx];
      if (!target || target.revealed || target.upgrading) return;
      flippedIndicesRef.current.add(idx);

      const finishReveal = (didUpgrade: boolean) => {
        playRarityFlipSfx(target.trueRarity);
        if (target.trueRarity === 'UR' || target.trueRarity === 'SR') {
          triggerStageFlash(target.trueRarity, target.trueRarity === 'UR' ? 760 : 520);
        }
        setSlots((prev) => {
          const next = prev.map((slot, i) =>
            i === idx
              ? {
                  ...slot,
                  revealed: true,
                  upgrading: false,
                  upgraded: didUpgrade,
                  justFlipped: true,
                }
              : slot
          );
          if (next.every((s) => s.revealed)) {
            scheduleTimer(() => {
              setStage((curr) => (curr === 'revealing' ? 'complete' : curr));
            }, target.trueRarity === 'UR' ? 620 : 380);
          }
          return next;
        });

        scheduleTimer(() => {
          setSlots((prev) =>
            prev.map((slot, i) => (i === idx ? { ...slot, justFlipped: false } : slot))
          );
        }, 900);
      };

      if (target.willUpgrade) {
        // Dramatic Rarity Upgrade (昇格演出!) before flipping!
        soundEngine.playPackUpgrade();
        triggerStageFlash('upgrade', 640);
        setSlots((prev) =>
          prev.map((slot, i) => (i === idx ? { ...slot, upgrading: true } : slot))
        );
        scheduleTimer(() => {
          finishReveal(true);
        }, 600);
      } else {
        finishReveal(false);
      }
    },
    [stage, isRevealingAll, scheduleTimer, triggerStageFlash]
  );

  // Hit-test a screen point against Stage 2 card slots (elementFromPoint + bounding-rect fallback)
  const resolveCardIndexAtPoint = useCallback((clientX: number, clientY: number): number | null => {
    if (typeof document !== 'undefined' && typeof document.elementFromPoint === 'function') {
      const hitEl = document.elementFromPoint(clientX, clientY);
      const slotEl = hitEl?.closest?.('[data-pack-card-index]') as HTMLElement | null;
      const rawIdx = slotEl?.getAttribute('data-pack-card-index');
      if (rawIdx !== null && rawIdx !== undefined) {
        const parsed = Number.parseInt(rawIdx, 10);
        if (!Number.isNaN(parsed)) return parsed;
      }
    }

    const fanEl = cardFanRef.current;
    if (!fanEl) return null;
    const slotNodes = fanEl.querySelectorAll<HTMLElement>('[data-pack-card-index]');
    const boxes: CardSlotHitBox[] = [];
    slotNodes.forEach((node) => {
      const raw = node.getAttribute('data-pack-card-index');
      const idx = raw !== null ? Number.parseInt(raw, 10) : Number.NaN;
      if (Number.isNaN(idx)) return;
      const rect = node.getBoundingClientRect();
      boxes.push({
        index: idx,
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      });
    });
    return findHitPackCardIndex(clientX, clientY, boxes);
  }, []);

  const flipCardIfSwipeEligible = useCallback(
    (cardIndex: number | null) => {
      if (cardIndex === null || stage !== 'revealing') return;
      const slot = slotsRef.current[cardIndex];
      if (!slot) return;
      const eligible = shouldTriggerCardSweepFlip({
        mode: 'swipe',
        isPressed: true,
        cardIndex,
        revealed: slot.revealed,
        upgrading: slot.upgrading,
      });
      if (eligible) {
        flipSingleCard(cardIndex);
      }
    },
    [stage, flipSingleCard]
  );

  // Stage 2: Continuous pressed-click drag / touch horizontal swipe across the 5-card row
  const beginCardSwipe = (clientX: number, clientY: number) => {
    if (stage !== 'revealing') return;
    cardSwipeActiveRef.current = true;
    cardSwipeMovedRef.current = false;
    lastSwipePointRef.current = { x: clientX, y: clientY };
    cardSwipeStartRef.current = {
      x: clientX,
      y: clientY,
      startCardIndex: resolveCardIndexAtPoint(clientX, clientY),
    };
  };

  const moveCardSwipe = (clientX: number, clientY: number) => {
    if (stage !== 'revealing' || !cardSwipeActiveRef.current || !cardSwipeStartRef.current) return;
    const start = cardSwipeStartRef.current;
    const dx = Math.abs(clientX - start.x);
    const dy = Math.abs(clientY - start.y);

    if (!cardSwipeMovedRef.current && (dx > 8 || dy > 8)) {
      cardSwipeMovedRef.current = true;
      setIsSwipingCards(true);
      // Also flip the card where the pressed drag / touch swipe began
      flipCardIfSwipeEligible(start.startCardIndex);
    }

    if (cardSwipeMovedRef.current) {
      const prev = lastSwipePointRef.current ?? { x: clientX, y: clientY };
      const segDist = Math.hypot(clientX - prev.x, clientY - prev.y);
      const steps = Math.max(1, Math.min(12, Math.ceil(segDist / 40)));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const sx = prev.x + (clientX - prev.x) * t;
        const sy = prev.y + (clientY - prev.y) * t;
        const hitIdx = resolveCardIndexAtPoint(sx, sy);
        flipCardIfSwipeEligible(hitIdx);
      }
    }

    lastSwipePointRef.current = { x: clientX, y: clientY };
  };

  const endCardSwipe = useCallback(() => {
    if (cardSwipeMovedRef.current) {
      suppressNextCardClickRef.current = true;
      scheduleTimer(() => {
        suppressNextCardClickRef.current = false;
      }, 140);
    }
    cardSwipeActiveRef.current = false;
    cardSwipeStartRef.current = null;
    lastSwipePointRef.current = null;
    cardSwipeMovedRef.current = false;
    setIsSwipingCards(false);
  }, [scheduleTimer]);

  // Cleanly end active Stage 2 drag if pointer is released outside the card fan
  useEffect(() => {
    if (stage !== 'revealing' || typeof window === 'undefined') return;
    const onGlobalPointerEnd = () => {
      if (cardSwipeActiveRef.current) {
        endCardSwipe();
      }
    };
    window.addEventListener('pointerup', onGlobalPointerEnd);
    window.addEventListener('pointercancel', onGlobalPointerEnd);
    return () => {
      window.removeEventListener('pointerup', onGlobalPointerEnd);
      window.removeEventListener('pointercancel', onGlobalPointerEnd);
    };
  }, [stage, endCardSwipe]);

  const handleCardFanPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stage !== 'revealing') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    beginCardSwipe(e.clientX, e.clientY);
  };

  const handleCardFanPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stage !== 'revealing') return;
    // Never flip on unpressed mouse hover! Require held primary mouse button or active touch swipe.
    const pressed = isPackGesturePointerPressed(
      e.pointerType,
      e.buttons,
      cardSwipeActiveRef.current
    );
    if (!pressed) {
      if (cardSwipeActiveRef.current) {
        endCardSwipe();
      }
      return;
    }
    if (!cardSwipeActiveRef.current) {
      beginCardSwipe(e.clientX, e.clientY);
      cardSwipeMovedRef.current = true;
      setIsSwipingCards(true);
      flipCardIfSwipeEligible(resolveCardIndexAtPoint(e.clientX, e.clientY));
    }
    moveCardSwipe(e.clientX, e.clientY);
  };

  const handleCardFanTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (stage !== 'revealing' || e.touches.length !== 1) return;
    if (cardSwipeActiveRef.current) return;
    const touch = e.touches[0];
    beginCardSwipe(touch.clientX, touch.clientY);
  };

  const handleCardFanTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (stage !== 'revealing' || e.touches.length === 0) return;
    const touch = e.touches[0];
    if (!cardSwipeActiveRef.current) {
      beginCardSwipe(touch.clientX, touch.clientY);
    }
    moveCardSwipe(touch.clientX, touch.clientY);
  };

  // Flip all remaining cards in quick staggered succession
  const handleRevealAll = useCallback(() => {
    if (stage !== 'revealing' || isRevealingAll) return;
    const pendingIndices = slots
      .map((s, idx) => (!s.revealed && !s.upgrading ? idx : -1))
      .filter((idx) => idx >= 0);

    if (pendingIndices.length === 0) {
      setStage('complete');
      return;
    }

    setIsRevealingAll(true);
    for (const idx of pendingIndices) {
      flippedIndicesRef.current.add(idx);
    }
    const pendingItems = pendingIndices.map((idx) => slots[idx]);
    const highestPending = getHighestRarity(pendingItems.map((s) => s.item));
    const hasUpgrade = pendingItems.some((s) => s.willUpgrade);

    if (hasUpgrade) {
      soundEngine.playPackUpgrade();
      triggerStageFlash('upgrade', 540);
    }

    const baseDelay = hasUpgrade ? 340 : 0;

    if (hasUpgrade) {
      setSlots((prev) =>
        prev.map((slot, idx) =>
          pendingIndices.includes(idx) && slot.willUpgrade
            ? { ...slot, upgrading: true }
            : slot
        )
      );
    }

    pendingIndices.forEach((slotIdx, order) => {
      scheduleTimer(() => {
        const slotObj = slots[slotIdx];
        if (order === pendingIndices.length - 1) {
          playRarityFlipSfx(highestPending);
          if (highestPending === 'UR' || highestPending === 'SR') {
            triggerStageFlash(highestPending, highestPending === 'UR' ? 760 : 500);
          }
        } else if (slotObj && (slotObj.trueRarity === 'C' || slotObj.trueRarity === 'R')) {
          soundEngine.playPackFlipC();
        }

        setSlots((prev) =>
          prev.map((s, i) =>
            i === slotIdx
              ? {
                  ...s,
                  revealed: true,
                  upgrading: false,
                  upgraded: s.willUpgrade,
                  justFlipped: true,
                }
              : s
          )
        );
      }, baseDelay + order * 110);
    });

    const totalDelay = baseDelay + pendingIndices.length * 110 + 420;
    scheduleTimer(() => {
      setIsRevealingAll(false);
      setSlots((prev) => prev.map((s) => ({ ...s, justFlipped: false, upgrading: false })));
      setStage((curr) => (curr === 'revealing' ? 'complete' : curr));
    }, totalDelay);
  }, [stage, isRevealingAll, slots, scheduleTimer, triggerStageFlash]);

  // Top-right Skip button: immediately jump to results without losing any cards
  const handleSkip = useCallback(() => {
    clearAllTimers();
    setIsRevealingAll(false);
    setIsDraggingPack(false);
    setIsSwipingCards(false);
    setSlashProgress(0);
    for (let i = 0; i < slotsRef.current.length; i++) {
      flippedIndicesRef.current.add(i);
    }

    const remainingAllCards = packs
      .slice(currentPackIndex)
      .flatMap((p) => p.pulled);
    const highestOverall = getHighestRarity(remainingAllCards);
    playRarityFlipSfx(highestOverall);

    setSlots((prev) =>
      prev.map((s) => ({
        ...s,
        revealed: true,
        upgrading: false,
        upgraded: s.upgraded || s.willUpgrade,
        justFlipped: false,
      }))
    );

    if (packs.length > 1) {
      setStage('batchSummary');
    } else {
      setStage('complete');
    }
  }, [clearAllTimers, packs, currentPackIndex]);

  // Advance to the next queued pack
  const handleNextPack = useCallback(() => {
    const nextIdx = currentPackIndex + 1;
    if (nextIdx >= packs.length) {
      setStage('batchSummary');
      return;
    }
    clearAllTimers();
    setIsRevealingAll(false);
    setZoomedItem(null);
    setSlashProgress(0);
    setSlashDirection('ltr');
    setIsSwipingCards(false);
    setStageFlashRarity(null);
    flippedIndicesRef.current = new Set();
    setCurrentPackIndex(nextIdx);
    setSlots(preparePackCardSlots(packs[nextIdx].pulled, rng, upgradeChance));
    setStage('sealed');
  }, [currentPackIndex, packs, clearAllTimers, rng, upgradeChance]);

  // Jump straight to all-packs summary (for remaining packs)
  const handleViewBatchSummary = useCallback(() => {
    clearAllTimers();
    setIsRevealingAll(false);
    const remainingCards = packs
      .slice(currentPackIndex + 1)
      .flatMap((p) => p.pulled);
    if (remainingCards.length > 0) {
      playRarityFlipSfx(getHighestRarity(remainingCards));
    }
    setStage('batchSummary');
  }, [clearAllTimers, packs, currentPackIndex]);

  const currentPackSummary = useMemo(
    () => (currentPack ? summarizePulls(currentPack.pulled) : { counts: { UR: 0, SR: 0, R: 0, C: 0 }, newCount: 0 }),
    [currentPack]
  );

  const allPacksSummary = useMemo(
    () => summarizePulls(packs.flatMap((p) => p.pulled)),
    [packs]
  );

  if (!currentPack) return null;

  const isMultiPack = packs.length > 1;
  const showSkipButton = stage !== 'batchSummary' && !(stage === 'complete' && !isMultiPack);

  return (
    <div
      className={`pack-theater-backdrop ${
        stageFlashRarity ? `stage-flash-${stageFlashRarity.toLowerCase()}` : ''
      }`}
      data-pack-modal="true"
      data-pack-stage={stage}
      role="dialog"
      aria-modal="true"
      aria-label="パック開封演出"
    >
      {/* Ambient DCG Theater Radial Spotlight */}
      <div
        className="pack-theater-ambient"
        style={{
          background: `radial-gradient(circle at 50% 44%, ${currentPack.border}33 0%, rgba(15,23,42,0.2) 48%, rgba(2,6,18,0.96) 100%)`,
        }}
        aria-hidden="true"
      />

      {/* Top HUD Bar */}
      <div className="pack-theater-topbar">
        <div className="pack-theater-topbar-left">
          <span className="pack-context-pill">
            <PackageOpen size={14} /> {contextLabel}
          </span>
          {isMultiPack && (
            <span className="pack-counter-pill font-display">
              PACK {currentPackIndex + 1} / {packs.length}
            </span>
          )}
          <span className="pack-name-pill" style={{ borderColor: `${currentPack.border}88` }}>
            {currentPack.packName}
          </span>
        </div>

        <div className="pack-theater-topbar-right">
          {showSkipButton && (
            <button
              type="button"
              className="btn btn-sm pack-skip-btn"
              data-no-ui-se="true"
              onClick={handleSkip}
            >
              <SkipForward size={14} /> スキップ（一気に結果を見る）
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm pack-close-icon-btn"
            aria-label="パック開封を閉じる"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* =================================================================
          STAGE 1: SEALED PACK PRESENTATION & TEAR / SLASH
         ================================================================= */}
      {(stage === 'sealed' || stage === 'tearing') && (
        <div className="pack-sealed-stage">
          <div className="pack-stage-heading">
            <div className="pack-stage-kicker font-display">
              {isMultiPack
                ? `PACK ${currentPackIndex + 1} OF ${packs.length} // READY TO OPEN`
                : 'SOUL ENERGY BOOSTER // READY TO OPEN'}
            </div>
            <h2 className="pack-stage-title">{currentPack.packName}</h2>
            <p className="pack-stage-subtitle">
              {currentPack.subtitle ?? '5枚封入・5枚目は R 以上確定！'}
            </p>
          </div>

          {/* Interactive Sealed Foil Pack */}
          <div className={`pack-foil-arena ${stage === 'tearing' ? 'is-tearing' : ''}`}>
            {/* Shockwave & Flash layers during tear */}
            {stage === 'tearing' && (
              <>
                <div className="pack-burst-flash" aria-hidden="true" />
                <div
                  className="pack-shockwave-ring"
                  style={{ borderColor: currentPack.border }}
                  aria-hidden="true"
                />
                <div className="pack-slash-beam" aria-hidden="true" />
              </>
            )}

            <div
              className={`pack-foil-card ${isDraggingPack ? 'is-dragging' : ''} ${
                stage === 'tearing' ? 'is-tearing' : ''
              }`}
              data-no-ui-se="true"
              data-sealed-pack="true"
              role="button"
              tabIndex={0}
              aria-label={`${currentPack.packName}を開封する`}
              style={
                {
                  borderColor: currentPack.border,
                  boxShadow: `0 20px 55px rgba(0,0,0,0.75), 0 0 42px ${currentPack.border}66`,
                  '--slash-progress': slashProgress,
                } as React.CSSProperties
              }
              onPointerDown={handlePackPointerDown}
              onPointerMove={handlePackPointerMove}
              onPointerLeave={handlePackPointerLeave}
              onPointerUp={handlePackPointerUp}
              onPointerCancel={() => {
                dragStartRef.current = null;
                setIsDraggingPack(false);
                setSlashProgress(0);
              }}
              onDragStart={(e) => e.preventDefault()}
              onClick={() => {
                if (suppressNextPackClickRef.current) {
                  suppressNextPackClickRef.current = false;
                  return;
                }
                handleTearPack();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleTearPack();
                }
              }}
            >
              {/* Top Crimped Foil Tear Strip */}
              <div
                className="pack-foil-top-strip"
                style={{ background: currentPack.gradient, borderBottomColor: currentPack.border }}
              >
                <div className="pack-foil-crimp" aria-hidden="true" />
                <div className="pack-tear-guide">
                  <span className="pack-tear-arrow" aria-hidden="true">→</span>
                  <span>クリックしたまま横にドラッグ／スワイプして開封（クリックも可）</span>
                </div>
                <div className="pack-tear-cutline-glow" aria-hidden="true" />
                {slashProgress > 0 && (
                  <div
                    className={`pack-live-slash-line ${
                      slashDirection === 'rtl' ? 'is-rtl' : 'is-ltr'
                    }`}
                    style={{ width: `${Math.round(slashProgress * 100)}%` }}
                    aria-hidden="true"
                  />
                )}
              </div>

              {/* Foil Body */}
              <div
                className="pack-foil-body"
                style={{ background: currentPack.gradient }}
              >
                <div className="pack-foil-holo-sheen" aria-hidden="true" />
                {slashProgress > 0 && (
                  <div
                    className={`pack-foil-slash-trail ${
                      slashDirection === 'rtl' ? 'is-rtl' : 'is-ltr'
                    }`}
                    style={{ opacity: Math.min(1, 0.25 + slashProgress * 0.85) }}
                    aria-hidden="true"
                  />
                )}

                <div className="pack-foil-top-badge font-display">
                  <Sparkles size={12} color="#fde047" />
                  <span>SOUL ENERGY TCG</span>
                </div>

                {/* Radiant Center Emblem */}
                <div className="pack-foil-emblem-wrap" aria-hidden="true">
                  <svg className="pack-foil-emblem-svg" viewBox="0 0 120 120" fill="none">
                    <circle
                      cx="60"
                      cy="60"
                      r="46"
                      stroke={currentPack.border}
                      strokeWidth="2"
                      strokeOpacity="0.85"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r="36"
                      stroke="#fde047"
                      strokeWidth="1.2"
                      strokeDasharray="5 4"
                      strokeOpacity="0.75"
                    />
                    <path
                      d="M60 14L82 60L60 106L38 60L60 14Z"
                      stroke="#fef08a"
                      strokeWidth="2"
                      fill="rgba(255,255,255,0.08)"
                    />
                    <path
                      d="M60 28L92 60L60 92L28 60L60 28Z"
                      stroke={currentPack.border}
                      strokeWidth="1.6"
                      fill="rgba(56,189,248,0.12)"
                    />
                    <circle cx="60" cy="60" r="10" fill="#ffffff" fillOpacity="0.92" />
                  </svg>
                </div>

                <div className="pack-foil-title-block">
                  <div className="pack-foil-name">{currentPack.packName}</div>
                  <div className="pack-foil-guarantees">5枚入り ・ 5枚目 R 以上確定</div>
                </div>

                <div className="pack-foil-bottom-crimp" aria-hidden="true" />
              </div>
            </div>
          </div>

          <div className="pack-sealed-actions">
            <button
              type="button"
              className="btn btn-gold pack-tear-cta-btn"
              data-no-ui-se="true"
              disabled={stage === 'tearing'}
              onClick={handleTearPack}
            >
              <Zap size={18} /> 開封する / スラッシュ！
            </button>
          </div>
        </div>
      )}

      {/* =================================================================
          STAGE 2 & 3: CARD FAN, RARITY AURA ANTICIPATION, 3D FLIP & SUMMARY
         ================================================================= */}
      {(stage === 'revealing' || stage === 'complete') && (
        <div className="pack-reveal-stage">
          {/* Dynamic Status Header */}
          <div className="pack-reveal-header">
            {anyUpgrading ? (
              <div className="pack-upgrade-banner font-display">
                <Zap size={18} /> 昇格演出!! RARITY UPGRADE!! <Zap size={18} />
              </div>
            ) : stage === 'revealing' ? (
              <div className="pack-reveal-prompt">
                <Sparkles size={16} color="#fde047" />
                <span className="pack-reveal-swipe-arrow" aria-hidden="true">→</span>
                <span>
                  クリックしたまま横にドラッグ／スワイプして連続開封！（クリックも可） 残り{' '}
                  <strong>{unrevealedCount}</strong> 枚
                </span>
              </div>
            ) : (
              <div className="pack-complete-banner">
                <div className="pack-complete-title">
                  <Sparkles size={17} color="#fde047" /> 開封完了！カードをクリックで拡大確認できます
                </div>
                <div className="pack-summary-pills">
                  {currentPackSummary.counts.UR > 0 && (
                    <span className="pack-rarity-pill pill-ur">
                      UR ×{currentPackSummary.counts.UR}
                    </span>
                  )}
                  {currentPackSummary.counts.SR > 0 && (
                    <span className="pack-rarity-pill pill-sr">
                      SR ×{currentPackSummary.counts.SR}
                    </span>
                  )}
                  {currentPackSummary.counts.R > 0 && (
                    <span className="pack-rarity-pill pill-r">
                      R ×{currentPackSummary.counts.R}
                    </span>
                  )}
                  {currentPackSummary.counts.C > 0 && (
                    <span className="pack-rarity-pill pill-c">
                      C ×{currentPackSummary.counts.C}
                    </span>
                  )}
                  {currentPackSummary.newCount > 0 && (
                    <span className="pack-rarity-pill pill-new">
                      ★ NEW! {currentPackSummary.newCount}枚
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 5-Card Fan Row */}
          <div
            ref={cardFanRef}
            className={`pack-card-fan ${stage === 'revealing' ? 'is-revealing' : ''} ${
              isSwipingCards ? 'is-swiping' : ''
            }`}
            onPointerDown={handleCardFanPointerDown}
            onPointerMove={handleCardFanPointerMove}
            onPointerUp={endCardSwipe}
            onPointerCancel={endCardSwipe}
            onTouchStart={handleCardFanTouchStart}
            onTouchMove={handleCardFanTouchMove}
            onTouchEnd={endCardSwipe}
            onTouchCancel={endCardSwipe}
            onDragStart={(e) => e.preventDefault()}
          >
            {slots.map((slot, idx) => {
              const displayAuraRarity = slot.upgrading
                ? slot.trueRarity
                : slot.initialAuraRarity;
              const auraMeta = getPackAuraMeta(displayAuraRarity);
              const trueMeta = getPackAuraMeta(slot.trueRarity);
              const fanOffset = idx - (slots.length - 1) / 2;

              return (
                <div
                  key={`${currentPackIndex}_${slot.item.card.id}_${idx}`}
                  className={[
                    'pack-card-stage-slot',
                    slot.revealed ? 'is-revealed' : 'is-facedown',
                    slot.upgrading ? 'is-upgrading' : '',
                    slot.justFlipped ? `just-flipped-${slot.trueRarity.toLowerCase()}` : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={
                    {
                      '--slot-index': idx,
                      '--fan-tilt': `${fanOffset * 2.2}deg`,
                      '--fan-lift': `${Math.abs(fanOffset) * 5}px`,
                    } as React.CSSProperties
                  }
                  data-pack-card-index={idx}
                  data-pack-slot-index={idx}
                  data-aura-rarity={displayAuraRarity}
                  data-true-rarity={slot.trueRarity}
                  data-will-upgrade={slot.willUpgrade ? 'true' : 'false'}
                  data-revealed={slot.revealed ? 'true' : 'false'}
                >
                  {/* Dramatic Burst Rays behind SR/UR cards on flip */}
                  {slot.revealed &&
                    (slot.trueRarity === 'SR' || slot.trueRarity === 'UR') && (
                      <div
                        className={`pack-reveal-rays is-${slot.trueRarity.toLowerCase()} ${
                          slot.justFlipped ? 'is-bursting' : ''
                        }`}
                        aria-hidden="true"
                      />
                    )}

                  {/* 昇格演出 Lightning & Badge Overlay */}
                  {slot.upgrading && (
                    <div className="pack-upgrade-overlay" aria-live="polite">
                      <div className="pack-upgrade-bolt" aria-hidden="true" />
                      <div className="pack-upgrade-callout font-display">
                        <Zap size={16} /> 昇格!!
                      </div>
                    </div>
                  )}

                  {/* 3D Flip Container */}
                  <div
                    className={`pack-flip-scene ${
                      !slot.revealed ? auraMeta.auraClass : `revealed-${slot.trueRarity.toLowerCase()}`
                    }`}
                  >
                    <div
                      className={`pack-flip-card ${slot.revealed ? 'is-flipped' : ''}`}
                      data-no-ui-se="true"
                      onClick={() => {
                        if (suppressNextCardClickRef.current) {
                          suppressNextCardClickRef.current = false;
                          return;
                        }
                        if (!slot.revealed) {
                          flipSingleCard(idx);
                        }
                      }}
                    >
                      {/* BACK FACE (Face-down with Rarity Aura Anticipation!) */}
                      <div
                        className={`pack-flip-face is-back ${auraMeta.auraClass}`}
                        role="button"
                        tabIndex={slot.revealed ? -1 : 0}
                        aria-label={`${idx + 1}枚目のカードをめくる`}
                        onKeyDown={(e) => {
                          if (!slot.revealed && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            flipSingleCard(idx);
                          }
                        }}
                      >
                        <div className="pack-aura-ring" aria-hidden="true" />
                        {(displayAuraRarity === 'SR' || displayAuraRarity === 'UR') && (
                          <div
                            className={`pack-aura-sparkles is-${displayAuraRarity.toLowerCase()}`}
                            aria-hidden="true"
                          >
                            <span className="sparkle-dot s1" />
                            <span className="sparkle-dot s2" />
                            <span className="sparkle-dot s3" />
                            <span className="sparkle-dot s4" />
                          </div>
                        )}
                        <CardBack size="normal" tone="soul">
                          <div className="pack-back-hint">
                            <span
                              className="pack-back-aura-dot"
                              style={{ background: auraMeta.accentColor }}
                            />
                            <span className="pack-back-tap-label">SWIPE / CLICK</span>
                          </div>
                        </CardBack>
                      </div>

                      {/* FRONT FACE (Revealed CardView!) */}
                      <div className="pack-flip-face is-front">
                        <CardView
                          card={slot.item.card}
                          ownedBadge={`所持 ${slot.item.newCount}`}
                          onClick={() => {
                            if (suppressNextCardClickRef.current) {
                              suppressNextCardClickRef.current = false;
                              return;
                            }
                            setZoomedItem(slot.item);
                          }}
                          onZoom={() => setZoomedItem(slot.item)}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Card Footer Meta (Rarity / NEW! / Upgrade tag) */}
                  <div className="pack-slot-footer">
                    {slot.revealed ? (
                      <>
                        <div className="pack-slot-badges-row">
                          <span className={`rarity-badge rarity-${slot.trueRarity}`}>
                            {slot.trueRarity}
                          </span>
                          {slot.item.isNew ? (
                            <span className="pack-new-badge">★ NEW!</span>
                          ) : (
                            <span className="pack-count-label">
                              通算 {slot.item.newCount}枚目
                            </span>
                          )}
                        </div>
                        {slot.upgraded && (
                          <div className="pack-upgraded-tag">
                            <Zap size={11} /> 昇格! ({trueMeta.jpName})
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="pack-slot-aura-caption">
                        <span
                          className={`pack-aura-indicator ${auraMeta.auraClass}`}
                        >
                          {idx === 4 ? 'R以上確定枠' : `${idx + 1}枚目`}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Stage 2 / Stage 3 Action Bar */}
          <div className="pack-reveal-actions">
            {stage === 'revealing' ? (
              <button
                type="button"
                className="btn btn-primary pack-reveal-all-btn"
                data-no-ui-se="true"
                disabled={isRevealingAll || unrevealedCount === 0}
                onClick={handleRevealAll}
              >
                <Eye size={16} /> すべて一気にめくる
              </button>
            ) : (
              <>
                {remainingPacks > 0 ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-gold pack-next-btn"
                      onClick={handleNextPack}
                    >
                      次のパックを開封 (残り{remainingPacks}パック)
                      <ChevronRight size={17} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      data-no-ui-se="true"
                      onClick={handleViewBatchSummary}
                    >
                      <Layers size={15} /> 残りをまとめて結果表示
                    </button>
                  </>
                ) : (
                  <>
                    {isMultiPack && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setStage('batchSummary')}
                      >
                        <Layers size={15} /> 全{packs.length}パックの結果をまとめて見る
                      </button>
                    )}
                    {onBuyAgain && (
                      <button
                        type="button"
                        className="btn btn-gold"
                        disabled={buyAgainDisabled}
                        onClick={onBuyAgain}
                      >
                        <RotateCw size={15} /> {buyAgainLabel ?? 'もう一度引く'}
                      </button>
                    )}
                    <button type="button" className="btn" onClick={onClose}>
                      閉じる
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* =================================================================
          STAGE 4: MULTI-PACK BATCH SUMMARY VIEW
         ================================================================= */}
      {stage === 'batchSummary' && (
        <div className="pack-batch-stage">
          <div className="pack-batch-header">
            <h2 style={{ margin: '0 0 8px', fontSize: 22 }}>
              <Sparkles size={20} color="#fde047" style={{ verticalAlign: 'middle', marginRight: 8 }} />
              全{packs.length}パック 開封結果まとめ（計 {packs.length * 5}枚）
            </h2>
            <div className="pack-summary-pills">
              {allPacksSummary.counts.UR > 0 && (
                <span className="pack-rarity-pill pill-ur">
                  UR ×{allPacksSummary.counts.UR}
                </span>
              )}
              {allPacksSummary.counts.SR > 0 && (
                <span className="pack-rarity-pill pill-sr">
                  SR ×{allPacksSummary.counts.SR}
                </span>
              )}
              {allPacksSummary.counts.R > 0 && (
                <span className="pack-rarity-pill pill-r">
                  R ×{allPacksSummary.counts.R}
                </span>
              )}
              {allPacksSummary.counts.C > 0 && (
                <span className="pack-rarity-pill pill-c">
                  C ×{allPacksSummary.counts.C}
                </span>
              )}
              {allPacksSummary.newCount > 0 && (
                <span className="pack-rarity-pill pill-new">
                  ★ NEW! {allPacksSummary.newCount}枚
                </span>
              )}
            </div>
          </div>

          <div className="pack-batch-groups">
            {packs.map((pack, pIdx) => (
              <div
                key={`${pack.packType}_${pIdx}`}
                className="pack-batch-group"
                style={{ borderColor: `${pack.border}88` }}
              >
                <div
                  className="pack-batch-group-header"
                  style={{ background: pack.gradient }}
                >
                  <span className="font-display" style={{ fontSize: 11, fontWeight: 900 }}>
                    PACK {pIdx + 1} / {packs.length}
                  </span>
                  <span style={{ fontWeight: 800, fontSize: 13 }}>{pack.packName}</span>
                </div>
                <div className="pack-batch-cards-row">
                  {pack.pulled.map((item, cIdx) => (
                    <div
                      key={`${pIdx}_${item.card.id}_${cIdx}`}
                      className="pack-batch-card-item"
                    >
                      <CardView
                        card={item.card}
                        size="compact"
                        ownedBadge={`所持 ${item.newCount}`}
                        onClick={() => setZoomedItem(item)}
                        onZoom={() => setZoomedItem(item)}
                      />
                      <div className="pack-slot-badges-row" style={{ marginTop: 5 }}>
                        <span className={`rarity-badge rarity-${item.card.rarity}`}>
                          {item.card.rarity}
                        </span>
                        {item.isNew ? (
                          <span className="pack-new-badge">★ NEW!</span>
                        ) : (
                          <span className="pack-count-label">所持 {item.newCount}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="pack-reveal-actions" style={{ marginTop: 16 }}>
            {onBuyAgain && (
              <button
                type="button"
                className="btn btn-gold"
                disabled={buyAgainDisabled}
                onClick={onBuyAgain}
              >
                <RotateCw size={15} /> {buyAgainLabel ?? 'もう一度引く'}
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={onClose}>
              閉じる
            </button>
          </div>
        </div>
      )}

      {/* =================================================================
          ZOOMED CARD INSPECTION OVERLAY
         ================================================================= */}
      {zoomedItem && (
        <div
          className="modal-backdrop pack-zoom-backdrop"
          onClick={() => setZoomedItem(null)}
        >
          <div
            className="modal-card zoom-modal-card pack-zoom-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header-bar" style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className={`rarity-badge rarity-${zoomedItem.card.rarity}`}>
                  {zoomedItem.card.rarity}
                </span>
                <strong style={{ fontSize: 17 }}>{zoomedItem.card.name}</strong>
                {zoomedItem.isNew && <span className="pack-new-badge">★ NEW!</span>}
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setZoomedItem(null)}
              >
                閉じる
              </button>
            </div>

            <div className="zoom-modal-layout">
              <div className="zoom-card-showcase">
                <div className="zoom-card-scale">
                  <CardView
                    card={zoomedItem.card}
                    ownedBadge={`所持 ${zoomedItem.newCount}`}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 12 }}>
                  <span className="card-type-pill">{TYPE_LABEL[zoomedItem.card.type]}</span>
                  <span
                    className="card-type-pill"
                    style={{ color: COLOR_META[zoomedItem.card.color].hex }}
                  >
                    {COLOR_META[zoomedItem.card.color].className}（
                    {COLOR_META[zoomedItem.card.color].jpColor}）
                  </span>
                  <span className="card-type-pill">コスト {zoomedItem.card.cost}</span>
                  {zoomedItem.card.type === 'unit' && (
                    <span className="card-type-pill" style={{ color: '#fde68a' }}>
                      パワー {zoomedItem.card.power ?? 0}
                    </span>
                  )}
                  <span className="card-type-pill" style={{ color: '#38bdf8' }}>
                    所持 {zoomedItem.newCount}枚
                  </span>
                </div>

                {/* Soul Requirements */}
                {(() => {
                  const req = getEffectiveSoulReq(zoomedItem.card);
                  const entries = BASE_COLORS.filter((c) => (req[c] ?? 0) > 0);
                  if (entries.length === 0 && zoomedItem.card.color !== 'rainbow') return null;
                  return (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 700 }}>
                        必要ソウル:
                      </span>
                      {zoomedItem.card.color === 'rainbow' && (
                        <span className="colorless-pip">無色（ソウル加算なし）</span>
                      )}
                      {entries.map((c) => (
                        <span key={c} className="soul-pip">
                          <span className="soul-dot" style={{ background: COLOR_META[c].hex }} />
                          {COLOR_META[c].jpColor} {req[c]}
                        </span>
                      ))}
                    </div>
                  );
                })()}

                <div
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: 'rgba(15, 23, 42, 0.85)',
                    border: '1px solid rgba(148, 163, 184, 0.25)',
                    fontSize: 13.5,
                    lineHeight: 1.65,
                    color: '#f1f5f9',
                  }}
                >
                  {zoomedItem.card.text}
                </div>

                {zoomedItem.card.flavor && (
                  <p
                    style={{
                      margin: 0,
                      fontSize: 12,
                      fontStyle: 'italic',
                      color: '#94a3b8',
                      lineHeight: 1.5,
                    }}
                  >
                    「{zoomedItem.card.flavor}」
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
