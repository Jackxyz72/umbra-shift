// effects.js — the small flourishes: footstep ripples, alarm flashes, dust and embers.
// Everything is procedural: nothing here loads a file.

export function makeEffects() {
  return {
    ripples: [],   // expanding rings: guard footsteps, thrown whistles
    floaters: [],  // short texts that rise and fade: "!", "GEM SECURED"
    flashes: [],   // screen-wide alarm edges
    embers: [],    // idle drifting motes on the title screen
  };
}

export function ripple(fx, x, y, color, maxR = 60) {
  fx.ripples.push({ x, y, r: 4, maxR, color, a: 0.7 });
}

export function floater(fx, x, y, text, color = '#ffd76a') {
  fx.floaters.push({ x, y, text, color, a: 1, vy: -26 });
}

export function alarmFlash(fx, x, y) {
  fx.flashes.push({ a: 0.55 });
  ripple(fx, x, y, 'rgba(255, 74, 74,', 90);
}

export function updateEffects(fx, dt) {
  for (const r of fx.ripples) {
    r.r += dt * 90;
    r.a -= dt * 1.1;
  }
  fx.ripples = fx.ripples.filter((r) => r.a > 0);
  for (const f of fx.floaters) {
    f.y += f.vy * dt;
    f.a -= dt * 0.8;
  }
  fx.floaters = fx.floaters.filter((f) => f.a > 0);
  for (const f of fx.flashes) f.a -= dt * 1.4;
  fx.flashes = fx.flashes.filter((f) => f.a > 0);
  for (const e of fx.embers) {
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    e.a += (e.target - e.a) * dt * 0.5;
    if (e.y < -10) { e.y = 730; e.x = Math.random() * 1280; }
  }
}

export function seedEmbers(fx, n = 26) {
  fx.embers = Array.from({ length: n }, () => ({
    x: Math.random() * 1280,
    y: Math.random() * 720,
    vx: (Math.random() - 0.5) * 12,
    vy: -12 - Math.random() * 22,
    a: 0.2 + Math.random() * 0.5,
    target: 0.2 + Math.random() * 0.5,
    r: 1 + Math.random() * 2,
  }));
}
