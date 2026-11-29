// The camera drone (D145): a spectator and scouting camera, flown from a remote. Client side, like the look
// angles in input.js: the pilot's machine flies it and sends where it is with each input ('dr'); the host only
// passes that on in aux so everyone sees it (sim/players.js), and keeps the pilot's body still, looking down at
// the remote. Nothing in the drone touches the world: it flies through roofs and branches.
//
// While it is up, the controls fly it instead of the body: {move} across (in the plane of its heading), {look}
// turns and tilts the camera, {jump} / {drop} held climb and descend, {throttle} held goes faster, {rig} goes to
// the top-down view and {punch} to the isometric one (both framing the job tree and its street), {interact} lands
// it (it flies home to the pilot's head and the view returns to the eyes). Moving the sticks in a preset view
// carries on in free flight from there.
//
// The presets are worked out here from the model (the standing tree, the street nearest to it, the houses and
// yard trees): the isometric view takes the side where the fewest buildings and trees stand in the way, and the
// view fades whatever still does (view/drone.js).

import * as THREE from '../vendor/three/three.module.js';
import { CFG } from './config.js';
import { groundY } from './model/terrain.js';
import { compose } from './model/builds.js';

const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3(), _d = new THREE.Vector3();
const HOME_OVER = 0.55;      // m over the top of the pilot's head where the drone sits when launched and lands
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class DronePilot {
  constructor(world) {
    this.world = world;
    this.on = false;
    this.view = 'free';                   // 'free' | 'top' | 'iso' | 'home' (flying back to land)
    this.p = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.fov = CFG.DRONE_FOV;
    this.target = null;                   // a preset view: {p, yaw, pitch, fov, samples, dist}
    this.last = null;                     // the counters when last looked at (presses are changes)
    this.body = { yaw: 0, pitch: 0 };     // where the pilot was looking at launch, kept for the body and given back on landing
    this.rise = 0;                        // m still to climb on its own after launch
  }

  /** Launch from over the pilot's head (head: world point of the top of the head). s: the InputState. */
  launch(s, head) {
    this.on = true; this.view = 'free'; this.target = null;
    this.body.yaw = s.yaw; this.body.pitch = s.pitch;
    this.p.copy(head).y += HOME_OVER; this.vel.set(0, 0, 0);
    this.yaw = s.yaw; this.pitch = s.pitch = -0.3; this.fov = CFG.DRONE_FOV;
    this.rise = CFG.DRONE_LAUNCH;
    this.last = { ...s.c };
  }

  /** Fly home and land. */
  land() { if (this.on) { this.view = 'home'; this.target = null; } }

  /**
   * One frame. s: the InputState (its look angles steer the camera while flying); head: the pilot's head now.
   * Returns true on the frame it lands.
   */
  update(dt, s, head, aspect) {
    if (!this.on) return false;
    const c = s.c, was = this.last || c, hit = (k) => c[k] !== was[k];
    this.last = { ...c };
    if (this.view !== 'home') {
      if (hit('interact')) this.land();
      else if (hit('rig')) this.preset('top', aspect);
      else if (hit('punch')) this.preset('iso', aspect);
    }
    const steer = Math.abs(s.mx) + Math.abs(s.my) > 0.05 || s.hu || s.hd;
    if (this.target && steer) { this.view = 'free'; this.target = null; }

    if (this.view === 'home') return this.home(dt, s, head);
    if (this.target) {
      // a preset: fly there, turning on the way; the look angles follow so free flight carries on from here
      const T = this.target, k = 1 - Math.exp(-dt * 3);
      this.flyTo(T.p, dt, CFG.DRONE_RETURN);
      this.yaw += wrap(T.yaw - this.yaw) * k; this.pitch += (T.pitch - this.pitch) * k; this.fov += (T.fov - this.fov) * k;
      s.yaw = this.yaw; s.pitch = Math.max(-1.5, this.pitch);
      return false;
    }
    // free flight
    this.yaw = s.yaw; this.pitch = s.pitch;
    this.fov += (CFG.DRONE_FOV - this.fov) * (1 - Math.exp(-dt * 3));
    const fast = s.rt > 0.3 ? CFG.DRONE_FAST : 1, sp = CFG.DRONE_SPEED * fast;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let vy = ((s.hu ? 1 : 0) - (s.hd ? 1 : 0)) * CFG.DRONE_CLIMB * fast;
    if (this.rise > 0) { if (vy || s.mx || s.my) this.rise = 0; else vy = Math.min(CFG.DRONE_CLIMB, this.rise * 3 + 0.3); }
    const want = _v.set((-sy * s.my + cy * s.mx) * sp, vy, (-cy * s.my - sy * s.mx) * sp);
    this.vel.lerp(want, 1 - Math.exp(-dt * CFG.DRONE_ACCEL));
    const y0 = this.p.y;
    this.p.addScaledVector(this.vel, dt);
    if (this.rise > 0) this.rise -= Math.max(0, this.p.y - y0);
    this.keepIn();
    return false;
  }

  /** Move toward point T at up to speed v (slowing in the last few metres). */
  flyTo(T, dt, v) {
    _d.subVectors(T, this.p);
    // far off it speeds up, so a trip home or to a preset takes a few seconds at most; it slows over the last few metres
    const L = _d.length(), vv = Math.max(v, L / 2.5), step = Math.min(L, Math.max(vv * dt * Math.min(1, L / 4), Math.min(L, 0.5 * dt)));
    if (L > 1e-6) this.p.addScaledVector(_d, step / L);
    this.vel.set(0, 0, 0);
    return L - step;
  }

  home(dt, s, head) {
    _u.copy(head).y += HOME_OVER;
    const left = this.flyTo(_u, dt, CFG.DRONE_RETURN);
    const k = 1 - Math.exp(-dt * 3);
    this.pitch += (-0.3 - this.pitch) * k; this.fov += (CFG.DRONE_FOV - this.fov) * k;
    s.yaw = this.yaw; s.pitch = Math.max(-1.5, this.pitch);
    if (left > 0.05) return false;
    // down: the eyes again, looking where they were
    this.on = false; this.view = 'free'; this.target = null;
    s.yaw = this.body.yaw; s.pitch = this.body.pitch;
    return true;
  }

  /** Over the ground, under the ceiling, inside the map. */
  keepIn() {
    const t = this.world.terrain, P = this.p;
    if (t && t.half) { const H = t.half - 1; P.x = Math.max(-H, Math.min(H, P.x)); P.z = Math.max(-H, Math.min(H, P.z)); }
    const g = groundY(t, P.x, P.z);
    if (P.y < g + 0.3) { P.y = g + 0.3; if (this.vel.y < 0) this.vel.y = 0; }
    const top = groundY(t, 0, 0) + CFG.DRONE_CEIL;
    if (P.y > top) { P.y = top; if (this.vel.y > 0) this.vel.y = 0; }
  }

  /** What to send to the host in place of the InputState while flying: the body still, the drone's pose added. */
  outgoing(s) {
    if (!this.on) return s;
    return { ...s, mx: 0, my: 0, rt: 0, lt: 0, hi: 0, hd: 0, hu: 0, sy: 0, sp: 0, yaw: this.body.yaw, pitch: this.body.pitch, dr: [this.p.x, this.p.y, this.p.z, this.yaw, this.pitch] };
  }

  /** Jump to the top-down ('top') or isometric ('iso') view of the job tree and its street. */
  preset(kind, aspect) {
    const T = framing(this.world, kind, aspect || 16 / 9);
    if (!T) return;
    this.view = kind; this.target = T; this.rise = 0;
  }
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
export function blockers(world) {
  const out = [];
  for (const b of world.builds || []) {
    if (b.kind === 'fence') continue;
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
    const r = s.k === 1 ? 0.3 : Math.max(1, s.h * 0.25);     // a utility pole is thin; a crown about a quarter its height across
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
    const fov = CFG.DRONE_FOV_TOP, yaw = streetZ >= 0 ? 0 : Math.PI;   // the street at the bottom of the screen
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
  const E = CFG.DRONE_ISO_ELEV, fov = CFG.DRONE_FOV_ISO, tv = Math.tan(fov / 2), th = tv * aspect;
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
