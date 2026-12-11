// Host only: breakable structures (model/builds.js has their shapes and state;
// model/yards.js plans where they go).
//
// An intact module has no physics of its own: its parts are colliders on the
// body it is in (the build's fixed body, or a loose body if it has lost its
// glue to the ground), so things just bump into it. Every tick the contact
// forces on each intact module from wood (or from loose parts and bodies of a
// build) are added up. When that reaches SHED_BREAK_F (a shed),
// FENCE_BREAK_F (a fence section) or HOUSE_BREAK_F (a room) the module breaks: a
// 'smash' event, after which each of its parts is a loose body of its own.
//
// It gives way rather than stopping what hit it: the body that hit it gets
// back the velocity it had before this step, so it ploughs on into the parts,
// which start where they were, moving as the module was: from there it is
// ordinary physics, and the structure slumps or is knocked apart. Glued
// modules that are no longer held by the ground through intact glue become
// one loose body, which can break again where it lands.
//
// Debris does not stay physics for ever: CFG.DEBRIS_FREEZE seconds after a loose
// body (part or group) is made, once it is moving slower than DEBRIS_FREEZE_V
// (or at twice that age whatever it is doing), a 'freeze' event makes it scenery: its body and colliders go, the model keeps
// the pose it came to rest in, and nothing touches it again (D94).

import { CFG } from '../config.js';
import { groundRange } from '../model/terrain.js';
import { compose, regroup, partMass, breakForce, qrot, qmul, modProxies, buildDensity, SHED, FENCE, CAR, MBOX, PAPER } from '../model/builds.js';
import { planYards, footprint } from '../model/yards.js';
import { planWalls } from '../model/walls.js';
import { generateTree } from '../model/treegen.js';
import { trunkOf } from '../model/stands.js';
import { SHAPE as CHIP_SHAPE, cageArc } from '../model/chipper.js';

const CONTACT_EVENT_F = 300;      // N: contact force below which Rapier does not report a pair on a module (too small to matter)

export class Builds {
  constructor(sim) {
    this.sim = sim;
    this.bodies = new Map();      // body id (build, loose module group or part) -> RigidBody
    this.modCols = new Map();     // 'build:module' -> [collider] while intact
    this.colMod = new Map();      // collider handle -> [build id, module index] while intact
    this.partCol = new Map();     // collider handle -> part body id
    this.hits = new Map();        // 'build:module' -> {F, h (module collider), o (other collider), f (strongest pair)} this step
    this.vel = new Map();         // body handle -> [vx,vy,vz, wx,wy,wz] at the end of last tick (loose bodies and parts)
    this.burst = null;            // how the next smash throws its parts (set just before it is emitted)
    this.proxies = new WeakMap();  // module (model) -> the boxes it collides as while intact
    this.born = new Map();        // loose body id -> [tick it was made, build id], until it freezes
    this.log = null;              // set to [] in the console to see every contact on a module: arb.sim.builds.log = []
  }

  /**
   * The neighbourhood for the current settings (model/yards.js): lots of houses, sheds, fences and paving,
   * one of them the tree's own lot with paving round the trunk and the parked chipper. Planned before the
   * ground is made, since the ground is made with the pads the plan asks for. Flat ground (the engine tests)
   * gets none of it.
   */
  plan() {
    if (this.sim.flat) return (this.planned = { builds: [], areas: [], pads: [], streets: [], chipper: null, trees: [], front: [0, 1], poles: [], spans: [], drops: [] });
    const S = CHIP_SHAPE;
    const P = planYards({
      seed: CFG.YARD_SEED, density: CFG.YARD_DENSITY, lotMax: CFG.YARD_LOT_MAX, lotMin: CFG.YARD_LOT_MIN, extent: CFG.YARD_EXTENT,
      street: CFG.YARD_STREET, fence: CFG.YARD_FENCE, blend: CFG.TERRAIN_BLEND, paver: CFG.PAVER_SIZE, mail: CFG.YARD_MAIL,
      walk: { chance: CFG.YARD_WALK, w: CFG.WALK_WIDTH, verge: CFG.WALK_VERGE, cell: CFG.WALK_CELL, size: CFG.TERRAIN_SIZE },
      drive: { chance: CFG.YARD_DRIVE, cars: CFG.YARD_CARS, w: CFG.DRIVE_WIDTH, cell: CFG.DRIVE_CELL, car: { L: CAR.L + 0.1, W: CAR.W } },
      poles: { spacing: Math.max(5, CFG.POLE_SPACING), size: CFG.TERRAIN_SIZE, dropMax: CFG.DROP_MAX },
      trees: { n: CFG.YARD_TREES, hmin: CFG.YARD_TREES_HMIN, hmax: CFG.YARD_TREES_HMAX, thick: CFG.YARD_TREES_THICK },
      tree: {
        foot: this.trunkFoot(), r: CFG.TREE_DIAMETER / 2, edge: CFG.YARD_TREE_EDGE, clear: CFG.YARD_TREE_CLEAR, paveMax: CFG.TREE_HEIGHT * CFG.PAVER_RADIUS, pit: CFG.TREE_DIAMETER / 2 + CFG.PAVER_PIT,
        chip: { x0: S.INFEED[0] - 0.2, x1: S.GRIP[0] + 0.2, hz: Math.max(S.WHEELS[0][2] + S.WHEEL_R, ...cageArc().map(([, z]) => Math.abs(z))), gap: CFG.CHIP_GAP },
      },
    });
    const t = P.lots.find((l) => l.tree);
    this.treeLot = t ? { w: +(t.x1 - t.x0).toFixed(2), d: +(t.z1 - t.z0).toFixed(2) } : null;    // for the console: arb.sim.builds.treeLot
    return (this.planned = P);
  }

  /**
   * The job tree's trunk seen from above, for the yard plan: points on its axis (base at [0, 0]) every half metre
   * from its base up to the height of a pole, so the plan keeps all of it in the lot and clear of houses and
   * lines however it leans. (The same tree sim.grow grows, from TREE_SEED and the menu's shape.)
   */
  trunkFoot() {
    let n = 0;
    const tr = trunkOf(generateTree(CFG.TREE_SEED, () => ++n)), top = Math.max(CFG.POLE_HEIGHT, 2), out = [];
    for (const g of tr) for (let t = 0; t <= 1; t += 0.25) {
      const y = g.a[1] + (g.b[1] - g.a[1]) * t;
      if (y <= top) out.push([+(g.a[0] + (g.b[0] - g.a[0]) * t).toFixed(3), +(g.a[2] + (g.b[2] - g.a[2]) * t).toFixed(3)]);
    }
    return out;
  }

  /**
   * Put the planned builds up, intact (with every new tree), on the ground as it is: a shed at the highest
   * ground under its footprint (its pad makes that level), a house on a foundation that reaches down below
   * the lowest ground under it, and each fence section level at the lower of its two posts, so a run steps
   * down a slope and its posts go deeper into the ground on the uphill side.
   */
  place() {
    const sim = this.sim, w = sim.world, P = this.planned || this.plan(), list = P.builds.map((b) => ({ ...b, id: w.newId(), p: b.p.slice() }));
    this.planned = null;
    for (const b of list) {
      const toW = (l) => { const r = qrot(b.q, l); return [b.p[0] + r[0], b.p[2] + r[2]]; };
      if (b.kind.startsWith('fence:')) {
        const span = b.span || FENCE[b.kind.slice(6)].SPAN, post = [];
        for (let i = 0; i <= b.n; i++) { const [x, z] = toW([i * span, 0, 0]); post.push(sim.groundY(x, z)); }
        b.p[1] = post[0];
        b.ys = []; for (let i = 0; i < b.n; i++) b.ys.push(+(Math.min(post[i], post[i + 1]) - b.p[1]).toFixed(4));
      } else if (b.kind === 'mailbox') {
        b.p[1] = +sim.groundY(b.p[0], b.p[2]).toFixed(4);       // the post's foot on the ground; its box on its arm (D212)
      } else if (b.kind === 'car') {
        // a parked car stands on its four wheels, tilted to the ground under them
        const C = CAR, y = {};
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const [x, z] = toW([sx * C.TRACK, 0, sz * C.AXLE]); y[`${sx}${sz}`] = sim.groundY(x, z); }
        const front = (y['-11'] + y['11']) / 2, back = (y['-1-1'] + y['1-1']) / 2, left = (y['1-1'] + y['11']) / 2, right = (y['-1-1'] + y['-11']) / 2;
        const ax = Math.atan2(-(front - back), 2 * C.AXLE), az = Math.atan2(left - right, 2 * C.TRACK);
        const tilt = qmul([Math.sin(ax / 2), 0, 0, Math.cos(ax / 2)], [0, 0, Math.sin(az / 2), Math.cos(az / 2)]);
        b.q = qmul(b.q, tilt).map((v) => +v.toFixed(6));
        b.p[1] = +((y['-11'] + y['11'] + y['-1-1'] + y['1-1']) / 4 + 0.012).toFixed(4);   // (on the drawn slab's top)
      } else {
        const g = groundRange(w.terrain, footprint(b));
        if (b.kind === 'house') {
          b.p[1] = +(g.hi + CFG.HOUSE_RAISE).toFixed(4);
          b.h = { ...b.h, depth: +(b.p[1] - g.lo + 0.3).toFixed(3) };
        } else b.p[1] = +g.hi.toFixed(4);
      }
    }
    for (const b of this.walls(P, list)) list.push({ ...b, id: w.newId() });
    sim.emit({ t: 'builds', list });
    // the mailboxes' posts are wood (stands, put up with the other trees: sim.standList)
    this.mails = list.filter((b) => b.kind === 'mailbox').map((b) => ({ id: b.id, x: b.p[0], y: b.p[1], z: b.p[2], a: b.a, num: b.num }));
  }

  /**
   * Retaining walls along the ledges (model/walls.js, D204), on the finished ground, clear of everything the yard
   * plan put down. list: the builds as they will go up.
   */
  walls(P, list) {
    const sim = this.sim, t = sim.world.terrain; if (!t || !(CFG.TERRAIN_WALLS > 0)) return [];
    const yaw = (q) => 2 * Math.atan2(q[1], q[3]), boxes = [], avoid = [];
    for (const b of list) {
      if (b.kind === 'house') { const W = b.h.nx * b.h.rw / 2, D = b.h.nz * b.h.rd / 2; boxes.push({ x: b.p[0], z: b.p[2], yaw: yaw(b.q), hx: W + 0.5, hz: D + 0.5 }); }
      else if (b.kind === 'shed') boxes.push({ x: b.p[0], z: b.p[2], yaw: yaw(b.q), hx: SHED.W / 2 + 0.3, hz: SHED.D / 2 + 0.3 });
      else if (b.kind === 'car') boxes.push({ x: b.p[0], z: b.p[2], yaw: yaw(b.q), hx: CAR.W / 2 + 0.3, hz: CAR.L / 2 + 0.3 });
      else if (b.kind === 'mailbox') avoid.push({ x: b.p[0], z: b.p[2], r: 0.9 });
      else if (b.kind.startsWith('fence:')) {
        const L = b.n * (b.span || FENCE[b.kind.slice(6)].SPAN) / 2, r = qrot(b.q, [L, 0, 0]);
        boxes.push({ x: b.p[0] + r[0], z: b.p[2] + r[2], yaw: yaw(b.q), hx: L + 0.3, hz: 0.3 });
      }
    }
    for (const A of P.areas || []) {
      if (A.shape === 'circle') avoid.push({ x: A.x, z: A.z, r: A.r });
      else boxes.push({ x: A.x, z: A.z, yaw: A.yaw || 0, hx: A.w / 2, hz: A.d / 2 });
    }
    for (const [x, z, , , d] of P.trees || []) avoid.push({ x, z, r: d / 2 + 0.5 });
    for (const [x, z] of P.poles || []) avoid.push({ x, z, r: CFG.POLE_DIAMETER / 2 + 0.5 });
    return planWalls(t, {
      seed: CFG.TERRAIN_SEED, share: CFG.TERRAIN_WALLS, reach: CFG.YARD_EXTENT + CFG.YARD_LOT_MAX, avoid, boxes,
      streets: P.streets, streetBlend: CFG.STREET_BLEND, trunk: this.trunkFoot(), trunkR: CFG.TREE_DIAMETER / 2 + 0.5,
    });
  }

  body(id) { return this.bodies.get(id) || null; }

  // ---- model -> physics ----
  onEvent(ev) {
    if (ev.t === 'builds') this.build();
    else if (ev.t === 'smash') this.apart(ev);
    else if (ev.t === 'freeze') this.freeze(ev);
    else if (ev.t === 'loosen') this.loosen(ev);
  }

  /** A loosen event: those intact modules move as one loose body now, from where they were, at rest (D212). */
  loosen(ev) {
    const sim = this.sim, b = sim.world.builds.find((x) => x.id === ev.b); if (!b) return;
    const body = sim.rapier.createRigidBody(sim.dynamic().setTranslation(ev.p[0], ev.p[1], ev.p[2]).setRotation({ x: ev.q[0], y: ev.q[1], z: ev.q[2], w: ev.q[3] })
      .setLinearDamping(0.05).setAngularDamping(0.2).setCcdEnabled(true));
    this.bodies.set(ev.body, body); this.born.set(ev.body, [sim.tick, b.id]);
    for (const i of ev.mods) { this.dropModule(b.id, i); if (!b.mods[i].ids) this.addModule(b, i, body); }
  }

  /**
   * What sits on wood (a mailbox's box on its post's arm, D212) stays put while the wood is dormant or, once it has
   * woken (sawn, climbed, grabbed), while there is still standing wood right under it: else (the wood under it sawn
   * away, or loose) it comes loose as one body ('loosen'), which falls or rides the loose wood with its weight on it.
   * Checked a few times a second.
   */
  supports() {
    const sim = this.sim, w = sim.world, st = w.stands; if (!st) return;
    for (const s of st.list) {
      if (s.k !== 2 || !s.piece || s.b === undefined) continue;
      const b = w.builds.find((x) => x.id === s.b); if (!b) continue;
      const mods = []; b.mods.forEach((m, i) => { if (!m.ids && m.body === b.id) mods.push(i); });
      if (!mods.length) continue;
      // a thin slab just under the box's floor, over the part of the arm clear of the post
      const m = b.mods[mods[0]], c = qrot(b.q, [0, m.p[1] - 0.015, MBOX.Z0 + MBOX.L * 0.35]);
      let held = false;
      sim.rapier.intersectionsWithShape({ x: b.p[0] + c[0], y: b.p[1] + c[1], z: b.p[2] + c[2] }, { x: b.q[0], y: b.q[1], z: b.q[2], w: b.q[3] }, new sim.R.Cuboid(0.02, 0.012, MBOX.L * 0.3), (col) => {
        // (only standing wood holds it: on wood that is loose it is loose too, and its weight is on that wood)
        const sg = sim.colSeg.get(col.handle), seg = sg !== undefined && w.segs.get(sg);
        if (seg && w.pieces.get(seg.piece)?.fixed) { held = true; return false; }
        return true;
      });
      if (!held) sim.emit({ t: 'loosen', b: b.id, mods, body: w.newId(), p: b.p.slice(), q: b.q.slice() });
    }
  }

  clear() {
    const R = this.sim.rapier;
    for (const b of this.bodies.values()) R.removeRigidBody(b);
    this.bodies.clear(); this.modCols.clear(); this.colMod.clear(); this.partCol.clear(); this.hits.clear(); this.vel.clear(); this.born.clear();
  }

  build() {
    this.clear();
    const sim = this.sim, R = sim.R;
    for (const b of sim.world.builds) {
      const body = sim.rapier.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(b.p[0], b.p[1], b.p[2]).setRotation({ x: b.q[0], y: b.q[1], z: b.q[2], w: b.q[3] }));
      this.bodies.set(b.id, body);
      b.mods.forEach((m, i) => { if (!m.ids) this.addModule(b, i, body); });
    }
  }

  /** Colliders for intact module i of build b, on body: its parts merged where they line up (model/builds.js modProxies). */
  addModule(b, i, body) {
    const sim = this.sim, R = sim.R, m = b.mods[i], cols = [];
    let px = this.proxies.get(m); if (!px) this.proxies.set(m, px = modProxies(m));
    for (const pt of px) {
      const f = compose(m.p, m.q, pt.c, pt.q);
      const d = R.ColliderDesc.cuboid(pt.h[0], pt.h[1], pt.h[2]).setTranslation(f.p[0], f.p[1], f.p[2])
        .setRotation({ x: f.q[0], y: f.q[1], z: f.q[2], w: f.q[3] }).setMass(pt.v * buildDensity(b, CFG)).setFriction(0.7).setRestitution(0.1)
        .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(CONTACT_EVENT_F);
      const c = sim.rapier.createCollider(d, body);
      cols.push(c); this.colMod.set(c.handle, [b.id, i]);
    }
    this.modCols.set(`${b.id}:${i}`, cols);
  }

  dropModule(bid, i) {
    const k = `${bid}:${i}`, cols = this.modCols.get(k); if (!cols) return;
    for (const c of cols) { this.colMod.delete(c.handle); this.sim.rapier.removeCollider(c, true); }
    this.modCols.delete(k);
  }

  /** A smash event: the module's parts become loose bodies, and modules cut off from the ground move as loose groups. */
  apart(ev) {
    const sim = this.sim, R = sim.R, b = sim.world.builds.find((x) => x.id === ev.b); if (!b) return;
    const m = b.mods[ev.m], oldId = m.body, old = this.bodies.get(oldId);
    this.dropModule(b.id, ev.m);
    const lv = old && !old.isFixed() ? old.linvel() : { x: 0, y: 0, z: 0 }, la = [lv.x, lv.y, lv.z];
    const av = old && !old.isFixed() ? old.angvel() : { x: 0, y: 0, z: 0 }, aa = [av.x, av.y, av.z];
    for (const l of ev.loose) {
      const body = sim.rapier.createRigidBody(sim.dynamic().setTranslation(l.p[0], l.p[1], l.p[2]).setRotation({ x: l.q[0], y: l.q[1], z: l.q[2], w: l.q[3] })
        .setLinvel(la[0], la[1], la[2]).setAngvel({ x: aa[0], y: aa[1], z: aa[2] }).setLinearDamping(0.05).setAngularDamping(0.2).setCcdEnabled(true));
      this.bodies.set(l.body, body); this.born.set(l.body, [sim.tick, b.id]);
      for (const i of l.mods) { this.dropModule(b.id, i); this.addModule(b, i, body); }
    }
    if (old && !old.isFixed() && !b.mods.some((x) => !x.ids && x.body === oldId)) { sim.rapier.removeRigidBody(old); this.bodies.delete(oldId); }

    // the parts, each where it was, moving as the module was: what happens next is ordinary physics
    const B = this.burst; this.burst = null;
    const v = B ? B.vSelf : la, w = B ? B.wSelf : aa;
    m.parts.forEach((pt, k) => {
      const l = compose(m.p, m.q, pt.c, pt.q), f = compose(ev.at.p, ev.at.q, l.p, l.q);
      // a smashed mailbox bursts (D212): its mail squirts out away from where it was hit, every which way, at
      // MAIL_SCATTER of how fast it was hit (the box's own sheets at half that), and paper flutters (air drag)
      let vk = v, wk = w, drag = 0.05;
      if (b.kind === 'mailbox') {
        const mail = PAPER.has(pt.mat) || pt.mat === 'parcel';
        const h = (j) => ((Math.imul(ev.parts[k] * 7 + j, 2654435761) >>> 0) / 4294967296) * 2 - 1, sp = (B ? B.sp : 0) * CFG.MAIL_SCATTER * (mail ? 1 : 0.5);
        let ox = B ? f.p[0] - B.P[0] : 0, oz = B ? f.p[2] - B.P[2] : 0; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
        const d = [ox + 0.8 * h(1), 0.25 + 0.35 * Math.abs(h(2)), oz + 0.8 * h(3)], dl = Math.hypot(...d);
        vk = [v[0] + d[0] / dl * sp, v[1] + d[1] / dl * sp, v[2] + d[2] / dl * sp]; wk = [h(4) * 8, h(5) * 8, h(6) * 8];
        if (PAPER.has(pt.mat)) drag = CFG.MAIL_DRAG;
      }
      const body = sim.rapier.createRigidBody(sim.dynamic().setTranslation(f.p[0], f.p[1] + 0.002, f.p[2]).setRotation({ x: f.q[0], y: f.q[1], z: f.q[2], w: f.q[3] })
        .setLinvel(vk[0], vk[1], vk[2]).setAngvel({ x: wk[0], y: wk[1], z: wk[2] }).setLinearDamping(drag).setAngularDamping(drag > 1 ? 1 : 0.3).setCcdEnabled(true));
      const c = sim.rapier.createCollider(R.ColliderDesc.cuboid(pt.h[0], pt.h[1], pt.h[2]).setMass(partMass(pt, buildDensity(b, CFG))).setFriction(0.7).setRestitution(0.1), body);
      this.bodies.set(ev.parts[k], body); this.partCol.set(c.handle, ev.parts[k]); this.born.set(ev.parts[k], [sim.tick, b.id]);
    });
    // what hit it goes on as if the module had not been there; the parts are in its way now, so it still pays for them
    if (B && B.other && B.otherPre) { const o = B.otherPre; B.other.setLinvel({ x: o[0], y: o[1], z: o[2] }, true); B.other.setAngvel({ x: o[3], y: o[4], z: o[5] }, true); }
  }

  /** A freeze event: those loose bodies of a build are scenery now (the model has their poses); they lose their physics. */
  freeze(ev) {
    const sim = this.sim, b = sim.world.builds.find((x) => x.id === ev.b);
    for (const { id } of ev.list) {
      this.born.delete(id);
      const body = this.bodies.get(id); if (!body) continue;
      if (b) b.mods.forEach((m, i) => { if (!m.ids && m.body === id) this.dropModule(b.id, i); });
      for (let i = 0, n = body.numColliders(); i < n; i++) this.partCol.delete(body.collider(i).handle);
      this.vel.delete(body.handle);
      sim.rapier.removeRigidBody(body); this.bodies.delete(id);
    }
  }

  /** Loose bodies old enough and slow enough to freeze: one 'freeze' event per build (sim.step calls it twice a second, at the end of the tick). */
  freezeDue() {
    const sim = this.sim, age = CFG.DEBRIS_FREEZE * 60, vmax = CFG.DEBRIS_FREEZE_V, due = new Map();
    for (const [id, [t0, bid]] of this.born) {
      if (sim.tick - t0 < age) continue;
      const body = this.bodies.get(id); if (!body) { this.born.delete(id); continue; }
      if (!body.isSleeping() && sim.tick - t0 < 2 * age) {          // still moving: wait, but not past twice the delay (a piece fallen out of the world)
        const v = body.linvel(), vx = v.x, vy = v.y, vz = v.z;
        if (Math.hypot(vx, vy, vz) > vmax) continue;
      }
      const t = body.translation(), p = [+t.x.toFixed(4), +t.y.toFixed(4), +t.z.toFixed(4)];
      const r = body.rotation(), q = [+r.x.toFixed(5), +r.y.toFixed(5), +r.z.toFixed(5), +r.w.toFixed(5)];
      let L = due.get(bid); if (!L) due.set(bid, L = []);
      L.push({ id, p, q });
    }
    for (const [bid, list] of due) sim.emit({ t: 'freeze', b: bid, list });
  }

  // ---- contacts and breaking ----
  /** From sim.onContact: a contact force event between colliders h1 and h2 with total force F (N). */
  onContact(h1, h2, F) {
    for (const [h, o] of [[h1, h2], [h2, h1]]) {
      const bm = this.colMod.get(h); if (!bm) continue;
      if (!this.hurts(h, o)) continue;
      const k = `${bm[0]}:${bm[1]}`, hit = this.hits.get(k);
      if (!hit) this.hits.set(k, { F, h, o, f: F });
      else { hit.F += F; if (F > hit.f) { hit.f = F; hit.h = h; hit.o = o; } }
    }
  }

  /** Does a push from collider o count against the module collider h? Wood, builds and the chipper (whole or wrecked) do; players do not. A loose group also breaks on the ground. */
  hurts(h, o) {
    const sim = this.sim;
    if (sim.colSeg.has(o) || this.partCol.has(o) || sim.chipper.solid(o) || sim.loader.solid(o)) return true;
    const om = this.colMod.get(o), hm = this.colMod.get(h);
    if (om) return true;
    if (o === sim.groundCol.handle) { const b = sim.world.builds.find((x) => x.id === hm[0]); return !!b && b.mods[hm[1]].body !== b.id; }
    return false;
  }

  /** A tether rope pressing on intact module mi of build bid with F newtons this tick (sim/water.js, D222): it counts
   *  toward breaking it as a contact force does. */
  ropeHit(bid, mi, F) {
    const k = `${bid}:${mi}`, cols = this.modCols.get(k); if (!cols || !cols.length) return;
    const hit = this.hits.get(k);
    if (!hit) this.hits.set(k, { F, h: cols[0].handle, o: -1, f: F }); else hit.F += F;
  }

  /** After the physics step (before sim.pavers.post, whose velocities from before the step it reads). */
  post() {
    const sim = this.sim;
    for (const [k, hit] of this.hits) {
      if (this.log) this.log.push({ tick: sim.tick, mod: k, F: Math.round(hit.F) });
      const bm = this.colMod.get(hit.h); if (!bm) continue;          // already broken this tick
      const b = sim.world.builds.find((x) => x.id === bm[0]);
      if (!b || hit.F < breakForce(b.mods[bm[1]], CFG)) continue;
      this.smash(bm[0], bm[1], hit);
    }
    this.hits.clear();
    this.vel.clear();
    for (const b of this.bodies.values()) {
      if (b.isFixed() || b.isSleeping()) continue;
      const v = b.linvel(), vx = v.x, vy = v.y, vz = v.z, w = b.angvel();
      this.vel.set(b.handle, [vx, vy, vz, w.x, w.y, w.z]);
    }
  }

  /** Velocity [6] of a body before this step. */
  preVel(body) {
    if (!body || body.isFixed()) return [0, 0, 0, 0, 0, 0];
    const v = this.vel.get(body.handle) || this.sim.pavers.vel.get(body.handle);
    if (v) return v;
    const l = body.linvel(), lx = l.x, ly = l.y, lz = l.z, a = body.angvel();
    return [lx, ly, lz, a.x, a.y, a.z];
  }

  smash(bid, mi, hit) {
    const sim = this.sim, w = sim.world, b = w.builds.find((x) => x.id === bid), m = b.mods[mi];
    const body = this.bodies.get(m.body), t = body.translation(), r = body.rotation();
    const at = { p: [t.x, t.y, t.z], q: [r.x, r.y, r.z, r.w] };
    // where it was hit, and how fast the two were closing there before this step
    const hc = sim.rapier.getCollider(hit.h), oc = hit.o >= 0 ? sim.rapier.getCollider(hit.o) : null;
    let P = null;
    if (hc && oc) {
      let sx = 0, sy = 0, sz = 0, n = 0;
      sim.rapier.contactPair(hc, oc, (man) => {
        for (let i = 0, k = man.numSolverContacts(); i < k; i++) { const p = man.solverContactPoint(i); sx += p.x; sy += p.y; sz += p.z; n++; }
      });
      if (n) P = [sx / n, sy / n, sz / n];
    }
    if (!P) { const c = hc ? hc.translation() : t; P = [c.x, c.y, c.z]; }
    const other = oc ? oc.parent() : null;
    const at2 = (bd, pre) => {
      if (!bd) return [0, 0, 0];
      const c = bd.worldCom(), rx = P[0] - c.x, ry = P[1] - c.y, rz = P[2] - c.z;
      return [pre[0] + pre[4] * rz - pre[5] * ry, pre[1] + pre[5] * rx - pre[3] * rz, pre[2] + pre[3] * ry - pre[4] * rx];
    };
    const selfPre = this.preVel(body), otherPre = other ? this.preVel(other) : null;
    const vs = at2(body.isFixed() ? null : body, selfPre), vo = other ? at2(other, otherPre) : [0, 0, 0];
    const rel = [vo[0] - vs[0], vo[1] - vs[1], vo[2] - vs[2]], sp = Math.hypot(rel[0], rel[1], rel[2]);
    this.burst = {
      P, sp, vSelf: selfPre.slice(0, 3), wSelf: selfPre.slice(3, 6),
      other: other && other.isDynamic() ? other : null, otherPre,
    };
    const { loose } = regroup(b, m.body, mi);
    sim.awards.broke(b.kind === 'car' ? 'car' : b.kind === 'mailbox' ? 'mailbox' : b.kind === 'wall' ? 'fence' : m.shape === 'shed' ? 'shed' : m.shape === 'room' || m.shape === 'found' ? 'house' : 'fence', hit.o);   // a sticker for whoever sent it (D107)
    const parts = m.parts.map(() => w.newId());
    sim.emit({ t: 'smash', b: bid, m: mi, at, parts, loose: loose.map((mods) => ({ body: w.newId(), mods, p: at.p, q: at.q })) });
    // a retaining wall: what of it starts inside the ground (its backfill, its footing) stays where it is (D204)
    if (b.kind === 'wall') {
      const list = [];
      m.parts.forEach((pt, k) => {
        const l = compose(m.p, m.q, pt.c, pt.q), f = compose(at.p, at.q, l.p, l.q);
        let deep = 0;
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
          const c = qrot(f.q, [sx * pt.h[0], sy * pt.h[1], sz * pt.h[2]]);
          deep = Math.max(deep, sim.groundY(f.p[0] + c[0], f.p[2] + c[2]) - (f.p[1] + c[1]));
        }
        if (deep > 0.03) list.push({ id: parts[k], p: f.p.map((v) => +v.toFixed(4)), q: f.q.map((v) => +v.toFixed(5)) });
      });
      if (list.length) sim.emit({ t: 'freeze', b: bid, list });
    }
  }

  /** Calls fn(id, translation, rotation, awake) for every loose body (for snapshots). */
  eachBody(fn) {
    for (const [id, b] of this.bodies) if (!b.isFixed()) fn(id, b.translation(), b.rotation(), !b.isSleeping());
  }
}
