// Run with: node --test tests/web/
// Two players with a phone each: the host that gives each a round of their own, side by side or in
// turns, for every game that is for two.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stubContext, inputAt } = require('./stub-canvas.js');

const js = path.join(__dirname, '../../web/js');
for (const f of ['vec.js', 'physics.js', 'games.js', 'menu.js']) require(path.join(js, f));
const PS = globalThis.PS;
for (const f of fs.readdirSync(path.join(js, 'games')).sort()) if (f !== 'tennis.js') require(path.join(js, 'games', f));
const forTwo = PS.GAME_LIST.filter((def) => def.duo);

function player() {
  return {
    input: inputAt(800, 450), here: true, controller: { steady: true, aimed: true, q: [0, 0, 0, 1], tip: [0, 0, -1], omega: [0, 0, 0], accel: [0, 0, 0], heading: 0 },
    quiet: false,
    connected() { return this.here && !this.quiet; }, present() { return this.connected(); }, ready() { return this.connected(); },
  };
}

// The shell, with two phones in the room.
function room() {
  const sent = [], buzzed = [], texts = {}, kept = {};
  const players = [player(), player()];
  return {
    g: stubContext(), players, input: players[0].input, controller: players[0].controller, sent, buzzed, texts, kept, room: {},
    mode: () => 'phone', phoneActive: () => players[0].here, phoneReady: () => players[0].here,
    duo: () => (players.every((p) => p.present()) ? players : null),
    sound: { tone() {}, noise() {}, over() {} },
    buzz(power, who) { buzzed.push(players.indexOf(who)); },
    send(obj, who) { sent.push([players.indexOf(who), obj]); },
    begin() {}, end() {},
    hud: { setText(id, text) { texts[id] = text; }, setFlag() {}, setHidden() {}, toggleClass() { return () => {}; } },
    store: { get: (k) => kept[k] || null, set: (k, v) => { kept[k] = v; } },
  };
}

// A game whose round only counts what it is given.
function counter(duo) {
  return {
    id: 'counter', title: 'Counter', controls: 'Point', action: 'Fire', sides: true, grip: true, countIn: 0.1, duo,
    play(env) {
      return {
        first: env.random(), score: 0, over: false, done: 0, moved: 0, side_: 0,
        update(dt, input) { if (input.fire) this.score++; this.over = !!this.end; },
        draw() {}, motion() { this.moved++; }, side(way) { this.side_ = way; }, turns() { return this.done; },
        buzz: () => env.buzz(1),
      };
    },
  };
}
function run(host, frames, from = 0) {
  for (let i = 1; i <= frames; i++) {
    host.frame(1 / 60, from + i * 1000 / 60);
    for (const p of host.ctx.players) p.input.pressed = false;
  }
  return from + frames * 1000 / 60;
}

test('side by side, each phone plays its own round, and the higher score wins', () => {
  const ctx = room(), host = new PS.Arcade(counter('split'), ctx);
  assert.equal(host.rounds.length, 2);
  assert.equal(host.rounds[0].first, host.rounds[1].first, 'both start out with the same');
  let now = run(host, 10);
  ctx.players[1].input.fire = true;
  now = run(host, 5, now);
  assert.deepEqual(host.rounds.map((r) => r.score), [0, 5]);
  host.onMotion({ ts: 10 }, now, ctx.players[1]);
  assert.deepEqual(host.rounds.map((r) => r.moved), [0, 1]);
  host.rounds[0].buzz();
  assert.deepEqual(ctx.buzzed, [0]);
  assert.equal(host.state(ctx.players[0]).sub, 'Player 2: 5');
  assert.equal(host.state(ctx.players[1]).score, '5');

  // One is out: the other plays on.
  host.rounds[0].end = true;
  now = run(host, 5, now);
  assert.ok(host.rounds[0].over);
  assert.equal(host.rounds[1].score, 10);
  assert.equal(host.ended(), false);
  host.rounds[1].end = true;
  now = run(host, 1, now);
  assert.ok(host.ended());
  assert.match(host.banner(now).title, /Player 2 wins/);
  assert.deepEqual(ctx.sent, [[0, { t: 'point', won: false }], [1, { t: 'point', won: true }]]);
  assert.deepEqual(ctx.kept, {}, 'no best score out of a game for two');
  // Either of them can call for the next.
  now = run(host, 90, now);
  ctx.players[1].input.pressed = true;
  run(host, 1, now);
  assert.equal(host.ended(), false);
});

test('in turns, only the one who is on plays', () => {
  const ctx = room(), host = new PS.Arcade(counter('turns'), ctx);
  let now = run(host, 10);
  ctx.players[0].input.fire = ctx.players[1].input.fire = true;
  now = run(host, 3, now);
  assert.deepEqual(host.rounds.map((r) => r.score), [3, 0]);
  for (const p of ctx.players) { host.onMotion({ ts: 10 }, now, p); host.onCommand({ c: 'side', v: '1' }, now, p); }
  assert.deepEqual(host.rounds.map((r) => r.moved), [1, 0]);
  assert.deepEqual(host.rounds.map((r) => r.side_), [1, 0]);
  assert.deepEqual(ctx.players.map((p) => host.state(p).sides), [true, false]);
  assert.deepEqual(ctx.players.map((p) => host.state(p).grip), [true, false]);
  assert.match(host.state(ctx.players[1]).hint, /You are next/);

  host.rounds[0].done = 1;
  now = run(host, 1, now);
  assert.equal(host.on, 1);
  assert.equal(host.rounds[0].side_, 0, 'what the first still held is let go of');
  assert.match(host.banner(now).title, /Player 2/);
  host.rounds[1].end = true;
  now = run(host, 1, now);
  assert.equal(host.on, 0);
  // The other is through: whoever is left has all the turns there are.
  host.rounds[0].done = 2;
  now = run(host, 2, now);
  assert.equal(host.on, 0);
});

test('a player who has gone is waited for, and a new round is for whoever is left', () => {
  const ctx = room(), host = new PS.Arcade(counter('split'), ctx);
  let now = run(host, 10);
  ctx.players[1].here = false;
  ctx.players[0].input.fire = true;
  now = run(host, 5, now);
  assert.equal(host.rounds[0].score, 0);
  assert.match(host.banner(now).title, /Player 2 has gone/);
  host.onCommand({ c: 'restart' }, now, ctx.players[0]);
  assert.equal(host.rounds.length, 1);
  assert.equal(host.duo, null);
  run(host, 20, now);
  assert.ok(host.round.score > 0);
});

test('a game for one stays one with two phones in the room', () => {
  const host = new PS.Arcade(counter(undefined), room());
  assert.equal(host.duo, null);
  assert.equal(host.rounds.length, 1);
});

for (const def of forTwo.filter((d) => d.duo === 'split')) {
  test(`${def.title}: two rounds side by side do not get in each other's way`, () => {
    const ctx = room(), host = new PS.Arcade(def, ctx);
    let now = 0;
    for (let i = 0; i < 40 * 60 && !host.ended(); i++) {
      now += 1000 / 60;
      host.rounds.forEach((round, k) => {
        // The first plays as the demo does; the second points at a corner and does nothing.
        const want = k === 0 && !round.over ? round.auto() : { px: 100, py: 800, fire: false };
        Object.assign(ctx.players[k].input, inputAt(want.px, want.py), { fire: want.fire });
      });
      host.frame(1 / 60, now);
    }
    assert.ok(host.rounds[0].score > host.rounds[1].score || host.rounds[1].over, host.rounds.map((r) => r.score).join(' : '));
    assert.ok(host.rounds[0].score > 0);
  });
}

test('Bowling: a frame each, ten times over', () => {
  const ctx = room(), host = new PS.Arcade(PS.GAMES.bowling, ctx);
  const order = [];
  let now = 0;
  for (let i = 0; i < 30 * 60 * 60 && !host.ended(); i++) {
    now += 1000 / 60;
    const want = host.round.auto();
    Object.assign(ctx.players[host.on].input, inputAt(want.px, want.py), { fire: want.fire });
    ctx.players[1 - host.on].input.fire = false;
    if (order[order.length - 1] !== host.on) order.push(host.on);
    host.frame(1 / 60, now);
  }
  assert.ok(host.ended(), 'both games came to an end');
  assert.deepEqual(order, Array.from({ length: 20 }, (_, i) => i % 2));
  for (const round of host.rounds) assert.ok(round.lane().card.over && round.score > 0);
});

test('a locked phone, still linked but giving no motion, is not taken into a new round', () => {
  const ctx = room(), host = new PS.Arcade(counter('split'), ctx);
  const now = run(host, 10);
  ctx.players[1].quiet = true;
  run(host, 1, now);
  assert.match(host.banner(now).title, /Player 2 has gone/);
  host.onCommand({ c: 'restart' }, now, ctx.players[0]);
  assert.equal(host.duo, null);
});
