import { heroClassById } from '../dungeon/classes';
import { eventById } from '../dungeon/events';
import { MAX_ITEMS, itemById } from '../dungeon/items';
import { syncMetaUnlocks } from '../dungeon/meta';
import { type BiomeId, biomesForAct, monsterById } from '../dungeon/monsters';
import { type RelicId, relicById } from '../dungeon/relics';
import { computeResonance } from '../dungeon/resonance';
import {
  FLOOR_COUNT,
  MAX_POTIONS,
  type MapNode,
  POTION_HEAL,
  type RunState,
  type RunSummary,
  buyFightItem,
  buyPotion,
  buyRelic,
  claimReward,
  closeEvent,
  endRun,
  itemShopPrice,
  leaveShop,
  nodeById,
  potionShopPrice,
  relicShopPrice,
  resolveEvent,
  rest,
  shopDiscountFor,
} from '../dungeon/run';
import { createRng, randomSeed } from '../music/rng';
import type { App } from './app';
import { type PromptEntry, mountNoteChoices, setDungeonCleanup, unlockMetaAchievements } from './dungeonShared';
import { $, $$, esc } from './html';

export function showRewardModal(
  app: App,
  run: RunState,
  host: HTMLElement,
  refresh: (summary?: RunSummary) => void,
): void {
  const reward = run.pendingReward;
  if (!reward) return;

  const finishClaim = (relicId: RelicId | null) => {
    const current = run.currentNodeId ? nodeById(run, run.currentNodeId) : undefined;
    if (current?.type === 'boss' && run.floor < FLOOR_COUNT - 1) {
      showBiomePortalModal(app, run, host, relicId, refresh);
      return;
    }
    const res = claimReward(run, relicId, app.profile.dungeon);
    if (res === 'victory') {
      const resonance = computeResonance(app.profile);
      const summary = endRun(app.profile.dungeon, run, 'victory', resonance);
      syncMetaUnlocks(app.profile.dungeon, resonance);
      unlockMetaAchievements(app);
      app.save();
      refresh(summary);
    } else {
      app.save();
      refresh();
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

export function showBiomePortalModal(
  app: App,
  run: RunState,
  host: HTMLElement,
  chosenRelicId: RelicId | null,
  refresh: (summary?: RunSummary) => void,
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
      refresh();
    };
    btn.addEventListener('click', enterBiome);
    entries.push({ key: `biome:${biomeId}`, onSelect: enterBiome });
  }

  mountNoteChoices(app, host, run.difficulty, entries);
}

export function showRestModal(
  app: App,
  run: RunState,
  node: MapNode,
  host: HTMLElement,
  refresh: (summary?: RunSummary) => void,
): void {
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
    refresh();
  };
  const pickTrain = () => {
    rest(run, node.id, 'train', meta);
    app.audio.star(1);
    app.save();
    refresh();
  };

  $(host, '[data-heal]').addEventListener('click', pickHeal);
  $(host, '[data-train]').addEventListener('click', pickTrain);

  mountNoteChoices(app, host, run.difficulty, [
    { key: 'heal', onSelect: pickHeal },
    { key: 'train', onSelect: pickTrain },
  ]);
}

export function showEventModal(
  app: App,
  run: RunState,
  host: HTMLElement,
  refresh: (summary?: RunSummary) => void,
): void {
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
          refresh();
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
      refresh();
    };
    $(host, '[data-ev-done]').addEventListener('click', done);
    mountNoteChoices(app, host, run.difficulty, [{ key: 'ev-done', onSelect: done }], { onPedal: done });
  }
}

export function showShopModal(
  app: App,
  run: RunState,
  host: HTMLElement,
  refresh: (summary?: RunSummary) => void,
): void {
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
        refresh();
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
        refresh();
      }
    };
    btn.addEventListener('click', buy);
    if (!(btn as HTMLButtonElement).disabled) entries.push({ key: `buyitem:${id}`, onSelect: buy });
  }

  const getPotion = () => {
    if (buyPotion(run, meta)) {
      app.audio.heal();
      app.save();
      refresh();
    }
  };
  $(host, '[data-buy-potion]').addEventListener('click', getPotion);
  if (canBuyPotion) entries.push({ key: 'potion', onSelect: getPotion });

  const leave = () => {
    leaveShop(run);
    app.save();
    refresh();
  };
  $(host, '[data-leave]').addEventListener('click', leave);
  entries.push({ key: 'leave', onSelect: leave });

  mountNoteChoices(app, host, run.difficulty, entries);
}

export function showAbandonModal(
  app: App,
  run: RunState,
  host: HTMLElement,
  refresh: (summary?: RunSummary) => void,
): void {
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
    refresh(summary);
  });
  $(host, '[data-cancel-abandon]').addEventListener('click', () => {
    refresh();
  });
}
