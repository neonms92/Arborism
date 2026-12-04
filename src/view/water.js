// Tether ropes, water bags, the spigot and its garden hose as drawn (model/water.js, sim/water.js, D187). No game rules:
// everything comes from world.water, the wood's pose and the players' bodies, and aux.wa says where water runs.
//
//   - a tether: a rope in the pilot's shirt colour, cinched round the branch at its knot and hanging straight down
//     to its tie point (model/water.js hangLayout, the same sums the host does);
//   - a bag: a latex balloon in one of BAG_COLORS, as big as the water in it (limp when empty), a ball that stretches
//     into a teardrop as it fills past BAG_TEAR_W0 (model/water.js bagShape, D190), hanging on its neck under the tie
//     point, sitting on the ground, or held in the left hand (yours low in the view);
//   - the spigot: a copper standpipe with a brass tap and a red handle, its green hose coiled on it until someone
//     takes the end. A hose out runs from the tap along the ground the way whoever has it walked (each machine keeps
//     the trail itself; walking back over it pulls it in) to their hand, or to the pile it was put down in;
//   - the hose's end in a bag's neck (D190), a brass nozzle there, the hose hanging from it to the ground;
//   - water: a thin stream out of the neck of a bag letting water out; a burst bag's splash (the 'bag' event's pop):
//     the water keeping the balloon's shape for a blink and then falling, drops flying out, scraps of latex, and a wet
//     patch on the ground that dries in BAG_PUDDLE_T.

import * as THREE from 'three';
import { CFG } from '../config.js';
import { groundY } from '../model/terrain.js';
import { hangLayout, bagsOn, bagRadius, bagShape, BAG_COLORS } from '../model/water.js';

const HOSE = 0x2f8a3c, COPPER = 0xa8623a, BRASS = 0xc9a23a, HANDLE = 0xc0392b, WATER = 0x8ccfff;
const HOSE_R = 0.012, STEP = 1.2, BACK = 0.8;    // m: hose thickness; a trail point every STEP; walking within BACK of one pulls it in
const TAP_H = 0.62;                               // m: the tap over the spigot's foot
const Y = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();

/** A balloon from a unit outline (bagShape(w).pts, neck first: [[x, y], ...]), its neck on top (to about +0.3 over
 *  the top of the outline). */
function balloonGeometry(prof) {
  const pts = [], top = prof[0][1];
  for (let i = prof.length - 1; i >= 0; i--) pts.push(new THREE.Vector2(Math.max(0.0001, prof[i][0]), prof[i][1]));
  pts.pop();                                       // (the outline's own tip: the neck takes over there)
  pts.push(new THREE.Vector2(0.09, top + 0.12), new THREE.Vector2(0.07, top + 0.22), new THREE.Vector2(0.12, top + 0.27), new THREE.Vector2(0.0001, top + 0.3));
  return new THREE.LatheGeometry(pts, 16);
}
const NOZZLE_UP = 0.2;                             // of the scale over the outline's top: where the hose's end sits in the neck

export class WaterView {
  constructor(scene, view, world) {
    this.scene = scene; this.view = view; this.world = world;
    this.group = new THREE.Group(); scene.add(this.group);
    this.geos = new Map();        // shape step -> balloon geometry
    this.balloonGeo = this.geoFor(bagShape(0));
    this.bagMats = BAG_COLORS.map((c) => new THREE.MeshPhongMaterial({ color: c, shininess: 70, specular: 0x444444, transparent: true, opacity: 0.92 }));
    this.hoseMat = new THREE.MeshLambertMaterial({ color: HOSE });
    this.waterMat = new THREE.MeshLambertMaterial({ color: WATER, transparent: true, opacity: 0.55, depthWrite: false });
    this.bags = new Map();        // bag id -> mesh
    this.ropes = new Map();       // tether id -> {line, loop, mat, by}
    this.spigot = null; this.spigotKey = '';
    this.hose = new THREE.Mesh(new THREE.BufferGeometry(), this.hoseMat); this.hose.frustumCulled = false; this.group.add(this.hose);
    this.coil = this.coilMesh(); this.group.add(this.coil);
    this.trail = []; this.trailEnd = null; this.hoseKey = '';
    this.streams = [];            // thin cylinders of running water, reused
    this.fp = null;               // your own bag or hose end, low in the view
    this.inNeck = this.nozzleMesh(); this.inNeck.visible = false; this.group.add(this.inNeck);
    this.splashes = [];           // bursts going on (D190)
    this.dropGeo = new THREE.IcosahedronGeometry(1, 0);
    this.scrapGeo = new THREE.PlaneGeometry(1, 0.7);
    this.wetMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  geoFor(sh) { let g = this.geos.get(sh.q); if (!g) { g = balloonGeometry(sh.pts); this.geos.set(sh.q, g); } return g; }
  nozzleMesh() {
    const g = new THREE.Group();
    const n = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.08, 8), new THREE.MeshLambertMaterial({ color: BRASS })); g.add(n);
    const h = new THREE.Mesh(new THREE.CylinderGeometry(HOSE_R, HOSE_R, 0.1, 6), this.hoseMat); h.position.y = 0.09; g.add(h);
    return g;
  }

  /** A bag burst ('bag' event with pop: {c: its middle, w: litres, col: colour index}). */
  onEvent(ev) {
    if (ev.t === 'bag' && ev.pop) this.splash(ev.pop);
    if (ev.t === 'reset' || ev.t === 'load') { for (const s of this.splashes) this.dropSplash(s); this.splashes = []; }
  }
  splash(pop) {
    const T = this.world.terrain, sh = bagShape(pop.w), c = new THREE.Vector3().fromArray(pop.c), g = groundY(T, c.x, c.z);
    const s = { t: 0, c, g, sh, parts: new THREE.Group() };
    this.group.add(s.parts);
    // the water, the balloon's shape for a blink, then falling and spreading
    s.blob = new THREE.Mesh(this.geoFor(sh), new THREE.MeshPhongMaterial({ color: WATER, transparent: true, opacity: 0.6, shininess: 90, depthWrite: false }));
    s.blob.position.copy(c); s.blob.scale.setScalar(sh.k); s.blob.userData.vy = 0; s.parts.add(s.blob);
    // drops thrown out from all over its skin
    const n = Math.min(260, 30 + Math.round(pop.w * 0.25)), dm = new THREE.MeshLambertMaterial({ color: WATER, transparent: true, opacity: 0.75, depthWrite: false });
    s.drops = new THREE.InstancedMesh(this.dropGeo, dm, n); s.drops.frustumCulled = false; s.parts.add(s.drops);
    s.dp = []; const sz = 0.015 + 0.02 * Math.cbrt(pop.w / 100);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, q = Math.sqrt(1 - u * u), dx = q * Math.cos(a), dz = q * Math.sin(a);
      const sp = 1.2 + Math.random() * 3.5;
      s.dp.push({ p: new THREE.Vector3(c.x + dx * sh.rx, c.y + u * sh.up, c.z + dz * sh.rx), v: new THREE.Vector3(dx * sp, u * sp * 0.6 + Math.random() * 1.5, dz * sp), r: sz * (0.5 + Math.random()), on: false });
    }
    // scraps of latex
    const lm = new THREE.MeshLambertMaterial({ color: BAG_COLORS[(pop.col || 0) % BAG_COLORS.length], side: THREE.DoubleSide });
    s.scraps = [];
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(this.scrapGeo, lm), a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 3;
      m.scale.setScalar(0.04 + 0.05 * Math.min(2, sh.k)); m.position.set(c.x + Math.cos(a) * sh.rx, c.y + sh.up * (Math.random() - 0.3), c.z + Math.sin(a) * sh.rx);
      m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      m.userData = { v: new THREE.Vector3(Math.cos(a) * sp, 1 + Math.random() * 2, Math.sin(a) * sp), on: false };
      s.parts.add(m); s.scraps.push(m);
    }
    // the wet patch: a disc lying on the ground's own shape, spreading out
    const R = 0.4 + Math.sqrt(pop.w) * 0.09, geo = new THREE.CircleGeometry(1, 28, 0, Math.PI * 2);
    geo.rotateX(-Math.PI / 2);
    s.wet = new THREE.Mesh(geo, this.wetMat.clone()); s.wet.userData.R = R; s.parts.add(s.wet);
    s.wetBase = geo.attributes.position.array.slice();
    this.shapeWet(s, 0.05);
    this.splashes.push(s);
  }
  /** Lay the wet patch over the ground at radius fraction f. */
  shapeWet(s, f) {
    const T = this.world.terrain, a = s.wet.geometry.attributes.position, B = s.wetBase, R = s.wet.userData.R * f;
    for (let i = 0; i < a.count; i++) {
      // (each rim point a little in or out, so it is not a perfect circle)
      const bx = B[3 * i], bz = B[3 * i + 2], wob = 1 + 0.18 * Math.sin(Math.atan2(bz, bx) * 5 + s.c.x * 7);
      const x = s.c.x + bx * R * wob, z = s.c.z + bz * R * wob;
      a.setXYZ(i, x, groundY(T, x, z) + 0.025, z);
    }
    a.needsUpdate = true; s.wet.geometry.computeBoundingSphere();
  }
  dropSplash(s) {
    this.group.remove(s.parts);
    s.blob.material.dispose(); s.drops.material.dispose(); s.drops.dispose(); s.wet.geometry.dispose(); s.wet.material.dispose();
    if (s.scraps[0]) s.scraps[0].material.dispose();
  }
  stepSplashes(dt) {
    const T = this.world.terrain, G = CFG.GRAVITY, M = new THREE.Matrix4(), S = new THREE.Vector3(), Q = new THREE.Quaternion();
    for (const s of [...this.splashes]) {
      s.t += dt;
      // the water's body: held in shape 0.06 s, then falling and spreading out, gone as it lands
      const b = s.blob;
      if (b.visible) {
        if (s.t > 0.06) { b.userData.vy -= G * dt; b.position.y += b.userData.vy * dt; const k = 1 + (s.t - 0.06) * 2.5; b.scale.set(s.sh.k * k, s.sh.k / Math.sqrt(k), s.sh.k * k); }
        b.material.opacity = Math.max(0, 0.6 - Math.max(0, s.t - 0.06) * 1.6);
        if (b.material.opacity <= 0 || b.position.y - s.sh.dn < s.g - 0.2) b.visible = false;
      }
      let live = 0;
      s.dp.forEach((d, i) => {
        if (!d.on) {
          d.v.y -= G * dt; d.p.addScaledVector(d.v, dt);
          const g = groundY(T, d.p.x, d.p.z);
          if (d.p.y <= g + 0.01) { d.p.y = g + 0.01; d.on = true; d.t = s.t; }
        }
        const k = d.on ? Math.max(0, 1 - (s.t - d.t) / 0.4) : 1;
        if (k > 0) live++;
        M.compose(d.p, Q, S.set(d.r * k, d.r * k * (d.on ? 0.25 : 1.4), d.r * k));
        s.drops.setMatrixAt(i, M);
      });
      s.drops.instanceMatrix.needsUpdate = true;
      for (const m of s.scraps) {
        const u = m.userData; if (u.on) continue;
        u.v.y -= G * dt; m.position.addScaledVector(u.v, dt); m.rotation.x += dt * 6; m.rotation.y += dt * 4;
        const g = groundY(T, m.position.x, m.position.z);
        if (m.position.y <= g + 0.02) { m.position.y = g + 0.02; m.rotation.set(-Math.PI / 2, 0, Math.random() * 3); u.on = true; }
      }
      // the wet patch spreads in half a second, and dries
      const f = Math.min(1, 0.05 + s.t / 0.5);
      if (f < 1 || !s.full) { this.shapeWet(s, f); s.full = f >= 1; }
      const dry = Math.max(0, 1 - s.t / Math.max(1, CFG.BAG_PUDDLE_T));
      s.wet.material.opacity = 0.38 * Math.min(1, dry * 1.5);
      for (const m of s.scraps) m.visible = dry > 0;
      if (dry <= 0 && !live && !b.visible) { this.dropSplash(s); this.splashes.splice(this.splashes.indexOf(s), 1); }
    }
  }

  coilMesh() {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.2 - i * 0.012, 0.014, 5, 18), this.hoseMat); t.rotation.x = Math.PI / 2; t.position.y = 0.015 + i * 0.026; g.add(t); }
    return g;
  }
  spigotMesh(sp) {
    const g = new THREE.Group(), m = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, TAP_H + 0.05, 8), m(COPPER)); post.position.y = (TAP_H + 0.05) / 2; g.add(post);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.06, 10), m(0x9a9a92)); pad.position.y = 0.02; g.add(pad);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.09, 8), m(BRASS)); body.position.set(0, TAP_H, 0.04); body.rotation.x = Math.PI / 2; g.add(body);
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.07, 8), m(BRASS)); spout.position.set(0, TAP_H - 0.04, 0.085); g.add(spout);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 6), m(BRASS)); stem.position.set(0, TAP_H + 0.045, 0.04); g.add(stem);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 5, 10), m(HANDLE)); wheel.rotation.x = Math.PI / 2; wheel.position.set(0, TAP_H + 0.07, 0.04); g.add(wheel);
    const hook = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.14), m(0x555555)); hook.position.set(0, 0.42, -0.08); g.add(hook);
    g.position.fromArray(sp.p); g.rotation.y = sp.ry;
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return g;
  }
  /** World point of the spigot's hose connection (under its spout). */
  outlet(sp, out) { return out.set(Math.sin(sp.ry) * 0.085, TAP_H - 0.08, Math.cos(sp.ry) * 0.085).add(_w.fromArray(sp.p)); }

  /** Where player id's hands are, as drawn: the left (bags) or the right (the hose's end). Null if not drawn. */
  hand(id, left, out) {
    const pm = this.view.players.get(id); if (!pm) return null;
    return pm.group.localToWorld(out.set(left ? -0.3 : 0.22, left ? -0.2 : -0.1, -0.3));
  }

  update(dt, aux, me, camera, firstPerson) {
    const W = this.world.water, T = this.world.terrain;
    // ---- the spigot ----
    const sk = W.spigot ? W.spigot.p.join() + ',' + W.spigot.ry : '';
    if (sk !== this.spigotKey) {
      this.spigotKey = sk;
      if (this.spigot) this.group.remove(this.spigot);
      this.spigot = W.spigot ? this.spigotMesh(W.spigot) : null;
      if (this.spigot) this.group.add(this.spigot);
    }
    // ---- tethers ----
    const live = new Set(), tie = new Map();      // tether id -> layout
    for (const t of W.tethers) {
      live.add(t.id);
      let r = this.ropes.get(t.id);
      if (!r) {
        const mat = new THREE.MeshLambertMaterial({ color: this.view.shirtOf(t.by), flatShading: true });
        r = { mat, line: new THREE.Mesh(new THREE.BufferGeometry(), mat), loop: new THREE.Mesh(new THREE.BufferGeometry(), mat), knot: new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 5), mat) };
        r.line.frustumCulled = r.loop.frustumCulled = false;
        this.group.add(r.line, r.loop, r.knot); this.ropes.set(t.id, r);
      }
      const A = this.view.nodeWorld(t, new THREE.Vector3());
      r.line.visible = r.loop.visible = r.knot.visible = !!A;
      if (!A) continue;
      const L = hangLayout(T, t, A.toArray(), bagsOn(W, t.id));
      tie.set(t.id, L);
      this.view.loopRound(r.loop, t, A);
      const B = new THREE.Vector3().fromArray(L.tie);
      r.knot.position.copy(B);
      r.line.geometry.dispose();
      r.line.geometry = new THREE.TubeGeometry(new THREE.LineCurve3(A, B.distanceToSquared(A) > 1e-6 ? B : B.clone().addScaledVector(Y, -0.01)), 2, CFG.ROPE_RADIUS * 0.6, 5);
    }
    for (const [id, r] of [...this.ropes]) if (!live.has(id)) { this.group.remove(r.line, r.loop, r.knot); r.line.geometry.dispose(); r.loop.geometry.dispose(); this.ropes.delete(id); }

    // ---- bags ----
    const seen = new Set(), at = new Map();       // bag id -> [middle, radius, tie point or null]
    let mine = null;
    for (const b of W.bags) {
      seen.add(b.id);
      let m = this.bags.get(b.id);
      if (!m) { m = new THREE.Mesh(this.balloonGeo, this.bagMats[b.c % this.bagMats.length]); m.castShadow = true; this.group.add(m); this.bags.set(b.id, m); }
      const sh = bagShape(b.w), r = sh.k, limp = b.w < 0.05;
      m.geometry = this.geoFor(sh);
      m.visible = true; m.rotation.set(0, 0, 0);
      m.scale.set(r, r * (limp ? 1.5 : 1), r);
      if (b.at.t !== undefined) {
        const L = tie.get(b.at.t), e = L && L.bags.find((x) => x.b.id === b.id);
        if (!e) { m.visible = false; continue; }
        m.position.fromArray(e.c);
        if (!L.hang) { m.scale.y = r * 0.85; m.rotation.z = 1.2; }
        at.set(b.id, [e.c, sh.rx, L.hang ? L.tie : null, m]);
      } else if (b.at.g) {
        m.position.set(b.at.g[0], b.at.g[1] + sh.rx * 0.85, b.at.g[2]);
        m.scale.y = r * 0.85 * (limp ? 0.6 : 1); m.rotation.z = 1.3; m.rotation.y = b.id;
        at.set(b.id, [m.position.toArray(), sh.rx, null, m]);
      } else if (b.at.h !== undefined) {
        if (b.at.h === me && firstPerson) { mine = b; m.visible = false; continue; }
        const H = this.hand(b.at.h, true, _v);
        if (!H) { m.visible = false; continue; }
        m.position.copy(H).addScaledVector(Y, -1.3 * r * (limp ? 1.5 : 1) - 0.02);
      }
    }
    for (const [id, m] of [...this.bags]) if (!seen.has(id)) { this.group.remove(m); this.bags.delete(id); }

    // ---- the hose ----
    const hs = W.hose, sp = W.spigot;
    this.coil.visible = !!sp && (!hs || !!hs.p);
    let end = null, hand = null, mid = null;
    this.inNeck.visible = false;
    if (hs && hs.h !== undefined) { hand = this.hand(hs.h, false, new THREE.Vector3()); if (hand) end = new THREE.Vector3(hand.x, groundY(T, hand.x, hand.z) + HOSE_R, hand.z); }
    else if (hs && hs.b !== undefined) {              // in a bag's neck: up from the ground to it (the neck is up the balloon's own axis)
      const e = at.get(hs.b), m = e && e[3];
      if (m) {
        m.updateMatrixWorld();
        const top = m.geometry.userData.top ?? (m.geometry.userData.top = topOf(m.geometry));
        hand = m.localToWorld(new THREE.Vector3(0, top - 0.3 + NOZZLE_UP, 0));
        // round the balloon, on the spigot's side: down from over the neck past its widest to the ground
        const c = m.position, ux = sp ? sp.p[0] - c.x : 1, uz = sp ? sp.p[2] - c.z : 0, ul = Math.hypot(ux, uz) || 1, o = e[1] + 0.06;
        const sx = c.x + ux / ul * o, sz = c.z + uz / ul * o;
        mid = [new THREE.Vector3(hand.x + ux / ul * 0.05, hand.y + 0.12, hand.z + uz / ul * 0.05), new THREE.Vector3(sx, Math.max(hand.y, c.y), sz), new THREE.Vector3(sx, c.y, sz)];
        end = new THREE.Vector3(sx, groundY(T, sx, sz) + HOSE_R, sz);
        this.inNeck.visible = true; this.inNeck.position.copy(hand); this.inNeck.quaternion.copy(m.quaternion);
      }
    }
    else if (hs && hs.p) end = new THREE.Vector3(hs.p[0], hs.p[1] + HOSE_R, hs.p[2]);
    if (sp && !hs) { this.coil.position.set(sp.p[0] - Math.sin(sp.ry) * 0.12, sp.p[1] + 0.3, sp.p[2] - Math.cos(sp.ry) * 0.12); this.coil.rotation.set(Math.PI / 2, sp.ry, 0, 'YXZ'); this.coil.scale.setScalar(0.85); }
    else if (hs && hs.p) { this.coil.position.fromArray(hs.p); this.coil.rotation.set(0, 0, 0); this.coil.scale.setScalar(1); }
    this.hose.visible = !!(sp && end);
    if (!sp || !end) { this.trail = []; }
    else {
      const O = this.outlet(sp, new THREE.Vector3()), foot = new THREE.Vector3(O.x, groundY(T, O.x, O.z) + HOSE_R, O.z);
      const tr = this.trail, last = tr.length ? tr[tr.length - 1] : foot;
      if (!tr.length && end.distanceTo(foot) > STEP) {          // (joined with the hose already out: lay it straight there)
        const n = Math.floor(end.distanceTo(foot) / STEP);
        for (let i = 1; i <= n; i++) { const v = foot.clone().lerp(end, i / (n + 1)); v.y = groundY(T, v.x, v.z) + HOSE_R; tr.push(v); }
      } else if (end.distanceTo(last) > STEP) tr.push(end.clone());
      // walked back over it: the hose is pulled in to there
      for (let i = 0; i < tr.length - 1; i++) if (tr[i].distanceTo(end) < BACK) { tr.length = i + 1; break; }
      if (tr.length && foot.distanceTo(end) < BACK) tr.length = 0;
      if (tr.length > 300) this.trail = tr.filter((_, i) => i % 2 === 0 || i === tr.length - 1);
      const pts = [O, foot, ...this.trail, end];
      if (mid) pts.push(...mid.reverse());
      if (hand) pts.push(hand);
      const key = pts.map((v) => v.x.toFixed(2) + v.y.toFixed(2) + v.z.toFixed(2)).join();
      if (key !== this.hoseKey) {
        this.hoseKey = key;
        const clean = []; for (const v of pts) if (!clean.length || clean[clean.length - 1].distanceToSquared(v) > 1e-4) clean.push(v);
        if (clean.length < 2) clean.push(clean[0].clone().add(Y));
        this.hose.geometry.dispose();
        this.hose.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(clean, false, 'centripetal'), Math.min(600, clean.length * 4), HOSE_R, 5);
      }
    }

    // ---- running water ----
    let k = 0;
    const stream = (a, b, w = 1) => {
      let s = this.streams[k++];
      if (!s) { s = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 1, 6, 1, true), this.waterMat); this.group.add(s); this.streams.push(s); }
      const d = _w.subVectors(b, a), L = d.length();
      s.visible = L > 0.01; if (!s.visible) return;
      s.position.copy(a).addScaledVector(d, 0.5); s.scale.set(w, L, w);
      s.quaternion.setFromUnitVectors(Y, d.divideScalar(L));
    };
    const wa = aux && aux.wa;
    if (wa) {
      for (const id of wa.d || []) {
        const e = at.get(id); if (!e) continue;
        // a jet out of the neck (D196), BAG_SPRAY_ANGLE over level at BAG_SPRAY_V, thick enough to carry BAG_DRAIN,
        // in a direction of its own (from its id), falling as anything thrown does until it meets the ground
        const m = e[3]; m.updateMatrixWorld();
        const top = m.geometry.userData.top ?? (m.geometry.userData.top = topOf(m.geometry));
        const a = m.localToWorld(new THREE.Vector3(0, top, 0));
        const v = Math.max(0.5, CFG.BAG_SPRAY_V), el = CFG.BAG_SPRAY_ANGLE, az = id * 2.4;
        const vh = v * Math.cos(el), vx = Math.cos(az) * vh, vz = Math.sin(az) * vh, vy = v * Math.sin(el);
        const r = Math.sqrt(CFG.BAG_DRAIN / 1000 / v / Math.PI), w = Math.max(0.5, r / 0.014);
        let p0 = a.clone();
        for (let i = 1; i <= 40; i++) {
          const t = i * 0.05 * (v / 5), p1 = new THREE.Vector3(a.x + vx * t, a.y + vy * t - CFG.GRAVITY * t * t / 2, a.z + vz * t);
          const g = groundY(T, p1.x, p1.z);
          if (p1.y <= g) { p1.y = g; stream(p0, p1, w * (1 + i * 0.03)); break; }
          stream(p0, p1, w * (1 + i * 0.03)); p0 = p1;
        }
      }
    }
    for (let i = k; i < this.streams.length; i++) this.streams[i].visible = false;
    this.stepSplashes(dt);

    // ---- yours, in first person: the bag low left, the hose's end low right ----
    const fp = this.fp || (this.fp = this.fpMeshes());
    const myHose = firstPerson && hs && hs.h === me;
    fp.bag.visible = !!mine; fp.nozzle.visible = !!myHose;
    if (mine) {
      const r = bagShape(mine.w).k;
      fp.bag.geometry = this.geoFor(bagShape(mine.w));
      fp.bag.material = this.bagMats[mine.c % this.bagMats.length];
      fp.bag.scale.set(r, r * 1.5, r);
      fp.bag.position.set(-0.3, -0.33, -0.6).applyQuaternion(camera.quaternion).add(camera.position);
      fp.bag.quaternion.copy(camera.quaternion);
    }
    if (myHose) {
      fp.nozzle.position.set(0.22, -0.3, -0.55).applyQuaternion(camera.quaternion).add(camera.position);
      fp.nozzle.quaternion.copy(camera.quaternion).multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), -1.35));
    }
  }
  fpMeshes() {
    const bag = new THREE.Mesh(this.balloonGeo, this.bagMats[0]);
    const nozzle = new THREE.Group();
    const h = new THREE.Mesh(new THREE.CylinderGeometry(HOSE_R, HOSE_R, 0.3, 6), this.hoseMat); h.position.y = -0.1; nozzle.add(h);
    const n = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.08, 8), new THREE.MeshLambertMaterial({ color: BRASS })); n.position.y = 0.08; nozzle.add(n);
    bag.visible = nozzle.visible = false;
    this.scene.add(bag, nozzle);
    return { bag, nozzle };
  }
}

/** The top of a balloon geometry (the tip of its neck), in its own units. */
function topOf(geo) { geo.computeBoundingBox(); return geo.boundingBox.max.y; }
