// The aux packet's wood stress, sent as changes (D208).
//
// aux.fs holds four numbers for every standing segment (id, then its strain at the axis and its two bending
// strains, x 1e7: sim/structure.js aux()). It is most of the packet (about 8.5 kB of 9 kB on a fresh job tree),
// and it barely moves between packets. So the host sends every segment in a key packet (`fk`: its number, with
// `fs`) every AUX_KEY_EVERY packets, whenever the set of segments changes, and when someone joins; in between,
// `fd` carries only the segments that have moved more than NET_STRAIN_STEP away from the last key. Each packet
// is measured against the key, not the packet before, so a lost packet costs nothing: the next one is whole.
// A joined player puts `fs` back together, so the rest of the game sees the same aux as before.

import { CFG } from '../config.js';

const SCALE = 1e7;     // the fixed-point scale of aux.fs (sim/structure.js)

/** Host: turns sim.aux() into what goes out. One for all players: they all get the same packets. */
export class AuxPacker {
  constructor() { this.key = 0; this.base = null; this.at = null; this.since = 0; this.force = true; }

  /** The next packet sends every segment (a player has just joined). */
  rekey() { this.force = true; }

  pack(aux) {
    const fs = aux.fs;
    if (!Array.isArray(fs)) return aux;
    const out = { ...aux }; delete out.fs;
    if (this.force || !this.base || ++this.since >= CFG.AUX_KEY_EVERY || !this.same(fs)) {
      this.force = false; this.since = 0; this.key = (this.key + 1) % 65536;
      this.base = fs.slice(); this.at = null;
      out.fk = this.key; out.fs = fs;
      return out;
    }
    const b = this.base, step = CFG.NET_STRAIN_STEP * SCALE, fd = [];
    for (let i = 0; i < fs.length; i += 4) {
      if (Math.abs(fs[i + 1] - b[i + 1]) > step || Math.abs(fs[i + 2] - b[i + 2]) > step || Math.abs(fs[i + 3] - b[i + 3]) > step) fd.push(fs[i], fs[i + 1], fs[i + 2], fs[i + 3]);
    }
    out.fk = this.key; out.fd = fd;
    return out;
  }

  /** The same segments, in the same order, as the key? */
  same(fs) {
    const b = this.base;
    if (b.length !== fs.length) return false;
    for (let i = 0; i < fs.length; i += 4) if (b[i] !== fs[i]) return false;
    return true;
  }
}

/** Joined player: puts aux.fs back together from the last key and the changes. */
export class AuxUnpacker {
  constructor() { this.key = -1; this.base = null; this.at = null; this.last = []; }

  /** m: the aux packet as parsed; gets its fs back (the last one known, if its key was lost). */
  unpack(m) {
    if (m.fk === undefined) return m;                  // a packet with every segment and no key (nothing to do)
    if (Array.isArray(m.fs)) {
      this.key = m.fk; this.base = m.fs; this.at = null; this.last = m.fs;
      return m;
    }
    if (m.fk !== this.key || !this.base || !Array.isArray(m.fd)) { m.fs = this.last; return m; }   // its key never came: keep what was drawn
    if (!this.at) { this.at = new Map(); for (let i = 0; i < this.base.length; i += 4) this.at.set(this.base[i], i); }
    const fs = this.base.slice(), fd = m.fd;
    for (let i = 0; i < fd.length; i += 4) {
      const o = this.at.get(fd[i]); if (o === undefined) continue;
      fs[o + 1] = fd[i + 1]; fs[o + 2] = fd[i + 2]; fs[o + 3] = fd[i + 3];
    }
    m.fs = this.last = fs; delete m.fd;
    return m;
  }
}
