// player.js — the thief: movement, sneaking, shadow-hiding, noise and the whistle decoy.
// WASD or arrows to move. SHIFT sneaks: slower, silent, and in shadow nearly invisible.
// A click throws a whistle dart at the cursor; it chirps for three seconds and pulls
// every guard who hears it toward the sound.

import { TILE } from './levels.js';

export const RUN_SPEED = TILE * 3.2;
export const SNEAK_SPEED = TILE * 1.5;
export const NOISE_RUN = TILE * 3.0;
export const NOISE_WALK = TILE * 1.6;

export function makePlayer(spawn) {
  return {
    x: spawn.x,
    y: spawn.y,
    heading: 0,
    crouch: false,
    inShadow: false,
    moving: false,
    stepDist: 0,
    whistles: 0,
    whistleLeft: 0,
    darts: [],
    hasGem: false,
  };
}

export function updatePlayer(p, dt, input, blockers, shadows) {
  let dx = 0;
  let dy = 0;
  if (input.up) dy -= 1;
  if (input.down) dy += 1;
  if (input.left) dx -= 1;
  if (input.right) dx += 1;
  const len = Math.hypot(dx, dy);
  p.crouch = input.sneak;
  p.moving = len > 0;
  if (len > 0) {
    const spd = p.crouch ? SNEAK_SPEED : RUN_SPEED;
    const nx = p.x + (dx / len) * spd * dt;
    const ny = p.y + (dy / len) * spd * dt;
    if (!blockedAt(nx, p.y, blockers)) p.x = nx;
    if (!blockedAt(p.x, ny, blockers)) p.y = ny;
    p.heading = Math.atan2(dy, dx);
    p.stepDist += spd * dt;
  }
  p.inShadow = shadows.has(Math.floor(p.y / TILE) * 1000 + Math.floor(p.x / TILE));

  // footsteps: a ripple every few tiles, loud when running
  let stepped = false;
  if (p.stepDist > TILE * 0.9) {
    p.stepDist = 0;
    stepped = true;
  }

  // whistle darts in flight
  for (const d of p.darts) {
    const t = Math.min(1, d.t + dt / d.dur);
    d.t = t;
    d.x = d.x0 + (d.x1 - d.x0) * t;
    d.y = d.y0 + (d.y1 - d.y0) * t;
  }
  p.darts = p.darts.filter((d) => d.t < 1 || d.chirp > 0);
  for (const d of p.darts) {
    if (d.t >= 1) {
      d.chirp -= dt;
      d.pulse -= dt;
    }
  }
  return {
    stepped,
    noise: p.moving ? (p.crouch ? 0 : p.moving ? NOISE_WALK + (input.run ? NOISE_RUN - NOISE_WALK : 0) : 0) : 0,
  };
}

export function throwWhistle(p, tx, ty, maxDist) {
  if (p.whistles <= 0) return false;
  const dx = tx - p.x;
  const dy = ty - p.y;
  const dist = Math.min(Math.hypot(dx, dy), maxDist);
  const a = Math.atan2(dy, dx);
  p.whistles--;
  p.darts.push({
    x0: p.x, y0: p.y,
    x1: p.x + Math.cos(a) * dist, y1: p.y + Math.sin(a) * dist,
    x: p.x, y: p.y,
    t: 0, dur: Math.max(0.25, dist / (TILE * 14)),
    chirp: 3.0, pulse: 0,
  });
  return true;
}

function blockedAt(x, y, blockers) {
  // a half-tile margin keeps the thief clear of the furniture
  const r = TILE * 0.32;
  for (const [ox, oy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
    if (blockers.has(Math.floor((y + oy) / TILE) * 1000 + Math.floor((x + ox) / TILE))) return true;
  }
  return false;
}
