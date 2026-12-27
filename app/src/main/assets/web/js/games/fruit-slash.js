// Fruit Slash: fruit is tossed up from behind a market stall in an orchard at sunset, and the
// pointer is a blade. Swept quickly through a fruit it cuts it in two; several in one sweep are a
// combo. A fruit that drops back uncut costs a life, and so does cutting a spiked firecracker.
// A golden star fruit slows everything in the air down for a few seconds; the stall throws on as
// briskly as ever, a good handful at once, so that there is something to cut while it lasts.
//
// There is no button: only how fast the pointer moves decides whether it cuts, so that a pointer
// resting on a fruit, or trembling in the hand, cuts nothing.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var W = 1600, H = 900, TAU = Math.PI * 2;

  var GLITCH = 800;               // a pointer that jumps further than this in one update was not swept
  // Seconds the blade's velocity is averaged over: a phone's pointer comes in fits. The velocity,
  // not the speed, so that a hand trembling to and fro on the spot adds up to nothing.
  var SPEED_SMOOTH = 0.05;
  // Units the blade has to have swept without stopping to set off a firecracker. A shaky hand
  // makes short strokes it does not mean: those may cut a fruit, but must not cost a life. (How
  // far, not how fast: a tremor's stroke is short, not slow, and a slow blade that is meant must
  // not be safe from firecrackers.)
  var SPARK = 90;
  var TRAIL = 0.26;               // seconds the blade's trail stays behind it
  var CHAIN = 0.28;               // fruit cut no further apart than this are one sweep
  var SLOW = 0.4;                 // how fast time goes after a star fruit ...
  var SLOW_FOR = 4.5;             // ... and for how many seconds
  var TREAT = 3;                  // at least this many fruit in the throw a star fruit brings on
  var REACH = 680;                // the longest sweep the demo's player makes
  var COUNTER = 812;              // the top of the stall's counter: fruit comes up from behind it

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // How far the point c is from the segment a-b.
  function segDist(cx, cy, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    var t = l2 > 0 ? clamp(((cx - ax) * dx + (cy - ay) * dy) / l2, 0, 1) : 0;
    var ex = ax + dx * t - cx, ey = ay + dy * t - cy;
    return Math.sqrt(ex * ex + ey * ey);
  }

  // ---- shapes -----------------------------------------------------------------------------------

  function disc(g, x, y, r) {
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  }

  function oval(g, x, y, rx, ry) {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    g.beginPath();
    g.arc(0, 0, 1, 0, TAU);
    g.restore();
    g.fill();
  }

  // The lower half of a disc about the origin: a fruit cut along the x axis, seen from the cut.
  function halfDisc(g, r) {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI);
    g.closePath();
    g.fill();
  }

  function starPath(g, x, y, outer, inner, points, turn) {
    g.beginPath();
    for (var i = 0; i < points * 2; i++) {
      var a = turn + i * Math.PI / points, rad = i % 2 ? inner : outer;
      if (i) g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
      else g.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    }
    g.closePath();
  }

  // Dots on a ring of the lower half: seeds.
  function seeds(g, ring, size, angles) {
    for (var i = 0; i < angles.length; i++) disc(g, Math.cos(angles[i]) * ring, Math.sin(angles[i]) * ring, size);
  }

  // Lines from the middle out to `reach` in the lower half: the walls between a citrus fruit's segments.
  function spokes(g, from, reach, n) {
    for (var i = 1; i < n; i++) {
      var a = i * Math.PI / n;
      g.beginPath();
      g.moveTo(Math.cos(a) * from, Math.sin(a) * from);
      g.lineTo(Math.cos(a) * reach, Math.sin(a) * reach);
      g.stroke();
    }
  }

  var STRIPES = [-1.5, -0.55, 0.55, 1.5];
  var DIMPLES = [[0.3, 0.35], [-0.42, 0.2], [0.05, -0.3], [0.5, -0.2], [-0.2, 0.55], [-0.5, -0.35]];

  function dimples(g, r, size) {
    for (var i = 0; i < DIMPLES.length; i++) disc(g, DIMPLES[i][0] * r, DIMPLES[i][1] * r, size);
  }

  // Every kind draws itself whole (about the origin, already turned; lx, ly is which way the light
  // comes from, in its own turned frame) and as a half (the cut along the x axis, the fruit below).
  // r is how big it is, juice the colour it splashes, pitch the note of its slice.
  var KINDS = [
    {
      name: 'melon', r: 80, juice: '#ff5468', pitch: 240,
      whole: function (g, r, lx, ly) {
        g.fillStyle = '#1f6b2c'; disc(g, 0, 0, r);
        g.fillStyle = '#3ba547'; disc(g, lx, ly, r * 0.92);
        g.strokeStyle = '#1b5a26';
        g.lineWidth = r * 0.1;
        for (var k = 0; k < STRIPES.length; k++) {
          g.beginPath();
          g.moveTo(0, -r * 0.82);
          g.quadraticCurveTo(STRIPES[k] * r, 0, 0, r * 0.82);
          g.stroke();
        }
      },
      half: function (g, r) {
        g.fillStyle = '#2f8f3a'; halfDisc(g, r);
        g.fillStyle = '#eef8cf'; halfDisc(g, r * 0.9);
        g.fillStyle = '#f4475c'; halfDisc(g, r * 0.79);
        g.fillStyle = '#31161b';
        seeds(g, r * 0.52, r * 0.06, [0.4, 0.98, 1.57, 2.16, 2.74]);
        seeds(g, r * 0.25, r * 0.06, [0.8, 2.34]);
      }
    },
    {
      name: 'orange', r: 60, juice: '#ffa62b', pitch: 400,
      whole: function (g, r, lx, ly) {
        g.fillStyle = '#d9730b'; disc(g, 0, 0, r);
        g.fillStyle = '#ff9a1f'; disc(g, lx, ly, r * 0.92);
        g.fillStyle = '#e98412'; dimples(g, r, r * 0.06);
        g.fillStyle = '#5d7a1f'; disc(g, 0, -r * 0.74, r * 0.1);
      },
      half: function (g, r) {
        g.fillStyle = '#ff9a1f'; halfDisc(g, r);
        g.fillStyle = '#fff0cf'; halfDisc(g, r * 0.9);
        g.fillStyle = '#ffac2e'; halfDisc(g, r * 0.8);
        g.strokeStyle = '#ffe0a3';
        g.lineWidth = r * 0.07;
        spokes(g, 0, r * 0.8, 5);
        g.fillStyle = '#fff0cf'; halfDisc(g, r * 0.13);
      }
    },
    {
      name: 'apple', r: 58, juice: '#f4efc4', pitch: 470,
      whole: function (g, r, lx, ly) {
        g.strokeStyle = '#6b3f1d';
        g.lineWidth = r * 0.13;
        g.beginPath(); g.moveTo(0, -r * 0.5); g.lineTo(r * 0.1, -r * 1.08); g.stroke();
        g.fillStyle = '#6fbf3a';
        g.beginPath();
        g.moveTo(r * 0.1, -r * 0.98);
        g.quadraticCurveTo(r * 0.5, -r * 1.36, r * 0.82, -r);
        g.quadraticCurveTo(r * 0.42, -r * 0.78, r * 0.1, -r * 0.98);
        g.fill();
        g.fillStyle = '#a81f24'; disc(g, -r * 0.2, 0, r * 0.86); disc(g, r * 0.2, 0, r * 0.86);
        g.fillStyle = '#e8372f'; disc(g, lx - r * 0.2, ly, r * 0.78); disc(g, lx + r * 0.2, ly, r * 0.78);
      },
      half: function (g, r) {
        g.fillStyle = '#e8372f'; halfDisc(g, r);
        g.fillStyle = '#fff4d2'; halfDisc(g, r * 0.9);
        g.fillStyle = '#ecd9a0';
        g.save(); g.scale(0.62, 1); halfDisc(g, r * 0.42); g.restore();
        g.fillStyle = '#5a3018';
        disc(g, -r * 0.1, r * 0.17, r * 0.065); disc(g, r * 0.1, r * 0.17, r * 0.065);
      }
    },
    {
      name: 'lemon', r: 54, juice: '#fff27a', pitch: 560,
      whole: function (g, r, lx, ly) {
        g.fillStyle = '#d9b21c';
        disc(g, -r * 1.16, 0, r * 0.16); disc(g, r * 1.16, 0, r * 0.16);
        oval(g, 0, 0, r * 1.2, r * 0.88);
        g.fillStyle = '#ffe14a'; oval(g, lx, ly, r * 1.1, r * 0.8);
        g.fillStyle = '#f2cd2e'; dimples(g, r * 0.9, r * 0.055);
      },
      half: function (g, r) {
        g.save();
        g.scale(1.15, 1);
        g.fillStyle = '#ffe14a'; halfDisc(g, r);
        g.fillStyle = '#fffbe0'; halfDisc(g, r * 0.9);
        g.fillStyle = '#ffe95c'; halfDisc(g, r * 0.8);
        g.strokeStyle = '#fff8be';
        g.lineWidth = r * 0.07;
        spokes(g, 0, r * 0.8, 6);
        g.fillStyle = '#fffbe0'; halfDisc(g, r * 0.12);
        g.restore();
      }
    },
    {
      name: 'kiwi', r: 52, juice: '#a6e04f', pitch: 630,
      whole: function (g, r, lx, ly) {
        g.fillStyle = '#63431f'; oval(g, 0, 0, r * 1.1, r * 0.94);
        g.fillStyle = '#93693c'; oval(g, lx, ly, r, r * 0.86);
        g.fillStyle = '#ab8152'; dimples(g, r * 0.95, r * 0.06);
        g.fillStyle = '#4a2f14'; disc(g, r * 0.98, 0, r * 0.12);
      },
      half: function (g, r) {
        g.fillStyle = '#93693c'; halfDisc(g, r);
        g.fillStyle = '#8ed042'; halfDisc(g, r * 0.9);
        g.strokeStyle = '#b9ea6c';
        g.lineWidth = r * 0.06;
        spokes(g, r * 0.45, r * 0.78, 8);
        g.fillStyle = '#1d2410';
        seeds(g, r * 0.36, r * 0.05, [0.3, 0.8, 1.3, 1.84, 2.34, 2.84]);
        g.fillStyle = '#f4f7d6'; halfDisc(g, r * 0.22);
      }
    },
    {
      name: 'plum', r: 50, juice: '#c86bd8', pitch: 720,
      whole: function (g, r, lx, ly) {
        g.strokeStyle = '#6b3f1d';
        g.lineWidth = r * 0.13;
        g.beginPath(); g.moveTo(r * 0.05, -r * 0.7); g.lineTo(r * 0.2, -r * 1.14); g.stroke();
        g.fillStyle = '#532373'; disc(g, 0, 0, r);
        g.fillStyle = '#8646b4'; disc(g, lx, ly, r * 0.92);
        g.strokeStyle = '#5f2a84';
        g.lineWidth = r * 0.09;
        g.beginPath();
        g.moveTo(r * 0.12, -r * 0.78);
        g.quadraticCurveTo(-r * 0.36, 0, r * 0.12, r * 0.78);
        g.stroke();
      },
      half: function (g, r) {
        g.fillStyle = '#8646b4'; halfDisc(g, r);
        g.fillStyle = '#f08a5a'; halfDisc(g, r * 0.9);
        g.fillStyle = '#ffc64d'; halfDisc(g, r * 0.76);
        g.fillStyle = '#8a5326'; halfDisc(g, r * 0.3);
      }
    }
  ];

  // The rare one: worth a lot, and time slows while its light lasts.
  var STAR = {
    name: 'star', r: 62, juice: '#ffe680', pitch: 880, flat: true,
    whole: function (g, r, lx, ly) {
      g.fillStyle = '#d98a0e';
      starPath(g, 0, 0, r * 1.12, r * 0.56, 5, -Math.PI / 2); g.fill();
      g.fillStyle = '#ffd23e';
      starPath(g, lx, ly, r * 0.96, r * 0.48, 5, -Math.PI / 2); g.fill();
      g.strokeStyle = '#fff3a8';
      g.lineWidth = r * 0.08;
      for (var i = 0; i < 5; i++) {
        var a = -Math.PI / 2 + i * TAU / 5;
        g.beginPath();
        g.moveTo(lx, ly);
        g.lineTo(lx + Math.cos(a) * r * 0.72, ly + Math.sin(a) * r * 0.72);
        g.stroke();
      }
    },
    half: function (g, r) {
      g.save();
      g.beginPath();
      g.rect(-r * 1.3, 0, r * 2.6, r * 1.3);
      g.clip();
      g.fillStyle = '#ffd23e';
      starPath(g, 0, 0, r * 1.12, r * 0.56, 5, -Math.PI / 2); g.fill();
      g.fillStyle = '#fff3a8';
      starPath(g, 0, 0, r * 0.84, r * 0.42, 5, -Math.PI / 2); g.fill();
      g.restore();
    }
  };

  // The thing not to cut. It is not a fruit: it has no inside.
  var BAD = { name: 'bad', r: 58 };

  function drawFruit(g, kind, x, y, r, rot) {
    var c = Math.cos(rot), s = Math.sin(rot), lx = -0.07 * r, ly = -0.08 * r;
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    kind.whole(g, r, lx * c + ly * s, ly * c - lx * s);
    g.restore();
    if (!kind.flat) {
      // The shine stays where the light is while the fruit turns under it.
      g.fillStyle = 'rgba(255,255,255,0.32)';
      oval(g, x - 0.36 * r, y - 0.4 * r, 0.2 * r, 0.12 * r);
    }
  }

  function drawHalf(g, kind, x, y, r, rot) {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    kind.half(g, r);
    // The wet edge of the cut.
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.lineWidth = Math.max(3, r * 0.06);
    g.beginPath();
    g.moveTo(-r * 0.74, r * 0.04);
    g.lineTo(r * 0.74, r * 0.04);
    g.stroke();
    g.restore();
  }

  // A spiked firecracker with a cross face: the spikes and the fuse turn, the face does not, so
  // that it can be read at a glance.
  function drawBad(g, x, y, r, rot, now) {
    var pulse = 0.5 + 0.5 * Math.sin(now * 9);
    g.save();
    g.translate(x, y);
    g.globalAlpha = 0.3 + 0.4 * pulse;
    g.strokeStyle = '#ff4632';
    g.lineWidth = 8;
    g.beginPath(); g.arc(0, 0, r * 1.3, 0, TAU); g.stroke();
    g.globalAlpha = 1;

    g.save();
    g.rotate(rot);
    g.strokeStyle = '#c9a26b';
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(0, -r * 0.7);
    g.quadraticCurveTo(r * 0.34, -r * 1.1, r * 0.1, -r * 1.42);
    g.stroke();
    g.fillStyle = '#ff9a2e'; disc(g, r * 0.1, -r * 1.42, 13 + 5 * pulse);
    g.fillStyle = '#fff6b0';
    starPath(g, r * 0.1, -r * 1.42, 16 + 8 * pulse, 5, 4, now * 7); g.fill();
    starPath(g, 0, 0, r * 1.14, r * 0.74, 10, 0);
    g.fillStyle = '#1c1626'; g.fill();
    g.strokeStyle = '#ff5a3c';
    g.lineWidth = 5;
    g.stroke();
    g.restore();

    g.fillStyle = '#2b2238'; disc(g, 0, 0, r * 0.78);
    g.fillStyle = '#41355a'; disc(g, -r * 0.06, -r * 0.07, r * 0.68);
    g.fillStyle = '#ffdf5a';
    for (var side = -1; side <= 1; side += 2) {
      g.beginPath();
      g.moveTo(side * r * 0.52, -r * 0.3);
      g.lineTo(side * r * 0.1, -r * 0.06);
      g.lineTo(side * r * 0.14, r * 0.16);
      g.lineTo(side * r * 0.46, r * 0.08);
      g.closePath();
      g.fill();
    }
    g.strokeStyle = '#ff5a3c';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(-r * 0.36, r * 0.46);
    g.lineTo(-r * 0.18, r * 0.33);
    g.lineTo(0, r * 0.46);
    g.lineTo(r * 0.18, r * 0.33);
    g.lineTo(r * 0.36, r * 0.46);
    g.stroke();
    g.restore();
  }

  // ---- the orchard and the stall ------------------------------------------------------------------

  var TREES = [[120, 671], [330, 653], [560, 659], [1010, 717], [1260, 719], [1470, 693]];
  var CLOUDS = [[0, 205, 150, 9], [620, 300, 210, 6], [1180, 392, 170, 12]];
  var FLIES = [[210, 560], [440, 610], [700, 520], [930, 640], [1120, 500], [1380, 580], [580, 700], [1240, 690]];

  function sky(g, now) {
    var i, x, c, glow = g.createLinearGradient(0, 0, 0, 660);
    glow.addColorStop(0, '#351a4d');
    glow.addColorStop(0.45, '#a2365a');
    glow.addColorStop(0.8, '#ff8840');
    glow.addColorStop(1, '#ffd480');
    g.fillStyle = glow;
    g.fillRect(-40, -40, W + 80, H + 80);

    // The sun, low over the hills, and the light round it.
    g.fillStyle = 'rgba(255,225,150,0.14)'; disc(g, 1150, 575, 290);
    g.fillStyle = 'rgba(255,230,160,0.22)'; disc(g, 1150, 575, 200);
    g.fillStyle = '#fff0b4'; disc(g, 1150, 575, 128);

    g.fillStyle = 'rgba(255,196,170,0.3)';
    for (i = 0; i < CLOUDS.length; i++) {
      c = CLOUDS[i];
      x = (c[0] + now * c[3]) % (W + 800) - 400;
      oval(g, x, c[1], c[2], 24);
      oval(g, x + c[2] * 0.5, c[1] - 18, c[2] * 0.6, 22);
      oval(g, x - c[2] * 0.45, c[1] + 14, c[2] * 0.7, 18);
    }

    g.fillStyle = '#8f3a5e';
    g.beginPath();
    g.moveTo(-40, H); g.lineTo(-40, 610);
    g.quadraticCurveTo(200, 520, 480, 600);
    g.quadraticCurveTo(760, 680, 1040, 590);
    g.quadraticCurveTo(1320, 510, W + 40, 620);
    g.lineTo(W + 40, H);
    g.fill();
  }

  function orchard(g, now) {
    var i, t, sway, x, y;
    g.fillStyle = '#5c2447';
    g.beginPath();
    g.moveTo(-40, H + 40); g.lineTo(-40, 700);
    g.quadraticCurveTo(350, 610, 800, 690);
    g.quadraticCurveTo(1250, 770, W + 40, 650);
    g.lineTo(W + 40, H + 40);
    g.fill();
    // The last light lies along the grass in bands, and the ground nearest the stall is in shade.
    g.strokeStyle = 'rgba(255,150,110,0.13)';
    g.lineWidth = 16;
    g.beginPath();
    g.moveTo(-40, 742); g.quadraticCurveTo(350, 652, 800, 732); g.quadraticCurveTo(1250, 812, W + 40, 692);
    g.stroke();
    g.fillStyle = '#48193a';
    g.beginPath();
    g.moveTo(-40, H + 40); g.lineTo(-40, 772);
    g.quadraticCurveTo(420, 742, 800, 782);
    g.quadraticCurveTo(1200, 822, W + 40, 762);
    g.lineTo(W + 40, H + 40);
    g.fill();

    for (i = 0; i < TREES.length; i++) {
      t = TREES[i];
      sway = Math.sin(now * 0.8 + i * 1.7) * 5;
      g.fillStyle = 'rgba(40,10,34,0.4)';
      oval(g, t[0] + 26, t[1] + 8, 74, 11);
      g.fillStyle = '#3a1833';
      g.fillRect(t[0] - 9, t[1] - 76, 18, 84);
      disc(g, t[0] + sway, t[1] - 118, 54);
      disc(g, t[0] - 40 + sway * 0.7, t[1] - 92, 40);
      disc(g, t[0] + 42 + sway * 0.7, t[1] - 94, 42);
      g.fillStyle = '#ffab45';
      disc(g, t[0] - 34 + sway * 0.7, t[1] - 96, 8);
      disc(g, t[0] + 12 + sway, t[1] - 132, 8);
      disc(g, t[0] + 44 + sway * 0.7, t[1] - 84, 8);
      disc(g, t[0] - 4 + sway, t[1] - 100, 8);
    }

    // Fireflies over the grass.
    g.fillStyle = '#fff2a0';
    for (i = 0; i < FLIES.length; i++) {
      x = FLIES[i][0] + Math.sin(now * 0.5 + i * 2.1) * 46;
      y = FLIES[i][1] + Math.cos(now * 0.7 + i * 1.3) * 26;
      g.globalAlpha = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(now * 2.3 + i * 4));
      disc(g, x, y, 5);
    }
    g.globalAlpha = 1;
  }

  // The stall's awning along the top, its posts, and a lantern each side.
  function awning(g, now) {
    var i, x, sway;
    g.fillStyle = '#5a321b';
    g.fillRect(-40, -40, 62, H + 80);
    g.fillRect(W - 22, -40, 62, H + 80);
    for (i = 0; i < 20; i++) {
      g.fillStyle = i % 2 ? '#fff1d6' : '#e2543d';
      g.fillRect(i * 80, -40, 80, 68);
      disc(g, i * 80 + 40, 28, 40);
    }
    for (i = 0; i < 2; i++) {
      x = i ? 1300 : 300;
      sway = Math.sin(now * 1.1 + i * 2) * 7;
      g.strokeStyle = '#3a1f12';
      g.lineWidth = 4;
      g.beginPath(); g.moveTo(x, 62); g.lineTo(x + sway, 128); g.stroke();
      g.fillStyle = 'rgba(255,214,120,0.16)'; disc(g, x + sway, 160, 78);
      g.fillStyle = '#ffd270'; oval(g, x + sway, 160, 27, 34);
      g.fillStyle = '#ff9d3c'; oval(g, x + sway, 160, 13, 34);
      g.fillStyle = '#7a4222';
      g.fillRect(x + sway - 14, 122, 28, 9);
      g.fillRect(x + sway - 14, 190, 28, 9);
    }
  }

  // The counter the fruit is thrown up from behind, with what is for sale on it. It is drawn over
  // the fruit, so that fruit rises out of the stall and falls back into it.
  function counter(g) {
    var i, wood = g.createLinearGradient(0, COUNTER, 0, H);
    wood.addColorStop(0, '#8a4f2b');
    wood.addColorStop(1, '#4a2713');

    // A basket of oranges, apples and a lemon on the left ...
    g.fillStyle = '#ff9a1f'; disc(g, 118, 752, 32);
    g.fillStyle = '#e8372f'; disc(g, 172, 742, 34);
    g.fillStyle = '#ffe14a'; disc(g, 226, 756, 28);
    g.fillStyle = 'rgba(255,255,255,0.3)';
    oval(g, 108, 740, 9, 6); oval(g, 160, 728, 10, 6); oval(g, 217, 745, 8, 5);
    g.fillStyle = '#c98b4a';
    g.beginPath();
    g.moveTo(70, 762); g.lineTo(274, 762); g.lineTo(252, COUNTER + 6); g.lineTo(92, COUNTER + 6);
    g.closePath();
    g.fill();
    g.strokeStyle = '#9a6230';
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(80, 782); g.lineTo(264, 782); g.moveTo(88, 800); g.lineTo(256, 800); g.stroke();
    g.fillStyle = '#e4ab66';
    g.fillRect(64, 756, 216, 12);

    // ... and a crate of melons on the right.
    g.fillStyle = '#3ba547'; disc(g, 1400, 742, 44); disc(g, 1484, 746, 40);
    g.strokeStyle = '#1b5a26';
    g.lineWidth = 7;
    for (i = -1; i <= 1; i++) {
      g.beginPath(); g.moveTo(1400 + i * 6, 700); g.quadraticCurveTo(1400 + i * 38, 742, 1400 + i * 6, 784); g.stroke();
      g.beginPath(); g.moveTo(1484 + i * 6, 708); g.quadraticCurveTo(1484 + i * 34, 746, 1484 + i * 6, 784); g.stroke();
    }
    g.fillStyle = '#b97a42';
    g.fillRect(1338, 760, 208, COUNTER + 6 - 760);
    g.fillStyle = '#8e582c';
    g.fillRect(1338, 776, 208, 6);
    g.fillRect(1338, 796, 208, 6);
    g.fillRect(1338, 760, 10, COUNTER + 6 - 760);
    g.fillRect(1536, 760, 10, COUNTER + 6 - 760);

    g.fillStyle = wood;
    g.fillRect(-40, COUNTER + 22, W + 80, H - COUNTER + 20);
    g.fillStyle = 'rgba(40,18,8,0.5)';
    for (i = 1; i < 10; i++) g.fillRect(i * 160 - 2, COUNTER + 22, 5, H - COUNTER + 20);
    g.fillStyle = '#c9834a';
    g.fillRect(-40, COUNTER, W + 80, 24);
    g.fillStyle = '#e9ae70';
    g.fillRect(-40, COUNTER, W + 80, 6);
  }

  // ---- a round ------------------------------------------------------------------------------------

  function play(env) {
    var rnd = env.random, sound = env.sound;
    var gravity = env.pick(520, 880, 1120);       // Easy fruit floats
    var swift = env.pick(440, 520, 640);          // units a second the blade has to move to cut
    var reach = env.pick(34, 24, 16);             // how far outside a fruit the blade still cuts it
    var ramp = env.pick(120, 100, 80);            // seconds until the stall throws its worst
    var restFor = env.pick(0.55, 0.42, 0.34);     // the demo's player, between two sweeps

    var things = [];              // whole fruit, star fruit and firecrackers in the air
    var queue = [];               // what the stall is about to throw: { kind, t seconds from now }
    var halves = [], drops = [], stains = [], slashes = [], marks = [], floats = [], trail = [];
    var serial = 0;
    var T = 0;                    // seconds of the round, as the fruit feels them (slower after a star)
    var tossIn = 0.8, starIn = env.pick(13, 17, 21) + rnd() * 6;
    var seen = false, lastX = W / 2, lastY = 560, speed = 0, svx = 0, svy = 0, run = 0, wasCutting = false;
    var chain = 0, chainT = 0, chainX = 0, chainY = 0, bestCombo = 0, sliced = 0;
    var blown = false;            // a firecracker went off in this update
    var slow = 0, pace = 1;       // seconds of slow motion left, and how fast time goes now
    var treat = false;            // a star fruit was cut: the next throw is a good one, and soon
    var buzzIn = 0;
    var drawn = 0, shakeAt = -9, shakeFor = 0.1, shakeBy = 0, flashAt = -9;   // in draw()'s time, which goes on while paused
    var idle = 0;                 // draws since the last update: more than one, and the round stood still
    var rest = 0, wobX = 0, wobY = 0;             // the demo's player: resting, and how far off its aim is

    var round = {
      score: 0, lives: env.pick(5, 4, 3), over: false,
      update: update, draw: draw, status: status, auto: auto,
      // What is in the air: for the tests.
      things: function () {
        var out = [];
        for (var i = 0; i < things.length; i++) {
          var it = things[i];
          out.push({ id: it.id, kind: it.kind.name, x: it.x, y: it.y, vx: it.vx, vy: it.vy, r: it.r, bad: it.bad, star: it.star });
        }
        return out;
      }
    };

    function shakeNow(by, secs) {
      shakeAt = drawn; shakeBy = by; shakeFor = secs;
    }

    function say(text, x, y, size, color) {
      floats.push({ text: text, x: clamp(x, 150, W - 150), y: clamp(y, 200, 780), size: size, color: color, life: 0, max: 0.95 });
      if (floats.length > 12) floats.shift();
    }

    function spray(x, y, n, color, ang, wide, fast) {
      for (var i = 0; i < n; i++) {
        var a = ang + (rnd() - 0.5) * wide + (rnd() < 0.5 ? 0 : Math.PI), sp = fast * (0.3 + rnd() * 0.7);
        drops.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 110, r: 5 + rnd() * 7, color: color, life: 0, max: 0.45 + rnd() * 0.45 });
      }
      if (drops.length > 140) drops.splice(0, drops.length - 140);
    }

    // ---- the stall throws ----

    function launch(kind, from) {
      var r = kind.r, x0 = clamp(from, 200, W - 200), top = 250 + rnd() * 230;
      // It tops out in the comfortable middle of the field, clear of the score, and comes down inside it.
      var over = clamp((rnd() - 0.5) * 520 + (W / 2 - x0) * 0.3, Math.max(-320, (90 - x0) / 2), Math.min(320, (W - 90 - x0) / 2));
      var vy = -Math.sqrt(2 * gravity * (H + r + 10 - top));
      things.push({
        id: ++serial, kind: kind, r: r, bad: kind === BAD, star: kind === STAR,
        x: x0, y: H + r + 10, vx: over * gravity / -vy, vy: vy,
        rot: rnd() * TAU, spin: (rnd() < 0.5 ? -1 : 1) * (1.2 + rnd() * 2.6)
      });
      sound.tone(170, 0.12, 'sine', 0.05, 0, 330);
    }

    // One throw: a fruit at first, then more of them at once or one after another, and among them
    // more and more often a firecracker. The first seconds are fruit alone, one at a time.
    function volley() {
      var p = clamp(T / ramp, 0, 1), late = clamp((T - ramp) / 120, 0, 1), n = 1, i, gap;
      // Thrown from one end of the stall, close enough together for one sweep, or from all along it.
      var mid = 320 + rnd() * 960, wide = rnd() < 0.6 ? 460 : 1200;
      function from() { return mid + (rnd() - 0.5) * wide; }
      if (T > 8) {
        n = 1 + Math.floor(rnd() * Math.min(env.pick(3, 5, 6), 2 + Math.floor(p * env.pick(2, 3, 5))));
      }
      if (treat) n = Math.max(n, TREAT);
      treat = false;
      gap = rnd() < 0.5 ? 0.06 : 0.22;
      for (i = 0; i < n; i++) queue.push({ kind: KINDS[Math.floor(rnd() * KINDS.length) % KINDS.length], x: from(), t: i * gap });
      if (T > env.pick(20, 12, 8)) {
        if (rnd() < lerp(env.pick(0.1, 0.2, 0.3), env.pick(0.25, 0.42, 0.6), p)) queue.push({ kind: BAD, x: from(), t: rnd() * n * gap });
        if (rnd() < env.pick(0, 0.12, 0.4) * p + 0.2 * late) queue.push({ kind: BAD, x: from(), t: 0.1 + rnd() * n * gap });
      }
      if (starIn <= 0) {
        queue.push({ kind: STAR, x: from(), t: 0.15 });
        starIn = 20 + rnd() * 12;
      }
      tossIn = (lerp(env.pick(3.0, 2.5, 2.1), env.pick(2.0, 1.55, 1.1), p) - 0.25 * late) * (0.85 + rnd() * 0.3) + n * 0.12;
    }

    // ---- what the blade does ----

    // The sweep is over: two or more fruit in it were a combo.
    function endChain() {
      if (chain >= 2) {
        var bonus = 5 * chain * chain;
        round.score += bonus;
        if (chain > bestCombo) bestCombo = chain;
        say('Combo x' + chain + '  +' + bonus, chainX / chain, chainY / chain - 70, Math.min(92, 52 + chain * 8), '#ffe066');
        sound.tone(784, 0.1, 'triangle', 0.22, 0.02);
        sound.tone(1047, 0.18, 'triangle', 0.22, 0.11);
      }
      chain = 0;
      chainT = 0;
    }

    function end() {
      endChain();
      round.lives = 0;
      round.over = true;
    }

    function slice(it, ang) {
      var k = it.kind, nx = -Math.sin(ang), ny = Math.cos(ang), side, apart, i, blobs = [];
      var worth = it.star ? 50 : 10;
      round.score += worth;
      sliced++;
      if (chainT <= 0) { chain = 0; chainX = 0; chainY = 0; }
      chain++;
      chainT = CHAIN;
      chainX += it.x;
      chainY += it.y;

      // The two halves part across the cut, each showing its inside, and fall.
      for (side = -1; side <= 1; side += 2) {
        apart = 150 + rnd() * 110;
        halves.push({
          kind: k, r: it.r, x: it.x + nx * side * it.r * 0.2, y: it.y + ny * side * it.r * 0.2,
          vx: it.vx * 0.6 + nx * side * apart + Math.cos(ang) * 90,
          vy: it.vy * 0.6 + ny * side * apart + Math.sin(ang) * 90 - 60,
          rot: ang + (side > 0 ? 0 : Math.PI), spin: side * (2 + rnd() * 3)
        });
      }
      if (halves.length > 40) halves.splice(0, halves.length - 40);
      spray(it.x, it.y, it.star ? 18 : 12, k.juice, ang, 1.5, 460);
      for (i = 0; i < 5; i++) blobs.push([(rnd() - 0.5) * it.r * 1.5, (rnd() - 0.5) * it.r * 1.5, it.r * (0.25 + rnd() * 0.4)]);
      stains.push({ x: it.x, y: it.y, color: k.juice, blobs: blobs, life: 0, max: 0.6 });
      if (stains.length > 10) stains.shift();
      slashes.push({ x: it.x, y: it.y, ang: ang, len: it.r * 1.9, life: 0, max: 0.16 });
      if (slashes.length > 10) slashes.shift();
      say('+' + worth, it.x, it.y - it.r - 10, it.star ? 60 : 44, it.star ? '#ffe066' : '#fff7df');

      // A wet slice, its note the fruit's own, and a note that climbs with every fruit in the sweep.
      sound.noise(0.08, 0.16);
      sound.tone(k.pitch, 0.1, 'triangle', 0.18, 0, k.pitch * 0.55);
      if (chain >= 2) sound.tone(520 * Math.pow(1.189, chain - 2), 0.12, 'sine', 0.2, 0.03);
      if (buzzIn <= 0) { env.buzz(0.35); buzzIn = 0.15; }

      if (it.star) {
        slow = SLOW_FOR;
        treat = true;
        tossIn = Math.min(tossIn, 0.3);
        say('Slow motion!', it.x, it.y + it.r + 50, 54, '#fff3a8');
        sound.tone(660, 0.5, 'sine', 0.22, 0, 1320);
      }
    }

    function bang(it) {
      round.lives = Math.max(0, round.lives - 1);
      spray(it.x, it.y, 14, '#2b2238', 0, TAU, 620);
      spray(it.x, it.y, 14, '#ffb030', 0, TAU, 760);
      say('Bang!', it.x, it.y - it.r, 72, '#ff5a3c');
      flashAt = drawn;
      shakeNow(24, 0.6);
      sound.noise(0.5, 0.35);
      sound.tone(120, 0.45, 'square', 0.25, 0, 40);
      env.buzz(1);
      buzzIn = 0.3;
      // The sweep that set it off is no combo, whichever the blade came to first in this update.
      chain = 0;
      chainT = 0;
      blown = true;
      if (round.lives <= 0) end();
    }

    function miss(it) {
      round.lives = Math.max(0, round.lives - 1);
      marks.push({ x: clamp(it.x, 70, W - 70), life: 0, max: 0.9 });
      if (marks.length > 8) marks.shift();
      shakeNow(9, 0.25);
      sound.tone(170, 0.28, 'sawtooth', 0.2, 0, 80);
      env.buzz(0.5);
      buzzIn = 0.3;
      if (round.lives <= 0) end();
    }

    function fall(list, wdt, bottom) {
      for (var i = list.length - 1; i >= 0; i--) {
        var o = list[i];
        o.vy += gravity * wdt;
        o.x += o.vx * wdt;
        o.y += o.vy * wdt;
        if (o.spin) o.rot += o.spin * wdt;
        if (o.max) o.life += wdt;
        if (o.y > bottom || (o.max && o.life >= o.max)) list.splice(i, 1);
      }
    }

    function fade(list, dt) {
      for (var i = list.length - 1; i >= 0; i--) {
        list[i].life += dt;
        if (list[i].life >= list[i].max) list.splice(i, 1);
      }
    }

    // What a cut leaves behind goes on: the halves and the juice fall, the stains, flashes, crosses
    // and words fade, the trail thins out.
    function settle(dt, wdt) {
      var i;
      fall(halves, wdt, H + 120);
      fall(drops, wdt, H + 30);
      fade(stains, dt);
      fade(slashes, dt);
      fade(marks, dt);
      fade(floats, dt);
      for (i = 0; i < floats.length; i++) floats[i].y = Math.max(170, floats[i].y - 70 * dt);
      for (i = 0; i < trail.length; i++) trail[i].age += dt;
      while (trail.length && trail[0].age > TRAIL) trail.shift();
    }

    function update(dt, input) {
      var i, it, px, py, dx = 0, dy = 0, dist = 0, cutting = false, moved = false, wdt, sdt, ang, had = sliced;
      if (round.over || !(dt > 0)) return;
      px = clamp(isFinite(input.px) ? input.px : lastX, 0, W);
      py = clamp(isFinite(input.py) ? input.py : lastY, 0, H);

      // The blade is the path the pointer took since the last update, if it took it fast enough.
      // The first update has no path, and a pointer that leapt across the field was not swept.
      // Nor was one that moved while the round stood still (paused, or the phone away): the host
      // goes on drawing then, so more than one draw since the last update means a fresh start.
      if (idle > 1) {
        seen = false;
        speed = 0;
        svx = 0;
        svy = 0;
        trail.length = 0;
        wasCutting = false;
      }
      idle = 0;
      if (seen) {
        dx = px - lastX;
        dy = py - lastY;
        dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > GLITCH) {
          dist = 0;
          speed = 0;
          svx = 0;
          svy = 0;
          trail.length = 0;
        } else {
          svx += (dx / dt - svx) * (1 - Math.exp(-dt / SPEED_SMOOTH));
          svy += (dy / dt - svy) * (1 - Math.exp(-dt / SPEED_SMOOTH));
          speed = Math.sqrt(svx * svx + svy * svy);
          cutting = speed > swift && dist > 0.5;
          moved = dist > 40;
        }
      }
      seen = true;
      run = cutting ? run + dist : 0;
      ang = Math.atan2(dy, dx);

      if (slow > 0) {
        slow -= dt;
        if (slow <= 0) {
          slow = 0;
          sound.tone(1100, 0.4, 'sine', 0.14, 0, 550);
        }
      }
      pace += ((slow > 0 ? SLOW : 1) - pace) * (1 - Math.exp(-dt / 0.12));
      wdt = dt * pace;
      T += wdt;

      // Slow motion is for what is in the air. The stall keeps its own time through it, or the
      // next throw would come when the slow seconds are over, and they would be spent waiting.
      sdt = slow > 0 ? dt : wdt;
      starIn -= wdt;
      tossIn -= sdt;
      if (tossIn <= 0) volley();
      for (i = queue.length - 1; i >= 0; i--) {
        queue[i].t -= sdt;
        if (queue[i].t <= 0) {
          launch(queue[i].kind, queue[i].x);
          queue.splice(i, 1);
        }
      }

      for (i = things.length - 1; i >= 0 && !round.over; i--) {
        it = things[i];
        it.vy += gravity * wdt;
        it.x += it.vx * wdt;
        it.y += it.vy * wdt;
        it.rot += it.spin * wdt;
        // A firecracker has to be properly hit: through its middle, by a blade faster than a fruit
        // needs (a tremor is that slow), and not while it is still behind the counter, where nobody
        // can see it. A fruit is cut by a blade that only comes near.
        if (cutting && (!it.bad || (it.y < COUNTER && run > SPARK)) && segDist(it.x, it.y, lastX, lastY, px, py) <= (it.bad ? it.r * 0.8 : it.r + reach)) {
          things.splice(i, 1);
          if (it.bad) bang(it); else slice(it, ang);
        } else if (it.vy > 0 && it.y > H + it.r + 12) {
          things.splice(i, 1);
          if (!it.bad && !it.star) miss(it);
        }
      }

      // Fruit that this update came to after the firecracker was cut by the same sweep.
      if (blown) { chain = 0; chainT = 0; blown = false; }
      if (chainT > 0 && !round.over) {
        chainT -= dt;
        if (chainT <= 0) endChain();
      }

      settle(dt, wdt);
      if (cutting) {
        if (!wasCutting || !trail.length) trail.push({ x: lastX, y: lastY, age: 0, first: true });
        trail.push({ x: px, y: py, age: 0, first: false });
        if (trail.length > 30) trail.shift();
      }
      wasCutting = cutting;

      // The demo's player: a hand rests after a cut, and its next aim is a little off; a move that
      // only brought the blade nearer goes straight on into the cut.
      if (rest > 0) rest -= dt;
      if (moved) {
        rest = sliced > had ? restFor + rnd() * 0.25 : 0.16;
        wobX = rnd() * 2 - 1;
        wobY = rnd() * 2 - 1;
      }
      if (buzzIn > 0) buzzIn -= dt;
      lastX = px;
      lastY = py;
    }

    function status() {
      return bestCombo >= 2 ? 'Best combo x' + bestCombo : sliced + ' fruit';
    }

    // ---- the demo's player ----

    // No firecracker is near the path from a to b, `lead` seconds from now.
    function clear(ax, ay, bx, by, lead) {
      for (var i = 0; i < things.length; i++) {
        var b = things[i];
        if (b.bad && segDist(b.x + b.vx * lead, b.y + b.vy * lead, ax, ay, bx, by) < b.r + 45) return false;
      }
      return true;
    }

    // How many fruit a sweep from a to b would cut.
    function crossed(ax, ay, bx, by, lead) {
      var n = 0;
      for (var i = 0; i < things.length; i++) {
        var f = things[i];
        if (!f.bad && segDist(f.x + f.vx * lead, f.y + f.vy * lead, ax, ay, bx, by) <= f.r + reach * 0.5) n++;
      }
      return n;
    }

    // Where to sweep to from where the pointer is, to cut `it`: straight through it and a little
    // beyond (further if that takes more fruit with it), or, when a firecracker is in the way or
    // the fruit is too far off for one sweep, to a place from which the next sweep can.
    function plan(it, lead) {
      var fx = it.x + it.vx * lead, fy = it.y + it.vy * lead, r = it.r;
      var dx = fx - lastX, dy = fy - lastY, d = Math.sqrt(dx * dx + dy * dy);
      var ux = d < 20 ? 1 : dx / d, uy = d < 20 ? 0 : dy / d;
      var k, len, ex, ey, n, a, qx, qy, far, best = null, most = 0, nearest = 1e9;
      if (d + r + 50 <= REACH) {
        for (k = 0; k < 3; k++) {
          len = Math.min(REACH, d + r + 50 + k * 140);
          ex = clamp(lastX + ux * len + wobX * 20, 60, W - 60);
          ey = clamp(lastY + uy * len + wobY * 20, 200, H - 40);
          if (segDist(fx, fy, lastX, lastY, ex, ey) > r || !clear(lastX, lastY, ex, ey, lead)) continue;
          n = crossed(lastX, lastY, ex, ey, lead);
          if (n > most) { most = n; best = { px: ex, py: ey, fire: false }; }
        }
        if (best) return best;
      } else {
        len = Math.min(d - r - 140, REACH - 60);
        if (clear(lastX, lastY, lastX + ux * len, lastY + uy * len, lead)) return { px: lastX + ux * len, py: lastY + uy * len, fire: false };
      }
      for (k = 0; k < 8; k++) {
        a = k * TAU / 8 + 0.3;
        qx = fx + Math.cos(a) * (r + 200);
        qy = fy + Math.sin(a) * (r + 200);
        far = Math.sqrt((qx - lastX) * (qx - lastX) + (qy - lastY) * (qy - lastY));
        if (qx < 60 || qx > W - 60 || qy < 200 || qy > H - 40 || far > REACH || far < 60 || far >= nearest) continue;
        if (!clear(lastX, lastY, qx, qy, lead) || !clear(qx, qy, fx - Math.cos(a) * (r + 60), fy - Math.sin(a) * (r + 60), lead)) continue;
        nearest = far;
        best = { px: qx, py: qy, fire: false };
      }
      return best;
    }

    // Where a player would point now. The test and the demo carry the pointer straight there, which
    // is a sweep: so it stays where it is between sweeps, as a hand does, waits for a fruit to be
    // near the top of its arc, and then goes through the one with the least time left.
    function auto() {
      var i, it, ripe = [], want, lead = 0.03 * pace;
      if (!seen) return { px: W / 2, py: 560, fire: false };
      if (rest <= 0) {
        for (i = 0; i < things.length; i++) {
          it = things[i];
          if (it.bad || it.y > COUNTER - 30 || it.y < 150 || it.vy < -0.45 * gravity) continue;
          it.left = (-it.vy + Math.sqrt(it.vy * it.vy + 2 * gravity * Math.max(0, COUNTER - it.y))) / gravity;
          ripe.push(it);
        }
        ripe.sort(function (a, b) { return a.left - b.left; });
        for (i = 0; i < ripe.length; i++) {
          want = plan(ripe[i], lead);
          if (want) return want;
        }
      }
      return { px: lastX, py: lastY, fire: false };
    }

    // ---- drawing ----

    function blade(g) {
      var i, a, b, k, pass;
      for (pass = 0; pass < 2; pass++) {
        g.strokeStyle = pass ? '#ffffff' : '#ffd66e';
        for (i = 1; i < trail.length; i++) {
          a = trail[i - 1];
          b = trail[i];
          if (b.first) continue;
          k = clamp(1 - b.age / TRAIL, 0, 1);
          g.globalAlpha = pass ? k : k * 0.45;
          g.lineWidth = (pass ? 4 + 14 * k : 12 + 30 * k);
          g.beginPath();
          g.moveTo(a.x, a.y);
          g.lineTo(b.x, b.y);
          g.stroke();
        }
      }
      g.globalAlpha = 1;
      // The pointer itself: always there, so that a still hand can see where it is.
      g.lineWidth = 6;
      g.strokeStyle = 'rgba(40,14,30,0.75)';
      g.beginPath(); g.arc(lastX, lastY, 17, 0, TAU); g.stroke();
      g.lineWidth = 4;
      g.strokeStyle = wasCutting ? '#ffffff' : '#ffe9a8';
      g.beginPath(); g.arc(lastX, lastY, 17, 0, TAU); g.stroke();
      g.fillStyle = wasCutting ? '#ffffff' : '#ffe9a8';
      disc(g, lastX, lastY, wasCutting ? 9 : 6);
    }

    function draw(g, now) {
      var i, j, o, k, shook, lit;
      now = isFinite(now) ? now : 0;
      // Once the round is over update() is no longer called, but the host goes on drawing: what was
      // fading or falling when the last life went comes to its end here, the blade is put down and
      // slow motion lets go, so that the last picture is a calm one.
      if (round.over && now > drawn) {
        k = Math.min(now - drawn, 0.05);
        settle(k, k);
        wasCutting = false;
        pace += (1 - pace) * (1 - Math.exp(-k / 0.12));
      }
      drawn = now;
      idle++;
      g.save();
      g.lineCap = 'round';
      g.lineJoin = 'round';
      shook = now - shakeAt;
      if (shook >= 0 && shook < shakeFor) {
        k = shakeBy * (1 - shook / shakeFor);
        g.translate(Math.sin(now * 91) * k, Math.cos(now * 77) * k);
      }

      sky(g, now);
      orchard(g, now);
      awning(g, now);

      for (i = 0; i < stains.length; i++) {
        o = stains[i];
        g.globalAlpha = 0.34 * (1 - o.life / o.max);
        g.fillStyle = o.color;
        for (j = 0; j < o.blobs.length; j++) disc(g, o.x + o.blobs[j][0], o.y + o.blobs[j][1], o.blobs[j][2]);
      }
      g.globalAlpha = 1;

      for (i = 0; i < halves.length; i++) {
        o = halves[i];
        drawHalf(g, o.kind, o.x, o.y, o.r, o.rot);
      }
      for (i = 0; i < things.length; i++) {
        o = things[i];
        if (o.bad) {
          drawBad(g, o.x, o.y, o.r, o.rot, now);
        } else {
          if (o.star) {
            g.fillStyle = 'rgba(255,225,110,0.22)'; disc(g, o.x, o.y, o.r * 1.5);
            g.fillStyle = '#fff6c4';
            for (j = 0; j < 4; j++) {
              k = now * 1.6 + j * TAU / 4;
              starPath(g, o.x + Math.cos(k) * o.r * 1.45, o.y + Math.sin(k) * o.r * 1.45, 9 + 6 * Math.abs(Math.sin(now * 5 + j)), 3, 4, 0);
              g.fill();
            }
          }
          drawFruit(g, o.kind, o.x, o.y, o.r, o.rot);
        }
      }

      counter(g);

      // Where a fruit was let fall: a red cross on the counter.
      g.strokeStyle = '#ff4438';
      g.lineWidth = 14;
      for (i = 0; i < marks.length; i++) {
        o = marks[i];
        g.globalAlpha = 1 - o.life / o.max;
        g.beginPath();
        g.moveTo(o.x - 34, COUNTER - 58); g.lineTo(o.x + 34, COUNTER + 10);
        g.moveTo(o.x + 34, COUNTER - 58); g.lineTo(o.x - 34, COUNTER + 10);
        g.stroke();
      }

      for (i = 0; i < drops.length; i++) {
        o = drops[i];
        g.globalAlpha = clamp(1.4 * (1 - o.life / o.max), 0, 1);
        g.fillStyle = o.color;
        disc(g, o.x, o.y, o.r);
      }

      // The flash of the cut itself, along the blade.
      g.strokeStyle = '#ffffff';
      for (i = 0; i < slashes.length; i++) {
        o = slashes[i];
        k = 1 - o.life / o.max;
        g.globalAlpha = k;
        g.lineWidth = 4 + 10 * k;
        g.beginPath();
        g.moveTo(o.x - Math.cos(o.ang) * o.len, o.y - Math.sin(o.ang) * o.len);
        g.lineTo(o.x + Math.cos(o.ang) * o.len, o.y + Math.sin(o.ang) * o.len);
        g.stroke();
      }
      g.globalAlpha = 1;

      blade(g);

      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (i = 0; i < floats.length; i++) {
        o = floats[i];
        k = o.life / o.max;
        g.globalAlpha = clamp(3 * (1 - k), 0, 1);
        // It pops as it appears.
        g.font = PS.font(Math.round(o.size * (1 + 0.35 * Math.max(0, 1 - k * 6))), 800);
        g.lineWidth = 9;
        g.strokeStyle = 'rgba(48,16,36,0.85)';
        g.strokeText(o.text, o.x, o.y);
        g.fillStyle = o.color;
        g.fillText(o.text, o.x, o.y);
      }
      g.globalAlpha = 1;
      g.restore();

      // Slow motion: a golden light round the edge of the field.
      k = clamp((1 - pace) / (1 - SLOW), 0, 1);
      if (k > 0.02) {
        g.save();
        g.globalAlpha = 0.5 * k;
        g.strokeStyle = '#ffd95a';
        g.lineWidth = 36;
        g.strokeRect(18, 18, W - 36, H - 36);
        g.globalAlpha = 0.1 * k;
        g.fillStyle = '#ffe9a0';
        g.fillRect(0, 0, W, H);
        g.restore();
      }
      // A firecracker went off.
      lit = now - flashAt;
      if (lit >= 0 && lit < 0.45) {
        g.save();
        g.globalAlpha = 0.85 * (1 - lit / 0.45);
        g.fillStyle = lit < 0.08 ? '#fff6e0' : '#ff5a3c';
        g.fillRect(0, 0, W, H);
        g.restore();
      }
    }

    return round;
  }

  // The card: a melon cut in two by a bright stroke, an orange and a plum in the evening air.
  function art(g, w, h, t) {
    var k = h / 190, cx = w * 0.5, cy = h * 0.5, ang = -0.5, i;
    var nx = -Math.sin(ang), ny = Math.cos(ang), gap, glow = g.createLinearGradient(0, 0, 0, h);
    t = isFinite(t) ? t : 0;
    gap = (17 + 4 * Math.sin(t * 2)) * k;
    g.save();
    g.lineCap = 'round';
    glow.addColorStop(0, '#3d1c52');
    glow.addColorStop(0.6, '#c84a55');
    glow.addColorStop(1, '#ffb851');
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,230,160,0.25)'; disc(g, w * 0.8, h * 0.84, 70 * k);
    g.fillStyle = '#fff0b4'; disc(g, w * 0.8, h * 0.84, 44 * k);
    g.fillStyle = '#5c2447';
    g.beginPath();
    g.moveTo(0, h); g.lineTo(0, h * 0.8);
    g.quadraticCurveTo(w * 0.3, h * 0.66, w * 0.6, h * 0.82);
    g.quadraticCurveTo(w * 0.85, h * 0.94, w, h * 0.78);
    g.lineTo(w, h);
    g.fill();

    drawFruit(g, KINDS[1], w * 0.16, h * 0.4 + Math.sin(t * 1.6) * 7 * k, 27 * k, t * 0.7);
    drawFruit(g, KINDS[5], w * 0.86, h * 0.34 + Math.sin(t * 1.3 + 2) * 7 * k, 22 * k, -t * 0.6);

    g.fillStyle = KINDS[0].juice;
    for (i = 0; i < 6; i++) {
      disc(g, cx + Math.cos(ang) * (i - 2.5) * 30 * k + nx * Math.sin(i * 2.3 + t * 2) * 12 * k,
        cy + Math.sin(ang) * (i - 2.5) * 30 * k + ny * Math.sin(i * 2.3 + t * 2) * 12 * k + (i % 2) * 10 * k, (4 + (i % 3) * 2) * k);
    }
    drawHalf(g, KINDS[0], cx + nx * gap, cy + ny * gap, 46 * k, ang + 0.12);
    drawHalf(g, KINDS[0], cx - nx * gap, cy - ny * gap, 46 * k, ang + Math.PI - 0.12);

    // The stroke of the blade: wide where it has just been, a point where it began.
    g.fillStyle = 'rgba(255,214,110,0.5)';
    for (i = 0; i < 2; i++) {
      g.beginPath();
      g.moveTo(cx - Math.cos(ang) * 150 * k, cy - Math.sin(ang) * 150 * k);
      g.lineTo(cx + Math.cos(ang) * 130 * k + nx * (i ? 4 : 11) * k, cy + Math.sin(ang) * 130 * k + ny * (i ? 4 : 11) * k);
      g.lineTo(cx + Math.cos(ang) * 150 * k, cy + Math.sin(ang) * 150 * k);
      g.lineTo(cx + Math.cos(ang) * 130 * k - nx * (i ? 4 : 11) * k, cy + Math.sin(ang) * 130 * k - ny * (i ? 4 : 11) * k);
      g.closePath();
      g.fill();
      g.fillStyle = '#ffffff';
    }
    g.restore();
  }

  PS.registerGame({
    id: 'fruit-slash',
    title: 'Fruit Slash',
    blurb: 'Sweep through the flying fruit. Leave the firecrackers alone.',
    controls: 'Flick the phone to sweep through the fruit; never cut a firecracker',
    keys: 'Sweep the mouse quickly through the fruit; never cut a firecracker',
    art: art,
    duo: 'split',
    play: play
  });
})(typeof window !== 'undefined' ? window : globalThis);
