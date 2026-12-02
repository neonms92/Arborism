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
export function setGone(b, i) { if (b.state[i] !== CUT) b.ncut++; b.state[i] = CUT; b.zmin[i] = -GONE_Z; b.zmax[i] = GONE_Z; }
/** Fraction of a bundle's fibres that are really there (1 unless it has split lengthwise). */
export function presence(b) { let g = 0; for (let i = 0; i < b.n; i++) if (isGone(b, i)) g++; return 1 - g / b.n; }

const LAYOUTS = new Map();
/** Fibre positions for a bundle N fibres across, in unit-radius coordinates. */
export function layout(N) {
  let l = LAYOUTS.get(N);
  if (!l) {
    const xs = [], ys = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / N * 2 - 1, y = (j + 0.5) / N * 2 - 1;
      if (x * x + y * y <= 1) { xs.push(x); ys.push(y); }
    }
    l = { N, n: xs.length, X: Float32Array.from(xs), Y: Float32Array.from(ys), dA: Math.PI / xs.length, cs: 2 / N };
    LAYOUTS.set(N, l);
  }
  return l;
}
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

export function makeBundle(N) {
  const n = layout(N).n;
  return {
    N, n,
    at: 0,                              // fraction along the segment where this bundle is weakest (the cut plane; 0 = base joint)
    ncut: 0,
    state: new Uint8Array(n),           // INTACT / CUT
    zmin: new Float32Array(n),          // for CUT fibres: axial extent of the wood removed (m from the segment base)
    zmax: new Float32Array(n),
    lo: null, hi: null,                 // per-fibre drawn extent (m) once a split has trimmed them; null = whole segment
    sk: null,                           // per fibre [z0, z1]: where the saw went through it while a joint held the cut (D172), NaN = nowhere; null = none
    cg: null,                           // per fibre the slopes of the planes the saw cut its kerf's two edges in (setSlope, D172); null = none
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
/** The saw went through fibres idx at z (to z1, if given) of a bundle whose cut a fibre zone's joint took (D172).
 *  A mark for drawing only (model/bark.js): the joint carries what it does to the wood. g: the cut's slope. */
export function sawMark(b, idx, z, z1 = z, g = null) {
  if (!b.sk) b.sk = new Float32Array(2 * b.n).fill(NaN);
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k], a = Math.min(z[k], z1[k]), c = Math.max(z[k], z1[k]), fresh = b.sk[2 * i] !== b.sk[2 * i];
    if (g) setSlope(b, i, g, fresh ? 2 : a < b.sk[2 * i] ? 0 : c > b.sk[2 * i + 1] ? 1 : -1);
    if (fresh) { b.sk[2 * i] = a; b.sk[2 * i + 1] = c; }
    else { b.sk[2 * i] = Math.min(b.sk[2 * i], a); b.sk[2 * i + 1] = Math.max(b.sk[2 * i + 1], c); }
  }
}

/**
 * The slope g = [dz/du, dz/dv] of the plane the saw cut fibre i in (D172), for the lower edge of its kerf (which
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

export function cutFibres(b, idx, z, g = null) {
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k];
    if (g) setSlope(b, i, g, b.state[i] === INTACT ? 2 : z[k] < b.zmin[i] ? 0 : z[k] > b.zmax[i] ? 1 : -1);
    if (b.state[i] === INTACT) { b.state[i] = CUT; b.zmin[i] = b.zmax[i] = z[k]; b.ncut++; }
    else { if (z[k] < b.zmin[i]) b.zmin[i] = z[k]; if (z[k] > b.zmax[i]) b.zmax[i] = z[k]; }
  }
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
  const L = layout(b.N), n = L.n, X = L.X, Y = L.Y, dA = L.dA * R * R;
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
  const L = layout(b.N), n = L.n, dA = L.dA * R * R;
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
  return { N: b.N, at: b.at, cut, lo: r(b.lo), hi: r(b.hi), sk, cg };
}
export function unpackBundle(o) {
  const b = makeBundle(o.N);
  b.at = o.at;
  for (let k = 0; k < o.cut.length; k += 3) { const i = o.cut[k]; b.state[i] = CUT; b.zmin[i] = o.cut[k + 1]; b.zmax[i] = o.cut[k + 2]; b.ncut++; }
  if (o.lo) b.lo = Float32Array.from(o.lo);
  if (o.hi) b.hi = Float32Array.from(o.hi);
  if (o.sk && o.sk.length) for (let k = 0; k < o.sk.length; k += 3) sawMark(b, [o.sk[k]], [o.sk[k + 1]], [o.sk[k + 2]]);
  if (o.cg && o.cg.length) for (let k = 0; k + 3 < o.cg.length; k += 4) setSlope(b, o.cg[k], [o.cg[k + 2], o.cg[k + 3]], o.cg[k + 1]);
  return b;
}
