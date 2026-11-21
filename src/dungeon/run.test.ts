import { describe, expect, it } from 'vitest';
import { presetById } from '../music/difficulty';
import { createRng } from '../music/rng';
import { buyUpgrade, createDungeonProfile } from './meta';
import { monsterById } from './monsters';
import {
  FLOOR_COUNT,
  MAX_POTIONS,
  POTION_PRICE,
  ROWS_PER_FLOOR,
  availableNodes,
  buyPotion,
  buyRelic,
  claimReward,
  completeFight,
  createRun,
  endRun,
  generateFloor,
  leaveShop,
  nodeById,
  openShop,
  rest,
  usePotion,
  visitTreasure,
} from './run';

describe('dungeon map generation', () => {
  it('is deterministic per seed and connects every node from row 0 to the boss', () => {
    const a = generateFloor(0, createRng(12345));
    const b = generateFloor(0, createRng(12345));
    expect(a).toEqual(b);

    expect(a.rows).toHaveLength(ROWS_PER_FLOOR + 1);
    expect(a.rows[0]).toHaveLength(3);
    expect(a.rows[0].every((n) => n.type === 'fight')).toBe(true);
    expect(a.rows[ROWS_PER_FLOOR - 1].every((n) => n.type === 'rest')).toBe(true);
    expect(a.rows[ROWS_PER_FLOOR]).toHaveLength(1);
    expect(a.rows[ROWS_PER_FLOOR][0].type).toBe('boss');

    const incoming = new Set<string>();
    for (let r = 0; r < ROWS_PER_FLOOR; r++) {
      for (const node of a.rows[r]) {
        expect(node.next.length).toBeGreaterThanOrEqual(1);
        for (const nextId of node.next) incoming.add(nextId);
      }
    }
    for (let r = 1; r <= ROWS_PER_FLOOR; r++) {
      for (const node of a.rows[r]) {
        expect(incoming.has(node.id)).toBe(true);
      }
    }

    for (const row of a.rows) {
      for (const node of row) {
        if (node.type === 'fight' || node.type === 'elite' || node.type === 'boss') {
          expect(node.monsterId).toBeTruthy();
          expect(() => monsterById(node.monsterId!)).not.toThrow();
        }
      }
    }
  });
});

describe('dungeon run flow and economy', () => {
  it('blocks availableNodes until pendingReward is claimed, and advances floors on boss defeat', () => {
    const meta = createDungeonProfile();
    meta.upgrades.vitality = 2;
    meta.upgrades.supplies = 1;
    const run = createRun(42, 'beginner', presetById('beginner').settings, meta);
    expect(run.hero.maxHp).toBe(120);
    expect(run.hero.potions).toBe(1);

    const row0 = availableNodes(run);
    expect(row0).toHaveLength(3);

    const reward = completeFight(run, row0[0].id, createRng(99), meta, 20);
    expect(reward.xp).toBe(20);
    expect(run.kills.normal).toBe(1);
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
        expect(run.hero.hp).toBeGreaterThan(40);
      } else {
        expect(outcome).toBe('victory');
      }
    }
  });

  it('handles shop purchases, rest, treasure, potions, upgrades, and endRun crystal math', () => {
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
    expect(run.hero.potions).toBe(1);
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

    const nextNode = nodeById(run, availableNodes(run)[0].id)!;
    rest(run, nextNode.id, 'train');
    expect(run.hero.maxHp).toBe(108);

    const thirdNode = availableNodes(run)[0];
    const tr = visitTreasure(run, thirdNode.id, createRng(8));
    expect(tr.relicChoices.length).toBe(1);
    claimReward(run, tr.relicChoices[0]);

    run.floor = 2;
    run.kills = { normal: 4, elite: 2, boss: 1 };
    const summary = endRun(meta, run, 'victory');
    // 4*1 + 2*3 + 1*10 + 2*5 + 25 = 4 + 6 + 10 + 10 + 25 = 55
    expect(summary.crystals).toBe(55);
    expect(meta.crystals).toBe(55);
    expect(meta.stats.victories).toBe(1);
    expect(meta.stats.bestFloor).toBe(3);
    expect(meta.activeRun).toBeNull();

    expect(buyUpgrade(meta, 'vitality')).toBe(true); // costs 30
    expect(meta.upgrades.vitality).toBe(1);
    expect(meta.crystals).toBe(25);
    expect(buyUpgrade(meta, 'vitality')).toBe(false); // costs 60
  });
});
