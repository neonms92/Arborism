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
// Fire hoses and street hydrants (D202, replacing D187's spigot and garden hose): hydrants stand along the streets;
// fire hoses are rolled up in a wide drawer under the driver's side of the log truck's bed. A hose taken out is
// coupled to a hydrant, and its nozzle sprays (or fills a bag). A hydrant hit hard enough breaks off: the water throws
// it into the sky (a loose piece, like a broken drone's, world.droneBits k 'hyd') and goes on running out of the
// standpipe left behind, a fountain, until the water company shuts it off.
//
// world.water = {
//   hydrants: [{id, p: [x, y, z] its foot on the ground, ry: which way its front outlet faces, b: 1 once broken,
//              f: 1 while its fountain runs, lk: the heading of a leak's crack once it has sprung one (D224)}],
//   hoses: [{id, y: hydrant id it is coupled to (-1: none), and one of h: player id holding the nozzle |
//            p: [x, y, z] lying in a pile there | b: bag id its nozzle is in (filling it)}] (in the drawer: not listed),
//   tethers: [{id, seg, p: [3], L, by: player id of the pilot, e: where its end is when it does not hang (D222)}],
//     e absent: the end hangs, L m below the knot (its tie point). e {h: player id}: someone carries the end about
//     (the rope pays out as far as they go). e {seg, p}: tied off on standing wood (another tree, a pole, a mailbox
//     post) through a friction device at p (piece-local, on the bark), L the rope's length knot to device as hauled.
//     e {h, g: 1}: a G.O.E. h grips it, L its length knot to hand, and pulls (D225).
//     e {claw: 1}: tied to the loader's claw, L its length knot to claw. e {hyd: id}: tied round a fire hydrant.
//   bags: [{id, c: colour index, w: litres, at: {t: tether id} | {h: player id} | {g: [x, y, z] on the ground}}],
// }

import { CFG } from '../config.js';
import { groundY } from './terrain.js';
import { standSegs, trunkOf } from './stands.js';
import { modProxies, compose } from './builds.js';

export const BAG_COLORS = [0xe8402a, 0x2f7fe0, 0xf2c12e, 0x3fb04a, 0xe25fae, 0xf08a24, 0x8c5ad8, 0x2fc2c8];

export function newWater() { return { hydrants: [], hoses: [], tethers: [], bags: [] }; }

// A hydrant's shape, as the sim collides it and the view draws it (m, its foot at 0): a barrel, the bonnet on top, two
// side outlets and a big front one (the steamer) facing +z of its own frame; broken, a standpipe stub is left.
export const HYDRANT = { R: 0.13, H: 0.62, TOP: 0.82, OUT_Y: 0.45, OUT_L: 0.13, STUB: 0.14, STUB_R: 0.1 };
/** Where outlet k (0 the front, 1 and 2 the sides) of hydrant h is, and which way it points: {p: [3], d: [3]} world. */
export function hydrantOutlet(h, k) {
  const a = h.ry + [0, Math.PI / 2, -Math.PI / 2][k % 3], s = Math.sin(a), c = Math.cos(a), r = HYDRANT.R + HYDRANT.OUT_L;
  return { p: [h.p[0] + s * r, h.p[1] + HYDRANT.OUT_Y, h.p[2] + c * r], d: [s, 0, c] };
}
/** Where a broken hydrant's fountain comes out (the top of its standpipe). */
export function fountainAt(h) { return [h.p[0], h.p[1] + HYDRANT.STUB, h.p[2]]; }
/** The hose player id holds, or null. */
export function hoseHeld(water, id) { return water.hoses.find((x) => x.h === id) || null; }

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

// The trunks of the dormant yard trees, poles and mailbox posts (model/stands.js: no wood in the model until woken), as
// rope obstacles (model/ropepath.js) so a carried or tied tether rope goes round them too. Ids are negative (no
// segment has one). Grown once per stand and kept.
const trunks = new WeakMap();
export function standObstacles(stands) {
  const out = [];
  if (!stands || !stands.list) return out;
  stands.list.forEach((s, i) => {
    if (s.piece) return;
    let o = trunks.get(s);
    if (!o) {
      let n = 0;
      o = trunkOf(standSegs(stands, s, () => ++n)).map((g, k) => ({ id: -1 - i * 64 - k, a: g.a, b: g.b, r0: g.r0, r1: g.r1 }));
      trunks.set(s, o);
    }
    for (const x of o) out.push(x);
  });
  return out;
}

// Everything else a tether rope goes round (D222), as rope obstacles: the intact modules of the builds still in place
// (houses, sheds, fences, walls, cars, mailbox boxes) as their collision boxes ({box}, bm: [build id, module index]),
// and the standing hydrants (a capsule, hyd: its id). The wood and the dormant trunks come first (standObstacles).
const modBoxes = new WeakMap();
function boxesOf(b, i) {
  const m = b.mods[i];
  let L = modBoxes.get(m);
  if (!L) {
    L = modProxies(m).map((pt, k) => {
      const f = compose(m.p, m.q, pt.c, pt.q), g = compose(b.p, b.q, f.p, f.q), r = Math.hypot(pt.h[0], pt.h[1], pt.h[2]);
      return { id: `b${b.id}:${i}:${k}`, box: { c: g.p, q: g.q, h: pt.h }, a: g.p, b: g.p, r0: r, r1: r, bm: [b.id, i] };
    });
    modBoxes.set(m, L);
  }
  return L;
}
export function tetherObstacles(world) {
  const out = standObstacles(world.stands);
  for (const b of world.builds || []) b.mods.forEach((m, i) => { if (!m.ids && m.body === b.id) for (const o of boxesOf(b, i)) out.push(o); });
  for (const h of (world.water && world.water.hydrants) || []) {
    if (h.b) continue;
    out.push({ id: `h${h.id}`, a: [h.p[0], h.p[1], h.p[2]], b: [h.p[0], h.p[1] + HYDRANT.TOP - HYDRANT.R, h.p[2]], r0: HYDRANT.R, r1: HYDRANT.R, hyd: h.id });
  }
  return out;
}
/** Where a tether tied to hydrant h is tied (round its barrel under the bonnet). */
export function hydrantTie(h) { return [h.p[0], h.p[1] + HYDRANT.OUT_Y + 0.1, h.p[2]]; }

/** The bags tied to tether id. */
export function bagsOn(water, id) { return water.bags.filter((b) => b.at.t === id); }
/** The bag player id holds, or null. */
export function bagHeld(water, id) { return water.bags.find((b) => b.at.h === id) || null; }

/** Apply a water event (world.apply hands them on). */
export function applyWater(W, ev) {
  switch (ev.t) {
    case 'hydrants': W.hydrants = ev.list.map((h) => ({ ...h })); W.hp = 1; break;   // (hp: put up for this job)
    case 'hydrant': {                // a hydrant broke off (b), or its fountain was shut off (dry)
      const h = W.hydrants.find((x) => x.id === ev.id); if (!h) break;
      if (ev.b) { h.b = 1; h.f = 1; for (const x of W.hoses) if (x.y === h.id) x.y = -1; }
      if (ev.dry) h.f = 0;
      if (ev.lk !== undefined) h.lk = ev.lk;   // sprang a leak (D224): lk the crack's heading (rad, world, atan2(z, x))
      break;
    }
    case 'hose': {                   // a hose out of the drawer, moved, coupled (y) or put back (del)
      const i = W.hoses.findIndex((x) => x.id === ev.id);
      if (ev.del) { if (i >= 0) W.hoses.splice(i, 1); break; }
      const x = { id: ev.id, y: ev.y ?? (i >= 0 ? W.hoses[i].y : -1), ...ev.at };
      if (i < 0) W.hoses.push(x); else W.hoses[i] = x;
      break;
    }
    case 'tether':
      if (ev.add) W.tethers.push(ev.add);
      if (ev.set !== undefined) {      // its end picked up, tied off or let hang again (e), its length hauled (L) (D222)
        const t = W.tethers.find((x) => x.id === ev.set);
        if (t) { if ('e' in ev) { if (ev.e) t.e = ev.e; else delete t.e; } if (ev.L !== undefined) t.L = ev.L; }
      }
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
