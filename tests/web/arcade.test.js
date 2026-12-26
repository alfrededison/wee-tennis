// Run with: node --test tests/web/
// The game library: registering games, where the phone points, the menu's cards, the host that
// runs an arcade game, and every arcade game played for a while.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stubContext, rng, inputAt } = require('./stub-canvas.js');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'physics.js', 'games.js', 'menu.js']) require(path.join(js, f));
const PS = globalThis.PS;
const { quat, FIELD: F } = PS;

// Every arcade game there is (table tennis runs itself, and needs a page), or only the one named
// in GAME:  GAME=gift-catch node --test tests/web/arcade.test.js
for (const f of fs.readdirSync(path.join(js, 'games')).sort()) {
  if (!f.endsWith('.js') || f === 'tennis.js') continue;
  if (!process.env.GAME || f === process.env.GAME + '.js' || f.startsWith(process.env.GAME + '-')) require(path.join(js, 'games', f));
}
const arcade = PS.GAME_LIST.filter((def) => def.play);

const near = (a, b, eps) => Math.abs(a - b) <= eps;

// A game that counts what the host does with it.
function counter() {
  const made = [];
  const def = {
    id: 'counter', title: 'Counter', controls: 'Point', keys: 'Mouse', action: 'Fire',
    play(env) {
      const round = {
        env, score: 0, lives: 3, over: false, end: false, updates: 0, draws: 0,
        update(dt, input) { this.updates++; if (input.fire) this.score += 10; if (this.end) this.over = true; },
        draw() { this.draws++; },
      };
      made.push(round);
      return round;
    },
  };
  return { def, made };
}

// What the shell gives a game, with nothing behind it.
function fakeCtx(mode) {
  const kept = {}, sent = [], flags = {}, texts = {};
  const ctx = {
    g: stubContext(), input: inputAt(800, 450), kept, sent, flags, texts,
    is: mode, ready: true,
    mode() { return this.is; },
    phoneActive() { return this.is === 'phone' && this.ready; },
    phoneReady() { return this.is === 'phone' && this.ready; },
    controller: { aimed: true },
    sound: { tone() {}, noise() {}, over() {} },
    buzz() {},
    send(obj) { sent.push(obj); },
    begin() {}, end() {},
    hud: {
      setText(id, text) { texts[id] = text; },
      setFlag(id, key, on) { flags[id + ':' + key] = on; },
      setHidden() {}, toggleClass() { return () => {}; },
    },
    store: { get: (k) => (k in kept ? kept[k] : null), set: (k, v) => { kept[k] = v; } },
  };
  return ctx;
}

// Runs the host for `secs` at 60 frames a second, from time `from` (ms). Returns the time after.
function run(host, secs, from) {
  let now = from;
  for (let i = 0; i < Math.round(secs * 60); i++) {
    now += 1000 / 60;
    host.frame(1 / 60, now);
    host.ctx.input.pressed = false;
  }
  return now;
}

test('a game needs a plain id, a title and something to run', () => {
  const before = PS.GAME_LIST.length;
  for (const bad of [null, {}, { id: 'Bad Id', title: 'x', play() {} }, { id: 'menu', title: 'x', play() {} },
    { id: 'ok', play() {} }, { id: 'ok', title: 'x' }]) {
    assert.throws(() => PS.registerGame(bad));
  }
  assert.equal(PS.GAME_LIST.length, before);
  const def = PS.registerGame({ id: 'test-registered', title: 'T', play() {} });
  assert.equal(PS.GAMES['test-registered'], def);
  assert.throws(() => PS.registerGame({ id: 'test-registered', title: 'T', play() {} }), /twice/);
  PS.GAME_LIST.pop();
  delete PS.GAMES['test-registered'];
  // The address's #hash is looked up as it comes: no word of the language's own may name a game.
  for (const word of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) assert.equal(PS.GAMES[word], undefined);
});

test('a phone pointing at the screen points at its middle, and turning it moves the pointer', () => {
  const tipAt = (yaw, pitch) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  assert.deepEqual(PS.pointAt([0, 0, -1]), { x: 0, y: 0 });
  const right = PS.pointAt(tipAt(0.25, 0)), up = PS.pointAt(tipAt(0, 0.16));
  assert.ok(near(right.x, 0.5, 0.01) && near(right.y, 0, 1e-9), JSON.stringify(right));
  assert.ok(near(up.y, 0.5, 0.01) && near(up.x, 0, 1e-9), JSON.stringify(up));
  // Turned well past the edge of the screen, or even away from it, the pointer waits at the edge.
  assert.equal(PS.pointAt(tipAt(1.2, 0)).x, 1);
  assert.equal(PS.pointAt(tipAt(-2.8, 0)).x, -1);
  assert.equal(PS.pointAt(tipAt(0, -1.2)).y, -1);
  // The Pointer reach setting: the same turn goes further.
  PS.TUNING.pointer = 2;
  assert.ok(near(PS.pointAt(tipAt(0.125, 0)).x, 0.5, 0.01));
  PS.TUNING.pointer = 1;
});

test('twisting the phone like a steering wheel is its roll', () => {
  const twisted = (angle) => quat.fromAxisAngle([0, 0, -1], angle);     // about the way it points
  // Lying flat, top edge at the screen: the game frame's own axes are not the phone's, so turn
  // the phone into that pose first (its screen up, its top edge along -z).
  const flat = quat.fromAxisAngle([1, 0, 0], -Math.PI / 2);
  assert.ok(near(PS.rollOf(flat), 0, 1e-9));
  assert.ok(near(PS.rollOf(quat.mul(twisted(0.3), flat)), 0.5, 0.01));
  assert.ok(near(PS.rollOf(quat.mul(twisted(-0.3), flat)), -0.5, 0.01));
  assert.equal(PS.rollOf(quat.mul(twisted(1.5), flat)), 1);
  // Pointing left or right at the same time changes nothing about the twist.
  const turned = quat.fromAxisAngle([0, 1, 0], 0.4);
  assert.ok(near(PS.rollOf(quat.mul(turned, quat.mul(twisted(0.3), flat))), 0.5, 0.01));
  // Pointing straight up there is no twist to speak of.
  assert.equal(PS.rollOf(quat.identity()), 0);
});

test('the menu has room for every game, none over another', () => {
  for (let n = 1; n <= 12; n++) {
    const boxes = PS.menuLayout(n);
    assert.equal(boxes.length, n);
    boxes.forEach((b, i) => {
      assert.ok(b.x >= 0 && b.y >= 200 && b.x + b.w <= F.W && b.y + b.h <= F.H && b.w > 150 && b.h > 150, `${n}: card ${i}`);
      for (const o of boxes.slice(i + 1)) {
        const apart = o.x >= b.x + b.w || b.x >= o.x + o.w || o.y >= b.y + b.h || b.y >= o.y + o.h;
        assert.ok(apart, `${n}: cards overlap`);
      }
    });
  }
});

test('the menu opens the card the pointer is on when the button is pressed', () => {
  const ctx = fakeCtx('phone'), opened = [];
  ctx.launch = (id, byHand) => opened.push([id, byHand]);
  ctx.input.pointing = true;
  const menu = new PS.Menu(ctx);
  menu.list = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }];
  menu.boxes = PS.menuLayout(3);
  const b = menu.boxes[2];
  Object.assign(ctx.input, inputAt(b.x + b.w / 2, b.y + b.h / 2));
  menu.frame(1 / 60, 1000);
  assert.equal(menu.sel, 2);
  assert.deepEqual(opened, []);
  Object.assign(ctx.input, { pressed: true, by: 'phone' });
  menu.frame(1 / 60, 1016);
  assert.deepEqual(opened, [['c', false]]);
  // A click is taken where it lands, not where the pointer last chose.
  ctx.input.pressed = false;
  menu.onMouseDown({}, menu.boxes[0].x + 5, menu.boxes[0].y + 5);
  menu.onMouseDown({}, 5, 5);
  assert.deepEqual(opened, [['c', false], ['a', true]]);
  // The arrow keys and Enter, with no pointer at all.
  ctx.input.pointing = false;
  menu.sel = 0;
  menu.onKey({ key: 'ArrowRight' }, true);
  menu.onKey({ key: 'ArrowLeft' }, true);
  menu.onKey({ key: 'ArrowLeft' }, true);
  menu.onKey({ key: 'ArrowRight' }, true);
  menu.onKey({ key: 'Enter' }, true);
  assert.deepEqual(opened[2], ['b', true]);
});

test('an arcade round counts in, plays, pauses and ends, and the best score is kept', () => {
  const { def, made } = counter(), ctx = fakeCtx('keys');
  PS.Arcade.level = 'normal';
  const host = new PS.Arcade(def, ctx);
  assert.equal(ctx.flags['arcade:hidden'], false);
  let now = run(host, 1.5, 0);
  assert.equal(made[0].updates, 0, 'the round started before the count in was over');
  assert.match(host.banner(now).title, /Counter · 2/);
  assert.equal(host.state().phase, 'ready');
  now = run(host, 2, now);
  assert.ok(made[0].updates > 20 && made[0].draws > 200);
  assert.equal(host.banner(now), null);
  assert.equal(host.state().phase, 'play');

  ctx.input.fire = true;
  now = run(host, 0.1, now);
  ctx.input.fire = false;
  const score = made[0].score;
  assert.ok(score > 0);
  assert.equal(ctx.texts['arcade-score'], String(score));
  assert.equal(ctx.texts['arcade-lives'], '\u2665\u2665\u2665');

  host.onCommand({ c: 'pause' }, now);
  const at = made[0].updates;
  now = run(host, 0.5, now);
  assert.equal(made[0].updates, at);
  assert.equal(host.banner(now).title, 'Paused');
  host.onCommand({ c: 'pause' }, now);
  now = run(host, 0.1, now);
  assert.ok(made[0].updates > at);

  made[0].end = true;
  now = run(host, 0.1, now);
  assert.equal(host.state().phase, 'over');
  assert.equal(host.banner(now).title, 'New best!');
  assert.equal(ctx.kept['best.counter.normal'], String(score));
  // A press straight away is the one that was meant for the game; a later one starts the next round.
  ctx.input.pressed = true;
  now = run(host, 0.1, now);
  assert.equal(made.length, 1);
  now = run(host, 1.5, now);
  ctx.input.pressed = true;
  now = run(host, 0.1, now);
  assert.equal(made.length, 2);
  assert.equal(host.state().sub, 'Best ' + score);
  host.destroy();
  assert.equal(ctx.flags['arcade:hidden'], true);
});

test('an arcade round waits for the phone, and a new level is a new round', () => {
  const { def, made } = counter(), ctx = fakeCtx('phone');
  PS.Arcade.level = 'normal';
  const host = new PS.Arcade(def, ctx);
  let now = run(host, 4, 0);
  const at = made[0].updates;
  assert.ok(at > 0);
  ctx.ready = false;                        // the phone has gone quiet
  now = run(host, 1, now);
  assert.equal(made[0].updates, at);
  assert.equal(host.banner(now).title, 'Phone disconnected');
  ctx.ready = true;
  now = run(host, 0.5, now);
  assert.ok(made[0].updates > at);

  host.onCommand({ c: 'level', v: 'hard' }, now);
  assert.equal(made.length, 2);
  assert.equal(made[1].env.level, 'hard');
  assert.equal(made[1].env.pick(1, 2, 3), 3);
  assert.equal(host.state().level, 'hard');
  host.onCommand({ c: 'level', v: 'impossible' }, now);
  assert.equal(made.length, 2);
  // The end of a round is told to the phone, which buzzes.
  now = run(host, 4, now);
  made[1].end = true;
  run(host, 0.1, now);
  assert.deepEqual(ctx.sent, [{ t: 'point', won: false }]);
  PS.Arcade.level = 'normal';
});

test('a round that asks for it gets the phone\'s motion, sample by sample', () => {
  const got = [];
  const def = {
    id: 'mover', title: 'Mover', controls: 'Move', keys: 'Mouse', grip: true, countIn: 5,
    play() { return { score: 0, over: false, update() { if (this.end) this.over = true; }, draw() {}, motion(s, counting) { got.push([s, counting]); } }; },
  };
  const ctx = fakeCtx('phone');
  Object.assign(ctx.controller, { steady: true, q: quat.fromAxisAngle([1, 0, 0], -Math.PI / 2), tip: [0, 0, -1], omega: [0, 0, 2], accel: [1, 2, 3] });
  PS.Arcade.level = 'normal';
  const host = new PS.Arcade(def, ctx);
  host.onMotion({ ts: 1000 });
  host.onMotion({ ts: 1010 });
  assert.equal(got.length, 2);
  assert.deepEqual([got[0][0].dt, got[0][1]], [0, true], 'nothing is known of the time before the first sample');
  assert.ok(near(got[1][0].dt, 0.01, 1e-9) && near(got[1][0].t, 1.01, 1e-9));
  assert.deepEqual(got[1][0].accel, [1, 2, 3]);
  assert.deepEqual(got[1][0].omega, [0, 0, 2]);
  assert.ok(near(got[1][0].face[1], 1, 1e-9), 'a phone lying flat looks up');
  // A count in as long as the game asked for; a gripping hand presses nothing from its start.
  let now = run(host, 4, 0);
  assert.equal(host.state().phase, 'ready');
  assert.equal(host.state().grip, true);
  now = run(host, 1.5, now);
  assert.equal(host.state().phase, 'play');
  host.onMotion({ ts: 1020 });
  assert.equal(got[2][1], false);
  // Paused, the round hears nothing, the phone takes every touch again, and what comes after the
  // pause does not follow on from what came before it.
  host.onCommand({ c: 'pause' }, now);
  host.onMotion({ ts: 1030 });
  assert.equal(got.length, 3);
  assert.equal(host.state().grip, false);
  host.onCommand({ c: 'pause' }, now);
  host.onMotion({ ts: 5000 });
  host.onMotion({ ts: 5010 });
  assert.deepEqual([got[3][0].dt, near(got[4][0].dt, 0.01, 1e-9)], [0, true]);
  // Nor does a sample that follows a gap in the stream, or a Recenter.
  ctx.controller.steady = false;
  host.onMotion({ ts: 5020 });
  assert.equal(got[5][0].dt, 0);
  ctx.controller.steady = true;
  // A phone that has to be aimed first.
  ctx.ready = false;
  host.onMotion({ ts: 5030 });
  assert.equal(got.length, 6);
  ctx.ready = true;
  // Over, the round hears no more.
  host.round.end = true;
  now = run(host, 0.1, now);
  host.onMotion({ ts: 5040 });
  assert.equal(got.length, 6);
  assert.equal(host.state().grip, false);
  // A game that is pointed at the screen takes every touch.
  const plain = new PS.Arcade(counter().def, fakeCtx('phone'));
  run(plain, 4, 0);
  assert.deepEqual([plain.state().grip, plain.state().sides], [false, false]);
});

test('the side buttons reach a round that wants them, and are let go of in a pause', () => {
  const got = [];
  const def = { id: 'sider', title: 'Sider', sides: true, play: () => ({ score: 0, over: false, update() {}, draw() {}, side(way) { got.push(way); } }) };
  const host = new PS.Arcade(def, fakeCtx('phone'));
  assert.equal(host.state().sides, true);
  for (const v of ['-1', '0', '1']) host.onCommand({ c: 'side', v }, 0);
  host.onCommand({ c: 'pause' }, 0);
  host.onCommand({ c: 'side', v: '1' }, 0);
  host.onCommand({ c: 'pause' }, 0);
  for (const v of ['5', 1, undefined, 'x']) host.onCommand({ c: 'side', v }, 0);
  assert.deepEqual(got, [-1, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
  // A game without a use for them is not troubled.
  new PS.Arcade(counter().def, fakeCtx('phone')).onCommand({ c: 'side', v: '1' }, 0);
});

test('a made-up hand reports what a phone would', () => {
  const { Hand, turned, ease } = require('./hand.js');
  const flat = turned([0, 0, -1], [0, 1, 0]);
  assert.ok(near(quat.rotate(flat, [0, 1, 0])[2], -1, 1e-9) && near(quat.rotate(flat, [0, 0, 1])[1], 1, 1e-9));
  // A hand that goes 0.4 m towards the screen in 0.3 s, the phone upright and facing the player.
  const hand = new Hand({ bias: [0.2, -0.1, 0.15] });
  const still = () => ({ q: turned([0, 1, 0], [0, 0, 1]), p: [0, 0, 0] });
  const seen = [];
  hand.play(null, still, 1, { each: (s) => seen.push(s) });
  assert.ok(PS.v3.len(seen[seen.length - 1].accel) < 0.05, 'the error of a phone at rest is learnt, and taken off');
  let v = 0, fastest = 0;
  hand.play(null, (t) => ({ q: turned([0, 1, 0], [0, 0, 1]), p: [0, 0, -0.4 * ease(t / 0.3)] }), 0.3, {
    each: (s) => { v += s.accel[2] * s.dt; fastest = Math.min(fastest, v); assert.ok(near(s.dt, 0.01, 1e-9)); },
  });
  assert.ok(near(fastest, -1.875 * 0.4 / 0.3, 0.15), `the hand was going ${fastest} m/s at its fastest`);
  assert.ok(Math.abs(v) < 0.15, 'and had stopped at the end');
  // A phone turned about the way to the screen, 2 rad/s.
  const spun = [];
  hand.play(null, (t) => ({ q: quat.mul(quat.fromAxisAngle([0, 0, -1], 2 * t), flat), p: [0, 0, 0] }), 0.2, { each: (s) => spun.push(s) });
  assert.ok(near(spun[10].omega[2], -2, 0.01) && near(spun[10].omega[0], 0, 0.01), JSON.stringify(spun[10].omega));
});

test('nobody has two games of one name, and each says how it is played', () => {
  for (const def of arcade) {
    assert.ok(def.title.length <= 20 && def.blurb && def.blurb.length <= 70, def.id);
    assert.ok(def.controls && def.keys && typeof def.art === 'function', def.id);
    assert.ok(def.action === undefined || (typeof def.action === 'string' && def.action.length <= 12), def.id);
  }
});

// Every arcade game, at every level: played for three minutes by a hand that wanders and by the
// game's own idea of a player, it never throws, never draws nonsense and keeps a sane score.
for (const def of arcade) {
  test(`${def.id}: a card that draws, and rounds that play out`, () => {
    const g = stubContext();
    def.art(g, 340, 180, 1.5);
    assert.ok(Object.keys(g.calls).length > 0, 'the card has no picture');

    for (const level of PS.ARCADE_LEVELS) {
      for (const player of ['wanderer', 'auto']) {
        const random = rng(7 + level.length);
        let round = def.play(PS.arcadeEnv(level, { random }));
        assert.equal(round.over, false);
        assert.equal(round.score, 0);
        let t = 0, rounds = 0, best = 0, wasFire = false;
        for (let i = 0; i < 180 * 60; i++) {
          t += 1 / 60;
          let px = 800 + 760 * Math.sin(t * 1.3) * Math.cos(t * 0.31), py = 450 + 420 * Math.sin(t * 0.9 + 1);
          let fire = Math.sin(t * 5) > -0.5;
          if (player === 'auto' && round.auto) {
            const want = round.auto();
            assert.ok(Number.isFinite(want.px) && Number.isFinite(want.py), 'auto() pointed nowhere');
            px = want.px; py = want.py; fire = !!want.fire;
          }
          round.update(1 / 60, inputAt(px, py, { roll: Math.sin(t * 0.7), fire, pressed: fire && !wasFire }));
          wasFire = fire;
          assert.ok(Number.isFinite(round.score) && round.score >= 0, `score ${round.score} after ${t.toFixed(1)} s`);
          if (i % 30 === 0) {
            const d = stubContext();
            round.draw(d, t);
            assert.ok(Object.keys(d.calls).length > 0, 'nothing was drawn');
            if (round.status) assert.equal(typeof round.status(), 'string');
          }
          if (round.over) {
            best = Math.max(best, round.score);
            rounds++;
            round = def.play(PS.arcadeEnv(level, { random }));
          }
        }
        best = Math.max(best, round.score);
        assert.ok(best > 0, `${level}, ${player}: three minutes without a point`);
        if (player === 'wanderer') assert.ok(rounds < 120, `${level}: a round lasts under two seconds`);
      }
    }
  });
}
