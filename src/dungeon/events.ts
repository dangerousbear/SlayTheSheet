import type { Rng } from '../music/rng';
import type { BiomeId } from './monsters';
import { type RelicId, STANDARD_RELICS, relicById } from './relics';
import type { HeroState } from './run';

export interface EventChoice {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  canChoose?(hero: HeroState): boolean;
  apply(hero: HeroState, rng: Rng, allowedRelics?: readonly RelicId[]): string;
}

export interface DungeonEvent {
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  readonly biomes?: readonly BiomeId[];
  readonly description: string;
  readonly choices: readonly EventChoice[];
}

function addRelicToHero(hero: HeroState, id: RelicId): void {
  if (hero.relics.includes(id)) return;
  hero.relics.push(id);
  if (id === 'heartyStew') {
    hero.maxHp += 20;
    hero.hp = Math.min(hero.maxHp, hero.hp + 20);
  } else if (id === 'cursedKey') {
    hero.maxHp += 25;
    hero.hp = Math.min(hero.maxHp, hero.hp + 25);
  }
}

function grantRandomRelic(hero: HeroState, rng: Rng, allowedRelics?: readonly RelicId[]): string | null {
  const source = allowedRelics ?? STANDARD_RELICS.map((r) => r.id);
  const pool = source.filter((id) => !hero.relics.includes(id) && relicById(id).rarity !== 'boss');
  if (pool.length === 0) return null;
  const id = rng.pick(pool);
  addRelicToHero(hero, id);
  const def = relicById(id);
  return `${def.icon} ${def.name}`;
}

export const EVENTS: readonly DungeonEvent[] = [
  {
    id: 'fountain-harmony',
    title: 'Fountain of Harmony',
    icon: '⛲',
    description: 'Clear water shimmers inside a basin carved like a grand piano, humming in pure fifths.',
    choices: [
      {
        id: 'drink',
        label: 'Drink deeply',
        detail: 'Heal 35% of your max HP.',
        apply: (hero) => {
          const heal = Math.max(1, Math.round(hero.maxHp * 0.35));
          const before = hero.hp;
          hero.hp = Math.min(hero.maxHp, hero.hp + heal);
          return `You drink the resonant water and recover ${hero.hp - before} HP.`;
        },
      },
      {
        id: 'toss-coin',
        label: 'Toss a gold coin',
        detail: 'Spend 20 gold for +10 Max HP (and heal 10).',
        canChoose: (hero) => hero.gold >= 20,
        apply: (hero) => {
          hero.gold -= 20;
          hero.maxHp += 10;
          hero.hp = Math.min(hero.maxHp, hero.hp + 10);
          return 'The fountain chimes warmly! Your Max HP increased by 10.';
        },
      },
      {
        id: 'leave',
        label: 'Listen and move on',
        detail: 'Gain 10 gold from coins along the rim.',
        apply: (hero) => {
          hero.gold += 10;
          return 'You pocket 10 loose gold coins from the fountain rim.';
        },
      },
    ],
  },
  {
    id: 'wandering-bard',
    title: 'The Wandering Bard',
    icon: '🪕',
    description: 'A cloaked minstrel warms their hands beside a lantern, offering curiosities from deeper floors.',
    choices: [
      {
        id: 'buy-relic',
        label: 'Trade for a keepsake',
        detail: 'Spend 35 gold to receive a random relic.',
        canChoose: (hero) => hero.gold >= 35,
        apply: (hero, rng, allowedRelics) => {
          hero.gold -= 35;
          const relic = grantRandomRelic(hero, rng, allowedRelics);
          if (relic) return `The bard hands you ${relic}!`;
          hero.maxHp += 15;
          hero.hp = Math.min(hero.maxHp, hero.hp + 15);
          return 'You already carry every relic, so the bard teaches a stamina ballad (+15 Max HP).';
        },
      },
      {
        id: 'stories',
        label: 'Share stories',
        detail: 'Heal 15 HP and gain 15 gold.',
        apply: (hero) => {
          hero.hp = Math.min(hero.maxHp, hero.hp + 15);
          hero.gold += 15;
          return 'You swap melodies and travel tips, recovering 15 HP and 15 gold.';
        },
      },
      {
        id: 'brew',
        label: 'Accept a travel tonic',
        detail: 'Gain +1 Healing Potion (or +12 HP if belt is full).',
        apply: (hero) => {
          if (hero.potions < 3) {
            hero.potions++;
            return 'The bard slips a fresh Healing Potion onto your belt.';
          }
          hero.hp = Math.min(hero.maxHp, hero.hp + 12);
          return 'Your belt is full, so you drink the tonic right away (+12 HP).';
        },
      },
    ],
  },
  {
    id: 'cursed-metronome',
    title: 'Cursed Metronome',
    icon: '🕰️',
    description: 'An obsidian metronome ticks violently on a pedestal. Its brass arm hides a gleaming artifact.',
    choices: [
      {
        id: 'endure',
        label: 'Reach through the beat',
        detail: 'Take 12 damage (min 1 HP left) to claim a random relic.',
        apply: (hero, rng, allowedRelics) => {
          const loss = Math.min(hero.hp - 1, 12);
          hero.hp = Math.max(1, hero.hp - 12);
          const relic = grantRandomRelic(hero, rng, allowedRelics);
          if (relic) return `You snatch ${relic} through the swinging blade (-${loss} HP)!`;
          hero.gold += 60;
          return `You pull out a hidden pouch of 60 gold (-${loss} HP).`;
        },
      },
      {
        id: 'smash',
        label: 'Smash the pedestal',
        detail: 'Gain 25 gold safely.',
        apply: (hero) => {
          hero.gold += 25;
          return 'You shatter the casing and collect 25 gold gears.';
        },
      },
    ],
  },
  {
    id: 'echo-shrine',
    title: 'Echoing Shrine',
    icon: '🔊',
    description: 'Ancient tuning forks vibrate around an altar. Offering vitality amplifies your chord.',
    choices: [
      {
        id: 'sacrifice',
        label: 'Offer vitality',
        detail: 'Lose 10 HP (min 1 HP left) to gain +10 Max HP and 35 gold.',
        apply: (hero) => {
          hero.hp = Math.max(1, hero.hp - 10);
          hero.maxHp += 10;
          hero.gold += 35;
          return 'The shrine echoes your pulse: +10 Max HP and +35 gold!';
        },
      },
      {
        id: 'rest',
        label: 'Breathe in the resonance',
        detail: 'Heal 20 HP.',
        apply: (hero) => {
          const before = hero.hp;
          hero.hp = Math.min(hero.maxHp, hero.hp + 20);
          return `Calm overtones soothe your wounds (+${hero.hp - before} HP).`;
        },
      },
    ],
  },
  {
    id: 'broken-organ',
    title: 'Ancient Pipe Organ',
    icon: '🎹',
    description: 'A dusty cathedral organ leans against the cavern wall, half its pipes plated in gold.',
    choices: [
      {
        id: 'salvage',
        label: 'Salvage gilded pipes',
        detail: 'Gain 30 gold.',
        apply: (hero) => {
          hero.gold += 30;
          return 'You pry loose several gilded pipes worth 30 gold.';
        },
      },
      {
        id: 'mend',
        label: 'Play a restorative chord',
        detail: '+6 Max HP and heal 6 HP.',
        apply: (hero) => {
          hero.maxHp += 6;
          hero.hp = Math.min(hero.maxHp, hero.hp + 6);
          return 'A warm chord reverberates through the hall (+6 Max HP, +6 HP).';
        },
      },
      {
        id: 'bench',
        label: 'Search the organ bench',
        detail: 'Find 1 Healing Potion (or 20 gold if full).',
        apply: (hero) => {
          if (hero.potions < 3) {
            hero.potions++;
            return 'Inside the bench you find a pristine Healing Potion!';
          }
          hero.gold += 20;
          return 'Your potion belt is full, so you pocket 20 gold hidden in the bench.';
        },
      },
    ],
  },
  {
    id: 'mysterious-merchant',
    title: 'Masked Collector',
    icon: '🎭',
    description: 'A velvet-caped collector opens a suitcase lined with rare keepsakes.',
    choices: [
      {
        id: 'crate',
        label: 'Buy mystery keepsake',
        detail: 'Spend 50 gold for a random relic.',
        canChoose: (hero) => hero.gold >= 50,
        apply: (hero, rng, allowedRelics) => {
          hero.gold -= 50;
          const relic = grantRandomRelic(hero, rng, allowedRelics);
          if (relic) return `Inside the velvet box gleams ${relic}!`;
          hero.gold += 60;
          return 'No unowned relics remain, so the collector refunds you 60 gold.';
        },
      },
      {
        id: 'potion',
        label: 'Buy bargain potion',
        detail: 'Spend 15 gold for +1 Healing Potion.',
        canChoose: (hero) => hero.gold >= 15 && hero.potions < 3,
        apply: (hero) => {
          hero.gold -= 15;
          hero.potions++;
          return 'You acquire a bargain Healing Potion for 15 gold.';
        },
      },
      {
        id: 'decline',
        label: 'Bow and pass',
        detail: 'Keep your gold and continue.',
        apply: () => 'The collector tips their hat and vanishes into the shadows.',
      },
    ],
  },
  // Biome-specific events
  {
    id: 'ossuary-choir',
    title: 'Ossuary Choir',
    icon: '🕯️',
    biomes: ['catacombs'],
    description: 'Rows of gilded skulls hum a minor Requiem along a candlelit alcove.',
    choices: [
      {
        id: 'offer-tribute',
        label: 'Leave a gold offering',
        detail: 'Spend 25 gold to gain a random relic.',
        canChoose: (hero) => hero.gold >= 25,
        apply: (hero, rng, allowedRelics) => {
          hero.gold -= 25;
          const relic = grantRandomRelic(hero, rng, allowedRelics);
          if (relic) return `The choir hums in approval and reveals ${relic}!`;
          hero.maxHp += 12;
          hero.hp = Math.min(hero.maxHp, hero.hp + 12);
          return 'Every skull resonates with vigor (+12 Max HP).';
        },
      },
      {
        id: 'plunder-candles',
        label: 'Gather gilded wax & coins',
        detail: 'Gain 30 gold.',
        apply: (hero) => {
          hero.gold += 30;
          return 'You scoop 30 gold coins from the candle trays.';
        },
      },
    ],
  },
  {
    id: 'frozen-harp',
    title: 'Glacier Harp',
    icon: '❄️',
    biomes: ['conservatory'],
    description: 'Strings of clear icicles span a frozen arch, vibrating with crystalline purity.',
    choices: [
      {
        id: 'pluck-ice',
        label: 'Pluck the crystal string',
        detail: 'Take 8 damage (min 1 HP left) for +12 Max HP.',
        apply: (hero) => {
          const loss = Math.min(hero.hp - 1, 8);
          hero.hp = Math.max(1, hero.hp - 8);
          hero.maxHp += 12;
          return `Frost bites your fingers (-${loss} HP), tempering your resolve (+12 Max HP)!`;
        },
      },
      {
        id: 'melt-tonic',
        label: 'Warm an icy vial',
        detail: 'Gain +1 Healing Potion (or +18 HP if belt is full).',
        apply: (hero) => {
          if (hero.potions < 3) {
            hero.potions++;
            return 'A glowing frost-tonic thaws inside the harp stand (+1 Potion)!';
          }
          const before = hero.hp;
          hero.hp = Math.min(hero.maxHp, hero.hp + 18);
          return `You drink the thawed cordial directly (+${hero.hp - before} HP).`;
        },
      },
    ],
  },
  {
    id: 'luminous-mycelium',
    title: 'Luminous Mycelium',
    icon: '🍄',
    biomes: ['fungal'],
    description: 'Huge lantern-caps drape the cavern ceiling, dripping sweet amber dew.',
    choices: [
      {
        id: 'taste-dew',
        label: 'Sip the amber dew',
        detail: 'Heal 30% Max HP and gain +6 Max HP.',
        apply: (hero) => {
          hero.maxHp += 6;
          const heal = Math.max(1, Math.round(hero.maxHp * 0.3));
          const before = hero.hp;
          hero.hp = Math.min(hero.maxHp, hero.hp + heal);
          return `Warm spores knit your wounds (+6 Max HP, +${hero.hp - before} HP).`;
        },
      },
      {
        id: 'harvest-spores',
        label: 'Bottle glowing spores',
        detail: 'Gain 35 gold from alchemical spores.',
        apply: (hero) => {
          hero.gold += 35;
          return 'Rare bioluminescent dust fetches 35 gold in any spire market.';
        },
      },
    ],
  },
  {
    id: 'brass-automaton',
    title: 'Stalled Metronome Butler',
    icon: '⚙️',
    biomes: ['clockwork'],
    description: 'A wind-up brass sentinel holds out a velvet cushion locked beneath ticking gears.',
    choices: [
      {
        id: 'wind-spring',
        label: 'Wind the master spring',
        detail: 'Spend 30 gold to unlock the compartment for a relic.',
        canChoose: (hero) => hero.gold >= 30,
        apply: (hero, rng, allowedRelics) => {
          hero.gold -= 30;
          const relic = grantRandomRelic(hero, rng, allowedRelics);
          if (relic) return `With a crisp chime, the sentinel presents ${relic}!`;
          hero.gold += 55;
          return 'The vault yields 55 gold gears instead.';
        },
      },
      {
        id: 'salvage-gears',
        label: 'Salvage spare springs',
        detail: 'Gain 40 gold.',
        apply: (hero) => {
          hero.gold += 40;
          return 'You pocket 40 gold worth of precision brass bearings.';
        },
      },
    ],
  },
  {
    id: 'obsidian-anvil',
    title: 'Volcanic Tuning Anvil',
    icon: '🌋',
    biomes: ['volcano'],
    description: 'Heat shimmers above a magma-forged anvil where fiery tuning forks glow white-hot.',
    choices: [
      {
        id: 'forge-blood',
        label: 'Temper in the forge',
        detail: 'Lose 15 HP (min 1 HP left) to gain a random relic.',
        apply: (hero, rng, allowedRelics) => {
          const loss = Math.min(hero.hp - 1, 15);
          hero.hp = Math.max(1, hero.hp - 15);
          const relic = grantRandomRelic(hero, rng, allowedRelics);
          if (relic) return `You pull ${relic} straight from the glowing coals (-${loss} HP)!`;
          hero.gold += 70;
          return `You extract a bar of molten gold worth 70 gold (-${loss} HP).`;
        },
      },
      {
        id: 'rest-warmth',
        label: 'Warm your hands by the coals',
        detail: 'Heal 25 HP.',
        apply: (hero) => {
          const before = hero.hp;
          hero.hp = Math.min(hero.maxHp, hero.hp + 25);
          return `Steady volcanic warmth restores ${hero.hp - before} HP.`;
        },
      },
    ],
  },
  {
    id: 'starlight-astrolabe',
    title: 'Celestial Astrolabe',
    icon: '🌌',
    biomes: ['astral'],
    description: 'Spinning brass rings chart constellations across a floating treble staff.',
    choices: [
      {
        id: 'align-rings',
        label: 'Align the outer chord',
        detail: '+12 Max HP and heal 18 HP.',
        apply: (hero) => {
          hero.maxHp += 12;
          const before = hero.hp;
          hero.hp = Math.min(hero.maxHp, hero.hp + 18);
          return `Starlight aligns your heartbeat (+12 Max HP, +${hero.hp - before} HP)!`;
        },
      },
      {
        id: 'wish-star',
        label: 'Offer stardust & coin',
        detail: 'Spend 35 gold to claim a random relic.',
        canChoose: (hero) => hero.gold >= 35,
        apply: (hero, rng, allowedRelics) => {
          hero.gold -= 35;
          const relic = grantRandomRelic(hero, rng, allowedRelics);
          if (relic) return `A shooting star drops ${relic} into your palm!`;
          hero.maxHp += 15;
          hero.hp = Math.min(hero.maxHp, hero.hp + 15);
          return 'Every relic is yours already — gain +15 Max HP & heal 15 HP!';
        },
      },
      {
        id: 'collect-meteors',
        label: 'Pocket fallen star-shards',
        detail: 'Gain 45 gold.',
        apply: (hero) => {
          hero.gold += 45;
          return 'Glittering meteor fragments worth 45 gold fill your satchel.';
        },
      },
    ],
  },
];

const EVENT_BY_ID = new Map<string, DungeonEvent>(EVENTS.map((e) => [e.id, e]));

export function eventsForBiome(biomeId: BiomeId): readonly DungeonEvent[] {
  return EVENTS.filter((e) => !e.biomes || e.biomes.includes(biomeId));
}

export function eventById(id: string): DungeonEvent {
  return EVENT_BY_ID.get(id) ?? EVENTS[0];
}
