// Tether ropes and water bags (D186). Plain data, part of the world model.
//
// A tether is a rope a camera drone put over a branch (the pilot flies over it and presses {tether}: in life a throw
// weight goes over and the climber on the ground cinches a slipknot; that part is skipped). It is tied round the wood
// at `p` (piece-local on segment `seg`, on the underside of the bark) and hangs straight down from there, L m of it,
// to its end: the tie point, where water bags are tied.
//
// A water bag is a latex party balloon that does not burst: empty it is a limp 3 g scrap; with w litres of water in
// it, it is a ball holding them (a litre is a kilogram). Bags hang under the tie point on a short neck, and the tie
// point never lets one touch the ground: when the balloon is too big for the rope's length (or the branch bends down
// under it), the tie point is moved up the rope as far as it takes (a cheat, the owner's). Everything here is worked
// out from the model and the wood's pose, so every machine draws the same thing without anything sent.
//
// world.water = {
//   spigot: {p: [x, y, z] its foot on the ground, ry: which way its tap faces} | null,
//   hose: null (coiled on the spigot) | {h: player id holding its end} | {p: [x, y, z] lying in a pile there},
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
/** kg of a bag with w litres in it. */
export function bagMass(w) { return Math.max(0, w) + CFG.BAG_M0; }

/**
 * Where a tether's rope and its bags are, from where its knot is now (A: [x, y, z] world).
 * Returns {tie: [x, y, z], L: the rope's length to it now, hang: true if the bags hang from it (false: the knot is so
 * low that they sit on the ground, as when its wood lies there), bags: [{b, c: [x, y, z] the ball's middle, r}]}.
 * bags: the world.water.bags tied to this tether.
 */
export function hangLayout(terrain, t, A, bags) {
  const n = bags.length, g = groundY(terrain, A[0], A[2]);
  let need = 0;                                  // m from the tie point down to the bottom of the biggest ball, and clear of the ground
  for (const b of bags) need = Math.max(need, CFG.BAG_NECK + 2 * bagRadius(b.w) + CFG.BAG_CLEAR);
  const room = A[1] - g - need;                  // how far below the knot the tie point can be
  const L = Math.max(0, Math.min(t.L, room)), hang = room > 0.02 || !n;
  const tie = [A[0], A[1] - (n && !hang ? 0 : L), A[2]];
  const out = [];
  bags.forEach((b, i) => {
    const r = bagRadius(b.w);
    // one hangs straight down; more hang round the tie point in a bunch, each pushed out by its own size
    const a = i * 2.4, s = n > 1 ? r * 0.85 + 0.02 : 0;
    const c = hang ? [tie[0] + Math.cos(a) * s, tie[1] - CFG.BAG_NECK - r, tie[2] + Math.sin(a) * s]
      : [A[0] + Math.cos(a) * s * 1.6, groundY(terrain, A[0], A[2]) + r * 0.85, A[2] + Math.sin(a) * s * 1.6];
    out.push({ b, c, r });
  });
  return { tie, L, hang, bags: out };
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
    case 'bag': {                    // a bag made (off a chipper's rack), moved (tied, held, on the ground) or gone (del)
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
