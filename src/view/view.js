// Three.js view. Builds meshes from the world model, poses them from a
// transform source (the sim on the host, the interpolator on clients).
// No game rules in here. See docs/DESIGN.md 1.1.
//
// Wood is drawn twice, both from the fibre bundles:
//  * fibres - one box per fibre (two where the saw has parted it), coloured by
//    load when CFG.STRESS_COLORS: woody yellow = none, red = compression (to
//    crushing), blue = tension (to breaking), green = being bent over in a
//    live bundle, dark = snapped;
//  * bark - a skin of panels, each owned by the outermost fibre behind it and
//    drawn only where that fibre still is. So a kerf is a slot in the bark, a
//    notch is a missing wedge, and a stump ends where its fibres end.
// CFG.BARK_OPACITY blends between them (the Tab menu).

import { touchFirst } from '../touch.js';
import * as THREE from 'three';
import { segAxis, segLen, segParam, segRadius, lanyardLoop, playerName } from '../model/world.js';
import { routeSpan, pushOut, nearObstacles } from '../model/ropepath.js';
import { bundleBasis, layout, CUT } from '../model/fibres.js';
import { fibreSpans } from '../model/bark.js';
import { hasTails, tailGeom } from '../model/grain.js';
import { Flex, frameApply } from '../model/flex.js';
import { CFG, MODE, INJ } from '../config.js';
import { PaverView } from './pavers.js';
import { Sky } from './sky.js';
import { TerrainView } from './terrain.js';
import { groundY } from '../model/terrain.js';
import { ChipperView, saladGeometry } from './chipper.js';
import { BinView } from './bin.js';
import { LoaderView } from './loader.js';
import { BuildsView } from './builds.js';
import { SHAPE } from '../model/chipper.js';
import { woodInto, fibreWidth, barkMaterial, cutFaces, faceMaterial } from './wood.js';
import { StandsView } from './stands.js';
import { LinesView } from './lines.js';
import { ZonesView } from './zones.js';
import { LampsView } from './lamps.js';
import { WeedsView } from './weeds.js';
import { Avatar, PLAYER_COLORS } from './avatar.js';
import { GOE_NAME, GOE_COLOR } from '../model/loader.js';
import { DroneView } from './drone.js';
import { WaterView } from './water.js';
import { DivotsView } from './divots.js';
import { PipesView } from './pipes.js';

const Y = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4(), _c = new THREE.Color();
const _q2 = new THREE.Quaternion(), _e0 = [0, 0, 0], _e1 = [0, 0, 0];
const _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion();
const NEUTRAL = [0.86, 0.69, 0.33], RED = [0.92, 0.08, 0.06], BLUE = [0.08, 0.25, 0.98], GREEN = [0.1, 0.85, 0.2], DEAD = [0.3, 0.22, 0.14];

// Bark this solid hides what is behind it (it also writes depth from 0.95, applySettings).
const hidesWhole = () => CFG.BARK_OPACITY >= 0.99;

// A bundle with every fibre there end to end: nothing cut, nothing trimmed by a split.
function whole(s) {
  const f = s.f; if (f.ncut > 0 || f.sk) return false;
  if (f.lo) { const L = segLen(s) - 1e-4; for (let i = 0; i < f.n; i++) if (f.lo[i] > 1e-4 || f.hi[i] < L) return false; }
  return true;
}

/**
 * Ids of the segments whose fibres solid bark hides completely: the bundle is whole, so the bark round it is
 * whole too; its base is shut by the wood it grows from (a parent in the piece), or by the ground under a standing trunk; its top is shut by the stem
 * carrying on from it (a child starting where it ends); and those neighbours are whole as well, so no kerf or
 * break next door looks into it. Twig tips and the ends of pieces stay drawn: the bark is open there.
 */
function sealed(segs, world) {
  const ok = new Map(), out = new Set();
  for (const s of segs) ok.set(s.id, whole(s));
  for (const s of segs) {
    if (!ok.get(s.id)) continue;
    const rooted = s.parent < 0 && world.pieces.get(s.piece)?.fixed;     // the standing trunk's foot is in the ground
    if (!rooted && !ok.get(s.parent)) continue;                      // a parent elsewhere (or none) is not in the map
    let top = false, near = true;
    for (const k of world.kids(s.id)) {
      const c = world.segs.get(k); if (!c || c.piece !== s.piece) continue;
      if (Math.abs(c.a[0] - s.b[0]) + Math.abs(c.a[1] - s.b[1]) + Math.abs(c.a[2] - s.b[2]) < 1e-4) { top = true; if (!ok.get(k)) near = false; }
    }
    if (top && near) out.add(s.id);
  }
  return out;
}

const _fpTilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, 0, -0.25));   // the salad in your hand, tipped toward you

export class View {
  constructor(canvas, world) {
    this.world = world;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.localClippingEnabled = true;   // the G.O.E. printer cuts its print off at the layer (view/printer.js)
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9fc4e0);
    this.fog = new THREE.Fog(0x9fc4e0, 40, 140);   // the sky's colour, so fully fogged ground meets the sky with no seam
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 300);
    this.drawDist = CFG.DRAW_DIST;   // m, now: CFG.DRAW_DIST, or further for a drone's preset view (adaptDraw)
    this.camera.position.set(6, 3, 9); this.camera.lookAt(0, 4, 0);

    const hemi = new THREE.HemisphereLight(0xdfeeff, 0x4a5a3a, 1.2);
    const sun = new THREE.DirectionalLight(0xfff2d8, 2.0);   // the sun by day, the moon by night (sky.js)
    sun.position.set(14, 26, 10); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 70 });
    this.scene.add(hemi, sun);
    this.sky = new Sky(this.scene, hemi, sun);

    this.terrainView = new TerrainView(this.scene, world);  // the ground: hills and ledges, or flat
    this.paverView = new PaverView(this.scene, world);   // concrete pavers round the tree, and their cracks
    this.divotsView = new DivotsView(this.scene, world); // holes wood dug landing hard (D209)
    this.chipperView = new ChipperView(this.scene, world);   // the wood chipper and its chip piles
    this.binView = new BinView(this.scene, world);           // the chip bins
    this.loaderView = new LoaderView(this.scene, world);     // the grapple loader and the log truck
    this.buildsView = new BuildsView(this.scene, world);     // the shed, whole or in pieces
    this.weedsView = new WeedsView(this.scene, world);       // long grass at the foot of fences, buildings and trunks
    this.linesView = new LinesView(this.scene, world, this);       // power lines, and the flash when one snaps
    this.zonesView = new ZonesView(this.scene);                     // rings where fibre zones form, kerf debug labels (D159)
    this.lampsView = new LampsView(this.scene, world, this);       // streetlights, porch lights and windows at night
    this.pipesView = new PipesView(this.scene, this, world);     // buried utilities: lids, meters, flags, gas flames, the metal detector (D218)
    this.waterView = new WaterView(this.scene, this, world);     // tether ropes, water bags, the spigot and its hose (D187)
    this.droneView = new DroneView(this.scene, this);              // camera drones in the air, and buildings faded out of a drone's preset view
    // flying your drone (main.js sets these from src/drone.js): the camera's pose {p, yaw, pitch, fov} or null,
    // the buildings to fade, and how far the view must reach (a preset view looks from far off)
    this.droneCam = null; this.droneGhost = null; this.drawNeed = 0;

    this.barkMat = barkMaterial({ transparent: true });
    this.leafMat = new THREE.MeshLambertMaterial({ color: 0x3f7d3a, flatShading: true, transparent: true });
    this.standsView = new StandsView(this.scene, world, this.leafMat);   // the other trees in the yards, until they come to life
    this.fibreMat = new THREE.MeshLambertMaterial({ color: 0xffffff });   // lit like the bark: dark at night, seen by headlamp (D84)
    this.fibreGeo = new THREE.BoxGeometry(1, 1, 1);
    this.faceMat = faceMaterial();       // end grain where wood has been cut: rings and knots (D164)
    this.ropeMat = new THREE.MeshLambertMaterial({ color: 0xf2e9d0, flatShading: true });
    this.lanyardMat = new THREE.MeshLambertMaterial({ color: 0xffd21a, flatShading: true });
    this.flex = new Flex(world);   // bending, from the stress planes in aux (clients; the host hands over the sim's own)
    this.pieces = new Map();      // piece id -> {group, bark, leaves, fibres, segStart, ...}
    this.players = new Map();     // player id -> {group, saw, lanyard}
    this.lastAuxTick = -1;

    this.ropeMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.ropeMat);
    this.ropeMesh.frustumCulled = false; this.ropeMesh.castShadow = true; this.scene.add(this.ropeMesh);
    // the block, its friction device, its sling and the tie on the branch (knot and hitch) wear the shirt colour of whoever set the block (rope.by); the rope stays rope-coloured
    this.gearMat = new THREE.MeshLambertMaterial({ color: 0xf0c020, flatShading: true }); this.gearBy = undefined;
    this.blockMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.12), this.gearMat);
    this.deviceMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.35, 6), this.gearMat);
    this.knotMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.05), this.gearMat);
    // the block's sling and the knot's hitch: loops of rope round the wood they hang on (D125)
    this.slingMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.gearMat); this.slingMesh.frustumCulled = false;
    this.hitchMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.gearMat); this.hitchMesh.frustumCulled = false;
    this.scene.add(this.blockMesh, this.deviceMesh, this.knotMesh, this.slingMesh, this.hitchMesh);
    this.ropeTail = [];

    world.on((ev, info) => this.onEvent(ev, info));
    window.addEventListener('resize', () => this.resize()); this.resize();
    this.applySettings();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** Re-read the view settings in CFG (called at start and whenever the menu changes one). */
  applySettings() {
    const bo = CFG.BARK_OPACITY;
    this.barkMat.opacity = bo; this.barkMat.depthWrite = bo > 0.95;
    this.leafMat.opacity = CFG.LEAF_OPACITY; this.leafMat.depthWrite = CFG.LEAF_OPACITY > 0.95;
    { const g = `${CFG.PAVER_GRAVEL},${CFG.DRIVE_GRAVEL},${CFG.STREET_GRAVEL}`; if (this.paverView.gravel !== g) { this.paverView.gravel = g; this.paverView.refresh(); } }
    for (const p of this.pieces.values()) { p.bark.visible = bo > 0.01; p.leaves.visible = CFG.LEAF_OPACITY > 0.01; p.fibres.visible = CFG.SHOW_FIBRES; }
    // solid bark hides whole bundles, see-through bark shows them: crossing over redraws the fibres
    if (this.hideWhole !== hidesWhole()) { this.hideWhole = hidesWhole(); for (const [id, p] of this.pieces) { this.buildFibres(p, this.world.segsOf(id)); p.ver = -1; } }
    this.lastAuxTick = -1; this.painted = false;
  }

  // ---- model -> meshes ----
  onEvent(ev, info) {
    this.terrainView.onEvent(ev);
    this.paverView.onEvent(ev);
    this.divotsView.onEvent(ev);
    this.chipperView.onEvent(ev);
    this.binView.onEvent(ev);
    this.loaderView.onEvent(ev);
    this.buildsView.onEvent(ev);
    this.standsView.onEvent(ev);
    this.linesView.onEvent(ev);
    this.zonesView.onEvent(ev);
    this.droneView.onEvent(ev);
    this.lampsView.onEvent(ev);
    this.weedsView.onEvent(ev);
    this.waterView.onEvent(ev);
    this.pipesView.onEvent(ev);
    switch (ev.t) {
      case 'reset':
        for (const id of [...this.pieces.keys()]) this.dropPiece(id);
        this.flex.clear();
        break;
      case 'load':
        for (const id of [...this.pieces.keys()]) this.dropPiece(id);
        for (const id of this.world.pieces.keys()) this.buildPiece(id);
        break;
      case 'tree': case 'roots': this.buildPiece(ev.piece); break;
      case 'split': {
        if (!info.moved) break;
        const old = this.pieces.get(info.oldPiece), fr = this.flexNow && (ev.at > 0 ? this.flexNow.at(ev.seg, ev.at) : this.flexNow.joint(ev.seg));
        this.flex.release(info.moved, fr);
        this.buildPiece(info.oldPiece);
        const np = this.buildPiece(ev.newPiece);
        if (old) {
          np.group.position.copy(old.group.position); np.group.quaternion.copy(old.group.quaternion);
          if (fr) {         // ...bent as its root segment was, until the first snapshot of the new body arrives
            np.group.position.add(_v.set(fr.t[0], fr.t[1], fr.t[2]).applyQuaternion(old.group.quaternion));
            np.group.quaternion.multiply(_q.set(fr.q[0], fr.q[1], fr.q[2], fr.q[3]));
          }
        }
        break;
      }
      case 'rejoin':
        if (!info.moved) break;
        for (const id of info.moved) this.flex.drop(id);
        this.dropPiece(ev.piece); this.buildPiece(ev.into);
        break;
      case 'cut': case 'kerf': case 'tail': case 'divide': case 'rip': { const s = this.world.segs.get(ev.seg); if (s) this.buildPiece(s.piece); break; }
      case 'rmpiece': case 'haul': this.dropPiece(ev.piece); break;
      case 'chip':
        for (const id of info.touched || []) { if (this.world.pieces.has(id)) this.buildPiece(id); else this.dropPiece(id); }
        break;
    }
  }

  dropPiece(id) {
    const p = this.pieces.get(id); if (!p) return;
    this.scene.remove(p.group);
    p.bark.geometry.dispose(); p.leaves.geometry.dispose(); p.fibres.dispose(); if (p.faces) p.faces.geometry.dispose();
    this.pieces.delete(id);
  }

  buildPiece(id) {
    let p = this.pieces.get(id);
    if (!p) {
      const group = new THREE.Group();
      const bark = new THREE.Mesh(new THREE.BufferGeometry(), this.barkMat);
      const leaves = new THREE.Mesh(new THREE.BufferGeometry(), this.leafMat);
      bark.castShadow = leaves.castShadow = true; bark.receiveShadow = true;
      group.add(bark, leaves); this.scene.add(group);
      p = { group, bark, leaves, fibres: null };
      this.pieces.set(id, p);
    }
    const segs = this.world.segsOf(id);
    const { pos, col, nrm, grn, lpos, barkSpan, leafSeg } = woodInto(segs, this.world.mark, 0, p.woodCache || (p.woodCache = {}));
    const set = (mesh, arr, colors, normals, grain) => {
      mesh.geometry.dispose();
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      if (normals) g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3)); else g.computeVertexNormals();
      if (grain) g.setAttribute('grain', new THREE.Float32BufferAttribute(grain, 2));
      g.computeBoundingSphere();
      mesh.geometry = g;
    };
    set(p.bark, pos, col, nrm, grn); set(p.leaves, lpos, null);
    p.barkBase = Float32Array.from(pos); p.leafBase = Float32Array.from(lpos); p.barkSpan = barkSpan; p.leafSeg = leafSeg; p.ver = -1; p.bent = false;
    this.buildFibres(p, segs);
    p.bark.visible = CFG.BARK_OPACITY > 0.01; p.leaves.visible = CFG.LEAF_OPACITY > 0.01;
    this.lastAuxTick = -1; this.painted = false;
    return p;
  }

  // One box per fibre (two where the saw has parted it). Instances are grouped by segment.
  // Under solid bark, a bundle that is whole and shut in on both ends cannot be seen, so it is not drawn (sealed).
  buildFibres(p, segs) {
    this.buildFaces(p, segs);
    if (p.fibres) { p.group.remove(p.fibres); p.fibres.dispose(); }
    if (hidesWhole()) { const shut = sealed(segs, this.world); segs = segs.filter((s) => !shut.has(s.id)); }
    // grain at branch unions (D199): a branch's fibres run on down into its parent as tails, and the parent's fibres
    // part round the branch's knot. Which segments carry which swerve: {ex, ey: the branch's way out across this
    // segment (its own u, v), rb: how wide the knot is, cot: how far up the branch climbs per m out, z: the union's
    // height on this segment}
    const W = this.world, swerve = new Map(), tails = new Map();
    for (const s of segs) {
      if (!hasTails(W, s)) continue;
      const T = tailGeom(W, s); if (T) tails.set(s.id, T);
      const P = W.segs.get(s.parent), sa = segAxis(s);
      for (const [H, zh] of [[P, segLen(P)], [W.segs.get(W.stemNext(P.id)), 0]]) {
        if (!H || H.piece !== s.piece) continue;
        const ha = segAxis(H), { u, v } = bundleBasis(ha), c = sa[0] * ha[0] + sa[1] * ha[1] + sa[2] * ha[2];
        const d = [sa[0] - ha[0] * c, sa[1] - ha[1] * c, sa[2] - ha[2] * c], dl = Math.hypot(d[0], d[1], d[2]);
        if (dl < 0.2) continue;
        let l = swerve.get(H.id); if (!l) swerve.set(H.id, l = []);
        l.push({ ex: (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / dl, ey: (d[0] * v[0] + d[1] * v[1] + d[2] * v[2]) / dl, rb: s.r0 * 1.1, cot: c / dl, z: zh });
      }
    }
    let cap = 0;
    for (const s of segs) { cap += s.f.n + s.f.ncut; if (swerve.has(s.id)) cap += s.f.n * 10; const T = tails.get(s.id); if (T) cap += s.f.n * T.K; }
    const mesh = new THREE.InstancedMesh(this.fibreGeo, this.fibreMat, Math.max(1, cap));
    mesh.frustumCulled = false;
    const info = [];              // per instance: [seg, fibre index]
    const ends = [];              // per instance: its two ends (unbent, piece-local), where along the segment they are, its width
    let k = 0;
    for (const s of segs) {
      const f = s.f, Ly = layout(f.N, f.G), L = segLen(s), ax = segAxis(s), { u, v } = bundleBasis(ax);
      // box Y runs along the grain. (v, axis, u) is right-handed; (u, axis, v) is a mirror and is NOT a rotation.
      _bx.set(v[0], v[1], v[2]); _by.set(ax[0], ax[1], ax[2]); _bz.set(u[0], u[1], u[2]);
      _m.makeBasis(_bx, _by, _bz); _q.setFromRotationMatrix(_m);
      const fw = fibreWidth(s);
      const part = (i, z0, z1) => {
        if (z1 - z0 < 0.004) return;
        const zm = (z0 + z1) / 2, R = s.r0 + (s.r1 - s.r0) * Math.min(1, Math.max(0, zm / L)), h = fw;
        const x = Ly.X[i] * R, y = Ly.Y[i] * R;
        _v.set(s.a[0] + ax[0] * zm + u[0] * x + v[0] * y, s.a[1] + ax[1] * zm + u[1] * x + v[1] * y, s.a[2] + ax[2] * zm + u[2] * x + v[2] * y);
        // fibres converge with the stem's taper, exactly as the physics has them (base at X*r0, tip at X*r1)
        const k2 = (s.r1 - s.r0) / L, ox = Ly.X[i] * k2, oy = Ly.Y[i] * k2;
        _w.set(ax[0] + u[0] * ox + v[0] * oy, ax[1] + u[1] * ox + v[1] * oy, ax[2] + u[2] * ox + v[2] * oy);
        const stretch = _w.length(); _w.multiplyScalar(1 / stretch);
        _q2.setFromUnitVectors(_by, _w).multiply(_q);
        mesh.setMatrixAt(k, _m.compose(_v, _q2, _s.set(h, (z1 - z0) * stretch, h)));
        const ra = s.r0 + (s.r1 - s.r0) * z0 / L, rb = s.r0 + (s.r1 - s.r0) * z1 / L;
        ends.push(s.a[0] + ax[0] * z0 + (u[0] * Ly.X[i] + v[0] * Ly.Y[i]) * ra, s.a[1] + ax[1] * z0 + (u[1] * Ly.X[i] + v[1] * Ly.Y[i]) * ra, s.a[2] + ax[2] * z0 + (u[2] * Ly.X[i] + v[2] * Ly.Y[i]) * ra,
          s.a[0] + ax[0] * z1 + (u[0] * Ly.X[i] + v[0] * Ly.Y[i]) * rb, s.a[1] + ax[1] * z1 + (u[1] * Ly.X[i] + v[1] * Ly.Y[i]) * rb, s.a[2] + ax[2] * z1 + (u[2] * Ly.X[i] + v[2] * Ly.Y[i]) * rb,
          z0 / L, z1 / L, h, _q2.x, _q2.y, _q2.z, _q2.w);
        info.push(s, i); k++;
      };
      // one box between two given points (unbent, piece-local) of fibre i, at fractions tA, tB along the segment
      const box = (i, A, B, tA, tB) => {
        const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], l = Math.hypot(dx, dy, dz);
        if (l < 0.004) return;
        _v.set((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2); _w.set(dx / l, dy / l, dz / l);
        _q2.setFromUnitVectors(_by, _w).multiply(_q);
        mesh.setMatrixAt(k, _m.compose(_v, _q2, _s.set(fw, l, fw)));
        ends.push(A[0], A[1], A[2], B[0], B[1], B[2], tA, tB, fw, _q2.x, _q2.y, _q2.z, _q2.w);
        info.push(s, i); k++;
      };
      // where fibre i is at z, parted round any branch knot it meets
      const sw = swerve.get(s.id);
      const at = (i, z) => {
        const R = s.r0 + (s.r1 - s.r0) * Math.min(1, Math.max(0, z / L));
        let x = Ly.X[i] * R, y = Ly.Y[i] * R;
        for (const q of sw) {
          const al = x * q.ex + y * q.ey; let pe = -x * q.ey + y * q.ex;
          if (al <= 0 || Math.abs(pe) >= q.rb) continue;
          const g = (z - q.z - al * q.cot) / (1.2 * q.rb), w = Math.exp(-g * g);
          pe += ((pe > 0 || (pe === 0 && i % 2) ? 1 : -1) * q.rb - pe) * w;
          x = al * q.ex - pe * q.ey; y = al * q.ey + pe * q.ex;
        }
        return [s.a[0] + ax[0] * z + u[0] * x + v[0] * y, s.a[1] + ax[1] * z + u[1] * x + v[1] * y, s.a[2] + ax[2] * z + u[2] * x + v[2] * y];
      };
      // the stretch of fibre i that parts round a knot, if any
      const band = (i) => {
        let lo = Infinity, hi = -Infinity;
        for (const q of sw) {
          const R = Math.max(s.r0, s.r1), x = Ly.X[i] * R, y = Ly.Y[i] * R, al = x * q.ex + y * q.ey, pe = -x * q.ey + y * q.ex;
          if (al <= 0 || Math.abs(pe) >= q.rb) continue;
          const zc = q.z + al * q.cot, h = 3 * 1.2 * q.rb; lo = Math.min(lo, zc - h); hi = Math.max(hi, zc + h);
        }
        return hi > lo ? [lo, hi] : null;
      };
      for (let i = 0; i < f.n; i++) {
        const B = sw ? band(i) : null;
        for (const [a, b] of fibreSpans(s, i, L)) {     // less its kerfs, as wide as the chain cut them, so a shut kerf reads shut (D159, D172)
          if (!B || b <= B[0] || a >= B[1]) { part(i, a, b); continue; }
          const c0 = Math.max(a, B[0]), c1 = Math.min(b, B[1]);
          part(i, a, c0);
          for (let j = 0; j < 8; j++) { const za = c0 + (c1 - c0) * j / 8, zb = c0 + (c1 - c0) * (j + 1) / 8; box(i, at(i, za), at(i, zb), za / L, zb / L); }
          part(i, c1, b);
        }
      }
      // ...and the tails of a branch's grain, down into its parent as far as the saw has left them
      const T = tails.get(s.id);
      if (T) for (let i = 0; i < f.n; i++) {
        const q = T.pts[i]; if (!q) continue;
        const keep = s.tc && s.tc[i] >= 0 ? Math.min(T.len[i], s.tc[i]) : T.len[i];
        for (let j = 0; j < T.K; j++) {
          const la = j / T.K * T.len[i]; if (la >= keep) break;
          const lb = (j + 1) / T.K * T.len[i], B = q[j + 1], A = q[j];
          const e = lb > keep ? (keep - la) / (lb - la) : 1;
          box(i, A, [A[0] + (B[0] - A[0]) * e, A[1] + (B[1] - A[1]) * e, A[2] + (B[2] - A[2]) * e], 0, 0);
        }
      }
    }
    mesh.count = k;
    // at least one colour, so instanceColor exists even with nothing to draw (a sliver thinner than a part): paintFibres reads it
    for (let i = 0; i < Math.max(1, k); i++) mesh.setColorAt(i, _c.setRGB(NEUTRAL[0], NEUTRAL[1], NEUTRAL[2]));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = CFG.SHOW_FIBRES;
    p.fibres = mesh; p.info = info; p.fibBase = Float32Array.from(mesh.instanceMatrix.array.subarray(0, k * 16)); p.ends = Float32Array.from(ends);
    p.group.add(mesh);
  }

  /** The cut faces of a piece: end grain with its rings and knots (D164), bent with the wood in bendPiece. */
  buildFaces(p, segs) {
    if (p.faces) { p.group.remove(p.faces); p.faces.geometry.dispose(); p.faces = null; }
    const F = cutFaces(segs, !!this.world.pieces.get(segs[0]?.piece)?.fixed);
    if (!F.span.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(F.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(F.nrm, 3));
    for (const k of ['fc', 'k1', 'k2', 'k3', 'k4']) g.setAttribute(k, new THREE.Float32BufferAttribute(F[k], 4));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.faceMat);
    mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    p.faces = mesh; p.faceSpan = F.span; p.faceBase = Float32Array.from(F.pos); p.faceNrm = Float32Array.from(F.nrm);
    p.group.add(mesh);
  }

  /** Colour every fibre from the host's per-bundle stress (aux.fs) and per-fibre live forces (aux.live). */
  paintFibres(aux) {
    const fs = new Map(), live = new Map();
    for (let i = 0; i < aux.fs.length; i += 4) fs.set(aux.fs[i], i);
    for (const l of aux.live) { live.set(l.seg, l); live.set(l.stub, l); }
    const g = CFG.COLOR_GAMMA, cm = CFG.COMP / CFG.MOR, stress = CFG.STRESS_COLORS;
    for (const p of this.pieces.values()) {
      const info = p.info, mesh = p.fibres, arr = mesh.instanceColor.array;
      for (let k = 0; k < mesh.count; k++) {
        const s = info[k * 2], i = info[k * 2 + 1], f = s.f;
        let t = 0, bend = 0, dead = false;          // t = stress as a fraction of the limit: + tension, - compression
        const lv = live.get(s.id);
        if (!stress) { /* plain wood */ } else if (lv && lv.f.length === f.n) {
          if (lv.f[i] === -128) dead = true; else { t = lv.f[i] / 100; if (t < 0) t /= cm; bend = Math.min(1, lv.a / 0.6); }
        } else if (f.state[i] !== CUT) {
          const o = fs.get(s.id);
          if (o !== undefined) {
            const Ly = layout(f.N, f.G), R = s.r0 + (s.r1 - s.r0) * f.at;
            const eps = (aux.fs[o + 1] + aux.fs[o + 2] * Ly.X[i] * R + aux.fs[o + 3] * Ly.Y[i] * R) * 1e-7;    // this fibre's strain
            t = eps >= 0 ? eps / CFG.TENS_STRAIN : eps / CFG.COMP_STRAIN;
          }
        }
        let r = NEUTRAL[0], gg = NEUTRAL[1], b = NEUTRAL[2];
        if (dead) { r = DEAD[0]; gg = DEAD[1]; b = DEAD[2]; }
        else {
          const to = t >= 0 ? BLUE : RED, a = Math.pow(Math.min(1, Math.abs(t)), g);
          r += (to[0] - r) * a; gg += (to[1] - gg) * a; b += (to[2] - b) * a;
          if (bend > 0) { r += (GREEN[0] - r) * bend; gg += (GREEN[1] - gg) * bend; b += (GREEN[2] - b) * bend; }
        }
        const sh = 0.9 + ((i * 7 + s.id * 3) % 5) * 0.035;      // slight per-fibre shade so neighbours can be told apart
        arr[k * 3] = r * sh; arr[k * 3 + 1] = gg * sh; arr[k * 3 + 2] = b * sh;
      }
      mesh.instanceColor.needsUpdate = true;
    }
  }

  /**
   * Put a piece's wood where the fibres' lengths say it is (flex = a Flex). Every fibre is redrawn between its
   * own two ends - each end riding on the tilted cross-section it belongs to - so fibres visibly lean, stretch
   * and shorten individually. Bark panels and foliage follow the same cross-sections.
   */
  bendPiece(p, flex) {
    if (p.ver === flex.ver) return;
    p.ver = flex.ver;
    let any = false;
    const cache = new Map();                    // seg id * 4096 + t -> frame
    const at = (id, t) => { const key = id * 4096 + Math.round(t * 2048); let f = cache.get(key); if (f === undefined) { f = flex.at(id, t); cache.set(key, f); } return f; };
    const put = (f, base, i, out) => {
      if (!f) { out[i] = base[i]; out[i + 1] = base[i + 1]; out[i + 2] = base[i + 2]; return; }
      _v.set(base[i], base[i + 1], base[i + 2]).applyQuaternion(_q.set(f.q[0], f.q[1], f.q[2], f.q[3]));
      out[i] = _v.x + f.t[0]; out[i + 1] = _v.y + f.t[1]; out[i + 2] = _v.z + f.t[2];
    };
    const end = (f, base, i, out) => {
      if (!f) { out[0] = base[i]; out[1] = base[i + 1]; out[2] = base[i + 2]; return; }
      _v.set(base[i], base[i + 1], base[i + 2]).applyQuaternion(_q.set(f.q[0], f.q[1], f.q[2], f.q[3]));
      out[0] = _v.x + f.t[0]; out[1] = _v.y + f.t[1]; out[2] = _v.z + f.t[2];
    };
    const bp = p.bark.geometry.getAttribute('position'), lp = p.leaves.geometry.getAttribute('position');
    if (bp) {
      const sp = p.barkSpan, base = p.barkBase, out = bp.array;
      for (let n = 0; n < sp.length; n += 4) {
        const f0 = at(sp[n], sp[n + 2]), f1 = at(sp[n], sp[n + 3]), i = sp[n + 1] * 3;
        if (f0 || f1) any = true;
        put(f0, base, i, out); put(f0, base, i + 3, out); put(f1, base, i + 6, out);       // p00 p10 p11
        put(f0, base, i + 9, out); put(f1, base, i + 12, out); put(f1, base, i + 15, out); // p00 p11 p01
      }
      bp.needsUpdate = true;
    }
    if (lp) {
      const sg = p.leafSeg, base = p.leafBase, out = lp.array;
      for (let n = 0; n < sg.length; n += 3) { const f = at(sg[n], 1); for (let i = sg[n + 1] * 3, e = i + sg[n + 2] * 3; i < e; i += 3) put(f, base, i, out); }
      lp.needsUpdate = true;
    }
    if (p.faces) {
      const sp = p.faceSpan, pa = p.faces.geometry.getAttribute('position'), na = p.faces.geometry.getAttribute('normal');
      for (let n = 0; n < sp.length; n += 4) {
        const f = at(sp[n], sp[n + 3]);
        if (f) any = true;
        for (let i = sp[n + 1] * 3, e = i + sp[n + 2] * 3; i < e; i += 3) {
          put(f, p.faceBase, i, pa.array);
          if (f) { _v.set(p.faceNrm[i], p.faceNrm[i + 1], p.faceNrm[i + 2]).applyQuaternion(_q.set(f.q[0], f.q[1], f.q[2], f.q[3])); na.array[i] = _v.x; na.array[i + 1] = _v.y; na.array[i + 2] = _v.z; }
          else { na.array[i] = p.faceNrm[i]; na.array[i + 1] = p.faceNrm[i + 1]; na.array[i + 2] = p.faceNrm[i + 2]; }
        }
      }
      pa.needsUpdate = true; na.needsUpdate = true;
    }
    const info = p.info, arr = p.fibres.instanceMatrix.array, base = p.fibBase, E = p.ends;
    for (let k = 0; k < p.fibres.count; k++) {
      const id = info[k * 2].id, o = k * 13, f0 = at(id, E[o + 6]), f1 = at(id, E[o + 7]);
      if (!f0 && !f1) { for (let i = k * 16; i < k * 16 + 16; i++) arr[i] = base[i]; continue; }
      any = true;
      end(f0, E, o, _e0); end(f1, E, o + 3, _e1);
      _bx.set(E[o + 3] - E[o], E[o + 4] - E[o + 1], E[o + 5] - E[o + 2]).normalize();            // how it lay when grown
      _by.set(_e1[0] - _e0[0], _e1[1] - _e0[1], _e1[2] - _e0[2]); const len = _by.length(); _by.multiplyScalar(1 / (len || 1));
      _q2.setFromUnitVectors(_bx, _by).multiply(_q.set(E[o + 9], E[o + 10], E[o + 11], E[o + 12]));
      _m.compose(_v.set((_e0[0] + _e1[0]) / 2, (_e0[1] + _e1[1]) / 2, (_e0[2] + _e1[2]) / 2), _q2, _s.set(E[o + 8], len, E[o + 8])).toArray(arr, k * 16);
    }
    p.fibres.instanceMatrix.needsUpdate = true;
    p.bent = any;
  }

  playerMesh(id) {
    let p = this.players.get(id);
    if (p) return p;
    const av = new Avatar(!!this.world.players.get(id)?.bot), group = av.group;   // body, head, helmet, eyes, name tags, stickers (avatar.js); G.O.E.'s boxes
    // a tube salad in the right hand (+x: they face -z), held up in front, while aux says they have one
    const salad = new THREE.Mesh(this.saladGeo || (this.saladGeo = saladGeometry()), this.saladMat || (this.saladMat = new THREE.MeshLambertMaterial({ color: 0x3fae3a, flatShading: true })));
    salad.position.set(0.3, -0.12, -0.24); salad.rotation.x = 1.1; salad.castShadow = true; salad.visible = false;
    group.add(salad);
    const saw = new THREE.Group();
    const engMat = new THREE.MeshLambertMaterial({ color: 0xe05a1a, flatShading: true });   // the shirt colour (setLook)
    const eng = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.13, 0.1), engMat);
    // the planted point is the middle of the bar's leading edge; the powerhead hangs off the -X end
    // unit length; stretched to the host's bar length each frame (BAR_LEN is tunable)
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1, 0.012, 0.07), new THREE.MeshLambertMaterial({ color: 0xbbbbbb }));
    bar.position.z = -0.035; eng.position.set(-0.35, 0, -0.06); saw.add(eng, bar); saw.visible = false;
    const lanyard = new THREE.Mesh(new THREE.BufferGeometry(), this.lanyardMat);
    lanyard.frustumCulled = false; lanyard.visible = false;
    const grab = new THREE.Mesh(new THREE.BufferGeometry(), this.ropeMat);
    grab.frustumCulled = false; grab.visible = false;
    this.scene.add(group, saw, lanyard, grab);
    p = { id, av, group, salad, saw, bar, eng, lanyard, grab, lampMat: av.lampMat, engMat };
    this.players.set(id, p);
    return p;
  }

  /** A player's shirt colour: the one picked in the lobby, or a default by player number. */
  shirtOf(id) {
    const w = this.world.players.get(id);
    return w && w.color >= 0 ? w.color : PLAYER_COLORS[(Math.max(1, id) - 1) % PLAYER_COLORS.length];
  }

  /** Shirt, saw, name and stickers from the model (the 'player' event), redrawn only when they change. */
  setLook(pm) {
    const w = this.world.players.get(pm.id), name = playerName(this.world, pm.id), c = this.shirtOf(pm.id);
    if (pm.av.setLook(name, c, w && w.wear)) pm.engMat.color.setHex(c);
    if (w && w.bot) pm.av.setBand(w.owner > 0 && this.world.players.has(w.owner) ? this.shirtOf(w.owner) : -1);   // G.O.E.: his owner's shirt (D134)
    pm.av.setStickers(w ? w.st : null);
  }

  /** The eyes: open, blinking, wincing while shaken, worried while hurt, crosses when down. */
  poseFace(pm, a, dt) {
    const blink = pm.av.blinking(dt);
    pm.av.setEyes(a.inj === INJ.DOWN ? 'x' : a.sk ? 'wince' : blink ? 'blink' : a.inj === INJ.HURT ? 'worry' : 'open');
  }

  /**
   * src.pose(id) -> {p, q} | null.  aux = latest aux packet (or null).
   * me = local player id. inp = local InputState (look angles).
   */
  update(dt, src, aux, me, inp) {
    for (const [id, p] of this.pieces) {
      const pose = src.pose(id);
      if (pose) { p.group.position.set(pose.p.x, pose.p.y, pose.p.z); p.group.quaternion.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w); }
    }
    // bending: the host hands over the sim's own; a client works it out from the stress planes in aux
    let flex = src.flex || null;
    if (!flex && aux) {
      const at = new Map(); for (let i = 0; i < aux.fs.length; i += 4) at.set(aux.fs[i], i);
      const clamped = new Set(); for (const l of aux.live) clamped.add(l.seg);       // (loose wood a fibre zone holds bends from the zone's face)
      this.flex.update(Math.min(dt, 0.05), (s) => { const o = at.get(s.id); return o === undefined ? null : [aux.fs[o + 1] * 1e-7, aux.fs[o + 2] * 1e-7, aux.fs[o + 3] * 1e-7]; }, clamped);
      flex = this.flex;
    }
    this.flexNow = flex;
    if (flex) for (const p of this.pieces.values()) this.bendPiece(p, flex);
    if (aux && CFG.SHOW_FIBRES && aux.tick !== this.lastAuxTick && (CFG.STRESS_COLORS || !this.painted)) { this.lastAuxTick = aux.tick; this.painted = true; this.paintFibres(aux); }
    this.chipperView.update(dt, src, aux, this.sky.dark || 0);
    this.binView.update(src);
    this.divotsView.update();
    this.loaderView.update(dt, src, aux);
    this.poseWinch(aux);
    this.buildsView.update(src);
    this.linesView.update(dt, src);
    this.zonesView.update(dt, aux, this.camera);
    this.weedsView.update(this.camera);
    const seen = new Set();
    let mePos = null, meA = null;
    if (aux) for (const a of aux.pl) {
      seen.add(a.id);
      const pm = this.playerMesh(a.id), pose = src.pose(60000 + a.id);
      if (pose) pm.group.position.set(pose.p.x, pose.p.y, pose.p.z);
      if (a.of && pose) pm.group.quaternion.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w);   // G.O.E. switched off: a box that tips (D118)
      else { pm.group.rotation.set(0, a.yaw, a.inj === INJ.DOWN ? Math.PI / 2 : 0); }
      pm.av.setPitch(a.of || a.inj === INJ.DOWN ? 0 : a.pt);   // the head nods with where they look
      pm.av.setPower(a.of !== 1, a.inj === INJ.DOWN, performance.now() / 1000);   // (of 2: limp but on, D151, D152; down: red flashing eyes)
      pm.group.visible = a.id !== me || !!this.droneCam;   // first person: you do not see your own body (but you do from your drone)
      pm.av.setRemote(!!a.dr && !a.dk && !a.tx);       // flying a drone: the remote in both hands (parked, it is put away)
      pm.av.setPhone(!!a.tx && a.inj !== INJ.DOWN && !a.of, performance.now() / 1000);   // typing in the chat box (D172)
      pm.salad.visible = !!a.hd;
      this.setLook(pm);
      pm.av.setGone(this.world.players.get(a.id)?.gone);   // a G.O.E. going through a chipper (D175)
      if (pm.group.visible) this.poseFace(pm, a, dt);
      if (a.id === me) { mePos = pm.group.position; meA = a; }
      this.poseSaw(pm, a);
      this.poseLanyard(pm, a);
      this.poseGrab(pm, a);
    }
    for (const [id, pm] of [...this.players]) if (!seen.has(id)) { this.scene.remove(pm.group, pm.saw, pm.lanyard, pm.grab); this.players.delete(id); }
    this.updateRope(aux);

    this.droneView.update(dt, aux, this.droneCam ? me : -1, (id) => this.shirtOf(id), src);
    this.droneView.ghost(this.droneCam ? this.droneGhost : null);
    const fov = this.droneCam ? this.droneCam.fov * 180 / Math.PI : 72;
    if (Math.abs(this.camera.fov - fov) > 1e-3) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    if (this.droneCam) {                              // through the drone's camera
      const d = this.droneCam;
      this.camera.position.copy(d.p).y -= 0.05;
      this.camera.quaternion.setFromEuler(new THREE.Euler(d.pitch, d.yaw, 0, 'YXZ'));
    } else if (mePos) {                               // first person
      this.camera.position.copy(mePos).addScaledVector(Y, CFG.EYE);
      let pitch = inp.pitch, yaw = inp.yaw, roll = 0;
      if (meA && meA.of) {
        // limp (down, D152), or getting back up: the eyes are where the box's head is, kept off the ground
        const pose = src.pose(60000 + me);
        if (pose) {
          const h = _v.set(0, CFG.EYE, 0).applyQuaternion(_q2.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w)).add(mePos);
          this.camera.position.copy(h);
          this.camera.position.y = Math.max(h.y, groundY(this.world.terrain, h.x, h.z) + CFG.DOWN_EYE);
        }
        if (meA.inj === INJ.DOWN) roll = Math.PI / 2;
      } else if (meA && meA.inj === INJ.DOWN) {
        // down: the eyes are on the ground, the head turned on its side
        this.camera.position.y = groundY(this.world.terrain, mePos.x, mePos.z) + CFG.DOWN_EYE;
        roll = Math.PI / 2;
      }
      // shaken (or the shock of being hurt): the view swims, easing in and out over the pause
      this.wobble = Math.max(0, Math.min(1, (this.wobble || 0) + (meA && meA.sk ? dt : -dt) / 0.4));
      if (this.wobble > 0 && CFG.WOBBLE > 0) {
        const t = (this.wobT = (this.wobT || 0) + dt) * 2 * Math.PI * CFG.WOBBLE_HZ, A = CFG.WOBBLE * this.wobble;
        roll += A * Math.sin(t); pitch += 0.6 * A * Math.sin(1.7 * t + 1); yaw += 0.5 * A * Math.sin(0.8 * t + 2);
      }
      this.camera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
    }
    // your own tube salad, low in the bottom right of the view
    const fp = this.fpSalad || (this.fpSalad = this.handSalad());
    fp.visible = !!(mePos && meA && meA.hd && meA.inj !== INJ.DOWN && !this.droneCam);
    if (fp.visible) {
      fp.position.set(0.26, -0.27, -0.62).applyQuaternion(this.camera.quaternion).add(this.camera.position);
      fp.quaternion.copy(this.camera.quaternion).multiply(_fpTilt);
    }
    this.waterView.update(dt, aux, me, this.camera, !this.droneCam && !!mePos);
    this.pipesView.update(dt, aux);
    this.adaptDraw();
    this.sky.update(dt, aux, this.camera);
    this.scene.background.copy(this.sky.color); this.fog.color.copy(this.sky.color);
    this.lampsView.update(dt, this.camera);
    this.headLights(aux, me, inp);
    if ((this.warmT = (this.warmT || 0) - dt) <= 0) this.warmShaders();
    this.renderer.render(this.scene, this.camera);
  }

  /** The salad drawn in your own hand (first person: your body is hidden). */
  handSalad() {
    const m = new THREE.Mesh(this.saladGeo || (this.saladGeo = saladGeometry()), this.saladMat || (this.saladMat = new THREE.MeshLambertMaterial({ color: 0x3fae3a, flatShading: true })));
    m.visible = false; this.scene.add(m); return m;
  }

  /**
   * Build the shaders a G.O.E. and a player are drawn with before one first appears (D174): a G.O.E. printed or a
   * player joining otherwise had the GPU compile them on the spot, a visible hitch. A shader is built for the
   * number of lights in the scene, so this looks once a second and builds them again whenever that number
   * changed (a chipper's floodlights coming, say).
   */
  warmShaders() {
    this.warmT = 1;
    let n = 0;
    this.scene.traverse((o) => { if (o.isLight) n++; });
    if (n === this.warmLights) return;
    this.warmLights = n;
    if (!this.warmSet) {
      const g = new THREE.Group(), bot = new Avatar(true), man = new Avatar(false);
      bot.setPower(false); bot.setLook(GOE_NAME, GOE_COLOR); bot.setBand(PLAYER_COLORS[0]);
      man.setLook('Warm', PLAYER_COLORS[0]);
      g.add(bot.group, man.group);
      this.warmSet = g;
    }
    const done = () => {};
    // (off the main thread where the GPU can; otherwise now, once: three.js warns when compileAsync has no parallel compile)
    if (this.renderer.extensions.has('KHR_parallel_shader_compile')) this.renderer.compileAsync(this.warmSet, this.camera, this.scene).then(done, done);
    else this.renderer.compile(this.warmSet, this.camera, this.scene);
  }

  /**
   * Headlamps (D174): a fixed pool of CFG.HEADLAMP_LIGHTS SpotLights (HEADLAMP_LIGHTS_PHONE on a phone) on the lit
   * headlamps, yours first, then the nearest. The number of lights in the scene never changes when a player or a
   * G.O.E. comes or goes: three.js rebuilds every lit shader when it does, which froze the game for about a second.
   * Every headlamp's little lamp still glows; only these shine.
   */
  headLights(aux, me, inp) {
    const want = Math.max(0, Math.round(touchFirst() ? CFG.HEADLAMP_LIGHTS_PHONE : CFG.HEADLAMP_LIGHTS)), pool = this.headPool || (this.headPool = []);
    while (pool.length < want) { const L = new THREE.SpotLight(0xfff4e0, 0, 0, CFG.HEADLAMP_ANGLE, 0.55, 2); this.scene.add(L, L.target); pool.push(L); }
    while (pool.length > want) { const L = pool.pop(); this.scene.remove(L, L.target); L.dispose(); }
    const lit = [], eye = this.camera.position;
    if (aux) for (const a of aux.pl) {
      const pm = this.players.get(a.id); if (!pm) continue;
      const on = a.of === 1 ? 0 : this.sky.lamps;      // switched off, G.O.E.'s lamp is too
      pm.lampMat.color.setHex(on > 0.5 ? 0xfff6c8 : 0x555555);
      if (on > 0) lit.push({ pm, a, on, mine: a.id === me && !this.droneCam, d: a.id === me ? -1 : pm.group.position.distanceToSquared(eye) });
    }
    lit.sort((x, y) => x.d - y.d);
    pool.forEach((L, i) => {
      const h = lit[i];
      if (!h) { L.intensity = 0; return; }
      this.poseLamp(L, h.pm, h.a, h.on, h.mine ? inp : null);
    });
  }

  // a headlamp shines where its wearer looks (your own from the camera, so it follows your view exactly)
  poseLamp(L, pm, a, on, mine) {
    L.intensity = CFG.HEADLAMP * on; L.angle = CFG.HEADLAMP_ANGLE;
    if (mine) {
      L.position.copy(this.camera.position).addScaledVector(Y, 0.08);
      this.camera.getWorldDirection(_v);
    } else {
      const yaw = a.yaw, p = a.pt || 0;
      pm.av.lampBox.getWorldPosition(L.position);     // from the lamp on the helmet, which nods with the head
      _v.set(-Math.sin(yaw) * Math.cos(p), Math.sin(p), -Math.cos(yaw) * Math.cos(p));
      L.position.addScaledVector(_v, 0.03);
    }
    L.target.position.copy(L.position).add(_v);
    L.target.updateMatrixWorld();
  }

  /**
   * Draw distance: the far plane sits at CFG.DRAW_DIST (or further while a drone's preset view needs it to
   * reach its subject). It no longer rides down with the frame rate (D165). Fog in the sky's colour runs
   * from CFG.FOG_START of the distance to just short of it, so what the far plane clips has already faded
   * out (CFG.AUTO_FOG; off = no fog at all).
   */
  adaptDraw() {
    this.drawDist = Math.max(CFG.DRAW_DIST, this.drawNeed || 0);
    const d = this.drawDist, cam = this.camera;
    if (Math.abs(cam.far - d) > 0.01) { cam.far = d; cam.updateProjectionMatrix(); }
    this.scene.fog = CFG.AUTO_FOG ? this.fog : null;
    this.fog.far = d * 0.98; this.fog.near = Math.min(this.fog.far, d * CFG.FOG_START);
  }

  poseSaw(pm, a) {
    const sw = a.saw;                 // [planted point (3), bar direction (3), feed direction (3), stuck, cutting, bar length]
    pm.saw.visible = !!sw;
    if (!sw) return;
    // saw frame: X along the bar, Z = feed direction (the cutting edge leads), Y = normal of the cut
    _w.set(sw[3], sw[4], sw[5]); _bz.set(sw[6], sw[7], sw[8]); _by.crossVectors(_bz, _w).normalize();
    pm.saw.quaternion.setFromRotationMatrix(_m.makeBasis(_w, _by, _bz));
    pm.saw.position.set(sw[0], sw[1], sw[2]);
    pm.bar.material.color.setHex(sw[9] ? 0xff3030 : sw[10] ? 0xfff0a0 : 0xbbbbbb);
    const len = sw[11] || CFG.BAR_LEN;
    pm.bar.scale.x = len; pm.eng.position.x = -len / 2 - 0.1;
  }

  poseLanyard(pm, a) {
    const cl = a.m === MODE.CLIMB && a.cl, s = cl ? this.world.segs.get(cl[0]) : null, piece = s ? this.pieces.get(s.piece) : null;
    pm.lanyard.visible = !!piece;
    if (!piece) return;
    const fr = this.flexNow && this.flexNow.at(s.id, cl[1]);
    const pts = lanyardLoop(s, cl[1], cl[2], CFG.STANDOFF).map((q) => { const b = frameApply(fr, q); return new THREE.Vector3(b[0], b[1], b[2]).applyQuaternion(piece.group.quaternion).add(piece.group.position); });
    pm.lanyard.geometry.dispose();
    pm.lanyard.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.3), 20, 0.012, 5);
  }

  // the chippers' winches: a rope from the drum over the hopper to each piece it is pulling in
  poseWinch(aux) {
    const cv = this.chipperView, wn = [];
    if (aux && Array.isArray(aux.chip)) aux.chip.forEach((c, k) => { if (c && c.wn) for (const g of c.wn) wn.push([k, g]); });
    this.winchRopes = this.winchRopes || [];
    while (this.winchRopes.length < wn.length) {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), this.ropeMat); m.frustumCulled = false; this.scene.add(m); this.winchRopes.push(m);
    }
    this.winchRopes.forEach((m, i) => {
      const k = wn[i] && wn[i][0], g = wn[i] && wn[i][1], bm = g && g[0] < 0 ? this.players.get(-g[0]) : null;   // (minus an id: a G.O.E., D175)
      const P = !g || !cv.whole(k) ? null : bm ? new THREE.Vector3(g[1], g[2], g[3]).applyQuaternion(bm.group.quaternion).add(bm.group.position)
        : g[0] < 0 ? null : this.nodeWorld({ seg: g[0], p: [g[1], g[2], g[3]] }, new THREE.Vector3());
      m.visible = !!P; if (!P) return;
      m.geometry.dispose();
      m.geometry = new THREE.TubeGeometry(new THREE.LineCurve3(cv.toWorld(SHAPE.WINCH, new THREE.Vector3(), k), P), 1, 0.012, 5);
    });
  }

  // wood held on the ground: a short rope from the hands to the point grabbed
  poseGrab(pm, a) {
    const g = a.gr, gb = a.gb && this.players.get(a.gb[0]), W = gb ? _v.set(a.gb[1], a.gb[2], a.gb[3]).applyQuaternion(gb.group.quaternion).add(gb.group.position).clone() : !g ? null : g[0] === -1 ? this.chipperView.toWorld([g[1], g[2], g[3]], new THREE.Vector3(), a.gk || 0) : g[0] <= -2 ? this.binView.toWorld(-2 - g[0], [g[1], g[2], g[3]]) : this.nodeWorld({ seg: g[0], p: [g[1], g[2], g[3]] }, new THREE.Vector3());
    pm.grab.visible = !!W;
    if (!W) return;
    const H = pm.group.position.clone().addScaledVector(Y, CFG.GRAB_HEIGHT);
    pm.grab.geometry.dispose();
    pm.grab.geometry = new THREE.TubeGeometry(new THREE.LineCurve3(H, W), 1, 0.012, 5);
  }

  nodeWorld(n, out) {
    if (n.chip) return this.chipperView.whole(n.k) ? this.chipperView.toWorld(SHAPE.INFEED, out, n.k || 0) : null;
    const s = this.world.segs.get(n.seg), piece = s && this.pieces.get(s.piece);
    if (!piece) return null;
    const b = frameApply(this.flexNow && this.flexNow.at(s.id, Math.min(1, Math.max(0, segParam(s, n.p)))), n.p);
    return out.set(b[0], b[1], b[2]).applyQuaternion(piece.group.quaternion).add(piece.group.position);
  }

  // The wood the rope lies on, in world space as drawn (model/ropepath.js obstacles).
  ropeObstacles() {
    const out = [], a = new THREE.Vector3(), b = new THREE.Vector3();
    for (const s of this.world.segs.values()) {
      if (Math.max(s.r0, s.r1) < CFG.ROPE_WRAP_R || !this.nodeWorld({ seg: s.id, p: s.a }, a) || !this.nodeWorld({ seg: s.id, p: s.b }, b)) continue;
      out.push({ id: s.id, a: a.toArray(), b: b.toArray(), r0: s.r0, r1: s.r1 });
    }
    return out;
  }

  /** A loop of rope from point F round the far side of segment n.seg's wood (a sling or a hitch). */
  loopRound(mesh, n, F) {
    const s = this.world.segs.get(n.seg), t = Math.min(1, Math.max(0, segParam(s, n.p)));
    const C = this.nodeWorld({ seg: s.id, p: [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t, s.a[2] + (s.b[2] - s.a[2]) * t] }, new THREE.Vector3());
    const B1 = this.nodeWorld({ seg: s.id, p: s.b }, new THREE.Vector3()), A1 = this.nodeWorld({ seg: s.id, p: s.a }, new THREE.Vector3());
    mesh.visible = !!(C && A1 && B1); if (!mesh.visible) return;
    const ax = B1.sub(A1).normalize(), d = F.clone().sub(C); d.addScaledVector(ax, -d.dot(ax));
    const R = segRadius(s, t) + 0.014, nn = d.lengthSq() > 1e-8 ? d.normalize() : new THREE.Vector3(1, 0, 0), ww = new THREE.Vector3().crossVectors(ax, nn);
    const pts = [F.clone()];
    for (let i = 0; i <= 10; i++) { const a = Math.PI / 3 + i / 10 * Math.PI * 4 / 3; pts.push(C.clone().addScaledVector(nn, Math.cos(a) * R).addScaledVector(ww, Math.sin(a) * R)); }
    pts.push(F.clone());
    mesh.geometry.dispose();
    mesh.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true, 'centripetal'), 24, 0.012, 5);
  }

  // The rigging line as a real tube: anchor -> block -> device -> tail, over the wood (D125), sagging where it is slack.
  updateRope(aux) {
    const r = this.world.rope, st = r.state || 0;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3();
    const hasB = st >= 1 && this.nodeWorld(r.block, B), hasD = st >= 1 && this.nodeWorld(r.device, D), hasA = st >= 2 && this.nodeWorld(r.anchor, A);
    this.blockMesh.visible = !!hasB; this.deviceMesh.visible = !!hasD; this.knotMesh.visible = !!hasA;
    if (hasB) { const c = r.by >= 0 ? this.shirtOf(r.by) : 0xf0c020; if (c !== this.gearBy) { this.gearMat.color.setHex(c); this.gearBy = c; } }
    this.ropeMesh.visible = !!(hasB && hasD);
    this.slingMesh.visible = !!hasB; this.hitchMesh.visible = !!(hasA && !r.anchor.chip);
    if (!hasB || !hasD) { this.ropeTail = []; return; }
    const rr = CFG.ROPE_RADIUS, ar = aux && aux.rope;
    const holder = ar && ar.holder >= 0 ? this.players.get(ar.holder) : null;
    // the tail: to the hands of whoever holds it, or lying on the ground off the bark
    let E;
    if (holder) E = holder.group.position.clone().addScaledVector(Y, 0.2);
    else {
      const ds = this.world.segs.get(r.device.seg), t = Math.min(1, Math.max(0, segParam(ds, r.device.p)));
      const C = this.nodeWorld({ seg: ds.id, p: [ds.a[0] + (ds.b[0] - ds.a[0]) * t, ds.a[1] + (ds.b[1] - ds.a[1]) * t, ds.a[2] + (ds.b[2] - ds.a[2]) * t] }, new THREE.Vector3());
      const o = D.clone().sub(C || D); o.y = 0; if (o.lengthSq() < 1e-6) o.set(1, 0, 0); o.normalize().multiplyScalar(0.6);
      E = new THREE.Vector3(D.x + o.x, 0, D.z + o.z); E.y = groundY(this.world.terrain, E.x, E.z) + 0.04;
    }
    const all = this.ropeObstacles(), ends = [B, D, E].concat(hasA ? [A] : []).map((v) => v.toArray());
    const near = nearObstacles(all, ends, 1.5), byId = new Map(near.map((o) => [o.id, o]));
    const a = hasA && pushOut(A.toArray(), near, rr), b = pushOut(B.toArray(), near, rr), d = pushOut(D.toArray(), near, rr);
    // contact points: the host's (aux), relaxed here every frame so they move smoothly between packets
    const legs = [[], []];
    const wr = ar && ar.w;
    if (wr) for (let i = 0; i + 4 < wr.length; i += 5) {
      const q = this.nodeWorld({ seg: wr[i + 1], p: [wr[i + 2], wr[i + 3], wr[i + 4]] }, new THREE.Vector3());
      if (q && byId.has(wr[i + 1])) legs[wr[i]].push({ id: wr[i + 1], x: q.toArray() });
    }
    const wa = hasA ? routeSpan(a, b, legs[0], near, byId, rr, 2) : [];
    const wb = routeSpan(b, d, legs[1], near, byId, rr, 2);
    this.ropeTail = routeSpan(d, E.toArray(), this.ropeTail, near, byId, rr, 2);    // the tail is only drawn: the view keeps its own

    this.blockMesh.position.fromArray(b); this.deviceMesh.position.fromArray(d); if (hasA) this.knotMesh.position.fromArray(a);
    this.loopRound(this.slingMesh, r.block, this.blockMesh.position);
    if (hasA && !r.anchor.chip) this.loopRound(this.hitchMesh, r.anchor, this.knotMesh.position);
    const pts = [];
    const push = (v) => { if (!pts.length || pts[pts.length - 1].distanceToSquared(v) > 1e-6) pts.push(v); };
    const leg = (chain, sag) => {
      let L = 0;
      for (let i = 1; i < chain.length; i++) L += Math.hypot(chain[i][0] - chain[i - 1][0], chain[i][1] - chain[i - 1][1], chain[i][2] - chain[i - 1][2]);
      for (let i = 1; i < chain.length; i++) {
        const p = new THREE.Vector3().fromArray(chain[i - 1]), q = new THREE.Vector3().fromArray(chain[i]), l = p.distanceTo(q);
        const n = Math.max(1, Math.round(10 * l / Math.max(L, 1e-6))), sg = sag * l / Math.max(L, 1e-6);
        for (let k = i === 1 && !pts.length ? 0 : 1; k <= n; k++) {
          const t = k / n, v = new THREE.Vector3().lerpVectors(p, q, t);
          v.y = Math.max(groundY(this.world.terrain, v.x, v.z) + 0.03, v.y - sg * 4 * t * (1 - t));
          push(v);
        }
      }
    };
    const slack = ar ? Math.max(0, ar.slack) : 0;
    if (hasA) leg([a, ...wa.map((q) => q.x), b], Math.min(3, Math.sqrt(slack) * 0.6)); else push(new THREE.Vector3().fromArray(b));
    leg([b, ...wb.map((q) => q.x), d], 0);
    leg([d, ...this.ropeTail.map((q) => q.x), E.toArray()], holder ? 0.15 : 0);
    this.ropeMesh.geometry.dispose();
    this.ropeMesh.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), pts.length * 3, rr, 6);
  }
}
