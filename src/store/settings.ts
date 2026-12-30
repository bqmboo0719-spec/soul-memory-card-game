export const SETTINGS_STORAGE_KEY = 'soul_energy_settings_v1';

export const DEFAULT_PLAYER_NAME = 'プレイヤー';

const KNOWN_ACCOUNT_STORAGE_KEYS: readonly string[] = [
  'soul_energy_tcg_profile_v1',
  'soul_memory_tcg_profile_v1',
  'soul_energy_claimed_gifts_v1',
  'soul_energy_onboarding_v1',
  'soul_energy_pvp_profile_v1',
  'soul_energy_favorite_card_v1',
  'soul_energy_audio_prefs_v1',
  'soul_memory_audio_prefs_v1',
  SETTINGS_STORAGE_KEY,
];

export type GraphicsQuality = 'ultra' | 'high' | 'medium' | 'low';

export const GRAPHICS_QUALITY_TIERS: readonly GraphicsQuality[] = [
  'ultra',
  'high',
  'medium',
  'low',
];

export const DEFAULT_GRAPHICS_QUALITY: GraphicsQuality = 'high';

export interface GameSettings {
  bgmVolume: number; // 0..100
  seVolume: number; // 0..100
  bgmMuted: boolean;
  seMuted: boolean;
  confirmTurnEnd: boolean;
  reducedMotion: boolean;
  graphicsQuality: GraphicsQuality;
  playerName: string;
}

export function createDefaultSettings(): GameSettings {
  return {
    bgmVolume: 75,
    seVolume: 80,
    bgmMuted: false,
    seMuted: false,
    confirmTurnEnd: true,
    reducedMotion: false,
    graphicsQuality: DEFAULT_GRAPHICS_QUALITY,
    playerName: DEFAULT_PLAYER_NAME,
  };
}

export function sanitizeGraphicsQuality(
  raw: unknown,
  fallback: GraphicsQuality = DEFAULT_GRAPHICS_QUALITY
): GraphicsQuality {
  if (raw === 'ultra' || raw === 'high' || raw === 'medium' || raw === 'low') {
    return raw;
  }
  return fallback;
}

export function clampVolumePercent(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(100, Math.round(val)));
}

export function sanitizePlayerName(raw: unknown, fallback = DEFAULT_PLAYER_NAME): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, 20);
  return trimmed.length > 0 ? trimmed : fallback;
}

export function sanitizeSettings(
  raw: Partial<GameSettings> | null | undefined,
  base: GameSettings = createDefaultSettings()
): GameSettings {
  if (!raw || typeof raw !== 'object') return { ...base };
  return {
    bgmVolume: clampVolumePercent(raw.bgmVolume, base.bgmVolume),
    seVolume: clampVolumePercent(raw.seVolume, base.seVolume),
    bgmMuted: typeof raw.bgmMuted === 'boolean' ? raw.bgmMuted : base.bgmMuted,
    seMuted: typeof raw.seMuted === 'boolean' ? raw.seMuted : base.seMuted,
    confirmTurnEnd:
      typeof raw.confirmTurnEnd === 'boolean' ? raw.confirmTurnEnd : base.confirmTurnEnd,
    reducedMotion:
      typeof raw.reducedMotion === 'boolean' ? raw.reducedMotion : base.reducedMotion,
    graphicsQuality: sanitizeGraphicsQuality(raw.graphicsQuality, base.graphicsQuality),
    playerName:
      raw.playerName !== undefined
        ? sanitizePlayerName(raw.playerName, base.playerName)
        : base.playerName,
  };
}

function getSettingsStorage(): Storage | null {
  try {
    const candidate =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage
        : typeof globalThis !== 'undefined'
        ? (globalThis as unknown as { localStorage?: Storage }).localStorage
        : undefined;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function'
    ) {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
}

export function loadSettings(storage: Storage | null = getSettingsStorage()): GameSettings {
  const defaults = createDefaultSettings();
  if (!storage) return defaults;
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return sanitizeSettings(parsed, defaults);
  } catch {
    return defaults;
  }
}

export function saveSettings(
  settings: GameSettings,
  storage: Storage | null = getSettingsStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(sanitizeSettings(settings)));
  } catch {
    // Ignore storage quota / security errors
  }
}

export function updateSettings(
  current: GameSettings,
  patch: Partial<GameSettings>,
  storage: Storage | null = getSettingsStorage()
): GameSettings {
  const next = sanitizeSettings({ ...current, ...patch }, current);
  saveSettings(next, storage);
  return next;
}

function isAccountStorageKey(key: string): boolean {
  return key.startsWith('soul_energy_') || key.startsWith('soul_memory_');
}

/**
 * Safely wipes all SOUL ENERGY (`soul_energy_*`) and legacy (`soul_memory_*`) keys
 * from storage while preserving any unrelated keys. 100% SSR/Node-safe.
 */
export function clearAllAccountData(storage: Storage | null = getSettingsStorage()): string[] {
  if (!storage || typeof storage.removeItem !== 'function') return [];
  const keysToRemove = new Set<string>();

  try {
    const len = typeof storage.length === 'number' ? storage.length : 0;
    if (typeof storage.key === 'function') {
      for (let i = 0; i < len; i++) {
        const k = storage.key(i);
        if (typeof k === 'string' && isAccountStorageKey(k)) {
          keysToRemove.add(k);
        }
      }
    }
  } catch {
    // Fallback to known keys below
  }

  for (const knownKey of KNOWN_ACCOUNT_STORAGE_KEYS) {
    try {
      if (storage.getItem(knownKey) !== null) {
        keysToRemove.add(knownKey);
      }
    } catch {
      // Ignore individual getItem errors
    }
  }

  const removed: string[] = [];
  for (const key of keysToRemove) {
    try {
      storage.removeItem(key);
      removed.push(key);
    } catch {
      // Ignore individual removeItem errors
    }
  }

  return removed;
}
