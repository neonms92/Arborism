// Which parts of a segment's bark show (DESIGN.md 3.5, D161, D171). Pure: the view draws bark with it
// (view/wood.js) and the engine tests check it against where the bar went (FM-61).
//
// Bark is one skin round the outermost fibres. Each piece of it is owned by the outermost fibre behind it and
// shows only where that fibre is still there. A fibre is there between its ends (lo..hi, once a split has
// trimmed it), less its kerf (CUT: zmin..zmax, the width of the chain either side) and less the marks the saw
// left where a fibre zone's joint took the cut (sk, D171).
//
// The skin sits further out than the fibre's centre line, and a slanted cut meets it at another height than it
// meets the fibre: up to a whole fibre pitch times the slope off on a steep notch cut, so the bar visibly passed
// through bark that was then drawn whole a few centimetres away. So every end and kerf edge of the owning fibre
// is carried out to the bark along the slope of the cut it belongs to, found from the same edge in the fibres
// round it: a slanted cut slants through the bark, through the place the bar went.

import { CFG } from '../config.js';
import { layout, CUT, isGone, slopeOf, spansOf } from './fibres.js';

const NEIGH = new Map();
/** For each fibre of a bundle's layout, the fibres round it (within 1.6 fibre pitches, D176): [j, dx, dy], the
 *  offset in fibre pitches. */
function neighbours(N, G) {
  const key = N * 1000 + (G | 0);
  let nb = NEIGH.get(key);
  if (nb) return nb;
  const Ly = layout(N, G), cs = Ly.cs, r2 = (1.6 * cs) * (1.6 * cs);
  nb = [];
  for (let i = 0; i < Ly.n; i++) {
    const l = [];
    for (let j = 0; j < Ly.n; j++) {
      if (j === i) continue;
      const dx = Ly.X[j] - Ly.X[i], dy = Ly.Y[j] - Ly.Y[i];
      if (dx * dx + dy * dy < r2) l.push([j, dx / cs, dy / cs]);
    }
    nb.push(l);
  }
  NEIGH.set(key, nb);
  return nb;
}

/** The outermost fibre of layout Ly in the direction (c, sn) (cosine and sine round the bundle from u): the one
 *  whose bark that is. */
export function ownerOf(Ly, c, sn) {
  // (a little off the farthest out for being off to one side: of a flat row of fibres, the one straight behind)
  let own = 0, best = -Infinity;
  for (let i = 0; i < Ly.n; i++) { const d = Ly.X[i] * c + Ly.Y[i] * sn - 0.05 * Math.abs(Ly.Y[i] * c - Ly.X[i] * sn); if (d > best) { best = d; own = i; } }
  return own;
}

/** The saw marks of fibre i (sk, D171): [z0, z1] or null. */
export const markOf = (f, i) => (f.sk && f.sk[2 * i] === f.sk[2 * i] ? [f.sk[2 * i], f.sk[2 * i + 1]] : null);

// The edges a fibre can have along its segment (m from the segment base; NaN = it has none).
const LO = 0, HI = 1, K0 = 2, K1 = 3, M0 = 4, M1 = 5;
function edge(f, i, k, L, z = NaN) {
  switch (k) {
    // a fibre a split trimmed ends where the saw left it, even past the segment's end (its cut belongs to the
    // segment next door, and its slope is still this cut's); an untrimmed one runs the whole segment
    case LO: return f.lo && f.lo[i] !== 0 ? f.lo[i] : NaN;
    case HI: return f.hi && Math.abs(f.hi[i] - L) > 1e-5 ? f.hi[i] : NaN;
    // (of a fibre's spans of wood taken out, the edge nearest z; zmin..zmax without one, D188)
    case K0: case K1: {
      if (f.state[i] !== CUT) return NaN;
      if (z !== z) return k === K0 ? f.zmin[i] : f.zmax[i];
      const sp = spansOf(f, i); let best = NaN, bd = Infinity;
      for (let q = k === K0 ? 0 : 1; q < sp.length; q += 2) { const d = Math.abs(sp[q] - z); if (d < bd) { bd = d; best = sp[q]; } }
      return best;
    }
    case M0: return markOf(f, i) ? f.sk[2 * i] : NaN;
    default: return markOf(f, i) ? f.sk[2 * i + 1] : NaN;
  }
}

/** Axial spans of fibre i of segment s (length L) still there: [[a, b], ...] in order (empty ones left out). */
export function fibreSpans(s, i, L) {
  return spansAt(s, i, L, 0, 0, 0, null, false);
}

/**
 * The spans of bark owned by fibre i of segment s (length L, radius R) at a point (dx, dy) m out from the
 * fibre's centre line, in the bundle's (u, v): always the same number of intervals for the same fibre, in order,
 * an empty one as [a, a], so that two points' answers pair up into the quads between them. Each edge is moved
 * along the slope of its cut, and a kerf is as wide along the stem as a chain cutting at that slope makes it.
 * stem: [the segments before s on its stem, nearest first; those after it]: a steep cut through the same fibre
 * there can reach this segment's bark, and takes it away here too.
 */
export function barkSpans(s, i, L, R, dx, dy, stem = null) {
  return spansAt(s, i, L, R, dx, dy, stem, true);
}

// the fibre of segment q nearest to fibre i of segment s (both at radius R): [j, its offset from i in m]
function across(s, i, q, R) {
  const a = layout(s.f.N, s.f.G), b = layout(q.f.N, q.f.G), x = a.X[i], y = a.Y[i];
  let j = 0, bd = Infinity;
  for (let k = 0; k < b.n; k++) { const d = (b.X[k] - x) ** 2 + (b.Y[k] - y) ** 2; if (d < bd) { bd = d; j = k; } }
  return [j, (b.X[j] - x) * R, (b.Y[j] - y) * R];
}

function spansAt(s, i, L, R, dx, dy, stem, keepEmpty) {
  const f = s.f;
  if (isGone(f, i)) return keepEmpty ? [[0, 0]] : [];
  const kh = CFG.KERF_WIDTH / 2, far = dx || dy;
  // an edge of fibre j of segment q (its base `base` m along s), carried out to the bark: [z along s, kerf stretch]
  const at = (q, j, k, Lq, base, ox, oy) => {
    const z = edge(q.f, j, k, Lq);
    if (z !== z) return [NaN, 1];
    if (!far) return [z + base, 1];
    const [gx, gy] = slope(q.f, j, k, Lq, z, R);
    return [z + base + (gx * (dx - ox) + gy * (dy - oy)), Math.hypot(1, gx, gy)];
  };
  const src = [[s, i, L, 0, 0, 0]];
  if (stem && far) {
    // the stem either way, as far as a cut at the steepest slope could reach from the fibre's line to the bark
    const reach = 6 * 2.2 * R / f.N + 2 * R;
    let base = 0;
    for (const q of stem[0] || []) { const Lq = segLenOf(q); base -= Lq; const [j, ox, oy] = across(s, i, q, R); if (!isGone(q.f, j)) src.push([q, j, Lq, base, ox, oy]); if (-base > reach) break; }
    base = L;
    for (const q of stem[1] || []) { const Lq = segLenOf(q), [j, ox, oy] = across(s, i, q, R); if (!isGone(q.f, j)) src.push([q, j, Lq, base, ox, oy]); base += Lq; if (base - L > reach) break; }
  }
  let lo = -Infinity, hi = Infinity;
  const cuts = [];
  for (const [q, j, Lq, base, ox, oy] of src) {
    const own = q === s;
    // where this wood starts and stops: its own ends; a parted end of the segment before (or after) it on the
    // stem only where that end, carried out to the bark, reaches into this one
    const [l] = at(q, j, LO, Lq, base, ox, oy), [h] = at(q, j, HI, Lq, base, ox, oy);
    if (l === l && (own || base < 0)) lo = Math.max(lo, l);
    if (h === h && (own || base > 0)) hi = Math.min(hi, h);
    {
      const [z0, w0] = at(q, j, M0, Lq, base, ox, oy);
      if (z0 === z0) { const [z1, w1] = at(q, j, M1, Lq, base, ox, oy); cuts.push([z0 - kh * w0, z1 + kh * w1, edge(q.f, j, M0, Lq) + base]); }
    }
    // every span of wood the saw took out of it, each edge along the plane it was cut in (D188)
    if (q.f.state[j] === CUT) {
      const sp = spansOf(q.f, j), se = q.f.se && q.f.se[j];
      for (let k = 0; k < sp.length; k += 2) {
        const e = [0, 1].map((w) => {
          const z = sp[k + w];
          if (!far) return [z + base, 1];
          const c = se ? se[k + w] : -1, P = c >= 0 && q.f.pl ? q.f.pl[c] : null;
          const [gx, gy] = P && R > 0 ? [P.u / R, P.v / R] : slope(q.f, j, w ? K1 : K0, Lq, z, R);
          return [z + base + (gx * (dx - ox) + gy * (dy - oy)), Math.hypot(1, gx, gy)];
        });
        cuts.push([e[0][0] - kh * e[0][1], e[1][0] + kh * e[1][1], sp[k] + base]);
      }
    }
  }
  if (lo === -Infinity) lo = 0;
  if (hi === Infinity) hi = L;
  cuts.sort((p, q) => p[2] - q[2]);
  const out = [];
  let a = lo;
  for (const [c0, c1] of cuts) {
    const b = Math.max(a, Math.min(hi, c0));
    if (keepEmpty || b - a > 1e-6) out.push([a, b]);
    a = Math.min(hi, Math.max(a, b, c1));
  }
  if (keepEmpty || hi - a > 1e-6) out.push([a, Math.max(a, hi)]);
  return out;
}

/** The slope [dz/dx, dz/dy] (per m across the stem, in the bundle's u, v) of fibre i's wood where it ends at z:
 *  its upper end (upper true) or its lower; as the bark and cut face are drawn there. R: the stem's radius there. */
export function endSlope(s, i, L, z, R, upper) {
  // (b.cg holds one slope a side: a fibre the saw has been through twice, as at a notch's mouth, has both cuts'
  // edges on each side, and the later cut's slope tipped the earlier one's face: there, from its neighbours. The
  // bark keeps the known slope there: fitted, FM-61 left more bark on steep cuts)
  const f = s.f;
  return slope(f, i, upper ? K0 : K1, L, z, R, f.state[i] === CUT && spansOf(f, i).length > 2);
}

const segLenOf = (q) => Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1], q.b[2] - q.a[2]);

/**
 * The slope (dz/dx, dz/dy, per m across the stem) of the cut that made edge k of fibre i, where it is z: the
 * plane the saw cut in where the bundle knows it (f.cg); otherwise (a break, a scripted cut) a least-squares plane through the same edge of the fibres round it that have one near z (within a steep cut's
 * rise across them), held to at most 6 (80 degrees off square across the stem).
 */
function slope(f, i, k, L, z, R, fit = false) {
  // the plane the saw cut in, where it is known (D171)
  const known = !fit && slopeOf(f, i, k === K0 || k === M0 || k === HI ? 0 : 1);
  if (known) return known;
  const N = f.N, nb = neighbours(N, f.G)[i], cs = 2 * R / N, near = 6 * cs;
  let xx = 0, xy = 0, yy = 0, xz = 0, yz = 0, m = 0;
  for (const [j, cx, cy] of nb) {
    if (isGone(f, j)) continue;
    const zj = edge(f, j, k, L, z);
    if (zj !== zj || Math.abs(zj - z) > near) continue;
    const x = cx * cs, y = cy * cs, d = zj - z;
    xx += x * x; xy += x * y; yy += y * y; xz += x * d; yz += y * d; m++;
  }
  if (!m) return [0, 0];
  // a little pull toward level keeps it defined when the neighbours lie in a line
  const lam = 0.05 * cs * cs, a = xx + lam, c = yy + lam, det = a * c - xy * xy;
  let gx = (c * xz - xy * yz) / det, gy = (a * yz - xy * xz) / det;
  const g = Math.hypot(gx, gy);
  if (g > 6) { gx *= 6 / g; gy *= 6 / g; }
  return [gx, gy];
}
