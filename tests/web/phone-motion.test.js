// Run with: node --test tests/web/
// What a phone's browser tells of its motion, made into what the app would have sent.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'physics.js', 'calibrate.js', 'controller.js', 'games.js']) require(path.join(js, f));
require(path.join(__dirname, '../../online/public/js/motion.js'));
const PS = globalThis.PS;
const { quat, v3 } = PS;
const near = (a, b, eps) => a.every((x, i) => Math.abs(x - b[i]) <= eps);
const axes = ([x, y, z]) => ({ x, y, z });
const DEG = 180 / Math.PI;

test('the angles of a browser turn the phone as the rotation matrix of the standard does', () => {
  const [a, b, g] = [130, 25, -40].map((d) => d / DEG);
  const q = PS.quatOfAngles(130, 25, -40), c = Math.cos, s = Math.sin;
  assert.ok(near(quat.rotate(q, [1, 0, 0]), [c(a) * c(g) - s(a) * s(b) * s(g), c(g) * s(a) + c(a) * s(b) * s(g), -c(b) * s(g)], 1e-9));
  assert.ok(near(quat.rotate(q, [0, 1, 0]), [-c(b) * s(a), c(a) * c(b), s(b)], 1e-9));
});

test('Recenter takes the heading that the page takes away again, and none from a phone held upright', () => {
  for (const alpha of [0, 77, 200, 345]) {
    const q = PS.quatOfAngles(alpha, 12, 5), heading = PS.phoneHeading(q);
    assert.ok(Math.abs(heading - PS.headingOf(q)) < 1e-9);
    const c = new PS.Controller();
    c.onMotion(JSON.parse(PS.motionText({ ts: 5, q, g: null, a: null }, heading)), 5);
    assert.ok(c.aimed);
    const at = PS.pointAt(c.tip);
    assert.ok(Math.abs(at.x) < 0.001 && at.y > 0.5, JSON.stringify(at));
  }
  assert.equal(PS.phoneHeading(PS.quatOfAngles(20, 88, 0)), null);
});

// A phone that turns about its own axes at `rate` (rad/s) while it is pushed along x, as a browser
// tells it whose accelerations are the other way round (sign -1), or whose rates are named another way.
function samplesOf({ sign, zxy }) {
  const got = [], motion = new PS.PhoneMotion((s) => got.push(s)), rate = [0.4, -0.9, 1.6], push = [3, 0, 0];
  let q = PS.quatOfAngles(40, 10, 0);
  for (let i = 0; i < 90; i++) {
    const step = v3.scale(rate, 1 / 60), n = v3.len(step);
    q = quat.normalize(quat.mul(q, quat.fromAxisAngle(v3.scale(step, 1 / n), n)));
    // The angles of the standard, out of the matrix.
    const x = quat.rotate(q, [1, 0, 0]), y = quat.rotate(q, [0, 1, 0]), z = quat.rotate(q, [0, 0, 1]);
    const flip = z[2] < 0;       // gamma stays within 90 degrees
    const beta = flip ? Math.PI - Math.asin(y[2]) : Math.asin(y[2]);
    const alpha = Math.atan2(-y[0] / Math.cos(beta), y[1] / Math.cos(beta)), gamma = Math.asin(Math.max(-1, Math.min(1, -x[2] / Math.cos(beta))));
    const up = quat.rotate(quat.conj(q), [0, 0, 9.81]);
    const r = v3.scale(rate, DEG), named = zxy ? [r[2], r[0], r[1]] : r;
    motion.onOrientation({ alpha: alpha * DEG, beta: beta * DEG, gamma: gamma * DEG });
    motion.onMotion({
      acceleration: axes(v3.scale(push, sign)), accelerationIncludingGravity: axes(v3.scale(v3.add(push, up), sign)),
      rotationRate: { alpha: named[0], beta: named[1], gamma: named[2] },
    }, 1000 + i * 1000 / 60);
  }
  return { last: got[got.length - 1], q, rate, push };
}

test('whichever way round a browser gives its readings, the samples are the same', () => {
  for (const sign of [1, -1]) {
    for (const zxy of [false, true]) {
      const { last, q, rate, push } = samplesOf({ sign, zxy });
      assert.ok(Math.abs(Math.abs(last.q.reduce((sum, v, i) => sum + v * q[i], 0)) - 1) < 1e-6);
      assert.ok(near(last.g, rate, 1e-6), `${sign} ${zxy}: ${last.g}`);
      assert.ok(near(last.a, push, 1e-6), `${sign} ${zxy}: ${last.a}`);
    }
  }
});

test('a phone without some of the readings still gives what it has', () => {
  const got = [], motion = new PS.PhoneMotion((s) => got.push(s));
  motion.onMotion({ acceleration: null, rotationRate: null }, 0);
  assert.equal(got.length, 0, 'nothing before it is known how the phone is turned');
  motion.onOrientation({ alpha: null, beta: null, gamma: null });
  assert.equal(motion.latest(), null, 'a computer tells of a turn it has no sensor for');
  motion.onOrientation({ alpha: 10, beta: 0, gamma: 0 });
  motion.onMotion({ acceleration: { x: null, y: null, z: null }, rotationRate: null }, 20);
  const sent = JSON.parse(PS.motionText(got[0], null));
  assert.deepEqual(Object.keys(sent), ['t', 'ts', 'q']);
});

test('a swing keeps the hand off the buttons for a moment', () => {
  const motion = new PS.PhoneMotion(() => {});
  motion.onOrientation({ alpha: 0, beta: 0, gamma: 0 });
  motion.onMotion({ acceleration: axes([1, 0, 0]), rotationRate: { alpha: 20, beta: 0, gamma: 0 } }, 1000);
  assert.equal(motion.swungSince(1000), false);
  motion.onMotion({ acceleration: axes([20, 0, 0]), rotationRate: null }, 1100);
  assert.ok(motion.swungSince(1000) && motion.swungSince(1250));
  assert.equal(motion.swungSince(1350), false);
});
