// Host-only simulation. Owns the Rapier world. Decides everything; tells the
// world model what happened through emit(event). See docs/DESIGN.md 1.3.

import RAPIER from '../../vendor/rapier/rapier.mjs';
import * as THREE from '../../vendor/three/three.module.js';
import { CFG } from '../config.js';
import { segLen, segAxis, segMass, segParam, segRadius, lerp3, cleanChat } from '../model/world.js';
import { layout, bundleBasis, isGone } from '../model/fibres.js';
import { hullsOf } from '../model/shape.js';
import { generateTree, treeShape } from '../model/treegen.js';
import { markOn, standSegs, trunkOf, MAIL } from '../model/stands.js';
import { obstacles, pruneCuts, applyCuts } from '../model/prune.js';
import { Stands } from './stands.js';
import { frameApply, frameDir, frameInverse } from '../model/flex.js';
import { Players } from './players.js';
import { Rope } from './rope.js';
import { Structure } from './structure.js';
import { Pavers } from './pavers.js';
import { Divots } from './divots.js';
import { Pipes } from './pipes.js';
import { Damage } from './damage.js';
import { Chippers } from './chipper.js';
import { Bins } from './bin.js';
import { Builds } from './builds.js';
import { Ground } from './ground.js';
import { Awards } from './awards.js';
import { Lines } from './lines.js';
import { Goes } from './goe.js';
import { Loader } from './loader.js';
import { Drones } from './drones.js';
import { Water } from './water.js';
import { CHIPPER_BODY_ID } from '../model/chipper.js';
import { terrainSpec, groundY, groundN } from '../model/terrain.js';

export const PLAYER_BODY_ID = 60000;   // snapshot ids >= this are players
const Y = new THREE.Vector3(0, 1, 0);
const _ca = new THREE.Vector3(), _cb = new THREE.Vector3(), _cq = new THREE.Vector3();
const NONE = [];
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

export class Sim {
  /**
   * opts.tree = false: start with no wood (the test harness builds its own with a `tree` event); the ground
   * then stays flat when it grows a tree, unless opts.terrain = true.
   */
  static async create(world, opts = {}) {
    await RAPIER.init();
    return new Sim(world, opts);
  }

  constructor(world, opts = {}) {
    this.R = RAPIER;
    this.world = world;
    this.tick = 0;
    this.days = CFG.DAY_START;        // the clock: days since the first midnight (view/sky.js draws the sun and moon from it)
    this.cloud = 0.25; this.cloudTo = 0.25; this.cloudNext = this.days;   // cloud cover now, where it is heading, and when it picks again
    this.outbox = [];                 // events waiting to go to clients
    this.cost = { n: 0, ms: 0, max: 0, wood: 0, rapier: 0 };   // what the steps took since the load readout last looked (sim/load.js)
    this.rapier = new RAPIER.World({ x: 0, y: -CFG.GRAVITY, z: 0 });
    this.rapier.timestep = CFG.TICK;
    this.eq = new RAPIER.EventQueue(true);
    this.bodies = new Map();          // piece id -> RigidBody
    this.segCol = new Map();          // seg id -> its first Collider (any one of them: for what needs only one)
    this.segCols = new Map();         // seg id -> [Collider]: every hull of its wood (model/shape.js, D197)
    this.reshape = new Map();         // seg id -> tick its wood's shape changed (a cut): its hulls are made again soon
    this.colSeg = new Map();          // collider handle -> seg id
    this.colPlayer = new Map();       // collider handle -> player id
    this.born = new Map();            // piece id -> tick created
    this.colBase = new Map();         // seg id -> [{c, q0, t, at}]: each hull's unbent centre and turn (a cylinder's: its axis), where along the segment, and where it was last put
    this.loads = [];                  // this tick's point loads on rooted pieces: {seg, p:[3], f:[3]}
    this.movePush = [];               // this tick's pushes on loose wood, the same way (structure.movingStep, D194)
    this.contactRaw = new Map();      // seg id -> [fx,fy,fz] from last rapier step
    this.contactF = new Map();        // filtered

    this.flat = opts.terrain === undefined ? opts.tree === false : !opts.terrain;
    this.groundCol = null;
    this.solid = new Ground(this);    // wood that ends up inside the ground is pushed back out
    this.makeGround();

    // wood still joined by a live fibre bundle must not also collide across that joint
    const noHit = (c1, c2) => {
      const s1 = this.colSeg.get(c1), s2 = this.colSeg.get(c2);
      if (this.chipper.noHit(c1, s2) || this.chipper.noHit(c2, s1)) return true;     // wood being fed passes into the chipper
      if (this.chipper.noHitBot(c1, c2) || this.chipper.noHitBot(c2, c1)) return true;   // ...and so does a G.O.E. on its winch (D175)
      if (s1 === undefined || s2 === undefined) return false;
      if (this.structure.inside.get(s1)?.has(s2)) return true;     // one was inside the other when they came apart (D127)
      const a = this.world.segs.get(s1), b = this.world.segs.get(s2), nh = this.structure.noHit;
      if (!a || !b) return false;
      const ro = this.structure.rootOf;
      return !!(nh.get(s1)?.has(b.piece) || nh.get(s2)?.has(a.piece) || ro.get(s1) === b.piece || ro.get(s2) === a.piece);
    };
    this.hooks = {
      filterContactPair: (c1, c2) => (noHit(c1, c2) ? null : RAPIER.SolverFlags.COMPUTE_IMPULSE),
      filterIntersectionPair: () => true,
    };
    world.on((ev, info) => this.onEvent(ev, info));
    this.players = new Players(this);
    this.pavers = new Pavers(this);   // needs the ground collider and nothing else yet
    this.pipes = new Pipes(this);     // buried water and gas lines, the metal detector, yard flags (D218)
    this.divots = new Divots(this);   // holes wood digs landing hard (D209): reads what pavers saw touch the ground
    this.rope = new Rope(this);
    this.structure = new Structure(this);
    this.chipper = new Chippers(this); // all the chippers; the first one's body is made by the first 'chipper' event (grow)
    this.bins = new Bins(this);        // the chip bins by the chipper; made by the 'bins' event (grow)
    this.damage = new Damage(this);
    this.builds = new Builds(this);    // the shed; its bodies are made by the 'builds' event (grow)
    this.stands = new Stands(this);    // the other trees in the yards while dormant; made by the 'stands' event (grow)
    this.awards = new Awards(this);   // stickers for the crew (D105)
    this.lines = new Lines(this);     // the power lines; made by the 'lines' event (grow)
    this.drones = new Drones(this);   // the camera drones' cases, and what the drones touch (D146)
    this.loader = new Loader(this);   // the grapple loader and the log truck; made by the 'loader' event (grow)
    this.water = new Water(this);     // tether ropes, water bags, street hydrants and fire hoses (D187, D202)
    this.goe = new Goes(this);        // the groundbots: printed on the log truck when someone presses its button (D167)
    this.onLoads = null;              // optional fn(dt), called each tick where point loads go in (test harness)
    this.pushes = new Map();          // body -> [Fx,Fy,Fz,Tx,Ty,Tz]: forces on loose wood for the coming step (applyForce, D184)

    if (opts.tree !== false) this.grow();
  }

  grow() {
    const plan = this.builds.plan();      // the yards round the tree: the ground is made with the level pads they ask for
    this.emit({ t: 'terrain', spec: this.flat ? null : terrainSpec(CFG, plan.pads, plan.streets), seed: this.flat ? '' : String(CFG.WORLD_SEED || '') });   // seed: the world's word, shown in the Tab menu
    this.pavers.lay(plan.areas, plan.streets); this.builds.place();
    // (the engine tests' flat ground: the chipper by the old paved circle, no bins; otherwise both in the street, below)
    if (this.flat) { this.chipper.place(false, plan.chipper); this.emit({ t: 'bins', list: [] }); }
    // the other trees, then the utility poles (stands of kind 1), and the lines between them and to the houses
    const poles = plan.poles || [], mails = this.builds.mails || [];
    if (plan.trees.length || poles.length || mails.length) this.emit({ t: 'stands', ...this.standList(plan.trees, poles, mails) });
    this.lines.place(plan, plan.trees.length);
    this.pipes.plan = plan;               // (the houses' specs, for their service lines: laid out once the hydrants are up)
    let segs = generateTree(CFG.TREE_SEED, () => this.world.newId());
    if (!this.flat) segs = this.prune(segs);
    // the job tree is marked with an orange X, sprayed on the side facing its street (not on flat ground: the engine tests)
    this.emit({ t: 'tree', piece: this.world.newId(), segs, mark: this.flat ? undefined : markOn(segs, CFG.MARK_HEIGHT, plan.front) });
    // the budget goes by the lots' width for the yard density (each lot is that within 15%), so it does not jump about
    // from seed to seed
    const d = Math.min(1, Math.max(0, CFG.YARD_DENSITY));
    const street = this.loader.place(plan);   // the loader and the log truck in the street in front of the lot (not on flat ground)
    if (!this.flat) { this.chipper.place(false, street ? { x: street.x, z: street.z, yaw: street.yaw } : plan.chipper); this.bins.place(); }   // ... and the chipper and its bin
    this.damage.job(this.flat ? 0 : CFG.YARD_LOT_MAX + (CFG.YARD_LOT_MIN - CFG.YARD_LOT_MAX) * d);
    if (!this.flat) this.awards.begin();   // (not in the engine tests: the job id is random, and FM-21 wants the same events twice)
  }

  /**
   * Pruning at planting (model/prune.js, D113): every branch that grows into a build, a power line, another
   * trunk or the ground is cut off. The other trees' cuts go out in a 'prune' event; the job tree's segments
   * (segs) come back without theirs.
   */
  prune(segs) {
    const w = this.world, jt = trunkOf(segs);
    const O = obstacles(w, jt.map((g) => ({ a: g.a, b: g.b, r: Math.max(g.r0, g.r1), own: 'job' })));
    const cuts = [];
    if (w.stands) w.stands.list.forEach((st, i) => {
      if (st.k) return;                                         // a pole or a mailbox post has no branches
      let n = 0;
      const c = pruneCuts(standSegs(w.stands, st, () => ++n), O, i);
      if (c.length) cuts.push([i, c]);
    });
    if (cuts.length) this.emit({ t: 'prune', cut: cuts });
    return applyCuts(segs, pruneCuts(segs, O, 'job'));
  }

  /** The 'stands' event for the planned trees: each stands on the lowest ground round its trunk, so it never floats. */
  standList(trees, poles = [], mails = []) {
    const g = treeShape({ pitch: CFG.YARD_TREES_PITCH, lean: -1, leanAz: -1 });   // the menu's lean is for the job tree
    delete g.h; delete g.d;
    const low = (x, z, d) => { let y = Infinity; for (let k = 0; k < 8; k++) y = Math.min(y, this.groundY(x + Math.cos(k * Math.PI / 4) * d / 2, z + Math.sin(k * Math.PI / 4) * d / 2)); return y - CFG.ROOT_SINK; };
    const list = trees.map(([x, z, seed, h, d]) => [x, +low(x, z, d).toFixed(4), z, seed, h, d]);
    // a pole stands POLE_HEIGHT above the ground at its middle
    const d = CFG.POLE_DIAMETER;
    for (const [x, z] of poles) { const y = low(x, z, d); list.push([x, +y.toFixed(4), z, 0, +(CFG.POLE_HEIGHT + this.groundY(x, z) - y).toFixed(4), d, 1]); }
    // a mailbox post: MAIL.SINK into the ground under its foot, so its arm is where its box was put up (D212)
    for (const m of mails) list.push([m.x, +(m.y - MAIL.SINK).toFixed(4), m.z, 0, MAIL.SINK + MAIL.H, MAIL.POST, 2, m.a, m.num, m.id]);
    return { g, list };
  }

  // ---- the ground ----
  /** Height of the ground at world (x, z), m. */
  groundY(x, z) { return groundY(this.world.terrain, x, z); }
  /** Upward unit normal of the ground at world (x, z), [3]. */
  groundN(x, z) { return groundN(this.world.terrain, x, z); }

  /**
   * A dynamic body's description. On terrain the ground is a surface with nothing under it (a heightfield),
   * not a 1 m slab, so a fast thin piece could pass through it in one step: every moving body looks
   * TERRAIN_CCD ahead for contacts (Rapier's soft CCD). Flat ground keeps the slab and needs none.
   */
  dynamic() { return RAPIER.RigidBodyDesc.dynamic().setSoftCcdPrediction(this.ccd()); }
  ccd() { return this.world.terrain ? CFG.TERRAIN_CCD : 0; }

  /** The ground collider for world.terrain: a heightfield, or a slab with its top at y = 0 when flat. */
  makeGround() {
    const R = RAPIER, t = this.world.terrain;
    if (this.groundCol) this.rapier.removeCollider(this.groundCol, false);
    let g;
    if (!t) g = R.ColliderDesc.cuboid(200, 0.5, 200).setTranslation(0, -0.5, 0);
    // (no FIX_INTERNAL_EDGES: with it, thin rods slid through the crease at the foot of a ledge)
    else g = R.ColliderDesc.heightfield(t.n, t.n, t.h, { x: t.n * t.cell, y: 1, z: t.n * t.cell });
    this.groundCol = this.rapier.createCollider(g.setFriction(0.9));
    this.solid.onGround(this.groundCol);
    const d = this.ccd();
    this.rapier.forEachRigidBody((b) => { if (b.isDynamic()) b.setSoftCcdPrediction(d); });
  }
  /** Clear all wood and grow a new tree from the current TREE_* settings. */
  regrow() { this.emit({ t: 'reset' }); this.grow(); this.toast('A new tree'); }

  emit(ev) { this.world.apply(ev); this.outbox.push(ev); }
  toast(msg, to = -1) { this.emit({ t: 'toast', msg, to }); }
  /** Player id said `text` in the chat box (D172): cleaned (model/world.js cleanChat) and sent to everyone, unless
   *  they have already sent CHAT_RATE messages in the last CHAT_RATE_T s. Returns whether it went out. */
  chat(id, text) {
    const s = cleanChat(text);
    if (!s || !this.world.players.has(id)) return false;
    const now = this.tick * CFG.TICK, said = (this.chatT || (this.chatT = new Map())).get(id) || [];
    const recent = said.filter((t) => now - t < CFG.CHAT_RATE_T);
    if (recent.length >= CFG.CHAT_RATE) { this.toast('Slow down: the chat takes a few messages at a time', id); this.chatT.set(id, recent); return false; }
    recent.push(now); this.chatT.set(id, recent);
    this.emit({ t: 'chat', id, s });
    return true;
  }
  /** Mass of the contiguous wood: this piece and every piece joined to it by live fibres (Infinity if that is the tree). */
  weightOf(piece) {
    const w = this.world, live = this.structure.live, seen = new Set([piece]), todo = [piece];
    let m = 0;
    while (todo.length) {
      const id = todo.pop();
      if (w.pieces.get(id)?.fixed) return Infinity;
      for (const s of w.segsOf(id)) m += segMass(s) + s.leaf;
      const near = [];
      const j = live.get(id); if (j) near.push(j.parent);
      for (const [c, jc] of live) if (jc.parent === id) near.push(c);
      for (const n of near) if (!seen.has(n)) { seen.add(n); todo.push(n); }
    }
    return m;
  }

  // ---- model -> physics ----
  onEvent(ev, info) {
    if (ev.t === 'terrain') { this.makeGround(); this.players.onTerrain(); return; }
    this.chipper.onEvent(ev, info);
    this.loader.onEvent(ev, info);     // (before wood bodies go: the claw lets go of them first)
    this.bins.onEvent(ev, info);
    this.builds.onEvent(ev, info);
    this.stands.onEvent(ev, info);
    this.damage.onEvent(ev, info);
    this.awards.onEvent(ev, info);
    this.lines.onEvent(ev, info);
    if (ev.t === 'tree') {
      const body = this.rapier.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      this.bodies.set(ev.piece, body);
      for (const s of this.world.segsOf(ev.piece)) this.addCollider(s, body);
    } else if (ev.t === 'roots') {
      const body = this.bodies.get(ev.piece);
      if (body) for (const d of ev.segs) this.addCollider(this.world.segs.get(d.id), body);
    } else if (ev.t === 'divide') {
      const s = this.world.segs.get(ev.seg), body = this.bodies.get(s.piece);
      this.structure.flex.copy(ev.seg, ev.newSeg); this.structure.flex.trim(ev.seg, ev.at);
      this.dropCollider(ev.seg); this.addCollider(s, body);
      this.addCollider(this.world.segs.get(ev.newSeg), body);
      this.players.onDivide(ev);
    } else if (ev.t === 'rip') {
      if (!info.newSeg) return;
      const s = this.world.segs.get(ev.seg), body = this.bodies.get(s.piece);
      this.dropCollider(ev.seg); this.addCollider(s, body);
      this.addCollider(this.world.segs.get(info.newSeg), body);
    } else if (ev.t === 'split') {
      if (!info.moved) return;
      if (ev.at > 0) this.structure.flex.trim(ev.seg, ev.at);       // the wood left below the cut keeps its own bend
      const old = this.bodies.get(info.oldPiece);
      // wood that splits off moving wood moves as it did: each part's centre at the speed its point had (D182)
      let v0 = null;
      if (old.isDynamic()) { const lv = old.linvel(), av = old.angvel(), c = old.worldCom(); v0 = [lv.x, lv.y, lv.z, av.x, av.y, av.z, c.x, c.y, c.z]; }
      const atCom = (b) => {
        b.recomputeMassPropertiesFromColliders();
        const c = b.worldCom(), rx = c.x - v0[6], ry = c.y - v0[7], rz = c.z - v0[8];
        b.setLinvel({ x: v0[0] + v0[4] * rz - v0[5] * ry, y: v0[1] + v0[5] * rx - v0[3] * rz, z: v0[2] + v0[3] * ry - v0[4] * rx }, true);
      };
      for (const id of info.moved) this.dropCollider(id);
      if (info.cutSeg !== info.root) { this.dropCollider(info.cutSeg); this.addCollider(this.world.segs.get(info.cutSeg), old); }
      // The new body starts where that wood actually was: the old body's pose, bent as its root segment was bent.
      const fr = this.partFrame; this.partFrame = null;
      const ot = old.translation(), or = old.rotation();
      const q0 = new THREE.Quaternion(or.x, or.y, or.z, or.w), t0 = new THREE.Vector3(ot.x, ot.y, ot.z);
      if (fr) { t0.add(new THREE.Vector3(fr.t[0], fr.t[1], fr.t[2]).applyQuaternion(q0)); q0.multiply(new THREE.Quaternion(fr.q[0], fr.q[1], fr.q[2], fr.q[3])); }
      this.structure.flex.release(info.moved, fr, fr && fr.face);
      const desc = this.dynamic().setTranslation(t0.x, t0.y, t0.z)
        .setRotation({ x: q0.x, y: q0.y, z: q0.z, w: q0.w }).setLinvel(old.linvel().x, old.linvel().y, old.linvel().z).setAngvel(old.angvel())
        .setLinearDamping(0.05).setAngularDamping(0.2);
      const body = this.rapier.createRigidBody(desc);
      this.bodies.set(ev.newPiece, body);
      this.born.set(ev.newPiece, this.tick);
      for (const id of info.moved) this.addCollider(this.world.segs.get(id), body);
      if (v0) { atCom(old); atCom(body); this.structure.ext.delete(old); }
      else if (fr && fr.q0) {
        // standing wood that bends is moving: the new body starts at the speed its wood had over the last tick (D185)
        body.recomputeMassPropertiesFromColliders();
        const cl = body.localCom(), c = new THREE.Vector3(cl.x, cl.y, cl.z), dt = CFG.TICK, rq = new THREE.Quaternion(or.x, or.y, or.z, or.w), rt = new THREE.Vector3(ot.x, ot.y, ot.z);
        const pose = (q, t) => c.clone().applyQuaternion(new THREE.Quaternion(q[0], q[1], q[2], q[3])).add(new THREE.Vector3(t[0], t[1], t[2])).applyQuaternion(rq).add(rt);
        const v = pose(fr.q, fr.t).sub(pose(fr.q0, fr.t0)).divideScalar(dt);
        const dq = new THREE.Quaternion(fr.q[0], fr.q[1], fr.q[2], fr.q[3]).multiply(new THREE.Quaternion(fr.q0[0], fr.q0[1], fr.q0[2], fr.q0[3]).invert());
        if (dq.w < 0) { dq.x = -dq.x; dq.y = -dq.y; dq.z = -dq.z; dq.w = -dq.w; }
        const sn = Math.hypot(dq.x, dq.y, dq.z), ang = 2 * Math.atan2(sn, dq.w), k = sn > 1e-12 ? ang / sn / dt : 2 / dt;
        const wv = new THREE.Vector3(dq.x * k, dq.y * k, dq.z * k).applyQuaternion(rq);
        body.setLinvel({ x: v.x, y: v.y, z: v.z }, true); body.setAngvel({ x: wv.x, y: wv.y, z: wv.z }, true);
      }
      this.structure.rehome(ev);
      this.players.onSplit(ev, info);
    } else if (ev.t === 'rejoin') {
      if (!info.moved) return;
      const body = this.bodies.get(ev.piece), into = this.bodies.get(ev.into);
      this.structure.onRejoin(ev, info);
      for (const id of info.moved) { this.dropCollider(id); this.addCollider(this.world.segs.get(id), into); }
      if (body) this.rapier.removeRigidBody(body);
      this.bodies.delete(ev.piece); this.born.delete(ev.piece);
      this.players.onRejoin(ev, info);
    } else if (ev.t === 'reset') {
      for (const body of this.bodies.values()) this.rapier.removeRigidBody(body);
      this.bodies.clear(); this.segCol.clear(); this.segCols.clear(); this.colSeg.clear(); this.colBase.clear(); this.reshape.clear(); this.born.clear();
      this.contactRaw.clear(); this.contactF.clear(); this.loads.length = 0;
      this.structure.reset(); this.rope.reset(); this.players.onReset();
    } else if (ev.t === 'chip') {
      for (const [id, col] of [...this.segCol]) if (!this.world.segs.has(id)) this.dropCollider(id);
      for (const pc of info.gone) {
        const body = this.bodies.get(pc);
        if (body) this.rapier.removeRigidBody(body);
        this.bodies.delete(pc); this.born.delete(pc); this.structure.onRemove(pc);
      }
      if (info.ropeLost) this.rope.reset();
    } else if (ev.t === 'cut' || ev.t === 'kerf') {
      if (this.segCol.has(ev.seg) && !this.reshape.has(ev.seg)) this.reshape.set(ev.seg, this.tick);
    } else if (ev.t === 'rmpiece' || ev.t === 'haul') {
      const body = this.bodies.get(ev.piece);
      for (const id of [...this.segCol.keys()]) if (!this.world.segs.has(id)) { for (const c of this.colsOf(id)) this.colSeg.delete(c.handle); this.segCol.delete(id); this.segCols.delete(id); this.colBase.delete(id); this.reshape.delete(id); }
      if (body) this.rapier.removeRigidBody(body);
      this.bodies.delete(ev.piece); this.born.delete(ev.piece);
      this.structure.onRemove(ev.piece);
      if (info.ropeLost) this.rope.reset();
    }
  }

  /**
   * The colliders of segment s's wood on body: the convex hulls of what the fibres say is there (model/shape.js,
   * D197), each with its share of the segment's mass. A segment with no wood left gets none.
   */
  addCollider(s, body) {
    if (!body) return;
    const hulls = hullsOf(s, this.world), mass = segMass(s) + s.leaf;
    let W = 0; for (const h of hulls) W += h.w;
    const cols = [], base = [];
    const hook = this.structure && (this.structure.noHit.has(s.id) || this.structure.rootOf.has(s.id) || this.structure.inside.has(s.id));
    for (const h of hulls) {
      // the hull's points about its own centre, so that bent wood can carry the centre and turn the hull about it
      let desc, c, q0 = null;
      if (h.cyl) {
        c = h.cyl.c.slice();
        _q.setFromUnitVectors(Y, _v.set(h.cyl.ax[0], h.cyl.ax[1], h.cyl.ax[2])); q0 = [_q.x, _q.y, _q.z, _q.w];
        desc = RAPIER.ColliderDesc.cylinder(h.cyl.h, h.cyl.r).setRotation({ x: q0[0], y: q0[1], z: q0[2], w: q0[3] });
      } else {
        const p = h.p, m = p.length / 3; c = [0, 0, 0];
        for (let k = 0; k < m; k++) { c[0] += p[3 * k]; c[1] += p[3 * k + 1]; c[2] += p[3 * k + 2]; }
        c[0] /= m; c[1] /= m; c[2] /= m;
        const q = new Float32Array(p.length);
        for (let k = 0; k < m; k++) { q[3 * k] = p[3 * k] - c[0]; q[3 * k + 1] = p[3 * k + 1] - c[1]; q[3 * k + 2] = p[3 * k + 2] - c[2]; }
        desc = RAPIER.ColliderDesc.convexHull(q);
      }
      if (!desc) continue;
      desc.setTranslation(c[0], c[1], c[2]).setMass(Math.max(1e-3, mass * h.w / (W || 1))).setFriction(0.8).setRestitution(0.05)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(CFG.CONTACT_MIN);
      if (hook) desc.setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
      const col = this.rapier.createCollider(desc, body);
      cols.push(col); base.push({ c, q0, t: h.t, at: c.slice() });
      this.colSeg.set(col.handle, s.id);
    }
    this.reshape.delete(s.id);
    if (!cols.length) return;
    this.solid.onCollider(s.id);
    this.segCol.set(s.id, cols[0]); this.segCols.set(s.id, cols); this.colBase.set(s.id, base);
    // standing bent wood: each hull goes where its part of the segment is now (syncColliders)
    if (this.world.pieces.get(s.piece)?.fixed) this.placeHulls(s.id, true);
  }
  dropCollider(id) {
    const cols = this.segCols.get(id); if (!cols) return;
    for (const col of cols) { this.colSeg.delete(col.handle); this.rapier.removeCollider(col, true); }
    this.segCol.delete(id); this.segCols.delete(id); this.colBase.delete(id); this.reshape.delete(id);
  }
  /** Every collider of segment id (none: an empty list). */
  colsOf(id) { return this.segCols.get(id) || NONE; }
  /** How deep segments a and b are in each other (m, the deepest of any of their hulls; 0 when apart). */
  depthIn(a, b) {
    let deep = 0;
    for (const ca of this.colsOf(a)) for (const cb of this.colsOf(b)) { const h = ca.contactCollider(cb, 0); if (h && -h.distance > deep) deep = -h.distance; }
    return deep;
  }
  /** Turn on the contact filter (hooks.filterContactPair) for every hull of segment id. */
  hookOn(id) { for (const c of this.colsOf(id)) c.setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS); }
  /** Make again the hulls of segments the saw has changed, at most every HULL_REBUILD s each. */
  reshapeCut() {
    if (!this.reshape.size) return;
    const due = Math.max(1, Math.round(CFG.HULL_REBUILD / CFG.TICK));
    for (const [id, t0] of [...this.reshape]) {
      if (this.tick - t0 < due) continue;
      const s = this.world.segs.get(id), body = s && this.bodies.get(s.piece);
      if (!s || !body) { this.reshape.delete(id); continue; }
      this.dropCollider(id); this.addCollider(s, body);
    }
  }

  // ---- frames ----
  /** piece-local array -> world Vector3 (new or into target) */
  toWorld(pieceId, p, target = new THREE.Vector3()) {
    const b = this.bodies.get(pieceId), t = b.translation(), r = b.rotation();
    return target.set(p[0], p[1], p[2]).applyQuaternion(_q.set(r.x, r.y, r.z, r.w)).add(_v.set(t.x, t.y, t.z));
  }
  dirToWorld(pieceId, d, target = new THREE.Vector3()) {
    const r = this.bodies.get(pieceId).rotation();
    return target.set(d[0], d[1], d[2]).applyQuaternion(_q.set(r.x, r.y, r.z, r.w));
  }
  toLocal(pieceId, wp) {
    const b = this.bodies.get(pieceId), t = b.translation(), r = b.rotation();
    const v = new THREE.Vector3(wp.x - t.x, wp.y - t.y, wp.z - t.z).applyQuaternion(_q.set(r.x, r.y, r.z, r.w).invert());
    return [v.x, v.y, v.z];
  }

  // ---- the same, for a point on a particular segment: follows that segment's bend (model/flex.js) ----
  segToWorld(s, p, target = new THREE.Vector3()) {
    return this.toWorld(s.piece, frameApply(this.structure.flex.at(s.id, Math.min(1, Math.max(0, segParam(s, p)))), p), target);
  }
  segDirToWorld(s, d, target = new THREE.Vector3(), t = 0.5) { return this.dirToWorld(s.piece, frameDir(this.structure.flex.at(s.id, t), d), target); }
  segToLocal(s, wp) {
    const flex = this.structure.flex, pl = this.toLocal(s.piece, wp);
    let t = 0.5, p = pl;
    for (let n = 0; n < 3; n++) { p = frameInverse(flex.at(s.id, t), pl); t = Math.min(1, Math.max(0, segParam(s, p))); }   // which cross-section is it on?
    return p;
  }

  /** Move the standing tree's colliders to where its bent wood is (only those that have moved). */
  syncColliders() {
    for (const id of this.colBase.keys()) {
      if (!this.world.pieces.get(this.world.segs.get(id)?.piece)?.fixed) continue;
      this.placeHulls(id, false);
    }
  }
  /** Put segment id's hulls where the bend has their part of it now (each at its own place along the segment). */
  placeHulls(id, force) {
    const flex = this.structure.flex, base = this.colBase.get(id), cols = this.segCols.get(id);
    if (!base || !cols) return;
    for (let k = 0; k < base.length; k++) {
      const b = base[k], fr = flex.at(id, b.t); if (!fr) return;
      const m = frameApply(fr, b.c);
      if (!force && Math.abs(m[0] - b.at[0]) + Math.abs(m[1] - b.at[1]) + Math.abs(m[2] - b.at[2]) < 0.002) continue;
      b.at = m;
      cols[k].setTranslationWrtParent({ x: m[0], y: m[1], z: m[2] });
      _q.set(fr.q[0], fr.q[1], fr.q[2], fr.q[3]);
      if (b.q0) _q.multiply(_q2.set(b.q0[0], b.q0[1], b.q0[2], b.q0[3]));
      cols[k].setRotationWrtParent({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
    }
  }

  /** Apply force f (Vector3, N) for this tick at world point p on a segment's piece. */
  applyForce(segId, p, f) {
    const s = this.world.segs.get(segId); if (!s) return;
    const piece = this.world.pieces.get(s.piece);
    if (piece.fixed) { this.loads.push({ seg: segId, p: [p.x, p.y, p.z], f: [f.x, f.y, f.z] }); return; }
    // On moving wood it is a steady force over the coming step, as gravity is, not a kick to its speed now: a live
    // zone's fibres answer it in the same step (structure.livePrep reads these), and a kick that the fibres then
    // took back as a force left the wood at rest but with a speed it never had (D184)
    const b = this.bodies.get(s.piece); if (!b) return;
    this.movePush.push({ seg: segId, p: [p.x, p.y, p.z], f: [f.x, f.y, f.z] });      // (loose wood's own beam pass, D194)
    const c = b.worldCom(), rx = p.x - c.x, ry = p.y - c.y, rz = p.z - c.z;
    let a = this.pushes.get(b); if (!a) this.pushes.set(b, a = [0, 0, 0, 0, 0, 0]);
    a[0] += f.x; a[1] += f.y; a[2] += f.z;
    a[3] += ry * f.z - rz * f.y; a[4] += rz * f.x - rx * f.z; a[5] += rx * f.y - ry * f.x;
  }
  /** Put this step's pushes on their bodies (Rapier keeps a body's force until it is taken off again: pushEnd). */
  pushStart() {
    if (!this.pushes.size) return null;
    const alive = new Set(this.bodies.values()), on = [];
    for (const [b, a] of this.pushes) {
      if (!alive.has(b) || !b.isDynamic()) continue;
      b.addForce({ x: a[0], y: a[1], z: a[2] }, true); b.addTorque({ x: a[3], y: a[4], z: a[5] }, true);
      on.push([b, a]);
    }
    this.pushes = new Map();
    return on;
  }
  pushEnd(on) {
    if (!on) return;
    const alive = new Set(this.bodies.values());
    for (const [b, a] of on) if (alive.has(b)) { b.addForce({ x: -a[0], y: -a[1], z: -a[2] }, false); b.addTorque({ x: -a[3], y: -a[4], z: -a[5] }, false); }
  }

  /** A player's eyes and where they are looking (authoritative: from the host's own copy of the body). */
  eye(p) {
    const c = p.body.translation(), cp = Math.cos(p.input.pitch);
    return {
      o: new THREE.Vector3(c.x, c.y + CFG.EYE, c.z),
      d: new THREE.Vector3(-Math.sin(p.input.yaw) * cp, Math.sin(p.input.pitch), -Math.cos(p.input.yaw) * cp),
    };
  }
  /** What a player is looking at on a tree: {seg, point:Vector3, dist} or null. */
  aim(p) {
    const { o, d } = this.eye(p);
    return this.ray(o, d, 8, p.body);
  }
  /**
   * Grab assist: the loose wood nearest the reticle that the eye can see, within CFG.GRAB_CONE of the look
   * direction and REACH of the eyes, for when the look ray itself just misses (a thin stick). Scored by the angle
   * off the reticle to its nearest surface, then by distance (GRAB_CONE_DIST). {seg, point, dist} or null.
   */
  coneAim(p, max = CFG.REACH) {
    const cone = CFG.GRAB_CONE; if (!(cone > 0)) return null;
    const { o, d } = this.eye(p), w = this.world, A = _ca, B = _cb, Q = _cq;
    const cands = [];
    for (const s of w.segs.values()) {
      const piece = w.pieces.get(s.piece);
      if (!piece || piece.fixed || !this.segCol.has(s.id)) continue;
      this.segToWorld(s, s.a, A); this.segToWorld(s, s.b, B);
      if (Math.min(A.distanceTo(o), B.distanceTo(o)) > max + segLen(s)) continue;
      // the point on the segment's axis nearest the look ray
      const vx = B.x - A.x, vy = B.y - A.y, vz = B.z - A.z, wx = o.x - A.x, wy = o.y - A.y, wz = o.z - A.z;
      const b = d.x * vx + d.y * vy + d.z * vz, c = vx * vx + vy * vy + vz * vz, dd = d.x * wx + d.y * wy + d.z * wz, e = vx * wx + vy * wy + vz * wz;
      const den = c - b * b;
      const t = Math.min(1, Math.max(0, den > 1e-9 ? (e - b * dd) / den : 0));
      Q.set(A.x + vx * t, A.y + vy * t, A.z + vz * t);
      const along = (Q.x - o.x) * d.x + (Q.y - o.y) * d.y + (Q.z - o.z) * d.z;
      if (along <= 0) continue;
      const r = segRadius(s, t), off = Math.hypot(Q.x - o.x - d.x * along, Q.y - o.y - d.y * along, Q.z - o.z - d.z * along);
      const ang = Math.atan2(Math.max(0, off - r), along), dist = Q.distanceTo(o) - r;
      if (ang > cone || dist > max) continue;
      // grab its surface on the side facing the eyes
      const P = o.clone().sub(Q).normalize().multiplyScalar(r * 0.9).add(Q);
      cands.push({ seg: s.id, piece: s.piece, point: P, dist: Math.max(0, dist), score: ang + CFG.GRAB_CONE_DIST * dist });
    }
    cands.sort((x, y) => x.score - y.score);
    // the first that nothing else hides: a ray from the eyes to it meets that piece first
    for (const k of cands.slice(0, 4)) {
      const to = k.point.clone().sub(o), len = to.length(); to.divideScalar(len);
      const hit = this.rapier.castRay(new RAPIER.Ray(o, to), len + 0.05, true, undefined, undefined, undefined, p.body);
      const hs = hit && this.colSeg.get(hit.collider.handle);
      if (hit && hit.timeOfImpact < len - 0.05 && (hs === undefined || w.segs.get(hs)?.piece !== k.piece)) continue;
      return { seg: k.seg, point: k.point, dist: k.dist };
    }
    return null;
  }
  /** The wood a ray from o along unit d meets within max m: {seg, point:Vector3, dist} or null. `skip`: a body to see through. */
  ray(o, d, max, skip) {
    const hit = this.rapier.castRay(new RAPIER.Ray(o, d), max, true, undefined, undefined, undefined, skip);
    if (!hit) return null;
    const seg = this.colSeg.get(hit.collider.handle);
    if (seg === undefined) return null;
    const t = hit.timeOfImpact;
    return { seg, point: o.clone().addScaledVector(d, t), dist: t };
  }

  // ---- the tick ----
  step() {
    const dt = CFG.TICK, t0 = performance.now();
    this.tick++;
    if (CFG.DAY_LENGTH > 0) this.days += dt / CFG.DAY_LENGTH;
    this.damage.step(dt);
    this.stepClouds(dt);
    this.loads.length = 0; this.movePush.length = 0;
    // filtered contact loads from the previous physics step
    const k = Math.min(1, dt / CFG.CONTACT_TAU);
    for (const [seg, f] of this.contactF) {
      const raw = this.contactRaw.get(seg);
      f[0] += ((raw ? raw[0] : 0) - f[0]) * k; f[1] += ((raw ? raw[1] : 0) - f[1]) * k; f[2] += ((raw ? raw[2] : 0) - f[2]) * k;
      const s = this.world.segs.get(seg);
      if (!s || Math.hypot(f[0], f[1], f[2]) < 20) { this.contactF.delete(seg); continue; }
      if (this.world.pieces.get(s.piece).fixed) this.loads.push({ seg, p: this.segToWorld(s, lerp3(s.a, s.b, 0.5)).toArray(), f: [f[0], f[1], f[2]] });
    }
    for (const seg of this.contactRaw.keys()) if (!this.contactF.has(seg)) this.contactF.set(seg, [0, 0, 0]);
    this.contactRaw.clear();

    this.rope.step(dt);          // rope first: the saw and the fibres both need this tick's rope state
    this.pipes.step(dt);         // buried lines: laid out after the hydrants, gas flames burn (D218)
    this.water.step(dt);         // tether ropes: the water bags' weight is a load on the wood (D187)
    this.lines.step(dt);         // power lines: their pull is a load on standing poles, and a force on loose wood
    this.goe.step(dt);           // G.O.E. writes his input as a person's arrives: before the players move
    this.players.pre(dt);
    this.loader.pre(dt);         // (after the players: the driver's controls)
    this.lines.shocks(dt);       // (after the players move: a shock sets their speed)
    this.chipper.pre(dt);
    this.bins.pre(dt);
    if (this.onLoads) this.onLoads(dt);
    const w0 = performance.now();
    this.structure.step(dt);
    this.reshapeCut();
    if (this.tick % 2 === 0) this.syncColliders();
    const w1 = performance.now();
    this.rollResist();
    this.solid.pre(dt);
    const pushed = this.pushStart();
    // World.step would then walk every body and collider across to JS to map any the step made (rapier 0.21:
    // only soft-body cuts do); bodies, colliders and joints made or removed through the World are mapped then (D208)
    const R = this.rapier;
    const r0 = performance.now();
    R.physicsPipeline.step(R.gravity, R.integrationParameters, R.islands, R.broadPhase, R.narrowPhase, R.bodies, R.colliders, R.softBodies, R.impulseJoints, R.multibodyJoints, R.ccdSolver, this.eq, this.hooks);
    const r1 = performance.now();
    this.pushEnd(pushed);
    const m0 = performance.now();
    this.structure.measureOthers(dt);   // what else moved the wood live zones hold (D184)
    const m1 = performance.now();
    this.eq.drainContactForceEvents((e) => this.onContact(e));
    this.players.post(dt);
    this.divots.post();          // before pavers.post: it reads what touched the ground and the velocities from before the step (D209)
    this.builds.post();          // before pavers.post: it reads the velocities from before the step
    this.chipper.crumpleCheck(); // so does this
    this.pavers.post();
    this.chipper.post();
    this.water.post();           // hydrants hit hard enough break off (D202)
    this.loader.post(dt);
    this.drones.step();          // (after the step: what a drone touched, among things where they are now)

    if (this.tick % 60 === 0) this.sweepDebris();
    if (this.tick % 30 === 15) this.awards.check();
    if (this.tick % 6 === 3) this.awards.lowering();
    if (this.tick % 30 === 0 && this.builds.born.size) this.builds.freezeDue();
    if (this.tick % 6 === 3) this.builds.supports();          // a mailbox's box falls once its post is sawn out from under it (D212)
    if (this.tick % 30 === 10 && this.drones.bits.size) this.drones.freezeDue();
    const c = this.cost, ms = performance.now() - t0;
    c.n++; c.ms += ms; c.max = Math.max(c.max, ms); c.wood += (w1 - w0) + (m1 - m0); c.rapier += r1 - r0;
  }

  onContact(e) {
    const h1 = e.collider1(), h2 = e.collider2();
    const mag = e.totalForceMagnitude(), dir = e.maxForceDirection();
    this.pavers.onContact(h1, h2);
    this.builds.onContact(h1, h2, mag);
    this.chipper.onContact(h1, h2, mag);
    this.water.onContact(h1, h2, mag);     // street hydrants (D202)
    for (const [h, other] of [[h1, h2], [h2, h1]]) {
      const pid = this.colPlayer.get(h);
      if (pid !== undefined) { this.players.onContact(pid, mag); continue; }
      const seg = this.colSeg.get(h); if (seg === undefined) continue;
      const s = this.world.segs.get(seg); if (!s || !this.world.pieces.get(s.piece).fixed) continue;
      // force on this segment points away from the other body
      const oc = this.rapier.getCollider(other); if (!oc) continue;
      const ob = oc.parent(), c = ob ? ob.worldCom() : oc.translation(), m = lerp3(s.a, s.b, 0.5);
      const sgn = (dir.x * (m[0] - c.x) + dir.y * (m[1] - c.y) + dir.z * (m[2] - c.z)) >= 0 ? 1 : -1;
      const raw = this.contactRaw.get(seg) || [0, 0, 0];
      raw[0] += dir.x * mag * sgn; raw[1] += dir.y * mag * sgn; raw[2] += dir.z * mag * sgn;
      this.contactRaw.set(seg, raw);
    }
  }

  /**
   * Rolling resistance for loose wood on the ground. Rapier's contacts are points on a rigid plane, so a
   * round log rolls on for ever; on real ground it presses in and the soil ahead pushes back. That is a
   * torque of ROLL_RESIST (a lever arm, m) times the ground's normal force, against the spin, and it
   * never more than stops it.
   */
  rollResist() {
    const arm = CFG.ROLL_RESIST;
    if (!(arm > 0)) return;
    const pushed = new Map();          // body -> normal impulse from the ground last step
    this.rapier.contactPairsWith(this.groundCol, (oc) => {
      const b = oc.parent();
      if (!b || !b.isDynamic() || b.isSleeping() || this.colSeg.get(oc.handle) === undefined) return;
      let J = 0;
      this.rapier.contactPair(this.groundCol, oc, (man) => { for (let i = 0, n = man.numContacts(); i < n; i++) J += man.contactImpulse(i); });
      if (J > 0) pushed.set(b, (pushed.get(b) || 0) + J);
    });
    for (const [b, J] of pushed) {
      const w = b.angvel(), wx = w.x, wy = w.y, wz = w.z, wn = Math.hypot(wx, wy, wz);
      if (wn < 1e-6) continue;
      const nx = wx / wn, ny = wy / wn, nz = wz / wn, e = b.effectiveWorldInvInertia().elements;
      // angular impulse that would stop the spin about that axis: |w| / (n . I^-1 n)
      const q = nx * (e[0] * nx + e[1] * ny + e[2] * nz) + ny * (e[1] * nx + e[3] * ny + e[4] * nz) + nz * (e[2] * nx + e[4] * ny + e[5] * nz);
      const L = Math.min(arm * J, q > 0 ? wn / q : 0);
      b.applyTorqueImpulse({ x: -nx * L, y: -ny * L, z: -nz * L }, true);
    }
  }

  sweepDebris() {
    for (const [id, t0] of [...this.born]) {
      if (this.tick - t0 < CFG.DEBRIS_LIFE * 60 || this.structure.live.has(id)) continue;
      const body = this.bodies.get(id);
      if (body && body.mass() < CFG.DEBRIS_MASS) this.emit({ t: 'rmpiece', piece: id });
      else this.born.delete(id);
    }
  }

  // ---- outputs (transform source + aux) ----
  /** Calls fn(id, translation, rotation, awake) for every dynamic piece and player. */
  eachBody(fn) {
    for (const [id, b] of this.bodies) {
      if (this.world.pieces.get(id).fixed) continue;
      fn(id, b.translation(), b.rotation(), !b.isSleeping());
    }
    for (const p of this.players.list.values()) fn(PLAYER_BODY_ID + p.id, p.body.translation(), p.body.rotation(), true);
    this.chipper.eachBody(fn);
    this.bins.eachBody(fn);
    this.loader.eachBody(fn);
    this.builds.eachBody(fn);
    this.drones.eachBody(fn);
  }
  pose(id) {
    const b = id >= PLAYER_BODY_ID ? this.players.list.get(id - PLAYER_BODY_ID)?.body : (id >= CHIPPER_BODY_ID && id < CHIPPER_BODY_ID + 1000 && this.chipper.bodyOf(id)) || this.bodies.get(id) || this.builds.body(id) || this.chipper.partBody(id) || this.bins.body(id) || this.loader.bodyOf(id) || this.drones.body(id);
    return b ? { p: b.translation(), q: b.rotation() } : null;
  }
  /** Jump the clock to the next sunrise, noon, sunset or midnight (the Tab menu). */
  /**
   * Weather: cover drifts towards a target at 1 / CLOUD_CHANGE per second. With CLOUDS at -1 a new
   * target is drawn about every CLOUD_HOURS game hours (clear and overcast spells both common, a
   * broken sky most common); otherwise the target is CLOUDS. Only the host runs this.
   */
  stepClouds(dt) {
    if (CFG.CLOUDS >= 0) this.cloudTo = Math.min(1, CFG.CLOUDS);
    else if (this.days >= this.cloudNext || this.days < this.cloudNext - 2) {   // (the second: the clock was set back)
      const r = Math.random();
      this.cloudTo = r < 0.25 ? 0.1 * Math.random() : r < 0.45 ? 0.8 + 0.2 * Math.random() : 0.15 + 0.65 * Math.random();
      this.cloudNext = this.days + CFG.CLOUD_HOURS / 24 * (0.5 + Math.random());
    }
    const d = this.cloudTo - this.cloud, step = dt / Math.max(1, CFG.CLOUD_CHANGE);
    this.cloud += Math.max(-step, Math.min(step, d));
  }

  skipTime() { this.days = (Math.floor(this.days * 4 + 1e-6) + 1) / 4; }

  aux() {
    // sky: [days, s per day, cloud cover] so a client can run its clock smoothly between packets
    return { t: 'aux', tick: this.tick, sky: [+this.days.toFixed(6), CFG.DAY_LENGTH, +this.cloud.toFixed(3)], pl: this.players.aux(), rope: this.rope.aux(), chip: this.chipper.aux(), ld: this.loader.aux(), gp: this.goe.aux(), ln: this.lines.aux(), wa: this.water.aux(), pp: this.pipes.aux(), ...this.structure.aux() };
  }
}
