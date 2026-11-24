import { HERO_CLASSES, type HeroClassId, heroClassById } from '../dungeon/classes';
import { eventById } from '../dungeon/events';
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
import { MAX_ITEMS, itemById } from '../dungeon/items';
import { BOSS_RELICS, RELICS, type RelicId, STANDARD_RELICS, relicById } from '../dungeon/relics';
import { computeResonance } from '../dungeon/resonance';
import {
  FLOOR_COUNT,
  MAX_POTIONS,
  POTION_HEAL,
  type MapNode,
  type NodeType,
  type RunState,
  type RunSummary,
  availableNodes,
  buyFightItem,
  buyPotion,
  buyRelic,
  claimReward,
  closeEvent,
  combatOptionsFor,
  createRun,
  describeFightMusic,
  endRun,
  fightDifficulty,
  itemShopPrice,
  leaveShop,
  monsterFightDifficulty,
  monsterHpScale,
  nodeById,
  openEvent,
  openShop,
  potionShopPrice,
  reachableFrom,
  relicShopPrice,
  resolveEvent,
  rest,
  runBiome,
  runBoss,
  runWorld,
  shopDiscountFor,
  useFightItem,
  usePotion,
  visitTreasure,
} from '../dungeon/run';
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
import { achievementById } from '../game/achievements';
import { noteWeakness } from '../game/mastery';
import type { GameSpec } from '../game/modes';
import type { SessionSummary } from '../game/summary';
import { type DifficultySettings, difficultyRating } from '../music/difficulty';
import { type NoteChoice, NoteChoiceController, type NotePrompt, pickPromptNotes } from '../music/notePrompt';
import { createRng, randomSeed } from '../music/rng';
import { type KeySignature, keyByName, midiLabel } from '../music/theory';
import { type SharedStaffNote, hydrateMiniStaves, renderSharedMapStaff } from '../render/miniStaff';
import { drawHero, drawMonster } from '../render/monsterArt';
import type { App } from './app';
import { $, $$, esc } from './html';

const NODE_ICON: Record<NodeType, string> = {
  fight: '⚔️',
  elite: '💀',
  event: '❓',
  treasure: '💰',
  rest: '🔥',
  shop: '🛒',
  boss: '🐉',
};

const NODE_LABEL: Record<NodeType, string> = {
  fight: 'Battle',
  elite: 'Elite Battle',
  treasure: 'Treasure',
  event: 'Mystery',
  rest: 'Campfire',
  shop: 'Merchant Shop',
  boss: 'Floor Boss',
};

const LEGEND_TYPES: readonly NodeType[] = ['fight', 'elite', 'event', 'treasure', 'rest', 'shop', 'boss'];

type CampTab = 'heroes' | 'talents' | 'vault' | 'bestiary';
let campTab: CampTab = 'heroes';

let activePromptCleanup: (() => void) | null = null;
let registeredApp: App | null = null;

function clearPromptCleanup(): void {
  activePromptCleanup?.();
  activePromptCleanup = null;
}

function setDungeonCleanup(app: App, fn: () => void): void {
  clearPromptCleanup();
  activePromptCleanup = fn;
  if (registeredApp !== app) {
    registeredApp = app;
    app.onLeave(() => {
      clearPromptCleanup();
      registeredApp = null;
    });
  }
}

function renderSpriteCanvas(
  canvas: HTMLCanvasElement,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.clientWidth || Number(canvas.getAttribute('width')) || 80;
  const h = canvas.clientHeight || Number(canvas.getAttribute('height')) || 80;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  draw(ctx, w, h);
}

interface PromptEntry {
  key: string;
  onSelect: () => void;
}

function mountNoteChoices(
  app: App,
  root: ParentNode,
  difficulty: DifficultySettings,
  entries: PromptEntry[],
  opts: {
    onPedal?: () => void;
    graceMs?: number;
    defaultHint?: string;
    key?: KeySignature;
    seed?: number;
    onRenderPrompts?: (prompts: Map<string, NotePrompt>, showLabel: boolean) => void;
  } = {},
): void {
  if (entries.length === 0) {
    setDungeonCleanup(app, () => {});
    return;
  }

  const rng = createRng(opts.seed ?? randomSeed());
  const key = opts.key ?? keyByName(rng.pick(difficulty.keys.length ? difficulty.keys : ['C']));
  app.audio.startBgm({ key, bpm: 64, style: 'explore' });

  const prompts = pickPromptNotes(difficulty, entries.length, rng, {
    acceptAnyOctave: true,
    weakness: (midi) => noteWeakness(app.profile.noteStats, midi),
    key,
    accidentalChance: Math.max(difficulty.accidentalChance, 0.25),
  });
  const promptMap = new Map<string, NotePrompt>();
  const choices: NoteChoice[] = entries.map((entry, idx) => {
    const prompt = prompts[idx];
    promptMap.set(entry.key, prompt);
    return { id: entry.key, prompt, onSelect: entry.onSelect };
  });

  let revealedLabels = app.profile.settings.noteNames === 'always';
  hydrateMiniStaves(root, promptMap, { showLabel: revealedLabels });
  opts.onRenderPrompts?.(promptMap, revealedLabels);
  app.setKeyboardActive(true);

  const feedback = root.querySelector<HTMLElement>('[data-midi-feedback]');
  if (feedback && opts.defaultHint) feedback.textContent = opts.defaultHint;

  const controller = new NoteChoiceController(app.hub, choices, {
    acceptAnyOctave: true,
    graceMs: opts.graceMs ?? 350,
    onPedal: opts.onPedal,
    onMatch: () => {
      app.audio.hit('perfect', 1);
    },
    onWrong: (midi) => {
      app.audio.wrong();
      if (app.profile.settings.noteNames === 'mistakes' && !revealedLabels) {
        revealedLabels = true;
        hydrateMiniStaves(root, promptMap, { showLabel: true });
        opts.onRenderPrompts?.(promptMap, true);
      }
      if (feedback) {
        feedback.textContent = `Played ${midiLabel(midi)} — play one of the shown notes`;
        feedback.classList.remove('wrong');
        void feedback.offsetWidth;
        feedback.classList.add('wrong');
      }
    },
  });

  setDungeonCleanup(app, () => {
    controller.destroy();
    app.setKeyboardActive(false);
  });
}

export function renderDungeon(app: App, summary?: RunSummary): void {
  clearPromptCleanup();
  if (summary) {
    renderSummary(app, summary);
    return;
  }
  const run = app.profile.dungeon.activeRun;
  if (!run) {
    renderCamp(app);
    return;
  }
  renderActiveRun(app, run);
}

function renderSummary(app: App, summary: RunSummary): void {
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
  const goCamp = () => renderDungeon(app);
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

function renderCamp(app: App): void {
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
    renderDungeon(app);
  };

  $(app.screen, '[data-back]').addEventListener('click', () => app.show('home'));
  for (const btn of $$(app.screen, '[data-world]')) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.world as WorldId;
      if (!unlockedSet.has(id)) return;
      meta.selectedWorldId = id;
      meta.presetId = id;
      app.save();
      renderDungeon(app);
    });
  }
  for (const btn of $$(app.screen, '[data-start-biome]')) {
    btn.addEventListener('click', () => {
      meta.startBiomeId = btn.dataset.startBiome as BiomeId | 'random';
      app.save();
      renderDungeon(app);
    });
  }
  $(app.screen, '[data-descend]').addEventListener('click', descend);

  for (const btn of $$(app.screen, '[data-tab]')) {
    btn.addEventListener('click', () => {
      campTab = btn.dataset.tab as CampTab;
      renderDungeon(app);
    });
  }

  for (const btn of $$(app.screen, '[data-select-class]')) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.selectClass as HeroClassId;
      if (meta.unlockedClasses.includes(id)) {
        meta.selectedClassId = id;
        app.audio.star(1);
        app.save();
        renderDungeon(app);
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
        renderDungeon(app);
      }
    });
  }
  for (const btn of $$(app.screen, '[data-upgrade]')) {
    btn.addEventListener('click', () => {
      if (buyUpgrade(meta, btn.dataset.upgrade as UpgradeId)) {
        app.audio.star(1);
        unlockMetaAchievements(app);
        app.save();
        renderDungeon(app);
      }
    });
  }
  app.screen.querySelector('[data-respec]')?.addEventListener('click', () => {
    const refunded = respecUpgrades(meta);
    if (refunded > 0) {
      app.audio.heal();
      app.toast('↻', 'Talents Reset', `Refunded ${refunded} 💎 Crystals`);
      app.save();
      renderDungeon(app);
    }
  });
  for (const btn of $$(app.screen, '[data-unlock-relic]')) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.unlockRelic as RelicId;
      if (unlockRelic(meta, id)) {
        app.audio.star(2);
        app.save();
        renderDungeon(app);
      }
    });
  }

  mountNoteChoices(app, app.screen, selectedWorld.base, [{ key: 'descend', onSelect: descend }], {
    onPedal: descend,
  });
}

function nodeDetail(_run: RunState, node: MapNode): { title: string; detail: string } {
  if (node.type === 'boss') return { title: 'Act Boss', detail: 'Boss Chest reward' };
  if (node.type === 'elite') return { title: 'Elite Battle', detail: 'Powerful elite · Relic reward' };
  if (node.type === 'fight') return { title: 'Battle', detail: 'Mystery enemy' };
  if (node.type === 'event') return { title: 'Mystery Room', detail: 'Random encounter' };
  if (node.type === 'treasure') return { title: 'Treasure Chest', detail: 'Gold & Relic' };
  if (node.type === 'rest') return { title: 'Campfire', detail: 'Heal or Train' };
  if (node.type === 'shop') return { title: 'Merchant Shop', detail: 'Spend gold on relics' };
  return { title: NODE_LABEL[node.type], detail: '' };
}

function renderActiveRun(app: App, run: RunState): void {
  run.difficulty.keyboardRange = app.effectiveKeyboardRange();
  const world = runWorld(run);
  const biome = runBiome(run);
  const boss = runBoss(run);
  const hero = run.hero;
  const cls = heroClassById(run.classId);
  const availNodes = availableNodes(run);
  const availMap = new Map(availNodes.map((n) => [n.id, n]));
  const hpPct = Math.round((hero.hp / hero.maxHp) * 100);
  const modalOpen = Boolean(run.pendingReward || run.shopStock || run.activeEvent);
  const canDrinkPotion = hero.potions > 0 && hero.hp < hero.maxHp;
  const defaultHint = modalOpen ? 'Encounter in progress…' : 'Hover a room to preview its path.';

  app.screen.innerHTML = `
    <div class="screen-title">
      <button class="back" data-home>← Home</button>
      <h1>${world.icon} W${world.index} · ${esc(world.name)} — Act ${run.floor + 1} / ${FLOOR_COUNT} · ${biome.icon} ${esc(biome.name)}</h1>
      <button class="btn danger" data-abandon style="margin-left:auto">Abandon run</button>
    </div>

    <section class="card dungeon-status">
      <div class="hero-hp-wrap">
        <div class="hp-label"><span>${cls.icon} ${esc(cls.name)} · ❤️ HP</span> <b>${hero.hp} / ${hero.maxHp}</b></div>
        <div class="hp-bar"><i style="width:${hpPct}%"></i></div>
      </div>
      <div class="status-pills">
        <span class="pill">🪙 ${hero.gold} Gold</span>
        <button class="btn potion-chip" data-use-potion ${canDrinkPotion ? '' : 'disabled'} title="Heal ${POTION_HEAL} HP">
          🧪 ${hero.potions} / ${MAX_POTIONS}
        </button>
        ${(hero.items ?? [])
          .map((id, idx) => {
            const it = itemById(id);
            const queued = (hero.nextFightItems ?? []).includes(id);
            return `<button class="btn potion-chip" data-use-item="${idx}" ${queued ? 'disabled' : ''} title="${esc(it.description)}">${it.icon} ${esc(it.name)}</button>`;
          })
          .join('')}
        ${(hero.nextFightItems ?? [])
          .map((id) => {
            const it = itemById(id);
            return `<span class="pill" style="border-color:rgba(251,191,36,0.65);color:#fde68a" title="Active for next fight: ${esc(it.description)}">✨ ${it.icon} ${esc(it.shortEffect)}</span>`;
          })
          .join('')}
      </div>
      <div class="relic-bar">
        ${
          hero.relics.length
            ? hero.relics
                .map((id) => {
                  const r = relicById(id);
                  return `<span class="relic-badge" title="${esc(r.name)}: ${esc(r.description)}">${r.icon}</span>`;
                })
                .join('')
            : '<span class="muted" style="font-size:13px">No relics yet</span>'
        }
      </div>
    </section>

    <div class="dungeon-spire-layout">
      <section class="card dungeon-map-wrap" data-biome="${biome.id}">
        ${renderMapStage(run, availNodes, !modalOpen)}
      </section>

      <aside class="dungeon-side">
        ${(() => {
          const bossKnown = (app.profile.dungeon.defeatedMonsters[boss.id] ?? 0) > 0;
          const bossNode = run.map.rows[run.map.rows.length - 1]?.[0];
          const bossDiff = bossNode ? monsterFightDifficulty(run, bossNode, boss) : run.difficulty;
          const bossDmgMult = combatOptionsFor(run, app.profile.dungeon, computeResonance(app.profile)).damageMult;
          const bossScaledHp = Math.round(boss.hp * monsterHpScale(boss, bossDiff, bossDmgMult));
          return `
        <section class="card biome-boss-card" data-biome="${biome.id}">
          ${
            bossKnown
              ? `<canvas class="boss-preview-canvas" width="68" height="68" data-boss-preview="${boss.id}"></canvas>`
              : '<div class="boss-mystery-badge" aria-label="Unseen Act Boss">?</div>'
          }
          <div class="biome-boss-info">
            <div class="biome-aura-line">
              <span>${biome.aura.icon} <b>${esc(biome.aura.name)}:</b></span>
              <span class="muted">${esc(biome.aura.summary)}</span>
            </div>
            <div class="boss-target-row">
              <span class="boss-kicker">${boss.bossIcon ?? '🐉'} Act ${run.floor + 1} Boss:</span>
              <b>${bossKnown ? esc(boss.name) : '??? (Unseen Act Boss)'}</b>
              ${bossKnown ? `<span class="pill" style="font-size:10px;padding:1px 7px">❤️ ${bossScaledHp}</span>` : ''}
            </div>
            ${
              bossKnown
                ? boss.archetype
                  ? `<div class="muted" style="font-size:11px;margin-top:2px">${esc(boss.archetype)}</div>`
                  : ''
                : '<div class="muted" style="font-size:11px;margin-top:2px">Defeat this Act Boss to reveal its identity.</div>'
            }
          </div>
        </section>`;
        })()}

        <section class="card midi-choice-panel">
          <div class="midi-panel-head">
            <div>
              <h3>Next Room · Play a Note</h3>
              <div class="muted" style="font-size:12px">
                ${
                  availNodes.length > 0
                    ? app.midi.connected
                      ? '🎹 Play the note aligned beneath a room (or click it).'
                      : '🎹 Play on MIDI, press A–L keys, or click a note on the staff.'
                    : 'Resolve the current encounter to continue.'
                }
              </div>
              ${(() => {
                const combatNode = availNodes.find(
                  (n) => n.type === 'fight' || n.type === 'elite' || n.type === 'boss',
                );
                if (!combatNode) return '';
                const roomMusic = describeFightMusic(fightDifficulty(run, combatNode));
                return `<span class="pill small-pill" style="margin-top:6px" title="${esc(roomMusic.summary)}">🎼 Lv ${roomMusic.rating} · ${esc(roomMusic.summary)}</span>`;
              })()}
            </div>
            ${
              !app.midi.connected && app.midi.status !== 'unsupported'
                ? '<button class="btn small" data-side-midi-retry>Reconnect MIDI</button>'
                : ''
            }
          </div>

          ${
            !modalOpen && canDrinkPotion
              ? `<div class="path-choices">
                  <button class="path-choice-card potion-card" data-choice-potion>
                    <span class="choice-idx">🧪</span>
                    <span class="choice-icon">❤️</span>
                    <div class="choice-meta">
                      <div class="choice-title">Drink Healing Potion</div>
                      <div class="choice-sub">Restore +${POTION_HEAL} HP (${hero.potions} left)</div>
                    </div>
                    <canvas class="mini-staff" width="96" height="64" data-mini-staff="potion"></canvas>
                  </button>
                </div>`
              : ''
          }

          <div class="midi-feedback muted" data-midi-feedback>${defaultHint}</div>
        </section>

        <section class="card spire-legend">
          <div class="section-label" style="margin:0 0 10px">Map Legend · Hover to highlight</div>
          <div class="legend-grid">
            ${LEGEND_TYPES.map(
              (t) =>
                `<button class="legend-item" data-legend="${t}"><span>${NODE_ICON[t]}</span><span>${NODE_LABEL[t]}</span></button>`,
            ).join('')}
          </div>
        </section>
      </aside>
    </div>
    <div data-modal-host></div>`;

  $(app.screen, '[data-home]').addEventListener('click', () => app.show('home'));
  const drinkPotion = () => {
    if (usePotion(hero)) {
      app.audio.heal();
      app.save();
      renderDungeon(app);
    }
  };
  $(app.screen, '[data-use-potion]').addEventListener('click', drinkPotion);
  app.screen.querySelector('[data-choice-potion]')?.addEventListener('click', drinkPotion);
  for (const btn of $$(app.screen, '[data-use-item]')) {
    btn.addEventListener('click', () => {
      const idx = Number((btn as HTMLElement).dataset.useItem);
      const used = useFightItem(run, idx);
      if (used) {
        const it = itemById(used);
        app.audio.star(1);
        app.toast(it.icon, `${it.name} Ready`, `Active for your next fight: ${it.shortEffect}`);
        app.save();
        renderDungeon(app);
      }
    });
  }
  app.screen.querySelector('[data-side-midi-retry]')?.addEventListener('click', () => {
    void app.midi.retry().then((ok) => {
      if (ok) renderDungeon(app);
      else app.toast('🎹', 'No MIDI keyboard found', 'Plug in a USB/Bluetooth keyboard and try again.');
    });
  });

  const modalHost = $(app.screen, '[data-modal-host]');
  const enterNode = (node: MapNode) => {
    if (node.type === 'fight' || node.type === 'elite' || node.type === 'boss') {
      app.save();
      app.startFight(node.id);
    } else if (node.type === 'treasure') {
      visitTreasure(run, node.id, createRng(randomSeed()));
      app.audio.star(1);
      app.save();
      renderDungeon(app);
    } else if (node.type === 'rest') {
      showRestModal(app, run, node, modalHost);
    } else if (node.type === 'shop') {
      openShop(run, node.id, createRng(randomSeed()));
      app.save();
      renderDungeon(app);
    } else if (node.type === 'event') {
      openEvent(run, node.id);
      app.save();
      renderDungeon(app);
    }
  };

  $(app.screen, '[data-abandon]').addEventListener('click', () => {
    showAbandonModal(app, run, modalHost);
  });

  for (const el of app.screen.querySelectorAll<SVGGElement>('.map-node.available')) {
    el.addEventListener('click', () => {
      const node = nodeById(run, el.dataset.node!);
      if (node) enterNode(node);
    });
  }
  for (const card of $$(app.screen, '[data-choice-node]')) {
    card.addEventListener('click', () => {
      const node = nodeById(run, card.dataset.choiceNode!);
      if (node) enterNode(node);
    });
  }

  const svg = app.screen.querySelector<SVGSVGElement>('.dungeon-map');
  const feedbackEl = app.screen.querySelector<HTMLElement>('[data-midi-feedback]');
  const sharedCanvas = app.screen.querySelector<HTMLCanvasElement>('[data-map-shared-staff]');
  let hoveredNodeId: string | null = null;
  let sharedPromptMap: Map<string, NotePrompt> | null = null;
  let sharedShowLabel = false;

  const redrawSharedStaff = () => {
    if (!sharedCanvas || !sharedPromptMap) return;
    const hitEls = app.screen.querySelectorAll<HTMLButtonElement>('.map-staff-hit[data-choice-node]');
    const items: SharedStaffNote[] = [];
    for (const hit of hitEls) {
      const id = hit.dataset.choiceNode;
      const xFrac = Number(hit.dataset.xFrac);
      const prompt = id ? sharedPromptMap.get(`node:${id}`) : undefined;
      if (id && Number.isFinite(xFrac) && prompt) {
        items.push({ id, xFrac, prompt });
      }
    }
    if (items.length > 0) {
      renderSharedMapStaff(sharedCanvas, items, { showLabel: sharedShowLabel, hoveredId: hoveredNodeId });
    }
  };

  if (svg) {
    const clearPreview = () => {
      svg.classList.remove('path-focus');
      for (const el of svg.querySelectorAll('.preview')) el.classList.remove('preview');
      for (const b of $$(app.screen, '[data-choice-node]')) b.classList.remove('is-hovered');
      hoveredNodeId = null;
      redrawSharedStaff();
      if (feedbackEl && !feedbackEl.classList.contains('wrong')) feedbackEl.textContent = defaultHint;
    };
    const showPreview = (startId: string) => {
      clearPreview();
      const reach = reachableFrom(run, startId);
      if (reach.size === 0) return;
      svg.classList.add('path-focus');
      for (const n of svg.querySelectorAll<SVGGElement>('.map-node[data-node]')) {
        if (reach.has(n.dataset.node!)) n.classList.add('preview');
      }
      for (const e of svg.querySelectorAll<SVGPathElement>('.map-edge[data-from]')) {
        if (reach.has(e.dataset.from!) && reach.has(e.dataset.to!)) e.classList.add('preview');
      }
      const badge = app.screen.querySelector<HTMLElement>(`[data-choice-node="${startId}"]`);
      badge?.classList.add('is-hovered');
      hoveredNodeId = startId;
      redrawSharedStaff();
      const targetNode = availMap.get(startId) ?? nodeById(run, startId);
      if (feedbackEl && targetNode) {
        const info = nodeDetail(run, targetNode);
        feedbackEl.classList.remove('wrong');
        feedbackEl.textContent = `${NODE_ICON[targetNode.type]} ${info.title}${info.detail ? ` — ${info.detail}` : ''}`;
      }
    };

    for (const card of $$(app.screen, '[data-choice-node]')) {
      const id = card.dataset.choiceNode!;
      card.addEventListener('mouseenter', () => showPreview(id));
      card.addEventListener('focus', () => showPreview(id));
      card.addEventListener('mouseleave', clearPreview);
      card.addEventListener('blur', clearPreview);
    }
    for (const nodeEl of svg.querySelectorAll<SVGGElement>('.map-node[data-node]')) {
      const id = nodeEl.dataset.node!;
      nodeEl.addEventListener('mouseenter', () => showPreview(id));
      nodeEl.addEventListener('mouseleave', clearPreview);
    }

    let lockedLegend: NodeType | null = null;
    const applyLegend = (type: NodeType | null) => {
      for (const n of svg.querySelectorAll<SVGGElement>('.map-node[data-type]')) {
        n.classList.toggle('legend-match', type !== null && n.dataset.type === type);
      }
      for (const btn of $$(app.screen, '[data-legend]')) {
        btn.classList.toggle('active', type !== null && btn.dataset.legend === type);
      }
    };
    for (const btn of $$(app.screen, '[data-legend]')) {
      const t = btn.dataset.legend as NodeType;
      btn.addEventListener('mouseenter', () => {
        if (!lockedLegend) applyLegend(t);
      });
      btn.addEventListener('mouseleave', () => applyLegend(lockedLegend));
      btn.addEventListener('click', () => {
        lockedLegend = lockedLegend === t ? null : t;
        applyLegend(lockedLegend);
      });
    }
  }

  const focusNode =
    app.screen.querySelector<SVGElement>('.map-node.available') ??
    app.screen.querySelector<SVGElement>('.map-node.current');
  focusNode?.scrollIntoView({ block: 'center', behavior: 'smooth' });

  const bossCanvas = app.screen.querySelector<HTMLCanvasElement>('[data-boss-preview]');
  if (bossCanvas) {
    renderSpriteCanvas(bossCanvas, (ctx, w, h) => {
      drawMonster(ctx, boss.art, boss.palette, w * 0.5, h * 0.86, Math.min(w, h) * 0.64, {
        t: 0,
        windup: 0,
        hurt: 0,
        dying: 0,
        crown: boss.crown,
      });
    });
  }

  if (run.pendingReward) {
    showRewardModal(app, run, modalHost);
  } else if (run.shopStock) {
    showShopModal(app, run, modalHost);
  } else if (run.activeEvent) {
    showEventModal(app, run, modalHost);
  } else {
    const entries: PromptEntry[] = availNodes.map((node) => ({
      key: `node:${node.id}`,
      onSelect: () => enterNode(node),
    }));
    if (canDrinkPotion) {
      entries.push({ key: 'potion', onSelect: drinkPotion });
    }
    const mapDifficulty = availNodes.length > 0 ? fightDifficulty(run, availNodes[0]) : run.difficulty;
    mountNoteChoices(app, app.screen, mapDifficulty, entries, {
      defaultHint,
      seed: run.seed + run.floor * 131 + (run.visitedPath?.length ?? 0) * 17,
      onRenderPrompts: (prompts, showLabel) => {
        sharedPromptMap = prompts;
        sharedShowLabel = showLabel;
        redrawSharedStaff();
      },
    });
  }
}

export interface SharedStaffNoteLayout {
  node: MapNode;
  cx: number;
  cy: number;
  noteX: number;
  xFrac: number;
}

/** Positions room prompt notes monotonically along one continuous horizontal staff clear of the left clef. */
export function layoutSharedStaffNotes(
  availCoords: readonly { node: MapNode; cx: number; cy: number }[],
  width: number,
): SharedStaffNoteLayout[] {
  if (availCoords.length === 0) return [];
  const sorted = [...availCoords].sort((a, b) => a.cx - b.cx);
  const minX = 64;
  const maxX = width - 26;
  const minSep = 36;
  const clampX = (x: number) => Math.max(minX, Math.min(maxX, x));
  const xs = sorted.map((a) => clampX(a.cx));
  for (let i = 1; i < xs.length; i++) {
    if (xs[i] < xs[i - 1] + minSep) xs[i] = xs[i - 1] + minSep;
  }
  if (xs[xs.length - 1] > maxX) {
    xs[xs.length - 1] = maxX;
    for (let i = xs.length - 2; i >= 0; i--) {
      if (xs[i] > xs[i + 1] - minSep) xs[i] = Math.max(minX, xs[i + 1] - minSep);
    }
  }
  return sorted.map((a, i) => ({
    node: a.node,
    cx: a.cx,
    cy: a.cy,
    noteX: xs[i],
    xFrac: xs[i] / width,
  }));
}

function renderMapStage(run: RunState, availNodes: MapNode[], showStaff: boolean): string {
  const width = 520;
  const rowStep = 64;
  const padX = 68;
  const padTop = 64;
  const padBottom = 138;
  const rowCount = run.map.rows.length;
  const availRow = availNodes.length > 0 ? availNodes[0].row : -1;
  const laneGap = showStaff && availRow > 0 ? 96 : 0;
  const height = padTop + padBottom + Math.max(1, rowCount - 1) * rowStep + laneGap;
  const boss = runBoss(run);
  const availIds = new Set(availNodes.map((n) => n.id));
  const rowY = (row: number) => height - padBottom - row * rowStep - (laneGap > 0 && row >= availRow ? laneGap : 0);
  const coords = (node: MapNode): [number, number] => [
    padX + node.x * (width - padX * 2),
    rowY(node.row),
  ];

  const visitedPath = run.visitedPath ?? [];
  const visitedEdges = new Set<string>();
  for (let i = 0; i + 1 < visitedPath.length; i++) {
    visitedEdges.add(`${visitedPath[i]}->${visitedPath[i + 1]}`);
  }

  const edges: string[] = [];
  for (const row of run.map.rows) {
    for (const node of row) {
      const [x1, y1] = coords(node);
      for (const targetId of node.next) {
        const target = nodeById(run, targetId);
        if (!target) continue;
        const [x2, y2] = coords(target);
        const isVisited =
          visitedEdges.has(`${node.id}->${target.id}`) ||
          (visitedPath.length === 0 && node.cleared && target.cleared);
        const isAvailEdge = run.currentNodeId === node.id && availIds.has(target.id);
        const cy = (y1 + y2) / 2;
        const cls = ['map-edge', isVisited ? 'visited' : '', isAvailEdge ? 'active' : ''].filter(Boolean).join(' ');
        edges.push(
          `<path class="${cls}" data-from="${node.id}" data-to="${target.id}" d="M ${x1} ${y1} C ${x1} ${cy}, ${x2} ${cy}, ${x2} ${y2}" />`,
        );
      }
    }
  }

  const availCoords: { node: MapNode; cx: number; cy: number; r: number }[] = [];
  const nodes: string[] = [];
  for (const row of run.map.rows) {
    for (const node of row) {
      const [cx, cy] = coords(node);
      const isAvail = availIds.has(node.id);
      const isCurrent = run.currentNodeId === node.id;
      const r = node.type === 'boss' ? 24 : 17;
      if (isAvail) availCoords.push({ node, cx, cy, r });
      const cls = [
        'map-node',
        `type-${node.type}`,
        node.cleared ? 'cleared' : '',
        isCurrent ? 'current' : '',
        isAvail ? 'available' : '',
        !node.cleared && !isCurrent && !isAvail ? 'muted-node' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const icon = node.type === 'boss' ? (boss.bossIcon ?? NODE_ICON.boss) : NODE_ICON[node.type];
      const tip =
        node.cleared && node.monsterId
          ? `${NODE_LABEL[node.type]}: ${monsterById(node.monsterId).name}`
          : NODE_LABEL[node.type];
      nodes.push(`
        <g class="${cls}" data-node="${node.id}" data-type="${node.type}" transform="translate(${cx},${cy})">
          <title>${esc(tip)}</title>
          ${isAvail ? `<circle class="pulse-ring" r="${r + 6}" />` : ''}
          <circle class="node-bg" r="${r}" />
          <text class="node-icon" text-anchor="middle" dominant-baseline="central" font-size="${node.type === 'boss' ? 22 : 15}">${icon}</text>
          ${node.cleared ? `<text class="node-check" x="${r * 0.68}" y="${-r * 0.68}" text-anchor="middle" dominant-baseline="central">✓</text>` : ''}
        </g>`);
    }
  }

  const placedNotes = showStaff && availCoords.length > 0
    ? layoutSharedStaffNotes(availCoords, width)
    : [];
  const maxR = availCoords.reduce((m, a) => Math.max(m, a.r), 17);
  const staffTop = availCoords.length > 0 ? rowY(availRow) + maxR + 10 : 0;
  const tethers = placedNotes
    .map((n, i) => {
      const r = availCoords.find((a) => a.node.id === n.node.id)?.r ?? maxR;
      void i;
      return `<line class="map-note-tether" x1="${n.cx}" y1="${n.cy + r}" x2="${n.noteX}" y2="${staffTop}" />`;
    })
    .join('');

  const staffOverlayHtml =
    placedNotes.length > 0
      ? `
      <div class="map-shared-staff-bar" style="top:${((staffTop / height) * 100).toFixed(2)}%">
        <canvas class="map-shared-staff" width="${width}" height="62" data-map-shared-staff></canvas>
        ${placedNotes
          .map((n) => {
            const info = nodeDetail(run, n.node);
            const leftPct = (n.xFrac * 100).toFixed(2);
            return `<button class="map-staff-hit type-${n.node.type}" data-choice-node="${n.node.id}" data-x-frac="${n.xFrac.toFixed(4)}"
              style="left:${leftPct}%"
              title="${esc(info.title)} — ${esc(info.detail)}"
              aria-label="${esc(info.title)}: ${esc(info.detail)}"></button>`;
          })
          .join('')}
      </div>`
      : '';

  return `
    <div class="map-stage">
      <svg class="dungeon-map" viewBox="0 0 ${width} ${height}" aria-label="Dungeon map">${edges.join('')}${tethers}${nodes.join('')}</svg>
      ${staffOverlayHtml}
    </div>`;
}

function showRewardModal(app: App, run: RunState, host: HTMLElement): void {
  const reward = run.pendingReward;
  if (!reward) return;

  const finishClaim = (relicId: RelicId | null) => {
    const current = run.currentNodeId ? nodeById(run, run.currentNodeId) : undefined;
    if (current?.type === 'boss' && run.floor < FLOOR_COUNT - 1) {
      showBiomePortalModal(app, run, host, relicId);
      return;
    }
    const res = claimReward(run, relicId, app.profile.dungeon);
    if (res === 'victory') {
      const resonance = computeResonance(app.profile);
      const summary = endRun(app.profile.dungeon, run, 'victory', resonance);
      syncMetaUnlocks(app.profile.dungeon, resonance);
      unlockMetaAchievements(app);
      app.save();
      renderDungeon(app, summary);
    } else {
      app.save();
      renderDungeon(app);
    }
  };

  const titleText = reward.isBossReward ? `👑 ${esc(reward.title)}` : esc(reward.title);
  const promptLead = reward.isBossReward
    ? 'Claim one Boss Relic from the defeated tyrant’s chest:'
    : 'Play the matching note (or click) to claim a relic:';

  host.innerHTML = `
    <div class="overlay dungeon-modal${reward.isBossReward ? ' boss-modal' : ''}">
      <div class="panel">
        <h2>${titleText}</h2>
        <div class="reward-loot">
          ${reward.gold ? `<span class="pill">🪙 +${reward.gold} Gold</span>` : ''}
          ${reward.potion ? `<span class="pill">🧪 +1 Healing Potion</span>` : ''}
          ${reward.item ? `<span class="pill">${itemById(reward.item).icon} +1 ${esc(itemById(reward.item).name)}</span>` : ''}
          ${reward.xp ? `<span class="pill">✨ +${reward.xp} XP</span>` : ''}
        </div>
        ${
          reward.relicChoices.length
            ? `<p class="muted">${promptLead}</p>
               <div class="relic-choices">
                 ${reward.relicChoices
                   .map((id) => {
                     const r = relicById(id);
                     return `
                       <button class="relic-card" data-pick-relic="${r.id}">
                         <span class="icon">${r.icon}</span>
                         <div style="flex:1">
                           <div class="name">${esc(r.name)} <span class="rarity ${r.rarity}">${r.rarity}</span></div>
                           <div class="desc">${esc(r.description)}</div>
                         </div>
                         <canvas class="mini-staff" width="96" height="64" data-mini-staff="relic:${r.id}"></canvas>
                       </button>`;
                   })
                   .join('')}
               </div>
               <button class="btn note-btn" data-skip>
                 <span>Skip relic</span>
                 <canvas class="mini-staff" width="96" height="64" data-mini-staff="skip"></canvas>
               </button>`
            : `<button class="btn primary big note-btn" data-skip>
                 <span>Continue ▶</span>
                 <canvas class="mini-staff" width="96" height="64" data-mini-staff="skip"></canvas>
               </button>`
        }
        <div class="midi-feedback muted" data-midi-feedback>
          ${reward.relicChoices.length ? 'Play a note to pick a relic or skip.' : 'Play the note or press pedal to continue.'}
        </div>
      </div>
    </div>`;

  const entries: PromptEntry[] = [];
  for (const btn of $$(host, '[data-pick-relic]')) {
    const id = btn.dataset.pickRelic as (typeof reward.relicChoices)[number];
    const select = () => {
      app.audio.star(2);
      finishClaim(id);
    };
    btn.addEventListener('click', select);
    entries.push({ key: `relic:${id}`, onSelect: select });
  }
  const skip = () => finishClaim(null);
  $(host, '[data-skip]').addEventListener('click', skip);
  entries.push({ key: 'skip', onSelect: skip });

  mountNoteChoices(app, host, run.difficulty, entries, {
    onPedal: reward.relicChoices.length === 0 ? skip : undefined,
  });
}

function showBiomePortalModal(
  app: App,
  run: RunState,
  host: HTMLElement,
  chosenRelicId: RelicId | null,
): void {
  const nextAct = run.floor + 1;
  const biomes = biomesForAct(nextAct);
  const pickedRelic = chosenRelicId ? relicById(chosenRelicId) : null;

  host.innerHTML = `
    <div class="overlay dungeon-modal portal-modal">
      <div class="panel">
        <div class="camp-class-kicker" style="margin:0 auto">Act ${nextAct + 1} Destination</div>
        <h2>Choose Next Biome</h2>
        ${
          pickedRelic
            ? `<div class="reward-loot"><span class="pill">Claimed ${pickedRelic.icon} ${esc(pickedRelic.name)}</span></div>`
            : ''
        }
        <p class="muted">Step through a portal into Act ${nextAct + 1}. Play the matching note (or click) to enter:</p>
        <div class="biome-portal-grid">
          ${biomes
            .map((b) => {
              const bossNames = b.bosses.map((id) => monsterById(id).name).join(' · ');
              return `
                <button class="biome-portal-card" data-choose-biome="${b.id}" style="--biome-accent:${b.theme.mapAccent ?? '#f97316'}">
                  <div class="portal-head">
                    <span class="icon">${b.icon}</span>
                    <div style="flex:1;min-width:0">
                      <div class="name">${esc(b.name)}</div>
                      <div class="desc">${esc(b.subtitle)}</div>
                    </div>
                    <canvas class="mini-staff" width="96" height="64" data-mini-staff="biome:${b.id}"></canvas>
                  </div>
                  <div class="portal-meta">
                    <div>${b.aura.icon} <b>Aura · ${esc(b.aura.name)}:</b> ${esc(b.aura.summary)}</div>
                    <div>👑 <b>Act Bosses:</b> ${esc(bossNames)}</div>
                  </div>
                </button>`;
            })
            .join('')}
        </div>
        <div class="midi-feedback muted" data-midi-feedback>Play the matching note on your keyboard to descend.</div>
      </div>
    </div>`;

  const entries: PromptEntry[] = [];
  for (const btn of $$(host, '[data-choose-biome]')) {
    const biomeId = btn.dataset.chooseBiome as BiomeId;
    const enterBiome = () => {
      app.audio.levelUp();
      claimReward(run, chosenRelicId, app.profile.dungeon, biomeId);
      unlockMetaAchievements(app);
      app.save();
      renderDungeon(app);
    };
    btn.addEventListener('click', enterBiome);
    entries.push({ key: `biome:${biomeId}`, onSelect: enterBiome });
  }

  mountNoteChoices(app, host, run.difficulty, entries);
}

function showRestModal(app: App, run: RunState, node: MapNode, host: HTMLElement): void {
  const meta = app.profile.dungeon;
  let frac =
    0.3 +
    (heroClassById(run.classId).id === 'bard' ? 0.1 : 0) +
    ((meta.upgrades.sanctuary ?? 0) > 0 ? 0.15 : 0);
  if (run.hero.relics.includes('cursedKey')) frac = Math.max(0.15, frac - 0.1);
  const healAmt = Math.round(run.hero.maxHp * frac);
  const trainGain = 8 + ((meta.upgrades.sanctuary ?? 0) > 0 ? 4 : 0);

  host.innerHTML = `
    <div class="overlay dungeon-modal">
      <div class="panel">
        <h2>🔥 Campfire</h2>
        <p class="muted">Take a moment by the warm embers. Play a note to choose:</p>
        <button class="btn primary note-btn" data-heal>
          <span>❤️ Rest · Heal +${healAmt} HP (${run.hero.hp}/${run.hero.maxHp})</span>
          <canvas class="mini-staff" width="96" height="64" data-mini-staff="heal"></canvas>
        </button>
        <button class="btn note-btn" data-train>
          <span>💪 Train · +${trainGain} Max HP (and heal ${trainGain})</span>
          <canvas class="mini-staff" width="96" height="64" data-mini-staff="train"></canvas>
        </button>
        <div class="midi-feedback muted" data-midi-feedback>Play the matching note on your keyboard.</div>
      </div>
    </div>`;

  const pickHeal = () => {
    rest(run, node.id, 'heal', meta);
    app.audio.heal();
    app.save();
    renderDungeon(app);
  };
  const pickTrain = () => {
    rest(run, node.id, 'train', meta);
    app.audio.star(1);
    app.save();
    renderDungeon(app);
  };

  $(host, '[data-heal]').addEventListener('click', pickHeal);
  $(host, '[data-train]').addEventListener('click', pickTrain);

  mountNoteChoices(app, host, run.difficulty, [
    { key: 'heal', onSelect: pickHeal },
    { key: 'train', onSelect: pickTrain },
  ]);
}

function showEventModal(app: App, run: RunState, host: HTMLElement): void {
  const active = run.activeEvent;
  if (!active) return;
  const ev = eventById(active.eventId);

  if (active.resolvedText === null) {
    host.innerHTML = `
      <div class="overlay dungeon-modal">
        <div class="panel event-panel">
          <div style="font-size:38px">${ev.icon}</div>
          <h2>${esc(ev.title)}</h2>
          <p class="muted">${esc(ev.description)}</p>
          <div class="relic-choices">
            ${ev.choices
              .map((c) => {
                const enabled = !c.canChoose || c.canChoose(run.hero);
                return `
                  <button class="relic-card" data-ev-choice="${c.id}" ${enabled ? '' : 'disabled'}>
                    <div style="flex:1">
                      <div class="name">${esc(c.label)}</div>
                      <div class="desc">${esc(c.detail)}</div>
                    </div>
                    ${enabled ? `<canvas class="mini-staff" width="96" height="64" data-mini-staff="ev:${c.id}"></canvas>` : ''}
                  </button>`;
              })
              .join('')}
          </div>
          <div class="midi-feedback muted" data-midi-feedback>Play a note to decide your fate.</div>
        </div>
      </div>`;

    const entries: PromptEntry[] = [];
    for (const btn of $$(host, '[data-ev-choice]')) {
      const id = btn.dataset.evChoice!;
      const pick = () => {
        if (resolveEvent(run, id, createRng(randomSeed()), app.profile.dungeon) !== null) {
          app.audio.star(1);
          app.save();
          renderDungeon(app);
        }
      };
      btn.addEventListener('click', pick);
      if (!(btn as HTMLButtonElement).disabled) {
        entries.push({ key: `ev:${id}`, onSelect: pick });
      }
    }
    mountNoteChoices(app, host, run.difficulty, entries);
  } else {
    host.innerHTML = `
      <div class="overlay dungeon-modal">
        <div class="panel event-panel">
          <div style="font-size:38px">${ev.icon}</div>
          <h2>${esc(ev.title)}</h2>
          <p class="event-outcome">${esc(active.resolvedText)}</p>
          <button class="btn primary big note-btn" data-ev-done>
            <span>Continue ▶</span>
            <canvas class="mini-staff" width="96" height="64" data-mini-staff="ev-done"></canvas>
          </button>
          <div class="midi-feedback muted" data-midi-feedback>Play the note or press pedal to return to the map.</div>
        </div>
      </div>`;

    const done = () => {
      closeEvent(run);
      app.save();
      renderDungeon(app);
    };
    $(host, '[data-ev-done]').addEventListener('click', done);
    mountNoteChoices(app, host, run.difficulty, [{ key: 'ev-done', onSelect: done }], { onPedal: done });
  }
}

function showShopModal(app: App, run: RunState, host: HTMLElement): void {
  const stock = run.shopStock;
  if (!stock) return;
  const meta = app.profile.dungeon;
  const potionCost = potionShopPrice(meta);
  const discounted = shopDiscountFor(meta) < 1;
  const canBuyPotion = run.hero.potions < MAX_POTIONS && run.hero.gold >= potionCost;

  host.innerHTML = `
    <div class="overlay dungeon-modal">
      <div class="panel shop-panel">
        <h2>🛒 Dungeon Merchant${discounted ? ' <span class="badge">DISCOUNT</span>' : ''}</h2>
        <div class="reward-loot">
          <span class="pill">🪙 ${run.hero.gold} Gold</span>
          <span class="pill">🧪 ${run.hero.potions} / ${MAX_POTIONS} Potions</span>
          <span class="pill">🎒 ${run.hero.items?.length ?? 0} / ${MAX_ITEMS} Items</span>
        </div>
        <div class="relic-choices">
          ${stock.relics
            .map((id) => {
              const r = relicById(id);
              const sold = stock.sold.includes(id);
              const price = relicShopPrice(id, meta);
              const canBuy = !sold && run.hero.gold >= price;
              return `
                <button class="relic-card" data-buy-relic="${r.id}" ${canBuy ? '' : 'disabled'}>
                  <span class="icon">${r.icon}</span>
                  <div style="flex:1">
                    <div class="name">${esc(r.name)}</div>
                    <div class="desc">${esc(r.description)}</div>
                  </div>
                  <span class="price">${sold ? 'SOLD' : `🪙 ${price}`}</span>
                  ${canBuy ? `<canvas class="mini-staff" width="96" height="64" data-mini-staff="buy:${r.id}"></canvas>` : ''}
                </button>`;
            })
            .join('')}
          ${(stock.items ?? [])
            .map((id) => {
              const it = itemById(id);
              const sold = stock.soldItems?.includes(id) ?? false;
              const bagFull = (run.hero.items?.length ?? 0) >= MAX_ITEMS;
              const price = itemShopPrice(id, meta);
              const canBuy = !sold && !bagFull && run.hero.gold >= price;
              return `
                <button class="relic-card" data-buy-item="${it.id}" ${canBuy ? '' : 'disabled'}>
                  <span class="icon">${it.icon}</span>
                  <div style="flex:1">
                    <div class="name">${esc(it.name)}</div>
                    <div class="desc">${esc(it.description)}</div>
                  </div>
                  <span class="price">${sold ? 'SOLD' : bagFull ? 'FULL' : `🪙 ${price}`}</span>
                  ${canBuy ? `<canvas class="mini-staff" width="96" height="64" data-mini-staff="buyitem:${it.id}"></canvas>` : ''}
                </button>`;
            })
            .join('')}
          <button class="relic-card" data-buy-potion ${canBuyPotion ? '' : 'disabled'}>
            <span class="icon">🧪</span>
            <div style="flex:1">
              <div class="name">Healing Potion</div>
              <div class="desc">Restores ${POTION_HEAL} HP during a fight or on the map.</div>
            </div>
            <span class="price">${run.hero.potions >= MAX_POTIONS ? 'FULL' : `🪙 ${potionCost}`}</span>
            ${canBuyPotion ? `<canvas class="mini-staff" width="96" height="64" data-mini-staff="potion"></canvas>` : ''}
          </button>
        </div>
        <button class="btn primary note-btn" data-leave>
          <span>Leave shop ▶</span>
          <canvas class="mini-staff" width="96" height="64" data-mini-staff="leave"></canvas>
        </button>
        <div class="midi-feedback muted" data-midi-feedback>Play a note to buy an item or leave.</div>
      </div>
    </div>`;

  const entries: PromptEntry[] = [];
  for (const btn of $$(host, '[data-buy-relic]')) {
    const id = btn.dataset.buyRelic as (typeof stock.relics)[number];
    const buy = () => {
      if (buyRelic(run, id, meta)) {
        app.audio.star(1);
        app.save();
        renderDungeon(app);
      }
    };
    btn.addEventListener('click', buy);
    if (!(btn as HTMLButtonElement).disabled) entries.push({ key: `buy:${id}`, onSelect: buy });
  }

  for (const btn of $$(host, '[data-buy-item]')) {
    const id = btn.dataset.buyItem as NonNullable<typeof stock.items>[number];
    const buy = () => {
      if (buyFightItem(run, id, meta)) {
        app.audio.star(1);
        app.save();
        renderDungeon(app);
      }
    };
    btn.addEventListener('click', buy);
    if (!(btn as HTMLButtonElement).disabled) entries.push({ key: `buyitem:${id}`, onSelect: buy });
  }

  const getPotion = () => {
    if (buyPotion(run, meta)) {
      app.audio.heal();
      app.save();
      renderDungeon(app);
    }
  };
  $(host, '[data-buy-potion]').addEventListener('click', getPotion);
  if (canBuyPotion) entries.push({ key: 'potion', onSelect: getPotion });

  const leave = () => {
    leaveShop(run);
    app.save();
    renderDungeon(app);
  };
  $(host, '[data-leave]').addEventListener('click', leave);
  entries.push({ key: 'leave', onSelect: leave });

  mountNoteChoices(app, host, run.difficulty, entries);
}

function showAbandonModal(app: App, run: RunState, host: HTMLElement): void {
  setDungeonCleanup(app, () => {});
  host.innerHTML = `
    <div class="overlay dungeon-modal">
      <div class="panel">
        <h2>Abandon run?</h2>
        <p class="muted">You will keep Crystals earned so far, but lose your current floor progress and relics.</p>
        <button class="btn danger" data-confirm-abandon>Abandon run</button>
        <button class="btn" data-cancel-abandon>Keep going</button>
      </div>
    </div>`;
  $(host, '[data-confirm-abandon]').addEventListener('click', () => {
    const resonance = computeResonance(app.profile);
    const summary = endRun(app.profile.dungeon, run, 'abandoned', resonance);
    syncMetaUnlocks(app.profile.dungeon, resonance);
    app.save();
    renderDungeon(app, summary);
  });
  $(host, '[data-cancel-abandon]').addEventListener('click', () => {
    renderDungeon(app);
  });
}

function unlockMetaAchievements(app: App): void {
  const now = Date.now();
  const dummySummary: SessionSummary = {
    kind: 'dungeon',
    mode: 'wait',
    completed: true,
    failed: false,
    score: 0,
    accuracy: 1,
    perfectShare: 0,
    maxCombo: 0,
    hits: 0,
    resolved: 0,
    perfect: 0,
    great: 0,
    good: 0,
    miss: 0,
    wrong: 0,
    avgReactionMs: null,
    timeMs: 0,
    bars: 0,
    peakBpm: 0,
    flowActivations: 0,
    ledgerHits: 0,
    chordHits: 0,
    keyFifths: 0,
    mistakes: [],
  };
  const dummySpec: GameSpec = {
    kind: 'dungeon',
    title: 'Dungeon',
    subtitle: '',
    difficulty: worldById('w1').base,
    mode: 'wait',
    bars: null,
    useHealth: false,
    tempoRamp: false,
    seed: null,
    timed: false,
  };
  for (const id of [
    'dungeon-boss',
    'dungeon-victory',
    'dungeon-class-unlock',
    'dungeon-talents-5',
    'dungeon-explorer',
    'dungeon-boss-hunter',
  ]) {
    const a = achievementById(id);
    if (a && !app.profile.achievements[a.id] && a.check({ summary: dummySummary, spec: dummySpec, profile: app.profile })) {
      app.profile.achievements[a.id] = now;
      app.toast(a.icon, `Achievement: ${a.name}`, a.description);
    }
  }
}
