// A made-up hand for the games that are played by moving the phone about (their rounds have a
// motion()): turns where the phone is and how it is turned, as time goes, into the messages its
// sensors would send, and plays a round with them through the real PS.Controller.
//
// Everything here is in the game's frame: x to the player's right, y up, z from the screen towards
// the player, metres and seconds. A pose is a function of the seconds since it began:
//   pose(t) -> { q: how the phone is turned (see turned()), p: [x, y, z] where it is }
const path = require('node:path');
const { inputAt } = require('./stub-canvas.js');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'physics.js', 'calibrate.js', 'controller.js', 'games.js']) require(path.join(js, f));
const PS = globalThis.PS;
const { quat, v3 } = PS;

const FLAT = quat.fromAxisAngle([1, 0, 0], -Math.PI / 2);   // the game's frame, seen from Android's
const UNFIX = quat.conj(FLAT);
const STEP = 0.01;                // seconds between two samples: the phone sends 100 a second

const unit = (a) => v3.scale(a, 1 / (v3.len(a) || 1));

// How a phone is turned whose top edge points along `tip` and whose screen looks along `face`
// (made square to the tip if it is not).
function turned(tip, face) {
  const y = unit(tip);
  const z = unit(v3.sub(face, v3.scale(y, v3.dot(face, y))));
  const x = v3.cross(y, z);
  // The rotation whose columns are x, y, z, as a quaternion.
  const m = [[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]];
  const tr = m[0][0] + m[1][1] + m[2][2];
  let q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, s / 4];
  } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
    const s = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2;
    q = [s / 4, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s, (m[2][1] - m[1][2]) / s];
  } else if (m[1][1] > m[2][2]) {
    const s = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2;
    q = [(m[0][1] + m[1][0]) / s, s / 4, (m[1][2] + m[2][1]) / s, (m[0][2] - m[2][0]) / s];
  } else {
    const s = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2;
    q = [(m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, s / 4, (m[1][0] - m[0][1]) / s];
  }
  return quat.normalize(q);
}

// 0 -> 1 as u goes 0 -> 1, the way a hand goes from one place to another: slow, fast, slow.
function ease(u) {
  u = Math.min(1, Math.max(0, u));
  return u * u * u * (10 - 15 * u + 6 * u * u);
}

// How fast the phone is turning at time t of the pose, rad/s about the game's axes.
function turning(pose, t) {
  const h = STEP / 2;
  let d = quat.mul(pose(t + h).q, quat.conj(pose(t - h).q));
  if (d[3] < 0) d = d.map((c) => -c);
  const s = Math.hypot(d[0], d[1], d[2]);
  const rate = s > 1e-9 ? 2 * Math.atan2(s, d[3]) / (2 * h) / s : 0;
  return [d[0] * rate, d[1] * rate, d[2] * rate];
}

// The phone's message for time t of the pose, stamped `ts` (ms). `sensor` makes it less than
// perfect: { bias: [x, y, z] m/s^2 the accelerometer reports at rest (its own axes),
//            clip: the most it can report on an axis, m/s^2 }
function message(pose, t, ts, sensor) {
  const h = STEP / 2, at = pose(t), before = pose(t - h), after = pose(t + h);
  const accel = [0, 1, 2].map((k) => (after.p[k] - 2 * at.p[k] + before.p[k]) / (h * h));
  const back = quat.conj(at.q);
  let a = quat.rotate(back, accel);
  if (sensor && sensor.bias) a = v3.add(a, sensor.bias);
  if (sensor && sensor.clip) a = a.map((c) => Math.max(-sensor.clip, Math.min(sensor.clip, c)));
  return { t: 'm', ts, q: quat.mul(UNFIX, at.q), g: quat.rotate(back, turning(pose, t)), a, y: 0 };
}

// The hand: a controller that takes the phone's messages in, and the phone's clock.
function Hand(sensor) {
  this.controller = new PS.Controller();
  this.sensor = sensor || null;
  this.ts = 0;                    // ms, the phone's clock
  this.fedAt = null;
  this.frames = 0;                // seconds of play not yet given to update()
}

// Plays `secs` of the pose with the round: every sample to its motion(), as the host does, and
// 60 updates a second. `more`: { counting: the round is counting in (no update), input: what
// update() gets on top of a phone that is playing, each(m): called with every sample sent }.
Hand.prototype.play = function (round, pose, secs, more) {
  more = more || {};
  const input = Object.assign(inputAt(800, 450), { phone: true }, more.input);
  for (let i = 0; i < Math.round(secs / STEP); i++) {
    const m = message(pose, i * STEP, this.ts, this.sensor), t = this.ts / 1000;
    this.controller.onMotion(m, this.ts);
    const dt = this.controller.steady && this.fedAt !== null ? t - this.fedAt : 0;
    this.fedAt = t;
    const s = PS.motionOf(this.controller, t, dt);
    if (more.each) more.each(s, m);
    if (round && round.motion && !round.over) round.motion(s, !!more.counting);
    this.ts += STEP * 1000;
    this.frames += STEP;
    while (this.frames >= 1 / 60) {
      this.frames -= 1 / 60;
      if (round && !more.counting && !round.over) round.update(1 / 60, input);
    }
  }
};

module.exports = { Hand, turned, ease, message, STEP, FLAT };
