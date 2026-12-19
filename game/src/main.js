// main.js — the loop and the states: title, briefing, play, win, lose.
// ?shot=title|play|alarm|win|lose jumps straight to a state for screenshots,
// and ?seed= makes every random choice deterministic.

import { LEVELS, TILE, parseLevel } from './levels.js';
import { makeGuard, updateGuard, raiseAlarm, stunGuardsInRadius, applySuspicionContagion, alarmEscalation, ALARM, PATROL } from './guard.js';
import { makePlayer, updatePlayer, throwWhistle, tryCloak, placeBomb, tryDash, useFlashbang, tryBarrier, isBarriered, BOMB_RADIUS, BOMB_STUN, FLASHBANG_RADIUS, FLASHBANG_STUN } from './player.js';
import { makeEffects, ripple, floater, alarmFlash, updateEffects, seedEmbers } from './effects.js';
import { makeRenderer, WORLD_W } from './render.js';

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const seed = Number(params.get('seed') ?? '1');
let rngState = seed >>> 0 || 1;
function rng() {
  // mulberry32: deterministic per seed
  rngState |= 0;
  rngState = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const canvas = document.getElementById('game');
const renderer = makeRenderer(canvas);
const fx = makeEffects();
seedEmbers(fx, 30);

let state = null;
let levelIndex = 0;
let stats = { time: 0, alarms: 0 };
const input = { up: false, down: false, left: false, right: false, sneak: false, run: false };

function loadLevel(i) {
  levelIndex = i;
  const level = LEVELS[i];
  const parsed = parseLevel(level);
  const blockers = new Set(parsed.walls.map((w) => w.y * 1000 + w.x));
  const shadows = new Set(parsed.shadows.map((s) => s.y * 1000 + s.x));
  state = {
    scene: 'play',
    levelName: level.name,
    walls: parsed.walls,
    blockers,
    shadows,
    exit: parsed.exit,
    gems: parsed.gems,
    guards: level.guards.map(makeGuard),
    patrols: level.guards.map((g) => g.waypoints),
    player: makePlayer(parsed.spawn),
    bombs: [],
    fx,
    time: 0,
    frozen: false,
  };
  state.player.whistles = level.whistles;
  document.getElementById('status').textContent = `${level.name}: ${level.hint}`;
}

function startGame() {
  stats = { time: 0, alarms: 0, barriers: 0 };
  loadLevel(0);
}

function finishLevel() {
  stats.time += state.time;
  if (levelIndex + 1 < LEVELS.length) {
    loadLevel(levelIndex + 1);
  } else {
    const rank = stats.alarms === 0 && stats.time < 100 ? 'S' : stats.alarms === 0 ? 'A' : stats.alarms <= 2 ? 'B' : 'C';
    state = {
      scene: 'win',
      fx,
      stats: { ...stats, rank },
      levelName: 'The Getaway',
    };
    document.getElementById('status').textContent = 'Heist complete.';
  }
}

function getCaught() {
  state = {
    scene: 'lose',
    fx,
    stats,
    levelName: LEVELS[levelIndex].name,
  };
  document.getElementById('status').textContent = 'Caught. Press Enter to retry.';
}

// ---- shot states: deterministic tableaus for the screenshots ----
function setupShot() {
  if (shot === 'title' || shot === 'win' || shot === 'lose') {
    if (shot === 'title') {
      state = { scene: 'title', fx, levelName: '' };
    } else {
      stats = { time: 187.4, alarms: shot === 'win' ? 1 : 2, rank: 'A', barriers: shot === 'win' ? 1 : 0 };
      state = shot === 'win'
        ? { scene: 'win', fx, stats: { ...stats, rank: 'A' }, levelName: 'The Getaway' }
        : { scene: 'lose', fx, stats, levelName: 'The Vault' };
    }
    return;
  }
  loadLevel(0);
  const p = state.player;
  p.x = 9 * TILE;
  p.y = 9.6 * TILE;
  p.crouch = true;
  p.cloakUntil = 999999; // cover shot: tunjukkan efek ngambang
  state.bombs.push({ x: 12.5 * TILE, y: 9.6 * TILE, t0: -100, t1: 60, exploded: false }); // cover shot: tunjukkan bom
  // cover shot: tunjukkan efek sistem bom -> guard terkunci (abu-abu + "z")
  let stunned = state.guards[0];
  let best = Infinity;
  for (const g of state.guards) {
    const d = Math.hypot(g.x - 12.5 * TILE, g.y - 9.6 * TILE);
    if (d < best) { best = d; stunned = g; }
  }
  stunned.stunnedUntil = 999999;
  if (shot === 'play') {
    // cover shot: one live guard still sweeps a cone at the player
    const live = state.guards.find((g) => g !== stunned);
    if (live) {
      live.state = PATROL;
      live.suspicion = 0;
      live.heading = Math.atan2(p.y - live.y, p.x - live.x);
    }
    // cover shot: tunjukkan dash (garis kecepatan) — pemain dibekukan di crate di sebelah timur
    state.walls.push({ x: 10, y: 9, kind: 'C' });
    state.blockers.add(9 * 1000 + 10);
    p.dashUntil = 999999;
    p.dashDir = { x: 1, y: 0 };
  }
  if (shot === 'alarm') {
    p.x = 8.2 * TILE;
    p.y = 7.4 * TILE;
    const g = state.guards[1];
    g.x = 10.5 * TILE;
    g.y = 8.2 * TILE;
    g.heading = Math.PI * 1.05;
    g.state = ALARM;
    g.suspicion = 100;
    g.lastSeen = { x: p.x, y: p.y };
    // koordinasi: satu garda alarm, garda lain ikut curiga (amber) — sebaran alarm
    const other = state.guards.find((og) => og !== g);
    if (other) { other.state = 'suspicious'; other.suspicion = 60; }
    alarmFlash(fx, p.x, p.y);
    floater(fx, g.x, g.y - 34, '!', '#ff5a4a');
  } else {
    // a tense near-miss: the doorkeeper's beam sweeping toward the crate you hide behind
    const g = state.guards[0];
    g.x = 12.4 * TILE;
    g.y = 8.1 * TILE;
    g.heading = Math.PI * 0.72;
    g.suspicion = 38;
    floater(fx, p.x, p.y - 26, 'stay low…', '#8fe8ff');
    ripple(fx, p.x + 14, p.y + 16, 'rgba(120, 220, 255,', 26);
  }
  if (shot === 'play' || shot === 'alarm') p.barrierUntil = 999999; // tampilkan efek barrier di shot
  state.frozen = true; // hold the tableau still
}

// ---- input ----
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'arrowup' || k === 'w') input.up = true;
  if (k === 'arrowdown' || k === 's') input.down = true;
  if (k === 'arrowleft' || k === 'a') input.left = true;
  if (k === 'arrowright' || k === 'd') input.right = true;
  if (k === 'shift') input.sneak = true;
  if (k === 'q') {
    if (state.scene === 'play' && tryCloak(state.player, state.time)) {
      ripple(fx, state.player.x, state.player.y, 'rgba(143, 232, 255,', 40);
      floater(fx, state.player.x, state.player.y - 24, 'CLOAK', '#8fe8ff');
    }
  }
  if (k === 'f') {
    if (state.scene === 'play') {
      const b = placeBomb(state.player, state.time);
      if (b) {
        state.bombs.push(b);
        ripple(fx, b.x, b.y, 'rgba(255, 120, 60,', 30);
        floater(fx, b.x, b.y - 18, 'BOMB', '#ff9a5a');
      }
    }
  }
  if (k === ' ') {
    if (state.scene === 'play') {
      let dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      let dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
      if (dx === 0 && dy === 0) {
        dx = Math.cos(state.player.heading);
        dy = Math.sin(state.player.heading);
      }
      if (tryDash(state.player, state.time, { x: dx, y: dy })) {
        ripple(fx, state.player.x, state.player.y, 'rgba(180, 230, 255,', 60);
        floater(fx, state.player.x, state.player.y - 22, 'DASH', '#bfe9ff');
      }
    }
  }
  if (k === 'g') {
    if (state.scene === 'play') {
      const f = useFlashbang(state.player, state.time);
      if (f) {
        stunGuardsInRadius(state.guards, f.x, f.y, state.time, FLASHBANG_RADIUS, FLASHBANG_STUN);
        ripple(fx, f.x, f.y, 'rgba(255, 240, 200,', 130);
        floater(fx, f.x, f.y - 30, 'FLASHBANG', '#fff2c0');
      }
    }
  }
  if (k === 'e') {
    if (state.scene === 'play' && tryBarrier(state.player, state.time)) {
      stats.barriers = (stats.barriers ?? 0) + 1;
      ripple(fx, state.player.x, state.player.y, 'rgba(120, 220, 255,', 80);
      floater(fx, state.player.x, state.player.y - 30, 'BARRIER', '#9fe8ff');
    }
  }
  if (k === 'enter') {
    if (state.scene === 'title') startGame();
    else if (state.scene === 'lose') loadLevel(levelIndex);
    else if (state.scene === 'win') { state = { scene: 'title', fx, levelName: '' }; }
  }
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'arrowup' || k === 'w') input.up = false;
  if (k === 'arrowdown' || k === 's') input.down = false;
  if (k === 'arrowleft' || k === 'a') input.left = false;
  if (k === 'arrowright' || k === 'd') input.right = false;
  if (k === 'shift') input.sneak = false;
});
canvas.addEventListener('mousedown', (e) => {
  if (state.scene !== 'play') { startGame(); return; }
  const w = renderer.toWorld(e.clientX, e.clientY);
  throwWhistle(state.player, w.x, w.y, WORLD_W / 2);
});

// ---- the loop ----
let last = performance.now();
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  updateEffects(fx, dt);

  if (state.scene === 'play') {
    state.time += dt;
    const esc = alarmEscalation(state.guards);
    const res = updatePlayer(state.player, dt, input, state.blockers, state.shadows, state.time);
    if (res.stepped && res.noise > 0) {
      ripple(fx, state.player.x, state.player.y, 'rgba(143, 232, 255,', res.noise / 3);
      for (const g of state.guards) {
        if (Math.hypot(g.x - state.player.x, g.y - state.player.y) < res.noise && g.state !== ALARM) {
          g.suspicion = Math.max(g.suspicion, 30);
          g.lastSeen = { x: state.player.x, y: state.player.y };
        }
      }
    }
    // whistle chirps pull guards
    for (const d of state.player.darts) {
      if (d.t >= 1 && d.chirp > 0 && d.pulse <= 0) {
        d.pulse = 0.5;
        ripple(fx, d.x1, d.y1, 'rgba(255, 215, 106,', 70);
        for (const g of state.guards) {
          if (Math.hypot(g.x - d.x1, g.y - d.y1) < TILE * 8) {
            g.suspicion = Math.max(g.suspicion, 55);
            g.lastSeen = { x: d.x1, y: d.y1 };
            if (g.state !== ALARM) g.state = 'suspicious';
          }
        }
      }
    }
    for (const g of state.guards) {
      const out = updateGuard(g, dt, state.player, {
        frozen: state.frozen,
        now: state.time,
        alarmSpeedMul: esc.speedMul,
        drainMul: esc.drainMul,
        barriered: isBarriered(state.player, state.time),
        onAlarm: (gg) => {
          stats.alarms++;
          alarmFlash(fx, gg.x, gg.y);
          floater(fx, gg.x, gg.y - 34, '!', '#ff5a4a');
          raiseAlarm(state.guards, gg, () => {});
        },
        onCaught: () => { if (state.scene === 'play') getCaught(); },
      });
      if (out.ripple) ripple(fx, g.x, g.y, 'rgba(200, 210, 230,', 34);
    }
    // koordinasi: garda yang curiga bikin garda sekitar ikut curiga
    applySuspicionContagion(state.guards, dt);
    // bombs: detonate setelah fuse, mengunci guard di radiusnya
    for (const b of state.bombs) {
      if (!b.exploded && state.time >= b.t1) {
        b.exploded = true;
        stunGuardsInRadius(state.guards, b.x, b.y, state.time, BOMB_RADIUS, BOMB_STUN);
        ripple(fx, b.x, b.y, 'rgba(255, 140, 80,', 120);
        alarmFlash(fx, b.x, b.y);
        floater(fx, b.x, b.y - 40, 'BOOM', '#ffb060');
      }
    }
    // gem pickup
    for (const gem of state.gems) {
      if (!gem.taken && Math.hypot(gem.x - state.player.x, gem.y - state.player.y) < TILE * 0.6) {
        gem.taken = true;
        state.player.hasGem = true;
        floater(fx, gem.x, gem.y - 18, 'GEM SECURED', '#7fe3ff');
        ripple(fx, gem.x, gem.y, 'rgba(127, 227, 255,', 70);
        document.getElementById('status').textContent = 'Gem secured — reach the EXIT.';
      }
    }
    // exit
    if (state.player.hasGem && Math.hypot(state.exit.x - state.player.x, state.exit.y - state.player.y) < TILE * 0.6) {
      finishLevel();
    }
  }

  renderer.draw(state);
  window.__game = state; // debug handle for the automated smoke test
  requestAnimationFrame(tick);
}

if (shot) {
  setupShot();
  if (params.get('pause') === '0') state.frozen = false;
} else {
  state = { scene: 'title', fx, levelName: '' };
  document.getElementById('status').textContent = 'Umbra Shift: press Enter to begin.';
}
requestAnimationFrame(tick);
