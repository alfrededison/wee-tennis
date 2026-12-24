// Run with: node --test tests/web/sky-glider.test.js
// Sky Glider's rules: what scores, what costs a life, how a round ends, that it gets harder for
// as long as it lasts, and that the line of rings is never behind something deadly.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { stubContext, rng, inputAt } = require('./stub-canvas.js');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'physics.js', 'games.js', 'menu.js', 'games/sky-glider.js']) require(path.join(js, f));
const PS = globalThis.PS;
const def = PS.GAMES['sky-glider'];

const DT = 1 / 60;
const TOP = 140, BOTTOM = 790;          // the heights the plane keeps between
const RING_OPEN = 78;                   // how far from a ring's middle still threads it
const M = 12;                           // field units to the metre
const FULL = { easy: 6500, normal: 4500, hard: 3500 };    // metres until the sky is as full as it gets

function start(level, seed, over) {
  return def.play(PS.arcadeEnv(level, { random: rng(seed), ...over }));
}

// One step with the pointer at height py.
const step = (round, py) => round.update(DT, inputAt(800, py));

// Flies with `aim(look) -> py` until `until(look)` says so, or for `secs`; returns how long it took.
function fly(round, secs, aim, until) {
  let t = 0;
  while (t < secs && !round.over && !(until && until(round.look()))) {
    step(round, aim(round.look()));
    t += DT;
  }
  return t;
}

const ahead = (L, list, more) => list.filter((o) => o.x > L.x + 5 && (!more || more(o))).sort((a, b) => a.x - b.x)[0];
const nextRing = (L) => ahead(L, L.rings, (r) => r.state === 0);
// The height of the line through the sky a little ahead: where a careful pilot points.
const onLine = (L) => L.pathAt(L.x + L.speed * 0.15);
// Where the demo pilot would point without its wavering hand: nobody flies better than that.
const steady = (round) => {
  const t = round.look().time;
  return round.auto().py - 22 * Math.sin(t * 1.9) - 10 * Math.sin(t * 4.7);
};

test('the plane swoops to the pointer rather than jumping, and stays in its sky', () => {
  const round = start('normal', 1);
  const y0 = round.look().y;
  step(round, BOTTOM);
  const moved = round.look().y - y0;
  assert.ok(moved > 5 && moved < 60, `one step took it ${moved}`);
  fly(round, 1, () => BOTTOM);
  assert.ok(Math.abs(round.look().y - BOTTOM) < 3);
  fly(round, 1.5, () => -500);
  assert.ok(Math.abs(round.look().y - TOP) < 1, `it flew to ${round.look().y}`);
});

test('the distance is the status, and scores a point every ten metres', () => {
  const round = start('normal', 1);
  assert.equal(round.status(), '0 m');
  fly(round, 2, () => 450);             // nothing is in reach this early
  const L = round.look();
  assert.ok(L.metres > 50 && L.metres < 70);
  assert.equal(round.status(), Math.floor(L.metres) + ' m');
  assert.equal(round.score, Math.floor(L.metres / 10));
});

test('threading rings scores more for each one in a row, and a miss starts the count again', () => {
  const tones = [];
  const round = start('normal', 7, { sound: { tone: (f) => tones.push(f), noise() {} } });
  const gains = [];
  // Thread the first three, taking down what each was worth.
  while (gains.length < 3) {
    const L = round.look(), ring = nextRing(L);
    assert.ok(ring && L.time < 9, 'three rings before the first danger');
    const before = round.score, n = tones.length;
    step(round, ring.y);
    if (round.look().streak > L.streak) {
      gains.push(round.score - before);
      assert.ok(tones.length > n, 'a ring chimes');
    }
  }
  // 10, 15, 20, give or take the point for the distance flown in that step.
  gains.forEach((got, i) => assert.ok(got === 10 + 5 * i || got === 11 + 5 * i, `ring ${i + 1} gave ${got}`));
  assert.ok(tones[0] < tones[tones.length - 2], 'the chime climbs with the streak');
  assert.equal(round.look().streak, 3);

  // Flying wide of the next one loses the streak, not a life.
  const ring = nextRing(round.look());
  assert.ok(ring, 'a fourth ring');
  const lives = round.lives, wide = ring.y > 450 ? ring.y - 2 * RING_OPEN : ring.y + 2 * RING_OPEN;
  fly(round, 3, () => wide, () => ring.state !== 0);
  assert.equal(ring.state, 2);
  assert.equal(round.look().streak, 0);
  assert.equal(round.lives, lives);
});

test('a star scores five, and a tailwind speeds the plane up and doubles the points', () => {
  const round = start('easy', 3);
  let starred = false, blown = false, doubled = false;
  const all = (L) => L.items.filter((it) => it.kind !== 'heart');
  for (let i = 0; i < 120 * 60 && !round.over && !(starred && doubled); i++) {
    const L = round.look(), it = ahead(L, all(L));
    const before = round.score, had = new Set(L.items);
    // Keep to the line, and step off it to whatever is next along it.
    step(round, it && it.x - L.x < 150 ? it.y : onLine(L));
    const now = round.look(), taken = [...had].filter((o) => !now.items.includes(o) && o.x > now.x - 100);
    for (const got of taken) {
      if (got.kind === 'wind') {
        blown = true;
        assert.ok(now.wind > 4.5, 'the wind has just begun');
      } else if (got.kind === 'star' && L.wind === 0 && taken.length === 1 && now.streak === L.streak) {
        starred = true;
        assert.ok(round.score - before === 5 || round.score - before === 6, `a star gave ${round.score - before}`);
      } else if (got.kind === 'star' && L.wind > 0.5 && L.wind < 4 && taken.length === 1 && now.streak === L.streak) {
        doubled = true;
        assert.ok(round.score - before >= 10 && round.score - before <= 12, `a star in the wind gave ${round.score - before}`);
        assert.ok(now.speed > 290 * 1.3, 'the wind speeds it up');
      }
    }
  }
  assert.ok(starred && blown && doubled, `a star (${starred}), a tailwind (${blown}) and a star in it (${doubled}) within two minutes`);
});

// Points the plane into the next danger it comes to.
function intoDanger(L) {
  const o = L.hazards.filter((h) => L.boxOf(h, L.x).r > L.x - 20).sort((a, b) => a.x - b.x)[0];
  if (!o) return 450;
  const b = L.boxOf(o, o.x);
  return Math.min(BOTTOM, (b.t + Math.min(b.b, 900)) / 2);
}

test('flying into something costs one life, and then nothing can hurt for a couple of seconds', () => {
  const buzzes = [];
  const round = start('normal', 2, { buzz: (p) => buzzes.push(p) });
  assert.equal(round.lives, 4);
  fly(round, 60, intoDanger, () => round.lives < 4);
  assert.equal(round.lives, 3);
  assert.equal(buzzes[buzzes.length - 1], 1, 'the phone buzzes hard');
  const safe = round.look().invulnerable;
  assert.ok(safe > 1.5 && safe < 3, `safe for ${safe} s`);
  // Still in it, or in the next one: nothing more is lost until that time is up.
  fly(round, safe - 0.1, intoDanger);
  assert.equal(round.lives, 3);
  fly(round, 30, intoDanger, () => round.lives < 3);
  assert.equal(round.lives, 2);
});

test('a hit takes the ring streak away', () => {
  const round = start('normal', 2);
  let before = 0, missed = 0, hit = false;
  for (let i = 0; i < 90 * 60 && !round.over && !hit; i++) {
    const L = round.look(), ring = nextRing(L);
    const o = L.hazards.filter((h) => L.boxOf(h, L.x).r > L.x - 20).sort((a, b) => a.x - b.x)[0];
    // Thread rings until a danger is the next thing along, with a streak in hand: then into it.
    const b = o && L.boxOf(o, o.x);
    const into = L.streak >= 2 && b && (!ring || ring.x > b.r) && b.l - L.x < 500;
    before = L.streak;
    missed = L.rings.filter((r) => r.state === 2).length;
    const lives = round.lives;
    step(round, into ? intoDanger(L) : (ring ? ring.y : onLine(L)));
    hit = round.lives < lives && before >= 2;
  }
  assert.ok(hit, 'no hit with a streak in hand');
  // The hit took it, not a ring missed in the same step.
  assert.equal(round.look().rings.filter((r) => r.state === 2).length, missed, 'no ring was missed in that step');
  assert.equal(round.look().streak, 0);
});

test('a heart gives a lost life back, and never more lives than the round began with', () => {
  const round = start('easy', 4);
  fly(round, 60, intoDanger, () => round.lives < 5);
  assert.equal(round.lives, 4);
  // Now fly as the demo does, until a heart has been picked up.
  let before = round.lives, healed = false;
  for (let i = 0; i < 150 * 60 && !round.over && !healed; i++) {
    const L = round.look(), heart = L.items.find((it) => it.kind === 'heart' && it.x > L.x && it.x - L.x < 250);
    before = round.lives;
    step(round, heart ? heart.y : round.auto().py);
    healed = !!heart && !round.look().items.includes(heart) && heart.x > round.look().x - 100;
  }
  assert.ok(healed, 'no heart came by');
  assert.equal(round.lives, before + 1);
  assert.ok(round.lives <= 5);
});

test('a plane that keeps flying into things runs out of lives, falls, and the round is over', () => {
  for (const [level, lives] of [['easy', 5], ['normal', 4], ['hard', 3]]) {
    const round = start(level, 6);
    assert.equal(round.lives, lives);
    fly(round, 200, intoDanger, () => round.lives === 0);
    assert.equal(round.lives, 0);
    assert.equal(round.over, false, 'it falls before the round ends');
    const fell = fly(round, 5, () => 450);
    assert.equal(round.over, true);
    assert.ok(fell > 0.5 && fell < 2, `it fell for ${fell} s`);
    assert.ok(!round.won);
    const score = round.score;
    step(round, 450);
    assert.equal(round.score, score);
    // What is left is a still sky: the last "Bump!" does not hang in it for good.
    const g = stubContext();
    round.draw(g, 12);
    assert.equal(g.calls.fillText, undefined, `${level}: words still hang in the sky`);
  }
});

test('the round is over only once the plane has fallen out of the picture', () => {
  for (const level of PS.ARCADE_LEVELS) {
    // Shot down at the very top of the sky: the longest fall there is.
    const round = start(level, 5);
    fly(round, 600, () => 0);
    assert.equal(round.over, true);
    assert.ok(round.look().y > 900 + 60, `${level}: the round ended with the plane at ${round.look().y}`);
    round.draw(stubContext(), 3);
  }
});

test('the levels differ, and a round gets faster and fuller as it goes', () => {
  const speed = {}, first = {};
  for (const level of PS.ARCADE_LEVELS) {
    const round = start(level, 9);
    step(round, 450);
    speed[level] = round.look().speed;
    // Ten gentle seconds: nothing to hit comes by before then.
    fly(round, 9, onLine, (L) => L.hazards.some((o) => L.boxOf(o, o.x).l < L.x));
    first[level] = round.look().time;
    assert.ok(first[level] > 8.5, `${level}: something to hit after ${first[level]} s`);
  }
  assert.ok(speed.easy < speed.normal && speed.normal < speed.hard, JSON.stringify(speed));

  // On Easy the demo pilot lasts: count what it meets early and late.
  const round = start('easy', 9);
  const seen = new Set();
  const met = (from, to) => {
    fly(round, from - round.look().time, () => round.auto().py);
    const before = seen.size;
    while (round.look().time < to && !round.over) {
      for (const o of round.look().hazards) seen.add(o);
      step(round, round.auto().py);
    }
    return seen.size - before;
  };
  const early = met(15, 55), v0 = round.look().speed, late = met(130, 170);
  assert.equal(round.over, false, 'the demo pilot fell on Easy');
  assert.ok(round.look().speed > v0 * 1.1, `speed ${v0} -> ${round.look().speed}`);
  assert.ok(late > early * 1.3, `${early} things to dodge early, ${late} late`);
});

test('a round never stops getting faster, so that even the steadiest pilot comes down in the end', () => {
  for (const [level, minutes] of [['easy', 15], ['normal', 8], ['hard', 5]]) {
    const round = start(level, 1);
    // The speed with no tailwind in it: the first there is once the sky has filled twice over,
    // and the last before the plane comes down.
    let t = 0, calm = 0, first = null, last = null;
    while (t < minutes * 60 && !round.over) {
      step(round, steady(round));
      t += DT;
      const L = round.look(), far = L.metres / FULL[level];
      calm = L.wind > 0 ? 0 : calm + DT;
      if (calm > 2 && far >= 2 && round.lives > 0) {
        last = { far, speed: L.speed };
        first = first || last;
      }
    }
    assert.ok(first && last.far - first.far > 0.5, `${level}: the steadiest pilot got no further than ${round.look().metres} m`);
    assert.ok(last.speed > first.speed * (1 + 0.1 * (last.far - first.far)),
      `${level}: speed ${first.speed} at ${first.far} skies, ${last.speed} at ${last.far}`);
    assert.equal(round.over, true, `${level}: still flying after ${minutes} minutes`);
  }
});

test('no heart comes any more once the sky is full', () => {
  const round = start('hard', 1);
  fly(round, 150, () => steady(round), (L) => L.metres > FULL.hard);
  assert.equal(round.over, false);
  // A life lost from here on stays lost: fly into something, then on for a minute.
  const lives = round.lives;
  fly(round, 30, intoDanger, () => round.lives < lives);
  assert.equal(round.lives, lives - 1);
  let t = 0;
  while (t < 60 && !round.over) {
    const late = round.look().items.find((it) => it.kind === 'heart' && it.x > FULL.hard * M);
    assert.ok(!late, `a heart at ${late && late.x / M} m`);
    step(round, steady(round));
    t += DT;
  }
  assert.ok(round.lives < lives);
});

test('nothing deadly is ever in a ring, and there is always a way past', () => {
  for (const level of PS.ARCADE_LEVELS) {
    const random = rng(21);
    let round = def.play(PS.arcadeEnv(level, { random })), rings = 0;
    for (let i = 0; i < 150 * 60; i++) {
      const L = round.look();
      // Each ring, as the plane comes to it: wherever in its opening the plane goes through.
      for (const r of L.rings) {
        if (r.state !== 0 || r.x < L.x || r.x - L.x > L.speed * DT) continue;
        rings++;
        for (let dy = -RING_OPEN; dy <= RING_OPEN; dy += 13) {
          for (const o of L.hazards) {
            assert.ok(!L.hits(o, r.x, r.y + dy), `${level}: a ${o.kind} in a ring, ${dy} from its middle, at ${L.time.toFixed(1)} s`);
          }
        }
      }
      // Never a wall: some height at which the plane is touched by nothing, right now.
      if (i % 3 === 0) {
        let free = false;
        for (let y = TOP; y <= BOTTOM && !free; y += 10) free = !L.hazards.some((o) => L.hits(o, L.x, y));
        assert.ok(free, `${level}: no way through at ${L.time.toFixed(1)} s`);
      }
      step(round, round.auto().py);
      if (round.over) round = def.play(PS.arcadeEnv(level, { random }));
    }
    assert.ok(rings > 60, `${level}: only ${rings} rings in 150 s`);
  }
});

test('a careful pilot who keeps to the line and flies round what is on it loses no life', () => {
  // The demo pilot without the wavering hand: the line when nothing is next, never a moment late.
  const round = start('normal', 12);
  fly(round, 60, () => steady(round));
  assert.equal(round.lives, 4);
  assert.ok(round.score > 1500, `scored ${round.score}`);
});
