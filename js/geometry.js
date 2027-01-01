// Field geometry and pitch scoring. Pure functions, no DOM.
// World units: the strike box is 100 wide and 130 tall, origin top-left.

export const BOX = { w: 100, h: 130 };
export const BALL_R = 7;

// The bat is placed by the centre of its green circle (gx, gy).
// It always lies horizontally: handle to the left, barrel to the right.
export const BAT = {
  // capsule (rounded bar): a segment from gx+x0 to gx+x1 with radius r
  x0: -36,
  x1: 8,
  r: 8,
  // yellow oval (sweet spot), centred at gx+yx
  yx: -2,
  yrx: 15,
  yry: 6.5,
  // green circle, same size as the ball
  gr: BALL_R,
  // foul ring: a band this wide around the bat's outline
  foul: 5,
};

export const POINTS = { miss: 3, hit: 1, good: 3, homerun: 10 };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// The ball can't leave the box.
export function clampBall(p) {
  return { x: clamp(p.x, BALL_R, BOX.w - BALL_R), y: clamp(p.y, BALL_R, BOX.h - BALL_R) };
}

// The bat's green circle can't leave the box; the rest of the bat may stick out.
export function clampBat(p) {
  return { x: clamp(p.x, BAT.gr, BOX.w - BAT.gr), y: clamp(p.y, BAT.gr, BOX.h - BAT.gr) };
}

// Distance from point to the bat's core segment.
function segDist(px, py, bat) {
  const ax = bat.x + BAT.x0, bx = bat.x + BAT.x1;
  const cx = clamp(px, ax, bx);
  return Math.hypot(px - cx, py - bat.y);
}

export function inBat(px, py, bat) { return segDist(px, py, bat) <= BAT.r; }
export function inYellow(px, py, bat) {
  const dx = (px - (bat.x + BAT.yx)) / BAT.yrx, dy = (py - bat.y) / BAT.yry;
  return dx * dx + dy * dy <= 1 && inBat(px, py, bat);
}
export function inGreen(px, py, bat) { return Math.hypot(px - bat.x, py - bat.y) <= BAT.gr; }
export function inFoulRing(px, py, bat) {
  const d = segDist(px, py, bat);
  return d > BAT.r && d <= BAT.r + BAT.foul;
}

// Sample points spread evenly over the ball's area (built once).
const SAMPLES = (() => {
  const pts = [];
  const n = 24; // grid steps across the diameter
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = -1 + (2 * i + 1) / n, y = -1 + (2 * j + 1) / n;
    if (x * x + y * y <= 1) pts.push([x * BALL_R, y * BALL_R]);
  }
  return pts;
})();

// Work out what happened when the ball arrives at `ball` and the bat sits at `bat`.
// Rules (defaults, see README):
//  - homerun if most of the ball is inside the green circle
//  - good hit if most of the ball is inside the yellow oval (green counts as yellow)
//  - hit if most of the ball is on the bat (grey, yellow or green)
//  - otherwise foul if the ball touches the foul ring or the bat at all
//  - otherwise the bat missed: the pitcher scores
export function scorePitch(ball, bat) {
  let g = 0, y = 0, b = 0, f = 0;
  for (const [dx, dy] of SAMPLES) {
    const px = ball.x + dx, py = ball.y + dy;
    if (inBat(px, py, bat)) {
      b++;
      if (inYellow(px, py, bat)) { y++; if (inGreen(px, py, bat)) g++; }
    } else if (inFoulRing(px, py, bat)) f++;
  }
  const n = SAMPLES.length;
  const shares = { green: g / n, yellow: y / n, bat: b / n, foul: f / n };
  // exact touch test so a tiny graze still counts as a foul
  const touches = segDist(ball.x, ball.y, bat) < BAT.r + BAT.foul + BALL_R;
  let result;
  if (shares.green > 0.5) result = 'homerun';
  else if (shares.yellow > 0.5) result = 'good';
  else if (shares.bat > 0.5) result = 'hit';
  else if (touches) result = 'foul';
  else result = 'miss';
  return { result, shares };
}

export function randomBall(rng = Math.random) {
  return clampBall({ x: BALL_R + rng() * (BOX.w - 2 * BALL_R), y: BALL_R + rng() * (BOX.h - 2 * BALL_R) });
}
export function randomBat(rng = Math.random) {
  return clampBat({ x: BAT.gr + rng() * (BOX.w - 2 * BAT.gr), y: BAT.gr + rng() * (BOX.h - 2 * BAT.gr) });
}
