// Views for the art of Splash Run to draw: made up, not played. gallery() is a list that between
// its views shows everything the art can draw (tests/tools/splash-run-gallery.js makes a picture
// of each, splash-run-art.test.js draws each on the stub canvas); random() is any view at all,
// with its numbers at their edges as often as in between.

const HAZARDS = ['fire', 'spikes', 'rocks', 'gap', 'beam'];
const STATES = ['safe', 'warn', 'danger'];
const FX = ['splash', 'burst', 'spark', 'dust', 'ring', 'star'];
const TONES = ['stop', 'wait', 'go', 'jump', 'run', 'info'];
const PHASES = ['run', 'intro', 'boss', 'clear', 'down'];

function runner(over) {
  return Object.assign({ x: 0, y: 0, stride: 0.3, moving: true, slant: 0, air: false, hurt: 0, shot: 99, mood: 'run' }, over);
}

// A whole view: she runs down an empty road at full speed, unless `over` says otherwise.
function base(over) {
  const o = over || {};
  return Object.assign({
    phase: 'run', age: 4, len: 0, stage: 1, gone: 137.3, speed: 9, top: 9,
    blaze: 0, hazards: [], coins: [], boss: null, shots: [], bombs: [], zones: [], fx: [], words: [],
    prompt: null, panel: null, hints: null, hearts: 3, flash: 0, quake: 0,
  }, o, { runner: runner(o.runner) });
}

function hazard(kind, z, state, u, more) {
  const len = { fire: 1.6, spikes: 2, rocks: 4, gap: 2.6, beam: 0.4 }[kind] || 2;
  return Object.assign({ kind, z, len, state: state || 'safe', u: u === undefined ? 0.5 : u, done: false, hit: false, seed: 0.37 }, more);
}

function boss(kind, mood, more) {
  return Object.assign({ kind, rank: 1, x: 0.6, y: 1.5, z: 14, hp: 0.7, hurt: 0, mood: mood || 'idle', age: 0.6 }, more);
}

const standing = { moving: false, stride: 0.5 };
const runPanel = { mode: 'run', pace: 2.1, running: true, jump: 3, shot: 99, lean: 0, jumps: 4, shots: 0 };
const bossPanel = { mode: 'boss', pace: 0.2, running: false, jump: 99, shot: 0.1, lean: -0.6, jumps: 4, shots: 17 };

// project: SR.art.project, for the things a view gives in field units.
function gallery(project) {
  const list = [];
  const add = (name, over, now) => list.push({ name, view: base(over), now: now === undefined ? 3.7 : now });
  const at = (x, y, z) => { const p = project(x, y, z); return { x: p.x, y: p.y }; };
  const coins = (z0, n, x) => Array.from({ length: n }, (_, i) => ({ x: x || 0, y: 0.9, z: z0 + i * 2.2 }));

  // Each scenery, at full speed, with a little of everything far down the road.
  for (let s = 0; s < 3; s++) {
    add(`run-scenery-${s}`, {
      stage: s + 1, gone: 211.5 + s * 37, panel: runPanel, coins: coins(5, 6, 0.8).concat(coins(24, 5, -1)),
      hazards: [hazard('spikes', 20, 'safe', 0.4), hazard('fire', 34, 'warn', 0.6), hazard('beam', 46), hazard('rocks', 52)],
      words: [{ text: '+10', x: at(0.8, 1.8, 3).x, y: at(0.8, 1.8, 3).y, size: 44, colour: '#8ff', u: 0.3 }],
      fx: [{ kind: 'spark', x: at(0.8, 0.9, 2.6).x, y: at(0.8, 0.9, 2.6).y, size: 50, u: 0.4, seed: 0.2 }],
    });
  }

  // Every hazard to stop for, in every state, at three distances.
  let n = 0;
  for (const kind of ['fire', 'spikes', 'rocks']) {
    for (const state of STATES.concat(kind === 'rocks' ? ['done'] : [])) {
      for (const z of [8, 15, 30]) {
        const done = state === 'done', waits = z === 8 && !done && state !== 'safe';
        add(`hazard-${kind}-${state}-${z}m`, {
          stage: 1 + (n++ % 3), gone: 300 + n * 13.7,
          hazards: [hazard(kind, z, done ? 'safe' : state, state === 'warn' ? 0.7 : 0.45, { done, seed: (n * 0.173) % 1 })],
          runner: waits ? standing : {}, speed: waits ? 0 : 9,
          prompt: waits ? (state === 'danger' ? { text: 'WAIT...', tone: 'wait', u: 0.4 } : { text: 'STOP!', tone: 'stop', u: 0.9 }) : null,
          panel: waits ? Object.assign({}, runPanel, { pace: 0.3, running: false }) : runPanel,
        });
      }
    }
  }
  // ... and the moments in between: a hazard coming on, going off, and one that has caught her.
  add('hazard-fire-danger-start', { hazards: [hazard('fire', 9, 'danger', 0.04)], runner: standing, speed: 0 });
  add('hazard-fire-danger-end', { stage: 2, hazards: [hazard('fire', 9, 'danger', 0.97)], runner: standing, speed: 0, prompt: { text: 'GO!', tone: 'go', u: 1 } });
  add('hazard-spikes-danger-start', { stage: 3, hazards: [hazard('spikes', 9, 'danger', 0.03)], runner: standing, speed: 0 });
  add('hazard-rocks-danger-start', { stage: 2, hazards: [hazard('rocks', 9, 'danger', 0.12)], runner: standing, speed: 0, quake: 0.5 });
  add('hazard-rocks-danger-landed', { stage: 3, hazards: [hazard('rocks', 9, 'danger', 0.8)], runner: standing, speed: 0 });
  add('hazard-fire-hit', {
    hazards: [hazard('fire', -0.6, 'danger', 0.5, { hit: true })], runner: { hurt: 1 }, flash: 1, quake: 0.8, hearts: 2,
    fx: [{ kind: 'star', x: 800, y: 620, size: 150, u: 0.2, seed: 0.5 }],
  });
  add('hazard-spikes-passing', { stage: 2, hazards: [hazard('spikes', -1.5, 'safe', 0.2), hazard('fire', -4, 'safe', 0.5), hazard('rocks', 3, 'safe', 0.5)] });
  add('hazard-all-in-a-row', {
    stage: 3, hazards: [hazard('gap', 6), hazard('spikes', 13, 'warn', 0.5), hazard('fire', 20, 'danger', 0.5), hazard('beam', 27),
      hazard('rocks', 33, 'warn', 0.6), hazard('fire', 44, 'safe', 0.5), hazard('spikes', 52, 'danger', 0.5)],
  });

  // What is jumped: a gap in each scenery and a beam, with her in the air over it.
  for (let s = 0; s < 3; s++) {
    add(`gap-leap-scenery-${s}`, {
      stage: s + 1, hazards: [hazard('gap', -0.8), hazard('gap', 14), hazard('gap', 30)], runner: { y: 1.5, air: true },
      prompt: { text: 'JUMP!', tone: 'jump', u: 0.8 }, panel: Object.assign({}, runPanel, { jump: 0.1 }),
    });
    add(`beam-leap-scenery-${s}`, { stage: s + 1, hazards: [hazard('beam', 0.3), hazard('beam', 8), hazard('beam', 15), hazard('beam', 30)], runner: { y: 1.1, air: true } });
  }
  add('gap-ahead', { hazards: [hazard('gap', 5)], prompt: { text: 'JUMP!', tone: 'jump', u: 0.3 } });

  // The wall of fire behind her.
  add('blaze-0', { blaze: 0 });
  add('blaze-20', { blaze: 0.2, stage: 3 });
  add('blaze-50', { blaze: 0.5, prompt: { text: 'RUN!', tone: 'run', u: 0.6 } });
  add('blaze-95', { blaze: 0.95, stage: 2, runner: standing, speed: 0, prompt: { text: 'RUN!', tone: 'run', u: 1 } });

  // The count in: how to play, and the panel.
  add('count-in', {
    age: 0.4, speed: 0, runner: standing, panel: Object.assign({}, runPanel, { pace: 1.3, jump: 0.2 }),
    hints: [{ text: 'Jog on the spot to run', tone: 'run' }, { text: 'Stand still to stop', tone: 'stop' }, { text: 'Jump for real to jump', tone: 'jump' }],
  });
  add('count-in-boss-hints', {
    age: 0.4, speed: 0, runner: standing, panel: bossPanel,
    hints: [{ text: 'Shake to squirt', tone: 'go' }, { text: 'Lean to dodge', tone: 'wait' }, { text: 'Hold the phone in both hands', tone: 'info' }],
  });

  // Her poses, one by one.
  for (let i = 0; i < 8; i++) add(`pose-run-${i}`, { runner: { stride: i / 8 } });
  add('pose-wait', { runner: standing, speed: 0 });
  add('pose-leap', { runner: { y: 1.8, air: true } });
  add('pose-hurt', { runner: { hurt: 0.9 }, flash: 0.5 });
  add('pose-hurt-blink', { runner: { hurt: 0.5 } });
  add('pose-aim', { phase: 'boss', speed: 0, runner: standing });
  add('pose-aim-left', { phase: 'boss', speed: 0, runner: { moving: false, x: -4.2, slant: -1 } });
  add('pose-aim-right', { phase: 'boss', speed: 0, runner: { moving: false, x: 4.2, slant: 1 } });
  add('pose-aim-shot', { phase: 'boss', speed: 0, runner: { moving: false, x: 1, shot: 0.04 } });
  add('pose-cheer', { phase: 'clear', age: 2.2, len: 0, speed: 0, runner: { moving: false, mood: 'cheer' } });
  add('pose-down', { phase: 'down', age: 9, len: 0, speed: 0, runner: { moving: false, mood: 'down' }, hearts: 0 });

  // The three bosses: idle, winding up and hit, with everything that flies in a fight.
  for (let k = 0; k < 3; k++) {
    const stage = k + 1, fight = { phase: 'boss', stage, speed: 0, age: 6 };
    add(`boss-${k}-idle`, Object.assign({}, fight, {
      boss: boss(k, 'idle', { hp: 1 }), runner: { moving: false, x: -1.5, slant: -0.4 }, panel: bossPanel,
      shots: [{ x: -1.2, y: 1.6, z: 3 }, { x: -0.6, y: 2.2, z: 8 }],
    }));
    add(`boss-${k}-charge`, Object.assign({}, fight, {
      boss: boss(k, 'charge', { x: -1.2, hp: 0.6, age: 0.5 }), runner: { moving: false, x: 2.4, slant: 0.7, shot: 0.05 },
      bombs: [{ x: 1, y: 4.4, z: 8, tx: 2.6, u: 0.5 }, { x: -3.1, y: 1.2, z: 1.2, tx: -3.2, u: 0.92 }],
      zones: [{ x0: -6.4, x1: -2.2, u: 0.6, on: false }], panel: Object.assign({}, bossPanel, { lean: 0.7 }),
      prompt: k === 0 ? { text: 'DODGE!', tone: 'stop', u: 0.7 } : null,
    }));
    add(`boss-${k}-hurt`, Object.assign({}, fight, {
      boss: boss(k, 'idle', { x: 1.8, hp: 0.3, hurt: 0.9 }), runner: { moving: false, x: 1.5, shot: 0.12 },
      zones: [{ x0: -6.4, x1: -2.2, u: 0.4, on: true }], shots: [{ x: 1.6, y: 2.4, z: 10 }],
      fx: [{ kind: 'splash', x: at(1.8, 3.5, 14).x, y: at(1.8, 3.5, 14).y, size: 120, u: 0.3, seed: 0.7 }],
      words: [{ text: 'HIT!', x: at(1.8, 6.4, 14).x + 120, y: at(1.8, 6.2, 14).y, size: 56, colour: '#fff27a', u: 0.25 }],
    }));
    add(`boss-${k}-rank-3`, Object.assign({}, fight, {
      stage: stage + 6, boss: boss(k, 'charge', { rank: 3, x: 0, hp: 0.85, age: 0.9 }), runner: { moving: false, x: -3 },
      zones: [{ x0: 1, x1: 6.4, u: 0.95, on: false }, { x0: -1.4, x1: 1, u: 0.1, on: false }],
      bombs: [{ x: -2, y: 5, z: 9, tx: -3, u: 0.3 }],
    }));
  }
  for (let k = 0; k < 3; k++) {
    add(`boss-${k}-enter`, { phase: 'boss', stage: k + 1, speed: 0, age: 0.2, boss: boss(k, 'enter', { age: 0.3 + k * 0.25, hp: 1 }), runner: standing });
    add(`boss-${k}-beaten`, { phase: 'boss', stage: k + 1, speed: 0, boss: boss(k, 'beaten', { age: 0.5, hp: 0 }), runner: standing });
  }
  add('boss-0-beaten-flash', { phase: 'boss', speed: 0, boss: boss(0, 'beaten', { age: 0.05, hp: 0 }), runner: standing, quake: 0.7 });
  add('boss-2-beaten-late', { phase: 'boss', stage: 3, speed: 0, boss: boss(2, 'beaten', { age: 1.6, hp: 0 }), runner: standing });
  add('boss-zone-on-her', {
    phase: 'boss', speed: 0, boss: boss(0, 'idle', { x: 2.5 }), runner: { moving: false, x: -1, hurt: 1 }, flash: 0.8, quake: 0.6,
    zones: [{ x0: -2.4, x1: 1.4, u: 0.3, on: true }], bombs: [{ x: -1, y: 0.4, z: 0.2, tx: -1, u: 1 }],
    fx: [{ kind: 'burst', x: at(-1, 0.6, 0).x, y: at(-1, 0.6, 0).y, size: 130, u: 0.25, seed: 0.1 }],
  });

  // The cut-ins, each at a few moments.
  for (let k = 0; k < 3; k++) {
    [0.08, 0.3, 0.6, 0.93].forEach((share, i) => {
      if (k > 0 && i !== 2) return;
      add(`intro-${k}-${Math.round(share * 100)}`, {
        phase: 'intro', stage: k + 1 + (k === 2 ? 3 : 0), age: share * 2.6, len: 2.6, speed: 0, runner: standing,
        boss: boss(k, 'enter', { rank: k === 2 ? 2 : 1, age: share * 2.6, hp: 1 }),
      });
    });
  }
  add('intro-no-length', { phase: 'intro', age: 1.2, len: 0, speed: 0, runner: standing, boss: boss(1, 'enter', { age: 1.2 }) });
  [0.1, 0.5, 0.95].forEach((share) => add(`clear-${Math.round(share * 100)}`, {
    phase: 'clear', stage: 2, age: share * 2.4, len: 2.4, speed: 0, runner: { moving: false, mood: 'cheer' },
    boss: boss(1, 'beaten', { age: share * 2.4, hp: 0 }),
  }));
  [0.1, 0.5, 1].forEach((share) => add(`down-${Math.round(share * 100)}`, {
    phase: 'down', stage: 3, gone: 1243, age: share * 2.5, len: 2.5, speed: 0, blaze: 0, hearts: 0, runner: { moving: false, mood: 'down' },
    hazards: [hazard('fire', -0.5, 'danger', 0.6, { hit: true })],
  }));
  add('down-in-a-fight', {
    phase: 'down', stage: 4, gone: 2210, age: 3, len: 0, speed: 0, hearts: 0, runner: { moving: false, mood: 'down', x: 2 },
    boss: boss(0, 'idle', { rank: 2 }),
  });

  // The short effects, each kind through its life; words; and the call in every tone.
  add('fx-all', {
    speed: 0, runner: standing,
    fx: FX.reduce((all, kind, row) => all.concat([0.05, 0.25, 0.5, 0.75, 0.95].map((u, i) => (
      { kind, x: 240 + i * 280, y: 170 + row * 118, size: 90, u, seed: (row * 0.31 + i * 0.17) % 1 }))), []),
    words: [0, 0.1, 0.5, 0.9, 1].map((u, i) => ({ text: i % 2 ? 'x3' : '+250', x: 100, y: 180 + i * 120, size: 30 + i * 12, colour: i % 2 ? '#fff27a' : '#8ff', u })),
  });
  TONES.forEach((tone, i) => add(`prompt-${tone}`, {
    stage: 1 + (i % 3), prompt: { text: ['STOP!', 'WAIT...', 'GO!', 'JUMP!', 'RUN!', 'BOSS AHEAD'][i], tone, u: [1, 0.3, 0.8, 0.6, 0.5, 0][i] },
    runner: i < 2 ? standing : {}, speed: i < 2 ? 0 : 9, panel: runPanel,
  }));
  add('prompt-in-a-fight', {
    phase: 'boss', stage: 2, speed: 0, boss: boss(1, 'idle'), runner: standing, prompt: { text: 'SHAKE!', tone: 'go', u: 0.5 }, panel: bossPanel,
  });
  add('road-opening', { phase: 'intro', stage: 2, age: 0.4, len: 2.6, speed: 0, runner: standing, boss: boss(1, 'enter', { age: 0.4 }) });
  add('road-closing', { phase: 'run', stage: 2, age: 0.3 });

  // The card, at the menu's size and twice it.
  list.push({ name: 'card', card: [[340, 180], [680, 360], [453, 240]], now: 2.2 });
  return list;
}

// Any view at all. rnd: a seeded random().
function random(rnd) {
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  // A share 0..1: at an end as often as not.
  const share = () => pick([0, 1, rnd(), rnd(), rnd()]);
  const between = (a, b) => a + (b - a) * rnd();
  const many = (most, make) => Array.from({ length: Math.floor(rnd() * (most + 1)) }, make);
  const phase = pick(PHASES), len = pick([0, 0, between(0.5, 4)]);
  const view = {
    phase, age: pick([0, len, between(0, 6)]), len, stage: pick([1, 2, 3, 4, 7, 50]), gone: pick([0, between(0, 5000), 123456.7]),
    speed: pick([0, between(0, 14)]), top: pick([0, 9, 12]),
    runner: runner({
      x: between(-4.2, 4.2), y: pick([0, between(0, 2)]), stride: between(0, 300), moving: rnd() < 0.5, slant: pick([-1, 0, 1, between(-1, 1)]),
      air: rnd() < 0.3, hurt: share(), shot: pick([0, 99, between(0, 0.4)]), mood: pick(['run', 'run', 'cheer', 'down', 'other']),
    }),
    blaze: share(),
    hazards: many(8, () => hazard(pick(HAZARDS.concat('unknown')), between(-5, 60), pick(STATES.concat('odd')), share(),
      { done: rnd() < 0.2, hit: rnd() < 0.2, seed: rnd(), len: pick([0, 0.4, between(0.3, 6)]) })),
    coins: many(12, () => ({ x: between(-2, 2), y: between(0.4, 2), z: between(-5, 60) })),
    boss: rnd() < 0.5 ? null : boss(pick([0, 1, 2, 5]), pick(['enter', 'idle', 'charge', 'beaten', 'odd']),
      { rank: pick([1, 2, 3, 9]), x: between(-3, 3), y: between(0.5, 3), z: between(10, 16), hp: share(), hurt: share(), age: pick([0, between(0, 5)]) }),
    shots: many(6, () => ({ x: between(-4, 4), y: between(0.5, 4), z: between(0, 15) })),
    bombs: many(5, () => ({ x: between(-4, 4), y: between(0, 6), z: between(-1, 14), tx: between(-4.2, 4.2), u: share() })),
    zones: many(3, () => { const x0 = between(-6.4, 5); return { x0, x1: pick([x0, x0 + between(0.5, 5)]), u: share(), on: rnd() < 0.5 }; }),
    fx: many(10, () => ({ kind: pick(FX.concat('unknown')), x: between(0, 1600), y: between(0, 900), size: pick([0, between(10, 200)]), u: share(), seed: rnd() })),
    words: many(4, () => ({ text: pick(['+10', 'x2', 'HIT!', '']), x: between(0, 1600), y: between(0, 900), size: between(10, 80), colour: pick(['#fff', '#8ff', 'gold']), u: share() })),
    prompt: rnd() < 0.5 ? null : { text: pick(['STOP!', 'GO!', 'JUMP!', '']), tone: pick(TONES.concat('odd')), u: share() },
    panel: rnd() < 0.4 ? null : { mode: pick(['run', 'boss', 'odd']), pace: pick([0, 1, between(0, 5)]), running: rnd() < 0.5, jump: pick([0, 99, rnd()]), shot: pick([0, 99, rnd()]), lean: pick([-1, 0, 1, between(-1, 1)]), jumps: 3, shots: 12 },
    hints: rnd() < 0.7 ? null : many(3, () => ({ text: pick(['Jog on the spot to run', 'Stand still to stop', '']), tone: pick(TONES.concat('odd')) })),
    hearts: pick([0, 1, 2, 3]), flash: share(), quake: share(),
  };
  // Now and then a view with a hole in it: the art takes what it gets.
  if (rnd() < 0.05) delete view[pick(Object.keys(view))];
  if (rnd() < 0.03) view.runner = null;
  if (rnd() < 0.03) view.hazards = [null, {}, { kind: 'fire' }];
  if (rnd() < 0.03) view.boss = {};
  if (rnd() < 0.03) view.gone = NaN;
  return view;
}

module.exports = { base, gallery, random, HAZARDS, FX, TONES };
