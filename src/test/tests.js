// The fibre mechanics tests of docs/TESTS.md, as data + a scenario each.
// A test: { id, title, params, fixed, seed?, interior, exploreN, grid?, fix(p, mode),
//           run(env, p) -> metrics, judge(metrics, p) -> [criterion], view }
// params: name -> { must: [lo, hi] | {list}, explore: [lo, hi], def, unit, cfg?: CFG key, scale? }
// Values are in the manifest's units; `scale` converts a cfg param to CFG units.
// A criterion: { text, ok, value?, limit?, margin? } (margin > 0 = inside the limit, as a fraction of it).

import * as THREE from '../../vendor/three/three.module.js';
import { CFG, INJ, MODE, TEST_DEFAULTS, DRONE_BITS } from '../config.js';
import { segLen, segAxis, segMass, segRadius, lerp3, junctionStrength } from '../model/world.js';
import { layout, gridFor, kerfStrain, bundleBasis } from '../model/fibres.js';
import { barkSpans, ownerOf, fibreSpans } from '../model/bark.js';
import { collarOf } from '../model/shape.js';
import { sawStep, segDist } from '../sim/saw.js';
import { generateTree } from '../model/treegen.js';
import { trunkOf } from '../model/stands.js';
import { frameApply } from '../model/flex.js';
import { DEG, Member, Ctx, dot, sub, norm } from './harness.js';

/** How far out from point q on segment s's axis, along unit direction d, its wood stops (its colliders: the bark), or r if no hit. */
function barkOut(sim, s, q, d, r) {
  const far = 4 * r + 0.5, o = { x: q.x + d[0] * far, y: q.y + d[1] * far, z: q.z + d[2] * far };
  const hit = sim.rapier.castRay(new sim.R.Ray(o, { x: -d[0], y: -d[1], z: -d[2] }), far, true, undefined, undefined, undefined, undefined, (c) => sim.colSeg.get(c.handle) === s.id);
  return hit ? far - hit.timeOfImpact : r;
}
import { cantilever, yieldMoment, edgeStress, bimodularCircle, plasticMoment, criticalTipLoad } from './analytic.js';
import { TRUCK, LOADER, worldToFrame, jawAt, radioBox } from '../model/loader.js';
import { Goe } from '../sim/goe.js';
import { HYDRANT, fountainAt } from '../model/water.js';
import { signalAt } from '../model/pipes.js';
import { SHAPE as CHIP_SHAPE, grayPile } from '../model/chipper.js';

// ---------- criteria ----------
const rel = (lim) => Math.abs(lim) || 1;
export const le = (text, v, lim) => ({ text, ok: Number.isFinite(v) && v <= lim, value: num(v), limit: lim, margin: Number.isFinite(v) ? +((lim - v) / rel(lim)).toFixed(4) : null });
export const ge = (text, v, lim) => ({ text, ok: Number.isFinite(v) && v >= lim, value: num(v), limit: lim, margin: Number.isFinite(v) ? +((v - lim) / rel(lim)).toFixed(4) : null });
export const is = (text, ok, value) => ({ text, ok: !!ok, value: value === undefined ? !!ok : value });
const num = (v) => (Number.isFinite(v) ? +v.toFixed(5) : v ?? null);

// ---------- parameter helpers ----------
const P = (must, explore, def, unit = '') => ({ must, explore, def, unit });
const BURST = 2;           // m/s: FM-62's allowance for the random burst a broken drone's pieces fly apart with
const C = (key, must, explore, scale = 1, unit = '') => ({ cfg: key, must, explore, scale, unit, def: TEST_DEFAULTS[key] / scale });
const list = (...v) => ({ list: v });

const WOOD = {      // FM-10 must-pass and explore ranges for the wood
  MOR: C('MOR', [25, 50], [5, 80], 1e6, 'MPa'),
  COMP: C('COMP', [8, 20], [2, 60], 1e6, 'MPa'),
  DENSITY: C('DENSITY', [600, 1000], [200, 1400], 1, 'kg/m³'),
  TENS_STRAIN: C('TENS_STRAIN', [0.004, 0.01], [0.0005, 0.05]),
  COMP_STRAIN: C('COMP_STRAIN', [0.006, 0.015], [0.0005, 0.05]),
  FIBRE_STRETCH: C('FIBRE_STRETCH', [0.015, 0.04], [0.002, 0.08], 1, 'm'),
  FIBRE_SLIP: C('FIBRE_SLIP', [0.02, 0.05], [0.005, 0.1], 1, 'm'),
  BEND_MAX: C('BEND_MAX', [1.2, 2.0], [0.2, 3.1], 1, 'rad'),
  FIBRE_PITCH: C('FIBRE_PITCH', [0.02, 0.04], [0.008, 0.1], 1, 'm'),
  SEG_LEN: C('SEG_LEN', [0.4, 1.0], [0.15, 2], 1, 'm'),
};
const pick = (o, ...keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));
const BEAM = {      // FM-01 / FM-02 resolution and stiffness ranges
  SEG_LEN: C('SEG_LEN', [0.3, 1.0], [0.15, 2], 1, 'm'),
  FIBRE_PITCH: C('FIBRE_PITCH', [0.02, 0.04], [0.008, 0.1], 1, 'm'),
  TENS_STRAIN: C('TENS_STRAIN', [0.004, 0.01], [0.0005, 0.1]),
  COMP_STRAIN: C('COMP_STRAIN', [0.006, 0.015], [0.0005, 0.1]),
  DENSITY: C('DENSITY', [600, 1000], [200, 1400], 1, 'kg/m³'),
};
// FM-10's default point (FM-13 names it), and the scenario values every felling run needs
const EARLY_RIP = 45;     // degrees: FM-10 counts a lengthwise split as the stem failing only before the tree is this far over
const HANG_WAIT = 8;      // s: a tree still up this long after the back cut and wedge is hanging on its hinge
const WEDGE_TIP = 15, WEDGE_WAIT = 2;      // degrees, s: a felling wedge (see fell()) stops once the tree has tipped this far towards its notch
const WEDGE_RATE = 10000, WEDGE_MAX = 150000;   // N/s, N: how hard a wedge being driven in pushes (15 t at most: two wedges and a sledge)
export const FELL = { H: 11, D: 0.5, lean: 5, delta: 0, alpha: 55, dn: 0.25, th: 0.08, step: 0.01, hc: 0.5 };
const LIMB0 = { L: 3, D: 0.12 };
const GIVE_DROOP = 30;          // degrees a limb folds down past where it started before it counts as broken (FM-04, D184)

const wrap = (a) => { a = ((a + 180) % 360 + 360) % 360 - 180; return a === -180 ? 180 : a; };
const g = () => CFG.GRAVITY;
const Et = () => CFG.MOR / CFG.TENS_STRAIN, Ec = () => CFG.COMP / CFG.COMP_STRAIN;
const perpTo = (d, ax) => norm(sub(d, ax.map((a) => a * dot(d, ax))));
const elev = (d) => Math.asin(Math.max(-1, Math.min(1, d.y))) / DEG;

function spearman(xs, ys) {
  const rank = (v) => {
    const idx = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]), r = new Array(v.length);
    for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2; i = j + 1; }
    return r;
  };
  const a = rank(xs), b = rank(ys), n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? num / Math.sqrt(da * db) : (da === db ? 1 : 0);
}

// ================= scenarios shared by several tests =================

/** Load at which the root of Limb(L, D, 0) reaches MOR (bimodular section, self-weight included). */
function limbYield(L, D) {
  const c = cantilever({ L, D, rho: CFG.DENSITY, g: g(), E: 1 });
  return (yieldMoment(D / 2, Et(), Ec(), CFG.MOR) - c.Mself) / L;
}
const held = (ctx, piece) => !!ctx.world.pieces.get(piece) && ctx.sim.structure.isHeld(piece);

/**
 * Notch, settle, back cut on member m at height p.hc, the notch facing world
 * azimuth psiDeg. o.noNotch: straight back cut leaving the hinge on the psi
 * side. o.rows: hinge thickness as a number of fibre rows. Returns the
 * back-cut handle and the geometry used.
 */
async function fellCuts(ctx, m, p, psiDeg, o = {}) {
  const dN = perpTo([Math.cos(psiDeg * DEG), 0, Math.sin(psiDeg * DEG)], m.axis);
  const hc = p.hc, R = m.R(hc), D = 2 * R, tanA = Math.tan(p.alpha * DEG);
  const fibres = m.fibresAt(hc), cs = fibres[0].cs;
  const qA = o.noNotch ? R : R - p.dn * D;
  if (!o.noNotch) {
    m.cut((ov) => { const q = dot(ov, dN) * R; return q > qA ? [hc, hc + (q - qA) * tanA] : null; });
    await ctx.run(1);
  }
  const th = o.rows ? o.rows * cs : Math.max(p.th * D, cs);          // at least one full row of fibres
  const hingeBot = qA - th, hb = hc + (o.noNotch ? 0 : p.step);
  const hingeN = fibres.filter((f) => { const q = dot(f.o, dN) * R; return q >= hingeBot && q <= qA; }).length;
  const notchIdx = new Set(o.noNotch ? [] : fibres.filter((f) => dot(f.o, dN) * R > qA).map((f) => f.i));
  const back = ctx.progressive(m, hb, (ov) => (dot(ov, dN) * R < hingeBot ? [hb, hb] : null), (ov) => dot(ov, dN));
  return { back, dN, hingeN, hc, R, notchIdx };
}

/** The felling scenario of FM-10 (FM-11 with o.noNotch). Returns its measurements. */
async function fell(env, p, o = {}) {
  const ctx = await env.ctx();
  const m = ctx.stem(p.H, p.D, p.lean * DEG, 0);
  const st = ctx.trackSettle();
  await ctx.run(2);
  const psi = o.noNotch ? 0 : p.delta;
  const { back, dN, hingeN, hc, notchIdx } = await fellCuts(ctx, m, p, psi, o);
  const notchShut = (J) => [...J.contact].some((i) => notchIdx.has(i));
  let release = null, peakU = 0, ripSeen = 0, earlyRips = 0;
  ctx.hooks.push((c) => {
    const J = c.allJoints()[0];
    // a split before the tree is EARLY_RIP over is the stem going (a barber chair); later, it is a hinge tearing out
    // as the notch shuts on a falling tree, which real ones do
    for (; ripSeen < c.rips.length; ripSeen++) { const d = m.dirOf(m.topPiece()); if (!d || Math.acos(Math.min(1, Math.max(-1, d.y))) < EARLY_RIP * DEG) earlyRips++; }
    if (J && J.end < 0) peakU = Math.max(peakU, c.worstU().U);
    if (J && J.end >= 0 && release === null) {
      const d = m.dirOf(m.topPiece());
      release = { t: c.t, angle: d ? Math.acos(Math.min(1, Math.max(-1, d.y))) / DEG : null, notchClosed: notchShut(J) };
    }
  });
  await ctx.run(90, () => back.done);
  // A felling wedge (D163). A tree with little or no lean has its weight behind the hinge and sits back on the back
  // cut, and a light one can stand on a stout hinge even once it is past it. A feller who sees it not going drives a
  // wedge into the back cut: a push along the stem on the far side of the kerf from the hinge, harder the further it
  // is driven, until the tree has tipped WEDGE_TIP degrees towards the notch. A tree already on its way over by
  // WEDGE_WAIT after the back cut gets none. With no notch (FM-11) it is the same: the wedge goes in opposite the hinge.
  {
    const tilt = () => { const d = m.dirOf(m.topPiece()); return d ? { a: Math.acos(Math.min(1, Math.max(-1, d.y))), toward: d.x * dN[0] + d.z * dN[2] > 0 } : null; };
    const s0 = tilt(), tip0 = s0 ? s0.a : 0;
    await ctx.run(WEDGE_WAIT);
    const s1 = tilt();
    if (s1 && !(s1.toward && s1.a - tip0 > 3 * DEG) && !ctx.world.pieces.get(m.topPiece())?.fixed) {
      const t0 = ctx.t;
      const wedge = ctx.addLoadAt((c) => {
        const piece = m.topPiece(), st = tilt();
        if (!st || c.world.pieces.get(piece)?.fixed) return null;
        if ((st.toward && st.a - tip0 > WEDGE_TIP * DEG) || c.t - t0 > 20) { wedge.on = false; return null; }
        // (it pushes along the stem, so where along the stem it acts does not matter: the butt of the wood above the cut)
        const e = m.segs().find((x) => x.s.piece === piece), s = e.s, ax = segAxis(s), bk = perpTo(dN.map((x) => -x), ax), r = 0.7 * m.R(hc);
        const cp = lerp3(s.a, s.b, Math.min(1, 0.01 / e.L));
        return { s, p: [cp[0] + bk[0] * r, cp[1] + bk[1] * r, cp[2] + bk[2] * r] };
      }, (c) => {
        const ax = m.axis, Fm = Math.min(WEDGE_MAX, WEDGE_RATE * (c.t - t0));
        return [ax[0] * Fm, ax[1] * Fm, ax[2] * Fm];
      }, { braced: true });
    }
  }
  const fallFrom = ctx.stepMs.length;
  // A tree left hanging on its hinge part-way over (a closed notch, or a stout hinge on a light tree) has its hinge
  // cut by the feller, at the saw's usual rate, and goes where the hinge had pointed it (D163).
  {
    await ctx.run(HANG_WAIT, () => m.top().p.y < 1.5);
    const live = ctx.sim.structure.live.get(m.topPiece());
    if (m.top().p.y >= 1.5 && live) {
      const id = m.topPiece(), A = layout(live.N, live.G).dA * live.R * live.R;
      let budget = 0;
      const act = () => {
        const j = ctx.sim.structure.live.get(id);
        if (!j) { ctx.actions = ctx.actions.filter((a) => a !== act); return; }
        budget += CFG.CUT_RATE * CFG.TICK;
        const idx = [];
        for (let i = 0; i < j.count && budget >= A; i++) if (j.st[i] === 0) { idx.push(i); budget -= A; }
        if (idx.length) ctx.sim.structure.cutLive(id, idx);
      };
      ctx.actions.push(act);
    }
  }
  await ctx.run(25, () => m.top().p.y < 1.5 && ctx.trackSettle().settled);
  const piece = m.topPiece(), free = !ctx.world.pieces.get(piece).fixed && !held(ctx, piece);
  const d = m.dirOf(piece), heading = Math.atan2(d.z, d.x) / DEG;
  const J = ctx.allJoints()[0];
  const stump = lerp3(m.base, m.axis.map((a) => a * hc), 1), butt = m.butt(piece);
  const hz = norm([dN[0], 0, dN[2]]);
  const along = butt ? (butt.x - stump[0]) * hz[0] + (butt.z - stump[2]) * hz[2] : 0;
  return {
    ctx, free, heading: +heading.toFixed(2), err: +wrap(heading - psi).toFixed(2), psi,
    topY: +m.top().p.y.toFixed(3), settled: st.settled,
    backCutTime: +((back.end >= 0 ? back.end : ctx.tick) - back.start) * CFG.TICK,
    firstLive: J ? +((J.start - back.start) * CFG.TICK).toFixed(3) : null,
    hingeLife: J ? +(((J.end >= 0 ? J.end : ctx.tick) - J.start) * CFG.TICK).toFixed(3) : null,
    hingeReleased: !!(J && J.end >= 0),
    releaseAngle: release && release.angle !== null ? +release.angle.toFixed(2) : null,
    notchClosedBeforeRelease: release ? release.notchClosed : (J ? notchShut(J) : false), kerfContact: !!(J && J.closed),
    buttAlong: +along.toFixed(3),
    hingePlanned: hingeN, hingeStart: J ? J.startElastic : null, hingeSnapped: J ? J.snapped.length : null,
    hingeEnd: J ? (J.end >= 0 ? J.endElastic : null) : null,
    peakU: +peakU.toFixed(4), stepFall: ctx.stepStats(fallFrom), splits: ctx.splits.length, rips: ctx.rips.length, earlyRips,
  };
}

/** FM-04's ramped tip load (o.stopAtLive: stop as soon as the limb goes live; o.cap: hold the load at that). */
async function overload(env, p, o = {}) {
  const ctx = await env.ctx();
  const m = ctx.limb(p.L, p.D, 0);
  const Py = limbYield(p.L, p.D), Pmax = o.Pmax ?? 2 * Math.max(Py, 50), t0 = ctx.t;
  const P = (c) => Math.min(o.cap ?? Infinity, Pmax * Math.min(1, (c.t - t0) / 10));
  ctx.addLoad(m, p.L, (c) => [0, -P(c), 0], { weight: true });     // (a dead weight the fibres feel, as a person's, D184)
  let Plive = null, liveT = null, freeT = null, droopFree = null, Pfree = null, Pgive = null;
  const e0 = elev({ y: m.axis[1] });
  ctx.hooks.push((c) => {
    const J = c.allJoints()[0];
    if (J && Plive === null) { Plive = P(c); liveT = c.t; }
    if (J && freeT === null && !held(c, m.topPiece())) { freeT = c.t; Pfree = P(c); const d = m.dirOf(m.topPiece()); droopFree = d ? e0 - elev(d) : null; }
    // given way: come free, or folded down GIVE_DROOP past where it started (a limb hanging on its strap is broken, D184)
    if (J && Pgive === null) { const d = m.dirOf(m.topPiece()); if (freeT !== null || (d && e0 - elev(d) > GIVE_DROOP)) Pgive = P(c); }
  });
  return { ctx, m, Py, Pmax, P, get Plive() { return Plive; }, get liveT() { return liveT; }, get freeT() { return freeT; }, get droopFree() { return droopFree; }, get Pfree() { return Pfree; }, get Pgive() { return Pgive; } };
}

/** Grow a tree from the TREE_* settings (FM-40's scenario) and watch it for `T` s. */
async function standUp(env, T = 30) {
  const ctx = await env.ctx();
  ctx.sim.grow();
  const ids = ctx.treeSegs, w = ctx.world;
  const nTrunk = Math.min(ids.length, Math.max(1, Math.round(CFG.TREE_HEIGHT / Math.max(0.1, CFG.SEG_LEN))));
  const trunk = new Set(ids.slice(0, nTrunk));
  let total = 0; for (const id of ids) { const s = w.segs.get(id); total += segMass(s) + s.leaf; }
  const st = ctx.trackSettle();
  const info = { ctx, trunk, nTrunk, ids, total, lost: 0, trunkLive: false, maxPiece: 0, at10: null };
  const kind = (s) => (trunk.has(s.id) ? 'trunk' : s.r0 < 0.04 ? 'twig' : 'limb');
  const depth = (s) => { let d = 0; for (let x = s; x && x.parent >= 0; x = w.segs.get(x.parent)) d++; return d; };
  info.kind = kind;
  let seen = 0;
  const collapsed = () => info.trunkLive || info.lost >= 0.25 * total;
  ctx.hooks.push((c) => {
    for (; seen < c.splits.length; seen++) {
      const sp = c.splits[seen];
      if (!sp.fromFixed) continue;
      info.lost += sp.mass; info.maxPiece = Math.max(info.maxPiece, sp.mass);
      if (sp.live && trunk.has(sp.seg)) info.trunkLive = true;
      if (!info.first) { const s = w.segs.get(sp.seg); info.first = { t: +c.t.toFixed(3), kind: s ? kind(s) : '?', depth: s ? depth(s) : null, diam: s ? +(2 * s.r0).toFixed(3) : null }; }
    }
  });
  const rest = new Map(); for (const id of ids) rest.set(id, w.segs.get(id).b.slice());
  await ctx.run(Math.min(T, 10), collapsed);
  if (ctx.t >= 9.99) {
    const U = ctx.worstU(), flex = ctx.sim.structure.flex;
    let sag = 0;
    for (const s of w.segs.values()) {
      if (w.kids(s.id).length || trunk.has(s.id) || !w.pieces.get(s.piece)?.fixed || !rest.has(s.id)) continue;
      const p = frameApply(flex.at(s.id, 1), s.b), r = rest.get(s.id);
      let len = 0; for (let x = s; x && !trunk.has(x.id); x = w.segs.get(x.parent)) len += segLen(x);
      sag = Math.max(sag, Math.hypot(p[0] - r[0], p[1] - r[1], p[2] - r[2]) / Math.max(0.1, len));
    }
    info.at10 = { U: +U.U.toFixed(4), Ukind: U.seg >= 0 && w.segs.get(U.seg) ? kind(w.segs.get(U.seg)) : null, settled: st.settled, sagFrac: +sag.toFixed(4), splits: ctx.splits.length };
  }
  if (T > 10 && !collapsed()) await ctx.run(T - 10, collapsed);
  info.collapsed = collapsed();
  return info;
}

function treeMetrics(info) {
  const ctx = info.ctx, w = ctx.world, top = w.segs.get(info.ids[info.nTrunk - 1]);
  const fromFixed = ctx.splits.filter((s) => s.fromFixed);
  let grade;
  if (info.collapsed) grade = 'collapse';
  else if (!fromFixed.length) grade = info.at10 && info.at10.settled ? 'stable' : 'restless';
  else if (info.maxPiece < CFG.DEBRIS_MASS) grade = 'sheds';
  else grade = 'limb loss';
  const lean = top ? Math.acos(Math.min(1, top.b[1] / Math.hypot(top.b[0], top.b[1], top.b[2]))) / DEG : null;
  let limbs = 0; for (const id of info.ids) { const s = w.segs.get(id); if (s && info.trunk.has(s.parent) && !info.trunk.has(s.id)) limbs++; }
  return {
    grade, firstSplit: info.first || null, at10: info.at10, massLost: +info.lost.toFixed(2), totalMass: +info.total.toFixed(1),
    segs: info.ids.length, fibres: ctx.fibreCount(), capHit: info.ids.length >= CFG.SEG_CAP,
    step: ctx.stepStats(), lean: lean !== null ? +lean.toFixed(2) : null, limbs,
  };
}
const TREE_PARAMS = {
  TREE_HEIGHT: C('TREE_HEIGHT', [6, 18], [3, 30], 1, 'm'),
  TREE_DIAMETER: C('TREE_DIAMETER', [0.3, 0.8], [0.1, 1.5], 1, 'm'),
  BRANCH_DENSITY: C('BRANCH_DENSITY', [0.5, 1.5], [0, 3]),
  BRANCH_LENGTH: C('BRANCH_LENGTH', [0.6, 1.5], [0.2, 3]),
  FIBRE_PITCH: C('FIBRE_PITCH', [0.02, 0.04], [0.008, 0.1], 1, 'm'),
  GRID_MAX: C('GRID_MAX', [11, 21], [3, 25]),
  SEG_LEN: C('SEG_LEN', [0.4, 1.0], [0.15, 2], 1, 'm'),
  MOR: C('MOR', [25, 50], [2, 80], 1e6, 'MPa'),
  DENSITY: C('DENSITY', [600, 1000], [200, 1400], 1, 'kg/m³'),
  TENS_STRAIN: C('TENS_STRAIN', [0.004, 0.01], [0.0005, 0.1]),
  COMP_STRAIN: C('COMP_STRAIN', [0.006, 0.015], [0.0005, 0.1]),
};
const TREE_SEED = { key: 'TREE_SEED', must: Array.from({ length: 20 }, (_, i) => i + 1), explore: [1, 200] };
/** Slenderness (height / diameter) must stay in range; GRID_MAX must be odd. */
function fixTree(p, mode) {
  const [lo, hi] = mode === 'must' ? [15, 35] : [2, 400];
  p.TREE_DIAMETER = Math.min(Math.max(p.TREE_DIAMETER, p.TREE_HEIGHT / hi), p.TREE_HEIGHT / lo);
  p.GRID_MAX = Math.round(p.GRID_MAX); if (p.GRID_MAX % 2 === 0) p.GRID_MAX += 1;
  return p;
}

// ================= the tests =================
/** FM-50 / FM-51: a player gets on the loader, drives to the wood place() put down (its first segment), presses
 *  {interact} once the prompt matches offer, drives to the truck and lets go there. */
async function loaderRun(env, p, place, offer) {
  const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, ld = sim.loader;
  const yawQ = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
  // the loader at the origin facing +x; the truck ahead and to its left, its side toward the loader's path
  const lp = ld.pose(0, 0, yawQ(0)), T = { p: [8, 0, 8], q: yawQ(0) };
  sim.emit({ t: 'loader', p: lp.p, q: lp.q, truck: T });
  sim.emit({ t: 'job', id: 'test' });                            // a job, so the claw's stickers are handed out
  const tg = place(ctx, p);
  // what the claw goes for: wood (a segment id) or a thing ({at, body, kg, done}: a chipper, a bin, a player)
  const seg = typeof tg === 'number' ? tg : -1, thing = seg < 0 ? tg : null;
  const piece = () => w.segs.get(seg)?.piece, kg0 = thing ? thing.kg() : sim.weightOf(piece());
  const bodyOf = () => thing ? thing.body() : sim.bodies.get(piece());
  // the player, behind the loader, looking at it
  sim.players.add(1, 'Tester', 0x3a9be8, [], false, [-3.2, 0.3]);
  const pl = sim.players.list.get(1), inp = { mx: 0, my: 0, yaw: -Math.PI / 2, pitch: -0.25, sy: 0, sp: 0, rt: 0, lt: 0, hi: 0, hd: 0, c: { ...pl.input.c } };
  const press = () => { inp.c = { ...inp.c, interact: (inp.c.interact || 0) + 1 }; };
  const send = () => sim.players.setInput(1, { ...inp, c: { ...inp.c } });
  ctx.actions.push(send);
  const m = { kg: Number.isFinite(kg0) ? Math.round(kg0) : null, mounted: null, grabbed: null, lifted: null, released: null, hauled: null, topY: 0, prompt: '' };
  // drive toward a point: turn on the spot while it is off to the side, then go, steering on the way
  const steer = (x, z, speed) => {
    const l = ld.toLocal({ x, y: 0, z }), ang = Math.atan2(l[2], l[0]);
    if (Math.abs(ang) > 0.25) { inp.mx = Math.sign(ang); inp.my = 0; } else { inp.mx = Math.max(-1, Math.min(1, ang * 3)); inp.my = speed; }
    return Math.hypot(l[0], l[2]);
  };
  // INV-3 judges free fall. Wood in the claw is moved by it (squaring up, a stump coming out of the ground: up to
  // about 2.5 m/s), so while held it is judged as though it fell from 0.5 m above where it is, and once let go,
  // from where the claw let it go
  if (!thing) ctx.hooks.push(() => { const b = sim.bodies.get(piece()); if (b && ld.hold) ctx.h0.set(piece(), Math.max(ctx.h0.get(piece()) || 0, b.worldCom().y + 0.5)); });
  await ctx.run(1);
  press();                                                       // {interact} on the loader
  if (!(await ctx.run(2, () => pl.mode === 3))) return { ...m, why: 'did not get on' };
  m.mounted = +ctx.t.toFixed(2);
  // up to the round until the prompt offers to grab it
  const got = await ctx.run(30, () => {
    const q = thing ? thing.at() : (() => { const sg = w.segs.get(seg); return sim.segToWorld(sg, sg.a); })();
    steer(q.x, q.z, 0.5);
    return offer.test(pl.prompt || '');
  });
  inp.mx = inp.my = 0;
  m.prompt = pl.prompt;
  if (!got) return { ...m, why: 'never had the wood in the jaws' };
  press();                                                       // grab and lift
  if (!(await ctx.run(1, () => ld.hold && ld.hold.kind === 'carry'))) return { ...m, why: 'the claw did not take it: ' + (ld.hold ? ld.hold.kind : ld.note || 'nothing') };
  m.grabbed = +ctx.t.toFixed(2); m.kg = Math.round(thing ? thing.kg() : sim.weightOf(piece()));
  m.stickers = Object.keys(w.awards.got).filter((k) => w.awards.got[k][1] !== undefined).sort().join(',');
  if (!(await ctx.run(10, () => ld.phase === 'up'))) return { ...m, why: 'the arms did not get up' };
  m.lifted = +ctx.t.toFixed(2); m.topY = +bodyOf().worldCom().y.toFixed(2);
  // to the truck: out to a spot in front of its side, turn to face it, drive in until it stops
  const bx = T.p[0] + (TRUCK.BED.lo[0] + TRUCK.BED.hi[0]) / 2, wz = T.p[2] - TRUCK.HW - 3.5;
  if (!(await ctx.run(30, () => steer(bx, wz, 0.6) < 0.6))) return { ...m, why: 'did not reach the truck' };
  if (!(await ctx.run(10, () => { const l = ld.toLocal({ x: bx, y: 0, z: T.p[2] }); inp.mx = Math.sign(l[2]) * Math.min(1, Math.abs(Math.atan2(l[2], l[0])) * 2); inp.my = 0; return Math.abs(Math.atan2(l[2], l[0])) < 0.05; }))) return { ...m, why: 'did not turn to the truck' };
  let still = 0;
  await ctx.run(15, () => { steer(bx, T.p[2], 0.4); const v = ld.body.linvel(); still = Math.hypot(v.x, v.z) < 0.05 ? still + CFG.TICK : 0; return still > 0.5; });
  inp.mx = inp.my = 0;
  press();                                                       // let go and lower
  m.released = +ctx.t.toFixed(2);
  { const t = ld.body.translation(), J = ld.toWorld(jawAt(ld.arm)), b = bodyOf(), c = b && b.worldCom();
    m.atRelease = { loader: worldToFrame(T.p, T.q, [t.x, t.y, t.z]).map((x) => +x.toFixed(2)), jaw: worldToFrame(T.p, T.q, [J.x, J.y, J.z]).map((x) => +x.toFixed(2)), com: c ? worldToFrame(T.p, T.q, [c.x, c.y, c.z]).map((x) => +x.toFixed(2)) : null }; }
  if (thing) { await ctx.run(6); await ctx.run(5, () => ld.phase === 'down'); return { ...m, ...thing.done() }; }
  if (!(await ctx.run(20, () => !w.segs.has(seg)))) {
    const b = sim.bodies.get(piece()), c = b && b.worldCom(), l = c && worldToFrame(T.p, T.q, [c.x, c.y, c.z]), v = b && b.linvel();
    return { ...m, why: 'it was not hauled away', endTruck: l && l.map((x) => +x.toFixed(2)), endV: v && +Math.hypot(v.x, v.y, v.z).toFixed(2) };
  }
  m.hauled = +ctx.t.toFixed(2); m.truckKg = Math.round(w.loader.kg); m.dirt = (w.loader.dirt || []).length;
  await ctx.run(3, () => ld.phase === 'down');
  return m;
}

/**
 * The real saw (sim/saw.js sawStep, full throttle) fed from A along f with its bar along b (world THREE vectors),
 * until it has fed `dist` m or stops (pinched, or 20 s). As FM-61 drives it.
 */
async function sawFeed(ctx, A, f, b, dist) {
  const sim = ctx.sim, len = CFG.BAR_LEN, A0 = A.clone();
  const pl = { id: 1, body: { translation: () => ({ x: A.x + f.x * 0.5, y: A.y - CFG.EYE, z: A.z + f.z * 0.5 }) }, input: { pitch: 0, yaw: 0 }, pinchT: 0,
    saw: { on: true, A: A.clone(), b: b.clone(), f: f.clone(), len, sy: 0, sp: 0, stuck: false, cutting: false, prog: new Map(), ropeT: 0 } };
  let done = false;
  const act = () => {
    if (done) return;
    sawStep(sim, pl, { lt: 1, rt: 1, sy: 0, sp: 0, yaw: 0 }, CFG.TICK, true, null);
    if (!pl.saw.on || pl.saw.stuck || pl.saw.A.clone().sub(A0).dot(f) >= dist) done = true;
  };
  ctx.actions.push(act);
  await ctx.run(20, () => done);
  ctx.actions = ctx.actions.filter((x) => x !== act);
  return pl.saw.A.clone().sub(A0).dot(f);
}

export const TESTS = [
  {
    id: 'FM-01', title: 'Cantilever sags as beam theory says', time: 10,
    params: { L: P([1.5, 6], [0.5, 10], 3, 'm'), D: P([0.06, 0.3], [0.03, 0.6], 0.12, 'm'), ...BEAM },
    async run(env, p) {
      const ctx = await env.ctx(), m = ctx.limb(p.L, p.D, 0), tip0 = m.top().p.clone(), st = ctx.trackSettle();
      await ctx.run(10, () => st.settled);
      const sag = tip0.y - m.top().p.y, c = { L: p.L, D: p.D, rho: CFG.DENSITY, g: g(), stubL: 0.5, stubD: 1.5 * p.D };
      const f = m.segs()[0].s.f;
      return {
        sag: +sag.toFixed(5), sagStiff: +cantilever({ ...c, E: Et() }).sag.toFixed(5), sagSoft: +cantilever({ ...c, E: Ec() }).sag.toFixed(5),
        sagBimodular: +cantilever({ ...c, Et: Et(), Ec: Ec() }).sag.toFixed(5),
        rootMaxT: f.maxT, rootMinC: f.minC, settleTime: st.settled ? +st.since.toFixed(2) : null, splits: ctx.splits.length,
      };
    },
    judge: (m) => [
      ge('sag >= stiff bound - 20%', m.sag, 0.8 * m.sagStiff), le('sag <= soft bound + 20%', m.sag, 1.2 * m.sagSoft),
      le('settles within 5 s', m.settleTime ?? Infinity, 5), is('no split', m.splits === 0, m.splits),
    ],
    view: (p) => ({ target: [p.L / 2, p.L + 1.5, 0], dist: p.L * 1.4 + 1, yaw: 0, pitch: 0 }),
  },
  {
    // The owner's stiffness check: a known weight on a limb of known size, the sag it gives against beam theory with the
    // engine's own moduli and with real green wood (E about 8 GPa), from a light load up to where the limb would break.
    id: 'FM-67', title: 'Limb under a hanging weight sags as beam theory says', time: 30,
    params: { L: P([3, 7], [1, 10], 7, 'm'), D: P([0.1, 0.36], [0.05, 0.6], 0.36, 'm'), a: P([0.7, 0.7], [0.3, 1], 0.7), angle: P([0, 35], [-30, 60], 35, '°'), taper: P([0.5, 0.5], [0.3, 1], 0.5) },
    async run(env, p) {
      const ctx = await env.ctx(), th = p.angle * DEG, m = ctx.limb(p.L, p.D, th, p.taper), a = p.a * p.L;
      const r = (x) => p.D / 2 * (1 - (1 - p.taper) * x / p.L), n = 400, dx = p.L / n, cs = Math.cos(th);
      // self-weight moment at x, and the sag at a from a load P there (transverse; vertical = that times cos)
      const Mself = (x) => { let M = 0; for (let k = Math.floor(x / dx); k < n; k++) { const xm = (k + 0.5) * dx; if (xm > x) M += CFG.DENSITY * g() * Math.PI * r(xm) ** 2 * dx * cs * (xm - x); } return M; };
      const sagAt = (P, EIof) => { let y = 0; for (let k = 0; k < n; k++) { const x = (k + 0.5) * dx; if (x > a) break; y += P * cs * (a - x) * (a - x) / EIof(r(x)) * dx; } return y * cs; };
      // the load at which the worst section first reaches MOR (elastic, bimodular)
      let Pel = Infinity;
      for (let k = 0; k < n; k++) { const x = k * dx; if (x >= a) break; const Pk = (yieldMoment(r(x), Et(), Ec(), CFG.MOR) - Mself(x)) / (cs * (a - x)); if (Pk < Pel) Pel = Pk; }
      let P = 0;
      ctx.addLoad(m, a, () => [0, -P, 0], { weight: true });
      const pt = () => { const e = m.segAt(a), t = Math.min(1, Math.max(0, (a - e.h0) / e.L)); return ctx.sim.segToWorld(e.s, lerp3(e.s.a, e.s.b, t)).y; };
      await ctx.run(4);
      const y0 = pt(), rows = [];
      let zones = 0; ctx.world.on((ev) => { if (ev.t === 'zone') zones++; });
      for (const f of [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]) {
        const P0 = P, P1 = f * Pel, t0 = ctx.t;
        ctx.actions.push(function ramp(c) { P = P0 + (P1 - P0) * Math.min(1, (c.t - t0) / 0.5); if (c.t - t0 > 0.5) c.actions = c.actions.filter((x) => x !== ramp); });
        await ctx.run(3);
        const sag = y0 - pt(), eng = sagAt(P1, (R) => bimodularCircle(R, Et(), Ec(), 120).EI), real = sagAt(P1, (R) => 8e9 * Math.PI * R ** 4 / 4);
        rows.push({ f, P: +P1.toFixed(0), sag: +sag.toFixed(4), beam: +eng.toFixed(4), real8GPa: +real.toFixed(4), ratio: +(sag / eng).toFixed(3), zones, held: !!ctx.world.pieces.get(m.topPiece())?.fixed });
      }
      const r3 = rows[2];
      return { Pel: +Pel.toFixed(0), kg: +(Pel / g()).toFixed(0), rows, ratio30: r3.ratio, ratio90: rows[8].ratio, zones, splits: ctx.splits.length };
    },
    judge: (m) => [
      ge('at 30% of breaking: sag >= 0.8 x beam theory (engine moduli)', m.ratio30, 0.8), le('at 30% of breaking: sag <= 1.25 x beam theory', m.ratio30, 1.25),
      ge('at 90% of breaking: sag >= 0.8 x beam theory', m.ratio90, 0.8),
    ],
    view: (p) => ({ target: [p.L / 2, p.L + 1, 0], dist: p.L * 1.6 + 1, yaw: 0, pitch: 0.1 }),
  },
  {
    // The owner's check for D194: a felled tree's limbs still flex, crack and snap when it lands. A leaning stem with
    // limbs on the side it falls towards is sawn right through at the base and falls; its limbs hit the ground first.
    id: 'FM-68', title: "A felled tree's limbs break when it lands", time: 12,
    params: { H: P([9, 13], [6, 16], 11, 'm'), D: P([0.35, 0.5], [0.2, 0.7], 0.4, 'm'), lean: P([10, 20], [5, 30], 15, '°'), dLimb: P([0.06, 0.12], [0.03, 0.2], 0.08, 'm'), Llimb: P([2.5, 4], [1, 6], 3, 'm') },
    async run(env, p) {
      const ctx = await env.ctx(), th = p.lean * DEG, ax = [Math.sin(th), Math.cos(th), 0], list = [];
      // trunk segments first, so limbs can hang from them
      Ctx.chain(list, -1, [0, 0, 0], ax, p.H, p.D / 2, p.D / 2 * 0.4);
      const nT = list.length, limbs = [];
      for (const [h, az] of [[0.55, 0.6], [0.65, -0.6], [0.75, 0.3], [0.85, -0.3]]) {
        const k = Math.min(nT - 1, Math.floor(h * nT)), base = list[k].b;
        // pointing out and down the way the tree leans, so they meet the ground before the trunk does
        const d = norm([Math.cos(az) * 0.9, -0.25, Math.sin(az)]);
        const i0 = list.length;
        Ctx.chain(list, k, base, d, p.Llimb, p.dLimb / 2, p.dLimb / 2 * 0.5);
        limbs.push(list.slice(i0));
      }
      const ids = ctx.plant(list), limbIds = new Set(); let n = nT;
      for (const l of limbs) for (let q = 0; q < l.length; q++) limbIds.add(ids[n++]);
      const m = new Member(ctx, [0, 0, 0], ax, p.H, p.D / 2, p.D / 2 * 0.4);
      await ctx.run(1);
      const pieces0 = ctx.world.pieces.size, z0 = ctx.splits.length;
      m.cut(() => [0.5, 0.5]);                     // sawn right through
      let landT = null;
      ctx.hooks.push((c) => { if (landT === null) { const t = m.top().p; if (t.y < 0.3 * p.H) landT = c.t; } });
      await ctx.run(10);
      const limbSplits = ctx.splits.slice(z0).filter((x) => limbIds.has(x.seg)).length;
      let zones = 0; for (const j of ctx.allJoints()) if (limbIds.has(j.rootSeg ?? -1)) zones++;
      // a limb counts as broken if some of it is no longer on the trunk's piece
      const trunkPiece = m.segs()[m.segs().length - 1].s.piece;
      let broken = 0;
      for (let q = 0, k = nT; q < limbs.length; q++) { let off = false; for (let r = 0; r < limbs[q].length; r++, k++) { const g = ctx.world.segs.get(ids[k]); if (g && g.piece !== trunkPiece) off = true; } if (off) broken++; }
      return { limbSplits, brokenLimbs: broken, landed: landT !== null, landT, pieces: ctx.world.pieces.size - pieces0 };
    },
    judge: (m) => [is('the tree falls', m.landed), ge('at least one limb cracks or snaps on landing', m.brokenLimbs, 1)],
    view: (p) => ({ target: [p.H / 2, 1, 0], dist: p.H * 1.2 + 2, yaw: 0.6, pitch: 0.3 }),
  },
  {
    id: 'FM-02', title: 'Fibre stress matches beam theory at the root', time: 5,
    params: { L: P([1.5, 6], [0.5, 10], 3, 'm'), D: P([0.06, 0.3], [0.03, 0.6], 0.12, 'm'), Pfrac: P([0, 0.5], [0, 0.95], 0.3), ...BEAM },
    async run(env, p) {
      const ctx = await env.ctx(), m = ctx.limb(p.L, p.D, 0);
      // D159: wood is stiff only below ZONE_AT of its strength, so the beam check loads it only that far
      const Py = limbYield(p.L, p.D), Ptop = p.Pfrac * CFG.ZONE_AT * Math.max(0, Py), lv = [0.2, 0.4, 0.6, 0.8, 1.0];
      let k = 0, tk = ctx.t;
      ctx.addLoad(m, p.L, (c) => { const a = k ? lv[k - 1] : 0, b = lv[k]; return [0, -Ptop * (a + (b - a) * Math.min(1, (c.t - tk) / 0.5)), 0]; });
      const steps = [];
      for (k = 0; k < lv.length; k++) { tk = ctx.t; await ctx.run(1); const f = m.segs()[0].s.f; steps.push([f.maxT, f.minC]); }
      const M = cantilever({ L: p.L, D: p.D, rho: CFG.DENSITY, g: g(), E: 1 }).Mself + Ptop * p.L, R = p.D / 2;
      const { c, EI } = bimodularCircle(R, Et(), Ec());
      const [maxT, minC] = steps[steps.length - 1], McI = edgeStress(M, R);
      let mono = true; for (let i = 1; i < steps.length; i++) if (steps[i][0] < steps[i - 1][0] * (1 - 1e-6) - 1) mono = false;
      return { P: +Ptop.toFixed(1), Py: +Py.toFixed(1), maxT, minC, McI, ratioT: maxT / McI, ratioC: -minC / McI,
        bimodT: Et() * M / EI * (R - c), bimodC: Ec() * M / EI * (R + c), monotonic: mono, levels: steps.map((s) => s[0]), splits: ctx.splits.length };
    },
    judge: (m) => [
      // the owner's call (FM-02 card): against the bimodular section, whose tension and compression stiffness
      // differ, not the symmetric M c / I
      ge('maxT >= 0.6 x bimodular', m.maxT / m.bimodT, 0.6), le('maxT <= 1.6 x bimodular', m.maxT / m.bimodT, 1.6),
      ge('|minC| >= 0.6 x bimodular', -m.minC / m.bimodC, 0.6), le('|minC| <= 1.6 x bimodular', -m.minC / m.bimodC, 1.6),
      is('maxT rises monotonically with P', m.monotonic), is('no split', m.splits === 0, m.splits),
    ],
    view: (p) => ({ target: [0, p.L + 1.5, 0], dist: 1.2, yaw: 0.6, pitch: 0.2 }),
  },
  {
    id: 'FM-03', title: 'A plain stem stands and settles', time: 15,
    params: {
      H: P([4, 20], [2, 35], 11, 'm'), D: P([0.2, 0.8], [0.05, 1.5], 0.5, 'm'), lean: P([0, 10], [0, 30], 5, '°'),
      SEG_LEN: C('SEG_LEN', [0.3, 1.0], [0.15, 2], 1, 'm'),
      FLEX_FREQ: C('FLEX_FREQ', [4.5, 13.5], [2, 30], 1, 'rad/s'), FLEX_DAMP: C('FLEX_DAMP', [0.175, 0.525], [0.05, 1.5]),
      TENS_STRAIN: BEAM.TENS_STRAIN, COMP_STRAIN: BEAM.COMP_STRAIN,
    },
    fix(p, mode) { const [lo, hi] = mode === 'must' ? [15, 60] : [5, 200]; p.D = Math.min(Math.max(p.D, p.H / hi), p.H / lo); return p; },
    async run(env, p) {
      const ctx = await env.ctx(), m = ctx.stem(p.H, p.D, p.lean * DEG, 0), top0 = m.top().p.clone(), st = ctx.trackSettle();
      let peak = 0;
      ctx.hooks.push(() => { peak = Math.max(peak, m.top().p.distanceTo(top0)); });
      await ctx.run(15, (c) => st.settled && c.t > st.since + 1);
      const rest = m.top().p.distanceTo(top0);
      return { rest: +rest.toFixed(5), restFrac: rest / p.H, peak: +peak.toFixed(5), U: ctx.worstU().U, settleTime: st.settled ? +st.since.toFixed(2) : null, splits: ctx.splits.length };
    },
    judge: (m) => [
      le('settles within 8 s', m.settleTime ?? Infinity, 8), le('extra lean at rest < 2% of H', m.restFrac, 0.02),
      le('peak overshoot < 3x resting displacement', m.peak, 3 * Math.max(m.rest, 0.001)), is('no split', m.splits === 0, m.splits), le('U < 0.5', m.U, 0.5),
    ],
    view: (p) => ({ target: [0, p.H / 2, 0], dist: p.H * 1.3, yaw: Math.PI / 2, pitch: 0 }),
  },
  {
    id: 'FM-04', title: 'Overload: breaks at the right load, in the right order', time: 20,
    params: {
      L: P([1.5, 5], [0.5, 10], 3, 'm'), D: P([0.06, 0.25], [0.03, 0.5], 0.12, 'm'), MOR: C('MOR', [20, 50], [2, 80], 1e6, 'MPa'),
      FIBRE_STRETCH: C('FIBRE_STRETCH', [0.01, 0.04], [0.002, 0.08], 1, 'm'), FIBRE_PITCH: C('FIBRE_PITCH', [0.02, 0.04], [0.008, 0.1], 1, 'm'),
    },
    async run(env, p) {
      // (D181) what a tapered limb breaks at: not before its worst section first reaches MOR (elastic, both moduli),
      // not after that section is fully plastic (tension side all at MOR, compression side all crushing at COMP)
      const sec = (cap) => criticalTipLoad({ L: p.L, D: p.D, rho: CFG.DENSITY, g: g(), cap });
      const el = sec((r) => yieldMoment(r, Et(), Ec(), CFG.MOR)), pl = sec((r) => plasticMoment(r, CFG.MOR, CFG.COMP));
      const o = await overload(env, p, { Pmax: 1.3 * Math.max(pl.P, 50) }), ctx = o.ctx;
      await ctx.run(20, (c) => (o.freeT !== null && c.t > o.freeT + 1) || (o.Pgive !== null && c.t > 1 + (o.giveT ??= c.t)));
      const J = ctx.allJoints()[0];
      let first = null, rho = null, n = 0, where = null;
      if (J) where = +Math.hypot(J.j.O[0] - o.m.base[0], J.j.O[1] - o.m.base[1], J.j.O[2] - o.m.base[2]).toFixed(3);
      if (J && J.snapped.length) {
        const lay = layout(J.j.N, J.j.G), R = J.j.R, up = (i) => (J.j.u[1] * lay.X[i] + J.j.v[1] * lay.Y[i]) * R;
        first = +up(J.snapped[0].i).toFixed(4); n = J.snapped.length;
        if (n >= 3) rho = spearman(J.snapped.map((s) => s.tick), J.snapped.map((s) => -up(s.i)));
      }
      return { Pel: +el.P.toFixed(1), Ppl: +pl.P.toFixed(1), worstAt: +el.at.toFixed(3), brokeAt: where,
        Plive: o.Plive !== null ? +o.Plive.toFixed(1) : null, Pbreak: o.Pgive !== null ? +o.Pgive.toFixed(1) : null, Pfree: o.Pfree !== null ? +o.Pfree.toFixed(1) : null,
        ratioEl: o.Pgive !== null ? +(o.Pgive / el.P).toFixed(3) : null, ratioPl: o.Pgive !== null ? +(o.Pgive / pl.P).toFixed(3) : null,
        firstSnapHeight: first, spearman: rho !== null ? +rho.toFixed(3) : null, nSnapped: n, free: o.freeT !== null, gave: o.Pgive !== null,
        liveToFree: o.freeT !== null && o.liveT !== null ? +(o.freeT - o.liveT).toFixed(3) : null, droopAtFree: o.droopFree !== null ? +o.droopFree.toFixed(1) : null };
    },
    judge: (m) => [
      // D181: judged on the load the limb breaks at (comes free), against its worst section, not where a zone forms
      ge('breaks at >= 0.9 x first-yield load of its worst section', m.ratioEl ?? NaN, 0.9),
      le('breaks at <= 1.1 x fully plastic load of its worst section', m.ratioPl ?? NaN, 1.1),
      is('first fibre to snap is on the tension face', m.firstSnapHeight > 0, m.firstSnapHeight),
      m.nSnapped >= 3 ? ge('snap order follows tension-side distance (Spearman > 0.8)', m.spearman, 0.8) : is('snap order (fewer than 3 snapped: not judged)', true, m.nSnapped),
      is(`limb gives way (comes free, or folds ${GIVE_DROOP}° down)`, m.gave),
    ],
    view: (p) => ({ target: [p.L / 2, p.L + 1, 0], dist: p.L * 1.6 + 1, yaw: 0, pitch: 0.1 }),
  },
  {
    id: 'FM-05', title: 'Cracked but holding', time: 20,
    params: { k: P([1.0, 1.1], [1.0, 1.5], 1.05) },
    fixed: { ...LIMB0 },
    steps: { phase: [2, 1] },             // 1: find where the limb goes live; 2: hold a fresh limb at k times that
    async run(env, p) {
      const a = await overload(env, p);
      await a.ctx.run(20, () => a.Plive !== null);
      if (p.phase === 1) { await a.ctx.run(3); return { one: true, phase: 1, Plive: a.Plive !== null ? +a.Plive.toFixed(1) : null }; }
      if (a.Plive === null) return { Plive: null, held: true, settleAfterHold: 0, lateSnaps: 0, note: 'never went live under 2x the analytic load' };
      const cap = p.k * a.Plive, b = await overload(env, p, { cap }), ctx = b.ctx;
      let holdT = null, peak = 0, lastAbove = null;
      const ke = [];
      ctx.hooks.push((c) => {
        if (holdT === null && b.P(c) >= cap) holdT = c.t;
        const piece = b.m.topPiece(), body = c.sim.bodies.get(piece);
        let e = 0;
        if (body && !c.world.pieces.get(piece).fixed) { const v = body.linvel(), w = body.angvel(), M = body.mass(); e = 0.5 * M * (v.x ** 2 + v.y ** 2 + v.z ** 2) + 0.5 * M * (p.L / 2) ** 2 * (w.x ** 2 + w.y ** 2 + w.z ** 2); }
        ke.push([c.t, e]); peak = Math.max(peak, e);
      });
      await ctx.run(20);
      for (const [t, e] of ke) if (e > 0.01 * peak) lastAbove = t;
      const J = ctx.allJoints()[0], late = J ? J.snapped.filter((s) => s.tick * CFG.TICK > ctx.t - 5).length : 0;
      return { Plive: +a.Plive.toFixed(1), cap: +cap.toFixed(1), held: held(ctx, b.m.topPiece()), holdT, peakKE: +peak.toFixed(3),
        settleAfterHold: holdT !== null && lastAbove !== null ? +(lastAbove - holdT).toFixed(3) : 0, lateSnaps: late };
    },
    judge: (m) => (m.one ? [] : [is('limb still held at the end', m.held), le('kinetic energy below 1% of peak within 5 s', m.settleAfterHold, 5), is('no fibre snaps in the last 5 s', m.lateSnaps === 0, m.lateSnaps)]),
    view: () => ({ target: [1.5, 4, 0], dist: 5, yaw: 0, pitch: 0.1 }),
  },
  {
    // The owner's (2026-12-03): limbs a climber stands on must hold their real load, judged by a person on the limb.
    // A real player body (capsule, P_MASS) is set down on a level limb at `at` of its length and stands there; what
    // holds it is Rapier's contact, which the fibre solve only learns of from how the wood moves (D184).
    id: 'FM-06', title: 'A person standing on a limb: a limb that can take their weight holds them', time: 12,
    params: { L: P([2, 4], [1, 6], 3, 'm'), D: P([0.1, 0.25], [0.05, 0.4], 0.16, 'm'), at: P([0.5, 0.9], [0.2, 0.98], 0.9, '× L') },
    async run(env, p) {
      const ctx = await env.ctx(), sim = ctx.sim, m = ctx.limb(p.L, p.D, 0), x = p.at * p.L;
      await ctx.run(1);
      const sec = (cap) => criticalTipLoad({ L: p.L, D: p.D, rho: CFG.DENSITY, g: g(), cap, xa: x });
      const el = sec((r) => yieldMoment(r, Et(), Ec(), CFG.MOR)), pl = sec((r) => plasticMoment(r, CFG.MOR, CFG.COMP));
      const e = m.segAt(x), te = Math.min(1, Math.max(0, (x - e.h0) / e.L)), q = sim.segToWorld(e.s, lerp3(e.s.a, e.s.b, te));
      const who = sim.players.add(2, 'Climber', 0xe8a03a, [], false, [q.x, q.z]);
      // set down on the bark, not dropped onto it
      who.body.setTranslation({ x: q.x, y: q.y + barkOut(sim, e.s, q, [0, 1, 0], segRadius(e.s, te)) + CFG.P_HALF + CFG.P_RADIUS + 0.002, z: q.z }, true);
      const W = CFG.P_MASS * g(), d0 = m.dirOf(m.topPiece());
      let live = false, snapped = 0, fell = null;
      ctx.hooks.push((c) => {
        const J = c.allJoints();
        if (J.length) live = true;
        snapped = J.reduce((a, j) => a + j.snapped.length, 0);
        if (fell === null && who.body.translation().y < q.y - 1) fell = +c.t.toFixed(2);
      });
      await ctx.run(8);
      const d = m.dirOf(m.topPiece()), droop = d ? (Math.asin(Math.max(-1, Math.min(1, -d.y))) - Math.asin(Math.max(-1, Math.min(1, -d0.y)))) / DEG : 90;
      const J = ctx.allJoints(); let fibres = 0; for (const j of J) fibres = Math.max(fibres, j.j.count);
      return { W: +W.toFixed(0), Pel: +el.P.toFixed(0), Ppl: +pl.P.toFixed(0), ofEl: +(W / el.P).toFixed(2), ofPl: +(W / pl.P).toFixed(2),
        held: held(ctx, m.topPiece()), live, snapped, fibres, droop: +droop.toFixed(1), personFell: fell };
    },
    judge: (m) => m.ofEl <= 0.8 ? [
      is('holds the person (limb still joined, nothing snapped)', m.held && m.snapped === 0, `${m.snapped} snapped`),
      le('sags less than 10° more under them', m.droop, 10),
      is('the person is still up on the limb', m.personFell === null, m.personFell),
    ] : m.ofPl >= 1.25 ? [
      is('too thin for them: it breaks or folds (comes free, or hangs more than 30° down)', !m.held || m.droop > 30, m.droop),
    ] : [is(`between first yield and fully plastic (weight ${m.ofEl} x first yield): not judged`, true)],
    view: (p) => ({ target: [p.L * 0.6, p.L + 1.5, 0], dist: p.L * 1.6 + 2, yaw: 0, pitch: 0.15 }),
  },
  {
    id: 'FM-07', title: 'No lanyard: a person stands and walks on a level or gently sloping limb without sliding off', time: 14,
    params: {
      slope: P([-15, 15], [-35, 35], 0, '°'), D: P([0.2, 0.4], [0.08, 0.5], 0.25, 'm'),
      tilt: P([0, 40], [0, 65], 20, '°'), walk: P(list(0, 1), list(0, 1), 1, ''), aim: P([-5, 5], [-15, 15], 0, '°'),
    },
    // walking straight on, a body set down far round the side of a tapering limb ends up off its top: a walker
    // keeps to the top, so a walk starts at most 25° round
    fix(p, mode) { if (mode === 'must' && p.walk) p.tilt = Math.min(p.tilt, 25); return p; },
    async run(env, p) {
      const ctx = await env.ctx(), sim = ctx.sim, L = 3, m = ctx.limb(L, p.D, p.slope * DEG, 0.6);
      await ctx.run(1);
      // set down at 0.25 L, off to the side (+z) so that the body rests on the bark at `tilt` from straight up
      // (the bottom of the body's capsule on the round of the limb), the feet just touching
      const e = m.segAt(0.25 * L), te = Math.min(1, Math.max(0, (0.25 * L - e.h0) / e.L)), q = sim.segToWorld(e.s, lerp3(e.s.a, e.s.b, te));
      const r = barkOut(sim, e.s, q, [0, Math.cos(p.tilt * DEG), Math.sin(p.tilt * DEG)], segRadius(e.s, te)), R = r + CFG.P_RADIUS + 0.002, sd = R * Math.sin(p.tilt * DEG), up = R * Math.cos(p.tilt * DEG);
      const who = sim.players.add(2, 'Climber', 0xe8a03a, [], false, [q.x, q.z]);
      who.body.setTranslation({ x: q.x, y: q.y + up + CFG.P_HALF, z: q.z + sd }, true);
      who.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      // walk out along the limb (towards +x is yaw -90°) to 0.6 L, then stand; or stand all along
      const inp = { mx: 0, my: 0, yaw: -Math.PI / 2 + p.aim * DEG, pitch: -0.2, sy: 0, sp: 0, rt: 0, lt: 0, hi: 0, hd: 0, c: { ...who.input.c } };
      const t0 = { ...who.body.translation() }, stop = q.x + 0.35 * L * Math.cos(p.slope * DEG);
      let fell = null, walked = 0, maxSide = 0, x1 = null, s1 = null;
      const c2 = (s) => ctx.world.segs.has(s.id);
      ctx.actions.push((c) => {
        inp.my = p.walk && c.t > 2 && who.body.translation().x < stop ? 1 : 0;
        sim.players.setInput(2, { ...inp, c: { ...inp.c } });
      });
      ctx.hooks.push((c) => {
        const t = who.body.translation();
        if (fell === null && t.y < t0.y - 1.5) fell = +c.t.toFixed(2);
        if (fell === null) { walked = Math.max(walked, t.x - t0.x); maxSide = Math.max(maxSide, Math.abs(t.z)); }
        // where on the wood they stand (in the wood's own frame, so a limb that sways or sags does not count)
        if (c.t > 9.5 && x1 === null) { const b = sim.players.onBark(who); if (b) { s1 = c.world.segs.get(b.seg); x1 = sim.segToLocal(s1, new THREE.Vector3(t.x, t.y, t.z)); } }
      });
      await ctx.run(12);
      const t = who.body.translation(), x2 = s1 && c2(s1) ? sim.segToLocal(s1, new THREE.Vector3(t.x, t.y, t.z)) : null;
      return { fell, walked: +walked.toFixed(2), side0: +sd.toFixed(3), slid: +(maxSide - sd - Math.max(0, walked) * Math.abs(Math.tan(p.aim * DEG))).toFixed(3),
        creep: x1 && x2 ? +(Math.hypot(x2[0] - x1[0], x2[1] - x1[1], x2[2] - x1[2]) * 1000).toFixed(0) : null, held: held(ctx, m.topPiece()) };
    },
    judge: (m, p) => [
      is('still up on the limb', m.fell === null, m.fell),
      le('slid sideways off the top line by <= 0.15 m, past the walk\'s own drift (m)', m.slid, 0.15),
      le('standing still at the end: creeps <= 20 mm over the bark in the last 2.5 s', m.creep ?? NaN, 20),
      ...(p.walk ? [ge('walked out >= 0.7 m', m.walked, 0.7)] : []),
    ],
    view: () => ({ target: [1.5, 5, 0], dist: 6, yaw: 0, pitch: 0.2 }),
  },
  {
    id: 'FM-10', title: 'A notch steers a leaning trunk away from its lean', time: 40, interior: 48,
    params: {
      H: P([8, 20], [4, 30], FELL.H, 'm'), D: P([0.3, 0.7], [0.15, 1.2], FELL.D, 'm'), lean: P([0, 8], [0, 20], FELL.lean, '°'),
      delta: P(list(-30, -15, 0, 15, 30), [-90, 90], FELL.delta, '°'), alpha: P([45, 70], [20, 90], FELL.alpha, '°'),
      dn: P([0.2, 0.33], [0.1, 0.5], FELL.dn, '× D'), th: P([0.06, 0.12], [0, 0.3], FELL.th, '× D'),
      step: P([0, 0.03], [-0.05, 0.1], FELL.step, 'm'), hc: P([0.3, 1.0], [0.1, 1.5], FELL.hc, 'm'), ...WOOD,
    },
    fix(p, mode) { if (mode === 'must' && p.lean > 5 && Math.abs(p.delta) > 15) p.delta = Math.sign(p.delta) * 15; return p; },
    async run(env, p) { const m = await fell(env, p); delete m.ctx; return m; },
    judge: (m, p) => [
      // (D163: on the ground is enough. A hinge that holds the tree down to the ground is a good hinge, and the aim is
      // the Wood Model Plan's: within about 10° of where the notch points)
      is('lies on the ground (top < 1.5 m)', m.topY < 1.5), is('settled at the end', m.settled),
      le('|e| <= 10°', Math.abs(m.err), 10),
      ...(p.delta ? [ge('turned from the lean by >= |Δ| - 15° on the notch side', Math.sign(p.delta) * m.heading, Math.abs(p.delta) - 15)] : []),
      ge('hinge life >= 0.5 s', m.hingeLife ?? NaN, 0.5), ...(m.hingeReleased ? [ge('hinge-release angle >= 10°', m.releaseAngle ?? NaN, 10)] : []),
      le('butt <= 1.5 m towards the notch', m.buttAlong, 1.5), le('butt <= 0.5 m back over the stump', -m.buttAlong, 0.5),
      le('step cost p95 <= 4 ms', m.stepFall.p95, 4),
      is(`no lengthwise split before ${EARLY_RIP}° over (FM-19 relies on this)`, m.earlyRips === 0, m.earlyRips),
    ],
    view: (p) => ({ target: [p.H / 4, p.H / 4, 0], dist: p.H * 1.2, yaw: Math.PI, pitch: 0.4, arrows: true }),
  },
  {
    id: 'FM-11', title: 'No notch: the trunk goes with its lean', time: 40,
    params: { lean: P([4, 10], [2, 20], 6, '°'), th: P([0.06, 0.12], [0, 0.3], FELL.th, '× D'), ...WOOD },
    fixed: { ...FELL },
    async run(env, p) { const m = await fell(env, p, { noNotch: true }); delete m.ctx; return m; },
    // a tree down on the ground still held to the stump by a strip of hinge is down: the feller cuts it there (D163)
    judge: (m) => [le('lies on the ground (top < 1.5 m)', m.topY, 1.5), le('|heading - lean| <= 25°', Math.abs(m.err), 25)],
    view: (p) => ({ target: [p.H / 4, p.H / 4, 0], dist: p.H * 1.2, yaw: Math.PI, pitch: 0.4, arrows: true }),
  },
  {
    id: 'FM-12', title: 'Cutting into the lean pinches and the tree stands', time: 30,
    params: {
      lean: P([4, 10], [2, 20], 6, '°'), d: P([0.2, 0.5], [0.1, 0.8], 0.4, '× D'),
      COMP: WOOD.COMP, COMP_STRAIN: WOOD.COMP_STRAIN, KERF_CONTACT: C('KERF_CONTACT', [0.3, 0.7], [0.05, 1]),
    },
    // a real tree has a crown: its weight up high is most of what closes a kerf cut into the lean (D164)
    fixed: { H: FELL.H, D: FELL.D, hc: FELL.hc, crown: 600 },
    async run(env, p) {
      const ctx = await env.ctx(), m = ctx.stem(p.H, p.D, p.lean * DEG, 0, 0.4, p.crown), st = ctx.trackSettle();
      await ctx.run(2);
      const dL = perpTo([1, 0, 0], m.axis), R = m.R(p.hc), D = 2 * R;
      const back = ctx.progressive(m, p.hc, (o) => (dot(o, dL) * R > R - p.d * D ? [p.hc, p.hc] : null), (o) => -dot(o, dL));
      let pinchMax = 0, depthPinch = null, depthLive = null;
      const depth = () => (back.count ? R - (-back.list[back.count - 1].k) * R : 0);
      ctx.hooks.push((c) => {
        const s = m.segAt(p.hc).s, f = s.f, lay = layout(f.N, f.G), r = m.R(p.hc), Ek = CFG.KERF_CONTACT * Ec();
        let pinch = 0;
        for (let i = 0; i < f.n; i++) if (f.act[i]) pinch += Math.max(0, -Ek * kerfStrain(f, i, f.e0 + f.e1 * lay.X[i] * r + f.e2 * lay.Y[i] * r)) * lay.dA * r * r;
        // a deep cut is a fibre zone (D159): its kerf faces bear on each other as the wood above sags onto them
        for (const j of c.sim.structure.live.values()) {
          const Lj = layout(j.N, j.G);
          for (let i = 0; i < j.count; i++) if (j.st[i] === 1 && j.force[i] < 0) pinch -= j.force[i] * CFG.MOR * (j.str || 1) * Lj.dA * j.R * j.R;
        }
        pinchMax = Math.max(pinchMax, pinch);
        if (depthPinch === null && pinch > CFG.PINCH_STUCK) depthPinch = depth();
        if (depthLive === null && c.allJoints().length) depthLive = depth();
      });
      await ctx.run(90, () => back.done);
      await ctx.run(9.5);
      const z0 = ctx.liveSummary();
      await ctx.run(0.5);
      const top = m.top().p;
      return { pinchMax: +pinchMax.toFixed(1), depthPinch: depthPinch !== null ? +(depthPinch / D).toFixed(3) : null,
        depthLive: depthLive !== null ? +(depthLive / D).toFixed(3) : null, topY: +(top.y / p.H).toFixed(3), settled: st.settled, U: ctx.worstU().U, zones: ctx.liveSummary(), z0 };
    },
    // D159: a cut this deep is a fibre zone, so "no split" and the stiff kerf's own closed flag no longer apply:
    // what matters is that the bar is pinched and the tree stays standing
    judge: (m) => [
      le('pinch > PINCH_STUCK before the cut reaches 0.5 D (depth / D)', m.depthPinch ?? NaN, 0.5),
      ge('the tree still stands (top height / H)', m.topY, 0.9), is('settles', m.settled),
    ],
    view: (p) => ({ target: [0, 1, 0], dist: 3, yaw: -Math.PI / 2, pitch: 0.2 }),
  },
  {
    id: 'FM-13', title: 'A thicker hinge holds longer (monotonic)', time: 160, grid: true,
    params: { FIBRE_STRETCH: C('FIBRE_STRETCH', list(0.015, 0.0275, 0.04), [0.002, 0.08], 1, 'm'), FIBRE_PITCH: C('FIBRE_PITCH', list(0.02, 0.03, 0.04), [0.008, 0.1], 1, 'm') },
    fixed: { ...FELL },
    steps: { rows: [1, 2, 3, 4] },          // the viewer can show one hinge at a time
    async run(env, p) {
      if (p.rows !== undefined) { const m = await fell(env, p, { rows: p.rows }); return { one: true, rows: p.rows, angle: m.releaseAngle, life: m.hingeLife }; }
      const out = [];
      for (const rows of [1, 2, 3, 4]) { const m = await fell(env, p, { rows }); out.push({ rows, angle: m.releaseAngle, life: m.hingeLife }); }
      let dec = true; for (let i = 1; i < out.length; i++) if (!(out[i].angle < out[i - 1].angle)) dec = false;
      return { byRows: out, decreasing: dec, oneRow: out[0].angle };
    },
    judge: (m) => (m.one ? (m.rows === 1 ? [ge('1-row hinge folds to at least 20°', m.angle ?? NaN, 20)] : [])
      : [is('hinge-release angle decreases as the hinge thickens', m.decreasing), ge('1-row hinge folds to at least 20°', m.oneRow ?? NaN, 20)]),
    view: () => ({ target: [0, 3, 0], dist: 14, yaw: -Math.PI / 2, pitch: 0.35 }),
  },
  {
    id: 'FM-14', title: 'Top cut only: the limb hangs on a strap', time: 15,
    params: { L: P([2, 5], [0.5, 10], 3, 'm'), D: P([0.08, 0.25], [0.03, 0.5], 0.12, 'm'), angle: P([0, 30], [-20, 60], 10, '°'), t: P([0.1, 0.3], [0, 0.6], 0.2, '× D'),
      MOR: C('MOR', [20, 50], [2, 80], 1e6, 'MPa'), FIBRE_STRETCH: C('FIBRE_STRETCH', [0.01, 0.04], [0.002, 0.08], 1, 'm'), FIBRE_PITCH: C('FIBRE_PITCH', [0.02, 0.04], [0.008, 0.1], 1, 'm') },
    async run(env, p) {
      const ctx = await env.ctx(), m = ctx.limb(p.L, p.D, p.angle * DEG), x = Math.min(0.4, p.L / 3), R = m.R(x);
      const up = perpTo([0, 1, 0], m.axis), e0 = elev({ y: m.axis[1] });
      await ctx.run(1);
      const sawn = m.cut((o) => (dot(o, up) * R > -R + p.t * 2 * R ? [x, x] : null));
      let liveT = null, reachT = null, freeT = null, droop = 0;
      ctx.hooks.push((c) => {
        const piece = m.topPiece(), h = held(c, piece);
        if (liveT === null && c.allJoints().length) liveT = c.t;
        if (!c.world.pieces.get(piece).fixed && !h && freeT === null) freeT = c.t;
        if (h) { const d = m.dirOf(piece); if (d) { droop = Math.max(droop, e0 - elev(d)); if (reachT === null && e0 - elev(d) >= 45 + p.angle) reachT = c.t; } }
      });
      await ctx.run(15, (c) => freeT !== null && c.t > freeT + 1);
      const torn = ctx.allJoints().reduce((s, J) => s + J.snapped.length, 0);
      return { wentLive: liveT !== null, liveAfterCut: liveT !== null ? +(liveT - 1).toFixed(3) : null, peakDroop: +droop.toFixed(1),
        reachT, heldAfterReach: reachT !== null ? +((freeT ?? ctx.t) - reachT).toFixed(3) : null, free: freeT !== null, freeT, torn, sawn };
    },
    judge: (m, p) => [is('limb goes live', m.wentLive), ge(`droops >= 45° + angle (${45 + p.angle}°) while held`, m.peakDroop, 45 + p.angle), ge('strap holds >= 1 s after that droop', m.heldAfterReach ?? NaN, 1)],
    view: (p) => ({ target: [p.L / 3, p.L + 1, 0], dist: p.L * 1.6 + 1, yaw: 0, pitch: 0.1 }),
  },
  {
    id: 'FM-15', title: 'Undercut then top cut: a clean part', time: 10,
    params: { L: P([2, 5], [0.5, 10], 3, 'm'), D: P([0.08, 0.25], [0.03, 0.5], 0.12, 'm'), angle: P([0, 30], [-20, 60], 10, '°'), u: P([0.2, 0.35], [0.05, 0.7], 0.25, '× D'),
      MOR: C('MOR', [20, 50], [2, 80], 1e6, 'MPa'), FIBRE_STRETCH: C('FIBRE_STRETCH', [0.01, 0.04], [0.002, 0.08], 1, 'm'), FIBRE_PITCH: C('FIBRE_PITCH', [0.02, 0.04], [0.008, 0.1], 1, 'm') },
    async run(env, p) {
      const ctx = await env.ctx(), m = ctx.limb(p.L, p.D, p.angle * DEG), x = Math.min(0.4, p.L / 3), R = m.R(x), up = perpTo([0, 1, 0], m.axis);
      await ctx.run(1);
      const cutSeg = m.segAt(x).s, n = cutSeg.f.n;
      let sawn = m.cut((o) => (dot(o, up) * R < -R + p.u * 2 * R ? [x, x] : null));
      await ctx.run(0.5);
      const xt = x + 0.05, top = ctx.progressive(m, xt, (o) => (dot(o, up) * R >= -R + p.u * 2 * R ? [xt, xt] : null), (o) => -dot(o, up));
      let freeT = null;
      ctx.hooks.push((c) => { const piece = m.topPiece(); if (freeT === null && !c.world.pieces.get(piece).fixed && !held(c, piece)) freeT = c.t; });
      await ctx.run(60, () => top.done && (freeT !== null || ctx.t > top.end * CFG.TICK + 0.6));
      await ctx.run(10, (c) => freeT !== null && c.t > freeT + 1);
      sawn += top.count;
      const js = ctx.allJoints(), torn = js.reduce((s, J) => s + J.snapped.length, 0);
      const other = js.filter((J) => J.parentSeg !== cutSeg.id && J.rootSeg !== cutSeg.id).reduce((s, J) => s + J.snapped.length, 0);
      return { free: freeT !== null, heldAfterTopCut: freeT !== null ? +(freeT - top.end * CFG.TICK).toFixed(3) : null, torn, tornFrac: torn / n, sawn, otherSnapped: other, wentLive: js.length > 0 };
    },
    judge: (m) => [le('comes free within 0.5 s of the top cut', m.heldAfterTopCut ?? NaN, 0.5), le('torn fibres <= 10% of the bundle', m.tornFrac, 0.1), is('no fibre snaps on another segment', m.otherSnapped === 0, m.otherSnapped)],
    view: (p) => ({ target: [0.4, p.L + 1.5, 0], dist: 2, yaw: 0.5, pitch: 0.1 }),
  },
  {
    id: 'FM-16', title: 'Straight through: free, no launch', time: 20,
    params: { H: P([4, 20], [2, 35], 11, 'm'), D: P([0.2, 0.8], [0.05, 1.5], 0.5, 'm'), lean: P([0, 10], [0, 30], 5, '°') },
    fix(p) { p.D = Math.min(Math.max(p.D, p.H / 200), p.H / 5); return p; },
    async run(env, p) {
      const ctx = await env.ctx(), m = ctx.stem(p.H, p.D, p.lean * DEG, 0), st = ctx.trackSettle();
      await ctx.run(1);
      const hc = 0.5;
      m.cut(() => [hc, hc]);
      // The owner's call (FM-16 card): a stem balanced on its stump gets a small push. Half a second after the
      // cut, a level push at the top, the way it leans (+x), ramping up by 2 % of the stem's weight per
      // second, and let go once it tilts 10° past its lean: the least push that tips it (a rocking stem that
      // swings back is pushed again).
      const t0 = ctx.t + 0.5, Wt = m.segs().reduce((a, e) => a + segMass(e.s), 0) * CFG.GRAVITY;
      let pushing = true, pushPeak = 0;
      ctx.hooks.push((c) => {
        if (!pushing || c.t < t0) return;
        const tp = m.top();
        const d = m.dirOf(m.topPiece()), tilt = d ? Math.acos(Math.max(-1, Math.min(1, d.y / Math.hypot(d.x, d.y, d.z)))) / DEG : 0;
        if (tilt > p.lean + 10 || tp.p.y < 1.5) { pushing = false; return; }
        const F = 0.02 * Wt * (c.t - t0); pushPeak = F;
        c.sim.applyForce(tp.seg.id, tp.p, { x: F, y: 0, z: 0 });
      });
      await ctx.run(20, () => m.top().p.y < 1.5 && st.settled);
      const piece = m.topPiece(), d = m.dirOf(piece), heading = d ? Math.atan2(d.z, d.x) / DEG : null, butt = m.butt(piece);
      const stump = m.axis.map((a) => a * hc);
      return { splits: ctx.splits.length, clean: ctx.splits.length > 0 && !ctx.splits[0].live, topY: +m.top().p.y.toFixed(3), heading,
        slide: butt ? +Math.hypot(butt.x - stump[0], butt.z - stump[2]).toFixed(3) : null, pushPeak: +pushPeak.toFixed(1), pushOfWeight: +(pushPeak / Wt).toFixed(4) };
    },
    judge: (m, p) => [
      is('one clean split', m.splits === 1 && m.clean, m.splits), le('falls (top < 1.5 m)', m.topY, 1.5),
      ...(p.lean >= 3 ? [le('falls within 30° of the lean', Math.abs(wrap(m.heading ?? 180)), 30)] : []),
      le('butt slides <= 2 m', m.slide ?? NaN, 2),
    ],
    view: (p) => ({ target: [0, p.H / 3, 0], dist: p.H * 1.4, yaw: -Math.PI / 2, pitch: 0.35 }),
  },
  {
    // The owner's (2026-11-23): a dead-straight stem cut dead level has nothing to tip it over.
    id: 'FM-17', title: 'Straight stem, level cut: it stands', time: 20,
    params: { H: P([4, 20], [2, 35], 11, 'm'), D: P([0.2, 0.8], [0.05, 1.5], 0.5, 'm') },
    fix(p) { p.D = Math.min(Math.max(p.D, p.H / 200), p.H / 5); return p; },
    async run(env, p) {
      const ctx = await env.ctx(), m = ctx.stem(p.H, p.D, 0, 0);
      await ctx.run(1);
      const hc = 0.5, top0 = m.top().p.clone();
      m.cut(() => [hc, hc]);
      await ctx.run(20);
      const t = m.top().p;
      return { splits: ctx.splits.length, clean: ctx.splits.length > 0 && !ctx.splits[0].live, topY: +t.y.toFixed(3), H: p.H,
        drift: +Math.hypot(t.x - top0.x, t.z - top0.z).toFixed(4) };
    },
    judge: (m) => [is('one clean split', m.splits === 1 && m.clean, m.splits), ge('still standing (top >= 0.95 H)', m.topY / m.H, 0.95), le('top drifts < 0.1 m', m.drift, 0.1)],
    view: (p) => ({ target: [0, p.H / 3, 0], dist: p.H * 1.4, yaw: -Math.PI / 2, pitch: 0.35 }),
  },
  {
    // The owner's (2026-11-23): a notch alone, deepened step by step, takes away wood on one side, so the
    // wood above should sit off-centre on what is left and lean the notch's way before anything lets go.
    // Four notch directions, each in its own world.
    id: 'FM-18', title: 'Straight stem, notch only: it leans into the notch', time: 40,
    params: {
      H: P([4, 20], [2, 35], 11, 'm'), D: P([0.2, 0.8], [0.05, 1.5], 0.5, 'm'), alpha: P([45, 70], [30, 90], 55, '°'),
      psi: P(list(0, 90, 180, 270), [0, 360], 0, '°'),       // the way the notch faces
    },
    fix(p) { p.D = Math.min(Math.max(p.D, p.H / 200), p.H / 5); return p; },
    async run(env, p) {
      const psi = p.psi, ctx = await env.ctx(), m = ctx.stem(p.H, p.D, 0, 0);
      await ctx.run(1);
      const hc = 0.5, R = m.R(hc), tanA = Math.tan(p.alpha * DEG), dN = perpTo([Math.cos(psi * DEG), 0, Math.sin(psi * DEG)], m.axis);
      const top0 = m.top().p.clone(), lean = () => { const t = m.top().p; return [t.x - top0.x, t.z - top0.z]; };
      let rel = null, before = null, depth = 0;
      for (let dn = 0.05; dn <= 0.9 + 1e-9 && rel === null; dn += 0.05) {
        const qA = R - dn * 2 * R;
        m.cut((ov) => { const q = dot(ov, dN) * R; return q > qA ? [hc, hc + (q - qA) * tanA] : null; });
        await ctx.run(1);
        if (ctx.splits.length) { rel = { dn: +dn.toFixed(2), lean: lean() }; break; }
        before = lean(); depth = dn;
      }
      await ctx.run(rel ? 10 : 0);
      const d = m.dirOf(m.topPiece()), fell = d ? Math.atan2(d.z, d.x) / DEG : null;
      const head = (v) => (v && Math.hypot(v[0], v[1]) > 1e-6 ? Math.atan2(v[1], v[0]) / DEG : null);
      return { psi, depthBefore: +depth.toFixed(2), leanBefore: before ? +Math.hypot(before[0], before[1]).toFixed(5) : 0,
        headingBefore: head(before), releaseDepth: rel ? rel.dn : null, fellHeading: rel && d && d.y < 0.7 ? +fell.toFixed(1) : null };
    },
    judge: (m) => [
      ge('leans before release (> 1 mm)', m.leanBefore, 0.001),
      le('leans toward the notch (within 30°)', Math.abs(wrap((m.headingBefore ?? m.psi + 180) - m.psi)), 30),
    ],
    view: (p) => ({ target: [0, p.H / 3, 0], dist: p.H * 1.4, yaw: -Math.PI / 2, pitch: 0.35 }),
  },
  {
    // The owner's (2026-11-23): a hard-leaning trunk with a shallow notch, back-cut straight in from behind,
    // splits up the stem ahead of the saw (a barber chair). Nothing in the engine knows about barber chairs:
    // a lengthwise split happens wherever severed fibres leave more shear along the grain than the wood can
    // carry (DECISIONS D50). That an ordinary fell does not split is FM-10's job.
    id: 'FM-19', title: 'Barber chair: a hard lean back-cut without a proper notch splits up the stem', time: 30, dependsOn: ['FM-10'],
    params: {
      lean: P([15, 25], [8, 35], 20, '°'), dn: P([0.05, 0.12], [0, 0.2], 0.1, '× D'),
      H: P([12, 20], [6, 30], 15, 'm'), D: P([0.4, 0.7], [0.2, 1.2], 0.5, 'm'),
    },
    async run(env, p) {
      const q = { ...FELL, ...p, step: 0 }, ctx = await env.ctx(), m = ctx.stem(q.H, q.D, q.lean * DEG, 0);
      await ctx.run(2);
      const { back } = await fellCuts(ctx, m, q, 0, p.dn > 0 ? {} : { noNotch: true });
      let backAtRip = null, tauMax = 0, zAt = null;
      ctx.hooks.push((c) => {
        if (backAtRip === null && c.rips.length) backAtRip = back.count;
        for (const z of c.liveSummary()) { tauMax = Math.max(tauMax, z.tau); if (zAt === null) zAt = back.count; }
      });
      await ctx.run(90, () => back.done || (ctx.rips.length && ctx.t > ctx.rips[0].tick * CFG.TICK + 5));
      await ctx.run(5);
      const rise = ctx.rips.length ? Math.max(...ctx.rips.map((r) => r.hi)) - q.hc : 0;
      return { rips: ctx.rips.length, rise: +rise.toFixed(2), backDone: !!back.done, backAtRip, backN: back.list.length, zoneAtBack: zAt, tauMax };
    },
    judge: (m) => [
      ge('the stem splits lengthwise >= 1 m above the cut (m)', m.rise, 1),
      is('it splits before the back cut is finished', !m.backDone || m.backAtRip !== null),
    ],
    view: (p) => ({ target: [0.5, 2, 0], dist: 8, yaw: 0, pitch: 0.2 }),      // side on to the lean
  },
  {
    id: 'FM-20', title: 'Results do not depend on the discretisation', time: 500,
    params: {},
    steps: { SEG_LEN: [0.5, 0.3, 0.8], FIBRE_PITCH: [0.03, 0.02, 0.04], scene: ['fell', 'limb'] },   // one of the 18 runs
    async run(env, p = {}) {
      if (p.SEG_LEN !== undefined) {
        Object.assign(CFG, { SEG_LEN: p.SEG_LEN, FIBRE_PITCH: p.FIBRE_PITCH ?? CFG.FIBRE_PITCH });
        if (p.scene === 'limb') { const o = await overload(env, LIMB0); await o.ctx.run(20, () => o.Plive !== null); return { one: true, Plive: o.Plive }; }
        const f = await fell(env, FELL); return { one: true, heading: f.heading, releaseAngle: f.releaseAngle };
      }
      const fells = [], lives = [];
      for (const SEG_LEN of [0.3, 0.5, 0.8]) for (const FIBRE_PITCH of [0.02, 0.03, 0.04]) {
        Object.assign(CFG, { SEG_LEN, FIBRE_PITCH });
        const f = await fell(env, FELL); fells.push({ SEG_LEN, FIBRE_PITCH, heading: f.heading, releaseAngle: f.releaseAngle });
        const o = await overload(env, LIMB0); await o.ctx.run(20, () => o.Plive !== null); lives.push(o.Plive);
      }
      Object.assign(CFG, { SEG_LEN: TEST_DEFAULTS.SEG_LEN, FIBRE_PITCH: TEST_DEFAULTS.FIBRE_PITCH });
      const spread = (a) => Math.max(...a) - Math.min(...a), med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
      const hs = fells.map((f) => f.heading), ra = fells.map((f) => f.releaseAngle);
      const angSpread = Math.max(...hs.map((h) => Math.max(...hs.map((k) => Math.abs(wrap(h - k))))));
      return { runs: fells, Plive: lives, headingSpread: +angSpread.toFixed(2),
        releaseSpreadFrac: ra.every(Number.isFinite) ? spread(ra) / med(ra) : null, PliveSpreadFrac: lives.every(Number.isFinite) ? spread(lives) / med(lives) : null };
    },
    judge: (m) => (m.one ? [] : [le('heading spread <= 10°', m.headingSpread, 10), le('hinge-release angle spread <= 50% of median', m.releaseSpreadFrac ?? NaN, 0.5), le('P_live spread <= 20% of median', m.PliveSpreadFrac ?? NaN, 0.2)]),
    view: () => ({ target: [0, 3, 0], dist: 14, yaw: -Math.PI / 2, pitch: 0.35 }),
  },
  {
    id: 'FM-21', title: 'Same input, same result', time: 140,
    params: {},
    steps: { scene: ['fell', 'tree'] },     // the viewer shows one of the two scenes, once
    async run(env, p = {}) {
      if (p.scene) { if (p.scene === 'tree') await standUp(env, 30); else await fell(env, FELL); return { one: true, scene: p.scene }; }
      const digest = (ctx) => {
        const bodies = {};
        for (const [id, b] of ctx.sim.bodies) { const t = b.translation(), q = b.rotation(); bodies[id] = [t.x, t.y, t.z, q.x, q.y, q.z, q.w]; }
        return { hash: ctx.evHash, count: ctx.evCount, ticks: ctx.tick, bodies };
      };
      const runs = { fell: [], tree: [] };
      for (let k = 0; k < 2; k++) { const f = await fell(env, FELL); runs.fell.push(digest(f.ctx)); const t = await standUp(env, 30); runs.tree.push(digest(t.ctx)); }
      const cmp = ([a, b]) => {
        const ids = new Set([...Object.keys(a.bodies), ...Object.keys(b.bodies)]);
        let worst = 0, missing = 0;
        for (const id of ids) { const x = a.bodies[id], y = b.bodies[id]; if (!x || !y) { missing++; continue; } for (let i = 0; i < 7; i++) worst = Math.max(worst, Math.abs(x[i] - y[i])); }
        return { sameEvents: a.hash === b.hash && a.count === b.count && a.ticks === b.ticks, worst, missing, events: a.count };
      };
      return { fell: cmp(runs.fell), tree: cmp(runs.tree), note: 'each run in a fresh World and Rapier world, one after the other in the same worker' };
    },
    judge: (m) => (m.one ? [] : [
      is('FM-10: identical event log', m.fell.sameEvents), le('FM-10: final transforms equal (1e-6)', m.fell.missing ? Infinity : m.fell.worst, 1e-6),
      is('FM-40: identical event log', m.tree.sameEvents), le('FM-40: final transforms equal (1e-6)', m.tree.missing ? Infinity : m.tree.worst, 1e-6),
    ]),
    view: () => ({ target: [0, 3, 0], dist: 14, yaw: -Math.PI / 2, pitch: 0.35 }),
  },
  {
    id: 'FM-22', title: 'Step cost stays in budget', time: 60, alone: true,
    params: {},
    async run(env) {
      const ctx = await env.ctx();
      ctx.sim.grow();
      await ctx.run(10);
      const idle = ctx.stepStats(), w = ctx.world, ids = ctx.treeSegs;
      const nTrunk = Math.max(1, Math.round(CFG.TREE_HEIGHT / Math.max(0.1, CFG.SEG_LEN))), s0 = w.segs.get(ids[0]), top = w.segs.get(ids[nTrunk - 1]);
      const m = new Member(ctx, s0.a, segAxis(s0), segLen(s0), s0.r0, s0.r1);
      const az = Math.atan2(top.b[2], top.b[0]) / DEG;
      const { back } = await fellCuts(ctx, m, { ...FELL, hc: Math.min(FELL.hc, segLen(s0) * 0.5) }, az);
      await ctx.run(90, () => back.done);
      const from = ctx.stepMs.length;
      await ctx.run(20);
      return { idle, falling: ctx.stepStats(from), segs: w.segs.size, fibres: ctx.fibreCount(), fell: ctx.splits.length > 0 };
    },
    judge: (m) => [le('idle step p95 <= 1 ms', m.idle.p95, 1), le('falling step p95 <= 4 ms', m.falling.p95, 4)],
    view: () => ({ target: [0, 5, 0], dist: 18, yaw: -0.8, pitch: 0.3 }),
  },
  {
    // The owner's (2026-11-23): a felled trunk was seen passing through its stump. Wood that has parted must
    // collide with the wood it parted from as soon as they are no longer inside each other.
    id: 'FM-23', title: 'A felled trunk does not pass through its stump', time: 40,
    params: {
      lean: P([0, 8], [0, 20], FELL.lean, '°'), D: P([0.3, 0.7], [0.15, 1.2], FELL.D, 'm'), hc: P([0.3, 1.0], [0.1, 1.5], FELL.hc, 'm'),
      dn: P([0.2, 0.33], [0.1, 0.5], FELL.dn, '× D'),
    },
    async run(env, p) {
      const inner = env.ctx, box = {};
      const env2 = { ...env, async ctx() { const c = await inner.call(env); box.ph = c.trackPhasing(); return c; } };
      const m = await fell(env2, { ...FELL, ...p });
      if (!m.free) return { skip: 'the trunk did not come free, so there is nothing to judge (FM-10 is about that)' };
      return { free: m.free, atFree: +(box.ph.atFree ?? 0).toFixed(4), worstFree: +box.ph.worstFree.toFixed(4), worst: +box.ph.worst.toFixed(4), worstAt: +box.ph.at.toFixed(2), whileHeld: box.ph.live };
    },
    judge: (m) => [
      // where they were joined the colliders overlap a little (they know nothing of the notch); phasing is
      // sinking further in than that
      le('once free, it never sinks more than 2 cm deeper into the stump than it was when it came free (m)', m.worstFree - m.atFree, 0.02),
    ],
    view: (p) => ({ target: [0.5, 0.8, 0], dist: 4, yaw: 0, pitch: 0.3 }),
  },
  {
    // The owner's (2026-11-30, the fibre zones design note): sawing about 90 % through a trunk left the top
    // floating on an open kerf, held on a few fibres. The top must sag onto what is left until the kerf
    // closes, then pinch or commit to falling, from the fibres alone.
    id: 'FM-24', title: 'A deep cut sags shut instead of floating', time: 30,
    params: {
      H: P([8, 16], [4, 30], FELL.H, 'm'), D: P([0.3, 0.7], [0.15, 1.2], 0.5, 'm'), lean: P([0, 9], [0, 15], 0, '°'),
      side: P([0, 360], [0, 360], 180, '°'), d: P([0.85, 0.92], [0.7, 0.97], 0.9, '× D'),
    },
    async run(env, p) {
      const ctx = await env.ctx(), m = ctx.stem(p.H, p.D, p.lean * DEG, 0);
      await ctx.run(2);
      // a level cut from `side` round from the way the stem leans (+x): 0 = from the lean side (the strip left is
      // behind, and the stem sits back onto the kerf), 180 = from behind (the strip is a hinge it falls over)
      const dB = perpTo([Math.cos(p.side * DEG), 0, Math.sin(p.side * DEG)], m.axis), hc = FELL.hc, R = m.R(hc), D = 2 * R, top0 = m.top().p.clone();
      const back = ctx.progressive(m, hc, (o) => (dot(o, dB) * R > R - p.d * D ? [hc, hc] : null), (o) => -dot(o, dB));
      await ctx.run(90, () => back.done);
      const tCut = ctx.t;
      let closedAt = null;
      // physically shut: a live zone's kerf faces bearing, or a stiff kerf the stem has rotated shut (act 2)
      const closed = () => { const J = ctx.allJoints()[0]; return (J && J.closed) || m.segAt(hc).s.f.act.some((x) => x === 2); };
      ctx.hooks.push((c) => { if (closedAt === null && closed()) closedAt = c.t - tCut; });
      await ctx.run(12, () => closedAt !== null && ctx.t > tCut + closedAt + 2);
      const t = m.top().p, fell = t.y < 0.5 * p.H, J = ctx.allJoints()[0];
      return { closedAt: closedAt !== null ? +Math.max(0, closedAt).toFixed(2) : null, fell, sag: +(top0.y - t.y).toFixed(4),
        drift: +Math.hypot(t.x - top0.x, t.z - top0.z).toFixed(4), zone: !!J, zoneAt: J ? +((J.start - back.start) * CFG.TICK).toFixed(2) : null,
        zoneH: J ? +ctx.world.segs.get(J.parentSeg)?.b[1].toFixed(2) : null, angle: J ? +(J.j.angle / DEG).toFixed(1) : null, cutDone: +(tCut - back.start * CFG.TICK).toFixed(2),
        contact: J ? J.contact.size : 0, snapped: J ? J.snapped.length : 0, towardKerf: +((t.x - top0.x) * dB[0] + (t.z - top0.z) * dB[2]).toFixed(3) };
    },
    judge: (m) => [
      le('the kerf closes (or the top commits to falling) within 10 s of the cut (s)', m.fell ? 0 : m.closedAt ?? NaN, 10),
    ],
    view: () => ({ target: [0, 0.6, 0], dist: 2.5, yaw: -Math.PI / 2, pitch: 0.2 }),
  },
  {
    // The owner's (2026-11-28): show the grapple loader working the way a player uses it. A player walks up to
    // the loader, looks at it and presses {interact}; drives up to a round lying on the ground, by stick and
    // throttle only, until the prompt says it is between the jaws; presses {interact} (grab and lift); drives to
    // the log truck, turns to face its side and drives in until stopped; presses {interact} again (let go and
    // lower). Every control goes through the player's input, as a client's would.
    id: 'FM-50', title: 'Grapple loader: drive up, grab a round, put it in the truck', time: 90,
    params: { R: P([0.3, 0.55], [0.12, 0.6], 0.45, 'm'), L: P([0.8, 1.6], [0.5, 2.4], 1.2, 'm'), turn: P([0, 40], [0, 90], 25, '°') },
    run: (env, p) => loaderRun(env, p, (ctx, p) => {
      // the round: on the ground 6.5 m ahead, a little to the right, turned `turn` from square
      const a = p.turn * DEG, ax = [Math.sin(a), 0, Math.cos(a)], c = [6.5, p.R + 0.01, 0.8], w = ctx.world;
      const [seg] = ctx.plant([{ parent: -1, a: [c[0] - ax[0] * p.L / 2, c[1], c[2] - ax[2] * p.L / 2], b: [c[0] + ax[0] * p.L / 2, c[1], c[2] + ax[2] * p.L / 2], r0: p.R, r1: p.R * 0.97 }]);
      ctx.sim.emit({ t: 'split', seg, at: 0, newPiece: w.newId() });
      return seg;
    }, /grab and lift/),
    judge: (m) => [
      is('got on the loader with {interact}', m.mounted !== null, m.mounted),
      is('the prompt offered the round, and {interact} took it', m.grabbed !== null, m.why || m.prompt),
      ge('lifted it overhead (centre of mass, m)', m.topY, 2.0),
      is('let go over the truck, it was hauled away', m.hauled !== null, m.why || m.truckKg),
      is('the driver got the Logged! sticker for the grab', m.stickers === 'grablog', m.stickers),
    ],
    view: () => ({ target: [5, 1, 4], dist: 16, yaw: -0.6, pitch: 0.45 }),
  },
  {
    // The owner's (2026-11-28): the loader grabs a stump short enough and rips it out, roots and all, leaving a dirt
    // patch, and it goes on the truck like any wood.
    id: 'FM-51', title: 'Grapple loader: rip out a stump and put it in the truck', time: 90,
    params: { R: P([0.25, 0.55], [0.12, 0.6], 0.45, 'm'), H: P([0.3, 1.2], [0.1, 2.0], 0.6, 'm') },
    run: (env, p) => loaderRun(env, p, (ctx, p) => {
      // a stump (rooted, as a felled tree's is) 6.5 m ahead and a little to the right
      const [seg] = ctx.plant([{ parent: -1, a: [6.5, 0, 0.8], b: [6.5, p.H, 0.8], r0: p.R * 1.05, r1: p.R }]);
      return seg;
    }, /rip out the stump/),
    judge: (m) => [
      is('got on the loader with {interact}', m.mounted !== null, m.mounted),
      is('the prompt offered the stump, and {interact} ripped it out', m.grabbed !== null, m.why || m.prompt),
      ge('lifted it overhead (centre of mass, m)', m.topY, 1.6),
      is('let go over the truck, it was hauled away', m.hauled !== null, m.why || m.truckKg),
      is('a dirt patch where it stood', m.dirt === 1, m.dirt),
      is('the driver got the Stump puller sticker (not Logged!)', m.stickers === 'stump', m.stickers),
    ],
    view: () => ({ target: [5, 1, 4], dist: 16, yaw: -0.6, pitch: 0.45 }),
  },
  {
    id: 'FM-52', title: 'Grapple loader: pick up the chipper and put it in the truck, unharmed', time: 90,
    params: { YAW: P([0, 90], [0, 180], 90, '°') },
    run: (env, p) => loaderRun(env, p, (ctx) => {
      // a chipper (alone: no bin) 6.5 m ahead and a little to the right, turned YAW from lying along the loader
      const sim = ctx.sim, a = p.YAW * Math.PI / 180, pose = sim.chipper.pose({ x: 6.8, z: 0.8, yaw: a });
      sim.emit({ t: 'chipper', p: pose.p, q: pose.q });
      const u = () => sim.chipper.units[0];
      return {
        at: () => { const t = u().body.translation(); return { x: t.x - 1, z: t.z }; },
        body: () => u().body, kg: () => u().body.mass(),
        done: () => {
          const t = u().body ? u().body.translation() : null, T = sim.world.loader.truck;
          const l = t && worldToFrame(T.p, T.q, [t.x, t.y, t.z]);
          return { wrecked: !!sim.world.chipper.units[0].wreck, inBed: !!l && l[1] > TRUCK.FLOOR.c[1] && Math.abs(l[2]) < TRUCK.HW + 0.3 && l[0] < 1 && l[0] > -4.5 };
        },
      };
    }, /pick up the chipper/),
    judge: (m) => [
      is('got on the loader with {interact}', m.mounted !== null, m.mounted),
      is('the prompt offered the chipper, and {interact} took it', m.grabbed !== null, m.why || m.prompt),
      ge('lifted it overhead (centre of mass, m)', m.topY, 1.6),
      is('let go over the truck, it landed in the bed', m.inBed === true, m.why || m.inBed),
      is('not wrecked', m.wrecked === false, m.wrecked),
    ],
    view: () => ({ target: [5, 1, 4], dist: 16, yaw: -0.6, pitch: 0.45 }),
  },
  {
    id: 'FM-53', title: 'Grapple loader: pick up a player and put them in the truck, unhurt', time: 90,
    params: { Z: P([0, 1.2], [-0.5, 1.2], 0.8, 'm') },
    run: (env, p) => loaderRun(env, p, (ctx) => {
      // a second player standing 6.5 m ahead, Z to the right, doing nothing
      const sim = ctx.sim;
      sim.players.add(2, 'Passenger', 0xe8a03a, [], false, [7.2, p.Z]);
      const q = () => sim.players.list.get(2);
      return {
        at: () => { const t = q().body.translation(); return { x: t.x - 1, z: t.z }; },
        body: () => q().body, kg: () => q().body.mass(),
        done: () => ({ inj: q().inj, mode: q().mode, y: +q().body.translation().y.toFixed(2) }),
      };
    }, /pick up Passenger/),
    judge: (m) => [
      is('got on the loader with {interact}', m.mounted !== null, m.mounted),
      is('the prompt offered the player, and {interact} took them', m.grabbed !== null, m.why || m.prompt),
      ge('lifted them overhead (centre of mass, m)', m.topY, 1.6),
      is('put down, back on their own feet', m.mode === 0, m.why || m.mode),
      is('unhurt (no injury from the ride or the fall)', m.inj === 0, m.inj),
      is('the driver got the Gotcha! sticker', m.stickers === 'grabman', m.stickers),
    ],
    view: () => ({ target: [5, 1, 4], dist: 16, yaw: -0.6, pitch: 0.45 }),
  },
  {
    id: 'FM-54', title: 'Grapple loader: tear a length out of a utility pole and put it in the truck', time: 90,
    params: { Z: P([0, 1.0], [-0.5, 1.2], 0.8, 'm') },
    run: (env, p) => loaderRun(env, p, (ctx) => {
      // a dormant utility pole (no lines) 7 m ahead, Z to the right
      const sim = ctx.sim, w = sim.world, x = 7, z = p.Z;
      sim.emit({ t: 'stands', ...sim.standList([], [[x, z]]) });
      const ld = sim.loader;
      return {
        at: () => ({ x: x - 1, z }), body: () => ld.hold ? ld.hold.body : null, kg: () => ld.hold ? Math.round(ld.hold.kg) : 0,
        done: () => {
          let stub = -Infinity, upper = 0;
          for (const g of w.segs.values()) {
            if (!g.pl) continue;
            if (w.pieces.get(g.piece).fixed) stub = Math.max(stub, g.b[1]); else upper++;
          }
          return { hauledN: w.loader.n, stubH: +stub.toFixed(2), upperSegs: upper };
        },
      };
    }, /tear out a length of the pole/),
    judge: (m) => [
      is('got on the loader with {interact}', m.mounted !== null, m.mounted),
      is('the prompt offered the pole, and {interact} tore a length out', m.grabbed !== null, m.why || m.prompt),
      ge('lifted it overhead (centre of mass, m)', m.topY, 1.6),
      is('let go over the truck, it was hauled away', m.hauledN === 1, m.why || m.hauledN),
      is('a grounded stub stays, 0.2 - 1 m', m.stubH > 0.2 && m.stubH < 1, m.stubH),
      is('the pole above came free', m.upperSegs > 0, m.upperSegs),
    ],
    view: () => ({ target: [5, 2, 3], dist: 18, yaw: -0.6, pitch: 0.4 }),
  },
  {
    id: 'FM-55', title: 'G.O.E. switched on while tipped over gets up smoothly', time: 12,
    params: { TILT: P([20, 180], [0, 180], 90, '°'), ROLL: P([0, 90], [0, 90], 0, '°'), SLOPE: P([-8, 8], [-15, 15], 0, '°') },
    async run(env, p) {
      // a switched-off G.O.E. dropped at the origin tipped TILT backwards (about his right) then ROLL onto his side,
      // onto a slab sloping SLOPE about the x axis (lying on his back, his head end lower for SLOPE < 0: a street's
      // camber or a kerb left him stuck, owner 2026-12-01); his owner stands 4 m off. Once he lies still, his button is pressed.
      const ctx = await env.ctx(), sim = ctx.sim, pl = sim.players, R = sim.R;
      const gy = sim.groundY(0, 0), sq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), p.SLOPE * DEG);
      sim.rapier.createCollider(R.ColliderDesc.cuboid(3, 0.3, 3).setTranslation(0, gy + 0.05 - 0.3, 0).setRotation({ x: sq.x, y: sq.y, z: sq.z, w: sq.w }).setFriction(0.8));
      pl.add(1, 'Tester', 0x3a9be8, [], false, [-4, 0]);
      const g = new Goe(sim, 0, 1), b = g.spawn([0, 0]);
      sim.goe.bots.set(b.id, g);
      pl.setPower(b, false);
      const qa = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), p.TILT * DEG);
      const qb = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), p.ROLL * DEG);
      const q = qb.multiply(qa);
      b.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      b.body.setTranslation({ x: 0, y: gy + 1.0, z: 0 }, true);
      await ctx.run(3);
      const tiltOf = () => { const r = b.body.rotation(); return Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (r.x * r.x + r.z * r.z)))) / DEG; };
      const m = { tilt0: +tiltOf().toFixed(1), stood: false, riseT: NaN, maxW: 0, jump: NaN, tiltAtStand: NaN, inj: 0 };
      pl.setPower(b, true);
      const t0 = sim.tick; let last = null, lastTilt = 0;
      await ctx.run(8, () => {
        if (b.box) {
          const w = b.body.angvel(), t = b.body.translation();
          m.maxW = Math.max(m.maxW, Math.hypot(w.x, w.y, w.z)); last = { x: t.x, y: t.y, z: t.z }; lastTilt = tiltOf();
          return false;
        }
        const t = b.body.translation();
        m.stood = true; m.riseT = +((sim.tick - t0) * CFG.TICK).toFixed(2);
        m.jump = last ? +Math.hypot(t.x - last.x, t.y - last.y, t.z - last.z).toFixed(3) : 0;
        m.tiltAtStand = +lastTilt.toFixed(1);
        return true;
      });
      await ctx.run(1);
      m.maxW = +m.maxW.toFixed(2); m.inj = b.inj; m.mode = b.mode;
      return m;
    },
    judge: (m) => [
      is('stood up on his legs', m.stood, m.riseT),
      le('within 4 s of the button (s)', m.riseT, 4),
      le('near upright when he stands (°, no snap)', m.tiltAtStand, 8),
      le('no jump when he stands (m)', m.jump, 0.15),
      le('turns no faster than 1.5 x GOE_RISE_W (rad/s)', m.maxW, 1.5 * CFG.GOE_RISE_W),
      is('unhurt', m.inj === 0, m.inj),
    ],
    view: () => ({ target: [0, 0.8, 0], dist: 5, yaw: -0.8, pitch: 0.3 }),
  },
  {
    id: 'FM-56', title: 'A player knocked DOWN goes limp, and a salad gets them back up smoothly', time: 14,
    params: { V: P([0, 3], [0, 4], 1.5, 'm/s') },
    async run(env, p) {
      // a player walking at V across flat ground takes a DOWN impact; 4 s later they are healed (a salad's heal)
      const ctx = await env.ctx(), sim = ctx.sim, pl = sim.players;
      pl.add(1, 'Tester', 0x3a9be8, [], false, [0, 0]);
      const b = pl.list.get(1);
      await ctx.run(1);
      b.body.setLinvel({ x: p.V, y: 0, z: 0 }, true);
      pl.impact(b, CFG.DV_DOWN + 1);
      const tiltOf = () => { const r = b.body.rotation(); return Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (r.x * r.x + r.z * r.z)))) / DEG; };
      const m = { limp: !!b.box, down: b.inj === INJ.DOWN, lying: NaN, stood: false, riseT: NaN, maxW: 0, jump: NaN, tiltAtStand: NaN };
      await ctx.run(4);
      m.lying = +tiltOf().toFixed(1);
      pl.heal(b);
      const t0 = sim.tick; let last = null, lastTilt = 0;
      await ctx.run(8, () => {
        if (b.box) {
          const w = b.body.angvel(), t = b.body.translation();
          m.maxW = Math.max(m.maxW, Math.hypot(w.x, w.y, w.z)); last = { x: t.x, y: t.y, z: t.z }; lastTilt = tiltOf();
          return false;
        }
        const t = b.body.translation();
        m.stood = true; m.riseT = +((sim.tick - t0) * CFG.TICK).toFixed(2);
        m.jump = last ? +Math.hypot(t.x - last.x, t.y - last.y, t.z - last.z).toFixed(3) : 0;
        m.tiltAtStand = +lastTilt.toFixed(1);
        return true;
      });
      m.maxW = +m.maxW.toFixed(2); m.inj = b.inj;
      return m;
    },
    judge: (m) => [
      is('limp (a box) once DOWN', m.limp && m.down, m.limp),
      ge('toppled over (° from upright, 4 s on)', m.lying, 60),
      is('healed, stood up on their legs', m.stood, m.riseT),
      le('within 4 s of the salad (s)', m.riseT, 4),
      le('near upright when they stand (°, no snap)', m.tiltAtStand, 8),
      le('no jump when they stand (m)', m.jump, 0.15),
      le('turns no faster than 1.5 x GOE_RISE_W getting up (rad/s)', m.maxW, 1.5 * CFG.GOE_RISE_W),
    ],
    view: () => ({ target: [2, 0.8, 0], dist: 6, yaw: -0.8, pitch: 0.3 }),
  },
  {
    // The owner's (2026-12-06, D215): no roll cage; it never tips past 90° and its weight is low enough that it always
    // comes back onto its wheels
    id: 'FM-57', title: 'Grapple loader: dropped any way round, it never lies past 90° and comes back onto its wheels', time: 30,
    params: { ROLL: P([0, 180], [0, 180], 120, '°'), PITCH: P([-90, 90], [-90, 90], 0, '°') },
    async run(env, p) {
      // the loader put down on flat ground turned ROLL about its length and PITCH about its width, no one on it
      const ctx = await env.ctx(), sim = ctx.sim, ld = sim.loader;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(p.ROLL * DEG, 0, p.PITCH * DEG, 'ZXY'));
      sim.emit({ t: 'loader', p: [0, 2.2, 0], q: [q.x, q.y, q.z, q.w], truck: { p: [30, 0, 30], q: [0, 0, 0, 1] } });
      let up = 0, still = 0, vmax = 0, worst = 0;
      await ctx.run(20, () => {
        const b = ld.body, r = b.rotation(), v = b.linvel(), w = b.angvel();
        up = 1 - 2 * (r.x * r.x + r.z * r.z); vmax = Math.max(vmax, Math.hypot(v.x, v.y, v.z));
        if (ctx.t > 0.05) worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, up))) / DEG);
        still = Math.hypot(v.x, v.y, v.z) + Math.hypot(w.x, w.y, w.z) < 0.05 ? still + CFG.TICK : 0;
        return still > 1;
      });
      return { up: +up.toFixed(3), settled: still > 1, t: +ctx.t.toFixed(2), vmax: +vmax.toFixed(2), worst: +worst.toFixed(1) };
    },
    judge: (m) => [
      le('never past 90° from upright (°)', m.worst, 90.5),
      ge('back on its wheels (its up axis vertical within 15°)', m.up, Math.cos(15 * DEG)),
      is('came to rest', m.settled, m.t),
    ],
    view: () => ({ target: [0, 1, 0], dist: 9, yaw: -0.6, pitch: 0.35 }),
  },
  {
    id: 'FM-58', title: 'Grapple loader: flung spinning any way, it never goes past 90° and lands on its wheels', time: 30,
    params: { W: P([3, 10], [1, 15], 6, 'rad/s'), DIR: P([0, 360], [0, 360], 40, '°'), V: P([0, 4], [0, 8], 2, 'm/s') },
    async run(env, p) {
      // the loader upright on flat ground, given a spin W about a horizontal axis at DIR round from its nose, and
      // thrown up at V: the hard 90° limit (D215) catches it, then its ballast rolls it back
      const ctx = await env.ctx(), sim = ctx.sim, ld = sim.loader;
      sim.emit({ t: 'loader', p: [0, 0.8, 0], q: [0, 0, 0, 1], truck: { p: [30, 0, 30], q: [0, 0, 0, 1] } });
      await ctx.run(1);
      const a = p.DIR * DEG;
      ld.body.setAngvel({ x: Math.cos(a) * p.W, y: 0, z: Math.sin(a) * p.W }, true);
      ld.body.setLinvel({ x: 0, y: p.V, z: 0 }, true);
      let up = 1, still = 0, worst = 0;
      await ctx.run(25, () => {
        const b = ld.body, r = b.rotation(), v = b.linvel(), w = b.angvel();
        up = 1 - 2 * (r.x * r.x + r.z * r.z);
        worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, up))) / DEG);
        still = ctx.t > 2 && Math.hypot(v.x, v.y, v.z) + Math.hypot(w.x, w.y, w.z) < 0.05 ? still + CFG.TICK : 0;
        return still > 1;
      });
      return { up: +up.toFixed(3), settled: still > 1, t: +ctx.t.toFixed(2), worst: +worst.toFixed(1) };
    },
    judge: (m) => [
      le('never past 90° from upright (°)', m.worst, 90.5),
      ge('back on its wheels (within 15°)', m.up, Math.cos(15 * DEG)),
      is('came to rest', m.settled, m.t),
    ],
    view: () => ({ target: [0, 1, 0], dist: 9, yaw: -0.6, pitch: 0.35 }),
  },
  {
    id: 'FM-59', title: 'G.O.E. printer: the button prints one, the plate tips him onto the ground switched off; the stool seats a player', time: 16,
    params: { WAY: P(list(0, 1), list(0, 1), 0) },
    async run(env, p) {
      // the truck at (6, 0, 0) facing +x (its frame is the world's, moved). WAY 0: a player on the passenger side
      // (+z) looks at the printer's pedestal, presses {interact}, then presses again while it prints.
      // WAY 1: a player on the driver's side (-z) looks at the stool, presses {interact}, then {jump}
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, X = 6;
      sim.emit({ t: 'loader', p: [-6, 0.75, -6], q: [0, 0, 0, 1], truck: { p: [X, 0, 0], q: [0, 0, 0, 1] } });
      sim.awards.begin();
      const B = p.WAY === 0 ? TRUCK.PRINT_BASE.c : TRUCK.STOOL.c, sd = p.WAY === 0 ? 1 : -1;
      sim.players.add(1, 'Tester', 0x3a9be8, [], false, [X + B[0], sd * 1.7]);
      const pl = sim.players.list.get(1);
      const inp = { mx: 0, my: 0, yaw: sd > 0 ? 0 : Math.PI, pitch: p.WAY === 0 ? -0.3 : -0.25, sy: 0, sp: 0, rt: 0, lt: 0, hi: 0, hd: 0, c: { ...pl.input.c } };
      const press = (k = 'interact') => { inp.c = { ...inp.c, [k]: (inp.c[k] || 0) + 1 }; };
      ctx.actions.push(() => sim.players.setInput(1, { ...inp, c: { ...inp.c } }));
      await ctx.run(1);
      const m = { prompt: pl.prompt || '', made: NaN, again: 0, off: null, y: NaN, side: NaN, inj: NaN, owner: null, sticker: null,
        sat: null, seatY: NaN, up: null, upSide: NaN, upY: NaN };
      if (p.WAY === 1) {
        press();
        await ctx.run(1);
        const s = pl.body.translation();
        m.sat = pl.mode === MODE.SEAT; m.seatY = +s.y.toFixed(2);
        press('jump');
        await ctx.run(2);
        const u = pl.body.translation();
        m.up = pl.mode !== MODE.SEAT; m.upSide = +(-u.z).toFixed(2); m.upY = +(u.y - sim.groundY(u.x, u.z)).toFixed(2);
        return m;
      }
      press();
      const t0 = ctx.t;
      await ctx.run(1);
      press();                                                   // again, while it prints: nothing more
      const ids = () => [...sim.players.list.values()].filter((q) => q.bot).map((q) => q.id);
      if (!(await ctx.run(CFG.GOE_PRINT_T + 1, () => ids().length > 0))) return { ...m, why: 'no G.O.E. came out' };
      m.made = +(ctx.t - t0).toFixed(2);
      await ctx.run(5);
      const b = sim.players.list.get(ids()[0]), at = b.body.translation();
      m.again = ids().length;
      m.off = !sim.players.isOn(b); m.inj = b.inj; m.owner = w.players.get(b.id)?.owner ?? null;
      m.y = +(at.y - sim.groundY(at.x, at.z)).toFixed(2); m.side = +at.z.toFixed(2);
      m.sticker = w.awards.got.print ? w.awards.got.print[1] ?? null : null;
      return m;
    },
    judge: (m, p) => p.WAY === 1 ? [
      is('the stool offers {interact}: sit', /sit/.test(m.prompt), m.prompt),
      is('pressing it seats the player', m.sat === true, m.sat),
      ge('...up on the truck bay (m)', m.seatY, TRUCK.SEAT_AT[1] - 0.2),
      is('{jump} gets them up', m.up === true, m.up),
      ge('...and down off the driver\'s side (m out from the middle)', m.upSide, TRUCK.HW),
      le('...standing on the ground (m above it)', m.upY, 1.2),
    ] : [
      is('the printer offers {interact}: print a G.O.E.', /print a G\.O\.E\./.test(m.prompt), m.prompt),
      ge('he is made (real) 1.6 s before the plate tips (s after the button)', m.made, CFG.GOE_PRINT_T - 1.7), le('...not later (s)', m.made, CFG.GOE_PRINT_T - 1.3),
      is('a second press while printing makes no second one', m.again === 1, m.again),
      is('switched off', m.off === true, m.off),
      le('on the ground, not on the truck (his middle above the ground, m)', m.y, 0.95),
      ge('off the passenger side, where the plate tips (m out from the truck\'s middle)', m.side, TRUCK.HW),
      is('unhurt by the drop', m.inj === 0, m.inj),
      is('his owner is whoever pressed', m.owner === 1, m.owner),
      is('the presser got the Fresh print sticker', m.sticker === 0, m.sticker),
    ],
    view: () => ({ target: [7.3, 1.9, 0], dist: 6, yaw: 0.7, pitch: 0.3 }),
  },
  {
    id: 'FM-64', title: 'G.O.E. radio boxes: each new G.O.E. gets one; {interact} on it from the ground takes him over', time: 8,
    params: { D: P([1.6, 2.4], [1.5, 2.8], 1.8, 'm'), K: P(list(0, 1), list(0, 1), 1) },
    async run(env, p) {
      // the truck at (6, 0, 0) facing +x. Player 2 has two G.O.E.s made on the printer (the second once the first is
      // off the plate). Player 1 stands on the ground on the passenger side, D from the truck's middle, level with
      // radio K, looks at it and presses {interact}
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, X = 6;
      sim.emit({ t: 'loader', p: [-6, 0.75, -6], q: [0, 0, 0, 1], truck: { p: [X, 0, 0], q: [0, 0, 0, 1] } });
      sim.players.add(2, 'Owner', 0xe8c83a, [], false, [X - 3, -4]);
      await ctx.run(0.3);
      const bots = [];
      for (let i = 0; i < 2; i++) {
        sim.goe.make({ slot: sim.goe.freeSlot(), by: 2 });
        const b = [...sim.players.list.values()].filter((q) => q.bot).pop(); bots.push(b);
        b.body.setTranslation({ x: X - 2 - 2 * i, y: 1.2, z: 4 }, true);      // off the plate, out of the way
        await ctx.run(0.2);
      }
      const m = { rd: bots.map((b) => w.players.get(b.id)?.rd ?? null), prompt: '', owners: null };
      const Rx = X + TRUCK.RADIO.x[p.K];
      sim.players.add(1, 'Tester', 0x3a9be8, [], false, [Rx, p.D]);
      const me = sim.players.list.get(1);
      await ctx.run(0.5);
      const R = radioBox(p.K), e = me.body.translation(), dy = R.c[1] - (e.y + CFG.EYE), dz = R.c[2] + R.h[2] - e.z, dx = X + R.c[0] - e.x;
      const inp = { mx: 0, my: 0, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), sy: 0, sp: 0, rt: 0, lt: 0, hi: 0, hd: 0, c: { ...me.input.c } };
      ctx.actions.push(() => sim.players.setInput(1, { ...inp, c: { ...inp.c } }));
      await ctx.run(0.3);
      m.prompt = me.prompt || '';
      inp.c = { ...inp.c, interact: (inp.c.interact || 0) + 1 };
      await ctx.run(0.3);
      m.owners = bots.map((b) => w.players.get(b.id)?.owner ?? null);
      m.after = me.prompt || '';
      return m;
    },
    judge: (m, p) => [
      is('the first G.O.E. made is on radio 1, the second on radio 2', m.rd[0] === 0 && m.rd[1] === 1, m.rd.join(' ')),
      is(`from the ground the prompt offers to take over the G.O.E. on radio ${p.K + 1}`, new RegExp(`take over G\\.O\\.E\\. on radio ${p.K + 1}`).test(m.prompt), m.prompt),
      is('the press makes player 1 his owner, and the other G.O.E. stays player 2\'s', m.owners[p.K] === 1 && m.owners[1 - p.K] === 2, m.owners.join(' ')),
      is('...and the radio then says he works for them', /works for you/.test(m.after), m.after),
    ],
    view: (p) => ({ target: [6 + TRUCK.RADIO.x[1], 2, 0.5], dist: 4, yaw: 0.3, pitch: 0.2 }),
  },
  {
    id: 'FM-65', title: 'A drone hangs a tether over a limb; a water bag on it weighs on the limb and never touches the ground; flying into the rope brings it down', time: 12,
    params: { W: P([5, 200], [0, 900], 60, 'L'), X: P([1, 2.5], [0.5, 2.8], 2, 'm') },
    async run(env, p) {
      // a limb 3 m long and 20 cm thick, level, 4.5 m up. Player 1's drone hovers (as the pilot's machine sends it) 2 m
      // to the side of the limb, level with it, its reticle on the limb X m out, and presses {tether}; a bag with W litres is tied on (as {interact} would after the hose).
      // Then the drone flies level through the rope 2 m over the ground
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, pl = sim.players, m0 = ctx.limb(3, 0.2, 0);
      pl.add(1, 'Pilot', 0x3a9be8, [], false, [-6, 3]);
      await ctx.run(0.5);
      sim.drones.launch(pl.list.get(1));
      await ctx.run(0.1);
      const top = m0.pointAt(p.X).y + 0.1 + 0.5, q = pl.list.get(1);
      const ya = m0.pointAt(p.X).y + 0.05;                       // the camera sits 5 cm under the drone
      let dr = [p.X, ya, 2, 0, 0, 0, 0, 0, 0, 0], c = { ...q.input.c };
      ctx.actions.push(() => { if (w.drones.has(1)) pl.setInput(1, { ...q.input, c: { ...c }, dr }); });
      await ctx.run(0.2);
      c = { ...c, tether: (c.tether || 0) + 1 };
      await ctx.run(0.2);
      const t = w.water.tethers[0], m = { tether: !!t, at: NaN, tieUp: NaN, load: NaN, sag: NaN, clear: NaN, broke: false, down: false, dropped: false, kept: NaN };
      if (!t) return m;
      const L0 = sim.water.layout(t), y0 = m0.pointAt(p.X).y;
      m.at = +Math.hypot(L0.A.x - m0.pointAt(p.X).x, L0.A.z - m0.pointAt(p.X).z).toFixed(3);
      m.tieUp = +(L0.tie[1] - sim.groundY(L0.tie[0], L0.tie[2])).toFixed(3);
      const id = w.newId();
      sim.emit({ t: 'bag', id, c: 0, w: p.W, at: { t: t.id } });
      await ctx.run(3);
      const L = sim.water.layout(t), e = L.bags[0];
      const ld = sim.loads.filter((l) => l.seg === t.seg).reduce((a, l) => a + l.f[1], 0);
      m.load = +(-ld / CFG.GRAVITY).toFixed(2);
      m.sag = +(y0 - m0.pointAt(p.X).y).toFixed(5);
      m.clear = +(e.c[1] - e.h - sim.groundY(e.c[0], e.c[2])).toFixed(3);
      m.held = w.water.bags.some((x) => x.id === id);
      // through the rope, 2 m up, from 1.5 m one side to 1.5 m the other (+z)
      const y2 = sim.groundY(L.tie[0], 0) + 2, t0 = ctx.t;
      // (out to the side over the limb first, then down, then across)
      const lerp = (a, b, k) => a + (b - a) * Math.min(1, Math.max(0, k));
      ctx.actions.push(() => {
        const s = ctx.t - t0;
        dr = s < 0.4 ? [p.X, top, lerp(0, -1.5, s / 0.4), 0, 0, 0, 0, 0, 0, 0] : s < 0.8 ? [p.X, lerp(top, y2, (s - 0.4) / 0.4), -1.5, 0, 0, 0, 0, 0, 0, 0]
          : [L.tie[0], y2, lerp(-1.5, 1.5, s - 0.8), 0, 0, 0, 0, 0, 0, 3];
      });
      await ctx.run(2.5, () => !w.drones.has(1));
      m.broke = !w.drones.has(1);
      m.down = !w.water.tethers.length;
      const b = w.water.bags.find((x) => x.id === id);
      m.dropped = !!(b && b.at.g); m.kept = b ? b.w : NaN; m.burst = !b;
      return m;
    },
    judge: (m, p) => [
      is('{tether} with the reticle on the limb hangs a rope from it', m.tether, m.tether),
      le('...tied where the reticle was (m off, across)', m.at, 0.05),
      le('its end hangs at hand height (m over the ground)', Math.abs(m.tieUp - CFG.TETHER_END), 0.05),
      le('the bag weighs on the limb at the knot (kg)', Math.abs(m.load - p.W - CFG.BAG_M0), 0.01 * p.W + 0.01),
      ge('...and the limb gives under it (m)', m.sag, p.W >= 5 ? 1e-5 : -1e-3),
      ge('the balloon stays off the ground however big (m clear)', m.clear, CFG.BAG_CLEAR - 0.01),
      is('flying into the rope breaks the drone', m.broke, m.broke),
      is('...and brings the rope down', m.down, m.down),
      is('the bag hung whole for 3 s before that (D190)', m.held, m.held),
      is('...and the drone breaking the rope burst the bag (D190; an empty one drops)', p.W >= CFG.BAG_POP_MIN ? m.burst : m.dropped, `${m.burst} ${m.dropped}`),
    ],
    view: (p) => ({ target: [p.X, 2.5, 0], dist: 7, yaw: 0.5, pitch: 0.15 }),
  },
  {
    id: 'FM-66', title: 'Water balloons stretch into a teardrop as they fill, and burst full, when their branch falls, or when hit hard', time: 14,
    params: {
      HOW: P(list(0, 1, 2, 3), list(0, 1, 2, 3), 1, '(0 still, 1 full, 2 fall, 3 rock)'),
      W: P([150, 900], [5, 990], 400, 'L'), H: P(list(0.15, 2), [0.05, 3], 2, 'm'),
    },
    async run(env, p) {
      // a level limb 3 m long and 35 cm thick (it carries a tonne without cracking); a tether rope on it 2 m out (as
      // {tether} puts one), a bag with W litres tied on. HOW 0 (still): 4 s of nothing. 1 (full): the hose put in it
      // (as {interact} does) with BAG_MAX - W litres to go at a fill rate that takes 3 s. 2 (fall): the limb sawn right
      // through 0.3 m from the stub. 3 (rock): a 20 kg stone dropped from H m over the bag's top.
      const HOW = ['still', 'full', 'fall', 'rock'][p.HOW];
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, m0 = ctx.limb(3, 0.35, 0), W = sim.water;
      await ctx.run(0.3);
      const e0 = m0.segAt(2), s = e0.s, C = m0.pointAt(2), A = new THREE.Vector3(C.x, C.y - m0.R(2) - CFG.ROPE_RADIUS, C.z);
      const tid = w.newId(), id = w.newId();
      sim.emit({ t: 'tether', add: { id: tid, seg: s.id, p: Array.from(sim.segToLocal(s, A)).map((x) => +x.toFixed(3)), L: +(A.y - sim.groundY(A.x, A.z) - CFG.TETHER_END).toFixed(3), by: 1 } });
      sim.emit({ t: 'bag', id, c: 2, w: p.W, at: { t: tid } });
      const pops = [];
      const was = sim.emit.bind(sim);
      sim.emit = (ev) => { if (ev.t === 'bag' && ev.pop) pops.push(ev.pop); return was(ev); };
      await ctx.run(0.5);
      const L0 = W.layout(w.water.tethers[0]), e = L0.bags[0];
      const m = { ratio: +(e.h / e.r).toFixed(3), vol: NaN, burst: false, popW: NaN, hose: '', t: NaN, clear: +(e.c[1] - e.h - sim.groundY(e.c[0], e.c[2])).toFixed(3) };
      // the outline's volume, by discs, at its own scale (the shape holds the water it says)
      const pts = e.sh.pts; let V = 0;
      for (let i = 0; i + 1 < pts.length; i++) { const x = (pts[i][0] + pts[i + 1][0]) / 2 * e.sh.k; V += Math.PI * x * x * (pts[i][1] - pts[i + 1][1]) * e.sh.k; }
      m.vol = +(V * 1000).toFixed(1);
      const t0 = ctx.t, fill0 = CFG.BAG_FILL;
      // (a hydrant 6 m off, a fire hose coupled to it with its nozzle in the bag, as {interact} leaves them, D202)
      const hyd = w.newId(), hid = w.newId();
      if (HOW === 'full') { CFG.BAG_FILL = (CFG.BAG_MAX - p.W) / 3; sim.emit({ t: 'hydrants', list: [{ id: hyd, p: [6, sim.groundY(6, 4), 4], ry: 0 }] }); sim.emit({ t: 'hose', id: hid, y: hyd, at: { b: id } }); }
      if (HOW === 'fall') m0.cut(() => [0.3, 0.3]);
      if (HOW === 'rock') {
        const top = e.c[1] + e.h, body = sim.rapier.createRigidBody(sim.R.RigidBodyDesc.dynamic().setTranslation(e.c[0], top + 0.12 + p.H, e.c[2]));
        sim.rapier.createCollider(sim.R.ColliderDesc.ball(0.12).setDensity(20 / (4 / 3 * Math.PI * 0.12 ** 3)), body);
      }
      try { await ctx.run(4, () => pops.length > 0); } finally { CFG.BAG_FILL = fill0; sim.emit = was; }
      m.burst = pops.length > 0 && !w.water.bags.some((x) => x.id === id);
      m.t = +(ctx.t - t0).toFixed(2);
      if (pops.length) m.popW = pops[0].w;
      const hs = w.water.hoses.find((x) => x.id === hid); m.hose = !hs ? 'drawer' : hs.p ? 'ground' : hs.b !== undefined ? 'bag' : 'hand';
      return m;
    },
    judge: (m, p) => {
      const HOW = ['still', 'full', 'fall', 'rock'][p.HOW];
      const out = [
        le('the balloon holds the water it has in it (L off)', Math.abs(m.vol - p.W), 0.02 * p.W),
        p.W <= CFG.BAG_TEAR_W0 ? le('...a ball up to BAG_TEAR_W0 (height / width)', Math.abs(m.ratio - 1), 0.01)
          : ge('...past BAG_TEAR_W0 drawn out into a teardrop (height / width)', m.ratio, 1 + 0.5 * Math.min(1, (p.W - CFG.BAG_TEAR_W0) / (CFG.BAG_TEAR_W1 - CFG.BAG_TEAR_W0)) * CFG.BAG_STRETCH),
        ge('...and it hangs clear of the ground (m)', m.clear, CFG.BAG_CLEAR - 0.01),
      ];
      if (HOW === 'still') out.push(is('left alone it does not burst', !m.burst, m.burst));
      if (HOW === 'full') out.push(is('the fire hose in it fills it until it bursts', m.burst, m.t), le('...at BAG_MAX (L off)', Math.abs(m.popW - CFG.BAG_MAX), 1), is('...leaving the hose on the ground', m.hose === 'ground', m.hose));
      if (HOW === 'fall') out.push(is('the branch it hangs from sawn off: it bursts', m.burst, m.t));
      if (HOW === 'rock') {
        const v = Math.sqrt(2 * CFG.GRAVITY * p.H);
        if (v >= CFG.BAG_HIT_V * 1.1) out.push(is(`a stone dropped on it at ${v.toFixed(1)} m/s bursts it`, m.burst, m.t));
        else if (v <= CFG.BAG_HIT_V * 0.9) out.push(is(`a stone set on it at ${v.toFixed(1)} m/s does not`, !m.burst, m.burst));
      }
      return out;
    },
    view: (p) => ({ target: [2, 2.5, 0], dist: 7, yaw: 0.5, pitch: 0.15 }),
  },
  {
    id: 'FM-74', title: 'A fire hydrant breaks off when hit hard, flies up and leaves a fountain; a fire hose\'s jet pushes what it hits', time: 10,
    params: {
      HOW: P(list(0, 1, 2, 3, 4, 5, 6, 7), list(0, 1, 2, 3, 4, 5, 6, 7), 0, '(0 hit, 1 spray, 2 lift, 3 saw a bag, 4 spray a live line, 5 spray the neutral, 6 ride, 7 pull fades at the top)'),
      V: P(list(1, 8), [0.5, 12], 8, 'm/s'), M: P([100, 600], [50, 1000], 400, 'kg'),
    },
    async run(env, p) {
      // A hydrant on flat ground at the origin (D202). HOW 0 (hit): a ball 0.4 m round, M kg, rolled at it at V m/s
      // from 3 m off along +x. HOW 1 (spray): player 1 stands 4 m off on -x looking along +x with a fire hose coupled to
      // it (4 m to the side of it), and holds {spray} for 1.5 s at a 50 kg crate floating (no gravity) 2 m ahead at the
      // nozzle's height. HOW 2 (lift, D203): the hydrant broken (its top thrown far up, out of the way), a chipper
      // set over the fountain, its centre of mass on the standpipe's axis, for 4 s. HOW 3 (saw a bag, D203): player 1
      // looks down at a 400 L bag on the ground 1.2 m ahead, holds {raise} to plant the saw on it, then runs the chain.
      // HOW 4/5 (D210): as HOW 1 with no crate, a power line (4 a phase, 5 the neutral) put up 3 m ahead slanting across
      // the jet's path, crossing it; player 1 sprays for 1 s.
      // HOW 6 (ride, D217): the hydrant broken, a person-sized ball (85 kg, 0.3 m round) let go at rest 0.5 m off the
      // fountain's axis, its bottom 2 m up, for 6 s. HOW 7 (D217): two floating balls (no gravity) 0.4 m off the axis
      // for 0.3 s, one half way up the fountain, one 0.1 m under where the water reaches.
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, R = sim.R, W = sim.water, gy = sim.groundY(0, 0);
      const hyd = w.newId();
      sim.emit({ t: 'hydrants', list: [{ id: hyd, p: [0, gy, 0], ry: 0 }] });
      await ctx.run(0.2);
      const h = () => w.water.hydrants.find((x) => x.id === hyd);
      const m = { lift: NaN, popped: false, planted: false, broke: false, rise: NaN, fount: false, cost: NaN, goes: NaN, stub: false, push: NaN, want: NaN, bill: NaN, billWant: NaN, back: NaN };
      if (p.HOW === 0) {
        const r = 0.4, body = sim.rapier.createRigidBody(sim.dynamic().setTranslation(-3, gy + r + 0.01, 0).setLinvel(p.V, 0, 0).setCcdEnabled(true));
        sim.rapier.createCollider(R.ColliderDesc.ball(r).setDensity(p.M / (4 / 3 * Math.PI * r ** 3)).setFriction(0.3), body);
        const d0 = w.damage, y0 = gy + HYDRANT.STUB;
        let rise = 0, t0 = ctx.t, far = -Infinity;
        await ctx.run(5, () => {
          far = Math.max(far, body.translation().x);                 // (furthest: the fountain may catch it after, D217)
          const bit = [...w.droneBits].find(([, b]) => b.k === 'hyd');
          if (bit) { const bb = sim.drones.body(bit[0]); if (bb) rise = Math.max(rise, bb.translation().y - y0); }
          return false;
        });
        m.broke = !!h().b; m.rise = +rise.toFixed(2); m.fount = !!h().f; m.cost = w.damage - d0;
        m.goes = +far.toFixed(2); m.stub = W.hyd.get(hyd)?.k === 'stub';
        void t0;
        if (m.broke) {                                                // the water company: jump to its arrival, then half
          W.fountT.set(hyd, CFG.FOUNTAIN_T);                          // way through closing the valve, then past the end
          await ctx.run(CFG.FOUNTAIN_SHUT / 2);
          const g = W.founts.get(hyd); m.half = g ? g[1] : null; m.halfOn = !!h().f;
          await ctx.run(CFG.FOUNTAIN_SHUT / 2 + 0.5);
          m.off = !h().f;
        }
      } else if (p.HOW === 2) {
        const v0 = CFG.HYDRANT_LAUNCH_V; CFG.HYDRANT_LAUNCH_V = 60;
        try { W.breakHydrant(hyd); } finally { CFG.HYDRANT_LAUNCH_V = v0; }
        await ctx.run(0.1);
        const pose = sim.chipper.pose({ x: 0, z: 0, yaw: 0 });
        sim.emit({ t: 'chipper', p: pose.p, q: pose.q });
        await ctx.run(0.05);
        const body = sim.chipper.units[0].body, c = body.worldCom(), t = body.translation();
        body.setTranslation({ x: t.x - c.x, y: t.y, z: t.z - c.z }, true);
        const y0 = body.worldCom().y;
        await ctx.run(4);
        m.lift = +(body.worldCom().y - y0).toFixed(2);
      } else if (p.HOW === 3) {
        const pl = sim.players; pl.add(1, 'Tester', 0x3a9be8, [], false, [-4, 4]);
        await ctx.run(0.5);
        const q = pl.list.get(1), bid = w.newId(), bx = q.body.translation().x + 1.2;
        sim.emit({ t: 'bag', id: bid, c: 1, w: 400, at: { g: [bx, sim.groundY(bx, 4), 4] } });
        const { o } = sim.eye(q), r = 0.46;
        const pitch = -Math.atan2(o.y - (sim.groundY(bx, 4) + r * 0.85), 1.2);
        const inp = { ...q.input, yaw: -Math.PI / 2, pitch, rt: 0, lt: 0, c: { ...q.input.c } };
        ctx.actions.push(() => pl.setInput(1, { ...inp, c: { ...inp.c } }));
        await ctx.run(0.3);
        inp.lt = 1;
        await ctx.run(0.3);
        m.planted = !!(q.saw.on && q.saw.bag === bid);
        inp.rt = 1;
        await ctx.run(0.3);
        m.popped = !w.water.bags.some((x) => x.id === bid);
      } else if (p.HOW >= 6) {
        const v0 = CFG.HYDRANT_LAUNCH_V; CFG.HYDRANT_LAUNCH_V = 60;
        try { W.breakHydrant(hyd); } finally { CFG.HYDRANT_LAUNCH_V = v0; }
        await ctx.run(1);                                             // (its top well up out of the way)
        const c = fountainAt(h()), r = 0.3;
        const ball = (x, y, grav) => {
          const b = sim.rapier.createRigidBody(sim.dynamic().setTranslation(c[0] + x, y, c[2]).setGravityScale(grav, true));
          sim.rapier.createCollider(R.ColliderDesc.ball(r).setDensity(85 / (4 / 3 * Math.PI * r ** 3)).setFriction(0.3), b);
          return b;
        };
        if (p.HOW === 6) {
          const b = ball(0.5, c[1] + 2 + r, 1);
          let off = 0, low = Infinity, n = 0;
          await ctx.run(6, () => {
            if (ctx.t > 4) { const t = b.translation(); off += Math.hypot(t.x - c[0], t.z - c[2]); n++; low = Math.min(low, t.y - r - c[1]); }
            return false;
          });
          m.off = +(off / Math.max(1, n)).toFixed(3); m.low = +low.toFixed(2);
        } else {
          const H = CFG.FOUNTAIN_H, mid = ball(0.4, c[1] + H / 2, 0), hi = ball(0.4, c[1] + H - 0.1 + r, 0);
          await ctx.run(0.3);
          m.midV = +(-mid.linvel().x).toFixed(3); m.hiV = +Math.abs(hi.linvel().x).toFixed(3);
        }
      } else if (p.HOW >= 4) {
        const pl = sim.players; pl.add(1, 'Tester', 0x3a9be8, [], false, [-4, 4]);
        const hid = w.newId(); sim.emit({ t: 'hose', id: hid, y: hyd, at: { h: 1 } });
        await ctx.run(0.5);
        const q = pl.list.get(1), inp = { ...q.input, yaw: -Math.PI / 2, pitch: 0, rt: 0, c: { ...q.input.c } };
        ctx.actions.push(() => pl.setInput(1, { ...inp, c: { ...inp.c } }));
        await ctx.run(0.3);
        // where the jet will cross x = nozzle + 3 m (sprayFrom's nozzle and the fall of the water)
        const { o, d } = sim.eye(q), yaw = q.input.yaw;
        const n = o.clone().add(new THREE.Vector3(Math.cos(yaw) * 0.18, -0.35, -Math.sin(yaw) * 0.18)).addScaledVector(d, 0.45);
        const tx = 3 / (d.x * CFG.HOSE_V), X = [n.x + 3, n.y + d.y * CFG.HOSE_V * tx - CFG.GRAVITY * tx * tx / 2, n.z + d.z * CFG.HOSE_V * tx];
        const A = [X[0], X[1] - 3, X[2] - 3], B = [X[0], X[1] + 3, X[2] + 3], c = Math.hypot(6, 6);
        sim.emit({ t: 'lines', list: [{ a: { w: A }, b: { w: B }, n: 4, L0: +c.toFixed(4), kind: p.HOW === 4 ? 0 : 2 }], hw: [] });
        await ctx.run(0.1);
        const inj0 = q.inj; let zaps = 0;
        const em = sim.emit.bind(sim); sim.emit = (ev, ...r) => { if (ev.t === 'zap' && ev.id === 1) zaps++; return em(ev, ...r); };
        inp.rt = 1;
        try { await ctx.run(1); } finally { sim.emit = em; }
        inp.rt = 0;
        m.inj0 = inj0; m.inj = q.inj; m.zaps = zaps;
      } else {
        const pl = sim.players; pl.add(1, 'Tester', 0x3a9be8, [], false, [-4, 4]);
        const hid = w.newId(); sim.emit({ t: 'hose', id: hid, y: hyd, at: { h: 1 } });
        await ctx.run(0.5);
        const q = pl.list.get(1), inp = { ...q.input, yaw: -Math.PI / 2, pitch: 0, rt: 0, c: { ...q.input.c } };
        ctx.actions.push(() => pl.setInput(1, { ...inp, c: { ...inp.c } }));
        await ctx.run(0.3);
        const { o } = sim.eye(q), ny = o.y - 0.35, mass = 50, half = 0.5;
        const crate = sim.rapier.createRigidBody(sim.dynamic().setTranslation(-4 + 0.45 + 2 + half, ny - 0.08, 4).setGravityScale(0, true).setLinearDamping(0).setAngularDamping(0));
        sim.rapier.createCollider(R.ColliderDesc.cuboid(half, half, half).setDensity(mass / (8 * half ** 3)), crate);
        const spent0 = w.spent || 0;
        // (what pushes back on the shooter: their legs take it up, so it is read off as it is put on)
        let J = 0, inJet = false; const ai = q.body.applyImpulse.bind(q.body), sf = W.sprayFrom;
        q.body.applyImpulse = (j, wk) => { if (inJet) J += j.x; return ai(j, wk); };
        W.sprayFrom = function (...a) { inJet = true; try { return sf.apply(this, a); } finally { inJet = false; } };
        
        let ticks = 0;
        inp.rt = 1;
        await ctx.run(1.5, () => { if (W.jets.has(1)) ticks++; return false; });
        inp.rt = 0;
        await ctx.run(0.5);
        const v = crate.linvel();
        m.push = +(mass * v.x).toFixed(2);
        const vh = Math.hypot(CFG.HOSE_V, CFG.GRAVITY * 0.1);          // (the water's speed after its 0.1 s flight)
        m.want = +(CFG.HOSE_PUSH * CFG.HOSE_FLOW * vh * ticks * CFG.TICK).toFixed(2);
        m.bill = +((w.spent || 0) - spent0).toFixed(2);
        m.billWant = +(CFG.HOSE_FLOW * ticks * CFG.TICK / 3.785411784 * CFG.WATER_PRICE_GAL).toFixed(2);
        q.body.applyImpulse = ai; W.sprayFrom = sf;
        m.back = +J.toFixed(2); m.backWant = +(-CFG.HOSE_PUSH * CFG.HOSE_FLOW * CFG.HOSE_V * ticks * CFG.TICK).toFixed(2);
        m.across = +Math.hypot(v.y, v.z).toFixed(3);
      }
      return m;
    },
    judge: (m, p) => {
      if (p.HOW === 6) return [
        le('a person-sized ball let go beside the fountain is drawn in and rides it: off the axis over its last 2 s (m)', m.off, 0.2),
        ge('...held up the whole time, its bottom above (m)', m.low, 2),
      ];
      if (p.HOW === 7) return [
        ge('half way up, the fountain draws a ball beside it in (m/s)', m.midV, 0.3),
        le('...at the top it lets go (m/s)', m.hiV, 0.05),
      ];
      if (p.HOW === 2) return [le('the fountain lifts a chipper about 10 ft in 4 s (m off)', Math.abs(m.lift - 3.048), 0.6)];
      if (p.HOW === 4) return [is('spraying a live line shocks the player holding the hose, once (SHOCK_AGAIN)', m.inj > m.inj0 && m.zaps === 1, `inj ${m.inj0}->${m.inj}, ${m.zaps} shocks`)];
      if (p.HOW === 5) return [is('spraying the neutral does not shock', m.zaps === 0 && m.inj === m.inj0, `inj ${m.inj0}->${m.inj}, ${m.zaps} shocks`)];
      if (p.HOW === 3) return [is('{raise} plants the saw against the bag looked at', m.planted, m.planted), is('...and running the chain bursts it', m.popped, m.popped)];
      if (p.HOW === 1) return [
        le('the jet pushes the crate along it, HOSE_PUSH of the water\'s push (share off)', Math.abs(m.push / m.want - 1), 0.15),
        le('...not off to the side (m/s)', m.across, 0.3),
        le('the water is billed at WATER_PRICE_GAL ($ off)', Math.abs(m.bill - m.billWant), 0.05),
        le('the shooter is pushed back by the same share of the push at the nozzle (share off)', Math.abs(m.back / m.backWant - 1), 0.05),
      ];
      const F = p.M * p.V / CFG.TICK;                                   // (about: the ball stopped in one tick)
      if (F < CFG.HYDRANT_BREAK_F * 0.6) return [is(`${p.M} kg at ${p.V} m/s does not break it`, !m.broke, m.broke)];
      if (F < CFG.HYDRANT_BREAK_F * 2) return [];
      const shut = [
        is('...half way through the water company closing the valve the fountain still runs', m.halfOn, m.halfOn),
        le('...about half open (off)', Math.abs((m.half ?? 9) - 0.5), 0.1),
        is('...and once closed it is dry', m.off, m.off),
      ];
      return [
        is(`${p.M} kg at ${p.V} m/s breaks it off`, m.broke, m.broke),
        ge('...its top thrown up (m)', m.rise, 0.5 * CFG.HYDRANT_LAUNCH_V ** 2 / (2 * CFG.GRAVITY)),
        is('...the standpipe left, with a fountain running', m.stub && m.fount, `${m.stub} ${m.fount}`),
        le('...it costs HYDRANT_COST ($ off)', Math.abs(m.cost - CFG.HYDRANT_COST), 0.5),
        ge('...and the ball goes on past it (m)', m.goes, 0.5),
        ...shut,
      ];
    },
    view: (p) => ({ target: [p.HOW ? -1 : 0, 1.5, 0], dist: 8, yaw: 0.5, pitch: 0.2 }),
  },
  {
    id: 'FM-61', title: 'The saw cuts the bark where the bar goes through it, at any angle', time: 20,
    params: {
      WOOD: P(list('trunk', 'limb'), list('trunk', 'limb'), 'trunk'),
      TILT: P([0, 70], [0, 80], 45, '°'), ROLL: P([-60, 60], [-90, 90], 0, '°'), DEPTH: P([0.3, 0.7], [0.15, 0.9], 0.5),
    },
    async run(env, p) {
      // The real saw (sim/saw.js sawStep) at full throttle, its bar put square across the wood from the side (a
      // 50 cm trunk) or from above (a 20 cm limb), then the plane it cuts in tilted TILT about the bar (a notch's
      // sloping cut at 45-70°) and rolled ROLL about the way it feeds (an oblique cut; 90 = along the grain). It
      // feeds until it is DEPTH of the way through. Every tick, where the bar passes through the skin of bark is
      // noted; at the end each of those places must have no bark drawn over it (model/bark.js, which the view
      // draws with). The last few cm of feed are left out: the chain has not yet reached the wood behind them.
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world;
      let a, C, o, R;
      if (p.WOOD === 'limb') { const m = ctx.limb(3, 0.2, 0); a = new THREE.Vector3(...m.axis); C = new THREE.Vector3(...m.base).addScaledVector(a, 1); o = new THREE.Vector3(0, 1, 0); R = m.R(1); }
      else { const m = ctx.stem(6, 0.5); a = new THREE.Vector3(0, 1, 0); C = new THREE.Vector3(0, 1.85, 0); o = new THREE.Vector3(1, 0, 0); R = m.R(1.85); }
      sim.awards.begin();
      const f0 = o.clone().negate(), b = new THREE.Vector3().crossVectors(a, f0).normalize();
      const f = f0.clone().multiplyScalar(Math.cos(p.TILT * DEG)).addScaledVector(a, -Math.sin(p.TILT * DEG)).normalize();
      b.applyAxisAngle(f, p.ROLL * DEG);
      const Rb = R * 1.075, len = Math.max(CFG.BAR_LEN, CFG.BAR_FIT * 2 * R), half = len / 2;
      // start with the whole bar clear of the bark
      const A = C.clone().addScaledVector(f, -(Rb + 0.03));
      const clear = () => { const r = segDist(A.clone().addScaledVector(b, -half), A.clone().addScaledVector(b, half), C.clone().addScaledVector(a, -2), C.clone().addScaledVector(a, 2)); return r.d > Rb + 0.01; };
      for (let k = 0; k < 200 && !clear(); k++) A.addScaledVector(f, -0.01);
      // how far the bar must feed to be DEPTH of the way across the wood (along the way it feeds)
      const A0 = A.clone(), into = C.clone().sub(A0).dot(f) - Rb / Math.max(0.3, Math.cos(p.TILT * DEG)), target = into + p.DEPTH * 2 * Rb / Math.max(0.3, Math.cos(p.TILT * DEG));
      const pl = { id: 1, body: { translation: () => ({ x: C.x + o.x, y: C.y - CFG.EYE, z: C.z + o.z }) }, input: { pitch: 0, yaw: 0 }, pinchT: 0,
        saw: { on: true, A: A.clone(), b: b.clone(), f: f.clone(), len, sy: 0, sp: 0, stuck: false, cutting: false, prog: new Map(), ropeT: 0 } };
      // the bark skin of the wood near the cut, in world space: (signed distance outside it, its segment, local point)
      // (a place noted in the wood's own coordinates is judged in them: pieces split off keep their parent's, so the
      // place stays on the wood it was on however that wood has moved since)
      const skin = (q, local = false) => {
        let best = null;
        for (const s of w.segs.values()) {
          if (!sim.bodies.get(s.piece)) continue;
          const l = local ? q : sim.segToLocal(s, q), L = segLen(s), ax = segAxis(s), t = ((l[0] - s.a[0]) * ax[0] + (l[1] - s.a[1]) * ax[1] + (l[2] - s.a[2]) * ax[2]) / L;
          if (t < -1e-6 || t > 1 + 1e-6) continue;
          const c = lerp3(s.a, s.b, t), d = Math.hypot(l[0] - c[0], l[1] - c[1], l[2] - c[2]) - 1.075 * (s.r0 + (s.r1 - s.r0) * t);
          if (!best || Math.abs(d) < Math.abs(best.d)) best = { d, s, l, t };
        }
        return best;
      };
      const pts = [];
      let why = null, dep = 0;
      ctx.actions.push(() => {
        if (why) return;
        sawStep(sim, pl, { lt: 1, rt: 1, sy: 0, sp: 0, yaw: 0 }, CFG.TICK, true, null);
        const sw = pl.saw;
        if (!sw.on) { why = 'saw off'; return; }
        dep = sw.A.clone().sub(A0).dot(f);
        if (dep >= target) { why = 'depth'; return; }
        if (sw.stuck) { why = 'pinched'; return; }
        const c0 = sw.A.clone().addScaledVector(sw.b, -half);
        let prev = null;
        for (let k = 0; k <= 200; k++) {
          const q = c0.clone().addScaledVector(sw.b, len * k / 200), sk = skin(q), d = sk ? sk.d : 1;
          // through the skin here (or, a bar along the grain, lying in it)
          if ((prev !== null && (d > 0) !== (prev > 0) && Math.abs(d) < 0.02) || Math.abs(d) < 0.002) pts.push({ l: sk.l, dep });
          prev = d;
        }
      });
      await ctx.run(30, () => !!why);
      // judge each place the bar passed through the bark, as it is now
      const keep = pts.filter((x) => x.dep < dep - Math.min(0.04, 0.3 * Rb));
      let left = 0, n = 0;
      const where = [];
      for (const x of keep) {
        const sk = skin(x.l, true); if (!sk || Math.abs(sk.d) > 0.02) continue;
        const s = sk.s, L = segLen(s), ax = segAxis(s), { u, v } = bundleBasis(ax), c = lerp3(s.a, s.b, sk.t);
        const e = [sk.l[0] - c[0], sk.l[1] - c[1], sk.l[2] - c[2]], ex = e[0] * u[0] + e[1] * u[1] + e[2] * u[2], ey = e[0] * v[0] + e[1] * v[1] + e[2] * v[2], el = Math.hypot(ex, ey) || 1;
        const Ly = layout(s.f.N, s.f.G), own = ownerOf(Ly, ex / el, ey / el), Rf = s.r0 + (s.r1 - s.r0) * sk.t, Rs = 1.075 * Rf;
        const down = [], up = [];
        for (let q = s; down.length < 4;) { const pq = q.parent >= 0 ? w.segs.get(q.parent) : null; if (!pq || pq.piece !== s.piece || w.stemNext(pq.id) !== q.id) break; down.push(q = pq); }
        for (let q = s; up.length < 4;) { const nq = w.segs.get(w.stemNext(q.id)); if (!nq) break; up.push(q = nq); }
        const z = sk.t * L, sp = barkSpans(s, own, L, Rf, ex / el * Rs - Ly.X[own] * Rf, ey / el * Rs - Ly.Y[own] * Rf, [down, up]);
        n++;
        if (sp.some(([lo, hi]) => hi - lo > 1e-6 && z > lo && z < hi)) { left++; if (where.length < 3) where.push(+((Math.atan2(ey, ex) / DEG).toFixed(0))); }
      }
      return { why, depth: +(dep - into).toFixed(3), crossed: n, left, share: n ? +(left / n).toFixed(3) : NaN, at: where, t: +ctx.t.toFixed(2) };
    },
    judge: (m) => [
      ge('the bar went through the bark (places)', m.crossed, 3),
      le('share of those places still under bark', m.share, 0.05),
    ],
    view: (p) => (p.WOOD === 'limb' ? { target: [1, 4.5, 0], dist: 2.5, yaw: -0.5, pitch: 0.3 } : { target: [0, 1.85, 0], dist: 2.5, yaw: 0.6, pitch: 0.2 }),
  },
  {
    id: 'FM-60', title: 'A switched-off G.O.E. goes away on the truck, or is winched into a chipper and chipped part by part onto a gray pile', time: 32,
    params: { WAY: P(list(0, 1), list(0, 1), 0) },
    async run(env, p) {
      // WAY 0: a switched-off G.O.E. dropped lying in the log truck's bed (the truck at (6, 0, 0)), last handled by
      // player 1. WAY 1: player 1 holds a switched-off G.O.E. at a chipper's mouth and presses {interact}
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, pl = sim.players;
      sim.awards.begin();
      const m = { gone: false, t: NaN, prompt: '', gray: false, sticker: null, fullBefore: null, freeAfter: null, hat: null };
      const goe = (at, slot = 0) => { const g = new Goe(sim, slot, 1), b = g.spawn(at); sim.goe.bots.set(b.id, g); pl.setPower(b, false); return b; };
      // three more out, far off: the cap (GOE_MAX 4) is full until he goes
      const others = () => { for (let i = 1; i < CFG.GOE_MAX; i++) goe([-20 - 3 * i, -20], i); m.fullBefore = sim.goe.freeSlot() === -1; };
      if (p.WAY === 0) {
        sim.emit({ t: 'loader', p: [-6, 0.75, -6], q: [0, 0, 0, 1], truck: { p: [6, 0, 0], q: [0, 0, 0, 1] } });
        pl.add(1, 'Tester', 0x3a9be8, [], false, [6, 4]);
        const b = goe([4, 0]);
        b.body.setTranslation({ x: 4, y: 1.8, z: 0 }, true);
        b.body.setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }, true);      // lying down
        b.movedBy = 1; others();
        const t0 = ctx.t;
        m.gone = await ctx.run(8, () => !pl.list.has(b.id));
        m.t = +(ctx.t - t0).toFixed(2);
        m.sticker = w.awards.got.prince ? w.awards.got.prince[1] ?? null : null;
        m.freeAfter = sim.goe.freeSlot();
        return m;
      }
      const pose = sim.chipper.pose({ x: 0, z: 0, yaw: 0 });
      sim.emit({ t: 'chipper', p: pose.p, q: pose.q });
      await ctx.run(0.5);
      const u = sim.chipper.units[0], I = u.infeed(new THREE.Vector3()), c = u.body.translation();
      const out = new THREE.Vector3(I.x - c.x, 0, I.z - c.z).normalize();
      pl.add(1, 'Tester', 0x3a9be8, [], false, [I.x + out.x * 1.6, I.z + out.z * 1.6]);
      const me = pl.list.get(1), b = goe([I.x + out.x * 0.6, I.z + out.z * 0.6]); others();
      const yaw = Math.atan2(out.x, out.z);                         // looking back at the chipper (yaw 0 looks toward -z)
      const inp = { mx: 0, my: 0, yaw, pitch: -0.2, sy: 0, sp: 0, rt: 0, lt: 0, hi: 0, hd: 0, c: { ...me.input.c } };
      ctx.actions.push(() => pl.setInput(1, { ...inp, c: { ...inp.c } }));
      await ctx.run(0.5);
      const bt = b.body.translation();
      me.grab = { bot: b.id, p: pl.botLocal(b, bt), L0: 1.0, prev: 0 };
      await ctx.run(0.5);
      m.prompt = me.prompt || '';
      // wood chips already lying where the chute blows: his gray chips must make a pile of their own beside them
      const D = u.toWorld([CHIP_SHAPE.DISCHARGE[0], -CHIP_SHAPE.BODY_Y, CHIP_SHAPE.DISCHARGE[1]], new THREE.Vector3());
      sim.emit({ t: 'chips', drop: [+D.x.toFixed(2), +D.z.toFixed(2), 0.3] });
      inp.c = { ...inp.c, interact: (inp.c.interact || 0) + 1 };
      const t0 = ctx.t;
      await ctx.run(0.3);
      m.winch = !!u.bots.get(b.id)?.winch;
      // on the winch his power button does nothing, and a person going down does not wake him to help (D175)
      pl.setPower(b, true);
      pl.add(2, 'Hurt', 0xe85a3a, [], false, [I.x + out.x * 4, I.z + out.z * 4 + 2]);
      const p2 = pl.list.get(2); p2.inj = INJ.DOWN; pl.goLimp(p2);
      const parts = [], emit = sim.emit.bind(sim);
      sim.emit = (ev) => { if (ev.t === 'goechip') parts.push([ev.part, +(ctx.t - t0).toFixed(2)]); if (ev.t === 'goechip' && parts.length === 1) m.inAt = +(ctx.t - t0).toFixed(2); return emit(ev); };
      m.gone = await ctx.run(25, () => {
        if (m.rollAt === undefined && u.bots.get(b.id)?.entered) m.rollAt = +(ctx.t - t0).toFixed(2);
        if (pl.list.has(b.id) && pl.isOn(b)) m.woke = true;
        if (u.aux()?.gray) m.gray = true;
        return !pl.list.has(b.id);
      });
      m.t = +(ctx.t - t0).toFixed(2);
      sim.emit = emit;
      m.parts = parts.map((x) => x[0]).join(' ');
      m.apart = new Set(parts.map((x) => x[1])).size;
      const piles = w.chipper.piles.filter((x) => x[2] > 1e-4);
      m.grayV = +piles.filter((x) => grayPile(x)).reduce((v, x) => v + x[2], 0).toFixed(4);
      m.woodV = +piles.filter((x) => !grayPile(x)).reduce((v, x) => v + x[2], 0).toFixed(4);
      m.sticker = w.awards.got.fulfilled ? w.awards.got.fulfilled[1] ?? null : null;
      m.freeAfter = sim.goe.freeSlot();
      await ctx.run(3);
      const hat = [...w.droneBits.values()].find((x) => x.k === 'hat'), hb = hat && [...sim.drones.bits.values()].pop();
      if (hb) { const h = hb.body.translation(); m.hat = +(h.y - sim.groundY(h.x, h.z)).toFixed(2); }
      return m;
    },
    judge: (m, p) => [
      ...(p.WAY === 1 ? [is('the prompt offers {interact}: feed G.O.E.', /feed G\.O\.E\./.test(m.prompt), m.prompt),
        is('the press puts him on the winch', m.winch === true, m.winch),
        is('...where his power button and his rescue routine do nothing (he stays off)', !m.woke, !!m.woke),
        is('his four parts are chipped (legs, torso, arms, head, either end first)', m.parts && m.parts.split(' ').length === 4, m.parts),
        ge('...one at a time (distinct moments)', m.apart, 3),
        is('gray flakes out of the chute', !!m.gray, !!m.gray),
        ge('gray chips lie on a pile of their own (m3)', m.grayV, CFG.CHIP_BOT_V * 0.99), le('...apart from the wood chips there, which are just as they were (m3)', Math.abs(m.woodV - 0.3), 1e-4),
        le('his hard hat came out and lies on the ground (its middle above it, m)', m.hat ?? NaN, 0.3)] : []),
      is('with GOE_MAX out, the printer had no slot before', m.fullBefore === true, m.fullBefore),
      is('...and has his slot free after', m.freeAfter === 0, m.freeAfter),
      is('he is gone from the game', m.gone, m.gone),
      p.WAY === 0 ? le('...after lying still in the bed TRUCK_TAKE_T (s, give or take)', m.t, CFG.TRUCK_TAKE_T + 1.5) : le('...winched in and chipped within (s)', m.t, 20),
      is(`player 1 got the ${p.WAY === 0 ? 'Good night, sweet prince' : 'Purpose Fulfilled'} sticker`, m.sticker === 0, m.sticker),
    ],
    view: (p) => (p.WAY === 0 ? { target: [4, 1.5, 0], dist: 9, yaw: 0.7, pitch: 0.4 } : { target: [0, 1, 0], dist: 7, yaw: 0.7, pitch: 0.35 }),
  },
  {
    id: 'FM-63', title: 'Handed to any G.O.E., wood and G.O.E.s go into the chipper and a downed person is set down by it and helped', time: 60,
    params: { WHAT: P(list(0, 1, 2), list(0, 1, 2), 0), KNOCK: P(list(0, 1), list(0, 1), 0) },
    async run(env, p) {
      // KNOCK 1: 1 s after he takes it, it is torn out of his hands and thrown 2 m aside; he must pick it up again (D179).
      // A chipper at the origin; player 2's G.O.E. stands 8 m out from its mouth, player 2 beside him. Player 1
      // (not his owner) stands 1.5 m further out holding WHAT (0: a loose round, 1: a switched-off G.O.E., 2: a person
      // DOWN), looks at him and presses {interact}. Every press goes through the input, as a client's would.
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, pl = sim.players;
      const pose = sim.chipper.pose({ x: 0, z: 0, yaw: 0 });
      sim.emit({ t: 'chipper', p: pose.p, q: pose.q });
      await ctx.run(0.5);
      const u = sim.chipper.units[0], I = u.infeed(new THREE.Vector3()), c = u.body.translation();
      const out = new THREE.Vector3(I.x - c.x, 0, I.z - c.z).normalize(), side = new THREE.Vector3(-out.z, 0, out.x);
      const at = (d, s = 0) => [I.x + out.x * d + side.x * s, I.z + out.z * d + side.z * s];
      pl.add(2, 'Owner', 0xe8c83a, [], false, at(8, 2.5));
      const goe = (xz, slot, owner) => { const g = new Goe(sim, slot, owner), b = g.spawn(xz); sim.goe.bots.set(b.id, g); return { g, b }; };
      const { g, b } = goe(at(8), 0, 2);
      pl.add(1, 'Tester', 0x3a9be8, [], false, at(9.5));
      const me = pl.list.get(1);
      let held = null, piece = null;
      if (p.WHAT === 0) {
        const q = at(9.5, 1.0), R = 0.15, L = 1.0;
        const [seg] = ctx.plant([{ parent: -1, a: [q[0] - side.x * L / 2, R + 0.01, q[1] - side.z * L / 2], b: [q[0] + side.x * L / 2, R + 0.01, q[1] + side.z * L / 2], r0: R, r1: R * 0.97 }]);
        sim.emit({ t: 'split', seg, at: 0, newPiece: w.newId() });
        piece = w.segs.get(seg).piece;
        // INV-3 judges free fall: wood in someone's hands is moved by their arms (a walk's jerk on a light round), so
        // while held it is judged as though it fell from 0.5 m above where it is (as in the loader's tests)
        ctx.hooks.push(() => { const bd = sim.bodies.get(piece); if (bd && (me.grab || b.grab)) ctx.h0.set(piece, Math.max(ctx.h0.get(piece) || 0, bd.worldCom().y + 0.5)); });
        await ctx.run(0.3);
        const sp = w.segs.get(seg), wp = sim.segToWorld(sp, sp.a, new THREE.Vector3());
        me.grab = { seg, p: [...sp.a], L0: Math.max(0.2, pl.hands(me, new THREE.Vector3()).distanceTo(wp)), prev: 0 };
      } else if (p.WHAT === 1) {
        held = goe(at(9.5, 1.2), 1, 2).b; pl.setPower(held, false);
        await ctx.run(1.5);                                        // (toppled over by now)
        const hc = held.body.translation();
        me.grab = { bot: held.id, p: [0, 0, 0], L0: Math.max(0.2, pl.hands(me, new THREE.Vector3()).distanceTo(new THREE.Vector3(hc.x, hc.y, hc.z))), prev: 0 };
      } else {
        pl.add(3, 'Hurt', 0xe85a3a, [], false, at(9.5, 1.2));
        held = pl.list.get(3); held.inj = INJ.DOWN; pl.goLimp(held);
        await ctx.run(0.3);                                        // (before the G.O.E. has gone for a salad)
        const hc = held.body.translation();
        me.grab = { bot: held.id, p: [0, 0, 0], L0: Math.max(0.2, pl.hands(me, new THREE.Vector3()).distanceTo(new THREE.Vector3(hc.x, hc.y, hc.z))), prev: 0 };
      }
      // look at the G.O.E.'s chest
      const m = { prompt: '', took: false, fed: false, t: NaN, setDown: NaN, healed: false, inj: null };
      const look = () => {
        const e = me.body.translation(), t = b.body.translation(), dx = t.x - e.x, dz = t.z - e.z;
        return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(t.y + 0.2 - e.y - CFG.EYE, Math.hypot(dx, dz)) };
      };
      const inp = { mx: 0, my: 0, ...look(), sy: 0, sp: 0, rt: 0, lt: 0, hi: 0, hd: 0, c: { ...me.input.c } };
      ctx.actions.push(() => pl.setInput(1, { ...inp, c: { ...inp.c } }));
      await ctx.run(0.1);
      Object.assign(inp, look());
      await ctx.run(0.1);
      m.prompt = me.prompt || '';
      inp.c = { ...inp.c, interact: (inp.c.interact || 0) + 1 };
      await ctx.run(0.2);
      m.took = !!b.grab && !me.grab;
      const t0 = ctx.t;
      if (p.KNOCK && m.took) {
        await ctx.run(1);
        b.grab = null;
        const bd = held ? held.body : sim.bodies.get(piece), v = bd.linvel();
        bd.setLinvel({ x: v.x + side.x * 2.5, y: v.y + 1, z: v.z + side.z * 2.5 }, true);
        m.knocked = true;
        m.regrabbed = await ctx.run(15, () => !!b.grab);
      }
      const R = u.toWorld(CHIP_SHAPE.RACK.c, new THREE.Vector3());
      m.done = await ctx.run(45, () => {
        if (p.WHAT === 0) { if (u.feeding.has(piece)) m.fed = true; return (m.chipped = !w.pieces.has(piece)); }
        if (p.WHAT === 1) return (m.fed = !!u.bots.get(held.id));
        if (Number.isNaN(m.setDown) && m.took && !b.grab) { const h = held.body.translation(); m.setDown = +Math.hypot(h.x - R.x, h.z - R.z).toFixed(2); }
        return (m.healed = held.inj < INJ.DOWN);
      });
      m.t = +(ctx.t - t0).toFixed(2);
      m.inj = held ? held.inj : null;
      return m;
    },
    judge: (m, p) => [
      is('the prompt offers {interact}: hand to G.O.E. (a G.O.E. that is not player 1\'s)', /hand to G\.O\.E\./.test(m.prompt), m.prompt),
      is('the press puts it in his hands, out of player 1\'s', m.took, m.took),
      ...(p.WHAT === 2 ? [le('he sets them down by the chipper\'s salad rack (m from it)', m.setDown, 3),
        is('...and gives them a salad: up again', m.healed, m.inj)]
        : [is(p.WHAT === 0 ? 'he feeds the round into the chipper' : 'he puts the G.O.E. on the chipper\'s winch', m.fed, m.fed),
          ...(p.WHAT === 0 ? [is('...and it is chipped', m.chipped, m.chipped)] : [])]),
      ...(p.KNOCK ? [is('knocked out of his hands, he picked it up again', m.regrabbed, m.regrabbed)] : []),
      le('...within (s)', m.t, 40),
    ],
    view: () => ({ target: [-6, 1, 0], dist: 12, yaw: 0.9, pitch: 0.5 }),
  },
  {
    id: 'FM-62', title: 'A crashed drone\'s pieces carry on the way it was going', time: 4,
    params: { V: P([6, 15], [0, 30], 8, 'm/s'), DIR: P([0, 360], [0, 360], 30, '°') },
    async run(env, p) {
      // two pilots, 30 m apart; player 2's drone hovers parked 6 m up, player 1's flies level at V along DIR straight
      // into it (each sending its pose and velocity as the pilot's machine does): both break (D153). 0.1 s on (the pieces
      // have knocked into each other, and not yet reached the ground), the momentum of all the pieces of both, per kg:
      // the flying drone's, shared between the two drones' worth of pieces (each piece's own burst out is random)
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, pl = sim.players;
      pl.add(1, 'A', 0x3a9be8, [], false, [-15, 0]); pl.add(2, 'B', 0xe83a3a, [], false, [15, 0]);
      await ctx.run(0.5);
      for (const id of [1, 2]) sim.drones.launch(pl.list.get(id));
      await ctx.run(0.1);
      const a = p.DIR * DEG, u = [Math.cos(a), 0, Math.sin(a)], y = sim.groundY(0, 0) + 6, x0 = -2;
      const send = (id, P, v, parked) => { const q = pl.list.get(id); pl.setInput(id, { ...q.input, dr: [...P, 0, 0, 0, parked, ...v] }); };
      const m = { broke: false, t: NaN, along: null, across: null, n: 0 };
      const t0 = ctx.t;
      ctx.actions.push(() => {
        const k = x0 + p.V * (ctx.t - t0);
        if (w.drones.has(1)) send(1, [u[0] * k, y, u[2] * k], u.map((c) => c * p.V), 0);
        if (w.drones.has(2)) send(2, [0, y, 0], [0, 0, 0], 1);
      });
      m.broke = await ctx.run(2, () => !w.drones.has(1) && !w.drones.has(2));
      m.t = +(ctx.t - t0).toFixed(2);
      await ctx.run(0.1);
      const s = [0, 0, 0]; let M = 0;
      for (const id of w.droneBits.keys()) { const body = sim.drones.body(id); if (!body) continue; const v = body.linvel(), k = body.mass(); s[0] += v.x * k; s[2] += v.z * k; M += k; m.n++; }
      if (M > 0) { m.along = +((s[0] * u[0] + s[2] * u[2]) / M).toFixed(2); m.across = +((s[2] * u[0] - s[0] * u[2]) / M).toFixed(2); }
      return m;
    },
    // BURST: the most the pieces' random burst out (up to 3 m/s, the body most of the weight) can add per kg of both drones
    judge: (m, p) => [
      is('both drones broke', m.broke, m.t),
      is('their pieces are loose', m.n === 2 * DRONE_BITS.length, m.n),
      ge('the pieces carry on along its flight (m/s: momentum per kg of both drones, half V expected)', m.along ?? NaN, p.V / 2 - BURST),
      le('...and no more than that', m.along ?? NaN, p.V / 2 + BURST),
      le('...and not off to one side (m/s)', Math.abs(m.across ?? NaN), BURST),
    ],
    view: () => ({ target: [0, 5, 0], dist: 8, yaw: 0.6, pitch: 0.3 }),
  },
  {
    id: 'FM-40', title: 'A generated tree stands up', time: 30, exploreN: 2000, seed: TREE_SEED,
    params: TREE_PARAMS, fix: fixTree,
    maps: [['TREE_HEIGHT', 'TREE_DIAMETER'], ['BRANCH_DENSITY', 'BRANCH_LENGTH'], ['MOR', 'DENSITY']],
    async run(env) { const info = await standUp(env, 30); return treeMetrics(info); },
    judge: (m) => [is('grade is stable', m.grade === 'stable', m.grade), le('U < 0.7 at 10 s', m.at10 ? m.at10.U : NaN, 0.7), is('SEG_CAP not hit', !m.capHit, m.segs)],
    view: (p) => ({ target: [0, p.TREE_HEIGHT * 0.55, 0], dist: p.TREE_HEIGHT * 1.6, yaw: -0.8, pitch: 0.25 }),
  },
  {
    id: 'FM-41', title: 'A generated tree can be climbed', time: 120, seed: TREE_SEED,
    params: TREE_PARAMS, fix: fixTree,
    async run(env) {
      const info = await standUp(env, 10), base = treeMetrics(info), ctx = info.ctx, w = ctx.world;
      if (base.grade !== 'stable') return { skip: `tree graded ${base.grade} before loading`, grade: base.grade };
      const limbs = [];
      for (const id of info.ids) { const s = w.segs.get(id); if (s && info.trunk.has(s.parent) && !info.trunk.has(id)) limbs.push(id); }
      const F = CFG.P_MASS * CFG.GRAVITY * CFG.CLIMB_BOUNCE, out = [];
      for (const root of limbs) {
        if (!w.segs.has(root) || !w.pieces.get(w.segs.get(root).piece)?.fixed) continue;
        const chain = [root]; for (;;) { const k = w.kids(chain[chain.length - 1]).find((x) => x === chain[chain.length - 1] + 1); if (k === undefined) break; chain.push(k); }
        const len = chain.reduce((a, id) => a + segLen(w.segs.get(id)), 0);
        let acc = 0, at = null;
        for (const id of chain) { const s = w.segs.get(id), l = segLen(s); if (acc + l >= len * 2 / 3) { at = { s, p: lerp3(s.a, s.b, (len * 2 / 3 - acc) / l) }; break; } acc += l; }
        const sub = new Set(w.subtree(root)), from = ctx.splits.length;
        const load = ctx.addLoadAt(() => (w.segs.has(at.s.id) ? at : null), () => [0, -F, 0]);
        let U = 0; const hook = (c) => { U = Math.max(U, c.worstU().U); }; ctx.hooks.push(hook);
        await ctx.run(3);
        load.on = false; ctx.hooks = ctx.hooks.filter((h) => h !== hook);
        const live = ctx.splits.slice(from).some((sp) => sub.has(sp.seg));
        // D159: a limb may go live under a climber (ZONE_AT 0.5); once they are off it, it must be rigid wood again
        await ctx.run(live ? 2 + CFG.ZONE_BACK_TIME : 1);
        const back = !!w.pieces.get(w.segs.get(root)?.piece)?.fixed;
        out.push({ seg: root, diam: +(2 * w.segs.get(root).r0).toFixed(3), U: +U.toFixed(3), live, back });
      }
      const thick = out.filter((l) => l.diam >= 0.12), thin = out.filter((l) => l.diam < 0.12);
      return { limbs: out, thickLive: thick.filter((l) => l.live).length, thickLoose: thick.filter((l) => !l.back).length,
        thinLiveFrac: thin.length ? thin.filter((l) => l.live).length / thin.length : 0 };
    },
    judge: (m) => [is('no limb >= 0.12 m is left loose or broken by a climber', m.thickLoose === 0, m.thickLoose)],
    view: (p) => ({ target: [0, p.TREE_HEIGHT * 0.55, 0], dist: p.TREE_HEIGHT * 1.6, yaw: -0.8, pitch: 0.25 }),
  },
  {
    id: 'FM-42', title: 'Generator output is well formed', time: 0, seed: TREE_SEED,
    params: TREE_PARAMS, fix: fixTree,
    async run() {
      let n = 0;
      const segs = generateTree(CFG.TREE_SEED, () => ++n), again = (() => { let k = 0; return generateTree(CFG.TREE_SEED, () => ++k); })();
      const pos = new Map(segs.map((s, i) => [s.id, i]));
      let order = true, roots = 0, radii = true, lengths = true, grids = true, maxSub = 0;
      const kids = new Map();
      for (const [i, s] of segs.entries()) {
        if (s.parent < 0) roots++; else { if (!(pos.get(s.parent) < i)) order = false; let k = kids.get(s.parent); if (!k) kids.set(s.parent, k = []); k.push(s.id); }
        if (!(s.r0 > 0 && s.r1 > 0)) radii = false;
        if (!(Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]) > 0.05)) lengths = false;
        if (!(s.N % 2 === 1 && s.N >= 3 && s.N <= CFG.GRID_MAX && s.N === gridFor(s.r0))) grids = false;
      }
      const trunk = new Set(trunkOf(segs).map((s) => s.id));
      const size = (id) => { let c = 1; for (const k of kids.get(id) || []) c += size(k); return c; };
      for (const s of segs) if (trunk.has(s.parent) && !trunk.has(s.id)) maxSub = Math.max(maxSub, size(s.id));
      return { segs: segs.length, order, roots, radii, lengths, grids, capOk: segs.length <= CFG.SEG_CAP + maxSub, deterministic: JSON.stringify(segs) === JSON.stringify(again) };
    },
    judge: (m) => [
      is('parents come before children and exist', m.order), is('exactly one root', m.roots === 1, m.roots), is('every r0, r1 > 0', m.radii),
      is('every segment longer than 5 cm', m.lengths), is('N odd, 3 <= N <= GRID_MAX, = gridFor(r0)', m.grids), is('segment count <= SEG_CAP + one limb', m.capOk, m.segs),
      is('same seed and settings give the same segments', m.deterministic),
    ],
  },

  // ---------- one shape for wood (step 4, D200) ----------
  {
    id: 'FM-70', title: 'Wood collides where it is drawn: nothing passes through wood you can see, nothing rests on wood that is not there', time: 3,
    params: {
      SHAPE: P(list('whole', 'notch', 'kerf', 'slab', 'collar'), list('whole', 'notch', 'kerf', 'slab', 'collar'), 'notch'),
      D: P([0.2, 0.6], [0.08, 0.9], 0.4, 'm'),
    },
    async run(env, p) {
      // Rays from outside the wood in toward its axis, all round it and along the stretch the cut or union is in,
      // against the wood's colliders. Where each should stop is where the wood is drawn: for a stem, the first
      // fibre still there along the ray (model/bark.js fibreSpans; one in the outer ring wears bark, 1.075 x its
      // radius); at a union, the bark's collar flare (model/shape.js collarOf, as view/wood.js draws it).
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, SKIN = 1.075;
      const tanA = Math.tan(55 * DEG), dN = [1, 0, 0];
      let m, h0, h1, R, branch = null;
      if (p.SHAPE === 'collar') {
        m = ctx.limb(2, p.D, 0.35, 0.6); R = p.D / 2;
        branch = m.segs()[0].s;
        h0 = 0; h1 = 0.75 * p.D + 2.5 * R;
      } else {
        m = ctx.stem(4, p.D, 0, 0, 0.9); const hc = 1.2; R = m.R(hc);
        h0 = hc - 0.25; h1 = hc + 0.25;
        // a notch and a kerf with the real saw, so their faces are the planes it cut in (as in play)
        const bz = new THREE.Vector3(0, 0, 1), Rb = 1.075 * R;
        if (p.SHAPE === 'notch') {
          const qA = R - 0.3 * p.D, fl = new THREE.Vector3(-1, 0, 0), ft = new THREE.Vector3(-Math.cos(55 * DEG), -Math.sin(55 * DEG), 0);
          await sawFeed(ctx, new THREE.Vector3(Rb + 0.05, hc, 0), fl, bz, Rb + 0.05 - qA);
          const dt = (Rb - qA) / Math.cos(55 * DEG) + 0.05;
          await sawFeed(ctx, new THREE.Vector3(qA, hc, 0).addScaledVector(ft, -dt), ft, bz, dt);
          h1 = hc + 0.3 * p.D * tanA + 0.2;
        }
        if (p.SHAPE === 'kerf') await sawFeed(ctx, new THREE.Vector3(Rb + 0.05, hc, 0), new THREE.Vector3(-1, 0, 0), bz, Rb + 0.05 + 0.2 * R);
        // a slab sawn off one side along the grain, 20 cm long
        if (p.SHAPE === 'slab') m.cut((ov) => (dot(ov, dN) > 0.6 ? [hc, hc + 0.2] : null));
      }
      await ctx.run(0.5);
      const wood = (c) => sim.colSeg.has(c.handle);
      const plain = (x) => {
        let d = Infinity;
        for (const s of w.segs.values()) {
          const ab = sub(s.b, s.a), l2 = dot(ab, ab) || 1e-9, t0 = dot(sub(x, s.a), ab) / l2, t = Math.min(1, Math.max(0, t0));
          // (no round end where the wood simply stops: the stub's sawn-off base, a tip)
          if ((t0 < 0 && s.parent < 0) || (t0 > 1 && ![...w.segs.values()].some((c) => c.parent === s.id))) continue;
          d = Math.min(d, Math.hypot(x[0] - s.a[0] - ab[0] * t, x[1] - s.a[1] - ab[1] * t, x[2] - s.a[2] - ab[2] * t) - SKIN * (s.r0 + (s.r1 - s.r0) * t));
        }
        return d;
      };
      const col = branch ? collarOf(w, branch) : null;
      // the bark's surface at the union: the collar's flare, else the plain skin
      const barkF = (x) => Math.min(col ? col.F(x) : Infinity, plain(x));
      // is x in the wood as it is drawn? (the collar's flare or the plain skin at a union; else the stem's fibres)
      const drawn = (x) => {
        if (branch) return barkF(x) < 0;
        const hh = dot(sub(x, m.base), m.axis);
        if (hh < 0 || hh > m.length) return false;
        const e = m.segAt(hh), s = e.s, z = hh - e.h0, Rz = s.r0 + (s.r1 - s.r0) * z / e.L, { u, v } = bundleBasis(segAxis(s)), c = lerp3(s.a, s.b, z / e.L), o = sub(x, c);
        const X = dot(o, u) / Rz, Y = dot(o, v) / Rz, rr = Math.hypot(X, Y), f = s.f, Ly = layout(f.N, f.G);
        if (rr > SKIN) return false;
        let best = -1, bd = Infinity;
        for (let i = 0; i < Ly.n; i++) { const dd = (Ly.X[i] - X) ** 2 + (Ly.Y[i] - Y) ** 2; if (dd < bd) { bd = dd; best = i; } }
        if (rr > 1 && Ly.ring[best] !== Ly.M - 1) return false;
        return fibreSpans(s, best, e.L).some(([a, b]) => a <= z + 1e-4 && b >= z - 1e-4);
      };
      // the distance from x to the nearest point where test(point) holds, within tol (else tol + 1)
      const near = (x, test) => {
        let best = tol + 1;
        const st = tol / 4;
        for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) for (let k = -4; k <= 4; k++) {
          const r = Math.hypot(i, j, k) * st;
          if (r > tol || r >= best) continue;
          if (test([x[0] + i * st, x[1] + j * st, x[2] + k * st])) best = r;
        }
        return best;
      };
      // where a ray in from o along -d first meets a wood collider: stepped and halved on Rapier's point test (its ray
      // cast reports a flat hull, as a cut face leaves, up to a centimetre beyond where its point test ends it)
      const inWood = (x) => { let hit = false; sim.rapier.intersectionsWithPoint(x, () => { hit = true; return false; }, undefined, undefined, undefined, undefined, wood); return hit; };
      const solidAlong = (o, d, len) => {
        const P = (t) => ({ x: o.x - d[0] * t, y: o.y - d[1] * t, z: o.z - d[2] * t });
        let t = 0;
        for (; t < len; t += 0.008) if (inWood(P(t))) break;
        if (t >= len) return len;
        let t0 = Math.max(0, t - 0.008), t1 = t;
        for (let k = 0; k < 6; k++) { const tm = (t0 + t1) / 2; if (inWood(P(tm))) t1 = tm; else t0 = tm; }
        return t1;
      };
      // (the plan's 8 % of the radius, or the drawn wood's own grain: a fibre's cell, corner to corner)
      const N0 = m.segAt((h0 + h1) / 2).s.f.N, errs = [], tol = Math.max(0.08 * R, Math.SQRT2 * 2 * R / N0);
      let worstIn = 0, worstOut = 0, nIn = 0, nOut = 0, n = 0;
      // (between the cut planes, not on them: on a cut face itself the wood is both there and not)
      for (let h = h0 + 0.005; h <= h1 + 1e-9; h += 0.01) {
        for (let k = 0; k < 24; k++) {
          const ang = (k + 0.5) / 24 * Math.PI * 2;
          let q, d, rv = null;
          const ax = m.axis, e = m.segAt(h), s = e.s, z = Math.min(e.L, Math.max(0, h - e.h0)), { u, v } = bundleBasis(segAxis(s));
          d = [u[0] * Math.cos(ang) + v[0] * Math.sin(ang), u[1] * Math.cos(ang) + v[1] * Math.sin(ang), u[2] * Math.cos(ang) + v[2] * Math.sin(ang)];
          const c0 = lerp3(s.a, s.b, z / e.L);
          q = c0;
          if (branch) {
            // the bark's surface along the ray: the collar's flare where there is one, else the plain skin
            const F = barkF;
            const far = 3 * R + 0.5;
            // (a ray that starts inside other wood, the stub below, is no test of this union)
            if (F([q[0] + d[0] * far, q[1] + d[1] * far, q[2] + d[2] * far]) < 0.01) continue;
            for (let r = far; r > -far; r -= 0.002) { if (F([q[0] + d[0] * r, q[1] + d[1] * r, q[2] + d[2] * r]) < 0) { rv = r; break; } }
          } else {
            const f = s.f, Ly = layout(f.N, f.G), Rz = s.r0 + (s.r1 - s.r0) * z / e.L, dx = Math.cos(ang), dy = Math.sin(ang);
            for (let r = 1; r > -1; r -= 0.004) {
              const x = r * dx, y = r * dy;
              let best = -1, bd = Infinity;
              for (let i = 0; i < Ly.n; i++) { const dd = (Ly.X[i] - x) ** 2 + (Ly.Y[i] - y) ** 2; if (dd < bd) { bd = dd; best = i; } }
              if (fibreSpans(s, best, e.L).some(([a, b]) => a <= z + 1e-4 && b >= z - 1e-4)) { rv = (Ly.ring[best] === Ly.M - 1 && r > 0 ? SKIN : r) * Rz; break; }
            }
          }
          if (rv === null) continue;
          const far = 3 * R + 0.5, o = { x: q[0] + d[0] * far, y: q[1] + d[1] * far, z: q[2] + d[2] * far };
          const rc = far - solidAlong(o, d, 2 * far);
          // how far off, the shortest way: a ray that grazes a sloped face meets a collider standing a few millimetres
          // proud of it centimetres along the ray (only worked out where the ray says it is off by more than tol)
          let err = rc - rv;
          const P = (r) => [q[0] + d[0] * r, q[1] + d[1] * r, q[2] + d[2] * r];
          if (err > tol) err = Math.min(err, near(P(rc - 0.002), drawn));
          else if (-err > tol) err = -Math.min(-err, near(P(rv - 0.002), (x) => inWood({ x: x[0], y: x[1], z: x[2] })));
          n++;
          if (-err > worstIn) worstIn = -err;
          if (err > worstOut) worstOut = err;
          if (-err > tol) nIn++;
          if (err > tol) nOut++;
          errs.push(err);
        }
      }
      return { n, tol: +tol.toFixed(4), worstIn: +worstIn.toFixed(4), worstOut: +worstOut.toFixed(4), nIn, nOut, cols: [...w.segs.values()].reduce((a, s) => a + sim.colsOf(s.id).length, 0) };
    },
    judge: (m) => [
      ge('rays checked', m.n, 100),
      le('nothing passes through wood you can see: deepest a collider sits inside the drawn wood (m)', m.worstIn, m.tol),
      le('nothing rests on wood that is not there: furthest a collider stands out from the drawn wood (m)', m.worstOut, m.tol),
    ],
    view: (p) => ({ target: [0, 1.2, 0], dist: 2 + p.D * 3, yaw: 0.6, pitch: 0.2 }),
  },
  {
    id: 'FM-71', title: 'A log with a flat sawn along it rolls down a slope onto its flat and stops there', time: 16,
    params: {
      SLOPE: P([5, 15], [3, 30], 12, '°'), D: P([0.2, 0.5], [0.1, 0.8], 0.35, 'm'),
      DEPTH: P([0.35, 0.6], [0.15, 0.8], 0.4, '× R'), START: P([-45, 45], [-90, 90], 30, '°'),
    },
    async run(env, p) {
      // A 2 m log lies across a ramp (fixed, friction 0.8) with a slab sawn off one side all along it, DEPTH of
      // the way in to the axis, the flat facing START round from straight down the ramp's normal. Let go, it rolls
      // until the flat comes round to the ramp, and stops on it (it tips off a flat only past the angle the
      // flat's edge makes with the axis, acos(1 - DEPTH): 66° at 0.6). Before (D197) it collided as a whole round
      // log and rolled on for ever. (Kept to gentler slopes and flats starting within 90° of the ramp: on a steep
      // slope a log whose flat is uphill of where it touches rolls the long way round to it, and with a turn's speed
      // behind it a shallow flat does not stop it, as it would not stop a real one.)
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, R = p.D / 2, th = p.SLOPE * DEG;
      const nrm = [Math.sin(th), Math.cos(th), 0];
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -th);
      // (the ramp's top passes through (0, Y0, 0), high enough that its lower end is clear of the flat ground)
      // (and long enough downhill, 60 m, that a log that does not stop on its first pass is not caught by the flat
      // ground past its end)
      const Y0 = 30;
      sim.rapier.createCollider(sim.R.ColliderDesc.cuboid(70, 0.5, 4).setTranslation(-0.5 * nrm[0] + 60 * nrm[1], Y0 - 0.5 * nrm[1] - 60 * nrm[0], 0).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setFriction(0.8));
      const c = [nrm[0] * (1.075 * R + 0.01), Y0 + nrm[1] * (1.075 * R + 0.01), 0];
      const ids = ctx.plant([{ parent: -1, a: [c[0], c[1], -1.1], b: [c[0], c[1], -1], r0: R, r1: R },
        { parent: 0, a: [c[0], c[1], -1], b: [c[0], c[1], 0], r0: R, r1: R }, { parent: 1, a: [c[0], c[1], 0], b: [c[0], c[1], 1], r0: R, r1: R }]);
      const segs = ids.slice(1).map((id) => w.segs.get(id));
      // the flat's outward direction: START round from -nrm, about the log's axis (+z)
      const st = p.START * DEG, flat = [-nrm[0] * Math.cos(st) + nrm[1] * Math.sin(st), -nrm[1] * Math.cos(st) - nrm[0] * Math.sin(st), 0];
      for (const s of segs) {
        const Ly = layout(s.f.N, s.f.G), { u, v } = bundleBasis([0, 0, 1]), du = dot(u, flat), dv = dot(v, flat), L = segLen(s), i2 = [], z2 = [];
        for (let i = 0; i < Ly.n; i++) if (Ly.X[i] * du + Ly.Y[i] * dv > 1 - p.DEPTH) { i2.push(i, i); z2.push(0, L); }
        if (i2.length) sim.emit({ t: 'cut', seg: s.id, i: i2, z: z2 });
      }
      sim.emit({ t: 'split', seg: ids[1], at: 0, newPiece: w.newId() });
      sim.emit({ t: 'rmpiece', piece: w.segs.get(ids[0]).piece });
      sim.outbox.length = 0;
      const piece = segs[0].piece, body = () => sim.bodies.get(piece);
      body().wakeUp();
      const x0 = body().worldCom().x;
      let still = null;
      ctx.hooks.push((cx) => {
        const b = body(); if (!b) return;
        const vl = b.linvel(), av = b.angvel(), sp = Math.hypot(vl.x, vl.y, vl.z) + R * Math.hypot(av.x, av.y, av.z);
        if (sp < 0.03) { if (still === null) still = cx.t; } else still = null;
      });
      await ctx.run(15, (cx) => still !== null && cx.t - still > 1.5);
      const b = body(), rq = b.rotation(), fq = new THREE.Vector3(...flat).applyQuaternion(new THREE.Quaternion(rq.x, rq.y, rq.z, rq.w));
      const facing = Math.acos(Math.max(-1, Math.min(1, -(fq.x * nrm[0] + fq.y * nrm[1] + fq.z * nrm[2])))) / DEG;
      const vl = b.linvel();
      return { rolled: +((b.worldCom().x - x0) / Math.cos(th)).toFixed(3), stopped: still !== null, facing: +facing.toFixed(1), speed: +Math.hypot(vl.x, vl.y, vl.z).toFixed(3),
        edge: +(Math.acos(1 - p.DEPTH) / DEG).toFixed(1), slope: p.SLOPE };
    },
    judge: (m) => [
      is('comes to rest', m.stopped, m.speed),
      le('rests on its flat: the flat faces the slope within 20°', m.facing, 20),
    ],
    view: (p) => ({ target: [2, 0, 0], dist: 7, yaw: 0, pitch: 0.3 }),
  },
  {
    id: 'FM-72', title: 'A limb loaded to breaking gives way just outside its collar; with its collar cut away, at the union and sooner', time: 40,
    params: { L: P([1.5, 3], [1, 5], 2, 'm'), D: P([0.08, 0.2], [0.05, 0.35], 0.12, 'm'), ANGLE: P([-20, 30], [-45, 60], 0, '°') },
    async run(env, p) {
      // A limb of even thickness (so without the union's grain it is weakest right at the union) on a stub 1.5 x
      // as thick, a weight at its tip ramped up over 20 s, twice: as grown, and with every tail of its grain cut
      // where it leaves the limb (a flush cut into the collar that leaves the limb on: model/grain.js, D199).
      const go = async (cutTails) => {
        const ctx = await env.ctx(), sim = ctx.sim, m = ctx.limb(p.L, p.D, p.ANGLE * DEG, 1);
        const s0 = m.segs()[0].s;
        if (cutTails) { const n = s0.f.n; sim.emit({ t: 'tail', seg: s0.id, i: [...Array(n).keys()], d: new Array(n).fill(0) }); sim.outbox.length = 0; }
        const Pmax = 6 * Math.max(50, limbYield(p.L, p.D)), t0 = ctx.t, Pof = (c) => Pmax * Math.min(1, (c.t - t0) / 20);
        ctx.addLoad(m, p.L, (c) => [0, -Pof(c), 0], { weight: true });
        let first = null;
        const was = new Map([...m.segs(), ...m.stub.segs()].map((x) => [x.s.id, { h0: x.h0, L: x.L }])), limb = new Set(m.segs().map((x) => x.s.id));
        ctx.hooks.push((c) => {
          if (first || !c.splits.length) return;
          // (where along the segment as it was before it split: the split has shortened it since)
          const sp = c.splits[0], e = was.get(sp.seg);
          first = { P: Pof(c), at: e ? e.h0 + sp.at * e.L : null, onLimb: limb.has(sp.seg) };
        });
        await ctx.run(22, () => first !== null);
        return { first, k: junctionStrength(ctx.world, s0) };
      };
      const a = await go(false), b = await go(true);
      // the collar: the parent's bark, and the flare past it (its fillet is 0.8 of the limb's bark radius, model/shape.js)
      const collar = 1.075 * (0.75 * p.D / 2) + 0.8 * 1.075 * p.D / 2;
      return { collar: +collar.toFixed(3), k: +a.k.toFixed(2), kCut: +b.k.toFixed(2),
        at: a.first && a.first.onLimb ? +a.first.at.toFixed(3) : null, P: a.first ? +a.first.P.toFixed(0) : null,
        atCut: b.first && b.first.onLimb ? +b.first.at.toFixed(3) : null, Pcut: b.first ? +b.first.P.toFixed(0) : null };
    },
    judge: (m) => [
      is('as grown, it gives way', m.P !== null && m.at !== null, m.P),
      ge('as grown, it gives way outside its collar (m out from the stub axis)', m.at ?? NaN, m.collar),
      is('collar cut, it gives way at the union (within its collar)', m.atCut !== null && m.atCut < m.collar, m.atCut),
      le('collar cut, it gives way at a lower load (x as grown)', m.Pcut !== null && m.P ? m.Pcut / m.P : NaN, 0.95),
    ],
    view: (p) => ({ target: [p.L / 2, p.L + 1, 0], dist: p.L * 1.6 + 1, yaw: 0, pitch: 0.1 }),
  },
  {
    id: 'FM-73', title: 'A tight fork of two near-equal stems (included bark) splits at the fork, sooner than a wide fork', time: 50,
    params: { D: P([0.12, 0.3], [0.06, 0.5], 0.18, 'm'), TIGHT: P([10, 22], [4, 25], 16, '°'), WIDE: P([50, 80], [40, 100], 60, '°') },
    async run(env, p) {
      // A rooted stub 1.25 x as thick, two stems 2 m long from its top, the same size, the angle between them TIGHT
      // (under INCLUDED_ANGLE: bark is trapped between them) or WIDE. Ropes at their tips pull them apart, ramped up
      // over 20 s. Where and at what pull does the wood first give way?
      const go = async (deg) => {
        const ctx = await env.ctx(), sim = ctx.sim, R = p.D / 2, list = [], h = deg / 2 * DEG;
        const top = Ctx.chain(list, -1, [0, 0, 0], [0, 1, 0], 1.5, 1.25 * R, 1.25 * R);
        const A = [Math.sin(h), Math.cos(h), 0], B = [-Math.sin(h), Math.cos(h), 0], base = [0, 1.5, 0];
        const ia = list.length; Ctx.chain(list, top, base, A, 2, R, 0.7 * R);
        const ib = list.length; Ctx.chain(list, top, base, B, 2, R, 0.7 * R);
        const ids = ctx.plant(list);
        const ma = new Member(ctx, base, A, 2, R, 0.7 * R), mb = new Member(ctx, base, B, 2, R, 0.7 * R);
        const firsts = new Set([ids[ia], ids[ib]]);
        const Pmax = 4 * Math.max(200, limbYield(2, p.D)), t0 = ctx.t, Pof = (c) => Pmax * Math.min(1, (c.t - t0) / 20);
        ctx.addLoad(ma, 2, (c) => [Pof(c), 0, 0]);
        ctx.addLoad(mb, 2, (c) => [-Pof(c), 0, 0]);
        let first = null;
        ctx.hooks.push((c) => { if (!first && c.splits.length) { const sp = c.splits[0]; first = { P: Pof(c), union: firsts.has(sp.seg) && sp.at < 0.02 }; } });
        await ctx.run(22, () => first !== null);
        return { first, k: [junctionStrength(ctx.world, ctx.world.segs.get(ids[ia])), junctionStrength(ctx.world, ctx.world.segs.get(ids[ib]))] };
      };
      const t = await go(p.TIGHT), wd = await go(p.WIDE);
      return { tightUnion: !!(t.first && t.first.union), Ptight: t.first ? +t.first.P.toFixed(0) : null, kTight: t.k.map((x) => +x.toFixed(2)),
        Pwide: wd.first ? +wd.first.P.toFixed(0) : null, wideUnion: !!(wd.first && wd.first.union), kWide: wd.k.map((x) => +x.toFixed(2)) };
    },
    judge: (m) => [
      is('the tight fork gives way at the fork', m.tightUnion, m.Ptight),
      le('...at a lower pull than the wide fork gives way anywhere (x)', m.Ptight !== null && m.Pwide !== null ? m.Ptight / m.Pwide : NaN, 0.8),
    ],
    view: (p) => ({ target: [0, 2.5, 0], dist: 5, yaw: 0, pitch: 0.1 }),
  },
  {
    id: 'FM-75', title: 'Wood landing hard leaves a divot when its force over the area that strikes passes DIVOT_P, all or nothing', time: 3,
    params: {
      HOW: P(list(0, 1), list(0, 1), 0, '(0 end first, 1 flat)'),
      V: P([6, 14], [2, 18], 10, 'm/s'), D: P([0.2, 0.4], [0.1, 0.6], 0.3, 'm'),
    },
    async run(env, p) {
      // A 2 m log D across dropped onto flat ground (D209, D218) from high enough to land at V m/s: HOW 0 standing on
      // its end, HOW 1 lying level. The blow's force is the momentum it brings over DIVOT_T (it strikes square, so
      // all its mass), over the area that strikes: its end face pi r^2 end first, its length x its width (2 r L) flat.
      // At DIVOT_P or more on bare ground: one divot, a dulled teardrop, and DIVOT_CLODS dirt clods; under it, nothing.
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, R = p.D / 2, L = 2, gap = p.V * p.V / (2 * CFG.GRAVITY);
      const segs = p.HOW === 0
        ? [{ parent: -1, a: [0, gap - 0.1, 0], b: [0, gap, 0], r0: R, r1: R }, { parent: 0, a: [0, gap, 0], b: [0, gap + 1, 0], r0: R, r1: R }, { parent: 1, a: [0, gap + 1, 0], b: [0, gap + 2, 0], r0: R, r1: R }]
        : [{ parent: -1, a: [0, R + gap, -1.1], b: [0, R + gap, -1], r0: R, r1: R }, { parent: 0, a: [0, R + gap, -1], b: [0, R + gap, 0], r0: R, r1: R }, { parent: 1, a: [0, R + gap, 0], b: [0, R + gap, 1], r0: R, r1: R }];
      const ids = ctx.plant(segs);
      sim.emit({ t: 'split', seg: ids[1], at: 0, newPiece: w.newId() });
      sim.emit({ t: 'rmpiece', piece: w.segs.get(ids[0]).piece });
      sim.outbox.length = 0;
      const piece = w.segs.get(ids[1]).piece, body = sim.bodies.get(piece);
      body.wakeUp();
      const m = body.mass(), n0 = w.divots.length, b0 = [...w.droneBits.values()].filter((b) => b.k === 'dirt').length;
      sim.divots.log = [];
      await ctx.run(p.V / CFG.GRAVITY + 0.4);
      const A = p.HOW === 0 ? Math.PI * R * R : 2 * R * L, want = m * p.V / CFG.DIVOT_T / A;
      const big = sim.divots.log.reduce((a, b) => (b.P > (a ? a.P : 0) ? b : a), null);
      const clods = [...w.droneBits.values()].filter((b) => b.k === 'dirt').length - b0;
      return { want: Math.round(want), got: big ? big.P : 0, divots: w.divots.length - n0, clods, need: CFG.DIVOT_P, k: CFG.DIVOT_CLODS };
    },
    judge: (m) => [
      le('the blow\'s force over its striking area is its mass x speed / DIVOT_T / that area (share off)', Math.abs(m.got / m.want - 1), 0.3),
      m.want >= m.need * 1.4 ? is('...past DIVOT_P: one divot', m.divots === 1, m.divots)
        : m.want < m.need * 0.7 ? is('...short of DIVOT_P: no divot', m.divots === 0, m.divots) : is('(near DIVOT_P: either)', true),
      is('...and DIVOT_CLODS dirt clods for each divot', m.clods === m.divots * m.k, `${m.clods} for ${m.divots}`),
    ],
    view: (p) => ({ target: [0, 0.5, 0], dist: 5, yaw: 0.6, pitch: 0.35 }),
  },
  {
    id: 'FM-76', title: 'A divot breaks the buried lines under it: water comes up as a fountain, gas burns whoever stands in it; the metal detector finds them', time: 4,
    params: { HOW: P(list(0, 1), list(0, 1), 0, '(0 gas, 1 water)'), OFF: P([0, 0.2], [0, 0.4], 0, 'm the line runs off the divot\'s middle') },
    async run(env, p) {
      // Two lines along x (D218): the one under test at z = OFF, 0.45 m deep, and the other kind 3 m away at z = 3.
      // A divot dug at the origin, pointing +x, breaks the first and not the second. A player stands on the break for
      // HOW 0: the gas flame burns them (thrown, hurt). HOW 1: the fountain runs. The detector reads near full over
      // the shallow line, little 1.5 m off it.
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world;
      const k0 = p.HOW === 0 ? 'gs' : 'ws', k1 = p.HOW === 0 ? 'ws' : 'gs', id0 = w.newId(), id1 = w.newId();
      sim.emit({ t: 'pipes', list: [{ id: id0, k: k0, a: [-5, p.OFF], b: [5, p.OFF], d: 0.45 }, { id: id1, k: k1, a: [-5, 3], b: [5, 3], d: 0.45 }], lids: [], meters: [] });
      const over = signalAt(w.pipes, 2, p.OFF).s, off = signalAt(w.pipes, 2, p.OFF + 1.5).s;
      const pl = sim.players; pl.add(1, 'Tester', 0x3a9be8, [], false, [0.3, p.OFF]);
      await ctx.run(0.5);
      const q = pl.list.get(1), cash0 = w.cash ? w.cash() : 0, t0 = q.body.translation(), x0 = t0.x, z0 = t0.z;
      sim.divots.dig([0, 0], [1, 0], 0.3, 0.9, -1);
      await ctx.run(1);
      const P0 = w.pipes.list.find((x) => x.id === id0), P1 = w.pipes.list.find((x) => x.id === id1), t1 = q.body.translation();
      // Called Before You Dug (D219): DUG_FLAGS of each colour, DUG_APART from their own colour; closer ones don't count
      // (D220) per player: only flags they planted count
      const plant = (c, step, by = 1) => { for (let i = 0; i < CFG.DUG_FLAGS; i++) sim.emit({ t: 'flag', id: w.newId(), p: [-4 + i * step, 0, 6 + (c === 'g' ? 1 : 0)], c, by }); };
      plant('w', CFG.DUG_APART * 0.6); plant('g', CFG.DUG_APART * 1.2);
      const close = sim.pipes.flagged(1);
      for (const f of [...w.pipes.flags]) sim.emit({ t: 'flag', id: f.id, del: 1 });
      plant('w', CFG.DUG_APART * 1.2); plant('g', CFG.DUG_APART * 1.2, 2);
      const shared = sim.pipes.flagged(1) || sim.pipes.flagged(2);
      plant('g', CFG.DUG_APART * 1.2);
      const apart = sim.pipes.flagged(1) && !sim.pipes.flagged(2);
      return { close, shared, apart, broke: !!P0.x, other: !!P1.x, leaking: !!P0.f, inj: q.inj, moved: +Math.hypot(t1.x - x0, t1.z - z0).toFixed(2),
        jet: !!(sim.pipes.aux() && sim.pipes.aux().j.length), fount: sim.water.founts.has(id0), over: +over.toFixed(3), off: +off.toFixed(3), HOW: p.HOW };
    },
    judge: (m) => [
      is('the line under the divot breaks', m.broke && m.leaking, m.broke),
      is('...the line 3 m off does not', !m.other, m.other),
      m.HOW === 0 ? is('gas: a flame burns, and the player standing in it is hurt and thrown', m.jet && m.inj >= 1 && m.moved > 0.2, `jet ${m.jet}, inj ${m.inj}, moved ${m.moved} m`)
        : is('water: a fountain runs', m.fount, m.fount),
      ge('the metal detector reads strong over the line', m.over, 0.6),
      le('...and weak 1.5 m off it', m.off, 0.1),
      is('Called Before You Dug: not with water flags closer than DUG_APART', !m.close, m.close),
      is('...nor when another player planted one colour', !m.shared, m.shared),
      is('...yes for the one player who planted DUG_FLAGS of both colours spread out, not the other', m.apart, m.apart),
    ],
    view: (p) => ({ target: [0, 1, 0], dist: 7, yaw: 0.6, pitch: 0.3 }),
  },
  {
    id: 'FM-77', title: 'A tether\'s end is carried anywhere, round the wood in the way and never on the ground, and tied off on a post (hauled tight at its friction device) or the loader\'s claw', time: 14,
    params: { WAY: P(list(0, 1), list(0, 1), 0, '(0 a post, 1 the loader\'s claw)') },
    async run(env, p) {
      // A limb (3 m, 20 cm, level, along +x, 4.5 m up) with a tether hanging from it 2.5 m out. A 6 m trunk stands at
      // z = 3, 12 cm off the straight line from the knot to the anchor (it must go round it). WAY 0: a 2.5 m post at
      // z = 6. WAY 1: the loader at z = 9, its claw toward the tree. A player takes the end ({interact} on the tie
      // point), is carried 35 m off (no cap), comes back between the trunk and the anchor and ties it off ({interact}).
      // WAY 0: takes the tail at the device, hauls ({raise}) 4 s, ties off ({interact}). WAY 1: the loader is pushed
      // off, away from the tree, at 3 kN.
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, pl = sim.players, X = 2.5;
      const m0 = ctx.limb(3, 0.2, 0);
      const obst = []; Ctx.chain(obst, -1, [X + 0.12, 0, 3], [0, 1, 0], 6, 0.15, 0.1); ctx.plant(obst);
      const trunk = [...w.segs.values()].filter((s) => s.a[2] === 3 || s.b[2] === 3);
      if (p.WAY === 0) { const post = []; Ctx.chain(post, -1, [X, 0, 6], [0, 1, 0], 2.5, 0.12, 0.1); ctx.plant(post); }
      else sim.emit({ t: 'loader', p: [X, 0.75, 9], q: [0, Math.SQRT1_2, 0, Math.SQRT1_2], truck: { p: [-15, 0, -15], q: [0, 0, 0, 1] } });
      const e0 = m0.segAt(X), K = m0.pointAt(X).clone(); K.y -= m0.R(X) + CFG.ROPE_RADIUS;
      const id = w.newId();
      sim.emit({ t: 'tether', add: { id, seg: e0.s.id, p: sim.segToLocal(e0.s, K).map((v) => +v.toFixed(3)), L: +(K.y - sim.groundY(K.x, K.z) - CFG.TETHER_END).toFixed(3), by: 1 } });
      const t = w.water.tethers.find((x) => x.id === id);
      pl.add(1, 'Tester', 0x3a9be8, [], false, [X, 1.2]);
      const q = pl.list.get(1);
      const inp = { mx: 0, my: 0, yaw: 0, pitch: 0, sy: 0, sp: 0, rt: 0, lt: 0, hi: 0, hd: 0, c: { ...q.input.c } };
      const press = (k = 'interact') => { inp.c = { ...inp.c, [k]: (inp.c[k] || 0) + 1 }; };
      const look = (P) => { const o = sim.eye(q).o, v = new THREE.Vector3(P.x ?? P[0], P.y ?? P[1], P.z ?? P[2]).sub(o); inp.yaw = Math.atan2(-v.x, -v.z); inp.pitch = Math.asin(v.y / v.length()); };
      const put = (x, z) => { q.body.setTranslation({ x, y: sim.groundY(x, z) + CFG.P_HALF + CFG.P_RADIUS + 0.02, z }, true); q.body.setLinvel({ x: 0, y: 0, z: 0 }, true); };
      ctx.actions.push(() => pl.setInput(1, { ...inp, c: { ...inp.c } }));
      const m = { took: false, far: false, farLen: NaN, wrapped: 0, through: Infinity, low: Infinity, tied: false, tail: null, T: NaN, held: NaN, pull: NaN, prompt: '' };
      // the rope's path, every tick while the end is out: how near it comes to the trunk's axis (less its radius) and to the ground
      ctx.hooks.push(() => {
        const s = sim.water.tt.get(id), P = s && s.path; if (!P || !t.e) return;
        for (let i = 1; i < P.length; i++) {
          const a = new THREE.Vector3(...P[i - 1]), b = new THREE.Vector3(...P[i]);
          for (const g of trunk) { const R = Math.max(g.r0, g.r1); m.through = Math.min(m.through, segDist(a, b, new THREE.Vector3(...g.a), new THREE.Vector3(...g.b)).d - R); }
          for (let k = 0; k <= 8; k++) { const v = a.clone().lerp(b, k / 8); m.low = Math.min(m.low, v.y - sim.groundY(v.x, v.z)); }
        }
      });
      await ctx.run(0.5);
      look(sim.water.layout(t).tie);
      await ctx.run(0.3);
      m.prompt = q.prompt || '';
      press();
      await ctx.run(0.3);
      m.took = !!(t.e && t.e.h === 1);
      if (!m.took) return m;
      put(35, 25); await ctx.run(1);
      m.far = !!(t.e && t.e.h === 1);
      const P0 = sim.water.tt.get(id).path; m.farLen = 0; for (let i = 1; i < P0.length; i++) m.farLen += Math.hypot(...P0[i].map((v, k) => v - P0[i - 1][k]));
      put(X, p.WAY === 0 ? 4.8 : 5.6); await ctx.run(1);
      m.wrapped = sim.water.tt.get(id).wrap.filter((c) => trunk.some((g) => g.id === c.seg)).length;
      const target = p.WAY === 0 ? new THREE.Vector3(X, 1.3, 6) : sim.loader.toWorld(jawAt(sim.loader.arm), new THREE.Vector3());
      look(target); await ctx.run(0.3);
      press(); await ctx.run(0.3);
      m.tied = !!(t.e && (p.WAY === 0 ? t.e.seg !== undefined : t.e.claw));
      if (!m.tied) return m;
      const k0 = sim.water.knot(t).clone();
      if (p.WAY === 0) {
        look(sim.water.endAt(t)); await ctx.run(0.3);
        press(); await ctx.run(0.3);
        m.tail = q.mode === MODE.ROPE && q.tet === id;
        inp.lt = 1; await ctx.run(4);
        m.T = sim.water.tt.get(id).T;
        inp.lt = 0; press(); await ctx.run(1.5);
        m.held = sim.water.tt.get(id)?.T ?? NaN;
      } else {
        // a second player drives the loader backward, away from the tree
        pl.add(2, 'Driver', 0xe0a030, [], false, [X + 1.5, 10]);
        const d = pl.list.get(2);
        await ctx.run(0.2);
        sim.loader.mount(d);
        const z0 = sim.loader.body.translation().z;
        ctx.actions.push(() => pl.setInput(2, { ...d.input, my: -0.6 }));
        let peak = 0;
        await ctx.run(4, () => { const T = sim.water.tt.get(id)?.T ?? 0; peak = Math.max(peak, T); return false; });
        m.T = peak; m.moved = +(sim.loader.body.translation().z - z0).toFixed(3);
      }
      m.pull = +(sim.water.knot(t).z - k0.z).toFixed(5);
      return m;
    },
    judge: (m, p) => [
      is('{interact} on the hanging end takes it into the hand', m.took, m.prompt),
      is('...and it stays in hand 40 m off: no length cap', m.far, m.farLen),
      ge('the rope goes round the trunk in its way (contact points on it)', m.wrapped, 1),
      ge('...and never through it (m clear of its bark)', m.through, -0.005),
      ge('it never lies on or under the ground (m over it)', m.low, 0.02),
      is(p.WAY === 0 ? '{interact} on the post ties it off there' : '{interact} on the claw ties it there', m.tied, m.tied),
      ...(p.WAY === 0 ? [
        is('{interact} on the friction device takes the tail', m.tail, m.tail),
        ge('hauling ({raise}) draws it tight (N)', m.T, 0.7 * CFG.TETHER_HAUL_MAX),
        le('...about as tight as one person hauls (N; the limb springing back after the last pull adds some)', m.T, 1.3 * CFG.TETHER_HAUL_MAX),
        ge('let go, the device holds it (N)', m.held, 0.5 * CFG.TETHER_HAUL_MAX),
      ] : [
        ge('the loader driven off backward (m)', m.moved, 0.05),
        ge('...pulls the rope tight (N)', m.T, 500),
      ]),
      ge('the limb is pulled toward the anchor (m)', m.pull, 1e-3),
    ],
    view: () => ({ target: [2.5, 2.5, 3], dist: 11, yaw: 1.2, pitch: 0.3 }),
  },  {
    id: 'FM-78', title: 'An over-tensioned tether breaks a fence it is pulled over and pulls out a small tree or a hydrant it is tied to, at their tolerance', time: 20,
    params: { WAY: P(list(0, 1, 2, 3), list(0, 1, 2, 3), 0, '(0 over a fence, 1 a small tree, 2 a hydrant, 3 a hydrant leaking then popping)') },
    async run(env, p) {
      // The FM-77 limb with a tether 2.5 m out. WAY 0: a 2.5 m post at z = 6, a privacy fence section across the rope at
      // z = 5.2 (the rope goes over it), the end tied low on the post and hauled with TETHER_HAUL_MAX raised to 20 kN.
      // WAY 1: a small tree (4 m, 12 cm) at z = 6, the end tied 1.3 m up: hauled at the default TETHER_HAUL_MAX
      // (a person), then at 8 kN. WAY 2: a hydrant at z = 6, HYDRANT_BREAK_F set to 6 kN, the end tied round it and the
      // rope shortened 2 mm a tick (12 cm/s, as a winch would). WAY 3 (D224): a hydrant at the default HYDRANT_BREAK_F,
      // HYDRANT_LEAK_F set to 6 kN and HYDRANT_LEAK_T to 3 s: winched until it leaks, eased off 1.5 s, then held at
      // 7..9 kN by the rope's spring (winched in 2 mm a tick till it gets there, then in or out 0.5 mm a tick) until it pops.
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, pl = sim.players, X = 2.5;
      const m0 = ctx.limb(3, 0.2, 0);
      if (p.WAY === 0) {
        const post = []; Ctx.chain(post, -1, [X, 0, 6], [0, 1, 0], 2.5, 0.12, 0.1); ctx.plant(post);
        sim.emit({ t: 'builds', list: [{ id: w.newId(), kind: 'fence:privacy', n: 1, p: [X - 1.22, 0, 5.2], q: [0, 0, 0, 1] }] });
      } else if (p.WAY === 1) { const tr = []; Ctx.chain(tr, -1, [X, 0, 6], [0, 1, 0], 4, 0.06, 0.03); ctx.plant(tr); }
      else { if (p.WAY === 2) CFG.HYDRANT_BREAK_F = 6000; else { CFG.HYDRANT_LEAK_F = 6000; CFG.HYDRANT_LEAK_T = 3; } sim.emit({ t: 'hydrants', list: [{ id: w.newId(), p: [X, 0, 6], ry: 0 }] }); }
      const anchorPiece = p.WAY >= 2 ? -1 : [...w.pieces.keys()].pop(), anchorSeg = p.WAY >= 2 ? -1 : w.segsOf(anchorPiece)[0].id;
      const rooted = () => !!w.pieces.get(w.segs.get(anchorSeg)?.piece)?.fixed;
      const smashed = []; w.on((ev) => { if (ev.t === 'smash') smashed.push(sim.water.tt.get(id)?.T ?? NaN); });
      const e0 = m0.segAt(X), K = m0.pointAt(X).clone(); K.y -= m0.R(X) + CFG.ROPE_RADIUS;
      const id = w.newId();
      sim.emit({ t: 'tether', add: { id, seg: e0.s.id, p: sim.segToLocal(e0.s, K).map((v) => +v.toFixed(3)), L: +(K.y - sim.groundY(K.x, K.z) - CFG.TETHER_END).toFixed(3), by: 1 } });
      const t = w.water.tethers.find((x) => x.id === id);
      pl.add(1, 'Tester', 0x3a9be8, [], false, [X + 0.6, 1.2]);
      const q = pl.list.get(1);
      const inp = { mx: 0, my: 0, yaw: 0, pitch: 0, sy: 0, sp: 0, rt: 0, lt: 0, hi: 0, hd: 0, c: { ...q.input.c } };
      const press = (k = 'interact') => { inp.c = { ...inp.c, [k]: (inp.c[k] || 0) + 1 }; };
      const look = (P) => { const o = sim.eye(q).o, v = new THREE.Vector3(P.x ?? P[0], P.y ?? P[1], P.z ?? P[2]).sub(o); inp.yaw = Math.atan2(-v.x, -v.z); inp.pitch = Math.asin(v.y / v.length()); };
      const put = (x, z) => { q.body.setTranslation({ x, y: sim.groundY(x, z) + CFG.P_HALF + CFG.P_RADIUS + 0.02, z }, true); q.body.setLinvel({ x: 0, y: 0, z: 0 }, true); };
      ctx.actions.push(() => pl.setInput(1, { ...inp, c: { ...inp.c } }));
      const m = { tied: false, smash: NaN, T: NaN, out: null, held: null, Mr: NaN, broke: null, hang: null, prompt: '' };
      await ctx.run(0.5);
      look(sim.water.layout(t).tie); await ctx.run(0.3);
      press(); await ctx.run(0.3);
      if (!(t.e && t.e.h === 1)) return { ...m, prompt: q.prompt };
      put(X + 0.9, p.WAY === 0 ? 6.3 : 5.1); await ctx.run(1);
      look(p.WAY === 0 ? [X, 0.35, 6] : p.WAY === 1 ? [X, 1.3, 6] : [X, 0.5, 6]); await ctx.run(0.3);
      m.prompt = q.prompt || '';
      press(); await ctx.run(0.3);
      m.tied = !!(t.e && (p.WAY >= 2 ? t.e.hyd !== undefined : t.e.seg !== undefined));
      if (!m.tied) return m;
      const s = sim.water.tt.get(id);
      const haul = async (max, T) => {
        CFG.TETHER_HAUL_MAX = max;
        look(sim.water.endAt(t)); await ctx.run(0.3);
        press(); await ctx.run(0.3);
        inp.lt = 1; let peak = 0;
        await ctx.run(T, () => { peak = Math.max(peak, sim.water.tt.get(id)?.T ?? 0); return !t.e || smashed.length > 0 || (p.WAY === 1 && !rooted()); });
        inp.lt = 0; press(); await ctx.run(0.5);
        return peak;
      };
      if (p.WAY === 0) {
        m.T = await haul(20000, 8);
        m.smash = smashed.length ? smashed[0] : NaN;
      } else if (p.WAY === 1) {
        // the moment the tree's root plate holds, and the rope's at its base when it came out (or at the end)
        const mass = sim.water.massOf(anchorPiece);
        m.Mr = +(CFG.TREE_UPROOT_K * mass).toFixed(0);
        m.T = await haul(CFG.TETHER_HAUL_MAX, 4);
        m.held = rooted();
        const T2 = await haul(8000, 6);
        m.out = !rooted();
        m.T2 = T2;
      } else if (p.WAY === 3) {
        const H = () => w.water.hydrants[0];
        let T = 0, T0 = 0;
        await ctx.run(8, () => { const x = sim.water.tt.get(id); if (x) { T0 = T; T = x.T; x.L0 -= 0.002; } return H().lk !== undefined || !!H().b; });
        m.T = T; m.T0 = T0; m.leak = H().lk !== undefined; m.leakBroke = !!H().b;
        if (!m.leak || m.leakBroke) return m;
        // eased off: it keeps leaking and does not pop however long
        const x0 = sim.water.tt.get(id); if (x0) x0.L0 += 0.3;
        await ctx.run(1.5);
        m.easedBroke = !!H().b; m.easedLeak = H().lk !== undefined;
        // held hard again: the time from the rope reaching HYDRANT_LEAK_F to the pop (counted from the start of the last
        // spell at it that no dip of over 0.3 s broke: the winch's first jerk can spike it past and fall back)
        let t0 = -1, t1 = -1, n = 0, under = 0, dip = 0, lo = Infinity;
        await ctx.run(8, () => {
          const x = sim.water.tt.get(id); n++;
          if (x) { if (t0 < 0) x.L0 -= 0.002; else if (x.Ts < 7000) x.L0 -= 0.0005; else if (x.Ts > 9000) x.L0 += 0.0005; if (t0 < 0 && x.Ts >= 7000) t0 = n; if (t1 < 0 && x.T >= 6000) { t1 = n; dip = 0; lo = Infinity; }
            if (t1 >= 0) { under = x.T < 6000 ? under + 1 : 0; if (under * CFG.TICK > 0.3) t1 = -1; else { dip = Math.max(dip, under); lo = Math.min(lo, x.T); } } }
          return !!H().b;
        });
        m.broke = !!H().b; m.held = t1 >= 0 ? +((n - t1 + 1) * CFG.TICK).toFixed(2) : NaN; m.dip = +(dip * CFG.TICK).toFixed(2); m.lo = +lo.toFixed(0);
        await ctx.run(0.3);
        m.hang = !!w.water.tethers.find((x) => x.id === id && !x.e);
      } else {
        // (the rope's tension the tick it broke and the tick before: it breaks the first tick the pull reaches it)
        let T = 0, T0 = 0;
        await ctx.run(8, () => { const x = sim.water.tt.get(id); if (x) { T0 = T; T = x.T; x.L0 -= 0.002; } return !!w.water.hydrants[0].b; });
        m.T = T; m.T0 = T0; m.broke = !!w.water.hydrants[0].b;
        await ctx.run(0.3);
        m.hang = !!w.water.tethers.find((x) => x.id === id && !x.e);
      }
      return m;
    },
    judge: (m, p) => [
      is('{interact} ties the carried end there', m.tied, m.prompt),
      ...(p.WAY === 0 ? [
        is('hauled tight over it, the fence section breaks', Number.isFinite(m.smash), m.T),
        ge('...not before the rope is tight enough to press FENCE_BREAK_F on it (N; at most twice its tension)', m.smash, 0.5 * CFG.FENCE_BREAK_F),
      ] : p.WAY === 1 ? [
        is('one person hauling (TETHER_HAUL_MAX) does not pull the small tree out', m.held, `${m.T} N, root hold ${m.Mr} N m`),
        is('hauled harder it comes out of the ground', m.out, m.T2),
      ] : p.WAY === 3 ? [
        is('pulled to HYDRANT_LEAK_F the hydrant springs a leak and stays standing', m.leak && !m.leakBroke, m.T),
        ge('...the first tick the rope pulls that hard (N, that tick)', m.T, 6000),
        le('...and not before (N, the tick before)', m.T0, 6000),
        is('eased off, it goes on leaking and does not pop', m.easedLeak && !m.easedBroke, m.easedBroke),
        is('held that hard again it pops', m.broke, m.held),
        ge('...once held HYDRANT_LEAK_T (s)', m.held, 3 - 0.05),
        le(`...not much later (s; dip ${m.dip} s, low ${m.lo} N)`, m.held, 3 + 0.35),
        is('...and the rope tied to it hangs from its knot again', m.hang, m.hang),
      ] : [
        is('pulled past HYDRANT_BREAK_F the hydrant breaks off', m.broke, m.T),
        ge('...the first tick the rope pulls that hard (N, that tick)', m.T, 6000),
        le('...and not before (N, the tick before)', m.T0, 6000),
        is('...and the rope tied to it hangs from its knot again', m.hang, m.hang),
      ]),
    ],
    view: () => ({ target: [2.5, 2.5, 3], dist: 11, yaw: 1.2, pitch: 0.3 }),
  },  {
    id: 'FM-79', title: 'A tether\'s end handed to a G.O.E. is pulled straight away from the trunk, and can be taken back', time: 16,
    params: { SIDE: P(list(0, 1), list(0, 1), 0, '(where he stands when handed it: 0 out past the knot, 1 off to the side of the line)') },
    async run(env, p) {
      // FM-77's limb (out along +x from a stub at the origin) with a tether 2.5 m out. Player 1 takes the end; their
      // G.O.E. stands 2 m out past the knot (SIDE 0) or 2 m out and 2.5 m to the side (SIDE 1). Player 1 steps up to
      // him, looks at him and presses {interact}: he should get onto the line out from the trunk through the knot
      // (z = 0), at least GOE_TOW_IN past the knot, grip and pull straight out along +x. After 8 s player 1 looks at
      // the end in his hand and takes it back.
      const ctx = await env.ctx(), sim = ctx.sim, w = ctx.world, pl = sim.players, X = 2.5;
      const m0 = ctx.limb(3, 0.2, 0);
      const e0 = m0.segAt(X), K = m0.pointAt(X).clone(); K.y -= m0.R(X) + CFG.ROPE_RADIUS;
      const id = w.newId();
      sim.emit({ t: 'tether', add: { id, seg: e0.s.id, p: sim.segToLocal(e0.s, K).map((v) => +v.toFixed(3)), L: +(K.y - sim.groundY(K.x, K.z) - CFG.TETHER_END).toFixed(3), by: 1 } });
      const t = w.water.tethers.find((x) => x.id === id);
      pl.add(1, 'Tester', 0x3a9be8, [], false, [X - 0.6, 1.2]);
      const q = pl.list.get(1);
      const gx = X + 2, gz = p.SIDE ? 2.5 : 0;
      const g = new Goe(sim, 0, 1), b = g.spawn([gx, gz]); sim.goe.bots.set(b.id, g); pl.setPower(b, true);
      const inp = { mx: 0, my: 0, yaw: 0, pitch: 0, sy: 0, sp: 0, rt: 0, lt: 0, hi: 0, hd: 0, c: { ...q.input.c } };
      const press = (k = 'interact') => { inp.c = { ...inp.c, [k]: (inp.c[k] || 0) + 1 }; };
      const look = (P) => { const o = sim.eye(q).o, v = new THREE.Vector3(P.x ?? P[0], P.y ?? P[1], P.z ?? P[2]).sub(o); inp.yaw = Math.atan2(-v.x, -v.z); inp.pitch = Math.asin(v.y / v.length()); };
      ctx.actions.push(() => pl.setInput(1, { ...inp, c: { ...inp.c } }));
      const m = { took: false, prompt: '', handed: false, out: NaN, off: NaN, T: 0, pull: NaN, back: false, stopped: NaN };
      await ctx.run(2.5);
      look(sim.water.layout(t).tie); await ctx.run(0.3);
      press(); await ctx.run(0.3);
      m.took = !!(t.e && t.e.h === 1);
      if (!m.took) return m;
      const bc = () => b.body.translation();
      // step up beside him (1.2 m short of him, on the knot's side)
      q.body.setTranslation({ x: bc().x - 1.2, y: sim.groundY(bc().x - 1.2, bc().z) + CFG.P_HALF + CFG.P_RADIUS + 0.02, z: bc().z }, true); q.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      await ctx.run(0.5);
      m.on = sim.players.isOn(b) && !b.box;
      look([bc().x, bc().y + 0.3, bc().z]); await ctx.run(0.3);
      m.prompt = (q.prompt || '') + (m.on ? '' : ' (G.O.E. not up)');
      press(); await ctx.run(0.2);
      m.handed = !!(t.e && t.e.h === b.id && t.e.g);
      if (!m.handed) return m;
      const p0 = { x: bc().x, z: bc().z }, k0 = m0.pointAt(X).clone();
      await ctx.run(8, () => { m.T = Math.max(m.T, sim.water.tt.get(id)?.T ?? 0); });
      const p1 = bc();
      // how far out along +x he went, and how far off the line through the trunk and the knot (z = 0) he ends
      m.out = +p1.x.toFixed(2); m.off = +Math.abs(p1.z).toFixed(2);
      m.pull = +m0.pointAt(X).distanceTo(k0).toFixed(5);
      m.Tend = Math.round(sim.water.tt.get(id)?.T ?? 0);
      // take it back: step up to him (1.5 m short of him toward the trunk, beside the rope) and look at the end in his hand
      q.body.setTranslation({ x: p1.x - 1.5, y: sim.groundY(p1.x - 1.5, p1.z + 0.6) + CFG.P_HALF + CFG.P_RADIUS + 0.02, z: p1.z + 0.6 }, true); q.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      await ctx.run(0.3);
      const E = sim.water.endAt(t);
      look(E); await ctx.run(0.3);
      m.backPrompt = q.prompt || '';
      press(); await ctx.run(0.3);
      m.back = !!(t.e && t.e.h === 1 && !t.e.g);
      const p2 = bc(); await ctx.run(1.5); const p3 = bc();
      m.stopped = +(p3.x - p2.x).toFixed(2);   // (outward; he may walk back to follow his owner)
      return m;
    },
    judge: (m) => [
      is('{interact} on the tie point takes the end', m.took, m.took),
      is('{interact} on the G.O.E. hands it to him', m.handed, m.prompt),
      ge('he takes it out past the knot, away from the trunk (m from the trunk along the limb\'s bearing after 8 s)', m.out, 2.5 + CFG.GOE_TOW_IN - 0.4),
      le('...onto the line from the trunk through the knot, pulling straight away (m off it at the end)', m.off, 0.4),
      ge('...pulling: the rope\'s tension reaches half of LEG_FORCE (N, highest)', m.T, 0.5 * CFG.LEG_FORCE),
      le('...no harder than his legs push, with the damping\'s give (N, at the end)', m.Tend, 1.3 * CFG.LEG_FORCE),
      ge('the limb is pulled toward him (m)', m.pull, 1e-4),
      is('{interact} on the end in his hand takes it back', m.back, m.backPrompt),
      le('...and he stops walking it out (m further out 1.5 s later)', m.stopped, 0.2),
    ],
    view: () => ({ target: [6, 2, 0], dist: 14, yaw: 0.9, pitch: 0.3 }),
  },

];

export const TEST_BY_ID = new Map(TESTS.map((t) => [t.id, t]));
