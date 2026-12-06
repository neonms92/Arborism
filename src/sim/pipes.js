// Host only: buried water and gas lines (D218; layout and data in model/pipes.js).
//
//   - Laid out once the hydrants are up (they hang off the water main): mains under every street, a lateral to each
//     hydrant, a water and a gas service to each house, from the world seed (YARD_SEED), in one 'pipes' event.
//   - A divot (sim/divots.js) over a line breaks it, however deep it runs; so does a stump the loader rips out over
//     one. A broken water line is a fountain like a broken hydrant's (sim/water.js), shut off by the water company
//     FOUNTAIN_T later over FOUNTAIN_SHUT; a broken gas line burns: a jet of flame GAS_H_* high straight up, that
//     throws back anyone who touches it and burns them like a shock (hurt, or DOWN if already hurt), until the gas
//     company comes GAS_T later and closes it over GAS_SHUT. Each break costs PIPE_COST_*, a leak runs up its bill by
//     the second, and whoever's wood (or loader) broke it gets the Sorry sticker for its kind.
//   - The metal detector lives in a case under the passenger side of the log truck's bed. {interact} at the case takes
//     it or puts it back. Held, its ring sweeps the ground DET_AHEAD in front and the prompt shows what it reads;
//     {interact} plants a yard flag at the ring (blue over water, yellow over gas, white when unsure), or picks up the
//     flag looked at. FLAG_COUNT flags in all.
//   - "Called Before You Dug": a player gets it once they have planted DUG_FLAGS blue and DUG_FLAGS yellow flags, each
//     DUG_APART from the others of its colour (D219; sim/awards.js asks flagged()).

import { CFG, INJ } from '../config.js';
import { rng } from '../model/yards.js';
import { houseFoot } from '../model/builds.js';
import { frameToWorld } from '../model/loader.js';
import { isWater, isMain, PIPE_NAME, DET_FRONT, FLAG, segDist2, signalAt, ringAt, fountH, fountQ, flameH, flameR } from '../model/pipes.js';
import { rayEllipsoid } from './water.js';

const r3 = (v) => +v.toFixed(3);
const CASE_R = 0.5, CASE_H = 0.3;            // the case is reached by an ellipsoid this wide and high round its front
const FLAG_AIM = 0.25;                       // a flag is reached by a ball this round round its flag

export class Pipes {
  constructor(sim) {
    this.sim = sim;
    this.T = new Map();          // pipe id -> s it has leaked (host only: a new host starts the count again)
    this.jets = new Map();       // gas pipe id -> valve open 0..1 (aux)
    this.burnT = new Map();      // player id -> s until a flame can burn them again
    this.owed = 0;               // $ of leaking gas not yet taken off the cash
    this.log = null;
  }
  get P() { return this.sim.world.pipes; }

  // ---- laying them out ----
  place() {
    const sim = this.sim, w = sim.world, out = [], lids = [], meters = [];
    const streets = (!sim.flat && w.terrain && w.terrain.streets) || [];
    const R = rng((CFG.YARD_SEED | 0) * 31337 + 11), half = CFG.TERRAIN_SIZE / 2 - 2;
    const dep = (k) => r3(CFG['PIPE_DEPTH_' + k.toUpperCase()] * (1 + (R() * 2 - 1) * CFG.PIPE_DEPTH_VAR));
    const add = (k, a, b, extra) => out.push({ id: w.newId(), k, a: a.map(r3), b: b.map(r3), d: dep(k), ...extra });
    const mains = streets.map((st) => ({ st, zw: st.z1 - 2, zg: st.z0 + 2 }));
    for (const m of mains) {
      // in lengths of about 15 m, each at its own depth
      for (let x = -half; x < half; x += 15) {
        const x1 = Math.min(half, x + 15);
        add('wm', [x, m.zw], [x1, m.zw]); add('gm', [x, m.zg], [x1, m.zg]);
      }
    }
    const mainNear = (z) => mains.reduce((b, m) => (!b || Math.abs((m.st.z0 + m.st.z1) / 2 - z) < Math.abs((b.st.z0 + b.st.z1) / 2 - z) ? m : b), null);
    for (const h of w.water.hydrants) { const m = mainNear(h.p[2]); if (m) add('wl', [h.p[0], m.zw], [h.p[0], h.p[2]], { h: h.id }); }
    const plan = this.plan; this.plan = null;
    w.builds.forEach((b0, bi) => {
      const h = plan && plan.builds[bi] && plan.builds[bi].h;     // (the world's builds keep no house spec: the yards' plan has it)
      if (b0.kind !== 'house' || !h) return;
      const b = { ...b0, h };
      const yaw = 2 * Math.atan2(b.q[1], b.q[3]), s = Math.sin(yaw), c = Math.cos(yaw);
      const foot = houseFoot(b.h), W = foot[1][0], D = foot[2][1];
      const toW = (lx, lz) => [b.p[0] + c * lx + s * lz, b.p[2] - s * lx + c * lz];
      const front = toW(0, D), m = mainNear(front[1]); if (!m) return;
      const st = m.st, edge = front[1] > (st.z0 + st.z1) / 2 ? st.z1 : st.z0, inward = front[1] > edge ? 1 : -1;
      // (D219) a service leaves its main up to SERVICE_ANGLE off square to the street, and bends once on the way, up to
      // SERVICE_JOG off the straight line; mx: where on the main it starts, for a run inward to x at depth dz from it
      const lean = (x, dz) => Math.max(-half, Math.min(half, x + Math.tan((R() * 2 - 1) * Math.max(0, CFG.SERVICE_ANGLE)) * Math.abs(dz)));
      const bend = (k, a, b) => {
        const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), t = 0.3 + R() * 0.4;
        const off = (R() * 2 - 1) * Math.min(Math.max(0, CFG.SERVICE_JOG), L * Math.tan(Math.max(0, CFG.SERVICE_ANGLE)) * Math.min(t, 1 - t));
        if (L < 1 || Math.abs(off) < 0.05) { add(k, a, b); return; }
        const m = [a[0] + dx * t - dz / L * off, a[1] + dz * t + dx / L * off];
        add(k, a, m); add(k, m, b);
      };
      // water: from the main to a meter lid 1 m inside the lot, then on to the front wall
      const lx = Math.max(-half, Math.min(half, front[0] + (R() * 2 - 1) * 2)), lz = edge + inward * 1;
      const entry = toW(Math.max(-W + 0.5, Math.min(W - 0.5, (lx - b.p[0]) * c - (lz - b.p[2]) * s + (R() * 2 - 1) * 2)), D);
      bend('ws', [lean(lx, lz - m.zw), m.zw], [lx, lz]); bend('ws', [lx, lz], entry);
      lids.push([r3(lx), r3(lz)]);
      // gas: to a meter on a side wall 0.6 m back from the front corner (not facing the street, owner D219; not a
      // cut-away corner), round the corner from a point off it in front
      const cut = b.h.cut, frontRow = b.h.nz - 1;
      let side = R() < 0.5 ? -1 : 1;
      if (cut && cut[1] === frontRow && cut[0] === (side < 0 ? 0 : b.h.nx - 1)) side = -side;
      const mp = toW(side * (W + 0.08), D - 0.6), k = toW(side * (W + 0.5 + R() * 0.8), D + 0.5 + R() * 1.5);
      bend('gs', [lean(k[0], k[1] - m.zg), m.zg], k); add('gs', k, mp);
      const myaw = yaw + side * Math.PI / 2;
      meters.push([r3(mp[0]), r3(sim.groundY(mp[0], mp[1])), r3(mp[1]), r3(myaw)]);
    });
    sim.emit({ t: 'pipes', list: out, lids, meters });
  }

  // ---- breaking them ----
  /** Ground dug out along the stroke from (x0, z0) to (x1, z1), r either side (a divot, a stump's roots): every line under
   *  it breaks, at the point of it nearest the stroke. by: the player to blame, or -1. */
  dig(x0, z0, x1, z1, r, by = -1) {
    const sim = this.sim;
    for (const p of this.P.list) {
      if (p.x) continue;
      const near = closest(p.a, p.b, [x0, z0], [x1, z1]);
      if (near.d > r) continue;
      const x = r3(near.p[0]), z = r3(near.p[1]);
      sim.emit({ t: 'pipe', id: p.id, x: [x, r3(sim.groundY(x, z)), z] });
      const k = p.k, main = isMain(k);
      sim.damage.charge(CFG[main ? (isWater(k) ? 'PIPE_COST_WM' : 'PIPE_COST_GM') : (isWater(k) ? 'PIPE_COST_WS' : 'PIPE_COST_GS')], `A ${PIPE_NAME[k]} broke under the ground`);
      sim.toast(isWater(k) ? `A ${PIPE_NAME[k]} broke: water is coming up out of the ground` : `A ${PIPE_NAME[k]} broke and caught fire: keep away from the flame`);
      if (by >= 0) sim.awards.give(isWater(k) ? 'waterline' : 'gasline', 0, [by]);
      this.T.set(p.id, 0);
    }
  }

  // ---- each tick ----
  step(dt) {
    const sim = this.sim, w = sim.world, P = this.P;
    if (this.placed !== P && w.water.hp && w.segs.size) { this.placed = P; if (!P.list.length) this.place(); }
    this.jets.clear();
    for (const [id, t] of [...this.burnT]) { if (t - dt <= 0) this.burnT.delete(id); else this.burnT.set(id, t - dt); }
    for (const p of P.list) {
      if (!p.f || isWater(p.k)) continue;          // (water leaks are fountains: sim/water.js)
      const t = (this.T.get(p.id) || 0) + dt; this.T.set(p.id, t);
      const T = CFG.GAS_T, S = Math.max(0, CFG.GAS_SHUT);
      if (T > 0 && t - dt < T && t >= T) sim.toast('The gas company is here, closing off the broken gas line');
      const g = T > 0 && t > T ? (S > 0 ? 1 - (t - T) / S : 0) : 1;
      if (g <= 0.02) { sim.emit({ t: 'pipe', id: p.id, dry: 1 }); this.T.delete(p.id); sim.toast('The gas company shut off the broken gas line'); continue; }
      this.jets.set(p.id, g);
      this.owed += g * CFG[p.k === 'gm' ? 'GAS_PRICE_S_GM' : 'GAS_PRICE_S_GS'] * dt;
      // anyone touching the flame: a column flameH(p) * g high, flameR across
      const H = flameH(p) * g, r = flameR(p) * (0.4 + 0.6 * g), c = p.x;
      for (const q of sim.players.list.values()) {
        if (q.box || this.burnT.has(q.id) || q.inj >= INJ.DOWN) continue;
        const b = q.body.translation(), lo = b.y - CFG.P_HALF - CFG.P_RADIUS, hi = b.y + CFG.P_HALF + CFG.P_RADIUS;
        if (hi < c[1] || lo > c[1] + H) continue;
        if (Math.hypot(b.x - c[0], b.z - c[2]) > r + CFG.P_RADIUS) continue;
        this.burnT.set(q.id, CFG.BURN_AGAIN);
        sim.players.burn(q, [c[0], Math.min(Math.max(b.y, c[1]), c[1] + H), c[2]], `a burning ${PIPE_NAME[p.k]}`);
      }
    }
    if (sim.tick % 30 === 0 && this.owed >= 0.01) { const cost = Math.floor(this.owed * 100) / 100; this.owed -= cost; sim.emit({ t: 'buy', cost }); }
    // the detector goes back in its case if whoever held it leaves or is a G.O.E.
    if (P.det >= 0) { const q = sim.players.list.get(P.det); if (!q || q.bot) sim.emit({ t: 'det', h: -1 }); }
  }
  aux() { return this.jets.size ? { j: [...this.jets].map(([id, g]) => [id, +g.toFixed(3)]) } : 0; }

  /** Water leaks for sim/water.js to run as fountains: [{id, c: [x, y, z], H, Q, name}]. */
  leaks() {
    const out = [];
    for (const p of this.P.list) if (p.f && isWater(p.k)) out.push({ id: p.id, c: p.x, H: fountH(p), Q: fountQ(p), name: PIPE_NAME[p.k] });
    return out;
  }

  // ---- the metal detector and the yard flags ----
  look(p, aim) {
    const sim = this.sim, P = this.P, { o, d } = sim.eye(p);
    let far = Math.min(CFG.REACH, aim ? aim.dist + 0.05 : Infinity), best = null;
    const ball = (c, r, hit, h = r) => { const t = rayEllipsoid(o, d, c, r, h); if (t !== null && t <= far) { far = t; best = hit; } };
    for (const f of P.flags) ball([f.p[0], f.p[1] + FLAG.H - FLAG.W / 2, f.p[2]], FLAG_AIM, { k: 'flag', f }, FLAG.H / 2);
    const T = sim.world.loader && sim.world.loader.truck;
    if (T) ball(frameToWorld(T.p, T.q, DET_FRONT), CASE_R, { k: 'case' }, CASE_H);
    return best;
  }
  /** What the detector reads for p holding it: {s, k, at: [x, z]}. */
  reading(p) {
    const t = p.body.translation(), at = ringAt([t.x, t.z], p.input.yaw);
    return { ...signalAt(this.P, at[0], at[1]), at };
  }
  /** The buttons about the detector and flags: the prompt, '' when none of this is in hand or looked at. */
  act(p, pressed, aim, full) {
    const sim = this.sim, P = this.P, mine = P.det === p.id, go = pressed.interact;
    if (p.bot) return '';
    const use = () => { pressed.interact = false; p.chLock.add('lanyard'); };
    const look = this.look(p, aim);
    if (mine) {
      if (look && look.k === 'case') { if (go) { use(); sim.emit({ t: 'det', h: -1 }); } return '{interact}: put the metal detector back'; }
      if (look && look.k === 'flag') { if (go) { use(); sim.emit({ t: 'flag', id: look.f.id, del: 1 }); } return '{interact}: pick up flag'; }
      const r = this.reading(p), n = Math.round(r.s * 10), bar = '●'.repeat(n) + '○'.repeat(10 - n);
      const kind = r.s >= 0.5 ? (r.k === 'w' ? 'WATER' : 'GAS') : '';
      const left = CFG.FLAG_COUNT - P.flags.length;
      const col = r.s >= 0.5 ? (r.k === 'w' ? 'blue' : 'yellow') : 'white';
      if (left <= 0) return `Metal detector ${bar} ${kind}   No flags left: pick some up`;
      if (go) {
        use();
        const x = r3(r.at[0]), z = r3(r.at[1]);
        sim.emit({ t: 'flag', id: sim.world.newId(), p: [x, r3(sim.groundY(x, z)), z], c: r.s >= 0.5 ? r.k : 'x', by: p.id });
      }
      return `Metal detector ${bar} ${kind}   {interact}: plant a ${col} flag (${left} left)`;
    }
    if (!look) return '';
    if (look.k === 'case') {
      if (P.det >= 0) return `Metal detector case: ${sim.players.name(P.det)} has the detector`;
      if (full) return 'Metal detector case: hands full';
      if (go) { use(); sim.emit({ t: 'det', h: p.id }); sim.toast('Metal detector: sweep the ground and plant a flag where it beeps loudest', p.id); }
      return '{interact}: take the metal detector';
    }
    if (look.k === 'flag') {
      if (full) return '';
      if (go) { use(); sim.emit({ t: 'flag', id: look.f.id, del: 1 }); }
      return '{interact}: pick up flag';
    }
    return '';
  }

  /** "Called Before You Dug" for player id (owner, D219, D220): DUG_FLAGS blue (water) and DUG_FLAGS yellow (gas) flags
   *  planted by them, each at least DUG_APART from their others of its colour that count (white flags never count). */
  flagged(id) {
    const P = this.P, need = Math.max(1, Math.round(CFG.DUG_FLAGS)), gap = Math.max(0, CFG.DUG_APART);
    const spread = (c) => {
      const kept = [];
      for (const f of P.flags) if (f.by === id && f.c === c && kept.every((k) => Math.hypot(k.p[0] - f.p[0], k.p[2] - f.p[2]) >= gap)) kept.push(f);
      return kept.length >= need;
    };
    return spread('w') && spread('g');
  }
}


/** The closest points of segments a-b and c-e (x, z): {d, p (on a-b)}. */
function closest(a, b, c, e) {
  let best = { d: Infinity, p: a };
  const tryOn = (q) => { const r = segDist2(q[0], q[1], a, b); if (r.d < best.d) best = { d: r.d, p: [a[0] + (b[0] - a[0]) * r.t, a[1] + (b[1] - a[1]) * r.t] }; };
  // sample along c-e (strokes are short: a divot is a few metres at most)
  const L = Math.hypot(e[0] - c[0], e[1] - c[1]), n = Math.max(1, Math.ceil(L / 0.1));
  for (let i = 0; i <= n; i++) tryOn([c[0] + (e[0] - c[0]) * i / n, c[1] + (e[1] - c[1]) * i / n]);
  return best;
}
