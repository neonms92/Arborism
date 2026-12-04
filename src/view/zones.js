// Fibre zones made visible (D159). A ring round the wood where a zone forms, coloured by what set it off,
// fading over ZONE_MARK_TIME; and, while KERF_DEBUG is on (Tab menu), a label at every saw cut that still
// joins wood: the load across it, its gap and the lean of the stem above it, live from the host's aux.kz.
// Rendering only: what a zone is and when it forms is decided on the host (sim/structure.js).

import * as THREE from '../../vendor/three/three.module.js';
import { CFG } from '../config.js';

const COLOUR = { stretched: 0x3fa0ff, squeezed: 0xff6a2a, saw: 0xffe23a, rigid: 0x7dff8a };
const LIFE = 3;          // s a ring stays up
const ROW = 8;           // numbers per aux.kz entry (sim/structure.js kerfs())
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _y = new THREE.Vector3(0, 0, 1);

export class ZonesView {
  constructor(scene) {
    this.scene = scene;
    this.rings = [];
    this.geo = new THREE.TorusGeometry(1, 0.06, 6, 40);
    this.labels = [];
    this.box = null;
  }

  onEvent(ev) {
    if (ev.t === 'reset' || ev.t === 'load') { for (const r of this.rings) this.drop(r); this.rings = []; return; }
    if ((ev.t !== 'zone' && ev.t !== 'rejoin') || !ev.p || ev.q) return;     // no rings on wood that is down (D195)
    const mat = new THREE.MeshBasicMaterial({ color: COLOUR[ev.t === 'rejoin' ? 'rigid' : ev.why] ?? 0xffffff, transparent: true, depthTest: false });
    const m = new THREE.Mesh(this.geo, mat);
    m.renderOrder = 10;
    const r = Math.max(0.05, ev.r || 0.1) * 1.25;
    m.scale.set(r, r, r);
    m.position.set(ev.p[0], ev.p[1], ev.p[2]);
    if (ev.n) m.quaternion.copy(_q.setFromUnitVectors(_y, _p.set(ev.n[0], ev.n[1], ev.n[2]).normalize()));
    this.scene.add(m);
    this.rings.push({ m, t: 0, r });
  }

  drop(r) { this.scene.remove(r.m); r.m.material.dispose(); }

  update(dt, aux, camera) {
    this.rings = this.rings.filter((r) => {
      r.t += dt;
      if (r.t > LIFE) { this.drop(r); return false; }
      const k = r.t / LIFE, s = r.r * (1 + 0.6 * k);
      r.m.scale.set(s, s, s); r.m.material.opacity = 1 - k * k;
      return true;
    });
    this.drawLabels(CFG.KERF_DEBUG && aux && Array.isArray(aux.kz) ? aux.kz : null, camera);
  }

  drawLabels(kz, camera) {
    const n = kz ? Math.floor(kz.length / ROW) : 0;
    if (!n && !this.labels.length) return;
    if (!this.box) {
      this.box = document.createElement('div');
      this.box.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:5;overflow:hidden';
      document.body.appendChild(this.box);
    }
    while (this.labels.length < n) {
      const d = document.createElement('div');
      d.style.cssText = 'position:absolute;font:12px/1.3 monospace;color:#fff;background:rgba(0,0,0,.65);padding:3px 6px;border-radius:4px;white-space:pre;transform:translate(12px,-50%)';
      this.box.appendChild(d); this.labels.push(d);
    }
    const W = window.innerWidth, H = window.innerHeight;
    this.labels.forEach((d, i) => {
      if (i >= n) { d.style.display = 'none'; return; }
      const o = i * ROW;
      _p.set(kz[o], kz[o + 1], kz[o + 2]).project(camera);
      if (_p.z > 1 || Math.abs(_p.x) > 1.2 || Math.abs(_p.y) > 1.2) { d.style.display = 'none'; return; }
      const wood = kz[o + 4];
      d.style.display = '';
      d.style.left = `${((_p.x + 1) / 2) * W}px`; d.style.top = `${((1 - _p.y) / 2) * H}px`;
      d.style.borderLeft = `3px solid ${kz[o + 7] ? '#ffe23a' : '#888'}`;
      d.textContent = `${kz[o + 7] ? 'fibre zone' : 'stiff wood'}\nkerf bears ${kz[o + 3].toFixed(1)} kN\nwood across ${wood >= 0 ? 'pulls' : 'pushes'} ${Math.abs(wood).toFixed(1)} kN\n`
        + `gap ${kz[o + 5] > 0 ? `${kz[o + 5].toFixed(1)} mm` : 'shut'}\nlean ${kz[o + 6].toFixed(2)}°`;
    });
  }
}
