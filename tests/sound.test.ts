import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BGM_AUDIO_FILES,
  BGM_TRACK_CREDITS,
  getBgmAudioUrl,
  getBgmTrackCredits,
} from '../src/assets/bgmTracks';
import { BGM_SCORES, SoundEngine, SoundEffect, soundEngine } from '../src/audio/sound';
import { createPvpServer, getMimeType, MIME_TYPES } from '../server/index';

// =========================================================================
// Lightweight Mock Web Audio API for testing master chain, lookahead
// scheduling, cached noise buffer reuse, and rapid mode-switch cleanup
// =========================================================================
class MockAudioParam {
  value = 0;
  setValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  linearRampToValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  exponentialRampToValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  setTargetAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  cancelScheduledValues = vi.fn();
}

class MockAudioNode {
  connections: unknown[] = [];
  connect = vi.fn((dest: unknown) => {
    this.connections.push(dest);
    return dest;
  });
  disconnect = vi.fn();
}

class MockGainNode extends MockAudioNode {
  gain = new MockAudioParam();
}

class MockBiquadFilterNode extends MockAudioNode {
  type: BiquadFilterType = 'lowpass';
  frequency = new MockAudioParam();
  Q = new MockAudioParam();
}

class MockDelayNode extends MockAudioNode {
  delayTime = new MockAudioParam();
}

class MockDynamicsCompressorNode extends MockAudioNode {
  threshold = new MockAudioParam();
  knee = new MockAudioParam();
  ratio = new MockAudioParam();
  attack = new MockAudioParam();
  release = new MockAudioParam();
}

class MockOscillatorNode extends MockAudioNode {
  type: OscillatorType = 'sine';
  frequency = new MockAudioParam();
  onended: (() => void) | null = null;
  started = false;
  stopped = false;
  start = vi.fn(() => {
    this.started = true;
  });
  stop = vi.fn(() => {
    this.stopped = true;
  });
}

class MockAudioBuffer {
  readonly sampleRate: number;
  readonly length: number;
  readonly duration: number;
  readonly numberOfChannels: number;
  private channelData: Float32Array;

  constructor(channels: number, length: number, sampleRate: number) {
    this.numberOfChannels = channels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.channelData = new Float32Array(length);
  }

  getChannelData(): Float32Array {
    return this.channelData;
  }
}

class MockBufferSourceNode extends MockAudioNode {
  buffer: MockAudioBuffer | null = null;
  onended: (() => void) | null = null;
  started = false;
  stopped = false;
  start = vi.fn(() => {
    this.started = true;
  });
  stop = vi.fn(() => {
    this.stopped = true;
  });
}

class MockAudioContext {
  state: AudioContextState = 'running';
  currentTime = 1.0;
  sampleRate = 44100;
  destination = new MockAudioNode();

  gainNodes: MockGainNode[] = [];
  filters: MockBiquadFilterNode[] = [];
  delays: MockDelayNode[] = [];
  compressors: MockDynamicsCompressorNode[] = [];
  oscillators: MockOscillatorNode[] = [];
  bufferSources: MockBufferSourceNode[] = [];
  buffers: MockAudioBuffer[] = [];

  resume = vi.fn(async () => {
    this.state = 'running';
  });

  createGain = vi.fn(() => {
    const node = new MockGainNode();
    this.gainNodes.push(node);
    return node;
  });

  createBiquadFilter = vi.fn(() => {
    const node = new MockBiquadFilterNode();
    this.filters.push(node);
    return node;
  });

  createDelay = vi.fn(() => {
    const node = new MockDelayNode();
    this.delays.push(node);
    return node;
  });

  createDynamicsCompressor = vi.fn(() => {
    const node = new MockDynamicsCompressorNode();
    this.compressors.push(node);
    return node;
  });

  createOscillator = vi.fn(() => {
    const node = new MockOscillatorNode();
    this.oscillators.push(node);
    return node;
  });

  createBuffer = vi.fn((channels: number, length: number, sampleRate: number) => {
    const buf = new MockAudioBuffer(channels, length, sampleRate);
    this.buffers.push(buf);
    return buf;
  });

  createBufferSource = vi.fn(() => {
    const node = new MockBufferSourceNode();
    this.bufferSources.push(node);
    return node;
  });
}

describe('Rich Multi-Layer 3-Track BGM Compositions & Audio Engine', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('defines rich multi-section, multi-layer Pokémon-inspired scores for lobby, battle, and tower', () => {
    const lobby = BGM_SCORES.lobby;
    const battle = BGM_SCORES.battle;
    const tower = BGM_SCORES.tower;

    // Tempo ranges per musical spec
    expect(lobby.bpm).toBeGreaterThanOrEqual(112);
    expect(lobby.bpm).toBeLessThanOrEqual(118);
    expect(battle.bpm).toBeGreaterThanOrEqual(152);
    expect(battle.bpm).toBeLessThanOrEqual(158);
    expect(tower.bpm).toBeGreaterThanOrEqual(164);
    expect(tower.bpm).toBeLessThanOrEqual(170);

    // Rich 24+ bar arrangements with A -> B -> C climax structure
    expect(lobby.bars.length).toBeGreaterThanOrEqual(24);
    expect(battle.bars.length).toBeGreaterThanOrEqual(26);
    expect(tower.bars.length).toBeGreaterThanOrEqual(26);

    expect(lobby.sections).toEqual(['A', 'B', 'C']);
    expect(battle.sections).toEqual(['intro', 'A', 'B', 'C']);
    expect(tower.sections).toEqual(['intro', 'A', 'B', 'C']);

    // Layer density: >= 5 layers in Lobby, 6 layers in Battle & Tower
    expect(lobby.instrumentLayers.length).toBeGreaterThanOrEqual(5);
    expect(battle.instrumentLayers.length).toBeGreaterThanOrEqual(6);
    expect(tower.instrumentLayers.length).toBeGreaterThanOrEqual(6);

    // Every bar across all 3 tracks has complete 16-step rhythm/harmony/melody integrity
    for (const score of [lobby, battle, tower]) {
      expect(score.stepsPerBar).toBe(16);
      expect(score.totalSteps).toBe(score.bars.length * 16);
      expect(score.loopStartStep).toBe(score.introBars * 16);

      const presentSections = new Set(score.bars.map((b) => b.section));
      for (const sec of score.sections) {
        expect(presentSections.has(sec)).toBe(true);
      }

      let fillCount = 0;
      for (const bar of score.bars) {
        expect(bar.bass.length).toBe(16);
        expect(bar.arp.length).toBe(16);
        expect(bar.chords.length).toBeGreaterThan(0);
        expect(bar.lead.length).toBeGreaterThan(0);
        expect(bar.harmony.length).toBeGreaterThan(0);
        if (bar.drumPattern.includes('fill')) fillCount++;

        for (const m of [...bar.bass, ...bar.arp]) {
          if (m !== null) {
            expect(m).toBeGreaterThanOrEqual(24);
            expect(m).toBeLessThanOrEqual(108);
          }
        }
        for (const note of [...bar.lead, ...bar.harmony]) {
          expect(note.step).toBeGreaterThanOrEqual(0);
          expect(note.step).toBeLessThan(16);
          expect(note.dur).toBeGreaterThan(0);
          expect(note.midi).toBeGreaterThanOrEqual(36);
          expect(note.midi).toBeLessThanOrEqual(108);
        }
        for (const chord of bar.chords) {
          expect(chord.step).toBeGreaterThanOrEqual(0);
          expect(chord.step).toBeLessThan(16);
          expect(chord.midis.length).toBeGreaterThanOrEqual(3);
        }
      }
      // Every track has multiple section-transition drum fills
      expect(fillCount).toBeGreaterThanOrEqual(2);
    }

    // Battle & Tower feature crash cymbals at major section entrances
    expect(battle.bars.some((b) => b.crashOnDownbeat)).toBe(true);
    expect(tower.bars.some((b) => b.crashOnDownbeat)).toBe(true);

    // Tower features dramatic key lift to E minor in Section C and A7 pivot turnaround back to Dm
    const towerSectionC = tower.bars.filter((b) => b.section === 'C');
    expect(towerSectionC[0].chordName).toBe('Em');
    expect(towerSectionC[towerSectionC.length - 1].chordName).toBe('A7');
  });

  it('wires dedicated BGM master bus (warmth filter, dual-tap delay echo, glue compressor) and reuses cached noise buffer', () => {
    vi.useFakeTimers();
    let createdCtx: MockAudioContext | null = null;
    class StubAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }

    vi.stubGlobal('window', {
      AudioContext: StubAudioContext,
      addEventListener: vi.fn(),
      localStorage: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
      },
    });

    const engine = new SoundEngine();
    expect(engine.getTrackScore('lobby').id).toBe('lobby');
    expect(Object.keys(engine.getAllTrackScores())).toEqual(['lobby', 'battle', 'tower']);

    engine.startLobbyBgm();
    expect(createdCtx).not.toBeNull();
    const ctx = createdCtx!;

    // Verify BGM master bus components exist
    expect(ctx.createDynamicsCompressor).toHaveBeenCalledTimes(1);
    expect(ctx.createDelay).toHaveBeenCalledTimes(2);
    expect(ctx.filters.some((f) => f.type === 'lowpass' && f.frequency.value >= 6000)).toBe(true);
    expect(ctx.oscillators.length).toBeGreaterThan(8);

    // Advance virtual audio time across multiple bars so percussion fires many times
    for (let i = 0; i < 12; i++) {
      ctx.currentTime += 0.16;
      vi.advanceTimersByTime(45);
    }

    // Cached white-noise buffer allocated only ONCE despite dozens of noise percussion triggers
    expect(ctx.createBuffer).toHaveBeenCalledTimes(1);
    expect(ctx.bufferSources.length).toBeGreaterThan(5);

    engine.stopLobbyBgm();
    vi.advanceTimersByTime(100);
  });

  it('switches cleanly across lobby -> battle -> tower -> lobby without overlap, leaks, or errors', () => {
    vi.useFakeTimers();
    let createdCtx: MockAudioContext | null = null;
    class StubAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }

    vi.stubGlobal('window', {
      AudioContext: StubAudioContext,
      addEventListener: vi.fn(),
      localStorage: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
      },
    });

    const engine = new SoundEngine();

    // Rapidly switch across all 3 tracks & advance scheduling on each
    const sequence: Array<'lobby' | 'battle' | 'tower' | 'lobby'> = [
      'lobby',
      'battle',
      'tower',
      'lobby',
    ];

    for (const mode of sequence) {
      engine.setBgmMode(mode);
      expect(engine.getCurrentBgmTrack()).toBe(mode);
      const ctx = createdCtx!;
      ctx.currentTime += 0.18;
      vi.advanceTimersByTime(80);
    }

    const ctx = createdCtx!;
    // Previous track session buses were faded & disconnected cleanly
    const disconnectedGains = ctx.gainNodes.filter((g) => g.disconnect.mock.calls.length > 0);
    expect(disconnectedGains.length).toBeGreaterThanOrEqual(3);

    // Muting stops active playback cleanly and unmuting resumes
    engine.setBgmMuted(true);
    expect(engine.getSettings().bgmMuted).toBe(true);
    vi.advanceTimersByTime(80);

    const oscCountWhileMuted = ctx.oscillators.length;
    ctx.currentTime += 0.3;
    vi.advanceTimersByTime(120);
    expect(ctx.oscillators.length).toBe(oscCountWhileMuted);

    engine.setBgmMuted(false);
    expect(engine.getSettings().bgmMuted).toBe(false);
    ctx.currentTime += 0.2;
    vi.advanceTimersByTime(80);
    expect(ctx.oscillators.length).toBeGreaterThan(oscCountWhileMuted);

    // All sound effects execute cleanly with mocked AudioContext
    const sampleSes: SoundEffect[] = [
      'uiClick',
      'uiTab',
      'uiCancel',
      'cardDraw',
      'energyGain',
      'soulCharge',
      'playUnit',
      'playOverflow',
      'attack',
      'destroy',
      'damage',
      'heal',
      'turnChangeMine',
      'turnChangeOpp',
      'packTear',
      'packFlipC',
      'packFlipR',
      'packFlipSR',
      'packFlipUR',
      'packUpgrade',
      'victory',
      'defeat',
    ];
    for (const se of sampleSes) {
      expect(() => engine.playSe(se)).not.toThrow();
    }

    // Dedicated tactile DCG battle SFX methods execute cleanly and scale heavy damage hits
    const oscBeforeLight = ctx.oscillators.length;
    engine.playLifeDamage(2);
    const lightHitOscs = ctx.oscillators.length - oscBeforeLight;
    const oscBeforeHeavy = ctx.oscillators.length;
    engine.playLifeDamage(8);
    const heavyHitOscs = ctx.oscillators.length - oscBeforeHeavy;
    expect(lightHitOscs).toBeGreaterThan(0);
    expect(heavyHitOscs).toBeGreaterThan(lightHitOscs);

    expect(() => engine.playCardDraw(1)).not.toThrow();
    expect(() => engine.playCardDraw(3)).not.toThrow();
    expect(() => engine.playEnergyGain(1)).not.toThrow();
    expect(() => engine.playEnergyGain(2)).not.toThrow();
    expect(() => engine.playSoulCharge()).not.toThrow();
    expect(() => engine.playLifeHeal()).not.toThrow();
    expect(() => engine.playAttackClash()).not.toThrow();
    expect(() => engine.playUnitDestroy()).not.toThrow();

    // Cinematic pack summoning intro soundscape methods synthesize cleanly & scale richness by tier
    const oscBeforeSwell = ctx.oscillators.length;
    engine.playPackIntroSwell();
    expect(ctx.oscillators.length - oscBeforeSwell).toBeGreaterThan(6);

    const oscBeforeBlueCharge = ctx.oscillators.length;
    engine.playPackIntroCharge('blue');
    const blueChargeOscs = ctx.oscillators.length - oscBeforeBlueCharge;

    const oscBeforePurpleCharge = ctx.oscillators.length;
    engine.playPackIntroCharge('purple');
    const purpleChargeOscs = ctx.oscillators.length - oscBeforePurpleCharge;

    const oscBeforeGoldCharge = ctx.oscillators.length;
    engine.playPackIntroCharge('gold');
    const goldChargeOscs = ctx.oscillators.length - oscBeforeGoldCharge;

    expect(blueChargeOscs).toBeGreaterThan(0);
    expect(purpleChargeOscs).toBeGreaterThan(blueChargeOscs);
    expect(goldChargeOscs).toBeGreaterThan(purpleChargeOscs);

    const oscBeforeUrFanfare = ctx.oscillators.length;
    engine.playPackIntroUrFanfare();
    expect(ctx.oscillators.length - oscBeforeUrFanfare).toBeGreaterThan(12);

    const oscBeforeLanding = ctx.oscillators.length;
    engine.playPackLanding();
    expect(ctx.oscillators.length - oscBeforeLanding).toBeGreaterThan(2);

    // Stopping intro audio cleanly stops active sources & disconnects intro bus without leaks
    expect(() => engine.stopPackIntroAudio()).not.toThrow();
    vi.advanceTimersByTime(80);

    // Respects SE mute cleanly
    engine.setSeMuted(true);
    const oscWhileSeMuted = ctx.oscillators.length;
    engine.playCardDraw(2);
    engine.playEnergyGain(2);
    engine.playSoulCharge();
    engine.playLifeDamage(7);
    engine.playLifeHeal();
    engine.playAttackClash();
    engine.playUnitDestroy();
    engine.playPackIntroSwell();
    engine.playPackIntroCharge('blue');
    engine.playPackIntroCharge('purple');
    engine.playPackIntroCharge('gold');
    engine.playPackIntroUrFanfare();
    engine.playPackLanding();
    expect(ctx.oscillators.length).toBe(oscWhileSeMuted);
    engine.setSeMuted(false);

    // Still only 1 cached noise buffer across all BGM + SE playback!
    expect(ctx.createBuffer).toHaveBeenCalledTimes(1);

    engine.setBgmMode('none');
    vi.advanceTimersByTime(100);
  });

  it('remains 100% SSR/Node-safe on singleton soundEngine with priority switching intact', () => {
    soundEngine.setBgmMode('none');
    expect(soundEngine.getCurrentBgmTrack()).toBe('none');
    soundEngine.startLobbyBgm();
    expect(soundEngine.getCurrentBgmTrack()).toBe('lobby');
    soundEngine.startBattleBgm('battle');
    expect(soundEngine.getCurrentBgmTrack()).toBe('battle');
    soundEngine.startBattleBgm('tower');
    expect(soundEngine.getCurrentBgmTrack()).toBe('tower');
    soundEngine.stopBattleBgm();
    expect(soundEngine.getCurrentBgmTrack()).toBe('lobby');
    soundEngine.stopLobbyBgm();
    expect(soundEngine.getCurrentBgmTrack()).toBe('none');

    // All dedicated DCG battle SFX methods are 100% Node/SSR-safe
    expect(() => soundEngine.playCardDraw()).not.toThrow();
    expect(() => soundEngine.playCardDraw(2)).not.toThrow();
    expect(() => soundEngine.playEnergyGain()).not.toThrow();
    expect(() => soundEngine.playEnergyGain(3)).not.toThrow();
    expect(() => soundEngine.playSoulCharge()).not.toThrow();
    expect(() => soundEngine.playLifeDamage(3)).not.toThrow();
    expect(() => soundEngine.playLifeDamage(8)).not.toThrow();
    expect(() => soundEngine.playLifeHeal()).not.toThrow();
    expect(() => soundEngine.playAttackClash()).not.toThrow();
    expect(() => soundEngine.playUnitDestroy()).not.toThrow();

    // All 4 cinematic pack intro SFX methods + cleanup are 100% Node/SSR-safe
    expect(() => soundEngine.playPackIntroSwell()).not.toThrow();
    expect(() => soundEngine.playPackIntroCharge('blue')).not.toThrow();
    expect(() => soundEngine.playPackIntroCharge('purple')).not.toThrow();
    expect(() => soundEngine.playPackIntroCharge('gold')).not.toThrow();
    expect(() => soundEngine.playPackIntroUrFanfare()).not.toThrow();
    expect(() => soundEngine.playPackLanding()).not.toThrow();
    expect(() => soundEngine.stopPackIntroAudio()).not.toThrow();
  });
});

// =========================================================================
// Lightweight Mock HTMLAudioElement for Studio BGM Audio File Engine Tests
// =========================================================================
class MockHtmlAudio {
  src: string;
  loop = false;
  preload = '';
  volume = 1;
  currentTime = 0;
  paused = true;
  onerror: ((ev?: unknown) => void) | null = null;
  private listeners = new Map<string, Set<() => void>>();

  playImpl: () => Promise<void> = () => Promise.resolve();

  play = vi.fn(() => {
    this.paused = false;
    return this.playImpl();
  });

  pause = vi.fn(() => {
    this.paused = true;
  });

  addEventListener = vi.fn((type: string, fn: () => void) => {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  });

  removeEventListener = vi.fn((type: string, fn: () => void) => {
    this.listeners.get(type)?.delete(fn);
  });

  constructor(src = '') {
    this.src = src;
  }

  emit(type: string): void {
    const handlers = this.listeners.get(type);
    if (handlers) {
      for (const fn of Array.from(handlers)) {
        fn();
      }
    }
    if (type === 'error' && this.onerror) {
      this.onerror();
    }
  }
}

describe('Studio Audio File BGM Engine, Fallback & Server MIME Support', () => {
  afterEach(() => {
    soundEngine.setBgmMode('none');
    soundEngine.setBgmAudioFilesForTest(null);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('resolves getBgmAudioUrl with registered home/battle/tower MP3s, physical MP3 files, credits registry, and custom maps', () => {
    // All 3 BGM modes (lobby, battle, tower) are wired to real studio MP3 files
    expect(BGM_AUDIO_FILES).toEqual({
      lobby: '/audio/home.mp3',
      battle: '/audio/battle.mp3',
      tower: '/audio/tower.mp3',
    });
    expect(getBgmAudioUrl('lobby')).toBe('/audio/home.mp3');
    expect(getBgmAudioUrl('battle')).toBe('/audio/battle.mp3');
    expect(getBgmAudioUrl('tower')).toBe('/audio/tower.mp3');

    // Physical MP3 files exist in public/audio/ and are non-empty
    for (const filename of ['home.mp3', 'battle.mp3', 'tower.mp3']) {
      const mp3Path = path.resolve(__dirname, '../public/audio', filename);
      expect(fs.existsSync(mp3Path), `${filename} should exist`).toBe(true);
      expect(fs.statSync(mp3Path).size, `${filename} should be non-empty`).toBeGreaterThan(100_000);
    }

    // Credits registry tracks all 3 BGM attributions cleanly
    expect(BGM_TRACK_CREDITS.lobby).toBe('Music by AtlasAudio (Pixabay License)');
    expect(BGM_TRACK_CREDITS.battle).toBe('Music by Nunusev (Pixabay License)');
    expect(BGM_TRACK_CREDITS.tower).toBe('Music by NastelBom (Pixabay License)');
    const credits = getBgmTrackCredits();
    expect(credits).toEqual([
      {
        mode: 'lobby',
        trackLabel: 'ホーム（ロビー）BGM',
        credit: 'Music by AtlasAudio (Pixabay License)',
      },
      {
        mode: 'battle',
        trackLabel: '通常バトルBGM',
        credit: 'Music by Nunusev (Pixabay License)',
      },
      {
        mode: 'tower',
        trackLabel: '螺旋の塔BGM',
        credit: 'Music by NastelBom (Pixabay License)',
      },
    ]);
    expect(getBgmTrackCredits({ lobby: '  ', battle: 'Battle Composer' })).toEqual([
      {
        mode: 'battle',
        trackLabel: '通常バトルBGM',
        credit: 'Battle Composer',
      },
    ]);

    const customMap = {
      lobby: '  /audio/home.mp3  ',
      battle: '/audio/battle.ogg',
      tower: '   ',
    };
    expect(getBgmAudioUrl('lobby', customMap)).toBe('/audio/home.mp3');
    expect(getBgmAudioUrl('battle', customMap)).toBe('/audio/battle.ogg');
    expect(getBgmAudioUrl('tower', customMap)).toBeNull();
  });

  it('plays registered HTMLAudio files with loop, smooth fade-in, and instant volume/mute sync', () => {
    vi.useFakeTimers();
    const createdAudios: MockHtmlAudio[] = [];
    let createdCtx: MockAudioContext | null = null;

    class StubAudio extends MockHtmlAudio {
      constructor(src?: string) {
        super(src);
        createdAudios.push(this);
      }
    }

    class StubAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }

    vi.stubGlobal('Audio', StubAudio);
    vi.stubGlobal('window', {
      Audio: StubAudio,
      AudioContext: StubAudioContext,
      addEventListener: vi.fn(),
      localStorage: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
      },
    });

    const engine = new SoundEngine({
      bgmAudioFiles: {
        lobby: '/audio/home.mp3',
        battle: '/audio/battle.mp3',
      },
    });

    engine.startBgm('lobby');
    expect(createdAudios.length).toBe(1);
    const lobbyAudio = createdAudios[0];
    expect(lobbyAudio.src).toBe('/audio/home.mp3');
    expect(lobbyAudio.loop).toBe(true);
    expect(lobbyAudio.preload).toBe('auto');
    expect(lobbyAudio.play).toHaveBeenCalledTimes(1);
    expect(engine.getActiveAudioFileUrl()).toBe('/audio/home.mp3');
    // Procedural Web Audio should NOT have been started for a file-backed track
    expect(createdCtx).toBeNull();

    // Smooth fade-in: starts at 0, increases mid-fade, settles at bgmVolume (0.75)
    expect(lobbyAudio.volume).toBe(0);
    vi.advanceTimersByTime(175);
    expect(lobbyAudio.volume).toBeGreaterThan(0.1);
    expect(lobbyAudio.volume).toBeLessThan(0.75);

    vi.advanceTimersByTime(225);
    expect(lobbyAudio.volume).toBeCloseTo(0.75, 4);

    // Instant sync when SettingsModal slider changes volume
    engine.setBgmVolume(0.4);
    expect(lobbyAudio.volume).toBeCloseTo(0.4, 4);

    engine.applySettings({ bgmVolume: 0.25 });
    expect(lobbyAudio.volume).toBeCloseTo(0.25, 4);

    // Instant mute silences & pauses immediately
    engine.setBgmMuted(true);
    expect(lobbyAudio.volume).toBe(0);
    expect(lobbyAudio.pause).toHaveBeenCalled();
    expect(engine.getActiveAudioFileUrl()).toBeNull();

    // Unmute restarts cleanly and fades in to current bgmVolume (0.25)
    engine.setBgmMuted(false);
    expect(createdAudios.length).toBe(2);
    const resumedAudio = createdAudios[1];
    expect(resumedAudio.src).toBe('/audio/home.mp3');
    expect(resumedAudio.loop).toBe(true);
    vi.advanceTimersByTime(400);
    expect(resumedAudio.volume).toBeCloseTo(0.25, 4);

    engine.stopBgm();
    vi.advanceTimersByTime(300);
    expect(resumedAudio.pause).toHaveBeenCalled();
    expect(resumedAudio.volume).toBe(0);
  });

  it('switches cleanly between file tracks and procedural tracks without overlap or leaks', () => {
    vi.useFakeTimers();
    const createdAudios: MockHtmlAudio[] = [];
    let createdCtx: MockAudioContext | null = null;

    class StubAudio extends MockHtmlAudio {
      constructor(src?: string) {
        super(src);
        createdAudios.push(this);
      }
    }

    class StubAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }

    vi.stubGlobal('Audio', StubAudio);
    vi.stubGlobal('window', {
      Audio: StubAudio,
      AudioContext: StubAudioContext,
      addEventListener: vi.fn(),
      localStorage: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
      },
    });

    const engine = new SoundEngine();
    engine.setBgmAudioFilesForTest({
      lobby: '/audio/home.mp3',
      battle: '/audio/battle.mp3',
      // tower intentionally unregistered -> uses procedural Web Audio BGM
    });

    // 1. Start lobby (file)
    engine.setBgmMode('lobby');
    vi.advanceTimersByTime(400);
    const lobbyAudio = createdAudios[0];
    expect(lobbyAudio.volume).toBeCloseTo(0.75, 4);

    // 2. Switch to battle (file) -> lobby fades out & stops cleanly, battle fades in
    engine.setBgmMode('battle');
    expect(createdAudios.length).toBe(2);
    const battleAudio = createdAudios[1];
    expect(battleAudio.src).toBe('/audio/battle.mp3');

    vi.advanceTimersByTime(400);
    expect(lobbyAudio.pause).toHaveBeenCalled();
    expect(lobbyAudio.volume).toBe(0);
    expect(lobbyAudio.currentTime).toBe(0);
    expect(battleAudio.volume).toBeCloseTo(0.75, 4);

    // 3. Switch to tower (unregistered -> procedural Web Audio)
    engine.setBgmMode('tower');
    vi.advanceTimersByTime(300);
    expect(battleAudio.pause).toHaveBeenCalled();
    expect(battleAudio.volume).toBe(0);
    expect(engine.getActiveAudioFileUrl()).toBeNull();
    expect(createdCtx).not.toBeNull();
    expect(createdCtx!.oscillators.length).toBeGreaterThan(4);

    // 4. Switch back to lobby (file) -> procedural stops, new lobby file plays
    const oscBeforeReturn = createdCtx!.oscillators.length;
    engine.setBgmMode('lobby');
    expect(createdAudios.length).toBe(3);
    createdCtx!.currentTime += 0.3;
    vi.advanceTimersByTime(400);
    expect(createdCtx!.oscillators.length).toBe(oscBeforeReturn);
    expect(createdAudios[2].volume).toBeCloseTo(0.75, 4);

    engine.stopBgm();
    vi.advanceTimersByTime(300);
  });

  it('handles browser autoplay rejection gracefully and retries on next user gesture', async () => {
    vi.useFakeTimers();
    const createdAudios: MockHtmlAudio[] = [];
    const windowListeners = new Map<string, Array<() => void>>();
    let allowAutoplay = false;

    class StubAudio extends MockHtmlAudio {
      constructor(src?: string) {
        super(src);
        this.playImpl = () =>
          allowAutoplay
            ? Promise.resolve()
            : Promise.reject(Object.assign(new Error('Autoplay blocked'), { name: 'NotAllowedError' }));
        createdAudios.push(this);
      }
    }

    vi.stubGlobal('Audio', StubAudio);
    vi.stubGlobal('window', {
      Audio: StubAudio,
      addEventListener: vi.fn((ev: string, fn: () => void) => {
        const list = windowListeners.get(ev) ?? [];
        list.push(fn);
        windowListeners.set(ev, list);
      }),
      localStorage: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
      },
    });

    const engine = new SoundEngine({
      bgmAudioFiles: { lobby: '/audio/home.mp3' },
    });

    engine.startLobbyBgm();
    expect(createdAudios.length).toBe(1);
    const audio = createdAudios[0];
    expect(audio.play).toHaveBeenCalledTimes(1);

    // Flush the rejected play() promise microtask -> no unhandled rejection, stays silent & armed
    await Promise.resolve();
    await Promise.resolve();
    vi.advanceTimersByTime(200);
    expect(audio.volume).toBe(0);

    // First user gesture unlocks autoplay and retries play() cleanly
    allowAutoplay = true;
    const pointerHandlers = windowListeners.get('pointerdown') ?? [];
    expect(pointerHandlers.length).toBeGreaterThan(0);
    pointerHandlers.forEach((fn) => fn());

    await Promise.resolve();
    expect(audio.play).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(400);
    expect(audio.volume).toBeCloseTo(0.75, 4);

    engine.stopBgm();
    vi.advanceTimersByTime(300);
  });

  it('falls back gracefully to procedural Web Audio BGM when an audio file emits a load error', () => {
    vi.useFakeTimers();
    const createdAudios: MockHtmlAudio[] = [];
    let createdCtx: MockAudioContext | null = null;

    class StubAudio extends MockHtmlAudio {
      constructor(src?: string) {
        super(src);
        createdAudios.push(this);
      }
    }

    class StubAudioContext extends MockAudioContext {
      constructor() {
        super();
        createdCtx = this;
      }
    }

    vi.stubGlobal('Audio', StubAudio);
    vi.stubGlobal('window', {
      Audio: StubAudio,
      AudioContext: StubAudioContext,
      addEventListener: vi.fn(),
      localStorage: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
      },
    });

    const engine = new SoundEngine({
      bgmAudioFiles: { battle: '/audio/missing-battle.mp3' },
    });

    engine.startBgm('battle');
    expect(createdAudios.length).toBe(1);
    expect(createdCtx).toBeNull();

    // Simulate 404 / decode failure on the HTMLAudioElement
    createdAudios[0].emit('error');
    expect(createdAudios[0].pause).toHaveBeenCalled();
    expect(engine.getActiveAudioFileUrl()).toBeNull();

    // Procedural Web Audio BGM automatically takes over for 'battle'
    expect(createdCtx).not.toBeNull();
    expect(createdCtx!.oscillators.length).toBeGreaterThan(6);

    // Subsequent syncs do not retry the broken URL infinitely
    engine.unlockAudio();
    expect(createdAudios.length).toBe(1);

    engine.stopBgm();
    vi.advanceTimersByTime(100);
  });

  it('remains 100% SSR/Node-safe when Audio and window are undefined even with registered BGM files', () => {
    const engine = new SoundEngine({
      bgmAudioFiles: {
        lobby: '/audio/home.mp3',
        battle: '/audio/battle.mp3',
        tower: '/audio/tower.mp3',
      },
    });

    expect(() => engine.startBgm('lobby')).not.toThrow();
    expect(engine.getCurrentBgmTrack()).toBe('lobby');
    expect(engine.getActiveAudioFileUrl()).toBeNull();
    expect(() => engine.setBgmVolume(0.5)).not.toThrow();
    expect(() => engine.setBgmMuted(true)).not.toThrow();
    expect(() => engine.setBgmMuted(false)).not.toThrow();
    expect(() => engine.setBgmMode('battle')).not.toThrow();
    expect(() => engine.setBgmMode('tower')).not.toThrow();
    expect(() => engine.unlockAudio()).not.toThrow();
    expect(() => engine.stopBgm()).not.toThrow();
    expect(engine.getCurrentBgmTrack()).toBe('none');
  });

  it('maps audio MIME types and serves static audio files with Accept-Ranges and 206 byte ranges', async () => {
    expect(MIME_TYPES['.mp3']).toBe('audio/mpeg');
    expect(MIME_TYPES['.ogg']).toBe('audio/ogg');
    expect(MIME_TYPES['.wav']).toBe('audio/wav');
    expect(MIME_TYPES['.m4a']).toBe('audio/mp4');
    expect(getMimeType('/audio/home.mp3')).toBe('audio/mpeg');
    expect(getMimeType('/audio/battle.ogg')).toBe('audio/ogg');
    expect(getMimeType('/audio/tower.wav')).toBe('audio/wav');
    expect(getMimeType('/audio/extra.m4a')).toBe('audio/mp4');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-energy-audio-test-'));
    const audioDir = path.join(tmpDir, 'audio');
    fs.mkdirSync(audioDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'index.html'), '<!doctype html><html></html>');
    const mp3Bytes = Buffer.from('ID3FAKE_MP3_STREAM_DATA_1234567890');
    fs.writeFileSync(path.join(audioDir, 'home.mp3'), mp3Bytes);

    const srv = createPvpServer({
      port: 0,
      serveStatic: true,
      staticDir: tmpDir,
      heartbeatIntervalMs: 0,
    });

    try {
      const port = await srv.start();
      const base = `http://127.0.0.1:${port}`;

      // Full static MP3 response
      const fullRes = await fetch(`${base}/audio/home.mp3`);
      expect(fullRes.status).toBe(200);
      expect(fullRes.headers.get('content-type')).toBe('audio/mpeg');
      expect(fullRes.headers.get('accept-ranges')).toBe('bytes');
      const fullBuf = Buffer.from(await fullRes.arrayBuffer());
      expect(fullBuf.equals(mp3Bytes)).toBe(true);

      // HTTP Range streaming (206 Partial Content)
      const rangeRes = await fetch(`${base}/audio/home.mp3`, {
        headers: { Range: 'bytes=0-9' },
      });
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers.get('content-type')).toBe('audio/mpeg');
      expect(rangeRes.headers.get('accept-ranges')).toBe('bytes');
      expect(rangeRes.headers.get('content-range')).toBe(`bytes 0-9/${mp3Bytes.length}`);
      const rangeBuf = Buffer.from(await rangeRes.arrayBuffer());
      expect(rangeBuf.equals(mp3Bytes.subarray(0, 10))).toBe(true);

      // Missing audio file returns 404 instead of SPA index.html
      const missingRes = await fetch(`${base}/audio/not-found.mp3`);
      expect(missingRes.status).toBe(404);
    } finally {
      await srv.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
