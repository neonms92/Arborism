// Players on the host: bodies, walking, spur climbing on a lanyard,
// interaction, injury thresholds. See docs/DESIGN.md section 6.
// Prompts use {tokens} that each client's HUD turns into the right key or button name.

import * as THREE from '../../vendor/three/three.module.js';
import { CFG, INJ, MODE } from '../config.js';
import { segLen, segAxis, segRadius, segParam, lerp3, perp, cleanName, cleanColor, cleanWear, playerName } from '../model/world.js';
import { sawStep, sawOff, aimDia, diaTag } from './saw.js';
import { climbMove, climbSign, jointLink } from '../model/climb.js';
import { cleanStickers } from '../model/stickers.js';

// drone: launch the camera drone (with one out, the pilot's own machine parks it and flies it again: src/drone.js)
// respawn, buyChip and buyBin are the Tab menu's "Respawn player", "Buy a new chipper" and "Buy a new chip bin" buttons (no key or button of their own)
// tether: a flying drone puts a rope over the branch under it (sim/water.js, D187); D-pad down ({wrapDn}) does it too while flying
const COUNTERS = ['jump', 'interact', 'drop', 'rig', 'punch', 'wrapUp', 'wrapDn', 'drone', 'tether', 'respawn', 'buyChip', 'buyBin'];
export function blankInput() {
  const c = {}; for (const k of COUNTERS) c[k] = 0;
  // sy, sp: how far the saw is swung from straight-ahead-and-level (rad)
  // hi, hd, hu: {interact}, {drop} and {jump} held down (1/0), for actions that take time (hu: the drone climbs)
  // ty: 1 while typing in the chat box (D172)
  return { mx: 0, my: 0, yaw: 0, pitch: 0, sy: 0, sp: 0, rt: 0, lt: 0, hi: 0, hd: 0, hu: 0, ty: 0, c };
}
const DRONE_PROMPT = '{move} fly   {look} turn   hold {jump} / {drop}: up / down   hold {throttle}: fast   {rig}: top view   {punch}: isometric view   {interact}: back to its case   {drone}: park';
/**
 * A drone pose from a player's input: [x, y, z, yaw, pitch, touch, parked] with every number finite and in the world,
 * else null. touch: how fast (m/s) it was going when it last touched the ground (lately); parked: 1 while it hovers
 * on its own and the pilot plays on.
 */
export function cleanDrone(d) {
  if (!Array.isArray(d) || d.length < 5 || d.length > 10 || !d.every(Number.isFinite)) return null;
  if (Math.abs(d[0]) > 5000 || Math.abs(d[2]) > 5000 || Math.abs(d[1]) > 5000) return null;
  // [7..9]: its velocity (m/s), for its pieces if it breaks (D173); no faster than a trip goes
  const v = [d[7] || 0, d[8] || 0, d[9] || 0], s = Math.hypot(...v), k = s > 60 ? 60 / s : 1;
  return [d[0], d[1], d[2], d[3], d[4], Math.max(0, Math.min(100, d[5] || 0)), d[6] ? 1 : 0, v[0] * k, v[1] * k, v[2] * k];
}
const UP = new THREE.Vector3(0, 1, 0);
/** Speed of the wood collider col at world point (px, py, pz) (zero on wood that does not move). */
function woodVel(col, px, py, pz, out) {
  const b = col.parent(); out.set(0, 0, 0);
  if (!b) return out;
  const lv = b.linvel(), av = b.angvel(), c = b.worldCom();
  const rx = px - c.x, ry = py - c.y, rz = pz - c.z;
  return out.set(lv.x + av.y * rz - av.z * ry, lv.y + av.z * rx - av.x * rz, lv.z + av.x * ry - av.y * rx);
}
const _e = new THREE.Vector3(), _f = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();

export class Players {
  constructor(sim) { this.sim = sim; this.list = new Map(); }

  /** name and color as the player chose them (cleaned here; '' / -1 when none). */
  add(id, name, color = -1, st = [], bot = false, at = null, owner = 0, wear = null) {
    const sim = this.sim, R = sim.R;
    const ang = id * 1.3, sp = at ? [at[0], CFG.SPAWN_HEIGHT, at[1]] : [4 * Math.cos(ang), CFG.SPAWN_HEIGHT, 4 * Math.sin(ang)];       // spawn y is above the ground there
    sp[1] += sim.groundY(sp[0], sp[2]);
    const body = sim.rapier.createRigidBody(sim.dynamic().setTranslation(sp[0], sp[1], sp[2]).lockRotations());
    const col = sim.rapier.createCollider(R.ColliderDesc.capsule(CFG.P_HALF, CFG.P_RADIUS).setMass(CFG.P_MASS)
      .setFriction(0).setFrictionCombineRule(R.CoefficientCombineRule.Min).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(300), body);
    sim.colPlayer.set(col.handle, id);
    const p = {
      id, body, col, spawn: sp, input: blankInput(), last: { ...blankInput().c }, primed: false,
      mode: MODE.GROUND, inj: INJ.OK, shakenT: 0, lan: false,
      cl: null,                // {seg, t, side:[3] piece-local unit, perpendicular to the stem}
      saw: { on: false }, grounded: false, vPre: new THREE.Vector3(), toastT: 0,
      ride: null, prompt: '',
      ch: null, chLock: new Set(),   // channel in progress {kind, t, need, seen}; kinds done and not yet let go of
      punch: null,                   // {seg, p: piece-local point, d: world direction, F: N}, fading
      grab: null,                    // holding wood on the ground: {seg, p: piece-local point, L0: rope length, prev}
      held: '',                      // what is in the other hand: '' or 'salad' (a tube salad off a chipper's rack)
      place: true,                   // still to be checked clear of houses and the like (post: queries see new colliders only after a step)
      rtPrev: 0,                     // {throttle} last tick, for its press (eating)
    };
    if (bot) p.bot = true;         // input written on the host by a controller (G.O.E., sim/goe.js), not a person
    this.list.set(id, p);
    sim.emit({ t: 'player', id, name: cleanName(name), color: cleanColor(color), wear: cleanWear(wear), st: cleanStickers(st), ...(bot ? { bot: 1, owner } : {}) });
    return p;
  }
  /** A player picked a name and outfit colours (shirt; wear: [plaid stripe, pants]) in the lobby, or stuck a sticker on
   *  (a joining client sends them once it is in). */
  setLook(id, name, color, st, wear) {
    if (!this.list.has(id)) return;
    this.sim.emit({ t: 'player', id, name: cleanName(name), color: cleanColor(color), wear: cleanWear(wear), st: cleanStickers(st) });
  }
  name(id) { return playerName(this.sim.world, id); }
  remove(id) {
    const p = this.list.get(id); if (!p) return;
    if (p.mode === MODE.CLAW) this.sim.loader.lost(p);
    if (this.sim.rope.holder === id) this.sim.rope.holder = -1;
    this.sim.colPlayer.delete(p.col.handle);
    this.sim.rapier.removeRigidBody(p.body);
    this.list.delete(id);
    this.sim.emit({ t: 'player', id, leave: 1 });
  }
  // ---- limp (D118, D152): switched off (G.O.E.) or DOWN (anyone), a player is a rigid box that tips, slides and can be
  // grabbed; switched back on or healed, they push themselves upright (riseStep) and stand (stand) ----
  /** Is bot p switched on? (He may still be limp: down, or getting up.) */
  isOn(p) { return !p.off; }
  /** Should p be limp: a switched-off G.O.E., or anyone DOWN? */
  limpNow(p) { return !!p.off || p.inj >= INJ.DOWN; }
  /** Switch bot p off (on = false) or back on. Off, he goes limp at once; on, he gets up (unless he is down). */
  setPower(p, on) {
    if (!p.bot || p.fed || this.isOn(p) === on) return;      // (on a chipper's winch or in its rollers: nothing, D175)
    p.off = !on;
    if (!on) this.goLimp(p);
    else { for (const o of this.list.values()) if (o.grab && o.grab.bot === p.id) o.grab = null; this.wake(p); }
  }
  /** Limp now if p should be (and is not yet): hands empty, off the tree and the rope, the capsule swapped for a box
   *  the size of them, free to turn. Getting up stops. */
  goLimp(p) {
    if (!this.limpNow(p)) return;
    p.rise = null;
    if (p.box) return;
    const sim = this.sim, R = sim.R, body = p.body;
    sawOff(sim, p); if (p.mode === MODE.ROPE) this.leaveRope(p); this.toGround(p); p.grab = null; p.ch = null;
    sim.colPlayer.delete(p.col.handle);
    sim.rapier.removeCollider(p.col, false);
    const H = CFG.GOE_BOX;
    p.col = sim.rapier.createCollider(R.ColliderDesc.cuboid(H[0], H[1], H[2]).setMass(CFG.P_MASS).setFriction(CFG.GOE_OFF_FRICTION), body);
    // the box turns with the way they faced (the capsule never turns: their facing was only their look yaw); what
    // they were doing goes on moving them (a fall keeps its speed, and a little tip starts the topple)
    const y = p.input.yaw / 2;
    body.lockRotations(false, true); body.setRotation({ x: 0, y: Math.sin(y), z: 0, w: Math.cos(y) }, true);
    // a person or a working G.O.E. going down folds: a tip the way they are moving (else backwards) so the box
    // topples rather than stays balanced on its feet. Switched off by hand, G.O.E. just stands there stiff.
    if (p.inj >= INJ.DOWN) {
      const v = body.linvel(); let dx = v.x, dz = v.z, l = Math.hypot(dx, dz);
      if (l < 0.2) { dx = Math.sin(p.input.yaw); dz = Math.cos(p.input.yaw); l = 1; }   // (his back: -z is his front)
      const W = CFG.LIMP_TIP_W / l;
      p.tip = { x: dz * W, y: 0, z: -dx * W };     // up turning towards (dx, dz): next tick (Rapier zeroes the spin of a
                                                  // body whose rotations were locked through the step that unlocks them)
    }
    p.box = true;
    sim.colPlayer.set(p.col.handle, p.id);
  }
  /** Limp p no longer needs to be (switched on, or healed): starts getting up. */
  wake(p) {
    if (!p.box || p.rise || this.limpNow(p)) return;
    p.rise = { t: 0, still: 0, rest: 0 };
    p.body.wakeUp();
  }
  /** Getting up (D151; anyone since D152), each tick while p.rise. He pushes his higher end (head, or feet when he is on his head) up and
   *  round, levering about the end on the ground, as arms on the ground would: a force at that end, steering its
   *  speed to swing him upright at GOE_RISE_W, at most GOE_RISE_F (lying flat it takes about half his weight, so a
   *  heavy log on him holds him down). A small torque stops him spinning about the vertical. Near enough upright and
   *  still, he stands (stand); held down for GOE_RISE_MAX, he stands anyway where he can.
   *  (A torque about his middle was tried first: it drives his low end into the ground and the contact throws him.) */
  riseStep(p, dt) {
    const r = p.rise, body = p.body; r.t += dt;
    const q = body.rotation(); _q.set(q.x, q.y, q.z, q.w);
    const wv = body.angvel(), w = { x: wv.x, y: wv.y, z: wv.z };   // (Rapier hands back a reused buffer)
    const lv = body.linvel(), v = { x: lv.x, y: lv.y, z: lv.z };
    const ct = body.worldCom(), c = { x: ct.x, y: ct.y, z: ct.z };
    const up = _a.set(0, 1, 0).applyQuaternion(_q);
    const tilt = Math.acos(Math.max(-1, Math.min(1, up.y)));
    const tip = Math.hypot(w.x, w.z);
    if (tilt < CFG.GOE_RISE_DONE && tip < 0.5) r.still += dt; else r.still = 0;
    if (tilt < CFG.GOE_RISE_REST && tip < 0.15) r.rest += dt; else r.rest = 0;   // feet flat on a slope: as near as he gets
    if (r.still > 0.1 || r.rest > 0.2 || r.t > CFG.GOE_RISE_MAX) { this.stand(p); return; }
    // the level axis to turn about to bring his up to the sky (upside down, any will do: his own right)
    const ax = _b.set(-up.z, 0, up.x);
    if (ax.lengthSq() < 1e-6) ax.set(1, 0, 0).applyQuaternion(_q).setY(0);
    if (ax.lengthSq() < 1e-6) ax.set(1, 0, 0);
    ax.normalize();
    // (the head lifts until he is plainly on his head: lying about flat on a sloping street or kerb, his feet can be a
    // little higher than his head, and pushing the feet down into the ground there moved nothing at all)
    const H = CFG.GOE_BOX, m = body.mass(), e = tilt < CFG.GOE_RISE_HEAD ? 1 : -1, arm = 2 * H[1];
    // the end that moves: its place, its speed, and the way it goes as he turns upright (ax x up, for the head)
    const end = _c.copy(up).multiplyScalar(e * H[1]).add(c);
    const rx = end.x - c.x, ry = end.y - c.y, rz = end.z - c.z;
    const ve = { x: v.x + w.y * rz - w.z * ry, y: v.y + w.z * rx - w.x * rz, z: v.z + w.x * ry - w.y * rx };
    const tg = _d.copy(ax).cross(up).multiplyScalar(e).normalize();
    // the speed wanted along that way (easing off over the last half radian), and none sideways (along ax)
    // (his turning speed is what is steered: his low end may slide, so the end's own speed would not say it)
    const want = Math.min(CFG.GOE_RISE_W, CFG.GOE_RISE_W * tilt / 0.5) * arm;
    const along = (w.x * ax.x + w.y * ax.y + w.z * ax.z) * arm, side = ve.x * ax.x + ve.y * ax.y + ve.z * ax.z;
    // the end's effective mass swinging about the other end, (I + m hy^2) / (2 hy)^2, is about m / 3 (less when that
    // end slides); closing the gap over 0.15 s keeps the swing from hunting
    const k = m / 4 / 0.15;
    // (plus holding his weight about the low end: lifting it while he lies, holding it back as he tips off his head)
    const fT = k * (want - along) + e * m * CFG.GRAVITY * Math.sin(tilt) / 2, fS = -k * side;
    let fx = tg.x * fT + ax.x * fS, fy = tg.y * fT + ax.y * fS, fz = tg.z * fT + ax.z * fS;
    const n = Math.hypot(fx, fy, fz); if (n > CFG.GOE_RISE_F) { const s = CFG.GOE_RISE_F / n; fx *= s; fy *= s; fz *= s; }
    body.addForceAtPoint({ x: fx, y: fy, z: fz }, { x: end.x, y: end.y, z: end.z }, true);
    const Iy = m / 3 * (H[0] * H[0] + H[2] * H[2]);
    body.addTorque({ x: 0, y: -Iy * w.y / Math.max(dt, 0.06), z: 0 }, true);
  }
  /** Limp p stands up as a capsule where their box is now (or the nearest clear spot), facing where it faced. */
  stand(p) {
    const sim = this.sim, R = sim.R, body = p.body;
    p.rise = null; p.tip = null;
    if (!p.box) return;
    for (const o of this.list.values()) if (o.grab && o.grab.bot === p.id) o.grab = null;
    sim.colPlayer.delete(p.col.handle);
    sim.rapier.removeCollider(p.col, false);
    // the way his front (-z) faced, flattened
    const r = body.rotation(); _q.set(r.x, r.y, r.z, r.w);
    const f = _a.set(0, 0, -1).applyQuaternion(_q), u = _b.set(0, 1, 0).applyQuaternion(_q);
    if (Math.hypot(f.x, f.z) < 0.3) f.copy(u).multiplyScalar(-Math.sign(f.y) || 1);   // face down or up: his head's way, or his feet's
    const yaw = Math.atan2(-f.x, -f.z);
    p.col = sim.rapier.createCollider(R.ColliderDesc.capsule(CFG.P_HALF, CFG.P_RADIUS).setMass(CFG.P_MASS)
      .setFriction(0).setFrictionCombineRule(R.CoefficientCombineRule.Min).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(300), body);
    body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true); body.setAngvel({ x: 0, y: 0, z: 0 }, true); body.lockRotations(true, true);
    const t = body.translation(), here = [t.x, Math.max(t.y, sim.groundY(t.x, t.z) + CFG.P_HALF + CFG.P_RADIUS), t.z];
    // (checked a little higher: clearAt's capsule is 5 cm fatter, and would find a street slab or a kerb he stands on)
    const c = this.clearAt(p, [here[0], here[1] + 0.06, here[2]]) ? here : this.safeSpot(p, t.x, t.z, 0, 0.3);   // (a distance of 0 there would be no angle step)
    body.setTranslation({ x: c[0], y: c[1], z: c[2] }, true); body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    p.input.yaw = yaw; p.vPre.set(0, 0, 0); p.hit = 0; p.box = false;
    sim.colPlayer.set(p.col.handle, p.id);
  }
  /** The point world w on bot o, in his own frame (x his right, y up, -z his front). */
  botLocal(o, w) {
    const t = o.body.translation(), r = o.body.rotation();
    const q = o.box ? _q.set(r.x, r.y, r.z, r.w) : _q.setFromAxisAngle(UP, o.input.yaw);
    return _a.set(w.x - t.x, w.y - t.y, w.z - t.z).applyQuaternion(q.invert()).toArray();
  }
  botWorld(o, l, out) {
    const t = o.body.translation(), r = o.body.rotation();
    const q = o.box ? _q.set(r.x, r.y, r.z, r.w) : _q.setFromAxisAngle(UP, o.input.yaw);
    return out.set(l[0], l[1], l[2]).applyQuaternion(q).add(t);
  }
  /** Is bot-local point l on (or by) his power button, on top of his right shoulder? */
  onButton(l) { const b = CFG.GOE_BUTTON; return Math.hypot(l[0] - b[0], l[1] - b[1]) < CFG.GOE_BUTTON_R && Math.abs(l[2]) < 0.35; }
  /** The bot (or limp player) p is looking at within reach: {o, point, local, button} or null. */
  aimBot(p) {
    const sim = this.sim, { o, d } = sim.eye(p);
    const hit = sim.rapier.castRay(new sim.R.Ray(o, d), CFG.REACH, true, undefined, undefined, undefined, p.body);
    const id = hit ? sim.colPlayer.get(hit.collider.handle) : undefined, b = id === undefined ? null : this.list.get(id);
    if (!b || !(b.bot || b.box)) return null;         // (a person only while limp: down, D152)
    const point = o.clone().addScaledVector(d, hit.timeOfImpact), local = this.botLocal(b, point);
    return { o: b, point, local, button: !!b.bot && this.onButton(local) };
  }

  /** n: the client's input sequence number, echoed in aux so a client predicting itself knows what the host has used (D103). */
  setInput(id, inp, n) {
    const p = this.list.get(id); if (!p) return;
    // flying the camera drone (src/drone.js, D145): the pilot's machine flies it and says where it is; the body
    // stands still, its hands on the remote and its eyes on the screen. Parked (D146), it hovers and the body plays on.
    p.dr = !p.bot && this.sim.world.drones.has(id) ? cleanDrone(inp.dr) : null;
    p.drFly = !!(p.dr && !p.dr[6]);
    // typing in the chat box (D172): the body stands still, its head down over the phone in its hands
    p.typing = !p.bot && inp.ty === 1;
    p.input = p.drFly || p.typing ? { ...inp, mx: 0, my: 0, rt: 0, lt: 0, hi: 0, hd: 0, hu: 0, sy: 0, sp: 0, pitch: p.typing ? CFG.TEXT_HOLD_PITCH : CFG.DRONE_HOLD_PITCH } : inp;
    if (n !== undefined) p.inN = n;
  }

  /** Just put down by the loader's claw (sim/loader.js): the fall out of it does not hurt. */
  soft(p) { return (p.softT || 0) > this.sim.tick; }

  say(p, msg) { if (p.toastT <= 0) { this.sim.toast(msg, p.id); p.toastT = 1.5; } }

  // ---- injuries: one measure (delta-v), thresholds, consequences ----
  impact(p, dv) {
    let lvl = INJ.OK;
    if (dv > CFG.DV_DOWN) lvl = INJ.DOWN; else if (dv > CFG.DV_HURT) lvl = INJ.HURT; else if (dv > CFG.DV_SHAKEN) lvl = INJ.SHAKEN;
    if (lvl === INJ.OK) return;
    // any injury shakes first: a pause with no control (the view swims, view.js)
    p.shakenT = Math.max(p.shakenT, CFG.SHAKEN_TIME);
    if (lvl === INJ.SHAKEN) { if (p.inj < INJ.SHAKEN) p.inj = INJ.SHAKEN; }
    else if (lvl > p.inj) {
      p.inj = lvl;
      if (lvl === INJ.DOWN) this.sim.awards.down(p.id);
      this.sim.toast(lvl === INJ.DOWN ? `${this.name(p.id)} is DOWN ({speed:${dv.toFixed(1)}} impact)` : `${this.name(p.id)} is hurt ({speed:${dv.toFixed(1)}} impact)`);
    }
    sawOff(this.sim, p);
    if (p.mode === MODE.CLIMB && lvl >= INJ.HURT) this.toGround(p);
    if (p.mode === MODE.ROPE) this.leaveRope(p);
    if (p.inj >= INJ.DOWN) this.goLimp(p);       // down: a limp box (D152)
  }
  /**
   * A live power line touched at world point `at` (sim/lines.js): a shock that throws p back from it and hurts them,
   * or puts them DOWN if they were already hurt. Like any injury it shakes them first, and a climber comes off.
   */
  shock(p, at, how = 'touched a power line') {
    this.thrown(p, at, `${how} and is DOWN`, `${how} and was shocked`, CFG.SHOCK_KNOCK, CFG.SHOCK_LIFT, true);
  }
  /** A gas line's flame at world point `at` (sim/pipes.js, D218): burned like a shock, thrown back out of it. */
  burn(p, at, what) {
    this.thrown(p, at, `was burned by ${what} and is DOWN`, `was burned by ${what}`, CFG.BURN_KNOCK, CFG.BURN_LIFT, false);
  }
  /** p hurt (or DOWN if already hurt) and thrown away from `at` across the ground at knock m/s, and up at lift. */
  thrown(p, at, down, hurt, knock, lift, zap) {
    const sim = this.sim, was = p.inj, lvl = was >= INJ.HURT ? INJ.DOWN : INJ.HURT;
    p.inj = lvl; p.shakenT = Math.max(p.shakenT, CFG.SHAKEN_TIME);
    if (lvl === INJ.DOWN) sim.awards.down(p.id);
    if (zap) sim.emit({ t: 'zap', p: at.map((v) => +v.toFixed(3)), id: p.id });
    sim.toast(`${this.name(p.id)} ${lvl === INJ.DOWN ? down : hurt}`);
    sawOff(sim, p);
    if (p.mode === MODE.CLIMB) this.toGround(p);
    if (p.mode === MODE.ROPE) this.leaveRope(p);
    p.grab = null;
    // thrown back: away from what hurt them across the ground, and up
    const c = p.body.translation();
    let dx = c.x - at[0], dz = c.z - at[2], l = Math.hypot(dx, dz);
    if (l < 1e-3) { const a = p.input.yaw; dx = Math.sin(a); dz = Math.cos(a); l = 1; }
    const v = { x: dx / l * knock, y: lift, z: dz / l * knock };
    if (p.inj >= INJ.DOWN) this.goLimp(p);       // down: thrown limp (D152)
    p.body.setLinvel(v, true);
    p.vPre.set(v.x, v.y, v.z);          // the throw itself is not an impact (landing from it can be)
  }
  // ---- tube salads: off a chipper's rack, eaten ({throttle}) or given to another player ({interact}) ----
  /** A tube salad: p is as good as new, even from DOWN (a downed player gets back up where they lie). */
  heal(p) {
    p.inj = INJ.OK; p.shakenT = 0; p.hit = 0;
  }
  /** The player p is looking at within reach (their body), or null. */
  aimPlayer(p) {
    const sim = this.sim, { o, d } = sim.eye(p);
    const hit = sim.rapier.castRay(new sim.R.Ray(o, d), CFG.REACH, true, undefined, undefined, undefined, p.body);
    const id = hit ? sim.colPlayer.get(hit.collider.handle) : undefined;
    return id === undefined ? null : this.list.get(id) || null;
  }
  /** A tube salad was eaten: SALAD_PRICE comes off the cash (D192). Returns the toast's tail naming the price. */
  paySalad() {
    const c = CFG.SALAD_PRICE; if (!(c > 0)) return '';
    this.sim.emit({ t: 'buy', cost: c });
    return ` ({money:${c}})`;
  }
  /** Holding a salad: {interact} on a player in reach gives it to them, {throttle} (not sawing) eats it. Returns the prompt part. */
  salad(p, inp, pressed) {
    const eat = inp.rt > 0.5 && p.rtPrev <= 0.5 && !p.saw.on;
    if (!p.held) return '';
    const o = this.aimPlayer(p);
    if (o && pressed.interact) {
      p.held = ''; pressed.interact = false; p.chLock.add('lanyard');
      const was = o.inj;
      this.heal(o); this.sim.awards.ate(o.id); const c = this.paySalad();
      this.sim.toast(`${this.name(p.id)} gave ${this.name(o.id)} a tube salad` + (was === INJ.DOWN ? `: ${this.name(o.id)} is back up` : '') + c);
      return '';
    }
    if (eat) {
      p.held = ''; const was = p.inj; this.heal(p); this.sim.awards.ate(p.id); const c = this.paySalad();
      this.sim.toast((was > INJ.SHAKEN ? 'You ate a tube salad: good as new' : 'You ate a tube salad') + c, p.id);
      return '';
    }
    return (o ? '{interact}: give salad' : '') + (p.saw.on ? '' : (o ? '   ' : '') + '{eat}: eat salad');
  }

  onContact(pid, force) {
    const p = this.list.get(pid);
    if (p && p.mode === MODE.CLIMB && !p.ride) {   // kinematic: no velocity change to read, use the force
      const dv = force * CFG.TICK / CFG.P_MASS;
      p.hit = Math.max(p.hit || 0, dv);
    }
  }

  // ---- mode changes ----
  /** Back to the player's own spot 4 m from the tree, or the nearest clear spot round it (safeSpot). */
  toSpawn(p) {
    const s = p.spawn, c = this.safeSpot(p, 0, 0, Math.atan2(s[2], s[0]), Math.hypot(s[0], s[2]));
    p.body.setTranslation({ x: c[0], y: c[1], z: c[2] }, true);
  }
  /** A new player's first spot, once the queries can see everything (after their first step): if it is not clear
   *  (clearAt: inside a house, under a roof, in a wall...) they go to the nearest clear spot round it, at rest. */
  placeClear(p) {
    p.place = false;
    if (p.mode !== MODE.GROUND || p.box) return;
    const t = p.body.translation();
    if (this.clearAt(p, [t.x, this.sim.groundY(t.x, t.z) + CFG.SPAWN_HEIGHT, t.z])) return;
    const c = this.safeSpot(p, t.x, t.z, Math.atan2(t.z, t.x), 0.5);
    p.body.setTranslation({ x: c[0], y: c[1], z: c[2] }, true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    p.vPre.set(0, 0, 0); p.hit = 0;
  }
  /** Where a standing player can be put down: dist from (cx, cz) at angle ang (rad, from +x towards +z), at the
   *  spawn height (SPAWN_HEIGHT over the ground there), or the nearest clear spot to it: the angle swung either way
   *  in steps all the way round, then further out. Clear (clearAt) means nothing but the ground (or a sensor) where
   *  the player's capsule goes, and open sky above it but for wood: not under a roof, so never inside a house,
   *  a shed or anything else with a top (a room's walls leave its inside empty, so the capsule test alone passes). */
  safeSpot(p, cx, cz, ang, dist) {
    const sim = this.sim;
    const at = (a, r) => { const x = cx + r * Math.cos(a), z = cz + r * Math.sin(a); return [x, sim.groundY(x, z) + CFG.SPAWN_HEIGHT, z]; };
    for (const r of [dist, dist + 1, dist + 2, dist + 3.5, dist + 5, dist + 8, dist + 12, dist + 18, dist + 26]) {
      const step = Math.min(0.4, 1.6 / r), n = Math.floor(Math.PI / step);
      for (let i = 0; i <= 2 * n; i++) {
        const c = at(ang + (i & 1 ? -1 : 1) * Math.ceil(i / 2) * step, r);
        if (this.clearAt(p, c)) return c;
      }
    }
    return at(ang, dist);                              // nowhere clear: the spot asked for (Rapier pushes them out)
  }
  /** Can a standing player be put with their middle at c ([x,y,z])? See safeSpot. */
  clearAt(p, c) {
    const sim = this.sim, R = sim.R, o = { x: c[0], y: c[1], z: c[2] };
    const shape = new R.Capsule(CFG.P_HALF, CFG.P_RADIUS + 0.05), q = { x: 0, y: 0, z: 0, w: 1 };
    let hit = false;
    sim.rapier.intersectionsWithShape(o, q, shape, (col) => {
      if (col.handle === sim.groundCol.handle || col.isSensor()) return true;
      hit = true; return false;
    }, undefined, undefined, undefined, p.body);
    if (hit) return false;
    // a roof overhead: anything above but the ground (an overhang of it), wood (the tree, a yard tree) and players
    const roof = sim.rapier.castRay(new R.Ray(o, { x: 0, y: 1, z: 0 }), CFG.SPAWN_SKY, true, undefined, undefined, undefined, p.body,
      (col) => !col.isSensor() && col.handle !== sim.groundCol.handle && !sim.colSeg.has(col.handle)
        && !sim.colPlayer.has(col.handle) && !(sim.stands && sim.stands.colStand.has(col.handle)));
    return !roof;
  }
  /** A climber came down to the ground (D100): the lanyard comes off and they are put down standing, clear
   *  LAND_DIST back from where they hung on the tree, on the side they were climbing, with no fall. Switching a kinematic climber that is pressed into the
   *  ground or the trunk to a dynamic body made Rapier fling them out of it, which read as a fatal impact. */
  land(p, s) {
    const sim = this.sim, ax = sim.segToWorld(s, lerp3(s.a, s.b, p.cl.t), _c), t = p.body.translation();
    const c = this.safeSpot(p, ax.x, ax.z, Math.atan2(t.z - ax.z, t.x - ax.x), Math.hypot(t.x - ax.x, t.z - ax.z) + CFG.LAND_DIST);
    this.toGround(p);
    p.body.setTranslation({ x: c[0], y: c[1], z: c[2] }, true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    p.vPre.set(0, 0, 0); p.hit = 0;
    sim.toast('Back on the ground: the lanyard is off', p.id);
  }

  /** New ground: anyone standing where it now rises is lifted onto it. */
  onTerrain() {
    for (const p of this.list.values()) {
      if (p.mode === MODE.CLIMB || p.mode === MODE.CLAW || p.mode === MODE.SEAT) continue;
      const t = p.body.translation(), y = this.sim.groundY(t.x, t.z) + CFG.P_HALF + CFG.P_RADIUS + 0.05;
      if (t.y < y) p.body.setTranslation({ x: t.x, y, z: t.z }, true);
    }
  }

  toGround(p, vel) {
    if (p.mode === MODE.DRIVE) this.sim.loader.left(p);
    if (p.mode === MODE.CLAW) this.sim.loader.lost(p);      // (out of the claw by another route: respawn, a new tree)
    if (p.mode === MODE.CLIMB || p.mode === MODE.DRIVE || p.mode === MODE.CLAW || p.mode === MODE.SEAT) {
      p.body.setBodyType(this.sim.R.RigidBodyType.Dynamic, true);
      p.body.setLinvel(vel || { x: 0, y: 0, z: 0 }, true);
    }
    p.mode = MODE.GROUND; p.cl = null; p.lan = false; p.ride = null;
    p.col.setSensor(false);
  }
  /** On spurs with the lanyard round segment segId. Climbing and being lanyarded are the same thing. */
  toClimb(p, segId, t, side) {
    p.body.setBodyType(this.sim.R.RigidBodyType.KinematicPositionBased, true);
    p.mode = MODE.CLIMB; p.cl = { seg: segId, t, side }; p.lan = true; p.ride = null; p.grab = null;
    p.col.setSensor(false);
  }
  cutLanyard(p, by) {
    this.sim.awards.lanyard(by.id, p.id);
    this.sim.toast(by === p ? 'You cut your own lanyard' : `${this.name(by.id)} cut ${this.name(p.id)}'s lanyard`);
    this.toGround(p);
  }
  /** All wood is gone: everyone is on the ground with empty hands on the tree. */
  onReset() {
    for (const p of this.list.values()) {
      sawOff(this.sim, p); p.grab = null; p.chips = 0;
      if (p.mode === MODE.ROPE) this.leaveRope(p);
      if (p.mode === MODE.CLIMB || p.mode === MODE.CLAW || p.mode === MODE.SEAT) this.toGround(p);
    }
  }
  onDivide(ev) {
    for (const p of this.list.values()) {
      if (!p.cl || p.cl.seg !== ev.seg) continue;
      if (p.cl.t > ev.at) { p.cl.seg = ev.newSeg; p.cl.t = (p.cl.t - ev.at) / (1 - ev.at); } else p.cl.t /= ev.at;
    }
  }
  leaveRope(p) {
    if (p.tet !== undefined) this.sim.water.leaveTail(p);
    else if (this.sim.rope.holder === p.id) this.sim.rope.holder = -1;
    p.mode = MODE.GROUND;
  }

  onSplit(ev, info) {
    for (const p of this.list.values()) {
      if (!p.cl) continue;
      if (p.cl.seg === ev.seg && ev.at > 0) {
        if (p.cl.t > ev.at) { p.cl.seg = ev.newSeg; p.cl.t = (p.cl.t - ev.at) / (1 - ev.at); }
        else p.cl.t = p.cl.t / ev.at;
      }
      // the wood this climber is lanyarded to just became a moving piece: stay with it (and do not collide with it)
      if (info.moved.includes(p.cl.seg)) p.col.setSensor(true);
    }
  }

  /** A moving limb is rigid wood of the standing tree again (D159): its climbers collide as they do on any standing wood. */
  onRejoin(ev, info) {
    for (const p of this.list.values()) if (p.cl && info.moved.includes(p.cl.seg)) p.col.setSensor(false);
  }

  // ---- actions that take time: hold the button for `need` seconds; letting go or losing the target cancels ----
  /** Call every tick the action is possible. Returns true on the tick it completes. */
  hold(p, kind, held, need, dt) {
    if (!held) { p.chLock.delete(kind); if (p.ch && p.ch.kind === kind) p.ch = null; return false; }
    if (p.chLock.has(kind)) return false;                      // done once: let go before it can happen again
    if (!p.ch || p.ch.kind !== kind) p.ch = { kind, t: 0, need };
    p.ch.need = need; p.ch.t += dt; p.ch.seen = true;
    if (p.ch.t < need) return false;
    p.ch = null; p.chLock.add(kind);
    return true;
  }

  // ---- grabbing wood on the ground: a short rope from the hands to the point grabbed (tension only) ----
  hands(p, out) { const t = p.body.translation(); return out.set(t.x, t.y + CFG.GRAB_HEIGHT, t.z); }
  grabStart(p, aim) {
    const sim = this.sim, s = sim.world.segs.get(aim.seg);
    p.grab = { seg: s.id, p: sim.segToLocal(s, aim.point), L0: Math.max(0.2, this.hands(p, _a).distanceTo(aim.point)), prev: 0 };
    sim.awards.touch(s.piece, p.id);
  }
  /** Take hold of the chipper's grip (local point pl on it). */
  grabChipper(p, ca) {
    p.grab = { chip: 1, k: ca.u.k, p: ca.local, L0: Math.max(0.2, this.hands(p, _a).distanceTo(ca.point)), prev: 0 };
    this.sim.awards.touchChipper(ca.u.k, p.id);
  }
  /** Take hold of chip bin k's handle bar (bin-local point on it). */
  grabBin(p, bn) {
    p.grab = { bin: bn.k, p: bn.local, L0: Math.max(0.2, this.hands(p, _a).distanceTo(bn.point)), prev: 0 };
  }
  grabStep(p, dt) {
    const g = p.grab, sim = this.sim; p.pull = 0; if (!g) return;
    if (g.bot !== undefined) {
      // a limp player or G.O.E. (switched off or down), anywhere on the box: held like a bin
      const o = this.list.get(g.bot);
      if (!o || !o.box || o.rise || o.fed) { p.grab = null; return; }
      return this.holdBody(p, g, o.body, this.botWorld(o, g.p, _b), Math.min(CFG.P_MASS, o.body.mass()), dt, `${this.name(o.id)} pulled out of your hands`);
    }
    const ch = g.chip ? sim.chipper.unit(g.k) : null, bin = g.bin !== undefined ? sim.bins.unit(g.bin) : null;
    if (g.bin !== undefined) {
      // a chip bin by its handle: held like the chipper's grip (below), with arms as stiff as its weight allows
      if (!bin) { p.grab = null; return; }
      return this.holdBody(p, g, bin.body, sim.bins.toWorld(g.bin, g.p, _b), Math.min(CFG.P_MASS, bin.body.mass()), dt, 'The bin pulled out of your hands');
    }
    const s = g.chip ? null : sim.world.segs.get(g.seg);
    if (g.chip ? !ch || !ch.body : !s) { p.grab = null; return; }
    const h = this.hands(p, _a), w = g.chip ? ch.toWorld(g.p, _b) : sim.segToWorld(s, g.p, _b);
    const dir = _c.copy(h).sub(w), len = dir.length();
    const stretch = len - g.L0, rate = (stretch - g.prev) / dt; g.prev = stretch;
    const piece = g.chip ? null : sim.world.pieces.get(s.piece);
    if (len < 1e-6) return;
    // The arms: a stiff spring from the hands to the point held, at the length it was taken hold at. It pulls when
    // stretched and pushes when squeezed. Walking away from it or into it, the legs (LEG_FORCE) give way before the
    // hold does (GRAB_MAX), so pushing and pulling what is held are the same and the walk speed sorts itself out.
    const m = g.chip || piece.fixed ? CFG.P_MASS : Math.min(CFG.P_MASS, sim.bodies.get(s.piece).mass());
    const k = Math.min(CFG.GRAB_K, CFG.ROPE_KCAP * m / (dt * dt)), c = 2 * CFG.ROPE_DAMP * Math.sqrt(k * m);
    // > 0 pulls the two together, < 0 pushes them apart. Squeezed harder than GRAB_MAX, the arms fold rather than let go.
    const T = Math.max(-CFG.GRAB_MAX, k * stretch + c * rate);
    p.pull = T;
    // what tears it out of the hands is a pull kept up (over about GRAB_TAU), not a one-tick jolt of the spring's damping
    g.held = (g.held || 0) + (Math.max(0, T) - (g.held || 0)) * Math.min(1, dt / Math.max(dt, CFG.GRAB_TAU));
    if (g.held > CFG.GRAB_MAX) { p.grab = null; p.pull = 0; this.say(p, g.chip ? 'The chipper pulled out of your hands' : 'The wood pulled out of your hands'); return; }
    dir.divideScalar(len);
    // a push goes level from the hands (arms push forward, not down into the ground through what they hold)
    if (T < 0) { const hl = Math.hypot(dir.x, dir.z); if (hl > 0.2) dir.set(dir.x / hl, 0, dir.z / hl); }
    if (g.chip) ch.body.applyImpulseAtPoint({ x: dir.x * T * dt, y: dir.y * T * dt, z: dir.z * T * dt }, w, true);   // chipper pulled toward the hands
    else sim.applyForce(s.id, w, dir.clone().multiplyScalar(T));               // wood pulled toward the hands
    p.body.applyImpulse({ x: -dir.x * T * dt, y: -dir.y * T * dt, z: -dir.z * T * dt }, true);   // and the hands toward the wood
    // Steering: walking with it, the hands also keep it on the line of the walk: behind when walking away from it,
    // ahead when pushing it, so a drawbar or a log follows the path (a hitch held by one point would jackknife),
    // with at most LEG_FORCE across the arms. Only for what can move: on standing wood the arms only pull or push.
    const mover = g.chip ? ch.body : piece.fixed ? null : sim.bodies.get(s.piece);
    const rx = w.x - h.x, rz = w.z - h.z, rl = Math.hypot(rx, rz), wk = p.walk;
    if (!mover || rl < 0.1 || !wk) return;
    const along = (rx * wk.x + rz * wk.z) / rl;
    if (Math.abs(along) < 0.3) return;                // walking across it: nothing to keep it in line with
    const tx = Math.sign(along) * wk.x, tz = Math.sign(along) * wk.z;
    const ux = rx / rl, uz = rz / rl, ex = h.x + tx * rl - w.x, ez = h.z + tz * rl - w.z;
    const er = ex * ux + ez * uz, lx = ex - ux * er, lz = ez - uz * er;          // the error across the arms
    const vm = mover.velocityAtPoint(w), vp = p.body.linvel();
    const dvx = vm.x - vp.x, dvz = vm.z - vp.z, dvr = dvx * ux + dvz * uz;
    let fx = CFG.GRAB_STEER * lx - 2 * Math.sqrt(CFG.GRAB_STEER * m) * (dvx - ux * dvr);
    let fz = CFG.GRAB_STEER * lz - 2 * Math.sqrt(CFG.GRAB_STEER * m) * (dvz - uz * dvr);
    const fl = Math.hypot(fx, fz); if (fl > CFG.LEG_FORCE) { fx *= CFG.LEG_FORCE / fl; fz *= CFG.LEG_FORCE / fl; }
    if (g.chip) ch.body.applyImpulseAtPoint({ x: fx * dt, y: 0, z: fz * dt }, w, true);
    else sim.applyForce(s.id, w, new THREE.Vector3(fx, 0, fz));
    p.body.applyImpulse({ x: -fx * dt, y: 0, z: -fz * dt }, true);
  }

  /** The arms holding a loose body (not wood) at world point w: the same spring and steering as grabStep's. */
  holdBody(p, g, body, w, m, dt, lost) {
    const h = this.hands(p, _a), dir = _c.copy(h).sub(w), len = dir.length();
    const stretch = len - g.L0, rate = (stretch - g.prev) / dt; g.prev = stretch;
    if (len < 1e-6) return;
    const k = Math.min(CFG.GRAB_K, CFG.ROPE_KCAP * m / (dt * dt)), c = 2 * CFG.ROPE_DAMP * Math.sqrt(k * m);
    const T = Math.max(-CFG.GRAB_MAX, k * stretch + c * rate);
    p.pull = T;
    g.held = (g.held || 0) + (Math.max(0, T) - (g.held || 0)) * Math.min(1, dt / Math.max(dt, CFG.GRAB_TAU));
    if (g.held > CFG.GRAB_MAX) { p.grab = null; p.pull = 0; this.say(p, lost); return; }
    dir.divideScalar(len);
    if (T < 0) { const hl = Math.hypot(dir.x, dir.z); if (hl > 0.2) dir.set(dir.x / hl, 0, dir.z / hl); }
    body.applyImpulseAtPoint({ x: dir.x * T * dt, y: dir.y * T * dt, z: dir.z * T * dt }, w, true);
    p.body.applyImpulse({ x: -dir.x * T * dt, y: -dir.y * T * dt, z: -dir.z * T * dt }, true);
    const rx = w.x - h.x, rz = w.z - h.z, rl = Math.hypot(rx, rz), wk = p.walk;
    if (rl < 0.1 || !wk) return;
    const along = (rx * wk.x + rz * wk.z) / rl;
    if (Math.abs(along) < 0.3) return;
    const tx = Math.sign(along) * wk.x, tz = Math.sign(along) * wk.z;
    const ux = rx / rl, uz = rz / rl, ex = h.x + tx * rl - w.x, ez = h.z + tz * rl - w.z;
    const er = ex * ux + ez * uz, lx = ex - ux * er, lz = ez - uz * er;
    const vm = body.velocityAtPoint(w), vp = p.body.linvel();
    const dvx = vm.x - vp.x, dvz = vm.z - vp.z, dvr = dvx * ux + dvz * uz;
    let fx = CFG.GRAB_STEER * lx - 2 * Math.sqrt(CFG.GRAB_STEER * m) * (dvx - ux * dvr);
    let fz = CFG.GRAB_STEER * lz - 2 * Math.sqrt(CFG.GRAB_STEER * m) * (dvz - uz * dvr);
    const fl = Math.hypot(fx, fz); if (fl > CFG.LEG_FORCE) { fx *= CFG.LEG_FORCE / fl; fz *= CFG.LEG_FORCE / fl; }
    body.applyImpulseAtPoint({ x: fx * dt, y: 0, z: fz * dt }, w, true);
    p.body.applyImpulse({ x: -fx * dt, y: 0, z: -fz * dt }, true);
  }

  // ---- punch: each press adds a shove along the look direction that fades; spamming stacks it ----
  punchPress(p, aim) {
    if (!aim || aim.dist > CFG.REACH) return;
    const sim = this.sim, s = sim.world.segs.get(aim.seg);
    const F = Math.min(CFG.PUNCH_MAX, (p.punch ? p.punch.F : 0) + CFG.PUNCH_FORCE);
    p.punch = { seg: s.id, p: sim.segToLocal(s, aim.point), d: sim.eye(p).d, F };
    sim.awards.touch(s.piece, p.id);
  }
  punchStep(p, dt) {
    const pu = p.punch; if (!pu) return;
    const s = this.sim.world.segs.get(pu.seg);
    if (!s || pu.F < 1) { p.punch = null; return; }
    this.sim.applyForce(s.id, this.sim.segToWorld(s, pu.p, _a), _b.copy(pu.d).multiplyScalar(pu.F));
    pu.F *= Math.exp(-dt / Math.max(1e-3, CFG.PUNCH_DECAY));
  }

  // ---- per tick, before physics ----
  pre(dt) {
    for (const p of this.list.values()) this.prePlayer(p, dt);
  }

  prePlayer(p, dt) {
    const sim = this.sim, inp = p.input, w = sim.world;
    const pressed = {};
    p.body.resetForces(true); p.body.resetTorques(true);   // (G.O.E. getting up turns himself, riseStep) the legs' hold on a slope (ground) is set again each tick it applies
    for (const k of COUNTERS) { pressed[k] = p.primed && inp.c[k] !== p.last[k]; p.last[k] = inp.c[k]; }
    p.primed = true;
    if (p.box) {                       // limp (D118, D152): a box with no legs, no hands and no say
      p.prompt = ''; p.grab = null; p.walk = null;
      const v = p.body.linvel(); p.vPre.set(v.x, v.y, v.z);
      if (p.toastT > 0) p.toastT -= dt;
      if (p.shakenT > 0) p.shakenT -= dt;
      p.hit = 0;
      if (p.tip) {                     // turning about the feet, not the middle: the middle moves with it
        const w = p.body.angvel(), wx = w.x, wy = w.y, wz = w.z, v = p.body.linvel(), vx = v.x, vy = v.y, vz = v.z, h = CFG.GOE_BOX[1];
        p.body.setAngvel({ x: wx + p.tip.x, y: wy, z: wz + p.tip.z }, true);
        p.body.setLinvel({ x: vx - p.tip.z * h, y: vy, z: vz + p.tip.x * h }, true);
        p.tip = null;
      }
      if (!p.bot) {
        // the Tab menu still works, and a salad already in hand can still be eaten
        if (pressed.buyChip) sim.chipper.buy(p);
        if (pressed.buyBin) sim.bins.buy(p);
        if (pressed.respawn) { p.inj = INJ.OK; p.shakenT = 0; this.stand(p); this.toSpawn(p); p.body.setLinvel({ x: 0, y: 0, z: 0 }, true); return; }
        if (p.held && inp.rt > 0.5 && p.rtPrev <= 0.5) this.salad(p, inp, {});
        p.rtPrev = inp.rt;
      }
      this.wake(p);
      if (p.rise) this.riseStep(p, dt);
      return;
    }
    // the buttons fly the drone while it is up (on the pilot's machine), and the press that parks it is not for here either;
    // the Tab menu's buttons still act
    if (p.drFly && (pressed.tether || pressed.wrapDn)) sim.water.tether(p);   // (D187)
    if (p.drFly || p.drWas) for (const k of COUNTERS) if (k !== 'respawn' && k !== 'buyChip' && k !== 'buyBin') pressed[k] = false;
    p.drWas = !!p.drFly;
    if (pressed.drone) sim.drones.launch(p);     // (with one out, {drone} is for the pilot's machine: it parks it or flies it again)
    if (p.replay) { for (const k in p.replay) pressed[k] = pressed[k] || p.replay[k]; p.replay = null; }   // a press that woke a tree (below)
    // two movement keys at once: the same speed as one (no faster on the diagonal)
    const mv = Math.hypot(inp.mx, inp.my); if (mv > 1) { inp.mx /= mv; inp.my /= mv; }
    if (p.toastT > 0) p.toastT -= dt;
    if (p.shakenT > 0) { p.shakenT -= dt; if (p.shakenT <= 0 && p.inj === INJ.SHAKEN) p.inj = INJ.OK; }
    if (p.hit) { const dv = p.hit; p.hit = 0; if (!this.soft(p)) this.impact(p, dv); }
    if (p.box) { p.prompt = ''; return; }        // that put them DOWN: limp from now on

    if (pressed.buyChip) sim.chipper.buy(p);
    if (pressed.respawn) {
      sawOff(sim, p); if (p.mode === MODE.ROPE) this.leaveRope(p);
      this.toGround(p); p.grab = null;
      p.inj = INJ.OK; p.shakenT = 0;
      this.toSpawn(p);
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    if (pressed.buyBin) sim.bins.buy(p);          // the Tab menu's "Buy a new chip bin": put down in front of them
    const control = p.inj < INJ.DOWN && p.shakenT <= 0;
    const aim = control ? sim.aim(p) : null;
    p.prompt = '';
    // one of the other trees in the yards, still without wood of its own (sim/stands.js): starting to saw it
    // (holding {raise}), climb or grab it ({interact}) or rig it ({rig}) grows its wood. Rapier only finds the new
    // colliders after the next step, so the press that did it is handed on to the next tick.
    const stand = control && !aim && p.mode !== MODE.ROPE && p.mode !== MODE.DRIVE && p.mode !== MODE.CLAW && p.mode !== MODE.SEAT ? sim.stands.aim(p, Math.max(CFG.REACH, CFG.SAW_REACH)) : null;
    let standHint = '';
    if (stand) {
      const sawIt = inp.lt >= 0.3 && stand.dist <= CFG.SAW_REACH, near = stand.dist < CFG.REACH;
      if (sawIt || (near && (pressed.interact || pressed.rig))) {
        sim.stands.wake(stand.i);
        p.replay = { interact: pressed.interact, rig: pressed.rig };
        pressed.interact = pressed.rig = false;
      } else if (near && sim.water.carried(p.id)) standHint = '{interact}: tie the rope off here';   // (the press wakes it, then ties: sim/water.js)
      else if (near) standHint = (stand.dist <= CFG.SAW_REACH ? '{raise}: plant saw   ' : '') + '{interact}: grab   hold {interact}: spur in   {rig}: hang block';
    }
    if (p.ch) p.ch.seen = false;
    if (!inp.hi) p.chLock.delete('lanyard');
    if (!inp.hd) p.chLock.delete('letgo');

    // chainsaw (no tool to pick: it is always to hand): {raise} plants it on the wood looked at;
    // look controls pivot it, {throttle} presses it in
    const canSaw = control && p.mode !== MODE.ROPE && p.mode !== MODE.DRIVE && p.mode !== MODE.CLAW && p.mode !== MODE.SEAT && !p.ride;
    sawStep(sim, p, inp, dt, canSaw, aim);
    if (control && p.mode !== MODE.ROPE && p.mode !== MODE.DRIVE && p.mode !== MODE.CLAW && p.mode !== MODE.SEAT && pressed.punch) this.punchPress(p, aim);
    this.punchStep(p, dt);
    if (p.mode !== MODE.GROUND || !control) p.grab = null;

    if (p.mode === MODE.ROPE && p.tet !== undefined) {
      // on a tied-off tether's tail at its friction device (sim/water.js, D222): haul, ease, untie or let go
      p.prompt = sim.water.operate(p, inp, pressed, dt);
      if (!p.prompt || pressed.interact || !control) this.leaveRope(p);
      this.walk(p, inp, dt, control, pressed);
    } else if (p.mode === MODE.ROPE) {
      // on the tail: walking about as on the ground, as far as you like (the tail is not a tether, D117)
      p.prompt = (sim.world.rope.state === 2 ? '{throttle}: ease   {raise}: haul   {wraps}: wraps   ' : 'No knot tied yet   {wraps}: wraps   ') + '{interact}: tie off';
      sim.rope.operate(p, inp, pressed, dt);
      if (pressed.interact || !control) this.leaveRope(p);
      this.walk(p, inp, dt, control, pressed);
    } else if (p.mode === MODE.CLIMB) {
      this.climb(p, inp, dt, control, pressed, aim);
    } else if (p.mode === MODE.DRIVE) {
      sim.loader.drive(p, inp, dt, control, pressed);     // on the grapple loader's platform (sim/loader.js)
    } else if (p.mode === MODE.SEAT) {
      sim.goe.seated(p, pressed);               // on the printer's stool on the log truck (sim/goe.js)
    } else if (p.mode === MODE.CLAW) {
      p.prompt = `In the loader's claw (${this.name(sim.loader.driver)} has you)`;   // carried: no say in it (sim/loader.js)
    } else {
      this.ground(p, inp, dt, control, pressed, aim);
    }
    if (standHint && !p.grab && p.mode === MODE.GROUND) p.prompt = standHint;
    if (p.drFly) { const tp = sim.water.dronePrompt(p); p.prompt = DRONE_PROMPT + (tp ? '   ' + tp : ''); }
    if (p.ch && !p.ch.seen) p.ch = null;          // the action stopped being possible: start again
    p.rtPrev = inp.rt;
    const v = p.body.linvel(); p.vPre.set(v.x, v.y, v.z);
  }

  /** What else the wood (or rope) looked at offers, appended to a prompt. */
  extras(p, aim, first) {
    const out = first ? [first] : [];
    const r = this.sim.rope.prompt(p, aim); if (r) out.push(r);
    if (aim && aim.dist < CFG.REACH) out.push('{punch}: punch');
    if (!p.saw.on && aim && aim.dist <= CFG.SAW_REACH && !p.ride) out.push('{raise}: plant saw' + diaTag(aimDia(this.sim, aim)));
    return out.join('   ');
  }

  /** Is p touching anything under it no steeper than slope (default JUMP_SLOPE: something to push a jump off)? n: set to its normal. */
  footing(p, n, slope = CFG.JUMP_SLOPE) {
    const sim = this.sim, minY = Math.cos(slope);
    let ok = false;
    sim.rapier.contactPairsWith(p.col, (o) => {
      if (ok) return;
      sim.rapier.contactPair(p.col, o, (man, flipped) => {
        if (ok || !man.numContacts()) return;
        let close = false;
        for (let i = 0, n = man.numContacts(); i < n; i++) if (man.contactDist(i) < 0.03) close = true;
        // the manifold's normal points from its first collider to its second: from p down into what it stands on
        const nm = man.normal(), sg = flipped ? 1 : -1, nx = nm.x * sg, ny = nm.y * sg, nz = nm.z * sg;
        if (close && ny >= minY) { ok = true; if (n) n.set(nx, ny, nz); }
      });
    });
    return ok;
  }

  /**
   * The wood p's body rests on, if any (D186): n, the way the bark pushes on p (out of the bark, into p: the
   * contacts' normals weighted by how hard each pushed last step; the one that points most up while none pushed),
   * N, how hard (newtons), and col / seg, the wood touched with the hardest push. null when p touches no wood.
   */
  onBark(p) {
    const sim = this.sim; let best = null, top = -2, big = -1;
    const f = _f.set(0, 0, 0);
    sim.rapier.contactPairsWith(p.col, (o) => {
      const seg = sim.colSeg.get(o.handle); if (seg === undefined) return;
      sim.rapier.contactPair(p.col, o, (man, flipped) => {
        const k = man.numContacts(); if (!k) return;
        let close = false, imp = 0;
        for (let i = 0; i < k; i++) { if (man.contactDist(i) < 0.03) close = true; imp += man.contactImpulse(i); }
        if (!close) return;
        // the manifold's normal points from its first collider to its second: from p down into the bark
        const nm = man.normal(), sg = flipped ? 1 : -1, nx = nm.x * sg, ny = nm.y * sg, nz = nm.z * sg;
        f.x += nx * imp; f.y += ny * imp; f.z += nz * imp;
        if (!best) best = { n: new THREE.Vector3(), N: 0, col: o, seg };
        if (ny > top) { top = ny; if (imp <= 0 && big <= 0) best.n.set(nx, ny, nz); }
        if (imp > big) { big = imp; best.col = o; best.seg = seg; }
      });
    });
    if (!best) return null;
    const fl = f.length();
    if (fl > 1e-6) best.n.copy(f).divideScalar(fl);
    best.N = fl / CFG.TICK;
    return best;
  }

  /** Bark drags on p's sliding soles (D186): at most BOOT_BARK_MU x the push between them, against the slide; the wood gets it back. */
  barkDrag(p, bark, dt, v) {
    const sim = this.sim, body = p.body, n = bark.n, t = body.translation(), m = CFG.P_MASS;
    // where the soles touch: the bottom of the capsule, along the normal
    const px = t.x - n.x * CFG.P_RADIUS, py = t.y - CFG.P_HALF - n.y * CFG.P_RADIUS, pz = t.z - n.z * CFG.P_RADIUS;
    const u = woodVel(bark.col, px, py, pz, _e);
    // the slide: p's speed over the bark, along the bark
    let sx = v.x - u.x, sy = v.y - u.y, sz = v.z - u.z;
    const sn = sx * n.x + sy * n.y + sz * n.z; sx -= sn * n.x; sy -= sn * n.y; sz -= sn * n.z;
    const sl = Math.hypot(sx, sy, sz); if (sl < 1e-5) return;
    // the push between them: what the contacts carried last step, or at least the part of the weight into the bark
    const N = Math.max(bark.N, m * CFG.GRAVITY * Math.max(0, n.y));
    const cap = Math.max(0, CFG.BOOT_BARK_MU) * N * dt, want = m * sl, j = Math.min(cap, want) / sl;
    if (j <= 0) return;
    body.applyImpulse({ x: -sx * j, y: -sy * j, z: -sz * j }, true);
    v.x -= sx * j / m; v.y -= sy * j / m; v.z -= sz * j / m;
    sim.applyForce(bark.seg, { x: px, y: py, z: pz }, { x: sx * j / dt, y: sy * j / dt, z: sz * j / dt });
  }

  ground(p, inp, dt, control, pressed, aim) {
    this.walk(p, inp, dt, control, pressed);
    if (control) this.act(p, inp, dt, pressed, aim);
  }

  /** The legs: walking, standing on slopes and jumping, on the ground or on the rope tail. */
  walk(p, inp, dt, control, pressed) {
    const sim = this.sim, body = p.body, t0 = body.translation(), t = { x: t0.x, y: t0.y, z: t0.z }, v0 = body.linvel(), v = { x: v0.x, y: v0.y, z: v0.z };
    const hit = sim.rapier.castRayAndGetNormal(new sim.R.Ray(t, { x: 0, y: -1, z: 0 }), CFG.P_HALF + CFG.P_RADIUS + 0.12, true,
      undefined, undefined, undefined, body);
    // standing: ground under the middle, or anything under the body no steeper than WALK_SLOPE (the side of a ditch).
    // gn: the normal of what is stood on, for the legs below (read out before Rapier is called again)
    const gn = _a.set(0, 1, 0);
    if (hit) gn.set(hit.normal.x, hit.normal.y, hit.normal.z);
    // boots on bark (D186): the soles grip bark with friction BOOT_BARK_MU, so on wood the legs stand on a face as
    // steep as atan(BOOT_BARK_MU) when that is steeper than WALK_SLOPE. The bark's own contact normal is the support
    // there (on a round limb the ray down from the middle sees a steeper face than the body rests on).
    const bark = this.onBark(p), barkSlope = Math.max(CFG.WALK_SLOPE, Math.atan(Math.max(0, CFG.BOOT_BARK_MU)));
    const onBark = !!bark && bark.n.y >= Math.cos(barkSlope) - 1e-3;
    if (onBark && !(hit && gn.y >= Math.cos(barkSlope) - 1e-3)) gn.copy(bark.n);
    p.grounded = onBark || !!hit || this.footing(p, gn, CFG.WALK_SLOPE);
    // what is under the middle can be steeper than the body stands on (an edge seen past a log): the legs then push across
    if (gn.normalize().y < Math.cos(onBark ? barkSlope : CFG.WALK_SLOPE) - 1e-3) gn.set(0, 1, 0);
    // past that (or with no control), bark still drags on the soles as they slide: up to BOOT_BARK_MU times the push
    // between them, against the slide over the bark
    if (bark && (!control || !p.grounded)) this.barkDrag(p, bark, dt, v);
    if (!control) { if (p.grounded) body.setLinvel({ x: v.x * 0.8, y: v.y, z: v.z * 0.8 }, true); return; }
    const speed = CFG.WALK * (p.inj >= INJ.HURT ? 0.45 : 1);
    const sy = Math.sin(inp.yaw), cy = Math.cos(inp.yaw);
    // yaw 0 looks toward -Z; forward = (-sin, 0, -cos), right = (cos, 0, -sin)
    let wx = (-sy * inp.my + cy * inp.mx) * speed, wz = (-cy * inp.my - sy * inp.mx) * speed;
    const wl = Math.hypot(wx, wz); p.walk = wl > 0.1 && p.grounded ? { x: wx / wl, z: wz / wl } : null;   // for grabStep's steering
    if (p.grounded) {
      // The legs: they push the body toward the walking velocity with at most LEG_FORCE along the ground. The body
      // has no friction of its own, so this is all its traction: what it pushes or pulls (the chipper, a log) gets
      // that force at most, either way, and what pulls on it (a held rope) moves it once past that.
      // They work in the plane of the ground (normal gn): the walk keeps its speed across the map and follows the
      // slope, and the legs also hold against the part of gravity along the slope, so a player standing on a hill
      // stays put (up to WALK_SLOPE: at 45° that takes P_MASS·g·sin 45°, about 590 N of the LEG_FORCE).
      // The hold is a force, not an impulse, so the solver spreads it over the step as it does gravity (an impulse
      // that cancelled this step's gravity up front left the body creeping a few cm/s up the hill).
      const nx = gn.x, ny = gn.y, nz = gn.z, m = CFG.P_MASS, g = CFG.GRAVITY;
      let wy = -(nx * wx + nz * wz) / ny;                                    // the walk, along the slope
      // on wood the walk climbs or drops as the wood's grain does (D186): on a round limb the face under the body
      // tilts across the limb, and a walk along that face would run into the bark and be pushed off sideways
      const wcol = onBark ? bark.col : hit && sim.colSeg.has(hit.collider.handle) ? hit.collider : null;
      const wseg = wcol && sim.world.segs.get(sim.colSeg.get(wcol.handle));
      if (wseg) {
        const a = sim.segDirToWorld(wseg, segAxis(wseg), _d), ah = Math.hypot(a.x, a.z);
        if (ah > 1e-3 && Math.abs(a.y) / ah <= Math.tan(barkSlope)) wy = a.y / ah * (wx * a.x + wz * a.z) / ah;
        // ...and stands still on the wood, not in the air: a limb that sways or sags carries the walker with it
        const u = woodVel(wcol, t.x, t.y - CFG.P_HALF - CFG.P_RADIUS, t.z, _e);
        v.x -= u.x; v.y -= u.y; v.z -= u.z;
      }
      const vn = v.x * nx + v.y * ny + v.z * nz;                             // v off the plane is the contact's business
      const ix = m * (wx - (v.x - vn * nx)), iy = m * (wy - (v.y - vn * ny)), iz = m * (wz - (v.z - vn * nz));
      const hx = -m * g * ny * nx, hy = m * g * (1 - ny * ny), hz = -m * g * ny * nz;   // −(gravity along the plane)
      // the hold comes first (at 45° it takes about 590 N); the walk, a push or a pull gets what is left of LEG_FORCE
      const hl = Math.hypot(hx, hy, hz), fh = hl > CFG.LEG_FORCE ? CFG.LEG_FORCE / hl : 1;
      const room = Math.max(0, CFG.LEG_FORCE - hl * fh) * dt, il = Math.hypot(ix, iy, iz), fi = il > room ? room / il : 1;
      body.applyImpulse({ x: ix * fi, y: iy * fi, z: iz * fi }, true);
      body.addForce({ x: hx * fh, y: hy * fh, z: hz * fh }, true);
      if (pressed.jump) { const u = body.linvel(); body.setLinvel({ x: u.x, y: CFG.JUMP, z: u.z }, true); }
    }
    // sliding on ground too steep to stand on (a ledge face): a jump still pushes off it, so a ledge just over
    // jump height can be scrambled up in two or three jumps; a wall (steeper than JUMP_SLOPE) gives no footing
    // (the push has nothing into the face: the feet push off it, not through it)
    else if (pressed.jump && (_c.set(0, 0, 0), this.footing(p, _c))) {
      const j = _b.set(wx, Math.max(v.y, CFG.JUMP), wz), into = j.dot(_c);
      if (into < 0) j.addScaledVector(_c, -into);
      body.setLinvel({ x: j.x, y: j.y, z: j.z }, true);
    }
    else body.setLinvel({ x: v.x + (wx - v.x) * 0.02, y: v.y, z: v.z + (wz - v.z) * 0.02 }, true);
  }

  /** What the buttons do on the ground: it depends on what is looked at (no tools). */
  act(p, inp, dt, pressed, aim) {
    const sim = this.sim, control = true;
    const rope = sim.rope;
    // the rope tail is taken with {rig} (D117), unless the wood looked at has a rigging action of its own (tie, untie, take the block down)
    const tail = rope.nearDevice(p) && rope.holder < 0 && !p.grab && !rope.prompt(p, aim).includes('{rig}');
    let first = '';
    if (pressed.rig && tail) { p.mode = MODE.ROPE; rope.holder = p.id; pressed.rig = false; }
    if (pressed.rig) rope.place(p, aim);
    const reach = aim && aim.dist < CFG.REACH;
    // a tube salad in hand goes first: {interact} on another player gives it to them (it takes the press)
    const sal = this.salad(p, inp, pressed);
    // water bags, tether ropes, fire hoses and hydrants (sim/water.js, D187, D202): in hand or looked at, they have {interact}
    const wat = control ? sim.water.act(p, pressed, aim) : '';
    // G.O.E. (D118): {interact} on the red button on his right shoulder switches him off or on; switched off, anywhere else grabs him
    // {rig} takes the tail; {interact} keeps doing whatever it does here (the take-tail hint rides alongside)
    // (a G.O.E. can grab a limp body, to pick up what was knocked out of his hands, D179; never presses a button)
    const bot0 = !p.grab && !p.chips ? this.aimBot(p) : null, bot = bot0 && !(p.bot && bot0.button) ? bot0 : null;
    const ld = !p.grab && !p.chips ? sim.loader.aim(p) : null;
    // the G.O.E. printer on the log truck (D167): {interact} on it prints one, pushed off the truck toward you, switched off
    const printer = !p.grab && !p.chips && !p.bot && !bot && sim.goe.aimPrinter(p);
    const cab = !printer && !p.grab && !p.chips && !p.bot && !bot ? sim.goe.aimCab(p) : null;
    // the radio boxes on the bay's wall (D180): {interact} on one takes over the G.O.E. on it
    const radio = !printer && !cab && !p.grab && !p.chips && !p.bot && !bot ? sim.goe.aimRadio(p) : -1;
    // holding loose wood or a limp body, looking at a G.O.E. who is up and about (anyone's): {interact} hands it to him (D178)
    const hand = p.grab && !p.bot ? sim.goe.aimHand(p) : null;
    if (wat) first = wat;
    else if (printer) {
      const st = sim.goe.printerState();
      if (pressed.interact && st === 'print') { p.chLock.add('lanyard'); sim.goe.press(p); }
      first = st === 'print' ? '{interact}: print a G.O.E.' : st === 'busy' ? 'Printing a G.O.E....' : `${CFG.GOE_MAX} G.O.E.s are out already: no more`;
    } else if (cab) {
      // the driver's side of the printer bay (D170): the stool sits you down; the control panel does nothing yet
      if (pressed.interact && cab === 'stool') { p.chLock.add('lanyard'); sim.goe.sit(p); }
      first = cab === 'stool' ? '{interact}: sit' : 'Printer control panel (not wired up yet)';
    } else if (radio >= 0) {
      const g = sim.goe.radioBot(radio), own = g && this.list.get(g.owner);
      if (pressed.interact) { p.chLock.add('lanyard'); sim.goe.take(radio, p); }
      first = !g ? `G.O.E. radio ${radio + 1}: no G.O.E. on it` : g.owner === p.id ? `G.O.E. radio ${radio + 1}: he works for you`
        : `{interact}: take over G.O.E. on radio ${radio + 1}` + (own && !own.bot ? ` (works for ${this.name(own.id)})` : '');
    } else if (bot && bot.o.fed) {
      first = `${this.name(bot.o.id)} is going into the chipper`;      // (D175: his button does nothing now)
    } else if (bot && (bot.button || (bot.o.box && !bot.o.rise))) {
      const nm = this.name(bot.o.id);
      if (pressed.interact) {
        p.chLock.add('lanyard');
        if (bot.button) { this.setPower(bot.o, !this.isOn(bot.o)); this.sim.goe.switched(bot.o, p); }
        else { p.grab = { bot: bot.o.id, p: bot.local, L0: Math.max(0.2, this.hands(p, _a).distanceTo(bot.point)), prev: 0 }; bot.o.movedBy = p.id; }
      }
      first = bot.button ? (!this.isOn(bot.o) ? `{interact}: switch ${nm} on` : `{interact}: switch ${nm} off`) : `{interact}: grab ${nm}`;
    } else if (hand) {
      const nm = this.name(hand.g.id);
      if (pressed.interact && !hand.busy) { p.chLock.add('lanyard'); sim.goe.hand(hand, p); }
      first = hand.busy ? `${nm} ${hand.busy}` : `{interact}: hand to ${nm}`;
    } else if (ld && !p.chips && !p.grab) {
      // the grapple loader: {interact} anywhere on it steps up onto its platform and takes the controls
      if (pressed.interact) { sim.loader.mount(p); p.chLock.add('lanyard'); }
      first = '{interact}: drive loader';
    } else if (p.chips > 0 && !p.grab) {
      // hands full of chips: {interact} takes more off the pile looked at, while there is room, or puts them all down
      // At a chip bin: open, they are tipped in (and gone: it has no bottom); shut, the press opens its lid first.
      const pile = control ? sim.chipper.aimPile(p) : -1, room = p.chips < CFG.CHIP_CARRY - 1e-5;
      const bn = control ? sim.bins.aim(p) : null, bOpen = bn && sim.bins.open(bn.k);
      if (pressed.interact) {
        if (bn && bOpen) { sim.emit({ t: 'chips', dump: +p.chips.toFixed(5) }); sim.awards.credit('bin', p.id, p.chips); p.chips = 0; }
        else if (bn) sim.bins.toggle(bn.k);
        else if (pile >= 0 && room) sim.chipper.take(p, pile); else sim.chipper.drop(p);
        p.chLock.add('lanyard');
      }
      first = bn ? (bOpen ? '{interact}: tip in' : '{interact}: open lid') : pile >= 0 && room ? '{interact}: more chips' : '{interact}: drop chips';
    } else {
      // {interact} toggles holding the wood. Letting go does not start a lanyard throw until the button is
      // released; a press that grabs standing wood and keeps being held goes on to throw the lanyard.
      // At the chipper: with wood in hand it feeds it in; at its grip it takes hold of the chipper.
      const ca = control ? sim.chipper.aim(p) : null, atChip = ca && ca.dist < CFG.REACH;
      const atRack = atChip && ca.rack && !p.grab;
      const pile = control && !p.grab ? sim.chipper.aimPile(p) : -1;      // a chip pile within reach
      const bn = control && !p.grab ? sim.bins.aim(p) : null;              // a chip bin within reach: its lid or its handle
      const wood = p.grab && !p.grab.chip ? sim.world.segs.get(p.grab.seg) : null;
      const loose = wood && !sim.world.pieces.get(wood.piece).fixed;
      // what {interact} would grab: the wood looked at, or, just missing loose wood, the nearest in the grab cone
      const gaim = p.grab || !control ? null : reach ? aim : sim.coneAim(p);
      // a G.O.E. in hand held up to a chipper's mouth goes in (D169)
      const hb = p.grab && p.grab.bot !== undefined ? this.list.get(p.grab.bot) : null;
      const botMouth = hb && hb.bot && !hb.fed ? sim.chipper.mouthNear(hb.body.translation(), CFG.CHIP_BOT_R) : null;
      const by = p.bot ? sim.goe.credit(p) : p.id;      // fed by a G.O.E. it was handed to: whoever handed it (D178)
      if (pressed.interact && botMouth) { botMouth.feedBot(hb, p.grab.p, by); p.grab = null; p.chLock.add('lanyard'); }   // on the winch (D175)
      else if (pressed.interact && wood && atChip) {
        if (loose) { ca.u.feed(wood.piece, wood.id, p.grab.p, by); sim.awards.touch(wood.piece, by); sim.awards.touchChipper(ca.u.k, by); p.grab = null; p.chLock.add('lanyard'); }
        else this.say(p, 'Only loose wood can go in the chipper');
      } else if (pressed.interact && p.grab) { p.grab = null; p.chLock.add('lanyard'); }
      else if (pressed.interact && atRack) {
        if (!p.held) { p.held = 'salad'; this.say(p, 'A tube salad: {eat} eats it, {interact} on someone gives it to them'); }
        p.chLock.add('lanyard');
      }
      else if (pressed.interact && atChip && ca.grip) this.grabChipper(p, ca);
      else if (pressed.interact && bn && bn.part === 'lid') { sim.bins.toggle(bn.k); p.chLock.add('lanyard'); }
      else if (pressed.interact && bn && bn.part === 'handle') this.grabBin(p, bn);
      else if (pressed.interact && pile >= 0) { sim.chipper.take(p, pile); p.chLock.add('lanyard'); }
      else if (pressed.interact && gaim) this.grabStart(p, gaim);
      // the weight of the wood in hand, or of loose wood looked at, goes on the button (nothing for wood still on the tree)
      const kg = (piece) => { const m = sim.weightOf(piece); return isFinite(m) ? ` {mass:${Math.round(m)}}` : ''; };
      if (botMouth) first = '{interact}: feed G.O.E.';
      else if (wood && atChip) first = loose ? '{interact}: feed' + kg(wood.piece) : 'Only loose wood can go in the chipper';
      else if (p.grab) first = p.grab.chip || p.grab.bin !== undefined || p.grab.bot !== undefined ? '{interact}: let go   {move}: tow' : '{interact}: let go' + (wood ? kg(wood.piece) : '');
      else if (atRack) first = p.held ? '' : '{interact}: take salad';
      else if (atChip && ca.u.seized()) first = 'The chipper\'s rollers have seized on wood too heavy for it: saw it smaller';
      else if (atChip) first = ca.grip ? '{interact}: grab chipper' : 'Chipper: grab a limb, then {interact|feed} here to feed it in. Its grip is at the front';
      else if (bn) first = bn.part === 'lid' ? (sim.bins.lidAngle(bn.k) > 2 ? '{interact}: shut lid' : '{interact}: open lid')
        : bn.part === 'handle' ? '{interact}: grab bin' : 'Chip bin: {interact} on its lid opens it, its handle moves it. Chips in it are gone';
      else if (pile >= 0) first = '{interact}: take chips';
      else first = gaim ? '{interact}: grab' + kg(sim.world.segs.get(gaim.seg).piece) : '';
    }
    if (reach) {
      const s = sim.world.segs.get(aim.seg);
      // the standing tree, or wood cracked off it but still held by fibres (D127): both stand, both can be climbed
      const standing = sim.structure.isHeld(s.piece);
      if (standing && p.inj < INJ.HURT) {
        const loc = sim.segToLocal(s, aim.point), tt = Math.min(1, Math.max(0, segParam(s, loc)));
        if (segRadius(s, tt) >= CFG.SPUR_MIN_R) {
          if (!p.chLock.has('lanyard')) first += '   hold {interact}: spur in';
          if (this.hold(p, 'lanyard', inp.hi, CFG.LANYARD_TIME, dt)) {
            const ax = segAxis(s), c = lerp3(s.a, s.b, tt);
            // side = from the stem toward the player, perpendicular to the stem
            const bt = p.body.translation(), pl = sim.segToLocal(s, bt);
            let side = [pl[0] - c[0], pl[1] - c[1], pl[2] - c[2]];
            const d = side[0] * ax[0] + side[1] * ax[1] + side[2] * ax[2];
            side = perp(side.map((x, i) => x - ax[i] * d), ax);
            this.toClimb(p, s.id, tt, side);
          }
        }
      } else if (standing) first += '   (too hurt to climb)';
    }
    if (p.ch && p.ch.kind === 'lanyard') first = 'keep holding {interact}: spur in';
    if (tail) first = first ? first + '   {rig}: take tail' : '{rig}: take tail';
    this.grabStep(p, dt);
    p.prompt = this.extras(p, aim, (sal && first ? sal + '   ' + first : sal || first));
  }

  climb(p, inp, dt, control, pressed, aim) {
    const sim = this.sim, w = sim.world, cl = p.cl;
    let s = w.segs.get(cl.seg);
    if (!s) { this.toGround(p); return; }
    let fixed = w.pieces.get(s.piece).fixed;
    // wood that has cracked but is still held by fibres can be climbed on; wood that has come free is a ride
    const held = sim.structure.isHeld(s.piece);
    if (!held && !p.ride) p.ride = { max: 0, still: 0, prev: null };
    if (held) p.ride = null;
    // letting go of the lanyard is letting go of the tree: it takes a held {drop}, so a stray press cannot kill
    if (this.hold(p, 'letgo', control && inp.hd, CFG.LETGO_TIME, dt)) {
      const v = fixed ? null : sim.bodies.get(s.piece).velocityAtPoint(p.body.translation()); this.toGround(p, v); return;
    }
    let first = '';
    if (control && pressed.rig) sim.rope.place(p, aim);
    if (control && !p.ride && aim && aim.dist < CFG.REACH) {
      // throw the lanyard round another stem within reach: the way past a union
      const s2 = w.segs.get(aim.seg), loc = sim.segToLocal(s2, aim.point), t2 = Math.min(1, Math.max(0, segParam(s2, loc)));
      if (sim.structure.isHeld(s2.piece) && segRadius(s2, t2) >= CFG.SPUR_MIN_R && (s2.id !== s.id || Math.abs(t2 - cl.t) * segLen(s) > 0.3)) {
        first = 'hold {interact}: move lanyard';
        if (this.hold(p, 'lanyard', inp.hi, CFG.LANYARD_TIME, dt)) {
          const c = lerp3(s2.a, s2.b, t2), pl = sim.segToLocal(s2, p.body.translation());
          cl.seg = s2.id; cl.t = t2; cl.side = perp([pl[0] - c[0], pl[1] - c[1], pl[2] - c[2]], segAxis(s2));
          s = s2;
        }
      }
    }

    if (control && !p.ride) {
      // the movement rule is shared with a client predicting its own climber (model/climb.js, D103)
      const axW = sim.segDirToWorld(s, segAxis(s), _a);
      const r = climbMove(w, cl, inp.my, inp.mx, climbSign([axW.x, axW.y, axW.z], inp.yaw), dt,
        (rs) => { sim.segToWorld(rs, rs.a, _b); return _b.y < sim.groundY(_b.x, _b.z) + 0.6; },
        jointLink([...sim.structure.live.values()].map((j) => [j.rootSeg, j.parentSeg])));
      if (r.msg) this.say(p, r.msg);
      if (r.out === 'land') { this.land(p, r.s); return; }
      if (r.out === 'off') { this.offTheEnd(p, r.s, fixed); return; }
      s = r.s;
      fixed = w.pieces.get(s.piece).fixed;      // (it may have crossed a live joint onto cracked wood, or back)
    }
    // on wood that moves, the climber goes with it and does not shove it (as onSplit does when it starts moving)
    if (held && p.col.isSensor() === fixed) p.col.setSensor(!fixed);

    // pose derived from (segment, t, side)
    const c = lerp3(s.a, s.b, cl.t), d = segRadius(s, cl.t) + CFG.STANDOFF;
    const pos = sim.segToWorld(s, [c[0] + cl.side[0] * d, c[1] + cl.side[1] * d, c[2] + cl.side[2] * d], _a);
    // feet on the ground, getting closer to it as the climber moves (down the stem, or round it on a slope): landed
    const gap = pos.y - CFG.P_HALF - CFG.P_RADIUS - sim.groundY(pos.x, pos.z), gap0 = cl.gap;
    cl.gap = gap;
    if (held && control && (inp.mx || inp.my) && gap < 0.05 && gap0 !== undefined && gap < gap0 - 1e-4) { this.land(p, s); return; }
    p.body.setNextKinematicTranslation(pos);
    if (held) {
      // the climber's weight goes into whatever wood the spurs are in; moving bounces it
      const dyn = control && (inp.mx || inp.my) ? CFG.CLIMB_BOUNCE : 1;
      // The climber is a force here, not a mass. So that their weight cannot drive light wood down faster
      // than they could fall themselves, it fades out as the wood under them accelerates downward.
      const vy = (pos.y - (cl.py ?? pos.y)) / dt, ay = (vy - (cl.vy ?? vy)) / dt;
      cl.py = pos.y; cl.vy = vy; cl.ad = (cl.ad || 0) + 0.1 * (-ay - (cl.ad || 0));
      const share = fixed ? 1 : Math.max(0, Math.min(1, 1 - cl.ad / CFG.GRAVITY));
      sim.applyForce(s.id, sim.segToWorld(s, c, _b), _c.set(0, -CFG.P_MASS * CFG.GRAVITY * dyn * share, 0));
      const sal = control ? this.salad(p, inp, pressed) : '';    // a salad can be eaten (or handed over) on spurs too
      p.prompt = (control ? this.extras(p, aim, sal && first ? sal + '   ' + first : sal || first) + '   ' : '') + '{move}: climb   hold {drop}: let go';
    } else {
      // riding a falling piece because we are lanyarded to it
      const rd = p.ride;
      if (rd.prev) {
        const sp = pos.distanceTo(rd.prev) / dt;
        rd.max = Math.max(rd.max, sp);
        rd.still = sp < 0.4 ? rd.still + 1 : 0;
        if (rd.still > 20 && rd.max > 1) {
          const dv = rd.max; this.toGround(p);
          sim.toast(`You rode it down at {speed:${dv.toFixed(1)}}`, p.id);
          this.impact(p, dv);
          return;
        }
      }
      rd.prev = pos.clone();
      p.prompt = 'Lanyarded to a falling piece!   hold {drop}: let go';
    }
  }

  /** Climbed past the end of the wood: the lanyard comes off it and the climber falls. */
  offTheEnd(p, s, fixed) {
    const v = fixed ? null : this.sim.bodies.get(s.piece).velocityAtPoint(p.body.translation());
    this.toGround(p, v);
    this.sim.toast('You climbed off the end of the wood and the lanyard came off', p.id);
  }

  // ---- after physics: read impacts on dynamic players ----
  post(dt) {
    for (const p of this.list.values()) {
      if (p.place) this.placeClear(p);
      if (p.mode === MODE.CLIMB || p.mode === MODE.DRIVE || p.mode === MODE.CLAW || p.mode === MODE.SEAT) continue;    // (a driver's jolts: sim/loader.js post)
      const v = p.body.linvel();
      if (p.box) {                     // a limp box feels nothing (fallen out of the world: put back where it was)
        const t = p.body.translation();
        if (t.y < this.sim.groundY(t.x, t.z) - 20) { const c = this.safeSpot(p, t.x, t.z, 0, 0.3); p.body.setTranslation({ x: c[0], y: c[1], z: c[2] }, true); p.body.setLinvel({ x: 0, y: 0, z: 0 }, true); }
        continue;
      }
      const dv = Math.hypot(v.x - p.vPre.x, v.y - p.vPre.y, v.z - p.vPre.z);
      if (dv > CFG.DV_SHAKEN && !this.soft(p)) this.impact(p, dv);
      const t = p.body.translation();
      if (t.y < this.sim.groundY(t.x, t.z) - 20) this.toSpawn(p);
    }
  }

  aux() {
    const out = [];
    for (const p of this.list.values()) {
      const s = p.saw;
      out.push({
        id: p.id, m: p.mode, inj: p.inj, sk: p.shakenT > 0 ? 1 : 0, ck: +(p.chips || 0).toFixed(4), hd: p.held ? 1 : 0, gk: p.grab && p.grab.chip ? p.grab.k || 0 : 0, gr: p.grab && p.grab.bot === undefined ? [p.grab.chip ? -1 : p.grab.bin !== undefined ? -2 - p.grab.bin : p.grab.seg, ...p.grab.p.map((x) => +x.toFixed(3))] : 0, gb: p.grab && p.grab.bot !== undefined ? [p.grab.bot, ...p.grab.p.map((x) => +x.toFixed(3))] : 0, of: p.box ? (p.off ? 1 : 2) : 0, ch: p.ch ? +Math.min(1, p.ch.t / Math.max(1e-3, p.ch.need)).toFixed(2) : 0, yaw: +p.input.yaw.toFixed(2), pt: +p.input.pitch.toFixed(2), pr: p.prompt,
        // [seg, t, side, end stop, armed, riding]: enough for a client to carry on climbing from (net/predict.js)
        cl: p.cl ? [p.cl.seg, +p.cl.t.toFixed(5), p.cl.side.map((x) => +x.toFixed(4)), p.cl.end || 0, p.cl.armed ? 1 : 0, p.ride ? 1 : 0] : 0, n: p.inN || 0,
        dr: p.dr ? p.dr.slice(0, 5).map((x) => +x.toFixed(2)) : 0, dk: p.dr && p.dr[6] ? 1 : 0,   // the camera drone: [x, y, z, yaw, pitch]; dk: parked
        tx: p.typing ? 1 : 0,                                    // typing in the chat box: the phone in both hands (view/avatar.js)
        saw: s.on ? [...s.A.toArray(), ...s.b.toArray(), ...s.f.toArray(), s.stuck ? 1 : 0, s.cutting ? 1 : 0, s.len].map((x) => +x.toFixed(3)) : 0,
      });
    }
    return out;
  }
}

