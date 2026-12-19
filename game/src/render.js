// render.js — everything drawn on one canvas: the floor, the beams, the actors, the HUD.
// The world is 1280x720 (32x18 tiles of 40px) and letterboxes into whatever window it gets.

import { TILE, COLS, ROWS } from './levels.js';
import { clippedCone } from './vision.js';
import { isCloaked, isDashing, isBarriered } from './player.js';
import { PATROL, SUSPICIOUS, ALARM } from './guard.js';

export const WORLD_W = 1280;
export const WORLD_H = 720;

const FLOOR_LIT = '#1a2030';
const FLOOR_ALT = '#171d2c';
const FLOOR_SHADOW = '#0d1119';
const WALL_FILL = '#3a4257';
const WALL_TOP = '#525c76';
const CRATE_FILL = '#6e5233';
const CRATE_TOP = '#8a6a44';
const GUARD_COAT = '#33394a';
const PLAYER_COLOR = '#8fe8ff';

export function makeRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let scale = 1;
  let ox = 0;
  let oy = 0;

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    scale = Math.min(canvas.width / WORLD_W, canvas.height / WORLD_H);
    ox = (canvas.width - WORLD_W * scale) / 2;
    oy = (canvas.height - WORLD_H * scale) / 2;
  }
  window.addEventListener('resize', resize);
  resize();

  function toWorld(clientX, clientY) {
    return { x: (clientX - ox) / scale, y: (clientY - oy) / scale };
  }

  function draw(state) {
    ctx.save();
    ctx.fillStyle = '#05070c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    if (state.scene === 'title' || state.scene === 'win' || state.scene === 'lose') {
      drawPlainScene(ctx, state);
    } else {
      drawWorld(ctx, state);
    }
    ctx.restore();
  }

  return { draw, toWorld };
}

function drawWorld(ctx, s) {
  drawFloor(ctx, s);
  drawExit(ctx, s);
  drawGems(ctx, s);
  drawPatrolRoutes(ctx, s);
  drawRipples(ctx, s.fx);
  drawCones(ctx, s);
  drawDarts(ctx, s);
  drawBombs(ctx, s);
  for (const g of s.guards) drawGuard(ctx, g, s);
  drawPlayer(ctx, s);
  drawFloaters(ctx, s.fx);
  drawHud(ctx, s);
  drawVignette(ctx);
  for (const f of s.fx.flashes) {
    ctx.strokeStyle = `rgba(255,60,60,${f.a})`;
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, WORLD_W - 14, WORLD_H - 14);
  }
}

function drawFloor(ctx, s) {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      let c = (x + y) % 2 === 0 ? FLOOR_LIT : FLOOR_ALT;
      if (s.shadows.has(y * 1000 + x)) c = FLOOR_SHADOW;
      ctx.fillStyle = c;
      ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
    }
  }
  // a faint lamp pool in the middle of the room: light shows what is safe
  const g = ctx.createRadialGradient(WORLD_W / 2, WORLD_H / 2, 40, WORLD_W / 2, WORLD_H / 2, 620);
  g.addColorStop(0, 'rgba(255, 214, 150, 0.05)');
  g.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  // walls and crates
  for (const w of s.walls) {
    const x = w.x * TILE;
    const y = w.y * TILE;
    if (w.kind === 'C') {
      ctx.fillStyle = CRATE_FILL;
      ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
      ctx.fillStyle = CRATE_TOP;
      ctx.fillRect(x + 2, y + 2, TILE - 4, 6);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.strokeRect(x + 2.5, y + 2.5, TILE - 5, TILE - 5);
    } else {
      ctx.fillStyle = WALL_FILL;
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = WALL_TOP;
      ctx.fillRect(x, y, TILE, 5);
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
    }
  }
}

function drawExit(ctx, s) {
  const open = s.player.hasGem;
  const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 380);
  const x = s.exit.x - TILE / 2;
  const y = s.exit.y - TILE / 2;
  ctx.fillStyle = open ? `rgba(60, 255, 140, ${0.16 + pulse * 0.12})` : 'rgba(120, 60, 60, 0.25)';
  ctx.fillRect(x, y, TILE, TILE);
  ctx.strokeStyle = open ? '#46e88c' : '#8a4040';
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 1.5, y + 1.5, TILE - 3, TILE - 3);
  ctx.fillStyle = open ? '#a8ffc8' : '#c07a7a';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(open ? 'EXIT' : 'LOCKED', x + TILE / 2, y + TILE / 2 + 4);
  if (open) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(s.exit.x, s.exit.y, 2, s.exit.x, s.exit.y, TILE * 1.6);
    g.addColorStop(0, 'rgba(70, 232, 140, 0.35)');
    g.addColorStop(1, 'rgba(70, 232, 140, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - TILE, y - TILE, TILE * 3, TILE * 3);
    ctx.restore();
  }
}

function drawGems(ctx, s) {
  for (const gem of s.gems) {
    if (gem.taken) continue;
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 300);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(gem.x, gem.y, 2, gem.x, gem.y, TILE * 1.5);
    g.addColorStop(0, `rgba(90, 220, 255, ${0.3 + pulse * 0.2})`);
    g.addColorStop(1, 'rgba(90, 220, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(gem.x - TILE * 2, gem.y - TILE * 2, TILE * 4, TILE * 4);
    ctx.restore();
    ctx.fillStyle = '#7fe3ff';
    ctx.beginPath();
    ctx.moveTo(gem.x, gem.y - 11);
    ctx.lineTo(gem.x + 9, gem.y);
    ctx.lineTo(gem.x, gem.y + 11);
    ctx.lineTo(gem.x - 9, gem.y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#c9f4ff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

function drawCones(ctx, s) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const g of s.guards) {
    const pts = clippedCone(g, s.blockers);
    const col =
      g.state === ALARM ? [255, 70, 60] : g.state === SUSPICIOUS ? [255, 170, 60] : [255, 240, 190];
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    const grad = ctx.createRadialGradient(g.x, g.y, 6, g.x, g.y, TILE * 7);
    grad.addColorStop(0, `rgba(${col[0]},${col[1]},${col[2]},0.30)`);
    grad.addColorStop(1, `rgba(${col[0]},${col[1]},${col[2]},0.02)`);
    ctx.fillStyle = grad;
    ctx.fill();
  }
  ctx.restore();
}

function drawBombs(ctx, s) {
  for (const b of s.bombs) {
    if (b.exploded) continue;
    const left = b.t1 - s.time;
    const blink = left < 0.8 && Math.floor(s.time * 8) % 2 === 0;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.fillStyle = '#2a2f3a';
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = blink ? '#ff4a3a' : '#8a94a6';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffb050'; // fuse spark
    ctx.beginPath();
    ctx.arc(6, -7, 3, 0, Math.PI * 2);
    ctx.fill();
    if (left < 1) {
      ctx.strokeStyle = `rgba(255,74,58,${0.4 + 0.4 * Math.sin(s.time * 20)})`;
      ctx.beginPath();
      ctx.arc(0, 0, 16 + Math.sin(s.time * 12) * 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawGuard(ctx, g, s) {
  const stunned = g.stunnedUntil > s.time;
  ctx.save();
  ctx.translate(g.x, g.y);
  // facing tick
  ctx.rotate(g.heading);
  ctx.fillStyle = '#e8e0c8';
  ctx.fillRect(10, -2.5, 8, 5); // torch
  ctx.rotate(-g.heading);
  ctx.fillStyle = stunned ? '#5b6472' : GUARD_COAT;
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = stunned ? '#8a94a6' : g.state === ALARM ? '#ff5a4a' : g.state === SUSPICIOUS ? '#ffb050' : '#cfd6e6';
  ctx.beginPath();
  ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
  ctx.fill();
  if (stunned) {
    ctx.fillStyle = '#9fb0c0';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('z', 0, -18);
  }
  ctx.restore();
  if (g.suspicion > 0) {
    const w = 26;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(g.x - w / 2, g.y - 24, w, 5);
    ctx.fillStyle = g.state === ALARM ? '#ff4a3a' : g.state === SUSPICIOUS ? '#ffb050' : '#ffe9a0';
    ctx.fillRect(g.x - w / 2 + 1, g.y - 23, (w - 2) * Math.min(1, g.suspicion / 100), 3);
  }
  if (g.state === ALARM) {
    ctx.fillStyle = '#ff5a4a';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', g.x, g.y - 30);
  } else if (g.state === SUSPICIOUS) {
    ctx.fillStyle = '#ffb050';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('?', g.x, g.y - 30);
  }
}

function drawDarts(ctx, s) {
  for (const d of s.player.darts) {
    if (d.t < 1) {
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath();
      ctx.arc(d.x, d.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (d.chirp > 0) {
      const r = 10 + ((3.0 - d.chirp) % 0.8) * 55;
      ctx.strokeStyle = `rgba(255, 215, 106, ${Math.min(0.6, d.chirp / 2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(d.x1, d.y1, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function drawPlayer(ctx, s) {
  const p = s.player;
  const hidden = p.inShadow && p.crouch;
  ctx.save();
  ctx.globalAlpha = hidden ? 0.45 : 1;
  ctx.fillStyle = PLAYER_COLOR;
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.crouch ? 8 : 10, 0, Math.PI * 2);
  ctx.fill();
  // hood
  ctx.fillStyle = '#12303c';
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.crouch ? 4.5 : 5.5, 0, Math.PI * 2);
  ctx.fill();
  if (p.hasGem) {
    ctx.strokeStyle = '#7fe3ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 15 + Math.sin(performance.now() / 250) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  if (isCloaked(p, s.time)) {
    // cloak (Q): shimmer + sparkles
    const pulse = 0.6 + 0.4 * Math.sin(s.time * 8);
    ctx.save();
    ctx.globalAlpha = 0.45 + 0.35 * pulse;
    ctx.strokeStyle = '#8fe8ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, (p.crouch ? 15 : 19) + Math.sin(s.time * 6) * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#d8f6ff';
    for (let i = 0; i < 3; i++) {
      const a = s.time * 3 + i * 2.1;
      const r = 24 + Math.sin(s.time * 5 + i) * 4;
      ctx.fillRect(p.x + Math.cos(a) * r - 1.2, p.y + Math.sin(a) * r - 1.2, 2.5, 2.5);
    }
    ctx.restore();
  }
  if (isDashing(p, s.time)) {
    // dash (SPACE): garis kecepatan di belakang
    const dx = p.dashDir.x;
    const dy = p.dashDir.y;
    const px = -dy;
    const py = dx;
    ctx.save();
    ctx.strokeStyle = 'rgba(143, 232, 255, 0.7)';
    ctx.lineWidth = 3;
    for (let i = -1; i <= 1; i++) {
      const ox = px * i * 14;
      const oy = py * i * 14;
      ctx.beginPath();
      ctx.moveTo(p.x - dx * 26 + ox, p.y - dy * 26 + oy);
      ctx.lineTo(p.x - dx * 10 + ox, p.y - dy * 10 + oy);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (isBarriered(p, s.time)) {
    // barrier (E): shield bubble — immune to catch/suspicion, but still lit
    const r = (p.crouch ? 20 : 24) + Math.sin(s.time * 5) * 2;
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#7fe8ff';
    ctx.beginPath(); ctx.arc(p.x, p.y, r + 6, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = '#bfe9ff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([6, 6]);
    ctx.globalAlpha = 0.65;
    ctx.beginPath(); ctx.arc(p.x, p.y, r + 9, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
}

function drawPatrolRoutes(ctx, s) {
  if (!s.patrols) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(140, 220, 255, 0.20)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.setLineDash([7, 9]);
  for (const route of s.patrols) {
    if (!route || route.length < 2) continue;
    const pts = route.map(([x, y]) => ({ x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 }));
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(140, 220, 255, 0.30)';
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      ctx.beginPath();
      ctx.moveTo(mx + Math.cos(ang) * 7, my + Math.sin(ang) * 7);
      ctx.lineTo(mx + Math.cos(ang + 2.5) * 6, my + Math.sin(ang + 2.5) * 6);
      ctx.lineTo(mx + Math.cos(ang - 2.5) * 6, my + Math.sin(ang - 2.5) * 6);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawRipples(ctx, fx) {
  for (const r of fx.ripples) {
    ctx.strokeStyle = r.color + r.a.toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawFloaters(ctx, fx) {
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const f of fx.floaters) {
    ctx.fillStyle = hexA(f.color, f.a);
    ctx.fillText(f.text, f.x, f.y);
  }
}

function hexA(hex, a) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${a.toFixed(2)})`;
}

function drawHud(ctx, s) {
  const alert = s.guards.some((g) => g.state === ALARM)
    ? { text: 'ALARM', color: '#ff5a4a' }
    : s.guards.some((g) => g.state === SUSPICIOUS)
      ? { text: 'SEARCHING', color: '#ffb050' }
      : { text: 'CALM', color: '#46e88c' };
  ctx.save();
  ctx.fillStyle = 'rgba(5, 8, 14, 0.72)';
  ctx.fillRect(0, 0, WORLD_W, 42);
  ctx.fillStyle = '#e8ecf4';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`UMBRA SHIFT — ${s.levelName}`, 16, 27);
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillStyle = '#9aa4b8';
  ctx.fillText(`TIME ${s.time.toFixed(1)}s`, 320, 27);
  // gem status
  ctx.fillStyle = s.player.hasGem ? '#7fe3ff' : '#5a6a7a';
  ctx.fillText(s.player.hasGem ? '◆ GEM SECURED' : '◇ GEM: find it', 420, 27);
  // whistles
  ctx.fillStyle = '#ffd76a';
  let wx = 580;
  for (let i = 0; i < s.player.whistles; i++) {
    ctx.fillText('♪', wx, 27);
    wx += 18;
  }
  ctx.fillStyle = '#5a6a7a';
  ctx.fillText(`× ${s.player.whistles}`, wx + 2, 27);
  // alert state, right side
  ctx.textAlign = 'right';
  ctx.fillStyle = alert.color;
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText(alert.text, WORLD_W - 16, 27);
  // the eye: highest suspicion across guards
  const maxSus = Math.max(0, ...s.guards.map((g) => g.suspicion));
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(WORLD_W - 166, 50, 150, 8);
  ctx.fillStyle = maxSus > 66 ? '#ff5a4a' : maxSus > 33 ? '#ffb050' : '#ffe9a0';
  ctx.fillRect(WORLD_W - 166, 50, 150 * (maxSus / 100), 8);
  ctx.fillStyle = '#9aa4b8';
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('DETECTION', WORLD_W - 16, 46);
  // gadgets, bottom-left
  const cd = Math.max(0, s.player.cloakCooldownUntil - s.time);
  const dcd = Math.max(0, s.player.dashCooldownUntil - s.time);
  const bcd = Math.max(0, s.player.barrierCooldownUntil - s.time);
  ctx.textAlign = 'left';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillStyle = '#9aa4b8';
  ctx.fillText(
    `Q cloak ${s.player.cloakUntil > s.time ? 'ON' : cd > 0 ? `cd ${cd.toFixed(0)}s` : 'ready'}   F bomb x${s.player.bombs}   G flash x${s.player.flashbangs}   E barrier ${s.player.barrierUntil > s.time ? 'ON' : bcd > 0 ? `cd ${bcd.toFixed(0)}s` : 'ready'}`,
    16,
    WORLD_H - 24,
  );
  ctx.fillText(`SPACE dash ${dcd > 0 ? `cd ${dcd.toFixed(0)}s` : 'ready'}`, 16, WORLD_H - 8);
  ctx.restore();
}

function drawVignette(ctx) {
  const g = ctx.createRadialGradient(WORLD_W / 2, WORLD_H / 2, WORLD_H / 3, WORLD_W / 2, WORLD_H / 2, WORLD_W / 1.5);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
}

// Title / win / lose scenes share a dim, embered backdrop.
function drawBarrierIcon(ctx, x, y, r, time) {
  const pulse = 1 + Math.sin(time * 4) * 0.03;
  r *= pulse;
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = '#7fe8ff';
  ctx.beginPath(); ctx.arc(x, y, r + 6, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = '#bfe9ff';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([6, 6]);
  ctx.globalAlpha = 0.65;
  ctx.beginPath(); ctx.arc(x, y, r + 9, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

function drawPlainScene(ctx, s) {
  ctx.fillStyle = '#0a0e18';
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  for (const e of s.fx.embers) {
    ctx.fillStyle = `rgba(255, 190, 110, ${e.a.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
    ctx.fill();
  }
  const g = ctx.createRadialGradient(WORLD_W / 2, 320, 60, WORLD_W / 2, 320, 520);
  g.addColorStop(0, 'rgba(120, 200, 255, 0.10)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  ctx.textAlign = 'center';
  if (s.scene === 'title') {
    ctx.fillStyle = '#eef4ff';
    ctx.font = 'bold 84px system-ui, sans-serif';
    ctx.fillText('UMBRA SHIFT', WORLD_W / 2, 240);
    ctx.fillStyle = '#8fe8ff';
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('a heist in the dark — steal the gem, reach the exit unseen', WORLD_W / 2, 286);
    ctx.fillStyle = '#9aa4b8';
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillText('WASD / arrows — move     SHIFT — sneak (silent)     CLICK — throw whistle decoy', WORLD_W / 2, 360);
    ctx.fillText('Guards see by torchlight: white beam is calm, amber is hunting, red is alarm.', WORLD_W / 2, 392);
    ctx.fillText('Sneak inside the dark tiles to vanish. Grab ◆ then run for the EXIT.', WORLD_W / 2, 420);
    ctx.fillStyle = '#ffd76a';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('Q — cloak/ngambang (4s, cooldown)     F — bomb (2) — stun the guards around it', WORLD_W / 2, 452);
    ctx.fillText('SPACE — dash (burst, cooldown)     G — flashbang (2) — stun the guards near it', WORLD_W / 2, 478);
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 400);
    ctx.fillStyle = `rgba(255, 215, 106, ${0.5 + pulse * 0.5})`;
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('CLICK OR PRESS ENTER TO BEGIN THE HEIST', WORLD_W / 2, 540);
    drawBarrierIcon(ctx, WORLD_W / 2, 612, 30, performance.now() / 1000);
    ctx.fillStyle = '#0a0e18';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText('E', WORLD_W / 2, 621);
    ctx.fillStyle = '#9aa4b8';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('barrier/defense — 3s immune, 15s cooldown', WORLD_W / 2, 666);
  } else if (s.scene === 'win') {
    ctx.fillStyle = '#46e88c';
    ctx.font = 'bold 72px system-ui, sans-serif';
    ctx.fillText('HEIST COMPLETE', WORLD_W / 2, 250);
    ctx.fillStyle = '#eef4ff';
    ctx.font = '22px system-ui, sans-serif';
    ctx.fillText('The city never knew the gem was gone.', WORLD_W / 2, 310);
    ctx.fillStyle = '#ffd76a';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText(`TIME  ${s.stats.time.toFixed(1)}s      ALARMS  ${s.stats.alarms}      RANK  ${s.stats.rank}`, WORLD_W / 2, 380);
    ctx.fillStyle = '#9aa4b8';
    ctx.font = '16px system-ui, sans-serif';
    drawBarrierIcon(ctx, WORLD_W / 2 - 170, 420, 22, performance.now() / 1000);
    ctx.fillStyle = '#0a0e18';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText('E', WORLD_W / 2 - 170, 426);
    ctx.fillStyle = '#9aa4b8';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText(`DEFENSES  barrier ${s.stats.barriers ?? 0}`, WORLD_W / 2 - 130, 426);
    ctx.fillText('press ENTER to heist again', WORLD_W / 2, 470);
  } else {
    ctx.fillStyle = '#ff5a4a';
    ctx.font = 'bold 72px system-ui, sans-serif';
    ctx.fillText('CAUGHT', WORLD_W / 2, 250);
    ctx.fillStyle = '#eef4ff';
    ctx.font = '22px system-ui, sans-serif';
    ctx.fillText('A torch found you in the dark.', WORLD_W / 2, 310);
    ctx.fillStyle = '#9aa4b8';
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillText('press ENTER to retry the floor', WORLD_W / 2, 400);
  }
}
