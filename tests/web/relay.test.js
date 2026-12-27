// Run with: node --test tests/web/
// How a phone's motion gets out of its browser when the link stalls.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

require(path.join(__dirname, '../../online/public/js/relay.js'));
const PS = globalThis.PS;
const names = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => 'm' + (from + i));

test('motion goes straight out, and after a stall the last second of it comes behind, in order', () => {
  const sent = [], link = { free: Infinity, idle() { return this.free > 0; }, send(text) { this.free--; sent.push(text); } };
  const queue = new PS.MotionQueue();
  for (const m of names(1, 5)) queue.send(m, link);
  assert.deepEqual(sent.splice(0), names(1, 5));
  link.free = 0;
  for (const m of names(6, 105)) queue.send(m, link);
  assert.deepEqual(sent, []);
  link.free = 10;                                   // it takes only some at first
  queue.send('m106', link);
  assert.deepEqual(sent.splice(0), names(47, 56));
  link.free = Infinity;
  queue.send('m107', link);
  assert.deepEqual(sent.splice(0), names(57, 107));
  link.free = 0;
  queue.send('m108', link);
  queue.clear();
  link.free = 1;
  queue.send('m109', link);
  assert.deepEqual(sent, ['m109'], 'what was for a screen that has gone is not for the next one');
});

test('a socket is idle while it is open and has little left to send', () => {
  const kept = [globalThis.WebSocket, globalThis.location];
  let ws;
  globalThis.WebSocket = function () { ws = this; this.readyState = 0; this.bufferedAmount = 0; this.close = () => {}; };
  Object.defineProperty(globalThis, 'location', { value: { protocol: 'https:', host: 'site.example' }, configurable: true, writable: true });
  const socket = PS.openSocket({ address: () => '123456', onUp() {}, onDown() {}, onRefused() {}, onText() {}, onRoom() {} });
  try {
    assert.equal(socket.idle(), false);
    ws.readyState = 1;
    assert.equal(socket.idle(), true);
    ws.bufferedAmount = 5000;
    assert.equal(socket.idle(), false);
    ws.onclose({ code: 1006 });
    assert.equal(socket.idle(), false);
  } finally {
    socket.stop();
    [globalThis.WebSocket, globalThis.location] = kept;
  }
});
