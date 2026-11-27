export type FightItemId =
  | 'aegisTonic'
  | 'furyElixir'
  | 'tempoMetronome'
  | 'precisionScroll'
  | 'harmonyChime';

export interface FightItemDef {
  readonly id: FightItemId;
  readonly name: string;
  readonly icon: string;
  readonly price: number;
  readonly shortEffect: string;
  readonly description: string;
}

export const MAX_ITEMS = 3;

export const FIGHT_ITEMS: readonly FightItemDef[] = [
  {
    id: 'aegisTonic',
    name: 'Aegis Tonic',
    icon: '🛡️',
    price: 22,
    shortEffect: '+25 Shield',
    description: 'Activate before combat to start your next fight with +25 Shield.',
  },
  {
    id: 'furyElixir',
    name: 'Fury Elixir',
    icon: '⚡',
    price: 28,
    shortEffect: '+50 Fury',
    description: 'Activate before combat to start your next fight with +50 Fury.',
  },
  {
    id: 'tempoMetronome',
    name: 'Slowing Metronome',
    icon: '⏱️',
    price: 26,
    shortEffect: '-15% BPM & +25% Timer',
    description: 'Next fight plays 15% slower BPM and gives 25% longer monster attack timers.',
  },
  {
    id: 'precisionScroll',
    name: 'Precision Scroll',
    icon: '🎯',
    price: 24,
    shortEffect: '+35% DMG & +30% Timing',
    description: 'Next fight grants +35% attack damage and +30% wider timing windows.',
  },
  {
    id: 'harmonyChime',
    name: 'Harmony Chime',
    icon: '🔔',
    price: 24,
    shortEffect: 'Full Pace & +25% DMG',
    description: 'Start your next fight at full Monster Pace (0 miss penalty) with +25% attack damage.',
  },
];

const ITEM_BY_ID = new Map<FightItemId, FightItemDef>(FIGHT_ITEMS.map((it) => [it.id, it]));

export function itemById(id: FightItemId): FightItemDef {
  const found = ITEM_BY_ID.get(id);
  if (!found) throw new Error(`Unknown fight item: ${id}`);
  return found;
}

export interface NextFightBuffs {
  startShield: number;
  startFlow: number;
  bpmMult: number;
  timerScale: number;
  timingLeniency: number;
  damageMult: number;
  initialAdaptation: number | null;
}

export function aggregateNextFightBuffs(ids: readonly FightItemId[]): NextFightBuffs {
  const buffs: NextFightBuffs = {
    startShield: 0,
    startFlow: 0,
    bpmMult: 1,
    timerScale: 1,
    timingLeniency: 1,
    damageMult: 1,
    initialAdaptation: null,
  };
  for (const id of ids) {
    switch (id) {
      case 'aegisTonic':
        buffs.startShield += 25;
        break;
      case 'furyElixir':
        buffs.startFlow += 50;
        break;
      case 'tempoMetronome':
        buffs.bpmMult *= 0.85;
        buffs.timerScale *= 1.25;
        break;
      case 'precisionScroll':
        buffs.damageMult *= 1.35;
        buffs.timingLeniency *= 1.3;
        break;
      case 'harmonyChime':
        buffs.damageMult *= 1.25;
        buffs.initialAdaptation = Math.max(buffs.initialAdaptation ?? -1, 0);
        break;
    }
  }
  return buffs;
}
