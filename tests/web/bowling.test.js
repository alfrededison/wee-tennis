// Run with: node --test tests/web/bowling.test.js
// Bowling. First how a swing is seen, with arms made by the made-up hand of hand.js: soft and
// strong, with a long backswing and hardly any, however the phone is gripped and whichever way it
// was recentred, and everything that must not roll a ball. Then the rules of ten-pin, the pins,
// what the levels do to a ball, the round without a phone, and whole rounds bowled by the arm.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { stubContext, rng, inputAt } = require('./stub-canvas.js');
const { Hand, turned, ease, message, STEP } = require('./hand.js');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['menu.js', 'games/bowling.js']) require(path.join(js, f));
const PS = globalThis.PS;
const { quat, v3 } = PS;
const def = PS.GAMES.bowling;
const B = PS.Bowling;

const DT = 1 / 60, DEG = Math.PI / 180;
const ALL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

// ---- the made-up arm -----------------------------------------------------------------------------

// How the phone lies in the hand of a hanging arm: [where its top edge points, where its screen looks].
const GRIPS = {
  'top edge down': [[0, -1, 0], [0, 0, -1]], 'top edge up': [[0, 1, 0], [0, 0, 1]], 'across the fingers': [[1, 0, 0], [0, 1, 0]],
  'screen to the leg': [[0, -1, 0], [-1, 0, 0]], 'screen outwards': [[0, -1, 0], [1, 0, 0]], 'like a remote': [[0, 0, -1], [0, 1, 0]],
  'anyhow': [[0.4, -0.8, -0.3], [0.7, 0.2, -0.6]],
};

// A value that goes from one [seconds, value] to the next the way a hand does.
const along = (keys) => (t) => {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t < keys[i][0]) return keys[i - 1][1] + (keys[i][1] - keys[i - 1][1]) * ease((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
  }
  return keys[keys.length - 1][1];
};
const none = () => 0;

// An arm as a pose for the hand. Functions of time, degrees: `swing` the arm about the shoulder
// (0 hanging, > 0 forward), `elbow` the forearm bent forward, `twist` the hand about the arm (> 0:
// against the clock, seen from above), `body` the whole player turned; `move` the shoulder, metres.
//   way      degrees to the right of the screen that the arm swings
//   out      the arm held out from the body, degrees to the player's right (< 0: to the left)
//   recenter degrees the player was off when tapping it: it turns everything the phone reports
function arm(o) {
  const { swing = none, elbow = none, twist = none, body = none, out = none, move = () => [0, 0, 0], way = 0, recenter = 0, long = 0.62, side = 1, grip = 'top edge down' } = o;
  const base = turned(...GRIPS[grip]), axis = [Math.cos(way * DEG), 0, Math.sin(way * DEG)];
  return (t) => {
    const upper = quat.fromAxisAngle(axis, swing(t) * DEG), fore = quat.fromAxisAngle(axis, (swing(t) + elbow(t)) * DEG);
    const a = quat.rotate(upper, [0, -1, 0]), b = quat.rotate(fore, [0, -1, 0]);
    const aside = quat.fromAxisAngle([0, 0, 1], out(t) * DEG);
    const q = quat.mul(aside, quat.mul(quat.fromAxisAngle(b, -twist(t) * DEG), quat.mul(fore, base)));
    const p = v3.add([0.2 * side, 0, 0], quat.rotate(aside, v3.add(v3.scale(a, long * 0.48), v3.scale(b, long * 0.52))));
    const all = quat.fromAxisAngle([0, 1, 0], (body(t) - recenter) * DEG);
    return { q: quat.mul(all, q), p: quat.rotate(all, v3.add(v3.add([0, 1.4, 0], move(t)), p)) };
  };
}

// One throw: the arm hangs, goes `back` degrees back in `tb` s, `fwd` degrees forward in `tf` s, stays
// there a moment and comes down past where it hung. The player leans and steps into it, and back:
// the pose begins and ends as an arm() at rest, so that one movement can follow another.
//   draw: degrees the elbow bends as the arm goes back, pause: seconds it is held there
//   { pose, secs, release: when the hand would let go (the bottom of the forward swing, or its
//     fastest if that is later), peak: the fastest it turns, rad/s }
function throwing(o = {}) {
  o = { wait: 0.6, back: 45, fwd: 65, tb: 0.7, tf: 0.55, hold: 0.3, bend: 0, turn: 0, step: 0.4, draw: 0, pause: 0, ...o };
  const a = o.wait + o.tb, b = a + o.pause, c = b + o.tf, d = c + o.hold, e = d + 0.8, end = e + 0.5;
  const swing = along([[o.wait, 0], [a, -o.back], [b, -o.back], [c, o.fwd], [d, o.fwd], [e, -8], [end, 0]]);
  const elbow = along([[o.wait, 0], [a, o.draw], [b + (o.draw ? 0 : 0.45 * o.tf), o.draw], [c + 0.1, o.bend], [d + 0.1, o.bend], [e + 0.1, 0]]);
  const twist = along([[b, 0], [c, o.turn], [d, o.turn], [e, 0]]);
  const step = along([[o.wait + 0.1, 0], [c, o.step], [d, o.step], [end, 0]]), sway = along([[0, 0], [0.3, 1], [end - 0.3, 1], [end, 0]]);
  const move = (t) => [0.02 * sway(t) * Math.sin(3 * t), 0.012 * sway(t) * Math.sin(8 * t), -step(t) + 0.02 * sway(t) * Math.cos(2.3 * t)];
  let peak = 0, fastest = b, bottom = null;
  for (let t = b; t < c; t += 0.002) {
    const rate = (swing(t + 0.001) + elbow(t + 0.001) - swing(t - 0.001) - elbow(t - 0.001)) / 0.002 * DEG;
    if (rate > peak) { peak = rate; fastest = t; }
    if (bottom === null && swing(t) >= 0) bottom = t;
  }
  return { pose: arm({ ...o, swing, elbow, twist, move }), secs: end + 0.4, release: Math.max(bottom, fastest), bottom, peak };
}

// One pose after another: [pose, seconds] each.
const after = (...list) => (t) => {
  for (const [pose, secs] of list.slice(0, -1)) { if (t < secs) return pose(t); t -= secs; }
  return list[list.length - 1][0](t);
};

// The phone raised to be looked at from `at` on, in `secs`, for `hold` seconds.
const look = (at, secs, hold) => {
  const keys = (v) => along([[at, 0], [at + secs, v], [at + secs + hold, v], [at + 2 * secs + hold, 0]]);
  return { swing: keys(20), elbow: keys(85), twist: keys(50) };
};

// What a fresh pair of eyes makes of a pose. `sensor` as in hand.js, and { lost(i): sample i does not arrive }.
function watch(pose, secs, sensor, eyes = new B.Swing()) {
  const controller = new PS.Controller(), throws = [], missed = [];
  let fed = null;
  for (let i = 0; i < Math.round(secs / STEP); i++) {
    if (sensor && sensor.lost && sensor.lost(i)) continue;
    controller.onMotion(message(pose, i * STEP, i * STEP * 1000, sensor), i * STEP * 1000);
    const t = i * STEP, thrown = eyes.feed(PS.motionOf(controller, t, controller.steady && fed !== null ? t - fed : 0));
    fed = t;
    if (thrown) throws.push({ ...thrown, at: t });
    if (eyes.missed) missed.push(eyes.missed);
  }
  return { throws, missed, eyes };
}

// One throw seen: exactly one ball, and it left in good time.
function seen(o, sensor, name) {
  const t = throwing(o), { throws } = watch(t.pose, t.secs, sensor);
  assert.equal(throws.length, 1, `${name}: ${throws.length} balls`);
  const late = throws[0].at - t.release;
  assert.ok(late > -0.08 && late <= 0.1, `${name}: the ball left ${Math.round(late * 1000)} ms after the hand`);
  return { ...throws[0], late, peak: t.peak, late0: throws[0].at - t.bottom };
}

// ---- seeing the swing ----------------------------------------------------------------------------

test('a forward swing turns the phone about +x, one to the right about +z too', () => {
  // The signs everything rests on, straight from the made-up hand.
  const hand = new Hand(), at = [];
  hand.play(null, arm({ swing: (t) => -40 + 200 * t, way: 20 }), 0.4, { each: (s) => at.push(s) });
  const s = at[20];
  assert.ok(near(s.omega[0], 200 * DEG * Math.cos(20 * DEG), 0.02) && near(s.omega[2], 200 * DEG * Math.sin(20 * DEG), 0.02), JSON.stringify(s.omega));
});

test('one swing is one ball, soft or strong, with a long backswing or hardly any', () => {
  const soft = seen({ back: 35, fwd: 50, tb: 1, tf: 0.95 }, null, 'a soft swing');
  const plain = seen({ back: 35, fwd: 55, tf: 0.75 }, null, 'a relaxed swing');
  const strong = seen({ back: 70, fwd: 100, tf: 0.5, long: 0.7 }, null, 'a strong swing');
  seen({ back: 90, fwd: 120, tf: 0.45, long: 0.7 }, null, 'as strong as they come');
  seen({ back: 30, fwd: 45, tb: 0.9, tf: 0.85, long: 0.5 }, null, 'a careful swing of a short arm');
  seen({ back: 90, fwd: 60, tf: 0.7 }, null, 'a long backswing');
  seen({ back: 20, fwd: 60, tf: 0.45 }, null, 'a short backswing');
  seen({ back: 12, fwd: 60, tb: 0.35, tf: 0.45 }, null, 'hardly any backswing');
  const gentle = [seen({ back: 25, fwd: 40, tf: 0.9 }, null, 'a careful one'), seen({ back: 20, fwd: 35, tf: 0.7 }, null, 'a small one'),
    seen({ back: 20, fwd: 30, tb: 0.8, tf: 0.8 }, null, 'a small careful one')];
  seen({ back: 14, fwd: 45, tb: 0.9, tf: 0.7 }, null, 'a backswing as slow as a rest');
  assert.ok(gentle.every((s) => s.power < 0.15), 'and a gentle ball for it');
  for (const s of [soft, plain, strong]) assert.ok(near(s.speed, s.peak, 0.04 * s.peak), `took ${s.peak.toFixed(1)} rad/s for ${s.speed.toFixed(1)}`);
  assert.ok(soft.power > 0.05 && soft.power < 0.2 && plain.power > soft.power + 0.05 && strong.power > plain.power + 0.3, [soft, plain, strong].map((s) => s.power).join());
});

test('an elbow that bends at the end does not hold the ball back', () => {
  for (const bend of [30, 60, 90]) {
    const s = seen({ bend, fwd: 45 }, null, `an elbow bent ${bend}`);
    assert.ok(s.late0 < 0.13, `it left ${s.late0} s after the arm passed the leg`);
  }
});

test('how the phone lies in the hand, and which hand it is, change nothing', () => {
  for (const grip in GRIPS) {
    for (const side of [1, -1]) {
      const s = seen({ grip, side }, null, `${grip}, side ${side}`);
      assert.ok(near(s.way, 0, 0.5 * DEG) && s.curve === 0, `${grip}: ${s.way / DEG}, ${s.curve}`);
    }
  }
});

test('the way the arm swings is the way the ball goes, across the body and after a careless Recenter', () => {
  for (const way of [-20, -10, 0, 10, 20]) {
    for (const recenter of [-25, 0, 25]) {
      const s = seen({ way, recenter }, null, `${way}, recentred ${recenter} off`);
      assert.ok(near(s.way / DEG, way + recenter, 0.6), `${way + recenter}: ${s.way / DEG}`);
      assert.ok(near(s.speed, s.peak, 0.05 * s.peak), 'and it is no slower for that');
    }
  }
});

test('the curve is the twist of the wrist: none by accident, and it sends the ball aside only a little', () => {
  for (const turn of [0, 15, -15, 35, -35]) assert.ok(seen({ turn }, null, 'twist ' + turn).curve === 0, 'twist ' + turn);
  const left = seen({ turn: 100 }, null, 'against the clock'), right = seen({ turn: -100 }, null, 'with the clock');
  assert.ok(left.curve < -0.3 && right.curve > 0.3, `${left.curve}, ${right.curve}`);
  assert.ok(seen({ turn: 150 }, null, 'a big twist').curve === -1);
  for (const s of [left, right]) assert.ok(Math.abs(s.way) < 9 * DEG, `the way: ${s.way / DEG}`);
});

test('a phone that is less than perfect sees the same swing', () => {
  const strong = { back: 70, fwd: 100, tf: 0.5 };
  seen({}, { bias: [0.4, -0.3, 0.3] }, 'an accelerometer that is off');
  for (const clip of [39, 19.6]) seen(strong, { clip }, `one that tops out at ${clip}`);
  seen({}, { lost: (i) => (i * 7919) % 10 < 3 }, 'three samples in ten lost');
  for (let at = 60; at < 200; at += 7) {
    const t = throwing(), got = watch(t.pose, t.secs, { lost: (i) => i >= at && i < at + 8 }).throws;
    assert.equal(got.length, 1, `80 ms lost at ${at * 10}: ${got.length} balls`);
  }
  // A phone with no accelerometer, or no word from it.
  const eyes = new B.Swing(), hand = new Hand(), t = throwing();
  let balls = 0;
  hand.play(null, t.pose, t.secs, { each: (s) => { if (eyes.feed({ ...s, accel: null })) balls++; } });
  assert.equal(balls, 1);
  // Nonsense is left alone.
  for (const bad of [null, {}, { t: NaN, dt: 0.01, omega: [0, 0, 0] }, { t: 1, dt: 0.01, omega: [NaN, 0, 0] }]) assert.equal(eyes.feed(bad), null);
});

test('an elbow that bends as the arm goes back does not hide the backswing', () => {
  // The two turn the phone opposite ways: it hardly turns, though the hand goes back.
  for (const [back, draw] of [[30, 30], [30, 50], [45, 50], [45, 70]]) {
    const s = seen({ back, draw, bend: 25, fwd: 55, tf: 0.6 }, null, `back ${back}, elbow ${draw}`);
    assert.ok(Math.abs(s.way) < 6 * DEG && s.power > 0.08, `${s.way / DEG}, ${s.power}`);
  }
  // Nor is a full swing with no backswing at all turned away.
  assert.equal(watch(arm({ swing: along([[1, 0], [1.5, 80]]) }), 3).throws.length, 1);
});

test('a hitch early on the way down is not the end of the swing', () => {
  const swing = along([[0.6, 0], [1.3, -60], [1.6, -44], [1.75, -41], [2.3, 70], [2.6, 70], [3.4, 0]]);
  const { throws } = watch(arm({ swing }), 4);
  assert.equal(throws.length, 1);
  assert.ok(near(throws[0].at, 2.06, 0.08), 'it left at ' + throws[0].at);
  // Nor is a shudder on the way, however hard the swing already goes.
  const base = along([[0.6, 0], [1.3, -70], [1.85, 90], [2.2, 90], [3, 0]]);
  const shudder = (t) => base(t) + (t > 1.44 && t < 1.56 ? 2 * Math.sin(2 * Math.PI * (t - 1.44) / 0.12) : 0);
  const hard = watch(arm({ swing: shudder }), 4).throws;
  assert.equal(hard.length, 1);
  assert.ok(hard[0].speed > 9 && near(hard[0].at, 1.57, 0.03), `${hard[0].speed}, ${hard[0].at}`);
});

test('the arm may be held back while the player aims, or start from a phone held in front', () => {
  for (const pause of [0.5, 1.4, 2, 3, 5]) {
    seen({ back: 50, pause }, null, `held back ${pause} s`);
    // All that while the ball on the screen stays back with it.
    const t = throwing({ back: 50, pause });
    assert.ok(near(watch(t.pose, 0.6 + 0.7 + pause - 0.05).eyes.angle / DEG, -50, 2));
  }
  const ready = { swing: along([[0.6, 30], [1.4, -45], [2, 65], [2.3, 65], [3.1, 0]]), elbow: along([[0.6, 60], [1.2, 0]]) };
  assert.equal(watch(arm(ready), 4).throws.length, 1);
});

test('how the arm hangs is learnt anew when the phone is lowered, or taken another way', () => {
  // Pointed at the screen for the Recenter, then lowered: a swing at once, or after a while.
  const point = arm({ swing: along([[1, 15], [1.7, 0]]), elbow: along([[1, 75], [1.7, 0]]) });
  for (const wait of [0.3, 1, 3, 8]) {
    const t = throwing({ wait });
    assert.equal(watch(after([point, 1.7], [t.pose, t.secs]), 1.7 + t.secs).throws.length, 1, `lowered, ${wait} s`);
  }
  // A second after it was lowered the arm is known to hang, and raising the phone is no swing.
  assert.ok(near(watch(point, 2.8).eyes.angle, 0, 0.05));
  assert.equal(watch(after([point, 2.8], [arm(look(0, 0.6, 1)), 9]), 5).throws.length, 0);
  // From then on, lowering the phone and raising it again is no swing, however soon.
  for (const rest of [0, 0.4, 1, 3]) {
    const pose = after([arm(look(1, 0.6, 1)), 3.2 + rest], [arm(look(0, 0.6, 1)), 9]);
    assert.equal(watch(pose, 6 + rest).throws.length, 0, `raised again after ${rest} s`);
    const t = throwing();
    assert.equal(watch(after([t.pose, t.secs + rest], [arm(look(0, 0.6, 1)), 9]), t.secs + rest + 3).throws.length, 1, `raised ${rest} s after a throw`);
  }
  // Held up in another grip for a while, that is how it hangs.
  assert.ok(near(watch(arm({ swing: along([[1, 0], [1.6, 40]]) }), 4.2).eyes.angle, 0, 0.05));
  // Another grip: the next throw but a few seconds later is seen, and so are those after it.
  const eyes = new B.Swing();
  for (const grip of ['top edge down', 'anyhow', 'like a remote']) {
    const t = throwing({ grip, wait: 2.6 });
    assert.equal(watch(t.pose, t.secs, null, eyes).throws.length, 1, grip);
    eyes._t = null;                                   // the clock begins again
  }
});

// Every movement here comes after the arm has rested, so that a ball could go.
const NOT_A_THROW = {
  'an arm at rest that trembles': [arm({ swing: (t) => 2 * Math.sin(9 * t), twist: (t) => 3 * Math.sin(7 * t) }), 8],
  'taking the arm back': [arm({ swing: along([[1, 0], [1.6, -70]]) }), 2.5],
  'taking it back, and slowly down again': [arm({ swing: along([[1, 0], [1.8, -50], [2.4, -50], [3.5, 0]]) }), 6],
  'an arm that comes down from the front': [arm({ swing: along([[1, 100], [1.7, -12], [2.2, 5], [2.7, 0]]) }), 5],
  'small swings of a waiting arm': [arm({ swing: (t) => 15 * Math.sin(5.5 * t) }), 10],
  'walking': [arm({ swing: (t) => 20 * Math.sin(2 * Math.PI * t), move: (t) => [0, 0.02 * Math.sin(12.6 * t), -1.2 * t] }), 12],
  'walking with a bent elbow': [arm({ swing: (t) => 15 * Math.sin(5.9 * t), elbow: (t) => 25 + 7 * Math.sin(5.9 * t - 0.4) }), 12],
  'an arm taken back and let down again': [arm({ swing: along([[1, 0], [1.7, -40], [2.4, -40], [3.1, 0]]) }), 5],
  'walking, the elbow bending along': [arm({ swing: (t) => 20 * Math.sin(5.9 * t), elbow: (t) => 12 + 6 * Math.sin(5.9 * t - 0.3), move: (t) => [0, 0.02 * Math.sin(11.8 * t), -1.2 * t] }), 12],
  'turning round': [arm({ body: along([[1, 0], [1.8, 90], [3, -90], [4, 0]]) }), 5],
  'twisting the phone about the arm': [arm({ twist: along([[1, 0], [1.4, 170], [2.4, 170], [2.8, 0]]) }), 5],
};
for (const secs of [0.5, 0.7, 1]) {
  NOT_A_THROW[`raising the phone to look at it in ${secs} s, and lowering it`] = [arm(look(1, secs, 2 - secs)), 7];
}
for (const [name, axis] of [['end over end', [1, 0, 0]], ['sideways', [0, 0, 1]]]) {
  const angle = along([[1, 0], [1.5, -170], [2, 0], [2.6, 160], [3.2, -20]]), flat = turned([0, 0, -1], [0, 1, 0]);
  NOT_A_THROW[`the phone turned over ${name} in the hand`] = [(t) => {
    const q = quat.fromAxisAngle(axis, angle(t) * DEG);
    return { q: quat.mul(q, flat), p: v3.add([0.2, 1, 0], quat.rotate(q, [0, 0, -0.07])) };
  }, 5];
}

test('nothing else rolls a ball', () => {
  for (const name in NOT_A_THROW) {
    for (const sensor of [null, { bias: [0.4, -0.3, 0.3] }]) {
      const { throws } = watch(NOT_A_THROW[name][0], NOT_A_THROW[name][1], sensor);
      assert.equal(throws.length, 0, name);
    }
  }
});

test('a swing that was no throw says why', () => {
  assert.deepEqual(watch(arm({ swing: along([[1, 0], [1.6, 40]]) }), 3).missed, ['back']);
  assert.deepEqual(watch(arm({ swing: along([[1, 0], [1.8, -20], [2.8, 20]]) }), 4).missed, ['soft']);
  // Not to someone who only looks at the phone.
  assert.deepEqual(watch(arm(look(1, 0.7, 2)), 5).missed, []);
  // The next swing straight out of the last, with no rest between: not a second ball.
  const twice = watch(arm({ swing: along([[1, 0], [1.6, -50], [2.1, 70], [2.8, -50], [3.3, 70], [4, 0]]) }), 6);
  assert.equal(twice.throws.length, 1);
  assert.deepEqual(twice.missed, ['rest']);
  // ... and with one, two.
  assert.equal(watch(arm({ swing: along([[1, 0], [1.6, -50], [2.1, 70], [2.8, 0], [3.3, 0], [3.9, -50], [4.4, 70], [5, 0]]) }), 6).throws.length, 2);
});

test('the Swing setting: lower takes a softer swing and makes a faster ball, higher asks for more', () => {
  const small = throwing({ back: 20, fwd: 20, tb: 0.8, tf: 0.8 }), plain = throwing({ back: 25, fwd: 40, tf: 0.9 });
  const balls = (t) => watch(t.pose, t.secs).throws;
  try {
    assert.equal(balls(small).length, 0);
    const before = balls(plain)[0].power;
    PS.TUNING.bowl = 0.6;
    assert.equal(balls(small).length, 1);
    assert.ok(balls(plain)[0].power > before);
    PS.TUNING.bowl = 2;
    assert.equal(balls(plain).length, 0);
  } finally {
    PS.TUNING.bowl = 1;
  }
});

test('the player\'s own straight on is learnt from a swing or two, and an aim is not taken for it', () => {
  const eyes = new B.Swing();
  eyes.learn(20 * DEG);
  assert.ok(near(eyes.middle, 20 * DEG, 0.01), 'one swing is enough to begin with: ' + eyes.middle / DEG);
  for (let i = 0; i < 4; i++) eyes.learn((20 + (i % 2 ? 4 : -4)) * DEG);
  assert.ok(near(eyes.middle, 20 * DEG, 2.5 * DEG), String(eyes.middle / DEG));
  // Aiming at a pin 9 degrees to the right moves nothing, nor does a swing halfway there.
  const was = eyes.middle;
  eyes.learn(was + 9 * DEG, 9 * DEG);
  eyes.learn(was + 4 * DEG, 9 * DEG);
  assert.equal(eyes.middle, was);
  // One odd swing moves it a little only; a heading that has drifted is followed.
  eyes.learn(was + 50 * DEG);
  assert.ok(eyes.middle - was < 3 * DEG);
  for (let i = 0; i < 15; i++) eyes.learn(30 * DEG);
  assert.ok(near(eyes.middle, 30 * DEG, 2 * DEG), String(eyes.middle / DEG));
});

test('after a Recenter the player\'s straight on is still straight on, in play and after a pause', () => {
  // The phone's own messages, through the real controller: swings 10 degrees to the right of the
  // screen, and a Recenter `by` radians away from the last after `rest` seconds of silence.
  const play = (by, rest, then) => {
    const controller = new PS.Controller(), eyes = new B.Swing(), offs = [];
    let ts = 0, fed = null, heading = 0;
    const bowl = (way, meant) => {
      const t = throwing({ way });
      for (let i = 0; i < Math.round(t.secs / STEP); i++, ts += STEP * 1000) {
        const m = message(t.pose, i * STEP, ts);
        // The phone is where it was in its own world; what is called straight at the screen has turned.
        controller.onMotion({ ...m, y: heading }, ts);
        const at = ts / 1000, thrown = eyes.feed(PS.motionOf(controller, at, controller.steady && fed !== null ? at - fed : 0));
        fed = at;
        if (thrown) { eyes.learn(thrown.way, (meant || 0) * DEG); offs.push((thrown.way - eyes.middle) / DEG); }
      }
    };
    for (let i = 0; i < 4; i++) bowl(10);
    ts += rest * 1000;
    if (rest) fed = null;         // the host feeds nothing in a pause and starts afresh after it
    heading += by * DEG;
    then(bowl);
    return { offs, middle: eyes.middle / DEG };
  };
  for (const rest of [0, 1, 10]) {
    for (const by of [-30, 0, 20]) {
      const name = `${by} degrees after ${rest} s`;
      const plain = play(by, rest, (bowl) => bowl(10));
      assert.equal(plain.offs.length, 5, name);
      assert.ok(Math.abs(plain.offs[4]) < 1.5, `${name}: a plain swing is ${plain.offs[4]} off`);
      assert.ok(near(plain.middle, 10 - by, 2), `${name}: ${plain.middle}`);
      // Pins on the right, and the very first swing goes for them.
      const aimed = play(by, rest, (bowl) => bowl(18, 8));
      assert.ok(near(aimed.offs[4], 8, 2), `${name}: an aimed swing is ${aimed.offs[4]} off`);
    }
  }
});

test('a Recenter that went wrong costs nothing once it is put right', () => {
  const still = arm({})(0);
  for (const wrong of [30, 90, -90, 170, -170, 200]) {
    const eyes = new B.Swing();
    let t = 0;
    const aimed = (heading) => eyes.feed({ t: t += 5, dt: 0, q: still.q, omega: [0, 0, 0], accel: [0, 0, 0], heading: heading * DEG });
    aimed(0);
    for (const way of [8, 12, 10, 9, 11, 10]) eyes.learn(way * DEG);
    const was = eyes.middle;
    aimed(wrong);
    aimed(0);
    assert.ok(near(eyes.middle, was, 1e-9), `${wrong}: ${was / DEG}, then ${eyes.middle / DEG}`);
    assert.ok(near(eyes.offOf(was) / DEG, 0, 1e-6));
    eyes.learn(was);
    assert.ok(near(eyes.middle, was, 0.01 * DEG), `${wrong}: and after a swing ${eyes.middle / DEG}`);
  }
});

test('a ball goes the way it was swung, from the first one on, and goes on doing so', () => {
  const bowl = (ways) => {
    const eyes = new B.Swing();
    return ways.map((way) => { const off = eyes.offOf(way * DEG) / DEG; eyes.learn(way * DEG); return off; });
  };
  // Nobody practised: the first one is believed in part, and never out to the gutter.
  assert.ok(near(bowl([6])[0], 3, 0.01) && near(bowl([-8])[0], -4, 0.01) && near(bowl([40])[0], 6, 0.01));
  // One practice swing, and the next one shows all that it is off that.
  assert.ok(near(bowl([10, 16])[1], 6, 0.01));
  // A player who means to bowl to the right, ball after ball, is not talked out of it.
  const offs = bowl([0, 0, 0, 0, 0, 6, 6, 6, 6]);
  assert.ok(offs.slice(5).every((off) => off > 3), offs.join(' '));
});

test('a player who comes back from a pause standing elsewhere is learnt anew', () => {
  const eyes = new B.Swing(), still = arm({})(0);
  const at = (t) => eyes.feed({ t, dt: 0, q: still.q, omega: [0, 0, 0], accel: [0, 0, 0], heading: 0 });
  at(0);
  for (let i = 0; i < 9; i++) eyes.learn(0);
  at(10);
  eyes.learn(12 * DEG);           // a little: half the way with one swing, and there with the next ones
  assert.ok(near(eyes.middle / DEG, 6, 0.1), String(eyes.middle / DEG));
  for (let i = 0; i < 3; i++) eyes.learn(12 * DEG);
  assert.ok(near(eyes.middle / DEG, 12, 0.1), String(eyes.middle / DEG));
  at(20);
  eyes.learn(50 * DEG);           // altogether: at once
  assert.ok(near(eyes.middle / DEG, 50, 0.1), String(eyes.middle / DEG));
  // A phone that is not aimed, or does not say, turns nothing.
  eyes.feed({ t: 20.01, dt: 0.01, q: still.q, omega: [0, 0, 0], accel: null, heading: null });
  eyes.feed({ t: 20.02, dt: 0.01, q: still.q, omega: [0, 0, 0], accel: null });
  assert.ok(near(eyes.middle / DEG, 50, 0.1));
});

test('a gap in the stream forgets the swing under way', () => {
  // Gone back; then silence, in which the arm comes down unseen; and the phone is raised at once.
  const t = throwing({ back: 50 }), cut = 0.6 + 0.7;
  const pose = after([t.pose, cut], [arm(look(0.8, 0.5, 1)), 9]);
  assert.equal(watch(pose, cut + 3, { lost: (i) => i * STEP > cut && i * STEP < cut + 0.8 }).throws.length, 0);
});

// ---- a real player ------------------------------------------------------------------------------

// What the phone of a real player reported (recorded/bowling.json): `steps` to the side with the
// phone held like a remote, `wrist` turned over and back in many ways, six `throws`,
// and twelve more in a round he played (`play`: the seconds around each).
const recorded = require('./recorded/bowling.json');
function replay(part, eyes = new B.Swing(), heading = (ts, y) => y) {
  const controller = new PS.Controller(), throws = [];
  let fed = null;
  for (const [ts, ...v] of recorded[part]) {
    controller.onMotion({ ts, q: v.slice(0, 4).map((x) => x / 1e4), g: v.slice(4, 7).map((x) => x / 100), a: v.slice(7, 10).map((x) => x / 100), y: heading(ts, part === 'play' ? recorded.playY : recorded.y) }, ts);
    const t = ts / 1000, thrown = eyes.feed(PS.motionOf(controller, t, controller.steady && fed !== null ? t - fed : 0));
    fed = t;
    if (thrown) throws.push({ ...thrown, at: t });
  }
  return throws;
}

test('a real player goes the way he means to within a few degrees, and bends no ball he did not mean to', () => {
  const played = replay('play'), ways = played.map((t) => t.way / DEG), m = mean(ways);
  assert.equal(played.length, 12, played.map((t) => t.at.toFixed(1)).join(' '));
  const sd = Math.sqrt(mean(ways.map((w) => (w - m) ** 2)));
  assert.ok(sd < 5.5, `${sd.toFixed(1)}: ${ways.map(Math.round).join(' ')}`);
  for (const t of [...played, ...replay('throws')]) assert.ok(t.curve === 0, `a curve at ${t.at}`);
  // Two rounds of such throws from either edge: hardly any goes into the gutter.
  const r = rng(5);
  let gutters = 0, balls = 0;
  for (const from of [-0.38, 0.38]) {
    const eyes = new B.Swing();
    for (let i = 0; i < 40; i++) {
      const way = ways[Math.floor(r() * ways.length)] * DEG, x = from + eyes.offOf(way) / DEG * B.PER_DEGREE;
      eyes.learn(way, -from / B.PER_DEGREE * DEG);
      balls++;
      if (Math.abs(x) > B.LANE) gutters++;
    }
  }
  assert.ok(gutters / balls < 0.12, `${gutters} of ${balls}`);
});

test('a Recenter by the gripping hand, the arm drawn back, does not turn forward and back about', () => {
  // It happened: seven good frames, then taking the arm back threw the ball and throwing it did not.
  const offs = (heading) => {
    const eyes = new B.Swing(), got = [], feed = eyes.feed;
    eyes.feed = function (s) {
      const t = feed.call(this, s);
      if (t) { got.push([Math.round(t.speed), this.offOf(t.way) / DEG]); this.learn(t.way); }
      return t;
    };
    replay('play', eyes, heading);
    return got;
  };
  const as = offs();
  assert.equal(as.length, 12);
  for (const by of [-118, 175, 90, -60]) {
    const got = offs((ts, y) => y + (ts >= 30600 ? by * DEG : 0));
    assert.equal(got.length, 12, `${by}: ${got.length} balls`);
    got.forEach(([speed, off], i) => assert.ok(Math.abs(speed - as[i][0]) <= 1 && near(off, as[i][1], 1.5), `${by}, ball ${i}: ${speed} ${off}, not ${as[i]}`));
  }
});

test('a real player who holds the arm back to aim, for as long as he likes, still throws', () => {
  // Every recorded throw again, held still where the phone was slowest while it pointed away.
  for (const [part, y] of [['play', recorded.playY], ['throws', recorded.y]]) {
    const rows = recorded[part], times = replay(part).map((t) => t.at * 1000);
    for (const at of times) {
      const seg = rows.filter((r) => r[0] > at - 2800 && r[0] < at + 500), controller = new PS.Controller();
      const say = ([, ...v], ts) => ({ ts, q: v.slice(0, 4).map((x) => x / 1e4), g: v.slice(4, 7).map((x) => x / 100), a: v.slice(7, 10).map((x) => x / 100), y });
      let slowest = null;
      seg.forEach((r, i) => {
        controller.onMotion(say(r, i * 10), i * 10);
        const w = Math.hypot(r[5], r[6], r[7]);
        if (r[0] > at - 1300 && r[0] < at - 120 && controller.tip[2] > 0.5 && (!slowest || w < slowest.w)) slowest = { i, w };
      });
      if (!slowest) continue;
      for (const hold of [40, 100, 400]) {
        const still = seg[slowest.i].map((v, k) => (k > 4 ? 0 : v)), all = [...seg.slice(0, slowest.i + 1), ...Array(hold).fill(still), ...seg.slice(slowest.i + 1)];
        const c = new PS.Controller(), eyes = new B.Swing(), got = [];
        all.forEach((r, i) => { c.onMotion(say(r, i * 10), i * 10); const t = eyes.feed(PS.motionOf(c, i / 100, c.steady && i ? 0.01 : 0)); if (t) got.push(t); });
        assert.equal(got.length, 1, `${part} at ${at / 1000}, held ${hold / 100} s: ${got.length} balls`);
        assert.ok(got[0].aimed !== null, 'and it was aimed');
      }
    }
  }
});

test('a real player: every throw is one ball, and neither a turned wrist nor a step to the side is any', () => {
  const throws = replay('throws');
  assert.equal(throws.length, 6, throws.map((t) => t.at.toFixed(1)).join(' '));
  for (const t of throws) assert.ok(t.power > 0.6 && t.curve === 0, `power ${t.power}, curve ${t.curve}`);
  // They were meant to go one way, and did as well as a player does.
  const ways = throws.map((t) => t.way / DEG);
  assert.ok(Math.max(...ways) - Math.min(...ways) < 15, ways.join(' '));
  // In a round every one of them rolls a ball that hits something.
  const round = start('normal', 5);
  let was = null;
  replay('throws', { feed(s) {
    round.motion(s, false);
    if (was !== null) round.update(Math.min(0.05, s.t - was), inputAt(800, 450, { phone: true }));
    was = s.t;
  } });
  const rolls = round.lane().rolls;
  assert.ok(rolls.length >= 5 && rolls.filter((n) => n > 0).length >= 4, rolls.join(' '));
  assert.deepEqual(replay('wrist').map((t) => t.at), []);
  assert.deepEqual(replay('steps').map((t) => t.at), []);
});

// ---- the rules -----------------------------------------------------------------------------------

const score = (rolls) => B.tally(rolls).score;
const totals = (rolls) => B.tally(rolls).frames.map((f) => f.total);

test('the scorecard is ten-pin\'s', () => {
  assert.equal(score(Array(12).fill(10)), 300);
  assert.deepEqual(totals(Array(12).fill(10)), [30, 60, 90, 120, 150, 180, 210, 240, 270, 300]);
  assert.equal(score(Array(21).fill(5)), 150);
  assert.equal(score(Array(20).fill(4)), 80);
  assert.equal(score(Array(20).fill(0)), 0);
  assert.equal(score([...Array(9).fill([9, 1]).flat(), 9, 1, 10]), 191);
  // The game every rule book adds up.
  const book = [10, 7, 3, 9, 0, 10, 0, 8, 8, 2, 0, 6, 10, 10, 10, 8, 1];
  assert.deepEqual(totals(book), [20, 39, 48, 66, 74, 84, 90, 120, 148, 167]);
  assert.equal(score(book), 167);
  assert.deepEqual(B.tally(book).frames.map((f) => f.marks.join('')), ['X', '7/', '9-', 'X', '-8', '8/', '-6', 'X', 'X', 'X81']);
});

test('a total is written once the balls it waits for have come', () => {
  assert.deepEqual(totals([10]).slice(0, 2), [null, null]);
  assert.equal(score([10]), 10, 'what is known counts at once');
  assert.deepEqual(totals([10, 3]).slice(0, 2), [null, null]);
  assert.deepEqual(totals([10, 3, 4]).slice(0, 3), [17, 24, null]);
  assert.deepEqual(totals([6, 4]).slice(0, 1), [null]);
  assert.deepEqual(totals([6, 4, 7]).slice(0, 2), [17, null]);
  assert.deepEqual(totals([3, 4]).slice(0, 2), [7, null]);
});

test('whose ball it is, which pins are up for it, and when the game is over', () => {
  const at = (rolls) => { const c = B.tally(rolls); return [c.frame + 1, c.ball + 1, c.fresh, c.over]; };
  const nine = Array(18).fill(0);
  assert.deepEqual(at([]), [1, 1, true, false]);
  assert.deepEqual(at([4]), [1, 2, false, false]);
  assert.deepEqual(at([4, 3]), [2, 1, true, false]);
  assert.deepEqual(at([10]), [2, 1, true, false]);
  assert.deepEqual(at([0, 10]), [2, 1, true, false]);
  assert.deepEqual(at(nine), [10, 1, true, false]);
  assert.deepEqual(at([...nine, 10]), [10, 2, true, false]);
  assert.deepEqual(at([...nine, 10, 4]), [10, 3, false, false]);
  assert.deepEqual(at([...nine, 10, 10]), [10, 3, true, false]);
  assert.deepEqual(at([...nine, 7]), [10, 2, false, false]);
  assert.deepEqual(at([...nine, 7, 3]), [10, 3, true, false]);
  assert.equal(at([...nine, 7, 2])[3], true);
  assert.equal(at([...nine, 0, 0])[3], true);
  assert.equal(at([...nine, 10, 0, 10])[3], true);
  const last = (rolls) => B.tally([...nine, ...rolls]).frames[9].marks.join('');
  assert.deepEqual([last([10, 10, 10]), last([10, 4, 6]), last([10, 0, 10]), last([7, 3, 10]), last([0, 10, 4])], ['XXX', 'X4/', 'X-/', '7/X', '-/4']);
});

// ---- the pins ------------------------------------------------------------------------------------

// What `n` balls do that come to the pins at x, on a slant of `vx` m/s.
function bowlAt(x, { power = 0.5, vx = 0, n = 300, pins = null, seed = 5 } = {}) {
  const random = rng(seed), out = { pins: [], strikes: 0 }, v = 9 + 5 * power;
  for (let i = 0; i < n; i++) {
    const deck = new B.Deck();
    if (pins) deck.set(pins);
    deck.roll(x - vx / v * 0.5, vx, v, power);
    for (let t = 0; t < 3 && !deck.still(); t += DT) deck.step(DT, random);
    assert.ok(deck.still(), 'the pins never came to rest');
    for (const p of deck.pins) assert.ok(Number.isFinite(p.x + p.z + p.vx + p.vz));
    const left = deck.standing().length;
    out.pins.push((pins || ALL).length - left);
    if (!left) out.strikes++;
  }
  out.mean = mean(out.pins);
  out.strikes /= n;
  return out;
}

test('the pocket is the place to hit: better than head on, and that better than thin', () => {
  const pocket = bowlAt(B.POCKET), head = bowlAt(0), thin = bowlAt(0.2), edge = bowlAt(0.4);
  assert.ok(pocket.strikes > head.strikes * 1.3 && pocket.strikes > 0.3 && pocket.strikes < 0.8, `${pocket.strikes}, ${head.strikes}`);
  assert.ok(pocket.mean > head.mean && head.mean > thin.mean + 1 && thin.mean > edge.mean + 1, [pocket, head, thin, edge].map((o) => o.mean).join());
  assert.ok(thin.strikes < 0.05);
  assert.ok(near(bowlAt(-B.POCKET).strikes, pocket.strikes, 0.12), 'either side alike');
  assert.ok(new Set(pocket.pins).size > 1, 'the same ball twice need not do the same');
});

test('a hard ball makes livelier pins, and a curve carries better', () => {
  const strikes = (o) => mean([-0.02, 0, 0.02, 0.04].map((d) => bowlAt(B.POCKET + d, o).strikes));
  assert.ok(strikes({ power: 1 }) > strikes({ power: 0 }) + 0.08, `${strikes({ power: 1 })}, ${strikes({ power: 0 })}`);
  assert.ok(strikes({ vx: -0.55 }) > strikes({}), 'a ball that comes in on a slant');
});

test('a ball that touches nothing knocks nothing down, and the best place for what is left is on it', () => {
  assert.equal(bowlAt(-0.4, { pins: [9], n: 5 }).mean, 0);
  for (const pins of [[9], [6], [4], [0], [1, 3, 6], [2, 5], [5, 9], [1, 4]]) {
    const best = B.Deck.best(pins);
    assert.ok(Math.abs(best) < B.LANE);
    assert.ok(bowlAt(best, { pins, n: 60 }).mean > pins.length * 0.75, `${pins}: ${best}`);
  }
  assert.ok(B.isSplit([6, 9]) && B.isSplit([3, 5]) && B.isSplit([6, 7, 9]));
  assert.ok(!B.isSplit([0, 6, 9]) && !B.isSplit([1, 3]) && !B.isSplit([9]) && !B.isSplit([]) && !B.isSplit([2, 5, 9]));
});

// ---- a round -------------------------------------------------------------------------------------

function start(level, seed, over) {
  const heard = { sounds: 0, buzzes: [] };
  const round = def.play(PS.arcadeEnv(level, {
    random: rng(seed), sound: { tone() { heard.sounds++; }, noise() { heard.sounds++; } }, buzz: (p) => heard.buzzes.push(p), ...over,
  }));
  round.heard = heard;
  return round;
}

// A player with a phone: hangs the arm, throws when the ball is there.
function Player(round, o = {}) {
  this.round = round;
  this.o = o;
  this.hand = new Hand();
  this.still = arm({ way: o.way || 0, recenter: o.recenter || 0 });
}
Player.prototype.wait = function (secs, counting) { this.hand.play(this.round, () => this.still(0), secs, { counting }); };
// Throws, `off` degrees to the right of the player's own way. Returns how long the ball took to leave.
Player.prototype.swing = function (off, o, counting) {
  const t = throwing({ wait: 0.3, ...this.o, ...o, way: (this.o.way || 0) + (off || 0) });
  this.hand.play(this.round, t.pose, t.secs, { counting });
};
Player.prototype.ready = function () {
  for (let i = 0; i < 200 && this.round.lane().phase !== 'ready' && !this.round.over; i++) this.wait(0.05);
};

test('a swing rolls the ball at once: heard, felt and seen; the next one has to wait for the pins', () => {
  const round = start('easy', 1), player = new Player(round), t = throwing({ wait: 0.3 });
  player.wait(0.5);
  let left = null, from = player.hand.ts;
  player.hand.play(round, t.pose, t.secs, {
    each() { if (left === null && round.lane().phase === 'roll') left = (player.hand.ts - from) / 1000; },
  });
  assert.ok(left !== null && left - t.release < 0.1, `the ball left ${left - t.release} s after the hand`);
  assert.ok(round.heard.sounds > 0 && round.heard.buzzes[0] > 0.4);
  // A swing before the ball is back is seen, and costs nothing.
  const early = start('easy', 1), eager = new Player(early);
  eager.wait(0.5);
  eager.hand.play(early, t.pose, t.release + 0.15);
  eager.wait(0.5);
  eager.hand.play(early, throwing({ wait: 0.05, tb: 0.35, tf: 0.4 }).pose, 1);
  assert.equal(early.lane().rolls.length + (early.lane().ball ? 1 : 0), 1);
  assert.equal(early.lane().hint, 'Wait for your ball');
  assert.ok(early.lane().last.idle);
  // The ball is back in three to four seconds and a bit, whatever it was.
  for (const o of [{ back: 35, fwd: 50, tf: 0.95 }, { back: 80, fwd: 90, tf: 0.5 }]) {
    const r = start('normal', 2), p = new Player(r);
    let gone = null, back = null;
    p.wait(0.5);
    const th = throwing({ wait: 0.3, ...o });
    const each = () => {
      const phase = r.lane().phase;
      if (gone === null && phase === 'roll') gone = p.hand.ts;
      if (gone !== null && back === null && phase === 'ready') back = p.hand.ts;
    };
    p.hand.play(r, th.pose, th.secs, { each });
    p.hand.play(r, () => p.still(0), 4, { each });
    assert.ok(back !== null && back - gone > 2500 && back - gone < 4500, `${back - gone} ms`);
  }
});

test('the count in shows practice swings, knocks nothing down, and learns the player\'s way', () => {
  const round = start('hard', 3), player = new Player(round, { way: -14, recenter: -9 });
  player.wait(0.6, true);
  player.swing(0, {}, true);
  let lane = round.lane();
  assert.ok(lane.last && round.heard.buzzes.length === 1, 'the swing was not shown and felt');
  assert.deepEqual([lane.rolls.length, lane.standing.length, round.score, lane.phase], [0, 10, 0, 'ready']);
  assert.ok(near(lane.middle / DEG, -23, 6), 'learnt ' + lane.middle / DEG);
  // The first ball that counts goes near the middle, though the arm swings 23 degrees to the left.
  player.wait(0.5);
  player.swing(0);
  player.ready();
  assert.equal(round.lane().rolls.length, 1);
  assert.ok(round.lane().rolls[0] >= 5, 'it knocked down ' + round.lane().rolls[0]);
});

// Everything written on a picture of the round.
function wordsOf(round, now = 1) {
  const words = [];
  round.draw(new Proxy(stubContext(), { get: (t, k) => (k === 'fillText' ? (text) => words.push(text) : t[k]) }), now);
  return words.join(' ');
}

test('until the first ball the screen shows how to swing, and says to hold on to the phone', () => {
  const round = start('easy', 3), player = new Player(round);
  const shown = () => ['Arm down', 'Back', 'Forward!'].filter((word) => [0.3, 1.2, 2].some((t) => wordsOf(round, t).includes(word))).length;
  player.wait(0.3, true);
  assert.match(wordsOf(round), /Swing – and keep hold of the phone!/);
  assert.equal(shown(), 3);
  // A practice ball rolls down the lane with no words in its way, but the picture stays.
  const t = throwing({ wait: 0.3 });
  player.hand.play(round, t.pose, t.release + 0.3, { counting: true });
  assert.ok(round.lane().trial);
  assert.doesNotMatch(wordsOf(round), /hold of the phone/);
  assert.equal(shown(), 3);
  player.wait(3);
  assert.match(wordsOf(round), /hold of the phone/);
  player.swing(0);
  assert.equal(shown(), 0);
  assert.doesNotMatch(wordsOf(round), /hold of the phone/);
  assert.match(def.controls, /Keep hold of the phone/);
  // With the mouse there is no phone to hold on to.
  assert.doesNotMatch(wordsOf(start('easy', 3)), /phone|Arm down/);
});

test('what the last ball did is off the lane soon after the next one is there', () => {
  const round = start('normal', 5), player = new Player(round);
  player.wait(0.5);
  player.swing(4);
  while (!round.lane().rolls.length) player.wait(0.02);
  assert.notEqual(round.lane().note, '');
  player.ready();
  player.wait(0.5);
  assert.equal(round.lane().note, '');
});

test('the gauge says full power for ten bars, and nothing of a curve too small to see', () => {
  const said = (o) => {
    const round = start('easy', 3), player = new Player(round);
    player.wait(0.5);
    player.swing(0, o);
    return [wordsOf(round), round.lane().last];
  };
  const [full, strong, small] = [said({ back: 130, fwd: 170, tf: 0.6 }), said({ back: 100, fwd: 140, tf: 0.6 }), said({ turn: 80 })];
  assert.ok(full[1].power >= 0.95 && /Full power!/.test(full[0]));
  assert.ok(strong[1].power > 0.75 && strong[1].power < 0.95 && /Very strong/.test(strong[0]), String(strong[1].power));
  assert.ok(small[1].curve < 0 && small[1].curve > -0.25 && /No curve/.test(small[0]), String(small[1].curve));
  assert.match(said({ turn: 110 })[0], /urves? to the left/);
});

test('only swings that count teach the player\'s way: not a gesture in between, nor an aim at a spare', () => {
  const round = start('hard', 3), player = new Player(round, { way: 12 });
  player.wait(0.5);
  player.swing(0);
  const was = round.lane().middle;
  assert.ok(near(was / DEG, 12, 1.5), String(was / DEG));
  assert.notEqual(round.lane().phase, 'ready');
  player.wait(0.2);
  player.hand.play(round, throwing({ wait: 0.05, tb: 0.3, tf: 0.35, way: -20 }).pose, 0.75);
  assert.equal(round.lane().hint, 'Wait for your ball');
  assert.equal(round.lane().middle, was);
  // A pin is left on one side, and the player swings at it.
  for (let seed = 1; seed < 40; seed++) {
    const r = start('hard', seed), p = new Player(r);
    p.wait(0.5);
    p.swing(0);
    p.ready();
    const lane = r.lane();
    if (lane.standing.length === 10 || Math.abs(lane.spot) < 0.2) continue;
    p.wait(0.5);
    p.swing(lane.spot / B.PER_DEGREE * 0.9);
    assert.ok(near(r.lane().middle, lane.middle, 1e-9), `${lane.middle / DEG} -> ${r.lane().middle / DEG}`);
    return;
  }
  assert.fail('no pin was ever left to one side');
});

test('an arm that is never still is asked to hang still', () => {
  const round = start('easy', 3), player = new Player(round);
  player.hand.play(round, arm({ swing: (t) => 14 * Math.sin(8 * t) }), 4);
  assert.equal(round.lane().hint, 'Let your arm hang still first');
});

// Holds a side button for `secs`, the arm hanging: -1 the left one, 1 the right one.
Player.prototype.push = function (way, secs, counting) {
  this.round.side(way);
  this.wait(secs, counting);
  this.round.side(0);
};

test('a side button moves the ball for as long as it is held, and it stays there', () => {
  const round = start('normal', 4), player = new Player(round);
  player.wait(0.6, true);
  player.push(1, 0.5, true);
  assert.ok(near(round.lane().from, 0.225, 0.01), String(round.lane().from));
  player.wait(0.5);
  player.push(-1, 0.1);
  assert.ok(near(round.lane().from, 0.18, 0.01), 'a tap is a small step');
  player.push(-1, 3);
  assert.equal(round.lane().from, -0.38, 'and it stops at the edge');
  player.wait(6);
  assert.equal(round.lane().from, -0.38);
  round.draw(stubContext(), 1);
  // Thrown from there, and the next one starts there too.
  player.swing(0);
  assert.ok(round.lane().rolls.length + (round.lane().ball ? 1 : 0) > 0);
  player.ready();
  assert.equal(round.lane().from, -0.38);
});

test('a button touched by the hand that swings, or while no ball waits, moves nothing', () => {
  const round = start('normal', 4), player = new Player(round), t = throwing({ wait: 0.3, tb: 0.5 });
  player.wait(1);
  player.hand.play(round, t.pose, t.secs, { each: (s) => { round.side(PS.v3.len(s.omega) > 3 ? 1 : 0); } });
  const from = round.lane().from;
  assert.ok(from < 0.03, String(from));
  const busy = start('normal', 4), other = new Player(busy);
  other.wait(1);
  other.swing(0);
  busy.side(1);
  while (busy.lane().phase !== 'ready') { assert.equal(busy.lane().from, 0); other.wait(0.02); }
});

// Takes the arm back and holds it there, straight behind to begin with, then turned to point `to` degrees
// to the right of the player's straight on; throws after a second of that. Returns what the line
// showed as the arm set off, where the ball came to the pins, and the round.
function aimed(level, from, to, swings = 0) {
  const round = start(level, 6), player = new Player(round, { way: 6 });
  player.wait(0.6, true);
  for (let i = 0; i < 2; i++) player.swing(i ? 1 : -1, { back: 60 }, true);
  if (from) { player.wait(0.5, true); player.push(Math.sign(from), 2.5, true); }
  player.ready();
  player.wait(0.6);
  const swing = along([[0.3, 0], [1, -60], [3.2, -60], [3.75, 70], [4.1, 70], [4.9, 0]]), way = along([[1.2, 6], [2, 6 + to], [3.2, 6 + to], [3.6, 6 + to + swings]]);
  let line = null, end = null;
  player.hand.play(round, (t) => arm({ swing: () => swing(t), way: way(t) })(0), 6.5, { each() {
    const lane = round.lane();
    if (lane.phase === 'ready') { if (player.hand.ts / 1000 % 0.1 < 0.011) line = lane.to; } else if (lane.ball && lane.ball.s > 17) end = lane.ball.x;
  } });
  return { line, end, round };
}

test('the arm drawn back turns the line, and the ball goes where the line was', () => {
  for (const level of PS.ARCADE_LEVELS) {
    for (const from of [0, 0.38, -0.38]) {
      const lines = [];
      for (const to of [-8, -4, 0, 4, 8]) {
        const { line, end } = aimed(level, from, to);
        // (A line that leaves the lane is a gutter ball, as it shows.)
        assert.ok(near(end, line, 0.05) || Math.abs(line) > 0.5 && end * line > 0, `${level}, from ${from}, ${to} degrees: the line at ${line}, the ball at ${end}`);
        lines.push(line);
      }
      for (let i = 1; i < 5; i++) assert.ok(lines[i] > lines[i - 1] + (level === 'hard' ? 0.05 : 0.02) || Math.abs(lines[i]) > 0.45, `${level}, from ${from}: ${lines}`);
    }
  }
  // What the hand does on the way forward no longer changes it.
  const { line, end } = aimed('hard', 0, 4, -8);
  assert.ok(near(end, line, 0.05), `${line}, ${end}`);
});

test('bowling from the side, straight or across, moves the straight on by little, and mends one that was wrong', () => {
  const r = rng(77), some = () => (r() + r() + r() - 1.5) * 8;
  for (const meant of [9.5, -9.5]) {
    for (const goes of [0, meant]) {
      const ends = [];
      for (let k = 0; k < 40; k++) {
        const eyes = new B.Swing();
        for (let i = 0; i < 4; i++) eyes.learn(some() / 4 * DEG);
        for (let i = 0; i < 20; i++) eyes.learn((goes + some()) * DEG, meant * DEG);
        ends.push(eyes.middle / DEG);
      }
      assert.ok(Math.abs(mean(ends)) < 3.5, `${goes} of ${meant}: ${mean(ends)}`);
      // Learnt 14 degrees wrong, to the outside: every ball would be a gutter ball for good.
      const eyes = new B.Swing(), wrong = Math.sign(meant) * 14;
      for (let i = 0; i < 6; i++) eyes.learn(wrong * DEG);
      for (let i = 0; i < 20; i++) eyes.learn((goes + some()) * DEG, meant * DEG);
      // A player who bowls across from there needs less of that: straight on is not outside.
      assert.ok(Math.sign(meant) * eyes.middle / DEG < (goes ? 10 : 7), `${goes} of ${meant}: still ${eyes.middle / DEG}`);
    }
  }
  // The very first swing, across: not taken for straight on.
  const eyes = new B.Swing();
  eyes.learn(9 * DEG, 9.5 * DEG);
  assert.ok(near(eyes.middle, 0, 1e-9) && near(eyes.offOf(9 * DEG) / DEG, 9, 1e-6));
});

test('from the side a plain swing goes straight on, and one across goes across, ball after ball', () => {
  const bowl = (off, balls) => {
    const round = start('hard', 6), player = new Player(round, { way: 6 }), went = [];
    player.wait(0.6, true);
    for (let i = 0; i < 2; i++) player.swing(i ? 1 : -1, {}, true);
    player.wait(0.4, true);
    player.push(-1, 2.5, true);
    const from = round.lane().from;
    assert.ok(from < -0.3, String(from));
    for (let i = 0; i < balls; i++) {
      player.ready();
      player.wait(0.6);
      const was = round.lane().ball;
      player.hand.play(round, throwing({ wait: 0.3, way: 6 + off }).pose, 3.6, { each() { const b = round.lane().ball; if (b && b !== was && b.s > 17) went[i] = b.x; } });
      assert.equal(round.lane().from, from, 'a swing moved the start');
    }
    return went;
  };
  for (const x of bowl(0, 3)) assert.ok(near(x, -0.35, 0.1), `straight on: ${x}`);
  // Nine degrees to the right from there is the head pin, and that is not learnt as straight on.
  const across = bowl(9, 6);
  for (const x of across) assert.ok(near(x, -0.02, 0.12), `across: ${across}`);
});

// Rolls first balls `off` degrees out, after a practice swing. Returns the pins of each.
function firstBalls(level, off, n) {
  const got = [];
  for (let i = 0; i < n; i++) {
    const round = start(level, 40 + i), player = new Player(round, { way: 8 });
    player.wait(0.5, true);
    player.swing(0, {}, true);
    player.wait(0.5);
    player.swing(typeof off === 'function' ? off(i) : off);
    player.ready();
    got.push(round.lane().rolls[0]);
  }
  return got;
}

test('a few degrees out is not the gutter, and Easy keeps every ball on the lane', () => {
  for (const level of PS.ARCADE_LEVELS) {
    for (const off of [-6, 6]) for (const pins of firstBalls(level, off, 4)) assert.ok(pins >= 2, `${level}, ${off} degrees: ${pins} pins`);
  }
  // Wild, on Easy: the bumpers bring it back.
  for (const pins of firstBalls('easy', (i) => (i % 2 ? 35 : -35), 8)) assert.ok(pins > 0, 'a gutter on Easy');
  // It bounces off them, and does not roll along them.
  const round = start('easy', 1), player = new Player(round);
  let most = 0, end = 0;
  player.wait(0.5, true);
  player.swing(0, {}, true);
  player.wait(0.5);
  player.hand.play(round, throwing({ wait: 0.3, way: 35 }).pose, 3.4, { each() { const b = round.lane().phase === 'roll' && round.lane().ball; if (b) { most = Math.max(most, b.x); end = b.x; } } });
  assert.ok(most > 0.35 && end < most - 0.02, `${most}, ${end}`);
  assert.ok(firstBalls('hard', 32, 4).some((pins) => pins === 0), 'and Hard has gutters');
});

// Plays on with a player who only ever swings straight, until some but few pins are left.
function withPinsLeft(level, seed) {
  const round = start(level, seed), player = new Player(round);
  for (let i = 0; i < 20; i++) {
    player.ready();
    const lane = round.lane();
    if (lane.standing.length < 10 && Math.abs(lane.spot) > 0.2) return lane;
    player.wait(0.5);
    player.swing(0);
  }
  return null;
}

test('the line shows where a plain swing goes: towards the pins that are left, on Easy most of all', () => {
  const share = PS.ARCADE_LEVELS.map((level) => {
    for (let seed = 1; seed < 30; seed++) {
      const lane = withPinsLeft(level, seed);
      if (lane) return lane.to / lane.spot;
    }
    return assert.fail('pins were never left to one side');
  });
  assert.ok(share[0] > 0.6 && share[1] < share[0] * 0.65 && share[1] > 0.25 && share[2] < 0.12, share.join());
});

test('the mouse aims and the button rolls, faster the longer it is held', () => {
  const roll = (px, frames, level = 'easy') => {
    const round = start(level, 9);
    round.update(DT, inputAt(px, 300));
    round.update(DT, inputAt(px, 300, { fire: true, pressed: true }));
    for (let i = 1; i < frames; i++) round.update(DT, inputAt(px, 300, { fire: true }));
    assert.equal(round.lane().phase, 'ready');
    round.update(DT, inputAt(px, 300));
    return round;
  };
  const quick = roll(800, 1).lane().ball, held = roll(800, 50).lane().ball;
  assert.ok(held.vs > quick.vs + 2, `${held.vs}, ${quick.vs}`);
  // It starts where the button was pressed, and goes to where the mouse has been taken by the end.
  const right = roll(900, 1, 'hard').lane(), left = roll(700, 1, 'hard').lane();
  assert.ok(right.from > 0.15 && near(right.from, -left.from, 1e-9) && near(right.ball.vx, 0, 0.1), JSON.stringify(right.from));
  const across = start('hard', 9);
  across.update(DT, inputAt(700, 300));
  across.update(DT, inputAt(700, 300, { fire: true, pressed: true }));
  for (let i = 0; i <= 20; i++) across.update(DT, inputAt(700 + 10 * i, 300, { fire: true }));
  across.update(DT, inputAt(900, 300));
  assert.ok(near(across.lane().from, left.from, 1e-9) && across.lane().ball.vx > 0.15, String(across.lane().ball.vx));
  // Straight on from the very edge too, beyond which no ball can start.
  const edge = roll(990, 1, 'hard').lane();
  assert.ok(edge.from === 0.38 && near(edge.ball.vx, roll(800, 1, 'hard').lane().ball.vx, 1e-6), String(edge.ball.vx));
  // Nobody presses: nothing happens.
  const idle = start('normal', 1);
  for (let i = 0; i < 600; i++) idle.update(DT, inputAt(800, 300));
  assert.deepEqual([idle.lane().rolls.length, idle.over], [0, false]);
});

test('ten pins with the second ball are a spare, not a strike', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const round = start('hard', seed), player = new Player(round);
    player.wait(0.5, true);
    for (let i = 0; i < 3; i++) player.swing(0, {}, true);
    for (const off of [35, 2]) {
      player.wait(0.5);
      const balls = round.lane().rolls.length;
      player.swing(off);
      while (round.lane().rolls.length === balls) player.wait(0.02);
      if (balls === 0) player.ready();
    }
    const lane = round.lane();
    assert.equal(lane.rolls[0], 0);
    if (lane.rolls[1] !== 10) continue;
    assert.equal(lane.card.frames[0].marks.join(''), '-/');
    assert.equal(lane.note, 'Spare!');
    return;
  }
  assert.fail('it never came to that');
});

test('the demo plays a whole game by the rules, at every level', () => {
  for (const level of PS.ARCADE_LEVELS) {
    const scores = [];
    for (let seed = 1; seed <= 5; seed++) {
      const round = start(level, seed);
      let t = 0, score = 0;
      while (!round.over) {
        const want = round.auto();
        assert.ok(Number.isFinite(want.px) && Number.isFinite(want.py));
        round.update(DT, inputAt(want.px, want.py, { fire: want.fire }));     // nobody presses in the demo
        assert.ok(round.score >= score, 'the score went down');
        score = round.score;
        assert.ok((t += DT) < 300, 'the game does not end');
        if (Math.round(t * 60) % 40 === 0) round.draw(stubContext(), t);
      }
      const { card, rolls, good } = round.lane();
      assert.ok(card.over && card.frames.every((f) => f.total !== null) && rolls.length >= 11 && rolls.length <= 21);
      assert.equal(round.score, card.frames[9].total);
      assert.equal(round.won, round.score >= good);
      scores.push(round.score);
    }
    assert.ok(mean(scores) > 80, `${level}: ${scores}`);
  }
});

test('a poor game is over, not won', () => {
  const round = start('hard', 2);
  for (let i = 0; i < 20000 && !round.over; i++) round.update(DT, inputAt(1500, 300, { fire: i % 40 < 3, pressed: i % 40 === 0 }));
  assert.ok(round.over && !round.won && round.score > 0, String(round.score));
});

// ---- whole rounds with the phone -----------------------------------------------------------------

// sd: degrees their swings scatter; aims: they swing at the pins that are left, not just ahead.
const PLAYERS = {
  beginner: { sd: 6, back: [25, 45], fwd: [40, 60], tf: [0.6, 0.8], aims: 0, turn: 20 },
  casual: { sd: 4, back: [35, 55], fwd: [50, 75], tf: [0.5, 0.65], aims: 0.6, turn: 15 },
  good: { sd: 1.8, back: [55, 75], fwd: [70, 95], tf: [0.45, 0.55], aims: 1, turn: 8, hook: -65 },
};

function wholeRound(who, level, seed) {
  const p = PLAYERS[who], r = rng(seed * 7919 + 13), of = (a) => a[0] + (a[1] - a[0]) * r();
  const some = () => { let s = -3; for (let i = 0; i < 6; i++) s += r(); return s * 1.414; };       // about normal
  const round = start(level, seed), player = new Player(round, { way: (r() < 0.5 ? -1 : 1) * (5 + 10 * r()), recenter: 24 * r() - 12 });
  const shape = (hook) => ({ back: of(p.back), fwd: of(p.fwd), tf: of(p.tf), turn: hook + some() * p.turn });
  player.wait(0.8, true);
  player.swing(some() * p.sd, shape(0), true);
  const from = player.hand.ts;
  let swings = 0;
  while (!round.over) {
    player.ready();
    if (round.lane().phase === 'end') { player.wait(0.1); continue; }
    player.wait(1.5 + 2 * r());
    const lane = round.lane(), aim = lane.standing.length < 10 ? p.aims * lane.spot : (p.aims === 1 ? B.POCKET : 0);
    player.swing(aim / B.PER_DEGREE + some() * p.sd, shape(p.hook || 0));
    swings++;
    assert.ok(swings < 40 && Number.isFinite(round.score));
    if (swings % 5 === 0) round.draw(stubContext(), swings);
  }
  const lane = round.lane();
  return { score: round.score, won: round.won, secs: (player.hand.ts - from) / 1000, swings, rolls: lane.rolls, strikes: lane.card.frames.filter((f) => f.marks.includes('X')).length };
}

test('a beginner enjoys Easy, a good player gets far on Hard, and a round is two or three minutes', () => {
  const rounds = {};
  for (const level of PS.ARCADE_LEVELS) {
    rounds[level] = {};
    for (const who in PLAYERS) {
      const list = rounds[level][who] = [];
      for (let seed = 1; seed <= 16; seed++) list.push(wholeRound(who, level, seed));
      for (const g of list) {
        assert.equal(g.swings, g.rolls.length, 'every swing is one ball, and none goes by itself');
        assert.ok(g.secs > 80 && g.secs < 200, `${level}, ${who}: ${g.secs} s`);
      }
    }
  }
  const of = (level, who, what) => mean(rounds[level][who].map((g) => Number(g[what])));
  const text = JSON.stringify(PS.ARCADE_LEVELS.map((l) => Object.keys(PLAYERS).map((w) => Math.round(of(l, w, 'score')))));
  assert.ok(of('easy', 'beginner', 'score') > 105 && of('easy', 'beginner', 'score') < 160, text);
  assert.ok(of('easy', 'beginner', 'strikes') >= 0.7 && of('easy', 'beginner', 'won') > 0.6, text);
  assert.ok(of('easy', 'beginner', 'score') > of('normal', 'beginner', 'score') && of('normal', 'beginner', 'score') > of('hard', 'beginner', 'score'), text);
  assert.ok(of('hard', 'good', 'score') > of('hard', 'casual', 'score') && of('hard', 'casual', 'score') > of('hard', 'beginner', 'score') + 15, text);
  assert.ok(Math.max(...rounds.hard.good.map((g) => g.score)) > 180, 'nobody passes 180 on Hard');
  // On Easy, next to no ball that knocks down nothing.
  const balls = rounds.easy.beginner.flatMap((g) => g.rolls);
  assert.ok(balls.filter((n) => n === 0).length / balls.length < 0.1, 'too many balls hit nothing on Easy');
});
