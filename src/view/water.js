// Tether ropes, water bags, street hydrants and fire hoses as drawn (model/water.js, sim/water.js, D187, D202). No
// game rules: everything comes from world.water, the wood's pose and the players' bodies, and aux.wa says where water
// runs.
//
//   - a tether: a rope in the pilot's shirt colour, cinched round the branch at its knot and hanging straight down
//     to its tie point (model/water.js hangLayout, the same sums the host does); its end carried (D222): from the
//     knot round the wood in the way to the carrier's right hand, in a shallow arc that never lies on the ground;
//     tied off: to a friction device on the anchor's bark (a hitch round the wood behind it) with its tail lying
//     on the ground or in the hands of whoever hauls it, or to a knot on the loader's claw, sagging while slack;
//   - a bag: a latex balloon in one of BAG_COLORS, as big as the water in it (limp when empty), a ball that stretches
//     into a teardrop as it fills past BAG_TEAR_W0 (model/water.js bagShape, D190), hanging on its neck under the tie
//     point, sitting on the ground, or held in the left hand (yours low in the view);
//   - a hydrant (D202): a red barrel on a flange, a silver bonnet and nut, two side outlets and a big front one; broken,
//     an iron standpipe, and while the water runs a fountain out of it, FOUNTAIN_H high, raining back round it onto a
//     wet patch. Its top, thrown into the sky, is a loose piece drawn by view/drone.js (hydrantTop here);
//   - a fire hose: off-white, rolled up in hand or in a pile until it is coupled to a hydrant; coupled, it runs from a
//     brass coupling on the outlet along the ground the way whoever has it walked (each machine keeps the trail itself;
//     walking back over it pulls it in) to their hand, to the pile it was put down in, or into a bag's neck (D190);
//   - water: a thin stream out of the neck of a bag letting water out; a hose's jet (aux.wa.s), from the nozzle along
//     the holder's aim, falling until it meets what the host says it met, spray flying off there; a burst bag's splash (the 'bag' event's pop):
//     the water keeping the balloon's shape for a blink and then falling, drops flying out, scraps of latex, and a wet
//     patch on the ground that dries in BAG_PUDDLE_T.

import * as THREE from 'three';
import { CFG } from '../config.js';
import { groundY } from '../model/terrain.js';
import { isWater, fountH, fountQ } from '../model/pipes.js';
import { hangLayout, bagsOn, bagRadius, bagShape, BAG_COLORS, HYDRANT, hydrantOutlet, fountainAt, tetherObstacles, hydrantTie } from '../model/water.js';
import { routeSpan, pushOut, nearObstacles } from '../model/ropepath.js';

const HOSE = 0xe9e4d4, BRASS = 0xc9a23a, RED = 0xc62d22, SILVER = 0xc9cbc6, IRON = 0x4a4744, NOZZLE = 0x1e1e1e, WATER = 0x8ccfff;
const HOSE_R = 0.024, STEP = 1.2, BACK = 0.8;    // m: hose thickness (a 1¾" line); a trail point every STEP; walking within BACK of one pulls it in
const LEAK_V = 4;                                 // m/s out of a leaking hydrant's crack (drawn only, D224)
const DROPS = 600;                                // spray drops drawn at once, for every jet and fountain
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
    this.brassMat = new THREE.MeshLambertMaterial({ color: BRASS });
    this.waterMat = new THREE.MeshLambertMaterial({ color: WATER, transparent: true, opacity: 0.55, depthWrite: false });
    this.bags = new Map();        // bag id -> mesh
    this.ropes = new Map();       // tether id -> {line, loop, mat, by}
    this.hyds = new Map();        // hydrant id -> {g: its group, key: whole or broken}
    this.hoses = new Map();       // hose id -> {line, coil, cup: the coupling, neck: its nozzle in a bag, trail, key}
    this.streams = [];            // thin cylinders of running water, reused
    this.fp = null;               // your own bag or hose end, low in the view
    this.drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: WATER, transparent: true, opacity: 0.7, depthWrite: false }), DROPS);
    this.drops.frustumCulled = false; this.drops.count = 0; this.group.add(this.drops);
    this.dp = [];                 // spray drops flying: {p, v, t, r}
    this.wets = new Map();        // hydrant id -> wet patch round its fountain
    this.splashes = [];           // bursts going on (D190)
    this.dropGeo = new THREE.IcosahedronGeometry(1, 0);
    this.scrapGeo = new THREE.PlaneGeometry(1, 0.7);
    this.wetMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  geoFor(sh) { let g = this.geos.get(sh.q); if (!g) { g = balloonGeometry(sh.pts); this.geos.set(sh.q, g); } return g; }
  /** A fire hose nozzle, pointing up its own +y: a black barrel with a brass tip and a red bail, the hose out the back. */
  nozzleMesh(tail = 0.12) {
    const g = new THREE.Group();
    const n = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.03, 0.16, 10), new THREE.MeshLambertMaterial({ color: NOZZLE })); g.add(n);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.03, 10), this.brassMat); tip.position.y = 0.09; g.add(tip);
    const bail = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.007, 5, 10, Math.PI), new THREE.MeshLambertMaterial({ color: RED })); bail.position.set(0, -0.02, 0.0); bail.rotation.y = Math.PI / 2; g.add(bail);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(HOSE_R + 0.008, HOSE_R + 0.008, 0.04, 10), this.brassMat); cup.position.y = -0.1; g.add(cup);
    if (tail > 0) { const h = new THREE.Mesh(new THREE.CylinderGeometry(HOSE_R, HOSE_R, tail, 8), this.hoseMat); h.position.y = -0.12 - tail / 2; g.add(h); }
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

  /** A rolled-up fire hose: a flat double roll, lying on its side (about 0.5 m across). */
  coilMesh() {
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.24 - i * 0.045, HOSE_R, 6, 20), this.hoseMat); g.add(t); }
    const c = new THREE.Mesh(new THREE.CylinderGeometry(HOSE_R + 0.01, HOSE_R + 0.01, 0.07, 10), this.brassMat); c.position.set(0.26, 0, 0); c.rotation.z = Math.PI / 2; g.add(c);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return g;
  }
  /** A hydrant (whole, or the standpipe a broken one left), its foot at the origin, its front outlet toward +z. */
  hydrantMesh(broken) {
    const g = new THREE.Group(), m = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true }), H = HYDRANT;
    const add = (geo, mat, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
    add(new THREE.CylinderGeometry(H.R + 0.07, H.R + 0.08, 0.05, 12), m(IRON), 0, 0.025, 0);
    if (broken) {
      add(new THREE.CylinderGeometry(H.STUB_R, H.STUB_R, H.STUB, 12, 1, true), m(IRON), 0, H.STUB / 2, 0);
      add(new THREE.RingGeometry(H.STUB_R * 0.7, H.STUB_R, 12), m(0x2b2a28), 0, H.STUB, 0, -Math.PI / 2);
      add(new THREE.TorusGeometry(H.STUB_R, 0.015, 5, 12), m(IRON), 0, H.STUB, 0, Math.PI / 2);
      return g;
    }
    hydrantBody(g, m, add, 0);
    return g;
  }

  /** Where player id's hands are, as drawn: the left (bags) or the right (the hose's end). Null if not drawn. */
  hand(id, left, out) {
    const pm = this.view.players.get(id); if (!pm) return null;
    return pm.group.localToWorld(out.set(left ? -0.3 : 0.22, left ? -0.2 : -0.1, -0.3));
  }

  /** A tube along points (Vector3s) for a rope. */
  tube(mesh, pts, r = CFG.ROPE_RADIUS * 0.6) {
    mesh.geometry.dispose();
    mesh.visible = mesh.visible && pts.length > 0;
    if (!pts.length) { mesh.geometry = new THREE.BufferGeometry(); return; }
    if (pts.length < 2) pts = [pts[0], pts[0].clone().addScaledVector(Y, -0.01)];
    mesh.geometry = pts.length > 2 ? new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), pts.length * 3, r, 5)
      : new THREE.TubeGeometry(new THREE.LineCurve3(pts[0], pts[1].distanceToSquared(pts[0]) > 1e-6 ? pts[1] : pts[1].clone().addScaledVector(Y, -0.01)), 2, r, 5);
  }
  /** Points along a chain of runs ([x, y, z]...) sagging by `sag` m in all (shared out by length), never under the ground. */
  sagged(chain, sag) {
    const T = this.world.terrain, pts = [];
    let L = 0;
    for (let i = 1; i < chain.length; i++) L += Math.hypot(chain[i][0] - chain[i - 1][0], chain[i][1] - chain[i - 1][1], chain[i][2] - chain[i - 1][2]);
    for (let i = 1; i < chain.length; i++) {
      const p = new THREE.Vector3().fromArray(chain[i - 1]), q = new THREE.Vector3().fromArray(chain[i]), l = p.distanceTo(q);
      const n = Math.max(1, Math.round(16 * l / Math.max(L, 1e-6))), sg = sag * l / Math.max(L, 1e-6);
      for (let k = i === 1 ? 0 : 1; k <= n; k++) {
        const u = k / n, v = new THREE.Vector3().lerpVectors(p, q, u);
        v.y = Math.max(groundY(T, v.x, v.z) + CFG.ROPE_RADIUS + 0.02, v.y - sg * 4 * u * (1 - u));
        if (!pts.length || pts[pts.length - 1].distanceToSquared(v) > 1e-6) pts.push(v);
      }
    }
    return pts;
  }
  /** A tether whose end is carried or tied off (D222): the rope from its knot A to the end, round the wood. */
  drawEnd(t, r, A, aux, me, camera, fp) {
    const e = t.e, rr = CFG.ROPE_RADIUS;
    let E = null;
    if (e.h !== undefined) E = e.h === me && fp ? camera.position.clone().add(_w.set(0.22, -0.4, -0.45).applyQuaternion(camera.quaternion)) : this.hand(e.h, false, new THREE.Vector3());
    else if (e.claw) E = this.view.loaderView.jawWorld(new THREE.Vector3());
    else if (e.hyd !== undefined) {
      const h = this.world.water.hydrants.find((x) => x.id === e.hyd);
      if (h && !h.b) { E = new THREE.Vector3().fromArray(hydrantTie(h)); const d = A.clone().sub(E); d.y = 0; if (d.lengthSq() < 1e-6) d.set(1, 0, 0); E.addScaledVector(d.normalize(), HYDRANT.R + rr); }
    }
    else E = this.view.nodeWorld(e, new THREE.Vector3());
    if (!E) { r.line.visible = r.loop.visible = r.knot.visible = false; return; }
    this.view.loopRound(r.loop, t, A);
    let obs = this.obs || (this.obs = this.view.ropeObstacles().concat(tetherObstacles(this.world)));
    if (e.hyd !== undefined) obs = obs.filter((o) => o.id !== `h${e.hyd}`);
    const a = A.toArray(), b = E.toArray(), w0 = r.wrap || [];
    const near = nearObstacles(obs, [a, b, ...w0.map((q) => q.x)], 1.5), byId = new Map(near.map((o) => [o.id, o]));
    const P = pushOut(a, near, rr), Q = pushOut(b, near, rr);
    r.wrap = routeSpan(P, Q, w0, near, byId, rr, 2);
    const chain = [P, ...r.wrap.map((q) => q.x), Q];
    let len = 0; for (let i = 1; i < chain.length; i++) len += Math.hypot(chain[i][0] - chain[i - 1][0], chain[i][1] - chain[i - 1][1], chain[i][2] - chain[i - 1][2]);
    const ta = aux && aux.wa && aux.wa.t ? aux.wa.t.find((x) => x[0] === t.id) : null;
    const sag = e.h !== undefined && !e.g ? CFG.TETHER_SAG * len : Math.min(3, Math.sqrt(Math.max(0, ta ? ta[2] : 0)) * 0.6);
    this.tube(r.line, this.sagged(chain, sag));
    r.knot.visible = e.h === undefined || !(e.h === me && fp);
    r.knot.position.copy(E);
    if (e.seg === undefined) return;
    // the friction device on the bark, the hitch round the wood behind it, and its tail
    r.knot.visible = false;
    r.dev.visible = r.hitch.visible = r.tail.visible = true;
    r.dev.position.copy(E);
    this.view.loopRound(r.hitch, e, E);
    const hold = ta ? ta[3] : -1;
    let H = hold >= 0 ? (hold === me && fp ? camera.position.clone().add(_w.set(0, -0.5, -0.45).applyQuaternion(camera.quaternion)) : this.hand(hold, false, new THREE.Vector3())) : null;
    let sg = 0.15;
    if (!H) {                                      // lying in a coil on the ground beside the device, out from the wood
      const o = E.clone().sub(A); o.y = 0; if (o.lengthSq() < 1e-6) o.set(1, 0, 0); o.normalize().multiplyScalar(0.5);
      H = new THREE.Vector3(E.x + o.x, 0, E.z + o.z); H.y = groundY(this.world.terrain, H.x, H.z) + 0.03; sg = 0;
    }
    this.tube(r.tail, this.sagged([E.toArray(), H.toArray()], sg));
  }

  update(dt, aux, me, camera, firstPerson) {
    const W = this.world.water, T = this.world.terrain;
    // ---- hydrants ----
    const hs = new Set();
    for (const h of W.hydrants) {
      hs.add(h.id);
      const key = h.b ? 'b' : 'w'; let e = this.hyds.get(h.id);
      if (e && e.key === key) continue;
      if (e) this.dropMesh(e.g);
      const g = this.hydrantMesh(!!h.b); g.position.fromArray(h.p); g.rotation.y = h.ry; this.group.add(g);
      this.hyds.set(h.id, { g, key });
    }
    for (const [id, e] of [...this.hyds]) if (!hs.has(id)) { this.dropMesh(e.g); this.hyds.delete(id); }
    // ---- tethers ----
    const live = new Set(), tie = new Map();      // tether id -> layout
    for (const t of W.tethers) {
      live.add(t.id);
      let r = this.ropes.get(t.id);
      if (!r) {
        const mat = new THREE.MeshLambertMaterial({ color: this.view.shirtOf(t.by), flatShading: true });
        r = { mat, line: new THREE.Mesh(new THREE.BufferGeometry(), mat), loop: new THREE.Mesh(new THREE.BufferGeometry(), mat), knot: new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 5), mat),
          dev: new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 6), mat), hitch: new THREE.Mesh(new THREE.BufferGeometry(), mat), tail: new THREE.Mesh(new THREE.BufferGeometry(), mat), wrap: null };
        r.line.frustumCulled = r.loop.frustumCulled = r.hitch.frustumCulled = r.tail.frustumCulled = false;
        this.group.add(r.line, r.loop, r.knot, r.dev, r.hitch, r.tail); this.ropes.set(t.id, r);
      }
      const A = this.view.nodeWorld(t, new THREE.Vector3());
      r.line.visible = r.loop.visible = r.knot.visible = !!A;
      r.dev.visible = r.hitch.visible = r.tail.visible = false;
      if (!A) continue;
      if (t.e) { this.drawEnd(t, r, A, aux, me, camera, firstPerson); continue; }
      r.wrap = null;
      const L = hangLayout(T, t, A.toArray(), bagsOn(W, t.id));
      tie.set(t.id, L);
      this.view.loopRound(r.loop, t, A);
      const B = new THREE.Vector3().fromArray(L.tie);
      r.knot.position.copy(B);
      r.line.geometry.dispose();
      r.line.geometry = new THREE.TubeGeometry(new THREE.LineCurve3(A, B.distanceToSquared(A) > 1e-6 ? B : B.clone().addScaledVector(Y, -0.01)), 2, CFG.ROPE_RADIUS * 0.6, 5);
    }
    for (const [id, r] of [...this.ropes]) if (!live.has(id)) { this.group.remove(r.line, r.loop, r.knot, r.dev, r.hitch, r.tail); for (const m of [r.line, r.loop, r.hitch, r.tail]) m.geometry.dispose(); this.ropes.delete(id); }
    this.obs = null;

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

    // ---- fire hoses ----
    const seenH = new Set(), coupled = new Map();      // hydrant id -> hoses on it, in id order (which outlet each is on)
    for (const x of W.hoses) if (x.y >= 0) { const l = coupled.get(x.y) || []; l.push(x.id); coupled.set(x.y, l.sort((u, v) => u - v)); }
    let myHose = null;
    for (const x of W.hoses) {
      seenH.add(x.id);
      let e = this.hoses.get(x.id);
      if (!e) {
        e = { line: new THREE.Mesh(new THREE.BufferGeometry(), this.hoseMat), coil: this.coilMesh(), neck: this.nozzleMesh(0.1), cup: new THREE.Mesh(new THREE.CylinderGeometry(HOSE_R + 0.012, HOSE_R + 0.012, 0.07, 10), this.brassMat), trail: [], key: '' };
        e.line.frustumCulled = false; e.line.castShadow = true;
        this.group.add(e.line, e.coil, e.neck, e.cup); this.hoses.set(x.id, e);
      }
      const hy = x.y >= 0 ? W.hydrants.find((h) => h.id === x.y) : null;
      let end = null, hand = null, mid = null;
      e.neck.visible = false; e.coil.visible = false;
      if (x.h !== undefined) {
        if (x.h === me && firstPerson) myHose = x;
        hand = x.h === me && firstPerson ? null : this.hand(x.h, false, new THREE.Vector3());
        const at = hand || (x.h === me ? camera.position.clone().add(_v.set(0, -0.8, 0)) : null);
        if (at) end = new THREE.Vector3(at.x, groundY(T, at.x, at.z) + HOSE_R, at.z);
        if (!hy && hand) {                                 // not coupled: carried rolled up, on its edge at the hand
          e.coil.visible = true; e.coil.position.copy(hand).addScaledVector(Y, -0.2); e.coil.scale.setScalar(0.8);
          const pm = this.view.players.get(x.h); if (pm) e.coil.quaternion.copy(pm.group.quaternion);
        }
      } else if (x.b !== undefined) {                      // its nozzle in a bag's neck: up from the ground to it (the neck is up the balloon's own axis)
        const bm = this.bags.get(x.b);
        if (bm && bm.visible) {
          bm.updateMatrixWorld();
          const top = bm.geometry.userData.top ?? (bm.geometry.userData.top = topOf(bm.geometry));
          hand = bm.localToWorld(new THREE.Vector3(0, top - 0.3 + NOZZLE_UP, 0));
          const c = bm.position, src = hy ? hy.p : [c.x + 1, 0, c.z], ux = src[0] - c.x, uz = src[2] - c.z, ul = Math.hypot(ux, uz) || 1, o = bagShape(this.level(x.b)).rx + 0.08;
          const sx = c.x + ux / ul * o, sz = c.z + uz / ul * o;
          mid = [new THREE.Vector3(hand.x + ux / ul * 0.05, hand.y + 0.14, hand.z + uz / ul * 0.05), new THREE.Vector3(sx, Math.max(hand.y, c.y), sz), new THREE.Vector3(sx, c.y, sz)];
          end = new THREE.Vector3(sx, groundY(T, sx, sz) + HOSE_R, sz);
          e.neck.visible = true; e.neck.position.copy(hand); e.neck.quaternion.copy(bm.quaternion).multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), Math.PI));
        }
      } else if (x.p) {
        end = new THREE.Vector3(x.p[0], x.p[1] + HOSE_R, x.p[2]);
        if (!hy) { e.coil.visible = true; e.coil.position.set(x.p[0], x.p[1] + HOSE_R * 2, x.p[2]); e.coil.rotation.set(-Math.PI / 2, 0, x.id); e.coil.scale.setScalar(1); }
      }
      // coupled: from the outlet's coupling down to the ground, along the trail, to wherever its nozzle is
      e.cup.visible = e.line.visible = !!(hy && end);
      if (!hy || !end) { e.trail = []; continue; }
      const out = hydrantOutlet(hy, (coupled.get(hy.id) || []).indexOf(x.id)), O = new THREE.Vector3().fromArray(out.p);
      e.cup.position.copy(O).addScaledVector(_w.fromArray(out.d), 0.03); e.cup.quaternion.setFromUnitVectors(Y, _w);
      const O2 = O.clone().addScaledVector(_w, 0.12), foot = new THREE.Vector3(O2.x, groundY(T, O2.x, O2.z) + HOSE_R, O2.z);
      const tr = e.trail, last = tr.length ? tr[tr.length - 1] : foot;
      if (!tr.length && end.distanceTo(foot) > STEP) {          // (joined with the hose already out: lay it straight there)
        const n = Math.floor(end.distanceTo(foot) / STEP);
        for (let i = 1; i <= n; i++) { const v = foot.clone().lerp(end, i / (n + 1)); v.y = groundY(T, v.x, v.z) + HOSE_R; tr.push(v); }
      } else if (end.distanceTo(last) > STEP) tr.push(end.clone());
      // walked back over it: the hose is pulled in to there
      for (let i = 0; i < tr.length - 1; i++) if (tr[i].distanceTo(end) < BACK) { tr.length = i + 1; break; }
      if (tr.length && foot.distanceTo(end) < BACK) tr.length = 0;
      if (tr.length > 300) e.trail = tr.filter((_, i) => i % 2 === 0 || i === tr.length - 1);
      const pts = [O, O2, foot, ...e.trail, end];
      if (mid) pts.push(...mid.reverse());
      if (hand) pts.push(hand);
      const key = pts.map((v) => v.x.toFixed(2) + v.y.toFixed(2) + v.z.toFixed(2)).join();
      if (key !== e.key) {
        e.key = key;
        const clean = []; for (const v of pts) if (!clean.length || clean[clean.length - 1].distanceToSquared(v) > 1e-4) clean.push(v);
        if (clean.length < 2) clean.push(clean[0].clone().add(Y));
        e.line.geometry.dispose();
        e.line.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(clean, false, 'centripetal'), Math.min(600, clean.length * 4), HOSE_R, 6);
      }
    }
    for (const [id, e] of [...this.hoses]) if (!seenH.has(id)) { this.group.remove(e.line, e.coil, e.neck, e.cup); e.line.geometry.dispose(); this.hoses.delete(id); }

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
    // hoses spraying (D202): from the nozzle along the holder's aim, as far as the host says the water got
    for (const [id, tEnd] of (wa && wa.s) || []) {
      const n = new THREE.Vector3(), d = new THREE.Vector3();
      if (id === me && firstPerson) {
        camera.getWorldDirection(d);
        const yaw = Math.atan2(-d.x, -d.z);
        n.copy(camera.position).add(_v.set(Math.cos(yaw) * 0.18, -0.35, -Math.sin(yaw) * 0.18)).addScaledVector(d, 0.45);
      } else {
        const a = aux.pl && aux.pl.find((q) => q.id === id), H = this.hand(id, false, n); if (!a || !H) continue;
        const cp = Math.cos(a.pt); d.set(-Math.sin(a.yaw) * cp, Math.sin(a.pt), -Math.cos(a.yaw) * cp);
        n.addScaledVector(d, 0.15);
      }
      this.jetArc(stream, n, d, CFG.HOSE_V, CFG.HOSE_FLOW, tEnd, dt);
    }
    // fountains out of broken hydrants: straight up and raining back down round the standpipe
    const fl = new Map(((wa && wa.f) || []).map(([id, tH, g]) => [id, [tH, g === undefined ? 1 : g]])), wet = new Set();
    for (const h of W.hydrants) {
      if (!h.f) continue;
      wet.add(h.id);
      const c = fountainAt(h), fe = fl.get(h.id), g = fe ? fe[1] : 1, v = g * Math.sqrt(2 * CFG.GRAVITY * Math.max(0.1, CFG.FOUNTAIN_H)), tEnd = fe ? fe[0] : 2 * v / CFG.GRAVITY;
      this.jetArc(stream, _w.set(c[0], c[1] + 0.02, c[2]).clone(), new THREE.Vector3(0, 1, 0), v, g * CFG.FOUNTAIN_FLOW, Math.min(tEnd, v / CFG.GRAVITY), dt, true);
      this.wetPatch(h, dt, true);
    }
    // a leaking hydrant (D224): a thin jet out of the crack low on its barrel, on the side away from the pull, and its
    // wet patch growing slowly
    for (const h of W.hydrants) {
      if (h.lk === undefined || h.b) continue;
      const c = Math.cos(h.lk), s = Math.sin(h.lk), Q = Math.max(0.05, CFG.HYDRANT_LEAK_FLOW);
      const n = new THREE.Vector3(h.p[0] + c * (HYDRANT.R + 0.01), h.p[1] + 0.25, h.p[2] + s * (HYDRANT.R + 0.01));
      this.jetArc(stream, n, new THREE.Vector3(c, 0.3, s).normalize(), LEAK_V, Q, 2, dt, false, 0.8);
    }
    // broken water lines under the ground (sim/pipes.js, D218): the same fountain, out of the ground where it broke
    for (const L of this.world.pipes.list) {
      if (!L.f || !isWater(L.k) || !L.x) continue;
      wet.add(L.id);
      const c = L.x, H = fountH(L), fe = fl.get(L.id), g = fe ? fe[1] : 1, v = g * Math.sqrt(2 * CFG.GRAVITY * Math.max(0.1, H)), tEnd = fe ? fe[0] : 2 * v / CFG.GRAVITY;
      this.jetArc(stream, _w.set(c[0], c[1] + 0.02, c[2]).clone(), new THREE.Vector3(0, 1, 0), v, g * fountQ(L), Math.min(tEnd, v / CFG.GRAVITY), dt, true);
      this.wetPatch({ id: L.id, p: c }, dt, true);
    }
    for (const [id] of this.wets) if (!wet.has(id)) this.wetPatch(W.hydrants.find((h) => h.id === id) || { id }, dt, false);
    for (let i = k; i < this.streams.length; i++) this.streams[i].visible = false;
    this.stepDrops(dt);
    this.stepSplashes(dt);

    // ---- yours, in first person: the bag low left, the hose's end low right ----
    const fp = this.fp || (this.fp = this.fpMeshes());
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
      fp.nozzle.position.set(0.2, -0.3, -0.55).applyQuaternion(camera.quaternion).add(camera.position);
      fp.nozzle.quaternion.copy(camera.quaternion).multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), -Math.PI / 2 + 0.12));
    }
  }

  /** A jet from n (Vector3) along unit d at v m/s carrying Q L/s, drawn as stream pieces (stream: update's) for tEnd s
   *  of flight; spray flies off where it ends (up: a fountain, its water fanning out at the top and raining down). */
  jetArc(stream, n, d, v, Q, tEnd, dt, up = false, spread = 3) {
    // (drawn wider than the solid water: the jet breaks up into spray round it, more the farther it goes)
    const T = this.world.terrain, g = CFG.GRAVITY, r0 = Math.sqrt(Q / 1000 / Math.max(0.5, v) / Math.PI), w0 = Math.max(1.5, 2 * r0 / 0.014);
    const N = Math.max(2, Math.min(40, Math.ceil(tEnd / 0.05))), at = (t) => new THREE.Vector3(n.x + d.x * v * t, n.y + d.y * v * t - g * t * t / 2, n.z + d.z * v * t);
    let p0 = n.clone(), end = p0;
    for (let i = 1; i <= N; i++) {
      const t = tEnd * i / N, p1 = at(t), gy = groundY(T, p1.x, p1.z);
      if (p1.y <= gy && !up) { p1.y = gy; stream(p0, p1, w0 * (1 + t * spread)); end = p1; break; }
      stream(p0, p1, w0 * (1 + t * (up ? 1.2 : spread))); p0 = end = p1;
    }
    // spray off the end: a jet splashing off what it met; a fountain falling back all round
    const k = Math.min(30, Math.round(Q * dt * (up ? 6 : 12) + Math.random()));
    for (let i = 0; i < k && this.dp.length < DROPS; i++) {
      const a = Math.random() * Math.PI * 2, s = up ? 0.5 + Math.random() * Math.sqrt(CFG.FOUNTAIN_H) : 0.5 + Math.random() * 2.5;
      const vy = up ? Math.random() * 1.5 : Math.random() * 3;
      this.dp.push({ p: end.clone(), v: new THREE.Vector3(Math.cos(a) * s - (up ? 0 : d.x * 0.5), vy, Math.sin(a) * s - (up ? 0 : d.z * 0.5)), t: 0, r: 0.012 + Math.random() * (up ? 0.03 : 0.02) });
    }
  }
  stepDrops(dt) {
    const T = this.world.terrain, M = new THREE.Matrix4(), S = new THREE.Vector3(), Q = new THREE.Quaternion();
    let n = 0;
    this.dp = this.dp.filter((d) => {
      d.t += dt; d.v.y -= CFG.GRAVITY * dt; d.p.addScaledVector(d.v, dt);
      if (d.t > 3 || d.p.y < groundY(T, d.p.x, d.p.z)) return false;
      M.compose(d.p, Q, S.set(d.r, d.r * 1.6, d.r)); this.drops.setMatrixAt(n++, M);
      return true;
    });
    this.drops.count = n; this.drops.instanceMatrix.needsUpdate = true;
  }
  /** The wet patch round a fountain: spreading while it runs (on), drying in BAG_PUDDLE_T once it stops. */
  wetPatch(h, dt, on) {
    let e = this.wets.get(h.id);
    if (!e) {
      if (!on || !h.p) return;
      const geo = new THREE.CircleGeometry(1, 28); geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, this.wetMat.clone()); this.group.add(m);
      e = { m, base: geo.attributes.position.array.slice(), f: 0.05, dry: 1, c: new THREE.Vector3().fromArray(h.p) };
      this.wets.set(h.id, e);
    }
    if (on) { e.f = Math.min(1, e.f + dt / 20); e.dry = 1; } else e.dry -= dt / Math.max(1, CFG.BAG_PUDDLE_T);
    if (e.dry <= 0) { this.group.remove(e.m); e.m.geometry.dispose(); e.m.material.dispose(); this.wets.delete(h.id); return; }
    const T = this.world.terrain, a = e.m.geometry.attributes.position, R = Math.max(1, CFG.FOUNTAIN_H * 0.4) * e.f;
    for (let i = 0; i < a.count; i++) {
      const bx = e.base[3 * i], bz = e.base[3 * i + 2], wob = 1 + 0.15 * Math.sin(Math.atan2(bz, bx) * 5 + e.c.x * 7);
      const x = e.c.x + bx * R * wob, z = e.c.z + bz * R * wob;
      a.setXYZ(i, x, groundY(T, x, z) + 0.025, z);
    }
    a.needsUpdate = true; e.m.geometry.computeBoundingSphere();
    e.m.material.opacity = 0.38 * Math.min(1, e.dry * 1.5);
  }
  level(id) { const b = this.world.water.bags.find((x) => x.id === id); return b ? b.w : 0; }
  dropMesh(g) { this.group.remove(g); g.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
  fpMeshes() {
    const bag = new THREE.Mesh(this.balloonGeo, this.bagMats[0]);
    const nozzle = this.nozzleMesh(0.35);
    bag.visible = nozzle.visible = false;
    this.scene.add(bag, nozzle);
    return { bag, nozzle };
  }
}

/** A whole hydrant's body over its flange into group g (its foot at y0): the red barrel, the silver bonnet and nut,
 *  the big front outlet (+z) and two side ones, each capped. m(colour): a material; add(geometry, material, x, y, z, rx, rz). */
function hydrantBody(g, m, add, y0) {
  const H = HYDRANT, red = m(RED), silver = m(SILVER);
  add(new THREE.CylinderGeometry(H.R, H.R + 0.01, H.H - 0.05, 12), red, 0, y0 + 0.05 + (H.H - 0.05) / 2, 0);
  add(new THREE.CylinderGeometry(H.R + 0.025, H.R + 0.025, 0.04, 12), silver, 0, y0 + H.H, 0);
  add(new THREE.SphereGeometry(H.R + 0.005, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), silver, 0, y0 + H.H + 0.02, 0);
  add(new THREE.CylinderGeometry(0.03, 0.035, 0.05, 5), silver, 0, y0 + H.H + H.R + 0.03, 0);
  for (const [a, r] of [[0, 0.065], [Math.PI / 2, 0.042], [-Math.PI / 2, 0.042]]) {
    const s = Math.sin(a), c = Math.cos(a), L = H.R + H.OUT_L, y = y0 + H.OUT_Y;
    const o = add(new THREE.CylinderGeometry(r, r, H.OUT_L + 0.02, 10), red, s * (H.R + H.OUT_L / 2 - 0.01), y, c * (H.R + H.OUT_L / 2 - 0.01));
    o.quaternion.setFromUnitVectors(Y, _v.set(s, 0, c));
    const cap = add(new THREE.CylinderGeometry(r + 0.012, r + 0.012, 0.035, 5), silver, s * L, y, c * L);
    cap.quaternion.setFromUnitVectors(Y, _v.set(s, 0, c));
  }
}
/** The top of a broken hydrant, thrown into the sky (D202; drawn by view/drone.js as a loose piece): what was above
 *  the standpipe, centred on the middle of that height (the host's body is). */
export function hydrantTop() {
  const g = new THREE.Group(), inner = new THREE.Group(), m = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
  const add = (geo, mat, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = true; inner.add(o); return o; };
  hydrantBody(inner, m, add, 0);
  // (the barrel's broken bottom: what was under the standpipe's top is gone)
  inner.children[0].geometry.dispose();
  const H = HYDRANT, lo = H.STUB, hb = H.H - lo;
  inner.children[0].geometry = new THREE.CylinderGeometry(H.R, H.R + 0.01, hb, 12, 1, true); inner.children[0].position.y = lo + hb / 2;
  inner.position.y = -(lo + (H.TOP - lo) / 2);
  g.add(inner);
  return g;
}

/** The top of a balloon geometry (the tip of its neck), in its own units. */
function topOf(geo) { geo.computeBoundingBox(); return geo.boundingBox.max.y; }
