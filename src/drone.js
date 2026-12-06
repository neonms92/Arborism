// The camera drone (D145, D146): a spectator and scouting camera, flown from a remote. Client side, like the look
// angles in input.js: the pilot's machine flies it and sends where it is with each input ('dr'); the host passes
// that on in aux so everyone sees it, keeps the pilot's body still while it flies, and watches what it touches
// (sim/drones.js): it breaks on anything solid or a power line, and on the ground when it comes down too fast.
//
// {drone} with none out asks the host for one: it puts the drone's case down in front of the pilot (or on the
// ground below them when they are off it) and says where the drone starts ('drone' event, world.drones); this
// machine takes it from there. With one out, {drone} parks it (it hovers where it is, the eyes and the body are the
// pilot's again) and flies it again. Flying into its own case puts it away.
//
// While it flies, the controls fly it instead of the body: {move} across (in the plane of its heading), {look}
// turns and tilts the camera, {jump} / {drop} held climb and descend, {throttle} held goes faster, {rig} sends it
// to the top-down view and {punch} to the isometric one (both framing the job tree and its street), {interact}
// sends it back to its case (the eyes are the pilot's again at once; it flies home on its own). Those trips are one-off: it flies there (up first, then across), and from there on it
// is in free flight like any other; the sticks take over at once. The field of view never changes.
//
// The presets are worked out here from the model (the standing tree, the street nearest to it, the houses and
// yard trees): the isometric view takes the side where the fewest buildings and trees stand in the way, and the
// view fades whatever still does (view/drone.js) until the drone is steered away.

import * as THREE from '../vendor/three/three.module.js';
import { CFG } from './config.js';
import { groundY } from './model/terrain.js';
import { compose } from './model/builds.js';

const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3(), _d = new THREE.Vector3();
const FOOT = 0.08;           // m from the drone's middle down to its feet: how low it sits on the ground
const TOUCH_HOLD = 0.3;      // s a touch of the ground is reported for (inputs go out 30 times a second)
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class DronePilot {
  constructor(world) {
    this.world = world;
    this.on = false;                      // a drone of ours is out (flying or parked)
    this.fly = false;                     // ... and we look through it
    this.n = null;                        // which launch it is (the 'drone' event's n)
    this.view = 'free';                   // 'free' | 'top' | 'iso' | 'case': where a trip is taking it
    this.p = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.fov = CFG.DRONE_FOV;
    this.trip = null;                     // a trip on its own: {pts: [Vector3...], yaw, pitch, slow} (pitch null: keep it)
    this.shot = null;                     // the last preset view sent to, for the fading: {p, samples, list} (until steered)
    this.last = null;                     // the counters when last looked at (presses are changes)
    this.body = { yaw: 0, pitch: 0 };     // where the pilot looks with their own eyes, kept while flying
    this.rise = 0;                        // m still to climb on its own after taking off from the case
    this.touchV = 0; this.touchT = 0;     // how fast it was going when it last touched the ground, for TOUCH_HOLD
    this.extra = null;                    // () => {boxes: [Box3], caps: [[a, b, r]]}: what else is about, as drawn (main.js: vehicles, bins, power lines)
  }

  /** A drone of ours came out of its case (d: world.drones entry). s: the InputState. */
  launch(s, d) {
    this.on = true; this.n = d.n; this.view = 'free'; this.trip = null; this.shot = null;
    this.p.fromArray(d.a); this.vel.set(0, 0, 0); this.touchV = this.touchT = 0;
    this.body.yaw = s.yaw; this.body.pitch = s.pitch;
    this.fly = true;
    this.yaw = s.yaw; this.pitch = s.pitch = -0.3; this.fov = CFG.DRONE_FOV;
    this.rise = d.g ? CFG.DRONE_LAUNCH : 0;
    this.last = { ...s.c };
  }

  /** It is gone (back in its case, or broken): the eyes again. */
  gone(s) {
    if (this.fly) { s.yaw = this.body.yaw; s.pitch = this.body.pitch; }
    this.on = this.fly = false; this.n = null; this.trip = null; this.shot = null; this.view = 'free';
  }

  /** {drone} with one out: park it where it is (it hovers; the eyes and body are the pilot's), or fly it again. */
  toggle(s) {
    if (!this.on) return;
    if (this.fly) {
      this.fly = false; this.trip = null; this.view = 'free'; this.vel.set(0, 0, 0); this.rise = 0;
      s.yaw = this.body.yaw; s.pitch = this.body.pitch;
    } else {
      this.fly = true;
      this.body.yaw = s.yaw; this.body.pitch = s.pitch;
      s.yaw = this.yaw; s.pitch = this.pitch;
      this.last = { ...s.c };
    }
  }

  /** One frame. s: the InputState (flying, its look angles steer the camera). Parked, it only moves on a trip back to its case. */
  update(dt, s, aspect) {
    if (!this.fly) {
      if (this.trip) { this.tripStep(dt, null); if (!this.trip) this.vel.set(0, 0, 0); this.keepIn(dt); } else this.touched(dt, 0);
      return;
    }
    const c = s.c, was = this.last || c, hit = (k) => c[k] !== was[k];
    this.last = { ...c };
    if (hit('interact')) { this.toCase(s); if (!this.fly) { this.keepIn(dt); return; } }
    else if (hit('rig')) this.preset('top', aspect);
    else if (hit('punch')) this.preset('iso', aspect);
    const steer = Math.abs(s.mx) + Math.abs(s.my) > 0.05 || s.hu || s.hd;
    if (steer) { if (this.trip) { this.trip = null; this.view = 'free'; } this.shot = null; }

    if (this.trip) this.tripStep(dt, s);
    else {
      this.yaw = s.yaw; this.pitch = s.pitch;
      const fast = s.rt > 0.3 ? CFG.DRONE_FAST : 1, sp = CFG.DRONE_SPEED * fast;
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      let vy = ((s.hu ? 1 : 0) - (s.hd ? 1 : 0)) * CFG.DRONE_CLIMB * fast;
      if (this.rise > 0) { if (vy || s.mx || s.my) this.rise = 0; else vy = Math.min(CFG.DRONE_CLIMB, this.rise * 3 + 0.3); }
      // forward and back go where the camera looks, up or down with its pitch (D155); strafing stays level
      const cp = Math.cos(this.pitch), spch = Math.sin(this.pitch);
      const want = _v.set((-sy * cp * s.my + cy * s.mx) * sp, vy + spch * s.my * sp, (-cy * cp * s.my - sy * s.mx) * sp);
      this.vel.lerp(want, 1 - Math.exp(-dt * CFG.DRONE_ACCEL));
      const y0 = this.p.y;
      this.p.addScaledVector(this.vel, dt);
      if (this.rise > 0) this.rise -= Math.max(0, this.p.y - y0);
    }
    this.keepIn(dt);
  }

  /**
   * On its way: through the trip's points in turn, turning toward the view on the way. s: the InputState while we look
   * through it (its look angles follow, so the sticks carry on from wherever it is), or null on its way home unwatched.
   */
  tripStep(dt, s) {
    const p0 = _u.copy(this.p);
    const T = this.trip, k = 1 - Math.exp(-dt * 3), to = T.pts[0];
    const last = T.pts.length === 1, gentle = last && T.slow && to.distanceTo(this.p) < 3;   // (into its case: slowly, all the way in)
    const left = this.flyTo(to, dt, gentle ? T.slow : CFG.DRONE_RETURN, !last || gentle);
    if (left < 0.02) T.pts.shift();
    // on its own it keeps a metre over the ground it crosses (rising ground ahead), but for the last few metres down into its case
    const floor = groundY(this.world.terrain, this.p.x, this.p.z) + 1;
    if (this.p.y < floor && !(T.slow && T.pts.length <= 1)) { this.p.y = floor; for (const q of T.pts) if (q.y < floor && !(T.slow && q === T.pts[T.pts.length - 1])) q.y = floor; }
    this.yaw += wrap(T.yaw - this.yaw) * k; if (T.pitch !== null) this.pitch += (T.pitch - this.pitch) * k;
    if (s) { s.yaw = this.yaw; s.pitch = Math.max(-1.5, this.pitch); }
    if (!T.pts.length) { this.trip = null; this.view = 'free'; }     // there: free flight from here
    this.vel.subVectors(this.p, p0).divideScalar(Math.max(dt, 1e-3));
  }

  /** Move toward point T at up to speed v (slowing in the last few metres, unless it is a point on the way). */
  flyTo(T, dt, v, through = false) {
    _d.subVectors(T, this.p);
    // far off it speeds up, so a trip takes a few seconds at most
    const L = _d.length(), vv = Math.min(Math.max(v, L / 2.5), Math.max(v, 60));
    const step = Math.min(L, vv * dt * (through ? 1 : Math.max(0.15, Math.min(1, L / 4))));
    if (L > 1e-6) this.p.addScaledVector(_d, step / L);
    return L - step;
  }

  /** Over the ground (it may sit on it), under the ceiling, inside the map. A touch of the ground is reported with its speed. */
  keepIn(dt) {
    const t = this.world.terrain, P = this.p;
    if (t && t.half) { const H = t.half - 1; P.x = Math.max(-H, Math.min(H, P.x)); P.z = Math.max(-H, Math.min(H, P.z)); }
    const g = groundY(t, P.x, P.z) + FOOT;
    let touch = 0;
    if (P.y <= g + 0.01) { touch = Math.max(0.001, this.vel.length()); }
    if (P.y < g) { P.y = g; if (this.vel.y < 0) this.vel.y = 0; }
    const top = groundY(t, 0, 0) + CFG.DRONE_CEIL;
    if (P.y > top) { P.y = top; if (this.vel.y > 0) this.vel.y = 0; }
    this.touched(dt, touch);
  }
  touched(dt, v) {
    if (v > 0 && v >= this.touchV) { this.touchV = v; this.touchT = TOUCH_HOLD; }
    else if ((this.touchT -= dt) <= 0) { this.touchV = 0; this.touchT = 0; }
  }

  /** What to send to the host in place of the InputState: flying, the body still and the drone's pose added; parked, the body's own and the pose. */
  outgoing(s) {
    if (!this.on) return s;
    // its velocity too, so its pieces carry on the way it was going if it breaks (D173)
    const dr = [this.p.x, this.p.y, this.p.z, this.yaw, this.pitch, this.touchV, this.fly ? 0 : 1, this.vel.x, this.vel.y, this.vel.z];
    if (!this.fly) return { ...s, dr };
    return { ...s, mx: 0, my: 0, rt: 0, lt: 0, hi: 0, hd: 0, hu: 0, sy: 0, sp: 0, yaw: this.body.yaw, pitch: this.body.pitch, dr };
  }

  /** Send it to the top-down ('top') or isometric ('iso') view of the job tree and its street, once. */
  preset(kind, aspect) {
    const T = framing(this.world, kind, aspect || 16 / 9);
    if (!T) return;
    this.view = kind; this.rise = 0; this.shot = T;
    this.trip = { pts: this.route(T.p, T.p.y), yaw: T.yaw, pitch: T.pitch };
  }

  /**
   * Send it back to its case, and down into it slowly. s given (we look through it): the eyes are the pilot's again at
   * once and it flies home on its own, as parked (it still breaks on what it touches on the way).
   */
  toCase(s = null) {
    const d = this.world.drones && [...this.world.drones.values()].find((x) => x.n === this.n);
    if (!d) return;
    const top = d.c[1] + 0.18, to = new THREE.Vector3(d.c[0], top + 0.1, d.c[2]);
    this.view = 'case'; this.rise = 0; this.shot = null;
    this.trip = { pts: this.route(to, top + 3, true), yaw: this.yaw, pitch: -1.2, slow: Math.min(1, CFG.DRONE_SAFE_V * 0.8) };
    if (s && this.fly) { this.fly = false; s.yaw = this.body.yaw; s.pitch = this.body.pitch; }
  }

  /**
   * A way to point `to` round what the model shows standing in the way (wood that stands, houses, sheds, fences,
   * cars, yard trees and poles not yet woken): up from where it is (or first out sideways, from under a crown), across
   * at height `high` or higher, and down to it (or down beside it and in sideways, when it is under a crown). Only a
   * guide: nothing stops the drone, and what the model does not show here (a log in the air, a power line, a player)
   * it can still fly into. dock: the last leg ends inside the case, so its last metre is not checked.
   */
  route(to, high, dock = false) {
    const P = this.p.clone(), O = obstacles(this.world, this.extra ? this.extra() : null), t = this.world.terrain;
    const ceil = groundY(t, 0, 0) + CFG.DRONE_CEIL;
    const up = (q, h) => new THREE.Vector3(q.x, h, q.z);
    const tb = treeBox(this.world), cx = tb ? (tb.min.x + tb.max.x) / 2 : 0, cz = tb ? (tb.min.z + tb.max.z) / 2 : 0;
    const R = tb ? Math.max(tb.max.x - tb.min.x, tb.max.z - tb.min.z) / 2 + 2 : 4;
    // the ways out of where it is (or into where it goes): straight up (down), or sideways first, out past the crown
    const ways = (q, h, last) => {
      const out = [null], a0 = Math.atan2(q.x - cx, q.z - cz);
      for (const d of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, Math.PI]) {
        const a = a0 + d, s = new THREE.Vector3(cx + Math.sin(a) * R, q.y, cz + Math.cos(a) * R);
        s.y = Math.max(q.y, groundY(t, s.x, s.z) + 1);
        out.push(s);
      }
      for (const s of out) {
        const v = s || q;
        if ((!s || clearPath(O, s, q, last)) && clearPath(O, up(v, h), v, last && !s)) return { s };
      }
      return null;
    };
    const plan = (H) => {
      const a = ways(P, H, true), b = ways(to, H, dock);       // (the first metre from where it is now is not checked: it may be close to something)
      const A = up(a && a.s ? a.s : P, H), B = up(b && b.s ? b.s : to, H), pts = [];
      if (a && a.s) pts.push(a.s);
      pts.push(A, B);
      if (b && b.s) pts.push(b.s.clone());
      pts.push(to.clone());
      return { pts, ok: !!(a && b && clearPath(O, A, B)) };
    };
    const H0 = Math.min(ceil, Math.max(P.y, high, to.y)), first = plan(H0);
    if (first.ok) return first.pts;
    for (let H = H0 + 6; H < ceil; H += 6) { const x = plan(H); if (x.ok) return x.pts; }
    return first.pts;                                          // no clear way found: the plain one
  }
}

// ---- finding a way round things ----

const MARGIN = 0.4;          // m kept clear of what a route goes round, besides the drone's own size
/** What a route goes round: standing wood as capsules [a, b, r], boxes round buildings, fences and dormant trees, and `more` ({boxes, caps}). */
function obstacles(world, more) {
  const caps = [], boxes = [];
  for (const s of world.segs.values()) {
    const pc = world.pieces.get(s.piece);
    if (!pc || !pc.fixed) continue;                         // (loose wood lies on the ground, under where a route goes)
    caps.push([s.a, s.b, Math.max(s.r0, s.r1) + MARGIN + CFG.DRONE_R]);
  }
  for (const [box] of blockers(world, true)) boxes.push(box.clone().expandByScalar(MARGIN + CFG.DRONE_R));
  if (more) {
    for (const box of more.boxes || []) boxes.push(box.clone().expandByScalar(MARGIN + CFG.DRONE_R));
    for (const [a, b, r] of more.caps || []) caps.push([a, b, r + MARGIN + CFG.DRONE_R]);
  }
  return { caps, boxes };
}
const _rb = new THREE.Vector3(), _rd = new THREE.Vector3(), _rh = new THREE.Vector3(), _rr = new THREE.Ray();
/** Is the straight line from a to b clear? openEnd: b may be in something (the case): its last metre is not checked. a and b may be swapped for that. */
function clearPath(O, b, a, openEnd = false) {
  _rd.subVectors(b, a); const L = _rd.length(); if (L < 1e-6) return true;
  const e = openEnd ? Math.max(0, L - 1) : L;
  // checked from a's end: with openEnd, a is the end that may be inside something
  const from = openEnd ? _rb.copy(a).addScaledVector(_rd, (L - e) / L) : _rb.copy(a);
  for (const [p, q, r] of O.caps) if (segDist(from, b, p, q) < r) return false;
  _rr.set(b, _rd.clone().negate().divideScalar(L));
  for (const box of O.boxes) {
    if (box.containsPoint(b)) return false;
    if (_rr.intersectBox(box, _rh) && _rh.distanceTo(b) <= e) return false;
  }
  return true;
}
/** Closest distance between segment a-b (Vector3) and segment p-q ([x, y, z] arrays). */
function segDist(a, b, p, q) {
  const d1x = b.x - a.x, d1y = b.y - a.y, d1z = b.z - a.z, d2x = q[0] - p[0], d2y = q[1] - p[1], d2z = q[2] - p[2];
  const rx = a.x - p[0], ry = a.y - p[1], rz = a.z - p[2];
  const A = d1x * d1x + d1y * d1y + d1z * d1z, E = d2x * d2x + d2y * d2y + d2z * d2z, F = d2x * rx + d2y * ry + d2z * rz;
  const C = d1x * rx + d1y * ry + d1z * rz, B = d1x * d2x + d1y * d2y + d1z * d2z;
  const cl = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  let s, t;
  if (A < 1e-12 && E < 1e-12) { s = 0; t = 0; }
  else if (A < 1e-12) { s = 0; t = cl(F / E); }
  else if (E < 1e-12) { t = 0; s = cl(-C / A); }
  else {
    const den = A * E - B * B;
    s = den > 1e-12 ? cl((B * F - C * E) / den) : 0;
    t = (B * s + F) / E;
    if (t < 0) { t = 0; s = cl(-C / A); } else if (t > 1) { t = 1; s = cl((B - C) / A); }
  }
  return Math.hypot(rx + d1x * s - d2x * t, ry + d1y * s - d2y * t, rz + d1z * s - d2z * t);
}

// ---- framing ----

/** The job tree as it stands (its standing pieces: rooted at the origin), as a box; null when nothing stands. */
function treeBox(world) {
  const b = new THREE.Box3();
  for (const s of world.segs.values()) {
    const pc = world.pieces.get(s.piece);
    if (!pc || !pc.fixed || s.yd) continue;                 // (yd: a yard tree's wood)
    b.expandByPoint(_v.fromArray(s.a)); b.expandByPoint(_v.fromArray(s.b));
  }
  return b.isEmpty() ? null : b;
}

/** The street nearest the job tree: {z0, z1}, or null on ground with none. */
function nearStreet(world) {
  const st = world.terrain && world.terrain.streets;
  if (!st || !st.length) return null;
  let best = null, bd = Infinity;
  for (const q of st) { const d = Math.abs((q.z0 + q.z1) / 2); if (d < bd) { bd = d; best = q; } }
  return best;
}

/** What could stand in the way of a view: [box, build id or -1 for a yard tree]. Fences are low and thin: left out. */
export function blockers(world, fences = false) {
  const out = [];
  for (const b of world.builds || []) {
    if (b.kind === 'fence' && !fences) continue;
    const box = new THREE.Box3();
    for (const m of b.mods) {
      if (m.ids) continue;                                   // broken: in pieces, low on the ground
      const st = m.body === b.id ? { p: b.p, q: b.q } : (b.bodies && b.bodies[m.body]);
      if (!st) continue;
      for (const pt of m.parts || []) {
        const l = compose(m.p, m.q, pt.c, pt.q), w = compose(st.p, st.q, l.p, l.q), r = Math.hypot(...pt.h);
        box.expandByPoint(_v.set(w.p[0] - r, w.p[1] - r, w.p[2] - r)); box.expandByPoint(_v.set(w.p[0] + r, w.p[1] + r, w.p[2] + r));
      }
    }
    if (!box.isEmpty()) out.push([box, b.id]);
  }
  const st = world.stands;
  if (st) st.list.forEach((s) => {
    if (s.piece || !(s.h > 0)) return;                       // come to life: its wood is drawn as pieces
    const r = s.k === 1 ? 0.3 : s.k === 2 ? 0.4 : Math.max(1, s.h * 0.25);     // a utility pole (or a mailbox) is thin; a crown about a quarter its height across
    out.push([new THREE.Box3(new THREE.Vector3(s.x - r, s.y, s.z - r), new THREE.Vector3(s.x + r, s.y + s.h, s.z + r)), -1]);
  });
  return out;
}

const _ray = new THREE.Ray(), _hit = new THREE.Vector3();
/** The blockers that the sight lines from cam to the samples pass through (closer than the sample). */
export function inTheWay(cam, samples, list) {
  const hits = new Set();
  for (const sp of samples) {
    _d.subVectors(sp, cam); const L = _d.length(); _ray.set(cam, _d.divideScalar(L));
    list.forEach((e, i) => {
      if (e[0].containsPoint(sp)) return;                    // the sample is in it (a crown over a roof): not in the way
      if (_ray.intersectBox(e[0], _hit) && _hit.distanceTo(cam) < L - 0.5) hits.add(i);
    });
  }
  return hits;
}

/**
 * The top-down or isometric view: {p, yaw, pitch, fov, samples, look} framing the standing tree and its street
 * (the street's width along x as wide as the tree, at least 24 m), or null when there is neither.
 */
export function framing(world, kind, aspect) {
  const t = world.terrain, tree = treeBox(world) || new THREE.Box3(new THREE.Vector3(-4, 0, -4), new THREE.Vector3(4, 8, 4));
  const box = tree.clone();
  const half = Math.max(12, (tree.max.x - tree.min.x) / 2 + 4), st = nearStreet(world);
  if (st) { box.expandByPoint(_v.set(-half, groundY(t, -half, st.z0), st.z0)); box.expandByPoint(_v.set(half, groundY(t, half, st.z1), st.z1)); }
  else { box.expandByPoint(_v.set(-half, 0, tree.min.z - 4)); box.expandByPoint(_v.set(half, 0, tree.max.z + 4)); }
  box.min.y = Math.min(box.min.y, groundY(t, 0, 0));
  const C = box.getCenter(new THREE.Vector3()), M = CFG.DRONE_MARGIN;
  const streetZ = st ? (st.z0 + st.z1) / 2 : 1;
  // sight lines checked: up the trunk and through the crown, and along the street
  const top = tree.max.y, samples = [
    new THREE.Vector3(0, groundY(t, 0, 0) + 1, 0), new THREE.Vector3(0, top * 0.5, 0), new THREE.Vector3(0, top * 0.85, 0),
    new THREE.Vector3(tree.min.x * 0.7, top * 0.7, 0), new THREE.Vector3(tree.max.x * 0.7, top * 0.7, 0),
  ];
  if (st) for (const x of [-half * 0.6, 0, half * 0.6]) samples.push(new THREE.Vector3(x, groundY(t, x, streetZ) + 0.5, streetZ));
  const list = blockers(world);
  if (kind === 'top') {
    const fov = CFG.DRONE_FOV, yaw = streetZ >= 0 ? 0 : Math.PI;   // the street at the bottom of the screen
    // high enough that the tree's corners (its crown is nearer the camera) and the street's at the ground all fit
    const tv = Math.tan(fov / 2), pts = [];
    for (const x of [tree.min.x, tree.max.x]) for (const z of [tree.min.z, tree.max.z]) pts.push([x, tree.max.y, z]);
    for (const x of [box.min.x, box.max.x]) for (const z of [box.min.z, box.max.z]) pts.push([x, box.min.y, z]);
    let y = box.max.y + 6;
    for (const q of pts) y = Math.max(y, q[1] + Math.max(Math.abs(q[2] - C.z) * M / tv, Math.abs(q[0] - C.x) * M / (tv * aspect)));
    const p = new THREE.Vector3(C.x, y, C.z);
    return { p, yaw, pitch: -Math.PI / 2, fov, samples, list, ghost: inTheWay(p, samples, list) };
  }
  // isometric: from a diagonal, looking down DRONE_ISO_ELEV; the side with the fewest things in the way, the street side first
  const E = CFG.DRONE_ISO_ELEV, fov = CFG.DRONE_FOV, tv = Math.tan(fov / 2), th = tv * aspect;
  const corners = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
  let best = null;
  for (let k = 0; k < 4; k++) {
    const yaw = Math.PI / 4 + (k % 4) * Math.PI / 2;      // the four diagonals (true isometric)
    // the camera looks along f = (-sin yaw cos p, sin p, -cos yaw cos p) with p = -E
    _f.set(-Math.sin(yaw) * Math.cos(E), -Math.sin(E), -Math.cos(yaw) * Math.cos(E));
    _r.set(Math.cos(yaw), 0, -Math.sin(yaw)); _u.crossVectors(_r, _f);
    let d = 0;
    for (const q of corners) {
      _v.subVectors(q, C);
      const x = Math.abs(_v.dot(_r)) * M, y = Math.abs(_v.dot(_u)) * M, z = _v.dot(_f);   // z: depth past the centre
      d = Math.max(d, x / th + z, y / tv + z);
    }
    const p = C.clone().addScaledVector(_f, -d);
    const ghost = inTheWay(p, samples, list);
    let score = 0; for (const i of ghost) score += list[i][1] < 0 ? 0.5 : 1;   // a yard tree is see-through-ish; a house is not
    if (st && Math.sign(p.z - C.z) !== Math.sign(streetZ || 1)) score += 0.75;   // from the street side, the street in front
    if (!best || score < best.score - 1e-6) best = { p, yaw, pitch: -E, fov, samples, list, ghost, score };
  }
  return best;
}
