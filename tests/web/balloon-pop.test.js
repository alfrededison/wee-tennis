// Run with: node --test tests/web/balloon-pop.test.js
// Balloon Pop: what a dart pops and what it is worth, what costs a life, and how a round goes on.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { stubContext, rng, inputAt } = require('./stub-canvas.js');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'physics.js', 'games.js', 'menu.js']) require(path.join(js, f));
const PS = globalThis.PS;
if (!PS.GAMES['balloon-pop']) require(path.join(js, 'games/balloon-pop.js'));
const def = PS.GAMES['balloon-pop'];

const DT = 1 / 60;
const VALUE = { 64: 10, 50: 20, 38: 30 };       // an ordinary balloon's points, by its size

function start(level, seed) {
  return def.play(PS.arcadeEnv(level, { random: rng(seed) }));
}

// The pointer held still, away from everything, with the button up.
function wait(round, secs, px = 60, py = 880) {
  for (let i = 0; i < Math.round(secs * 60) && !round.over; i++) round.update(DT, inputAt(px, py));
}

// Plays as the game's own player does until `until(round)` is true. Returns whether it came true.
function autoPlay(round, secs, until) {
  let was = false;
  for (let i = 0; i < Math.round(secs * 60) && !round.over; i++) {
    if (until && until(round)) return true;
    const want = round.auto();
    round.update(DT, inputAt(want.px, want.py, { fire: want.fire, pressed: want.fire && !was }));
    was = want.fire;
  }
  return !!(until && until(round));
}

// Brings the crosshair to rest `dx` to the side of a thing in the air (following it as it moves)
// and throws one dart there.
function throwAt(round, thing, dx = 0) {
  for (let i = 0; i < 30; i++) round.update(DT, inputAt(thing.x + dx, thing.y));
  round.update(DT, inputAt(thing.x + dx, thing.y, { fire: true, pressed: true }));
}

// A canvas that notes what tells one picture from another: a field-wide wash of a colour, a view
// moved off centre before anything is drawn (the shake), and the words written.
function picture(round, now) {
  const g = stubContext(), seen = { washes: [], shift: null, words: [], calls: 0 };
  g.save = () => { seen.calls++; };
  g.translate = (x, y) => { if (++seen.calls === 2) seen.shift = [x, y]; };
  g.fillRect = (x, y, w, h) => { seen.calls++; if (w >= 1600 && h >= 900) seen.washes.push({ colour: g.fillStyle, alpha: g.globalAlpha }); };
  g.fillText = (text, x, y) => { seen.words.push({ text, x, y }); };
  round.draw(g, now);
  return seen;
}
const RED = '#ff2f4f';

// How high the stalls stand at x: a tent's ridge in the middle of each, the counter between them.
const stallTop = (x) => Math.min(838, 766 + Math.abs(x % 320 - 160) * 76 / 154);

const inSight = (kind) => (round) => round.look().balloons.some((b) => b.kind === kind && b.y > 300 && b.y < 700);
const find = (round, kind) => round.look().balloons.find((b) => b.kind === kind && b.y > 300 && b.y < 700);

test('a dart pops the balloon under the crosshair for its points, the small ones worth more', () => {
  const round = start('normal', 3);
  const seen = new Set();
  for (let n = 0; n < 12 && seen.size < 3; n++) {
    for (let i = 0; i < 600 && !inSight('plain')(round); i++) round.update(DT, inputAt(60, 880));
    assert.ok(inSight('plain')(round), 'no balloon came up');
    const b = find(round, 'plain'), before = round.score, streak = round.look().streak;
    throwAt(round, b);
    assert.equal(b.gone, true);
    assert.ok(!round.look().balloons.includes(b));
    // One dart in a row after another: the streak grows, and with it what a pop is worth.
    assert.equal(round.look().streak, streak + 1);
    assert.equal(round.score - before, VALUE[b.r] * (1 + Math.floor((streak + 1) / 4)));
    seen.add(b.r);
  }
  assert.ok(seen.size >= 2, 'only one size of balloon came up');
  assert.ok(VALUE[38] > VALUE[50] && VALUE[50] > VALUE[64]);
});

test('a dart beside a balloon still pops it, from further off on Easy than on Hard', () => {
  const reach = {};
  for (const level of ['easy', 'hard']) {
    const round = start(level, 5);
    wait(round, 7);
    const b = find(round, 'plain');
    assert.ok(b, `${level}: no balloon in sight`);
    reach[level] = round.look().reach(b) - b.r;
    // Well outside the balloon itself, a little inside its reach.
    throwAt(round, b, b.r + reach[level] - 8);
    assert.equal(b.gone, true, `${level}: a near miss did not pop`);
    assert.ok(round.score > 0);
  }
  assert.ok(reach.easy > reach.hard + 20 && reach.hard >= 25);
});

test('a dart that hits nothing ends the streak and costs nothing else', () => {
  const round = start('normal', 3);
  autoPlay(round, 60, (r) => r.look().streak >= 5);
  assert.ok(round.look().streak >= 5);
  assert.match(round.status(), /^Streak \d+ x2$/);
  const lives = round.lives, score = round.score;
  // The top left corner, where nothing ever is.
  for (let i = 0; i < 30; i++) round.update(DT, inputAt(20, 20));
  round.update(DT, inputAt(20, 20, { fire: true, pressed: true }));
  assert.equal(round.look().streak, 0);
  assert.equal(round.look().wasted, 1);
  assert.equal(round.lives, lives);
  assert.equal(round.score, score);
  assert.doesNotMatch(round.status(), /Streak/);
});

test('a button held down throws again after half a second, then about three darts a second', () => {
  const round = start('easy', 9), at = [];
  for (let i = 0; i < 180; i++) {
    const before = round.look().wasted;
    round.update(DT, inputAt(20, 20, { fire: true, pressed: i === 0 }));
    if (round.look().wasted > before) at.push(i / 60);
  }
  assert.equal(at[0], 0);
  assert.ok(at[1] >= 0.5 && at[1] < 0.56, `the second dart after ${at[1].toFixed(2)} s`);
  for (let n = 2; n < at.length; n++) assert.ok(Math.abs(at[n] - at[n - 1] - 1 / 3) < 0.03, `darts at ${at.map((t) => t.toFixed(2))}`);
  assert.equal(at.length, 9, `${at.length} darts in three seconds`);
});

test('a slow tap is one dart: it pops the balloon and the streak stands', () => {
  for (const down of [0.1, 0.25, 0.35, 0.45]) {
    const round = start('normal', 3);
    for (let i = 0; i < 600 && !inSight('plain')(round); i++) round.update(DT, inputAt(60, 880));
    const b = find(round, 'plain');
    for (let i = 0; i < 30; i++) round.update(DT, inputAt(b.x, b.y));
    // The button goes down on the balloon and stays down for `down` seconds, the pointer where it was.
    const x = b.x, y = b.y;
    for (let i = 0; i < 60; i++) round.update(DT, inputAt(x, y, { fire: i < Math.round(down * 60), pressed: i === 0 }));
    assert.equal(b.gone, true);
    assert.equal(round.look().popped, 1);
    assert.equal(round.look().wasted, 0, `a ${down} s tap threw a second dart`);
    assert.equal(round.look().streak, 1, `a ${down} s tap lost the streak`);
  }
  // Two quick taps are still two darts.
  const round = start('normal', 3);
  for (let i = 0; i < 40; i++) round.update(DT, inputAt(20, 20, { fire: i % 15 < 6, pressed: i % 15 === 0 }));
  assert.equal(round.look().wasted, 3);
});

test('every balloon that gets away costs a life, and the round ends with the last of them', () => {
  const lives = {};
  for (const level of PS.ARCADE_LEVELS) {
    const round = start(level, 11);
    lives[level] = round.lives;
    let t = 0;
    while (!round.over && t < 120) {
      const before = round.lives, escaped = round.look().escaped;
      round.update(DT, inputAt(60, 880));
      t += DT;
      assert.equal(before - round.lives, round.look().escaped - escaped);
    }
    assert.equal(round.over, true, `${level}: nobody playing, and the round went on`);
    assert.equal(round.lives, 0);
    assert.equal(round.look().escaped, lives[level]);
    assert.ok(t > 12, `${level}: over in ${t.toFixed(1)} s`);
    assert.ok(!round.won);
    // Nothing moves any more, but it still draws.
    const score = round.score;
    round.update(DT, inputAt(800, 450, { fire: true, pressed: true }));
    assert.equal(round.score, score);
    round.draw(stubContext(), t);
  }
  assert.deepEqual(lives, { easy: 6, normal: 5, hard: 4 });
});

test('the picture of a round that is over comes to rest: no red left on it, no shake, no words', () => {
  // The last life goes to a dart in a spiky balloon: the reddest flash there is, and a shake.
  let round = null;
  for (const seed of [21, 3, 5, 9]) {
    round = start('normal', seed);
    // Balloons are let go until one life is left, which is kept until a spiky one is in sight.
    wait(round, 11);
    while (!round.over) {
      const bad = find(round, 'storm');
      if (round.lives === 1 && bad) throwAt(round, bad);
      else if (round.lives === 1) autoPlay(round, 0.1);
      else wait(round, 0.1);
    }
    if (round.look().blunders > 0) break;
  }
  assert.ok(round.look().blunders > 0, 'no round ended on a spiky balloon');
  const t = 500;
  // update() is not called any more: only draw(), with a clock that runs on.
  const first = picture(round, t);
  const red = (seen) => seen.washes.filter((w) => w.colour === RED).map((w) => w.alpha);
  assert.ok(red(first)[0] > 0.2, 'the last hit showed no flash');
  assert.ok(first.shift && Math.abs(first.shift[0]) + Math.abs(first.shift[1]) > 2, 'the last hit did not shake');
  assert.ok(first.words.some((w) => w.text === 'Not that one'));
  const soon = picture(round, t + 0.15);
  assert.ok(red(soon)[0] > 0 && red(soon)[0] < red(first)[0], 'the flash does not fade');
  for (const later of [1.5, 5, 60]) {
    const seen = picture(round, t + later);
    assert.deepEqual(red(seen), [], `red on the picture ${later} s after the end`);
    assert.equal(seen.shift, null, `the view off centre ${later} s after the end`);
    assert.deepEqual(seen.words, [], `words hanging ${later} s after the end`);
  }
  // The same when the last balloon gets away, and with a clock that jumps back and far ahead.
  round = start('easy', 1);
  wait(round, 60);
  assert.equal(round.over, true);
  const last = picture(round, 100);
  assert.ok(red(last)[0] > 0.1 && last.words.some((w) => w.text === 'Got away'));
  picture(round, 90);
  const seen = picture(round, 2000);
  assert.deepEqual([red(seen), seen.words, seen.shift], [[], [], null]);
});

test('a spiky balloon and a bird cost a life when hit, and nothing when left alone', () => {
  // The spiky balloon: only a dart on the balloon itself hits it, and it may float away freely.
  let round = start('normal', 21);
  assert.ok(autoPlay(round, 170, inSight('storm')), 'no spiky balloon came up');
  let bad = find(round, 'storm'), lives = round.lives, score = round.score;
  throwAt(round, bad);
  assert.equal(round.lives, lives - 1);
  assert.equal(round.score, score);
  assert.equal(round.look().streak, 0);
  assert.equal(round.look().blunders, 1);

  round = start('normal', 21);
  autoPlay(round, 170, inSight('storm'));
  bad = find(round, 'storm');
  const escaped = round.look().escaped;
  lives = round.lives;
  while (!bad.gone && !round.over) {
    // Keep everything else from getting away meanwhile.
    autoPlay(round, 0.2);
  }
  assert.equal(round.look().blunders, 0);
  assert.equal(lives - round.lives, round.look().escaped - escaped);

  // The bird.
  round = start('normal', 21);
  const birdThere = (r) => r.look().birds.some((b) => b.x > 300 && b.x < 1300);
  assert.ok(autoPlay(round, 170, birdThere), 'no bird flew by');
  const bird = round.look().birds.find((b) => b.x > 300 && b.x < 1300);
  lives = round.lives;
  // Lead it a little: it flies on while the crosshair comes over.
  for (let i = 0; i < 30; i++) round.update(DT, inputAt(bird.x + bird.vx * 0.07, bird.y));
  round.update(DT, inputAt(bird.x + bird.vx * 0.07, bird.y, { fire: true, pressed: true }));
  assert.equal(round.look().blunders, 1);
  assert.equal(bird.hurt, true);
  assert.ok(round.lives < lives);
});

test('a balloon can be hit as soon as its middle shows over the stalls, and not while a tent hides it', () => {
  let shown = 0;
  for (let seed = 1; seed <= 8 && shown < 2; seed++) {
    const round = start('easy', seed);
    while (!round.look().balloons[0]) round.update(DT, inputAt(800, 870));
    const b = round.look().balloons[0];
    // The crosshair goes up with the balloon from the moment it sets off, behind the stalls.
    while (b.y > stallTop(b.x) + 12) round.update(DT, inputAt(b.x, b.y));
    round.update(DT, inputAt(b.x, b.y, { fire: true, pressed: true }));
    assert.equal(b.gone, false, `seed ${seed}: popped behind a tent`);
    assert.equal(round.look().wasted, 1);
    while (b.y > stallTop(b.x) - 12) round.update(DT, inputAt(b.x, b.y));
    // Between two tents the middle shows long before the balloon is clear of the ridges.
    if (b.y < 790) continue;
    round.update(DT, inputAt(b.x, b.y, { fire: true, pressed: true }));
    assert.equal(b.gone, true, `seed ${seed}: in view at y ${b.y.toFixed(0)}, and the dart went through it`);
    assert.equal(round.look().wasted, 1);
    assert.ok(round.score > 0);
    shown++;
  }
  assert.equal(shown, 2, 'no balloon came up between two tents');
});

test('the game\'s own player scores at every level and never hits what it must not', () => {
  for (const level of PS.ARCADE_LEVELS) {
    for (const seed of [1, 2, 3]) {
      const round = start(level, seed);
      autoPlay(round, 240);
      const seen = round.look();
      assert.equal(seen.blunders, 0, `${level}, seed ${seed}`);
      assert.ok(seen.popped > 40 && round.score > 1000, `${level}, seed ${seed}: popped ${seen.popped}`);
      assert.ok(seen.wasted <= seen.popped / 20, `${level}, seed ${seed}: ${seen.wasted} darts wasted`);
    }
  }
});

test('a heart balloon gives a life back and a clock balloon slows what is in the air', () => {
  let round = start('normal', 4), healed = false, slowed = false;
  for (let seed = 4; seed < 12 && !(healed && slowed); seed++) {
    round = start('normal', seed);
    while (!round.over && !(healed && slowed)) {
      const heartUp = find(round, 'heart'), clockUp = find(round, 'clock');
      if (heartUp && round.lives < 5 && !healed) {
        const lives = round.lives, escaped = round.look().escaped;
        throwAt(round, heartUp);
        assert.equal(round.lives, lives + 1 - (round.look().escaped - escaped));
        healed = true;
      } else if (clockUp && !slowed) {
        throwAt(round, clockUp);
        assert.ok(round.look().slow > 5);
        assert.equal(round.status().includes('Slow') || round.status().includes('Streak'), true);
        wait(round, 1);
        const b = round.look().balloons.find((o) => o.y > 300 && o.y < 800);
        const y = b.y;
        round.update(DT, inputAt(60, 880));
        assert.ok(y - b.y < b.vy * DT * 0.6 && y - b.y > 0, 'the balloons did not slow down');
        slowed = true;
      } else {
        autoPlay(round, 0.1);
      }
    }
  }
  assert.ok(healed, 'no heart balloon to mend a life with');
  assert.ok(slowed, 'no clock balloon came up');
});

test('balloons come faster and quicker as a round goes on, and with the level', () => {
  // How many came up, and how fast the fastest of the big slow ones rose, over three rounds
  // played by the game's own player from `from` to `to` seconds.
  const stretch = (level, from, to) => {
    let n = 0, speed = 0;
    for (const seed of [2, 3, 4]) {
      const round = start(level, seed);
      autoPlay(round, from);
      const at = round.look().spawned;
      autoPlay(round, to - from, (r) => {
        for (const o of r.look().balloons) if (o.r === 64) speed = Math.max(speed, o.vy);
        return false;
      });
      assert.equal(round.over, false, `${level}, seed ${seed}: over before ${to} s`);
      n += round.look().spawned - at;
    }
    return { n, speed };
  };
  const first = {};
  for (const level of PS.ARCADE_LEVELS) {
    // The first ten seconds are few and plain at every level.
    const round = start(level, 2);
    wait(round, 10);
    assert.ok(round.look().spawned <= 7 && round.look().balloons.every((b) => b.kind === 'plain'), `${level}: a rough start`);
    first[level] = stretch(level, 0, 45);
  }
  assert.ok(first.easy.n * 1.2 < first.normal.n && first.normal.n * 1.1 < first.hard.n, JSON.stringify(first));
  assert.ok(first.easy.speed * 1.2 < first.normal.speed && first.normal.speed * 1.1 < first.hard.speed, JSON.stringify(first));
  for (const level of ['easy', 'normal']) {
    const early = stretch(level, 0, 30), late = stretch(level, 80, 110);
    assert.ok(late.n > early.n * 1.25, `${level}: ${early.n} balloons early, ${late.n} later`);
    assert.ok(late.speed > early.speed * 1.15, `${level}: no quicker later`);
  }
});

test('the words for a balloon popped at the very top are written where they can be read', () => {
  const round = start('normal', 3);
  const next = (high) => {
    let b = null;
    while (!b && !round.over) {
      round.update(DT, inputAt(60, 880));
      b = round.look().balloons.find((o) => o.kind === 'plain' && (high ? o.y < 75 : o.y > 300 && o.y < 600));
    }
    return b;
  };
  // Three in a row lower down, so that the fourth is worth more and says so.
  for (let n = 0; n < 3; n++) throwAt(round, next(false));
  const b = next(true);
  for (let i = 0; i < 25; i++) round.update(DT, inputAt(b.x, b.y - 8));
  round.update(DT, inputAt(b.x, b.y, { fire: true, pressed: true }));
  assert.equal(b.gone, true);
  assert.ok(b.y < 0, `popped at y ${b.y.toFixed(0)}`);
  assert.equal(round.look().streak, 4);
  const words = picture(round, 0).words.filter((w) => /^\+|^Streak/.test(w.text));
  assert.deepEqual(words.map((w) => w.text), ['+' + VALUE[b.r] * 2, 'Streak x2']);
  for (const w of words) assert.ok(w.y >= 150 && w.y < 300, `'${w.text}' written at y ${w.y.toFixed(0)}`);
  assert.ok(words[0].y - words[1].y >= 50, 'one word on top of the other');
  // ... and they are still in the field when they fade.
  wait(round, 0.6);
  for (const w of picture(round, 0).words.filter((o) => /^\+|^Streak/.test(o.text))) assert.ok(w.y > 60, `'${w.text}' at y ${w.y.toFixed(0)}`);
});

test('a balloon is soon gone from under the score bar, and a dart still reaches it there', () => {
  const round = start('normal', 6);
  let b = null, under = 0;
  while (!round.over && under === 0) {
    round.update(DT, inputAt(60, 880));
    b = b && !b.gone ? b : round.look().balloons[0];
    if (b && b.y < 130) {
      const other = start('normal', 6);        // the same round again, to shoot it up there
      while (!other.look().balloons[0] || other.look().balloons[0].y >= 130) other.update(DT, inputAt(60, 880));
      const twin = other.look().balloons[0];
      throwAt(other, twin);
      assert.equal(twin.gone, true);
      assert.ok(other.score > 0);
      while (!b.gone) { round.update(DT, inputAt(60, 880)); under += DT; }
    }
  }
  assert.ok(under > 0.2 && under < 1.6, `${under.toFixed(2)} s under the score`);
});
