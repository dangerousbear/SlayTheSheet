import { heroClassById } from '../dungeon/classes';
import { itemById } from '../dungeon/items';
import { monsterById } from '../dungeon/monsters';
import { relicById } from '../dungeon/relics';
import { computeResonance } from '../dungeon/resonance';
import {
  FLOOR_COUNT,
  MAX_POTIONS,
  type MapNode,
  type NodeType,
  POTION_HEAL,
  type RunState,
  type RunSummary,
  availableNodes,
  combatOptionsFor,
  describeFightMusic,
  fightDifficulty,
  monsterFightDifficulty,
  monsterHpScale,
  nodeById,
  openEvent,
  openShop,
  reachableFrom,
  runBiome,
  runBoss,
  runWorld,
  useFightItem,
  usePotion,
  visitTreasure,
} from '../dungeon/run';
import type { NotePrompt } from '../music/notePrompt';
import { createRng, randomSeed } from '../music/rng';
import { type SharedStaffNote, renderSharedMapStaff } from '../render/miniStaff';
import { drawMonster } from '../render/monsterArt';
import type { App } from './app';
import { renderCamp, renderSummary } from './dungeonCamp';
import { showAbandonModal, showEventModal, showRestModal, showRewardModal, showShopModal } from './dungeonModals';
import {
  LEGEND_TYPES,
  NODE_ICON,
  NODE_LABEL,
  type PromptEntry,
  clearPromptCleanup,
  mountNoteChoices,
  nodeDetail,
  renderSpriteCanvas,
} from './dungeonShared';
import { $, $$, esc } from './html';

export function renderDungeon(app: App, summary?: RunSummary): void {
  clearPromptCleanup();
  const refresh = (nextSummary?: RunSummary) => renderDungeon(app, nextSummary);
  if (summary) {
    renderSummary(app, summary, refresh);
    return;
  }
  const run = app.profile.dungeon.activeRun;
  if (!run) {
    renderCamp(app, refresh);
    return;
  }
  renderActiveRun(app, run, refresh);
}

function renderActiveRun(app: App, run: RunState, refresh: (summary?: RunSummary) => void): void {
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
      refresh();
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
        refresh();
      }
    });
  }
  app.screen.querySelector('[data-side-midi-retry]')?.addEventListener('click', () => {
    void app.midi.retry().then((ok) => {
      if (ok) refresh();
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
      refresh();
    } else if (node.type === 'rest') {
      showRestModal(app, run, node, modalHost, refresh);
    } else if (node.type === 'shop') {
      openShop(run, node.id, createRng(randomSeed()));
      app.save();
      refresh();
    } else if (node.type === 'event') {
      openEvent(run, node.id);
      app.save();
      refresh();
    }
  };

  $(app.screen, '[data-abandon]').addEventListener('click', () => {
    showAbandonModal(app, run, modalHost, refresh);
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
    showRewardModal(app, run, modalHost, refresh);
  } else if (run.shopStock) {
    showShopModal(app, run, modalHost, refresh);
  } else if (run.activeEvent) {
    showEventModal(app, run, modalHost, refresh);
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
    .map((n) => {
      const r = availCoords.find((a) => a.node.id === n.node.id)?.r ?? maxR;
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
