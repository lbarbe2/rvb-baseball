// Checks the online connection code against a stand-in for PeerJS (no internet needed):
// room creation, a taken room code, a wrong code, and a full match over those connections.
//   node test/online-mock.mjs
import assert from 'node:assert/strict';
import { Game } from '../js/engine.js';
import { HostController, Bot } from '../js/protocol.js';

// ---- a fake PeerJS: same events and calls the game uses ----
const registry = new Map();
class Emitter {
  constructor() { this.h = {}; }
  on(ev, fn) { (this.h[ev] ||= []).push(fn); return this; }
  emit(ev, ...a) { for (const fn of this.h[ev] || []) fn(...a); }
}
class FakeConn extends Emitter {
  constructor() { super(); this.other = null; this.open = false; }
  send(m) { const o = this.other; setTimeout(() => o.emit('data', structuredClone(m)), 3); }
  close() { if (!this.open) return; this.open = false; this.emit('close'); const o = this.other; if (o.open) { o.open = false; setTimeout(() => o.emit('close'), 3); } }
}
let auto = 0;
class FakePeer extends Emitter {
  constructor(id) {
    super();
    this.id = typeof id === 'string' ? id : 'anon-' + ++auto;
    this.destroyed = false;
    setTimeout(() => {
      if (registry.has(this.id)) { const e = new Error('taken'); e.type = 'unavailable-id'; this.emit('error', e); return; }
      registry.set(this.id, this);
      this.emit('open', this.id);
    }, 5);
  }
  connect(id) {
    const mine = new FakeConn(), theirs = new FakeConn();
    mine.other = theirs; theirs.other = mine;
    setTimeout(() => {
      const host = registry.get(id);
      if (!host) { const e = new Error('no peer'); e.type = 'peer-unavailable'; this.emit('error', e); return; }
      host.emit('connection', theirs);
      mine.open = theirs.open = true;
      theirs.emit('open'); mine.emit('open');
    }, 5);
    return mine;
  }
  reconnect() {}
  destroy() { this.destroyed = true; if (registry.get(this.id) === this) registry.delete(this.id); }
}
globalThis.Peer = FakePeer;

const { hostOnline, joinOnline } = await import('../js/net.js');

// a taken code: the host is given a different one
registry.set('rvb-baseball-v1-ABCD', {});
const game = new Game({ timeScale: 0.01 });
const ctl = new HostController(game, { tickMs: 5, resyncMs: 50 });
const room = await hostOnline((conn) => ctl.attach(conn), { code: 'ABCD' });
assert.notEqual(room.code, 'ABCD');
assert.match(room.code, /^[A-Z]{4}$/);
console.log('  ok  taken room code is replaced, got', room.code);

// a wrong code gives a clear message
await assert.rejects(joinOnline('ZZZZ'), /No room called ZZZZ/);
console.log('  ok  wrong code says the room is not open');

// five phones join and play a full match
const bots = [];
for (const name of ['Ana', 'Beto', 'Caro', 'Dani', 'Eli']) {
  const conn = await joinOnline(room.code);
  bots.push(new Bot(conn, name, { thinkMs: [50, 400] }));
}
await new Promise((r) => setTimeout(r, 80));
assert.equal(game.players.length, 5);
console.log('  ok  5 phones joined:', game.players.map((p) => `${p.name}(${p.team})`).join(', '));
game.updateSettings({ rounds: 2 });
assert.ok(game.start());
// one phone drops in the middle of the match and comes back with the same player id
setTimeout(() => bots[1].conn.close(), 150);
let rejoined = false;
const t0 = Date.now();
while (game.phase !== 'end') {
  await new Promise((r) => setTimeout(r, 20));
  const beto = game.players.find((p) => p.name === 'Beto');
  if (!rejoined && beto && !beto.connected) {
    const conn = await joinOnline(room.code);
    conn.send({ t: 'hello', pid: bots[1].pid, name: 'Beto' });
    conn.onMessage((m) => bots[1].onMessage(m));
    bots[1].conn = conn;
    rejoined = true;
  }
  if (Date.now() - t0 > 60000) throw new Error('match stuck in ' + game.phase);
}
assert.ok(rejoined, 'Beto dropped and rejoined');
assert.ok(game.players.find((p) => p.name === 'Beto').connected);
const turns = game.history.filter((x) => x.result !== 'foul').length;
assert.equal(turns, 2 * 2 * 3);
console.log(`  ok  full match over online connections, with a drop and rejoin: ${game.score.red}-${game.score.blue}, ${turns} turns`);
ctl.stop();
room.close();
console.log('online mock test passed');
process.exit(0);
