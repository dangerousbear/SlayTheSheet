export const MUSIC_FONT_FAMILY = '"Noto Music"';

export const GLYPH = {
  treble: '\u{1D11E}',
  bass: '\u{1D122}',
  sharp: '\u266F',
  flat: '\u266D',
  natural: '\u266E',
} as const;

interface InkBox {
  left: number;
  right: number;
  ascent: number;
  descent: number;
}

const REFERENCE_SIZE = 100;
const cache = new Map<string, InkBox>();

export async function loadMusicFont(): Promise<void> {
  try {
    await document.fonts.load(`${REFERENCE_SIZE}px ${MUSIC_FONT_FAMILY}`, Object.values(GLYPH).join(''));
  } catch {
    // Fall back to whatever font the system has for these code points.
  }
  cache.clear();
}

function measure(ctx: CanvasRenderingContext2D, glyph: string): InkBox {
  const cached = cache.get(glyph);
  if (cached) return cached;
  ctx.save();
  // Ink bounds are reported relative to the current baseline/alignment, so pin them.
  ctx.font = `${REFERENCE_SIZE}px ${MUSIC_FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(glyph);
  ctx.restore();
  const box = {
    left: m.actualBoundingBoxLeft,
    right: m.actualBoundingBoxRight,
    ascent: m.actualBoundingBoxAscent,
    descent: m.actualBoundingBoxDescent,
  };
  if (document.fonts.check(`${REFERENCE_SIZE}px ${MUSIC_FONT_FAMILY}`, glyph)) cache.set(glyph, box);
  return box;
}

/**
 * Draws a glyph scaled so its ink is exactly `height` tall with its lowest point at `bottom`.
 * Font metrics differ wildly between music fonts; fitting the measured ink box keeps placement stable.
 * Returns the ink width.
 */
export function drawGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: string,
  anchorX: number,
  bottom: number,
  height: number,
  align: 'left' | 'right' | 'center' = 'left',
): number {
  const box = measure(ctx, glyph);
  const inkHeight = box.ascent + box.descent;
  if (inkHeight <= 0) return 0;
  const scale = height / inkHeight;
  const width = (box.left + box.right) * scale;
  const leftEdge = align === 'left' ? anchorX : align === 'right' ? anchorX - width : anchorX - width / 2;
  ctx.font = `${REFERENCE_SIZE * scale}px ${MUSIC_FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(glyph, leftEdge + box.left * scale, bottom - box.descent * scale);
  return width;
}
