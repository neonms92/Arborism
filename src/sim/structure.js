// Structure: what every fibre of every piece of wood is carrying, and what
// happens when fibres give way. Host only. See docs/DESIGN.md 3.
//
// Two regimes, one fibre model:
//  * STIFF  - while every fibre of a bundle is elastic, the wood on both sides
//    is one rigid body and load is shared between fibres by a static solve
//    (fibres.analyse). That solve is the exact stiff limit of the fibre model.
//  * LIVE   - a fibre zone (DESIGN 3.3, D157). Once any fibre of a bundle is
//    past ZONE_AT of its limit, in tension or in compression, the wood beyond
//    that bundle becomes its own rigid body, held to its parent by nothing but
//    the bundle's fibres acting as individual elastic-plastic springs that creep
//    under sustained compression (plus contact where saw kerfs close).
//    A patch takes in the stem a diameter either side of its face, across segment ends (D163). The new
//    body starts where the bending put it and every fibre starts carrying what
//    the static solve gave it, so the handoff does not jump. Hinging, tearing,
//    peeling, twisting off and coming free are not states: they are whatever the
//    surviving fibres do. A zone with nothing cut or broken in it that carries
//    well under its trigger turns back into stiff wood (calmCheck, D159).
//
// Rooted (fixed) pieces are created at the origin with identity rotation, so
// for them piece-local coordinates ARE world coordinates. The beam pass relies
// on that.
//
// Loose wood (D194) is checked the same way in its own body's coordinates: what
// it carries is its weight less what it takes to accelerate it with the body,
// plus what touches it, pushes it and holds it (movingStep). Wood beyond a fibre
// zone, a falling tree and a log on the ground strain, bend and crack like
// standing wood.

import * as THREE from '../../vendor/three/three.module.js';
import { CFG } from '../config.js';
import { segAxis, segLen, segMass, segCentroidT, segParam, segRadius, lerp3, junctionStrength } from '../model/world.js';
import { analyse, bundleBasis, layout, ringGraph, gapOf, barIn, makeBundle, fibreForces, isGone, spansOf, INTACT, CUT } from '../model/fibres.js';
import { Flex, frameApply, frameDir } from '../model/flex.js';

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const G = CFG.GRAVITY;
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3();
const ELASTIC = 0, CONTACT = 1, BROKEN = 2;     // live fibre states (BROKEN = splintered: still bears on its stump)
const OFF = 0, LIN = 1, CAP = 2;                // how a fibre is treated within one implicit step

export class Structure {
  constructor(sim) {
    this.sim = sim;
    this.beam = new Map();      // seg id -> {F:[3], M:[3]}  (distal force, moment about origin)
    this.live = new Map();      // distal piece id -> live joint
    this.noHit = new Map();     // seg id -> Set of piece ids it must not collide with (the wood it is still joined to)
    this.flex = new Flex(sim.world);   // elastic bending of the standing tree
    this.parting = [];          // joints that have let go but whose bodies have not moved apart yet
    this.rootOf = new Map();    // root seg of a live distal piece -> the parent piece (they overlap at the joint)
    this.inside = new Map();    // seg id -> Set of seg ids it was inside when they became separate bodies (D127)
    this.born = [];             // those pairs: {a, b, piece (the distal piece, while its joint holds), d0}
    this.told = new Map();      // seg id -> tick its zone was last toasted (ZONE_TOAST_GAP)
    this.extBodies = [];        // the bodies measureOthers looks at after this step
    this.ext = new WeakMap();   // body -> its speed at the end of the last step from its joints and gravity alone (D184)
    this.touch = new Map();     // seg id -> what touches it, smoothed (loose wood, movingStep, D194)
    this.curLoads = sim.loads;  // the point loads the beam pass is working with (piece-local)
    this.noZone = false;     // (movingStep's rules for the bundle it is checking)
    this.zoneAt = CFG.ZONE_AT;
  }

  /** Is this piece the standing tree, or still joined to it by fibres (through any number of live bundles)? */
  isHeld(piece) {
    for (let n = 0; n < 8; n++) {
      if (this.sim.world.pieces.get(piece)?.fixed) return true;
      const j = this.live.get(piece); if (!j) return false;
      piece = j.parent;
    }
    return false;
  }

  reset() {
    this.beam.clear(); this.touch.clear(); this.live.clear(); this.noHit.clear(); this.rootOf.clear(); this.parting.length = 0; this.inside.clear(); this.born.length = 0; this.flex.clear(); this.told.clear(); this.ext = new WeakMap();
  }

  onRemove(piece) {
    for (const [id, j] of [...this.live]) if (id === piece || j.parent === piece) this.endJoint(id, j);
  }

  step(dt) {
    const w = this.sim.world;
    // loose wood first (D194): a zone that forms there splits a moving body, and a joint's pull worked out for the
    // whole body before it split would then act on what is left of it (a 300 kg limb's pull on 60 kg of it)
    if (CFG.LOOSE_STRESS) for (const piece of [...w.pieces.values()]) if (w.pieces.has(piece.id) && !piece.fixed) this.movingStep(piece, dt);
    this.curLoads = this.sim.loads; FIELD = null; this.zoneAt = CFG.ZONE_AT;
    this.liveAll(dt);
    if (this.parting.length) this.checkParting();
    if (this.born.length && this.sim.tick % 3 === 0) this.checkInside();
    for (const piece of [...w.pieces.values()]) {
      if (!w.pieces.has(piece.id) || !piece.fixed) continue;
      this.beamPass(piece);
      for (const s of [...w.segsOf(piece.id)]) if (w.segs.has(s.id) && s.piece === piece.id) this.bundleStep(s);
    }
    this.curLoads = this.sim.loads; FIELD = null;
    // every fibre's change of length moves and tilts the disc at the end of its segment (model/flex.js)
    const clamped = new Set(); for (const j of this.live.values()) clamped.add(j.rootSeg);
    this.flex.update(dt, (s) => [s.f.e0, s.f.e1, s.f.e2], clamped);
  }

  /**
   * Loose wood: the same beam pass and fibre check as standing wood, in its own body's coordinates (D194). A body
   * that is not rooted carries, at each bit of its wood, that wood's weight less the force it takes to accelerate
   * it with the body (d'Alembert), plus every contact, push and fibre zone on it. The body's acceleration is the
   * one those known loads give it, so the loads always balance: anything this does not know about (a claw's joint,
   * friction) moves the wood as a whole and bends nothing. So a limb that hits the ground is bent by the ground's
   * push at its tip against the rest of the tree's inertia, and a log on two supports sags between them.
   */
  movingStep(piece, dt) {
    const sim = this.sim, w = sim.world, body = sim.bodies.get(piece.id);
    if (!body || !body.isDynamic()) return;
    const segs = w.segsOf(piece.id); if (!segs.length) return;
    if (body.isSleeping()) return;          // (at rest: its fibres keep what they last carried)
    // (a zone that formed this tick has not pulled yet: its fibres still carry what the static solve gave them)
    const hj = this.live.get(piece.id); if (hj && !hj.wl) return;
    const t = body.translation(), r = body.rotation();
    _qi.set(r.x, r.y, r.z, r.w).invert();
    const T = [t.x, t.y, t.z];
    const toL = (x, y, z) => { _vl.set(x - T[0], y - T[1], z - T[2]).applyQuaternion(_qi); return [_vl.x, _vl.y, _vl.z]; };
    const dirL = (x, y, z) => { _vl.set(x, y, z).applyQuaternion(_qi); return [_vl.x, _vl.y, _vl.z]; };
    const loads = [];
    // contacts: what touched each segment in the last physics step, where it touched. Smoothed over the wood's own
    // swing (a quarter of its slowest stem's period, and at least IMPACT_TAU): a beam cannot feel a blow faster than
    // it can bend, and Rapier stops a rigid log in one step, with the blow shared out between its contacts any old
    // way (a stem landing flat came apart on flat ground)
    let wmin = Infinity; for (const s of segs) { const om = this.flex.om.get(s.id); if (om > 0 && om < wmin) wmin = om; }
    const kc = Math.min(1, dt / Math.max(dt, CFG.IMPACT_TAU, Number.isFinite(wmin) ? Math.PI / (2 * wmin) : 0));
    for (const s of segs) {
      const col = sim.segCol.get(s.id); if (!col) continue;
      let F = [0, 0, 0], M = [0, 0, 0], P = [0, 0, 0], J = 0;
      sim.rapier.contactPairsWith(col, (oc) => {
        sim.rapier.contactPair(col, oc, (man, flipped) => {
          const n = man.normal(), nx = n.x, ny = n.y, nz = n.z, sg = flipped ? 1 : -1;
          for (let i = 0, k = man.numContacts(); i < k; i++) {
            const imp = man.contactImpulse(i); if (!(imp > 0)) continue;
            const lp = flipped ? man.localContactPoint2(i) : man.localContactPoint1(i), lx = lp.x, ly = lp.y, lz = lp.z;
            // (the point in the collider's frame -> world -> this body's frame)
            const ct = col.translation(), cq = col.rotation(), ctx = ct.x, cty = ct.y, ctz = ct.z;
            _vl.set(lx, ly, lz).applyQuaternion(_qc.set(cq.x, cq.y, cq.z, cq.w));
            const p = toL(_vl.x + ctx, _vl.y + cty, _vl.z + ctz), f = dirL(sg * nx * imp / dt, sg * ny * imp / dt, sg * nz * imp / dt);
            F[0] += f[0]; F[1] += f[1]; F[2] += f[2];
            const m = cross(p, f); M[0] += m[0]; M[1] += m[1]; M[2] += m[2];
            P[0] += p[0] * imp; P[1] += p[1] * imp; P[2] += p[2] * imp; J += imp;
          }
        });
      });
      let c = this.touch.get(s.id);
      if (!c) { if (!J) continue; this.touch.set(s.id, c = { F: [0, 0, 0], M: [0, 0, 0], p: lerp3(s.a, s.b, 0.5), tick: sim.tick }); }
      for (let k = 0; k < 3; k++) { c.F[k] += (F[k] - c.F[k]) * kc; c.M[k] += (M[k] - c.M[k]) * kc; }
      if (J) c.p = [P[0] / J, P[1] / J, P[2] / J];
      c.tick = sim.tick;
      if (!J && Math.hypot(c.F[0], c.F[1], c.F[2]) < 1) { this.touch.delete(s.id); continue; }
      const pf = cross(c.p, c.F);
      loads.push({ seg: s.id, p: c.p, f: c.F.slice(), m: [c.M[0] - pf[0], c.M[1] - pf[1], c.M[2] - pf[2]] });
    }
    // pushes this step (sim.applyForce: people, ropes, hands)
    for (const l of sim.movePush) {
      const s = w.segs.get(l.seg); if (!s || s.piece !== piece.id) continue;
      loads.push({ seg: l.seg, p: toL(l.p[0], l.p[1], l.p[2]), f: dirL(l.f[0], l.f[1], l.f[2]) });
    }
    // fibre zones: the pull of the fibres that hold this wood to its parent, and that hold its children to it
    for (const [id, j] of this.live) {
      const wl = j.wl; if (!wl) continue;
      const sg = id === piece.id ? 1 : j.parent === piece.id ? -1 : 0; if (!sg) continue;
      const seg = sg > 0 ? j.rootSeg : j.parentSeg, s = w.segs.get(seg); if (!s || s.piece !== piece.id) continue;
      const p = toL(wl[6], wl[7], wl[8]), f = dirL(sg * wl[0], sg * wl[1], sg * wl[2]), m = dirL(sg * wl[3], sg * wl[4], sg * wl[5]);
      loads.push({ seg, p, f, m, face: sg > 0 });
    }
    // the body's own mass, where its wood is (bent), as the beam pass counts it
    let Mt = 0; const c = [0, 0, 0], lumps = [];
    for (const s of segs) {
      const tc = segCentroidT(s), m = segMass(s);
      const pc = frameApply(this.flex.at(s.id, tc), lerp3(s.a, s.b, tc));
      lumps.push([m, pc, s]); Mt += m; for (let k = 0; k < 3; k++) c[k] += m * pc[k];
      if (s.leaf) { const pl = frameApply(this.flex.at(s.id, 1), s.b); lumps.push([s.leaf, pl]); Mt += s.leaf; for (let k = 0; k < 3; k++) c[k] += s.leaf * pl[k]; }
    }
    if (!(Mt > 0)) return;
    for (let k = 0; k < 3; k++) c[k] /= Mt;
    const gl = dirL(0, -G * body.gravityScale(), 0);
    // what the known loads do to the body: its acceleration (a at c, turning alpha)
    const Fk = [0, 0, 0], Mk = [0, 0, 0];
    for (const l of loads) {
      Fk[0] += l.f[0]; Fk[1] += l.f[1]; Fk[2] += l.f[2];
      const m = cross([l.p[0] - c[0], l.p[1] - c[1], l.p[2] - c[2]], l.f); Mk[0] += m[0]; Mk[1] += m[1]; Mk[2] += m[2];
      if (l.m) { Mk[0] += l.m[0]; Mk[1] += l.m[1]; Mk[2] += l.m[2]; }
    }
    const I = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const [m, p, s] of lumps) {
      const x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2], rr = x * x + y * y + z * z, q = [x, y, z];
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) I[a * 3 + b] += m * ((a === b ? rr : 0) - q[a] * q[b]);
      if (!s) continue;
      // (each segment is a rod, not a point: its own turning inertia, across and along it)
      const ax = segAxis(s), L = segLen(s), rr2 = ((s.r0 + s.r1) / 2) ** 2, Ip = m * (3 * rr2 + L * L) / 12, Ia = m * rr2 / 2;
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) I[a * 3 + b] += (a === b ? Ip : 0) + (Ia - Ip) * ax[a] * ax[b];
    }
    const al = solve3(I, Mk) || [0, 0, 0];
    // per kg of wood: its weight, less the body's acceleration (Fk / M plus that same weight), less its turning. On a
    // body nothing holds, weight bends nothing: the whole of it falls together
    FIELD = { g: [-Fk[0] / Mt, -Fk[1] / Mt, -Fk[2] / Mt], al, c };
    this.curLoads = loads;
    this.beamPass(piece);
    // Wood held by a fibre zone strains and bends but forms no zone of its own: the zone holding it is where it is
    // failing, and does the failing. (Zones there were built and measured, D194: a limb loaded near its strength
    // cracked into a chain of short light bodies one beyond the other, and those tore apart far below the limb's
    // strength, as in D185. Wood that nothing holds, falling or lying, cracks as standing wood does.)
    // And on wood nothing holds a zone forms only where the fibres are past their strength. How Rapier shares a blow
    // between the many points where a rigid log meets the ground is anyone's guess (any share of it balances), so
    // the stress it gives is only a rough one: a stem landing flat came apart at ZONE_AT, where real ones do not.
    const j = this.live.get(piece.id);
    this.zoneAt = CFG.LOOSE_ZONE_AT;
    for (const s of [...segs]) {
      if (!w.segs.has(s.id) || s.piece !== piece.id) continue;
      this.noZone = !!j;
      // a root segment's base is a free end or a fibre zone's face (the zone carries that): only a saw cut part way
      // along it is checked
      if (s.parent < 0 && !(s.f.at > 0)) { this.rootPlane(s, j); this.insideStep(s); continue; }
      this.bundleStep(s);
    }
    this.noZone = false; this.zoneAt = CFG.ZONE_AT;
    FIELD = null; this.curLoads = sim.loads;
  }

  // ---- beam analysis: total force and moment carried past each segment's base ----
  // Weights act where the wood actually is (bent shape, from the last tick), so a lean adds to the moment
  // that caused it. That feedback is what lets a tilt run away when too few fibres are left to resist it.
  beamPass(piece) {
    const w = this.sim.world, order = w.segsOf(piece.id), beam = this.beam;
    for (const s of order) {
      let b = beam.get(s.id); if (!b) beam.set(s.id, b = { F: [0, 0, 0], M: [0, 0, 0] });
      b.F[0] = b.F[1] = b.F[2] = b.M[0] = b.M[1] = b.M[2] = 0;
    }
    for (const l of this.curLoads) { const b = beam.get(l.seg); if (b) addLoad(b, l); }
    for (let i = order.length - 1; i >= 0; i--) {
      const s = order[i], b = beam.get(s.id);
      const tc = segCentroidT(s);
      addWeight(b, frameApply(this.flex.at(s.id, tc), lerp3(s.a, s.b, tc)), segMass(s));
      if (s.leaf) addWeight(b, frameApply(this.flex.at(s.id, 1), s.b), s.leaf);
      if (s.parent >= 0) {
        const pb = beam.get(s.parent);
        pb.F[0] += b.F[0]; pb.F[1] += b.F[1]; pb.F[2] += b.F[2];
        pb.M[0] += b.M[0]; pb.M[1] += b.M[1]; pb.M[2] += b.M[2];
      }
    }
  }

  // ---- one bundle in the stiff regime ----
  bundleStep(s) {
    const sim = this.sim, w = sim.world, f = s.f;
    if (f.ncut === f.n) { this.separate(s, false); return; }
    let F, M;
    if (f.at <= 0) { const b = this.beam.get(s.id); F = b.F; M = b.M; }
    else ({ F, M } = this.distalAt(s, f.at));
    // resolve the load in the bundle's own (bent) position and directions
    const fr = this.flex.at(s.id, f.at), a0 = segAxis(s), b0 = bundleBasis(a0);
    const ax = frameDir(fr, a0), u = frameDir(fr, b0.u), v = frameDir(fr, b0.v), C = frameApply(fr, lerp3(s.a, s.b, f.at)), cxF = cross(C, F);
    const Mc = [M[0] - cxF[0], M[1] - cxF[1], M[2] - cxF[2]];
    const R = segRadius(s, f.at), Nax = dot(F, ax), Mu = dot(Mc, u), Mv = dot(Mc, v);
    this.cutLoad = { seg: s.id, p: C, f: F, m: Mc };        // what the wood beyond the cut puts on it (separate())
    f.barOn = !!f.bar && f.barAt >= sim.tick - 1;      // the bar is in the kerf (D164)
    if (!analyse(f, R, Nax, Mu, Mv, segLen(s))) { this.separate(s, false); return; }
    if (f.ncut > 0 && !this.noZone && this.ripCheck(s, R, Nax, Mu, Mv)) return;
    // a fibre on its way to its limit, stretched or squeezed: from here on the fibres themselves decide (D157).
    // Early, while little is stored in the bend, so the handoff is gentle.
    // a branch union is stronger (collar) or weaker (included bark) than the wood either side of it
    const k = f.at <= 0 && s.parent >= 0 ? junctionStrength(w, s) : 1;
    if (zoneLoad(f) > this.zoneAt * k && (s.parent >= 0 || f.ncut > 0) && !this.noZone) { this.separate(s, true, f.maxT / CFG.MOR >= -f.minC / CFG.COMP ? 'stretched' : 'squeezed'); return; }
    if (this.insideStep(s)) return;
    // the saw has gone deep: the wood either side of the kerf moves as two bodies held by what is left, so the
    // kerf opens or sags shut as the wood itself does, and is drawn that way (D159)
    if (f.ncut > 0 && CFG.ZONE_SAW < 1 && !this.noZone) {
      let real = 0;
      for (let i = 0; i < f.n; i++) if (f.state[i] === CUT && !isGone(f, i)) real++;
      if (real >= CFG.ZONE_SAW * f.n) this.separate(s, true, 'saw');
    }
  }

  /** The load on segment s's wood at a plane t along it from everything beyond it: its children, the rest of the segment and point loads past t. */
  distalAt(s, t) {
    const sim = this.sim, w = sim.world, F = [0, 0, 0], M = [0, 0, 0], acc = { F, M };
    for (const k of w.kids(s.id)) {
      const b = this.beam.get(k); if (!b) continue;
      F[0] += b.F[0]; F[1] += b.F[1]; F[2] += b.F[2]; M[0] += b.M[0]; M[1] += b.M[1]; M[2] += b.M[2];
    }
    const tc = segCentroidT(s, t, 1);
    addWeight(acc, frameApply(this.flex.at(s.id, tc), lerp3(s.a, s.b, tc)), segMass(s, t, 1));
    if (s.leaf) addWeight(acc, frameApply(this.flex.at(s.id, 1), s.b), s.leaf);
    for (const l of this.curLoads) if (l.seg === s.id && segParam(s, l.p) >= t) addLoad(acc, l);
    return acc;
  }

  /**
   * The weakest place inside a whole segment (D185). Its fibres were only checked at its base, the thick end of a
   * tapering stem: a limb under a load near its tip is most stressed about two thirds out, and a segment there can
   * be a metre long, so the wood broke at a segment's base or not at all, well past its strength. The stress along
   * the segment is estimated from its section (plain beam theory, cheap) at INSIDE_N points; where it is highest and
   * above its base, and getting near a zone, that plane's fibres are solved as the base's are, and a zone forms
   * there if they say so. Returns true if one did.
   */
  insideStep(s) {
    const f = s.f;
    if (!(CFG.INSIDE_N > 0) || f.at > 0 || f.ncut || this.noZone) return false;
    const a0 = segAxis(s);
    const est = (t, F, M) => {
      const fr = this.flex.at(s.id, t), ax = frameDir(fr, a0), C = frameApply(fr, lerp3(s.a, s.b, t)), cxF = cross(C, F);
      const Mc = [M[0] - cxF[0], M[1] - cxF[1], M[2] - cxF[2]], N = dot(F, ax), mn = dot(Mc, ax);
      const Mb = Math.hypot(Mc[0] - mn * ax[0], Mc[1] - mn * ax[1], Mc[2] - mn * ax[2]), R = segRadius(s, t), A = Math.PI * R * R, Sm = Math.PI * R * R * R / 4;
      return Math.max((N / A + Mb / Sm) / CFG.MOR, (-N / A + Mb / Sm) / CFG.COMP);
    };
    const b0 = this.beam.get(s.id); if (!b0) return false;
    const e0 = est(0, b0.F, b0.M);
    let best = e0, tb = 0, Fb = null;
    // (not within a diameter of its base, which its base's own check covers, nor within two of a fibre zone at its
    // top: that zone's patch already takes in that wood, D163)
    const L = segLen(s);
    let face = false; for (const j of this.live.values()) if (j.parentSeg === s.id) { face = true; break; }
    for (let k = 1; k <= CFG.INSIDE_N; k++) {
      const t = k / (CFG.INSIDE_N + 1), D2 = 2 * segRadius(s, t);
      if (t * L < D2 || (face && (1 - t) * L < 2 * D2)) continue;
      const d = this.distalAt(s, t), e = est(t, d.F, d.M);
      if (e > best) { best = e; tb = t; Fb = d; }
    }
    if (!tb || best < 1.02 * e0 || best < 0.7 * this.zoneAt) return false;
    // solve the fibres there (keeping what the base's solve left on the bundle, if no zone forms)
    const keep = { e0: f.e0, e1: f.e1, e2: f.e2, maxT: f.maxT, minC: f.minC, load: f.load, closed: f.closed, Lf: f.Lf, sgn: f.sgn ? f.sgn.slice() : null };
    const back = () => { Object.assign(f, keep); if (keep.sgn) f.sgn.set(keep.sgn); f.at = 0; };
    f.at = tb;
    const fr = this.flex.at(s.id, tb), bs = bundleBasis(a0);
    const ax = frameDir(fr, a0), u = frameDir(fr, bs.u), v = frameDir(fr, bs.v), C = frameApply(fr, lerp3(s.a, s.b, tb)), cxF = cross(C, Fb.F);
    const Mc = [Fb.M[0] - cxF[0], Fb.M[1] - cxF[1], Fb.M[2] - cxF[2]];
    const R = segRadius(s, tb), ok = analyse(f, R, dot(Fb.F, ax), dot(Mc, u), dot(Mc, v), segLen(s));
    if (ok && zoneLoad(f) <= this.zoneAt) { back(); return false; }
    this.cutLoad = { seg: s.id, p: C, f: Fb.F, m: Mc };
    if (!ok) this.separate(s, false);
    else this.separate(s, true, f.maxT / CFG.MOR >= -f.minC / CFG.COMP ? 'stretched' : 'squeezed');
    // The wood between the segment's base and the new zone still bends as its base's check left it: its strains are
    // what place everything beyond it (model/flex.js), and taking the zone's strains for them moved the new body
    // off its path as it formed.
    if (s.f) { s.f.e0 = keep.e0; s.f.e1 = keep.e1; s.f.e2 = keep.e2; }
    return true;
  }

  /**
   * The bend of loose wood's root segment (D194): its base is a free end, or a fibre zone's face, which carries what
   * is there and bends over its own gauge (j.Lg). Only its strain plane, for its bend and its colours: the zone (or
   * nothing) decides how it fails.
   */
  rootPlane(s, j) {
    const f = s.f, b = this.beam.get(s.id);
    const zero = () => { f.e0 = f.e1 = f.e2 = 0; f.maxT = f.minC = 0; };
    if (!b) { zero(); return; }
    // (all of the piece is beyond its root's base except the zone's own pull, which acts on the face itself)
    const F = b.F.slice(), M = b.M.slice();
    for (const l of this.curLoads) if (l.face && l.seg === s.id) { const m = cross(l.p, l.f); for (let k = 0; k < 3; k++) { F[k] -= l.f[k]; M[k] -= m[k] + l.m[k]; } }
    const fr = this.flex.at(s.id, 0), a0 = segAxis(s), b0 = bundleBasis(a0);
    const ax = frameDir(fr, a0), u = frameDir(fr, b0.u), v = frameDir(fr, b0.v), C = frameApply(fr, s.a), cxF = cross(C, F);
    const Mc = [M[0] - cxF[0], M[1] - cxF[1], M[2] - cxF[2]], L = segLen(s);
    if (!analyse(f, segRadius(s, 0), dot(F, ax), dot(Mc, u), dot(Mc, v), L)) { zero(); return; }
    // (the first j.Lg of it is the zone's to bend)
    if (j) { const k = Math.max(0, L - j.Lg) / L; f.e1 *= k; f.e2 *= k; }
  }

  /** Where a segment is, in words for a toast: "the trunk 1.2 m up" or "a limb 6.0 m up" (above the tree's base). */
  whereIs(s, p) {
    const w = this.sim.world;
    let g = s, trunk = true, base = s;
    for (let n = 0; n < 400 && g.parent >= 0; n++) {
      const q = w.segs.get(g.parent); if (!q) break;
      if (Math.abs(g.a[0] - q.b[0]) + Math.abs(g.a[1] - q.b[1]) + Math.abs(g.a[2] - q.b[2]) > 1e-3) trunk = false;
      else for (const k of w.kids(q.id)) { const c = w.segs.get(k); if (c && c !== g && c.r0 > g.r0 && Math.abs(c.a[0] - q.b[0]) + Math.abs(c.a[1] - q.b[1]) + Math.abs(c.a[2] - q.b[2]) < 1e-3) trunk = false; }
      g = q; base = q;
    }
    const h = p.y - this.sim.segToWorld(base, base.a, _pb).y;
    return `${trunk ? 'the trunk' : 'a limb'} {len:${h.toFixed(2)}} up`;
  }

  // ---- splitting along the grain (DECISIONS D50) ----
  // Where fibres have been severed, the ones left carry what the severed ones did. Away from the cut the
  // load spreads back over the whole section, so along any lengthwise plane through the wood the difference
  // has to cross from one side to the other as shear, within BOND_LEN of the cut. If that shear is more
  // than the wood's SHEAR strength, the wood splits along that plane, provided one side is severed right
  // across: that side comes away and stays joined only to the wood above. Nothing here knows about
  // notches, back cuts or barber chairs: it is the same check for any pattern of severed fibres.
  ripCheck(s, R, Nax, Mu, Mv) {
    const f = s.f, n = f.n, Ly = layout(f.N, f.G), X = Ly.X, Y = Ly.Y;
    let real = 0, zlo = Infinity;
    for (let i = 0; i < n; i++) if (f.state[i] === CUT && !isGone(f, i)) { real++; if (f.zmin[i] < zlo) zlo = f.zmin[i]; }
    f.ripTau = 0;
    if (!real) return false;
    // the same wood and load with nothing severed (what it is like a little way above the cut)
    let ref = REF.get(f.N * 1000 + f.G); if (!ref) REF.set(f.N * 1000 + f.G, ref = makeBundle(f.N, f.G));
    ref.ncut = 0;
    for (let i = 0; i < n; i++) { const g = isGone(f, i); ref.state[i] = g ? CUT : INTACT; ref.zmin[i] = f.zmin[i]; ref.zmax[i] = f.zmax[i]; if (g) ref.ncut++; }
    if (ref.sgn) ref.sgn.fill(0);
    if (!analyse(ref, R, Nax, Mu, Mv)) return false;
    const T = fibreForces(f, R, _T), Tr = fibreForces(ref, R, _Tr);
    for (let i = 0; i < n; i++) _DT[i] = T[i] - Tr[i];
    // (a kerf whose faces bear carries its squeeze across the cut like wood: it counts as whole, D168)
    const { best, big, side } = worstSplit(f.N, f.G, R, (i) => isGone(f, i), (i) => f.state[i] === INTACT || f.act[i], shearOf(s));
    f.ripTau = best;
    if (!big) return false;
    const sim = this.sim, w = sim.world, L = segLen(s);
    if (zlo > 0.1) {
      // the cut is partway along this segment: first give the wood above it a segment of its own (next tick it splits)
      sim.emit({ t: 'divide', seg: s.id, at: Math.min(0.95, (zlo - 0.02) / L), newSeg: w.newId() });
      return true;
    }
    // the side that is severed right across comes away
    const h = [];
    for (let i = 0; i < n; i++) if (!isGone(f, i) && side(i)) h.push(i);
    // the stem carries on above this segment into its biggest child that starts at its top
    let cont = -1, cr = 0;
    for (const k of w.kids(s.id)) {
      const c = w.segs.get(k);
      if (Math.abs(c.a[0] - s.b[0]) + Math.abs(c.a[1] - s.b[1]) + Math.abs(c.a[2] - s.b[2]) < 1e-3 && c.r0 > cr) { cr = c.r0; cont = k; }
    }
    sim.emit({ t: 'rip', seg: s.id, h, newSeg: w.newId(), cont });
    if (this.isHeld(s.piece)) sim.toast('the wood is splitting along the grain');    // not on wood that is down (D195)
    return true;
  }

  /** Called by the saw after it severs fibres. */
  afterCut(s) { if (s.f.ncut === s.f.n) this.separate(s, false); }

  /**
   * Host handover (D104): a new host rebuilds the joint holding loose piece `piece` by its root segment from
   * the model and the last aux ({seg, stub, f}: f -128 = a broken fibre). Its geometry is what separate()
   * made it from: the face at the root segment's base. The state the old host kept (set, fold, gaps) is
   * not known, so the first step takes the pose the wood is in as its rest (j.settle).
   */
  restoreJoint(piece, rootSeg, parentSeg, forces) {
    const w = this.sim.world, r = w.segs.get(rootSeg), ps = w.segs.get(parentSeg);
    if (!r || !ps || !w.pieces.has(ps.piece)) return false;
    const f = r.f, n = f.n, ax = segAxis(r), { u, v } = bundleBasis(ax);
    const j = {
      parent: ps.piece, parentSeg, rootSeg, O: r.a.slice(), n: ax, u, v, R: r.r0, N: f.N, G: f.G, count: n,
      st: Uint8Array.from({ length: n }, (_, i) => (forces && forces[i] === -128 ? BROKEN : f.state[i] === CUT ? CONTACT : ELASTIC)),
      gap: Float32Array.from({ length: n }, (_, i) => (f.state[i] === CUT ? gapOf(f, i) : 0)),
      p: new Float32Array(n), cr: new Float32Array(n), force: new Float32Array(n), angle: 0, age: 2, settle: true,
      Lg: Math.max(0.15, segLen(r)), str: junctionStrength(w, r, parentSeg),
    };
    setGauge(j);
    this.live.set(piece, j);
    let set = this.noHit.get(parentSeg); if (!set) this.noHit.set(parentSeg, set = new Set());
    set.add(piece);
    this.rootOf.set(rootSeg, ps.piece);
    return true;
  }

  /** The wood beyond this bundle becomes its own body; live = still held by the bundle's fibres. */
  separate(s, live, why = null) {
    const sim = this.sim, w = sim.world, f = s.f;
    let at = f.at;
    if (at < 0.03) at = s.parent >= 0 ? 0 : 0.03;
    if (at > 0.97) at = 0.97;
    const ax = segAxis(s), { u, v } = bundleBasis(ax), O = lerp3(s.a, s.b, at), R = segRadius(s, at);
    const L = layout(f.N, f.G), n = f.n;
    const parent = s.piece, parentSeg = at > 0 ? s.id : s.parent;
    const newPiece = w.newId(), newSeg = at > 0 ? w.newId() : s.id;
    const j = live ? {
      parent, parentSeg, rootSeg: newSeg, O, n: ax, u, v, R, N: f.N, G: f.G, count: n,
      st: Uint8Array.from(f.state, (x) => (x === CUT ? CONTACT : ELASTIC)),
      gap: Float32Array.from({ length: n }, (_, i) => (f.state[i] === CUT ? gapOf(f, i) : 0)),
      p: new Float32Array(n), cr: new Float32Array(n), force: new Float32Array(n), angle: 0, age: 0,
      Lg: Math.max(0.15, segLen(s) * (1 - at)),      // length of grain the fibres strain over (setGauge sets it, D163)
      str: at > 0 || s.parent < 0 ? 1 : junctionStrength(w, s),      // a branch union's own strength
      // what each fibre carried in the static solve a tick ago (N): the first live step starts it there (D157)
      carry: f.e0 || f.e1 || f.e2 ? this.carryNow(s, n) : null,
    } : null;
    // A patch is centred on the damage, not on a segment (D163): a notch or back cut that runs on past either end
    // of this segment cut the same fibres there, so they are severed here too, their gap the whole of the opening.
    if (j) { this.patchWindow(j, s, at); setGauge(j); }
    // what made it a zone, and where: a toast and a marker on the wood (view/zones.js), so a player can see it happen
    if (j && why) {
      const P = sim.segToWorld(s, O, _pa), where = this.whereIs(s, P), last = this.told.get(s.id) ?? -1e9;
      const mv = !w.pieces.get(s.piece)?.fixed;       // (on loose wood: a blow, the ground's or a log's, made it, D194)
      // wood no longer joined to the standing tree cracks without a word or a ring: only the tree's own are told (D195)
      const q = !this.isHeld(s.piece);
      sim.emit({ t: 'zone', why, p: [+P.x.toFixed(3), +P.y.toFixed(3), +P.z.toFixed(3)], r: +R.toFixed(3), n: ax.slice(), ...(mv ? { mv: 1 } : {}), ...(q ? { q: 1 } : {}) });
      if (sim.tick - last > CFG.ZONE_TOAST_GAP / CFG.TICK && !q) { this.told.set(s.id, sim.tick); sim.toast(`Fibres taking over (${why}): ${where}`); }
    }
    const fr = this.bentPose(s, at, O, at > 0 ? this.flex.at(s.id, at) : this.flex.joint(s.id));
    // and where it was a tick ago: standing wood that bends is moving, and the body starts at the speed it had (D185)
    const f0 = fr && this.bentPose(s, at, O, at > 0 ? this.flex.at(s.id, at, true) : this.flex.joint(s.id, true), true);
    const face = at > 0 ? this.flex.at(s.id, at) : this.flex.joint(s.id);
    sim.partFrame = fr ? { q: fr.q.slice(), t: fr.t.slice(), q0: f0 ? f0.q : null, t0: f0 ? f0.t : null, face } : null;      // where this wood is right now, bend included
    sim.partLive = !!j;      // (the wood is still held by its fibres: awards waits for it to part, D176)
    sim.emit({ t: 'split', seg: s.id, at, newSeg, newPiece });
    sim.partLive = false;
    this.findInside(newPiece, parent, newSeg, parentSeg, !!j);
    if (!j) return;
    // the standing wood goes on carrying what the wood beyond it put on it (the joint's own pull, j.rf, is smoothed
    // from here): starting it at nothing let the stump spring straight under the new body in one tick (D159)
    const cl = this.cutLoad;
    if (cl && cl.seg === s.id) j.rf = [cl.f[0], cl.f[1], cl.f[2], cl.m[0], cl.m[1], cl.m[2]];
    this.live.set(newPiece, j);
    let set = this.noHit.get(parentSeg); if (!set) this.noHit.set(parentSeg, set = new Set());
    set.add(newPiece);
    this.rootOf.set(newSeg, parent);
    sim.segCol.get(parentSeg)?.setActiveHooks(sim.R.ActiveHooks.FILTER_CONTACT_PAIRS);
    sim.segCol.get(newSeg)?.setActiveHooks(sim.R.ActiveHooks.FILTER_CONTACT_PAIRS);
  }

  /**
   * The stem on either side of a new patch's face (at `at` on s), as far as PATCH_REACH diameters: for each segment,
   * where its base is along the stem from the face and which of the patch's fibres each of its fibres is. Fibres
   * already cut there are cut in the patch, with their opening joined to whatever this segment's own cut left; and
   * the saw (and the test harness) cut the patch's fibres wherever it bites within reach (windowFibre).
   */
  patchWindow(j, s, at) {
    const w = this.sim.world, L = segLen(s), reach = Math.max(0.15, CFG.PATCH_REACH * 2 * j.R);
    const f = s.f, n = j.count, lo = new Float32Array(n).fill(Infinity), hi = new Float32Array(n).fill(-Infinity);
    for (let i = 0; i < n; i++) if (f.state[i] === CUT && !isGone(f, i)) { lo[i] = f.zmin[i] - at * L; hi[i] = f.zmax[i] - at * L; }
    const win = [], LJ = layout(j.N, j.G);
    const visit = (g, off) => {
      const gf = g.f, Lg = layout(gf.N, gf.G), { u, v } = bundleBasis(segAxis(g)), map = new Int16Array(gf.n);
      for (let k = 0; k < gf.n; k++) {
        // the same line of wood: its offset across the stem in the patch's own (u, v)
        const ox = u[0] * Lg.X[k] + v[0] * Lg.Y[k], oy = u[1] * Lg.X[k] + v[1] * Lg.Y[k], oz = u[2] * Lg.X[k] + v[2] * Lg.Y[k];
        const x = ox * j.u[0] + oy * j.u[1] + oz * j.u[2], y = ox * j.v[0] + oy * j.v[1] + oz * j.v[2];
        let best = 0, bd = Infinity;
        for (let i = 0; i < n; i++) { const d = (LJ.X[i] - x) ** 2 + (LJ.Y[i] - y) ** 2; if (d < bd) { bd = d; best = i; } }
        map[k] = best;
        if (gf.state[k] !== CUT || isGone(gf, k)) continue;
        // (of its spans of wood taken out, the one nearest the face, D188)
        const sp = spansOf(gf, k); let a = Infinity, b = -Infinity, bq = Infinity;
        for (let q = 0; q < sp.length; q += 2) { const a1 = off + sp[q], b1 = off + sp[q + 1], d = a1 > 0 ? a1 : b1 < 0 ? -b1 : 0; if (d < bq) { bq = d; a = a1; b = b1; } }
        if (b < -reach || a > reach) continue;
        if (a < lo[best]) lo[best] = a;
        if (b > hi[best]) hi[best] = b;
      }
      win.push({ seg: g.id, off, map });
    };
    // up the stem from the face, then down it
    let off = (1 - at) * L;
    for (let g = w.segs.get(w.stemNext(s.id)); g && off < reach; g = w.segs.get(w.stemNext(g.id))) { visit(g, off); off += segLen(g); }
    off = -at * L;
    for (let g = s; off > -reach;) {
      const p = g.parent >= 0 ? w.segs.get(g.parent) : null;
      if (!p || w.stemNext(p.id) !== g.id) break;
      off -= segLen(p); visit(p, off); g = p;
    }
    for (let i = 0; i < n; i++) {
      if (!(hi[i] >= lo[i])) continue;
      j.st[i] = CONTACT; j.gap[i] = hi[i] - lo[i] + CFG.KERF_WIDTH;
    }
    j.win = win; j.reach = reach;
  }

  /** The patch (and its fibre) that fibre k of segment seg, at z along it, belongs to: [piece, joint, i] or null. */
  /** The bar lies in the kerf of fibre i of segment s at z this tick (D164): in a patch's reach, the patch's fibre. */
  barInKerf(s, i, z) {
    // the zone's own two segments: its fibres are the bundle's, one for one (as the saw finds them, saw.js)
    for (const j of this.live.values()) if (j.rootSeg === s.id || j.parentSeg === s.id) { if (i < j.count && j.st[i] === CONTACT) markBar(j, i, this.sim.tick); return; }
    const wf = this.windowFibre(s.id, i, z);
    if (wf) markBar(wf[1], wf[2], this.sim.tick); else barIn(s.f, i, this.sim.tick);
  }

  windowFibre(seg, k, z) {
    for (const [id, j] of this.live) {
      if (!j.win) continue;
      for (const e of j.win) if (e.seg === seg && Math.abs(e.off + z) < j.reach && k < e.map.length) return [id, j, e.map[k]];
    }
    return null;
  }

  /**
   * What each fibre of s's bundle carries right now (N), for a zone's first step (D157, D162). From the bend the
   * wood actually has (flex: phi and stretch), not the static answer it is swinging towards: the rod is still
   * on its way there when a cut lets go, and fibres that started at the static forces would jolt it.
   */
  carryNow(s, n) {
    const f = s.f, e = this.flex.st.get(s.id), R = segRadius(s, f.at);
    if (!e || e.loose || !e.L) return Float32Array.from(fibreForces(f, R, _T).subarray(0, n));
    const { u, v } = bundleBasis(segAxis(s)), L = e.L;
    const keep = [f.e0, f.e1, f.e2];
    f.e0 = e.ext; f.e2 = (e.phi[0] * u[0] + e.phi[1] * u[1] + e.phi[2] * u[2]) / L; f.e1 = -(e.phi[0] * v[0] + e.phi[1] * v[1] + e.phi[2] * v[2]) / L;
    const out = Float32Array.from(fibreForces(f, R, _T).subarray(0, n));
    [f.e0, f.e1, f.e2] = keep;
    return out;
  }

  /**
   * Where a new body should start (D157). A rigid body cannot be bent, but the wood it is made of was: frame
   * `fr` is the cut face's, and the wood beyond it curved on from there. Turned about the face so that its
   * centre of mass sits where the bent wood's was, the body's weight has the same lever on the zone's fibres
   * as the static solve gave it, so the fibres that carry on that solve's forces hold it where it is instead of
   * springing it straight.
   */
  bentPose(s, at, O, fr, prev = false) {
    if (!fr) return fr;
    const w = this.sim.world, straight = [0, 0, 0], bent = [0, 0, 0];
    let M = 0;
    const add = (g, t0) => {
      const m = segMass(g, t0, 1), tc = segCentroidT(g, t0, 1), p = lerp3(g.a, g.b, tc);
      const parts = [[m, p, this.flex.at(g.id, tc, prev)], [g.leaf || 0, g.b, this.flex.at(g.id, 1, prev)]];
      for (const [mm, pp, f] of parts) {
        if (!mm) continue;
        const ps = frameApply(fr, pp), pb = frameApply(f, pp);
        for (let k = 0; k < 3; k++) { straight[k] += mm * ps[k]; bent[k] += mm * pb[k]; }
        M += mm;
      }
    };
    for (const id of w.subtree(s.id)) { const g = w.segs.get(id); if (g) add(g, id === s.id ? at : 0); }
    if (!(M > 0)) return fr;
    const C = frameApply(fr, O);
    _pa.set(straight[0] / M - C[0], straight[1] / M - C[1], straight[2] / M - C[2]);
    _pb.set(bent[0] / M - C[0], bent[1] / M - C[1], bent[2] / M - C[2]);
    if (_pa.lengthSq() < 1e-8 || _pb.lengthSq() < 1e-8) return fr;
    _qa.setFromUnitVectors(_pa.normalize(), _pb.normalize());
    _qb.set(fr.q[0], fr.q[1], fr.q[2], fr.q[3]).premultiply(_qa);
    _pa.set(fr.t[0] - C[0], fr.t[1] - C[1], fr.t[2] - C[2]).applyQuaternion(_qa);
    return { q: [_qb.x, _qb.y, _qb.z, _qb.w], t: [C[0] + _pa.x, C[1] + _pa.y, C[2] + _pa.z] };
  }

  // The last fibre has gone. The two bodies may still overlap where they were joined (colliders know
  // nothing of notches), so they only start colliding with each other once the overlap has gone. That is
  // judged by the colliders themselves: while they are merely touching (a butt lying on its stump) they
  // must collide, or the wood falls through.
  endJoint(id, j) {
    this.sim.awards.parted(id);
    unforce(this.sim, id, j);
    this.live.delete(id);
    this.parting.push({ id, j });
  }
  unfilter(id, j) {
    this.rootOf.delete(j.rootSeg);
    const set = this.noHit.get(j.parentSeg);
    if (set) { set.delete(id); if (!set.size) this.noHit.delete(j.parentSeg); }
  }
  checkParting() {
    const sim = this.sim, w = sim.world;
    this.parting = this.parting.filter(({ id, j }) => {
      const a = w.segs.get(j.rootSeg), b = w.segs.get(j.parentSeg);
      if (a && b && sim.bodies.has(a.piece) && sim.bodies.has(b.piece)) {
        const ca = sim.segCol.get(a.id), cb = sim.segCol.get(b.id);
        let deep = 0;
        const probe = (c, piece) => {
          if (!c) return;
          for (const s of w.segsOf(piece)) {
            const o = sim.segCol.get(s.id); if (!o || o === c) continue;
            const hit = c.contactCollider(o, 0);
            if (hit && -hit.distance > deep) deep = -hit.distance;
          }
        };
        probe(ca, b.piece); probe(cb, a.piece);                 // the pairs the joint's filter covers
        // still inside each other where they were joined: let them come apart, but only ever further apart.
        // Sinking deeper than they already were is not coming apart, so from then on they collide.
        if (j.partDepth === undefined) j.partDepth = deep;
        if (deep > CFG.PART_OVERLAP && deep <= j.partDepth + CFG.PART_OVERLAP) { j.partDepth = Math.min(j.partDepth, deep); return true; }
      }
      this.unfilter(id, j);
      return false;
    });
  }

  // ---- wood that is inside other wood when it becomes its own body (D127) ----
  // A grown tree's limbs can pass through its trunk or through each other: harmless while they are one rigid
  // body. The moment such a limb becomes its own body, the contact solver would push it out of the wood it is
  // in, and the fibres still holding it pull it back, so the contact force climbs by tens of kN a tick (360 kN
  // in a few ticks was seen), lands on the standing wood as a load and snaps whatever it touches. Real wood
  // cannot be inside other wood, so there is nothing real to push: every such pair ignores each other, the way
  // the two sides of a live joint do. While the joint holds, its fibres decide; once the wood has come free
  // they are let apart by the same rule as a parted joint (checkParting): only ever further apart, and they
  // collide again once they are clear or sink deeper than they were.
  findInside(piece, parent, rootSeg, parentSeg, live) {
    const sim = this.sim, w = sim.world, lim = CFG.PART_OVERLAP;
    const ball = (s) => {
      const a = sim.segToWorld(s, s.a, _pa), b = sim.segToWorld(s, s.b, _pb);
      return [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, a.distanceTo(b) / 2 + Math.max(s.r0, s.r1)];
    };
    const other = w.segsOf(parent).map((s) => ({ s, c: sim.segCol.get(s.id), o: ball(s) })).filter((x) => x.c);
    for (const s of w.segsOf(piece)) {
      const c = sim.segCol.get(s.id); if (!c) continue;
      const m = ball(s);
      for (const x of other) {
        if (s.id === rootSeg && x.s.id === parentSeg) continue;           // the joint itself (rootOf, checkParting)
        const d = Math.hypot(m[0] - x.o[0], m[1] - x.o[1], m[2] - x.o[2]);
        if (d > m[3] + x.o[3]) continue;
        const hit = c.contactCollider(x.c, 0);
        if (!hit || -hit.distance <= lim) continue;
        this.born.push({ a: s.id, b: x.s.id, piece: live ? piece : null, d0: live ? undefined : -hit.distance });
        for (const [p, q] of [[s.id, x.s.id], [x.s.id, s.id]]) { let set = this.inside.get(p); if (!set) this.inside.set(p, set = new Set()); set.add(q); }
        c.setActiveHooks(sim.R.ActiveHooks.FILTER_CONTACT_PAIRS); x.c.setActiveHooks(sim.R.ActiveHooks.FILTER_CONTACT_PAIRS);
      }
    }
  }
  checkInside() {
    const sim = this.sim, w = sim.world, lim = CFG.PART_OVERLAP;
    this.born = this.born.filter((e) => {
      const ca = sim.segCol.get(e.a), cb = sim.segCol.get(e.b), sa = w.segs.get(e.a), sb = w.segs.get(e.b);
      let keep = !!(ca && cb && sa && sb && sa.piece !== sb.piece);
      if (keep && !(e.piece !== null && this.live.has(e.piece))) {
        const hit = ca.contactCollider(cb, 0), deep = hit ? -hit.distance : 0;
        if (e.d0 === undefined) e.d0 = deep;
        keep = deep > lim && deep <= e.d0 + lim;
        if (keep) e.d0 = Math.min(e.d0, deep);
      }
      if (!keep) for (const [p, q] of [[e.a, e.b], [e.b, e.a]]) { const set = this.inside.get(p); if (set) { set.delete(q); if (!set.size) this.inside.delete(p); } }
      return keep;
    });
  }

  /** Saw severed fibres of a live bundle. */
  cutLive(id, idx) {
    const j = this.live.get(id); if (!j) return;
    for (const i of idx) if (j.st[i] === ELASTIC) { j.st[i] = CONTACT; j.gap[i] = CFG.KERF_WIDTH; }
    setGauge(j);
  }

  // ---- one bundle in the live regime: every fibre is a spring between two bodies ----
  /**
   * Every live joint's step (D182): each one's fibres first (livePrep), then the joints that pull on the same
   * moving body are solved together, so a light body between two joints (a barber chair's slab between its stump
   * and the trunk) is held by both at once instead of each joint finding its own answer as if the other were not
   * there; then each joint's forces and fibre states (post).
   */
  liveAll(dt) {
    const cs = [];
    for (const [id, j] of [...this.live]) { const c = this.livePrep(id, j, dt); if (c) cs.push(c); }
    for (const c of cs) this.feedOthers(c);
    if (cs.length > 1) {
      const root = cs.map((_, i) => i), find = (a) => { while (root[a] !== a) a = root[a] = root[root[a]]; return a; };
      for (let a = 0; a < cs.length; a++) for (let b = a + 1; b < cs.length; b++) if (shares(cs[a], cs[b])) root[find(a)] = find(b);
      const groups = new Map();
      for (let a = 0; a < cs.length; a++) { const r = find(a); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(cs[a]); }
      for (const g of groups.values()) this.liveSolve(g);
    } else for (const c of cs) this.liveSolve([c]);
    for (const c of cs) if (!c.dead) c.post();
    this.notePredicted(cs, dt);
  }

  /**
   * What else pushes and pulls on the wood a joint holds (D184). The fibre solve knows its own pull, gravity and the
   * other joints; Rapier then adds everything else in its own step: a person standing on a limb, a weight hung from
   * it, a rope, the ground. Unseen, that load arrived a tick after the fibres had settled their pull, so the fibres
   * had to stretch further every tick to catch the wood, and a limb snapped under a person a fifth of its strength.
   * So each body's speed after a step is compared with what the joints and gravity alone would have given it
   * (notePredicted), and that difference, the load from everything else, is taken to act again over this step.
   */
  // Called right after Rapier's step: what moved each body besides its joints and gravity. (Not at the next step: by
  // then the players and the saw have pushed it again, and those pushes the fibre solve sees for itself.)
  measureOthers(dt) {
    const tick = this.sim.tick, kf = Math.min(1, dt / Math.max(dt, CFG.LIVE_LOAD_TAU));
    if (!this.extBodies.length) return;
    const alive = new Set(this.sim.bodies.values());       // (a body removed this step must not be touched)
    for (const X of this.extBodies) {
      const r = this.ext.get(X); if (!r) continue;
      if (r.tick !== tick || !alive.has(X)) { this.ext.delete(X); continue; }
      const lv = X.linvel(), v = { x: lv.x, y: lv.y, z: lv.z }, w = X.angvel(), d = [v.x - r.v[0], v.y - r.v[1], v.z - r.v[2], w.x - r.w[0], w.y - r.w[1], w.z - r.w[2]];
      // (smoothed: the wood's own answer to its fibres comes back through a contact a tick later, and fed back at
      // once it would ring)
      if (!r.f) r.f = d; else for (let a = 0; a < 6; a++) r.f[a] += (d[a] - r.f[a]) * kf;
      r.seen = tick;
    }
    this.extBodies.length = 0;
  }
  feedOthers(c) {
    if (!(CFG.LIVE_LOAD_TAU > 0)) return;
    const uu = c.uu, k = c.csub;
    for (const [X, sg] of [[c.B, 1], [c.P, -1]]) {
      if (!X.isDynamic()) continue;
      const r = this.ext.get(X); if (!r || !r.f || r.seen !== this.sim.tick - 1) continue;
      const cm = X.worldCom(), [lx, ly, lz, ax, ay, az] = r.f;
      const rx = c.O[0] - cm.x, ry = c.O[1] - cm.y, rz = c.O[2] - cm.z;
      uu[0] += sg * k * (lx + ay * rz - az * ry); uu[1] += sg * k * (ly + az * rx - ax * rz); uu[2] += sg * k * (lz + ax * ry - ay * rx);
      uu[3] += sg * k * ax; uu[4] += sg * k * ay; uu[5] += sg * k * az;
    }
  }
  /** Each body's speed at the end of this step from its joints' pull and gravity alone (feedOthers). */
  notePredicted(cs, dt) {
    const acc = new Map();
    const add = (X, sg, lam, O) => {
      if (!alive.has(X) || !X.isDynamic()) return;
      let a = acc.get(X); if (!a) acc.set(X, a = [0, 0, 0, 0, 0, 0]);
      if (!lam) return;
      const cm = X.worldCom(), rx = O[0] - cm.x, ry = O[1] - cm.y, rz = O[2] - cm.z, F = [sg * lam[0], sg * lam[1], sg * lam[2]];
      a[0] += F[0]; a[1] += F[1]; a[2] += F[2];
      a[3] += sg * lam[3] + ry * F[2] - rz * F[1]; a[4] += sg * lam[4] + rz * F[0] - rx * F[2]; a[5] += sg * lam[5] + rx * F[1] - ry * F[0];
    };
    // (after the joints' post: their kicks are in the speeds already, their steady pull is still to act; a body a
    // joint split off in its post is gone)
    const alive = new Set(this.sim.bodies.values());
    for (const c of cs) { const lam = c.dead ? null : c.steady; add(c.B, 1, lam, c.O); add(c.P, -1, lam, c.O); }
    const G = CFG.GRAVITY, tick = this.sim.tick;
    for (const [X, a] of acc) {
      if (!alive.has(X)) continue;
      // (read each Rapier getter out before the next: they may hand back the same buffer)
      const im = X.invMass(), e = X.effectiveWorldInvInertia().elements, I = [e[0], e[1], e[2], e[1], e[3], e[4], e[2], e[4], e[5]];
      const lv = X.linvel(), v = { x: lv.x, y: lv.y, z: lv.z }, av = X.angvel(), w = { x: av.x, y: av.y, z: av.z };
      const dw = [I[0] * a[3] + I[1] * a[4] + I[2] * a[5], I[3] * a[3] + I[4] * a[4] + I[5] * a[5], I[6] * a[3] + I[7] * a[4] + I[8] * a[5]];
      const old = this.ext.get(X), pa = this.sim.pushes.get(X), pd = pa ? pushSpeed(X, pa, dt) : [0, 0, 0, 0, 0, 0];
      this.extBodies.push(X);
      this.ext.set(X, { tick, seen: old ? old.seen : -1, f: old ? old.f : null, v: [v.x + im * a[0] + pd[0], v.y + im * a[1] + pd[1] - G * dt * X.gravityScale(), v.z + im * a[2] + pd[2]], w: [w.x + dw[0] + pd[3], w.y + dw[1] + pd[4], w.z + dw[2] + pd[5]] });
    }
  }

  /** The fibres of a group of live joints over this step, by active set (see livePrep); several at once share bodies. */
  liveSolve(g) {
    const G = g.length;
    if (G === 1) {
      const c = g[0], W = c.W, D = c.D, uu = c.uu, wr = c.wr, ue = c.ue, dt = c.dt, Am = _A;
      for (let iter = 0; iter < 12; iter++) {
        c.build();
        //   lambda = dt (w0 - D (u + W lambda))    =>   (I + dt D W) lambda = dt (w0 - D u),   D = (dt + damp) K
        const rhs = [0, 0, 0, 0, 0, 0];
        for (let a = 0; a < 6; a++) {
          let du = 0;
          for (let b = 0; b < 6; b++) {
            du += D[a * 6 + b] * uu[b];
            let acc = 0; for (let k = 0; k < 6; k++) acc += D[a * 6 + k] * W[k * 6 + b];
            Am[a * 6 + b] = (a === b ? 1 : 0) + dt * acc;
          }
          rhs[a] = dt * (wr[a] - du);
        }
        const Ak = Am.slice(), lam = solve6(Am, rhs);
        if (!lam) { c.dead = true; this.endJoint(c.id, c.j); return; }
        c.Ak = Ak;
        c.lam = lam;
        for (let a = 0; a < 6; a++) { let acc = uu[a]; for (let b = 0; b < 6; b++) acc += W[a * 6 + b] * lam[b]; ue[a] = acc; }
        if (!c.check()) break;
      }
      // the part of the pull that answers the speed the wood has now (post)
      if (c.Ak) { const r = [0, 0, 0, 0, 0, 0]; for (let a = 0; a < 6; a++) { let du = 0; for (let b = 0; b < 6; b++) du += D[a * 6 + b] * c.u0[b]; r[a] = -dt * du; } c.lamV = solve6(c.Ak, r); }
      return;
    }
    // how an impulse at one joint moves the wood at another, through the bodies they share
    const Xm = new Array(G * G).fill(null);
    for (let a = 0; a < G; a++) for (let b = 0; b < G; b++) Xm[a * G + b] = a === b ? g[a].W : crossMobility(g[a], g[b]);
    const N = 6 * G, Am = new Float64Array(N * N), rhs = new Float64Array(N);
    for (let iter = 0; iter < 12; iter++) {
      for (const c of g) c.build();
      Am.fill(0);
      for (let a = 0; a < G; a++) {
        const D = g[a].D, uu = g[a].uu, wr = g[a].wr, dt = g[a].dt;
        for (let r = 0; r < 6; r++) {
          let du = 0; for (let k = 0; k < 6; k++) du += D[r * 6 + k] * uu[k];
          rhs[6 * a + r] = dt * (wr[r] - du);
          Am[(6 * a + r) * N + 6 * a + r] = 1;
        }
        for (let b = 0; b < G; b++) {
          const M = Xm[a * G + b]; if (!M) continue;
          for (let r = 0; r < 6; r++) for (let q = 0; q < 6; q++) {
            let acc = 0; for (let k = 0; k < 6; k++) acc += D[r * 6 + k] * M[k * 6 + q];
            Am[(6 * a + r) * N + 6 * b + q] += dt * acc;
          }
        }
      }
      const lam = solveN(Am.slice(), rhs.slice(), N);
      if (!lam) { for (const c of g) { c.dead = true; this.endJoint(c.id, c.j); } return; }
      g.Ak = Am.slice();
      let changed = false;
      for (let a = 0; a < G; a++) {
        const c = g[a], ue = c.ue;
        c.lam = Array.from(lam.subarray(6 * a, 6 * a + 6));
        for (let r = 0; r < 6; r++) ue[r] = c.uu[r];
        for (let b = 0; b < G; b++) {
          const M = Xm[a * G + b]; if (!M) continue;
          for (let r = 0; r < 6; r++) { let acc = 0; for (let q = 0; q < 6; q++) acc += M[r * 6 + q] * lam[6 * b + q]; ue[r] += acc; }
        }
        if (c.check()) changed = true;
      }
      if (!changed) break;
    }
    // the part of each pull that answers the speeds the wood has now (post)
    if (g.Ak) {
      const r = new Float64Array(N);
      for (let a = 0; a < G; a++) { const D = g[a].D, u0 = g[a].u0, dt = g[a].dt; for (let q = 0; q < 6; q++) { let du = 0; for (let k = 0; k < 6; k++) du += D[q * 6 + k] * u0[k]; r[6 * a + q] = -dt * du; } }
      const lv = solveN(g.Ak, r, N);
      if (lv) for (let a = 0; a < G; a++) g[a].lamV = Array.from(lv.subarray(6 * a, 6 * a + 6));
    }
  }

  // One live joint's fibres up to the solve: which have snapped, each one's strain, and the system for the step.
  // Returns the joint's step (its build, check and post), or null if it has ended.
  livePrep(id, j, dt) {
    const sim = this.sim, B = sim.bodies.get(id), P = sim.bodies.get(j.parent);
    if (!B || !P) { this.endJoint(id, j); return null; }
    unforce(sim, id, j);
    j.age++;
    const L = layout(j.N, j.G), n = L.n, R = j.R, X = L.X, Y = L.Y;
    const A = L.dA * R * R, h = L.cs * R;
    // (each joint keeps its own working arrays: the joints that share a body are solved together, D182)
    const bf = j._buf && j._buf.n === n ? j._buf : (j._buf = liveBuf(n));
    // a fibre reaches MOR having stretched TENS_STRAIN of its length, and COMP having shortened COMP_STRAIN of it
    // a branch union (j.str) is stronger or weaker than plain wood, not stiffer: strengths and strains scale together
    const ks0 = j.str || 1;
    const Ft = CFG.MOR * A * ks0, Fc = CFG.COMP * CFG.LIVE_COMP_X * A * ks0, ey = CFG.TENS_STRAIN * j.Lg * ks0, ec = CFG.COMP_STRAIN * j.Lg * ks0;
    // how far a fibre stretches before it snaps: a fraction of its own length, or failing that FIBRE_STRETCH (D54)
    const stretch = (CFG.BREAK_STRAIN > 0 ? CFG.BREAK_STRAIN * j.Lg : CFG.FIBRE_STRETCH) * ks0;
    const kt = Ft / ey, kc = Fc / ec, ks = 0.4 * kt, ply = Math.min(h, CFG.FIBRE_PLY);
    const barOn = !!j.bar && j.barAt >= sim.tick - 1, bw = CFG.KERF_WIDTH - CFG.KERF_CLEAR;   // the bar in the kerf (D164)
    // frames: the bundle face on the parent (O, u, v, nrm) and the same face carried by the distal body
    // the parent's side of the bundle rides on the (possibly bent) segment it grows from
    const ps = sim.world.segs.get(j.parentSeg) || { id: -1, piece: j.parent };
    const Ow = sim.segToWorld(ps, j.O, bf.O), nw = sim.segDirToWorld(ps, j.n, bf.nn, 1), uw = sim.segDirToWorld(ps, j.u, bf.u, 1), vw = sim.segDirToWorld(ps, j.v, bf.v, 1);
    const Ob = sim.toWorld(id, j.O, bf.Ob), ub = sim.dirToWorld(id, j.u, bf.ub), vb = sim.dirToWorld(id, j.v, bf.vb);
    // relative rotation of the distal body, as a rotation vector
    const qp = P.rotation(), qb = B.rotation();
    _qa.set(qb.x, qb.y, qb.z, qb.w).multiply(_qb.set(qp.x, qp.y, qp.z, qp.w).invert());
    if (_qa.w < 0) { _qa.x = -_qa.x; _qa.y = -_qa.y; _qa.z = -_qa.z; _qa.w = -_qa.w; }
    const sh = Math.hypot(_qa.x, _qa.y, _qa.z), ang = 2 * Math.atan2(sh, _qa.w), sc = sh > 1e-9 ? ang / sh : 2;
    const th = [_qa.x * sc, _qa.y * sc, _qa.z * sc], nv = [nw.x, nw.y, nw.z];
    const tn = dot(th, nv), thp = [th[0] - tn * nv[0], th[1] - tn * nv[1], th[2] - tn * nv[2]];
    const bend = Math.hypot(thp[0], thp[1], thp[2]);
    j.angle = bend;
    // the part of the fold the fibres have taken as a set (kept in the parent face's u, v so it turns with it)
    const fs = j.fold || (j.fold = [0, 0]);
    // a new zone starts with the bend it has as its fibres' rest fold: the static solve's fibre forces (j.carry)
    // already hold that bend, so the fibres' own stiffness must not also push it straight (D157)
    if (j.carry && bend > 1e-9) { fs[0] = thp[0] * uw.x + thp[1] * uw.y + thp[2] * uw.z; fs[1] = thp[0] * vw.x + thp[1] * vw.y + thp[2] * vw.z; }
    const set = [fs[0] * uw.x + fs[1] * vw.x, fs[0] * uw.y + fs[1] * vw.y, fs[0] * uw.z + fs[1] * vw.z];

    // Fibre force law over this step (implicit):  f = k (e + (dt + damp) * rate),  clamped to [-Fc, Ft]
    // (severed faces: [-Fc, 0]).  e = elongation now (less plastic set), rate = elongation rate at the END
    // of the step. The end-of-step motion depends on all the forces, so: assume every fibre is inside its
    // limits, solve the 6-DOF system, clamp the ones that are not, and repeat (active set).
    const dOx = Ob.x - Ow.x, dOy = Ob.y - Ow.y, dOz = Ob.z - Ow.z;
    const E = bf.E, RX = bf.RX, RY = bf.RY, RZ = bf.RZ, SX = bf.SX, SY = bf.SY, SZ = bf.SZ, mode = bf.mode, capF = bf.capF;
    const DEL = bf.DEL, RATE = bf.RATE, KF = bf.KF, flips = bf.flips;
    let alive = 0, kOwn = 0, mOwn = 0, cFold = 0;
    // Fibres are bonded to their neighbours (the wood between them). A bonded strip folds as one piece, so a
    // fibre's fold strain grows with its distance from the middle of its strip, not just its own thickness:
    // thick hinges are quicker to tear, thin strips still fold far (D49).
    // (bonds run round each growth ring and, weaker, across from one ring to the next, D176)
    const gr = ringGraph(j.N, j.G), bond = j.bond && j.bond.length === gr.E ? j.bond : (j.bond = new Uint8Array(gr.E).fill(1));
    const grp = groupStrips(n, gr, bond, j.st);
    // fold direction across the face: a fibre at s = r . (n x axis) > 0 is on the stretched side of the fold
    let fu = 0, fv = 0;
    if (bend > 1e-9) {
      const bx = thp[0] / bend, by = thp[1] / bend, bz = thp[2] / bend;
      const dx = nv[1] * bz - nv[2] * by, dy = nv[2] * bx - nv[0] * bz, dz = nv[0] * by - nv[1] * bx;
      fu = dx * uw.x + dy * uw.y + dz * uw.z; fv = dx * vw.x + dy * vw.y + dz * vw.z;
    }
    const SF = _SF, GC = _GC, GN = _GN;
    for (let g = 0; g < grp.count; g++) { GC[g] = 0; GN[g] = 0; }
    for (let i = 0; i < n; i++) { SF[i] = (X[i] * fu + Y[i] * fv) * R; const g = grp.of[i]; if (g >= 0) { GC[g] += SF[i]; GN[g]++; } }
    for (let g = 0; g < grp.count; g++) GC[g] /= GN[g];
    const snapped = _snapped; let nSnap = 0;
    for (let i = 0; i < n; i++) {
      const x = X[i] * R, y = Y[i] * R;
      // d = where this fibre's end on the distal body is, relative to its root on the parent
      const dx = dOx + x * (ub.x - uw.x) + y * (vb.x - vw.x), dy = dOy + x * (ub.y - uw.y) + y * (vb.y - vw.y), dz = dOz + x * (ub.z - uw.z) + y * (vb.z - vw.z);
      const del = dx * nv[0] + dy * nv[1] + dz * nv[2];          // elongation along the grain
      SX[i] = dx - del * nv[0]; SY[i] = dy - del * nv[1]; SZ[i] = dz - del * nv[2];   // sideways slip
      RX[i] = dOx + x * ub.x + y * vb.x; RY[i] = dOy + x * ub.y + y * vb.y; RZ[i] = dOz + x * ub.z + y * vb.z;   // lever from O
      DEL[i] = del;
      if (j.settle) { if (j.st[i] === ELASTIC) j.p[i] = del; else if (del + j.gap[i] < 0) j.gap[i] = -del; }   // restoreJoint: as it is now is at rest
      else if (j.carry) {
        // a new zone: every fibre carries on with the force the static solve gave it, so the new body neither
        // drops nor jumps. The geometry already holds most of it (the body starts in the bent pose); the set
        // takes up the rest. A closed kerf goes on bearing what it bore.
        const c = j.carry[i];
        if (j.st[i] === ELASTIC) j.p[i] = del - c / (c > 0 ? kt : kc);
        else if (c < 0) j.gap[i] = Math.max(0, c / kc - del);
      }
      if (j.st[i] !== ELASTIC) continue;
      const fold = bend * (ply / 2 + (grp.of[i] >= 0 ? Math.max(0, SF[i] - GC[grp.of[i]]) : 0));
      // (a new zone's fibres start from the static solve's state: their stretch so far is in the set, j.p, D159)
      if (del - j.p[i] > stretch - fold || (j.carry ? del - j.p[i] : del) + fold > stretch || (j.surge && j.surge[i])
        || Math.hypot(SX[i], SY[i], SZ[i]) > CFG.FIBRE_SLIP || bend > CFG.BEND_MAX) { j.st[i] = BROKEN; snapped[nSnap++] = i; }
    }
    // A fibre that snaps unloads into the fibres bonded to it. If a bond cannot carry what that fibre was
    // pulling, it splits and the crack turns along the grain (the neighbour lives on: green wood tears
    // fibrously); if it can, the stress goes into the neighbour and the crack runs across it, as long as that
    // neighbour is itself in tension.
    // (Its pull is shared between the neighbours it was bonded to: one snaps only if that share on top of what it
    // already carries is more than it can hold. Snapping any neighbour in tension, however lightly loaded, let one
    // fibre's failure run right across a hinge that was carrying a few per cent of its strength, D163.)
    // (the wood from one growth ring to the next holds RING_BOND of what wood along a ring does, D176)
    const cap = CFG.SHEAR * h * CFG.BOND_LEN, capRing = cap * CFG.RING_BOND;
    for (let q = 0; q < nSnap; q++) {
      const i = snapped[q], Fi = Math.max(0, (j.force[i] || 0) * Ft);
      let held = 0;
      for (let t = gr.off[i]; t < gr.off[i + 1]; t++) {
        const e = gr.adj[t], k = gr.a[e] === i ? gr.b[e] : gr.a[e];
        if (bond[e] && j.st[k] === ELASTIC) held++;
      }
      for (let t = gr.off[i]; t < gr.off[i + 1]; t++) {
        const e = gr.adj[t], k = gr.a[e] === i ? gr.b[e] : gr.a[e];
        if (!bond[e]) continue;
        if (j.st[k] !== ELASTIC || Fi > (gr.across[e] ? capRing : cap)) { bond[e] = 0; continue; }
        if ((j.force[k] || 0) > 0 && (j.force[k] || 0) * Ft + Fi / Math.max(1, held) > Ft) { j.st[k] = BROKEN; snapped[nSnap++] = k; }
      }
    }
    j.settle = false; j.carry = null;
    const cr = j.cr || (j.cr = new Float32Array(n)), pl = j.pl || (j.pl = new Float32Array(n));
    (j.lastDel || (j.lastDel = new Float32Array(n))).set(DEL.subarray(0, n));
    for (let i = 0; i < n; i++) {
      const del = DEL[i];
      if (j.st[i] === ELASTIC) {
        // its own fold: a fibre bundle is many thin plies of real fibre that slide on each other when it is
        // folded, so it is as stiff and strong in bending as FIBRE_PLY-thick layers (stretched on the outside of
        // each ply, crushed on the inside), not as one solid block h thick (D52)
        alive++; kOwn += kt * h * ply / 12; cFold += kt * h * h / 12 * CFG.FOLD_DAMP; mOwn += Ft * ply * Fc / (2 * (Ft + Fc));
        // a fibre found beyond its elastic range has already stretched or crushed that far: it takes a set
        // (a fibre that has stretched past its strength is pulling out of the wood around it, as a splinter does:
        // what holds it is the grain it is still bonded along, less the further it has come out, D163)
        const eyi = ey * soft(pl[i], stretch);
        if (del - j.p[i] - cr[i] > eyi) { pl[i] += del - cr[i] - eyi - j.p[i]; j.p[i] = del - cr[i] - eyi; } else if (del - j.p[i] - cr[i] < -ec) j.p[i] = del - cr[i] + ec;
        E[i] = del - j.p[i] - cr[i];
      } else {
        // severed faces: touching once the gap has closed. The wood either side of them is wood like any
        // other: it gives elastically up to its crushing strain, and wood pushed in further than that has
        // crushed to fit and never springs back (D19, D157). So a closed kerf goes on bearing what it bore
        // when its zone formed, and cannot spring back more than a fibre can.
        // (while the bar lies in the kerf its faces close on the bar, D164)
        // A bar only takes up room the kerf still has when it is first counted there (the bar was in the kerf all
        // along: a zone that forms, or a bar counted again, must not squeeze the faces at once, D168)
        if (barOn && j.bar[i] && !(j.gb[i] >= 0)) j.gb[i] = Math.min(bw, Math.max(0, del + j.gap[i]));
        const gb = barOn && j.bar[i] ? j.gb[i] : 0;
        if (del + j.gap[i] - gb < -ec) j.gap[i] = -del - ec + gb;
        E[i] = del + j.gap[i] - gb;
      }
      mode[i] = j.st[i] === ELASTIC || E[i] <= 0 ? LIN : OFF;    // OFF = not touching
      KF[i] = j.st[i] === ELASTIC && E[i] > 0 ? kt : kc;      // stiffer or softer depending on which way it is strained
    }
    if (!alive) { this.endJoint(id, j); if (j.age > 1 && this.isHeld(j.parent)) { const m = sim.weightOf(id); sim.toast(isFinite(m) ? `It came free: {mass:${Math.round(m)}}` : 'It came free'); } return null; }

    const W = bf.W; for (let a = 0; a < 36; a++) W[a] = 0;
    addInvMass(W, B, Ow); addInvMass(W, P, Ow);
    // The fibres' pull is applied as a steady force over the step (below), so Rapier integrates it in each of its
    // substeps together with gravity. Over n substeps a steady acceleration moves a body (n+1)/2n of what it does
    // to its speed, and the force law below needs where the wood will BE: so the solve works in that displacement
    // (rate = distance moved / dt). Applied as one impulse while gravity acted per substep, a hanging body crept
    // away from its fibres by G dt^2 (n-1)/2n every tick (1 mm at 60 Hz) and tore a hinge apart in tension (D163).
    const nsub = Math.max(1, sim.rapier.integrationParameters?.numSolverIterations || 1), csub = (nsub + 1) / (2 * nsub);
    for (let a = 0; a < 36; a++) W[a] *= csub;
    const vB = B.linvel(), wB = B.angvel(), cB = B.worldCom(), vP = P.linvel(), wP = P.angvel(), cP = P.worldCom();
    const uu = [
      vB.x + (wB.y * (Ow.z - cB.z) - wB.z * (Ow.y - cB.y)) - vP.x - (wP.y * (Ow.z - cP.z) - wP.z * (Ow.y - cP.y)),
      vB.y + (wB.z * (Ow.x - cB.x) - wB.x * (Ow.z - cB.z)) - vP.y - (wP.z * (Ow.x - cP.x) - wP.x * (Ow.z - cP.z)),
      vB.z + (wB.x * (Ow.y - cB.y) - wB.y * (Ow.x - cB.x)) - vP.z - (wP.x * (Ow.y - cP.y) - wP.y * (Ow.x - cP.x)),
      wB.x - wP.x, wB.y - wP.y, wB.z - wP.z,
    ];
    const u0 = uu.slice();                               // (the speed it has now; what follows is what will act on it)
    if (!P.isDynamic()) uu[1] -= csub * G * dt;          // gravity is about to act on the distal body only
    // and so are the pushes on either body this step (a person's weight, a rope, a hand: sim.applyForce, D184)
    for (const [X, sg] of [[B, 1], [P, -1]]) {
      const a = X.isDynamic() && sim.pushes.get(X); if (!a) continue;
      const d = pushSpeed(X, a, dt), cm = X.worldCom(), rx = Ow.x - cm.x, ry = Ow.y - cm.y, rz = Ow.z - cm.z, k = sg * csub;
      uu[0] += k * (d[0] + d[4] * rz - d[5] * ry); uu[1] += k * (d[1] + d[5] * rx - d[3] * rz); uu[2] += k * (d[2] + d[3] * ry - d[4] * rx);
      uu[3] += k * d[3]; uu[4] += k * d[4]; uu[5] += k * d[5];
    }
    const coef = dt + CFG.FIBRE_DAMP, K = bf.K, D = bf.D, ue = [0, 0, 0, 0, 0, 0], wr = [0, 0, 0, 0, 0, 0];
    let lam = null, ownCap = false, mcx = 0, mcy = 0, mcz = 0;
    flips.fill(0, 0, n);
    const step = { id, j, dt, B, P, O: [Ow.x, Ow.y, Ow.z], csub, W, D, uu, u0, wr, ue, lam: null, lamV: null, dead: false, steady: null };
    // the fibres' stiffness and pull, each in the state it is in now (D: what a change of speed does to their pull)
    step.build = () => {
      for (let a = 0; a < 36; a++) K[a] = 0;
      wr.fill(0);
      for (let i = 0; i < n; i++) {
        const m = mode[i], el = j.st[i] === ELASTIC;
        if (m === OFF && !el) continue;
        const fa = m === LIN ? KF[i] * E[i] : m === CAP ? capF[i] : 0, kl = el ? ks : 0;
        const fx = -fa * nv[0] - kl * SX[i], fy = -fa * nv[1] - kl * SY[i], fz = -fa * nv[2] - kl * SZ[i];
        wr[0] += fx; wr[1] += fy; wr[2] += fz;
        wr[3] += RY[i] * fz - RZ[i] * fy; wr[4] += RZ[i] * fx - RX[i] * fz; wr[5] += RX[i] * fy - RY[i] * fx;
        addStiffness(K, nv, m === LIN ? KF[i] : 0, kl, RX[i], RY[i], RZ[i]);
      }
      // each fibre also resists being bent over its own thickness (what a thin hinge strip has left)
      if (ownCap) { wr[3] += mcx; wr[4] += mcy; wr[5] += mcz; }
      else {
        wr[3] -= kOwn * (thp[0] - set[0]); wr[4] -= kOwn * (thp[1] - set[1]); wr[5] -= kOwn * (thp[2] - set[2]);
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) K[(3 + a) * 6 + 3 + b] += kOwn * ((a === b ? 1 : 0) - nv[a] * nv[b]);
      }
      for (let a = 0; a < 36; a++) D[a] = coef * K[a];
      // plies rubbing on each other as a fibre folds: a drag on how fast it folds (D53)
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) D[(3 + a) * 6 + 3 + b] += cFold * ((a === b ? 1 : 0) - nv[a] * nv[b]);
    };
    // the solve has moved the wood at the joint by ue: which fibres does that put outside their limits?
    step.check = () => {
      let changed = false;
      for (let i = 0; i < n; i++) {
        const el = j.st[i] === ELASTIC;
        if (!el && mode[i] === OFF && E[i] > 0.002) continue;
        const rate = nv[0] * (ue[0] + ue[4] * RZ[i] - ue[5] * RY[i]) + nv[1] * (ue[1] + ue[5] * RX[i] - ue[3] * RZ[i]) + nv[2] * (ue[2] + ue[3] * RY[i] - ue[4] * RX[i]);
        RATE[i] = rate;
        const f = KF[i] * (E[i] + coef * rate);
        let want = LIN, cf = 0;
        if (el) { const Fti = Ft * soft(pl[i], stretch); if (f > Fti) { want = CAP; cf = Fti; } else if (f < -Fc) { want = CAP; cf = -Fc; } }
        else if (f >= 0) want = OFF; else if (f < -Fc) { want = CAP; cf = -Fc; }
        if (want !== mode[i] || (want === CAP && cf !== capF[i])) {
          // An active set can cycle (a fibre flips between its two caps, or two fibres trade places) and
          // leave an inconsistent impulse that launches a piece. A fibre goes from one cap to the other
          // only through LIN, and one that keeps changing is held in the conservative state: elastic
          // fibres stay linear (a stiff implicit spring only dissipates), broken faces let go.
          if (flips[i] >= 3) continue;
          if (mode[i] === CAP && want === CAP) { want = LIN; cf = 0; }
          if (++flips[i] >= 3) { want = el ? LIN : OFF; cf = 0; }
          mode[i] = want; capF[i] = cf; changed = true;
        }
      }
      if (!ownCap && mOwn > 0) {
        const ex = thp[0] - set[0] + coef * ue[3], ey = thp[1] - set[1] + coef * ue[4], ez = thp[2] - set[2] + coef * ue[5];
        const en = ex * nv[0] + ey * nv[1] + ez * nv[2], px = ex - en * nv[0], py = ey - en * nv[1], pz = ez - en * nv[2];
        const mm = kOwn * Math.hypot(px, py, pz);
        if (mm > mOwn) { const q = -mOwn / Math.hypot(px, py, pz); mcx = px * q; mcy = py * q; mcz = pz * q; ownCap = true; changed = true; }
      }
      return changed;
    };
    // what the fibres carry after the step, and what they do to the bodies
    step.post = () => {
    lam = step.lam;
    // what each fibre ended up carrying; fibres at a limit take a permanent set
    for (let i = 0; i < n; i++) {
      if (j.st[i] === BROKEN && mode[i] === OFF) { j.force[i] = NaN; continue; }
      const f = mode[i] === LIN ? KF[i] * (E[i] + coef * RATE[i]) : mode[i] === CAP ? capF[i] : 0;
      j.force[i] = j.st[i] === BROKEN ? NaN : f / Ft;
      if (j.st[i] === ELASTIC && mode[i] === CAP) {
        const np = DEL[i] + dt * RATE[i] - cr[i] - capF[i] / (capF[i] > 0 ? kt : kc);
        if (capF[i] > 0 && np > j.p[i]) pl[i] += np - j.p[i];
        j.p[i] = np;
      }
    }
    // for the kerf overlay (kerfs()): what the kerf faces bear, what the wood across them carries, the narrowest gap
    {
      let kz = 0, kw = 0, kg = Infinity;
      for (let i = 0; i < n; i++) {
        if (j.st[i] === ELASTIC) { kw += j.force[i] * Ft; continue; }
        if (j.st[i] !== CONTACT) continue;
        kz -= Math.min(0, j.force[i] * Ft); kg = Math.min(kg, DEL[i] + j.gap[i] - (barOn && j.bar[i] ? j.gb[i] : 0));
      }
      j.kzKerf = kz; j.kzWood = kw; j.kzGap = kg;
    }
    // Creep (D157): squeezed wood keeps shortening under a load it holds, more the closer that load is to
    // crushing it, towards CREEP_X times its elastic shortening at the crushing load, over CREEP_TAU. Unloaded,
    // it slowly recovers. This is what lets a deep cut sag shut over seconds below the crushing point.
    if (CFG.CREEP_TAU > 0) {
      const kr = Math.min(1, dt / CFG.CREEP_TAU);
      for (let i = 0; i < n; i++) {
        if (j.st[i] !== ELASTIC) { cr[i] = 0; continue; }
        const f = j.force[i] * Ft, el = f < 0 ? f / kc : 0;
        cr[i] += (CFG.CREEP_X * el * Math.min(1, -f / Fc) - cr[i]) * kr;
      }
    }
    // a fibre whose pull has grown SURGE_RATIO times within SURGE_TIME is jerked apart: it snaps next step (D54)
    const KS = Math.max(1, Math.round(CFG.SURGE_TIME / dt));
    if (CFG.SURGE_RATIO > 0) {
      if (!j.hist || j.hist.length !== KS * n) { j.hist = new Float32Array(KS * n); j.histAt = 0; j.histN = 0; j.surge = new Uint8Array(n); }
      const row = j.histAt * n, full = j.histN >= KS;
      for (let i = 0; i < n; i++) {
        const f = j.st[i] === ELASTIC ? j.force[i] : 0, old = j.hist[row + i];
        if (full && old >= CFG.SURGE_MIN && f >= CFG.SURGE_RATIO * old) j.surge[i] = 1;
        j.hist[row + i] = f;
      }
      j.histAt = (j.histAt + 1) % KS; j.histN++;
    } else j.surge = null;
    if ((sim.tick + id) % 4 === 0 && this.liveRip(id, j, Ft)) return;       // the crack runs a segment every 4 ticks
    // a fold past what the fibres can hold elastically stays folded (D20, D52)
    if (ownCap && kOwn > 0) {
      const tx = thp[0] + dt * ue[3], ty = thp[1] + dt * ue[4], tz = thp[2] + dt * ue[5];
      const tn2 = tx * nv[0] + ty * nv[1] + tz * nv[2], qx = tx - tn2 * nv[0], qy = ty - tn2 * nv[1], qz = tz - tn2 * nv[2];
      const ex = qx - set[0], ey = qy - set[1], ez = qz - set[2], el = Math.hypot(ex, ey, ez);
      if (el > 1e-12) {
        const keep = mOwn / kOwn / el, sx = qx - ex * keep, sy = qy - ey * keep, sz = qz - ez * keep;
        fs[0] = sx * uw.x + sy * uw.y + sz * uw.z; fs[1] = sx * vw.x + sy * vw.y + sz * vw.z;
      }
    }
    // How the fibres' pull reaches the bodies. The solve finds where the wood will be (above): the loads that act all
    // through the step (gravity, pushes, the fibres' own pull) move it (n+1)/2n as far as they change its speed, the
    // speed it already has moves it all the way. So the part of the pull that answers the wood's own speed (lamV,
    // liveSolve) is a kick at the start of the step, as a stiff spring gives it, and the rest is a steady force.
    // (All of it as a steady force stopped the wood in the right place but left it with 1/csub times the speed it
    // had, the other way: the wood buzzed from tick to tick at a speed it never had, and a climber's weight, which
    // eases off as the wood under them drops, pumped it, D184.)
    {
      const lv = step.lamV, Fdt = [0, 0, 0, 0, 0, 0], J = [0, 0, 0, 0, 0, 0];
      for (let a = 0; a < 6; a++) { const v = lv ? lv[a] : 0; J[a] = csub * v; Fdt[a] = lam[a] - v; }
      j.fB = wrench(B, Fdt, Ow, 1 / dt); kick(B, J, Ow, 1);
      // (what the fibres put on the distal body over the step, about the face: loose wood's beam pass, D194)
      j.wl = [(Fdt[0] + J[0]) / dt, (Fdt[1] + J[1]) / dt, (Fdt[2] + J[2]) / dt, (Fdt[3] + J[3]) / dt, (Fdt[4] + J[4]) / dt, (Fdt[5] + J[5]) / dt, Ow.x, Ow.y, Ow.z];
      if (P.isDynamic()) { j.fP = wrench(P, Fdt, Ow, -1 / dt); kick(P, J, Ow, -1); }
      step.steady = Fdt;
    }
    if (!P.isDynamic() && sim.world.segs.has(j.parentSeg)) {
      // what the fibres pull on the standing tree with goes into its own load sharing
      // (smoothed: a stiff solve chatters from tick to tick, and the tree's fibres should feel the load, not the chatter)
      const rf = j.rf || (j.rf = [0, 0, 0, 0, 0, 0]), kf = Math.min(1, dt / CFG.CONTACT_TAU);
      for (let a = 0; a < 6; a++) rf[a] += (-lam[a] / dt - rf[a]) * kf;
      sim.loads.push({ seg: j.parentSeg, p: [Ow.x, Ow.y, Ow.z], f: [rf[0], rf[1], rf[2]], m: [rf[3], rf[4], rf[5]] });
    }
    this.calmCheck(id, j, dt, Ft, Fc, P, Ow, nv);
    };
    return step;
  }

  /**
   * A zone that nothing has cut or broken, held to the standing tree and carrying well under what made it a
   * zone (ZONE_BACK of ZONE_AT) for ZONE_BACK_TIME, close to the shape it grew in, is rigid wood again (D159):
   * a limb a climber stood on and left stops swinging loose.
   */
  calmCheck(id, j, dt, Ft, Fc, P, Ow, nv) {
    const sim = this.sim, w = sim.world;
    // (held to the standing tree: directly, or through a zone nearer the root, which can only go back once this one
    // has, D185; a chain of zones along one limb otherwise never went back)
    if ((P.isDynamic() && !this.live.has(j.parent)) || !(CFG.ZONE_BACK > 0) || j.angle > CFG.ZONE_BACK_ANGLE) { j.calm = 0; return; }
    let worst = 0;
    for (let i = 0; i < j.count; i++) {
      if (j.st[i] !== ELASTIC) { j.calm = 0; return; }
      const f = j.force[i];
      worst = Math.max(worst, f, -f * Ft / Fc);
    }
    const r = w.segs.get(j.rootSeg);
    if (!r || r.f.ncut || worst > CFG.ZONE_BACK * CFG.ZONE_AT) { j.calm = 0; return; }
    for (const k of this.live.values()) if (k.parent === id) { j.calm = 0; return; }
    j.calm = (j.calm || 0) + dt;
    if (j.calm < CFG.ZONE_BACK_TIME) return;
    const where = this.whereIs(r, Ow), last = this.told.get(r.id) ?? -1e9;
    const q = !this.isHeld(j.parent);       // wood that is down rejoins quietly (D195)
    if (!q && sim.tick - last > CFG.ZONE_TOAST_GAP / CFG.TICK) { this.told.set(r.id, sim.tick); sim.toast(`Rigid wood again: ${where}`); }
    sim.emit({ t: 'rejoin', piece: id, into: j.parent, root: j.rootSeg, parent: j.parentSeg,
      p: [+Ow.x.toFixed(3), +Ow.y.toFixed(3), +Ow.z.toFixed(3)], r: +j.R.toFixed(3), n: nv.slice(), ...(q ? { q: 1 } : {}) });
  }

  /**
   * A live joint hangs from the wood its parent segment is in. When that wood splits again nearer the root (a second
   * zone forming below the first), the parent segment is now in the new body: the joint follows it (D184). Left on
   * the old body it solved against the wrong wood, and the zone below could turn rigid again under it and drop it.
   */
  rehome(ev = null) {
    const w = this.sim.world;
    for (const [id, j] of this.live) {
      // A segment cut short (a zone formed inside it, D185): a joint that hung from the part beyond the cut, its face at
      // the old tip, now hangs from the new segment that carries that tip. Left on the shortened one, its face was
      // placed through the wrong body once the wood below parted too, and the wood beyond jumped.
      if (ev && ev.at > 0 && j.parentSeg === ev.seg) {
        const old = w.segs.get(ev.seg), ns = w.segs.get(ev.newSeg);
        if (old && ns && segParam(old, j.O) > 1 + 1e-6) {
          const set = this.noHit.get(ev.seg); if (set) { set.delete(id); if (!set.size) this.noHit.delete(ev.seg); }
          let set2 = this.noHit.get(ev.newSeg); if (!set2) this.noHit.set(ev.newSeg, set2 = new Set());
          set2.add(id);
          j.parentSeg = ev.newSeg;
          this.sim.segCol.get(ev.newSeg)?.setActiveHooks(this.sim.R.ActiveHooks.FILTER_CONTACT_PAIRS);
        }
      }
      const ps = w.segs.get(j.parentSeg);
      // (its pull on a moving parent moves to the new one: left on the old body, which unforce no longer finds, it
      // stayed there for ever and spun it, D194)
      if (ps && ps.piece !== j.parent && w.pieces.has(ps.piece)) {
        const wp = j.fP, a = this.sim.bodies.get(j.parent), b = this.sim.bodies.get(ps.piece);
        if (wp && a && a.isDynamic()) { a.addForce({ x: -wp[0], y: -wp[1], z: -wp[2] }, false); a.addTorque({ x: -wp[3], y: -wp[4], z: -wp[5] }, false); }
        if (wp && b && b.isDynamic()) { b.addForce({ x: wp[0], y: wp[1], z: wp[2] }, true); b.addTorque({ x: wp[3], y: wp[4], z: wp[5] }, true); } else j.fP = null;
        j.parent = ps.piece; this.rootOf.set(j.rootSeg, ps.piece);
      }
    }
  }

  /** The sim's half of a rejoin: the joint and everything that kept its two sides apart goes. */
  onRejoin(ev, info) {
    const j = this.live.get(ev.piece);
    if (j) { unforce(this.sim, ev.piece, j); this.live.delete(ev.piece); this.unfilter(ev.piece, j); }
    this.sim.awards.held.delete(ev.piece);
    this.parting = this.parting.filter((x) => x.id !== ev.piece);
    for (const id of info.moved) { this.flex.drop(id); this.beam.delete(id); }
  }

  /**
   * Splitting along the grain inside a fibre zone: the same rule as ripCheck (D50), with the forces the zone's
   * fibres are carrying now against the same load spread over the section as if nothing were severed. The side
   * that is severed right across splits off the moving wood's root segment and hangs from the wood above it, so
   * a crack can run up a stem that is already on its way over (a barber chair, D157).
   */
  liveRip(id, j, Ft) {
    const sim = this.sim, w = sim.world;
    // the crack front: the zone's root segment, then each segment up the stem it has run into
    const s = w.segs.get(j.ripSeg ?? j.rootSeg);
    if (!s || s.piece !== id || s.f.N !== j.N || s.f.G !== j.G) return false;
    const root = s.id === j.rootSeg, f = s.f;
    const n = j.count, L = layout(j.N, j.G), R = root ? j.R : s.r0, gone = j.gone || (j.gone = new Uint8Array(n));
    const present = root ? (i) => !gone[i] && !isGone(f, i) : (i) => !isGone(f, i);
    // what is left of this segment's own wood: past the zone, a fibre the crack has cut off at its base
    // a kerf whose faces bear (on each other, or on the bar lying in it) carries its squeeze straight across the
    // cut like the wood it was: nothing has to shear round it, so it counts as whole here (D168)
    const intact = root ? (i) => j.st[i] === ELASTIC || (j.st[i] === CONTACT && j.force[i] < 0) : (i) => f.state[i] === INTACT;
    let Nax = 0, Mu = 0, Mv = 0, cut = 0;
    for (let i = 0; i < n; i++) {
      const T = present(i) && !gone[i] && (root || f.state[i] === INTACT) && Number.isFinite(j.force[i]) ? j.force[i] * Ft : 0;
      _T[i] = T; Nax += T; Mu += T * L.Y[i] * R; Mv -= T * L.X[i] * R;
      if (present(i) && !intact(i)) cut++;
    }
    if (!cut) return false;
    let ref = REF.get(j.N * 1000 + j.G); if (!ref) REF.set(j.N * 1000 + j.G, ref = makeBundle(j.N, j.G));
    ref.ncut = 0;
    for (let i = 0; i < n; i++) { const g = !present(i); ref.state[i] = g ? CUT : INTACT; ref.zmin[i] = g ? -1e3 : 0; ref.zmax[i] = g ? 1e3 : 0; if (g) ref.ncut++; }
    if (ref.sgn) ref.sgn.fill(0);
    if (!analyse(ref, R, Nax, Mu, Mv)) return false;
    const Tr = fibreForces(ref, R, _Tr);
    for (let i = 0; i < n; i++) _DT[i] = _T[i] - Tr[i];
    const r = worstSplit(j.N, j.G, R, (i) => !present(i), intact, shearOf(s));
    j.ripTau = r.best;
    if (!r.big) return false;
    const h = [];
    for (let i = 0; i < n; i++) if (present(i) && r.side(i)) h.push(i);
    if (!h.length || h.length >= n) return false;
    let cont = -1, cr = 0;
    for (const k of w.kids(s.id)) {
      const c = w.segs.get(k);
      if (Math.abs(c.a[0] - s.b[0]) + Math.abs(c.a[1] - s.b[1]) + Math.abs(c.a[2] - s.b[2]) < 1e-3 && c.r0 > cr) { cr = c.r0; cont = k; }
    }
    // the wood that split off the root segment no longer reaches the zone: its faces there are gone
    if (root) for (const i of h) { gone[i] = 1; j.st[i] = BROKEN; j.gap[i] = 1e3; j.force[i] = NaN; }
    sim.emit({ t: 'rip', seg: s.id, h, newSeg: w.newId(), cont });
    // the crack runs on into the wood above, the way it runs up standing wood one segment a tick (D50)
    j.ripSeg = cont >= 0 ? cont : s.id;
    if (root && this.isHeld(id)) sim.toast('the wood is splitting along the grain');
    return false;
  }

  /** For the clients' fibre colours and bending: stiff bundles' strain planes (x 1e7), live ones fibre by fibre. */
  aux() {
    const w = this.sim.world, fs = [], live = [];
    for (const piece of w.pieces.values()) {
      if (!piece.fixed && !CFG.LOOSE_STRESS) continue;
      for (const s of w.segsOf(piece.id)) fs.push(s.id, Math.round(s.f.e0 * 1e7), Math.round(s.f.e1 * 1e7), Math.round(s.f.e2 * 1e7));
    }
    for (const j of this.live.values()) {
      live.push({ seg: j.rootSeg, stub: j.parentSeg, a: +j.angle.toFixed(2), f: Array.from(j.force, (x) => (Number.isNaN(x) ? -128 : Math.max(-127, Math.min(127, Math.round(x * 100))))) });
    }
    return { fs, live, kz: this.kerfs() };
  }

  /**
   * The kerf debug overlay (Tab menu, KERF_DEBUG): for every saw cut that still joins wood, where it is and
   * [x, y, z, kN the kerf faces bear, kN the wood left across it pulls (+) or pushes (-), narrowest gap (mm,
   * 0 = shut), lean of the stem above it from vertical (degrees), 1 if it is a fibre zone].
   */
  kerfs() {
    const sim = this.sim, w = sim.world, out = [];
    for (const piece of w.pieces.values()) {
      if (!piece.fixed) continue;
      for (const s of w.segsOf(piece.id)) {
        const f = s.f;
        if (!f.ncut || f.ncut === f.n || out.length >= 8 * 8) continue;
        let real = 0; for (let i = 0; i < f.n; i++) if (f.state[i] === CUT && !isGone(f, i)) { real++; break; }
        if (!real) continue;
        const R = segRadius(s, f.at), T = fibreForces(f, R, _T), Ly = layout(f.N, f.G);
        let kerf = 0, wood = 0, gap = Infinity;
        for (let i = 0; i < f.n; i++) {
          if (f.state[i] === INTACT) { wood += T[i]; continue; }
          if (isGone(f, i)) continue;
          kerf -= T[i];
          const eps = f.e0 + f.e1 * Ly.X[i] * R + f.e2 * Ly.Y[i] * R;
          gap = Math.min(gap, Math.max(0, eps * (f.Lf || segLen(s)) + gapOf(f, i)));
        }
        const p = sim.segToWorld(s, lerp3(s.a, s.b, f.at), _pa);
        out.push(...this.kerfRow(p, kerf, wood, gap, this.stemLean(s, p), 0));
      }
    }
    for (const [id, j] of this.live) {
      if (out.length >= 8 * 8 || !(j.kzGap < Infinity)) continue;
      const ps = w.segs.get(j.parentSeg), r = w.segs.get(j.rootSeg);
      if (!ps || !r) continue;
      const p = sim.segToWorld(ps, j.O, _pa);
      out.push(...this.kerfRow(p, j.kzKerf, j.kzWood, j.kzGap, this.stemLean(r, p, id), 1));
    }
    return out;
  }
  kerfRow(p, kerf, wood, gap, lean, zone) {
    return [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +(kerf / 1000).toFixed(1), +(wood / 1000).toFixed(1),
      +(Math.max(0, gap) * 1000).toFixed(1), +lean.toFixed(2), zone];
  }
  /** Lean from vertical (degrees) of the stem from world point p up to the top of the stem segment s carries on into. */
  stemLean(s, p, piece = s.piece) {
    const w = this.sim.world;
    let top = s;
    for (let n = 0; n < 200; n++) {
      let next = null, cr = 0;
      for (const k of w.kids(top.id)) {
        const c = w.segs.get(k);
        if (c && c.piece === piece && Math.abs(c.a[0] - top.b[0]) + Math.abs(c.a[1] - top.b[1]) + Math.abs(c.a[2] - top.b[2]) < 1e-3 && c.r0 > cr) { cr = c.r0; next = c; }
      }
      if (!next) break;
      top = next;
    }
    const t = this.sim.segToWorld(top, top.b, _pb), dx = t.x - p.x, dy = t.y - p.y, dz = t.z - p.z;
    return Math.atan2(Math.hypot(dx, dz), dy) * 180 / Math.PI;
  }
}

// The pull on loose wood's mass in its own frame (D194): {g, al, c}: its weight less its share of the body's
// acceleration, g - alpha x (p - c) per kg. null: standing wood, plain gravity.
let FIELD = null;
function addWeight(b, p, m) {
  if (FIELD) {
    const { g, al, c } = FIELD, x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2];
    const fx = m * (g[0] - (al[1] * z - al[2] * y)), fy = m * (g[1] - (al[2] * x - al[0] * z)), fz = m * (g[2] - (al[0] * y - al[1] * x));
    b.F[0] += fx; b.F[1] += fy; b.F[2] += fz;
    b.M[0] += p[1] * fz - p[2] * fy; b.M[1] += p[2] * fx - p[0] * fz; b.M[2] += p[0] * fy - p[1] * fx;
    return;
  }
  const f = -m * G;                       // force (0, f, 0) at p; moment = p x f
  b.F[1] += f; b.M[0] += -p[2] * f; b.M[2] += p[0] * f;
}
function solve3(A, b) {
  const [a, b1, c, d, e, f, g, h, i] = A;
  const det = a * (e * i - f * h) - b1 * (d * i - f * g) + c * (d * h - e * g);
  if (!(Math.abs(det) > 1e-30)) return null;
  return [
    (b[0] * (e * i - f * h) - b1 * (b[1] * i - f * b[2]) + c * (b[1] * h - e * b[2])) / det,
    (a * (b[1] * i - f * b[2]) - b[0] * (d * i - f * g) + c * (d * b[2] - b[1] * g)) / det,
    (a * (e * b[2] - b[1] * h) - b1 * (d * b[2] - b[1] * g) + b[0] * (d * h - e * g)) / det,
  ];
}
function addLoad(b, l) {
  const m = cross(l.p, l.f);
  b.F[0] += l.f[0]; b.F[1] += l.f[1]; b.F[2] += l.f[2];
  b.M[0] += m[0]; b.M[1] += m[1]; b.M[2] += m[2];
  if (l.m) { b.M[0] += l.m[0]; b.M[1] += l.m[1]; b.M[2] += l.m[2]; }
}

// K += J^T (kl I + (kt - kl) n n^T) J   with J = [I, -[r]x]  (velocity of the point at lever r)
function addStiffness(K, n, kt, kl, rx, ry, rz) {
  const J = _J;
  J[3] = 0; J[4] = rz; J[5] = -ry; J[9] = -rz; J[10] = 0; J[11] = rx; J[15] = ry; J[16] = -rx; J[17] = 0;
  const dk = kt - kl;
  for (let c = 0; c < 3; c++) for (let b = 0; b < 6; b++) {
    // (Kf J)[c][b] = kl J[c][b] + dk n[c] (n . J[:,b])
    const nJ = n[0] * J[b] + n[1] * J[6 + b] + n[2] * J[12 + b];
    _M[c * 6 + b] = kl * J[c * 6 + b] + dk * n[c] * nJ;
  }
  for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++)
    K[a * 6 + b] += J[a] * _M[b] + J[6 + a] * _M[6 + b] + J[12 + a] * _M[12 + b];
}

// W += inverse mass of a body as seen at world point O:  [[1/m - S I^-1 S, S I^-1], [-I^-1 S, I^-1]],  S = [com - O]x
/** Put the force and torque that impulse `lam` (at O) is over one step on a body (k = +-1/dt); returns them. */
function wrench(body, lam, O, k) {
  const c = body.worldCom(), cx = O.x - c.x, cy = O.y - c.y, cz = O.z - c.z;
  const fx = lam[0] * k, fy = lam[1] * k, fz = lam[2] * k;
  const w = [fx, fy, fz, lam[3] * k + cy * fz - cz * fy, lam[4] * k + cz * fx - cx * fz, lam[5] * k + cx * fy - cy * fx];
  body.addForce({ x: w[0], y: w[1], z: w[2] }, true); body.addTorque({ x: w[3], y: w[4], z: w[5] }, true);
  return w;
}
/** An impulse `lam` (at O) given to a body at once (sg = +-1). */
function kick(body, lam, O, sg) {
  if (!(lam[0] || lam[1] || lam[2] || lam[3] || lam[4] || lam[5])) return;
  const c = body.worldCom(), cx = O.x - c.x, cy = O.y - c.y, cz = O.z - c.z;
  const fx = lam[0] * sg, fy = lam[1] * sg, fz = lam[2] * sg;
  body.applyImpulse({ x: fx, y: fy, z: fz }, true);
  body.applyTorqueImpulse({ x: lam[3] * sg + cy * fz - cz * fy, y: lam[4] * sg + cz * fx - cx * fz, z: lam[5] * sg + cx * fy - cy * fx }, true);
}
/** Take a joint's force off its bodies again (each step sets it afresh; a joint that ends leaves none behind). */
function unforce(sim, id, j) {
  for (const [key, pid] of [['fB', id], ['fP', j.parent]]) {
    const w = j[key]; if (!w) continue;
    j[key] = null;
    const b = sim.bodies.get(pid); if (!b || !b.isDynamic()) continue;
    b.addForce({ x: -w[0], y: -w[1], z: -w[2] }, false); b.addTorque({ x: -w[3], y: -w[4], z: -w[5] }, false);
  }
}
/**
 * How long a stretch of grain a patch's fibres strain over (D163). Where wood is bent, the strain gathers over about
 * the depth of the wood that is bending: a whole stem over about its diameter, a sawn hinge over about its own
 * thickness. So it is the narrowest width across of the fibres still joining the two sides. (It was the rest of the
 * segment beyond the cut, often most of a metre: a hinge then bent like a long spring, held a short tree up against a
 * wedge and sprang it back.) When it changes, each fibre keeps the force it had, so nothing moves.
 */
/** What is left of a fibre's pull once it has pulled `x` out of the wood around it, of `len` it can (D163). */
/** The bar lies in the kerf of a patch's fibre k this tick (D164). */
export function markBar(j, k, tick) {
  if (!j.bar) { j.bar = new Uint8Array(j.count); j.gb = new Float32Array(j.count).fill(NaN); }
  if (j.barAt !== tick) { if (j.barAt !== tick - 1) { j.bar.fill(0); j.gb.fill(NaN); } j.barAt = tick; }
  if (!j.bar[k]) j.gb[k] = NaN;        // how much room the bar takes is found when it is first counted (liveStep)
  j.bar[k] = 1;
}
function soft(x, len) { return CFG.PULL_OUT > 0 ? Math.max(0.02, 1 - CFG.PULL_OUT * Math.max(0, x) / len) : 1; }
function setGauge(j) {
  const L = layout(j.N, j.G), n = j.count;
  let best = Infinity;
  for (let a = 0; a < 12; a++) {
    const c = Math.cos(a * Math.PI / 12), sn = Math.sin(a * Math.PI / 12);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) if (j.st[i] === ELASTIC) { const q = L.X[i] * c + L.Y[i] * sn; if (q < lo) lo = q; if (q > hi) hi = q; }
    if (hi >= lo) best = Math.min(best, hi - lo + L.cs);
  }
  const Lg = Math.max(CFG.GAUGE_MIN, Math.min(2 * j.R, (isFinite(best) ? best : 2) * j.R));
  if (j.Lg && Math.abs(Lg - j.Lg) > 1e-6 && j.p) {
    // same force: the elastic part of each fibre's stretch scales with the length it is spread over
    const k = Lg / j.Lg;
    for (let i = 0; i < n; i++) if (j.st[i] === ELASTIC) {
      const e = j.lastDel !== undefined && j.lastDel[i] !== undefined ? j.lastDel[i] - j.p[i] - (j.cr ? j.cr[i] : 0) : 0;
      if (e) j.p[i] += e * (1 - k);
    }
  }
  j.Lg = Lg;
}
/** The change of a body's speed (linear, angular) that a push [F, T about its centre] makes over dt. */
function pushSpeed(X, a, dt) {
  const im = X.invMass(), e = X.effectiveWorldInvInertia().elements, I = [e[0], e[1], e[2], e[1], e[3], e[4], e[2], e[4], e[5]];
  return [im * a[0] * dt, im * a[1] * dt, im * a[2] * dt,
    (I[0] * a[3] + I[1] * a[4] + I[2] * a[5]) * dt, (I[3] * a[3] + I[4] * a[4] + I[5] * a[5]) * dt, (I[6] * a[3] + I[7] * a[4] + I[8] * a[5]) * dt];
}
function addInvMass(W, body, O) {
  if (!body.isDynamic()) return;
  const im = body.invMass(), c = body.worldCom();
  // read the matrix out at once: `elements` is a view Rapier reuses on its next call
  const e = body.effectiveWorldInvInertia().elements;
  const I = [e[0], e[1], e[2], e[1], e[3], e[4], e[2], e[4], e[5]];
  const cx = c.x - O.x, cy = c.y - O.y, cz = c.z - O.z;
  const S = [0, -cz, cy, cz, 0, -cx, -cy, cx, 0];
  const SI = mul3(S, I), SIS = mul3(SI, S), IS = mul3(I, S);
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
    W[a * 6 + b] += (a === b ? im : 0) - SIS[a * 3 + b];
    W[a * 6 + 3 + b] += SI[a * 3 + b];
    W[(3 + a) * 6 + b] -= IS[a * 3 + b];
    W[(3 + a) * 6 + 3 + b] += I[a * 3 + b];
  }
}
/** Do two live joints' steps pull on the same moving body? */
function shares(a, b) {
  return (a.B === b.B || a.B === b.P) && a.B.isDynamic() || (a.P === b.B || a.P === b.P) && a.P.isDynamic();
}
/**
 * How joint b's impulse moves the wood at joint a (6x6, relative motion at a's face per unit impulse at b's face),
 * through each moving body the two share (D182); null if they share none. Scaled by csub as a joint's own W is.
 */
function crossMobility(a, b) {
  let M = null;
  for (const X of [a.B, a.P]) {
    if (!X.isDynamic() || (X !== b.B && X !== b.P)) continue;
    const sg = (X === a.B ? 1 : -1) * (X === b.B ? 1 : -1) * a.csub;
    const im = X.invMass(), cw = X.worldCom(), c = { x: cw.x, y: cw.y, z: cw.z }, e = X.effectiveWorldInvInertia().elements;
    const I = [e[0], e[1], e[2], e[1], e[3], e[4], e[2], e[4], e[5]];
    const ra = [a.O[0] - c.x, a.O[1] - c.y, a.O[2] - c.z], rb = [b.O[0] - c.x, b.O[1] - c.y, b.O[2] - c.z];
    if (!M) M = new Float64Array(36);
    for (let k = 0; k < 6; k++) {
      const F = [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0];
      const t = k < 3 ? [rb[1] * F[2] - rb[2] * F[1], rb[2] * F[0] - rb[0] * F[2], rb[0] * F[1] - rb[1] * F[0]] : [k === 3 ? 1 : 0, k === 4 ? 1 : 0, k === 5 ? 1 : 0];
      const w = [I[0] * t[0] + I[1] * t[1] + I[2] * t[2], I[3] * t[0] + I[4] * t[1] + I[5] * t[2], I[6] * t[0] + I[7] * t[1] + I[8] * t[2]];
      const dv = [im * F[0] + w[1] * ra[2] - w[2] * ra[1], im * F[1] + w[2] * ra[0] - w[0] * ra[2], im * F[2] + w[0] * ra[1] - w[1] * ra[0]];
      for (let r = 0; r < 3; r++) { M[r * 6 + k] += sg * dv[r]; M[(3 + r) * 6 + k] += sg * w[r]; }
    }
  }
  return M;
}
/** Solve the n x n system A x = b (A row-major, destroyed). Returns x or null. */
function solveN(A, b, n) {
  for (let c = 0; c < n; c++) {
    let p = c, best = Math.abs(A[c * n + c]);
    for (let r = c + 1; r < n; r++) { const v = Math.abs(A[r * n + c]); if (v > best) { best = v; p = r; } }
    if (!(best > 1e-300)) return null;
    if (p !== c) { for (let k = 0; k < n; k++) { const t = A[c * n + k]; A[c * n + k] = A[p * n + k]; A[p * n + k] = t; } const t = b[c]; b[c] = b[p]; b[p] = t; }
    for (let r = c + 1; r < n; r++) {
      const f = A[r * n + c] / A[c * n + c]; if (!f) continue;
      for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k];
      b[r] -= f * b[c];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) { let acc = b[r]; for (let k = r + 1; k < n; k++) acc -= A[r * n + k] * x[k]; x[r] = acc / A[r * n + r]; if (!Number.isFinite(x[r])) return null; }
  return x;
}
/** A live joint's own working arrays (n fibres). */
function liveBuf(n) {
  const V = () => new THREE.Vector3(), F = () => new Float64Array(n);
  return { n, E: F(), DEL: F(), RATE: F(), RX: F(), RY: F(), RZ: F(), SX: F(), SY: F(), SZ: F(), KF: F(), capF: F(), mode: new Uint8Array(n), flips: new Uint8Array(n),
    W: new Float64Array(36), K: new Float64Array(36), D: new Float64Array(36), O: V(), nn: V(), u: V(), v: V(), Ob: V(), ub: V(), vb: V() };
}
function mul3(a, b) {
  const o = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return o;
}
/** Solve the 6x6 system A x = b (A row-major, destroyed). Returns x or null. */
function solve6(A, b) {
  for (let c = 0; c < 6; c++) {
    let p = c, best = Math.abs(A[c * 6 + c]);
    for (let r = c + 1; r < 6; r++) { const v = Math.abs(A[r * 6 + c]); if (v > best) { best = v; p = r; } }
    if (!(best > 1e-12)) return null;
    if (p !== c) { for (let k = 0; k < 6; k++) { const t = A[c * 6 + k]; A[c * 6 + k] = A[p * 6 + k]; A[p * 6 + k] = t; } const t = b[c]; b[c] = b[p]; b[p] = t; }
    for (let r = c + 1; r < 6; r++) {
      const m = A[r * 6 + c] / A[c * 6 + c]; if (!m) continue;
      for (let k = c; k < 6; k++) A[r * 6 + k] -= m * A[c * 6 + k];
      b[r] -= m * b[c];
    }
  }
  for (let c = 5; c >= 0; c--) {
    let s = b[c]; for (let k = c + 1; k < 6; k++) s -= A[c * 6 + k] * b[k];
    b[c] = s / A[c * 6 + c];
    if (!Number.isFinite(b[c])) return null;
  }
  return b;
}

/**
 * The lengthwise surface through a bundle most likely to split (D50, D176). _DT[i] is how much more fibre i carries
 * than it would with nothing severed; the load that a piece of the section has over and above that must cross its
 * boundary as shear, tau = |sum of _DT inside| / (boundary length x BOND_LEN). The fibres lie in growth rings, and
 * wood splits round a ring (between one ring and the next, where the bond is only RING_BOND as strong) or straight
 * out from the pith (between the fibres of a ring), so the pieces tried are made of those two: every run of the
 * section round the bundle (in SPLIT_BINS steps) from some ring out to the bark (a wedge from the pith, an arc of
 * the outer rings, the outer rings all round), its boundary arcs counted at RING_BOND. Wood can only come away on
 * a side that is severed right across. Of the pieces past SHEAR, the one that frees the most load.
 * Returns {best (worst tau), big (load freed; 0 = no split), side(i) (true: fibre i is in the half that comes away)}.
 */
const SPLIT_BINS = 16, BINS = new Map();
function binsOf(Ly) {
  const key = Ly.N * 1000 + Ly.G;
  let b = BINS.get(key);
  if (b) return b;
  const B = SPLIT_BINS, of = new Uint8Array(Ly.n), tot = new Int32Array(Ly.M * B);
  for (let i = 0; i < Ly.n; i++) {
    const th = (Math.atan2(Ly.Y[i], Ly.X[i]) + 2 * Math.PI) % (2 * Math.PI);
    of[i] = Math.min(B - 1, Math.floor(th / (2 * Math.PI) * B));
    tot[Ly.ring[i] * B + of[i]]++;
  }
  BINS.set(key, b = { of, tot });
  return b;
}
const _sufP = new Int32Array(SPLIT_BINS), _sufT = new Int32Array(SPLIT_BINS), _sDT = new Float64Array(64 * SPLIT_BINS), _sP = new Int32Array(64 * SPLIT_BINS), _sI = new Int32Array(64 * SPLIT_BINS);
function worstSplit(N, G, R, gone, intact, shear = CFG.SHEAR) {
  const Ly = layout(N, G), n = Ly.n, M = Ly.M, B = SPLIT_BINS, { of, tot } = binsOf(Ly), ring = Ly.ring;
  const sDT = _sDT, sP = _sP, sI = _sI;
  sDT.fill(0, 0, M * B); sP.fill(0, 0, M * B); sI.fill(0, 0, M * B);
  let nP = 0, nI = 0;
  for (let i = 0; i < n; i++) {
    if (gone(i)) continue;
    const c = ring[i] * B + of[i];
    sDT[c] += _DT[i]; sP[c]++; nP++;
    if (intact(i)) { sI[c]++; nI++; }
  }
  const ringBond = CFG.RING_BOND, span = 2 * Math.PI / B, sufP = _sufP, sufT = _sufT;
  let best = 0, big = 0, bk = 0, b0 = 0, bw = 0, bA = true;
  for (let k = 0; k < M; k++) {
    const r0 = Ly.edge[k];
    // how much of the wood a boundary runs through is there (present / all): out from the pith along the edge
    // between bins b - 1 and b, in rings k and out
    for (let b = 0; b < B; b++) { let p = 0, t = 0; for (let r = k; r < M; r++) { p += sP[r * B + b]; t += tot[r * B + b]; } sufP[b] = p; sufT[b] = t; }
    const radial = (b) => { const a = (b + B - 1) % B, t = sufT[a] + sufT[b]; return t ? (sufP[a] + sufP[b]) / t : 1; };   // (no fibre centre there: wood all the same)
    for (let s0 = 0; s0 < B; s0++) {
      let dA = 0, nA = 0, iA = 0, aP = 0, aT = 0;
      for (let w = 1; w <= B; w++) {
        const bb = (s0 + w - 1) % B;
        for (let r = k; r < M; r++) { const c = r * B + bb; dA += sDT[c]; nA += sP[c]; iA += sI[c]; }
        if (k > 0) { aP += sP[(k - 1) * B + bb] + sP[k * B + bb]; aT += tot[(k - 1) * B + bb] + tot[k * B + bb]; }
        if (w === B && (k === 0 || s0 > 0)) break;     // all round: only from a ring out, and only once
        const nB = nP - nA, iB = nI - iA;
        if (!nA || !nB) continue;
        // wood held at both ends by intact fibres can crack between them, but nothing moves
        if (iA && iB) continue;
        let len = 0;
        if (k > 0) len += r0 * span * w * (aT ? aP / aT : 1) * ringBond;                          // round a ring
        if (w < B) len += (1 - r0) * (radial(s0) + radial((s0 + w) % B));                       // out from the pith
        if (!(len > 1e-6)) continue;
        const tau = Math.abs(dA) / (len * R * CFG.BOND_LEN);
        if (tau > best) best = tau;
        if (tau > shear && Math.abs(dA) > big) { big = Math.abs(dA); bk = k; b0 = s0; bw = w; bA = !iA; }
      }
    }
  }
  const side = (i) => (ring[i] >= bk && (of[i] - b0 + B) % B < bw) === bA;
  return { best, big, side, k: bk, b0, w: bw };
}

/** What it takes to split segment s along the grain: less where a branch's knot runs across its grain (D159). */
function shearOf(s) { return CFG.SHEAR * (s.k ? CFG.KNOT_SHEAR : 1); }

/** How close a stiff bundle's worst fibre is to its limit: the larger of tension / MOR and compression / COMP. */
export function zoneLoad(f) { return Math.max(f.maxT / CFG.MOR, -f.minC / CFG.COMP); }

const REF = new Map();             // N -> scratch bundle for ripCheck
const _K = new Float64Array(36), _W = new Float64Array(36), _D = new Float64Array(36), _A = new Float64Array(36);
const _J = new Float64Array(18), _M = new Float64Array(18);
const NF = 520;   // >= the most fibres in a bundle
const _T = new Float64Array(NF), _Tr = new Float64Array(NF), _DT = new Float64Array(NF);
const KF = new Float64Array(NF);
const _E = new Float64Array(NF), DEL = new Float64Array(NF), RATE = new Float64Array(NF), _RX = new Float64Array(NF), _RY = new Float64Array(NF), _RZ = new Float64Array(NF);
const _SF = new Float64Array(NF), _GC = new Float64Array(NF), _GN = new Float64Array(NF), _snapped = new Int32Array(NF), _UF = new Int32Array(NF), _GID = new Int32Array(NF), _ROOT = new Int32Array(NF);
const _SX = new Float64Array(NF), _SY = new Float64Array(NF), _SZ = new Float64Array(NF), _mode = new Uint8Array(NF), _capF = new Float64Array(NF), _flips = new Uint8Array(NF);
_J[0] = 1; _J[7] = 1; _J[14] = 1;
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _vl = new THREE.Vector3();
const _O = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3();
const _Ob = new THREE.Vector3(), _ub = new THREE.Vector3(), _vb = new THREE.Vector3();

/** Strips of intact fibres still bonded together (gr: ringGraph): of[i] = strip index (-1 for a broken or cut fibre). */
function groupStrips(n, gr, bond, st) {
  const uf = _UF, of = _GID;
  const find = (a) => { while (uf[a] !== a) { uf[a] = uf[uf[a]]; a = uf[a]; } return a; };
  for (let i = 0; i < n; i++) uf[i] = i;
  for (let e = 0; e < gr.E; e++) {
    const a = gr.a[e], b = gr.b[e];
    if (bond[e] && st[a] === 0 && st[b] === 0) uf[find(a)] = find(b);
  }
  let count = 0;
  const root = _ROOT;
  for (let i = 0; i < n; i++) { of[i] = -1; root[i] = -1; }
  for (let i = 0; i < n; i++) {
    if (st[i] !== 0) continue;
    const r = find(i);
    if (root[r] < 0) root[r] = count++;
    of[i] = root[r];
  }
  return { of, count };
}

