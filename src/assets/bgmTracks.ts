export type BgmTrackMode = 'lobby' | 'battle' | 'tower';

export type BgmTrackFileMap = Partial<Record<BgmTrackMode, string>>;

/**
 * Single-source-of-truth BGM audio file registry.
 *
 * Adding a studio-quality BGM track (e.g. Suno-generated `.mp3`, `.ogg`, `.wav`, or `.m4a`)
 * is a 1-file drop into `public/audio/` plus a 1-line entry below:
 *
 * ```ts
 * export const BGM_AUDIO_FILES: BgmTrackFileMap = {
 *   lobby: '/audio/home.mp3',
 *   battle: '/audio/battle.mp3',
 *   tower: '/audio/tower.mp3',
 * };
 * ```
 *
 * Any mode left unregistered (or whose file fails to load) automatically falls back
 * to the built-in procedural Web Audio BGM engine.
 */
export const BGM_AUDIO_FILES: BgmTrackFileMap = {
  // lobby: '/audio/home.mp3',
  // battle: '/audio/battle.mp3',
  // tower: '/audio/tower.mp3',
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
