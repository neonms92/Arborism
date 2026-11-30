// The camera drones (src/drone.js, D145, D146) as drawn: a small quadcopter for every player with one out, flying
// or parked, where aux says it is (eased between packets), its rotors spinning, its shell and arms in the pilot's
// shirt colour; your own is not drawn while you look through it. Each drone's case (world.drones), open on the
// ground in the same colour. The pieces of one that broke ('drone' event, off: 'crash'), tumbling down. And the
// fading of buildings that stand in the way of a top-down or isometric view. No game rules.

import * as THREE from 'three';
import { CFG, DRONE_CASE as CASE } from '../config.js';
import { groundY } from '../model/terrain.js';

const BODY = 0x2b2e33, ARM = 0x3a3e45, PROP = 0xd8dade;

function droneMesh() {
  const g = new THREE.Group(), m = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
  const paint = m(0xe6e8ea);      // the pilot's colour (update)
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.22), m(BODY)); g.add(body);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), paint);
  shell.scale.set(0.95, 0.5, 1.3); shell.position.y = 0.03; g.add(shell);
  const cam = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), m(0x111214)); cam.position.set(0, -0.04, -0.1); g.add(cam);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.016, 10), new THREE.MeshBasicMaterial({ color: 0x3a6db0 }));
  lens.position.set(0, -0.04, -0.13); lens.rotation.y = Math.PI; g.add(lens);
  const led = new THREE.MeshBasicMaterial({ color: 0xffffff }), rotors = [];
  for (const [x, z] of [[0.16, 0.16], [-0.16, 0.16], [0.16, -0.16], [-0.16, -0.16]]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.018, Math.hypot(x, z)), paint);
    arm.position.set(x / 2, 0, z / 2); arm.rotation.y = Math.atan2(x, z); g.add(arm);
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.04, 8), m(ARM)); motor.position.set(x, 0.01, z); g.add(motor);
    const rotor = new THREE.Group(); rotor.position.set(x, 0.035, z);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.004, 0.022), m(PROP)); rotor.add(blade);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.1, 16), new THREE.MeshBasicMaterial({ color: PROP, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }));
    disc.rotation.x = -Math.PI / 2; rotor.add(disc);
    g.add(rotor); rotors.push(rotor);
    if (z < 0) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 4), led); l.position.set(x, -0.012, z); g.add(l); }   // the front lights
  }
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff3a2a })); tail.position.set(0, 0, 0.115); g.add(tail);
  g.traverse((o) => { if (o.isMesh && o.material.isMeshLambertMaterial) o.castShadow = true; });
  return { g, rotors, led, paint };
}

/** A drone's case, open: a hard shell in the pilot's colour, dark foam inside, the lid tipped back. Its foot at y 0. */
function caseMesh() {
  const g = new THREE.Group(), m = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
  const paint = m(0xe6e8ea), dark = m(0x23262a);
  const [hx, hy, hz] = CASE, base = 2 * hy * 0.7, lid = 2 * hy - base;
  const box = new THREE.Mesh(new THREE.BoxGeometry(2 * hx, base, 2 * hz), paint); box.position.y = base / 2; g.add(box);
  const foam = new THREE.Mesh(new THREE.BoxGeometry(2 * hx - 0.03, 0.004, 2 * hz - 0.03), dark); foam.position.y = base + 0.002; g.add(foam);
  const nest = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.006, 0.23), m(0x111214)); nest.position.y = base + 0.004; g.add(nest);   // where the drone sits
  const hinge = new THREE.Group(); hinge.position.set(0, base, hz); g.add(hinge);
  const top = new THREE.Mesh(new THREE.BoxGeometry(2 * hx, lid, 2 * hz), paint); top.position.set(0, lid / 2, -hz); hinge.add(top);
  hinge.rotation.x = -1.9;                                                    // tipped back, open
  for (const x of [-hx * 0.6, hx * 0.6]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.012), dark); l.position.set(x, base - 0.02, -hz - 0.006); g.add(l); }   // latches
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.025), dark); handle.position.set(0, base * 0.6, -hz - 0.016); g.add(handle);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { g, paint };
}


export class DroneView {
  constructor(scene, view) {
    this.scene = scene; this.view = view;
    this.drones = new Map();      // player id -> {g, rotors, led, paint, p, yaw, pitch}
    this.cases = new Map();       // player id -> {g, paint, n}
    this.bits = [];               // pieces of broken drones: {m, v, w, t}
    this.ghosted = new Map();     // mesh -> its own material (or 'hidden' for glass, which the lamps re-dress each frame)
    this.ghostMats = new Map();
  }

  /** aux.pl: draw a drone for each player with one up (not yours while you fly it: hide = your id). */
  update(dt, aux, hide, shirtOf) {
    const seen = new Set();
    if (!this.gone) this.gone = new Set();
    if (aux) for (const a of aux.pl) {
      if (!a.dr) continue;
      seen.add(a.id);
      if (this.gone.has(a.id)) continue;
      let d = this.drones.get(a.id);
      if (!d) {
        d = droneMesh(); d.p = new THREE.Vector3(a.dr[0], a.dr[1], a.dr[2]); d.yaw = a.dr[3]; d.tilt = 0;
        this.scene.add(d.g); this.drones.set(a.id, d);
      }
      // eased toward the latest pose (aux comes ten times a second); it leans into where it is going
      const k = 1 - Math.exp(-dt * 12), px = d.p.x, pz = d.p.z;
      d.p.lerp(new THREE.Vector3(a.dr[0], a.dr[1], a.dr[2]), k);
      d.yaw += Math.atan2(Math.sin(a.dr[3] - d.yaw), Math.cos(a.dr[3] - d.yaw)) * k;
      const vx = (d.p.x - px) / Math.max(dt, 1e-3), vz = (d.p.z - pz) / Math.max(dt, 1e-3);
      const fwd = -Math.sin(d.yaw) * vx - Math.cos(d.yaw) * vz, side = Math.cos(d.yaw) * vx - Math.sin(d.yaw) * vz;
      d.lean = d.lean || [0, 0];
      d.lean[0] += (Math.max(-0.35, Math.min(0.35, -fwd * 0.03)) - d.lean[0]) * k;
      d.lean[1] += (Math.max(-0.35, Math.min(0.35, -side * 0.03)) - d.lean[1]) * k;
      d.g.position.copy(d.p);
      d.g.rotation.set(d.lean[0], d.yaw, d.lean[1], 'YXZ');
      for (const r of d.rotors) r.rotation.y += dt * 70;
      d.led.color.setHex(shirtOf(a.id)); d.paint.color.setHex(shirtOf(a.id));
      d.g.visible = a.id !== hide;
    }
    for (const [id, d] of [...this.drones]) if (!seen.has(id) || this.gone.has(id)) { this.scene.remove(d.g); this.drones.delete(id); }
    for (const id of [...this.gone]) if (!seen.has(id)) this.gone.delete(id);
    this.updateCases(shirtOf);
    this.updateBits(dt);
  }

  /** The cases on the ground: one for each drone out (world.drones). */
  updateCases(shirtOf) {
    const list = this.view.world.drones;
    for (const [id, c] of [...this.cases]) {
      const d = list.get(id);
      if (!d || d.n !== c.n) { this.scene.remove(c.g); this.cases.delete(id); }
    }
    for (const [id, d] of list) {
      let c = this.cases.get(id);
      if (!c) {
        c = caseMesh(); c.n = d.n;
        c.g.position.fromArray(d.c); c.g.rotation.y = d.ry;
        this.scene.add(c.g); this.cases.set(id, c);
      }
      c.paint.color.setHex(shirtOf(id));
    }
  }

  /** World events: a drone that broke falls apart where it was. */
  onEvent(ev) {
    if (ev.t !== 'drone' || !ev.off) return;
    if (!this.gone) this.gone = new Set();
    this.gone.add(ev.id);                                   // (aux may still say where it was for a moment)
    if (ev.off !== 'crash' || !ev.p) return;
    const col = this.view.shirtOf(ev.id), mat = new THREE.MeshLambertMaterial({ color: col, flatShading: true }), dark = new THREE.MeshLambertMaterial({ color: ARM, flatShading: true });
    const parts = [[0.16, 0.05, 0.2, dark], [0.12, 0.04, 0.14, mat], [0.025, 0.018, 0.22, mat], [0.025, 0.018, 0.22, mat], [0.025, 0.018, 0.22, mat], [0.025, 0.018, 0.22, mat],
      [0.2, 0.004, 0.022, new THREE.MeshLambertMaterial({ color: PROP })], [0.2, 0.004, 0.022, new THREE.MeshLambertMaterial({ color: PROP })]];
    for (const [x, y, z, m] of parts) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), m); mesh.castShadow = true;
      mesh.position.fromArray(ev.p); mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.scene.add(mesh);
      const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 2;
      this.bits.push({ m: mesh, v: new THREE.Vector3(Math.cos(a) * s, 1 + Math.random() * 2, Math.sin(a) * s), w: new THREE.Vector3(Math.random() * 12 - 6, Math.random() * 12 - 6, Math.random() * 12 - 6), t: 0 });
    }
  }

  /** The pieces fall, bounce on the ground, lie there a while and go. */
  updateBits(dt) {
    if (!this.gone) this.gone = new Set();
    const t = this.view.world.terrain;
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i], P = b.m.position;
      b.t += dt;
      if (b.t > 6) { this.scene.remove(b.m); b.m.geometry.dispose(); this.bits.splice(i, 1); continue; }
      b.v.y -= CFG.GRAVITY * dt;
      P.addScaledVector(b.v, dt);
      const g = groundY(t, P.x, P.z) + 0.01;
      if (P.y < g) { P.y = g; b.v.y = Math.abs(b.v.y) * 0.3; b.v.x *= 0.5; b.v.z *= 0.5; b.w.multiplyScalar(0.5); if (b.v.y < 0.3) { b.v.set(0, 0, 0); b.w.set(0, 0, 0); } }
      b.m.rotation.x += b.w.x * dt; b.m.rotation.y += b.w.y * dt; b.m.rotation.z += b.w.z * dt;
    }
  }

  /** Fade the buildings `ids` (build ids) to CFG.DRONE_GHOST; every other one solid again. */
  ghost(ids) {
    const bv = this.view.buildsView, want = new Set();
    for (const id of ids || []) {
      const d = bv.drawn.get(id); if (!d) continue;
      for (const o of d.objs) o.traverse((x) => { if (x.isMesh) want.add(x); });
    }
    for (const [mesh, own] of [...this.ghosted]) {
      if (want.has(mesh)) continue;
      if (own === 'hidden') mesh.visible = true; else mesh.material = own;
      this.ghosted.delete(mesh);
    }
    const glass = new Set(bv.glass.values());
    for (const mesh of want) {
      if (this.ghosted.has(mesh)) { const own = this.ghosted.get(mesh); if (own !== 'hidden') this.ghostOf(own).opacity = CFG.DRONE_GHOST; continue; }
      if (glass.has(mesh) || mesh.material.vertexColors) { this.ghosted.set(mesh, 'hidden'); mesh.visible = CFG.DRONE_GHOST > 0.5; continue; }
      this.ghosted.set(mesh, mesh.material);
      mesh.material = this.ghostOf(mesh.material);
    }
  }

  ghostOf(mat) {
    let g = this.ghostMats.get(mat);
    if (!g) {
      g = mat.clone(); g.transparent = true; g.depthWrite = false;
      this.ghostMats.set(mat, g);
    }
    g.opacity = CFG.DRONE_GHOST;
    return g;
  }
}
