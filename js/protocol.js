// Message handling between the host's game and every player's phone.
//
// phone -> host: hello {pid,name} | team {team} | draft {pos} | lock {pos} | chat {text} | ping
//   host's own screen only: settings {...} | shuffle | start | lobby | move {pid,team}
// host -> phone: welcome {pid, isHost} | state {s} | error {msg} | chat {from,name,team,text}
//   (a chat message only goes to the sender's own team)

export const CHAT_MAX = 60;
const CHAT_GAP_MS = 1200;

import { randomBall, randomBat, BOX } from './geometry.js';

export class HostController {
  constructor(game, { tickMs = 100, resyncMs = 2000 } = {}) {
    this.game = game;
    this.conns = new Set();
    this.pending = false;
    game.onChange(() => this.queueBroadcast());
    this.tickTimer = setInterval(() => game.tick(), tickMs);
    this.resyncTimer = setInterval(() => this.broadcast(), resyncMs);
  }

  stop() { clearInterval(this.tickTimer); clearInterval(this.resyncTimer); for (const c of this.conns) c.close(); }

  queueBroadcast() {
    if (this.pending) return;
    this.pending = true;
    Promise.resolve().then(() => { this.pending = false; this.broadcast(); });
  }

  broadcast() {
    const s = this.game.publicState();
    for (const c of this.conns) if (c.pid) c.send({ t: 'state', s });
  }

  attach(conn, { isHost = false } = {}) {
    conn.isHost = isHost;
    this.conns.add(conn);
    conn.onMessage((m) => this.handle(conn, m));
    conn.onClose(() => {
      this.conns.delete(conn);
      // only mark them gone if no other connection is using the same player
      if (conn.pid && ![...this.conns].some((c) => c.pid === conn.pid)) this.game.leave(conn.pid);
    });
  }

  // Team chat: only players who aren't pitching or batting right now can talk,
  // and only their own team sees it.
  chat(conn, raw) {
    const g = this.game;
    const p = g.player(conn.pid);
    const text = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
    if (!p || !text || g.phase === 'lobby') return;
    const c = g.current();
    if (c && (c.pitcher === p.id || c.batter === p.id) && (g.phase === 'intro' || g.phase === 'pick')) return;
    const now = Date.now();
    this.lastChat ||= new Map();
    if (now - (this.lastChat.get(p.id) || 0) < CHAT_GAP_MS) return;
    this.lastChat.set(p.id, now);
    const msg = { t: 'chat', from: p.id, name: p.name, team: p.team, text };
    for (const other of this.conns) {
      const op = other.pid && g.player(other.pid);
      if (op && op.team === p.team) other.send(msg);
    }
  }

  handle(conn, m) {
    if (!m || typeof m !== 'object') return;
    const g = this.game;
    if (m.t === 'hello') {
      const pid = String(m.pid || '').slice(0, 40);
      if (!pid) return;
      const res = g.join(pid, m.name);
      if (!res.ok) { conn.send({ t: 'error', msg: res.error }); return; }
      conn.pid = pid;
      conn.send({ t: 'welcome', pid, isHost: conn.isHost });
      conn.send({ t: 'state', s: g.publicState() });
      return;
    }
    if (!conn.pid) return;
    switch (m.t) {
      case 'team': g.setTeam(conn.pid, m.team); break;
      case 'draft': g.draft(conn.pid, m.pos); break;
      case 'lock': g.lock(conn.pid, m.pos); break;
      case 'chat': this.chat(conn, m.text); break;
      case 'ping': break;
      default:
        if (!conn.isHost) return;
        if (m.t === 'settings') g.updateSettings(m.settings || {});
        else if (m.t === 'shuffle') g.shuffleTeams();
        else if (m.t === 'start') g.start();
        else if (m.t === 'lobby') g.backToLobby();
        else if (m.t === 'move') g.setTeam(m.pid, m.team);
    }
  }
}

// A practice player that joins through a loopback connection and picks at random.
// Sometimes it lets the timer run out, to exercise that path too.
export class Bot {
  constructor(conn, name, { rng = Math.random, thinkMs = [600, 2600], idleChance = 0 } = {}) {
    this.conn = conn;
    this.rng = rng;
    this.pid = 'bot-' + Math.floor(rng() * 1e9).toString(36);
    this.thinkMs = thinkMs;
    this.idleChance = idleChance;
    this.handled = new Set();
    conn.onMessage((m) => this.onMessage(m));
    conn.send({ t: 'hello', pid: this.pid, name });
  }

  onMessage(m) {
    if (m.t !== 'state') return;
    const s = m.s;
    if (s.phase !== 'pick' || !s.current) return;
    const role = s.current.pitcher === this.pid ? 'pitcher' : s.current.batter === this.pid ? 'batter' : null;
    if (!role || s.locked[role]) return;
    const turnKey = `${s.round}-${s.half}-${s.atBat}`;
    if (this.handled.has(turnKey)) return;
    this.handled.add(turnKey);
    const pos = role === 'pitcher' ? randomBall(this.rng) : randomBat(this.rng);
    this.conn.send({ t: 'draft', pos: { x: BOX.w / 2, y: BOX.h / 2 } });
    if (this.rng() < this.idleChance) return; // let the clock run out
    const [lo, hi] = this.thinkMs;
    const wait = (lo + this.rng() * (hi - lo)) * (s.timeScale || 1);
    setTimeout(() => this.conn.send({ t: 'lock', pos }), wait);
  }
}
