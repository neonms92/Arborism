// How hard the host's simulation is working (D221): the readout on the HUD, the same whether the sim runs on the
// page or in its own worker. Frame rate only measures drawing once the sim has its own thread, so this is the
// load figure: sim speed (simulated seconds per real second: 1 = full speed, below 1 the world runs in slow
// motion) and what a step costs (ms, mean and worst, and the share of the TICK budget), split into the wood
// (fibres, zones, colliders), Rapier and the rest. Runs in the main thread or a worker: no DOM.

import { CFG } from '../config.js';

export class SimLoad {
  constructor() { this.at = -1; this.tick = 0; this.last = null; }

  /** Called after stepping; every second or so returns a fresh report (and starts counting again), else null. */
  sample(sim, now = performance.now()) {
    if (this.at < 0) { this.at = now; this.tick = sim.tick; reset(sim.cost); return null; }
    const dt = (now - this.at) / 1000;
    if (dt < 1) return null;
    const c = sim.cost, n = Math.max(1, c.n);
    this.last = {
      speed: +((sim.tick - this.tick) * CFG.TICK / dt).toFixed(2),
      ms: +(c.ms / n).toFixed(2), max: +c.max.toFixed(1),
      wood: +(c.wood / n).toFixed(2), rapier: +(c.rapier / n).toFixed(2),
      share: +(c.ms / n / (CFG.TICK * 1000)).toFixed(2),
    };
    this.at = now; this.tick = sim.tick; reset(c);
    return this.last;
  }
}

function reset(c) { c.n = 0; c.ms = 0; c.max = 0; c.wood = 0; c.rapier = 0; }

/** The HUD's words for a report: always the speed and step cost; with debug on, the split too. */
export function loadText(L, dbg) {
  if (!L) return '';
  let s = `sim ${L.speed.toFixed(2)}x, ${L.ms.toFixed(1)} ms a step (${Math.round(L.share * 100)}%)`;
  if (dbg) s += ` [wood ${L.wood.toFixed(1)}, physics ${L.rapier.toFixed(1)}, rest ${Math.max(0, L.ms - L.wood - L.rapier).toFixed(1)}, worst ${L.max.toFixed(0)}]`;
  return s;
}
