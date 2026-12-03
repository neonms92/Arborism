// Tether ropes, water bags, the spigot and its garden hose as drawn (model/water.js, sim/water.js, D185). No game rules:
// everything comes from world.water, the wood's pose and the players' bodies, and aux.wa says where water runs.
//
//   - a tether: a rope in the pilot's shirt colour, cinched round the branch at its knot and hanging straight down
//     to its tie point (model/water.js hangLayout, the same sums the host does);
//   - a bag: a latex balloon in one of BAG_COLORS, as big as the water in it (limp when empty), hanging on its neck
//     under the tie point, sitting on the ground, or held in the left hand (yours low in the view);
//   - the spigot: a copper standpipe with a brass tap and a red handle, its green hose coiled on it until someone
//     takes the end. A hose out runs from the tap along the ground the way whoever has it walked (each machine keeps
//     the trail itself; walking back over it pulls it in) to their hand, or to the pile it was put down in;
//   - water: a thin stream from the hose into a bag being filled, and out of the neck of one letting water out.

import * as THREE from 'three';
import { CFG } from '../config.js';
import { groundY } from '../model/terrain.js';
import { hangLayout, bagsOn, bagRadius, BAG_COLORS } from '../model/water.js';

const HOSE = 0x2f8a3c, COPPER = 0xa8623a, BRASS = 0xc9a23a, HANDLE = 0xc0392b, WATER = 0x8ccfff;
const HOSE_R = 0.012, STEP = 1.2, BACK = 0.8;    // m: hose thickness; a trail point every STEP; walking within BACK of one pulls it in
const TAP_H = 0.62;                               // m: the tap over the spigot's foot
const Y = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();

/** A balloon of radius 1 with its neck up at y = +1 (its tie at about +1.25). */
function balloonGeometry() {
  const pts = [];
  for (let i = 0; i <= 16; i++) {                 // a round ball, a little pointed toward the neck
    const a = Math.PI * i / 16, r = Math.sin(a), y = -Math.cos(a);
    pts.push(new THREE.Vector2(Math.max(0.0001, r * (i > 12 ? 1 - (i - 12) * 0.12 : 1)), y * (y > 0 ? 1.05 : 1)));
  }
  pts.push(new THREE.Vector2(0.09, 1.12), new THREE.Vector2(0.07, 1.22), new THREE.Vector2(0.12, 1.27), new THREE.Vector2(0.0001, 1.3));
  return new THREE.LatheGeometry(pts, 14);
}

export class WaterView {
  constructor(scene, view, world) {
    this.scene = scene; this.view = view; this.world = world;
    this.group = new THREE.Group(); scene.add(this.group);
    this.balloonGeo = balloonGeometry();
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
      const r = bagRadius(b.w), limp = b.w < 0.05;
      m.visible = true; m.rotation.set(0, 0, 0);
      m.scale.set(r, r * (limp ? 1.5 : 1), r);
      if (b.at.t !== undefined) {
        const L = tie.get(b.at.t), e = L && L.bags.find((x) => x.b.id === b.id);
        if (!e) { m.visible = false; continue; }
        m.position.fromArray(e.c);
        if (!L.hang) { m.scale.y = r * 0.85; m.rotation.z = 1.2; }
        at.set(b.id, [e.c, r, L.hang ? L.tie : null]);
      } else if (b.at.g) {
        m.position.set(b.at.g[0], b.at.g[1] + r * 0.85, b.at.g[2]);
        m.scale.y = r * 0.85 * (limp ? 0.6 : 1); m.rotation.z = 1.3; m.rotation.y = b.id;
        at.set(b.id, [m.position.toArray(), r, null]);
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
    let end = null, hand = null;
    if (hs && hs.h !== undefined) { hand = this.hand(hs.h, false, new THREE.Vector3()); if (hand) end = new THREE.Vector3(hand.x, groundY(T, hand.x, hand.z) + HOSE_R, hand.z); }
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
    const stream = (a, b) => {
      let s = this.streams[k++];
      if (!s) { s = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 1, 6, 1, true), this.waterMat); this.group.add(s); this.streams.push(s); }
      const d = _w.subVectors(b, a), L = d.length();
      s.visible = L > 0.01; if (!s.visible) return;
      s.position.copy(a).addScaledVector(d, 0.5); s.scale.set(1, L, 1);
      s.quaternion.setFromUnitVectors(Y, d.divideScalar(L));
    };
    const wa = aux && aux.wa;
    if (wa) {
      for (let i = 0; i + 1 < (wa.f || []).length; i += 2) {
        const e = at.get(wa.f[i + 1]), H = e && (wa.f[i] === me && firstPerson ? this.fpTip(camera) : this.hand(wa.f[i], false, new THREE.Vector3()));
        if (e && H) stream(H, new THREE.Vector3(e[0][0], e[0][1] + e[1] * 1.25, e[0][2]));
      }
      for (const id of wa.d || []) {
        const e = at.get(id); if (!e) continue;
        // out of the neck: from the tie point, or from the top of a bag on the ground, down to the ground
        const a = new THREE.Vector3(e[0][0], e[0][1] + e[1] * 1.2, e[0][2]), g = groundY(T, a.x, a.z);
        stream(a, new THREE.Vector3(a.x + 0.03, g, a.z));
      }
    }
    for (let i = k; i < this.streams.length; i++) this.streams[i].visible = false;

    // ---- yours, in first person: the bag low left, the hose's end low right ----
    const fp = this.fp || (this.fp = this.fpMeshes());
    const myHose = firstPerson && hs && hs.h === me;
    fp.bag.visible = !!mine; fp.nozzle.visible = !!myHose;
    if (mine) {
      const r = bagRadius(mine.w);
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
  /** The end of your own hose, as drawn low in your view. */
  fpTip(camera) { return new THREE.Vector3(0.22, -0.27, -0.75).applyQuaternion(camera.quaternion).add(camera.position); }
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
