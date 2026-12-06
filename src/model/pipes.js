// Buried water and gas lines (D218). Shared, pure data: the host lays them out (sim/pipes.js) and sends them in one
// 'pipes' event; breaks, shut-offs, the metal detector and the yard flags are events too.
//
// Under every street a water main runs 2 m in from its +z side (the hydrants' side) and a gas main 2 m in from its
// -z side (the poles' side), the whole length of the street. Each hydrant has a lateral off the water main. Each house
// has a water service from the main across to a meter lid just inside its lot, then on to its front wall, and a gas
// service from the gas main straight to a gas meter on its front wall near a corner.
//
// world.pipes = {
//   list:   [{id, k: 'ws' | 'wm' | 'wl' | 'gs' | 'gm' (water service, main, hydrant lateral; gas service, main),
//             a: [x, z], b: [x, z] (ends, seen from above), d: m deep (top of the pipe under the ground),
//             x: [x, y, z] where it broke (on the ground over it), f: 1 while it leaks (until shut off)}],
//   lids:   [[x, z]] water meter lids, meters: [[x, y, z, ry]] gas meters on house walls (y: their foot),
//   det:    player id holding the metal detector, -1 when it is in its case on the log truck,
//   flags:  [{id, p: [x, y, z], c: 'w' | 'g' | 'x' (blue water, yellow gas, white unsure), by: who planted it}],
//   hit:    1 once any line broke this job }

import { CFG } from '../config.js';

export const WATER = new Set(['ws', 'wm', 'wl']);
export const isWater = (k) => WATER.has(k);
export const isMain = (k) => k === 'wm' || k === 'gm' || k === 'wl';
export const PIPE_NAME = { ws: 'water service line', wm: 'water main', wl: 'hydrant line', gs: 'gas service line', gm: 'gas main' };
// the metal detector's case, under the passenger (+z) side of the log truck's bed, opposite the hose drawer (truck frame)
export const DET_CASE = { c: [-0.35, 0.84, 0.93], h: [0.6, 0.2, 0.32] };
export const DET_FRONT = [DET_CASE.c[0], DET_CASE.c[1], DET_CASE.c[2] + DET_CASE.h[2]];
export const FLAG = { H: 0.75, W: 0.12, R: 0.004 };       // a wire yard flag: stem height, flag size, wire radius
export const DET_AHEAD = 1.0;                            // m in front of the one holding it that the detector's ring sweeps

/** A broken line's fountain (water: height m, flow L/s) or flame (gas: height m, radius m). */
export const fountH = (p) => (isMain(p.k) ? CFG.LEAK_H_MAIN : CFG.LEAK_H_SERVICE);
export const fountQ = (p) => (isMain(p.k) ? CFG.LEAK_Q_MAIN : CFG.LEAK_Q_SERVICE);
export const flameH = (p) => (p.k === 'gm' ? CFG.GAS_H_MAIN : CFG.GAS_H_SERVICE);
export const flameR = (p) => (p.k === 'gm' ? 0.9 : 0.35);

export function newPipes() { return { list: [], lids: [], meters: [], det: -1, flags: [], hit: 0 }; }

export function applyPipes(P, ev) {
  switch (ev.t) {
    case 'pipes': Object.assign(P, newPipes(), { list: ev.list.map((x) => ({ ...x })), lids: ev.lids || [], meters: ev.meters || [] }); break;
    case 'pipe': {                       // a line broke (x: where), or its leak was shut off (dry)
      const x = P.list.find((q) => q.id === ev.id); if (!x) break;
      if (ev.dry) delete x.f; else { x.x = ev.x; x.f = 1; P.hit = 1; }
      break;
    }
    case 'det': P.det = ev.h; break;     // the metal detector taken (h: who) or put back in its case (-1)
    case 'flag':
      if (ev.del) P.flags = P.flags.filter((f) => f.id !== ev.id);
      else P.flags.push({ id: ev.id, p: ev.p, c: ev.c, ...(ev.by !== undefined ? { by: ev.by } : {}) });
      break;
  }
}

/** Distance in x, z from (x, z) to the segment a-b, and the share t along it of the nearest point. */
export function segDist2(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1e-9;
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
  return { d: Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t), t };
}

/** What the metal detector reads with its ring over (x, z): s 0..1, strongest right over a shallow pipe, nothing past
 *  DETECT_DEPTH; k the kind of the pipe giving it ('w' or 'g', or '' when nothing). */
export function signalAt(P, x, z) {
  let s = 0, k = '';
  const R = Math.max(0.05, CFG.DETECT_R), D = Math.max(0.1, CFG.DETECT_DEPTH);
  for (const p of P.list) {
    // (a quick way past pipes far off: the box round the segment, grown by 3 R)
    if (x < Math.min(p.a[0], p.b[0]) - 3 * R || x > Math.max(p.a[0], p.b[0]) + 3 * R || z < Math.min(p.a[1], p.b[1]) - 3 * R || z > Math.max(p.a[1], p.b[1]) + 3 * R) continue;
    const { d } = segDist2(x, z, p.a, p.b), v = Math.exp(-((d / R) ** 2)) * Math.max(0, 1 - p.d / D);
    if (v > s) { s = v; k = isWater(p.k) ? 'w' : 'g'; }
  }
  return { s, k };
}

/** Where the detector's ring is for someone standing at t ([x, z]) looking along yaw. */
export function ringAt(t, yaw) { return [t[0] - Math.sin(yaw) * DET_AHEAD, t[1] - Math.cos(yaw) * DET_AHEAD]; }
