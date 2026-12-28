// Gift Catch: presents fall out of a winter night and a sack on a sledge slides under them.
//
// Only where the player points across the screen matters (input.px): the sack eases towards it.
// A present caught scores, more for the big ones and the golden one, and more again for every
// five caught in a row. A present that reaches the snow costs a life. Lumps of coal fall among
// them and must be let fall: one in the sack costs a life too. Now and then a heart gives a life
// back, a green bauble widens the sack for a while and a blue one slows everything down.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};

  var W = 1600, H = 900, TAU = Math.PI * 2;
  var GROUND = 832;               // the snow: what gets this far was not caught
  var MOUTH = GROUND - 122;       // the top of the sack, where things go in
  var HALF = 100;                 // half the width of the sack's mouth
  var HALF_WIDE = 165;            // ... with the green bauble, for everything but coal
  var EDGE = 140;                 // nothing falls nearer the sides: a phone is awkward out there
  var MIN_X = 90, MAX_X = W - 90; // how far the sack goes
  var FOLLOW = 0.08;              // seconds the sack takes to close most of the way to the pointer
  var TOP_SPEED = 2000;           // units a second, however far away the pointer is
  var HAND_SPEED = 1400;          // what a player can be asked to cover between two presents
  var WIDE_SECS = 8, SLOW_SECS = 6, SLOW = 0.5;
  var STREAK_STEP = 5, MAX_MULT = 5;
  var MAX_FALL = 900;             // no faster, or a present could step over the sack in one frame
  var COAL_AFTER = 6;             // seconds of nothing but presents to begin with
  var MAX_BITS = 90, MAX_NOTES = 12, MAX_FALLEN = 12;

  // Presents by size, then the golden one.
  var SIZES = [{ s: 50, points: 10 }, { s: 66, points: 15 }, { s: 84, points: 25 }, { s: 72, points: 50 }];
  var GOLD = 3;
  var WRAP = [
    { box: '#3aa0ff', lid: '#74bdff', ribbon: '#ffe14d' },
    { box: '#35c46a', lid: '#66dc92', ribbon: '#ff4d5e' },
    { box: '#a865f0', lid: '#c594ff', ribbon: '#ffe14d' },
    { box: '#ff6fa8', lid: '#ff9cc4', ribbon: '#ffffff' },
    { box: '#ff9a3c', lid: '#ffb970', ribbon: '#2b6fff' },
    { box: '#22c7c0', lid: '#63e0da', ribbon: '#ffffff' },
    { box: '#f2f5ff', lid: '#ffffff', ribbon: '#ff4d5e' }
  ];
  var GOLD_WRAP = { box: '#ffc52e', lid: '#ffe07a', ribbon: '#e8344a' };
  var BAUBLE = { wide: '#2fd67b', slow: '#4db8ff' };
  // What a catch sounds like, one step up for each in a row.
  var SCALE = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568, 1760];

  function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
  function lerp(a, b, k) { return a + (b - a) * k; }
  // How much of the way something that eases with time constant `tau` gets in dt.
  function ease(dt, tau) { return 1 - Math.exp(-dt / tau); }

  // ---- the backdrop -----------------------------------------------------------------------------

  // Where the stars and the snowflakes are: the same every time, so it takes nothing from the
  // round's random numbers.
  var layout = (function () {
    var a = 20261224, stars = [], flakes = [], i;
    function next() { a = (a * 16807) % 2147483647; return a / 2147483647; }
    for (i = 0; i < 46; i++) stars.push({ x: next() * W, y: 14 + next() * 470, s: 2.5 + next() * 2.5, ph: next() * TAU, sp: 0.6 + next() * 1.8 });
    for (i = 0; i < 56; i++) flakes.push({ x: next() * W, y: next() * H, ph: next() * TAU, k: 0.7 + next() * 0.6, near: i % 2 === 0 });
    return { stars: stars, flakes: flakes };
  })();

  var FAR_TREES = [[90, 74], [215, 92], [520, 80], [705, 96], [1010, 78], [1235, 90], [1500, 84]];
  var MID_TREES = [[60, 150], [335, 120], [425, 146], [880, 132], [960, 110], [1185, 150], [1290, 118], [1560, 140]];
  var HOUSES = [[205, 0.8], [640, 1], [1425, 0.88]];

  function farHill(x) { return 596 + 46 * Math.sin(x * 0.0042 + 0.6) + 22 * Math.sin(x * 0.011 + 2.1); }
  function midHill(x) { return 704 + 36 * Math.sin(x * 0.0036 + 3.4) + 15 * Math.sin(x * 0.0093 + 0.4); }
  function snowLine(x) { return GROUND - 12 + 5 * Math.sin(x * 0.007 + 1); }
  function nearDrift(x) { return GROUND + 20 + 5 * Math.sin(x * 0.005 + 4); }
  function nearestDrift(x) { return GROUND + 52 + 7 * Math.sin(x * 0.004 + 2); }

  function hill(g, at, color) {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(-120, H + 60);
    for (var x = -120; x <= W + 120; x += 40) g.lineTo(x, at(x));
    g.lineTo(W + 120, H + 60);
    g.closePath();
    g.fill();
  }

  function oval(g, x, y, rx, ry) {
    g.save();
    g.translate(x, y);
    g.scale(Math.max(rx, 0.01), Math.max(ry, 0.01));
    g.beginPath();
    g.arc(0, 0, 1, 0, TAU);
    g.restore();
  }

  function pine(g, x, y, h, color, snow) {
    var i, top, bot, half;
    g.fillStyle = '#2b2030';
    g.fillRect(x - h * 0.05, y - h * 0.14, h * 0.1, h * 0.16);
    g.fillStyle = color;
    g.beginPath();
    for (i = 0; i < 3; i++) {
      top = y - h + i * h * 0.27; bot = top + h * 0.46; half = h * (0.14 + i * 0.07);
      g.moveTo(x, top); g.lineTo(x + half, bot); g.lineTo(x - half, bot); g.closePath();
    }
    g.fill();
    if (!snow) return;
    g.fillStyle = snow;
    g.beginPath();
    for (i = 0; i < 3; i++) {
      top = y - h + i * h * 0.27; half = h * (0.14 + i * 0.07) * 0.5;
      g.moveTo(x, top); g.lineTo(x + half, top + h * 0.23); g.lineTo(x + half * 0.3, top + h * 0.17);
      g.lineTo(x - half * 0.35, top + h * 0.24); g.lineTo(x - half, top + h * 0.23); g.closePath();
    }
    g.fill();
  }

  function house(g, x, y, s, now) {
    var w = 104 * s, h = 64 * s, k, ph;
    // Smoke from the chimney, rising and thinning.
    for (k = 0; k < 3; k++) {
      ph = (now * 0.22 + k / 3) % 1;
      g.fillStyle = 'rgba(220,230,255,' + (0.3 * (1 - ph)).toFixed(3) + ')';
      g.beginPath();
      g.arc(x + w * 0.26 + 10 * s * Math.sin(ph * 5 + k), y - h - 46 * s - ph * 80 * s, (7 + ph * 13) * s, 0, TAU);
      g.fill();
    }
    g.fillStyle = '#241c3d';
    g.fillRect(x + w * 0.2, y - h - 44 * s, 15 * s, 40 * s);
    g.fillStyle = '#eef3ff';
    g.fillRect(x + w * 0.2 - 3 * s, y - h - 49 * s, 21 * s, 8 * s);
    g.fillStyle = '#2f2550';
    g.fillRect(x - w / 2, y - h, w, h + 8);
    g.fillStyle = '#eef3ff';
    g.beginPath();
    g.moveTo(x - w / 2 - 12 * s, y - h + 6 * s); g.lineTo(x, y - h - 44 * s); g.lineTo(x + w / 2 + 12 * s, y - h + 6 * s);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255,214,107,0.22)';
    g.fillRect(x - w * 0.4 - 5 * s, y - h * 0.72 - 5 * s, 34 * s, 34 * s);
    g.fillRect(x + w * 0.12 - 5 * s, y - h * 0.72 - 5 * s, 34 * s, 34 * s);
    g.fillStyle = '#ffd66b';
    g.fillRect(x - w * 0.4, y - h * 0.72, 24 * s, 24 * s);
    g.fillRect(x + w * 0.12, y - h * 0.72, 24 * s, 24 * s);
  }

  function snowfall(g, now, near) {
    var list = layout.flakes, r = near ? 5 : 3, speed = near ? 95 : 48, i, f, x, y;
    g.fillStyle = near ? 'rgba(255,255,255,0.85)' : 'rgba(215,228,255,0.55)';
    g.beginPath();
    for (i = 0; i < list.length; i++) {
      f = list[i];
      if (f.near !== near) continue;
      y = (f.y + now * speed * f.k) % H;
      x = f.x + 34 * Math.sin(now * 0.7 * f.k + f.ph);
      g.moveTo(x + r, y);
      g.arc(x, y, r, 0, TAU);
    }
    g.fill();
  }

  // The night behind everything. `drift` is how far the sack is from the middle: what is far
  // away slides a little the other way, which gives the picture its depth.
  function backdrop(g, now, drift, paints) {
    var i, s, x;
    g.fillStyle = paints.sky;
    g.fillRect(-60, -60, W + 120, H + 120);

    g.fillStyle = '#fff6d8';
    g.beginPath();
    for (i = 0; i < layout.stars.length; i++) {
      s = layout.stars[i];
      var r = s.s * (0.65 + 0.35 * Math.sin(now * s.sp + s.ph));
      g.moveTo(s.x + r, s.y);
      g.arc(s.x, s.y, r, 0, TAU);
    }
    g.fill();

    g.fillStyle = paints.halo;
    g.beginPath(); g.arc(250, 190, 190, 0, TAU); g.fill();
    g.fillStyle = '#fff3c4';
    g.beginPath(); g.arc(250, 190, 64, 0, TAU); g.fill();
    g.fillStyle = 'rgba(214,190,130,0.5)';
    g.beginPath(); g.arc(228, 172, 15, 0, TAU); g.fill();
    g.beginPath(); g.arc(274, 206, 10, 0, TAU); g.fill();
    g.beginPath(); g.arc(246, 226, 7, 0, TAU); g.fill();

    g.save();
    g.translate(-drift * 0.02, 0);
    hill(g, farHill, '#2c3f7c');
    for (i = 0; i < FAR_TREES.length; i++) {
      x = FAR_TREES[i][0];
      pine(g, x, farHill(x) + 8, FAR_TREES[i][1], '#1b2a5e', null);
    }
    g.restore();

    snowfall(g, now, false);

    g.save();
    g.translate(-drift * 0.05, 0);
    hill(g, midHill, '#5873b4');
    for (i = 0; i < HOUSES.length; i++) {
      x = HOUSES[i][0];
      house(g, x, midHill(x) + 6, HOUSES[i][1], now + i);
    }
    for (i = 0; i < MID_TREES.length; i++) {
      x = MID_TREES[i][0];
      pine(g, x, midHill(x) + 10, MID_TREES[i][1], '#173f58', '#e6eeff');
    }
    g.restore();

    // The snow the sledge runs on is bright; nearer than that it lies in shadow, which also
    // leaves the line of small print along the bottom of the screen readable.
    hill(g, snowLine, '#e9f0ff');
    hill(g, nearDrift, '#7f95d2');
    hill(g, nearestDrift, '#5a70b4');
  }

  // ---- the things that fall ---------------------------------------------------------------------
  // Each is drawn about its own middle: the caller has moved and turned the canvas there.

  function gift(g, s, c, gold, now) {
    var h = s / 2, round = PS.roundRect;
    if (gold) {
      // Rays turning slowly about it: the one to go out of the way for.
      g.lineCap = 'round';
      g.lineWidth = Math.max(3, s * 0.07);
      g.strokeStyle = '#ffd84a';
      g.beginPath();
      for (var i = 0; i < 8; i++) {
        var a = now * 0.9 + i * TAU / 8, far = s * (1.02 + 0.06 * Math.sin(now * 6 + i));
        g.moveTo(Math.cos(a) * s * 0.84, Math.sin(a) * s * 0.84 - s * 0.05);
        g.lineTo(Math.cos(a) * far, Math.sin(a) * far - s * 0.05);
      }
      g.stroke();
    }
    round(g, -h, -h + s * 0.2, s, s * 0.8, s * 0.1);
    g.fillStyle = c.box;
    g.fill();
    g.fillStyle = 'rgba(10,16,50,0.2)';
    g.fillRect(h * 0.42, -h + s * 0.28, h * 0.5, s * 0.64);
    g.fillStyle = c.ribbon;
    g.fillRect(-s * 0.09, -h + s * 0.2, s * 0.18, s * 0.8);
    g.fillRect(-h, s * 0.04, s, s * 0.14);
    round(g, -h, -h + s * 0.2, s, s * 0.8, s * 0.1);
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(8,12,40,0.55)';
    g.stroke();
    round(g, -h - s * 0.06, -h, s * 1.12, s * 0.27, s * 0.08);
    g.fillStyle = c.lid;
    g.fill();
    g.stroke();
    g.fillStyle = c.ribbon;
    g.fillRect(-s * 0.09, -h, s * 0.18, s * 0.27);
    // The bow: two loops and a knot.
    g.beginPath();
    g.arc(-s * 0.17, -h - s * 0.08, s * 0.15, 0, TAU);
    g.arc(s * 0.17, -h - s * 0.08, s * 0.15, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(10,16,50,0.3)';
    g.beginPath();
    g.arc(-s * 0.17, -h - s * 0.08, s * 0.06, 0, TAU);
    g.arc(s * 0.17, -h - s * 0.08, s * 0.06, 0, TAU);
    g.fill();
    g.fillStyle = c.ribbon;
    g.beginPath(); g.arc(0, -h - s * 0.03, s * 0.09, 0, TAU); g.fill();
    if (gold) {
      g.fillStyle = '#fff';
      twinkle(g, -h * 0.9, -h * 0.6, s * 0.16 * (0.6 + 0.4 * Math.sin(now * 7)));
      twinkle(g, h * 0.95, h * 0.2, s * 0.13 * (0.6 + 0.4 * Math.sin(now * 7 + 2)));
    }
  }

  // A four-pointed glint.
  function twinkle(g, x, y, r) {
    g.beginPath();
    g.moveTo(x, y - r); g.lineTo(x + r * 0.28, y - r * 0.28); g.lineTo(x + r, y); g.lineTo(x + r * 0.28, y + r * 0.28);
    g.lineTo(x, y + r); g.lineTo(x - r * 0.28, y + r * 0.28); g.lineTo(x - r, y); g.lineTo(x - r * 0.28, y - r * 0.28);
    g.closePath();
    g.fill();
  }

  // Dark, spiky and cross: there must be no taking it for a present.
  var LUMP = [1, 0.66, 0.94, 0.6, 1.05, 0.7, 0.9, 0.62, 1, 0.68, 0.96, 0.64];
  function coal(g, r, now) {
    var i, a;
    g.fillStyle = 'rgba(255,84,40,' + (0.2 + 0.08 * Math.sin(now * 9)).toFixed(3) + ')';
    g.beginPath(); g.arc(0, 0, r * 1.5, 0, TAU); g.fill();
    g.beginPath();
    for (i = 0; i < LUMP.length; i++) {
      a = i / LUMP.length * TAU;
      g.lineTo(Math.cos(a) * r * 1.18 * LUMP[i], Math.sin(a) * r * 1.18 * LUMP[i]);
    }
    g.closePath();
    g.fillStyle = '#16161f';
    g.fill();
    g.lineJoin = 'round';
    g.lineWidth = 5;
    g.strokeStyle = '#ff6a3d';
    g.stroke();
    g.fillStyle = '#34343f';
    g.beginPath();
    g.moveTo(-r * 0.5, -r * 0.55); g.lineTo(r * 0.1, -r * 0.7); g.lineTo(-r * 0.15, -r * 0.3);
    g.closePath();
    g.fill();
    // Slanted, glowing eyes and a jagged mouth.
    g.fillStyle = '#ffb02e';
    g.beginPath();
    g.moveTo(-r * 0.56, -r * 0.24); g.lineTo(-r * 0.1, -r * 0.02); g.lineTo(-r * 0.5, r * 0.12);
    g.closePath();
    g.moveTo(r * 0.56, -r * 0.24); g.lineTo(r * 0.1, -r * 0.02); g.lineTo(r * 0.5, r * 0.12);
    g.closePath();
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = '#ffb02e';
    g.beginPath();
    g.moveTo(-r * 0.42, r * 0.5); g.lineTo(-r * 0.2, r * 0.36); g.lineTo(0, r * 0.52); g.lineTo(r * 0.2, r * 0.36); g.lineTo(r * 0.42, r * 0.5);
    g.stroke();
  }

  function heart(g, r, now) {
    var s = r * (1 + 0.08 * Math.sin(now * 7));
    g.fillStyle = 'rgba(255,110,150,0.25)';
    g.beginPath(); g.arc(0, 0, r * 1.5, 0, TAU); g.fill();
    g.beginPath();
    g.moveTo(0, s * 0.95);
    g.bezierCurveTo(-s * 1.6, -s * 0.1, -s * 0.75, -s * 1.2, 0, -s * 0.38);
    g.bezierCurveTo(s * 0.75, -s * 1.2, s * 1.6, -s * 0.1, 0, s * 0.95);
    g.closePath();
    g.fillStyle = '#ff4d6d';
    g.fill();
    g.lineJoin = 'round';
    g.lineWidth = 5;
    g.strokeStyle = '#fff';
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    oval(g, -s * 0.42, -s * 0.36, s * 0.2, s * 0.13);
    g.fill();
  }

  // The two helpers are tree baubles: green with arrows pointing apart widens the sack, blue with
  // a snowflake slows the fall.
  function bauble(g, r, kind, now) {
    var i, a;
    g.fillStyle = kind === 'wide' ? 'rgba(60,230,140,0.25)' : 'rgba(110,200,255,0.25)';
    g.beginPath(); g.arc(0, 0, r * (1.45 + 0.1 * Math.sin(now * 6)), 0, TAU); g.fill();
    g.fillStyle = '#ffd66b';
    g.fillRect(-r * 0.22, -r * 1.22, r * 0.44, r * 0.34);
    g.fillStyle = BAUBLE[kind];
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
    g.lineWidth = 5;
    g.strokeStyle = '#fff';
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.45)';
    oval(g, -r * 0.4, -r * 0.48, r * 0.26, r * 0.15);
    g.fill();
    g.fillStyle = '#fff';
    g.strokeStyle = '#fff';
    g.lineCap = 'round';
    if (kind === 'wide') {
      g.fillRect(-r * 0.3, -r * 0.09, r * 0.6, r * 0.18);
      g.beginPath();
      g.moveTo(-r * 0.72, 0); g.lineTo(-r * 0.28, -r * 0.36); g.lineTo(-r * 0.28, r * 0.36); g.closePath();
      g.moveTo(r * 0.72, 0); g.lineTo(r * 0.28, -r * 0.36); g.lineTo(r * 0.28, r * 0.36); g.closePath();
      g.fill();
    } else {
      g.beginPath();
      for (i = 0; i < 3; i++) {
        a = i * Math.PI / 3 + Math.PI / 6;
        g.moveTo(-Math.cos(a) * r * 0.6, -Math.sin(a) * r * 0.6);
        g.lineTo(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6);
      }
      g.stroke();
    }
  }

  function thing(g, it, now) {
    if (it.kind === 'gift') gift(g, it.s, it.c, it.size === GOLD, now);
    else if (it.kind === 'coal') coal(g, it.r, now);
    else if (it.kind === 'heart') heart(g, it.r, now);
    else bauble(g, it.r, it.kind, now);
  }

  // ---- the sack ---------------------------------------------------------------------------------

  // A fat red sack with a face, riding a little wooden sledge. `c`: x, y (the snow under its
  // middle), k (size), hw (half the mouth), squash (-1..1), lean (radians), mood ('ok', 'glad', 'sad', 'hurt'), lookX, lookY
  // (-1..1, where its eyes go) and stash (the wrappings of the last presents in, peeping out).
  function sack(g, c) {
    var hw = c.hw, i, round = PS.roundRect;
    g.save();
    g.translate(c.x, c.y);
    g.scale(c.k, c.k);
    g.fillStyle = 'rgba(40,60,130,0.3)';
    oval(g, 0, 4, hw + 46, 13);
    g.fill();
    g.rotate(c.lean);

    // The sledge: a runner curling up at both ends, two posts and a deck.
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 9;
    g.strokeStyle = '#6e4220';
    g.beginPath();
    g.moveTo(-hw - 42, -30);
    g.quadraticCurveTo(-hw - 46, -4, -hw - 16, -4);
    g.lineTo(hw + 16, -4);
    g.quadraticCurveTo(hw + 46, -4, hw + 42, -30);
    g.stroke();
    g.fillStyle = '#6e4220';
    g.fillRect(-hw * 0.72 - 5, -22, 10, 18);
    g.fillRect(hw * 0.72 - 5, -22, 10, 18);
    round(g, -hw - 16, -32, 2 * hw + 32, 14, 7);
    g.fillStyle = '#c2853f';
    g.fill();

    // The sack squashes down onto the deck when something lands in it.
    g.translate(0, -29);
    g.scale(1 + 0.1 * c.squash, 1 - 0.16 * c.squash);
    g.beginPath();
    g.moveTo(-hw * 0.84, 0);
    g.bezierCurveTo(-hw * 1.14, -18, -hw * 1.1, -70, -hw * 0.95, -93);
    g.lineTo(hw * 0.95, -93);
    g.bezierCurveTo(hw * 1.1, -70, hw * 1.14, -18, hw * 0.84, 0);
    g.closePath();
    g.fillStyle = '#d83848';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = '#8f1c2c';
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.14)';
    oval(g, -hw * 0.62, -52, hw * 0.16, 26);
    g.fill();
    g.fillStyle = 'rgba(110,16,34,0.35)';
    oval(g, hw * 0.74, -40, hw * 0.14, 30);
    g.fill();

    // The dark of the opening, what is already inside, then the fur around the top.
    g.fillStyle = '#4d0f1c';
    oval(g, 0, -93, hw * 0.95, 15);
    g.fill();
    for (i = 0; i < c.stash.length; i++) {
      var w = c.stash[i], at = (i - (c.stash.length - 1) / 2) * hw * 0.58;
      g.save();
      g.translate(at, -100);
      g.rotate((i - 1) * 0.22);
      g.fillStyle = w.box;
      g.fillRect(-22, -20, 44, 34);
      g.fillStyle = w.ribbon;
      g.fillRect(-5, -20, 10, 34);
      g.restore();
    }
    round(g, -hw * 0.95 - 12, -99, hw * 1.9 + 24, 28, 14);
    g.fillStyle = '#f7f9ff';
    g.fill();
    g.fillStyle = 'rgba(150,170,225,0.55)';
    g.fillRect(-hw * 0.95, -79, hw * 1.9, 5);

    // A patch, because it has been at this for years.
    g.save();
    g.translate(hw * 0.6, -24);
    g.rotate(0.2);
    g.fillStyle = '#3fae6a';
    g.fillRect(-13, -13, 26, 26);
    g.lineWidth = 3;
    g.strokeStyle = '#1f6e3e';
    g.strokeRect(-13, -13, 26, 26);
    g.restore();

    // The face.
    var ex = 33, ey = -50;
    g.lineWidth = 5;
    g.strokeStyle = '#3a0b14';
    if (c.mood === 'hurt') {
      g.beginPath();
      for (i = -1; i <= 1; i += 2) {
        g.moveTo(i * ex - 10, ey - 10); g.lineTo(i * ex + 10, ey + 10);
        g.moveTo(i * ex + 10, ey - 10); g.lineTo(i * ex - 10, ey + 10);
      }
      g.moveTo(-18, -22); g.lineTo(-9, -28); g.lineTo(0, -22); g.lineTo(9, -28); g.lineTo(18, -22);
      g.stroke();
    } else if (c.mood === 'glad') {
      g.beginPath();
      g.arc(-ex, ey + 4, 12, Math.PI * 1.1, Math.PI * 1.9);
      g.moveTo(ex - 11.4, ey + 0.3);
      g.arc(ex, ey + 4, 12, Math.PI * 1.1, Math.PI * 1.9);
      g.stroke();
      g.fillStyle = '#3a0b14';
      g.beginPath();
      g.arc(0, -32, 17, 0, Math.PI);
      g.closePath();
      g.fill();
    } else {
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(-ex, ey, 14, 0, TAU);
      g.arc(ex, ey, 14, 0, TAU);
      g.fill();
      // Sad, it looks at its feet and its mouth turns down.
      var sad = c.mood === 'sad', lx = sad ? 0 : c.lookX, ly = sad ? 1 : c.lookY;
      g.fillStyle = '#231022';
      g.beginPath();
      g.arc(-ex + lx * 6, ey + ly * 6, 7, 0, TAU);
      g.arc(ex + lx * 6, ey + ly * 6, 7, 0, TAU);
      g.fill();
      g.beginPath();
      if (sad) g.arc(0, -16, 15, Math.PI * 1.2, Math.PI * 1.8);
      else g.arc(0, -36, 15, Math.PI * 0.15, Math.PI * 0.85);
      g.stroke();
    }
    g.fillStyle = 'rgba(255,170,170,0.5)';
    oval(g, -ex - 22, ey + 22, 11, 7);
    g.fill();
    oval(g, ex + 22, ey + 22, 11, 7);
    g.fill();
    g.restore();
  }

  // ---- a round ----------------------------------------------------------------------------------

  function play(env) {
    var random = env.random, sound = env.sound, buzz = env.buzz;
    var maxLives = env.pick(5, 4, 3);
    // The round climbs from its first numbers to its last over RAMP seconds, then keeps creeping
    // up, so that nobody plays for ever.
    var RAMP = env.pick(150, 110, 80);
    var FALL_0 = env.pick(150, 200, 250), FALL_1 = env.pick(330, 470, 600);     // units a second
    var GAP_0 = env.pick(1.7, 1.3, 1.05), GAP_1 = env.pick(0.85, 0.55, 0.42);   // seconds between two things
    var COAL_0 = env.pick(0.1, 0.16, 0.2), COAL_1 = env.pick(0.2, 0.27, 0.33);  // how many are coal
    // How much of the time between two presents the player needs to get from one to the next.
    var HURRY_0 = env.pick(0.3, 0.42, 0.55), HURRY_1 = env.pick(0.6, 0.85, 1.05);

    var t = 0;
    var cx = W / 2, lean = 0, half = HALF;
    var things = [], fallen = [], bits = [], notes = [], stash = [];
    var streak = 0, wideLeft = 0, slowLeft = 0, slowK = 1;
    var spawnIn = 0.7, lastX = W / 2, lastWasCoal = false;
    var heartIn = 0, powerIn = 0;
    var squashAge = 9, glad = 0, sad = 0, hurt = 0, shake = 0, flash = 0;
    var aim = W / 2, autoX = W / 2;                       // the demo's hand
    var paints = { on: null, sky: null, halo: null };

    function between(lo, hi) { return lo + (hi - lo) * random(); }
    function progress() { return Math.min(1, t / RAMP); }
    function overtime() { return 1 + Math.max(0, t - RAMP) / 150; }
    function fallSpeed() { return Math.min(MAX_FALL, lerp(FALL_0, FALL_1, progress()) * overtime()); }
    function gap() { return Math.max(0.25, lerp(GAP_0, GAP_1, progress()) / overtime()); }
    function multiplier() { return Math.min(MAX_MULT, 1 + Math.floor(streak / STREAK_STEP)); }

    heartIn = between(18, 28);
    powerIn = between(12, 20);

    function note(x, y, text, color, size) {
      notes.push({ x: clamp(x, 90, W - 90), y: y, text: text, color: color, size: size || 46, age: 0 });
      if (notes.length > MAX_NOTES) notes.shift();
    }

    // kind 0: a glint that flies and falls; 1: a puff that swells and fades.
    function bit(kind, x, y, vx, vy, life, size, color) {
      bits.push({ kind: kind, x: x, y: y, vx: vx, vy: vy, life: life, size: size, color: color, age: 0 });
      if (bits.length > MAX_BITS) bits.shift();
    }

    function sparkle(x, y, color, n) {
      for (var i = 0; i < n; i++) {
        var a = -Math.PI * (0.1 + 0.8 * random()), v = between(180, 460);
        bit(0, x + between(-20, 20), y, Math.cos(a) * v, Math.sin(a) * v, between(0.5, 0.85), between(12, 20), i % 3 === 0 ? '#fff' : color);
      }
    }

    function puff(x, y, color, n, up) {
      for (var i = 0; i < n; i++) {
        bit(1, x + between(-26, 26), y + between(-8, 4), between(-120, 120), -between(20, up), between(0.4, 0.75), between(9, 17), color);
      }
    }

    // A new thing at the top. With no `x` it falls where the round's rules put it; with no `size`
    // a present is of any size. (The tests drop what they want where they want it.)
    function drop(kind, x, size) {
      var r, c = null;
      if (kind === 'gift') {
        if (size === undefined) {
          var roll = random();
          size = roll < 0.08 ? GOLD : (roll < 0.45 ? 0 : (roll < 0.78 ? 1 : 2));
        }
        c = size === GOLD ? GOLD_WRAP : WRAP[Math.floor(random() * WRAP.length) % WRAP.length];
        r = SIZES[size].s / 2;
      } else {
        size = -1;
        r = 34;
      }
      if (x === undefined) {
        if (kind === 'coal' && random() < 0.55) {
          // Beside where the last present is coming down: near enough to be in the way, far
          // enough that standing under the present is safe. On the side that has the room: one
          // side always has, and coal sent back in off the edge could land on the present.
          var side = random() < 0.5 ? -1 : 1, away = between(140, 270);
          if (lastX + side * away < EDGE || lastX + side * away > W - EDGE) side = -side;
          x = lastX + side * away;
        } else {
          var hurry = lerp(HURRY_0, HURRY_1, progress());
          var reach = clamp(HAND_SPEED * gap() * hurry, 260, W);
          x = lastX + between(-reach, reach);
        }
        // Off the side comes back in, rather than piling up along the edge.
        if (x < EDGE) x = 2 * EDGE - x;
        if (x > W - EDGE) x = 2 * (W - EDGE) - x;
      }
      x = clamp(x, EDGE, W - EDGE);
      if (kind !== 'coal') lastX = x;
      lastWasCoal = kind === 'coal';
      var it = {
        kind: kind, size: size, c: c, r: r, s: r * 2,
        x: x, x0: x, y: -70, vy: fallSpeed() * between(0.92, 1.08),
        age: 0, ph: between(0, TAU), w: between(1.4, 2.6), amp: between(6, 30), tilt: between(0.12, 0.32), rot: 0
      };
      things.push(it);
      return it;
    }

    function next() {
      var kind = null;
      if (heartIn <= 0) {
        heartIn = between(18, 28) + env.pick(0, 4, 8);
        if (round.lives < maxLives) kind = 'heart';
      }
      if (!kind && powerIn <= 0) {
        powerIn = between(16, 26);
        kind = random() < 0.5 ? 'wide' : 'slow';
        // Not the one that is already at work.
        if (kind === 'wide' && wideLeft > 0) kind = 'slow';
        else if (kind === 'slow' && slowLeft > 0) kind = 'wide';
      }
      if (!kind && t > COAL_AFTER && !lastWasCoal && random() < lerp(COAL_0, COAL_1, progress())) kind = 'coal';
      drop(kind || 'gift');
    }

    function lose() {
      streak = 0;
      round.lives = Math.max(0, round.lives - 1);
      if (round.lives <= 0) round.over = true;
    }

    function caught(it) {
      var top = MOUTH - 20;
      squashAge = 0;
      if (it.kind === 'coal') {
        lose();
        hurt = 0.8;
        shake = 1;
        flash = 1;
        puff(it.x, top, 'rgba(60,60,75,0.9)', 10, 260);
        note(it.x, top - 30, 'Ouch!', '#ff8a7a', 54);
        sound.noise(0.35, 0.3);
        sound.tone(170, 0.35, 'sawtooth', 0.22, 0, 60);
        buzz(1);
        return;
      }
      glad = 0.45;
      sad = 0;
      if (it.kind === 'gift') {
        var before = multiplier();
        streak++;
        var mult = multiplier(), gold = it.size === GOLD;
        var points = SIZES[it.size].points * mult;
        round.score += points;
        stash.push(it.c);
        if (stash.length > 3) stash.shift();
        sparkle(it.x, top, gold ? '#ffd84a' : it.c.box, gold ? 14 : 8);
        note(it.x, top - 30, '+' + points, gold ? '#ffd84a' : '#ffffff', gold ? 60 : 46);
        var f = SCALE[Math.min(streak, SCALE.length) - 1];
        sound.tone(f, 0.12, 'triangle', 0.22);
        if (gold) sound.tone(f * 2, 0.25, 'sine', 0.16, 0.07);
        if (mult > before) {
          note(cx, top - 100, 'Streak x' + mult + '!', '#ffcf66', 58);
          sound.tone(784, 0.1, 'square', 0.1, 0.1);
          sound.tone(1047, 0.16, 'square', 0.1, 0.2);
        }
        buzz(gold ? 0.6 : 0.35);
      } else if (it.kind === 'heart') {
        if (round.lives < maxLives) {
          round.lives++;
          note(it.x, top - 30, '+1 life', '#ff7d95', 52);
        } else {
          // Nothing to mend: it is worth a few points instead.
          round.score += 25;
          note(it.x, top - 30, '+25', '#ff7d95', 46);
        }
        sparkle(it.x, top, '#ff7d95', 12);
        sound.tone(660, 0.12, 'sine', 0.25);
        sound.tone(880, 0.22, 'sine', 0.25, 0.1);
        buzz(0.5);
      } else {
        if (it.kind === 'wide') wideLeft = WIDE_SECS; else slowLeft = SLOW_SECS;
        sparkle(it.x, top, BAUBLE[it.kind], 12);
        note(it.x, top - 30, it.kind === 'wide' ? 'Wide!' : 'Slow!', BAUBLE[it.kind], 54);
        if (it.kind === 'wide') {
          sound.tone(392, 0.1, 'triangle', 0.22);
          sound.tone(523, 0.1, 'triangle', 0.22, 0.09);
          sound.tone(659, 0.2, 'triangle', 0.22, 0.18);
        } else {
          sound.tone(990, 0.5, 'sine', 0.2, 0, 330);
        }
        buzz(0.5);
      }
    }

    function landed(it) {
      fallen.push({ it: it, x: it.x, rot: it.rot + (it.x < cx ? -0.35 : 0.35), age: 0 });
      if (fallen.length > MAX_FALLEN) fallen.shift();
      if (it.kind === 'gift') {
        lose();
        sad = 0.7;
        glad = 0;
        shake = Math.max(shake, 0.3);
        puff(it.x, GROUND - 8, 'rgba(255,255,255,0.95)', 10, 220);
        note(it.x, GROUND - 90, 'Lost!', '#ff9a9a', 44);
        sound.tone(120, 0.2, 'sine', 0.32, 0, 55);
        sound.noise(0.14, 0.12);
        buzz(0.7);
      } else if (it.kind === 'coal') {
        puff(it.x, GROUND - 8, 'rgba(200,210,235,0.8)', 5, 140);
        sound.noise(0.06, 0.05);
      } else {
        puff(it.x, GROUND - 8, 'rgba(255,255,255,0.8)', 4, 120);
      }
    }

    // Where `it` will be across the screen in `secs`.
    function landing(it, secs) {
      return clamp(it.x0 + it.amp * Math.sin(it.ph + it.w * (it.age + Math.max(0, secs))), EDGE - 40, W - EDGE + 40);
    }

    // Where a decent player would point: under the lowest thing worth having that can still be
    // got to, shifted aside if a lump of coal is about to come down there. The hand is a little
    // slow and never quite still, so it is beaten in the end, as a person is.
    function think(dt) {
      var i, it, secs, x, want = null, soonest = 1e9, hopeless = null, hopelessIn = 1e9;
      for (i = 0; i < things.length; i++) {
        it = things[i];
        if (it.kind === 'coal' || it.y > MOUTH + 20) continue;
        secs = Math.max(0, (MOUTH - it.y) / Math.max(40, it.vy * slowK));
        x = landing(it, secs);
        if (Math.abs(x - cx) > HAND_SPEED * secs + half) {
          if (secs < hopelessIn) { hopelessIn = secs; hopeless = x; }
        } else if (secs < soonest) {
          soonest = secs; want = x;
        }
      }
      if (want === null) want = hopeless === null ? W / 2 : hopeless;
      for (i = 0; i < things.length; i++) {
        it = things[i];
        if (it.kind !== 'coal' || it.y > MOUTH + 40) continue;
        secs = Math.max(0, (MOUTH - it.y) / Math.max(40, it.vy * slowK));
        if (secs > 0.6) continue;
        x = landing(it, secs);
        var room = half + 34;
        if (Math.abs(want - x) < room) {
          var side = want >= x ? 1 : -1;
          if (x + side * room > MAX_X || x + side * room < MIN_X) side = -side;
          want = x + side * room;
        }
      }
      aim += (want - aim) * ease(dt, 0.14);
      autoX = clamp(aim + 20 * Math.sin(t * 2.3) + 10 * Math.sin(t * 5.3 + 1), 0, W);
    }

    function update(dt, input) {
      var i, it, k;
      if (round.over || !(dt > 0)) return;
      t += dt;

      var px = typeof input.px === 'number' && isFinite(input.px) ? input.px : cx;
      var step = clamp((clamp(px, MIN_X, MAX_X) - cx) * ease(dt, FOLLOW), -TOP_SPEED * dt, TOP_SPEED * dt);
      cx += step;
      lean += (clamp(step / dt / 1500, -1, 1) * 0.13 - lean) * ease(dt, 0.1);

      wideLeft = Math.max(0, wideLeft - dt);
      slowLeft = Math.max(0, slowLeft - dt);
      half += ((wideLeft > 0 ? HALF_WIDE : HALF) - half) * ease(dt, 0.12);
      slowK += ((slowLeft > 0 ? SLOW : 1) - slowK) * ease(dt, 0.25);

      // Slowed, the things come no thicker than before: the clock they are sent by slows too.
      heartIn -= dt;
      powerIn -= dt;
      spawnIn -= dt * slowK;
      if (spawnIn <= 0) {
        next();
        spawnIn += gap();
      }

      for (i = things.length - 1; i >= 0; i--) {
        it = things[i];
        it.age += dt;
        it.y += it.vy * slowK * dt;
        it.x = clamp(it.x0 + it.amp * Math.sin(it.ph + it.w * it.age), EDGE - 40, W - EDGE + 40);
        it.rot = it.tilt * Math.sin(it.ph * 1.7 + it.w * 1.3 * it.age);
        var off = Math.abs(it.x - cx), taken;
        // Presents are taken generously, coal only when it really goes in: by the sack's own
        // width even while the green bauble has it wide, which is there to help, not to catch
        // more coal. However far coal falls in one frame on a slow screen, it is looked at once
        // on its way past the mouth.
        if (it.kind === 'coal') taken = it.y >= MOUTH && it.y <= MOUTH + Math.max(35, it.vy * slowK * dt) && off <= HALF - 5;
        else taken = it.y >= MOUTH - 15 && it.y <= MOUTH + 50 && off <= half + it.r * 0.6;
        if (taken) {
          things.splice(i, 1);
          caught(it);
        } else if (it.y + it.r * 0.6 >= GROUND) {
          things.splice(i, 1);
          landed(it);
        }
        if (round.over) break;
      }

      squashAge += dt;
      glad = Math.max(0, glad - dt);
      sad = Math.max(0, sad - dt);
      hurt = Math.max(0, hurt - dt);
      shake = Math.max(0, shake - dt * 2.4);
      flash = Math.max(0, flash - dt * 2.6);
      for (i = bits.length - 1; i >= 0; i--) {
        k = bits[i];
        k.age += dt;
        if (k.age >= k.life) { bits.splice(i, 1); continue; }
        k.x += k.vx * dt;
        k.y += k.vy * dt;
        if (k.kind === 0) k.vy += 900 * dt; else { k.vx *= 1 - Math.min(1, 2.5 * dt); k.vy *= 1 - Math.min(1, 2.5 * dt); }
      }
      for (i = notes.length - 1; i >= 0; i--) {
        k = notes[i];
        k.age += dt;
        if (k.age >= 1.1) { notes.splice(i, 1); continue; }
        k.y -= 95 * dt * (1 - k.age / 1.1);
      }
      for (i = fallen.length - 1; i >= 0; i--) {
        fallen[i].age += dt;
        if (fallen[i].age >= 1) fallen.splice(i, 1);
      }
      think(dt);
    }

    function draw(g, now) {
      var i, it, k, a;
      // update() is not called once the round is over, so nothing that was passing is left
      // half done behind "Game over": no shake, no red, no sparks, the words either whole or
      // gone, and what fell lying in the snow.
      var live = !round.over;
      if (paints.on !== g) {
        paints.on = g;
        paints.sky = g.createLinearGradient(0, 0, 0, 720);
        paints.sky.addColorStop(0, '#060a26');
        paints.sky.addColorStop(0.6, '#182a66');
        paints.sky.addColorStop(1, '#4a4a94');
        paints.halo = g.createRadialGradient(250, 190, 50, 250, 190, 190);
        paints.halo.addColorStop(0, 'rgba(255,240,190,0.35)');
        paints.halo.addColorStop(1, 'rgba(255,240,190,0)');
      }
      g.save();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (live && shake > 0) g.translate(Math.sin(t * 83) * 16 * shake, Math.sin(t * 67 + 1) * 11 * shake);
      backdrop(g, now, cx - W / 2, paints);

      // What was not caught sinks into the snow.
      for (i = 0; i < fallen.length; i++) {
        k = fallen[i];
        g.save();
        g.globalAlpha = live ? clamp(1 - k.age, 0, 1) : 1;
        g.translate(k.x, GROUND - k.it.r * 0.5 + (live ? k.age * 26 : 0));
        g.rotate(k.rot);
        thing(g, k.it, now);
        g.restore();
      }
      g.globalAlpha = 1;

      // A shadow on the snow under each thing says where it is coming down; red under coal.
      for (i = 0; i < things.length; i++) {
        it = things[i];
        a = clamp(it.y / GROUND, 0, 1);
        g.fillStyle = (it.kind === 'coal' ? 'rgba(230,70,40,' : 'rgba(50,70,140,') + (0.08 + 0.26 * a).toFixed(3) + ')';
        oval(g, it.x, GROUND - 6, it.r * (0.5 + 0.7 * a), 5 + 6 * a);
        g.fill();
      }
      for (i = 0; i < things.length; i++) {
        it = things[i];
        g.save();
        g.translate(it.x, it.y);
        g.rotate(it.rot);
        thing(g, it, now);
        g.restore();
      }

      // The sack looks at whatever is nearest to dropping in.
      var lookX = 0, lookY = -0.4, low = -1e9;
      for (i = 0; i < things.length; i++) {
        it = things[i];
        if (it.y > low && it.y < MOUTH) {
          low = it.y;
          var dx = it.x - cx, dy = it.y - (MOUTH + 70), d = Math.sqrt(dx * dx + dy * dy) || 1;
          lookX = dx / d; lookY = dy / d;
        }
      }
      sack(g, {
        x: cx, y: GROUND, k: 1, hw: half, lean: lean,
        squash: live ? Math.exp(-6 * squashAge) * Math.cos(squashAge * 20) : 0,
        mood: hurt > 0 ? 'hurt' : (glad > 0 ? 'glad' : (sad > 0 ? 'sad' : 'ok')),
        lookX: lookX, lookY: lookY, stash: stash
      });

      // How long the helpers have left, under the sledge.
      if (wideLeft > 0) {
        g.fillStyle = BAUBLE.wide;
        g.fillRect(cx - 90 * wideLeft / WIDE_SECS, GROUND + 9, 180 * wideLeft / WIDE_SECS, 8);
      }
      if (slowLeft > 0) {
        g.fillStyle = BAUBLE.slow;
        g.fillRect(cx - 90 * slowLeft / SLOW_SECS, GROUND + (wideLeft > 0 ? 21 : 9), 180 * slowLeft / SLOW_SECS, 8);
      }

      for (i = 0; live && i < bits.length; i++) {
        k = bits[i];
        a = 1 - k.age / k.life;
        g.globalAlpha = clamp(a * 1.4, 0, 1);
        g.fillStyle = k.color;
        if (k.kind === 0) {
          twinkle(g, k.x, k.y, k.size * (0.5 + 0.5 * a));
        } else {
          g.beginPath();
          g.arc(k.x, k.y, k.size * (1 + 1.6 * (1 - a)), 0, TAU);
          g.fill();
        }
      }
      g.globalAlpha = 1;

      snowfall(g, now, true);

      g.lineJoin = 'round';
      for (i = 0; i < notes.length; i++) {
        k = notes[i];
        if (!live && k.age > 0.7) continue;
        // It pops up a little too big, settles, and fades as it goes.
        var grow = live ? 1 + 0.35 * Math.max(0, 1 - k.age / 0.15) : 1;
        g.globalAlpha = clamp((1.1 - k.age) / 0.4, 0, 1);
        g.font = PS.font(Math.round(k.size * grow), 800);
        g.lineWidth = 8;
        g.strokeStyle = 'rgba(6,10,38,0.85)';
        g.strokeText(k.text, k.x, k.y);
        g.fillStyle = k.color;
        g.fillText(k.text, k.x, k.y);
      }
      g.globalAlpha = 1;

      if (slowK < 0.98) {
        g.fillStyle = 'rgba(120,195,255,' + (0.22 * (1 - slowK)).toFixed(3) + ')';
        g.fillRect(-60, -60, W + 120, H + 120);
      }
      if (live && flash > 0) {
        g.fillStyle = 'rgba(255,50,50,' + (0.3 * flash).toFixed(3) + ')';
        g.fillRect(-60, -60, W + 120, H + 120);
      }
      g.restore();
    }

    var round = {
      score: 0, lives: maxLives, over: false,
      update: update,
      draw: draw,
      status: function () { return multiplier() > 1 ? 'Streak x' + multiplier() : ''; },
      auto: function () { return { px: autoX, py: 620, fire: false }; },
      // What is in the air, and a way to put something there: for the tests.
      things: things,
      drop: drop
    };
    return round;
  }

  // ---- the card ---------------------------------------------------------------------------------

  var cardSky = { on: null, h: 0, paint: null };
  var CARD_STARS = [[0.08, 0.2], [0.2, 0.42], [0.33, 0.12], [0.47, 0.34], [0.6, 0.1], [0.7, 0.4], [0.86, 0.14], [0.94, 0.36]];

  function art(g, w, h, t) {
    var i, u = h / 190;
    if (cardSky.on !== g || cardSky.h !== h) {
      cardSky.on = g; cardSky.h = h;
      cardSky.paint = g.createLinearGradient(0, 0, 0, h);
      cardSky.paint.addColorStop(0, '#070b2a');
      cardSky.paint.addColorStop(1, '#3d4a9a');
    }
    g.save();
    g.fillStyle = cardSky.paint;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff6d8';
    g.beginPath();
    for (i = 0; i < CARD_STARS.length; i++) {
      var r = (2 + 1.2 * Math.sin(t * 2 + i * 1.7)) * u;
      g.moveTo(CARD_STARS[i][0] * w + r, CARD_STARS[i][1] * h);
      g.arc(CARD_STARS[i][0] * w, CARD_STARS[i][1] * h, r, 0, TAU);
    }
    g.fill();
    g.fillStyle = '#5873b4';
    g.beginPath();
    g.moveTo(0, h); g.lineTo(0, h * 0.76); g.quadraticCurveTo(w * 0.3, h * 0.56, w * 0.62, h * 0.74); g.quadraticCurveTo(w * 0.85, h * 0.84, w, h * 0.7); g.lineTo(w, h);
    g.closePath();
    g.fill();
    pine(g, w * 0.1, h * 0.76, 62 * u, '#173f58', '#e6eeff');
    pine(g, w * 0.92, h * 0.8, 52 * u, '#173f58', '#e6eeff');
    g.fillStyle = '#e9f0ff';
    g.beginPath();
    g.moveTo(0, h); g.lineTo(0, h * 0.88); g.quadraticCurveTo(w * 0.5, h * 0.8, w, h * 0.9); g.lineTo(w, h);
    g.closePath();
    g.fill();

    // Three presents and a lump of coal on their way down, and the sack sliding under them.
    var falling = [[0.16, 0.32, 46, 0, 0], [0.44, 0.2, 54, 3, 1.3], [0.7, 0.38, 40, 1, 2.6]];
    g.lineCap = 'round';
    for (i = 0; i < falling.length; i++) {
      var f = falling[i], x = f[0] * w, y = f[1] * h + 6 * u * Math.sin(t * 1.6 + f[4]), s = f[2] * u;
      g.strokeStyle = 'rgba(255,255,255,0.3)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x - s * 0.3, y - s * 1.05); g.lineTo(x - s * 0.3, y - s * 1.45);
      g.moveTo(x + s * 0.3, y - s * 0.95); g.lineTo(x + s * 0.3, y - s * 1.3);
      g.stroke();
      g.save();
      g.translate(x, y);
      g.rotate(0.2 * Math.sin(t * 1.2 + f[4]));
      gift(g, s, f[3] === GOLD ? GOLD_WRAP : WRAP[f[3]], f[3] === GOLD, t);
      g.restore();
    }
    g.save();
    g.translate(w * 0.88, h * 0.24 + 5 * u * Math.sin(t * 1.4 + 4));
    g.rotate(0.3 * Math.sin(t + 1));
    coal(g, 15 * u, t);
    g.restore();
    var slide = Math.sin(t * 0.9);
    sack(g, {
      x: w * (0.5 + 0.1 * slide), y: h * 0.93, k: 0.62 * u, hw: HALF, lean: 0.06 * Math.cos(t * 0.9),
      squash: 0.25 * Math.sin(t * 3), mood: 'ok', lookX: -0.5 * slide, lookY: -0.8, stash: [WRAP[2], WRAP[1]]
    });
    g.restore();
  }

  PS.registerGame({
    id: 'gift-catch',
    title: 'Gift Catch',
    blurb: 'Catch the falling presents in your sack. Let the coal drop!',
    controls: 'Turn the phone left and right to slide the sack under the presents',
    keys: 'Move the mouse left and right to slide the sack under the presents',
    art: art,
    duo: 'split',
    play: play
  });
})(typeof window !== 'undefined' ? window : globalThis);
