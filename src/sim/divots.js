// Host only: divots, the holes wood digs when it lands hard on the ground (D209, made all-or-nothing in D218).
//
// The ground stays a hard surface (the heightfield and sim/ground.js): it never changes shape. A blow either digs a
// divot or does nothing, by one rule for every piece of wood: the force it lands with over the area that strikes.
// The force is m_eff v_n / DIVOT_T (v_n the speed the wood was closing on the ground at the contact before this step,
// m_eff the mass it presents there, as sim/pavers.js takes them; DIVOT_T how long the soil takes to stop it). The area
// is what touches within SOIL_GIVE of the ground: each segment's end face (pi r^2 sin(phi), phi its angle to the
// ground) and a strip 2r wide along it as far as SOIL_GIVE reaches at that angle, up to its whole length. At DIVOT_P
// or more, on bare ground (paving cracks instead, sim/pavers.js), it is a 'divot' event: a blunt teardrop of turned
// earth, its round end where the wood struck and its point the way the wood was going (along the wood, if it came
// straight down), as wide as the wood plus DIVOT_PAD and as long as the strip it struck with; DIVOT_CLODS clods of
// dirt fly up out of it (loose pieces that freeze where they land, like debris). Every buried line under it breaks
// (sim/pipes.js). A divot where one already is does nothing more. Only wood digs.

import { CFG } from '../config.js';
import { segLen } from '../model/world.js';
import { paverAt } from '../model/pavers.js';
import * as THREE from '../../vendor/three/three.module.js';

const TOUCH = 0.01;           // m: contact points this much further than the nearest still count (as sim/pavers.js)
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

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
      if (!e) byBody.set(body.handle, e = { body, segs: new Map(), pts: [], h });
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
    // the area that strikes: each segment touching within SOIL_GIVE of the ground
    const give = Math.max(1e-3, CFG.SOIL_GIVE);
    let A = 0, R = 0, len = 0, axis = null;
    for (const [id, pts] of e.segs) {
      const s = w.segs.get(id); if (!s) continue;
      let dm = Infinity; for (const p of pts) dm = Math.min(dm, p[3]);
      if (dm - dmin > give) continue;
      const mine = pts.filter((p) => p[3] <= dm + TOUCH);
      let px = 0, py = 0, pz = 0; for (const p of mine) { px += p[0]; py += p[1]; pz += p[2]; }
      px /= mine.length; py /= mine.length; pz /= mine.length;
      sim.segToWorld(s, s.a, _a); sim.segToWorld(s, s.b, _b);
      const ax = _b.x - _a.x, ay = _b.y - _a.y, az = _b.z - _a.z, L = Math.hypot(ax, ay, az) || segLen(s) || 1e-3;
      const t = Math.min(1, Math.max(0, ((px - _a.x) * ax + (py - _a.y) * ay + (pz - _a.z) * az) / (L * L)));
      const r = s.r0 + (s.r1 - s.r0) * t, an = (ax * nx + ay * ny + az * nz) / L, sin = Math.min(1, Math.abs(an)), cos = Math.sqrt(1 - sin * sin);
      const strip = Math.min(L * cos, (give - (dm - dmin)) * cos / Math.max(1e-6, sin));
      A += Math.PI * r * r * sin + 2 * r * strip;
      R = Math.max(R, r); len = Math.max(len, strip);
      // along the wood, away from the end that struck (for a blow straight down)
      if (!axis) { const k = t < 0.5 ? 1 : -1, hx = (ax - nx * an * L) * k, hz = (az - nz * an * L) * k, hl = Math.hypot(hx, hz); if (hl > 1e-3) axis = [hx / hl, hz / hl]; }
    }
    if (!(A > 0)) return;
    const F = meff * vn / Math.max(1e-3, CFG.DIVOT_T), Pa = F / A;
    const pv = w.paving, pi = pv ? paverAt(pv.L, cx, cz) : -1, mat = pi >= 0 ? pv.L.list[pi].m || 'paver' : null;
    if (this.log) this.log.push({ tick: sim.tick, P: Math.round(Pa), F: Math.round(F), A: +A.toFixed(4), vn: +vn.toFixed(2), meff: Math.round(meff), on: mat || 'soil' });
    this.last = { Pa, F, A, vn, meff, mat };
    if (mat || Pa < CFG.DIVOT_P) return;
    // which way it struck: how its contact was moving across the ground, else along the wood
    const sx = vx + wy * rz - wz * ry, sz = vz + wx * ry - wy * rx, ul = Math.hypot(sx, sz);
    const dir = ul > 0.5 ? [sx / ul, sz / ul] : axis || [0, 1];
    const a = R + CFG.DIVOT_PAD, b = Math.max(1.8 * a, len + a);
    this.dig([cx, cz], dir, a, b, e.h);
  }

  /** A divot at [x, z] (where the wood struck) pointing along unit dir ([x, z]) b long, a round its blunt end, dug by
   *  collider h. Nothing if one is there already. */
  dig(at, dir, a, b, h = -1) {
    const sim = this.sim, w = sim.world;
    if (w.divots.some((v) => Math.hypot(v.p[0] - at[0], v.p[2] - at[1]) < v.a)) return;
    const r4 = (v) => +v.toFixed(4), x = r4(at[0]), z = r4(at[1]), y = r4(sim.groundY(x, z)), yaw = Math.atan2(dir[0], dir[1]);
    // clods: thrown up and on the way it struck
    const bits = [];
    for (let i = 0; i < Math.max(0, Math.round(CFG.DIVOT_CLODS)); i++) {
      const s = (Math.random() - 0.5) * 1.6, f = 0.5 + Math.random() * 1.5, up = 2 + Math.random() * 1.8;
      const vx = dir[0] * f + dir[1] * s, vz = dir[1] * f - dir[0] * s;
      bits.push([w.newId(), r4(x + dir[0] * a * 0.6 + (Math.random() - 0.5) * a), r4(y + 0.08), r4(z + dir[1] * a * 0.6 + (Math.random() - 0.5) * a), r4(vx), r4(up), r4(vz)]);
    }
    sim.emit({ t: 'divot', id: w.newId(), p: [x, y, z], yaw: r4(yaw), a: r4(a), b: r4(b), bits });
    // every line under it breaks (sim/pipes.js), blamed on whoever sent the wood
    sim.pipes.dig(x, z, x + dir[0] * (b - a), z + dir[1] * (b - a), a, h >= 0 ? sim.awards.culprit(h) : -1);
  }
}
