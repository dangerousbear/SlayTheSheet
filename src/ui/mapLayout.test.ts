import { describe, expect, it } from 'vitest';
import { type MapNode, ROWS_PER_FLOOR, availableNodes, generateFloor } from '../dungeon/run';
import { createRng } from '../music/rng';
import { layoutSharedStaffNotes } from './dungeon';

describe('layoutSharedStaffNotes', () => {
  it('lays out 4 tightly clustered row-0 rooms along one shared staff with >= 36px separation and clear of the clef', () => {
    const width = 520;
    const padX = 68;
    const cy = 620;

    // Deliberately tight cluster near left edge (clear test for push-apart & clef margin)
    const clustered: MapNode[] = [
      { id: 'r0-0', row: 0, col: 0, x: 0.05, type: 'fight', next: [], cleared: false },
      { id: 'r0-1', row: 0, col: 1, x: 0.08, type: 'fight', next: [], cleared: false },
      { id: 'r0-2', row: 0, col: 2, x: 0.12, type: 'fight', next: [], cleared: false },
      { id: 'r0-3', row: 0, col: 3, x: 0.16, type: 'fight', next: [], cleared: false },
    ];
    const availCoords = clustered.map((node) => ({
      node,
      cx: padX + node.x * (width - padX * 2),
      cy,
    }));

    const notes = layoutSharedStaffNotes(availCoords, width);
    expect(notes).toHaveLength(4);
    for (let i = 0; i < notes.length; i++) {
      expect(notes[i].noteX).toBeGreaterThanOrEqual(64);
      expect(notes[i].noteX).toBeLessThanOrEqual(width - 26);
      expect(notes[i].xFrac).toBeCloseTo(notes[i].noteX / width, 6);
      if (i > 0) {
        expect(notes[i].noteX - notes[i - 1].noteX).toBeGreaterThanOrEqual(35.99);
        expect(notes[i].cx).toBeGreaterThanOrEqual(notes[i - 1].cx);
      }
    }
  });

  it('produces ordered, non-overlapping shared-staff positions across 12 generated floors and all rows', () => {
    const width = 520;
    const rowStep = 64;
    const padX = 68;
    const padTop = 64;
    const padBottom = 138;

    for (let seed = 1; seed <= 12; seed++) {
      const map = generateFloor(0, createRng(seed));
      const height = padTop + padBottom + (map.rows.length - 1) * rowStep;

      let currentId: string | null = null;
      for (let step = 0; step <= ROWS_PER_FLOOR; step++) {
        const fakeRun = {
          map,
          currentNodeId: currentId,
        } as unknown as Parameters<typeof availableNodes>[0];
        const avail = availableNodes(fakeRun);
        if (avail.length === 0) break;

        // Every room in a row sits on the exact same flat Y-level
        const ys = new Set(avail.map((n) => height - padBottom - n.row * rowStep));
        expect(ys.size).toBe(1);

        const availCoords = avail.map((node) => ({
          node,
          cx: padX + node.x * (width - padX * 2),
          cy: height - padBottom - node.row * rowStep,
        }));
        const notes = layoutSharedStaffNotes(availCoords, width);
        expect(notes).toHaveLength(avail.length);

        for (let i = 0; i < notes.length; i++) {
          expect(notes[i].noteX).toBeGreaterThanOrEqual(64);
          expect(notes[i].noteX).toBeLessThanOrEqual(width - 26);
          if (i > 0) {
            expect(notes[i].noteX - notes[i - 1].noteX).toBeGreaterThanOrEqual(35.99);
          }
        }
        currentId = avail[seed % avail.length].id;
      }
    }
  });
});
