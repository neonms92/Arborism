// DOM HUD: status line, prompt, rope panel, control hints; toasts go to the chat box (view/chat.js, D172).
// Prompts and toasts arrive from the host with {tokens}; each player sees the
// key or button name for the device they last touched.

import { CFG, INJ_NAME, MODE } from '../config.js';
import { jobShares, playerName } from '../model/world.js';

const $ = (id) => document.getElementById(id);
/** Colour of a job percentage (owner): red under 60 %, amber from 60, green from 90, blue from 99. */
export function pctColour(f) { return f >= 0.99 ? '#5ab4ff' : f >= 0.9 ? '#52d468' : f >= 0.6 ? '#ffb326' : '#ff5a4e'; }

// token -> [keyboard and mouse, gamepad, touch (the on-screen buttons of src/touch.js)]
const NAMES = {
  move: ['ESDF', 'Left stick', 'Left thumb'], look: ['Mouse', 'Right stick', 'Drag right'],
  interact: ['R', 'X', 'Action'], drop: ['C', 'B', 'Let go'], jump: ['Space', 'A', 'Jump'],
  rig: ['W', 'Y', 'Rig'], punch: ['G', 'RB', 'Punch'],
  raise: ['Right mouse', 'LT', 'Saw'], throttle: ['Left mouse', 'RT', 'Cut'],
  eat: ['Left mouse', 'RT', 'Eat salad'],
  spray: ['Left mouse', 'RT', 'Spray'],            // {throttle} with a coupled fire hose in hand and the saw not out (D202)          // {throttle} with a tube salad in hand and the saw not planted
  wraps: ['Up / Down arrows', 'D-pad up / down', 'Wrap + / −'],
  drone: ['Q', 'LB', 'Drone'],                    // the camera drone: launch, park, fly again (also the button top right)
  tether: ['T', 'D-pad down', 'Tether'],          // flying the drone: a rope over the branch under it (D187)
  menu: ['Tab', 'Back', '⚙'],
  chat: ['Enter', 'Start', 'the chat button'],   // the chat box (view/chat.js)
};
// on the rope tail the saw's buttons are not shown: the slider does their work
const TOUCH_ROPE = { raise: 'Slider up', throttle: 'Slider down' };
// flying the camera drone the buttons wear other captions (touch.js droneButtons)
const TOUCH_DRONE = { jump: 'Up', drop: 'Down', throttle: 'Fast', rig: 'Top view', punch: 'Iso view', interact: 'To case', drone: 'Park', tether: 'Tether' };
// quantities: kind -> [SI unit, imperial factor, imperial unit, decimals, metric factor (default 1)].
// Host text writes {kind:value} in SI.
const UNITS = {
  speed: ['m/s', 2.23694, 'mph', 1],
  len: ['m', 3.28084, 'ft', 1],
  mass: ['kg', 2.20462, 'lb', 0],
  force: ['kgf', 2.20462 / 9.81, 'lbf', 0],   // value in N
  vol: ['L', 0.264172, 'gal', 1],              // value in litres
  dia: ['cm', 39.3701, 'in', 0, 100],          // wood thickness, value in m
};
/** A quantity in SI as text in the units the HUD shows (CFG.IMPERIAL). */
export function qty(kind, v, dec) {
  const u = UNITS[kind]; if (!u) return String(v);
  const imp = CFG.IMPERIAL, x = imp ? v * u[1] : kind === 'force' ? v / 9.81 : v * (u[4] || 1);
  return `${x.toFixed(dec ?? (kind === 'dia' && x < 10 ? 1 : u[3]))} ${imp ? u[2] : u[0]}`;   // thin wood: a decimal
}
export const money = (v) => `$${Math.round(v).toLocaleString('en-US')}`;
/** How the job's budget was worked out, as one line of text (world.job from sim/damage.js). */
export function budgetMath(job) {
  if (!job) return '';
  const L = (v) => qty('len', v, 1), x = (job.h * job.d) / (job.rh * job.rd), y = job.rlot / job.lot;
  return `Budget ${money(job.budget)} = ${money(job.base)} (for a tree ${L(job.rh)} x ${L(job.rd)})`
    + ` × ${x.toFixed(2)} (this tree is ${L(job.h)} x ${L(job.d)})`
    + ` × ${y.toFixed(2)} (lots ${L(job.lot)} wide against ${L(job.rlot)}), to the nearest ${money(CFG.BUDGET_ROUND)}`;
}
/** The wage drain, worked out: players x WAGE per game hour, a game hour being DAY_LENGTH / 24 s. */
export function wageMath(n) {
  if (!(CFG.DAY_LENGTH > 0)) return 'no wages while time stands still';
  const hr = CFG.DAY_LENGTH / 24, per = n * CFG.WAGE;
  return `wages ${n} × ${money2(CFG.WAGE)} per game hour ÷ ${+hr.toFixed(1)} s = ${money2(per / hr)}/s`;
}
const money2 = (v) => `$${v.toFixed(2)}`;
export function describe(text, device, over) {
  const k = device === 'pad' ? 1 : device === 'touch' ? 2 : 0;
  text = text.replace(/\{(\w+):(-?[\d.e+-]+)\}/g, (m, kind, v) => (kind === 'money' ? money(+v) : UNITS[kind] ? qty(kind, +v) : m));
  // {interact|feed}: the key's name here; the words after | are the touch button's dimmed caption (touch.js actionLabel)
  return text.replace(/\{(\w+)(?:\|[^}]*)?\}/g, (m, t) => (over && over[t]) || (NAMES[t] ? NAMES[t][k] : m));
}

export class Hud {
  constructor(world) {
    this.world = world;
    this.status = $('status'); this.prompt = $('prompt');
    this.chat = null;            // the chat box (view/chat.js), set by main.js: toasts are its game lines
    this.ropeEl = $('rope'); this.keys = $('keys');
    this.ring = $('ringArc');   // channel progress round the reticle
    this.fps = 60; this.device = 'kb';
    this.top = $('top'); this.stacked = false;
  }

  /** The rope line as fixed-width slots (owner): each value has room to change width without the
   *  centred line jittering. Built once; update() only sets the slots' text. */
  buildRope() {
    const el = this.ropeEl; el.textContent = '';
    const span = (txt, cls, w) => {
      const e = document.createElement('span'); if (txt) e.textContent = txt;
      if (cls) e.className = cls; if (w) e.style.minWidth = w; el.appendChild(e); return e;
    };
    const fed = span('ROPE IN THE CHIPPER (cut it or take the block down to free it)  |  ');
    span('ROPE  tension '); const T = span('', 'rv', '7.5ch');
    span('  |  wraps '); const wraps = span('', 'rv', '2ch');
    span('  |  ');
    const held = span(); held.append('held by ');
    const who = document.createElement('span'); who.className = 'rv rn'; who.style.minWidth = '7ch'; held.appendChild(who);
    held.append(', holds ');
    const cap = document.createElement('span'); cap.className = 'rv'; cap.style.minWidth = '8.5ch'; held.appendChild(cap);
    const tied = span('tied off');
    span('  |  ');
    const tail = span('', 'rv rn', '14ch');
    return (this.ropeSlots = { fed, T, wraps, held, who, cap, tied, tail });
  }
  /** With the touch controls up, the prompt, rope line, network box and chat box leave the bottom
   *  (it belongs to the thumbs) and join the top-left column under the status lines, in this order. */
  stack(on) {
    if (on === this.stacked) return;
    this.stacked = on;
    for (const id of ['prompt', 'rope', 'net', 'chat']) { const e = $(id); if (e) (on ? this.top : document.body).appendChild(e); }
  }

  /** A game message: a line in the chat box, in this device's words for {tokens}. */
  toast(msg) { if (this.chat) this.chat.game(describe(msg, this.device)); }

  /** How far the job has got: the job tree chopped, chipped and chucked (model/world.js jobShares). */
  progress() {
    const el = this.progEl || (this.progEl = $('prog'));
    const S = jobShares(this.world.prog);
    const key = `${S.chopped.toFixed(4)} ${S.chipped.toFixed(4)} ${S.chucked.toFixed(4)}`;
    if (key === this.progKey) return;
    this.progKey = key;
    // to a tenth of a percent, rounded down (a big tree moves slowly; 99.96 % is not yet 100 %)
    const span = (f) => `<span style="color:${pctColour(f)}">${(Math.floor(f * 1000 + 1e-6) / 10).toFixed(1)}%</span>`;
    el.innerHTML = `Chopped: ${span(S.chopped)}, Chipped: ${span(S.chipped)}, Chucked: ${span(S.chucked)}`;
  }

  /** The network box (net/stats.js), top right on a joined client; null hides it. */
  net(lines) {
    const el = this.netEl || (this.netEl = $('net'));
    el.style.display = lines ? 'block' : 'none';
    if (lines) { const t = lines.join('\n'); if (el.textContent !== t) el.textContent = t; }
  }

  update(dt, aux, me, info, device) {
    this.device = device;
    this.stack(document.body.classList.contains('touchui'));
    const dbg = CFG.NET_STATS;   // network and debug figures (Tab menu); off by default
    this.fps += (1 / Math.max(dt, 1e-3) - this.fps) * 0.05;
    const a = aux && aux.pl.find((p) => p.id === me);
    let s = info;
    if (dbg) s += `  |  ${Math.round(this.fps)} fps`;
    const cash = this.world.cash();
    if (cash !== null) s += `  |  cash ${cash < 0 ? '-' : ''}${money(Math.abs(cash))}${dbg ? `, ${wageMath(aux ? aux.pl.length : 1)}` : ''}`;
    if (a && a.ck > 0) s += `  |  carrying ${qty('vol', a.ck * 1000, 0)} of chips`;
    if (a && a.hd) s += '  |  holding a tube salad';
    if (this.droneLine) s += `  |  ${this.droneLine}`;          // your camera drone, flying or parked (main.js)
    if (a) s += `  |  ${a.m === MODE.CLIMB ? 'on spurs, lanyard on' : a.m === MODE.ROPE ? 'on the rope' : a.m === MODE.DRIVE ? 'driving the loader' : a.m === MODE.CLAW ? "in the loader's claw" : a.m === MODE.SEAT ? 'on the printer stool' : 'on the ground'}  |  ${INJ_NAME[a.inj]}`;
    this.status.textContent = s;
    this.progress();
    this.prompt.textContent = a ? describe(a.pr, device, device === 'touch' ? (this.droneFly ? TOUCH_DRONE : a.m === MODE.ROPE ? TOUCH_ROPE : null) : null) : '';
    this.keys.style.display = device === 'touch' || this.droneFly ? 'none' : '';   // (flying the drone: the prompt has its keys)
    this.keys.textContent = describe('{move} move   {look} look   {interact} lanyard (hold)   {rig} block / tie   {punch} punch   {raise} saw   {drop} let go (hold)   {drone} drone   {chat} chat   {menu} settings', device);
    const ch = a ? a.ch || 0 : 0;
    this.ring.style.display = ch > 0 ? '' : 'none';
    if (ch > 0) this.ring.setAttribute('stroke-dashoffset', String(100 * (1 - ch)));

    const r = aux && aux.rope;
    if (r && this.world.rope.state === 2) {
      this.ropeEl.style.display = 'block';
      const cap = r.holder >= 0 ? Math.max(5, CFG.GRIP_MAX * r.grip) * Math.exp(CFG.ROPE_MU * 2 * Math.PI * r.wraps) : Infinity;
      const v = this.ropeSlots || this.buildRope();
      v.fed.style.display = r.fed ? '' : 'none';
      v.T.textContent = qty('force', r.T);
      v.wraps.textContent = String(r.wraps);
      v.held.style.display = r.holder >= 0 ? '' : 'none';
      v.tied.style.display = r.holder >= 0 ? 'none' : '';
      if (r.holder >= 0) { v.who.textContent = playerName(this.world, r.holder); v.cap.textContent = qty('force', cap); }
      // the last slot keeps its width when empty, so running/slack coming and going does not shift the line
      v.tail.textContent = r.run > 0.05 ? `running ${qty('speed', r.run)}` : r.slack > 0.05 ? `slack ${qty('len', r.slack)}` : '';
    } else this.ropeEl.style.display = 'none';
  }
}
