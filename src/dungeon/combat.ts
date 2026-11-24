import { FLOW_MAX, type GameSession, type HitJudgment, SMALL_ERROR_REWARD_FACTOR } from '../game/session';
import type { MusicSource, NoteEvent, StaffNote } from '../music/generator';
import { matchesPrompt, type NotePrompt } from '../music/notePrompt';
import { diatonicIndex, ledgerLines, pitchInKey, pitchToMidi, staffPosition } from '../music/theory';
import type { BiomeId, MonsterInstance, MonsterIntent } from './monsters';
import type { RelicId } from './relics';
import type { HeroState } from './run';

export const BASE_DAMAGE: Record<HitJudgment, number> = { perfect: 10, great: 7, good: 4 };
export const SHIELD_JUDGMENT_MULT: Record<HitJudgment, number> = { perfect: 1.25, great: 0.72, good: 0.35 };
export const WINDUP_MS = 1500;
export const MAX_ENRAGE = 4;
export const ENRAGE_STEP = 0.25;
export const FINISHING_RETRY_MS = 1400;

export interface BattleReadyResult {
  outcome: 'ignored' | 'matched' | 'already' | 'wrong';
  matchedIndex: number | null;
  ready: boolean;
}

/**
 * Requires the player to play the generated grand-staff prompt notes (at least one
 * F-clef note and one G-clef note) before clearing pre-battle fog and starting the fight.
 */
export class BattleReadyGate {
  private elapsedMs = 0;
  private readonly matched = new Set<number>();

  constructor(
    readonly prompts: readonly NotePrompt[],
    readonly acceptAnyOctave = false,
    readonly graceMs = 250,
  ) {}

  advance(dtMs: number): void {
    this.elapsedMs += Math.max(0, dtMs);
  }

  get matchedSet(): ReadonlySet<number> {
    return this.matched;
  }

  get matchedCount(): number {
    return this.matched.size;
  }

  get ready(): boolean {
    return this.prompts.length > 0 && this.matched.size === this.prompts.length;
  }

  /** Registers a note press against the generated battle-start prompt notes. */
  noteOn(midi: number): BattleReadyResult {
    if (this.ready || this.elapsedMs < this.graceMs) {
      return { outcome: 'ignored', matchedIndex: null, ready: this.ready };
    }
    for (let i = 0; i < this.prompts.length; i++) {
      if (!this.matched.has(i) && matchesPrompt(this.prompts[i], midi, this.acceptAnyOctave)) {
        this.matched.add(i);
        return { outcome: 'matched', matchedIndex: i, ready: this.ready };
      }
    }
    if (this.prompts.some((p, i) => this.matched.has(i) && matchesPrompt(p, midi, this.acceptAnyOctave))) {
      return { outcome: 'already', matchedIndex: null, ready: false };
    }
    return { outcome: 'wrong', matchedIndex: null, ready: false };
  }
}

export interface DamageInput {
  judgment: HitJudgment;
  noteCount: number;
  hard: boolean;
  multiplier: number;
  flow: boolean;
  damageMult: number;
  relics: readonly RelicId[];
  armored: boolean;
  critBonus?: number;
  hpFraction?: number;
}

export function heroDamage(input: DamageInput): { damage: number; crit: boolean } {
  let dmg = BASE_DAMAGE[input.judgment] * (1 + 0.5 * (input.noteCount - 1));
  const crit = input.noteCount > 1 || input.hard;
  if (crit) dmg *= (input.relics.includes('ledgerLens') ? 2 : 1.5) + (input.critBonus ?? 0);
  const comboStep = input.relics.includes('crescendo') ? 0.2 : 0.1;
  dmg *= 1 + comboStep * (input.multiplier - 1);
  if (input.flow) dmg *= 2;
  dmg *=
    input.damageMult *
    (input.relics.includes('sharpBlade') ? 1.2 : 1) *
    (input.relics.includes('velvetBaton') ? 1.35 : 1);
  if (input.relics.includes('tempoCrown') && (input.hpFraction ?? 0) >= 0.8) dmg *= 1.3;
  if (input.armored && input.judgment === 'good') dmg *= 0.5;
  return { damage: Math.max(1, Math.round(dmg)), crit };
}

export interface ShieldInput {
  judgment: HitJudgment;
  durationBeats: number;
  incomingDamage: number;
  intervalMs: number;
  bpm: number;
}

/**
 * Computes hero shield gained from hitting a note event correctly.
 * Scales incoming damage per beat by note duration and judgment so sustaining
 * Perfect hits builds slightly more shield than an un-enraged monster deals.
 */
export function heroShield(input: ShieldInput): number {
  const beatsPerAttack = Math.max(1, (input.intervalMs / 1000) * (input.bpm / 60));
  const effBeats = input.durationBeats > 0 ? input.durationBeats : 0.35;
  const raw = (Math.max(1, input.incomingDamage) / beatsPerAttack) * effBeats * SHIELD_JUDGMENT_MULT[input.judgment];
  if (input.judgment === 'perfect') return Math.max(2, Math.ceil(raw));
  if (input.judgment === 'great') return Math.max(1, Math.round(raw));
  return Math.max(1, Math.floor(raw));
}

export interface MissPenaltyInput {
  adaptationLevel: number;
  monsterDamage: number;
  armorPlate?: boolean;
}

/**
 * Direct HP damage taken on a missed note. Deals a base fraction of monster damage
 * at or above intended difficulty (`adaptationLevel >= 0`), and scales up further
 * when playing below the monster's intended difficulty (`adaptationLevel < 0`).
 */
export function missPenaltyDamage(input: MissPenaltyInput): number {
  const deficit = input.adaptationLevel < 0 ? Math.min(1, Math.max(0, -input.adaptationLevel)) : 0;
  const scale = 0.25 + 0.85 * Math.pow(deficit, 1.2);
  let dmg = Math.round(input.monsterDamage * scale);
  if (input.armorPlate) dmg -= 2;
  return Math.max(1, dmg);
}

export function isHardEvent(event: NoteEvent): boolean {
  if (event.grace) return true;
  return event.notes.some(
    (n) => n.accidental !== null || ledgerLines(staffPosition(diatonicIndex(n.pitch), n.clef)).length > 0,
  );
}

/**
 * Builds a highlighted finishing-blow NoteEvent (basic diatonic triad or octave
 * in the active key and primary clef) so the final strike feels decisive and musical.
 */
export function createFinishingNoteEvent(
  id: number,
  beat: number,
  source: Pick<MusicSource, 'key' | 'clefs'>,
  variantIndex = 0,
): NoteEvent {
  const clef = source.clefs[0] ?? 'treble';
  const tonicStep = ((source.key.fifths * 4) % 7 + 7) % 7;
  const root = clef === 'bass' ? 17 + ((tonicStep - 3 + 7) % 7) : 28 + tonicStep;
  const maxRoot = clef === 'bass' ? 23 : 34;

  let indices: number[];
  const kind = ((variantIndex % 4) + 4) % 4;
  if (kind === 0) {
    indices = [root, root + 2, root + 4]; // Tonic triad (I)
  } else if (kind === 1) {
    indices = [root, root + 7]; // Tonic power octave
  } else if (kind === 2) {
    const viRoot = root - 2 >= (clef === 'bass' ? 16 : 27) ? root - 2 : root + 5 <= maxRoot ? root + 5 : root;
    indices = [viRoot, viRoot + 2, viRoot + 4]; // Relative minor tonic triad (vi)
  } else {
    indices = [root, root + 4, root + 7]; // Open fifth + octave power chord
  }

  const notes: StaffNote[] = indices.map((idx) => {
    const pitch = pitchInKey(source.key, idx);
    return { pitch, midi: pitchToMidi(pitch), clef, accidental: null };
  });

  return { id, beat, duration: 2, finishing: true, notes };
}

export type CombatEvent =
  | { type: 'heroStrike'; damage: number; crit: boolean; judgment: HitJudgment; shieldDamage?: number; shieldGained?: number }
  | { type: 'fury'; damage: number }
  | { type: 'monsterWindup' }
  | { type: 'monsterAttack'; damage: number; blocked: number; enraged: number; hits?: number; intentName?: string }
  | { type: 'monsterShield'; amount: number; intentName: string }
  | { type: 'monsterBuff'; strength: number; intentName: string }
  | { type: 'monsterCharge'; intentName: string }
  | { type: 'shieldBreak' }
  | { type: 'enrage'; stacks: number }
  | { type: 'missPenalty'; damage: number; adaptation: number }
  | { type: 'heal'; amount: number }
  | { type: 'shield'; amount: number }
  | { type: 'monsterHeal'; amount: number }
  | { type: 'finishingStart' }
  | { type: 'finishingSent'; notes: readonly number[] }
  | { type: 'finishingHit'; judgment: HitJudgment; notes: readonly number[] }
  | { type: 'finishingMiss' }
  | { type: 'revive' }
  | { type: 'phase2'; title?: string }
  | { type: 'end'; outcome: 'victory' | 'defeat' };

export interface CombatOptions {
  damageMult: number;
  critBonus?: number;
  flowGainMult?: number;
  startFlow?: number;
  startShield?: number;
  biomeId?: BiomeId;
}

export class Combat {
  monsterHp: number;
  monsterShield = 0;
  monsterStrength = 0;
  intentIndex = 0;
  attackTimerMs: number;
  enrage = 0;
  outcome: 'victory' | 'defeat' | null = null;
  windupSignaled = false;
  phase2 = false;
  finishing = false;
  wrongCount = 0;
  readonly biomeId?: BiomeId;

  private finishingVariant = 0;
  private finishingRetryMs = 0;
  private readonly listeners: Array<(event: CombatEvent) => void> = [];
  private readonly unsubscribe: () => void;

  constructor(
    private readonly session: GameSession,
    readonly hero: HeroState,
    readonly monster: MonsterInstance,
    private readonly opts: CombatOptions,
  ) {
    this.biomeId = opts.biomeId;
    this.monsterHp = monster.maxHp;
    if (opts.biomeId === 'conservatory') {
      this.monsterShield = Math.max(8, Math.round(monster.maxHp * 0.12));
    }
    this.attackTimerMs = this.currentIntervalMs;
    this.hero.shield = Math.max(0, opts.startShield ?? 0);
    if (opts.startFlow && opts.startFlow > 0 && !session.flowActive) {
      session.flow = Math.min(FLOW_MAX, session.flow + opts.startFlow);
    }

    this.unsubscribe = session.on((event) => {
      if (this.outcome) return;
      switch (event.type) {
        case 'hit': {
          if (event.state.event.finishing) {
            this.monsterHp = 0;
            this.monsterShield = 0;
            this.emit({
              type: 'finishingHit',
              judgment: event.judgment,
              notes: event.state.event.notes.map((n) => n.midi),
            });
            this.finish('victory');
            break;
          }
          const isSmallError = Boolean(event.smallError);
          const biomeDamageMult = this.biomeId === 'volcano' ? 1.15 : 1;
          const biomeCritBonus = this.biomeId === 'catacombs' ? 0.1 : this.biomeId === 'clockwork' ? 0.15 : 0;
          const rawHit = heroDamage({
            judgment: event.judgment,
            noteCount: event.state.event.notes.length,
            hard: isSmallError ? false : isHardEvent(event.state.event),
            multiplier: this.session.multiplier,
            flow: this.session.flowActive,
            damageMult: this.opts.damageMult * biomeDamageMult,
            relics: this.hero.relics,
            armored: this.monster.def.traits.includes('armored'),
            critBonus: (this.opts.critBonus ?? 0) + biomeCritBonus,
            hpFraction: this.hero.hp / this.hero.maxHp,
          });
          const damage = isSmallError
            ? Math.max(1, Math.round(rawHit.damage * SMALL_ERROR_REWARD_FACTOR))
            : rawHit.damage;
          const crit = isSmallError ? false : rawHit.crit;
          const shieldDamage = this.applyHeroDamage(damage, crit);
          const rawShield = heroShield({
            judgment: event.judgment,
            durationBeats: event.state.event.duration,
            incomingDamage: this.baseIntentDamage,
            intervalMs: this.currentIntervalMs,
            bpm: this.session.bpm,
          });
          const shieldGained = isSmallError
            ? Math.max(1, Math.round(rawShield * SMALL_ERROR_REWARD_FACTOR))
            : rawShield;
          if (shieldGained > 0) {
            this.hero.shield = (this.hero.shield ?? 0) + shieldGained;
          }

          if (!isSmallError) {
            const effectiveFlowMult = (this.opts.flowGainMult ?? 1) + (this.biomeId === 'clockwork' ? 0.25 : 0);
            if (effectiveFlowMult > 1 && event.judgment === 'perfect' && !this.session.flowActive) {
              const extraFlow = Math.round(7 * (effectiveFlowMult - 1));
              this.session.flow = Math.min(FLOW_MAX, this.session.flow + extraFlow);
            }

            if (crit && this.hero.relics.includes('goldenClef')) {
              this.hero.gold += 2;
              if (!this.session.flowActive) this.session.flow = Math.min(FLOW_MAX, this.session.flow + 4);
            }

            if (crit && this.biomeId === 'astral') {
              this.hero.shield = (this.hero.shield ?? 0) + 3;
              this.emit({ type: 'shield', amount: 3 });
            }

            if (this.hero.relics.includes('metronomeShield') && this.session.combo > 0 && this.session.combo % 10 === 0) {
              this.hero.shield = (this.hero.shield ?? 0) + 5;
              this.emit({ type: 'shield', amount: 5 });
            }

            let healAmount = 0;
            if (event.judgment === 'perfect' && this.hero.relics.includes('healingHymn')) healAmount += 1;
            if (crit && this.hero.relics.includes('vampFang')) healAmount += 2;
            if (this.biomeId === 'fungal' && this.session.combo > 0 && this.session.combo % 8 === 0) {
              healAmount += 3;
            }
            if (this.hero.relics.includes('prismLens') && this.session.combo > 0 && this.session.combo % 5 === 0) {
              healAmount += 4;
              this.hero.shield = (this.hero.shield ?? 0) + 4;
              this.emit({ type: 'shield', amount: 4 });
            }
            if (healAmount > 0) {
              const gained = Math.min(this.hero.maxHp - this.hero.hp, healAmount);
              if (gained > 0) {
                this.hero.hp += gained;
                this.emit({ type: 'heal', amount: gained });
              }
            }
          }

          this.emit({
            type: 'heroStrike',
            damage,
            crit,
            judgment: event.judgment,
            ...(shieldDamage > 0 ? { shieldDamage } : {}),
            ...(shieldGained > 0 ? { shieldGained } : {}),
          });
          this.checkVictoryOrPhase2();
          break;
        }
        case 'wrong': {
          this.applyMistakeEnrage();
          break;
        }
        case 'miss': {
          if (event.state.event.grace) break;
          if (event.state.event.finishing && this.finishing) {
            this.finishingRetryMs = FINISHING_RETRY_MS;
            this.emit({ type: 'finishingMiss' });
          }
          const sparedByCalmMind = this.hero.relics.includes('calmMind') && this.wrongCount === 0;
          this.applyMistakeEnrage();
          if (!sparedByCalmMind) {
            const adaptation = this.session.source.adaptationLevel ?? 0;
            const penalty = missPenaltyDamage({
              adaptationLevel: adaptation,
              monsterDamage: this.monster.damage,
              armorPlate: this.hero.relics.includes('armorPlate'),
            });
            if (penalty > 0) {
              this.hero.hp -= penalty;
              this.emit({ type: 'missPenalty', damage: penalty, adaptation });
              this.checkHeroDefeat();
            }
          }
          break;
        }
        case 'flowStart': {
          const fraction =
            (this.hero.relics.includes('furyPedal') ? 0.25 : 0.1) +
            (this.hero.relics.includes('obsidianPedal') ? 0.1 : 0);
          const burst = Math.max(10, Math.round(this.monster.maxHp * fraction));
          this.applyHeroDamage(burst, false);
          this.emit({ type: 'fury', damage: burst });
          this.checkVictoryOrPhase2();
          break;
        }
        default:
          break;
      }
    });
  }

  on(listener: (event: CombatEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      const index = this.listeners.indexOf(listener);
      if (index >= 0) this.listeners.splice(index, 1);
    };
  }

  destroy(): void {
    this.unsubscribe();
  }

  private applyMistakeEnrage(): void {
    this.wrongCount++;
    if (this.hero.relics.includes('calmMind') && this.wrongCount === 1) return;
    this.enrage = Math.min(MAX_ENRAGE, this.enrage + 1);
    this.emit({ type: 'enrage', stacks: this.enrage });
  }

  get currentIntent(): MonsterIntent {
    const intents = this.monster.def.intents;
    if (intents && intents.length > 0) return intents[this.intentIndex % intents.length];
    return { kind: 'attack', name: 'Strike', damageMult: 1 };
  }

  get projectedIntentDamage(): { perHit: number; hits: number; total: number } {
    const intent = this.currentIntent;
    const mult = intent.damageMult ?? 0;
    if (mult <= 0) return { perHit: 0, hits: 0, total: 0 };
    const hits = intent.kind === 'multiHit' ? (intent.hits ?? 2) : 1;
    return this.computeIntentDamage(mult, hits, this.enrage);
  }

  /** Un-enraged baseline incoming damage used to scale per-hit shield generation. */
  get baseIntentDamage(): number {
    const intent = this.currentIntent;
    const mult = (intent.damageMult ?? 0) > 0 ? intent.damageMult! : 1;
    const hits = intent.kind === 'multiHit' ? (intent.hits ?? 2) : 1;
    return this.computeIntentDamage(mult, hits, 0).total;
  }

  private computeIntentDamage(
    mult: number,
    hits: number,
    enrageStacks: number,
  ): { perHit: number; hits: number; total: number } {
    const rawPerHit =
      (this.monster.damage * mult + this.monsterStrength) *
      (1 + ENRAGE_STEP * enrageStacks) *
      (this.biomeId === 'volcano' ? 1.15 : 1);
    let perHit = Math.round(rawPerHit);
    if (this.hero.relics.includes('armorPlate')) perHit -= 3;
    perHit = Math.max(1, perHit);
    return { perHit, hits, total: perHit * hits };
  }

  get currentIntervalMs(): number {
    const p2 = this.phase2 ? (this.monster.def.phase2?.speedMult ?? 0.8) : 1;
    const intentMult = this.currentIntent.intervalMult ?? 1;
    return Math.max(1, Math.round(this.monster.intervalMs * p2 * intentMult));
  }

  get attackProgress(): number {
    const total = this.currentIntervalMs;
    return total <= 0 ? 1 : Math.min(1, Math.max(0, 1 - this.attackTimerMs / total));
  }

  get windingUp(): boolean {
    return this.outcome === null && this.attackTimerMs <= WINDUP_MS;
  }

  update(dtMs: number): void {
    if (this.outcome) return;
    const dt = Math.max(0, dtMs);
    if (this.finishing && this.finishingRetryMs > 0) {
      this.finishingRetryMs -= dt;
      if (this.finishingRetryMs <= 0) {
        this.finishingRetryMs = 0;
        this.sendFinishingNote();
      }
    }
    this.attackTimerMs -= dt;

    if (!this.windupSignaled && this.attackTimerMs <= WINDUP_MS) {
      this.windupSignaled = true;
      this.emit({ type: 'monsterWindup' });
    }

    if (this.attackTimerMs <= 0) {
      const intent = this.currentIntent;

      if ((intent.damageMult ?? 0) > 0) {
        const enraged = this.enrage;
        const { total, hits } = this.projectedIntentDamage;
        const currentShield = this.hero.shield ?? 0;
        const blocked = Math.min(currentShield, total);
        this.hero.shield = currentShield - blocked;
        const hpDamage = total - blocked;

        this.hero.hp -= hpDamage;
        this.enrage = 0;
        this.emit({
          type: 'monsterAttack',
          damage: hpDamage,
          blocked,
          enraged,
          ...(hits > 1 ? { hits } : {}),
          intentName: intent.name,
        });
      }

      if (intent.shield && intent.shield > 0) {
        this.monsterShield += intent.shield;
        this.emit({ type: 'monsterShield', amount: intent.shield, intentName: intent.name });
      }

      if (intent.strength && intent.strength > 0) {
        this.monsterStrength += intent.strength;
        this.emit({ type: 'monsterBuff', strength: intent.strength, intentName: intent.name });
      }

      if (intent.heal && intent.heal > 0 && this.monsterHp > 0 && this.monsterHp < this.monster.maxHp) {
        const actual = Math.min(this.monster.maxHp - this.monsterHp, intent.heal);
        if (actual > 0) {
          this.monsterHp += actual;
          this.emit({ type: 'monsterHeal', amount: actual });
        }
      }

      if (intent.kind === 'charge' && (intent.damageMult ?? 0) <= 0) {
        this.emit({ type: 'monsterCharge', intentName: intent.name });
      }

      let passiveHeal = 0;
      if (this.monster.def.traits.includes('regenerating')) {
        passiveHeal += Math.max(1, Math.round(this.monster.maxHp * 0.06));
      }
      if (this.biomeId === 'fungal') {
        passiveHeal += Math.max(1, Math.round(this.monster.maxHp * 0.04));
      }
      if (passiveHeal > 0 && this.monsterHp > 0 && this.monsterHp < this.monster.maxHp) {
        const actual = Math.min(this.monster.maxHp - this.monsterHp, passiveHeal);
        if (actual > 0) {
          this.monsterHp += actual;
          this.emit({ type: 'monsterHeal', amount: actual });
        }
      }

      this.intentIndex++;
      this.attackTimerMs = this.currentIntervalMs;
      this.windupSignaled = false;
      this.checkHeroDefeat();
    }
  }

  private checkHeroDefeat(): void {
    if (this.hero.hp > 0 || this.outcome) return;
    if (this.hero.relics.includes('phoenixFeather') && !this.hero.phoenixUsed) {
      this.hero.hp = Math.max(1, Math.round(0.3 * this.hero.maxHp));
      this.hero.phoenixUsed = true;
      this.emit({ type: 'revive' });
    } else {
      this.hero.hp = 0;
      this.finish('defeat');
    }
  }

  private applyHeroDamage(rawDamage: number, crit: boolean): number {
    if (this.monsterShield > 0) {
      const shieldMult = crit ? (this.hero.relics.includes('velvetBaton') ? 2.5 : 1.5) : 1;
      const effective = Math.max(1, Math.round(rawDamage * shieldMult));
      if (effective >= this.monsterShield) {
        const dealtToShield = this.monsterShield;
        const ratio = (effective - this.monsterShield) / effective;
        const overflow = Math.round(rawDamage * ratio);
        this.monsterShield = 0;
        this.monsterHp = Math.max(0, this.monsterHp - overflow);
        this.emit({ type: 'shieldBreak' });
        return dealtToShield;
      }
      this.monsterShield -= effective;
      return effective;
    }
    this.monsterHp = Math.max(0, this.monsterHp - rawDamage);
    return 0;
  }

  private sendFinishingNote(): void {
    if (this.outcome || !this.finishing) return;
    const variant = this.finishingVariant++;
    const injected = this.session.injectFinishingNote((id, beat) =>
      createFinishingNoteEvent(id, beat, this.session.source, variant),
    );
    if (injected) {
      this.emit({ type: 'finishingSent', notes: injected.notes.map((n) => n.midi) });
    }
  }

  private checkVictoryOrPhase2(): void {
    if (this.monsterHp <= 0) {
      if (!this.finishing) {
        this.finishing = true;
        this.monsterHp = 1;
        this.monsterShield = 0;
        this.emit({ type: 'finishingStart' });
        this.sendFinishingNote();
      } else {
        this.monsterHp = 1;
      }
      return;
    }
    if (this.monster.def.tier === 'boss' && !this.phase2 && this.monsterHp <= this.monster.maxHp * 0.5) {
      this.phase2 = true;
      const p2 = this.monster.def.phase2;
      if (p2?.shield && p2.shield > 0) {
        this.monsterShield += p2.shield;
        this.emit({ type: 'monsterShield', amount: p2.shield, intentName: p2.title });
      }
      if (p2?.strength && p2.strength > 0) {
        this.monsterStrength += p2.strength;
        this.emit({ type: 'monsterBuff', strength: p2.strength, intentName: p2.title });
      }
      if (p2?.heal && p2.heal > 0 && this.monsterHp < this.monster.maxHp) {
        const actual = Math.min(this.monster.maxHp - this.monsterHp, p2.heal);
        if (actual > 0) {
          this.monsterHp += actual;
          this.emit({ type: 'monsterHeal', amount: actual });
        }
      }
      this.attackTimerMs = Math.min(this.attackTimerMs, this.currentIntervalMs);
      this.emit({ type: 'phase2', ...(p2?.title ? { title: p2.title } : {}) });
    }
  }

  private finish(outcome: 'victory' | 'defeat'): void {
    if (this.outcome) return;
    this.outcome = outcome;
    this.session.end();
    this.emit({ type: 'end', outcome });
  }

  private emit(event: CombatEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}
