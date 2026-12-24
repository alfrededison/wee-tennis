// Run with: node --test tests/web/gift-catch.test.js
// Gift Catch: what scores, what costs a life, what the heart and the baubles do, that a round
// ends (and what is left on the screen then) and gets harder, and that the levels differ.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { stubContext, rng, inputAt } = require('./stub-canvas.js');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'physics.js', 'games.js', 'menu.js', 'games/gift-catch.js']) require(path.join(js, f));
const PS = globalThis.PS;
const def = PS.GAMES['gift-catch'];

const DT = 1 / 60;
const GOLD = 3;

// A round whose own things are kept out of the way: the test drops what it wants (drop()), and
// takes away anything the round sends by itself.
function quiet(level, seed) {
  const heard = { tones: 0, noises: 0, buzzes: [] };
  const round = def.play(PS.arcadeEnv(level || 'normal', {
    random: rng(seed || 3),
    sound: { tone() { heard.tones++; }, noise() { heard.noises++; } },
    buzz(power) { heard.buzzes.push(power); },
  }));
  return { round, heard };
}

// Drops one thing at `x` and plays, the sack held at `sackX`, until it has been caught or has
// landed. Returns the seconds it took.
function fall(round, kind, x, sackX, size) {
  const it = round.drop(kind, x, size);
  let secs = 0;
  while (round.things.includes(it) && secs < 30) {
    round.update(DT, inputAt(sackX, 600));
    for (let i = round.things.length - 1; i >= 0; i--) if (round.things[i] !== it) round.things.splice(i, 1);
    secs += DT;
  }
  assert.ok(!round.things.includes(it), `the ${kind} never came down`);
  return secs;
}

test('a present caught scores, more for a big one and most for the golden one', () => {
  const points = [0, 1, 2, GOLD].map((size) => {
    const { round } = quiet();
    fall(round, 'gift', 800, 800, size);
    assert.equal(round.lives, 4);
    return round.score;
  });
  assert.ok(points[0] > 0, 'a small present scores nothing');
  assert.ok(points[0] < points[1] && points[1] < points[2] && points[2] < points[3], points.join(' '));
});

test('a present that reaches the snow costs a life and ends the streak', () => {
  const { round, heard } = quiet();
  for (let i = 0; i < 5; i++) fall(round, 'gift', 800, 800, 0);
  assert.equal(round.status(), 'Streak x2');
  const score = round.score;
  fall(round, 'gift', 400, 1200, 0);
  assert.equal(round.lives, 3);
  assert.equal(round.score, score);
  assert.equal(round.status(), '');
  assert.ok(heard.tones > 0 && heard.noises > 0 && heard.buzzes.length === 6);
});

test('five in a row are worth double from then on', () => {
  const { round } = quiet();
  fall(round, 'gift', 800, 800, 0);
  const one = round.score;
  for (let i = 0; i < 3; i++) fall(round, 'gift', 800, 800, 0);
  assert.equal(round.score, 4 * one);
  assert.equal(round.status(), '');
  fall(round, 'gift', 800, 800, 0);
  assert.equal(round.score, 6 * one);
  fall(round, 'gift', 800, 800, 0);
  assert.equal(round.score, 8 * one);
  // ... and never more than five times over, however long it goes on.
  for (let i = 0; i < 40; i++) fall(round, 'gift', 800, 800, 0);
  const before = round.score;
  fall(round, 'gift', 800, 800, 0);
  assert.equal(round.score - before, 5 * one);
  assert.equal(round.status(), 'Streak x5');
});

test('coal in the sack costs a life; coal left to fall costs nothing and keeps the streak', () => {
  const { round, heard } = quiet();
  for (let i = 0; i < 5; i++) fall(round, 'gift', 800, 800, 0);
  const score = round.score;
  fall(round, 'coal', 400, 1000);
  assert.equal(round.lives, 4);
  assert.equal(round.score, score);
  assert.equal(round.status(), 'Streak x2');
  fall(round, 'coal', 800, 800);
  assert.equal(round.lives, 3);
  assert.equal(round.score, score);
  assert.equal(round.status(), '');
  assert.equal(heard.buzzes[heard.buzzes.length - 1], 1);
});

test('coal falling fast on a slow screen does not step over the sack', () => {
  // 950 units a second at 20 frames a second is 47.5 units a frame, wherever the frames fall.
  for (let lead = 0; lead < 48; lead += 3) {
    const { round } = quiet();
    const it = round.drop('coal', 800);
    it.amp = 0;
    it.vy = 950;
    it.y = 300 + lead;
    for (let i = 0; i < 20 && round.things.includes(it); i++) {
      round.update(0.05, inputAt(800, 600));
      for (let k = round.things.length - 1; k >= 0; k--) if (round.things[k] !== it) round.things.splice(k, 1);
    }
    assert.equal(round.lives, 3, `coal ${lead} units into a frame fell straight through the sack`);
  }
});

test('coal sent down beside a present near the edge falls on the side with room, not on the present', () => {
  // The round's random numbers, with the next few said by the test: that the coal falls beside
  // the last present, on which side of it, and how far away (0: 140 units, 1: 270).
  for (const [x, side] of [[275, 0.1], [1325, 0.9], [150, 0.1], [1450, 0.9], [800, 0.1], [800, 0.9]]) {
    for (const away of [0, 0.5, 0.999]) {
      const said = [], usual = rng(8);
      const round = def.play(PS.arcadeEnv('normal', { random: () => (said.length ? said.shift() : usual()) }));
      round.drop('gift', x, 0);
      said.push(0.1, side, away);
      const coal = round.drop('coal');
      assert.equal(said.length, 0);
      const apart = Math.abs(coal.x0 - x);
      assert.ok(apart >= 139.9 && apart <= 270, `present at ${x}, coal at ${coal.x0.toFixed(0)}`);
      assert.ok(coal.x0 >= 140 && coal.x0 <= 1460, `coal at ${coal.x0.toFixed(0)}`);
    }
  }
});

test('a heart gives a life back, but never more than the round began with', () => {
  const { round } = quiet();
  fall(round, 'gift', 400, 1200, 0);
  fall(round, 'gift', 400, 1200, 0);
  assert.equal(round.lives, 2);
  fall(round, 'heart', 800, 800);
  assert.equal(round.lives, 3);
  fall(round, 'heart', 400, 1200);          // one that is missed costs nothing
  assert.equal(round.lives, 3);
  fall(round, 'heart', 800, 800);
  fall(round, 'heart', 800, 800);
  assert.equal(round.lives, 4);
  assert.ok(round.score > 0, 'a heart with nothing to mend is worth a few points');
});

test('the green bauble widens the sack for a while, the blue one slows the fall', () => {
  const { round } = quiet();
  // 160 to one side is a miss for the sack as it is ...
  fall(round, 'gift', 960, 800, 1);
  assert.equal(round.lives, 3);
  fall(round, 'wide', 800, 800);
  fall(round, 'gift', 960, 800, 1);
  assert.equal(round.lives, 3);
  assert.ok(round.score > 0);
  // ... and again once the bauble has worn off.
  for (let i = 0; i < 10 * 60; i++) {
    round.update(DT, inputAt(800, 600));
    round.things.length = 0;
  }
  fall(round, 'gift', 960, 800, 1);
  assert.equal(round.lives, 2);

  // The wide sack is no wider for coal: what would fall past the sack as it is still does, on
  // either side, and only coal that goes in at the middle costs a life.
  const wide = quiet().round;
  fall(wide, 'wide', 800, 800);
  fall(wide, 'coal', 930, 800);
  fall(wide, 'coal', 670, 800);
  assert.equal(wide.lives, 4, 'coal beside the sack went into the wide one');
  fall(wide, 'gift', 930, 800, 1);
  assert.equal(wide.lives, 4, 'the sack was not wide any more');
  fall(wide, 'coal', 800, 800);
  assert.equal(wide.lives, 3);

  const slowed = quiet(), plain = quiet();
  fall(slowed.round, 'slow', 800, 800);
  fall(plain.round, 'gift', 800, 800, 0);
  const slow = fall(slowed.round, 'gift', 800, 800, 0), usual = fall(plain.round, 'gift', 800, 800, 0);
  assert.ok(slow > usual * 1.5, `${slow.toFixed(2)} s slowed, ${usual.toFixed(2)} s not`);
});

test('the round is over when the lives are gone, and then nothing moves', () => {
  const { round } = quiet('hard');
  assert.equal(round.lives, 3);
  for (let i = 0; i < 3; i++) {
    assert.equal(round.over, false);
    fall(round, 'gift', 400, 1200, 0);
  }
  assert.equal(round.lives, 0);
  assert.equal(round.over, true);
  assert.ok(!round.won);
  const it = round.drop('gift', 800, 0), y = it.y;
  round.update(DT, inputAt(800, 600));
  assert.equal(it.y, y);
  round.draw(stubContext(), 1);
});

// What a frame puts over the whole picture: `shifts`, the moves of the whole view (a translate()
// before anything else is saved), and `washes`, the colours the whole field is filled with.
function picture(round, now) {
  const g = stubContext(), shifts = [], washes = [];
  let depth = 0;
  round.draw(new Proxy(g, {
    get(target, key) {
      const call = target[key];
      if (typeof call !== 'function') return call;
      return (...args) => {
        if (key === 'save') depth++;
        if (key === 'restore') depth--;
        if (key === 'translate' && depth === 1) shifts.push(args);
        if (key === 'fillRect' && args[2] >= 1600 && args[3] >= 900) washes.push(String(target.fillStyle));
        return call(...args);
      };
    },
  }), now);
  return { shifts, red: washes.filter((color) => color.startsWith('rgba(255,50,50,')) };
}

// Puts a thing where it is in the sack held at 800, or in the snow, a frame or two later.
function strike(round, kind) {
  const it = kind === 'coal' ? round.drop('coal', 800) : round.drop('gift', 1400, 0);
  it.amp = 0;
  it.y = kind === 'coal' ? 706 : 815;
  for (let i = 0; i < 3 && !round.over; i++) round.update(DT, inputAt(800, 600));
}

test('the picture is calm once the round is over, whatever ended it', () => {
  for (const kind of ['coal', 'gift']) {
    const { round } = quiet('hard');
    strike(round, kind);
    assert.equal(round.lives, 2);
    // While the round is on, a life lost shakes the view, and coal washes it red too.
    const during = picture(round, 1);
    assert.equal(during.shifts.length, 1, `${kind}: no shake`);
    assert.equal(during.red.length, kind === 'coal' ? 1 : 0);
    strike(round, kind);
    strike(round, kind);
    assert.equal(round.over, true);
    // The host calls update() no more, and draw() for as long as "Game over" is up.
    for (const now of [2, 7, 60]) {
      const after = picture(round, now);
      assert.deepEqual(after.shifts, [], `${kind}: the view is left shaken off centre`);
      assert.deepEqual(after.red, [], `${kind}: the field is left washed red`);
    }
  }
});

test('left alone, a round sends presents down until the lives run out', () => {
  for (const level of PS.ARCADE_LEVELS) {
    const round = def.play(PS.arcadeEnv(level, { random: rng(11) }));
    let secs = 0, most = 0;
    while (!round.over && secs < 120) {
      round.update(DT, inputAt(60, 600));       // the far corner: next to nothing is caught there
      most = Math.max(most, round.things.length);
      secs += DT;
    }
    assert.ok(round.over, `${level}: still going after two minutes of catching nothing`);
    assert.ok(secs > 5, `${level}: over in ${secs.toFixed(1)} s`);
    assert.ok(most < 12, `${level}: ${most} things in the air at once`);
  }
});

// How fast things fall and how many a second come, over the ten seconds from `from`, in a round
// that is kept alive whatever happens.
function pace(level, from) {
  const round = def.play(PS.arcadeEnv(level, { random: rng(5) }));
  const seen = new Set();
  let speed = 0;
  for (let i = 0; i < (from + 10) * 60; i++) {
    round.lives = 5;
    round.update(DT, inputAt(round.auto().px, 600));
    if (i < from * 60) continue;
    for (const it of round.things) {
      if (!seen.has(it)) { seen.add(it); speed += it.vy; }
    }
  }
  return { speed: speed / seen.size, rate: seen.size / 10 };
}

test('a round gets harder as it goes on, and each level is harder than the one before', () => {
  const lives = PS.ARCADE_LEVELS.map((level) => def.play(PS.arcadeEnv(level, { random: rng(1) })).lives);
  assert.deepEqual(lives, [5, 4, 3]);
  const early = PS.ARCADE_LEVELS.map((level) => pace(level, 0));
  const late = PS.ARCADE_LEVELS.map((level) => pace(level, 90));
  for (let i = 0; i < 3; i++) {
    assert.ok(late[i].speed > early[i].speed * 1.3, `${PS.ARCADE_LEVELS[i]}: falls no faster later on`);
    assert.ok(late[i].rate > early[i].rate * 1.2, `${PS.ARCADE_LEVELS[i]}: comes no thicker later on`);
  }
  assert.ok(early[0].speed < early[1].speed && early[1].speed < early[2].speed);
  assert.ok(late[0].rate < late[1].rate && late[1].rate < late[2].rate);
  // The first seconds are gentle everywhere: a present takes over two and a half seconds to come down.
  assert.ok(early[2].speed < 300, `hard starts at ${early[2].speed.toFixed(0)} a second`);
});

test('the same random numbers and the same hand make the same round', () => {
  const played = () => {
    const round = def.play(PS.arcadeEnv('normal', { random: rng(42) }));
    for (let i = 0; i < 40 * 60 && !round.over; i++) round.update(DT, inputAt(round.auto().px, 600));
    return [round.score, round.lives, round.things.map((it) => [it.kind, Math.round(it.x), Math.round(it.y)])];
  };
  assert.deepEqual(played(), played());
});

test('the demo catches presents at every level and lets most of the coal fall', () => {
  let coalCaught = 0, coalSeen = 0;
  for (const level of PS.ARCADE_LEVELS) {
    const round = def.play(PS.arcadeEnv(level, {
      random: rng(9),
      buzz(power) { if (power === 1) coalCaught++; },
    }));
    const seen = new Set();
    for (let i = 0; i < 60 * 60 && !round.over; i++) {
      round.update(DT, inputAt(round.auto().px, 600));
      for (const it of round.things) if (it.kind === 'coal' && !seen.has(it)) { seen.add(it); coalSeen++; }
    }
    assert.ok(round.score >= 200, `${level}: the demo scored ${round.score} in a minute`);
  }
  assert.ok(coalSeen > 10 && coalCaught <= coalSeen / 4, `${coalCaught} of ${coalSeen} lumps of coal caught`);
});
