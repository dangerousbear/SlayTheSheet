import { FLOW_MAX, type GameSession, type HitJudgment } from '../game/session';
import type { NoteEvent } from '../music/generator';
import { diatonicIndex, ledgerLines, staffPosition } from '../music/theory';
import type { MonsterInstance } from './monsters';
import type { RelicId } from './relics';
import type { HeroState } from './run';

export const BASE_DAMAGE: Record<HitJudgment, number> = { perfect: 10, great: 7, good: 4 };
export const WINDUP_MS = 1500;
export const MAX_ENRAGE = 4;
export const ENRAGE_STEP = 0.25;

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
  dmg *= input.damageMult * (input.relics.includes('sharpBlade') ? 1.2 : 1);
  if (input.relics.includes('tempoCrown') && (input.hpFraction ?? 0) >= 0.8) dmg *= 1.3;
  if (input.armored && input.judgment === 'good') dmg *= 0.5;
  return { damage: Math.max(1, Math.round(dmg)), crit };
}

export function isHardEvent(event: NoteEvent): boolean {
  return event.notes.some(
    (n) => n.accidental !== null || ledgerLines(staffPosition(diatonicIndex(n.pitch), n.clef)).length > 0,
  );
}

export type CombatEvent =
  | { type: 'heroStrike'; damage: number; crit: boolean; judgment: HitJudgment }
  | { type: 'fury'; damage: number }
  | { type: 'monsterWindup' }
  | { type: 'monsterAttack'; damage: number; blocked: number; enraged: number }
  | { type: 'enrage'; stacks: number }
  | { type: 'heal'; amount: number }
  | { type: 'shield'; amount: number }
  | { type: 'monsterHeal'; amount: number }
  | { type: 'revive' }
  | { type: 'phase2' }
  | { type: 'end'; outcome: 'victory' | 'defeat' };

export interface CombatOptions {
  damageMult: number;
  critBonus?: number;
  flowGainMult?: number;
  startFlow?: number;
  startShield?: number;
}

export class Combat {
  monsterHp: number;
  attackTimerMs: number;
  enrage = 0;
  outcome: 'victory' | 'defeat' | null = null;
  windupSignaled = false;
  phase2 = false;
  wrongCount = 0;

  private readonly listeners: Array<(event: CombatEvent) => void> = [];
  private readonly unsubscribe: () => void;

  constructor(
    private readonly session: GameSession,
    readonly hero: HeroState,
    readonly monster: MonsterInstance,
    private readonly opts: CombatOptions,
  ) {
    this.monsterHp = monster.maxHp;
    this.attackTimerMs = monster.intervalMs;
    this.hero.shield = Math.max(0, opts.startShield ?? 0);
    if (opts.startFlow && opts.startFlow > 0 && !session.flowActive) {
      session.flow = Math.min(FLOW_MAX, session.flow + opts.startFlow);
    }

    this.unsubscribe = session.on((event) => {
      if (this.outcome) return;
      switch (event.type) {
        case 'hit': {
          const { damage, crit } = heroDamage({
            judgment: event.judgment,
            noteCount: event.state.event.notes.length,
            hard: isHardEvent(event.state.event),
            multiplier: this.session.multiplier,
            flow: this.session.flowActive,
            damageMult: this.opts.damageMult,
            relics: this.hero.relics,
            armored: this.monster.def.traits.includes('armored'),
            critBonus: this.opts.critBonus,
            hpFraction: this.hero.hp / this.hero.maxHp,
          });
          this.monsterHp = Math.max(0, this.monsterHp - damage);

          if (
            this.opts.flowGainMult &&
            this.opts.flowGainMult > 1 &&
            event.judgment === 'perfect' &&
            !this.session.flowActive
          ) {
            const extraFlow = Math.round(7 * (this.opts.flowGainMult - 1));
            this.session.flow = Math.min(FLOW_MAX, this.session.flow + extraFlow);
          }

          if (crit && this.hero.relics.includes('goldenClef')) {
            this.hero.gold += 2;
            if (!this.session.flowActive) this.session.flow = Math.min(FLOW_MAX, this.session.flow + 4);
          }

          if (this.hero.relics.includes('metronomeShield') && this.session.combo > 0 && this.session.combo % 10 === 0) {
            this.hero.shield = (this.hero.shield ?? 0) + 5;
            this.emit({ type: 'shield', amount: 5 });
          }

          let healAmount = 0;
          if (event.judgment === 'perfect' && this.hero.relics.includes('healingHymn')) healAmount += 1;
          if (crit && this.hero.relics.includes('vampFang')) healAmount += 2;
          if (healAmount > 0) {
            const gained = Math.min(this.hero.maxHp - this.hero.hp, healAmount);
            if (gained > 0) {
              this.hero.hp += gained;
              this.emit({ type: 'heal', amount: gained });
            }
          }

          this.emit({ type: 'heroStrike', damage, crit, judgment: event.judgment });
          this.checkVictoryOrPhase2();
          break;
        }
        case 'wrong': {
          this.wrongCount++;
          if (this.hero.relics.includes('calmMind') && this.wrongCount === 1) break;
          this.enrage = Math.min(MAX_ENRAGE, this.enrage + 1);
          this.emit({ type: 'enrage', stacks: this.enrage });
          break;
        }
        case 'flowStart': {
          const fraction = this.hero.relics.includes('furyPedal') ? 0.25 : 0.1;
          const burst = Math.max(10, Math.round(this.monster.maxHp * fraction));
          this.monsterHp = Math.max(0, this.monsterHp - burst);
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

  private get currentIntervalMs(): number {
    return this.phase2 ? Math.round(this.monster.intervalMs * 0.8) : this.monster.intervalMs;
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
    this.attackTimerMs -= dt;

    if (!this.windupSignaled && this.attackTimerMs <= WINDUP_MS) {
      this.windupSignaled = true;
      this.emit({ type: 'monsterWindup' });
    }

    if (this.attackTimerMs <= 0) {
      const enraged = this.enrage;
      let dmg = Math.round(this.monster.damage * (1 + ENRAGE_STEP * enraged));
      if (this.hero.relics.includes('armorPlate')) dmg -= 3;
      dmg = Math.max(1, dmg);

      const currentShield = this.hero.shield ?? 0;
      const blocked = Math.min(currentShield, dmg);
      this.hero.shield = currentShield - blocked;
      const hpDamage = dmg - blocked;

      this.hero.hp -= hpDamage;
      this.enrage = 0;
      this.emit({ type: 'monsterAttack', damage: hpDamage, blocked, enraged });

      if (this.monster.def.traits.includes('regenerating') && this.monsterHp > 0 && this.monsterHp < this.monster.maxHp) {
        const heal = Math.max(1, Math.round(this.monster.maxHp * 0.06));
        const actual = Math.min(this.monster.maxHp - this.monsterHp, heal);
        if (actual > 0) {
          this.monsterHp += actual;
          this.emit({ type: 'monsterHeal', amount: actual });
        }
      }

      this.attackTimerMs = this.currentIntervalMs;
      this.windupSignaled = false;

      if (this.hero.hp <= 0) {
        if (this.hero.relics.includes('phoenixFeather') && !this.hero.phoenixUsed) {
          this.hero.hp = Math.max(1, Math.round(0.3 * this.hero.maxHp));
          this.hero.phoenixUsed = true;
          this.emit({ type: 'revive' });
        } else {
          this.hero.hp = 0;
          this.finish('defeat');
        }
      }
    }
  }

  private checkVictoryOrPhase2(): void {
    if (this.monsterHp <= 0) {
      this.finish('victory');
      return;
    }
    if (this.monster.def.tier === 'boss' && !this.phase2 && this.monsterHp <= this.monster.maxHp * 0.5) {
      this.phase2 = true;
      this.attackTimerMs = Math.min(this.attackTimerMs, this.currentIntervalMs);
      this.emit({ type: 'phase2' });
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
