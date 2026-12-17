// vision.js — cone geometry and line of sight: what a guard can see, blocked by walls.
// A guard's view is a wedge: a heading, a half-angle and a range. A target is seen
// when it is inside the wedge and no wall or crate stands on the segment between them.

import { TILE } from './levels.js';

export const CONE_RANGE = TILE * 6.5;   // how far a torch beam reaches
export const CONE_HALF_ANGLE = Math.PI / 6; // 30 degrees to each side

// True when the segment from (ax,ay) to (bx,by) crosses no blocking tile.
export function lineOfSight(ax, ay, bx, by, blockers) {
  const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / (TILE / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t;
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    if (blockers.has(ty * 1000 + tx)) return false;
  }
  return true;
}

// How visible a point is to a guard, as a factor 0..1: 0 unseen, 1 dead ahead and close.
// Shadow tiles halve it; crouching in shadow makes the player near-invisible except up close.
export function coneFactor(guard, px, py, opts = {}) {
  const dx = px - guard.x;
  const dy = py - guard.y;
  const dist = Math.hypot(dx, dy);
  if (dist > CONE_RANGE) return 0;
  const aim = Math.atan2(dy, dx);
  let delta = Math.abs(normalizeAngle(aim - guard.heading));
  if (delta > CONE_HALF_ANGLE) return 0;
  const spread = 1 - delta / CONE_HALF_ANGLE; // 1 at the beam's centre
  const reach = 1 - dist / CONE_RANGE;         // 1 right at the guard
  let vis = 0.25 + 0.75 * spread * Math.max(reach, 0.15);
  if (opts.inShadow && dist > TILE * 1.8) vis *= 0.06; // deep in shadow, crouched: nearly gone
  else if (opts.inShadow) vis *= 0.35; // up close and in shadow: still a risk
  return vis;
}

export function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// The points of the wedge a guard sweeps, for drawing the beam.
export function conePoints(guard, range = CONE_RANGE) {
  const pts = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const a = guard.heading - CONE_HALF_ANGLE + (CONE_HALF_ANGLE * 2 * i) / steps;
    pts.push({ x: guard.x + Math.cos(a) * range, y: guard.y + Math.sin(a) * range });
  }
  return pts;
}

// A ray for one cone edge, clipped at the first wall it hits — beams stop at cover.
export function clippedCone(guard, blockers, range = CONE_RANGE) {
  const pts = [{ x: guard.x, y: guard.y }];
  const steps = 18;
  const step = TILE / 6; // a probe every ~7px: the beam stops at the cover's edge
  for (let i = 0; i <= steps; i++) {
    const a = guard.heading - CONE_HALF_ANGLE + (CONE_HALF_ANGLE * 2 * i) / steps;
    let reach = range;
    let d = step;
    while (d <= range) {
      const x = guard.x + Math.cos(a) * d;
      const y = guard.y + Math.sin(a) * d;
      if (blockers.has(Math.floor(y / TILE) * 1000 + Math.floor(x / TILE))) {
        // stop at the last free probe: the wedge never paints over the cover
        reach = d > step ? d - step : step * 0.4;
        break;
      }
      if (d === range) break;
      d = Math.min(range, d + step);
    }
    pts.push({ x: guard.x + Math.cos(a) * reach, y: guard.y + Math.sin(a) * reach });
  }
  return pts;
}
