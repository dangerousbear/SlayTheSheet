import { describe, expect, it } from 'vitest';
import { BIOMES, MONSTERS } from '../dungeon/monsters';
import { createRng } from '../music/rng';
import {
  type AmbientParticleShape,
  type MonsterStageKind,
  drawAmbientMote,
  drawMonsterAtmosphereAnimated,
  drawMonsterBackdropStatic,
  monsterStageProfile,
} from './monsterStage';

function mockCanvasCtx(): CanvasRenderingContext2D {
  const grad = { addColorStop: () => {} };
  const noop = () => {};
  return {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    arc: noop,
    ellipse: noop,
    rect: noop,
    fillRect: noop,
    strokeRect: noop,
    fill: noop,
    stroke: noop,
    translate: noop,
    rotate: noop,
    setLineDash: noop,
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
  } as unknown as CanvasRenderingContext2D;
}

const ALL_KINDS: MonsterStageKind[] = [
  'web',
  'pipeOrgan',
  'swamp',
  'crypt',
  'belfry',
  'inferno',
  'haunt',
  'cosmos',
  'carnival',
  'cavern',
  'citadel',
];

const ALL_SHAPES: AmbientParticleShape[] = ['orb', 'bubble', 'spark', 'diamond', 'note', 'wisp', 'wing'];

describe('Monster battle stage backgrounds', () => {
  it('resolves deterministic profiles for all 79 monsters and covers all 11 stage kinds', () => {
    const seenKinds = new Set<MonsterStageKind>();
    const seenSeeds = new Set<number>();

    for (const def of MONSTERS) {
      const a = monsterStageProfile(def);
      const b = monsterStageProfile(def);
      expect(a).toEqual(b);
      expect(ALL_KINDS).toContain(a.kind);
      expect(ALL_SHAPES).toContain(a.particleShape);
      expect(a.accent).toBe(def.palette.accent);
      seenKinds.add(a.kind);
      seenSeeds.add(a.seed);
    }

    for (const kind of ALL_KINDS) {
      expect(seenKinds.has(kind)).toBe(true);
    }
    expect(seenSeeds.size).toBe(MONSTERS.length);
  });

  it('produces varied stage environments within each biome', () => {
    for (const biome of BIOMES) {
      const pool = [...biome.normals, ...biome.elites, ...biome.bosses];
      const kinds = new Set(
        pool.map((id) => monsterStageProfile(MONSTERS.find((m) => m.id === id)!).kind),
      );
      expect(kinds.size).toBeGreaterThanOrEqual(4);
    }
  });

  it('renders static backdrops, animated stage atmospheres, and particle shapes cleanly', () => {
    const ctx = mockCanvasCtx();
    const layout = {
      w: 1200,
      h: 640,
      horizonY: 480,
      heroX: 90,
      monsterX: 1090,
      leftFlankW: 180,
      rightFlankW: 220,
      topBandH: 64,
    };

    for (const kind of ALL_KINDS) {
      const matchingMonster = MONSTERS.find((m) => monsterStageProfile(m).kind === kind)!;
      const profile = monsterStageProfile(matchingMonster);
      drawMonsterBackdropStatic(ctx, layout, profile, createRng(profile.seed));
      drawMonsterAtmosphereAnimated(ctx, layout, profile, 1250, {
        phase2: false,
        finishing: false,
        windingUp: false,
        castFlash: 0,
      });
      drawMonsterAtmosphereAnimated(ctx, layout, profile, 2500, {
        phase2: true,
        finishing: true,
        windingUp: true,
        castFlash: 1,
      });
    }

    for (const shape of ALL_SHAPES) {
      drawAmbientMote(ctx, 100, 120, 2.5, shape, '#fbbf24', 0.6, 0.5, 1400);
    }
  });
});
