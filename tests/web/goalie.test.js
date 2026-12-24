// Run with: node --test tests/web/goalie.test.js
// Goalie: what is a save and what is a goal, what a save is worth, the shots that are let go, the
// end of the round, how it gets harder, and how the levels differ.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { stubContext, rng, inputAt } = require('./stub-canvas.js');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'physics.js', 'games.js', 'menu.js', 'games/goalie.js']) require(path.join(js, f));
const PS = globalThis.PS;
const def = PS.GAMES.goalie;

const DT = 1 / 60;
const MID = { x: 800, y: 470 };
const start = (level, seed, over) => def.play(PS.arcadeEnv(level, { random: rng(seed), ...over }));
const id = (shot) => `${shot.x}:${shot.y}`;

// Where the pointer goes for a shot: right on it, or the far corner of the goal from it.
const onIt = (shot) => [shot.x, shot.y];
const away = (shot) => [shot.x < MID.x ? 1450 : 150, shot.y < MID.y ? 790 : 215];

// Plays on, the pointer in the middle, until a shot is on its way, and says how many frames that
// took. A round that makes no shot, or has ended, fails the test here and does not hang it.
function framesToShot(round) {
  let frames = 0;
  while (!round.shots().length) {
    assert.ok(!round.over && ++frames < 600, 'no shot came');
    round.update(DT, inputAt(MID.x, 520));
  }
  return frames;
}

function waitShot(round) {
  framesToShot(round);
  return round.shots()[0];
}

// Plays on until the next shot has been dealt with, the pointer held where aim(shot) says from the
// moment the striker starts his run. Returns the shot and what it changed.
function face(round, aim) {
  const shot = waitShot(round);
  let frames = 0;
  const before = { score: round.score, lives: round.lives }, [px, py] = aim(shot);
  while (!round.over && round.shots().some((s) => id(s) === id(shot))) {
    assert.ok(++frames < 1200, 'the shot never arrived');
    round.update(DT, inputAt(px, py));
  }
  return { shot, gained: round.score - before.score, lost: before.lives - round.lives };
}

// A canvas context that keeps every call, with the colour, the font and the alpha it was made in.
function recorder() {
  const log = [], state = { globalAlpha: 1 }, gradient = { addColorStop() {} };
  const own = { log, createLinearGradient: () => gradient, createRadialGradient: () => gradient };
  return new Proxy(own, {
    get(target, key) {
      if (key in target) return target[key];
      if (key in state || typeof key !== 'string') return state[key];
      return (...args) => { log.push({ fn: key, args, fill: String(state.fillStyle), alpha: state.globalAlpha }); };
    },
    set(target, key, value) { state[key] = value; return true; },
  });
}

// What of a goal is in the picture the round draws now: the view shaken off centre (a translate
// before anything but the background is painted), the red wash, words, a ball at its full size.
function goalOnScreen(round, now) {
  const g = recorder();
  round.draw(g, now);
  const fills = g.log.map((c, i) => (c.fn === 'fillRect' ? i : -1)).filter((i) => i >= 0), seen = [];
  if (g.log.slice(0, fills[1]).some((c) => c.fn === 'translate')) seen.push('shake');
  if (g.log.some((c) => c.fn === 'fillRect' && c.fill.startsWith('rgba(255,70,70'))) seen.push('wash');
  for (const c of g.log) if (c.fn === 'fillText') seen.push(c.args[0]);
  if (g.log.some((c) => c.fn === 'arc' && c.args[2] >= 45 && c.args[2] < 200)) seen.push('ball');
  return seen;
}

// What a save is worth before the streak: more the further out, most in the top corners.
function worth(x, y) {
  const side = Math.abs(x - MID.x) > 360, high = y < 320, low = y > 620;
  if (side && high) return 50;
  if (side && low) return 40;
  if (side || high) return 25;
  return low ? 20 : 10;
}

test('gloves on the ball as it arrives are a save, anywhere else it is a goal and a life', () => {
  const round = start('normal', 1);
  assert.equal(round.lives, 5);
  assert.equal(round.status(), '');
  let faced = face(round, onIt);
  assert.equal(faced.shot.wide, '');
  assert.ok(faced.gained >= 10 && faced.lost === 0, JSON.stringify(faced));
  assert.equal(round.status(), '1 save');
  face(round, onIt);
  assert.equal(round.status(), '2 saves');

  const score = round.score;
  faced = face(round, away);
  assert.deepEqual([faced.gained, faced.lost], [0, 1]);
  assert.equal(round.score, score);
  assert.equal(round.status(), '', 'a goal ends the streak');
});

test('the gloves ease to the pointer: they have to be sent in time', () => {
  // The pointer jumps on to the ball when `early` seconds of its flight are left.
  const late = (early) => {
    const round = start('normal', 3);
    const shot = waitShot(round), far = away(shot);
    let frames = 0;
    const step = (px, py) => {
      assert.ok(++frames < 1200, 'the shot never arrived');
      round.update(DT, inputAt(px, py));
    };
    while (round.shots().length && round.shots()[0].left > early) step(far[0], far[1]);
    while (round.shots().length) step(shot.x, shot.y);
    return round;
  };
  assert.equal(late(0.03).lives, 4, 'gloves that set off as the ball arrived still saved it');
  const inTime = late(0.4);
  assert.equal(inTime.lives, 5);
  assert.ok(inTime.score > 0);
});

test('a save is worth more in the corners, with a streak, and three times as much off a golden ball', () => {
  const round = start('normal', 5);
  let streak = 0, golden = 0, corners = 0, plain = 0;
  for (let i = 0; i < 120 && !round.over; i++) {
    const { shot, gained, lost } = face(round, onIt);
    assert.equal(lost, 0, `shot ${i} went in past gloves that were on it`);
    if (shot.wide) {
      assert.equal(gained, 0);
      continue;
    }
    streak++;
    const base = worth(shot.x, shot.y) + 5 * Math.min(streak - 1, 10);
    assert.equal(gained, shot.kind === 'gold' ? base * 3 : base, `shot ${i}: ${JSON.stringify(shot)}, streak ${streak}`);
    if (shot.kind === 'gold') golden++;
    if (worth(shot.x, shot.y) >= 40) corners++; else if (worth(shot.x, shot.y) === 10) plain++;
  }
  assert.ok(golden > 0 && corners > 0 && plain > 0, `golden ${golden}, corners ${corners}, plain ${plain}`);
  assert.equal(round.status(), streak + ' saves');
});

test('a shot that is going wide, over or on to a post is let go: no points, no life, the streak stays', () => {
  const kinds = new Set();
  for (const aim of [onIt, away]) {
    const round = start('normal', 11);
    for (let i = 0; i < 150 && !round.over; i++) {
      if (!waitShot(round).wide) { face(round, onIt); continue; }
      const status = round.status();
      const { shot, gained, lost } = face(round, aim);
      assert.deepEqual([gained, lost], [0, 0], JSON.stringify(shot));
      assert.equal(round.status(), status);
      // Off target means clear of the mouth of the goal (200..1400 across, 170..760 down).
      assert.ok(shot.x < 200 || shot.x > 1400 || shot.y < 120, JSON.stringify(shot));
      kinds.add(shot.wide);
    }
  }
  assert.deepEqual([...kinds].sort(), ['over', 'post', 'wide']);
});

test('a heart ball saved gives a life back; missed, it costs nothing', () => {
  for (const [aim, change] of [[onIt, 1], [away, 0]]) {
    const round = start('normal', 21);
    face(round, onIt);
    assert.equal(face(round, away).lost, 1);
    let heart = null;
    for (let i = 0; i < 200 && !heart; i++) {
      if (waitShot(round).kind === 'heart') heart = face(round, aim); else face(round, onIt);
    }
    assert.ok(heart, 'no heart ball came for a keeper who was a life down');
    assert.equal(round.lives, 4 + change);
    assert.equal(heart.lost + change, 0);
    assert.ok(change ? heart.gained > 0 : heart.gained === 0);
  }
  // With every life in hand there is nothing to give back, so no heart is sent.
  const full = start('normal', 21);
  for (let i = 0; i < 80; i++) assert.notEqual(face(full, onIt).shot.kind, 'heart');
  assert.equal(full.lives, 5);
});

test('the round ends once the last goal has played out, and then stands still', () => {
  const sounds = [], buzzes = [];
  const round = start('normal', 2, {
    sound: { tone: (...a) => sounds.push(a), noise: (...a) => sounds.push(a) }, buzz: (p) => buzzes.push(p),
  });
  let goals = 0;
  while (round.lives > 0) {
    const { shot, gained, lost } = face(round, away);
    assert.equal(gained, 0);
    if (!shot.wide && shot.kind !== 'heart') { assert.equal(lost, 1); goals++; }
  }
  assert.equal(goals, 5);
  // The goal that took the last life is on the screen now, and gets its second or so.
  assert.equal(round.over, false);
  assert.deepEqual(goalOnScreen(round, 5), ['shake', 'wash', 'Goal!', 'ball']);
  let frames = 0;
  while (!round.over) {
    assert.ok(++frames < 120, 'the round never ended');
    round.update(DT, inputAt(MID.x, MID.y));
    assert.equal(round.shots().length, 0, 'a shot was made after the last life had gone');
  }
  assert.ok(frames * DT > 1.2 && frames * DT < 1.4, `the last goal was given ${(frames * DT).toFixed(2)} s`);
  assert.deepEqual([round.lives, round.score, round.won], [0, 0, undefined]);
  assert.ok(sounds.length >= 5 && buzzes.length === 5 && buzzes.every((p) => p === 1));
  for (const args of sounds) for (const a of args) assert.ok(typeof a !== 'number' || Number.isFinite(a), 'a sound was given ' + a);
  for (let i = 0; i < 120; i++) round.update(DT, inputAt(MID.x, MID.y));
  assert.deepEqual([round.lives, round.score, round.over], [0, 0, true]);
  round.draw(stubContext(), 5);
});

test('the picture a round ends on is calm: no shake, no red, no words, no ball in the air', () => {
  // update() is not called once the round is over, so whatever is on the screen then stays there.
  // A keeper who lets everything in, and on Hard one who saves until a life is left and then lets
  // the first ball of a double in, so that the round ends with the second still to come.
  const letAll = () => true, firstOfDouble = (round, shots) => (round.lives > 1 ? shots.length === 1 && round.score > 400 : shots.length === 2);
  for (const [level, seed, letIn] of [['easy', 2, letAll], ['normal', 2, letAll], ['hard', 3, firstOfDouble], ['hard', 5, firstOfDouble]]) {
    const round = start(level, seed), name = `${level}, seed ${seed}`;
    let frames = 0, doubles = 0, score = 0;
    while (!round.over) {
      assert.ok(++frames < 60 * 600, name + ': the round never ended');
      const shots = round.shots(), shot = shots[0];
      const [px, py] = shot ? (letIn(round, shots) ? away(shot) : onIt(shot)) : [MID.x, 520];
      if (round.lives === 1 && shots.length === 2) doubles++;
      if (round.lives > 0) score = round.score;
      round.update(DT, inputAt(px, py));
    }
    if (letIn === firstOfDouble) assert.ok(doubles > 0, name + ': the round did not end on a double');
    assert.equal(round.score, score, name + ': points came after the last life had gone');
    assert.equal(round.shots().length, 0, name + ': a shot is still on its way');
    assert.deepEqual(goalOnScreen(round, 100), [], name);
  }
});

test('the levels differ: lives, the reach of the gloves, the pace, and Easy marks the spot', () => {
  const first = {};
  for (const level of PS.ARCADE_LEVELS) {
    const round = start(level, 4);
    first[level] = { lives: round.lives, ...waitShot(round) };
  }
  assert.deepEqual(PS.ARCADE_LEVELS.map((l) => first[l].lives), [6, 5, 4]);
  assert.ok(first.easy.flight > first.normal.flight && first.normal.flight > first.hard.flight);
  assert.deepEqual(PS.ARCADE_LEVELS.map((l) => first[l].marked), [true, false, false]);

  // How many lives go when the gloves are held (dx, dy) from where the first ball arrives.
  const lost = (level, dx, dy) => face(start(level, 4), (shot) => [shot.x + (shot.x < MID.x ? dx : -dx), shot.y + dy]).lost;
  // Above or below the ball the gloves reach 180, 150 and 130 units ...
  assert.deepEqual(PS.ARCADE_LEVELS.map((l) => lost(l, 0, 165)), [0, 1, 1]);
  assert.deepEqual(PS.ARCADE_LEVELS.map((l) => lost(l, 0, 140)), [0, 0, 1]);
  assert.deepEqual(PS.ARCADE_LEVELS.map((l) => lost(l, 0, 120)), [0, 0, 0]);
  // ... and to the side, where there is a glove, half as far again.
  assert.deepEqual(PS.ARCADE_LEVELS.map((l) => lost(l, 240, 0)), [0, 1, 1]);
  assert.deepEqual(PS.ARCADE_LEVELS.map((l) => lost(l, 200, 0)), [0, 0, 1]);
  assert.deepEqual(PS.ARCADE_LEVELS.map((l) => lost(l, 175, 0)), [0, 0, 0]);
  assert.deepEqual(PS.ARCADE_LEVELS.map((l) => lost(l, 175, 110)), [0, 1, 1]);
});

test('a round starts gently and gets harder: quicker shots, less warning, nearer the corners', () => {
  for (const level of PS.ARCADE_LEVELS) {
    const round = start(level, 9), shots = [];
    while (shots.length < 70 && !round.over) {
      const warning = framesToShot(round) * DT + round.shots()[0].left;       // from the last ball to this one arriving
      const faced = face(round, onIt);
      shots.push({ ...faced.shot, warning });
    }
    assert.equal(shots.length, 70, level);
    const out = (s) => Math.max(Math.abs(s.x - MID.x) / 530, Math.abs(s.y - MID.y) / 230);
    const mean = (list, f) => list.reduce((sum, s) => sum + f(s), 0) / list.length;
    // The first three: on target, plain, slow, and within easy reach of the middle.
    for (const s of shots.slice(0, 3)) assert.ok(!s.wide && s.kind === 'plain' && out(s) <= 0.41 && s.flight > 1, `${level}: ${JSON.stringify(s)}`);
    const early = shots.slice(3, 15).filter((s) => !s.wide), late = shots.slice(55).filter((s) => !s.wide);
    assert.ok(mean(late, (s) => s.flight) < 0.75 * mean(early, (s) => s.flight), `${level}: flights`);
    assert.ok(mean(late, (s) => s.warning) < 0.8 * mean(early, (s) => s.warning), `${level}: warning`);
    assert.ok(mean(late, out) > mean(early, out) + 0.1, `${level}: corners`);
    // Nothing is ever asked for outside the goal, or behind the score.
    for (const s of shots.filter((s) => !s.wide)) assert.ok(s.x >= 270 && s.x <= 1330 && s.y >= 240 && s.y <= 700, JSON.stringify(s));
  }
});

test('auto() keeps goal like a person: well on Easy, beaten in the end on Hard, the same every time', () => {
  const demo = (level, seed, secs) => {
    const round = start(level, seed);
    let t = 0, at = round.auto(), fastest = 0;
    while (!round.over && t < secs) {
      const want = round.auto();
      assert.equal(want.fire, false);
      fastest = Math.max(fastest, Math.hypot(want.px - at.px, want.py - at.py) / DT);
      at = want;
      round.update(DT, inputAt(want.px, want.py));
      t += DT;
    }
    return { round, t, fastest };
  };
  for (const seed of [1, 2, 3]) {
    const easy = demo('easy', seed, 90);
    assert.ok(!easy.round.over && easy.round.lives >= 5 && easy.round.score > 500, `easy: ${easy.round.score}, ${easy.round.lives} lives`);
    assert.ok(easy.fastest <= 3001, 'the demo moved faster than an arm: ' + easy.fastest);
    const normal = demo('normal', seed, 60);
    assert.ok(!normal.round.over && normal.round.score > 300, `normal: over after ${normal.t.toFixed(0)} s`);
    const hard = demo('hard', seed, 600);
    assert.ok(hard.round.over && hard.t > 30 && hard.round.score > 300, `hard: ${hard.t.toFixed(0)} s, ${hard.round.score}`);
    assert.equal(demo('hard', seed, 600).round.score, hard.round.score);
  }
});

test('every frame draws clean: saves, goals, doubles, the mark, the end and the card', () => {
  for (const level of ['easy', 'hard']) {
    let seed = 6, round = start(level, seed), t = 0;
    let saves = 0, goals = 0, doubles = 0, marks = 0, ends = 0;
    while (t < 75) {
      // On the ball, but away from it one second in six, so there are saves and goals to draw and
      // the round lasts long enough for Hard to send its doubles.
      const shot = round.shots()[0], on = t % 6 >= 1;
      const [px, py] = shot ? (on ? onIt(shot) : away(shot)) : [MID.x, 520];
      const before = { score: round.score, lives: round.lives };
      round.update(DT, inputAt(px, py));
      if (round.score > before.score) saves++;
      if (round.lives < before.lives) goals++;
      if (round.shots().length === 2) doubles++;
      if (round.shots().some((s) => s.marked)) marks++;
      const g = stubContext();
      g.globalAlpha = 1;
      round.draw(g, t);
      assert.equal(g.calls.save, g.calls.restore, 'save() and restore() do not balance');
      assert.equal(g.globalAlpha, 1);
      // A round that has ended is drawn the once, and the next one is started.
      if (round.over) { ends++; round = start(level, ++seed); }
      t += DT;
    }
    assert.ok(saves > 5 && goals > 2, `${level}: ${saves} saves, ${goals} goals`);
    if (level === 'easy') assert.ok(marks > 100, 'no mark was drawn on Easy');
    else assert.ok(doubles > 100 && ends > 0, `hard: ${doubles} frames with a double on its way, ${ends} rounds ended`);
  }
  for (let t = 0; t < 9; t += 0.03) {
    const g = stubContext();
    def.art(g, 340, 113, t);
    assert.equal(g.calls.save, g.calls.restore);
  }
  assert.equal(def.action, undefined);
});
