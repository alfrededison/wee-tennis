// Records what the phone's sensors send while it is moved about, for tuning a game against real
// motion:  node tests/tools/record-motion.js <seconds> <out.json> [host:port]
// The app must be open on the phone. With the phone on adb, `adb forward tcp:8080 tcp:8080` first
// and leave the address out; otherwise give the one the app shows. Tap Recenter before recording:
// only then do the samples say which way the screen is.
const fs = require('node:fs');

const seconds = Number(process.argv[2]) || 30;
const out = process.argv[3] || 'motion.json';
const ws = new WebSocket(`ws://${process.argv[4] || '127.0.0.1:8080'}/ws`);
const samples = [];
let first = null;

ws.onerror = () => { console.error('Could not reach the app. Is it open, and the address right?'); process.exit(1); };
ws.onmessage = (e) => {
  let m;
  try { m = JSON.parse(e.data); } catch (err) { return; }
  if (!m || m.t !== 'm') return;
  if (first === null) {
    first = m.ts;
    console.log(`Recording ${seconds} s${typeof m.y === 'number' ? '' : ' (not aimed: tap Recenter and start again)'}`);
  }
  if (m.ts - first > seconds * 1000) {
    fs.writeFileSync(out, '[\n' + samples.map((s) => JSON.stringify(s)).join(',\n') + '\n]\n');
    console.log(`${samples.length} samples in ${out}`);
    process.exit(0);
  }
  samples.push(m);
};
