import type { RunState } from './run';

export type UpgradeId = 'vitality' | 'strength' | 'patience' | 'supplies' | 'fortune';

export interface UpgradeDef {
  readonly id: UpgradeId;
  readonly name: string;
  readonly icon: string;
  readonly description: string;
  readonly maxLevel: number;
  cost(level: number): number;
}

export const UPGRADES: readonly UpgradeDef[] = [
  {
    id: 'vitality',
    name: 'Vitality',
    icon: '❤️',
    description: '+10 starting max HP per level.',
    maxLevel: 5,
    cost: (level) => 30 * (level + 1),
  },
  {
    id: 'strength',
    name: 'Forte',
    icon: '⚔️',
    description: '+5% note damage per level.',
    maxLevel: 5,
    cost: (level) => 40 * (level + 1),
  },
  {
    id: 'patience',
    name: 'Fermata',
    icon: '⏳',
    description: '+5% monster attack timer per level.',
    maxLevel: 4,
    cost: (level) => 40 * (level + 1),
  },
  {
    id: 'supplies',
    name: 'Alchemist Kit',
    icon: '🧪',
    description: 'Start each run with +1 healing potion per level.',
    maxLevel: 2,
    cost: (level) => 50 * (level + 1),
  },
  {
    id: 'fortune',
    name: 'Golden Ear',
    icon: '🪙',
    description: '+10% gold from fights per level.',
    maxLevel: 3,
    cost: (level) => 30 * (level + 1),
  },
];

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
  activeRun: RunState | null;
  presetId: string;
  stats: DungeonStats;
}

export function createDungeonProfile(): DungeonProfile {
  return {
    crystals: 0,
    upgrades: { vitality: 0, strength: 0, patience: 0, supplies: 0, fortune: 0 },
    activeRun: null,
    presetId: 'beginner',
    stats: { runs: 0, victories: 0, bestFloor: 0, monstersSlain: 0, bossesSlain: 0 },
  };
}

export function upgradeById(id: UpgradeId): UpgradeDef {
  const def = UPGRADES.find((u) => u.id === id);
  if (!def) throw new Error(`Unknown upgrade: ${id}`);
  return def;
}

export function buyUpgrade(meta: DungeonProfile, id: UpgradeId): boolean {
  const def = upgradeById(id);
  const level = meta.upgrades[id] ?? 0;
  if (level >= def.maxLevel) return false;
  const price = def.cost(level);
  if (meta.crystals < price) return false;
  meta.crystals -= price;
  meta.upgrades[id] = level + 1;
  return true;
}
