export type MonsterArt = 'slime' | 'bat' | 'skeleton' | 'goblin' | 'spider' | 'ghost' | 'golem' | 'imp' | 'dragon';
export type MonsterTrait = 'armored' | 'swift' | 'regenerating';
export type MonsterTier = 'normal' | 'elite' | 'boss';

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
  readonly taunt: string;
}

export interface MonsterInstance {
  readonly def: MonsterDef;
  readonly maxHp: number;
  readonly damage: number;
  readonly intervalMs: number;
}

export interface FloorTheme {
  readonly wall: string;
  readonly wallDark: string;
  readonly floor: string;
  readonly torch: string;
}

export interface FloorDef {
  readonly name: string;
  readonly theme: FloorTheme;
  readonly normals: readonly string[];
  readonly elites: readonly string[];
  readonly boss: string;
}

export const MONSTERS: readonly MonsterDef[] = [
  // Floor 0: Catacombs of Cacophony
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
    taunt: 'Clack-clack! Can you keep up with my beat?',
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
    taunt: 'BLARE! My brass section crushes weak chords!',
  },
  {
    id: 'bone-conductor',
    name: 'The Bone Conductor',
    art: 'skeleton',
    palette: { body: '#f5f5f4', accent: '#f59e0b', eye: '#f97316' },
    tier: 'boss',
    hp: 240,
    damage: 15,
    intervalMs: 6500,
    traits: [],
    scale: 1.6,
    crown: true,
    taunt: 'Welcome to the final cadence, little pianist!',
  },

  // Floor 1: Fungal Grotto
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
    taunt: 'Squish! Spores mend every scratch you play!',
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
    taunt: 'Resonant stone shatters clumsy fingers.',
  },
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
    taunt: 'Listen to my aria — and tremble!',
  },

  // Floor 2: Dragon's Discord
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
    taunt: 'Chanting a dark progression to mend my wounds!',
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
    taunt: 'Silence falls before the final door…',
  },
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
    taunt: 'ALL HARMONY BURNS IN MY DISSONANCE!',
  },
];

export const FLOORS: readonly FloorDef[] = [
  {
    name: 'Catacombs of Cacophony',
    theme: { wall: '#272042', wallDark: '#161129', floor: '#1c1830', torch: '#f97316' },
    normals: ['offkey-slime', 'flat-bat', 'skeletal-drummer'],
    elites: ['goblin-bandmaster'],
    boss: 'bone-conductor',
  },
  {
    name: 'Fungal Grotto',
    theme: { wall: '#1b2c38', wallDark: '#0f1b24', floor: '#13242b', torch: '#22d3ee' },
    normals: ['spore-spider', 'wailing-ghost', 'mossy-slime'],
    elites: ['crystal-golem'],
    boss: 'banshee-diva',
  },
  {
    name: "Dragon's Discord",
    theme: { wall: '#381a24', wallDark: '#1e0c12', floor: '#261116', torch: '#ef4444' },
    normals: ['fire-imp', 'obsidian-golem', 'goblin-shaman'],
    elites: ['shadow-wraith'],
    boss: 'discordia-dragon',
  },
];

export function monsterById(id: string): MonsterDef {
  const def = MONSTERS.find((m) => m.id === id);
  if (!def) throw new Error(`Unknown monster: ${id}`);
  return def;
}

/** Instantiates a monster for battle, applying swift and timer scaling. */
export function instantiate(def: MonsterDef, _floor: number, timerScale: number): MonsterInstance {
  const swiftFactor = def.traits.includes('swift') ? 0.8 : 1;
  return {
    def,
    maxHp: def.hp,
    damage: def.damage,
    intervalMs: Math.round(def.intervalMs * swiftFactor * timerScale),
  };
}
