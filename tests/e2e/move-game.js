// Plays Bowling in Chrome with the motion of a made-up phone and nothing else, and records
// it: no mouse, no key, no button. The phone is moved the way an ordinary player at home moves:
//   bowling  a relaxed swing of the whole arm back and forward whenever a ball is ready, now and
//            then a harder one, always a little across the body; and now and then a side button of
//            the phone held first, to start from the other side of the lane and bowl across it
//   NODE_PATH=<dir containing playwright> node tests/e2e/move-game.js bowling <output.webm> [seconds of play]
// Passes when the round counted in for as long as the game asks; the phone was told to mind
// the gripping hand while it was played and not while it was paused; nothing in the game moved in the pause, though
// the player did; it was played on after that; the score came to what a player would call playing;
// at least nine in ten moves were seen, and hardly anything else was taken for one; the phone was
// told to buzz; its samples went out in step with the clock; and the page had no errors.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordInput } = require(path.join(os.homedir(), '.claude/tools/pw_record_input.js'));
const { start } = require('./serve-web.js');
const { phoneSocket } = require('./fake-phone.js');
const { message, turned, ease, STEP } = require('../web/hand.js');
const { rng } = require('../web/stub-canvas.js');
const { quat, v3 } = globalThis.PS;

const SIZE = { width: 1280, height: 720 };
const DEG = Math.PI / 180;
const SENSOR = { bias: [0.2, -0.1, 0.15], clip: 39 };   // about as far off as a real phone's accelerometer
const AIMING = 1.5;               // seconds the phone is pointed at the screen before the game is opened
const PAUSE = 3.5;                // seconds the round is paused for, at least
const REACTS = 0.35;              // seconds until a player does something about what the screen shows
const SEEN_LEAST = 0.9;           // the share of the moves that has to be seen
const FALSE_MOST = 0.1;           // moves seen that nobody made, as a share of those made
const COUNT_IN_OFF = 0.5;         // seconds the count in may be out: it only passes in whole frames
const LATE_MOST = 0.2;            // seconds the samples may ever be behind the clock

// ---- the player's body ---------------------------------------------------------------------------

// Something of the body that goes from one value to the next as a hand does, slow, fast, slow.
// It is told where to go as the player makes up his mind, and stays where it was last sent.
function Channel(value) { this.keys = [[-1, value]]; }
Channel.prototype.to = function (t, value) { this.keys.push([t, value]); };
Channel.prototype.at = function (t) {
  const k = this.keys;
  let i = k.length - 1;
  if (t >= k[i][0]) return k[i][1];
  while (i > 1 && t < k[i - 1][0]) i--;
  return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * ease((t - k[i - 1][0]) / (k[i][0] - k[i - 1][0]));
};
Channel.prototype.wait = function (t) { this.to(t, this.keys[this.keys.length - 1][1]); };   // stays as it is until t

// Each player: pose(t), where the phone is (see hand.js), t in seconds of the phone's clock; ready(t),
// called once as the game opens; think(t, screen), called before every sample with what he has seen
// on the screen, which decides the next move; idle(t), whether he is between two moves; and moves:
// { from, to: seconds, side } of each move made.

// Stands facing the screen, a little off square, the phone gripped at the end of the right arm.
function Bowler(random) {
  const some = (lo, hi) => lo + (hi - lo) * random();
  // Degrees: the arm forward of hanging, the elbow bent, the hand turned about the arm; and metres
  // stepped towards the screen. To begin with the forearm is held out, the phone pointing ahead.
  const swing = new Channel(15), elbow = new Channel(75), twist = new Channel(0), step = new Channel(0);
  const base = turned([0, -1, 0], [0, 0, -1]), body = quat.fromAxisAngle([0, 1, 0], -5 * DEG);
  let way = -7, busy = 0, throws = 0, readyAt = null, sidedAt = 0, letGo = null;
  this.moves = [];
  this.pose = (t) => {
    const axis = [Math.cos(way * DEG), 0, Math.sin(way * DEG)];
    const hang = 1.5 * Math.sin(2.1 * t) + 0.5 * Math.sin(5.3 * t);      // an arm is never quite still
    const upper = quat.fromAxisAngle(axis, (swing.at(t) + hang) * DEG);
    const fore = quat.fromAxisAngle(axis, (swing.at(t) + hang + elbow.at(t)) * DEG);
    const a = quat.rotate(upper, [0, -1, 0]), b = quat.rotate(fore, [0, -1, 0]);
    const q = quat.mul(quat.fromAxisAngle(b, -(twist.at(t) + 2 * Math.sin(1.3 * t)) * DEG), quat.mul(fore, base));
    const shoulder = [0.2 + 0.015 * Math.sin(1.7 * t), 1.4 + 0.008 * Math.sin(3.1 * t), -step.at(t)];
    return { q: quat.mul(body, q), p: quat.rotate(body, v3.add(shoulder, v3.add(v3.scale(a, 0.3), v3.scale(b, 0.33)))) };
  };
  this.ready = (t) => {
    for (const c of [swing, elbow]) { c.wait(t + 0.2); c.to(t + 1, 0); }
    busy = t + 1.4;
  };
  this.idle = (t) => t >= busy;
  this.think = (t, screen) => {
    if (letGo !== null && t >= letGo) { letGo = null; this.press(0); }
    // One throw while the round counts in, one for each ball, and he does not stop for a pause.
    const wants = screen.paused || (screen.phase === 'ready' ? throws === 0 : screen.ball);
    if (!wants || t < busy) { readyAt = null; return; }
    if (readyAt === null) readyAt = t + (screen.phase === 'ready' ? 0 : REACTS + some(0, 0.5));
    if (t < readyAt) return;
    readyAt = null;
    if (!screen.paused && screen.phase === 'play' && throws % 3 === 1 && sidedAt !== throws) {
      // Over to the other side first: the button held until the ball is there.
      this.press(screen.from > 0 || !screen.from && sidedAt === 0 ? -1 : 1);
      sidedAt = throws;
      letGo = t + (screen.from ? 1.6 : 0.8);
      busy = letGo + 0.5;
      return;
    }
    throws++;
    const hard = throws % 4 === 0;
    const a = t + 0.05, b = a + some(0.65, 0.85), c = b + (hard ? some(0.48, 0.55) : some(0.6, 0.75));
    const d = c + some(0.15, 0.35), e = d + some(0.7, 0.9);
    way = -7 + some(-4, 4) + (screen.phase === 'play' ? ((screen.spot || 0) - (screen.from || 0)) / 0.04 : 0);   // from where the ball starts to the pins that stand
    swing.wait(a); swing.to(b, hard ? -some(60, 70) : -some(32, 48)); swing.to(c, hard ? some(80, 95) : some(48, 68)); swing.wait(d); swing.to(e, 0);
    elbow.wait(b); elbow.to(c, some(10, 30)); elbow.wait(d); elbow.to(e, 0);
    twist.wait(b); twist.to(c, some(0, 18)); twist.wait(d); twist.to(e, 0);
    step.wait(a + 0.2); step.to(c, some(0.2, 0.45)); step.wait(d); step.to(e + 0.3, 0);
    this.moves.push({ from: a, to: d, side: 0 });
    busy = e + 0.3;
  };
}

// What is asked of a game: its player; what he sees on the screen; everything in the game that a
// pause has to hold still; how many moves the game has acted on; and the least score, given the
// seconds played and the moves made. look, still and taken run in the page.
const GAMES = {
  bowling: {
    Player: Bowler, move: 'swings',
    look: (r) => ({ ball: r.lane().phase === 'ready', from: r.lane().from, spot: r.lane().spot }),
    still: (r) => JSON.stringify([r.score, r.lane()]),
    taken: (r) => r.lane().rolls.length + (r.lane().phase === 'roll' || r.lane().phase === 'pins' ? 1 : 0),
    told: (r) => `${r.lane().rolls.length} balls, pins ${r.lane().rolls.join(' ')}, the next from ${r.lane().from.toFixed(2)} m`,
    least: (secs, made) => 4 * made,                  // four pins a ball
  },
};

// Notes in the page every move the game sees, by the phone's clock, and counts the frames drawn.
function listen() {
  const PS = window.PS;
  window.__seen = [];
  window.__frames = 0;
  (function frame() { window.__frames++; requestAnimationFrame(frame); })();
  const swing = PS.Bowling.Swing.prototype, feedSwing = swing.feed;
  swing.feed = function (s) {
    const thrown = feedSwing.call(this, s);
    if (thrown) window.__seen.push({ t: s.t, side: 0 });
    return thrown;
  };
}

(async () => {
  const id = process.argv[2], game = GAMES[id];
  if (!game) throw new Error(`usage: move-game.js <${Object.keys(GAMES).join('|')}> <output.webm> [seconds]`);
  const out = path.resolve(process.argv[3] || `${id}.webm`);
  const seconds = Number(process.argv[4]) || 52;
  const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pingswing-video-'));
  const server = await start(0);
  const phone = phoneSocket(server);
  const browser = await chromium.launch({ channel: 'chrome', args: [`--window-size=${SIZE.width},${SIZE.height}`] });
  const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: videoDir, size: SIZE } });
  await recordInput(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  const player = new game.Player(rng(20261224));
  player.press = (way) => phone.send({ t: 'cmd', c: 'side', v: String(way) });     // a side button, 0: let go of
  const screen = { phase: '', paused: false };        // what the player has seen on it
  let samples = 0, late = 0, streaming = true, result = '', failure = null, stream = null;
  const now = () => samples * STEP;                   // seconds, by the phone's clock

  // The phone: a sample every 10 ms, in step with the clock, from now until the run is over.
  async function run() {
    const began = performance.now();
    while (streaming) {
      const t = now(), ahead = t * 1000 - (performance.now() - began);
      if (ahead > 0) { await new Promise((r) => setTimeout(r, ahead)); continue; }
      late = Math.max(late, -ahead / 1000);
      player.think(t, screen);
      phone.send(message(player.pose, t, Math.round(t * 1000), SENSOR));
      samples++;
    }
  }
  const inPage = (what) => page.evaluate(`(${what})(window.pingSwing.round())`);
  // The states the phone was sent, each with the time it came.
  const states = [];
  const listenForStates = () => {
    const push = phone.got.push.bind(phone.got);
    phone.got.push = (m) => {
      if (m.t === 'state') {
        states.push({ ...m, at: now() });
        screen.phase = m.phase;
        screen.paused = !!m.paused;
      }
      return push(m);
    };
  };
  const until = async (what, done, secs) => {
    for (const end = Date.now() + secs * 1000; !done();) {
      if (Date.now() > end) throw new Error(what);
      await page.waitForTimeout(20);
    }
  };
  // Watches the screen for the player while `goesOn` says so.
  const watch = async (goesOn) => {
    while (goesOn()) {
      const s = await inPage(game.look);
      setTimeout(() => Object.assign(screen, s), REACTS * 1000);
      await page.waitForTimeout(50);
    }
  };

  try {
    listenForStates();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await until('the page did not connect to the phone', () => phone.socket, 5);
    await page.evaluate(listen);
    stream = run();
    stream.catch((e) => errors.push(String(e)));
    await page.waitForTimeout(AIMING * 1000);
    phone.send({ t: 'cmd', c: 'game', v: id });
    const state = () => states[states.length - 1] || {};
    await until(`the phone could not open ${id}`, () => state().game === id && state().phase === 'ready', 3);
    const openedAt = state().at;
    player.ready(now());
    const asked = await page.evaluate((game) => PS.GAMES[game].countIn || 3, id);
    await until('the count in did not end', () => state().phase === 'play', asked + 3);
    const playFrom = state().at, counted = playFrom - openedAt;
    if (Math.abs(counted - asked) > COUNT_IN_OFF) throw new Error(`counted in for ${counted.toFixed(1)} s, the game asks for ${asked}`);
    const framesFrom = await page.evaluate(() => window.__frames), startedAt = Date.now();

    const over = () => state().phase === 'over';
    await watch(() => now() - playFrom < seconds * 0.45 && !over());

    // Paused half way: every touch counts again, and whatever the player does moves nothing.
    phone.send({ t: 'cmd', c: 'pause' });
    const pausedAt = now();
    await until('the round did not pause', () => state().paused, 2);
    const held = await inPage(game.still), scoreHeld = Number(state().score);
    if (state().grip !== false) throw new Error('the phone still minded the grip in the pause');
    const movesBefore = player.moves.length;
    await until('the player never came to rest', () => now() - pausedAt > PAUSE && player.idle(now()), 10);
    if (player.moves.length === movesBefore) throw new Error('nobody moved in the pause, so it shows nothing');
    if ((await inPage(game.still)) !== held) throw new Error('the game moved while it was paused');
    phone.send({ t: 'cmd', c: 'pause' });
    const resumedAt = now(), pause = resumedAt - pausedAt;
    await until('the round did not go on', () => !state().paused, 2);

    await watch(() => now() - playFrom - pause < seconds && !over());
    const endedAt = now(), played = endedAt - playFrom - pause;
    const [score, taken, told] = [Number(state().score), await inPage(game.taken), await inPage(game.told)];
    const frames = (await page.evaluate(() => window.__frames)) - framesFrom, fps = frames / ((Date.now() - startedAt) / 1000);
    const seen = await page.evaluate(() => window.__seen);
    await page.waitForTimeout(500);

    // Which of the moves were seen. Those begun or ended outside play are not counted, but what is
    // seen of them is not false either.
    const inPlay = (m) => (m.from > playFrom && m.to < pausedAt) || (m.from > resumedAt && m.to < endedAt);
    const left = seen.slice();
    let made = 0, saw = 0;
    for (const m of player.moves) {
      const at = left.findIndex((s) => s.side === m.side && s.t >= m.from && s.t <= m.to);
      if (at >= 0) left.splice(at, 1);
      if (inPlay(m)) { made++; if (at >= 0) saw++; }
    }
    const counts = `${made} ${game.move} made, ${saw} seen, ${made - saw} missed, ${left.length} false`;
    const buzzes = phone.got.filter((m) => m.t === 'hit').length;
    result = `${counts}; score ${score} in ${played.toFixed(0)} s of play (${told}); counted in ${counted.toFixed(1)} s of ${asked}; `
      + `paused ${pause.toFixed(1)} s; ${buzzes} buzzes; samples at most ${Math.round(late * 1000)} ms late; ${Math.round(fps)} frames/s`;

    if (states.some((s) => s.game === id && s.phase !== 'over' && s.grip === s.paused)) throw new Error('the phone was not told of the grip all the while it was played');
    if (!(score > scoreHeld)) throw new Error(`nothing was scored after the pause: ${scoreHeld}, then ${score}`);
    if (score < game.least(played, made)) throw new Error(`that is not playing: less than ${Math.round(game.least(played, made))} points`);
    if (!made || saw < SEEN_LEAST * made || taken < SEEN_LEAST * made) throw new Error(`too few ${game.move} were seen (the game took ${taken})`);
    if (left.length > FALSE_MOST * made) throw new Error(`${game.move} were seen that nobody made`);
    if (!buzzes) throw new Error('the phone was never told to buzz');
    if (late > LATE_MOST) throw new Error('the samples did not keep up with the clock');
    if (errors.length) throw new Error('page errors: ' + errors.join('; '));
  } catch (e) {
    failure = e;
  }

  streaming = false;
  await stream;
  const video = page.video();
  await context.close();
  await browser.close();
  if (phone.socket) phone.socket.destroy();
  server.close();
  if (!failure) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.copyFileSync(await video.path(), out);
  }
  fs.rmSync(videoDir, { recursive: true, force: true });
  if (failure) {
    console.error(`FAILED: ${id}: ${failure.message}${result ? `. ${result}` : ''}`);
    process.exit(1);
  }
  console.log(`PASSED: ${id} by motion alone: ${result}; video ${out}`);
})().catch((e) => { console.error(e); process.exit(1); });
