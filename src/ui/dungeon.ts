import { UPGRADES, buyUpgrade } from '../dungeon/meta';
import { FLOORS, monsterById } from '../dungeon/monsters';
import { relicById } from '../dungeon/relics';
import {
  FLOOR_COUNT,
  MAX_POTIONS,
  POTION_HEAL,
  POTION_PRICE,
  ROWS_PER_FLOOR,
  type MapNode,
  type NodeType,
  type RunState,
  type RunSummary,
  availableNodes,
  buyPotion,
  buyRelic,
  claimReward,
  createRun,
  endRun,
  leaveShop,
  nodeById,
  openShop,
  rest,
  usePotion,
  visitTreasure,
} from '../dungeon/run';
import { achievementById } from '../game/achievements';
import type { GameSpec } from '../game/modes';
import type { SessionSummary } from '../game/summary';
import { PRESETS, cloneSettings, presetById } from '../music/difficulty';
import { createRng, randomSeed } from '../music/rng';
import type { App } from './app';
import { $, $$, esc } from './html';

const NODE_ICON: Record<NodeType, string> = {
  fight: '⚔️',
  elite: '💀',
  treasure: '💰',
  rest: '🔥',
  shop: '🛒',
  boss: '🐉',
};

const NODE_LABEL: Record<NodeType, string> = {
  fight: 'Battle',
  elite: 'Elite Battle',
  treasure: 'Treasure',
  rest: 'Campfire',
  shop: 'Merchant Shop',
  boss: 'Floor Boss',
};

export function renderDungeon(app: App, summary?: RunSummary): void {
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
  const heading =
    summary.outcome === 'victory'
      ? '🏆 Victory!'
      : summary.outcome === 'defeat'
        ? '💀 You have fallen…'
        : '🏃 Run abandoned';
  const subtitle =
    summary.outcome === 'victory'
      ? 'You conquered all three floors of the Dungeon of Discord!'
      : summary.outcome === 'defeat'
        ? `Defeated on Floor ${summary.floorReached} (${presetById(summary.presetId).name} reading).`
        : `Retreated on Floor ${summary.floorReached}.`;

  app.screen.innerHTML = `
    <div class="dungeon-summary">
      <section class="results-head${summary.outcome === 'defeat' ? ' failed' : ' dungeon-victory-head'}">
        <div class="verdict">Dungeon Run Complete</div>
        <h1>${heading}</h1>
        <p class="muted">${esc(subtitle)}</p>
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
        <button class="btn big" data-home>☰ Home</button>
        <button class="btn primary big" data-camp>🏕️ Back to camp</button>
      </div>
    </div>`;

  $(app.screen, '[data-home]').addEventListener('click', () => app.show('home'));
  $(app.screen, '[data-camp]').addEventListener('click', () => renderDungeon(app));
}

function renderCamp(app: App): void {
  const meta = app.profile.dungeon;
  const stats = meta.stats;

  app.screen.innerHTML = `
    <div class="screen-title">
      <button class="back" data-back>← Back</button>
      <h1>🗡️ Dungeon of Discord</h1>
      <span class="pill crystal-pill" style="margin-left:auto">💎 ${meta.crystals} Crystals</span>
    </div>

    <section class="card dungeon-camp-hero">
      <div>
        <h2>Descend with your keyboard</h2>
        <p class="muted">Fight monsters across three branching floors. Notes wait for you, but monsters charge their attacks on a timer — read fast, chain combos, hit chords or hard notes for critical strikes, and unleash <b>Fury</b> with the sustain pedal.</p>
      </div>
      <div class="camp-controls">
        <div class="section-label" style="margin:0 0 8px">Sheet music difficulty</div>
        <div class="chips">
          ${PRESETS.map(
            (p) =>
              `<button class="chip${p.id === meta.presetId ? ' selected' : ''}" data-preset="${p.id}" title="${esc(p.blurb)}">${p.icon} ${esc(p.name)}</button>`,
          ).join('')}
        </div>
        <div class="muted" style="font-size:13px;margin-top:8px">${esc(presetById(meta.presetId).blurb)}</div>
        <button class="btn primary big" data-descend style="margin-top:14px">⚔️ Descend into the Dungeon</button>
      </div>
    </section>

    <section class="stats-top dungeon-records">
      <div class="stat"><div class="value">${stats.runs}</div><div class="label">Runs</div></div>
      <div class="stat"><div class="value">${stats.victories}</div><div class="label">Victories</div></div>
      <div class="stat"><div class="value">${stats.bestFloor ? `Floor ${stats.bestFloor}` : '—'}</div><div class="label">Best floor</div></div>
      <div class="stat"><div class="value">${stats.monstersSlain}</div><div class="label">Monsters slain</div></div>
    </section>

    <div class="section-label">Camp Upgrades · Spend 💎 Crystals</div>
    <section class="upgrade-grid">
      ${UPGRADES.map((u) => {
        const level = meta.upgrades[u.id] ?? 0;
        const maxed = level >= u.maxLevel;
        const cost = maxed ? 0 : u.cost(level);
        const pips = Array.from({ length: u.maxLevel }, (_, i) => `<i class="${i < level ? 'on' : ''}"></i>`).join('');
        return `
          <div class="card upgrade-card">
            <div class="upgrade-head">
              <span class="icon">${u.icon}</span>
              <div>
                <div class="name">${esc(u.name)}</div>
                <div class="pips">${pips}</div>
              </div>
            </div>
            <p class="muted">${esc(u.description)}</p>
            <button class="btn${!maxed && meta.crystals >= cost ? ' primary' : ''}" data-upgrade="${u.id}" ${maxed || meta.crystals < cost ? 'disabled' : ''}>
              ${maxed ? 'MAXED' : `Upgrade · 💎 ${cost}`}
            </button>
          </div>`;
      }).join('')}
    </section>

    <details class="card howto" style="margin-top:18px">
      <summary>How Dungeon of Discord works</summary>
      <div class="howto-grid">
        <div><b>⚔️ Note-powered combat.</b> Each correct note strikes the monster (Perfect 10, Great 7, Good 4 base damage). Chords, accidentals, and ledger-line notes score <b>Critical Hits</b> (×1.5)!</div>
        <div><b>🔥 Enrage &amp; Fury.</b> Wrong notes enrage the monster so its next attack hits harder. Clean playing fills your Fury meter — press Space or the sustain pedal to blast the monster and deal ×2 damage for 10 s.</div>
        <div><b>🗺️ Map &amp; Relics.</b> Pick paths through Battles, Elites, Campfires, Treasure, and Shops. Defeat all 3 floor bosses to win bonus Crystals for permanent Camp upgrades!</div>
      </div>
    </details>`;

  $(app.screen, '[data-back]').addEventListener('click', () => app.show('home'));
  for (const btn of $$(app.screen, '[data-preset]')) {
    btn.addEventListener('click', () => {
      meta.presetId = btn.dataset.preset!;
      app.save();
      renderDungeon(app);
    });
  }
  $(app.screen, '[data-descend]').addEventListener('click', () => {
    const preset = presetById(meta.presetId);
    meta.activeRun = createRun(randomSeed(), preset.id, cloneSettings(preset.settings), meta);
    app.save();
    renderDungeon(app);
  });
  for (const btn of $$(app.screen, '[data-upgrade]')) {
    btn.addEventListener('click', () => {
      if (buyUpgrade(meta, btn.dataset.upgrade as (typeof UPGRADES)[number]['id'])) {
        app.audio.star(1);
        app.save();
        renderDungeon(app);
      }
    });
  }
}

function renderActiveRun(app: App, run: RunState): void {
  const floorDef = FLOORS[run.floor] ?? FLOORS[0];
  const hero = run.hero;
  const avail = new Set(availableNodes(run).map((n) => n.id));
  const hpPct = Math.round((hero.hp / hero.maxHp) * 100);

  app.screen.innerHTML = `
    <div class="screen-title">
      <button class="back" data-home>← Home</button>
      <h1>Floor ${run.floor + 1} / ${FLOOR_COUNT} · ${esc(floorDef.name)}</h1>
      <button class="btn danger" data-abandon style="margin-left:auto">Abandon run</button>
    </div>

    <section class="card dungeon-status">
      <div class="hero-hp-wrap">
        <div class="hp-label">❤️ HP <b>${hero.hp} / ${hero.maxHp}</b></div>
        <div class="hp-bar"><i style="width:${hpPct}%"></i></div>
      </div>
      <div class="status-pills">
        <span class="pill">🪙 ${hero.gold} Gold</span>
        <button class="btn potion-chip" data-use-potion ${hero.potions <= 0 || hero.hp >= hero.maxHp ? 'disabled' : ''} title="Heal ${POTION_HEAL} HP">
          🧪 ${hero.potions} / ${MAX_POTIONS}
        </button>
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

    <section class="card dungeon-map-wrap">
      ${renderMapSvg(run, avail)}
    </section>
    <div data-modal-host></div>`;

  $(app.screen, '[data-home]').addEventListener('click', () => app.show('home'));
  $(app.screen, '[data-use-potion]').addEventListener('click', () => {
    if (usePotion(hero)) {
      app.audio.heal();
      app.save();
      renderDungeon(app);
    }
  });

  const modalHost = $(app.screen, '[data-modal-host]');
  $(app.screen, '[data-abandon]').addEventListener('click', () => {
    showAbandonModal(app, run, modalHost);
  });

  for (const el of app.screen.querySelectorAll<SVGGElement>('.map-node.available')) {
    el.addEventListener('click', () => {
      const id = el.dataset.node!;
      const node = nodeById(run, id);
      if (!node) return;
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
      }
    });
  }

  const firstAvail = app.screen.querySelector<SVGElement>('.map-node.available');
  firstAvail?.scrollIntoView({ block: 'center', behavior: 'smooth' });

  if (run.pendingReward) {
    showRewardModal(app, run, modalHost);
  } else if (run.shopStock) {
    showShopModal(app, run, modalHost);
  }
}

function renderMapSvg(run: RunState, avail: Set<string>): string {
  const width = 400;
  const rowStep = 56;
  const padY = 44;
  const height = padY * 2 + ROWS_PER_FLOOR * rowStep;
  const coords = (node: MapNode): [number, number] => [
    50 + node.x * (width - 100),
    height - padY - node.row * rowStep,
  ];

  const edges: string[] = [];
  for (const row of run.map.rows) {
    for (const node of row) {
      const [x1, y1] = coords(node);
      for (const targetId of node.next) {
        const target = nodeById(run, targetId);
        if (!target) continue;
        const [x2, y2] = coords(target);
        const active =
          (run.currentNodeId === node.id && avail.has(target.id)) || (node.cleared && target.cleared);
        const cy = (y1 + y2) / 2;
        edges.push(
          `<path class="map-edge${active ? ' active' : ''}" d="M ${x1} ${y1} C ${x1} ${cy}, ${x2} ${cy}, ${x2} ${y2}" />`,
        );
      }
    }
  }

  const nodes: string[] = [];
  for (const row of run.map.rows) {
    for (const node of row) {
      const [cx, cy] = coords(node);
      const isAvail = avail.has(node.id);
      const isCurrent = run.currentNodeId === node.id;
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
      const r = node.type === 'boss' ? 24 : 18;
      const tip = node.monsterId
        ? `${NODE_LABEL[node.type]}: ${monsterById(node.monsterId).name}`
        : NODE_LABEL[node.type];
      nodes.push(`
        <g class="${cls}" data-node="${node.id}" transform="translate(${cx},${cy})">
          <title>${esc(tip)}</title>
          ${isAvail ? `<circle class="pulse-ring" r="${r + 6}" />` : ''}
          <circle class="node-bg" r="${r}" />
          <text class="node-icon" text-anchor="middle" dominant-baseline="central" font-size="${node.type === 'boss' ? 22 : 16}">${NODE_ICON[node.type]}</text>
          ${node.cleared ? `<text class="node-check" x="${r * 0.65}" y="${-r * 0.65}" text-anchor="middle" dominant-baseline="central">✓</text>` : ''}
        </g>`);
    }
  }

  return `<svg class="dungeon-map" viewBox="0 0 ${width} ${height}" aria-label="Dungeon map">${edges.join('')}${nodes.join('')}</svg>`;
}

function showRewardModal(app: App, run: RunState, host: HTMLElement): void {
  const reward = run.pendingReward;
  if (!reward) return;

  const finishClaim = (relicId: (typeof reward.relicChoices)[number] | null) => {
    const res = claimReward(run, relicId);
    if (res === 'victory') {
      const summary = endRun(app.profile.dungeon, run, 'victory');
      unlockMetaAchievements(app);
      app.save();
      renderDungeon(app, summary);
    } else {
      app.save();
      renderDungeon(app);
    }
  };

  host.innerHTML = `
    <div class="overlay dungeon-modal">
      <div class="panel">
        <h2>${esc(reward.title)}</h2>
        <div class="reward-loot">
          ${reward.gold ? `<span class="pill">🪙 +${reward.gold} Gold</span>` : ''}
          ${reward.potion ? `<span class="pill">🧪 +1 Healing Potion</span>` : ''}
          ${reward.xp ? `<span class="pill">✨ +${reward.xp} XP</span>` : ''}
        </div>
        ${
          reward.relicChoices.length
            ? `<p class="muted">Choose a relic to keep for this run:</p>
               <div class="relic-choices">
                 ${reward.relicChoices
                   .map((id) => {
                     const r = relicById(id);
                     return `
                       <button class="relic-card" data-pick-relic="${r.id}">
                         <span class="icon">${r.icon}</span>
                         <div>
                           <div class="name">${esc(r.name)} <span class="rarity ${r.rarity}">${r.rarity}</span></div>
                           <div class="desc">${esc(r.description)}</div>
                         </div>
                       </button>`;
                   })
                   .join('')}
               </div>
               <button class="btn" data-skip>Skip relic</button>`
            : '<button class="btn primary big" data-skip>Continue ▶</button>'
        }
      </div>
    </div>`;

  for (const btn of $$(host, '[data-pick-relic]')) {
    btn.addEventListener('click', () => {
      app.audio.star(2);
      finishClaim(btn.dataset.pickRelic as (typeof reward.relicChoices)[number]);
    });
  }
  $(host, '[data-skip]').addEventListener('click', () => finishClaim(null));
}

function showRestModal(app: App, run: RunState, node: MapNode, host: HTMLElement): void {
  const healAmt = Math.round(run.hero.maxHp * 0.3);
  host.innerHTML = `
    <div class="overlay dungeon-modal">
      <div class="panel">
        <h2>🔥 Campfire</h2>
        <p class="muted">Take a moment by the warm embers. Choose one action:</p>
        <button class="btn primary" data-heal>❤️ Rest · Heal +${healAmt} HP (${run.hero.hp}/${run.hero.maxHp})</button>
        <button class="btn" data-train>💪 Train · +8 Max HP (and heal 8)</button>
      </div>
    </div>`;

  $(host, '[data-heal]').addEventListener('click', () => {
    rest(run, node.id, 'heal');
    app.audio.heal();
    app.save();
    renderDungeon(app);
  });
  $(host, '[data-train]').addEventListener('click', () => {
    rest(run, node.id, 'train');
    app.audio.star(1);
    app.save();
    renderDungeon(app);
  });
}

function showShopModal(app: App, run: RunState, host: HTMLElement): void {
  const stock = run.shopStock;
  if (!stock) return;

  host.innerHTML = `
    <div class="overlay dungeon-modal">
      <div class="panel shop-panel">
        <h2>🛒 Dungeon Merchant</h2>
        <div class="reward-loot">
          <span class="pill">🪙 ${run.hero.gold} Gold</span>
          <span class="pill">🧪 ${run.hero.potions} / ${MAX_POTIONS} Potions</span>
        </div>
        <div class="relic-choices">
          ${stock.relics
            .map((id) => {
              const r = relicById(id);
              const sold = stock.sold.includes(id);
              const canBuy = !sold && run.hero.gold >= r.price;
              return `
                <button class="relic-card" data-buy-relic="${r.id}" ${canBuy ? '' : 'disabled'}>
                  <span class="icon">${r.icon}</span>
                  <div>
                    <div class="name">${esc(r.name)}</div>
                    <div class="desc">${esc(r.description)}</div>
                  </div>
                  <span class="price">${sold ? 'SOLD' : `🪙 ${r.price}`}</span>
                </button>`;
            })
            .join('')}
          <button class="relic-card" data-buy-potion ${run.hero.potions >= MAX_POTIONS || run.hero.gold < POTION_PRICE ? 'disabled' : ''}>
            <span class="icon">🧪</span>
            <div>
              <div class="name">Healing Potion</div>
              <div class="desc">Restores ${POTION_HEAL} HP during a fight or on the map.</div>
            </div>
            <span class="price">${run.hero.potions >= MAX_POTIONS ? 'FULL' : `🪙 ${POTION_PRICE}`}</span>
          </button>
        </div>
        <button class="btn primary" data-leave>Leave shop ▶</button>
      </div>
    </div>`;

  for (const btn of $$(host, '[data-buy-relic]')) {
    btn.addEventListener('click', () => {
      if (buyRelic(run, btn.dataset.buyRelic as (typeof stock.relics)[number])) {
        app.audio.star(1);
        app.save();
        renderDungeon(app);
      }
    });
  }
  $(host, '[data-buy-potion]').addEventListener('click', () => {
    if (buyPotion(run)) {
      app.audio.heal();
      app.save();
      renderDungeon(app);
    }
  });
  $(host, '[data-leave]').addEventListener('click', () => {
    leaveShop(run);
    app.save();
    renderDungeon(app);
  });
}

function showAbandonModal(app: App, run: RunState, host: HTMLElement): void {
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
    const summary = endRun(app.profile.dungeon, run, 'abandoned');
    app.save();
    renderDungeon(app, summary);
  });
  $(host, '[data-cancel-abandon]').addEventListener('click', () => {
    host.innerHTML = '';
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
    difficulty: presetById('beginner').settings,
    mode: 'wait',
    bars: null,
    useHealth: false,
    tempoRamp: false,
    seed: null,
    timed: false,
  };
  for (const id of ['dungeon-boss', 'dungeon-victory']) {
    const a = achievementById(id);
    if (a && !app.profile.achievements[a.id] && a.check({ summary: dummySummary, spec: dummySpec, profile: app.profile })) {
      app.profile.achievements[a.id] = now;
      app.toast(a.icon, `Achievement: ${a.name}`, a.description);
    }
  }
}
