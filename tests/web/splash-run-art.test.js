// Run with: node --test tests/web/splash-run-art.test.js
// The art of Splash Run, drawn on a canvas that draws nothing but takes offence at a NaN: every
// view of the gallery, thousands of views with anything in them, the camera, and that the art
// keeps nothing between two draws.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { stubContext, rng } = require('./stub-canvas.js');
const { base, gallery, random, HAZARDS, FX, TONES } = require('./splash-run-views.js');

const js = path.join(__dirname, '../../app/src/main/assets/web/js');
for (const f of ['vec.js', 'games.js', 'menu.js', 'games/splash-run-art.js']) require(path.join(js, f));
const art = globalThis.PS.SplashRun.art;

const total = (g) => Object.values(g.calls).reduce((a, b) => a + b, 0);
// What a draw did, call by call, as one string.
function record(view, now) {
  const g = stubContext(), log = [];
  const spy = new Proxy(g, {
    get(target, key) {
      const v = target[key];
      if (typeof v !== 'function') return v;
      return (...args) => { log.push(key + '(' + args.map((a) => (typeof a === 'number' ? a.toFixed(3) : String(a))).join(',') + ')'); return v(...args); };
    },
    set(target, key, value) { log.push(String(key) + '=' + String(value)); target[key] = value; return true; },
  });
  art.draw(spy, view, now);
  return log.join('\n');
}

test('the camera: the road runs up the middle of the screen, and nearer is bigger and lower', () => {
  for (const z of [-5, 0, 14, 60]) assert.equal(art.project(0, 0, z).x, 800, `the middle of the road at ${z} m`);
  let last = art.project(1, 0, 60);
  for (let z = 59; z >= -5; z--) {
    const p = art.project(1, 0, z);
    assert.ok(p.k > last.k && p.y > last.y && p.x > last.x, `at ${z} m`);
    last = p;
  }
  // Up is up, right is right, and a metre is k units both ways.
  const a = art.project(0, 0, 10), b = art.project(1, 1, 10);
  assert.ok(Math.abs(b.x - a.x - a.k) < 1e-9 && Math.abs(a.y - b.y - a.k) < 1e-9);
  // The far end of the road is below the HUD, and the road is drawn down to the foot of the screen.
  assert.ok(art.project(0, 0, 60).y > 250 && art.project(0, 0, 60).y < 420);
  // Nothing is ever given back that a canvas could not take, however far behind the eye.
  for (const z of [-9, -1000, NaN, Infinity]) {
    const p = art.project(0, 1, z);
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.k) && p.k > 0, String(z));
  }
});

test('she stands whole in the lower middle, with room over her head for a leap', () => {
  const feet = art.project(0, 0, 0), head = art.project(0, 1.7, 0), leap = art.project(0, 1.8 + 1.7, 0);
  assert.equal(feet.x, 800);
  assert.ok(feet.y > 600 && feet.y < 820, `her feet at ${feet.y}`);
  assert.ok(head.y > 450, `her head at ${head.y}`);
  assert.ok(leap.y > 100, `her head in a leap at ${leap.y}: under the HUD`);
});

test('a boss fight fits the screen: she at either end of the floor, the boss whole above it', () => {
  for (const x of [-4.2, 4.2]) {
    const p = art.project(x, 0, 0);
    assert.ok(p.x - 0.6 * p.k > 0 && p.x + 0.6 * p.k < 1600, `she at ${x} m`);
  }
  for (const x of [-3, 3]) {
    const foot = art.project(x, 1.5, 14), top = art.project(x, 1.5 + 4.5, 14);
    assert.ok(top.y > 100 && foot.y < 500, `a boss from ${top.y} to ${foot.y}`);
    assert.ok(foot.x - 2 * foot.k > 0 && foot.x + 2 * foot.k < 1600);
    assert.ok(top.k * 4.5 > 200, 'a boss is big enough to have a face');
  }
});

test('every view of the gallery draws', () => {
  const views = gallery(art.project);
  assert.ok(views.length > 80);
  const names = new Set(views.map((v) => v.name));
  assert.equal(names.size, views.length, 'two views of one name');
  for (const v of views) {
    const g = stubContext();
    if (v.view) {
      art.draw(g, v.view, v.now);
      assert.ok(total(g) > 150, `${v.name}: only ${total(g)} calls`);
    } else {
      for (const [w, h] of v.card) art.card(g, w, h, v.now);
      assert.ok(total(g) > 100, `${v.name}: only ${total(g)} calls`);
    }
  }
  // Between them they show everything there is.
  const all = views.filter((v) => v.view).map((v) => v.view);
  for (const kind of HAZARDS) {
    for (const state of (kind === 'gap' || kind === 'beam' ? ['safe'] : ['safe', 'warn', 'danger'])) {
      assert.ok(all.some((v) => v.hazards.some((h) => h.kind === kind && h.state === state)), `${kind} ${state}`);
    }
  }
  for (const kind of FX) assert.ok(all.some((v) => v.fx.some((e) => e.kind === kind)), kind);
  for (const tone of TONES) assert.ok(all.some((v) => v.prompt && v.prompt.tone === tone), tone);
  for (const phase of ['run', 'intro', 'boss', 'clear', 'down']) assert.ok(all.some((v) => v.phase === phase), phase);
  for (let k = 0; k < 3; k++) {
    for (const mood of ['idle', 'charge', 'enter', 'beaten']) assert.ok(all.some((v) => v.boss && v.boss.kind === k && v.boss.mood === mood), `boss ${k} ${mood}`);
    assert.ok(all.some((v) => v.stage % 3 === (k + 1) % 3 && v.phase === 'run'), `scenery ${k}`);
  }
});

test('something is drawn for everything in a view', () => {
  const calls = (over, now) => { const g = stubContext(); art.draw(g, base(over), now || 1.3); return total(g); };
  const plain = calls({});
  const more = {
    'a hazard': { hazards: [{ kind: 'fire', z: 12, len: 1.6, state: 'warn', u: 0.5, seed: 0.2 }] },
    'coins': { coins: [{ x: 0, y: 0.9, z: 9 }] },
    'a boss': { boss: { kind: 1, rank: 1, x: 0, y: 1.5, z: 14, hp: 1, hurt: 0, mood: 'idle', age: 1 } },
    'a shot': { shots: [{ x: 0, y: 2, z: 6 }] },
    'a bomb': { bombs: [{ x: 0, y: 3, z: 6, tx: 1, u: 0.5 }] },
    'a zone': { zones: [{ x0: -2, x1: 1, u: 0.5, on: false }] },
    'the blaze': { blaze: 0.5 },
    'an effect': { fx: [{ kind: 'ring', x: 800, y: 600, size: 80, u: 0.5, seed: 0.1 }] },
    'a word': { words: [{ text: '+10', x: 800, y: 500, size: 40, colour: '#fff', u: 0.2 }] },
    'a call': { prompt: { text: 'STOP!', tone: 'stop', u: 1 } },
    'the panel': { panel: { mode: 'run', pace: 2, running: true, jump: 0.1, shot: 99, lean: 0, jumps: 1, shots: 0 } },
    'hints': { hints: [{ text: 'Jog on the spot to run', tone: 'run' }] },
    'a flash': { flash: 1 },
  };
  for (const name of Object.keys(more)) assert.ok(calls(more[name]) > plain, name);
  // The blaze at nothing is nothing, and a hazard's states are three different pictures.
  assert.equal(calls({ blaze: 0 }), plain);
  const states = ['safe', 'warn', 'danger'].map((state) => calls({ hazards: [{ kind: 'spikes', z: 12, len: 2, state, u: 0.5, seed: 0.2 }] }));
  assert.equal(new Set(states).size, 3);
});

test('a few thousand views with anything in them draw without a NaN', () => {
  const rnd = rng(20261226);
  for (let i = 0; i < 4000; i++) {
    const view = random(rnd), now = [0, rnd() * 10, 86400 + rnd()][i % 3], g = stubContext();
    try {
      art.draw(g, view, now);
    } catch (e) {
      assert.fail(`view ${i}: ${e.message}\n${JSON.stringify(view)}`);
    }
    assert.ok(total(g) > 50, `view ${i} drew nothing`);
  }
});

test('views with nothing in them, and with nonsense, draw', () => {
  const odd = [undefined, null, {}, { phase: 'nowhere' }, { runner: 7, hazards: 'many', coins: {}, boss: 'big', fx: [1, 'a', null, []] },
    { stage: -3, gone: -1e9, speed: -5, top: 0, age: -1, len: -1 }, { stage: 1e9, gone: 1e12 },
    base({ hazards: [{ kind: 'fire', z: NaN, len: Infinity, state: 'danger', u: NaN, seed: -1 }] }),
    base({ phase: 'boss', boss: { kind: -1, rank: 0, x: NaN, y: Infinity, z: -Infinity, hp: NaN, hurt: 9, mood: 7, age: NaN } }),
    base({ phase: 'boss', zones: [{ x0: 5, x1: -5, u: 2, on: 1 }, { x0: NaN, x1: NaN }], bombs: [{}], shots: [{ z: 1e9 }] }),
    base({ prompt: { text: 123456, tone: null, u: -1 }, words: [{ text: 5, colour: 5, size: -3 }], hints: [null, { text: 'x'.repeat(300), tone: 'run' }] }),
    base({ fx: [{ kind: 'star', x: Infinity, y: 0, size: 1e9, u: 3, seed: NaN }], panel: { mode: 'run', pace: Infinity, jump: NaN } }),
  ];
  for (const view of odd) {
    for (const now of [0, 2.5, NaN, undefined]) art.draw(stubContext(), view, now);
  }
});

test('the art keeps nothing between two draws: the same view is the same picture', () => {
  const views = gallery(art.project).filter((v) => v.view);
  const picked = views.filter((_, i) => i % 7 === 0);
  const first = picked.map((v) => record(v.view, v.now));
  // In another order, with other views drawn in between, and the list untouched by the drawing.
  const before = JSON.stringify(picked.map((v) => v.view));
  for (const v of views.slice().reverse()) art.draw(stubContext(), v.view, v.now + 1);
  picked.slice().reverse().forEach((v, i) => {
    assert.equal(record(v.view, v.now), first[picked.length - 1 - i], v.name);
  });
  assert.equal(JSON.stringify(picked.map((v) => v.view)), before, 'a draw changed its view');
  // ... and another moment is another picture: things wobble.
  assert.notEqual(record(picked[0].view, picked[0].now + 0.31), first[0]);
});

test('the pen is left as it was found', () => {
  // Every save has its restore, whatever the view: the host draws on after the game.
  const rnd = rng(77);
  for (let i = 0; i < 300; i++) {
    const g = stubContext();
    art.draw(g, random(rnd), rnd() * 5);
    assert.equal(g.calls.save || 0, g.calls.restore || 0, `view ${i}`);
  }
  const g = stubContext();
  art.card(g, 340, 180, 1);
  assert.equal(g.calls.save, g.calls.restore);
});

test('the card draws at any size', () => {
  for (const [w, h] of [[340, 180], [680, 360], [1, 1], [0, 0], [2000, 100], [NaN, undefined]]) {
    for (const t of [0, 1.5, 1e6, NaN]) {
      const g = stubContext();
      art.card(g, w, h, t);
      assert.ok(total(g) > 100, `${w} x ${h}`);
    }
  }
});

test('plain ES5: nothing in the file that an old TV browser would choke on', () => {
  // Without its comments: they are English, and may say 'let'.
  const src = require('node:fs').readFileSync(path.join(js, 'games/splash-run-art.js'), 'utf8').replace(/\/\/.*$/gm, '');
  for (const [what, re] of [['let or const', /\b(let|const)\s/], ['an arrow function', /=>/], ['a template string', /`/], ['a class', /\bclass\s/],
    ['for-of', /\bfor\s*\([^)]*\sof\s/], ['spread', /\.\.\./], ['Math.random', /Math\.random/], ['a newer Math', /Math\.(sign|hypot|trunc)\b/],
    ['a newer Array or String', /\.(find|findIndex|includes|repeat|padStart|padEnd)\(|\.fill\([^)]/], ['Object.assign', /Object\.assign/],
    ['a shadow blur or a filter', /shadowBlur|\.filter\s*=/], ['reading pixels back', /getImageData/]]) {
    assert.ok(!re.test(src), what);
  }
});
