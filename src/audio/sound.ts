import {
  BGM_SCORES,
  BgmSectionId,
  BgmTrackScore,
  DrumPatternKind,
  ScoreBar,
} from './bgmScores';
import {
  BGM_AUDIO_FILES,
  BgmTrackFileMap,
  BgmTrackMode,
  getBgmAudioUrl,
} from '../assets/bgmTracks';

export { BGM_AUDIO_FILES, BGM_SCORES, getBgmAudioUrl };
export type {
  BgmSectionId,
  BgmTrackFileMap,
  BgmTrackMode,
  BgmTrackScore,
  DrumPatternKind,
  ScoreBar,
};

export type SoundEffect =
  | 'select'
  | 'uiClick'
  | 'uiTab'
  | 'uiCancel'
  | 'cardDraw'
  | 'energyGain'
  | 'soulCharge'
  | 'playUnit'
  | 'playSpell'
  | 'playField'
  | 'playOverflow'
  | 'attack'
  | 'destroy'
  | 'heal'
  | 'damage'
  | 'turnChange'
  | 'turnChangeMine'
  | 'turnChangeOpp'
  | 'packOpen'
  | 'packHighRarity'
  | 'packTear'
  | 'packFlipC'
  | 'packFlipR'
  | 'packFlipSR'
  | 'packFlipUR'
  | 'packUpgrade'
  | 'victory'
  | 'defeat';

export type BgmTrack = 'none' | 'lobby' | 'battle' | 'tower';
export type BattleBgmVariant = 'battle' | 'tower';
export type PackIntroAudioTier = 'blue' | 'purple' | 'gold';

export interface AudioSettings {
  bgmMuted: boolean;
  seMuted: boolean;
  bgmVolume: number; // 0..1
  seVolume: number; // 0..1
}

const AUDIO_STORAGE_KEY = 'soul_energy_audio_prefs_v1';
const LEGACY_AUDIO_STORAGE_KEY = 'soul_memory_audio_prefs_v1';

const DEFAULT_BGM_VOLUME = 0.75;
const DEFAULT_SE_VOLUME = 0.8;
const BGM_MASTER_GAIN = 0.28;
const SE_MASTER_GAIN = 0.34;
const LOOKAHEAD_SEC = 0.22;
const SCHEDULER_INTERVAL_MS = 40;
const FILE_BGM_FADE_IN_MS = 350;
const FILE_BGM_FADE_OUT_MS = 220;
const FILE_BGM_FADE_STEP_MS = 25;

function clampUnitVolume(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(1, val));
}

type AudioContextCtor = typeof AudioContext;
type HtmlAudioCtor = new (src?: string) => HTMLAudioElement;

interface ActiveAudioFileSession {
  track: BgmTrackMode;
  url: string;
  audio: HTMLAudioElement;
  fadeTimer: ReturnType<typeof setInterval> | null;
  fadeProgress: number;
  pendingUnlock: boolean;
  disposed: boolean;
  onError: () => void;
}

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function getHtmlAudioCtor(): HtmlAudioCtor | null {
  if (typeof window !== 'undefined') {
    const winAudio = (window as unknown as { Audio?: HtmlAudioCtor }).Audio;
    if (typeof winAudio === 'function') return winAudio;
  }
  if (typeof Audio === 'function') {
    return Audio;
  }
  return null;
}

function createHtmlAudioElement(src: string): HTMLAudioElement | null {
  const AudioCtor = getHtmlAudioCtor();
  if (!AudioCtor) return null;
  try {
    const audio = new AudioCtor(src);
    if (!audio.src) {
      audio.src = src;
    }
    audio.loop = true;
    audio.preload = 'auto';
    return audio;
  } catch {
    return null;
  }
}

function loadAudioSettings(): AudioSettings {
  const defaults: AudioSettings = {
    bgmMuted: false,
    seMuted: false,
    bgmVolume: DEFAULT_BGM_VOLUME,
    seVolume: DEFAULT_SE_VOLUME,
  };
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return defaults;
    }
    let raw = window.localStorage.getItem(AUDIO_STORAGE_KEY);
    let migrated = false;
    if (!raw) {
      raw = window.localStorage.getItem(LEGACY_AUDIO_STORAGE_KEY);
      if (raw) migrated = true;
    }
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    const settings: AudioSettings = {
      bgmMuted: Boolean(parsed.bgmMuted),
      seMuted: Boolean(parsed.seMuted),
      bgmVolume: clampUnitVolume(parsed.bgmVolume, DEFAULT_BGM_VOLUME),
      seVolume: clampUnitVolume(parsed.seVolume, DEFAULT_SE_VOLUME),
    };
    if (migrated) {
      saveAudioSettings(settings);
    }
    return settings;
  } catch {
    return defaults;
  }
}

function saveAudioSettings(settings: AudioSettings): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

// MIDI note number to frequency (Hz)
function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Detune multiplier from cents (+4 cents ~ 1.002313)
function centsToRatio(cents: number): number {
  return Math.pow(2, cents / 1200);
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private bgmBus: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private seGain: GainNode | null = null;
  private activeTrackBus: GainNode | null = null;
  private activeBgmSources = new Set<AudioScheduledSourceNode>();
  private packIntroBus: GainNode | null = null;
  private activePackIntroSources = new Set<AudioScheduledSourceNode>();
  private noiseBuffer: AudioBuffer | null = null;
  private noiseCursor = 0;

  private settings: AudioSettings = loadAudioSettings();
  private listeners = new Set<(settings: AudioSettings) => void>();

  private lobbyBgmWanted = false;
  private battleBgmWanted = false;
  private towerBgmWanted = false;
  private activeTrack: BgmTrack = 'none';
  private bgmTimer: ReturnType<typeof setInterval> | null = null;
  private bgmStep = 0;
  private nextStepTime = 0;
  private unlockBound = false;
  private lastSeTimestampMs = 0;

  private bgmAudioFilesOverride: BgmTrackFileMap | null = null;
  private activeFileSession: ActiveAudioFileSession | null = null;
  private fadingOutFileSessions = new Set<ActiveAudioFileSession>();
  private failedBgmUrls = new Set<string>();

  constructor(options?: { bgmAudioFiles?: BgmTrackFileMap }) {
    if (options?.bgmAudioFiles) {
      this.bgmAudioFilesOverride = { ...options.bgmAudioFiles };
    }
    this.bindUserGestureUnlock();
  }

  /**
   * Override registered BGM audio files at runtime (for automated tests).
   * Pass `null` to restore the default `BGM_AUDIO_FILES` registry.
   */
  setBgmAudioFilesForTest(files: BgmTrackFileMap | null): void {
    this.bgmAudioFilesOverride = files ? { ...files } : null;
    this.failedBgmUrls.clear();
    if (this.getDesiredTrack() !== 'none') {
      this.syncBgmState();
    } else {
      this.stopAllFileBgmImmediate();
    }
  }

  getActiveAudioFileUrl(): string | null {
    if (!this.activeFileSession || this.activeFileSession.disposed) return null;
    return this.activeFileSession.url;
  }

  private resolvePlayableBgmAudioUrl(mode: BgmTrackMode): string | null {
    const url = this.bgmAudioFilesOverride
      ? getBgmAudioUrl(mode, this.bgmAudioFilesOverride)
      : getBgmAudioUrl(mode);
    if (!url || this.failedBgmUrls.has(url)) return null;
    return url;
  }

  private getDesiredTrack(): BgmTrack {
    if (this.towerBgmWanted) return 'tower';
    if (this.battleBgmWanted) return 'battle';
    if (this.lobbyBgmWanted) return 'lobby';
    return 'none';
  }

  getCurrentBgmTrack(): BgmTrack {
    return this.getDesiredTrack();
  }

  getTrackScore(track: 'lobby' | 'battle' | 'tower'): BgmTrackScore {
    return BGM_SCORES[track];
  }

  getAllTrackScores(): Record<'lobby' | 'battle' | 'tower', BgmTrackScore> {
    return BGM_SCORES;
  }

  unlockAudio(): void {
    const desired = this.getDesiredTrack();
    if (desired !== 'none' && !this.settings.bgmMuted) {
      const audioUrl = this.resolvePlayableBgmAudioUrl(desired);
      if (audioUrl) {
        this.syncBgmState();
      }
    }

    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          this.syncBgmState();
        })
        .catch(() => {
          // ignore autoplay rejections
        });
    } else {
      this.syncBgmState();
    }
  }

  private bindUserGestureUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const unlock = () => {
      this.unlockAudio();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('click', unlock, { passive: true });
  }

  private buildBgmMasterChain(ctx: AudioContext): {
    bgmBus: GainNode;
    bgmGain: GainNode;
  } {
    const bgmBus = ctx.createGain();
    bgmBus.gain.value = 1.0;

    // 1. Master warmth / anti-harshness lowpass filter (~7.4 kHz)
    const warmthFilter = ctx.createBiquadFilter();
    warmthFilter.type = 'lowpass';
    warmthFilter.frequency.value = 7400;
    warmthFilter.Q.value = 0.6;
    bgmBus.connect(warmthFilter);

    // 2. Final output gain & optional glue DynamicsCompressorNode
    const bgmGain = ctx.createGain();
    bgmGain.gain.value = this.getEffectiveBgmGain();
    bgmGain.connect(ctx.destination);

    let postMixTarget: AudioNode = bgmGain;
    if (typeof ctx.createDynamicsCompressor === 'function') {
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 3.2;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.16;
      compressor.connect(bgmGain);
      postMixTarget = compressor;
    }

    // 3. Dry path (86%)
    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.86;
    warmthFilter.connect(dryGain);
    dryGain.connect(postMixTarget);

    // 4. Subtle stereo-feel dual-tap room/echo network (~14% wet, warm LP feedback)
    if (typeof ctx.createDelay === 'function') {
      const wetSend = ctx.createGain();
      wetSend.gain.value = 0.14;

      const tapA = ctx.createDelay(0.5);
      tapA.delayTime.value = 0.145;

      const tapB = ctx.createDelay(0.5);
      tapB.delayTime.value = 0.215;

      const echoTone = ctx.createBiquadFilter();
      echoTone.type = 'lowpass';
      echoTone.frequency.value = 2950;
      echoTone.Q.value = 0.5;

      const feedback = ctx.createGain();
      feedback.gain.value = 0.21;

      const tapBGain = ctx.createGain();
      tapBGain.gain.value = 0.65;

      warmthFilter.connect(wetSend);
      wetSend.connect(tapA);
      tapA.connect(echoTone);
      echoTone.connect(postMixTarget);

      // Second diffused tap + gentle damped feedback loop
      echoTone.connect(feedback);
      feedback.connect(tapB);
      tapB.connect(tapBGain);
      tapBGain.connect(postMixTarget);
      tapB.connect(tapA);
    }

    return { bgmBus, bgmGain };
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * 1.0));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private ensureContext(): AudioContext | null {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    if (!this.ctx) {
      try {
        const ctx = new Ctor();
        const { bgmBus, bgmGain } = this.buildBgmMasterChain(ctx);

        const seGain = ctx.createGain();
        seGain.gain.value = this.getEffectiveSeGain();
        seGain.connect(ctx.destination);

        this.ctx = ctx;
        this.bgmBus = bgmBus;
        this.bgmGain = bgmGain;
        this.seGain = seGain;
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // ignore if called outside gesture
      });
    }
    return this.ctx;
  }

  private getEffectiveBgmGain(): number {
    if (this.settings.bgmMuted) return 0;
    return BGM_MASTER_GAIN * clampUnitVolume(this.settings.bgmVolume, DEFAULT_BGM_VOLUME);
  }

  private getEffectiveFileBgmVolume(): number {
    if (this.settings.bgmMuted) return 0;
    return clampUnitVolume(this.settings.bgmVolume, DEFAULT_BGM_VOLUME);
  }

  private getEffectiveSeGain(): number {
    if (this.settings.seMuted) return 0;
    return SE_MASTER_GAIN * clampUnitVolume(this.settings.seVolume, DEFAULT_SE_VOLUME);
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  getBgmVolume(): number {
    return this.settings.bgmVolume;
  }

  getSeVolume(): number {
    return this.settings.seVolume;
  }

  isMuted(): boolean {
    return this.settings.bgmMuted && this.settings.seMuted;
  }

  subscribe(fn: (settings: AudioSettings) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emitSettings(): void {
    const snap = this.getSettings();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  setBgmVolume(volume: number): AudioSettings {
    const clamped = clampUnitVolume(volume, this.settings.bgmVolume);
    if (this.settings.bgmVolume === clamped) {
      return this.getSettings();
    }
    this.settings = { ...this.settings, bgmVolume: clamped };
    saveAudioSettings(this.settings);
    if (this.bgmGain && this.ctx) {
      this.bgmGain.gain.setTargetAtTime(this.getEffectiveBgmGain(), this.ctx.currentTime, 0.03);
    }
    this.syncActiveFileVolume();
    this.emitSettings();
    return this.getSettings();
  }

  setSeVolume(volume: number): AudioSettings {
    const clamped = clampUnitVolume(volume, this.settings.seVolume);
    if (this.settings.seVolume === clamped) {
      return this.getSettings();
    }
    this.settings = { ...this.settings, seVolume: clamped };
    saveAudioSettings(this.settings);
    if (this.seGain && this.ctx) {
      this.seGain.gain.setTargetAtTime(this.getEffectiveSeGain(), this.ctx.currentTime, 0.02);
    }
    this.emitSettings();
    return this.getSettings();
  }

  applySettings(partial: Partial<AudioSettings>): AudioSettings {
    const next: AudioSettings = {
      bgmMuted:
        typeof partial.bgmMuted === 'boolean' ? partial.bgmMuted : this.settings.bgmMuted,
      seMuted: typeof partial.seMuted === 'boolean' ? partial.seMuted : this.settings.seMuted,
      bgmVolume:
        partial.bgmVolume !== undefined
          ? clampUnitVolume(partial.bgmVolume, this.settings.bgmVolume)
          : this.settings.bgmVolume,
      seVolume:
        partial.seVolume !== undefined
          ? clampUnitVolume(partial.seVolume, this.settings.seVolume)
          : this.settings.seVolume,
    };
    const bgmMutedChanged = next.bgmMuted !== this.settings.bgmMuted;
    this.settings = next;
    saveAudioSettings(this.settings);
    if (this.bgmGain && this.ctx) {
      this.bgmGain.gain.setTargetAtTime(this.getEffectiveBgmGain(), this.ctx.currentTime, 0.03);
    }
    this.syncActiveFileVolume();
    if (this.seGain && this.ctx) {
      this.seGain.gain.setTargetAtTime(this.getEffectiveSeGain(), this.ctx.currentTime, 0.02);
    }
    if (bgmMutedChanged) {
      if (this.settings.bgmMuted) {
        this.stopBgmScheduler();
        this.teardownActiveTrackBus();
        this.stopAllFileBgmImmediate();
        this.activeTrack = 'none';
      } else {
        this.syncBgmState();
      }
    }
    this.emitSettings();
    return this.getSettings();
  }

  setBgmMuted(muted: boolean): AudioSettings {
    if (this.settings.bgmMuted === muted) {
      return this.getSettings();
    }
    this.settings = { ...this.settings, bgmMuted: muted };
    saveAudioSettings(this.settings);
    if (this.bgmGain && this.ctx) {
      this.bgmGain.gain.setTargetAtTime(this.getEffectiveBgmGain(), this.ctx.currentTime, 0.04);
    }
    if (this.settings.bgmMuted) {
      this.stopBgmScheduler();
      this.teardownActiveTrackBus();
      this.stopAllFileBgmImmediate();
      this.activeTrack = 'none';
    } else {
      this.syncBgmState();
    }
    this.emitSettings();
    return this.getSettings();
  }

  setSeMuted(muted: boolean): AudioSettings {
    if (this.settings.seMuted === muted) {
      return this.getSettings();
    }
    this.settings = { ...this.settings, seMuted: muted };
    saveAudioSettings(this.settings);
    if (this.seGain && this.ctx) {
      this.seGain.gain.setTargetAtTime(this.getEffectiveSeGain(), this.ctx.currentTime, 0.02);
    }
    if (!this.settings.seMuted) {
      this.playSe('uiClick');
    }
    this.emitSettings();
    return this.getSettings();
  }

  toggleBgmMute(): AudioSettings {
    return this.setBgmMuted(!this.settings.bgmMuted);
  }

  toggleSeMute(): AudioSettings {
    return this.setSeMuted(!this.settings.seMuted);
  }

  toggleMute(): AudioSettings {
    const muteAll = !this.isMuted();
    return this.applySettings({ bgmMuted: muteAll, seMuted: muteAll });
  }

  setBgmMode(mode: BgmTrack): void {
    this.lobbyBgmWanted = mode === 'lobby';
    this.battleBgmWanted = mode === 'battle';
    this.towerBgmWanted = mode === 'tower';
    this.syncBgmState();
  }

  startBgm(mode: BgmTrackMode): void {
    this.setBgmMode(mode);
  }

  stopBgm(): void {
    this.setBgmMode('none');
  }

  startLobbyBgm(): void {
    this.lobbyBgmWanted = true;
    this.syncBgmState();
  }

  stopLobbyBgm(): void {
    this.lobbyBgmWanted = false;
    this.syncBgmState();
  }

  startBattleBgm(variant: BattleBgmVariant = 'battle'): void {
    if (variant === 'tower') {
      this.towerBgmWanted = true;
      this.battleBgmWanted = false;
    } else {
      this.battleBgmWanted = true;
      this.towerBgmWanted = false;
    }
    this.syncBgmState();
  }

  stopBattleBgm(): void {
    this.battleBgmWanted = false;
    this.towerBgmWanted = false;
    this.syncBgmState();
  }

  startTowerBgm(): void {
    this.towerBgmWanted = true;
    this.syncBgmState();
  }

  stopTowerBgm(): void {
    this.towerBgmWanted = false;
    this.syncBgmState();
  }

  private syncBgmState(): void {
    const desired = this.getDesiredTrack();
    if (this.settings.bgmMuted || desired === 'none') {
      this.stopBgmScheduler();
      this.teardownActiveTrackBus();
      if (this.settings.bgmMuted) {
        this.stopAllFileBgmImmediate();
      } else {
        this.fadeOutActiveFileBgm();
      }
      this.activeTrack = 'none';
      return;
    }

    const audioUrl = this.resolvePlayableBgmAudioUrl(desired);
    if (audioUrl) {
      this.stopBgmScheduler();
      this.teardownActiveTrackBus();

      if (
        this.activeFileSession &&
        !this.activeFileSession.disposed &&
        this.activeFileSession.track === desired &&
        this.activeFileSession.url === audioUrl
      ) {
        this.activeTrack = desired;
        if (this.activeFileSession.pendingUnlock) {
          this.attemptFileSessionPlay(this.activeFileSession);
        } else {
          this.syncActiveFileVolume();
        }
        return;
      }

      if (this.startFileBgmTrack(desired, audioUrl)) {
        this.activeTrack = desired;
        return;
      }
      // If HTML5 Audio is unavailable in this environment (e.g., SSR/Node), fall through safely.
    } else {
      this.fadeOutActiveFileBgm();
    }

    if (this.activeTrack !== desired) {
      this.stopBgmScheduler();
      this.teardownActiveTrackBus();
      this.activeTrack = desired;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'running' && this.bgmTimer === null) {
      this.startBgmScheduler(desired);
    }
  }

  private clearFileSessionFadeTimer(session: ActiveAudioFileSession): void {
    if (session.fadeTimer !== null) {
      clearInterval(session.fadeTimer);
      session.fadeTimer = null;
    }
  }

  private syncActiveFileVolume(): void {
    const session = this.activeFileSession;
    if (!session || session.disposed) return;
    if (this.settings.bgmMuted) {
      try {
        session.audio.volume = 0;
      } catch {
        // ignore
      }
      return;
    }
    if (session.pendingUnlock) return;
    const target = this.getEffectiveFileBgmVolume();
    try {
      session.audio.volume = clampUnitVolume(target * session.fadeProgress, 0);
    } catch {
      // ignore
    }
  }

  private startFileSessionFadeIn(session: ActiveAudioFileSession): void {
    if (session.disposed || this.activeFileSession !== session) return;
    this.clearFileSessionFadeTimer(session);
    session.fadeProgress = 0;
    try {
      session.audio.volume = 0;
    } catch {
      // ignore
    }

    const totalSteps = Math.max(1, Math.round(FILE_BGM_FADE_IN_MS / FILE_BGM_FADE_STEP_MS));
    let step = 0;
    session.fadeTimer = setInterval(() => {
      if (session.disposed || this.activeFileSession !== session || session.pendingUnlock) {
        this.clearFileSessionFadeTimer(session);
        return;
      }
      step += 1;
      if (step >= totalSteps) {
        session.fadeProgress = 1;
        this.clearFileSessionFadeTimer(session);
        this.syncActiveFileVolume();
        return;
      }
      session.fadeProgress = step / totalSteps;
      this.syncActiveFileVolume();
    }, FILE_BGM_FADE_STEP_MS);
  }

  private handleFileSessionError(session: ActiveAudioFileSession): void {
    if (session.disposed) return;
    this.failedBgmUrls.add(session.url);
    const wasActive = this.activeFileSession === session;
    if (wasActive) {
      this.activeFileSession = null;
    }
    this.disposeFileSessionImmediate(session);
    if (wasActive && !this.settings.bgmMuted && this.getDesiredTrack() === session.track) {
      this.activeTrack = 'none';
      this.syncBgmState();
    }
  }

  private attemptFileSessionPlay(session: ActiveAudioFileSession): void {
    if (session.disposed || this.activeFileSession !== session) return;
    session.pendingUnlock = false;
    this.startFileSessionFadeIn(session);

    let playResult: Promise<void> | undefined;
    try {
      playResult = session.audio.play();
    } catch (err) {
      const errName = (err as { name?: string } | null)?.name;
      if (errName === 'NotSupportedError') {
        this.handleFileSessionError(session);
        return;
      }
      session.pendingUnlock = true;
      this.clearFileSessionFadeTimer(session);
      session.fadeProgress = 0;
      try {
        session.audio.volume = 0;
      } catch {
        // ignore
      }
      return;
    }

    if (playResult && typeof playResult.then === 'function') {
      playResult
        .then(() => {
          if (session.disposed || this.activeFileSession !== session) return;
          session.pendingUnlock = false;
        })
        .catch((err: unknown) => {
          if (session.disposed || this.activeFileSession !== session) return;
          const errName = (err as { name?: string } | null)?.name;
          if (errName === 'NotSupportedError') {
            this.handleFileSessionError(session);
            return;
          }
          // Autoplay blocked before first user gesture: keep armed for next unlock
          session.pendingUnlock = true;
          this.clearFileSessionFadeTimer(session);
          session.fadeProgress = 0;
          try {
            session.audio.volume = 0;
          } catch {
            // ignore
          }
        });
    }
  }

  private startFileBgmTrack(track: BgmTrackMode, url: string): boolean {
    const audio = createHtmlAudioElement(url);
    if (!audio) return false;

    this.fadeOutActiveFileBgm();

    const session: ActiveAudioFileSession = {
      track,
      url,
      audio,
      fadeTimer: null,
      fadeProgress: 0,
      pendingUnlock: false,
      disposed: false,
      onError: () => {
        this.handleFileSessionError(session);
      },
    };

    try {
      if (typeof audio.addEventListener === 'function') {
        audio.addEventListener('error', session.onError);
      } else {
        audio.onerror = session.onError;
      }
    } catch {
      // ignore listener attach errors
    }

    this.activeFileSession = session;
    this.attemptFileSessionPlay(session);
    return true;
  }

  private disposeFileSessionImmediate(session: ActiveAudioFileSession): void {
    if (session.disposed) return;
    session.disposed = true;
    this.clearFileSessionFadeTimer(session);
    this.fadingOutFileSessions.delete(session);
    try {
      if (typeof session.audio.removeEventListener === 'function') {
        session.audio.removeEventListener('error', session.onError);
      } else if (session.audio.onerror === session.onError) {
        session.audio.onerror = null;
      }
    } catch {
      // ignore
    }
    try {
      session.audio.volume = 0;
    } catch {
      // ignore
    }
    try {
      session.audio.pause();
    } catch {
      // ignore
    }
    try {
      session.audio.currentTime = 0;
    } catch {
      // ignore
    }
  }

  private fadeOutAndDisposeFileSession(session: ActiveAudioFileSession): void {
    if (session.disposed) return;
    this.clearFileSessionFadeTimer(session);

    try {
      if (typeof session.audio.removeEventListener === 'function') {
        session.audio.removeEventListener('error', session.onError);
      } else if (session.audio.onerror === session.onError) {
        session.audio.onerror = null;
      }
    } catch {
      // ignore
    }

    // Never allow multiple retiring tracks to stack up during rapid mode switching
    if (this.fadingOutFileSessions.size > 0) {
      for (const stale of Array.from(this.fadingOutFileSessions)) {
        this.disposeFileSessionImmediate(stale);
      }
    }

    const startVolume = clampUnitVolume(session.audio.volume, 0);
    if (session.pendingUnlock || startVolume <= 0.001) {
      this.disposeFileSessionImmediate(session);
      return;
    }

    this.fadingOutFileSessions.add(session);
    const totalSteps = Math.max(1, Math.round(FILE_BGM_FADE_OUT_MS / FILE_BGM_FADE_STEP_MS));
    let step = 0;
    session.fadeTimer = setInterval(() => {
      if (session.disposed) {
        this.clearFileSessionFadeTimer(session);
        this.fadingOutFileSessions.delete(session);
        return;
      }
      step += 1;
      if (step >= totalSteps) {
        this.disposeFileSessionImmediate(session);
        return;
      }
      const ratio = 1 - step / totalSteps;
      try {
        session.audio.volume = clampUnitVolume(startVolume * ratio, 0);
      } catch {
        // ignore
      }
    }, FILE_BGM_FADE_STEP_MS);
  }

  private fadeOutActiveFileBgm(): void {
    const current = this.activeFileSession;
    if (!current) return;
    this.activeFileSession = null;
    this.fadeOutAndDisposeFileSession(current);
  }

  private stopAllFileBgmImmediate(): void {
    if (this.activeFileSession) {
      const current = this.activeFileSession;
      this.activeFileSession = null;
      this.disposeFileSessionImmediate(current);
    }
    if (this.fadingOutFileSessions.size > 0) {
      for (const fading of Array.from(this.fadingOutFileSessions)) {
        this.disposeFileSessionImmediate(fading);
      }
      this.fadingOutFileSessions.clear();
    }
  }

  private trackSource(src: AudioScheduledSourceNode, trackSources?: Set<AudioScheduledSourceNode>): void {
    if (!trackSources) return;
    trackSources.add(src);
    src.onended = () => {
      trackSources.delete(src);
    };
  }

  private teardownActiveTrackBus(): void {
    const oldBus = this.activeTrackBus;
    const oldSources = this.activeBgmSources;
    this.activeTrackBus = null;
    this.activeBgmSources = new Set<AudioScheduledSourceNode>();

    if (!oldBus && oldSources.size === 0) return;

    const now = this.ctx ? this.ctx.currentTime : 0;
    if (oldBus) {
      try {
        if (this.ctx) {
          oldBus.gain.cancelScheduledValues(now);
          oldBus.gain.setValueAtTime(Math.max(0.0001, oldBus.gain.value || 1), now);
          oldBus.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
        } else {
          oldBus.gain.value = 0;
        }
      } catch {
        // ignore audio param errors on closed contexts
      }
      setTimeout(() => {
        try {
          oldBus.disconnect();
        } catch {
          // ignore disconnect errors
        }
      }, 60);
    }

    for (const src of oldSources) {
      try {
        src.stop(now + 0.038);
      } catch {
        // already stopped or not started
      }
    }
    oldSources.clear();
  }

  private startBgmScheduler(track: 'lobby' | 'battle' | 'tower'): void {
    if (this.bgmTimer !== null || !this.ctx || !this.bgmBus) return;
    const score = BGM_SCORES[track];

    // Create isolated per-track session bus for clean clickless fade/disconnect on mode switch
    const trackBus = this.ctx.createGain();
    trackBus.gain.setValueAtTime(0.0001, this.ctx.currentTime);
    trackBus.gain.linearRampToValueAtTime(1.0, this.ctx.currentTime + 0.035);
    trackBus.connect(this.bgmBus);

    this.activeTrackBus = trackBus;
    const sessionSources = this.activeBgmSources;

    this.bgmStep = 0;
    this.nextStepTime = this.ctx.currentTime + 0.06;

    // 16th-note step duration: (60 / BPM) / 4
    const stepDuration = 60 / score.bpm / 4;
    const totalSteps = score.totalSteps;
    const loopStartStep = score.loopStartStep;

    const scheduleAhead = () => {
      if (
        !this.ctx ||
        !this.bgmBus ||
        this.activeTrackBus !== trackBus ||
        this.settings.bgmMuted ||
        this.getDesiredTrack() !== track
      ) {
        return;
      }
      if (this.ctx.state !== 'running') return;

      // Guard against huge catch-up bursts after tab throttling / backgrounding
      if (this.ctx.currentTime - this.nextStepTime > 0.5) {
        this.nextStepTime = this.ctx.currentTime + 0.05;
      }

      while (this.nextStepTime < this.ctx.currentTime + LOOKAHEAD_SEC) {
        this.scheduleScoreStep(
          score,
          this.bgmStep,
          this.nextStepTime,
          stepDuration,
          trackBus,
          sessionSources
        );
        this.nextStepTime += stepDuration;
        this.bgmStep = this.bgmStep + 1 >= totalSteps ? loopStartStep : this.bgmStep + 1;
      }
    };

    scheduleAhead();
    this.bgmTimer = setInterval(scheduleAhead, SCHEDULER_INTERVAL_MS);
  }

  private stopBgmScheduler(): void {
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  // =========================================================================
  // UNIFIED MULTI-LAYER SCORE STEP SCHEDULER (5-6 Simultaneous Layers)
  // =========================================================================
  private scheduleScoreStep(
    score: BgmTrackScore,
    step: number,
    time: number,
    dur: number,
    dest: AudioNode,
    sources: Set<AudioScheduledSourceNode>
  ): void {
    const barIdx = Math.floor(step / score.stepsPerBar);
    const barStep = step % score.stepsPerBar;
    const bar: ScoreBar | undefined = score.bars[barIdx];
    if (!bar) return;

    const track = score.id;
    const isClimax = bar.section === 'C';

    // 1. Melodic Bass Layer
    const bassMidi = bar.bass[barStep];
    if (bassMidi !== null && bassMidi !== undefined) {
      const isDownbeat = barStep === 0 || barStep === 8;
      this.playMelodicBass(
        dest,
        midiToFreq(bassMidi),
        time,
        track === 'lobby' ? dur * 3.1 : dur * 1.75,
        track,
        isDownbeat,
        sources
      );
    }

    // 2. Flowing / Rapid 16th-Note Arpeggio Layer
    const arpMidi = bar.arp[barStep];
    if (arpMidi !== null && arpMidi !== undefined) {
      const freq = midiToFreq(arpMidi);
      const isBeat = barStep % 4 === 0;
      if (track === 'lobby') {
        this.playHarpPluck(dest, freq, time, dur * 1.65, isBeat, sources);
      } else if (track === 'battle') {
        this.playBattleArpPluck(dest, freq, time, dur * 0.92, isBeat, isClimax, sources);
      } else {
        this.playHarpsichordPluck(dest, freq, time, dur * 1.25, isBeat, isClimax, sources);
      }
    }

    // 3. Harmonic Chord Backing / Stabs Layer
    for (const c of bar.chords) {
      if (c.step === barStep) {
        const chordDur = dur * c.dur * 0.95;
        if (track === 'lobby') {
          this.playEpianoChord(dest, c.midis, time, chordDur, Boolean(c.accent), sources);
        } else if (track === 'battle') {
          this.playBrassChordStab(dest, c.midis, time, chordDur, Boolean(c.accent), sources);
        } else {
          this.playPipeOrganStringsChord(dest, c.midis, time, chordDur, Boolean(c.accent), sources);
        }
      }
    }

    // 4. Harmony / Counter-Melody Layer (Celesta / Pulse-Strings / Baroque Horn)
    for (const h of bar.harmony) {
      if (h.step === barStep) {
        const freq = midiToFreq(h.midi);
        const noteDur = dur * h.dur * 0.95;
        if (track === 'lobby') {
          this.playCelestaHarmony(dest, freq, time, noteDur, Boolean(h.accent), sources);
        } else if (track === 'battle') {
          this.playPulseStringsHarmony(
            dest,
            freq,
            time,
            noteDur,
            Boolean(h.accent) || isClimax,
            sources
          );
        } else {
          this.playBaroqueHornHarmony(
            dest,
            freq,
            time,
            noteDur,
            Boolean(h.accent) || isClimax,
            sources
          );
        }
      }
    }

    // 5. Expressive Detuned Main Lead Layer (with filter envelope & vibrato LFO)
    for (const n of bar.lead) {
      if (n.step === barStep) {
        const freq = midiToFreq(n.midi);
        const noteDur = dur * n.dur * 0.94;
        const useVibrato = Boolean(n.vibrato) || n.dur >= 4;
        if (track === 'lobby') {
          this.playFluteLead(dest, freq, time, noteDur, Boolean(n.accent), useVibrato, sources);
        } else if (track === 'battle') {
          this.playBrassLead(
            dest,
            freq,
            time,
            noteDur,
            Boolean(n.accent),
            useVibrato,
            'battle',
            sources
          );
        } else {
          this.playBrassLead(
            dest,
            freq,
            time,
            noteDur,
            Boolean(n.accent),
            useVibrato,
            'tower',
            sources
          );
        }
      }
    }

    // 6. Full Synthesized Percussion & Section Transition Fills
    this.scheduleDrumStep(dest, bar.drumPattern, barStep, time, Boolean(bar.crashOnDownbeat), sources);
  }

  // =========================================================================
  // EXPRESSIVE INSTRUMENT SYNTHESIZERS
  // =========================================================================

  /**
   * Lobby Lead: Warm GBA/DS Pokémon Town Flute / Ocarina
   * Dual slightly-detuned sine+triangle + gentle airy breath transient + delayed vibrato LFO
   */
  private playFluteLead(
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    accent: boolean,
    withVibrato: boolean,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(accent ? 2650 : 2250, startTime);
    filter.frequency.exponentialRampToValueAtTime(1650, startTime + Math.max(0.05, duration));

    const env = this.ctx.createGain();
    const peak = accent ? 0.165 : 0.135;
    const atk = Math.min(0.038, duration * 0.22);
    const sustainEnd = Math.max(startTime + atk + 0.02, startTime + duration * 0.76);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + atk);
    env.gain.linearRampToValueAtTime(peak * 0.84, sustainEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const oscA = this.ctx.createOscillator();
    oscA.type = 'sine';
    oscA.frequency.setValueAtTime(freq * centsToRatio(-4), startTime);

    const oscB = this.ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.setValueAtTime(freq * centsToRatio(4), startTime);
    const oscBMix = this.ctx.createGain();
    oscBMix.gain.value = 0.42;

    let lfo: OscillatorNode | null = null;
    if (withVibrato && duration >= 0.22) {
      lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(5.4, startTime);
      lfoGain.gain.setValueAtTime(0.0, startTime);
      lfoGain.gain.linearRampToValueAtTime(
        freq * 0.0046,
        startTime + Math.min(0.2, duration * 0.42)
      );
      lfo.connect(lfoGain);
      lfoGain.connect(oscA.frequency);
      lfoGain.connect(oscB.frequency);
    }

    oscA.connect(filter);
    oscB.connect(oscBMix);
    oscBMix.connect(filter);
    filter.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.04;
    this.trackSource(oscA, sources);
    this.trackSource(oscB, sources);
    oscA.start(startTime);
    oscB.start(startTime);
    oscA.stop(stopAt);
    oscB.stop(stopAt);

    if (lfo) {
      this.trackSource(lfo, sources);
      lfo.start(startTime);
      lfo.stop(stopAt);
    }

    // Subtle soft breath puff on accented phrase starts
    if (accent) {
      this.playFilteredNoise(dest, startTime, 0.022, 0.018, 'bandpass', 2800, 1.4, sources);
    }
  }

  /**
   * Battle & Tower Lead: Expressive Dual-Detuned Brass / Strings-Synth Lead
   * Envelope-modulated resonant lowpass + subtle vibrato LFO + optional octave shimmer
   */
  private playBrassLead(
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    accent: boolean,
    withVibrato: boolean,
    style: 'battle' | 'tower',
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;

    const isTower = style === 'tower';
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = isTower ? 1.4 : 1.1;

    // Punchy brass filter swell envelope!
    const startCut = isTower ? 1150 : 950;
    const peakCut = isTower ? (accent ? 4300 : 3500) : accent ? 3600 : 2900;
    const holdCut = isTower ? 2100 : 1750;
    const swellTime = Math.min(0.026, duration * 0.25);

    filter.frequency.setValueAtTime(startCut, startTime);
    filter.frequency.exponentialRampToValueAtTime(peakCut, startTime + swellTime);
    filter.frequency.exponentialRampToValueAtTime(
      holdCut,
      startTime + Math.max(swellTime + 0.03, duration)
    );

    const env = this.ctx.createGain();
    const peak = isTower
      ? accent
        ? 0.145
        : 0.118
      : accent
      ? 0.138
      : 0.112;
    const atk = 0.008;
    const sustainEnd = Math.max(startTime + atk + 0.015, startTime + duration * 0.8);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + atk);
    env.gain.linearRampToValueAtTime(peak * 0.82, sustainEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const detuneCents = isTower ? 6 : 5;
    const oscA = this.ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(freq * centsToRatio(-detuneCents), startTime);

    const oscB = this.ctx.createOscillator();
    oscB.type = isTower ? 'sawtooth' : 'square';
    oscB.frequency.setValueAtTime(freq * centsToRatio(detuneCents), startTime);
    const oscBMix = this.ctx.createGain();
    oscBMix.gain.value = isTower ? 0.72 : 0.56;

    // Subtle octave-up shimmer in Tower Champion lead for epic presence
    let shimmerOsc: OscillatorNode | null = null;
    if (isTower && accent) {
      shimmerOsc = this.ctx.createOscillator();
      shimmerOsc.type = 'triangle';
      shimmerOsc.frequency.setValueAtTime(freq * 2, startTime);
      const shimmerMix = this.ctx.createGain();
      shimmerMix.gain.value = 0.2;
      shimmerOsc.connect(shimmerMix);
      shimmerMix.connect(filter);
    }

    let lfo: OscillatorNode | null = null;
    if (withVibrato && duration >= 0.2) {
      lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(isTower ? 6.1 : 5.7, startTime);
      lfoGain.gain.setValueAtTime(0.0, startTime);
      lfoGain.gain.linearRampToValueAtTime(
        freq * 0.0052,
        startTime + Math.min(0.16, duration * 0.45)
      );
      lfo.connect(lfoGain);
      lfoGain.connect(oscA.frequency);
      lfoGain.connect(oscB.frequency);
    }

    oscA.connect(filter);
    oscB.connect(oscBMix);
    oscBMix.connect(filter);
    filter.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.035;
    this.trackSource(oscA, sources);
    this.trackSource(oscB, sources);
    oscA.start(startTime);
    oscB.start(startTime);
    oscA.stop(stopAt);
    oscB.stop(stopAt);

    if (shimmerOsc) {
      this.trackSource(shimmerOsc, sources);
      shimmerOsc.start(startTime);
      shimmerOsc.stop(stopAt);
    }
    if (lfo) {
      this.trackSource(lfo, sources);
      lfo.start(startTime);
      lfo.stop(stopAt);
    }
  }

  /**
   * Lobby Harmony / Counter-Melody: Sparkling Celesta / Pokémon Center Bell
   */
  private playCelestaHarmony(
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    accent: boolean,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    const peak = accent ? 0.072 : 0.056;
    const ringDur = Math.max(duration, 0.28);

    // Fundamental crystal sine
    this.playTone({
      dest,
      type: 'sine',
      freq,
      startTime,
      duration: ringDur,
      peakGain: peak,
      attack: 0.004,
      sources,
    });
    // 2x bell harmonic
    this.playTone({
      dest,
      type: 'sine',
      freq: freq * 2,
      startTime,
      duration: Math.min(ringDur * 0.65, 0.22),
      peakGain: peak * 0.34,
      attack: 0.003,
      sources,
    });
    // Crisp 3x metallic tine ping
    this.playTone({
      dest,
      type: 'sine',
      freq: freq * 3,
      startTime,
      duration: 0.065,
      peakGain: peak * 0.14,
      attack: 0.002,
      sources,
    });
  }

  /**
   * Battle Harmony / Counter-Melody: Crisp Detuned Pulse-Strings Duet
   */
  private playPulseStringsHarmony(
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    emphasized: boolean,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(emphasized ? 2350 : 1900, startTime);
    filter.frequency.exponentialRampToValueAtTime(1200, startTime + Math.max(0.04, duration));

    const env = this.ctx.createGain();
    const peak = emphasized ? 0.078 : 0.058;
    const atk = 0.012;
    const holdEnd = Math.max(startTime + atk + 0.015, startTime + duration * 0.75);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + atk);
    env.gain.linearRampToValueAtTime(peak * 0.8, holdEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const sq = this.ctx.createOscillator();
    sq.type = 'square';
    sq.frequency.setValueAtTime(freq * centsToRatio(-4), startTime);

    const tri = this.ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.setValueAtTime(freq * centsToRatio(4), startTime);
    const triMix = this.ctx.createGain();
    triMix.gain.value = 0.7;

    sq.connect(filter);
    tri.connect(triMix);
    triMix.connect(filter);
    filter.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.03;
    this.trackSource(sq, sources);
    this.trackSource(tri, sources);
    sq.start(startTime);
    tri.start(startTime);
    sq.stop(stopAt);
    tri.stop(stopAt);
  }

  /**
   * Tower Harmony / Counter-Melody: Majestic Baroque French Horn / Strings
   */
  private playBaroqueHornHarmony(
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    emphasized: boolean,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.2;
    const swell = Math.min(0.035, duration * 0.25);
    filter.frequency.setValueAtTime(760, startTime);
    filter.frequency.exponentialRampToValueAtTime(emphasized ? 2050 : 1650, startTime + swell);
    filter.frequency.exponentialRampToValueAtTime(1150, startTime + Math.max(swell + 0.03, duration));

    const env = this.ctx.createGain();
    const peak = emphasized ? 0.088 : 0.068;
    const atk = 0.018;
    const holdEnd = Math.max(startTime + atk + 0.02, startTime + duration * 0.78);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + atk);
    env.gain.linearRampToValueAtTime(peak * 0.85, holdEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const oscA = this.ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(freq * centsToRatio(-5), startTime);

    const oscB = this.ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.setValueAtTime(freq * centsToRatio(5), startTime);

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.035;
    this.trackSource(oscA, sources);
    this.trackSource(oscB, sources);
    oscA.start(startTime);
    oscB.start(startTime);
    oscA.stop(stopAt);
    oscB.stop(stopAt);
  }

  /**
   * Lobby Chords: Warm Rhodes / Electric Piano Pad
   */
  private playEpianoChord(
    dest: AudioNode,
    midis: number[],
    startTime: number,
    duration: number,
    accent: boolean,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx || midis.length === 0) return;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, startTime);
    filter.frequency.exponentialRampToValueAtTime(1100, startTime + Math.max(0.06, duration));

    const env = this.ctx.createGain();
    const gainPerVoice = (accent ? 0.034 : 0.026) * (4 / Math.max(3, midis.length));
    const atk = 0.014;
    const holdEnd = Math.max(startTime + atk + 0.02, startTime + duration * 0.72);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainPerVoice, startTime + atk);
    env.gain.linearRampToValueAtTime(gainPerVoice * 0.72, holdEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    filter.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.04;
    for (let i = 0; i < midis.length; i++) {
      const f = midiToFreq(midis[i]);
      const osc = this.ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f * centsToRatio(i % 2 === 0 ? -3 : 3), startTime);
      osc.connect(filter);
      this.trackSource(osc, sources);
      osc.start(startTime);
      osc.stop(stopAt);
    }

    // Soft electric-piano bell tine transient on top note
    const topFreq = midiToFreq(midis[midis.length - 1]);
    this.playTone({
      dest,
      type: 'sine',
      freq: topFreq * 2,
      startTime,
      duration: 0.075,
      peakGain: accent ? 0.018 : 0.012,
      attack: 0.003,
      sources,
    });
  }

  /**
   * Battle Chords: Punchy Synth-Brass Stabs
   */
  private playBrassChordStab(
    dest: AudioNode,
    midis: number[],
    startTime: number,
    duration: number,
    accent: boolean,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx || midis.length === 0) return;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.0;
    filter.frequency.setValueAtTime(accent ? 2650 : 2100, startTime);
    filter.frequency.exponentialRampToValueAtTime(1100, startTime + Math.max(0.05, duration));

    const env = this.ctx.createGain();
    const gainPerVoice = (accent ? 0.032 : 0.023) * (3 / Math.max(3, midis.length));
    const atk = 0.008;
    const holdEnd = Math.max(startTime + atk + 0.015, startTime + duration * 0.72);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainPerVoice, startTime + atk);
    env.gain.linearRampToValueAtTime(gainPerVoice * 0.76, holdEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    filter.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.03;
    for (let i = 0; i < midis.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(
        midiToFreq(midis[i]) * centsToRatio(i % 2 === 0 ? -4 : 4),
        startTime
      );
      osc.connect(filter);
      this.trackSource(osc, sources);
      osc.start(startTime);
      osc.stop(stopAt);
    }
  }

  /**
   * Tower Chords: Dramatic Cathedral Pipe Organ & Strings Swell
   */
  private playPipeOrganStringsChord(
    dest: AudioNode,
    midis: number[],
    startTime: number,
    duration: number,
    accent: boolean,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx || midis.length === 0) return;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(accent ? 1950 : 1550, startTime);
    filter.frequency.exponentialRampToValueAtTime(1250, startTime + Math.max(0.06, duration));

    const env = this.ctx.createGain();
    const gainPerVoice = (accent ? 0.034 : 0.026) * (3 / Math.max(3, midis.length));
    const atk = Math.min(0.028, duration * 0.18);
    const holdEnd = Math.max(startTime + atk + 0.02, startTime + duration * 0.82);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainPerVoice, startTime + atk);
    env.gain.linearRampToValueAtTime(gainPerVoice * 0.88, holdEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    filter.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.035;
    for (let i = 0; i < midis.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(
        midiToFreq(midis[i]) * centsToRatio(i % 2 === 0 ? -5 : 5),
        startTime
      );
      osc.connect(filter);
      this.trackSource(osc, sources);
      osc.start(startTime);
      osc.stop(stopAt);
    }
  }

  /**
   * Lobby Arpeggio: Flowing Acoustic Harp / Guitar Pluck
   */
  private playHarpPluck(
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    isBeat: boolean,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isBeat ? 3000 : 2300, startTime);
    filter.frequency.exponentialRampToValueAtTime(980, startTime + duration);

    const env = this.ctx.createGain();
    const peak = isBeat ? 0.072 : 0.052;
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const tri = this.ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.setValueAtTime(freq, startTime);

    tri.connect(filter);
    filter.connect(env);
    env.connect(dest);

    this.trackSource(tri, sources);
    tri.start(startTime);
    tri.stop(startTime + duration + 0.025);
  }

  /**
   * Battle Arpeggio: Snappy 16th-Note Rhythmic Synth Ostinato
   */
  private playBattleArpPluck(
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    isBeat: boolean,
    isClimax: boolean,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isClimax ? 3200 : 2650, startTime);
    filter.frequency.exponentialRampToValueAtTime(1150, startTime + duration);

    const env = this.ctx.createGain();
    const peak = isBeat ? (isClimax ? 0.062 : 0.054) : isClimax ? 0.046 : 0.038;
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const sq = this.ctx.createOscillator();
    sq.type = 'square';
    sq.frequency.setValueAtTime(freq, startTime);

    sq.connect(filter);
    filter.connect(env);
    env.connect(dest);

    this.trackSource(sq, sources);
    sq.start(startTime);
    sq.stop(startTime + duration + 0.02);
  }

  /**
   * Tower Arpeggio: Frantic Cynthia-Style Baroque Piano / Harpsichord Cascade
   */
  private playHarpsichordPluck(
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    isBeat: boolean,
    isClimax: boolean,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isClimax ? 4600 : 4100, startTime);
    filter.frequency.exponentialRampToValueAtTime(1200, startTime + duration);

    const env = this.ctx.createGain();
    const peak = isBeat ? (isClimax ? 0.082 : 0.072) : isClimax ? 0.062 : 0.052;
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const saw = this.ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(freq, startTime);

    const tri = this.ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.setValueAtTime(freq * 2, startTime);
    const triMix = this.ctx.createGain();
    triMix.gain.value = 0.28;

    saw.connect(filter);
    tri.connect(triMix);
    triMix.connect(filter);
    filter.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.025;
    this.trackSource(saw, sources);
    this.trackSource(tri, sources);
    saw.start(startTime);
    tri.start(startTime);
    saw.stop(stopAt);
    tri.stop(stopAt);
  }

  /**
   * Melodic Bass: Punchy dual-layer sub-sine + plucked filtered triangle/sawtooth
   */
  private playMelodicBass(
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    style: 'lobby' | 'battle' | 'tower',
    isDownbeat: boolean,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = style === 'lobby' ? 0.7 : 1.1;

    const startCut = style === 'lobby' ? 950 : style === 'battle' ? 1450 : 1650;
    const endCut = style === 'lobby' ? 380 : style === 'battle' ? 520 : 580;
    filter.frequency.setValueAtTime(startCut, startTime);
    filter.frequency.exponentialRampToValueAtTime(endCut, startTime + Math.min(0.11, duration));

    const env = this.ctx.createGain();
    const bodyPeak =
      style === 'lobby'
        ? isDownbeat
          ? 0.19
          : 0.145
        : style === 'battle'
        ? isDownbeat
          ? 0.175
          : 0.14
        : isDownbeat
        ? 0.185
        : 0.15;

    const atk = style === 'lobby' ? 0.008 : 0.003;
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(bodyPeak, startTime + atk);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const mainOsc = this.ctx.createOscillator();
    mainOsc.type = style === 'lobby' ? 'triangle' : 'sawtooth';
    mainOsc.frequency.setValueAtTime(freq, startTime);

    const subOsc = this.ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(freq, startTime);
    const subMix = this.ctx.createGain();
    subMix.gain.value = style === 'lobby' ? 0.85 : 0.95;

    mainOsc.connect(filter);
    filter.connect(env);
    subOsc.connect(subMix);
    subMix.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.03;
    this.trackSource(mainOsc, sources);
    this.trackSource(subOsc, sources);
    mainOsc.start(startTime);
    subOsc.start(startTime);
    mainOsc.stop(stopAt);
    subOsc.stop(stopAt);
  }

  // =========================================================================
  // FULL SYNTHESIZED DRUM KIT & PATTERN SEQUENCER
  // =========================================================================

  private scheduleDrumStep(
    dest: AudioNode,
    pattern: DrumPatternKind,
    s: number,
    time: number,
    crashOnDownbeat: boolean,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (crashOnDownbeat && s === 0) {
      this.playCrash(dest, time, pattern.startsWith('tower') ? 0.135 : 0.115, sources);
    }

    switch (pattern) {
      case 'town_soft': {
        if (s === 0 || s === 10) this.playKick(dest, time, 0.105, sources);
        if (s === 4 || s === 12) this.playRimshot(dest, time, 0.068, sources);
        if (s % 2 === 0) this.playShaker(dest, time, s % 4 === 2 ? 0.032 : 0.018, sources);
        break;
      }
      case 'town_breezy': {
        if (s === 0 || s === 6 || s === 10) this.playKick(dest, time, 0.125, sources);
        if (s === 4 || s === 12) this.playRimshot(dest, time, 0.082, sources);
        this.playShaker(dest, time, s % 4 === 2 ? 0.038 : s % 2 === 0 ? 0.024 : 0.014, sources);
        break;
      }
      case 'town_climax': {
        if (s === 0 || s === 6 || s === 8 || s === 10) this.playKick(dest, time, 0.135, sources);
        if (s === 4 || s === 12) this.playRimshot(dest, time, 0.088, sources);
        if (s === 14) this.playHiHat(dest, time, 0.045, true, sources);
        this.playShaker(dest, time, s % 4 === 2 ? 0.04 : s % 2 === 0 ? 0.025 : 0.015, sources);
        break;
      }
      case 'town_fill': {
        if (s === 0 || s === 6) this.playKick(dest, time, 0.12, sources);
        if (s === 4) this.playRimshot(dest, time, 0.08, sources);
        if (s === 10) this.playTom(dest, time, 'high', 0.085, sources);
        if (s === 12) this.playTom(dest, time, 'mid', 0.09, sources);
        if (s === 14) this.playTom(dest, time, 'low', 0.095, sources);
        if (s % 2 === 0 && s < 10) this.playShaker(dest, time, 0.028, sources);
        break;
      }
      case 'battle_intro': {
        if (s === 0 || s === 4 || s === 8 || s === 12) this.playKick(dest, time, 0.22, sources);
        if (s === 2 || s === 6 || s === 10 || s === 14) this.playHiHat(dest, time, 0.065, s === 14, sources);
        if (s === 12 || s === 14) this.playSnare(dest, time, 0.16, sources);
        break;
      }
      case 'battle_drive': {
        if (s === 0 || s === 6 || s === 8 || s === 11) {
          this.playKick(dest, time, s === 0 || s === 8 ? 0.23 : 0.16, sources);
        }
        if (s === 4 || s === 12) this.playSnare(dest, time, 0.185, sources);
        if (s % 2 === 0) {
          this.playHiHat(dest, time, s % 4 === 2 ? 0.072 : 0.044, s === 14, sources);
        }
        break;
      }
      case 'battle_build': {
        if (s === 0 || s === 3 || s === 6 || s === 8 || s === 10 || s === 14) {
          this.playKick(dest, time, s === 0 || s === 8 ? 0.235 : 0.165, sources);
        }
        if (s === 4 || s === 12) this.playSnare(dest, time, 0.195, sources);
        this.playHiHat(dest, time, s % 4 === 2 ? 0.068 : s % 2 === 0 ? 0.042 : 0.026, s === 14, sources);
        break;
      }
      case 'battle_climax': {
        if (s === 0 || s === 2 || s === 6 || s === 8 || s === 11 || s === 14) {
          this.playKick(dest, time, s === 0 || s === 8 ? 0.245 : 0.175, sources);
        }
        if (s === 4 || s === 12) this.playSnare(dest, time, 0.21, sources);
        if (s % 2 === 0) {
          this.playRide(dest, time, s % 4 === 0 ? 0.078 : 0.052, sources);
        }
        if (s === 14) this.playHiHat(dest, time, 0.068, true, sources);
        break;
      }
      case 'battle_fill': {
        if (s === 0 || s === 6 || s === 8) this.playKick(dest, time, 0.22, sources);
        if (s === 4 || s === 10) this.playSnare(dest, time, 0.18, sources);
        if (s === 12) this.playTom(dest, time, 'high', 0.165, sources);
        if (s === 13) this.playTom(dest, time, 'high', 0.15, sources);
        if (s === 14) this.playTom(dest, time, 'mid', 0.175, sources);
        if (s === 15) this.playTom(dest, time, 'low', 0.185, sources);
        if (s % 2 === 0 && s < 12) this.playHiHat(dest, time, 0.058, false, sources);
        break;
      }
      case 'battle_fill_big': {
        if (s === 0 || s === 4 || s === 8) this.playKick(dest, time, 0.24, sources);
        if (s === 4 || s === 8 || s === 10 || s === 11) {
          this.playSnare(dest, time, 0.18 + (s >= 10 ? 0.03 : 0), sources);
        }
        if (s === 12) this.playTom(dest, time, 'high', 0.175, sources);
        if (s === 13) this.playTom(dest, time, 'mid', 0.185, sources);
        if (s === 14) this.playTom(dest, time, 'low', 0.195, sources);
        if (s === 15) this.playSnare(dest, time, 0.22, sources);
        if (s === 0 || s === 8) this.playHiHat(dest, time, 0.07, true, sources);
        break;
      }
      case 'tower_intro': {
        if (s === 0 || s === 4 || s === 8 || s === 10 || s === 12 || s === 14) {
          this.playKick(dest, time, s % 4 === 0 ? 0.25 : 0.17, sources);
        }
        if (s === 12 || s === 14 || s === 15) this.playSnare(dest, time, 0.18, sources);
        if (s % 2 === 0) this.playHiHat(dest, time, 0.06, s === 14, sources);
        break;
      }
      case 'tower_fierce': {
        if (s === 0 || s === 2 || s === 6 || s === 8 || s === 10 || s === 14) {
          this.playKick(dest, time, s === 0 || s === 8 ? 0.25 : 0.175, sources);
        }
        if (s === 4 || s === 12) this.playSnare(dest, time, 0.215, sources);
        this.playHiHat(
          dest,
          time,
          s % 4 === 2 ? 0.072 : s % 2 === 0 ? 0.046 : 0.028,
          s === 14,
          sources
        );
        break;
      }
      case 'tower_soar': {
        if (s === 0 || s === 2 || s === 6 || s === 8 || s === 10 || s === 11 || s === 14) {
          this.playKick(dest, time, s === 0 || s === 8 ? 0.255 : 0.175, sources);
        }
        if (s === 4 || s === 12) this.playSnare(dest, time, 0.22, sources);
        if (s % 2 === 0) this.playRide(dest, time, s % 4 === 0 ? 0.076 : 0.048, sources);
        if (s % 2 === 1) this.playHiHat(dest, time, 0.028, false, sources);
        break;
      }
      case 'tower_climax': {
        if (s === 0 || s === 1 || s === 6 || s === 8 || s === 9 || s === 11 || s === 14) {
          this.playKick(dest, time, s === 0 || s === 8 ? 0.265 : 0.18, sources);
        }
        if (s === 4 || s === 12) this.playSnare(dest, time, 0.23, sources);
        if (s % 2 === 0) this.playRide(dest, time, s % 4 === 0 ? 0.088 : 0.056, sources);
        if (s === 14) this.playHiHat(dest, time, 0.074, true, sources);
        break;
      }
      case 'tower_fill': {
        if (s === 0 || s === 2 || s === 6 || s === 8) this.playKick(dest, time, 0.25, sources);
        if (s === 4 || s === 10) this.playSnare(dest, time, 0.21, sources);
        if (s === 12) this.playTom(dest, time, 'high', 0.18, sources);
        if (s === 13) this.playTom(dest, time, 'mid', 0.185, sources);
        if (s === 14) this.playTom(dest, time, 'low', 0.195, sources);
        if (s === 15) this.playSnare(dest, time, 0.22, sources);
        if (s % 2 === 0 && s < 12) this.playHiHat(dest, time, 0.06, false, sources);
        break;
      }
      case 'tower_fill_epic': {
        if (s === 0 || s === 2 || s === 6 || s === 8) this.playKick(dest, time, 0.265, sources);
        if (s === 4 || s === 8 || s === 9 || s === 10 || s === 11) {
          this.playSnare(dest, time, 0.19 + (s >= 9 ? 0.035 : 0), sources);
        }
        if (s === 12) this.playTom(dest, time, 'high', 0.185, sources);
        if (s === 13) this.playTom(dest, time, 'mid', 0.195, sources);
        if (s === 14) this.playTom(dest, time, 'low', 0.205, sources);
        if (s === 15) {
          this.playSnare(dest, time, 0.24, sources);
          this.playKick(dest, time, 0.22, sources);
        }
        if (s === 0 || s === 8) this.playCrash(dest, time, 0.09, sources);
        break;
      }
    }
  }

  private playTone(opts: {
    dest: AudioNode;
    type: OscillatorType;
    freq: number;
    endFreq?: number;
    startTime: number;
    duration: number;
    peakGain: number;
    attack?: number;
    filterFreq?: number;
    sources?: Set<AudioScheduledSourceNode>;
  }): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = opts.type;
    osc.frequency.setValueAtTime(opts.freq, opts.startTime);
    if (opts.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, opts.endFreq),
        opts.startTime + opts.duration
      );
    }

    const atk = opts.attack ?? 0.012;
    gain.gain.setValueAtTime(0.0001, opts.startTime);
    gain.gain.linearRampToValueAtTime(opts.peakGain, opts.startTime + atk);
    gain.gain.exponentialRampToValueAtTime(0.0001, opts.startTime + opts.duration);

    if (opts.filterFreq) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(opts.filterFreq, opts.startTime);
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(opts.dest);
    this.trackSource(osc, opts.sources);
    osc.start(opts.startTime);
    osc.stop(opts.startTime + opts.duration + 0.03);
  }

  private playFilteredNoise(
    dest: AudioNode,
    time: number,
    duration: number,
    peakGain: number,
    filterType: BiquadFilterType,
    filterFreq: number,
    q = 0.8,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    const buffer = this.ensureNoiseBuffer(this.ctx);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, time);
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    // Advance offset across cached noise buffer so consecutive hits sound organic
    const maxOffset = Math.max(0, buffer.duration - duration - 0.02);
    const offset = maxOffset > 0 ? this.noiseCursor % maxOffset : 0;
    this.noiseCursor = (this.noiseCursor + 0.137) % Math.max(0.01, maxOffset || 1);

    this.trackSource(src, sources);
    src.start(time, offset, Math.min(duration + 0.01, buffer.duration - offset));
  }

  private playKick(
    dest: AudioNode,
    time: number,
    peakGain: number,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    // Punchy low-end pitch sweep (155Hz -> 42Hz)
    this.playTone({
      dest,
      type: 'sine',
      freq: 155,
      endFreq: 42,
      startTime: time,
      duration: 0.105,
      peakGain,
      attack: 0.002,
      sources,
    });
    // Subtle beater click transient for speaker presence
    this.playTone({
      dest,
      type: 'triangle',
      freq: 360,
      endFreq: 90,
      startTime: time,
      duration: 0.022,
      peakGain: peakGain * 0.28,
      attack: 0.001,
      sources,
    });
  }

  private playSnare(
    dest: AudioNode,
    time: number,
    peakGain: number,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    // Crisp snare wire burst
    this.playFilteredNoise(dest, time, 0.105, peakGain * 0.85, 'bandpass', 2700, 0.65, sources);
    // Punchy tonal shell snap (195Hz -> 115Hz)
    this.playTone({
      dest,
      type: 'triangle',
      freq: 195,
      endFreq: 115,
      startTime: time,
      duration: 0.068,
      peakGain: peakGain * 0.62,
      attack: 0.002,
      sources,
    });
  }

  private playHiHat(
    dest: AudioNode,
    time: number,
    peakGain: number,
    open = false,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    const duration = open ? 0.115 : 0.032;
    this.playFilteredNoise(dest, time, duration, peakGain, 'highpass', 7200, 0.7, sources);
  }

  private playShaker(
    dest: AudioNode,
    time: number,
    peakGain: number,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    this.playFilteredNoise(dest, time, 0.038, peakGain, 'bandpass', 6400, 1.4, sources);
  }

  private playRimshot(
    dest: AudioNode,
    time: number,
    peakGain: number,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    this.playTone({
      dest,
      type: 'triangle',
      freq: 820,
      endFreq: 460,
      startTime: time,
      duration: 0.032,
      peakGain,
      attack: 0.001,
      sources,
    });
    this.playFilteredNoise(dest, time, 0.02, peakGain * 0.45, 'bandpass', 2400, 1.5, sources);
  }

  private playTom(
    dest: AudioNode,
    time: number,
    pitch: 'high' | 'mid' | 'low',
    peakGain: number,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    const startFreq = pitch === 'high' ? 245 : pitch === 'mid' ? 180 : 128;
    const endFreq = pitch === 'high' ? 140 : pitch === 'mid' ? 102 : 70;
    this.playTone({
      dest,
      type: 'sine',
      freq: startFreq,
      endFreq,
      startTime: time,
      duration: 0.135,
      peakGain,
      attack: 0.002,
      sources,
    });
    this.playTone({
      dest,
      type: 'triangle',
      freq: startFreq * 1.12,
      endFreq: endFreq * 1.1,
      startTime: time,
      duration: 0.07,
      peakGain: peakGain * 0.35,
      attack: 0.002,
      sources,
    });
  }

  private playCrash(
    dest: AudioNode,
    time: number,
    peakGain: number,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    this.playFilteredNoise(dest, time, 0.52, peakGain, 'highpass', 5400, 0.6, sources);
    this.playFilteredNoise(dest, time, 0.32, peakGain * 0.5, 'bandpass', 3800, 1.1, sources);
  }

  private playRide(
    dest: AudioNode,
    time: number,
    peakGain: number,
    sources?: Set<AudioScheduledSourceNode>
  ): void {
    if (!this.ctx) return;
    this.playFilteredNoise(dest, time, 0.13, peakGain, 'highpass', 6800, 0.9, sources);
    // Subtle metallic ride bell ping
    this.playTone({
      dest,
      type: 'sine',
      freq: 2960,
      startTime: time,
      duration: 0.085,
      peakGain: peakGain * 0.22,
      attack: 0.002,
      sources,
    });
  }

  private playNoiseBurst(
    dest: AudioNode,
    time: number,
    duration: number,
    peakGain: number,
    filterFreq = 1200
  ): void {
    this.playFilteredNoise(dest, time, duration, peakGain, 'lowpass', filterFreq, 0.7);
  }

  // =========================================================================
  // SOUND EFFECTS (100% Preserved!)
  // =========================================================================

  playUiClick(): void {
    this.playSe('uiClick');
  }

  playUiClickIfQuiet(
    se: 'uiClick' | 'uiTab' | 'uiCancel',
    quietWindowMs = 60
  ): boolean {
    if (this.settings.seMuted || this.settings.seVolume <= 0) return false;
    const nowMs = Date.now();
    if (nowMs - this.lastSeTimestampMs < quietWindowMs) {
      return false;
    }
    this.playSe(se);
    return true;
  }

  playSe(se: SoundEffect): void {
    if (this.settings.seMuted || this.settings.seVolume <= 0) return;
    this.lastSeTimestampMs = Date.now();
    const ctx = this.ensureContext();
    if (!ctx || !this.seGain) return;

    const now = ctx.currentTime + 0.005;
    const dest = this.seGain;

    switch (se) {
      case 'select': {
        this.playTone({ dest, type: 'triangle', freq: 660, endFreq: 880, startTime: now, duration: 0.07, peakGain: 0.25, attack: 0.005 });
        break;
      }
      case 'uiClick': {
        // Crisp, clean crystal/marimba 2-note upward tap (E6 -> B6)
        this.playTone({ dest, type: 'sine', freq: 1318.51, startTime: now, duration: 0.055, peakGain: 0.17, attack: 0.002 });
        this.playTone({ dest, type: 'triangle', freq: 1318.51, startTime: now, duration: 0.04, peakGain: 0.045, attack: 0.002, filterFreq: 3200 });
        this.playTone({ dest, type: 'sine', freq: 1975.53, startTime: now + 0.026, duration: 0.09, peakGain: 0.15, attack: 0.002 });
        this.playTone({ dest, type: 'triangle', freq: 1975.53, startTime: now + 0.026, duration: 0.06, peakGain: 0.035, attack: 0.002, filterFreq: 3600 });
        break;
      }
      case 'uiTab': {
        // Airy crystal marimba fifth hop (C6 -> G6) for tab/filter switching
        this.playTone({ dest, type: 'sine', freq: 1046.5, startTime: now, duration: 0.06, peakGain: 0.15, attack: 0.002 });
        this.playTone({ dest, type: 'triangle', freq: 1046.5, startTime: now, duration: 0.045, peakGain: 0.04, attack: 0.002, filterFreq: 2800 });
        this.playTone({ dest, type: 'sine', freq: 1567.98, startTime: now + 0.032, duration: 0.105, peakGain: 0.14, attack: 0.002 });
        this.playTone({ dest, type: 'triangle', freq: 1567.98, startTime: now + 0.032, duration: 0.07, peakGain: 0.035, attack: 0.002, filterFreq: 3200 });
        break;
      }
      case 'uiCancel': {
        // Soft descending marimba drop (A5 -> E5) for close/back/cancel/remove
        this.playTone({ dest, type: 'sine', freq: 880.0, startTime: now, duration: 0.055, peakGain: 0.14, attack: 0.002 });
        this.playTone({ dest, type: 'triangle', freq: 880.0, startTime: now, duration: 0.04, peakGain: 0.04, attack: 0.002, filterFreq: 2400 });
        this.playTone({ dest, type: 'sine', freq: 659.25, startTime: now + 0.028, duration: 0.095, peakGain: 0.13, attack: 0.002 });
        this.playTone({ dest, type: 'triangle', freq: 659.25, startTime: now + 0.028, duration: 0.07, peakGain: 0.035, attack: 0.002, filterFreq: 2000 });
        break;
      }
      case 'cardDraw': {
        this.synthesizeCardDraw(ctx, dest, now, 1);
        break;
      }
      case 'energyGain': {
        this.synthesizeEnergyGain(ctx, dest, now, 1);
        break;
      }
      case 'soulCharge': {
        this.synthesizeSoulCharge(ctx, dest, now);
        break;
      }
      case 'playUnit': {
        this.playKick(dest, now, 0.45);
        this.playTone({ dest, type: 'triangle', freq: 330, endFreq: 494, startTime: now, duration: 0.16, peakGain: 0.3 });
        this.playTone({ dest, type: 'sine', freq: 659.25, startTime: now + 0.05, duration: 0.18, peakGain: 0.22 });
        break;
      }
      case 'playSpell': {
        this.playTone({ dest, type: 'sine', freq: 523.25, endFreq: 1046.5, startTime: now, duration: 0.25, peakGain: 0.26 });
        this.playTone({ dest, type: 'triangle', freq: 783.99, endFreq: 1567.98, startTime: now + 0.06, duration: 0.24, peakGain: 0.2 });
        break;
      }
      case 'playField': {
        [261.63, 329.63, 392.0, 523.25].forEach((f, idx) => {
          this.playTone({
            dest,
            type: 'triangle',
            freq: f,
            startTime: now + idx * 0.03,
            duration: 0.42,
            peakGain: 0.2,
            filterFreq: 1400,
          });
        });
        break;
      }
      case 'playOverflow': {
        // Dramatic soaring OF activation sound!
        this.playKick(dest, now, 0.5);
        const chord = [440, 554.37, 659.25, 880, 1108.73, 1318.51];
        chord.forEach((f, idx) => {
          this.playTone({
            dest,
            type: idx < 3 ? 'sawtooth' : 'sine',
            freq: f,
            startTime: now + idx * 0.045,
            duration: 0.48,
            peakGain: idx < 3 ? 0.18 : 0.26,
            filterFreq: 2400,
          });
        });
        break;
      }
      case 'attack': {
        this.synthesizeAttackClash(ctx, dest, now);
        break;
      }
      case 'destroy': {
        this.synthesizeUnitDestroy(ctx, dest, now);
        break;
      }
      case 'heal': {
        this.synthesizeLifeHeal(ctx, dest, now);
        break;
      }
      case 'damage': {
        this.synthesizeLifeDamage(ctx, dest, now, 4);
        break;
      }
      case 'turnChange': {
        this.playTone({ dest, type: 'triangle', freq: 440, startTime: now, duration: 0.1, peakGain: 0.2 });
        this.playTone({ dest, type: 'triangle', freq: 587.33, startTime: now + 0.08, duration: 0.16, peakGain: 0.22 });
        break;
      }
      case 'turnChangeMine': {
        // Crisp, bright ascending chime for YOUR TURN
        const notes = [587.33, 739.99, 880.0, 1174.66]; // D5 -> F#5 -> A5 -> D6
        notes.forEach((f, idx) => {
          this.playTone({
            dest,
            type: idx < 2 ? 'triangle' : 'sine',
            freq: f,
            startTime: now + idx * 0.055,
            duration: idx === notes.length - 1 ? 0.28 : 0.14,
            peakGain: idx === notes.length - 1 ? 0.28 : 0.22,
            attack: 0.006,
          });
        });
        break;
      }
      case 'turnChangeOpp': {
        // Lower, tense descending cue for OPPONENT TURN
        this.playKick(dest, now, 0.24);
        const notes = [440.0, 349.23, 293.66]; // A4 -> F4 -> D4
        notes.forEach((f, idx) => {
          this.playTone({
            dest,
            type: idx === 0 ? 'sawtooth' : 'triangle',
            freq: f,
            startTime: now + idx * 0.065,
            duration: idx === notes.length - 1 ? 0.24 : 0.14,
            peakGain: idx === 0 ? 0.16 : 0.22,
            attack: 0.006,
            filterFreq: 1150,
          });
        });
        break;
      }
      case 'packOpen': {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          this.playTone({ dest, type: 'triangle', freq: f, startTime: now + idx * 0.045, duration: 0.22, peakGain: 0.24 });
        });
        break;
      }
      case 'packHighRarity': {
        [523.25, 659.25, 783.99, 987.77, 1318.51, 1567.98].forEach((f, idx) => {
          this.playTone({ dest, type: 'sine', freq: f, startTime: now + idx * 0.05, duration: 0.36, peakGain: 0.25 });
        });
        break;
      }
      case 'packTear': {
        // Energetic foil slash / energy tear + sparkling crystalline burst
        this.playNoiseBurst(dest, now, 0.16, 0.28, 4200);
        this.playHiHat(dest, now + 0.03, 0.22, true);
        this.playTone({
          dest,
          type: 'sawtooth',
          freq: 280,
          endFreq: 1480,
          startTime: now,
          duration: 0.18,
          peakGain: 0.16,
          attack: 0.008,
          filterFreq: 2800,
        });
        this.playTone({
          dest,
          type: 'sine',
          freq: 520,
          endFreq: 2080,
          startTime: now + 0.02,
          duration: 0.2,
          peakGain: 0.18,
          attack: 0.006,
        });
        // Foil burst impact + sparkling shimmer notes (E6 -> B6 -> E7)
        this.playKick(dest, now + 0.12, 0.32);
        [1318.51, 1975.53, 2637.02].forEach((f, idx) => {
          this.playTone({
            dest,
            type: idx === 2 ? 'sine' : 'triangle',
            freq: f,
            startTime: now + 0.11 + idx * 0.035,
            duration: 0.22,
            peakGain: idx === 2 ? 0.16 : 0.18,
            attack: 0.003,
          });
        });
        break;
      }
      case 'packFlipC': {
        // Crisp, snappy Common card flip + clean soft chime
        this.playNoiseBurst(dest, now, 0.045, 0.14, 3400);
        this.playTone({
          dest,
          type: 'triangle',
          freq: 880.0,
          startTime: now + 0.015,
          duration: 0.09,
          peakGain: 0.16,
          attack: 0.003,
          filterFreq: 2800,
        });
        this.playTone({
          dest,
          type: 'sine',
          freq: 1046.5,
          startTime: now + 0.045,
          duration: 0.12,
          peakGain: 0.15,
          attack: 0.003,
        });
        break;
      }
      case 'packFlipR': {
        // Bright crystalline two-note Rare chime (D6 -> A6 + soft D7 sparkle)
        this.playNoiseBurst(dest, now, 0.04, 0.12, 4200);
        this.playTone({
          dest,
          type: 'sine',
          freq: 1174.66,
          startTime: now + 0.01,
          duration: 0.16,
          peakGain: 0.2,
          attack: 0.003,
        });
        this.playTone({
          dest,
          type: 'triangle',
          freq: 1174.66,
          startTime: now + 0.01,
          duration: 0.12,
          peakGain: 0.08,
          attack: 0.003,
          filterFreq: 3600,
        });
        this.playTone({
          dest,
          type: 'sine',
          freq: 1760.0,
          startTime: now + 0.065,
          duration: 0.26,
          peakGain: 0.22,
          attack: 0.003,
        });
        this.playTone({
          dest,
          type: 'sine',
          freq: 2349.32,
          startTime: now + 0.115,
          duration: 0.22,
          peakGain: 0.1,
          attack: 0.004,
        });
        break;
      }
      case 'packFlipSR': {
        // Shimmering golden triad fanfare (E major radiant chord + sparkle)
        this.playKick(dest, now, 0.28);
        this.playTone({
          dest,
          type: 'triangle',
          freq: 329.63,
          startTime: now,
          duration: 0.45,
          peakGain: 0.18,
          attack: 0.006,
          filterFreq: 1600,
        });
        const srArp = [659.25, 830.61, 987.77, 1318.51, 1661.22];
        srArp.forEach((f, idx) => {
          this.playTone({
            dest,
            type: idx < 3 ? 'triangle' : 'sine',
            freq: f,
            startTime: now + idx * 0.042,
            duration: idx >= 3 ? 0.48 : 0.34,
            peakGain: idx >= 3 ? 0.22 : 0.19,
            attack: 0.004,
          });
        });
        // Shimmering top bell accent
        this.playTone({
          dest,
          type: 'sine',
          freq: 2637.02,
          startTime: now + 0.18,
          duration: 0.34,
          peakGain: 0.1,
          attack: 0.005,
        });
        break;
      }
      case 'packFlipUR': {
        // Grand radiant prismatic arpeggio + warm bass swell + triumphant crystal chord!
        this.playKick(dest, now, 0.44);
        this.playTone({
          dest,
          type: 'triangle',
          freq: 130.81, // C3 bass swell
          startTime: now,
          duration: 0.78,
          peakGain: 0.24,
          attack: 0.02,
          filterFreq: 900,
        });
        this.playTone({
          dest,
          type: 'triangle',
          freq: 196.0, // G3 fifth foundation
          startTime: now + 0.02,
          duration: 0.72,
          peakGain: 0.16,
          attack: 0.02,
          filterFreq: 1200,
        });
        // Prismatic major-9th ascending arpeggio (C5 -> E5 -> G5 -> B5 -> D6 -> G6 -> C7)
        const urArp = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98, 2093.0];
        urArp.forEach((f, idx) => {
          this.playTone({
            dest,
            type: idx < 3 ? 'triangle' : 'sine',
            freq: f,
            startTime: now + idx * 0.045,
            duration: 0.45 + idx * 0.04,
            peakGain: idx >= 5 ? 0.24 : 0.2,
            attack: 0.004,
          });
        });
        // Radiant sustained brass/crystal chord swell at climax
        [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f) => {
          this.playTone({
            dest,
            type: 'sine',
            freq: f,
            startTime: now + 0.26,
            duration: 0.65,
            peakGain: 0.14,
            attack: 0.02,
          });
        });
        // High crystalline rainbow sparkle tail
        this.playTone({
          dest,
          type: 'sine',
          freq: 3135.96,
          startTime: now + 0.34,
          duration: 0.42,
          peakGain: 0.09,
          attack: 0.005,
        });
        break;
      }
      case 'packUpgrade': {
        // Rising electric shimmer + dramatic impact chime for 昇格演出!!
        this.playHiHat(dest, now + 0.03, 0.16, true);
        this.playTone({
          dest,
          type: 'sawtooth',
          freq: 260,
          endFreq: 1760,
          startTime: now,
          duration: 0.26,
          peakGain: 0.15,
          attack: 0.01,
          filterFreq: 3000,
        });
        this.playTone({
          dest,
          type: 'sine',
          freq: 440,
          endFreq: 2349.32,
          startTime: now + 0.015,
          duration: 0.25,
          peakGain: 0.18,
          attack: 0.008,
        });
        // Dramatic impact burst at peak
        this.playKick(dest, now + 0.22, 0.42);
        this.playNoiseBurst(dest, now + 0.22, 0.12, 0.2, 4800);
        [783.99, 1174.66, 1567.98, 1975.53].forEach((f, idx) => {
          this.playTone({
            dest,
            type: idx < 2 ? 'triangle' : 'sine',
            freq: f,
            startTime: now + 0.22 + idx * 0.02,
            duration: 0.42,
            peakGain: 0.22,
            attack: 0.003,
          });
        });
        break;
      }
      case 'victory': {
        const melody = [
          { f: 523.25, t: 0, d: 0.14 },
          { f: 659.25, t: 0.12, d: 0.14 },
          { f: 783.99, t: 0.24, d: 0.14 },
          { f: 1046.5, t: 0.38, d: 0.55 },
        ];
        melody.forEach((n) => {
          this.playTone({ dest, type: 'triangle', freq: n.f, startTime: now + n.t, duration: n.d, peakGain: 0.3 });
        });
        this.playTone({ dest, type: 'sine', freq: 523.25, startTime: now + 0.38, duration: 0.55, peakGain: 0.22 });
        this.playTone({ dest, type: 'sine', freq: 783.99, startTime: now + 0.38, duration: 0.55, peakGain: 0.22 });
        break;
      }
      case 'defeat': {
        const melody = [
          { f: 392.0, t: 0, d: 0.2 },
          { f: 369.99, t: 0.18, d: 0.2 },
          { f: 329.63, t: 0.36, d: 0.24 },
          { f: 261.63, t: 0.58, d: 0.55 },
        ];
        melody.forEach((n) => {
          this.playTone({ dest, type: 'triangle', freq: n.f, startTime: now + n.t, duration: n.d, peakGain: 0.26, filterFreq: 950 });
        });
        break;
      }
    }
  }

  // =========================================================================
  // TACTILE DCG BATTLE ACTION SFX SYNTHESIS HELPERS & PUBLIC API
  // =========================================================================

  private synthesizeCardDraw(
    _ctx: AudioContext,
    dest: AudioNode,
    now: number,
    count: number
  ): void {
    const hits = Math.max(1, Math.min(3, Math.round(count)));
    for (let i = 0; i < hits; i++) {
      const t = now + i * 0.068;
      // Crisp paper/card slide whoosh (bandpass noise)
      this.playFilteredNoise(dest, t, 0.068, 0.22, 'bandpass', 2800 + i * 260, 1.35);
      // Soft high-end air flick
      this.playFilteredNoise(dest, t + 0.008, 0.036, 0.11, 'highpass', 5400, 0.85);
      // Subtle crisp card-snap tick
      this.playTone({
        dest,
        type: 'triangle',
        freq: 760 + i * 70,
        endFreq: 420 + i * 40,
        startTime: t + 0.012,
        duration: 0.038,
        peakGain: 0.13,
        attack: 0.002,
        filterFreq: 2600,
      });
    }
  }

  private synthesizeEnergyGain(
    _ctx: AudioContext,
    dest: AudioNode,
    now: number,
    amount: number
  ): void {
    const bigGain = amount >= 2;
    // Bright ascending crystalline energy-charge chime (G5 -> B5 -> D6 -> G6)
    const notes = bigGain
      ? [783.99, 987.77, 1174.66, 1567.98, 1975.53]
      : [783.99, 987.77, 1174.66, 1567.98];
    notes.forEach((f, idx) => {
      const t = now + idx * 0.044;
      this.playTone({
        dest,
        type: idx < 2 ? 'triangle' : 'sine',
        freq: f,
        startTime: t,
        duration: idx === notes.length - 1 ? 0.28 : 0.15,
        peakGain: idx === notes.length - 1 ? 0.24 : 0.19,
        attack: 0.003,
        filterFreq: idx < 2 ? 3600 : undefined,
      });
    });
    // Subtle crystalline energy shimmer overtone
    this.playTone({
      dest,
      type: 'sine',
      freq: bigGain ? 3135.96 : 2349.32,
      startTime: now + 0.11,
      duration: 0.22,
      peakGain: 0.085,
      attack: 0.005,
    });
  }

  private synthesizeSoulCharge(_ctx: AudioContext, dest: AudioNode, now: number): void {
    // Tactile gem-lock click transient
    this.playFilteredNoise(dest, now, 0.028, 0.13, 'bandpass', 3400, 1.8);
    // Warm resonant gem-lock harmonic chime (D5 -> F#5 -> A5 -> D6)
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((f, idx) => {
      const t = now + idx * 0.048;
      this.playTone({
        dest,
        type: idx === 0 ? 'triangle' : 'sine',
        freq: f,
        startTime: t,
        duration: idx === notes.length - 1 ? 0.3 : 0.2,
        peakGain: idx === notes.length - 1 ? 0.25 : 0.21,
        attack: 0.004,
        filterFreq: idx === 0 ? 2200 : undefined,
      });
    });
    // Warm fifth harmonic foundation
    this.playTone({
      dest,
      type: 'sine',
      freq: 293.66,
      startTime: now + 0.01,
      duration: 0.26,
      peakGain: 0.14,
      attack: 0.008,
    });
  }

  private synthesizeLifeDamage(
    _ctx: AudioContext,
    dest: AudioNode,
    now: number,
    damage: number
  ): void {
    const safeDmg = Number.isFinite(damage) ? Math.max(1, damage) : 1;
    const isHeavy = safeDmg >= 6;
    const weight = Math.min(1, Math.max(0, (safeDmg - 1) / 9));

    // 1. Punchy DCG impact sub-thud
    this.playKick(dest, now, 0.46 + weight * 0.18);
    this.playTone({
      dest,
      type: 'sine',
      freq: isHeavy ? 128 : 150,
      endFreq: isHeavy ? 34 : 46,
      startTime: now,
      duration: isHeavy ? 0.24 : 0.16,
      peakGain: isHeavy ? 0.44 : 0.34,
      attack: 0.002,
    });

    // 2. Sharp shield-crack transient (bandpass crunch + high glass/shield snap)
    this.playFilteredNoise(
      dest,
      now,
      isHeavy ? 0.16 : 0.11,
      isHeavy ? 0.34 : 0.26,
      'bandpass',
      isHeavy ? 2100 : 2500,
      0.95
    );
    this.playFilteredNoise(
      dest,
      now + 0.006,
      isHeavy ? 0.095 : 0.06,
      isHeavy ? 0.22 : 0.16,
      'highpass',
      4600,
      0.7
    );

    // 3. Aggressive sawtooth impact bite
    this.playTone({
      dest,
      type: 'sawtooth',
      freq: isHeavy ? 240 : 210,
      endFreq: isHeavy ? 58 : 76,
      startTime: now,
      duration: isHeavy ? 0.24 : 0.17,
      peakGain: isHeavy ? 0.31 : 0.25,
      attack: 0.002,
      filterFreq: isHeavy ? 1050 : 880,
    });

    // 4. Extra heavy-hit shockwave crunch tail for >= 6 damage
    if (isHeavy) {
      this.playTone({
        dest,
        type: 'triangle',
        freq: 92,
        endFreq: 40,
        startTime: now + 0.045,
        duration: 0.26,
        peakGain: 0.28,
        attack: 0.005,
        filterFreq: 380,
      });
      this.playFilteredNoise(dest, now + 0.04, 0.14, 0.18, 'bandpass', 1400, 1.1);
    }
  }

  private synthesizeLifeHeal(_ctx: AudioContext, dest: AudioNode, now: number): void {
    // Warm airy upward healing arpeggio shimmer (C5 -> E5 -> G5 -> B5 -> C6)
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
    notes.forEach((f, idx) => {
      const t = now + idx * 0.052;
      this.playTone({
        dest,
        type: 'sine',
        freq: f,
        startTime: t,
        duration: idx === notes.length - 1 ? 0.34 : 0.22,
        peakGain: idx === notes.length - 1 ? 0.23 : 0.18,
        attack: 0.008,
      });
    });
    // Delicate airy sparkle shimmer
    this.playTone({
      dest,
      type: 'sine',
      freq: 2093.0,
      startTime: now + 0.18,
      duration: 0.3,
      peakGain: 0.08,
      attack: 0.012,
    });
  }

  private synthesizeAttackClash(_ctx: AudioContext, dest: AudioNode, now: number): void {
    // Crisp slash whoosh + metallic blade clash + mid-punch impact
    this.playFilteredNoise(dest, now, 0.12, 0.32, 'bandpass', 2400, 0.85);
    this.playTone({
      dest,
      type: 'sawtooth',
      freq: 480,
      endFreq: 120,
      startTime: now,
      duration: 0.15,
      peakGain: 0.28,
      attack: 0.003,
      filterFreq: 1850,
    });
    // Metallic clash ring transient
    this.playTone({
      dest,
      type: 'triangle',
      freq: 1480,
      endFreq: 960,
      startTime: now + 0.018,
      duration: 0.09,
      peakGain: 0.15,
      attack: 0.002,
      filterFreq: 3400,
    });
    this.playKick(dest, now + 0.015, 0.3);
  }

  private synthesizeUnitDestroy(_ctx: AudioContext, dest: AudioNode, now: number): void {
    // Crisp shatter-pop: punchy core break + crystalline scatter crackle
    this.playKick(dest, now, 0.36);
    this.playFilteredNoise(dest, now, 0.22, 0.34, 'lowpass', 1100, 0.75);
    this.playFilteredNoise(dest, now + 0.015, 0.13, 0.22, 'highpass', 3800, 0.9);
    this.playTone({
      dest,
      type: 'square',
      freq: 195,
      endFreq: 52,
      startTime: now,
      duration: 0.22,
      peakGain: 0.21,
      attack: 0.002,
      filterFreq: 700,
    });
    // High shatter pop ping
    this.playTone({
      dest,
      type: 'triangle',
      freq: 1120,
      endFreq: 360,
      startTime: now + 0.02,
      duration: 0.11,
      peakGain: 0.14,
      attack: 0.002,
    });
  }

  playCardDraw(count = 1): void {
    if (this.settings.seMuted || this.settings.seVolume <= 0) return;
    this.lastSeTimestampMs = Date.now();
    const ctx = this.ensureContext();
    if (!ctx || !this.seGain) return;
    this.synthesizeCardDraw(ctx, this.seGain, ctx.currentTime + 0.005, count);
  }

  playEnergyGain(amount = 1): void {
    if (this.settings.seMuted || this.settings.seVolume <= 0) return;
    this.lastSeTimestampMs = Date.now();
    const ctx = this.ensureContext();
    if (!ctx || !this.seGain) return;
    this.synthesizeEnergyGain(ctx, this.seGain, ctx.currentTime + 0.005, amount);
  }

  playSoulCharge(): void {
    this.playSe('soulCharge');
  }

  playLifeDamage(damage = 4): void {
    if (this.settings.seMuted || this.settings.seVolume <= 0) return;
    this.lastSeTimestampMs = Date.now();
    const ctx = this.ensureContext();
    if (!ctx || !this.seGain) return;
    this.synthesizeLifeDamage(ctx, this.seGain, ctx.currentTime + 0.005, damage);
  }

  playLifeHeal(): void {
    this.playSe('heal');
  }

  playAttackClash(): void {
    this.playSe('attack');
  }

  playUnitDestroy(): void {
    this.playSe('destroy');
  }

  playPackTear(): void {
    this.playSe('packTear');
  }

  playPackFlipC(): void {
    this.playSe('packFlipC');
  }

  playPackFlipR(): void {
    this.playSe('packFlipR');
  }

  playPackFlipSR(): void {
    this.playSe('packFlipSR');
  }

  playPackFlipUR(): void {
    this.playSe('packFlipUR');
  }

  playPackUpgrade(): void {
    this.playSe('packUpgrade');
  }

  // =========================================================================
  // CINEMATIC PACK SUMMONING INTRO SOUNDSCAPE (SE-bus routed, cleanly stoppable)
  // =========================================================================

  private ensurePackIntroBus(ctx: AudioContext): GainNode | null {
    if (!this.seGain) return null;
    if (!this.packIntroBus) {
      const bus = ctx.createGain();
      bus.gain.setValueAtTime(1.0, ctx.currentTime);
      bus.connect(this.seGain);
      this.packIntroBus = bus;
    }
    return this.packIntroBus;
  }

  /**
   * Immediately fades out and cleans up all scheduled pack-intro audio nodes.
   * Called on intro skip or modal unmount so zero audio nodes leak.
   */
  stopPackIntroAudio(): void {
    const oldBus = this.packIntroBus;
    const oldSources = this.activePackIntroSources;
    this.packIntroBus = null;
    this.activePackIntroSources = new Set<AudioScheduledSourceNode>();

    if (!oldBus && oldSources.size === 0) return;

    const now = this.ctx ? this.ctx.currentTime : 0;
    if (oldBus) {
      try {
        if (this.ctx) {
          oldBus.gain.cancelScheduledValues(now);
          oldBus.gain.setValueAtTime(Math.max(0.0001, oldBus.gain.value || 1), now);
          oldBus.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
        } else {
          oldBus.gain.value = 0;
        }
      } catch {
        // ignore audio param errors on closed contexts
      }
      setTimeout(() => {
        try {
          oldBus.disconnect();
        } catch {
          // ignore disconnect errors
        }
      }, 55);
    }

    for (const src of oldSources) {
      try {
        src.stop(now + 0.035);
      } catch {
        // already stopped or not started
      }
    }
    oldSources.clear();
  }

  /**
   * Beat 1 (0.0s - 2.6s): 2.5s atmospheric rising shimmering pad + ascending 6-orb chime sweep.
   */
  playPackIntroSwell(): void {
    if (this.settings.seMuted || this.settings.seVolume <= 0) return;
    this.lastSeTimestampMs = Date.now();
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensurePackIntroBus(ctx);
    if (!dest) return;

    const now = ctx.currentTime + 0.01;
    const sources = this.activePackIntroSources;

    // 1. Rising cosmic shimmer pad (3 harmonically layered voices sweeping gently upward)
    const padVoices: Array<{ type: OscillatorType; start: number; end: number; gain: number }> = [
      { type: 'sine', start: 130.81, end: 196.0, gain: 0.14 }, // C3 -> G3
      { type: 'triangle', start: 196.0, end: 293.66, gain: 0.095 }, // G3 -> D4
      { type: 'sine', start: 261.63, end: 392.0, gain: 0.085 }, // C4 -> G4
    ];
    for (const v of padVoices) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = v.type;
      osc.frequency.setValueAtTime(v.start, now);
      osc.frequency.exponentialRampToValueAtTime(v.end, now + 2.45);

      filter.type = 'lowpass';
      filter.Q.value = 1.1;
      filter.frequency.setValueAtTime(360, now);
      filter.frequency.exponentialRampToValueAtTime(2400, now + 2.4);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(v.gain, now + 1.65);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.55);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      this.trackSource(osc, sources);
      osc.start(now);
      osc.stop(now + 2.58);
    }

    // 2. Soft ethereal air-convergence sweep using cached noise buffer
    this.playFilteredNoise(dest, now + 0.2, 0.85, 0.055, 'bandpass', 1500, 1.4, sources);
    this.playFilteredNoise(dest, now + 1.35, 0.9, 0.075, 'bandpass', 2600, 1.2, sources);

    // 3. Six ascending Soul Energy orb convergence chimes (C5 -> D5 -> E5 -> G5 -> A5 -> C6)
    const orbChimes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    orbChimes.forEach((freq, idx) => {
      const t = now + 0.28 + idx * 0.34;
      this.playTone({
        dest,
        type: 'sine',
        freq,
        startTime: t,
        duration: 0.42 + idx * 0.04,
        peakGain: 0.095 + idx * 0.012,
        attack: 0.012,
        sources,
      });
      // Subtle crystalline fifth harmonic glint
      this.playTone({
        dest,
        type: 'sine',
        freq: freq * 2,
        startTime: t + 0.02,
        duration: 0.24,
        peakGain: 0.032 + idx * 0.004,
        attack: 0.008,
        sources,
      });
    });
  }

  /**
   * Beat 2 / Beat 3 resonance pulse scaled cleanly from cyan-blue -> mystic purple -> radiant gold.
   */
  playPackIntroCharge(tier: PackIntroAudioTier): void {
    if (this.settings.seMuted || this.settings.seVolume <= 0) return;
    this.lastSeTimestampMs = Date.now();
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensurePackIntroBus(ctx);
    if (!dest) return;

    const now = ctx.currentTime + 0.01;
    const sources = this.activePackIntroSources;

    if (tier === 'blue') {
      // Crisp cyan-blue crystalline energy pulse
      this.playKick(dest, now, 0.24, sources);
      this.playFilteredNoise(dest, now + 0.02, 0.28, 0.08, 'bandpass', 3200, 1.4, sources);
      const blueChord = [523.25, 659.25, 783.99, 1174.66]; // C5 E5 G5 D6
      blueChord.forEach((f, idx) => {
        this.playTone({
          dest,
          type: idx < 2 ? 'triangle' : 'sine',
          freq: f,
          startTime: now + idx * 0.06,
          duration: 0.85,
          peakGain: idx === 3 ? 0.13 : 0.14,
          attack: 0.02,
          filterFreq: 3400,
          sources,
        });
      });
      this.playTone({
        dest,
        type: 'sine',
        freq: 1567.98,
        endFreq: 2093.0,
        startTime: now + 0.28,
        duration: 0.72,
        peakGain: 0.075,
        attack: 0.04,
        sources,
      });
      return;
    }

    if (tier === 'purple') {
      // Mystic royal purple arcane resonance + electric crackle shimmer
      this.playKick(dest, now, 0.34, sources);
      this.playFilteredNoise(dest, now + 0.03, 0.36, 0.12, 'bandpass', 2400, 1.1, sources);
      this.playFilteredNoise(dest, now + 0.16, 0.22, 0.09, 'highpass', 5200, 0.9, sources);
      // Deep pulsing arcane fifth foundation (A2 + E3)
      this.playTone({
        dest,
        type: 'triangle',
        freq: 110.0,
        startTime: now,
        duration: 1.35,
        peakGain: 0.18,
        attack: 0.03,
        filterFreq: 680,
        sources,
      });
      this.playTone({
        dest,
        type: 'triangle',
        freq: 164.81,
        startTime: now + 0.03,
        duration: 1.25,
        peakGain: 0.13,
        attack: 0.03,
        filterFreq: 980,
        sources,
      });
      // Rich mystical minor-9th chord (A4 -> C5 -> E5 -> B5 -> E6)
      const purpleNotes = [440.0, 523.25, 659.25, 987.77, 1318.51];
      purpleNotes.forEach((f, idx) => {
        this.playTone({
          dest,
          type: idx < 2 ? 'sawtooth' : 'sine',
          freq: f,
          startTime: now + idx * 0.065,
          duration: 1.1,
          peakGain: idx < 2 ? 0.09 : 0.15,
          attack: 0.025,
          filterFreq: idx < 2 ? 1900 : undefined,
          sources,
        });
      });
      this.playTone({
        dest,
        type: 'sine',
        freq: 1975.53,
        startTime: now + 0.35,
        duration: 0.75,
        peakGain: 0.08,
        attack: 0.02,
        sources,
      });
      return;
    }

    // tier === 'gold': Radiant golden brass + gleaming bell swell
    this.playKick(dest, now, 0.42, sources);
    this.playFilteredNoise(dest, now + 0.02, 0.42, 0.14, 'bandpass', 3600, 0.9, sources);
    // Warm resonant foundation (C3 + G3)
    this.playTone({
      dest,
      type: 'triangle',
      freq: 130.81,
      startTime: now,
      duration: 1.55,
      peakGain: 0.22,
      attack: 0.03,
      filterFreq: 860,
      sources,
    });
    this.playTone({
      dest,
      type: 'triangle',
      freq: 196.0,
      startTime: now + 0.02,
      duration: 1.48,
      peakGain: 0.16,
      attack: 0.03,
      filterFreq: 1200,
      sources,
    });
    // Radiant golden brass chord swell (C4, G4, C5, E5, G5)
    const goldBrass = [261.63, 392.0, 523.25, 659.25, 783.99];
    goldBrass.forEach((f, idx) => {
      this.playTone({
        dest,
        type: idx < 3 ? 'sawtooth' : 'triangle',
        freq: f,
        startTime: now + 0.04 + idx * 0.045,
        duration: 1.35,
        peakGain: idx < 3 ? 0.085 : 0.13,
        attack: 0.055,
        filterFreq: 2150,
        sources,
      });
    });
    // Gleaming golden bells (C6 -> E6 -> G6 -> B6 -> C7)
    const goldBells = [1046.5, 1318.51, 1567.98, 1975.53, 2093.0];
    goldBells.forEach((f, idx) => {
      this.playTone({
        dest,
        type: 'sine',
        freq: f,
        startTime: now + 0.18 + idx * 0.075,
        duration: 0.92,
        peakGain: 0.14 - idx * 0.01,
        attack: 0.008,
        sources,
      });
    });
  }

  /**
   * Beat 3 UR Climax: Majestic golden arpeggio + sub-boom + sparkling high bells!
   */
  playPackIntroUrFanfare(): void {
    if (this.settings.seMuted || this.settings.seVolume <= 0) return;
    this.lastSeTimestampMs = Date.now();
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensurePackIntroBus(ctx);
    if (!dest) return;

    const now = ctx.currentTime + 0.01;
    const sources = this.activePackIntroSources;

    // 1. Epic sub-boom impact + radiant air shimmer
    this.playKick(dest, now, 0.52, sources);
    this.playTone({
      dest,
      type: 'sine',
      freq: 112,
      endFreq: 38,
      startTime: now,
      duration: 0.55,
      peakGain: 0.34,
      attack: 0.004,
      sources,
    });
    this.playFilteredNoise(dest, now, 0.48, 0.18, 'highpass', 3600, 0.75, sources);

    // 2. Majestic golden brass sanctuary chord (C3 + G3 + C4 + E4 + G4 + B4 + C5)
    const sanctuary = [130.81, 196.0, 261.63, 329.63, 392.0, 493.88, 523.25];
    sanctuary.forEach((f, idx) => {
      this.playTone({
        dest,
        type: idx < 2 ? 'triangle' : 'sawtooth',
        freq: f,
        startTime: now + 0.04 + idx * 0.025,
        duration: 1.75,
        peakGain: idx < 2 ? 0.18 : 0.078,
        attack: 0.05,
        filterFreq: idx < 2 ? 920 : 2400,
        sources,
      });
    });

    // 3. Spine-tingling ascending golden arpeggio (C5 -> E5 -> G5 -> B5 -> C6 -> D6 -> E6 -> G6 -> C7)
    const goldenArp = [523.25, 659.25, 783.99, 987.77, 1046.5, 1174.66, 1318.51, 1567.98, 2093.0];
    goldenArp.forEach((f, idx) => {
      const t = now + 0.06 + idx * 0.065;
      this.playTone({
        dest,
        type: idx < 4 ? 'triangle' : 'sine',
        freq: f,
        startTime: t,
        duration: 0.75 + idx * 0.06,
        peakGain: idx >= 7 ? 0.21 : 0.17,
        attack: 0.005,
        filterFreq: idx < 4 ? 3800 : undefined,
        sources,
      });
    });

    // 4. Sparkling high golden bell cascade tail
    const sparkleBells = [1567.98, 1975.53, 2349.32, 2637.02, 3135.96, 2093.0];
    sparkleBells.forEach((f, idx) => {
      this.playTone({
        dest,
        type: 'sine',
        freq: f,
        startTime: now + 0.72 + idx * 0.11,
        duration: 0.62,
        peakGain: 0.095 - idx * 0.006,
        attack: 0.006,
        sources,
      });
    });
  }

  /**
   * Beat 4 (7.8s): Tactile crisp low-thump + crystal lock-in as the booster pack lands on stage.
   */
  playPackLanding(): void {
    if (this.settings.seMuted || this.settings.seVolume <= 0) return;
    this.lastSeTimestampMs = Date.now();
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dest = this.ensurePackIntroBus(ctx);
    if (!dest) return;

    const now = ctx.currentTime + 0.005;
    const sources = this.activePackIntroSources;

    // Tactile low-end stage impact thump
    this.playKick(dest, now, 0.44, sources);
    this.playTone({
      dest,
      type: 'sine',
      freq: 132,
      endFreq: 44,
      startTime: now,
      duration: 0.18,
      peakGain: 0.3,
      attack: 0.002,
      sources,
    });
    // Crisp metallic/foil settle snap
    this.playFilteredNoise(dest, now + 0.008, 0.085, 0.15, 'bandpass', 2900, 1.3, sources);
    // Clean crystalline lock-in chime (D6 -> A6)
    this.playTone({
      dest,
      type: 'triangle',
      freq: 1174.66,
      startTime: now + 0.03,
      duration: 0.2,
      peakGain: 0.16,
      attack: 0.003,
      filterFreq: 3600,
      sources,
    });
    this.playTone({
      dest,
      type: 'sine',
      freq: 1760.0,
      startTime: now + 0.075,
      duration: 0.32,
      peakGain: 0.18,
      attack: 0.003,
      sources,
    });
  }
}

export const soundEngine = new SoundEngine();
