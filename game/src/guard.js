// guard.js — patrol, suspicion and the alarm: a state machine per sentry.
// PATROL walks the waypoints. SUSPICIOUS saw something: it walks to the last
// spotted place and sweeps its beam. ALARM converges on the player's last known
// position; if it touches the player, the heist fails.
// Systems: suspicion contagion (a suspicious guard makes nearby guards suspicious)
// and escalation (once someone is ALARM, all guards move faster and cool down slower).

import { TILE } from './levels.js';
import { coneFactor, normalizeAngle } from './vision.js';
import { isCloaked } from './player.js';

export const PATROL = 'patrol';
export const SUSPICIOUS = 'suspicious';
export const ALARM = 'alarm';

const CATCH_DIST = TILE * 0.55;
const GIVE_UP_SEC = 8; // unseen this long in alarm before the hunt relaxes

export function makeGuard(spec) {
  const [sx, sy] = spec.waypoints[0];
  return {
    x: sx * TILE + TILE / 2,
    y: sy * TILE + TILE / 2,
    heading: spec.face ?? 0,
    speed: spec.speed,
    waypoints: spec.waypoints,
    leg: 1, // walking toward waypoints[1]
    state: PATROL,
    suspicion: 0,      // 0..100
    lastSeen: null,     // {x, y} where the player was last spotted
    unseenFor: 0,
    sweepPhase: 0,
    pauseTimer: 0,
    footsteps: 0, // distance walked since the last footstep ripple
    stunnedUntil: 0, // bomb/flashbang: frozen until this game time
  };
}

function targetOf(g) {
  if (g.state === ALARM && g.lastSeen) return g.lastSeen;
  if (g.state === SUSPICIOUS && g.lastSeen) return g.lastSeen;
  return { x: g.waypoints[g.leg][0] * TILE + TILE / 2, y: g.waypoints[g.leg][1] * TILE + TILE / 2 };
}

export function updateGuard(g, dt, player, ctx) {
  const now = ctx.now ?? 0;
  if (g.stunnedUntil > now) return { ripple: false }; // terkunci bom/flashbang: pasif
  const shielded = ctx.barriered ?? false;
  let sees = ctx.frozen ? 0 : coneFactor(g, player.x, player.y, { inShadow: player.inShadow && player.crouch });
  // cloak (Q): selama aktif, guard tak melihatmu sama sekali
  if (isCloaked(player, now)) sees = 0;

  // suspicion: clear sight (>0.2) fills it; any dim sliver still drains, so a
  // player deep in shadow is never slowly killed by a sliver of light
  // escalation (ctx.drainMul): saat alarm, cooldown lebih lambat
  const rate = (18 + 55 * sees) * dt;
  const drainMul = ctx.drainMul ?? 1;
  // barrier (E): tidak nambah suspicion walau kena lampu; kamu tetap terlihat
  if (sees > 0.2) {
    if (!shielded) g.suspicion = Math.min(100, g.suspicion + rate);
  } else if (sees > 0) {
    if (!shielded) g.suspicion = Math.max(0, g.suspicion - (26 - rate) * dt * drainMul);
  } else {
    g.suspicion = Math.max(0, g.suspicion - 26 * dt * drainMul);
  }
  if (sees > 0) {
    g.lastSeen = { x: player.x, y: player.y };
    g.unseenFor = 0;
  } else {
    g.unseenFor += dt;
  }

  // state transitions
  if (g.suspicion >= 100 && g.state !== ALARM) {
    g.state = ALARM;
    ctx.onAlarm(g);
  } else if (g.suspicion >= 45 && g.state === PATROL) {
    g.state = SUSPICIOUS;
  } else if (g.state === SUSPICIOUS && g.suspicion === 0) {
    g.state = PATROL;
  } else if (g.state === ALARM && g.unseenFor > GIVE_UP_SEC) {
    g.state = SUSPICIOUS;
    g.suspicion = 60;
    g.unseenFor = 0;
  }

  const tgt = targetOf(g);
  const dx = tgt.x - g.x;
  const dy = tgt.y - g.y;
  const dist = Math.hypot(dx, dy);
  const arrive = TILE * 0.35;

  if (g.pauseTimer > 0) {
    g.pauseTimer -= dt;
    g.sweepPhase += dt; // standing, sweeping the beam a little
    g.heading += Math.sin(g.sweepPhase * 1.4) * dt * 0.9;
  } else if (dist > arrive) {
    const want = Math.atan2(dy, dx);
    // escalation (ctx.alarmSpeedMul): saat alarm, semua guard lebih cepat
    const spd = ((g.state === ALARM ? g.speed * 1.5 : g.state === SUSPICIOUS ? g.speed * 1.15 : g.speed) * (ctx.alarmSpeedMul ?? 1));
    g.heading = turnToward(g.heading, want, dt * (g.state === ALARM ? 7 : 4));
    g.x += Math.cos(g.heading) * spd * dt * Math.min(1, dist / arrive);
    g.y += Math.sin(g.heading) * spd * dt * Math.min(1, dist / arrive);
    g.footsteps += spd * dt;
  } else {
    // reached the target of this state
    if (g.state === PATROL) {
      g.leg = (g.leg + 1) % g.waypoints.length;
      g.pauseTimer = 0.8 + (g.leg % 2) * 0.7;
      g.sweepPhase = 0;
    } else {
      // lost the trail: sweep in place, then relax
      g.sweepPhase += dt;
      g.heading += Math.sin(g.sweepPhase * 2.1) * dt * 2.4;
      if (g.state === ALARM && g.sweepPhase > 4) { g.lastSeen = null; }
    }
  }
  if (g.pauseTimer <= 0 && (g.state !== PATROL || g.pauseTimer <= 0)) {
    // keep sweeping subtle while moving on patrol
    g.heading += Math.sin(performance.now() / 1600 + g.x) * dt * 0.12;
  }

  // caught? (barrier (E) naikkan shield: guard tak bisa menangkapmu)
  if (!ctx.frozen && !shielded && Math.hypot(player.x - g.x, player.y - g.y) < CATCH_DIST) ctx.onCaught(g);

  return { ripple: g.footsteps > TILE * 1.1 ? ((g.footsteps = 0), true) : false };
}

function turnToward(cur, want, maxStep) {
  const d = normalizeAngle(want - cur);
  return normalizeAngle(cur + Math.max(-maxStep, Math.min(maxStep, d)));
}

// Alarm contagion: when one guard trips, its neighbours start hunting too.
export function raiseAlarm(guards, from, onAlarm) {
  for (const g of guards) {
    if (g !== from && g.state !== ALARM) {
      g.state = ALARM;
      g.suspicion = Math.max(g.suspicion, 70);
      g.lastSeen = { ...from.lastSeen };
      onAlarm(g);
    }
  }
}

// Bomb: lock guards inside the radius for `stun` seconds (from `now`).
export function stunGuardsInRadius(guards, x, y, now, radius, stun) {
  let n = 0;
  for (const g of guards) {
    if (Math.hypot(g.x - x, g.y - y) < radius && g.stunnedUntil <= now) {
      g.stunnedUntil = now + stun;
      n++;
    }
  }
  return n;
}

// Escalation: once any guard is ALARM, all guards move faster and cool down slower.
export function alarmEscalation(guards) {
  const anyAlarm = guards.some((g) => g.state === ALARM);
  return { speedMul: anyAlarm ? 1.35 : 1, drainMul: anyAlarm ? 0.75 : 1 };
}

// Coordination: a guard with high suspicion makes nearby guards suspicious too
// (they hear the commotion), so a hunt spreads before the alarm itself.
export function applySuspicionContagion(guards, dt, radius = TILE * 6, perSec = 12) {
  for (const src of guards) {
    if (src.suspicion < 60) continue;
    for (const g of guards) {
      if (g === src || g.stunnedUntil > 0) continue;
      if (Math.hypot(g.x - src.x, g.y - src.y) < radius) {
        g.suspicion = Math.min(100, g.suspicion + perSec * dt);
      }
    }
  }
}
