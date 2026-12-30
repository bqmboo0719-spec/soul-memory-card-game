export type BgmTrackMode = 'lobby' | 'battle' | 'tower';

export type BgmTrackFileMap = Partial<Record<BgmTrackMode, string>>;

export interface BgmTrackCreditEntry {
  mode: BgmTrackMode;
  trackLabel: string;
  credit: string;
}

export type BgmTrackCreditMap = Partial<Record<BgmTrackMode, string>>;

const BGM_TRACK_LABELS: Record<BgmTrackMode, string> = {
  lobby: 'ホーム（ロビー）BGM',
  battle: '通常バトルBGM',
  tower: '螺旋の塔BGM',
};

const BGM_TRACK_ORDER: readonly BgmTrackMode[] = ['lobby', 'battle', 'tower'];

/**
 * Single-source-of-truth BGM audio file registry.
 *
 * Adding or swapping a studio-quality BGM track (`.mp3`, `.ogg`, `.wav`, or `.m4a`)
 * is a 1-file drop into `public/audio/` plus a 1-line entry below (and optional credit
 * entry in `BGM_TRACK_CREDITS`).
 *
 * Any mode left unregistered (or whose file fails to load) automatically falls back
 * to the built-in procedural Web Audio BGM engine.
 */
export const BGM_AUDIO_FILES: BgmTrackFileMap = {
  lobby: '/audio/home.mp3',
  battle: '/audio/battle.mp3',
  tower: '/audio/tower.mp3',
};

/**
 * Single-source-of-truth BGM credits registry (displayed cleanly in SettingsModal).
 * Automatically reflects future track additions or replacements.
 */
export const BGM_TRACK_CREDITS: BgmTrackCreditMap = {
  lobby: 'Music by AtlasAudio (Pixabay License)',
  battle: 'Music by Nunusev (Pixabay License)',
  tower: 'Music by NastelBom (Pixabay License)',
};

/**
 * Look up the registered audio file URL for a BGM mode.
 * Returns `null` when no file is registered for that mode (triggering procedural Web Audio fallback).
 */
export function getBgmAudioUrl(
  mode: BgmTrackMode,
  trackMap: BgmTrackFileMap = BGM_AUDIO_FILES
): string | null {
  const raw = trackMap[mode];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Returns the ordered list of active BGM track credits for SettingsModal display.
 */
export function getBgmTrackCredits(
  creditMap: BgmTrackCreditMap = BGM_TRACK_CREDITS
): BgmTrackCreditEntry[] {
  const entries: BgmTrackCreditEntry[] = [];
  for (const mode of BGM_TRACK_ORDER) {
    const raw = creditMap[mode];
    if (typeof raw === 'string' && raw.trim().length > 0) {
      entries.push({
        mode,
        trackLabel: BGM_TRACK_LABELS[mode],
        credit: raw.trim(),
      });
    }
  }
  return entries;
}
