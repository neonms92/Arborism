// Host only: the ground is solid (DECISIONS D88, D96, D177).
//
// On terrain the ground collider is a heightfield: a surface with nothing
// under it. A bit of wood pressed hard enough (a crown landing on a twig, a
// rope or the feed rollers dragging a branch over a ledge) can end up partly
// under that surface, and the heightfield's own contact can then push it
// either way: the piece is pinned through the ground.
//
// So the ground pushes on wood that is under its surface, and only on that
// (D177): every tick each wood segment on a moving body near the ground is
// taken in slices along its length. Each slice's volume under the surface
// (the part of its cross-section below the ground there) is pushed out along
// the ground's normal with GROUND_K x that volume x e^(depth / GROUND_LEN),
// depth being how far the middle of the buried part is under the surface:
// a little wood just under is pushed gently, wood driven deep is thrown out
// hard. Buried wood is also damped: the body loses velocity at
// GROUND_DAMP per second times the share of it that is underground (a log
// half buried stops quickly, a twig tip in the soil barely slows the branch).
// Nothing is pushed out faster than GROUND_V_MAX.
//
// A segment whose axis is under the surface stops colliding with the
// heightfield (collision groups), so the two pushes do not fight; once its
// whole axis is back at least half its radius above the surface, the
// ordinary contact takes over again. Flat ground (the 1 m slab the engine
// tests use) has a solid inside and needs none of this.

import * as THREE from '../../vendor/three/three.module.js';
import { CFG } from '../config.js';
import { segLen } from '../model/world.js';

// Rapier collision groups: memberships in the high 16 bits, filter in the low 16.
const GROUND = (0x0001 << 16) | 0xffff;     // the ground: in group 0, meets everything
const SUNK = (0xfffe << 16) | 0xfffe;       // wood inside the ground: not in group 0 and does not meet it
const ALL = 0xffffffff;                     // Rapier's default

const _p = [new THREE.Vector3(), new THREE.Vector3()], _c = new THREE.Vector3();

export class Ground {
  constructor(sim) {
    this.sim = sim;
    this.sunk = new Set();          // seg ids inside the ground now (their colliders do not meet it)
    this.log = null;                // set to [] in the console to see segments go in and come out
  }

  /** The ground collider was made again (sim.makeGround): give it its group and forget old state. */
  onGround(col) {
    if (col) col.setCollisionGroups(GROUND);
    this.sunk.clear();
  }

  /** A segment's collider was made again (sim.addCollider): it starts with the default groups. */
  onCollider(id) { this.sunk.delete(id); }

  /** Before the physics step. */
  pre(dt) {
    const sim = this.sim, w = sim.world;
    if (!w.terrain) { this.sunk.clear(); return; }
    const K = CFG.GROUND_K, Lg = Math.max(1e-3, CFG.GROUND_LEN), still = new Set();
    for (const [pid, body] of sim.bodies) {
      if (!body.isDynamic() || body.isSleeping()) {
        // a sleeping body keeps its state: just remember which of its segments are still in
        for (const s of w.segsOf(pid)) if (this.sunk.has(s.id)) still.add(s.id);
        continue;
      }
      let Vin = 0, Vall = 0, any = false, reach = 0;
      const com = body.worldCom(), cx = com.x, cy = com.y, cz = com.z;
      for (const s of w.segsOf(pid)) {
        const L = segLen(s), rm = (s.r0 + s.r1) / 2;
        Vall += Math.PI * rm * rm * L;
        const col = sim.segCol.get(s.id); if (!col) continue;
        if (!this.sunk.has(s.id)) {
          // too high for any of it to reach the ground (half its length, its radius, and a margin): skip
          const t = col.translation();
          if (t.y - sim.groundY(t.x, t.z) > 0.6 * L + s.r0 + 0.1) continue;
        }
        sim.segToWorld(s, s.a, _p[0]); sim.segToWorld(s, s.b, _p[1]);
        for (const q of _p) reach = Math.max(reach, Math.hypot(q.x - cx, q.y - cy, q.z - cz));
        const dx = _p[1].x - _p[0].x, dy = _p[1].y - _p[0].y, dz = _p[1].z - _p[0].z, len = Math.hypot(dx, dy, dz) || 1;
        // how far up and down the cross-section reaches (a level log: its radius; standing wood: nothing)
        const across = Math.sqrt(Math.max(0, 1 - (dy / len) ** 2));
        const n = Math.min(8, Math.max(2, Math.ceil(L / Math.max(0.1, 2 * s.r0)))), dl = L / n;
        let deep = -Infinity;
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n, x = _p[0].x + dx * t, y = _p[0].y + dy * t, z = _p[0].z + dz * t;
          const r = s.r0 + (s.r1 - s.r0) * t, e = r * across, gy = sim.groundY(x, z), d = gy - y;   // d: the axis under the surface
          if (d > deep) deep = d;
          // the share of the slice's cross-section under the surface (a circle cut by a level line)
          let f;
          if (e < 1e-4) f = d > 0 ? 1 : 0;
          else { const q = Math.min(1, Math.max(-1, d / e)); f = (Math.asin(q) + q * Math.sqrt(1 - q * q)) / Math.PI + 0.5; }
          if (f <= 1e-6) continue;
          const V = f * Math.PI * r * r * dl;
          // the middle of the buried part: half way down from the surface to the slice's lowest point
          const h = Math.max(0, Math.min(d + e, 2 * e || d)) / 2;
          const F = K * V * Math.exp(Math.min(8, h / Lg));
          // the ground's normal there
          const hx = sim.groundY(x + 0.1, z) - sim.groundY(x - 0.1, z), hz = sim.groundY(x, z + 0.1) - sim.groundY(x, z - 0.1);
          const nl = Math.hypot(hx, 0.2, hz), J = F * dt / nl;
          _c.set(x, y - (e > 1e-4 ? e * Math.max(0, 1 - f) : 0), z);
          body.applyImpulseAtPoint({ x: -hx * J, y: 0.2 * J, z: -hz * J }, _c, true);
          Vin += V; any = true;
        }
        const was = this.sunk.has(s.id);
        // the heightfield lets go when the axis goes under the surface; it takes over again once the axis is all
        // at least half a radius above it
        if (was ? deep < -0.5 * s.r0 : deep < 0) {
          if (was) { for (const c of sim.colsOf(s.id)) c.setCollisionGroups(ALL); this.log?.push({ tick: sim.tick, seg: s.id, out: true }); }
          continue;
        }
        if (!was) { for (const c of sim.colsOf(s.id)) c.setCollisionGroups(SUNK); this.log?.push({ tick: sim.tick, seg: s.id, depth: deep }); }
        still.add(s.id);
      }
      if (!any) continue;
      // damping, by the share of the wood that is underground (exponential: never overshoots, whatever the rate)
      const keep = Math.exp(-CFG.GROUND_DAMP * Math.min(1, Vin / Math.max(1e-9, Vall)) * dt);
      const l = body.linvel(), lx = l.x * keep, ly = l.y * keep, lz = l.z * keep, a = body.angvel(), ax = a.x * keep, ay = a.y * keep, az = a.z * keep;
      body.setLinvel({ x: lx, y: Math.min(ly, CFG.GROUND_V_MAX), z: lz }, true);
      // (nor spun out faster: no point of it moves faster than GROUND_V_MAX from its spin)
      const wl = Math.hypot(ax, ay, az), wmax = CFG.GROUND_V_MAX / Math.max(0.1, reach);
      const ws = wl > wmax ? wmax / wl : 1;
      body.setAngvel({ x: ax * ws, y: ay * ws, z: az * ws }, true);
    }
    // segments that went away or whose body became fixed: give their colliders back the default groups
    for (const id of this.sunk) {
      if (still.has(id)) continue;
      for (const col of sim.colsOf(id)) col.setCollisionGroups(ALL);
    }
    this.sunk = still;
  }
}
