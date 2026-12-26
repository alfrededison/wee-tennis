// Run with: node --test tests/web/fruit-slash.test.js
// Fruit Slash: what the blade cuts and what it does not, what costs a life, combos, the star
// fruit, how the round gets harder, how the levels differ, the demo's player, what a hand does
// without meaning to (trembling, a short slow stroke, moving during a pause), and the picture once
// the round is over.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { stubContext, rng, inputAt } = require('./stub-canvas.js');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'physics.js', 'games.js', 'menu.js', 'games/fruit-slash.js']) require(path.join(js, f));
const PS = globalThis.PS;
const def = PS.GAMES['fruit-slash'];

const DT = 1 / 60, W = 1600, H = 900;
const CORNERS = [[0, 0], [W, 0], [0, H], [W, H]];
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function segDist(c, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(a[0] + dx * t - c[0], a[1] + dy * t - c[1]);
}

// A round with a hand on it: the hand remembers where the pointer is, and what the game said.
function start(level, seed) {
  const heard = { tones: 0, noises: 0, buzzes: [] };
  const round = def.play(PS.arcadeEnv(level, {
    random: rng(seed),
    sound: { tone() { heard.tones++; }, noise() { heard.noises++; } },
    buzz(power) { heard.buzzes.push(power); },
  }));
  const hand = {
    round, heard, at: [800, 880], t: 0,
    // One update with the pointer at (x, y): from where it was, that is a sweep.
    to(x, y) {
      this.at = [Math.max(0, Math.min(W, x)), Math.max(0, Math.min(H, y))];
      round.update(DT, inputAt(this.at[0], this.at[1]));
      this.t += DT;
    },
    hold(secs) {
      for (let i = 0; i < Math.round(secs * 60) && !round.over; i++) this.to(this.at[0], this.at[1]);
    },
    // Puts the pointer at (x, y) without sweeping there: by leaps of more than half the field,
    // through the corners, which the game takes for glitches.
    jump(x, y) {
      const goal = [x, y];
      if (far(this.at, goal) <= 800) {
        const out = CORNERS.find((c) => far(c, this.at) > 800), back = CORNERS.find((c) => far(c, goal) > 800);
        this.to(out[0], out[1]);
        if (back !== out) this.to(back[0], back[1]);
      }
      this.to(x, y);
    },
    thing(id) { return round.things().find((o) => o.id === id); },
    // Holds still until something in the air fits; undefined if nothing does in `secs`.
    wait(fits, secs) {
      for (let i = 0; i < secs * 60 && !round.over; i++) {
        const found = round.things().find(fits);
        if (found) return found;
        this.to(this.at[0], this.at[1]);
      }
      return undefined;
    },
    // A quick stroke from the left of the thing to the right of it.
    cut(id) {
      let o = this.thing(id);
      this.jump(o.x - o.r - 90, o.y);
      o = this.thing(id);
      this.to(o.x + o.r + 90, o.y);
    },
  };
  round.update(DT, inputAt(hand.at[0], hand.at[1]));
  return hand;
}

const fruit = (o) => !o.bad && !o.star;
// Near the top of its arc, in the middle of the field.
const ripe = (o) => o.y > 200 && o.y < 620 && Math.abs(o.vy) < 220;

test('a quick sweep through a fruit cuts it and scores; a slow pointer on it does not', () => {
  const hand = start('normal', 3), round = hand.round;
  assert.equal(round.score, 0);
  assert.equal(round.status(), '0 fruit');
  const f = hand.wait((o) => fruit(o) && ripe(o), 10);
  assert.ok(f, 'no fruit came up');

  // The pointer lands on the fruit and trembles there: 360 units a second is no stroke.
  hand.jump(f.x, f.y);
  for (let i = 0; i < 12; i++) hand.to(f.x + (i % 2 ? 3 : -3), f.y);
  assert.ok(hand.thing(f.id), 'a pointer resting on the fruit cut it');
  assert.equal(round.score, 0);

  const buzzes = hand.heard.buzzes.length, noises = hand.heard.noises;
  hand.cut(f.id);
  assert.equal(hand.thing(f.id), undefined, 'the sweep did not cut the fruit');
  assert.equal(round.score, 10);
  assert.equal(round.status(), '1 fruit');
  assert.equal(round.lives, 4);
  assert.ok(hand.heard.buzzes.length > buzzes && hand.heard.noises > noises, 'a cut is felt and heard');
  // One fruit is no combo, however long we wait.
  hand.hold(1);
  assert.equal(round.score, 10);
  const g = stubContext();
  round.draw(g, 1);
  assert.ok(g.calls.arc > 20);
});

test('a pointer that leaps more than half the field is a glitch, not a sweep', () => {
  const hand = start('normal', 5), round = hand.round;
  const f = hand.wait((o) => fruit(o) && ripe(o), 10);
  hand.jump(f.x, 0);
  hand.to(f.x, H);                           // 900 units straight down through the fruit
  assert.ok(hand.thing(f.id), 'a glitch cut the fruit');
  assert.equal(round.score, 0);
  hand.to(f.x, 130);                         // and 770 back up through it
  assert.equal(hand.thing(f.id), undefined);
  assert.equal(round.score, 10);
});

test('a fruit let fall costs a life, and the round ends with the last of them', () => {
  for (const [level, lives] of [['easy', 5], ['normal', 4], ['hard', 3]]) {
    const hand = start(level, 11), round = hand.round;
    assert.equal(round.lives, lives, level);
    let fell = 0;
    const seen = new Map();
    for (let i = 0; i < 60 * 60 && !round.over; i++) {
      hand.hold(DT);
      const now = new Set(round.things().map((o) => o.id));
      for (const [id, o] of seen) if (!now.has(id)) { seen.delete(id); if (fruit(o)) fell++; }
      for (const o of round.things()) seen.set(o.id, o);
    }
    assert.ok(round.over, `${level}: the round went on with nothing cut`);
    assert.equal(round.lives, 0);
    assert.equal(fell, lives, `${level}: lives lost and fruit fallen differ`);
    assert.equal(round.score, 0);
    assert.ok(hand.t > 6, `${level}: over in ${hand.t.toFixed(1)} s`);
    // Over is over.
    const things = JSON.stringify(round.things());
    round.update(DT, inputAt(100, 100));
    assert.equal(JSON.stringify(round.things()), things);
  }
});

// With a thousand lives and a still hand the round can be watched for as long as it takes.
function watch(level, seed, secs) {
  const hand = start(level, seed), round = hand.round;
  round.lives = 1000;
  const first = new Map(), gone = { fruit: 0, bad: 0, star: 0 };
  let known = new Map();
  for (let i = 0; i < secs * 60; i++) {
    hand.hold(DT);
    const now = new Map(round.things().map((o) => [o.id, o]));
    for (const [id, o] of now) if (!first.has(id)) first.set(id, { t: hand.t, o });
    for (const [id, o] of known) if (!now.has(id)) gone[o.bad ? 'bad' : (o.star ? 'star' : 'fruit')]++;
    known = now;
  }
  const thrown = (from, to, fits) => [...first.values()].filter((e) => e.t >= from && e.t < to && (!fits || fits(e.o))).length;
  return { round, gone, thrown, first };
}

test('only fruit costs a life when it falls: firecrackers and star fruit do not', () => {
  const { round, gone } = watch('hard', 21, 100);
  assert.ok(gone.bad > 3 && gone.star > 1 && gone.fruit > 30, JSON.stringify(gone));
  assert.equal(1000 - round.lives, gone.fruit);
  assert.equal(round.score, 0);
});

test('the round starts gently and gets harder, and the levels differ', () => {
  const seen = {};
  for (const level of PS.ARCADE_LEVELS) {
    const w = seen[level] = watch(level, 31, 150);
    // The first seconds: one fruit at a time, and nothing that must not be cut.
    assert.equal(w.thrown(0, 8, (o) => o.bad), 0, level);
    assert.ok(w.thrown(0, 8) >= 2 && w.thrown(0, 8) <= 5, `${level}: ${w.thrown(0, 8)} thrown in the first 8 s`);
    const early = w.thrown(0, 30), late = w.thrown(120, 150);
    assert.ok(late > early * 1.6, `${level}: ${early} thrown early, ${late} late`);
    // (On Easy a firecracker is too rare a thing to count in half a minute.)
    if (level !== 'easy') assert.ok(w.thrown(120, 150, (o) => o.bad) > w.thrown(0, 30, (o) => o.bad) * 1.5, `${level}: no more firecrackers late than early`);
    // Everything tops out in the middle of the field, below the score.
    for (const { o } of w.first.values()) assert.ok(o.x >= 150 && o.x <= W - 150 && o.y > H, `${level}: thrown from ${o.x}, ${o.y}`);
  }
  assert.ok(seen.hard.thrown(0, 150) > seen.normal.thrown(0, 150) && seen.normal.thrown(0, 150) > seen.easy.thrown(0, 150));
  assert.ok(seen.hard.thrown(0, 150, (o) => o.bad) > seen.easy.thrown(0, 150, (o) => o.bad) * 2);
});

test('fruit floats on Easy, and a slower blade cuts there than on Hard', () => {
  const flight = {};
  for (const level of ['easy', 'hard']) {
    const hand = start(level, 13), round = hand.round;
    round.lives = 1000;
    const f = hand.wait(fruit, 5), born = hand.t;
    let high = f.y;
    while (hand.thing(f.id)) { high = Math.min(high, hand.thing(f.id).y); hand.hold(DT); }
    flight[level] = hand.t - born;
    assert.ok(high > 240 && high < 500, `${level}: topped out at ${high}`);

    // A blade at 450 units a second, through the middle of a fruit at the top of its arc.
    const g = hand.wait((o) => fruit(o) && ripe(o) && o.x > 300 && o.x < 1300, 20);
    hand.jump(g.x - 110, g.y);
    for (let i = 0; i < 30 && hand.thing(g.id); i++) hand.to(hand.at[0] + 7.5, hand.thing(g.id).y);
    assert.equal(!hand.thing(g.id), level === 'easy', `${level}: a blade at 450 units a second`);
  }
  assert.ok(flight.easy > flight.hard * 1.3, `in the air ${flight.easy.toFixed(2)} s on Easy, ${flight.hard.toFixed(2)} s on Hard`);
});

test('cutting a firecracker costs a life and scores nothing', () => {
  const hand = start('hard', 17), round = hand.round;
  round.lives = 1000;
  // One with no fruit beside it, so that the stroke cuts nothing else.
  const alone = (b) => b.bad && ripe(b) && b.x > 200 && b.x < 1400 && round.things().every((o) =>
    o.id === b.id || segDist([o.x, o.y], [b.x - b.r - 120, b.y], [b.x + b.r + 120, b.y]) > o.r + 140);
  const b = hand.wait(alone, 120);
  assert.ok(b, 'no firecracker came up alone');
  hand.jump(b.x - b.r - 90, b.y);
  const before = { lives: round.lives, score: round.score, noises: hand.heard.noises };
  const now = hand.thing(b.id);
  hand.to(now.x + now.r + 90, now.y);
  assert.equal(hand.thing(b.id), undefined, 'the firecracker was not cut');
  assert.equal(round.lives, before.lives - 1);
  assert.equal(round.score, before.score);
  assert.equal(hand.heard.buzzes[hand.heard.buzzes.length - 1], 1);
  assert.ok(hand.heard.noises > before.noises);
  round.draw(stubContext(), 2);

  // The last life goes the same way.
  const last = start('hard', 17);
  last.round.lives = 1000;
  const c = last.wait(alone, 120);
  last.jump(c.x - c.r - 90, c.y);
  last.round.lives = 1;
  last.to(last.thing(c.id).x + c.r + 90, last.thing(c.id).y);
  assert.equal(last.round.lives, 0);
  assert.equal(last.round.over, true);
});

test('fruit cut in one sweep is a combo, and the status keeps the best of them', () => {
  const hand = start('easy', 23), round = hand.round;
  round.lives = 1000;
  // Two fruit in the air that one stroke of under 800 units can go through, and no firecracker near it.
  let pair = null;
  for (let i = 0; i < 120 * 60 && !pair; i++) {
    hand.hold(DT);
    const up = round.things().filter((o) => fruit(o) && o.y > 200 && o.y < 700);
    for (const a of up) {
      for (const b of up) {
        const d = far([a.x, a.y], [b.x, b.y]);
        if (a === b || d < 150 || d > 420) continue;
        const u = [(b.x - a.x) / d, (b.y - a.y) / d];
        const from = [a.x - u[0] * 150, a.y - u[1] * 150], to = [b.x + u[0] * 150, b.y + u[1] * 150];
        const inField = (p) => p[0] > 20 && p[0] < W - 20 && p[1] > 20 && p[1] < H - 20;
        const safe = round.things().every((o) => !o.bad || segDist([o.x, o.y], from, to) > 250);
        if (inField(from) && inField(to) && safe) pair = [a.id, b.id];
      }
    }
  }
  assert.ok(pair, 'no two fruit came up side by side');
  const where = () => {
    const a = hand.thing(pair[0]), b = hand.thing(pair[1]), d = far([a.x, a.y], [b.x, b.y]);
    const u = [(b.x - a.x) / d, (b.y - a.y) / d];
    return { from: [a.x - u[0] * 130, a.y - u[1] * 130], to: [b.x + u[0] * 130, b.y + u[1] * 130] };
  };
  hand.jump(...where().from);
  const before = round.score, ids = new Set(round.things().filter(fruit).map((o) => o.id));
  hand.to(...where().to);
  for (const o of round.things()) ids.delete(o.id);
  const n = ids.size;
  assert.ok(n >= 2 && ids.has(pair[0]) && ids.has(pair[1]), `the stroke cut ${n}`);
  assert.equal(round.score, before + 10 * n, 'each fruit scores as it is cut');
  hand.hold(0.5);
  assert.equal(round.score, before + 10 * n + 5 * n * n, 'the combo is paid when the sweep is over');
  assert.equal(round.status(), 'Best combo x' + n);
});

test('a star fruit is worth a lot and slows everything down for a few seconds', () => {
  const hand = start('normal', 29), round = hand.round;
  round.lives = 1000;
  // How fast things are falling faster: the gravity they feel, in units a second a second.
  const pull = () => {
    for (let i = 0; i < 300; i++) {
      const o = round.things()[0];
      hand.hold(DT);
      if (o && hand.thing(o.id)) return (hand.thing(o.id).vy - o.vy) / DT;
    }
    throw new Error('nothing in the air');
  };
  const usual = pull();
  // One with no firecracker beside it; any fruit the stroke takes with it scores its own ten.
  const safe = (s) => s.star && ripe(s) && s.x > 200 && s.x < 1400 && round.things().every((o) =>
    !o.bad || segDist([o.x, o.y], [s.x - s.r - 120, s.y], [s.x + s.r + 120, s.y]) > o.r + 140);
  const star = hand.wait(safe, 240);
  assert.ok(star, 'no star fruit came up clear of the firecrackers');
  hand.jump(star.x - star.r - 90, star.y);
  const before = round.score, lives = round.lives, others = new Set(round.things().filter(fruit).map((o) => o.id));
  hand.to(hand.thing(star.id).x + star.r + 90, hand.thing(star.id).y);
  for (const o of round.things()) others.delete(o.id);
  assert.equal(hand.thing(star.id), undefined);
  assert.equal(round.lives, lives);
  assert.equal(round.score, before + 50 + 10 * others.size);
  hand.hold(0.6);
  const slowed = pull();
  assert.ok(slowed < usual * 0.5, `things fall at ${slowed.toFixed(0)}, not ${usual.toFixed(0)}`);
  hand.hold(6);
  assert.ok(Math.abs(pull() - usual) < usual * 0.05, 'time did not pick up again');
});

test('the stall throws on through the slow motion: a good handful at once, and again before it is over', () => {
  const hand = start('normal', 29), round = hand.round;
  round.lives = 1000;
  const safe = (s) => s.star && ripe(s) && s.x > 200 && s.x < 1400 && round.things().every((o) =>
    !o.bad || segDist([o.x, o.y], [s.x - s.r - 120, s.y], [s.x + s.r + 120, s.y]) > o.r + 140);
  const star = hand.wait(safe, 240);
  assert.ok(star, 'no star fruit came up clear of the firecrackers');
  hand.cut(star.id);
  assert.equal(hand.thing(star.id), undefined);
  // What comes up from here on, and when: the slow motion lasts four and a half seconds.
  const last = Math.max(0, ...round.things().map((o) => o.id)), came = new Map();
  for (let i = 0; i < 4 * 60; i++) {
    hand.hold(DT);
    for (const o of round.things()) if (o.id > last && fruit(o) && !came.has(o.id)) came.set(o.id, i / 60);
  }
  const times = [...came.values()];
  assert.ok(times.filter((t) => t < 1.5).length >= 3, `fruit came up at ${times.map((t) => t.toFixed(1))}`);
  assert.ok(times.some((t) => t > 2), `no second throw in the slow motion: ${times.map((t) => t.toFixed(1))}`);
});

test('the demo plays like a person: it scores, rests between sweeps and leaves the firecrackers alone', () => {
  for (const level of PS.ARCADE_LEVELS) {
    let cut = 0, secs = 0, moves = 0, score = 0;
    for (const seed of [1, 2, 3]) {
      const round = def.play(PS.arcadeEnv(level, { random: rng(seed) }));
      let at = round.auto(), t = 0;
      assert.deepEqual([at.px, at.py], [800, 560]);
      while (!round.over && t < 120) {
        const want = round.auto(), bad = round.things().filter((o) => o.bad);
        assert.ok(Number.isFinite(want.px) && Number.isFinite(want.py) && !want.fire);
        assert.ok(want.px >= 0 && want.px <= W && want.py >= 0 && want.py <= H);
        const step = far([at.px, at.py], [want.px, want.py]);
        // Never so far in one go that the game would take it for a glitch.
        if (t > 0) assert.ok(step <= 750, `${level}: a sweep of ${step.toFixed(0)}`);
        if (step > 1) moves++;
        round.update(DT, inputAt(want.px, want.py));
        const left = new Set(round.things().map((o) => o.id));
        cut += bad.filter((o) => !left.has(o.id) && o.y < H).length;
        at = want;
        t += DT;
      }
      secs += t;
      score += round.score;
    }
    assert.equal(cut, 0, `${level}: the demo cut ${cut} firecrackers`);
    assert.ok(score > 300 * 3, `${level}: the demo scored ${score} in three rounds`);
    assert.ok(moves / secs < 3, `${level}: ${(moves / secs).toFixed(1)} moves a second`);
    assert.ok(secs > 3 * pick(level, 60, 45, 30), `${level}: the demo lasted ${secs.toFixed(0)} s over three rounds`);
  }
});

// ---- what a hand does without meaning to ----

test('a hand that trembles or drifts is no blade, even on Easy', () => {
  const hand = start('easy', 7), round = hand.round;
  round.lives = 1000;
  // One at the top of its arc, where it stays under the pointer for a while.
  const b = hand.wait((o) => o.bad && o.vy > -100 && o.vy < -20 && o.y > 220 && o.y < 600 && o.x > 200 && o.x < 1400, 200);
  assert.ok(b, 'no firecracker came up');
  hand.jump(b.x, b.y);
  const [x, y] = hand.at, bangs = () => hand.heard.buzzes.filter((power) => power === 1).length;
  const before = { bangs: bangs(), score: round.score };
  // 14 units either way, nine times a second: the pointer covers some 480 units a second, more
  // than the 440 a stroke needs on Easy, and gets nowhere.
  let path = 0;
  for (let i = 1; i <= 12; i++) {
    const to = x + 14 * Math.sin(2 * Math.PI * 9 * i / 60);
    path += Math.abs(to - hand.at[0]);
    hand.to(to, y);
  }
  assert.ok(path / (12 * DT) > 440, `the trembling covered only ${(path / (12 * DT)).toFixed(0)} units a second`);
  const now = hand.thing(b.id);
  assert.ok(now, 'a trembling hand set off the firecracker');
  assert.ok(far([now.x, now.y], [x, y]) < now.r * 0.8 - 14, 'the firecracker was not under the pointer all the while');
  assert.equal(bangs(), before.bangs);
  assert.equal(round.score, before.score, 'a trembling hand cut a fruit');

  // The same distance in one direction is a stroke.
  hand.jump(now.x - now.r - 90, now.y);
  hand.to(hand.thing(b.id).x + now.r + 90, hand.thing(b.id).y);
  assert.equal(hand.thing(b.id), undefined, 'a stroke did not set it off');
  assert.equal(bangs(), before.bangs + 1);

  // Nor is a hand drifting across a fruit a blade there: 410 units a second is no stroke.
  const f = hand.wait((o) => fruit(o) && o.vy > -140 && o.vy < -100 && o.y > 220 && o.y < 600 && o.x > 300 && o.x < 1300, 60);
  assert.ok(f, 'no fruit came up');
  hand.jump(f.x - 110, f.y);
  const score = round.score, from = hand.at;
  for (let i = 0; i < 32; i++) hand.to(hand.at[0] + 410 * DT, hand.at[1]);
  assert.ok(hand.thing(f.id), 'a pointer drifting at 410 units a second cut the fruit');
  assert.ok(segDist([hand.thing(f.id).x, hand.thing(f.id).y], from, hand.at) < f.r, 'the pointer did not drift across the fruit');
  assert.equal(round.score, score);
});

test('a firecracker takes a longer stroke than a fruit does, not a faster one', () => {
  const hand = start('easy', 7), round = hand.round;
  round.lives = 1000;
  const bangs = () => hand.heard.buzzes.filter((power) => power === 1).length;
  // Level with the thing all the way, from 200 units left of it to 200 right of it.
  const across = (id, speed) => {
    const o = hand.thing(id);
    hand.jump(o.x - 200, o.y);
    while (hand.thing(id) && hand.at[0] < hand.thing(id).x + 200) hand.to(hand.at[0] + speed * DT, hand.thing(id).y);
  };
  // A twitch of the hand: from rest, 60 units in one go, right through the middle of the thing.
  const twitch = (id) => {
    hand.jump(hand.thing(id).x - 30, hand.thing(id).y);
    hand.to(hand.thing(id).x + 30, hand.thing(id).y);
  };
  // At the top of its arc, high enough to stay above the counter for two strokes.
  const high = (o) => o.vy > -100 && o.vy < -20 && o.y > 220 && o.y < 480 && o.x > 300 && o.x < 1300;

  const b = hand.wait((o) => o.bad && high(o), 200);
  assert.ok(b, 'no firecracker came up');
  const before = bangs();
  twitch(b.id);
  assert.ok(hand.thing(b.id), 'a twitch of 60 units set off the firecracker');
  assert.equal(bangs(), before);

  // A stroke that is meant sets it off, however unhurried: no blade is safe by being slow.
  across(b.id, 600);
  assert.equal(hand.thing(b.id), undefined, 'a steady blade at 600 units a second went through the firecracker and left it');
  assert.equal(bangs(), before + 1);

  // The twitch is a blade, all the same: it cuts a fruit.
  const f = hand.wait((o) => fruit(o) && high(o), 60);
  assert.ok(f, 'no fruit came up');
  twitch(f.id);
  assert.equal(hand.thing(f.id), undefined, 'a twitch of 60 units did not cut the fruit');
});

test('a pointer that moved while the round stood still has not swept', () => {
  const hand = start('normal', 3), round = hand.round, g = stubContext();
  const f = hand.wait((o) => fruit(o) && ripe(o) && o.x > 300 && o.x < 1300, 10);
  assert.ok(f, 'no fruit came up');
  hand.jump(f.x - 200, f.y);
  // The host as it plays: an update, then a draw.
  for (let i = 0; i < 6; i++) { hand.hold(DT); round.draw(g, 5 + i * DT); }
  // Paused, or the phone gone: it only draws, and the pointer is somewhere else when play goes on.
  for (let i = 0; i < 30; i++) round.draw(g, 6 + i * DT);
  hand.to(hand.thing(f.id).x + 200, hand.thing(f.id).y);
  assert.ok(hand.thing(f.id), 'the way the pointer went during the pause cut the fruit');
  assert.equal(round.score, 0);
  // From there on it is a blade again.
  round.draw(g, 7);
  hand.to(hand.thing(f.id).x - 200, hand.thing(f.id).y);
  assert.equal(hand.thing(f.id), undefined, 'the first sweep after the pause did not cut');
  assert.equal(round.score, 10);
});

test('a firecracker still behind the counter cannot be set off; a fruit there can be cut', () => {
  const hand = start('hard', 17), round = hand.round;
  round.lives = 1000;
  // Just thrown: all of it is below the top of the counter (y 812), where nobody sees it.
  const under = (o) => o.y > 900 && o.vy < 0 && o.x > 300 && o.x < 1300;
  const bangs = () => hand.heard.buzzes.filter((power) => power === 1).length;
  const b = hand.wait((o) => o.bad && under(o), 120);
  assert.ok(b, 'no firecracker was thrown');
  hand.jump(b.x - 150, H);
  const before = bangs();
  assert.ok(hand.thing(b.id).y - b.r > 830, 'the firecracker had come up already');
  hand.to(b.x + 150, H);                     // along the bottom edge, right through it
  assert.ok(hand.thing(b.id), 'a firecracker nobody could see went off');
  assert.equal(bangs(), before);

  const f = hand.wait((o) => fruit(o) && under(o), 60);
  assert.ok(f, 'no fruit was thrown');
  hand.jump(f.x - 150, H);
  const score = round.score;
  hand.to(f.x + 150, H);
  assert.equal(hand.thing(f.id), undefined);
  assert.ok(round.score >= score + 10);
});

test('a sweep that sets off a firecracker is no combo, whichever of them was thrown last', () => {
  const hand = start('hard', 49), round = hand.round;
  round.lives = 1000;
  // The stroke through a and b, begun and ended 140 units beyond them.
  const through = (a, b) => {
    const d = far([a.x, a.y], [b.x, b.y]), u = [(b.x - a.x) / d, (b.y - a.y) / d];
    return { from: [a.x - u[0] * 140, a.y - u[1] * 140], to: [b.x + u[0] * 140, b.y + u[1] * 140] };
  };
  const inField = (p) => p[0] > 5 && p[0] < W - 5 && p[1] > 5 && p[1] < H - 5;
  // Two fruit with a firecracker on the line between them, thrown after both, and nothing else near.
  let trio = null;
  for (let i = 0; i < 60 * 60 && !trio; i++) {
    hand.hold(DT);
    const all = round.things(), up = all.filter((o) => o.y > 150 && o.y < 760);
    for (const c of up.filter((o) => o.bad)) {
      for (const a of up.filter(fruit)) {
        for (const b of up.filter(fruit)) {
          if (a === b || c.id < a.id || c.id < b.id || segDist([c.x, c.y], [a.x, a.y], [b.x, b.y]) > 12) continue;
          const { from, to } = through(a, b);
          if (far(from, to) > 760 || !inField(from) || !inField(to)) continue;
          if (all.every((o) => o === a || o === b || o === c || segDist([o.x, o.y], from, to) > o.r + 120)) trio = [a.id, b.id, c.id];
        }
      }
    }
  }
  assert.ok(trio, 'no firecracker came up between two fruit');
  const line = () => through(hand.thing(trio[0]), hand.thing(trio[1]));
  hand.jump(...line().from);
  const before = round.score, bangs = hand.heard.buzzes.filter((power) => power === 1).length;
  hand.to(...line().to);
  for (const id of trio) assert.equal(hand.thing(id), undefined, 'the stroke did not go through all three');
  assert.equal(hand.heard.buzzes.filter((power) => power === 1).length, bangs + 1);
  assert.equal(round.score, before + 20, 'each fruit scores as it is cut');
  hand.hold(0.5);
  assert.equal(round.score, before + 20, 'a combo was paid for a sweep through a firecracker');
  assert.equal(round.status(), '2 fruit');
});

// ---- the picture when the round is over ----

// A canvas that notes what a calm picture does not have: words, white strokes (the blade and the
// flash of a cut), a wash or a border over the whole field, and a view shaken off centre.
function watcher() {
  const stub = stubContext();
  const seen = { words: 0, white: 0, washes: 0, borders: 0, shakes: 0 };
  let depth = 0;
  const g = new Proxy(stub, {
    get(target, key) {
      const call = target[key];
      if (typeof call !== 'function') return call;
      return (...args) => {
        if (key === 'save') depth++;
        if (key === 'restore') depth--;
        if (key === 'fillText') seen.words++;
        if (key === 'stroke' && target.strokeStyle === '#ffffff') seen.white++;
        if (key === 'fillRect' && args.join() === [0, 0, W, H].join()) seen.washes++;
        if (key === 'strokeRect') seen.borders++;
        if (key === 'translate' && depth === 1) seen.shakes++;
        return call(...args);
      };
    },
  });
  return { g, seen };
}

// What is on the picture `secs` after the round ended at `at`, drawn every frame as the host does.
function after(round, at, secs) {
  const sink = stubContext(), frames = Math.round(secs * 60);
  for (let i = 1; i < frames; i++) round.draw(sink, at + i * DT);
  const { g, seen } = watcher();
  round.draw(g, at + frames * DT);
  return seen;
}

test('once the round is over the picture comes to rest', () => {
  // The last life goes to a firecracker, in the middle of a stroke.
  const hand = start('hard', 17), round = hand.round;
  round.lives = 1000;
  const b = hand.wait((o) => o.bad && ripe(o) && o.x > 200 && o.x < 1400, 120);
  hand.jump(b.x - b.r - 90, b.y);
  round.draw(stubContext(), 50);
  round.lives = 1;
  hand.to(hand.thing(b.id).x + b.r + 90, hand.thing(b.id).y);
  assert.equal(round.over, true);
  const first = after(round, 50, DT);
  assert.ok(first.words > 0 && first.white > 0 && first.washes > 0 && first.shakes > 0, JSON.stringify(first));
  assert.deepEqual(after(round, 50 + DT, 2), { words: 0, white: 0, washes: 0, borders: 0, shakes: 0 });
  // And it stays so.
  assert.deepEqual(after(round, 52 + DT, 3), { words: 0, white: 0, washes: 0, borders: 0, shakes: 0 });

  // The last life goes while a star fruit has slowed everything down.
  const slow = start('normal', 29);
  slow.round.lives = 1000;
  const star = slow.wait((s) => s.star && ripe(s) && s.x > 200 && s.x < 1400 && slow.round.things().every((o) =>
    !o.bad || segDist([o.x, o.y], [s.x - s.r - 120, s.y], [s.x + s.r + 120, s.y]) > o.r + 140), 240);
  assert.ok(star, 'no star fruit came up clear of the firecrackers');
  slow.jump(star.x - star.r - 90, star.y);
  slow.to(slow.thing(star.id).x + star.r + 90, slow.thing(star.id).y);
  assert.equal(slow.thing(star.id), undefined);
  slow.hold(0.5);
  slow.round.draw(stubContext(), 80);
  slow.round.lives = 1;
  slow.hold(3.5);
  assert.equal(slow.round.over, true, 'no fruit fell during the slow motion');
  assert.equal(after(slow.round, 80, DT).borders, 1);
  assert.deepEqual(after(slow.round, 80 + DT, 2), { words: 0, white: 0, washes: 0, borders: 0, shakes: 0 });
});

function pick(level, easy, normal, hard) {
  return PS.arcadeEnv(level).pick(easy, normal, hard);
}
