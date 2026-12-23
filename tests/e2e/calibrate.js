// Takes the game page through a calibration in Chrome with a made-up phone, and records it: the
// "phone" streams the motion of a hand going through the five positions, then reaches left and
// right to show the paddle now spans the table.
//   NODE_PATH=<dir containing playwright> node tests/e2e/calibrate.js <output.webm>
// Passes when the page would not take a phone held upright for the ready position, asked for each
// position in turn (and did not take going back to ready for one), handed back a calibration, held the match until the hand was back, and afterwards a held
// reach put the paddle near the table's edge and kept it there.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { start } = require('./serve-web.js');

require('../../app/src/main/assets/web/js/vec.js');
const { quat } = globalThis.PS;

const SIZE = { width: 1280, height: 720 };
const FLAT = quat.fromAxisAngle([1, 0, 0], -Math.PI / 2);
const UNFIX = quat.conj(FLAT);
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

// The phone's end of the page's WebSocket: just enough of the protocol for short text messages.
function phoneSocket(server) {
  const phone = { socket: null, got: [], send(obj) { if (this.socket) this.socket.write(frame(JSON.stringify(obj))); } };
  function frame(text) {
    const body = Buffer.from(text);
    const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 255]);
    return Buffer.concat([head, body]);
  }
  server.on('upgrade', (req, socket) => {
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    phone.socket = socket;
    let pending = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      for (;;) {
        if (pending.length < 2) return;
        let len = pending[1] & 127, at = 2;
        if (len === 126) { if (pending.length < 4) return; len = pending.readUInt16BE(2); at = 4; }
        if (pending.length < at + 4 + len) return;
        const mask = pending.subarray(at, at + 4), body = Buffer.from(pending.subarray(at + 4, at + 4 + len));
        for (let i = 0; i < len; i++) body[i] ^= mask[i % 4];
        if ((pending[0] & 15) === 1) { try { phone.got.push(JSON.parse(body.toString())); } catch (e) { /* not the page's */ } }
        pending = pending.subarray(at + 4 + len);
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => { if (phone.socket === socket) phone.socket = null; });
  });
  return phone;
}

// The hand holding the phone: sends a sample every 10 ms of phone time, in step with the clock.
function Hand(phone) {
  this.phone = phone; this.t = 0; this.pose = REACH.c; this.began = Date.now();
}
Hand.prototype._sample = async function (pose, accel) {
  const q = quat.mul(quat.fromAxisAngle([0, 1, 0], -pose.yaw), quat.mul(quat.fromAxisAngle([1, 0, 0], pose.pitch), FLAT));
  this.phone.send({ t: 'm', ts: this.t, q: quat.mul(UNFIX, q), a: quat.rotate(quat.conj(q), accel), g: null, y: 0 });
  this.t += 10;
  const ahead = this.t - (Date.now() - this.began);
  if (ahead > 0) await new Promise((r) => setTimeout(r, ahead));
};
Hand.prototype.hold = async function (ms) {
  for (let i = 0; i < ms / 10; i++) await this._sample(this.pose, [0, 0, 0]);
};
Hand.prototype.moveTo = async function (to, secs) {
  const from = this.pose, n = Math.round(secs * 100);
  const ease = (i) => { const u = Math.min(1, Math.max(0, i / n)); return u * u * u * (10 - 15 * u + 6 * u * u); };
  const mix = (a, b, i) => a + (b - a) * ease(i);
  const hand = (i) => from.hand.map((h, k) => mix(h, to.hand[k], i));
  for (let i = 0; i <= n; i++) {
    const accel = [0, 1, 2].map((k) => (hand(i + 1)[k] - 2 * hand(i)[k] + hand(i - 1)[k]) * 1e4);
    await this._sample({ yaw: mix(from.yaw, to.yaw, i), pitch: mix(from.pitch, to.pitch, i) }, accel);
  }
  this.pose = to;
};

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
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    for (let i = 0; i < 50 && !phone.socket; i++) await page.waitForTimeout(100);
    if (!phone.socket) throw new Error('the page did not connect to the phone');
    const title = () => page.evaluate(() => (document.getElementById('banner').hidden ? '' : document.getElementById('banner-title').textContent));
    const paddle = () => page.evaluate(() => window.pingSwing.game.player.pos.slice());

    const hand = new Hand(phone);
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
