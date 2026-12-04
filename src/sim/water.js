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
//     lying in a pile) takes the hose's end: as long as it needs to be. With it in hand, {interact} on a bag fills it
//     (BAG_FILL, and again stops it; walking away stops it too), on the spigot hangs it back up, anywhere else puts it
//     down in a small pile.
//   - Hanging bags weigh on the wood the rope is tied to: a load on the standing tree, a force on loose wood, at the
//     knot, straight down. Water arrives in the model at 5 Hz ('bagw'); the host counts it to the drop meanwhile.
// Runs in a worker: no DOM.

import * as THREE from '../../vendor/three/three.module.js';
import { CFG } from '../config.js';
import { segRadius, segParam, segAxis, lerp3 } from '../model/world.js';
import { hangLayout, bagsOn, bagHeld, bagRadius, bagMass, BAG_COLORS } from '../model/water.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const r3 = (v) => v.map((x) => +x.toFixed(3));
const SPIGOT_AIM = [0, 0.55, 0], SPIGOT_R = 0.4;   // the spigot is reached by a ball this round round this point over its foot
const PILE_R = 0.35;                               // ... and the hose's pile by one this round
const TIE_R = 0.3;                                 // ... and a tether's tie point by one this round
const SEND = 12;                                   // ticks between 'bagw' events while water runs

export class Water {
  constructor(sim) {
    this.sim = sim;
    this.fill = new Map();      // player id -> bag id: the hose in their hand is in that bag
    this.drain = new Set();     // bags letting water out
    this.lvl = new Map();       // bag id -> litres now, ahead of the model while water runs
    this.at = new Map();        // bag id -> [x, y, z] where it was drawn last (it drops from there)
    this.pos = new Map();       // player id -> [x, y, z] where they were last (what they held drops there)
    this.spigotAt = -1;         // tick to put the spigot up at (queries see new buildings only after a step)
  }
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
  /** Where bag b's middle is now ([x, y, z]), or null while it is in a hand. */
  bagAt(b) {
    if (b.at.g) { const r = bagRadius(this.level(b)); return [b.at.g[0], b.at.g[1] + r * 0.85, b.at.g[2]]; }
    if (b.at.t !== undefined) {
      const t = this.W.tethers.find((x) => x.id === b.at.t), L = t && this.layout(t);
      const e = L && L.bags.find((x) => x.b.id === b.id);
      return e ? e.c : this.at.get(b.id) || null;
    }
    return null;
  }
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
  /** The bags hanging or lying about: [{b, c: [x, y, z], r}] (a drone breaks on one). */
  balls() {
    const out = [];
    for (const b of this.W.bags) { const c = this.bagAt(b); if (c) out.push({ b, c, r: bagRadius(this.level(b)) }); }
    return out;
  }
  /** Tether id parts (a drone flew into it, a saw cut it): it comes down, and its bags drop where they are. */
  cut(id, why = 'cut') {
    const sim = this.sim, t = this.W.tethers.find((x) => x.id === id); if (!t) return;
    const L = this.layout(t);
    for (const b of bagsOn(this.W, id)) {
      const e = L && L.bags.find((x) => x.b.id === b.id);
      this.toGround(b, e ? e.c : this.at.get(b.id) || [0, 0, 0]);
    }
    sim.emit({ t: 'tether', del: id });
    if (why !== 'gone') sim.toast(why === 'drone' ? 'The drone broke the tether rope: it came down' : 'The tether rope was cut!');
  }
  /** Bag b lands on the ground under point c. */
  toGround(b, c, dx = 0, dz = 0) {
    const x = c[0] + dx, z = c[2] + dz;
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
    this.pos.clear();
    for (const p of P.values()) { const t = p.body.translation(); this.pos.set(p.id, [t.x, t.y, t.z]); }
    // tethers whose wood is gone (chipped, hauled, a new tree): down, their bags where they were
    for (const t of [...W.tethers]) if (!this.knot(t)) this.cut(t.id, 'gone');
    for (const b of [...W.bags]) if (b.at.t !== undefined && !W.tethers.some((t) => t.id === b.at.t)) this.toGround(b, this.at.get(b.id) || [0, 0, 0]);
    // the bags' weight, on the wood at each knot
    for (const t of W.tethers) {
      const L = this.layout(t); if (!L) continue;
      let m = 0;
      for (const e of L.bags) { this.at.set(e.b.id, e.c); m += bagMass(e.b.w); }
      if (L.hang && m > 0) sim.applyForce(t.seg, L.A, _a.set(0, -m * CFG.GRAVITY, 0));
    }
    // water in and out
    const bag = (id) => W.bags.find((b) => b.id === id);
    for (const [pid, id] of [...this.fill]) {
      const b = bag(id), p = P.get(pid), c = b && this.bagAt(b);
      if (!b || !p || !W.hose || W.hose.h !== pid || !c || dist(this.hands(p), c) > CFG.REACH + bagRadius(this.level(b)) + 0.3 || this.level(b) >= CFG.BAG_MAX) {
        this.fill.delete(pid); if (b) this.sendLevel(b);
        if (b && p && this.level(b) >= CFG.BAG_MAX) sim.toast('The bag is as full as it goes', pid);
        continue;
      }
      this.lvl.set(id, Math.min(CFG.BAG_MAX, this.level(b) + CFG.BAG_FILL * dt));
      this.drain.delete(id);
    }
    for (const id of [...this.drain]) {
      const b = bag(id);
      if (!b || b.at.h !== undefined) { this.drain.delete(id); continue; }
      const v = Math.max(0, this.level(b) - CFG.BAG_DRAIN * dt);
      this.lvl.set(id, v);
      if (v <= 0) { this.drain.delete(id); this.sendLevel(b); }
    }
    if (sim.tick % SEND === 0 && this.lvl.size) {
      const l = [];
      for (const [id, v] of this.lvl) if (bag(id)) l.push([id, +v.toFixed(2)]);
      if (l.length) sim.emit({ t: 'bagw', l });
      for (const [id] of [...this.lvl]) { const b = bag(id); if (!b || (!this.drain.has(id) && ![...this.fill.values()].includes(id))) this.lvl.delete(id); }
    }
  }

  // ---- {interact} on the ground ----
  /** What the player p is looking at of all this within reach, nearer than the wood they look at: {k: 'bag' | 'tie' |
   *  'pile' | 'spigot' | 'rack', ...} or null. */
  look(p, aim) {
    const sim = this.sim, W = this.W, { o, d } = sim.eye(p);
    let far = Math.min(CFG.REACH, aim ? aim.dist + 0.05 : Infinity), best = null;
    const ball = (c, r, hit) => { const t = raySphere(o, d, c, r); if (t !== null && t <= far) { far = t; best = hit; } };
    // (a bag first: the tie point's ball takes in a small one hanging under it)
    for (const e of this.balls()) ball(e.c, e.r + 0.08, { k: 'bag', b: e.b, c: e.c });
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
        const b = look.b, on = this.fill.get(p.id) === b.id, top = this.level(b) >= CFG.BAG_MAX - 1e-6;
        if (go) { use(); if (on) { this.fill.delete(p.id); this.sendLevel(b); } else if (!top) { this.fill.set(p.id, b.id); this.drain.delete(b.id); } }
        return (on ? '{interact}: stop filling' : top ? 'This bag is as full as it goes' : '{interact}: fill bag') + vol(b);
      }
      if (look && look.k === 'spigot') { if (go) { use(); this.fill.delete(p.id); sim.emit({ t: 'hose', hose: null }); } return '{interact}: hang hose up'; }
      if (go) { use(); this.fill.delete(p.id); sim.emit({ t: 'hose', hose: { p: r3([front[0], sim.groundY(front[0], front[2]), front[2]]) } }); }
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
      const b = look.b;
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
    if (!this.fill.size && !this.drain.size) return 0;
    return { f: [...this.fill].flat(), d: [...this.drain] };
  }
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** How far along the ray from o (unit d) it meets the ball r round c ([x, y, z]), or null (0 when o is inside). */
function raySphere(o, d, c, r) {
  const ox = o.x - c[0], oy = o.y - c[1], oz = o.z - c[2];
  const b = ox * d.x + oy * d.y + oz * d.z, cc = ox * ox + oy * oy + oz * oz - r * r;
  if (cc <= 0) return 0;
  const disc = b * b - cc; if (disc < 0 || b > 0) return null;
  return -b - Math.sqrt(disc);
}
