// G.O.E., the groundbot (D117). Host only.
// Since D167 they are printed on the log truck, between its bed and cab (model/loader.js PRINT_*; before, four stood
// on a rack there, D134). {interact} on the printer starts a print: GOE_PRINT_T later a real G.O.E. (a player, id
// GOE_ID0 - slot) is made on its plate, switched off, and its plunger pushes him off the side of the truck toward
// whoever pressed, who is his owner from then on. At most GOE_MAX are out at once. He stays off until
// someone presses his power button (owner, 2026-11-28). He follows his owner about, and while his owner climbs a tree he waits by it to
// tend it. With his owner gone from the game he switches himself off; switched back on by hand, he works for
// whoever did it.
// Each is an ordinary player (sim/players.js): this controller writes his input each tick, the way a person's
// keys would, and everything he does goes through the same rules as anyone's (rope.js, players.js).
// He does only these things:
//   - follows his owner; while his owner climbs, stands by that tree;
//   - while his owner climbs and a block is hung, takes the rope tail ({rig} at the friction device);
//   - once the rope is tied to wood, puts the wraps up to WRAPS_MAX;
//   - once that wood comes off the tree, eases the tail to let it down at about GOE_LOWER_V;
//   - once it lies still, ties off, walks to the knot (A* over the ground, round fences, sheds and logs) and unties it.
// Then, with the block still hung and his owner still up the tree, he goes back to the tail for the next one.
// And (D118): when a person goes down, he ties off if he is on the tail, takes a tube salad off the nearest
// chipper's rack and gives it to them. A red button on his right shoulder switches him off (players.setPower):
// then he is a box anyone can grab. Switched off when someone goes down, he switches himself on to help and
// back off once they are up.
// And (D178): anyone holding loose wood or a limp body can hand it to him ({interact}, Goes.hand); he carries it to the
// nearest chipper and feeds it in, or sets a person down by its salads (and then helps them, as above).
// And (D225): a tether rope's end handed to him ({interact}, Goes.aimRope) he grips where it reaches and walks straight
// away from the trunk its knot is on, pulling with his legs (LEG_FORCE, as anyone's) out to GOE_TOW_D from it, then
// holds. He lets go when someone takes it back, when he is switched off or down, or to help someone down.

import * as THREE from '../../vendor/three/three.module.js';
import { CFG, INJ, MODE } from '../config.js';
import { segRadius } from '../model/world.js';
import { SHAPE } from '../model/chipper.js';
import { TRUCK, GOE_ID0, GOE_SLOTS, GOE_NAME, GOE_COLOR, frameToWorld, platePose, plateAngle, printMade, radioBox } from '../model/loader.js';
import { blankInput } from './players.js';
import { sawOff } from './saw.js';

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);          // yaw 0 looks toward -z; forward = (-sin, 0, -cos)

/** All the G.O.E.s: the printer on the truck (colliders on its body) and the ones it has made (a Goe each). */
export class Goes {
  constructor(sim) {
    this.sim = sim;
    this.bots = new Map();        // player id -> Goe
    this.printCols = new Set();   // collider handles of the printer (its deck half, pedestal and plate): looking at one is looking at it
    this.cabCols = new Map();     // collider handle -> 'stool' | 'panel', on the driver's side of the bay (D170)
    this.radioCols = new Map();   // collider handle -> radio box k on the wall (D180)
    this.plate = null;            // the print plate: a kinematic body hinged on its outer edge (D170)
    this.print = null;            // the print under way: {t: s since the button, by: who pressed it, slot, made}
  }

  /** The truck was parked (sim/loader.js build): the bay's deck, wall, the printer's pedestal and plate, the stool and panel. */
  onTruck(body) {
    const sim = this.sim, R = sim.R, T = TRUCK, L = sim.loader.truck;
    this.offTruck(); this.truck = body;
    const box = (x, set, v) => { const h = sim.rapier.createCollider(R.ColliderDesc.cuboid(x.h[0], x.h[1], x.h[2]).setTranslation(...x.c).setFriction(0.7), body).handle; if (set) set instanceof Map ? set.set(h, v) : set.add(h); };
    box(T.DECK_P, this.printCols); box(T.PRINT_BASE, this.printCols); box(T.DECK_D); box(T.WALL);
    box(T.PANEL, this.cabCols, 'panel');
    for (let k = 0; k < T.RADIO.x.length; k++) box(radioBox(k), this.radioCols, k);
    const S = T.STOOL, post = (S.top - 0.04) - T.DECK_D.c[1] - T.DECK_D.h[1];
    this.cabCols.set(sim.rapier.createCollider(R.ColliderDesc.cylinder(post / 2, S.r).setTranslation(S.c[0], T.DECK_D.c[1] + T.DECK_D.h[1] + post / 2, S.c[2]), body).handle, 'stool');
    this.cabCols.set(sim.rapier.createCollider(R.ColliderDesc.cylinder(0.04, S.seat).setTranslation(S.c[0], S.top - 0.04, S.c[2]).setFriction(0.7), body).handle, 'stool');
    // the plate: kinematic, posed each step (stepPlate)
    const P = T.PRINT_PLATE, c = frameToWorld(L.p, L.q, P.c);
    this.plate = sim.rapier.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(c[0], c[1], c[2]).setRotation({ x: L.q[0], y: L.q[1], z: L.q[2], w: L.q[3] }));
    this.printCols.add(sim.rapier.createCollider(R.ColliderDesc.cuboid(P.h[0], P.h[1], P.h[2]).setFriction(0.6), this.plate).handle);
    this.plateA = 0;
  }
  /** The truck went (its colliders with it), and a print under way with it; anyone on the stool gets down. */
  offTruck() {
    const sim = this.sim;
    for (const p of sim.players.list.values()) if (p.mode === MODE.SEAT) sim.players.toGround(p);
    if (this.plate) sim.rapier.removeRigidBody(this.plate);
    this.plate = null; this.printCols.clear(); this.cabCols.clear(); this.radioCols.clear(); this.truck = null; this.print = null;
  }

  /** The slot the next G.O.E. is printed into (the lowest not out), or -1 with GOE_MAX already out. */
  freeSlot() {
    for (let i = 0; i < Math.min(GOE_SLOTS, CFG.GOE_MAX); i++) if (!this.sim.players.list.has(GOE_ID0 - i)) return i;
    return -1;
  }

  /** The collider player p looks at within reach, or null. */
  aimCol(p) {
    const sim = this.sim, { o, d } = sim.eye(p);
    const hit = sim.rapier.castRay(new sim.R.Ray(o, d), CFG.REACH, true, undefined, undefined, undefined, p.body);
    return hit ? hit.collider.handle : null;
  }
  /** Is player p looking at the printer, within reach? */
  aimPrinter(p) { return this.printCols.size > 0 && this.printCols.has(this.aimCol(p)); }
  /** 'stool' or 'panel' when p looks at one of them within reach, else null. */
  aimCab(p) { return this.cabCols.size ? this.cabCols.get(this.aimCol(p)) || null : null; }
  /** The radio box k (D180) that p looks at within reach, or -1. */
  aimRadio(p) { if (!this.radioCols.size) return -1; const k = this.radioCols.get(this.aimCol(p)); return k === undefined ? -1 : k; }
  /** The G.O.E. on radio k, or null. */
  radioBot(k) { for (const g of this.bots.values()) if (g.radio === k && this.sim.players.list.has(g.id)) return g; return null; }
  /** The first radio no G.O.E. is on, or -1 (more than four out, GOE_MAX raised: the rest have none). */
  freeRadio() { for (let k = 0; k < TRUCK.RADIO.x.length; k++) if (!this.radioBot(k)) return k; return -1; }
  /** Player p pressed radio k: its G.O.E. works for them now. */
  take(k, p) {
    const g = this.radioBot(k), sim = this.sim; if (!g || g.owner === p.id) return;
    const was = sim.players.list.get(g.owner);
    g.setOwner(p.id); g.spot = null; g.path = null; g.following = false;
    sim.toast(`${sim.players.name(p.id)} took over ${GOE_NAME} on radio ${k + 1}${was && !was.bot ? ` from ${sim.players.name(was.id)}` : ''}`);
  }

  /** What {interact} on the printer does now, for the prompt: 'print', 'busy' or 'full'. */
  printerState() { return this.print ? 'busy' : this.freeSlot() < 0 ? 'full' : 'print'; }

  /** Player by pressed the print button: a G.O.E. starts printing. */
  press(by) {
    if (!this.sim.loader.truck || this.printerState() !== 'print') return;
    this.print = { t: 0, by: by.id, slot: this.freeSlot(), made: false };
  }

  /** The print goes on: he is made on the plate when the arm is done with him, then the plate tips him off the side
   *  (up by GOE_PRINT_T) and comes back down. */
  stepPrint(dt) {
    const P = this.print;
    if (P) {
      P.t += dt;
      if (!P.made && P.t >= printMade(CFG.GOE_PRINT_T)) { P.made = true; this.make(P); }
      if (P.t >= CFG.GOE_PRINT_T + 0.8) this.print = null;
    }
    this.stepPlate(P ? plateAngle(P.t + dt, CFG.GOE_PRINT_T) : 0);
  }
  /** The plate to angle a (kinematic: where it will be at the end of this step). */
  stepPlate(a) {
    const L = this.sim.loader.truck; if (!this.plate || !L) return;
    if (a === this.plateA && a === 0) return;
    this.plateA = a;
    const pp = platePose(a), c = frameToWorld(L.p, L.q, pp.c), q = _q.set(...L.q).multiply(_q2.set(...pp.q));
    this.plate.setNextKinematicTranslation({ x: c[0], y: c[1], z: c[2] });
    this.plate.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
  }

  /** The printed G.O.E. becomes a player standing on the plate, switched off, facing the side he will go out. */
  make(P) {
    const sim = this.sim, L = sim.loader.truck, id = GOE_ID0 - P.slot;
    if (!L || sim.players.list.has(id)) return;
    const c = frameToWorld(L.p, L.q, TRUCK.PRINT_AT), f = frameToWorld([0, 0, 0], L.q, [0, 0, 1]);
    const owner = sim.players.list.has(P.by) ? P.by : 0;
    const g = new Goe(sim, P.slot, owner);
    g.radio = this.freeRadio();            // (before he is in bots: the first one free)
    const p = g.spawn([c[0], c[2]]);
    g.setOwner(owner);                     // the world hears of his radio (D180)
    p.body.setTranslation({ x: c[0], y: c[1] + 0.01, z: c[2] }, true); p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    p.input.yaw = g.inp.yaw = yawTo(f[0], f[2]);
    sim.players.setPower(p, false);
    p.softT = sim.tick + Math.round((CFG.GOE_PRINT_T - printMade(CFG.GOE_PRINT_T) + 3) / CFG.TICK);   // tipped off the truck: no harm from it
    this.bots.set(p.id, g);
    if (owner) sim.awards.give('print', 0, [owner]);
    const cost = CFG.GOE_PRICE > 0 ? CFG.GOE_PRICE : 0;   // paid when he is made (a print cut short by the truck leaving costs nothing), D192
    if (cost) sim.emit({ t: 'buy', cost });
    g.paid = cost;                         // (refunded in full if the truck takes him back: sim/loader.js haulCheck)
    sim.toast(`${sim.players.name(P.by)} printed a ${GOE_NAME}` + (cost ? ` ({money:${cost}})` : '') + ': the red button on his shoulder switches him on');
  }

  /** For the view: the print under way [s since the button, GOE_PRINT_T, side (+1: the passenger side), slot], or 0. */
  aux() { const P = this.print; return P ? [+P.t.toFixed(3), CFG.GOE_PRINT_T, 1, P.slot] : 0; }

  // ---- the stool on the driver's side of the bay (D170): sit on it; what the panel controls comes later ----
  /** Player p sits down on the stool, facing the panel. */
  sit(p) {
    const sim = this.sim, L = sim.loader.truck; if (!L) return;
    if ([...sim.players.list.values()].some((o) => o.mode === MODE.SEAT)) { sim.players.say(p, 'Someone is on the stool'); return; }
    sawOff(sim, p); p.grab = null; p.cl = null; p.lan = false; p.ride = null;
    p.mode = MODE.SEAT;
    p.body.setBodyType(sim.R.RigidBodyType.KinematicPositionBased, true);
    p.col.setSensor(true);
    const s = frameToWorld(L.p, L.q, TRUCK.SEAT_AT), f = frameToWorld([0, 0, 0], L.q, [1, 0, 0]);
    p.body.setTranslation({ x: s[0], y: s[1], z: s[2] }, true);
    p.input.yaw = yawTo(f[0], f[2]);
    sim.toast('On the printer stool: {jump} gets up', p.id);
  }
  /** Each step while p sits: {jump} (or getting hurt) gets them up and down off the truck on the driver's side. */
  seated(p, pressed) {
    const sim = this.sim, L = sim.loader.truck;
    p.prompt = 'On the printer stool   {jump}: get up';
    if (!L) { sim.players.toGround(p); return; }
    const s = frameToWorld(L.p, L.q, TRUCK.SEAT_AT);
    p.body.setNextKinematicTranslation({ x: s[0], y: s[1], z: s[2] });
    if (pressed.jump || p.inj >= INJ.HURT) {
      const out = frameToWorld([0, 0, 0], L.q, [0, 0, -1]);
      const at = sim.players.safeSpot(p, s[0], s[2], Math.atan2(out[2], out[0]), 2.0);
      sim.players.toGround(p);
      if (at) p.body.setTranslation({ x: at[0], y: at[1], z: at[2] }, true);
    }
  }

  /** Host handover (resume.js): a G.O.E. that was a player on the old host, as the world has him. */
  restore(m) {
    const slot = GOE_ID0 - m.id; if (slot < 0 || slot >= GOE_SLOTS) return null;
    const g = new Goe(this.sim, slot, m.owner || 0);
    g.radio = m.rd >= 0 && !this.radioBot(m.rd) ? m.rd : this.freeRadio();
    this.bots.set(m.id, g);
    const p = g.spawn([0, 0]);
    g.setOwner(g.owner);
    return p;
  }

  step(dt) {
    this.stepPrint(dt);
    for (const [id, g] of this.bots) { if (!this.sim.players.list.has(id)) { this.bots.delete(id); continue; } g.step(dt); }
  }
  /** Someone pressed a G.O.E.'s button (players.act). */
  switched(o, by) { const g = this.bots.get(o.id); if (g) g.switched(o, by); }

  // ---- hand-offs (D178): what a person holds, handed to any G.O.E. who is up and about, goes to the chipper ----
  /** The G.O.E. that player p, holding loose wood or a limp body, looks at within reach: {g, busy: '' or why he
   *  cannot take it}, or null. Whose he is does not matter. The ray goes through what p holds. */
  aimHand(p) {
    const sim = this.sim, gr = p.grab;
    if (!gr || p.bot || gr.chip || gr.bin !== undefined) return null;
    let piece = null;
    if (gr.bot === undefined) {
      const s = sim.world.segs.get(gr.seg);
      if (!s || sim.world.pieces.get(s.piece)?.fixed) return null;
      piece = s.piece;
    }
    const { o, d } = sim.eye(p);
    const hit = sim.rapier.castRay(new sim.R.Ray(o, d), CFG.REACH, true, undefined, undefined, undefined, p.body, (c) => {
      if (gr.bot !== undefined) return sim.colPlayer.get(c.handle) !== gr.bot;
      const s = sim.colSeg.get(c.handle); return s === undefined || sim.world.segs.get(s)?.piece !== piece;
    });
    const id = hit ? sim.colPlayer.get(hit.collider.handle) : undefined, g = id === undefined ? null : this.bots.get(id);
    if (!g || !g.p || g.p.box || g.p.fed || !sim.players.isOn(g.p) || id === gr.bot) return null;
    return { g, busy: g.busy(gr) };
  }
  /** The G.O.E. that player p, with a tether's end in hand, looks at within reach (D225): {g, busy: '' or why he
   *  cannot take it}, or null. */
  aimRope(p) {
    const sim = this.sim; if (p.bot) return null;
    const { o, d } = sim.eye(p);
    const hit = sim.rapier.castRay(new sim.R.Ray(o, d), CFG.REACH, true, undefined, undefined, undefined, p.body, (c) => !c.isSensor());
    const id = hit ? sim.colPlayer.get(hit.collider.handle) : undefined, g = id === undefined ? null : this.bots.get(id);
    if (!g || !g.p || g.p.box || g.p.fed || !sim.players.isOn(g.p)) return null;
    return { g, busy: g.towBusy() };
  }
  /** Player by hands what they hold to the G.O.E. in a (from aimHand). He takes it where it is: wood at the point
   *  they held, a body round its middle, his arms as long as the gap now (he draws it in as he goes, carryStep). */
  hand(a, by) {
    const sim = this.sim, gr = by.grab, g = a.g, p = g.p;
    if (!gr || a.busy) return;
    by.grab = null;
    const h = sim.players.hands(p, new THREE.Vector3());
    let what;
    if (gr.bot !== undefined) {
      const o = sim.players.list.get(gr.bot); if (!o) return;
      const c = o.body.translation();
      p.grab = { bot: o.id, p: [0, 0, 0], L0: Math.max(0.2, h.distanceTo(_o.set(c.x, c.y, c.z))), prev: 0 };
      o.movedBy = by.id;
      what = sim.players.name(o.id);
      g.carry = { by: by.id, t: 0, person: !o.bot, id: o.id };
    } else {
      const s = sim.world.segs.get(gr.seg), w = sim.segToWorld(s, gr.p, new THREE.Vector3());
      p.grab = { seg: s.id, p: gr.p.slice(), L0: Math.max(0.2, h.distanceTo(w)), prev: 0 };
      sim.awards.touch(s.piece, by.id);
      what = 'the wood';
      g.carry = { by: by.id, t: 0, person: false, piece: s.piece };
    }
    g.path = null; g.goalKey = ''; g.carryT = 0.5;
    sim.toast(`${sim.players.name(by.id)} handed ${what} to ${GOE_NAME}: ${g.carry.person ? 'he takes them to the chipper' : 'he takes it to the chipper'}`);
  }
  /** Who gets the credit (stickers, awards) for what G.O.E. p feeds in: whoever handed it to him, else him. */
  credit(p) { const g = this.bots.get(p.id); return g && g.carry ? g.carry.by : p.id; }
}

export class Goe {
  constructor(sim, slot, owner) { this.sim = sim; this.slot = slot; this.id = GOE_ID0 - slot; this.owner = owner; this.p = null; this.radio = -1; }

  /** Make him a player at (x, z). */
  spawn(at) {
    if (this.p) return this.p;
    this.p = this.sim.players.add(this.id, GOE_NAME, GOE_COLOR, [], true, at, this.owner);
    this.p.spawn = [at[0], this.p.spawn[1], at[1]];
    this.inp = blankInput(); this.inp.yaw = 0;
    this.path = null; this.goalKey = ''; this.planT = 0; this.stuckT = 0; this.stuckN = 0; this.from = null;
    this.grip = 1; this.restT = 0; this.wrapT = 0; this.rigT = 0; this.lowering = false;
    this.aid = null; this.passed = new Set(); this.aidT = 0;
    this.carry = null; this.carryT = 0;
    this.tree = null; this.treeT = 0; this.spot = null; this.following = false; this.fTo = null;
    return this.p;
  }
  /** A new owner: the world hears of it (his band, view/avatar.js). */
  setOwner(id) {
    this.owner = id;
    this.sim.emit({ t: 'player', id: this.id, name: GOE_NAME, color: GOE_COLOR, st: [], bot: 1, owner: id, ...(this.radio >= 0 ? { rd: this.radio } : {}) });
  }

  // ---- where things are ----
  /** The tree player o is climbing: {x, z, r, piece} at the bottom of its trunk (the lowest wood of a rooted piece,
   *  which sits at the origin, structure.js), or of the rooted piece nearest them when what they climb has come off
   *  it but is still held (D127). Looked up again every few seconds (sawing changes it). */
  treeOf(o) {
    const w = this.sim.world, s = o.cl && w.segs.get(o.cl.seg);
    if (!s) return this.tree;
    if (this.tree && this.tree.on === s.piece && this.treeT > 0) return this.tree;
    const low = new Map();
    for (const g of w.segs.values()) {
      if (!w.pieces.get(g.piece)?.fixed) continue;
      const b = low.get(g.piece); if (!b || g.a[1] < b.a[1]) low.set(g.piece, g);
    }
    let best = low.get(s.piece);
    if (!best) {
      const t = o.body.translation(); let bd = Infinity;
      for (const g of low.values()) { const d = Math.hypot(g.a[0] - t.x, g.a[2] - t.z); if (d < bd) { bd = d; best = g; } }
    }
    if (!best) return this.tree;
    const tr = { x: best.a[0], z: best.a[2], r: segRadius(best, 0), on: s.piece, piece: best.piece };
    if (!this.tree || this.tree.piece !== tr.piece) this.spot = null;
    this.tree = tr; this.treeT = 5;
    return tr;
  }
  /** His place by tree tr while it is climbed, a pace out from the bark (the device then goes on the side under the
   *  block, rope.js D125); each G.O.E. starts looking from his own side of it. */
  standSpot(tr) {
    const r = tr.r + 1.0;
    for (const a of [0.35, 0.8, -0.2, 1.3, -0.7, 1.9, 2.6, -1.4, 3.14]) {
      const b = a + this.slot * 1.6, x = tr.x + r * Math.cos(b), z = tr.z + r * Math.sin(b);
      if (this.free(x, z)) return [x, z];
    }
    return [tr.x + r, tr.z];
  }

  /** Can he stand here: ground no steeper than he can walk, and nothing but the ground (or a person) in the way. */
  free(x, z) {
    const sim = this.sim, R = sim.R, h = CFG.GOE_GRID, y0 = sim.groundY(x, z);
    for (const [dx, dz] of [[h, 0], [0, h]]) {
      const s = Math.max(Math.abs(sim.groundY(x + dx, z + dz) - y0), Math.abs(sim.groundY(x - dx, z - dz) - y0)) / h;
      if (s > Math.tan(CFG.WALK_SLOPE * 0.9)) return false;
    }
    // the capsule lifted a little off the ground, so kerbs and pavers do not count but a log or a fence does
    const shape = this.shape || (this.shape = new R.Capsule(CFG.P_HALF, CFG.P_RADIUS + 0.04));
    let hit = false;
    sim.rapier.intersectionsWithShape({ x, y: y0 + CFG.P_HALF + CFG.P_RADIUS + 0.3, z }, { x: 0, y: 0, z: 0, w: 1 }, shape, (col) => {
      if (col.handle === sim.groundCol.handle || col.isSensor() || sim.colPlayer.has(col.handle)) return true;
      hit = true; return false;
    });
    return !hit;
  }

  // ---- walking: A* on a grid over the ground ----
  /**
   * A path from where he is to any cell that goal(x, z) accepts, heading for (gx, gz). Cells are GOE_GRID square,
   * eight ways round, a diagonal only past two free sides; a climb costs extra. With no cell that goal() accepts in
   * reach, the path to the cell nearest (gx, gz) that he can reach; null when that is where he stands.
   */
  plan(gx, gz, goal) {
    const sim = this.sim, h = CFG.GOE_GRID, t = this.p.body.translation();
    const sx = Math.round(t.x / h), sz = Math.round(t.z / h), K = (i, j) => i * 100003 + j;
    const okC = new Map(), ok = (i, j) => { const k = K(i, j); let v = okC.get(k); if (v === undefined) okC.set(k, v = this.free(i * h, j * h)); return v; };
    const H = (i, j) => { const dx = Math.abs(i * h - gx), dz = Math.abs(j * h - gz); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    const open = [[H(sx, sz), 0, sx, sz]], g = new Map([[K(sx, sz), 0]]), came = new Map();
    let n = 0, near = [sx, sz], nearH = H(sx, sz);
    const back = (i, j) => {
      const out = []; let k = K(i, j), c = [i, j];
      while (c) { out.push([c[0] * h, c[1] * h]); c = came.get(k); if (c) k = K(c[0], c[1]); }
      return out.reverse();
    };
    while (open.length && n++ < CFG.GOE_SEARCH) {
      // a binary heap would be quicker; a few thousand cells a plan, a plan every few seconds, is cheap enough
      let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
      const [, gc, i, j] = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      if (gc > g.get(K(i, j))) continue;
      if (goal(i * h, j * h)) return back(i, j);
      const hc = H(i, j); if (hc < nearH) { nearH = hc; near = [i, j]; }
      const y = sim.groundY(i * h, j * h);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const a = i + di, b = j + dj;
        if (!ok(a, b) || (di && dj && (!ok(i + di, j) || !ok(i, j + dj)))) continue;
        const ng = gc + h * (di && dj ? 1.414 : 1) + 2 * Math.max(0, sim.groundY(a * h, b * h) - y);
        const k = K(a, b);
        if (ng >= (g.get(k) ?? Infinity)) continue;
        g.set(k, ng); came.set(k, [i, j]); open.push([ng + H(a, b), ng, a, b]);
      }
    }
    // No way to it found (D118): the way to the nearest place to it that he can get to, so he still goes round
    // the trunk and what lies about instead of straight at it through them. null only when he cannot move at all.
    return near[0] === sx && near[1] === sz ? null : back(near[0], near[1]);
  }

  /** Walk toward (gx, gz) until goal() holds where he stands. true once there. key: re-plan when the goal changes. */
  walkTo(key, gx, gz, goal, dt) {
    const inp = this.inp, t = this.p.body.translation();
    if (goal(t.x, t.z)) { this.path = null; return true; }
    this.planT -= dt;
    if (key !== this.goalKey || !this.path || this.planT <= 0) {
      this.goalKey = key; this.planT = CFG.GOE_REPLAN;
      this.path = this.plan(gx, gz, goal);
      if (this.path) this.path.shift();
      else this.path = [];      // boxed in where he stands: straight at it (jumping when stuck) until the next plan
    }
    while (this.path.length > 1 && Math.hypot(this.path[0][0] - t.x, this.path[0][1] - t.z) < CFG.GOE_GRID * 0.8) this.path.shift();
    const wp = this.path[0] || [gx, gz];
    inp.yaw = yawTo(wp[0] - t.x, wp[1] - t.z); inp.pitch = -0.15; inp.my = 1;
    // stuck (a log, a kerb): jump, and after a few tries look for another way
    this.stuckT += dt;
    if (!this.from) this.from = [t.x, t.z];
    if (this.stuckT > 1) {
      if (Math.hypot(t.x - this.from[0], t.z - this.from[1]) < 0.3) { inp.c.jump++; if (++this.stuckN > 2) { this.planT = 0; this.stuckN = 0; } }
      else this.stuckN = 0;
      this.stuckT = 0; this.from = [t.x, t.z];
    }
    return false;
  }

  /** Look at world point q from his eyes. */
  look(q) {
    const t = this.p.body.translation(), dx = q.x - t.x, dy = q.y - t.y - CFG.EYE, dz = q.z - t.z;
    this.inp.yaw = yawTo(dx, dz); this.inp.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  }

  // ---- each tick, before the players move ----
  step(dt) {
    const p = this.p; if (!p || !this.sim.players.list.has(this.id)) return;
    const sim = this.sim, w = sim.world, r = w.rope, rope = sim.rope, inp = this.inp;
    inp.mx = inp.my = 0; inp.rt = inp.lt = 0;
    if (this.rigT > 0) this.rigT -= dt;
    if (this.wrapT > 0) this.wrapT -= dt;
    if (this.treeT > 0) this.treeT -= dt;
    sim.players.setInput(this.id, inp);
    if (p.fed) { this.aid = null; return; }     // on a chipper's winch or in its rollers: nothing he does any more (D175)
    // his owner left the game: he switches himself off (switched on again by hand, he works for whoever did it)
    const own = sim.players.list.get(this.owner);
    if (!own || own.bot) {
      if (sim.players.isOn(p)) { sim.players.setPower(p, false); sim.toast(`${GOE_NAME} switched himself off: nobody to work for`); }
      this.aid = null;
      return;
    }
    // a person down: off to help them, switching himself on for it if he is off
    const down = this.aid ? null : this.downed();
    if (down && !this.aid) {
      this.aid = { id: down.id, woke: !sim.players.isOn(p) };
      if (this.aid.woke) { sim.players.setPower(p, true); sim.toast(`${GOE_NAME} switched himself on to help ${sim.players.name(down.id)}`); }
    }
    if (p.box) return;                 // limp (off, down) or getting up first: players.riseStep
    if (p.inj >= INJ.DOWN || p.shakenT > 0) return;
    // carrying something handed to him (D178): a person he brings to the chipper first (its salads are there);
    // anything else he puts down when someone is down, and goes to help
    if (this.carry) {
      if (this.aid && !this.carry.person) {
        p.grab = null; this.carry = null; this.path = null;
        sim.toast(`${GOE_NAME} put down what he was carrying to help ${sim.players.name(this.aid.id)}`);
      } else if (this.carryStep(dt)) return;
    }
    // pulling a tether rope he was handed (D225); someone down comes first: he lets go to help
    if (this.tow) {
      const tt = sim.water.carried(this.id);
      if (!tt || !tt.e.g) this.tow = null;
      else if (this.aid) { sim.water.hang(tt, `${GOE_NAME} let go of the tether rope to help ${sim.players.name(this.aid.id)}`); this.tow = null; }
      else { this.towStep(tt); return; }
    }
    if (this.aid && this.aidStep(dt)) return;

    // the wood on the knot: is it off the tree, and lying still?
    const aSeg = r.state === 2 && !r.anchor.chip ? w.segs.get(r.anchor.seg) : null;
    const loose = !!aSeg && !sim.structure.isHeld(aSeg.piece);
    if (loose) {
      const b = sim.bodies.get(aSeg.piece), v = b.linvel(), av = b.angvel();
      const still = Math.hypot(v.x, v.y, v.z) < CFG.GOE_REST_V && Math.hypot(av.x, av.y, av.z) < 2 * CFG.GOE_REST_V && rope.T < 0.5 * b.mass() * CFG.GRAVITY;
      this.restT = still ? this.restT + dt : 0;
    } else this.restT = 0;
    const atRest = loose && this.restT >= CFG.GOE_REST_T;

    if (p.mode === MODE.ROPE) { this.onTail(dt, aSeg, loose, atRest); return; }
    this.lowering = false; this.grip = 1;

    // the knot to untie: walk to where he can see it within reach, look at it, {rig}
    if (atRest) {
      const q = rope.node(r.anchor);
      const goal = (x, z) => this.canReach(x, z, q, aSeg.piece);
      if (this.walkTo('knot', q.x, q.z, goal, dt)) {
        this.look(q);
        if (this.rigT <= 0 && rope.prompt(p, sim.aim(p)).includes('untie')) { inp.c.rig++; this.rigT = 0.5; }
      }
      return;
    }
    // his owner up a tree, a block hung and nobody on the tail: take it
    const climbing = own.mode === MODE.CLIMB;
    if (climbing && r.state >= 1 && rope.holder < 0 && !rope.fed() && !atRest) {
      const dv = rope.node(r.device), range = CFG.DEVICE_RANGE - 0.6;
      if (this.walkTo('tail', dv.x, dv.z, (x, z) => Math.hypot(x - dv.x, z - dv.z) < range && this.free(x, z), dt) && rope.nearDevice(p)) {
        // {rig} takes the tail only while no wood in reach offers a rigging action: look where there is none
        if (this.lookClear() && this.rigT <= 0) { inp.c.rig++; this.rigT = 0.3; }
      }
      return;
    }
    // his owner up a tree: wait by it, facing it
    if (climbing) {
      const tr = this.treeOf(own);
      if (tr) {
        const sp = this.spot || (this.spot = this.standSpot(tr));
        this.following = false;
        if (this.walkTo('stand' + tr.piece, sp[0], sp[1], (x, z) => Math.hypot(x - sp[0], z - sp[1]) < 0.6, dt)) {
          const t = p.body.translation();
          inp.yaw = yawTo(tr.x - t.x, tr.z - t.z);
          inp.pitch = r.state >= 1 ? this.pitchTo(rope.node(r.block)) : this.pitchTo(own.body.translation());
        }
        return;
      }
    }
    // otherwise: follow his owner about, keeping a few paces off, and face them
    this.spot = null;
    const ot = own.body.translation(), t = p.body.translation(), d = Math.hypot(ot.x - t.x, ot.z - t.z);
    if (d > CFG.GOE_FOLLOW_FAR) this.following = true;
    if (this.following) {
      // they keep moving: a fresh path once they are a metre from where the last one was headed
      if (this.fTo && Math.hypot(ot.x - this.fTo[0], ot.z - this.fTo[1]) > 1) this.planT = 0;
      if (this.planT <= 0) this.fTo = [ot.x, ot.z];
      const goal = (x, z) => Math.hypot(x - ot.x, z - ot.z) < CFG.GOE_FOLLOW_NEAR && this.free(x, z);
      if (this.walkTo('follow', ot.x, ot.z, goal, dt)) this.following = false;
    } else {
      this.path = null; this.goalKey = '';
      this.look(_d.set(ot.x, ot.y + CFG.EYE - 0.1, ot.z));
    }
  }

  // ---- first aid (D118) ----
  /** The nearest person down that he can get to (on the ground or the tail, not up the tree), with a salad to be had. */
  downed() {
    const sim = this.sim, t = this.p.body.translation();
    for (const id of [...this.passed]) { const o = sim.players.list.get(id); if (!o || o.inj < INJ.DOWN) this.passed.delete(id); }
    if (!this.p.held && !this.rack()) return null;
    let best = null, bd = Infinity;
    for (const o of sim.players.list.values()) {
      if (o.bot || o.inj < INJ.DOWN || o.mode === MODE.CLIMB || this.passed.has(o.id)) continue;
      const b = o.body.translation(), d = Math.hypot(b.x - t.x, b.z - t.z);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }
  /** The nearest working chipper's salad rack: {u, c: its middle in the world}, or null. */
  rack() {
    const t = this.p.body.translation(); let best = null, bd = Infinity;
    for (const u of this.sim.chipper.units) {
      if (!u.body) continue;
      const c = u.toWorld(SHAPE.RACK.c, new THREE.Vector3()), d = Math.hypot(c.x - t.x, c.z - t.z);
      if (d < bd) { bd = d; best = { u, c }; }
    }
    return best;
  }
  /** Someone pressed his button (players.act): switched off by hand, he drops what he was doing for whoever is down. */
  switched(p, by) {
    if (p !== this.p) return;
    const on = this.sim.players.isOn(p);
    if (!on && this.aid) { this.passed.add(this.aid.id); this.aid = null; }
    if (!on) { this.path = null; this.carry = null; }
    // switched on with nobody to work for: he works for whoever did it (D134)
    const own = this.sim.players.list.get(this.owner);
    if (on && (!own || own.bot) && by && !by.bot) { this.setOwner(by.id); this.sim.toast(`${GOE_NAME} works for ${this.sim.players.name(by.id)} now`); }
  }
  /** One tick of helping the person in this.aid. true while that is what he is doing. */
  aidStep(dt) {
    const sim = this.sim, p = this.p, inp = this.inp, a = this.aid, o = sim.players.list.get(a.id);
    if (this.aidT > 0) this.aidT -= dt;
    if (!o || o.inj < INJ.DOWN || o.mode === MODE.CLIMB) {
      // up again (his salad, or anyone's): back to work, or back off if he woke himself for it
      this.aid = null; this.path = null;
      if (a.woke) { sim.players.setPower(p, false); sim.toast(`${GOE_NAME} switched himself back off`); return true; }
      return false;
    }
    if (p.mode === MODE.ROPE) { if (this.aidT <= 0) { inp.c.interact++; this.aidT = 0.3; } return true; }   // tie off first
    if (!p.held) {
      const rk = this.rack();
      if (!rk) { this.passed.add(a.id); this.aid = null; return false; }        // no chipper left to take one from
      const c = rk.c, goal = (x, z) => Math.hypot(x - c.x, z - c.z) < CFG.REACH - 1.0 && this.free(x, z);
      if (this.walkTo('rack', c.x, c.z, goal, dt)) {
        this.look(c);
        const ca = sim.chipper.aim(p);
        if (ca && ca.rack && ca.dist < CFG.REACH && this.aidT <= 0) { inp.c.interact++; this.aidT = 0.3; }
      }
      return true;
    }
    const b = o.body.translation();
    const goal = (x, z) => { const d = Math.hypot(x - b.x, z - b.z); return d < CFG.REACH - 1.1 && d > 0.6 && this.free(x, z); };
    if (this.walkTo('aid' + o.id, b.x, b.z, goal, dt)) {
      this.look(_o.set(b.x, b.y, b.z));
      if (sim.players.aimPlayer(p) === o && this.aidT <= 0) { inp.c.interact++; this.aidT = 0.3; }
    }
    return true;
  }

  // ---- pulling a tether rope he was handed (D225) ----
  /** Why he cannot take a tether's end now ('' when he can). */
  towBusy() {
    const sim = this.sim, p = this.p;
    if (this.aid) return 'is busy helping someone';
    if (p.grab || this.carry || sim.water.carried(this.id)) return 'has his hands full';
    if (p.mode !== MODE.GROUND) return p.mode === MODE.ROPE ? 'is busy on the rope' : 'is busy';
    if (p.inj >= INJ.DOWN || p.shakenT > 0) return 'is shaken';
    const own = sim.players.list.get(this.owner);
    if (!own || own.bot) return 'has nobody to work for';
    return '';
  }
  /** Handed tether t by player by: which way is straight away from the trunk its knot is on (level), and from where. */
  startTow(t, by) {
    const sim = this.sim, w = sim.world, me = this.p.body.translation(), K = sim.water.knot(t, new THREE.Vector3());
    // the trunk: the bottom of the rooted wood the knot is on, else of the nearest rooted wood (a limb already off)
    const ks = w.segs.get(t.seg), kp = ks && w.pieces.get(ks.piece);
    let base = null;
    if (kp && kp.fixed) { for (const s of w.segsOf(kp.id)) if (s.parent < 0) { base = s.a; break; } }
    else {
      let bd = Infinity;
      for (const pc of w.pieces.values()) {
        if (!pc.fixed) continue;
        for (const s of w.segsOf(pc.id)) if (s.parent < 0) { const d = Math.hypot(s.a[0] - K.x, s.a[2] - K.z); if (d < bd) { bd = d; base = s.a; } }
      }
    }
    const B = base ? [base[0], base[2]] : [K.x, K.z];
    // away from the trunk through the knot; a knot on the trunk itself (or no trunk): away through where he stands
    let dx = K.x - B[0], dz = K.z - B[1];
    if (Math.hypot(dx, dz) < 0.3) { dx = me.x - B[0]; dz = me.z - B[1]; }
    const l = Math.hypot(dx, dz) || 1;
    this.tow = { t: t.id, by, B, d: [dx / l, dz / l] };
    this.carry = null; this.path = null;
  }
  /** One tick of pulling. First, with the rope running free through his hands, he walks onto the line out from the
   *  trunk through the knot, at least GOE_TOW_IN past the knot; there he grips it. Then he walks on out along that line
   *  (steering back onto it), facing out, until GOE_TOW_D from the trunk, and stands holding there. His legs do the
   *  pulling (players.js: LEG_FORCE), so he stops where the rope holds him. */
  towStep(tt) {
    const sim = this.sim, inp = this.inp, c = this.tow, t = this.p.body.translation();
    const rx = t.x - c.B[0], rz = t.z - c.B[1], s = rx * c.d[0] + rz * c.d[1];
    if (!c.set) {
      if (c.r === undefined) { const K = sim.water.knot(tt, _o), kr = K ? (K.x - c.B[0]) * c.d[0] + (K.z - c.B[1]) * c.d[1] : 0; c.r = Math.max(s, kr + CFG.GOE_TOW_IN); }
      const gx = c.B[0] + c.d[0] * c.r, gz = c.B[1] + c.d[1] * c.r;
      if (Math.hypot(gx - t.x, gz - t.z) > 0.4) {
        if (!this.walkTo('tow', gx, gz, (x, z) => Math.hypot(x - gx, z - gz) < 0.35, CFG.TICK)) return;
      }
      c.set = true; this.path = null; sim.water.grip(tt);
    }
    const ax = c.B[0] + c.d[0] * (Math.max(0, s) + 2), az = c.B[1] + c.d[1] * (Math.max(0, s) + 2);
    inp.yaw = yawTo(ax - t.x, az - t.z); inp.pitch = 0;
    inp.my = s < CFG.GOE_TOW_D ? 1 : 0;
  }

  // ---- carrying what he was handed to the chipper (D178) ----
  /** Why he cannot take gr (a player's grab) now ('' when he can), for the prompt of whoever holds it out to him. */
  busy(gr) {
    const sim = this.sim, p = this.p, o = gr && gr.bot !== undefined ? sim.players.list.get(gr.bot) : null;
    if (this.aid && !(o && !o.bot)) return 'is busy helping someone';     // (a person down he takes: first aid is at the chipper)
    if (p.grab) return 'has his hands full';
    if (p.mode !== MODE.GROUND) return p.mode === MODE.ROPE ? 'is busy on the rope' : 'is busy';
    if (p.inj >= INJ.DOWN || p.shakenT > 0) return 'is shaken';
    const own = sim.players.list.get(this.owner);
    if (!own || own.bot) return 'has nobody to work for';
    if (!sim.chipper.units.some((u) => u.body)) return 'has no chipper to take it to';
    return '';
  }
  /** One tick of taking what he holds to the nearest working chipper: wood and G.O.E.s go in (the same {interact}
   *  anyone presses there), a person is set down beside it, by its salads. true while that is what he is doing. */
  carryStep(dt) {
    const sim = this.sim, p = this.p, inp = this.inp, c = this.carry, g = p.grab;
    if (this.carryT > 0) this.carryT -= dt;
    c.t += dt;
    if (!g) {
      // empty hands: fed in, set down where he meant to, gone, or up and about again: done. Forced out of his hands
      // (pulled away, knocked off): he goes back to it, picks it up and tries again (owner, D179)
      const o = c.id !== undefined ? sim.players.list.get(c.id) : null;
      const done = c.released || (c.id !== undefined ? !o || o.fed || !o.box || o.rise
        : !sim.world.pieces.has(c.piece) || sim.world.pieces.get(c.piece).fixed || sim.chipper.units.some((u) => u.feeding.has(c.piece)));
      if (done || c.t > CFG.GOE_CARRY_MAX) { this.carry = null; this.path = null; return false; }
      if (!c.lost) { c.lost = true; sim.toast(`${GOE_NAME} lost his hold: he goes back to pick ${o && !o.bot ? 'them' : 'it'} up`); }
      return this.regrab(dt, o);
    }
    if (c.lost) { c.lost = false; this.path = null; }
    const drop = (msg) => { p.grab = null; this.carry = null; this.path = null; if (msg) sim.toast(msg); return false; };
    const t = p.body.translation();
    let u = null, bd = Infinity;
    for (const x of sim.chipper.units) {
      if (!x.body) continue;
      const I = x.infeed(_o), d = Math.hypot(I.x - t.x, I.z - t.z);
      if (d < bd) { bd = d; u = x; }
    }
    if (!u) return drop(`${GOE_NAME} put it down: there is no chipper to take it to`);
    if (c.t > CFG.GOE_CARRY_MAX) return drop(`${GOE_NAME} could not get it to the chipper and put it down`);
    // his arms draw it in to a carrying length as he goes (the same arms as anyone's, players.grabStep)
    g.L0 = Math.max(CFG.GOE_CARRY_L, g.L0 - CFG.GOE_REEL * dt);
    const held = g.bot !== undefined ? sim.players.list.get(g.bot) : null;
    const press = () => { if (this.carryT <= 0) { inp.c.interact++; this.carryT = 0.5; } };
    if (c.person) {
      // a person: set down beside the chipper, by its salad rack (then his first aid takes over, D118)
      const R = u.toWorld(SHAPE.RACK.c, _d), rx = R.x, rz = R.z;
      const goal = (x, z) => Math.hypot(x - rx, z - rz) < CFG.REACH - 1.0 && this.free(x, z);
      if (this.walkTo('carry', rx, rz, goal, dt)) { this.look(_d.set(rx, R.y, rz)); if (this.carryT <= 0) c.released = true; press(); }   // {interact} lets go
      return true;
    }
    // a G.O.E. goes in once his middle is near enough the mouth, wherever he is on the way (players.act, D169)
    if (held && sim.chipper.mouthNear(held.body.translation(), CFG.CHIP_BOT_R) === u) { press(); return true; }
    // a place to stand at the hopper: behind its mouth for a G.O.E. (he must come near it), beside it for wood
    const spots = held ? [[-2.7, 0], [-2.75, 0.8], [-2.75, -0.8]] : [[-2.75, 0.8], [-2.75, -0.8], [-2.7, 0]];
    let sp = null, sd = Infinity;
    for (const [lx, lz] of spots) {
      const q = u.toWorld([lx, -SHAPE.BODY_Y, lz], _d), d = Math.hypot(q.x - t.x, q.z - t.z);
      if (d + (held ? 0 : 0.5) < sd && this.free(q.x, q.z)) { sd = d; sp = [q.x, q.z]; if (held) break; }
    }
    if (!sp) { const q = u.toWorld([-2.7, -SHAPE.BODY_Y, 0], _d); sp = [q.x, q.z]; sd = Math.hypot(q.x - t.x, q.z - t.z); }
    const there = this.walkTo('carry', sp[0], sp[1], (x, z) => Math.hypot(x - sp[0], z - sp[1]) < 0.45, dt) || sd < 0.8;
    if (there && !held) {
      // wood: look into the hopper and {interact} feeds it, as for anyone
      inp.my = 0; this.path = null;
      this.look(u.toWorld([-1.9, 0.1, 0], _d));
      const ca = sim.chipper.aim(p);
      if (ca && ca.u === u && ca.dist < CFG.REACH) press();
    } else if (there) {
      // a G.O.E. still too far from the mouth: step in toward it (his arms bring him along)
      const I = u.infeed(_d); inp.yaw = yawTo(I.x - t.x, I.z - t.z); inp.my = 0.5;
    }
    return true;
  }

  /** Walk back to what was forced out of his hands (body o, or the wood of this.carry.piece), look at it and take
   *  hold again with {interact}, as anyone grabs it (players.act). true: that is what he is doing. */
  regrab(dt, o) {
    const sim = this.sim, p = this.p, c = this.carry, t = p.body.translation();
    let q = null;
    if (o) { const b = o.body.translation(); q = _o.set(b.x, b.y, b.z); }
    else {
      // the middle of its segment nearest him
      let bd = Infinity;
      for (const s of sim.world.segsOf(c.piece)) {
        const w = sim.segToWorld(s, [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2, (s.a[2] + s.b[2]) / 2], _d), d = Math.hypot(w.x - t.x, w.z - t.z);
        if (d < bd) { bd = d; q = _o.copy(w); }
      }
      if (!q) { this.carry = null; return false; }
    }
    const qx = q.x, qz = q.z;
    const goal = (x, z) => { const d = Math.hypot(x - qx, z - qz); return d < CFG.REACH - 1.0 && d > 0.5 && this.free(x, z); };
    if (!this.walkTo('regrab', qx, qz, goal, dt)) return true;
    this.look(q);
    if (this.carryT > 0) return true;
    let ok = false;
    if (o) { const a = sim.players.aimBot(p); ok = !!a && a.o === o && !a.button; }
    else { const a = sim.aim(p); ok = !!a && a.dist < CFG.REACH && sim.world.segs.get(a.seg)?.piece === c.piece; }
    if (ok) { this.inp.c.interact++; this.carryT = 0.5; }
    return true;
  }

  pitchTo(q) { const t = this.p.body.translation(); return Math.atan2(q.y - t.y - CFG.EYE, Math.hypot(q.x - t.x, q.z - t.z)); }

  /** From a cell at (x, z), would his eyes see the knot q on its wood, within reach? */
  canReach(x, z, q, piece) {
    const sim = this.sim, y = sim.groundY(x, z) + CFG.P_HALF + CFG.P_RADIUS + CFG.EYE;
    _o.set(x, y, z); _d.copy(q).sub(_o); const L = _d.length();
    if (L > CFG.REACH - 0.2 || Math.hypot(q.x - x, q.z - z) < 0.5) return false;
    _d.divideScalar(L);
    const hit = sim.ray(_o, _d, CFG.REACH, this.p.body);
    return !!hit && hit.point.distanceTo(q) < 0.6 && !!this.free(x, z);
  }

  /** Point his eyes where no wood is in reach (down at his feet, out from the tree, or up), so {rig} means the tail. */
  lookClear() {
    const sim = this.sim, t = this.p.body.translation(), out = yawTo(t.x, t.z);
    for (const [yaw, pitch] of [[out, -1.2], [out, 0], [out + 1.5, 0], [out - 1.5, 0], [out, 1.3]]) {
      const cp = Math.cos(pitch);
      _o.set(t.x, t.y + CFG.EYE, t.z); _d.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
      if (!sim.ray(_o, _d, CFG.REACH + 0.5, this.p.body)) {
        const ok = Math.abs(this.inp.yaw - yaw) < 1e-6 && Math.abs(this.inp.pitch - pitch) < 1e-6;
        this.inp.yaw = yaw; this.inp.pitch = pitch;
        return ok;                     // pressed only once players.js has seen him look there
      }
    }
    return false;
  }

  /** On the tail: wraps up once the knot is tied, ease it down once its wood is off the tree, tie off once it is still. */
  onTail(dt, aSeg, loose, atRest) {
    const sim = this.sim, w = sim.world, r = w.rope, rope = sim.rope, inp = this.inp;
    if (r.state >= 1) inp.pitch = this.pitchTo(rope.node(r.block));
    const t = this.p.body.translation(); inp.yaw = yawTo(-t.x, -t.z);
    if (rope.fed() || atRest) { inp.c.interact++; this.lowering = false; return; }     // tied off (and, at rest, off to untie it)
    if (r.state === 2 && !loose) {
      if (rope.wraps < CFG.WRAPS_MAX) inp.c.wrapUp++;
      this.grip = 1; this.lowering = false;
    } else if (loose) {
      // riding the tension: the grip is eased until the rope runs at about GOE_LOWER_V, firmed up when it runs faster
      this.lowering = true;
      const run = rope.run || 0, T = rope.T;
      if (T > 20) {
        const e = run - CFG.GOE_LOWER_V;
        this.grip += (e > 0 ? 3 : 1.5) * e * dt;
        this.grip = Math.min(1, Math.max(0, this.grip));
        // let go to nothing and the wraps still hold the wood up (light wood): a wrap off
        if (this.grip <= 0.01 && run < 0.05 && T > 0.6 * sim.bodies.get(aSeg.piece).mass() * CFG.GRAVITY && rope.wraps > 0 && this.wrapT <= 0) { inp.c.wrapDn++; this.wrapT = 1; }
      }
    } else this.grip = 1;
    inp.rt = 1 - this.grip;
  }
}
