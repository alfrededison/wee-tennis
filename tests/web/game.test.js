// Run with: node --test tests/web/
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'physics.js', 'calibrate.js', 'controller.js', 'rangetest.js', 'game.js']) require(path.join(js, f));
const PS = globalThis.PS;
const { quat, v3, TABLE: T } = PS;

function rng(seed) {                     // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Flies a ball until it reaches the floor and returns everything it touched.
function fly(p, v, spin) {
  const ball = new PS.Ball();
  ball.p = p.slice(); ball.v = v.slice(); ball.spin = spin || 0;
  const all = [];
  for (let i = 0; i < 240 * 6 && !ball.floored; i++) PS.stepBall(ball, PS.STEP, all);
  return all;
}
const near = (a, b, eps) => Math.abs(a - b) <= eps;

test('a solved shot lands where it was aimed', () => {
  for (const spin of [-0.7, 0, 0.7]) {
    const p0 = [0.3, T.H + 0.25, 1.6];
    const ev = fly(p0, PS.solveShot(p0, -0.4, -0.9, 0.55, spin), spin);
    assert.equal(ev[0].type, 'bounce');
    assert.equal(ev[0].side, 'ai');
    assert.ok(near(ev[0].x, -0.4, 0.02) && near(ev[0].z, -0.9, 0.03), JSON.stringify(ev[0]));
  }
});

test('a ball too low to clear the net is stopped by it and drops on the hitter\'s side', () => {
  const p0 = [0, T.H + 0.08, 1.2];
  const ev = fly(p0, [0, 1.0, -6], 0);
  assert.equal(ev[0].type, 'net');
  assert.equal(ev[1].type, 'bounce');
  assert.equal(ev[1].side, 'player');
});

test('the bot\'s serves bounce once on each half at every power and angle', () => {
  for (let power = 0; power <= 1.001; power += 0.1) {
    for (const aim of [-0.5, -0.2, 0, 0.2, 0.5]) {
      const p0 = [0, T.H + 0.30, T.L / 2 + 0.2];
      const ev = fly(p0, PS.solveServe(p0, power, aim), 0);
      const where = `power ${power.toFixed(1)} aim ${aim}: ${JSON.stringify(ev.slice(0, 3))}`;
      assert.equal(ev[0].type, 'bounce', where);
      assert.equal(ev[0].side, 'player', where);
      assert.equal(ev[1].type, 'bounce', where);
      assert.equal(ev[1].side, 'ai', where);
    }
  }
});

test('the bot\'s serve is legal too', () => {
  const r = rng(7);
  for (let i = 0; i < 50; i++) {
    const p0 = [0, T.H + 0.30, -(T.L / 2 + 0.2)];
    const ev = fly(p0, PS.aiServe(p0, r).v, 0);
    assert.deepEqual(ev.slice(0, 2).map((e) => e.type + ':' + e.side), ['bounce:ai', 'bounce:player']);
  }
});

test('a clean paddle face returns the ball onto the table from anywhere in reach', () => {
  for (const y of [0.08, 0.2, 0.4, 0.6]) {
    for (const z of [T.L / 2 - 0.4, T.L / 2 + 0.2, T.L / 2 + 0.8]) {
      for (const power of [0, 0.5, 1]) {
        const p0 = [0.2, T.H + y, z];
        const shot = PS.playerShot(p0, { power, yaw: 0, elev: 0.1, brush: 0 });
        const ev = fly(p0, shot.v, shot.spin);
        assert.equal(ev[0].type + ':' + ev[0].side, 'bounce:ai', `y ${y} z ${z} power ${power}`);
      }
    }
  }
});

test('an open face sends a hard shot long, a closed face sends it short of the net', () => {
  const p0 = [0, T.H + 0.25, T.L / 2 + 0.2];
  const open = PS.playerShot(p0, { power: 0.9, yaw: 0, elev: 1.0, brush: 0 });
  assert.equal(fly(p0, open.v, open.spin)[0].type, 'floor');
  const closed = PS.playerShot(p0, { power: 0.5, yaw: 0, elev: -1.0, brush: 0 });
  const first = fly(p0, closed.v, closed.spin)[0];
  assert.ok(first.type === 'net' || first.side === 'player', JSON.stringify(first));
});

test('turning the paddle face right sends the ball right', () => {
  const p0 = [0, T.H + 0.25, T.L / 2 + 0.2];
  const left = PS.playerShot(p0, { power: 0.5, yaw: -0.5, elev: 0, brush: 0 });
  const right = PS.playerShot(p0, { power: 0.5, yaw: 0.5, elev: 0, brush: 0 });
  assert.ok(left.tx < -0.2 && right.tx > 0.2);
});

test('Recenter maps the direction the phone points to "towards the screen"', () => {
  for (const heading of [0, 0.9, -2.4, 3.0]) {
    // Phone lying flat, top edge pointing along `heading` in Android's world frame.
    const flat = quat.fromAxisAngle([0, 0, 1], -heading);
    assert.ok(near(PS.headingOf(flat), heading, 1e-9));

    const c = new PS.Controller();
    c.onMotion({ ts: 0, q: flat, g: [0, 0, 0], a: [0, 0, 0], y: heading }, 0);
    const tip = quat.rotate(c.q, [0, 1, 0]);
    assert.ok(near(tip[0], 0, 1e-9) && near(tip[1], 0, 1e-9) && near(tip[2], -1, 1e-9), String(tip));

    // Turn it 0.3 rad to the right: the tip swings to +x.
    c.onMotion({ ts: 10, q: quat.fromAxisAngle([0, 0, 1], -(heading + 0.3)), g: [0, 0, 0], a: [0, 0, 0], y: heading }, 10);
    assert.ok(near(quat.rotate(c.q, [0, 1, 0])[0], Math.sin(0.3), 1e-9));

    // Raise it upright like a paddle: tip up, the face square to the table.
    const upright = quat.mul(flat, quat.fromAxisAngle([1, 0, 0], Math.PI / 2));
    c.onMotion({ ts: 20, q: upright, g: [0, 0, 0], a: [0, 0, 0], y: heading }, 20);
    assert.ok(near(quat.rotate(c.q, [0, 1, 0])[1], 1, 1e-9));
    const face = quat.rotate(c.q, [0, 0, 1]);
    assert.ok(near(Math.abs(face[2]), 1, 1e-9), String(face));
  }
});

// ---- the phone as the paddle ---------------------------------------------------------------

const UNFIX = quat.conj(quat.fromAxisAngle([1, 0, 0], -Math.PI / 2));
const FLAT = quat.fromAxisAngle([1, 0, 0], -Math.PI / 2);      // pointing at the screen, screen up
const UP = quat.identity();                                    // upright, screen facing the player
const ON_EDGE = quat.mul(FLAT, quat.fromAxisAngle([0, 1, 0], Math.PI / 2));
const turned = (q, right) => quat.mul(quat.fromAxisAngle([0, 1, 0], -right), q);   // about the vertical

// Feeds the controller one sensor sample for a phone with orientation q (game frame, already
// recentred) whose hand is accelerating by `accel` (game frame, m/s^2).
function sense(c, t, q, accel, extra) {
  const m = { ts: t, q: quat.mul(UNFIX, q), a: quat.rotate(quat.conj(q), accel || [0, 0, 0]), y: 0 };
  c.onMotion(Object.assign(m, extra), t);
}
// Acceleration at time s (seconds) of a hand moving `dist` metres in `secs`, starting and ending still.
const moveAccel = (dist, secs, s) => {
  const u = s / secs;
  return u < 0 || u > 1 ? 0 : dist / (secs * secs) * (60 * u - 180 * u * u + 120 * u * u * u);
};

test('the paddle is where the phone points', () => {
  const at = (q) => { const c = new PS.Controller(); sense(c, 0, q); return c.control().pos; };
  const ahead = at(FLAT);
  assert.deepEqual(ahead.map((v) => +v.toFixed(6)), PS.PADDLE_REST.map((v) => +v.toFixed(6)));
  const right = at(turned(FLAT, 0.8)), left = at(turned(FLAT, -0.8)), up = at(UP);
  assert.ok(right[0] > 0.15 && near(left[0], -right[0], 1e-9), `right ${right}, left ${left}`);
  assert.ok(right[2] > ahead[2], 'pointing aside brings the paddle back towards the player');
  assert.ok(up[1] > ahead[1] + 0.15 && near(up[0], 0, 1e-9), `up ${up}`);
  // It turns with the phone too: the control carries the phone's own orientation.
  const c = new PS.Controller();
  sense(c, 0, turned(ON_EDGE, 0.5));
  const tip = quat.rotate(c.control().q, [0, 1, 0]);
  assert.ok(near(tip[0], Math.sin(0.5), 1e-9) && near(tip[2], -Math.cos(0.5), 1e-9), String(tip));
});

test('moving the hand moves the paddle the same way', () => {
  const moves = {
    right: [0.3, 0, 0], left: [-0.3, 0, 0], forward: [0, 0, -0.3], back: [0, 0, 0.3], up: [0, 0.3, 0], down: [0, -0.3, 0]
  };
  for (const name of Object.keys(moves)) {
    const dir = moves[name], axis = dir.findIndex((v) => v !== 0);
    for (const q of [FLAT, ON_EDGE, turned(ON_EDGE, 0.6), UP, turned(UP, -1.2)]) {
      const c = new PS.Controller();
      let t = 0, farthest = 0, start = null;
      for (let i = 0; i < 30; i++, t += 10) sense(c, t, q);
      start = c.control().pos.slice();
      for (let i = 0; i <= 40; i++, t += 10) {
        const a = moveAccel(1, 0.4, i / 100);
        sense(c, t, q, dir.map((d) => d * a));
        const moved = (c.control().pos[axis] - start[axis]) * Math.sign(dir[axis]);
        farthest = Math.max(farthest, moved);
      }
      assert.ok(farthest > 0.2 && farthest < 0.36, `${name}: paddle moved ${farthest.toFixed(2)} m for a 0.3 m move`);
      // Its speed is the hand's: 1.875 * 0.3 m / 0.4 s at the middle of such a move.
      // Held still afterwards, it settles back: only the phone's orientation can be known for
      // longer than a moment. It does not swing out the other side on the way.
      let overshoot = 0;
      for (let i = 0; i < 300; i++, t += 10) {
        sense(c, t, q);
        overshoot = Math.max(overshoot, (start[axis] - c.control().pos[axis]) * Math.sign(dir[axis]));
      }
      assert.ok(overshoot < 0.08, `${name}: swung ${overshoot.toFixed(2)} m back past where it started`);
      assert.ok(near(c.control().pos[axis], start[axis], 0.02), `${name}: settled at ${c.control().pos}`);
    }
  }
});

test('a still phone gives a still paddle, even when the sensor is a little off', () => {
  const c = new PS.Controller();
  sense(c, 0, ON_EDGE);
  const start = c.control().pos.slice();
  for (let t = 10; t < 6000; t += 10) {
    sense(c, t, ON_EDGE, [0.08, -0.06, 0.07]);
    const p = c.control().pos;
    assert.ok(p.every((v, i) => near(v, start[i], 0.06)), `drifted to ${p} after ${t} ms`);
  }
});

test('samples lost mid-move put the paddle where the arm is, not somewhere wild', () => {
  const c = new PS.Controller();
  let t = 0;
  for (; t < 300; t += 10) sense(c, t, FLAT);
  for (let i = 0; i < 15; i++, t += 10) sense(c, t, FLAT, [moveAccel(0.4, 0.4, i / 100), 0, 0]);
  assert.ok(c.control().pos[0] > 0.02);
  t += 160;                                             // a Wi-Fi stall
  sense(c, t, FLAT, [moveAccel(0.4, 0.4, 0.31), 0, 0]);
  assert.deepEqual(c.control().pos.map((v) => +v.toFixed(6)), PS.PADDLE_REST.map((v) => +v.toFixed(6)));
});

test('without a gyroscope the turn rate comes from the change in orientation', () => {
  const c = new PS.Controller();
  for (let i = 0; i < 20; i++) sense(c, i * 10, turned(ON_EDGE, 1.2 - i * 0.09));
  assert.ok(near(c.speed, 9, 0.05), String(c.speed));
  assert.ok(near(c.control().spin, c.speed, 1e-12));
});

test('a gentle move with a pause in the middle still goes the right way', () => {
  // Speed up for 0.2 s, coast for 0.3 s, brake for 0.2 s: 0.3 m to the right in all.
  const c = new PS.Controller();
  let t = 0, farthest = 0, back = 0;
  for (; t < 300; t += 10) sense(c, t, UP);
  const start = c.control().pos[0];
  for (let i = 0; i < 300; i++, t += 10) {
    const a = i < 20 ? 3 : i < 50 ? 0 : i < 70 ? -3 : 0;
    sense(c, t, UP, [a, 0, 0]);
    farthest = Math.max(farthest, c.control().pos[0] - start);
    back = Math.max(back, start - c.control().pos[0]);
  }
  assert.ok(farthest > 0.15, `went ${farthest.toFixed(2)} m right`);
  assert.ok(back < 0.08, `then ${back.toFixed(2)} m out the other side`);
});

test('how fast the paddle moves is timed by the phone, not by when its samples arrive', () => {
  const smooth = new PS.Controller(), bursty = new PS.Controller();
  let fastest = 0;
  for (let i = 0; i < 60; i++) {
    const m = { ts: i * 10, q: quat.mul(UNFIX, UP), a: [moveAccel(0.3, 0.4, (i - 20) / 100), 0, 0], g: [0, 0, 0], y: 0 };
    smooth.onMotion(m, i * 10);
    bursty.onMotion(m, Math.ceil(i / 15) * 150);          // delivered fifteen at a time
    assert.deepEqual(bursty.control().vel, smooth.control().vel);
    assert.deepEqual(bursty.control().pos, smooth.control().pos);
    fastest = Math.max(fastest, smooth.control().vel[0]);
  }
  // A 0.3 m move in 0.4 s peaks at 1.4 m/s.
  assert.ok(fastest > 1.0 && fastest < 1.5, String(fastest));
});

test('when the stream stalls mid-swing, the swing stops counting', () => {
  // A hard push towards the net whose samples stop arriving 200 ms in (Wi-Fi).
  const c = new PS.Controller();
  let t = 0;
  for (; t < 500; t += 10) sense(c, t, UP);
  for (let i = 0; i < 20; i++, t += 10) sense(c, t, UP, [0, 0, -moveAccel(0.6, 0.4, i / 100)], { g: [0, 6, 0] });
  const last = t - 10;
  assert.ok(c.control(last).vel[2] < -2 && c.control(last).spin > 5, 'the push is under way');
  // Short gaps between bursts of samples are normal and do not count as a stall.
  assert.ok(c.control(last + 100).vel[2] < -2);
  assert.deepEqual(c.control(last + 300).vel, [0, 0, 0]);
  assert.equal(c.control(last + 300).spin, 0);
  // A ball that then runs into the frozen paddle is blocked softly, not smashed.
  const a = incoming(7, Z_MEET);
  const frozen = () => Object.assign(c.control(last + 300), { pos: a.at });
  const hit = playOut(a.game, frozen, 600);
  assert.ok(hit && hit.power < 0.1, JSON.stringify(hit));
});

test('the phone\'s settings screen lists exactly the page\'s settings, with the same values', () => {
  const spec = require(path.join(js, '../tuning.json'));
  assert.deepEqual(spec.map((it) => it.key).sort(), Object.keys(PS.TUNING).sort());
  for (const it of spec) {
    assert.match(it.key, /^[A-Za-z]+$/);
    assert.equal(it.value, PS.TUNING[it.key], it.key);
    assert.ok(it.label && it.hint && it.step > 0 && it.min <= it.value && it.value <= it.max, it.key);
    const steps = (it.max - it.min) / it.step, at = (it.value - it.min) / it.step;
    assert.ok(near(steps, Math.round(steps), 1e-6) && near(at, Math.round(at), 1e-6), `${it.key} is not on its slider's steps`);
  }
  const before = PS.TUNING.hitRadius;
  assert.ok(PS.tune('hitRadius', 0.3) && PS.TUNING.hitRadius === 0.3);
  for (const bad of [NaN, Infinity, -1, 1e9, '0.5', null]) assert.equal(PS.tune('hitRadius', bad), false);
  assert.equal(PS.tune('toString', 1), false);
  assert.equal(PS.TUNING.hitRadius, 0.3);
  PS.TUNING.hitRadius = before;
});

test('broken samples are ignored', () => {
  const c = new PS.Controller();
  sense(c, 0, UP);
  sense(c, 10, UP);
  const before = JSON.stringify(c.control());
  c.onMotion({ ts: 20, q: [NaN, 0, 0, 1], a: [0, 0, 0], y: 0 }, 20);
  c.onMotion({ ts: NaN, q: [0, 0, 0, 1], a: [0, 0, 0], y: 0 }, 20);
  c.onMotion({ ts: 20, q: [0, 0, 1], y: 0 }, 20);
  assert.equal(JSON.stringify(c.control()), before);
  for (const extra of [{ a: [NaN, 0, 0] }, { a: null }, { g: [1, NaN, 0] }, { ts: 10 }, { ts: 5 }]) {
    c.onMotion(Object.assign({ ts: 30, q: quat.mul(UNFIX, UP), a: [0, 0, 0], g: [0, 0, 0], y: 0 }, extra), 30);
    const ctl = c.control();
    assert.ok(ctl.pos.concat(ctl.vel, [ctl.spin]).every(Number.isFinite), JSON.stringify(extra));
  }
});

test('what a still phone reports as acceleration does not move the paddle', () => {
  // A real phone lying on a table reports 0.27 m/s^2, along its own axes. Summed, that used to
  // hold the paddle 17 cm from where it belonged, and move it about as the phone was turned.
  const ERROR = [0.01, 0, -0.27];
  const feel = (c, t, q, push) => c.onMotion({ ts: t, q: quat.mul(UNFIX, q), a: v3.add(ERROR, quat.rotate(quat.conj(q), push || [0, 0, 0])), g: [0, 0, 0], y: 0 }, t);
  for (const cal of [null, PS.readCalibration({ c: [0, 0, -1], u: [0, 1, 0], l: [-1, 0, 0], r: [1, 0, 0] })]) {
    const c = new PS.Controller(), name = cal ? 'calibrated' : 'plain';
    if (cal) c.setCalibration(cal);
    let t = 0;
    const off = () => v3.len(v3.sub(c.pos, PS.keepInReach(c.arm.slice())));
    for (; t < 1500; t += 10) feel(c, t, FLAT);
    assert.ok(off() < 0.01 && v3.len(c.velocity) < 0.01, `${name}: lying still, ${off()} m off, ${v3.len(c.velocity)} m/s`);
    assert.ok(v3.len(v3.sub(c.bias, ERROR)) < 0.02, `${name}: learnt ${c.bias}`);
    // Turned to another pose in a quarter of a second and held there: the error turns with the
    // phone, and the paddle must not creep off after it. (Uncalibrated, a turn is itself taken
    // for some movement of the hand, which is let go of over the next seconds: looked at later.)
    const to = turned(pitched(FLAT, 0.5), -0.9);
    for (let i = 0; i <= 25; i++, t += 10) feel(c, t, quat.normalize(FLAT.map((x, k) => x + (to[k] - x) * i / 25)));
    let worst = 0;
    for (let i = 0; i < 500; i++, t += 10) { feel(c, t, to); if (i >= (cal ? 40 : 400)) worst = Math.max(worst, off()); }
    assert.ok(worst < 0.02, `${name}: ${worst} m off after turning`);
    // A real push of the hand is still shown, as far as it ever was, and then let go of.
    let peak = 0;
    for (let i = 0; i < 30; i++, t += 10) { feel(c, t, to, [0, 0, -moveAccel(0.3, 0.3, i / 100)]); peak = Math.max(peak, off()); }
    assert.ok(peak > 0.2, `${name}: a 30 cm push moved the paddle ${peak} m`);
    for (let i = 0; i < 400; i++, t += 10) feel(c, t, to);
    assert.ok(off() < 0.02, `${name}: ${off()} m off, 4 s after the push`);
  }
});

test('a slow reach is not taken for a hand that has stopped, and an error learnt wrong is learnt again', () => {
  const ERROR = [0.01, 0, -0.27];
  const start = () => {
    const c = new PS.Controller(); let t = 0;
    const feel = (push) => { c.onMotion({ ts: t, q: quat.mul(UNFIX, FLAT), a: v3.add(ERROR, quat.rotate(quat.conj(FLAT), push)), g: [0, 0, 0], y: 0 }, t); t += 10; };
    for (let i = 0; i < 200; i++) feel([0, 0, 0]);
    return { c, feel };
  };
  // Halfway through a slow reach the hand is not being pushed either way, but it is moving.
  for (const [secs, least] of [[0.6, 0.2], [1, 0.15], [1.5, 0.1]]) {
    const { c, feel } = start(), from = c.pos[2];
    let out = 0, back = 0;
    for (let i = 0; i < secs * 100 + 200; i++) {
      feel([0, 0, -moveAccel(0.3, secs, i / 100)]);
      out = Math.max(out, from - c.pos[2]); back = Math.max(back, c.pos[2] - from);
    }
    assert.ok(out > least && back < 0.08, `30 cm in ${secs} s: ${out.toFixed(2)} m out, then ${back.toFixed(2)} m back`);
  }
  // An error learnt wrong, by more than a phone may report and still be at rest, is learnt again.
  const wrong = start();
  wrong.c.bias = [0, 0, 0.35];
  for (let i = 0; i < 600; i++) wrong.feel([0, 0, 0]);
  assert.ok(v3.len(v3.sub(wrong.c.bias, ERROR)) < 0.02, `still ${wrong.c.bias}`);
  // A hand coasting along at speed feels no push either, and is not stopped for that.
  const coast = start();
  for (let i = 0; i < 30; i++) coast.feel([0, 0, -6]);
  const before = -coast.c.velocity[2];
  for (let i = 0; i < 65; i++) coast.feel([0, 0, 0]);
  assert.ok(-coast.c.velocity[2] > 0.2 * before, `${before} m/s, then ${-coast.c.velocity[2]}`);
  // A push that builds up slowly and ends sharply, then rest: the paddle comes home, whatever was learnt.
  for (const top of [0.8, 1.2, 1.5]) {
    const { c, feel } = start();
    for (let i = 0; i < 150; i++) feel([top * i / 150, 0, 0]);
    for (let i = 0; i < 30; i++) feel([top * (1 - i / 30), 0, 0]);
    for (let i = 0; i < 600; i++) feel([0, 0, 0]);
    assert.ok(v3.len(v3.sub(c.bias, ERROR)) < 0.02 && v3.len(v3.sub(c.pos, c.arm)) < 0.02, `ramp to ${top}: learnt ${c.bias}, paddle ${c.pos}`);
  }
});

// ---- calibration ---------------------------------------------------------------------------

const pitched = (q, up) => quat.mul(quat.fromAxisAngle([1, 0, 0], up), q);
// One player's five positions: how the phone is turned in each (radians to the right of, and up
// from, pointing at the screen) and where the hand is (metres from the ready position).
const REACH = {
  c: { yaw: 0, pitch: 0.2, hand: [0, 0, 0] },
  f: { yaw: 0, pitch: -0.15, hand: [0, 0.02, -0.30] },
  u: { yaw: 0, pitch: 0.9, hand: [0, 0.30, -0.05] },
  l: { yaw: -0.7, pitch: 0.25, hand: [-0.33, 0, 0.02] },
  r: { yaw: 0.6, pitch: 0.15, hand: [0.37, 0, 0.05] },
};
const tipAt = (pose) => quat.rotate(turned(pitched(FLAT, pose.pitch), pose.yaw), [0, 1, 0]);
const spotOf = (key) => PS.CAL_STEPS.find((s) => s.key === key).at;

// A hand holding the phone: feeds a controller (and a calibrator, if given) the samples of
// holding still and of moving smoothly from one position to another. `bias` is a constant error
// in the acceleration.
function Hand(c, calibrator, bias) {
  this.c = c; this.calibrator = calibrator; this.bias = bias || [0, 0, 0];
  this.t = 0; this.pose = REACH.c;
  this.taken = [];                     // the step count after each sample that completed a position
}
Hand.prototype._sample = function (pose, accel) {
  sense(this.c, this.t, turned(pitched(FLAT, pose.pitch), pose.yaw), accel.map((a, i) => a + this.bias[i]));
  const k = this.calibrator;
  if (k && k.sample(this.t, this.c.tip, this.c.felt, this.c.speed, this.c.steady)) this.taken.push(k.step);
  this.t += 10;
};
Hand.prototype.hold = function (ms) {
  for (let i = 0; i < ms / 10; i++) this._sample(this.pose, [0, 0, 0]);
  return this;
};
Hand.prototype.moveTo = function (to, secs) {
  const from = this.pose, n = Math.round(secs * 100);
  const ease = (i) => { const u = PS.clamp(i / n, 0, 1); return u * u * u * (10 - 15 * u + 6 * u * u); };
  const mix = (a, b, i) => a + (b - a) * ease(i);
  const hand = (i) => from.hand.map((h, k) => mix(h, to.hand[k], i));
  for (let i = 0; i <= n; i++) {
    const accel = [0, 1, 2].map((k) => (hand(i + 1)[k] - 2 * hand(i)[k] + hand(i - 1)[k]) * 1e4);
    this._sample({ yaw: mix(from.yaw, to.yaw, i), pitch: mix(from.pitch, to.pitch, i) }, accel);
  }
  this.pose = to;
  return this;
};
// How long the ready position is held: three seconds to take it up, then the hold itself.
const READY_MS = 4500;

// The whole routine: ready, forward, up, left, right, each held for a second.
function calibrate(reach, bias) {
  const k = new PS.Calibrator(), hand = new Hand(new PS.Controller(), k, bias);
  hand.pose = reach.c;
  hand.hold(READY_MS);
  for (const key of ['f', 'u', 'l', 'r']) hand.moveTo(reach[key], 0.6).hold(1000);
  return { k, hand };
}
function calibrated() {
  const c = new PS.Controller();
  c.setCalibration(PS.readCalibration(calibrate(REACH).k.result()));
  return c;
}

test('calibrating takes the five positions as each is held, and measures how far the hand went', () => {
  for (const bias of [[0, 0, 0], [0.08, -0.06, 0.07]]) {
    const { k, hand } = calibrate(REACH, bias);
    assert.deepEqual(hand.taken, [1, 2, 3, 4, 5]);
    assert.ok(k.done() && !k.failed);
    const cal = k.result();
    for (const key of Object.keys(REACH)) {
      assert.ok(v3.len(v3.sub(cal[key], tipAt(REACH[key]))) < 0.01, `${key}: ${cal[key]} for ${tipAt(REACH[key])}`);
    }
    // The hand went 0.70 m from left to right, 0.30 m up and 0.30 m forward.
    const t = k.travel();
    assert.ok(near(t.side, 0.70, 0.07) && near(t.up, 0.30, 0.04) && near(t.forward, 0.30, 0.04), JSON.stringify(t));
    // The table's 1.40 m, 0.45 m and 0.55 m for those: 2.0, 1.5 and 1.83 times the hand.
    assert.ok(near(cal.g[0], 2.0, 0.2) && near(cal.g[1], 1.5, 0.2) && near(cal.g[2], 1.83, 0.25), String(cal.g));
    assert.deepEqual(k.unclear(), []);
    assert.ok(PS.readCalibration(JSON.parse(JSON.stringify(cal))), 'it survives the trip to the phone and back');
    assert.ok(JSON.stringify({ t: 'cal', v: cal }).length < 400, 'and fits in one of the page\'s messages');
  }
});

test('once calibrated, a reach puts the paddle on its spot of the table and it stays there', () => {
  for (const key of ['f', 'u', 'l', 'r']) {
    const c = calibrated(), hand = new Hand(c);
    hand.hold(500);
    assert.ok(v3.len(v3.sub(c.control().pos, PS.PADDLE_REST)) < 0.02, `ready: ${c.control().pos}`);
    const spot = spotOf(key), axis = key === 'f' ? 2 : key === 'u' ? 1 : 0, way = Math.sign(spot[axis] - PS.PADDLE_REST[axis]);
    // On the way there it never goes far past the spot...
    let past = 0;
    const watch = hand._sample.bind(hand);
    hand._sample = (pose, accel) => { watch(pose, accel); past = Math.max(past, (c.control().pos[axis] - spot[axis]) * way); };
    hand.moveTo(REACH[key], 0.5);
    assert.ok(past < 0.08, `${key}: went ${past.toFixed(2)} m past its spot`);
    // ... and held there for five seconds, it stays on it the whole time. (Uncalibrated, it
    // drifts back.)
    let off = 0;
    hand._sample = (pose, accel) => { watch(pose, accel); off = Math.max(off, v3.len(v3.sub(c.control().pos, spot))); };
    hand.hold(5000);
    assert.ok(off < 0.06, `${key}: wandered ${off.toFixed(2)} m from its spot ${spot}`);
    // Back at ready, it is back at rest and stays there too.
    hand._sample = watch;
    hand.moveTo(REACH.c, 0.5);
    off = 0;
    hand._sample = (pose, accel) => { watch(pose, accel); off = Math.max(off, v3.len(v3.sub(c.control().pos, PS.PADDLE_REST))); };
    hand.hold(3000);
    assert.ok(off < 0.06, `${key}: back at ready, wandered ${off.toFixed(2)} m from rest`);

    const plain = new PS.Controller(), other = new Hand(plain);
    other.hold(500).moveTo(REACH[key], 0.5).hold(5000);
    assert.ok(Math.abs(plain.control().pos[axis] - PS.PADDLE_REST[axis]) < 0.6 * Math.abs(spot[axis] - PS.PADDLE_REST[axis]),
      `${key}: uncalibrated, the paddle rests at ${plain.control().pos}`);
  }
  // Half-way to a position, the paddle is about half-way to its spot.
  const c = calibrated(), hand = new Hand(c);
  const half = { yaw: REACH.l.yaw / 2, pitch: (REACH.c.pitch + REACH.l.pitch) / 2, hand: REACH.l.hand.map((h) => h / 2) };
  hand.hold(500).moveTo(half, 0.4).hold(2000);
  assert.ok(near(c.control().pos[0], -0.35, 0.08), String(c.control().pos));
  // Up and to the right at once is both.
  const both = { yaw: REACH.r.yaw, pitch: REACH.u.pitch, hand: [0.3, 0.3, 0] };
  hand.moveTo(both, 0.5).hold(2000);
  assert.ok(c.control().pos[0] > 0.3 && c.control().pos[1] > PS.PADDLE_REST[1] + 0.25, String(c.control().pos));
});

test('calibrated, the paddle follows a turn of the wrist at once, and quick moves that no turn shows', () => {
  // The phone turned to where it points for a left reach, the hand staying put.
  const c = calibrated(), hand = new Hand(c);
  hand.hold(500).moveTo({ yaw: REACH.l.yaw, pitch: REACH.l.pitch, hand: [0, 0, 0] }, 0.3);
  assert.ok(near(c.control().pos[0], -0.70, 0.06), `after the turn: ${c.control().pos}`);

  // The hand pushed 0.2 m forward and held, the phone not turning: the paddle goes forward by
  // the measured 1.83 times that (less what is let go of on the way), then lets go of the rest.
  const d = calibrated(), push = new Hand(d);
  push.hold(500);
  let farthest = 0;
  const watch = push._sample.bind(push);
  push._sample = (pose, accel) => { watch(pose, accel); farthest = Math.max(farthest, PS.PADDLE_REST[2] - d.control().pos[2]); };
  push.moveTo({ yaw: 0, pitch: REACH.c.pitch, hand: [0, 0, -0.2] }, 0.35).hold(4000);
  assert.ok(farthest > 0.2 && farthest < 0.4, `pushed ${farthest.toFixed(2)} m forward`);
  assert.ok(v3.len(v3.sub(d.control().pos, PS.PADDLE_REST)) < 0.03, `settled at ${d.control().pos}`);
});

test('a calibration is used only once the phone is aimed, and putting one in is not a swing', () => {
  const cal = PS.readCalibration(calibrate(REACH).k.result());
  const q = turned(pitched(FLAT, REACH.l.pitch), REACH.l.yaw);
  const c = new PS.Controller(), plain = new PS.Controller();
  c.setCalibration(cal);
  for (const each of [c, plain]) each.onMotion({ ts: 0, q: quat.mul(UNFIX, q), a: [0, 0, 0] }, 0);
  assert.deepEqual(c.control().pos, plain.control().pos);

  const game = serving(8), d = new PS.Controller();
  let hit = null;
  for (let i = 0; i < 300 && !hit; i++) {
    if (i === 150) d.setCalibration(cal);
    if (i === 220) d.setCalibration(null);
    sense(d, i * 10, q);
    hit = playOut(game, () => d.control(), 1);
  }
  assert.equal(hit, null);
  assert.equal(d.jumps, 3);
});

test('a twitch does not take a position, lost samples only restart the hold, and waiting too long gives up', () => {
  const k = new PS.Calibrator(), hand = new Hand(new PS.Controller(), k);
  hand.hold(2900);
  assert.ok(k.step === 0 && k.progress() === 0 && k.getReady() > 0, 'nothing is taken while the player is getting ready');
  hand.hold(1000);
  assert.equal(k.step, 0, 'the first position takes longer than a second of stillness after that');
  assert.ok(k.getReady() === 0 && k.progress() > 0.5 && k.progress() < 1);
  hand.hold(600);
  assert.equal(k.step, 1);
  assert.equal(k.getReady(), 0);
  // A small jerk of the hand, back to where it was.
  hand.moveTo({ yaw: 0.05, pitch: 0.22, hand: [0.03, 0, 0] }, 0.2).hold(1500);
  assert.equal(k.step, 1);
  assert.equal(k.progress(), 0, 'and nothing shows as being held');
  // A real move, but the stream drops out as the hold is nearly done: the hold starts over, and
  // carrying on holding is enough. How far the hand had come is not forgotten.
  hand.moveTo(REACH.f, 0.6).hold(600);
  hand.t += 500;
  hand.hold(600);
  assert.equal(k.step, 1);
  hand.hold(300);
  assert.equal(k.step, 2);
  assert.ok(near(k.spots[1][2], -0.30, 0.04), String(k.spots[1]));
  assert.ok(k.progress() === 0 && k.current().key === 'u');
  // Lost in the middle of a move, where the hand has got to is not known: the position is still
  // taken by how the phone is turned, but no distance is made up for it.
  hand.moveTo({ yaw: 0, pitch: 0.5, hand: [0, 0.15, -0.2] }, 0.3);
  hand.t += 400;
  hand.moveTo(REACH.u, 0.3).hold(1000);
  assert.equal(k.step, 3);
  assert.equal(k.spots[2], null);
  assert.equal(k.travel().up, null);
  hand.hold(31000);
  assert.ok(k.failed && k.result() === null);
});

test('going back to ready between reaches is fine, and is never taken for the next position', () => {
  const k = new PS.Calibrator(), hand = new Hand(new PS.Controller(), k, [0.08, -0.06, 0.07]);
  hand.hold(READY_MS);
  for (const key of ['f', 'u', 'l', 'r']) {
    hand.moveTo(REACH[key], 0.6).hold(1000);
    const taken = k.step;
    hand.moveTo(REACH.c, 0.6).hold(2500);
    assert.equal(k.step, taken, `back at ready after ${key}`);
  }
  assert.deepEqual(hand.taken, [1, 2, 3, 4, 5]);
  const cal = k.result(), t = k.travel();
  for (const key of Object.keys(REACH)) assert.ok(v3.len(v3.sub(cal[key], tipAt(REACH[key]))) < 0.01, key);
  assert.ok(near(t.side, 0.70, 0.07) && near(t.up, 0.30, 0.04) && near(t.forward, 0.30, 0.04), JSON.stringify(t));
  // Nor is coming back with the wrist turned a little differently, or shifting the grip while
  // waiting at the position taken last.
  const sloppy = new PS.Calibrator(), loose = new Hand(new PS.Controller(), sloppy);
  loose.hold(READY_MS).moveTo(REACH.f, 0.6).hold(1000);
  loose.moveTo(Object.assign({}, REACH.f, { pitch: REACH.f.pitch + 0.2 }), 0.3).hold(2000);
  assert.equal(sloppy.step, 2, 'the grip shifted at forward');
  for (const yaw of [0.18, -0.25]) {
    loose.moveTo(Object.assign({}, REACH.c, { yaw }), 0.6).hold(2000);
    assert.equal(sloppy.step, 2, `back at ready, turned ${yaw} rad aside`);
    loose.moveTo(REACH.f, 0.6).hold(1500);
    assert.equal(sloppy.step, 2, 'and forward again');
  }
  // A turn of the wrist alone, the hand staying put, is a position all the same.
  const wrist = new PS.Calibrator(), flick = new Hand(new PS.Controller(), wrist);
  flick.hold(READY_MS);
  for (const key of ['f', 'u', 'l', 'r']) flick.moveTo(Object.assign({}, REACH[key], { hand: [0, 0, 0] }), 0.4).hold(1000);
  assert.deepEqual(flick.taken, [1, 2, 3, 4, 5]);

  // The same for a reach the phone does not turn for: forward and back, twice.
  const straight = { yaw: 0, pitch: REACH.c.pitch, hand: [0, 0, -0.28] };
  const again = new PS.Calibrator(), other = new Hand(new PS.Controller(), again);
  other.hold(READY_MS).moveTo(straight, 0.5).hold(1000).moveTo(REACH.c, 0.5).hold(2000);
  assert.equal(again.step, 2);
  other.moveTo(straight, 0.5).hold(2000);
  assert.equal(again.step, 2, 'forward again is the position taken last');
  // Coming back from it a little at a time does not lose track of where the hand is.
  for (const z of [-0.19, -0.10, 0]) other.moveTo({ yaw: 0, pitch: REACH.c.pitch, hand: [0, 0, z] }, 0.3).hold(1000);
  assert.equal(again.step, 2);
  other.moveTo(REACH.u, 0.6).hold(1000);
  assert.equal(again.step, 3);
  assert.ok(near(again.spots[2][1], 0.30, 0.04) && near(again.spots[2][2], -0.05, 0.15), String(again.spots[2]));
});

test('a slow reach is taken too', () => {
  const k = new PS.Calibrator(), hand = new Hand(new PS.Controller(), k);
  hand.hold(READY_MS);
  for (const key of ['f', 'u', 'l', 'r']) hand.moveTo(REACH[key], 1.5).hold(1000);
  assert.deepEqual(hand.taken, [1, 2, 3, 4, 5]);
  const t = k.travel();
  assert.ok(near(t.side, 0.70, 0.18) && near(t.up, 0.30, 0.08) && near(t.forward, 0.30, 0.08), JSON.stringify(t));
});

test('two reaches that turn the phone the same way, one farther, each still get their own spot', () => {
  // This player lifts the tip a little reaching forward, and a lot reaching up.
  const reach = Object.assign({}, REACH, { f: { yaw: 0, pitch: 0.4, hand: [0, 0.05, -0.30] } });
  const cal = PS.readCalibration(calibrate(reach).k.result());
  const at = (pose) => PS.settleSpot(cal, tipAt(pose));
  for (const key of ['c', 'f', 'u', 'l', 'r']) {
    assert.ok(v3.len(v3.sub(at(reach[key]), spotOf(key))) < 0.04, `${key}: ${at(reach[key])} for ${spotOf(key)}`);
  }
  // Lifting the tip takes the paddle forward first and then up, without a jump anywhere.
  let before = at(reach.c);
  for (let pitch = reach.c.pitch; pitch <= 1.2; pitch += 0.01) {
    const now = at({ yaw: 0, pitch });
    assert.ok(v3.len(v3.sub(now, before)) < 0.05, `jumped at pitch ${pitch.toFixed(2)}: ${before} to ${now}`);
    before = now;
  }
  // Turned exactly alike for two positions, the phone cannot say which: the paddle goes between.
  const alike = Object.assign({}, REACH, { f: { yaw: 0, pitch: 0.9, hand: [0, 0, -0.30] } });
  const both = PS.settleSpot(PS.readCalibration(calibrate(alike).k.result()), tipAt(alike.u));
  const mid = v3.lerp(spotOf('f'), spotOf('u'), 0.5);
  assert.ok(v3.len(v3.sub(both, mid)) < 0.04, `${both} for ${mid}`);
});

test('a position the phone is not turned for is left out, and a calibration of nothing is refused', () => {
  // Forward with the phone turned exactly as when ready: only the distance says it happened.
  const straight = Object.assign({}, REACH, { f: { yaw: 0, pitch: REACH.c.pitch, hand: [0, 0, -0.25] } });
  const { k } = calibrate(straight);
  const cal = k.result();
  assert.ok(cal && cal.f === undefined && cal.l && cal.r && cal.u, JSON.stringify(cal));
  assert.deepEqual(k.unclear(), ['Forward']);
  assert.ok(near(cal.g[2], 0.55 / 0.25, 0.25), String(cal.g));
  const c = new PS.Controller();
  c.setCalibration(PS.readCalibration(cal));
  sense(c, 0, turned(pitched(FLAT, REACH.l.pitch), REACH.l.yaw));
  assert.ok(near(c.control().pos[0], -0.70, 0.03));

  // Everything in one place, the phone hardly turning and with no accelerometer.
  const none = new PS.Calibrator();
  let t = 0;
  for (const yaw of [0, 0.3, 0, 0.3, 0]) {
    for (let i = 0; i < 150; i++, t += 10) none.sample(t, tipAt({ yaw: yaw * 0.3, pitch: 0.2 }), null, 0, true);
    for (let i = 0; i < 20; i++, t += 10) none.sample(t, tipAt({ yaw, pitch: 0.2 }), null, 3, true);
  }
  assert.equal(none.step, 1);

  const good = JSON.stringify(calibrate(REACH).k.result());
  for (const spoil of [
    (v) => { delete v.c; }, (v) => { v.c = [0, 0, 0]; }, (v) => { v.l = [2, 0, 0]; }, (v) => { v.r = 'right'; },
    (v) => { v.u = [0, 1]; }, (v) => { v.g = [1, 2]; }, (v) => { v.g = [2, 2, 50]; }, (v) => { v.g = [2, NaN, 2]; },
    (v) => { v.f = ['0', '0', '-1']; },
  ]) {
    const v = JSON.parse(good);
    spoil(v);
    assert.equal(PS.readCalibration(v), null, JSON.stringify(v));
  }
  assert.equal(PS.readCalibration(null), null);
});

// ---- the paddle meeting the ball -----------------------------------------------------------

const FAR = { pos: [1.3, 1.7, 2.9], q: PS.poseFromAim(0, 0), spin: 0 };

// Runs the bot's serve until the ball is the player's to hit, the paddle kept out of the way,
// and returns where the ball will cross the depth `z` and how many frames from now.
function incoming(seed, z) {
  const game = new PS.Game({ rng: rng(seed), level: 'easy' });
  game.startMatch();
  game.server = 'ai';
  game.beginServe();
  for (let i = 0; i < 600 && !game.playerCanHit(); i++) game.update(1 / 60, null);
  assert.ok(game.playerCanHit());
  const meet = PS.predict(game.ball, 3, (ball) => ball.p[2] >= z);
  game.events.length = 0;
  return { game, at: meet.p, frames: meet.t / game.level().timeScale * 60 };
}
// Plays frames with the paddle at control(i) until the point is decided or the player hits.
function playOut(game, control, frames) {
  for (let i = 0; i < frames; i++) {
    game.update(1 / 60, control(i));
    const hit = game.events.find((e) => e.type === 'paddle' && e.who === 'player');
    if (hit) return hit;
    if (game.phase === 'point') return null;
  }
  return null;
}
const Z_MEET = PS.PADDLE_REST[2] + 0.2;
// A paddle that travels straight forward at `speed` m/s and is at `at` after `frames` frames.
const strokeTo = (at, frames, speed, q, aside) => (i) => ({
  pos: [at[0] + (aside || 0), at[1], at[2] + speed * (frames - i) / 60], q: q || PS.poseFromAim(0, 0), spin: 0
});

test('a paddle held in the ball\'s path blocks it back softly; held beside it, it misses', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    for (const q of [PS.poseFromAim(0, 0.1), ON_EDGE, FLAT]) {          // however it is turned
      const a = incoming(seed, Z_MEET);
      const hit = playOut(a.game, () => ({ pos: a.at, q, spin: 0 }), 600);
      assert.ok(hit && hit.power < 0.1, `seed ${seed}: ${JSON.stringify(hit)}`);
      assert.ok(near(hit.p[2], Z_MEET, 0.1), `met at ${hit.p}`);
    }
    const b = incoming(seed, Z_MEET);
    const beside = [b.at[0] + 0.45, b.at[1], b.at[2]];
    assert.equal(playOut(b.game, () => ({ pos: beside, q: PS.poseFromAim(0, 0.1), spin: 0 }), 600), null);
    assert.equal(b.game.lastPoint.winner, 'ai');
  }
});

test('the faster the paddle goes through the ball, the harder the shot', () => {
  let last = 0;
  for (const speed of [0.5, 1, 1.8, 2.6]) {
    const a = incoming(7, Z_MEET);
    const hit = playOut(a.game, strokeTo(a.at, Math.round(a.frames), speed), 600);
    assert.ok(hit, `no hit at ${speed} m/s`);
    assert.ok(near(hit.power, speed / PS.TUNING.powerSpeed, 0.08), `${speed} m/s gave power ${hit.power}`);
    assert.ok(hit.power > last);
    last = hit.power;
    assert.ok(a.game.ball.v[2] < 0, 'the ball goes back towards the bot');
  }
});

test('a stroke that passes beside the ball, or too early, does not hit it', () => {
  for (const aside of [0.4, -0.4]) {
    const a = incoming(7, Z_MEET);
    assert.equal(playOut(a.game, strokeTo(a.at, Math.round(a.frames), 2.5, null, aside), 600), null, `aside ${aside}`);
  }
  // Too early: the stroke is over and the paddle back out of the way before the ball arrives.
  const b = incoming(7, Z_MEET);
  const n = Math.round(b.frames);
  const early = (i) => i < n - 12 ? strokeTo(b.at, n - 12, 2.5)(i) : FAR;
  assert.equal(playOut(b.game, early, 600), null);
});

test('the ball leaves the way the paddle face is turned; met edge-on, it goes straight', () => {
  const sideways = (q) => {
    const a = incoming(7, Z_MEET);
    assert.ok(playOut(a.game, strokeTo(a.at, Math.round(a.frames), 1.5, q), 600));
    return a.game.ball.v[0];                      // sideways speed off the paddle
  };
  const left = sideways(PS.poseFromAim(-0.5, 0.1)), middle = sideways(PS.poseFromAim(0, 0.1));
  const right = sideways(PS.poseFromAim(0.5, 0.1));
  assert.ok(left < middle - 0.3 && middle < right - 0.3, `${left} ${middle} ${right}`);
  assert.ok(near(sideways(ON_EDGE), middle, 0.05) && near(sideways(turned(ON_EDGE, 0.2)), middle, 0.05));
});

test('pulling the paddle back as the ball arrives only blocks it', () => {
  const a = incoming(7, Z_MEET);
  const n = Math.round(a.frames);
  const pull = (i) => ({ pos: [a.at[0], a.at[1], a.at[2] - 0.3 + 2 * (i - n + 9) / 60], q: PS.poseFromAim(0, 0), spin: 0 });
  const hit = playOut(a.game, pull, n + 30);
  assert.ok(hit && hit.power < 0.1, JSON.stringify(hit));
});

test('a paddle that moved while the game was paused has not hit anything', () => {
  const a = incoming(7, Z_MEET);
  const n = Math.round(a.frames) - 8;
  // Wait on the near side of the ball's path until it is close, pause, and come back from the
  // pause on the far side of it.
  const near1 = { pos: [a.at[0], a.at[1], a.at[2] + 0.5], q: PS.poseFromAim(0, 0), spin: 0 };
  const far1 = { pos: [a.at[0], a.at[1], a.at[2] - 0.9], q: PS.poseFromAim(0, 0), spin: 0 };
  assert.equal(playOut(a.game, () => near1, n), null);
  a.game.paused = true;
  for (let i = 0; i < 30; i++) a.game.update(1 / 60, i < 15 ? near1 : far1);
  a.game.paused = false;
  assert.equal(playOut(a.game, () => far1, 3), null);
});

test('the bot plays the ball to where the paddle is held: mostly on Easy, seldom on Hard', () => {
  const blocked = (level, hold) => {
    let hits = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const game = new PS.Game({ rng: rng(seed * 7), level });
      game.startMatch();
      game.server = 'ai';
      game.beginServe();
      // The paddle is simply held there; the bot serves, then returns what comes back.
      let seen = 0;
      for (let i = 0; i < 60 * 12 && game.phase !== 'point'; i++) {
        game.update(1 / 60, { pos: hold, q: PS.poseFromAim(0, 0.1), spin: 0 });
        seen += game.events.filter((e) => e.type === 'paddle' && e.who === 'player').length;
        game.events.length = 0;
      }
      if (seen > 0) hits++;
    }
    return hits;
  };
  for (const hold of [[0, T.H + 0.25, T.L / 2 + 0.4], [-0.4, T.H + 0.2, T.L / 2 + 0.5], [0.45, T.H + 0.35, T.L / 2 + 0.3]]) {
    const easy = blocked('easy', hold), hard = blocked('hard', hold);
    assert.ok(easy >= 24, `easy: the ball reached the paddle held at ${hold} in ${easy} of 30 points`);
    assert.ok(hard <= easy - 6, `hard ${hard} of 30, easy ${easy} of 30`);
  }
});

function serving(seed) {
  const game = new PS.Game({ rng: rng(seed) });
  game.startMatch();
  assert.ok(game.phase === 'serve' && game.server === 'player');
  return game;
}
const held = (pos, q) => () => ({ pos, q: q || PS.poseFromAim(0, 0), spin: 0 });

test('the ball waits to be served just in front of wherever the paddle is held', () => {
  for (const hold of [PS.PADDLE_REST, [-0.35, T.H + 0.3, T.L / 2 + 0.5], [0.3, T.H + 0.15, T.L / 2 + 0.7]]) {
    const game = serving(1);
    assert.equal(playOut(game, held(hold), 240), null);                 // holding it there serves nothing
    const ball = game.ball.p;
    assert.ok(near(ball[0], hold[0], 0.02) && near(ball[1], hold[1], 0.06), `ball ${ball}, paddle ${hold}`);
    assert.ok(ball[2] < hold[2] - 0.15 && ball[2] > hold[2] - 0.3, `ball ${ball}, paddle ${hold}`);
  }
});

// A game whose player has just tossed the ball, the paddle having been held at `hold`.
function tossed(seed, hold, q) {
  const game = serving(seed);
  playOut(game, held(hold, q), 120);
  game._tossBall();
  return game;
}

test('any flick of the paddle tosses the ball; a toss nobody hits comes back to be tossed again', () => {
  const hold = [0, T.H + 0.25, T.L / 2 + 0.45];
  for (const dir of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]]) {
    const game = serving(2);
    playOut(game, held(hold), 120);
    // Eased aside, then flicked 20 cm out and back.
    const slow = (i) => ({ pos: v3.add(hold, v3.scale(dir, 0.1 * i / 30)), q: UP, spin: 0 });
    assert.equal(playOut(game, slow, 30), null);
    assert.equal(game.toss, null, 'eased along');
    const flick = (i) => ({ pos: v3.add(hold, v3.scale(dir, 0.1 + 0.2 * Math.max(0, 1 - Math.abs(i - 6) / 6))), q: UP, spin: 0 });
    let top = 0;
    const from = game.ball.p[1];
    for (let i = 0; i < 20; i++) { assert.equal(playOut(game, () => flick(i), 1), null); top = Math.max(top, game.ball.p[1]); }
    assert.ok(game.toss && game.events.some((e) => e.type === 'toss'), `flicked ${dir}`);
    // Pulled well back, so that the ball drops past the paddle.
    const back = held(v3.add(hold, [0, 0, 0.6]));
    for (let i = 0; i < 120 && game.toss; i++) { assert.equal(playOut(game, back, 1), null); top = Math.max(top, game.ball.p[1]); }
    assert.ok(top - from > 0.35 && top - from < 0.6, `rose ${top - from}`);
    assert.deepEqual([game.toss, game.phase, game.score], [null, 'serve', { player: 0, ai: 0 }]);
    playOut(game, back, 60);
    assert.ok(game.ball.p[1] > T.H + 0.1, 'the ball waits again');
    game._tossBall();
    assert.ok(game.toss);
  }
});

test('a tossed ball is hit on its way down, and carries the stroke\'s speed', () => {
  const hold = [0.1, T.H + 0.25, T.L / 2 + 0.45];
  for (const q of [PS.poseFromAim(0, 0), ON_EDGE, turned(UP, -1.3)]) {
    // A 40 cm stroke begun at various moments around when the ball is back down.
    const serve = (secs, early) => {
      const game = tossed(1, hold, q), n = secs * 60;
      const at = Math.round((game.tossTime() / game.level().timeScale - early) * 60);
      const hit = playOut(game, (i) => ({ pos: [hold[0], hold[1], hold[2] - 0.4 * PS.clamp((i - at) / n, 0, 1)], q, spin: 0 }), 120);
      if (hit) {
        assert.equal(game.phase, 'rally');
        assert.equal(game.toss, null);
        assert.ok(PS.predict(game.ball, 3, (ball, b) => b.length >= 2 && b[0].side === 'player' && b[1].side === 'ai'), 'the serve bounces on each half');
        const power = hit.power;
        playOut(game, held(hold), 5);
        assert.equal(game.events.filter((e) => e.type === 'toss').length, 1, 'no second toss once it is hit');
        return power;
      }
      return null;
    };
    for (const early of [0, 0.1, 0.2]) assert.ok(serve(0.2, early) > 0.4, `begun ${early} s early`);
    assert.ok(serve(0.4, 0.2) < serve(0.15, 0.1), 'a slower stroke is a softer serve');
  }
  // On its way up it cannot be hit yet, however hard the paddle goes through it.
  const up = tossed(1, hold);
  assert.equal(playOut(up, (i) => ({ pos: [hold[0], hold[1], hold[2] - 0.5 * Math.min(1, i / 8)], q: UP, spin: 0 }), 12), null);
});

// The phone carried round on the end of a forearm `radius` long, pointing `angle(i)` to the
// right of the screen at sample i: orientation, turn rate and the acceleration that goes with it.
function forearm(c, game, angle, radius, samples) {
  const at = (i) => [radius * Math.sin(angle(i)), 0, -radius * Math.cos(angle(i))];
  let hit = null, farthest = 0;
  const start = () => c.control().pos;
  let from = null;
  for (let i = 0; i < samples && !hit; i++) {
    const q = turned(ON_EDGE, angle(i));
    const accel = [0, 1, 2].map((k) => (at(i + 1)[k] - 2 * at(i)[k] + at(i - 1)[k]) * 1e4);
    sense(c, i * 10, q, accel, { g: quat.rotate(quat.conj(q), [0, -(angle(i + 1) - angle(i)) * 100, 0]) });
    if (i === 100) from = start().slice();
    if (from) farthest = Math.max(farthest, from[0] - c.control().pos[0]);
    if (i % 2 === 0) { playOut(game, () => c.control(), 1); hit = game.toss; }
  }
  return { hit, farthest };
}

test('the phone swung like a forehand tosses the ball; held, or turned over slowly, it does not', () => {
  // Held out to the right for a second and a half, then swept round to the front-left at 8 rad/s.
  const swing = (i) => Math.max(-0.5, 1.2 - Math.max(0, i - 150) * 0.08);
  const a = forearm(new PS.Controller(), serving(4), swing, 0.35, 400);
  assert.ok(a.hit);
  assert.equal(forearm(new PS.Controller(), serving(4), () => 0.4, 0.35, 400).hit, null);
  assert.equal(forearm(new PS.Controller(), serving(4), (i) => 0.4 + 0.03 * Math.sin(i / 7), 0.35, 400).hit, null);
  assert.equal(forearm(new PS.Controller(), serving(4), (i) => 1.2 - Math.min(1.7, Math.max(0, i - 150) * 0.008), 0.35, 500).hit, null);
});

test('a swing recorded from a real phone moves the paddle forward and back, and hits a tossed ball', () => {
  // 2.5 s from a Galaxy Note held face-on to the screen, tip to the left: about a second of
  // waiting, then one backhand swing of roughly 2 m/s, then the return to ready.
  const samples = require('./fixtures/real-swing.json');
  const game = serving(5), c = new PS.Controller();
  let hit = null, hitAt = 0, start = null, forward = 0, after = 0;
  for (const m of samples) {
    c.onMotion(m, m.ts);
    const pos = c.control().pos;
    if (m.ts === 1200) start = pos.slice();
    if (start) forward = Math.max(forward, start[2] - pos[2]);
    // Once the swing is over the paddle is back near where it settles for that hold.
    if (m.ts >= 2000 && m.ts <= 2300) after = Math.max(after, Math.abs(pos[2] - c.arm[2]));
    if (m.ts === 260) game._tossBall();          // so that it is down again as the swing comes
    if (!hit && m.ts % 20 === 0) { hit = playOut(game, () => c.control(), 1); hitAt = m.ts; }
  }
  assert.ok(hit && hit.power > 0.4, JSON.stringify(hit));
  assert.ok(hitAt > 1150 && hitAt < 1600, `served at ${hitAt} ms; the swing runs from 1150 to 1600`);
  assert.ok(forward > 0.25 && forward < 0.7, `the paddle went ${forward.toFixed(2)} m towards the net`);
  assert.ok(after < 0.3, `and was ${after.toFixed(2)} m from where it settles afterwards`);
});

test('Recenter moving the paddle is not a swing', () => {
  const game = serving(6), c = new PS.Controller();
  let hit = null;
  // Turning the phone over slowly brings the ball round in front of the paddle. Recenter then
  // says the screen is somewhere else, which puts the paddle a long way off in one step.
  for (let i = 0; i < 400 && !hit; i++) {
    const m = { ts: i * 10, q: quat.mul(UNFIX, turned(UP, -1.2)), a: [0, 0, 0], g: [0, 0, 0], y: i < 250 ? 0 : 2.4 };
    c.onMotion(m, i * 10);
    hit = playOut(game, () => c.control(), 1);
    if (i === 249) assert.ok(v3.len(v3.sub(game.ball.p, c.control().pos)) < 0.3);
  }
  assert.equal(hit, null);
  assert.equal(game.phase, 'serve');
});

test('mouse play: the paddle goes where it is put and Space tosses the ball, then pushes the paddle through it', () => {
  const push = (fast) => {
    const game = serving(5), keys = new PS.KeyInput();
    let now = 0;
    const step = () => { now += 1000 / 60; return keys.control(now); };
    keys.moveTo(0.2, T.H + 0.3);
    assert.equal(playOut(game, step, 150), null);
    assert.deepEqual(step().pos.slice(0, 2), [0.2, T.H + 0.3]);
    keys.swingNow(now, false);
    assert.equal(playOut(game, step, 25), null);
    assert.ok(game.toss, 'the first Space tosses the ball');
    playOut(game, step, Math.round((game.toss.at + game.tossTime() - game.time) / game.level().timeScale * 60) - 8);
    keys.swingNow(now, fast);
    return playOut(game, step, 30);
  };
  const soft = push(false), hard = push(true);
  assert.ok(soft && soft.power > 0.3, JSON.stringify(soft));
  assert.ok(hard && hard.power > soft.power + 0.2, `${JSON.stringify(soft)} then ${JSON.stringify(hard)}`);
});

for (const level of PS.LEVEL_ORDER) {
  test(`a whole match on ${level} follows the scoring and serving rules`, () => {
    const r = rng(level.length * 1000 + 17);
    const game = new PS.Game({ rng: r, level });
    const bot = new PS.AutoPlayer(r);
    game.startMatch();
    let hits = 0, points = 0;
    let before = { player: 0, ai: 0 };
    for (let i = 0; i < 60 * 60 * 20 && game.phase !== 'over'; i++) {
      game.update(1 / 60, bot.control(game));
      for (const e of game.events) {
        if (e.type === 'paddle' && e.who === 'player') hits++;
        if (e.type === 'point') {
          points++;
          assert.equal(game.score.player + game.score.ai, before.player + before.ai + 1);
          before = { player: game.score.player, ai: game.score.ai };
        }
        if (e.type === 'serve') {
          const total = game.score.player + game.score.ai;
          const deuce = game.score.player >= 10 && game.score.ai >= 10;
          const turn = deuce ? total : Math.floor(total / 2);
          assert.equal(e.who, turn % 2 === 0 ? 'player' : 'ai', `server at ${game.score.player}-${game.score.ai}`);
        }
      }
      game.events.length = 0;
      assert.ok(game.ball.p.every(Number.isFinite) && game.ball.v.every(Number.isFinite));
    }
    assert.equal(game.phase, 'over');
    const { player, ai } = game.score;
    assert.ok(Math.max(player, ai) >= 11 && Math.abs(player - ai) >= 2, `${player}-${ai}`);
    assert.equal(game.winner, player > ai ? 'player' : 'ai');
    assert.ok(hits > points / 2, `only ${hits} player hits in ${points} points`);
  });
}

test('the ready position is taken only with the phone flat and pointing at the screen', () => {
  // As a player holds the phone to play: upright. Nothing is taken, however still and however long.
  const k = new PS.Calibrator(), hand = new Hand(new PS.Controller(), k);
  hand.pose = { yaw: 0, pitch: 1.17, hand: [0, 0, 0] };          // 67 degrees up, as on a real phone
  hand.hold(8000);
  assert.ok(k.step === 0 && !k.pointing && k.progress() === 0 && k.getReady() === 0 && !k.failed);
  // Laid flat it is taken, after the usual hold: the three seconds to get ready are long gone.
  hand.moveTo(REACH.c, 0.5).hold(1000);
  assert.ok(k.step === 0 && k.pointing && k.progress() > 0.5);
  hand.hold(500);
  assert.equal(k.step, 1);
  assert.ok(k.pointing);
  // From there on the phone is turned every which way, and that is what the positions are.
  for (const key of ['f', 'u', 'l', 'r']) hand.moveTo(REACH[key], 0.6).hold(1000);
  assert.ok(k.done() && k.pointing);
  assert.deepEqual(k.unclear(), []);

  // Within 30 degrees of the screen is pointing at it; further off, up or sideways, is not.
  const taken = (pose) => { const c = new PS.Calibrator(), h = new Hand(new PS.Controller(), c); h.pose = pose; h.hold(READY_MS); return c.step; };
  assert.equal(taken({ yaw: 0, pitch: 0.45, hand: [0, 0, 0] }), 1);
  assert.equal(taken({ yaw: 0.3, pitch: -0.3, hand: [0, 0, 0] }), 1);
  assert.equal(taken({ yaw: 0, pitch: 0.6, hand: [0, 0, 0] }), 0);
  assert.equal(taken({ yaw: 0.6, pitch: 0, hand: [0, 0, 0] }), 0);
  assert.equal(taken({ yaw: 0, pitch: -0.6, hand: [0, 0, 0] }), 0);

  // A phone never pointed at the screen is given up on in the end, and says that is why.
  const never = new PS.Calibrator(), up = new Hand(new PS.Controller(), never);
  up.pose = { yaw: 0, pitch: 1.4, hand: [0, 0, 0] };
  up.hold(31000);
  assert.ok(never.failed && !never.pointing && never.step === 0);
});

// ---- range test ----------------------------------------------------------------------------

// A calibration made on a real phone, with every position clearly turned for.
const REAL_CAL = { c: [0.0053, 0.108, -0.9941], f: [0.0114, 0.9988, -0.0479], u: [0.0134, 0.961, 0.2764],
  l: [-0.8611, 0.3393, 0.3788], r: [0.9366, 0.3502, 0.0113], g: [1.13, 1.6, 1.34] };
const apart = (a, b) => v3.len(v3.sub(a, b));
// The pose of a phone whose top edge points along `tip`, the hand staying where it is.
const poseFor = (tip) => ({ yaw: Math.atan2(tip[0], -tip[2]), pitch: Math.asin(PS.clamp(tip[1], -1, 1)), hand: [0, 0, 0] });

test('a range test asks for spots the paddle can be held at, and a held paddle gets to every one', () => {
  for (const raw of [REAL_CAL, calibrate(REACH).k.result(), null]) {
    const cal = PS.readCalibration(raw), c = new PS.Controller();
    if (cal) c.setCalibration(cal);
    const t = new PS.RangeTest(cal, rng(11)), hand = new Hand(c);
    hand.pose = poseFor(cal ? cal.c : [0, 0, -1]);
    hand.hold(500);
    assert.equal(t.total, 8);
    let went = null, last = PS.PADDLE_REST;
    const turn = hand._sample;
    hand._sample = function (pose, accel) { turn.call(this, pose, accel); went = t.update(0.01, c.control(this.t).pos) || went; };
    for (let n = 0; n < 8; n++) {
      const at = t.target, where = `${raw ? 'calibrated' : 'plain'}, spot ${n} at ${at.map((x) => x.toFixed(2))}`;
      assert.equal(t.index, n);
      assert.ok(near(v3.len(t.tip), 1, 1e-9), where);
      assert.ok(apart(at, PS.PADDLE_REST) >= 0.22 && apart(at, last) >= 0.22, where);
      assert.ok(Math.abs(at[0]) <= 0.95 && at[1] >= T.H + 0.06 && at[1] <= T.H + 0.8 && at[2] >= T.L / 2 - 0.4, where);
      // Turning the phone the way the spot was picked for takes the paddle there, and it stays.
      went = null;
      hand.moveTo(poseFor(t.tip), 0.5);
      for (let i = 0; i < 25 && !went; i++) hand.hold(100);
      assert.equal(went, 'reached', where);
      assert.ok(t.results[n].reached && t.results[n].took < 2.5 && t.results[n].nearest < 0.13, `${where}: ${JSON.stringify(t.results[n])}`);
      // It was near enough to meet a ball there well before it had been held in the ring.
      assert.ok(t.results[n].near > 0 && t.results[n].near <= t.results[n].took - 0.45, `${where}: ${JSON.stringify(t.results[n])}`);
      last = at;
    }
    assert.ok(t.done() && t.target === null);
    const s = t.summary();
    assert.deepEqual([s.reached, s.total, s.missed], [8, 8, []]);
    assert.ok(s.took > 0.5 && s.took < 2.5);
    assert.ok(s.near > 0 && s.near < s.took - 0.45, JSON.stringify(s));
    assert.equal(t.update(0.01, PS.PADDLE_REST), null, 'nothing more is asked for');
  }
});

test('a range test spot wants the paddle held on it, and is given up on after a while', () => {
  const t = new PS.RangeTest(PS.readCalibration(REAL_CAL), rng(5));
  const first = t.target, away = v3.add(first, [0, 0, 0.5]);
  const run = (secs, pos) => { let went = null; for (let i = 0; i < secs * 60 && !went; i++) went = t.update(1 / 60, pos); return went; };
  // A swing that passes through the spot is not it.
  assert.equal(run(0.3, first), null);
  assert.ok(t.progress() > 0.5 && t.progress() < 1);
  assert.equal(run(1, away), null);
  assert.equal(t.progress(), 0);
  // Just outside the ring is not on it; a tremble out of it and back costs a little, not everything.
  assert.equal(run(1, v3.add(first, [0.15, 0, 0])), null);
  assert.equal(run(0.4, v3.add(first, [0.1, 0, 0])), null);
  assert.equal(run(0.05, away), null);
  assert.equal(run(0.3, first), 'reached');
  assert.equal(t.index, 1);
  assert.notDeepEqual(t.target, first);
  // A paddle that never gets there (or is nowhere at all) is waited for, counted down, then let go.
  assert.equal(run(7.5, PS.PADDLE_REST), null);
  assert.ok(t.left() > 0 && t.left() <= 0.6, String(t.left()));
  assert.equal(run(1, null), 'missed');
  assert.equal(t.index, 2);
  assert.deepEqual([t.results[1].reached, t.results[1].nearest > 0.2], [false, true]);
  // The first spot was come near at once, on the way through it; a spot the paddle stays more
  // than a hit zone away from is never come near, and is left out of that average.
  assert.ok(t.results[0].near > 0 && t.results[0].near < 0.05, JSON.stringify(t.results[0]));
  const far = t.target, off = v3.add(far, [0, 0, PS.TUNING.hitRadius + 0.05]);
  assert.equal(run(9, off), 'missed');
  assert.deepEqual([t.results[2].near, t.results[2].nearest > PS.TUNING.hitRadius], [null, true]);
  while (!t.done()) run(9, PS.PADDLE_REST);
  const s = t.summary();
  assert.deepEqual([s.reached, s.total], [1, 8]);
  const nears = t.results.map((r) => r.near).filter((x) => x !== null);
  assert.ok(nears.length < 8 && near(s.near, nears.reduce((p, q) => p + q, 0) / nears.length, 1e-9), String(s.near));
  assert.ok(s.missed.length >= 2 && s.missed.length <= 7 && new Set(s.missed).size === s.missed.length, String(s.missed));
  assert.ok(s.missed.every((w) => /^(high|forward|left|right)( (forward|left|right))*$/.test(w)), String(s.missed));

  const R = PS.PADDLE_REST;
  assert.equal(PS.whereFromReady(R), 'near ready');
  assert.deepEqual(['f', 'u', 'l', 'r'].map((k) => PS.whereFromReady(spotOf(k))), ['forward', 'high', 'left', 'right']);
  assert.equal(PS.whereFromReady([R[0] - 0.4, R[1] + 0.3, R[2] - 0.3]), 'high forward left');

  // A calibration in which no position could be told from ready has nothing to test.
  const none = new PS.RangeTest(PS.readCalibration({ c: [0, 0, -1] }), rng(1));
  assert.ok(none.total === 0 && none.done() && none.target === null);
  assert.equal(none.update(1, R), null);
});

test('a range test never asks for a spot the paddle is on already', () => {
  // Calibrations with one line to them: forward and up turn this phone the same way, and in the
  // others only one reach could be told from ready. The spots all lie on one short stretch.
  const some = (keys) => { const raw = { c: REAL_CAL.c }; for (const k of keys) raw[k] = REAL_CAL[k]; return raw; };
  for (const keys of ['fu', 'u', 'f', 'l', 'lr', 'fulr']) {
    const cal = PS.readCalibration(some(keys.split('')));
    let nearest = Infinity;
    for (let seed = 1; seed <= 200; seed++) {
      const t = new PS.RangeTest(cal, rng(seed));
      let paddle = PS.PADDLE_REST, parked = null;
      while (!t.done()) {
        const at = t.target;
        nearest = Math.min(nearest, apart(at, paddle));
        assert.deepEqual(at, PS.keepInReach(PS.settleSpot(cal, t.tip).slice()));
        // Every third spot is left alone, the paddle staying on the one before it: the spot
        // after that must not come up there, where it would be reached without moving.
        if (t.index % 3 === 2) {
          for (let i = 0; i < 90 && t.target === at; i++) t.update(0.1, paddle);
          assert.ok(!t.results[t.results.length - 1].reached, `${keys}, seed ${seed}: reached without going there`);
          parked = paddle;
          continue;
        }
        assert.equal(t.update(0.1, paddle), null);
        for (let i = 0; i < 20 && t.target === at; i++) t.update(0.1, at);
        assert.ok(t.target !== at && t.results[t.results.length - 1].reached, `${keys}, seed ${seed}`);
        paddle = at;
      }
      assert.ok(parked && t.summary().reached === 6, `${keys}, seed ${seed}: ${JSON.stringify(t.summary())}`);
    }
    assert.ok(nearest >= 0.2, `${keys}: a spot came up ${nearest.toFixed(2)} m from the paddle`);
  }

  // The first spot too: a test begun with the paddle held out somewhere starts somewhere else.
  const cal = PS.readCalibration(REAL_CAL);
  for (let seed = 1; seed <= 200; seed++) {
    const held = new PS.RangeTest(cal, rng(seed)).target;       // where an earlier test happened to begin
    const t = new PS.RangeTest(cal, rng(seed), held);
    assert.ok(apart(t.target, held) >= 0.2, `seed ${seed}: began ${apart(t.target, held).toFixed(2)} m from the paddle`);
  }

  // Left and right that turn the phone alike are one reach that ends where it starts: every spot
  // would be the ready position, where the paddle is. That is nothing to test, not eight spots got to.
  const unit = (v) => v3.scale(v, 1 / v3.len(v));
  const alike = PS.readCalibration({ c: [0, 0, -1], l: unit([-0.08, 0.5, -0.85]), r: unit([0.08, 0.5, -0.85]) });
  const none = new PS.RangeTest(alike, rng(2));
  assert.ok(none.total === 0 && none.done() && none.target === null && none.tip === null);
  assert.equal(none.update(1, PS.PADDLE_REST), null);
  assert.deepEqual([none.summary().reached, none.summary().total, none.summary().near], [0, 0, null]);
});

test('a range test goes forward and up as often as to the sides', () => {
  const R = PS.PADDLE_REST;
  // Two calibrations made on a real phone. In the second, forward and up turned the phone too much
  // alike to be told apart: they are one reach, to between the two, and there are three to share.
  const APART_CAL = { c: [-0.0197, 0.0468, -0.9987], f: [-0.0319, 0.9978, -0.0582], u: [0.0861, 0.8601, 0.5028],
    l: [-0.8232, 0.1133, 0.5563], r: [0.9912, 0.0726, 0.1109], g: [1.6, 1.6, 1.6] };
  for (const [raw, least] of [[APART_CAL, 2], [REAL_CAL, 1]]) {
    const cal = PS.readCalibration(raw);
    for (let seed = 1; seed <= 200; seed++) {
      const t = new PS.RangeTest(cal, rng(seed)), spots = [];
      while (!t.done()) {
        const at = t.target;
        spots.push(at);
        for (let i = 0; i < 20 && t.target === at; i++) t.update(0.1, at);
      }
      const count = (f) => spots.filter(f).length;
      const far = count((p) => p[2] - R[2] < -0.2), high = count((p) => p[1] - R[1] > 0.15);
      const left = count((p) => p[0] < -0.2), right = count((p) => p[0] > 0.2);
      assert.ok(far >= least && high >= least && left >= 2 && right >= 2,
        `seed ${seed}: ${far} far, ${high} high, ${left} left, ${right} right`);
    }
  }
});

test('a serve is legal wherever it is hit, and as fast as the stroke was', () => {
  for (const y of [0.05, 0.1, 0.15, 0.2, 0.25, 0.3]) {
    for (const z of [-0.15, 0, 0.2, 0.6]) {
      for (const power of [0.06, 0.3, 0.6, 1]) {
        for (const [x, yaw] of [[0, 0], [-0.5, -1], [0.5, 1], [-0.5, 1]]) {
          const p0 = [x, T.H + y, T.L / 2 + z], v = PS.playerServe(p0, power, yaw);
          // Flown in steps of two sizes: a serve that only just clears the net at one would fail at the other.
          for (const step of [PS.STEP, 1 / 170]) {
            const ball = new PS.Ball(), all = [];
            ball.p = p0.slice(); ball.v = v.slice();
            for (let i = 0; i < 900 && !ball.floored && all.length < 2; i++) PS.stepBall(ball, step, all);
            assert.deepEqual(all.map((e) => `${e.type} ${e.side}`), ['bounce player', 'bounce ai'], `from ${p0} power ${power} yaw ${yaw}`);
            // Down from the paddle, not up in a loop (which only a low ball far behind the table needs).
            if (y >= 0.15 && z <= 0.2) assert.ok(v[1] < 0.3, `leaves upwards at ${v[1]} from ${p0} power ${power} yaw ${yaw}`);
          }
        }
      }
    }
  }
  // From where the ball mostly is when it is hit: soft, medium and hard are 3, 4 and 5 m/s.
  const speed = (power) => -PS.playerServe([0, T.H + 0.2, T.L / 2], power, 0)[2];
  assert.ok(near(speed(0.06), 3.2, 0.15) && near(speed(0.3), 4, 0.15) && speed(0.6) > 4.7 && speed(1) > 5, [0.06, 0.3, 0.6, 1].map(speed).join());
  assert.ok(PS.playerServe([0, T.H + 0.2, T.L / 2], 0.5, 0.4)[0] > 0.3, 'it goes the way the face looks');
  // From the side with the face looking outwards too: aimed a little straighter rather than slow.
  for (const [p0, yaw] of [[[-0.3, T.H + 0.23, T.L / 2 + 0.2], -0.5], [[-0.5, T.H + 0.16, T.L / 2 + 0.25], -0.2]]) {
    for (const side of [1, -1]) {
      const from = [p0[0] * side, p0[1], p0[2]], go = (power) => PS.playerServe(from, power, yaw * side);
      assert.ok(-go(0.06)[2] > 2.8 && -go(0.5)[2] > 4 && -go(1)[2] > 4.8, `${from}: ${[0.06, 0.5, 1].map((w) => -go(w)[2])}`);
      assert.ok(go(1)[0] * side < 0, 'still outwards');
    }
  }
});

test('a ball sent straight over the net is no serve', () => {
  const game = tossed(1, PS.PADDLE_REST);
  game._playerServe(0.5);
  game.ball.v = PS.playerShot(game.ball.p, { power: 0.5, yaw: 0, elev: 0, brush: 0 }).v;
  for (let i = 0; i < 120 && game.phase === 'rally'; i++) game.update(1 / 60, held(PS.PADDLE_REST)());
  assert.deepEqual([game.lastPoint.winner, game.lastPoint.reason], ['ai', 'fault']);
});

test('early or late, a tossed ball is hit where it is: never below the table, nor with a jump', () => {
  let hits = 0, early = 0;
  for (const level of PS.LEVEL_ORDER) {
    for (const height of [0.15, 0.25, 0.4]) {
      for (let late = -0.35; late <= 0.15; late += 0.02) {
        const hold = [0, T.H + height, T.L / 2 + 0.25], game = tossed(1, hold);
        game.setLevel(level);
        const at = game.tossTime() / game.level().timeScale + late, where = `${level}, held ${height} up, ${late.toFixed(2)} s late`;
        const move = (i) => ({ pos: [hold[0], hold[1], hold[2] - 0.4 * PS.clamp((i / 60 - at) / 0.25, 0, 1)], q: PS.poseFromAim(0, 0), spin: 0 });
        let was = game.ball.p[1], hit = null;
        for (let i = 0; i < 120 && !hit && (game.toss || i === 0); i++) {
          hit = playOut(game, () => move(i), 1);
          const y = hit ? hit.p[1] : game.ball.p[1];
          // In a frame it falls 7 cm at the most; back to waiting after a miss is another matter.
          if (hit || game.toss) assert.ok(Math.abs(y - was) < 0.075 && y > T.H + 0.03, `${where}: from ${(was - T.H).toFixed(2)} to ${(y - T.H).toFixed(2)} m`);
          was = y;
        }
        if (!hit) continue;
        hits++;
        if (late < -0.2) early++;
        // Off the table top and up in a loop it would look like a serve bouncing twice on this half.
        assert.ok(hit.p[1] >= T.H + 0.149 && game.ball.v[1] < 0.3, `${where}: hit at ${(hit.p[1] - T.H).toFixed(2)} m, going up at ${game.ball.v[1].toFixed(1)} m/s`);
        assert.ok(hit.p[1] <= T.H + 0.3 && (late < -0.2 || hit.power > 0.3), `${where}: hit at ${(hit.p[1] - T.H).toFixed(2)} m, power ${hit.power}`);
        assert.ok(PS.predict(game.ball, 3, (ball, b) => b.length >= 2 && b[0].side === 'player' && b[1].side === 'ai'), 'the serve bounces on each half');
      }
    }
  }
  assert.ok(hits > 100 && early > 10, `${hits} hits, ${early} of them early`);
});

test('a stroke made while the ball is still high counts only if the paddle was swung and stayed near', () => {
  const rest = PS.PADDLE_REST, STRAIGHT = PS.poseFromAim(0, 0);
  // `path(t)`: metres from rest, t seconds before (-) or after the ball is back down; `face(t)`: how the paddle is turned.
  const serve = (path, face) => {
    const game = tossed(1, rest, STRAIGHT), at = game.tossTime() / game.level().timeScale;
    const hit = playOut(game, (i) => ({ pos: v3.add(rest, path(i / 60 - at)), q: face ? face(i / 60 - at) : STRAIGHT, spin: 0 }), 150);
    return hit && { power: hit.power, right: game.ball.v[0] / -game.ball.v[2] };
  };
  const go = (t, from, secs) => PS.clamp((t - from) / secs, 0, 1);
  const early = (t) => 0.35 * (go(t, -0.3, 0.12) - go(t, -0.16, 0.1));
  // Swung a little early and brought back: hit, as hard as that, the way the face looked in the swing.
  const plain = serve((t) => [0, 0.15 * go(t, -0.6, 0.1), -early(t)]);
  assert.ok(plain && plain.power > 0.4, JSON.stringify(plain));
  const turnedLater = serve((t) => [0, 0.15 * go(t, -0.6, 0.1), -early(t)], (t) => PS.poseFromAim(go(t, -0.16, 0.05), 0));
  assert.ok(turnedLater && Math.abs(turnedLater.right - plain.right) < 0.05, `${JSON.stringify(plain)} and ${JSON.stringify(turnedLater)}`);
  // Swung early and taken well away: a miss.
  assert.equal(serve((t) => [0.55 * go(t, -0.16, 0.1), 0.15 * go(t, -0.6, 0.1), -early(t)]), null);
  // Moved gently towards the high ball, then really swung as it comes down: the swing counts.
  for (const [up, forward, from, secs] of [[0.35, 0.1, -0.5, 0.3], [0.35, 0.15, -0.45, 0.35], [0.3, 0.2, -0.45, 0.35]]) {
    const raised = serve((t) => [0, up * (go(t, from, secs) - go(t, -0.08, 0.12)), -forward * go(t, from, secs) - 0.3 * go(t, -0.02, 0.12)]);
    assert.ok(raised && raised.power > 0.5, `raised ${up} m, then swung: ${JSON.stringify(raised)}`);
  }
});

test('where the ball waits and the bot plays to does not follow the paddle during a toss', () => {
  const rest = PS.PADDLE_REST, game = tossed(1, rest), before = game.player.home.slice();
  playOut(game, held(v3.add(rest, [0.3, 0.3, 0.3])), 40);
  assert.ok(game.toss);
  assert.deepEqual(game.player.home, before);
});

test('a paddle held where the toss comes down serves nothing', () => {
  const hold = PS.PADDLE_REST, game = serving(3);
  playOut(game, held(hold), 120);
  // Flicked 15 cm forward, which tosses the ball, and kept there.
  const kept = (i) => ({ pos: [hold[0], hold[1], hold[2] - 0.15 * Math.min(1, i / 6)], q: UP, spin: 0 });
  let toss = false;
  for (let i = 0; i < 90; i++) { assert.equal(playOut(game, () => kept(i), 1), null, `frame ${i}`); toss = toss || !!game.toss; }
  assert.ok(toss && !game.toss && game.phase === 'serve');
});

test('a tossed ball is hit by turning the paddle through it, not only by a push of the hand', () => {
  // The hand hardly moves (vel is zero) and the paddle crosses the 25 cm to the ball on screen.
  const serve = (secs, dir) => {
    const rest = PS.PADDLE_REST.slice(), game = tossed(1, rest), at = game.tossTime() / game.level().timeScale - secs / 2;
    const hit = playOut(game, (i) => ({ pos: v3.add(rest, v3.scale(dir, 0.35 * PS.clamp((i / 60 - at) / secs, 0, 1))), q: UP, vel: [0, 0, 0], spin: 0, jumps: 0 }), 120);
    return hit && hit.power;
  };
  const quick = serve(0.2, [0, 0, -1]), slow = serve(0.6, [0, 0, -1]);
  assert.ok(quick > 0.4 && slow > 0 && slow < quick, `${quick} ${slow}`);
  assert.equal(serve(0.2, [0, 0, 1]), null, 'pulled away from the ball');
});

test('coming back to ready from a reach does not serve, whichever way it leads', () => {
  const R = PS.PADDLE_REST;
  for (const from of [[-0.9, R[1], R[2]], [0.9, R[1], R[2]], [0, R[1] + 0.5, R[2]], [0, R[1], T.L / 2 - 0.3], [0.7, R[1] - 0.2, R[2]]]) {
    for (const secs of [0.2, 0.4, 0.8]) {
      const game = new PS.Game({ rng: rng(1) });
      game.startMatch();
      for (let i = 0; i < 60 * (secs + 4); i++) {
        game.update(1 / 60, { pos: v3.lerp(from, R, PS.clamp((i / 60 - 2) / secs, 0, 1)), q: UP, vel: [0, 0, 0], spin: 0, jumps: 0 });
        assert.ok(!game.events.some((e) => e.type === 'paddle'), `from ${from} in ${secs} s`);
        game.events.length = 0;
      }
    }
  }
});

test('samples held up by the network do not make a slow turn a hard serve', () => {
  // The same turn of the phone, its samples arriving on time and then all at once.
  const serve = (late) => {
    const c = calibrated(), game = new PS.Game({ rng: rng(1) });
    const pose = (t) => turned(pitched(FLAT, REACH.c.pitch + (REACH.u.pitch - REACH.c.pitch) * PS.clamp((t - 2000) / 1500, 0, 1)), 0);
    game.startMatch();
    let sent = 0, fastest = 0;
    for (let now = 0; now < 4000; now += 1000 / 60) {
      if (!(late && now > 2300 && now < 2700)) for (; sent <= now; sent += 10) sense(c, sent, pose(sent));
      game.update(1 / 60, c.control(now));
      fastest = Math.max(fastest, v3.len(game.player.shown));
    }
    return fastest;
  };
  const onTime = serve(false), late = serve(true);
  assert.ok(onTime > 0.1 && late < onTime * 1.2, `${onTime} m/s on time, ${late} m/s late`);
});

test('a return with the face turned aside stays on the table, unless it is turned well away', () => {
  const lands = (x, deg, power) => {
    const p0 = [x, T.H + 0.25, T.L / 2 + 0.2], first = fly(p0, PS.playerShot(p0, { power, yaw: deg / 57.3, elev: 0, brush: 0 }).v)[0];
    return first.type === 'bounce' && first.side === 'ai' ? first.x : null;
  };
  for (const x of [-0.5, 0, 0.5]) {
    for (const power of [0.1, 0.5, 1]) {
      for (let deg = -60; deg <= 60; deg += 5) assert.notEqual(lands(x, deg, power), null, `from ${x}, face ${deg} degrees, power ${power}`);
      assert.ok(lands(x, 45, power) > lands(x, -45, power) + 0.8, 'it still goes the way the face looks');
      assert.equal(lands(x, 85, power), null);
      assert.equal(lands(x, -85, power), null);
    }
  }
});

test('the bot returns a serve to where the player waits, not to where the stroke ended', () => {
  const off = [];
  for (let seed = 1; seed <= 60; seed++) {
    const rest = PS.PADDLE_REST, game = serving(seed);
    game.setLevel('easy');
    playOut(game, held(rest), 120);
    game._tossBall();
    game._playerServe(0.7);
    // The stroke carries the paddle up and to the right, and it is back half a second later.
    const out = (i) => ({ pos: v3.add(rest, v3.scale([0.4, 0.4, -0.3], Math.min(PS.clamp(i / 6, 0, 1), PS.clamp(3 - i / 15, 0, 1)))), q: UP, spin: 0 });
    let best = null;
    for (let i = 0; i < 240 && game.phase === 'rally'; i++) {
      game.update(1 / 60, out(i));
      if (!game.rally || game.rally.lastHitter !== 'ai') continue;
      const gap = v3.sub(game.ball.p, rest);
      if (game.playerCanHit() && (!best || v3.len(gap) < v3.len(best))) best = gap;
      if (game.events.filter((e) => e.type === 'paddle').length > 2) break;
    }
    if (best) off.push(best);
  }
  const mean = (k) => off.reduce((sum, o) => sum + o[k], 0) / off.length;
  assert.ok(off.length > 30 && Math.abs(mean(0)) < 0.05 && Math.abs(mean(1)) < 0.1, `${off.length} returns, on average ${mean(0).toFixed(2)} m aside and ${mean(1).toFixed(2)} m above the paddle`);
});

test('leaving the paddle alone loses the point', () => {
  const game = new PS.Game({ rng: rng(3) });
  game.startMatch();
  game.server = 'ai';
  game.beginServe();
  for (let i = 0; i < 60 * 8 && game.phase !== 'point'; i++) game.update(1 / 60, null);
  assert.equal(game.phase, 'point');
  assert.deepEqual(game.score, { player: 0, ai: 1 });
  assert.ok(['miss', 'double'].includes(game.lastPoint.reason), game.lastPoint.reason);
});
