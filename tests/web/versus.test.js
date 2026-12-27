// Run with: node --test tests/web/
// Table tennis between two people: the second has the bot's side of the table, and the same game as the first.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const js = path.join(__dirname, '../../web/js');
for (const f of ['vec.js', 'physics.js', 'calibrate.js', 'controller.js', 'game.js']) require(path.join(js, f));
require(path.join(js, 'games.js'));
const PS = globalThis.PS;
const { v3, TABLE: T } = PS;
const near = (a, b, eps = 1e-9) => a.every((x, i) => Math.abs(x - b[i]) <= eps);
const SIDES = ['player', 'ai'];

// Two made-up players. Returns what happened, and the game.
function match({ level = 'normal', seed = 1, seconds = 1200, swap = false } = {}) {
  const game = new PS.Game({ level, versus: true });
  const autos = [1, 2].map((n) => new PS.AutoPlayer(PS.seeded(seed * 10 + n)));
  if (swap) autos.reverse();
  const all = [];
  game.startMatch();
  if (swap) { game.firstServer = game.server = 'ai'; game.beginServe(); }
  for (let i = 0; i < seconds * 60 && game.phase !== 'over'; i++) {
    game.update(1 / 60, autos[0].control(game.seenBy('player')), autos[1].control(game.seenBy('ai')));
    all.push(...game.events.splice(0));
  }
  return { game, all };
}

test('two people play whole matches, serving in turns, with rallies, and either can win', () => {
  const won = { player: 0, ai: 0 };
  let hits = 0, points = 0;
  for (const level of PS.LEVEL_ORDER) {
    for (let seed = 1; seed <= 6; seed++) {
      const { game, all } = match({ level, seed });
      assert.equal(game.phase, 'over', `${level} ${seed}: ${JSON.stringify(game.score)}`);
      won[game.winner]++;
      assert.deepEqual([...new Set(all.filter((e) => e.type === 'serve').map((e) => e.who))].sort(), ['ai', 'player']);
      assert.equal(all.filter((e) => e.type === 'point' && e.reason === 'fault').length, 0);
      for (const who of SIDES) assert.ok(all.some((e) => e.type === 'paddle' && e.who === who));
      hits += all.filter((e) => e.type === 'paddle').length;
      points += all.filter((e) => e.type === 'point').length;
    }
  }
  assert.ok(won.player > 2 && won.ai > 2, JSON.stringify(won));
  assert.ok(hits / points > 2, `${hits} hits in ${points} points`);
});

test('neither side of the table is the better one: with sides changed the same match goes the same way', () => {
  for (const level of PS.LEVEL_ORDER) {
    const a = match({ level, seed: 3 }), b = match({ level, seed: 3, swap: true });
    const mirrored = b.all.map((e) => (e.type === 'paddle' ? { ...e, who: SIDES[1 - SIDES.indexOf(e.who)], p: PS.flip(e.p) } : e));
    const strokes = a.all.filter((e) => e.type === 'paddle'), others = mirrored.filter((e) => e.type === 'paddle');
    assert.equal(strokes.length, others.length);
    strokes.forEach((e, i) => assert.ok(e.who === others[i].who && near(e.p, others[i].p, 1e-6), `${level}: stroke ${i} of ${strokes.length}: ${e.who} ${e.p}, ${others[i].who} ${others[i].p}`));
    assert.deepEqual([a.game.score.player, a.game.score.ai], [b.game.score.ai, b.game.score.player]);
  }
});

test('each sees the ball come from the far end, and themselves near', () => {
  const game = new PS.Game({ versus: true });
  game.startMatch();
  game.ball.p = [0.2, 1, 0.9]; game.ball.v = [1, 0, -3];
  const seen = game.seenBy('ai');
  assert.ok(near(seen.ball.p, [-0.2, 1, -0.9]) && near(seen.ball.v, [-1, 0, 3]));
  assert.equal(seen.server, 'ai');
  assert.equal(seen.player, game.rival);
  assert.equal(game.seenBy('player'), game);
  assert.ok(near(game.ball.p, [0.2, 1, 0.9]), 'looking changes nothing');
});

// Holds both paddles still, the receiver's at `held`, and hits a ball from `who` with the face turned `yaw`.
function shotAt(who, { level = 'normal', held = PS.PADDLE_REST, yaw = 0, elev = 0, power = 0.4 } = {}) {
  const game = new PS.Game({ level, versus: true });
  const face = { pos: PS.PADDLE_REST.slice(), q: PS.poseFromAim(yaw, elev), spin: 0 }, wait = { pos: held.slice(), q: PS.poseFromAim(0, 0), spin: 0 };
  game.startMatch();
  for (let i = 0; i < 300; i++) game.update(1 / 60, who === 'player' ? face : wait, who === 'player' ? wait : face);
  const hand = game.hand(who);
  game.phase = 'rally';
  const from = [0, T.H + 0.25, 1.5];
  game.ball.p = who === 'ai' ? PS.flip(from) : from;
  game._playerHit(power, hand);
  // Where it passes the receiver, as the receiver has it.
  const at = PS.predict(game.ball, 3, (b) => Math.abs(b.p[2]) >= held[2] && Math.sign(b.p[2]) === (who === 'ai' ? 1 : -1));
  return { at: at && (who === 'ai' ? at.p : PS.flip(at.p)), game };
}

test('a shot goes the way it is aimed, but near enough to the other player to be reached: more so on Easy', () => {
  for (const who of SIDES) {
    const off = {};
    for (const level of PS.LEVEL_ORDER) {
      const held = [0.35, PS.PADDLE_REST[1], PS.PADDLE_REST[2]];
      const right = shotAt(who, { level, held, yaw: 0.5 }).at, left = shotAt(who, { level, held, yaw: -0.5 }).at;
      assert.ok(right[0] < left[0], 'the right of the one who hits is the left of the other');
      off[level] = Math.abs(left[0] - right[0]);
      const to = (x) => shotAt(who, { level, held: [x, held[1], held[2]] }).at[0];
      assert.ok(to(0.5) > to(-0.5) + 0.2, 'it follows the paddle of the other');
    }
    assert.ok(off.easy < off.normal && off.normal < off.hard, JSON.stringify(off));
  }
});

test('what is hit badly still goes out', () => {
  for (const who of SIDES) {
    for (const [elev, want, power] of [[0.8, 'long', 0.9], [-0.8, 'net', 0.15]]) {
      const { game } = shotAt(who, { elev, power });
      for (let i = 0; i < 300 && game.phase === 'rally'; i++) game.update(1 / 60, null, null);
      assert.equal(game.lastPoint.winner, SIDES[1 - SIDES.indexOf(who)], want);
      assert.ok(['long', 'net', 'short'].includes(game.lastPoint.reason), game.lastPoint.reason);
    }
  }
});

test('only the server\'s flick tosses the ball', () => {
  for (const server of SIDES) {
    const game = new PS.Game({ versus: true });
    game.startMatch();
    game.server = server;
    game.beginServe();
    const still = { pos: PS.PADDLE_REST.slice(), q: PS.poseFromAim(0, 0), spin: 0 };
    const flick = { ...still, vel: [0, 2, 0] };
    const step = (a, b) => game.update(1 / 60, server === 'player' ? a : b, server === 'player' ? b : a);
    for (let i = 0; i < 90; i++) step(still, still);
    for (let i = 0; i < 5; i++) step(still, flick);
    assert.equal(game.toss, null);
    step(flick, still);
    assert.ok(game.toss);
    assert.ok(v3.len(v3.sub(game._seen(game.hand(server), game.ball.p), PS.serveSpot(PS.PADDLE_REST))) < 0.2, 'in front of who serves');
  }
});

test('the settings are each player\'s own', () => {
  const own = (over) => Object.assign(Object.create(PS.TUNING), over);
  const still = (tuning) => ({ pos: PS.PADDLE_REST.slice(), q: PS.poseFromAim(0, 0), spin: 0, tuning });
  // How hard a swing has to be, and how near the ball has to come.
  const game = new PS.Game({ versus: true });
  game.startMatch();
  for (let i = 0; i < 2; i++) game.update(1 / 60, { ...still(own({ powerSpeed: 6, hitRadius: 0.4 })), vel: [0, 0, -1.5] }, { ...still(), vel: [0, 0, -1.5] });
  assert.ok(Math.abs(game._hitPower(game.player) - 0.25) < 0.02 && Math.abs(game._hitPower(game.rival) - 0.5) < 0.02);
  assert.equal(game.player.tuning.hitRadius, 0.4);
  assert.equal(game.rival.tuning.hitRadius, PS.TUNING.hitRadius);
  // How much the ball comes to whoever it is played to.
  for (const who of SIDES) {
    const spread = (feed) => {
      const at = [0.5, -0.5].map((yaw) => {
        const g = new PS.Game({ level: 'easy', versus: true });
        g.startMatch();
        const other = SIDES[1 - SIDES.indexOf(who)], wait = still(own({ feed })), hit = { ...still(own({ feed: 1 - feed })), q: PS.poseFromAim(yaw, 0) };
        for (let i = 0; i < 60; i++) g.update(1 / 60, who === 'player' ? hit : wait, who === 'player' ? wait : hit);
        g.phase = 'rally';
        g.ball.p = g._seen(g.hand(who), [0, T.H + 0.25, 1.5]);
        g._playerHit(0.4, g.hand(who));
        return g._seen(g.hand(other), PS.predict(g.ball, 3, (b) => g._seen(g.hand(other), b.p)[2] >= PS.PADDLE_REST[2]).p)[0];
      });
      return Math.abs(at[0] - at[1]);
    };
    assert.ok(spread(1) < 0.7 * spread(0), `${who}: ${spread(1)} ${spread(0)}`);
  }
});
