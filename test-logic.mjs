// Headless logic test: no browser, no graphics. Exercises the game's systems
// (levels, vision, guards, suspicion, alarm, catch, sneak-in-shadow, whistles).
// Run: node test-logic.mjs
import assert from 'node:assert/strict';

import { LEVELS, TILE, parseLevel } from './game/src/levels.js';
import { makeGuard, updateGuard, raiseAlarm, stunGuardsInRadius, applySuspicionContagion, alarmEscalation, ALARM, SUSPICIOUS, PATROL } from './game/src/guard.js';
import { makePlayer, updatePlayer, throwWhistle, tryCloak, placeBomb, tryDash, isDashing, useFlashbang, tryBarrier, isBarriered, isCloaked, BOMB_RADIUS, BOMB_STUN, FLASHBANG_RADIUS, FLASHBANG_STUN, DASH_COOLDOWN, SNEAK_SPEED } from './game/src/player.js';
import { coneFactor, lineOfSight, clippedCone } from './game/src/vision.js';

const HALF_WORLD = 640; // mousedown throw radius (render.js WORLD_W / 2)

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  FAIL ${name}: ${err.message}`);
  }
}

const setup = (levelIndex) => {
  const level = LEVELS[levelIndex];
  const parsed = parseLevel(level);
  const blockers = new Set(parsed.walls.map((w) => w.y * 1000 + w.x));
  const shadows = new Set(parsed.shadows.map((s) => s.y * 1000 + s.x));
  return { level, parsed, blockers, shadows };
};

// --- levels ---
test('all rows are 32 wide and patrol legs are clear', () => {
  for (const lv of LEVELS) {
    lv.grid.forEach((row, y) => assert.equal(row.length, 32, `${lv.name} row ${y}`));
    const block = (x, y) => {
      const ch = (lv.grid[y] || '')[x];
      return ch === '#' || ch === 'W' || ch === 'C';
    };
    for (const g of lv.guards) {
      for (let w = 0; w < g.waypoints.length; w++) {
        const a = g.waypoints[w];
        const b = g.waypoints[(w + 1) % g.waypoints.length];
        for (let s = 0; s <= 40; s++) {
          const x = a[0] + ((b[0] - a[0]) * s) / 40;
          const y = a[1] + ((b[1] - a[1]) * s) / 40;
          assert.equal(block(Math.round(x), Math.round(y)), false, `L${lv.name} guard leg crosses (${x | 0},${y | 0})`);
        }
      }
      for (const wp of g.waypoints) assert.equal((lv.grid[wp[1]] || '')[wp[0]], '.', 'waypoint on non-floor');
    }
    const flat = lv.grid.join('');
    assert.ok(flat.includes('P') && flat.includes('E') && flat.includes('G'), 'missing P/E/G');
  }
});

test('parsed level 1 has spawn, exit, two gems, walls, shadows', () => {
  const { parsed } = setup(0);
  assert.ok(parsed.spawn && parsed.exit && parsed.gems.length === 2);
  assert.ok(parsed.walls.length > 20 && parsed.shadows.length > 10);
  assert.equal(parsed.gems[0].taken, false);
});

test('line of sight is blocked by a wall', () => {
  const { blockers } = setup(0);
  assert.equal(lineOfSight(40, 200, 200, 200, blockers), true); // along a lit corridor
  assert.equal(lineOfSight(11.5 * TILE, 3 * TILE, 11.5 * TILE, 8 * TILE, blockers), false); // through the wall
});

test('cones clip before blockers (no vertex inside a blocker) on many configs', () => {
  for (const L of LEVELS) {
    const parsed = parseLevel(L);
    const blockers = new Set(parsed.walls.map((w) => w.y * 1000 + w.x));
    for (let gx = 1; gx < 31; gx += 3) for (let gy = 1; gy < 17; gy += 3) {
      if (blockers.has(gy * 1000 + gx)) continue;
      for (let h = 0; h < Math.PI * 2; h += 0.6) {
        const pts = clippedCone({ x: gx * TILE + TILE / 2, y: gy * TILE + TILE / 2, heading: h }, blockers);
        for (const p of pts.slice(1)) {
          const tx = Math.floor(p.x / TILE);
          const ty = Math.floor(p.y / TILE);
          assert.equal(blockers.has(ty * 1000 + tx), false, `cone vertex inside blocker near (${tx},${ty})`);
        }
      }
    }
  }
});

test('sneaking in deep shadow is far less visible than standing in the light', () => {
  const guard = makeGuard({ waypoints: [[10, 5], [10, 15]], speed: 2, face: Math.PI });
  const lit = coneFactor(guard, 8 * TILE, 5 * TILE);
  const hidden = coneFactor(guard, 8 * TILE, 5 * TILE, { inShadow: true, crouch: true });
  const adjacentHidden = coneFactor(guard, 9.3 * TILE, 5.2 * TILE, { inShadow: true, crouch: true });
  assert.ok(lit > 0.4, `lit visibility too low: ${lit}`);
  assert.ok(hidden < lit * 0.3, `deep-hidden visibility ${hidden} should be much lower than lit ${lit}`);
  assert.ok(adjacentHidden >= hidden * 0.9, 'close-in-shadow should still be riskier than deep shadow');
});

// --- guards: suspicion, alarm, catch ---
test('suspicion rises to an alarm when the player stands in the open', () => {
  const { blockers, shadows } = setup(0);
  const g = makeGuard({ waypoints: [[12, 5], [12, 14]], speed: 2, face: 0 });
  const p = makePlayer({ x: 12 * TILE, y: 8 * TILE });
  g.heading = Math.atan2(p.y - g.y, p.x - g.x); // aim the beam straight at the player
  g.x = 12 * TILE; g.y = 5 * TILE;
  g.heading = 0; // aim south
  let alarmed = false;
  let caught = false;
  for (let i = 0; i < 4000; i++) {
    const dt = 1 / 60;
    updatePlayer(p, dt, { up: false, down: false, left: false, right: false, sneak: false }, blockers, shadows);
    if (Math.hypot(p.x - g.x, p.y - g.y) < TILE * 0.55) caught = true;
    if (g.state === ALARM) alarmed = true;
    updateGuard(g, dt, p, { frozen: false, onAlarm: () => { alarmed = true; }, onCaught: () => { caught = true; } });
    if (caught) break;
  }
  assert.ok(alarmed, 'should have reached an alarm');
  assert.ok(caught, 'should have caught the stationary player');
});

test('sneaking deep in shadow never alarms and drains suspicion', () => {
  const { blockers, shadows } = setup(0);
  const p = makePlayer({ x: 14 * TILE, y: 8 * TILE }); // inside the shadow block (cols 11-16, rows 6-11)
  p.crouch = true; p.inShadow = true;
  const g = makeGuard({ waypoints: [[10, 5], [10, 14]], speed: 2, face: 0 });
  g.x = 10 * TILE; g.y = 6 * TILE;
  g.heading = Math.atan2(p.y - g.y, p.x - g.x); // beam pointed at the hidden player
  g.suspicion = 50;
  for (let i = 0; i < 600; i++) {
    updateGuard(g, 1 / 60, p, { frozen: false, onAlarm: () => { throw new Error('should not alarm'); }, onCaught: () => {} });
  }
  assert.notEqual(g.state, ALARM, 'deep-shadow sneak should not alarm');
  assert.ok(g.suspicion < 50, `suspicion should drain (was ${g.suspicion})`);
});

test('a guard touching the player triggers the catch callback', () => {
  const { blockers } = setup(0);
  const g = makeGuard({ waypoints: [[8, 15], [8, 5]], speed: 3, face: 0 });
  const p = makePlayer({ x: 8 * TILE, y: 10 * TILE });
  g.x = 8 * TILE; g.y = 10 * TILE; // on top of the player
  let caught = false;
  for (let i = 0; i < 120 && !caught; i++) {
    updateGuard(g, 1 / 60, p, { frozen: false, onAlarm: () => {}, onCaught: () => { caught = true; } });
  }
  assert.ok(caught, 'should catch the player');
});

test('alarm contagion: neighbours join when one guards alarm', () => {
  const g1 = makeGuard({ waypoints: [[8, 5], [8, 15]], speed: 2, face: 0 });
  const g2 = makeGuard({ waypoints: [[27, 2], [27, 14]], speed: 2, face: 2 });
  const calls = [];
  g1.suspicion = 100; g1.state = ALARM;
  raiseAlarm([g1, g2], g1, () => calls.push('a'));
  assert.equal(g2.state, ALARM);
  assert.ok(calls.includes('a'));
});

// --- player: movement, sneak speed, whistles ---
test('player moves and is blocked by the crate row (no walk past col 5)', () => {
  const { blockers, shadows } = setup(0);
  const p = makePlayer({ x: 4 * TILE, y: 11 * TILE });
  const y0 = p.y;
  for (let i = 0; i < 300; i++) updatePlayer(p, 1 / 60, { up: false, down: false, left: false, right: true, sneak: false }, blockers, shadows);
  assert.ok(p.x < 5 * TILE - 2, `must not enter the crate column, x=${p.x}`);
  assert.equal(p.y, y0, 'should not drift vertically');
  // and it does move: starting at col 4 heading east toward col 5
  assert.ok(p.x > 4 * TILE, 'should move right before hitting the crates');
});

test('sneaking is slower than running (open floor, east)', () => {
  const { blockers, shadows } = setup(0);
  const sneak = makePlayer({ x: 3 * TILE, y: 3 * TILE });
  for (let i = 0; i < 120; i++) updatePlayer(sneak, 1 / 60, { up: false, down: false, left: false, right: true, sneak: true }, blockers, shadows);
  const run = makePlayer({ x: 3 * TILE, y: 3 * TILE });
  for (let i = 0; i < 120; i++) updatePlayer(run, 1 / 60, { up: false, down: false, left: false, right: true, sneak: false }, blockers, shadows);
  assert.ok(Math.hypot(run.x - 3 * TILE, run.y - 3 * TILE) > Math.hypot(sneak.x - 3 * TILE, sneak.y - 3 * TILE), 'running must outpace sneaking');
});

// --- gadgets: cloak & bomb ---
test('cloak makes the player undetectable (no alarm, suspicion drains)', () => {
  const { blockers, shadows } = setup(0);
  const p = makePlayer({ x: 12 * TILE, y: 8 * TILE }); // standing in the open, south of the guard
  // guard patrols a loop north of the player, torch aimed south at him
  const g = makeGuard({ waypoints: [[12, 1], [12, 3]], speed: 2, face: Math.PI / 2 });
  g.x = 12 * TILE; g.y = 5 * TILE;
  g.heading = Math.PI / 2; // aimed straight south at the player
  assert.ok(coneFactor(g, p.x, p.y) > 0.5, 'control: guard must see the player without the cloak');
  assert.equal(tryCloak(p, 0), true);
  assert.ok(isCloaked(p, 0));
  let alarmed = false;
  for (let i = 0; i < 600; i++) {
    updateGuard(g, 1 / 60, p, { frozen: false, now: i / 60, onAlarm: () => { alarmed = true; }, onCaught: () => {} });
  }
  assert.ok(!alarmed, 'cloak must prevent an alarm');
  assert.ok(g.suspicion < 50, `suspicion should drain under cloak (was ${g.suspicion})`);
  // cooldown blocks an immediate second cloak
  assert.equal(tryCloak(p, 0.5), false);
});

test('bomb stuns guards inside its radius and spares those outside', () => {
  const near = makeGuard({ waypoints: [[10, 5], [10, 15]], speed: 2, face: 0 });
  const far = makeGuard({ waypoints: [[27, 2], [27, 14]], speed: 2, face: 2 });
  near.x = 10 * TILE; near.y = 8 * TILE;
  far.x = 27 * TILE; far.y = 2 * TILE;
  const now = 100;
  const n = stunGuardsInRadius([near, far], 10 * TILE, 8 * TILE, now, BOMB_RADIUS, BOMB_STUN);
  assert.equal(n, 1, 'only the guard inside the radius should be stunned');
  assert.ok(near.stunnedUntil > now, 'near guard should be stunned');
  assert.equal(far.stunnedUntil, 0, 'far guard must be untouched');
});

test('a stunned guard freezes (no movement, no alarm)', () => {
  const { blockers, shadows } = setup(0);
  const g = makeGuard({ waypoints: [[10, 5], [10, 15]], speed: 3, face: 0 });
  g.x = 10 * TILE; g.y = 5 * TILE;
  const p = makePlayer({ x: 12 * TILE, y: 8 * TILE });
  g.stunnedUntil = 1000;
  const x0 = g.x, y0 = g.y, h0 = g.heading;
  for (let i = 0; i < 300; i++) {
    updateGuard(g, 1 / 60, p, { frozen: false, now: i / 60, onAlarm: () => { throw new Error('stunned guard must not alarm'); }, onCaught: () => {} });
  }
  assert.equal(g.x, x0, 'stunned guard must not move');
  assert.equal(g.y, y0);
  assert.equal(g.heading, h0);
});

test('barrier (E) blocks catch and suspicion while up, then expires', () => {
  const g = makeGuard({ waypoints: [[8, 15], [8, 5]], speed: 3, face: 0 });
  const p = makePlayer({ x: 8 * TILE, y: 10 * TILE });
  g.x = 8 * TILE; g.y = 10 * TILE; // on top of the player: catch distance 0
  g.heading = 0;
  assert.equal(tryBarrier(p, 0), true);
  assert.ok(isBarriered(p, 0));
  let caught = false;
  for (let i = 0; i < 180; i++) { // 3s: barrier is up the whole time
    const now = i / 60;
    updateGuard(g, 1 / 60, p, { frozen: false, now, barriered: isBarriered(p, now), onAlarm: () => {}, onCaught: () => { caught = true; } });
  }
  assert.ok(!caught, 'barrier must block catch');
  assert.equal(g.suspicion, 0, 'barrier must block suspicion gain');
  // barrier ends at 3s; the guard is still on top, so catch must fire after
  for (let i = 180; i < 600; i++) {
    const now = i / 60;
    updateGuard(g, 1 / 60, p, { frozen: false, now, barriered: isBarriered(p, now), onAlarm: () => {}, onCaught: () => { caught = true; } });
  }
  assert.ok(caught, 'barrier should expire and allow catch');
  assert.equal(tryBarrier(p, 3), false, 'cooldown blocks an immediate second barrier');
});

test('bomb ammo: two bombs, then empty', () => {
  const p = makePlayer({ x: 10 * TILE, y: 10 * TILE });
  p.bombs = 2;
  assert.ok(placeBomb(p, 0));
  assert.ok(placeBomb(p, 1));
  assert.equal(p.bombs, 0);
  assert.equal(placeBomb(p, 2), null);
});

// --- systems: dash, flashbang, contagion, escalation ---
test('dash: burst moves fast, cooldown blocks re-use, then available again', () => {
  const { blockers, shadows } = setup(0);
  const p = makePlayer({ x: 20 * TILE, y: 15 * TILE }); // open floor
  const idle = { up: false, down: false, left: false, right: false, sneak: false, run: false };
  assert.equal(tryDash(p, 0, { x: 1, y: 0 }), true);
  assert.ok(isDashing(p, 0));
  const x0 = p.x;
  updatePlayer(p, 0.1, idle, blockers, shadows, 0);
  const dashDist = p.x - x0;
  assert.ok(dashDist > TILE * 0.5, `dash should cover >0.5 tile in 0.1s (got ${(dashDist / TILE).toFixed(2)} tiles)`);
  assert.ok(dashDist < TILE * 2, 'dash burst should be short');
  assert.equal(tryDash(p, 0.05, { x: 0, y: 1 }), false, 'cooldown must block an immediate re-dash');
  assert.equal(tryDash(p, DASH_COOLDOWN + 1, { x: 0, y: 1 }), true, 'dash available again after cooldown');
});

test('flashbang: stuns nearby guards, spares far ones, limited ammo', () => {
  const p = makePlayer({ x: 10 * TILE, y: 10 * TILE });
  p.flashbangs = 2;
  assert.ok(useFlashbang(p, 0));
  assert.equal(p.flashbangs, 1);
  const near = makeGuard({ waypoints: [[10, 5], [10, 15]], speed: 2, face: 0 });
  const far = makeGuard({ waypoints: [[27, 2], [27, 14]], speed: 2, face: 2 });
  near.x = 10 * TILE; near.y = 9 * TILE;   // 1 tile from the flashbang
  far.x = 27 * TILE; far.y = 2 * TILE;     // far away
  const n = stunGuardsInRadius([near, far], p.x, p.y, 0, FLASHBANG_RADIUS, FLASHBANG_STUN);
  assert.equal(n, 1, 'only the guard inside the flashbang radius should be stunned');
  assert.ok(near.stunnedUntil > 0, 'near guard should be stunned');
  assert.equal(far.stunnedUntil, 0, 'far guard must be untouched');
  p.flashbangs = 0;
  assert.equal(useFlashbang(p, 1), null, 'no ammo -> no flashbang');
});

test('suspicion contagion: a suspicious guard makes nearby guards suspicious, not far ones', () => {
  const a = makeGuard({ waypoints: [[8, 6], [8, 14]], speed: 2, face: 0 });
  const b = makeGuard({ waypoints: [[10, 6], [10, 14]], speed: 2, face: 0 });
  const c = makeGuard({ waypoints: [[27, 2], [27, 14]], speed: 2, face: 2 });
  a.x = 10 * TILE; a.y = 8 * TILE;
  b.x = 11.5 * TILE; b.y = 8 * TILE; // ~1.5 tiles away
  c.x = 27 * TILE; c.y = 2 * TILE;   // far away
  a.suspicion = 80;
  applySuspicionContagion([a, b, c], 1.0);
  assert.ok(b.suspicion > 0, `nearby guard should gain suspicion (got ${b.suspicion})`);
  assert.equal(c.suspicion, 0, 'far guard must not be affected');
});

test('escalation: an alarm speeds up guards and slows their cooldown', () => {
  const calm = makeGuard({ waypoints: [[1, 1], [1, 5]], speed: 2, face: 0 });
  calm.state = PATROL;
  const calmEsc = alarmEscalation([calm]);
  assert.equal(calmEsc.speedMul, 1);
  assert.equal(calmEsc.drainMul, 1);
  const alarmed = makeGuard({ waypoints: [[1, 1], [1, 5]], speed: 2, face: 0 });
  alarmed.state = ALARM;
  const esc = alarmEscalation([calm, alarmed]);
  assert.equal(esc.speedMul, 1.35);
  assert.equal(esc.drainMul, 0.75);
});

test('throwing a whistle flies, lands, and chirps', () => {
  const { blockers, shadows } = setup(0);
  const p = makePlayer({ x: 10 * TILE, y: 10 * TILE });
  p.whistles = 1;
  assert.equal(throwWhistle(p, 20 * TILE, 10 * TILE, HALF_WORLD), true);
  assert.equal(p.whistles, 0);
  const d = p.darts[0];
  assert.ok(Math.hypot(d.x1 - p.x, d.y1 - p.y) <= HALF_WORLD, 'dart must stay within throw range');
  for (let i = 0; i < 120; i++) updatePlayer(p, 1 / 60, { up: false, down: false, left: false, right: false, sneak: false }, blockers, shadows);
  assert.ok(p.darts[0].t >= 1 && p.darts[0].chirp > 0, 'dart should land and chirp');
});

test('whistles: no throw when out of charges', () => {
  const p = makePlayer({ x: 10 * TILE, y: 10 * TILE });
  p.whistles = 0;
  assert.equal(throwWhistle(p, 20 * TILE, 10 * TILE, HALF_WORLD), false);
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('failures:', failures);
  process.exit(1);
}
