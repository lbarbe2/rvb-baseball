// Field geometry and pitch scoring. Pure functions, no DOM.
// World units: the strike box is 60 wide and 78 tall, origin top-left.

export const BOX = { w: 60, h: 78 };
export const BALL_R = 7;

// The bat is placed by the centre of its green circle (gx, gy).
// It always lies horizontally: knob and taped grip to the left, barrel to the right.
// Shaped after a real bat: long and slim, with a long straight taper from the barrel down
// to a handle about 2/5 of the barrel's width, a small flared knob and a rounded end.
// The barrel is kept just wide enough for the ball-sized green circle to fit inside the yellow.
// All x values are offsets from the green circle's centre.
export const BAT = {
  knobX: -162, knobRX: 3, knobRY: 5.6,   // knob: a small flared disc at the end of the handle
  handleH0: 3.3, handleH1: 3.7,          // grip, slightly thicker towards the taper
  taperX: -110,                          // grip ends here (grip and knob count as foul)...
  barrelX: -20, barrelH: 9,              // ...long straight taper up to the full barrel here
  endX: 20, capA: 8,                     // barrel ends in a rounded cap this long
  // yellow oval (sweet spot) in the barrel, centred at gx+yx
  yx: -1,
  yrx: 20,
  yry: 8.2,
  // green circle, same size as the ball
  gr: BALL_R,
  // foul ring: a band this wide around the bat's outline
  foul: 4,
};

const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const ell = (d, a, b) => (Math.abs(d) <= a ? b * Math.sqrt(1 - (d / a) * (d / a)) : -1);

// Half the bat's thickness at offset dx from the green centre, grown by `pad`.
// Returns -1 where the bat isn't.
export function batHalf(dx, pad = 0) {
  const B = BAT;
  let h = -1;
  if (dx >= B.knobX && dx <= B.endX) {
    let core;
    if (dx <= B.taperX) core = B.handleH0 + (B.handleH1 - B.handleH0) * ((dx - B.knobX) / (B.taperX - B.knobX));
    else if (dx <= B.barrelX) {
      // mostly straight, with softened ends so the outline has no sharp corners
      const t = (dx - B.taperX) / (B.barrelX - B.taperX);
      core = B.handleH1 + (B.barrelH - B.handleH1) * (0.75 * t + 0.25 * smoother(t));
    }
    else core = B.barrelH;
    h = core + pad;
  }
  if (dx > B.endX) h = Math.max(h, ell(dx - B.endX, B.capA + pad, B.barrelH + pad));
  h = Math.max(h, ell(dx - B.knobX, B.knobRX + pad, B.knobRY + pad));
  return h;
}
export function batExtent(pad = 0) {
  return { left: BAT.knobX - BAT.knobRX - pad, right: BAT.endX + BAT.capA + pad };
}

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

function inShape(px, py, bat, pad) {
  const h = batHalf(px - bat.x, pad);
  return h >= 0 && Math.abs(py - bat.y) <= h;
}
export function inBat(px, py, bat) { return inShape(px, py, bat, 0); }
// The handle, where the hands grip, and the knob below it count as foul, not as a hit.
export function inHandle(px, py, bat) { return px - bat.x < BAT.taperX && inBat(px, py, bat); }
export function inYellow(px, py, bat) {
  const dx = (px - (bat.x + BAT.yx)) / BAT.yrx, dy = (py - bat.y) / BAT.yry;
  return dx * dx + dy * dy <= 1 && inBat(px, py, bat);
}
export function inGreen(px, py, bat) { return Math.hypot(px - bat.x, py - bat.y) <= BAT.gr; }
export function inFoulRing(px, py, bat) { return !inBat(px, py, bat) && inShape(px, py, bat, BAT.foul); }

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
//  - hit if most of the ball is on the bat's hitting part (grey, yellow or green)
//  - otherwise foul if the ball touches the foul ring, the handle or the bat at all
//  - otherwise the bat missed: the pitcher scores
export function scorePitch(ball, bat) {
  let g = 0, y = 0, b = 0, f = 0;
  for (const [dx, dy] of SAMPLES) {
    const px = ball.x + dx, py = ball.y + dy;
    if (inHandle(px, py, bat)) f++;
    else if (inBat(px, py, bat)) {
      b++;
      if (inYellow(px, py, bat)) { y++; if (inGreen(px, py, bat)) g++; }
    } else if (inFoulRing(px, py, bat)) f++;
  }
  const n = SAMPLES.length;
  const shares = { green: g / n, yellow: y / n, bat: b / n, foul: f / n };
  // exact touch test so a tiny graze still counts as a foul
  const touches = inShape(ball.x, ball.y, bat, BAT.foul + BALL_R);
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
