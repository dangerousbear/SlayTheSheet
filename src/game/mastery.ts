/** Per-note learning statistics, keyed by MIDI number. */
export interface NoteStat {
  seen: number;
  correct: number;
  /** Exponential moving average of first-try correctness, 0..1. */
  acc: number;
  /** Exponential moving average of reaction time (wait modes only), ms. */
  rt: number | null;
}

export type NoteStats = Record<number, NoteStat>;

const EMA = 0.25;

export function recordNoteResult(stats: NoteStats, midi: number, correct: boolean, reactionMs: number | null): void {
  const stat = stats[midi] ?? { seen: 0, correct: 0, acc: 0.5, rt: null };
  stat.seen++;
  if (correct) stat.correct++;
  stat.acc = stat.acc * (1 - EMA) + (correct ? 1 : 0) * EMA;
  if (correct && reactionMs !== null) {
    const clamped = Math.min(8000, Math.max(0, reactionMs));
    stat.rt = stat.rt === null ? clamped : stat.rt * (1 - EMA) + clamped * EMA;
  }
  stats[midi] = stat;
}

/** 0 = unknown or struggling, 1 = fluent. Needs a handful of sightings before it can be high. */
export function noteMastery(stat: NoteStat | undefined): number {
  if (!stat || stat.seen === 0) return 0;
  const confidence = Math.min(1, stat.seen / 8);
  const speed = stat.rt === null ? 0.7 : Math.min(1, Math.max(0, 1 - (stat.rt - 700) / 3300));
  return confidence * (0.7 * stat.acc + 0.3 * speed);
}

/** How much the generator should favor this note: unseen and weak notes come up more often. */
export function noteWeakness(stats: NoteStats, midi: number): number {
  return 1 - noteMastery(stats[midi]);
}

/** Notes the player struggled with most in a set of results, weakest first. */
export function weakestNotes(mistakes: Map<number, number>, limit = 3): number[] {
  return [...mistakes.entries()]
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, limit)
    .map(([midi]) => midi);
}
