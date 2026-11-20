import { ACHIEVEMENTS } from '../game/achievements';
import { noteMastery } from '../game/mastery';
import { levelFromXp } from '../game/progression';
import { ALL_STAGES, totalStars } from '../game/stages';
import { isBlackKey, midiLabel } from '../music/theory';
import type { App } from './app';
import { $, esc, formatDuration } from './html';

export function renderStats(app: App): void {
  const p = app.profile;
  const level = levelFromXp(p.xp);
  const unlocked = ACHIEVEMENTS.filter((a) => p.achievements[a.id]).length;
  const tracked = Object.values(p.noteStats);
  const mastered = tracked.filter((s) => noteMastery(s) >= 0.8).length;

  app.screen.innerHTML = `
    <div class="screen-title"><button class="back" data-back>← Back</button><h1>Progress</h1></div>
    <div class="stats-top">
      <div class="stat"><div class="value">Lv ${level.level}</div><div class="label">${esc(level.title)} · ${p.xp.toLocaleString()} XP</div></div>
      <div class="stat"><div class="value">${p.totals.notesHit.toLocaleString()}</div><div class="label">Notes played · ${p.totals.chordsHit} chords</div></div>
      <div class="stat"><div class="value">${totalStars(p.stageStars)} / ${ALL_STAGES.length * 3}</div><div class="label">Campaign stars</div></div>
      <div class="stat"><div class="value">🔥 ${p.streak.count}</div><div class="label">Day streak · best ${p.streak.best}</div></div>
      <div class="stat"><div class="value">${formatDuration(p.totals.playTimeMs)}</div><div class="label">Time played · ${p.totals.sessions} sessions</div></div>
      <div class="stat"><div class="value">${mastered}</div><div class="label">Notes mastered</div></div>
      <div class="stat"><div class="value">${p.totals.perfects.toLocaleString()}</div><div class="label">Perfect hits</div></div>
      <div class="stat"><div class="value">${unlocked} / ${ACHIEVEMENTS.length}</div><div class="label">Achievements</div></div>
    </div>
    <section class="card heatmap-wrap">
      <h2>Note mastery</h2>
      <p class="muted" style="margin:6px 0 0">Every note you read is tracked for accuracy and speed. Weak notes appear more often in practice until they turn green.</p>
      <canvas class="heatmap"></canvas>
      <div class="legend">
        <span><i style="background:#3a3456"></i>Not seen yet</span>
        <span><i style="background:hsl(0,70%,52%)"></i>Struggling</span>
        <span><i style="background:hsl(50,80%,50%)"></i>Getting there</span>
        <span><i style="background:hsl(130,60%,45%)"></i>Mastered</span>
        <span data-tip style="margin-left:auto">Hover a key for details</span>
      </div>
    </section>
    <section class="card">
      <h2>Achievements</h2>
      <div class="achievements">
        ${ACHIEVEMENTS.map(
          (a) => `
          <div class="achievement${p.achievements[a.id] ? '' : ' locked'}">
            <span class="icon">${a.icon}</span>
            <div><div class="name">${esc(a.name)}</div><div class="desc">${esc(a.description)}</div></div>
          </div>`,
        ).join('')}
      </div>
    </section>`;

  $(app.screen, '[data-back]').addEventListener('click', () => app.show('home'));
  drawHeatmap(app, $(app.screen, '.heatmap') as HTMLCanvasElement, $(app.screen, '[data-tip]'));
}

function drawHeatmap(app: App, canvas: HTMLCanvasElement, tip: HTMLElement): void {
  const stats = app.profile.noteStats;
  const seen = Object.keys(stats).map(Number);
  const low = Math.floor(Math.min(36, ...seen) / 12) * 12;
  const high = Math.ceil(Math.max(96, ...seen) / 12) * 12;
  const keys: { midi: number; x: number; y: number; w: number; h: number; black: boolean }[] = [];

  const draw = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    keys.length = 0;
    const whites: number[] = [];
    for (let m = low; m <= high; m++) if (!isBlackKey(m)) whites.push(m);
    const kw = rect.width / whites.length;
    whites.forEach((midi, i) => keys.push({ midi, x: i * kw, y: 0, w: kw, h: rect.height, black: false }));
    for (let m = low; m <= high; m++) {
      if (!isBlackKey(m)) continue;
      const i = whites.indexOf(m - 1);
      keys.push({ midi: m, x: (i + 1) * kw - kw * 0.3, y: 0, w: kw * 0.6, h: rect.height * 0.6, black: true });
    }
    const colorOf = (midi: number, black: boolean) => {
      const stat = stats[midi];
      if (!stat) return black ? '#26213d' : '#3a3456';
      const m = noteMastery(stat);
      return `hsl(${Math.round(m * 130)}, ${black ? 55 : 65}%, ${black ? 38 : 50}%)`;
    };
    for (const k of keys.filter((k) => !k.black)) {
      ctx.fillStyle = colorOf(k.midi, false);
      ctx.beginPath();
      ctx.roundRect(k.x + 1, k.y, k.w - 2, k.h, [0, 0, 4, 4]);
      ctx.fill();
      if (k.midi % 12 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.font = `600 ${Math.min(11, kw * 0.5)}px system-ui`;
        ctx.textAlign = 'center';
        ctx.fillText(midiLabel(k.midi), k.x + k.w / 2, k.h - 6);
      }
    }
    for (const k of keys.filter((k) => k.black)) {
      ctx.fillStyle = colorOf(k.midi, true);
      ctx.strokeStyle = '#0d0a1e';
      ctx.beginPath();
      ctx.roundRect(k.x, k.y, k.w, k.h, [0, 0, 3, 3]);
      ctx.fill();
      ctx.stroke();
    }
  };

  canvas.addEventListener('mousemove', (event) => {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const hit = (k: (typeof keys)[number]) => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h;
    const key = keys.find((k) => k.black && hit(k)) ?? keys.find((k) => !k.black && hit(k));
    if (!key) return;
    const stat = stats[key.midi];
    tip.textContent = stat
      ? `${midiLabel(key.midi)} — seen ${stat.seen}×, ${Math.round((stat.correct / stat.seen) * 100)}% first try${
          stat.rt !== null ? `, ~${(stat.rt / 1000).toFixed(1)} s to read` : ''
        } · mastery ${Math.round(noteMastery(stat) * 100)}%`
      : `${midiLabel(key.midi)} — not seen yet`;
  });
  draw();
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  app.onLeave(() => observer.disconnect());
}
