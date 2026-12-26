// Measures how well the phone's motion samples arrive, for finding out what a phone does to them
// (with its screen off, say):  node tests/tools/measure-motion.js <seconds> [host:port]
// Every 10 s, and at the end: samples a second, the longest hole between two samples by the phone's
// own clock (a hole of over 100 ms is motion lost), how many holes there were, how many samples had
// the acceleration of the one before (a sensor that has stopped), and the latest one came after the
// quickest (what the network adds).
const seconds = Number(process.argv[2]) || 60;
const ws = new WebSocket(`ws://${process.argv[3] || '127.0.0.1:8080'}/ws`);
let last = null, seen = null, best = Infinity;
const fresh = () => ({ n: 0, hole: 0, holes: 0, same: 0, late: 0 });
let now = fresh();
const began = Date.now();
const report = () => {
  console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(4)} s: ${(now.n / 10).toFixed(0)} a second, longest hole ${now.hole} ms, ${now.holes} over 100 ms, ${now.same} with a stale acceleration, up to ${Math.round(now.late)} ms late`);
  now = fresh();
};
ws.onerror = () => { console.error('Could not reach the app. Is it open, and the address right?'); process.exit(1); };
ws.onclose = () => { console.error('The phone closed the link.'); process.exit(1); };
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.t !== 'm') return;
  now.n++;
  if (last !== null) {
    now.hole = Math.max(now.hole, m.ts - last);
    if (m.ts - last > 100) now.holes++;
  }
  last = m.ts;
  const a = JSON.stringify(m.a);
  if (a === seen) now.same++;
  seen = a;
  const lag = Date.now() - m.ts;
  best = Math.min(best, lag);
  now.late = Math.max(now.late, lag - best);
};
setInterval(report, 10000);
setTimeout(() => process.exit(0), seconds * 1000 + 200);
