// Retaining walls along the ledges (D204). Plain data and a pure, seeded function: the host plans them
// from the finished ground (after pads and streets) and the yard plan, and puts them up as builds of kind
// 'wall' in the same 'builds' event as the houses and fences (sim/builds.js), so they break like a fence.
//
// The ledges' faces come from model/terrain.js ledgeLines. A share of the ledges (CFG.TERRAIN_WALLS) gets a
// wall, rolled once per whole ledge (D205): a walled ledge is walled along all its length, on both sides of
// its ramps, and a bare ledge is bare. One build per unbroken stretch, one module per section (about
// WALL_SPAN long), each section glued to the next. A section goes only where the finished ground still has a
// step (a pad or a street has not levelled it) and where nothing else stands (houses, sheds, fences, cars,
// paving, trees, poles, the job tree's trunk, the street and its verge). Sections are fitted strictly first
// (a sharp face); a short gap between two fitted sections is then fitted again more loosely (a softer face,
// as the hills bend it), so a wall does not stop and start for a metre of gentler ground.
//
// The heightfield cannot be vertical: a ledge face is a slope across about one grid cell. A section is
// fitted to that slope, measured from the finished ground: its blocks (WALL.FACE deep) stand on the lower
// ground just in front of where the slope starts up, and its backfill fills the slope back to where it
// reaches the upper ground; its foot is WALL.FOOT below the lower ground and its top WALL.CAP above the
// highest upper ground along it. So no slope shows in front of a wall or behind it, and the blocks do not
// start inside the ground. When a section breaks, whatever of it starts inside the ground (the backfill,
// the footing course) stays where it is (sim/builds.js), and the blocks above fall.
//
// The section's shape: model/builds.js wallParts.

import { ledgeLines, groundY } from './terrain.js';
import { rng } from './yards.js';
import { WALL } from './builds.js';

const I = [0, 0, 0, 1];
const r4 = (v) => +v.toFixed(4);

/**
 * The walls for this ground and yard plan: a list of builds {kind: 'wall', p, q, secs} for sim/builds.js to
 * give ids and emit (secs: [{p: [x, y, z] (world, the section's front-face foot at its start), yaw, len, h, t}]).
 * o = {seed, share, reach (m from the origin, square), avoid: [{x, z, r}] (circles), boxes: [{x, z, yaw, hx, hz}]
 *      (rotated rectangles), streets (plan.streets), streetBlend, trunk: [[x, z]...], trunkR}
 */
export function planWalls(t, o) {
  if (!t || !(o.share > 0)) return [];
  const R = rng((o.seed | 0) * 104729 + 31), lines = ledgeLines(t), out = [], H = t.spec.ledgeH;
  const near = (x, z, m) => {
    if (Math.abs(x) > o.reach || Math.abs(z) > o.reach) return true;
    for (const st of o.streets || []) if (z > st.z0 - (st.l0 || 0) - o.streetBlend - m && z < st.z1 + (st.l1 || 0) + o.streetBlend + m) return true;
    for (const c of o.avoid) if (Math.hypot(x - c.x, z - c.z) < c.r + m) return true;
    for (const b of o.boxes) {
      const ca = Math.cos(b.yaw), sa = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx * ca - dz * sa) < b.hx + m && Math.abs(dx * sa + dz * ca) < b.hz + m) return true;
    }
    for (const [tx, tz] of o.trunk || []) if (Math.hypot(x - tx, z - tz) < (o.trunkR || 0) + m) return true;
    return false;
  };
  const walled = new Map();                                // ledge number -> whether it gets a wall (one roll per ledge)
  for (const line of lines) {
    if (!walled.has(line.ledge)) walled.set(line.ledge, R() < o.share);
    if (!walled.get(line.ledge)) continue;
    // resample the line every SPAN m
    const P = line.pts, pts = [P[0]];
    let carry = 0;
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let s = WALL.SPAN - carry;
      while (s <= d) { pts.push([a[0] + (b[0] - a[0]) * s / d, a[1] + (b[1] - a[1]) * s / d]); s += WALL.SPAN; }
      carry = d - (s - WALL.SPAN);
    }
    const clear = (sec) => !![0, 0.5, 1].every((f) => !near(sec.p[0] + sec.ux * sec.len * f + sec.nx * sec.t / 2, sec.p[2] + sec.uz * sec.len * f + sec.nz * sec.t / 2, 0.6));
    // the strict fit: sec (fits and is clear), null (no sharp face here), or false (something else stands here)
    const n = pts.length - 1, S = [];
    for (let i = 1; i <= n; i++) { const sec = section(t, pts[i - 1], pts[i], H); S.push(sec && !clear(sec) ? false : sec); }
    // bridge short gaps of unfitted ground between two fitted sections with a looser fit
    for (let i = 0; i < n; i++) {
      if (S[i] !== null || i === 0 || !S[i - 1]) continue;
      let j = i; while (j < n && S[j] === null) j++;
      if (j < n && S[j] && j - i <= WALL.BRIDGE) {
        const fill = [];
        for (let k = i; k < j; k++) { const sec = section(t, pts[k], pts[k + 1], H, WALL.LOOSE); fill.push(sec && clear(sec) ? sec : null); }
        if (fill.every(Boolean)) fill.forEach((sec, k) => { S[i + k] = sec; });
      }
      i = j - 1;
    }
    let run = null;
    const flush = () => { if (run && run.length) out.push({ kind: 'wall', p: [0, 0, 0], q: I, secs: run }); run = null; };
    for (const sec of S) {
      if (!sec) { flush(); continue; }
      (run || (run = [])).push({ p: sec.p.map(r4), yaw: r4(sec.yaw), len: r4(sec.len), h: r4(sec.h), t: r4(sec.t) });
    }
    flush();
  }
  return out;
}

/**
 * One section from a to b ([x, z]; the upper ground on the (-dz, dx) side), fitted to the ground, or null.
 * fit: {STEEP (the face climbs faster than this), STEP (and by at least this share of a ledge), T_MAX (over at
 * most this width, m)}; WALL itself is the strict fit, WALL.LOOSE the one for bridging a short gap.
 */
function section(t, a, b, H, fit = WALL) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.3) return null;
  const ux = dx / L, uz = dz / L, nx = -uz, nz = ux, ds = 0.05, S = 1.2;
  let front = Infinity, back = -Infinity, low = Infinity, top = -Infinity;
  for (const f of [0, 0.25, 0.5, 0.75, 1]) {
    const cx = a[0] + dx * f, cz = a[1] + dz * f, y = (s) => groundY(t, cx + nx * s, cz + nz * s);
    // the steep stretch across the ledge line: where the ground climbs faster than STEEP
    let s0 = null, s1 = null;
    for (let s = -S; s < S; s += ds) if ((y(s + ds) - y(s)) / ds > fit.STEEP) { if (s0 === null) s0 = s; s1 = s + ds; }
    if (s0 === null) return null;
    if (y(s1) - y(s0) < fit.STEP * H) return null;              // levelled by a pad or a street
    front = Math.min(front, s0); back = Math.max(back, s1);
    low = Math.min(low, y(s0), y(s0 - WALL.FACE)); top = Math.max(top, y(s1), y(s1 + 0.3));
  }
  if (back - front > fit.T_MAX) return null;               // not a sharp face here
  front -= WALL.FACE;                                         // the blocks stand in front of the slope
  const foot = low - WALL.FOOT, h = top + WALL.CAP - foot;
  return { p: [a[0] + nx * front, foot, a[1] + nz * front], yaw: Math.atan2(-dz, dx), len: L, h, t: back - front, ux, uz, nx, nz };
}
