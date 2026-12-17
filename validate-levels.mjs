// validate-levels.mjs — check every grid row is 32 wide and no guard patrol
// segment crosses a blocking tile (walls and crates).
import { LEVELS, TILE } from '/opt/data/makefun/stealth-game/game/src/levels.js';

let problems = 0;
for (const [li, lv] of LEVELS.entries()) {
  lv.grid.forEach((row, y) => {
    if (row.length !== 32) {
      console.log(`L${li + 1} row ${y}: length ${row.length} != 32  "${row}"`);
      problems++;
    }
  });
  // blocker set from the grid
  const block = (x, y) => {
    const ch = (lv.grid[y] || '')[x];
    return ch === '#' || ch === 'W' || ch === 'C';
  };
  for (const [gi, g] of lv.guards.entries()) {
    for (let w = 0; w < g.waypoints.length; w++) {
      const a = g.waypoints[w];
      const b = g.waypoints[(w + 1) % g.waypoints.length];
      // sample the segment between tile centers
      const steps = 40;
      for (let s = 0; s <= steps; s++) {
        const x = a[0] + ((b[0] - a[0]) * s) / steps;
        const y = a[1] + ((b[1] - a[1]) * s) / steps;
        if (block(Math.round(x), Math.round(y))) {
          console.log(`L${li + 1} guard ${gi}: segment ${JSON.stringify(a)}->${JSON.stringify(b)} crosses tile (${Math.round(x)},${Math.round(y)}) = "${lv.grid[Math.round(y)][Math.round(x)]}"`);
          problems++;
          break;
        }
      }
    }
    // waypoints themselves must be on floor
    for (const [wi, wp] of g.waypoints.entries()) {
      const ch = (lv.grid[wp[1]] || '')[wp[0]];
      if (ch !== '.') {
        console.log(`L${li + 1} guard ${gi} waypoint ${wi} (${wp}) is on "${ch}"`);
        problems++;
      }
    }
  }
  // spawn, exit, gems must exist
  const flat = lv.grid.join('');
  if (!flat.includes('P')) console.log(`L${li + 1}: no player spawn`);
  if (!flat.includes('E')) console.log(`L${li + 1}: no exit`);
  if (!flat.includes('G')) console.log(`L${li + 1}: no gem`);
}
console.log(problems === 0 ? 'ALL LEVELS OK' : `${problems} problems`);
