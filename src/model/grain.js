// Grain through branch unions (one shape for wood, step 3, D199). Pure: host and client compute the same from the
// tree; only the saw's cuts through it are sent (the `tail` event).
//
// Real wood: each year a branch's new wood forms first and turns down at the union, running along the stem below it
// and round its sides (the branch collar). The stem's new wood forms later and parts round the branch, closing over
// it from above. So a branch is anchored by grain that runs down into the stem, not butted onto it.
//
// Here: every fibre of a branch's first segment carries on past where it leaves the parent's bark as a tail that
// curves from the branch's direction to down the parent, in the parent's outer wood, fanning round it. Tails are
// longest on the branch's underside (TAIL_LEN branch diameters), shorter on its sides and almost nothing on top. A
// saw cut through a tail leaves only the length above the cut holding (seg.tc). The union's strength is then the
// collar's section (the drawn flare, model/shape.js) over the fibres that are still anchored, against the branch's
// own round: wider, so stronger, while the tails hold. Where two stems near the same size fork tightly, the facing
// sides meet bark instead of wood (included bark) and those fibres do not bond: that union is weak and splits.

import { CFG } from '../config.js';
import { layout, bundleBasis } from './fibres.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const axisOf = (s) => nrm(sub(s.b, s.a));
const segLen = (s) => len(sub(s.b, s.a));

/**
 * The other stem of a tight fork of two stems near the same size (included bark), or null: for a branch, the stem
 * it leaves when it leaves at less than INCLUDED_ANGLE and is at least INCLUDED_RATIO of its radius; for a stem
 * that carries on, a sibling that leaves it so.
 */
export function forkOf(world, s, loose = false) {
  if (!world || s.parent < 0) return null;
  const P = world.segs.get(s.parent);
  if (!P || P.piece !== s.piece && !loose) return null;
  const sa = axisOf(s), cId = world.stemNext(P.id);
  const tight = (o) => {
    if (!o || o.piece !== P.piece && !loose) return false;
    const c = Math.max(-1, Math.min(1, dot(axisOf(o), sa)));
    return Math.acos(c) < CFG.INCLUDED_ANGLE && Math.min(o.r0, s.r0) / Math.max(1e-6, Math.max(o.r0, s.r0)) > CFG.INCLUDED_RATIO;
  };
  if (cId === s.id) { for (const k of world.kids(P.id)) if (k !== s.id && tight(world.segs.get(k))) return world.segs.get(k); return null; }
  const C = cId !== undefined && cId !== null ? world.segs.get(cId) : null;
  return tight(C) ? C : null;
}

/** Does segment s have grain running down into its parent (a branch's first segment, not a stem carrying on)? */
export function hasTails(world, s, loose = false) {
  if (!world || s.parent < 0) return false;
  const P = world.segs.get(s.parent);
  return !!P && (P.piece === s.piece || loose) && world.stemNext(P.id) !== s.id && !forkOf(world, s, loose);
}

/**
 * The tails of branch segment s: {P, n, len: Float32Array (m, each fibre's tail), z0: Float32Array (m along the
 * branch where each fibre leaves the parent's bark), pts(i, k): fibre i's tail as k+1 points from where it leaves
 * the branch to its end (segment-local, unbent)}. null where s has none.
 */
export function tailsOf(world, s, loose = false) {
  if (!hasTails(world, s, loose)) return null;
  const P = world.segs.get(s.parent), f = s.f, Ly = layout(f.N, f.G), n = Ly.n;
  const sa = axisOf(s), { u, v } = bundleBasis(sa), pa = axisOf(P), Lp = segLen(P);
  // down the parent, as seen across the branch: the branch's underside
  let dn = [-pa[0] + sa[0] * dot(pa, sa), -pa[1] + sa[1] * dot(pa, sa), -pa[2] + sa[2] * dot(pa, sa)];
  if (len(dn) < 1e-3) dn = u.slice();
  dn = nrm(dn);
  const du = dot(dn, u), dv = dot(dn, v), rb = s.r0, Rp = P.r1, D = 2 * rb * (CFG.TAIL_LEN ?? 1.5);
  const tl = new Float32Array(n), z0 = new Float32Array(n);
  // where fibre i leaves the parent's bark: its line a + sa z + (uX + vY) rb is past the parent's radius
  const radial = (p) => { const q = sub(p, P.b), a = dot(q, pa); return len([q[0] - pa[0] * a, q[1] - pa[1] * a, q[2] - pa[2] * a]); };
  for (let i = 0; i < n; i++) {
    const X = Ly.X[i], Y = Ly.Y[i], rho = Math.hypot(X, Y);
    const c = rho > 1e-6 ? (X * du + Y * dv) / rho : 0;
    tl[i] = D * ((1 + c) / 2) ** 2 * Math.min(1, 0.4 + rho);
    let lo = 0, hi = Math.max(segLen(s), Rp * 4);
    const at = (z) => [s.a[0] + sa[0] * z + (u[0] * X + v[0] * Y) * rb, s.a[1] + sa[1] * z + (u[1] * X + v[1] * Y) * rb, s.a[2] + sa[2] * z + (u[2] * X + v[2] * Y) * rb];
    if (radial(at(0)) >= Rp) hi = 0;
    for (let k = 0; k < 20 && hi > 0; k++) { const m = (lo + hi) / 2; if (radial(at(m)) < Rp) lo = m; else hi = m; }
    z0[i] = hi;
  }
  const pts = (i, k = 6) => {
    const X = Ly.X[i], Y = Ly.Y[i], rho = Math.hypot(X, Y), L = tl[i];
    const S = [s.a[0] + sa[0] * z0[i] + (u[0] * X + v[0] * Y) * rb, s.a[1] + sa[1] * z0[i] + (u[1] * X + v[1] * Y) * rb, s.a[2] + sa[2] * z0[i] + (u[2] * X + v[2] * Y) * rb];
    // in the parent's outer wood: as deep under its bark as the fibre is inside the branch's
    const depth = (1 - rho) * rb * 0.5, Rk = Math.max(0.2 * Rp, Rp - depth);
    // the side of the parent it runs down, fanned out round it by how far across the branch it started
    const q0 = sub(S, P.b), h0 = dot(q0, pa), r0v = nrm([q0[0] - pa[0] * h0, q0[1] - pa[1] * h0, q0[2] - pa[2] * h0]);
    let mid = [s.b[0] - P.b[0], s.b[1] - P.b[1], s.b[2] - P.b[2]]; const hm = dot(mid, pa);
    mid = [mid[0] - pa[0] * hm, mid[1] - pa[1] * hm, mid[2] - pa[2] * hm];
    if (len(mid) < 1e-6) mid = r0v.slice();
    mid = nrm(mid);
    const side = nrm([pa[1] * mid[2] - pa[2] * mid[1], pa[2] * mid[0] - pa[0] * mid[2], pa[0] * mid[1] - pa[1] * mid[0]]);
    const ang0 = Math.atan2(dot(r0v, side), dot(r0v, mid));
    const out = [];
    for (let j = 0; j <= k; j++) {
      const t = j / k, a = ang0 * (1 + 0.5 * t), h = h0 - L * (0.9 * t * t + 0.1 * t);
      const e = [mid[0] * Math.cos(a) + side[0] * Math.sin(a), mid[1] * Math.cos(a) + side[1] * Math.sin(a), mid[2] * Math.cos(a) + side[2] * Math.sin(a)];
      const r = Rk + (radial(S) - Rk) * (1 - t) * (1 - t);
      out.push([P.b[0] + pa[0] * h + e[0] * r, P.b[1] + pa[1] * h + e[1] * r, P.b[2] + pa[2] * h + e[2] * r]);
    }
    return out;
  };
  return { P, n, len: tl, z0, pts, Lp };
}

/**
 * How much of fibre i's tail still anchors it, 0..1: a whole tail fully; one the saw went through, by the length
 * left above the cut, against the length of grain it takes shear along a fibre (two faces bonded) to carry the
 * fibre's breaking pull. (The fibre itself still runs on into the parent as the branch's knot, so a fibre whose
 * tail is gone holds where it is, as the branch's own wood would: the union loses only what the collar added.)
 */
export function anchored(s, i, tl) {
  const d = s.tc ? s.tc[i] : -1;
  if (!(d >= 0) || d >= tl) return 1;
  const need = CFG.MOR * CFG.FIBRE_PITCH / (2 * CFG.SHEAR);
  return Math.max(0, Math.min(1, d / Math.max(1e-6, need)));
}

const CACHE = new WeakMap();
/**
 * How strong the union is where segment s grows from its parent, as a multiple of the branch's own wood
 * (replaces COLLAR_STRENGTH and INCLUDED_STRENGTH, D199): the section modulus of the bonded fibres, each where its
 * tail holds it (the middle of what is left of its tail, seen end on down the branch), over that of all the branch's
 * fibres at its own radius. 1 where a stem simply carries on. loose: s has already come away from its
 * parent's piece (a joint rebuilt on a new host).
 */
export function unionStrength(world, s, loose = false) {
  if (!world || s.parent < 0) return 1;
  const P = world.segs.get(s.parent);
  if (!P || P.piece !== s.piece && !loose) return 1;
  const fork = forkOf(world, s, loose);
  const branch = world.stemNext(P.id) !== s.id;
  if (!branch && !fork) return 1;
  // (asked every step for every branch: kept until anything it depends on changes)
  const key = [P.id, fork ? fork.id : -1, s.tcv || 0, CFG.TAIL_LEN, CFG.INCLUDED_ANGLE, CFG.INCLUDED_RATIO, s.f.N, CFG.MOR, CFG.SHEAR, CFG.FIBRE_PITCH, loose];
  const c = CACHE.get(s);
  if (c && c.key.every((x, j) => x === key[j])) return c.k;
  const k = computeStrength(world, s, P, fork, loose);
  CACHE.set(s, { key, k });
  return k;
}

function computeStrength(world, s, P, fork, loose) {
  const f = s.f, Ly = layout(f.N, f.G), n = Ly.n, sa = axisOf(s), { u, v } = bundleBasis(sa), rb = s.r0;
  // where each fibre is anchored, across the branch: along its tail (the middle of it), seen end on down the branch.
  // On the underside that is well below the branch, so the union's section is deeper than the branch's own.
  const T = fork ? null : tailsOf(world, s, loose), PX = new Float32Array(n), PY = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    PX[i] = Ly.X[i]; PY[i] = Ly.Y[i];
    if (!T || T.len[i] < 1e-4) continue;
    const q = T.pts(i, 6), m = [0, 0, 0];
    for (const p of q) { m[0] += p[0] / q.length; m[1] += p[1] / q.length; m[2] += p[2] / q.length; }
    const d = sub(m, s.a);
    PX[i] = dot(d, u) / rb; PY[i] = dot(d, v) / rb;
  }
  // facing the other stem of a tight fork: bark between, no bond
  let fd = null;
  if (fork) {
    const oa = axisOf(fork), w = [oa[0] - sa[0] * dot(oa, sa), oa[1] - sa[1] * dot(oa, sa), oa[2] - sa[2] * dot(oa, sa)];
    if (len(w) > 1e-6) { const q = nrm(w); fd = [dot(q, u), dot(q, v)]; }
  }
  // section modulus for bending in the plane the branch hangs in (its weight, and whoever is on it, bend it down
  // toward its underside), with and without the union. (Across that plane the tails do not reach further than the
  // branch: a union is no stronger or weaker than the branch to the side.)
  const pa = axisOf(P);
  let dn = [-pa[0] + sa[0] * dot(pa, sa), -pa[1] + sa[1] * dot(pa, sa), -pa[2] + sa[2] * dot(pa, sa)];
  if (fd) dn = [fd[0] * u[0] + fd[1] * v[0], fd[0] * u[1] + fd[1] * v[1], fd[0] * u[2] + fd[1] * v[2]];   // a fork splits apart
  if (len(dn) < 1e-3) dn = u.slice();
  dn = nrm(dn);
  const bx = dot(dn, u), by = dot(dn, v);
  let I0 = 0, c0 = 0, A1 = 0, S1 = 0, I1 = 0, cmax1 = 0;
  const W = new Float32Array(n), Y1 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const X = Ly.X[i], Y = Ly.Y[i], rho = Math.hypot(X, Y), y0 = X * bx + Y * by;
    I0 += y0 * y0; c0 = Math.max(c0, Math.abs(y0));
    let w = 1;
    if (fd && rho > 0.2 && (X * fd[0] + Y * fd[1]) / rho > 0.35) w = 0;
    // (a tail the saw went through holds by what is left of it; past that the fibre holds as its knot does, where it is)
    const an = T ? anchored(s, i, T.len[i]) : 1;
    W[i] = w; Y1[i] = y0 + an * (PX[i] * bx + PY[i] * by - y0);
    A1 += w; S1 += w * Y1[i];
  }
  const yc = A1 > 0 ? S1 / A1 : 0;
  for (let i = 0; i < n; i++) { const d = Y1[i] - yc; I1 += W[i] * d * d; if (W[i] > 0) cmax1 = Math.max(cmax1, Math.abs(d)); }
  const Z0 = I0 / Math.max(1e-9, c0), Z1 = cmax1 > 0 ? I1 / cmax1 : 0;
  return Z1 / Math.max(1e-12, Z0);
}

const GEOM = new WeakMap();
/** tailsOf with every fibre's tail as K+1 points, kept while the union's shape is unchanged: {len, pts[i], K}. */
export function tailGeom(world, s, K = 6) {
  if (!hasTails(world, s)) return null;
  const P = world.segs.get(s.parent);
  const key = `${P.id}|${P.b}|${P.r1}|${s.a}|${s.b}|${s.r0}|${s.f.N}|${CFG.TAIL_LEN}|${K}`;
  const c = GEOM.get(s);
  if (c && c.key === key) return c.g;
  const T = tailsOf(world, s), pts = [];
  for (let i = 0; i < T.n; i++) pts.push(T.len[i] > 1e-4 ? T.pts(i, K) : null);
  const g = { len: T.len, pts, K };
  GEOM.set(s, { key, g });
  return g;
}

/** A saw cut through tails (world.apply 'tail'): fibre i[k]'s tail now holds only d[k] m below where it leaves the
 *  branch. */
export function cutTails(s, idx, d) {
  if (!s.tc) s.tc = new Array(s.f.n).fill(-1);
  for (let k = 0; k < idx.length; k++) { const i = idx[k]; if (s.tc[i] < 0 || d[k] < s.tc[i]) s.tc[i] = d[k]; }
  s.tcv = (s.tcv || 0) + 1;
}
