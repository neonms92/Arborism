// Draws the ground (model/terrain.js): one mesh over the same grid and the
// same two triangles per cell as the heightfield collider, so what is drawn
// is what things stand on. Grass on gentle ground, bare earth on steep
// slopes and ledge faces, asphalt on streets with a dashed centre line.
// Flat ground (world.terrain null) is a plain disc.
// The grid is drawn as CHUNK x CHUNK cell tiles, so the ground behind the camera and off the sides of the
// view is not drawn at all (one mesh was every cell, every frame: 320 000 triangles on the default 200 m, D208).

import * as THREE from 'three';

const GRASS = [0.36, 0.54, 0.28], GRASS2 = [0.42, 0.58, 0.3], EARTH = [0.45, 0.36, 0.25];
const ASPHALT = [0.2, 0.2, 0.21], ASPHALT2 = [0.26, 0.26, 0.27], LINE = [0.78, 0.66, 0.24];   // street surface, its centre line
const STEEP0 = 0.45, STEEP1 = 0.75;         // rad: grass gives way to earth between these slopes
const CHUNK = 50;                           // cells along a side of one drawn tile of ground

export class TerrainView {
  constructor(scene, world) {
    this.scene = scene; this.world = world;
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.flatMat = new THREE.MeshLambertMaterial({ color: 0x5d8a48 });
    this.mesh = null;          // a group of tiles (or the disc)
    this.build();
  }

  onEvent(ev) { if (ev.t === 'terrain' || ev.t === 'load') this.build(); }

  build() {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.traverse((o) => o.geometry?.dispose()); }
    const t = this.world.terrain;
    if (t) {
      this.mesh = new THREE.Group();
      for (const g of tiles(gridGeo(t), t.n)) { const m = new THREE.Mesh(g, this.mat); m.receiveShadow = true; this.mesh.add(m); }
    } else {
      this.mesh = new THREE.Mesh(new THREE.CircleGeometry(150, 48).rotateX(-Math.PI / 2), this.flatMat);
      this.mesh.receiveShadow = true;
    }
    this.scene.add(this.mesh);
  }
}

/**
 * The whole grid cut into CHUNK-cell tiles. Each tile copies its vertices' positions, colours and normals out
 * of the whole (normals made on the whole, so no seam shows where two tiles meet) and keeps the same triangles.
 */
function tiles(whole, n) {
  const N = n + 1, P = whole.attributes.position.array, C = whole.attributes.color.array, Nn = whole.attributes.normal.array, out = [];
  for (let i0 = 0; i0 < n; i0 += CHUNK) for (let j0 = 0; j0 < n; j0 += CHUNK) {
    const ni = Math.min(CHUNK, n - i0), nj = Math.min(CHUNK, n - j0), M = nj + 1;
    const pos = new Float32Array((ni + 1) * M * 3), col = new Float32Array(pos.length), nor = new Float32Array(pos.length);
    for (let i = 0; i <= ni; i++) {
      const from = ((i0 + i) * N + j0) * 3, to = i * M * 3, len = M * 3;
      pos.set(P.subarray(from, from + len), to); col.set(C.subarray(from, from + len), to); nor.set(Nn.subarray(from, from + len), to);
    }
    const idx = new (M * (ni + 1) > 65535 ? Uint32Array : Uint16Array)(ni * nj * 6);
    let w = 0;
    for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) {
      const a = i * M + j, b = a + 1, d = a + M, e = d + 1;   // the same split and winding as gridGeo
      idx[w++] = a; idx[w++] = d; idx[w++] = b;
      idx[w++] = e; idx[w++] = b; idx[w++] = d;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    out.push(g);
  }
  whole.dispose();
  return out;
}

function gridGeo(t) {
  const n = t.n, c = t.cell, h0 = -t.half, N = n + 1;
  const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3), idx = new Uint32Array(n * n * 6);
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    const k = (i * N + j) * 3, x = h0 + j * c, z = h0 + i * c;
    pos[k] = x; pos[k + 1] = t.at(i, j); pos[k + 2] = z;
    // steepness from the neighbouring heights (central differences)
    const dx = (t.at(i, j + 1) - t.at(i, j - 1)) / (2 * c), dz = (t.at(i + 1, j) - t.at(i - 1, j)) / (2 * c);
    const s = Math.atan(Math.hypot(dx, dz)), e = Math.min(1, Math.max(0, (s - STEEP0) / (STEEP1 - STEEP0)));
    const v = (Math.imul(i * 7919 + 13, j * 104729 + 7) >>> 0) / 4294967296, g = v * 0.6;   // a little speckle in the grass
    if (t.streetAt(x, z)) {
      // asphalt; the centre line is the grid row nearest the middle, dashed 3 m on, 3 m off
      const st = t.streets.find((q) => z >= q.z0 && z <= q.z1), zm = (st.z0 + st.z1) / 2;
      const line = Math.abs(z - zm) < c / 2 && ((x + 300) % 6) < 3;
      for (let a = 0; a < 3; a++) col[k + a] = line ? LINE[a] : ASPHALT[a] + (ASPHALT2[a] - ASPHALT[a]) * v;
      continue;
    }
    for (let a = 0; a < 3; a++) col[k + a] = (GRASS[a] + (GRASS2[a] - GRASS[a]) * g) * (1 - e) + EARTH[a] * e;
  }
  let w = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const a = i * N + j, b = a + 1, d = a + N, e = d + 1;      // a (x0,z0), b (x1,z0), d (x0,z1), e (x1,z1)
    // the collider's split: (a, b, d) and (e, d, b), wound counter-clockwise seen from above
    idx[w++] = a; idx[w++] = d; idx[w++] = b;
    idx[w++] = e; idx[w++] = b; idx[w++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
