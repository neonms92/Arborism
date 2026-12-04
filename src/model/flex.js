// How standing wood changes shape under load. Shared by host and clients; pure maths.
//
// fibres.analyse() gives every bundle a strain plane  eps = e0 + e1 x + e2 y:
// how much each of its fibres has stretched or shortened, as a fraction of its
// length. The fibres run the length L of their segment, from the disc at its
// base to the disc at its tip, so each fibre's change of length is eps * L, and
// the tip disc sits wherever those lengths put it:
//
//     moved along the stem by      e0 * L          (the fibres' mean change)
//     tilted by                    phi = (e2 u - e1 v) * L     (their differences)
//
// Severed fibres are not in the plane, so they have no say. Child segments grow
// from the tip disc, so tilts add up along the stem; and since loads are worked
// out on the tilted shape (structure.js), a tilt can feed itself.
//
// Each segment has an entry {phi, ext, base, tip}: base/tip are frames
// {q:[x,y,z,w], t:[x,y,z]} mapping undeflected piece-local coordinates to where
// that wood actually is:  p' = q p + t.  at(id, t) gives the frame of the
// cross-section a fraction t along the segment (the stem curves evenly between
// its discs). phi and ext follow their targets like a damped spring
// (FLEX_FREQ, FLEX_DAMP), so wood bounces when the load on it changes.
//
// All wood deforms, rooted or not (D194). A loose piece's bend is drawn about
// its own body: a piece held by a fibre zone is clamped at the zone's face (its
// root segment's base), any other piece bends about its mean position (the
// rigid frame that best fits its bent wood, by mass), the way a free body
// vibrates about its centre. Wood that has just come away keeps the bend it
// had: its root's base starts where it was relative to the new body (e.off)
// and eases to where it belongs from there.

import { CFG } from '../config.js';
import { segAxis, segLen, lerp3, segMass } from './world.js';
import { bundleBasis, layout, INTACT } from './fibres.js';

const MAX = 0.6;                               // rad per segment; anything near this has long since gone live
const IDENT = { q: [0, 0, 0, 1], t: [0, 0, 0] };

export class Flex {
  constructor(world) { this.world = world; this.st = new Map(); this.ver = 0; this.omKey = new Map(); this.om = new Map(); }

  clear() { this.st.clear(); this.omKey.clear(); this.om.clear(); this.ver++; }
  drop(segId) { this.st.delete(segId); }
  copy(from, to) {
    const e = this.st.get(from);
    if (e) this.st.set(to, { phi: [0, 0, 0], vel: [0, 0, 0], ext: 0, extV: 0, base: e.tip, tip: e.tip, ax: e.ax, L: e.L, a: e.a });
  }

  /**
   * Segment segId has just been cut short at fraction `at` (a divide or a split, D159): what is left of it keeps
   * the bend it had up to there, so its tip frame is where its new end already was. Until the next update the old
   * length and the whole segment's bend would put its end where the old top was.
   */
  trim(segId, at) {
    const e = this.st.get(segId); if (!e || e.loose) return;
    for (let k = 0; k < 3; k++) { e.phi[k] *= at; e.vel[k] *= at; if (e.pphi) e.pphi[k] *= at; }
    e.L *= at;
    e.tip = this.at(segId, 1);
    this.ver++;
  }

  /**
   * Frame of the cross-section a fraction t (0..1) along a segment, or null if that wood is where it was grown.
   * `prev`: where it was one update earlier (the wood's speed, for a body that parts from it: D185).
   */
  at(segId, t, prev = false) {
    const e = this.st.get(segId); if (!e) return null;
    if (e.loose) return { q: nlerp(e.base.q, e.tip.q, t), t: lerp3(e.base.t, e.tip.t, t) };
    const phi = prev && e.pphi ? e.pphi : e.phi, ext = prev && e.pphi ? e.pext : e.ext, base = prev && e.pphi ? e.pbase : e.base;
    // even curvature from base to here: turned by t*phi about the stem centre at t, which has itself moved
    // along the stem by the fibres' mean stretch and sideways by the arc so far
    const r = quatFromVec([phi[0] * t, phi[1] * t, phi[2] * t]), ax = e.ax, L = e.L;
    const c = [e.a[0] + ax[0] * L * t, e.a[1] + ax[1] * L * t, e.a[2] + ax[2] * L * t], rc = rot(r, c);
    const side = cross(phi, ax), k = t * t * L / 2, m = ext * L * t;
    const d = [c[0] - rc[0] + ax[0] * m + side[0] * k, c[1] - rc[1] + ax[1] * m + side[1] * k, c[2] - rc[2] + ax[2] * m + side[2] * k];
    const bd = rot(base.q, d);
    return { q: qmul(base.q, r), t: [bd[0] + base.t[0], bd[1] + base.t[1], bd[2] + base.t[2]] };
  }
  /** One rigid frame for a whole segment (its middle), for things that need the segment as a solid. */
  frame(segId) { return this.at(segId, 0.5); }
  /**
   * The frame a body should start in when the wood beyond this segment's base bundle parts from it: the base
   * disc's frame, carried through the bundle's own tilt and stretch. Fibres across that bundle then start at
   * exactly the lengths they had.
   */
  joint(segId, prev = false) {
    const e = this.st.get(segId); if (!e || e.loose) return null;
    const phi = prev && e.pphi ? e.pphi : e.phi, ext = prev && e.pphi ? e.pext : e.ext, base = prev && e.pphi ? e.pbase : e.base;
    const r = quatFromVec(phi), ra = rot(r, e.a), m = ext * e.L;
    const bd = rot(base.q, [e.a[0] - ra[0] + e.ax[0] * m, e.a[1] - ra[1] + e.ax[1] * m, e.a[2] - ra[2] + e.ax[2] * m]);
    return { q: qmul(base.q, r), t: [bd[0] + base.t[0], bd[1] + base.t[1], bd[2] + base.t[2]] };
  }

  /**
   * Wood that has just parted (segments ids; its new body starts at frame `root`, in the old body's coordinates)
   * keeps the bend it had: every segment keeps its tilt and stretch, and the root segment's base starts where it
   * was relative to the new body (e.off), easing from there to where it belongs (update). D194: it went on to
   * relax straight and never bent again.
   */
  release(ids, root, face = null) {
    const iq = root ? [-root.q[0], -root.q[1], -root.q[2], root.q[3]] : null;
    const rel = (f) => (iq ? { q: qmul(iq, f.q), t: rot(iq, [f.t[0] - root.t[0], f.t[1] - root.t[1], f.t[2] - root.t[2]]) } : { q: f.q.slice(), t: f.t.slice() });
    const set = new Set(ids);
    for (const id of ids) {
      const s = this.world.segs.get(id);
      let e = this.st.get(id);
      // (a root cut part way along a segment is new wood: it starts at the face, `face` in the old coordinates)
      if (!e && face && s && !set.has(s.parent)) { const o = rel(face); this.st.set(id, { phi: [0, 0, 0], vel: [0, 0, 0], ext: 0, extV: 0, base: o, tip: o, off: o, ax: segAxis(s), L: segLen(s), a: s.a }); continue; }
      if (!e) continue;
      if (e.loose) { this.st.delete(id); continue; }
      if (!(s && set.has(s.parent))) { e.off = rel(e.base); e.base = e.off; }
      if (e.pbase && !(s && set.has(s.parent))) e.pbase = e.off;
      e.tip = rel(e.tip);
    }
    this.ver++;
  }

  /**
   * A free piece's bend about its mean position (D194). Its shape is worked out from its root segment's base, as
   * if clamped there; then the whole piece is moved by the small rigid turn and shift that puts its bent wood's
   * mass back where its straight wood's is, on average, so a log resting on two supports sags in the middle
   * instead of swinging its far end down from the root. That frame becomes the root's base (on top of e.off).
   */
  meanFrame(segs, root) {
    let M = 0; const c = [0, 0, 0], d = [0, 0, 0], pts = [];
    for (const s of segs) {
      const m = segMass(s) + (s.leaf || 0); if (!(m > 0)) continue;
      for (const t of [0.25, 0.75]) {
        const x = lerp3(s.a, s.b, t), y = frameApply(this.at(s.id, t), x);
        pts.push([m / 2, x, y]); M += m / 2;
        for (let k = 0; k < 3; k++) { c[k] += m / 2 * x[k]; d[k] += m / 2 * (y[k] - x[k]); }
      }
    }
    if (!(M > 0)) return;
    for (let k = 0; k < 3; k++) { c[k] /= M; d[k] /= M; }
    // the turn th (small) that best takes the bent wood back: I th = -sum m r x (y - x - d), I about c
    const I = [0, 0, 0, 0, 0, 0, 0, 0, 0], h = [0, 0, 0];
    for (const [m, x, y] of pts) {
      const r = [x[0] - c[0], x[1] - c[1], x[2] - c[2]], u = [y[0] - x[0] - d[0], y[1] - x[1] - d[1], y[2] - x[2] - d[2]], rr = r[0] * r[0] + r[1] * r[1] + r[2] * r[2];
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) I[a * 3 + b] += m * ((a === b ? rr : 0) - r[a] * r[b]);
      const q = cross(r, u); h[0] -= m * q[0]; h[1] -= m * q[1]; h[2] -= m * q[2];
    }
    const tr = I[0] + I[4] + I[8]; for (let a = 0; a < 3; a++) I[a * 4] += 1e-3 * tr + 1e-9;      // (about its own axis a stick has none)
    const th = solve3(I, h); if (!th) return;
    const e = this.st.get(root.id), q = quatFromVec(th), rc = rot(q, c);
    // move by: turn th about c, then back by the mean shift
    const F = { q, t: [c[0] - rc[0] - d[0], c[1] - rc[1] - d[1], c[2] - rc[2] - d[2]] };
    const B = e.base, bt = rot(F.q, B.t);
    e.base = { q: qmul(F.q, B.q), t: [bt[0] + F.t[0], bt[1] + F.t[1], bt[2] + F.t[2]] };
    // every segment's frames follow (each child's base is its parent's tip)
    const order = segs;
    for (const s of order) {
      const g = this.st.get(s.id); if (!g || g.loose) continue;
      if (s !== root) { const ps = this.world.segs.get(s.parent); const pg = this.st.get(s.parent); if (pg && ps && ps.piece === s.piece) { const atBase = Math.abs(s.a[0] - ps.a[0]) + Math.abs(s.a[1] - ps.a[1]) + Math.abs(s.a[2] - ps.a[2]) < 1e-4; g.base = atBase ? this.at(s.parent, 0) : pg.tip; } }
      g.tip = this.at(s.id, 1);
    }
  }

  /**
   * The first natural frequency (rad/s) of every stem of rooted piece pieceId, into this.om (seg id -> rad/s),
   * worked out again only when the wood has changed (a cut, a split, new wood). Rayleigh's quotient
   * w^2 = g sum(m d) / sum(m d^2), d being how far each bit of wood would move if its weight pushed the stem
   * sideways: each joint of the stem turns by (moment beyond it) / (EI / L), and moves everything beyond it by
   * that angle times its distance.
   */
  frequencies(pieceId) {
    const w = this.world, segs = w.segsOf(pieceId);
    let key = `${pieceId}:${segs.length}`;
    for (const s of segs) key += s.f.ncut ? `,${s.id}:${s.f.ncut}` : '';
    if (this.omKey.get(pieceId) === key) return;
    this.omKey.set(pieceId, key);
    const g = 9.81, info = new Map();
    for (const s of segs) {
      const L = segLen(s);
      info.set(s.id, { s, m: segMass(s) + (s.leaf || 0), c: lerp3(s.a, s.b, 0.5), k: bendStiffness(s) / Math.max(0.05, L), kids: w.kids(s.id).filter((k) => w.segs.get(k)?.piece === pieceId) });
    }
    const subtree = (id, out = []) => { out.push(id); for (const k of info.get(id).kids) subtree(k, out); return out; };
    for (const s of segs) {
      const p = info.get(s.parent);
      if (p && w.stemNext(s.parent) === s.id) continue;           // not the base of a stem
      const chain = [s.id];
      for (let n = w.stemNext(s.id); n && info.has(n); n = w.stemNext(n)) chain.push(n);
      const idx = new Map(chain.map((id, i) => [id, i]));
      // every bit of wood the stem carries, and the last joint of the stem it hangs beyond
      const all = subtree(s.id), att = new Map();
      for (const id of all) { let a = id; while (!idx.has(a)) a = info.get(a).s.parent; att.set(id, idx.get(a)); }
      const J = chain.map((id) => info.get(id).s.a);
      const th = new Float64Array(chain.length);
      for (let j = 0; j < chain.length; j++) {
        let M = 0;
        for (const id of all) { if (att.get(id) < j) continue; const q = info.get(id); M += q.m * g * dist(q.c, J[j]); }
        th[j] = M / Math.max(1, info.get(chain[j]).k);
      }
      let num = 0, den = 0;
      for (const id of all) {
        const q = info.get(id); let d = 0;
        for (let j = 0; j <= att.get(id); j++) d += th[j] * dist(q.c, J[j]);
        num += q.m * d; den += q.m * d * d;
      }
      const om = den > 0 ? Math.sqrt(g * num / den) : CFG.ROD_W_MAX;
      const wv = Math.min(CFG.ROD_W_MAX, Math.max(CFG.ROD_W_MIN, om));
      for (const id of chain) this.om.set(id, wv);
    }
  }

  /**
   * plane(seg) -> [e0, e1, e2], the bundle's strain plane, or null. clamped: the root segments of loose pieces that
   * a fibre zone holds (their base is the zone's face); every other loose piece bends about its mean position.
   */
  update(dt, plane, clamped = null) {
    const w = this.world, om = CFG.FLEX_FREQ, damp = 2 * CFG.FLEX_DAMP * om;
    const steps = Math.max(1, Math.ceil(dt * om / 0.25)), h = dt / steps;
    const seen = new Set(), fade = Math.exp(-dt * 5);
    let moved = 0;
    for (const [id, e] of this.st) {
      if (!e.loose) continue;
      seen.add(id);
      for (let k = 0; k < 3; k++) { e.tip.q[k] *= fade; e.tip.t[k] *= fade; }
      const n = Math.hypot(e.tip.q[0], e.tip.q[1], e.tip.q[2], e.tip.q[3]); for (let k = 0; k < 4; k++) e.tip.q[k] /= n;
      moved = 1;
      if (!w.segs.has(id) || (Math.abs(e.tip.q[3]) > 0.9999995 && Math.hypot(e.tip.t[0], e.tip.t[1], e.tip.t[2]) < 5e-4)) this.st.delete(id);
    }
    for (const piece of w.pieces.values()) {
      const segs = w.segsOf(piece.id), free = [];
      if (!segs.length) continue;
      this.frequencies(piece.id);
      for (const s of segs) {
        seen.add(s.id);
        let e = this.st.get(s.id);
        if (e && e.loose) e = null;
        if (!e) this.st.set(s.id, e = { phi: [0, 0, 0], vel: [0, 0, 0], ext: 0, extV: 0, base: IDENT, tip: IDENT });
        e.pphi = e.phi.slice(); e.pext = e.ext; e.pbase = e.base;     // (where it was: at(.., prev))
        const L = segLen(s), ax = segAxis(s);
        e.ax = ax; e.L = L; e.a = s.a;
        const pl = plane(s), tg = [0, 0, 0];
        let tx = 0;
        if (pl) {
          const { u, v } = bundleBasis(ax);
          for (let k = 0; k < 3; k++) tg[k] = (pl[2] * u[k] - pl[1] * v[k]) * L;
          const m = Math.hypot(tg[0], tg[1], tg[2]);
          if (m > MAX) for (let k = 0; k < 3; k++) tg[k] *= MAX / m;
          tx = Math.max(-0.2, Math.min(0.2, pl[0]));
        }
        // the tilt: a damped oscillator at its stem's own frequency, stepped implicitly (stable at any stiffness)
        const w0 = this.om.get(s.id) || om, z = CFG.FLEX_DAMP, hh = dt, den = 1 + 2 * z * w0 * hh + w0 * w0 * hh * hh;
        for (let k = 0; k < 3; k++) {
          e.vel[k] = (e.vel[k] + hh * w0 * w0 * (tg[k] - e.phi[k])) / den;
          const d = e.vel[k] * hh; e.phi[k] += d; moved += Math.abs(d);
        }
        for (let n = 0; n < steps; n++) {
          e.extV += (om * om * (tx - e.ext) - damp * e.extV) * h;
          const d = e.extV * h; e.ext += d; moved += Math.abs(d);
        }
        const ps0 = s.parent >= 0 ? w.segs.get(s.parent) : null, pe = ps0 && ps0.piece === s.piece ? this.st.get(s.parent) : null;
        // a child grows from its parent's tip, except the half of a lengthwise split, which hangs from its parent's base
        const ps = pe ? ps0 : null, atBase = ps && Math.abs(s.a[0] - ps.a[0]) + Math.abs(s.a[1] - ps.a[1]) + Math.abs(s.a[2] - ps.a[2]) < 1e-4;
        if (pe) { e.base = atBase ? this.at(s.parent, 0) : pe.tip; e.off = null; }
        else if (piece.fixed) e.base = IDENT;
        else {
          // the root of a loose piece: where it was when it came away (e.off). Held by a zone it stays there, the
          // zone's face; free, it eases to the body's frame moved to the wood's mean position (below, once the rest
          // of the piece has its shape)
          // (held: the zone's face on the body is where its root's base was when it formed, so it stays there; the
          // body itself was turned to fit the bent wood, structure.bentPose)
          const held = clamped && clamped.has(s.id);
          if (e.off && !held) { fadeFrame(e.off, fade); if (Math.abs(e.off.q[3]) > 0.9999995 && Math.hypot(e.off.t[0], e.off.t[1], e.off.t[2]) < 5e-4) e.off = null; }
          e.base = e.off || IDENT;
          if (!held) free.push(s);
        }
        e.tip = this.at(s.id, 1);
      }
      if (!piece.fixed && free.length === 1 && segs.length > 1) this.meanFrame(segs, free[0]);
    }
    for (const id of this.st.keys()) if (!seen.has(id)) { this.st.delete(id); moved = 1; }
    if (moved > 1e-7) this.ver++;                        // lets the view skip redrawing wood that has not moved
  }
}

function fadeFrame(f, k) {
  for (let i = 0; i < 3; i++) { f.q[i] *= k; f.t[i] *= k; }
  const n = Math.hypot(f.q[0], f.q[1], f.q[2], f.q[3]); for (let i = 0; i < 4; i++) f.q[i] /= n;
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
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** A segment's bending stiffness EI (N m^2) from its intact fibres, at the mean of the tension and compression moduli. */
export function bendStiffness(s) {
  const f = s.f; if (!f) return 0;
  if (f._ei !== undefined && f._eiCut === f.ncut && f._eiR === s.r0 + s.r1) return f._ei;
  const Ly = layout(f.N, f.G), R = (s.r0 + s.r1) / 2, dA = Ly.dA * R * R, E = (CFG.MOR / CFG.TENS_STRAIN + CFG.COMP / CFG.COMP_STRAIN) / 2;
  let A = 0, Sx = 0, Sy = 0;
  for (let i = 0; i < Ly.n; i++) if (f.state[i] === INTACT) { A += 1; Sx += Ly.X[i]; Sy += Ly.Y[i]; }
  let I = 0;
  if (A > 0) { const cx = Sx / A, cy = Sy / A; for (let i = 0; i < Ly.n; i++) if (f.state[i] === INTACT) I += ((Ly.X[i] - cx) ** 2 + (Ly.Y[i] - cy) ** 2) / 2; }
  f._ei = E * I * dA * R * R; f._eiCut = f.ncut; f._eiR = s.r0 + s.r1;
  return f._ei;
}

export function frameApply(f, p) { if (!f) return [p[0], p[1], p[2]]; const r = rot(f.q, p); return [r[0] + f.t[0], r[1] + f.t[1], r[2] + f.t[2]]; }
export function frameDir(f, d) { return f ? rot(f.q, d) : [d[0], d[1], d[2]]; }
export function frameInverse(f, p) { if (!f) return [p[0], p[1], p[2]]; return rot([-f.q[0], -f.q[1], -f.q[2], f.q[3]], [p[0] - f.t[0], p[1] - f.t[1], p[2] - f.t[2]]); }

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function nlerp(a, b, t) {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  const q = [a[0] + (b[0] * s - a[0]) * t, a[1] + (b[1] * s - a[1]) * t, a[2] + (b[2] * s - a[2]) * t, a[3] + (b[3] * s - a[3]) * t];
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}
function quatFromVec(v) {
  const a = Math.hypot(v[0], v[1], v[2]);
  if (a < 1e-9) return [0, 0, 0, 1];
  const s = Math.sin(a / 2) / a;
  return [v[0] * s, v[1] * s, v[2] * s, Math.cos(a / 2)];
}
function qmul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
function rot(q, v) {   // v + 2 qv x (qv x v + w v)
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const cx = y * v[2] - z * v[1] + w * v[0], cy = z * v[0] - x * v[2] + w * v[1], cz = x * v[1] - y * v[0] + w * v[2];
  return [v[0] + 2 * (y * cz - z * cy), v[1] + 2 * (z * cx - x * cz), v[2] + 2 * (x * cy - y * cx)];
}
