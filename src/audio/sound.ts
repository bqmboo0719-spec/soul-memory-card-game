export type SoundEffect =
  | 'select'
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
  | 'victory'
  | 'defeat';

export interface AudioSettings {
  bgmMuted: boolean;
  seMuted: boolean;
}

const AUDIO_STORAGE_KEY = 'soul_memory_audio_prefs_v1';

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function loadAudioSettings(): AudioSettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { bgmMuted: false, seMuted: false };
    }
    const raw = window.localStorage.getItem(AUDIO_STORAGE_KEY);
    if (!raw) return { bgmMuted: false, seMuted: false };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      bgmMuted: Boolean(parsed.bgmMuted),
      seMuted: Boolean(parsed.seMuted),
    };
  } catch {
    return { bgmMuted: false, seMuted: false };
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

// 32-step (8-bar, 16th/8th feel at 124 BPM) TCG Battle Loop in D minor -> Bb -> C -> Dm / F -> C -> Gm -> A7
const BGM_BASS_NOTES: Array<number | null> = [
  50, null, 50, null, 50, null, 57, null, // Dm
  46, null, 46, null, 46, null, 53, null, // Bb
  48, null, 48, null, 48, null, 55, null, // C
  50, null, 50, 53, 55, null, 57, null, // Dm walk
  53, null, 53, null, 53, null, 57, null, // F
  48, null, 48, null, 48, null, 55, null, // C
  43, null, 43, null, 46, null, 50, null, // Gm
  45, null, 45, null, 49, null, 52, null, // A7
];

const BGM_ARP_NOTES: Array<number | null> = [
  62, 65, 69, 74, 69, 65, 62, 69,
  58, 62, 65, 70, 65, 62, 58, 65,
  60, 64, 67, 72, 67, 64, 60, 67,
  62, 65, 69, 74, 72, 69, 65, 69,
  65, 69, 72, 77, 72, 69, 65, 72,
  60, 64, 67, 72, 67, 64, 60, 67,
  55, 58, 62, 67, 62, 58, 62, 67,
  57, 61, 64, 69, 64, 61, 64, 69,
];

const BGM_LEAD_NOTES: Array<number | null> = [
  74, null, null, 72, 74, null, 77, null,
  74, null, 70, null, 69, null, 65, null,
  67, null, null, 69, 72, null, 76, null,
  74, null, null, null, null, null, 72, null,
  77, null, null, 76, 77, null, 81, null,
  79, null, 76, null, 72, null, 74, null,
  70, null, 69, null, 67, null, 70, null,
  69, null, null, 73, 76, null, null, null,
];

class SoundEngine {
  private ctx: AudioContext | null = null;
  private bgmGain: GainNode | null = null;
  private seGain: GainNode | null = null;
  private settings: AudioSettings = loadAudioSettings();
  private listeners = new Set<(settings: AudioSettings) => void>();

  private bgmWanted = false;
  private bgmTimer: ReturnType<typeof setInterval> | null = null;
  private bgmStep = 0;
  private nextStepTime = 0;
  private unlockBound = false;

  constructor() {
    this.bindUserGestureUnlock();
  }

  private bindUserGestureUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const unlock = () => {
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        ctx.resume().then(() => {
          if (this.bgmWanted && !this.settings.bgmMuted && this.bgmTimer === null) {
            this.startBgmScheduler();
          }
        }).catch(() => {
          // ignore autoplay rejections
        });
      } else if (this.bgmWanted && !this.settings.bgmMuted && this.bgmTimer === null) {
        this.startBgmScheduler();
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  private ensureContext(): AudioContext | null {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    if (!this.ctx) {
      try {
        const ctx = new Ctor();
        const bgmGain = ctx.createGain();
        bgmGain.gain.value = this.settings.bgmMuted ? 0 : 0.22;
        bgmGain.connect(ctx.destination);

        const seGain = ctx.createGain();
        seGain.gain.value = this.settings.seMuted ? 0 : 0.34;
        seGain.connect(ctx.destination);

        this.ctx = ctx;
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

  getSettings(): AudioSettings {
    return { ...this.settings };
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

  toggleBgmMute(): AudioSettings {
    this.settings = { ...this.settings, bgmMuted: !this.settings.bgmMuted };
    saveAudioSettings(this.settings);
    if (this.bgmGain && this.ctx) {
      this.bgmGain.gain.setTargetAtTime(
        this.settings.bgmMuted ? 0 : 0.22,
        this.ctx.currentTime,
        0.04
      );
    }
    if (this.settings.bgmMuted) {
      this.stopBgmScheduler();
    } else if (this.bgmWanted) {
      this.ensureContext();
      this.startBgmScheduler();
    }
    this.emitSettings();
    return this.getSettings();
  }

  toggleSeMute(): AudioSettings {
    this.settings = { ...this.settings, seMuted: !this.settings.seMuted };
    saveAudioSettings(this.settings);
    if (this.seGain && this.ctx) {
      this.seGain.gain.setTargetAtTime(
        this.settings.seMuted ? 0 : 0.34,
        this.ctx.currentTime,
        0.02
      );
    }
    if (!this.settings.seMuted) {
      this.playSe('select');
    }
    this.emitSettings();
    return this.getSettings();
  }

  startBattleBgm(): void {
    this.bgmWanted = true;
    if (this.settings.bgmMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'running' && this.bgmTimer === null) {
      this.startBgmScheduler();
    }
  }

  stopBattleBgm(): void {
    this.bgmWanted = false;
    this.stopBgmScheduler();
  }

  private startBgmScheduler(): void {
    if (this.bgmTimer !== null || !this.ctx || !this.bgmGain) return;
    this.bgmStep = 0;
    this.nextStepTime = this.ctx.currentTime + 0.08;
    const stepDuration = 60 / 124 / 2; // 8th-note steps at 124 BPM (~0.242s)

    const scheduleAhead = () => {
      if (!this.ctx || !this.bgmGain || this.settings.bgmMuted || !this.bgmWanted) return;
      if (this.ctx.state !== 'running') return;

      while (this.nextStepTime < this.ctx.currentTime + 0.22) {
        this.scheduleBgmStep(this.bgmStep, this.nextStepTime, stepDuration);
        this.nextStepTime += stepDuration;
        this.bgmStep = (this.bgmStep + 1) % BGM_BASS_NOTES.length;
      }
    };

    scheduleAhead();
    this.bgmTimer = setInterval(scheduleAhead, 80);
  }

  private stopBgmScheduler(): void {
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  private scheduleBgmStep(step: number, time: number, dur: number): void {
    if (!this.ctx || !this.bgmGain) return;

    const bassMidi = BGM_BASS_NOTES[step];
    if (bassMidi !== null) {
      this.playTone({
        dest: this.bgmGain,
        type: 'triangle',
        freq: midiToFreq(bassMidi),
        startTime: time,
        duration: dur * 1.45,
        peakGain: 0.34,
        filterFreq: 520,
      });
    }

    const arpMidi = BGM_ARP_NOTES[step];
    if (arpMidi !== null) {
      this.playTone({
        dest: this.bgmGain,
        type: 'sine',
        freq: midiToFreq(arpMidi),
        startTime: time,
        duration: dur * 0.85,
        peakGain: 0.14,
      });
    }

    const leadMidi = BGM_LEAD_NOTES[step];
    if (leadMidi !== null) {
      this.playTone({
        dest: this.bgmGain,
        type: 'sawtooth',
        freq: midiToFreq(leadMidi),
        startTime: time,
        duration: dur * 1.6,
        peakGain: 0.11,
        filterFreq: 1450,
      });
    }

    // Gentle soft pulse kick on beat 1 & 5 of each bar
    if (step % 4 === 0) {
      this.playKick(this.bgmGain, time, 0.16);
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
    osc.start(opts.startTime);
    osc.stop(opts.startTime + opts.duration + 0.03);
  }

  private playKick(dest: AudioNode, time: number, peakGain: number): void {
    if (!this.ctx) return;
    this.playTone({
      dest,
      type: 'sine',
      freq: 125,
      endFreq: 42,
      startTime: time,
      duration: 0.12,
      peakGain,
      attack: 0.004,
    });
  }

  private playNoiseBurst(dest: AudioNode, time: number, duration: number, peakGain: number, filterFreq = 1200): void {
    if (!this.ctx) return;
    const sampleCount = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(time);
  }

  playSe(se: SoundEffect): void {
    if (this.settings.seMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.seGain) return;

    const now = ctx.currentTime + 0.005;
    const dest = this.seGain;

    switch (se) {
      case 'select': {
        this.playTone({ dest, type: 'triangle', freq: 660, endFreq: 880, startTime: now, duration: 0.07, peakGain: 0.25, attack: 0.005 });
        break;
      }
      case 'soulCharge': {
        const notes = [587.33, 739.99, 880, 1174.66];
        notes.forEach((f, idx) => {
          this.playTone({
            dest,
            type: 'sine',
            freq: f,
            startTime: now + idx * 0.055,
            duration: 0.22,
            peakGain: 0.24,
          });
        });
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
        this.playNoiseBurst(dest, now, 0.14, 0.35, 2200);
        this.playTone({ dest, type: 'sawtooth', freq: 420, endFreq: 110, startTime: now, duration: 0.16, peakGain: 0.32, filterFreq: 1600 });
        break;
      }
      case 'destroy': {
        this.playNoiseBurst(dest, now, 0.26, 0.4, 900);
        this.playTone({ dest, type: 'square', freq: 180, endFreq: 55, startTime: now, duration: 0.25, peakGain: 0.24, filterFreq: 650 });
        break;
      }
      case 'heal': {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          this.playTone({ dest, type: 'sine', freq: f, startTime: now + idx * 0.06, duration: 0.24, peakGain: 0.22 });
        });
        break;
      }
      case 'damage': {
        this.playKick(dest, now, 0.48);
        this.playTone({ dest, type: 'sawtooth', freq: 210, endFreq: 75, startTime: now, duration: 0.18, peakGain: 0.28, filterFreq: 850 });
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
}

export const soundEngine = new SoundEngine();
