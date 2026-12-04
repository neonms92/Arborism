// Host only: tether ropes, water bags, the spigot and its garden hose (D187). The layout is world.water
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
//   - The spigot stands by the house nearest the job tree, its hose coiled on it. {interact} on it (or on the hose
//     lying in a pile) takes the hose's end: as long as it needs to be. With it in hand, {interact} on a bag puts the
//     hose in the bag's neck (D190): it stays there filling it (BAG_FILL) until someone takes it out ({interact} on the
//     bag) or the bag bursts. In hand, {interact} on the spigot hangs it back up, anywhere else puts it down in a pile.
//   - A bag bursts (D190), its water splashing out (drawn by the view from the 'bag' event's pop), when it reaches
//     BAG_MAX; when a drone flies into it or into its tether rope; when the branch its rope is on breaks off and falls
//     (once its knot has dropped BAG_FALL, or the bag is down as low as it hangs); when its own speed changes by
//     BAG_POP_DV in a tick (it lands, or is jerked); when anything moving touches it at BAG_HIT_V; and when it drops
//     from a parted rope fast enough to (sqrt(2 g h) over BAG_POP_DV). A bag with under BAG_POP_MIN in it is too slack.
//   - Hanging bags weigh on the wood the rope is tied to: a load on the standing tree, a force on loose wood, at the
//     knot, straight down. Water arrives in the model at 5 Hz ('bagw'); the host counts it to the drop meanwhile.
// Runs in a worker: no DOM.

import * as THREE from '../../vendor/three/three.module.js';
import { CFG } from '../config.js';
import { segRadius, segParam, segAxis, lerp3 } from '../model/world.js';
import { hangLayout, bagsOn, bagHeld, bagRadius, bagShape, bagMass, BAG_COLORS } from '../model/water.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const r3 = (v) => v.map((x) => +x.toFixed(3));
const SPIGOT_AIM = [0, 0.55, 0], SPIGOT_R = 0.4;   // the spigot is reached by a ball this round round this point over its foot
const PILE_R = 0.35;                               // ... and the hose's pile by one this round
const TIE_R = 0.3;                                 // ... and a tether's tie point by one this round
const GALLON = 3.785411784;                        // L in a US gallon (the water's price is per gallon, D192)
const SEND = 12;                                   // ticks between 'bagw' events while water runs

export class Water {
  constructor(sim) {
    this.sim = sim;
    this.drain = new Set();     // bags letting water out
    this.lvl = new Map();       // bag id -> litres now, ahead of the model while water runs
    this.owed = 0;              // $ of hose water run into bags and not yet taken off the cash (D192)
    this.at = new Map();        // bag id -> [x, y, z] where it was drawn last (it drops from there)
    this.pos = new Map();       // player id -> [x, y, z] where they were last (what they held drops there)
    this.spigotAt = -1;         // tick to put the spigot up at (queries see new buildings only after a step)
    this.mv = new Map();        // bag id -> {key: where it hangs or lies, c: [x, y, z] last tick, v: its speed then}
    this.touch = new Map();     // bag id -> Set of the handles of the moving colliders touching it last tick
    this.stood = new Map();     // tether id -> knot height while its wood stood | {y0: that height, ids: bags on it when the wood broke off}
  }
  /** The bag the hose's end is in, or null. */
  hoseBag() { const h = this.W.hose; return h && h.b !== undefined ? this.W.bags.find((b) => b.id === h.b) || null : null; }
  get W() { return this.sim.world.water; }
  level(b) { const v = this.lvl.get(b.id); return v === undefined ? b.w : v; }

  /** Where tether t's knot is now (Vector3), or null when its wood is gone. */
  knot(t, out = new THREE.Vector3()) {
    const s = this.sim.world.segs.get(t.seg);
    return s && this.sim.world.pieces.get(s.piece) ? this.sim.segToWorld(s, t.p, out) : null;
  }
  /** model/water.js hangLayout for tether t, with the host's water levels; null when its wood is gone. */
  layout(t) {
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

  // ---- the spigot ----
  /** Is a ball r round at (x, ground + y, z) clear of everything but the ground? */
  clear(x, z, r = 0.35, y = 0.6) {
    const sim = this.sim, at = { x, y: sim.groundY(x, z) + y, z };
    let hit = false;
    sim.rapier.intersectionsWithShape(at, { x: 0, y: 0, z: 0, w: 1 }, new sim.R.Ball(r), () => { hit = true; return false; },
      undefined, undefined, undefined, undefined, (c) => !c.isSensor() && c.handle !== sim.groundCol.handle);
    return !hit;
  }
  /** Put the spigot up: just outside the wall of the house nearest the job tree, on the tree's side; with no house
   *  near, a few metres from the trunk where there is room. Its tap faces the tree. */
  placeSpigot() {
    const sim = this.sim, w = sim.world;
    let best = null, bd = 30;
    for (const b of w.builds || []) {
      if (b.kind.split(':')[0] !== 'house') continue;
      const d = Math.hypot(b.p[0], b.p[2]); if (d < bd) { bd = d; best = b; }
    }
    let at = null;
    if (best) {                 // from the tree toward the middle of the house: just short of the first of its wall that is met
      const d = Math.hypot(best.p[0], best.p[2]), ux = best.p[0] / d, uz = best.p[2] / d, cm = sim.builds.colMod;
      for (const h of [1.0, 0.5, 1.5]) {
        const o = { x: ux * 1.0, y: sim.groundY(ux, uz) + h, z: uz * 1.0 };
        const hit = sim.rapier.castRay(new sim.R.Ray(o, { x: ux, y: 0, z: uz }), d, true, undefined, undefined, undefined, undefined,
          (c) => { const m = cm.get(c.handle); return !!m && m[0] === best.id; });
        if (!hit) continue;
        const k = Math.max(0, hit.timeOfImpact - 0.3), x = o.x + ux * k, z = o.z + uz * k;
        if (this.clear(x, z, 0.2, 0.6)) { at = [x, z]; break; }
      }
    }
    if (!at) for (const r of [4, 5.5, 7, 3]) {
      for (let k = 0; k < 12 && !at; k++) { const a = k * Math.PI / 6 + 0.3, x = Math.sin(a) * r, z = Math.cos(a) * r; if (this.clear(x, z)) at = [x, z]; }
      if (at) break;
    }
    if (!at) at = [4, 4];
    const ry = Math.atan2(-at[0], -at[1]);       // the tap faces the trunk
    sim.emit({ t: 'spigot', spigot: { p: r3([at[0], sim.groundY(at[0], at[1]), at[1]]), ry: +ry.toFixed(3) } });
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
    for (const t of this.W.tethers) { const L = this.layout(t); if (L) out.push([L.A.clone(), new THREE.Vector3().fromArray(L.tie), t.id]); }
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
    this.stood.delete(id);
    if (why !== 'gone') sim.toast((why === 'drone' ? 'The drone broke the tether rope: it came down' : 'The tether rope was cut!') + (n ? ' Splash!' : ''));
  }
  /** Bag b bursts at c ([x, y, z], its middle; where it is now if not given): its water splashes out. Returns 1 if it
   *  had water enough to burst (a slack one is let go: it drops), else 0. */
  pop(b, c = null) {
    const sim = this.sim, e = this.bagPose(b), w = this.level(b);
    c = c || (e ? e.c : this.at.get(b.id)); if (!c) return 0;
    if (w < CFG.BAG_POP_MIN) { this.toGround(b, c); return 0; }
    const hb = this.hoseBag();
    if (hb && hb.id === b.id) sim.emit({ t: 'hose', hose: { p: r3([c[0], sim.groundY(c[0], c[2]), c[2]]) } });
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

  // ---- each tick (before the wood is solved: the bags' weight is a load on it) ----
  step(dt) {
    const sim = this.sim, w = sim.world, W = this.W, P = sim.players.list;
    if (!W.spigot && w.segs.size) {
      if (this.spigotAt < 0) this.spigotAt = sim.tick + 2;
      else if (sim.tick >= this.spigotAt) { this.spigotAt = -1; this.placeSpigot(); }
    }
    // what someone held drops where they are once they leave, go down, or are a G.O.E.
    const gone = (id) => { const q = P.get(id); return !q || q.box || q.bot; };
    for (const b of [...W.bags]) if (b.at.h !== undefined && gone(b.at.h)) this.toGround(b, this.pos.get(b.at.h) || [0, 0, 0], 0.3, 0.3);
    if (W.hose && W.hose.h !== undefined && gone(W.hose.h)) { const c = this.pos.get(W.hose.h) || [0, 0, 0]; sim.emit({ t: 'hose', hose: { p: r3([c[0], sim.groundY(c[0], c[2]), c[2]]) } }); }
    if (W.hose && W.hose.b !== undefined && !this.hoseBag()) sim.emit({ t: 'hose', hose: null });   // (its bag gone some other way: back on the spigot)
    this.pos.clear();
    for (const p of P.values()) { const t = p.body.translation(); this.pos.set(p.id, [t.x, t.y, t.z]); }
    // tethers whose wood is gone (chipped, hauled, a new tree): down, their bags where they were
    for (const t of [...W.tethers]) if (!this.knot(t)) this.cut(t.id, 'gone');
    for (const b of [...W.bags]) if (b.at.t !== undefined && !W.tethers.some((t) => t.id === b.at.t)) this.toGround(b, this.at.get(b.id) || [0, 0, 0]);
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
    // water in and out: the hose fills the bag it is in until that bursts
    const bag = (id) => W.bags.find((b) => b.id === id);
    const hb = this.hoseBag();
    if (hb) {
      const v0 = this.level(hb), v = v0 + CFG.BAG_FILL * dt;
      this.owed += Math.max(0, Math.min(v, CFG.BAG_MAX) - v0) / GALLON * CFG.WATER_PRICE_GAL;
      this.drain.delete(hb.id);
      if (v >= CFG.BAG_MAX) { this.lvl.set(hb.id, CFG.BAG_MAX); if (this.pop(hb)) sim.toast('A water bag filled until it burst!'); }
      else this.lvl.set(hb.id, v);
    }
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
      const hf = this.hoseBag();
      for (const [id] of [...this.lvl]) { const b = bag(id); if (!b || (!this.drain.has(id) && !(hf && hf.id === id))) this.lvl.delete(id); }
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
   *  'pile' | 'spigot' | 'rack', ...} or null. */
  look(p, aim) {
    const sim = this.sim, W = this.W, { o, d } = sim.eye(p);
    let far = Math.min(CFG.REACH, aim ? aim.dist + 0.05 : Infinity), best = null;
    const ball = (c, r, hit, h = r) => { const t = rayEllipsoid(o, d, c, r, h); if (t !== null && t <= far) { far = t; best = hit; } };
    // (a bag first: the tie point's ball takes in a small one hanging under it)
    for (const e of this.balls()) ball(e.c, e.r + 0.08, { k: 'bag', b: e.b, c: e.c }, e.h + 0.08);
    if (!best) for (const t of W.tethers) { const L = this.layout(t); if (L) ball(L.tie, TIE_R, { k: 'tie', t }); }
    if (W.hose && W.hose.p) ball([W.hose.p[0], W.hose.p[1] + 0.15, W.hose.p[2]], PILE_R, { k: 'pile' });
    if (W.spigot) ball(W.spigot.p.map((x, i) => x + SPIGOT_AIM[i]), SPIGOT_R, { k: 'spigot' });
    const ca = sim.chipper.aim(p);
    if (ca && ca.bags && ca.dist <= far) best = { k: 'rack', u: ca.u };
    return best;
  }

  /** The buttons on the ground, where they are about bags, tethers or the hose. Returns the prompt ('' when none of
   *  this is in hand or looked at: the other actions go on as before). Takes the {interact} press when it uses it. */
  act(p, pressed, aim) {
    const sim = this.sim, W = this.W;
    if (p.bot) return '';
    const held = bagHeld(W, p.id), hose = !!(W.hose && W.hose.h === p.id), look = this.look(p, aim), go = pressed.interact;
    const use = () => { pressed.interact = false; p.chLock.add('lanyard'); };
    const vol = (b) => ` {vol:${this.level(b).toFixed(1)}}`;
    const t = p.body.translation(), yaw = p.input.yaw, front = [t.x - Math.sin(yaw) * 0.6, t.y, t.z - Math.cos(yaw) * 0.6];
    const full = !!(p.grab || p.chips > 0 || held || hose);
    if (hose) {
      if (look && look.k === 'bag') {
        const b = look.b;
        if (go) { use(); this.drain.delete(b.id); this.sendLevel(b); sim.emit({ t: 'hose', hose: { b: b.id } }); }
        return '{interact}: put hose in bag' + vol(b);
      }
      if (look && look.k === 'spigot') { if (go) { use(); sim.emit({ t: 'hose', hose: null }); } return '{interact}: hang hose up'; }
      if (go) { use(); sim.emit({ t: 'hose', hose: { p: r3([front[0], sim.groundY(front[0], front[2]), front[2]]) } }); }
      return '{interact}: put hose down';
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
    if (look.k === 'bag') {
      const b = look.b, hb = this.hoseBag();
      if (hb && hb.id === b.id) {                    // the hose is in it, filling it: take it out into the hand
        if (full) return 'Filling' + vol(b);
        if (go) { use(); this.sendLevel(b); sim.emit({ t: 'hose', hose: { h: p.id } }); }
        return '{interact}: take hose out' + vol(b);
      }
      if (this.level(b) > 0.005) {
        const on = this.drain.has(b.id);
        if (go) { use(); if (on) { this.drain.delete(b.id); this.sendLevel(b); } else this.drain.add(b.id); }
        return (on ? '{interact}: stop the water' : '{interact}: let water out') + vol(b);
      }
      if (full) return '';
      if (go) { use(); this.drain.delete(b.id); this.sendLevel(b); sim.emit({ t: 'bag', id: b.id, w: 0, at: { h: p.id } }); }
      return b.at.t !== undefined ? '{interact}: untie bag' : '{interact}: pick up bag';
    }
    if (look.k === 'rack') {
      if (full) return '';
      if (W.bags.length >= CFG.BAG_COUNT) return `${CFG.BAG_COUNT} water bags are out already`;
      if (go) { use(); const n = sim.world.newId(); sim.emit({ t: 'bag', id: n, c: n % BAG_COLORS.length, w: 0, at: { h: p.id } }); sim.toast('A water bag: tie it to a tether rope\'s end, then fill it with the hose from the spigot', p.id); }
      return '{interact}: take water bag';
    }
    if (look.k === 'pile' || look.k === 'spigot') {
      if (W.hose && W.hose.h !== undefined) return look.k === 'spigot' ? `Spigot: ${sim.players.name(W.hose.h)} has the hose` : '';
      if (full) return look.k === 'spigot' ? 'Spigot: hands full' : '';
      if (go) { use(); sim.emit({ t: 'hose', hose: { h: p.id } }); }
      return look.k === 'pile' ? '{interact}: pick up hose' : '{interact}: take hose';
    }
    return '';
  }

  /** Small continuous state: who fills which bag, and which let water out (the view draws the water). */
  aux() {
    if (!this.drain.size) return 0;
    return { d: [...this.drain] };
  }
}

/** How far along the ray from o (unit d) it meets the upright ellipsoid r across and h up and down round c
 *  ([x, y, z]), or null (0 when o is inside). */
function rayEllipsoid(o, d, c, r, h = r) {
  const k = r / h, ox = o.x - c[0], oy = (o.y - c[1]) * k, oz = o.z - c[2], dy = d.y * k;
  const a = d.x * d.x + dy * dy + d.z * d.z, b = ox * d.x + oy * dy + oz * d.z, cc = ox * ox + oy * oy + oz * oz - r * r;
  if (cc <= 0) return 0;
  const disc = b * b - a * cc; if (disc < 0 || b > 0) return null;
  return (-b - Math.sqrt(disc)) / a;
}
