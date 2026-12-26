// Run with: node --test tests/web/splash-run.test.js
// Splash Run, the rules: the road and its hazards, the wall of fire, the boss, the score and what
// the art is given to draw. The rounds are driven with the mouse-and-button input, by players made
// up here: one who does what the screen calls a little late, as a person does, one who does not
// care, and the game's own demo. What the player's body does (splash-run-body.js) and the drawing
// (splash-run-art.js) have tests of their own: here a made-up body stands in where the phone's
// motion is needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { stubContext, rng, inputAt } = require('./stub-canvas.js');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'physics.js', 'games.js', 'menu.js', 'games/splash-run-body.js', 'games/splash-run-art.js', 'games/splash-run.js']) {
  require(path.join(js, f));
}
const PS = globalThis.PS;
const SR = PS.SplashRun, R = SR.rules;
const def = PS.GAMES['splash-run'];

const DT = 1 / 60;
const LEVELS = PS.ARCADE_LEVELS;
const WAITED = ['fire', 'spikes', 'rocks'], JUMPED = ['gap', 'beam'];
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const newRound = (level, seed, stage) => def.play(PS.arcadeEnv(level, { random: rng(seed), stage }));
const levelPick = (level) => (easy, normal, hard) => [easy, normal, hard][LEVELS.indexOf(level)];

// ---- the players ----------------------------------------------------------------------------------

// One frame with the mouse: the button held is jogging, the top of the screen a jump.
function frame(round, run, jump, px) {
  round.update(DT, inputAt(px === undefined ? 800 : px, jump ? 100 : 600, { fire: !!run }));
}

// The player the game is made for: she does what the screen calls, `stop` seconds after STOP!,
// `go` after GO! or RUN!, and jumps `jump` after JUMP!. Once she has made up her mind she does not
// change it. Plays until the road ends (a boss arrives), the round is over, or `until(look)`.
function careful(round, o = {}) {
  const { stop = R.REACT_STOP, go = R.REACT_GO, jump = R.REACT_JUMP, until = () => false } = o;
  let run = false, change = null, jumpAt = null, wasJump = false, t = 0, stood = 0, least = Infinity;
  while (round.look().phase === 'run' && !round.over && !until(round.look())) {
    const p = round.view().prompt, tone = p ? p.tone : null;
    const want = tone === 'stop' || tone === 'wait' ? false : (tone === 'go' || tone === 'run' ? true : run);
    if (want !== run && !change) change = { to: want, at: t + (want ? go : stop) };
    if (change && t >= change.at - 1e-9) { run = change.to; change = null; }
    const called = !!p && p.text === 'JUMP!';
    if (called && !wasJump) jumpAt = t + jump;
    wasJump = called;
    const now = jumpAt !== null && t >= jumpAt - 1e-9;
    if (now) jumpAt = null;
    frame(round, run, now);
    t += DT;
    const at = round.look();
    if (at.air < 0 && at.speed < R.top(at.stage) / 2) stood += DT;
    least = Math.min(least, at.lead);
    assert.ok(t < 240, 'the stage never ended');
  }
  return { secs: t, stood, least };
}

// The player who stops at STOP! but does not go by GO!: she starts `see` seconds after she has
// seen the hazard before her go out or come to rest.
function byEye(round, see) {
  let run = true, stopAt = null, goAt = null, jumpAt = null, wasJump = false, was = null, t = 0;
  while (round.look().phase === 'run' && !round.over) {
    const p = round.view().prompt, tone = p ? p.tone : null;
    const next = round.look().hazards.filter((h) => !h.past)[0];
    if (run && tone === 'stop' && stopAt === null) stopAt = t + R.REACT_STOP;
    if (stopAt !== null && t >= stopAt - 1e-9) { run = false; stopAt = null; goAt = null; }
    // Standing: before one that hurts she waits for it to stop, else she runs.
    if (!run && stopAt === null && goAt === null) {
      const waits = next && WAITED.includes(next.kind) && next.at - round.look().dist < 12;
      if (!waits || tone === 'run') goAt = t + R.REACT_GO;
      else if (was && was.h === next && was.state === 'danger' && next.state === 'safe') goAt = t + see;
    }
    if (goAt !== null && t >= goAt - 1e-9) { run = true; goAt = null; }
    was = next ? { h: next, state: next.state } : null;
    const called = !!p && p.text === 'JUMP!';
    if (called && !wasJump) jumpAt = t + R.REACT_JUMP;
    wasJump = called;
    const now = jumpAt !== null && t >= jumpAt - 1e-9;
    if (now) jumpAt = null;
    frame(round, run, now);
    t += DT;
    assert.ok(t < 240, 'the stage never ended');
  }
}

// Runs and never stops; jumps when the screen says so, if `jumps`.
function careless(round, jumps, until = () => false) {
  let wasJump = false, t = 0;
  while (round.look().phase === 'run' && !round.over && !until(round.look())) {
    const p = round.view().prompt, called = !!p && p.text === 'JUMP!';
    frame(round, true, jumps && called && !wasJump);
    wasJump = called;
    t += DT;
    assert.ok(t < 240, 'the stage never ended');
  }
}

// Where the mouse has to be for her to go to x metres in the arena.
const mouseAt = (x) => SR.art.project(x, 0, 0).x;

// Whether x is a place to stand among what the boss has thrown, `spare` metres clear of it.
function standable(x, at, spare) {
  if (Math.abs(x) > R.HALF) return false;
  for (const b of at.bombs) if (Math.abs(x - b.tx) < R.SPLASH + spare) return false;
  for (const z of at.zones) if (x > z.x0 - spare && x < z.x1 + spare) return false;
  return true;
}
// The nearest such place to x, or null.
function shelter(x, at, spare) {
  for (let d = 0; d <= 2 * R.HALF; d += 0.05) {
    if (standable(x + d, at, spare)) return x + d;
    if (standable(x - d, at, spare)) return x - d;
  }
  return null;
}

// A boss fight with the mouse: she steps out of the way of what she has seen for `react` seconds,
// goes back under the boss when nothing is coming, and squirts all the time if `shoot`.
function fight(round, o = {}) {
  const { react = 0.3, shoot = true, most = 120 } = o;
  let t = 0, seenAt = null, had = 0;
  while (round.look().phase === 'boss' && !round.over && t < most) {
    const at = round.look(), n = at.bombs.length + at.zones.length;
    if (n > had) seenAt = t + react;
    if (n === 0) seenAt = null;
    had = n;
    let to = at.x;
    if (seenAt !== null && t >= seenAt) to = standable(at.x, at, 0.15) ? at.x : shelter(at.x, at, 0.15);
    else if (n === 0 && Math.abs(at.boss.x - at.x) > 1) to = at.boss.x;
    round.update(DT, inputAt(mouseAt(to), 600, { fire: shoot }));
    t += DT;
  }
  return t;
}

// Through whatever is on until the phase is another, with nothing pressed.
function wait(round, phase) {
  let t = 0;
  while (round.look().phase === phase && !round.over) {
    round.update(DT, inputAt(800, 600));
    t += DT;
    assert.ok(t < 30, `'${phase}' never ended`);
  }
  return t;
}

// A round that stands in front of the boss of `stage`, having lost `hearts` hearts on the way.
function atBoss(level, seed, stage, hearts = 0) {
  const round = newRound(level, seed, stage);
  if (hearts > 0) {
    // Running on gets her hurt soon enough.
    careless(round, true, (at) => at.hearts <= R.HEARTS - hearts);
  }
  careful(round);
  assert.equal(round.look().phase, 'intro');
  return round;
}

// A body that does what the test says, in place of the real one, for as long as fn runs.
function withBody(fn) {
  const real = SR.Body.prototype.feed;
  const does = { running: false, pace: 0, lean: 0, jump: false, shot: false, practice: [] };
  SR.Body.prototype.feed = function (s, practice) {
    const got = { jump: does.jump, shot: does.shot };
    this.running = does.running;
    this.pace = does.pace;
    this.lean = does.lean;
    if (got.jump) this.jumps = (this.jumps || 0) + 1;
    if (got.shot) this.shakes = (this.shakes || 0) + 1;
    does.jump = does.shot = false;
    does.practice.push(!!practice);
    return got;
  };
  try {
    fn(does);
  } finally {
    SR.Body.prototype.feed = real;
  }
}
// A second of the phone's motion and, unless the round counts in, of play.
function moved(round, secs, counting) {
  for (let i = 0; i < Math.round(secs * 100); i++) {
    round.motion({ t: i / 100, dt: 0.01, q: [0, 0, 0, 1], omega: [0, 0, 0], accel: [0, 0, 0] }, !!counting);
    if (!counting && i % 5 === 0) round.update(0.05, inputAt(800, 600, { phone: true }));
  }
}

// ---- what a view has to be --------------------------------------------------------------------------

const VIEW_KEYS = ['phase', 'age', 'len', 'stage', 'gone', 'speed', 'top', 'runner', 'blaze', 'hazards', 'coins', 'boss', 'shots', 'bombs',
  'zones', 'fx', 'words', 'prompt', 'panel', 'hints', 'hearts', 'flash', 'quake'];
const TONES = ['stop', 'wait', 'go', 'jump', 'run', 'info'];

function sane(v, where) {
  const num = (x, name, lo = -1e7, hi = 1e7) => assert.ok(typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi, `${where}: ${name} is ${x}`);
  const unit = (x, name) => num(x, name, 0, 1);
  const one = (x, list, name) => assert.ok(list.includes(x), `${where}: ${name} is ${x}`);
  const flag = (x, name) => assert.equal(typeof x, 'boolean', `${where}: ${name} is ${x}`);
  assert.deepEqual(Object.keys(v).sort(), VIEW_KEYS.slice().sort(), where);
  one(v.phase, ['run', 'intro', 'boss', 'clear', 'down'], 'phase');
  num(v.age, 'age', 0);
  num(v.len, 'len', 0, 5);
  if (v.len > 0) assert.ok(v.age <= v.len + 0.1, `${where}: ${v.age} s into a phase of ${v.len}`);
  assert.equal(v.len > 0, v.phase === 'intro' || v.phase === 'clear' || v.phase === 'down', where);
  assert.ok(Number.isInteger(v.stage) && v.stage >= 1, where);
  num(v.gone, 'gone', 0);
  num(v.top, 'top', 7.5, 11);
  num(v.speed, 'speed', 0, v.top);
  const r = v.runner;
  assert.deepEqual(Object.keys(r).sort(), ['air', 'hurt', 'mood', 'moving', 'shot', 'slant', 'stride', 'x', 'y'], where);
  num(r.x, 'runner.x', -R.HALF, R.HALF);
  num(r.y, 'runner.y', 0, R.LEAP + 1e-9);
  num(r.stride, 'runner.stride', 0);
  flag(r.moving, 'runner.moving');
  flag(r.air, 'runner.air');
  num(r.slant, 'runner.slant', -1, 1);
  unit(r.hurt, 'runner.hurt');
  num(r.shot, 'runner.shot', 0, 99);
  one(r.mood, ['run', 'cheer', 'down'], 'runner.mood');
  assert.equal(r.mood, v.phase === 'down' ? 'down' : (v.phase === 'clear' ? 'cheer' : 'run'), where);
  if (v.phase === 'run') assert.equal(r.x, 0, `${where}: off the middle of the road`);
  unit(v.blaze, 'blaze');
  if (v.phase !== 'run') assert.equal(v.blaze, 0, where);
  for (const h of v.hazards) {
    one(h.kind, [...WAITED, ...JUMPED], 'hazard.kind');
    num(h.len, 'hazard.len', 0.1, 10);
    num(h.z, 'hazard.z', -5 - h.len, 60);
    one(h.state, ['safe', 'warn', 'danger'], 'hazard.state');
    unit(h.u, 'hazard.u');
    unit(h.seed, 'hazard.seed');
    flag(h.done, 'hazard.done');
    flag(h.hit, 'hazard.hit');
    if (JUMPED.includes(h.kind)) assert.equal(h.state, 'safe', where);
  }
  for (let i = 1; i < v.hazards.length; i++) assert.ok(v.hazards[i].z > v.hazards[i - 1].z, `${where}: the hazards are out of order`);
  for (const c of v.coins) {
    num(c.x, 'coin.x', -R.HALF, R.HALF);
    num(c.y, 'coin.y', 0, 3);
    num(c.z, 'coin.z', -5, 60);
  }
  assert.equal(v.boss !== null, v.phase === 'intro' || v.phase === 'boss' || v.phase === 'clear' || (v.phase === 'down' && v.boss !== null), where);
  if (v.boss) {
    const b = v.boss;
    assert.deepEqual(Object.keys(b).sort(), ['age', 'hp', 'hurt', 'kind', 'mood', 'rank', 'x', 'y', 'z'], where);
    one(b.kind, [0, 1, 2], 'boss.kind');
    assert.equal(b.kind, (v.stage - 1) % 3, where);
    assert.ok(Number.isInteger(b.rank) && b.rank >= 1, where);
    num(b.x, 'boss.x', -R.BOSS_SWAY, R.BOSS_SWAY);
    num(b.y, 'boss.y', 0, 8);
    num(b.z, 'boss.z', R.BOSS_Z - 1e-9, 60);
    unit(b.hp, 'boss.hp');
    unit(b.hurt, 'boss.hurt');
    one(b.mood, ['enter', 'idle', 'charge', 'beaten'], 'boss.mood');
    num(b.age, 'boss.age', 0);
    assert.equal(b.mood === 'enter', v.phase === 'intro', where);
    assert.equal(b.mood === 'beaten', v.phase === 'clear', where);
  }
  for (const s of v.shots) { num(s.x, 'shot.x', -R.HALF, R.HALF); num(s.y, 'shot.y', 0, 8); num(s.z, 'shot.z', 0, 60); }
  for (const b of v.bombs) {
    num(b.x, 'bomb.x', -R.HALF, R.HALF);
    num(b.y, 'bomb.y', -1e-9, 12);
    num(b.z, 'bomb.z', -1e-9, R.BOSS_Z + 1e-9);
    num(b.tx, 'bomb.tx', -R.HALF, R.HALF);
    unit(b.u, 'bomb.u');
  }
  for (const z of v.zones) {
    num(z.x0, 'zone.x0', -6, 6);
    num(z.x1, 'zone.x1', z.x0 + 1, 6);
    unit(z.u, 'zone.u');
    flag(z.on, 'zone.on');
  }
  if (v.phase !== 'boss') assert.equal(v.bombs.length + v.zones.length, 0, `${where}: something is still thrown`);
  for (const f of v.fx) {
    one(f.kind, ['splash', 'burst', 'spark', 'dust', 'ring', 'star'], 'fx.kind');
    num(f.x, 'fx.x');
    num(f.y, 'fx.y');
    num(f.size, 'fx.size', 1, 2000);
    unit(f.u, 'fx.u');
    unit(f.seed, 'fx.seed');
  }
  for (const w of v.words) {
    assert.ok(typeof w.text === 'string' && w.text.length > 0 && typeof w.colour === 'string' && w.colour[0] === '#', where);
    num(w.x, 'word.x');
    num(w.y, 'word.y');
    num(w.size, 'word.size', 10, 200);
    unit(w.u, 'word.u');
  }
  if (v.prompt) {
    assert.ok(typeof v.prompt.text === 'string' && v.prompt.text.length > 0, where);
    one(v.prompt.tone, TONES, 'prompt.tone');
    unit(v.prompt.u, 'prompt.u');
  }
  if (v.panel) {
    const p = v.panel;
    assert.deepEqual(Object.keys(p).sort(), ['jump', 'jumps', 'lean', 'mode', 'pace', 'running', 'shot', 'shots'], where);
    one(p.mode, ['run', 'boss'], 'panel.mode');
    num(p.pace, 'panel.pace', 0);
    flag(p.running, 'panel.running');
    num(p.jump, 'panel.jump', 0);
    num(p.shot, 'panel.shot', 0);
    num(p.lean, 'panel.lean', -1, 1);
    num(p.jumps, 'panel.jumps', 0);
    num(p.shots, 'panel.shots', 0);
  }
  if (v.hints) {
    assert.ok(v.hints.length >= 2, where);
    for (const h of v.hints) { assert.ok(typeof h.text === 'string' && h.text.length > 0, where); one(h.tone, TONES, 'hint.tone'); }
  }
  assert.ok(Number.isInteger(v.hearts) && v.hearts >= 0 && v.hearts <= R.HEARTS, `${where}: ${v.hearts} hearts`);
  unit(v.flash, 'flash');
  unit(v.quake, 'quake');
}

// ---- the arithmetic ---------------------------------------------------------------------------------

test('the numbers of the rules are the ones that were asked for', () => {
  assert.deepEqual([R.top(1), R.top(2), R.top(8), R.top(30)], [7.5, 8, 11, 11]);
  assert.deepEqual([R.stageLength(1), R.stageLength(2), R.stageLength(5), R.stageLength(30)], [260, 300, 420, 420]);
  assert.deepEqual(R.LEN, { fire: 1.2, spikes: 2.5, rocks: 4, gap: 3, beam: 0.5 });
  const fire = R.times('fire', 1), spikes = R.times('spikes', 1), rocks = R.times('rocks', 1);
  // Both rest longer than first meant (1.7 and 1.3 s), and the spikes warn longer (0.4 s): see
  // SEE_GO, STOP_SPARE and WARN_SPARE.
  assert.ok(near(fire.on, 1.3, 0.01) && near(fire.off, 1.84, 0.01) && near(fire.warn, 0.5, 0.01), JSON.stringify(fire));
  assert.ok(near(spikes.on, 0.9, 0.01) && near(spikes.off, 2.01, 0.01) && near(spikes.warn, 0.56, 0.01), JSON.stringify(spikes));
  assert.ok(near(rocks.on, 1.5, 0.01) && near(rocks.warn, 0.9, 0.01), JSON.stringify(rocks));
  assert.ok(near(R.AIR, 0.75, 1e-9) && near(R.LEAP, 1.6, 1e-9) && near(R.MERCY, 0.2, 1e-9));
});

test('who entered a hazard while it was safe and runs on is through before it turns, in every stage', () => {
  for (let stage = 1; stage <= 30; stage++) {
    const top = R.top(stage);
    for (const kind of WAITED) {
      const t = R.times(kind, stage), name = `${kind}, stage ${stage}`;
      // The longest she is inside it: started from standing at its very edge, so half the time
      // she takes to get to full speed is lost.
      const inside = (R.LEN[kind] + 2 * R.BODY) / top + R.RAMP / 2;
      assert.ok(near(R.through(kind, stage), inside, 1e-9), name);
      assert.ok(t.warn >= inside + R.WARN_SPARE - 1e-9, `${name}: a warning of ${t.warn} s, and ${inside} s inside it`);
      // The cycles get quicker, never slower, and not by much.
      const first = R.times(kind, 1);
      assert.ok(t.on <= first.on + 1e-9 && t.on >= 0.75 * first.on, `${name}: it hurts for ${t.on} s`);
      if (stage > 1) assert.ok(t.on <= R.times(kind, stage - 1).on + 1e-9, name);
      if (kind === 'rocks') continue;
      // GO! is up for a moment at least, for a player who stands right before it ...
      assert.ok(t.off - inside >= R.GO_NOTICE + R.GO_SPARE - 1e-9, `${name}: it rests for ${t.off} s`);
      assert.ok(t.warn < t.off, name);
      // ... and who goes by eye, 0.7 s after it has gone out and from where STOP! left her (she
      // runs up to it at full speed but for the start), is through before it is back.
      const byEye = R.SEE_GO + (R.STOP_SPARE + R.RAMP / 2) + (R.LEN[kind] + 2 * R.BODY) / top;
      assert.ok(t.off >= byEye, `${name}: it rests for ${t.off} s, and by eye she needs ${byEye}`);
      assert.ok(t.off <= 2.05, `${name}: it rests for ${t.off} s`);
    }
    assert.ok(R.times('fire', 8).on < R.times('fire', 1).on, 'the fire is no quicker in stage 8');

    // Rocks: who does not stop arrives in the fall (in its middle, until they fall so soon that
    // they would not be awake when STOP! is due), and nobody is through before it.
    const rocks = R.times('rocks', stage), from = R.rocksFrom(stage), arrives = (from - R.BODY) / top;
    assert.ok(arrives >= rocks.warn + rocks.on / 2 - 1e-9 && arrives < rocks.warn + 0.8 * rocks.on, `stage ${stage}: rocks set off ${from} m off`);
    if (stage < 4) assert.ok(near(arrives, rocks.warn + rocks.on / 2, 1e-9), `stage ${stage}: rocks set off ${from} m off`);
    assert.ok((from + R.LEN.rocks + R.BODY) / top > rocks.warn, `stage ${stage}: the rocks can be run under`);
    // What sleeps until she comes is awake before STOP! can be called for it.
    assert.ok(arrives > R.STOP_SHOW, `stage ${stage}: the rocks wake ${arrives} s off, STOP! comes ${R.STOP_SHOW} s off`);

    // STOP! is up early enough for the player who needs REACT_STOP to stand: she comes to stand
    // more than five metres before it, and one who needs 1.3 s does not run into it.
    const stopsIn = top * (R.REACT_STOP + R.BRAKE / 2);
    assert.ok(top * R.STOP_SHOW - stopsIn > 5, `stage ${stage}: STOP! comes ${top * R.STOP_SHOW} m off, and she needs ${stopsIn}`);
    assert.ok(R.STOP_SHOW >= 1.3 + R.BRAKE / 2, `STOP! comes ${R.STOP_SHOW} s before it`);
    for (const kind of JUMPED) {
      // A leap clears from where it comes down beyond the far edge until MERCY after the near
      // one. JUMP! is up so early that a jump REACT_JUMP later is held a moment (and not long),
      // and one that is seen 1.2 s after the call still clears.
      const before = R.jumpShow(kind, stage) - R.REACT_JUMP, earliest = R.AIR - R.LEN[kind] / top;
      assert.ok(R.jumpFrom(kind, stage) < earliest && R.jumpFrom(kind, stage) > 0.25, `${kind}, stage ${stage}: a leap clears from ${R.jumpFrom(kind, stage)} s before it`);
      assert.ok(before >= R.jumpFrom(kind, stage) && before <= R.jumpFrom(kind, stage) + 0.25, `${kind}, stage ${stage}: she jumps ${before} s before the edge, from ${R.jumpFrom(kind, stage)} to ${-R.MERCY} clears`);
      assert.ok(R.jumpShow(kind, stage) + R.MERCY >= 1.19, `${kind}, stage ${stage}: the last jump that clears is ${R.jumpShow(kind, stage) + R.MERCY} s after JUMP!`);
    }
    // Two hazards are never so near that the call for the one would have to come before she is
    // down from the leap over the other and can stop again.
    assert.ok(R.reach(stage) >= top * (R.MERCY + R.AIR + R.COAST + R.STOP_SHOW) - 1e-9, `stage ${stage}`);
    assert.ok(R.reach(stage) >= top * (R.MERCY + R.AIR + R.jumpShow('beam', stage)) - 1e-9, `stage ${stage}`);
  }
  // The hard level's nearest two would be 18 m apart: the reach makes that a little more.
  assert.ok(R.reach(1) <= 21 && R.reach(30) <= 30, `the reach is ${R.reach(1)} m in stage 1 and ${R.reach(30)} m in the end`);
  // The hazards of stage 1 that teach sleep as well: they too are awake before STOP! is due.
  const taught = R.lay(1, 0, { random: rng(1), pick: levelPick('normal') }).hazards.slice(0, 5);
  for (const h of taught) {
    assert.match(h.teach, /AHEAD$/, 'it is named, and not said what to do: that is for the calls');
    if (WAITED.includes(h.kind)) assert.ok(h.asleep && (h.trig - R.BODY) / R.top(1) > R.STOP_SHOW, `${h.kind} wakes ${h.trig} m off`);
  }
});

test('the road: no two hazards within reach of each other over 5 km, and room at both ends of a stage', () => {
  for (const level of LEVELS) {
    const pick = levelPick(level), random = rng(11 + level.length);
    const lo = pick(28, 22, 18), hi = pick(40, 34, 28);
    let from = 0, gaps = [], kinds = {};
    for (let stage = 1; from < 5000; stage++) {
      const road = R.lay(stage, from, { random, pick }), list = road.hazards, end = from + R.stageLength(stage);
      assert.ok(list.length >= 4, `${level}, stage ${stage}: ${list.length} hazards`);
      assert.ok(list[0].at >= from + 35 - 1e-9, `${level}, stage ${stage}: the first is ${list[0].at - from} m off`);
      const last = list[list.length - 1];
      assert.ok(last.at + last.len <= end - 25 + 1e-9, `${level}, stage ${stage}: one in the last 25 m`);
      list.forEach((h, i) => {
        assert.ok([...WAITED, ...JUMPED].includes(h.kind) && h.len === R.LEN[h.kind]);
        kinds[h.kind] = (kinds[h.kind] || 0) + 1;
        if (i === 0) return;
        const gap = h.at - (list[i - 1].at + list[i - 1].len);
        assert.ok(gap >= R.reach(stage) - 1e-9, `${level}, stage ${stage}: ${gap} m between two, the reach is ${R.reach(stage)}`);
        assert.ok(gap <= Math.max(hi, R.reach(stage), 36) + 1e-9, `${level}, stage ${stage}: ${gap} m between two`);
        if (stage > 1) {
          gaps.push(gap);
          assert.notEqual(h.kind, list[i - 1].kind, 'the same hazard twice running');
        }
      });
      // The first stage teaches the five, in this order.
      if (stage === 1) assert.deepEqual(list.slice(0, 5).map((h) => h.kind), ['beam', 'fire', 'spikes', 'rocks', 'gap']);
      // Coins lie on the road or over a gap or beam, and none where she may have to stand and wait.
      for (const c of road.coins) {
        assert.ok(c.at > from && c.at < end + 20 && c.y >= 0.5 && c.y <= 2.5, JSON.stringify(c));
        for (const h of list) {
          if (WAITED.includes(h.kind)) assert.ok(c.at < h.at - 8 || c.at > h.at + h.len + 6, `a coin ${h.at - c.at} m before ${h.kind}`);
        }
      }
      assert.ok(road.coins.length >= 10, `${level}, stage ${stage}: ${road.coins.length} coins`);
      from = end;
    }
    assert.ok(Math.min(...gaps) >= lo - 1e-9, `${level}: ${Math.min(...gaps)} m`);
    for (const kind of [...WAITED, ...JUMPED]) assert.ok(kinds[kind] >= 10, `${level}: ${kinds[kind]} ${kind}`);
  }
});

// ---- running ----------------------------------------------------------------------------------------

test('standing does not move her and the wall of fire catches up; running leaves it behind', () => {
  for (const level of LEVELS) {
    const loss = levelPick(level)(0.55, 0.8, 1.05);
    const stands = newRound(level, 1);
    assert.deepEqual([stands.score, stands.lives, stands.over, stands.won], [0, 3, false, false]);
    for (let i = 0; i < 60 * (R.GRACE - 0.1); i++) frame(stands, false, false);
    assert.equal(stands.look().lead, R.LEAD, 'it holds off at first');
    let t = R.GRACE - 0.1;
    while (stands.lives === 3) { frame(stands, false, false); t += DT; assert.ok(t < 30); }
    assert.ok(near(t, R.GRACE + R.LEAD / loss, 0.1), `${level}: it had her after ${t} s`);
    assert.equal(stands.look().dist, 0);
    assert.equal(stands.score, 0);
    assert.ok(near(stands.look().lead, R.LEAD_BACK, 0.01), 'it falls back');
    assert.equal(stands.view().prompt.text, 'RUN!');
    // It has her again and again: standing about ends the round.
    while (!stands.over) { frame(stands, false, false); t += DT; assert.ok(t < 60); }
    assert.ok(t < 32 && t > 12, `${level}: standing about lasted ${t} s`);
    assert.equal(stands.won, false);

    // Running: at full speed in a quarter of a second, standing in a tenth, and the wall falls behind.
    const runs = newRound(level, 1);
    for (let i = 0; i < 18; i++) frame(runs, true, false);
    assert.equal(runs.look().speed, R.top(1));
    assert.ok(near(runs.look().dist, 0.3 * 7.5 - 7.5 * R.RAMP / 2, 0.15), `${runs.look().dist} m in 0.3 s`);
    for (let i = 0; i < 7; i++) frame(runs, false, false);
    assert.equal(runs.look().speed, 0);
    const at = runs.look().dist;
    for (let i = 0; i < 30; i++) frame(runs, false, false);
    assert.equal(runs.look().dist, at);
    for (let i = 0; i < 120; i++) frame(runs, true, false);
    assert.ok(runs.look().lead > R.LEAD + 0.6 && runs.look().lead <= R.LEAD_MOST, `the wall is ${runs.look().lead} s behind`);
    assert.equal(runs.view().blaze, 0);
    assert.ok(runs.score >= 15, 'a point a metre');
  }
});

test('each hazard hurts who runs into its danger, and three hits end the round after her last moments', () => {
  const round = newRound('normal', 4);
  let lives = 3, scoreAt = 0;
  careless(round, true);
  // The beam was jumped; the fire, the spikes and the rocks of the first stage had her.
  const hit = round.look().hazards.filter((h) => h.hit).map((h) => h.kind);
  assert.equal(hit[hit.length - 1], 'rocks');
  assert.deepEqual(hit, ['fire', 'spikes', 'rocks'].slice(-hit.length));
  assert.equal(round.tally.hits, 3);
  assert.equal(round.tally.jumped, 1);
  assert.equal(round.lives, 0);
  assert.equal(round.look().phase, 'down');
  assert.equal(round.over, false, 'she is given her last moments');
  assert.equal(round.view().runner.mood, 'down');
  scoreAt = round.score;
  const t = wait(round, 'down');
  assert.ok(near(t, R.DOWN, 0.05), `${t} s`);
  assert.deepEqual([round.over, round.won, round.score], [true, false, scoreAt]);
  assert.match(round.status(), /^Stage 1 · \d+ m$/);

  // A hit makes her blink, stops her for a moment and hurts no more until the blinking is over.
  const one = newRound('normal', 4);
  careless(one, true, (at) => at.hearts < lives);
  lives = one.lives;
  assert.equal(lives, 2);
  assert.equal(one.look().speed, 0);
  assert.equal(one.view().runner.hurt, 1);
  assert.ok(one.view().flash > 0.9 && one.view().words.some((w) => w.text === 'HOT!'));
  const fire = one.look().hazards.filter((h) => h.hit)[0];
  assert.deepEqual([fire.kind, fire.state], ['fire', 'danger']);
  const lead = one.look().lead;
  // She stands in the fire as long as she blinks, and the wall of fire waits as long.
  for (let i = 0; i < 60 * 1.4; i++) frame(one, false, false);
  assert.equal(one.lives, 2);
  assert.equal(one.look().lead, lead);
  assert.ok(one.view().runner.hurt > 0 && one.view().runner.hurt < 0.1);
});

test('who waits at STOP! and goes on GO! is spared, and so is who jumps at JUMP!; who never jumps is not', () => {
  for (const level of LEVELS) {
    const round = newRound(level, 6), calls = new Set(), order = [];
    const seen = careful(round, {
      until: () => {
        const p = round.view().prompt;
        if (p) calls.add(p.text);
        if (p && p.text !== order[order.length - 1]) order.push(p.text);
        return false;
      },
    });
    assert.equal(round.lives, 3, level);
    // The first of each is named well before it, then called, and not named again as she goes.
    assert.deepEqual(order.slice(0, 10), ['RUN!', 'A LOW BEAM AHEAD', 'READY\u2026', 'JUMP!', 'FIRE JETS AHEAD', 'STOP!', 'WAIT\u2026', 'GO!',
      'SPIKES AHEAD', 'STOP!'], level);
    assert.equal(round.tally.hits, 0);
    assert.ok(round.tally.passed >= 3 && round.tally.jumped >= 2, JSON.stringify(round.tally));
    for (const text of ['RUN!', 'STOP!', 'WAIT\u2026', 'GO!', 'READY\u2026', 'JUMP!', 'A LOW BEAM AHEAD', 'FIRE JETS AHEAD', 'FALLING ROCKS AHEAD', 'A GAP AHEAD']) {
      assert.ok(calls.has(text), `${level}: ${text} was never called`);
    }
    assert.ok(seen.stood > 2 && seen.stood < 9, `${level}: she stood for ${seen.stood} s of the stage`);
    assert.equal(round.look().phase, 'intro');
  }
  // Waiting, but never jumping: the beam trips her, into the gap she falls and is set down beyond it.
  const round = newRound('normal', 6);
  const gap = round.look().hazards.filter((h) => h.kind === 'gap')[0];
  careful(round, { jump: 99, until: (at) => at.hearts < 2 });
  assert.deepEqual(round.look().hazards.filter((h) => h.hit).map((h) => h.kind), ['gap']);
  assert.equal(round.tally.missed, 2);
  assert.ok(round.look().dist >= gap.at + gap.len && round.look().dist < gap.at + gap.len + 2, `she is ${round.look().dist - gap.at} m past its edge`);
  assert.ok(round.view().words.some((w) => w.text === 'MIND THE GAP!'));
});

test('the player who is a little late gets through a whole stage unhurt: every level, stages 1, 3 and 8', () => {
  for (const level of LEVELS) {
    for (const stage of [1, 3, 8]) {
      for (const seed of [1, 2, 3, 4]) {
        const round = newRound(level, seed * 7 + stage, stage), name = `${level}, stage ${stage}, seed ${seed}`;
        const seen = careful(round);
        assert.equal(round.lives, 3, `${name}: ${JSON.stringify(round.look().hazards.filter((h) => h.hit).map((h) => h.kind))}, ${JSON.stringify(round.tally)}`);
        assert.equal(round.tally.missed + round.tally.caught, 0, name);
        assert.equal(round.look().phase, 'intro', name);
        assert.ok(near(round.look().dist, R.stageLength(stage), 1), name);
        // Waiting at the hazards as they come is affordable: the wall of fire never came near.
        assert.ok(seen.least > 2.5, `${name}: the wall was ${seen.least} s behind`);
        assert.match(round.status(), new RegExp(`^Stage ${stage} · ${Math.floor(round.look().dist)} m · x[23]$`));
      }
    }
  }
  // Who goes by eye and not by GO! gets through as well.
  for (const level of LEVELS) {
    for (const stage of [1, 3, 8]) {
      for (const see of [0.3, R.SEE_GO - 0.05]) {
        const round = newRound(level, 50 + stage, stage);
        byEye(round, see);
        assert.equal(round.lives, 3, `${level}, stage ${stage}, starting ${see} s after it went out: ${JSON.stringify(round.tally)}`);
        assert.equal(round.look().phase, 'intro');
      }
    }
  }
  // Quicker and slower than that too, and twice as slow in everything: nobody has measured yet
  // how long a jogger takes to stand or to be seen in the air.
  for (const [stop, go, jump] of [[0.3, 0.2, 0.3], [1, 0.6, 0.5], [0.6, 0.4, 0.75], [0.6, 0.4, 0.27], [0, 0, 0], [1.2, 0.8, 1.05]]) {
    for (const stage of [1, 8]) {
      const round = newRound('hard', 5, stage);
      careful(round, { stop, go, jump });
      assert.equal(round.lives, 3, `stop ${stop}, go ${go}, jump ${jump}, stage ${stage}: ${JSON.stringify(round.tally)}`);
    }
  }
});

// A round of `stage` whose first hazard is of this kind, and that hazard.
function firstIs(kind, stage) {
  for (let seed = 1; seed < 200; seed++) {
    const round = newRound('normal', seed, stage), h = round.look().hazards[0];
    if (h.kind === kind) return { round, h };
  }
  throw new Error('no road begins with ' + kind);
}

test('a late jump still clears, one on READY… is held until it does, one far too early does not, and a leap carries her on from standing', () => {
  // She jumps once, when she is `at` seconds from the edge (below 0: past it).
  const jumpAt = (kind, at) => {
    const { round, h } = firstIs(kind, 2);
    let jumped = false, t = 0;
    while (!h.past && t < 20) {
      const now = !jumped && at !== null && round.look().jumpDue <= at;
      jumped = jumped || now;
      frame(round, true, now);
      t += DT;
    }
    return { cleared: round.tally.jumped === 1 && round.lives === 3, round, h };
  };
  const top = R.top(2);
  for (const kind of JUMPED) {
    // From the moment READY… comes up (a jump that early is held until the leap clears) and all
    // the while JUMP! is, to a fifth of a second after she has reached the edge.
    const called = R.jumpShow(kind, 2), ready = called + R.READY;
    for (const at of [ready - 0.03, called + 0.3, called - 0.02, R.jumpFrom(kind, 2), 0.2, 0.02, -0.1, -R.MERCY + 0.03]) {
      const made = jumpAt(kind, at);
      assert.ok(made.cleared, `${kind}: a jump ${at} s before the edge`);
      assert.equal(made.round.tally.leaps, 1);
    }
    // Before any call it is too early: she comes down before it, and runs into it.
    for (const at of [ready + 0.15, ready + 0.6]) {
      const far = jumpAt(kind, at);
      assert.ok(!far.cleared && far.h.hit && far.round.lives === 2, `${kind}: a jump ${at} s before the edge cleared it`);
    }
    assert.ok(!jumpAt(kind, -R.MERCY - 0.05).cleared, `${kind}: a jump a quarter of a second late`);
    const none = jumpAt(kind, null);
    assert.ok(!none.cleared && none.h.hit && none.round.tally.missed === 1, `${kind}: no jump at all`);
    assert.ok(none.round.view().hazards.some((h) => h.kind === kind && h.hit), 'the art is not told');
  }
  // Cleared: thirty points on top of the metres, and nothing more for jumping about.
  const { round, h } = firstIs('gap', 2);
  for (let i = 0; i < 30; i++) frame(round, true, i === 10);
  assert.equal(round.score, Math.floor(round.look().dist));
  assert.equal(round.tally.leaps, 1);
  while (round.look().jumpDue > 0.1) frame(round, true, false);
  const before = round.score;
  frame(round, true, true);
  assert.ok(round.look().air >= 0 && round.view().runner.air && round.view().runner.y > 0);
  while (!h.past) frame(round, true, false);
  assert.ok(round.score >= before + 30 && round.score <= before + 30 + 8 + 5 * 5, `${round.score - before} points`);
  assert.ok(round.view().words.some((w) => w.text === '+30'));

  // From standing right before it: the screen says JUMP!, and the leap goes its full length.
  const still = firstIs('gap', 2);
  while (still.h.at - still.round.look().dist > 9) frame(still.round, true, false);
  while (still.h.at - still.round.look().dist > 1.2) frame(still.round, still.round.look().speed < 3, false);
  for (let i = 0; i < 12; i++) frame(still.round, false, false);
  assert.equal(still.round.look().speed, 0);
  const from = still.round.look().dist;
  assert.ok(still.h.at - from > 0.2 && still.h.at - from < 1.5, `she stands ${still.h.at - from} m before it`);
  assert.equal(still.round.view().prompt.text, 'JUMP!');
  frame(still.round, false, true);
  for (let i = 0; i < 60 * R.AIR + 2; i++) frame(still.round, false, false);
  assert.ok(near(still.round.look().dist - from, R.AIR * top, 0.6), `the leap was ${still.round.look().dist - from} m long`);
  assert.ok(still.h.past && !still.h.hit);
  // Standing too far off for that, the call is to run.
  const off = firstIs('gap', 2);
  while (off.h.at - off.round.look().dist > 9) frame(off.round, true, false);
  for (let i = 0; i < 12; i++) frame(off.round, false, false);
  assert.equal(off.round.view().prompt.text, 'RUN!');
  // A jump from there is no leap into the gap (who stops jogging to jump stands like this, and
  // the phone sees the jump late): she runs up to it by herself and leaps when it clears.
  const stood = off.round.look().dist;
  frame(off.round, false, true);
  assert.equal(off.round.look().air, -1, 'she leapt at once, 9 m before it');
  assert.equal(off.round.view().prompt, null, 'the jump is taken: nothing is called');
  for (let i = 0; i < 150 && !off.h.past; i++) frame(off.round, false, false);
  assert.ok(off.h.past && !off.h.hit && off.round.lives === 3 && off.round.tally.jumped === 1, JSON.stringify(off.round.tally));
  assert.ok(off.round.look().dist >= off.h.at + off.h.len && off.h.at - stood > 8, `she stood ${off.h.at - stood} m before it`);
  // Down again she runs on a moment (the player is landing too), and then stands, as the player does.
  for (let i = 0; i < 60; i++) frame(off.round, false, false);
  assert.equal(off.round.look().speed, 0);
});

test('a jump on READY… or the moment JUMP! comes clears every gap and beam: every level, stages 1, 3 and 8', () => {
  for (const level of LEVELS) {
    for (const stage of [1, 3, 8]) {
      for (const on of ['READY\u2026', 'JUMP!']) {
        const round = newRound(level, 60 + stage, stage);
        let wasCall = false, t = 0, run = false, change = null;
        while (round.look().phase === 'run') {
          const p = round.view().prompt, tone = p ? p.tone : null;
          const want = tone === 'stop' || tone === 'wait' ? false : (tone === 'go' || tone === 'run' ? true : run);
          if (want !== run && !change) change = { to: want, at: t + (want ? R.REACT_GO : R.REACT_STOP) };
          if (change && t >= change.at - 1e-9) { run = change.to; change = null; }
          // The moment the word is up: no player is that quick, a mouse is.
          const called = !!p && p.text === on;
          frame(round, run, called && !wasCall);
          wasCall = called;
          t += DT;
          assert.ok(t < 240);
        }
        assert.equal(round.lives, 3, `${level}, stage ${stage}, jumping on ${on}: ${JSON.stringify(round.tally)}`);
        assert.ok(round.tally.jumped >= 2 && round.tally.missed === 0);
      }
    }
  }
});

test('spikes are not jumped, nor fire, nor rocks: a jump that would carry her into one is not taken', () => {
  for (const kind of WAITED) {
    const round = newRound('normal', 3);
    const h = round.look().hazards.filter((o) => o.kind === kind)[0];
    careful(round, { until: (at) => h.at - at.dist < 14 });
    assert.equal(round.lives, 3);
    // On she runs, and jumps where a leap would have her over the middle of it at its top.
    const leaps = round.tally.leaps;
    let jumped = false;
    while (!h.past && !h.hit) {
      const now = !jumped && h.at + h.len / 2 - round.look().dist <= R.top(1) * R.AIR / 2;
      jumped = jumped || now;
      frame(round, true, now);
      assert.equal(round.look().air, -1, `${kind}: she leapt at it`);
    }
    assert.ok(jumped && h.hit && round.lives === 2, `${kind}: jumped over`);
    assert.equal(round.tally.leaps, leaps);

    // Waiting before it as the screen says, a jump (a hop as the feet stop, the phone jolted)
    // does not throw her into it: she stays where she stands, and gets through on GO!.
    const waits = newRound('normal', 3), w = waits.look().hazards.filter((o) => o.kind === kind)[0];
    careful(waits, { until: (at) => at.speed === 0 && w.at - at.dist < 12 && waits.view().prompt.tone === 'wait' });
    const stands = waits.look().dist, hops = waits.tally.leaps;
    assert.ok(w.at - stands > 1 && w.at - stands < 12, `${kind}: she waits ${w.at - stands} m before it`);
    frame(waits, false, true);
    frame(waits, false, false);
    assert.deepEqual([waits.look().air, waits.look().dist, waits.tally.leaps], [-1, stands, hops], `${kind}: a jump while she waits`);
    careful(waits, { until: () => w.past });
    assert.ok(w.past && !w.hit && waits.lives === 3, kind);
  }
  // Far from any of them a jump is a leap, wanted or not: 0.75 s and 5.6 m at stage 1's speed.
  const free = newRound('normal', 3);
  for (let i = 0; i < 30; i++) frame(free, true, false);
  const from = free.look().dist;
  frame(free, true, true);
  assert.ok(free.look().air >= 0);
  for (let i = 0; i < 60 * R.AIR; i++) frame(free, true, false);
  assert.ok(free.look().air < 0 && near(free.look().dist - from, R.AIR * R.top(1), 0.3), `${free.look().dist - from} m`);
});

test('the calls: STOP! only for what would hurt, GO! only when she gets through, RUN! when nothing is in the way', () => {
  for (const level of LEVELS) {
    for (const stage of [1, 4, 8]) {
      const round = newRound(level, 20 + stage, stage);
      let run = false, t = 0, was = null, stops = 0, goes = 0;
      // She stops at once at STOP!, and starts at once on GO! or RUN!: whatever the screen says is true.
      while (round.look().phase === 'run') {
        const p = round.view().prompt, at = round.look();
        if (p && p.tone === 'stop') {
          if (was !== 'stop') stops++;
          assert.equal(at.safe, false, 'STOP! before something that would not hurt');
          run = false;
        } else if (p && (p.tone === 'go' || p.tone === 'run')) {
          // Stopped as told, she is not told to run up to it again (as she was before one that
          // still slept, and at her first step to stop: so for ever, until the wall had her).
          assert.ok(!(was === 'stop' && p.tone === 'run'), `${level}, stage ${stage}: RUN! right after STOP!`);
          if (p.tone === 'go' && was !== 'go') goes++;
          if (p.tone === 'go') assert.equal(at.safe, true, 'GO! into something that hurts');
          run = true;
        } else if (p && p.tone === 'wait') {
          assert.equal(run, false);
        }
        was = p ? p.tone : null;
        frame(round, run, !!p && p.text === 'JUMP!');
        t += DT;
        assert.ok(t < 240);
      }
      assert.equal(round.lives, 3, `${level}, stage ${stage}`);
      assert.ok(stops >= 2 && goes >= 2, `${level}, stage ${stage}: ${stops} stops, ${goes} goes`);
    }
  }
});

test('coins are picked up by running through them, a streak multiplies, and a hit ends it', () => {
  const round = newRound('easy', 9);
  let score = 0;
  careful(round, {
    until: (at) => {
      assert.ok(round.score >= score, 'the score went down');
      score = round.score;
      return false;
    },
  });
  const t = round.tally;
  assert.ok(t.coins >= 15, `${t.coins} coins`);
  assert.equal(t.passed + t.jumped >= 5, true);
  // Five in a row unhurt: everything counts double from then on.
  assert.match(round.status(), /· x2$/);
  const metres = Math.floor(round.look().dist), n = t.passed + t.jumped;
  const least = metres + 20 * t.passed + 30 * t.jumped + 5 * t.coins, most = metres + 2 * (20 * t.passed + 30 * t.jumped + 5 * t.coins);
  assert.ok(round.score > least && round.score < most, `${round.score} points, between ${least} and ${most}; ${n} hazards`);
  // An arc over a gap or a beam is picked up in the leap, not from the ground.
  let seed = 1;
  while (!newRound('easy', seed).view().coins.some((c) => c.y > 1.5)) seed++;
  const two = newRound('easy', seed), arc = two.look().hazards[0];
  careful(two, { jump: 99, until: () => arc.past });
  const flown = newRound('easy', seed);
  careful(flown, { until: () => flown.look().hazards[0].past });
  assert.ok(flown.tally.coins >= two.tally.coins + 3, `${flown.tally.coins} coins in the leap, ${two.tally.coins} without`);
  assert.equal(two.status().includes('x'), false);
});

// ---- the boss ---------------------------------------------------------------------------------------

test('the boss arrives at the end of the stage, is put out by enough squirts, gives a heart back, and the next stage is faster', () => {
  for (const level of LEVELS) {
    const round = atBoss(level, 12, 1, 1), hp = levelPick(level)(18, 26, 34);
    assert.equal(round.lives, 2);
    let v = round.view();
    assert.ok(near(round.look().dist, 260, 1));
    assert.deepEqual([v.phase, v.len, v.boss.mood, v.boss.kind, v.boss.rank, v.boss.hp], ['intro', R.INTRO, 'enter', 0, 1, 1]);
    assert.ok(v.boss.z > 40 && v.prompt.tone === 'info' && /dodge/.test(v.prompt.text) && /shoot/.test(v.prompt.text), JSON.stringify(v.prompt));
    assert.equal(v.blaze, 0, 'the wall of fire stays behind');
    // She runs on into the arena by herself, and stands when it is there.
    const t = wait(round, 'intro');
    assert.ok(near(t, R.INTRO, 0.05));
    v = round.view();
    assert.deepEqual([v.phase, v.speed, v.runner.moving, v.boss.mood, v.boss.z], ['boss', 0, false, 'idle', R.BOSS_Z]);
    assert.ok(round.look().dist > 265 && round.look().dist < 280, `she ran ${round.look().dist - 260} m in`);

    const score = round.score, shots = round.tally.shots;
    const secs = fight(round);
    assert.equal(round.look().phase, 'clear', `${level}: the fight took ${secs} s`);
    assert.equal(round.tally.soaked, hp, 'a hit point a squirt');
    assert.ok(round.tally.shots - shots >= hp && secs >= hp / 4.5 - 0.3, `${round.tally.shots} squirts in ${secs} s`);
    assert.equal(round.lives, 3, 'a heart back');
    assert.ok(round.score >= score + 5 * hp + 300, 'five a hit and three hundred for the boss');
    v = round.view();
    assert.deepEqual([v.phase, v.len, v.boss.mood, v.boss.hp, v.runner.mood, v.bombs.length + v.zones.length], ['clear', R.CLEAR, 'beaten', 0, 'cheer', 0]);
    assert.ok(v.words.some((w) => w.text === '+300') && v.words.some((w) => w.text === '+1 HEART'));
    assert.equal(v.prompt, null, 'the art has its own words for this');
    assert.ok(near(wait(round, 'clear'), R.CLEAR, 0.05));

    // The next stage: faster, the wall of fire back at its furthest, and a clear road to begin with.
    const at = round.look();
    v = round.view();
    assert.deepEqual([at.phase, at.stage, v.top, v.boss, at.x, at.lead, round.lives], ['run', 2, 8, null, 0, R.LEAD_MOST, 3]);
    assert.equal(v.prompt.text, 'RUN!');
    assert.ok(at.hazards[0].at - at.dist >= 35, `the first hazard is ${at.hazards[0].at - at.dist} m off`);
    assert.match(round.status(), /^Stage 2 · /);
    careful(round);
    assert.equal(round.look().phase, 'intro');
    assert.ok(near(round.look().dist - at.dist, 300, 1), 'the second stage is 300 m');
    assert.equal(round.view().boss.kind, 1);
  }
  // A boss of a later stage is tougher, and the fourth is the first again, a rank up.
  const later = atBoss('normal', 5, 4);
  assert.deepEqual([later.view().boss.kind, later.view().boss.rank], [0, 2]);
  wait(later, 'intro');
  fight(later);
  assert.equal(later.tally.soaked, 26 + 6 * 3);
  assert.equal(atBoss('hard', 5, 12).look().boss.full, 70);
});

test('a squirt lands when the boss is nearly in front of her, and not from the far side of the floor', () => {
  const round = atBoss('normal', 12, 1);
  wait(round, 'intro');
  // Over to the left wall, and squirt as the boss sways to the right.
  let t = 0;
  while (round.look().boss.x < 2.2 && t < 20) { round.update(DT, inputAt(mouseAt(-R.HALF), 600)); t += DT; }
  assert.ok(round.look().x < -4 || round.lives < 3);
  const soaked = round.tally.soaked, shots = round.tally.shots;
  for (let i = 0; i < 20 && round.look().boss.x > 2; i++) round.update(DT, inputAt(mouseAt(-R.HALF), 600, { fire: true }));
  assert.ok(round.tally.shots > shots && round.view().shots.length > 0 && round.view().runner.shot < 0.3);
  for (let i = 0; i < 30; i++) round.update(DT, inputAt(mouseAt(-R.HALF), 600));
  assert.equal(round.tally.soaked, soaked, 'water from 6 m to the side landed');
  // A metre and a half to the side of it the water bends over and lands.
  const hp = round.view().boss.hp;
  for (let i = 0; i < 40; i++) round.update(DT, inputAt(mouseAt(round.look().boss.x - 1.5), 600));
  for (let i = 0; i < 10; i++) round.update(DT, inputAt(mouseAt(round.look().boss.x - 1.5), 600, { fire: true }));
  for (let i = 0; i < 30; i++) round.update(DT, inputAt(mouseAt(round.look().boss.x - 1.5), 600));
  assert.ok(round.tally.soaked > soaked && round.view().boss.hp < hp, 'water from 1.5 m to the side missed');
});

test('the boss: its attacks hurt who stands still, spare who steps aside, and there is always a place to stand', () => {
  const sooner = {};
  for (const level of LEVELS) {
    for (const stage of [1, 2, 3, 6]) {
      // Standing still, not even shooting: every attack is at her.
      const still = atBoss(level, 30 + stage, stage);
      wait(still, 'intro');
      let t = 0, charged = 0, was = '', first = null;
      while (!still.over && t < 60) {
        const b = still.view().boss;
        if (b.mood === 'charge' && was !== 'charge') { charged++; if (first === null) first = t; }
        if (b.mood === 'idle' && was === 'charge') assert.ok(still.look().bombs.length + still.look().zones.length > 0, 'a charge without an attack');
        was = b.mood;
        still.update(DT, inputAt(mouseAt(0), 600));
        t += DT;
      }
      assert.ok(still.over && still.lives === 0 && !still.won, `${level}, stage ${stage}: stood still for ${t} s and lived`);
      assert.ok(charged >= 3 && first >= 1, `${charged} attacks, the first after ${first} s`);

      // Stepping aside at half a lean, three tenths of a second after it is thrown, with the phone.
      const round = atBoss(level, 30 + stage, stage);
      wait(round, 'intro');
      const half = R.SIDE * R.DODGE_LEAN, body = round.body;
      let had = 0, seenAt = null, attacks = 0, kinds = new Set(), lastCharge = -1, since = 0;
      const soon = sooner[level + stage] = {};
      t = 0;
      while (round.look().phase === 'boss' && t < 60) {
        const at = round.look(), n = at.bombs.length + at.zones.length;
        if (n > had) {
          attacks++;
          kinds.add(at.bombs.length + 'b' + at.zones.length + 'z');
          seenAt = t + R.DODGE_REACT;
          // Whatever has been thrown, there is a place to stand that she reaches before any of it
          // hurts, at half a lean, once she has seen it.
          const soonest = Math.min(...at.bombs.map((b) => b.left), ...at.zones.map((z) => z.left));
          const to = shelter(at.x, at, 0.05);
          assert.ok(to !== null, `${level}, stage ${stage}: nowhere to stand`);
          assert.ok(Math.abs(to - at.x) <= half * (soonest - R.DODGE_REACT), `${level}, stage ${stage}: ${Math.abs(to - at.x)} m to go in ${soonest} s`);
          // A warning of half a second at least before it.
          assert.ok(since >= 0.5, `it charged for ${since} s`);
          // A zone and a fireball together leave a strip between them that a lean can stop in.
          if (at.bombs.length === 1 && at.zones.length === 1) {
            const z = at.zones[0], b = at.bombs[0];
            const strip = b.tx > at.x ? b.tx - R.SPLASH - z.x1 : z.x0 - (b.tx + R.SPLASH);
            assert.ok(strip >= R.STAND - 1e-9, `${level}, stage ${stage}: ${strip} m to stand in`);
          }
          // What it throws comes sooner in a later stage, and never sooner than a player can lean.
          for (const b of at.bombs) { assert.ok(b.left >= R.BALL_LEAST - DT - 1e-9, `a fireball ${b.left} s in the air`); soon.ball = b.left; }
          for (const z of at.zones) { assert.ok(z.left >= R.WARN_LEAST - DT - 1e-9, `a zone warns for ${z.left} s`); soon.zone = z.left; }
          // What the art is given of it.
          const v = round.view();
          assert.deepEqual([v.bombs.length, v.zones.length], [at.bombs.length, at.zones.length]);
          for (const z of v.zones) assert.ok(!z.on && at.x > z.x0 && at.x < z.x1 && z.x1 - z.x0 <= 0.5 * 2 * R.HALF, 'a zone that she is not in, or over half the floor');
          assert.ok(at.bombs.length === 0 || at.zones.length > 0 || at.bombs.some((b) => Math.abs(b.tx - at.x) < 0.01), 'no fireball at her');
        }
        if (n === 0) seenAt = null;
        had = n;
        const mood = round.view().boss.mood;
        if (mood === 'charge') { if (lastCharge < 0) lastCharge = t; since = t - lastCharge; } else lastCharge = -1;
        let lean = 0;
        if (seenAt !== null && t >= seenAt && !standable(at.x, at, 0.15)) lean = shelter(at.x, at, 0.15) > at.x ? R.DODGE_LEAN : -R.DODGE_LEAN;
        body.lean = lean;
        round.update(DT, inputAt(800, 600, { phone: true }));
        t += DT;
      }
      assert.equal(round.lives, 3, `${level}, stage ${stage}: hit ${round.tally.hits} times in ${attacks} attacks`);
      assert.ok(attacks >= 12, `${attacks} attacks in a minute`);
      // Two fireballs from stage 2, a zone and a fireball together from stage 3.
      assert.equal(kinds.has('2b0z'), stage >= 2, [...kinds].join());
      assert.equal(kinds.has('1b1z'), stage >= 3, [...kinds].join());
      assert.ok(kinds.has('1b0z') && kinds.has('0b1z'), [...kinds].join());
    }
  }
  // In stage 1 as asked for, by the level; in stage 6 a fifth sooner, down to the least.
  const first = { easy: [1.8, 1.3], normal: [1.6, 1.1], hard: [1.35, 0.9] };
  for (const level of LEVELS) {
    const one = sooner[level + 1], six = sooner[level + 6];
    assert.ok(near(one.ball, first[level][0], 0.02) && near(one.zone, first[level][1], 0.02), `${level}: ${JSON.stringify(one)}`);
    assert.ok(six.ball < one.ball - 0.1 && six.zone < one.zone - 0.09, `${level}: ${JSON.stringify(six)} in stage 6`);
  }
});

test('the boss attacks sooner on a harder level and in a later stage, and faster once it is angry', () => {
  // Seconds from the end of one attack to the charge of the next, for who steps aside and does not shoot.
  const pauses = (level, stage, from, to) => {
    const round = atBoss(level, 40, stage);
    wait(round, 'intro');
    let t = 0, freeAt = null, had = 0, was = 'idle', seenAt = null;
    const list = [];
    while (round.look().phase === 'boss' && t < to) {
      const at = round.look(), n = at.bombs.length + at.zones.length, mood = round.view().boss.mood;
      if (n > had) seenAt = t + 0.3;
      if (n === 0 && had > 0) freeAt = t;
      if (n === 0) seenAt = null;
      if (mood === 'charge' && was !== 'charge' && freeAt !== null && t >= from) list.push(t - freeAt);
      was = mood;
      had = n;
      const to2 = seenAt !== null && t >= seenAt && !standable(at.x, at, 0.15) ? shelter(at.x, at, 0.15) : at.x;
      round.update(DT, inputAt(mouseAt(to2), 600));
      t += DT;
    }
    assert.equal(round.lives, 3);
    return list.reduce((a, b) => a + b, 0) / list.length;
  };
  const easy = pauses('easy', 1, 0, 38), normal = pauses('normal', 1, 0, 38), hard = pauses('hard', 1, 0, 38);
  assert.ok(near(easy, 2.6, 0.3) && near(normal, 2.0, 0.25) && near(hard, 1.5, 0.2), `${easy}, ${normal}, ${hard} s`);
  const late = pauses('normal', 6, 0, 38);
  assert.ok(late < normal - 0.3 && late >= 1, `${late} s in stage 6`);
  assert.ok(pauses('hard', 12, 0, 38) >= 0.85, 'never under a second, give or take');
  const angry = pauses('normal', 1, 42, 70);
  assert.ok(near(angry, 1.0, 0.2), `${angry} s once it is angry`);
});

// ---- the phone --------------------------------------------------------------------------------------

test('the count in answers to the player and scores nothing', () => {
  withBody((does) => {
    const round = newRound('normal', 5);
    let v = round.view();
    sane(v, 'before anything');
    assert.deepEqual([v.prompt, v.panel, v.runner.moving], [null, null, false]);
    assert.deepEqual(v.hints.map((h) => h.tone), ['run', 'stop', 'jump']);
    assert.match(v.hints[0].text, /button/);

    does.running = true;
    does.pace = 2.2;
    moved(round, 1, true);
    v = round.view();
    sane(v, 'jogging in the count in');
    assert.deepEqual(v.hints.map((h) => h.text), ['JOG on the spot to run', 'STAND STILL to stop', 'JUMP over gaps and beams']);
    assert.ok(v.runner.moving && v.runner.stride > 1, 'she does not jog on the spot');
    assert.deepEqual([v.panel.mode, v.panel.running, v.panel.pace], ['run', true, 2.2]);
    assert.deepEqual([v.gone, v.speed, v.prompt], [0, 0, null]);

    does.jump = true;
    moved(round, 0.3, true);
    v = round.view();
    assert.ok(v.runner.air && v.runner.y > 0.5 && v.panel.jump < 0.35 && v.panel.jumps === 1, 'she does not hop');
    does.shot = true;
    moved(round, 0.1, true);
    v = round.view();
    assert.ok(v.runner.shot < 0.15 && v.panel.shot < 0.15 && v.panel.shots === 1, 'she does not squirt');
    does.running = false;
    moved(round, 1, true);
    v = round.view();
    assert.deepEqual([v.runner.moving, v.runner.air, v.panel.running], [false, false, false]);
    const stride = v.runner.stride;
    moved(round, 1, true);
    assert.equal(round.view().runner.stride, stride, 'she jogs while the player stands');

    // Nothing of it counted, nothing came down the road, and the body was told it is practice.
    assert.deepEqual([round.score, round.look().dist, round.look().lead, round.tally.leaps, round.tally.shots], [0, 0, R.LEAD, 0, 0]);
    assert.ok(does.practice.every((p) => p === true));
    assert.deepEqual(round.view(), round.view(), 'looking at it changes it');
    round.draw(stubContext(), 1);

    // Then the round begins: the hints go, and she stands on the ground whatever she was doing.
    does.jump = true;
    moved(round, 0.1, true);
    moved(round, 0.1, false);
    v = round.view();
    assert.deepEqual([v.hints, v.runner.air, v.prompt.text], [null, false, 'RUN!']);
  });
});

test('with the phone: jogging runs, standing stops, a jump leaps, and at a boss a lean dodges and a shake squirts', () => {
  withBody((does) => {
    const round = newRound('normal', 12);
    does.running = true;
    moved(round, 1, false);
    assert.ok(near(round.look().speed, 7.5, 1e-9) && round.look().dist > 5);
    assert.equal(does.practice.some(Boolean), false, 'the run is no practice');
    does.jump = true;
    does.shot = true;               // a jog shakes the phone: no water on the road
    moved(round, 0.2, false);
    assert.ok(round.look().air >= 0 && round.tally.leaps === 1 && round.tally.shots === 0);
    let v = round.view();
    sane(v, 'in a leap');
    assert.deepEqual([v.panel.mode, v.panel.running, v.panel.jumps, v.shots.length], ['run', true, 1, 0]);
    does.running = false;
    moved(round, 1.5, false);
    assert.equal(round.look().speed, 0);
    assert.equal(round.view().prompt.text, 'RUN!');

    // To the boss, the body doing what the screen calls.
    let wasJump = false, t = 0, run = false, change = null;
    does.practice.length = 0;
    while (round.look().phase === 'run') {
      const p = round.view().prompt, tone = p ? p.tone : null;
      const want = tone === 'stop' || tone === 'wait' ? false : (tone === 'go' || tone === 'run' ? true : run);
      if (want !== run && !change) change = { to: want, at: t + 0.3 };
      if (change && t >= change.at) { run = change.to; change = null; }
      does.running = run;
      if (p && p.text === 'JUMP!' && !wasJump) does.jump = true;
      wasJump = !!p && p.text === 'JUMP!';
      does.practice.length = 0;
      moved(round, 0.05, false);
      if (round.look().phase === 'run') assert.equal(does.practice.some(Boolean), false);
      t += 0.05;
      assert.ok(t < 200);
    }
    assert.equal(round.lives, 3);
    // While it arrives the phone is taken up another way: practice again.
    does.practice.length = 0;
    does.running = false;
    moved(round, 1, false);
    assert.equal(round.look().phase, 'intro');
    assert.ok(does.practice.every(Boolean));
    assert.match(round.view().prompt.text, /^LEAN to dodge · SHAKE to shoot$/);
    assert.equal(round.view().panel.mode, 'boss');
    while (round.look().phase === 'intro') moved(round, 0.05, false);
    does.practice.length = 0;

    // A full lean is 7 m/s, half a lean half of that, upright stays; the walls hold her.
    does.lean = 0.5;
    moved(round, 0.5, false);
    assert.ok(near(round.look().x, 0.5 * R.SIDE * 0.5, 0.2), `${round.look().x} m in half a second at half a lean`);
    v = round.view();
    assert.ok(v.runner.slant > 0.3 && v.panel.lean === 0.5 && !v.runner.moving);
    does.lean = -1;
    moved(round, 1.5, false);
    assert.equal(round.look().x, -R.HALF);
    does.lean = 0;
    const hits = round.tally.hits;
    moved(round, 0.3, false);
    if (round.tally.hits === hits) assert.equal(round.look().x, -R.HALF);
    assert.equal(does.practice.some(Boolean), false, 'the fight is no practice');

    // One shake, one squirt; a jump does nothing here.
    const shots = round.tally.shots, leaps = round.tally.leaps;
    for (let i = 0; i < 5; i++) { does.shot = true; does.jump = i === 2; moved(round, 0.2, false); }
    assert.equal(round.tally.shots - shots, 5);
    assert.equal(round.tally.leaps, leaps);
    assert.equal(round.view().runner.air, false);
    sane(round.view(), 'in a fight with the phone');
  });
});

// ---- whole rounds -----------------------------------------------------------------------------------

test('the demo plays five minutes at every level, gets to the second stage, and every view of it is sane', () => {
  let lostInAll = 0;
  for (const level of LEVELS) {
    const random = rng(21 + level.length);
    let round = def.play(PS.arcadeEnv(level, { random }));
    let score = 0, stage = 1, rounds = 0, phases = new Set(), tones = new Set(), lost = 0, stages = 0, fx = new Set(), drawn = 0;
    for (let i = 0; i < 300 * 60; i++) {
      const want = round.auto();
      assert.ok(Number.isFinite(want.px) && Number.isFinite(want.py));
      const lives = round.lives, was = round.look().stage;
      round.update(DT, inputAt(want.px, want.py, { fire: want.fire }));
      const v = round.view();
      sane(v, `${level}, ${(i / 60).toFixed(2)} s`);
      assert.ok(Number.isFinite(round.score) && round.score >= score, 'the score went down');
      assert.ok(round.lives === lives || round.lives === lives - 1 || (round.lives === lives + 1 && v.phase === 'clear'), 'hearts come and go one at a time');
      assert.equal(v.hearts, round.lives);
      score = round.score;
      lost += Math.max(0, lives - round.lives);
      stages += v.stage - was;
      stage = Math.max(stage, v.stage);
      phases.add(v.phase);
      if (v.prompt) tones.add(v.prompt.tone);
      for (const f of v.fx) fx.add(f.kind);
      if (i % 20 === 0) {
        const g = stubContext();
        round.draw(g, i / 60);
        drawn += Object.keys(g.calls).length;
        assert.equal(typeof round.status(), 'string');
      }
      if (round.over) {
        assert.equal(round.won, false);
        assert.equal(round.lives, 0);
        rounds++;
        score = 0;
        round = def.play(PS.arcadeEnv(level, { random }));
      }
    }
    assert.ok(stage >= 2, `${level}: the demo never got past stage ${stage}`);
    assert.ok(drawn > 0, 'nothing was drawn');
    assert.deepEqual([...phases].sort().filter((p) => p !== 'down'), ['boss', 'clear', 'intro', 'run'], level);
    assert.deepEqual([...tones].sort(), TONES.slice().sort(), level);
    for (const kind of ['splash', 'burst', 'spark', 'dust', 'ring', 'star']) assert.ok(fx.has(kind), `${level}: no '${kind}' in five minutes`);
    // Good, but human: it loses a heart now and then, and not all of them at once.
    assert.ok(lost <= 14 && rounds <= 3, `${level}: ${lost} hearts lost in ${stages} stages and ${rounds} rounds`);
    lostInAll += lost;
  }
  assert.ok(lostInAll >= 3, `the demo lost ${lostInAll} hearts in a quarter of an hour`);
});

test('a demo round ends some time, and a pause holds everything still', () => {
  const random = rng(3);
  const round = def.play(PS.arcadeEnv('hard', { random }));
  let t = 0;
  while (!round.over) {
    const want = round.auto();
    round.update(DT, inputAt(want.px, want.py, { fire: want.fire }));
    t += DT;
    assert.ok(t < 40 * 60, 'the demo plays for ever');
    if (Math.round(t * 60) === 2000) {
      // No update, as in a pause: the view stays as it is, whatever the time the art is given.
      const before = JSON.stringify(round.view());
      round.draw(stubContext(), 5);
      round.draw(stubContext(), 500);
      assert.equal(JSON.stringify(round.view()), before);
    }
  }
  assert.ok(round.look().stage >= 2 && t > 60, `it ended in stage ${round.look().stage} after ${t} s`);
});

test('odd frames do no harm: none at all, a very long one, a mouse off the screen', () => {
  const round = newRound('normal', 2);
  round.update(0, inputAt(800, 600, { fire: true }));
  round.update(NaN, inputAt(800, 600, { fire: true }));
  assert.equal(round.view().hints !== null, true, 'no time has passed');
  round.update(5, inputAt(-4000, -4000, { fire: true }));
  sane(round.view(), 'after five seconds in one frame');
  assert.ok(round.look().dist < 7.5 * 0.3, `${round.look().dist} m in one frame`);
  for (let i = 0; i < 600; i++) round.update(0.1, inputAt(i % 7 ? 9000 : -9000, i % 3 ? 5000 : -5000, { fire: i % 11 < 8 }));
  sane(round.view(), 'after a minute of long frames');
  assert.ok(Number.isFinite(round.score));
});

test('the game says how it is played', () => {
  assert.deepEqual([def.id, def.title, def.grip, def.countIn], ['splash-run', 'Splash Run', true, 7]);
  assert.ok(def.blurb.length <= 70 && /JOG/.test(def.controls) && /STAND/.test(def.controls) && /JUMP/.test(def.controls) && /LEAN/.test(def.controls) && /SHAKE/.test(def.controls));
  assert.ok(/button/.test(def.keys) && def.action === undefined && def.sides === undefined);
  const g = stubContext();
  def.art(g, 340, 180, 1.5);
  assert.ok(Object.keys(g.calls).length > 0, 'the card has no picture');
});
