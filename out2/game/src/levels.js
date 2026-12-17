// levels.js — the three heist floors as data: grids, guard patrols, gem, exit.
// A grid tile: '#' outer wall, 'W' inner wall, 'C' crate (blocks sight, blocks walk),
// 'S' shadow floor (hide here), '.' lit floor, 'P' player spawn, 'G' gem, 'E' exit.
// Guards are separate: each patrols a list of waypoints in tile coords, at a speed.
// Patrol legs are axis-aligned and checked clear of every blocker by validate-levels.mjs.

export const TILE = 40;
export const COLS = 32;
export const ROWS = 18;

export const LEVELS = [
  {
    name: 'The Foyer',
    hint: 'Slip past the doorkeeper. The gem hums in the atrium.',
    grid: [
      '################################',
      '#..........WW..................#',
      '#.P........WW.................E#',
      '#..........WW..................#',
      '#....CC....WW....G.......CC....#',
      '#....CC....WW...........CC.....#',
      '#..........SSSSSS..WW..........#',
      '#..........SSSSSS..WW..........#',
      '#..........SSSSSS..WW..........#',
      '#..........SSSSSS..WW..........#',
      '#..........SSSSSS..............#',
      '#....CC....SSSSSS....CC........#',
      '#....CC....SSSSSS....CC........#',
      '#.............G................#',
      '#..............................#',
      '#..............................#',
      '#..............................#',
      '################################',
    ],
    guards: [
      { waypoints: [[8, 6], [8, 14], [18, 14], [18, 6]], speed: 2.4, face: 0.3 },
      { waypoints: [[27, 2], [27, 14], [29, 14], [29, 2]], speed: 2.2, face: 2.2 },
    ],
    whistles: 2,
  },
  {
    name: 'The Gallery',
    hint: 'Two curators cross the long hall. Walk where the light is not.',
    grid: [
      '################################',
      '#..............................#',
      '#.P................G...........#',
      '#..............................#',
      '#....CC....WW....CC............#',
      '#....CC....WW....CC............#',
      '#..........WW..SSSSS...........#',
      '#..............SSSSS...........#',
      '#....SSSS......SSSSS...WW......#',
      '#....SSSS......SSSSS...WW......#',
      '#....SSSS......................#',
      '#....SSSS.........G............#',
      '#.................CC...........#',
      '#.................CC...........#',
      '#..............................#',
      '#.............................E#',
      '#..............................#',
      '################################',
    ],
    guards: [
      { waypoints: [[3, 3], [3, 13], [13, 13], [13, 3]], speed: 2.6, face: 0.1 },
      { waypoints: [[21, 3], [28, 3], [28, 13], [21, 13]], speed: 2.5, face: 1.8 },
      { waypoints: [[8, 15], [23, 15], [23, 11], [9, 11]], speed: 2.3, face: 4.0 },
    ],
    whistles: 3,
  },
  {
    name: 'The Vault',
    hint: 'Four sentries, tight beams. Patience is a lockpick.',
    grid: [
      '################################',
      '#..............................#',
      '#.P............................#',
      '#............WWWWWW............#',
      '#....CC......W....W............#',
      '#....CC......W....W......SS....#',
      '#............W..G.W......SS....#',
      '#............W....W......SS....#',
      '#............WW..WW............#',
      '#..............................#',
      '#.....................CC.......#',
      '#....G................CC.......#',
      '#.......................G......#',
      '#......................SS......#',
      '#....CC................SS......#',
      '#....CC...................CC...#',
      '#............................E.#',
      '################################',
    ],
    guards: [
      { waypoints: [[3, 2], [3, 12], [10, 12], [10, 2]], speed: 2.8, face: 1.2 },
      { waypoints: [[20, 2], [28, 2], [28, 9], [20, 9]], speed: 2.7, face: 3.9 },
      { waypoints: [[12, 10], [12, 15], [19, 15], [19, 10]], speed: 2.6, face: 0.5 },
      { waypoints: [[14, 4], [17, 4], [17, 7], [14, 7]], speed: 2.4, face: 5.0 },
    ],
    whistles: 3,
  },
];

// Parse a level's grid into walls (tile walk+sight blockers), shadow tiles,
// and the special positions. Returns { walls, shadows, spawn, gems, exit }.
export function parseLevel(level) {
  const walls = [];
  const shadows = [];
  let spawn = null;
  let exit = null;
  const gems = [];
  for (let y = 0; y < level.grid.length; y++) {
    for (let x = 0; x < level.grid[y].length; x++) {
      const ch = level.grid[y][x];
      const px = x * TILE + TILE / 2;
      const py = y * TILE + TILE / 2;
      if (ch === '#' || ch === 'W' || ch === 'C') walls.push({ x, y, kind: ch });
      if (ch === 'S') shadows.push({ x, y });
      if (ch === 'P') spawn = { x: px, y: py };
      if (ch === 'E') exit = { x: px, y: py };
      if (ch === 'G') gems.push({ x: px, y: py, taken: false });
    }
  }
  return { walls, shadows, spawn, exit, gems };
}
