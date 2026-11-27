import type { MonsterArt, MonsterDef } from '../dungeon/monsters';
import type { MelodicStyle, RhythmStyle } from '../music/difficulty';
import { classicalThemeForMonster } from '../music/repertoire';
import type { BgmPercussion, BgmTheme } from './audio';

/**
 * Minor-centered 4-bar chord progressions expressed as diatonic scale offsets
 * relative to the active KeySignature (0 = I, 1 = ii Dorian, 2 = iii Phrygian, 5 = vi Aeolian).
 * Anchoring battles on vi/ii/iii makes every theme unmistakably minor while sharing
 * 100% of the notes in the fight's sheet music key signature.
 */
export const MINOR_PROGRESSIONS: readonly (readonly number[])[] = [
  [5, 3, 4, 5], // Aeolian: i - VI - VII - i
  [5, 1, 2, 5], // Lament: i - iv - v - i
  [5, 4, 3, 2], // Andalusian descent: i - VII - VI - v
  [5, 5, 3, 4], // Brooding pedal: i - i - VI - VII
  [5, 3, 1, 2], // Boss dramatic: i - VI - iv - v
  [5, 2, 3, 1], // Nocturne: i - v - VI - iv
  [5, 1, 4, 5], // Restless minor: i - iv - VII - i
  [5, 6, 3, 2], // Tense omen: i - ii° - VI - v
  [1, 4, 1, 0], // Dorian groove: i - IV - i - bVII
  [1, 0, 5, 4], // Dorian wander: i - bVII - v - IV
  [1, 2, 1, 0], // Dorian pendulum: i - ii - i - bVII
  [2, 3, 2, 5], // Phrygian shadow: i - II - i - iv
];

interface ArtTimbre {
  padWave: OscillatorType;
  leadWave: OscillatorType;
  bassWave: OscillatorType;
  padCutoff: number;
  leadCutoff: number;
  padAttack: number;
  arpDecay: number;
  percussion: BgmPercussion;
  bellOvertone?: boolean;
  octaveBias?: -1 | 0 | 1;
}

const ART_TIMBRES: Record<MonsterArt, ArtTimbre> = {
  harpsichord: {
    padWave: 'triangle',
    leadWave: 'sawtooth',
    bassWave: 'triangle',
    padCutoff: 580,
    leadCutoff: 1380,
    padAttack: 0.12,
    arpDecay: 0.68,
    percussion: 'none',
  },
  bell: {
    padWave: 'sine',
    leadWave: 'sine',
    bassWave: 'triangle',
    padCutoff: 620,
    leadCutoff: 1850,
    padAttack: 0.14,
    arpDecay: 1.55,
    percussion: 'tick',
    bellOvertone: true,
    octaveBias: 1,
  },
  toad: {
    padWave: 'triangle',
    leadWave: 'triangle',
    bassWave: 'triangle',
    padCutoff: 400,
    leadCutoff: 740,
    padAttack: 0.16,
    arpDecay: 1.15,
    percussion: 'heavy',
    octaveBias: -1,
  },
  golem: {
    padWave: 'triangle',
    leadWave: 'sawtooth',
    bassWave: 'triangle',
    padCutoff: 420,
    leadCutoff: 780,
    padAttack: 0.18,
    arpDecay: 1.2,
    percussion: 'heavy',
    octaveBias: -1,
  },
  glacier: {
    padWave: 'sine',
    leadWave: 'triangle',
    bassWave: 'triangle',
    padCutoff: 440,
    leadCutoff: 880,
    padAttack: 0.22,
    arpDecay: 1.45,
    percussion: 'heavy',
    octaveBias: -1,
  },
  ghost: {
    padWave: 'sine',
    leadWave: 'sine',
    bassWave: 'sine',
    padCutoff: 450,
    leadCutoff: 960,
    padAttack: 0.24,
    arpDecay: 1.65,
    percussion: 'none',
  },
  siren: {
    padWave: 'sine',
    leadWave: 'triangle',
    bassWave: 'sine',
    padCutoff: 490,
    leadCutoff: 1080,
    padAttack: 0.22,
    arpDecay: 1.55,
    percussion: 'none',
    octaveBias: 1,
  },
  celestial: {
    padWave: 'sine',
    leadWave: 'sine',
    bassWave: 'sine',
    padCutoff: 520,
    leadCutoff: 1450,
    padAttack: 0.24,
    arpDecay: 1.7,
    percussion: 'none',
    bellOvertone: true,
    octaveBias: 1,
  },
  knight: {
    padWave: 'triangle',
    leadWave: 'sawtooth',
    bassWave: 'triangle',
    padCutoff: 540,
    leadCutoff: 1060,
    padAttack: 0.14,
    arpDecay: 0.95,
    percussion: 'march',
  },
  conductor: {
    padWave: 'triangle',
    leadWave: 'sawtooth',
    bassWave: 'triangle',
    padCutoff: 580,
    leadCutoff: 1180,
    padAttack: 0.12,
    arpDecay: 0.85,
    percussion: 'march',
  },
  automaton: {
    padWave: 'triangle',
    leadWave: 'square',
    bassWave: 'triangle',
    padCutoff: 560,
    leadCutoff: 1120,
    padAttack: 0.08,
    arpDecay: 0.62,
    percussion: 'tick',
  },
  skeleton: {
    padWave: 'triangle',
    leadWave: 'triangle',
    bassWave: 'sine',
    padCutoff: 500,
    leadCutoff: 980,
    padAttack: 0.12,
    arpDecay: 0.72,
    percussion: 'march',
  },
  bat: {
    padWave: 'triangle',
    leadWave: 'triangle',
    bassWave: 'sine',
    padCutoff: 540,
    leadCutoff: 1260,
    padAttack: 0.1,
    arpDecay: 0.64,
    percussion: 'tick',
    octaveBias: 1,
  },
  spider: {
    padWave: 'triangle',
    leadWave: 'triangle',
    bassWave: 'sine',
    padCutoff: 500,
    leadCutoff: 1120,
    padAttack: 0.12,
    arpDecay: 0.66,
    percussion: 'tick',
  },
  imp: {
    padWave: 'triangle',
    leadWave: 'sawtooth',
    bassWave: 'triangle',
    padCutoff: 560,
    leadCutoff: 1200,
    padAttack: 0.1,
    arpDecay: 0.65,
    percussion: 'tick',
  },
  jester: {
    padWave: 'triangle',
    leadWave: 'square',
    bassWave: 'sine',
    padCutoff: 540,
    leadCutoff: 1180,
    padAttack: 0.1,
    arpDecay: 0.66,
    percussion: 'tick',
  },
  goblin: {
    padWave: 'triangle',
    leadWave: 'sawtooth',
    bassWave: 'triangle',
    padCutoff: 520,
    leadCutoff: 1080,
    padAttack: 0.12,
    arpDecay: 0.78,
    percussion: 'march',
  },
  dragon: {
    padWave: 'sawtooth',
    leadWave: 'sawtooth',
    bassWave: 'triangle',
    padCutoff: 580,
    leadCutoff: 1280,
    padAttack: 0.14,
    arpDecay: 1.05,
    percussion: 'heavy',
  },
  hydra: {
    padWave: 'sawtooth',
    leadWave: 'triangle',
    bassWave: 'triangle',
    padCutoff: 520,
    leadCutoff: 1150,
    padAttack: 0.16,
    arpDecay: 1.08,
    percussion: 'heavy',
  },
  phoenix: {
    padWave: 'triangle',
    leadWave: 'sawtooth',
    bassWave: 'triangle',
    padCutoff: 600,
    leadCutoff: 1320,
    padAttack: 0.14,
    arpDecay: 1.12,
    percussion: 'march',
    octaveBias: 1,
  },
  slime: {
    padWave: 'sine',
    leadWave: 'sine',
    bassWave: 'sine',
    padCutoff: 470,
    leadCutoff: 840,
    padAttack: 0.18,
    arpDecay: 1.28,
    percussion: 'none',
  },
  swarm: {
    padWave: 'triangle',
    leadWave: 'square',
    bassWave: 'triangle',
    padCutoff: 850,
    leadCutoff: 1950,
    padAttack: 0.04,
    arpDecay: 0.52,
    percussion: 'tick',
  },
  wyrm: {
    padWave: 'sawtooth',
    leadWave: 'sawtooth',
    bassWave: 'triangle',
    padCutoff: 620,
    leadCutoff: 1650,
    padAttack: 0.07,
    arpDecay: 0.72,
    percussion: 'heavy',
  },
  monk: {
    padWave: 'sine',
    leadWave: 'triangle',
    bassWave: 'sine',
    padCutoff: 600,
    leadCutoff: 1450,
    padAttack: 0.1,
    arpDecay: 0.9,
    percussion: 'none',
  },
  mirage: {
    padWave: 'triangle',
    leadWave: 'sawtooth',
    bassWave: 'sine',
    padCutoff: 640,
    leadCutoff: 1400,
    padAttack: 0.12,
    arpDecay: 1.05,
    percussion: 'tick',
  },
  aberration: {
    padWave: 'sawtooth',
    leadWave: 'square',
    bassWave: 'sawtooth',
    padCutoff: 540,
    leadCutoff: 1600,
    padAttack: 0.05,
    arpDecay: 0.65,
    percussion: 'tick',
  },
  crystal: {
    padWave: 'sine',
    leadWave: 'triangle',
    bassWave: 'sine',
    padCutoff: 900,
    leadCutoff: 2100,
    padAttack: 0.08,
    arpDecay: 1.1,
    percussion: 'tick',
  },
  ogre: {
    padWave: 'sawtooth',
    leadWave: 'triangle',
    bassWave: 'sawtooth',
    padCutoff: 400,
    leadCutoff: 950,
    padAttack: 0.12,
    arpDecay: 0.95,
    percussion: 'heavy',
  },
  gargoyle: {
    padWave: 'triangle',
    leadWave: 'square',
    bassWave: 'triangle',
    padCutoff: 560,
    leadCutoff: 1350,
    padAttack: 0.08,
    arpDecay: 0.85,
    percussion: 'heavy',
  },
};

const BASS_PATTERNS: Record<RhythmStyle, readonly (readonly (number | null)[])[]> = {
  heavy: [
    [0, null, null, 0, 4, null, 0, null],
    [0, null, 4, null, 0, null, -3, null],
    [0, 0, null, null, 4, null, 0, null],
  ],
  march: [
    [0, null, 4, null, 0, null, 4, null],
    [0, null, 0, 4, 0, null, 4, 2],
    [0, null, 2, null, 4, null, 0, null],
  ],
  dotted: [
    [0, null, null, 4, null, null, 2, null],
    [0, null, null, 2, 4, null, null, 0],
    [0, null, 4, null, null, 2, 4, null],
  ],
  flowing: [
    [0, null, null, null, 4, null, 2, null],
    [0, null, 4, null, 7, null, 4, null],
    [0, null, null, 2, 4, null, null, null],
  ],
  balanced: [
    [0, null, null, null, 4, null, 0, null],
    [0, null, 2, null, 4, null, 2, null],
    [0, null, null, 4, 0, null, 4, null],
  ],
  syncopated: [
    [0, null, null, 4, null, 0, null, 2],
    [0, null, 4, null, null, 2, null, 4],
    [0, 0, null, 2, null, 4, null, 0],
  ],
};

const ARP_PATTERNS: Record<MelodicStyle, readonly (readonly (number | null)[])[]> = {
  arpeggio: [
    [0, 2, 4, 7, 4, 2, 4, 5],
    [0, 4, 7, 2, 4, 7, 9, 4],
    [7, 4, 2, 0, 2, 4, 7, 4],
  ],
  trill: [
    [0, 1, 0, 1, 4, 5, 4, 2],
    [2, 3, 2, 1, 0, 1, 2, 4],
    [4, 5, 4, 5, 2, 3, 2, 0],
  ],
  ostinato: [
    [0, 0, 4, 0, 2, 4, 3, 2],
    [0, 4, 0, 5, 0, 4, 2, 4],
    [0, null, 0, 4, 2, null, 3, 4],
  ],
  stomp: [
    [0, null, null, 4, 0, null, 2, null],
    [0, null, 4, null, 7, null, 4, null],
    [0, 4, null, 0, -3, null, 2, null],
  ],
  pendulum: [
    [0, 4, 1, 4, 2, 4, 1, 4],
    [0, 7, 2, 7, 4, 7, 2, 7],
    [4, 0, 4, 1, 4, 2, 4, 5],
  ],
  lament: [
    [4, null, 3, 2, 0, null, 1, 0],
    [7, null, 5, null, 4, 3, 2, null],
    [4, 3, 2, null, 1, 0, null, 2],
  ],
  free: [
    [0, 2, 4, null, 5, 4, 2, null],
    [0, 4, 5, 4, 2, 1, 0, 2],
    [2, 4, 7, null, 4, 3, 2, 0],
  ],
  scaleRun: [
    [0, 1, 2, 3, 4, 5, 4, 2],
    [7, 6, 5, 4, 3, 2, 1, 0],
    [0, 1, 2, 4, 5, 6, 7, 4],
  ],
  echo: [
    [0, 2, 4, 2, 0, 4, 2, 0],
    [4, 2, 0, 2, 4, 5, 4, 2],
    [0, null, 4, 2, 0, 2, 4, null],
  ],
  tritone: [
    [0, 3, 0, 6, 3, 0, 3, 6],
    [0, null, 3, 6, 3, null, 6, 3],
    [3, 0, 6, 3, 0, 3, 6, 4],
  ],
  octaves: [
    [0, 7, 0, 7, 4, 11, 4, 7],
    [0, 7, 2, 9, 4, 11, 7, 0],
    [0, null, 7, 0, 4, null, 11, 4],
  ],
  atonal: [
    [0, 6, 1, 5, 2, 7, 3, 4],
    [0, 3, 6, 1, 4, 7, 2, 5],
    [1, 5, 0, 6, 3, 7, 2, 4],
  ],
};

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function makePrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function progressionIndicesForArt(art: MonsterArt, tier: MonsterDef['tier']): readonly number[] {
  if (art === 'ghost' || art === 'toad' || art === 'siren' || art === 'spider') {
    return [1, 2, 5, 6, 8, 9, 10, 11];
  }
  if (tier === 'boss') {
    return [0, 1, 2, 4, 5, 7, 8, 11];
  }
  return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
}

function buildSignatureMelody(
  style: MelodicStyle,
  tier: MonsterDef['tier'],
  next: () => number,
): (number | null)[] {
  const phrase: (number | null)[] = new Array(16).fill(null);
  const density = tier === 'boss' ? 0.72 : tier === 'elite' ? 0.62 : 0.54;
  const pools: Record<MelodicStyle, readonly number[]> = {
    arpeggio: [0, 2, 4, 7, 9],
    trill: [2, 3, 4, 5, 6, 7],
    ostinato: [0, 2, 4, 5],
    stomp: [-3, 0, 4, 7],
    pendulum: [0, 4, 7, 2, 5],
    lament: [7, 5, 4, 3, 2, 1, 0],
    free: [0, 2, 3, 4, 5, 7],
    scaleRun: [0, 1, 2, 3, 4, 5, 6, 7],
    echo: [0, 2, 4, 5, 7],
    tritone: [0, 3, 6, 4, 7],
    octaves: [0, 7, 4, 11],
    atonal: [-2, 1, 3, 5, 6, 8],
  };
  const bag = pools[style];

  // Downbeat anchor
  phrase[0] = bag[Math.floor(next() * Math.min(3, bag.length))];
  for (let i = 1; i < 16; i++) {
    const strongBeat = i % 4 === 0;
    const bar2Mirror = i >= 8 && style === 'ostinato' && i < 12;
    if (bar2Mirror) {
      phrase[i] = phrase[i - 8];
      continue;
    }
    if (strongBeat || next() < density) {
      if (style === 'lament' && i > 0 && typeof phrase[i - 2] === 'number') {
        const prevIdx = Math.max(0, bag.indexOf(phrase[i - 2]!));
        phrase[i] = bag[(prevIdx + 1) % bag.length];
      } else if (style === 'trill' && i % 2 === 1 && typeof phrase[i - 1] === 'number') {
        phrase[i] = phrase[i - 1]! + (next() < 0.5 ? 1 : -1);
      } else {
        phrase[i] = bag[Math.floor(next() * bag.length)];
      }
    }
  }
  // Ensure Bar 2 closes decisively on tonic/fifth
  if (phrase[14] === null && phrase[15] === null) {
    phrase[14] = next() < 0.5 ? 0 : 4;
  }
  return phrase;
}

/**
 * Generates a deterministic, personality-matched minor/modal BGM theme for any monster.
 * Uses the monster's ID hash plus its visual art & musical profile so all 51 encounters
 * have distinct, cohesive battle soundtracks locked to the active fight key signature.
 */
export function bgmThemeForMonster(def: MonsterDef): BgmTheme {
  const seed = fnv1a(def.id);
  const next = makePrng(seed);
  const timbre = ART_TIMBRES[def.art];
  const melodicStyle: MelodicStyle = def.music?.melodicStyle ?? 'free';
  const rhythmStyle: RhythmStyle = def.music?.rhythmStyle ?? 'balanced';

  const progPool = progressionIndicesForArt(def.art, def.tier);
  const progression = MINOR_PROGRESSIONS[progPool[Math.floor(next() * progPool.length)]];

  const arpChoices = ARP_PATTERNS[melodicStyle];
  const bassChoices = BASS_PATTERNS[rhythmStyle];
  const arpBase = [...arpChoices[Math.floor(next() * arpChoices.length)]];
  const bassBase = [...bassChoices[Math.floor(next() * bassChoices.length)]];

  // Subtle deterministic rest/passing variation in arp so shared art/style pairs still feel distinct
  const tweakSlot = Math.floor(next() * 4) * 2 + 1;
  if (arpBase[tweakSlot] !== null && next() < 0.45) {
    arpBase[tweakSlot] = (arpBase[tweakSlot]! + 1) % 8;
  }

  const classical = classicalThemeForMonster(def);
  const melody = buildSignatureMelody(melodicStyle, def.tier, next);
  // Anchor downbeats of the 16-step phrase onto the monster's classical repertoire motif
  for (let i = 0; i < 16; i += 4) {
    melody[i] = classical.motifDegrees[i % classical.motifDegrees.length];
  }
  const cutoffJitter = Math.round((next() - 0.5) * 140);

  return {
    id: def.id,
    label: `${def.name} · ${classical.title} (${classical.composer})`,
    progression,
    arp: arpBase,
    bass: bassBase,
    melody,
    padWave: timbre.padWave,
    leadWave: timbre.leadWave,
    bassWave: timbre.bassWave,
    padCutoff: Math.max(320, timbre.padCutoff + Math.round(cutoffJitter * 0.5)),
    leadCutoff: Math.max(620, timbre.leadCutoff + cutoffJitter),
    padAttack: timbre.padAttack,
    arpDecay: timbre.arpDecay,
    percussion: timbre.percussion,
    bellOvertone: timbre.bellOvertone,
    octaveBias: timbre.octaveBias,
  };
}
