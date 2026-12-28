export type SoundEffect =
  | 'select'
  | 'uiClick'
  | 'uiTab'
  | 'uiCancel'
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

export interface AudioSettings {
  bgmMuted: boolean;
  seMuted: boolean;
}

const AUDIO_STORAGE_KEY = 'soul_energy_audio_prefs_v1';
const LEGACY_AUDIO_STORAGE_KEY = 'soul_memory_audio_prefs_v1';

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
    let raw = window.localStorage.getItem(AUDIO_STORAGE_KEY);
    let migrated = false;
    if (!raw) {
      raw = window.localStorage.getItem(LEGACY_AUDIO_STORAGE_KEY);
      if (raw) migrated = true;
    }
    if (!raw) return { bgmMuted: false, seMuted: false };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    const settings: AudioSettings = {
      bgmMuted: Boolean(parsed.bgmMuted),
      seMuted: Boolean(parsed.seMuted),
    };
    if (migrated) {
      saveAudioSettings(settings);
    }
    return settings;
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

// =========================================================================
// 1. LOBBY / HOME BGM — Warm & Nostalgic Pokemon Town / Pokemon Center Style
//    4/4 time, 114 BPM, Key of G Major, 16 bars × 8 eighth-note steps = 128 steps
// =========================================================================
interface TownBar {
  bass: Array<number | null>; // 8 eighth-note steps
  arp: Array<number | null>; // 8 eighth-note steps
  lead: Array<{ step: number; midi: number; dur: number }>;
  bell?: Array<{ step: number; midi: number }>;
}

const LOBBY_TOWN_BPM = 114;
const LOBBY_STEPS_PER_BAR = 8;

const LOBBY_TOWN_BARS: TownBar[] = [
  // Bar 1: G (warm sunny opening phrase)
  {
    bass: [43, null, 50, null, 47, null, 50, null],
    arp: [55, 59, 62, 67, 62, 59, 62, 67],
    lead: [
      { step: 0, midi: 74, dur: 2 },
      { step: 2, midi: 79, dur: 2 },
      { step: 4, midi: 78, dur: 1 },
      { step: 5, midi: 79, dur: 1 },
      { step: 6, midi: 81, dur: 2 },
    ],
    bell: [
      { step: 0, midi: 79 },
      { step: 4, midi: 83 },
    ],
  },
  // Bar 2: D/F#
  {
    bass: [42, null, 50, null, 45, null, 50, null],
    arp: [54, 57, 62, 66, 62, 57, 62, 66],
    lead: [
      { step: 0, midi: 78, dur: 3 },
      { step: 3, midi: 74, dur: 1 },
      { step: 4, midi: 76, dur: 2 },
      { step: 6, midi: 74, dur: 2 },
    ],
    bell: [{ step: 0, midi: 86 }],
  },
  // Bar 3: Em7
  {
    bass: [40, null, 47, null, 43, null, 47, null],
    arp: [52, 55, 59, 62, 59, 55, 59, 64],
    lead: [
      { step: 0, midi: 71, dur: 2 },
      { step: 2, midi: 76, dur: 2 },
      { step: 4, midi: 74, dur: 1 },
      { step: 5, midi: 76, dur: 1 },
      { step: 6, midi: 79, dur: 2 },
    ],
    bell: [{ step: 0, midi: 76 }],
  },
  // Bar 4: Bm7
  {
    bass: [47, null, 54, null, 50, null, 47, null],
    arp: [54, 59, 62, 66, 62, 59, 57, 62],
    lead: [
      { step: 0, midi: 78, dur: 4 },
      { step: 4, midi: 74, dur: 2 },
      { step: 6, midi: 71, dur: 2 },
    ],
  },
  // Bar 5: C (nostalgic IV chord)
  {
    bass: [48, null, 55, null, 52, null, 55, null],
    arp: [55, 60, 64, 67, 64, 60, 64, 67],
    lead: [
      { step: 0, midi: 72, dur: 2 },
      { step: 2, midi: 76, dur: 2 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 76, dur: 2 },
    ],
    bell: [
      { step: 0, midi: 84 },
      { step: 4, midi: 79 },
    ],
  },
  // Bar 6: G/B
  {
    bass: [47, null, 55, null, 50, null, 47, null],
    arp: [55, 59, 62, 67, 62, 59, 62, 67],
    lead: [
      { step: 0, midi: 74, dur: 3 },
      { step: 3, midi: 71, dur: 1 },
      { step: 4, midi: 74, dur: 2 },
      { step: 6, midi: 79, dur: 2 },
    ],
  },
  // Bar 7: Am7
  {
    bass: [45, null, 52, null, 48, null, 52, null],
    arp: [57, 60, 64, 67, 64, 60, 64, 67],
    lead: [
      { step: 0, midi: 81, dur: 2 },
      { step: 2, midi: 79, dur: 2 },
      { step: 4, midi: 76, dur: 2 },
      { step: 6, midi: 79, dur: 2 },
    ],
    bell: [{ step: 0, midi: 81 }],
  },
  // Bar 8: D7 (cheerful cadence turnaround)
  {
    bass: [50, null, 45, null, 50, null, 54, null],
    arp: [57, 60, 62, 66, 69, 66, 62, 60],
    lead: [
      { step: 0, midi: 78, dur: 4 },
      { step: 4, midi: 74, dur: 2 },
      { step: 6, midi: 76, dur: 1 },
      { step: 7, midi: 78, dur: 1 },
    ],
  },
  // Bar 9: C (Section B — Pokemon Center breezy lift!)
  {
    bass: [48, null, 52, null, 55, null, 52, null],
    arp: [60, 64, 67, 72, 67, 64, 67, 72],
    lead: [
      { step: 0, midi: 79, dur: 2 },
      { step: 2, midi: 84, dur: 2 },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 79, dur: 2 },
    ],
    bell: [
      { step: 0, midi: 84 },
      { step: 2, midi: 88 },
    ],
  },
  // Bar 10: D
  {
    bass: [50, null, 54, null, 57, null, 54, null],
    arp: [57, 62, 66, 69, 66, 62, 66, 69],
    lead: [
      { step: 0, midi: 81, dur: 3 },
      { step: 3, midi: 78, dur: 1 },
      { step: 4, midi: 74, dur: 2 },
      { step: 6, midi: 78, dur: 2 },
    ],
    bell: [{ step: 0, midi: 86 }],
  },
  // Bar 11: Bm7
  {
    bass: [47, null, 50, null, 54, null, 50, null],
    arp: [59, 62, 66, 71, 66, 62, 66, 71],
    lead: [
      { step: 0, midi: 79, dur: 2 },
      { step: 2, midi: 78, dur: 2 },
      { step: 4, midi: 74, dur: 2 },
      { step: 6, midi: 78, dur: 2 },
    ],
  },
  // Bar 12: Em7
  {
    bass: [40, null, 43, null, 47, null, 50, null],
    arp: [55, 59, 62, 67, 64, 59, 62, 64],
    lead: [
      { step: 0, midi: 76, dur: 4 },
      { step: 4, midi: 71, dur: 2 },
      { step: 6, midi: 74, dur: 2 },
    ],
    bell: [{ step: 0, midi: 79 }],
  },
  // Bar 13: Am7
  {
    bass: [45, null, 48, null, 52, null, 48, null],
    arp: [57, 60, 64, 67, 64, 60, 64, 69],
    lead: [
      { step: 0, midi: 76, dur: 2 },
      { step: 2, midi: 79, dur: 2 },
      { step: 4, midi: 81, dur: 2 },
      { step: 6, midi: 79, dur: 2 },
    ],
    bell: [{ step: 0, midi: 84 }],
  },
  // Bar 14: D7
  {
    bass: [50, null, 54, null, 57, null, 50, null],
    arp: [57, 60, 62, 66, 69, 66, 62, 66],
    lead: [
      { step: 0, midi: 78, dur: 2 },
      { step: 2, midi: 81, dur: 2 },
      { step: 4, midi: 86, dur: 2 },
      { step: 6, midi: 81, dur: 2 },
    ],
    bell: [{ step: 4, midi: 86 }],
  },
  // Bar 15: G -> C/G (warm home resolution)
  {
    bass: [43, null, 47, null, 48, null, 47, null],
    arp: [55, 59, 62, 67, 60, 64, 67, 72],
    lead: [
      { step: 0, midi: 79, dur: 4 },
      { step: 4, midi: 76, dur: 2 },
      { step: 6, midi: 74, dur: 2 },
    ],
    bell: [
      { step: 0, midi: 79 },
      { step: 4, midi: 84 },
    ],
  },
  // Bar 16: G -> D7 gentle walking pickup back to Bar 1
  {
    bass: [43, null, 47, null, 50, null, 45, 50],
    arp: [55, 59, 62, 67, 62, 66, 69, null],
    lead: [
      { step: 0, midi: 79, dur: 5 },
      { step: 6, midi: 71, dur: 1 },
      { step: 7, midi: 72, dur: 1 },
    ],
    bell: [{ step: 0, midi: 83 }],
  },
];

const LOBBY_TOTAL_STEPS = LOBBY_TOWN_BARS.length * LOBBY_STEPS_PER_BAR;

// =========================================================================
// 2. NORMAL BATTLE BGM — Pokemon Trainer / Wild Battle Style
//    4/4 time, 154 BPM, Key of E Minor, 16th-note grid (16 steps/bar)
//    2-bar crisp flashing 16th intro + 16-bar high-energy looping battle theme
// =========================================================================
interface ActionBar {
  bass: Array<number | null>; // 16 sixteenth-note steps
  arp: Array<number | null>; // 16 sixteenth-note steps
  lead: Array<{ step: number; midi: number; dur: number; accent?: boolean }>;
  chord?: number[]; // optional synth-brass / organ chord stab on downbeat
  drumFill?: boolean;
}

const BATTLE_BPM = 154;
const BATTLE_STEPS_PER_BAR = 16;

function makeOctaveBass16(root: number, fifth?: number): Array<number | null> {
  const hi = root + 12;
  const f = fifth ?? root + 7;
  return [
    root, null, hi, null,
    root, null, hi, root,
    root, null, hi, null,
    f, null, hi, null,
  ];
}

function makeArp16(notes: [number, number, number, number]): Array<number> {
  const [a, b, c, d] = notes;
  return [a, b, c, d, c, b, a, b, c, d, c, b, a, c, d, b];
}

const BATTLE_INTRO_BARS: ActionBar[] = [
  // Intro Bar 1: Rapid flashing 16th encounter riff in E minor!
  {
    bass: [40, null, 40, null, 43, null, 45, null, 47, null, 45, null, 43, null, 42, null],
    arp: [64, 67, 71, 76, 71, 67, 64, 71, 67, 71, 74, 79, 74, 71, 67, 71],
    lead: [
      { step: 0, midi: 76, dur: 2, accent: true },
      { step: 2, midi: 75, dur: 1 },
      { step: 3, midi: 76, dur: 1 },
      { step: 4, midi: 79, dur: 2, accent: true },
      { step: 6, midi: 78, dur: 1 },
      { step: 7, midi: 79, dur: 1 },
      { step: 8, midi: 83, dur: 2, accent: true },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 78, dur: 2 },
    ],
  },
  // Intro Bar 2: Ascending B7 tension + snare pickup into Main Theme!
  {
    bass: [47, null, 59, null, 47, null, 59, null, 47, 47, 50, null, 54, null, 59, null],
    arp: [59, 63, 66, 71, 66, 71, 75, 78, 71, 75, 78, 83, 78, 83, 87, 83],
    lead: [
      { step: 0, midi: 76, dur: 2, accent: true },
      { step: 2, midi: 79, dur: 2 },
      { step: 4, midi: 83, dur: 2, accent: true },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 78, dur: 4, accent: true },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    drumFill: true,
  },
];

const BATTLE_LOOP_BARS: ActionBar[] = [
  // Bar 1: Em (catchy ascending trainer battle hook!)
  {
    bass: makeOctaveBass16(40),
    arp: makeArp16([64, 67, 71, 76]),
    lead: [
      { step: 0, midi: 83, dur: 3, accent: true },
      { step: 3, midi: 79, dur: 1 },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 86, dur: 2, accent: true },
      { step: 8, midi: 83, dur: 2 },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 76, dur: 2 },
    ],
    chord: [52, 55, 59],
  },
  // Bar 2: Em -> G/D walk
  {
    bass: [40, null, 52, null, 40, null, 52, null, 43, null, 55, null, 50, null, 47, null],
    arp: makeArp16([64, 67, 71, 79]),
    lead: [
      { step: 0, midi: 79, dur: 3, accent: true },
      { step: 3, midi: 76, dur: 1 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 81, dur: 4 },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 78, dur: 2 },
    ],
  },
  // Bar 3: C
  {
    bass: makeOctaveBass16(36),
    arp: makeArp16([60, 64, 67, 72]),
    lead: [
      { step: 0, midi: 76, dur: 3, accent: true },
      { step: 3, midi: 72, dur: 1 },
      { step: 4, midi: 76, dur: 2 },
      { step: 6, midi: 79, dur: 2, accent: true },
      { step: 8, midi: 84, dur: 4, accent: true },
      { step: 12, midi: 83, dur: 2 },
      { step: 14, midi: 79, dur: 2 },
    ],
    chord: [48, 52, 55],
  },
  // Bar 4: D (soaring dominant climb)
  {
    bass: makeOctaveBass16(38),
    arp: makeArp16([62, 66, 69, 74]),
    lead: [
      { step: 0, midi: 81, dur: 3, accent: true },
      { step: 3, midi: 78, dur: 1 },
      { step: 4, midi: 81, dur: 2 },
      { step: 6, midi: 86, dur: 4, accent: true },
      { step: 10, midi: 83, dur: 2 },
      { step: 12, midi: 81, dur: 2 },
      { step: 14, midi: 78, dur: 2 },
    ],
    chord: [50, 54, 57],
  },
  // Bar 5: Em (repeat hook higher!)
  {
    bass: makeOctaveBass16(40),
    arp: makeArp16([64, 67, 71, 76]),
    lead: [
      { step: 0, midi: 88, dur: 3, accent: true },
      { step: 3, midi: 86, dur: 1 },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 86, dur: 2 },
      { step: 8, midi: 88, dur: 4, accent: true },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 83, dur: 2 },
    ],
    chord: [52, 55, 59],
  },
  // Bar 6: G
  {
    bass: makeOctaveBass16(43),
    arp: makeArp16([67, 71, 74, 79]),
    lead: [
      { step: 0, midi: 86, dur: 3, accent: true },
      { step: 3, midi: 83, dur: 1 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 86, dur: 2 },
      { step: 10, midi: 83, dur: 2 },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    chord: [55, 59, 62],
  },
  // Bar 7: Am
  {
    bass: makeOctaveBass16(45),
    arp: makeArp16([60, 64, 69, 72]),
    lead: [
      { step: 0, midi: 84, dur: 3, accent: true },
      { step: 3, midi: 81, dur: 1 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 76, dur: 2 },
      { step: 8, midi: 81, dur: 4 },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 76, dur: 2 },
    ],
    chord: [57, 60, 64],
  },
  // Bar 8: B7 (crisp turnaround fill!)
  {
    bass: [47, null, 59, null, 47, null, 59, null, 47, 47, 51, null, 54, null, 59, null],
    arp: makeArp16([59, 63, 66, 71]),
    lead: [
      { step: 0, midi: 78, dur: 6, accent: true },
      { step: 6, midi: 75, dur: 2 },
      { step: 8, midi: 78, dur: 2 },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 83, dur: 4, accent: true },
    ],
    chord: [47, 51, 54, 57],
    drumFill: true,
  },
  // Bar 9: C (Section B — Heroic Trainer Chorus!)
  {
    bass: makeOctaveBass16(36),
    arp: makeArp16([60, 64, 67, 72]),
    lead: [
      { step: 0, midi: 84, dur: 4, accent: true },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 79, dur: 2 },
      { step: 8, midi: 76, dur: 3 },
      { step: 11, midi: 79, dur: 1 },
      { step: 12, midi: 84, dur: 4, accent: true },
    ],
    chord: [48, 52, 55],
  },
  // Bar 10: D
  {
    bass: makeOctaveBass16(38),
    arp: makeArp16([62, 66, 69, 74]),
    lead: [
      { step: 0, midi: 86, dur: 4, accent: true },
      { step: 4, midi: 84, dur: 2 },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 78, dur: 3 },
      { step: 11, midi: 81, dur: 1 },
      { step: 12, midi: 86, dur: 4, accent: true },
    ],
    chord: [50, 54, 57],
  },
  // Bar 11: Bm
  {
    bass: makeOctaveBass16(47),
    arp: makeArp16([59, 62, 66, 71]),
    lead: [
      { step: 0, midi: 83, dur: 3, accent: true },
      { step: 3, midi: 86, dur: 1 },
      { step: 4, midi: 88, dur: 2, accent: true },
      { step: 6, midi: 86, dur: 2 },
      { step: 8, midi: 83, dur: 4 },
      { step: 12, midi: 78, dur: 2 },
      { step: 14, midi: 83, dur: 2 },
    ],
    chord: [47, 50, 54],
  },
  // Bar 12: Em
  {
    bass: makeOctaveBass16(40),
    arp: makeArp16([64, 67, 71, 76]),
    lead: [
      { step: 0, midi: 88, dur: 4, accent: true },
      { step: 4, midi: 86, dur: 2 },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 83, dur: 2 },
      { step: 14, midi: 79, dur: 2 },
    ],
    chord: [52, 55, 59],
  },
  // Bar 13: Am
  {
    bass: makeOctaveBass16(45),
    arp: makeArp16([60, 64, 69, 72]),
    lead: [
      { step: 0, midi: 81, dur: 2, accent: true },
      { step: 2, midi: 84, dur: 2 },
      { step: 4, midi: 88, dur: 4, accent: true },
      { step: 8, midi: 84, dur: 2 },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    chord: [57, 60, 64],
  },
  // Bar 14: B7
  {
    bass: makeOctaveBass16(47),
    arp: makeArp16([59, 63, 66, 71]),
    lead: [
      { step: 0, midi: 83, dur: 3, accent: true },
      { step: 3, midi: 78, dur: 1 },
      { step: 4, midi: 75, dur: 2 },
      { step: 6, midi: 78, dur: 2 },
      { step: 8, midi: 83, dur: 4, accent: true },
      { step: 12, midi: 87, dur: 4, accent: true },
    ],
    chord: [47, 51, 54],
  },
  // Bar 15: C -> D double-time sprint!
  {
    bass: [36, null, 48, null, 36, null, 48, null, 38, null, 50, null, 38, null, 50, null],
    arp: [60, 64, 67, 72, 67, 64, 60, 67, 62, 66, 69, 74, 69, 66, 62, 69],
    lead: [
      { step: 0, midi: 84, dur: 2, accent: true },
      { step: 2, midi: 79, dur: 2 },
      { step: 4, midi: 84, dur: 2 },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 86, dur: 2, accent: true },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 88, dur: 2 },
    ],
    chord: [48, 52, 55],
  },
  // Bar 16: B7 explosive turnaround back to Bar 1!
  {
    bass: [47, 47, 59, null, 47, 47, 59, null, 47, 51, 54, 57, 59, null, 47, null],
    arp: [59, 63, 66, 71, 63, 66, 71, 75, 66, 71, 75, 78, 71, 75, 78, 83],
    lead: [
      { step: 0, midi: 87, dur: 4, accent: true },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 78, dur: 2 },
      { step: 8, midi: 83, dur: 2 },
      { step: 10, midi: 86, dur: 2 },
      { step: 12, midi: 87, dur: 2, accent: true },
      { step: 14, midi: 83, dur: 2 },
    ],
    chord: [47, 51, 54, 57],
    drumFill: true,
  },
];

const BATTLE_ALL_BARS = [...BATTLE_INTRO_BARS, ...BATTLE_LOOP_BARS];
const BATTLE_LOOP_START_STEP = BATTLE_INTRO_BARS.length * BATTLE_STEPS_PER_BAR;
const BATTLE_TOTAL_STEPS = BATTLE_ALL_BARS.length * BATTLE_STEPS_PER_BAR;

// =========================================================================
// 3. SPIRAL TOWER BGM — Pokemon Champion / Battle Frontier Brain Style
//    4/4 time, 166 BPM, Key of D Harmonic Minor, 16th-note grid (16 steps/bar)
//    2-bar Cynthia-inspired cascading piano/harpsichord intro + 16-bar epic boss loop!
// =========================================================================
const TOWER_BPM = 166;
const TOWER_STEPS_PER_BAR = 16;

function makeChampionBass16(root: number, next?: number): Array<number | null> {
  const hi = root + 12;
  const end = next ?? root + 7;
  return [
    root, root, hi, null,
    root, null, hi, root,
    root, root, hi, null,
    end, null, hi, root,
  ];
}

function makeCascadeArp16(notes: [number, number, number, number]): Array<number> {
  const [a, b, c, d] = notes;
  return [
    a, b, c, d,
    a + 12, d, c, b,
    a, b, c, d,
    a + 12, d, c, b,
  ];
}

const TOWER_INTRO_BARS: ActionBar[] = [
  // Intro Bar 1: Rapid thrilling piano/harpsichord cascading 16ths in D harmonic minor!
  {
    bass: [38, null, null, null, 38, null, null, null, 38, null, 50, null, 38, null, 50, null],
    arp: [62, 65, 69, 74, 77, 74, 69, 65, 62, 65, 69, 73, 76, 73, 69, 65],
    lead: [
      { step: 0, midi: 86, dur: 4, accent: true },
      { step: 4, midi: 85, dur: 4 },
      { step: 8, midi: 82, dur: 4 },
      { step: 12, midi: 81, dur: 4, accent: true },
    ],
    chord: [50, 53, 57],
  },
  // Intro Bar 2: Dramatic A7 harmonic minor climb + intense drum roll!
  {
    bass: [45, null, 57, null, 45, null, 57, null, 45, 45, 49, 49, 52, 52, 57, 57],
    arp: [61, 64, 69, 73, 76, 81, 85, 81, 76, 73, 69, 73, 76, 81, 85, 88],
    lead: [
      { step: 0, midi: 79, dur: 2, accent: true },
      { step: 2, midi: 81, dur: 2 },
      { step: 4, midi: 82, dur: 2 },
      { step: 6, midi: 85, dur: 2, accent: true },
      { step: 8, midi: 88, dur: 4, accent: true },
      { step: 12, midi: 85, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    chord: [45, 49, 52, 55],
    drumFill: true,
  },
];

const TOWER_LOOP_BARS: ActionBar[] = [
  // Bar 1: Dm (Fierce Champion Theme!)
  {
    bass: makeChampionBass16(38),
    arp: makeCascadeArp16([62, 65, 69, 74]),
    lead: [
      { step: 0, midi: 86, dur: 3, accent: true },
      { step: 3, midi: 81, dur: 1 },
      { step: 4, midi: 82, dur: 2 },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 77, dur: 3, accent: true },
      { step: 11, midi: 79, dur: 1 },
      { step: 12, midi: 81, dur: 4, accent: true },
    ],
    chord: [50, 53, 57, 62],
  },
  // Bar 2: Dm -> C#dim7/D tension
  {
    bass: makeChampionBass16(38, 37),
    arp: makeCascadeArp16([61, 64, 67, 70]),
    lead: [
      { step: 0, midi: 85, dur: 3, accent: true },
      { step: 3, midi: 81, dur: 1 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 82, dur: 4, accent: true },
      { step: 12, midi: 81, dur: 2 },
      { step: 14, midi: 79, dur: 2 },
    ],
    chord: [49, 52, 55, 58],
  },
  // Bar 3: Bb (majestic dark minor VI)
  {
    bass: makeChampionBass16(34),
    arp: makeCascadeArp16([58, 62, 65, 70]),
    lead: [
      { step: 0, midi: 77, dur: 3, accent: true },
      { step: 3, midi: 74, dur: 1 },
      { step: 4, midi: 77, dur: 2 },
      { step: 6, midi: 82, dur: 2, accent: true },
      { step: 8, midi: 86, dur: 4, accent: true },
      { step: 12, midi: 82, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    chord: [46, 50, 53, 58],
  },
  // Bar 4: A7 (razor-sharp harmonic minor V7!)
  {
    bass: makeChampionBass16(45, 49),
    arp: makeCascadeArp16([57, 61, 64, 69]),
    lead: [
      { step: 0, midi: 85, dur: 6, accent: true },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 85, dur: 2 },
      { step: 10, midi: 88, dur: 2, accent: true },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 85, dur: 2 },
    ],
    chord: [45, 49, 52, 55],
  },
  // Bar 5: Gm (urgent iv chord)
  {
    bass: makeChampionBass16(43),
    arp: makeCascadeArp16([55, 58, 62, 67]),
    lead: [
      { step: 0, midi: 82, dur: 3, accent: true },
      { step: 3, midi: 79, dur: 1 },
      { step: 4, midi: 82, dur: 2 },
      { step: 6, midi: 86, dur: 2, accent: true },
      { step: 8, midi: 82, dur: 2 },
      { step: 10, midi: 79, dur: 2 },
      { step: 12, midi: 77, dur: 2 },
      { step: 14, midi: 79, dur: 2 },
    ],
    chord: [43, 46, 50, 55],
  },
  // Bar 6: Dm/F
  {
    bass: makeChampionBass16(41, 45),
    arp: makeCascadeArp16([57, 62, 65, 69]),
    lead: [
      { step: 0, midi: 81, dur: 3, accent: true },
      { step: 3, midi: 77, dur: 1 },
      { step: 4, midi: 74, dur: 2 },
      { step: 6, midi: 77, dur: 2 },
      { step: 8, midi: 81, dur: 4, accent: true },
      { step: 12, midi: 86, dur: 4, accent: true },
    ],
    chord: [53, 57, 62],
  },
  // Bar 7: Edim7 (thrilling Baroque boss tension!)
  {
    bass: makeChampionBass16(40, 43),
    arp: makeCascadeArp16([58, 61, 64, 67]),
    lead: [
      { step: 0, midi: 88, dur: 3, accent: true },
      { step: 3, midi: 86, dur: 1 },
      { step: 4, midi: 85, dur: 2 },
      { step: 6, midi: 82, dur: 2 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 82, dur: 2 },
      { step: 14, midi: 85, dur: 2 },
    ],
    chord: [52, 55, 58, 61],
  },
  // Bar 8: A7 (dramatic pause + rapid snare fill!)
  {
    bass: [45, 45, 57, null, 45, 45, 57, null, 45, 49, 52, 55, 57, 55, 52, 49],
    arp: [57, 61, 64, 69, 73, 76, 81, 76, 73, 69, 73, 76, 81, 85, 88, 85],
    lead: [
      { step: 0, midi: 81, dur: 4, accent: true },
      { step: 4, midi: 85, dur: 4, accent: true },
      { step: 8, midi: 88, dur: 6, accent: true },
      { step: 14, midi: 86, dur: 2 },
    ],
    chord: [45, 49, 52, 57],
    drumFill: true,
  },
  // Bar 9: Bb (Section B — Soaring Frontier Brain / Champion Climax!)
  {
    bass: makeChampionBass16(34),
    arp: makeCascadeArp16([58, 62, 65, 70]),
    lead: [
      { step: 0, midi: 86, dur: 4, accent: true },
      { step: 4, midi: 82, dur: 2 },
      { step: 6, midi: 86, dur: 2 },
      { step: 8, midi: 89, dur: 4, accent: true },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 82, dur: 2 },
    ],
    chord: [46, 50, 53, 58],
  },
  // Bar 10: C
  {
    bass: makeChampionBass16(36),
    arp: makeCascadeArp16([60, 64, 67, 72]),
    lead: [
      { step: 0, midi: 88, dur: 4, accent: true },
      { step: 4, midi: 84, dur: 2 },
      { step: 6, midi: 88, dur: 2 },
      { step: 8, midi: 91, dur: 4, accent: true },
      { step: 12, midi: 88, dur: 2 },
      { step: 14, midi: 84, dur: 2 },
    ],
    chord: [48, 52, 55, 60],
  },
  // Bar 11: Dm (triumphant peak!)
  {
    bass: makeChampionBass16(38),
    arp: makeCascadeArp16([62, 65, 69, 74]),
    lead: [
      { step: 0, midi: 89, dur: 3, accent: true },
      { step: 3, midi: 88, dur: 1 },
      { step: 4, midi: 86, dur: 2 },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 86, dur: 4, accent: true },
      { step: 12, midi: 89, dur: 2 },
      { step: 14, midi: 88, dur: 2 },
    ],
    chord: [50, 53, 57, 62],
  },
  // Bar 12: F
  {
    bass: makeChampionBass16(41),
    arp: makeCascadeArp16([60, 65, 69, 72]),
    lead: [
      { step: 0, midi: 86, dur: 2, accent: true },
      { step: 2, midi: 84, dur: 2 },
      { step: 4, midi: 81, dur: 4 },
      { step: 8, midi: 77, dur: 2 },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 84, dur: 4, accent: true },
    ],
    chord: [53, 57, 60],
  },
  // Bar 13: Gm
  {
    bass: makeChampionBass16(43),
    arp: makeCascadeArp16([55, 58, 62, 67]),
    lead: [
      { step: 0, midi: 82, dur: 3, accent: true },
      { step: 3, midi: 86, dur: 1 },
      { step: 4, midi: 89, dur: 4, accent: true },
      { step: 8, midi: 86, dur: 2 },
      { step: 10, midi: 82, dur: 2 },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 82, dur: 2 },
    ],
    chord: [43, 46, 50, 55],
  },
  // Bar 14: Dm
  {
    bass: makeChampionBass16(38),
    arp: makeCascadeArp16([62, 65, 69, 74]),
    lead: [
      { step: 0, midi: 81, dur: 3, accent: true },
      { step: 3, midi: 86, dur: 1 },
      { step: 4, midi: 89, dur: 2 },
      { step: 6, midi: 86, dur: 2 },
      { step: 8, midi: 81, dur: 4, accent: true },
      { step: 12, midi: 77, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    chord: [50, 53, 57, 62],
  },
  // Bar 15: Bb -> Gm rapid chord shift!
  {
    bass: [34, 34, 46, null, 34, null, 46, 34, 43, 43, 55, null, 43, null, 55, 43],
    arp: [58, 62, 65, 70, 74, 70, 65, 62, 55, 58, 62, 67, 70, 67, 62, 58],
    lead: [
      { step: 0, midi: 82, dur: 2, accent: true },
      { step: 2, midi: 86, dur: 2 },
      { step: 4, midi: 82, dur: 2 },
      { step: 6, midi: 77, dur: 2 },
      { step: 8, midi: 79, dur: 2, accent: true },
      { step: 10, midi: 82, dur: 2 },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 82, dur: 2 },
    ],
    chord: [46, 50, 53],
  },
  // Bar 16: A7 explosive Champion turnaround back to Bar 1!
  {
    bass: [45, 45, 57, null, 45, 45, 57, null, 45, 49, 52, 55, 57, 57, 45, 45],
    arp: [57, 61, 64, 69, 61, 64, 69, 73, 64, 69, 73, 76, 69, 73, 76, 81],
    lead: [
      { step: 0, midi: 85, dur: 4, accent: true },
      { step: 4, midi: 81, dur: 2 },
      { step: 6, midi: 85, dur: 2 },
      { step: 8, midi: 88, dur: 4, accent: true },
      { step: 12, midi: 85, dur: 2 },
      { step: 14, midi: 88, dur: 2, accent: true },
    ],
    chord: [45, 49, 52, 55],
    drumFill: true,
  },
];

const TOWER_ALL_BARS = [...TOWER_INTRO_BARS, ...TOWER_LOOP_BARS];
const TOWER_LOOP_START_STEP = TOWER_INTRO_BARS.length * TOWER_STEPS_PER_BAR;
const TOWER_TOTAL_STEPS = TOWER_ALL_BARS.length * TOWER_STEPS_PER_BAR;

class SoundEngine {
  private ctx: AudioContext | null = null;
  private bgmGain: GainNode | null = null;
  private seGain: GainNode | null = null;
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

  constructor() {
    this.bindUserGestureUnlock();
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

  private bindUserGestureUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const unlock = () => {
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
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('click', unlock, { passive: true });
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
      this.activeTrack = 'none';
    } else {
      this.syncBgmState();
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
      this.playSe('uiClick');
    }
    this.emitSettings();
    return this.getSettings();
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
      this.activeTrack = 'none';
      return;
    }

    if (this.activeTrack !== desired) {
      this.stopBgmScheduler();
      this.activeTrack = desired;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'running' && this.bgmTimer === null) {
      this.startBgmScheduler(desired);
    }
  }

  private startBgmScheduler(track: 'lobby' | 'battle' | 'tower'): void {
    if (this.bgmTimer !== null || !this.ctx || !this.bgmGain) return;
    this.bgmStep = 0;
    this.nextStepTime = this.ctx.currentTime + 0.08;

    const stepDuration =
      track === 'lobby'
        ? 60 / LOBBY_TOWN_BPM / 2 // 8th-note steps at 114 BPM (~0.263s)
        : track === 'battle'
        ? 60 / BATTLE_BPM / 4 // 16th-note steps at 154 BPM (~0.097s)
        : 60 / TOWER_BPM / 4; // 16th-note steps at 166 BPM (~0.090s)

    const totalSteps =
      track === 'lobby'
        ? LOBBY_TOTAL_STEPS
        : track === 'battle'
        ? BATTLE_TOTAL_STEPS
        : TOWER_TOTAL_STEPS;

    const loopStartStep =
      track === 'lobby'
        ? 0
        : track === 'battle'
        ? BATTLE_LOOP_START_STEP
        : TOWER_LOOP_START_STEP;

    const scheduleAhead = () => {
      if (
        !this.ctx ||
        !this.bgmGain ||
        this.settings.bgmMuted ||
        this.getDesiredTrack() !== track
      ) {
        return;
      }
      if (this.ctx.state !== 'running') return;

      while (this.nextStepTime < this.ctx.currentTime + 0.22) {
        if (track === 'lobby') {
          this.scheduleLobbyTownStep(this.bgmStep, this.nextStepTime, stepDuration);
        } else if (track === 'battle') {
          this.scheduleBattleBgmStep(this.bgmStep, this.nextStepTime, stepDuration);
        } else {
          this.scheduleTowerBgmStep(this.bgmStep, this.nextStepTime, stepDuration);
        }
        this.nextStepTime += stepDuration;
        this.bgmStep = this.bgmStep + 1 >= totalSteps ? loopStartStep : this.bgmStep + 1;
      }
    };

    scheduleAhead();
    this.bgmTimer = setInterval(scheduleAhead, 45);
  }

  private stopBgmScheduler(): void {
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  // =========================================================================
  // TRACK 1 SCHEDULER: Pokemon Town / Pokemon Center (G Major, 114 BPM)
  // =========================================================================
  private scheduleLobbyTownStep(step: number, time: number, dur: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const barIdx = Math.floor(step / LOBBY_STEPS_PER_BAR);
    const barStep = step % LOBBY_STEPS_PER_BAR;
    const bar = LOBBY_TOWN_BARS[barIdx];
    if (!bar) return;

    // 1. Warm Walking Bass (rounded triangle + sine)
    const bassMidi = bar.bass[barStep];
    if (bassMidi !== null && bassMidi !== undefined) {
      const freq = midiToFreq(bassMidi);
      const isDownbeat = barStep === 0 || barStep === 4;
      this.playTone({
        dest: this.bgmGain,
        type: 'triangle',
        freq,
        startTime: time,
        duration: dur * 1.75,
        peakGain: isDownbeat ? 0.22 : 0.16,
        attack: 0.01,
        filterFreq: 540,
      });
      this.playTone({
        dest: this.bgmGain,
        type: 'sine',
        freq,
        startTime: time,
        duration: dur * 1.85,
        peakGain: isDownbeat ? 0.16 : 0.11,
        attack: 0.012,
      });
    }

    // 2. Bouncy Light Arpeggio (clean soft pluck)
    const arpMidi = bar.arp[barStep];
    if (arpMidi !== null && arpMidi !== undefined) {
      const freq = midiToFreq(arpMidi);
      const isBeat = barStep % 2 === 0;
      this.playTone({
        dest: this.bgmGain,
        type: 'triangle',
        freq,
        startTime: time,
        duration: dur * 0.92,
        peakGain: isBeat ? 0.095 : 0.068,
        attack: 0.005,
        filterFreq: 2400,
      });
    }

    // 3. Clear Sparkling Bell Accents (Pokemon Center chime feel)
    if (bar.bell) {
      for (const b of bar.bell) {
        if (b.step === barStep) {
          const freq = midiToFreq(b.midi);
          this.playTone({
            dest: this.bgmGain,
            type: 'sine',
            freq,
            startTime: time,
            duration: dur * 2.2,
            peakGain: 0.085,
            attack: 0.004,
          });
          this.playTone({
            dest: this.bgmGain,
            type: 'sine',
            freq: freq * 2,
            startTime: time,
            duration: dur * 0.9,
            peakGain: 0.025,
            attack: 0.003,
          });
        }
      }
    }

    // 4. Warm Nostalgic Lead (flute + soft filtered square layer)
    for (const n of bar.lead) {
      if (n.step === barStep) {
        const freq = midiToFreq(n.midi);
        const noteDur = dur * n.dur * 0.94;
        this.playFluteNote(this.bgmGain, freq, time, noteDur, n.dur >= 3);
        this.playTone({
          dest: this.bgmGain,
          type: 'square',
          freq,
          startTime: time,
          duration: noteDur * 0.92,
          peakGain: 0.045,
          attack: 0.014,
          filterFreq: 1350,
        });
      }
    }

    // 5. Light gentle rhythm tick on offbeats for bouncy town feel
    if (barStep === 2 || barStep === 6) {
      this.playHiHat(this.bgmGain, time, 0.028, false);
    }
  }

  // =========================================================================
  // TRACK 2 SCHEDULER: Pokemon Trainer / Wild Battle (E Minor, 154 BPM, 16ths)
  // =========================================================================
  private scheduleBattleBgmStep(step: number, time: number, dur: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const barIdx = Math.floor(step / BATTLE_STEPS_PER_BAR);
    const barStep = step % BATTLE_STEPS_PER_BAR;
    const bar = BATTLE_ALL_BARS[barIdx];
    if (!bar) return;

    // 1. Tight Punchy Octave Bass
    const bassMidi = bar.bass[barStep];
    if (bassMidi !== null && bassMidi !== undefined) {
      const freq = midiToFreq(bassMidi);
      this.playTone({
        dest: this.bgmGain,
        type: 'sawtooth',
        freq,
        startTime: time,
        duration: dur * 1.65,
        peakGain: 0.16,
        attack: 0.004,
        filterFreq: 680,
      });
      this.playTone({
        dest: this.bgmGain,
        type: 'triangle',
        freq,
        startTime: time,
        duration: dur * 1.7,
        peakGain: 0.18,
        attack: 0.004,
        filterFreq: 520,
      });
    }

    // 2. Crisp 16th-Note Fast Arpeggio
    const arpMidi = bar.arp[barStep];
    if (arpMidi !== null && arpMidi !== undefined) {
      this.playTone({
        dest: this.bgmGain,
        type: 'square',
        freq: midiToFreq(arpMidi),
        startTime: time,
        duration: dur * 0.85,
        peakGain: barStep % 4 === 0 ? 0.068 : 0.048,
        attack: 0.003,
        filterFreq: 2400,
      });
    }

    // 3. Punchy Synth Brass Chord Stab on beat 1 (for main loop bars)
    if (barStep === 0 && bar.chord) {
      this.playOrganChord(this.bgmGain, bar.chord, time, dur * 5.2, 0.036, 1750);
    }

    // 4. Catchy Ascending Square + Synth-Brass Lead
    for (const n of bar.lead) {
      if (n.step === barStep) {
        this.playSynthLeadNote(
          this.bgmGain,
          midiToFreq(n.midi),
          time,
          dur * n.dur * 0.94,
          n.accent ? 0.145 : 0.115,
          'trainer'
        );
      }
    }

    // 5. Lively Pokemon Battle Drums (Kick / Snare / Hi-Hat)
    if (bar.drumFill) {
      if (barStep === 0 || barStep === 6 || barStep === 8) {
        this.playKick(this.bgmGain, time, 0.24);
      }
      if (barStep === 4 || barStep === 10 || barStep === 12 || barStep === 14 || barStep === 15) {
        this.playSnare(this.bgmGain, time, barStep >= 12 ? 0.2 : 0.16);
      }
      if (barStep % 2 === 0) {
        this.playHiHat(this.bgmGain, time, 0.06, barStep === 14);
      }
    } else {
      if (barStep === 0 || barStep === 6 || barStep === 8 || barStep === 11) {
        this.playKick(this.bgmGain, time, barStep === 0 || barStep === 8 ? 0.24 : 0.17);
      }
      if (barStep === 4 || barStep === 12) {
        this.playSnare(this.bgmGain, time, 0.19);
      }
      if (barStep % 2 === 0) {
        this.playHiHat(this.bgmGain, time, barStep % 4 === 2 ? 0.072 : 0.045, barStep === 14);
      }
    }
  }

  // =========================================================================
  // TRACK 3 SCHEDULER: Spiral Tower — Champion / Frontier Brain (Dm, 166 BPM)
  // =========================================================================
  private scheduleTowerBgmStep(step: number, time: number, dur: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const barIdx = Math.floor(step / TOWER_STEPS_PER_BAR);
    const barStep = step % TOWER_STEPS_PER_BAR;
    const bar = TOWER_ALL_BARS[barIdx];
    if (!bar) return;

    // 1. Racing Octave Boss Bass
    const bassMidi = bar.bass[barStep];
    if (bassMidi !== null && bassMidi !== undefined) {
      const freq = midiToFreq(bassMidi);
      this.playTone({
        dest: this.bgmGain,
        type: 'sawtooth',
        freq,
        startTime: time,
        duration: dur * 1.45,
        peakGain: 0.18,
        attack: 0.003,
        filterFreq: 760,
      });
      this.playTone({
        dest: this.bgmGain,
        type: 'sine',
        freq,
        startTime: time,
        duration: dur * 1.55,
        peakGain: 0.19,
        attack: 0.003,
      });
    }

    // 2. Thrilling Rapid Piano / Harpsichord 16th-Note Cascade (Cynthia vibes!)
    const arpMidi = bar.arp[barStep];
    if (arpMidi !== null && arpMidi !== undefined) {
      this.playHarpsichordNote(
        this.bgmGain,
        midiToFreq(arpMidi),
        time,
        dur * 1.15,
        barStep % 4 === 0 ? 0.092 : 0.068
      );
    }

    // 3. Dramatic Pipe Organ / Strings Chord Pad on Downbeats & Mid-Bar
    if ((barStep === 0 || barStep === 8) && bar.chord) {
      this.playOrganChord(
        this.bgmGain,
        bar.chord,
        time,
        dur * 7.6,
        barStep === 0 ? 0.044 : 0.032,
        1500
      );
    }

    // 4. Powerful Champion Main Melody Lead
    for (const n of bar.lead) {
      if (n.step === barStep) {
        this.playSynthLeadNote(
          this.bgmGain,
          midiToFreq(n.midi),
          time,
          dur * n.dur * 0.95,
          n.accent ? 0.16 : 0.13,
          'champion'
        );
      }
    }

    // 5. Intense Double-Time Boss Battle Drums
    if (bar.drumFill) {
      if (barStep === 0 || barStep === 2 || barStep === 6 || barStep === 8) {
        this.playKick(this.bgmGain, time, 0.27);
      }
      if (barStep === 4 || barStep === 10 || barStep === 12 || barStep === 13 || barStep === 14 || barStep === 15) {
        this.playSnare(this.bgmGain, time, barStep >= 12 ? 0.23 : 0.18);
      }
      if (barStep % 2 === 0) {
        this.playHiHat(this.bgmGain, time, 0.07, barStep === 14);
      }
    } else {
      if (
        barStep === 0 ||
        barStep === 2 ||
        barStep === 6 ||
        barStep === 8 ||
        barStep === 10 ||
        barStep === 14
      ) {
        this.playKick(this.bgmGain, time, barStep === 0 || barStep === 8 ? 0.26 : 0.18);
      }
      if (barStep === 4 || barStep === 12) {
        this.playSnare(this.bgmGain, time, 0.22);
      }
      // Driving 16th-note hi-hats
      this.playHiHat(
        this.bgmGain,
        time,
        barStep % 4 === 2 ? 0.072 : barStep % 2 === 0 ? 0.048 : 0.032,
        barStep === 14
      );
    }
  }

  private playFluteNote(
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    withVibrato: boolean
  ): void {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2050, startTime);

    const env = this.ctx.createGain();
    const atk = Math.min(0.042, duration * 0.25);
    const sustainEnd = Math.max(startTime + atk + 0.02, startTime + duration * 0.72);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(0.15, startTime + atk);
    env.gain.linearRampToValueAtTime(0.125, sustainEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const sineOsc = this.ctx.createOscillator();
    sineOsc.type = 'sine';
    sineOsc.frequency.setValueAtTime(freq, startTime);

    const triOsc = this.ctx.createOscillator();
    triOsc.type = 'triangle';
    triOsc.frequency.setValueAtTime(freq, startTime);

    const triMix = this.ctx.createGain();
    triMix.gain.value = 0.34;

    let lfo: OscillatorNode | null = null;
    if (withVibrato) {
      lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(5.2, startTime);
      lfoGain.gain.setValueAtTime(0.0, startTime);
      lfoGain.gain.linearRampToValueAtTime(freq * 0.0042, startTime + Math.min(0.22, duration * 0.4));
      lfo.connect(lfoGain);
      lfoGain.connect(sineOsc.frequency);
      lfoGain.connect(triOsc.frequency);
    }

    sineOsc.connect(filter);
    triOsc.connect(triMix);
    triMix.connect(filter);
    filter.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.04;
    sineOsc.start(startTime);
    triOsc.start(startTime);
    sineOsc.stop(stopAt);
    triOsc.stop(stopAt);
    if (lfo) {
      lfo.start(startTime);
      lfo.stop(stopAt);
    }
  }

  private playSynthLeadNote(
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    peakGain: number,
    style: 'trainer' | 'champion'
  ): void {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const brightFreq = style === 'champion' ? 3200 : 2650;
    filter.frequency.setValueAtTime(brightFreq, startTime);
    filter.frequency.exponentialRampToValueAtTime(
      style === 'champion' ? 1750 : 1550,
      startTime + Math.max(0.04, duration)
    );

    const env = this.ctx.createGain();
    const atk = 0.006;
    const sustainEnd = Math.max(startTime + atk + 0.015, startTime + duration * 0.78);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + atk);
    env.gain.linearRampToValueAtTime(peakGain * 0.8, sustainEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const sqOsc = this.ctx.createOscillator();
    sqOsc.type = 'square';
    sqOsc.frequency.setValueAtTime(freq, startTime);

    const brassOsc = this.ctx.createOscillator();
    brassOsc.type = 'sawtooth';
    brassOsc.frequency.setValueAtTime(freq * 1.003, startTime); // subtle stereo-like brass detune

    const brassMix = this.ctx.createGain();
    brassMix.gain.value = style === 'champion' ? 0.65 : 0.48;

    sqOsc.connect(filter);
    brassOsc.connect(brassMix);
    brassMix.connect(filter);
    filter.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.03;
    sqOsc.start(startTime);
    brassOsc.start(startTime);
    sqOsc.stop(stopAt);
    brassOsc.stop(stopAt);
  }

  private playHarpsichordNote(
    dest: AudioNode,
    freq: number,
    startTime: number,
    duration: number,
    peakGain: number
  ): void {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(4200, startTime);
    filter.frequency.exponentialRampToValueAtTime(1100, startTime + duration);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const saw = this.ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(freq, startTime);

    const tri = this.ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.setValueAtTime(freq * 2, startTime);
    const triMix = this.ctx.createGain();
    triMix.gain.value = 0.25;

    saw.connect(filter);
    tri.connect(triMix);
    triMix.connect(filter);
    filter.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.025;
    saw.start(startTime);
    tri.start(startTime);
    saw.stop(stopAt);
    tri.stop(stopAt);
  }

  private playOrganChord(
    dest: AudioNode,
    midis: number[],
    startTime: number,
    duration: number,
    gainPerVoice: number,
    filterFreq = 1500
  ): void {
    if (!this.ctx) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, startTime);

    const env = this.ctx.createGain();
    const atk = Math.min(0.025, duration * 0.2);
    const holdEnd = Math.max(startTime + atk + 0.02, startTime + duration * 0.8);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainPerVoice, startTime + atk);
    env.gain.linearRampToValueAtTime(gainPerVoice * 0.85, holdEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    filter.connect(env);
    env.connect(dest);

    const stopAt = startTime + duration + 0.03;
    for (const m of midis) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToFreq(m), startTime);
      osc.connect(filter);
      osc.start(startTime);
      osc.stop(stopAt);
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
      freq: 145,
      endFreq: 42,
      startTime: time,
      duration: 0.11,
      peakGain,
      attack: 0.003,
    });
  }

  private playSnare(dest: AudioNode, time: number, peakGain: number): void {
    if (!this.ctx) return;
    this.playNoiseBurst(dest, time, 0.095, peakGain * 0.82, 3200);
    this.playTone({
      dest,
      type: 'triangle',
      freq: 210,
      endFreq: 115,
      startTime: time,
      duration: 0.065,
      peakGain: peakGain * 0.6,
      attack: 0.002,
    });
  }

  private playHiHat(dest: AudioNode, time: number, peakGain: number, open = false): void {
    if (!this.ctx) return;
    const duration = open ? 0.1 : 0.032;
    const sampleCount = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6500, time);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(time);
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

  playUiClickIfQuiet(
    se: 'uiClick' | 'uiTab' | 'uiCancel',
    quietWindowMs = 60
  ): boolean {
    if (this.settings.seMuted) return false;
    const nowMs = Date.now();
    if (nowMs - this.lastSeTimestampMs < quietWindowMs) {
      return false;
    }
    this.playSe(se);
    return true;
  }

  playSe(se: SoundEffect): void {
    if (this.settings.seMuted) return;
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
}

export const soundEngine = new SoundEngine();
