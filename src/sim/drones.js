// Host only: the camera drones (D145, D146). The pilot's own machine flies a drone (src/drone.js) and sends where it
// is with each input; here the host puts its case down when one is launched, and watches what it touches:
//   - anything solid (wood, houses, fences, vehicles, bins, chip piles, players standing, climbing or limp, G.O.E.:
//     every collider but the ground; its own pilot once it has been clear of them), a power line, or another drone
//     (both break, D153): it breaks ('drone' off: 'crash'), the job pays DRONE_CRASH_COST, and the pilot gets a
//     Sorry, Drone! sticker (once per job)
//   - the ground: only faster than DRONE_SAFE_V (the pilot's machine says how fast it was going when it touched)
//   - its own case, once it has been away from it: it goes back in, and both are put away ('drone' off: 'dock')
// The drone is not a Rapier body: it pushes nothing. Its path since the last check is swept with a flat disc DRONE_R
// round and 2 DRONE_HH thick (D155), so a fast drone does not pass through a branch between two inputs, and it fits
// through the gaps a fence's rails and the chipper's roll cage leave. That cage's collider is a solid dome (D91), so for
// a drone it is the frame as drawn instead (sim/chipper.js frameHit, D155). Runs in a worker: no DOM.
//
// A broken drone falls apart (D147): its pieces (DRONE_BITS) are loose Rapier bodies that tumble and clatter like any
// other debris, in snapshots like the rest, and DEBRIS_FREEZE seconds later, once they have come to rest, a
// 'dronefreeze' event leaves them as scenery where they lie, as a broken building's pieces are (D94).

import { CFG, MODE, DRONE_CASE as CASE, DRONE_BITS, DIRT_CLOD } from '../config.js';
import { HYDRANT } from '../model/water.js';

const AWAY = 1;               // m from its case before it can go back in
// a chipped G.O.E.'s hard hat (D169): the hull of a dome HAT_R round and HAT_H tall over a brim, its middle at the origin
const HAT_R = 0.21, HAT_H = 0.17, HAT_HULL = (() => {
  const pts = [];
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    for (const [r, y] of [[HAT_R + 0.03, -0.06], [HAT_R, -0.05], [HAT_R * 0.85, 0.03], [HAT_R * 0.5, 0.09]]) pts.push(Math.cos(a) * r, y, Math.sin(a) * r);
  }
  pts.push(0, HAT_H - 0.06, 0);
  return new Float32Array(pts);
})();

export class Drones {
  constructor(sim) {
    this.sim = sim;
    this.st = new Map();      // player id -> {n: the launch, prev: [x, y, z] last checked, armed: has been away from the case}
    this.bits = new Map();    // piece of a broken drone (world.droneBits id) -> {body, t0: the tick it was made}
  }

  /** Player p pressed {drone} with none out: put its case down and say where the drone starts. */
  launch(p) {
    const sim = this.sim, w = sim.world;
    if (p.bot || w.drones.has(p.id)) return;
    const t = p.body.translation(), yaw = p.input.yaw;
    // on the ground (walking, or on the rope tail): the case goes down in front, and the drone takes off out of it;
    // anywhere else (in the tree, in the air, on the loader) it goes on the ground below and the drone starts at the head
    const ground = (p.mode === MODE.GROUND || p.mode === MODE.ROPE) && p.grounded;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const spot = ground ? this.clearSpot(p, t.x + fx * CFG.DRONE_CASE_AT, t.z + fz * CFG.DRONE_CASE_AT, t.x, t.z, CFG.DRONE_CASE_AT)
      : this.clearSpot(p, t.x, t.z, t.x, t.z, 0.6);
    const c = [spot[0], sim.groundY(spot[0], spot[1]), spot[1]];
    const a = ground ? [c[0], c[1] + 2 * CASE[1] + 0.08, c[2]] : [t.x, t.y + CFG.P_HALF + CFG.P_RADIUS + 0.25, t.z];
    const r3 = (v) => v.map((x) => +x.toFixed(3));
    sim.emit({ t: 'drone', id: p.id, n: sim.tick, c: r3(c), ry: +yaw.toFixed(3), a: r3(a), g: ground ? 1 : 0 });
  }

  /** (x, z) if a case and a drone over it fit there, else the nearest spot round (ox, oz) at distance r that does. */
  clearSpot(p, x, z, ox, oz, r) {
    const ang0 = Math.atan2(x - ox, z - oz);
    for (const d of [0, 0.6, -0.6, 1.2, -1.2, Math.PI / 2, -Math.PI / 2, 2.2, -2.2, Math.PI]) {
      const q = d === 0 ? [x, z] : [ox + Math.sin(ang0 + d) * r, oz + Math.cos(ang0 + d) * r];
      if (this.blocked(p, [q[0], this.sim.groundY(q[0], q[1]) + 0.45, q[1]], 0.4) === null) return q;
    }
    return [x, z];
  }

  /** The first thing solid but the ground within r of point c (a collider handle), or null. The pilot counts only
   *  with pilot = true. Players count however they are (a climber on moving wood is a sensor), standing or limp. */
  blocked(p, c, r, pilot = false, shape = new this.sim.R.Ball(r)) {
    const sim = this.sim, ch = sim.chipper, at = { x: c[0], y: c[1], z: c[2] }, I = { x: 0, y: 0, z: 0, w: 1 };
    let hit = null;
    sim.rapier.intersectionsWithShape(at, I, shape, (col) => { hit = col.handle; return false; },
      undefined, undefined, undefined, pilot ? undefined : p.body,
      (col) => (!col.isSensor() || sim.colPlayer.has(col.handle)) && col.handle !== sim.groundCol.handle && !ch.isCage(col.handle));
    if (hit !== null) return hit;
    return ch.frameHit(shape, at, I);
  }

  /** The drone's own shape for touching things: a disc about y (D155). */
  disc() { return this.discShape || (this.discShape = new this.sim.R.Cylinder(CFG.DRONE_HH, CFG.DRONE_R)); }

  /** What collider h is, in words for the toast: 'a tree', 'a house', 'the chipper'... */
  what(h) {
    const sim = this.sim, w = sim.world;
    const seg = sim.colSeg.get(h);
    if (seg !== undefined) { const s = w.segs.get(seg), pc = s && w.pieces.get(s.piece); return !s ? 'wood' : !pc || !pc.fixed ? 'a log' : s.yd ? 'a neighbour\'s tree' : 'the tree'; }
    const pid = sim.colPlayer.get(h);
    if (pid !== undefined) return sim.players.name(pid);
    const st = sim.stands && sim.stands.colStand.get(h);
    if (st !== undefined) { const s = w.stands && w.stands.list[st]; return s && s.k === 1 ? 'a utility pole' : s && s.k === 2 ? 'a mailbox post' : 'a neighbour\'s tree'; }
    const mod = sim.builds.colMod.get(h), part = sim.builds.partCol.get(h);
    if (mod || part !== undefined) {
      const id = mod ? mod[0] : null, b = id !== null ? w.builds.find((x) => x.id === id) : null, k = b ? b.kind.split(':')[0] : '';
      return k === 'house' ? 'a house' : k === 'shed' ? 'a shed' : k === 'fence' ? 'a fence' : k === 'car' ? 'a car' : 'rubble';
    }
    if (sim.chipper.solid(h)) return 'the chipper';
    if (sim.loader.solid(h)) return 'the loader';
    if (sim.bins.colOf.has(h)) return 'a chip bin';
    if (sim.chipper.colPile.has(h)) return 'a chip pile';
    return 'something';
  }

  /** After the physics step: what each drone touched since the last check, and the pieces of broken ones. */
  step() {
    const sim = this.sim, w = sim.world;
    this.stepBits();
    for (const id of [...this.st.keys()]) if (!w.drones.has(id)) this.st.delete(id);
    const moved = [];                                        // [player, from, to] of each drone still up after its own checks
    for (const [id, d] of w.drones) {
      const p = sim.players.list.get(id);
      if (!p) { sim.emit({ t: 'drone', id, off: 'gone' }); continue; }
      if (!p.dr) continue;                                  // (not heard from the pilot's machine yet)
      const cur = [p.dr[0], p.dr[1], p.dr[2]];
      let st = this.st.get(id);
      if (!st || st.n !== d.n) { st = { n: d.n, prev: cur, armed: this.caseDist(d, cur) > AWAY, clear: false }; this.st.set(id, st); }
      if (!st.armed && this.caseDist(d, cur) > AWAY) st.armed = true;
      // its own pilot counts once it has been clear of them (it may take off from their head)
      if (!st.clear) { const t = p.body.translation(); if (Math.hypot(cur[0] - t.x, cur[1] - t.y, cur[2] - t.z) > CFG.P_HALF + CFG.P_RADIUS + CFG.DRONE_R + 0.3) st.clear = true; }
      const prev = st.prev; st.prev = cur;
      if (st.armed && this.caseDist(d, cur) < CFG.DRONE_R) { this.end(p, 'dock', cur); continue; }
      const up = cur[1] - sim.groundY(cur[0], cur[2]);
      if ((p.dr[5] || 0) > CFG.DRONE_SAFE_V && up < 0.6) { this.end(p, 'crash', cur, 'the ground'); continue; }
      const h = this.sweep(p, prev, cur, st.clear);
      if (h !== null) { this.end(p, 'crash', cur, this.what(h)); continue; }
      if (sim.lines.touches(prev, cur, CFG.DRONE_R)) { this.end(p, 'crash', cur, 'a power line'); continue; }
      // ropes (D187): it breaks, and so does the rope (a tether comes down and its bags burst, D190; the rigging line is
      // cut as a saw cuts it). A water bag breaks the drone and bursts (D190)
      const rr = CFG.DRONE_R + CFG.ROPE_RADIUS, A = (v) => [v.x, v.y, v.z];
      const tw = sim.water.spans().find(([a, b]) => segDist(prev, cur, A(a), A(b)) < rr);
      if (tw) { sim.water.cut(tw[2], 'drone'); this.end(p, 'crash', cur, 'a tether rope'); continue; }
      if (sim.rope.spans().some(([a, b]) => segDist(prev, cur, A(a), A(b)) < rr)) { sim.rope.cut(); this.end(p, 'crash', cur, 'the rigging rope'); continue; }
      // (a balloon is an upright ellipsoid: squash the heights by its width over its height, and it is a ball)
      const sq = (v, e) => [v[0], e.c[1] + (v[1] - e.c[1]) * e.r / e.h, v[2]];
      const wb = sim.water.balls().find((e) => segDist(sq(prev, e), sq(cur, e), e.c, e.c) < CFG.DRONE_R + e.r);
      if (wb) { if (sim.water.pop(wb.b, wb.c)) sim.toast('Splash! A drone burst a water bag'); this.end(p, 'crash', cur, 'a water bag'); continue; }
      moved.push([p, prev, cur]);
    }
    // two drones that touched on the way (flying or parked): both break
    const hit = new Map();
    for (let i = 0; i < moved.length; i++) for (let j = i + 1; j < moved.length; j++) {
      const [p, a0, a1] = moved[i], [q, b0, b1] = moved[j];
      if (segDist(a0, a1, b0, b1) < 2 * CFG.DRONE_R) { if (!hit.has(p)) hit.set(p, [a1, q]); if (!hit.has(q)) hit.set(q, [b1, p]); }
    }
    for (const [p, [at, o]] of hit) this.end(p, 'crash', at, `${sim.players.name(o.id)}'s drone`);
  }

  /** How far point q is from the case's box (0 inside it). */
  caseDist(d, q) {
    const c = d.c, cy = Math.cos(d.ry), sy = Math.sin(d.ry);
    const dx = q[0] - c[0], dz = q[2] - c[2], dy = q[1] - (c[1] + CASE[1]);
    const lx = cy * dx - sy * dz, lz = sy * dx + cy * dz;      // into the case's frame (turned ry about y)
    const ex = Math.max(0, Math.abs(lx) - CASE[0]), ey = Math.max(0, Math.abs(dy) - CASE[1]), ez = Math.max(0, Math.abs(lz) - CASE[2]);
    return Math.hypot(ex, ey, ez);
  }

  /** What the drone's disc, moved from a to b, first touches, solid but the ground (and the pilot unless pilot) (a collider handle), or null. */
  sweep(p, a, b, pilot = false) {
    if (this.discShape && (this.discShape.radius !== CFG.DRONE_R || this.discShape.halfHeight !== CFG.DRONE_HH)) this.discShape = null;
    const shape = this.disc(), dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz);
    // steps no longer than the disc is deep along the way it moves, so the samples overlap
    const e = L > 1e-6 ? (CFG.DRONE_R * Math.hypot(dx, dz) + CFG.DRONE_HH * Math.abs(dy)) / L : 1;
    const n = Math.min(150, Math.ceil(L / e));
    for (let i = n ? 1 : 0; i <= n; i++) {
      const k = n ? i / n : 1;
      const h = this.blocked(p, [a[0] + dx * k, a[1] + dy * k, a[2] + dz * k], CFG.DRONE_R, pilot, shape);
      if (h !== null) return h;
    }
    return null;
  }

  // ---- the pieces of broken drones ----
  /** Bodies for new pieces (and for pieces a new host finds still loose); none for pieces gone from the model. */
  stepBits() {
    const sim = this.sim, R = sim.R, w = sim.world;
    for (const [id, b] of [...this.bits]) { const m = w.droneBits.get(id); if (!m || m.fz) { sim.rapier.removeRigidBody(b.body); this.bits.delete(id); } }
    for (const [id, m] of w.droneBits) {
      if (m.fz || this.bits.has(id)) continue;
      if (m.k === 'hat') {       // a G.O.E.'s hard hat out of a chipper's chute (D169): a dome, thrown out spinning
        const body = sim.rapier.createRigidBody(sim.dynamic().setTranslation(m.p[0], m.p[1], m.p[2]).setLinvel(...(m.v || [0, 0, 0]))
          .setAngvel({ x: Math.random() * 10 - 5, y: Math.random() * 10 - 5, z: Math.random() * 10 - 5 }).setLinearDamping(0.05).setAngularDamping(0.3).setCcdEnabled(true));
        sim.rapier.createCollider(R.ColliderDesc.convexHull(HAT_HULL).setMass(0.4).setFriction(0.6).setRestitution(0.3), body);
        this.bits.set(id, { body, t0: sim.tick });
        continue;
      }
      if (m.k === 'hyd') {       // a broken hydrant's top (D202): thrown up by the water, turning over slowly
        const H = (HYDRANT.TOP - HYDRANT.STUB) / 2, body = sim.rapier.createRigidBody(sim.dynamic().setTranslation(m.p[0], m.p[1] + H, m.p[2]).setLinvel(...(m.v || [0, 0, 0]))
          .setAngvel({ x: Math.random() * 4 - 2, y: Math.random() * 4 - 2, z: Math.random() * 4 - 2 }).setLinearDamping(0.02).setAngularDamping(0.1).setCcdEnabled(true));
        sim.rapier.createCollider(R.ColliderDesc.cylinder(H, HYDRANT.R + 0.03).setMass(Math.max(1, CFG.HYDRANT_MASS)).setFriction(0.6).setRestitution(0.25), body);
        this.bits.set(id, { body, t0: sim.tick });
        continue;
      }
      if (m.k === 'dirt') {      // a clod a divot threw up (D218): flies at the speed it was given, tumbling, then settles and freezes
        const h = DIRT_CLOD[0], body = sim.rapier.createRigidBody(sim.dynamic().setTranslation(m.p[0], m.p[1], m.p[2]).setLinvel(...(m.v || [0, 0, 0]))
          .setAngvel({ x: Math.random() * 12 - 6, y: Math.random() * 12 - 6, z: Math.random() * 12 - 6 }).setLinearDamping(0.05).setAngularDamping(0.5).setCcdEnabled(true));
        sim.rapier.createCollider(R.ColliderDesc.cuboid(h[0], h[1], h[2]).setMass(DIRT_CLOD[1]).setFriction(0.9).setRestitution(0.05), body);
        this.bits.set(id, { body, t0: sim.tick });
        continue;
      }
      const D = DRONE_BITS[m.k] || DRONE_BITS[0], a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 2, v = m.v || [0, 0, 0];
      // knocked apart: the way the drone was going (D173), plus out every way and a little up, spinning
      const body = sim.rapier.createRigidBody(sim.dynamic().setTranslation(m.p[0], m.p[1], m.p[2]).setRotation({ x: m.q[0], y: m.q[1], z: m.q[2], w: m.q[3] })
        .setLinvel(v[0] + Math.cos(a) * sp, v[1] + 0.5 + Math.random() * 1.5, v[2] + Math.sin(a) * sp).setAngvel({ x: Math.random() * 16 - 8, y: Math.random() * 16 - 8, z: Math.random() * 16 - 8 })
        .setLinearDamping(0.05).setAngularDamping(0.3).setCcdEnabled(true));
      sim.rapier.createCollider(R.ColliderDesc.cuboid(D[0][0], D[0][1], D[0][2]).setMass(D[1]).setFriction(0.6).setRestitution(0.35), body);
      this.bits.set(id, { body, t0: sim.tick });
    }
  }
  /** Calls fn(id, translation, rotation, awake) for every loose piece (snapshots). */
  eachBody(fn) { for (const [id, b] of this.bits) fn(id, b.body.translation(), b.body.rotation(), !b.body.isSleeping()); }
  body(id) { const b = this.bits.get(id); return b ? b.body : null; }
  /** Pieces old and slow enough to be scenery now: one 'dronefreeze' event (as Builds.freezeDue). */
  freezeDue() {
    const sim = this.sim, age = CFG.DEBRIS_FREEZE * 60, list = [];
    for (const [id, { body, t0 }] of this.bits) {
      if (sim.tick - t0 < age) continue;
      if (!body.isSleeping() && sim.tick - t0 < 2 * age) { const v = body.linvel(), vx = v.x, vy = v.y, vz = v.z; if (Math.hypot(vx, vy, vz) > CFG.DEBRIS_FREEZE_V) continue; }
      const t = body.translation(), p = [+t.x.toFixed(4), +t.y.toFixed(4), +t.z.toFixed(4)];
      const r = body.rotation(), q = [+r.x.toFixed(5), +r.y.toFixed(5), +r.z.toFixed(5), +r.w.toFixed(5)];
      list.push({ id, p, q });
    }
    if (list.length) sim.emit({ t: 'dronefreeze', list });   // (stepBits then drops their bodies)
  }

  /** The drone is gone: back in its case ('dock') or broken ('crash', at world point at, on `what`: words). */
  end(p, how, at, what = '') {
    const sim = this.sim, yaw = p.dr ? p.dr[3] : 0;
    let bits = null, col = -1;
    if (how === 'crash') {          // its pieces, each a little way from where it broke, in the pilot's colour
      const w = sim.world, P = w.players.get(p.id);
      col = P && P.color >= 0 ? P.color : -1;
      bits = DRONE_BITS.map((_, k) => [w.newId(), k, ...at.map((x, j) => +(x + (j === 1 ? 0.04 * k : (Math.random() - 0.5) * 0.2)).toFixed(3))]);
    }
    // the pieces carry on the way it was going (D173), as the pilot's machine last said
    const v = how === 'crash' && p.dr ? [p.dr[7], p.dr[8], p.dr[9]].map((x) => +(x || 0).toFixed(2)) : null;
    sim.emit({ t: 'drone', id: p.id, off: how, p: at.map((x) => +x.toFixed(3)), ry: +yaw.toFixed(3), ...(what ? { what } : {}), ...(bits ? { bits, col, v } : {}) });
    this.st.delete(p.id);
    p.dr = null;
    if (how === 'crash') {
      sim.damage.charge(CFG.DRONE_CRASH_COST, `${sim.players.name(p.id)}'s drone crashed into ${what || 'something'}`);
      sim.awards.give('drone', 0, [p.id]);
    } else sim.toast('Drone packed away in its case', p.id);
  }
}

/** Closest distance between segments a0-a1 and b0-b1 ([x, y, z] arrays). */
function segDist(a0, a1, b0, b1) {
  const d1 = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]], d2 = [b1[0] - b0[0], b1[1] - b0[1], b1[2] - b0[2]], r = [a0[0] - b0[0], a0[1] - b0[1], a0[2] - b0[2]];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], cl = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const A = dot(d1, d1), E = dot(d2, d2), F = dot(d2, r), C = dot(d1, r), B = dot(d1, d2);
  let s, t;
  if (A < 1e-12 && E < 1e-12) { s = 0; t = 0; }
  else if (A < 1e-12) { s = 0; t = cl(F / E); }
  else if (E < 1e-12) { t = 0; s = cl(-C / A); }
  else {
    const den = A * E - B * B;
    s = den > 1e-12 ? cl((B * F - C * E) / den) : 0;
    t = (B * s + F) / E;
    if (t < 0) { t = 0; s = cl(-C / A); } else if (t > 1) { t = 1; s = cl((B - C) / A); }
  }
  return Math.hypot(r[0] + d1[0] * s - d2[0] * t, r[1] + d1[1] * s - d2[1] * t, r[2] + d1[2] * s - d2[2] * t);
}
