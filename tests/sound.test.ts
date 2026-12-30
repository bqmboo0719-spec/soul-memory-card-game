import { afterEach, describe, expect, it, vi } from 'vitest';
import { BGM_SCORES, SoundEngine, SoundEffect, soundEngine } from '../src/audio/sound';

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
