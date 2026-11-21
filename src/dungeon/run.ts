import type { Settings } from '../game/profile';
import { type DifficultySettings, cloneSettings } from '../music/difficulty';
import { type Rng, createRng } from '../music/rng';
import type { DungeonProfile } from './meta';
import { FLOORS } from './monsters';
import { RELICS, type RelicId, relicById } from './relics';

export type NodeType = 'fight' | 'elite' | 'treasure' | 'rest' | 'shop' | 'boss';

export interface MapNode {
  id: string;
  row: number;
  col: number;
  x: number;
  type: NodeType;
  next: string[];
  cleared: boolean;
  monsterId?: string;
}

export interface FloorMap {
  floor: number;
  rows: MapNode[][];
}

export interface HeroState {
  hp: number;
  maxHp: number;
  gold: number;
  potions: number;
  relics: RelicId[];
  phoenixUsed: boolean;
}

export interface PendingReward {
  gold: number;
  potion: boolean;
  xp: number;
  relicChoices: RelicId[];
  title: string;
}

export interface ShopStock {
  nodeId: string;
  relics: RelicId[];
  sold: RelicId[];
}

export interface RunState {
  seed: number;
  presetId: string;
  difficulty: DifficultySettings;
  floor: number;
  map: FloorMap;
  currentNodeId: string | null;
  hero: HeroState;
  kills: { normal: number; elite: number; boss: number };
  pendingReward: PendingReward | null;
  shopStock: ShopStock | null;
  startedAt: number;
}

export interface RunSummary {
  outcome: 'victory' | 'defeat' | 'abandoned';
  floorReached: number;
  kills: { normal: number; elite: number; boss: number };
  crystals: number;
  relics: RelicId[];
  presetId: string;
}

export const FLOOR_COUNT = 3;
export const ROWS_PER_FLOOR = 7;
export const POTION_HEAL = 35;
export const MAX_POTIONS = 3;
export const POTION_PRICE = 25;
export const BASE_HERO_HP = 100;

const PRESET_TIMER_FACTOR: Record<string, number> = {
  beginner: 1.3,
  easy: 1.15,
  medium: 1.0,
  hard: 0.95,
  virtuoso: 0.9,
};

export function generateFloor(floor: number, rng: Rng): FloorMap {
  const floorDef = FLOORS[floor] ?? FLOORS[0];
  const rows: MapNode[][] = [];

  for (let row = 0; row <= ROWS_PER_FLOOR; row++) {
    let count: number;
    if (row === 0) count = 3;
    else if (row === ROWS_PER_FLOOR - 1) count = rng.int(2, 3);
    else if (row === ROWS_PER_FLOOR) count = 1;
    else count = rng.int(2, 4);

    const nodes: MapNode[] = [];
    for (let col = 0; col < count; col++) {
      let type: NodeType;
      if (row === 0) type = 'fight';
      else if (row === ROWS_PER_FLOOR - 1) type = 'rest';
      else if (row === ROWS_PER_FLOOR) type = 'boss';
      else {
        const types: NodeType[] = ['fight', 'elite', 'treasure', 'rest', 'shop'];
        const weights = [50, row >= 2 ? 12 : 0, 12, row >= 2 ? 12 : 0, row >= 1 ? 12 : 0];
        type = rng.weighted(types, weights);
      }

      const node: MapNode = {
        id: `f${floor}-r${row}-c${col}`,
        row,
        col,
        x: (col + 0.5) / count,
        type,
        next: [],
        cleared: false,
      };
      if (type === 'fight') node.monsterId = rng.pick(floorDef.normals);
      else if (type === 'elite') node.monsterId = rng.pick(floorDef.elites);
      else if (type === 'boss') node.monsterId = floorDef.boss;
      nodes.push(node);
    }
    rows.push(nodes);
  }

  for (let row = 0; row < ROWS_PER_FLOOR - 1; row++) {
    const cur = rows[row];
    const nxt = rows[row + 1];
    for (const node of cur) {
      const sorted = [...nxt].sort((a, b) => Math.abs(a.x - node.x) - Math.abs(b.x - node.x) || a.col - b.col);
      node.next.push(sorted[0].id);
      if (sorted.length > 1 && rng.chance(0.4)) node.next.push(sorted[1].id);
    }
    for (const target of nxt) {
      if (cur.some((n) => n.next.includes(target.id))) continue;
      const nearest = [...cur].sort((a, b) => Math.abs(a.x - target.x) - Math.abs(b.x - target.x) || a.col - b.col)[0];
      nearest.next.push(target.id);
    }
  }

  const bossId = rows[ROWS_PER_FLOOR][0].id;
  for (const node of rows[ROWS_PER_FLOOR - 1]) node.next.push(bossId);

  return { floor, rows };
}

export function createRun(
  seed: number,
  presetId: string,
  difficulty: DifficultySettings,
  meta: DungeonProfile,
  startedAt = Date.now(),
): RunState {
  const maxHp = BASE_HERO_HP + 10 * meta.upgrades.vitality;
  return {
    seed,
    presetId,
    difficulty: cloneSettings(difficulty),
    floor: 0,
    map: generateFloor(0, createRng(seed)),
    currentNodeId: null,
    hero: {
      hp: maxHp,
      maxHp,
      gold: 0,
      potions: Math.min(MAX_POTIONS, meta.upgrades.supplies),
      relics: [],
      phoenixUsed: false,
    },
    kills: { normal: 0, elite: 0, boss: 0 },
    pendingReward: null,
    shopStock: null,
    startedAt,
  };
}

export function nodeById(run: RunState, id: string): MapNode | undefined {
  for (const row of run.map.rows) {
    const found = row.find((n) => n.id === id);
    if (found) return found;
  }
  return undefined;
}

export function availableNodes(run: RunState): MapNode[] {
  if (run.pendingReward || run.shopStock) return [];
  if (run.currentNodeId === null) return run.map.rows[0] ?? [];
  const cur = nodeById(run, run.currentNodeId);
  if (!cur) return [];
  return cur.next.map((id) => nodeById(run, id)).filter((n): n is MapNode => n !== undefined);
}

export function timerScaleFor(run: RunState, settings: Settings, meta: DungeonProfile): number {
  const presetFactor = PRESET_TIMER_FACTOR[run.presetId] ?? 1;
  const relicFactor = run.hero.relics.includes('hourglass') ? 1.15 : 1;
  const upgradeFactor = 1 + 0.05 * meta.upgrades.patience;
  return presetFactor * settings.timingLeniency * relicFactor * upgradeFactor;
}

export function damageMultFor(meta: DungeonProfile): number {
  return 1 + 0.05 * meta.upgrades.strength;
}

export function fightDifficulty(run: RunState, node: MapNode): DifficultySettings {
  const s = cloneSettings(run.difficulty);
  if (node.type === 'elite' || node.type === 'boss') {
    s.accidentalChance = Math.min(0.3, s.accidentalChance + 0.05);
    s.maxLeap = Math.min(9, s.maxLeap + 1);
    if (s.maxChordSize > 1) s.chordChance = Math.min(1, s.chordChance + 0.1);
  }
  return s;
}

function addRelic(hero: HeroState, id: RelicId): void {
  if (hero.relics.includes(id)) return;
  hero.relics.push(id);
  if (id === 'heartyStew') {
    hero.maxHp += 20;
    hero.hp = Math.min(hero.maxHp, hero.hp + 20);
  }
}

function pickRelics(hero: HeroState, count: number, rng: Rng): RelicId[] {
  const pool = RELICS.map((r) => r.id).filter((id) => !hero.relics.includes(id));
  const picked: RelicId[] = [];
  while (picked.length < count && pool.length > 0) {
    const idx = rng.int(0, pool.length - 1);
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked;
}

export function completeFight(
  run: RunState,
  nodeId: string,
  rng: Rng,
  meta: DungeonProfile,
  xp: number,
): PendingReward {
  const node = nodeById(run, nodeId);
  if (!node) throw new Error(`Unknown node: ${nodeId}`);
  node.cleared = true;
  run.currentNodeId = nodeId;

  if (node.type === 'boss') {
    run.kills.boss++;
    meta.stats.bossesSlain++;
  } else if (node.type === 'elite') {
    run.kills.elite++;
  } else {
    run.kills.normal++;
  }
  meta.stats.monstersSlain++;

  const baseGold = node.type === 'boss' ? 60 : node.type === 'elite' ? rng.int(30, 45) : rng.int(10, 20);
  const goldMult = (run.hero.relics.includes('goldTooth') ? 1.5 : 1) * (1 + 0.1 * meta.upgrades.fortune);
  const gold = Math.round(baseGold * goldMult);
  run.hero.gold += gold;

  const wantsPotion = node.type === 'elite' || (node.type === 'fight' && rng.chance(0.25));
  const potion = wantsPotion && run.hero.potions < MAX_POTIONS;
  if (potion) run.hero.potions++;

  const relicChoices = node.type === 'elite' || node.type === 'boss' ? pickRelics(run.hero, 3, rng) : [];
  const title = node.type === 'boss' ? 'Boss Vanquished!' : node.type === 'elite' ? 'Elite Defeated!' : 'Victory!';
  const reward: PendingReward = { gold, potion, xp, relicChoices, title };
  run.pendingReward = reward;
  return reward;
}

export function claimReward(run: RunState, relicId: RelicId | null): 'continue' | 'victory' {
  if (relicId) addRelic(run.hero, relicId);
  run.pendingReward = null;
  const current = run.currentNodeId ? nodeById(run, run.currentNodeId) : undefined;
  if (current?.type === 'boss') {
    if (run.floor < FLOOR_COUNT - 1) {
      run.floor++;
      run.map = generateFloor(run.floor, createRng(run.seed + run.floor * 7919));
      run.currentNodeId = null;
      run.hero.hp = Math.min(run.hero.maxHp, run.hero.hp + Math.round(run.hero.maxHp * 0.5));
      return 'continue';
    }
    return 'victory';
  }
  return 'continue';
}

export function visitTreasure(run: RunState, nodeId: string, rng: Rng): PendingReward {
  const node = nodeById(run, nodeId);
  if (!node) throw new Error(`Unknown node: ${nodeId}`);
  node.cleared = true;
  run.currentNodeId = nodeId;
  const relicChoices = pickRelics(run.hero, 1, rng);
  const gold = relicChoices.length > 0 ? rng.int(15, 30) : 60;
  run.hero.gold += gold;
  const reward: PendingReward = { gold, potion: false, xp: 0, relicChoices, title: 'Treasure!' };
  run.pendingReward = reward;
  return reward;
}

export function rest(run: RunState, nodeId: string, choice: 'heal' | 'train'): void {
  const node = nodeById(run, nodeId);
  if (!node) throw new Error(`Unknown node: ${nodeId}`);
  node.cleared = true;
  run.currentNodeId = nodeId;
  if (choice === 'heal') {
    run.hero.hp = Math.min(run.hero.maxHp, run.hero.hp + Math.round(run.hero.maxHp * 0.3));
  } else {
    run.hero.maxHp += 8;
    run.hero.hp = Math.min(run.hero.maxHp, run.hero.hp + 8);
  }
}

export function openShop(run: RunState, nodeId: string, rng: Rng): ShopStock {
  const node = nodeById(run, nodeId);
  if (!node) throw new Error(`Unknown node: ${nodeId}`);
  node.cleared = true;
  run.currentNodeId = nodeId;
  const stock: ShopStock = {
    nodeId,
    relics: pickRelics(run.hero, 3, rng),
    sold: [],
  };
  run.shopStock = stock;
  return stock;
}

export function buyRelic(run: RunState, id: RelicId): boolean {
  const stock = run.shopStock;
  if (!stock || !stock.relics.includes(id) || stock.sold.includes(id)) return false;
  if (run.hero.relics.includes(id)) return false;
  const price = relicById(id).price;
  if (run.hero.gold < price) return false;
  run.hero.gold -= price;
  addRelic(run.hero, id);
  stock.sold.push(id);
  return true;
}

export function buyPotion(run: RunState): boolean {
  if (!run.shopStock) return false;
  if (run.hero.gold < POTION_PRICE || run.hero.potions >= MAX_POTIONS) return false;
  run.hero.gold -= POTION_PRICE;
  run.hero.potions++;
  return true;
}

export function leaveShop(run: RunState): void {
  run.shopStock = null;
}

export function usePotion(hero: HeroState): boolean {
  if (hero.potions <= 0 || hero.hp >= hero.maxHp) return false;
  hero.potions--;
  hero.hp = Math.min(hero.maxHp, hero.hp + POTION_HEAL);
  return true;
}

export function endRun(meta: DungeonProfile, run: RunState, outcome: 'victory' | 'defeat' | 'abandoned'): RunSummary {
  const crystals =
    run.kills.normal * 1 + run.kills.elite * 3 + run.kills.boss * 10 + run.floor * 5 + (outcome === 'victory' ? 25 : 0);
  meta.crystals += crystals;
  meta.stats.runs++;
  if (outcome === 'victory') meta.stats.victories++;
  meta.stats.bestFloor = Math.max(meta.stats.bestFloor, run.floor + 1);
  meta.activeRun = null;
  return {
    outcome,
    floorReached: run.floor + 1,
    kills: { ...run.kills },
    crystals,
    relics: [...run.hero.relics],
    presetId: run.presetId,
  };
}
