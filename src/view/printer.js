// The G.O.E. printer on the log truck (D165; sim/goe.js, shapes in model/loader.js PRINT_*). Drawn only: the host
// says how far a print has got (aux.gp: [s since the button, GOE_PRINT_T, side, slot]) and this plays it.
//   - the arm swings over from where it waits to the plate;
//   - it prints him layer on layer from his feet up, its head going round him (he is clipped at the layer);
//   - it swings back, and the plunger behind him creeps up to his heels;
//   - at GOE_PRINT_T the plunger kicks and the host's real G.O.E. goes off the side (this one is hidden);
//   - the plunger goes home.

import * as THREE from 'three';
import { TRUCK, GOE_NAME, GOE_COLOR } from '../model/loader.js';
import { Avatar } from './avatar.js';

const _w = new THREE.Vector3(), _m = new THREE.Matrix4();
const H = 1.76 + 0.14;                     // how tall he is printed: his body and the hard hat on top
const APPROACH = 0.5, BACK = 1.1, CREEP = 0.6, HOME = 0.6;   // s: the arm's swings, the plunger's creep and return
const easeIO = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

export class PrinterView {
  /** Built into the truck's group g, with the truck's materials M. */
  constructor(g, M) {
    const T = TRUCK, parts = [];
    const lam = (c, extra) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...extra });
    const orange = lam(0xe8731c), plate = lam(0x2b2e33), red = lam(0xd61f1f);
    const glow = new THREE.MeshBasicMaterial({ color: 0xffa040 });
    const box = (b, mat, par = g) => { const m = new THREE.Mesh(new THREE.BoxGeometry(b.h[0] * 2, b.h[1] * 2, b.h[2] * 2), mat); m.position.set(...b.c); par.add(m); parts.push(m); return m; };
    box(T.PRINT_DECK, M.steel);
    box(T.PRINT_PLATE, plate);
    // a grid scored on the plate
    const P = T.PRINT_PLATE, top = P.c[1] + P.h[1];
    for (let i = -3; i <= 3; i++) box({ c: [P.c[0] + i * P.h[0] / 3.5, top + 0.002, 0], h: [0.004, 0.002, P.h[2] - 0.02] }, M.grey);
    for (let i = -2; i <= 2; i++) box({ c: [P.c[0], top + 0.002, i * P.h[2] / 2.5], h: [P.h[0] - 0.02, 0.002, 0.004] }, M.grey);
    // the pedestal, with a red print button on each side, and a yellow band round its top
    const B = T.PRINT_BASE; box(B, orange);
    box({ c: [B.c[0], B.c[1] + B.h[1] - 0.03, 0], h: [B.h[0] + 0.01, 0.03, B.h[2] + 0.01] }, M.dark);
    for (const s of [-1, 1]) {
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 16).rotateX(Math.PI / 2), red);
      btn.position.set(B.c[0], B.c[1], s * (B.h[2] + 0.025)); g.add(btn); parts.push(btn);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.02, 16).rotateX(Math.PI / 2), M.yellow || orange);
      rim.position.set(B.c[0], B.c[1], s * (B.h[2] + 0.01)); g.add(rim); parts.push(rim);
    }
    // the arm: a turret on the pedestal (turns about y), the upper arm, the forearm, and the print head hanging level
    const S = T.PRINT_SHOULDER, [L1, L2] = T.PRINT_ARM;
    const turret = new THREE.Group(); turret.position.set(...S); g.add(turret);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.12, 16), orange); drum.position.y = -0.04; turret.add(drum); parts.push(drum);
    const upper = new THREE.Group(); turret.add(upper);
    const link = (len, w, par) => { const m = new THREE.Mesh(new THREE.BoxGeometry(len, w, w), orange); m.position.x = len / 2; par.add(m); parts.push(m); return m; };
    const joint = (par, x, r) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.16, 14).rotateX(Math.PI / 2), M.dark); m.position.x = x; par.add(m); parts.push(m); };
    link(L1, 0.12, upper); joint(upper, 0, 0.09);
    const fore = new THREE.Group(); fore.position.x = L1; upper.add(fore);
    link(L2, 0.09, fore); joint(fore, 0, 0.075);
    const head = new THREE.Group(); head.position.x = L2; fore.add(head);
    const hb = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.12), M.dark); hb.position.y = -0.05; head.add(hb); parts.push(hb);
    const noz = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.06, 10).rotateX(Math.PI), M.steel); noz.position.y = -T.PRINT_HEAD + 0.03; head.add(noz); parts.push(noz);
    this.tip = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), glow); this.tip.position.y = -T.PRINT_HEAD; head.add(this.tip);
    this.turret = turret; this.upper = upper; this.fore = fore; this.head = head;
    // a plunger each side: a housing on the deck, a rod, and a pad (a bumper at his shins)
    const U = T.PLUNGER; this.pads = {};
    for (const s of [-1, 1]) {
      box({ c: [U.x, U.y - 0.08, s * (U.z + 0.1)], h: [U.hx, 0.08, 0.1] }, M.dark);
      const pad = new THREE.Group(); pad.position.set(U.x, U.y, s * U.z); g.add(pad);
      const face = new THREE.Mesh(new THREE.BoxGeometry(U.hx * 2 - 0.04, 0.16, 0.03), red); pad.add(face); parts.push(face);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 8).rotateX(Math.PI / 2), M.steel); pad.add(rod);
      this.pads[s] = { pad, rod };
    }
    for (const m of parts) { m.castShadow = true; m.receiveShadow = true; }
    // the G.O.E. being printed: cut off at the layer the head is on (a clipping plane in the world)
    this.plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    const av = this.av = new Avatar(true); av.setPower(false); av.setLook(GOE_NAME, GOE_COLOR); av.setBand(-1);
    av.group.traverse((o) => {
      if (!o.material) return;
      o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
      for (const m of [].concat(o.material)) { m.clippingPlanes = [this.plane]; m.clipShadows = true; }
    });
    av.group.position.set(...T.PRINT_AT); av.group.visible = false; g.add(av.group);
    this.g = g; this.t = -1; this.side = 1; this.T = 6; this.park();
  }

  /** The arm's wrist to truck-local point W (the print head hangs below it). */
  reach(W) {
    const S = TRUCK.PRINT_SHOULDER, [L1, L2] = TRUCK.PRINT_ARM;
    const dx = W[0] - S[0], dy = W[1] - S[1], dz = W[2] - S[2], d = Math.hypot(dx, dz);
    this.turret.rotation.y = Math.atan2(-dz, dx);
    const D = Math.max(Math.abs(L1 - L2) + 1e-3, Math.min(L1 + L2 - 1e-3, Math.hypot(d, dy)));
    const a1 = Math.atan2(dy, d) + Math.acos((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D));    // elbow up
    const ex = L1 * Math.cos(a1), ey = L1 * Math.sin(a1), a2 = Math.atan2(dy - ey, d - ex);
    this.upper.rotation.z = a1; this.fore.rotation.z = a2 - a1; this.head.rotation.z = -a2;
  }
  park() { this.reach(TRUCK.PRINT_PARK); this.setPads(0); this.tip.visible = false; }
  /** The plunger on side -this.side (behind him) pushed out x m; the other one home. */
  setPads(x) {
    const U = TRUCK.PLUNGER;
    for (const s of [-1, 1]) {
      const { pad, rod } = this.pads[s], out = s === -this.side ? x : 0;
      pad.position.z = s * (U.z - out);
      rod.scale.z = 0.1 + out; rod.position.z = s * (0.05 + out) / 2;
    }
  }
  /** The wrist over the layer at height h above the plate, going round him: where it is at time t. */
  layerAt(t, h) {
    const A = TRUCK.PRINT_AT, top = A[1] - 0.88, a = t * Math.PI * 2 * 1.3;
    const headPart = h > 1.4, rx = headPart ? 0.17 : 0.34, rz = headPart ? 0.17 : 0.16;
    return [A[0] + rx * Math.cos(a), top + h + TRUCK.PRINT_HEAD, A[2] + rz * Math.sin(a)];
  }

  /** gp: the host's aux.gp, or 0 with no print under way. */
  update(dt, gp) {
    if (!gp) {
      if (this.t >= 0) { this.t = -1; this.av.group.visible = false; this.park(); }
      return;
    }
    const [t, T, side] = gp;
    if (this.t < 0 || Math.abs(this.t - t) > 0.25) this.t = t; else this.t += dt;
    this.T = T; this.side = side;
    const u = this.t, pStart = APPROACH, pEnd = T - BACK, A = TRUCK.PRINT_AT;
    const k = Math.max(0, Math.min(1, (u - pStart) / Math.max(0.1, pEnd - pStart)));
    // the arm
    this.tip.visible = u >= pStart && u < pEnd;
    if (u < pStart) {
      const e = easeIO(u / APPROACH), a = TRUCK.PRINT_PARK, b = this.layerAt(pStart, 0);
      this.reach([a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e]);
    } else if (u < pEnd) this.reach(this.layerAt(u, k * H));
    else {
      const e = easeIO((u - pEnd) / (BACK - CREEP)), a = this.layerAt(pEnd, H), b = TRUCK.PRINT_PARK;
      this.reach([a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e]);
    }
    // him: printed up to the layer, facing the side he goes out
    const av = this.av, U = TRUCK.PLUNGER;
    av.group.visible = u < T;
    av.group.rotation.set(0, side > 0 ? Math.PI : 0, 0);
    av.group.position.set(...A);
    this.g.updateMatrixWorld();
    _w.set(0, A[1] - 0.88 + k * H, 0).applyMatrix4(_m.copy(this.g.matrixWorld));
    this.plane.constant = u < pEnd ? _w.y : 1e6;
    // the plunger: creeps up to his heels, kicks, goes home
    const heel = U.z - 0.17;                                   // from home to touching his back (his half depth, and a little)
    let x = 0;
    if (u >= T - CREEP && u < T - 0.08) x = heel * easeIO((u - (T - CREEP)) / (CREEP - 0.08));
    else if (u >= T - 0.08 && u < T) x = heel + (U.stroke - heel) * (u - (T - 0.08)) / 0.08;
    else if (u >= T) x = U.stroke * (1 - easeIO((u - T) / HOME));
    if (x > heel && u < T) av.group.position.z = A[2] + side * (x - heel);
    this.setPads(x);
  }
}
