import { ledgerLines, staffPosition, diatonicIndex } from '../music/theory';
import type { GameKind, GameSpec } from './modes';
import type { GameMode, GameSession } from './session';

export interface SessionSummary {
  kind: GameKind;
  mode: GameMode;
  /** A valid, finished run (fixed-length: reached the end; endless: played at least one note). */
  completed: boolean;
  failed: boolean;
  score: number;
  accuracy: number;
  perfectShare: number;
  maxCombo: number;
  hits: number;
  resolved: number;
  perfect: number;
  great: number;
  good: number;
  miss: number;
  wrong: number;
  avgReactionMs: number | null;
  timeMs: number;
  bars: number;
  peakBpm: number;
  flowActivations: number;
  ledgerHits: number;
  chordHits: number;
  keyFifths: number;
  /** [midi, mistakes] for notes that were missed or needed a second try. */
  mistakes: [number, number][];
}

export function summarizeSession(session: GameSession, spec: GameSpec, quit: boolean): SessionSummary {
  const stats = session.stats;
  const hits = session.hitCount;
  const resolved = session.resolvedCount;
  let ledgerHits = 0;
  let chordHits = 0;
  const mistakes = new Map<number, number>();
  for (const state of session.events) {
    if (state.status === 'hit') {
      if (state.event.notes.length > 1) chordHits++;
      if (state.event.notes.some((n) => ledgerLines(staffPosition(diatonicIndex(n.pitch), n.clef)).length > 0)) ledgerHits++;
    }
    if (state.status !== 'pending' && state.hadMistake) {
      for (const note of state.event.notes) mistakes.set(note.midi, (mistakes.get(note.midi) ?? 0) + 1);
    }
  }
  const endless = spec.bars === null;
  const completed = endless ? resolved > 0 : session.finished && !session.failed && !quit;
  return {
    kind: spec.kind,
    mode: spec.mode,
    completed,
    failed: session.failed,
    score: session.score,
    accuracy: session.accuracy,
    perfectShare: hits === 0 ? 0 : stats.perfect / hits,
    maxCombo: session.maxCombo,
    hits,
    resolved,
    perfect: stats.perfect,
    great: stats.great,
    good: stats.good,
    miss: stats.miss,
    wrong: stats.wrong,
    avgReactionMs: session.averageReactionMs,
    timeMs: session.timeMs,
    bars: session.barsCompleted,
    peakBpm: stats.peakBpm,
    flowActivations: stats.flowActivations,
    ledgerHits,
    chordHits,
    keyFifths: session.source.key.fifths,
    mistakes: [...mistakes.entries()],
  };
}
