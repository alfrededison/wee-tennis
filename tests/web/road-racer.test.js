// Run with: node --test tests/web/road-racer.test.js
// Road Racer's rules: what steers, what scores, what costs a life, how the round ends and how it
// gets harder.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { stubContext, rng, inputAt } = require('./stub-canvas.js');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'physics.js', 'games.js', 'menu.js', 'games/road-racer.js']) require(path.join(js, f));
const PS = globalThis.PS;
const def = PS.GAMES['road-racer'];

const DT = 1 / 60;
const ROAD_L = 425, ROAD_R = 1175, KERB = 30, CAR_W = 78;
const STRAIGHT = inputAt(800, 450);

function start(level, seed, over) {
  return def.play(PS.arcadeEnv(level || 'normal', Object.assign({ random: rng(seed || 1) }, over)));
}

// Drives for `secs`. `input` is what the hand does (or a function of the round giving that);
// with `alone` the road is kept clear of everything the test did not put there itself.
function drive(round, secs, input, alone) {
  for (let i = 0; i < Math.round(secs / DT) && !round.over; i++) {
    if (alone) {
      for (let k = round.traffic.length - 1; k >= 0; k--) if (!alone.includes(round.traffic[k])) round.traffic.splice(k, 1);
      for (let k = round.pickups.length - 1; k >= 0; k--) if (!alone.includes(round.pickups[k])) round.pickups.splice(k, 1);
    }
    round.update(DT, typeof input === 'function' ? input(round) : input);
  }
}

const byItself = (round) => { const w = round.auto(); return inputAt(w.px, w.py, { fire: !!w.fire }); };

// A sure hand that takes the car to `x` and then lets the wheel go: the pointer wanted for the
// sideways speed that gets it there (the wheel's curve, backwards).
function steerTo(x) {
  return (round) => {
    const v = Math.max(-620, Math.min(620, (x - round.x) * 5)), turn = Math.abs(v) / 620;
    return inputAt(800 + (turn < 1e-6 ? 0 : Math.sign(v) * (0.1 + 0.9 * Math.pow(turn, 0.8))) * 800, 450);
  };
}

// A canvas that also writes down what it was told, to compare one picture with another.
function recorder() {
  const g = stubContext(), log = [];
  return new Proxy(g, {
    get(target, key) {
      if (key === 'log') return log;
      const v = target[key];
      if (typeof v !== 'function' || typeof key !== 'string') return v;
      return (...args) => { log.push(`${key}(${args.join(',')})`); return v(...args); };
    },
    set(target, key, value) { log.push(`${key}=${value}`); target[key] = value; return true; },
  });
}
const picture = (round, now) => { const g = recorder(); round.draw(g, now); return g.log; };
const kmh = (round) => Number(round.status().split(' ')[0]);

test('it is on the menu with a Boost button, and the road driven is the score', () => {
  assert.equal(def.title, 'Road Racer');
  assert.equal(def.action, 'Boost');
  const round = start('normal');
  assert.match(round.status(), /^\d+ km\/h$/);
  drive(round, 5, STRAIGHT, []);
  // Five seconds at 80 km/h and a little is a hundred and some metres.
  assert.ok(round.score > 105 && round.score < 125, `score ${round.score}`);
  assert.ok(kmh(round) >= 80 && kmh(round) <= 84, round.status());
  assert.equal(round.lives, 3);
});

test('the phone is a steering wheel: turned it moves the car, centred the car stays where it is', () => {
  const round = start('normal');
  drive(round, 2, STRAIGHT, []);
  assert.equal(round.x, 800);
  // A hand that is not quite still drives straight.
  drive(round, 2, inputAt(800 + 60, 450), []);
  assert.equal(round.x, 800);
  drive(round, 2, inputAt(800, 450, { roll: -0.08 }), []);
  assert.equal(round.x, 800);

  // Pointing left drifts the car left for as long as it is pointed; back in the middle it stays there.
  drive(round, 0.5, inputAt(400, 450), []);
  const left = round.x;
  assert.ok(left < 760, `x ${left}`);
  drive(round, 1, STRAIGHT, []);
  const settled = round.x;
  assert.ok(settled < left);
  drive(round, 2, STRAIGHT, []);
  assert.ok(Math.abs(round.x - settled) < 0.5, 'the car came back by itself');

  // The twist alone steers, and with the pointer the two add up (here: to nothing).
  drive(round, 0.5, inputAt(800, 450, { roll: 0.6 }), []);
  const right = round.x;
  assert.ok(right > settled + 40, `x ${right}`);
  drive(round, 1, STRAIGHT, []);
  const again = round.x;
  drive(round, 1, inputAt(400, 450, { roll: 0.5 }), []);
  assert.ok(Math.abs(round.x - again) < 0.5);
});

test('the car stays on the road and its kerbs, and the kerb slows it and pays nothing', () => {
  const round = start('normal');
  drive(round, 3, STRAIGHT, []);
  const onRoad = round.speed;
  drive(round, 4, inputAt(0, 450, { roll: -1 }), []);
  assert.ok(round.x - CAR_W / 2 >= ROAD_L - KERB - 0.001 && round.x < ROAD_L + CAR_W / 2, `x ${round.x}`);
  assert.ok(round.speed < onRoad * 0.8, `${round.speed} on the kerb, ${onRoad} on the road`);
  // ... and earns nothing: only road driven is scored.
  const rested = round.score;
  drive(round, 3, inputAt(0, 450, { roll: -1 }), []);
  assert.equal(round.score, rested, 'the kerb paid');
  drive(round, 6, inputAt(1600, 450, { roll: 1 }), []);
  assert.ok(round.x + CAR_W / 2 <= ROAD_R + KERB + 0.001 && round.x > ROAD_R - CAR_W / 2, `x ${round.x}`);
  const crossed = round.score;
  assert.ok(crossed > rested, 'the road between the kerbs did not pay');
  drive(round, 3, inputAt(1600, 450, { roll: 1 }), []);
  assert.equal(round.score, crossed, 'the kerb paid');
  // Back on the road it picks up again.
  drive(round, 0.6, inputAt(400, 450), []);
  drive(round, 4, STRAIGHT, []);
  assert.ok(round.speed > onRoad);
  assert.ok(round.score > crossed + 80, `score ${round.score} after ${crossed}`);
});

test('the kerb is no hiding place: the outside lane\'s traffic hits a car hard against its edge', () => {
  for (const [px, lane] of [[0, 0], [1600, 4]]) {
    const hand = inputAt(px, 450);
    const round = start('normal');
    drive(round, 4, hand, []);
    // The narrowest of the traffic, in the lane beside the kerb.
    const c = round.putCar('car', lane, round.y - 300, round.speed * 0.5);
    drive(round, 4, hand, [c]);
    assert.equal(round.lives, 2, `a car in lane ${lane} drove past a car parked at x ${round.x}`);
    assert.ok(c.wrecked);
  }
  // So a wheel held hard over is a round that ends, like any other (and, the kerb paying
  // nothing, a poor one).
  for (const level of PS.ARCADE_LEVELS) {
    for (const px of [0, 1600]) {
      for (let seed = 1; seed <= 3; seed++) {
        const round = start(level, seed);
        drive(round, 600, inputAt(px, 450));
        assert.ok(round.over, `${level}, seed ${seed}: ten minutes on the kerb at x ${round.x} with ${round.lives} lives left`);
      }
    }
  }
});

test('nor is the line between two lanes: there a van in either of them hits', () => {
  for (const line of [575, 725, 875, 1025]) {
    for (const side of [-1, 1]) {
      const round = start('normal'), lane = (line + side * 75 - ROAD_L - 75) / 150;
      drive(round, 3, steerTo(line), []);
      assert.ok(Math.abs(round.x - line) < 0.5, `x ${round.x}`);
      const van = round.putCar('van', lane, round.y - 300, round.speed * 0.5);
      drive(round, 3, STRAIGHT, [van]);
      assert.equal(round.lives, 2, `a van in lane ${lane} drove past a car at x ${round.x}`);
    }
  }
  // Parked astride the first of them, where the lorries never come, the round still ends.
  for (const level of PS.ARCADE_LEVELS) {
    for (let seed = 1; seed <= 3; seed++) {
      const round = start(level, seed);
      drive(round, 3, steerTo(575));
      drive(round, 600, STRAIGHT);
      assert.ok(round.over, `${level}, seed ${seed}: ten minutes at x ${round.x} with ${round.lives} lives left`);
    }
  }
});

test('running into traffic costs a life and speed, and then nothing can hit the car for a moment', () => {
  const buzzes = [];
  const round = start('normal', 1, { buzz: (p) => buzzes.push(p) });
  drive(round, 2, STRAIGHT, []);
  const before = round.speed, score = round.score;
  const ahead = round.putCar('van', 2, round.y - 300, round.speed * 0.5);
  for (let i = 0; i < 3 / DT && round.lives === 3; i++) drive(round, DT, STRAIGHT, [ahead]);
  assert.equal(round.lives, 2);
  assert.ok(ahead.wrecked);
  assert.ok(buzzes.includes(1), 'the phone did not buzz');
  assert.ok(round.score >= score);
  assert.ok(round.blink > 1.5, 'no time to recover');
  drive(round, 0.2, STRAIGHT, [ahead]);
  assert.ok(round.speed < before * 0.6, `${round.speed} after the crash, ${before} before`);

  // A car right on top of it does nothing while it blinks.
  const second = round.putCar('car', 2, round.y, round.speed);
  drive(round, 0.5, STRAIGHT, [second]);
  assert.equal(round.lives, 2, 'hit again while it blinked');
  assert.ok(!second.wrecked);

  // Once that is over the next car counts again.
  drive(round, 4, STRAIGHT, []);
  assert.equal(round.blink, 0);
  const third = round.putCar('lorry', 2, round.y - 400, round.speed * 0.5);
  drive(round, 3, STRAIGHT, [third]);
  assert.equal(round.lives, 1);
});

test('a car beside the player is not a crash, and a close shave at speed pays', () => {
  const passed = (dx) => {
    const round = start('normal', 3);
    drive(round, 1.5, STRAIGHT, []);
    const c = round.putCar('car', 3, round.y - 320, round.speed * 0.5);
    c.x = round.x + dx;
    drive(round, 2.5, STRAIGHT, [c]);
    assert.equal(round.lives, 3, `hit a car ${dx} to the side`);
    return round.score;
  };
  // A lane away is ordinary driving; a hand's breadth is worth something.
  assert.equal(passed(CAR_W + 15) - passed(150), 30);
  assert.equal(passed(-(CAR_W + 15)) - passed(-150), 30);
});

test('coins score, and a can fills the nitro', () => {
  const round = start('normal');
  drive(round, 2, STRAIGHT, []);
  const plain = start('normal');
  drive(plain, 3, STRAIGHT, []);
  const coins = [0, 1, 2].map((i) => round.putPickup('coin', 2, round.y - 200 - i * 120));
  const missed = round.putPickup('coin', 0, round.y - 200);
  drive(round, 1, STRAIGHT, coins.concat(missed));
  assert.equal(round.score - plain.score, 75);
  assert.equal(round.pickups.length, 0, 'what was passed is still kept');

  // A coin is taken by a car well on its way over to it, as a lagging pointer leaves it.
  const reached = round.putPickup('coin', 3, round.y - 200);
  reached.x = round.x + 110;
  const had = round.score;
  drive(round, 0.5, STRAIGHT, [reached]);
  assert.ok(!round.pickups.includes(reached) && round.score >= had + 25, 'a coin 110 to the side was left lying');

  drive(round, 1.5, inputAt(800, 450, { fire: true }), []);
  const low = round.nitro;
  const can = round.putPickup('fuel', 2, round.y - 200);
  drive(round, 1, STRAIGHT, [can]);
  assert.ok(round.nitro > low + 0.4 && round.nitro <= 1, `${low} -> ${round.nitro}`);

  // A can is taken from the lane beside the car as well, which a phone cannot cross in the time
  // it is in view; a coin is not, and nor is a can two lanes off.
  drive(round, 1.5, inputAt(800, 450, { fire: true }), []);
  const lower = round.nitro;
  const beside = round.putPickup('fuel', 3, round.y - 200), coin = round.putPickup('coin', 1, round.y - 200);
  const far = round.putPickup('fuel', 0, round.y - 200);
  while (coin.y < round.y + 100) drive(round, DT, STRAIGHT, [beside, coin, far]);
  assert.ok(!round.pickups.includes(beside), 'the can in the next lane was left lying');
  assert.ok(round.nitro > lower + 0.4, `${lower} -> ${round.nitro}`);
  assert.ok(round.pickups.includes(coin), 'a coin in the next lane was taken');
  assert.ok(round.pickups.includes(far), 'a can two lanes away was taken');
});

test('the faster the road, the further apart a row of coins is laid, to leave time to get over to it', () => {
  // How far apart the coins of each row are when it is put on the road.
  const rows = (level, from, to) => {
    const round = start(level, 4), seen = new Set(), apart = [];
    for (let i = 0; i < to / DT; i++) {
      round.traffic.length = 0;
      round.update(DT, STRAIGHT);
      const fresh = round.pickups.filter((p) => p.kind === 'coin' && !seen.has(p)).sort((a, b) => b.y - a.y);
      for (const p of fresh) seen.add(p);
      if (i * DT >= from) for (let k = 1; k < fresh.length; k++) apart.push(Math.round(fresh[k - 1].y - fresh[k].y));
    }
    return apart;
  };
  const early = rows('normal', 0, 25), late = rows('normal', 100, 130), flatOut = rows('hard', 100, 130);
  assert.ok(early.length > 5 && late.length > 5 && flatOut.length > 5);
  assert.ok(early.every((d) => d >= 125 && d < 130), `at the start: ${early}`);
  assert.ok(late.every((d) => d > 185 && d <= 220), `after a hundred seconds: ${late}`);
  assert.ok(flatOut.every((d) => d === 220), `on Hard: ${flatOut}`);
});

test('nitro is a burst of speed that runs out and comes back slowly', () => {
  const round = start('normal');
  drive(round, 2, STRAIGHT, []);
  const cruising = round.speed, tank = round.nitro;
  assert.ok(tank > 0.5 && !round.boosting);
  drive(round, 1, inputAt(800, 450, { fire: true }), []);
  assert.ok(round.boosting);
  assert.ok(round.speed > cruising * 1.35, `${round.speed} against ${cruising}`);
  assert.ok(round.nitro < tank - 0.2);
  for (let i = 0; i < 3 / DT && round.boosting; i++) drive(round, DT, inputAt(800, 450, { fire: true }), []);
  assert.ok(!round.boosting, 'the tank never ran dry');
  assert.ok(round.nitro < 0.01, `nitro ${round.nitro}`);
  // Still held, it does not splutter on the dregs.
  for (let i = 0; i < 2 / DT; i++) {
    drive(round, DT, inputAt(800, 450, { fire: true }), []);
    assert.ok(!round.boosting);
  }
  assert.ok(round.speed < cruising * 1.1);
  drive(round, 8, STRAIGHT, []);
  assert.ok(round.nitro > 0.25 && round.nitro < 0.45, `nitro ${round.nitro}`);
  drive(round, 0.5, inputAt(800, 450, { fire: true }), []);
  assert.ok(round.boosting);
});

test('the round ends when the lives are gone: four on Easy, three otherwise', () => {
  for (const [level, lives] of [['easy', 4], ['normal', 3], ['hard', 3]]) {
    const round = start(level, 5);
    assert.equal(round.lives, lives);
    let crashes = 0, had = round.lives;
    for (let i = 0; i < 300 / DT && !round.over; i++) {
      round.update(DT, STRAIGHT);
      if (round.lives < had) { crashes++; had = round.lives; }
    }
    assert.ok(round.over, `${level}: five minutes without steering and still driving`);
    assert.equal(round.lives, 0);
    assert.equal(crashes, lives);
    assert.ok(!round.won);
    const score = round.score;
    assert.ok(score > 0);
    drive(round, 1, STRAIGHT);
    assert.equal(round.score, score);
  }
});

test('it gets faster and busier as it goes, and the levels differ', () => {
  // Driven by itself, with lives to spare: the cruising speed, how many cars came by, and how
  // many of them got as far as the player.
  const measure = (level, from, to) => {
    const round = start(level, 11), seen = new Set(), met = new Set();
    let fastest = 0, first = Infinity;
    for (let i = 0; i < to / DT; i++) {
      round.lives = 9;
      const want = byItself(round);
      want.fire = false;
      round.update(DT, want);
      if (i * DT < from) continue;
      fastest = Math.max(fastest, round.speed);
      for (const c of round.traffic) {
        seen.add(c);
        if (c.y > round.y - 200) { met.add(c); first = Math.min(first, i * DT); }
      }
    }
    return { fastest, cars: seen.size, met: met.size, first };
  };
  const early = measure('normal', 0, 30), late = measure('normal', 90, 120);
  assert.ok(late.fastest > early.fastest * 1.4, `${early.fastest} -> ${late.fastest}`);
  assert.ok(late.cars > early.cars * 1.5, `${early.cars} cars -> ${late.cars}`);
  const easy = measure('easy', 0, 60), hard = measure('hard', 0, 60);
  assert.ok(easy.fastest < early.fastest && hard.fastest > easy.fastest * 1.3);
  assert.ok(hard.cars > easy.cars * 1.4, `${easy.cars} cars on Easy, ${hard.cars} on Hard`);
  // The first ten seconds are gentle everywhere: an empty road to begin with, then a car or four.
  for (const level of PS.ARCADE_LEVELS) {
    const opening = measure(level, 0, 10);
    assert.ok(opening.first > 3.5 && opening.met <= 5, `${level}: ${opening.met} cars, the first after ${opening.first} s`);
  }
});

test('traffic keeps to its lanes, signals before it changes, and never shuts the whole road', () => {
  for (const level of PS.ARCADE_LEVELS) {
    const round = start(level, 21), signalled = new Set();
    let changes = 0;
    for (let i = 0; i < 180 / DT; i++) {
      round.lives = 9;
      round.update(DT, byItself(round));
      for (const c of round.traffic) {
        if (c.wrecked) continue;
        assert.ok(c.x - c.w / 2 >= ROAD_L && c.x + c.w / 2 <= ROAD_R, 'traffic off the road');
        if (c.turn && c.turnT > 0) signalled.add(c);
        if (c.turn && c.turnT <= 0 && !c.moving) {
          c.moving = true;
          changes++;
          assert.ok(signalled.has(c), 'a lane change without its indicator');
        }
        if (!c.turn) c.moving = false;
      }
      if (i % 6) continue;
      // Across any line of the road ahead there is a gap the car fits through.
      for (let y = -200; y < round.y; y += 25) {
        const row = round.traffic.filter((c) => !c.wrecked && Math.abs(c.y - y) < c.len / 2 + 71).sort((a, b) => a.x - b.x);
        let edge = ROAD_L, widest = 0;
        for (const c of row) { widest = Math.max(widest, c.x - c.w / 2 - edge); edge = c.x + c.w / 2; }
        widest = Math.max(widest, ROAD_R - edge);
        assert.ok(widest >= CAR_W + 40, `${level}: no way through after ${(i * DT).toFixed(1)} s`);
      }
      assert.ok(round.traffic.length <= 18 && round.pickups.length <= 16);
    }
    assert.ok(changes > 0, `${level}: nobody changed lane in three minutes`);
  }
});

test('above Easy a car joins in a new lane only while two lanes at most are taken, all the way down to the player', () => {
  // The lanes a car takes up: the one it is in, and the one it is indicating or moving into.
  const holds = (c, lane) => Math.abs(c.x - (ROAD_L + 150 * (lane + 0.5))) < 105
    || (c.turn !== 0 && (c.turnT > 0 ? c.lane + c.turn : c.lane) === lane);
  for (const level of ['normal', 'hard']) {
    const round = start(level, 21), known = new Set();
    let joined = 0, fresh = 0;
    for (let i = 0; i < 150 / DT; i++) {
      round.lives = 9;
      // The road as it was when the newcomer was let on.
      const was = round.traffic.filter((c) => !c.wrecked).map((c) => ({ x: c.x, y: c.y, lane: c.lane, turn: c.turn, turnT: c.turnT }));
      round.update(DT, byItself(round));
      for (const c of round.traffic) {
        if (known.has(c)) continue;
        known.add(c);
        joined++;
        const taken = new Set();
        for (const o of was) {
          if (o.y >= round.y + 90) continue;               // gone by the player
          for (let lane = 0; lane < 5; lane++) if (holds(o, lane)) taken.add(lane);
        }
        if (taken.has(c.lane)) continue;
        fresh++;
        assert.ok(taken.size <= 2, `${level}: a ${c.kind} joined in lane ${c.lane} after ${(i * DT).toFixed(1)} s with lanes ${[...taken]} taken`);
      }
    }
    assert.ok(joined > 60 && fresh > 15, `${level}: ${joined} joined, ${fresh} of them in a lane of their own`);
  }
});

test('its own player steers round the traffic, collects, boosts, and far outlasts a hand that never moves', () => {
  for (const level of PS.ARCADE_LEVELS) {
    let own = 0, idle = 0, boosted = false, weaved = false;
    for (let seed = 1; seed <= 3; seed++) {
      const a = start(level, seed), b = start(level, seed);
      for (let i = 0; i < 240 / DT && !a.over; i++) {
        const want = byItself(a);
        assert.ok(want.px >= 0 && want.px <= 1600 && want.py >= 0 && want.py <= 900);
        a.update(DT, want);
        boosted = boosted || a.boosting;
        weaved = weaved || Math.abs(a.x - 800) > 140;
      }
      drive(b, 240, STRAIGHT);
      own += a.score;
      idle += b.score;
    }
    assert.ok(boosted && weaved, level);
    assert.ok(own > idle * 2.5, `${level}: ${own} by itself, ${idle} without steering`);

    // It goes out of its way for what lies on the road: a row of coins one lane to the right of
    // an empty road is driven over, not past.
    const noBoost = (round) => { const w = round.auto(); return inputAt(w.px, w.py); };
    const went = start(level), stayed = start(level);
    drive(went, 2, noBoost, []);
    drive(stayed, 2, noBoost, []);
    const coins = [0, 1, 2].map((i) => went.putPickup('coin', 3, went.y - 600 - i * 125));
    drive(went, 4, noBoost, coins);
    drive(stayed, 4, noBoost, []);
    assert.equal(went.score - stayed.score, 75, `${level}: the coins beside it were left lying`);
    assert.ok(Math.abs(went.x - 950) < 20 && Math.abs(stayed.x - 800) < 20, `${level}: x ${went.x} and ${stayed.x}`);
  }
});

test('every moment of it can be drawn: driving, boosting, on the kerb, crashed and over', () => {
  const round = start('hard', 9);
  const paint = (now) => {
    const g = stubContext();
    round.draw(g, now);
    assert.ok(g.calls.fillRect > 20);
    assert.equal(g.calls.save, g.calls.restore);
    assert.equal(g.globalAlpha === undefined ? 1 : g.globalAlpha, 1);
  };
  paint(0);                                    // while it counts in
  for (let i = 0; i < 200 / DT && !round.over; i++) {
    const t = i * DT;
    // A hand all over the place, on the button half the time.
    round.update(DT, inputAt(800 + 790 * Math.sin(t * 0.9), 450, { roll: Math.sin(t * 0.4), fire: Math.sin(t * 2) > 0 }));
    if (i % 7 === 0) paint(t);
  }
  assert.ok(round.over);
  paint(500);
});

test('a round that stands still is a picture that stands still: paused after a crash, and over', () => {
  // The view knocked off centre is the first thing a picture does; the red of a crash is a fill.
  const knocked = (log) => /^translate\(/.test(log[1]);
  const red = (log) => log.some((c) => /^fillStyle=rgba\(255,60,40/.test(c));

  // Paused a moment after a crash: the picture of the last update still has the knock and the
  // red in it. Those after it have neither and are all the same, however long the pause, and
  // both are back when the round goes on.
  const round = start('normal');
  drive(round, 2, STRAIGHT, []);
  const ahead = round.putCar('car', 2, round.y - 300, round.speed * 0.5);
  for (let i = 0; i < 3 / DT && round.lives === 3; i++) drive(round, DT, STRAIGHT, [ahead]);
  assert.equal(round.lives, 2);
  drive(round, 0.1, STRAIGHT, [ahead]);
  const live = picture(round, 10);
  assert.ok(knocked(live) && red(live), 'no crash in the picture to test with');
  const paused = picture(round, 10 + 1 / 60);
  assert.ok(!knocked(paused), 'the view stayed off centre while paused');
  assert.ok(!red(paused), 'the red of the crash stayed on while paused');
  assert.deepEqual(picture(round, 10 + 2 / 60), paused);
  assert.deepEqual(picture(round, 700), paused);
  drive(round, DT, STRAIGHT, [ahead]);
  const resumed = picture(round, 700);
  assert.ok(knocked(resumed) && red(resumed), 'the crash was cut short by the pause');
  // The same on the kerb, whose rumble shakes the view a little.
  drive(round, 4, inputAt(0, 450), []);
  let rumbled = false;
  for (let i = 0; i < 30 && !rumbled; i++) {
    drive(round, DT, inputAt(0, 450), []);
    rumbled = knocked(picture(round, 800));
  }
  assert.ok(rumbled, 'no rumble to test with');
  assert.ok(!knocked(picture(round, 800)) && !knocked(picture(round, 900)), 'the view stayed off centre while paused on the kerb');

  // Over with the nitro burning and the wheel hard over: once the wreck has flown off, nothing
  // moves, nothing is washed red, the view is square and no flame or wind is left in the air.
  const last = start('normal');
  const flatOut = inputAt(800, 450, { fire: true });
  // The wind is the only thing drawn 5 wide; a flame is a point out behind one of the exhausts.
  const wind = (log) => log.filter((c) => /^fillRect\([^,]*,[^,]*,5,/.test(c)).length;
  const flames = (log) => log.filter((c) => /^lineTo\(-?19,/.test(c) && Number(c.split(',')[1].slice(0, -1)) > 71).length;
  drive(last, 1, flatOut, []);
  assert.ok(last.boosting);
  const burning = picture(last, 1);
  assert.ok(wind(burning) > 10 && flames(burning) === 4, `${wind(burning)} streaks and ${flames(burning)} flames while it burns`);
  last.lives = 1;
  const wall = last.putCar('lorry', 2, last.y - 400, last.speed * 0.4);
  drive(last, 3, flatOut, [wall]);
  assert.ok(last.over);
  picture(last, 100);                           // the picture's own clock starts at the first one
  const calm = picture(last, 110);
  assert.deepEqual(picture(last, 170), calm);
  assert.ok(!red(calm), 'the red of the crash stayed on');
  assert.ok(!knocked(calm), 'the view stayed shaken off centre');
  assert.equal(wind(calm), 0, 'the wind stayed in the air');
  assert.equal(flames(calm), 0, 'the flames stayed lit');
});
