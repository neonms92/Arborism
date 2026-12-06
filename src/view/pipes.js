// Buried utilities (D218), what shows of them above ground: water meter lids in the lawns, gas meters on the house
// fronts, yard flags, the flame out of a broken gas line, and the metal detector in its holder's hand, its coil
// glowing the stronger the signal under it. The pipes themselves are never drawn: they are under the ground. A broken
// water line's fountain is drawn with the hydrants' (view/water.js).

import * as THREE from 'three';
import { groundY } from '../model/terrain.js';
import { isWater, flameH, flameR, signalAt, ringAt, FLAG } from '../model/pipes.js';

const FLAG_COL = { w: 0x2a6fe0, g: 0xf0d020, x: 0xf2f2f2 };
const COIL_R = 0.14;

export class PipesView {
  constructor(scene, view, world) {
    this.view = view; this.world = world;
    this.group = new THREE.Group(); scene.add(this.group);
    this.fixed = new THREE.Group(); this.group.add(this.fixed);     // lids and meters, made again on 'pipes' / 'load'
    this.flags = new Map();       // flag id -> mesh group
    this.flames = new Map();      // pipe id -> {g, outer, inner, light}
    this.dirty = true;
    const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o });
    this.M = {
      lid: lam(0x3a3f38), lidRim: lam(0x24272a), meter: lam(0x9aa0a4), dial: lam(0xe8e8e0), pipe: lam(0x6a6a5a), wire: lam(0x3a3a3a),
      shaft: lam(0x2b2b2b), coil: lam(0x202020, { emissive: 0x30ff60, emissiveIntensity: 0 }), box: lam(0xe8b81c),
      outer: new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
      inner: new THREE.MeshBasicMaterial({ color: 0xfff0a0, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }),
      flag: Object.fromEntries(Object.entries(FLAG_COL).map(([k, c]) => [k, lam(c, { side: THREE.DoubleSide })])),
    };
    this.flameGeo = new THREE.ConeGeometry(1, 1, 14, 1, true).translate(0, 0.5, 0);
    // the detector: a shaft from the hand down to a flat coil on the ground, a box on the shaft
    const det = new THREE.Group();
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 6).translate(0, 0.5, 0), this.M.shaft);
    this.coil = new THREE.Mesh(new THREE.TorusGeometry(COIL_R, 0.018, 6, 20).rotateX(Math.PI / 2), this.M.coil);
    this.detBox = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.14), this.M.box);
    det.add(this.shaft, this.coil, this.detBox); det.visible = false;
    this.det = det; this.group.add(det);
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._up = new THREE.Vector3(0, 1, 0);
  }

  onEvent(ev) {
    if (ev.t === 'pipes' || ev.t === 'load' || ev.t === 'reset' || ev.t === 'terrain') this.dirty = true;
  }

  build() {
    for (const o of [...this.fixed.children]) { this.fixed.remove(o); o.traverse((x) => x.geometry && x.geometry.dispose()); }
    const P = this.world.pipes, T = this.world.terrain;
    for (const [x, z] of P.lids) {                 // a water meter lid, flush with the lawn
      const y = groundY(T, x, z), m = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 18), this.M.lid);
      m.position.set(x, y + 0.01, z);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.015, 4, 18).rotateX(Math.PI / 2), this.M.lidRim); rim.position.set(x, y + 0.025, z);
      m.receiveShadow = true; this.fixed.add(m, rim);
    }
    for (const [x, y, z, yaw] of P.meters) {       // a gas meter on the house front: a pipe up out of the ground into a grey box
      const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = yaw;
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.34, 0.18), this.M.meter); box.position.set(0, 0.95, 0.02);
      const dial = new THREE.Mesh(new THREE.CircleGeometry(0.06, 14), this.M.dial); dial.position.set(0, 1.0, 0.115);
      const up = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.78, 8), this.M.pipe); up.position.set(0.09, 0.39, 0.05);
      const reg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 10).rotateZ(Math.PI / 2), this.M.pipe); reg.position.set(-0.05, 0.72, 0.06);
      for (const m of [box, up, reg]) m.castShadow = true;
      g.add(box, dial, up, reg); this.fixed.add(g);
    }
  }

  flagMesh(c) {
    const g = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(FLAG.R, FLAG.R, FLAG.H, 4).translate(0, FLAG.H / 2, 0), this.M.wire);
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(FLAG.W * 1.3, FLAG.W).translate(FLAG.W * 0.65, FLAG.H - FLAG.W / 2, 0), this.M.flag[c] || this.M.flag.x);
    g.add(stem, cloth);
    return g;
  }

  /** aux: the latest aux packet (pp.j: gas flames and how far their valves are open). */
  update(dt, aux) {
    if (this.dirty) { this.dirty = false; this.build(); }
    const P = this.world.pipes, T = this.world.terrain;
    // flags
    const seen = new Set();
    for (const f of P.flags) {
      seen.add(f.id);
      if (this.flags.has(f.id)) continue;
      const m = this.flagMesh(f.c); m.position.fromArray(f.p); m.rotation.y = (f.id * 2.399) % (2 * Math.PI);
      this.group.add(m); this.flags.set(f.id, m);
    }
    for (const [id, m] of [...this.flags]) if (!seen.has(id)) { this.group.remove(m); m.traverse((x) => x.geometry && x.geometry.dispose()); this.flags.delete(id); }
    // gas flames out of broken gas lines
    const open = new Map(((aux && aux.pp && aux.pp.j) || []).map(([id, g]) => [id, g])), lit = new Set(), now = performance.now() / 1000;
    let lights = 0;
    for (const p of P.list) {
      if (!p.f || isWater(p.k) || !p.x) continue;
      lit.add(p.id);
      let e = this.flames.get(p.id);
      if (!e) {
        const g = new THREE.Group(), outer = new THREE.Mesh(this.flameGeo, this.M.outer), inner = new THREE.Mesh(this.flameGeo, this.M.inner);
        g.add(outer, inner); g.position.fromArray(p.x); this.group.add(g);
        e = { g, outer, inner, light: null }; this.flames.set(p.id, e);
      }
      const v = open.has(p.id) ? open.get(p.id) : 1, H = Math.max(0.05, flameH(p) * v), R = flameR(p) * (0.4 + 0.6 * v);
      const fl = 1 + 0.12 * Math.sin(now * 23 + p.id) + 0.08 * Math.sin(now * 37 + 2 * p.id);
      e.outer.scale.set(R * fl, H * fl, R * fl);
      e.inner.scale.set(R * 0.5, H * 0.6 * (2 - fl), R * 0.5);
      if (lights < 3) {                            // (a few lights at most: each costs every lit material a pass)
        if (!e.light) { e.light = new THREE.PointLight(0xff8a30, 0, 0, 2); e.light.position.y = 1; e.g.add(e.light); }
        e.light.intensity = 40 * v * fl * (p.k === 'gm' ? 3 : 1); e.light.distance = 6 + 3 * H; lights++;
      } else if (e.light) e.light.intensity = 0;
    }
    for (const [id, e] of [...this.flames]) if (!lit.has(id)) { this.group.remove(e.g); if (e.light) e.light.dispose(); this.flames.delete(id); }
    // the metal detector in its holder's hand
    const a = P.det >= 0 && aux ? aux.pl.find((q) => q.id === P.det) : null, pm = a ? this.view.players.get(a.id) : null;
    this.det.visible = !!(a && pm && a.inj !== 3);
    if (this.det.visible) {
      const gp = pm.group.position, at = ringAt([gp.x, gp.z], a.yaw), gy = groundY(T, at[0], at[1]);
      const c = this._a.set(at[0], gy + 0.06, at[1]), hand = this.view.waterView.hand(a.id, false, this._b) || this._b.copy(gp);
      this.coil.position.copy(c); this.coil.rotation.set(0, a.yaw, 0);
      const d = hand.clone().sub(c), L = d.length();
      this.shaft.position.copy(c); this.shaft.scale.set(1, L, 1); this.shaft.quaternion.setFromUnitVectors(this._up, d.normalize());
      this.detBox.position.copy(c).addScaledVector(d, L * 0.75); this.detBox.quaternion.copy(this.shaft.quaternion);
      const s = signalAt(P, at[0], at[1]).s;
      this.M.coil.emissiveIntensity = s * s * (0.7 + 0.3 * Math.sin(now * (6 + 20 * s)));
    }
  }
}
