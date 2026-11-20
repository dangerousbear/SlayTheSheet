export interface LevelInfo {
  level: number;
  /** XP earned inside the current level. */
  into: number;
  /** XP needed to go from this level to the next. */
  needed: number;
  progress: number;
  title: string;
}

const TITLES: [number, string][] = [
  [1, 'Note Novice'],
  [3, 'Staff Apprentice'],
  [5, 'Clef Explorer'],
  [8, 'Ledger Walker'],
  [12, 'Key Keeper'],
  [16, 'Chord Crafter'],
  [20, 'Fluent Reader'],
  [25, 'Maestro'],
  [30, 'Virtuoso'],
  [40, 'Living Legend'],
];

export function xpToNext(level: number): number {
  return 100 + (level - 1) * 50;
}

export function levelTitle(level: number): string {
  let title = TITLES[0][1];
  for (const [minLevel, name] of TITLES) if (level >= minLevel) title = name;
  return title;
}

export function levelFromXp(xp: number): LevelInfo {
  let level = 1;
  let remaining = Math.max(0, Math.floor(xp));
  while (remaining >= xpToNext(level)) {
    remaining -= xpToNext(level);
    level++;
  }
  const needed = xpToNext(level);
  return { level, into: remaining, needed, progress: remaining / needed, title: levelTitle(level) };
}
