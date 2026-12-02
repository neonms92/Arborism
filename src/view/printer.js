// The bay between the log truck's bed and cab (D167, laid out again in D170; sim/goe.js, shapes in model/loader.js):
// on the passenger side the G.O.E. printer, on the driver's side a stool and a control panel, a wall between them.
// The print is drawn from the host's aux.gp ([s since the button, GOE_PRINT_T, side, slot]):
//   - the arm unfolds from where it rests low by the wall and swings over the plate;
//   - it prints him layer on layer from his feet up, its head going round him (he is clipped at the layer);
//   - done, it folds back down (the host makes the real G.O.E. on the plate then: this one is hidden);
//   - the plate tips up on its outer hinge to 90° and he goes off the side of the truck; it comes back down.

import * as THREE from 'three';
import { TRUCK, GOE_NAME, GOE_COLOR, plateAngle, printMade, radioBox } from '../model/loader.js';
import { Avatar } from './avatar.js';

const _w = new THREE.Vector3(), _m = new THREE.Matrix4();
const H = 1.76 + 0.14;                     // how tall he is printed: his body and the hard hat on top
const APPROACH = 0.5, FOLD = 0.5;          // s: the arm unfolding to the plate, and folding back down
const easeIO = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const IDLE_CUT = -1e4;                     // the clipping plane's height while nothing prints: all of him cut away

export class PrinterView {
  /** Built into the truck's group g, with the truck's materials M. */
  constructor(g, M) {
    const T = TRUCK, parts = [];
    const lam = (c, extra) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...extra });
    const orange = lam(0xe8731c), plateMat = lam(0x2b2e33), red = lam(0xd61f1f), screen = new THREE.MeshBasicMaterial({ color: 0x3fd0a0 });
    const glow = new THREE.MeshBasicMaterial({ color: 0xffa040 });
    const box = (b, mat, par = g) => { const m = new THREE.Mesh(new THREE.BoxGeometry(b.h[0] * 2, b.h[1] * 2, b.h[2] * 2), mat); m.position.set(...b.c); par.add(m); parts.push(m); return m; };
    const cyl = (r, h, at, mat, par = g, seg = 14) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat); m.position.set(...at); par.add(m); parts.push(m); return m; };
    box(T.DECK_P, M.steel); box(T.DECK_D, M.steel);
    box(T.WALL, M.grey);
    box({ c: [T.WALL.c[0], T.WALL.c[1] + T.WALL.h[1], 0], h: [T.WALL.h[0] + 0.02, 0.025, 0.05] }, M.dark);   // its top rail
    // the plate, on a hinge along its outer edge: a pivot group there, the plate hung off it
    const P = T.PRINT_PLATE, [hy, hz] = T.PRINT_HINGE;
    const pivot = this.pivot = new THREE.Group(); pivot.position.set(P.c[0], hy, hz); g.add(pivot);
    const local = (c) => [c[0] - P.c[0], c[1] - hy, c[2] - hz];
    box({ c: local(P.c), h: P.h }, plateMat, pivot);
    const top = P.c[1] + P.h[1] + 0.002;
    for (let i = -3; i <= 3; i++) box({ c: local([P.c[0] + i * P.h[0] / 3.5, top, P.c[2]]), h: [0.004, 0.002, P.h[2] - 0.02] }, M.grey, pivot);
    for (let i = -2; i <= 2; i++) box({ c: local([P.c[0], top, P.c[2] + i * P.h[2] / 2.5]), h: [P.h[0] - 0.02, 0.002, 0.004] }, M.grey, pivot);
    for (const s of [-1, 1]) cyl(0.025, 0.12, [s * (P.h[0] - 0.08), 0, 0], M.dark, pivot).rotation.z = Math.PI / 2;   // hinge knuckles
    // the pedestal, the red print button on its outer face in a yellow rim, a dark band round its top
    const B = T.PRINT_BASE; box(B, orange);
    box({ c: [B.c[0], B.c[1] + B.h[1] - 0.03, B.c[2]], h: [B.h[0] + 0.01, 0.03, B.h[2] + 0.01] }, M.dark);
    cyl(0.085, 0.02, [B.c[0], B.c[1] - 0.02, B.c[2] + B.h[2] + 0.01], M.yellow || orange).rotation.x = Math.PI / 2;
    cyl(0.06, 0.05, [B.c[0], B.c[1] - 0.02, B.c[2] + B.h[2] + 0.025], red).rotation.x = Math.PI / 2;
    // the arm: a turret on the pedestal (turns about y), the upper arm, the forearm, and the print head hanging level
    const S = T.PRINT_SHOULDER, [L1, L2] = T.PRINT_ARM;
    const turret = new THREE.Group(); turret.position.set(...S); g.add(turret);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.12, 16), orange); drum.position.y = -0.04; turret.add(drum); parts.push(drum);
    const upper = new THREE.Group(); turret.add(upper);
    const link = (len, w, par) => { const m = new THREE.Mesh(new THREE.BoxGeometry(len, w, w), orange); m.position.x = len / 2; par.add(m); parts.push(m); return m; };
    const joint = (par, x, r) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.16, 14).rotateX(Math.PI / 2), M.dark); m.position.x = x; par.add(m); parts.push(m); };
    link(L1, 0.11, upper); joint(upper, 0, 0.085);
    const fore = new THREE.Group(); fore.position.x = L1; upper.add(fore);
    link(L2, 0.08, fore); joint(fore, 0, 0.07);
    const head = new THREE.Group(); head.position.x = L2; fore.add(head);
    const hb = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.12), M.dark); hb.position.y = -0.05; head.add(hb); parts.push(hb);
    const noz = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.06, 10).rotateX(Math.PI), M.steel); noz.position.y = -T.PRINT_HEAD + 0.03; head.add(noz); parts.push(noz);
    this.tip = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), glow); this.tip.position.y = -T.PRINT_HEAD; head.add(this.tip);
    this.turret = turret; this.upper = upper; this.fore = fore; this.head = head;
    // the driver's side: a pedestal stool (post, seat, foot ring) facing the control panel at the cab end
    const ST = T.STOOL, deckTop = T.DECK_D.c[1] + T.DECK_D.h[1], post = ST.top - 0.08 - deckTop;
    cyl(0.16, 0.03, [ST.c[0], deckTop + 0.015, ST.c[2]], M.dark, g, 16);
    cyl(ST.r, post, [ST.c[0], deckTop + post / 2, ST.c[2]], M.steel);
    cyl(ST.seat, 0.08, [ST.c[0], ST.top - 0.04, ST.c[2]], M.dark, g, 18);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.012, 6, 18).rotateX(Math.PI / 2), M.steel); ring.position.set(ST.c[0], deckTop + post * 0.45, ST.c[2]); g.add(ring); parts.push(ring);
    const PN = T.PANEL; box(PN, M.dark);
    const face = new THREE.Group(); face.position.set(PN.c[0] - PN.h[0] - 0.005, PN.c[1] + PN.h[1] - 0.2, PN.c[2]); g.add(face);   // its face, toward the stool
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.22), screen); scr.rotation.y = -Math.PI / 2; face.add(scr);
    const btnCols = [0xd61f1f, 0xf2b51c, 0x3f8a2e, 0x2f7fe0];
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 12).rotateZ(Math.PI / 2), lam(btnCols[i]));
      b.position.set(-0.01, -0.2, -0.24 + i * 0.16); face.add(b);
    }
    const stick = cyl(0.012, 0.14, [PN.c[0] - PN.h[0] - 0.08, PN.c[1] - 0.05, PN.c[2]], M.steel); stick.rotation.z = 0.5;
    // the radio boxes on the wall's printer face (D180): a dark case, an antenna off its top, a status light and a
    // screen on its front (+z). Lit and coloured each frame from the world's G.O.E.s (update)
    this.radios = [];
    for (let k = 0; k < T.RADIO.x.length; k++) {
      const R = radioBox(k), front = R.c[2] + R.h[2] + 0.002;
      box(R, M.dark);
      box({ c: [R.c[0], R.c[1] - R.h[1] - 0.01, R.c[2] - 0.01], h: [R.h[0] * 0.6, 0.012, R.h[2] * 0.6] }, M.steel);   // its wall bracket
      cyl(0.006, T.RADIO.ANT, [R.c[0] + R.h[0] * 0.6, R.c[1] + R.h[1] + T.RADIO.ANT / 2, R.c[2] - 0.01], M.dark, g, 6);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), M.dark); knob.position.set(R.c[0] + R.h[0] * 0.6, R.c[1] + R.h[1] + T.RADIO.ANT, R.c[2] - 0.01); g.add(knob);
      const lightMat = new THREE.MeshBasicMaterial({ color: 0x1d2a20 }), screenMat = new THREE.MeshBasicMaterial({ color: 0x101214 });
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), lightMat); light.position.set(R.c[0] - R.h[0] + 0.03, R.c[1] + R.h[1] - 0.03, front); g.add(light);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(R.h[0] * 1.6, R.h[1] * 1.1), screenMat); scr.position.set(R.c[0], R.c[1] - 0.02, front); g.add(scr);
      // its number, in dots under the screen
      for (let i = 0; i <= k; i++) { const d = new THREE.Mesh(new THREE.CircleGeometry(0.006, 6), M.grey); d.position.set(R.c[0] - 0.03 * k / 2 + 0.03 * i, R.c[1] - R.h[1] + 0.018, front); g.add(d); }
      this.radios.push({ lightMat, screenMat, on: null, col: null });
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
    // always drawn, cut away to nothing while idle (IDLE_CUT), so its clipped shaders are built when the truck is
    // first seen, not when the button is pressed (D174)
    this.plane.constant = IDLE_CUT;
    av.group.position.set(...T.PRINT_AT); av.group.rotation.y = Math.PI; g.add(av.group);
    this.g = g; this.t = -1; this.park();
  }

  /** The arm's joint angles [turret yaw, upper arm, forearm from it] that put the wrist at truck-local point W. */
  anglesTo(W) {
    const S = TRUCK.PRINT_SHOULDER, [L1, L2] = TRUCK.PRINT_ARM;
    const dx = W[0] - S[0], dy = W[1] - S[1], dz = W[2] - S[2], d = Math.hypot(dx, dz);
    const D = Math.max(Math.abs(L1 - L2) + 1e-3, Math.min(L1 + L2 - 1e-3, Math.hypot(d, dy)));
    const a1 = Math.atan2(dy, d) + Math.acos((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D));    // elbow up
    const ex = L1 * Math.cos(a1), ey = L1 * Math.sin(a1), a2 = Math.atan2(dy - ey, d - ex);
    return [Math.atan2(-dz, dx), a1, a2 - a1];
  }
  /** Pose the arm at joint angles j, the print head kept hanging level. */
  pose(j) {
    this.turret.rotation.y = j[0]; this.upper.rotation.z = j[1]; this.fore.rotation.z = j[2]; this.head.rotation.z = -(j[1] + j[2]);
  }
  /** Between joint angles a and b, e of the way (the turret the short way round). */
  between(a, b, e) { return [a[0] + wrapA(b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e]; }
  park() { this.pose(TRUCK.PRINT_FOLD); this.pivot.rotation.x = 0; this.tip.visible = false; }
  /** The wrist over the layer at height h above the plate, going round him: where it is at time t. */
  layerAt(t, h) {
    const A = TRUCK.PRINT_AT, top = A[1] - 0.88, a = t * Math.PI * 2 * 1.3;
    const headPart = h > 1.4, rx = headPart ? 0.17 : 0.32, rz = headPart ? 0.17 : 0.15;
    return [A[0] + rx * Math.cos(a), top + h + TRUCK.PRINT_HEAD, A[2] + rz * Math.sin(a)];
  }

  /** Radio boxes (D180): radio k lit while a G.O.E. is on it, its screen his owner's colour (dim gray with nobody
   *  to work for). From the world's players: a G.O.E.'s record carries rd, his radio. */
  radioUpdate(world) {
    const on = this.radios.map(() => null);
    if (world) for (const m of world.players.values()) if (m.bot && m.rd >= 0 && m.rd < on.length) { const o = world.players.get(m.owner); on[m.rd] = o && !o.bot ? o.color : 0x3a3d40; }
    on.forEach((c, k) => {
      const r = this.radios[k]; if (r.col === c) return;
      r.col = c;
      r.lightMat.color.setHex(c === null ? 0x1d2a20 : 0x3cff5a);
      r.screenMat.color.setHex(c === null ? 0x101214 : c);
    });
  }

  /** gp: the host's aux.gp, or 0 with no print under way. world: for the radio boxes. */
  update(dt, gp, world) {
    this.radioUpdate(world);
    if (!gp) {
      if (this.t >= 0) { this.t = -1; this.plane.constant = IDLE_CUT; this.park(); }
      return;
    }
    const [t, T] = gp;
    if (this.t < 0 || Math.abs(this.t - t) > 0.25) this.t = t; else this.t += dt;
    const u = this.t, pStart = APPROACH, pEnd = printMade(T), A = TRUCK.PRINT_AT, F = TRUCK.PRINT_FOLD;
    const k = Math.max(0, Math.min(1, (u - pStart) / Math.max(0.1, pEnd - pStart)));
    // the arm: unfolds, prints, folds back down
    this.tip.visible = u >= pStart && u < pEnd;
    if (u < pStart) this.pose(this.between(F, this.anglesTo(this.layerAt(pStart, 0)), easeIO(u / APPROACH)));
    else if (u < pEnd) this.pose(this.anglesTo(this.layerAt(u, k * H)));
    else this.pose(this.between(this.anglesTo(this.layerAt(pEnd, H)), F, easeIO((u - pEnd) / FOLD)));
    // him, printed up to the layer, until the host's real one stands there
    this.g.updateMatrixWorld();
    _w.set(0, A[1] - 0.88 + k * H, 0).applyMatrix4(_m.copy(this.g.matrixWorld));
    this.plane.constant = u < pEnd ? _w.y : IDLE_CUT;
    // the plate tips him off (the host's plate does the pushing; this is where it is drawn)
    this.pivot.rotation.x = plateAngle(u, T);
  }
}
