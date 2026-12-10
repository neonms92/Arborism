// The page's end of the host's simulation when it runs in its own thread (sim/worker.js, D221). The page keeps
// its own copy of the world, changed only by the events the worker sends, and draws from the worker's
// snapshots and aux the way a joined player draws from the network, only with no network in between.
// Commands go to the worker as messages, each after any CFG value changed on this page (the Tab menu edits CFG
// live; the worker has its own copy).

import { CFG } from './config.js';
import { Interp } from './net/snapshot.js';

export class WorkerSim {
  constructor() {
    this.w = new Worker(new URL('./sim/worker.js', import.meta.url), { type: 'module' });
    this.interp = new Interp();
    this.aux = null; this.load = null; this.tick = 0;
    this.sent = {};                    // the CFG values the worker has
    this.calls = new Map(); this.nextCall = 1;
    this.onTick = () => {};            // (m): events, snapshots and aux from a batch of steps
    this.w.onmessage = (e) => this.take(e.data);
    this.w.onerror = (e) => console.error('sim worker:', e.message || e);
  }

  /** A new game: the worker grows the world and adds the host's player (args of players.add). Resolves to the world. */
  static async start(me) {
    const s = new WorkerSim();
    const r = await s.call({ t: 'start', cfg: s.cfgAll(), me });
    s.tick = r.tick;
    return { sim: s, world: r.world };
  }

  /** Continue as host (D104): the worker builds the sim from this page's world and what this player last saw. */
  static async resume(world, keep) {
    const s = new WorkerSim();
    await s.call({ t: 'resume', cfg: s.cfgAll(), world, keep });
    return s;
  }

  cfgAll() { const v = {}; for (const k of Object.keys(CFG)) v[k] = this.sent[k] = clone(CFG[k]); return v; }

  /** The CFG values changed since the worker last heard. */
  syncCfg() {
    let v = null;
    for (const k of Object.keys(CFG)) {
      const x = CFG[k], o = this.sent[k];
      if (x === o || (typeof x === 'object' && x !== null && JSON.stringify(x) === JSON.stringify(o))) continue;
      (v || (v = {}))[k] = this.sent[k] = clone(x);
    }
    if (v) this.w.postMessage({ t: 'cfg', v });
  }

  post(m) { this.syncCfg(); this.w.postMessage(m); }
  /** A message the worker answers (start, resume, welcome, eval): resolves to its answer. */
  call(m) {
    const id = this.nextCall++;
    return new Promise((resolve) => { this.calls.set(id, resolve); this.post({ ...m, id }); });
  }

  take(m) {
    if (m.t === 'tick') {
      this.tick = m.tick;
      if (m.snap) this.interp.push(m.snap);
      if (m.aux) this.aux = m.aux;
      if (m.load) this.load = m.load;
      this.onTick(m);
      return;
    }
    if (m.t === 'error') { console.error('sim worker:', m.msg); return; }
    // answers: ready (start, resume), welcome, evalr
    const f = this.calls.get(m.id);
    if (f) { this.calls.delete(m.id); f(m.t === 'evalr' ? m.v : m); }
  }

  // ---- commands (the same as the calls on a Sim in this page) ----
  add(...a) { this.post({ t: 'add', a }); }
  remove(pid) { this.post({ t: 'remove', pid }); }
  setLook(...a) { this.post({ t: 'look', a }); }
  setInput(pid, i, n) { this.post({ t: 'input', pid, i, n }); }
  chat(id, s) { this.post({ t: 'chat', id, s }); }
  toast(msg) { this.post({ t: 'toast', msg }); }
  regrow() { this.post({ t: 'regrow' }); }
  skipTime() { this.post({ t: 'skip' }); }
  /** The world as it stands, for a joining player, after every event sent so far (they arrive before it). */
  welcome() { return this.call({ t: 'welcome' }); }
  /** Console: run `code` (an expression of sim, world, CFG) in the worker. */
  eval(code) { return this.call({ t: 'eval', code }); }
  stop() { this.w.postMessage({ t: 'stop' }); }
}

const clone = (x) => (typeof x === 'object' && x !== null ? JSON.parse(JSON.stringify(x)) : x);
