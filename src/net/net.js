// PeerJS transport. Star topology: clients connect only to the host, with two
// data connections each: 'rel' (reliable, ordered, JSON strings) and 'fast'
// (unreliable, unordered: binary snapshots + JSON aux/input).
// See docs/DESIGN.md 2.1.   Peer is the global from vendor/peerjs.

import { CFG } from '../config.js';

const PART = '~part', REL_PART = 60000;   // a reliable message longer than this many characters goes in parts (D205)

function peerOptions() {
  const q = new URLSearchParams(location.search), o = { debug: 1 };
  const sig = q.get('signal');                       // ?signal=host:port  (own / local PeerServer)
  if (sig) {
    const [host, port] = sig.split(':');
    o.host = host; o.port = +(port || 443); o.path = '/';
    o.secure = !(host === 'localhost' || host === '127.0.0.1') && o.port === 443;
  }
  const ice = q.get('ice');                          // ?ice=<json array of RTCIceServer>
  if (ice) { try { o.config = { iceServers: JSON.parse(ice) }; } catch { console.warn('bad ?ice='); } }
  return o;
}

export class Net {
  constructor() {
    this.peer = null; this.isHost = false;
    this.clients = new Map();     // key (remote peer id) -> {rel, fast, pid, ready}
    this.rel = null; this.fast = null;   // client side
    // callbacks
    this.onJoin = () => {}; this.onLeave = () => {}; this.onClientData = () => {};
    this.onHostData = () => {}; this.onLost = () => {};
  }

  /** The signaling id of a room. alt: the second id a handed-over game uses while the old one is still held (D104). */
  static peerId(room, alt) { return CFG.PEER_PREFIX + room + (alt ? '-2' : ''); }

  /** Drop the peer and every connection (before hosting or joining again). */
  close() {
    for (const c of this.clients.values()) { try { c.rel?.close(); c.fast?.close(); } catch { /* gone */ } }
    this.clients.clear();
    try { this.rel?.close(); this.fast?.close(); } catch { /* gone */ }
    this.rel = this.fast = null;
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
    this.peer = null;
  }

  host(room, alt) {
    this.isHost = true;
    return new Promise((resolve, reject) => {
      const peer = this.peer = new Peer(Net.peerId(room, alt), peerOptions());
      let opened = false;
      peer.on('open', () => { opened = true; resolve(); });
      // before the room is registered any error is fatal; afterwards only log (peers stay connected without signaling)
      peer.on('error', (e) => { if (!opened) { peer.destroy(); reject(e); } else console.warn('signaling:', e.type); });
      peer.on('disconnected', () => { if (opened) setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 5000); });
      peer.on('connection', (conn) => {
        const key = conn.peer;
        let c = this.clients.get(key); if (!c) this.clients.set(key, c = { rel: null, fast: null, pid: -1, ready: false });
        c[conn.label === 'rel' ? 'rel' : 'fast'] = conn;
        if (conn.label === 'rel') c.meta = conn.metadata || null;     // {pid}: a player coming back after a handover
        conn.on('open', () => { if (conn.label === 'rel') this.onJoin(key, c); });
        conn.on('data', (d) => { if ((d = Net.joined(c, d)) !== null) this.onClientData(key, c, d); });
        const gone = () => { if (this.clients.get(key) === c) { this.clients.delete(key); this.onLeave(key, c); } };
        conn.on('close', gone); conn.on('error', gone);
      });
    });
  }

  /** meta: sent with the connection (a player coming back after a handover says who they were). */
  join(room, alt, meta, timeoutMs = 20000) {
    this.isHost = false;
    return new Promise((resolve, reject) => {
      const peer = this.peer = new Peer(undefined, peerOptions());
      const fail = (e) => { clearTimeout(timer); reject(e); };
      const timer = setTimeout(() => reject(new Error('timed out - the host may be unreachable from your network')), timeoutMs);
      peer.on('error', fail);
      peer.on('open', () => {
        const id = Net.peerId(room, alt);
        this.rel = peer.connect(id, { label: 'rel', reliable: true, serialization: 'raw', metadata: meta || null });
        this.fast = peer.connect(id, { label: 'fast', reliable: false, serialization: 'raw' });
        this.rel.on('open', () => { clearTimeout(timer); resolve(); });
        this.rel.on('data', (d) => { if ((d = Net.joined(this, d)) !== null) this.onHostData(d); });
        this.fast.on('data', (d) => this.onHostData(d));
        this.rel.on('close', () => this.onLost());
        this.rel.on('error', fail);
      });
    });
  }

  /** Bytes waiting to go out on a connection: the browser's send buffer plus PeerJS's own (DESIGN 2.6). */
  static queued(conn) { return (conn?.dataChannel?.bufferedAmount || 0) + (conn?.bufferSize ? 1e9 : 0); }

  /** Which way the packets go: 'host' candidates both ends = straight across the LAN, 'relay' = through a TURN server. */
  static async route(conn) {
    const pc = conn?.peerConnection; if (!pc) return null;
    const rep = await pc.getStats(); let pair = null;
    rep.forEach((r) => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = rep.get(r.selectedCandidatePairId); });
    if (!pair) rep.forEach((r) => { if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r; });
    if (!pair) return null;
    const l = rep.get(pair.localCandidateId), r = rep.get(pair.remoteCandidateId);
    return { local: l?.candidateType, remote: r?.candidateType, rtt: pair.currentRoundTripTime };
  }

  // host -> clients
  sendRel(c, obj) { if (c.rel?.open) for (const s of Net.parts(JSON.stringify(obj))) c.rel.send(s); }
  broadcastRel(obj) { const ps = Net.parts(JSON.stringify(obj)); for (const c of this.clients.values()) if (c.ready && c.rel?.open) for (const s of ps) c.rel.send(s); }

  /**
   * A data channel takes at most 256 kB in one message, and the world a joining player is sent can be bigger
   * (D205): a long reliable message goes as parts, in order on the ordered channel, and joined on arrival.
   */
  static parts(s) {
    if (s.length <= REL_PART) return [s];
    const n = Math.ceil(s.length / REL_PART), out = [];
    for (let i = 0; i < n; i++) out.push(PART + JSON.stringify([i, n, s.slice(i * REL_PART, (i + 1) * REL_PART)]));
    return out;
  }
  /** A message as it arrived, or the whole once its last part is in (st keeps the parts so far), else null. */
  static joined(st, d) {
    if (typeof d !== 'string' || !d.startsWith(PART)) return d;
    let i, n, s; try { [i, n, s] = JSON.parse(d.slice(PART.length)); } catch { return null; }
    if (i === 0) st.parts = [];
    if (!st.parts || st.parts.length !== i) { st.parts = null; return null; }   // lost the start: drop it
    st.parts.push(s);
    if (i < n - 1) return null;
    const all = st.parts.join(''); st.parts = null; return all;
  }
  broadcastFast(data) {
    const d = typeof data === 'string' || data instanceof ArrayBuffer ? data : JSON.stringify(data);
    for (const c of this.clients.values()) {
      if (!c.ready || !c.fast?.open) continue;
      // Snapshots and aux are latest-wins: if the link has not taken the last ones yet, a new one would only
      // queue behind them and arrive late. Skip it instead, so state is never more than this much old (D89).
      if (Net.backed(c, c.fast)) { c.skipped = (c.skipped || 0) + 1; continue; }
      c.fast.send(d); c.lastSent = (c.lastSent || 0) + (d.length || d.byteLength || 0);
    }
  }
  // client -> host
  sendFast(obj, always) {
    if (!this.fast?.open) return;
    const st = this.up || (this.up = {});
    if (!always && Net.backed(st, this.fast)) { this.skipped = (this.skipped || 0) + 1; return; }
    const d = JSON.stringify(obj); this.fast.send(d); st.lastSent = (st.lastSent || 0) + d.length;
  }

  /**
   * Is the link behind? True when more than NET_QUEUE_MAX kB waits, or when what waits would take longer
   * than NET_LAG_MAX to go out at the rate the link has been draining. st keeps the drain rate (D89).
   */
  static backed(st, conn) {
    const now = performance.now(), q = Net.queued(conn);
    if (st.t !== undefined && st.q > 0 && q < 1e9) {           // the queue had data: what left it is the link's pace
      const dt = (now - st.t) / 1000, out = st.q + (st.lastSent || 0) - q;
      if (dt > 0 && out >= 0) st.rate = st.rate ? st.rate + (out / dt - st.rate) * 0.2 : out / dt;
    }
    st.t = now; st.q = q; st.lastSent = 0;
    if (q > CFG.NET_QUEUE_MAX * 1024) return true;
    return q > 2048 && st.rate > 0 && q / st.rate > CFG.NET_LAG_MAX;
  }
}
