// Divots: the marks wood digs landing hard (sim/divots.js, D209, D218), drawn as patches of bare dirt lying on the
// ground, each a dulled teardrop: a round head where the wood struck, narrowing to a blunt tip the way the strike
// went. One flat colour, the uprooted stump's dirt (view/loader.js), however hard the blow. All of them are one mesh,
// made again when one is added.

import * as THREE from 'three';
import { groundY } from '../model/terrain.js';
import { DIRT_CLOD } from '../config.js';

const N = 12;                                  // points round each end of a divot
const LIFT = 0.012;                            // m over the ground
const TIP = 0.35;                              // the tip's radius, share of the head's

/** Outline of a dulled teardrop, head circle radius a at the origin, tip circle reaching b ahead: [[u (ahead), w (across)]]. */
export function teardrop(a, b) {
  const t = TIP * a, D = Math.max(b - t, 1e-3), be = Math.asin(Math.min(0.99, (a - t) / D)), out = [];
  for (let i = 0; i <= N; i++) { const q = Math.PI / 2 + be + (i / N) * (Math.PI - 2 * be); out.push([Math.cos(q) * a, Math.sin(q) * a]); }
  for (let i = 0; i <= N; i++) { const q = 1.5 * Math.PI - be + (i / N) * (Math.PI + 2 * be); out.push([D + Math.cos(q) * t, Math.sin(q) * t]); }
  return out;
}

export class DivotsView {
  constructor(scene, world) {
    this.world = world;
    this.mat = new THREE.MeshLambertMaterial({ color: DIRT_CLOD[2], polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.dirty = true;
  }

  onEvent(ev) {
    if (ev.t === 'divot' || ev.t === 'load' || ev.t === 'terrain' || ev.t === 'pavers') this.dirty = true;
  }

  update() {
    if (!this.dirty) return;
    this.dirty = false;
    const list = this.world.divots, T = this.world.terrain;
    const pos = [], idx = [];
    for (const v of list) {
      if (!(v.a > 0)) continue;
      const s = Math.sin(v.yaw), c = Math.cos(v.yaw), base = pos.length / 3, rim = teardrop(v.a, v.b), n = rim.length;
      const mid = (v.b - TIP * v.a) * 0.4;   // the fan's centre, a little ahead of the head's
      const at = (u, w) => { const x = v.p[0] + s * u + c * w, z = v.p[2] + c * u - s * w; pos.push(x, groundY(T, x, z) + LIFT, z); };
      at(mid, 0);
      for (const [u, w] of rim) at(mid + (u - mid) * 0.5, w * 0.5);   // an inner ring, so the patch follows the ground
      for (const [u, w] of rim) at(u, w);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, i1 = base + 1 + i, j1 = base + 1 + j, i2 = i1 + n, j2 = j1 + n;
        idx.push(base, i1, j1, i1, j2, j1, i1, i2, j2);   // (wound counter-clockwise seen from above: its face is up, lit as the ground is)
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(idx);
    this.mesh.geometry.dispose(); this.mesh.geometry = g;
    this.mesh.visible = list.length > 0;
  }
}
