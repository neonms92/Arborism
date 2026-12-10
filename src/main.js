// Boot, lobby, main loop. The only file that knows about every module.
// See docs/DESIGN.md 1.3.

import * as THREE from '../vendor/three/three.module.js';
import { CFG, MODE } from './config.js';
import { World } from './model/world.js';
import { View } from './view/view.js';
import { Hud, describe, qty } from './view/hud.js';
import { groundY } from './model/terrain.js';
import { Menu } from './view/menu.js';
import { Input } from './input.js';
import { LeaveGuard } from './leave.js';
import { Net } from './net/net.js';
import { encodeSnapshot, Interp } from './net/snapshot.js';
import { NetStats, upCount, upLoss } from './net/stats.js';
import { ClimbPredict } from './net/predict.js';
import { AuxPacker, AuxUnpacker } from './net/auxpack.js';
import { WorkerSim } from './simhost.js';
import { SimLoad, loadText } from './sim/load.js';
import { todaySeed, otherSeed, seedNumbers } from './model/seed.js';
import { cleanName, cleanColor, playerName } from './model/world.js';
import { PLAYER_COLORS, PLAID_COLORS, PANTS_COLORS } from './view/avatar.js';
import { LinePoses } from './model/lines.js';
import { Stage } from './view/stage.js';
import { StickerBook, StickerUI } from './stickerui.js';
import { DronePilot, blockers, inTheWay } from './drone.js';
import { DroneButton } from './view/dronebtn.js';
import { Chat } from './view/chat.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);

const world = new World();
let view = null;
const menu = new Menu(() => view && view.applySettings(), () => {
  if (hosting()) { applySeed(); hosting().regrow(); } else hud.toast('Only the host can grow a new tree');
});     // also loads saved settings into CFG, before anything reads them
menu.world = world;
// the world seed: one word for the tree, the ground and the yards (model/seed.js). Wiktionary's Word of the
// Day for today's local date (D214), or ?seed=word. The lobby box and the Tab menu's box edit the same value.
CFG.WORLD_SEED = (q.get('seed') || '').trim().toLowerCase() || todaySeed();
/** Turn the seed word into the generators' numeric seeds, just before a tree grows. */
function applySeed() {
  const n = seedNumbers(CFG.WORLD_SEED);
  if (n) { CFG.TREE_SEED = n.tree; CFG.TERRAIN_SEED = n.terrain; CFG.YARD_SEED = n.yard; }
}
menu.onSeed = () => { $('seed').value = CFG.WORLD_SEED; };
menu.showSeed();
menu.onSkip = () => { if (hosting()) hosting().skipTime(); else hud.toast('Only the host can change the time of day'); };
// the Tab menu's buttons that act for this player go to the host as presses, like any other (sim/players.js)
menu.onChipper = () => { input.state.c.buyChip++; };
menu.onRespawn = () => { input.state.c.respawn++; };
menu.onBin = () => { input.state.c.buyBin = (input.state.c.buyBin || 0) + 1; };   // the host buys it: joined players can too
// the camera drone (src/drone.js, D145, D146): flown here, its pose sent with the input; the button top right (or Q /
// LB) is a {drone} press: it asks the host for one, or parks it and flies it again
const pilot = new DronePilot(world);
// what else its trips go round, where it is drawn now (these move): the chippers, the loader and its truck, the bins, the power lines
pilot.extra = () => {
  const boxes = [], caps = [], box = (o) => { if (o && o.visible !== false) { const b = new THREE.Box3().setFromObject(o); if (!b.isEmpty()) boxes.push(b); } };
  for (const u of view.chipperView.units) { if (u.group.visible) box(u.group); for (const c of u.wreckRoot.children) box(c); }
  box(view.loaderView.loader && view.loaderView.loader.g); box(view.loaderView.truck);
  for (const u of view.binView.units) box(u.g);
  const ls = world.lines && world.lines.list;
  if (ls) view.linesView.lines.forEach((V, i) => {
    const L = ls[i], x = V.cur; if (!L) return;
    for (let k = 0; k < L.n; k++) if (!L.brk.includes(k)) caps.push([[x[3 * k], x[3 * k + 1], x[3 * k + 2]], [x[3 * k + 3], x[3 * k + 4], x[3 * k + 5]], 0.02]);
  });
  return { boxes, caps };
};
let droneQ = null;
const droneBtn = new DroneButton(() => { if (input.active && !input.menuOpen) input.state.c.drone++; });
view = new View($('game'), world);
const hud = new Hud(world);
hud.view = view;                                 // the HUD shows the draw distance when the frame rate has cut it
const input = new Input($('game'));
// the chat box (view/chat.js, D172): game messages and what players type. What you type goes to the host, which
// cleans it and sends it to everyone as a 'chat' event (sim.chat); while the box is open you stand texting
const chat = new Chat(
  (id) => ({ name: playerName(world, id), color: view.shirtOf(id) }),
  (text) => { if (hosting()) hosting().chat(me, text); else if (role === 'client') net.sendRel(net, { t: 'say', s: text.slice(0, 2 * CFG.CHAT_MAX) }); },
  (on) => { input.chatOpen = on; input.keys.clear(); input.chatPad.length = 0; input.chatScroll = 0; },
);
hud.chat = chat;
// Back / swipe-back asks before leaving a game; the game takes no input while it asks
const leaveGuard = new LeaveGuard((open) => { input.active = !open; });
const net = new Net();
// you, drawn on the start screen and in the sticker dialog; your stickers, kept in this browser (D105)
const stage = new Stage();
$('lobbyAv').appendChild(stage.canvas);
const book = new StickerBook();
const stk = new StickerUI(book, stage);

let sim = null, interp = null, me = -1, aux = null, room = '', role = '', running = false;
// The host's simulation runs either on this page (sim) or in its own worker (wsim, sim/worker.js, D221): with
// SIM_WORKER on, the page draws from the worker like a joined player draws from the network (interp, aux).
let wsim = null;
const hosting = () => sim || wsim;                 // either: regrow, skipTime, chat, toast
const hostPlayers = () => (sim ? sim.players : wsim);   // either: add, remove, setLook, setInput
const simLoad = new SimLoad();                     // the load readout when the sim runs on this page
const auxOut = new AuxPacker();   // host: aux goes out with only the wood stress that changed (D208)
let auxIn = null;                 // joined: puts it back together
// a joined player's copy of the power lines' points, as the host last sent them (aux.ln); kept for taking over (D104)
const linePoses = new LinePoses(), lineOf = (i) => linePoses.get(i);
world.on((ev) => { if (ev.t === 'lines' || ev.t === 'reset' || ev.t === 'load') linePoses.clear(); });
let lastHeard = 0;                                // when anything last came from the host (a client)
const reserved = new Set();                       // players kept for whoever comes back after a handover
let nextPid = 1, acc = 0, last = performance.now(), inputTimer = 0, inSeq = 0, stats = null, predict = null;

world.on((ev, info) => {
  if ((ev.t === 'terrain' || ev.t === 'load') && menu.open) menu.showSeed();
  if (ev.t === 'toast' && (ev.to < 0 || ev.to === me)) hud.toast(ev.msg);
  if (ev.t === 'chat') chat.say(ev.id, ev.s, ev.id === me);
  if ((ev.t === 'rmpiece' || ev.t === 'haul') && interp) interp.drop(ev.piece);
  if (ev.t === 'chip' && interp) for (const id of info.gone) interp.drop(id);
  if (ev.t === 'award' && Array.isArray(ev.to) && ev.to.includes(me)) { const line = book.award(ev); if (line) hud.toast(line); }   // the players who earned it (sim/awards.js)
});

// ---------- lobby ----------
// name and outfit colours (shirt, plaid stripe, pants): chosen in the lobby, remembered in this browser, sent to the host (players.setLook)
const PALETTE = PLAYER_COLORS;
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const pick = (id) => cleanColor(parseInt(($(id).value || '').slice(1), 16));
const WEAR = [['pcolor', 'arb-color', PALETTE], ['pplaid', 'arb-plaid', PLAID_COLORS], ['ppants', 'arb-pants', PANTS_COLORS]];
function look() {
  return { name: cleanName($('pname').value), color: pick('pcolor'), wear: [pick('pplaid'), pick('ppants')], st: book.wire() };
}
/** Name, outfit and stickers changed: show them on the start screen, and tell the host when in a game. */
function sendLook() {
  const l = look();
  stage.look(l.name || 'You', l.color, l.wear); stage.stickers(l.st);
  if (hosting() && me > 0) hostPlayers().setLook(me, l.name, l.color, l.st, l.wear);
  else if (role === 'client') net.sendRel(net, { t: 'me', ...l });
}
book.onChange = () => { sendLook(); stk.refresh(); };
{
  let n = '';
  try { n = localStorage.getItem('arb-name') || ''; } catch { /* storage blocked */ }
  for (const [id, keyName, pal] of WEAR) {
    let c = -1;
    try { c = cleanColor(parseInt(localStorage.getItem(keyName), 10)); } catch { /* storage blocked */ }
    if (c < 0) c = pal[Math.random() * pal.length | 0];
    $(id).value = hex(c);
  }
  $('pname').maxLength = CFG.PLAYER_NAME_MAX;
  $('pname').value = n;
  const save = () => {
    const l = look();
    try { localStorage.setItem('arb-name', l.name); for (const [id, keyName] of WEAR) localStorage.setItem(keyName, String(pick(id))); } catch { /* storage blocked */ }
  };
  $('pname').onchange = save; save();
  for (const [id] of WEAR) $(id).oninput = () => { save(); sendLook(); };
  $('pname').oninput = () => sendLook();          // the start-screen you answers as you type
  $('pname').onfocus = () => stage.nameFocus(true); $('pname').onblur = () => stage.nameFocus(false);   // zoom in on the name tag
  sendLook();
}
const msg = (s) => { $('msg').textContent = s; };
const randomRoom = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random() * 24 | 0]).join('');

async function startHost(online) {
  if (running) return; running = true;
  msg('Starting simulation...');
  CFG.WORLD_SEED = $('seed').value.trim().toLowerCase() || CFG.WORLD_SEED;
  applySeed();
  me = nextPid++;
  const mine = [me, look().name, look().color, look().st, false, null, 0, look().wear];
  if (CFG.SIM_WORKER) {
    const r = await WorkerSim.start(mine);
    wsim = r.sim; world.load(r.world); wireWorker();
  } else {
    const { Sim } = await import('./sim/sim.js');
    sim = await Sim.create(world);
    sim.players.add(...mine);
  }
  role = 'solo';
  if (online) {
    room = (q.get('host') || randomRoom()).toUpperCase();
    msg('Registering room...');
    try {
      wireHost();
      await net.host(room);
      role = 'host';
    } catch (e) {
      hud.toast('Could not reach the signaling server - playing solo (' + (e.type || e.message) + ')');
    }
  }
  begin();
}

/** The worker's batches of steps: this page's copy of the world, the drawing, and what goes out to joined players. */
function wireWorker() {
  interp = wsim.interp; predict = new ClimbPredict(world);
  wsim.onTick = (m) => {
    for (const ev of m.evs) world.apply(ev);
    if (m.evs.length && net.clients.size) net.broadcastRel({ t: 'ev', evs: m.evs });
    if (m.aux) { aux = m.aux; linePoses.take(m.aux.ln); }
    if (net.clients.size) {
      for (const b of m.net || []) net.broadcastFast(b);
      if (m.netAux) net.broadcastFast(auxOut.pack(m.netAux));
    }
  };
}

function wireHost() {
  net.onJoin = (key, c) => {
    if (sim) flushEvents();                      // existing clients get everything up to now
    // after a handover (D104) a player who was here before gets their own climber back
    const back = c.meta && Number.isInteger(c.meta.pid) && reserved.has(c.meta.pid) ? c.meta.pid : -1;
    if (back > 0) { c.pid = back; reserved.delete(back); c.named = true; }
    else { c.pid = nextPid++; hostPlayers().add(c.pid, ''); }   // name and colour follow in their 'me' message
    if (wsim) {                                  // the worker's world, once every event before it has gone out
      wsim.welcome().then((w) => {
        if (net.clients.get(key) !== c) return;
        net.sendRel(c, { t: 'welcome', pid: c.pid, tick: w.tick, world: w.world });
        c.ready = true; auxOut.rekey();
      });
      return;
    }
    flushEvents();                               // ...including the new player
    net.sendRel(c, { t: 'welcome', pid: c.pid, tick: sim.tick, world: world.serialize() });
    c.ready = true; auxOut.rekey();
  };
  net.onLeave = (key, c) => { if (c.pid > 0 && ![...net.clients.values()].some((o) => o !== c && o.pid === c.pid)) { const n = playerName(world, c.pid); hostPlayers().remove(c.pid); hosting().toast(`${n} left`); } };
  net.onClientData = (key, c, d) => {
    if (typeof d !== 'string' || c.pid < 0) return;
    let m; try { m = JSON.parse(d); } catch { return; }
    if (m.t === 'pi' && Number.isFinite(m.s)) {        // ping: answer at once, with the input loss seen here (net/stats.js)
      if (c.fast?.open) c.fast.send(JSON.stringify({ t: 'po', s: m.s, up: upLoss(c), fps: Math.round(hud.fps), q: Net.queued(c.fast), sk: c.skipped || 0, sl: hostLoad() }));
      c.st = { r: +m.r || 0, l: +m.l || 0, via: typeof m.via === 'string' ? m.via.slice(0, 12) : '' };
      return;
    }
    if (m.t === 'me') {                                // the joiner's lobby name and outfit colours (cleaned in players.setLook)
      hostPlayers().setLook(c.pid, m.name, m.color, m.st, m.wear);
      if (!c.named) { c.named = true; hosting().toast(`${playerName(world, c.pid)} joined`); }
      return;
    }
    if (m.t === 'say') { hosting().chat(c.pid, m.s); return; }   // a chat message (cleaned and rate-limited there)
    // inputs arrive unordered: one older than an input already used is dropped, so a late "still climbing" cannot undo a stop
    if (m.t === 'in' && Number.isFinite(m.n) && !upCount(c, m.n, performance.now())) return;
    const i = m.i;
    if (m.t === 'in' && i && i.c && ['mx', 'my', 'yaw', 'pitch', 'sy', 'sp', 'rt', 'lt'].every((k) => Number.isFinite(i[k]))) hostPlayers().setInput(c.pid, i, Number.isFinite(m.n) ? m.n : undefined);
  };
}

/** The host's load readout (sim/load.js): from the worker, or measured here. */
function hostLoad() { return wsim ? wsim.load : sim ? simLoad.last : null; }

function flushEvents() {
  if (!sim.outbox.length) return;
  if (net.clients.size) net.broadcastRel({ t: 'ev', evs: sim.outbox });
  sim.outbox = [];
}

async function startJoin(code) {
  if (running) return;
  room = code.toUpperCase().trim();
  if (room.length < 3) { msg('Enter the host\'s room code'); return; }
  running = true; msg('Connecting to ' + room + '...');
  wireClient();
  try { await joinEither(20000); msg('Connected, waiting for the world...'); }
  catch (e) {
    running = false;
    msg('Could not join: ' + (e.type === 'peer-unavailable' ? 'no such room' : (e.type || e.message)));
  }
}

/** Join the room, or the id a handed-over game moved to while the old one was still held (D104). */
async function joinEither(ms, meta, still = () => true) {
  try { await net.join(room, false, meta, ms); }
  catch (e) { if (!still()) throw e; net.close(); wireClient(); await net.join(room, true, meta, ms); }
}

function wireClient() {
  interp = new Interp(); stats = new NetStats(); predict = new ClimbPredict(world); auxIn = new AuxUnpacker();
  lastHeard = performance.now();
  net.onHostData = (d) => {
    const now = performance.now(); lastHeard = now;
    stats.packet(typeof d === 'string' ? d.length : d.byteLength, now);
    if (typeof d !== 'string') {
      const buf = d instanceof ArrayBuffer ? d : d.buffer, dv = new DataView(buf);
      const tick = dv.getUint8(0) === 1 ? dv.getUint32(2, true) : -1, stale = tick <= interp.lastTick;
      interp.push(buf);
      if (tick >= 0) stats.snap(tick, now, stale, now - interp.sentAt);
      return;
    }
    const m = JSON.parse(d);
    if (m.t === 'po') { stats.pong(m, now); return; }
    if (m.t === 'welcome') { if (hosting() || role === 'taking') return; world.load(m.world); me = m.pid; role = 'client'; aux = null; net.sendRel(net, { t: 'me', ...look() }); handover.done(); begin(); }
    else if (m.t === 'ev') for (const ev of m.evs) world.apply(ev);
    else if (m.t === 'aux') { if (!aux || m.tick > aux.tick) aux = auxIn.unpack(m); linePoses.take(m.ln); }
  };
  net.onLost = () => { if (role === 'client') handover.lost(); };
}

// ---------- the host has gone (D104) ----------
// Every player is offered "Continue as host"; meanwhile they keep trying to rejoin, so whoever takes over
// first is found by the rest. The one who takes over builds the simulation from their copy of the world
// (sim/resume.js) and registers the same room code, or its "-2" id while the signaling server still holds
// the old one.
const handover = {
  busy: false, tries: 0, timer: 0, gen: 0,
  lost() {
    if (this.busy) return;
    this.busy = true; this.tries = 0; role = 'lost';
    this.keep = { poses: lastPoses(), aux, lines: linePoses };          // what this player saw last, for taking over
    input.active = false; document.exitPointerLock?.();
    this.show('The host has left the game. Someone can carry on as the host: everyone else rejoins them.', true);
    this.timer = setTimeout(() => this.rejoin(), 1500);
  },
  show(text, canTake) {
    $('handover').style.display = 'flex'; $('hmsg').textContent = text; $('bTake').style.display = canTake ? '' : 'none';
  },
  done() { clearTimeout(this.timer); this.busy = false; $('handover').style.display = 'none'; },
  async rejoin() {
    if (!this.busy || role !== 'lost') return;
    if (++this.tries > 15) { this.show('Nobody took over. Back to the main menu to start or join a game.', true); $('bMenu').style.display = ''; return; }
    $('hmsg').textContent = `The host has left. Looking for whoever carries on (try ${this.tries})...`;
    const gen = this.gen, still = () => role === 'lost' && gen === this.gen;   // taking over cancels a try in flight
    net.close(); wireClient();
    try { await joinEither(10000, { pid: me }, still); }
    catch { if (still()) this.timer = setTimeout(() => this.rejoin(), 2000); }
  },
  async take() {
    if (role !== 'lost') return;
    clearTimeout(this.timer); role = 'taking'; this.gen++;
    this.show('Rebuilding the world here...', false);
    net.close();
    if (CFG.SIM_WORKER) {
      wsim = await WorkerSim.resume(world.serialize(), { poses: this.keep.poses, aux: this.keep.aux, lines: { m: this.keep.lines.m } });
      wireWorker();
    } else {
      const { Sim } = await import('./sim/sim.js'), { resume } = await import('./sim/resume.js');
      const s = await Sim.create(world, { tree: false, terrain: !!world.terrain });
      resume(s, this.keep);
      sim = s; interp = null; predict = null;
    }
    nextPid = Math.max(me, ...[...world.players.values()].filter((m) => !m.bot).map((m) => m.id)) + 1;
    reserved.clear(); for (const [id, m] of world.players) if (id !== me && !m.bot) reserved.add(id);   // G.O.E.s stay: the new host runs them
    // whoever has not come back in a minute is gone
    setTimeout(() => { for (const id of [...reserved]) { reserved.delete(id); hostPlayers().remove(id); } }, 60000);
    wireHost();
    try { await net.host(room); }
    catch (e) {
      try { net.close(); await net.host(room, true); }
      catch (e2) {
        // someone else took over first: be their player instead
        if (wsim) { wsim.stop(); wsim = null; interp = null; }
        sim = null; role = 'lost'; this.gen++; this.show('Someone else is taking over. Joining them...', false); this.rejoin(); return;
      }
    }
    role = 'host'; acc = 0;
    this.done(); begin();
    hud.toast(`You are the host now. Room ${room}`);
  },
};
$('bTake').onclick = () => handover.take();
$('bMenu').onclick = () => location.reload();

/** The newest transform of every body this client has seen (taking over starts from these, at rest). */
function lastPoses() {
  const out = new Map(); if (!interp) return out;
  for (const [id, b] of interp.bodies) if (b.length) { const s = b[b.length - 1]; out.set(id, { p: { ...s.p }, q: { ...s.q } }); }
  return out;
}

function begin() {
  $('lobby').style.display = 'none';
  input.active = true;
  leaveGuard.arm();
  document.activeElement?.blur();
}

$('seed').value = CFG.WORLD_SEED;
$('seed').onchange = () => menu.setSeed($('seed').value || todaySeed());
$('bSeed').onclick = () => menu.setSeed(otherSeed(CFG.WORLD_SEED));
$('bHost').onclick = () => startHost(true);
$('bSolo').onclick = () => startHost(false);
$('bJoin').onclick = () => startJoin($('code').value);
// the Testing menu: engine tests in workers (docs/TESTS.md); only from the main menu, never during a game
let testing = false;
const openTests = async (headless) => {
  if (running || testing) return;
  testing = true; $('lobby').style.display = 'none';
  const ui = await import('./test/ui.js');
  const back = () => { testing = false; $('lobby').style.display = ''; };
  if (headless) ui.headless(q, back);
  else { const t = ui.openTesting(back); if (q.get('view')) t.viewDefault(q.get('view')); }
};
$('bTest').onclick = () => openTests(false);
if (q.has('test')) openTests(true);
else if (q.has('view')) openTests(false);         // ?view=FM-10: straight to that test's default point
$('code').value = (q.get('join') || localStorage.getItem('arb-room') || '').toUpperCase();
if (q.has('solo')) startHost(false);
else if (q.has('host')) startHost(true);
else if (q.has('join')) startJoin(q.get('join'));

// gamepad in the lobby: A host, Y solo, X join
let lobbyPrev = [];
function lobbyPad() {
  const pad = [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected);
  if (!pad) return;
  const hit = (i) => pad.buttons[i]?.pressed && !lobbyPrev[i];
  if (hit(0)) startHost(true); else if (hit(3)) startHost(false); else if (hit(2)) startJoin($('code').value);
  lobbyPrev = pad.buttons.map((b) => b.pressed);
}

// ---------- main loop ----------
const hostSource = { pose: (id) => sim.pose(id), get flex() { return sim.structure.flex; }, line: (i) => sim.lines.nodes(i) };
const HELP = '{move} move / climb   {look} look   hold {interact}: spur in / move the lanyard   hold {drop}: let go of the tree   {jump} jump   ' +
  '{rig}: hang the block, then tie the rope to the wood looked at, or untie at the knot; near the base of the tree it takes the rope tail (walk anywhere with it)   {punch}: punch the wood (press again and again to push harder)   ' +
  '{raise} plant the saw on the wood you are looking at, then {look} pivots the bar and {throttle} presses it in   ' +
  'salad rack on the chipper: {interact} takes a tube salad, {eat} eats it, {interact} on another player gives it (heals, even when DOWN)   ' +
  'grapple loader, a skid steer (parked in the street by the log truck): {interact} on it gets on, {move} drives, {interact} grabs and lifts overhead, then lets go and lowers, {jump} gets off; logs left in the truck are hauled away   ' +
  'on the rope tail: {throttle} ease, {raise} haul, {wraps} wraps   ' +
  '{drone} (or the drone button, top right) launches your camera drone, parks it and flies it again; flying, {rig} sends it to a top view, {punch} to an isometric one, {interact} back to its case, {tether} puts a tether rope over the branch below it. It breaks on anything it touches but its case, or the ground taken slowly   ' +
  '{chat} opens the chat box (on a Steam Deck, STEAM + X brings up the keyboard; the D-pad picks quick lines)   {menu} settings (Respawn player is in there)   Z: stickers';
const TOUCH_HELP = '{move} move / climb   {look} look   the big button does what the prompt says (hold it to spur in or move the lanyard)   ' +
  'hold {drop} to let go of the tree   {rig}, {punch} and {raise} appear when they can be used; with the saw planted, {look} pivots the bar and hold {throttle} to press it in   ' +
  'at the chipper\'s salad rack the big button takes a tube salad; Eat salad eats it, and the big button gives it to a player you look at   ' +
  'on the grapple loader: {move} drives, the big button grabs and lifts, then lets go and lowers, {jump} gets off   ' +
  'on the rope tail: the slider hauls (up) and eases (down), {wraps}   ' +
  'the drone button under {menu} launches your camera drone, parks it and flies it again; flying, Top view, Iso view and To case send it there, Tether puts a rope over the branch below it. It breaks on anything it touches but its case, or the ground taken slowly   ' +
  'the chat button under the drone button opens the chat box   {menu} settings (Respawn player is in there)';
let helpDevice = '', driveYaw = null;

/** Launch, fly and park the drone this frame; returns the input to send (flying: the body's, still, with the drone's pose). */
function flyDrone(dt, inp) {
  const d = world.drones.get(me), q = inp.c.drone, press = droneQ !== null && q !== droneQ;
  droneQ = q;
  if (d && d.n !== pilot.n) {                      // the host put our case down: up it goes
    pilot.launch(inp, d);
    hud.toast(describe('Drone up. {drone} parks it, {rig} top view, {punch} isometric view, {interact} back to its case, {tether} tether rope', input.device));
  } else if (!d && pilot.on) {                     // back in its case, or broken (the host says which)
    pilot.gone(inp); input.touch.undrone();
  } else if (press && pilot.on) {
    pilot.toggle(inp);
    if (!pilot.fly) input.touch.undrone();
  }
  if (pilot.on) {
    const was = pilot.view, flew = pilot.fly;
    pilot.update(dt, inp, view.camera.aspect);
    if (pilot.view !== was && (pilot.view === 'top' || pilot.view === 'iso')) droneGhostT = 0;
    if (flew && !pilot.fly) input.touch.undrone();   // sent home: the eyes are ours again at once (D173)
  }
  input.touch.drone = pilot.fly ? pilot.view : null;
  if (pilot.fly) {
    view.droneCam = { p: pilot.p, yaw: pilot.yaw, pitch: pilot.pitch, fov: pilot.fov };
    const T = pilot.shot;
    // the buildings in the way of the preset view it was sent to, looked for again now and then (one may have been smashed)
    if (T && (droneGhostT -= dt) <= 0) { droneGhostT = 0.5; T.ids = ghostIds(T); }
    view.droneGhost = T ? T.ids : null;
    view.drawNeed = T ? Math.min(600, T.p.distanceTo(T.samples[0]) * 1.25 / Math.max(0.05, CFG.FOG_START) * (CFG.AUTO_FOG ? 1 : 0.4)) : 0;
  } else { view.droneCam = null; view.droneGhost = null; view.drawNeed = 0; }
  return pilot.outgoing(inp);
}
let droneGhostT = 0;
function ghostIds(T) {
  const out = [];
  for (const i of inTheWay(T.p, T.samples, T.list = blockers(world))) if (T.list[i][1] >= 0) out.push(T.list[i][1]);
  return out;
}
function droneLine() {
  const up = pilot.p.y - groundY(world.terrain, pilot.p.x, pilot.p.z);
  if (!pilot.fly) return pilot.trip ? `drone flying back to its case, ${qty('len', up, 0)} up` : `drone parked, ${qty('len', up, 0)} up`;
  const v = { top: 'to the top-down view', iso: 'to the isometric view', case: 'back to its case', free: 'free flight' }[pilot.view];
  return `drone ${v}, ${qty('len', up, 0)} up`;
}

function frame(now) {
  requestAnimationFrame(frame);
  if (testing) { last = now; return; }             // the Testing menu covers the game; do not draw behind it
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!input.active) {
    droneBtn.sync(null, 'Q'); chat.close(); chat.update(false);
    lobbyPad(); input.poll(dt); input.touch.sync(null, false);
    if (helpDevice !== input.device) { helpDevice = input.device; $('help').textContent = (helpDevice === 'pad' ? 'Controller: ' : helpDevice === 'touch' ? 'Touch: ' : 'Keyboard and mouse: ') + describe(helpDevice === 'touch' ? TOUCH_HELP : HELP, helpDevice);
      const pad = helpDevice === 'pad';
      $('bHost').textContent = pad ? 'Host (A)' : 'Host'; $('bSolo').textContent = pad ? 'Solo (Y)' : 'Solo'; $('bJoin').textContent = pad ? 'Join (X)' : 'Join';
    }
    view.update(dt, { pose: () => null }, null, -1, input.state); return;
  }

  const mine = aux && aux.pl.find((p) => p.id === me);
  input.sawOut = !!(mine && mine.saw);
  const covered = menu.open || stk.open;            // the settings menu or the sticker dialog has the mouse and keyboard
  if (covered) { input.mouse.l = input.mouse.r = false; }
  const inp = input.poll(dt);
  // driving the loader, the view turns with it (as your head would, standing on it)
  const ly = mine && mine.m === MODE.DRIVE && !pilot.fly ? view.loaderView.yaw() : null;
  if (ly !== null && driveYaw !== null) { const d = ly - driveYaw; inp.yaw += Math.atan2(Math.sin(d), Math.cos(d)); }
  driveYaw = ly;
  if (input.menuToggled) { input.menuToggled = false; menu.toggle(); }
  // the chat box: Enter / Start opens it; with it open the pad's buttons and right stick work it (input.js)
  if (input.chatToggled) { input.chatToggled = false; if (!menu.open && !stk.open) chat.open(input.device); }
  if (input.chatPad.length) { for (const w of input.chatPad.splice(0)) chat.pad(w); }
  if (input.chatScroll) { chat.scroll(input.chatScroll); input.chatScroll = 0; }
  input.menuOpen = menu.open || stk.open;          // the menu's Close button shuts it too
  const out = flyDrone(dt, inp);                   // flying the drone: the body's input held still, the drone's pose added

  if (sim) {
    sim.players.setInput(me, out);
    acc += dt;
    let n = 0;
    while (acc >= CFG.TICK && n++ < 4) {
      acc -= CFG.TICK;
      sim.step();
      if (net.clients.size) {
        if (sim.tick % CFG.SNAP_EVERY === 0) net.broadcastFast(encodeSnapshot(sim, sim.tick % CFG.FULL_EVERY === 0));
        if (sim.tick % CFG.AUX_EVERY === 0) net.broadcastFast(auxOut.pack(sim.aux()));
      }
    }
    if (acc > CFG.TICK * 4) acc = 0;
    flushEvents();
    aux = sim.aux();
    simLoad.sample(sim);
  } else if (wsim) {
    // the sim steps in its own thread; this page draws its last few batches, just behind the newest
    interp.advance(CFG.HOST_INTERP_DELAY);
    wsim.setInput(me, out, ++inSeq);
    if (predict) predict.frame(dt, out, inSeq, mine, (id) => interp.pose(id), view.flexNow, aux && aux.live);
  } else if (role === 'client') {
    // nothing at all from the host (not even an answer to a ping, which a hidden host tab still sends): gone
    if (performance.now() - lastHeard > CFG.HOST_TIMEOUT * 1000) handover.lost();
    interp.advance();
    inputTimer += dt;
    let sent = false;
    if (inputTimer >= 1 / CFG.INPUT_HZ) { inputTimer = 0; net.sendFast({ t: 'in', n: ++inSeq, i: out }); sent = true; }
    // your own climber, drawn where the host will put it rather than where it last said (net/predict.js, D103)
    predict.frame(dt, out, sent ? inSeq : inSeq + 1, mine, (id) => interp.pose(id), view.flexNow, aux && aux.live);
    const pm = stats.ping(performance.now()); if (pm) net.sendFast(pm, true);
    stats.routeCheck(performance.now(), () => Net.route(net.fast));
  }

  let src = sim ? hostSource : interp ? { pose: (id) => interp.pose(id), line: lineOf } : interp, auxV = aux;
  if (!sim && predict && predict.pos) {
    const P = predict.pos, pid = 60000 + me;
    src = { pose: (id) => (id === pid ? { p: { x: P[0], y: P[1], z: P[2] }, q: interp.pose(id)?.q || { x: 0, y: 0, z: 0, w: 1 } } : interp.pose(id)), line: lineOf };
    auxV = { ...aux, pl: aux.pl.map((a) => (a.id === me ? predict.patch(a) : a)) };
  }
  view.update(dt, src, auxV, me, inp);
  let info = role === 'solo' ? 'solo' : role === 'host' ? `HOST  room ${room}  (${[...net.clients.values()].filter((c) => c.ready).length} joined)` : `joined ${room}${CFG.NET_STATS ? `  ${stats.short()}` : ''}`;
  if (hosting()) { const L = loadText(hostLoad(), CFG.NET_STATS); if (L) info += `  |  ${L}${wsim ? '' : ' (same thread)'}`; }
  if (role === 'host') for (const c of net.clients.values()) if (c.st) info += `  P${c.pid} ${c.st.r} ms ${Math.round(Math.max(c.st.l, upLoss(c)) * 100)}%${c.st.via === 'relay' ? ' RELAY' : ''}`;
  hud.net(role === 'client' && CFG.NET_STATS ? stats.lines(performance.now()) : null);
  hud.droneLine = pilot.on ? droneLine() : ''; hud.droneFly = pilot.fly;
  hud.update(dt, aux, me, info, input.device);
  chat.update(true);
  input.touch.sync(mine, !menu.open && !stk.open);
  droneBtn.sync(pilot.fly ? 'fly' : pilot.on ? 'park' : 'none', input.device === 'pad' ? 'LB' : 'Q');
}
requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  // rAF stops in a hidden tab, so the host's sim (and everyone's game) pauses. See DESIGN.md risk 3 / task P2-8.
  if (sim && net.clients.size && !document.hidden) hud.toast('Host tab was hidden: the game was paused for everyone');
});
if (room) localStorage.setItem('arb-room', room);

// handy for poking at things from the console
window.arb = { CFG, world, view, menu, net, stage, book, stk, pilot, chat, get sim() { return sim; }, get wsim() { return wsim; },
  /** Console, sim in its worker: arb.simEval('sim.tick') runs an expression of sim, world, CFG there. */
  simEval: (code) => (wsim ? wsim.eval(code) : Promise.resolve((0, eval)(`(sim, world, CFG) => (${code})`)(sim, world, CFG))), get aux() { return aux; }, get me() { return me; }, input };
