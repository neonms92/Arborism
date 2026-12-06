// The camera drones (src/drone.js, D145, D146) as drawn: a small quadcopter for every player with one out, flying
// or parked, where aux says it is (eased between packets), its rotors spinning, its shell and arms in the pilot's
// shirt colour; your own is not drawn while you look through it. Each drone's case (world.drones), open on the
// ground in the same colour. The pieces of broken ones (world.droneBits: posed from the host while loose, then where
// they froze). And the
// fading of buildings that stand in the way of a top-down or isometric view. No game rules.
//
// Its lights (D155), as on a real one flown at night (FAA Part 107.29): a white anti-collision strobe on top of the
// shell, seen from every side and flashing once every DRONE_STROBE_T seconds, mounted on top so none of it shines
// down into the camera; a red light on the left (port) front arm and a green one on the right (starboard), as on an
// aircraft, so you can tell whether it is coming or going. Each has a glow that shows at night and a dim real
// light (DRONE_STROBE, DRONE_NAV) that lights what is near, for the DRONE_LIGHTS drones nearest the eye; by day
// neither shows. The strobe's real light shines up and out, none below the drone.

import * as THREE from 'three';
import { hydrantTop } from './water.js';
import { CFG, DRONE_CASE as CASE, DRONE_BITS, DIRT_CLOD } from '../config.js';
import { touchFirst } from '../touch.js';

const RED = 0xff2a1a, GREEN = 0x2aff5a, STROBE = 0xf4f8ff;
const NAV = [[-0.2, 0.004, -0.16, RED], [0.2, 0.004, -0.16, GREEN]];   // port (-x: the drone faces -z) and starboard
const TOP = 0.078;                                                    // the strobe, on top of the shell
let glowTex = null;
function glow(color, size) {
  if (!glowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.15, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.15)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    glowTex = new THREE.CanvasTexture(c);
  }
  // the same size on screen however far off (it is a light seen from afar, not a thing), drawn over the night
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: false, fog: false }));
  sp.scale.setScalar(size); sp.renderOrder = 4; sp.userData.size = size;
  return sp;
}

const BODY = 0x2b2e33, ARM = 0x3a3e45, PROP = 0xd8dade;

function droneMesh() {
  const g = new THREE.Group(), m = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
  const paint = m(0xe6e8ea);      // the pilot's colour (update)
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.22), m(BODY)); g.add(body);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), paint);
  shell.scale.set(0.95, 0.5, 1.3); shell.position.y = 0.03; g.add(shell);
  // the camera on its gimbal: a yoke under the nose, and the camera in it tilting up and down with the pilot's view
  const gimbal = new THREE.Group(); gimbal.position.set(0, -0.045, -0.1); g.add(gimbal);
  for (const x of [-0.036, 0.036]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.035, 0.012), m(ARM)); arm.position.set(x, 0.012, 0); g.add(arm); arm.position.y += gimbal.position.y; arm.position.z = gimbal.position.z; }
  const cam = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), m(0x111214)); gimbal.add(cam);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.02, 10), m(0x111214)); barrel.rotation.x = Math.PI / 2; barrel.position.z = -0.026; gimbal.add(barrel);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.016, 10), new THREE.MeshBasicMaterial({ color: 0x3a6db0 }));
  lens.position.z = -0.037; lens.rotation.y = Math.PI; gimbal.add(lens);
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
  }
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 4), led); tail.position.set(0, 0, 0.115); g.add(tail);   // in the pilot's colour
  // the lights (D155): lamp, its glow, and an anchor for its real light
  const bulb = new THREE.SphereGeometry(0.013, 8, 6), lamps = [];
  const lamp = (x, y, z, color, size) => {
    const mat = new THREE.MeshBasicMaterial({ color }), m = new THREE.Mesh(bulb, mat); m.position.set(x, y, z); g.add(m);
    const sp = glow(color, size); sp.position.set(x, y, z); g.add(sp);
    lamps.push({ m, mat, sp, color: new THREE.Color(color) });
  };
  lamp(0, TOP, 0, STROBE, 0.09);
  for (const [x, y, z, c] of NAV) lamp(x, y, z, c, 0.04);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.012, 8), new THREE.MeshLambertMaterial({ color: BODY })); base.position.y = TOP - 0.01; g.add(base);
  for (const [x, y, z] of NAV) { const pod = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.016, 0.02), new THREE.MeshLambertMaterial({ color: ARM })); pod.position.set(x * 0.94, y, z); g.add(pod); }
  g.traverse((o) => { if (o.isMesh && o.material.isMeshLambertMaterial) o.castShadow = true; });
  return { g, rotors, led, paint, lamps, gimbal };
}

/** Is the strobe of drone d (player id) lit at time t (s)? One short flash a period, each drone at its own phase;
 *  a frame that starts a new period always shows it, so a slow frame rate does not skip flashes. */
function strobeOn(d, id, t) {
  const T = Math.max(0.2, CFG.DRONE_STROBE_T), u = t + ((id * 0.618) % 1) * T, n = Math.floor(u / T);
  const on = u - n * T < 0.09 || (d.flashN !== undefined && n !== d.flashN);
  d.flashN = n;
  return on;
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
    this.bits = new Map();        // piece of a broken drone (world.droneBits id) -> mesh
    this.ghosted = new Map();     // mesh -> its own material (or 'hidden' for glass, which the lamps re-dress each frame)
    this.ghostMats = new Map();
    this.lights = [];             // real lights for the drones nearest the eye: {S: strobe SpotLight, R, G: PointLights}
    this.t = 0;
  }

  /** aux.pl: draw a drone for each player with one up (not yours while you fly it: hide = your id). */
  update(dt, aux, hide, shirtOf, src) {
    const seen = new Set();
    this.t += dt; this.dark = this.view.sky ? this.view.sky.dark || 0 : 0;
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
      // the gimbal holds the camera at the pilot's pitch whatever the body's lean (clamped to what it can reach)
      d.pitch = d.pitch === undefined ? (a.dr[4] || 0) : d.pitch + ((a.dr[4] || 0) - d.pitch) * k;
      d.gimbal.rotation.x = Math.max(-1.6, Math.min(0.5, d.pitch)) - d.lean[0];
      for (const r of d.rotors) r.rotation.y += dt * 70;
      d.led.color.setHex(shirtOf(a.id)); d.paint.color.setHex(shirtOf(a.id));
      d.g.visible = a.id !== hide;
      this.lamps(d, a.id);
    }
    for (const [id, d] of [...this.drones]) if (!seen.has(id) || this.gone.has(id)) { this.scene.remove(d.g); this.drones.delete(id); }
    this.realLights();
    for (const id of [...this.gone]) if (!seen.has(id)) this.gone.delete(id);
    this.updateCases(shirtOf);
    this.updateBits(src, shirtOf);
  }

  /** Drone d's lamps this frame: the strobe flashing, the glows as bright as it is dark. */
  lamps(d, id) {
    const dark = this.dark, on = strobeOn(d, id, this.t);
    d.strobe = on;
    d.lamps.forEach((L, i) => {
      const lit = i ? 1 : on ? 1 : 0;
      L.mat.color.copy(L.color).multiplyScalar(lit ? 1 : 0.35);
      L.sp.visible = lit > 0 && dark > 0.02;
      L.sp.material.opacity = Math.min(1, dark * 1.3);
      L.sp.scale.setScalar(L.sp.userData.size * (0.5 + 0.5 * dark));
    });
  }

  /** CFG.DRONE_LIGHTS sets of real lights (DRONE_LIGHTS_PHONE on a phone) on the drones nearest the eye, as dim as the
   *  lamps are: lights in the scene, so a drone you fly (not drawn) still lights what is round it. */
  realLights() {
    const want = Math.max(0, Math.round(touchFirst() ? CFG.DRONE_LIGHTS_PHONE : CFG.DRONE_LIGHTS));
    while (this.lights.length < want) {
      const S = new THREE.SpotLight(STROBE, 0, 0, 1.45, 0.6, 2), R = new THREE.PointLight(RED, 0, 0, 2), G = new THREE.PointLight(GREEN, 0, 0, 2);
      this.scene.add(S, S.target, R, G); this.lights.push({ S, R, G });
    }
    while (this.lights.length > want) { const L = this.lights.pop(); for (const o of [L.S, L.S.target, L.R, L.G]) this.scene.remove(o); L.S.dispose(); L.R.dispose(); L.G.dispose(); }
    if (!this.lights.length) return;
    const eye = this.view.camera.position, dark = this.dark;
    const near = [...this.drones.values()].sort((a, b) => a.p.distanceToSquared(eye) - b.p.distanceToSquared(eye));
    this.lights.forEach((L, i) => {
      const d = near[i];
      if (!d || dark <= 0.02) { L.S.intensity = L.R.intensity = L.G.intensity = 0; return; }
      d.g.updateMatrixWorld();
      d.lamps[0].m.getWorldPosition(L.S.position);
      L.S.target.position.copy(L.S.position); L.S.target.position.y += 1; L.S.target.updateMatrixWorld();   // up and out, never down
      L.S.distance = CFG.DRONE_STROBE_REACH; L.S.intensity = d.strobe ? CFG.DRONE_STROBE * dark : 0;
      d.lamps[1].m.getWorldPosition(L.R.position); d.lamps[2].m.getWorldPosition(L.G.position);
      L.R.distance = L.G.distance = CFG.DRONE_NAV_REACH; L.R.intensity = L.G.intensity = CFG.DRONE_NAV * dark;
    });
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

  /** World events: a drone that is gone is not drawn, though aux may still say where it was for a moment. */
  onEvent(ev) {
    if (ev.t !== 'drone' || !ev.off) return;
    if (!this.gone) this.gone = new Set();
    this.gone.add(ev.id);
  }

  /** The pieces of broken drones: where the host has them while loose (src.pose), else where the model says they lie. */
  updateBits(src, shirtOf) {
    if (!this.gone) this.gone = new Set();
    const list = this.view.world.droneBits;
    for (const [id, m] of [...this.bits]) if (!list.has(id)) { this.scene.remove(m); m.traverse((o) => o.geometry && o.geometry.dispose()); this.bits.delete(id); }
    for (const [id, b] of list) {
      let m = this.bits.get(id);
      if (!m) {
        if (b.k === 'hat') m = scuffedHat();
        else if (b.k === 'hyd') m = hydrantTop();          // a broken hydrant's top, thrown up by the water (D202)
        else if (b.k === 'dirt') {                         // a clod a divot threw up (D218), the stump's dirt colour
          const h = DIRT_CLOD[0];
          m = new THREE.Mesh(new THREE.BoxGeometry(2 * h[0], 2 * h[1], 2 * h[2]), new THREE.MeshLambertMaterial({ color: DIRT_CLOD[2], flatShading: true }));
          m.castShadow = true; m.receiveShadow = true;
        }
        else {
          const D = DRONE_BITS[b.k] || DRONE_BITS[0], h = D[0];
          const col = D[2] === 'paint' ? (b.c >= 0 ? b.c : shirtOf(b.o)) : D[2] === 'prop' ? PROP : ARM;
          m = new THREE.Mesh(new THREE.BoxGeometry(2 * h[0], 2 * h[1], 2 * h[2]), new THREE.MeshLambertMaterial({ color: col, flatShading: true }));
          m.castShadow = true; m.receiveShadow = true;
        }
        this.scene.add(m); this.bits.set(id, m);
      }
      const pose = !b.fz && src && src.pose ? src.pose(id) : null;
      if (pose) { m.position.set(pose.p.x, pose.p.y, pose.p.z); m.quaternion.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w); }
      else { m.position.fromArray(b.p); m.quaternion.fromArray(b.q); }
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

// A G.O.E.'s hard hat after the chipper (D169): white, scuffed and scratched, a dent or two. Drawn once, shared.
let hatTex = null;
function scuffedHat() {
  if (!hatTex) {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = '#eeeeea'; g.fillRect(0, 0, 128, 64);
    let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 60; i++) {                       // scratches: thin gray strokes every way
      g.strokeStyle = `rgba(${90 + rnd() * 60 | 0},${90 + rnd() * 60 | 0},${95 + rnd() * 60 | 0},${0.35 + rnd() * 0.5})`;
      g.lineWidth = 0.5 + rnd() * 1.2; g.beginPath();
      const x = rnd() * 128, y = rnd() * 64, a = rnd() * Math.PI, l = 4 + rnd() * 18;
      g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    for (let i = 0; i < 14; i++) {                       // scuffs: soft gray smudges
      g.fillStyle = `rgba(110,110,105,${0.15 + rnd() * 0.25})`;
      g.beginPath(); g.ellipse(rnd() * 128, rnd() * 64, 3 + rnd() * 8, 1.5 + rnd() * 4, rnd() * 3, 0, 2 * Math.PI); g.fill();
    }
    g.font = 'bold 11px system-ui, Arial, sans-serif'; g.fillStyle = 'rgba(40,40,40,0.55)'; g.fillText('G.O.E.', 46, 40);
    hatTex = new THREE.CanvasTexture(cv); hatTex.colorSpace = THREE.SRGBColorSpace;
  }
  const mat = new THREE.MeshLambertMaterial({ map: hatTex, flatShading: true });
  const geo = new THREE.SphereGeometry(0.205, 12, 6, 0, 2 * Math.PI, 0, 1.3);
  // dents: a few vertices pushed in
  const pos = geo.attributes.position;
  for (const k of [9, 23, 40]) if (k < pos.count) pos.setXYZ(k, pos.getX(k) * 0.88, pos.getY(k) * 0.9, pos.getZ(k) * 0.88);
  geo.computeVertexNormals();
  const g = new THREE.Group(), dome = new THREE.Mesh(geo, mat);
  dome.position.y = -0.11;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.012, 14), mat); brim.position.y = -0.11 + 0.205 * Math.cos(1.3);
  for (const o of [dome, brim]) { o.castShadow = true; o.receiveShadow = true; g.add(o); }
  return g;
}
