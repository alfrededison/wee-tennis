// A made-up phone for the scenarios that run the game page in Chrome: its end of the page's
// WebSocket, and a hand that streams the motion of holding and moving it.
const crypto = require('node:crypto');

require('../../web/js/vec.js');
const { quat } = globalThis.PS;

const FLAT = quat.fromAxisAngle([1, 0, 0], -Math.PI / 2);
const UNFIX = quat.conj(FLAT);

// The phone's end of the page's WebSocket: just enough of the protocol for short text messages.
function phoneSocket(server) {
  const phone = {
    socket: null,
    got: [],                      // what the page said to it
    gotSecond: [],                // ... and to a second phone (see shell.js)
    sendText(text) { if (this.socket) this.socket.write(frame(text)); },
    send(obj) { this.sendText(JSON.stringify(obj)); },
  };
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
        if ((pending[0] & 15) === 1) {
          const text = body.toString(), second = text[0] === '2';
          try { (second ? phone.gotSecond : phone.got).push(JSON.parse(second ? text.slice(1) : text)); } catch (e) { /* not the page's */ }
        }
        pending = pending.subarray(at + 4 + len);
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => { if (phone.socket === socket) phone.socket = null; });
  });
  return phone;
}

// The hand holding the phone: sends a sample every 10 ms of phone time, in step with the clock.
// A pose is how the phone is turned (yaw, pitch: radians right of, and up from, pointing at the
// screen) and where the hand is (hand: metres from where it started).
function Hand(phone, pose) {
  this.phone = phone; this.t = 0; this.pose = pose; this.began = Date.now();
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

module.exports = { phoneSocket, Hand };
