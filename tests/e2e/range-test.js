// Takes the game page through a range test in Chrome with a made-up phone, and records it: the
// "phone" is turned towards each spot the page asks for but one, which it leaves alone.
//   NODE_PATH=<dir containing playwright> node tests/e2e/range-test.js <output.webm>
// Passes when the page asked for eight spots in turn, the paddle got to every one the phone was
// turned for, the one left alone was given up on and named at the end, the match waited meanwhile
// and went on afterwards, and a second test could be stopped from the phone.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { start } = require('./serve-web.js');
const { phoneSocket, Hand } = require('./fake-phone.js');

const SIZE = { width: 1280, height: 720 };
const LEFT_ALONE = 3;           // the spot nobody goes to
// A calibration made on a real phone.
const CAL = { c: [0.0053, 0.108, -0.9941], f: [0.0114, 0.9988, -0.0479], u: [0.0134, 0.961, 0.2764],
  l: [-0.8611, 0.3393, 0.3788], r: [0.9366, 0.3502, 0.0113], g: [1.13, 1.6, 1.34] };
// The pose of a phone whose top edge points along `tip`.
const poseFor = (tip) => ({ yaw: Math.atan2(tip[0], -tip[2]), pitch: Math.asin(Math.max(-1, Math.min(1, tip[1]))), hand: [0, 0, 0] });

(async () => {
  const out = path.resolve(process.argv[2] || 'range-test.webm');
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
    const banner = () => page.evaluate(() => (document.getElementById('banner').hidden ? ['', '']
      : [document.getElementById('banner-title').textContent, document.getElementById('banner-sub').textContent]));
    const test = () => page.evaluate(() => {
      const t = window.pingSwing.rangeTest();
      return t && { index: t.index, tip: t.tip, target: t.target, results: t.results };
    });
    const paddle = () => page.evaluate(() => window.pingSwing.game.player.pos.slice());
    const paused = () => page.evaluate(() => window.pingSwing.game.paused);
    const ready = poseFor(CAL.c);

    phone.send({ t: 'cmd', c: 'cal', v: CAL });
    const hand = new Hand(phone, ready);
    await hand.hold(2000);
    if (await paused()) throw new Error('the match had not begun');

    phone.send({ t: 'cmd', c: 'range' });
    await hand.hold(300);
    const asked = [], reached = [];
    for (let n = 0; n < 8; n++) {
      const t = await test();
      if (!t || t.index !== n) throw new Error(`spot ${n}: the test is at ${t && t.index}`);
      asked.push((await banner())[0]);
      if (!(await paused())) throw new Error('the match went on during the test');
      if (n !== LEFT_ALONE) await hand.moveTo(poseFor(t.tip), 0.5);
      let now = t;
      for (let i = 0; i < 95 && now && now.index === n; i++) { await hand.hold(100); now = await test(); }
      const result = now && now.results[n];      // the last spot's went with the test
      if (n === LEFT_ALONE) continue;
      const at = await paddle(), off = Math.hypot(at[0] - t.target[0], at[1] - t.target[1], at[2] - t.target[2]);
      reached.push(off);
      if (!(off < 0.13)) throw new Error(`spot ${n} at ${t.target}: the paddle rests at ${at}`);
      if (now && !(result && result.reached)) throw new Error(`spot ${n} was not taken as reached: ${JSON.stringify(result)}`);
    }
    const wanted = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Range test ${n}/8`);
    if (JSON.stringify(asked) !== JSON.stringify(wanted)) throw new Error(`asked for ${JSON.stringify(asked)}`);
    const end = await banner();
    if (end[0] !== 'Range test: 7 of 8' || !/^Not reached: [a-z ]+ \u00b7 near enough to hit in \d\.\d s$/.test(end[1])) throw new Error(`banner says ${JSON.stringify(end)}`);
    if (await test()) throw new Error('the test did not end');
    const buzzes = phone.got.filter((m) => m.t === 'hit').length;
    if (buzzes !== 7) throw new Error(`the phone was told of ${buzzes} spots reached`);
    const told = phone.got.filter((m) => m.t === 'state').map((m) => m.test);
    if (!(told.includes(7) && told[told.length - 1] === -1)) throw new Error(`the phone was told the test was at ${told}`);

    // Back to ready: the match goes on.
    await hand.moveTo(ready, 0.5); await hand.hold(3500);
    if (await paused()) throw new Error('the match never went on again');

    // A second test, stopped from the phone.
    phone.send({ t: 'cmd', c: 'range' });
    await hand.hold(1500);
    if ((await banner())[0] !== 'Range test 1/8') throw new Error(`second test: banner says ${JSON.stringify(await banner())}`);
    phone.send({ t: 'cmd', c: 'range' });
    await hand.hold(500);
    if ((await banner())[0] !== 'Range test stopped' || (await test())) throw new Error(`stopped: banner says ${JSON.stringify(await banner())}`);
    await hand.hold(3500);
    if (await paused()) throw new Error('the match never went on after the test was stopped');

    console.log(`7 of 8 spots reached, the paddle resting ${reached.map((d) => (d * 100).toFixed(0)).join(', ')} cm from them; ${end[1]}`);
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
