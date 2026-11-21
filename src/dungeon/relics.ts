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
  | 'phoenixFeather';

export interface RelicDef {
  readonly id: RelicId;
  readonly name: string;
  readonly icon: string;
  readonly description: string;
  readonly rarity: 'common' | 'rare';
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
];

export function relicById(id: RelicId): RelicDef {
  const relic = RELICS.find((r) => r.id === id);
  if (!relic) throw new Error(`Unknown relic: ${id}`);
  return relic;
}
