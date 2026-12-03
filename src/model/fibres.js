// Every segment of wood is a BUNDLE of fibres running along it. A bundle is
// the unit of structure: load is shared between its fibres, the saw severs
// them one by one, and what is left decides what happens.
// Pure functions: no physics engine, no rendering. See docs/DESIGN.md 3 and 4.
//
// Bundle coordinates: origin on the stem axis, x along `u`, y along `v`,
// z along the stem axis `a` (base -> tip, metres from the segment's base).
// (u, v, a) is right-handed and comes from bundleBasis(), identically on every
// machine. Fibre i sits at (X[i], Y[i]) * radius.

import { CFG } from '../config.js';

export const INTACT = 0, CUT = 1;
// A fibre that is not in this segment at all: the wood split lengthwise and it went with the other half.
// It is stored as CUT with the removed wood spanning everything, so it carries nothing, never bears, is
// not drawn and does not stop a saw.
export const GONE_Z = 1e3;
export const isGone = (b, i) => b.state[i] === CUT && b.zmin[i] <= -GONE_Z;
export function setGone(b, i) {
  if (b.state[i] !== CUT) b.ncut++;
  b.state[i] = CUT; b.zmin[i] = -GONE_Z; b.zmax[i] = GONE_Z;
  if (b.sp) { b.sp[i] = null; b.se[i] = null; }
}
/** Fraction of a bundle's fibres that are really there (1 unless it has split lengthwise). */
export function presence(b) { let g = 0; for (let i = 0; i < b.n; i++) if (isGone(b, i)) g++; return 1 - g / b.n; }

const LAYOUTS = new Map();
/**
 * Fibre positions for a bundle N fibres across, in unit-radius coordinates, laid out in RINGS from the pith out to
 * the bark (D176). G is the number of growth rings the wood has (0 = not known: rings one fibre pitch wide).
 * There are at most (N + 1) / 2 fibre rings, one fibre pitch (2 / N) wide on average; a stem with more growth rings
 * than that puts several growth rings in one fibre ring, grouped so that every fibre ring's edges are growth-ring
 * edges (fibre ring k holds growth rings round(k G / M) .. round((k + 1) G / M) - 1, growth rings being taken as
 * equally wide, as the cut faces draw them). A young stem with fewer growth rings than that has one fibre ring
 * per growth ring. Each fibre ring holds as many fibres as its area takes at one fibre per pitch squared, at the
 * radius that halves its area, spaced evenly round it (alternate rings half a step round, as bricks are laid).
 * Returns {N, G, n, X, Y, dA, cs, M, ring (fibre -> ring), start (ring -> first fibre), cnt (ring -> fibres),
 * edge (ring -> inner edge radius; edge[M] = 1)}.
 */
export function layout(N, G = 0) {
  const key = N * 1000 + (G | 0);
  let l = LAYOUTS.get(key);
  if (!l) {
    const cs = 2 / N, Mmax = (N + 1) / 2, M = G > 0 ? Math.max(1, Math.min(Mmax, G | 0)) : Mmax;
    const edge = new Float64Array(M + 1);
    for (let k = 0; k <= M; k++) edge[k] = G > 0 ? Math.round(k * G / M) / G : k / M;
    const xs = [], ys = [], ring = [], start = [], cnt = [];
    for (let k = 0; k < M; k++) {
      const a = edge[k], b = edge[k + 1], area = Math.PI * (b * b - a * a);
      const m = Math.max(1, Math.round(area / (cs * cs)));
      const rho = m === 1 && k === 0 ? 0 : Math.sqrt((a * a + b * b) / 2);
      start.push(xs.length); cnt.push(m);
      for (let j = 0; j < m; j++) {
        const th = 2 * Math.PI * (j + (k % 2 ? 0.5 : 0)) / m;
        xs.push(rho * Math.cos(th)); ys.push(rho * Math.sin(th)); ring.push(k);
      }
    }
    const n = xs.length;
    l = { N, G: G | 0, n, X: Float32Array.from(xs), Y: Float32Array.from(ys), dA: Math.PI / n, cs, M,
      ring: Int16Array.from(ring), start: Int32Array.from(start), cnt: Int32Array.from(cnt), edge };
    LAYOUTS.set(key, l);
  }
  return l;
}
const GRAPHS = new Map();
/**
 * The wood between neighbouring fibres of a layout (D176): bonds along each ring to the fibres either side, and
 * across each ring boundary from every fibre to the nearest fibre round the ring next to it (inwards and outwards).
 * Returns {E, a, b (edge -> its two fibres), across (edge -> 1 if it crosses a ring boundary), off, adj (fibre i's
 * edges are adj[off[i] .. off[i + 1] - 1])}.
 */
export function ringGraph(N, G = 0) {
  const key = N * 1000 + (G | 0);
  let g = GRAPHS.get(key);
  if (g) return g;
  const Ly = layout(N, G), seen = new Set(), ea = [], eb = [], ac = [];
  const add = (i, k, x) => { const lo = Math.min(i, k), hi = Math.max(i, k), id = lo * 4096 + hi; if (i === k || seen.has(id)) return; seen.add(id); ea.push(lo); eb.push(hi); ac.push(x); };
  const ang = (i) => Math.atan2(Ly.Y[i], Ly.X[i]);
  // the fibre of ring k nearest round from angle th
  const nearest = (k, th) => {
    const m = Ly.cnt[k], s0 = Ly.start[k];
    if (m === 1) return s0;
    const step = 2 * Math.PI / m, off = k % 2 ? 0.5 : 0;
    const j = ((Math.round(th / step - off) % m) + m) % m;
    return s0 + j;
  };
  for (let k = 0; k < Ly.M; k++) {
    const m = Ly.cnt[k], s0 = Ly.start[k];
    if (m > 1) for (let j = 0; j < m; j++) add(s0 + j, s0 + (j + 1) % m, 0);
    if (k > 0) {
      for (let j = 0; j < m; j++) add(s0 + j, nearest(k - 1, ang(s0 + j)), 1);
      const pm = Ly.cnt[k - 1], p0 = Ly.start[k - 1];
      for (let j = 0; j < pm; j++) {
        if (pm === 1) { for (let q = 0; q < m; q++) add(p0, s0 + q, 1); break; }
        add(p0 + j, nearest(k, ang(p0 + j)), 1);
      }
    }
  }
  const E = ea.length, n = Ly.n, deg = new Int32Array(n + 1);
  for (let e = 0; e < E; e++) { deg[ea[e] + 1]++; deg[eb[e] + 1]++; }
  for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
  const adj = new Int32Array(2 * E), fill = deg.slice(0, n);
  for (let e = 0; e < E; e++) { adj[fill[ea[e]]++] = e; adj[fill[eb[e]]++] = e; }
  g = { E, a: Int32Array.from(ea), b: Int32Array.from(eb), across: Uint8Array.from(ac), off: deg, adj };
  GRAPHS.set(key, g);
  return g;
}
/** The growth-ring count a segment's bundle is laid out from: its rings half way along (0 if not known). */
export function ringsOf(seg) { return seg && seg.g ? Math.max(0, Math.round((seg.g[0] + seg.g[1]) / 2)) : 0; }
/** How many fibres across for a stem of radius R (fibres `pitch` m wide). Always odd. */
export function gridFor(R, pitch = CFG.FIBRE_PITCH) {
  let N = Math.round(2 * R / pitch);
  if (N % 2 === 0) N++;
  return Math.max(3, Math.min(CFG.GRID_MAX, N));
}

/** Right-handed basis (u, v) perpendicular to unit axis a. Arrays of 3. */
export function bundleBasis(a) {
  const ref = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let u = [a[1] * ref[2] - a[2] * ref[1], a[2] * ref[0] - a[0] * ref[2], a[0] * ref[1] - a[1] * ref[0]];
  const l = Math.hypot(u[0], u[1], u[2]); u = [u[0] / l, u[1] / l, u[2] / l];
  const v = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]];
  return { u, v };
}

export function makeBundle(N, G = 0) {
  const n = layout(N, G).n;
  return {
    N, G: G | 0, n,
    at: 0,                              // fraction along the segment where this bundle is weakest (the cut plane; 0 = base joint)
    ncut: 0,
    state: new Uint8Array(n),           // INTACT / CUT
    zmin: new Float32Array(n),          // for CUT fibres: axial extent of the wood removed (m from the segment base)
    zmax: new Float32Array(n),
    // Everything the saw has taken out of each fibre (D188): sp[i] = [a0, b0, a1, b1, ...] m from the segment base, in
    // order, any number of spans, each the middle of a kerf (as wide as the chain either side, gapOf) or the wood
    // between two cuts that has fallen out; se[i] = the cut plane (index into pl) of each span's lower and upper edge,
    // -1 not known. zmin..zmax is the one of them nearest the bundle's cut plane (at): what its fibres' solve uses.
    // null: no fibre has more than its zmin..zmax (spansOf).
    sp: null, se: null,
    pl: null,                           // the planes the saw cut in: {z, u, v} (z = z + u X + v Y, X, Y the fibre's unit-radius place)
    lo: null, hi: null,                 // per-fibre drawn extent (m) once a split has trimmed them; null = whole segment
    sk: null,                           // per fibre [z0, z1]: where the saw went through it while a joint held the cut (D171), NaN = nowhere; null = none
    cg: null,                           // per fibre the slopes of the planes the saw cut its kerf's two edges in (setSlope, D171); null = none
    // host-only scratch from analyse():
    act: new Uint8Array(n), sgn: null, e0: 0, e1: 0, e2: 0, maxT: 0, minC: 0, closed: false,
  };
}

/** How far a severed fibre's faces can close before they bear: the kerf, less the bar while the bar lies in it
 *  (b.barOn, set by the host each tick from b.bar; D164). */
export function gapOf(b, i) { return b.zmax[i] - b.zmin[i] + (b.barOn && b.bar[i] ? CFG.KERF_CLEAR : CFG.KERF_WIDTH); }
/** The bar lies in the kerf of fibre i this tick (host only): its faces close on the bar, not on each other. */
export function barIn(b, i, tick) {
  if (!b.bar || b.bar.length !== b.n) b.bar = new Uint8Array(b.n);
  if (b.barAt !== tick) { if (b.barAt !== tick - 1) b.bar.fill(0); b.barAt = tick; }
  b.bar[i] = 1;
}
/** Strain a severed fibre's kerf faces are pressed together by, given the plane strain eps at its place: only
 *  what is left once the stem has rotated its gap shut (DECISIONS D51; D13's crushing shortcut is gone, D157). */
export function kerfStrain(b, c, eps) { return eps + gapOf(b, c) / b.Lf; }

/** Sever fibres idx[] at axial positions z[] (m from the segment base). */
/** The saw went through fibres idx at z (to z1, if given) of a bundle whose cut a fibre zone's joint took (D171).
 *  A mark for drawing only (model/bark.js): the joint carries what it does to the wood. g: the cut's slope. */
export function sawMark(b, idx, z, z1 = z, g = null) {
  if (!b.sk) b.sk = new Float32Array(2 * b.n).fill(NaN);
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k], a = Math.min(z[k], z1[k]), c = Math.max(z[k], z1[k]), fresh = b.sk[2 * i] !== b.sk[2 * i];
    // (a fibre keeps one mark: a mark well clear of it is not joined on, or all the wood between the two would be
    // drawn as sawn away, D176)
    if (!fresh && (a > b.sk[2 * i + 1] + 2 * CFG.KERF_WIDTH || c < b.sk[2 * i] - 2 * CFG.KERF_WIDTH)) continue;
    if (g) setSlope(b, i, g, fresh ? 2 : a < b.sk[2 * i] ? 0 : c > b.sk[2 * i + 1] ? 1 : -1);
    if (fresh) { b.sk[2 * i] = a; b.sk[2 * i + 1] = c; }
    else { b.sk[2 * i] = Math.min(b.sk[2 * i], a); b.sk[2 * i + 1] = Math.max(b.sk[2 * i + 1], c); }
  }
}

/**
 * The slope g = [dz/du, dz/dv] of the plane the saw cut fibre i in (D171), for the lower edge of its kerf (which
 * 0), the upper (1) or both (2): the kerf, the faces either side of it and the bark follow it. b.cg holds four per
 * fibre: lower u, v, upper u, v (NaN = not known).
 */
export function setSlope(b, i, g, which = 2) {
  if (which < 0 || !g) return;
  if (!b.cg) b.cg = new Float32Array(4 * b.n).fill(NaN);
  if (which !== 1) { b.cg[4 * i] = g[0]; b.cg[4 * i + 1] = g[1]; }
  if (which !== 0) { b.cg[4 * i + 2] = g[0]; b.cg[4 * i + 3] = g[1]; }
}
/** Fibre i's slope for the lower (0) or upper (1) edge of its kerf, or null. */
export function slopeOf(b, i, which) {
  const k = 4 * i + 2 * which;
  return b.cg && b.cg[k] === b.cg[k] ? [b.cg[k], b.cg[k + 1]] : null;
}

/** The wood taken out of fibre i of bundle b: [a0, b0, a1, b1, ...] in order (D188). */
export function spansOf(b, i) {
  if (b.sp && b.sp[i]) return b.sp[i];
  return b.state[i] === CUT ? [b.zmin[i], b.zmax[i]] : NONE;
}
const NONE = [];
/** Does the wood taken out of fibre i reach [z0, z1] (within `pad` either side)? */
export function inKerf(b, i, z0, z1 = z0, pad = 0) {
  const sp = spansOf(b, i);
  for (let k = 0; k < sp.length; k += 2) if (z1 > sp[k] - pad && z0 < sp[k + 1] + pad) return true;
  return false;
}
/** Is fibre i taken out over the whole of [z0, z1]? */
export function cutOver(b, i, z0, z1) {
  const sp = spansOf(b, i);
  for (let k = 0; k < sp.length; k += 2) if (sp[k] <= z0 + 1e-5 && sp[k + 1] >= z1 - 1e-5) return true;
  return false;
}
function spanArrays(b) { if (!b.sp) { b.sp = new Array(b.n).fill(null); b.se = new Array(b.n).fill(null); } }
/** Put fibre i's spans (and their edges' planes) in place, and its state and zmin..zmax from them. */
export function setSpans(b, i, sp, se, zref) {
  spanArrays(b);
  const was = b.state[i] === CUT;
  if (!sp || !sp.length) { b.sp[i] = null; b.se[i] = null; b.state[i] = INTACT; b.zmin[i] = b.zmax[i] = 0; if (was) b.ncut--; return; }
  b.sp[i] = sp; b.se[i] = se || sp.map(() => -1);
  b.state[i] = CUT; if (!was) b.ncut++;
  primary(b, i, zref);
}
/** zmin..zmax of fibre i: of its spans, the one nearest zref (the bundle's cut plane). */
export function primary(b, i, zref) {
  const sp = b.sp && b.sp[i]; if (!sp || !sp.length || isGone(b, i)) return;
  let best = 0, bd = Infinity;
  for (let k = 0; k < sp.length; k += 2) { const d = zref < sp[k] ? sp[k] - zref : zref > sp[k + 1] ? zref - sp[k + 1] : 0; if (d < bd) { bd = d; best = k; } }
  b.zmin[i] = sp[best]; b.zmax[i] = sp[best + 1];
}
/** Take [a, c] out of fibre i, its lower edge cut in plane pa and upper in pc: joined onto any span it reaches. */
function addSpan(b, i, a, c, pa, pc, zref) {
  if (isGone(b, i)) return;
  const sp = spansOf(b, i).slice(), se = b.se && b.se[i] ? b.se[i].slice() : sp.map(() => -1), kw = CFG.KERF_WIDTH;
  const out = [], oe = [];
  let lo = a, hi = c, el = pa, eh = pc, placed = false;
  for (let k = 0; k < sp.length; k += 2) {
    if (sp[k + 1] < lo - kw) { out.push(sp[k], sp[k + 1]); oe.push(se[k], se[k + 1]); continue; }
    if (sp[k] > hi + kw) { if (!placed) { out.push(lo, hi); oe.push(el, eh); placed = true; } out.push(sp[k], sp[k + 1]); oe.push(se[k], se[k + 1]); continue; }
    if (sp[k] < lo) { lo = sp[k]; el = se[k]; }
    if (sp[k + 1] > hi) { hi = sp[k + 1]; eh = se[k + 1]; }
  }
  if (!placed) { out.push(lo, hi); oe.push(el, eh); }
  setSpans(b, i, out, oe, zref);
}
/** The plane the fibres idx were cut in at z (the saw's slope g, dz per m across the stem, at radius R), as an index
 *  into b.pl: an earlier plane if this lies in it (the same cut, a tick later), else a new one. -1: not a flat cut. */
function cutPlane(b, Ly, idx, z, g, R) {
  if (!idx.length) return -1;
  const hu = g ? g[0] * R : 0, hv = g ? g[1] * R : 0;
  let z0 = 0;
  for (let k = 0; k < idx.length; k++) z0 += z[k] - hu * Ly.X[idx[k]] - hv * Ly.Y[idx[k]];
  z0 /= idx.length;
  // (one fibre and no slope: no plane can be told from it)
  if (!g && idx.length < 2) return -1;
  for (let k = 0; k < idx.length; k++) if (Math.abs(z[k] - (z0 + hu * Ly.X[idx[k]] + hv * Ly.Y[idx[k]])) > CFG.KERF_WIDTH) return -1;
  if (!b.pl) b.pl = [];
  for (let c = 0; c < b.pl.length; c++) { const q = b.pl[c]; if (Math.abs(q.z - z0) + Math.abs(q.u - hu) + Math.abs(q.v - hv) < CFG.KERF_WIDTH) return c; }
  b.pl.push({ z: +z0.toFixed(4), u: +hu.toFixed(4), v: +hv.toFixed(4) });
  return b.pl.length - 1;
}

/**
 * Sever fibres idx[] at z[] (m from the segment base; a fibre listed twice is cut along the grain between the two).
 * g: the slope of the plane the saw cut in; L, R: the segment's length and the radius there (D188).
 * Each cut is a span of its own: two cuts through the same fibre leave the wood between them, unless the two cuts
 * meet round it, so that it is cut free and falls out (a notch's wedge: closeWedges).
 */
export function cutFibres(b, idx, z, g = null, L = 0, R = 0) {
  const Ly = layout(b.N, b.G), by = new Map();
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k], r = by.get(i);
    if (!r) by.set(i, [z[k], z[k]]); else { r[0] = Math.min(r[0], z[k]); r[1] = Math.max(r[1], z[k]); }
  }
  // (a cut along the grain is no plane across the stem)
  const flat = [...by.values()].every((r) => r[1] - r[0] < 2 * CFG.KERF_WIDTH);
  const fi = [], fz = [];
  for (const [i, r] of by) { fi.push(i); fz.push((r[0] + r[1]) / 2); }
  const c = flat ? cutPlane(b, Ly, fi, fz, g, R) : -1;
  const zref = b.at * L;
  for (const [i, r] of by) {
    if (g) setSlope(b, i, g, b.state[i] === INTACT ? 2 : r[0] < b.zmin[i] ? 0 : r[1] > b.zmax[i] ? 1 : -1);
    addSpan(b, i, r[0], r[1], c, c, zref);
  }
  closeWedges(b, Ly, zref);
}

/**
 * Wood between two cuts through the same fibres falls out when the two cuts meet all round it (D188): a notch's two
 * cuts meet along a line across the stem, and the wedge between them is free. It stays while anywhere round its
 * edge the wood beside it still runs on between the two planes: two level cuts a hand apart, or a notch whose second
 * cut has not yet reached the first. Each fibre's neighbours (ringGraph) stand for the wood round it.
 */
function closeWedges(b, Ly, zref) {
  if (!b.sp || !b.pl) return;
  const nb = neighbours(b.N, b.G), kw = CFG.KERF_WIDTH;
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    const tried = new Set();
    for (let i = 0; i < b.n; i++) {
      const sp = b.sp[i], se = b.se[i]; if (!sp || sp.length < 4) continue;
      for (let k = 0; k + 2 < sp.length; k += 2) {
        const c1 = se[k + 1], c2 = se[k + 2];
        if (c1 < 0 || c2 < 0 || c1 === c2) continue;
        const key = c1 * 4096 + c2; if (tried.has(key)) continue;
        tried.add(key);
        const P1 = b.pl[c1], P2 = b.pl[c2];
        // the fibres with this piece of wood between those two cuts
        const S = new Map();
        for (let j = 0; j < b.n; j++) {
          const sj = b.sp[j], ej = b.se[j]; if (!sj) continue;
          for (let q = 0; q + 2 < sj.length; q += 2) if (ej[q + 1] === c1 && ej[q + 2] === c2) { S.set(j, q); break; }
        }
        // is any wood round it still there between the two planes?
        let held = false;
        for (const j of S.keys()) {
          for (const m of nb[j]) {
            if (S.has(m) || isGone(b, m)) continue;
            const x = Ly.X[m], y = Ly.Y[m], za = P1.z + P1.u * x + P1.v * y + kw / 2, zb = P2.z + P2.u * x + P2.v * y - kw / 2;
            if (zb - za <= kw) continue;
            // (what of that stretch the fibre still has)
            let left = zb - za;
            const sm = spansOf(b, m);
            for (let q = 0; q < sm.length; q += 2) left -= Math.max(0, Math.min(zb, sm[q + 1] + kw / 2) - Math.max(za, sm[q] - kw / 2));
            if (left > kw) { held = true; break; }
          }
          if (held) break;
        }
        if (held || !S.size) continue;
        for (const [j, q] of S) {
          const sj = b.sp[j].slice(), ej = b.se[j].slice();
          sj.splice(q + 1, 2); ej.splice(q + 1, 2);
          setSpans(b, j, sj, ej, zref);
        }
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
}

const NEIGH = new Map();
/** For each fibre of a bundle's layout, the fibres touching it (ringGraph): [j, ...]. */
function neighbours(N, G) {
  const key = N * 1000 + (G | 0);
  let nb = NEIGH.get(key);
  if (nb) return nb;
  const gr = ringGraph(N, G), n = layout(N, G).n;
  nb = Array.from({ length: n }, () => []);
  for (let e = 0; e < gr.E; e++) { nb[gr.a[e]].push(gr.b[e]); nb[gr.b[e]].push(gr.a[e]); }
  NEIGH.set(key, nb);
  return nb;
}

/**
 * Static load sharing between the fibres of a bundle (host only).
 *
 * Every fibre changes length in proportion to the force on it: it stretches
 * by TENS_STRAIN of its length at MOR, and shortens by COMP_STRAIN of its
 * length at COMP. The two faces the fibres run between stay flat, so the
 * fibres' strains lie on a plane:
 *
 *     strain(x, y) = b.e0 + b.e1 x + b.e2 y        (x, y in metres, + = stretched)
 *
 * and that plane is found from equilibrium with the load the DISTAL wood
 * applies at the bundle centre:
 *   Nax = F . a  (positive = pulling the distal part away),  Mu, Mv = M . u, M . v
 *   sum(E eps dA) = Nax ;  sum(E eps y dA) = Mu ;  -sum(E eps x dA) = Mv
 * where E is each fibre's own stiffness: MOR/TENS_STRAIN if it is stretched,
 * COMP/COMP_STRAIN if it is squeezed (found by iteration, since which is which
 * depends on the answer; a fibre that will not settle sits on the neutral axis
 * and gets the mean of the two, b.sgn = 0). Severed fibres carry nothing and have no say in the
 * plane -- unless the stem has rotated the kerf's gap shut (eps * Lf + gap < 0), in which case its faces
 * carry compression too, from zero as the gap closes (b.act marks those; they are what clamps a saw bar).
 * An open kerf never carries anything, however hard the wood beside it is squeezed (D157).
 *
 * b.maxT / b.minC: worst tension / compression stress at a fibre's edge (Pa).
 * The plane is also the bend: see model/flex.js.
 */
export function analyse(b, R, Nax, Mu, Mv, Lf = 0) {
  const L = layout(b.N, b.G), n = L.n, X = L.X, Y = L.Y, dA = L.dA * R * R;
  const Et = CFG.MOR / CFG.TENS_STRAIN, Ec = CFG.COMP / CFG.COMP_STRAIN, Ek = CFG.KERF_CONTACT * Ec;
  const half = L.cs * R / 2;
  const st = b.state, act = b.act;
  if (!b.sgn) b.sgn = new Int8Array(n);
  const sgn = b.sgn, Em = (Et + Ec) / 2;
  // A fibre lying on the neutral axis can flip between stretched and squeezed from one iteration to the next
  // forever (its strain is ~0 either way, but its stiffness moves the centroid). After two flips it is taken
  // to be exactly on the axis: sgn 0, the mean stiffness, and no more flipping in this solve. Kerf contact
  // that keeps toggling is left open after its third change: a kerf face never pulls (D157).
  const flips = flipScratch(n);
  let e0 = 0, e1 = 0, e2 = 0, cx = 0, cy = 0, ok = false;
  // which kerfs are shut starts from last tick's answer: a stem resting on its kerf faces has them all right at
  // the edge of touching, and starting from all open each tick only sets them flipping (D157)
  if (!(Lf > 0) || b.Lf !== Lf) act.fill(0);
  b.closed = false; b.Lf = Lf;
  for (let it = 0; it < 16; it++) {
    let A = 0, Sx = 0, Sy = 0, Pn = 0, Pu = 0, Px = 0;
    for (let c = 0; c < n; c++) {
      const w = st[c] === INTACT ? (sgn[c] < 0 ? Ec : sgn[c] > 0 ? Et : Em) : (act[c] ? Ek : 0);
      if (w) { A += w; Sx += w * X[c]; Sy += w * Y[c]; }
      if (act[c]) { const pw = w * gapOf(b, c) / Lf; Pn += pw; Pu += pw * Y[c] * R; Px += pw * X[c] * R; }
    }
    // faces of a rotated-shut kerf push only once their gap is gone: that offset acts like a load
    const NaxE = Nax - Pn * dA, MuE = Mu - Pu * dA, MvE = Mv + Px * dA;
    if (A < 1e-9) { ok = false; break; }
    cx = Sx / A * R; cy = Sy / A * R;
    let Ixx = 0, Iyy = 0, Ixy = 0;
    for (let c = 0; c < n; c++) {
      const w = st[c] === INTACT ? (sgn[c] < 0 ? Ec : sgn[c] > 0 ? Et : Em) : (act[c] ? Ek : 0);
      if (!w) continue;
      const dx = X[c] * R - cx, dy = Y[c] * R - cy;
      Ixx += w * dy * dy; Iyy += w * dx * dx; Ixy += w * dx * dy;
    }
    A *= dA; Ixx *= dA; Iyy *= dA; Ixy *= dA;
    const own = A * (2 * half) * (2 * half) / 12;       // each fibre's own width
    Ixx += own; Iyy += own;
    const det = Ixx * Iyy - Ixy * Ixy;
    const Mup = MuE - cy * NaxE, Mxp = -MvE - cx * NaxE;
    e1 = (Mxp * Ixx - Mup * Ixy) / det; e2 = (Mup * Iyy - Mxp * Ixy) / det;
    e0 = NaxE / A - e1 * cx - e2 * cy;
    ok = true;
    // which fibres are stretched and which squeezed? (their stiffness depends on it)
    let changed = false;
    for (let c = 0; c < n; c++) {
      const eps = e0 + e1 * X[c] * R + e2 * Y[c] * R;
      if (st[c] === INTACT) {
        const sg = eps < 0 ? -1 : 1;
        if (sg !== sgn[c] && flips[c] < 2) {
          if (sgn[c] !== 0 && ++flips[c] >= 2) sgn[c] = 0; else sgn[c] = sg;
          changed = true;
        }
      } else if (st[c] === CUT) {
        // the faces touch only when the wood around the kerf shortens by more than its gap (the stem rotating
        // over the cut): an open kerf carries nothing (D157)
        const want = Lf > 0 && eps * Lf + gapOf(b, c) < 0 ? 2 : 0;
        // a face that keeps toggling is left open: kerf faces push, they never pull (D157)
        if (want !== act[c] && flips[c] < 3) { act[c] = ++flips[c] >= 3 ? 0 : want; changed = true; }
      }
    }
    if (!changed) break;
  }
  for (let c = 0; c < n && !b.closed; c++) if (act[c]) b.closed = true;
  if (!ok) { b.e0 = b.e1 = b.e2 = 0; b.maxT = b.minC = 0; return false; }
  b.e0 = e0; b.e1 = e1; b.e2 = e2;
  b.load = [R, Nax, Mu, Mv];          // what it was solved for (the test harness checks equilibrium against it)
  const edge = (Math.abs(e1) + Math.abs(e2)) * half;
  let hi = 0, lo = 0;
  for (let c = 0; c < n; c++) if (st[c] === INTACT) {
    const eps = e0 + e1 * X[c] * R + e2 * Y[c] * R;
    if (eps + edge > hi) hi = eps + edge;
    if (eps - edge < lo) lo = eps - edge;
  }
  b.maxT = hi * Et; b.minC = lo * Ec;
  return true;
}

/** Axial force (N, + = pulling) in each fibre of a bundle from its last analyse(), into out[]. */
export function fibreForces(b, R, out) {
  const L = layout(b.N, b.G), n = L.n, dA = L.dA * R * R;
  const Et = CFG.MOR / CFG.TENS_STRAIN, Ec = CFG.COMP / CFG.COMP_STRAIN, Ek = CFG.KERF_CONTACT * Ec;
  for (let c = 0; c < n; c++) {
    const eps = b.e0 + b.e1 * L.X[c] * R + b.e2 * L.Y[c] * R;
    const w = b.state[c] === INTACT ? (eps < 0 ? Ec : Et) : (b.act[c] ? Ek : 0);
    out[c] = w * (w === Ek ? Math.min(0, kerfStrain(b, c, eps)) : eps) * dA;
  }
  return out;
}

let FLIPS = new Uint8Array(64);
function flipScratch(n) { if (FLIPS.length < n) FLIPS = new Uint8Array(n * 2); FLIPS.fill(0, 0, n); return FLIPS; }

// ---- (de)serialization for the welcome message ----
export function packBundle(b) {
  const cut = [];
  for (let i = 0; i < b.n; i++) if (b.state[i] === CUT) cut.push(i, +b.zmin[i].toFixed(4), +b.zmax[i].toFixed(4));
  const r = (a) => (a ? Array.from(a, (v) => +v.toFixed(4)) : 0);
  const sk = [];
  if (b.sk) for (let i = 0; i < b.n; i++) if (b.sk[2 * i] === b.sk[2 * i]) sk.push(i, +b.sk[2 * i].toFixed(4), +b.sk[2 * i + 1].toFixed(4));
  const cg = [];
  if (b.cg) for (let i = 0; i < b.n; i++) for (let w = 0; w < 2; w++) { const g = slopeOf(b, i, w); if (g) cg.push(i, w, +g[0].toFixed(3), +g[1].toFixed(3)); }
  // (fibres with more than one span of wood taken out, and the planes their edges were cut in, D188)
  const sp = [];
  if (b.sp) for (let i = 0; i < b.n; i++) if (b.sp[i] && b.sp[i].length > 2 && !isGone(b, i)) sp.push([i, b.sp[i].map((v) => +v.toFixed(4)), b.se[i].slice()]);
  const pl = b.pl ? b.pl.map((q) => [q.z, q.u, q.v]) : 0;
  return { N: b.N, G: b.G, at: b.at, cut, lo: r(b.lo), hi: r(b.hi), sk, cg, sp, pl };
}
export function unpackBundle(o) {
  const b = makeBundle(o.N, o.G || 0);
  b.at = o.at;
  for (let k = 0; k < o.cut.length; k += 3) { const i = o.cut[k]; b.state[i] = CUT; b.zmin[i] = o.cut[k + 1]; b.zmax[i] = o.cut[k + 2]; b.ncut++; }
  if (o.lo) b.lo = Float32Array.from(o.lo);
  if (o.hi) b.hi = Float32Array.from(o.hi);
  if (o.sk && o.sk.length) for (let k = 0; k < o.sk.length; k += 3) sawMark(b, [o.sk[k]], [o.sk[k + 1]], [o.sk[k + 2]]);
  if (o.cg && o.cg.length) for (let k = 0; k + 3 < o.cg.length; k += 4) setSlope(b, o.cg[k], [o.cg[k + 2], o.cg[k + 3]], o.cg[k + 1]);
  if (o.pl) b.pl = o.pl.map((q) => ({ z: q[0], u: q[1], v: q[2] }));
  // (zmin..zmax as packed: the span the bundle's solve uses)
  if (o.sp) for (const [i, sp, se] of o.sp) { const z0 = b.zmin[i], z1 = b.zmax[i]; spanArrays(b); b.sp[i] = sp; b.se[i] = se; b.zmin[i] = z0; b.zmax[i] = z1; }
  return b;
}
