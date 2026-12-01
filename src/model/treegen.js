// Seeded tree generator (Wood Model step 1, D160): a tree is grown year by year from a sapling, then cut into
// the segments the physics runs on. Shaped by the TREE_* / BRANCH_* / SEG_LEN / FIBRE_* values in config (the
// Tab menu), or by an explicit shape `o` (treeShape), so that every machine grows the same tree from the same
// numbers whatever its own menu says (the other trees in the yards, model/stands.js, are drawn on every machine
// from their shape before any of their wood exists).
//
// Growth (growStems): each year every living leader adds a shoot, and buds on the new shoot become limbs; limbs
// grow towards a length they approach year by year and carry twigs. A limb whose base falls below the crown (the
// crown keeps CROWN_RATIO of the height as the tree grows) dies and is shed; a twig dies after TWIG_LIFE years.
// What is shed leaves its knot in the wood that grew over it. Every node's radius comes from the foliage it
// carries (pipe model), and it never shrinks: each year's growth is a ring. One leader may fork into two
// codominant stems (TREE_FORK), the tight fork that traps bark.
//
// generateTree returns [{id, parent, a, b, r0, r1, leaf, N, k?, g, kn?}] with parents before children (N =
// fibres across that segment's bundle; g = [rings at a, rings at b]; k = radius of the knot of the branch
// leaving its tip; kn = buried knots of shed branches [[z along the segment, dx, dy, dz, radius, born, died]]).
// The trunk comes first, base to top.

import { CFG } from '../config.js';
import { gridFor } from './fibres.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The job tree's shape from the menu: height, diameter, branch density and length, segment length, segment cap, fibre width, growth. */
export function treeShape(over = {}) {
  return { h: CFG.TREE_HEIGHT, d: CFG.TREE_DIAMETER, dens: CFG.BRANCH_DENSITY, blen: CFG.BRANCH_LENGTH, sl: CFG.SEG_LEN, cap: CFG.SEG_CAP, pitch: CFG.FIBRE_PITCH,
    lean: CFG.TREE_LEAN, leanAz: CFG.TREE_LEAN_AZ, age: CFG.TREE_AGE, crown: CFG.CROWN_RATIO, fork: CFG.TREE_FORK, twig: CFG.TWIG_LIFE, ...over };
}

const NODE = 0.25;            // m between the nodes a shoot lays down (the stems' polylines; segments are cut from them)
const PIPE = 2.5;             // radius ~ (foliage carried)^(1 / PIPE)
const TAPER = 0.6;            // ...times (1 + TAPER * share of the stem's length beyond the node): stems thicken towards their base
const arcOf = (s, n) => n * NODE;   // nodes are laid NODE apart (the last of a shoot may be closer; close enough for taper)
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const SPREAD = 0.55;          // rad: a side shoot leaves its stem at least this wide (only the codominant fork is tighter)
/** dir turned away from the parent's direction pd until they are at least SPREAD apart. */
function spread(dir, pd) {
  const d = norm(dir), c = d[0] * pd[0] + d[1] * pd[1] + d[2] * pd[2];
  if (c <= Math.cos(SPREAD)) return d;
  let o = [d[0] - pd[0] * c, d[1] - pd[1] * c, d[2] - pd[2] * c];
  if (Math.hypot(o[0], o[1], o[2]) < 1e-6) o = Math.abs(pd[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  o = norm(o);
  return norm([pd[0] * Math.cos(SPREAD) + o[0] * Math.sin(SPREAD), pd[1] * Math.cos(SPREAD) + o[1] * Math.sin(SPREAD), pd[2] * Math.cos(SPREAD) + o[2] * Math.sin(SPREAD)]);
}

/**
 * Grow the tree's stems, year by year. Returns {stems, Y} where each stem is
 * {par: parent stem index (-1 trunk), at: node index on the parent it leaves from, born, died (year or -1),
 *  order (0 leader, 1 limb, 2 twig), pts: [[x,y,z]...], yr: [year each node was laid], r: [final radius per node],
 *  hist: per node, radius at the end of each year (Float32Array(Y), 0 before it grew)}.
 * Radii are unscaled (generateTree scales them to the shape's base diameter).
 */
export function growStems(seed, origin = [0, 0, 0], o = treeShape()) {
  const R = rng(seed), rnd = (a, b) => a + (b - a) * R();
  const H = o.h, scale = H / 11, dens = o.dens, blen = o.blen * scale;
  const Y = Math.max(4, Math.round(o.age || 30)), crown = Math.min(0.95, Math.max(0.2, o.crown ?? 0.66));
  const twigLife = Math.max(1, Math.round(o.twig ?? 14)), SL = Math.max(0.1, o.sl), cap = o.cap;
  const count = (per, len) => { const x = per * len * dens, n = Math.floor(x); return n + (R() < x - n ? 1 : 0); };
  const stems = [];
  let budget = 0;                                     // segments the living stems will roughly come to (SEG_CAP)
  const segsFor = (len) => Math.max(1, Math.round(len / SL)) + 1;
  const mk = (par, at, born, order, p0, dir, lmax, tau, lift, wobble) => {
    const s = { par, at, born, died: -1, order, pts: [p0.slice()], yr: [born], dir: norm(dir), lmax, tau, lift, wobble, len: 0, kids: [] };
    stems.push(s); if (par >= 0) stems[par].kids.push(stems.length - 1);
    budget += segsFor(lmax);
    return s;
  };

  // Trunk: a lean, so a felling cut has something to work with. The menu can set it (degrees; -1 = random).
  // Both draws happen either way, so setting the lean changes nothing else about the tree.
  let lean = rnd(0.10, 0.15), leanAz = rnd(0, Math.PI * 2);
  if (o.lean >= 0) lean = o.lean * Math.PI / 180;
  if (o.leanAz >= 0) leanAz = o.leanAz * Math.PI / 180;
  const trunk = mk(-1, 0, 0, 0, origin, [Math.sin(lean) * Math.cos(leanAz), o.lean >= 0 ? Math.cos(lean) : 1, Math.sin(lean) * Math.sin(leanAz)], H, 0, 0.03, 0.02);
  // a leader's length after `a` years: fast while young, slowing (the trunk reaches H in year Y)
  const tauH = Y * 0.6, leaderLen = (a, L) => L * (1 - Math.exp(-a / tauH)) / (1 - Math.exp(-Y / tauH));
  const forkAt = R() < (o.fork ?? 0) ? rnd(0.45, 0.65) : 2, forkAz = rnd(0, Math.PI * 2);
  let az = rnd(0, Math.PI * 2), firstDone = false;

  // lay new nodes along stem s for `ext` m, steering with its lift and wobble; returns the new node indices
  const extend = (s, ext, y) => {
    const out = [];
    while (ext > 1e-6) {
      const step = Math.min(NODE, ext); ext -= step;
      const w = s.wobble * step;
      s.dir = norm([s.dir[0] + rnd(-w, w), s.dir[1] + s.lift * step + rnd(-w, w), s.dir[2] + rnd(-w, w)]);
      const p = s.pts[s.pts.length - 1];
      s.pts.push([p[0] + s.dir[0] * step, p[1] + s.dir[1] * step, p[2] + s.dir[2] * step]); s.yr.push(y);
      s.len += step; out.push(s.pts.length - 1);
    }
    return out;
  };
  const kill = (i, y) => { const s = stems[i]; if (s.died >= 0) return; s.died = y; budget -= segsFor(s.lmax); for (const k of s.kids) kill(k, y); };
  const height = (p) => p[1] - origin[1];

  for (let y = 0; y < Y; y++) {
    const hNow = leaderLen(y + 1, H);
    // leaders: the trunk, and a codominant stem once it has forked
    for (const s of stems) {
      if (s.order !== 0 || s.died >= 0) continue;
      const ext = (leaderLen(y + 1, H) - leaderLen(y, H)) * (s === trunk ? 1 : 0.97), from = s.len;   // both leaders of a fork grow alike
      const nodes = extend(s, ext, y);
      if (s === trunk && forkAt <= 1 && from < forkAt * H && s.len >= forkAt * H) {
        // the leader forks: two stems of near the same vigour, leaning apart (a V, codominant)
        const half = 0.19, t = s.dir, side = norm([Math.cos(forkAz), 0, Math.sin(forkAz)]);
        const d1 = norm([t[0] + side[0] * half, t[1], t[2] + side[2] * half]), d2 = norm([t[0] - side[0] * half, t[1], t[2] - side[2] * half]);
        s.dir = d1;
        mk(0, s.pts.length - 1, y, 0, s.pts[s.pts.length - 1], d2, (H - s.len) * 0.97, 0, 0.03, 0.02);
      }
      // buds on this year's shoot become limbs (none on the clear stem below the crown, or when the tree is full)
      let h = height(s.pts[nodes[0] ?? s.pts.length - 1]);
      for (const ni of nodes) {
        h = height(s.pts[ni]);
        const n = count(1.3 * NODE, 1);
        for (let c = n; c > 0 && budget < cap; c--) {
          if (h < (1 - crown) * H && R() < 0.5) continue;   // low buds: about half of them come to anything
          az += 2.4 + rnd(-0.4, 0.4);
          const frac = h / H, elev = rnd(0.25, 0.75) + frac * 0.4;
          const dir = [Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev)];
          const first = !firstDone && h >= (1 - crown) * H;
          if (first) firstDone = true;
          const lmax = (first ? 5.6 : rnd(2.6, 4.8)) * (1 - 0.45 * frac) * blen;
          mk(stems.indexOf(s), ni, y, 1, s.pts[ni], spread(dir, s.dir), lmax, 5, 0.075, 0.09);
        }
      }
    }
    // limbs and twigs grow towards their length; limbs carry twigs
    for (let i = 0; i < stems.length; i++) {
      const s = stems[i];
      if (s.order === 0 || s.died >= 0 || s.born === y) continue;
      const a = y - s.born, ext = s.lmax * (Math.exp(-(a - 1) / s.tau) - Math.exp(-a / s.tau));
      const nodes = extend(s, ext, y);
      if (s.order !== 1) continue;
      for (const ni of nodes) {
        if (ni >= s.pts.length - 1) continue;
        for (let c2 = count(2.2 * NODE, 1); c2 > 0 && budget < cap; c2--) {
          const a2 = rnd(0, Math.PI * 2), tl = rnd(1.0, 2.2) * blen;
          const d2 = [s.dir[0] * 0.5 + Math.cos(a2), 0.3 + rnd(0, 0.6), s.dir[2] * 0.5 + Math.sin(a2)];
          mk(i, ni, y, 2, s.pts[ni], spread(d2, s.dir), tl, 2, 0.11, 0.14);
        }
      }
    }
    // shading: limbs below the crown die, old twigs die; both are shed and their knots stay in the wood
    for (let i = 0; i < stems.length; i++) {
      const s = stems[i];
      if (s.died >= 0 || s.order === 0) continue;
      if (s.order === 1 && height(s.pts[0]) < (1 - crown) * hNow) kill(i, y);
      else if (s.order === 2 && y - s.born >= twigLife) kill(i, y);
    }
    // rings: every node carries the foliage beyond it; a node is never thinner than last year
    pipe(stems, y, Y);
  }
  return { stems, Y };
}

/** This year's radius of every node from the foliage it carries (each living tip = 1), never less than last year's. */
function pipe(stems, y, Y) {
  // children after parents, so walk backwards: a stem's tip count is known before its parent needs it
  const tips = new Array(stems.length).fill(0);
  for (let i = stems.length - 1; i >= 0; i--) {
    const s = stems[i]; if (s.died >= 0) continue;
    if (!s.hist) s.hist = [];
    while (s.hist.length < s.pts.length) s.hist.push(new Float32Array(Y));
    // units beyond each node: own tip, plus each living child at or beyond it
    const add = new Float32Array(s.pts.length);
    for (const k of s.kids) if (stems[k].died < 0) add[Math.min(stems[k].at, s.pts.length - 1)] += tips[k];
    let u = s.order === 0 ? 4 : s.order === 1 ? 1.5 : 1;     // apical dominance: a leader's own shoot outweighs a side shoot
    for (let n = s.pts.length - 1; n >= 0; n--) {
      u += add[n];
      // the foliage carried sets the wood's share; the lever arm below it (distance to the tip) thickens it further down
      const r = Math.pow(u, 1 / PIPE) * (1 + TAPER * (s.len - arcOf(s, n)) / Math.max(1, s.len)), h = s.hist[n], prev = y > 0 ? h[y - 1] : 0;
      h[y] = Math.max(prev, r * (s.yr[n] === y ? 0.6 : 1));
    }
    tips[i] = u;
  }
  // a dead stem keeps its rings; carry them forward unchanged
  for (const s of stems) if (s.died >= 0 && s.hist) for (const h of s.hist) if (y > 0 && h[y] === 0) h[y] = h[y - 1];
}

export function generateTree(seed, newId, origin = [0, 0, 0], o = treeShape()) {
  const { stems, Y } = growStems(seed, origin, o);
  const SL = Math.max(0.1, o.sl);
  const trunk = stems[0], rRaw = trunk.hist[0][Y - 1];
  const k = (o.d / 2) / rRaw;                          // radii in metres: the trunk's base is the shape's diameter
  const rad = (s, n) => Math.max(s.order === 0 ? 0.03 : s.order === 1 ? 0.02 : 0.015, s.hist[n][Y - 1] * k);
  const rings = (s, n) => Y - s.yr[n];
  // arc length to every node
  for (const s of stems) { s.arc = [0]; for (let n = 1; n < s.pts.length; n++) { const a = s.pts[n - 1], b = s.pts[n]; s.arc.push(s.arc[n - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])); } }
  const at = (s, z) => {                               // point, radius and rings at arc z along stem s
    let n = 1; while (n < s.arc.length - 1 && s.arc[n] < z) n++;
    const z0 = s.arc[n - 1], z1 = s.arc[n], t = z1 > z0 ? Math.min(1, Math.max(0, (z - z0) / (z1 - z0))) : 0;
    const a = s.pts[n - 1], b = s.pts[n];
    return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], r: rad(s, n - 1) + (rad(s, n) - rad(s, n - 1)) * t,
      g: rings(s, n - 1) + (rings(s, n) - rings(s, n - 1)) * t };
  };
  const segs = [];
  const add = (parent, a, b, r0, r1, g0, g1, leaf = 0) => {
    const s = { id: newId(), parent, a, b, r0, r1, leaf, N: gridFor(r0, o.pitch), g: [Math.round(g0), Math.round(g1)] }; segs.push(s); return s;
  };
  /**
   * Where a branch leaving parent segment p's end in direction dir starts: on p's surface, not on its axis (D159).
   * The part of it that would be inside p is a knot in p's wood (p.k, its radius): grain running across, so p
   * splits there more easily (structure.ripCheck). A very tight fork is held to 1.5 radii out.
   */
  const fromSurface = (p, dir, rb) => {
    const n = norm(dir), pa = norm([p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]]);
    const c = n[0] * pa[0] + n[1] * pa[1] + n[2] * pa[2], sn = Math.sqrt(Math.max(0, 1 - c * c));
    const d = Math.min(1.5 * p.r1, p.r1 / Math.max(1e-3, sn));
    p.k = Math.max(p.k || 0, rb);
    return d;
  };

  // cut each living stem into segments, breaking at every living child's junction; children follow their parent
  const live = (i) => stems[i].died < 0 && stems[i].pts.length > 1;
  const place = (si, parentSeg, z0) => {
    const s = stems[si], L = s.arc[s.arc.length - 1];
    if (L - z0 < 0.12) return;
    // junctions (arc on this stem) of the children that live, and that start outside this stem's own start
    const kids = s.kids.filter((c) => live(c)).map((c) => ({ c, z: s.arc[Math.min(stems[c].at, s.arc.length - 1)] }))
      .filter((j) => j.z > z0 + 0.12 && j.z < L - 0.12).sort((a, b) => a.z - b.z);
    const breaks = [z0];
    for (const j of kids) { if (j.z - breaks[breaks.length - 1] < 0.35 * SL) j.z = breaks[breaks.length - 1]; else breaks.push(j.z); }
    breaks.push(L);
    const marks = [z0];
    for (let b = 1; b < breaks.length; b++) {
      const gap = breaks[b] - breaks[b - 1], n = Math.max(1, Math.round(gap / SL));
      for (let q = 1; q <= n; q++) marks.push(q === n ? breaks[b] : breaks[b - 1] + gap * q / n);
    }
    let par = parentSeg; const bySeg = new Map();
    let prev = at(s, z0);
    if (parentSeg && parentSeg.b) prev.p = parentSeg.__start || prev.p;
    for (let m = 1; m < marks.length; m++) {
      const nx = at(s, marks[m]), sl = marks[m] - marks[m - 1];
      const seg = add(par ? par.id : -1, prev.p, nx.p, prev.r, nx.r, prev.g, nx.g, nx.r < 0.04 ? 0.75 * sl : 0);   // twigs carry foliage along their length
      bySeg.set(marks[m], seg); par = seg; prev = nx;
    }
    segs[segs.length - 1].leaf += 1.5;
    // buried knots of shed branches: on the segment they are in, z along it
    for (const c of s.kids) {
      const ch = stems[c]; if (ch.died < 0 || !ch.hist) continue;
      const z = s.arc[Math.min(ch.at, s.arc.length - 1)];
      let m = 1; while (m < marks.length - 1 && marks[m] < z) m++;
      if (z < marks[0]) continue;
      const seg = bySeg.get(marks[m]); if (!seg) continue;
      const d = ch.pts.length > 1 ? norm(ch.pts[1].map((v, q) => v - ch.pts[0][q])) : ch.dir;
      (seg.kn || (seg.kn = [])).push([+(z - marks[m - 1]).toFixed(3), +d[0].toFixed(3), +d[1].toFixed(3), +d[2].toFixed(3), +(ch.hist[0][Y - 1] * k).toFixed(4), ch.born, ch.died]);
    }
    // then the children, each from its junction's segment end
    for (const j of kids) {
      const p = bySeg.get(j.z); if (!p) continue;
      const ch = stems[j.c];
      const d0 = ch.pts.length > 1 ? norm(ch.pts[Math.min(2, ch.pts.length - 1)].map((v, q) => v - ch.pts[0][q])) : ch.dir;
      const d = fromSurface(p, d0, rad(ch, 0));
      // the child's first point is on the parent's surface where its own stem leaves it
      placeChild(j.c, p, d, [p.b[0] + d0[0] * d, p.b[1] + d0[1] * d, p.b[2] + d0[2] * d]);
    }
  };
  const placeChild = (si, p, z0, start) => { const holder = { id: p.id, b: p.b, __start: start }; place(si, holder, z0); };
  place(0, null, 0);
  return segs;
}
