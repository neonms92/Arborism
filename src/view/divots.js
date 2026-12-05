// Divots: the holes wood dug landing hard (sim/divots.js, D209), drawn as patches of torn soil lying on the ground,
// darker toward the middle the deeper the hole went. All of them are one mesh, made again when one is added.

import * as THREE from 'three';
import { groundY } from '../model/terrain.js';

const N = 14;                                  // points round a divot
const LIFT = 0.012;                            // m over the ground
// (colours as picked, sRGB; the vertex colours are linear)
const lin = (r, g, b) => { const c = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace); return [c.r, c.g, c.b]; };
const RIM = lin(0.47, 0.37, 0.24), MID = lin(0.30, 0.21, 0.13), HOLE = lin(0.12, 0.08, 0.05);

export class DivotsView {
  constructor(scene, world) {
    this.world = world;
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide });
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
    const pos = [], col = [], idx = [];
    for (const v of list) {
      const s = Math.sin(v.yaw), c = Math.cos(v.yaw), base = pos.length / 3;
      // deeper holes show more of their dark inside
      const k = Math.min(1, v.d / 0.6), hole = HOLE.map((h, i) => MID[i] + (h - MID[i]) * (0.35 + 0.65 * k));
      const at = (u, w) => { const x = v.p[0] + s * u + c * w, z = v.p[2] + c * u - s * w; pos.push(x, groundY(T, x, z) + LIFT, z); };
      at(0, 0); col.push(...hole);
      for (const [ring, rgb] of [[0.5 + 0.2 * k, MID], [1, RIM]]) {
        for (let i = 0; i < N; i++) {
          const a = (i / N) * Math.PI * 2, jag = ring === 1 ? 0.82 + 0.36 * frac(Math.sin(v.id * 12.9898 + i * 78.233) * 43758.5453) : 1;
          at(Math.cos(a) * v.b * ring * jag, Math.sin(a) * v.a * ring * jag); col.push(...rgb);
        }
      }
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N, i1 = base + 1 + i, j1 = base + 1 + j, i2 = i1 + N, j2 = j1 + N;
        idx.push(base, j1, i1, i1, j1, j2, i1, j2, i2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(idx);
    this.mesh.geometry.dispose(); this.mesh.geometry = g;
    this.mesh.visible = list.length > 0;
  }
}

const frac = (x) => x - Math.floor(x);
