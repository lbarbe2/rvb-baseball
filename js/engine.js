// Game rules and match flow. Runs only on the host's phone. Pure logic, no DOM.
import { scorePitch, clampBall, clampBat, randomBall, randomBat, POINTS } from './geometry.js';

export const DEFAULTS = { rounds: 3, pickSeconds: 15 };
export const LIMITS = { rounds: [1, 9], pickSeconds: [5, 60] };
// How long each screen stays up (ms) before the host moves on.
export const TIMES = { coin: 3800, intro: 2600, reveal: 5600, switch: 3000 };
export const MAX_PLAYERS = 16;

const other = (team) => (team === 'red' ? 'blue' : 'red');

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Builds one half's list of pitcher/batter pairs.
// Everyone on both teams goes at least once; the smaller team repeats
// random players (different ones where possible). Pairs are random.
export function makePairs(pitchIds, batIds, rng = Math.random) {
  const n = Math.max(pitchIds.length, batIds.length);
  const fill = (ids) => {
    const list = shuffle(ids, rng);
    let pool = [];
    while (list.length < n) {
      if (!pool.length) pool = shuffle(ids, rng);
      list.push(pool.pop());
    }
    return shuffle(list, rng);
  };
  const p = fill(pitchIds), b = fill(batIds);
  return p.map((pitcher, i) => ({ pitcher, batter: b[i] }));
}

export class Game {
  constructor({ rng = Math.random, now = () => Date.now(), timeScale = 1 } = {}) {
    this.rng = rng;
    this.now = now;
    this.timeScale = timeScale;
    this.listeners = [];
    this.players = [];
    this.settings = { ...DEFAULTS };
    this.resetMatch();
    this.phase = 'lobby';
  }

  onChange(fn) { this.listeners.push(fn); }
  changed() { this.seq++; for (const fn of this.listeners) fn(this); }

  resetMatch() {
    this.phase = 'lobby';
    this.score = { red: 0, blue: 0 };
    this.starter = null;
    this.round = 0;
    this.half = 0;
    this.pairs = [];
    this.atBat = 0;
    this.picks = { pitcher: null, batter: null };
    this.drafts = { pitcher: null, batter: null };
    this.endsAt = 0;
    this.last = null;
    this.history = [];
    this.seq = this.seq || 0;
    for (const p of this.players) p.stats = { pts: 0, turns: 0, homeruns: 0 };
  }

  // ---------- lobby ----------
  player(id) { return this.players.find((p) => p.id === id); }
  team(t) { return this.players.filter((p) => p.team === t); }

  join(id, rawName) {
    const existing = this.player(id);
    if (existing) { existing.connected = true; this.changed(); return { ok: true, player: existing }; }
    if (this.phase !== 'lobby') return { ok: false, error: 'A match is already being played in this room.' };
    if (this.players.length >= MAX_PLAYERS) return { ok: false, error: 'This room is full.' };
    let name = String(rawName || '').trim().slice(0, 16) || 'Player';
    const base = name; let k = 2;
    while (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) name = `${base} ${k++}`;
    // new players go to the smaller team
    const team = this.team('red').length <= this.team('blue').length ? 'red' : 'blue';
    const player = { id, name, team, connected: true, stats: { pts: 0, turns: 0, homeruns: 0 } };
    this.players.push(player);
    this.changed();
    return { ok: true, player };
  }

  leave(id) {
    const p = this.player(id);
    if (!p) return;
    if (this.phase === 'lobby') this.players = this.players.filter((x) => x.id !== id);
    else p.connected = false;
    this.changed();
  }

  setTeam(id, team) {
    const p = this.player(id);
    if (!p || this.phase !== 'lobby' || (team !== 'red' && team !== 'blue')) return;
    p.team = team;
    this.changed();
  }

  shuffleTeams() {
    if (this.phase !== 'lobby') return;
    const ids = shuffle(this.players.map((p) => p.id), this.rng);
    const first = this.rng() < 0.5 ? 'red' : 'blue';
    ids.forEach((id, i) => { this.player(id).team = i % 2 === 0 ? first : other(first); });
    this.changed();
  }

  updateSettings(s) {
    if (this.phase !== 'lobby') return;
    const c = (v, [lo, hi], d) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : d);
    if ('rounds' in s) this.settings.rounds = c(s.rounds, LIMITS.rounds, this.settings.rounds);
    if ('pickSeconds' in s) this.settings.pickSeconds = c(s.pickSeconds, LIMITS.pickSeconds, this.settings.pickSeconds);
    this.changed();
  }

  canStart() { return this.phase === 'lobby' && this.team('red').length > 0 && this.team('blue').length > 0; }

  // ---------- match flow ----------
  start() {
    if (!this.canStart()) return false;
    this.resetMatch();
    this.starter = this.rng() < 0.5 ? 'red' : 'blue';
    this.round = 1;
    this.half = 0;
    this.setPhase('coin', TIMES.coin);
    return true;
  }

  pitchingTeam() { return this.half === 0 ? this.starter : other(this.starter); }
  battingTeam() { return other(this.pitchingTeam()); }
  current() { return this.pairs[this.atBat] || null; }

  setPhase(phase, ms) {
    this.phase = phase;
    this.endsAt = ms ? this.now() + ms * this.timeScale : 0;
    this.changed();
  }

  beginHalf() {
    const pt = this.pitchingTeam(), bt = this.battingTeam();
    this.pairs = makePairs(this.team(pt).map((p) => p.id), this.team(bt).map((p) => p.id), this.rng);
    this.atBat = 0;
  }

  beginAtBat() {
    this.picks = { pitcher: null, batter: null };
    this.drafts = { pitcher: null, batter: null };
    this.setPhase('intro', TIMES.intro);
  }

  roleOf(id) {
    const c = this.current();
    if (!c || this.phase !== 'pick') return null;
    if (c.pitcher === id) return 'pitcher';
    if (c.batter === id) return 'batter';
    return null;
  }

  clean(role, pos) {
    if (!pos || !Number.isFinite(+pos.x) || !Number.isFinite(+pos.y)) return null;
    const p = { x: +pos.x, y: +pos.y };
    return role === 'pitcher' ? clampBall(p) : clampBat(p);
  }

  // Live position while a player is still moving (used if their time runs out).
  draft(id, pos) {
    const role = this.roleOf(id);
    if (!role || this.picks[role]) return;
    const p = this.clean(role, pos);
    if (p) this.drafts[role] = p;
  }

  lock(id, pos) {
    const role = this.roleOf(id);
    if (!role || this.picks[role]) return;
    const p = this.clean(role, pos) || this.drafts[role];
    if (!p) return;
    this.picks[role] = p;
    if (this.picks.pitcher && this.picks.batter) this.reveal();
    else this.changed();
  }

  autoLock() {
    for (const role of ['pitcher', 'batter']) {
      if (!this.picks[role]) {
        this.picks[role] = this.drafts[role] || (role === 'pitcher' ? randomBall(this.rng) : randomBat(this.rng));
        this.picks[role + 'Auto'] = true;
      }
    }
    this.reveal();
  }

  reveal() {
    const c = this.current();
    const ball = this.picks.pitcher, bat = this.picks.batter;
    const { result, shares } = scorePitch(ball, bat);
    const note = '';
    // A foul ends the turn with no points for either side.
    let points = 0, team = null, scorer = null;
    if (result === 'miss') { points = POINTS.miss; team = this.pitchingTeam(); scorer = c.pitcher; }
    else if (result !== 'foul') { points = POINTS[result]; team = this.battingTeam(); scorer = c.batter; }
    if (points) {
      this.score[team] += points;
      const sp = this.player(scorer); if (sp) sp.stats.pts += points;
    }
    if (result === 'homerun') { const bp = this.player(c.batter); if (bp) bp.stats.homeruns++; }
    for (const id of [c.pitcher, c.batter]) { const p = this.player(id); if (p) p.stats.turns++; }
    this.last = {
      id: this.history.length + 1,
      round: this.round, half: this.half,
      pitcher: c.pitcher, batter: c.batter,
      ball, bat, result, shares, points, team, note,
      auto: { pitcher: !!this.picks.pitcherAuto, batter: !!this.picks.batterAuto },
    };
    this.history.push(this.last);
    this.setPhase('reveal', TIMES.reveal);
  }

  advance() {
    this.atBat++;
    if (this.atBat < this.pairs.length) { this.beginAtBat(); return; }
    if (this.half === 0) { this.half = 1; this.setPhase('switch', TIMES.switch); return; }
    if (this.round < this.settings.rounds) { this.round++; this.half = 0; this.setPhase('switch', TIMES.switch); return; }
    this.setPhase('end', 0);
  }

  // Called often by the host; moves the match along when a screen's time is up.
  tick() {
    if (!this.endsAt || this.now() < this.endsAt) return;
    switch (this.phase) {
      case 'coin': this.beginHalf(); this.beginAtBat(); break;
      case 'switch': this.beginHalf(); this.beginAtBat(); break;
      case 'intro': this.setPhase('pick', this.settings.pickSeconds * 1000); break;
      case 'pick': this.autoLock(); break;
      case 'reveal': this.advance(); break;
    }
  }

  backToLobby() { this.resetMatch(); this.players = this.players.filter((p) => p.connected); this.changed(); }

  // What every phone is allowed to see. Secret picks stay on the host until the reveal.
  publicState() {
    const c = this.current();
    return {
      seq: this.seq,
      phase: this.phase,
      players: this.players.map(({ id, name, team, connected, stats }) => ({ id, name, team, connected, stats: { ...stats } })),
      settings: { ...this.settings },
      score: { ...this.score },
      starter: this.starter,
      round: this.round,
      half: this.half,
      pitching: this.starter ? this.pitchingTeam() : null,
      batting: this.starter ? this.battingTeam() : null,
      atBat: this.atBat,
      atBats: this.pairs.length,
      current: c ? { ...c } : null,
      locked: { pitcher: !!this.picks.pitcher, batter: !!this.picks.batter },
      endsIn: this.endsAt ? Math.max(0, this.endsAt - this.now()) : 0,
      timeScale: this.timeScale,
      last: this.phase === 'reveal' || this.phase === 'end' || this.phase === 'intro' || this.phase === 'switch' ? this.last : null,
      canStart: this.canStart(),
      ghosts: this.ghosts(),
    };
  }

  // Faint marks for the current pair: where this pitcher threw, and where this batter
  // put the bat, in the previous round. Both were already shown at their reveals.
  ghosts() {
    const c = this.current();
    if (!c || this.round < 2 || !['intro', 'pick'].includes(this.phase)) return null;
    const prev = this.history.filter((h) => h.round === this.round - 1);
    const pitch = [...prev].reverse().find((h) => h.pitcher === c.pitcher);
    const swing = [...prev].reverse().find((h) => h.batter === c.batter);
    if (!pitch && !swing) return null;
    return { ball: pitch ? pitch.ball : null, bat: swing ? swing.bat : null };
  }
}
