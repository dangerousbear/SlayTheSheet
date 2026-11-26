import type { MonsterDef } from '../dungeon/monsters';

/**
 * A public-domain classical masterpiece motif adapted into key-relative minor scale
 * degrees (`0` = minor tonic `vi`, `2` = relative major `I`, `4` = dominant `iii/v`, etc.)
 * so it can be performed in any KeySignature and clamped to any World 1–8 reading range.
 */
export interface ClassicalTheme {
  readonly id: string;
  readonly title: string;
  readonly composer: string;
  readonly year: number;
  /** 4-bar minor-rooted diatonic chord progression (5 = vi minor tonic, 1 = ii, 2 = iii, 3 = IV, 4 = V). */
  readonly progression: readonly number[];
  /** 16-note melodic contour in scale steps relative to the minor tonic (degree 5 of the KeySignature). */
  readonly motifDegrees: readonly number[];
}

export const CLASSICAL_THEMES: readonly ClassicalTheme[] = [
  {
    id: 'mountain-king',
    title: 'In the Hall of the Mountain King',
    composer: 'Edvard Grieg',
    year: 1875,
    progression: [5, 5, 2, 5],
    motifDegrees: [0, 1, 2, 3, 4, 2, 4, 3, 1, 3, 2, 0, 2, 4, 7, 4],
  },
  {
    id: 'dies-irae',
    title: 'Dies Irae (Totentanz)',
    composer: 'Gregorian / Franz Liszt',
    year: 1849,
    progression: [5, 4, 3, 5],
    motifDegrees: [4, 3, 4, 2, 3, 1, 2, 0, 4, 5, 4, 3, 2, 1, 0, 0],
  },
  {
    id: 'toccata-fugue',
    title: 'Toccata and Fugue in D Minor',
    composer: 'J.S. Bach',
    year: 1704,
    progression: [5, 4, 3, 2],
    motifDegrees: [7, 6, 7, 5, 4, 3, 2, 1, 0, 4, 5, 3, 4, 2, 1, 0],
  },
  {
    id: 'danse-macabre',
    title: 'Danse Macabre',
    composer: 'Camille Saint-Saëns',
    year: 1874,
    progression: [5, 1, 2, 5],
    motifDegrees: [4, 7, 6, 5, 4, 3, 2, 1, 3, 5, 4, 3, 2, 1, 0, 4],
  },
  {
    id: 'winter-storm',
    title: "L'Inverno (Winter)",
    composer: 'Antonio Vivaldi',
    year: 1725,
    progression: [5, 1, 4, 5],
    motifDegrees: [0, 2, 4, 7, 6, 5, 4, 2, 3, 5, 7, 5, 4, 2, 1, 0],
  },
  {
    id: 'fate-symphony',
    title: 'Symphony No. 5 (Fate Motif)',
    composer: 'Ludwig van Beethoven',
    year: 1808,
    progression: [5, 4, 1, 2],
    motifDegrees: [4, 4, 4, 2, 3, 3, 3, 1, 4, 4, 4, 5, 6, 6, 6, 4],
  },
  {
    id: 'lacrimosa',
    title: 'Lacrimosa (Requiem)',
    composer: 'W.A. Mozart',
    year: 1791,
    progression: [5, 1, 2, 5],
    motifDegrees: [2, 1, 3, 4, 5, 4, 3, 2, 0, 5, 4, 3, 2, 1, 0, 4],
  },
  {
    id: 'la-folia',
    title: 'La Folia',
    composer: 'Arcangelo Corelli',
    year: 1700,
    progression: [5, 2, 5, 4],
    motifDegrees: [0, 0, -1, 0, 1, 2, 1, 0, -1, 1, 2, 3, 2, 1, 0, 0],
  },
  {
    id: 'moonlight-sonata',
    title: 'Moonlight Sonata',
    composer: 'Ludwig van Beethoven',
    year: 1801,
    progression: [5, 3, 1, 2],
    motifDegrees: [0, 2, 4, 0, 2, 4, 1, 3, 5, 4, 3, 2, 1, 2, 0, 0],
  },
  {
    id: 'handel-sarabande',
    title: 'Sarabande in D Minor',
    composer: 'G.F. Handel',
    year: 1733,
    progression: [5, 2, 3, 0],
    motifDegrees: [0, 0, 4, 4, 2, 2, 6, 4, 5, 3, 1, 2, 3, 1, 0, 0],
  },
  {
    id: 'erlkonig',
    title: 'Der Erlkönig',
    composer: 'Franz Schubert',
    year: 1815,
    progression: [5, 1, 4, 2],
    motifDegrees: [0, 1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 2, 1, 0],
  },
  {
    id: 'swan-lake',
    title: 'Swan Lake (Main Theme)',
    composer: 'P.I. Tchaikovsky',
    year: 1876,
    progression: [5, 3, 1, 5],
    motifDegrees: [4, 0, 1, 2, 3, 4, 2, 4, 2, 4, 0, 3, 2, 1, 0, 0],
  },
];

const BOSS_THEME_BY_ID: Record<string, string> = {
  'bone-conductor': 'danse-macabre',
  'slime-choir': 'handel-sarabande',
  'glacier-organist': 'toccata-fugue',
  'banshee-diva': 'lacrimosa',
  'mycelial-hydra': 'moonlight-sonata',
  'grand-metronome': 'la-folia',
  'discordia-dragon': 'dies-irae',
  'iron-carillon': 'fate-symphony',
  'seraph-silence': 'swan-lake',
};

function hashId(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Selects a fitting public-domain classical theme for any monster encounter based on
 * boss identity, visual archetype, and deterministic ID hash.
 */
export function classicalThemeForMonster(def: MonsterDef): ClassicalTheme {
  const explicit = BOSS_THEME_BY_ID[def.id];
  if (explicit) {
    const found = CLASSICAL_THEMES.find((t) => t.id === explicit);
    if (found) return found;
  }

  const byArt: Partial<Record<MonsterDef['art'], readonly string[]>> = {
    skeleton: ['danse-macabre', 'dies-irae'],
    conductor: ['danse-macabre', 'fate-symphony'],
    glacier: ['winter-storm', 'toccata-fugue'],
    harpsichord: ['toccata-fugue', 'la-folia'],
    goblin: ['mountain-king', 'erlkonig'],
    ogre: ['mountain-king', 'handel-sarabande'],
    golem: ['handel-sarabande', 'fate-symphony'],
    gargoyle: ['dies-irae', 'handel-sarabande'],
    ghost: ['lacrimosa', 'moonlight-sonata'],
    siren: ['swan-lake', 'lacrimosa'],
    celestial: ['swan-lake', 'moonlight-sonata'],
    crystal: ['winter-storm', 'moonlight-sonata'],
    dragon: ['dies-irae', 'fate-symphony'],
    wyrm: ['erlkonig', 'winter-storm'],
    bell: ['fate-symphony', 'dies-irae'],
    automaton: ['la-folia', 'toccata-fugue'],
    knight: ['handel-sarabande', 'la-folia'],
    monk: ['lacrimosa', 'handel-sarabande'],
  };

  const pool = byArt[def.art];
  const h = hashId(def.id);
  if (pool && pool.length > 0) {
    const pickedId = pool[h % pool.length];
    const found = CLASSICAL_THEMES.find((t) => t.id === pickedId);
    if (found) return found;
  }
  return CLASSICAL_THEMES[h % CLASSICAL_THEMES.length];
}
