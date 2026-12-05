// Host only: divots, the holes wood digs when it lands hard on the ground (D209).
//
// The ground stays a hard surface (the heightfield and sim/ground.js): wood does not visibly bury itself. What a
// blow would have dug is worked out at the moment of impact, from one rule for every piece of wood:
//
//   the energy of the blow, E = 1/2 m_eff v_n^2 (as sim/pavers.js takes it: v_n the speed the wood was closing on
//   the ground at the contact before this step, m_eff the mass it presents there), is spent pushing the area
//   that strikes into soil that resists with SOIL_Q per m2. Each segment touching the ground strikes with its end
//   face (pi r^2 sin(phi), phi its angle to the ground) and, as it goes in, a strip 2r wide along its length that
//   grows with depth x as x / tan(phi), up to the segment's whole length: a log landing flat strikes with all of
//   it at once, one landing end first with its end alone. The hole is as deep as d where
//   E = SOIL_Q x integral from 0 to d of A(x) dx.
//
// Paving (pavers, driveway slabs, street asphalt) resists SOIL_Q_PAVED or SOIL_Q_ASPHALT times more, and is not dug
// (it cracks by its own rule, sim/pavers.js): only bare ground gets a divot. A divot at least DIVOT_MIN deep is a
// 'divot' event (model: world.divots), one per segment that struck, as long as the strip it struck with and as wide,
// plus DIVOT_SPREAD of its depth all round (the soil thrown up round the hole). A divot dug where one already is
// replaces it if deeper. Only wood digs for now; players, the chipper and the loader do not.

import { CFG } from '../config.js';
import { segLen } from '../model/world.js';
import { paverAt } from '../model/pavers.js';
import * as THREE from '../../vendor/three/three.module.js';

const TOUCH = 0.01;           // m: contact points this much further than the nearest still count (as sim/pavers.js)
const DX = 0.002;             // m: depth step when working out how deep a blow goes
const DMAX = 3;               // m: no hole deeper than this
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

/**
 * Depth (m) that energy E (J) digs into soil of resistance Q (Pa) with the segments `parts` [{r, sin, L, off}]: each
 * strikes with its end face (pi r^2 sin) and a strip 2r wide along it, as long as the length of it within the depth
 * reached (plus SOIL_GIVE, the soil's give) at its angle, up to all of it; a part `off` m further from the ground than
 * the nearest joins in once the hole is that deep.
 */
export function holeDepth(E, Q, parts) {
  if (!(E > 0) || !(Q > 0) || !parts.length) return 0;
  const give = Math.max(0, CFG.SOIL_GIVE);
  let x = 0, left = E / Q;           // m3 of soil to push aside
  while (x < DMAX) {
    let A = 0;
    for (const p of parts) {
      const xi = x + DX / 2 - (p.off || 0); if (xi < 0) continue;
      const cos = Math.sqrt(1 - p.sin * p.sin);
      A += Math.PI * p.r * p.r * p.sin + 2 * p.r * Math.min(p.L * cos, (xi + give) * cos / Math.max(1e-6, p.sin));
    }
    if (A > 0 && A * DX >= left) return x + left / A;
    left -= A * DX; x += DX;
  }
  return DMAX;
}

/** Distance from point c [x, y, z, ...] to the segment from a to b. */
function axisDist(c, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l2 = dx * dx + dy * dy + dz * dz || 1e-9;
  const t = Math.min(1, Math.max(0, ((c[0] - a.x) * dx + (c[1] - a.y) * dy + (c[2] - a.z) * dz) / l2));
  return Math.hypot(c[0] - a.x - dx * t, c[1] - a.y - dy * t, c[2] - a.z - dz * t);
}

export class Divots {
  constructor(sim) {
    this.sim = sim;
    this.log = null;             // set to [] in the console to see every blow: arb.sim.divots.log = []
  }

  /** After the physics step, before sim/pavers.js clears what touched the ground and the velocities from before it. */
  post() {
    const sim = this.sim, P = sim.pavers, g = P.ground;
    if (!g || !P.touch.size) return;
    const gt = g.translation(), gx = gt.x, gy = gt.y, gz = gt.z;
    // what touched the ground, by body: each wood segment's contact points
    const byBody = new Map();
    for (const h of P.touch) {
      const seg = sim.colSeg.get(h); if (seg === undefined) continue;
      const col = sim.rapier.getCollider(h), body = col && col.parent();
      if (!body || !body.isDynamic()) continue;
      const cand = [];
      sim.rapier.contactPair(g, col, (man, flipped) => {
        const nm = man.normal(), s = nm.y < 0 ? -1 : 1;
        const n3 = [s * nm.x, s * nm.y, s * nm.z];
        // (the solver's contact points are in world space; the manifold's own are in the ground's frame (flipped: the
        // wood's), and the ground collider is never turned. The solver lists none on the heightfield.)
        const k = man.numSolverContacts();
        if (k) for (let i = 0; i < k; i++) { const sp = man.solverContactPoint(i), x = sp.x, y = sp.y, z = sp.z; cand.push([x, y, z, man.solverContactDist(i), n3]); }
        else for (let i = 0, n = man.numContacts(); i < n; i++) {
          if (flipped) continue;
          const lp = man.localContactPoint1(i), x = lp.x + gx, y = lp.y + gy, z = lp.z + gz;
          cand.push([x, y, z, man.contactDist(i), n3]);
        }
      });
      // (now and then the solver lists a point nowhere near the wood: keep those on it, within its radius of its axis)
      const s = sim.world.segs.get(seg); if (!s) continue;
      sim.segToWorld(s, s.a, _a); sim.segToWorld(s, s.b, _b);
      const rmax = Math.max(s.r0, s.r1) + 0.05;
      const on = cand.filter((c) => axisDist(c, _a, _b) <= rmax);
      if (!on.length) continue;
      let e = byBody.get(body.handle);
      if (!e) byBody.set(body.handle, e = { body, segs: new Map(), pts: [] });
      let sg = e.segs.get(seg);
      if (!sg) e.segs.set(seg, sg = []);
      for (const c of on) { sg.push(c); e.pts.push(c); }
    }
    for (const e of byBody.values()) this.blow(e);
  }

  blow(e) {
    const sim = this.sim, w = sim.world, body = e.body;
    // (on the heightfield Rapier gives no per-point impulses: the nearest points share the blow equally, as in pavers.js)
    let dmin = Infinity; for (const p of e.pts) dmin = Math.min(dmin, p[3]);
    const near = (p) => p[3] <= dmin + TOUCH;
    let n = 0, cx = 0, cy = 0, cz = 0, nx = 0, ny = 0, nz = 0;
    for (const p of e.pts) if (near(p)) { n++; cx += p[0]; cy += p[1]; cz += p[2]; nx += p[4][0]; ny += p[4][1]; nz += p[4][2]; }
    if (!n) return;
    cx /= n; cy /= n; cz /= n;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    if (!(ny > 0)) { nx = 0; ny = 1; nz = 0; }
    const pre = sim.pavers.vel.get(body.handle);
    let vx, vy, vz, wx, wy, wz;
    if (pre) [vx, vy, vz, wx, wy, wz] = pre;
    else { const v = body.linvel(); vx = v.x; vy = v.y; vz = v.z; const a = body.angvel(); wx = a.x; wy = a.y; wz = a.z; }
    const com = body.worldCom(), rx = cx - com.x, ry = cy - com.y, rz = cz - com.z;
    const vn = -((vx + wy * rz - wz * ry) * nx + (vy + wz * rx - wx * rz) * ny + (vz + wx * ry - wy * rx) * nz);
    if (!(vn > 0)) return;
    const el = body.effectiveWorldInvInertia().elements, m = body.mass();
    const ux = ry * nz - rz * ny, uy = rz * nx - rx * nz, uz = rx * ny - ry * nx;
    const q = ux * (el[0] * ux + el[1] * uy + el[2] * uz) + uy * (el[1] * ux + el[3] * uy + el[4] * uz) + uz * (el[2] * ux + el[4] * uy + el[5] * uz);
    const meff = 1 / (1 / Math.max(1e-6, m) + Math.max(0, q));
    const E = 0.5 * meff * vn * vn;
    // a quick way out for wood resting, rolling or barely dropped: even all of it on its end face would not reach DIVOT_MIN
    if (E < 1) return;

    // each segment that struck: its radius where it touched, its angle to the ground, its length
    const parts = [];
    for (const [id, pts] of e.segs) {
      const s = w.segs.get(id); if (!s) continue;
      let dm = Infinity; for (const p of pts) dm = Math.min(dm, p[3]);
      const mine = pts.filter((p) => p[3] <= dm + TOUCH);
      let px = 0, py = 0, pz = 0; for (const p of mine) { px += p[0]; py += p[1]; pz += p[2]; }
      px /= mine.length; py /= mine.length; pz /= mine.length;
      sim.segToWorld(s, s.a, _a); sim.segToWorld(s, s.b, _b);
      const ax = _b.x - _a.x, ay = _b.y - _a.y, az = _b.z - _a.z, L = Math.hypot(ax, ay, az) || segLen(s) || 1e-3;
      const t = Math.min(1, Math.max(0, ((px - _a.x) * ax + (py - _a.y) * ay + (pz - _a.z) * az) / (L * L)));
      const r = s.r0 + (s.r1 - s.r0) * t;
      const sin = Math.min(1, Math.abs((ax * nx + ay * ny + az * nz) / L));
      // which way the segment runs along the ground (for the divot's long side)
      const hx = ax - nx * (ax * nx + ay * ny + az * nz), hz = az - nz * (ax * nx + ay * ny + az * nz);
      parts.push({ seg: id, r, sin, L, off: Math.max(0, dm - dmin), p: [px, py, pz], yaw: Math.atan2(hx, hz), t });
    }
    if (!parts.length) return;

    // what it landed on: bare ground, or paving (pavers, slabs, asphalt)
    const pv = w.paving, pi = pv ? paverAt(pv.L, cx, cz) : -1, mat = pi >= 0 ? pv.L.list[pi].m || 'paver' : null;
    const Q = CFG.SOIL_Q * (mat === 'asphalt' ? CFG.SOIL_Q_ASPHALT : mat ? CFG.SOIL_Q_PAVED : 1);
    const d = holeDepth(E, Q, parts);
    if (this.log) this.log.push({ tick: sim.tick, E: Math.round(E), vn: +vn.toFixed(2), meff: Math.round(meff), d: +d.toFixed(3), on: mat || 'soil', parts: parts.map((p) => ({ seg: p.seg, r: +p.r.toFixed(3), sin: +p.sin.toFixed(3), off: +p.off.toFixed(3) })) });
    this.last = { E, d, vn, meff, mat, parts };
    if (mat || d < CFG.DIVOT_MIN) return;

    for (const p of parts) {
      const cos = Math.sqrt(1 - p.sin * p.sin);
      // the strip it went in with: its end face as seen from above, and as much of its length as reached that deep
      const dd = d - p.off; if (dd <= 0) continue;
      const len = Math.min(p.L * cos, (dd + Math.max(0, CFG.SOIL_GIVE)) * cos / Math.max(1e-6, p.sin)) + 2 * p.r * p.sin;
      const sp = CFG.DIVOT_SPREAD * d;
      // centred on the strip: from the point it touched toward the rest of the segment
      const dir = p.t < 0.5 ? 1 : -1, mid = Math.max(0, len / 2 - p.r * p.sin);
      const x = p.p[0] + Math.sin(p.yaw) * dir * mid, z = p.p[2] + Math.cos(p.yaw) * dir * mid;
      this.dig([x, z], p.yaw, p.r + sp, Math.max(p.r, len / 2) + sp, dd);
    }
  }

  /** A divot at [x, z], its long side along yaw: half width a, half length b, d deep. Replaces one already there if deeper. */
  dig(at, yaw, a, b, d) {
    const sim = this.sim, list = sim.world.divots;
    const old = list.find((v) => Math.hypot(v.p[0] - at[0], v.p[2] - at[1]) < Math.min(v.a, a));
    if (old && old.d >= d) return;
    const r4 = (v) => +v.toFixed(4), x = r4(at[0]), z = r4(at[1]);
    sim.emit({ t: 'divot', id: old ? old.id : sim.world.newId(), p: [x, r4(sim.groundY(x, z)), z], yaw: r4(yaw), a: r4(a), b: r4(b), d: r4(d) });
  }
}
