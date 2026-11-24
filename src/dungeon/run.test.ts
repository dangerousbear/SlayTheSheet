import { describe, expect, it } from 'vitest';
import { presetById } from '../music/difficulty';
import { createRng } from '../music/rng';
import { eventById } from './events';
import { aggregateNextFightBuffs } from './items';
import { buyUpgrade, createDungeonProfile } from './meta';
import { monsterById } from './monsters';
import {
  FLOOR_COUNT,
  MAX_POTIONS,
  MAX_START_NODES,
  POTION_PRICE,
  ROWS_PER_FLOOR,
  TREASURE_ROW,
  availableNodes,
  buyFightItem,
  buyPotion,
  buyRelic,
  claimReward,
  closeEvent,
  completeFight,
  consumeNextFightItems,
  createRun,
  endRun,
  generateFloor,
  leaveShop,
  nodeById,
  openEvent,
  openShop,
  reachableFrom,
  resolveEvent,
  rest,
  useFightItem,
  usePotion,
  visitTreasure,
} from './run';

describe('dungeon map generation (Slay the Spire pathing)', () => {
  it('is deterministic per seed and enforces non-crossing paths and room rules across 20 seeds', () => {
    const a = generateFloor(0, createRng(12345));
    const b = generateFloor(0, createRng(12345));
    expect(a).toEqual(b);

    for (let seed = 1; seed <= 20; seed++) {
      const floor = generateFloor(seed % FLOOR_COUNT, createRng(seed * 97));
      expect(floor.rows).toHaveLength(ROWS_PER_FLOOR + 1);
      expect(floor.rows[0].length).toBeGreaterThanOrEqual(3);
      expect(floor.rows[0].length).toBeLessThanOrEqual(MAX_START_NODES);
      expect(floor.rows[0].every((n) => n.type === 'fight')).toBe(true);
      expect(floor.rows[TREASURE_ROW].every((n) => n.type === 'treasure')).toBe(true);
      expect(floor.rows[ROWS_PER_FLOOR - 1].every((n) => n.type === 'rest')).toBe(true);
      expect(floor.rows[ROWS_PER_FLOOR]).toHaveLength(1);
      expect(floor.rows[ROWS_PER_FLOOR][0].type).toBe('boss');

      const nodeByMap = new Map<string, (typeof floor.rows)[number][number]>();
      for (const row of floor.rows) {
        for (const n of row) nodeByMap.set(n.id, n);
      }

      // Non-crossing edge verification + room rules
      const incoming = new Set<string>();
      for (let r = 0; r < ROWS_PER_FLOOR; r++) {
        const edges: [number, number][] = [];
        for (const node of floor.rows[r]) {
          expect(node.next.length).toBeGreaterThanOrEqual(1);
          for (const nextId of node.next) {
            incoming.add(nextId);
            const target = nodeByMap.get(nextId)!;
            expect(target.row).toBe(r + 1);
            edges.push([node.col, target.col]);

            if (r < ROWS_PER_FLOOR - 1) {
              // No consecutive elites, rests, or shops
              if (node.type === 'elite' || node.type === 'rest' || node.type === 'shop') {
                expect(target.type).not.toBe(node.type);
              }
            }
          }
        }
        // Any pair of edges (c1->t1) and (c2->t2) with c1 < c2 must satisfy t1 <= t2
        for (let i = 0; i < edges.length; i++) {
          for (let j = i + 1; j < edges.length; j++) {
            const [c1, t1] = edges[i];
            const [c2, t2] = edges[j];
            if (c1 < c2) expect(t1).toBeLessThanOrEqual(t2);
            if (c2 < c1) expect(t2).toBeLessThanOrEqual(t1);
          }
        }
      }

      for (let r = 1; r <= ROWS_PER_FLOOR; r++) {
        for (const node of floor.rows[r]) {
          expect(incoming.has(node.id)).toBe(true);
          if (r < 3) {
            expect(node.type).not.toBe('elite');
            expect(node.type).not.toBe('rest');
          }
          if (r === ROWS_PER_FLOOR - 2) {
            expect(node.type).not.toBe('rest');
          }
          if (node.type === 'fight' || node.type === 'elite' || node.type === 'boss') {
            expect(node.monsterId).toBeTruthy();
            expect(() => monsterById(node.monsterId!)).not.toThrow();
          }
          if (node.type === 'event') {
            expect(node.eventId).toBeTruthy();
            expect(eventById(node.eventId!).id).toBe(node.eventId);
          }
        }
      }
    }
  });
});

describe('dungeon run flow, pathing, events, and economy', () => {
  it('blocks availableNodes until pendingReward is claimed, tracks visitedPath, and computes reachableFrom', () => {
    const meta = createDungeonProfile();
    meta.upgrades.vitality = 2;
    meta.upgrades.supplies = 1;
    const run = createRun(42, 'beginner', presetById('beginner').settings, meta);
    expect(run.hero.maxHp).toBe(120);
    expect(run.hero.potions).toBe(2); // 1 from Knight-Bard + 1 from Alchemist Kit

    const row0 = availableNodes(run);
    expect(row0.length).toBeGreaterThanOrEqual(3);
    expect(row0.length).toBeLessThanOrEqual(MAX_START_NODES);

    const reach0 = reachableFrom(run, row0[0].id);
    expect(reach0.has(row0[0].id)).toBe(true);
    expect(reach0.has(run.map.rows[ROWS_PER_FLOOR][0].id)).toBe(true);
    if (row0.length > 1) expect(reach0.has(row0[1].id)).toBe(false);

    const reward = completeFight(run, row0[0].id, createRng(99), meta, 20);
    expect(reward.xp).toBe(20);
    expect(run.kills.normal).toBe(1);
    expect(run.visitedPath).toEqual([row0[0].id]);
    expect(meta.stats.monstersSlain).toBe(1);
    expect(availableNodes(run)).toHaveLength(0);

    expect(claimReward(run, null)).toBe('continue');
    expect(availableNodes(run).length).toBeGreaterThanOrEqual(1);

    // Defeating bosses advances floors up to FLOOR_COUNT, then returns victory
    for (let f = 0; f < FLOOR_COUNT; f++) {
      expect(run.floor).toBe(f);
      const boss = run.map.rows[ROWS_PER_FLOOR][0];
      run.hero.hp = 40;
      const bossReward = completeFight(run, boss.id, createRng(7 + f), meta, 50);
      expect(bossReward.relicChoices.length).toBe(3);
      const outcome = claimReward(run, bossReward.relicChoices[0]);
      if (f < FLOOR_COUNT - 1) {
        expect(outcome).toBe('continue');
        expect(run.floor).toBe(f + 1);
        expect(run.currentNodeId).toBeNull();
        expect(run.visitedPath).toEqual([]);
        expect(run.hero.hp).toBeGreaterThan(40);
      } else {
        expect(outcome).toBe('victory');
      }
    }
  });

  it('handles mystery events, shop purchases, rest, treasure, potions, upgrades, and endRun crystal math', () => {
    const meta = createDungeonProfile();
    const run = createRun(77, 'beginner', presetById('beginner').settings, meta);
    const first = availableNodes(run)[0];
    run.hero.gold = 200;

    const stock = openShop(run, first.id, createRng(5));
    expect(stock.relics).toHaveLength(3);
    const wanted = stock.relics[0];
    expect(buyRelic(run, wanted)).toBe(true);
    expect(run.hero.relics).toContain(wanted);
    expect(run.hero.gold).toBeLessThan(200);
    expect(buyRelic(run, wanted)).toBe(false);

    expect(buyPotion(run)).toBe(true);
    expect(run.hero.potions).toBe(2); // 1 starter + 1 purchased
    run.hero.potions = MAX_POTIONS;
    expect(buyPotion(run)).toBe(false);
    run.hero.gold = POTION_PRICE - 1;
    run.hero.potions = 0;
    expect(buyPotion(run)).toBe(false);
    leaveShop(run);
    expect(run.shopStock).toBeNull();

    run.hero.hp = 50;
    run.hero.potions = 1;
    expect(usePotion(run.hero)).toBe(true);
    expect(run.hero.hp).toBe(85);
    expect(usePotion(run.hero)).toBe(false);

    const maxHpBeforeTrain = run.hero.maxHp;
    const nextNode = nodeById(run, availableNodes(run)[0].id)!;
    rest(run, nextNode.id, 'train');
    expect(run.hero.maxHp).toBe(maxHpBeforeTrain + 8);

    // Test mystery event lifecycle
    const evNode = availableNodes(run)[0];
    evNode.eventId = 'fountain-harmony';
    openEvent(run, evNode.id);
    expect(availableNodes(run)).toHaveLength(0);
    expect(run.activeEvent?.eventId).toBe('fountain-harmony');
    const resolved = resolveEvent(run, 'leave', createRng(3));
    expect(resolved).toContain('10');
    expect(run.hero.gold).toBe(POTION_PRICE - 1 + 10);
    closeEvent(run);
    expect(run.activeEvent).toBeNull();
    expect(availableNodes(run).length).toBeGreaterThanOrEqual(1);

    const thirdNode = availableNodes(run)[0];
    const tr = visitTreasure(run, thirdNode.id, createRng(8));
    expect(tr.relicChoices.length).toBe(1);
    claimReward(run, tr.relicChoices[0]);

    run.floor = 2;
    run.kills = { normal: 4, elite: 2, boss: 1 };
    const summary = endRun(meta, run, 'victory');
    expect(summary.crystals).toBe(55);
    expect(meta.crystals).toBe(55);
    expect(meta.stats.victories).toBe(1);
    expect(meta.stats.bestFloor).toBe(3);
    expect(meta.activeRun).toBeNull();

    expect(buyUpgrade(meta, 'vitality')).toBe(true);
    expect(meta.upgrades.vitality).toBe(1);
    expect(meta.crystals).toBe(25);
    expect(buyUpgrade(meta, 'vitality')).toBe(false);
  });

  it('stocks, buys, activates, and consumes next-fight items cleanly', () => {
    const meta = createDungeonProfile();
    const run = createRun(77, 'w3', presetById('medium').settings, meta);
    run.hero.gold = 200;

    const shop = openShop(run, availableNodes(run)[0].id, createRng(15));
    expect(shop.items).toHaveLength(2);
    const firstId = shop.items![0];
    const secondId = shop.items![1];

    expect(buyFightItem(run, firstId, meta)).toBe(true);
    expect(buyFightItem(run, firstId, meta)).toBe(false); // already sold
    expect(buyFightItem(run, secondId, meta)).toBe(true);
    expect(run.hero.items).toEqual([firstId, secondId]);
    leaveShop(run);

    // Activate both items for the next fight
    expect(useFightItem(run, 0)).toBe(firstId);
    expect(useFightItem(run, 0)).toBe(secondId);
    expect(run.hero.items).toEqual([]);
    expect(run.hero.nextFightItems).toEqual([firstId, secondId]);

    // Duplicate activation of same ID is prevented
    run.hero.items = [firstId];
    expect(useFightItem(run, 0)).toBeNull();

    const buffs = aggregateNextFightBuffs(['aegisTonic', 'furyElixir', 'tempoMetronome', 'precisionScroll', 'harmonyChime']);
    expect(buffs.startShield).toBe(25);
    expect(buffs.startFlow).toBe(50);
    expect(buffs.bpmMult).toBeCloseTo(0.85, 4);
    expect(buffs.timerScale).toBeCloseTo(1.25, 4);
    expect(buffs.timingLeniency).toBeCloseTo(1.3, 4);
    expect(buffs.damageMult).toBeCloseTo(1.35 * 1.25, 4);
    expect(buffs.initialAdaptation).toBe(0);

    const consumed = consumeNextFightItems(run);
    expect(consumed).toEqual([firstId, secondId]);
    expect(run.hero.nextFightItems).toEqual([]);
  });

  it('never repeats the same monster or monster art type along any path or across acts', () => {
    // Check all reachable paths across 15 seeds and all 3 acts
    for (let seed = 1; seed <= 15; seed++) {
      for (const floor of [0, 1, 2] as const) {
        const map = generateFloor(floor, createRng(seed * 131 + floor));
        const nodeByMap = new Map<string, (typeof map.rows)[number][number]>();
        for (const r of map.rows) for (const n of r) nodeByMap.set(n.id, n);

        const dfs = (nodeId: string, seenIds: Set<string>) => {
          const node = nodeByMap.get(nodeId)!;
          let nextIds = seenIds;
          if (node.monsterId) {
            expect(seenIds.has(node.monsterId)).toBe(false);
            nextIds = new Set(seenIds);
            nextIds.add(node.monsterId);
          }
          for (const childId of node.next) dfs(childId, nextIds);
        };

        for (const startNode of map.rows[0]) dfs(startNode.id, new Set());
      }
    }

    // Cross-act tracking: encountered monsters/arts in Act 1 are excluded in Act 2
    const meta = createDungeonProfile();
    const run = createRun(55, 'w3', presetById('medium').settings, meta);
    const act1Fight = run.map.rows[0][0];
    const foughtId = act1Fight.monsterId!;
    const foughtArt = monsterById(foughtId).art;
    completeFight(run, act1Fight.id, createRng(5), meta, 0);
    expect(run.encounteredMonsters).toContain(foughtId);
    expect(run.encounteredArts).toContain(foughtArt);

    const bossNode = run.map.rows[run.map.rows.length - 1][0];
    completeFight(run, bossNode.id, createRng(6), meta, 0);
    claimReward(run, null, meta);
    for (const row of run.map.rows) {
      for (const n of row) {
        if (n.monsterId) {
          expect(n.monsterId).not.toBe(foughtId);
          expect(monsterById(n.monsterId).art).not.toBe(foughtArt);
        }
      }
    }
  });
});
