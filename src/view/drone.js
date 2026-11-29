// The camera drones (src/drone.js, D145) as drawn: a small quadcopter for every player flying one, where aux says
// it is (eased between packets), its rotors spinning and a light in the pilot's shirt colour; your own is not drawn
// while you look through it. And the fading of buildings that stand in the way of a top-down or isometric view.
// No game rules.

import * as THREE from 'three';
import { CFG } from '../config.js';

const BODY = 0x2b2e33, ARM = 0x3a3e45, PROP = 0xd8dade;

function droneMesh() {
  const g = new THREE.Group(), m = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.22), m(BODY)); g.add(body);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), m(0xe6e8ea));
  shell.scale.set(0.95, 0.5, 1.3); shell.position.y = 0.03; g.add(shell);
  const cam = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), m(0x111214)); cam.position.set(0, -0.04, -0.1); g.add(cam);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.016, 10), new THREE.MeshBasicMaterial({ color: 0x3a6db0 }));
  lens.position.set(0, -0.04, -0.13); lens.rotation.y = Math.PI; g.add(lens);
  const led = new THREE.MeshBasicMaterial({ color: 0xffffff }), rotors = [];
  for (const [x, z] of [[0.16, 0.16], [-0.16, 0.16], [0.16, -0.16], [-0.16, -0.16]]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.018, Math.hypot(x, z)), m(ARM));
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
  return { g, rotors, led };
}

export class DroneView {
  constructor(scene, view) {
    this.scene = scene; this.view = view;
    this.drones = new Map();      // player id -> {g, rotors, led, p, yaw, pitch}
    this.ghosted = new Map();     // mesh -> its own material (or 'hidden' for glass, which the lamps re-dress each frame)
    this.ghostMats = new Map();
  }

  /** aux.pl: draw a drone for each player with one up (not yours while you fly it: hide = your id). */
  update(dt, aux, hide, shirtOf) {
    const seen = new Set();
    if (aux) for (const a of aux.pl) {
      if (!a.dr) continue;
      seen.add(a.id);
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
      d.led.color.setHex(shirtOf(a.id));
      d.g.visible = a.id !== hide;
    }
    for (const [id, d] of [...this.drones]) if (!seen.has(id)) { this.scene.remove(d.g); this.drones.delete(id); }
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
