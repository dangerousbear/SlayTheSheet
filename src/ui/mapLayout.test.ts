import { describe, expect, it } from 'vitest';
import { type MapNode, ROWS_PER_FLOOR, availableNodes, generateFloor } from '../dungeon/run';
import { createRng } from '../music/rng';
import { layoutMapNoteBadges } from './dungeon';

function boxesOverlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
}

function hitsCircle(rect: { x: number; y: number; w: number; h: number }, cx: number, cy: number, r: number): boolean {
  const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  return (cx - nx) * (cx - nx) + (cy - ny) * (cy - ny) < r * r;
}

describe('layoutMapNoteBadges', () => {
  it('places 4 tightly clustered row-0 badges cleanly without overlapping badges or available nodes', () => {
    const width = 520;
    const rowStep = 64;
    const padX = 68;
    const padTop = 64;
    const padBottom = 104;
    const height = padTop + padBottom + ROWS_PER_FLOOR * rowStep;

    // Reproduce a tight cluster matching real-world Row 0 spacing
    const clustered: MapNode[] = [
      { id: 'r0-0', row: 0, col: 1, x: 0.19, yJitter: 0.08, type: 'fight', next: [], cleared: false },
      { id: 'r0-1', row: 0, col: 3, x: 0.44, yJitter: 0.12, type: 'fight', next: [], cleared: false },
      { id: 'r0-2', row: 0, col: 4, x: 0.56, yJitter: -0.1, type: 'fight', next: [], cleared: false },
      { id: 'r0-3', row: 0, col: 5, x: 0.81, yJitter: 0.11, type: 'fight', next: [], cleared: false },
    ];
    const availCoords = clustered.map((node) => ({
      node,
      cx: padX + node.x * (width - padX * 2),
      cy: height - padBottom - node.row * rowStep + (node.yJitter ?? 0) * rowStep,
      r: 17,
    }));
    const allCircles = availCoords.map((a) => ({ id: a.node.id, cx: a.cx, cy: a.cy, r: a.r }));
    const badges = layoutMapNoteBadges(availCoords, allCircles, width, height);

    expect(badges).toHaveLength(4);
    for (let i = 0; i < badges.length; i++) {
      const b = badges[i];
      expect(b.x).toBeGreaterThanOrEqual(6);
      expect(b.y).toBeGreaterThanOrEqual(6);
      expect(b.x + b.w).toBeLessThanOrEqual(width - 6);
      expect(b.y + b.h).toBeLessThanOrEqual(height - 6);
      for (const a of availCoords) {
        expect(hitsCircle(b, a.cx, a.cy, a.r + 3)).toBe(false);
      }
      for (let j = i + 1; j < badges.length; j++) {
        expect(boxesOverlap(b, badges[j])).toBe(false);
      }
    }
  });

  it('produces non-overlapping, in-bounds layouts across generated floors and rows', () => {
    const width = 520;
    const rowStep = 64;
    const padX = 68;
    const padTop = 64;
    const padBottom = 104;

    for (let seed = 1; seed <= 12; seed++) {
      const map = generateFloor(0, createRng(seed));
      const height = padTop + padBottom + (map.rows.length - 1) * rowStep;
      const coords = (n: MapNode) => ({
        cx: padX + n.x * (width - padX * 2),
        cy: height - padBottom - n.row * rowStep + (n.yJitter ?? 0) * rowStep,
        r: n.type === 'boss' ? 24 : 17,
      });
      const allCircles = map.rows.flat().map((n) => ({ id: n.id, ...coords(n) }));

      // Test row-0 choices plus stepping through several rows
      let currentId: string | null = null;
      for (let step = 0; step <= ROWS_PER_FLOOR; step++) {
        const fakeRun = {
          map,
          currentNodeId: currentId,
        } as unknown as Parameters<typeof availableNodes>[0];
        const avail = availableNodes(fakeRun);
        if (avail.length === 0) break;

        const availCoords = avail.map((node) => ({ node, ...coords(node) }));
        const badges = layoutMapNoteBadges(availCoords, allCircles, width, height);
        expect(badges).toHaveLength(avail.length);

        for (let i = 0; i < badges.length; i++) {
          const b = badges[i];
          expect(b.x).toBeGreaterThanOrEqual(6);
          expect(b.y).toBeGreaterThanOrEqual(6);
          expect(b.x + b.w).toBeLessThanOrEqual(width - 6);
          expect(b.y + b.h).toBeLessThanOrEqual(height - 6);
          for (const a of availCoords) {
            expect(hitsCircle(b, a.cx, a.cy, a.r + 3)).toBe(false);
          }
          for (let j = i + 1; j < badges.length; j++) {
            expect(boxesOverlap(b, badges[j])).toBe(false);
          }
        }
        currentId = avail[seed % avail.length].id;
      }
    }
  });
});
