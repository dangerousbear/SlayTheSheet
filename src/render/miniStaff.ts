import type { NotePrompt } from '../music/notePrompt';
import { diatonicIndex, ledgerLines, pitchLabel, staffPosition } from '../music/theory';
import { GLYPH, drawGlyph } from './glyphs';

export interface MiniStaffOptions {
  showLabel?: boolean;
  state?: 'idle' | 'hit' | 'wrong';
}

const BORDER_COLOR: Record<NonNullable<MiniStaffOptions['state']>, string> = {
  idle: '#d6cfc0',
  hit: '#0f9f6e',
  wrong: '#d93b30',
};

/** Draws a single sight-reading prompt note onto a miniature staff canvas. */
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
  if (prompt.clef === 'treble') {
    drawGlyph(ctx, GLYPH.treble, 10, bottom + 1.63 * s, 7.02 * s);
  } else {
    drawGlyph(ctx, GLYPH.bass, 10, bottom - 0.46 * s, 3.58 * s);
  }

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
    const rightX = noteX - 0.9 * s;
    if (prompt.accidental === 1) drawGlyph(ctx, GLYPH.sharp, rightX, noteY + 1.4 * s, 2.8 * s, 'right');
    else if (prompt.accidental === -1) drawGlyph(ctx, GLYPH.flat, rightX, noteY + 0.7 * s, 2.45 * s, 'right');
    else drawGlyph(ctx, GLYPH.natural, rightX, noteY + 1.35 * s, 2.7 * s, 'right');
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
