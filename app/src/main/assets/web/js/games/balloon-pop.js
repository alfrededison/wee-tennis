// Balloon Pop: a shooting gallery at a fairground. Balloons float up from behind the stalls and
// the player throws darts at them before they get away over the top. The crosshair follows the
// pointer both ways, so this is the game that shows what pointing with the phone can do.
//
// A phone's pointer shakes a little, so a dart is forgiving: it pops the balloon whose centre is
// nearest the crosshair within a wide reach (wider on Easy), and the crosshair shows what a dart
// thrown now would hit. Birds and the dark spiky balloons are not to be hit: those have no such
// reach, the crosshair has to be on them, and it turns red when it is.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var W = 1600, H = 900, TAU = Math.PI * 2;

  var REPEAT = 0.33;              // seconds between darts with the button held
  var HOLD = 0.5;                 // ... and how long it has to be down to count as held: a slow tap is one dart
  var QUICK = 0.15;               // the least between two presses
  var AIM_EASE = 0.07;            // time constant of the crosshair going to the pointer
  var HAND_BELOW = 650;           // the demo's hand waits until a balloon is well clear of the stalls
  var GUST = 210;                 // above this the wind takes a balloon: it is soon gone from under the score
  var SLOW_FOR = 5.5;             // seconds a clock balloon slows everything
  var SLOW_RATE = 0.42;
  var BIRD_REACH = 38;
  var MAX_MULT = 5, PER_MULT = 4; // every four pops in a row are worth one more times the points

  // The ordinary balloons: the big slow ones are worth least.
  var SIZES = [
    { r: 64, speed: 86, value: 10 },
    { r: 50, speed: 110, value: 20 },
    { r: 38, speed: 138, value: 30 }
  ];
  var COLOURS = [
    { fill: '#ff4b5c', dark: '#d42d45', edge: '#8f1730' },
    { fill: '#ff9838', dark: '#e0701a', edge: '#96440a' },
    { fill: '#3fd06f', dark: '#23a650', edge: '#12662f' },
    { fill: '#a565ff', dark: '#7c3fe0', edge: '#48208f' },
    { fill: '#ff72b6', dark: '#e0448f', edge: '#8f1f58' },
    { fill: '#1fc9bd', dark: '#0f9e96', edge: '#07605c' }
  ];
  var SPECIAL = {
    gold: { fill: '#ffd53d', dark: '#f0a81c', edge: '#9a6200' },
    heart: { fill: '#fff1f5', dark: '#f3c3d2', edge: '#b9607f' },
    clock: { fill: '#eef6ff', dark: '#bcd6f2', edge: '#3f6ea6' },
    storm: { fill: '#4a4560', dark: '#2f2b40', edge: '#17141f' }
  };
  var CONFETTI = ['#ff4b5c', '#ffd53d', '#3fd06f', '#a565ff', '#ffffff', '#1fc9bd'];
  var TENTS = ['#e8443a', '#f6a623', '#2f9e8f', '#e8443a', '#f6a623'];
  var CREAM = '#fff4dc';
  var INK = 'rgba(16,26,66,0.8)';

  function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
  function dist(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }
  function multOf(streak) { return Math.min(MAX_MULT, 1 + Math.floor(streak / PER_MULT)); }

  // ---- shapes -----------------------------------------------------------------------------------

  // The path of an oval (old browsers have no g.ellipse).
  function oval(g, x, y, rx, ry) {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    g.beginPath();
    g.arc(0, 0, 1, 0, TAU);
    g.restore();
  }

  function disc(g, x, y, r) {
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  }

  function star(g, x, y, outer, inner, points, turn) {
    g.beginPath();
    for (var i = 0; i < points * 2; i++) {
      var a = turn + i * Math.PI / points, d = i % 2 ? inner : outer;
      if (i === 0) g.moveTo(x + Math.sin(a) * d, y - Math.cos(a) * d);
      else g.lineTo(x + Math.sin(a) * d, y - Math.cos(a) * d);
    }
    g.closePath();
  }

  function heart(g, x, y, s) {
    g.beginPath();
    g.moveTo(x, y + s * 0.9);
    g.bezierCurveTo(x - s * 1.35, y + s * 0.1, x - s * 0.75, y - s * 1.0, x, y - s * 0.3);
    g.bezierCurveTo(x + s * 0.75, y - s * 1.0, x + s * 1.35, y + s * 0.1, x, y + s * 0.9);
    g.closePath();
  }

  // A balloon of half-width r, its body's centre at x, y. `t` moves its string and what is on it;
  // `lit` rings the one a dart would pop.
  function drawBalloon(g, x, y, r, tilt, kind, col, t, phase, lit) {
    var ry = r * 1.2, i, a;
    g.save();
    g.translate(x, y);
    g.rotate(tilt);
    g.lineCap = 'round';
    g.lineJoin = 'round';

    var sway = Math.sin(t * 2.3 + phase) * r * 0.3;
    g.strokeStyle = 'rgba(52,66,104,0.85)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, ry + r * 0.18);
    g.bezierCurveTo(sway, ry + r * 0.7, -sway, ry + r * 1.2, sway * 0.5, ry + r * 1.75);
    g.stroke();

    if (kind === 'storm') {
      // Spikes all round, breathing a little: nothing friendly has those.
      g.fillStyle = col.edge;
      for (i = 0; i < 12; i++) {
        a = i * TAU / 12 + 0.26;
        var reach = 1.26 + 0.05 * Math.sin(t * 6 + i * 1.7);
        g.beginPath();
        g.moveTo(Math.cos(a - 0.17) * r, Math.sin(a - 0.17) * ry);
        g.lineTo(Math.cos(a) * r * reach, Math.sin(a) * ry * reach);
        g.lineTo(Math.cos(a + 0.17) * r, Math.sin(a + 0.17) * ry);
        g.closePath();
        g.fill();
      }
    }

    if (lit) {
      oval(g, 0, 0, r + 11, ry + 11);
      g.strokeStyle = 'rgba(255,255,255,0.9)';
      g.lineWidth = 6;
      g.stroke();
    }

    // The body: a darker rim low on the right, the colour, a shine high on the left.
    oval(g, 0, 0, r, ry);
    g.fillStyle = col.dark;
    g.fill();
    oval(g, -r * 0.07, -ry * 0.07, r * 0.9, ry * 0.9);
    g.fillStyle = col.fill;
    g.fill();
    oval(g, 0, 0, r, ry);
    g.strokeStyle = col.edge;
    g.lineWidth = 4;
    g.stroke();
    g.fillStyle = col.dark;
    g.beginPath();
    g.moveTo(0, ry - 2);
    g.lineTo(-r * 0.15, ry + r * 0.2);
    g.lineTo(r * 0.15, ry + r * 0.2);
    g.closePath();
    g.fill();
    g.stroke();

    if (kind === 'gold') {
      star(g, 0, r * 0.05, r * 0.5, r * 0.22, 5, Math.sin(t * 2 + phase) * 0.2);
      g.fillStyle = '#fffbe0';
      g.fill();
      g.strokeStyle = col.edge;
      g.lineWidth = 3;
      g.stroke();
      // It glitters, so that it is seen for what it is from across the room.
      g.fillStyle = '#ffffff';
      for (i = 0; i < 3; i++) {
        a = t * 1.4 + phase + i * TAU / 3;
        var tw = 0.5 + 0.5 * Math.sin(t * 7 + i * 2.1);
        star(g, Math.cos(a) * r * 1.25, Math.sin(a) * ry * 1.15, r * 0.24 * tw + 3, r * 0.07 * tw + 1, 4, 0);
        g.fill();
      }
    } else if (kind === 'heart') {
      heart(g, 0, r * 0.02, r * 0.5);
      g.fillStyle = '#ff3d5e';
      g.fill();
      g.strokeStyle = '#b3193a';
      g.lineWidth = 3;
      g.stroke();
    } else if (kind === 'clock') {
      g.fillStyle = '#ffffff';
      disc(g, 0, 0, r * 0.56);
      g.strokeStyle = '#2d5d9c';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(0, 0, r * 0.56, 0, TAU);
      g.stroke();
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(Math.sin(t * 2.4) * r * 0.42, -Math.cos(t * 2.4) * r * 0.42);
      g.moveTo(0, 0);
      g.lineTo(Math.sin(t * 0.4 + 1) * r * 0.28, -Math.cos(t * 0.4 + 1) * r * 0.28);
      g.stroke();
    } else if (kind === 'storm') {
      // Two glowing eyes under a scowl, and a jagged mouth.
      g.fillStyle = '#ffe45c';
      disc(g, -r * 0.34, -r * 0.12, r * 0.19);
      disc(g, r * 0.34, -r * 0.12, r * 0.19);
      g.fillStyle = col.fill;
      g.beginPath();
      g.moveTo(-r * 0.66, -r * 0.5); g.lineTo(-r * 0.06, -r * 0.16); g.lineTo(-r * 0.06, -r * 0.5);
      g.closePath();
      g.fill();
      g.beginPath();
      g.moveTo(r * 0.66, -r * 0.5); g.lineTo(r * 0.06, -r * 0.16); g.lineTo(r * 0.06, -r * 0.5);
      g.closePath();
      g.fill();
      g.strokeStyle = '#ff5468';
      g.lineWidth = Math.max(4, r * 0.1);
      g.beginPath();
      g.moveTo(-r * 0.66, -r * 0.5); g.lineTo(-r * 0.06, -r * 0.16);
      g.moveTo(r * 0.66, -r * 0.5); g.lineTo(r * 0.06, -r * 0.16);
      g.stroke();
      g.strokeStyle = '#ffe45c';
      g.lineWidth = Math.max(3, r * 0.08);
      g.beginPath();
      g.moveTo(-r * 0.4, r * 0.56);
      g.lineTo(-r * 0.2, r * 0.38); g.lineTo(0, r * 0.56); g.lineTo(r * 0.2, r * 0.38); g.lineTo(r * 0.4, r * 0.56);
      g.stroke();
    }

    if (kind !== 'storm') {
      g.save();
      g.translate(-r * 0.42, -ry * 0.48);
      g.rotate(0.6);
      oval(g, 0, 0, r * 0.13, r * 0.27);
      g.restore();
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.fill();
    }
    g.restore();
  }

  // A bird flying towards +x (dir 1) or -x (dir -1); `flap` is the wing's angle going round.
  function drawBird(g, x, y, dir, flap, hurt) {
    var w = Math.sin(flap);
    g.save();
    g.translate(x, y);
    g.scale(dir, 1);
    if (hurt) g.rotate(-0.5);
    g.fillStyle = '#1e2540';
    g.beginPath();
    g.moveTo(-28, -4); g.lineTo(-64, -18); g.lineTo(-58, 10);
    g.closePath();
    g.fill();
    oval(g, 0, 0, 38, 25);
    g.fillStyle = '#2c3560';
    g.fill();
    oval(g, 5, 10, 25, 12);
    g.fillStyle = '#dfe6fb';
    g.fill();
    g.fillStyle = '#2c3560';
    disc(g, 30, -14, 18);
    g.fillStyle = '#ffa62b';
    g.beginPath();
    g.moveTo(45, -19); g.lineTo(67, -11); g.lineTo(45, -4);
    g.closePath();
    g.fill();
    g.fillStyle = '#ffffff';
    disc(g, 35, -18, 7);
    g.fillStyle = '#10131f';
    disc(g, 37, -18, 3.2);
    g.fillStyle = '#4a59a0';
    g.beginPath();
    g.moveTo(16, -6);
    g.quadraticCurveTo(4, -10 - 42 * w, -30, -6 - 64 * w);
    g.quadraticCurveTo(-24, -4 - 20 * w, -22, -2);
    g.closePath();
    g.fill();
    g.restore();
  }

  // A dart pointing along `turn`.
  function drawDart(g, x, y, turn) {
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.lineCap = 'round';
    g.strokeStyle = '#f7f3e6';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(-24, 0); g.lineTo(12, 0);
    g.stroke();
    g.fillStyle = '#aab3c5';
    g.beginPath();
    g.moveTo(12, -4); g.lineTo(32, 0); g.lineTo(12, 4);
    g.closePath();
    g.fill();
    g.fillStyle = '#ff4b5c';
    g.beginPath();
    g.moveTo(-22, 0); g.lineTo(-40, -12); g.lineTo(-30, 0); g.lineTo(-40, 12);
    g.closePath();
    g.fill();
    g.restore();
  }

  // What a dart thrown now would do: 0 nothing, 1 pop a balloon, 2 hit what must not be hit.
  function drawCrosshair(g, x, y, state, kick, t) {
    var r = (state === 1 ? 30 + 2.5 * Math.sin(t * 9) : 36) + kick * 14, pass, i;
    var col = state === 1 ? '#ffe45c' : (state === 2 ? '#ff5468' : '#ffffff');
    g.save();
    g.translate(x, y);
    g.lineCap = 'round';
    for (pass = 0; pass < 2; pass++) {
      g.strokeStyle = pass ? col : INK;
      g.lineWidth = pass ? 5 : 11;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      for (i = 0; i < 4; i++) {
        var cs = Math.cos(i * Math.PI / 2), sn = Math.sin(i * Math.PI / 2);
        var from = state === 1 ? r - 14 : r - 8, to = state === 1 ? r + 8 : r + 16;
        g.moveTo(cs * from, sn * from);
        g.lineTo(cs * to, sn * to);
      }
      if (state === 2) {
        g.moveTo(-r * 0.45, -r * 0.45); g.lineTo(r * 0.45, r * 0.45);
        g.moveTo(r * 0.45, -r * 0.45); g.lineTo(-r * 0.45, r * 0.45);
      }
      g.stroke();
    }
    if (state !== 2) {
      g.fillStyle = INK;
      disc(g, 0, 0, 8);
      g.fillStyle = col;
      disc(g, 0, 0, 5);
    }
    g.restore();
  }

  // ---- the fairground ---------------------------------------------------------------------------

  function cloud(g, x, y, s) {
    g.beginPath();
    g.moveTo(x - 28 * s, y + 6 * s); g.arc(x - 62 * s, y + 6 * s, 34 * s, 0, TAU);
    g.moveTo(x + 26 * s, y - 16 * s); g.arc(x - 20 * s, y - 16 * s, 46 * s, 0, TAU);
    g.moveTo(x + 74 * s, y - 4 * s); g.arc(x + 34 * s, y - 4 * s, 40 * s, 0, TAU);
    g.moveTo(x + 106 * s, y + 10 * s); g.arc(x + 78 * s, y + 10 * s, 28 * s, 0, TAU);
    g.rect(x - 62 * s, y + 4 * s, 140 * s, 34 * s);
    g.fill();
  }

  // Clouds drift at two distances; each goes round and comes back in from the left.
  var CLOUDS = [
    { x: 150, y: 250, s: 0.7, v: 5, far: true }, { x: 760, y: 330, s: 0.55, v: 4, far: true },
    { x: 1350, y: 215, s: 0.8, v: 6, far: true },
    { x: 420, y: 150, s: 1.25, v: 13, far: false }, { x: 1120, y: 420, s: 1.05, v: 11, far: false },
    { x: 1750, y: 120, s: 1.4, v: 15, far: false }
  ];
  function clouds(g, now, far) {
    g.fillStyle = far ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.92)';
    for (var i = 0; i < CLOUDS.length; i++) {
      var c = CLOUDS[i];
      if (c.far !== far) continue;
      var span = W + 500, x = (c.x + now * c.v) % span;
      cloud(g, x - 250, c.y, c.s);
    }
  }

  // A Ferris wheel far off, pale with the distance, turning slowly.
  var CABINS = ['#f2a3ad', '#f6cf96', '#a9dfb4', '#c7b6f2'];
  function wheel(g, x, y, R, turn) {
    var i, a;
    g.lineCap = 'round';
    g.strokeStyle = '#86a9d8';
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(x, y); g.lineTo(x - R * 0.45, y + R * 1.4);
    g.moveTo(x, y); g.lineTo(x + R * 0.45, y + R * 1.4);
    g.stroke();
    g.lineWidth = 7;
    g.beginPath();
    g.arc(x, y, R, 0, TAU);
    g.stroke();
    g.lineWidth = 3;
    g.beginPath();
    g.arc(x, y, R * 0.78, 0, TAU);
    for (i = 0; i < 12; i++) {
      a = turn + i * TAU / 12;
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R);
    }
    g.stroke();
    for (i = 0; i < 12; i++) {
      a = turn + i * TAU / 12;
      g.fillStyle = CABINS[i % CABINS.length];
      PS.roundRect(g, x + Math.cos(a) * R - 15, y + Math.sin(a) * R, 30, 24, 7);
      g.fill();
    }
    g.fillStyle = '#86a9d8';
    disc(g, x, y, 17);
  }

  var TREES = [
    { x: 110, y: 728, r: 44 }, { x: 545, y: 706, r: 38 }, { x: 640, y: 722, r: 50 },
    { x: 1010, y: 716, r: 42 }, { x: 1500, y: 712, r: 48 }
  ];

  function backdrop(g, now) {
    var sky = g.createLinearGradient(0, 0, 0, 800);
    sky.addColorStop(0, '#2f9bf0');
    sky.addColorStop(0.6, '#8fd2fb');
    sky.addColorStop(1, '#d6f2ff');
    g.fillStyle = sky;
    g.fillRect(-40, -40, W + 80, H + 80);

    g.fillStyle = 'rgba(255,246,190,0.22)';
    disc(g, 190, 165, 150);
    g.fillStyle = 'rgba(255,246,190,0.35)';
    disc(g, 190, 165, 110);
    g.fillStyle = '#fff6c4';
    disc(g, 190, 165, 76);

    clouds(g, now, true);

    // Far hills, a big top on one of them, and the wheel standing behind the nearer ones.
    g.fillStyle = '#a9dfb6';
    g.beginPath();
    g.moveTo(-40, 720);
    g.quadraticCurveTo(300, 590, 700, 700);
    g.quadraticCurveTo(1150, 610, 1640, 690);
    g.lineTo(1640, 900); g.lineTo(-40, 900);
    g.closePath();
    g.fill();

    g.fillStyle = '#f7d2d6';
    g.beginPath();
    g.moveTo(232, 700); g.lineTo(250, 648); g.lineTo(340, 596); g.lineTo(430, 648); g.lineTo(448, 700);
    g.closePath();
    g.fill();
    g.fillStyle = '#fff5ee';
    g.beginPath();
    g.moveTo(340, 596); g.lineTo(304, 648); g.lineTo(376, 648);
    g.closePath();
    g.fill();
    g.fillRect(292, 648, 30, 52);
    g.fillRect(358, 648, 30, 52);
    g.strokeStyle = '#d98a96';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(340, 596); g.lineTo(340, 566);
    g.stroke();
    g.fillStyle = '#ff7f8f';
    g.beginPath();
    g.moveTo(340, 566); g.lineTo(368 + Math.sin(now * 3) * 3, 574); g.lineTo(340, 584);
    g.closePath();
    g.fill();

    wheel(g, 1255, 505, 205, now * 0.12);

    g.fillStyle = '#74c987';
    g.beginPath();
    g.moveTo(-40, 790);
    g.quadraticCurveTo(420, 690, 860, 770);
    g.quadraticCurveTo(1260, 700, 1640, 760);
    g.lineTo(1640, 900); g.lineTo(-40, 900);
    g.closePath();
    g.fill();

    // A few trees on the near hill, their feet behind the stalls.
    for (var i = 0; i < TREES.length; i++) {
      var tree = TREES[i];
      g.fillStyle = '#8a6248';
      g.fillRect(tree.x - 6, tree.y, 12, 70);
      g.fillStyle = '#3f9a5b';
      disc(g, tree.x, tree.y - 8, tree.r);
      g.fillStyle = '#56b673';
      disc(g, tree.x - tree.r * 0.2, tree.y - 8 - tree.r * 0.22, tree.r * 0.68);
    }

    clouds(g, now, false);
  }

  var FLAGS = ['#ff4b5c', '#ffd53d', '#3fd06f', '#a565ff', '#1fc9bd'];

  // The row of stalls along the bottom, which the balloons come up from behind, and the bunting
  // strung over them.
  function stalls(g, now) {
    var i, k, left, mid, u;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    // The dark counter the stalls stand on: the page's small print is read over it.
    g.fillStyle = '#3a2440';
    g.fillRect(-40, 838, W + 80, 110);

    for (i = 0; i <= 5; i++) {
      g.fillStyle = '#8a6248';
      g.fillRect(i * 320 - 6, 716, 12, 130);
      g.fillStyle = '#ffd53d';
      disc(g, i * 320, 714, 10);
    }

    for (i = 0; i < 5; i++) {
      left = i * 320;
      mid = left + 160;
      for (k = 0; k < 6; k++) {
        g.fillStyle = k % 2 ? CREAM : TENTS[i];
        g.beginPath();
        g.moveTo(mid, 766);
        g.lineTo(left + 6 + k * 308 / 6, 842);
        g.lineTo(left + 6 + (k + 1) * 308 / 6 + 1, 842);
        g.closePath();
        g.fill();
      }
      g.strokeStyle = 'rgba(70,24,56,0.55)';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(left + 6, 842); g.lineTo(mid, 766); g.lineTo(left + 314, 842);
      g.stroke();
      for (k = 0; k < 12; k++) {
        g.fillStyle = k % 2 ? TENTS[i] : CREAM;
        g.beginPath();
        g.arc(left + 6 + (k + 0.5) * 308 / 12, 841, 308 / 24, 0, Math.PI);
        g.fill();
      }
      g.strokeStyle = '#8a6248';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(mid, 768); g.lineTo(mid, 730);
      g.stroke();
      g.fillStyle = '#ffd53d';
      g.beginPath();
      g.moveTo(mid, 728); g.lineTo(mid + 36 + Math.sin(now * 4 + i) * 4, 739); g.lineTo(mid, 752);
      g.closePath();
      g.fill();
    }

    // Bunting from pole to pole, stirring in the breeze.
    for (i = 0; i < 5; i++) {
      left = i * 320;
      g.strokeStyle = 'rgba(70,50,60,0.8)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(left, 714);
      g.quadraticCurveTo(left + 160, 714 + 76, left + 320, 714);
      g.stroke();
      for (k = 0; k < 7; k++) {
        u = (k + 0.5) / 7;
        var fx = left + 320 * u, fy = 714 + 152 * u * (1 - u);
        var flutter = Math.sin(now * 3.2 + i * 1.3 + k * 0.9) * 5;
        g.fillStyle = FLAGS[(i * 2 + k) % FLAGS.length];
        g.beginPath();
        g.moveTo(fx - 15, fy - 1); g.lineTo(fx + 15, fy - 1); g.lineTo(fx + flutter, fy + 34);
        g.closePath();
        g.fill();
      }
    }
  }

  // How high the stalls stand at x, as stalls() draws them: the tents' slopes, down to the counter
  // between them. A balloon whose centre has come up over this can be hit.
  function stallTop(x) {
    var u = Math.abs((x % 320 + 320) % 320 - 160);
    return Math.min(838, 766 + u * 76 / 154);
  }

  // ---- a round ----------------------------------------------------------------------------------

  function play(env) {
    var rand = env.random;
    function rnd(a, b) { return a + (b - a) * rand(); }

    var maxLives = env.pick(6, 5, 4);
    var pad = env.pick(62, 46, 32);               // how far past a balloon's edge a dart still pops it
    var speedK = env.pick(0.7, 1, 1.22);
    var gapStart = env.pick(2.6, 1.75, 1.3), gapEnd = env.pick(1.4, 0.8, 0.56);
    var stormShare = env.pick(0.07, 0.11, 0.15);
    var birdGap = env.pick(17, 12, 9);

    var balloons = [], birds = [], bits = [], strings = [], floats = [], darts = [], rings = [];
    var time = 0, nextSpawn = 0.6, nextBird = Math.max(12, birdGap * rnd(0.9, 1.4));
    var cx = W / 2, cy = H / 2, aimed = null;
    var streak = 0, cool = 0, sincePress = 0, slow = 0, rate = 1, shake = 0, hurt = 0, kick = 0, buzzWait = 0, trail = null;
    var drawnAt = -1;                             // draw()'s clock at the last picture of a round that is over
    var seen = { spawned: 0, popped: 0, wasted: 0, escaped: 0, blunders: 0 };
    // The demo's hand: where it points, what it is after, and how long it rests after a throw.
    var hand = { x: W / 2, y: 520, target: null, ox: 0, oy: 0, rest: 0.5 };

    function isBad(o) { return o.kind === 'storm' || o.kind === 'bird'; }
    function reachOf(o) { return o.kind === 'bird' ? BIRD_REACH : (o.kind === 'storm' ? o.r * 0.95 : o.r + pad); }

    // What a dart thrown at x, y hits: of the things it reaches, the one whose centre is nearest.
    function targetAt(x, y) {
      var best = null, bestD = Infinity, i, o, d;
      for (i = 0; i < balloons.length; i++) {
        o = balloons[i];
        if (o.y > stallTop(o.x)) continue;      // still behind the stalls
        d = dist(x, y, o.x, o.y);
        if (d <= reachOf(o) && d < bestD) { best = o; bestD = d; }
      }
      for (i = 0; i < birds.length; i++) {
        o = birds[i];
        if (o.hurt) continue;
        d = dist(x, y, o.x, o.y);
        if (d <= BIRD_REACH && d < bestD) { best = o; bestD = d; }
      }
      return best;
    }

    function buzz(power) {
      if (buzzWait > 0 && power < 0.9) return;
      buzzWait = 0.2;
      env.buzz(power);
    }

    // A word that floats up from x, y: never off the sides, nor over the top edge.
    function say(x, y, text, col, size, vy) {
      floats.push({ x: clamp(x, 120, W - 120), y: Math.max(y, 160), vy: vy || -80, text: text, col: col, size: size || 46, life: 0, max: 1 });
      if (floats.length > 14) floats.shift();
    }

    function burst(x, y, r, col, n, confetti) {
      var i, a, sp;
      for (i = 0; i < n; i++) {
        a = rnd(0, TAU);
        sp = rnd(160, 520);
        bits.push({
          x: x + Math.cos(a) * r * 0.5, y: y + Math.sin(a) * r * 0.6, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 140,
          turn: rnd(0, TAU), spin: rnd(-12, 12), size: rnd(14, 25) * r / 50, col: col, life: 0, max: rnd(0.45, 0.8), paper: false
        });
      }
      for (i = 0; i < confetti; i++) {
        a = rnd(0, TAU);
        sp = rnd(120, 420);
        bits.push({
          x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 220,
          turn: rnd(0, TAU), spin: rnd(-9, 9), size: rnd(9, 14), col: CONFETTI[Math.floor(rand() * CONFETTI.length) % CONFETTI.length],
          life: 0, max: rnd(0.9, 1.5), paper: true
        });
      }
      while (bits.length > 150) bits.shift();
    }

    function ring(x, y, r, col) {
      rings.push({ x: x, y: y, r: r, col: col, life: 0 });
      if (rings.length > 8) rings.shift();
    }

    function loseLife() {
      round.lives = Math.max(0, round.lives - 1);
      if (round.lives <= 0) round.over = true;
    }

    // ---- what comes up ----

    function speedNow() { return speedK * (1 + 0.45 * Math.min(1, time / 120) + Math.max(0, time - 120) / 420); }
    function gapNow() {
      if (time < 10) return Math.max(gapStart, 1.7);            // a gentle start, whatever the level
      return (gapStart + (gapEnd - gapStart) * Math.min(1, time / 120)) / (1 + Math.max(0, time - 120) / 240);
    }

    function addBalloon(kind, r, speed, value, x, lower, col, wobble) {
      balloons.push({
        kind: kind, r: r, value: value, col: col, x: x, baseX: x, y: H + r * 1.3 + 10 + (lower || 0),
        vy: speed * speedNow(), amp: wobble.amp, freq: wobble.freq, phase: wobble.phase, age: 0, tilt: 0, gone: false
      });
      seen.spawned++;
    }

    function wobble() { return { amp: rnd(12, 32), freq: rnd(1.2, 2.2), phase: rnd(0, TAU) }; }
    function colour() { return COLOURS[Math.floor(rand() * COLOURS.length) % COLOURS.length]; }

    // Somewhere along the stalls with no balloon just risen beside it.
    function lane(lo, hi) {
      var x = rnd(lo, hi), tries, i, clear;
      for (tries = 0; tries < 8; tries++) {
        clear = true;
        for (i = 0; i < balloons.length; i++) {
          if (balloons[i].y > H - 300 && Math.abs(balloons[i].baseX - x) < 180) { clear = false; break; }
        }
        if (clear) break;
        x = rnd(lo, hi);
      }
      return x;
    }

    function count(kind) {
      var n = 0;
      for (var i = 0; i < balloons.length; i++) if (balloons[i].kind === kind) n++;
      return n;
    }

    function spawn() {
      if (balloons.length >= 26) return;
      var p = rand(), size, s, x, w, i;
      // The first seconds are plain balloons only; what is special, and what is nasty, comes later.
      var pStorm = time > 10 && count('storm') < 2 ? stormShare : 0;
      var pGold = time > 8 ? 0.06 : 0;
      var pHeart = time > 20 ? (round.lives < maxLives ? 0.05 : 0.012) : 0;
      var pClock = time > 25 && slow <= 0 && count('clock') === 0 ? 0.035 : 0;
      var pTrio = time > 14 ? Math.min(0.2, 0.07 + time / 900) : 0;
      if ((p -= pStorm) < 0) {
        addBalloon('storm', 52, 92 * rnd(0.9, 1.1), 0, lane(150, W - 150), 0, SPECIAL.storm, wobble());
      } else if ((p -= pGold) < 0) {
        addBalloon('gold', 40, 150, 100, lane(150, W - 150), 0, SPECIAL.gold, wobble());
      } else if ((p -= pHeart) < 0) {
        addBalloon('heart', 46, 104, 20, lane(180, W - 180), 0, SPECIAL.heart, wobble());
      } else if ((p -= pClock) < 0) {
        addBalloon('clock', 46, 104, 20, lane(180, W - 180), 0, SPECIAL.clock, wobble());
      } else if ((p -= pTrio) < 0) {
        // Three together, swaying as one.
        x = lane(240, W - 240);
        w = wobble();
        s = SIZES[1].speed * rnd(0.92, 1.05);
        for (i = 0; i < 3; i++) {
          addBalloon('plain', SIZES[1].r, s, SIZES[1].value, x + (i - 1) * 84, i === 1 ? 0 : 96, colour(), w);
        }
      } else {
        // More of the small quick ones as the round goes on.
        s = rand();
        var big = Math.max(0.2, 0.42 - time / 500), small = time < 8 ? 0 : Math.min(0.42, 0.2 + time / 400);
        size = SIZES[s < big ? 0 : (s > 1 - small ? 2 : 1)];
        addBalloon('plain', size.r, size.speed * rnd(0.92, 1.08), size.value, lane(130, W - 130), 0, colour(), wobble());
      }
    }

    function addBird() {
      var dir = rand() < 0.5 ? 1 : -1;
      birds.push({
        kind: 'bird', dir: dir, x: dir > 0 ? -80 : W + 80, baseY: rnd(210, 600), y: 0,
        vx: dir * rnd(170, 240) * (1 + 0.3 * Math.min(1, time / 120)), vy: 0, age: rnd(0, 6), hurt: false
      });
      birds[birds.length - 1].y = birds[birds.length - 1].baseY;
    }

    // ---- darts ----

    function pop(b) {
      b.gone = true;
      balloons.splice(balloons.indexOf(b), 1);
      streak++;
      seen.popped++;
      var mult = multOf(streak), value = b.value, col = '#ffffff';
      // A balloon caught at the very top has its words written lower, one under the other as ever.
      var wordY = Math.max(b.y, 260);
      if (b.kind === 'heart') {
        if (round.lives < maxLives) {
          round.lives++;
          say(b.x, wordY + 30, 'Extra life', '#ff7f9d', 44, -60);
        } else {
          value = 60;                           // nothing to mend: points instead
        }
        env.sound.tone(660, 0.12, 'sine', 0.2, 0.05);
        env.sound.tone(990, 0.2, 'sine', 0.2, 0.17);
      } else if (b.kind === 'clock') {
        slow = SLOW_FOR;
        say(b.x, wordY + 30, 'Slow time', '#bfe3ff', 44, -60);
        env.sound.tone(520, 0.3, 'sine', 0.2, 0.05, 260);
      } else if (b.kind === 'gold') {
        col = '#ffe45c';
        env.sound.tone(880, 0.1, 'triangle', 0.2, 0.05);
        env.sound.tone(1175, 0.1, 'triangle', 0.2, 0.13);
        env.sound.tone(1568, 0.22, 'triangle', 0.2, 0.21);
      }
      var points = value * mult;
      round.score += points;
      say(b.x, wordY - b.r * 0.6, '+' + points, col, b.kind === 'gold' ? 64 : 50);
      if (mult > multOf(streak - 1)) {
        say(b.x, wordY - b.r * 0.6 - 60, 'Streak x' + mult, '#ffe45c', 50, -100);
        env.sound.tone(784, 0.09, 'square', 0.1, 0.08);
        env.sound.tone(1047, 0.16, 'square', 0.1, 0.17);
      }
      burst(b.x, b.y, b.r, b.col.fill, 9, b.kind === 'gold' ? 14 : 6);
      ring(b.x, b.y, b.r, '#ffffff');
      strings.push({ x: b.x, y: b.y + b.r * 1.4, vx: rnd(-40, 40), vy: -60, turn: rnd(-0.4, 0.4), spin: rnd(-3, 3), len: b.r * 1.5, life: 0 });
      if (strings.length > 10) strings.shift();
      // The pop is brighter the longer the streak.
      var pitch = 480 + 45 * Math.min(streak - 1, 14);
      env.sound.noise(0.06, 0.24);
      env.sound.tone(pitch, 0.1, 'triangle', 0.22, 0, pitch * 1.5);
      buzz(0.4);
    }

    function blunder(x, y, text) {
      seen.blunders++;
      streak = 0;
      shake = 0.38;
      hurt = 1;
      say(x, y - 70, text, '#ff8795', 46);
      env.sound.tone(150, 0.32, 'sawtooth', 0.26, 0, 70);
      env.sound.noise(0.18, 0.2);
      buzz(1);
      loseLife();
    }

    function shoot() {
      cool = REPEAT;
      kick = 1;
      hand.rest = rnd(0.18, 0.36);
      var hit = targetAt(cx, cy), x = hit ? hit.x : cx, y = hit ? hit.y : cy;
      trail = { x0: W / 2 + (x - W / 2) * 0.4, y0: H - 40, x1: x, y1: y, life: 0 };
      if (!hit) {
        // A wasted dart: it falls away, and the streak with it.
        seen.wasted++;
        if (streak >= PER_MULT) say(cx, cy - 50, 'Streak lost', '#d6e2ff', 40);
        streak = 0;
        darts.push({ x: cx, y: cy, vx: rnd(-60, 60), vy: -120, turn: -Math.PI / 2, spin: rnd(-7, 7), life: 0 });
        if (darts.length > 8) darts.shift();
        ring(cx, cy, 16, '#d6e2ff');
        env.sound.tone(220, 0.06, 'sine', 0.07, 0, 150);
      } else if (hit.kind === 'bird') {
        hit.hurt = true;
        hit.vx *= 2.2;
        hit.vy = -330;
        burst(hit.x, hit.y, 40, '#4a59a0', 8, 0);
        env.sound.tone(760, 0.2, 'sawtooth', 0.16, 0, 320);
        blunder(hit.x, hit.y, 'Not the bird');
      } else if (hit.kind === 'storm') {
        hit.gone = true;
        balloons.splice(balloons.indexOf(hit), 1);
        burst(hit.x, hit.y, hit.r, hit.col.fill, 12, 0);
        ring(hit.x, hit.y, hit.r, '#ffe45c');
        blunder(hit.x, hit.y, 'Not that one');
      } else {
        pop(hit);
      }
    }

    // ---- the demo's hand ----

    // The balloon that will be gone first, of those in sight.
    function mostUrgent() {
      var best = null, bestT = Infinity, i, b, t;
      for (i = 0; i < balloons.length; i++) {
        b = balloons[i];
        if (b.kind === 'storm' || b.y > HAND_BELOW) continue;
        t = (b.y + b.r * 1.3) / b.vy;
        if (t < bestT) { best = b; bestT = t; }
      }
      return best;
    }

    // Whether a dart at x, y stays `margin` clear of everything that must not be hit.
    function clearOfBad(x, y, margin) {
      var i;
      for (i = 0; i < balloons.length; i++) {
        if (balloons[i].kind === 'storm' && dist(x, y, balloons[i].x, balloons[i].y) < reachOf(balloons[i]) + margin) return false;
      }
      for (i = 0; i < birds.length; i++) {
        if (!birds[i].hurt && dist(x, y, birds[i].x, birds[i].y) < BIRD_REACH + margin + 20) return false;
      }
      return true;
    }

    function moveHand(dt) {
      var t = hand.target, ax, ay, i, o, d, need, dx, dy, step;
      hand.rest -= dt;
      if (t && (t.gone || t.y < -t.r)) t = hand.target = null;
      if (!t && hand.rest <= 0) {
        t = hand.target = mostUrgent();
        if (t) {
          // Nobody hits the very middle: the hand settles a little off it.
          var off = rnd(0, 0.3) * reachOf(t), a = rnd(0, TAU);
          hand.ox = Math.cos(a) * off;
          hand.oy = Math.sin(a) * off;
        }
      }
      if (t) {
        ax = t.x + hand.ox;
        ay = t.y + hand.oy - t.vy * rate * 0.08;       // a touch ahead of it
        // Lean away from anything nasty beside it, as far as the balloon's reach allows.
        for (i = 0; i < balloons.length + birds.length; i++) {
          o = i < balloons.length ? balloons[i] : birds[i - balloons.length];
          if (!isBad(o) || o.hurt) continue;
          d = dist(ax, ay, o.x, o.y);
          need = reachOf(o) + 60;
          if (d < need && d > 0.001) {
            ax += (ax - o.x) / d * (need - d);
            ay += (ay - o.y) / d * (need - d);
          }
        }
        d = dist(ax, ay, t.x, t.y);
        need = reachOf(t) * 0.7;
        if (d > need) {
          ax = t.x + (ax - t.x) / d * need;
          ay = t.y + (ay - t.y) / d * need;
        }
      } else {
        ax = W / 2 + 220 * Math.sin(time * 0.7);
        ay = 520 + 70 * Math.sin(time * 1.1);
      }
      if (hand.rest > 0) return;
      dx = (ax - hand.x) * (1 - Math.exp(-dt / 0.1));
      dy = (ay - hand.y) * (1 - Math.exp(-dt / 0.1));
      d = Math.sqrt(dx * dx + dy * dy);
      step = 1500 * dt;
      if (d > step) { dx *= step / d; dy *= step / d; }
      hand.x = clamp(hand.x + dx, 0, W);
      hand.y = clamp(hand.y + dy, 0, H);
    }

    // ---- what passes ----

    // What a dart, a pop or a lost life leaves for a moment: the bits and the words in the air,
    // the red flash, the shake.
    function fade(dt) {
      var i, o;
      for (i = bits.length - 1; i >= 0; i--) {
        o = bits[i];
        o.life += dt;
        if (o.life >= o.max) { bits.splice(i, 1); continue; }
        if (o.paper) { o.vx *= 1 - Math.min(1, 2.2 * dt); o.vy = o.vy * (1 - Math.min(1, 2.2 * dt)) + 520 * dt; }
        else o.vy += 1100 * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        o.turn += o.spin * dt;
      }
      for (i = strings.length - 1; i >= 0; i--) {
        o = strings[i];
        o.life += dt;
        o.vy += 700 * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        o.turn += o.spin * dt;
        if (o.y > H + 120) strings.splice(i, 1);
      }
      for (i = darts.length - 1; i >= 0; i--) {
        o = darts[i];
        o.life += dt;
        o.vy += 1300 * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        o.turn += o.spin * dt;
        if (o.y > H + 60) darts.splice(i, 1);
      }
      for (i = floats.length - 1; i >= 0; i--) {
        o = floats[i];
        o.life += dt;
        o.y += o.vy * dt;
        if (o.life >= o.max) floats.splice(i, 1);
      }
      for (i = rings.length - 1; i >= 0; i--) {
        rings[i].life += dt;
        if (rings[i].life >= 0.3) rings.splice(i, 1);
      }
      if (trail) {
        trail.life += dt;
        if (trail.life >= 0.14) trail = null;
      }
      shake = Math.max(0, shake - dt);
      hurt = Math.max(0, hurt - dt * 2.2);
      kick = Math.max(0, kick - dt * 7);
    }

    // ---- the round itself ----

    var round = {
      score: 0, lives: maxLives, over: false,

      update: function (dt, input) {
        var i, b, o, world;
        if (round.over) return;
        dt = dt > 0 ? Math.min(dt, 0.05) : 0;
        time += dt;

        var ease = 1 - Math.exp(-dt / AIM_EASE);
        if (isFinite(input.px)) cx += (clamp(input.px, 0, W) - cx) * ease;
        if (isFinite(input.py)) cy += (clamp(input.py, 0, H) - cy) * ease;

        // A clock balloon slows what is in the air, not the player.
        slow = Math.max(0, slow - dt);
        rate += ((slow > 0 ? SLOW_RATE : 1) - rate) * (1 - Math.exp(-dt / 0.25));
        world = dt * rate;

        nextSpawn -= world;
        if (nextSpawn <= 0) {
          spawn();
          nextSpawn = gapNow() * rnd(0.75, 1.25);
        }
        nextBird -= world;
        if (nextBird <= 0) {
          if (birds.length < 2) addBird();
          nextBird = birdGap * rnd(0.7, 1.3);
        }

        for (i = balloons.length - 1; i >= 0; i--) {
          b = balloons[i];
          b.age += world;
          b.y -= b.vy * (1 + 1.5 * clamp((GUST - b.y) / GUST, 0, 1)) * world;
          b.x = b.baseX + b.amp * Math.sin(b.freq * b.age + b.phase);
          b.tilt = 0.13 * Math.cos(b.freq * b.age + b.phase);
          if (b.y + b.r * 1.3 < 0) {
            b.gone = true;
            balloons.splice(i, 1);
            if (b.kind === 'plain') {
              // One got away: a sad little whistle, and a life.
              seen.escaped++;
              hurt = Math.max(hurt, 0.6);
              say(b.x, 175, 'Got away', '#ff8795', 40, 40);
              env.sound.tone(920, 0.5, 'sine', 0.15, 0, 360);
              buzz(0.6);
              loseLife();
            }
          }
        }

        for (i = birds.length - 1; i >= 0; i--) {
          o = birds[i];
          o.age += world;
          o.x += o.vx * world;
          if (o.hurt) o.y += o.vy * world;
          else o.y = o.baseY + 20 * Math.sin(o.age * 2.4);
          if (o.x < -140 || o.x > W + 140 || o.y < -100) birds.splice(i, 1);
        }

        // A press throws a dart. A button that stays down throws more, but only once it has been
        // down a while: a slow tap's second dart would hit nothing and end the streak. (The demo
        // never presses: for it the button counts as held.)
        cool -= dt;
        sincePress = input.pressed ? 0 : sincePress + dt;
        if (!round.over && ((input.pressed && cool <= REPEAT - QUICK) || (input.fire && cool <= 0 && sincePress >= HOLD))) shoot();

        fade(dt);
        buzzWait = Math.max(0, buzzWait - dt);

        moveHand(dt);
        aimed = targetAt(cx, cy);
      },

      draw: function (g, now) {
        var i, o, a, left;
        if (!isFinite(now)) now = 0;
        // The host stops calling update() once the round is over, so whatever was passing at that
        // moment plays out on draw()'s clock: the last flash and shake are still seen, and the
        // picture left under the host's banner is a still one.
        if (round.over) {
          for (left = drawnAt < 0 ? 0 : Math.min(now - drawnAt, 3); left > 0; left -= 0.05) fade(Math.min(left, 0.05));
          drawnAt = now;
        }
        g.save();
        if (shake > 0) g.translate(Math.sin(shake * 85) * 16 * shake / 0.38, Math.cos(shake * 71) * 11 * shake / 0.38);
        backdrop(g, now);

        for (i = 0; i < balloons.length; i++) {
          o = balloons[i];
          drawBalloon(g, o.x, o.y, o.r, o.tilt, o.kind, o.col, o.age, o.phase, o === aimed && o.kind !== 'storm');
        }
        for (i = 0; i < birds.length; i++) {
          o = birds[i];
          drawBird(g, o.x, o.y, o.dir, o.age * (o.hurt ? 22 : 11), o.hurt);
        }

        stalls(g, now);

        g.lineCap = 'round';
        g.strokeStyle = 'rgba(52,66,104,0.85)';
        g.lineWidth = 3;
        for (i = 0; i < strings.length; i++) {
          o = strings[i];
          g.save();
          g.translate(o.x, o.y);
          g.rotate(o.turn);
          g.beginPath();
          g.moveTo(0, 0);
          g.bezierCurveTo(12, o.len * 0.3, -12, o.len * 0.65, 0, o.len);
          g.stroke();
          g.restore();
        }
        for (i = 0; i < bits.length; i++) {
          o = bits[i];
          a = 1 - o.life / o.max;
          g.globalAlpha = a < 0.3 ? a / 0.3 : 1;
          g.save();
          g.translate(o.x, o.y);
          g.rotate(o.turn);
          g.fillStyle = o.col;
          if (o.paper) {
            g.fillRect(-o.size / 2, -o.size * 0.3 * Math.cos(o.turn * 2), o.size, o.size * 0.6 * Math.cos(o.turn * 2));
          } else {
            g.beginPath();
            g.moveTo(-o.size * 0.6, -o.size * 0.4); g.lineTo(o.size * 0.6, -o.size * 0.2); g.lineTo(0, o.size * 0.6);
            g.closePath();
            g.fill();
          }
          g.restore();
        }
        g.globalAlpha = 1;
        for (i = 0; i < rings.length; i++) {
          o = rings[i];
          a = o.life / 0.3;
          g.globalAlpha = 1 - a;
          g.strokeStyle = o.col;
          g.lineWidth = 8 * (1 - a) + 2;
          g.beginPath();
          g.arc(o.x, o.y, o.r * (0.8 + 1.1 * a), 0, TAU);
          g.stroke();
        }
        g.globalAlpha = 1;
        for (i = 0; i < darts.length; i++) drawDart(g, darts[i].x, darts[i].y, darts[i].turn);
        if (trail) {
          a = trail.life / 0.14;
          g.globalAlpha = 0.8 * (1 - a);
          g.strokeStyle = '#ffffff';
          g.lineWidth = 6;
          g.beginPath();
          g.moveTo(trail.x0 + (trail.x1 - trail.x0) * a, trail.y0 + (trail.y1 - trail.y0) * a);
          g.lineTo(trail.x1, trail.y1);
          g.stroke();
          g.globalAlpha = 1;
        }

        // The cool of slowed time over everything but the words and the crosshair.
        if (rate < 0.98) {
          g.globalAlpha = (1 - rate) / (1 - SLOW_RATE) * 0.2;
          g.fillStyle = '#3a6bd8';
          g.fillRect(-40, -40, W + 80, H + 80);
          g.globalAlpha = 1;
        }

        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        for (i = 0; i < floats.length; i++) {
          o = floats[i];
          a = o.life / o.max;
          g.globalAlpha = a > 0.65 ? (1 - a) / 0.35 : 1;
          g.font = PS.font(Math.round(o.size * (o.life < 0.1 ? 0.6 + 4 * o.life : 1)), 800);
          g.lineWidth = 8;
          g.strokeStyle = INK;
          g.strokeText(o.text, o.x, o.y);
          g.fillStyle = o.col;
          g.fillText(o.text, o.x, o.y);
        }
        g.globalAlpha = 1;

        drawCrosshair(g, cx, cy, aimed ? (isBad(aimed) ? 2 : 1) : 0, kick, time);
        g.restore();

        if (hurt > 0) {
          g.globalAlpha = Math.min(1, hurt) * 0.3;
          g.fillStyle = '#ff2f4f';
          g.fillRect(0, 0, W, H);
          g.globalAlpha = 1;
        }
      },

      status: function () {
        if (streak >= 2) return 'Streak ' + streak + (multOf(streak) > 1 ? ' x' + multOf(streak) : '');
        return slow > 0 ? 'Slow time' : '';
      },

      // Go for the balloon nearest to getting away, throw once the crosshair is well inside its
      // reach, and never while a dart could land on a bird or a spiky one.
      auto: function () {
        var hit = targetAt(cx, cy), fire = false;
        if (hit && !isBad(hit) && hand.rest <= 0) {
          fire = dist(cx, cy, hit.x, hit.y) < reachOf(hit) * 0.8 && clearOfBad(cx, cy, 30);
        }
        return { px: hand.x, py: hand.y, fire: fire };
      },

      // For the tests: what is in the air and what has happened so far.
      look: function () {
        return {
          balloons: balloons, birds: birds, streak: streak, slow: slow, reach: reachOf,
          spawned: seen.spawned, popped: seen.popped, wasted: seen.wasted, escaped: seen.escaped, blunders: seen.blunders
        };
      }
    };
    return round;
  }

  // ---- the card ---------------------------------------------------------------------------------

  function art(g, w, h, t) {
    var s = h / 190, i;
    var sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#2f9bf0');
    sky.addColorStop(1, '#d6f2ff');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff6c4';
    disc(g, w * 0.13, h * 0.24, 22 * s);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    cloud(g, w * 0.78 + Math.sin(t * 0.3) * 8, h * 0.22, 0.42 * s);
    cloud(g, w * 0.3 + Math.sin(t * 0.25 + 2) * 8, h * 0.52, 0.3 * s);

    var bob = function (k) { return Math.sin(t * 1.3 + k) * 5 * s; };
    drawBalloon(g, w * 0.2, h * 0.5 + bob(0), 27 * s, Math.sin(t + 1) * 0.08, 'plain', COLOURS[2], t, 0, false);
    drawBalloon(g, w * 0.42, h * 0.36 + bob(1.7), 34 * s, Math.sin(t) * 0.08, 'plain', COLOURS[0], t, 1, true);
    drawBalloon(g, w * 0.64, h * 0.55 + bob(3.1), 22 * s, Math.sin(t + 2) * 0.08, 'gold', SPECIAL.gold, t, 2, false);
    drawBalloon(g, w * 0.84, h * 0.44 + bob(4.4), 25 * s, Math.sin(t + 3) * 0.08, 'plain', COLOURS[3], t, 3, false);

    // A stall's awning along the bottom.
    for (i = 0; i * 30 * s < w; i++) {
      g.fillStyle = i % 2 ? CREAM : '#e8443a';
      g.fillRect(i * 30 * s, h - 30 * s, 30 * s + 1, 18 * s);
      g.beginPath();
      g.arc((i + 0.5) * 30 * s, h - 12 * s, 15 * s, 0, Math.PI);
      g.fill();
    }

    g.save();
    g.translate(w * 0.42 + 6 * s, h * 0.36 + bob(1.7) + 4 * s);
    g.scale(0.62 * s, 0.62 * s);
    drawCrosshair(g, 0, 0, 1, 0, t);
    g.restore();
  }

  PS.registerGame({
    id: 'balloon-pop',
    title: 'Balloon Pop',
    blurb: 'Pop the fairground balloons with darts before they float away.',
    controls: 'Point the phone at a balloon and tap SHOOT. Spare the birds and the spiky ones',
    keys: 'The mouse aims, a click or Space throws a dart',
    action: 'Shoot',
    art: art,
    duo: 'split',
    play: play
  });
})(typeof window !== 'undefined' ? window : globalThis);
