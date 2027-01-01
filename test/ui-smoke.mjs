// Plays a whole practice match through the real screens in a simulated browser (jsdom).
// Needs jsdom: `npm install jsdom` somewhere, then
//   JSDOM_DIR=/path/with/node_modules node test/ui-smoke.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const require = createRequire(path.join(process.env.JSDOM_DIR || root, 'noop.js'));
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script type="module".*<\/script>/, '');
const dom = new JSDOM(html, { url: 'https://example.test/game/?speed=0.08', pretendToBeVisual: true });
const w = dom.window;

// canvas stub: every drawing call is accepted and ignored
const noop = () => {};
const gradient = { addColorStop: noop };
const ctx = new Proxy({}, {
  get: (t, k) => (k in t ? t[k] : (k.startsWith('create') ? () => gradient : noop)),
  set: (t, k, v) => { t[k] = v; return true; },
});
w.HTMLCanvasElement.prototype.getContext = () => ctx;
for (const k of ['window', 'document', 'localStorage', 'sessionStorage', 'history', 'location', 'navigator', 'HTMLElement', 'Event', 'URL', 'URLSearchParams']) {
  try { globalThis[k] = w[k]; } catch (e) { Object.defineProperty(globalThis, k, { value: w[k], configurable: true }); }
}
globalThis.requestAnimationFrame = (f) => w.requestAnimationFrame(f);
globalThis.getComputedStyle = w.getComputedStyle;
Object.defineProperty(w.HTMLElement.prototype, 'clientWidth', { get() { return 380; } });
Object.defineProperty(w.HTMLElement.prototype, 'clientHeight', { get() { return 420; } });
w.HTMLElement.prototype.setPointerCapture = noop;

const errors = [];
w.addEventListener('error', (e) => errors.push(e.message));
process.on('uncaughtException', (e) => { errors.push(String(e && e.stack || e)); });

await import(path.join(root, 'js/app.js'));
const $ = (s) => w.document.querySelector(s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const S = w.__rvb;
const log = (...a) => console.log('  ', ...a);

// home screen
if (!$('#create') || !$('#practice')) throw new Error('home screen missing buttons');
$('#name').value = 'Lukk';
$('#practice').click();
await wait(400);
if (!$('#teams')) throw new Error('lobby did not open');
const chips = [...w.document.querySelectorAll('.chip')].map((c) => c.textContent);
log('lobby players:', chips.join(', '));
if (chips.length !== 4) throw new Error('expected 4 players in the practice lobby');
// change settings through the host controls
w.document.querySelector('[data-k="rounds"][data-d="-1"]').click();
await wait(100);
log('rounds setting now', $('#vRounds').textContent);

$('#start').click();
const seen = new Set();
const stamps = new Set();
let myTurns = 0, lastKey = '';
const t0 = Date.now();
while (Date.now() - t0 < 120000) {
  await wait(25);
  const s = S.state;
  if (!s) continue;
  seen.add(s.phase);
  const st = $('#stampBox .big');
  if (st) stamps.add(st.textContent);
  // when it's my turn, drag a bit and lock in like a player would
  const lock = $('#lock');
  const key = `${s.round}-${s.half}-${s.atBat}-${s.fouls}`;
  if (s.phase === 'pick' && S.role && lock && !lock.classList.contains('hidden') && key !== lastKey) {
    lastKey = key;
    myTurns++;
    const stage = $('#stage');
    const ev = (type, x, y) => { const e = new w.Event(type); e.pointerId = 1; e.clientX = x; e.clientY = y; stage.dispatchEvent(e); };
    const before = { ...S.myPos };
    ev('pointerdown', 100, 100); ev('pointermove', 100 + Math.random() * 120 - 60, 100 + Math.random() * 120 - 60); ev('pointerup', 0, 0);
    if (S.myPos.x === before.x && S.myPos.y === before.y) log('(drag did not move, probably at the edge)');
    if (myTurns % 3 !== 0) lock.click(); // every third turn, let the clock run out
  }
  // try the team chat once when it's available
  const chatBtn = $('#chatBtn');
  if (!S.chatTried && chatBtn && !chatBtn.classList.contains('hidden')) {
    S.chatTried = true;
    chatBtn.click();
    w.document.querySelector('.preset').click();
  }
  if ($('#bubbles .bubble')) S.bubbleSeen = true;
  if (s.phase === 'end') break;
}
await wait(300);
log('phases seen:', [...seen].join(', '));
log('result stamps shown:', [...stamps].join(', '));
log('my turns:', myTurns);
const final = $('.final');
if (!final) throw new Error('final screen did not show');
log('final screen:', final.querySelector('.title').textContent, final.querySelector('.score').textContent.replace(/\s+/g, ' ').trim());
for (const p of ['coin', 'intro', 'pick', 'reveal', 'switch', 'end']) if (!seen.has(p)) throw new Error('never saw phase ' + p);
if (!myTurns) throw new Error('I never got a turn');
log('team chat bubble shown:', !!S.bubbleSeen);
if (!S.bubbleSeen) throw new Error('chat bubble never appeared');

// play again goes straight into a new match
$('#again').click();
await wait(300);
log('after Play again, phase is', S.state.phase);
if (S.state.phase !== 'coin') throw new Error('Play again did not start a new match');

if (errors.length) { console.error('Errors:', errors); process.exit(1); }
console.log('UI smoke test passed');
process.exit(0);
