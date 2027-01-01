// Connections between phones.
// Online play uses PeerJS: a free public "matchmaking" server introduces the phones,
// then game messages travel directly phone-to-phone (WebRTC). No accounts needed.
// The host's own screen and practice bots use an in-page loopback connection instead.

// PeerJS 1.5.4 (MIT licence) is kept in js/vendor so the game doesn't depend on a CDN.
const PEERJS_URL = new URL('./vendor/peerjs.min.js', import.meta.url).href;
const ID_PREFIX = 'rvb-baseball-v1-';
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function randomCode(rng = Math.random) {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_LETTERS[Math.floor(rng() * CODE_LETTERS.length)];
  return s;
}
export function normalizeCode(s) { return String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); }

// A tiny connection object shared by every transport.
function makeConn(sendImpl, closeImpl) {
  const msgFns = [], closeFns = [];
  let closed = false;
  return {
    send(msg) { if (!closed) sendImpl(msg); },
    onMessage(fn) { msgFns.push(fn); },
    onClose(fn) { closeFns.push(fn); },
    close() { if (closed) return; closed = true; closeImpl && closeImpl(); for (const f of closeFns) f(); },
    _emit(msg) { if (!closed) for (const f of msgFns) f(msg); },
    _closed() { if (closed) return; closed = true; for (const f of closeFns) f(); },
    get closed() { return closed; },
  };
}

// Two ends of an in-page connection. Messages are copied and delivered on the next tick,
// like a real network, so host and client code can't accidentally share objects.
export function loopPair(latencyMs = 0) {
  let a, b;
  const deliver = (to, msg) => { const copy = JSON.parse(JSON.stringify(msg)); setTimeout(() => to._emit(copy), latencyMs); };
  a = makeConn((m) => deliver(b, m), () => setTimeout(() => b._closed(), 0));
  b = makeConn((m) => deliver(a, m), () => setTimeout(() => a._closed(), 0));
  return [a, b];
}

let peerLib = null;
function loadPeerJS() {
  if (peerLib) return peerLib;
  peerLib = new Promise((resolve, reject) => {
    if (globalThis.Peer) return resolve(globalThis.Peer);
    const s = document.createElement('script');
    s.src = PEERJS_URL;
    s.onload = () => (globalThis.Peer ? resolve(globalThis.Peer) : reject(new Error('Could not load the online connection library.')));
    s.onerror = () => { peerLib = null; reject(new Error('Could not load the online connection library. Check the internet connection.')); };
    document.head.appendChild(s);
  });
  return peerLib;
}

function wrapData(dc) {
  const conn = makeConn((m) => { try { dc.send(m); } catch (e) { /* ignore */ } }, () => { try { dc.close(); } catch (e) { /* ignore */ } });
  dc.on('data', (m) => conn._emit(m));
  dc.on('close', () => conn._closed());
  dc.on('error', () => conn._closed());
  return conn;
}

// Host: claims the room code on the matchmaking server and accepts phones.
// onConn(conn) is called for each phone that connects.
export async function hostOnline(onConn, { code } = {}) {
  const Peer = await loadPeerJS();
  for (let attempt = 0; attempt < 5; attempt++) {
    const room = code || randomCode();
    code = null;
    try {
      const peer = await new Promise((resolve, reject) => {
        const p = new Peer(ID_PREFIX + room, { debug: 1 });
        const t = setTimeout(() => { p.destroy(); reject(new Error('timeout')); }, 15000);
        p.on('open', () => { clearTimeout(t); resolve(p); });
        p.on('error', (err) => { clearTimeout(t); p.destroy(); reject(err); });
      });
      peer.on('connection', (dc) => {
        dc.on('open', () => onConn(wrapData(dc)));
      });
      // keep the host reachable if the matchmaking link drops for a moment
      peer.on('disconnected', () => { setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 1000); });
      peer.on('error', () => { /* per-connection errors are handled on each connection */ });
      return { code: room, close: () => peer.destroy() };
    } catch (err) {
      if (err && err.type === 'unavailable-id') continue; // code taken, try another
      if (attempt >= 2) throw new Error('Could not reach the online matchmaking server. Check the internet connection and try again.');
    }
  }
  throw new Error('Could not create a room. Please try again.');
}

// Player: connects to the host's room.
export async function joinOnline(code) {
  const Peer = await loadPeerJS();
  return new Promise((resolve, reject) => {
    const peer = new Peer({ debug: 1 });
    let done = false;
    const fail = (msg) => { if (done) return; done = true; clearTimeout(t); peer.destroy(); reject(new Error(msg)); };
    const t = setTimeout(() => fail('Could not connect to that room. Check the code, or ask the host to keep the game open.'), 20000);
    peer.on('error', (err) => {
      if (err && err.type === 'peer-unavailable') fail(`No room called ${code} is open right now.`);
      else fail('Could not connect. Check the internet connection and try again.');
    });
    peer.on('open', () => {
      const dc = peer.connect(ID_PREFIX + code, { reliable: true });
      dc.on('open', () => {
        if (done) return;
        done = true; clearTimeout(t);
        const conn = wrapData(dc);
        conn.onClose(() => setTimeout(() => peer.destroy(), 0));
        resolve(conn);
      });
    });
  });
}
