// Tests: node test/run.mjs
import assert from 'node:assert/strict';
import { scorePitch, clampBall, clampBat, BAT, BALL_R, BOX, POINTS } from '../js/geometry.js';
import { Game, makePairs } from '../js/engine.js';
import { HostController, Bot } from '../js/protocol.js';
import { loopPair } from '../js/net.js';

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.error('  FAIL ' + name + '\n', e); process.exitCode = 1; }
};

// Seeded random numbers so runs repeat exactly.
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

console.log('Geometry');
const bat = { x: 50, y: 60 };
await test('ball on the green circle is a homerun', () => assert.equal(scorePitch({ x: 50, y: 60 }, bat).result, 'homerun'));
await test('ball slightly off green but inside yellow is a good hit', () => assert.equal(scorePitch({ x: 50 - 9, y: 60 }, bat).result, 'good'));
await test('ball on the taper, outside the yellow, is a hit', () => assert.equal(scorePitch({ x: 50 - 40, y: 60 }, bat).result, 'hit'));
await test('ball on the handle, where the hands grip, is a foul', () => assert.equal(scorePitch({ x: 50 - 130, y: 60 }, bat).result, 'foul'));
await test('ball on the knob is a foul', () => assert.equal(scorePitch({ x: 50 + BAT.knobX, y: 60 }, bat).result, 'foul'));
await test('ball grazing the barrel edge is a foul', () => assert.equal(scorePitch({ x: 50, y: 60 + BAT.barrelH + 6 }, bat).result, 'foul'));
await test('ball just outside the foul ring is a miss', () => assert.equal(scorePitch({ x: 50, y: 60 + BAT.barrelH + BAT.foul + BALL_R + 0.5 }, bat).result, 'miss'));
await test('green circle fits inside the yellow oval, and the oval inside the bat', async () => {
  const { inYellow, inBat } = await import('../js/geometry.js');
  for (let a = 0; a < Math.PI * 2; a += 0.05) {
    assert.ok(inYellow(bat.x + Math.cos(a) * BAT.gr * 0.999, bat.y + Math.sin(a) * BAT.gr * 0.999, bat), 'green inside yellow');
    const ex = bat.x + BAT.yx + Math.cos(a) * BAT.yrx * 0.999, ey = bat.y + Math.sin(a) * BAT.yry * 0.999;
    assert.ok(inBat(ex, ey, bat), 'yellow inside the bat');
  }
});
await test('ball far away is a miss', () => assert.equal(scorePitch({ x: 90, y: 120 }, { x: 10, y: 10 }).result, 'miss'));
await test('ball is kept inside the box', () => {
  assert.deepEqual(clampBall({ x: -50, y: 999 }), { x: BALL_R, y: BOX.h - BALL_R });
});
await test("bat's green circle is kept inside the box", () => {
  assert.deepEqual(clampBat({ x: 200, y: -3 }), { x: BOX.w - BAT.gr, y: BAT.gr });
});

console.log('Pairings');
await test('3 vs 1: everyone goes, the single player repeats', () => {
  const pairs = makePairs(['a', 'b', 'c'], ['x'], seeded(1));
  assert.equal(pairs.length, 3);
  assert.deepEqual(new Set(pairs.map((p) => p.pitcher)), new Set(['a', 'b', 'c']));
  assert.ok(pairs.every((p) => p.batter === 'x'));
});
await test('5 vs 3: smaller team repeats two different players', () => {
  for (let seed = 1; seed < 50; seed++) {
    const pairs = makePairs(['a', 'b', 'c', 'd', 'e'], ['x', 'y', 'z'], seeded(seed));
    assert.equal(pairs.length, 5);
    const bats = pairs.map((p) => p.batter);
    assert.deepEqual(new Set(bats), new Set(['x', 'y', 'z']));
    const counts = Object.values(bats.reduce((m, b) => ((m[b] = (m[b] || 0) + 1), m), {}));
    assert.ok(Math.max(...counts) <= 2, 'nobody repeats twice before others repeat');
  }
});
await test('pairings change between draws', () => {
  const rng = seeded(7);
  const seen = new Set();
  for (let i = 0; i < 20; i++) seen.add(JSON.stringify(makePairs(['a', 'b', 'c'], ['x', 'y', 'z'], rng)));
  assert.ok(seen.size > 5);
});

console.log('Full matches with simulated phones');

async function playMatch({ red, blue, rounds, seed, idleChance = 0, pickSeconds = 15, latency = 5 }) {
  const rng = seeded(seed);
  const game = new Game({ rng, timeScale: 0.01 });
  const host = new HostController(game, { tickMs: 5, resyncMs: 50 });
  const names = [...red.map((n) => [n, 'red']), ...blue.map((n) => [n, 'blue'])];
  const bots = [];
  for (const [name] of names) {
    const [hostEnd, phoneEnd] = loopPair(latency);
    host.attach(hostEnd, { isHost: bots.length === 0 });
    bots.push(new Bot(phoneEnd, name, { rng, thinkMs: [100, 900], idleChance }));
  }
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(game.players.length, names.length);
  // put everyone on the team the test asked for
  for (const [name, team] of names) game.setTeam(game.players.find((p) => p.name === name).id, team);
  game.updateSettings({ rounds, pickSeconds });
  assert.ok(game.start());
  const t0 = Date.now();
  while (game.phase !== 'end') {
    if (Date.now() - t0 > 60000) throw new Error('match did not finish, stuck in ' + game.phase);
    await new Promise((r) => setTimeout(r, 20));
  }
  host.stop();
  return game;
}

function checkMatch(game, red, blue, rounds) {
  const h = game.history;
  const real = h; // every turn counts once, fouls included
  const perHalf = Math.max(red.length, blue.length);
  assert.equal(real.length, rounds * 2 * perHalf, 'one scored turn per pair, per half, per round');
  // every player pitches or bats at least once in each half
  const byName = Object.fromEntries(game.players.map((p) => [p.id, p]));
  for (let r = 1; r <= rounds; r++) for (const half of [0, 1]) {
    const turns = real.filter((x) => x.round === r && x.half === half);
    const pitchTeam = half === 0 ? game.starter : game.starter === 'red' ? 'blue' : 'red';
    const pitchers = new Set(turns.map((x) => x.pitcher));
    const batters = new Set(turns.map((x) => x.batter));
    for (const p of game.players) {
      if (p.team === pitchTeam) assert.ok(pitchers.has(p.id), `${p.name} pitched in round ${r}`);
      else assert.ok(batters.has(p.id), `${p.name} batted in round ${r}`);
    }
    for (const x of turns) {
      assert.equal(byName[x.pitcher].team, pitchTeam);
      assert.notEqual(byName[x.batter].team, pitchTeam);
    }
  }
  // scores add up
  const sum = { red: 0, blue: 0 };
  for (const x of h) if (x.points) sum[x.team] += x.points;
  assert.deepEqual(sum, game.score);
  // points match the result
  for (const x of h) {
    const expected = { miss: POINTS.miss, foul: 0, hit: 1, good: 3, homerun: 10 }[x.result];
    assert.equal(x.points, expected);
  }
  const results = h.reduce((m, x) => ((m[x.result] = (m[x.result] || 0) + 1), m), {});
  return results;
}

for (const cfg of [
  { red: ['Ana', 'Beto', 'Caro'], blue: ['Dani', 'Eli'], rounds: 3, seed: 11 },
  { red: ['Lukk'], blue: ['Mamá'], rounds: 2, seed: 12 },
  { red: ['A', 'B', 'C', 'D'], blue: ['E', 'F', 'G', 'H'], rounds: 2, seed: 13 },
  { red: ['Solo'], blue: ['X', 'Y', 'Z', 'W'], rounds: 1, seed: 14, idleChance: 0.4 },
]) {
  await test(`${cfg.red.length} vs ${cfg.blue.length}, ${cfg.rounds} rounds${cfg.idleChance ? ', some players let the clock run out' : ''}`, async () => {
    const game = await playMatch(cfg);
    const results = checkMatch(game, cfg.red, cfg.blue, cfg.rounds);
    console.log(`       final ${game.score.red}-${game.score.blue}, starter ${game.starter}, results ${JSON.stringify(results)}`);
    if (cfg.idleChance) assert.ok(game.history.some((x) => x.auto.pitcher || x.auto.batter), 'timer ran out at least once');
  });
}

await test('a foul gives no points and the next pair is up', async () => {
  const game = new Game({ rng: seeded(3), timeScale: 0.001 });
  game.join('p', 'P'); game.join('q', 'Q'); game.join('b', 'B'); game.join('c', 'C');
  game.setTeam('p', 'red'); game.setTeam('q', 'red'); game.setTeam('b', 'blue'); game.setTeam('c', 'blue');
  game.start();
  game.starter = 'red';
  const step = () => { game.endsAt = 1; game.tick(); };
  step(); step(); // coin -> intro -> pick
  assert.equal(game.phase, 'pick');
  const first = game.current();
  game.lock(first.pitcher, { x: 40, y: 50 + BAT.barrelH + 6 }); game.lock(first.batter, { x: 40, y: 50 });
  assert.equal(game.last.result, 'foul');
  assert.equal(game.score.red + game.score.blue, 0);
  step(); // reveal -> intro for the next pair
  assert.equal(game.atBat, 1, 'moved on to the next pair');
});

await test('team chat reaches only the sender\'s team, and not from players who are up', async () => {
  const game = new Game({ rng: seeded(21), timeScale: 0.001 });
  const host = new HostController(game, { tickMs: 1000, resyncMs: 100000 });
  const phones = {};
  for (const [id, team] of [['r1', 'red'], ['r2', 'red'], ['b1', 'blue'], ['b2', 'blue']]) {
    const [h, p] = loopPair();
    host.attach(h);
    const got = [];
    p.onMessage((m) => m.t === 'chat' && got.push(m));
    p.send({ t: 'hello', pid: id, name: id });
    phones[id] = { p, got, team };
  }
  await new Promise((r) => setTimeout(r, 30));
  for (const id in phones) game.setTeam(id, phones[id].team);
  game.start(); game.starter = 'red';
  game.endsAt = 1; game.tick(); // coin -> intro
  const c = game.current();
  const idle = ['r1', 'r2'].find((id) => id !== c.pitcher);
  phones[idle].p.send({ t: 'chat', text: 'Go low!' });
  phones[c.pitcher].p.send({ t: 'chat', text: 'I am up, should not send' });
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(phones.r1.got.map((m) => m.text), ['Go low!']);
  assert.deepEqual(phones.r2.got.map((m) => m.text), ['Go low!']);
  assert.equal(phones.b1.got.length + phones.b2.got.length, 0, 'other team sees nothing');
  phones[idle].p.send({ t: 'chat', text: 'too fast' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(phones.r1.got.length, 1, 'messages sent too quickly are dropped');
  host.stop();
});

await test('faint marks show the current pair\'s picks from the previous round', async () => {
  const game = new Game({ rng: seeded(8), timeScale: 0.001 });
  game.join('p', 'P'); game.join('b', 'B');
  game.setTeam('p', 'red'); game.setTeam('b', 'blue');
  game.updateSettings({ rounds: 2 });
  game.start(); game.starter = 'red';
  const step = () => { game.endsAt = 1; game.tick(); };
  step(); step(); // coin -> intro -> pick (round 1, red pitches)
  assert.equal(game.publicState().ghosts, null, 'nothing to show in round 1');
  game.lock('p', { x: 11, y: 22 }); game.lock('b', { x: 33, y: 44 });
  step(); step(); step(); // reveal -> switch -> intro -> (pick) round 1, blue pitches
  if (game.phase === 'intro') step();
  game.lock('b', { x: 50, y: 60 }); game.lock('p', { x: 20, y: 30 });
  step(); step(); step(); // reveal -> switch (round 2) -> intro
  if (game.phase === 'intro') step();
  assert.equal(game.round, 2);
  const g = game.publicState().ghosts;
  assert.deepEqual(g.ball, { x: 11, y: 22 }, "P's pitch from round 1");
  assert.deepEqual(g.bat, { x: 33, y: 44 }, "B's bat from round 1");
});

await test('picks stay secret until the reveal', async () => {
  const game = new Game({ rng: seeded(5) });
  game.join('p', 'P'); game.join('b', 'B');
  game.setTeam('p', 'red'); game.setTeam('b', 'blue');
  game.start(); game.endsAt = 1; game.tick(); game.endsAt = 1; game.tick();
  const c = game.current();
  game.lock(c.pitcher, { x: 12, y: 34 });
  const s = JSON.stringify(game.publicState());
  assert.ok(!s.includes('"x":12'), 'pitch position not in the shared state');
  assert.equal(game.publicState().locked.pitcher, true);
});

await test('late joiners are turned away, but a dropped player can rejoin', async () => {
  const game = new Game({ rng: seeded(9) });
  game.join('p', 'P'); game.join('b', 'B');
  game.start();
  assert.equal(game.join('z', 'Z').ok, false);
  game.leave('b');
  assert.equal(game.player('b').connected, false);
  assert.equal(game.join('b', 'B').ok, true);
  assert.equal(game.player('b').connected, true);
});

console.log(`\n${passed} tests passed${process.exitCode ? ', some FAILED' : ''}`);
process.exit(process.exitCode || 0);
