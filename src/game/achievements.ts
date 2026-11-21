import type { GameSpec } from './modes';
import type { Profile } from './profile';
import type { SessionSummary } from './summary';
import { ALL_STAGES, totalStars } from './stages';
import { totalUpgradeRanks } from '../dungeon/meta';
import { MONSTERS } from '../dungeon/monsters';

export interface AchievementContext {
  summary: SessionSummary;
  spec: GameSpec;
  /** Profile after this session's rewards were applied. */
  profile: Profile;
}

export interface Achievement {
  id: string;
  icon: string;
  name: string;
  description: string;
  check(ctx: AchievementContext): boolean;
}

export const ACHIEVEMENTS: readonly Achievement[] = [
  {
    id: 'first-steps',
    icon: '🎵',
    name: 'First Steps',
    description: 'Finish your first session.',
    check: ({ summary }) => summary.completed,
  },
  {
    id: 'combo-25',
    icon: '🔗',
    name: 'Chain Reaction',
    description: 'Reach a 25 combo.',
    check: ({ summary }) => summary.maxCombo >= 25,
  },
  {
    id: 'combo-50',
    icon: '⛓️',
    name: 'Unbroken',
    description: 'Reach a 50 combo.',
    check: ({ summary }) => summary.maxCombo >= 50,
  },
  {
    id: 'combo-100',
    icon: '💯',
    name: 'Centurion',
    description: 'Reach a 100 combo.',
    check: ({ summary }) => summary.maxCombo >= 100,
  },
  {
    id: 'flawless',
    icon: '💎',
    name: 'Flawless',
    description: 'Finish a session of 20+ notes without a single mistake.',
    check: ({ summary }) =>
      summary.completed && summary.resolved >= 20 && summary.wrong === 0 && summary.miss === 0 && summary.accuracy === 1,
  },
  {
    id: 'flow',
    icon: '🌊',
    name: 'In the Flow',
    description: 'Unleash Flow with the sustain pedal (or space bar).',
    check: ({ summary }) => summary.flowActivations >= 1,
  },
  {
    id: 'flow-3',
    icon: '🌀',
    name: 'Flow State',
    description: 'Unleash Flow three times in one session.',
    check: ({ summary }) => summary.flowActivations >= 3,
  },
  {
    id: 'speed-reader',
    icon: '⚡',
    name: 'Speed Reader',
    description: 'Average under 0.7 s per note over 30+ notes in a waiting mode.',
    check: ({ summary }) =>
      summary.mode === 'wait' && summary.hits >= 30 && summary.avgReactionMs !== null && summary.avgReactionMs < 700,
  },
  {
    id: 'ledger-legend',
    icon: '🪜',
    name: 'Ledger Legend',
    description: 'Hit 20 notes on ledger lines in one session.',
    check: ({ summary }) => summary.ledgerHits >= 20,
  },
  {
    id: 'chord-crusher',
    icon: '🎹',
    name: 'Chord Crusher',
    description: 'Hit 20 chords in one session.',
    check: ({ summary }) => summary.chordHits >= 20,
  },
  {
    id: 'key-master',
    icon: '🗝️',
    name: 'Key Master',
    description: 'Finish a session in a key with 4 or more sharps or flats.',
    check: ({ summary }) => summary.completed && Math.abs(summary.keyFifths) >= 4,
  },
  {
    id: 'survivor',
    icon: '🛡️',
    name: 'Survivor',
    description: 'Last 16 bars in Survival.',
    check: ({ spec, summary }) => spec.freeModeId === 'survival' && summary.bars >= 16,
  },
  {
    id: 'speed-demon',
    icon: '🚀',
    name: 'Speed Demon',
    description: 'Reach 120 BPM in Survival.',
    check: ({ spec, summary }) => spec.freeModeId === 'survival' && summary.peakBpm >= 120,
  },
  {
    id: 'sprinter',
    icon: '⏱️',
    name: 'Sprinter',
    description: 'Finish a Sprint in under 45 seconds.',
    check: ({ spec, summary }) => spec.timed && summary.completed && summary.timeMs < 45_000,
  },
  {
    id: 'daily',
    icon: '📅',
    name: 'Daily Ritual',
    description: 'Complete a daily challenge.',
    check: ({ spec, summary }) => spec.kind === 'daily' && summary.completed,
  },
  {
    id: 'streak-3',
    icon: '🔥',
    name: 'On Fire',
    description: 'Play three days in a row.',
    check: ({ profile }) => profile.streak.count >= 3,
  },
  {
    id: 'streak-7',
    icon: '🌋',
    name: 'Week Warrior',
    description: 'Play seven days in a row.',
    check: ({ profile }) => profile.streak.count >= 7,
  },
  {
    id: 'stars-30',
    icon: '⭐',
    name: 'Star Collector',
    description: 'Collect 30 campaign stars.',
    check: ({ profile }) => totalStars(profile.stageStars) >= 30,
  },
  {
    id: 'perfectionist',
    icon: '🌟',
    name: 'Perfectionist',
    description: 'Earn three stars on 10 stages.',
    check: ({ profile }) => Object.values(profile.stageStars).filter((s) => s >= 3).length >= 10,
  },
  {
    id: 'grand-tour',
    icon: '🏆',
    name: 'Grand Tour',
    description: 'Clear every campaign stage.',
    check: ({ profile }) => ALL_STAGES.every((s) => (profile.stageStars[s.id] ?? 0) > 0),
  },
  {
    id: 'notes-1000',
    icon: '🎶',
    name: 'Thousand Notes',
    description: 'Hit 1,000 notes in total.',
    check: ({ profile }) => profile.totals.notesHit >= 1000,
  },
  {
    id: 'dungeon-first-blood',
    icon: '🗡️',
    name: 'First Blood',
    description: 'Slay your first monster in the Dungeon of Discord.',
    check: ({ spec, summary }) => spec.kind === 'dungeon' && summary.completed,
  },
  {
    id: 'dungeon-boss',
    icon: '🐉',
    name: 'Giant Slayer',
    description: 'Defeat a dungeon boss.',
    check: ({ profile }) => profile.dungeon.stats.bossesSlain >= 1,
  },
  {
    id: 'dungeon-victory',
    icon: '👑',
    name: 'Conqueror of Discord',
    description: 'Conquer all three floors of the Dungeon of Discord.',
    check: ({ profile }) => profile.dungeon.stats.victories >= 1,
  },
  {
    id: 'dungeon-class-unlock',
    icon: '🎭',
    name: 'Multi-Class Maestro',
    description: 'Unlock a second Hero Class in the Dungeon.',
    check: ({ profile }) => profile.dungeon.unlockedClasses.length >= 2,
  },
  {
    id: 'dungeon-talents-5',
    icon: '✨',
    name: 'Constellation Seeker',
    description: 'Invest 5 total ranks in the Dungeon Talent Tree.',
    check: ({ profile }) => totalUpgradeRanks(profile.dungeon) >= 5,
  },
  {
    id: 'dungeon-explorer',
    icon: '🗺️',
    name: 'Biome Explorer',
    description: 'Visit 4 different Dungeon Biomes.',
    check: ({ profile }) => (profile.dungeon.visitedBiomes?.length ?? 0) >= 4,
  },
  {
    id: 'dungeon-boss-hunter',
    icon: '🏆',
    name: 'Master of Cadence',
    description: 'Defeat 3 different Dungeon Bosses.',
    check: ({ profile }) =>
      MONSTERS.filter((m) => m.tier === 'boss' && (profile.dungeon.defeatedMonsters[m.id] ?? 0) > 0).length >= 3,
  },
];

export function achievementById(id: string): Achievement | undefined {
  return ACHIEVEMENTS.find((a) => a.id === id);
}
