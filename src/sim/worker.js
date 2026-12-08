// The host's simulation in its own thread (D221). The page (src/simhost.js) draws from what this sends, the way
// a joined player draws from the network: events in order, a transform snapshot and the aux state after every
// batch of steps. It also hands over what the network needs (the snapshots and aux packets due on their usual
// ticks), so the host page only forwards them. The page sends inputs, commands and changed CFG values.
// Runs in a Web Worker: no DOM, relative imports only (D41).

import { CFG } from '../config.js';
import { World } from '../model/world.js';
import { Sim } from './sim.js';
import { resume } from './resume.js';
import { encodeSnapshot } from '../net/snapshot.js';
import { SimLoad } from './load.js';

let sim = null, world = null, acc = 0, last = 0, timer = 0, stopped = false;
const load = new SimLoad();
const post = (m, tr) => self.postMessage(m, tr || []);

/** Events made since the last tick message go out now, ahead of whatever is posted next. */
function flush() {
  if (!sim.outbox.length) return;
  post({ t: 'tick', evs: sim.outbox, tick: sim.tick });
  sim.outbox = [];
}

function loop() {
  timer = 0;
  if (stopped || !sim) return;
  const now = performance.now();
  acc += Math.min(0.25, (now - last) / 1000); last = now;
  let n = 0;
  const net = [], tr = [];
  let netAux = null;
  while (acc >= CFG.TICK && n++ < 4) {
    acc -= CFG.TICK;
    sim.step();
    if (sim.tick % CFG.SNAP_EVERY === 0) { const b = encodeSnapshot(sim, sim.tick % CFG.FULL_EVERY === 0); net.push(b); tr.push(b); }
    if (sim.tick % CFG.AUX_EVERY === 0) netAux = sim.aux();
  }
  if (acc > CFG.TICK * 4) acc = 0;           // too far behind: the world runs in slow motion rather than lurching
  if (n) {
    const snap = encodeSnapshot(sim, true); tr.push(snap);
    post({ t: 'tick', tick: sim.tick, evs: sim.outbox, snap, aux: sim.aux(), net, netAux, load: load.sample(sim) }, tr);
    sim.outbox = [];
  }
  timer = setTimeout(loop, Math.max(0, (CFG.TICK - acc) * 1000));
}

function go() { last = performance.now(); acc = 0; if (!timer) loop(); }

// one message at a time, in order: a start or resume (which waits for Rapier) holds back what came after it
let queue = Promise.resolve();
self.onmessage = (e) => { queue = queue.then(() => handle(e.data)); };

async function handle(m) {
  if (!sim && m.t !== 'cfg' && m.t !== 'start' && m.t !== 'resume' && m.t !== 'stop') return;
  try {
    switch (m.t) {
      case 'cfg': Object.assign(CFG, m.v); break;
      case 'start': {                            // a new game: grow the world, add the host's player
        Object.assign(CFG, m.cfg);
        world = new World();
        sim = await Sim.create(world);
        sim.players.add(...m.me);
        sim.outbox = [];                         // (all of it is in the world sent now)
        post({ t: 'ready', id: m.id, tick: sim.tick, world: world.serialize() });
        go(); break;
      }
      case 'resume': {                           // Continue as host (D104): the world as this player last saw it
        Object.assign(CFG, m.cfg);
        world = new World(); world.load(m.world);
        sim = await Sim.create(world, { tree: false, terrain: !!world.terrain });
        resume(sim, m.keep);
        post({ t: 'ready', id: m.id, tick: sim.tick });
        go(); break;
      }
      case 'welcome':                            // a player joins: the world as it stands, after every event sent so far
        flush();
        post({ t: 'welcome', id: m.id, tick: sim.tick, world: world.serialize() });
        break;
      case 'add': sim.players.add(...m.a); break;
      case 'remove': sim.players.remove(m.pid); break;
      case 'look': sim.players.setLook(...m.a); break;
      case 'input': sim.players.setInput(m.pid, m.i, m.n); break;
      case 'chat': sim.chat(m.id, m.s); break;
      case 'toast': sim.toast(m.msg); break;
      case 'regrow': sim.regrow(); break;
      case 'skip': sim.skipTime(); break;
      case 'eval': {                             // the console's arb.simEval: poke at the live sim
        let v; try { v = (0, eval)(`(sim, world, CFG) => (${m.code})`)(sim, world, CFG); v = await v; v = JSON.parse(JSON.stringify(v ?? null)); } catch (err) { v = { error: String(err) }; }
        post({ t: 'evalr', id: m.id, v }); break;
      }
      case 'stop': stopped = true; clearTimeout(timer); self.close(); break;
    }
  } catch (err) {
    post({ t: 'error', msg: String(err && err.stack || err) });
  }
}
