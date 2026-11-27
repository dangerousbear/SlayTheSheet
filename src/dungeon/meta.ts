import { HERO_CLASSES, type HeroClassId, heroClassById } from './classes';
import type { BiomeId } from './monsters';
import { type RelicId, STARTER_RELICS } from './relics';
import type { RunState } from './run';
import { INITIAL_UNLOCKED_WORLDS, type WorldId } from './worlds';

export type UpgradeId =
  | 'vitality'
  | 'strength'
  | 'patience'
  | 'supplies'
  | 'fortune'
  | 'aegis'
  | 'sanctuary'
  | 'keenEye'
  | 'overture'
  | 'haggler'
  | 'heirloom';

export type TalentBranch = 'root' | 'tempo' | 'power' | 'fortune';

export interface UpgradeDef {
  readonly id: UpgradeId;
  readonly name: string;
  readonly icon: string;
  readonly description: string;
  readonly maxLevel: number;
  readonly branch: TalentBranch;
  readonly tier: 0 | 1 | 2 | 3;
  readonly requires?: UpgradeId;
  readonly requiresAny?: readonly UpgradeId[];
  cost(level: number): number;
}

export const UPGRADES: readonly UpgradeDef[] = [
  {
    id: 'vitality',
    name: 'Vitality',
    icon: '❤️',
    description: '+10 starting Max HP per rank.',
    maxLevel: 5,
    branch: 'root',
    tier: 0,
    cost: (level) => 30 * (level + 1),
  },
  // Tempo & Defense branch
  {
    id: 'patience',
    name: 'Fermata',
    icon: '⏳',
    description: '+5% monster attack timer per rank.',
    maxLevel: 4,
    branch: 'tempo',
    tier: 1,
    requires: 'vitality',
    cost: (level) => 40 * (level + 1),
  },
  {
    id: 'aegis',
    name: 'Barline Ward',
    icon: '🛡️',
    description: 'Start every fight with +6 Shield per rank.',
    maxLevel: 3,
    branch: 'tempo',
    tier: 2,
    requires: 'patience',
    cost: (level) => 50 * (level + 1),
  },
  {
    id: 'sanctuary',
    name: 'Sanctuary Hearth',
    icon: '🔥',
    description: 'Campfires heal +15% extra HP and Train grants +4 extra Max HP.',
    maxLevel: 1,
    branch: 'tempo',
    tier: 3,
    requires: 'aegis',
    cost: () => 120,
  },
  // Power & Fury branch
  {
    id: 'strength',
    name: 'Forte',
    icon: '⚔️',
    description: '+5% note damage per rank.',
    maxLevel: 5,
    branch: 'power',
    tier: 1,
    requires: 'vitality',
    cost: (level) => 40 * (level + 1),
  },
  {
    id: 'keenEye',
    name: 'Sharp Accents',
    icon: '🎯',
    description: '+12% critical hit damage per rank.',
    maxLevel: 3,
    branch: 'power',
    tier: 2,
    requires: 'strength',
    cost: (level) => 50 * (level + 1),
  },
  {
    id: 'overture',
    name: 'Grand Overture',
    icon: '⚡',
    description: 'Start every fight with +25% Fury meter charged.',
    maxLevel: 1,
    branch: 'power',
    tier: 3,
    requires: 'keenEye',
    cost: () => 130,
  },
  // Fortune & Exploration branch
  {
    id: 'fortune',
    name: 'Golden Ear',
    icon: '🪙',
    description: '+10% gold from fights per rank.',
    maxLevel: 3,
    branch: 'fortune',
    tier: 1,
    requires: 'vitality',
    cost: (level) => 30 * (level + 1),
  },
  {
    id: 'supplies',
    name: 'Alchemist Kit',
    icon: '🧪',
    description: 'Start each run with +1 Healing Potion and +15 gold per rank.',
    maxLevel: 2,
    branch: 'fortune',
    tier: 2,
    requires: 'fortune',
    cost: (level) => 50 * (level + 1),
  },
  {
    id: 'haggler',
    name: 'Streetwise Chord',
    icon: '🛒',
    description: 'Merchant shop prices reduced by 15% per rank.',
    maxLevel: 2,
    branch: 'fortune',
    tier: 2,
    requires: 'fortune',
    cost: (level) => 45 * (level + 1),
  },
  {
    id: 'heirloom',
    name: 'Stage Heirloom',
    icon: '🎁',
    description: 'Begin every run with 1 random unlocked common relic.',
    maxLevel: 1,
    branch: 'fortune',
    tier: 3,
    requiresAny: ['supplies', 'haggler'],
    cost: () => 140,
  },
];

export interface RelicUnlockRule {
  readonly crystals: number;
  readonly milestoneText: string;
}

export const RELIC_UNLOCKS: Partial<Record<RelicId, RelicUnlockRule>> = {
  furyPedal: { crystals: 40, milestoneText: 'Slay 10 monsters' },
  phoenixFeather: { crystals: 60, milestoneText: 'Reach Floor 2' },
  metronomeShield: { crystals: 55, milestoneText: 'Defeat 1 Floor Boss' },
  goldenClef: { crystals: 65, milestoneText: 'Master 8 piano notes' },
  tempoCrown: { crystals: 75, milestoneText: 'Earn 15 Campaign stars' },
  resonantHeart: { crystals: 70, milestoneText: 'Complete 3 Dungeon runs' },
};

export interface DungeonStats {
  runs: number;
  victories: number;
  bestFloor: number;
  monstersSlain: number;
  bossesSlain: number;
}

export interface DungeonProfile {
  crystals: number;
  upgrades: Record<UpgradeId, number>;
  selectedClassId: HeroClassId;
  unlockedClasses: HeroClassId[];
  unlockedRelics: RelicId[];
  discoveredRelics: RelicId[];
  defeatedMonsters: Record<string, number>;
  visitedBiomes?: BiomeId[];
  startBiomeId?: BiomeId | 'random';
  activeRun: RunState | null;
  presetId: string;
  selectedWorldId: WorldId;
  unlockedWorlds: WorldId[];
  clearedWorlds: Partial<Record<WorldId, number>>;
  stats: DungeonStats;
}

export function createDungeonProfile(): DungeonProfile {
  return {
    crystals: 0,
    upgrades: {
      vitality: 0,
      strength: 0,
      patience: 0,
      supplies: 0,
      fortune: 0,
      aegis: 0,
      sanctuary: 0,
      keenEye: 0,
      overture: 0,
      haggler: 0,
      heirloom: 0,
    },
    selectedClassId: 'bard',
    unlockedClasses: ['bard'],
    unlockedRelics: [...STARTER_RELICS],
    discoveredRelics: [],
    defeatedMonsters: {},
    visitedBiomes: [],
    startBiomeId: 'random',
    activeRun: null,
    presetId: 'beginner',
    selectedWorldId: 'w1',
    unlockedWorlds: [...INITIAL_UNLOCKED_WORLDS],
    clearedWorlds: {},
    stats: { runs: 0, victories: 0, bestFloor: 0, monstersSlain: 0, bossesSlain: 0 },
  };
}

const UPGRADE_BY_ID = new Map<UpgradeId, UpgradeDef>(UPGRADES.map((u) => [u.id, u]));

export function upgradeById(id: UpgradeId): UpgradeDef {
  const def = UPGRADE_BY_ID.get(id);
  if (!def) throw new Error(`Unknown upgrade: ${id}`);
  return def;
}

export function isUpgradeUnlocked(meta: DungeonProfile, id: UpgradeId): boolean {
  const def = upgradeById(id);
  if (def.requires && (meta.upgrades[def.requires] ?? 0) < 1) return false;
  if (def.requiresAny && !def.requiresAny.some((req) => (meta.upgrades[req] ?? 0) >= 1)) return false;
  return true;
}

export function totalUpgradeRanks(meta: DungeonProfile): number {
  return UPGRADES.reduce((sum, u) => sum + (meta.upgrades[u.id] ?? 0), 0);
}

export function spentCrystals(meta: DungeonProfile): number {
  let total = 0;
  for (const u of UPGRADES) {
    const rank = meta.upgrades[u.id] ?? 0;
    for (let l = 0; l < rank; l++) total += u.cost(l);
  }
  return total;
}

export function respecUpgrades(meta: DungeonProfile): number {
  const refund = spentCrystals(meta);
  if (refund <= 0) return 0;
  meta.crystals += refund;
  for (const u of UPGRADES) meta.upgrades[u.id] = 0;
  return refund;
}

export function buyUpgrade(meta: DungeonProfile, id: UpgradeId): boolean {
  if (!isUpgradeUnlocked(meta, id)) return false;
  const def = upgradeById(id);
  const level = meta.upgrades[id] ?? 0;
  if (level >= def.maxLevel) return false;
  const price = def.cost(level);
  if (meta.crystals < price) return false;
  meta.crystals -= price;
  meta.upgrades[id] = level + 1;
  return true;
}

export function unlockClass(meta: DungeonProfile, id: HeroClassId): boolean {
  if (meta.unlockedClasses.includes(id)) return false;
  const def = heroClassById(id);
  if (meta.crystals < def.unlockCrystals) return false;
  meta.crystals -= def.unlockCrystals;
  meta.unlockedClasses.push(id);
  return true;
}

export function unlockRelic(meta: DungeonProfile, id: RelicId): boolean {
  if (meta.unlockedRelics.includes(id)) return false;
  const rule = RELIC_UNLOCKS[id];
  if (!rule || meta.crystals < rule.crystals) return false;
  meta.crystals -= rule.crystals;
  meta.unlockedRelics.push(id);
  return true;
}

export function recordDiscoveredRelic(meta: DungeonProfile, id: RelicId): void {
  if (!meta.discoveredRelics.includes(id)) meta.discoveredRelics.push(id);
}

export function recordVisitedBiome(meta: DungeonProfile, id: BiomeId): void {
  meta.visitedBiomes ??= [];
  if (!meta.visitedBiomes.includes(id)) meta.visitedBiomes.push(id);
}

export function syncMetaUnlocks(
  meta: DungeonProfile,
  resonance: { masteredNotes: number; level: number; campaignStars: number },
): { classes: HeroClassId[]; relics: RelicId[] } {
  const classes: HeroClassId[] = [];
  const relics: RelicId[] = [];

  const classChecks: Record<HeroClassId, boolean> = {
    bard: true,
    blade: resonance.level >= 4 || resonance.masteredNotes >= 5,
    guardian: meta.stats.bossesSlain >= 1,
    maestro: meta.stats.victories >= 1 || resonance.masteredNotes >= 12,
  };
  for (const cls of HERO_CLASSES) {
    if (!meta.unlockedClasses.includes(cls.id) && classChecks[cls.id]) {
      meta.unlockedClasses.push(cls.id);
      classes.push(cls.id);
    }
  }

  const relicChecks: Partial<Record<RelicId, boolean>> = {
    furyPedal: meta.stats.monstersSlain >= 10,
    phoenixFeather: meta.stats.bestFloor >= 2,
    metronomeShield: meta.stats.bossesSlain >= 1,
    goldenClef: resonance.masteredNotes >= 8,
    tempoCrown: resonance.campaignStars >= 15,
    resonantHeart: meta.stats.runs >= 3,
  };
  for (const [id, met] of Object.entries(relicChecks) as [RelicId, boolean][]) {
    if (met && !meta.unlockedRelics.includes(id)) {
      meta.unlockedRelics.push(id);
      relics.push(id);
    }
  }

  return { classes, relics };
}
