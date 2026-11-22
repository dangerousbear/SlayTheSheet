import type {
  AccidentalBias,
  ChordVoicing,
  HandBias,
  MelodicStyle,
  RhythmLevel,
  RhythmStyle,
  ScaleFilter,
} from '../music/difficulty';

export type MonsterArt =
  | 'slime'
  | 'bat'
  | 'skeleton'
  | 'goblin'
  | 'spider'
  | 'ghost'
  | 'golem'
  | 'imp'
  | 'dragon'
  | 'conductor'
  | 'glacier'
  | 'hydra'
  | 'automaton'
  | 'bell'
  | 'celestial'
  | 'harpsichord'
  | 'jester'
  | 'knight'
  | 'siren'
  | 'toad'
  | 'phoenix';

export interface MonsterMusicProfile {
  /** Short flavor badge shown in the battle countdown & bestiary. */
  readonly styleLabel: string;
  readonly keys?: readonly string[];
  readonly bpmMult?: number;
  readonly bpmDelta?: number;
  readonly chordChance?: number;
  readonly maxChordSize?: 1 | 2 | 3;
  /** Caps max chord size (e.g. 1 keeps fast/ornamental foes single-note). */
  readonly chordCap?: 1 | 2 | 3;
  readonly graceChance?: number;
  readonly accidentalBonus?: number;
  readonly minRhythm?: RhythmLevel;
  readonly maxRhythm?: RhythmLevel;
  readonly rhythmStyle?: RhythmStyle;
  readonly leapDelta?: number;
  readonly handsTogetherBonus?: number;
  readonly handBias?: HandBias;
  readonly melodicStyle?: MelodicStyle;
  readonly accidentalBias?: AccidentalBias;
  readonly chordVoicing?: ChordVoicing;
  readonly scaleFilter?: ScaleFilter;
  readonly tempoRamp?: boolean;
}

export type MonsterTrait = 'armored' | 'swift' | 'regenerating';
export type MonsterTier = 'normal' | 'elite' | 'boss';

export type IntentKind = 'attack' | 'heavy' | 'multiHit' | 'fortify' | 'buff' | 'charge' | 'drain';

export interface MonsterIntent {
  readonly kind: IntentKind;
  readonly name: string;
  readonly damageMult?: number;
  readonly hits?: number;
  readonly shield?: number;
  readonly strength?: number;
  readonly heal?: number;
  readonly intervalMult?: number;
}

export interface BossPhase2Def {
  readonly title: string;
  readonly speedMult?: number;
  readonly shield?: number;
  readonly strength?: number;
  readonly heal?: number;
}

export interface MonsterPalette {
  body: string;
  accent: string;
  eye: string;
}

export interface MonsterDef {
  readonly id: string;
  readonly name: string;
  readonly art: MonsterArt;
  readonly palette: MonsterPalette;
  readonly tier: MonsterTier;
  readonly hp: number;
  readonly damage: number;
  readonly intervalMs: number;
  readonly traits: readonly MonsterTrait[];
  readonly scale?: number;
  readonly crown?: boolean;
  readonly bossIcon?: string;
  readonly archetype?: string;
  readonly intents?: readonly MonsterIntent[];
  readonly phase2?: BossPhase2Def;
  readonly music?: MonsterMusicProfile;
  readonly taunt: string;
}

export interface MonsterInstance {
  readonly def: MonsterDef;
  readonly maxHp: number;
  readonly damage: number;
  readonly intervalMs: number;
}

export type BiomeId = 'catacombs' | 'conservatory' | 'fungal' | 'clockwork' | 'volcano' | 'astral';
export type BiomeBackdrop = BiomeId;

export interface BiomeAura {
  readonly name: string;
  readonly icon: string;
  readonly summary: string;
}

export interface FloorTheme {
  readonly wall: string;
  readonly wallDark: string;
  readonly floor: string;
  readonly torch: string;
  readonly backdrop?: BiomeBackdrop;
  readonly particle?: string;
  readonly mapAccent?: string;
}

export interface BiomeDef {
  readonly id: BiomeId;
  readonly act: 0 | 1 | 2;
  readonly name: string;
  readonly icon: string;
  readonly subtitle: string;
  readonly aura: BiomeAura;
  readonly theme: FloorTheme;
  readonly normals: readonly string[];
  readonly elites: readonly string[];
  readonly bosses: readonly string[];
}

export interface FloorDef {
  readonly name: string;
  readonly theme: FloorTheme;
  readonly normals: readonly string[];
  readonly elites: readonly string[];
  readonly boss: string;
}

export const MONSTERS: readonly MonsterDef[] = [
  // =========================================================================
  // Act I — Catacombs of Cacophony
  // =========================================================================
  {
    id: 'offkey-slime',
    name: 'Off-Key Slime',
    art: 'slime',
    palette: { body: '#4ade80', accent: '#16a34a', eye: '#fef08a' },
    tier: 'normal',
    hp: 50,
    damage: 8,
    intervalMs: 7000,
    traits: [],
    music: {
      styleLabel: 'Chromatic Ooze · Slow & Occasional Accidentals',
      bpmMult: 0.9,
      accidentalBonus: 0.12,
      accidentalBias: 'sharp',
      chordCap: 1,
      rhythmStyle: 'flowing',
      melodicStyle: 'pendulum',
    },
    taunt: 'Bloop-bzzzt! Every note tastes sharp!',
  },
  {
    id: 'flat-bat',
    name: 'Flat Bat',
    art: 'bat',
    palette: { body: '#6366f1', accent: '#312e81', eye: '#fbbf24' },
    tier: 'normal',
    hp: 40,
    damage: 7,
    intervalMs: 6000,
    traits: ['swift'],
    music: {
      styleLabel: 'Flat Wing · Treble Singles & Sneaky Flats',
      keys: ['F', 'B♭'],
      bpmMult: 1.04,
      accidentalBonus: 0.08,
      accidentalBias: 'flat',
      chordCap: 1,
      handBias: 'treble',
      melodicStyle: 'trill',
    },
    taunt: 'Screech! Half a step too low, always!',
  },
  {
    id: 'skeletal-drummer',
    name: 'Skeletal Drummer',
    art: 'skeleton',
    palette: { body: '#e7e5e4', accent: '#a8a29e', eye: '#ef4444' },
    tier: 'normal',
    hp: 60,
    damage: 9,
    intervalMs: 7500,
    traits: [],
    music: {
      styleLabel: 'Bone Cadence · Faster Tempo, Single Notes',
      bpmMult: 1.22,
      chordCap: 1,
      rhythmStyle: 'march',
      melodicStyle: 'ostinato',
    },
    taunt: 'Clack-clack! Can you keep up with my beat?',
  },
  {
    id: 'trill-imp',
    name: 'Trill Jester',
    art: 'jester',
    palette: { body: '#ec4899', accent: '#eab308', eye: '#fef08a' },
    tier: 'normal',
    hp: 46,
    damage: 7,
    intervalMs: 6300,
    traits: ['swift'],
    music: {
      styleLabel: 'Jester Trills · Calm Tempo & Grace Notes',
      bpmMult: 0.94,
      graceChance: 0.28,
      chordCap: 1,
      handBias: 'treble',
      melodicStyle: 'trill',
    },
    taunt: 'Hee-hee! Catch my little grace notes if you can!',
  },
  {
    id: 'crypt-toad',
    name: 'Crypt Bass Toad',
    art: 'toad',
    palette: { body: '#3f6212', accent: '#84cc16', eye: '#fde047' },
    tier: 'normal',
    hp: 68,
    damage: 10,
    intervalMs: 7900,
    traits: [],
    music: {
      styleLabel: 'Deep Ribbit · Extra Slow & Bass Chords',
      bpmMult: 0.76,
      chordChance: 0.34,
      maxChordSize: 2,
      rhythmStyle: 'heavy',
      handBias: 'bass',
      melodicStyle: 'stomp',
      chordVoicing: 'fifths',
    },
    taunt: 'CROAK! Feel the dungeon rumble in your left hand!',
  },
  {
    id: 'goblin-bandmaster',
    name: 'Goblin Bandmaster',
    art: 'goblin',
    palette: { body: '#65a30d', accent: '#d97706', eye: '#fef08a' },
    tier: 'elite',
    hp: 130,
    damage: 12,
    intervalMs: 7000,
    traits: ['armored'],
    scale: 1.2,
    intents: [
      { kind: 'attack', name: 'Brass Blare', damageMult: 1 },
      { kind: 'fortify', name: 'Brass Wall', shield: 18, strength: 1 },
    ],
    music: {
      styleLabel: 'Brass Section · Flat Keys, Slow Heavy Chords',
      keys: ['F', 'B♭'],
      bpmMult: 0.84,
      chordChance: 0.32,
      maxChordSize: 2,
      rhythmStyle: 'march',
      melodicStyle: 'ostinato',
      accidentalBias: 'flat',
      chordVoicing: 'triads',
    },
    taunt: 'BLARE! My brass section crushes weak chords!',
  },
  {
    id: 'phantom-harpsichord',
    name: 'Phantom Harpsichord',
    art: 'harpsichord',
    palette: { body: '#78350f', accent: '#c084fc', eye: '#fde047' },
    tier: 'elite',
    hp: 125,
    damage: 11,
    intervalMs: 6600,
    traits: ['swift'],
    scale: 1.2,
    intents: [
      { kind: 'attack', name: 'Quill Pluck', damageMult: 1 },
      { kind: 'fortify', name: 'Ebony Lid', shield: 18 },
      { kind: 'multiHit', name: 'Baroque Mordent', damageMult: 0.5, hits: 2 },
    ],
    music: {
      styleLabel: 'Baroque Counterpoint · Sharp Keys & Grace',
      keys: ['G', 'D'],
      bpmMult: 0.96,
      graceChance: 0.3,
      chordCap: 1,
      melodicStyle: 'arpeggio',
      accidentalBias: 'sharp',
    },
    taunt: 'Pluck-flutter! Counterpoint waits for nobody!',
  },

  // =========================================================================
  // Act I — Sunken Conservatory
  // =========================================================================
  {
    id: 'frost-bat',
    name: 'Frost-Wing Bat',
    art: 'bat',
    palette: { body: '#38bdf8', accent: '#0369a1', eye: '#e0f2fe' },
    tier: 'normal',
    hp: 44,
    damage: 7,
    intervalMs: 6200,
    traits: ['swift'],
    music: {
      styleLabel: 'Ice Flurry · Faster Tempo, Treble Melody',
      bpmMult: 1.2,
      chordCap: 1,
      handBias: 'treble',
      melodicStyle: 'trill',
    },
    taunt: 'Screech! Ice crystallizes on every stammer!',
  },
  {
    id: 'icicle-slime',
    name: 'Icicle Ooze',
    art: 'slime',
    palette: { body: '#67e8f9', accent: '#0284c7', eye: '#ffffff' },
    tier: 'normal',
    hp: 55,
    damage: 8,
    intervalMs: 7000,
    traits: [],
    music: {
      styleLabel: 'Sharp Crystal · Sharp Keys, Single Notes',
      keys: ['G', 'D'],
      bpmMult: 0.94,
      chordCap: 1,
      rhythmStyle: 'flowing',
      melodicStyle: 'arpeggio',
      accidentalBias: 'sharp',
    },
    taunt: 'Chilly shimmer! Slip one semitone and freeze!',
  },
  {
    id: 'skeletal-cellist',
    name: 'Frozen Cellist',
    art: 'skeleton',
    palette: { body: '#e0f2fe', accent: '#7dd3fc', eye: '#38bdf8' },
    tier: 'normal',
    hp: 62,
    damage: 9,
    intervalMs: 7400,
    traits: [],
    music: {
      styleLabel: 'Winter Lament · Very Slow Bass Melody',
      bpmMult: 0.78,
      chordCap: 1,
      handBias: 'bass',
      rhythmStyle: 'flowing',
      melodicStyle: 'lament',
    },
    taunt: 'My bow draws an endless winter lament…',
  },
  {
    id: 'snowflake-siren',
    name: 'Frost Siren',
    art: 'siren',
    palette: { body: '#38bdf8', accent: '#e0f2fe', eye: '#fef08a' },
    tier: 'normal',
    hp: 50,
    damage: 8,
    intervalMs: 6600,
    traits: [],
    music: {
      styleLabel: 'Frost Soprano · Gentle Tempo & Grace Notes',
      bpmMult: 0.92,
      graceChance: 0.28,
      chordCap: 1,
      handBias: 'treble',
      melodicStyle: 'trill',
      accidentalBias: 'sharp',
    },
    taunt: 'Sing softly — sharp ice chimes on the top staff!',
  },
  {
    id: 'frost-croaker',
    name: 'Permafrost Croaker',
    art: 'toad',
    palette: { body: '#0284c7', accent: '#a5f3fc', eye: '#ffffff' },
    tier: 'normal',
    hp: 70,
    damage: 10,
    intervalMs: 7800,
    traits: [],
    music: {
      styleLabel: 'Glacial Croak · Extra Slow & Bass Chords',
      bpmMult: 0.76,
      chordChance: 0.34,
      maxChordSize: 2,
      handBias: 'bass',
      rhythmStyle: 'heavy',
      melodicStyle: 'stomp',
      chordVoicing: 'fifths',
    },
    taunt: 'Brr-ribbit! Heavy bass fifths crack frozen stone!',
  },
  {
    id: 'frost-sentinel',
    name: 'Glacial Sentinel',
    art: 'glacier',
    palette: { body: '#7dd3fc', accent: '#0284c7', eye: '#ffffff' },
    tier: 'elite',
    hp: 135,
    damage: 12,
    intervalMs: 7200,
    traits: ['armored'],
    scale: 1.25,
    intents: [
      { kind: 'attack', name: 'Glacial Cleave', damageMult: 1 },
      { kind: 'fortify', name: 'Permafrost Aegis', shield: 22 },
    ],
    music: {
      styleLabel: 'Permafrost Block · Extra Slow Heavy Chords',
      bpmMult: 0.76,
      chordChance: 0.4,
      maxChordSize: 2,
      rhythmStyle: 'heavy',
      melodicStyle: 'stomp',
      chordVoicing: 'triads',
    },
    taunt: 'Frosted marble yields only to sharp precision.',
  },
  {
    id: 'ivory-cavalier',
    name: 'Ivory Cavalier',
    art: 'knight',
    palette: { body: '#cbd5e1', accent: '#38bdf8', eye: '#fef08a' },
    tier: 'elite',
    hp: 138,
    damage: 13,
    intervalMs: 7000,
    traits: ['armored'],
    scale: 1.25,
    intents: [
      { kind: 'attack', name: 'Scherzo Thrust', damageMult: 1 },
      { kind: 'fortify', name: 'Keyguard Plate', shield: 20, strength: 1 },
      { kind: 'heavy', name: 'Dotted Charge', damageMult: 1.45 },
    ],
    music: {
      styleLabel: 'Galloping Lance · Flat Keys, Dotted Rhythm',
      keys: ['F', 'B♭'],
      bpmMult: 0.94,
      rhythmStyle: 'dotted',
      handsTogetherBonus: 0.14,
      chordCap: 1,
      melodicStyle: 'arpeggio',
      accidentalBias: 'flat',
    },
    taunt: 'Steady in tempo! A hesitant lance breaks cleanly!',
  },

  // =========================================================================
  // Act I Bosses (Catacombs & Sunken Conservatory)
  // =========================================================================
  {
    id: 'bone-conductor',
    name: 'The Bone Conductor',
    art: 'conductor',
    palette: { body: '#f5f5f4', accent: '#f59e0b', eye: '#f97316' },
    tier: 'boss',
    hp: 240,
    damage: 15,
    intervalMs: 6500,
    traits: [],
    scale: 1.6,
    crown: true,
    bossIcon: '🎼',
    archetype: 'Rhythmic Maestro · Fortify, Tempo Buff & Flurry',
    music: {
      styleLabel: 'Grand Baton · Sharp Keys, Eighths & Grace',
      keys: ['G', 'D', 'A'],
      bpmMult: 1.08,
      graceChance: 0.24,
      chordChance: 0.28,
      maxChordSize: 2,
      minRhythm: 2,
      rhythmStyle: 'march',
      handsTogetherBonus: 0.18,
      melodicStyle: 'arpeggio',
      accidentalBias: 'sharp',
      chordVoicing: 'triads',
    },
    intents: [
      { kind: 'attack', name: 'Baton Slash', damageMult: 1 },
      { kind: 'fortify', name: 'Fermata Ward', shield: 24 },
      { kind: 'multiHit', name: 'Staccato Flurry', damageMult: 0.45, hits: 3 },
      { kind: 'buff', name: 'Fortissimo Cue', strength: 2 },
    ],
    phase2: { title: 'FINALE MOVEMENT!', speedMult: 0.8, strength: 3 },
    taunt: 'Welcome to the final cadence, little pianist!',
  },
  {
    id: 'slime-choir',
    name: 'King Cacophony',
    art: 'slime',
    palette: { body: '#a3e635', accent: '#15803d', eye: '#fef08a' },
    tier: 'boss',
    hp: 250,
    damage: 14,
    intervalMs: 6500,
    traits: ['regenerating'],
    scale: 1.65,
    crown: true,
    bossIcon: '👑',
    archetype: 'Oozing Monarch · Charge, Crushing Slam & Choir Mend',
    music: {
      styleLabel: 'Choir Swell · Flat Triads & Accidentals',
      keys: ['F', 'B♭', 'E♭'],
      bpmMult: 0.96,
      chordChance: 0.35,
      maxChordSize: 3,
      accidentalBonus: 0.14,
      rhythmStyle: 'flowing',
      handsTogetherBonus: 0.15,
      melodicStyle: 'lament',
      accidentalBias: 'flat',
      chordVoicing: 'triads',
    },
    intents: [
      { kind: 'charge', name: 'Swell the Choir', strength: 2, intervalMult: 0.85 },
      { kind: 'heavy', name: 'Royal Gelatin Slam', damageMult: 1.55 },
      { kind: 'drain', name: 'Dissolve & Mend', damageMult: 0.85, heal: 18 },
      { kind: 'attack', name: 'Acid Splash', damageMult: 1 },
    ],
    phase2: { title: 'ROYAL CRESCENDO!', speedMult: 0.82, heal: 25 },
    taunt: 'GLUG-CHORUS! A hundred flat voices sing as ONE!',
  },
  {
    id: 'glacier-organist',
    name: 'The Cryo-Organist',
    art: 'glacier',
    palette: { body: '#bae6fd', accent: '#0369a1', eye: '#67e8f9' },
    tier: 'boss',
    hp: 230,
    damage: 13,
    intervalMs: 6600,
    traits: ['armored'],
    scale: 1.6,
    crown: true,
    bossIcon: '❄️',
    archetype: 'Frozen Virtuoso · Permafrost Ward & Shiver Flurry',
    music: {
      styleLabel: 'Cathedral Pipes · Slow Heavy Triads',
      keys: ['E♭', 'A♭', 'D♭'],
      bpmMult: 0.8,
      chordChance: 0.44,
      maxChordSize: 3,
      rhythmStyle: 'heavy',
      handsTogetherBonus: 0.26,
      melodicStyle: 'lament',
      chordVoicing: 'triads',
    },
    intents: [
      { kind: 'fortify', name: 'Frozen Pipes', shield: 26 },
      { kind: 'attack', name: 'Rime Chord', damageMult: 1 },
      { kind: 'multiHit', name: 'Hailstone Arpeggio', damageMult: 0.42, hits: 3 },
      { kind: 'heavy', name: 'Glacier Pedal', damageMult: 1.5 },
    ],
    phase2: { title: 'ABSOLUTE ZERO FUGUE!', speedMult: 0.8, shield: 30 },
    taunt: 'Every ivory key turns to brittle ice beneath your hands!',
  },

  // =========================================================================
  // Act II — Fungal Grotto
  // =========================================================================
  {
    id: 'spore-spider',
    name: 'Spore Spider',
    art: 'spider',
    palette: { body: '#7c3aed', accent: '#c084fc', eye: '#34d399' },
    tier: 'normal',
    hp: 60,
    damage: 9,
    intervalMs: 7000,
    traits: [],
    music: {
      styleLabel: 'Eight-Legged Web · Brisk Eighth Singles',
      keys: ['D', 'A'],
      bpmMult: 1.12,
      chordCap: 1,
      minRhythm: 2,
      rhythmStyle: 'march',
      leapDelta: 1,
      melodicStyle: 'pendulum',
      accidentalBias: 'sharp',
    },
    taunt: 'Eight legs, eight eighth-notes at once!',
  },
  {
    id: 'wailing-ghost',
    name: 'Wailing Ghost',
    art: 'ghost',
    palette: { body: '#93c5fd', accent: '#3b82f6', eye: '#e0f2fe' },
    tier: 'normal',
    hp: 50,
    damage: 9,
    intervalMs: 6000,
    traits: ['swift'],
    music: {
      styleLabel: 'Spectral Glide · Chromatic & Grace Singles',
      keys: ['E♭', 'A♭'],
      bpmMult: 0.98,
      chordCap: 1,
      graceChance: 0.25,
      accidentalBonus: 0.14,
      rhythmStyle: 'flowing',
      melodicStyle: 'lament',
      accidentalBias: 'flat',
    },
    taunt: 'Woooo-oooh… your tempo fades into mist…',
  },
  {
    id: 'mossy-slime',
    name: 'Mossy Slime',
    art: 'slime',
    palette: { body: '#a855f7', accent: '#6b21a8', eye: '#bef264' },
    tier: 'normal',
    hp: 70,
    damage: 9,
    intervalMs: 7500,
    traits: ['regenerating'],
    music: {
      styleLabel: 'Spore Tide · Rolling Two-Hand Chords',
      keys: ['F', 'B♭'],
      bpmMult: 0.88,
      chordChance: 0.28,
      maxChordSize: 2,
      rhythmStyle: 'flowing',
      handsTogetherBonus: 0.12,
      melodicStyle: 'arpeggio',
      accidentalBias: 'flat',
    },
    taunt: 'Squish! Spores mend every scratch you play!',
  },
  {
    id: 'puffball-bullfrog',
    name: 'Sporeback Toad',
    art: 'toad',
    palette: { body: '#7c3aed', accent: '#2dd4bf', eye: '#bef264' },
    tier: 'normal',
    hp: 84,
    damage: 11,
    intervalMs: 7800,
    traits: ['regenerating'],
    music: {
      styleLabel: 'Cavern Bass · Slow Deep Triads',
      keys: ['E♭', 'A♭'],
      bpmMult: 0.78,
      chordChance: 0.42,
      maxChordSize: 3,
      handBias: 'bass',
      rhythmStyle: 'heavy',
      melodicStyle: 'stomp',
      accidentalBias: 'flat',
      chordVoicing: 'triads',
    },
    taunt: 'GROAN! Spores bloom whenever you fall behind!',
  },
  {
    id: 'mycelial-jester',
    name: 'Mycelial Jester',
    art: 'jester',
    palette: { body: '#a855f7', accent: '#34d399', eye: '#fde047' },
    tier: 'normal',
    hp: 62,
    damage: 10,
    intervalMs: 6300,
    traits: ['swift'],
    music: {
      styleLabel: 'Spore Capers · Dotted Grace Singles',
      keys: ['G', 'D', 'A'],
      bpmMult: 1.0,
      chordCap: 1,
      graceChance: 0.38,
      accidentalBonus: 0.12,
      minRhythm: 3,
      rhythmStyle: 'dotted',
      melodicStyle: 'trill',
      accidentalBias: 'sharp',
    },
    taunt: 'Syncopation and mushrooms — a dizzy duet!',
  },
  {
    id: 'crystal-golem',
    name: 'Crystal Golem',
    art: 'golem',
    palette: { body: '#475569', accent: '#22d3ee', eye: '#67e8f9' },
    tier: 'elite',
    hp: 160,
    damage: 14,
    intervalMs: 7500,
    traits: ['armored'],
    scale: 1.25,
    intents: [
      { kind: 'attack', name: 'Quartz Smash', damageMult: 1 },
      { kind: 'fortify', name: 'Prism Carapace', shield: 24 },
    ],
    music: {
      styleLabel: 'Prismatic Slab · Slow Heavy Triads',
      keys: ['D♭', 'A♭'],
      bpmMult: 0.78,
      chordChance: 0.45,
      maxChordSize: 3,
      rhythmStyle: 'heavy',
      handsTogetherBonus: 0.18,
      melodicStyle: 'stomp',
      chordVoicing: 'triads',
    },
    taunt: 'Resonant stone shatters clumsy fingers.',
  },
  {
    id: 'luminous-siren',
    name: 'Luminous Siren',
    art: 'siren',
    palette: { body: '#2dd4bf', accent: '#c084fc', eye: '#fef08a' },
    tier: 'elite',
    hp: 150,
    damage: 13,
    intervalMs: 6800,
    traits: ['regenerating'],
    scale: 1.25,
    intents: [
      { kind: 'drain', name: 'Harmonic Lure', damageMult: 0.9, heal: 14 },
      { kind: 'fortify', name: 'Bioluminescent Veil', shield: 20 },
      { kind: 'multiHit', name: 'Cadenza Echo', damageMult: 0.55, hits: 2 },
    ],
    music: {
      styleLabel: 'Echoing Hymn · Wide Leaps & Soprano Grace',
      keys: ['B', 'E'],
      bpmMult: 0.98,
      chordCap: 1,
      graceChance: 0.36,
      handBias: 'treble',
      leapDelta: 2,
      rhythmStyle: 'flowing',
      melodicStyle: 'lament',
      accidentalBias: 'sharp',
    },
    taunt: 'Reach for the highest stars — if your hands can keep beat!',
  },

  // =========================================================================
  // Act II — Clockwork Belfry
  // =========================================================================
  {
    id: 'brass-imp',
    name: 'Clockwork Imp',
    art: 'imp',
    palette: { body: '#d97706', accent: '#fbbf24', eye: '#fef08a' },
    tier: 'normal',
    hp: 56,
    damage: 9,
    intervalMs: 6200,
    traits: ['swift'],
    music: {
      styleLabel: 'Escapement Tick · Fast Single March',
      keys: ['D', 'G'],
      bpmMult: 1.18,
      chordCap: 1,
      minRhythm: 2,
      rhythmStyle: 'march',
      graceChance: 0.16,
      melodicStyle: 'ostinato',
      accidentalBias: 'sharp',
    },
    taunt: 'Tick-tock! Keep pace with the escapement!',
  },
  {
    id: 'ticking-spider',
    name: 'Springwork Spider',
    art: 'spider',
    palette: { body: '#92400e', accent: '#f59e0b', eye: '#38bdf8' },
    tier: 'normal',
    hp: 64,
    damage: 10,
    intervalMs: 7000,
    traits: [],
    music: {
      styleLabel: 'Gearwork Skitter · Fast Single Eighths',
      keys: ['A', 'E'],
      bpmMult: 1.15,
      chordCap: 1,
      minRhythm: 2,
      leapDelta: 2,
      melodicStyle: 'pendulum',
      accidentalBias: 'sharp',
    },
    taunt: 'Coiled springs and razor-sharp sixteenth notes!',
  },
  {
    id: 'pendulum-wraith',
    name: 'Pendulum Spirit',
    art: 'ghost',
    palette: { body: '#fcd34d', accent: '#b45309', eye: '#fffbeb' },
    tier: 'normal',
    hp: 68,
    damage: 10,
    intervalMs: 6800,
    traits: [],
    music: {
      styleLabel: 'Swinging Meter · Dotted Alternation',
      keys: ['B♭', 'E♭'],
      bpmMult: 0.96,
      minRhythm: 3,
      rhythmStyle: 'dotted',
      handsTogetherBonus: 0.14,
      melodicStyle: 'pendulum',
      accidentalBias: 'flat',
    },
    taunt: 'Every barline swings closer to midnight…',
  },
  {
    id: 'fugue-harpsichord',
    name: 'Clockwork Harpsichord',
    art: 'harpsichord',
    palette: { body: '#b45309', accent: '#38bdf8', eye: '#fef08a' },
    tier: 'normal',
    hp: 66,
    damage: 10,
    intervalMs: 6700,
    traits: [],
    music: {
      styleLabel: 'Clockwork Fugue · Two-Hand Grace Singles',
      keys: ['D', 'A', 'E'],
      bpmMult: 1.0,
      chordCap: 1,
      graceChance: 0.34,
      handsTogetherBonus: 0.25,
      minRhythm: 2,
      melodicStyle: 'arpeggio',
      accidentalBias: 'sharp',
    },
    taunt: 'Whirr-plink! Two voices strike in mechanical canon!',
  },
  {
    id: 'ticktock-jester',
    name: 'Ticktock Automaton',
    art: 'jester',
    palette: { body: '#f59e0b', accent: '#38bdf8', eye: '#ffffff' },
    tier: 'normal',
    hp: 60,
    damage: 10,
    intervalMs: 6200,
    traits: ['swift'],
    music: {
      styleLabel: 'Winding Chime · Fast Singles & Speed-Up',
      keys: ['E', 'B'],
      bpmMult: 1.1,
      chordCap: 1,
      graceChance: 0.26,
      minRhythm: 3,
      rhythmStyle: 'dotted',
      melodicStyle: 'trill',
      accidentalBias: 'sharp',
      tempoRamp: true,
    },
    taunt: 'Wind the key tighter! Faster every four bars!',
  },
  {
    id: 'bell-warden',
    name: 'Chime Warden',
    art: 'bell',
    palette: { body: '#b45309', accent: '#fbbf24', eye: '#fef08a' },
    tier: 'elite',
    hp: 165,
    damage: 14,
    intervalMs: 7400,
    traits: ['armored'],
    scale: 1.25,
    intents: [
      { kind: 'attack', name: 'Bronze Toll', damageMult: 1 },
      { kind: 'fortify', name: 'Belfry Plate', shield: 24, strength: 1 },
    ],
    music: {
      styleLabel: 'Pealing Bronze · Slow Heavy Brass Triads',
      keys: ['B♭', 'E♭', 'A♭'],
      bpmMult: 0.82,
      chordChance: 0.45,
      maxChordSize: 3,
      rhythmStyle: 'heavy',
      handsTogetherBonus: 0.2,
      melodicStyle: 'arpeggio',
      chordVoicing: 'fifths',
      accidentalBias: 'flat',
    },
    taunt: 'CLANG! No wrong note goes unpunished in the belfry!',
  },
  {
    id: 'brass-templar',
    name: 'Brass Templar',
    art: 'knight',
    palette: { body: '#d97706', accent: '#fbbf24', eye: '#fef08a' },
    tier: 'elite',
    hp: 170,
    damage: 15,
    intervalMs: 7100,
    traits: ['armored'],
    scale: 1.25,
    intents: [
      { kind: 'attack', name: 'Piston Halberd', damageMult: 1 },
      { kind: 'fortify', name: 'Clockwork Shield', shield: 26, strength: 2 },
      { kind: 'heavy', name: 'Grand Strike', damageMult: 1.5 },
    ],
    music: {
      styleLabel: 'Marching Regiment · Slow Heavy Triads',
      keys: ['B♭', 'E♭', 'A♭'],
      bpmMult: 0.86,
      chordChance: 0.48,
      maxChordSize: 3,
      rhythmStyle: 'march',
      handsTogetherBonus: 0.24,
      melodicStyle: 'ostinato',
      chordVoicing: 'triads',
      accidentalBias: 'flat',
    },
    taunt: 'LOCK STEP! Steel boots fall cleanly on the downbeat!',
  },

  // =========================================================================
  // Act II Bosses (Fungal Grotto & Clockwork Belfry)
  // =========================================================================
  {
    id: 'banshee-diva',
    name: 'The Banshee Diva',
    art: 'ghost',
    palette: { body: '#e879f9', accent: '#9333ea', eye: '#fef08a' },
    tier: 'boss',
    hp: 300,
    damage: 17,
    intervalMs: 6000,
    traits: ['swift'],
    scale: 1.6,
    crown: true,
    bossIcon: '👻',
    archetype: 'Spectral Soprano · Aria Siphon, Shield & Trill Flurry',
    music: {
      styleLabel: 'High Coloratura · Soprano Singles & Grace',
      keys: ['E', 'B', 'A'],
      bpmMult: 1.04,
      chordCap: 1,
      graceChance: 0.42,
      handBias: 'treble',
      accidentalBonus: 0.1,
      leapDelta: 2,
      melodicStyle: 'trill',
      accidentalBias: 'sharp',
    },
    intents: [
      { kind: 'attack', name: 'Piercing Aria', damageMult: 1 },
      { kind: 'drain', name: 'Soul Siphon', damageMult: 0.9, heal: 20 },
      { kind: 'multiHit', name: 'Coloratura Trill', damageMult: 0.45, hits: 3 },
      { kind: 'fortify', name: 'Phantom Veil', shield: 28, strength: 2 },
    ],
    phase2: { title: 'HIGH C CRESCENDO!', speedMult: 0.8, strength: 3 },
    taunt: 'Listen to my aria — and tremble!',
  },
  {
    id: 'mycelial-hydra',
    name: 'The Spore Hydra',
    art: 'hydra',
    palette: { body: '#10b981', accent: '#a855f7', eye: '#bef264' },
    tier: 'boss',
    hp: 310,
    damage: 15,
    intervalMs: 6300,
    traits: ['regenerating'],
    scale: 1.65,
    crown: true,
    bossIcon: '🐍',
    archetype: 'Three-Headed Terror · Rapid Multi-Hit & Venom Growth',
    music: {
      styleLabel: 'Three-Headed Chord · Triads & Eighths',
      keys: ['A♭', 'D♭', 'E♭'],
      bpmMult: 0.96,
      chordChance: 0.45,
      maxChordSize: 3,
      minRhythm: 2,
      handsTogetherBonus: 0.22,
      melodicStyle: 'arpeggio',
      chordVoicing: 'triads',
      accidentalBias: 'flat',
    },
    intents: [
      { kind: 'multiHit', name: 'Triple Fang Chord', damageMult: 0.42, hits: 3 },
      { kind: 'buff', name: 'Mycelial Surge', strength: 3, heal: 18 },
      { kind: 'multiHit', name: 'Venomous Scale', damageMult: 0.6, hits: 2 },
      { kind: 'fortify', name: 'Spore Cocoon', shield: 26 },
    ],
    phase2: { title: 'FRENZIED HEADS!', speedMult: 0.8, strength: 3 },
    taunt: 'Cut one melody down, and three louder heads sprout!',
  },
  {
    id: 'grand-metronome',
    name: 'The Grand Metronome',
    art: 'automaton',
    palette: { body: '#d97706', accent: '#38bdf8', eye: '#fef08a' },
    tier: 'boss',
    hp: 320,
    damage: 16,
    intervalMs: 6400,
    traits: ['armored'],
    scale: 1.65,
    crown: true,
    bossIcon: '⚙️',
    archetype: 'Clockwork Arbiter · Shield, Tempo Lock & Hyper-Chord',
    music: {
      styleLabel: 'Relentless Clock · Brisk Singles & Speed-Up',
      keys: ['D', 'A', 'E'],
      bpmMult: 1.12,
      chordCap: 1,
      minRhythm: 2,
      rhythmStyle: 'march',
      handsTogetherBonus: 0.22,
      melodicStyle: 'ostinato',
      accidentalBias: 'sharp',
      tempoRamp: true,
    },
    intents: [
      { kind: 'fortify', name: 'Gearwork Aegis', shield: 30 },
      { kind: 'attack', name: 'Pendulum Sweep', damageMult: 1 },
      { kind: 'charge', name: 'Wind the Mainspring', strength: 3, intervalMult: 0.82 },
      { kind: 'heavy', name: 'Midnight Strike', damageMult: 1.65 },
    ],
    phase2: { title: 'ALLEGRO OVERDRIVE!', speedMult: 0.78, shield: 32, strength: 2 },
    taunt: 'TICK. TOCK. ZERO RUBATO ALLOWED.',
  },

  // =========================================================================
  // Act III — Dragon's Discord
  // =========================================================================
  {
    id: 'fire-imp',
    name: 'Fire Imp',
    art: 'imp',
    palette: { body: '#ef4444', accent: '#f97316', eye: '#fef08a' },
    tier: 'normal',
    hp: 60,
    damage: 10,
    intervalMs: 6000,
    traits: ['swift'],
    music: {
      styleLabel: 'Scorching Sparks · Fast Chromatic Singles',
      keys: ['E', 'B'],
      bpmMult: 1.18,
      chordCap: 1,
      graceChance: 0.28,
      accidentalBonus: 0.12,
      rhythmStyle: 'march',
      melodicStyle: 'trill',
      accidentalBias: 'sharp',
    },
    taunt: 'Hehe! Play faster or get singed!',
  },
  {
    id: 'obsidian-golem',
    name: 'Obsidian Golem',
    art: 'golem',
    palette: { body: '#1e1b4b', accent: '#f97316', eye: '#fbbf24' },
    tier: 'normal',
    hp: 90,
    damage: 12,
    intervalMs: 8000,
    traits: ['armored'],
    music: {
      styleLabel: 'Molten Monolith · Extra Slow Bass Triads',
      keys: ['D♭', 'G♭', 'A♭'],
      bpmMult: 0.74,
      chordChance: 0.55,
      maxChordSize: 3,
      handBias: 'bass',
      rhythmStyle: 'heavy',
      melodicStyle: 'stomp',
      chordVoicing: 'fifths',
      accidentalBias: 'flat',
    },
    taunt: 'Volcanic glass dulls every timid strike.',
  },
  {
    id: 'goblin-shaman',
    name: 'Goblin Shaman',
    art: 'goblin',
    palette: { body: '#16a34a', accent: '#a855f7', eye: '#f472b6' },
    tier: 'normal',
    hp: 70,
    damage: 10,
    intervalMs: 7000,
    traits: ['regenerating'],
    music: {
      styleLabel: 'Hex Progression · Dotted Chords & Shifts',
      keys: ['A♭', 'E♭', 'B♭'],
      bpmMult: 0.94,
      accidentalBonus: 0.2,
      minRhythm: 3,
      rhythmStyle: 'dotted',
      chordChance: 0.3,
      maxChordSize: 3,
      melodicStyle: 'lament',
      chordVoicing: 'triads',
      accidentalBias: 'flat',
    },
    taunt: 'Chanting a dark progression to mend my wounds!',
  },
  {
    id: 'ember-phoenix',
    name: 'Ember Phoenix',
    art: 'phoenix',
    palette: { body: '#f97316', accent: '#fde047', eye: '#ffffff' },
    tier: 'normal',
    hp: 68,
    damage: 11,
    intervalMs: 6100,
    traits: ['swift'],
    music: {
      styleLabel: 'Solar Fanfare · Fast Treble Singles & Grace',
      keys: ['E', 'B', 'F♯'],
      bpmMult: 1.18,
      chordCap: 1,
      graceChance: 0.36,
      handBias: 'treble',
      leapDelta: 2,
      melodicStyle: 'arpeggio',
      accidentalBias: 'sharp',
    },
    taunt: 'SCREE! Soar high above the staff or burn!',
  },
  {
    id: 'magma-mimic',
    name: 'Magma Harpsichord',
    art: 'harpsichord',
    palette: { body: '#450a0a', accent: '#f97316', eye: '#fde047' },
    tier: 'normal',
    hp: 82,
    damage: 12,
    intervalMs: 7000,
    traits: [],
    music: {
      styleLabel: 'Clinker Keys · Flat Triads & Accidentals',
      keys: ['D♭', 'A♭', 'E♭'],
      bpmMult: 0.9,
      chordChance: 0.48,
      maxChordSize: 3,
      accidentalBonus: 0.16,
      minRhythm: 2,
      melodicStyle: 'pendulum',
      chordVoicing: 'triads',
      accidentalBias: 'flat',
    },
    taunt: 'Red-hot strings bite back on every slip!',
  },
  {
    id: 'shadow-wraith',
    name: 'Shadow Wraith',
    art: 'ghost',
    palette: { body: '#1f2937', accent: '#dc2626', eye: '#ef4444' },
    tier: 'elite',
    hp: 170,
    damage: 15,
    intervalMs: 6500,
    traits: ['swift'],
    scale: 1.25,
    intents: [
      { kind: 'attack', name: 'Umbral Slash', damageMult: 1 },
      { kind: 'multiHit', name: 'Phantom Flurry', damageMult: 0.6, hits: 2 },
    ],
    music: {
      styleLabel: 'Nocturne Assassin · Dotted Grace Singles',
      keys: ['F♯', 'C♯', 'B'],
      bpmMult: 1.04,
      chordCap: 1,
      graceChance: 0.38,
      accidentalBonus: 0.14,
      minRhythm: 3,
      rhythmStyle: 'dotted',
      melodicStyle: 'lament',
      accidentalBias: 'sharp',
    },
    taunt: 'Silence falls before the final door…',
  },
  {
    id: 'cinder-knight',
    name: 'Cinder Templar',
    art: 'knight',
    palette: { body: '#991b1b', accent: '#fb923c', eye: '#fde047' },
    tier: 'elite',
    hp: 185,
    damage: 16,
    intervalMs: 7000,
    traits: ['armored'],
    scale: 1.28,
    intents: [
      { kind: 'attack', name: 'Pyre Halberd', damageMult: 1 },
      { kind: 'fortify', name: 'Magma Plate', shield: 28, strength: 2 },
      { kind: 'heavy', name: 'Meteor Cleave', damageMult: 1.55 },
    ],
    music: {
      styleLabel: 'Smoldering Vanguard · Slow Heavy Triads',
      keys: ['B', 'F♯'],
      bpmMult: 0.86,
      chordChance: 0.52,
      maxChordSize: 3,
      rhythmStyle: 'heavy',
      handsTogetherBonus: 0.25,
      melodicStyle: 'ostinato',
      chordVoicing: 'triads',
      accidentalBias: 'sharp',
    },
    taunt: 'HOLD THE LINE! Both hands strike together!',
  },

  // =========================================================================
  // Act III — Astral Spire
  // =========================================================================
  {
    id: 'star-wisp',
    name: 'Nebula Wisp',
    art: 'ghost',
    palette: { body: '#a78bfa', accent: '#4f46e5', eye: '#fde047' },
    tier: 'normal',
    hp: 64,
    damage: 10,
    intervalMs: 6200,
    traits: ['swift'],
    music: {
      styleLabel: 'Meteor Streak · Blazing Single Leaps',
      keys: ['B', 'F♯'],
      bpmMult: 1.18,
      chordCap: 1,
      graceChance: 0.28,
      handBias: 'treble',
      leapDelta: 2,
      melodicStyle: 'arpeggio',
      accidentalBias: 'sharp',
    },
    taunt: 'A comet streaks faster than your sight!',
  },
  {
    id: 'void-spider',
    name: 'Constellation Weaver',
    art: 'spider',
    palette: { body: '#312e81', accent: '#e879f9', eye: '#facc15' },
    tier: 'normal',
    hp: 74,
    damage: 11,
    intervalMs: 6900,
    traits: [],
    music: {
      styleLabel: 'Cosmic Silk · Eighths & Chromatic Lace',
      keys: ['E♭', 'A♭', 'D♭'],
      bpmMult: 1.04,
      accidentalBonus: 0.14,
      minRhythm: 2,
      leapDelta: 1,
      melodicStyle: 'pendulum',
      accidentalBias: 'flat',
    },
    taunt: 'Spinning starlight silk across the treble staff…',
  },
  {
    id: 'astral-golem',
    name: 'Starforged Construct',
    art: 'golem',
    palette: { body: '#334155', accent: '#a855f7', eye: '#fde047' },
    tier: 'normal',
    hp: 92,
    damage: 12,
    intervalMs: 7800,
    traits: ['armored'],
    music: {
      styleLabel: 'Meteorite Slab · Slow Two-Hand Triads',
      keys: ['G♭', 'D♭'],
      bpmMult: 0.78,
      chordChance: 0.55,
      maxChordSize: 3,
      rhythmStyle: 'heavy',
      handsTogetherBonus: 0.25,
      melodicStyle: 'stomp',
      chordVoicing: 'triads',
      accidentalBias: 'flat',
    },
    taunt: 'Carved from fallen meteors and sharp key signatures.',
  },
  {
    id: 'comet-phoenix',
    name: 'Comet Phoenix',
    art: 'phoenix',
    palette: { body: '#6366f1', accent: '#f472b6', eye: '#fef08a' },
    tier: 'normal',
    hp: 72,
    damage: 11,
    intervalMs: 6000,
    traits: ['swift'],
    music: {
      styleLabel: 'Comet Trail · Extreme Key Speed & Grace',
      keys: ['F♯', 'C♯', 'B'],
      bpmMult: 1.2,
      chordCap: 1,
      graceChance: 0.38,
      handBias: 'treble',
      leapDelta: 2,
      melodicStyle: 'arpeggio',
      accidentalBias: 'sharp',
    },
    taunt: 'Blazing stardust drips off every sharp grace note!',
  },
  {
    id: 'stardust-jester',
    name: 'Stardust Trickster',
    art: 'jester',
    palette: { body: '#4f46e5', accent: '#34d399', eye: '#fde047' },
    tier: 'normal',
    hp: 70,
    damage: 11,
    intervalMs: 6300,
    traits: [],
    music: {
      styleLabel: 'Astral Trickster · Dotted Grace Singles',
      keys: ['G♭', 'D♭', 'A♭'],
      bpmMult: 1.02,
      chordCap: 1,
      graceChance: 0.42,
      accidentalBonus: 0.18,
      minRhythm: 3,
      rhythmStyle: 'dotted',
      melodicStyle: 'trill',
      accidentalBias: 'flat',
    },
    taunt: 'Six flats and dotted rhythms? Now you are juggling!',
  },
  {
    id: 'eclipse-hydra',
    name: 'Eclipse Hydra',
    art: 'hydra',
    palette: { body: '#4c1d95', accent: '#f43f5e', eye: '#fde047' },
    tier: 'elite',
    hp: 175,
    damage: 15,
    intervalMs: 6800,
    traits: ['regenerating'],
    scale: 1.25,
    intents: [
      { kind: 'attack', name: 'Twin Snap', damageMult: 1 },
      { kind: 'multiHit', name: 'Eclipse Fangs', damageMult: 0.45, hits: 3 },
    ],
    music: {
      styleLabel: 'Eclipse Sonata · Relentless Dotted Triads',
      keys: ['C♯', 'F♯', 'G♭'],
      bpmMult: 0.96,
      chordChance: 0.48,
      maxChordSize: 3,
      minRhythm: 3,
      handsTogetherBonus: 0.22,
      melodicStyle: 'arpeggio',
      chordVoicing: 'triads',
    },
    taunt: 'Three shadowed jaws devour the golden cadence!',
  },
  {
    id: 'celestial-siren',
    name: 'Nebula Siren',
    art: 'siren',
    palette: { body: '#a855f7', accent: '#f472b6', eye: '#ffffff' },
    tier: 'elite',
    hp: 178,
    damage: 15,
    intervalMs: 6500,
    traits: ['swift'],
    scale: 1.28,
    intents: [
      { kind: 'multiHit', name: 'Starlight Trill', damageMult: 0.5, hits: 3 },
      { kind: 'drain', name: 'Astral Song', damageMult: 0.85, heal: 16 },
      { kind: 'fortify', name: 'Prism Aura', shield: 24 },
    ],
    music: {
      styleLabel: 'Nebula Nocturne · 2-Hand Triads & Grace',
      keys: ['E', 'A', 'D♭'],
      bpmMult: 0.98,
      graceChance: 0.36,
      chordChance: 0.42,
      maxChordSize: 3,
      handsTogetherBonus: 0.24,
      melodicStyle: 'trill',
      chordVoicing: 'triads',
    },
    taunt: 'Answer my celestial trills on time, mortal!',
  },

  // =========================================================================
  // Act III Bosses (Dragon's Discord & Astral Spire)
  // =========================================================================
  {
    id: 'discordia-dragon',
    name: 'Discordia the Dragon',
    art: 'dragon',
    palette: { body: '#991b1b', accent: '#f59e0b', eye: '#fde047' },
    tier: 'boss',
    hp: 380,
    damage: 20,
    intervalMs: 6500,
    traits: ['armored'],
    scale: 1.7,
    crown: true,
    bossIcon: '🐉',
    archetype: 'Pyre Wyrm · Heavy Flame, Dragon Scales & Wing Flurry',
    music: {
      styleLabel: 'Wyrm Fury · Crushing Two-Hand Triads & Roar',
      keys: ['B', 'F♯', 'E♭'],
      bpmMult: 0.96,
      chordChance: 0.55,
      maxChordSize: 3,
      accidentalBonus: 0.14,
      minRhythm: 3,
      handsTogetherBonus: 0.3,
      leapDelta: 2,
      melodicStyle: 'stomp',
      chordVoicing: 'triads',
    },
    intents: [
      { kind: 'attack', name: 'Claw Rend', damageMult: 1 },
      { kind: 'fortify', name: 'Molten Scales', shield: 34, strength: 2 },
      { kind: 'multiHit', name: 'Wingstorm Beats', damageMult: 0.5, hits: 3 },
      { kind: 'heavy', name: 'Dissonant Hellfire', damageMult: 1.55 },
    ],
    phase2: { title: 'INFERNO CODA!', speedMult: 0.78, shield: 30, strength: 3 },
    taunt: 'ALL HARMONY BURNS IN MY DISSONANCE!',
  },
  {
    id: 'iron-carillon',
    name: 'The Iron Carillon',
    art: 'bell',
    palette: { body: '#78350f', accent: '#ef4444', eye: '#fde047' },
    tier: 'boss',
    hp: 390,
    damage: 18,
    intervalMs: 6500,
    traits: ['armored'],
    scale: 1.7,
    crown: true,
    bossIcon: '🔔',
    archetype: 'Siege Bell · Iron Tolling, Echo Flurry & Shatter Chime',
    music: {
      styleLabel: 'Siege Chimes · Slow Heavy Triads & Speed-Up',
      keys: ['D♭', 'G♭', 'A♭'],
      bpmMult: 0.84,
      chordChance: 0.58,
      maxChordSize: 3,
      minRhythm: 3,
      rhythmStyle: 'heavy',
      handsTogetherBonus: 0.28,
      melodicStyle: 'ostinato',
      chordVoicing: 'fifths',
      accidentalBias: 'flat',
      tempoRamp: true,
    },
    intents: [
      { kind: 'fortify', name: 'Iron Reverberation', shield: 36 },
      { kind: 'multiHit', name: 'Double Clapper', damageMult: 0.65, hits: 2 },
      { kind: 'charge', name: 'Gather Resonance', strength: 3, intervalMult: 0.85 },
      { kind: 'heavy', name: 'Doom Knell', damageMult: 1.65 },
    ],
    phase2: { title: 'APOCALYPSE TOLL!', speedMult: 0.8, shield: 40, strength: 3 },
    taunt: 'ONE FINAL PEAL SHALL SHATTER EVERY CHORD!',
  },
  {
    id: 'seraph-silence',
    name: 'Seraph of Silence',
    art: 'celestial',
    palette: { body: '#6366f1', accent: '#f472b6', eye: '#fef08a' },
    tier: 'boss',
    hp: 400,
    damage: 18,
    intervalMs: 6200,
    traits: ['swift'],
    scale: 1.68,
    crown: true,
    bossIcon: '🌌',
    archetype: 'Astral Archon · Stardust Aegis, Siphon & Supernova',
    music: {
      styleLabel: 'Astral Requiem · Ornaments, Triads & Speed',
      keys: ['F♯', 'C♯', 'C♭'],
      bpmMult: 1.12,
      graceChance: 0.42,
      chordChance: 0.48,
      maxChordSize: 3,
      accidentalBonus: 0.16,
      minRhythm: 3,
      handsTogetherBonus: 0.3,
      leapDelta: 2,
      melodicStyle: 'lament',
      chordVoicing: 'triads',
      accidentalBias: 'sharp',
    },
    intents: [
      { kind: 'multiHit', name: 'Starlight Spears', damageMult: 0.45, hits: 3 },
      { kind: 'fortify', name: 'Nebula Barrier', shield: 34, strength: 2 },
      { kind: 'drain', name: 'Void Absorption', damageMult: 0.9, heal: 24 },
      { kind: 'heavy', name: 'Supernova Requiem', damageMult: 1.55 },
    ],
    phase2: { title: 'ECLIPSE SONATA!', speedMult: 0.78, shield: 35, strength: 4 },
    taunt: 'Even the stars bow when the final rest is written.',
  },
  // --- Catacombs expansions ---
  {
    id: 'monolith-golem',
    name: 'Monolith Golem',
    art: 'golem',
    palette: { body: '#64748b', accent: '#cbd5e1', eye: '#fbbf24' },
    tier: 'normal',
    hp: 96,
    damage: 12,
    intervalMs: 8500,
    traits: ['armored'],
    scale: 1.32,
    archetype: 'Low-Register Block Chords · Slow Stone Slam',
    music: {
      styleLabel: 'Monolith Slams · Heavy Low Chords',
      bpmMult: 0.85,
      chordChance: 0.45,
      maxChordSize: 3,
      maxRhythm: 1,
      rhythmStyle: 'heavy',
      handBias: 'bass',
      melodicStyle: 'stomp',
      chordVoicing: 'triads',
    },
    taunt: 'HEAVY FISTS BRING DOWN THE ENTIRE BASS CLEF!',
  },
  {
    id: 'cluster-ogre',
    name: 'Cluster Ogre',
    art: 'golem',
    palette: { body: '#7c2d12', accent: '#fb923c', eye: '#fde047' },
    tier: 'normal',
    hp: 84,
    damage: 11,
    intervalMs: 7400,
    traits: [],
    scale: 1.24,
    archetype: 'Brute Tone Clusters · Crushing Seconds',
    music: {
      styleLabel: 'Clumsy Smashes · Tone Clusters',
      bpmMult: 0.92,
      chordChance: 0.4,
      maxChordSize: 3,
      rhythmStyle: 'heavy',
      melodicStyle: 'stomp',
      chordVoicing: 'clusters',
    },
    taunt: 'WHY PLAY ONE KEY WHEN THREE KEYS AT ONCE HURTS MORE?!',
  },
  // --- Sunken Conservatory expansions ---
  {
    id: 'echo-mimic',
    name: 'Echo Mimic',
    art: 'ghost',
    palette: { body: '#38bdf8', accent: '#e0f2fe', eye: '#0284c7' },
    tier: 'normal',
    hp: 62,
    damage: 9,
    intervalMs: 6800,
    traits: [],
    archetype: 'Retrograde & Inversion · Mirrored Motifs',
    music: {
      styleLabel: 'Echo Phrases · Retrograde & Mirror',
      chordCap: 1,
      rhythmStyle: 'flowing',
      melodicStyle: 'echo',
    },
    taunt: 'Play a phrase if you dare — hear it hurled back reversed.',
  },
  {
    id: 'mirror-twin',
    name: 'Mirror Twin',
    art: 'glacier',
    palette: { body: '#bae6fd', accent: '#c084fc', eye: '#ffffff' },
    tier: 'elite',
    hp: 155,
    damage: 13,
    intervalMs: 7000,
    traits: ['armored'],
    scale: 1.32,
    archetype: 'Rotating Inversions · Symmetrical Frost',
    music: {
      styleLabel: 'Crystal Inversions · Root, 1st & 2nd',
      keys: ['F', 'B♭', 'E♭'],
      chordChance: 0.45,
      maxChordSize: 3,
      rhythmStyle: 'flowing',
      melodicStyle: 'arpeggio',
      chordVoicing: 'inversions',
    },
    intents: [
      { kind: 'attack', name: 'Root Reflection', damageMult: 1 },
      { kind: 'fortify', name: 'Facet Mirror', shield: 22 },
      { kind: 'multiHit', name: 'Symmetry Split', damageMult: 0.55, hits: 2 },
    ],
    taunt: 'Root, first, second... every chord wears three faces.',
  },
  // --- Fungal Grotto expansions ---
  {
    id: 'blues-bayou-toad',
    name: 'Blues Bayou Toad',
    art: 'toad',
    palette: { body: '#0d9488', accent: '#5eead4', eye: '#fde047' },
    tier: 'normal',
    hp: 76,
    damage: 10,
    intervalMs: 7600,
    traits: ['regenerating'],
    scale: 1.15,
    archetype: 'Blues Licks · Blue-Note Croaks',
    music: {
      styleLabel: 'Bayou Blues · Swung Licks & Blue Notes',
      keys: ['C', 'F', 'B♭'],
      bpmMult: 0.9,
      accidentalBonus: 0.16,
      accidentalBias: 'flat',
      rhythmStyle: 'dotted',
      melodicStyle: 'stomp',
      scaleFilter: 'blues',
      chordCap: 2,
      chordVoicing: 'fifths',
      handBias: 'bass',
    },
    taunt: 'Ribbit... bend that flatted fifth low and slow, traveler.',
  },
  {
    id: 'tritone-banshee',
    name: 'Tritone Banshee',
    art: 'ghost',
    palette: { body: '#a855f7', accent: '#f43f5e', eye: '#fef08a' },
    tier: 'elite',
    hp: 158,
    damage: 14,
    intervalMs: 6500,
    traits: ['swift'],
    scale: 1.32,
    archetype: "Devil's Interval · Wailing Dissolve",
    music: {
      styleLabel: "Devil's Interval · Tritone Shrieks",
      keys: ['E♭', 'A', 'E'],
      accidentalBonus: 0.22,
      leapDelta: 2,
      rhythmStyle: 'dotted',
      melodicStyle: 'tritone',
      chordCap: 2,
    },
    intents: [
      { kind: 'attack', name: 'Diabolus Wail', damageMult: 1 },
      { kind: 'drain', name: 'Siphon Harmonics', damageMult: 0.85, heal: 14 },
      { kind: 'heavy', name: 'Augmented Piercer', damageMult: 1.45 },
    ],
    taunt: 'Hear the forbidden interval shriek across the spores!',
  },
  // --- Clockwork Belfry expansions ---
  {
    id: 'staccato-swarm',
    name: 'Staccato Swarm',
    art: 'bat',
    palette: { body: '#d97706', accent: '#fde68a', eye: '#ffffff' },
    tier: 'normal',
    hp: 58,
    damage: 8,
    intervalMs: 5600,
    traits: ['swift'],
    scale: 1.05,
    archetype: 'Brass Beetles · High-Register Rapid Trills',
    music: {
      styleLabel: 'Metallic Swarm · Rapid High Trills',
      bpmMult: 1.08,
      minRhythm: 2,
      chordCap: 1,
      handBias: 'treble',
      melodicStyle: 'trill',
    },
    taunt: 'Bzzz-tik-tik-tik! Keep those fingertips light above the staff!',
  },
  {
    id: 'syncopated-imp',
    name: 'Syncopated Imp',
    art: 'jester',
    palette: { body: '#f59e0b', accent: '#1e1b4b', eye: '#38bdf8' },
    tier: 'normal',
    hp: 66,
    damage: 10,
    intervalMs: 6500,
    traits: ['swift'],
    archetype: 'Off-Beat Trickster · Syncopated Strikes',
    music: {
      styleLabel: 'Off-Beat Dodges · Syncopated Rhythm',
      keys: ['D', 'G', 'A'],
      minRhythm: 2,
      chordCap: 1,
      rhythmStyle: 'syncopated',
      melodicStyle: 'pendulum',
    },
    taunt: 'Why strike on Beat 1 when stealing the "and" is twice as fun?!',
  },
  // --- Dragon's Discord expansions ---
  {
    id: 'cinder-mirage',
    name: 'Desert Mirage',
    art: 'siren',
    palette: { body: '#fb923c', accent: '#fde047', eye: '#ef4444' },
    tier: 'normal',
    hp: 78,
    damage: 11,
    intervalMs: 6900,
    traits: [],
    archetype: 'Harmonic Minor · Winding Heat-Haze Melodies',
    music: {
      styleLabel: 'Harmonic Mirage · Winding Phrygian Runs',
      keys: ['D', 'A', 'E'],
      accidentalBonus: 0.2,
      accidentalBias: 'sharp',
      rhythmStyle: 'flowing',
      melodicStyle: 'lament',
      scaleFilter: 'harmonicMinor',
      chordCap: 2,
    },
    taunt: 'Follow my raised seventh through shimmering volcanic sands...',
  },
  {
    id: 'staircase-wyrm',
    name: 'Staircase Wyrm',
    art: 'dragon',
    palette: { body: '#b91c1c', accent: '#fbbf24', eye: '#ffffff' },
    tier: 'elite',
    hp: 182,
    damage: 15,
    intervalMs: 6900,
    traits: [],
    scale: 1.38,
    archetype: 'Serpent Scales · Rapid Scale Cascades',
    music: {
      styleLabel: 'Serpent Scales · Ascending & Descending',
      keys: ['E', 'B', 'A♭'],
      bpmMult: 1.06,
      minRhythm: 2,
      rhythmStyle: 'march',
      melodicStyle: 'scaleRun',
      chordCap: 2,
    },
    intents: [
      { kind: 'multiHit', name: 'Scale Sweep', damageMult: 0.55, hits: 2 },
      { kind: 'charge', name: 'Coil Tension', strength: 2 },
      { kind: 'heavy', name: 'Octave Cascade', damageMult: 1.5 },
    ],
    taunt: 'Eight fingers up, eight fingers down — stumble once and burn!',
  },
  // --- Astral Spire expansions ---
  {
    id: 'pentatonic-monk',
    name: 'Pentatonic Monk',
    art: 'celestial',
    palette: { body: '#2dd4bf', accent: '#e0f2fe', eye: '#fef08a' },
    tier: 'normal',
    hp: 82,
    damage: 11,
    intervalMs: 6600,
    traits: ['swift'],
    archetype: 'Five-Note Discipline · Serene Flowing Forms',
    music: {
      styleLabel: 'Pentatonic Flow · Fast Five-Note Forms',
      keys: ['G', 'D', 'F♯'],
      bpmMult: 1.05,
      minRhythm: 2,
      rhythmStyle: 'flowing',
      melodicStyle: 'scaleRun',
      scaleFilter: 'pentatonic',
      chordCap: 2,
      chordVoicing: 'fifths',
    },
    taunt: 'Five pure tones, flowing like water, strike faster than thunder.',
  },
  {
    id: 'void-aberration',
    name: 'Void Aberration',
    art: 'hydra',
    palette: { body: '#4c1d95', accent: '#f472b6', eye: '#38bdf8' },
    tier: 'elite',
    hp: 188,
    damage: 16,
    intervalMs: 6700,
    traits: [],
    scale: 1.38,
    archetype: 'Twelve-Tone Anomaly · Non-Repeating Pitch Rows',
    music: {
      styleLabel: 'Twelve-Tone Void · Atonal Rows',
      keys: ['C', 'F♯', 'D♭'],
      accidentalBonus: 0.3,
      leapDelta: 2,
      minRhythm: 2,
      rhythmStyle: 'syncopated',
      melodicStyle: 'atonal',
      chordCap: 2,
    },
    intents: [
      { kind: 'attack', name: 'Serial Strike', damageMult: 1 },
      { kind: 'charge', name: 'Row Inversion', strength: 3, intervalMult: 0.88 },
      { kind: 'multiHit', name: 'Dodecaphonic Shred', damageMult: 0.5, hits: 3 },
    ],
    taunt: 'N0 H0M3 K3Y. ALL TWELVE TONES DEMAND EQUAL TRIBUTE.',
  },
];

export const BIOMES: readonly BiomeDef[] = [
  {
    id: 'catacombs',
    act: 0,
    name: 'Catacombs of Cacophony',
    icon: '🕯️',
    subtitle: 'Torchlit stone vaults echoing with rattling bones and sharp-edged slimes.',
    aura: {
      name: 'Crypt Echo',
      icon: '🕯️',
      summary: '+10% Crit damage & +10% Gold from battles.',
    },
    theme: {
      wall: '#272042',
      wallDark: '#161129',
      floor: '#1c1830',
      torch: '#f97316',
      backdrop: 'catacombs',
      particle: '#fbbf24',
      mapAccent: '#f97316',
    },
    normals: ['offkey-slime', 'flat-bat', 'skeletal-drummer', 'trill-imp', 'crypt-toad', 'monolith-golem', 'cluster-ogre'],
    elites: ['goblin-bandmaster', 'phantom-harpsichord'],
    bosses: ['bone-conductor', 'slime-choir'],
  },
  {
    id: 'conservatory',
    act: 0,
    name: 'Sunken Conservatory',
    icon: '❄️',
    subtitle: 'Frost-draped glasshouse vaults where frozen pipes chime in brittle fifths.',
    aura: {
      name: 'Brittle Frost',
      icon: '❄️',
      summary: 'Foes start with Frost Shield (+12% HP); enemy timers 10% slower.',
    },
    theme: {
      wall: '#17324d',
      wallDark: '#0b1a2e',
      floor: '#10243a',
      torch: '#38bdf8',
      backdrop: 'conservatory',
      particle: '#bae6fd',
      mapAccent: '#38bdf8',
    },
    normals: ['frost-bat', 'icicle-slime', 'skeletal-cellist', 'snowflake-siren', 'frost-croaker', 'echo-mimic'],
    elites: ['frost-sentinel', 'ivory-cavalier', 'mirror-twin'],
    bosses: ['glacier-organist', 'slime-choir'],
  },
  {
    id: 'fungal',
    act: 1,
    name: 'Fungal Grotto',
    icon: '🍄',
    subtitle: 'Bioluminescent caverns pulsing with spores that knit wounds mid-aria.',
    aura: {
      name: 'Spore Bloom',
      icon: '🍄',
      summary: 'Monsters heal 4% on turn; every 8-combo heals Hero +3 HP.',
    },
    theme: {
      wall: '#1b2c38',
      wallDark: '#0f1b24',
      floor: '#13242b',
      torch: '#22d3ee',
      backdrop: 'fungal',
      particle: '#a3e635',
      mapAccent: '#2dd4bf',
    },
    normals: ['spore-spider', 'wailing-ghost', 'mossy-slime', 'puffball-bullfrog', 'mycelial-jester', 'blues-bayou-toad'],
    elites: ['crystal-golem', 'luminous-siren', 'tritone-banshee'],
    bosses: ['banshee-diva', 'mycelial-hydra'],
  },
  {
    id: 'clockwork',
    act: 1,
    name: 'Clockwork Belfry',
    icon: '⚙️',
    subtitle: 'Towering brass escapements and spinning cogs demanding razor rhythm.',
    aura: {
      name: 'Precision Gears',
      icon: '⚙️',
      summary: '+15% Crit dmg, +25% Perfect Fury charge, +8% faster enemy timers.',
    },
    theme: {
      wall: '#31251b',
      wallDark: '#1b130d',
      floor: '#261b13',
      torch: '#f59e0b',
      backdrop: 'clockwork',
      particle: '#fcd34d',
      mapAccent: '#fbbf24',
    },
    normals: ['brass-imp', 'ticking-spider', 'pendulum-wraith', 'fugue-harpsichord', 'ticktock-jester', 'staccato-swarm', 'syncopated-imp'],
    elites: ['bell-warden', 'brass-templar'],
    bosses: ['grand-metronome', 'banshee-diva'],
  },
  {
    id: 'volcano',
    act: 2,
    name: "Dragon's Discord",
    icon: '🌋',
    subtitle: 'Molten basalt fissures where every note strikes like forged steel.',
    aura: {
      name: 'Molten Crescendo',
      icon: '🌋',
      summary: 'Both Hero and Monsters deal +15% damage.',
    },
    theme: {
      wall: '#381a24',
      wallDark: '#1e0c12',
      floor: '#261116',
      torch: '#ef4444',
      backdrop: 'volcano',
      particle: '#fb923c',
      mapAccent: '#ef4444',
    },
    normals: ['fire-imp', 'obsidian-golem', 'goblin-shaman', 'ember-phoenix', 'magma-mimic', 'cinder-mirage'],
    elites: ['shadow-wraith', 'cinder-knight', 'staircase-wyrm'],
    bosses: ['discordia-dragon', 'iron-carillon'],
  },
  {
    id: 'astral',
    act: 2,
    name: 'Astral Spire',
    icon: '🌌',
    subtitle: 'Starlit obsidian colonnades suspended above an infinite cosmic staff.',
    aura: {
      name: 'Celestial Key',
      icon: '🌌',
      summary: 'Crits grant Hero +3 Shield; sharper harmonic intervals.',
    },
    theme: {
      wall: '#1e1945',
      wallDark: '#0c0924',
      floor: '#151034',
      torch: '#c084fc',
      backdrop: 'astral',
      particle: '#e9d5ff',
      mapAccent: '#a78bfa',
    },
    normals: ['star-wisp', 'void-spider', 'astral-golem', 'comet-phoenix', 'stardust-jester', 'pentatonic-monk'],
    elites: ['eclipse-hydra', 'celestial-siren', 'void-aberration'],
    bosses: ['seraph-silence', 'iron-carillon'],
  },
];

const DEFAULT_BIOME_BY_ACT: readonly BiomeId[] = ['catacombs', 'fungal', 'volcano'];

export const FLOORS: readonly FloorDef[] = DEFAULT_BIOME_BY_ACT.map((id) => {
  const b = BIOMES.find((biome) => biome.id === id)!;
  return {
    name: b.name,
    theme: b.theme,
    normals: b.normals,
    elites: b.elites,
    boss: b.bosses[0],
  };
});

export function biomeById(id: BiomeId): BiomeDef {
  const biome = BIOMES.find((b) => b.id === id);
  if (!biome) throw new Error(`Unknown biome: ${id}`);
  return biome;
}

export function biomesForAct(act: number): BiomeDef[] {
  const clamped = Math.max(0, Math.min(2, act)) as 0 | 1 | 2;
  return BIOMES.filter((b) => b.act === clamped);
}

export function defaultBiomeForFloor(floor: number): BiomeDef {
  const id = DEFAULT_BIOME_BY_ACT[Math.max(0, Math.min(DEFAULT_BIOME_BY_ACT.length - 1, floor))];
  return biomeById(id);
}

export function bossesForAct(act: number): MonsterDef[] {
  const seen = new Set<string>();
  const out: MonsterDef[] = [];
  for (const b of biomesForAct(act)) {
    for (const bossId of b.bosses) {
      if (seen.has(bossId)) continue;
      seen.add(bossId);
      out.push(monsterById(bossId));
    }
  }
  return out;
}

export function monsterById(id: string): MonsterDef {
  const def = MONSTERS.find((m) => m.id === id);
  if (!def) throw new Error(`Unknown monster: ${id}`);
  return def;
}

/** Instantiates a monster for battle, applying swift, timer, and optional HP scaling. */
export function instantiate(def: MonsterDef, _floor: number, timerScale: number, hpScale = 1): MonsterInstance {
  const swiftFactor = def.traits.includes('swift') ? 0.8 : 1;
  return {
    def,
    maxHp: Math.max(1, Math.round(def.hp * hpScale)),
    damage: def.damage,
    intervalMs: Math.round(def.intervalMs * swiftFactor * timerScale),
  };
}
