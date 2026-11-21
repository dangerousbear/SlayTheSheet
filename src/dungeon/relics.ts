export type RelicId =
  | 'sharpBlade'
  | 'armorPlate'
  | 'hourglass'
  | 'healingHymn'
  | 'crescendo'
  | 'ledgerLens'
  | 'calmMind'
  | 'vampFang'
  | 'goldTooth'
  | 'heartyStew'
  | 'furyPedal'
  | 'phoenixFeather'
  | 'metronomeShield'
  | 'goldenClef'
  | 'tempoCrown'
  | 'resonantHeart'
  | 'metronomeHeart'
  | 'velvetBaton'
  | 'cursedKey'
  | 'prismLens'
  | 'obsidianPedal'
  | 'sovereignCrown';

export interface RelicDef {
  readonly id: RelicId;
  readonly name: string;
  readonly icon: string;
  readonly description: string;
  readonly rarity: 'common' | 'rare' | 'boss';
  readonly price: number;
}

export const RELICS: readonly RelicDef[] = [
  {
    id: 'sharpBlade',
    name: 'Sharpened Quill',
    icon: '✒️',
    description: '+20% damage from all notes.',
    rarity: 'common',
    price: 70,
  },
  {
    id: 'armorPlate',
    name: 'Iron Cadence',
    icon: '🛡️',
    description: 'Monster attacks deal 3 less damage (minimum 1).',
    rarity: 'common',
    price: 70,
  },
  {
    id: 'hourglass',
    name: 'Ritardando Hourglass',
    icon: '⏳',
    description: 'Monster attack timers are 15% slower.',
    rarity: 'rare',
    price: 100,
  },
  {
    id: 'healingHymn',
    name: 'Healing Hymn',
    icon: '💚',
    description: 'Each Perfect note heals 1 HP.',
    rarity: 'common',
    price: 75,
  },
  {
    id: 'crescendo',
    name: 'Crescendo Charm',
    icon: '📈',
    description: 'Doubles the bonus damage from your combo multiplier.',
    rarity: 'rare',
    price: 100,
  },
  {
    id: 'ledgerLens',
    name: 'Ledger Lens',
    icon: '🔍',
    description: 'Critical hits deal ×2 damage instead of ×1.5.',
    rarity: 'rare',
    price: 100,
  },
  {
    id: 'calmMind',
    name: 'Calm Mind',
    icon: '🧘',
    description: 'The first wrong note in each fight does not enrage the monster.',
    rarity: 'common',
    price: 60,
  },
  {
    id: 'vampFang',
    name: 'Vampire Fang',
    icon: '🦇',
    description: 'Every critical hit heals 2 HP.',
    rarity: 'common',
    price: 70,
  },
  {
    id: 'goldTooth',
    name: 'Gold Tooth',
    icon: '🦷',
    description: '+50% gold earned from battles.',
    rarity: 'common',
    price: 60,
  },
  {
    id: 'heartyStew',
    name: 'Hearty Stew',
    icon: '🍲',
    description: 'Gain +20 max HP and heal 20 HP on pickup.',
    rarity: 'common',
    price: 65,
  },
  {
    id: 'furyPedal',
    name: 'Thundering Pedal',
    icon: '⚡',
    description: 'Activating Fury deals 25% of monster max HP instead of 10%.',
    rarity: 'rare',
    price: 95,
  },
  {
    id: 'phoenixFeather',
    name: 'Phoenix Feather',
    icon: '🪶',
    description: 'Once per run, survive a lethal hit with 30% HP.',
    rarity: 'rare',
    price: 120,
  },
  {
    id: 'metronomeShield',
    name: 'Aegis Metronome',
    icon: '🧿',
    description: 'Gain +5 Shield whenever your combo hits a multiple of 10.',
    rarity: 'rare',
    price: 95,
  },
  {
    id: 'goldenClef',
    name: 'Golden Clef',
    icon: '🎼',
    description: 'Critical hits grant +2 Gold and +4% Fury.',
    rarity: 'rare',
    price: 105,
  },
  {
    id: 'tempoCrown',
    name: 'Crown of Allegro',
    icon: '👑',
    description: 'Deal +30% damage while at 80% HP or above.',
    rarity: 'rare',
    price: 115,
  },
  {
    id: 'resonantHeart',
    name: 'Resonant Heart',
    icon: '💎',
    description: 'Healing potions also grant +15 Shield and +25% Fury.',
    rarity: 'rare',
    price: 110,
  },
  // Boss Relics
  {
    id: 'metronomeHeart',
    name: "Philosopher's Metronome",
    icon: '⏱️',
    description: 'Start every fight with +18 Shield and +35% Fury.',
    rarity: 'boss',
    price: 0,
  },
  {
    id: 'velvetBaton',
    name: 'Velvet Baton',
    icon: '🪄',
    description: 'All notes deal +35% damage, and Crits deal ×2.5 damage against Monster Shield.',
    rarity: 'boss',
    price: 0,
  },
  {
    id: 'cursedKey',
    name: 'Cursed Tuning Key',
    icon: '🗝️',
    description: '+25 Max HP (+25 HP on pickup) and +75% Gold from battles, but Campfires heal 10% less.',
    rarity: 'boss',
    price: 0,
  },
  {
    id: 'prismLens',
    name: 'Astral Prism',
    icon: '🔮',
    description: 'Every 5th combo hit heals 4 HP and grants +4 Shield.',
    rarity: 'boss',
    price: 0,
  },
  {
    id: 'obsidianPedal',
    name: 'Obsidian Pedal',
    icon: '🔥',
    description: 'Fury charges 40% faster and deals +10% extra monster Max HP on activation.',
    rarity: 'boss',
    price: 0,
  },
  {
    id: 'sovereignCrown',
    name: "Sovereign's Diadem",
    icon: '👑',
    description: 'Monster timers 15% slower, +20% Crit damage, and +1 Healing Potion on pickup.',
    rarity: 'boss',
    price: 0,
  },
];

export const STANDARD_RELICS: readonly RelicDef[] = RELICS.filter((r) => r.rarity !== 'boss');

export const BOSS_RELICS: readonly RelicId[] = RELICS.filter((r) => r.rarity === 'boss').map((r) => r.id);

export const STARTER_RELICS: readonly RelicId[] = [
  'sharpBlade',
  'armorPlate',
  'healingHymn',
  'calmMind',
  'vampFang',
  'goldTooth',
  'heartyStew',
  'hourglass',
  'crescendo',
  'ledgerLens',
];

export const LOCKED_RELICS: readonly RelicId[] = [
  'furyPedal',
  'phoenixFeather',
  'metronomeShield',
  'goldenClef',
  'tempoCrown',
  'resonantHeart',
];

export function relicById(id: RelicId): RelicDef {
  const relic = RELICS.find((r) => r.id === id);
  if (!relic) throw new Error(`Unknown relic: ${id}`);
  return relic;
}
