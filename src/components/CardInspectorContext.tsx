import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CardDef, Keyword, UnitInstance } from '../../shared/types';
import { CardArtVariant } from '../assets/cardArt';
import { soundEngine } from '../audio/sound';

export const LONG_PRESS_DELAY_MS = 360;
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
        }, 420);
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

export interface CardInspectionAction {
  label: string;
  tone?: 'primary' | 'danger' | 'gold' | 'default';
  disabled?: boolean;
  onClick: () => void;
}

export interface CardInspectionPowerBreakdown {
  base: number;
  permMod: number;
  turnMod: number;
  passiveMod: number;
}

export interface CardInspectionRequest {
  card: CardDef;
  unit?: UnitInstance | null;
  effectiveCost?: number;
  effectivePower?: number;
  effectiveKeywords?: Keyword[];
  powerBreakdown?: CardInspectionPowerBreakdown;
  contextBadge?: {
    label: string;
    tone: 'ally' | 'enemy' | 'neutral' | 'new';
  };
  ownedCount?: number;
  inDeckCount?: number;
  inDeck?: boolean;
  isNew?: boolean;
  artVariant?: CardArtVariant;
  actions?: CardInspectionAction[];
  fromLongPress?: boolean;
}

export interface CardInspectorContextValue {
  inspected: CardInspectionRequest | null;
  isOpen: boolean;
  inspectCard: (request: CardInspectionRequest) => void;
  closeInspector: () => void;
  consumeBackdropIgnore: () => boolean;
  resetBackdropIgnore: () => void;
}

const NOOP_CONTEXT: CardInspectorContextValue = {
  inspected: null,
  isOpen: false,
  inspectCard: () => {},
  closeInspector: () => {},
  consumeBackdropIgnore: () => false,
  resetBackdropIgnore: () => {},
};

const CardInspectorContext = createContext<CardInspectorContextValue>(NOOP_CONTEXT);

export function useCardInspector(): CardInspectorContextValue {
  return useContext(CardInspectorContext);
}

export interface UseCardInspectGestureOptions {
  enabled?: boolean;
  /** Optional custom callback instead of opening global inspector directly */
  onInspect?: (fromLongPress: boolean) => void;
  /** Builds a CardInspectionRequest when using the global inspector */
  getRequest?: (fromLongPress: boolean) => CardInspectionRequest | null;
  /** Optional predicate to ignore pointerdown on nested buttons (e.g. .card-zoom-btn) */
  ignoreTarget?: (target: EventTarget | null) => boolean;
}

/**
 * Reusable Shadowverse-style long-press (360ms, 10px move-cancel, click-suppression)
 * + desktop right-click (contextmenu) gesture hook for any card, field chip, or deck tile.
 */
export function useCardInspectGestures(options: UseCardInspectGestureOptions) {
  const { inspectCard } = useCardInspector();
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const inspectCardRef = useRef(inspectCard);
  inspectCardRef.current = inspectCard;

  const lastPointerTypeRef = useRef<string>('mouse');
  const globalCleanupRef = useRef<(() => void) | null>(null);
  const controllerRef = useRef<ReturnType<typeof createLongPressController> | null>(null);

  const fireInspect = useCallback((fromLongPress: boolean) => {
    const opts = optionsRef.current;
    if (opts.enabled === false) return;
    if (opts.onInspect) {
      opts.onInspect(fromLongPress);
      return;
    }
    const req = opts.getRequest?.(fromLongPress);
    if (req) {
      inspectCardRef.current({ ...req, fromLongPress });
    }
  }, []);

  if (!controllerRef.current) {
    controllerRef.current = createLongPressController({
      onLongPress: () => {
        fireInspect(true);
        if (typeof window !== 'undefined') {
          globalCleanupRef.current?.();
          const handleGlobalPointerEnd = () => {
            controllerRef.current?.onPointerEnd();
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
      controllerRef.current?.dispose();
    };
  }, []);

  const enabled = options.enabled !== false;

  return {
    consumeSuppressedClick: () =>
      enabled ? Boolean(controllerRef.current?.consumeSuppressedClick()) : false,

    onPointerDown: enabled
      ? (e: React.PointerEvent) => {
          lastPointerTypeRef.current = e.pointerType || 'mouse';
          if (optionsRef.current.ignoreTarget?.(e.target)) return;
          controllerRef.current?.onPointerDown({
            pointerId: e.pointerId,
            pointerType: e.pointerType,
            button: e.button,
            clientX: e.clientX,
            clientY: e.clientY,
          });
        }
      : undefined,

    onPointerMove: enabled
      ? (e: React.PointerEvent) => {
          controllerRef.current?.onPointerMove({
            pointerId: e.pointerId,
            clientX: e.clientX,
            clientY: e.clientY,
          });
        }
      : undefined,

    onPointerUp: enabled
      ? (e: React.PointerEvent) => {
          controllerRef.current?.onPointerEnd({ pointerId: e.pointerId });
        }
      : undefined,

    onPointerCancel: enabled
      ? (e: React.PointerEvent) => {
          controllerRef.current?.onPointerEnd({ pointerId: e.pointerId });
        }
      : undefined,

    onPointerLeave: enabled
      ? (e: React.PointerEvent) => {
          controllerRef.current?.onPointerEnd({ pointerId: e.pointerId });
        }
      : undefined,

    onContextMenu: enabled
      ? (e: React.MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
          const nativePtrType =
            (e.nativeEvent as PointerEvent | undefined)?.pointerType ||
            lastPointerTypeRef.current;
          // Suppress native browser save/image menu on touch long-press without double-opening
          if (nativePtrType === 'touch') return;
          if (optionsRef.current.ignoreTarget?.(e.target)) return;
          fireInspect(false);
        }
      : undefined,
  };
}

export interface CardInspectorProviderProps {
  children?: React.ReactNode;
  initialInspected?: CardInspectionRequest | null;
}

export const CardInspectorProvider: React.FC<CardInspectorProviderProps> = ({
  children,
  initialInspected = null,
}) => {
  const [inspected, setInspected] = useState<CardInspectionRequest | null>(initialInspected);
  const ignoreBackdropClickRef = useRef<boolean>(false);

  const inspectCard = useCallback((request: CardInspectionRequest) => {
    soundEngine.playSe('select');
    ignoreBackdropClickRef.current = Boolean(request.fromLongPress);
    setInspected(request);
  }, []);

  const closeInspector = useCallback(() => {
    ignoreBackdropClickRef.current = false;
    setInspected(null);
  }, []);

  const consumeBackdropIgnore = useCallback(() => {
    if (ignoreBackdropClickRef.current) {
      ignoreBackdropClickRef.current = false;
      return true;
    }
    return false;
  }, []);

  const resetBackdropIgnore = useCallback(() => {
    ignoreBackdropClickRef.current = false;
  }, []);

  useEffect(() => {
    if (!inspected || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeInspector();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspected, closeInspector]);

  const value = useMemo<CardInspectorContextValue>(
    () => ({
      inspected,
      isOpen: inspected !== null,
      inspectCard,
      closeInspector,
      consumeBackdropIgnore,
      resetBackdropIgnore,
    }),
    [inspected, inspectCard, closeInspector, consumeBackdropIgnore, resetBackdropIgnore]
  );

  return (
    <CardInspectorContext.Provider value={value}>
      {children}
    </CardInspectorContext.Provider>
  );
};
