import { ACHIEVEMENTS, type Achievement } from './achievements';
import { touchStreak } from './daily';
import { type GameSpec, bestKeyFor, freeModeById } from './modes';
import { type LevelInfo, levelFromXp } from './progression';
import type { PersonalBest, Profile } from './profile';
import { computeStars } from './stages';
import type { SessionSummary } from './summary';

export interface RewardReport {
  xpGained: number;
  xpBreakdown: { label: string; xp: number }[];
  levelBefore: LevelInfo;
  levelAfter: LevelInfo;
  stars: number;
  previousStars: number;
  newBest: boolean;
  previousBest: PersonalBest | null;
  newAchievements: Achievement[];
  dailyFirstClear: boolean;
  streakExtended: boolean;
  streak: number;
}

type Metric = 'score' | 'time' | 'bars';

export function metricFor(spec: GameSpec): Metric {
  if (spec.kind === 'free' && spec.freeModeId) return freeModeById(spec.freeModeId).metric;
  return spec.timed ? 'time' : 'score';
}

function isBetter(metric: Metric, current: PersonalBest, previous: PersonalBest | null, completed: boolean): boolean {
  if (metric === 'time') {
    if (!completed || current.timeMs === null) return false;
    return !previous || previous.timeMs === null || current.timeMs < previous.timeMs;
  }
  if (!previous) return current.score > 0 || current.bars > 0;
  if (metric === 'bars') return current.bars > previous.bars || (current.bars === previous.bars && current.score > previous.score);
  return current.score > previous.score;
}

/** Applies a finished session to the profile (mutating it) and reports what the player earned. */
export function applySession(
  profile: Profile,
  spec: GameSpec,
  summary: SessionSummary,
  today: string,
  now: number = Date.now(),
): RewardReport {
  const levelBefore = levelFromXp(profile.xp);
  const breakdown: { label: string; xp: number }[] = [];
  const add = (label: string, xp: number) => {
    if (xp > 0) breakdown.push({ label, xp: Math.round(xp) });
  };

  add('Notes played', summary.hits * 2);
  add('Score bonus', Math.floor(summary.score / 100));
  if (summary.completed && spec.bars !== null) add('Completed', 25);

  // Stars (campaign)
  let stars = 0;
  let previousStars = 0;
  if (spec.kind === 'campaign' && spec.stageId) {
    previousStars = profile.stageStars[spec.stageId] ?? 0;
    stars = computeStars({
      completed: summary.completed,
      failed: summary.failed,
      accuracy: summary.accuracy,
      perfectShare: summary.perfectShare,
    });
    if (stars > previousStars) {
      add(`New star${stars - previousStars > 1 ? 's' : ''}`, (stars - previousStars) * 20);
      profile.stageStars[spec.stageId] = stars;
    }
    profile.stageBestScore[spec.stageId] = Math.max(profile.stageBestScore[spec.stageId] ?? 0, summary.score);
  }

  // Daily challenge: bonus once per day
  let dailyFirstClear = false;
  if (spec.kind === 'daily' && spec.dailyKey && summary.completed && !profile.dailyDone[spec.dailyKey]) {
    dailyFirstClear = true;
    profile.dailyDone[spec.dailyKey] = now;
    add('Daily challenge', 50 + summary.hits * 2);
  }

  // Personal best
  const key = bestKeyFor(spec);
  const previousBest = key ? (profile.bests[key] ?? null) : null;
  const current: PersonalBest = {
    score: summary.score,
    timeMs: summary.completed ? summary.timeMs : null,
    bars: summary.bars,
  };
  let newBest = false;
  if (key && summary.resolved > 0 && isBetter(metricFor(spec), current, previousBest, summary.completed)) {
    newBest = true;
    profile.bests[key] = current;
    if (previousBest) add('Personal best', 15);
  }

  // Streak: any meaningful session counts toward today
  let streakExtended = false;
  if (summary.resolved >= 5) streakExtended = touchStreak(profile.streak, today);

  const xpGained = breakdown.reduce((sum, b) => sum + b.xp, 0);
  profile.xp += xpGained;
  profile.totals.sessions++;
  profile.totals.notesHit += summary.hits;
  profile.totals.chordsHit += summary.chordHits;
  profile.totals.playTimeMs += summary.timeMs;
  profile.totals.perfects += summary.perfect;

  const newAchievements = ACHIEVEMENTS.filter(
    (a) => !profile.achievements[a.id] && a.check({ summary, spec, profile }),
  );
  for (const a of newAchievements) profile.achievements[a.id] = now;

  return {
    xpGained,
    xpBreakdown: breakdown,
    levelBefore,
    levelAfter: levelFromXp(profile.xp),
    stars,
    previousStars,
    newBest,
    previousBest,
    newAchievements,
    dailyFirstClear,
    streakExtended,
    streak: profile.streak.count,
  };
}
