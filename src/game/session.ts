import { BEATS_PER_BAR, type MusicSource, type NoteEvent, type StaffNote } from '../music/generator';
import { keyAlter } from '../music/theory';

export type GameMode = 'wait' | 'tempo';
export type Judgment = 'perfect' | 'great' | 'good' | 'miss';
export type HitJudgment = Exclude<Judgment, 'miss'>;
export type EventStatus = 'pending' | 'hit' | 'missed';
export type SmallErrorKind = 'accidental' | 'octave';

export interface SessionConfig {
  /** wait = the music stops until you play the right notes; tempo = the music keeps going. */
  mode: GameMode;
  bpm: number;
  /** Number of bars to play, or null for endless. */
  bars: number | null;
  /** Mistakes drain health; the run fails when it reaches zero. */
  useHealth: boolean;
  /** Survival: the tempo rises every 4 bars. */
  tempoRamp: boolean;
  acceptAnyOctave: boolean;
  /** Count-in beats before the first note (tempo mode). */
  leadInBeats: number;
  /** Multiplies timing windows; above 1 is more forgiving. */
  timingLeniency: number;
}

export interface EventState {
  readonly event: NoteEvent;
  status: EventStatus;
  /** MIDI numbers of the event's notes that have been played. */
  readonly matched: Set<number>;
  /** Timing offsets (ms, positive = late) of each matched note in tempo mode. */
  readonly offsets: number[];
  judgment: Judgment | null;
  hadMistake: boolean;
  smallError: SmallErrorKind | null;
  reactionMs: number | null;
  resolvedAtMs: number | null;
  lastMistakeMs: number | null;
}

export type SessionEvent =
  | { type: 'hit'; state: EventState; judgment: HitJudgment; points: number; smallError?: SmallErrorKind }
  | { type: 'partial'; state: EventState; midi: number }
  | { type: 'miss'; state: EventState }
  | { type: 'wrong'; midi: number; target: EventState | null }
  | { type: 'combo'; combo: number }
  | { type: 'flowReady' }
  | { type: 'flowStart' }
  | { type: 'flowEnd' }
  | { type: 'tempo'; bpm: number }
  | { type: 'tick'; beat: number }
  | { type: 'finish'; failed: boolean };

export interface SessionStats {
  perfect: number;
  great: number;
  good: number;
  miss: number;
  wrong: number;
  /** Events played correctly without any wrong note. */
  firstTry: number;
  reactionSumMs: number;
  reactionCount: number;
  flowActivations: number;
  peakBpm: number;
}

export const MAX_HEALTH = 100;
export const FLOW_MAX = 100;
export const FLOW_DURATION_MS = 10_000;
export const FLOW_SCORE_FACTOR = 2;
export const MAX_MULTIPLIER = 8;
export const SMALL_ERROR_REWARD_FACTOR = 0.5;
const MAX_BPM = 220;
const TEMPO_STEP = 4;
const LOOKAHEAD_BEATS = 8;
const BASE_POINTS: Record<HitJudgment, number> = { perfect: 100, great: 70, good: 40 };
const FLOW_GAIN: Record<HitJudgment, number> = { perfect: 7, great: 5, good: 2 };
const COMBO_MILESTONES = [10, 25, 50, 75, 100, 150, 200, 300, 400, 500];
const MISS_DAMAGE = 12;
const WRONG_DAMAGE = 6;

export class GameSession {
  readonly events: EventState[] = [];
  readonly stats: SessionStats;
  timeMs = 0;
  /** Scroll position: the beat currently under the hit line. */
  beat: number;
  bpm: number;
  score = 0;
  combo = 0;
  maxCombo = 0;
  health = MAX_HEALTH;
  /** Flow meter, 0..FLOW_MAX. When full, the player can unleash Flow for double points. */
  flow = 0;
  flowRemainingMs = 0;
  finished = false;
  failed = false;
  /** How many beats ahead of `this.beat` (i.e. at the monster on the right edge of the staff) finishing notes spawn. */
  finishingLeadBeats = 5;
  finishingMode = false;

  private generatedBars = 0;
  private finishingSeq = 0;
  private firstPending = 0;
  private lastTick: number;
  private targetArrivedMs: number | null = 0;
  private readonly listeners: Array<(event: SessionEvent) => void> = [];

  constructor(
    readonly config: SessionConfig,
    readonly source: MusicSource,
  ) {
    this.bpm = config.bpm;
    this.beat = config.mode === 'tempo' ? -config.leadInBeats : 0;
    this.lastTick = Math.floor(this.beat) - 1;
    this.stats = {
      perfect: 0,
      great: 0,
      good: 0,
      miss: 0,
      wrong: 0,
      firstTry: 0,
      reactionSumMs: 0,
      reactionCount: 0,
      flowActivations: 0,
      peakBpm: config.bpm,
    };
    this.ensureLookahead();
  }

  on(listener: (event: SessionEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      const index = this.listeners.indexOf(listener);
      if (index >= 0) this.listeners.splice(index, 1);
    };
  }

  get msPerBeat(): number {
    return 60_000 / this.bpm;
  }

  get multiplier(): number {
    return Math.min(MAX_MULTIPLIER, 1 + Math.floor(this.combo / 10));
  }

  get flowActive(): boolean {
    return this.flowRemainingMs > 0;
  }

  get flowReady(): boolean {
    return !this.flowActive && this.flow >= FLOW_MAX;
  }

  get windows(): { perfect: number; great: number; good: number } {
    const k = this.config.timingLeniency;
    return { perfect: 55 * k, great: 110 * k, good: 190 * k };
  }

  /** The next event that still has to be played. */
  get target(): EventState | null {
    return this.events[this.firstPending] ?? null;
  }

  get firstPendingIndex(): number {
    return this.firstPending;
  }

  get resolvedCount(): number {
    return this.stats.perfect + this.stats.great + this.stats.good + this.stats.miss;
  }

  get hitCount(): number {
    return this.stats.perfect + this.stats.great + this.stats.good;
  }

  /** Share of events played correctly on the first try. */
  get accuracy(): number {
    const resolved = this.resolvedCount;
    return resolved === 0 ? 1 : this.stats.firstTry / resolved;
  }

  get averageReactionMs(): number | null {
    return this.stats.reactionCount === 0 ? null : this.stats.reactionSumMs / this.stats.reactionCount;
  }

  /** 0..1 for fixed-length sessions, null when endless. */
  get progress(): number | null {
    if (this.config.bars === null) return null;
    return Math.min(1, Math.max(0, this.beat / (this.config.bars * BEATS_PER_BAR)));
  }

  get barsCompleted(): number {
    return Math.max(0, Math.floor(this.beat / BEATS_PER_BAR));
  }

  /** Time offset of an event relative to the hit line, in ms (positive = the event is in the past). */
  offsetMs(state: EventState): number {
    return (this.beat - state.event.beat) * this.msPerBeat;
  }

  /** Snaps the beat cursor (used to synchronize countdown start with external audio bar phase). */
  alignBeat(beat: number): void {
    this.beat = beat;
    this.lastTick = Math.floor(beat - 1e-6);
  }

  update(dtMs: number): void {
    if (this.finished) return;
    const dt = this.advanceClock(dtMs);
    if (this.config.mode === 'tempo') {
      this.beat += dt / this.msPerBeat;
      this.processTempoProgress();
    } else {
      this.updateWait(dt);
    }
    if (this.finished) return;
    this.ensureLookahead();
    this.checkFinished();
  }

  /** Advances the session clock while locking beat progression monotonically to an external clock. */
  updateToBeat(targetBeat: number, dtMs: number): void {
    if (this.finished) return;
    const dt = this.advanceClock(dtMs);
    if (this.config.mode === 'tempo') {
      this.beat = Math.max(this.beat, targetBeat);
      this.processTempoProgress();
    } else {
      this.updateWait(dt);
    }
    if (this.finished) return;
    this.ensureLookahead();
    this.checkFinished();
  }

  private advanceClock(dtMs: number): number {
    // Clamp so a background tab doesn't skip a whole bar in one frame.
    const dt = Math.min(Math.max(dtMs, 0), 100);
    this.timeMs += dt;
    if (this.flowRemainingMs > 0) {
      this.flowRemainingMs -= dt;
      if (this.flowRemainingMs <= 0) {
        this.flowRemainingMs = 0;
        this.emit({ type: 'flowEnd' });
      }
    }
    return dt;
  }

  noteOn(midi: number): void {
    if (this.finished) return;
    if (this.config.mode === 'wait') this.noteOnWait(midi);
    else this.noteOnTempo(midi);
  }

  /** Unleash Flow (sustain pedal / space bar). Returns true if it started. */
  activateFlow(): boolean {
    if (this.finished || !this.flowReady) return false;
    this.flow = 0;
    this.flowRemainingMs = FLOW_DURATION_MS;
    this.stats.flowActivations++;
    this.emit({ type: 'flowStart' });
    return true;
  }

  /** Ends the session early (quit, or the end of an endless practice). */
  end(): void {
    if (!this.finished) this.finish(false);
  }

  // -------------------------------------------------------------------------

  private updateWait(dt: number): void {
    const target = this.target;
    if (!target) return;
    const goal = target.event.beat;
    if (this.beat < goal) {
      // Scroll at tempo, but catch up quickly when the player reads ahead.
      const distance = goal - this.beat;
      this.beat = Math.min(goal, this.beat + (dt / this.msPerBeat) * Math.max(1, distance * 1.2));
    }
    if (this.beat >= goal && this.targetArrivedMs === null) this.targetArrivedMs = this.timeMs;
  }

  private processTempoProgress(): void {
    const whole = Math.floor(this.beat);
    while (this.lastTick < whole) {
      this.lastTick++;
      this.emit({ type: 'tick', beat: this.lastTick });
      if (this.config.tempoRamp && this.lastTick > 0 && this.lastTick % (BEATS_PER_BAR * 4) === 0) {
        this.bpm = Math.min(MAX_BPM, this.bpm + TEMPO_STEP);
        this.stats.peakBpm = Math.max(this.stats.peakBpm, this.bpm);
        this.emit({ type: 'tempo', bpm: this.bpm });
      }
    }
    const limit = this.windows.good;
    for (let i = this.firstPending; i < this.events.length; i++) {
      const state = this.events[i];
      const late = this.offsetMs(state);
      if (late < 0) break;
      if (state.status === 'pending' && late > limit) {
        this.resolveMiss(state);
        if (this.finished) return;
      }
    }
  }

  private noteOnWait(midi: number): void {
    const target = this.target;
    if (!target) return;
    const note = this.unmatchedNote(target, midi);
    if (note) {
      target.matched.add(note.midi);
      if (target.matched.size === target.event.notes.length) this.resolveHit(target, this.waitJudgment(target));
      else this.emit({ type: 'partial', state: target, midi });
      return;
    }
    // Re-pressing a chord note that is already down is not a mistake.
    if (target.event.notes.some((n) => this.sameKey(n.midi, midi))) return;
    this.registerWrong(midi, target);
  }

  private waitJudgment(state: EventState): HitJudgment {
    // Playing before the note reaches the line counts as instant: reading ahead is the goal.
    const reaction = this.targetArrivedMs === null ? 0 : this.timeMs - this.targetArrivedMs;
    state.reactionMs = reaction;
    if (state.hadMistake) return 'good';
    const allowance = 1 + 0.35 * (state.event.notes.length - 1);
    if (reaction <= 1200 * allowance) return 'perfect';
    if (reaction <= 2500 * allowance) return 'great';
    return 'good';
  }

  private noteOnTempo(midi: number): void {
    const good = this.windows.good;
    const maxEarly = good * 1.4;
    let best: EventState | null = null;
    let bestNote: StaffNote | undefined;
    let bestOffset = Infinity;
    for (let i = this.firstPending; i < this.events.length; i++) {
      const state = this.events[i];
      const offset = this.offsetMs(state);
      if (offset < -maxEarly) break;
      const earlyLimit = state.event.grace ? maxEarly : good;
      if (state.status !== 'pending' || offset > good || offset < -earlyLimit) continue;
      const note = this.unmatchedNote(state, midi);
      if (note && Math.abs(offset) < Math.abs(bestOffset)) {
        best = state;
        bestNote = note;
        bestOffset = offset;
      }
    }
    if (best && bestNote) {
      best.matched.add(bestNote.midi);
      best.offsets.push(bestOffset);
      if (best.matched.size === best.event.notes.length) this.resolveHit(best, this.tempoJudgment(best));
      else this.emit({ type: 'partial', state: best, midi });
      return;
    }

    // Small-error fallback: wrong octave or missed accidental yields fractional credit.
    let nearState: EventState | null = null;
    let nearNote: StaffNote | undefined;
    let nearKind: SmallErrorKind | null = null;
    let nearOffset = Infinity;
    for (let i = this.firstPending; i < this.events.length; i++) {
      const state = this.events[i];
      const offset = this.offsetMs(state);
      if (offset < -maxEarly) break;
      const earlyLimit = state.event.grace ? maxEarly : good;
      if (state.status !== 'pending' || offset > good || offset < -earlyLimit) continue;
      for (const n of state.event.notes) {
        if (state.matched.has(n.midi)) continue;
        const kind = this.classifySmallError(n, midi);
        if (kind && Math.abs(offset) < Math.abs(nearOffset)) {
          nearState = state;
          nearNote = n;
          nearKind = kind;
          nearOffset = offset;
        }
      }
    }
    if (nearState && nearNote && nearKind) {
      nearState.matched.add(nearNote.midi);
      nearState.offsets.push(nearOffset);
      nearState.hadMistake = true;
      nearState.smallError = nearState.smallError ?? nearKind;
      if (nearState.matched.size === nearState.event.notes.length) this.resolveHit(nearState, 'good');
      else this.emit({ type: 'partial', state: nearState, midi });
      return;
    }

    // Noodling during the count-in is fine.
    if (this.beat < -1) return;
    const nearby = this.nearestPending(good * 2);
    if (nearby && [...nearby.matched].some((m) => this.sameKey(m, midi))) return;
    this.registerWrong(midi, nearby);
  }

  private tempoJudgment(state: EventState): HitJudgment {
    const mean = state.offsets.reduce((sum, o) => sum + Math.abs(o), 0) / state.offsets.length;
    const w = this.windows;
    if (mean <= w.perfect) return 'perfect';
    if (mean <= w.great) return 'great';
    return 'good';
  }

  private nearestPending(withinMs: number): EventState | null {
    let best: EventState | null = null;
    let bestDistance = withinMs;
    for (let i = this.firstPending; i < this.events.length; i++) {
      const state = this.events[i];
      const offset = this.offsetMs(state);
      if (offset < -withinMs) break;
      if (state.status === 'pending' && Math.abs(offset) <= bestDistance) {
        best = state;
        bestDistance = Math.abs(offset);
      }
    }
    return best;
  }

  private unmatchedNote(state: EventState, midi: number): StaffNote | undefined {
    return state.event.notes.find((n) => !state.matched.has(n.midi) && this.sameKey(n.midi, midi));
  }

  private sameKey(a: number, b: number): boolean {
    return this.config.acceptAnyOctave ? mod12(a) === mod12(b) : a === b;
  }

  private classifySmallError(note: StaffNote, midi: number): SmallErrorKind | null {
    if (!this.config.acceptAnyOctave && mod12(midi) === mod12(note.midi) && midi !== note.midi) {
      return 'octave';
    }
    if (note.pitch.alter !== 0 && midi === note.midi - note.pitch.alter) {
      return 'accidental';
    }
    if (note.pitch.alter === 0) {
      const ka = keyAlter(this.source.key, note.pitch.step);
      if (ka !== 0 && midi === note.midi + ka) return 'accidental';
    }
    return null;
  }

  private resolveHit(state: EventState, judgment: HitJudgment): void {
    const smallError = state.smallError;
    const effectiveJudgment: HitJudgment = smallError ? 'good' : judgment;
    state.status = 'hit';
    state.judgment = effectiveJudgment;
    state.resolvedAtMs = this.timeMs;
    this.stats[effectiveJudgment]++;
    if (!state.hadMistake) this.stats.firstTry++;
    if (state.reactionMs !== null) {
      this.stats.reactionSumMs += state.reactionMs;
      this.stats.reactionCount++;
    }
    if (!smallError) {
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
    }
    const rewardFactor = smallError ? SMALL_ERROR_REWARD_FACTOR : 1;
    const points = Math.max(
      1,
      Math.round(BASE_POINTS[effectiveJudgment] * rewardFactor * this.multiplier * (this.flowActive ? FLOW_SCORE_FACTOR : 1)),
    );
    this.score += points;
    this.health = Math.min(MAX_HEALTH, this.health + (smallError ? 0 : effectiveJudgment === 'perfect' ? 2 : 1));
    if (!this.flowActive && this.flow < FLOW_MAX) {
      const flowGain = smallError
        ? Math.max(1, Math.round(FLOW_GAIN[effectiveJudgment] * SMALL_ERROR_REWARD_FACTOR))
        : FLOW_GAIN[effectiveJudgment];
      this.flow = Math.min(FLOW_MAX, this.flow + flowGain);
      if (this.flow >= FLOW_MAX) this.emit({ type: 'flowReady' });
    }
    this.advancePending();
    if (!smallError) this.source.recordPerformance?.(effectiveJudgment);
    this.emit({
      type: 'hit',
      state,
      judgment: effectiveJudgment,
      points,
      ...(smallError ? { smallError } : {}),
    });
    if (!smallError && COMBO_MILESTONES.includes(this.combo)) this.emit({ type: 'combo', combo: this.combo });
  }

  private resolveMiss(state: EventState): void {
    state.status = 'missed';
    state.judgment = 'miss';
    state.hadMistake = true;
    state.resolvedAtMs = this.timeMs;
    this.stats.miss++;
    this.combo = 0;
    if (!this.flowActive) this.flow = Math.max(0, this.flow - 15);
    this.damage(MISS_DAMAGE);
    this.advancePending();
    if (!state.event.grace) this.source.recordPerformance?.('miss');
    this.emit({ type: 'miss', state });
    this.checkFailed();
  }

  private registerWrong(midi: number, target: EventState | null): void {
    this.stats.wrong++;
    if (target) {
      target.hadMistake = true;
      target.lastMistakeMs = this.timeMs;
    }
    this.combo = 0;
    if (!this.flowActive) this.flow = Math.max(0, this.flow - 10);
    this.damage(WRONG_DAMAGE);
    this.source.recordPerformance?.('wrong');
    this.emit({ type: 'wrong', midi, target });
    this.checkFailed();
  }

  private damage(amount: number): void {
    if (this.config.useHealth) this.health = Math.max(0, this.health - amount);
  }

  private checkFailed(): void {
    if (this.config.useHealth && this.health <= 0 && !this.finished) {
      this.failed = true;
      this.finish(true);
    }
  }

  private advancePending(): void {
    const before = this.firstPending;
    while (this.firstPending < this.events.length && this.events[this.firstPending].status !== 'pending') this.firstPending++;
    if (this.firstPending !== before) {
      const target = this.target;
      this.targetArrivedMs = target && this.beat >= target.event.beat ? this.timeMs : null;
    }
  }

  /** Generates upcoming bars up to at least `minAheadBeats` past the current beat cursor. */
  ensureLookahead(minAheadBeats = LOOKAHEAD_BEATS): void {
    const ahead = Math.max(LOOKAHEAD_BEATS, minAheadBeats);
    const limit = this.config.bars;
    while ((limit === null || this.generatedBars < limit) && this.generatedBars * BEATS_PER_BAR < this.beat + ahead) {
      const count = limit === null ? 1 : Math.min(1, limit - this.generatedBars);
      for (const event of this.source.generateBars(count)) this.events.push(createEventState(event));
      this.generatedBars += count;
    }
  }

  /**
   * Spawns a highlighted finishing-blow NoteEvent at the monster's side of the staff
   * (`finishingLeadBeats` ahead of `this.beat`), keeping all existing notes before
   * the finisher on the staff and continuing normal generation after it.
   */
  injectFinishingNote(makeEvent: (id: number, beat: number) => NoteEvent): NoteEvent | null {
    if (this.finished) return null;
    this.finishingMode = true;
    const lead = Math.max(3.5, this.finishingLeadBeats);
    this.ensureLookahead(lead + BEATS_PER_BAR);
    const finishingBeat = Math.ceil((this.beat + lead) / BEATS_PER_BAR) * BEATS_PER_BAR;
    const finishingEvent = makeEvent(900_000 + (++this.finishingSeq), finishingBeat);

    const keptBefore = this.events.slice(0, this.firstPending);
    for (let i = this.firstPending; i < this.events.length; i++) {
      const st = this.events[i];
      const endBeat = st.event.beat + Math.max(0.5, st.event.duration);
      if (st.status !== 'pending' || endBeat <= finishingBeat) {
        keptBefore.push(st);
      }
    }
    while (keptBefore.length > this.firstPending && keptBefore[keptBefore.length - 1].event.grace) {
      keptBefore.pop();
    }

    const clearUntilBeat = finishingBeat + Math.max(1, finishingEvent.duration) + 0.5;
    const keptAfter = this.events
      .slice(this.firstPending)
      .filter((st) => st.status === 'pending' && st.event.beat >= clearUntilBeat);
    while (keptAfter.length > 0 && keptAfter[0].event.grace) {
      keptAfter.shift();
    }

    this.events.length = 0;
    this.events.push(...keptBefore, createEventState(finishingEvent), ...keptAfter);
    this.advancePending();
    this.ensureLookahead();
    return finishingEvent;
  }

  private checkFinished(): void {
    if (this.finished || this.config.bars === null) return;
    if (this.generatedBars < this.config.bars || this.firstPending < this.events.length) return;
    if (this.config.mode === 'tempo') {
      const last = this.events[this.events.length - 1];
      if (last && this.beat < last.event.beat + Math.min(last.event.duration, 2)) return;
    }
    this.finish(false);
  }

  private finish(failed: boolean): void {
    this.finished = true;
    this.emit({ type: 'finish', failed });
  }

  private emit(event: SessionEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}

function createEventState(event: NoteEvent): EventState {
  return {
    event,
    status: 'pending',
    matched: new Set(),
    offsets: [],
    judgment: null,
    hadMistake: false,
    smallError: null,
    reactionMs: null,
    resolvedAtMs: null,
    lastMistakeMs: null,
  };
}

function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}
