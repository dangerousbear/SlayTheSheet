import { HERO_CLASSES, type HeroClassId, heroClassById } from '../dungeon/classes';
import {
  RELIC_UNLOCKS,
  UPGRADES,
  type UpgradeId,
  buyUpgrade,
  isUpgradeUnlocked,
  respecUpgrades,
  spentCrystals,
  syncMetaUnlocks,
  totalUpgradeRanks,
  unlockClass,
  unlockRelic,
  upgradeById,
} from '../dungeon/meta';
import {
  BIOMES,
  type BiomeId,
  MONSTERS,
  biomeById,
  biomesForAct,
  bossesForAct,
  monsterById,
} from '../dungeon/monsters';
import { BOSS_RELICS, RELICS, type RelicId, STANDARD_RELICS, relicById } from '../dungeon/relics';
import { computeResonance } from '../dungeon/resonance';
import { FLOOR_COUNT, type RunSummary, createRun, runWorld } from '../dungeon/run';
import {
  INITIAL_UNLOCKED_WORLDS,
  WORLDS,
  type WorldDef,
  type WorldId,
  cloneWorldBase,
  isWorldId,
  recommendedWorldId,
  worldById,
  worldIdForLegacyPreset,
} from '../dungeon/worlds';
import { difficultyRating } from '../music/difficulty';
import { randomSeed } from '../music/rng';
import { keyByName } from '../music/theory';
import { drawHero, drawMonster } from '../render/monsterArt';
import type { App } from './app';
import { mountNoteChoices, renderSpriteCanvas, unlockMetaAchievements } from './dungeonShared';
import { $, $$, esc } from './html';

type CampTab = 'heroes' | 'talents' | 'vault' | 'bestiary';
let campTab: CampTab = 'heroes';

export function renderSummary(app: App, summary: RunSummary, refresh: (summary?: RunSummary) => void): void {
  const world = runWorld(summary);
  app.audio.startBgm({
    key: keyByName(world.base.keys[0] ?? 'C'),
    bpm: 64,
    style: 'explore',
  });
  const heading =
    summary.outcome === 'victory'
      ? '🏆 Victory!'
      : summary.outcome === 'defeat'
        ? '💀 You have fallen…'
        : '🏃 Run abandoned';
  const subtitle =
    summary.outcome === 'victory'
      ? `You conquered World ${world.index} · ${world.name}!`
      : summary.outcome === 'defeat'
        ? `Defeated on Act ${summary.floorReached} in World ${world.index} (${world.name}).`
        : `Retreated on Act ${summary.floorReached} in World ${world.index} (${world.name}).`;
  const unlockedWorld = summary.unlockedWorldId ? worldById(summary.unlockedWorldId) : null;

  app.screen.innerHTML = `
    <div class="dungeon-summary">
      <section class="results-head${summary.outcome === 'defeat' ? ' failed' : ' dungeon-victory-head'}">
        <div class="verdict">World ${world.index} · ${esc(world.name)}</div>
        <h1>${heading}</h1>
        <p class="muted">${esc(subtitle)}</p>
        ${
          unlockedWorld
            ? `<div class="world-unlock-banner">${unlockedWorld.icon} <b>World ${unlockedWorld.index} Unlocked:</b> ${esc(unlockedWorld.name)} (${esc(unlockedWorld.concept)})</div>`
            : ''
        }
        ${
          summary.biomesVisited?.length
            ? `<div class="biome-trail">${summary.biomesVisited
                .map((id) => {
                  const b = biomeById(id);
                  return `<span class="pill">${b.icon} ${esc(b.name)}</span>`;
                })
                .join('<span class="muted">→</span>')}</div>`
            : ''
        }
        <div class="crystal-gain">+${summary.crystals} 💎 Crystals</div>
      </section>

      <section class="result-stats">
        <div class="stat"><div class="value">${summary.floorReached} / ${FLOOR_COUNT}</div><div class="label">Floor reached</div></div>
        <div class="stat"><div class="value">${summary.kills.normal}</div><div class="label">Monsters slain</div></div>
        <div class="stat"><div class="value">${summary.kills.elite}</div><div class="label">Elites defeated</div></div>
        <div class="stat"><div class="value">${summary.kills.boss}</div><div class="label">Bosses vanquished</div></div>
      </section>

      <section class="card">
        <h3>Relics collected (${summary.relics.length})</h3>
        ${
          summary.relics.length
            ? `<div class="relic-grid">${summary.relics
                .map((id) => {
                  const r = relicById(id);
                  return `<div class="relic-chip"><span class="icon">${r.icon}</span><div><b>${esc(r.name)}</b><small>${esc(r.description)}</small></div></div>`;
                })
                .join('')}</div>`
            : '<p class="muted">No relics collected on this run.</p>'
        }
      </section>

      <div class="result-actions">
        <button class="btn big note-btn" data-home>
          <span>☰ Home</span>
          <canvas class="mini-staff" width="96" height="64" data-mini-staff="home"></canvas>
        </button>
        <button class="btn primary big note-btn" data-camp>
          <span>🏕️ Back to camp</span>
          <canvas class="mini-staff" width="96" height="64" data-mini-staff="camp"></canvas>
        </button>
      </div>
      <div class="midi-feedback muted" data-midi-feedback style="text-align:center">Play the matching note (or pedal for Camp)</div>
    </div>`;

  const goHome = () => app.show('home');
  const goCamp = () => refresh();
  $(app.screen, '[data-home]').addEventListener('click', goHome);
  $(app.screen, '[data-camp]').addEventListener('click', goCamp);

  mountNoteChoices(
    app,
    app.screen,
    world.base,
    [
      { key: 'home', onSelect: goHome },
      { key: 'camp', onSelect: goCamp },
    ],
    { onPedal: goCamp },
  );
}

function renderTalentNode(meta: App['profile']['dungeon'], id: UpgradeId): string {
  const u = upgradeById(id);
  const rank = meta.upgrades[id] ?? 0;
  const unlocked = isUpgradeUnlocked(meta, id);
  const maxed = rank >= u.maxLevel;
  const cost = maxed ? 0 : u.cost(rank);
  const pips = Array.from({ length: u.maxLevel }, (_, i) => `<i class="${i < rank ? 'on' : ''}"></i>`).join('');

  let reqLabel = '';
  if (!unlocked) {
    if (u.requires) reqLabel = `Requires ${upgradeById(u.requires).name}`;
    else if (u.requiresAny) reqLabel = `Requires ${u.requiresAny.map((r) => upgradeById(r).name).join(' or ')}`;
  }

  return `
    <div class="card talent-node${!unlocked ? ' locked' : rank > 0 ? ' active' : ''}${maxed ? ' maxed' : ''}">
      <div class="upgrade-head">
        <span class="icon">${u.icon}</span>
        <div>
          <div class="name">${esc(u.name)}</div>
          <div class="pips">${pips}</div>
        </div>
      </div>
      <p class="muted">${esc(u.description)}</p>
      ${reqLabel ? `<div class="talent-req">🔒 ${esc(reqLabel)}</div>` : ''}
      <button class="btn${unlocked && !maxed && meta.crystals >= cost ? ' primary' : ''}" data-upgrade="${u.id}" ${!unlocked || maxed || meta.crystals < cost ? 'disabled' : ''}>
        ${!unlocked ? 'Locked' : maxed ? 'MAXED' : `Upgrade · 💎 ${cost}`}
      </button>
    </div>`;
}

function renderCampTabContent(app: App, resonance: ReturnType<typeof computeResonance>): string {
  const meta = app.profile.dungeon;

  if (campTab === 'heroes') {
    return `
      <section class="hero-class-grid">
        ${HERO_CLASSES.map((cls) => {
          const unlocked = meta.unlockedClasses.includes(cls.id);
          const selected = meta.selectedClassId === cls.id;
          const startHp = cls.baseHp + 10 * (meta.upgrades.vitality ?? 0) + resonance.hpBonus;
          const startRelic = cls.startRelic ? relicById(cls.startRelic) : null;
          return `
            <div class="card class-card${selected ? ' selected' : ''}${!unlocked ? ' locked' : ''}">
              <div class="class-top">
                <canvas class="class-portrait" width="80" height="80" data-class-canvas="${cls.id}"></canvas>
                <div>
                  <div class="class-name">${cls.icon} ${esc(cls.name)}</div>
                  <div class="muted" style="font-size:12px">${esc(cls.title)}</div>
                  <div class="class-stats-row">
                    <span class="pill">❤️ ${startHp} HP</span>
                    ${cls.startPotions ? `<span class="pill">🧪 +${cls.startPotions}</span>` : ''}
                    ${cls.startGold ? `<span class="pill">🪙 +${cls.startGold}</span>` : ''}
                    ${startRelic ? `<span class="pill" title="${esc(startRelic.description)}">${startRelic.icon} ${esc(startRelic.name)}</span>` : ''}
                  </div>
                </div>
              </div>
              <div class="class-passive">
                <b>${esc(cls.passiveName)}</b>
                <span>${esc(cls.passiveDesc)}</span>
              </div>
              <div class="class-foot">
                ${
                  selected
                    ? '<span class="pill selected-pill">✔ Selected Hero</span>'
                    : unlocked
                      ? `<button class="btn primary" data-select-class="${cls.id}">Select Hero</button>`
                      : `<div class="muted" style="font-size:12px">🔓 ${esc(cls.milestoneText)}</div>
                         <button class="btn${meta.crystals >= cls.unlockCrystals ? ' primary' : ''}" data-unlock-class="${cls.id}" ${meta.crystals < cls.unlockCrystals ? 'disabled' : ''}>
                           Unlock · 💎 ${cls.unlockCrystals}
                         </button>`
                }
              </div>
            </div>`;
        }).join('')}
      </section>`;
  }

  if (campTab === 'talents') {
    const spent = spentCrystals(meta);
    const totalRanks = totalUpgradeRanks(meta);
    const maxRanks = UPGRADES.reduce((s, u) => s + u.maxLevel, 0);
    return `
      <div class="talent-toolbar">
        <div class="muted">Invested: <b>${totalRanks} / ${maxRanks}</b> ranks · Unlock child talents by investing 1 rank in their parent.</div>
        <button class="btn" data-respec ${spent <= 0 ? 'disabled' : ''}>↻ Respec All (Refund 💎 ${spent})</button>
      </div>
      <div class="talent-tree">
        <div class="talent-root">
          ${renderTalentNode(meta, 'vitality')}
        </div>
        <div class="talent-branches">
          <div class="talent-branch">
            <div class="branch-head">⏳ Tempo &amp; Defense</div>
            ${renderTalentNode(meta, 'patience')}
            ${renderTalentNode(meta, 'aegis')}
            ${renderTalentNode(meta, 'sanctuary')}
          </div>
          <div class="talent-branch">
            <div class="branch-head">⚔️ Power &amp; Fury</div>
            ${renderTalentNode(meta, 'strength')}
            ${renderTalentNode(meta, 'keenEye')}
            ${renderTalentNode(meta, 'overture')}
          </div>
          <div class="talent-branch">
            <div class="branch-head">🪙 Fortune &amp; Exploration</div>
            ${renderTalentNode(meta, 'fortune')}
            <div class="talent-pair">
              ${renderTalentNode(meta, 'supplies')}
              ${renderTalentNode(meta, 'haggler')}
            </div>
            ${renderTalentNode(meta, 'heirloom')}
          </div>
        </div>
      </div>`;
  }

  if (campTab === 'vault') {
    const discoveredStd = STANDARD_RELICS.filter((r) => meta.discoveredRelics.includes(r.id)).length;
    const discoveredBoss = BOSS_RELICS.filter((id) => meta.discoveredRelics.includes(id)).length;
    return `
      <div class="talent-toolbar">
        <div class="muted">Standard Pool: <b>${meta.unlockedRelics.length} / ${STANDARD_RELICS.length}</b> · Discovered: <b>${discoveredStd} / ${STANDARD_RELICS.length}</b> · Boss Relics: <b>${discoveredBoss} / ${BOSS_RELICS.length}</b></div>
      </div>
      <section class="vault-grid">
        ${STANDARD_RELICS.map((r) => {
          const unlocked = meta.unlockedRelics.includes(r.id);
          const discovered = meta.discoveredRelics.includes(r.id);
          const rule = RELIC_UNLOCKS[r.id];
          return `
            <div class="card vault-card${!unlocked ? ' locked' : ''}">
              <div class="vault-top">
                <span class="icon">${r.icon}</span>
                <div>
                  <div class="name">${esc(r.name)} <span class="rarity ${r.rarity}">${r.rarity}</span></div>
                  <div class="muted" style="font-size:12px">
                    ${unlocked ? (discovered ? '✔ Found in runs' : 'Unlocked · Ready to drop') : `🔒 Milestone: ${esc(rule?.milestoneText ?? '')}`}
                  </div>
                </div>
              </div>
              <p class="muted" style="margin:0;font-size:13px">${esc(r.description)}</p>
              ${
                !unlocked && rule
                  ? `<button class="btn${meta.crystals >= rule.crystals ? ' primary' : ''}" data-unlock-relic="${r.id}" ${meta.crystals < rule.crystals ? 'disabled' : ''}>
                       Unlock · 💎 ${rule.crystals}
                     </button>`
                  : ''
              }
            </div>`;
        }).join('')}
      </section>
      <div class="section-label" style="margin:22px 0 8px">👑 Boss Relics (${discoveredBoss} / ${BOSS_RELICS.length} discovered)</div>
      <p class="muted" style="font-size:13px;margin:0 0 12px">Dropped exclusively in golden Boss Chests after vanquishing Act Bosses.</p>
      <section class="vault-grid">
        ${BOSS_RELICS.map((id) => {
          const r = relicById(id);
          const discovered = meta.discoveredRelics.includes(id);
          return `
            <div class="card vault-card boss-relic-card${!discovered ? ' locked' : ''}">
              <div class="vault-top">
                <span class="icon">${r.icon}</span>
                <div>
                  <div class="name">${esc(r.name)} <span class="rarity boss">boss</span></div>
                  <div class="muted" style="font-size:12px">${discovered ? '✔ Claimed in Boss Chest' : '🔒 Defeat Act Bosses to discover'}</div>
                </div>
              </div>
              <p class="muted" style="margin:0;font-size:13px">${esc(r.description)}</p>
            </div>`;
        }).join('')}
      </section>`;
  }

  // Bestiary
  const defeatedCount = MONSTERS.filter((m) => (meta.defeatedMonsters[m.id] ?? 0) > 0).length;
  const visitedBiomes = meta.visitedBiomes?.length ?? 0;
  const renderBestiaryCard = (m: (typeof MONSTERS)[number]) => {
    const slain = meta.defeatedMonsters[m.id] ?? 0;
    const known = slain > 0;
    return `
      <div class="card bestiary-card${known ? '' : ' unknown'}">
        <canvas class="bestiary-sprite" width="80" height="80" data-monster-canvas="${m.id}"></canvas>
        <div class="bestiary-info">
          <div class="name">${known ? esc(m.name) : '???'} <span class="tier-tag ${m.tier}">${m.tier}</span></div>
          ${
            known
              ? `<div class="muted" style="font-size:12px">❤️ ${m.hp} HP · ⚔️ ${m.damage} DMG${m.traits.length ? ` · ${m.traits.join(', ')}` : ''}</div>
                 ${m.music ? `<div class="bestiary-music">🎼 ${esc(m.music.styleLabel)}</div>` : ''}
                 ${m.archetype ? `<div class="bestiary-archetype">${esc(m.archetype)}</div>` : ''}
                 <div class="bestiary-taunt">"${esc(m.taunt)}"</div>
                 <div class="slain-count">Slain ${slain}×</div>`
              : `<div class="muted" style="font-size:12px">Defeat this ${m.tier === 'boss' ? 'Act Boss' : 'monster'} in the dungeon to record its entry.</div>`
          }
        </div>
      </div>`;
  };

  return `
    <div class="talent-toolbar">
      <div class="muted">Monsters recorded: <b>${defeatedCount} / ${MONSTERS.length}</b> · Biomes explored: <b>${visitedBiomes} / ${BIOMES.length}</b></div>
    </div>
    ${[0, 1, 2]
      .map((act) => {
        const actBiomes = biomesForAct(act);
        const actBosses = bossesForAct(act);
        return `
          <div class="bestiary-act">
            <h3 class="bestiary-act-head">Act ${act + 1} Biomes &amp; Bosses</h3>
            ${actBiomes
              .map((biome) => {
                const biomeIds = new Set([...biome.normals, ...biome.elites]);
                const biomeMonsters = MONSTERS.filter((m) => biomeIds.has(m.id));
                const seen = (meta.visitedBiomes ?? []).includes(biome.id);
                return `
                  <div class="bestiary-floor">
                    <div class="section-label">
                      ${biome.icon} ${esc(biome.name)}
                      <span class="biome-aura-inline">· ${biome.aura.icon} ${esc(biome.aura.name)}: ${esc(biome.aura.summary)}</span>
                      ${seen ? ' <span class="pill" style="font-size:10px;padding:2px 7px;margin-left:6px">Visited</span>' : ''}
                    </div>
                    <div class="bestiary-grid">${biomeMonsters.map(renderBestiaryCard).join('')}</div>
                  </div>`;
              })
              .join('')}
            <div class="bestiary-floor">
              <div class="section-label">👑 Act ${act + 1} Boss Pool</div>
              <div class="bestiary-grid">${actBosses.map(renderBestiaryCard).join('')}</div>
            </div>
          </div>`;
      })
      .join('')}`;
}

function worldBandPills(w: WorldDef): string {
  const keys =
    w.base.keys.length === 1
      ? 'C Major'
      : w.base.keys.length <= 3
        ? w.base.keys.join(' / ')
        : `Up to ${Math.max(...w.base.keys.map((k) => Math.abs(keyByName(k).fifths)))}♯/♭`;
  const rhythm = ['Quarters', '+ Halves', '+ Eighths', '+ Dotted'][w.base.rhythm];
  const harmony = w.base.maxChordSize >= 3 ? 'Triads' : w.base.maxChordSize >= 2 ? '2-note chords' : 'Single notes';
  const hands = w.base.handsTogether > 0 ? `${Math.round(w.base.handsTogether * 100)}% hands together` : 'One hand';
  const pills = [
    `🎼 ${keys}`,
    `♩ ${w.base.bpm}–${w.base.bpm + w.ramp.bpm} BPM`,
    `🎵 ${rhythm}`,
    `🎹 ${harmony}`,
    `🙌 ${hands}`,
    `Lv ${difficultyRating(w.base)}`,
  ];
  return `<div class="world-band-pills">${pills.map((p) => `<span class="band-pill">${esc(p)}</span>`).join('')}</div>`;
}

export function renderCamp(app: App, refresh: (summary?: RunSummary) => void): void {
  const meta = app.profile.dungeon;
  const stats = meta.stats;
  const resonance = computeResonance(app.profile);
  const unlockedNow = syncMetaUnlocks(meta, resonance);
  if (unlockedNow.classes.length > 0 || unlockedNow.relics.length > 0) {
    for (const cid of unlockedNow.classes) {
      const cls = heroClassById(cid);
      app.toast(cls.icon, `Class Unlocked: ${cls.name}`, cls.passiveName);
    }
    for (const rid of unlockedNow.relics) {
      const r = relicById(rid);
      app.toast(r.icon, `Relic Unlocked: ${r.name}`, r.description);
    }
    unlockMetaAchievements(app);
    app.save();
  }

  const unlockedSet = new Set<WorldId>(meta.unlockedWorlds?.length ? meta.unlockedWorlds : INITIAL_UNLOCKED_WORLDS);
  let selectedId: WorldId = meta.selectedWorldId && isWorldId(meta.selectedWorldId)
    ? meta.selectedWorldId
    : worldIdForLegacyPreset(meta.presetId);
  if (!unlockedSet.has(selectedId)) selectedId = 'w1';
  meta.selectedWorldId = selectedId;

  const selectedWorld = worldById(selectedId);
  const clearedWorlds = meta.clearedWorlds ?? {};
  const recommendedId = recommendedWorldId([...unlockedSet], clearedWorlds, app.profile.noteStats);

  app.audio.startBgm({
    key: keyByName(selectedWorld.base.keys[0] ?? 'C'),
    bpm: 64,
    style: 'explore',
  });
  const activeClass = heroClassById(meta.selectedClassId);
  const startHp = activeClass.baseHp + 10 * (meta.upgrades.vitality ?? 0) + resonance.hpBonus;
  const totalRanks = totalUpgradeRanks(meta);
  const maxRanks = UPGRADES.reduce((s, u) => s + u.maxLevel, 0);
  const defeatedCount = MONSTERS.filter((m) => (meta.defeatedMonsters[m.id] ?? 0) > 0).length;
  const act0Biomes = biomesForAct(0);
  const selectedStart = meta.startBiomeId ?? 'random';
  const vaultKnown =
    meta.unlockedRelics.length + BOSS_RELICS.filter((id) => meta.discoveredRelics.includes(id)).length;

  app.screen.innerHTML = `
    <div class="screen-title">
      <button class="back" data-back>← Back</button>
      <h1>🗡️ Dungeon of Discord</h1>
      <div class="camp-pills">
        <span class="pill resonance-pill" title="Earned across Slay the Sheet: mastered notes boost damage, Pianist Level boosts HP, Campaign stars boost Crystal rewards">
          ✨ +${resonance.damageBonusPct}% DMG · +${resonance.hpBonus} HP · +${resonance.crystalBonusPct}% 💎
        </span>
        <span class="pill crystal-pill">💎 ${meta.crystals} Crystals</span>
      </div>
    </div>

    <section class="card world-select-card">
      <div class="world-select-head">
        <div>
          <div class="section-label" style="margin:0 0 2px">Select World · Reading Difficulty Layer</div>
          <p class="muted" style="font-size:13px;margin:0">Each World sets the sheet-music level across your run. Acts escalate combat pressure; Worlds match your reading skill.</p>
        </div>
        <span class="pill">World ${selectedWorld.index} / ${WORLDS.length} · ×${selectedWorld.crystalMult} 💎</span>
      </div>
      <div class="world-grid">
        ${WORLDS.map((w) => {
          const unlocked = unlockedSet.has(w.id);
          const selected = w.id === selectedWorld.id;
          const clears = clearedWorlds[w.id] ?? 0;
          const isRec = w.id === recommendedId;
          return `<button class="world-card${selected ? ' selected' : ''}${unlocked ? '' : ' locked'}" data-world="${w.id}" ${unlocked ? '' : 'disabled'} title="${esc(w.blurb)}">
            <div class="world-card-top">
              <span class="world-num">W${w.index}</span>
              <span class="world-icon">${w.icon}</span>
              <span class="world-mult">×${w.crystalMult} 💎</span>
            </div>
            <div class="world-card-name">${esc(w.name)}</div>
            <div class="world-card-concept">${esc(w.concept)}</div>
            <div class="world-card-meta">
              ${
                !unlocked
                  ? `<span class="world-lock-badge">🔒 Beat W${w.index - 1}</span>`
                  : clears > 0
                    ? `<span class="world-clear-badge">🏆 ×${clears}</span>`
                    : isRec
                      ? '<span class="world-rec-badge">✨ Recommended</span>'
                      : '<span class="world-open-badge">Ready</span>'
              }
            </div>
          </button>`;
        }).join('')}
      </div>
      <div class="world-band-summary">
        <div class="world-band-blurb"><b>${selectedWorld.icon} World ${selectedWorld.index} — ${esc(selectedWorld.name)}:</b> ${esc(selectedWorld.blurb)}</div>
        ${worldBandPills(selectedWorld)}
      </div>
    </section>

    <section class="card dungeon-camp-hero">
      <div class="camp-hero-left">
        <canvas class="class-portrait" width="88" height="88" data-hero-portrait></canvas>
        <div>
          <div class="camp-class-kicker">${activeClass.icon} Active Hero · ❤️ ${startHp} HP</div>
          <h2>${esc(activeClass.name)}</h2>
          <p class="muted" style="font-size:14px">${esc(activeClass.passiveName)}: ${esc(activeClass.passiveDesc)}</p>
          <div class="resonance-summary">
            <b>Sight-Reading Resonance:</b> ${resonance.masteredNotes} mastered notes (+${resonance.damageBonusPct}% DMG) · Lv ${resonance.level} (+${resonance.hpBonus} HP) · ${resonance.campaignStars}★ (+${resonance.crystalBonusPct}% Crystals)
          </div>
        </div>
      </div>
      <div class="camp-controls">
        <div class="section-label" style="margin:0 0 6px">Act I Starting Biome</div>
        <div class="chips biome-chips">
          <button class="chip${selectedStart === 'random' ? ' selected' : ''}" data-start-biome="random" title="Roll either Catacombs or Sunken Conservatory">🎲 Random</button>
          ${act0Biomes
            .map(
              (b) =>
                `<button class="chip${selectedStart === b.id ? ' selected' : ''}" data-start-biome="${b.id}" title="${esc(b.aura.summary)}">${b.icon} ${esc(b.name)}</button>`,
            )
            .join('')}
        </div>
        <div class="muted" style="font-size:12px;margin-top:6px">
          ${(() => {
            const sb = selectedStart === 'random' ? undefined : act0Biomes.find((b) => b.id === selectedStart);
            return sb
              ? `${sb.aura.icon} <b>${esc(sb.aura.name)}:</b> ${esc(sb.aura.summary)}`
              : 'Randomly rolls Catacombs of Cacophony or Sunken Conservatory.';
          })()}
        </div>
        <button class="btn primary big note-btn" data-descend style="margin-top:14px;width:100%">
          <span>⚔️ Descend · W${selectedWorld.index} ${esc(selectedWorld.name)}</span>
          <canvas class="mini-staff" width="96" height="64" data-mini-staff="descend"></canvas>
        </button>
        <div class="midi-feedback muted" data-midi-feedback style="margin-top:6px">Play the note or press the sustain pedal to descend</div>
      </div>
    </section>

    <section class="stats-top dungeon-records">
      <div class="stat"><div class="value">${stats.runs}</div><div class="label">Runs</div></div>
      <div class="stat"><div class="value">${stats.victories}</div><div class="label">Victories</div></div>
      <div class="stat"><div class="value">${stats.bestFloor ? `Floor ${stats.bestFloor}` : '—'}</div><div class="label">Best floor</div></div>
      <div class="stat"><div class="value">${stats.monstersSlain}</div><div class="label">Monsters slain</div></div>
    </section>

    <nav class="camp-tabs">
      <button class="camp-tab${campTab === 'heroes' ? ' active' : ''}" data-tab="heroes">🛡️ Heroes (${meta.unlockedClasses.length}/${HERO_CLASSES.length})</button>
      <button class="camp-tab${campTab === 'talents' ? ' active' : ''}" data-tab="talents">✨ Talents (${totalRanks}/${maxRanks})</button>
      <button class="camp-tab${campTab === 'vault' ? ' active' : ''}" data-tab="vault">📦 Relic Vault (${vaultKnown}/${RELICS.length})</button>
      <button class="camp-tab${campTab === 'bestiary' ? ' active' : ''}" data-tab="bestiary">📖 Bestiary (${defeatedCount}/${MONSTERS.length})</button>
    </nav>

    <div class="camp-tab-body">
      ${renderCampTabContent(app, resonance)}
    </div>

    <details class="card howto" style="margin-top:18px">
      <summary>How Dungeon of Discord works</summary>
      <div class="howto-grid">
        <div><b>🎹 Play to navigate.</b> Every path, campfire choice, relic, and merchant item displays a sight-reading note on a mini-staff. Play that note on your MIDI keyboard (or computer keys) to select it!</div>
        <div><b>⚔️ Note-powered combat.</b> Each correct note strikes the monster. Chords, accidentals, and ledger-line notes score <b>Critical Hits</b> (×1.5)! Wrong notes enrage the monster; pedal unleashes <b>Fury</b> (×2 damage).</div>
        <div><b>✨ Metaprogression &amp; Resonance.</b> Unlock Hero Classes, invest in the Constellation Talent Tree (free Respec anytime!), grow your Relic Vault, and gain permanent Resonance from note mastery, Pianist Level, and Campaign stars.</div>
      </div>
    </details>`;

  // Draw active portrait & tab canvases
  const portraitCanvas = app.screen.querySelector<HTMLCanvasElement>('[data-hero-portrait]');
  if (portraitCanvas) {
    renderSpriteCanvas(portraitCanvas, (ctx, w, h) => {
      drawHero(ctx, w * 0.46, h * 0.88, Math.min(w, h) * 0.62, {
        t: 0,
        lunge: 0,
        hurt: 0,
        fury: false,
        palette: activeClass.palette,
      });
    });
  }
  for (const canvas of app.screen.querySelectorAll<HTMLCanvasElement>('[data-class-canvas]')) {
    const cls = heroClassById(canvas.dataset.classCanvas as HeroClassId);
    renderSpriteCanvas(canvas, (ctx, w, h) => {
      drawHero(ctx, w * 0.46, h * 0.88, Math.min(w, h) * 0.62, {
        t: 0,
        lunge: 0,
        hurt: 0,
        fury: false,
        palette: cls.palette,
      });
    });
  }
  for (const canvas of app.screen.querySelectorAll<HTMLCanvasElement>('[data-monster-canvas]')) {
    const m = monsterById(canvas.dataset.monsterCanvas!);
    renderSpriteCanvas(canvas, (ctx, w, h) => {
      drawMonster(ctx, m.art, m.palette, w * 0.5, h * 0.84, Math.min(w, h) * 0.62, {
        t: 0,
        windup: 0,
        hurt: 0,
        dying: 0,
        crown: m.crown,
      });
    });
  }

  const descend = () => {
    const baseSettings = cloneWorldBase(selectedWorld);
    baseSettings.keyboardRange = app.effectiveKeyboardRange();
    meta.activeRun = createRun(
      randomSeed(),
      selectedWorld.id,
      baseSettings,
      meta,
      Date.now(),
      computeResonance(app.profile),
    );
    unlockMetaAchievements(app);
    app.save();
    refresh();
  };

  $(app.screen, '[data-back]').addEventListener('click', () => app.show('home'));
  for (const btn of $$(app.screen, '[data-world]')) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.world as WorldId;
      if (!unlockedSet.has(id)) return;
      meta.selectedWorldId = id;
      meta.presetId = id;
      app.save();
      refresh();
    });
  }
  for (const btn of $$(app.screen, '[data-start-biome]')) {
    btn.addEventListener('click', () => {
      meta.startBiomeId = btn.dataset.startBiome as BiomeId | 'random';
      app.save();
      refresh();
    });
  }
  $(app.screen, '[data-descend]').addEventListener('click', descend);

  for (const btn of $$(app.screen, '[data-tab]')) {
    btn.addEventListener('click', () => {
      campTab = btn.dataset.tab as CampTab;
      refresh();
    });
  }

  for (const btn of $$(app.screen, '[data-select-class]')) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.selectClass as HeroClassId;
      if (meta.unlockedClasses.includes(id)) {
        meta.selectedClassId = id;
        app.audio.star(1);
        app.save();
        refresh();
      }
    });
  }
  for (const btn of $$(app.screen, '[data-unlock-class]')) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.unlockClass as HeroClassId;
      if (unlockClass(meta, id)) {
        meta.selectedClassId = id;
        app.audio.levelUp();
        unlockMetaAchievements(app);
        app.save();
        refresh();
      }
    });
  }
  for (const btn of $$(app.screen, '[data-upgrade]')) {
    btn.addEventListener('click', () => {
      if (buyUpgrade(meta, btn.dataset.upgrade as UpgradeId)) {
        app.audio.star(1);
        unlockMetaAchievements(app);
        app.save();
        refresh();
      }
    });
  }
  app.screen.querySelector('[data-respec]')?.addEventListener('click', () => {
    const refunded = respecUpgrades(meta);
    if (refunded > 0) {
      app.audio.heal();
      app.toast('↻', 'Talents Reset', `Refunded ${refunded} 💎 Crystals`);
      app.save();
      refresh();
    }
  });
  for (const btn of $$(app.screen, '[data-unlock-relic]')) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.unlockRelic as RelicId;
      if (unlockRelic(meta, id)) {
        app.audio.star(2);
        app.save();
        refresh();
      }
    });
  }

  mountNoteChoices(app, app.screen, selectedWorld.base, [{ key: 'descend', onSelect: descend }], {
    onPedal: descend,
  });
}
