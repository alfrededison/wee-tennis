// Run with: node --test tests/web/splash-run-body.test.js
// Splash Run, what the player's body does (splash-run-body.js): whether jogging on the spot, standing
// still, a jump, a lean and a shake are told apart, with made-up players (hand.js) who hold the phone
// in front of the chest, like a remote, or in a swinging arm, and with the one real recording there is.
//   REPORT=1 node --test tests/web/splash-run-body.test.js    also prints everything that was measured
//   REPLAY=jog.json node --test tests/web/splash-run-body.test.js    what the body makes of a
//       recording of a real player (tests/tools/record-motion.js): when she ran, jumped and shot
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { rng } = require('./stub-canvas.js');
const { turned, ease, message, STEP } = require('./hand.js');

require(path.join(__dirname, '../../web/js/games/splash-run-body.js'));
const PS = globalThis.PS;
const { quat, v3 } = PS;
const Body = PS.SplashRun.Body;

const DEG = Math.PI / 180, G = 9.81, TAU = Math.PI * 2;
const SENSOR = { bias: [0.2, -0.1, 0.15], clip: 39 };

// ---- the feet -----------------------------------------------------------------------------------
//
// What the legs do to the trunk: its height over standing (metres) as time goes, put together from
// pieces that follow one another without a jerk. The ground can only push: a step is a push (the
// foot is down, the trunk is slowed, turned and sent up again) and then the trunk left to itself,
// in free fall if the feet have left the ground (a jog, a jump) or let down more gently if one of
// them still carries some of it (a march).
const LEGS = { hz: 3, damp: 0.55, secs: 0.6 };   // how the legs take up a footfall they do not push off from: a damped spring

function Feet(seed) {
  this.random = rng(seed);
  this.parts = [];                // { from, to, y(seconds into it) }
  this.at = 0;                    // seconds: where the next piece begins
  this.down = 0;                  // m/s downwards the trunk arrives with there (0: it stands)
  this.fall = 0;                  // m/s^2 downwards it was let down with just before
  this.jumped = false;            // it is coming down from a jump
  this.footfalls = [];            // when a foot came down
  this.airs = [];                 // { from, to, jump: bool }: when both feet were off the ground
  this.began = null;              // when the first step began
}
Feet.prototype._add = function (secs, y) {
  this.parts.push({ from: this.at, to: this.at + secs, y });
  this.at += secs;
};
// +-1 of jitter, evenly.
Feet.prototype._j = function (size) { return 1 + size * (this.random() * 2 - 1); };

// A foot comes down and the legs give: to a `rest`, or only to the `bottom` (the knees go on
// bending for a jump), or until the trunk is back `up` where it came down (the next step follows).
Feet.prototype._land = function (till) {
  const v = this.down, w = TAU * LEGS.hz, z = LEGS.damp, wd = w * Math.sqrt(1 - z * z);
  const y = (t) => -(v / wd) * Math.exp(-z * w * t) * Math.sin(wd * t);
  const speed = (t) => -v * Math.exp(-z * w * t) * (Math.cos(wd * t) - z * w / wd * Math.sin(wd * t));
  this.footfalls.push(this.at);
  this.jumped = false;
  if (till === 'rest') {
    this._add(LEGS.secs, (t) => y(t) * (1 - ease((t - LEGS.secs / 2) / (LEGS.secs / 2))));
    this.down = this.fall = 0;
    return 0;
  }
  const secs = till === 'bottom' ? Math.atan2(wd, z * w) / wd : Math.PI / wd;
  this._add(secs, y);
  this.down = till === 'bottom' ? 0 : -speed(secs);
  this.fall = till === 'bottom' ? 0 : 2 * z * w * speed(secs);
  return y(secs);
};

// Stands for `secs` seconds; if a foot is just coming down, it is the last: the legs take it up.
Feet.prototype.stand = function (secs) {
  if (this.down > 0) {
    this._land('rest');
    secs -= LEGS.secs;
  }
  if (secs > 0) this._add(secs, () => 0);
  return this;
};

// A push of `secs` seconds that turns the trunk round and sends it up at `up` m/s, to be let down
// at `fall` m/s^2 after it. The force is half a sine, skewed so that the trunk leaves where it came in.
Feet.prototype._push = function (secs, up, fall) {
  const vin = this.down, ain = this.fall;
  let T = secs, F, S, lowest, given;
  // The ground cannot pull, and legs that are pushing do not give way by much: a push too short
  // for what it has to do is given the time it takes.
  for (;; T += 0.01) {
    F = Math.PI / (2 * T) * (vin + up + (ain + fall) * T / 2);
    S = TAU / (T * T) * (vin * T + ain * T * T / 2 + (fall - ain) * T * T / 6 - F * T * T / Math.PI);
    lowest = given = 0;
    for (let u = 0; u <= 1; u += 0.02) {
      const legs = F * Math.sin(Math.PI * u) + S * Math.sin(TAU * u);
      given = Math.min(given, legs);
      lowest = Math.min(lowest, -ain - (fall - ain) * u + legs);
    }
    if (lowest >= -G - 0.2 && given >= -3) break;
  }
  if (vin > 0) this.footfalls.push(this.at);
  if (this.began === null) this.began = this.at;
  this._add(T, (t) => -vin * t - ain * t * t / 2 - (fall - ain) * t * t * t / (6 * T)
    + F * T / Math.PI * (t - T / Math.PI * Math.sin(Math.PI * t / T))
    + S * T / TAU * (t - T / TAU * Math.sin(TAU * t / T)));
  this.down = up;
  this.fall = fall;
};
// ... and the trunk left to itself until it is back down.
Feet.prototype._air = function (jump) {
  const v = this.down, a = this.fall, secs = 2 * v / a;
  if (a >= G) this.airs.push({ from: this.at, to: this.at + secs, jump: !!jump });
  this._add(secs, (t) => v * t - a * t * t / 2);
  this.jumped = !!jump;
};

// Jogs on the spot: { rate: steps a second, secs or steps: for how long,
//   flight: seconds both feet are off the ground in each step (never more than `most`), or
//   rise: metres the trunk rises and sinks (no flight: a march), air: the share of a step it is let down for,
//   jitter: how uneven the steps are (1: as a person's) }
Feet.prototype.jog = function (o) {
  const jit = o.jitter === undefined ? 1 : o.jitter, until = this.at + (o.secs || 1e9);
  if (this.jumped) this._land('up');
  for (let i = 0; i < (o.steps || 1e9) && this.at < until - 0.5 / o.rate; i++) {
    const T = this._j(0.08 * jit) / o.rate, size = this._j(0.15 * jit) * (this.began === null ? 0.8 : 1);
    let Tf, fall;
    if (o.flight) {
      Tf = Math.min(o.flight * size, o.most || 0.17, T - 0.1);
      fall = G;
    } else {
      Tf = (o.air || 0.5) * T;
      const Ts = T - Tf;
      fall = o.rise * size / (Tf * Tf / 8 + Tf * Ts / 4 + Ts * Ts / 8 - (Ts * Ts + Tf * Ts) * (0.25 - 0.5 / Math.PI));
    }
    this._push(T - Tf, fall * Tf / 2, fall);
    this._air(false);
  }
  return this;
};

// Jumps `high` metres: the knees bend (out of a jog: as the foot comes down), the legs push evenly
// and let go over the last EASE_OFF seconds (no leg lets go at once), and the trunk leaves the
// ground at the height it stands at.
const EASE_OFF = 0.04;
Feet.prototype.jump = function (high) {
  const v = Math.sqrt(2 * G * high), dip = 0.05 + high * 0.6, E = EASE_OFF;
  const from = this.down > 0 ? this._land('bottom') : 0;
  // The knees bend no faster than the trunk can fall.
  const bend = Math.max(this.footfalls.length ? 0.18 : 0.4, Math.sqrt(5.77 * (dip + from) / 7.5));
  // Pushing at A for P seconds and then letting go, the trunk has to get up by `dip` and be at v.
  // The speed gives A for a P; the P that gets it up exactly is found by halving.
  const A = (P) => (v + G * E / 2) / (P + E / 2);
  const rise = (P) => { const a = A(P), u = a * P; return a * P * P / 2 + u * E + a * E * E / 2 - (a + G) * E * E / 6; };
  let lo = 0.02, hi = 2;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (rise(mid) < dip) lo = mid; else hi = mid; }
  const P = (lo + hi) / 2, a = A(P);
  if (this.began === null) this.began = this.at;
  this._add(bend, (t) => from - (dip + from) * ease(t / bend));
  this._add(P, (t) => -dip + a * t * t / 2);
  this._add(E, (t) => -dip + a * P * P / 2 + a * P * t + a * t * t / 2 - (a + G) * t * t * t / (6 * E));
  this.down = v;
  this.fall = G;
  this._air(true);
  return this;
};

Feet.prototype.done = function () {
  if (this.down > 0) this.stand(LEGS.secs);
  const parts = this.parts, feet = this;
  let k = 0;
  return {
    secs: this.at, footfalls: this.footfalls, airs: this.airs, began: this.began,
    last: this.footfalls[this.footfalls.length - 1],
    up(t) {
      if (t < 0 || t >= feet.at) return 0;
      if (t < parts[k].from) k = 0;
      while (t >= parts[k].to) k++;
      return parts[k].y(t - parts[k].from);
    },
  };
};
const standing = (secs) => new Feet(1).stand(secs).done();

// ---- the arms -----------------------------------------------------------------------------------
//
// How the phone is held. The hand is not bolted to the trunk: the arm is a spring that the trunk
// shakes, so the phone bobs with every footfall and goes on bobbing for a moment after the last.
// (The real player's hand, after a footfall of a step to the side: six or seven times a second, and
// all but gone after two bobs. How stiff an arm is in a jog or a jump nobody has measured: the
// numbers below are guesses, and the report at the end says what softer arms would do.)
const GRIPS = {
  // In both hands in front of the chest, the screen to the player: short, stiff arms.
  chest: { tip: [0, 1, 0], face: [0, 0, 1], at: [0, 0.35, -0.3], hz: 7, damp: 0.6, arm: 0.35 },
  // In one hand like a TV remote pointing at the screen, the elbow bent: the forearm bobs.
  remote: { tip: [0, 0.1, -1], face: [0, 1, 0], at: [0.2, 0.2, -0.38], hz: 6, damp: 0.4, arm: 0.33 },
  // In one hand, the arm swinging by the side as a runner's does: one swing of the arm to two steps,
  // on an arc about the shoulder (`reach` metres, hanging `hang` degrees forward of straight down,
  // `sweep` degrees either way).
  swing: { tip: [0, 0.3, -1], face: [-1, 0, 0], at: [0.22, 0.45, 0], hz: 5, damp: 0.45, arm: 0.5, reach: 0.42, hang: 50, sweep: 18 },
  // The grips of the boss fight as they were first tried.
  across: { tip: [1, 0, 0], face: [0, 0.2, 1], at: [0, 0.35, -0.3], hz: 6, damp: 0.5, arm: 0.35 },
  gun: { tip: [0, 0.3, -1], face: [-1, 0, 0], at: [0.15, 0.3, -0.4], hz: 4.5, damp: 0.3, arm: 0.33 },
};
const MS = 0.001;                 // the arm is worked out a thousand times a second

// The player as a pose (hand.js). { grip, feet: what the legs do (Feet ... done()),
//   lean(t): degrees to the right, from the hips, shake(t): metres the hand is off its place along
//   `along`, nod: degrees the wrist nods with it, also(t): { p, q } whatever else the hand does,
//   aloft: the share of its swing the arm keeps in a jump, seed }
function player(o) {
  const { grip = 'chest', feet = standing(60), lean = () => 0, shake = () => 0, nod = 0, along = [0, 1, 0], also = null, aloft = 0.4, seed = 1 } = o;
  const how = { ...GRIPS[grip], ...o.hold }, base = turned(how.tip, how.face), random = rng(seed * 7 + 3);
  const n = Math.ceil(feet.secs / MS) + 20, bob = new Float64Array(n), swing = new Float64Array(n);
  // The bob: a mass on a damped spring whose other end the trunk moves.
  const w = TAU * how.hz, c = 2 * how.damp * w;
  let r = 0, v = 0;
  for (let i = 1; i < n; i++) {
    const t = i * MS, push = (feet.up(t + MS) - 2 * feet.up(t) + feet.up(t - MS)) / (MS * MS);
    v += (-c * v - w * w * r - push) * MS;
    r += v * MS;
    bob[i] = r;
  }
  // The swing: the arm goes with the feet while they go, less far in a jump, and is held when they stop.
  if (how.sweep) {
    const steps = feet.footfalls.slice(), phase0 = random() * TAU, size = how.sweep * (0.85 + 0.3 * random());
    if (feet.began !== null) steps.unshift(feet.began);
    let k = 0, far = 0, farV = 0, turn = phase0, rate = 0, rateV = 0;
    // Neither how far it swings nor how fast changes at once: each follows what is wanted as a
    // damped spring does, the sooner when the arm is being stopped.
    const follow = (x, v, want, secs) => v + ((want - x) / (secs * secs) - 2 * v / secs) * MS;
    for (let i = 0; i < n; i++) {
      const t = i * MS;
      while (k < steps.length - 1 && t >= steps[k + 1]) k++;
      const going = steps.length > 1 && t >= steps[0] && t < steps[steps.length - 1];
      const inAir = feet.airs.some((air) => air.jump && t >= air.from - 0.1 && t < air.to);
      rateV = follow(rate, rateV, going ? Math.PI / (steps[Math.min(k + 1, steps.length - 1)] - steps[k]) : 0, 0.04);
      farV = follow(far, farV, going ? (inAir ? aloft : 1) : 0, going ? 0.07 : 0.045);
      rate += rateV * MS;
      far += farV * MS;
      turn += rate * MS;
      swing[i] = how.hang + size * far * Math.sin(turn);
    }
  }
  const at = (list, t) => {
    const x = Math.min(Math.max(t / MS, 0), n - 1.001), i = Math.floor(x);
    return list[i] + (list[i + 1] - list[i]) * (x - i);
  };
  return (t) => {
    // Nobody stands quite still: a sway from the ankles, breath, a tremble of the hand.
    const l = lean(t) + 1.2 * Math.sin(1.7 * t), s = shake(t), b = at(bob, t);
    const tilt = quat.fromAxisAngle([0, 0, 1], -l * DEG);
    let hand = v3.add(how.at, v3.scale(along, s)), q = quat.mul(quat.fromAxisAngle([1, 0, 0], s * 20 * nod * DEG + b / how.arm), base);
    if (how.sweep) {
      const a = at(swing, t) * DEG;
      hand = v3.add(hand, [0, -how.reach * Math.cos(a), -how.reach * Math.sin(a)]);
      q = quat.mul(quat.fromAxisAngle([1, 0, 0], a - how.hang * DEG), q);
    }
    hand = v3.add(hand, [0, b + 0.003 * Math.sin(1.6 * t) + 0.00003 * (Math.sin(57 * t) + Math.sin(69 * t + 1)), 0]);
    if (also) {
      const more = also(t);
      if (more.p) hand = v3.add(hand, more.p);
      if (more.q) q = quat.mul(more.q, q);
    }
    // Leaning is done from the hips, 0.9 m up.
    return { q: quat.mul(tilt, q), p: v3.add(quat.rotate(tilt, hand), [0, 0.9 + feet.up(t), 0]) };
  };
}

// ---- standing about -------------------------------------------------------------------------------
// 0, then 1 from `at` on (reached in `out` seconds, held for `hold`), then 0 again (in `back`).
const there = (t, at, out, hold, back = out) => ease((t - at) / out) - ease((t - at - out - hold) / back);
// What a player who stands does besides standing, each as an also() of player(), from `at` on.
const FIDGETS = {
  // Nothing but the sway and the breath that player() has anyway.
  'standing': () => () => ({}),
  // From one leg to the other and back: the trunk goes 8 cm sideways and sinks a little.
  'shifting weight': (at) => (t) => { const u = there(t, at, 0.8, 1.2); return { p: [0.08 * u, -0.012 * u, 0] }; },
  // The phone raised and turned to be looked at, slowly, and taken back.
  'looking at the phone': (at) => (t) => {
    const u = there(t, at, 1.2, 1.5);
    return { p: [-0.03 * u, 0.12 * u, 0.08 * u], q: quat.mul(quat.fromAxisAngle([0, 1, 0], 25 * DEG * u), quat.fromAxisAngle([1, 0, 0], 50 * DEG * u)) };
  },
  // A button on its screen pressed with the thumb, three times: the phone gives by 2 mm and comes back.
  'pressing a button': (at, grip) => (t) => {
    const face = GRIPS[grip].face;
    let u = 0;
    for (const k of [0, 0.9, 1.5]) u += there(t, at + k, 0.05, 0, 0.09);
    return { p: v3.scale(face, -0.002 * u), q: quat.fromAxisAngle([1, 0, 0], 1.5 * DEG * u) };
  },
  // Turning round on the spot to say something to somebody, and back.
  'turning round': (at) => (t) => { const u = there(t, at, 1.5, 1, 1.5); return { p: [0.1 * u, 0, 0.06 * u], q: quat.fromAxisAngle([0, 1, 0], 40 * DEG * u) }; },
};
// A lean to the right and back, slowly: degrees against time.
const slowLean = (at) => (t) => 20 * there(t, at, 1.2, 1.5);

// Shaking `hz` times a second, `size` metres either way, from `from` to `to`.
const shaking = (hz, size, from, to) => (t) => (t < from || t > to ? 0 : size * Math.sin(TAU * hz * (t - from)) * Math.min(1, (t - from) * 8, (to - t) * 8));

// What a body makes of a pose, sample by sample. `o`: { sensor (hand.js), practice(t): default the
// first second, body, noise: the sensors' own, m/s^2 and rad/s (default 0.04 and 0.01), seed,
// lost(i): sample i does not arrive }
function watch(pose, secs, o = {}) {
  const { sensor = SENSOR, practice = (t) => t < 1, body = new PS.SplashRun.Body(), noise = [0.04, 0.01], seed = 1, lost = null } = o;
  const controller = new PS.Controller(), random = rng(seed * 13 + 1), shots = [], jumps = [], runs = [], leans = [], paces = [];
  const bell = () => (random() + random() + random() + random() - 2) * Math.sqrt(3);
  let fed = null;
  for (let i = 0; i < Math.round(secs / STEP); i++) {
    const t = i * STEP;
    if (lost && lost(i)) { runs.push(body.running); leans.push(body.lean); paces.push(body.pace); continue; }
    const m = message(pose, t, t * 1000, sensor);
    m.a = m.a.map((x) => x + noise[0] * bell());
    m.g = m.g.map((x) => x + noise[1] * bell());
    controller.onMotion(m, t * 1000);
    const got = body.feed(PS.motionOf(controller, t, controller.steady && fed !== null ? t - fed : 0), practice(t));
    fed = t;
    if (got.shot) shots.push(t);
    if (got.jump) jumps.push(t);
    runs.push(body.running);
    leans.push(body.lean);
    paces.push(body.pace);
  }
  const at = (list) => (t) => list[Math.min(list.length - 1, Math.round(t / STEP))];
  // The spans she ran: [from, to] seconds.
  const spans = [];
  runs.forEach((on, i) => {
    if (on && !runs[i - 1]) spans.push([i * STEP, secs]);
    if (!on && runs[i - 1]) spans[spans.length - 1][1] = i * STEP;
  });
  return { shots, jumps, runs, leans, paces, spans, running: at(runs), lean: at(leans), pace: at(paces), body };
}


// ---- measuring ----------------------------------------------------------------------------------

const HOLDS = ['chest', 'remote', 'swing'];       // the ways of holding the phone she is run with
const RATES = [2, 2.6, 3.4];                      // steps a second
const mean = (list) => list.reduce((a, b) => a + b, 0) / (list.length || 1);
const ms = (list) => `${Math.round(mean(list) * 1000)} ms on average, ${Math.round(Math.max(...list) * 1000)} ms at worst`;
const report = [];                                // what was measured, for REPORT=1
const note = (line) => report.push(line);

// The ways of jogging that have to make her run as the body is set, from a march to a hard jog.
const JOGS = {
  'a jog that just leaves the ground (0.03 s)': { flight: 0.03 },
  'a light jog (0.05 s in the air)': { flight: 0.05 },
  'a jog (0.10 s in the air)': { flight: 0.1 },
  'a hard jog (0.15 s in the air, 0.17 at most)': { flight: 0.15 },
};
// ... and those that are too soft for that: the softest the trunk can go and still be marching.
const SOFT = {
  'a march, the trunk rising and sinking 3 cm': { rise: 0.03 },
};

// A player stands, jogs for 8 seconds and stands again. What the body made of it:
//   start: seconds from the beginning of the first step until she ran (Infinity: she never did)
//   held: she then ran without a break until the last footfall
//   stop: seconds from the last footfall until she stood, again: times she ran once more after that
//   jumps: jumps seen, pace: half way through, jerk: the most the pace changed from one sample to the next
function jogged(grip, kind, rate, seed, hold) {
  const feet = new Feet(seed * 31 + rate * 10).stand(2 + 0.13 * seed).jog({ rate, secs: 8, ...kind }).stand(3).done();
  const w = watch(player({ grip, feet, seed, hold }), feet.secs, { seed });
  const during = w.spans.filter((s) => s[1] > feet.began && s[0] < feet.last + 0.01);
  const after = w.spans.filter((s) => s[0] >= feet.last + 0.01);
  return {
    start: during.length ? during[0][0] - feet.began : Infinity, held: during.length === 1,
    stop: during.length ? during[during.length - 1][1] - feet.last : 0, again: after.length,
    jumps: w.jumps.length, pace: w.pace(feet.began + 4),
    jerk: Math.max(...w.paces.map((p, i) => Math.abs(p - (w.paces[i - 1] || 0)))),
  };
}
// Every way of jogging in `kinds`, held every way, at every rate, three times over.
function jogs(kinds, hold) {
  const all = [];
  for (const grip of HOLDS) for (const kind in kinds) for (const rate of RATES) for (let seed = 1; seed <= 3; seed++) {
    all.push({ grip, kind, rate, seed, name: `${grip}, ${kind}, ${rate} steps a second, player ${seed}`, ...jogged(grip, kinds[kind], rate, seed, hold) });
  }
  return all;
}
let jogging = null;
const theJogs = () => jogging || (jogging = jogs(JOGS));

// ---- the made-up player ---------------------------------------------------------------------------

test('the made-up legs jog and jump as bodies do: the ground only pushes, and the air is free fall', () => {
  const acc = (f, t) => (f.up(t + 0.001) - 2 * f.up(t) + f.up(t - 0.001)) / 1e-6;
  for (const [name, feet] of Object.entries({
    'a hard jog': new Feet(4).stand(1).jog({ rate: 2.6, secs: 4, flight: 0.15 }),
    'a march': new Feet(5).stand(1).jog({ rate: 2, secs: 4, rise: 0.03 }),
    'a jump out of a jog and on': new Feet(6).stand(1).jog({ rate: 3, secs: 2, flight: 0.08 }).jump(0.2).jog({ rate: 3, secs: 2, flight: 0.08 }),
    'a jump from standing': new Feet(7).stand(1).jump(0.08),
  })) {
    const f = feet.stand(2).done();
    let lowest = 0, top = 0, rough = 0;
    for (let t = 0.01; t < f.secs - 0.01; t += 0.002) {
      lowest = Math.min(lowest, acc(f, t));
      top = Math.max(top, f.up(t));
      rough = Math.max(rough, Math.abs(f.up(t + 0.002) - f.up(t)));
    }
    assert.ok(lowest > -G - 0.5, `${name}: pulled down at ${lowest} m/s^2`);
    assert.ok(rough < 0.007, `${name}: the trunk leapt ${rough} m in 2 ms`);
    for (const air of f.airs) {
      const mid = (air.from + air.to) / 2;
      assert.ok(Math.abs(acc(f, mid) + G) < 0.05, `${name}: ${acc(f, mid)} m/s^2 in the air`);
      assert.ok(air.jump || air.to - air.from <= 0.1701, `${name}: a step ${air.to - air.from} s in the air`);
    }
    if (name === 'a jump out of a jog and on') assert.ok(Math.abs(top - 0.2) < 0.003, `${name}: ${top} m high`);
    if (name === 'a jump from standing') assert.ok(Math.abs(top - 0.08) < 0.003, `${name}: ${top} m high`);
    if (name === 'a march') assert.equal(f.airs.length, 0);
    assert.equal(f.up(f.secs - 0.5), 0, `${name}: does not come to rest`);
  }
});

// ---- running and standing -------------------------------------------------------------------------

test('jogging on the spot makes her run within half a second, and she runs for as long as the feet go', () => {
  for (const grip of HOLDS) {
    const mine = theJogs().filter((j) => j.grip === grip);
    for (const j of mine) {
      assert.ok(j.start <= 0.5, `${j.name}: she ran after ${j.start} s`);
      assert.ok(j.held, `${j.name}: she stopped while the feet went`);
    }
    for (const kind in JOGS) {
      const these = mine.filter((j) => j.kind === kind);
      note(`${grip}: ${kind}: she runs after ${ms(these.map((j) => j.start))}; pace ${mean(these.map((j) => j.pace)).toFixed(1)}`);
    }
  }
});

test('she stops soon after the feet do, and stays', () => {
  for (const grip of HOLDS) {
    const mine = theJogs().filter((j) => j.grip === grip), stops = mine.map((j) => j.stop);
    for (const j of mine) {
      assert.ok(j.stop > 0 && j.stop <= 0.45, `${j.name}: she ran on for ${j.stop} s after the last footfall`);
      assert.equal(j.again, 0, `${j.name}: she ran again after the feet had stopped`);
    }
    assert.ok(mean(stops) <= 0.36, `${grip}: ${mean(stops)} s on average`);
    for (const rate of RATES) note(`${grip}: ${rate} steps a second: she stops ${ms(mine.filter((j) => j.rate === rate).map((j) => j.stop))} after the last footfall`);
    note(`${grip}: she stops ${ms(stops)} after the last footfall, all in all`);
  }
});

test('the pace is 1 at the edge of running, about 2 in an ordinary jog, and never leaps', () => {
  for (const j of theJogs()) {
    assert.ok(j.pace >= 1, `${j.name}: a pace of ${j.pace} while she ran`);
    assert.ok(j.jerk < 0.2, `${j.name}: the pace leapt by ${j.jerk}`);
    if (j.kind.includes('light jog') || j.kind.includes('0.10 s')) assert.ok(j.pace > 1.5 && j.pace < 3, `${j.name}: a pace of ${j.pace}`);
  }
  const still = watch(player({ feet: standing(8) }), 8);
  assert.ok(Math.max(...still.paces) < 0.5, `a pace of ${Math.max(...still.paces)} standing still`);
});

test('a march too soft to run on runs once the Jog slider is turned down, and she still stands when the player does', () => {
  // As the body is set, a march is not held: it pushes the phone no harder than the real player
  // does who only shifts his hold on it, and that has to count as standing.
  const stiff = jogs(SOFT).filter((j) => !(j.held && j.start <= 0.5));
  note(`the marches, as the body is set: not held in ${stiff.length} of ${Object.keys(SOFT).length * 27}`);
  const was = PS.TUNING.jog;
  PS.TUNING.jog = 0.5;
  try {
    const soft = jogs(SOFT);
    for (const j of soft) {
      assert.ok(j.start <= 0.5 && j.held, `${j.name}, Jog at 0.5: she ran after ${j.start} s, and ${j.held ? 'on' : 'not on'}`);
      assert.ok(j.stop > 0 && j.stop <= 0.5 && !j.again, `${j.name}, Jog at 0.5: she ran on for ${j.stop} s`);
    }
    note(`the marches with Jog at 0.5: she runs after ${ms(soft.map((j) => j.start))}, stops ${ms(soft.map((j) => j.stop))} after the last footfall`);
    let ran = 0;
    for (const grip of HOLDS) for (const what in FIDGETS) ran += fidgeting(grip, what, 1).ran;
    assert.ok(ran < 1, `standing about with Jog at 0.5: she ran for ${ran} s`);
  } finally {
    PS.TUNING.jog = was;
  }
});

// A player who stands for 17 seconds and does `what` three times meanwhile. { ran: seconds she ran, longest }
function fidgeting(grip, what, seed) {
  const starts = [2, 7, 12].map((at) => at + 0.37 * seed);
  const also = FIDGETS[what] && ((t) => {
    let p = [0, 0, 0], q = [0, 0, 0, 1];
    for (const at of starts) {
      const more = FIDGETS[what](at, grip)(t);
      if (more.p) p = v3.add(p, more.p);
      if (more.q) q = quat.mul(more.q, q);
    }
    return { p, q };
  });
  const lean = FIDGETS[what] ? undefined : (t) => slowLean(starts[0])(t) - slowLean(starts[1])(t) + slowLean(starts[2])(t);
  const w = watch(player({ grip, feet: standing(17), also, lean, seed }), 17, { seed });
  const each = w.spans.map((s) => s[1] - s[0]);
  return { ran: each.reduce((a, b) => a + b, 0), longest: Math.max(0, ...each), jumps: w.jumps.length };
}

test('standing still is not running: breathing, swaying, shifting weight, a look at the phone, a press, a slow lean', () => {
  for (const what of [...Object.keys(FIDGETS), 'a slow lean']) {
    let ran = 0;
    for (const grip of HOLDS) for (let seed = 1; seed <= 2; seed++) {
      const f = fidgeting(grip, what, seed);
      assert.equal(f.ran, 0, `${grip}, ${what}: she ran for ${f.ran} s`);
      assert.equal(f.jumps, 0, `${grip}, ${what}: a jump`);
      ran += f.ran;
    }
    note(`standing, ${what}: she runs ${(ran / (17 * 6) * 60).toFixed(1)} s in a minute`);
  }
});

// What the phone of a real player reported (recorded/bowling.json, see bowling.test.js): its `steps`
// are eight steps to the side and back with the phone held like a remote, and standing between them.
const recorded = require('./recorded/bowling.json');
function replay(rows, heading, practice) {
  const controller = new PS.Controller(), body = new Body(), spans = [], jumps = [], shots = [], paces = [];
  let fed = null;
  for (const m of rows) {
    controller.onMotion({ ...m, y: heading === undefined ? m.y : heading }, m.ts);
    const t = m.ts / 1000, got = body.feed(PS.motionOf(controller, t, controller.steady && fed !== null ? t - fed : 0), !!practice);
    fed = t;
    if (body.running && !(spans.length && spans[spans.length - 1].open)) spans.push({ from: t, to: t, open: true });
    if (spans.length && spans[spans.length - 1].open) {
      if (body.running) spans[spans.length - 1].to = t + STEP; else spans[spans.length - 1].open = false;
    }
    if (got.jump) jumps.push(t);
    if (got.shot) shots.push(t);
    paces.push(body.pace);
  }
  return { spans, jumps, shots, paces, secs: (rows[rows.length - 1].ts - rows[0].ts) / 1000 };
}
const rowsOf = (part) => recorded[part].map(([ts, ...v]) => ({ ts, q: v.slice(0, 4).map((x) => x / 1e4), g: v.slice(4, 7).map((x) => x / 100), a: v.slice(7, 10).map((x) => x / 100) }));

test('a real player who steps to the side and back is not jogging for long, and standing between not at all', () => {
  const r = replay(rowsOf('steps'), recorded.y), each = r.spans.map((s) => s.to - s.from);
  // A step to the side is two footfalls a third of a second apart, each as hard as a marching
  // step: she runs for as long as they and their after-shake last, and no way was found to tell
  // them from the first two steps of a march. The hope was 0.3 s.
  assert.ok(Math.max(...each) < 1, `she ran for ${Math.max(...each)} s on one step to the side`);
  assert.ok(mean(each) < 0.7 && r.spans.length <= 12, `${r.spans.length} runs of ${mean(each)} s`);
  assert.equal(r.jumps.length + r.shots.length, 0, 'a jump or a shake nobody made');
  // Between the steps he stands: the first two seconds, and around 8.3, 11.5, 15, 18.5 and 21.5 s.
  for (const at of [2, 3, 8.3, 11.5, 15, 18.5, 21.5]) {
    assert.ok(!r.spans.some((s) => at >= s.from - 0.2 && at <= s.to + 0.2), `she ran while he stood, at ${at} s`);
    assert.ok(r.paces[Math.round((at - 1.5) * 100)] < 0.5, `a pace of ${r.paces[Math.round((at - 1.5) * 100)]} while he stood, at ${at} s`);
  }
  note(`the real player's ${r.spans.length} bursts of stepping to the side: she runs ${ms(each)} each, ${(each.reduce((a, b) => a + b, 0)).toFixed(1)} s of ${r.secs.toFixed(0)} s`);
});

// ---- a jump ---------------------------------------------------------------------------------------

const HEIGHTS = [0.08, 0.12, 0.2, 0.3];           // metres off the ground
const OUT_OF = { 'standing': null, 'a light jog': { flight: 0.05 }, 'a jog': { flight: 0.12 } };

// One jump, from standing or in the middle of a jog. { seen: once, in the air or as she landed,
//   and no other; after: seconds from leaving the ground; extra: jumps nobody made;
//   ran: she ran from half a second before leaving the ground until 0.3 s after landing }
function jumped(grip, high, kind, seed, hold) {
  const rate = RATES[seed % 3], feet = new Feet(seed * 3 + 1 + rate).stand(2 + 0.07 * seed);
  if (kind) feet.jog({ rate, secs: 2.5, ...kind });
  feet.jump(high);
  if (kind) feet.jog({ rate, secs: 2, ...kind });
  const f = feet.stand(1.5).done(), air = f.airs.find((a) => a.jump);
  const w = watch(player({ grip, feet: f, seed, hold }), f.secs, { seed });
  const hits = w.jumps.filter((t) => t > air.from && t <= air.from + 0.3);
  let ran = true;
  for (let t = air.from - 0.5; kind && t < air.to + 0.3; t += STEP) ran = ran && w.running(t);
  return { seen: hits.length === 1 && w.jumps.length === 1, after: hits.length ? hits[0] - air.from : null, extra: w.jumps.length - hits.length, ran };
}
function jumps(grip, hold) {
  const all = [];
  for (const high of HEIGHTS) for (const from in OUT_OF) for (let seed = 1; seed <= 10; seed++) {
    all.push({ high, from, seed, ...jumped(grip, high, OUT_OF[from], seed, hold) });
  }
  return all;
}

test('a jump is one jump, seen in the air or as she lands, from standing and in the middle of a jog', () => {
  for (const grip of HOLDS) {
    const all = jumps(grip);
    for (const high of HEIGHTS) for (const from in OUT_OF) {
      const tries = all.filter((j) => j.high === high && j.from === from), seen = tries.filter((j) => j.seen).length;
      // The swinging arm swings on in the air: a hop of 8 cm is over before the phone has fallen
      // for long enough. And as it swings down after a landing, while the legs still give, the
      // phone falls once more: now and then for as long as a hop.
      const least = grip === 'swing' && high < 0.1 ? 4 : 9, extra = tries.filter((j) => j.extra).length;
      assert.ok(seen >= least, `${grip}, ${high} m out of ${from}: ${seen} of ${tries.length} seen`);
      assert.ok(extra <= (grip === 'swing' ? 1 : 0), `${grip}, ${high} m out of ${from}: a jump too many in ${extra} of ${tries.length}`);
      assert.ok(tries.every((j) => j.ran || !j.seen), `${grip}, ${high} m out of ${from}: she stopped running in the jump`);
    }
    const seen = all.filter((j) => j.seen);
    assert.ok(seen.every((j) => j.after > 0 && j.after <= 0.3));
    for (const high of HEIGHTS) {
      const tries = all.filter((j) => j.high === high), got = tries.filter((j) => j.seen);
      note(`${grip}: jumps of ${high * 100} cm: ${got.length} of ${tries.length} seen, ${ms(got.map((j) => j.after))} after leaving the ground; a second jump nobody made in ${tries.filter((j) => j.extra).length}`);
    }
  }
});

test('jogging, however hard, is not jumping', () => {
  for (const grip of HOLDS) {
    const hard = theJogs().filter((j) => j.grip === grip), n = hard.reduce((sum, j) => sum + j.jumps, 0);
    const hardest = hard.filter((j) => j.kind.startsWith('a hard jog')), worst = hardest.reduce((sum, j) => sum + j.jumps, 0);
    // The arm that swings falls with every swing, in the hardest jog now and then as a jump does. A
    // hop too many costs her nothing: the game takes none that would land her in a hazard.
    assert.ok(n <= (grip === 'swing' ? 30 : 0), `${grip}: ${n} jumps in ${hard.length * 8} s of jogging`);
    note(`${grip}: ${n} jumps nobody made in ${hard.length * 8 / 60} minutes of jogging, all of them (${worst}) in the ${hardest.length * 8 / 60} minutes of the hardest (${(worst / (hardest.length * 8) * 60).toFixed(1)} a minute)`);
  }
});

// ---- a lean and a shake (the boss fight) ----------------------------------------------------------

const FIGHT = ['chest', 'across', 'remote', 'gun', 'swing'];   // the ways of holding the phone at a boss (the arm hangs still)

test('a lean reads at once and upright is nothing, however the phone is held; it is neither a shake nor a jump', () => {
  for (const grip of FIGHT) {
    const lean = (t) => (t < 2 ? 0 : t < 5 ? 22 * ease((t - 2) / 0.4) : t < 8 ? 22 - 44 * ease((t - 5) / 0.6) : -22 + 22 * ease((t - 8) / 0.4));
    const w = watch(player({ grip, lean, feet: standing(10) }), 10);
    assert.equal(w.lean(1.9), 0, grip);
    assert.ok(w.lean(2.45) > 0.6 && w.lean(4.5) > 0.9, `${grip}: ${w.lean(2.45)}, ${w.lean(4.5)}`);
    assert.ok(w.lean(5.8) < -0.6 && w.lean(7.8) < -0.9, `${grip}: ${w.lean(5.8)}, ${w.lean(7.8)}`);
    assert.equal(w.lean(9), 0, grip);
    assert.equal(w.shots.length + w.jumps.length, 0, `${grip}: a lean is neither a shake nor a jump`);
  }
});

test('one shake is one squirt, slow or fast, up and down or to and fro, and leans hardly at all', () => {
  for (const grip of FIGHT.slice(0, 4)) {
    for (const [hz, size] of [[2.5, 0.05], [3, 0.05], [4, 0.04], [5, 0.035], [6, 0.03]]) {
      for (const along of [[0, 1, 0], [0, 0, 1], [0.3, 0.7, -0.6]]) {
        const w = watch(player({ grip, along, nod: 12, shake: shaking(hz, size, 2, 6), feet: standing(7) }), 7);
        const name = `${grip}, ${hz} a second along ${along}`;
        assert.ok(Math.abs(w.shots.length - 4 * hz) <= 2, `${name}: ${w.shots.length} squirts of ${4 * hz}`);
        assert.equal(w.jumps.length, 0, `${name}: a jump nobody made`);
        assert.ok(Math.max(...w.leans.map(Math.abs)) < 0.2, `${name}: leant ${Math.max(...w.leans.map(Math.abs))}`);
      }
    }
  }
});

test('leaning and shaking at once are both seen', () => {
  const both = watch(player({ lean: (t) => 20 * ease((t - 2) / 0.4), shake: shaking(4, 0.04, 2, 6), nod: 12, feet: standing(7) }), 7);
  assert.ok(Math.abs(both.shots.length - 16) <= 2, String(both.shots.length));
  assert.ok(both.lean(4) > 0.7);
});

test('after a jog, half a second of standing while the boss arrives and a lean is read at once', () => {
  for (const grip of HOLDS) for (const kind of [{ flight: 0.1 }, { rise: 0.03 }]) for (let seed = 1; seed <= 3; seed++) {
    const feet = new Feet(seed).stand(1.5).jog({ rate: 2.6, secs: 5, ...kind }).stand(4).done(), stop = feet.last;
    const name = `${grip}, player ${seed}`, lean = (t) => 22 * ease((t - stop - 1.2) / 0.4);
    // The boss arrives as she stops and takes 1.1 s over it: only that is practice.
    const w = watch(player({ grip, feet, lean, seed }), feet.secs, { practice: (t) => t < 1 || (t > stop && t < stop + 1.1), seed });
    const jogging = w.leans.slice(Math.round((feet.began + 1) / STEP), Math.round(stop / STEP));
    assert.ok(Math.max(...jogging.map(Math.abs)) < 0.2, `${name}: leant ${Math.max(...jogging.map(Math.abs))} while jogging`);
    assert.equal(w.lean(stop + 1.15), 0, `${name}: leant before leaning`);
    assert.ok(w.lean(stop + 1.65) > 0.6 && w.lean(stop + 2.5) > 0.9, `${name}: ${w.lean(stop + 1.65)}, ${w.lean(stop + 2.5)}`);
  }
});

// ---- whatever else comes ---------------------------------------------------------------------------

test('nonsense from the phone does nothing', () => {
  const body = new Body(), q = [0, 0, 0, 1];
  for (const s of [null, undefined, {}, { t: 1, dt: 0.01, q: [NaN, 0, 0, 1] }, { t: 1, dt: 0.01, q, omega: null, accel: null },
    { t: 1.01, dt: 0.01, q, omega: [0, 0, 0], accel: [NaN, 0, 0] }, { t: 1.02, dt: 0.01, q, omega: [NaN, 0, 0], accel: [0, -1, 0] },
    { t: 1.03, dt: NaN, q, accel: [90, 0, 0] }, { t: 1.04, dt: -1, q, accel: [90, 0, 0] }, { t: 1.05, dt: 5, q, accel: [90, 0, 0] },
    { t: 2, dt: 0, q, accel: [90, 0, 0] }, { t: Infinity, dt: 0.01, q, accel: [90, 0, 0] }, { dt: 0.01, q, accel: [90, 0, 0] }]) {
    assert.deepEqual(body.feed(s, false), { shot: false, jump: false });
  }
  assert.equal(body.lean, 0);
  assert.equal(body.running, false);
  assert.ok(Number.isFinite(body.pace) && body.pace < 0.5, String(body.pace));
  assert.equal(body.jumps + body.shakes, 0);
});

test('a gap in the stream stops her for a moment at the most, and reset() forgets the jog but not how the phone is held', () => {
  const feet = new Feet(3).stand(1.5).jog({ rate: 2.6, secs: 9, flight: 0.08 }).stand(2).done();
  const gaps = [[4, 4.3], [6.5, 7.4]];
  const w = watch(player({ grip: 'remote', feet }), feet.secs, { lost: (i) => gaps.some(([a, b]) => i * STEP >= a && i * STEP < b) });
  assert.equal(w.jumps.length, 0, 'a jump in a gap');
  for (const [, to] of gaps) assert.ok(w.running(to + 0.5) && w.running(to + 1), `she did not run on after the gap until ${to}`);
  assert.ok(w.paces.every(Number.isFinite));
  assert.ok(!w.running(feet.last + 0.6));

  const body = new Body(), lean = (t) => 22 * ease((t - 3) / 0.4);
  const again = new Feet(3).stand(1).jog({ rate: 2.6, secs: 9, flight: 0.08 }).done();
  let reset = false;
  const feed = body.feed.bind(body);
  body.feed = (s, practice) => {
    if (!reset && s.t >= 5) { body.reset(); reset = true; assert.equal(body.running, false); assert.equal(body.pace, 0); }
    return feed(s, practice);
  };
  const r = watch(player({ feet: again, lean }), 8, { body });
  assert.ok(r.running(4.9) && r.running(5.5), 'she runs again after a reset, if the feet go on');
  assert.ok(r.lean(4.9) > 0.9 && r.lean(5.4) > 0.9, `upright was forgotten in a reset: a lean of ${r.lean(5.4)}`);
});

// ---- softer arms, a recording, and the report -------------------------------------------------------

// How stiff the arm is, is a guess (see GRIPS). What the body makes of others: only for the report.
test('what softer and springier arms would do', { skip: !process.env.REPORT }, () => {
  const ARMS = {
    'remote, as it is (6 bobs a second, damped 0.4)': {}, 'a springy forearm (6.5 a second, damped 0.25)': { hz: 6.5, damp: 0.25 },
    'a soft forearm (4 a second, damped 0.4)': { hz: 4, damp: 0.4 }, 'a floppy forearm (4 a second, damped 0.25)': { hz: 4, damp: 0.25 },
  };
  for (const name in ARMS) {
    const hard = jogs({ jog: JOGS['a jog (0.10 s in the air)'], hard: JOGS['a hard jog (0.15 s in the air, 0.17 at most)'] }, ARMS[name]).filter((j) => j.grip === 'remote');
    const all = jumps('remote', ARMS[name]), seen = (high) => all.filter((j) => j.high === high && j.seen).length;
    note(`${name}: she runs after ${ms(hard.map((j) => j.start))}, stops ${ms(hard.map((j) => j.stop))} after the last footfall, not held in ${hard.filter((j) => !j.held).length} of ${hard.length}, `
      + `${hard.reduce((sum, j) => sum + j.jumps, 0)} jumps nobody made in ${hard.length * 8 / 60} minutes; jumps seen: ` + HEIGHTS.map((h) => `${h * 100} cm ${seen(h)} of 40`).join(', '));
  }
  const SWINGS = { 'swing, as it is': {}, 'the arm swinging about the elbow': { reach: 0.3, hang: 70, sweep: 22 }, 'a straight arm': { reach: 0.62, hang: 12, sweep: 22 }, 'a big swing': { sweep: 28 } };
  for (const name in SWINGS) {
    const hard = jogs(JOGS, SWINGS[name]).filter((j) => j.grip === 'swing'), all = jumps('swing', SWINGS[name]);
    note(`${name}: she runs after ${ms(hard.map((j) => j.start))}, stops ${ms(hard.map((j) => j.stop))} after the last footfall, not held in ${hard.filter((j) => !j.held).length} of ${hard.length}, `
      + `${hard.reduce((sum, j) => sum + j.jumps, 0)} jumps nobody made in ${hard.length * 8 / 60} minutes; jumps seen: ` + HEIGHTS.map((h) => `${h * 100} cm ${all.filter((j) => j.high === h && j.seen).length} of 40`).join(', '));
  }
});

// A recording made with tests/tools/record-motion.js (a list of the phone's messages), through the
// body: REPLAY=jog.json node --test tests/web/splash-run-body.test.js
test('what the body makes of a recording of a real player', { skip: !process.env.REPLAY }, () => {
  const rows = JSON.parse(fs.readFileSync(process.env.REPLAY, 'utf8')).filter((m) => m && m.t === 'm');
  const r = replay(rows), t0 = rows[0].ts / 1000, at = (t) => (t - t0).toFixed(2);
  console.log(`${rows.length} samples, ${r.secs.toFixed(1)} s. Seconds are from the first sample.`);
  console.log('she ran: ' + (r.spans.map((s) => `${at(s.from)} to ${at(s.to)}`).join(', ') || 'never'));
  console.log('jumps: ' + (r.jumps.map(at).join(', ') || 'none'));
  console.log(`shakes: ${r.shots.length}` + (r.shots.length ? `, from ${at(r.shots[0])} to ${at(r.shots[r.shots.length - 1])}` : ''));
  let line = 'pace, every half second:';
  for (let i = 0; i < r.paces.length; i += 50) line += ' ' + r.paces[i].toFixed(1);
  console.log(line);
});

test('the report', { skip: !process.env.REPORT }, () => {
  console.log(report.join('\n'));
});

// What the phone of a real player reported (recorded/splash-run.json).
function played(part, practice) {
  const real = require('./recorded/splash-run.json'), controller = new PS.Controller(), body = new PS.SplashRun.Body();
  let fed = null;
  return real[part].map(([ts, ...v]) => {
    controller.onMotion({ ts, q: v.slice(0, 4).map((x) => x / 1e4), g: v.slice(4, 7).map((x) => x / 100), a: v.slice(7).map((x) => x / 100), y: real.y }, ts);
    const t = ts / 1000, got = body.feed(PS.motionOf(controller, t, controller.steady && fed !== null ? t - fed : 0), practice(t));
    fed = t;
    return { t, lean: body.lean, jump: got.jump, running: body.running };
  });
}

test('a real player: leans to both sides after a jog into the boss, and a jump on the spot', () => {
  // The boss arrives while the player still jogs, the phone on end with its screen to the left.
  const o = played('leans', (t) => t < 3), at = (t) => o.find((x) => x.t >= t).lean;
  for (const t of [4, 6, 9, 12, 16.3]) assert.ok(at(t) > 0.8, `to the right at ${t} s: ${at(t)}`);
  for (const t of [7.5, 8, 14.5, 15]) assert.ok(at(t) < -0.8, `to the left at ${t} s: ${at(t)}`);
  assert.equal(played('jump', () => false).filter((x) => x.jump).length, 1);
});

test('a real player told when to: every jump is seen soon after take-off, out of a jog and from standing, and no other', () => {
  const o = played('told', () => false), seen = o.filter((x) => x.jump).map((x) => x.t), left = [3.7, 8.5, 13.65, 23.9, 27.8, 31.8];
  assert.equal(seen.length, left.length, seen.join(' '));
  seen.forEach((t, i) => assert.ok(t > left[i] && t < left[i] + 0.35, `jump ${i + 1} left the ground at ${left[i]} s and was seen at ${t}`));
  // He jogs until 17.8 s, stands but for the jumps, and she does as he does.
  assert.ok(o.filter((x) => x.t > 1 && x.t < 17.5).every((x) => x.running), 'she stopped while he jogged');
  for (const [from, to] of [[19.3, 23.3], [25.2, 27.3], [29.2, 31.3]]) assert.ok(!o.some((x) => x.t > from && x.t < to && x.running), `she ran while he stood, at ${from} to ${to} s`);
});

test('the sliders are those of the player whose phone it is', () => {
  // A trembling hand and a lean of 14 degrees, the same for both.
  const does = (over) => {
    const body = new PS.SplashRun.Body(), tuning = Object.assign(Object.create(PS.TUNING), over);
    let ran = 0;
    for (let i = 0; i < 400; i++) {
      const t = i / 100, a = 3 * Math.sin(2 * Math.PI * 3 * t), lean = i < 100 ? 0 : 14 * DEG;
      body.feed({ t, dt: 0.01, q: PS.quat.fromAxisAngle([0, 0, 1], -lean), omega: [1, 0, 0], accel: [0, a, 0], tuning }, false);
      if (body.running) ran++;
    }
    return { ran, shakes: body.shakes, lean: Math.abs(body.lean) };
  };
  const soft = does({ jog: 0.4, shake: 0.3, lean: 14 }), hard = does({ jog: 2, shake: 2, lean: 40 });
  assert.ok(soft.ran > 200 && soft.shakes > 3 && soft.lean > 0.95, JSON.stringify(soft));
  assert.ok(hard.ran === 0 && hard.shakes === 0 && hard.lean < 0.5, JSON.stringify(hard));
});
