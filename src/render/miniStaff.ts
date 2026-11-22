import type { NotePrompt } from '../music/notePrompt';
import {
  type Alter,
  type Clef,
  type KeySignature,
  diatonicIndex,
  keySignaturePositions,
  ledgerLines,
  pitchLabel,
  staffPosition,
} from '../music/theory';
import { GLYPH, drawGlyph } from './glyphs';

export interface MiniStaffOptions {
  showLabel?: boolean;
  state?: 'idle' | 'hit' | 'wrong';
}

export interface MiniGrandStaffOptions {
  key?: KeySignature;
  matchedIndices?: ReadonlySet<number>;
  wrongFlash?: boolean;
  showLabel?: boolean;
}

/**
 * Computes per-note horizontal offsets so adjacent seconds (`|posA - posB| === 1`)
 * sit cleanly on opposite sides of the stem (or side-by-side for whole notes).
 */
export function noteheadXOffsets(positions: readonly number[], up: boolean, offsetAmount: number): number[] {
  const offsets = new Array<number>(positions.length).fill(0);
  if (positions.length <= 1) return offsets;
  const order = positions.map((_, i) => i).sort((a, b) => (up ? positions[a] - positions[b] : positions[b] - positions[a]));
  let lastMainPos: number | null = null;
  for (const idx of order) {
    const pos = positions[idx];
    if (lastMainPos !== null && Math.abs(pos - lastMainPos) <= 1) {
      offsets[idx] = up ? offsetAmount : -offsetAmount;
    } else {
      offsets[idx] = 0;
      lastMainPos = pos;
    }
  }
  return offsets;
}

export interface SharedStaffNote {
  id: string;
  xFrac: number;
  prompt: NotePrompt;
}

export interface SharedStaffOptions {
  showLabel?: boolean;
  hoveredId?: string | null;
}

const BORDER_COLOR: Record<NonNullable<MiniStaffOptions['state']>, string> = {
  idle: '#d6cfc0',
  hit: '#0f9f6e',
  wrong: '#d93b30',
};

function drawMiniAccidental(ctx: CanvasRenderingContext2D, alter: Alter, rightX: number, y: number, s: number): void {
  if (alter === 1) drawGlyph(ctx, GLYPH.sharp, rightX, y + 1.4 * s, 2.8 * s, 'right');
  else if (alter === -1) drawGlyph(ctx, GLYPH.flat, rightX, y + 0.7 * s, 2.45 * s, 'right');
  else drawGlyph(ctx, GLYPH.natural, rightX, y + 1.35 * s, 2.7 * s, 'right');
}

function drawMiniClef(ctx: CanvasRenderingContext2D, clef: Clef, x: number, bottom: number, s: number): void {
  if (clef === 'treble') drawGlyph(ctx, GLYPH.treble, x, bottom + 1.63 * s, 7.02 * s);
  else drawGlyph(ctx, GLYPH.bass, x, bottom - 0.46 * s, 3.58 * s);
}

/** Renders a single sight-reading prompt note onto a miniature staff canvas. */
export function renderMiniStaff(
  canvas: HTMLCanvasElement,
  prompt: NotePrompt,
  opts: MiniStaffOptions = {},
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.clientWidth || Number(canvas.getAttribute('width')) || 96;
  const h = canvas.clientHeight || Number(canvas.getAttribute('height')) || 64;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const state = opts.state ?? 'idle';
  ctx.clearRect(0, 0, w, h);

  // Cream music card background
  ctx.fillStyle = '#fbf7ee';
  ctx.strokeStyle = BORDER_COLOR[state];
  ctx.lineWidth = state === 'idle' ? 1.5 : 2;
  ctx.beginPath();
  ctx.roundRect(0.75, 0.75, w - 1.5, h - 1.5, 8);
  ctx.fill();
  ctx.stroke();

  const s = Math.min(6.5, h / 9.5);
  const pos = staffPosition(diatonicIndex(prompt.pitch), prompt.clef);
  const rawShift = pos > 11 ? (pos - 11) * (s * 0.45) : pos < -3 ? (pos + 3) * (s * 0.45) : 0;
  const shift = Math.min(12, Math.max(-12, rawShift));
  const mid = h / 2 + shift;
  const bottom = mid + 2 * s;

  // 5 staff lines
  ctx.strokeStyle = '#4d4963';
  ctx.lineWidth = 1;
  for (let line = 0; line < 5; line++) {
    const y = bottom - line * s;
    ctx.beginPath();
    ctx.moveTo(8, y);
    ctx.lineTo(w - 8, y);
    ctx.stroke();
  }

  // Clef
  ctx.fillStyle = '#1f1c2e';
  drawMiniClef(ctx, prompt.clef, 10, bottom, s);

  const noteX = w * 0.66;
  const noteY = bottom - (pos * s) / 2;

  // Ledger lines
  const ledgers = ledgerLines(pos);
  if (ledgers.length > 0) {
    ctx.strokeStyle = '#4d4963';
    ctx.lineWidth = 1.1;
    for (const lp of ledgers) {
      const ly = bottom - (lp * s) / 2;
      ctx.beginPath();
      ctx.moveTo(noteX - 1.2 * s, ly);
      ctx.lineTo(noteX + 1.2 * s, ly);
      ctx.stroke();
    }
  }

  const ink = state === 'hit' ? '#0f9f6e' : state === 'wrong' ? '#d93b30' : '#1f1c2e';
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;

  // Explicit accidental
  if (prompt.accidental !== null) {
    drawMiniAccidental(ctx, prompt.accidental, noteX - 0.9 * s, noteY, s);
  }

  // Notehead
  ctx.beginPath();
  ctx.ellipse(noteX, noteY, 0.65 * s, 0.47 * s, -0.35, 0, Math.PI * 2);
  ctx.fill();

  // Stem
  const up = pos < 4;
  const stemX = noteX + (up ? 0.56 * s : -0.56 * s);
  const stemEndY = noteY + (up ? -3 * s : 3 * s);
  ctx.lineWidth = Math.max(1.2, s * 0.17);
  ctx.beginPath();
  ctx.moveTo(stemX, noteY);
  ctx.lineTo(stemX, stemEndY);
  ctx.stroke();

  if (opts.showLabel) {
    ctx.fillStyle = '#2563eb';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(pitchLabel(prompt.pitch), w - 5, h - 3);
  }
}

/**
 * Draws a grand-staff chord/sight-reading prompt (both G and F clefs joined by a
 * system barline) with optional key signature, per-note match highlight, and note labels.
 */
export function renderMiniGrandStaff(
  canvas: HTMLCanvasElement,
  notes: readonly NotePrompt[],
  opts: MiniGrandStaffOptions = {},
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.clientWidth || Number(canvas.getAttribute('width')) || 210;
  const h = canvas.clientHeight || Number(canvas.getAttribute('height')) || 132;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const matched = opts.matchedIndices;
  const allMatched = notes.length > 0 && Boolean(matched && notes.every((_, i) => matched.has(i)));
  const cardState: NonNullable<MiniStaffOptions['state']> = allMatched
    ? 'hit'
    : opts.wrongFlash
      ? 'wrong'
      : 'idle';

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#fbf7ee';
  ctx.strokeStyle = BORDER_COLOR[cardState];
  ctx.lineWidth = cardState === 'idle' ? 1.5 : 2.2;
  ctx.beginPath();
  ctx.roundRect(0.75, 0.75, w - 1.5, h - 1.5, 10);
  ctx.fill();
  ctx.stroke();

  const s = Math.min(5.6, h / 22.5);
  const gap = 4.6 * s;
  const systemH = 12.6 * s;
  const trebleTop = (h - systemH) / 2;
  const trebleBottom = trebleTop + 4 * s;
  const bassTop = trebleBottom + gap;
  const bassBottom = bassTop + 4 * s;

  const staffLeft = 14;
  const staffRight = w - 12;

  // Grand staff vertical brace/system lines
  ctx.strokeStyle = '#312e47';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(staffLeft - 3.5, trebleTop);
  ctx.lineTo(staffLeft - 3.5, bassBottom);
  ctx.stroke();

  ctx.strokeStyle = '#4d4963';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(staffLeft, trebleTop);
  ctx.lineTo(staffLeft, bassBottom);
  ctx.stroke();

  // Horizontal staff lines on both staves
  ctx.lineWidth = 1;
  for (const bottom of [trebleBottom, bassBottom]) {
    for (let line = 0; line < 5; line++) {
      const y = bottom - line * s;
      ctx.beginPath();
      ctx.moveTo(staffLeft, y);
      ctx.lineTo(staffRight, y);
      ctx.stroke();
    }
  }

  const clefX = staffLeft + 4;
  const key = opts.key;
  const keySigX = clefX + 3.2 * s;
  const keyCount = key ? Math.abs(key.fifths) : 0;

  for (const [clef, bottom] of [
    ['treble', trebleBottom],
    ['bass', bassBottom],
  ] as const) {
    if (key && keyCount > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.38)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(keySigX - 0.35 * s, bottom - 4.7 * s, keyCount * 0.95 * s + 0.4 * s, 5.4 * s, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#1f1c2e';
    drawMiniClef(ctx, clef, clefX, bottom, s);
    if (key && keyCount > 0) {
      keySignaturePositions(key, clef).forEach(({ position, alter }, i) => {
        const y = bottom - (position * s) / 2;
        const right = keySigX + i * 0.95 * s + (alter === 1 ? 0.85 : 0.78) * s;
        drawMiniAccidental(ctx, alter, right, y, s);
      });
    }
  }

  const noteX = Math.max(w * 0.62, keySigX + keyCount * 0.95 * s + 3.6 * s);
  const indexed = notes.map((note, index) => ({ note, index }));

  for (const [clef, bottom] of [
    ['treble', trebleBottom],
    ['bass', bassBottom],
  ] as const) {
    const items = indexed
      .filter((item) => item.note.clef === clef)
      .map((item) => ({
        ...item,
        position: staffPosition(diatonicIndex(item.note.pitch), clef),
        matched: matched?.has(item.index) ?? false,
      }))
      .sort((a, b) => a.position - b.position);
    if (items.length === 0) continue;

    // Ledger lines union for this clef
    const ledgers = new Set<number>();
    for (const item of items) {
      for (const lp of ledgerLines(item.position)) ledgers.add(lp);
    }
    if (ledgers.size > 0) {
      ctx.strokeStyle = '#4d4963';
      ctx.lineWidth = 1.1;
      for (const lp of ledgers) {
        const ly = bottom - (lp * s) / 2;
        ctx.beginPath();
        ctx.moveTo(noteX - 1.2 * s, ly);
        ctx.lineTo(noteX + 1.2 * s, ly);
        ctx.stroke();
      }
    }

    // Stem connecting the clef's notes
    const avgPos = items.reduce((sum, it) => sum + it.position, 0) / items.length;
    const up = avgPos < 4;
    const headOffsets = noteheadXOffsets(
      items.map((it) => it.position),
      up,
      1.12 * s,
    );
    const minOffset = Math.min(0, ...headOffsets);
    const maxOffset = Math.max(0, ...headOffsets);

    // Accidental columns so chord accidentals never overlap noteheads
    const accColumns: number[][] = [];
    for (const item of [...items].sort((a, b) => b.position - a.position)) {
      const acc = key ? item.note.accidental : item.note.pitch.alter !== 0 ? item.note.pitch.alter : null;
      if (acc === null) continue;
      let col = accColumns.findIndex((c) => c.every((p) => Math.abs(p - item.position) >= 6));
      if (col < 0) {
        accColumns.push([]);
        col = accColumns.length - 1;
      }
      accColumns[col].push(item.position);
      const y = bottom - (item.position * s) / 2;
      ctx.fillStyle = item.matched ? '#0f9f6e' : opts.wrongFlash ? '#d93b30' : '#1f1c2e';
      drawMiniAccidental(ctx, acc, noteX + minOffset - 0.95 * s - col * 1.1 * s, y, s);
    }

    const minY = bottom - (items[items.length - 1].position * s) / 2;
    const maxY = bottom - (items[0].position * s) / 2;
    const stemX = noteX + (up ? 0.56 * s : -0.56 * s);
    const stemStartY = up ? maxY : minY;
    const stemEndY = (up ? minY : maxY) + (up ? -3.1 * s : 3.1 * s);
    const groupHit = items.every((it) => it.matched);
    ctx.strokeStyle = groupHit ? '#0f9f6e' : opts.wrongFlash ? '#d93b30' : '#1f1c2e';
    ctx.lineWidth = Math.max(1.2, s * 0.17);
    ctx.beginPath();
    ctx.moveTo(stemX, stemStartY);
    ctx.lineTo(stemX, stemEndY);
    ctx.stroke();

    // Noteheads + optional note labels
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const nx = noteX + headOffsets[i];
      const y = bottom - (item.position * s) / 2;
      const ink = item.matched ? '#0f9f6e' : opts.wrongFlash ? '#d93b30' : '#1f1c2e';
      if (item.matched) {
        ctx.fillStyle = 'rgba(15, 159, 110, 0.16)';
        ctx.beginPath();
        ctx.arc(nx, y, 1.05 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.ellipse(nx, y, 0.65 * s, 0.47 * s, -0.35, 0, Math.PI * 2);
      ctx.fill();

      if (opts.showLabel) {
        const label = pitchLabel(item.note.pitch);
        const lx = noteX + maxOffset + 1.45 * s;
        ctx.font = 'bold 10px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(251, 247, 238, 0.94)';
        ctx.lineWidth = 3;
        ctx.strokeText(label, lx, y);
        ctx.fillStyle = item.matched ? '#0f9f6e' : '#2563eb';
        ctx.fillText(label, lx, y);
      }
    }
  }
}

/** Renders all mini-staff canvases inside `root` whose `data-mini-staff` key is in `prompts`. */
export function hydrateMiniStaves(
  root: ParentNode,
  prompts: Map<string, NotePrompt>,
  opts: MiniStaffOptions = {},
): void {
  for (const canvas of root.querySelectorAll<HTMLCanvasElement>('canvas[data-mini-staff]')) {
    const key = canvas.dataset.miniStaff;
    if (!key) continue;
    const prompt = prompts.get(key);
    if (prompt) renderMiniStaff(canvas, prompt, opts);
  }
}

/**
 * Draws multiple prompt notes along a single continuous horizontal staff bar
 * (one G-clef or F-clef on the left, or a compact Grand Staff if mixed clefs).
 */
export function renderSharedMapStaff(
  canvas: HTMLCanvasElement,
  items: readonly SharedStaffNote[],
  opts: SharedStaffOptions = {},
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx || items.length === 0) return;

  const hasTreble = items.some((it) => it.prompt.clef === 'treble');
  const hasBass = items.some((it) => it.prompt.clef === 'bass');
  const mixed = hasTreble && hasBass;
  const h = mixed ? 104 : 62;
  canvas.style.height = `${h}px`;

  const w = canvas.clientWidth || Number(canvas.getAttribute('width')) || 520;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.clearRect(0, 0, w, h);

  // Cream music ribbon card
  ctx.fillStyle = '#fbf7ee';
  ctx.strokeStyle = '#d6cfc0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(0.75, 0.75, w - 1.5, h - 1.5, 10);
  ctx.fill();
  ctx.stroke();

  const s = mixed ? 5.6 : 6.2;
  const staves: readonly { clef: Clef; bottom: number }[] = mixed
    ? [
        { clef: 'treble', bottom: 17 + 4 * s },
        { clef: 'bass', bottom: 64 + 4 * s },
      ]
    : [{ clef: hasBass && !hasTreble ? 'bass' : 'treble', bottom: h / 2 + 2 * s }];

  if (mixed) {
    ctx.strokeStyle = '#1f1c2e';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(10, staves[0].bottom - 4 * s);
    ctx.lineTo(10, staves[1].bottom);
    ctx.stroke();
  }

  for (const st of staves) {
    ctx.strokeStyle = '#4d4963';
    ctx.lineWidth = 1;
    for (let line = 0; line < 5; line++) {
      const y = st.bottom - line * s;
      ctx.beginPath();
      ctx.moveTo(10, y);
      ctx.lineTo(w - 10, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#1f1c2e';
    drawMiniClef(ctx, st.clef, 12, st.bottom, s);
  }

  for (const item of items) {
    const noteX = item.xFrac * w;
    const isHovered = opts.hoveredId === item.id;
    const staff = staves.find((st) => st.clef === item.prompt.clef) ?? staves[0];
    const bottom = staff.bottom;
    const pos = staffPosition(diatonicIndex(item.prompt.pitch), item.prompt.clef);
    const noteY = bottom - (pos * s) / 2;

    if (isHovered) {
      ctx.save();
      ctx.fillStyle = 'rgba(251, 191, 36, 0.2)';
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.55)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.roundRect(noteX - 18, 4, 36, h - 8, 7);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    const ledgers = ledgerLines(pos);
    if (ledgers.length > 0) {
      ctx.strokeStyle = '#4d4963';
      ctx.lineWidth = 1.1;
      for (const lp of ledgers) {
        const ly = bottom - (lp * s) / 2;
        ctx.beginPath();
        ctx.moveTo(noteX - 1.2 * s, ly);
        ctx.lineTo(noteX + 1.2 * s, ly);
        ctx.stroke();
      }
    }

    const ink = isHovered ? '#b45309' : '#1f1c2e';
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;

    if (item.prompt.accidental !== null) {
      drawMiniAccidental(ctx, item.prompt.accidental, noteX - 0.9 * s, noteY, s);
    }

    ctx.beginPath();
    ctx.ellipse(noteX, noteY, 0.65 * s, 0.47 * s, -0.35, 0, Math.PI * 2);
    ctx.fill();

    const up = pos < 4;
    const stemX = noteX + (up ? 0.56 * s : -0.56 * s);
    const stemEndY = noteY + (up ? -2.8 * s : 2.8 * s);
    ctx.lineWidth = Math.max(1.2, s * 0.17);
    ctx.beginPath();
    ctx.moveTo(stemX, noteY);
    ctx.lineTo(stemX, stemEndY);
    ctx.stroke();

    if (opts.showLabel) {
      const label = pitchLabel(item.prompt.pitch);
      const lx = noteX + 1.25 * s;
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(251, 247, 238, 0.94)';
      ctx.lineWidth = 3;
      ctx.strokeText(label, lx, noteY);
      ctx.fillStyle = isHovered ? '#b45309' : '#2563eb';
      ctx.fillText(label, lx, noteY);
    }
  }
}
