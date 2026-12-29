// =========================================================================
// Rich Multi-Layer Pokémon-Inspired 3-Track BGM Compositions
// GBA / Nintendo DS Era Style — Unified 16th-Note Grid (16 steps / bar)
//   1. lobby  — "Sunlit Memory Town" (G Major, 116 BPM, 24-bar A->B->C loop)
//   2. battle — "Rival Clash!" (E Minor, 156 BPM, 2-bar intro + 24-bar A->B->C)
//   3. tower  — "Apex of the Spiral" (D Harmonic Minor -> E Minor Climax, 168 BPM, 2-bar intro + 24-bar A->B->C)
// =========================================================================

export type BgmSectionId = 'intro' | 'A' | 'B' | 'C';

export interface MelodyNote {
  step: number; // 0..15 (16th-note position within bar)
  midi: number;
  dur: number; // duration in 16th-note steps
  accent?: boolean;
  vibrato?: boolean;
}

export interface ChordHit {
  step: number; // 0..15
  midis: number[];
  dur: number; // duration in 16th-note steps
  accent?: boolean;
}

export type DrumPatternKind =
  | 'town_soft'
  | 'town_breezy'
  | 'town_climax'
  | 'town_fill'
  | 'battle_intro'
  | 'battle_drive'
  | 'battle_build'
  | 'battle_climax'
  | 'battle_fill'
  | 'battle_fill_big'
  | 'tower_intro'
  | 'tower_fierce'
  | 'tower_soar'
  | 'tower_climax'
  | 'tower_fill'
  | 'tower_fill_epic';

export interface ScoreBar {
  section: BgmSectionId;
  chordName: string;
  bass: Array<number | null>; // 16 sixteenth-note steps
  arp: Array<number | null>; // 16 sixteenth-note steps
  chords: ChordHit[];
  lead: MelodyNote[];
  harmony: MelodyNote[]; // Counter-melody / 3rds-6ths duet voice
  drumPattern: DrumPatternKind;
  crashOnDownbeat?: boolean;
}

export interface BgmTrackScore {
  id: 'lobby' | 'battle' | 'tower';
  title: string;
  bpm: number;
  keySignature: string;
  stepsPerBar: number;
  introBars: number;
  loopStartStep: number;
  totalSteps: number;
  sections: BgmSectionId[];
  instrumentLayers: string[];
  bars: ScoreBar[];
}

export const STEPS_PER_BAR = 16;

// =========================================================================
// Pattern Helpers for Musical Variety (never monotonous!)
// =========================================================================

function townWalkingBass(
  root: number,
  fifth: number,
  approach: number,
  breezy = false
): Array<number | null> {
  if (breezy) {
    return [
      root, null, null, null,
      fifth, null, root + 12, null,
      fifth, null, root, null,
      approach, null, null, null,
    ];
  }
  return [
    root, null, null, null,
    null, null, fifth, null,
    root, null, null, null,
    fifth, null, approach, null,
  ];
}

function townHarpArp(
  chord: [number, number, number, number],
  style: 'gentle' | 'flowing' | 'sparkle'
): Array<number | null> {
  const [a, b, c, d] = chord;
  if (style === 'gentle') {
    return [
      a, null, b, null,
      c, null, d, c,
      b, null, c, null,
      d, null, c, b,
    ];
  }
  if (style === 'sparkle') {
    return [
      a, b, c, d,
      c, b, d, c,
      b, c, d, a + 12,
      d, c, b, c,
    ];
  }
  return [
    a, null, b, c,
    d, null, c, b,
    a, null, c, d,
    c, b, d, c,
  ];
}

function battleGallopBass(
  root: number,
  fifth: number,
  passing?: number,
  variant: 'gallop' | 'sync' | 'climax' = 'gallop'
): Array<number | null> {
  const hi = root + 12;
  const pass = passing ?? fifth;
  if (variant === 'sync') {
    return [
      root, null, hi, null,
      root, null, root, hi,
      null, root, hi, null,
      fifth, null, pass, null,
    ];
  }
  if (variant === 'climax') {
    return [
      root, root, hi, null,
      root, null, hi, root,
      root, root, hi, null,
      fifth, hi, pass, root,
    ];
  }
  return [
    root, null, hi, null,
    root, null, hi, root,
    root, null, hi, null,
    fifth, null, pass, null,
  ];
}

function battleArp(
  notes: [number, number, number, number],
  pattern: 'wave' | 'rise' | 'pulse' = 'wave'
): Array<number | null> {
  const [a, b, c, d] = notes;
  if (pattern === 'rise') {
    return [a, b, c, d, b, c, d, a + 12, c, d, b, c, a, b, c, d];
  }
  if (pattern === 'pulse') {
    return [a, c, b, d, a, c, d, b, a, c, b, d, c, d, b, c];
  }
  return [a, b, c, d, c, b, a, b, c, d, c, b, a, c, d, b];
}

function towerBossBass(
  root: number,
  fifth: number,
  turn: number,
  variant: 'pedal' | 'gallop' | 'frenzy' = 'gallop'
): Array<number | null> {
  const hi = root + 12;
  if (variant === 'pedal') {
    return [
      root, root, hi, root,
      root, root, hi, root,
      root, root, hi, root,
      fifth, null, turn, root,
    ];
  }
  if (variant === 'frenzy') {
    return [
      root, root, hi, null,
      root, hi, root, hi,
      root, root, hi, null,
      fifth, fifth, turn, hi,
    ];
  }
  return [
    root, root, hi, null,
    root, null, hi, root,
    root, root, hi, null,
    fifth, null, turn, root,
  ];
}

function towerHarpsichord(
  notes: [number, number, number, number],
  pattern: 'cascade' | 'baroque' | 'arpeggio' = 'cascade'
): Array<number | null> {
  const [a, b, c, d] = notes;
  if (pattern === 'baroque') {
    return [
      a + 12, d, c, b,
      a, b, c, d,
      a + 12, d, c, b,
      c, d, a + 12, d,
    ];
  }
  if (pattern === 'arpeggio') {
    return [
      a, c, b, d,
      c, a + 12, d, b,
      a, c, b, d,
      a + 12, d, c, b,
    ];
  }
  return [
    a, b, c, d,
    a + 12, d, c, b,
    a, b, c, d,
    a + 12, d, c, b,
  ];
}

// =========================================================================
// 1. LOBBY / HOME BGM — "Sunlit Memory Town"
//    G Major | 116 BPM | 24 Bars (A: 1-8, B: 9-16, C: 17-24)
//    Pokémon Littleroot / Twinleaf / Pokémon Center Nostalgic Warmth
// =========================================================================

const LOBBY_BARS: ScoreBar[] = [
  // --- SECTION A (Bars 1-8): Cozy Sunlit Town Stroll ---
  // Bar 1: Gmaj7
  {
    section: 'A',
    chordName: 'Gmaj7',
    bass: townWalkingBass(43, 50, 47),
    arp: townHarpArp([55, 59, 62, 66], 'gentle'),
    chords: [
      { step: 0, midis: [55, 59, 62, 66], dur: 8 },
      { step: 8, midis: [59, 62, 66, 67], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 74, dur: 4, accent: true },
      { step: 4, midi: 79, dur: 4, vibrato: true },
      { step: 8, midi: 78, dur: 2 },
      { step: 10, midi: 79, dur: 2 },
      { step: 12, midi: 81, dur: 4, accent: true },
    ],
    harmony: [
      { step: 0, midi: 71, dur: 4 },
      { step: 4, midi: 74, dur: 4 },
      { step: 12, midi: 78, dur: 4 },
    ],
    drumPattern: 'town_soft',
  },
  // Bar 2: D/F#
  {
    section: 'A',
    chordName: 'D/F#',
    bass: townWalkingBass(42, 45, 43),
    arp: townHarpArp([54, 57, 62, 66], 'gentle'),
    chords: [
      { step: 0, midis: [54, 57, 62, 66], dur: 8 },
      { step: 8, midis: [57, 62, 66], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 78, dur: 6, accent: true, vibrato: true },
      { step: 6, midi: 74, dur: 2 },
      { step: 8, midi: 76, dur: 4 },
      { step: 12, midi: 74, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 74, dur: 6 },
      { step: 8, midi: 86, dur: 2 },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 78, dur: 4 },
    ],
    drumPattern: 'town_soft',
  },
  // Bar 3: Em7
  {
    section: 'A',
    chordName: 'Em7',
    bass: townWalkingBass(40, 47, 43),
    arp: townHarpArp([52, 55, 59, 62], 'gentle'),
    chords: [
      { step: 0, midis: [52, 55, 59, 62], dur: 8 },
      { step: 8, midis: [55, 59, 62, 64], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 71, dur: 4, accent: true },
      { step: 4, midi: 76, dur: 4, vibrato: true },
      { step: 8, midi: 74, dur: 2 },
      { step: 10, midi: 76, dur: 2 },
      { step: 12, midi: 79, dur: 4, accent: true },
    ],
    harmony: [
      { step: 0, midi: 67, dur: 4 },
      { step: 4, midi: 71, dur: 4 },
      { step: 12, midi: 76, dur: 4 },
    ],
    drumPattern: 'town_soft',
  },
  // Bar 4: Bm7 (gentle phrase turnaround + celesta sparkle answer)
  {
    section: 'A',
    chordName: 'Bm7',
    bass: townWalkingBass(47, 54, 50),
    arp: townHarpArp([54, 59, 62, 66], 'flowing'),
    chords: [
      { step: 0, midis: [54, 59, 62, 66], dur: 10 },
      { step: 10, midis: [57, 62, 66], dur: 6 },
    ],
    lead: [
      { step: 0, midi: 78, dur: 8, accent: true, vibrato: true },
      { step: 8, midi: 74, dur: 4 },
      { step: 12, midi: 71, dur: 3 },
      { step: 15, midi: 74, dur: 1 },
    ],
    harmony: [
      { step: 0, midi: 74, dur: 6 },
      { step: 8, midi: 83, dur: 2 },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 78, dur: 4 },
    ],
    drumPattern: 'town_soft',
  },
  // Bar 5: Cmaj7 (warm nostalgic IV lift)
  {
    section: 'A',
    chordName: 'Cmaj7',
    bass: townWalkingBass(48, 55, 52),
    arp: townHarpArp([55, 60, 64, 67], 'flowing'),
    chords: [
      { step: 0, midis: [55, 60, 64, 67], dur: 8 },
      { step: 8, midis: [60, 64, 67, 71], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 72, dur: 4, accent: true },
      { step: 4, midi: 76, dur: 4 },
      { step: 8, midi: 79, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 76, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 79, dur: 4 },
      { step: 4, midi: 84, dur: 4 },
      { step: 8, midi: 83, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    drumPattern: 'town_soft',
  },
  // Bar 6: G/B
  {
    section: 'A',
    chordName: 'G/B',
    bass: townWalkingBass(47, 50, 47),
    arp: townHarpArp([55, 59, 62, 67], 'flowing'),
    chords: [
      { step: 0, midis: [55, 59, 62, 67], dur: 8 },
      { step: 8, midis: [59, 62, 67], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 74, dur: 6, accent: true, vibrato: true },
      { step: 6, midi: 71, dur: 2 },
      { step: 8, midi: 74, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 71, dur: 6 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 83, dur: 4 },
    ],
    drumPattern: 'town_soft',
  },
  // Bar 7: Am7
  {
    section: 'A',
    chordName: 'Am7',
    bass: townWalkingBass(45, 52, 48),
    arp: townHarpArp([57, 60, 64, 67], 'flowing'),
    chords: [
      { step: 0, midis: [57, 60, 64, 67], dur: 8 },
      { step: 8, midis: [55, 60, 64, 69], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 81, dur: 4, accent: true },
      { step: 4, midi: 79, dur: 4 },
      { step: 8, midi: 76, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 76, dur: 4 },
      { step: 4, midi: 72, dur: 4 },
      { step: 8, midi: 84, dur: 4 },
      { step: 12, midi: 81, dur: 4 },
    ],
    drumPattern: 'town_soft',
  },
  // Bar 8: D7 (cheerful cadence pickup into Section B!)
  {
    section: 'A',
    chordName: 'D7',
    bass: [50, null, null, null, 45, null, 50, null, 54, null, 52, null, 50, null, 47, null],
    arp: [57, 60, 62, 66, 69, 66, 62, 60, 57, 62, 66, 69, 72, 69, 66, 62],
    chords: [
      { step: 0, midis: [54, 57, 60, 62], dur: 8 },
      { step: 8, midis: [57, 60, 62, 66], dur: 8, accent: true },
    ],
    lead: [
      { step: 0, midi: 78, dur: 8, accent: true, vibrato: true },
      { step: 8, midi: 74, dur: 4 },
      { step: 12, midi: 76, dur: 2 },
      { step: 14, midi: 78, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 72, dur: 8 },
      { step: 8, midi: 81, dur: 2 },
      { step: 10, midi: 84, dur: 2 },
      { step: 12, midi: 86, dur: 4 },
    ],
    drumPattern: 'town_fill',
  },

  // --- SECTION B (Bars 9-16): Breezy Pokémon Center Lift! ---
  // Bar 9: Cmaj7
  {
    section: 'B',
    chordName: 'Cmaj7',
    bass: townWalkingBass(48, 55, 52, true),
    arp: townHarpArp([60, 64, 67, 71], 'sparkle'),
    chords: [
      { step: 0, midis: [55, 60, 64, 67], dur: 6, accent: true },
      { step: 6, midis: [60, 64, 67, 71], dur: 6 },
      { step: 12, midis: [55, 60, 64, 67], dur: 4 },
    ],
    lead: [
      { step: 0, midi: 79, dur: 4, accent: true },
      { step: 4, midi: 84, dur: 4, accent: true, vibrato: true },
      { step: 8, midi: 83, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 76, dur: 4 },
      { step: 4, midi: 79, dur: 4 },
      { step: 8, midi: 88, dur: 2 },
      { step: 10, midi: 86, dur: 2 },
      { step: 12, midi: 84, dur: 4 },
    ],
    drumPattern: 'town_breezy',
  },
  // Bar 10: D7
  {
    section: 'B',
    chordName: 'D7',
    bass: townWalkingBass(50, 57, 54, true),
    arp: townHarpArp([57, 62, 66, 69], 'sparkle'),
    chords: [
      { step: 0, midis: [54, 57, 60, 62], dur: 6, accent: true },
      { step: 6, midis: [57, 60, 62, 66], dur: 6 },
      { step: 12, midis: [57, 62, 66], dur: 4 },
    ],
    lead: [
      { step: 0, midi: 81, dur: 6, accent: true, vibrato: true },
      { step: 6, midi: 78, dur: 2 },
      { step: 8, midi: 74, dur: 4 },
      { step: 12, midi: 78, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 78, dur: 6 },
      { step: 6, midi: 74, dur: 2 },
      { step: 8, midi: 86, dur: 4 },
      { step: 12, midi: 81, dur: 4 },
    ],
    drumPattern: 'town_breezy',
  },
  // Bar 11: Bm7
  {
    section: 'B',
    chordName: 'Bm7',
    bass: townWalkingBass(47, 54, 50, true),
    arp: townHarpArp([59, 62, 66, 69], 'sparkle'),
    chords: [
      { step: 0, midis: [54, 59, 62, 66], dur: 6, accent: true },
      { step: 6, midis: [59, 62, 66, 69], dur: 6 },
      { step: 12, midis: [54, 59, 62], dur: 4 },
    ],
    lead: [
      { step: 0, midi: 79, dur: 4, accent: true },
      { step: 4, midi: 78, dur: 4 },
      { step: 8, midi: 74, dur: 4 },
      { step: 12, midi: 78, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 74, dur: 4 },
      { step: 4, midi: 83, dur: 4 },
      { step: 8, midi: 81, dur: 4 },
      { step: 12, midi: 83, dur: 4 },
    ],
    drumPattern: 'town_breezy',
  },
  // Bar 12: Em7
  {
    section: 'B',
    chordName: 'Em7',
    bass: townWalkingBass(40, 47, 43, true),
    arp: townHarpArp([55, 59, 62, 67], 'sparkle'),
    chords: [
      { step: 0, midis: [52, 55, 59, 62], dur: 6, accent: true },
      { step: 6, midis: [55, 59, 62, 64], dur: 10 },
    ],
    lead: [
      { step: 0, midi: 76, dur: 8, accent: true, vibrato: true },
      { step: 8, midi: 71, dur: 4 },
      { step: 12, midi: 74, dur: 2 },
      { step: 14, midi: 76, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 79, dur: 4 },
      { step: 4, midi: 83, dur: 4 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 76, dur: 4 },
    ],
    drumPattern: 'town_breezy',
  },
  // Bar 13: Am7
  {
    section: 'B',
    chordName: 'Am7',
    bass: townWalkingBass(45, 52, 48, true),
    arp: townHarpArp([57, 60, 64, 67], 'sparkle'),
    chords: [
      { step: 0, midis: [57, 60, 64, 67], dur: 6, accent: true },
      { step: 6, midis: [55, 60, 64, 69], dur: 6 },
      { step: 12, midis: [57, 60, 64], dur: 4 },
    ],
    lead: [
      { step: 0, midi: 76, dur: 4, accent: true },
      { step: 4, midi: 79, dur: 4 },
      { step: 8, midi: 81, dur: 4, accent: true },
      { step: 12, midi: 79, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 72, dur: 4 },
      { step: 4, midi: 76, dur: 4 },
      { step: 8, midi: 84, dur: 4 },
      { step: 12, midi: 81, dur: 4 },
    ],
    drumPattern: 'town_breezy',
  },
  // Bar 14: D7
  {
    section: 'B',
    chordName: 'D7',
    bass: townWalkingBass(50, 57, 52, true),
    arp: townHarpArp([57, 60, 62, 66], 'sparkle'),
    chords: [
      { step: 0, midis: [54, 57, 60, 62], dur: 6, accent: true },
      { step: 6, midis: [57, 60, 62, 66], dur: 10 },
    ],
    lead: [
      { step: 0, midi: 78, dur: 4, accent: true },
      { step: 4, midi: 81, dur: 4 },
      { step: 8, midi: 86, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 81, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 74, dur: 4 },
      { step: 4, midi: 78, dur: 4 },
      { step: 8, midi: 81, dur: 4 },
      { step: 12, midi: 86, dur: 4 },
    ],
    drumPattern: 'town_breezy',
  },
  // Bar 15: Gmaj7
  {
    section: 'B',
    chordName: 'Gmaj7',
    bass: townWalkingBass(43, 50, 47, true),
    arp: townHarpArp([55, 59, 62, 67], 'sparkle'),
    chords: [
      { step: 0, midis: [55, 59, 62, 66], dur: 8, accent: true },
      { step: 8, midis: [59, 62, 67, 71], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 79, dur: 6, accent: true, vibrato: true },
      { step: 6, midi: 76, dur: 2 },
      { step: 8, midi: 74, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 83, dur: 6 },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 83, dur: 4 },
    ],
    drumPattern: 'town_breezy',
  },
  // Bar 16: G7 (warm dominant lift into Section C Horizon Bridge!)
  {
    section: 'B',
    chordName: 'G7',
    bass: [43, null, null, null, 47, null, 50, null, 53, null, 50, null, 47, null, 45, null],
    arp: townHarpArp([55, 59, 62, 65], 'sparkle'),
    chords: [
      { step: 0, midis: [55, 59, 62, 65], dur: 8, accent: true },
      { step: 8, midis: [59, 62, 65, 67], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 83, dur: 6, accent: true, vibrato: true },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 81, dur: 2 },
      { step: 14, midi: 83, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 77, dur: 6 },
      { step: 8, midi: 86, dur: 4 },
      { step: 12, midi: 83, dur: 4 },
    ],
    drumPattern: 'town_fill',
  },

  // --- SECTION C (Bars 17-24): Heartwarming Horizon Climax & Home Turnaround ---
  // Bar 17: Cmaj7 (soaring climax peak!)
  {
    section: 'C',
    chordName: 'Cmaj7',
    bass: townWalkingBass(48, 55, 52, true),
    arp: townHarpArp([60, 64, 67, 71], 'sparkle'),
    chords: [
      { step: 0, midis: [55, 60, 64, 67], dur: 8, accent: true },
      { step: 8, midis: [60, 64, 67, 71], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 84, dur: 6, accent: true, vibrato: true },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 84, dur: 4, accent: true },
    ],
    harmony: [
      { step: 0, midi: 79, dur: 6 },
      { step: 6, midi: 76, dur: 2 },
      { step: 8, midi: 76, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    drumPattern: 'town_climax',
  },
  // Bar 18: Cm6 (classic nostalgic minor-iv borrowed chord — pure JRPG warmth!)
  {
    section: 'C',
    chordName: 'Cm6',
    bass: townWalkingBass(48, 55, 51, true),
    arp: townHarpArp([60, 63, 67, 69], 'sparkle'),
    chords: [
      { step: 0, midis: [55, 60, 63, 69], dur: 8, accent: true },
      { step: 8, midis: [60, 63, 67, 69], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 87, dur: 6, accent: true, vibrato: true },
      { step: 6, midi: 84, dur: 2 },
      { step: 8, midi: 81, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 81, dur: 6 },
      { step: 6, midi: 79, dur: 2 },
      { step: 8, midi: 75, dur: 4 },
      { step: 12, midi: 75, dur: 4 },
    ],
    drumPattern: 'town_climax',
  },
  // Bar 19: Gmaj7/B (radiant home glow)
  {
    section: 'C',
    chordName: 'Gmaj7/B',
    bass: townWalkingBass(47, 50, 45, true),
    arp: townHarpArp([59, 62, 66, 67], 'sparkle'),
    chords: [
      { step: 0, midis: [55, 59, 62, 66], dur: 8, accent: true },
      { step: 8, midis: [59, 62, 66, 67], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 83, dur: 6, accent: true, vibrato: true },
      { step: 6, midi: 79, dur: 2 },
      { step: 8, midi: 74, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 79, dur: 6 },
      { step: 6, midi: 74, dur: 2 },
      { step: 8, midi: 86, dur: 4 },
      { step: 12, midi: 83, dur: 4 },
    ],
    drumPattern: 'town_climax',
  },
  // Bar 20: E7 (expressive secondary dominant -> Am7)
  {
    section: 'C',
    chordName: 'E7',
    bass: townWalkingBass(40, 47, 44, true),
    arp: townHarpArp([56, 59, 62, 64], 'sparkle'),
    chords: [
      { step: 0, midis: [52, 56, 59, 62], dur: 8, accent: true },
      { step: 8, midis: [56, 59, 62, 64], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 80, dur: 6, accent: true, vibrato: true },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 86, dur: 4, accent: true },
      { step: 12, midi: 83, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 76, dur: 6 },
      { step: 8, midi: 80, dur: 4 },
      { step: 12, midi: 76, dur: 4 },
    ],
    drumPattern: 'town_climax',
  },
  // Bar 21: Am7
  {
    section: 'C',
    chordName: 'Am7',
    bass: townWalkingBass(45, 52, 48, true),
    arp: townHarpArp([57, 60, 64, 67], 'sparkle'),
    chords: [
      { step: 0, midis: [57, 60, 64, 67], dur: 8, accent: true },
      { step: 8, midis: [60, 64, 67, 69], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 84, dur: 4, accent: true },
      { step: 4, midi: 81, dur: 4 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 76, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 79, dur: 4 },
      { step: 4, midi: 76, dur: 4 },
      { step: 8, midi: 84, dur: 4 },
      { step: 12, midi: 81, dur: 4 },
    ],
    drumPattern: 'town_climax',
  },
  // Bar 22: D9 (sweet jazz-town dominant)
  {
    section: 'C',
    chordName: 'D9',
    bass: townWalkingBass(50, 57, 54, true),
    arp: townHarpArp([57, 60, 64, 66], 'sparkle'),
    chords: [
      { step: 0, midis: [54, 57, 60, 64], dur: 8, accent: true },
      { step: 8, midis: [57, 60, 62, 66], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 78, dur: 4, accent: true },
      { step: 4, midi: 81, dur: 4 },
      { step: 8, midi: 86, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 84, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 74, dur: 4 },
      { step: 4, midi: 78, dur: 4 },
      { step: 8, midi: 81, dur: 4 },
      { step: 12, midi: 78, dur: 4 },
    ],
    drumPattern: 'town_climax',
  },
  // Bar 23: Gmaj7 -> C/G (warm peaceful resolution)
  {
    section: 'C',
    chordName: 'Gmaj7',
    bass: [43, null, null, null, 47, null, 50, null, 48, null, null, null, 47, null, 43, null],
    arp: [55, null, 59, 62, 67, null, 62, 59, 60, null, 64, 67, 72, null, 67, 64],
    chords: [
      { step: 0, midis: [55, 59, 62, 66], dur: 8, accent: true },
      { step: 8, midis: [55, 60, 64, 67], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 79, dur: 8, accent: true, vibrato: true },
      { step: 8, midi: 76, dur: 4 },
      { step: 12, midi: 74, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 83, dur: 4 },
      { step: 4, midi: 86, dur: 4 },
      { step: 8, midi: 84, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    drumPattern: 'town_soft',
  },
  // Bar 24: G -> D7sus4 -> D7 gentle walking turnaround back to Bar 1!
  {
    section: 'C',
    chordName: 'D7',
    bass: [43, null, null, null, 47, null, null, null, 50, null, 45, null, 50, null, 54, null],
    arp: [55, null, 59, 62, 67, null, 62, null, 57, 62, 67, 66, 62, 66, 69, null],
    chords: [
      { step: 0, midis: [55, 59, 62, 67], dur: 8 },
      { step: 8, midis: [57, 60, 62, 66], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 79, dur: 10, accent: true, vibrato: true },
      { step: 10, midi: 74, dur: 2 },
      { step: 12, midi: 71, dur: 2 },
      { step: 14, midi: 72, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 83, dur: 8 },
      { step: 8, midi: 81, dur: 4 },
      { step: 12, midi: 78, dur: 4 },
    ],
    drumPattern: 'town_fill',
  },
];

export const LOBBY_SCORE: BgmTrackScore = {
  id: 'lobby',
  title: 'Sunlit Memory Town',
  bpm: 116,
  keySignature: 'G Major',
  stepsPerBar: STEPS_PER_BAR,
  introBars: 0,
  loopStartStep: 0,
  totalSteps: LOBBY_BARS.length * STEPS_PER_BAR,
  sections: ['A', 'B', 'C'],
  instrumentLayers: [
    'Flute/Ocarina Lead (Detuned + Vibrato)',
    'Celesta Counter-Melody',
    'Harp 16th Arpeggio',
    'Electric Piano Chords',
    'Melodic Walking Bass & Soft Town Groove',
  ],
  bars: LOBBY_BARS,
};

// =========================================================================
// 2. NORMAL BATTLE BGM — "Rival Clash!"
//    E Minor | 156 BPM | 2-bar Intro + 24-bar Loop (A: 3-10, B: 11-18, C: 19-26)
//    Pokémon Rival / Gym Leader Battle — Hoenn Brass + DS Rock-RPG Drive
// =========================================================================

const BATTLE_INTRO_BARS: ScoreBar[] = [
  // Intro Bar 1: Flashing Pokémon Encounter Riff in E Minor!
  {
    section: 'intro',
    chordName: 'Em',
    bass: [40, null, 40, null, 43, null, 45, null, 47, null, 45, null, 43, null, 42, null],
    arp: [64, 67, 71, 76, 71, 67, 64, 71, 67, 71, 74, 79, 74, 71, 67, 71],
    chords: [
      { step: 0, midis: [52, 55, 59], dur: 4, accent: true },
      { step: 8, midis: [55, 59, 62], dur: 4, accent: true },
    ],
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
    harmony: [
      { step: 0, midi: 71, dur: 2 },
      { step: 4, midi: 76, dur: 2 },
      { step: 8, midi: 79, dur: 2 },
      { step: 12, midi: 76, dur: 4 },
    ],
    drumPattern: 'battle_intro',
    crashOnDownbeat: true,
  },
  // Intro Bar 2: Ascending B7 Fanfare + Tom/Snare Roll into Section A!
  {
    section: 'intro',
    chordName: 'B7',
    bass: [47, null, 59, null, 47, null, 59, null, 47, 47, 51, null, 54, null, 59, 59],
    arp: [59, 63, 66, 71, 66, 71, 75, 78, 71, 75, 78, 83, 78, 83, 87, 83],
    chords: [
      { step: 0, midis: [47, 51, 54, 57], dur: 6, accent: true },
      { step: 8, midis: [51, 54, 57, 59], dur: 4, accent: true },
      { step: 12, midis: [54, 57, 59, 63], dur: 4, accent: true },
    ],
    lead: [
      { step: 0, midi: 76, dur: 2, accent: true },
      { step: 2, midi: 79, dur: 2 },
      { step: 4, midi: 83, dur: 2, accent: true },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 78, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 81, dur: 2, accent: true },
    ],
    harmony: [
      { step: 0, midi: 71, dur: 4 },
      { step: 4, midi: 78, dur: 4 },
      { step: 8, midi: 75, dur: 4 },
      { step: 12, midi: 78, dur: 4 },
    ],
    drumPattern: 'battle_fill_big',
  },
];

const BATTLE_LOOP_BARS: ScoreBar[] = [
  // --- SECTION A (Bars 3-10): Urgent Driving Trainer Theme ---
  // Bar 3: Em
  {
    section: 'A',
    chordName: 'Em',
    bass: battleGallopBass(40, 47, 45),
    arp: battleArp([64, 67, 71, 76], 'wave'),
    chords: [
      { step: 0, midis: [52, 55, 59], dur: 4, accent: true },
      { step: 6, midis: [52, 55, 59], dur: 2 },
      { step: 12, midis: [55, 59, 64], dur: 4 },
    ],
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
    harmony: [
      { step: 0, midi: 79, dur: 4 },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 76, dur: 2 },
      { step: 14, midi: 71, dur: 2 },
    ],
    drumPattern: 'battle_drive',
    crashOnDownbeat: true,
  },
  // Bar 4: D/F#
  {
    section: 'A',
    chordName: 'D/F#',
    bass: battleGallopBass(42, 45, 43),
    arp: battleArp([62, 66, 69, 74], 'wave'),
    chords: [
      { step: 0, midis: [54, 57, 62], dur: 4, accent: true },
      { step: 8, midis: [54, 57, 62], dur: 4 },
    ],
    lead: [
      { step: 0, midi: 81, dur: 3, accent: true },
      { step: 3, midi: 78, dur: 1 },
      { step: 4, midi: 81, dur: 2 },
      { step: 6, midi: 86, dur: 2, accent: true },
      { step: 8, midi: 81, dur: 4, vibrato: true },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 78, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 78, dur: 4 },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 74, dur: 2 },
      { step: 10, midi: 76, dur: 2 },
      { step: 12, midi: 78, dur: 4 },
    ],
    drumPattern: 'battle_drive',
  },
  // Bar 5: C
  {
    section: 'A',
    chordName: 'C',
    bass: battleGallopBass(36, 43, 40),
    arp: battleArp([60, 64, 67, 72], 'rise'),
    chords: [
      { step: 0, midis: [48, 52, 55], dur: 4, accent: true },
      { step: 6, midis: [48, 52, 55], dur: 2 },
      { step: 12, midis: [52, 55, 60], dur: 4 },
    ],
    lead: [
      { step: 0, midi: 76, dur: 3, accent: true },
      { step: 3, midi: 72, dur: 1 },
      { step: 4, midi: 76, dur: 2 },
      { step: 6, midi: 79, dur: 2, accent: true },
      { step: 8, midi: 84, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 83, dur: 2 },
      { step: 14, midi: 79, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 72, dur: 4 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 76, dur: 2 },
    ],
    drumPattern: 'battle_drive',
  },
  // Bar 6: D (soaring climb + crisp mid-section fill!)
  {
    section: 'A',
    chordName: 'D',
    bass: battleGallopBass(38, 45, 42, 'sync'),
    arp: battleArp([62, 66, 69, 74], 'rise'),
    chords: [
      { step: 0, midis: [50, 54, 57], dur: 4, accent: true },
      { step: 6, midis: [50, 54, 57], dur: 4, accent: true },
    ],
    lead: [
      { step: 0, midi: 81, dur: 3, accent: true },
      { step: 3, midi: 78, dur: 1 },
      { step: 4, midi: 81, dur: 2 },
      { step: 6, midi: 86, dur: 4, accent: true, vibrato: true },
      { step: 10, midi: 83, dur: 2 },
      { step: 12, midi: 81, dur: 2 },
      { step: 14, midi: 78, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 78, dur: 4 },
      { step: 6, midi: 81, dur: 4 },
      { step: 10, midi: 79, dur: 2 },
      { step: 12, midi: 78, dur: 2 },
      { step: 14, midi: 74, dur: 2 },
    ],
    drumPattern: 'battle_fill',
  },
  // Bar 7: Em (higher heroic restatement!)
  {
    section: 'A',
    chordName: 'Em',
    bass: battleGallopBass(40, 47, 43),
    arp: battleArp([64, 67, 71, 76], 'pulse'),
    chords: [
      { step: 0, midis: [52, 55, 59], dur: 4, accent: true },
      { step: 8, midis: [55, 59, 64], dur: 4, accent: true },
    ],
    lead: [
      { step: 0, midi: 88, dur: 3, accent: true, vibrato: true },
      { step: 3, midi: 86, dur: 1 },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 86, dur: 2 },
      { step: 8, midi: 88, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 83, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 83, dur: 3 },
      { step: 3, midi: 83, dur: 1 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 83, dur: 4 },
      { step: 12, midi: 83, dur: 2 },
      { step: 14, midi: 79, dur: 2 },
    ],
    drumPattern: 'battle_drive',
    crashOnDownbeat: true,
  },
  // Bar 8: G
  {
    section: 'A',
    chordName: 'G',
    bass: battleGallopBass(43, 50, 47),
    arp: battleArp([67, 71, 74, 79], 'pulse'),
    chords: [
      { step: 0, midis: [55, 59, 62], dur: 4, accent: true },
      { step: 6, midis: [55, 59, 62], dur: 2 },
      { step: 12, midis: [55, 59, 62], dur: 4 },
    ],
    lead: [
      { step: 0, midi: 86, dur: 3, accent: true },
      { step: 3, midi: 83, dur: 1 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 86, dur: 2, accent: true },
      { step: 10, midi: 83, dur: 2 },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 83, dur: 4 },
      { step: 4, midi: 74, dur: 2 },
      { step: 6, midi: 79, dur: 2 },
      { step: 8, midi: 83, dur: 4 },
      { step: 12, midi: 74, dur: 4 },
    ],
    drumPattern: 'battle_drive',
  },
  // Bar 9: Am
  {
    section: 'A',
    chordName: 'Am',
    bass: battleGallopBass(45, 52, 48),
    arp: battleArp([60, 64, 69, 72], 'wave'),
    chords: [
      { step: 0, midis: [57, 60, 64], dur: 4, accent: true },
      { step: 8, midis: [57, 60, 64], dur: 4 },
    ],
    lead: [
      { step: 0, midi: 84, dur: 3, accent: true },
      { step: 3, midi: 81, dur: 1 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 76, dur: 2 },
      { step: 8, midi: 81, dur: 4, vibrato: true },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 76, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 81, dur: 4 },
      { step: 4, midi: 76, dur: 2 },
      { step: 6, midi: 72, dur: 2 },
      { step: 8, midi: 76, dur: 4 },
      { step: 12, midi: 72, dur: 4 },
    ],
    drumPattern: 'battle_drive',
  },
  // Bar 10: B7 (dramatic Section A -> B transition fill!)
  {
    section: 'A',
    chordName: 'B7',
    bass: [47, null, 59, null, 47, null, 59, null, 47, 47, 51, null, 54, null, 59, null],
    arp: battleArp([59, 63, 66, 71], 'rise'),
    chords: [
      { step: 0, midis: [47, 51, 54, 57], dur: 6, accent: true },
      { step: 8, midis: [51, 54, 57, 59], dur: 4, accent: true },
      { step: 12, midis: [54, 57, 59, 63], dur: 4, accent: true },
    ],
    lead: [
      { step: 0, midi: 78, dur: 6, accent: true, vibrato: true },
      { step: 6, midi: 75, dur: 2 },
      { step: 8, midi: 78, dur: 2 },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 83, dur: 4, accent: true },
    ],
    harmony: [
      { step: 0, midi: 75, dur: 6 },
      { step: 6, midi: 71, dur: 2 },
      { step: 8, midi: 75, dur: 2 },
      { step: 10, midi: 78, dur: 2 },
      { step: 12, midi: 79, dur: 4 },
    ],
    drumPattern: 'battle_fill_big',
  },

  // --- SECTION B (Bars 11-18): Rising Tension / Pre-Chorus ---
  // Bar 11: Cmaj7
  {
    section: 'B',
    chordName: 'Cmaj7',
    bass: battleGallopBass(36, 43, 40, 'sync'),
    arp: battleArp([60, 64, 67, 71], 'rise'),
    chords: [
      { step: 0, midis: [48, 52, 55, 59], dur: 4, accent: true },
      { step: 6, midis: [48, 52, 55, 59], dur: 2, accent: true },
      { step: 10, midis: [48, 52, 55, 59], dur: 2 },
      { step: 12, midis: [52, 55, 59, 60], dur: 4, accent: true },
    ],
    lead: [
      { step: 0, midi: 84, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 79, dur: 2 },
      { step: 8, midi: 76, dur: 3 },
      { step: 11, midi: 79, dur: 1 },
      { step: 12, midi: 84, dur: 4, accent: true },
    ],
    harmony: [
      { step: 0, midi: 79, dur: 4 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 76, dur: 2 },
      { step: 8, midi: 72, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    drumPattern: 'battle_build',
    crashOnDownbeat: true,
  },
  // Bar 12: D
  {
    section: 'B',
    chordName: 'D',
    bass: battleGallopBass(38, 45, 42, 'sync'),
    arp: battleArp([62, 66, 69, 74], 'rise'),
    chords: [
      { step: 0, midis: [50, 54, 57], dur: 4, accent: true },
      { step: 6, midis: [50, 54, 57], dur: 2, accent: true },
      { step: 12, midis: [54, 57, 62], dur: 4, accent: true },
    ],
    lead: [
      { step: 0, midi: 86, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 84, dur: 2 },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 78, dur: 3 },
      { step: 11, midi: 81, dur: 1 },
      { step: 12, midi: 86, dur: 4, accent: true },
    ],
    harmony: [
      { step: 0, midi: 81, dur: 4 },
      { step: 4, midi: 81, dur: 2 },
      { step: 6, midi: 78, dur: 2 },
      { step: 8, midi: 74, dur: 4 },
      { step: 12, midi: 81, dur: 4 },
    ],
    drumPattern: 'battle_build',
  },
  // Bar 13: Bm7
  {
    section: 'B',
    chordName: 'Bm7',
    bass: battleGallopBass(47, 54, 50, 'sync'),
    arp: battleArp([59, 62, 66, 71], 'pulse'),
    chords: [
      { step: 0, midis: [47, 50, 54, 57], dur: 4, accent: true },
      { step: 6, midis: [47, 50, 54, 57], dur: 2 },
      { step: 12, midis: [50, 54, 59], dur: 4 },
    ],
    lead: [
      { step: 0, midi: 83, dur: 3, accent: true },
      { step: 3, midi: 86, dur: 1 },
      { step: 4, midi: 88, dur: 2, accent: true },
      { step: 6, midi: 86, dur: 2 },
      { step: 8, midi: 83, dur: 4, vibrato: true },
      { step: 12, midi: 78, dur: 2 },
      { step: 14, midi: 83, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 78, dur: 4 },
      { step: 4, midi: 83, dur: 4 },
      { step: 8, midi: 78, dur: 4 },
      { step: 12, midi: 74, dur: 4 },
    ],
    drumPattern: 'battle_build',
  },
  // Bar 14: Em7 (call-and-response soaring phrase)
  {
    section: 'B',
    chordName: 'Em7',
    bass: battleGallopBass(40, 47, 43, 'sync'),
    arp: battleArp([64, 67, 71, 76], 'pulse'),
    chords: [
      { step: 0, midis: [52, 55, 59, 62], dur: 6, accent: true },
      { step: 8, midis: [55, 59, 62, 64], dur: 6 },
    ],
    lead: [
      { step: 0, midi: 88, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 86, dur: 2 },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 83, dur: 2 },
      { step: 14, midi: 79, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 83, dur: 4 },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 79, dur: 2 },
      { step: 8, midi: 76, dur: 4 },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 76, dur: 2 },
    ],
    drumPattern: 'battle_fill',
  },
  // Bar 15: Am7
  {
    section: 'B',
    chordName: 'Am7',
    bass: battleGallopBass(45, 52, 48, 'climax'),
    arp: battleArp([60, 64, 69, 72], 'rise'),
    chords: [
      { step: 0, midis: [57, 60, 64, 67], dur: 4, accent: true },
      { step: 6, midis: [57, 60, 64, 67], dur: 4, accent: true },
      { step: 12, midis: [57, 60, 64], dur: 4 },
    ],
    lead: [
      { step: 0, midi: 81, dur: 2, accent: true },
      { step: 2, midi: 84, dur: 2 },
      { step: 4, midi: 88, dur: 4, accent: true, vibrato: true },
      { step: 8, midi: 84, dur: 2 },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 76, dur: 2 },
      { step: 2, midi: 81, dur: 2 },
      { step: 4, midi: 84, dur: 4 },
      { step: 8, midi: 81, dur: 2 },
      { step: 10, midi: 76, dur: 2 },
      { step: 12, midi: 72, dur: 4 },
    ],
    drumPattern: 'battle_build',
  },
  // Bar 16: B7
  {
    section: 'B',
    chordName: 'B7',
    bass: battleGallopBass(47, 54, 51, 'climax'),
    arp: battleArp([59, 63, 66, 71], 'rise'),
    chords: [
      { step: 0, midis: [47, 51, 54, 57], dur: 4, accent: true },
      { step: 8, midis: [51, 54, 57, 59], dur: 4, accent: true },
    ],
    lead: [
      { step: 0, midi: 83, dur: 3, accent: true },
      { step: 3, midi: 78, dur: 1 },
      { step: 4, midi: 75, dur: 2 },
      { step: 6, midi: 78, dur: 2 },
      { step: 8, midi: 83, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 87, dur: 4, accent: true },
    ],
    harmony: [
      { step: 0, midi: 78, dur: 4 },
      { step: 4, midi: 71, dur: 2 },
      { step: 6, midi: 75, dur: 2 },
      { step: 8, midi: 78, dur: 4 },
      { step: 12, midi: 83, dur: 4 },
    ],
    drumPattern: 'battle_build',
  },
  // Bar 17: C -> D accelerating sprint!
  {
    section: 'B',
    chordName: 'C/D',
    bass: [36, 36, 48, null, 36, null, 48, 36, 38, 38, 50, null, 38, null, 50, 38],
    arp: [60, 64, 67, 72, 67, 64, 60, 67, 62, 66, 69, 74, 69, 66, 62, 69],
    chords: [
      { step: 0, midis: [48, 52, 55], dur: 4, accent: true },
      { step: 8, midis: [50, 54, 57], dur: 4, accent: true },
    ],
    lead: [
      { step: 0, midi: 84, dur: 2, accent: true },
      { step: 2, midi: 79, dur: 2 },
      { step: 4, midi: 84, dur: 2 },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 86, dur: 2, accent: true },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 88, dur: 2, accent: true },
    ],
    harmony: [
      { step: 0, midi: 79, dur: 4 },
      { step: 4, midi: 79, dur: 4 },
      { step: 8, midi: 81, dur: 4 },
      { step: 12, midi: 83, dur: 4 },
    ],
    drumPattern: 'battle_build',
  },
  // Bar 18: B7 huge buildup into Climax Chorus!!
  {
    section: 'B',
    chordName: 'B7',
    bass: [47, 47, 59, null, 47, 47, 59, null, 47, 51, 54, 57, 59, 59, 54, 51],
    arp: [59, 63, 66, 71, 63, 66, 71, 75, 66, 71, 75, 78, 71, 75, 78, 83],
    chords: [
      { step: 0, midis: [47, 51, 54, 57], dur: 4, accent: true },
      { step: 4, midis: [47, 51, 54, 57], dur: 4, accent: true },
      { step: 8, midis: [51, 54, 57, 59], dur: 4, accent: true },
      { step: 12, midis: [54, 57, 59, 63], dur: 4, accent: true },
    ],
    lead: [
      { step: 0, midi: 87, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 87, dur: 2 },
      { step: 8, midi: 90, dur: 4, accent: true },
      { step: 12, midi: 87, dur: 2 },
      { step: 14, midi: 83, dur: 2, accent: true },
    ],
    harmony: [
      { step: 0, midi: 83, dur: 4 },
      { step: 4, midi: 78, dur: 4 },
      { step: 8, midi: 83, dur: 4 },
      { step: 12, midi: 81, dur: 4 },
    ],
    drumPattern: 'battle_fill_big',
  },

  // --- SECTION C / CLIMAX (Bars 19-26): Soaring Dual-Lead Gym Leader Chorus! ---
  // Bar 19: C (crash + full soaring duet in 3rds!)
  {
    section: 'C',
    chordName: 'C',
    bass: battleGallopBass(36, 43, 40, 'climax'),
    arp: battleArp([60, 64, 67, 72], 'rise'),
    chords: [
      { step: 0, midis: [48, 52, 55, 60], dur: 6, accent: true },
      { step: 8, midis: [52, 55, 60, 64], dur: 6, accent: true },
    ],
    lead: [
      { step: 0, midi: 88, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 84, dur: 2 },
      { step: 6, midi: 88, dur: 2 },
      { step: 8, midi: 91, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 88, dur: 2 },
      { step: 14, midi: 84, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 84, dur: 4, accent: true },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 84, dur: 2 },
      { step: 8, midi: 88, dur: 4, accent: true },
      { step: 12, midi: 84, dur: 2 },
      { step: 14, midi: 79, dur: 2 },
    ],
    drumPattern: 'battle_climax',
    crashOnDownbeat: true,
  },
  // Bar 20: D
  {
    section: 'C',
    chordName: 'D',
    bass: battleGallopBass(38, 45, 42, 'climax'),
    arp: battleArp([62, 66, 69, 74], 'rise'),
    chords: [
      { step: 0, midis: [50, 54, 57, 62], dur: 6, accent: true },
      { step: 8, midis: [54, 57, 62, 66], dur: 6, accent: true },
    ],
    lead: [
      { step: 0, midi: 90, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 86, dur: 2 },
      { step: 6, midi: 90, dur: 2 },
      { step: 8, midi: 93, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 90, dur: 2 },
      { step: 14, midi: 86, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 86, dur: 4, accent: true },
      { step: 4, midi: 81, dur: 2 },
      { step: 6, midi: 86, dur: 2 },
      { step: 8, midi: 90, dur: 4, accent: true },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    drumPattern: 'battle_climax',
  },
  // Bar 21: Em (triumphant peak!)
  {
    section: 'C',
    chordName: 'Em',
    bass: battleGallopBass(40, 47, 45, 'climax'),
    arp: battleArp([64, 67, 71, 76], 'pulse'),
    chords: [
      { step: 0, midis: [52, 55, 59, 64], dur: 6, accent: true },
      { step: 8, midis: [55, 59, 64], dur: 6, accent: true },
    ],
    lead: [
      { step: 0, midi: 91, dur: 3, accent: true },
      { step: 3, midi: 90, dur: 1 },
      { step: 4, midi: 88, dur: 4, accent: true, vibrato: true },
      { step: 8, midi: 83, dur: 2 },
      { step: 10, midi: 86, dur: 2 },
      { step: 12, midi: 88, dur: 4, accent: true },
    ],
    harmony: [
      { step: 0, midi: 88, dur: 3 },
      { step: 3, midi: 86, dur: 1 },
      { step: 4, midi: 83, dur: 4 },
      { step: 8, midi: 79, dur: 2 },
      { step: 10, midi: 83, dur: 2 },
      { step: 12, midi: 83, dur: 4 },
    ],
    drumPattern: 'battle_climax',
    crashOnDownbeat: true,
  },
  // Bar 22: G
  {
    section: 'C',
    chordName: 'G',
    bass: battleGallopBass(43, 50, 47, 'climax'),
    arp: battleArp([67, 71, 74, 79], 'pulse'),
    chords: [
      { step: 0, midis: [55, 59, 62, 67], dur: 6, accent: true },
      { step: 8, midis: [59, 62, 67], dur: 6 },
    ],
    lead: [
      { step: 0, midi: 86, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 79, dur: 2 },
      { step: 8, midi: 83, dur: 4 },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 83, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 83, dur: 4 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 74, dur: 2 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 83, dur: 2 },
      { step: 14, midi: 79, dur: 2 },
    ],
    drumPattern: 'battle_fill',
  },
  // Bar 23: Am
  {
    section: 'C',
    chordName: 'Am',
    bass: battleGallopBass(45, 52, 48, 'climax'),
    arp: battleArp([60, 64, 69, 72], 'rise'),
    chords: [
      { step: 0, midis: [57, 60, 64], dur: 6, accent: true },
      { step: 8, midis: [57, 60, 64, 69], dur: 6 },
    ],
    lead: [
      { step: 0, midi: 84, dur: 3, accent: true },
      { step: 3, midi: 88, dur: 1 },
      { step: 4, midi: 91, dur: 4, accent: true, vibrato: true },
      { step: 8, midi: 88, dur: 2 },
      { step: 10, midi: 84, dur: 2 },
      { step: 12, midi: 81, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 81, dur: 3 },
      { step: 3, midi: 84, dur: 1 },
      { step: 4, midi: 88, dur: 4 },
      { step: 8, midi: 84, dur: 2 },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 76, dur: 4 },
    ],
    drumPattern: 'battle_climax',
  },
  // Bar 24: Bm
  {
    section: 'C',
    chordName: 'Bm',
    bass: battleGallopBass(47, 54, 50, 'climax'),
    arp: battleArp([59, 62, 66, 71], 'rise'),
    chords: [
      { step: 0, midis: [47, 50, 54], dur: 6, accent: true },
      { step: 8, midis: [50, 54, 59], dur: 6 },
    ],
    lead: [
      { step: 0, midi: 83, dur: 3, accent: true },
      { step: 3, midi: 86, dur: 1 },
      { step: 4, midi: 90, dur: 4, accent: true, vibrato: true },
      { step: 8, midi: 86, dur: 2 },
      { step: 10, midi: 83, dur: 2 },
      { step: 12, midi: 78, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 78, dur: 3 },
      { step: 3, midi: 83, dur: 1 },
      { step: 4, midi: 86, dur: 4 },
      { step: 8, midi: 83, dur: 2 },
      { step: 10, midi: 78, dur: 2 },
      { step: 12, midi: 74, dur: 4 },
    ],
    drumPattern: 'battle_climax',
  },
  // Bar 25: C -> D double-time surge
  {
    section: 'C',
    chordName: 'C/D',
    bass: [36, 36, 48, null, 36, null, 48, 36, 38, 38, 50, null, 38, null, 50, 38],
    arp: [60, 64, 67, 72, 67, 64, 60, 67, 62, 66, 69, 74, 69, 66, 62, 69],
    chords: [
      { step: 0, midis: [48, 52, 55, 60], dur: 4, accent: true },
      { step: 8, midis: [50, 54, 57, 62], dur: 4, accent: true },
    ],
    lead: [
      { step: 0, midi: 84, dur: 2, accent: true },
      { step: 2, midi: 88, dur: 2 },
      { step: 4, midi: 84, dur: 2 },
      { step: 6, midi: 79, dur: 2 },
      { step: 8, midi: 86, dur: 2, accent: true },
      { step: 10, midi: 90, dur: 2 },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 88, dur: 2, accent: true },
    ],
    harmony: [
      { step: 0, midi: 79, dur: 2 },
      { step: 2, midi: 84, dur: 2 },
      { step: 4, midi: 79, dur: 4 },
      { step: 8, midi: 81, dur: 2 },
      { step: 10, midi: 86, dur: 2 },
      { step: 12, midi: 81, dur: 2 },
      { step: 14, midi: 83, dur: 2 },
    ],
    drumPattern: 'battle_climax',
  },
  // Bar 26: B7 explosive turnaround back to Section A!
  {
    section: 'C',
    chordName: 'B7',
    bass: [47, 47, 59, null, 47, 47, 59, null, 47, 51, 54, 57, 59, 59, 47, 47],
    arp: [59, 63, 66, 71, 63, 66, 71, 75, 66, 71, 75, 78, 71, 75, 78, 83],
    chords: [
      { step: 0, midis: [47, 51, 54, 57], dur: 6, accent: true },
      { step: 8, midis: [51, 54, 57, 59], dur: 4, accent: true },
      { step: 12, midis: [54, 57, 59, 63], dur: 4, accent: true },
    ],
    lead: [
      { step: 0, midi: 87, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 78, dur: 2 },
      { step: 8, midi: 83, dur: 2 },
      { step: 10, midi: 86, dur: 2 },
      { step: 12, midi: 87, dur: 2, accent: true },
      { step: 14, midi: 83, dur: 2, accent: true },
    ],
    harmony: [
      { step: 0, midi: 83, dur: 4 },
      { step: 4, midi: 78, dur: 4 },
      { step: 8, midi: 78, dur: 2 },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 83, dur: 4 },
    ],
    drumPattern: 'battle_fill_big',
  },
];

const BATTLE_ALL_BARS = [...BATTLE_INTRO_BARS, ...BATTLE_LOOP_BARS];

export const BATTLE_SCORE: BgmTrackScore = {
  id: 'battle',
  title: 'Rival Clash!',
  bpm: 156,
  keySignature: 'E Minor',
  stepsPerBar: STEPS_PER_BAR,
  introBars: BATTLE_INTRO_BARS.length,
  loopStartStep: BATTLE_INTRO_BARS.length * STEPS_PER_BAR,
  totalSteps: BATTLE_ALL_BARS.length * STEPS_PER_BAR,
  sections: ['intro', 'A', 'B', 'C'],
  instrumentLayers: [
    'Heroic Trumpet/Brass Lead (Detuned + Vibrato)',
    'Pulse-Strings Counter-Melody & Duet',
    '16th-Note Rhythmic Ostinato Arpeggio',
    'Punchy Synth-Brass Chord Stabs',
    'Octave-Gallop Melodic Bass',
    'Full Battle Drum Kit (Kick/Snare/Hats/Ride/Toms/Crash)',
  ],
  bars: BATTLE_ALL_BARS,
};

// =========================================================================
// 3. SPIRAL TOWER BGM — "Apex of the Spiral"
//    D Harmonic Minor (Intro/A/B) -> E Harmonic Minor Climax (C) -> A7 Pivot!
//    168 BPM | 2-bar Intro + 24-bar Loop (A: 3-10, B: 11-18, C: 19-26)
//    Pokémon Champion (Cynthia) / Frontier Brain Epic Boss Battle
// =========================================================================

const TOWER_INTRO_BARS: ScoreBar[] = [
  // Intro Bar 1: Virtuoso Cynthia-style cascading piano/harpsichord in D Harmonic Minor!
  {
    section: 'intro',
    chordName: 'Dm',
    bass: [38, null, null, null, 38, null, null, null, 38, null, 50, null, 38, 38, 50, null],
    arp: [62, 65, 69, 74, 77, 74, 69, 65, 62, 65, 69, 73, 76, 73, 69, 65],
    chords: [
      { step: 0, midis: [50, 53, 57, 62], dur: 8, accent: true },
      { step: 8, midis: [49, 52, 57, 61], dur: 8, accent: true },
    ],
    lead: [
      { step: 0, midi: 86, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 85, dur: 4 },
      { step: 8, midi: 82, dur: 4 },
      { step: 12, midi: 81, dur: 4, accent: true },
    ],
    harmony: [
      { step: 0, midi: 77, dur: 4 },
      { step: 4, midi: 76, dur: 4 },
      { step: 8, midi: 74, dur: 4 },
      { step: 12, midi: 73, dur: 4 },
    ],
    drumPattern: 'tower_intro',
    crashOnDownbeat: true,
  },
  // Intro Bar 2: Dramatic A7 Harmonic Minor Ascent + Thunderous Drum Roll!
  {
    section: 'intro',
    chordName: 'A7',
    bass: [45, null, 57, null, 45, null, 57, null, 45, 45, 49, 49, 52, 52, 57, 57],
    arp: [61, 64, 69, 73, 76, 81, 85, 81, 76, 73, 69, 73, 76, 81, 85, 88],
    chords: [
      { step: 0, midis: [45, 49, 52, 55], dur: 8, accent: true },
      { step: 8, midis: [49, 52, 55, 57], dur: 8, accent: true },
    ],
    lead: [
      { step: 0, midi: 79, dur: 2, accent: true },
      { step: 2, midi: 81, dur: 2 },
      { step: 4, midi: 82, dur: 2 },
      { step: 6, midi: 85, dur: 2, accent: true },
      { step: 8, midi: 88, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 85, dur: 2 },
      { step: 14, midi: 81, dur: 2, accent: true },
    ],
    harmony: [
      { step: 0, midi: 73, dur: 4 },
      { step: 4, midi: 76, dur: 4 },
      { step: 8, midi: 81, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    drumPattern: 'tower_fill_epic',
  },
];

const TOWER_LOOP_BARS: ScoreBar[] = [
  // --- SECTION A (Bars 3-10): Fierce Champion Theme in D Harmonic Minor ---
  // Bar 3: Dm
  {
    section: 'A',
    chordName: 'Dm',
    bass: towerBossBass(38, 45, 43, 'gallop'),
    arp: towerHarpsichord([62, 65, 69, 74], 'cascade'),
    chords: [
      { step: 0, midis: [50, 53, 57, 62], dur: 8, accent: true },
      { step: 8, midis: [53, 57, 62], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 86, dur: 3, accent: true },
      { step: 3, midi: 81, dur: 1 },
      { step: 4, midi: 82, dur: 2 },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 77, dur: 3, accent: true },
      { step: 11, midi: 79, dur: 1 },
      { step: 12, midi: 81, dur: 4, accent: true, vibrato: true },
    ],
    harmony: [
      { step: 0, midi: 81, dur: 4 },
      { step: 4, midi: 77, dur: 4 },
      { step: 8, midi: 74, dur: 4 },
      { step: 12, midi: 77, dur: 4 },
    ],
    drumPattern: 'tower_fierce',
    crashOnDownbeat: true,
  },
  // Bar 4: C#dim7/D (razor-sharp Baroque tension!)
  {
    section: 'A',
    chordName: 'C#dim7/D',
    bass: towerBossBass(38, 45, 37, 'pedal'),
    arp: towerHarpsichord([61, 64, 67, 70], 'baroque'),
    chords: [
      { step: 0, midis: [49, 52, 55, 58], dur: 8, accent: true },
      { step: 8, midis: [52, 55, 58, 61], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 85, dur: 3, accent: true },
      { step: 3, midi: 81, dur: 1 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 82, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 81, dur: 2 },
      { step: 14, midi: 79, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 79, dur: 4 },
      { step: 4, midi: 76, dur: 4 },
      { step: 8, midi: 76, dur: 4 },
      { step: 12, midi: 73, dur: 4 },
    ],
    drumPattern: 'tower_fierce',
  },
  // Bar 5: Bb (majestic dark minor VI)
  {
    section: 'A',
    chordName: 'Bb',
    bass: towerBossBass(34, 41, 43, 'gallop'),
    arp: towerHarpsichord([58, 62, 65, 70], 'cascade'),
    chords: [
      { step: 0, midis: [46, 50, 53, 58], dur: 8, accent: true },
      { step: 8, midis: [50, 53, 58], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 77, dur: 3, accent: true },
      { step: 3, midi: 74, dur: 1 },
      { step: 4, midi: 77, dur: 2 },
      { step: 6, midi: 82, dur: 2, accent: true },
      { step: 8, midi: 86, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 82, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 74, dur: 4 },
      { step: 4, midi: 74, dur: 2 },
      { step: 6, midi: 77, dur: 2 },
      { step: 8, midi: 82, dur: 4 },
      { step: 12, midi: 77, dur: 4 },
    ],
    drumPattern: 'tower_fierce',
  },
  // Bar 6: A7 (fiery harmonic minor V7 + crisp fill)
  {
    section: 'A',
    chordName: 'A7',
    bass: towerBossBass(45, 52, 49, 'frenzy'),
    arp: towerHarpsichord([57, 61, 64, 69], 'arpeggio'),
    chords: [
      { step: 0, midis: [45, 49, 52, 55], dur: 6, accent: true },
      { step: 8, midis: [49, 52, 55, 57], dur: 6, accent: true },
    ],
    lead: [
      { step: 0, midi: 85, dur: 6, accent: true, vibrato: true },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 85, dur: 2 },
      { step: 10, midi: 88, dur: 2, accent: true },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 85, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 81, dur: 6 },
      { step: 6, midi: 76, dur: 2 },
      { step: 8, midi: 81, dur: 2 },
      { step: 10, midi: 85, dur: 2 },
      { step: 12, midi: 82, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    drumPattern: 'tower_fill',
  },
  // Bar 7: Gm (urgent iv chord)
  {
    section: 'A',
    chordName: 'Gm',
    bass: towerBossBass(43, 50, 46, 'gallop'),
    arp: towerHarpsichord([55, 58, 62, 67], 'cascade'),
    chords: [
      { step: 0, midis: [43, 46, 50, 55], dur: 8, accent: true },
      { step: 8, midis: [46, 50, 55], dur: 8 },
    ],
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
    harmony: [
      { step: 0, midi: 79, dur: 4 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 82, dur: 2 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 74, dur: 4 },
    ],
    drumPattern: 'tower_fierce',
    crashOnDownbeat: true,
  },
  // Bar 8: Dm/F
  {
    section: 'A',
    chordName: 'Dm/F',
    bass: towerBossBass(41, 45, 43, 'gallop'),
    arp: towerHarpsichord([57, 62, 65, 69], 'baroque'),
    chords: [
      { step: 0, midis: [53, 57, 62], dur: 8, accent: true },
      { step: 8, midis: [50, 53, 57, 62], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 81, dur: 3, accent: true },
      { step: 3, midi: 77, dur: 1 },
      { step: 4, midi: 74, dur: 2 },
      { step: 6, midi: 77, dur: 2 },
      { step: 8, midi: 81, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 86, dur: 4, accent: true },
    ],
    harmony: [
      { step: 0, midi: 77, dur: 4 },
      { step: 4, midi: 69, dur: 4 },
      { step: 8, midi: 77, dur: 4 },
      { step: 12, midi: 81, dur: 4 },
    ],
    drumPattern: 'tower_fierce',
  },
  // Bar 9: Edim7 (thrilling Baroque boss dissonance!)
  {
    section: 'A',
    chordName: 'Edim7',
    bass: towerBossBass(40, 43, 46, 'frenzy'),
    arp: towerHarpsichord([58, 61, 64, 67], 'arpeggio'),
    chords: [
      { step: 0, midis: [52, 55, 58, 61], dur: 8, accent: true },
      { step: 8, midis: [55, 58, 61, 64], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 88, dur: 3, accent: true },
      { step: 3, midi: 86, dur: 1 },
      { step: 4, midi: 85, dur: 2 },
      { step: 6, midi: 82, dur: 2 },
      { step: 8, midi: 79, dur: 4, vibrato: true },
      { step: 12, midi: 82, dur: 2 },
      { step: 14, midi: 85, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 82, dur: 4 },
      { step: 4, midi: 79, dur: 4 },
      { step: 8, midi: 76, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    drumPattern: 'tower_fierce',
  },
  // Bar 10: A7 (dramatic buildup & rapid snare/tom fill into Section B!)
  {
    section: 'A',
    chordName: 'A7',
    bass: [45, 45, 57, null, 45, 45, 57, null, 45, 49, 52, 55, 57, 55, 52, 49],
    arp: [57, 61, 64, 69, 73, 76, 81, 76, 73, 69, 73, 76, 81, 85, 88, 85],
    chords: [
      { step: 0, midis: [45, 49, 52, 57], dur: 6, accent: true },
      { step: 8, midis: [49, 52, 55, 57], dur: 8, accent: true },
    ],
    lead: [
      { step: 0, midi: 81, dur: 4, accent: true },
      { step: 4, midi: 85, dur: 4, accent: true },
      { step: 8, midi: 88, dur: 6, accent: true, vibrato: true },
      { step: 14, midi: 86, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 76, dur: 4 },
      { step: 4, midi: 81, dur: 4 },
      { step: 8, midi: 85, dur: 6 },
      { step: 14, midi: 81, dur: 2 },
    ],
    drumPattern: 'tower_fill_epic',
  },

  // --- SECTION B (Bars 11-18): Soaring Frontier Brain Development ---
  // Bar 11: Bb
  {
    section: 'B',
    chordName: 'Bb',
    bass: towerBossBass(34, 41, 38, 'gallop'),
    arp: towerHarpsichord([58, 62, 65, 70], 'cascade'),
    chords: [
      { step: 0, midis: [46, 50, 53, 58], dur: 8, accent: true },
      { step: 8, midis: [50, 53, 58, 62], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 86, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 82, dur: 2 },
      { step: 6, midi: 86, dur: 2 },
      { step: 8, midi: 89, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 82, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 82, dur: 4 },
      { step: 4, midi: 77, dur: 2 },
      { step: 6, midi: 82, dur: 2 },
      { step: 8, midi: 86, dur: 4 },
      { step: 12, midi: 82, dur: 2 },
      { step: 14, midi: 77, dur: 2 },
    ],
    drumPattern: 'tower_soar',
    crashOnDownbeat: true,
  },
  // Bar 12: C
  {
    section: 'B',
    chordName: 'C',
    bass: towerBossBass(36, 43, 40, 'gallop'),
    arp: towerHarpsichord([60, 64, 67, 72], 'cascade'),
    chords: [
      { step: 0, midis: [48, 52, 55, 60], dur: 8, accent: true },
      { step: 8, midis: [52, 55, 60, 64], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 88, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 84, dur: 2 },
      { step: 6, midi: 88, dur: 2 },
      { step: 8, midi: 91, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 88, dur: 2 },
      { step: 14, midi: 84, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 84, dur: 4 },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 84, dur: 2 },
      { step: 8, midi: 88, dur: 4 },
      { step: 12, midi: 84, dur: 2 },
      { step: 14, midi: 79, dur: 2 },
    ],
    drumPattern: 'tower_soar',
  },
  // Bar 13: Dm (triumphant heroic peak!)
  {
    section: 'B',
    chordName: 'Dm',
    bass: towerBossBass(38, 45, 43, 'gallop'),
    arp: towerHarpsichord([62, 65, 69, 74], 'baroque'),
    chords: [
      { step: 0, midis: [50, 53, 57, 62], dur: 8, accent: true },
      { step: 8, midis: [53, 57, 62], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 89, dur: 3, accent: true },
      { step: 3, midi: 88, dur: 1 },
      { step: 4, midi: 86, dur: 2 },
      { step: 6, midi: 81, dur: 2 },
      { step: 8, midi: 86, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 89, dur: 2 },
      { step: 14, midi: 88, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 86, dur: 3 },
      { step: 3, midi: 84, dur: 1 },
      { step: 4, midi: 81, dur: 4 },
      { step: 8, midi: 81, dur: 4 },
      { step: 12, midi: 86, dur: 4 },
    ],
    drumPattern: 'tower_soar',
    crashOnDownbeat: true,
  },
  // Bar 14: F
  {
    section: 'B',
    chordName: 'F',
    bass: towerBossBass(41, 48, 45, 'gallop'),
    arp: towerHarpsichord([60, 65, 69, 72], 'cascade'),
    chords: [
      { step: 0, midis: [53, 57, 60], dur: 8, accent: true },
      { step: 8, midis: [57, 60, 65], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 86, dur: 2, accent: true },
      { step: 2, midi: 84, dur: 2 },
      { step: 4, midi: 81, dur: 4, vibrato: true },
      { step: 8, midi: 77, dur: 2 },
      { step: 10, midi: 81, dur: 2 },
      { step: 12, midi: 84, dur: 4, accent: true },
    ],
    harmony: [
      { step: 0, midi: 81, dur: 4 },
      { step: 4, midi: 77, dur: 4 },
      { step: 8, midi: 72, dur: 4 },
      { step: 12, midi: 81, dur: 4 },
    ],
    drumPattern: 'tower_fill',
  },
  // Bar 15: Gm
  {
    section: 'B',
    chordName: 'Gm',
    bass: towerBossBass(43, 50, 46, 'frenzy'),
    arp: towerHarpsichord([55, 58, 62, 67], 'arpeggio'),
    chords: [
      { step: 0, midis: [43, 46, 50, 55], dur: 8, accent: true },
      { step: 8, midis: [46, 50, 55], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 82, dur: 3, accent: true },
      { step: 3, midi: 86, dur: 1 },
      { step: 4, midi: 89, dur: 4, accent: true, vibrato: true },
      { step: 8, midi: 86, dur: 2 },
      { step: 10, midi: 82, dur: 2 },
      { step: 12, midi: 79, dur: 2 },
      { step: 14, midi: 82, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 79, dur: 4 },
      { step: 4, midi: 86, dur: 4 },
      { step: 8, midi: 82, dur: 4 },
      { step: 12, midi: 74, dur: 4 },
    ],
    drumPattern: 'tower_soar',
  },
  // Bar 16: Dm
  {
    section: 'B',
    chordName: 'Dm',
    bass: towerBossBass(38, 45, 41, 'frenzy'),
    arp: towerHarpsichord([62, 65, 69, 74], 'baroque'),
    chords: [
      { step: 0, midis: [50, 53, 57, 62], dur: 8, accent: true },
      { step: 8, midis: [53, 57, 62], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 81, dur: 3, accent: true },
      { step: 3, midi: 86, dur: 1 },
      { step: 4, midi: 89, dur: 2 },
      { step: 6, midi: 86, dur: 2 },
      { step: 8, midi: 81, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 77, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 77, dur: 4 },
      { step: 4, midi: 86, dur: 4 },
      { step: 8, midi: 77, dur: 4 },
      { step: 12, midi: 74, dur: 4 },
    ],
    drumPattern: 'tower_soar',
  },
  // Bar 17: Bb -> C accelerating push toward Key Lift!
  {
    section: 'B',
    chordName: 'Bb/C',
    bass: [34, 34, 46, null, 34, null, 46, 34, 36, 36, 48, null, 36, null, 48, 36],
    arp: [58, 62, 65, 70, 74, 70, 65, 62, 60, 64, 67, 72, 76, 72, 67, 64],
    chords: [
      { step: 0, midis: [46, 50, 53], dur: 8, accent: true },
      { step: 8, midis: [48, 52, 55, 60], dur: 8, accent: true },
    ],
    lead: [
      { step: 0, midi: 82, dur: 2, accent: true },
      { step: 2, midi: 86, dur: 2 },
      { step: 4, midi: 82, dur: 2 },
      { step: 6, midi: 77, dur: 2 },
      { step: 8, midi: 84, dur: 2, accent: true },
      { step: 10, midi: 88, dur: 2 },
      { step: 12, midi: 84, dur: 2 },
      { step: 14, midi: 86, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 77, dur: 4 },
      { step: 4, midi: 74, dur: 4 },
      { step: 8, midi: 79, dur: 4 },
      { step: 12, midi: 84, dur: 4 },
    ],
    drumPattern: 'tower_soar',
  },
  // Bar 18: B7 MODULATION DOMINANT! Launches +2 semitones into E Harmonic Minor Climax!!
  {
    section: 'B',
    chordName: 'B7',
    bass: [47, 47, 59, null, 47, 47, 59, null, 47, 51, 54, 57, 59, 59, 54, 51],
    arp: [59, 63, 66, 71, 75, 78, 83, 78, 75, 71, 75, 78, 83, 87, 90, 87],
    chords: [
      { step: 0, midis: [47, 51, 54, 57], dur: 6, accent: true },
      { step: 8, midis: [51, 54, 57, 59], dur: 8, accent: true },
    ],
    lead: [
      { step: 0, midi: 87, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 87, dur: 2 },
      { step: 8, midi: 90, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 87, dur: 2 },
      { step: 14, midi: 90, dur: 2, accent: true },
    ],
    harmony: [
      { step: 0, midi: 83, dur: 4 },
      { step: 4, midi: 78, dur: 4 },
      { step: 8, midi: 87, dur: 4 },
      { step: 12, midi: 83, dur: 4 },
    ],
    drumPattern: 'tower_fill_epic',
  },

  // --- SECTION C / CLIMAX (Bars 19-26): BOLD KEY LIFT TO E HARMONIC MINOR! ---
  // Bar 19: Em (Explosive modulated Champion Apex!)
  {
    section: 'C',
    chordName: 'Em',
    bass: towerBossBass(40, 47, 45, 'frenzy'),
    arp: towerHarpsichord([64, 67, 71, 76], 'cascade'),
    chords: [
      { step: 0, midis: [52, 55, 59, 64], dur: 8, accent: true },
      { step: 8, midis: [55, 59, 64], dur: 8, accent: true },
    ],
    lead: [
      { step: 0, midi: 88, dur: 3, accent: true },
      { step: 3, midi: 83, dur: 1 },
      { step: 4, midi: 84, dur: 2 },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 79, dur: 3, accent: true },
      { step: 11, midi: 81, dur: 1 },
      { step: 12, midi: 83, dur: 4, accent: true, vibrato: true },
    ],
    harmony: [
      { step: 0, midi: 83, dur: 4, accent: true },
      { step: 4, midi: 79, dur: 4 },
      { step: 8, midi: 76, dur: 4 },
      { step: 12, midi: 79, dur: 4 },
    ],
    drumPattern: 'tower_climax',
    crashOnDownbeat: true,
  },
  // Bar 20: D#dim7/E (searing modulated tension!)
  {
    section: 'C',
    chordName: 'D#dim7/E',
    bass: towerBossBass(40, 47, 39, 'pedal'),
    arp: towerHarpsichord([63, 66, 69, 72], 'baroque'),
    chords: [
      { step: 0, midis: [51, 54, 57, 60], dur: 8, accent: true },
      { step: 8, midis: [54, 57, 60, 63], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 87, dur: 3, accent: true },
      { step: 3, midi: 83, dur: 1 },
      { step: 4, midi: 81, dur: 2 },
      { step: 6, midi: 83, dur: 2 },
      { step: 8, midi: 84, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 83, dur: 2 },
      { step: 14, midi: 81, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 81, dur: 4 },
      { step: 4, midi: 78, dur: 4 },
      { step: 8, midi: 78, dur: 4 },
      { step: 12, midi: 75, dur: 4 },
    ],
    drumPattern: 'tower_climax',
  },
  // Bar 21: C (glorious soaring climax!)
  {
    section: 'C',
    chordName: 'C',
    bass: towerBossBass(36, 43, 45, 'frenzy'),
    arp: towerHarpsichord([60, 64, 67, 72], 'cascade'),
    chords: [
      { step: 0, midis: [48, 52, 55, 60], dur: 8, accent: true },
      { step: 8, midis: [52, 55, 60, 64], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 88, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 84, dur: 2 },
      { step: 6, midi: 88, dur: 2 },
      { step: 8, midi: 91, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 88, dur: 2 },
      { step: 14, midi: 84, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 84, dur: 4, accent: true },
      { step: 4, midi: 79, dur: 2 },
      { step: 6, midi: 84, dur: 2 },
      { step: 8, midi: 88, dur: 4, accent: true },
      { step: 12, midi: 84, dur: 2 },
      { step: 14, midi: 79, dur: 2 },
    ],
    drumPattern: 'tower_climax',
    crashOnDownbeat: true,
  },
  // Bar 22: B7
  {
    section: 'C',
    chordName: 'B7',
    bass: towerBossBass(47, 54, 51, 'frenzy'),
    arp: towerHarpsichord([59, 63, 66, 71], 'arpeggio'),
    chords: [
      { step: 0, midis: [47, 51, 54, 57], dur: 6, accent: true },
      { step: 8, midis: [51, 54, 57, 59], dur: 6, accent: true },
    ],
    lead: [
      { step: 0, midi: 87, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 83, dur: 2 },
      { step: 6, midi: 87, dur: 2 },
      { step: 8, midi: 90, dur: 4, accent: true },
      { step: 12, midi: 88, dur: 2 },
      { step: 14, midi: 87, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 83, dur: 4 },
      { step: 4, midi: 78, dur: 4 },
      { step: 8, midi: 87, dur: 4 },
      { step: 12, midi: 83, dur: 4 },
    ],
    drumPattern: 'tower_fill',
  },
  // Bar 23: Am (climactic royal iv chord in Em!)
  {
    section: 'C',
    chordName: 'Am',
    bass: towerBossBass(45, 52, 48, 'frenzy'),
    arp: towerHarpsichord([57, 60, 64, 69], 'cascade'),
    chords: [
      { step: 0, midis: [45, 48, 52, 57], dur: 8, accent: true },
      { step: 8, midis: [48, 52, 57], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 88, dur: 3, accent: true },
      { step: 3, midi: 84, dur: 1 },
      { step: 4, midi: 88, dur: 2 },
      { step: 6, midi: 93, dur: 2, accent: true },
      { step: 8, midi: 91, dur: 2 },
      { step: 10, midi: 88, dur: 2 },
      { step: 12, midi: 84, dur: 4, vibrato: true },
    ],
    harmony: [
      { step: 0, midi: 84, dur: 4, accent: true },
      { step: 4, midi: 84, dur: 2 },
      { step: 6, midi: 88, dur: 2 },
      { step: 8, midi: 88, dur: 4 },
      { step: 12, midi: 81, dur: 4 },
    ],
    drumPattern: 'tower_climax',
    crashOnDownbeat: true,
  },
  // Bar 24: Em/G
  {
    section: 'C',
    chordName: 'Em/G',
    bass: towerBossBass(43, 47, 45, 'frenzy'),
    arp: towerHarpsichord([59, 64, 67, 71], 'baroque'),
    chords: [
      { step: 0, midis: [55, 59, 64], dur: 8, accent: true },
      { step: 8, midis: [52, 55, 59, 64], dur: 8 },
    ],
    lead: [
      { step: 0, midi: 83, dur: 3, accent: true },
      { step: 3, midi: 88, dur: 1 },
      { step: 4, midi: 91, dur: 4, accent: true, vibrato: true },
      { step: 8, midi: 88, dur: 2 },
      { step: 10, midi: 83, dur: 2 },
      { step: 12, midi: 86, dur: 4 },
    ],
    harmony: [
      { step: 0, midi: 79, dur: 4 },
      { step: 4, midi: 88, dur: 4 },
      { step: 8, midi: 83, dur: 4 },
      { step: 12, midi: 83, dur: 4 },
    ],
    drumPattern: 'tower_climax',
  },
  // Bar 25: C -> Bb chromatic pivot descent!
  {
    section: 'C',
    chordName: 'C/Bb',
    bass: [36, 36, 48, null, 36, null, 48, 36, 34, 34, 46, null, 34, null, 46, 34],
    arp: [60, 64, 67, 72, 76, 72, 67, 64, 58, 62, 65, 70, 74, 70, 65, 62],
    chords: [
      { step: 0, midis: [48, 52, 55, 60], dur: 8, accent: true },
      { step: 8, midis: [46, 50, 53, 58], dur: 8, accent: true },
    ],
    lead: [
      { step: 0, midi: 88, dur: 2, accent: true },
      { step: 2, midi: 84, dur: 2 },
      { step: 4, midi: 88, dur: 2 },
      { step: 6, midi: 86, dur: 2 },
      { step: 8, midi: 86, dur: 2, accent: true },
      { step: 10, midi: 82, dur: 2 },
      { step: 12, midi: 86, dur: 2 },
      { step: 14, midi: 84, dur: 2 },
    ],
    harmony: [
      { step: 0, midi: 84, dur: 4 },
      { step: 4, midi: 79, dur: 4 },
      { step: 8, midi: 82, dur: 4 },
      { step: 12, midi: 77, dur: 4 },
    ],
    drumPattern: 'tower_climax',
  },
  // Bar 26: A7 EXPLOSIVE PIVOT TURNAROUND BACK TO D MINOR SECTION A!!
  {
    section: 'C',
    chordName: 'A7',
    bass: [45, 45, 57, null, 45, 45, 57, null, 45, 49, 52, 55, 57, 57, 45, 45],
    arp: [57, 61, 64, 69, 61, 64, 69, 73, 64, 69, 73, 76, 69, 73, 76, 81],
    chords: [
      { step: 0, midis: [45, 49, 52, 55], dur: 6, accent: true },
      { step: 8, midis: [49, 52, 55, 57], dur: 8, accent: true },
    ],
    lead: [
      { step: 0, midi: 85, dur: 4, accent: true, vibrato: true },
      { step: 4, midi: 81, dur: 2 },
      { step: 6, midi: 85, dur: 2 },
      { step: 8, midi: 88, dur: 4, accent: true, vibrato: true },
      { step: 12, midi: 85, dur: 2 },
      { step: 14, midi: 88, dur: 2, accent: true },
    ],
    harmony: [
      { step: 0, midi: 81, dur: 4 },
      { step: 4, midi: 76, dur: 4 },
      { step: 8, midi: 85, dur: 4 },
      { step: 12, midi: 81, dur: 4 },
    ],
    drumPattern: 'tower_fill_epic',
  },
];

const TOWER_ALL_BARS = [...TOWER_INTRO_BARS, ...TOWER_LOOP_BARS];

export const TOWER_SCORE: BgmTrackScore = {
  id: 'tower',
  title: 'Apex of the Spiral',
  bpm: 168,
  keySignature: 'D Harmonic Minor -> E Harmonic Minor',
  stepsPerBar: STEPS_PER_BAR,
  introBars: TOWER_INTRO_BARS.length,
  loopStartStep: TOWER_INTRO_BARS.length * STEPS_PER_BAR,
  totalSteps: TOWER_ALL_BARS.length * STEPS_PER_BAR,
  sections: ['intro', 'A', 'B', 'C'],
  instrumentLayers: [
    'Champion Brass+Strings Lead (Detuned + Shimmer + Vibrato)',
    'Baroque Horn/Strings Counter-Melody',
    'Virtuoso 16th-Note Harpsichord Cascade',
    'Cathedral Pipe Organ & Strings Chords',
    'Thunderous Chromatic Boss Bass',
    'Epic Double-Kick Drum Kit (Kick/Snare/16th Hats/Ride/Toms/Crash)',
  ],
  bars: TOWER_ALL_BARS,
};

export const BGM_SCORES: Record<'lobby' | 'battle' | 'tower', BgmTrackScore> = {
  lobby: LOBBY_SCORE,
  battle: BATTLE_SCORE,
  tower: TOWER_SCORE,
};
