// Canvas drawing for the field, ball and bat. Shapes match geometry.js exactly,
// so what players see is what gets scored.
import { BOX, BALL_R, BAT, batHalf, batExtent } from './geometry.js';

// The box sits in the lower middle, with the pitcher's mound up top.
// Bat parts far outside the box can never meet the ball, so they may go off screen.
export const VIEW = { x0: BOX.w / 2 - 110, y0: -104, x1: BOX.w / 2 + 110, y1: BOX.h + 22 };
export const COLORS = { red: '#ff4d5e', blue: '#3d8bff' };
export const MOUND = { x: BOX.w / 2, y: -48 }; // where the pitcher's feet are

export function lerpRect(a, b, k) {
  return { x0: a.x0 + (b.x0 - a.x0) * k, y0: a.y0 + (b.y0 - a.y0) * k, x1: a.x1 + (b.x1 - a.x1) * k, y1: a.y1 + (b.y1 - a.y1) * k };
}

// Fits a world rectangle (default: the normal view) into the canvas, centred.
export function fitView(canvas, rect = VIEW) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const vw = rect.x1 - rect.x0, vh = rect.y1 - rect.y0;
  const scale = Math.min(w / vw, h / vh);
  const ox = (w - vw * scale) / 2 - rect.x0 * scale;
  const oy = (h - vh * scale) / 2 - rect.y0 * scale;
  return { dpr, w, h, scale, ox, oy };
}

export function begin(ctx, v, shake = 0) {
  ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
  ctx.clearRect(0, 0, v.w, v.h);
  const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
  ctx.setTransform(v.dpr * v.scale, 0, 0, v.dpr * v.scale, v.dpr * (v.ox + sx), v.dpr * (v.oy + sy));
}

export function toWorld(v, px, py) { return { x: (px - v.ox) / v.scale, y: (py - v.oy) / v.scale }; }

// Grass lines, dirt around home plate, chalk batter's boxes and the pitcher's mound.
export function drawField(ctx) {
  const cx = BOX.w / 2, home = BOX.h + 8;
  ctx.save();
  // foul lines running away from home plate
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.2;
  // (they start past the dirt so they don't cross the strike box)
  ctx.beginPath(); ctx.moveTo(cx - 85, home - 85); ctx.lineTo(cx - 400, home - 400); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + 85, home - 85); ctx.lineTo(cx + 400, home - 400); ctx.stroke();
  // dirt circle around home plate
  ctx.fillStyle = 'rgba(176,124,78,0.42)';
  ctx.beginPath(); ctx.ellipse(cx, home - 6, 92, 30, 0, 0, Math.PI * 2); ctx.fill();
  // batter's boxes
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 0.9;
  ctx.strokeRect(cx - 62, home - 14, 30, 20);
  ctx.strokeRect(cx + 32, home - 14, 30, 20);
  // pitcher's mound with the rubber
  const mg = ctx.createRadialGradient(MOUND.x, MOUND.y, 2, MOUND.x, MOUND.y, 34);
  mg.addColorStop(0, 'rgba(196,140,90,0.75)');
  mg.addColorStop(1, 'rgba(176,124,78,0.0)');
  ctx.fillStyle = mg;
  ctx.beginPath(); ctx.ellipse(MOUND.x, MOUND.y + 1, 36, 11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillRect(MOUND.x - 4, MOUND.y - 0.6, 8, 1.4);
  ctx.restore();
}

export function drawBox(ctx, t, { glow = 0, team = null } = {}) {
  ctx.save();
  // home plate under the box
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  const cx = BOX.w / 2, py = BOX.h + 4, hw = BOX.w * 0.15;
  ctx.moveTo(cx - hw, py); ctx.lineTo(cx + hw, py); ctx.lineTo(cx + hw, py + 4); ctx.lineTo(cx, py + 8); ctx.lineTo(cx - hw, py + 4); ctx.closePath();
  ctx.fill();
  // box
  const r = 4;
  ctx.beginPath();
  ctx.roundRect(0, 0, BOX.w, BOX.h, r);
  const g = ctx.createLinearGradient(0, 0, 0, BOX.h);
  g.addColorStop(0, 'rgba(255,255,255,0.07)');
  g.addColorStop(1, 'rgba(255,255,255,0.02)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 0.8;
  const pulse = 0.55 + 0.25 * Math.sin(t / 500);
  ctx.strokeStyle = team ? hexA(COLORS[team], 0.5 + glow * 0.5) : `rgba(255,255,255,${pulse})`;
  if (glow) { ctx.shadowColor = team ? COLORS[team] : '#fff'; ctx.shadowBlur = 6 * glow; }
  ctx.stroke();
  ctx.shadowBlur = 0;
  // faint 3x3 grid
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 0.4;
  ctx.setLineDash([2, 2]);
  for (let i = 1; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo((BOX.w / 3) * i, 0); ctx.lineTo((BOX.w / 3) * i, BOX.h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, (BOX.h / 3) * i); ctx.lineTo(BOX.w, (BOX.h / 3) * i); ctx.stroke();
  }
  ctx.restore();
}

export function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// Outline of the bat (grown by `pad`), traced from the same shape used for scoring.
function batPath(ctx, bat, pad = 0, dx = 0) {
  const { left, right } = batExtent(pad);
  const step = 0.5;
  const top = [], bottom = [];
  for (let x = left; x <= right + 1e-6; x += step) {
    const h = batHalf(Math.min(x, right), pad);
    if (h < 0) continue;
    top.push([bat.x + dx + x, bat.y - h]);
    bottom.push([bat.x + dx + x, bat.y + h]);
  }
  ctx.beginPath();
  top.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  for (let i = bottom.length - 1; i >= 0; i--) ctx.lineTo(bottom[i][0], bottom[i][1]);
  ctx.closePath();
}

// The bat's shadow with its scoring zones.
// highlight: 'green' | 'yellow' | 'grey' | 'foul' | null
export function drawBat(ctx, bat, { alpha = 1, dx = 0, highlight = null, glow = 0, t = 0, ghost = false } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  // foul ring
  batPath(ctx, bat, BAT.foul, dx);
  ctx.fillStyle = highlight === 'foul' ? `rgba(255,90,90,${0.25 + 0.35 * glow})` : 'rgba(255,90,90,0.14)';
  ctx.fill();
  ctx.setLineDash([1.6, 1.4]);
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = 'rgba(255,120,120,0.7)';
  ctx.stroke();
  ctx.setLineDash([]);
  // grey body
  batPath(ctx, bat, 0, dx);
  const g = ctx.createLinearGradient(0, bat.y - BAT.barrelH, 0, bat.y + BAT.barrelH);
  g.addColorStop(0, ghost ? 'rgba(150,160,170,0.55)' : 'rgba(150,160,172,0.95)');
  g.addColorStop(0.3, ghost ? 'rgba(225,232,238,0.55)' : 'rgba(232,238,244,0.95)');
  g.addColorStop(1, ghost ? 'rgba(110,120,130,0.55)' : 'rgba(112,122,134,0.95)');
  ctx.fillStyle = g;
  if (highlight === 'grey') { ctx.shadowColor = '#fff'; ctx.shadowBlur = 8 * glow; }
  ctx.fill();
  ctx.shadowBlur = 0;
  // the handle (where the hands grip) counts as foul: tint it red
  ctx.save();
  batPath(ctx, bat, 0, dx);
  ctx.clip();
  ctx.fillStyle = highlight === 'foul' ? `rgba(255,90,90,${0.55 + 0.35 * glow})` : 'rgba(255,90,90,0.5)';
  ctx.fillRect(bat.x + dx + BAT.knobX - BAT.knobRX - 1, bat.y - BAT.barrelH - 1, BAT.taperX - BAT.knobX + BAT.knobRX + 1, BAT.barrelH * 2 + 2);
  ctx.restore();
  // handle grip lines
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 0.5;
  const grips = Math.floor((BAT.taperX - BAT.knobX - 6) / 3.2);
  for (let i = 0; i < grips; i++) {
    const x = bat.x + BAT.knobX + dx + 4 + i * 3.2;
    const hh = batHalf(x - bat.x - dx);
    ctx.beginPath(); ctx.moveTo(x, bat.y - hh + 0.6); ctx.lineTo(x + 1.2, bat.y + hh - 0.6); ctx.stroke();
  }
  // yellow sweet spot
  ctx.beginPath();
  ctx.ellipse(bat.x + BAT.yx + dx, bat.y, BAT.yrx, BAT.yry, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,208,40,0.95)';
  if (highlight === 'yellow') { ctx.shadowColor = '#ffd028'; ctx.shadowBlur = 10 * glow; }
  ctx.fill();
  ctx.shadowBlur = 0;
  // green circle
  ctx.beginPath();
  ctx.arc(bat.x + dx, bat.y, BAT.gr, 0, Math.PI * 2);
  const gp = 0.85 + 0.15 * Math.sin(t / 300);
  ctx.fillStyle = `rgba(40,214,120,${gp})`;
  if (highlight === 'green') { ctx.shadowColor = '#28d678'; ctx.shadowBlur = 14 * glow; }
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 0.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.stroke();
  ctx.restore();
}

// Where the ball will go, as the pitcher sees it.
export function drawBallShadow(ctx, p, { alpha = 1, t = 0, locked = false } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const rg = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, BALL_R);
  rg.addColorStop(0, 'rgba(0,0,0,0.55)');
  rg.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.beginPath();
  ctx.arc(p.x, p.y, BALL_R, 0, Math.PI * 2);
  ctx.fillStyle = rg;
  ctx.fill();
  ctx.lineWidth = 0.7;
  ctx.setLineDash(locked ? [] : [1.8, 1.4]);
  ctx.lineDashOffset = -t / 80;
  ctx.strokeStyle = locked ? '#ffffff' : 'rgba(255,255,255,0.9)';
  ctx.stroke();
  ctx.setLineDash([]);
  // crosshair
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 0.4;
  ctx.beginPath();
  ctx.moveTo(p.x - BALL_R - 3, p.y); ctx.lineTo(p.x - BALL_R + 1.5, p.y);
  ctx.moveTo(p.x + BALL_R - 1.5, p.y); ctx.lineTo(p.x + BALL_R + 3, p.y);
  ctx.moveTo(p.x, p.y - BALL_R - 3); ctx.lineTo(p.x, p.y - BALL_R + 1.5);
  ctx.moveTo(p.x, p.y + BALL_R - 1.5); ctx.lineTo(p.x, p.y + BALL_R + 3);
  ctx.stroke();
  ctx.restore();
}

// A real ball in flight.
export function drawBall(ctx, p, { scale = 1, rot = 0, alpha = 1 } = {}) {
  const r = BALL_R * scale;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(p.x, p.y);
  ctx.rotate(rot);
  const g = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(1, '#cfd6dd');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 3 * scale;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#e0313f';
  ctx.lineWidth = 0.45 * scale;
  ctx.beginPath(); ctx.arc(-r * 1.25, 0, r * 0.85, -0.75, 0.75); ctx.stroke();
  ctx.beginPath(); ctx.arc(r * 1.25, 0, r * 0.85, Math.PI - 0.75, Math.PI + 0.75); ctx.stroke();
  ctx.restore();
}

export function drawTrail(ctx, pts, color = 'rgba(255,255,255,') {
  for (let i = 1; i < pts.length; i++) {
    const a = i / pts.length;
    ctx.strokeStyle = color + (a * 0.45) + ')';
    ctx.lineWidth = BALL_R * 1.2 * a * (pts[i].s || 1);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(pts[i - 1].x, pts[i - 1].y); ctx.lineTo(pts[i].x, pts[i].y); ctx.stroke();
  }
}

export function drawFlash(ctx, p, k, color = '255,255,255') {
  // expanding ring at the impact point; k goes 0 -> 1
  ctx.save();
  ctx.beginPath();
  ctx.arc(p.x, p.y, BALL_R + k * 26, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(${color},${(1 - k) * 0.9})`;
  ctx.lineWidth = 2.5 * (1 - k) + 0.3;
  ctx.stroke();
  ctx.restore();
}

// Questions marks for people who are only watching.
export function drawWaiting(ctx, t) {
  ctx.save();
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const a = 0.25 + 0.2 * Math.sin(t / 400);
  ctx.fillStyle = `rgba(255,255,255,${a})`;
  ctx.fillText('?', BOX.w / 2, BOX.h / 2 - 6 + Math.sin(t / 600) * 3);
  ctx.restore();
}


// ---------- people and the real bat ----------
const SKIN = '#d7ad84', PANTS = '#e8ecef';

function limb(ctx, pts, width, color) {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.stroke();
}
function elbow(a, b, bend) {
  // a point between a and b, pushed sideways so the arm looks bent
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
  return [mx - (dy / len) * bend, my + (dx / len) * bend];
}

// Pitcher key poses (feet at the mound, y up is negative). t in ms of the throw.
const PITCH_KEYS = [
  { t: 0, hand: [3, -25], glove: [-3, -25], knee: [-4, -9], lean: 0 },
  { t: 250, hand: [3, -25], glove: [-3, -25], knee: [-4, -9], lean: 0 },
  { t: 480, hand: [13, -19], glove: [-9, -29], knee: [-7, -21], lean: -2 }, // leg kick, arm back
  { t: 620, hand: [10, -45], glove: [-9, -26], knee: [-5, -12], lean: 1 },  // arm over the top
  { t: 700, hand: [2, -35], glove: [-6, -22], knee: [-4, -8], lean: 4 },    // release
  { t: 950, hand: [-9, -13], glove: [-7, -20], knee: [-4, -8], lean: 6 },   // follow-through
  { t: 1700, hand: [3, -25], glove: [-3, -25], knee: [-4, -9], lean: 0 },
];
export const RELEASE_MS = 700;

function pitchPose(t) {
  const K = PITCH_KEYS;
  if (t == null || t <= 0) return K[0];
  for (let i = 1; i < K.length; i++) {
    if (t <= K[i].t) {
      const a = K[i - 1], b = K[i], k = (t - a.t) / (b.t - a.t);
      const e = k * k * (3 - 2 * k);
      const mix = (u, v) => [u[0] + (v[0] - u[0]) * e, u[1] + (v[1] - u[1]) * e];
      return { hand: mix(a.hand, b.hand), glove: mix(a.glove, b.glove), knee: mix(a.knee, b.knee), lean: a.lean + (b.lean - a.lean) * e };
    }
  }
  return K[K.length - 1];
}

// The pitcher on the mound. Returns where the throwing hand is, in world units.
export function drawPitcher(ctx, t, team, alpha = 1) {
  const P = pitchPose(t), X = MOUND.x, Y = MOUND.y, jersey = COLORS[team] || '#888';
  const at = ([x, y]) => [X + x, Y + y];
  const hips = [0, -16], sh = [P.lean * 0.4, -30 + P.lean];
  const rFoot = [6, 0], lFoot = [P.knee[0] - 1, Math.min(0, P.knee[1] + 10)];
  ctx.save();
  ctx.globalAlpha = alpha;
  // shadow on the mound
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(X, Y + 1, 10, 2.5, 0, 0, Math.PI * 2); ctx.fill();
  limb(ctx, [at(hips), at([3, -8]), at(rFoot)], 3.4, PANTS);
  limb(ctx, [at(hips), at(P.knee), at(lFoot)], 3.4, PANTS);
  limb(ctx, [at(hips), at(sh)], 7, jersey);
  const shR = [sh[0] + 4, sh[1] + 1], shL = [sh[0] - 4, sh[1] + 1];
  limb(ctx, [at(shL), at(elbow(shL, P.glove, -3)), at(P.glove)], 2.6, jersey);
  ctx.fillStyle = '#5b3a1e';
  ctx.beginPath(); ctx.arc(X + P.glove[0], Y + P.glove[1], 2.4, 0, Math.PI * 2); ctx.fill();
  limb(ctx, [at(shR), at(elbow(shR, P.hand, 3)), at(P.hand)], 2.6, jersey);
  ctx.fillStyle = SKIN;
  ctx.beginPath(); ctx.arc(X + P.hand[0], Y + P.hand[1], 1.4, 0, Math.PI * 2); ctx.fill();
  const head = [sh[0] + 0.5, sh[1] - 5.5];
  ctx.beginPath(); ctx.arc(X + head[0], Y + head[1], 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = jersey; // cap
  ctx.beginPath(); ctx.arc(X + head[0], Y + head[1] - 0.8, 4.1, Math.PI, 0); ctx.fill();
  ctx.fillRect(X + head[0] - 5.5, Y + head[1] - 1.2, 5, 1.3);
  ctx.restore();
  return at(P.hand);
}

// Where the batter holds the bat (on the grip, near the knob).
export function gripPoint(bat) { return { x: bat.x + BAT.knobX + 14, y: bat.y }; }

// The batter, standing at the plate with hands on the grip. swing goes 0 (ready) to 1 (impact).
export function drawBatter(ctx, bat, team, swing = 0, alpha = 1) {
  const P = gripPoint(bat), G = BOX.h + 8, jersey = COLORS[team] || '#888';
  const bx = P.x - 18 + swing * 6;
  const hips = [bx, G - 36], sh = [bx + 2 + swing * 5, G - 64];
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(bx, G + 1, 20, 4, 0, 0, Math.PI * 2); ctx.fill();
  limb(ctx, [hips, [bx - 8, G - 18], [bx - 12, G]], 6, PANTS);
  limb(ctx, [hips, [bx + 9 + swing * 4, G - 18], [bx + 12, G]], 6, PANTS);
  limb(ctx, [hips, sh], 14, jersey);
  const hands = [P.x, P.y];
  limb(ctx, [[sh[0] - 5, sh[1] + 2], elbow([sh[0] - 5, sh[1] + 2], hands, 6), hands], 4.5, jersey);
  limb(ctx, [[sh[0] + 5, sh[1] + 2], elbow([sh[0] + 5, sh[1] + 2], hands, -5), hands], 4.5, jersey);
  ctx.fillStyle = SKIN;
  ctx.beginPath(); ctx.arc(hands[0], hands[1], 2.6, 0, Math.PI * 2); ctx.fill();
  const head = [sh[0] + 1, sh[1] - 10];
  ctx.beginPath(); ctx.arc(head[0], head[1], 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = jersey; // helmet
  ctx.beginPath(); ctx.arc(head[0], head[1] - 1, 7.4, Math.PI * 0.95, Math.PI * 0.05 + Math.PI * 2); ctx.fill();
  ctx.restore();
}

// A wooden bat like the real thing, turned by `angle` around the batter's hands.
export function drawRealBat(ctx, bat, { angle = 0, alpha = 1 } = {}) {
  const P = gripPoint(bat);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(P.x, P.y); ctx.rotate(angle); ctx.translate(-P.x, -P.y);
  batPath(ctx, bat, 0, 0);
  const g = ctx.createLinearGradient(0, bat.y - BAT.barrelH, 0, bat.y + BAT.barrelH);
  g.addColorStop(0, '#8a4f25'); g.addColorStop(0.3, '#d9965a'); g.addColorStop(1, '#6e3b18');
  ctx.fillStyle = g;
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 4;
  ctx.fill();
  ctx.shadowBlur = 0;
  // black tape on the grip
  ctx.save();
  batPath(ctx, bat, 0, 0);
  ctx.clip();
  ctx.fillStyle = '#1b1b1f';
  ctx.fillRect(bat.x + BAT.knobX + 2, bat.y - BAT.barrelH, BAT.taperX - BAT.knobX - 2, BAT.barrelH * 2);
  ctx.restore();
  ctx.restore();
}

// A clear mark where the ball met the bat (or passed it).
export function drawImpact(ctx, p, t, color = '#ffffff') {
  ctx.save();
  const pulse = 1 + 0.08 * Math.sin(t / 160);
  ctx.strokeStyle = color; ctx.lineWidth = 0.9;
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(p.x, p.y, BALL_R * pulse, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 0.6;
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 2) * i;
    ctx.beginPath();
    ctx.moveTo(p.x + Math.cos(a) * (BALL_R + 1.5), p.y + Math.sin(a) * (BALL_R + 1.5));
    ctx.lineTo(p.x + Math.cos(a) * (BALL_R + 4.5), p.y + Math.sin(a) * (BALL_R + 4.5));
    ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(p.x, p.y, 0.9, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

export function drawLabel(ctx, text, x, y, alpha = 0.6) {
  ctx.save();
  ctx.font = '600 5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = `rgba(255,255,255,${alpha})`;
  ctx.fillText(text, x, y);
  ctx.restore();
}

// ---------- confetti on a separate full-screen canvas ----------
export class Confetti {
  constructor(canvas) { this.c = canvas; this.ctx = canvas.getContext('2d'); this.parts = []; this.running = false; }
  burst({ colors = ['#ff4d5e', '#3d8bff', '#ffd028', '#28d678', '#ffffff'], count = 140, x = 0.5, y = 0.35 } = {}) {
    const w = window.innerWidth, h = window.innerHeight;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, s = 4 + Math.random() * 9;
      this.parts.push({
        x: w * x, y: h * y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 6,
        r: 4 + Math.random() * 5, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
        col: colors[i % colors.length], life: 0, max: 90 + Math.random() * 70,
      });
    }
    if (!this.running) { this.running = true; requestAnimationFrame(() => this.step()); }
  }
  step() {
    const c = this.c, ctx = this.ctx, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.parts = this.parts.filter((p) => p.life < p.max && p.y < h + 40);
    for (const p of this.parts) {
      p.life++; p.vy += 0.28; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (p.max - p.life) / 30);
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.col;
      ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      ctx.restore();
    }
    if (this.parts.length) requestAnimationFrame(() => this.step());
    else { this.running = false; ctx.clearRect(0, 0, w, h); }
  }
}
