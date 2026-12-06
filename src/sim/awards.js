// Stickers (achievements, D105, D106): the host watches the job and hands out stickers with 'award' events
// {k, tier, to: [player ids], job}. What has been handed out, and who did how much of the work, lives in the
// model (world.awards), not here, so a player who takes over as host (D104) carries on without handing anything
// out twice. Runs in a worker too: no DOM.
//
//   tree   share of the job tree chopped (model/world.js jobShares, as the HUD shows it: gone, or in loose pieces the
//          chipper (CHIP_CAPACITY, D66) or the loader (LOADER_MAX_LEN) can take, the stump once it is short enough to
//          rip out): brown at STICKER_T1, yellow at T2, green at T3. Only to players who did STICKER_SHARE of the
//          sawing (cross-section cut).
//   chip   share of the job tree chipped (chipped, swept away or loaded on the truck): bronze, silver, gold at the
//          same marks. Only to players who fed or loaded STICKER_SHARE of it (kg).
//   bin    the "100%" (gold, tier 1, if the cash is above zero when it is reached): share chucked (into bins or on
//          the truck) at STICKER_BIN. Only to players who put STICKER_SHARE of it there (chips into bins from their
//          feeds or by hand, logs on the truck counted as the chips they would have made).
//   skull  the player who went DOWN (once per job each)
//   salad  the player who has eaten STICKER_SALADS tube salads this job (one handed over counts for whoever ate it)
//   house, shed, fence, car, wreck (a chipper), hydrant (D202), mailbox (D212)   the player whose wood or runaway chipper broke one (D107). Wood is
//          the player's who last sawed it free, grabbed, punched or fed it; a chipper is the player's who last
//          towed it or started a feed into it (the feed is what drags it off).
//   cutself, cutother   the player who sawed through their own lanyard, or someone else's
//   wrongtree  the player who last sawed a neighbour's tree when it counted as felled (sim/damage.js)
//   broke    everyone in the game when the cash first goes below zero (once a job, not to anyone who joins later)
//   rigcut   on spurs, sawed free wood that has the rigging rope tied to it (D108)
//   lower    holding the rope tail, let down a piece of STICKER_LOWER_KG or more onto the ground, and nothing was
//            damaged (no 'damage' cost) for STICKER_LOWER_T seconds after
//   ground   the player who has cracked STICKER_GROUND dollars' worth of pavers, driveway and sidewalk slabs and street this job
//            (each the first time it cracks, at its *_COST): by landing hard on it, or with their wood, chipper or loader
//   print    pressed the button on the log truck's printer and a G.O.E. came out (sim/goe.js eject, D167)
//   prince   put a switched-off G.O.E. on the log truck, where he was taken away (the last to grab him or lift him in the
//            loader's claw, else his owner) (D169)
//   fulfilled  fed a G.O.E. into a chipper (D169)
//   perch    sawed free the wood you are lanyarded to; perchother: wood someone else is lanyarded to
//   timber   sawed through the standing job tree's stem (its trunk, the way it carries on from the base), so the
//            wood above parted from it: once the last fibres holding it let go (D176); the player's saw was there
//   notsorry the "Sorry, Not Sorry!" (D213): got the 100% with no Sorry sticker (model/stickers.js SORRY) yet this job
//   waterline, gasline  "Sorry" (D218): wood you sent dug a divot, or a stump you ripped out tore up, over a buried line
//   dug      "Called Before You Dug" (D218, D219): everyone here once DUG_FLAGS water and DUG_FLAGS gas flags are planted, each DUG_APART from others of its colour
//   honest   "Honest Mistake" (D213): has every Sorry sticker that this job's map makes possible (sorryHere)
//   stump, grabman, grablog   driving the loader: ripped out a stump; picked up a person (not a G.O.E.) in the
//            claw; took loose wood in the claw to carry (not wood too light to stay in it, nor wood too long, pinned)
// All but the tree and chipper tiers come once per player per job; cutother and perchother carry once: 1, and a
// player's browser keeps them only the first time ever (stickerui.js).

import { CFG, MODE } from '../config.js';
import { segMass, jobShares } from '../model/world.js';
import { tierOf, SORRY } from '../model/stickers.js';

export class Awards {
  constructor(sim) {
    this.sim = sim; this.owed = { chop: {}, chip: {}, bin: {} }; this.any = false;
    // who set what moving, for the breaking stickers (host only: a player who takes over starts these afresh)
    this.by = new Map();          // loose piece id -> player id
    this.chipBy = new Map();      // chipper k -> player id
    this.sawn = new Map();        // seg id -> player id who last sawed fibres of it
    this.held = new Map();        // piece id -> sawyer: sawn through the stem, still held by its fibres (Timber! when it parts or tips)
    this.lastSaw = -1;            // whoever sawed job wood last
    this.lastSawT = -1e9;         // ... at this tick
    this.yardSaw = new Map();     // yard tree (stand index) -> player who last sawed it
    this.lowered = new Set();     // pieces already let down (one try each)
    this.landing = null;          // {id, piece, until, dmg}: a heavy piece let down, waiting to see that nothing broke
    this.paving = new Map();      // player id -> $ of paving they cracked this job
  }

  /** A new job (a tree has just grown): nothing handed out yet. */
  begin() {
    this.owed = { chop: {}, chip: {}, bin: {} }; this.any = false;
    this.by.clear(); this.chipBy.clear(); this.sawn.clear(); this.held.clear(); this.lastSaw = -1; this.lowered.clear(); this.landing = null; this.yardSaw.clear(); this.paving.clear();
    this.sim.emit({ t: 'job', id: Math.random().toString(36).slice(2, 10) });
  }

  /** Player id's saw went through a fibre of segment seg. */
  sawed(id, seg) {
    this.sawn.set(seg, id);
    const s = this.sim.world.segs.get(seg); if (!s) return;
    if (!s.yd) { this.lastSaw = id; this.lastSawT = this.sim.tick; return; }
    const i = this.sim.damage.yard.get(s.piece); if (i !== undefined) this.yardSaw.set(i, id);
  }
  /** A neighbour's tree (stand index i) lost half its wood: a ghost tree for whoever sawed it. */
  wrongTree(i) { const id = this.yardSaw.get(i); if (id !== undefined) this.give('wrongtree', 0, [id]); }
  /** A mailbox post (stand index i) was felled: Sorry, Mailbox! for whoever sawed it (D212). */
  mailbox(i) { const id = this.yardSaw.get(i); if (id !== undefined) this.give('mailbox', 0, [id]); }
  /** Player id took hold of, punched or fed this piece: it is theirs now. */
  touch(piece, id) { if (piece !== undefined && !this.sim.world.pieces.get(piece)?.fixed) this.by.set(piece, id); }
  /** Player id towed chipper k or started a feed into it. */
  touchChipper(k, id) { this.chipBy.set(k || 0, id); }
  /** A new piece split off: it belongs to whoever sawed where it parted, else to whoever had the piece, else to the last sawyer. */
  onEvent(ev, info) {
    if (ev.t !== 'split' || !info.moved) return;
    const id = this.sawn.get(info.cutSeg) ?? this.by.get(info.oldPiece) ?? this.lastSaw;
    if (id >= 0) this.by.set(ev.newPiece, id);
    this.cutDown(ev, info);
  }
  /** Wood came free (players.onSplit has not moved anyone's lanyard yet): stickers for who sawed it. */
  cutDown(ev, info) {
    const sim = this.sim, w = sim.world, moved = new Set(info.moved);
    // the sawyer: whoever sawed where it parted, else whoever sawed job wood in the last 3 s
    let cutter = this.sawn.get(info.cutSeg);
    if (cutter === undefined && sim.tick - this.lastSawT < 3 / CFG.TICK) cutter = this.lastSaw;
    const p = cutter === undefined ? null : sim.players.list.get(cutter);
    if (!p) return;
    // (their own saw there, not the 3 s fallback; wood its fibres still hold has not come down yet: it counts once
    // the last of them lets go, and not at all if it settles back, D176)
    if (this.sawn.get(info.cutSeg) === p.id && this.throughStem(info)) { if (sim.partLive) this.held.set(ev.newPiece, p.id); else this.give('timber', 0, [p.id]); }
    const r = w.rope;
    if (p.mode === MODE.CLIMB && r.state === 2 && r.anchor.seg !== undefined && moved.has(r.anchor.seg)) this.give('rigcut', 0, [p.id]);
    for (const q of sim.players.list.values()) {
      if (!q.cl || q.mode !== MODE.CLIMB) continue;
      // the lanyard's segment as it will be after this split (the same remap players.onSplit makes)
      const on = moved.has(q.cl.seg) || (q.cl.seg === ev.seg && ev.at > 0 && q.cl.t > ev.at);
      if (!on) continue;
      if (q === p) this.give('perch', 0, [p.id]); else this.give('perchother', 0, [p.id], true);
    }
  }
  /** The last fibres holding piece id to the stem let go (structure.endJoint): Timber! if it was felled wood. */
  parted(id) { const p = this.held.get(id); if (p === undefined) return; this.held.delete(id); this.give('timber', 0, [p]); }
  /** Did this split go through the standing job tree's stem (the trunk, from its base up the way it carries on:
   *  model/world.js stemNext), so that all of it above the cut came off? The split has been made already. */
  throughStem(info) {
    const w = this.sim.world, pc = w.pieces.get(info.oldPiece);
    if (!pc || !pc.fixed) return false;
    const order = w.segsOf(info.oldPiece), base = order[0];
    if (!base || base.yd || base.pl) return false;
    // cut part way along a segment, its lower part stays on the stem; cut at its base, it hung from the stem's top
    const cs = w.segs.get(info.cutSeg);
    const last = cs && cs.piece === info.oldPiece ? cs.id : info.parent;
    if (last === undefined || last < 0) return false;
    let g = base.id;
    for (let n = 0; g !== null && n < 10000; n++) {
      if (g === last) break;
      g = w.stemNext(g);
    }
    if (g !== last) return false;
    if (last === info.cutSeg) return true;
    // cut at a joint: the wood that came off was the way the stem carried on there, not a branch
    return w.stemNext(last, [...w.kids(last), info.root]) === info.root;
  }
  /** The loader's claw (driven by player id) took what: 'stump', 'grabman' (a person) or 'grablog' (loose wood carried). */
  claw(what, id) { if (id !== undefined && id >= 0) this.give(what, 0, [id]); }
  /** Every few ticks: a heavy piece on the rope let down onto the ground by whoever holds the tail. */
  lowering() {
    const sim = this.sim, w = sim.world, r = w.rope;
    if (this.landing) {
      const L = this.landing;
      if (w.damage > L.dmg) this.landing = null;                     // something broke: no sticker
      else if (sim.tick >= L.until) { this.give('lower', 0, [L.id]); this.landing = null; }
      return;
    }
    const holder = sim.rope.holder;
    if (r.state !== 2 || r.anchor.seg === undefined || holder < 0) return;
    const s = w.segs.get(r.anchor.seg); if (!s) return;
    const piece = s.piece;
    if (w.pieces.get(piece)?.fixed || this.lowered.has(piece)) return;
    let m = 0; for (const g of w.segsOf(piece)) m += segMass(g) + g.leaf;
    if (m < CFG.STICKER_LOWER_KG) return;
    let down = false;
    for (const g of w.segsOf(piece)) {
      for (const c of sim.colsOf(g.id)) sim.rapier.contactPair(sim.groundCol, c, (man) => { if (man.numContacts() > 0) down = true; });
      if (down) break;
    }
    if (!down) return;
    this.lowered.add(piece);
    this.landing = { id: holder, piece, until: sim.tick + Math.round(CFG.STICKER_LOWER_T / CFG.TICK), dmg: w.damage };
  }
  /** Who is to blame for collider h hitting something: the player behind that wood, chipper or loader, or -1. */
  culprit(h) {
    const sim = this.sim, seg = sim.colSeg.get(h);
    if (seg !== undefined) {
      const s = sim.world.segs.get(seg); if (!s) return -1;
      return sim.world.pieces.get(s.piece)?.fixed ? -1 : this.by.get(s.piece) ?? -1;
    }
    for (const u of sim.chipper.units) if (u && u.solid(h)) return this.chipBy.get(u.k) ?? -1;
    if (sim.loader.solid(h)) return sim.loader.lastDriver;      // the loader: whoever drove it last (still driving, or it rolled on)
    return -1;
  }
  /** Something of kind ('house', 'shed', 'fence', 'car', 'wreck', 'hydrant', 'mailbox') broke, hit by collider h. */
  broke(kind, h) { const id = this.culprit(h); if (id >= 0) this.give(kind, 0, [id]); }
  /** Player id cracked paving worth cost dollars (sim/damage.js): Sorry, Ground! once it adds up to STICKER_GROUND. */
  paved(id, cost) {
    if (id === undefined || id < 0 || !(cost > 0)) return;
    const n = (this.paving.get(id) || 0) + cost; this.paving.set(id, n);
    if (n >= CFG.STICKER_GROUND) this.give('ground', 0, [id]);
  }
  /** A power line snapped: a ghost bolt for whoever sawed it (id), else whoever's wood was on it lately (lines.js). */
  line(id) { if (id !== undefined && id >= 0) this.give('power', 0, [id]); }
  /** Player by sawed through victim's lanyard. */
  lanyard(by, victim) { if (by === victim) this.give('cutself', 0, [by]); else this.give('cutother', 0, [by], true); }

  /** Player id did n of kind ('chop': m² of job wood sawn through; 'chip': kg of job wood they fed chipped;
   *  'bin': m³ of chips into bins, from their feeds or by hand). */
  credit(kind, id, n) {
    if (!(n > 0) || id === undefined || id < 0 || !this.sim.world.awards.job) return;
    this.owed[kind][id] = (this.owed[kind][id] || 0) + n; this.any = true;
  }

  /** once: the player's browser keeps it only the first time ever. */
  give(k, tier, ids, once = false) {
    const A = this.sim.world.awards, got = A.got[k] || {};
    if (!A.job) return;
    const to = ids.filter((id) => (got[id] ?? -1) < tier);
    if (to.length) this.sim.emit({ t: 'award', k, tier, to, job: A.job, ...(once ? { once: 1 } : {}) });
  }

  /** A player went DOWN. */
  down(id) { this.give('skull', 0, [id]); }
  /** Player id ate a tube salad (their own, or one handed to them). */
  ate(id) {
    const A = this.sim.world.awards; if (!A.job) return;
    this.sim.emit({ t: 'ate', id });
    if ((A.ate[id] || 0) >= CFG.STICKER_SALADS) this.give('salad', 0, [id]);
  }

  /** The players here who did at least STICKER_SHARE of this kind of work. */
  workers(kind) {
    const W = this.sim.world.awards.work[kind] || {};
    let tot = 0; for (const k in W) tot += W[k];
    if (!(tot > 0)) return [];
    return [...this.sim.players.list.keys()].filter((id) => (W[id] || 0) >= CFG.STICKER_SHARE * tot - 1e-12);
  }

  /** Every half second or so: the work done since last time into the model, then how far the job has got. */
  check() {
    const sim = this.sim, w = sim.world, A = w.awards, P = w.prog;
    // sawn-through stem still held by its fibres: Timber! once it has tipped over far enough to be coming down
    for (const [id, p] of this.held) {
      const j = sim.structure.live.get(id);
      if (!j || !w.pieces.has(id)) this.held.delete(id);
      else if (j.angle > CFG.STICKER_TIMBER_TIP) this.parted(id);
    }
    if (!(P.M > 0)) return;
    const cut = this.cut();
    if (Math.abs(cut - (P.cut || 0)) > 1e-4 * P.M || (cut === 0) !== !(P.cut > 0)) sim.emit({ t: 'chopped', kg: cut });
    if (!A.job) return;
    if (this.any) {
      const r = (o) => { const out = {}; for (const k in o) out[k] = +o[k].toPrecision(6); return out; };
      sim.emit({ t: 'work', chop: r(this.owed.chop), chip: r(this.owed.chip), bin: r(this.owed.bin) });
      this.owed = { chop: {}, chip: {}, bin: {} }; this.any = false;
    }
    const S = jobShares(P);
    const t = tierOf(S.chopped);
    if (t >= 0) this.give('tree', t, this.workers('chop'));
    const c = tierOf(S.chipped);
    if (c >= 0) this.give('chip', c, this.workers('chip'));
    // the 100%: gold if the job still has money left when it is reached (it stays gold whatever happens after)
    if (S.chucked >= CFG.STICKER_BIN) {
      const ids = this.workers('bin');
      this.give('bin', w.cash() > 0 ? 1 : 0, ids);
      // Sorry, Not Sorry!: the 100% with no Sorry sticker this job (kept if one comes after, D213)
      this.give('notsorry', 0, ids.filter((id) => !this.sorries(id).length));
    }
    // Called Before You Dug: enough water and gas flags planted, spread out (owner, D219); everyone here
    if (!A.got.dug && sim.pipes && sim.pipes.flagged()) this.give('dug', 0, [...sim.players.list.keys()].filter((id) => !sim.players.list.get(id).bot));
    // Honest Mistake: every Sorry this map allows, all earned this job by one player (D213)
    const need = this.sorryHere();
    if (need.length) {
      const honest = [...sim.players.list.keys()].filter((id) => { const got = new Set(this.sorries(id)); return need.every((k) => got.has(k)); });
      if (honest.length) this.give('honest', 0, honest);
    }
    // bankrupt: everyone here when the cash first goes below zero, once a job
    if (!A.got.broke && w.cash() !== null && w.cash() < 0) this.give('broke', 0, [...sim.players.list.keys()]);
  }

  /** The Sorry kinds player id has been given this job. */
  sorries(id) { const G = this.sim.world.awards.got; return [...SORRY].filter((k) => G[k] && G[k][id] !== undefined); }
  /** The Sorry kinds this job's map makes possible: there is one of the thing to break here. A Sorry kind not
   *  named below counts as possible (a new one added to SORRY is then needed for Honest Mistake). */
  sorryHere() {
    const sim = this.sim, w = sim.world;
    const mod = (f) => w.builds.some((b) => b.kind !== 'car' && b.kind !== 'wall' && b.kind !== 'mailbox' && b.mods.some(f));
    const can = {
      house: () => mod((m) => m.shape === 'room' || m.shape === 'found'),
      shed: () => mod((m) => m.shape === 'shed'),
      fence: () => w.builds.some((b) => b.kind === 'wall') || mod((m) => !['room', 'found', 'shed'].includes(m.shape)),
      car: () => w.builds.some((b) => b.kind === 'car'),
      mailbox: () => w.builds.some((b) => b.kind === 'mailbox'),
      wreck: () => !!(w.chipper && w.chipper.units.length),
      wrongtree: () => !!(w.stands && w.stands.list.some((s) => !s.k)),   // a tree, not a pole (k 1) or mailbox post (k 2)
      power: () => !!(w.lines && w.lines.list.length),
      hydrant: () => w.water.hydrants.length > 0,
      waterline: () => w.pipes.list.some((p) => p.k[0] === 'w'),
      gasline: () => w.pipes.list.some((p) => p.k[0] === 'g'),
      cutother: () => sim.players.list.size > 1,        // someone else's lanyard: not when playing alone
    };
    return [...SORRY].filter((k) => !can[k] || can[k]());
  }

  /** kg of the job tree still here in pieces the chipper can take whole (CHIP_CAPACITY) or the loader can lift
   *  (LOADER_MAX_LEN, not held on by live fibres), and the stump once it is short enough for the loader to rip out. */
  cut() {
    const sim = this.sim, w = sim.world;
    let done = 0;
    for (const pc of w.pieces.values()) {
      let m = 0;
      for (const s of w.segsOf(pc.id)) if (!s.yd) m += segMass(s) + s.leaf;
      if (!(m > 0)) continue;
      if (pc.fixed) { const st = sim.loader && sim.loader.stump(pc.id); if (st && !st.why) done += m; continue; }
      const kg = sim.weightOf(pc.id);
      if (kg <= CFG.CHIP_CAPACITY || (isFinite(kg) && (!sim.loader || sim.loader.lengthOf(pc.id) <= CFG.LOADER_MAX_LEN))) done += m;
    }
    return done;
  }

  /** Loose piece id is about to go on the log truck: whoever last had it (the loader's driver, mostly) loaded it. */
  hauled(id) {
    const w = this.sim.world; let kg = 0;
    for (const s of w.segsOf(id)) if (!s.yd) kg += segMass(s) + s.leaf;
    const by = this.by.get(id);
    this.credit('chip', by, kg);
    this.credit('bin', by, kg / CFG.DENSITY * CFG.CHIP_SWELL);    // as the chips it would have made
  }
}
