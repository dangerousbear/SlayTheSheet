import type { Settings } from '../game/profile';
import { type DifficultySettings, cloneSettings } from '../music/difficulty';
import { type Rng, createRng } from '../music/rng';
import { EVENTS, eventById } from './events';
import type { DungeonProfile } from './meta';
import { FLOORS } from './monsters';
import { RELICS, type RelicId, relicById } from './relics';

export type NodeType = 'fight' | 'elite' | 'event' | 'treasure' | 'rest' | 'shop' | 'boss';

export interface MapNode {
  id: string;
  row: number;
  col: number;
  x: number;
  yJitter?: number;
  type: NodeType;
  next: string[];
  cleared: boolean;
  monsterId?: string;
  eventId?: string;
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

export interface ActiveEvent {
  nodeId: string;
  eventId: string;
  resolvedText: string | null;
}

export interface RunState {
  seed: number;
  presetId: string;
  difficulty: DifficultySettings;
  floor: number;
  map: FloorMap;
  currentNodeId: string | null;
  visitedPath: string[];
  hero: HeroState;
  kills: { normal: number; elite: number; boss: number };
  pendingReward: PendingReward | null;
  shopStock: ShopStock | null;
  activeEvent: ActiveEvent | null;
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
export const MAP_COLS = 7;
export const ROWS_PER_FLOOR = 11;
export const TREASURE_ROW = 5;
export const PATH_COUNT = 6;
export const MAX_START_NODES = 4;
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

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function generateFloor(floor: number, rng: Rng): FloorMap {
  const floorDef = FLOORS[floor] ?? FLOORS[0];
  const active: boolean[][] = Array.from({ length: ROWS_PER_FLOOR }, () => Array(MAP_COLS).fill(false));
  const edgeSet = new Set<string>();

  // Pick 3..MAX_START_NODES distinct starting columns on row 0, then trace PATH_COUNT paths upward.
  const allCols = [0, 1, 2, 3, 4, 5, 6];
  for (let i = allCols.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [allCols[i], allCols[j]] = [allCols[j], allCols[i]];
  }
  const startCount = rng.int(3, MAX_START_NODES);
  const startPool = allCols.slice(0, startCount).sort((a, b) => a - b);
  const pathStarts: number[] = [...startPool];
  while (pathStarts.length < PATH_COUNT) pathStarts.push(rng.pick(startPool));

  for (const startCol of pathStarts) {
    let c = startCol;
    active[0][c] = true;
    for (let r = 0; r < ROWS_PER_FLOOR - 1; r++) {
      const candidates: number[] = [];
      for (const cNext of [c - 1, c, c + 1]) {
        if (cNext < 0 || cNext >= MAP_COLS) continue;
        // Strict non-crossing check against already-drawn diagonal edges
        if (cNext === c - 1 && edgeSet.has(`${r}:${c - 1}->${c}`)) continue;
        if (cNext === c + 1 && edgeSet.has(`${r}:${c + 1}->${c}`)) continue;
        candidates.push(cNext);
      }
      let pool = candidates;
      if (r === 0) {
        const fresh = candidates.filter((cNext) => !edgeSet.has(`0:${c}->${cNext}`));
        if (fresh.length > 0) pool = fresh;
      }
      const cNext = rng.pick(pool);
      edgeSet.add(`${r}:${c}->${cNext}`);
      active[r + 1][cNext] = true;
      c = cNext;
    }
  }

  const rows: MapNode[][] = [];
  for (let row = 0; row < ROWS_PER_FLOOR; row++) {
    const nodes: MapNode[] = [];
    for (let col = 0; col < MAP_COLS; col++) {
      if (!active[row][col]) continue;
      const next: string[] = [];
      if (row < ROWS_PER_FLOOR - 1) {
        for (const cNext of [col - 1, col, col + 1]) {
          if (edgeSet.has(`${row}:${col}->${cNext}`)) next.push(`f${floor}-r${row + 1}-c${cNext}`);
        }
      }
      nodes.push({
        id: `f${floor}-r${row}-c${col}`,
        row,
        col,
        x: clamp((col + 0.5) / MAP_COLS + (rng.next() - 0.5) * 0.055, 0.07, 0.93),
        yJitter: (rng.next() - 0.5) * 0.26,
        type: 'fight',
        next,
        cleared: false,
      });
    }
    rows.push(nodes);
  }

  // Boss row at index ROWS_PER_FLOOR (row 11)
  const bossNode: MapNode = {
    id: `f${floor}-r${ROWS_PER_FLOOR}-c3`,
    row: ROWS_PER_FLOOR,
    col: 3,
    x: 0.5,
    yJitter: 0,
    type: 'boss',
    next: [],
    cleared: false,
    monsterId: floorDef.boss,
  };
  for (const node of rows[ROWS_PER_FLOOR - 1]) node.next.push(bossNode.id);
  rows.push([bossNode]);

  // Assign room types following Slay-the-Spire rules
  for (let row = 0; row < ROWS_PER_FLOOR; row++) {
    const prevRow = row > 0 ? rows[row - 1] : [];
    const curRow = rows[row];
    for (const node of curRow) {
      let type: NodeType;
      if (row === 0) {
        type = 'fight';
      } else if (row === TREASURE_ROW) {
        type = 'treasure';
      } else if (row === ROWS_PER_FLOOR - 1) {
        type = 'rest';
      } else {
        const parents = prevRow.filter((p) => p.next.includes(node.id));
        const parentTypes = new Set(parents.map((p) => p.type));
        const siblingTypes = new Set<NodeType>();
        for (const parent of parents) {
          for (const sibId of parent.next) {
            if (sibId === node.id) continue;
            const sib = curRow.find((n) => n.id === sibId);
            if (sib) siblingTypes.add(sib.type);
          }
        }

        const types: NodeType[] = ['fight', 'event', 'elite', 'rest', 'shop'];
        const baseWeights = [45, 22, 14, 11, 8];
        const weights = types.map((t, i) => {
          if (t === 'fight') return baseWeights[i];
          if (row < 3 && (t === 'elite' || t === 'rest')) return 0;
          if (row === ROWS_PER_FLOOR - 2 && t === 'rest') return 0;
          if ((t === 'elite' || t === 'rest' || t === 'shop') && parentTypes.has(t)) return 0;
          if (siblingTypes.has(t)) return 0;
          return baseWeights[i];
        });
        type = weights.some((w) => w > 0) ? rng.weighted(types, weights) : 'fight';
      }

      node.type = type;
      if (type === 'fight') node.monsterId = rng.pick(floorDef.normals);
      else if (type === 'elite') node.monsterId = rng.pick(floorDef.elites);
      else if (type === 'event') node.eventId = rng.pick(EVENTS).id;
    }
  }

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
    visitedPath: [],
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
    activeEvent: null,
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
  if (run.pendingReward || run.shopStock || run.activeEvent) return [];
  if (run.currentNodeId === null) return [...(run.map.rows[0] ?? [])].sort((a, b) => a.col - b.col);
  const cur = nodeById(run, run.currentNodeId);
  if (!cur) return [];
  return cur.next
    .map((id) => nodeById(run, id))
    .filter((n): n is MapNode => n !== undefined)
    .sort((a, b) => a.col - b.col);
}

/** Forward BFS of all nodes reachable from `startNodeId` (including itself). */
export function reachableFrom(run: RunState, startNodeId: string): Set<string> {
  const visited = new Set<string>();
  const queue = [startNodeId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    const node = nodeById(run, id);
    if (!node) continue;
    visited.add(id);
    for (const nextId of node.next) {
      if (!visited.has(nextId)) queue.push(nextId);
    }
  }
  return visited;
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

function markVisited(run: RunState, nodeId: string): MapNode {
  const node = nodeById(run, nodeId);
  if (!node) throw new Error(`Unknown node: ${nodeId}`);
  node.cleared = true;
  run.currentNodeId = nodeId;
  run.visitedPath ??= [];
  if (run.visitedPath[run.visitedPath.length - 1] !== nodeId) run.visitedPath.push(nodeId);
  return node;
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
  const node = markVisited(run, nodeId);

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
      run.visitedPath = [];
      run.activeEvent = null;
      run.hero.hp = Math.min(run.hero.maxHp, run.hero.hp + Math.round(run.hero.maxHp * 0.5));
      return 'continue';
    }
    return 'victory';
  }
  return 'continue';
}

export function visitTreasure(run: RunState, nodeId: string, rng: Rng): PendingReward {
  markVisited(run, nodeId);
  const relicChoices = pickRelics(run.hero, 1, rng);
  const gold = relicChoices.length > 0 ? rng.int(15, 30) : 60;
  run.hero.gold += gold;
  const reward: PendingReward = { gold, potion: false, xp: 0, relicChoices, title: 'Treasure!' };
  run.pendingReward = reward;
  return reward;
}

export function rest(run: RunState, nodeId: string, choice: 'heal' | 'train'): void {
  markVisited(run, nodeId);
  if (choice === 'heal') {
    run.hero.hp = Math.min(run.hero.maxHp, run.hero.hp + Math.round(run.hero.maxHp * 0.3));
  } else {
    run.hero.maxHp += 8;
    run.hero.hp = Math.min(run.hero.maxHp, run.hero.hp + 8);
  }
}

export function openShop(run: RunState, nodeId: string, rng: Rng): ShopStock {
  markVisited(run, nodeId);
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

export function openEvent(run: RunState, nodeId: string): void {
  const node = markVisited(run, nodeId);
  run.activeEvent = {
    nodeId,
    eventId: node.eventId ?? EVENTS[0].id,
    resolvedText: null,
  };
}

export function resolveEvent(run: RunState, choiceId: string, rng: Rng): string | null {
  const active = run.activeEvent;
  if (!active || active.resolvedText !== null) return null;
  const ev = eventById(active.eventId);
  const choice = ev.choices.find((c) => c.id === choiceId);
  if (!choice || (choice.canChoose && !choice.canChoose(run.hero))) return null;
  const text = choice.apply(run.hero, rng);
  active.resolvedText = text;
  return text;
}

export function closeEvent(run: RunState): void {
  run.activeEvent = null;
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
