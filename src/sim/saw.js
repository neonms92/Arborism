// Chainsaw. Raising it plants the bar on the wood being looked at, lying
// across the stem. The look controls pivot it about that planted point;
// throttle presses it forward, carrying the point with it. Wood stops the bar:
// it rests against the fibres in its way and the chain works through them at
// CUT_RATE. There is no "cut" object - only fibres that have been severed,
// each remembering where. Host only. See docs/DESIGN.md 4.

import * as THREE from '../../vendor/three/three.module.js';
import { CFG, MODE } from '../config.js';
import { segLen, segAxis, segParam, lerp3, lanyardLoop } from '../model/world.js';
import { bundleBasis, layout, INTACT, CUT, kerfStrain, barIn, inKerf } from '../model/fibres.js';
import { markBar } from './structure.js';
import { frameInverse } from '../model/flex.js';
import { tailGeom } from '../model/grain.js';

const _h = new THREE.Vector3(), _d = new THREE.Vector3(), _d0 = new THREE.Vector3(), _d1 = new THREE.Vector3();
const _c0 = new THREE.Vector3(), _c1 = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Vector3();

export function sawOff(sim, p) { p.saw = { on: false }; }

/** The wood's diameter (m) where aim (sim.aim) meets it: the stem's thickness at that point. */
export function aimDia(sim, aim) {
  const s = aim && sim.world.segs.get(aim.seg); if (!s) return 0;
  const t = Math.min(1, Math.max(0, segParam(s, sim.segToLocal(s, aim.point))));
  return 2 * (s.r0 + (s.r1 - s.r0) * t);
}
/** ' (14 in thick)' to follow a saw prompt ({dia:...}, in the HUD's units), or '' with no wood. */
export const diaTag = (d) => (d > 0 ? ` ({dia:${d.toFixed(3)}} thick)` : '');

function rotate(v, ax, ang) { return v.applyAxisAngle(ax, ang); }

export function sawStep(sim, p, inp, dt, can, aim) {
  let sw = p.saw;
  if (p.pinchT > 0) p.pinchT -= dt;                                               // quiet time before the next pinch toast
  if (!can || inp.lt < 0.3) { if (sw.on) sawOff(sim, p); return; }
  const { o } = sim.eye(p);

  if (!sw.on) {
    // Plant the bar on the wood being looked at: lying across the stem, square to it, ready to feed straight in.
    const { d } = sim.eye(p);
    let A = null, f = null, b = null, len = CFG.BAR_LEN, dia = 0, bag;
    // a water bag nearer than the wood: the bar against it, the chain will burst it (D203)
    const wb = sim.water.bagOnRay(o, d, Math.min(CFG.SAW_REACH, aim ? aim.dist : Infinity));
    if (wb) {
      f = d.clone(); b = new THREE.Vector3(0, 1, 0).cross(f);
      if (b.lengthSq() < 1e-6) b.set(1, 0, 0); b.normalize();
      A = o.clone().addScaledVector(d, wb.t); bag = wb.b.id;
    } else if (aim && aim.dist <= CFG.SAW_REACH) {
      const s = sim.world.segs.get(aim.seg), ax = sim.segDirToWorld(s, segAxis(s), new THREE.Vector3());
      const loc = sim.segToLocal(s, aim.point), t = Math.min(1, Math.max(0, segParam(s, loc)));
      f = sim.segToWorld(s, lerp3(s.a, s.b, t), new THREE.Vector3()).sub(aim.point);
      f.addScaledVector(ax, -f.dot(ax));                                            // feed: from the bark toward the heart
      if (f.lengthSq() > 1e-8) { f.normalize(); b = new THREE.Vector3().crossVectors(ax, f).normalize(); A = aim.point.clone().addScaledVector(f, -0.02); }
      // the bar is sized to the wood it is planted on: long enough to reach across it, never shorter than BAR_LEN
      dia = 2 * (s.r0 + (s.r1 - s.r0) * t);
      len = Math.max(CFG.BAR_LEN, CFG.BAR_FIT * dia);
    }
    if (!A) {
      // no wood there: a rope or lanyard being looked at will do (bar across it, feeding away from the eye)
      const end = o.clone().addScaledVector(d, CFG.SAW_REACH);
      for (const [p0, p1] of ropeSpans(sim)) {
        const r = segDist(o, end, p0, p1);
        if (r.d < 0.1 && r.s > 0.1) {
          f = d.clone(); b = new THREE.Vector3().crossVectors(_p.copy(p1).sub(p0).normalize(), f);
          if (b.lengthSq() < 1e-4) continue;
          b.normalize(); f.crossVectors(b, _p).normalize(); if (f.dot(d) < 0) f.negate();
          A = p0.clone().lerp(p1, r.t).addScaledVector(f, -0.06); break;
        }
      }
    }
    if (!A) { p.prompt = 'Look at wood (or a rope) within reach, then {raise} to plant the bar on it'; return; }
    if (b.x * Math.cos(inp.yaw) - b.z * Math.sin(inp.yaw) > 0) b.negate();          // powerhead on the player's right
    sw = p.saw = { on: true, A, b, f, len, dia, sy: inp.sy, sp: inp.sp, stuck: false, cutting: false, prog: new Map(), ropeT: 0, ...(bag !== undefined ? { bag } : {}) };
  }
  if (sw.A.distanceTo(o) > CFG.SAW_REACH + 0.7) { sawOff(sim, p); return; }      // walked away from it
  if (sw.bag !== undefined) {
    // planted against a water bag (D203): it stays where it was put; the chain running bursts it
    const wb = sim.world.water.bags.find((x) => x.id === sw.bag);
    if (!wb) { sawOff(sim, p); return; }
    if (inp.rt > 0.05) {
      const n = sim.water.pop(wb);
      if (n) sim.toast(`${sim.players.name(p.id)} sawed into a water bag: Splash!`);
      else sim.water.toGround(wb, sim.water.bagAt(wb) || [sw.A.x, sw.A.y, sw.A.z]);   // (a slack one: cut down)
      sawOff(sim, p);
    } else p.prompt = '{throttle}: run the chain into the bag';
    return;
  }

  const half = sw.len / 2, run = inp.rt > 0.05;
  const blockers = [];
  let pinch = 0;
  // 1. pivot about the planted point: swing in the plane of the cut, and tilt that plane
  let dy = inp.sy - sw.sy, dp = inp.sp - sw.sp;
  sw.sy = inp.sy; sw.sp = inp.sp;
  const lim = 0.02 / half; dy = Math.max(-lim, Math.min(lim, dy)); dp = Math.max(-lim, Math.min(lim, dp));
  if (dy || dp) {
    const n = _d.crossVectors(sw.b, sw.f), up = n.y >= 0 ? 1 : -1;
    const b2 = rotate(_d0.copy(sw.b), n, dy * up), f2 = rotate(_d1.copy(sw.f), n, dy * up);
    rotate(f2, b2, dp * up);
    const res = probe(sim, _c0.copy(sw.A).addScaledVector(b2, -half), _c1.copy(sw.A).addScaledVector(b2, half), f2);
    if (!res.block.length) { sw.b.copy(b2).normalize(); sw.f.copy(f2).addScaledVector(sw.b, -f2.dot(sw.b)).normalize(); }
    else blockers.push(...res.block);
    pinch = res.pinch;
  }
  // 2. throttle presses the bar forward from wherever it is; the planted point goes with it
  if (run) {
    const A2 = _h.copy(sw.A).addScaledVector(sw.f, CFG.SAW_FEED * inp.rt * dt);
    const res = probe(sim, _c0.copy(A2).addScaledVector(sw.b, -half), _c1.copy(A2).addScaledVector(sw.b, half), sw.f);
    if (!res.block.length) sw.A.copy(A2); else blockers.push(...res.block);
    pinch = Math.max(pinch, res.pinch);
  }
  const was = sw.stuck;
  sw.stuck = pinch > CFG.PINCH_STUCK;
  if (sw.stuck && !was && !(p.pinchT > 0)) {
    // tell everyone: a pinched bar usually wants a hand (a wedge, a pull on the rope, a cut from the other side)
    sim.toast(`${sim.players.name(p.id)}'s saw is pinched: the kerf closed on the bar`);
    p.pinchT = CFG.PINCH_TOAST_GAP;
  }
  sw.cutting = false;
  p.prompt = '{look}: pivot   {throttle}: cut   release {raise}: lift' + (sw.dia ? `   wood {dia:${sw.dia.toFixed(3)}} thick` : '');
  if (sw.stuck) p.prompt = 'BAR PINCHED - the kerf has closed on it';
  else if (run && blockers.length) {
    // the chain works through whatever the bar is being pushed against
    sw.cutting = true;
    // The chain clears wood at CUT_RATE (cross-section per second), shared between the fibres it is on:
    // one twig fibre goes at once, a full row across the trunk takes a while.
    const prog = new Map(), done = new Map(), uniq = new Map();
    for (const b of blockers) uniq.set(b.seg * 1024 + b.i + (b.live ? 0.5 : 0), b);
    let area = 0; for (const b of uniq.values()) area += b.A;
    const inc = inp.rt * dt * CFG.CUT_RATE / area;
    for (const [key, b] of uniq) {
      const v = (sw.prog.get(key) || 0) + inc;
      prog.set(key, v);
      if (v < 1) continue;
      prog.delete(key);
      sim.awards.sawed(p.id, b.seg);
      if (!sim.world.segs.get(b.seg)?.yd) sim.awards.credit('chop', p.id, b.A);   // this player's share of the sawing (stickers, D106)
      const g = b.live ? 'L' + b.live : b.seg;
      let e = done.get(g); if (!e) done.set(g, e = { b, i: [], z: [], segs: [], si: [], gs: [] });
      e.i.push(b.i); e.z.push(+b.z.toFixed(4)); e.segs.push(b.seg); e.si.push(b.si ?? b.i); e.gs.push(b.g);
      // along the grain: the whole length the bar lay along it
      if (b.z2 > b.z + 1e-4) { e.i.push(b.i); e.z.push(+b.z2.toFixed(4)); e.segs.push(b.seg); e.si.push(b.si ?? b.i); e.gs.push(b.g); }
    }
    sw.prog = prog;
    for (const e of done.values()) sever(sim, e);
  } else if (!blockers.length) sw.prog.clear();

  // ropes and lanyards do not stop a chain: a moment of contact under throttle and they part
  const a0 = _c0.copy(sw.A).addScaledVector(sw.b, -half), a1 = _c1.copy(sw.A).addScaledVector(sw.b, half);
  // the grain a branch runs down its parent goes where the bar goes (D199)
  if (run && !sw.stuck) tailCut(sim, a0, a1);
  let touching = null;
  if (inp.rt > 0.3) for (const [p0, p1, who] of ropeSpans(sim, sw.A, sw.len)) if (segDist(a0, a1, p0, p1).d < CFG.ROPE_RADIUS + 0.02) { touching = who; break; }
  sw.ropeT = touching ? sw.ropeT + dt : 0;
  if (touching && sw.ropeT > CFG.ROPE_CUT_TIME) {
    sw.ropeT = 0;
    if (touching === 'rope') sim.rope.cut(); else if (touching.tether !== undefined) sim.water.cut(touching.tether); else if (touching.line !== undefined) sim.lines.cut(touching.line, touching.k, p); else sim.players.cutLanyard(touching, p);
  }
}

/**
 * The bar from c0 to c1 (world) severs the tails of branch grain it lies across, in the parent's wood below a union
 * (model/grain.js): a `tail` event with what each cut tail keeps, the length from the branch down to the bar.
 * The wood they run through is the parent's, which the saw cuts as its own; this only marks the grain in it.
 */
export function tailCut(sim, c0, c1) {
  const w = sim.world;
  for (const s of w.segs.values()) {
    if (s.parent < 0) continue;
    const P = w.segs.get(s.parent);
    if (!P || P.piece !== s.piece) continue;
    const reach = 2 * s.r0 * (CFG.TAIL_LEN ?? 1.5) + P.r1 + 0.05;
    const J = sim.segToWorld(P, P.b, _p);
    if (segDist(c0, c1, J, J).d > reach) continue;
    const T = tailGeom(w, s); if (!T) continue;
    const fr = sim.structure.flex.frame(s.id), pl = [sim.toLocal(s.piece, c0), sim.toLocal(s.piece, c1)];
    const lc = fr ? [frameInverse(fr, pl[0]), frameInverse(fr, pl[1])] : pl;
    const hw = s.r0 / s.f.N * 0.9 + 0.004, idx = [], d = [];
    for (let i = 0; i < T.pts.length; i++) {
      const q = T.pts[i]; if (!q) continue;
      let best = Infinity;
      for (let k = 0; k + 1 < q.length; k++) { const r = segDistA(lc[0], lc[1], q[k], q[k + 1]); if (r.d < hw) { best = (k + r.t) / T.K * T.len[i]; break; } }
      const had = s.tc && s.tc[i] >= 0 ? s.tc[i] : Infinity;
      if (best < had - 0.005) { idx.push(i); d.push(+best.toFixed(3)); }
    }
    if (idx.length) sim.emit({ t: 'tail', seg: s.id, i: idx, d });
  }
}

/** Every straight run of rope in the world, and of power line near the bar at `at`: [from, to, 'rope' | the climber
 *  whose lanyard it is | {line, k} (a live line: sawing through it shocks the sawyer)]. */
function ropeSpans(sim, at, len = CFG.BAR_LEN) {
  const out = sim.rope.spans().map(([a, b]) => [a, b, 'rope']);
  for (const [a, b, id] of sim.water.spans()) out.push([a, b, { tether: id }]);   // tether ropes (D187)
  if (at && sim.lines) out.push(...sim.lines.spans(at, len + 0.5));
  for (const q of sim.players.list.values()) {
    if (q.mode !== MODE.CLIMB) continue;
    const s = sim.world.segs.get(q.cl.seg); if (!s) continue;
    const pts = lanyardLoop(s, q.cl.t, q.cl.side, CFG.STANDOFF).map((x) => sim.segToWorld(s, x));
    for (let i = 0; i + 1 < pts.length; i++) out.push([pts[i], pts[i + 1], q]);
  }
  return out;
}

/** Sever fibres e.i at e.z of bundle e.b ({seg} or {live: piece id}). Also used by the test harness's scripted cuts. */
export function sever(sim, e) {
  const w = sim.world, b = e.b;
  if (b.live) { liveCut(sim, b.live, e); return; }
  const s = w.segs.get(b.seg); if (!s) return;
  const L = segLen(s), f = s.f, zm = e.z.reduce((a, x) => a + x, 0) / e.z.length;
  const ev = { t: 'cut', seg: s.id, i: e.i, z: e.z };
  const sl = e.gs && e.gs[0];      // the slope of the plane the chain cut in (one plane per segment per tick)
  if (sl) ev.g = [+sl[0].toFixed(3), +sl[1].toFixed(3)];
  if (f.ncut === 0) {
    let at = zm / L;
    if (s.parent >= 0 && zm < 0.05) at = 0; else at = Math.min(0.96, Math.max(0.04, at));
    ev.at = at;
  } else if (Math.abs(zm - f.at * L) > Math.max(2 * s.r0, 0.15)) {
    // a second cut plane well away from the first: give it its own bundle (next tick the bar cuts into that)
    const t = Math.min(0.95, Math.max(0.05, (zm / L + f.at) / 2));
    sim.emit({ t: 'divide', seg: s.id, at: t, newSeg: w.newId() });
    return;
  }
  sim.emit(ev);
  sim.structure.afterCut(s);
}

/**
 * Fibres a fibre zone's joint holds were sawn: the joint takes the cut (e.i: its fibres), and the wood the bar
 * went through gets the saw's mark where it went (e.segs, e.si, e.z: segment, its own fibre, place), so the bark
 * and the fibres are drawn cut there (D171). Also used by the test harness's scripted cuts.
 */
export function liveCut(sim, piece, e) {
  if (e.segs) {
    const by = new Map();
    for (let k = 0; k < e.i.length; k++) { let m = by.get(e.segs[k]); if (!m) by.set(e.segs[k], m = { i: [], z: [], g: e.gs && e.gs[k] }); m.i.push(e.si[k]); m.z.push(e.z[k]); }
    for (const [seg, m] of by) sim.emit(m.g ? { t: 'kerf', seg, i: m.i, z: m.z, g: [+m.g[0].toFixed(3), +m.g[1].toFixed(3)] } : { t: 'kerf', seg, i: m.i, z: m.z });
  }
  sim.structure.cutLive(piece, e.i);
}

/**
 * What a bar lying from c0 to c1 (world), feeding along fd (world, unit), touches.
 * block: fibres of solid wood in its way [{seg, i, z, live?}]
 * pinch: compressive force (N) carried by closed kerfs the bar is lying in
 */
function probe(sim, c0, c1, fd) {
  const w = sim.world, block = [];
  let pinch = 0;
  const liveAt = new Map();          // seg id -> [piece id, joint, isRootSide]
  for (const [id, j] of sim.structure.live) { liveAt.set(j.rootSeg, [id, j, true]); if (w.segs.get(j.parentSeg)?.id !== undefined && j.rootSeg !== j.parentSeg) liveAt.set(j.parentSeg, [id, j, false]); }
  const loc = new Map();             // piece id -> bar in that piece's frame
  for (const s of w.segs.values()) {
    // the bar in this segment's own (unbent) coordinates
    const pl = loc.get(s.piece) || [sim.toLocal(s.piece, c0), sim.toLocal(s.piece, c1)];
    loc.set(s.piece, pl);
    const fr = sim.structure.flex.frame(s.id), lc = fr ? [frameInverse(fr, pl[0]), frameInverse(fr, pl[1])] : pl;
    const rmax = Math.max(s.r0, s.r1);
    if (segDistA(lc[0], lc[1], s.a, s.b).d > rmax + 0.02) continue;
    // the plane the chain cuts in (the bar and the way it feeds), here: a fibre is severed where it crosses it
    let pn = null;
    if (fd) {
      const q = sim.toLocal(s.piece, _p.copy(c0).add(fd)), qa = fr ? frameInverse(fr, q) : q, l0 = lc[0], l1 = lc[1];
      const bd = [l1[0] - l0[0], l1[1] - l0[1], l1[2] - l0[2]], fv = [qa[0] - l0[0], qa[1] - l0[1], qa[2] - l0[2]];
      const nn = [bd[1] * fv[2] - bd[2] * fv[1], bd[2] * fv[0] - bd[0] * fv[2], bd[0] * fv[1] - bd[1] * fv[0]], nl = Math.hypot(nn[0], nn[1], nn[2]);
      if (nl > 1e-9) pn = { n: [nn[0] / nl, nn[1] / nl, nn[2] / nl], o: l0 };
    }
    const f = s.f, L = segLen(s), Ly = layout(f.N, f.G), ax = segAxis(s), { u, v } = bundleBasis(ax);
    const lv = liveAt.get(s.id);
    const liveSameAxis = lv && (lv[2] || Math.abs(ax[0] * lv[1].n[0] + ax[1] * lv[1].n[1] + ax[2] * lv[1].n[2]) > 0.99);
    const zone = Math.max(0.05, 0.6 * s.r0), fa = Ly.dA * s.r0 * s.r0;
    // the cut plane's slope across this bundle (dz per m along u, v): the kerf, its faces and the bark go with it (D171)
    let g = null;
    if (pn) {
      const nz = pn.n[0] * ax[0] + pn.n[1] * ax[1] + pn.n[2] * ax[2];
      if (Math.abs(nz) > 0.16) g = [-(pn.n[0] * u[0] + pn.n[1] * u[1] + pn.n[2] * u[2]) / nz, -(pn.n[0] * v[0] + pn.n[1] * v[1] + pn.n[2] * v[2]) / nz];
    }
    // One owner per piece of wood (D157): a branch grows from its parent stem's axis, so its first few
    // centimetres lie inside the stem. That wood is the stem's (a knot in it): the saw cuts the stem's fibres
    // there, not the branch's.
    const ps = s.parent >= 0 ? w.segs.get(s.parent) : null;
    const host = ps && ps.piece === s.piece && w.stemNext(ps.id) !== s.id ? ps : null, hax = host ? segAxis(host) : null;
    for (let i = 0; i < f.n; i++) {
      const X = Ly.X[i], Y = Ly.Y[i];
      const p0 = [s.a[0] + (u[0] * X + v[0] * Y) * s.r0, s.a[1] + (u[1] * X + v[1] * Y) * s.r0, s.a[2] + (u[2] * X + v[2] * Y) * s.r0];
      const p1 = [s.b[0] + (u[0] * X + v[0] * Y) * s.r1, s.b[1] + (u[1] * X + v[1] * Y) * s.r1, s.b[2] + (u[2] * X + v[2] * Y) * s.r1];
      const r = segDistA(lc[0], lc[1], p0, p1);
      const hw = (s.r0 + (s.r1 - s.r0) * r.t) / f.N;
      if (r.d > hw * 0.9 + 0.004) continue;
      // where the cut plane crosses this fibre, not the bar's nearest point to it: on a slanted cut the bar reaches
      // a fibre ahead of the plane meeting it, and the bark and the cut face go where the chain does (D171). A bar
      // lying along the fibre (a cut along the grain) runs through it for as long as the two lie together.
      let t = r.t, t2 = -1;
      const dd0 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], bv = [lc[1][0] - lc[0][0], lc[1][1] - lc[0][1], lc[1][2] - lc[0][2]];
      const dl = Math.hypot(dd0[0], dd0[1], dd0[2]) || 1, bl = Math.hypot(bv[0], bv[1], bv[2]) || 1;
      const cs = Math.abs(dd0[0] * bv[0] + dd0[1] * bv[1] + dd0[2] * bv[2]) / (dl * bl);
      if (cs > 0.9) {
        // (the stretch of fibre within reach of the bar, and on the bar's length)
        const tp = (P) => ((P[0] - p0[0]) * dd0[0] + (P[1] - p0[1]) * dd0[1] + (P[2] - p0[2]) * dd0[2]) / (dl * dl);
        const ta = tp(lc[0]), tb = tp(lc[1]), th = hw * 0.9 + 0.004, hl = Math.sqrt(Math.max(0, th * th - r.d * r.d)) / Math.max(1e-3, Math.sqrt(1 - cs * cs)) / dl;
        const a0 = Math.max(0, Math.min(ta, tb), r.t - hl), a1 = Math.min(1, Math.max(ta, tb), r.t + hl);
        if ((a1 - a0) * L > CFG.KERF_WIDTH) { t = a0; t2 = a1; }
      }
      if (pn && t2 < 0) {
        const dd = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], den = pn.n[0] * dd[0] + pn.n[1] * dd[1] + pn.n[2] * dd[2];
        if (Math.abs(den) > 0.2 * L) {
          t = (pn.n[0] * (pn.o[0] - p0[0]) + pn.n[1] * (pn.o[1] - p0[1]) + pn.n[2] * (pn.o[2] - p0[2])) / den;
          // the plane meets this fibre beyond the segment's end: the segment next to it holds that place, and the saw meets it there
          if (t < -CFG.KERF_WIDTH / L || t > 1 + CFG.KERF_WIDTH / L) continue;
          t = Math.min(1, Math.max(0, t));
        }
      }
      const z = t * L, z2 = t2 < 0 ? z : t2 * L;
      const ends = z2 < (f.lo ? f.lo[i] : 0) - 1e-4 || z > (f.hi ? f.hi[i] : L) + 1e-4;      // this fibre ends before here
      if (host) {
        const q = [p0[0] + (p1[0] - p0[0]) * r.t - host.b[0], p0[1] + (p1[1] - p0[1]) * r.t - host.b[1], p0[2] + (p1[2] - p0[2]) * r.t - host.b[2]];
        const qa = q[0] * hax[0] + q[1] * hax[1] + q[2] * hax[2];
        if (Math.hypot(q[0] - qa * hax[0], q[1] - qa * hax[1], q[2] - qa * hax[2]) < host.r1) continue;     // inside the stem
      }
      if (!ends && f.state[i] === CUT && inKerf(f, i, z, z2, CFG.KERF_WIDTH)) {
        // lying in an existing kerf: free to move, unless the kerf has closed on the bar (it fills all but KERF_CLEAR of it, D164)
        barIn(f, i, sim.tick);
        if (f.act[i]) pinch += Math.max(0, -CFG.KERF_CONTACT * CFG.COMP / CFG.COMP_STRAIN * kerfStrain(f, i, f.e0 + f.e1 * X * s.r0 + f.e2 * Y * s.r0)) * Ly.dA * s.r0 * s.r0;
        continue;
      }
      // a patch takes in the stem either side of its face (D163): the saw cuts its fibres there
      // (a joint fibre already severed stands for its wood only where it was severed: the saw's mark on this fibre, or
      // the kerf its ends were trimmed back to. Anywhere else the wood is whole and the bar cuts it as wood of its own;
      // before, the bar slid through it untouched, D176)
      const sk = f.sk && f.sk[2 * i] === f.sk[2 * i], kw = 2 * CFG.KERF_WIDTH;
      const elsewhere = !ends && !(sk && z2 > f.sk[2 * i] - kw && z < f.sk[2 * i + 1] + kw);
      const wf = lv ? null : sim.structure.windowFibre(s.id, i, z);
      if (wf && !(wf[1].st[wf[2]] !== 0 && elsewhere)) {
        const J = wf[1], k = wf[2];
        if (J.st[k] === 0) { if (!ends) block.push({ seg: s.id, i: k, si: i, z, z2, A: fa, live: wf[0], g }); }
        else { if (J.st[k] === 1) markBar(J, k, sim.tick); }
        if (J.st[k] !== 0 && J.force[k] < 0) pinch -= J.force[k] * CFG.MOR * (J.str || 1) * layout(J.N, J.G).dA * J.R * J.R;
        continue;
      }
      // the last fibres of a live bundle are cut where the two bodies meet
      if (liveSameAxis && (lv[2] ? z < zone : z > L - zone) && !(lv[1].st[i] !== 0 && elsewhere && (lv[2] ? z : L - z) > kw)) {
        const J = lv[1];
        if (J.st[i] === 0) { if (!ends) block.push({ seg: s.id, i, si: i, z, z2, A: fa, live: lv[0], g }); }
        else if (J.st[i] === 1) markBar(J, i, sim.tick);
        // a kerf in a fibre zone that the wood has sagged shut bears on the bar (D157)
        else if (J.force[i] < 0) pinch -= J.force[i] * CFG.MOR * (J.str || 1) * Ly.dA * J.R * J.R;
        continue;
      }
      if (ends) continue;
      block.push({ seg: s.id, i, z, z2, A: fa, g });
    }
  }
  return { block, pinch };
}

// ---- closest distance between two segments; t = fraction along the second ----
export function segDist(a0, a1, b0, b1) {
  return segDistA([a0.x, a0.y, a0.z], [a1.x, a1.y, a1.z], [b0.x, b0.y, b0.z], [b1.x, b1.y, b1.z]);
}
function segDistA(p1, q1, p2, q2) {
  const d1 = [q1[0] - p1[0], q1[1] - p1[1], q1[2] - p1[2]], d2 = [q2[0] - p2[0], q2[1] - p2[1], q2[2] - p2[2]];
  const r = [p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]];
  const a = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2], e = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2];
  const f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2];
  let s, t;
  if (a < 1e-12 && e < 1e-12) { s = 0; t = 0; }
  else if (a < 1e-12) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
  else {
    const c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2];
    if (e < 1e-12) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
    else {
      const b = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2], den = a * e - b * b;
      s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  const dx = r[0] + d1[0] * s - d2[0] * t, dy = r[1] + d1[1] * s - d2[1] * t, dz = r[2] + d1[2] * s - d2[2] * t;
  return { d: Math.hypot(dx, dy, dz), s, t };
}
