// The solid shape of wood, for collision (DESIGN.md 3.5; one shape for wood, step 2, D197). Pure: the sim makes
// Rapier colliders from it (sim.addCollider).
//
// The wood is what the fibres say is there (model/bark.js fibreSpans), inside the bark skin (1.075 x the fibre
// radius, as view/wood.js draws it), plus the collar where a branch flares into its parent. A segment is cut into
// slices along its length at every cut face and trimmed end. A slice no fibre is missing from is one round
// cylinder at the bark's radius (one hull of two rings round the stem where a collar flares it). In a slice the saw
// has been through, the fibres that end on the same faces (the same cut planes, or the slice's own ends) make one
// hull each, made of the corners of their cells, so a notch is an open wedge, a kerf a gap and a lengthwise half a
// half. Hulls are convex, so a group's hull fills in any hollow inside its own group and slice; each group is
// bounded by flat faces, so this stays near the wood.

import { CFG } from '../config.js';
import { layout, bundleBasis } from './fibres.js';
import { fibreSpans, endSlope } from './bark.js';

const TAU = Math.PI * 2;
const SKIN = 1.075;            // the bark's radius over the fibres' (view/wood.js skinOf)
const CLUSTER = 0.02;          // m: cut edges closer than this along a segment are one cut face

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const segLen = (s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]);
const axisOf = (s) => { const d = sub(s.b, s.a), l = Math.hypot(d[0], d[1], d[2]) || 1; return [d[0] / l, d[1] / l, d[2] / l]; };
/** Polynomial smooth minimum (view/wood.js): a fillet of size k where a and b meet. */
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
function capsule(x, a, b, ra, rb, flat0 = false) {
  const ab = sub(b, a), l2 = dot(ab, ab) || 1e-9, t0 = dot(sub(x, a), ab) / l2, t = clamp01(t0);
  const d = Math.hypot(x[0] - a[0] - ab[0] * t, x[1] - a[1] - ab[1] * t, x[2] - a[2] - ab[2] * t) - (ra + (rb - ra) * t);
  // flat0: a flat end at a instead of a round one
  return flat0 && t0 < 0 ? Math.max(d, -t0 * Math.sqrt(l2)) : d;
}
/** The bark's radius along s, z m from its base. */
export const skinR = (s, z, L = segLen(s)) => (s.r0 + (s.r1 - s.r0) * clamp01(z / L)) * SKIN;

/**
 * Where a branch's first segment s flares into its parent (the collar the bark draws, view/wood.js): a function of a
 * point, < 0 inside the wood of the parent's stem and the branch with the fillet between them, and the reach of the
 * fillet from the union; null for a stem that carries on, a tight fork (included bark: a crease, no fillet), or a
 * branch too small to have one.
 */
export function collarOf(world, s) {
  if (!world || s.parent < 0) return null;
  const P = world.segs.get(s.parent);
  if (!P || P.piece !== s.piece || world.stemNext(P.id) === s.id) return null;
  const pa = axisOf(P), sa = axisOf(s), rb = skinR(s, 0);
  const ang = Math.acos(Math.max(-1, Math.min(1, dot(pa, sa))));
  if (ang < CFG.INCLUDED_ANGLE && s.r0 / Math.max(1e-6, P.r1) > CFG.INCLUDED_RATIO) return null;
  const reach = rb * 2.6;
  if (reach < 0.2) return null;
  const J = P.b, cId = world.stemNext(P.id), C = cId !== undefined && cId !== null ? world.segs.get(cId) : null;
  const Lp = segLen(P), Ls = segLen(s);
  // (a parent with no wood below it in this piece ends flat there, as it is drawn: no round end under it)
  const Q = world.segs.get(P.parent), flat = !Q || Q.piece !== P.piece || world.stemNext(Q.id) !== P.id;
  const stemD = (x) => Math.min(capsule(x, P.a, P.b, skinR(P, 0, Lp), skinR(P, Lp, Lp), flat),
    C && C.piece === s.piece ? capsule(x, C.a, C.b, skinR(C, 0), skinR(C, segLen(C))) : Infinity);
  const fade = (x) => { const d = Math.hypot(x[0] - J[0], x[1] - J[1], x[2] - J[2]) / reach; if (d >= 1) return 0; if (d <= 0.4) return 1; const t = (d - 0.4) / 0.6; return 1 - t * t * (3 - 2 * t); };
  const k = 0.8 * rb, br = (x) => capsule(x, J, s.b, rb, skinR(s, Ls, Ls));
  return { F: (x) => { const w = fade(x) * k; return w > 1e-5 ? smin(stemD(x), br(x), w) : Math.min(stemD(x), br(x)); }, reach, rb };
}

/**
 * The colliders of segment s's wood: [{p: Float32Array of [x,y,z] points (piece-local, unbent), t: where along
 * the segment it sits (0..1, for placing it on bent wood), w: its share of the segment's wood (by fibre volume), cyl: for a round slice, {r, h (half height), c (centre), ax}}].
 * world: for the collar (optional). Empty when no wood is left.
 */
export function hullsOf(s, world = null) {
  const f = s.f, L = segLen(s), ax = axisOf(s), { u, v } = bundleBasis(ax), Ly = layout(f.N, f.G), n = Ly.n, M = Ly.M;
  const rf = (z) => s.r0 + (s.r1 - s.r0) * clamp01(z / L);
  const at = (z, x, y) => { const r = rf(z); return [s.a[0] + ax[0] * z + (u[0] * x + v[0] * y) * r, s.a[1] + ax[1] * z + (u[1] * x + v[1] * y) * r, s.a[2] + ax[2] * z + (u[2] * x + v[2] * y) * r]; };
  const sides = rf(L / 2) * SKIN > 0.1 ? 12 : 8, out = 1 / Math.cos(Math.PI / sides);
  const col = collarOf(world, s);

  // what is left of each fibre, and the places along the segment where any of it starts or stops
  const spans = new Array(n);
  let whole = true;
  const edges = [];
  for (let i = 0; i < n; i++) {
    const sp = fibreSpans(s, i, L); spans[i] = sp;
    if (sp.length !== 1 || sp[0][0] > 1e-4 || sp[0][1] < L - 1e-4) whole = false;
    for (const [a, b] of sp) { if (a > 1e-4 && a < L - 1e-4) edges.push(a); if (b > 1e-4 && b < L - 1e-4) edges.push(b); }
  }
  const cuts = [];               // [z0, z1] of each cut face (a slanted cut spans a range of z)
  edges.sort((a, b) => a - b);
  for (const z of edges) { const c = cuts[cuts.length - 1]; if (c && z - c[1] < CLUSTER) c[1] = z; else cuts.push([z, z]); }
  const bounds = new Set([0, L]);
  for (const [a, b] of cuts) { bounds.add(a); bounds.add(b); }
  // (rings every 0.4 of its radius up the flare: a hull between rings further apart bridged the hollow of the fillet
  // under the branch and stood 7 cm proud of the drawn bark there, FM-70)
  if (col) for (const q of [0.4, 0.8, 1.2, 1.6, 2.0]) { const z = q * col.rb; if (z < L - 0.05) bounds.add(z); }
  let zs = [...bounds].sort((a, b) => a - b).filter((z, k, a) => k === 0 || z - a[k - 1] > 1e-4);

  // is every fibre there all through z0..z1?
  const full = (z0, z1) => { if (whole) return true; for (let i = 0; i < n; i++) if (!spans[i].some(([a, b]) => a <= z0 + 1e-4 && b >= z1 - 1e-4)) return false; return true; };
  // a ring round the stem at z, just outside the bark (pushed out onto the collar where there is one)
  const ring = (z, pts) => {
    const R = skinR(s, z, L);
    for (let k = 0; k < sides; k++) {
      const a = (k + 0.5) / sides * TAU, e = [u[0] * Math.cos(a) + v[0] * Math.sin(a), u[1] * Math.cos(a) + v[1] * Math.sin(a), u[2] * Math.cos(a) + v[2] * Math.sin(a)];
      const c = [s.a[0] + ax[0] * z, s.a[1] + ax[1] * z, s.a[2] + ax[2] * z];
      let r = R;
      if (col) {
        const F = (t) => col.F([c[0] + e[0] * t, c[1] + e[1] * t, c[2] + e[2] * t]);
        if (F(R) < 0) {
          const maxT = R + col.reach * 0.6; let t0 = R, t1 = R, ok = false;
          for (let q = 1; q <= 6; q++) { t1 = R + (maxT - R) * q / 6; if (F(t1) >= 0) { ok = true; break; } t0 = t1; }
          if (ok) { for (let q = 0; q < 7; q++) { const tm = (t0 + t1) / 2; if (F(tm) >= 0) t1 = tm; else t0 = tm; } r = t1; } else r = maxT;
        }
      }
      r *= out;
      pts.push(c[0] + e[0] * r, c[1] + e[1] * r, c[2] + e[2] * r);
    }
  };
  // fibre i's cell (unit radius): its ring's inner and outer edge and its angular half-width
  const cell = (i) => { const k = Ly.ring[i], m = Ly.cnt[k]; return [Ly.edge[k], k === M - 1 ? Ly.edge[k + 1] * SKIN / Math.cos(Math.min(1.2, Math.PI / Math.max(3, m))) : Ly.edge[k + 1], m === 1 ? Math.PI : Math.PI / m, Math.atan2(Ly.Y[i], Ly.X[i])]; };

  const slices = [];
  for (let k = 0; k + 1 < zs.length; k++) slices.push({ z0: zs[k], z1: zs[k + 1], full: full(zs[k], zs[k + 1]) });
  // In a slice the saw has been through, the fibres that end on the same faces (the same cut planes, or the slice's
  // own ends) make one hull each: each such group's wood is bounded by flat faces, so its hull is close to it. (Split
  // into sectors round the stem instead, a sector spanning the notch's face and the back cut filled the step between
  // them with wood, and the stem pivoted on that: FM-10 fell 30° off its notch.)
  const kerfAt = (i, z, up) => {
    const sp = f.state[i] === 1 ? (f.sp && f.sp[i]) || [f.zmin[i], f.zmax[i]] : null, se = f.se && f.se[i];
    if (sp) for (let k = up ? 0 : 1; k < sp.length; k += 2) if (Math.abs(sp[k] - z) < 1e-4) return se && se[k] >= 0 ? 'p' + se[k] : null;
    return null;
  };
  const groupsOf = (q, quant = CLUSTER / 2) => {
    const g = new Map();
    for (let i = 0; i < n; i++) for (const [sa, sb] of spans[i]) {
      const a = Math.max(sa, q.z0), b = Math.min(sb, q.z1);
      if (b - a < 1e-4) continue;
      // (an end not on a known plane, as a break leaves: by its height, in steps of `quant`)
      const ka = a <= q.z0 + 1e-4 ? 'S' : kerfAt(i, a, false) || 'z' + Math.round(a / quant);
      const kb = b >= q.z1 - 1e-4 ? 'S' : kerfAt(i, b, true) || 'z' + Math.round(b / quant);
      const key = ka + '|' + kb;
      let l = g.get(key); if (!l) g.set(key, l = []); l.push([i, a, b]);
    }
    return [...g.values()];
  };
  // (a slice with too many groups: coarser steps for ends on no known plane)
  const grouped = (q, most) => { let qu = CLUSTER / 2, g = groupsOf(q, qu); while (g.length > most && qu < 1) g = groupsOf(q, qu *= 2); return g; };
  // Each group is one hull: the convex hull of its fibres' cells, each cell from where its fibre starts to where it
  // ends. (Cut into pie slices round the stem as well, with each slice's ends fitted to its fibres' ends, the felled
  // stems fell further off their notches and the slices launched each other: FM-10 39/113 against 47/113.)
  const parts = (q) => q.groups.map((l) => ({ l }));
  for (const q of slices) if (!q.full) { q.groups = grouped(q, 8); q.parts = parts(q); }
  // at most HULL_MAX colliders: past it, the shortest neighbouring slices merge
  const cap = CFG.HULL_MAX || 32;
  const count = () => slices.reduce((c, q) => c + (q.full ? 1 : q.parts.length), 0);
  while (count() > cap && slices.length > 1) {
    let best = 0, bl = Infinity;
    for (let k = 0; k + 1 < slices.length; k++) { const l = slices[k + 1].z1 - slices[k].z0; if (l < bl) { bl = l; best = k; } }
    const a = slices[best], b = slices[best + 1], m = { z0: a.z0, z1: b.z1, full: a.full && b.full };
    if (!m.full) { m.groups = grouped(m, 8); m.parts = parts(m); }
    slices.splice(best, 2, m);
  }

  const hulls = [];
  for (const q of slices) {
    const zm = (q.z0 + q.z1) / 2, t = clamp01(zm / L);
    if (q.full) {
      const za = q.z0 + (q.z0 === 0 ? 0.004 : 0), zb = q.z1 - (q.z1 === L ? 0.004 : 0);
      if (col) {
        const pts = []; ring(za, pts); ring(zb, pts);
        hulls.push({ p: Float32Array.from(pts), t, w: n * (q.z1 - q.z0) });
        continue;
      }
      // uncut wood with no collar: a round cylinder at the bark's radius at its middle. (A hull's flat end is met by
      // Rapier at no more than 4 of its corners, so a stem stood on its stump on two hull ends sits on one side of
      // its face and tips over; and a person standing on a hull's ridge slides off it. Cutting one segment's
      // cylinder into shorter ones to follow the taper left steps that a person standing there felt: FM-06.)
      const k = 1;
      for (let j = 0; j < k; j++) {
        const z0 = za + (zb - za) * j / k, z1 = za + (zb - za) * (j + 1) / k, zc = (z0 + z1) / 2, pts = [];
        ring(z0, pts); ring(z1, pts);
        hulls.push({ p: Float32Array.from(pts), t: clamp01(zc / L), w: n * (z1 - z0), cyl: { r: skinR(s, zc, L), h: Math.max(0.005, (z1 - z0) / 2), c: [s.a[0] + ax[0] * zc, s.a[1] + ax[1] * zc, s.a[2] + ax[2] * zc], ax } });
      }
      continue;
    }
    // each group: the corners of its fibres' cells at both ends of each fibre (a cell on the axis: a ring of 8)
    for (const { l } of q.parts) {
      const pts = []; let w = 0;
      for (const [i, a, b] of l) {
        const [ri, ro, hw, th] = cell(i);
        w += b - a;
        // (an end the saw or a break left: each corner of the cell on the face as it is drawn, sloped across the
        // cell as the cut is; at one height for the whole cell, a big outer cell's corner stood out of a notch's
        // face, and the hull of a group's cells, stepped up the face, ran under it)
        const ga = a > q.z0 + 1e-4 ? endSlope(s, i, L, a, rf(a), false) : null, gb = b < q.z1 - 1e-4 ? endSlope(s, i, L, b, rf(b), true) : null;
        // (no further than the gap the saw left: a face does not run on past the cut that bounds it)
        let lo = q.z0, hi = q.z1;
        for (const [c, d] of spans[i]) { if (d <= a + 1e-4) lo = Math.max(lo, d); if (c >= b - 1e-4) hi = Math.min(hi, c); }
        const cs = ri === 0 ? [...Array(8).keys()].map((j) => [ro, j / 8 * TAU]) : [[ri, th - hw], [ro, th - hw], [ro, th + hw], [ri, th + hw]];
        for (const [r, g] of cs) {
          const x = r * Math.cos(g), y = r * Math.sin(g), ox = x - Ly.X[i], oy = y - Ly.Y[i];
          const za = ga ? Math.min(b, Math.max(lo, a + (ga[0] * ox + ga[1] * oy) * rf(a))) : a;
          const zb = gb ? Math.max(za, Math.min(hi, b + (gb[0] * ox + gb[1] * oy) * rf(b))) : b;
          pts.push(...at(za, x, y), ...at(zb, x, y));
        }
      }
      if (w > 0) hulls.push({ p: Float32Array.from(pts), t, w });
    }
  }
  return hulls;
}
