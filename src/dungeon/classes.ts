import type { RelicId } from './relics';

export type HeroClassId = 'bard' | 'blade' | 'guardian' | 'maestro';

export interface HeroPalette {
  readonly tunic: string;
  readonly cape: string;
  readonly plume: string;
  readonly visor: string;
  readonly trim: string;
  readonly blade: string;
}

export interface HeroClassDef {
  readonly id: HeroClassId;
  readonly name: string;
  readonly title: string;
  readonly icon: string;
  readonly baseHp: number;
  readonly startGold: number;
  readonly startPotions: number;
  readonly startRelic: RelicId | null;
  readonly passiveName: string;
  readonly passiveDesc: string;
  readonly unlockCrystals: number;
  readonly milestoneText: string;
  readonly palette: HeroPalette;
}

export const HERO_CLASSES: readonly HeroClassDef[] = [
  {
    id: 'bard',
    name: 'Knight-Bard',
    title: 'Balanced Adventurer',
    icon: '🛡️',
    baseHp: 100,
    startGold: 0,
    startPotions: 1,
    startRelic: null,
    passiveName: 'Harmonic Balance',
    passiveDesc: 'Campfires heal +10% extra HP and you start every run with 1 bonus Healing Potion.',
    unlockCrystals: 0,
    milestoneText: 'Starter class',
    palette: {
      tunic: '#3b82f6',
      cape: '#dc2626',
      plume: '#22d3ee',
      visor: '#38bdf8',
      trim: '#94a3b8',
      blade: '#e2e8f0',
    },
  },
  {
    id: 'blade',
    name: 'Virtuoso Blade',
    title: 'Precision Duelist',
    icon: '🗡️',
    baseHp: 80,
    startGold: 0,
    startPotions: 0,
    startRelic: 'ledgerLens',
    passiveName: 'Staccato Precision',
    passiveDesc: 'Critical hits deal +15% extra damage and Perfect hits charge Fury 30% faster.',
    unlockCrystals: 60,
    milestoneText: 'Reach Pianist Level 4 or master 5 notes',
    palette: {
      tunic: '#7c3aed',
      cape: '#f59e0b',
      plume: '#f472b6',
      visor: '#fde047',
      trim: '#cbd5e1',
      blade: '#fef08a',
    },
  },
  {
    id: 'guardian',
    name: 'Tempo Guardian',
    title: 'Armored Sentinel',
    icon: '⏳',
    baseHp: 125,
    startGold: 0,
    startPotions: 0,
    startRelic: 'armorPlate',
    passiveName: 'Fermata Ward',
    passiveDesc: 'Monster attack timers are 15% slower and you start every fight with 10 Shield.',
    unlockCrystals: 80,
    milestoneText: 'Defeat 1 Floor Boss',
    palette: {
      tunic: '#0d9488',
      cape: '#334155',
      plume: '#fbbf24',
      visor: '#5eead4',
      trim: '#f59e0b',
      blade: '#cbd5e1',
    },
  },
  {
    id: 'maestro',
    name: 'Fury Maestro',
    title: 'Raging Virtuoso',
    icon: '🔥',
    baseHp: 95,
    startGold: 25,
    startPotions: 0,
    startRelic: 'furyPedal',
    passiveName: 'Crescendo Surge',
    passiveDesc: 'Start every fight with 40% Fury charged and +25 starting gold.',
    unlockCrystals: 120,
    milestoneText: 'Win 1 Dungeon run or master 12 notes',
    palette: {
      tunic: '#991b1b',
      cape: '#ea580c',
      plume: '#fde047',
      visor: '#fb923c',
      trim: '#fbbf24',
      blade: '#fde68a',
    },
  },
];

const HERO_CLASS_BY_ID = new Map<HeroClassId, HeroClassDef>(HERO_CLASSES.map((c) => [c.id, c]));

export function heroClassById(id: HeroClassId | undefined): HeroClassDef {
  return (id ? HERO_CLASS_BY_ID.get(id) : undefined) ?? HERO_CLASSES[0];
}
