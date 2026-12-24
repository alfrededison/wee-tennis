// End to end over the real link, on an emulator: the app serves the page to Chrome (through
// `adb forward`), taps on the phone screen and gyroscope readings injected through the emulator
// console drive the game, and the phone's own screen is checked for the mirrored score.
//
//   ANDROID_SERIAL=emulator-5556 NODE_PATH=<dir containing playwright> \
//     node tests/e2e/phone-link.js <tv-video.webm>
//
// Run it under ~/.claude/tools/android_record_test.py to also record the phone's screen.
// Needs an emulator: a real phone has no console to inject sensor readings through.
//
// The console applies a reading up to a second late and then holds it for most of a second, so
// the paddle cannot be brought to meet a moving ball from here. The serve needs no timing, so
// that is the stroke this scenario makes; returns are covered by keyboard-play.js and the unit
// tests. The console cannot move the phone through space either, only turn it, and the emulated
// accelerometer feels nothing of that turning, so the page is opened with ?tune=translation:0:
// the paddle then goes by the phone's orientation alone.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { recordInput } = require(path.join(os.homedir(), '.claude/tools/pw_record_input.js'));

const SERIAL = process.env.ANDROID_SERIAL;
const PORT = 18080;
const SIZE = { width: 1280, height: 720 };
const APP = 'dev.pingswing.app';
const TOUCH = path.join(os.homedir(), '.claude/tools/adb_touch.py');
const PS_REACH_X = 0.3;      // PS.TUNING.reachX: how far to the side a phone pointing sideways puts the paddle
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function adb(...args) {
  return execFileSync('adb', ['-s', SERIAL, ...args], { encoding: 'utf8' });
}
function gyro(x, y, z) {
  adb('emu', 'sensor', 'set', 'gyroscope', `${x}:${y}:${z}`);
}

// Finds a view by its text on the phone and returns the middle of it.
function phoneViews() {
  const xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
  const views = [];
  for (const m of xml.matchAll(/text="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)) {
    views.push({ text: m[1].replace(/&#10;/g, '\n'), x: (Number(m[2]) + Number(m[4])) / 2, y: (Number(m[3]) + Number(m[5])) / 2 });
  }
  return views;
}
function tapPhone(views, prefix) {
  const v = views.find((it) => it.text.startsWith(prefix));
  if (!v) throw new Error(`no "${prefix}" on the phone; it shows: ${views.map((it) => it.text).join(' | ')}`);
  // adb_touch.py prints the line that the screen recorder turns into a tap marker.
  execFileSync('python3', [TOUCH, 'tap', String(Math.round(v.x)), String(Math.round(v.y))], { stdio: ['ignore', 'inherit', 'inherit'] });
}

(async () => {
  if (!SERIAL) throw new Error('set ANDROID_SERIAL to the emulator to use');
  const out = path.resolve(process.argv[2] || 'phone-link.webm');
  const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pingswing-video-'));

  gyro(0, 0, 0);
  adb('shell', 'am', 'force-stop', APP);
  adb('shell', 'am', 'start', '-n', `${APP}/.MainActivity`);
  adb('forward', `tcp:${PORT}`, 'tcp:8080');

  const browser = await chromium.launch({ channel: 'chrome', args: [`--window-size=${SIZE.width},${SIZE.height}`] });
  const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: videoDir, size: SIZE } });
  await recordInput(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  const game = (fn) => page.evaluate(fn);
  const until = (fn, what, timeout = 10_000) =>
    page.waitForFunction(fn, null, { timeout }).catch(() => { throw new Error('timed out waiting for: ' + what); });
  // Which way the top of the phone points in the game: 0 = at the screen, positive = to the right.
  const pointing = () => game(() => {
    const b = PS.quat.rotate(window.pingSwing.controller.q, [0, 1, 0]);
    return Math.atan2(b[0], -b[2]);
  });
  const still = () => until(() => window.pingSwing.controller.speed < 0.1, 'the phone to come to rest', 5000);
  const playerHits = () => game(() => window.__hits || 0);
  const paddle = () => game(() => window.pingSwing.game.player.pos.slice());

  let failure = null;
  let summary = '';
  try {
    // 1. The page loads from the phone and the motion stream reaches it.
    for (let i = 0; ; i++) {
      try { await page.goto(`http://127.0.0.1:${PORT}/?tune=translation:0#tennis`, { timeout: 3000 }); break; } catch (e) { if (i > 10) throw e; await sleep(500); }
    }
    await page.evaluate(() => {
      // Count the player's hits as the game reports them.
      const events = window.pingSwing.game.events;
      const push = events.push.bind(events);
      events.push = (e) => { if (e.type === 'paddle' && e.who === 'player') window.__hits = (window.__hits || 0) + 1; return push(e); };
    });
    await until(() => document.getElementById('link').textContent === 'Phone connected', 'the page to see the phone');
    await until(() => document.getElementById('banner-title').textContent === 'Point your phone at this screen', 'the aiming prompt');
    await sleep(800);

    // 2. Recenter on the phone starts the match. An emulator that stands upright has no heading,
    //    so lay it on its side first if the phone refuses.
    let views = phoneViews();
    if (!views.some((v) => v.text === 'TV connected')) throw new Error('the phone does not show "TV connected"');
    for (let attempt = 0; ; attempt++) {
      tapPhone(views, 'RECENTER');
      try { await until(() => window.pingSwing.controller.aimed, 'Recenter to take effect', 2500); break; } catch (e) {
        if (attempt >= 3) throw e;
        adb('emu', 'rotate');
        await sleep(2500);
      }
    }
    await until(() => window.pingSwing.game.phase === 'serve', 'the match to start');
    await until(() => document.getElementById('banner-title').textContent === 'Your serve', '"Your serve"');

    // 3. Level and Pause buttons on the phone reach the page.
    views = phoneViews();
    tapPhone(views, 'Level');
    await until(() => document.getElementById('level').textContent === 'HARD', 'level HARD');
    tapPhone(views, 'Level');
    await until(() => document.getElementById('level').textContent === 'EASY', 'level EASY');
    tapPhone(views, 'Pause');
    await until(() => document.getElementById('banner-title').textContent === 'Paused', '"Paused"');
    await sleep(600);
    tapPhone(phoneViews(), 'Resume');
    await until(() => !window.pingSwing.game.paused, 'the game to resume');
    await sleep(600);

    // 4. The paddle on the TV goes where the phone goes. Turn the phone slowly to the right:
    //    the paddle moves out to the right with it, passing the waiting ball too gently to toss it.
    //    Then whip it round to the left: that tosses it. (Hitting it as it comes down takes timing
    //    that cannot be had from here, so the serve itself is given.)
    await still();
    // The emulator's idea of where it points can settle a while after it was turned on its side.
    // Aim again if it has wandered, as a player would.
    for (let i = 0; i < 3 && Math.abs(await pointing()) > 0.25; i++) {
      tapPhone(phoneViews(), 'RECENTER');
      await sleep(1500);
    }
    if (Math.abs(await pointing()) > 0.25) throw new Error(`after Recenter the phone points ${(await pointing()).toFixed(2)} rad off`);
    const atRest = await paddle();
    const sideways = PS_REACH_X * Math.sin(await pointing());
    if (Math.abs(atRest[0] - sideways) > 0.05) throw new Error(`the paddle is at ${atRest}, not ${sideways.toFixed(2)} m to the side where the phone points`);
    gyro(1.5, 0, 0);
    try {
      for (let i = 0; i < 300 && (await pointing()) < 0.9; i++) await sleep(15);
    } finally {
      gyro(0, 0, 0);
    }
    await still();
    const drawnBack = await pointing();
    if (!(drawnBack > 0.8 && drawnBack < 2.9)) throw new Error(`the backswing ended at ${drawnBack.toFixed(2)} rad`);
    if (await playerHits()) throw new Error('easing the paddle past the ball hit it');
    const drawn = await paddle();
    if (!(drawn[0] > atRest[0] + 0.15 && drawn[2] > atRest[2] + 0.04)) {
      throw new Error(`the phone turned ${drawnBack.toFixed(2)} rad to the right but the paddle went from ${atRest} to ${drawn}`);
    }
    if (await game(() => window.pingSwing.game.phase) !== 'serve') throw new Error('the ball is no longer waiting to be served');
    gyro(-6, 0, 0);
    try {
      await until(() => !!window.pingSwing.game.toss || (window.__hits || 0) >= 1, 'the swing to toss the ball', 6000);
      await game(() => { const g = window.pingSwing.game; if (g.toss) g._playerServe(0.5); });
      await until(() => (window.__hits || 0) >= 1, 'the serve', 6000);
    } finally {
      gyro(0, 0, 0);
    }
    const power = await game(() => document.getElementById('power-fill').style.height);
    await still();

    // 5. The point plays out with the paddle left wherever the swing ended, and the phone shows
    //    the same score as the TV.
    await until(() => window.pingSwing.game.phase === 'point', 'the point to finish', 30_000);
    const score = await game(() => window.pingSwing.game.score);
    await sleep(1200);
    if (score.player + score.ai !== 1) throw new Error(`expected one point, got ${JSON.stringify(score)}`);
    const scoreText = `YOU ${score.player} : ${score.ai} BOT`;
    const shown = phoneViews();
    if (!shown.some((v) => v.text === scoreText)) {
      throw new Error(`the phone does not show "${scoreText}"; it shows: ${shown.map((v) => v.text).filter(Boolean).join(' | ')}`);
    }

    // 6. Leaving the app pauses the match, and coming back does not restart it until the phone
    //    has been aimed again.
    await until(() => window.pingSwing.game.phase === 'serve', 'the next serve', 10_000);
    adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
    await until(() => document.getElementById('banner-title').textContent === 'Phone disconnected', '"Phone disconnected"');
    if (!(await game(() => window.pingSwing.game.paused))) throw new Error('the match kept running without the phone');
    adb('shell', 'am', 'start', '-n', `${APP}/.MainActivity`);
    await until(() => document.getElementById('banner-title').textContent === 'Point your phone at this screen', 'the aiming prompt after coming back', 15_000);
    await sleep(1500);
    if (!(await game(() => window.pingSwing.game.paused))) throw new Error('the match resumed before Recenter');
    tapPhone(phoneViews(), 'RECENTER');
    await until(() => !window.pingSwing.game.paused && window.pingSwing.game.phase === 'serve', 'the match to carry on after Recenter');
    await sleep(800);
    const after = await game(() => window.pingSwing.game.score);
    if (after.player !== score.player || after.ai !== score.ai) throw new Error('the score changed while the phone was away');

    if (errors.length) throw new Error('page errors: ' + errors.join('; '));
    summary = `paddle followed the phone ${(drawn[0] - atRest[0]).toFixed(2)} m to the right, the swing through the ball served at ${power} power, score ${score.player}-${score.ai} on both screens, match waited for Recenter after the app was reopened`;
  } catch (e) {
    failure = e;
  }

  gyro(0, 0, 0);
  const video = page.video();
  await context.close();
  await browser.close();
  const recorded = await video.path();
  if (failure) {
    fs.rmSync(recorded, { force: true });
    console.error('FAILED:', failure.message);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(recorded, out);
  fs.rmSync(videoDir, { recursive: true, force: true });
  console.log(`PASSED: ${summary}, TV video ${out}`);
})().catch((e) => { console.error('FAILED:', e); process.exit(1); });
