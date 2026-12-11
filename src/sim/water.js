// Host only: tether ropes, water bags, street hydrants and fire hoses (D187, D202). The layout is world.water
// (model/water.js), changed by events; here are the rules.
//
//   - A flying drone's {tether} puts a rope on the wood at the camera's reticle (the first thing its aim meets, within
//     TETHER_REACH; wood thinner than TETHER_MIN_R is passed by): tied round the underside of the bark at that spot,
//     hanging to TETHER_END over the ground. Where the drone itself is does not matter. A drone that flies into a tether rope
//     (or the rigging line) breaks, and so does the rope: its bags drop to the ground where they were (the remote
//     untie). A running chain parts a tether rope as it does any rope.
//   - Bags come off a chipper's bag rack, beside the tube salads ({interact}, empty, in the hand). In hand, {interact}
//     at a tether's tie point ties it on, at the rack puts it back, anywhere else puts it down on the ground. A bag
//     with water in it, tied or on the ground: {interact} lets the water out (and again stops it). An empty one:
//     {interact} unties it (or picks it up) into the hand.
//   - Fire hydrants stand along the streets, HYDRANT_SPACING apart, just off the asphalt (D202). Fire hoses are rolled
//     up in the drawer under the driver's side of the log truck's bed: {interact} at its front takes one (HOSE_COUNT
//     in all) or puts the one in hand back. {interact} on a hydrant couples the hose in hand to it (again uncouples
//     it); a coupled hose is as long as it needs to be. Coupled, holding {spray} sprays: a jet of HOSE_FLOW at HOSE_V
//     from the nozzle along the eyes' aim, falling as anything thrown does. Where it first meets something it pushes
//     it, HOSE_PUSH of the jet's real push (water density x flow x speed there), and pushes the shooter back by the
//     same share of the push at the nozzle: a token. Wood takes it as any other force (sim.applyForce); a jet goes
//     through water bags (D203). Water conducts: a jet that touches a live power line (HOSE_JET_R, any line but the
//     neutral, up to where it meets something) shocks the player holding the hose, as touching it would (D210). With the nozzle in hand, {interact} on a bag puts it in
//     the bag's neck (D190): it stays there filling it (BAG_FILL) until someone takes it out ({interact} on the bag) or
//     the bag bursts. Anywhere else, {interact} puts the hose down in a pile.
//   - A hydrant hit by anything moving but a person with HYDRANT_BREAK_F in a tick breaks off (what hit it goes on as
//     if it had not been there): the water throws the top into the sky at HYDRANT_LAUNCH_V (a loose piece, like a
//     broken drone's), the standpipe is left, and out of it a fountain FOUNTAIN_H high (FOUNTAIN_FLOW) runs until the
//     water company comes FOUNTAIN_T later and closes the valve over FOUNTAIN_SHUT, the fountain
//     sinking as it closes. It pushes what is over it by the same jet rule, with its own share FOUNTAIN_PUSH (enough
//     to lift a chipper 10 ft in 4 s, owner, D203). Breaking one costs HYDRANT_COST and gives
//     whoever sent what hit it a sticker; hydrant water is billed at WATER_PRICE_GAL, the fountain at FOUNTAIN_PRICE_S.
//   - Pushed with HYDRANT_LEAK_F in a tick (a tether rope's pull, or a hit) a hydrant springs a leak (D224): a crack on the
//     side away from the push sprays HYDRANT_LEAK_FLOW (billed as hydrant water) until it breaks; held that hard for
//     HYDRANT_LEAK_T (gaps under LEAK_GAP forgiven) it pops: it breaks off as above.
//   - A chainsaw can be planted against a water bag looked at ({raise}); running it ({throttle}) bursts the bag (D203).
//   - A bag bursts (D190), its water splashing out (drawn by the view from the 'bag' event's pop), when it reaches
//     BAG_MAX; when a drone flies into it or into its tether rope; when the branch its rope is on breaks off and falls
//     (once its knot has dropped BAG_FALL, or the bag is down as low as it hangs); when its own speed changes by
//     BAG_POP_DV in a tick (it lands, or is jerked); when anything moving touches it at BAG_HIT_V; and when it drops
//     from a parted rope fast enough to (sqrt(2 g h) over BAG_POP_DV). A bag with under BAG_POP_MIN in it is too slack.
//   - Hanging bags weigh on the wood the rope is tied to: a load on the standing tree, a force on loose wood, at the
//     knot, straight down. Water arrives in the model at 5 Hz ('bagw'); the host counts it to the drop meanwhile.
// Runs in a worker: no DOM.

import * as THREE from '../../vendor/three/three.module.js';
import { CFG, MODE } from '../config.js';
import { segRadius, segParam, segAxis, lerp3, perp, segMass } from '../model/world.js';
import { routeSpan, pushOut, nearObstacles } from '../model/ropepath.js';
import { paverAt } from '../model/pavers.js';
import { hangLayout, bagsOn, bagHeld, bagRadius, bagShape, bagMass, BAG_COLORS, HYDRANT, hydrantOutlet, fountainAt, hoseHeld, tetherObstacles, hydrantTie } from '../model/water.js';
import { DRAWER_FRONT, frameToWorld, jawAt, GOE_NAME } from '../model/loader.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3();
const V = (x) => new THREE.Vector3(x[0], x[1], x[2]);
const DEV_R = 0.3;                                 // m: a tied-off tether's friction device is reached by a ball this round
const r3 = (v) => v.map((x) => +x.toFixed(3));
const HYD_AIM = 0.5, HYD_R = 0.4;
const HYD_PAVE = 0.45;                             // m round a hydrant's foot kept off paving (its outlets reach about this far)                  // a hydrant is reached by a ball this round, this high over its foot
const DRAWER_R = 0.5, DRAWER_H = 0.3;              // ... the hose drawer by an ellipsoid this wide and high round the middle of its front
const PILE_R = 0.35;                               // ... and a hose's pile by one this round
const TIE_R = 0.3;                                 // ... and a tether's tie point by one this round
const GALLON = 3.785411784;                        // L in a US gallon (the water's price is per gallon, D192)
const LEAK_GAP = 0.25;                             // s under HYDRANT_LEAK_F that ends a hydrant's sustained strain (D224)
const SEND = 12;                                   // ticks between 'bagw' events while water runs

export class Water {
  constructor(sim) {
    this.sim = sim;
    this.drain = new Set();     // bags letting water out
    this.lvl = new Map();       // bag id -> litres now, ahead of the model while water runs
    this.owed = 0;              // $ of hose water run into bags and not yet taken off the cash (D192)
    this.at = new Map();        // bag id -> [x, y, z] where it was drawn last (it drops from there)
    this.pos = new Map();       // player id -> [x, y, z] where they were last (what they held drops there)
    this.hydAt = -1;            // tick to put the hydrants up at (queries see new buildings only after a step)
    this.hyd = new Map();       // hydrant id -> {k: 'whole' | 'stub', body, col}
    this.hydCol = new Map();    // collider handle -> hydrant id
    this.hits = new Map();      // hydrant id -> {F, o: the collider that pushed hardest} this step
    this.pre = new Map();       // body handle -> [vx, vy, vz, wx, wy, wz] before this step, for bodies near a standing hydrant
    this.spray = new Map();     // player id -> the tick they last held {spray} with a coupled hose
    this.jets = new Map();      // player id -> s of flight until the jet met something (aux, for the view)
    this.founts = new Map();    // hydrant id -> [s of flight of its fountain until it met something, valve open 0..1] (aux)
    this.fountT = new Map();    // hydrant id -> s its fountain has run (host only: a new host starts the count again)
    this.mv = new Map();        // bag id -> {key: where it hangs or lies, c: [x, y, z] last tick, v: its speed then}
    this.touch = new Map();     // bag id -> Set of the handles of the moving colliders touching it last tick
    this.stood = new Map();     // tether id -> knot height while its wood stood | {y0: that height, ids: bags on it when the wood broke off}
    this.tt = new Map();        // tether id -> its end's rope while carried or tied (D222): {L0, prev, T, slack, wrap, hold, path, segs}
  }
  /** The hose whose nozzle is in bag b, or null. */
  hoseIn(b) { return this.W.hoses.find((x) => x.b === b.id) || null; }
  /** Hydrant id, or null. */
  hydrant(id) { return this.W.hydrants.find((h) => h.id === id) || null; }
  /** Does hose x have water: coupled to a hydrant that still stands? */
  live(x) { const h = x && x.y >= 0 ? this.hydrant(x.y) : null; return !!h && !h.b; }
  /** Hose x moved: {h} | {p} | {b} (and coupled to y, if given). */
  moveHose(x, at, y) { this.sim.emit({ t: 'hose', id: x.id, ...(y !== undefined ? { y } : {}), at }); }
  get W() { return this.sim.world.water; }
  level(b) { const v = this.lvl.get(b.id); return v === undefined ? b.w : v; }

  /** Where tether t's knot is now (Vector3), or null when its wood is gone. */
  knot(t, out = new THREE.Vector3()) {
    const s = this.sim.world.segs.get(t.seg);
    return s && this.sim.world.pieces.get(s.piece) ? this.sim.segToWorld(s, t.p, out) : null;
  }
  /** model/water.js hangLayout for tether t, with the host's water levels; null when its wood is gone. */
  layout(t) {
    if (t.e) return null;                          // (its end is carried or tied off: it does not hang, D222)
    const A = this.knot(t); if (!A) return null;
    const bags = bagsOn(this.W, t.id).map((b) => ({ ...b, w: this.level(b) }));
    return { A, ...hangLayout(this.sim.world.terrain, t, A.toArray(), bags) };
  }
  /** Where bag b is now: {c: [x, y, z] its middle, r: its widest radius, h: middle to neck / bottom, low: down as far as
   *  it hangs, t: its tether's layout}, or null while it is in a hand. */
  bagPose(b) {
    if (b.at.g) { const r = bagShape(this.level(b)).rx; return { c: [b.at.g[0], b.at.g[1] + r * 0.85, b.at.g[2]], r, h: r, low: true }; }
    if (b.at.t !== undefined) {
      const t = this.W.tethers.find((x) => x.id === b.at.t), L = t && this.layout(t);
      const e = L && L.bags.find((x) => x.b.id === b.id);
      if (e) return { c: e.c, r: e.r, h: e.h, low: !L.hang || L.low, t: L };
      const c = this.at.get(b.id); return c ? { c, r: bagRadius(this.level(b)), h: bagRadius(this.level(b)), low: false } : null;
    }
    return null;
  }
  /** Where bag b's middle is now ([x, y, z]), or null while it is in a hand. */
  bagAt(b) { const e = this.bagPose(b); return e ? e.c : null; }
  hands(p) { const t = p.body.translation(); return [t.x, t.y + CFG.GRAB_HEIGHT, t.z]; }

  // ---- street hydrants (D202) ----
  /** Is a ball r round at (x, ground + y, z) clear of everything but the ground? */
  clear(x, z, r = 0.35, y = 0.6) {
    const sim = this.sim, at = { x, y: sim.groundY(x, z) + y, z };
    let hit = false;
    sim.rapier.intersectionsWithShape(at, { x: 0, y: 0, z: 0, w: 1 }, new sim.R.Ball(r), () => { hit = true; return false; },
      undefined, undefined, undefined, undefined, (c) => !c.isSensor() && c.handle !== sim.groundCol.handle);
    return !hit;
  }
  /** Is there paving (but the street's own asphalt) within r of (x, z)? A hydrant never stands in a driveway, a path or a sidewalk. */
  onPaving(x, z, r) {
    const pv = this.sim.world.paving; if (!pv) return false;
    for (let k = -1; k < 12; k++) {
      const px = k < 0 ? x : x + Math.cos(k * Math.PI / 6) * r, pz = k < 0 ? z : z + Math.sin(k * Math.PI / 6) * r;
      const i = paverAt(pv.L, px, pz);
      if (i >= 0 && pv.L.list[i].m !== 'asphalt') return true;
    }
    return false;
  }
  /** Put the hydrants up: along every street, on the verge just off its +z side, HYDRANT_SPACING apart, counted from a
   *  spot 7 m along from the job tree (so one is always near the job), each moved along a little
   *  where something is in the way. Their front outlets face the street. */
  placeHydrants() {
    const sim = this.sim, w = sim.world, list = [];
    const streets = (!sim.flat && w.terrain && w.terrain.streets) || [], ax = 7;      // (the job tree stands at x 0)
    const half = CFG.TERRAIN_SIZE / 2 - 4, S = Math.max(10, CFG.HYDRANT_SPACING);
    for (const st of streets) {
      // on the verge (between the street and its sidewalk, if that side has one)
      const z = st.z1 + (st.l1 > 0 ? Math.max(0.2, Math.min(0.5, CFG.WALK_VERGE / 2)) : 0.5);
      for (let k = Math.ceil((-half - ax) / S); ax + k * S <= half; k++) {
        const x0 = ax + k * S;
        for (const dx of [0, 1.5, -1.5, 3, -3, 4.5, -4.5, 6, -6]) {
          const x = x0 + dx; if (Math.abs(x) > half) continue;
          if (!this.clear(x, z, 0.4, 0.5) || this.onPaving(x, z, HYD_PAVE)) continue;
          list.push({ id: w.newId(), p: r3([x, sim.groundY(x, z), z]), ry: Math.PI });
          break;
        }
      }
    }
    sim.emit({ t: 'hydrants', list });
  }
  /** Bodies for the hydrants as the model has them: whole, or the standpipe a broken one left. */
  syncHydrants() {
    const sim = this.sim, R = sim.R, seen = new Set();
    for (const h of this.W.hydrants) {
      seen.add(h.id);
      const k = h.b ? 'stub' : 'whole', e = this.hyd.get(h.id);
      if (e && e.k === k) continue;
      if (e) this.dropHydrant(h.id);
      const body = sim.rapier.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(h.p[0], h.p[1], h.p[2]).setRotation({ x: 0, y: Math.sin(h.ry / 2), z: 0, w: Math.cos(h.ry / 2) }));
      const hh = k === 'stub' ? HYDRANT.STUB / 2 : HYDRANT.TOP / 2, r = k === 'stub' ? HYDRANT.STUB_R : HYDRANT.R + 0.03;
      const col = sim.rapier.createCollider(R.ColliderDesc.cylinder(hh, r).setTranslation(0, hh, 0).setFriction(0.6)
        .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(300), body);
      this.hyd.set(h.id, { k, body, col }); this.hydCol.set(col.handle, h.id);
    }
    for (const id of [...this.hyd.keys()]) if (!seen.has(id)) this.dropHydrant(id);
  }
  /** Before the step: the velocities of the bodies near a standing hydrant (what breaks one goes on as it was going). */
  near() {
    const sim = this.sim; this.pre.clear();
    for (const [, e] of this.hyd) {
      if (e.k !== 'whole') continue;
      const t = e.body.translation();
      sim.rapier.intersectionsWithShape({ x: t.x, y: t.y + HYDRANT.TOP / 2, z: t.z }, { x: 0, y: 0, z: 0, w: 1 }, new sim.R.Ball(2.5), (c) => {
        const b = c.parent(); if (!b || !b.isDynamic() || this.pre.has(b.handle)) return true;
        const l = b.linvel(), lx = l.x, ly = l.y, lz = l.z, a = b.angvel();
        this.pre.set(b.handle, [lx, ly, lz, a.x, a.y, a.z]);
        return true;
      });
    }
  }
  dropHydrant(id) {
    const e = this.hyd.get(id); if (!e) return;
    this.hydCol.delete(e.col.handle); this.sim.rapier.removeRigidBody(e.body); this.hyd.delete(id);
  }
  /** From sim.onContact: anything moving but a person pushing on a standing hydrant counts toward breaking it. */
  onContact(h1, h2, F) {
    const sim = this.sim;
    for (const [h, o] of [[h1, h2], [h2, h1]]) {
      const id = this.hydCol.get(h); if (id === undefined) continue;
      const e = this.hyd.get(id); if (!e || e.k !== 'whole') continue;
      if (sim.colPlayer.has(o)) continue;
      const oc = sim.rapier.getCollider(o), ob = oc && oc.parent(); if (!ob || ob.isFixed()) continue;
      const hit = this.hits.get(id);
      if (!hit) this.hits.set(id, { F, o, f: F }); else { hit.F += F; if (F > hit.f) { hit.f = F; hit.o = o; } }
    }
  }
  /** After the physics step: hydrants hit hard enough break off. */
  post() {
    const sim = this.sim, dt = CFG.TICK, S = this.strain || (this.strain = new Map());
    for (const [id, hit] of this.hits) {
      if (hit.F >= CFG.HYDRANT_BREAK_F) { this.breakHydrant(id, hit.o); S.delete(id); continue; }
      if (hit.F < CFG.HYDRANT_LEAK_F) continue;
      // HYDRANT_LEAK_F springs a leak (owner, D224): a crack on the side away from the pull (its tension side), spraying
      // from then on; the same force held HYDRANT_LEAK_T pops it, as a break
      const h = this.hydrant(id); if (!h || h.b) continue;
      if (!h.lk) {
        let a = hit.d ? Math.atan2(-hit.d[2], -hit.d[0]) : Math.random() * Math.PI * 2;
        sim.emit({ t: 'hydrant', id, lk: +a.toFixed(3) });
        sim.toast('A fire hydrant sprang a leak!');
      }
      const e = S.get(id) || { t: 0, off: 0 }; e.t += dt; e.off = 0; S.set(id, e);
      if (e.t >= CFG.HYDRANT_LEAK_T) { this.breakHydrant(id, hit.o); S.delete(id); }
    }
    // the count starts again once the force has been under HYDRANT_LEAK_F for LEAK_GAP (a rope's tension wavers a little)
    for (const [id, e] of S) if (!this.hits.get(id) || this.hits.get(id).F < CFG.HYDRANT_LEAK_F) { e.off += dt; if (e.off > LEAK_GAP) S.delete(id); }
    this.hits.clear();
  }
  /** Hydrant id breaks off, hit by collider o (or nothing): the water throws its top into the sky, the standpipe is
   *  left with a fountain out of it, and what hit it goes on as if it had not been there. */
  breakHydrant(id, o = -1) {
    const sim = this.sim, h = this.hydrant(id); if (!h || h.b) return;
    const oc = o >= 0 ? sim.rapier.getCollider(o) : null, ob = oc && oc.parent();
    if (ob && ob.isDynamic()) { const v = this.pre.get(ob.handle) || sim.builds.preVel(ob); ob.setLinvel({ x: v[0], y: v[1], z: v[2] }, true); ob.setAngvel({ x: v[3], y: v[4], z: v[5] }, true); }
    const a = Math.random() * Math.PI * 2, side = Math.random() * 1.5, up = Math.max(0, CFG.HYDRANT_LAUNCH_V);
    for (const x of this.W.hoses) if (x.y === id && x.b !== undefined) this.sendLevel(this.W.bags.find((b) => b.id === x.b) || { id: -1 });
    sim.emit({ t: 'hydrant', id, b: 1, bit: sim.world.newId(), p: r3([h.p[0], h.p[1] + HYDRANT.STUB + 0.05, h.p[2]]), v: r3([Math.cos(a) * side, up, Math.sin(a) * side]) });
    this.fountT.set(id, 0);
    if (o >= 0) sim.awards.broke('hydrant', o);   // a sticker for whoever sent what hit it
    sim.damage.charge(CFG.HYDRANT_COST, 'A fire hydrant broke off and went up in the air');
  }

  // ---- jets of water (D202) ----
  /**
   * A jet of water from o (Vector3) along unit d at v m/s, Q L/s, falling as anything thrown does, for up to 4 s.
   * The first thing it meets (skip: a body it passes) is pushed `push` of the jet's push there (water's density x
   * flow x its speed there past the thing, D217), along the water's way (wood as a force on it, a person or loose body as an impulse).
   * Water bags are not in its way: it goes through them (owner, D203). Returns s of flight to where it met something
   * (or the 4 s).
   */
  jet(o, d, v, Q, skip, push, shooter) {
    const sim = this.sim, g = CFG.GRAVITY, dt = CFG.TICK, STEP = 0.04;
    this.hitAt = null;
    const vx = d.x * v, vy = d.y * v, vz = d.z * v;
    const at = (t, out) => out.set(o.x + vx * t, o.y + vy * t - g * t * t / 2, o.z + vz * t);
    const a = new THREE.Vector3().copy(o), b = new THREE.Vector3(), dir = new THREE.Vector3();
    for (let t = STEP; t <= 4 + 1e-6; t += STEP) {
      at(t, b); dir.subVectors(b, a); const L = dir.length(); if (L < 1e-6) continue; dir.divideScalar(L);
      const hit = sim.rapier.castRay(new sim.R.Ray(a, dir), L, true, undefined, undefined, undefined, skip || undefined, (c) => !c.isSensor());
      // a hose's water conducts: a live line anywhere along it, up to what it meets, shocks whoever holds the hose
      if (shooter && sim.lines) {
        const e = hit ? a.clone().addScaledVector(dir, hit.timeOfImpact) : b;
        const w = sim.lines.liveOn([a.x, a.y, a.z], [e.x, e.y, e.z], CFG.HOSE_JET_R);
        if (w) { sim.lines.sprayed(shooter, w); shooter = null; }
      }
      if (hit) {
        const k = hit.timeOfImpact, th = t - STEP + STEP * k / L, ux = vx, uy = vy - g * th, uz = vz, sp = Math.hypot(ux, uy, uz) || 1;
        const P = a.clone().addScaledVector(dir, k), h = hit.collider.handle;
        const seg = sim.colSeg.get(h), pid = sim.colPlayer.get(h);
        // what it meets moving along with the water takes less of it: the push goes with the water's speed past it
        // (D217; so what rides a fountain settles where the push holds it up instead of being flung past the top)
        const hb = hit.collider.parent(), bv = hb && hb.isDynamic() ? hb.linvel() : null;
        const rel = bv ? sp - (bv.x * ux + bv.y * uy + bv.z * uz) / sp : sp;
        const F = Math.max(0, push) * Q * Math.max(0, rel);     // N: water's density (1 kg/L) x flow x speed past it, times the share
        const f = _b.set(ux / sp * F, uy / sp * F, uz / sp * F);
        this.hitAt = { c: hit.collider.handle, y: P.y };     // what it met and how high (a fountain's pull, D217)
        if (seg !== undefined) sim.applyForce(seg, P, f);
        else {
          const body = hit.collider.parent();
          if (body && body.isDynamic()) {
            if (pid !== undefined) body.applyImpulse({ x: f.x * dt, y: f.y * dt, z: f.z * dt }, true);
            else body.applyImpulseAtPoint({ x: f.x * dt, y: f.y * dt, z: f.z * dt }, { x: P.x, y: P.y, z: P.z }, true);
          }
        }
        return th;
      }
      a.copy(b);
    }
    return 4;
  }
  /** The water bag a ray from o (Vector3) along unit d meets first within max m: {b, c, t: m along} or null (a
   *  chainsaw is planted against it, D203). */
  bagOnRay(o, d, max) {
    let best = null;
    for (const e of this.balls()) { const t = rayEllipsoid(o, d, e.c, e.r, e.h); if (t !== null && t <= max && (!best || t < best.t)) best = { b: e.b, c: e.c, t }; }
    return best;
  }
  /** Player p holding a coupled hose sprays this tick: the jet from the nozzle (in the right hand, held in front at
   *  chest height) along their aim, and its push back on them. */
  sprayFrom(p, dt) {
    const sim = this.sim, { o, d } = sim.eye(p), yaw = p.input.yaw;
    const n = o.clone().add(_a.set(Math.cos(yaw) * 0.18, -0.35, -Math.sin(yaw) * 0.18)).addScaledVector(d, 0.45);
    this.jets.set(p.id, +this.jet(n, d, CFG.HOSE_V, CFG.HOSE_FLOW, p.body, CFG.HOSE_PUSH, p).toFixed(2));
    const F = Math.max(0, CFG.HOSE_PUSH) * CFG.HOSE_FLOW * CFG.HOSE_V;
    if (p.body.isDynamic()) p.body.applyImpulse({ x: -d.x * F * dt, y: -d.y * F * dt, z: -d.z * F * dt }, true);
    this.owed += CFG.HOSE_FLOW * dt / GALLON * CFG.WATER_PRICE_GAL;
  }
  /** The fountains out of broken hydrants: each a jet straight up, FOUNTAIN_H high, until the water is shut off. */
  fountains(dt) {
    const sim = this.sim;
    this.founts.clear();
    for (const h of this.W.hydrants) {
      if (h.lk !== undefined && !h.b) this.owed += CFG.HYDRANT_LEAK_FLOW * dt / GALLON * CFG.WATER_PRICE_GAL;   // (a leak's water, D224)
      if (!h.f) continue;
      const t = (this.fountT.get(h.id) || 0) + dt; this.fountT.set(h.id, t);
      // the water company comes FOUNTAIN_T after the break and closes the valve over FOUNTAIN_SHUT (owner, D203): g is
      // how far open it still is; the jet's speed and flow go with it, so the fountain sinks to nothing
      const T = CFG.FOUNTAIN_T, S = Math.max(0, CFG.FOUNTAIN_SHUT);
      if (T > 0 && t - dt < T && t >= T) sim.toast('The water company is here, closing the broken hydrant\'s valve');
      const g = T > 0 && t > T ? (S > 0 ? 1 - (t - T) / S : 0) : 1;
      if (g <= 0.02) {
        sim.emit({ t: 'hydrant', id: h.id, dry: 1 }); this.fountT.delete(h.id);
        sim.toast('The water company shut off the broken hydrant\'s water'); continue;
      }
      const e = this.hyd.get(h.id), c = fountainAt(h), v = g * Math.sqrt(2 * CFG.GRAVITY * Math.max(0.1, CFG.FOUNTAIN_H));
      this.founts.set(h.id, [+this.jet(_a.set(c[0], c[1] + 0.02, c[2]).clone(), new THREE.Vector3(0, 1, 0), v, g * CFG.FOUNTAIN_FLOW, e && e.body, CFG.FOUNTAIN_PUSH).toFixed(2), +g.toFixed(3)]);
      this.owed += g * CFG.FOUNTAIN_PRICE_S * dt;          // (owner, D203: $1 every quarter second)
      this.pull(c, g, dt);
    }
    // broken water lines under the ground (sim/pipes.js, D218): the same fountain, as high and as strong as the line
    for (const L of sim.pipes.leaks()) {
      const t = (this.fountT.get(L.id) || 0) + dt; this.fountT.set(L.id, t);
      const T = CFG.FOUNTAIN_T, S = Math.max(0, CFG.FOUNTAIN_SHUT);
      if (T > 0 && t - dt < T && t >= T) sim.toast(`The water company is here, closing off the broken ${L.name}`);
      const g = T > 0 && t > T ? (S > 0 ? 1 - (t - T) / S : 0) : 1;
      if (g <= 0.02) { sim.emit({ t: 'pipe', id: L.id, dry: 1 }); this.fountT.delete(L.id); sim.toast(`The water company shut off the broken ${L.name}`); continue; }
      const c = L.c, v = g * Math.sqrt(2 * CFG.GRAVITY * Math.max(0.1, L.H));
      this.founts.set(L.id, [+this.jet(_a.set(c[0], c[1] + 0.02, c[2]).clone(), new THREE.Vector3(0, 1, 0), v, g * L.Q, null, CFG.FOUNTAIN_PUSH).toFixed(2), +g.toFixed(3)]);
      this.owed += g * CFG.FOUNTAIN_PRICE_S * (L.Q / Math.max(1, CFG.FOUNTAIN_FLOW)) * dt;
      this.pull(c, g, dt, L.H);
    }
  }
  /**
   * A fountain at c ([x, y, z] of the standpipe's mouth), valve g open, draws in what touches its column of water and
   * spray (FOUNTAIN_PULL_R round the axis, up to the height the water reaches now) toward the middle, the way a ball
   * stays in a jet of air: a sideways pull growing with how far off the axis it is, the water slowing its sideways
   * sliding, the same for any mass, and as strong as the valve is open (owner, D217). Near the top (FOUNTAIN_FREE of
   * the height) the pull fades out, so what gets up there can fall off. How high a thing is: where the jet meets it
   * if it is what the jet meets, else a person's feet or a body's centre of mass.
   */
  pull(c, g, dt, H0 = CFG.FOUNTAIN_H) {
    const sim = this.sim, K = Math.max(0, CFG.FOUNTAIN_PULL), D = Math.max(0, CFG.FOUNTAIN_PULL_DAMP), R0 = CFG.FOUNTAIN_PULL_R;
    const H = g * g * Math.max(0.1, H0), top = c[1] + H, band = Math.max(0, CFG.FOUNTAIN_FREE) * H;
    if ((K <= 0 && D <= 0) || R0 <= 0) return;
    const hitBody = this.hitAt ? sim.rapier.getCollider(this.hitAt.c)?.parent() : null, seen = new Map();
    // (gathered first: Rapier will not have its bodies pushed while it is still answering the query)
    sim.rapier.intersectionsWithShape({ x: c[0], y: c[1] + H / 2, z: c[2] }, { x: 0, y: 0, z: 0, w: 1 }, new sim.R.Cylinder(H / 2, R0), (col) => {
      const b = col.parent(); if (b && b.isDynamic() && !col.isSensor() && !seen.has(b.handle)) seen.set(b.handle, [b, col.handle]);
      return true;
    });
    for (const [, [b, ch]] of seen) {
      const pid = sim.colPlayer.get(ch), m = b.mass(), o = b.worldCom(), ox = o.x, oy = o.y, oz = o.z, l = b.linvel(), lx = l.x, lz = l.z;
      let y = oy;
      if (hitBody && hitBody.handle === b.handle) y = this.hitAt.y;
      else if (pid !== undefined) y = b.translation().y - CFG.P_HALF - CFG.P_RADIUS;
      const fade = band > 0 ? Math.min(1, Math.max(0, (top - y) / band)) : (y < top ? 1 : 0);
      if (fade <= 0 || !(m > 0)) continue;
      const k = m * g * fade, fx = k * (K * (c[0] - ox) - D * lx), fz = k * (K * (c[2] - oz) - D * lz);
      const seg = sim.colSeg.get(ch);
      if (seg !== undefined) sim.applyForce(seg, _b.set(ox, oy, oz), _a.set(fx, 0, fz));
      else b.applyImpulse({ x: fx * dt, y: 0, z: fz * dt }, true);
    }
  }

  // ---- the drone's tether ----
  /** The wood at the reticle of drone pose d ([x, y, z, yaw, pitch...]) within TETHER_REACH that a tether goes on: {seg, P}
   *  or null (the aim meets nothing, or something that is not wood first). The camera is where the view puts it. */
  aimed(d, p) {
    const sim = this.sim, w = sim.world;
    const cp = Math.cos(d[4]), o = { x: d[0], y: d[1] - 0.05, z: d[2] };
    const dir = { x: -Math.sin(d[3]) * cp, y: Math.sin(d[4]), z: -Math.cos(d[3]) * cp };
    const hit = sim.rapier.castRay(new sim.R.Ray(o, dir), CFG.TETHER_REACH, true, undefined, undefined, undefined, p && p.body,
      (c) => { const s = w.segs.get(sim.colSeg.get(c.handle)); return !s || Math.max(s.r0, s.r1) >= CFG.TETHER_MIN_R; });
    if (!hit) return null;
    const seg = sim.colSeg.get(hit.collider.handle);
    if (!w.segs.get(seg)) return null;
    const k = hit.timeOfImpact;
    return { seg, P: new THREE.Vector3(o.x + dir.x * k, o.y + dir.y * k, o.z + dir.z * k) };
  }
  /** What the flying drone's pilot is told about {tether}. */
  dronePrompt(p) {
    if (!p.dr) return '';
    if (this.W.tethers.length >= CFG.TETHER_MAX) return `${CFG.TETHER_MAX} tethers up: no more`;
    return this.aimed(p.dr, p) ? '{tether}: tether rope on the branch at the reticle' : 'tether: aim at a branch';
  }
  /** Pilot p pressed {tether}: a rope on the wood at their drone camera's reticle. */
  tether(p) {
    const sim = this.sim, w = sim.world, W = this.W;
    if (!p.dr) return;
    if (W.tethers.length >= CFG.TETHER_MAX) { sim.toast(`${CFG.TETHER_MAX} tethers are up already: cut one down first`, p.id); return; }
    const hit = this.aimed(p.dr, p);
    if (!hit) { sim.toast('No branch at the reticle to put a tether on', p.id); return; }
    const s = w.segs.get(hit.seg), loc = sim.segToLocal(s, hit.P), t = Math.min(1, Math.max(0, segParam(s, loc)));
    const C = sim.segToWorld(s, lerp3(s.a, s.b, t), new THREE.Vector3()), ax = sim.segDirToWorld(s, segAxis(s), new THREE.Vector3(), t).normalize();
    if (Math.abs(ax.y) > 0.9) { sim.toast('That wood stands straight up: a tether needs a branch to go over', p.id); return; }
    const dn = new THREE.Vector3(0, -1, 0).addScaledVector(ax, ax.y).normalize();      // straight down, across the wood
    const A = C.addScaledVector(dn, segRadius(s, t) + CFG.ROPE_RADIUS);
    const L = Math.max(0.3, A.y - sim.groundY(A.x, A.z) - CFG.TETHER_END);
    sim.emit({ t: 'tether', add: { id: w.newId(), seg: s.id, p: r3(sim.segToLocal(s, A)), L: +L.toFixed(3), by: p.id } });
    sim.toast(`Tether rope over the branch, ${Math.round(A.y - sim.groundY(A.x, A.z))} m up: tie water bags to its end`, p.id);
  }

  /** Straight runs of tether rope: [from, to (Vector3), tether id], for a saw or a drone to cut. */
  spans() {
    const out = [];
    for (const t of this.W.tethers) {
      if (t.e) { const P = this.tt.get(t.id)?.path; if (P) for (let i = 1; i < P.length; i++) out.push([V(P[i - 1]), V(P[i]), t.id]); continue; }
      const L = this.layout(t); if (L) out.push([L.A.clone(), new THREE.Vector3().fromArray(L.tie), t.id]);
    }
    return out;
  }
  /** The bags hanging or lying about: [{b, c: [x, y, z], r: widest radius, h: middle to neck / bottom}] (a drone
   *  breaks on one, and bursts it). */
  balls() {
    const out = [];
    for (const b of this.W.bags) { const e = this.bagPose(b); if (e) out.push({ b, c: e.c, r: e.r, h: e.h }); }
    return out;
  }
  /** Tether id parts (a drone flew into it, a saw cut it): it comes down. Its bags burst if a drone did it (the rope
   *  whips them) or the branch went (why 'gone'), else drop to the ground where they are, bursting if the drop is
   *  hard enough. */
  cut(id, why = 'cut') {
    const sim = this.sim, t = this.W.tethers.find((x) => x.id === id); if (!t) return;
    let n = 0;
    for (const b of bagsOn(this.W, id)) {
      const e = this.bagPose(b), c = e ? e.c : this.at.get(b.id) || [0, 0, 0];
      const drop = e ? Math.max(0, c[1] - e.h - sim.groundY(c[0], c[2])) : 0;
      if (why === 'drone' || why === 'gone' || Math.sqrt(2 * CFG.GRAVITY * drop) >= CFG.BAG_POP_DV) n += this.pop(b, c);
      else this.toGround(b, c);
    }
    sim.emit({ t: 'tether', del: id });
    this.stood.delete(id); this.tt.delete(id);
    if (why !== 'gone') sim.toast((why === 'drone' ? 'The drone broke the tether rope: it came down' : why === 'snap' ? 'A tether rope snapped!' : 'The tether rope was cut!') + (n ? ' Splash!' : ''));
  }
  /** Bag b bursts at c ([x, y, z], its middle; where it is now if not given): its water splashes out. Returns 1 if it
   *  had water enough to burst (a slack one is let go: it drops), else 0. */
  pop(b, c = null) {
    const sim = this.sim, e = this.bagPose(b), w = this.level(b);
    c = c || (e ? e.c : this.at.get(b.id)); if (!c) return 0;
    if (w < CFG.BAG_POP_MIN) { this.toGround(b, c); return 0; }
    const hx = this.hoseIn(b);
    if (hx) this.moveHose(hx, { p: r3([c[0], sim.groundY(c[0], c[2]), c[2]]) });
    this.drain.delete(b.id); this.lvl.delete(b.id); this.mv.delete(b.id); this.touch.delete(b.id); this.at.delete(b.id);
    sim.emit({ t: 'bag', id: b.id, del: 1, pop: { c: r3(c), w: +w.toFixed(1), col: b.c } });
    // a burst bag is paid for by what it could have held (D192)
    const cost = Math.round(CFG.BAG_PRICE_L * CFG.BAG_MAX * 100) / 100;
    if (cost > 0) { sim.emit({ t: 'buy', cost }); sim.toast(`A burst water bag: {money:${cost}}`); }
    return 1;
  }
  /** Bag b lands on the ground under point c. */
  toGround(b, c, dx = 0, dz = 0) {
    const x = c[0] + dx, z = c[2] + dz;
    this.mv.delete(b.id);
    this.sendLevel(b);
    this.sim.emit({ t: 'bag', id: b.id, at: { g: r3([x, this.sim.groundY(x, z), z]) } });
  }
  sendLevel(b) { const v = this.lvl.get(b.id); if (v !== undefined) { this.sim.emit({ t: 'bagw', l: [[b.id, +v.toFixed(2)]] }); this.lvl.delete(b.id); } }

  // ---- a tether's end carried about and tied off (D222) ----
  // Anyone with empty hands can take the end of a hanging tether (no bags on it) and carry it anywhere: the rope pays
  // out from the knot as far as they go, routed round the wood and the dormant trees' trunks on the way (a taut string,
  // model/ropepath.js), never lying on the ground (the view hangs it in a shallow arc over it). {interact} on standing
  // wood (another tree, a pole, a mailbox post: a dormant one is woken by the press) ties it off there through a
  // friction device whose tail anyone can take to haul the rope tight or ease it; on the loader's claw it is tied
  // straight on, and the loader pulls it by driving off. Tied, the rope is a spring like the rigging line: its
  // tension pulls the knot's wood toward the anchor, and the anchor toward the knot, along the rope's own path.
  /** The tether whose end player id carries, or null. */
  carried(id) { return this.W.tethers.find((t) => t.e && t.e.h === id) || null; }
  /** Host state of tether t's end. */
  st(t) {
    let s = this.tt.get(t.id);
    if (!s) { s = { L0: t.L, prev: 0, T: 0, slack: 0, wrap: [], hold: -1, path: null, segs: null }; this.tt.set(t.id, s); }
    return s;
  }
  /** Where tether t's end is now (Vector3), when it does not hang: null once its holder or anchor is gone. */
  endAt(t, e = t.e, out = new THREE.Vector3()) {
    const sim = this.sim;
    if (e.h !== undefined) { const p = sim.players.list.get(e.h); if (!p) return null; const h = this.hands(p); return out.set(h[0], h[1], h[2]); }
    if (e.claw) { const L = sim.loader; return L.body ? L.toWorld(jawAt(L.arm), out) : null; }
    if (e.hyd !== undefined) {
      // round the barrel, on the side the rope comes from
      const h = this.hydrant(e.hyd); if (!h || h.b) return null;
      out.fromArray(hydrantTie(h));
      const A = this.knot(t, _f), dx = A ? A.x - out.x : 1, dz = A ? A.z - out.z : 0, l = Math.hypot(dx, dz) || 1, r = HYDRANT.R + CFG.ROPE_RADIUS;
      return out.set(out.x + dx / l * r, out.y, out.z + dz / l * r);
    }
    const s = sim.world.segs.get(e.seg);
    return s && sim.world.pieces.get(s.piece) ? sim.segToWorld(s, e.p, out) : null;
  }
  /** What a tether rope goes round: the wood the rigging line goes round, the dormant trees' trunks, the builds and the hydrants. */
  obstacles() {
    const sim = this.sim;
    if (this._obsTick !== sim.tick || !this._obs) { this._obsTick = sim.tick; this._obs = sim.rope.obstacles().concat(tetherObstacles(sim.world)); }
    return this._obs;
  }
  /** Lay tether t's rope from its knot A to its end E (Vector3s) over the wood; returns the path ([x, y, z]...). */
  routeEnd(t, A, E, iters, endSeg = t.e && t.e.seg) {
    const sim = this.sim, w = sim.world, s = this.st(t), rr = CFG.ROPE_RADIUS;
    const a = A.toArray(), b = E.toArray();
    const live = [];
    for (const q of s.wrap) {
      if (q.id !== undefined) live.push({ id: q.id, x: q.x });
      else { const g = w.segs.get(q.seg); if (g && w.pieces.get(g.piece)) live.push({ id: q.seg, x: sim.segToWorld(g, q.p, _f).toArray() }); }
    }
    const own = t.e && t.e.hyd !== undefined ? `h${t.e.hyd}` : null;      // (a rope tied round a hydrant leaves it from its knot)
    const near = nearObstacles(own ? this.obstacles().filter((o) => o.id !== own) : this.obstacles(), [a, b, ...live.map((q) => q.x)], 1.5), byId = new Map(near.map((o) => [o.id, o]));
    s.byId = byId;
    const P = pushOut(a, near, rr), Q = pushOut(b, near, rr);
    const pts = routeSpan(P, Q, live, near, byId, rr, iters);
    s.wrap = pts.map((q) => typeof q.id !== 'number' || q.id < 0 ? { id: q.id, x: q.x } : { seg: q.id, p: sim.segToLocal(w.segs.get(q.id), V(q.x)) });
    s.path = [P, ...pts.map((q) => q.x), Q];
    s.segs = [t.seg, ...pts.map((q) => q.id), endSeg ?? -1];
    return s.path;
  }
  /** Tether t's end hangs from its knot again, down to TETHER_END over the ground (let go, or what held it is gone). */
  hang(t, msg = '') {
    const sim = this.sim, A = this.knot(t, _c);
    const L = A ? Math.max(0.3, A.y - sim.groundY(A.x, A.z) - CFG.TETHER_END) : t.L;
    this.dropTail(t);
    this.tt.delete(t.id);
    sim.emit({ t: 'tether', set: t.id, e: null, L: +L.toFixed(3) });
    if (msg) sim.toast(msg);
  }
  /** Whoever has tether t's tail lets go of it. */
  dropTail(t) {
    const s = this.tt.get(t.id); if (!s || s.hold < 0) return;
    const p = this.sim.players.list.get(s.hold);
    s.hold = -1;
    if (p && p.tet === t.id) { delete p.tet; if (p.mode === MODE.ROPE) p.mode = MODE.GROUND; }
  }
  /** Player p takes the end of tether t into their hand. */
  takeEnd(p, t) {
    this.dropTail(t);
    const s = this.st(t); s.T = 0; s.prev = 0;
    this.sim.emit({ t: 'tether', set: t.id, e: { h: p.id } });
  }
  /** Player by hands tether t's end, in their hand, to G.O.E. g (D225): he grips it where the rope now reaches (its
   *  length from here on, so walking off pulls) and walks it straight away from the trunk (Goe.towStep). */
  giveEnd(t, g, by) {
    const s = this.st(t), A = this.knot(t, new THREE.Vector3()), E = this.endAt(t, { h: g.id }, new THREE.Vector3());
    let len = t.L;
    if (A && E) { const P = this.routeEnd(t, A, E, CFG.ROPE_WRAP_ITERS); len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]); }
    s.L0 = len; s.prev = 0; s.T = 0; s.free = true;     // (the rope runs free until he is in place and grips it: grip)
    this.sim.emit({ t: 'tether', set: t.id, e: { h: g.id, g: 1 }, L: +len.toFixed(3) });
    g.startTow(t, by.id);
    this.sim.toast(`${this.sim.players.name(by.id)} handed a tether rope to ${GOE_NAME}: he pulls it away from the trunk`);
  }
  /** The G.O.E. with tether t's end is in place: he grips it where it reaches now, so that from here on it pulls. */
  grip(t) {
    const s = this.st(t), P = s.path; if (!P) return;
    let len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]);
    s.free = false; s.L0 = len; s.prev = 0;
    this.sim.emit({ t: 'tether', set: t.id, L: +len.toFixed(3) });
  }
  /** What tether t's end in p's hand would be tied to: {claw: 1, d} | {seg, point, d} | {stand, d} or null. */
  tieTarget(p, aim) {
    const sim = this.sim, w = sim.world, { o, d } = sim.eye(p);
    let best = null;
    if (aim && aim.dist <= CFG.REACH) {
      const s = w.segs.get(aim.seg), pc = s && w.pieces.get(s.piece);
      if (pc && (pc.fixed || sim.structure.live.has(pc.id))) best = { seg: s.id, point: aim.point.clone(), d: aim.dist };
    }
    const L = sim.loader;
    if (L.body) {
      const J = L.toWorld(jawAt(L.arm), _e), k = rayEllipsoid(o, d, [J.x, J.y, J.z], CFG.TETHER_CLAW_R);
      if (k !== null && k <= CFG.REACH && (!best || k < best.d)) best = { claw: 1, d: k };
    }
    for (const h of this.W.hydrants) {
      if (h.b) continue;
      const k = rayEllipsoid(o, d, [h.p[0], h.p[1] + HYD_AIM, h.p[2]], HYD_R);
      if (k !== null && k <= CFG.REACH && (!best || k < best.d)) best = { hyd: h.id, d: k };
    }
    return best;
  }
  /** p ties the end they carry (tether t) to target g (tieTarget). */
  tieOff(p, t, g) {
    const sim = this.sim, w = sim.world;
    let e;
    if (g.claw) e = { claw: 1 };
    else if (g.hyd !== undefined) e = { hyd: g.hyd };
    else {
      // the friction device sits on the bark where they look, the rope round the wood behind it
      const s = w.segs.get(g.seg), loc = sim.segToLocal(s, g.point), u = Math.min(1, Math.max(0, segParam(s, loc))), c = lerp3(s.a, s.b, u);
      let rad = perp([loc[0] - c[0], loc[1] - c[1], loc[2] - c[2]], segAxis(s));
      if (!Number.isFinite(rad[0])) rad = perp([1, 0, 0], segAxis(s));
      const off = segRadius(s, u) + CFG.DEVICE_OFF;
      e = { seg: s.id, p: r3([c[0] + rad[0] * off, c[1] + rad[1] * off, c[2] + rad[2] * off]) };
    }
    const A = this.knot(t, _c), E = this.endAt(t, e, _e);
    if (!A || !E) return;
    const st = this.st(t);
    const P = this.routeEnd(t, A, E, 30, e.seg);
    let len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]);
    st.L0 = len + CFG.TETHER_SLACK; st.prev = -CFG.TETHER_SLACK; st.T = 0;
    sim.emit({ t: 'tether', set: t.id, e, L: +st.L0.toFixed(3) });
    sim.toast(g.claw ? 'Tether rope tied to the loader\'s claw: drive off to pull on it' : g.hyd !== undefined ? 'Tether rope tied round the fire hydrant' : 'Tether rope tied off: take the tail at its friction device ({interact}) and haul it tight', p.id);
  }
  /** The tied-off tether whose tail player p holds, or null. */
  tail(p) { return p.tet === undefined ? null : this.W.tethers.find((t) => t.id === p.tet && t.e && t.e.seg !== undefined) || null; }
  /** p on a tether's tail: haul it in or ease it out ({rig} unties it and takes the end). Returns the prompt, '' once
   *  there is no tail to hold. */
  operate(p, inp, pressed, dt) {
    const t = this.tail(p); if (!t) return '';
    const s = this.st(t);
    s.hold = p.id;
    if (pressed.rig) { pressed.rig = false; this.takeEnd(p, t); return ''; }
    // (hauling stops at TETHER_HAUL_MAX: no more rope is taken in a tick than would get the spring there)
    if (inp.lt > 0.1) s.L0 = Math.max(0.3, s.L0 - Math.min(inp.lt * CFG.TETHER_HAUL_V * dt, Math.max(0, CFG.TETHER_HAUL_MAX - (s.Ts || 0)) / (s.k || Infinity)));
    if (inp.rt > 0.1) s.L0 += inp.rt * CFG.TETHER_HAUL_V * dt;
    return `Tether tension {force:${Math.round(s.T / 10) * 10}}   {raise}: haul   {throttle}: ease   {rig}: untie, take the end   {interact}: tie off`;
  }
  /** p lets go of a tether's tail: the device holds the rope where it is. */
  leaveTail(p) {
    const t = this.tail(p);
    if (t) { const s = this.st(t); s.hold = -1; this.sim.emit({ t: 'tether', set: t.id, L: +s.L0.toFixed(3) }); }
    delete p.tet;
  }

  /** Each tick: carried ends follow their holders, tied ones pull. gone(id): has player id let go of what they held? */
  ends(dt, gone) {
    const sim = this.sim, w = sim.world, W = this.W;
    for (const id of [...this.tt.keys()]) if (!W.tethers.some((t) => t.id === id && t.e)) this.tt.delete(id);
    for (const t of [...W.tethers]) {
      if (!t.e) continue;
      const s = this.st(t);
      if (s.hold >= 0) { const q = sim.players.list.get(s.hold); if (!q || q.tet !== t.id || q.mode !== MODE.ROPE) s.hold = -1; }
      if (t.e.h !== undefined && !t.e.g && gone(t.e.h)) { this.hang(t); continue; }
      if (t.e.g) {                                   // a G.O.E. pulling it (D225): switched off or down, he lets go
        const q = sim.players.list.get(t.e.h);
        if (!q || q.box || !sim.players.isOn(q)) { this.hang(t, `${GOE_NAME} let go of the tether rope`); continue; }
      }
      const A = this.knot(t, _a), E = A && this.endAt(t, t.e, _b);
      if (!A) continue;
      if (!E) { this.hang(t, t.e.claw ? 'The loader is gone: its tether rope hangs again' : t.e.hyd !== undefined ? 'The hydrant broke off: its tether rope hangs again' : 'The wood a tether rope was tied to is gone: it hangs again'); continue; }
      const P = this.routeEnd(t, A, E, CFG.ROPE_WRAP_ITERS);
      if (t.e.h !== undefined && !t.e.g) { s.T = 0; s.slack = 0; continue; }
      // tied: a spring as long as L0 (sim/rope.js's sums), stiff and damped for the lighter of what it joins
      let len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]);
      if (s.free) { s.L0 = len; s.prev = 0; s.T = 0; s.slack = 0; continue; }     // (a G.O.E. walking into place: the rope runs free, D225)
      const mass = (seg) => { const g = w.segs.get(seg), pc = g && w.pieces.get(g.piece); return !pc || pc.fixed ? 500 : sim.bodies.get(pc.id).mass(); };
      let m = mass(t.seg);
      if (t.e.claw) m = Math.min(m, sim.loader.body.mass()); else if (t.e.h !== undefined) m = Math.min(m, CFG.P_MASS); else m = Math.min(m, mass(t.e.seg));
      const stretch = len - s.L0, k = Math.min(CFG.ROPE_EA / Math.max(0.3, s.L0), CFG.ROPE_KCAP * m / (dt * dt));
      const c = 2 * CFG.ROPE_DAMP * Math.sqrt(k * m), rate = (stretch - s.prev) / dt;
      s.prev = stretch; s.slack = -stretch;
      const T = stretch > 0 ? Math.max(0, k * stretch + c * rate) : 0;
      s.T = T; s.Ts = Math.max(0, k * stretch); s.k = k;           // (the spring alone: what a hauler feels once the rope stops moving)
      if (T > CFG.ROPE_BREAK) { this.cut(t.id, 'snap'); continue; }
      if (T <= 0) continue;
      // every point of the path is pulled toward both its neighbours: the knot toward the anchor, the anchor back.
      // What it presses on takes that as any push (D222): a build's module and a hydrant count it toward their
      // impact tolerance, a dormant tree wakes, and rooted wood counts it toward coming out of the ground (uproot)
      const S = s.segs, kp = w.segs.get(t.seg).piece, ap = t.e.seg !== undefined ? w.segs.get(t.e.seg)?.piece : -1, g = CFG.GRAVITY * CFG.ROPE_PUSH_G;
      for (let i = 0; i < P.length; i++) {
        const at = _c.set(P[i][0], P[i][1], P[i][2]), f = _e.set(0, 0, 0);
        if (i > 0) f.add(_f.set(P[i - 1][0] - at.x, P[i - 1][1] - at.y, P[i - 1][2] - at.z).normalize());
        if (i + 1 < P.length) f.add(_f.set(P[i + 1][0] - at.x, P[i + 1][1] - at.y, P[i + 1][2] - at.z).normalize());
        f.multiplyScalar(T);
        if (i === P.length - 1 && t.e.claw) { sim.loader.body.applyImpulseAtPoint({ x: f.x * dt, y: f.y * dt, z: f.z * dt }, at, true); continue; }
        if (i === P.length - 1 && t.e.hyd !== undefined) { this.press('h' + t.e.hyd, f); continue; }
        if (i === P.length - 1 && t.e.h !== undefined) { const q = sim.players.list.get(t.e.h); if (q) q.body.applyImpulse({ x: f.x * dt, y: f.y * dt, z: f.z * dt }, true); continue; }
        const ob = typeof S[i] === 'number' && S[i] >= 0 ? null : s.byId && s.byId.get(S[i]);
        if (ob) {
          if (ob.bm) this.press(ob.bm, f);
          else if (ob.hyd !== undefined) this.press('h' + ob.hyd, f);
          else if (typeof ob.id === 'number' && ob.id < 0) sim.stands.wake(Math.floor((-ob.id - 1) / 64));   // (a dormant tree: it is wood from now on)
          continue;
        }
        const seg = w.segs.get(S[i]); if (!seg) continue;
        const pc = w.pieces.get(seg.piece); if (!pc) continue;
        if (pc.fixed) this.rootLoad(pc.id, at, f);
        // rope pressing on some other loose wood shoves it no harder than ROPE_PUSH_G g (as the rigging line)
        if (!pc.fixed && seg.piece !== kp && seg.piece !== ap) { const cap = sim.bodies.get(seg.piece).mass() * g; if (f.length() > cap) f.setLength(cap); }
        sim.applyForce(seg.id, at.clone(), f.clone());
      }
    }
    // (each module or hydrant takes what all the rope's points on it add up to, as a vector: a rope over it pushes once)
    if (this.pressed) {
      for (const [k, v] of this.pressed) {
        const F = Math.hypot(v[0], v[1], v[2]);
        if (typeof k === 'string') { const id = +k.slice(1), hit = this.hits.get(id); if (!hit) this.hits.set(id, { F, o: -1, f: F, d: v }); else { hit.F += F; hit.d = v; } }
        else sim.builds.ropeHit(k[0], k[1], F);
      }
      this.pressed.clear();
    }
    this.uproots();
  }
  /** Rope force f on a build's module (key [build id, module index], kept per module) or a hydrant ('h' + id), this tick. */
  press(key, f) {
    const P = this.pressed || (this.pressed = new Map());
    let v = P.get(key); if (!v) P.set(key, v = [0, 0, 0]);
    v[0] += f.x; v[1] += f.y; v[2] += f.z;
  }

  // ---- what over-tensioned tether ropes break or pull out of the ground (D222) ----
  /** Rope force f (Vector3) at P on rooted piece id this tick: summed as a force and as a turning moment about its base. */
  rootLoad(id, P, f) {
    const R = this.roots || (this.roots = new Map());
    let r = R.get(id); if (!r) R.set(id, r = { F: [0, 0, 0], M: [0, 0, 0] });
    const base = this.baseOf(id); if (!base) return;
    const x = P.x - base.a[0], y = P.y - base.a[1], z = P.z - base.a[2];
    r.F[0] += f.x; r.F[1] += f.y; r.F[2] += f.z;
    r.M[0] += y * f.z - z * f.y; r.M[1] += z * f.x - x * f.z; r.M[2] += x * f.y - y * f.x;
  }
  baseOf(id) { for (const s of this.sim.world.segsOf(id)) if (s.parent < 0) return s; return null; }
  /** The rooted pieces the ropes pulled hard enough this tick come out of the ground, roots and all: a mailbox post at
   *  MAIL_BREAK_F (its impact tolerance), a tree once the rope's turning moment about its base (tipping it over, the
   *  horizontal axes) reaches TREE_UPROOT_K x its weight in kg (a root plate's hold, as trees winched over in studies).
   *  A pole stays (its lines and the wood break first). */
  uproots() {
    const R = this.roots; if (!R || !R.size) return;
    const sim = this.sim, w = sim.world;
    for (const [id, r] of R) {
      const pc = w.pieces.get(id), base = this.baseOf(id);
      if (!pc || !pc.fixed || !base) continue;
      const st = w.stands && w.stands.list.find((x) => x.piece === id);
      if (st && st.k === 1) continue;
      let go;
      if (st && st.k === 2) go = Math.hypot(r.F[0], r.F[1], r.F[2]) >= CFG.MAIL_BREAK_F;
      else go = Math.hypot(r.M[0], r.M[2]) >= CFG.TREE_UPROOT_K * this.massOf(id);
      if (!go) continue;
      sim.loader.uproot(id, { base, R: base.r0, g: sim.groundY(base.a[0], base.a[2]) });
      sim.toast(st && st.k === 2 ? 'A tether rope pulled a mailbox post out of the ground!' : 'A tether rope pulled a tree out of the ground, roots and all!');
    }
    R.clear();
  }
  /** kg of rooted piece id's wood now (its crown's leaves included). */
  massOf(id) { let m = 0; for (const s of this.sim.world.segsOf(id)) m += segMass(s) + (s.leaf || 0); return m; }

  // ---- each tick (before the wood is solved: the bags' weight is a load on it) ----
  step(dt) {
    const sim = this.sim, w = sim.world, W = this.W, P = sim.players.list;
    if (!W.hp && w.segs.size) {
      if (this.hydAt < 0) this.hydAt = sim.tick + 2;
      else if (sim.tick >= this.hydAt) { this.hydAt = -1; this.placeHydrants(); }
    }
    this.syncHydrants();
    this.near();
    // what someone held drops where they are once they leave, go down, or are a G.O.E.
    const gone = (id) => { const q = P.get(id); return !q || q.box || q.bot; };
    for (const b of [...W.bags]) if (b.at.h !== undefined && gone(b.at.h)) this.toGround(b, this.pos.get(b.at.h) || [0, 0, 0], 0.3, 0.3);
    for (const x of [...W.hoses]) {
      if (x.h !== undefined && gone(x.h)) { const c = this.pos.get(x.h) || [0, 0, 0]; this.moveHose(x, { p: r3([c[0], sim.groundY(c[0], c[2]), c[2]]) }); }
      else if (x.b !== undefined && !W.bags.some((b) => b.id === x.b)) { const c = this.at.get(x.b) || [0, 0, 0]; this.moveHose(x, { p: r3([c[0], sim.groundY(c[0], c[2]), c[2]]) }); }   // (its bag gone some other way)
    }
    this.pos.clear();
    for (const p of P.values()) { const t = p.body.translation(); this.pos.set(p.id, [t.x, t.y, t.z]); }
    // tethers whose wood is gone (chipped, hauled, a new tree): down, their bags where they were
    for (const t of [...W.tethers]) if (!this.knot(t)) this.cut(t.id, 'gone');
    for (const b of [...W.bags]) if (b.at.t !== undefined && !W.tethers.some((t) => t.id === b.at.t)) this.toGround(b, this.at.get(b.id) || [0, 0, 0]);
    // tether ends carried about or tied off (D222)
    this.ends(dt, gone);
    // the bags' weight, on the wood at each knot; a branch that breaks off bursts the bags on it as it falls
    for (const t of [...W.tethers]) {
      const L = this.layout(t); if (!L) continue;
      // (standing: rooted, or still held to the tree by its fibres: a live joint, however cracked)
      const pc = w.pieces.get(w.segs.get(t.seg).piece), st = this.stood.get(t.id);
      if (pc.fixed || sim.structure.live.has(pc.id)) this.stood.set(t.id, L.A.y);
      else if (typeof st === 'number') this.stood.set(t.id, { y0: st, ids: new Set(L.bags.map((e) => e.b.id)) });
      const fell = this.stood.get(t.id);
      if (fell && typeof fell === 'object' && fell.ids.size) {
        // (a bag down as low as it hangs meets the ground once the knot drops its gap; one higher up falls BAG_FALL)
        const far = fell.y0 - L.A.y >= (!L.hang || L.low ? CFG.BAG_CLEAR : CFG.BAG_FALL);
        let n = 0;
        for (const e of L.bags) if (fell.ids.has(e.b.id) && far) { fell.ids.delete(e.b.id); n += this.pop(e.b, e.c); }
        if (n) sim.toast('The branch came down: its water bag burst!');
        if (n) continue;
      }
      let m = 0;
      for (const e of L.bags) { this.at.set(e.b.id, e.c); m += bagMass(e.b.w); }
      if (L.hang && m > 0) sim.applyForce(t.seg, L.A, _a.set(0, -m * CFG.GRAVITY, 0));
    }
    this.knocks(dt);
    // water in and out: a coupled hose fills the bag its nozzle is in until that bursts
    const bag = (id) => W.bags.find((b) => b.id === id);
    const filling = new Set();
    for (const x of [...W.hoses]) {
      const hb = x.b !== undefined && this.live(x) ? bag(x.b) : null; if (!hb) continue;
      filling.add(hb.id);
      const v0 = this.level(hb), v = v0 + CFG.BAG_FILL * dt;
      this.owed += Math.max(0, Math.min(v, CFG.BAG_MAX) - v0) / GALLON * CFG.WATER_PRICE_GAL;
      this.drain.delete(hb.id);
      if (v >= CFG.BAG_MAX) { this.lvl.set(hb.id, CFG.BAG_MAX); if (this.pop(hb)) sim.toast('A water bag filled until it burst!'); }
      else this.lvl.set(hb.id, v);
    }
    // the hoses spraying (pressed last tick: the players move after this), and the fountains
    this.jets.clear();
    for (const [id, tk] of [...this.spray]) {
      const p = P.get(id), x = hoseHeld(W, id);
      if (!p || sim.tick - tk > 1 || !this.live(x)) { this.spray.delete(id); continue; }
      this.sprayFrom(p, dt);
    }
    this.fountains(dt);
    for (const id of [...this.drain]) {
      const b = bag(id);
      if (!b || b.at.h !== undefined) { this.drain.delete(id); continue; }
      const v = Math.max(0, this.level(b) - CFG.BAG_DRAIN * dt);
      this.lvl.set(id, v);
      if (v <= 0) { this.drain.delete(id); this.sendLevel(b); }
    }
    if (sim.tick % SEND === 0 && this.owed >= 0.01) {   // the water bill, in whole cents
      const cost = Math.floor(this.owed * 100) / 100;
      this.owed -= cost; sim.emit({ t: 'buy', cost });
    }
    if (sim.tick % SEND === 0 && this.lvl.size) {
      const l = [];
      for (const [id, v] of this.lvl) if (bag(id)) l.push([id, +v.toFixed(2)]);
      if (l.length) sim.emit({ t: 'bagw', l });
      for (const [id] of [...this.lvl]) { const b = bag(id); if (!b || (!this.drain.has(id) && !filling.has(id))) this.lvl.delete(id); }
    }
  }

  /** Bags burst by a knock: their own speed changing by BAG_POP_DV in a tick, or anything moving touching them at
   *  BAG_HIT_V (relative). Bags in a hand are left to whoever holds them. */
  knocks(dt) {
    const sim = this.sim, W = this.W, w = sim.world, seen = new Set();
    for (const b of [...W.bags]) {
      const e = this.bagPose(b);
      if (!e) { this.mv.delete(b.id); this.touch.delete(b.id); continue; }
      seen.add(b.id);
      const key = b.at.t !== undefined ? 't' + b.at.t : 'g' + b.at.g.join();
      const m = this.mv.get(b.id), c = e.c;
      let v = null;
      if (m && m.key === key) v = [(c[0] - m.c[0]) / dt, (c[1] - m.c[1]) / dt, (c[2] - m.c[2]) / dt];
      this.mv.set(b.id, { key, c: c.slice(), v });
      if (this.level(b) < CFG.BAG_POP_MIN) continue;
      if (v && m.v && Math.hypot(v[0] - m.v[0], v[1] - m.v[1], v[2] - m.v[2]) >= CFG.BAG_POP_DV) { this.pop(b, c); continue; }
      // anything moving that touches it: an upright capsule round it
      const tt = b.at.t !== undefined ? W.tethers.find((x) => x.id === b.at.t) : null, own = tt ? w.segs.get(tt.seg) : null;
      const ownPiece = own ? own.piece : -1, bv = v || [0, 0, 0];      // (the wood its own rope is on carries it)
      // (judged when it first touches: a bag is not a body, so what touches it goes on through it)
      let hit = false;
      const was = this.touch.get(b.id) || new Set(), now = new Set();
      this.touch.set(b.id, now);
      const shape = new sim.R.Capsule(Math.max(0.001, e.h - e.r), Math.max(0.01, e.r));
      sim.rapier.intersectionsWithShape({ x: c[0], y: c[1], z: c[2] }, { x: 0, y: 0, z: 0, w: 1 }, shape, (col) => {
        const bd = col.parent(); if (!bd || bd.isFixed()) return true;
        now.add(col.handle); if (was.has(col.handle)) return true;
        if (ownPiece >= 0 && w.segs.get(sim.colSeg.get(col.handle))?.piece === ownPiece) return true;
        const l = bd.linvel(), lx = l.x, ly = l.y, lz = l.z, a = bd.angvel(), ax = a.x, ay = a.y, az = a.z, o = bd.worldCom();
        const rx = c[0] - o.x, ry = c[1] - o.y, rz = c[2] - o.z;
        const vx = lx + ay * rz - az * ry - bv[0], vy = ly + az * rx - ax * rz - bv[1], vz = lz + ax * ry - ay * rx - bv[2];
        if (Math.hypot(vx, vy, vz) >= CFG.BAG_HIT_V) { hit = true; return false; }
        return true;
      }, undefined, undefined, undefined, undefined, (col) => !col.isSensor() && col.handle !== sim.groundCol.handle);
      if (hit) this.pop(b, c);
    }
    for (const id of [...this.mv.keys()]) if (!seen.has(id)) this.mv.delete(id);
    for (const id of [...this.touch.keys()]) if (!seen.has(id)) this.touch.delete(id);
  }

  // ---- {interact} on the ground ----
  /** What the player p is looking at of all this within reach, nearer than the wood they look at: {k: 'bag' | 'tie' |
   *  'pile' | 'hyd' | 'drawer' | 'rack', ...} or null. */
  look(p, aim) {
    const sim = this.sim, W = this.W, { o, d } = sim.eye(p);
    let far = Math.min(CFG.REACH, aim ? aim.dist + 0.05 : Infinity), best = null;
    const ball = (c, r, hit, h = r) => { const t = rayEllipsoid(o, d, c, r, h); if (t !== null && t <= far) { far = t; best = hit; } };
    // (a bag first: the tie point's ball takes in a small one hanging under it)
    for (const e of this.balls()) ball(e.c, e.r + 0.08, { k: 'bag', b: e.b, c: e.c }, e.h + 0.08);
    if (!best) for (const t of W.tethers) { const L = this.layout(t); if (L) ball(L.tie, TIE_R, { k: 'tie', t }); }
    for (const h of W.hydrants) ball([h.p[0], h.p[1] + (h.b ? HYDRANT.STUB : HYD_AIM), h.p[2]], h.b ? 0.25 : HYD_R, { k: 'hyd', h });
    // a tied-off tether's friction device (its tail), and an end tied to the loader's claw (D222)
    // ...and an end a G.O.E. is pulling (D225): take it back from him
    for (const t of W.tethers) if (t.e && t.e.g && t.e.h !== p.id) { const E = this.endAt(t, t.e, _e); if (E) ball([E.x, E.y, E.z], DEV_R, { k: 'goe', t }); }
    for (const t of W.tethers) if (t.e && t.e.h === undefined) { const E = this.endAt(t, t.e, _e); if (E) ball([E.x, E.y, E.z], t.e.seg === undefined ? CFG.TETHER_CLAW_R : DEV_R, { k: t.e.seg === undefined ? 'claw' : 'dev', t }); }
    for (const x of W.hoses) if (x.p) ball([x.p[0], x.p[1] + 0.15, x.p[2]], PILE_R, { k: 'pile', x });
    const T = sim.world.loader && sim.world.loader.truck;
    if (T) ball(frameToWorld(T.p, T.q, DRAWER_FRONT), DRAWER_R, { k: 'drawer' }, DRAWER_H);
    const ca = sim.chipper.aim(p);
    if (ca && ca.bags && ca.dist <= far) best = { k: 'rack', u: ca.u };
    return best;
  }

  /** The buttons on the ground, where they are about bags, tethers or the hoses. Returns the prompt ('' when none of
   *  this is in hand or looked at: the other actions go on as before). Takes the {interact} press when it uses it. */
  act(p, pressed, aim) {
    const sim = this.sim, W = this.W;
    if (p.bot) return '';
    const held = bagHeld(W, p.id), hose = hoseHeld(W, p.id), look = this.look(p, aim), go = pressed.interact;
    const use = () => { pressed.interact = false; p.chLock.add('lanyard'); };
    const vol = (b) => ` {vol:${this.level(b).toFixed(1)}}`;
    const t = p.body.translation(), yaw = p.input.yaw, front = [t.x - Math.sin(yaw) * 0.6, t.y, t.z - Math.cos(yaw) * 0.6];
    const end = this.carried(p.id);
    const full = !!(p.grab || p.chips > 0 || held || hose || end || sim.world.pipes.det === p.id);
    // the metal detector and the yard flags (sim/pipes.js, D218): in hand or looked at, they have {interact}
    const det = sim.pipes.act(p, pressed, aim, full); if (det) return det;
    if (end) {                                       // a tether's end in hand (D222): tie it off, or let it hang again
      // ...or hand it to a G.O.E. looked at (D225): he pulls it straight away from the trunk
      const gb = sim.goe.aimRope(p);
      if (gb) {
        if (gb.busy) return `${GOE_NAME} ${gb.busy}`;
        if (go) { use(); this.giveEnd(end, gb.g, p); }
        return `{interact}: hand the rope to ${GOE_NAME}`;
      }
      const g = this.tieTarget(p, aim);
      if (g) { if (go) { use(); this.tieOff(p, end, g); } return g.claw ? '{interact}: tie the rope to the loader\'s claw' : '{interact}: tie the rope off here'; }
      if (go) { use(); this.hang(end); }
      return '{interact}: let go of the rope end';
    }
    if (hose) {
      const wet = this.live(hose);
      // {spray}: the trigger, while the saw is not out
      if (wet && p.input.rt > 0.3 && !(p.saw && p.saw.on)) this.spray.set(p.id, sim.tick);
      const spray = wet && !(p.saw && p.saw.on) ? '   {spray}: spray' : '';
      const down = () => { if (go) { use(); this.moveHose(hose, { p: r3([front[0], sim.groundY(front[0], front[2]), front[2]]) }); } return '{interact}: put hose down'; };
      if (look && look.k === 'bag') {
        const b = look.b;
        if (!wet) return 'Couple the hose to a fire hydrant first   ' + down();
        if (go) { use(); this.drain.delete(b.id); this.sendLevel(b); this.moveHose(hose, { b: b.id }); }
        return '{interact}: put nozzle in bag' + vol(b);
      }
      if (look && look.k === 'hyd') {
        const h = look.h;
        if (h.b) return 'Broken hydrant: nothing to couple to   ' + down();
        if (hose.y === h.id) { if (go) { use(); this.moveHose(hose, { h: p.id }, -1); } return '{interact}: uncouple hose' + spray; }
        if (go) { use(); this.moveHose(hose, { h: p.id }, h.id); sim.toast('Hose coupled to the hydrant: hold {spray} to spray', p.id); }
        return (hose.y >= 0 ? '{interact}: couple hose to this hydrant instead' : '{interact}: couple hose to hydrant') + spray;
      }
      if (look && look.k === 'drawer') { if (go) { use(); sim.emit({ t: 'hose', id: hose.id, del: 1 }); } return '{interact}: put hose back in the drawer'; }
      return (wet ? '' : 'Couple the hose to a fire hydrant   ') + down() + spray;
    }
    if (held) {
      if (look && look.k === 'tie') {
        if (go) { use(); sim.emit({ t: 'bag', id: held.id, at: { t: look.t.id } }); }
        return '{interact}: tie bag on';
      }
      if (look && look.k === 'rack') { if (go) { use(); sim.emit({ t: 'bag', id: held.id, del: 1 }); } return '{interact}: put bag back'; }
      if (go) { use(); this.toGround(held, front); }
      return '{interact}: put bag down';
    }
    if (!look) return '';
    if (look.k === 'tie') {                          // a hanging tether's end, nothing tied to it: take it (D222)
      if (full || bagsOn(W, look.t.id).length) return '';
      if (go) { use(); this.takeEnd(p, look.t); sim.toast('Rope end in hand: carry it to another tree, a pole, a mailbox post or the loader\'s claw and tie it off ({interact})', p.id); }
      return '{interact}: take the rope end';
    }
    if (look.k === 'dev') {                          // a tied-off tether's friction device: take its tail
      const s = this.st(look.t);
      if (s.hold >= 0) return `${sim.players.name(s.hold)} has the tail`;
      if (full) return '';
      if (go) { use(); p.mode = MODE.ROPE; p.tet = look.t.id; s.hold = p.id; }
      return '{interact}: take the tail';
    }
    if (look.k === 'goe') {                          // an end a G.O.E. pulls (D225): take it back into the hand
      if (full) return '';
      if (go) { use(); this.takeEnd(p, look.t); }
      return `{interact}: take the rope end from ${GOE_NAME}`;
    }
    if (look.k === 'claw') {                         // a tether tied to the loader's claw: untie it into the hand
      if (full) return '';
      if (go) { use(); this.takeEnd(p, look.t); }
      return look.t.e.claw ? '{interact}: untie the rope from the claw' : '{interact}: untie the rope from the hydrant';
    }
    if (look.k === 'bag') {
      const b = look.b, hx = this.hoseIn(b);
      if (hx) {                                      // a hose's nozzle is in it, filling it: take it out into the hand
        if (full) return (this.live(hx) ? 'Filling' : 'Hose in it, no water') + vol(b);
        if (go) { use(); this.sendLevel(b); this.moveHose(hx, { h: p.id }); }
        return '{interact}: take nozzle out' + vol(b);
      }
      if (this.level(b) > 0.005) {
        const on = this.drain.has(b.id);
        if (go) { use(); if (on) { this.drain.delete(b.id); this.sendLevel(b); } else this.drain.add(b.id); }
        return (on ? '{interact}: stop the water' : '{interact}: let water out') + vol(b) + (p.saw && p.saw.on ? '' : '   {raise}: plant saw');
      }
      if (full) return '';
      if (go) { use(); this.drain.delete(b.id); this.sendLevel(b); sim.emit({ t: 'bag', id: b.id, w: 0, at: { h: p.id } }); }
      return b.at.t !== undefined ? '{interact}: untie bag' : '{interact}: pick up bag';
    }
    if (look.k === 'rack') {
      if (full) return '';
      if (W.bags.length >= CFG.BAG_COUNT) return `${CFG.BAG_COUNT} water bags are out already`;
      if (go) { use(); const n = sim.world.newId(); sim.emit({ t: 'bag', id: n, c: n % BAG_COLORS.length, w: 0, at: { h: p.id } }); sim.toast('A water bag: tie it to a tether rope\'s end, then fill it with a fire hose from a hydrant', p.id); }
      return '{interact}: take water bag';
    }
    if (look.k === 'drawer') {
      if (full) return 'Hose drawer: hands full';
      if (W.hoses.length >= CFG.HOSE_COUNT) return 'The hose drawer is empty';
      if (go) { use(); sim.emit({ t: 'hose', id: sim.world.newId(), y: -1, at: { h: p.id } }); sim.toast('A fire hose: couple it to a fire hydrant by the street', p.id); }
      return '{interact}: take a fire hose';
    }
    if (look.k === 'pile') {
      if (full) return '';
      if (go) { use(); this.moveHose(look.x, { h: p.id }); }
      return '{interact}: pick up hose';
    }
    if (look.k === 'hyd') return look.h.b ? (look.h.f ? 'Broken hydrant: the water runs until the water company shuts it off' : 'Broken hydrant') : 'Fire hydrant: bring a hose from the truck\'s drawer';
    return '';
  }

  /** Small continuous state: which bags let water out, how far each spraying hose's jet and each fountain flies (the
   *  view draws the water). */
  aux() {
    const tt = [];                                   // tied tethers: [id, tension N, slack m, who has the tail (-1)] (D222)
    for (const [id, s] of this.tt) { const t = this.W.tethers.find((x) => x.id === id); if (t && t.e && (t.e.h === undefined || t.e.g)) tt.push([id, Math.round(s.T), +s.slack.toFixed(2), s.hold]); }
    if (!this.drain.size && !this.jets.size && !this.founts.size && !tt.length) return 0;
    const o = {};
    if (tt.length) o.t = tt;
    if (this.drain.size) o.d = [...this.drain];
    if (this.jets.size) o.s = [...this.jets];
    if (this.founts.size) o.f = [...this.founts].map(([id, [tH, g]]) => [id, tH, g]);
    return o;
  }
}
/** How far along the ray from o (unit d) it meets the upright ellipsoid r across and h up and down round c
 *  ([x, y, z]), or null (0 when o is inside). */
export function rayEllipsoid(o, d, c, r, h = r) {
  const k = r / h, ox = o.x - c[0], oy = (o.y - c[1]) * k, oz = o.z - c[2], dy = d.y * k;
  const a = d.x * d.x + dy * dy + d.z * d.z, b = ox * d.x + oy * dy + oz * d.z, cc = ox * ox + oy * oy + oz * oz - r * r;
  if (cc <= 0) return 0;
  const disc = b * b - a * cc; if (disc < 0 || b > 0) return null;
  return (-b - Math.sqrt(disc)) / a;
}
