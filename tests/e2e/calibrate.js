// Takes the game page through a calibration in Chrome with a made-up phone, and records it: the
// "phone" streams the motion of a hand going through the five positions, then reaches left and
// right to show the paddle now spans the table.
//   NODE_PATH=<dir containing playwright> node tests/e2e/calibrate.js <output.webm>
// Passes when the page would not take a phone held upright for the ready position, asked for each
// position in turn (and did not take going back to ready for one), handed back a calibration, held the match until the hand was back, and afterwards a held
// reach put the paddle near the table's edge and kept it there.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { start } = require('./serve-web.js');
const { phoneSocket, Hand } = require('./fake-phone.js');

const SIZE = { width: 1280, height: 720 };
// How the phone is turned (radians right of, and up from, pointing at the screen) and where the
// hand is (metres from ready) in each position.
const REACH = {
  c: { yaw: 0, pitch: 0.2, hand: [0, 0, 0] },
  f: { yaw: 0, pitch: -0.15, hand: [0, 0.02, -0.30] },
  u: { yaw: 0, pitch: 0.9, hand: [0, 0.30, -0.05] },
  l: { yaw: -0.7, pitch: 0.25, hand: [-0.33, 0, 0.02] },
  r: { yaw: 0.6, pitch: 0.15, hand: [0.37, 0, 0.05] },
};
const UPRIGHT = { yaw: 0, pitch: 1.17, hand: [0, 0, 0] };

(async () => {
  const out = path.resolve(process.argv[2] || 'calibrate.webm');
  const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pingswing-video-'));
  const server = await start(0);
  const phone = phoneSocket(server);
  const browser = await chromium.launch({ channel: 'chrome', args: [`--window-size=${SIZE.width},${SIZE.height}`] });
  const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: videoDir, size: SIZE } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  let failure = null;
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/#tennis`);
    for (let i = 0; i < 50 && !phone.socket; i++) await page.waitForTimeout(100);
    if (!phone.socket) throw new Error('the page did not connect to the phone');
    const title = () => page.evaluate(() => (document.getElementById('banner').hidden ? '' : document.getElementById('banner-title').textContent));
    const paddle = () => page.evaluate(() => window.pingSwing.game.player.pos.slice());

    const hand = new Hand(phone, REACH.c);
    await hand.hold(1500);
    const before = {};
    await hand.moveTo(REACH.l, 0.5); await hand.hold(3000);
    before.l = await paddle();
    await hand.moveTo(REACH.c, 0.5); await hand.hold(500);

    // The player holds the phone upright, as to play, when the calibration begins: the ready
    // position is not taken like that, and the page says what it wants instead.
    await hand.moveTo(UPRIGHT, 0.4);
    phone.send({ t: 'cmd', c: 'calibrate' });
    const asked = [];
    await hand.hold(900);
    asked.push(await title());
    await hand.hold(4600);          // three seconds to get ready, and more than the hold
    const told = await page.evaluate(() => document.getElementById('banner-sub').textContent);
    if ((await title()) !== asked[0] || !/lay the phone flat/.test(told)) throw new Error(`held upright: "${await title()}", "${told}"`);
    await hand.moveTo(REACH.c, 0.5);
    await hand.hold(1600);
    for (const key of ['f', 'u', 'l', 'r']) {
      asked.push(await title());
      await hand.moveTo(REACH[key], 0.6);
      await hand.hold(1300);
      if (key !== 'u') continue;
      // Back to ready for a rest before going left: that is not a position.
      await hand.moveTo(REACH.c, 0.6);
      await hand.hold(1500);
    }
    const wanted = ['Ready', 'Forward', 'Up', 'Left', 'Right'].map((name, i) => `Calibrate ${i + 1}/5 \u00b7 ${name}`);
    if (JSON.stringify(asked) !== JSON.stringify(wanted)) throw new Error(`asked for ${JSON.stringify(asked)}`);
    const made = phone.got.find((m) => m.t === 'cal');
    if (!made) throw new Error('no calibration came back');
    if ((await title()) !== 'Calibrated') throw new Error(`banner says "${await title()}"`);
    const paused = () => page.evaluate(() => window.pingSwing.game.paused);
    if (!(await paused())) throw new Error('the match went on with the arm still stretched out');
    phone.send({ t: 'cmd', c: 'cal', v: made.v });       // as the app does, to every display

    await hand.moveTo(REACH.c, 0.6); await hand.hold(1500);
    const after = {};
    for (const key of ['l', 'r', 'u']) {
      await hand.moveTo(REACH[key], 0.5); await hand.hold(3000);
      after[key] = await paddle();
      await hand.moveTo(REACH.c, 0.5); await hand.hold(800);
      if (await paused()) throw new Error('the match never went on again');
    }
    const rest = await paddle();
    console.log(`left reach held 3 s: paddle x ${before.l[0].toFixed(2)} before calibrating, ${after.l[0].toFixed(2)} after`);
    console.log(`right ${after.r[0].toFixed(2)}, up ${(after.u[1] - rest[1]).toFixed(2)} above rest; calibration ${JSON.stringify(made.v)}`);
    if (!(before.l[0] > -0.35)) throw new Error(`uncalibrated, a left reach was expected to rest short: ${before.l}`);
    if (!(Math.abs(after.l[0] + 0.70) < 0.08 && Math.abs(after.r[0] - 0.70) < 0.08 && after.u[1] - rest[1] > 0.35)) {
      throw new Error(`calibrated reaches ended at ${JSON.stringify(after)}`);
    }
    if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`);
  } catch (e) {
    failure = e;
  }

  const video = page.video();
  await context.close();
  await browser.close();
  server.close();
  if (phone.socket) phone.socket.destroy();
  if (failure) {
    fs.rmSync(videoDir, { recursive: true, force: true });
    console.error(`FAILED: ${failure.message}`);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(await video.path(), out);
  fs.rmSync(videoDir, { recursive: true, force: true });
  console.log(`passed; video at ${out}`);
})();
