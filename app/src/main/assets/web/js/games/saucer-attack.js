// Saucer Attack: a ship in the lower third of the field, steered by the pointer, shoots down
// flying saucers. They come in flights that swoop in from a corner, weave over their own patch of
// sky, drop bombs and dive at the ship; every fourth wave a mothership crosses.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var W = 1600, H = 900, TAU = Math.PI * 2;

  // The ship keeps to this band. The pointer's comfortable middle is mapped into it, so that a
  // phone held level leaves room to go both up and down.
  var SHIP_TOP = 600, SHIP_BOTTOM = 820, SHIP_SIDE = 60;
  var POINT_TOP = 300, POINT_BOTTOM = 800;
  var EASE = 0.08;                // seconds the ship takes to catch most of the way up with the pointer
  var BOLT_SPEED = 1150, FIRE_EVERY = 0.17;
  var CHAIN_GAP = 1.6;            // a kill this soon after the last one carries the chain on
  var MOTHER_EVERY = 4;           // waves between motherships
  var HAND_LAG = 0.16;            // seconds the demo's hand is behind its eye
  var MAX_SPARKS = 140, MAX_BOLTS = 48, MAX_FLOATS = 12, MAX_RINGS = 12, MAX_DROPS = 6;

  // The kinds of saucer. speed: units a second at its station; turn: seconds it takes to come
  // round (longer is a wider curve); sway: how far it weaves about its station; rate: how fast.
  var KINDS = {
    scout: {
      r: 42, hp: 1, pts: 100, speed: 330, turn: 0.42, swayX: 190, swayY: 46, rate: 0.9, lights: 5,
      hull: '#6fe39a', rim: '#d5ffe2', dark: '#1d7a4a', dome: '#d9fff4', light: '#fff27a', glow: '110,240,160'
    },
    bruiser: {
      r: 68, hp: 3, pts: 300, speed: 180, turn: 0.7, swayX: 120, swayY: 30, rate: 0.5, lights: 7,
      hull: '#b98cff', rim: '#efe2ff', dark: '#5b2aa8', dome: '#ffd9f6', light: '#ff8ad6', glow: '190,130,255'
    },
    darter: {
      r: 48, hp: 2, pts: 200, speed: 150, turn: 0.3, swayX: 26, swayY: 14, rate: 1.6, lights: 5,
      hull: '#ffb14a', rim: '#ffe9c2', dark: '#b8501a', dome: '#fff1d0', light: '#7af0ff', glow: '255,170,80'
    }
  };

  // Where a flight comes in from, and how it is moving as it does: the corners, clear of the score.
  var DOORS = [
    { x: -90, y: 210, vx: 560, vy: 300 },
    { x: W + 90, y: 210, vx: -560, vy: 300 },
    { x: 300, y: -90, vx: 240, vy: 560 },
    { x: W - 300, y: -90, vx: -240, vy: 560 }
  ];

  var DROPS = {
    'double': { color: '#5fe6ff', text: 'DOUBLE SHOT' },
    'triple': { color: '#ffd24a', text: 'TRIPLE SHOT' },
    'shield': { color: '#7aa8ff', text: 'SHIELD' },
    'life': { color: '#ff7a9c', text: '+1 LIFE' }
  };

  function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }

  // The path of an oval, without g.ellipse (old browsers have none).
  function oval(g, x, y, rx, ry) {
    g.save();
    g.translate(x, y);
    g.scale(1, ry / rx);
    g.beginPath();
    g.arc(0, 0, rx, 0, TAU);
    g.restore();
  }

  function disc(g, x, y, r) {
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
  }

  // ---- what things look like (the card's picture uses the same) ---------------------------------

  // A domed disc with a row of lights that chase round its rim. `left` is how much of its
  // strength is left (1: untouched): the lights of a hurt one go out.
  function drawSaucer(g, kind, x, y, r, t, flash, left) {
    var spec = KINDS[kind], n = spec.lights, i, a;
    g.fillStyle = 'rgba(' + spec.glow + ',' + (0.17 + 0.06 * Math.sin(t * 5 + x * 0.01)) + ')';
    oval(g, x, y + r * 0.36, r * 0.86, r * 0.34);
    g.fill();

    if (kind === 'darter') {
      // Fins, swept back: this one is built to dart.
      g.fillStyle = flash ? '#fff' : spec.dark;
      g.beginPath();
      g.moveTo(x - r * 0.7, y - r * 0.08); g.lineTo(x - r * 1.38, y - r * 0.34); g.lineTo(x - r * 0.92, y + r * 0.12);
      g.closePath();
      g.moveTo(x + r * 0.7, y - r * 0.08); g.lineTo(x + r * 1.38, y - r * 0.34); g.lineTo(x + r * 0.92, y + r * 0.12);
      g.closePath();
      g.fill();
    }

    g.fillStyle = flash ? '#fff' : spec.dome;
    g.beginPath();
    g.arc(x, y - r * 0.1, r * 0.46, Math.PI, 0);
    g.closePath();
    g.fill();
    if (!flash) {
      // Somebody is in there.
      g.fillStyle = 'rgba(20,40,70,0.5)';
      disc(g, x, y - r * 0.24, r * 0.15);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.75)';
      oval(g, x - r * 0.2, y - r * 0.36, r * 0.11, r * 0.06);
      g.fill();
    }

    g.fillStyle = flash ? '#fff' : spec.dark;
    oval(g, x, y + r * 0.16, r * 0.56, r * 0.25);
    g.fill();
    g.fillStyle = flash ? '#fff' : spec.hull;
    oval(g, x, y, r, r * 0.3);
    g.fill();
    if (kind === 'bruiser' && !flash) {
      // A band of armour.
      g.fillStyle = spec.dark;
      oval(g, x, y - r * 0.02, r * 0.66, r * 0.15);
      g.fill();
      g.fillStyle = spec.hull;
      oval(g, x, y - r * 0.06, r * 0.6, r * 0.12);
      g.fill();
    }

    // The light catching the near edge of the rim.
    g.save();
    g.translate(x, y - r * 0.03);
    g.scale(1, 0.3);
    g.beginPath();
    g.arc(0, 0, r * 0.93, Math.PI * 1.12, Math.PI * 1.88);
    g.restore();
    g.lineWidth = Math.max(3, r * 0.06);
    g.strokeStyle = spec.rim;
    g.stroke();

    var lit = Math.floor(t * 8) % n, alive = Math.ceil(left * n);
    for (i = 0; i < n; i++) {
      a = (i + 0.5) / n * Math.PI;
      g.fillStyle = i >= alive ? '#3a2340' : (i === lit ? '#ffffff' : spec.light);
      disc(g, x - Math.cos(a) * r * 0.8, y + r * 0.06 + Math.sin(a) * r * 0.13, Math.max(3, r * 0.08));
      g.fill();
    }
  }

  // The big one: 190 to either side of (x, y), with its strength in a bar above.
  function drawMother(g, x, y, t, flash, left) {
    var i, a, n = 11, lit = Math.floor(t * 10) % n;
    g.fillStyle = 'rgba(255,110,130,' + (0.16 + 0.06 * Math.sin(t * 4)) + ')';
    oval(g, x, y + 46, 170, 44);
    g.fill();

    g.fillStyle = flash ? '#fff' : '#ffe2ea';
    g.beginPath();
    g.arc(x, y - 30, 66, Math.PI, 0);
    g.closePath();
    g.fill();
    if (!flash) {
      g.fillStyle = 'rgba(60,20,50,0.5)';
      disc(g, x - 24, y - 50, 12); g.fill();
      disc(g, x + 24, y - 50, 12); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.7)';
      oval(g, x - 34, y - 74, 12, 6);
      g.fill();
    }
    g.fillStyle = flash ? '#fff' : '#7d1f3f';
    oval(g, x, y + 24, 118, 40);
    g.fill();
    g.fillStyle = flash ? '#fff' : '#e04a68';
    oval(g, x, y, 190, 46);
    g.fill();
    g.fillStyle = flash ? '#fff' : '#f58a9c';
    oval(g, x, y - 16, 124, 24);
    g.fill();
    // The hatch the bombs come out of.
    g.fillStyle = 'rgba(255,230,120,' + (0.55 + 0.35 * Math.sin(t * 6)) + ')';
    oval(g, x, y + 44, 44, 12);
    g.fill();

    g.save();
    g.translate(x, y - 4);
    g.scale(1, 0.24);
    g.beginPath();
    g.arc(0, 0, 180, Math.PI * 1.1, Math.PI * 1.9);
    g.restore();
    g.lineWidth = 5;
    g.strokeStyle = '#ffd0d8';
    g.stroke();

    for (i = 0; i < n; i++) {
      a = (i + 0.5) / n * Math.PI;
      g.fillStyle = i === lit ? '#ffffff' : '#ffe27a';
      disc(g, x - Math.cos(a) * 160, y + 10 + Math.sin(a) * 20, 8);
      g.fill();
    }

    // Its strength, above it.
    var bw = 260, bh = 18, bx = x - bw / 2, by = y - 122;
    g.fillStyle = 'rgba(6,8,26,0.85)';
    PS.roundRect(g, bx - 4, by - 4, bw + 8, bh + 8, 8);
    g.fill();
    g.fillStyle = left > 0.5 ? '#7dff9a' : (left > 0.25 ? '#ffd24a' : '#ff5a6e');
    g.fillRect(bx, by, Math.max(0, bw * left), bh);
    g.lineWidth = 3;
    g.strokeStyle = '#ffffff';
    PS.roundRect(g, bx - 4, by - 4, bw + 8, bh + 8, 8);
    g.stroke();
  }

  // The glow behind the ship's engines, made once for a canvas: it is drawn where the ship is by
  // moving the canvas, not the gradient.
  var glowFor = null, glow = null;
  function engineGlow(g) {
    if (glowFor !== g) {
      glow = g.createRadialGradient(0, 48, 4, 0, 48, 52);
      glow.addColorStop(0, 'rgba(110,215,255,0.6)');
      glow.addColorStop(1, 'rgba(110,215,255,0)');
      glowFor = g;
    }
    return glow;
  }

  // The player's ship, nose up, about 100 across at scale 1. tilt: -1..1, banking left or right;
  // guns: 1..3 barrels; alpha: how solid it is (it blinks while nothing can hurt it).
  function drawShip(g, x, y, scale, tilt, t, guns, alpha) {
    var flame = 30 + 10 * Math.sin(t * 43) + 6 * Math.sin(t * 71);
    g.save();
    g.translate(x, y);
    g.rotate(tilt * 0.2);
    g.scale(scale * (1 - 0.16 * Math.abs(tilt)), scale);
    g.globalAlpha = alpha;

    // The engines' glow, and their flames.
    g.fillStyle = engineGlow(g);
    g.fillRect(-52, -4, 104, 104);
    g.fillStyle = '#ff9d3a';
    g.beginPath();
    g.moveTo(-24, 32); g.lineTo(-15, 32 + flame); g.lineTo(-6, 32);
    g.moveTo(6, 32); g.lineTo(15, 32 + flame); g.lineTo(24, 32);
    g.fill();
    g.fillStyle = '#fff6c9';
    g.beginPath();
    g.moveTo(-20, 32); g.lineTo(-15, 32 + flame * 0.55); g.lineTo(-10, 32);
    g.moveTo(10, 32); g.lineTo(15, 32 + flame * 0.55); g.lineTo(20, 32);
    g.fill();

    // Wings, swept back from the shoulders.
    g.fillStyle = '#2f6df0';
    g.beginPath();
    g.moveTo(0, -24); g.lineTo(52, 26); g.lineTo(46, 40); g.lineTo(0, 30); g.lineTo(-46, 40); g.lineTo(-52, 26);
    g.closePath();
    g.fill();
    g.fillStyle = '#ff5a6e';
    g.beginPath();
    g.moveTo(52, 26); g.lineTo(46, 40); g.lineTo(34, 37); g.lineTo(40, 15);
    g.closePath();
    g.moveTo(-52, 26); g.lineTo(-46, 40); g.lineTo(-34, 37); g.lineTo(-40, 15);
    g.closePath();
    g.fill();

    // The barrels that a double or a triple shot adds.
    if (guns > 1) {
      g.fillStyle = '#bff6ff';
      g.fillRect(-36, -8, 8, 30);
      g.fillRect(28, -8, 8, 30);
    }

    // The body: a long dart.
    g.fillStyle = '#eef4ff';
    g.beginPath();
    g.moveTo(0, -56); g.lineTo(13, -18); g.lineTo(18, 34); g.lineTo(-18, 34); g.lineTo(-13, -18);
    g.closePath();
    g.fill();
    g.fillStyle = '#b8c6e6';
    g.beginPath();
    g.moveTo(0, -56); g.lineTo(13, -18); g.lineTo(18, 34); g.lineTo(0, 34);
    g.closePath();
    g.fill();
    g.fillStyle = '#16c1d8';
    oval(g, 0, -12, 7, 15);
    g.fill();
    g.fillStyle = '#d6fbff';
    oval(g, -2, -18, 3, 6);
    g.fill();

    g.globalAlpha = 1;
    g.restore();
  }

  function drawBolt(g, x, y, k) {
    g.fillStyle = 'rgba(90,220,255,0.35)';
    g.fillRect(x - 8 * k, y - 24 * k, 16 * k, 48 * k);
    g.fillStyle = '#eaffff';
    g.fillRect(x - 3 * k, y - 19 * k, 6 * k, 38 * k);
  }

  function drawBomb(g, x, y, k, t) {
    g.fillStyle = 'rgba(255,90,130,0.3)';
    disc(g, x, y, (21 + 4 * Math.sin(t * 14 + x)) * k);
    g.fill();
    g.fillStyle = '#ff4f7b';
    disc(g, x, y, 12 * k);
    g.fill();
    g.fillStyle = '#fff3c4';
    disc(g, x, y, 5.5 * k);
    g.fill();
  }

  // A power-up: a badge with a picture of what it gives.
  function drawDrop(g, kind, x, y, t) {
    var color = DROPS[kind].color;
    g.fillStyle = 'rgba(255,255,255,' + (0.12 + 0.08 * Math.sin(t * 7)) + ')';
    disc(g, x, y, 44);
    g.fill();
    g.fillStyle = '#0b1030';
    disc(g, x, y, 31);
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = color;
    disc(g, x, y, 31);
    g.stroke();
    g.fillStyle = color;
    if (kind === 'double' || kind === 'triple') {
      g.font = PS.font(30, 800);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(kind === 'double' ? 'x2' : 'x3', x, y + 1);
    } else if (kind === 'shield') {
      g.beginPath();
      g.moveTo(x, y - 17); g.lineTo(x + 14, y - 10); g.lineTo(x + 14, y + 2);
      g.quadraticCurveTo(x + 11, y + 13, x, y + 18);
      g.quadraticCurveTo(x - 11, y + 13, x - 14, y + 2);
      g.lineTo(x - 14, y - 10);
      g.closePath();
      g.fill();
    } else {
      g.beginPath();
      g.moveTo(x, y + 16);
      g.bezierCurveTo(x - 26, y - 2, x - 12, y - 22, x, y - 8);
      g.bezierCurveTo(x + 12, y - 22, x + 26, y - 2, x, y + 16);
      g.fill();
    }
  }

  // ---- a round ----------------------------------------------------------------------------------

  function play(env) {
    var rnd = env.random, pick = env.pick, sound = env.sound;
    var startLives = pick(5, 4, 3);
    // The most lives a round can hold: Easy starts with the most, and gets none on top of them.
    var mostLives = startLives + pick(0, 2, 2);
    var clock = 0, wave = 0, waveAge = 0, rest = 0.6, queue = [];
    var cool = 0, owed = false, chain = 0, lastKill = -10, lastBuzz = -10, shake = 0;
    var ship = { x: W / 2, y: 666, vx: 0, tilt: 0, safe: 0, shield: false, guns: 1, gunsFor: 0, muzzle: 0 };
    var bolts = [], saucers = [], bombs = [], drops = [], sparks = [], rings = [], floats = [];
    var mother = null, motherDue = -1, notice = null;

    // Three layers of stars, the near ones bigger and faster: they are what says the ship is flying.
    var stars = [], i;
    for (i = 0; i < 110; i++) {
      var layer = i < 60 ? 0 : (i < 95 ? 1 : 2);
      stars.push({ x: rnd() * W, y: rnd() * H, layer: layer });
    }

    var round = {
      score: 0, lives: startLives, over: false,
      update: update, draw: draw, auto: auto,
      status: function () { return 'Wave ' + Math.max(1, wave); },
      // For the tests: where the ship is, how much of everything there is, how many saucers are
      // in a dive, how far down the lowest of the others is, and whether the view is shaking or a
      // notice is up.
      peek: function () {
        var k, diving = 0, lowest = 0;
        for (k = 0; k < saucers.length; k++) {
          if (saucers[k].mode === 'dive') diving++;
          else lowest = Math.max(lowest, saucers[k].y);
        }
        return {
          wave: wave, x: ship.x, y: ship.y, guns: ship.guns, shield: ship.shield, safe: ship.safe > 0,
          bolts: bolts.length, saucers: saucers.length, coming: queue.length, bombs: bombs.length, drops: drops.length,
          sparks: sparks.length, rings: rings.length, floats: floats.length, mother: mother ? mother.hp : 0,
          diving: diving, lowest: lowest, shaking: shake > 0, notice: notice ? notice.text : ''
        };
      }
    };

    // How much quicker everything is than at the start: the level, and a little more every wave
    // (less a wave after the twelfth, but it never stops: nobody flies for ever). Easy starts so
    // slow that it goes on quickening faster late on, or a steady hand would fly for a quarter
    // of an hour.
    function pace() {
      return pick(0.72, 1, 1.22) * (1 + 0.06 * Math.min(wave - 1, 12) + pick(0.05, 0.02, 0.02) * Math.max(wave - 13, 0));
    }

    function push(list, item, max) {
      list.push(item);
      if (list.length > max) list.shift();
    }

    function buzz(power) {
      if (clock - lastBuzz < 0.25 && power < 1) return;
      lastBuzz = clock;
      env.buzz(power);
    }

    function say(x, y, text, size, color) {
      push(floats, { x: clamp(x, 90, W - 90), y: y, text: text, size: size, color: color, age: 0, life: 1.1 }, MAX_FLOATS);
    }

    function burst(x, y, n, color, speed, life, size, debris) {
      for (var k = 0; k < n; k++) {
        var a = rnd() * TAU, v = speed * (0.3 + 0.7 * rnd());
        push(sparks, {
          x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: life * (0.55 + 0.45 * rnd()),
          size: size * (0.6 + 0.7 * rnd()), color: color, debris: !!debris, spin: (rnd() - 0.5) * 14
        }, MAX_SPARKS);
      }
    }

    function ring(x, y, from, to, life, color, solid) {
      push(rings, { x: x, y: y, from: from, to: to, age: 0, life: life, color: color, solid: !!solid }, MAX_RINGS);
    }

    function explode(x, y, r, hull, dark) {
      ring(x, y, r * 0.4, r * 1.5, 0.16, '255,255,255', true);
      ring(x, y, r * 0.6, r * 2.6, 0.45, '255,220,140', false);
      burst(x, y, 9, '#ffffff', 520, 0.5, 9, false);
      burst(x, y, 8, '#ffd24a', 380, 0.7, 11, false);
      burst(x, y, 3, hull, 300, 0.9, 13, true);
      burst(x, y, 2, dark, 260, 0.9, 11, true);
    }

    // ---- waves ----

    function kindFor() {
      var r = rnd(), darters = wave >= 3 ? Math.min(0.28, 0.07 * (wave - 1)) : 0;
      var bruisers = wave >= 2 ? Math.min(0.3, 0.1 * (wave - 1)) : 0;
      return r < darters ? 'darter' : (r < darters + bruisers ? 'bruiser' : 'scout');
    }

    function nextWave() {
      var k, j, t;
      wave++;
      waveAge = 0;
      var boss = wave % MOTHER_EVERY === 0;
      var n = Math.min(Math.round(pick(3, 4, 5) + (wave - 1) * pick(0.7, 1, 1.3)), pick(9, 12, 14));
      if (boss) n = Math.max(3, Math.round(n * 0.5));

      // Every saucer has its own stretch of the sky's width, handed out at random, so that a
      // flight spreads out once it is in.
      var order = [];
      for (k = 0; k < n; k++) order.push(k);
      for (k = n - 1; k > 0; k--) {
        j = Math.floor(rnd() * (k + 1));
        t = order[k]; order[k] = order[j]; order[j] = t;
      }
      var at = 0.5, door = Math.floor(rnd() * 4);
      k = 0;
      while (k < n) {
        var size = Math.min(n - k, 2 + Math.floor(rnd() * 3));
        for (j = 0; j < size; j++, k++) {
          queue.push({ at: at, kind: kindFor(), door: door, across: (order[k] + 0.2 + 0.6 * rnd()) / n });
          at += 0.15;
        }
        at += 0.3;
        door = (door + 1 + Math.floor(rnd() * 3)) % 4;
      }

      if (boss) {
        motherDue = 1.6;
        notice = { text: 'MOTHERSHIP', age: 0, life: 2.2, color: '#ff6f86', blink: true };
        for (k = 0; k < 3; k++) sound.tone(330, 0.24, 'square', 0.14, k * 0.34, 210);
      } else {
        notice = { text: 'WAVE ' + wave, age: 0, life: 1.6, color: '#ffffff', blink: false };
        sound.tone(440, 0.09, 'triangle', 0.16);
        sound.tone(660, 0.14, 'triangle', 0.16, 0.09);
      }
    }

    // How long a saucer at its station waits between bombs. Few saucers last long there, so it is
    // not long: the ordinary waves have to be a danger too, not a rest between motherships.
    function bombGap(spec) {
      var every = pick(3.6, 2.2, 1.6) / (1 + 0.1 * (wave - 1));
      if (spec === KINDS.bruiser) every *= 0.7;
      return Math.max(every, pick(1, 0.7, 0.5)) * (0.5 + rnd());
    }

    // How many bombs may be falling at once: what keeps a full sky of saucers from being unfair.
    function bombRoom() {
      return Math.min(pick(3, 7, 9) + Math.floor(wave / 2), pick(14, 22, 28));
    }

    function diveGap() {
      return pick(22, 13, 8) / (1 + 0.08 * (wave - 1)) * (0.6 + 0.9 * rnd());
    }

    function diveRoom() {
      return pick(1, 2, 3) + Math.floor(wave / 6);
    }

    function launch(q) {
      var spec = KINDS[q.kind], door = DOORS[q.door], p = pace();
      var hp = spec.hp + (q.kind === 'bruiser' ? pick(0, 0, 1) : 0);
      // Its station is far enough in from the sides that its weaving never takes it off the field.
      var side = Math.max(spec.swayX + spec.r + 30, 170);
      saucers.push({
        kind: q.kind, spec: spec, r: spec.r, hp: hp, max: hp,
        x: door.x, y: door.y, vx: door.vx * p, vy: door.vy * p,
        hx: side + (W - 2 * side) * q.across, hy: q.kind === 'bruiser' || clock < 9 ? 220 + rnd() * 130 : 220 + rnd() * 250,
        phase: rnd() * TAU, age: 0, mode: 'enter', flash: 0, dash: 0, aim: 0,
        // Whatever comes in early holds its fire: nothing lands in the ten seconds it takes to find
        // the ship. After the first wave a saucer dives soon after it is in, for few last long
        // enough to dive later.
        bombIn: clock < 9 ? Math.max(bombGap(spec) + 1, 9 - clock + 3 * rnd()) : bombGap(spec) + 1,
        diveIn: wave === 1 ? diveGap() + 10 : Math.max(diveGap() * 0.3 + 1, 9.5 - clock),
        dartIn: 1 + 1.5 * rnd()
      });
    }

    function summonMother() {
      var dir = rnd() < 0.5 ? 1 : -1, tier = wave / MOTHER_EVERY;
      var hp = Math.round(pick(30, 45, 60) + 15 * (tier - 1));
      mother = { x: dir > 0 ? -230 : W + 230, y: 290, vx: 0, dir: dir, hp: hp, max: hp, turns: 2, age: 0, flash: 0, bombIn: 2.6 };
    }

    // ---- bombs and power-ups ----

    // A bomb falls towards the ship: somewhere between where it is and where it is heading, and
    // none too exactly, so that a ship on the move has bombs to dodge and one sitting still has too.
    // It never leans far off straight down: stepping aside is always enough.
    function dropBomb(x, y, spread) {
      var lean = pick(0.2, 0.45, 0.55), fall = Math.max(ship.y - y, 120);
      var v = pick(210, 315, 370) * Math.min(1 + 0.04 * (wave - 1), 2.2);
      var at = ship.x + clamp(ship.vx, -420, 420) * (fall / v) * rnd() * pick(0.3, 0.7, 1) + (rnd() - 0.5) * pick(240, 190, 150);
      var a = clamp(Math.atan2(at - x, fall), -lean, lean) + spread;
      bombs.push({ x: x, y: y, vx: Math.sin(a) * v, vy: Math.cos(a) * v, age: 0 });
    }

    function dropKind() {
      var r = rnd();
      if (r < 0.12 && round.lives < mostLives) return 'life';
      if (r < 0.4 && !ship.shield) return 'shield';
      return r < 0.75 ? 'double' : 'triple';
    }

    function take(d) {
      var info = DROPS[d.kind];
      if (d.kind === 'double') {
        // Caught on triple shot it is worth its points and no more: it neither takes the triple
        // away nor makes it last.
        if (ship.guns < 3) {
          ship.guns = 2;
          ship.gunsFor = 12;
        }
      } else if (d.kind === 'triple') {
        ship.guns = 3;
        ship.gunsFor = 10;
      } else if (d.kind === 'shield') {
        ship.shield = true;
      } else {
        round.lives = Math.min(round.lives + 1, mostLives);
      }
      round.score += 50;
      say(d.x, ship.y - 80, info.text, 36, info.color);
      ring(d.x, d.y, 30, 90, 0.35, '255,255,255', false);
      sound.tone(660, 0.08, 'triangle', 0.24);
      sound.tone(990, 0.14, 'triangle', 0.24, 0.08);
      buzz(0.5);
    }

    // ---- hits ----

    function scored(x, y, pts) {
      chain = clock - lastKill < CHAIN_GAP ? chain + 1 : 1;
      lastKill = clock;
      var total = pts + Math.min(chain - 1, 8) * 50;
      round.score += total;
      say(x, y - 10, '+' + total, 36, '#ffffff');
      if (chain >= 3) say(x, y - 56, 'CHAIN x' + chain, 30, '#ffd24a');
    }

    function destroy(at) {
      var s = saucers[at], spec = s.spec;
      saucers.splice(at, 1);
      explode(s.x, s.y, s.r, spec.hull, spec.dark);
      scored(s.x, s.y, spec.pts);
      sound.noise(0.22 + s.r * 0.003, 0.26);
      sound.tone(190, 0.18, 'sawtooth', 0.12, 0, 60);
      buzz(0.4);
      // Easy is the least free with power-ups: its bombs are slow, and with more shields and lives
      // than this a steady hand never ran out of them.
      if (drops.length < MAX_DROPS && rnd() < pick(0.07, 0.14, 0.1)) drops.push({ kind: dropKind(), x: clamp(s.x, 80, W - 80), y: s.y, age: 0 });
    }

    function strike(at, bx, by) {
      var s = saucers[at];
      s.hp--;
      if (s.hp <= 0) {
        destroy(at);
        return;
      }
      s.flash = 0.09;
      burst(bx, by, 4, s.spec.rim, 260, 0.3, 6, false);
      sound.tone(520, 0.05, 'square', 0.1, 0, 300);
    }

    function strikeMother(bx, by) {
      var m = mother;
      m.hp--;
      m.flash = 0.07;
      burst(bx, by, 3, '#ffd0d8', 260, 0.3, 6, false);
      if (m.hp > 0) {
        sound.tone(420, 0.05, 'square', 0.09, 0, 240);
        return;
      }
      mother = null;
      explode(m.x - 90, m.y, 70, '#e04a68', '#7d1f3f');
      explode(m.x + 90, m.y, 70, '#f58a9c', '#7d1f3f');
      ring(m.x, m.y, 60, 420, 0.7, '255,160,170', false);
      scored(m.x, m.y, 1500);
      shake = Math.max(shake, 0.35);
      sound.noise(0.7, 0.4);
      sound.tone(140, 0.6, 'sawtooth', 0.2, 0, 40);
      buzz(1);
      if (drops.length < MAX_DROPS) drops.push({ kind: dropKind(), x: clamp(m.x, 80, W - 80), y: m.y, age: 0 });
    }

    // The ship has been caught by a bomb or a saucer.
    function hurt() {
      if (ship.safe > 0) return;
      if (ship.shield) {
        ship.shield = false;
        ship.safe = 1;
        ring(ship.x, ship.y, 60, 150, 0.4, '140,200,255', false);
        burst(ship.x, ship.y, 12, '#9fd0ff', 420, 0.5, 7, false);
        shake = Math.max(shake, 0.2);
        sound.tone(700, 0.2, 'sine', 0.25, 0, 250);
        buzz(0.7);
        return;
      }
      round.lives--;
      ship.safe = 2.4;
      ship.guns = 1;
      ship.gunsFor = 0;
      chain = 0;
      shake = 0.5;
      explode(ship.x, ship.y, 60, '#eef4ff', '#2f6df0');
      burst(ship.x, ship.y, 10, '#ff9d3a', 460, 0.8, 9, false);
      sound.noise(0.55, 0.4);
      sound.tone(220, 0.45, 'sawtooth', 0.24, 0, 50);
      buzz(1);
      if (round.lives <= 0) {
        round.lives = 0;
        round.over = true;
      }
    }

    // ---- the frame ----

    function fire() {
      var x = ship.x, y = ship.y - 50;
      if (ship.guns === 1) {
        bolts.push({ x: x, y: y, vx: 0 });
      } else {
        bolts.push({ x: x - 32, y: y + 36, vx: ship.guns === 3 ? -150 : 0 });
        bolts.push({ x: x + 32, y: y + 36, vx: ship.guns === 3 ? 150 : 0 });
        if (ship.guns === 3) bolts.push({ x: x, y: y, vx: 0 });
      }
      while (bolts.length > MAX_BOLTS) bolts.shift();
      ship.muzzle = 0.05;
      sound.tone(980, 0.05, 'square', 0.035, 0, 520);
    }

    function moveSaucer(s, dt, p, divers) {
      var spec = s.spec, top = spec.speed * p, gain = 2.4, turn = spec.turn, tx, ty;
      s.age += dt;
      if (s.flash > 0) s.flash -= dt;
      if (s.mode === 'dive') {
        // Down past the ship in a weaving line that bends after it, then round to the top again.
        s.aim += clamp(ship.x - s.aim, -1, 1) * pick(50, 135, 170) * dt;
        tx = s.aim + 110 * Math.sin(s.age * 2.6 + s.phase);
        ty = H + 220;
        // Steered so as to cross the ship's row at that place: making for the same place below the
        // field, it would pass well wide of a ship off to one side.
        if (s.y < ship.y - 60) tx = s.x + (tx - s.x) * (ty - s.y) / (ship.y - s.y);
        top *= 1.45;
        if (s.y > H + s.r + 20) {
          s.mode = 'enter';
          s.x = clamp(s.hx + (rnd() - 0.5) * 300, 100, W - 100);
          s.y = -s.r - 20;
          s.vx = 0;
          s.vy = 220 * p;
          s.age = 0;
          s.diveIn = diveGap();
        }
      } else {
        if (s.kind === 'darter' && s.mode === 'hover') {
          s.dartIn -= dt;
          if (s.dartIn <= 0) {
            // Off to somewhere else, all at once.
            s.hx = 160 + rnd() * (W - 320);
            s.hy = 210 + rnd() * 250;
            s.dartIn = (1.4 + 1.6 * rnd()) / p;
            s.dash = 0.45;
          }
        }
        // Its station creeps towards the ship, so that one sitting still off to a side is found.
        if (s.mode === 'hover') s.hx = clamp(s.hx + clamp(ship.x - s.hx, -1, 1) * 30 * dt, 262, W - 262);
        tx = s.hx + spec.swayX * Math.sin(s.age * spec.rate * p + s.phase);
        ty = s.hy + spec.swayY * Math.sin(s.age * spec.rate * p * 1.7 + s.phase * 2);
        if (s.mode === 'enter') {
          // Coming in fast and turning wide is what makes the swoop. As the pace quickens it
          // turns quicker too: left as it was, the swoop would deepen wave by wave until it came
          // down into the ship's band.
          top *= 1.6;
          turn *= 1.8 / Math.max(p, 1);
          var ex = tx - s.x, ey = ty - s.y;
          if (ex * ex + ey * ey < 110 * 110 || s.age > 4) s.mode = 'hover';
        } else if (s.dash > 0) {
          s.dash -= dt;
          top = 1100;
          gain = 7;
          turn = 0.08;
        } else if (s.kind !== 'bruiser' && divers < diveRoom()) {
          s.diveIn -= dt;
          if (s.diveIn <= 0) {
            s.mode = 'dive';
            s.aim = ship.x;
            sound.tone(520, 0.3, 'sawtooth', 0.07, 0, 180);
          }
        }
      }
      var wx = (tx - s.x) * gain, wy = (ty - s.y) * gain, sp = Math.sqrt(wx * wx + wy * wy);
      if (sp > top) { wx *= top / sp; wy *= top / sp; }
      var k = 1 - Math.exp(-dt / turn);
      s.vx += (wx - s.vx) * k;
      s.vy += (wy - s.vy) * k;
      s.x += s.vx * dt;
      s.y += s.vy * dt;

      if (s.mode === 'hover' && s.y > 90 && s.x > 40 && s.x < W - 40) {
        s.bombIn -= dt;
        if (s.bombIn <= 0) {
          s.bombIn = bombGap(spec);
          if (bombs.length < bombRoom()) dropBomb(s.x, s.y + s.r * 0.4, 0);
        }
      }
    }

    function moveMother(dt, p) {
      var m = mother, k;
      m.age += dt;
      if (m.flash > 0) m.flash -= dt;
      m.vx += (m.dir * pick(80, 100, 125) - m.vx) * (1 - Math.exp(-dt / 0.5));
      m.x += m.vx * dt;
      m.y = 290 + 16 * Math.sin(m.age * 1.2);
      if (m.turns > 0 && ((m.dir > 0 && m.x > W - 280) || (m.dir < 0 && m.x < 280))) {
        m.dir = -m.dir;
        m.turns--;
      }
      if (m.x < -260 || m.x > W + 260) {
        mother = null;              // it has crossed for the last time, and got away
        return;
      }
      m.bombIn -= dt;
      if (m.bombIn <= 0 && m.x > 120 && m.x < W - 120) {
        // The ship has to sit under the mothership to shoot it, so its fans come no oftener than
        // this: any quicker, and it was the only thing in the game that took lives.
        m.bombIn = pick(4.2, 3.2, 2.4) / Math.min(p, 1.5);
        // A fan of bombs, wider from the second mothership on.
        var n = Math.min(pick(2, 2, 3) + wave / MOTHER_EVERY - 1, pick(2, 3, 4));
        for (k = 0; k < n; k++) dropBomb(m.x + (k - (n - 1) / 2) * 40, m.y + 50, (k - (n - 1) / 2) * 0.24);
        sound.tone(260, 0.16, 'sine', 0.1, 0, 130);
      }
    }

    function update(dt, input) {
      var k, j, s, b, d, p;
      if (round.over || !(dt > 0)) return;
      clock += dt;

      // The ship eases towards the pointer.
      var px = input.px === input.px ? input.px : ship.x, py = input.py === input.py ? input.py : 450;
      var tx = clamp(px, SHIP_SIDE, W - SHIP_SIDE);
      var ty = SHIP_TOP + clamp((py - POINT_TOP) / (POINT_BOTTOM - POINT_TOP), 0, 1) * (SHIP_BOTTOM - SHIP_TOP);
      var ease = 1 - Math.exp(-dt / EASE), was = ship.x;
      ship.x += (tx - ship.x) * ease;
      ship.y += (ty - ship.y) * ease;
      ship.vx = (ship.x - was) / dt;
      ship.tilt += (clamp(ship.vx / 700, -1, 1) - ship.tilt) * (1 - Math.exp(-dt / 0.1));
      if (ship.safe > 0) ship.safe -= dt;
      if (ship.muzzle > 0) ship.muzzle -= dt;
      if (ship.gunsFor > 0) {
        ship.gunsFor -= dt;
        if (ship.gunsFor <= 0) ship.guns = 1;
      }

      // Holding the button is a steady stream; a press after a pause fires at once, and a quick
      // tap between two shots is still owed its bolt. A shot in a stream counts from when it was
      // due, not from the frame that fired it, so a slow screen fires as often as a fast one.
      cool -= dt;
      if (input.pressed) owed = true;
      if ((input.fire || owed) && cool <= 0) {
        fire();
        cool = cool < -dt ? FIRE_EVERY : cool + FIRE_EVERY;
        owed = false;
      }

      // The wave: its saucers come in as their turn comes, and when all are gone the next is due.
      p = pace();
      if (wave === 0 || (!queue.length && !saucers.length && !mother && motherDue < 0)) {
        rest -= dt;
        if (rest <= 0) {
          nextWave();
          rest = 1.5;
          p = pace();
        }
      } else {
        waveAge += dt;
        while (queue.length && queue[0].at <= waveAge) launch(queue.shift());
        if (motherDue >= 0 && waveAge >= motherDue) {
          motherDue = -1;
          summonMother();
        }
      }

      var divers = 0;
      for (k = 0; k < saucers.length; k++) if (saucers[k].mode === 'dive') divers++;
      for (k = 0; k < saucers.length; k++) {
        s = saucers[k];
        var before = s.mode;
        moveSaucer(s, dt, p, divers);
        if (s.mode === 'dive' && before !== 'dive') divers++;
      }
      if (mother) moveMother(dt, p);

      // Bolts, and what they hit. The boxes are generous: the pointer is not a steady thing.
      for (k = bolts.length - 1; k >= 0; k--) {
        b = bolts[k];
        b.y -= BOLT_SPEED * dt;
        b.x += b.vx * dt;
        var gone = b.y < -40;
        for (j = saucers.length - 1; j >= 0 && !gone; j--) {
          s = saucers[j];
          if (Math.abs(b.x - s.x) < s.r + 10 && Math.abs(b.y - s.y) < s.r * 0.6 + 16) {
            strike(j, b.x, b.y);
            gone = true;
          }
        }
        if (!gone && mother && Math.abs(b.x - mother.x) < 196 && Math.abs(b.y - mother.y) < 64) {
          strikeMother(b.x, b.y);
          gone = true;
        }
        if (gone) bolts.splice(k, 1);
      }

      // Bombs.
      for (k = bombs.length - 1; k >= 0; k--) {
        b = bombs[k];
        b.age += dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        var dx = b.x - ship.x, dy = b.y - ship.y;
        if (dx * dx + dy * dy < 38 * 38 && ship.safe <= 0) {
          bombs.splice(k, 1);
          hurt();
          if (round.over) return;
        } else if (b.y > H + 40 || b.x < -40 || b.x > W + 40) {
          bombs.splice(k, 1);
        }
      }

      // A saucer that flies into the ship hurts it too, and comes off worse.
      if (ship.safe <= 0) {
        for (k = saucers.length - 1; k >= 0; k--) {
          s = saucers[k];
          if (Math.abs(s.x - ship.x) < s.r + 22 && Math.abs(s.y - ship.y) < s.r * 0.45 + 28) {
            hurt();
            if (round.over) return;
            s.hp -= 2;
            if (s.hp <= 0) destroy(k); else s.flash = 0.09;
            break;
          }
        }
      }

      // Power-ups drift down to where the ship can reach them.
      for (k = drops.length - 1; k >= 0; k--) {
        d = drops[k];
        d.age += dt;
        d.y += 125 * dt;
        d.x += 45 * Math.cos(d.age * 2.2) * dt;
        var ddx = d.x - ship.x, ddy = d.y - ship.y;
        if (ddx * ddx + ddy * ddy < 76 * 76) {
          drops.splice(k, 1);
          take(d);
        } else if (d.y > H + 50) {
          drops.splice(k, 1);
        }
      }

      fade(dt);
    }

    // What only decorates (the shake, the notice, sparks, rings, floating words) ages here.
    // update() ends with it, and draw() goes on with it once the round is over, when the host
    // calls update() no more: the last explosion plays out and leaves a still picture.
    function fade(dt) {
      var k, s;
      if (shake > 0) shake -= dt;
      if (notice) {
        notice.age += dt;
        if (notice.age >= notice.life) notice = null;
      }
      for (k = sparks.length - 1; k >= 0; k--) {
        s = sparks[k];
        s.age += dt;
        if (s.age >= s.life) { sparks.splice(k, 1); continue; }
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= Math.exp(-dt * 2.2);
        s.vy = s.vy * Math.exp(-dt * 2.2) + 160 * dt;
      }
      for (k = rings.length - 1; k >= 0; k--) {
        rings[k].age += dt;
        if (rings[k].age >= rings[k].life) rings.splice(k, 1);
      }
      for (k = floats.length - 1; k >= 0; k--) {
        floats[k].age += dt;
        floats[k].y -= 70 * dt;
        if (floats[k].age >= floats[k].life) floats.splice(k, 1);
      }
    }

    // ---- drawing ----

    var paintFor = null, paint = null, drawnAt = 0;
    var PLANET = { x: 1320, y: 330, r: 104 };

    // The backdrop's gradients are made once for a canvas, not every frame.
    function paints(g) {
      if (paintFor === g) return paint;
      var sky = g.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#04061a');
      sky.addColorStop(0.6, '#0b0f35');
      sky.addColorStop(1, '#1a1246');
      var violet = g.createRadialGradient(340, 300, 20, 340, 300, 520);
      violet.addColorStop(0, 'rgba(150,70,220,0.32)');
      violet.addColorStop(1, 'rgba(150,70,220,0)');
      var teal = g.createRadialGradient(1220, 780, 20, 1220, 780, 460);
      teal.addColorStop(0, 'rgba(30,160,200,0.26)');
      teal.addColorStop(1, 'rgba(30,160,200,0)');
      var globe = g.createRadialGradient(PLANET.x - 44, PLANET.y - 50, 8, PLANET.x, PLANET.y, PLANET.r);
      globe.addColorStop(0, '#9a86e0');
      globe.addColorStop(0.55, '#4a3b94');
      globe.addColorStop(1, '#15113a');
      paintFor = g;
      paint = { sky: sky, violet: violet, teal: teal, globe: globe };
      return paint;
    }

    function planetRing(g, front) {
      g.save();
      g.translate(PLANET.x, PLANET.y);
      g.rotate(-0.34);
      g.scale(1, 0.25);
      g.beginPath();
      g.arc(0, 0, PLANET.r * 1.75, front ? 0 : Math.PI, front ? Math.PI : TAU);
      g.restore();
      g.lineWidth = 13;
      g.strokeStyle = front ? 'rgba(214,196,255,0.5)' : 'rgba(150,130,210,0.3)';
      g.stroke();
    }

    function backdrop(g, now) {
      var p = paints(g), k, s, y;
      g.fillStyle = p.sky;
      g.fillRect(0, 0, W, H);
      g.fillStyle = p.violet;
      g.fillRect(0, 0, 860, 820);
      g.fillStyle = p.teal;
      g.fillRect(760, 320, 840, 580);

      // The far stars hardly move, the near ones streak by.
      var speed = [16, 44, 120], sizes = [3, 4, 4], shades = ['#6f7bb0', '#aab6e6', 'rgba(255,255,255,0.8)'];
      for (k = 0; k < stars.length; k++) {
        s = stars[k];
        if (k === 0 || s.layer !== stars[k - 1].layer) g.fillStyle = shades[s.layer];
        y = (s.y + now * speed[s.layer]) % H;
        g.fillRect(s.x, y, sizes[s.layer], s.layer === 2 ? 12 : sizes[s.layer]);
      }

      planetRing(g, false);
      g.fillStyle = p.globe;
      disc(g, PLANET.x, PLANET.y, PLANET.r);
      g.fill();
      planetRing(g, true);
    }

    function draw(g, now) {
      var k, s, a, f;
      now = now || 0;
      if (round.over) fade(clamp(now - drawnAt, 0, 0.05));
      drawnAt = now;
      backdrop(g, now);

      g.save();
      if (shake > 0) g.translate(Math.sin(clock * 97) * 18 * shake, Math.cos(clock * 83) * 14 * shake);

      for (k = 0; k < drops.length; k++) drawDrop(g, drops[k].kind, drops[k].x, drops[k].y, now);

      // The white flash of a hit is put out by update(), which a round that is over gets no more
      // of: none is shown then, or a saucer caught in one would stay white.
      var flashes = !round.over;
      for (k = 0; k < saucers.length; k++) {
        s = saucers[k];
        if (s.dash > 0 || s.mode === 'dive') {
          // Something moving this fast leaves a streak behind it.
          g.fillStyle = 'rgba(' + s.spec.glow + ',0.22)';
          oval(g, s.x - s.vx * 0.05, s.y - s.vy * 0.05, s.r * 0.9, s.r * 0.3);
          g.fill();
          oval(g, s.x - s.vx * 0.1, s.y - s.vy * 0.1, s.r * 0.75, s.r * 0.25);
          g.fill();
        }
        drawSaucer(g, s.kind, s.x, s.y + 4 * Math.sin(now * 3 + s.phase), s.r, now + s.phase, flashes && s.flash > 0, s.hp / s.max);
      }
      if (mother) drawMother(g, mother.x, mother.y, now, flashes && mother.flash > 0, mother.hp / mother.max);

      for (k = 0; k < bombs.length; k++) {
        s = bombs[k];
        g.fillStyle = 'rgba(255,90,130,0.25)';
        disc(g, s.x - s.vx * 0.045, s.y - s.vy * 0.045, 9);
        g.fill();
        drawBomb(g, s.x, s.y, 1, now);
      }
      for (k = 0; k < bolts.length; k++) drawBolt(g, bolts[k].x, bolts[k].y, 1);

      if (!round.over) {
        // Hit, the ship blinks for as long as nothing can hurt it.
        var solid = ship.safe > 0 && Math.floor(clock * 11) % 2 === 0 ? 0.3 : 1;
        var guns = ship.gunsFor > 0 && ship.gunsFor < 2 && Math.floor(clock * 8) % 2 === 0 ? 1 : ship.guns;
        drawShip(g, ship.x, ship.y, 1, ship.tilt, now, guns, solid);
        if (ship.muzzle > 0) {
          // A flash at whichever barrels have just fired.
          g.fillStyle = 'rgba(200,250,255,0.85)';
          if (ship.guns !== 2) { disc(g, ship.x, ship.y - 58, 10); g.fill(); }
          if (ship.guns > 1) {
            disc(g, ship.x - 32, ship.y - 12, 9); g.fill();
            disc(g, ship.x + 32, ship.y - 12, 9); g.fill();
          }
        }
        if (ship.shield) {
          g.fillStyle = 'rgba(120,190,255,0.14)';
          disc(g, ship.x, ship.y - 4, 72);
          g.fill();
          g.lineWidth = 5;
          g.strokeStyle = 'rgba(150,215,255,' + (0.7 + 0.25 * Math.sin(now * 6)) + ')';
          disc(g, ship.x, ship.y - 4, 72);
          g.stroke();
        }
      }

      for (k = 0; k < rings.length; k++) {
        s = rings[k];
        f = s.age / s.life;
        a = 1 - f;
        disc(g, s.x, s.y, s.from + (s.to - s.from) * f);
        if (s.solid) {
          g.fillStyle = 'rgba(' + s.color + ',' + (0.8 * a) + ')';
          g.fill();
        } else {
          g.lineWidth = 3 + 7 * a;
          g.strokeStyle = 'rgba(' + s.color + ',' + (0.85 * a) + ')';
          g.stroke();
        }
      }

      for (k = 0; k < sparks.length; k++) {
        s = sparks[k];
        g.globalAlpha = clamp(1.4 * (1 - s.age / s.life), 0, 1);
        g.fillStyle = s.color;
        if (s.debris) {
          g.save();
          g.translate(s.x, s.y);
          g.rotate(s.spin * s.age);
          g.fillRect(-s.size, -s.size * 0.4, s.size * 2, s.size * 0.8);
          g.restore();
        } else {
          g.fillRect(s.x - s.size / 2, s.y - s.size / 2, s.size, s.size);
        }
      }
      g.globalAlpha = 1;

      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (k = 0; k < floats.length; k++) {
        s = floats[k];
        f = s.age / s.life;
        g.globalAlpha = clamp(2.5 * (1 - f), 0, 1);
        g.font = PS.font(Math.round(s.size * (f < 0.12 ? 0.7 + 2.5 * f : 1)), 800);
        g.lineWidth = 6;
        g.strokeStyle = 'rgba(6,8,26,0.8)';
        g.strokeText(s.text, s.x, s.y);
        g.fillStyle = s.color;
        g.fillText(s.text, s.x, s.y);
      }
      if (notice && !(notice.blink && Math.floor(notice.age * 5) % 2 === 1)) {
        f = notice.age / notice.life;
        g.globalAlpha = clamp(Math.min(f * 6, (1 - f) * 4), 0, 1);
        g.font = PS.font(76, 800);
        g.lineWidth = 8;
        g.strokeStyle = 'rgba(6,8,26,0.7)';
        g.strokeText(notice.text, W / 2, 470);
        g.fillStyle = notice.color;
        g.fillText(notice.text, W / 2, 470);
      }
      g.globalAlpha = 1;
      g.restore();
    }

    // ---- a player to watch ----

    // Would a ship at x be hit, going by what is falling now?
    function danger(x) {
      var k, b, s, t;
      for (k = 0; k < bombs.length; k++) {
        b = bombs[k];
        if (b.vy <= 0 || b.y > ship.y + 40) continue;
        t = (ship.y - b.y) / b.vy;
        if (t < 0.55 && Math.abs(b.x + b.vx * t - x) < 70) return true;
      }
      for (k = 0; k < saucers.length; k++) {
        s = saucers[k];
        if (s.y > ship.y - 200 && s.y < ship.y + 90 && Math.abs(s.x + s.vx * 0.25 - x) < s.r + 85) return true;
      }
      return false;
    }

    var hand = W / 2, handAt = 0;

    // Lines up under the lowest saucer it can reach, goes for a power-up that is coming down, and
    // steps aside from what is about to land on it. Its hand is neither steady nor quick: it
    // follows what it means to do a moment late, as a person's does.
    function auto() {
      var want = W / 2, wantY = 730, best = -1e9, k, s, worth;
      for (k = 0; k < saucers.length; k++) {
        s = saucers[k];
        if (s.y < 70 || s.y > ship.y - 90 || s.x < 30 || s.x > W - 30) continue;
        worth = s.y - 0.35 * Math.abs(s.x - ship.x);
        if (worth > best) {
          best = worth;
          want = s.x + s.vx * (ship.y - s.y) / BOLT_SPEED;
        }
      }
      if (mother && mother.x > 0 && mother.x < W && mother.y - 0.35 * Math.abs(mother.x - ship.x) > best) want = mother.x;
      for (k = 0; k < drops.length; k++) {
        if (drops[k].y > 400 && Math.abs(drops[k].x - ship.x) < 600) {
          want = drops[k].x;
          wantY = clamp(drops[k].y, SHIP_TOP, SHIP_BOTTOM);
        }
      }
      want = clamp(want + 34 * Math.sin(clock * 2.1) + 14 * Math.sin(clock * 5.3), SHIP_SIDE, W - SHIP_SIDE);

      if (ship.safe <= 0 && danger(want)) {
        // The nearest clear place to either side, the one closer to where the ship already is first.
        var side = ship.x >= want ? 1 : -1, found = false;
        for (k = 1; k <= 5 && !found; k++) {
          var one = want + side * k * 70, two = want - side * k * 70;
          if (one > SHIP_SIDE && one < W - SHIP_SIDE && !danger(one)) { want = one; found = true; }
          else if (two > SHIP_SIDE && two < W - SHIP_SIDE && !danger(two)) { want = two; found = true; }
        }
      }
      hand += (want - hand) * (1 - Math.exp(-Math.max(0, clock - handAt) / HAND_LAG));
      handAt = clock;
      return {
        px: hand,
        py: POINT_TOP + (wantY - SHIP_TOP) / (SHIP_BOTTOM - SHIP_TOP) * (POINT_BOTTOM - POINT_TOP),
        fire: true
      };
    }

    return round;
  }

  // ---- the card -----------------------------------------------------------------------------------

  function art(g, w, h, t) {
    var k, sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#060824');
    sky.addColorStop(1, '#231456');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);

    g.fillStyle = 'rgba(150,80,230,0.25)';
    disc(g, w * 0.16, h * 0.3, h * 0.5);
    g.fill();
    for (k = 0; k < 26; k++) {
      var near = k % 3 === 0;
      g.fillStyle = near ? '#ffffff' : '#8f9bd0';
      g.fillRect((k * 97.3 + 13) % w, (k * 53.7 + t * (near ? 34 : 12)) % h, near ? 4 : 3, near ? 9 : 3);
    }

    g.fillStyle = '#5a49a8';
    disc(g, w * 0.88, h * 0.2, h * 0.13);
    g.fill();
    g.save();
    g.translate(w * 0.88, h * 0.2);
    g.rotate(-0.34);
    g.scale(1, 0.25);
    g.beginPath();
    g.arc(0, 0, h * 0.23, 0, Math.PI);
    g.restore();
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(214,196,255,0.7)';
    g.stroke();

    var sx = w * 0.5 + w * 0.1 * Math.sin(t * 0.9), sy = h * 0.74;
    drawSaucer(g, 'bruiser', w * 0.7 + 8 * Math.sin(t * 0.7), h * 0.34 + 4 * Math.sin(t * 1.3), h * 0.2, t, false, 1);
    drawSaucer(g, 'scout', w * 0.27 + 12 * Math.sin(t * 1.1 + 1), h * 0.28 + 5 * Math.sin(t * 1.7), h * 0.15, t + 0.4, false, 1);
    drawSaucer(g, 'darter', w * 0.47 + 10 * Math.sin(t * 1.4 + 2), h * 0.16 + 3 * Math.sin(t * 2.1), h * 0.11, t + 0.8, false, 1);
    drawBomb(g, w * 0.3, h * 0.4 + (t * 40) % (h * 0.5), 0.6, t);
    for (k = 0; k < 2; k++) drawBolt(g, sx, sy - 44 - (t * 150 + k * h * 0.26) % (h * 0.52), 0.6);
    drawShip(g, sx, sy, 0.72, 0.5 * Math.cos(t * 0.9), t, 1, 1);
  }

  PS.registerGame({
    id: 'saucer-attack',
    title: 'Saucer Attack',
    blurb: 'Shoot down the saucers as they swoop, and dodge their bombs.',
    controls: 'Point to fly the ship, hold FIRE to shoot',
    keys: 'The mouse flies the ship, Space or the mouse button fires',
    action: 'Fire',
    art: art,
    play: play
  });
})(typeof window !== 'undefined' ? window : globalThis);
