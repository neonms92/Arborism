// Tether ropes and water bags (D187). Plain data, part of the world model.
//
// A tether is a rope a camera drone put over a branch (the pilot flies over it and presses {tether}: in life a throw
// weight goes over and the climber on the ground cinches a slipknot; that part is skipped). It is tied round the wood
// at `p` (piece-local on segment `seg`, on the underside of the bark) and hangs straight down from there, L m of it,
// to its end: the tie point, where water bags are tied.
//
// A water bag is a latex party balloon: empty it is a limp 3 g scrap; with w litres of water in it, it holds them (a
// litre is a kilogram): a ball up to BAG_TEAR_W0, then stretching into a teardrop, narrow at the neck, as it fills on
// to BAG_TEAR_W1 (bagShape). It bursts (sim/water.js, D190) at BAG_MAX, when hit hard enough, when a drone flies into
// it or its rope, or when the branch its rope is on falls. Bags hang under the tie point on a short neck, and the tie
// point never lets one touch the ground: when the balloon is too big for the rope's length (or the branch bends down
// under it), the tie point is moved up the rope as far as it takes (a cheat, the owner's). Everything here is worked
// out from the model and the wood's pose, so every machine draws the same thing without anything sent.
//
// world.water = {
//   spigot: {p: [x, y, z] its foot on the ground, ry: which way its tap faces} | null,
//   hose: null (coiled on the spigot) | {h: player id holding its end} | {p: [x, y, z] lying in a pile there}
//         | {b: bag id its end is in (filling it)},
//   tethers: [{id, seg, p: [3], L, by: player id of the pilot}],
//   bags: [{id, c: colour index, w: litres, at: {t: tether id} | {h: player id} | {g: [x, y, z] on the ground}}],
// }

import { CFG } from '../config.js';
import { groundY } from './terrain.js';

export const BAG_COLORS = [0xe8402a, 0x2f7fe0, 0xf2c12e, 0x3fb04a, 0xe25fae, 0xf08a24, 0x8c5ad8, 0x2fc2c8];

export function newWater() { return { spigot: null, hose: null, tethers: [], bags: [] }; }

/** m: the radius of a balloon with w litres in it (empty: BAG_R0, a deflated one). */
export function bagRadius(w) {
  return Math.max(CFG.BAG_R0, Math.cbrt(3 * Math.max(0, w) / 1000 / (4 * Math.PI)));
}
// A balloon's outline (D190), a lathe of radius 1: x = sin t * sin(t/2)^m, y = e cos t, t from 0 at the neck to pi at
// the bottom. m = 0, e = 1 is a ball; m = 1 a teardrop, e its stretch. The shapes are kept for TEAR_STEPS steps of
// fill between BAG_TEAR_W0 and BAG_TEAR_W1.
const TEAR_STEPS = 32, PROFILE_N = 24, shapes = new Map();
function unitShape(q) {
  const key = q + ':' + CFG.BAG_TEAR + ':' + CFG.BAG_STRETCH;
  let u = shapes.get(key); if (u) return u;
  const k = q / TEAR_STEPS, m = CFG.BAG_TEAR * k, e = 1 + CFG.BAG_STRETCH * k, pts = [];
  for (let i = 0; i <= PROFILE_N; i++) {
    const t = Math.PI * i / PROFILE_N;
    pts.push([Math.sin(t) * Math.pow(Math.sin(t / 2), m), e * Math.cos(t)]);
  }
  let V = 0, rx = 0;
  for (let i = 0; i < PROFILE_N; i++) {     // discs between the points (a ball's volume to 1 %; the scale k below makes it exact)
    const x = (pts[i][0] + pts[i + 1][0]) / 2;
    V += Math.PI * x * x * (pts[i][1] - pts[i + 1][1]);
    rx = Math.max(rx, pts[i][0]);
  }
  u = { q, k, pts, V, rx, e };
  shapes.set(key, u);
  return u;
}
/**
 * A balloon with w litres in it: {q: its shape step (0 a ball .. TEAR_STEPS the full teardrop), k: the scale of the
 * unit outline (unitShape(q).pts) that holds w, rx: m its widest radius, up / dn: m from its middle to its neck / to
 * its bottom, pts: the unit outline [[x, y], ...] neck first}. Empty, it is a limp BAG_R0 ball.
 */
export function bagShape(w) {
  const f = (Math.max(0, w) - CFG.BAG_TEAR_W0) / Math.max(1, CFG.BAG_TEAR_W1 - CFG.BAG_TEAR_W0);
  const u = unitShape(Math.round(Math.min(1, Math.max(0, f)) * TEAR_STEPS));
  const k = Math.max(CFG.BAG_R0, Math.cbrt(Math.max(0, w) / 1000 / u.V));
  return { q: u.q, k, rx: k * u.rx, up: k * u.e, dn: k * u.e, pts: u.pts };
}
export { TEAR_STEPS };

/** kg of a bag with w litres in it. */
export function bagMass(w) { return Math.max(0, w) + CFG.BAG_M0; }

/**
 * Where a tether's rope and its bags are, from where its knot is now (A: [x, y, z] world).
 * Returns {tie: [x, y, z], L: the rope's length to it now, hang: true if the bags hang from it (false: the knot is so
 * low that they sit on the ground, as when its wood lies there), low: true if the tie point had to move up the rope
 * (the biggest bag is down as far as it goes), bags: [{b, c: [x, y, z] the balloon's middle, r: its widest radius,
 * h: from its middle to its neck or bottom, sh: bagShape}]}.
 * bags: the world.water.bags tied to this tether.
 */
export function hangLayout(terrain, t, A, bags) {
  const n = bags.length, g = groundY(terrain, A[0], A[2]);
  let need = 0;                                  // m from the tie point down to the bottom of the biggest ball, and clear of the ground
  const sh = bags.map((b) => bagShape(b.w));
  for (const x of sh) need = Math.max(need, CFG.BAG_NECK + x.up + x.dn + CFG.BAG_CLEAR);
  const room = A[1] - g - need;                  // how far below the knot the tie point can be
  const L = Math.max(0, Math.min(t.L, room)), hang = room > 0.02 || !n;
  const tie = [A[0], A[1] - (n && !hang ? 0 : L), A[2]];
  const out = [];
  bags.forEach((b, i) => {
    const x = sh[i], r = x.rx;
    // one hangs straight down; more hang round the tie point in a bunch, each pushed out by its own size
    const a = i * 2.4, s = n > 1 ? r * 0.85 + 0.02 : 0;
    const c = hang ? [tie[0] + Math.cos(a) * s, tie[1] - CFG.BAG_NECK - x.up, tie[2] + Math.sin(a) * s]
      : [A[0] + Math.cos(a) * s * 1.6, groundY(terrain, A[0], A[2]) + r * 0.85, A[2] + Math.sin(a) * s * 1.6];
    out.push({ b, c, r, h: hang ? x.up : r, sh: x });
  });
  return { tie, L, hang, low: n > 0 && t.L > room - 1e-6, bags: out };
}

/** The bags tied to tether id. */
export function bagsOn(water, id) { return water.bags.filter((b) => b.at.t === id); }
/** The bag player id holds, or null. */
export function bagHeld(water, id) { return water.bags.find((b) => b.at.h === id) || null; }

/** Apply a water event (world.apply hands them on). */
export function applyWater(W, ev) {
  switch (ev.t) {
    case 'spigot': W.spigot = ev.spigot; break;
    case 'hose': W.hose = ev.hose || null; break;
    case 'tether':
      if (ev.add) W.tethers.push(ev.add);
      if (ev.del !== undefined) W.tethers = W.tethers.filter((t) => t.id !== ev.del);
      break;
    case 'bag': {                    // a bag made (off a chipper's rack), moved (tied, held, on the ground) or gone (del; pop: it burst)
      const i = W.bags.findIndex((b) => b.id === ev.id);
      if (ev.del) { if (i >= 0) W.bags.splice(i, 1); break; }
      if (i < 0) W.bags.push({ id: ev.id, c: ev.c || 0, w: ev.w || 0, at: ev.at });
      else { W.bags[i].at = ev.at; if (ev.w !== undefined) W.bags[i].w = ev.w; }
      break;
    }
    case 'bagw':                     // water in or out: [[bag id, litres now], ...]
      for (const [id, w] of ev.l) { const b = W.bags.find((x) => x.id === id); if (b) b.w = w; }
      break;
  }
}
