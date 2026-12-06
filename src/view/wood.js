// Bark and foliage geometry (DESIGN.md 3.5, D161): for the pieces of wood the world model holds (view.js) and for
// the other trees in the yards before they have any (stands.js, from bundles made just to draw them). Also the
// orange X sprayed on the job tree, which is paint on its bark: it rides the bark as it bends, and goes where the
// bark goes (a kerf through it is a gap in it; a slab sawn off takes that part of it away).
//
// One skin per piece. Each stem (a chain of segments that carry on from each other, world.stemNext) is one tube:
// rings round its axis, joined at every bend by a ring in the plane halfway between the two segments, so there is
// no gap or overlap where a stem turns. A branch's tube starts at its parent's axis (its knot), inside the parent,
// and where the two meet both tubes are pushed out onto one smooth surface (the smooth union of the two stems): a
// collar that flares into the parent. In a tight fork of near-equal stems (included bark) the union stays a crease,
// with a dark seam of bark caught in it. Every vertex carries grain coordinates (round the stem, along it) that the
// bark material turns into ridges running along the grain.
//
// The skin hides fibres: it is fitted just outside the outermost fibre box, all round. Each quad of it is owned
// by the outermost fibre behind it and is drawn only where that fibre still exists, so a kerf is a slot in the
// bark, a notch a missing wedge with fibres inside, and a stump's bark ends where its fibres end.

import * as THREE from 'three';
import { segAxis, segLen, segParam } from '../model/world.js';
import { bundleBasis, layout } from '../model/fibres.js';
import { fibreSpans, barkSpans, ownerOf } from '../model/bark.js';
import { CFG } from '../config.js';

const TAU = Math.PI * 2;
const PAINT = { H: 0.5, W: 0.42, LINE: 0.07, RGB: [1.0, 0.38, 0.0] };   // the X: m tall, m wide (round the bark), stroke width
const ico = new THREE.IcosahedronGeometry(1, 0).attributes.position;
const BARK_RGB = [0.42, 0.31, 0.22], POLE_RGB = [0.33, 0.27, 0.22], SEAM_RGB = [0.07, 0.05, 0.04], POST_RGB = [0.36, 0.23, 0.15];
const NUM_RGB = [0.8, 0.82, 0.85];      // a mailbox post's house number: silver (D212)
// Square lumber (seg.sq, D212): the same fibres as round wood, drawn as a square of the same area. Each point of the
// round section goes to the square by the concentric (Shirley-Chiu) map, which keeps area, so every fibre's share of
// the square is its share of the circle: no wood is drawn that the fibres do not account for.
const SQ = Math.sqrt(Math.PI) / 2;
/** Point (x, y) of a round section, to the square whose first face looks at angle a (from u toward v). */
export function toSquare(x, y, a) {
  const r = Math.hypot(x, y); if (r < 1e-12) return [x, y];
  const th = Math.atan2(y, x) - a, k = Math.round(th / (Math.PI / 2)), ph = th - k * Math.PI / 2;
  const lx = r * SQ, ly = r * ph * 4 / Math.PI * SQ, c = Math.cos(a + k * Math.PI / 2), s = Math.sin(a + k * Math.PI / 2);
  return [lx * c - ly * s, lx * s + ly * c];
}
// the ring round a square stem: five points along each face, the corners twice (one for each face, so the edges
// are sharp), as angles from its first face's normal; each point's distance out as a share of the round radius, and
// the face it is on
const SQ_RING = (() => {
  const A = [], F = [], N = [], e = 1e-4, off = [-Math.PI / 4 + e, -Math.PI / 8, 0, Math.PI / 8, Math.PI / 4 - e];
  for (let j = 0; j < 4; j++) for (const o of off) { A.push(j * Math.PI / 2 + o); F.push(SQ / Math.cos(o)); N.push(j * Math.PI / 2); }
  A.push(A[0] + TAU); F.push(F[0]); N.push(N[0]);
  return { n: 20, A, F, N };
})();
// house numbers: a 3 x 5 dot font, rows top to bottom, each row's three bits left to right
const DIGITS = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001', '111100111001111', '111100111101111', '111001010010010', '111101111101111', '111101111001111'];
const RIDGE = 0.05;        // m between bark ridges round a stem
// Width of every fibre box in a segment: one width all along, from the radius at its middle (a box cannot taper).
// The bark is fitted around this, so the two must agree.
export const fibreWidth = (s) => (s.r0 + s.r1) / s.f.N * 0.82;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp01 = (x) => Math.min(1, Math.max(0, x));
/** Rotate v by the smallest rotation that takes unit d1 onto unit d2. */
function turn(v, d1, d2) {
  const k = cross(d1, d2), s = Math.hypot(k[0], k[1], k[2]), c = dot(d1, d2);
  if (s < 1e-9) return v.slice();
  const kk = [k[0] / s, k[1] / s, k[2] / s], kv = cross(kk, v), kd = dot(kk, v);
  return [v[0] * c + kv[0] * s + kk[0] * kd * (1 - c), v[1] * c + kv[1] * s + kk[1] * kd * (1 - c), v[2] * c + kv[2] * s + kk[2] * kd * (1 - c)];
}
/** Polynomial smooth minimum: a fillet of size k where a and b meet. */
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
/** Signed distance from x to a tapering capsule a..b, radius ra..rb. */
function capsule(x, a, b, ra, rb, flat0 = false) {
  const ab = sub(b, a), l2 = dot(ab, ab) || 1e-9, t0 = dot(sub(x, a), ab) / l2, t = clamp01(t0);
  const d = Math.hypot(x[0] - a[0] - ab[0] * t, x[1] - a[1] - ab[1] * t, x[2] - a[2] - ab[2] * t) - (ra + (rb - ra) * t);
  // flat0: a flat end at a instead of a round one
  return flat0 && t0 < 0 ? Math.max(d, -t0 * Math.sqrt(l2)) : d;
}

/**
 * The bark's radius along segment s (z m from its base): just outside its outermost fibre box. The outermost box
 * reaches at most R (1 + 0.16 / N) from the axis (its centre at about R (1 - 1 / N), half its diagonal 1.16 R / N),
 * so 1.075 R clears it for any N >= 3, and it is the same on both sides of a joint whatever N each side has.
 */
function skinOf(s) {
  const L = segLen(s);
  return (z) => (s.r0 + (s.r1 - s.r0) * clamp01(z / L)) * 1.075;
}

/** The bark material: vertex colours, lit smooth, with ridges along the grain (the `grain` attribute). */
export function barkMaterial(opts = {}) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec2 grain;\nvarying vec2 vGrain;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGrain = grain;');
    sh.fragmentShader = 'varying vec2 vGrain;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    float w = vGrain.x + 0.3 * sin(vGrain.y * 1.7 + vGrain.x * 0.9) + 0.12 * sin(vGrain.y * 6.1 + vGrain.x * 2.3);
    float ridge = abs(fract(w) - 0.5) * 2.0;
    float n = fract(sin(dot(floor(vec2(vGrain.x * 1.0, vGrain.y * 4.0)), vec2(12.9898, 78.233))) * 43758.5453);
    diffuseColor.rgb *= 0.7 + 0.3 * smoothstep(0.1, 0.65, ridge) + 0.08 * (n - 0.5);
  }`);
  };
  m.customProgramCacheKey = () => 'bark-grain';
  return m;
}

/** A growable Float32Array (pushing to plain arrays is the slow part of building a skin). */
class Buf {
  constructor(n = 1024) { this.a = new Float32Array(n); this.n = 0; }
  room(k) { if (this.n + k > this.a.length) { const b = new Float32Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a.subarray(0, this.n)); this.a = b; } }
  p2(x, y) { this.room(2); this.a[this.n++] = x; this.a[this.n++] = y; }
  p3(x, y, z) { this.room(3); this.a[this.n++] = x; this.a[this.n++] = y; this.a[this.n++] = z; }
  out() { return this.a.subarray(0, this.n); }
}

/**
 * The shape of the skin of segments segs (piece-local): rings, the quads between them and the unions, everything
 * that does not depend on which fibres the saw has cut. A cut changes only which quads are drawn (woodInto), so a
 * piece keeps its shape from cut to cut (view.js caches it).
 */
function shapeOf(segs, lod) {
  const byId = new Map(segs.map((s) => [s.id, s])), kids = new Map();
  for (const s of segs) if (byId.has(s.parent)) { let k = kids.get(s.parent); if (!k) kids.set(s.parent, k = []); k.push(s); }
  const G = new Map();
  for (const s of segs) {
    const ax = segAxis(s), { u, v } = bundleBasis(ax), L = segLen(s);
    G.set(s.id, { ax, u, v, L, R: skinOf(s), Ly: layout(s.f.N, s.f.G) });
  }
  const minCos = Math.cos(CFG.STEM_BEND);
  const nextOf = new Map(), prevOf = new Map();
  for (const s of segs) {
    let best = null, bc = -Infinity; const ax = G.get(s.id).ax;
    for (const k of kids.get(s.id) || []) { const c = dot(G.get(k.id).ax, ax); if (c >= minCos && c > bc) { bc = c; best = k; } }
    if (best) { nextOf.set(s.id, best); prevOf.set(best.id, s); }
  }
  // what each branch base is: 1 a collar, 2 included bark (a tight fork of near-equal stems), as structure.js has it
  const kindOf = (s) => {
    const p = byId.get(s.parent); if (!p || nextOf.get(p.id) === s) return 0;
    const ang = Math.acos(Math.max(-1, Math.min(1, dot(G.get(p.id).ax, G.get(s.id).ax))));
    if (ang < CFG.INCLUDED_ANGLE && s.r0 / Math.max(1e-6, p.r1) > CFG.INCLUDED_RATIO) return 2;
    // the leader of a fork is drawn as the stem going on; its twin across the V is the one with the seam
    const c = nextOf.get(p.id);
    if (c && Math.acos(Math.min(1, dot(G.get(c.id).ax, G.get(s.id).ax))) < CFG.INCLUDED_ANGLE * 2 && Math.min(c.r0, s.r0) / Math.max(c.r0, s.r0) > CFG.INCLUDED_RATIO) return 2;
    return 1;
  };

  // ---- rings ----
  // A ring: sides + 1 points (the last is the first again, with its grain coordinate one turn on), their outward
  // directions, normals, grain, and its place along its segment (z, for bending and for which fibres are there).
  const rings = [];
  const ring = (n) => { const r = { p: new Float64Array((n + 1) * 3), e: new Float64Array((n + 1) * 3), nr: null, gx: new Float32Array(n + 1), gy: 0, n }; rings.push(r); return r; };
  // sq: SQ_RING for a square stem (its points where the square is, and each face's own normal), else null
  const perp = (c, e1, e2, R, n, ridges, gy, sq = null) => {
    const r = ring(n); r.gy = gy;
    if (sq) r.nr = new Float64Array((n + 1) * 3);
    for (let k = 0; k <= n; k++) {
      const a = sq ? sq.A[k] : k / n * TAU, ca = Math.cos(a), sa = Math.sin(a), Rk = sq ? R * sq.F[k] : R;
      const e = [e1[0] * ca + e2[0] * sa, e1[1] * ca + e2[1] * sa, e1[2] * ca + e2[2] * sa];
      r.p.set([c[0] + e[0] * Rk, c[1] + e[1] * Rk, c[2] + e[2] * Rk], k * 3); r.e.set(e, k * 3); r.gx[k] = a / TAU * ridges;
      if (sq) { const cn = Math.cos(sq.N[k]), sn = Math.sin(sq.N[k]); r.nr.set([e1[0] * cn + e2[0] * sn, e1[1] * cn + e2[1] * sn, e1[2] * cn + e2[2] * sn], k * 3); }
    }
    return r;
  };
  // the ring where a stem bends from d1 to d2 at J: in the plane halfway between, on both tubes at once
  const miter = (J, d1, d2, e1, e2, R, n, ridges, gy, sq = null) => {
    const r = ring(n), h = nrm([d1[0] + d2[0], d1[1] + d2[1], d1[2] + d2[2]]), dn = Math.max(0.2, dot(d1, h));
    r.gy = gy;
    if (sq) r.nr = new Float64Array((n + 1) * 3);
    for (let k = 0; k <= n; k++) {
      const a = sq ? sq.A[k] : k / n * TAU, ca = Math.cos(a), sa = Math.sin(a), Rk = sq ? R * sq.F[k] : R;
      const e = [e1[0] * ca + e2[0] * sa, e1[1] * ca + e2[1] * sa, e1[2] * ca + e2[2] * sa], o = Rk * dot(e, h) / dn;
      r.p.set([J[0] + e[0] * Rk - d1[0] * o, J[1] + e[1] * Rk - d1[1] * o, J[2] + e[2] * Rk - d1[2] * o], k * 3); r.e.set(e, k * 3); r.gx[k] = a / TAU * ridges;
      if (sq) { const cn = Math.cos(sq.N[k]), sn = Math.sin(sq.N[k]); r.nr.set([e1[0] * cn + e2[0] * sn, e1[1] * cn + e2[1] * sn, e1[2] * cn + e2[2] * sn], k * 3); }
    }
    return r;
  };

  // ---- each stem: a tube along its chain of segments ----
  const quads = [];          // [seg, ring0, ring1, z0, z1, rgb, ownerPerSide]
  const junctions = [];      // [parent seg, branch seg] for the fillets
  const ownerAt = (g, e) => ownerOf(g.Ly, dot(e, g.u), dot(e, g.v));     // the outermost fibre in direction e (a unit vector square to the axis)
  const sidesFor = (R) => lod ? Math.max(4, Math.min(9, Math.round(TAU * R / 0.12))) : Math.max(5, Math.min(18, Math.round(TAU * R / 0.1)));

  for (const s0 of segs) {
    if (prevOf.has(s0.id)) continue;               // not the first segment of its stem
    const sq = s0.sq !== undefined ? SQ_RING : null;
    const g0 = G.get(s0.id), n = sq ? sq.n : sidesFor(g0.R(0)), ridges = Math.max(3, Math.round(TAU * g0.R(0) / RIDGE));
    const shade = 0.85 + ((s0.id * 37) % 10) / 60, bc = s0.pl ? POLE_RGB : sq ? POST_RGB : BARK_RGB, rgb = [bc[0] * shade, bc[1] * shade, bc[2] * shade];
    let e1 = g0.u, e2 = cross(g0.ax, e1), arc = 0;
    if (sq) { const ca = Math.cos(s0.sq), sa = Math.sin(s0.sq); e1 = nrm([g0.u[0] * ca + e2[0] * sa, g0.u[1] * ca + e2[1] * sa, g0.u[2] * ca + e2[2] * sa]); e2 = cross(g0.ax, e1); }
    const kind = kindOf(s0), par = byId.get(s0.parent);
    let first;
    if (kind) {
      // a branch: its tube starts inside its parent, at the parent's axis where the branch leaves it (its knot)
      const J = par.b, d = Math.max(0, dot(sub(s0.a, J), g0.ax));
      const knot = perp(J, e1, e2, g0.R(0) * 0.7, n, ridges, -d, sq);
      knot.z = 0; knot.inside = true;
      first = perp(s0.a, e1, e2, g0.R(0), n, ridges, 0, sq); first.z = 0;
      quads.push([s0, knot, first, 0, 0, rgb, null, true]);
      junctions.push([par, s0, kind]);
    } else first = perp(s0.a, e1, e2, g0.R(0), n, ridges, 0, sq), first.z = 0;
    let s = s0, prev = first;
    for (;;) {
      const g = G.get(s.id), L = g.L, nx = nextOf.get(s.id);
      // where rings go along s: its ends, and close together near any union (kerfs are cut out of the quads later)
      const zs = new Set([L]);
      // (a twig's union is too small to need a fillet of its own rings)
      const near = (zc, r, dir) => { if (r < 0.08) return; for (const q of lod ? [0.6, 1.5] : [0.35, 0.8, 1.4, 2.2]) { const z = zc + dir * q * r; if (z > 0.01 && z < L - 0.01) zs.add(z); } };
      if (kind && s === s0) near(0, g.R(0), 1);
      const bk = (kids.get(s.id) || []).filter((k) => k !== nx);
      const bkPrev = prevOf.has(s.id) ? (kids.get(prevOf.get(s.id).id) || []).filter((k) => k !== s) : [];
      if (bk.length) near(L, Math.max(...bk.map((k) => G.get(k.id).R(0))), -1);
      if (bkPrev.length) near(0, Math.max(...bkPrev.map((k) => G.get(k.id).R(0))), 1);
      const step = lod || g.R(L / 2) < 0.08 ? Infinity : Math.max(0.6, 3 * g.R(L / 2));      // long straight runs need few rings
      for (let z = step; z < L - step / 2; z += step) zs.add(z);
      const list = [...zs].sort((a, b) => a - b);
      const owners = new Int32Array(n);
      for (let k = 0; k < n; k++) {
        const a = sq ? (sq.A[k] + sq.A[k + 1]) / 2 : (k + 0.5) / n * TAU;
        owners[k] = ownerAt(g, nrm([e1[0] * Math.cos(a) + e2[0] * Math.sin(a), e1[1] * Math.cos(a) + e2[1] * Math.sin(a), e1[2] * Math.cos(a) + e2[2] * Math.sin(a)]));
      }
      let z0 = 0;
      for (const z of list) {
        let r;
        if (z >= L - 1e-9 && nx) {
          const gn = G.get(nx.id);
          r = miter(s.b, g.ax, gn.ax, e1, e2, Math.max(g.R(L), gn.R(0)), n, ridges, arc + L, sq);
        } else r = perp([s.a[0] + g.ax[0] * z, s.a[1] + g.ax[1] * z, s.a[2] + g.ax[2] * z], e1, e2, g.R(z), n, ridges, arc + z, sq);
        r.z = z;
        quads.push([s, prev, r, z0, z, rgb, owners, false]);
        prev = r; z0 = z;
      }
      // a tip that nothing carries on from, and that the saw has not made a face of: closed with a short cone
      if (!nx && !s.f.lo) {
        const tip = [s.b[0] + g.ax[0] * g.R(L) * 0.6, s.b[1] + g.ax[1] * g.R(L) * 0.6, s.b[2] + g.ax[2] * g.R(L) * 0.6];
        const r = ring(n); r.gy = arc + L + g.R(L) * 0.6; r.z = L;
        for (let k = 0; k <= n; k++) { r.p.set(tip, k * 3); r.e.set(g.ax, k * 3); r.gx[k] = prev.gx[k]; }
        quads.push([s, prev, r, L, L, rgb, owners, false, true]);
      }
      if (!nx) break;
      const gn = G.get(nx.id);
      e1 = nrm(turn(e1, g.ax, gn.ax)); e2 = cross(gn.ax, e1);
      arc += L; s = nx;          // the joint ring is the end of s and the start of nx: bent with either segment's end
    }
  }

  // ---- unions: where a branch meets its parent, both tubes go out onto one smooth surface ----
  {
    const at = new Map();                       // parent id -> its junction
    for (const [p, b, kind] of junctions) { let j = at.get(p.id); if (!j) at.set(p.id, j = { p, c: nextOf.get(p.id), bs: [] }); j.bs.push([b, kind]); }
    const bySeg = new Map();
    for (const q of quads) { let l = bySeg.get(q[0].id); if (!l) bySeg.set(q[0].id, l = []); l.push(q); }
    const ringsOf = (sg) => { const out = []; for (const q of bySeg.get(sg.id) || []) out.push(q[1], q[2]); return out; };
    for (const j of at.values()) {
      const P = j.p, gp = G.get(P.id), J = P.b, C = j.c, gc = C && G.get(C.id);
      const flat = !prevOf.get(P.id);   // (no wood below the parent: it ends flat there, model/shape.js collarOf)
      const stemD = (x) => Math.min(capsule(x, P.a, P.b, gp.R(0), gp.R(gp.L), flat), C ? capsule(x, C.a, C.b, gc.R(0), gc.R(gc.L)) : Infinity);
      const reach = Math.max(...j.bs.map(([b]) => G.get(b.id).R(0))) * 2.6;
      if (reach < 0.2) continue;           // small branches: no fillet worth the work
      // a fillet of size k round the branch, fading to nothing `reach` from the union so that it ends smoothly
      const fade = (x) => { const d = Math.hypot(x[0] - J[0], x[1] - J[1], x[2] - J[2]) / reach; if (d >= 1) return 0; if (d <= 0.4) return 1; const t = (d - 0.4) / 0.6; return 1 - t * t * (3 - 2 * t); };
      const blend = (a, b, k) => (k > 1e-5 ? smin(a, b, k) : Math.min(a, b));
      const br = j.bs.map(([b, kind]) => { const g = G.get(b.id), rb = g.R(0); return { b, g, rb, k: kind === 2 ? 0.06 * rb : 0.8 * rb, d: (x) => capsule(x, J, b.b, rb, g.R(g.L)) }; });
      const all = (x) => { const w = fade(x); let f = stemD(x); for (const q of br) f = blend(f, q.d(x), q.k * w); return f; };
      // push ring r's points out along their own directions onto F's surface. Where the parent's and a branch's
      // skins both land on it, each keeps the part nearer its own stem and leaves the other a hair under it
      // (`under`), so they meet in one clean line across the fillet instead of overlapping
      const march = (r, F, under) => {
        const n = r.n; r.nr = r.nr || new Float64Array((n + 1) * 3);
        for (let k = 0; k <= n; k++) {
          const p = [r.p[k * 3], r.p[k * 3 + 1], r.p[k * 3 + 2]], e = [r.e[k * 3], r.e[k * 3 + 1], r.e[k * 3 + 2]];
          if (Math.hypot(p[0] - J[0], p[1] - J[1], p[2] - J[2]) > reach * 1.2) continue;
          if (F(p) >= 0) continue;
          const maxT = reach * 0.6; let t0 = 0, t1 = 0, ok = false;
          for (let q = 1; q <= 6; q++) { t1 = maxT * q / 6; const x = [p[0] + e[0] * t1, p[1] + e[1] * t1, p[2] + e[2] * t1]; if (F(x) >= 0) { ok = true; break; } t0 = t1; }
          if (!ok) continue;
          for (let q = 0; q < 7; q++) { const tm = (t0 + t1) / 2, x = [p[0] + e[0] * tm, p[1] + e[1] * tm, p[2] + e[2] * tm]; if (F(x) >= 0) t1 = tm; else t0 = tm; }
          const x = [p[0] + e[0] * t1, p[1] + e[1] * t1, p[2] + e[2] * t1];
          // the normal: the surface's gradient there
          const h = 0.004, gx = F([x[0] + h, x[1], x[2]]) - F([x[0] - h, x[1], x[2]]), gy = F([x[0], x[1] + h, x[2]]) - F([x[0], x[1] - h, x[2]]), gz = F([x[0], x[1], x[2] + h]) - F([x[0], x[1], x[2] - h]);
          const nn = nrm([gx, gy, gz]);
          if (under(x)) { x[0] -= nn[0] * 0.006; x[1] -= nn[1] * 0.006; x[2] -= nn[2] * 0.006; }
          r.p.set(x, k * 3);
          r.nr.set(nn, k * 3);
        }
      };
      // the parent's stem a little way either side of the union, then each branch's base
      const stem = new Set([P]);
      for (let q = P, i = 0; i < 3 && (q = prevOf.get(q.id)); i++) stem.add(q);
      for (let q = C, i = 0; q && i < 3; q = nextOf.get(q.id), i++) stem.add(q);
      const seen = new Set();
      for (const sg of stem) for (const r of ringsOf(sg)) if (!r.inside && !seen.has(r)) { seen.add(r); march(r, all, (x) => br.some((b) => b.d(x) < stemD(x))); }
      for (const q of br) {
        const F = (x) => blend(stemD(x), q.d(x), q.k * fade(x));
        for (const sg of [q.b, nextOf.get(q.b.id)]) if (sg) for (const r of ringsOf(sg)) if (!r.inside && !seen.has(r)) { seen.add(r); march(r, F, (x) => stemD(x) < q.d(x)); }
      }
    }
  }

  return { G, quads, junctions, nextOf, prevOf, ownerAt };
}

// Which axial spans of fibre i of segment s (length L) are still there: whole, less its kerfs, or trimmed by a
// split (model/bark.js, which also carries them out to the bark along the slope of the cut, D171)
const spansOf = fibreSpans;
const there = (s, i, z, L) => spansOf(s, i, L).some(([a, b]) => z >= a - 1e-6 && z <= b + 1e-6 && b - a > 0.002);

/**
 * Bark (with its colours, normals and grain) and foliage for segments segs (piece-local). mark: the X ({c, n},
 * model/world.js), drawn on whichever of these segments its centre is on. lod 1 is the cheap skin for dormant
 * yard trees. cache: an object kept with the piece, so its shape is reused while only its cuts change. Returns
 * {pos, col, nrm, grn, lpos, barkSpan, leafSeg}: bark: [seg id, first vertex, t0, t1] per quad (six vertices: p00
 * p10 p11 p00 p11 p01, the first two bent with the segment at t0, the rest at t1); leaves: [seg id, first vertex,
 * count] (for bending, view.js).
 */
export function woodInto(segs, mark = null, lod = 0, cache = null) {
  let sh;
  if (cache) {
    let key = `${lod}|${CFG.STEM_BEND}|${CFG.INCLUDED_ANGLE}|${CFG.INCLUDED_RATIO}`;
    for (const g of segs) key += `|${g.id},${g.parent},${g.a},${g.b},${g.r0},${g.r1},${g.f.N}`;
    if (cache.key !== key) { cache.key = key; cache.shape = shapeOf(segs, lod); }
    sh = cache.shape;
  } else sh = shapeOf(segs, lod);
  const { G, quads, junctions, nextOf, prevOf, ownerAt } = sh;
  const P = new Buf(1 << 16), C = new Buf(1 << 16), Nn = new Buf(1 << 16), Gr = new Buf(1 << 15), lpos = [];
  const barkSpan = [], leafSeg = [];
  // a point f of the way from ring r0's point k to ring r1's
  const put = (r0, r1, k, f, rgb) => {
    const i = k * 3, g = 1 - f;
    P.p3(r0.p[i] * g + r1.p[i] * f, r0.p[i + 1] * g + r1.p[i + 1] * f, r0.p[i + 2] * g + r1.p[i + 2] * f);
    const n0 = r0.nr && (r0.nr[i] || r0.nr[i + 1] || r0.nr[i + 2]) ? r0.nr : r0.e, n1 = r1.nr && (r1.nr[i] || r1.nr[i + 1] || r1.nr[i + 2]) ? r1.nr : r1.e;
    Nn.p3(n0[i] * g + n1[i] * f, n0[i + 1] * g + n1[i + 1] * f, n0[i + 2] * g + n1[i + 2] * f);
    Gr.p2(r0.gx[k] * g + r1.gx[k] * f, r0.gy * g + r1.gy * f);
    C.p3(rgb[0], rgb[1], rgb[2]);
  };
  // the four corners of a piece of bark: f0 / f1 (fractions of the quad along the stem) at its two edges, k and k + 1
  const chains = new Map();          // the stem a few segments either way of a segment (model/bark.js)
  const chain = (m, s) => { const key = (m === prevOf ? -1 : 1) * (s.id + 1); let l = chains.get(key); if (!l) { l = []; for (let q = m.get(s.id); q && l.length < 4; q = m.get(q.id)) l.push(q); chains.set(key, l); } return l; };
  const piece = (s, L, r0, r1, k, z0, dz, a0, a1, b0, b1, rgb) => {
    barkSpan.push(s.id, P.n / 3, (z0 + dz * (a0 + b0) / 2) / L, (z0 + dz * (a1 + b1) / 2) / L);
    put(r0, r1, k, a0, rgb); put(r0, r1, k + 1, b0, rgb); put(r0, r1, k + 1, b1, rgb);
    put(r0, r1, k, a0, rgb); put(r0, r1, k + 1, b1, rgb); put(r0, r1, k, a1, rgb);
  };
  for (const [s, r0, r1, z0, z1, rgb, owners, , cap] of quads) {
    const g = G.get(s.id), L = g.L, n = r0.n, dz = z1 - z0;
    for (let k = 0; k < n; k++) {
      if (!owners) { piece(s, L, r0, r1, k, z0, dz, 0, 1, 0, 1, rgb); continue; }
      const own = owners[k];
      if (dz < 1e-6) { if (there(s, own, cap ? L - 1e-4 : z0, L)) piece(s, L, r0, r1, k, z0, dz, 0, 1, 0, 1, rgb); continue; }
      // the parts of this quad where the fibre behind it is still there (a kerf cuts a slot out of it), found at
      // each of its two edges, so a slanted cut runs slanted across it (D171)
      const stem = [chain(prevOf, s), chain(nextOf, s)];
      const Rb = g.R((z0 + z1) / 2), Rf = Rb / 1.075, X = g.Ly.X[own] * Rf, Y = g.Ly.Y[own] * Rf;
      const at = (kk) => { const e = [r0.e[kk * 3], r0.e[kk * 3 + 1], r0.e[kk * 3 + 2]]; return barkSpans(s, own, L, Rf, dot(e, g.u) * Rb - X, dot(e, g.v) * Rb - Y, stem); };
      const A = at(k), B = at(k + 1), fr = (z) => (Math.min(z1, Math.max(z0, z)) - z0) / dz, min = Math.min(0.002, dz * 0.999);
      for (let q = 0; q < A.length; q++) {
        const a0 = fr(A[q][0]), a1 = fr(A[q][1]), b0 = fr(B[q][0]), b1 = fr(B[q][1]);
        if (Math.max(a1 - a0, b1 - b0) * dz <= min) continue;
        piece(s, L, r0, r1, k, z0, dz, a0, a1, b0, b1, rgb);
      }
    }
  }
  const pos = { push: (...v) => { for (const x of v) { P.room(1); P.a[P.n++] = x; } }, get length() { return P.n; } };
  const col = { push: (...v) => { for (const x of v) { C.room(1); C.a[C.n++] = x; } } };
  const nor = { push: (...v) => { for (const x of v) { Nn.room(1); Nn.a[Nn.n++] = x; } } };
  const grn = { push: (...v) => { for (const x of v) { Gr.room(1); Gr.a[Gr.n++] = x; } } };

  // ---- the seam of an included fork: dark bark caught in the crease, facing the other stem ----
  for (const [p, s, kind] of junctions) {
    if (kind !== 2) continue;
    const g = G.get(s.id), o = nextOf.get(p.id); if (!o || o === s) continue;
    const oa = G.get(o.id).ax, sa = g.ax, c = dot(oa, sa), d = nrm([oa[0] - c * sa[0], oa[1] - c * sa[1], oa[2] - c * sa[2]]);
    const ac = Math.atan2(dot(d, g.v), dot(d, g.u)), r0 = g.R(0), z1 = Math.min(g.L, 2.5 * r0), w = 0.3;
    const pt = (ang, z, rr) => { const cx = Math.cos(ang) * rr, sy = Math.sin(ang) * rr; return [s.a[0] + sa[0] * z + g.u[0] * cx + g.v[0] * sy, s.a[1] + sa[1] * z + g.u[1] * cx + g.v[1] * sy, s.a[2] + sa[2] * z + g.u[2] * cx + g.v[2] * sy]; };
    const z0 = -0.5 * r0, rr = r0 * 1.04;
    const q = [pt(ac - w, z0, rr), pt(ac + w, z0, rr), pt(ac + w, z1, rr * 0.99), pt(ac - w, z1, rr * 0.99)];
    barkSpan.push(s.id, pos.length / 3, 0, Math.min(1, z1 / g.L));
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...q[i]); nor.push(d[0], d[1], d[2]); grn.push(0, 0); col.push(...SEAM_RGB); }
  }

  // ---- the X, on the bark where the bark still is ----
  if (mark) {
    const s = segs.find((g) => onSeg(g, mark.c));
    if (s) paintX(s, G.get(s.id), mark, ownerAt, there, { pos, col, nor, grn, barkSpan });
  }

  // ---- house numbers painted down a square post's side faces (D212), where its wood still is ----
  for (const s of segs) if (s.lb && s.sq !== undefined) paintNumber(s, G.get(s.id), ownerAt, there, { pos, col, nor, grn, barkSpan });

  for (const s of segs) if (s.leaf > 0) {
    const r = 0.3 + s.leaf * 0.18;
    leafSeg.push(s.id, lpos.length / 3, ico.count);
    for (let i = 0; i < ico.count; i++) lpos.push(s.b[0] + ico.getX(i) * r, s.b[1] + ico.getY(i) * r * 0.8, s.b[2] + ico.getZ(i) * r);
  }
  return { pos: P.out(), col: C.out(), nrm: Nn.out(), grn: Gr.out(), lpos, barkSpan, leafSeg };
}

/** Is piece-local point c on segment s's axis (within a third of its radius)? */
function onSeg(s, c) {
  const t = segParam(s, c); if (t < 0 || t > 1) return false;
  const ax = segAxis(s), L = segLen(s), r = s.r0 + (s.r1 - s.r0) * t;
  const d = [c[0] - s.a[0] - ax[0] * t * L, c[1] - s.a[1] - ax[1] * t * L, c[2] - s.a[2] - ax[2] * t * L];
  return Math.hypot(d[0], d[1], d[2]) < r / 3;
}

/**
 * A house number (s.lb = [text, m from the segment's base to the top of its first digit, normal of one side face
 * x, y, z]) down both side faces of a square stem, one digit under the next, each dot a small square of silver
 * paint just off the face. Dots past the segment's ends are left to the next segment (which has the same number).
 */
function paintNumber(s, g, ownerAt, there, out) {
  const { ax, L } = g, [text, top, nx, ny, nz] = s.lb, D = 0.075, GAP = 0.02, dot3 = D / 5, w = dot3 * 0.92;
  for (const sg of [1, -1]) {
    const n = nrm([nx * sg, ny * sg, nz * sg]), t = cross(ax, n), own = ownerAt(g, n);
    let z0 = top;
    for (const ch of text) {
      const bits = DIGITS[ch.charCodeAt(0) - 48];
      if (bits) for (let row = 0; row < 5; row++) for (let col = 0; col < 3; col++) {
        if (bits[row * 3 + col] !== '1') continue;
        const zc = z0 - (row + 0.5) * dot3;
        if (zc < 0 || zc > L || !there(s, own, zc, L)) continue;
        const h = g.R(zc) * SQ + 0.002, xc = (col - 1) * dot3;      // (t turns with the face: left to right from either side)
        const C = [s.a[0] + ax[0] * zc + n[0] * h + t[0] * xc, s.a[1] + ax[1] * zc + n[1] * h + t[1] * xc, s.a[2] + ax[2] * zc + n[2] * h + t[2] * xc];
        const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [C[0] + t[0] * a * w / 2 + ax[0] * b * w / 2, C[1] + t[1] * a * w / 2 + ax[1] * b * w / 2, C[2] + t[2] * a * w / 2 + ax[2] * b * w / 2]);
        out.barkSpan.push(s.id, out.pos.length / 3, Math.max(0, (zc - w / 2) / L), Math.min(1, (zc + w / 2) / L));
        const idx = sg > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (const i of idx) { out.pos.push(...q[i]); out.nor.push(...n); out.grn.push(0, 0); out.col.push(...NUM_RGB); }
      }
      z0 -= D + GAP;
    }
  }
}

function paintX(s, g, mark, ownerAt, there, out) {
  const { u, v, L, ax } = g;
  const dirAt = (a) => [u[0] * Math.cos(a) + v[0] * Math.sin(a), u[1] * Math.cos(a) + v[1] * Math.sin(a), u[2] * Math.cos(a) + v[2] * Math.sin(a)];
  const at = (ang, z) => { const e = dirAt(ang), h = g.R(z) + 0.006; return [s.a[0] + ax[0] * z + e[0] * h, s.a[1] + ax[1] * z + e[1] * h, s.a[2] + ax[2] * z + e[2] * h]; };
  const zc = segParam(s, mark.c) * L, n = mark.n;
  const a0 = Math.atan2(dot(n, v), dot(n, u)), R0 = g.R(zc);
  const HZ = PAINT.H / 2, HA = Math.min(PAINT.W / 2, R0 * 1.1), WW = PAINT.LINE / 2, NQ = 8;
  const sl = Math.hypot(HZ, HA), pz = HA / sl, pa = HZ / sl;      // across the stroke, in (z, arc)
  for (const sg of [1, -1]) {
    const pt = (j, e) => { const t = -1 + 2 * j / NQ, z = zc + t * HZ + e * -sg * pz * WW, arc = sg * t * HA + e * pa * WW; return [z, a0 + arc / R0]; };
    for (let j = 0; j < NQ; j++) {
      const [z00, g00] = pt(j, -1), [z10, g10] = pt(j, 1), [z01, g01] = pt(j + 1, -1), [z11, g11] = pt(j + 1, 1);
      const zm = (z00 + z11) / 2, own = ownerAt(g, dirAt((g00 + g11) / 2));
      if (zm >= 0 && zm <= L && !there(s, own, zm, L)) continue;
      const first = out.pos.length / 3;
      out.barkSpan.push(s.id, first, Math.min(1, Math.max(0, (z00 + z10) / 2 / L)), Math.min(1, Math.max(0, (z01 + z11) / 2 / L)));
      const P = [at(g00, z00), at(g10, z10), at(g11, z11), at(g01, z01)], e = dirAt((g00 + g11) / 2);
      const sh = 0.9 + 0.1 * Math.sin(j * 2.7 + sg);                // uneven, as sprayed
      for (const i of [0, 1, 2, 0, 2, 3]) { out.pos.push(...P[i]); out.nor.push(...e); out.grn.push(0, 0); out.col.push(PAINT.RGB[0] * sh, PAINT.RGB[1] * sh, PAINT.RGB[2] * sh); }
    }
  }
}

// ---- cut faces: end grain where the saw (or a break) has ended fibres (D164) ----
// Each face is the cells of the fibres that end there, in the plane across the stem, drawn with the stem's growth
// rings (seg.g rings at each end, from the pith out) and any buried knot (seg.kn) the plane passes through, with the
// knot's own rings. The rings are drawn in the shader from each point's place on the face, so they are as fine as
// real rings whatever the fibre pitch.

/** The knots of segment s that cross the plane z along it (radius R there): up to two, [cx, cy, ux, uy, a, b, rings]. */
function knotsAt(s, z, R, ax, u, v) {
  const out = [];
  for (const k of s.kn || []) {
    const d = [k[1], k[2], k[3]], up = d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2];
    if (up < 0.05) continue;
    const t = (z - k[0]) / up; if (t <= 0) continue;
    const px = d[0] - ax[0] * up, py = d[1] - ax[1] * up, pz = d[2] - ax[2] * up, sp = Math.hypot(px, py, pz);
    if (sp < 1e-3) continue;
    const rho = sp * t; if (rho > R * 0.98) continue;             // the branch has left the stem below this plane
    const ux = (px * u[0] + py * u[1] + pz * u[2]) / sp, uy = (px * v[0] + py * v[1] + pz * v[2]) / sp;
    const r = k[4] * Math.min(1, Math.max(0.25, rho / R));      // a knot is a cone: thin near the pith
    out.push([ux * rho, uy * rho, ux, uy, Math.min(4 * r, r / Math.max(0.25, up)), r, Math.max(1, (k[6] >= 0 ? k[6] : k[5] + 5) - k[5])]);
    if (out.length === 2) break;
  }
  return out;
}

/**
 * The cut faces of segments segs (piece-local). Returns {pos, nrm, fc, k1, k2, k3, k4, span}: per vertex its face
 * coordinates (x, y from the pith in m, rings per m, 1) and two knots (centre and direction; half-lengths and
 * rings); span: [seg id, first vertex, count, t] per face, for bending.
 */
export function cutFaces(segs, rooted = false) {
  const ids = new Set(segs.map((s) => s.id)), goesOn = new Set();
  for (const g of segs) if (g.parent >= 0) { const q = segs.find((x) => x.id === g.parent); if (q && Math.abs(g.a[0] - q.b[0]) + Math.abs(g.a[1] - q.b[1]) + Math.abs(g.a[2] - q.b[2]) < 1e-3) goesOn.add(q.id); }
  const P = new Buf(), Nn = new Buf(), FC = new Buf(), K1 = new Buf(), K2 = new Buf(), K3 = new Buf(), K4 = new Buf(), span = [];
  let nv = 0;
  for (const s of segs) {
    const f = s.f; if (!f.ncut && !f.lo) continue;
    const L = segLen(s), Ly = layout(f.N, f.G), ax = segAxis(s), { u, v } = bundleBasis(ax), g = s.g || [12, 12];
    const faces = new Map();
    const add = (z, dir, i) => { const key = Math.round(z * 400) * 2 + (dir > 0 ? 1 : 0); let e = faces.get(key); if (!e) faces.set(key, e = { z, dir, cells: [] }); e.cells.push(i); };
    for (let i = 0; i < f.n; i++) {
      for (const [a, b] of spansOf(s, i, L)) {
        if (b - a <= 0.002) continue;
        // an end inside the segment, or the segment's own end where the wood was parted there (f.lo: it has been
        // trimmed) and nothing carries on: the butt of a felled piece, the top of a stump
        if (a > 0.001 || (f.lo && (s.parent < 0 ? !rooted : !ids.has(s.parent)))) add(a, -1, i);
        if (b < L - 0.001 || (f.lo && !goesOn.has(s.id))) add(b, 1, i);
      }
    }
    for (const e of faces.values()) {
      const R = s.r0 + (s.r1 - s.r0) * Math.min(1, Math.max(0, e.z / L)), h = Ly.cs * R / 2, zz = e.z + e.dir * 0.0005;
      // (the growth rings the fibres were laid out from, so each fibre ring's edges are drawn ring edges, D176)
      const rings = (f.G > 0 ? f.G : g[0] + (g[1] - g[0]) * Math.min(1, Math.max(0, e.z / L))) / Math.max(0.01, R);
      const kn = knotsAt(s, e.z, R, ax, u, v), ka = kn[0] || [0, 0, 1, 0, 0, 0, 0], kb = kn[1] || [0, 0, 1, 0, 0, 0, 0];
      const c = [s.a[0] + ax[0] * zz, s.a[1] + ax[1] * zz, s.a[2] + ax[2] * zz], first = nv;
      const Rs = R * 1.075;
      let cellW = 0;        // this cell's ring: how many fibres round it, negative for a ring set half a step round (D176)
      const vert = (x, y) => {
        // corners at the rim go out to the bark's own radius, so the face meets the bark instead of stepping
        const rc = Math.hypot(x, y); if (rc > R * 0.999) { x *= Rs / rc; y *= Rs / rc; }
        let px = x, py = y;
        // square lumber: the same cells, on the square (D212), its growth rings round the pith as sawn lumber shows them
        if (s.sq !== undefined) [px, py] = toSquare(x, y, s.sq);
        P.p3(c[0] + u[0] * px + v[0] * py, c[1] + u[1] * px + v[1] * py, c[2] + u[2] * px + v[2] * py);
        Nn.p3(ax[0] * e.dir, ax[1] * e.dir, ax[2] * e.dir);
        FC.p2(px, py); FC.p2(rings, cellW);
        K1.p2(ka[0], ka[1]); K1.p2(ka[2], ka[3]); K2.p2(ka[4], ka[5]); K2.p2(ka[6], kn.length > 0 ? 1 : 0);
        K3.p2(kb[0], kb[1]); K3.p2(kb[2], kb[3]); K4.p2(kb[4], kb[5]); K4.p2(kb[6], kn.length > 1 ? 1 : 0);
        nv++;
      };
      // each fibre's cell: its piece of its ring, between the ring's edges and half way round to the fibres either side
      for (const i of e.cells) {
        const k = Ly.ring[i], m = Ly.cnt[k], j = i - Ly.start[k], ra = Ly.edge[k] * R, rb = Ly.edge[k + 1] * R;
        const t0 = 2 * Math.PI * (j + (k % 2 ? 0.5 : 0) - 0.5) / m, dt = 2 * Math.PI / m, steps = Math.max(1, Math.ceil(24 / m));
        cellW = k % 2 ? -m : m;
        for (let q = 0; q < steps; q++) {
          const a0 = t0 + dt * q / steps, a1 = t0 + dt * (q + 1) / steps, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
          const p0 = [ra * c0, ra * s0], p1 = [rb * c0, rb * s0], p2 = [rb * c1, rb * s1], p3 = [ra * c1, ra * s1];
          // (u, v, axis) is right-handed: counter-clockwise in u-v faces along the axis
          if (e.dir > 0) { vert(...p0); vert(...p1); vert(...p2); vert(...p0); vert(...p2); vert(...p3); }
          else { vert(...p0); vert(...p2); vert(...p1); vert(...p0); vert(...p3); vert(...p2); }
        }
      }
      span.push(s.id, first, nv - first, Math.min(1, Math.max(0, e.z / L)));
    }
  }
  return { pos: P.out(), nrm: Nn.out(), fc: FC.out(), k1: K1.out(), k2: K2.out(), k3: K3.out(), k4: K4.out(), span };
}

/** The end-grain material: growth rings round the pith, knots with their own rings (D164). */
export function faceMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec4 fc, k1, k2, k3, k4;\nvarying vec4 vFc, vK1, vK2, vK3, vK4;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFc = fc; vK1 = k1; vK2 = k2; vK3 = k3; vK4 = k4;');
    sh.fragmentShader = 'varying vec4 vFc, vK1, vK2, vK3, vK4;\n' +
      `vec3 endGrain(vec2 p, float rings) {
  float r = length(p), q = fract(r * rings + 0.04 * sin(atan(p.y, p.x) * 5.0));
  float late = smoothstep(0.62, 0.8, q) * (1.0 - smoothstep(0.9, 1.0, q));
  vec3 c = mix(vec3(0.88, 0.74, 0.5), vec3(0.66, 0.48, 0.27), late);
  return mix(vec3(0.45, 0.3, 0.16), c, smoothstep(0.003, 0.007, r));
}
// a faint line between the fibres of one ring (cw: fibres round it, negative = set half a step round; D176)
vec3 cells(vec3 c, vec2 p, float cw) {
  float m = abs(cw);
  if (m < 1.5) return c;
  float r = length(p), a = atan(p.y, p.x) / 6.2831853 * m - (cw < 0.0 ? 0.5 : 0.0) + 0.5;
  float d = abs(fract(a + 0.5) - 0.5) * 6.2831853 / m * r;      // m from the nearest divide
  return c * mix(0.8, 1.0, smoothstep(0.001, 0.0025, d));
}
vec3 knot(vec3 c, vec2 p, vec4 a, vec4 b) {
  if (b.w < 0.5) return c;
  vec2 d = p - a.xy; float al = dot(d, a.zw), ac = dot(d, vec2(-a.w, a.z));
  float e = length(vec2(al / max(1e-4, b.x), ac / max(1e-4, b.y)));
  if (e > 1.0) return c;
  float q = fract(e * b.z), late = smoothstep(0.55, 0.8, q) * (1.0 - smoothstep(0.9, 1.0, q));
  vec3 k = mix(vec3(0.55, 0.36, 0.18), vec3(0.36, 0.22, 0.11), late);
  return mix(k, vec3(0.2, 0.13, 0.07), smoothstep(0.82, 0.98, e));
}
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 c = cells(endGrain(vFc.xy, vFc.z), vFc.xy, vFc.w);
    c = knot(c, vFc.xy, vK1, vK2);
    c = knot(c, vFc.xy, vK3, vK4);
    diffuseColor.rgb *= c;
  }`);
  };
  m.customProgramCacheKey = () => 'end-grain';
  return m;
}
