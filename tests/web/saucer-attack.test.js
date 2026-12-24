// Run with: node --test tests/web/saucer-attack.test.js
// Saucer Attack: where the ship flies, how it fires, what scores, what costs a life, how a round
// ends and what is left on screen then, how the saucers come in and that they dive, that the
// waves grow, that the ordinary waves are a danger beside the mothership's, that Easy ends too and
// that the levels are not alike.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { stubContext, rng, inputAt } = require('./stub-canvas.js');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'physics.js', 'games.js', 'menu.js', 'games/saucer-attack.js']) require(path.join(js, f));
const PS = globalThis.PS;
const def = PS.GAMES['saucer-attack'];

const DT = 1 / 60;

function start(level, seed, more) {
  return def.play(PS.arcadeEnv(level, Object.assign({ random: rng(seed) }, more)));
}

// Plays `secs` (or until the round is over) with the game's own player; `each` sees every step,
// and stops the play by returning true.
function autoPlay(round, secs, each) {
  let t = 0;
  while (t < secs && !round.over) {
    const want = round.auto();
    round.update(DT, inputAt(want.px, want.py, { fire: want.fire, pressed: t === 0 && want.fire }));
    t += DT;
    if (each && each(t) === true) break;
  }
  return t;
}

// Plays a round with the game's own player and says how far down a saucer that was not diving
// came (on its way in, or at its station), and how many dives began (and how many of them in the
// first wave).
function watch(level, seed, secs) {
  const round = start(level, seed);
  let lowest = 0, dives = 0, early = 0, diving = 0;
  autoPlay(round, secs, () => {
    const p = round.peek();
    lowest = Math.max(lowest, p.lowest);
    if (p.diving > diving) {
      dives += p.diving - diving;
      if (p.wave === 1) early += p.diving - diving;
    }
    diving = p.diving;
  });
  return { round, lowest, dives, early };
}

// Plays a round to its end (or `cap` seconds) with the game's own player and says how long it
// took, how many lives went in a mothership's wave and how many in the others, the most lives
// there ever were, and how many were won back.
function fullRound(level, seed, cap) {
  const round = start(level, seed), out = { round, t: 0, boss: 0, other: 0, most: round.lives, won: 0 };
  let lives = round.lives, wave = 0;
  out.t = autoPlay(round, cap, () => {
    // The wave the step began in: the hit that ends a wave belongs to it.
    if (round.lives < lives) out[wave % 4 === 0 ? 'boss' : 'other'] += lives - round.lives;
    if (round.lives > lives) out.won += round.lives - lives;
    lives = round.lives;
    out.most = Math.max(out.most, lives);
    wave = round.peek().wave;
  });
  return out;
}

// A ship that sits still (in the middle, unless px says where) and does nothing: how long it
// lasts, and when it lost each life.
function sittingDuck(level, seed, px = 800) {
  const round = start(level, seed), lost = [];
  let t = 0, lives = round.lives;
  while (!round.over && t < 900) {
    round.update(DT, inputAt(px, 450));
    t += DT;
    if (round.lives < lives) {
      assert.equal(round.lives, lives - 1, 'more than one life went at once');
      lost.push(t);
      lives = round.lives;
    }
  }
  return { round, t, lost };
}

test('the ship eases after the pointer, across the whole width and within the lower third', () => {
  const round = start('normal', 1);
  round.update(DT, inputAt(100, 450));
  const first = round.peek();
  assert.ok(first.x < 800 && first.x > 600, `one step took the ship to ${first.x}`);
  for (let i = 0; i < 60; i++) round.update(DT, inputAt(100, 0));
  let at = round.peek();
  assert.ok(Math.abs(at.x - 100) < 2 && Math.abs(at.y - 600) < 2, JSON.stringify(at));
  for (let i = 0; i < 60; i++) round.update(DT, inputAt(1500, 900));
  at = round.peek();
  assert.ok(Math.abs(at.x - 1500) < 2 && at.y > 800 && at.y <= 820, JSON.stringify(at));
  // Past the edges of the field it waits at the edge.
  for (let i = 0; i < 60; i++) round.update(DT, inputAt(-400, 2000));
  at = round.peek();
  assert.ok(at.x >= 55 && at.x < 70 && at.y <= 820, JSON.stringify(at));
});

test('a press fires at once, and holding the button is a steady stream', () => {
  const round = start('normal', 1);
  round.update(DT, inputAt(800, 600));
  assert.equal(round.peek().bolts, 0);
  round.update(DT, inputAt(800, 600, { fire: true, pressed: true }));
  assert.equal(round.peek().bolts, 1);
  // Half a second held: about six shots a second, not one a frame.
  for (let i = 0; i < 30; i++) round.update(DT, inputAt(800, 600, { fire: true }));
  assert.ok(round.peek().bolts >= 3 && round.peek().bolts <= 4, `${round.peek().bolts} bolts`);
  // Let go, and no more come.
  const now = round.peek().bolts;
  for (let i = 0; i < 6; i++) round.update(DT, inputAt(800, 600));
  assert.ok(round.peek().bolts <= now);
  assert.equal(round.score, 0, 'shooting at nothing scored');
});

test('the stream of shots is as quick on a slow screen as on a fast one', () => {
  for (const fps of [20, 30, 60]) {
    let shots = 0;
    // 980 Hz is the sound of a shot.
    const round = start('normal', 1, { sound: { tone(freq) { if (freq === 980) shots++; }, noise() {} } });
    for (let i = 0; i < 5 * fps; i++) round.update(1 / fps, inputAt(800, 600, { fire: true, pressed: i === 0 }));
    // One every 0.17 s: 29.4 in five seconds, whatever the frames are.
    assert.ok(shots >= 29 && shots <= 30, `${shots} shots in 5 s at ${fps} frames a second`);
  }
});

test('shooting saucers down scores by the hundred, with a noise and a buzz', () => {
  let noises = 0, buzzes = 0, tones = 0;
  const round = start('normal', 3, {
    sound: { tone() { tones++; }, noise() { noises++; } },
    buzz(power) { assert.ok(power > 0 && power <= 1); buzzes++; },
  });
  let last = 0, first = 0;
  autoPlay(round, 25, () => {
    if (round.score !== last) {
      assert.ok(round.score > last, 'the score went down');
      assert.equal((round.score - last) % 50, 0, `a step of ${round.score - last}`);
      if (!first) first = round.score - last;
      last = round.score;
    }
  });
  assert.equal(first, 100, 'the first saucer of a round is a scout, worth 100');
  assert.ok(round.score >= 1000, `25 seconds scored ${round.score}`);
  assert.ok(noises > 0 && buzzes > 0 && tones > noises, 'kills make no noise');
  assert.match(round.status(), /^Wave \d+$/);
});

test('bombs cost a life at a time, with a breather after, and the round ends when the lives are gone', () => {
  const { round, lost } = sittingDuck('hard', 5);
  assert.equal(round.over, true);
  assert.equal(round.lives, 0);
  assert.equal(lost.length, 3);
  assert.ok(!round.won);
  for (let i = 1; i < lost.length; i++) {
    assert.ok(lost[i] - lost[i - 1] >= 2, `hit again after ${(lost[i] - lost[i - 1]).toFixed(2)} s`);
  }
  // Ten gentle seconds at the start, even on Hard.
  assert.ok(lost[0] > 10, `the first life went after ${lost[0].toFixed(1)} s`);
  // A round that is over stays as it is.
  const score = round.score, at = round.peek();
  round.update(DT, inputAt(300, 700, { fire: true, pressed: true }));
  assert.equal(round.score, score);
  assert.deepEqual(round.peek(), at);
  // It ended in the middle of the ship's explosion, with the view shaking. The host only draws
  // from here on, and the picture must come to rest by itself: the explosion plays out.
  assert.ok(at.sparks > 0 && at.rings > 0 && at.shaking, JSON.stringify(at));
  const g = stubContext();
  for (let i = 1; i <= 3 * 60; i++) round.draw(g, 50 + i * DT);
  const rest = round.peek();
  assert.deepEqual(
    { sparks: rest.sparks, rings: rest.rings, floats: rest.floats, shaking: rest.shaking, notice: rest.notice },
    { sparks: 0, rings: 0, floats: 0, shaking: false, notice: '' });
  // ... and nothing else has moved on.
  assert.deepEqual(Object.assign({}, rest, { sparks: at.sparks, rings: at.rings, floats: at.floats, shaking: true, notice: at.notice }), at);
  assert.equal(round.score, score);
});

test('nothing lands in the first ten seconds, whoever plays and however fast the waves go', () => {
  // The game's own player is into the second wave by then, and its saucers hold their fire too:
  // in the last three of these rounds they did not, when only the first wave held it.
  const seeds = Array.from({ length: 40 }, (_, k) => k + 1).concat([131, 275, 310]);
  for (const seed of seeds) {
    // (It may have caught a life by then, so it is the lives going down that is looked for.)
    const played = start('hard', seed);
    let lives = played.lives;
    autoPlay(played, 10, (t) => {
      assert.ok(played.lives >= lives, `hard, seed ${seed}: hit after ${t.toFixed(1)} s of play`);
      lives = played.lives;
    });
    const duck = start('hard', seed);
    for (let i = 0; i < 10 * 60; i++) duck.update(DT, inputAt(800, 450));
    assert.equal(duck.lives, 3, `hard, seed ${seed}: hit while sitting still, before ten seconds were up`);
  }
});

test('a round that is not over is drawn as it stands: a pause fades nothing', () => {
  const round = start('normal', 3), g = stubContext();
  autoPlay(round, 60, () => { if (round.peek().sparks > 20 && round.peek().floats > 0) return true; });
  const at = round.peek();
  assert.ok(!round.over && at.sparks > 20 && at.floats > 0, JSON.stringify(at));
  for (let i = 1; i <= 2 * 60; i++) round.draw(g, 50 + i * DT);
  assert.deepEqual(round.peek(), at);
});

test('saucers swoop in to their stations clear of the ship, in a late wave as in the first', () => {
  // The ship's band begins at y 600, and only a dive is meant to come down into it. A swoop that
  // deepens as the pace quickens is down at y 700 and beyond by the fifteenth wave.
  for (const seed of [1, 2, 5]) {
    const { round, lowest } = watch('normal', seed, 150);
    assert.ok(round.peek().wave >= 15, `seed ${seed}: only wave ${round.peek().wave}`);
    assert.ok(lowest > 300 && lowest < 650, `normal, seed ${seed}: a saucer came in as far down as y ${lowest.toFixed(0)}`);
  }
  for (const seed of [4, 7]) {
    const { lowest } = watch('hard', seed, 150);
    assert.ok(lowest > 300 && lowest < 650, `hard, seed ${seed}: a saucer came in as far down as y ${lowest.toFixed(0)}`);
  }
});

test('saucers live to dive at the ship, though none does in the first wave', () => {
  // The game's own player shoots most of them down first, so it is a dozen rounds that are
  // counted: two dives a round and more, where there used to be one in twelve minutes.
  let dives = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const seen = watch('normal', seed, 150);
    assert.equal(seen.early, 0, `seed ${seed}: a dive in the first wave`);
    dives += seen.dives;
  }
  assert.ok(dives >= 24, `${dives} dives in twelve rounds of 150 s`);
});

test('a ship left at the edge of the field is found there', () => {
  // Bombs lean only so far and saucers keep to their own patch of sky, so they have to come over.
  for (const level of ['easy', 'normal']) {
    for (const px of [0, 1600]) {
      const { round, t } = sittingDuck(level, 1, px);
      assert.ok(round.over && t < 300, `${level}, pointer at ${px}: ${round.lives} lives left after ${t.toFixed(0)} s`);
    }
  }
});

test('the waves grow, and every fourth brings the mothership', () => {
  const round = start('easy', 11), size = {}, mother = {};
  autoPlay(round, 150, () => {
    const p = round.peek();
    // A wave is all still to come in the moment it is called.
    if (!(p.wave in size)) size[p.wave] = p.coming + p.saucers;
    if (p.mother) mother[p.wave] = Math.max(mother[p.wave] || 0, p.mother);
  });
  const reached = round.peek().wave;
  assert.ok(reached >= 9, `only wave ${reached} in 150 s`);
  assert.equal(round.status(), 'Wave ' + reached);
  assert.ok(size[1] === 3 && size[3] > size[1] && size[7] > size[3], JSON.stringify(size));
  // The mothership comes with fewer saucers about it than a wave of its own would have.
  assert.ok(size[4] < size[3] && size[8] < size[7], JSON.stringify(size));
  const waves = Object.keys(mother).map(Number);
  assert.deepEqual(waves.slice(0, 2), [4, 8]);
  assert.ok(waves.every((w) => w % 4 === 0), `a mothership in waves ${waves}`);
  assert.ok(mother[8] > mother[4], 'the second mothership is no tougher than the first');
});

test('the ordinary waves take lives too: the mothership is not the only danger', () => {
  // Three waves in four have no mothership. When their saucers hardly bombed, nine lives in ten
  // went in the fourth, and the rest of the round was a wait for it.
  for (const level of ['normal', 'hard']) {
    let boss = 0, other = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const seen = fullRound(level, seed, 900);
      assert.ok(seen.round.over, `${level}, seed ${seed}: still flying after ${seen.t.toFixed(0)} s`);
      boss += seen.boss;
      other += seen.other;
    }
    assert.ok(other >= 0.3 * (boss + other), `${level}: ${other} lives went in ordinary waves, ${boss} in the mothership's`);
    // ... and it is still the worst of them: more lives in its one wave than in any one of the others.
    assert.ok(boss > other / 3, `${level}: ${boss} lives went in the mothership's waves, ${other} in the others`);
  }
});

test('Easy ends too, and holds no more lives than it starts with', () => {
  const times = [];
  let won = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const seen = fullRound('easy', seed, 1200);
    assert.ok(seen.round.over, `seed ${seed}: still flying after twenty minutes`);
    assert.equal(seen.most, 5, `seed ${seed}: ${seen.most} lives at once`);
    won += seen.won;
    times.push(seen.t);
  }
  assert.ok(won > 0, 'no life was ever won back');
  // The game's own player dodges better than most hands do, and used to last twelve minutes.
  times.sort((a, b) => a - b);
  assert.ok(times[3] < 540, `the game's own player lasts ${times.map((t) => t.toFixed(0)).join(', ')} s on Easy`);
  // The other levels can earn two lives on top of their own.
  const normal = fullRound('normal', 1, 900);
  assert.ok(normal.most > 4 && normal.most <= 6, `normal: ${normal.most} lives at once`);
});

test('the levels differ: lives, the size of a wave, and how long a sitting duck lasts', () => {
  const lives = {}, firstWave = {}, lasted = {};
  for (const level of PS.ARCADE_LEVELS) {
    const round = start(level, 2);
    lives[level] = round.lives;
    let most = 0;
    for (let i = 0; i < 4 * 60; i++) {
      round.update(DT, inputAt(800, 450));
      most = Math.max(most, round.peek().saucers);
    }
    firstWave[level] = most;
    lasted[level] = 0;
    for (const seed of [2, 3, 4]) {
      const duck = sittingDuck(level, seed);
      assert.ok(duck.round.over, `${level}, seed ${seed}: a ship doing nothing still has ${duck.round.lives} lives after ${duck.t.toFixed(0)} s`);
      lasted[level] += duck.t;
    }
  }
  assert.deepEqual(lives, { easy: 5, normal: 4, hard: 3 });
  assert.deepEqual(firstWave, { easy: 3, normal: 4, hard: 5 });
  assert.ok(lasted.easy > lasted.normal && lasted.normal > lasted.hard, JSON.stringify(lasted));
});

test('nothing piles up, however long a round goes on', () => {
  const round = start('hard', 9), g = stubContext();
  const limits = { bolts: 48, saucers: 16, bombs: 34, drops: 6, sparks: 140, rings: 12, floats: 12 };
  let t = 0, restarts = 0, current = round;
  for (let i = 0; i < 240 * 60; i++) {
    t += DT;
    const fire = Math.sin(t * 5) > -0.5;
    current.update(DT, inputAt(800 + 700 * Math.sin(t * 1.1), 450 + 400 * Math.sin(t * 0.7), { fire }));
    const p = current.peek();
    for (const k in limits) assert.ok(p[k] <= limits[k], `${p[k]} ${k} after ${t.toFixed(1)} s`);
    if (i % 20 === 0) current.draw(g, t);
    if (current.over) { current = start('hard', 9 + ++restarts); }
  }
  assert.ok(restarts > 0);
});
