import { noteMastery } from '../game/mastery';
import type { Profile } from '../game/profile';
import { levelFromXp } from '../game/progression';
import { totalStars } from '../game/stages';

export interface ResonanceInfo {
  readonly masteredNotes: number;
  readonly level: number;
  readonly campaignStars: number;
  readonly damageBonusPct: number;
  readonly hpBonus: number;
  readonly crystalBonusPct: number;
}

export const ZERO_RESONANCE: ResonanceInfo = {
  masteredNotes: 0,
  level: 1,
  campaignStars: 0,
  damageBonusPct: 0,
  hpBonus: 0,
  crystalBonusPct: 0,
};

/** Computes cross-app sight-reading Resonance bonuses from overall profile mastery, XP level, and campaign stars. */
export function computeResonance(profile: Profile): ResonanceInfo {
  const masteredNotes = Object.values(profile.noteStats).filter((s) => noteMastery(s) >= 0.8).length;
  const level = levelFromXp(profile.xp).level;
  const campaignStars = totalStars(profile.stageStars);

  return {
    masteredNotes,
    level,
    campaignStars,
    damageBonusPct: Math.min(40, masteredNotes * 2),
    hpBonus: Math.min(40, Math.max(0, level - 1) * 2),
    crystalBonusPct: Math.min(50, campaignStars),
  };
}
