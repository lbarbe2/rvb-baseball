// Screens, input and animation for every player's phone.
import { Game } from './engine.js';
import { HostController, Bot, CHAT_MAX } from './protocol.js';
import { loopPair, hostOnline, joinOnline, normalizeCode } from './net.js';
import { BOX, clampBall, clampBat, POINTS } from './geometry.js';
import * as R from './render.js';

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');
const params = new URLSearchParams(location.search);
const SPEED = Math.min(1, Math.max(0.05, Number(params.get('speed')) || 1)); // testing aid, practice only
const CHAT_PRESETS = ['Go high! ⬆️', 'Go low! ⬇️', 'Left! ⬅️', 'Right! ➡️', 'Middle!', 'Trust your gut', 'Nice one! 🎉', '👀'];
const BOT_NAMES = ['Robo Rita', 'Bolt', 'Chip', 'Sparky', 'Pixel', 'Dot', 'Gizmo', 'Nova'];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeIn = (k) => k * k;
const lerp = (a, b, k) => a + (b - a) * k;

function newPid() {
  const id = 'p-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  sessionStorage.setItem('rvb-pid', id);
  return id;
}

const S = {
  name: localStorage.getItem('rvb-name') || '',
  pid: sessionStorage.getItem('rvb-pid') || newPid(),
  conn: null, isHost: false, code: null, mode: null,
  game: null, controller: null, hostNet: null, bots: 0,
  state: null, screen: null,
  role: null, myPos: null, myLocked: false, lastDraft: 0,
  deadline: 0, pickTotal: 1, phaseKey: null,
  reveal: null, shownScore: { red: 0, blue: 0 },
  leaving: false, reconnecting: false, pingTimer: null, wakeLock: null,
};

const fx = new R.Confetti($('#fx'));

function toast(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

const nameOf = (id) => (S.state && S.state.players.find((p) => p.id === id)?.name) || '?';
const teamOf = (id) => (S.state && S.state.players.find((p) => p.id === id)?.team) || 'red';
const pill = (id, extra = '') => `<span class="pill ${teamOf(id)} ${id === S.pid ? 'me' : ''} ${extra}">${esc(nameOf(id))}</span>`;
const TEAM = { red: 'RED', blue: 'BLUE' };

// ======================================================= home
function showHome(error = '') {
  S.screen = 'home';
  const room = normalizeCode(params.get('room'));
  app.innerHTML = `
  <div class="screen home">
    <div class="logo">
      <div class="ball">⚾</div>
      <div class="vs"><span class="r">RED</span><span class="x">vs</span><span class="b">BLUE</span></div>
      <div class="sub">Baseball · guess the pitch, guess the swing</div>
    </div>
    <div class="card">
      <label class="field" for="name">Your name</label>
      <input id="name" class="input" maxlength="16" autocomplete="nickname" placeholder="Type your name" value="${esc(S.name)}">
    </div>
    <div class="card">
      <h3>Join friends</h3>
      <div class="row">
        <input id="code" class="input code" maxlength="4" autocapitalize="characters" placeholder="CODE" value="${esc(room)}">
        <button class="btn blue" id="join" style="flex:0 0 100px">Join</button>
      </div>
    </div>
    <button class="btn primary" id="create">Create a room</button>
    <button class="btn ghost" id="practice" style="margin-top:10px">🤖 Play against bots</button>
    <div class="err" id="err">${esc(error)}</div>
  </div>`;
  const nameEl = $('#name'), codeEl = $('#code');
  const getName = () => {
    const n = nameEl.value.trim();
    if (!n) { $('#err').textContent = 'Type your name first.'; nameEl.focus(); return null; }
    S.name = n; localStorage.setItem('rvb-name', n); return n;
  };
  codeEl.addEventListener('input', () => { codeEl.value = normalizeCode(codeEl.value); });
  $('#create').onclick = () => getName() && createRoom();
  $('#practice').onclick = () => getName() && startPractice();
  $('#join').onclick = () => {
    if (!getName()) return;
    const c = normalizeCode(codeEl.value);
    if (c.length !== 4) { $('#err').textContent = 'Room codes have 4 letters.'; codeEl.focus(); return; }
    joinRoom(c);
  };
  if (room && !S.name) nameEl.focus();
}

function showConnecting(text) {
  S.screen = 'connecting';
  app.innerHTML = `<div class="screen"><div class="spinner"></div><div class="note" style="text-align:center">${esc(text)}</div>
  <button class="link" id="cancel">Cancel</button></div>`;
  $('#cancel').onclick = () => leaveRoom();
}

function setUrlRoom(code) {
  const u = new URL(location.href);
  if (code) u.searchParams.set('room', code); else u.searchParams.delete('room');
  history.replaceState(null, '', u);
}

// ======================================================= rooms
async function createRoom() {
  showConnecting('Creating your room…');
  S.mode = 'online';
  S.game = new Game();
  S.controller = new HostController(S.game);
  try {
    S.hostNet = await hostOnline((conn) => S.controller.attach(conn));
  } catch (e) {
    cleanup();
    showHome(e.message);
    return;
  }
  S.code = S.hostNet.code;
  setUrlRoom(S.code);
  connectLocal();
}

function startPractice() {
  S.mode = 'practice';
  S.bots = 0;
  S.game = new Game({ timeScale: SPEED });
  S.controller = new HostController(S.game);
  S.code = null;
  connectLocal();
  setTimeout(() => { addBot(); addBot(); addBot(); }, 150);
}

function connectLocal() {
  const [hostEnd, myEnd] = loopPair();
  S.controller.attach(hostEnd, { isHost: true });
  useConn(myEnd);
}

function addBot() {
  if (!S.controller) return;
  const [hostEnd, botEnd] = loopPair(30);
  S.controller.attach(hostEnd);
  const name = BOT_NAMES[S.bots++ % BOT_NAMES.length];
  new Bot(botEnd, name, { thinkMs: [900, 3500] });
}

async function joinRoom(code) {
  showConnecting(`Joining room ${code}…`);
  S.mode = 'online';
  S.code = code;
  try {
    const conn = await joinOnline(code);
    setUrlRoom(code);
    useConn(conn);
  } catch (e) {
    cleanup();
    showHome(e.message);
  }
}

function useConn(conn) {
  S.conn = conn;
  S.leaving = false;
  conn.onMessage(onMessage);
  conn.onClose(() => onClosed(conn));
  conn.send({ t: 'hello', pid: S.pid, name: S.name });
  clearInterval(S.pingTimer);
  S.pingTimer = setInterval(() => conn.send({ t: 'ping' }), 4000);
}

function send(msg) { if (S.conn) S.conn.send(msg); }

function onMessage(m) {
  if (m.t === 'welcome') { S.isHost = !!m.isHost; return; }
  if (m.t === 'error') { const msg = m.msg; leaveRoom(false); showHome(msg); return; }
  if (m.t === 'state') onState(m.s);
  if (m.t === 'chat') showBubble(m);
}

async function onClosed(conn) {
  if (S.leaving || conn !== S.conn) return;
  if (S.isHost || S.mode !== 'online') return;
  // try to get back in with the same player id
  S.conn = null;
  for (let i = 0; i < 3; i++) {
    toast('Connection lost. Reconnecting…', 2000);
    await new Promise((r) => setTimeout(r, 1500));
    if (S.leaving) return;
    try { const c = await joinOnline(S.code); useConn(c); return; } catch (e) { /* retry */ }
  }
  showGone('The connection to the host was lost. The host needs to keep the game open on their phone.');
}

function showGone(text) {
  cleanup();
  S.screen = 'gone';
  app.innerHTML = `<div class="screen"><div class="logo"><div class="ball">⚾</div></div>
  <div class="card" style="text-align:center">${esc(text)}</div>
  <button class="btn primary" id="home">Back to start</button></div>`;
  $('#home').onclick = () => { setUrlRoom(null); showHome(); };
}

function cleanup() {
  S.leaving = true;
  clearInterval(S.pingTimer);
  try { S.conn && S.conn.close(); } catch (e) { /* ignore */ }
  try { S.controller && S.controller.stop(); } catch (e) { /* ignore */ }
  try { S.hostNet && S.hostNet.close(); } catch (e) { /* ignore */ }
  releaseWake();
  Object.assign(S, { conn: null, controller: null, hostNet: null, game: null, state: null, isHost: false, phaseKey: null, reveal: null });
}

function leaveRoom(goHome = true) {
  cleanup();
  setUrlRoom(null);
  if (goHome) showHome();
}

window.addEventListener('beforeunload', (e) => {
  if (S.isHost && S.mode === 'online' && S.state && S.state.players.length > 1) { e.preventDefault(); e.returnValue = ''; }
});

// ======================================================= state
function onState(s) {
  S.state = s;
  if (s.phase === 'lobby') {
    if (S.screen !== 'lobby') buildLobby();
    updateLobby();
    return;
  }
  if (S.screen !== 'game') buildGame();
  updateGame(s);
}

// ======================================================= lobby
function buildLobby() {
  S.screen = 'lobby';
  S.rendered = new Set();
  S.phaseKey = null;
  const practice = S.mode === 'practice';
  app.innerHTML = `
  <div class="screen lobby">
    <div class="roomhead">
      <div class="lbl">${practice ? 'Playing against bots' : 'Room code'}</div>
      ${practice ? '<div class="code" style="letter-spacing:2px;font-size:30px">Practice</div>' : `<div class="code">${esc(S.code)}</div>
      <button class="btn small ghost" id="share">Share invite link</button>`}
    </div>
    <div class="teams" id="teams"></div>
    <button class="btn ghost" id="switch">Switch my team</button>
    <div id="hostArea" style="margin-top:14px"></div>
    <div class="card" style="margin-top:14px">
      <h3>How to play</h3>
      <ul class="rules">
        <li>A coin flip picks which team pitches first. Teams swap sides once everyone has had a turn.</li>
        <li><b>Pitcher:</b> drag anywhere to aim the ball's shadow inside the box, then lock it in.</li>
        <li><b>Batter:</b> drag to place your bat. It stays level, and its green circle has to stay inside the box.</li>
        <li>Nobody sees the other pick until the reveal. Teammates who aren't up can send tips with 💬, and only their own team sees them.</li>
        <li><b>Points:</b> bat misses, pitcher's team +${POINTS.miss}. Batter's team:
          <span class="swatch" style="background:#b8c1cb"></span>grey +${POINTS.hit},
          <span class="swatch" style="background:var(--yellow)"></span>yellow +${POINTS.good},
          <span class="swatch" style="background:var(--green)"></span>green home run +${POINTS.homerun}.</li>
        <li>The zone with most of the ball counts (green also counts as yellow). Touching the <span style="color:#ff8a95">red edge</span> or landing on the <span style="color:#ff8a95">red handle</span> (where the hands grip) is a foul: no points for either side, and the next pair is up.</li>
      </ul>
    </div>
    <button class="link" id="leave">Leave room</button>
  </div>`;
  $('#switch').onclick = () => {
    const me = S.state.players.find((p) => p.id === S.pid);
    if (me) send({ t: 'team', team: me.team === 'red' ? 'blue' : 'red' });
  };
  $('#leave').onclick = () => leaveRoom();
  const share = $('#share');
  if (share) share.onclick = shareInvite;
}

async function shareInvite() {
  const url = `${location.origin}${location.pathname}?room=${S.code}`;
  const text = `Join my Red vs Blue baseball game! Room code ${S.code}`;
  try {
    if (navigator.share) { await navigator.share({ title: 'Red vs Blue', text, url }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Invite link copied'); }
  catch (e) { toast(url, 6000); }
}

function updateLobby() {
  const s = S.state;
  const col = (team) => {
    const list = s.players.filter((p) => p.team === team).map((p) => {
      const isNew = !S.rendered.has(p.id);
      S.rendered.add(p.id);
      const tag = p.id === S.pid ? 'you' : p.id.startsWith('bot-') ? 'bot' : (p.connected ? '' : 'away');
      return `<button class="chip ${isNew ? 'new' : ''} ${p.id === S.pid ? 'me' : ''} ${p.connected ? '' : 'off'}" data-pid="${esc(p.id)}" data-team="${team}">${esc(p.name)}<span class="tag">${tag}</span></button>`;
    }).join('');
    return `<div class="teamcol ${team}"><h4>${TEAM[team]}</h4>${list || '<div class="note" style="text-align:center">nobody yet</div>'}</div>`;
  };
  $('#teams').innerHTML = col('red') + col('blue');
  if (S.isHost) {
    for (const el of app.querySelectorAll('.chip')) {
      el.onclick = () => send({ t: 'move', pid: el.dataset.pid, team: el.dataset.team === 'red' ? 'blue' : 'red' });
    }
  }
  const area = $('#hostArea');
  if (S.isHost) {
    if (!$('#hostCard')) {
      area.innerHTML = `
      <div class="card" id="hostCard">
        <h3>Match settings</h3>
        <div class="stepper"><span class="name">Rounds</span><span class="ctl"><button data-k="rounds" data-d="-1">−</button><span class="val" id="vRounds"></span><button data-k="rounds" data-d="1">+</button></span></div>
        <div class="stepper"><span class="name">Seconds to pick</span><span class="ctl"><button data-k="pickSeconds" data-d="-5">−</button><span class="val" id="vSecs"></span><button data-k="pickSeconds" data-d="5">+</button></span></div>
        <div class="row" style="margin-top:10px">
          <button class="btn small ghost" id="shuffle">Shuffle teams</button>
          <button class="btn small ghost" id="addbot">Add a bot</button>
        </div>
        <div class="note" style="margin-top:10px">Tap a name to move that player to the other team.${S.mode === 'online' ? ' Keep this screen open during the match: your phone runs the game.' : ''}</div>
      </div>
      <button class="btn primary" id="start">Start match</button>`;
      for (const b of area.querySelectorAll('.stepper button')) {
        b.onclick = () => send({ t: 'settings', settings: { [b.dataset.k]: S.state.settings[b.dataset.k] + Number(b.dataset.d) } });
      }
      $('#shuffle').onclick = () => send({ t: 'shuffle' });
      $('#addbot').onclick = () => addBot();
      $('#start').onclick = () => send({ t: 'start' });
    }
    $('#vRounds').textContent = s.settings.rounds;
    $('#vSecs').textContent = s.settings.pickSeconds + 's';
    const st = $('#start');
    st.disabled = !s.canStart;
    st.textContent = s.canStart ? 'Start match' : 'Each team needs at least 1 player';
  } else {
    area.innerHTML = `<div class="note" style="text-align:center">Waiting for the host to start… ${s.settings.rounds} round${s.settings.rounds > 1 ? 's' : ''}, ${s.settings.pickSeconds}s to pick.</div>`;
  }
}

// ======================================================= game screen
function buildGame() {
  S.screen = 'game';
  app.innerHTML = `
  <div class="screen game">
    <header class="scoreboard">
      <div class="team red"><span class="tname">RED</span><span class="pts" id="sRed">0</span></div>
      <div class="mid"><b id="roundInfo"></b><br><span id="halfInfo"></span></div>
      <div class="team blue"><span class="pts" id="sBlue">0</span><span class="tname">BLUE</span></div>
    </header>
    <div class="matchup" id="matchup"></div>
    <div class="stage" id="stage"><canvas id="field"></canvas><div class="hint" id="hint"></div><div id="stampBox"></div></div>
    <footer class="actions">
      <div class="timer hidden" id="timer"><svg viewBox="0 0 56 56"><circle class="bg" cx="28" cy="28" r="24"/><circle class="fg" id="ring" cx="28" cy="28" r="24" stroke-dasharray="150.8" stroke-dashoffset="0"/></svg><span id="secs"></span></div>
      <button class="btn primary hidden" id="lock">Lock in</button>
      <div class="status" id="status"></div>
      <button class="chatbtn hidden" id="chatBtn" aria-label="Talk to your team">💬</button>
    </footer>
    <div class="chatpanel hidden" id="chatPanel">
      <div class="chathead">Only your team sees this</div>
      <div class="presets">${CHAT_PRESETS.map((t) => `<button class="preset">${esc(t)}</button>`).join('')}</div>
      <form class="row" id="chatForm"><input id="chatText" class="input" maxlength="${CHAT_MAX}" placeholder="Message your team" autocomplete="off"><button class="btn small primary" style="flex:0 0 auto">Send</button></form>
    </div>
    <div class="bubbles" id="bubbles"></div>
    <div id="overlayBox"></div>
  </div>`;
  S.canvas = $('#field');
  S.ctx = S.canvas.getContext('2d');
  S.shownScore = { ...S.state.score };
  setupInput();
  $('#lock').onclick = lockIn;
  $('#chatBtn').onclick = () => { const p = $('#chatPanel'); p.classList.toggle('hidden'); };
  for (const b of app.querySelectorAll('.preset')) b.onclick = () => sendChat(b.textContent);
  $('#chatForm').addEventListener('submit', (e) => { e.preventDefault(); sendChat($('#chatText').value); $('#chatText').value = ''; });
  requestWake();
  requestAnimationFrame(frame);
}

function turnKey(s) { return [s.phase, s.round, s.half, s.atBat, s.last && s.last.id].join('|'); }

function updateGame(s) {
  const key = turnKey(s);
  const changed = key !== S.phaseKey;
  S.phaseKey = key;

  // keep a local clock in step with the host
  const dl = performance.now() + s.endsIn;
  if (changed || Math.abs(dl - S.deadline) > 400) S.deadline = dl;

  $('#roundInfo').textContent = `Round ${s.round} of ${s.settings.rounds}`;
  $('#halfInfo').innerHTML = s.pitching
    ? `<span class="batting-dot" style="background:var(--${s.pitching})"></span>${TEAM[s.pitching]} pitching`
    : '';

  const c = s.current;
  const role = s.phase === 'pick' && c ? (c.pitcher === S.pid ? 'pitcher' : c.batter === S.pid ? 'batter' : null) : null;
  if (c && ['intro', 'pick', 'reveal'].includes(s.phase)) {
    $('#matchup').innerHTML = `${pill(c.pitcher, s.locked.pitcher && s.phase === 'pick' ? 'done' : '')}<span class="vs">⚾ pitches to 🏏</span>${pill(c.batter, s.locked.batter && s.phase === 'pick' ? 'done' : '')}`;
  } else $('#matchup').innerHTML = '';

  if (changed) {
    if (s.phase !== 'reveal') clearStamp();
    if (s.phase !== 'reveal') syncScore(s.score);
    if (s.phase === 'coin') showCoin(s);
    else if (s.phase === 'intro') showIntro(s);
    else if (s.phase === 'switch') showSwitch(s);
    else if (s.phase === 'end') showFinal(s);
    else hideOverlay();
    if (s.phase === 'pick') {
      S.role = role;
      S.myLocked = false;
      S.myPos = role === 'pitcher' ? clampBall({ x: BOX.w / 2, y: BOX.h / 2 }) : role === 'batter' ? clampBat({ x: BOX.w / 2, y: BOX.h / 2 }) : null;
      S.pickTotal = s.settings.pickSeconds * 1000 * (s.timeScale || 1);
      if (role && navigator.vibrate) navigator.vibrate(30);
    } else S.role = null;
    if (s.phase === 'reveal' && s.last) startReveal(s.last);
  }
  if (s.phase === 'end') updateFinalButtons();
  updateActions(s);
}

function updateActions(s) {
  const lock = $('#lock'), status = $('#status'), timer = $('#timer'), hint = $('#hint');
  const picking = s.phase === 'pick';
  timer.classList.toggle('hidden', !picking);
  lock.classList.toggle('hidden', !(picking && S.role && !S.myLocked));
  let st = '', h = '';
  const c = s.current;
  if (picking && c) {
    if (S.role && !S.myLocked) {
      h = S.role === 'pitcher' ? 'Drag anywhere to aim the ball. The batter can’t see it.' : 'Drag anywhere to place your bat. The pitcher can’t see it.';
    } else if (S.role) {
      const otherId = S.role === 'pitcher' ? c.batter : c.pitcher;
      st = `Locked in. Waiting for ${esc(nameOf(otherId))}…`;
    } else {
      st = `${esc(nameOf(c.pitcher))} and ${esc(nameOf(c.batter))} are choosing…`;
    }
  } else if (s.phase === 'reveal') st = '';
  status.innerHTML = st;
  hint.textContent = h;
  // team chat is for players who aren't pitching or batting right now
  const me = s.players.find((p) => p.id === S.pid);
  const up = c && (c.pitcher === S.pid || c.batter === S.pid) && (s.phase === 'intro' || s.phase === 'pick');
  const canChat = !!me && !up && s.phase !== 'end';
  $('#chatBtn').classList.toggle('hidden', !canChat);
  if (!canChat) $('#chatPanel').classList.add('hidden');
}

function sendChat(text) {
  const t = String(text || '').trim().slice(0, CHAT_MAX);
  if (!t) return;
  send({ t: 'chat', text: t });
  $('#chatPanel').classList.add('hidden');
}

function showBubble(m) {
  const box = $('#bubbles');
  if (!box) return;
  const b = document.createElement('div');
  b.className = `bubble ${m.team === 'blue' ? 'blue' : 'red'}`;
  b.innerHTML = `<b>${esc(m.name)}</b>${esc(m.text)}`;
  box.appendChild(b);
  setTimeout(() => b.remove(), 4800);
}

function setupInput() {
  const stage = $('#stage');
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    if (!S.role || S.myLocked || !S.myPos) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id || S.myLocked || !S.myPos || !S.view) return;
    const dx = (e.clientX - drag.x) / S.view.scale, dy = (e.clientY - drag.y) / S.view.scale;
    drag.x = e.clientX; drag.y = e.clientY;
    const p = { x: S.myPos.x + dx, y: S.myPos.y + dy };
    S.myPos = S.role === 'pitcher' ? clampBall(p) : clampBat(p);
    const now = performance.now();
    if (now - S.lastDraft > 250) { S.lastDraft = now; send({ t: 'draft', pos: S.myPos }); }
  });
  const end = (e) => { if (drag && e.pointerId === drag.id) { drag = null; if (S.myPos && !S.myLocked) send({ t: 'draft', pos: S.myPos }); } };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
}

function lockIn() {
  if (!S.role || S.myLocked || !S.myPos) return;
  S.myLocked = true;
  send({ t: 'lock', pos: S.myPos });
  if (navigator.vibrate) navigator.vibrate(20);
  updateActions(S.state);
}

function syncScore(score) {
  for (const team of ['red', 'blue']) {
    if (S.shownScore[team] !== score[team]) {
      S.shownScore[team] = score[team];
      const el = $(team === 'red' ? '#sRed' : '#sBlue');
      if (el) { el.textContent = score[team]; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    }
  }
  const r = $('#sRed'), b = $('#sBlue');
  if (r) r.textContent = S.shownScore.red;
  if (b) b.textContent = S.shownScore.blue;
}

// ======================================================= overlays
function showOverlay(html, cls = '') {
  const box = $('#overlayBox');
  if (!box) return;
  box.innerHTML = `<div class="overlay ${cls}"><div class="ovcard">${html}</div></div>`;
}
function hideOverlay() {
  const ov = $('#overlayBox .overlay');
  if (!ov) return;
  ov.classList.add('out');
  setTimeout(() => { if (ov.parentNode) ov.remove(); }, 300);
}

function showCoin(s) {
  const turns = s.starter === 'red' ? 1800 : 1980;
  showOverlay(`
    <div class="kicker">Coin flip</div>
    <div class="coinwrap"><div class="coin" style="--turns:${turns}deg"><div class="face red">RED</div><div class="face blue">BLUE</div></div></div>
    <div class="coinresult" style="color:var(--${s.starter})">${TEAM[s.starter]} pitches first!</div>`);
}

function showIntro(s) {
  const c = s.current;
  if (!c) return;
  const halfName = s.half === 0 ? '1st half' : '2nd half';
  let mine = '';
  if (c.pitcher === S.pid) mine = 'You’re pitching! Get ready to aim.';
  else if (c.batter === S.pid) mine = 'You’re batting! Get ready to place your bat.';
  showOverlay(`
    <div class="kicker">Round ${s.round} · ${halfName} · turn ${s.atBat + 1} of ${s.atBats}</div>
    <div class="title">Next up</div>
    <div class="duel">
      <span class="pill ${teamOf(c.pitcher)}">⚾ ${esc(nameOf(c.pitcher))} <span class="role">pitches</span></span>
      <span class="pill ${teamOf(c.batter)}">🏏 ${esc(nameOf(c.batter))} <span class="role">bats</span></span>
    </div>
    ${mine ? `<div class="yourole">${mine}</div>` : ''}`);
}

function showSwitch(s) {
  const newRound = s.half === 0;
  showOverlay(`
    <div class="kicker">${newRound ? `Round ${s.round} of ${s.settings.rounds}` : 'Everyone had a turn'}</div>
    <div class="title">${newRound ? 'New round!' : 'Switch sides!'}</div>
    <div style="font-size:20px;font-weight:800"><span style="color:var(--${s.pitching})">${TEAM[s.pitching]}</span> pitches now,
      <span style="color:var(--${s.batting})">${TEAM[s.batting]}</span> bats.</div>
    <div class="note" style="margin-top:10px">New random pairs are drawn every half.</div>`);
}

function showFinal(s) {
  const { red, blue } = s.score;
  const win = red === blue ? null : red > blue ? 'red' : 'blue';
  const ranked = s.players.slice().sort((a, b) => b.stats.pts - a.stats.pts);
  showOverlay(`
    <div class="final">
      <div class="kicker">Final score</div>
      <div class="title" style="color:${win ? `var(--${win})` : 'var(--yellow)'}">${win ? `${TEAM[win]} WINS!` : 'IT’S A TIE!'}</div>
      <div class="score"><span class="r">${red}</span> <span style="color:var(--muted);font-size:30px">–</span> <span class="b">${blue}</span></div>
      <div class="list">${ranked.map((p, i) => `<div style="animation-delay:${0.1 * i}s"><span><span class="swatch" style="background:var(--${p.team})"></span>${esc(p.name)}${p.stats.homeruns ? ` · ${p.stats.homeruns} HR` : ''}</span><b>${p.stats.pts} pts</b></div>`).join('')}</div>
      <div class="btns" id="finalBtns"></div>
    </div>`);
  fx.burst({ colors: win ? [win === 'red' ? '#ff4d5e' : '#3d8bff', '#ffd028', '#ffffff'] : undefined, count: 180 });
  updateFinalButtons();
}

function updateFinalButtons() {
  const box = $('#finalBtns');
  if (!box) return;
  if (S.isHost) {
    if (!box.dataset.ready) {
      box.dataset.ready = '1';
      box.innerHTML = `<button class="btn primary" id="again">Play again</button><button class="btn ghost" id="toLobby">Back to lobby</button>`;
      $('#again').onclick = () => { send({ t: 'lobby' }); send({ t: 'start' }); };
      $('#toLobby').onclick = () => send({ t: 'lobby' });
    }
  } else box.innerHTML = '<div class="note">Waiting for the host to start another match…</div>';
}

// ======================================================= reveal animation
// Reveal timeline (ms): the pitcher winds up and throws, the batter swings,
// then the camera moves in on the spot where the ball arrived.
const T_RELEASE = R.RELEASE_MS;
const T_HIT = 1300;
const T_SWING = 950;
const CAM = { wideIn: [0, 450], closeIn: [1550, 2150], back: [4650, 5400] };

function startReveal(last) {
  S.reveal = { last, t0: performance.now(), hit: false, stamped: false, trail: [] };
}

function clearStamp() { const b = $('#stampBox'); if (b) b.innerHTML = ''; }

function stamp(last) {
  const who = (id) => esc(nameOf(id));
  const map = {
    homerun: ['HOME RUN!', 'var(--green)'],
    good: ['GREAT HIT!', 'var(--yellow)'],
    hit: ['HIT!', '#ffffff'],
    foul: ['FOUL!', '#ff8a95'],
    miss: ['STRIKE!', '#ffffff'],
  };
  const [text, color] = map[last.result];
  let small = '';
  if (last.result === 'foul') small = 'No points for either side';
  else if (last.result === 'miss') small = `${who(last.pitcher)} got it past the bat`;
  else small = `${who(last.batter)} connects`;
  const autos = [];
  if (last.auto.pitcher) autos.push(who(last.pitcher));
  if (last.auto.batter) autos.push(who(last.batter));
  if (autos.length) small += `<br>Time ran out for ${autos.join(' and ')}`;
  const pts = last.points ? `<div class="pts" style="color:var(--${last.team})">+${last.points} ${TEAM[last.team]}</div>` : '';
  $('#stampBox').innerHTML = `<div class="stamp"><div class="big" style="color:${color}">${text}</div>${pts}<div class="small">${small}</div></div>`;
}

function impact(last) {
  syncScore(S.state.score);
  const r = last.result;
  if (navigator.vibrate) navigator.vibrate(r === 'homerun' ? [60, 40, 140] : r === 'miss' ? 25 : 50);
  if (r === 'homerun') fx.burst({ colors: ['#28d678', '#ffd028', '#ffffff', last.team === 'red' ? '#ff4d5e' : '#3d8bff'], count: 120, y: 0.45 });
}

function revealCamera(last, t) {
  const grip = R.gripPoint(last.bat);
  const wide = { x0: Math.min(R.VIEW.x0, grip.x - 42), y0: R.VIEW.y0, x1: Math.max(R.VIEW.x1, last.ball.x + 40), y1: R.VIEW.y1 };
  const b = last.ball;
  const close = { x0: b.x - 58, y0: b.y - 40, x1: b.x + 58, y1: b.y + 40 };
  const ease = (k) => k * k * (3 - 2 * k);
  const seg = ([a, z]) => ease(clamp01((t - a) / (z - a)));
  if (t < CAM.closeIn[0]) return R.lerpRect(R.VIEW, wide, seg(CAM.wideIn));
  if (t < CAM.back[0]) return R.lerpRect(wide, close, seg(CAM.closeIn));
  return R.lerpRect(close, R.VIEW, seg(CAM.back));
}

function drawReveal(ctx, t) {
  const { last } = S.reveal;
  const ball = last.ball, bat = last.bat, r = last.result;
  const sinceHit = t - T_HIT;
  let shake = 0;
  if (sinceHit > 0 && sinceHit < 280) shake = { homerun: 5, good: 3, hit: 2, foul: 2, miss: 0 }[r] * (1 - sinceHit / 280);
  R.begin(ctx, S.view, shake);
  R.drawField(ctx);
  R.drawBox(ctx, t, { glow: sinceHit > 0 && last.team ? Math.max(0, 1 - sinceHit / 1500) : 0, team: sinceHit > 0 ? last.team : null });

  // the pitcher winds up and throws
  const hand = R.drawPitcher(ctx, t, teamOf(last.pitcher));

  // after impact, the bat's placement shows with its zones, and the zone that was hit glows
  const zone = { homerun: 'green', good: 'yellow', hit: 'grey', foul: 'foul' }[r] || null;
  const glow = sinceHit > 0 ? 0.6 + 0.4 * Math.sin(sinceHit / 120) : 0;
  if (sinceHit > 0) R.drawBat(ctx, bat, { alpha: clamp01(sinceHit / 200) * (r === 'miss' ? 0.7 : 1), highlight: zone, glow, t });

  // the batter: ready, swing to the spot at impact, then follow through
  let angle;
  if (t < T_SWING) angle = -1.35 + Math.sin(t / 180) * 0.05;
  else if (t < T_HIT) angle = -1.35 * (1 - easeIn((t - T_SWING) / (T_HIT - T_SWING)));
  else angle = 0.9 * easeOut(clamp01(sinceHit / 450));
  const swing = t < T_SWING ? 0 : clamp01((t - T_SWING) / (T_HIT - T_SWING));
  const fade = sinceHit > 600 ? Math.max(0.25, 1 - (sinceHit - 600) / 500) : 1;
  R.drawBatter(ctx, bat, teamOf(last.batter), swing, fade);
  R.drawRealBat(ctx, bat, { angle, alpha: fade });

  // where the ball is heading, faintly, while it flies
  if (sinceHit < 0 && t > T_RELEASE) R.drawBallShadow(ctx, ball, { alpha: 0.35, t, locked: true });

  let pos = null, scale = 1, alpha = 1;
  if (sinceHit < 0) {
    if (t >= T_RELEASE) {
      const k = easeIn(clamp01((t - T_RELEASE) / (T_HIT - T_RELEASE)));
      pos = { x: lerp(hand.x, ball.x, k), y: lerp(hand.y, ball.y, k) - Math.sin(k * Math.PI) * 10 };
      scale = lerp(0.22, 1, k);
    }
  } else {
    if (!S.reveal.hit) { S.reveal.hit = true; impact(last); }
    const u = sinceHit;
    const side = ball.x < bat.x ? -1 : 1;
    if (r === 'homerun') {
      const k = easeOut(clamp01(u / 1100));
      pos = { x: lerp(ball.x, R.MOUND.x + (ball.x - R.MOUND.x) * 0.3, k), y: lerp(ball.y, -140, k) };
      scale = lerp(1, 0.15, k);
    } else if (r === 'good') {
      const k = easeOut(clamp01(u / 1000));
      pos = { x: lerp(ball.x, ball.x + side * 70, k), y: lerp(ball.y, -110, k) };
      scale = lerp(1, 0.3, k);
    } else if (r === 'hit') {
      const k = clamp01(u / 900);
      pos = { x: lerp(ball.x, ball.x + side * 70, k), y: ball.y - Math.abs(Math.sin(k * Math.PI * 2)) * 26 * (1 - k) - k * 10 };
      scale = lerp(1, 0.7, k);
    } else if (r === 'foul') {
      const k = easeOut(clamp01(u / 600));
      pos = { x: lerp(ball.x, ball.x + side * 110, k), y: lerp(ball.y, ball.y + 25, k) };
    } else {
      const k = clamp01(u / 550);
      pos = { x: ball.x, y: ball.y + k * 8 };
      scale = lerp(1, 1.7, k);
      alpha = 1 - k;
    }
    if (u < 500) R.drawFlash(ctx, ball, u / 500, r === 'homerun' ? '40,214,120' : r === 'good' ? '255,208,40' : r === 'foul' ? '255,90,90' : '255,255,255');
    // the exact spot where the ball arrived stays marked
    R.drawImpact(ctx, ball, t, r === 'foul' ? '#ff8a95' : '#ffffff');
    if (!S.reveal.stamped && u > 150) { S.reveal.stamped = true; stamp(last); }
  }
  if (pos) {
    const tr = S.reveal.trail;
    tr.push({ x: pos.x, y: pos.y, s: scale });
    if (tr.length > 12) tr.shift();
    if (alpha > 0.05) R.drawTrail(ctx, tr);
    R.drawBall(ctx, pos, { scale, rot: t / 70, alpha });
  }
}

// Faint marks of where the other side put the ball or bat last turn.
function drawGhosts(ctx, s, now) {
  const last = s.last;
  if (!last) return;
  const showBat = S.role !== 'batter', showBall = S.role !== 'pitcher';
  if (showBat) {
    R.drawBat(ctx, last.bat, { alpha: 0.16, t: now, ghost: true });
    R.drawLabel(ctx, 'last bat', last.bat.x, last.bat.y - 13, 0.45);
  }
  if (showBall) {
    R.drawBallShadow(ctx, last.ball, { alpha: 0.22, t: 0, locked: true });
    R.drawLabel(ctx, 'last ball', last.ball.x, last.ball.y - 10, 0.45);
  }
}

// ======================================================= frame loop
function frame(now) {
  if (S.screen !== 'game' || !S.canvas) return;
  const s = S.state, ctx = S.ctx;
  if (s.phase === 'reveal' && S.reveal) {
    const t = (now - S.reveal.t0) / (s.timeScale || 1);
    S.view = R.fitView(S.canvas, revealCamera(S.reveal.last, t));
    drawReveal(ctx, t);
  } else {
    S.view = R.fitView(S.canvas);
    R.begin(ctx, S.view);
    R.drawField(ctx);
    R.drawBox(ctx, now);
    if (s.pitching) R.drawPitcher(ctx, null, s.pitching);
    if (s.phase === 'pick') {
      drawGhosts(ctx, s, now);
      if (S.role === 'pitcher' && S.myPos) R.drawBallShadow(ctx, S.myPos, { t: now, locked: S.myLocked });
      else if (S.role === 'batter' && S.myPos) R.drawBat(ctx, S.myPos, { t: now, alpha: S.myLocked ? 0.75 : 1 });
      else R.drawWaiting(ctx, now);
    }
  }
  if (s.phase === 'pick') {
    const left = Math.max(0, S.deadline - now);
    const frac = clamp01(left / S.pickTotal);
    const ring = $('#ring');
    if (ring) ring.setAttribute('stroke-dashoffset', String(150.8 * (1 - frac)));
    const secs = $('#secs');
    const shown = Math.ceil(left / 1000 / (s.timeScale || 1));
    if (secs && secs.textContent !== String(shown)) secs.textContent = shown;
    $('#timer').classList.toggle('low', left < S.pickTotal * 0.3);
  }
  requestAnimationFrame(frame);
}

// keep the screen awake during a match
async function requestWake() {
  try { if ('wakeLock' in navigator && !S.wakeLock) S.wakeLock = await navigator.wakeLock.request('screen'); S.wakeLock?.addEventListener('release', () => { S.wakeLock = null; }); }
  catch (e) { /* not supported */ }
}
function releaseWake() { try { S.wakeLock && S.wakeLock.release(); } catch (e) { /* ignore */ } S.wakeLock = null; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.screen === 'game') requestWake(); });

// testing hook: lets automated checks see the current state
window.__rvb = S;

showHome();
