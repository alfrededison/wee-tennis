// Splash Run, the drawing: everything that is seen of a round. See splash-run.js for the game.
//
// The look is that of an action anime. The scenery is painted in flat tones with no lines, as a
// background is; everything that plays (the heroine, the bosses, the hazards, the coins) is
// cel-shaded: one flat colour, one darker tone with a hard edge, a rim of the scenery's light and
// a dark outline of even weight. The staging is anime's too: speed lines, impact frames, cut-ins
// with slanted bands and heavy slanted type.
//
// SR.art.draw(g, view, now) draws one view, which the game makes (round.view()), and keeps
// nothing between two calls: whatever moves is in the view, and what only wobbles (a flame, a
// boss's breath, a petal) goes by `now` or by how far she has run. Variety comes from seeds and
// from where a thing stands, never from Math.random, so the same view is the same picture.
//
// The world is in metres: x to the right of the middle of the road, y up, z ahead of the heroine,
// who is at z 0. The camera is behind and above her and looks down the road.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var SR = PS.SplashRun = PS.SplashRun || {};
  var W = 1600, H = 900, TAU = Math.PI * 2, PI = Math.PI;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  // Fast out, slow in: for whatever is thrown, shot up or punched in.
  function easeOut(t) { t = 1 - clamp(t, 0, 1); return 1 - t * t * t; }
  // ... and a little past the mark and back.
  function overshoot(t) { t = clamp(t, 0, 1) - 1; return 1 + t * t * (2.7 * t + 1.7); }
  function frac(v) { return v - Math.floor(v); }
  // A number of the view that may be anything: itself if it is one, else `d`.
  function num(v, d) { return typeof v === 'number' && v === v && v !== Infinity && v !== -Infinity ? v : d; }
  function unit(v) { return clamp(num(v, 0), 0, 1); }
  function list(v) { return v && typeof v.length === 'number' ? v : []; }
  // 0..1 for a whole number or a seed: the same in, the same out.
  function hash(n) { var s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
  function alpha(r, g, b, a) { return 'rgba(' + r + ',' + g + ',' + b + ',' + clamp(a, 0, 1).toFixed(3) + ')'; }
  function hex2(v) { v = Math.round(clamp(v, 0, 255)).toString(16); return v.length < 2 ? '0' + v : v; }
  // The colour t of the way from a to b (both '#rrggbb').
  function blend(a, b, t) {
    var i, out = '#';
    for (i = 1; i < 7; i += 2) out += hex2(lerp(parseInt(a.substr(i, 2), 16), parseInt(b.substr(i, 2), 16), t));
    return out;
  }
  function font(px, weight) {
    return PS.font ? PS.font(px, weight) : (weight || 700) + ' ' + px + 'px sans-serif';
  }

  // ---- the camera -----------------------------------------------------------------------------
  //
  // A long lens from well behind her: it flattens the road, so that a hazard 15 m off is still
  // big enough to read (54 units a metre) and a boss at 14 m stands over a quarter of the screen
  // high. Metres the eye is behind her and above the road, the field units a metre is at one
  // metre from the eye, and the height of the horizon on the field. She stands 232 units tall on
  // y 783, with her head at 550 and, in a leap of 1.8 m, at 290; a boss fight's floor of 4.2 m
  // either way takes her to x 190 and 1410.
  var EYE_BACK = 9, EYE_UP = 3.4, LENS = 1305, HORIZON = 290;
  // The road is drawn from here (the foot of the screen) to there (a few units under the horizon).
  var NEAR = -2.4, FAR = 72;
  // Things beyond FADE_FROM metres come out of the haze, and are whole by FADE_TO.
  var FADE_FROM = 62, FADE_TO = 46;

  function scaleAt(z) { return LENS / Math.max(0.4, z + EYE_BACK); }
  function project(x, y, z) {
    var k = scaleAt(num(z, 0));
    return { x: W / 2 + num(x, 0) * k, y: HORIZON + (EYE_UP - num(y, 0)) * k, k: k };
  }
  function groundY(k) { return HORIZON + EYE_UP * k; }
  // How flat a circle on the floor looks at z: its height over its width.
  function flat(z) { return EYE_UP / Math.max(0.4, z + EYE_BACK); }

  // ---- lines and shapes ---------------------------------------------------------------------------

  // The outline of everything that plays: a dark plum, softer than black against a sunset.
  var INK = '#2b1533';
  // Its weight, in field units, on a thing drawn at `k` units a metre: even on the screen for
  // whatever is near, and thinner on what is far and small.
  function weight(k) { return clamp(k * 0.024, 1.1, 3.4); }

  function poly(g, p) {
    var i;
    g.beginPath();
    g.moveTo(p[0], p[1]);
    for (i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.closePath();
  }

  function oval(g, x, y, rx, ry) {
    g.save();
    g.translate(x, y);
    g.scale(Math.max(rx, 0.001), Math.max(ry, 0.001));
    g.beginPath();
    g.arc(0, 0, 1, 0, TAU);
    g.restore();
  }

  function disc(g, x, y, r, colour) {
    g.beginPath();
    g.arc(x, y, Math.max(r, 0.001), 0, TAU);
    g.fillStyle = colour;
    g.fill();
  }

  // Fills the path just made and inks its outline, `w` wide.
  function inked(g, colour, w) {
    g.fillStyle = colour;
    g.fill();
    g.lineWidth = w;
    g.strokeStyle = INK;
    g.stroke();
  }

  // The path of a limb from a to b, wa and wb wide, with round ends.
  function capsule(g, ax, ay, bx, by, wa, wb) {
    var a = Math.atan2(by - ay, bx - ax);
    g.beginPath();
    g.arc(bx, by, Math.max(wb / 2, 0.0005), a - PI / 2, a + PI / 2);
    g.arc(ax, ay, Math.max(wa / 2, 0.0005), a + PI / 2, a + PI * 1.5);
    g.closePath();
  }

  // A cel-shaded limb: inked, filled, and its shaded side (to the right of the way from a to b
  // when `side` is 1) in the darker tone. The shade stays inside the limb, so nothing is clipped.
  function limb(g, ax, ay, bx, by, wa, wb, colour, shade, ol, side) {
    var dx = bx - ax, dy = by - ay, d = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / d * (side || 1), ny = dx / d * (side || 1);
    capsule(g, ax, ay, bx, by, wa, wb);
    inked(g, colour, ol * 2);
    g.fill();
    if (shade) {
      capsule(g, ax + nx * wa * 0.24, ay + ny * wa * 0.24, bx + nx * wb * 0.24, by + ny * wb * 0.24, wa * 0.5, wb * 0.5);
      g.fillStyle = shade;
      g.fill();
    }
  }

  // Points along the curve from a past the pull of b to c, as x0, y0, x1, y1, ...
  function curve(ax, ay, bx, by, cx, cy, n) {
    var p = [], i, t, u;
    for (i = 0; i <= n; i++) {
      t = i / n;
      u = 1 - t;
      p.push(u * u * ax + 2 * u * t * bx + t * t * cx, u * u * ay + 2 * u * t * by + t * t * cy);
    }
    return p;
  }

  // The outline of a band along a spine (x0, y0, x1, y1, ...) that is w(t) wide to either side,
  // t going 0..1 along it: a lock of hair, a scarf, a tail, a trail of flame.
  function band(g, p, w) {
    var n = p.length / 2, i, a, b, dx, dy, d, half, ox = [], oy = [];
    for (i = 0; i < n; i++) {
      a = Math.max(0, i - 1);
      b = Math.min(n - 1, i + 1);
      dx = p[b * 2] - p[a * 2];
      dy = p[b * 2 + 1] - p[a * 2 + 1];
      d = Math.sqrt(dx * dx + dy * dy) || 1;
      half = w(i / (n - 1));
      ox.push(-dy / d * half);
      oy.push(dx / d * half);
    }
    g.beginPath();
    g.moveTo(p[0] + ox[0], p[1] + oy[0]);
    for (i = 1; i < n; i++) g.lineTo(p[i * 2] + ox[i], p[i * 2 + 1] + oy[i]);
    for (i = n - 1; i >= 0; i--) g.lineTo(p[i * 2] - ox[i], p[i * 2 + 1] - oy[i]);
    g.closePath();
  }

  // The path of a tongue of flame w wide that stands h high on (x, y), its tip bent `bend` widths
  // to the side. `round` closes it below with a belly, for a fireball; else it stands on a line.
  function flame(g, x, y, w, h, bend, round) {
    var tx = x + bend * w, ty = y - h;
    g.beginPath();
    g.moveTo(x - w * 0.5, y);
    g.bezierCurveTo(x - w * 0.66, y - h * 0.36, x - w * 0.16 + bend * w * 0.5, y - h * 0.6, tx, ty);
    g.bezierCurveTo(x + w * 0.08 + bend * w * 0.4, y - h * 0.52, x + w * 0.7, y - h * 0.32, x + w * 0.5, y);
    if (round) g.bezierCurveTo(x + w * 0.5, y + w * 0.62, x - w * 0.5, y + w * 0.62, x - w * 0.5, y);
    g.closePath();
  }

  // A glint with four points, r long, the way a highlight is drawn.
  function glint(g, x, y, r, turn) {
    var i, a, q = r * 0.16;
    g.beginPath();
    for (i = 0; i < 8; i++) {
      a = turn + i * PI / 4;
      if (i === 0) g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      else g.lineTo(x + Math.cos(a) * (i % 2 ? q : r), y + Math.sin(a) * (i % 2 ? q : r));
    }
    g.closePath();
  }

  // A star of n points, between the radii r and r * inner: an impact, a burst behind a word.
  function star(g, x, y, r, inner, n, turn, seed) {
    var i, a, rr;
    g.beginPath();
    for (i = 0; i < n * 2; i++) {
      a = turn + i * PI / n;
      rr = i % 2 ? r * inner : r * (0.78 + 0.22 * hash(seed + i));
      if (i === 0) g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      else g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath();
  }

  // Heavy type with a thick dark edge and a thin light one inside it: readable over anything.
  // The caller sets textAlign and textBaseline.
  function type(g, text, x, y, px, colour, weightOf, light) {
    g.font = font(px, weightOf || 900);
    g.lineJoin = 'round';
    g.lineWidth = Math.max(4, px * 0.24);
    g.strokeStyle = INK;
    g.strokeText(text, x, y);
    if (light) {
      g.lineWidth = Math.max(2, px * 0.09);
      g.strokeStyle = light;
      g.strokeText(text, x, y);
    }
    g.fillStyle = colour;
    g.fillText(text, x, y);
  }

  // A plate with slanted ends, w x h about (x, y): what words and bars stand on.
  function slab(g, x, y, w, h, lean) {
    var s = h * (lean === undefined ? 0.28 : lean);
    g.beginPath();
    g.moveTo(x - w / 2 + s / 2, y - h / 2);
    g.lineTo(x + w / 2 + s / 2, y - h / 2);
    g.lineTo(x + w / 2 - s / 2, y + h / 2);
    g.lineTo(x - w / 2 - s / 2, y + h / 2);
    g.closePath();
  }

  // ---- the three sceneries ------------------------------------------------------------------------
  //
  // What each is painted with. sky: from the top of the screen down to the horizon. land: the
  // ground beside the road, from the horizon to the foot of the screen. haze: what the far end of
  // the road fades into. rim: the light that edges whoever stands in it. shade: a shadow on the road.
  // stone: what is built of rock there, its shaded side and its lit edge.
  //
  // The sky and the land shade from one colour to the next down the screen. They are painted as
  // narrow bands of flat colour, worked out once: a gradient across the whole screen costs a
  // canvas without a graphics chip two milliseconds a frame, the bands a tenth of one.
  var SKY_BAND = 6, LAND_BAND = 10, OVER = 80;

  // The colours of the bands from y0 to y1, `step` apart, through `stops` ([share, colour], ...).
  function shades(stops, y0, y1, step) {
    var out = [], y, t, i;
    for (y = y0; y < y1; y += step) {
      t = (y + step / 2 - y0) / (y1 - y0);
      for (i = 1; i < stops.length - 1 && t > stops[i][0]; i++) { /* the stretch t is in */ }
      out.push(blend(stops[i - 1][1], stops[i][1], clamp((t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]), 0, 1)));
    }
    return out;
  }
  // Paints them: each a pixel over the next, so that no seam shows when the picture shakes.
  function bands(g, cols, y0, step) {
    var i;
    for (i = 0; i < cols.length; i++) {
      g.fillStyle = cols[i];
      g.fillRect(-OVER, y0 + i * step, W + OVER * 2, step + 1);
    }
  }

  var SCENES = [
    { name: 'shrine road',
      sky: ['#3f2a7c', '#b8437f', '#ff8a52', '#ffd98a'], land: ['#c9727a', '#7c6a5c', '#46583f'], haze: [255, 190, 130],
      slabA: '#f0d2bd', slabB: '#e2bca9', seam: '#b48a84', kerb: '#9a6470', kerbLit: '#d7a898', verge: '#6f7f50',
      rim: '#ffd9a0', shade: 'rgba(84,32,70,0.42)', stone: ['#a38c9c', '#6a5674', '#d9c0b8'] },
    { name: 'ember cavern',
      sky: ['#0d0714', '#1d0d1c', '#4a1620', '#9a3018'], land: ['#7a2a1c', '#2c1622', '#150b16'], haze: [190, 70, 30],
      slabA: '#846c78', slabB: '#746069', seam: '#3d2a3a', kerb: '#3b2532', kerbLit: '#ff9a3c', verge: '#2a1826',
      rim: '#ffa25a', shade: 'rgba(12,4,14,0.55)', stone: ['#6c5568', '#3b2a44', '#c46a44'] },
    { name: 'sky bridge',
      sky: ['#060a26', '#111a52', '#27408a', '#5f83c8'], land: ['#93abe2', '#3d549f', '#131a4c'], haze: [130, 160, 230],
      slabA: '#ccd7f4', slabB: '#b3c1e8', seam: '#7483bd', kerb: '#4f5f9f', kerbLit: '#e6edff', verge: '#2b3a7c',
      rim: '#d3e4ff', shade: 'rgba(12,16,60,0.45)', stone: ['#8c9bd2', '#525f9e', '#d2dcfa'] }
  ];
  (function () {
    var i, s;
    for (i = 0; i < SCENES.length; i++) {
      s = SCENES[i];
      s.skyBands = shades([[0, s.sky[0]], [0.36, s.sky[0]], [0.58, s.sky[1]], [0.8, s.sky[2]], [1, s.sky[3]]], -OVER, HORIZON + 22, SKY_BAND);
      s.landBands = shades([[0, s.land[0]], [0.3, s.land[1]], [1, s.land[2]]], HORIZON, H + OVER, LAND_BAND);
    }
  })();

  // Half the width of the road, metres, and of the floor it opens into for a boss fight (she
  // moves 4.2 m either way there, and is a metre wide with her hair).
  var ROAD = 2.6, ARENA = 6.4;
  // What stands beside the road is drawn until it is this far behind her: nearer the eye it would fill the screen.
  var BEHIND = -3.6;
  // ... and it fades over the last metres of that, not to go out all at once. What spans the road
  // (a gate, a pylon) has gone as soon as she is through it: its pillars would frame the screen.
  var PASSING = 1.4, THROUGH = -0.3;
  // The length of a paving slab, and the width of the kerb.
  var SLAB = 3, KERB = 0.4;

  // What is drawn in the order of how far it is: f(g, c, a, b) at z.
  function add(c, z, f, a, b) { c.items.push({ z: z, n: c.items.length, f: f, a: a, b: b }); }

  // How much of a thing at z has come out of the haze, 0..1.
  function fade(z) { return Math.min(clamp((FADE_FROM - z) / (FADE_FROM - FADE_TO), 0, 1), clamp((z - BEHIND) / PASSING, 0, 1)); }

  // Takes the pen to (x, y, z) of the world and sets it to metres there, y down. Returns the
  // field units a metre is; the caller restores.
  function place(g, x, y, z) {
    var p = project(x, y, z);
    g.save();
    g.translate(p.x, p.y);
    g.scale(p.k, p.k);
    return p.k;
  }

  // The path of a piece of floor from x0 to x1 across and z0 to z1 ahead.
  function floor(g, x0, x1, z0, z1) {
    var a = scaleAt(z0), b = scaleAt(z1), ya = groundY(a), yb = groundY(b);
    g.beginPath();
    g.moveTo(W / 2 + x0 * b, yb);
    g.lineTo(W / 2 + x1 * b, yb);
    g.lineTo(W / 2 + x1 * a, ya);
    g.lineTo(W / 2 + x0 * a, ya);
    g.closePath();
  }
  // The same added to a path under way: many pieces, one fill.
  function floorMore(g, x0, x1, z0, z1) {
    var a = scaleAt(z0), b = scaleAt(z1), ya = groundY(a), yb = groundY(b);
    g.moveTo(W / 2 + x0 * b, yb);
    g.lineTo(W / 2 + x1 * b, yb);
    g.lineTo(W / 2 + x1 * a, ya);
    g.lineTo(W / 2 + x0 * a, ya);
    g.closePath();
  }

  // A line of hills or rocks along y, in one colour: peaks `step` apart, up to `amp` high,
  // slid `shift` units to the left. `sharp` 1: crags, 0: hills.
  function ridge(g, y, amp, step, shift, seed, colour, sharp, down) {
    var i = Math.floor(shift / step) - 1, x, h, way = down ? -1 : 1;
    g.beginPath();
    g.moveTo(-80, y + way * 60);
    for (; (x = i * step - shift) < W + step; i++) {
      h = amp * (0.35 + 0.65 * hash(i + seed));
      g.lineTo(x - step * 0.5, y - way * amp * 0.22 * hash(i * 3.7 + seed));
      if (sharp) g.lineTo(x, y - way * h);
      else g.quadraticCurveTo(x - step * 0.25, y - way * h, x, y - way * h * 0.92);
    }
    g.lineTo(W + 80, y + way * 60);
    g.closePath();
    g.fillStyle = colour;
    g.fill();
  }

  // A bank of cloud along y: round heads r big, slid `shift` to the left.
  function cloudBank(g, y, r, shift, seed, colour) {
    var step = r * 1.5, i = Math.floor(shift / step) - 1, x, rr;
    g.beginPath();
    for (; (x = i * step - shift) < W + step; i++) {
      rr = r * (0.6 + 0.7 * hash(i + seed));
      g.moveTo(x + rr, y);
      g.arc(x, y + r * 0.5 * hash(i * 1.9 + seed), rr, 0, TAU);
    }
    g.rect(-80, y, W + 160, r * 2.2);
    g.fillStyle = colour;
    g.fill();
  }

  // ---- 0: the shrine road at sunset ---------------------------------------------------------------

  function sunsetSky(g, c) {
    var sx = W / 2, sy = HORIZON - 52, i, x, y, w, drift = c.gone * 0.35 + c.now * 3;
    disc(g, sx, sy, 262, 'rgba(255,214,150,0.16)');
    disc(g, sx, sy, 212, 'rgba(255,226,160,0.26)');
    disc(g, sx, sy, 168, '#fff1c2');
    // The bars across a low sun.
    g.fillStyle = 'rgba(255,150,96,0.62)';
    for (i = 0; i < 4; i++) g.fillRect(sx - 172, sy + 34 + i * 30, 344, 5 + i * 4);
    // Streaks of cloud, lit from below.
    for (i = 0; i < 9; i++) {
      w = 150 + 260 * hash(i + 3);
      x = frac(hash(i) + drift * (0.0002 + 0.0001 * hash(i + 9))) * (W + 700) - 350;
      y = 118 + 150 * hash(i + 5);
      oval(g, x, y, w, 9 + 10 * hash(i + 7));
      g.fillStyle = i % 3 ? 'rgba(255,170,170,0.5)' : 'rgba(126,60,140,0.42)';
      g.fill();
      oval(g, x + w * 0.2, y + 6, w * 0.6, 5);
      g.fillStyle = 'rgba(255,224,170,0.55)';
      g.fill();
    }
    ridge(g, HORIZON + 6, 118, 330, c.gone * 0.5, 11, '#b95a86', 0);
    ridge(g, HORIZON + 8, 64, 210, c.gone * 1.1 + 90, 23, '#84407a', 0);
    // A pagoda on the nearer hills, now and then.
    g.fillStyle = '#84407a';
    for (i = Math.floor((c.gone * 1.1) / 760) - 1; (x = i * 760 + 300 - c.gone * 1.1) < W + 100; i++) {
      y = HORIZON - 24 - 20 * hash(i + 2);
      for (w = 0; w < 4; w++) {
        g.beginPath();
        g.moveTo(x - 34 + w * 6, y - w * 22);
        g.lineTo(x + 34 - w * 6, y - w * 22);
        g.lineTo(x + 16 - w * 3, y - w * 22 - 13);
        g.lineTo(x - 16 + w * 3, y - w * 22 - 13);
        g.closePath();
        g.fill();
        g.fillRect(x - 11 + w * 2, y - w * 22 - 22, 22 - w * 4, 10);
      }
      g.fillRect(x - 1.5, y - 112, 3, 26);
    }
    ridge(g, HORIZON + 10, 30, 64, c.gone * 2.4, 5, '#5c3160', 0);
  }

  // A vermilion gate over the road at z: `hw` is half the road it spans.
  function gate(g, c, z, hw) {
    var k = place(g, 0, 0, z), a = Math.min(fade(z), clamp((z - THROUGH) / PASSING + 1, 0, 1)), px = hw + 0.95, s, lw = weight(k) / k;
    g.globalAlpha *= a;
    for (s = -1; s <= 1; s += 2) {
      g.fillStyle = '#3a2238';                          // the foot of the pillar
      g.fillRect(s * px - 0.3, -0.5, 0.6, 0.5);
      g.fillStyle = '#ef4b2f';
      g.fillRect(s * px - 0.22, -4.6, 0.44, 4.2);
      g.fillStyle = '#a82a35';                          // its side away from the sun
      g.fillRect(s * px + (s < 0 ? -0.22 : 0.06), -4.6, 0.16, 4.2);
      g.fillStyle = c.pal.rim;
      g.fillRect(s * px + (s < 0 ? 0.16 : -0.22), -4.6, 0.06, 4.2);
    }
    g.fillStyle = '#d63d2c';                            // the lower beam, and the plaque
    g.fillRect(-px - 0.55, -4.0, px * 2 + 1.1, 0.3);
    g.fillStyle = '#8f2433';
    g.fillRect(-px - 0.55, -3.8, px * 2 + 1.1, 0.1);
    g.fillStyle = '#2f1c34';
    g.fillRect(-0.36, -4.62, 0.72, 0.64);
    g.fillStyle = '#ffd36a';
    g.fillRect(-0.26, -4.52, 0.52, 0.44);
    g.fillStyle = '#ef4b2f';                            // the upper beam, its ends turned up
    g.beginPath();
    g.moveTo(-px - 1.15, -5.12);
    g.quadraticCurveTo(0, -4.86, px + 1.15, -5.12);
    g.lineTo(px + 1.0, -4.62);
    g.quadraticCurveTo(0, -4.5, -px - 1.0, -4.62);
    g.closePath();
    g.fill();
    g.fillStyle = '#2f1c34';                            // ... and its dark cap
    g.beginPath();
    g.moveTo(-px - 1.3, -5.36);
    g.quadraticCurveTo(0, -5.06, px + 1.3, -5.36);
    g.lineTo(px + 1.15, -5.1);
    g.quadraticCurveTo(0, -4.84, -px - 1.15, -5.1);
    g.closePath();
    g.fill();
    g.strokeStyle = c.pal.rim;
    g.lineWidth = lw;
    g.beginPath();
    g.moveTo(-px - 1.3, -5.36);
    g.quadraticCurveTo(0, -5.06, px + 1.3, -5.36);
    g.stroke();
    g.restore();
  }

  // A stone lantern beside the road, its window lit.
  function lantern(g, c, x, z) {
    var k = place(g, x, 0, z), flick = 0.8 + 0.2 * Math.sin(c.now * 9 + z);
    g.globalAlpha *= fade(z);
    disc(g, 0, -1.3, 0.62, alpha(255, 196, 110, 0.16 * flick));
    g.fillStyle = '#7a6880';
    g.fillRect(-0.32, -0.2, 0.64, 0.2);
    g.fillRect(-0.12, -1.02, 0.24, 0.84);
    g.fillRect(-0.3, -1.14, 0.6, 0.14);
    g.fillStyle = '#a593a4';
    g.fillRect(-0.32, -0.2, 0.2, 0.2);
    g.fillRect(-0.12, -1.02, 0.08, 0.84);
    g.fillStyle = '#5d4a66';
    g.fillRect(-0.24, -1.52, 0.48, 0.4);
    g.fillStyle = alpha(255, 226, 150, 0.75 + 0.25 * flick);
    g.fillRect(-0.15, -1.46, 0.3, 0.28);
    g.fillStyle = '#7a6880';
    g.beginPath();
    g.moveTo(-0.5, -1.5);
    g.quadraticCurveTo(-0.2, -1.62, 0, -1.92);
    g.quadraticCurveTo(0.2, -1.62, 0.5, -1.5);
    g.closePath();
    g.fill();
    g.fillStyle = c.pal.rim;
    g.beginPath();
    g.moveTo(-0.5, -1.5);
    g.quadraticCurveTo(-0.2, -1.62, 0, -1.92);
    g.lineTo(-0.04, -1.8);
    g.quadraticCurveTo(-0.2, -1.58, -0.42, -1.5);
    g.closePath();
    g.fill();
    g.restore();
    return k;
  }

  // A cherry tree in bloom: `n` picks its shape.
  function cherry(g, c, x, z, n) {
    place(g, x, 0, z);
    var tall = 3.4 + 1.6 * hash(n), i, cx, cy, r, far = z > 34 ? 2 : 4, lean = (hash(n + 1) - 0.5) * 0.8;
    g.globalAlpha *= fade(z);
    g.fillStyle = '#4a2a3c';
    g.beginPath();
    g.moveTo(-0.3, 0);
    g.quadraticCurveTo(-0.1, -tall * 0.4, lean - 0.16, -tall * 0.72);
    g.lineTo(lean + 0.16, -tall * 0.72);
    g.quadraticCurveTo(0.14, -tall * 0.4, 0.34, 0);
    g.closePath();
    g.fill();
    for (i = 0; i < far; i++) {                          // the shaded underside of the blossom
      cx = lean + (hash(n * 7 + i) - 0.5) * 2.6;
      cy = -tall * 0.86 - (hash(n * 5 + i) - 0.35) * 1.3;
      r = 1.05 + 0.6 * hash(n * 3 + i);
      disc(g, cx, cy + 0.26, r, '#d9689e');
    }
    for (i = 0; i < far; i++) {
      cx = lean + (hash(n * 7 + i) - 0.5) * 2.6;
      cy = -tall * 0.86 - (hash(n * 5 + i) - 0.35) * 1.3;
      r = 1.05 + 0.6 * hash(n * 3 + i);
      disc(g, cx, cy, r, '#ff9fc4');
      disc(g, cx - r * 0.28, cy - r * 0.3, r * 0.56, '#ffc9de');
    }
    g.restore();
  }

  // ---- 1: the ember cavern ------------------------------------------------------------------------

  function cavernSky(g, c) {
    var i, x, w, shift = c.gone * 0.8, z, k, p, len;
    oval(g, W / 2, HORIZON + 4, 640, 120);
    g.fillStyle = 'rgba(255,104,36,0.22)';
    g.fill();
    oval(g, W / 2, HORIZON + 4, 360, 62);
    g.fillStyle = 'rgba(255,176,80,0.28)';
    g.fill();
    // Falls of lava down the far wall, between its crags.
    for (i = Math.floor(shift / 420) - 1; (x = i * 420 + 180 * hash(i + 31) - shift) < W + 60; i++) {
      w = 12 + 16 * hash(i + 4);
      g.fillStyle = '#ff7a22';
      g.fillRect(x - w / 2, 60, w, HORIZON - 50);
      g.fillStyle = '#ffd772';
      g.fillRect(x - w / 5, 60, w / 2.5, HORIZON - 50);
      g.fillStyle = 'rgba(255,240,190,0.8)';
      for (k = 0; k < 4; k++) g.fillRect(x - w / 8, 60 + frac(c.now * 0.5 + k * 0.25 + hash(i)) * (HORIZON - 60), w / 4, 16);
      oval(g, x, HORIZON + 6, w * 2.4, 12);
      g.fillStyle = 'rgba(255,190,90,0.5)';
      g.fill();
    }
    ridge(g, HORIZON + 8, 170, 250, shift, 17, '#2a1428', 1);
    ridge(g, HORIZON + 10, 86, 150, c.gone * 1.7 + 60, 41, '#1c0e1e', 1);
    // The roof, far off, and the teeth that hang from it nearer by.
    g.fillStyle = '#150a16';
    g.fillRect(-80, -80, W + 160, 172);
    ridge(g, 150, 92, 120, c.gone * 1.3, 53, '#150a16', 1, true);
    for (i = Math.floor((c.gone + FADE_FROM) / 4); (z = i * 4 - c.gone) > 8; i--) {
      x = (hash(i + 71) - 0.5) * 26;
      len = 2.5 + 4.5 * hash(i + 13);
      w = 0.7 + 0.8 * hash(i + 29);
      p = project(x, 12, z);
      g.fillStyle = '#1d0f1f';
      g.beginPath();
      g.moveTo(p.x - w * p.k, p.y - 20);
      g.lineTo(p.x + w * p.k, p.y - 20);
      g.lineTo(p.x + w * 0.2 * p.k, p.y + len * p.k);
      g.closePath();
      g.fill();
      g.fillStyle = '#6a2c26';                          // lit by the lava below
      g.beginPath();
      g.moveTo(p.x + w * 0.5 * p.k, p.y - 20);
      g.lineTo(p.x + w * p.k, p.y - 20);
      g.lineTo(p.x + w * 0.2 * p.k, p.y + len * p.k);
      g.closePath();
      g.fill();
    }
  }

  // The river of lava along one side (`s` -1 or 1) of the road.
  function lavaRiver(g, c, s) {
    var hw = c.hw, i, z, zw, mid, half, left = [], right = [], n = 14, t;
    for (i = 0; i <= n; i++) {
      t = i / n;
      z = NEAR + (FAR - NEAR) * t * t;                  // closer together near by, where it is big
      zw = z + c.gone;
      mid = hw + 3.3 + 1.1 * Math.sin(zw * 0.11 + s);
      half = 1.25 + 0.4 * Math.sin(zw * 0.23 + s * 2);
      left.push(project(s * (mid - half), 0, z));
      right.push(project(s * (mid + half), 0, z));
    }
    function path(inset) {
      g.beginPath();
      for (i = 0; i <= n; i++) g.lineTo(lerp(left[i].x, right[i].x, inset), left[i].y);
      for (i = n; i >= 0; i--) g.lineTo(lerp(right[i].x, left[i].x, inset), right[i].y);
      g.closePath();
    }
    path(-0.18);
    g.fillStyle = 'rgba(255,84,24,0.32)';
    g.fill();
    path(0);
    g.fillStyle = '#ff6a1c';
    g.fill();
    path(0.2);
    g.fillStyle = '#ffb22e';
    g.fill();
    path(0.38);
    g.fillStyle = '#ffe680';
    g.fill();
    // Crusts of dark rock drifting on it.
    g.fillStyle = '#5a1d1c';
    for (i = Math.floor((c.gone + 40) / 3.5); (z = i * 3.5 - c.gone) > NEAR; i--) {
      zw = z + c.gone;
      mid = hw + 3.3 + 1.1 * Math.sin(zw * 0.11 + s) + (hash(i + s) - 0.5) * 1.2;
      t = project(s * mid, 0, z);
      oval(g, t.x, t.y, t.k * (0.3 + 0.3 * hash(i)), t.k * 0.16 * flat(z) * 3);
      g.fill();
    }
  }

  // A cluster of glowing crystals beside the road.
  function crystals(g, c, x, z, n) {
    place(g, x, 0, z);
    var i, cx, h, w, tip, cyan = hash(n + 2) < 0.6;
    g.globalAlpha *= fade(z);
    oval(g, 0, 0, 1.3, 0.34);
    g.fillStyle = cyan ? 'rgba(80,230,255,0.2)' : 'rgba(255,100,214,0.2)';
    g.fill();
    for (i = 0; i < 3; i++) {
      cx = (i - 1) * 0.42 + (hash(n * 3 + i) - 0.5) * 0.2;
      h = 0.8 + 1.3 * hash(n * 5 + i) * (i === 1 ? 1.3 : 0.8);
      w = 0.2 + 0.12 * hash(n * 7 + i);
      tip = cx + (i - 1) * 0.3;
      g.fillStyle = cyan ? '#2a9fd6' : '#c43aa8';
      poly(g, [cx - w, 0, cx + w, 0, tip + w * 0.6, -h * 0.82, tip, -h, tip - w * 0.6, -h * 0.82]);
      g.fill();
      g.fillStyle = cyan ? '#9bf4ff' : '#ff9be6';
      poly(g, [cx - w, 0, cx - w * 0.1, 0, tip - w * 0.05, -h, tip - w * 0.6, -h * 0.82]);
      g.fill();
    }
    g.restore();
  }

  // A column of rock from floor to roof, well off the road.
  function column(g, c, x, z, n) {
    place(g, x, 0, z);
    var w = 1 + 0.9 * hash(n), lit = x < 0 ? 1 : -1;
    g.globalAlpha *= fade(z);
    g.fillStyle = '#1a0d1b';
    poly(g, [-w, 0, w, 0, w * 0.7, -2.6, w * 0.82, -5.4, w * 1.3, -9, -w * 1.3, -9, -w * 0.8, -5.4, -w * 0.66, -2.6]);
    g.fill();
    g.fillStyle = '#7a2f22';                            // the side that faces the lava
    poly(g, [lit * w, 0, lit * w * 0.7, 0, lit * w * 0.46, -2.6, lit * w * 0.6, -5.4, lit * w * 0.82, -5.4, lit * w * 0.7, -2.6]);
    g.fill();
    g.restore();
  }

  // ---- 2: the sky bridge at night -----------------------------------------------------------------

  function nightSky(g, c) {
    var i, x, y, a, s, z, p, r, mx = 1210, my = 196;
    for (i = 0; i < 64; i++) {
      x = hash(i + 100) * W;
      y = 6 + hash(i + 200) * (HORIZON - 30);
      a = 0.35 + 0.65 * Math.abs(Math.sin(c.now * (0.6 + hash(i)) + i));
      s = 1.6 + 2.2 * hash(i + 300);
      g.fillStyle = alpha(235, 242, 255, a);
      if (i % 8) g.fillRect(x - s / 2, y - s / 2, s, s);
      else { glint(g, x, y, s * 3.4, 0); g.fill(); }
    }
    disc(g, mx, my, 196, 'rgba(170,196,255,0.12)');
    disc(g, mx, my, 152, 'rgba(200,220,255,0.2)');
    disc(g, mx, my, 124, '#fdf6d9');
    g.fillStyle = '#eadfb6';
    oval(g, mx - 44, my - 30, 30, 24); g.fill();
    oval(g, mx + 36, my + 22, 40, 30); g.fill();
    oval(g, mx + 30, my - 62, 16, 12); g.fill();
    oval(g, mx - 52, my + 54, 20, 14); g.fill();
    cloudBank(g, HORIZON - 26, 44, c.gone * 0.4, 7, '#3c5ca6');
    cloudBank(g, HORIZON - 4, 34, c.gone * 0.9 + 50, 19, '#6583ca');
    cloudBank(g, HORIZON + 14, 24, c.gone * 1.8 + 20, 37, '#93abe2');
    // Paper lanterns adrift in the sky, rising as they go by.
    for (i = Math.floor((c.gone + FADE_FROM) / 5); (z = i * 5 - c.gone) > 1; i--) {
      x = (hash(i + 61) < 0.5 ? -1 : 1) * (c.hw + 2.5 + 11 * hash(i + 17));
      y = 4.2 + 5 * hash(i + 43) + 0.5 * Math.sin(c.now * 0.7 + i);
      p = project(x, y, z);
      r = 0.34 * p.k;
      a = fade(z);
      disc(g, p.x, p.y, r * 2.6, alpha(255, 170, 80, 0.16 * a));
      g.fillStyle = alpha(255, 150, 60, a);
      g.fillRect(p.x - r * 0.75, p.y - r, r * 1.5, r * 2);
      g.fillStyle = alpha(255, 222, 130, a);
      g.fillRect(p.x - r * 0.4, p.y - r * 0.55, r * 0.8, r * 1.3);
      g.fillStyle = alpha(92, 40, 50, a);
      g.fillRect(p.x - r * 0.85, p.y - r * 1.15, r * 1.7, r * 0.26);
    }
  }

  // The clouds far under the bridge, seen past its edges.
  function cloudsBelow(g, c) {
    var i, z, x, p, r;
    for (i = Math.floor((c.gone + 56) / 6); (z = i * 6 - c.gone) > NEAR + 1.4; i--) {
      x = (i % 2 ? -1 : 1) * (c.hw + 3.5 + 10 * hash(i + 5));
      p = project(x, -7, z);
      r = (3.4 + 2.4 * hash(i + 9)) * p.k;
      oval(g, p.x, p.y, r, r * 0.3);
      g.fillStyle = 'rgba(120,146,214,0.5)';
      g.fill();
      oval(g, p.x - r * 0.2, p.y - r * 0.1, r * 0.62, r * 0.2);
      g.fillStyle = 'rgba(196,212,250,0.55)';
      g.fill();
    }
  }

  // The rails of the bridge, one long piece a side, and its side face under the kerb.
  function rails(g, c) {
    var s, x, a = scaleAt(NEAR), b = scaleAt(FAR), h;
    for (s = -1; s <= 1; s += 2) {
      x = s * (c.hw + KERB + 0.12);
      for (h = 0; h < 2; h++) {
        g.beginPath();
        g.moveTo(W / 2 + x * b, groundY(b) - (0.5 + h * 0.5) * b);
        g.lineTo(W / 2 + x * a, groundY(a) - (0.5 + h * 0.5) * a);
        g.lineTo(W / 2 + x * a, groundY(a) - (0.4 + h * 0.5) * a);
        g.lineTo(W / 2 + x * b, groundY(b) - (0.4 + h * 0.5) * b);
        g.closePath();
        g.fillStyle = h ? '#dfe8ff' : '#7e90cc';
        g.fill();
      }
    }
  }
  function railPost(g, c, x, z) {
    place(g, x, 0, z);
    g.globalAlpha *= fade(z);
    g.fillStyle = '#5a6bb0';
    g.fillRect(-0.09, -1.1, 0.18, 1.1);
    g.fillStyle = '#e3ebff';
    g.fillRect(-0.09, -1.1, 0.06, 1.1);
    g.fillRect(-0.13, -1.18, 0.26, 0.1);
    g.restore();
  }

  // A lamp post with a paper lantern on its arm, leaning over the road from side `s`.
  function lampPost(g, c, s, z) {
    place(g, s * (c.hw + KERB + 0.2), 0, z);
    var sway = 0.05 * Math.sin(c.now * 1.4 + z);
    g.globalAlpha *= fade(z);
    disc(g, -s * 0.7 + sway, -2.72, 0.72, 'rgba(255,170,80,0.16)');
    g.fillStyle = '#34448a';
    g.fillRect(-0.08, -3.5, 0.16, 3.5);
    g.fillRect(s < 0 ? -0.08 : -0.78, -3.5, 0.86, 0.1);
    g.fillStyle = '#aebcf0';
    g.fillRect(s < 0 ? -0.08 : 0.03, -3.5, 0.05, 3.5);
    g.fillStyle = '#ff9a3c';
    oval(g, -s * 0.7 + sway, -2.72, 0.3, 0.42); g.fill();
    g.fillStyle = '#ffe08a';
    oval(g, -s * 0.7 + sway - 0.06, -2.76, 0.15, 0.27); g.fill();
    g.fillStyle = '#5a2a3c';
    g.fillRect(-s * 0.7 + sway - 0.2, -3.18, 0.4, 0.09);
    g.fillRect(-s * 0.7 + sway - 0.2, -2.35, 0.4, 0.09);
    g.fillRect(-s * 0.7 + sway - 0.01, -3.42, 0.02, 0.26);
    g.restore();
  }

  // Two towers and the pointed arch between them, over the bridge.
  function pylon(g, c, z, hw) {
    place(g, 0, 0, z);
    var px = hw + 1.5, s;
    g.globalAlpha *= Math.min(fade(z), clamp((z - THROUGH) / PASSING + 1, 0, 1));
    for (s = -1; s <= 1; s += 2) {
      g.fillStyle = '#263572';
      g.fillRect(s * px - 0.55, -7.2, 1.1, 7.2);
      g.fillStyle = '#9db2ea';
      g.fillRect(s * px + (s < 0 ? 0.36 : -0.55), -7.2, 0.19, 7.2);
      g.fillStyle = '#ffd772';
      g.fillRect(s * px - 0.14, -5.2, 0.28, 0.5);
      g.fillRect(s * px - 0.14, -3.6, 0.28, 0.5);
      g.fillStyle = '#263572';
      poly(g, [s * px - 0.75, -7.2, s * px + 0.75, -7.2, s * px, -8.6]);
      g.fill();
    }
    g.fillStyle = '#263572';
    g.beginPath();
    g.moveTo(-px + 0.5, -5.6);
    g.quadraticCurveTo(-px * 0.4, -6.6, 0, -7.5);
    g.quadraticCurveTo(px * 0.4, -6.6, px - 0.5, -5.6);
    g.lineTo(px - 0.5, -6.5);
    g.quadraticCurveTo(px * 0.4, -7.3, 0, -8.1);
    g.quadraticCurveTo(-px * 0.4, -7.3, -px + 0.5, -6.5);
    g.closePath();
    g.fill();
    g.strokeStyle = '#9db2ea';
    g.lineWidth = 0.08;
    g.beginPath();
    g.moveTo(-px + 0.5, -5.6);
    g.quadraticCurveTo(-px * 0.4, -6.6, 0, -7.5);
    g.quadraticCurveTo(px * 0.4, -6.6, px - 0.5, -5.6);
    g.stroke();
    g.restore();
  }

  // ---- the sky, the land and the road ---------------------------------------------------------

  function backdrop(g, c) {
    var pal = c.pal, low = c.scene === 2 ? 3 : 1;
    bands(g, pal.skyBands, -OVER, SKY_BAND);
    if (c.scene === 0) sunsetSky(g, c);
    else if (c.scene === 1) cavernSky(g, c);
    else nightSky(g, c);
    // The land begins a little under the horizon, where the far hills (or the clouds) end.
    bands(g, pal.landBands.slice(low), HORIZON + low * LAND_BAND, LAND_BAND);
    if (c.scene === 1) {
      lavaRiver(g, c, -1);
      lavaRiver(g, c, 1);
    } else if (c.scene === 2) {
      cloudsBelow(g, c);
    }
  }

  // How thick the haze over the far end of the road is, in bands of ten units down from the horizon.
  var HAZE = [0.9, 0.84, 0.76, 0.67, 0.57, 0.47, 0.37, 0.28, 0.2, 0.13, 0.07, 0.03];

  // The road: slabs that go by underfoot, their seams, and a kerb along either side.
  function road(g, c) {
    var pal = c.pal, hw = c.hw, i, z0, z1, first = Math.floor((c.gone + NEAR) / SLAB), last = Math.floor((c.gone + FAR) / SLAB), x, k;
    if (c.scene === 0) {
      g.fillStyle = pal.verge;
      floor(g, -hw - KERB - 1.5, hw + KERB + 1.5, NEAR, FAR);
      g.fill();
    } else if (c.scene === 2) {
      g.fillStyle = '#1c2760';                          // the side of the deck
      floor(g, -hw - KERB - 0.16, hw + KERB + 0.16, NEAR, FAR);
      g.fill();
    }
    g.fillStyle = pal.slabA;
    floor(g, -hw, hw, NEAR, FAR);
    g.fill();
    g.fillStyle = pal.slabB;
    g.beginPath();
    for (i = last; i >= first; i--) {
      if (!(i & 1)) continue;
      z0 = Math.max(NEAR, i * SLAB - c.gone);
      z1 = Math.min(FAR, (i + 1) * SLAB - c.gone);
      if (z1 > z0) floorMore(g, -hw, hw, z0, z1);
    }
    g.fill();
    // The seams: across at every slab, and two along each, set off from row to row.
    g.fillStyle = pal.seam;
    g.beginPath();
    for (i = last; i >= first; i--) {
      z0 = i * SLAB - c.gone;
      if (z0 > NEAR && z0 < 44) floorMore(g, -hw, hw, z0 - 0.035, z0 + 0.035);
      if (z0 > 30) continue;
      z1 = Math.min(FAR, z0 + SLAB);
      z0 = Math.max(NEAR, z0);
      if (z1 <= z0) continue;
      x = hw * (0.3 + 0.16 * hash(i));
      floorMore(g, -x - 0.03, -x + 0.03, z0, z1);
      x = hw * (0.3 + 0.16 * hash(i + 0.5));
      floorMore(g, x - 0.03, x + 0.03, z0, z1);
    }
    g.fill();
    // The kerbs: a lit top, a dark face towards the road, and blocks that go by.
    g.fillStyle = pal.kerbLit;
    floor(g, -hw - KERB, -hw, NEAR, FAR);
    g.fill();
    floor(g, hw, hw + KERB, NEAR, FAR);
    g.fill();
    g.fillStyle = pal.kerb;
    g.beginPath();
    for (i = last; i >= first; i--) {
      z0 = Math.max(NEAR, i * SLAB - c.gone + (c.scene === 1 ? SLAB * 0.72 : SLAB * 0.5));
      z1 = Math.min(FAR, (i + 1) * SLAB - c.gone);
      if (z1 <= z0) continue;
      floorMore(g, -hw - KERB, -hw, z0, z1);
      floorMore(g, hw, hw + KERB, z0, z1);
    }
    floorMore(g, -hw - 0.07, -hw, NEAR, FAR);
    floorMore(g, hw, hw + 0.07, NEAR, FAR);
    g.fill();
    // The far end of it melts into the light at the horizon.
    for (i = 0; i < HAZE.length; i++) {
      g.fillStyle = alpha(pal.haze[0], pal.haze[1], pal.haze[2], HAZE[i]);
      g.fillRect(-OVER, HORIZON + i * 10, W + OVER * 2, 10);
    }
    if (c.scene === 2) rails(g, c);
  }

  // What stands beside the road and rushes past: each scenery's own, every so many metres.
  function gateItem(g, c, z, hw) { gate(g, c, z, hw); }
  function lanternItem(g, c, z, x) { lantern(g, c, x, z); }
  function cherryItem(g, c, z, o) { cherry(g, c, o.x, z, o.n); }
  function crystalItem(g, c, z, o) { crystals(g, c, o.x, z, o.n); }
  function columnItem(g, c, z, o) { column(g, c, o.x, z, o.n); }
  function postItem(g, c, z, x) { railPost(g, c, x, z); }
  function lampItem(g, c, z, s) { lampPost(g, c, s, z); }
  function pylonItem(g, c, z, hw) { pylon(g, c, z, hw); }

  // Adds everything of one kind: one every `step` metres along the road, from where they come out
  // of the haze to just behind the eye.
  function along(c, step, offset, each) {
    var i, z;
    for (i = Math.floor((c.gone + FADE_FROM - offset) / step); (z = i * step + offset - c.gone) > BEHIND; i--) each(i, z);
  }

  function roadside(c) {
    var hw = c.hw, open = c.wide > 0.5;
    if (c.scene === 0) {
      // Over a boss fight's floor no gate: it would stand across the boss's face.
      if (!open) along(c, 21, 9, function (i, z) { add(c, z, gateItem, hw); });
      along(c, 10.5, 3, function (i, z) { add(c, z, lanternItem, (i % 2 ? -1 : 1) * (hw + KERB + 0.75)); });
      along(c, 5, 0, function (i, z) {
        add(c, z + 2 * hash(i), cherryItem, { x: (i % 2 ? -1 : 1) * (hw + 3.6 + 4.5 * hash(i + 40)), n: i });
      });
    } else if (c.scene === 1) {
      along(c, 5.5, 2, function (i, z) {
        add(c, z, crystalItem, { x: (i % 2 ? -1 : 1) * (hw + KERB + 0.5 + 0.5 * hash(i + 8)), n: i });
      });
      along(c, 13, 6, function (i, z) {
        add(c, z, columnItem, { x: (i % 2 ? 1 : -1) * (hw + 7.5 + 3 * hash(i + 3)), n: i });
      });
    } else {
      along(c, 3, 0, function (i, z) {
        add(c, z, postItem, -hw - KERB - 0.12);
        add(c, z, postItem, hw + KERB + 0.12);
      });
      along(c, 12, 5, function (i, z) { add(c, z, lampItem, i % 2 ? -1 : 1); });
      if (!open) along(c, 36, 20, function (i, z) { add(c, z, pylonItem, hw); });
    }
  }

  // What drifts through the air of each scenery, over everything in the world: petals, sparks,
  // motes of light. It streams out from the vanishing point as she runs.
  function ambience(g, c) {
    var i, t, a, r, x, y, s, n = c.scene === 1 ? 30 : 26, turn;
    for (i = 0; i < n; i++) {
      t = frac(hash(i + 500) + c.gone * (0.012 + 0.01 * hash(i + 600)) + c.now * (0.02 + 0.03 * hash(i + 700)));
      a = hash(i + 800) * TAU + 0.3 * Math.sin(c.now * 0.8 + i);
      r = 40 + t * t * 1050;
      x = W / 2 + Math.cos(a) * r * 1.25;
      y = HORIZON + 40 + Math.sin(a) * r * 0.8;
      s = 2 + t * 9;
      if (y < 104 || y > H + 20 || x < -20 || x > W + 20) continue;
      if (c.scene === 0) {
        turn = c.now * (1.5 + hash(i)) + i;
        g.save();
        g.translate(x, y);
        g.rotate(turn);
        oval(g, 0, 0, s, s * (0.3 + 0.25 * Math.abs(Math.sin(turn * 1.3))));
        g.fillStyle = i % 3 ? '#ffc4dc' : '#ff9fc4';
        g.fill();
        g.restore();
      } else if (c.scene === 1) {
        y -= frac(c.now * (0.1 + 0.1 * hash(i)) + hash(i + 900)) * 160;      // sparks also rise
        g.fillStyle = i % 4 ? alpha(255, 170, 60, 0.9 - t * 0.4) : alpha(255, 236, 150, 0.95);
        g.fillRect(x - s * 0.3, y - s * 0.3, s * 0.6, s * 0.6);
      } else {
        g.fillStyle = alpha(220, 234, 255, 0.25 + 0.5 * Math.abs(Math.sin(c.now * 2 + i)));
        g.fillRect(x - s * 0.25, y - s * 0.25, s * 0.5, s * 0.5);
      }
    }
  }

  // ---- the heroine ------------------------------------------------------------------------------
  //
  // A girl with silver twin tails tied in coral ribbons, a long cyan scarf, a short blue jacket,
  // a white skirt, dark over-knee socks and coral trainers; a yellow water tank on her back and
  // a white water blaster in her right hand. Cool colours throughout, so that she stands out
  // against every scenery's fire.
  var HERO = {
    hair: '#e9e3fc', hairShade: '#a79edb', hairLight: '#ffffff', skin: '#ffdcc6', skinShade: '#eb9f8f',
    jacket: '#3168ec', jacketShade: '#1d3da0', white: '#f6f8ff', whiteShade: '#b3c2ea',
    sock: '#2b3568', sockShade: '#171c44', coral: '#ff5d73', coralShade: '#c7385a',
    scarf: '#36d9ff', scarfShade: '#1792d4', tank: '#ffd23f', tankShade: '#d8951f',
    water: '#86ecff', waterDeep: '#23a9ee', eye: '#2386f0', eyeDeep: '#143c9c', eyeLight: '#7fe6ff'
  };

  // She is drawn from a little doll of joints in metres (x right, y up, z ahead), seen from behind
  // and above: a joint a metre further ahead is drawn this much of a metre higher.
  var DEPTH = 0.34;
  var THIGH = 0.42, SHIN = 0.44, SHOE = 0.21, TORSO = 0.44, ARM = 0.235, HEAD = 0.18;
  // Seconds the blaster kicks for after a squirt.
  var RECOIL = 0.22;

  // Where the elbow is, between a shoulder and a hand, bent towards `out`.
  function elbowOf(a, b, out) {
    var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    var h = Math.sqrt(Math.max(0, ARM * ARM - d * d / 4)), n = Math.sqrt(out[0] * out[0] + out[1] * out[1] + out[2] * out[2]) || 1;
    return [(a[0] + b[0]) / 2 + out[0] / n * h, (a[1] + b[1]) / 2 + out[1] / n * h, (a[2] + b[2]) / 2 + out[2] / n * h];
  }

  // A twin tail, a scarf end: a band from `from` by `mid` to `to` (joints), with a wave of
  // `wave` metres running down it. Filled, shaded along `inner` (-1 or 1: the side of the shade)
  // and inked.
  function streamer(g, from, mid, to, wide, wave, phase, colour, shade, ol, inner, shine) {
    var p = curve(from[0], -(from[1] + from[2] * DEPTH), mid[0], -(mid[1] + mid[2] * DEPTH), to[0], -(to[1] + to[2] * DEPTH), 9), i, t;
    for (i = 1; i <= 9; i++) {
      t = i / 9;
      p[i * 2] += wave * t * Math.sin(t * 5 - phase);
    }
    band(g, p, wide);
    g.fillStyle = colour;
    g.fill();
    band(g, p, function (t) { return wide(t) * 0.5; });
    g.save();
    g.translate(inner * wide(0.3) * 0.26, wide(0.3) * 0.14);
    g.fillStyle = shade;
    g.fill();
    g.restore();
    if (shine) {
      band(g, p.slice(4, 8), function () { return wide(0.28) * 0.86; });
      g.fillStyle = shine;
      g.fill();
    }
    band(g, p, wide);
    g.lineWidth = ol;
    g.strokeStyle = INK;
    g.stroke();
  }

  function tailWide(t) { return 0.074 * Math.pow(Math.sin(PI * Math.pow(t, 0.5)), 0.7) + 0.004; }
  function scarfWide(t) { return 0.05 * (1 - 0.3 * t) * (t < 0.08 ? 0.5 + t * 6 : 1); }

  // Her water blaster, from its grip towards `dir`; `kick` 0..1: it has just squirted.
  function blaster(g, grip, dir, ol, kick) {
    var bx = grip[0] - dir[0] * 0.16, by = -(grip[1] - dir[1] * 0.16 + (grip[2] - dir[2] * 0.16) * DEPTH);
    var mx = grip[0] + dir[0] * 0.46, my = -(grip[1] + dir[1] * 0.46 + (grip[2] + dir[2] * 0.46) * DEPTH);
    var dx = mx - bx, dy = my - by, d = Math.sqrt(dx * dx + dy * dy) || 1, nx = dy / d, ny = -dx / d;
    if (ny > 0) { nx = -nx; ny = -ny; }                  // its little tank rides on top
    limb(g, bx + dx * 0.55, by + dy * 0.55, mx, my, 0.075, 0.065, HERO.scarf, HERO.scarfShade, ol, 1);
    limb(g, bx, by, bx + dx * 0.7, by + dy * 0.7, 0.16, 0.13, HERO.white, HERO.whiteShade, ol, ny < 0 ? -1 : 1);
    g.beginPath();
    g.arc(bx + dx * 0.34 + nx * 0.1, by + dy * 0.34 + ny * 0.1, 0.072, 0, TAU);
    inked(g, HERO.water, ol);
    disc(g, bx + dx * 0.34 + nx * 0.115 - 0.02, by + dy * 0.34 + ny * 0.115 - 0.02, 0.024, '#ffffff');
    g.beginPath();
    g.arc(mx, my, 0.048, 0, TAU);
    inked(g, HERO.coral, ol);
    if (kick > 0) {
      star(g, mx + dx / d * 0.1, my + dy / d * 0.1, 0.1 + 0.16 * kick, 0.45, 6, kick * 3, 3);
      g.fillStyle = '#ffffff';
      g.fill();
      g.lineWidth = ol;
      g.strokeStyle = HERO.waterDeep;
      g.stroke();
    }
  }

  // The heroine as the camera sees her: from behind. r: the view's runner.
  function heroine(g, c, z, r) {
    var x = clamp(num(r.x, 0), -9, 9), y = clamp(num(r.y, 0), 0, 9), ph = num(r.stride, 0) * TAU, slant = clamp(num(r.slant, 0), -1, 1);
    var hurt = unit(r.hurt), kick = clamp(1 - Math.max(0, num(r.shot, 99)) / RECOIL, 0, 1), now = c.now;
    var mode = r.mood === 'down' ? 'down' : (r.mood === 'cheer' ? 'cheer' : (r.air ? 'air' : (r.moving ? 'run' : (c.fight ? 'aim' : 'wait'))));
    var foot = project(x, 0, 0), p = project(x, y, 0), k = p.k, ol = weight(k) / k, rim = c.pal.rim;
    var th = [0.06, -0.04], bd = [0.08, 0.08], spread = 0.05, hipY = 0.84, fl = 0.14, breath = Math.sin(now * 2.6), bounce = 0;
    var i, s, sp, a2, low = 9, lift, hip = [], knee = [], ankle = [], toe = [], hipC, chest, head, sh = [], hand = [], elbow = [];
    var lean = 0, out = [0.75, -0.2, -0.6], aim = [0.1, -0.85, 0.5], amp, sw, sway, root, mid, end, cx, cy, hx, hy, order, turn, j, pts;

    // The pose: how the thighs swing and the knees bend, how far she leans into it.
    if (mode === 'run') {
      for (i = 0; i < 2; i++) {
        sp = ph + i * PI;
        th[i] = 0.15 - 0.9 * Math.sin(sp);
        bd[i] = 0.25 + 1.0 * (1 - Math.cos(sp - 1));
      }
      spread = 0.02;
      fl = 0.34;
      lean = 0.035 * Math.sin(ph);
    } else if (mode === 'air') {
      th = [0.45, -0.25];
      bd = [2.2, 1.35];
      spread = 0.07;
      fl = 0.3;
    } else if (mode === 'aim') {
      th = [0.22, -0.2];
      bd = [0.36, 0.3];
      spread = 0.17;
      fl = 0.16 - kick * 0.12;
    } else if (mode === 'cheer') {
      bounce = Math.abs(Math.sin(now * 5));
      th = [0.1, -0.45 * bounce];
      bd = [0.1, 1.5 * bounce];
      fl = -0.1;
    } else if (mode === 'down') {
      th = [1.5, 1.5];
      bd = [2.7, 2.7];
      spread = 0.12;
      hipY = 0.3;
      fl = 0.72;
    } else {
      fl = 0.15 + 0.025 * breath;
    }
    for (i = 0; i < 2; i++) {
      s = i ? 1 : -1;
      hip[i] = [s * 0.085 + lean, hipY, 0];
      knee[i] = [hip[i][0] + s * spread * 0.5, hipY - THIGH * Math.cos(th[i]), THIGH * Math.sin(th[i])];
      a2 = th[i] - bd[i];
      ankle[i] = [knee[i][0] + s * spread * 0.5, knee[i][1] - SHIN * Math.cos(a2), knee[i][2] + SHIN * Math.sin(a2)];
      toe[i] = [ankle[i][0] + s * 0.015, ankle[i][1] + SHOE * Math.sin(a2), ankle[i][2] + SHOE * Math.cos(a2)];
      low = Math.min(low, ankle[i][1] - 0.04, toe[i][1] - 0.035, mode === 'down' ? knee[i][1] - 0.06 : 9);
    }
    // The lowest foot is on the ground (or, in a leap, as high as she is): that is all her bobbing.
    lift = -low + (mode === 'cheer' ? 0.28 * bounce : 0);
    for (i = 0; i < 2; i++) { hip[i][1] += lift; knee[i][1] += lift; ankle[i][1] += lift; toe[i][1] += lift; }
    hipC = [lean, hipY + lift, 0];
    chest = [lean * 0.4, hipC[1] + TORSO * Math.cos(fl) + (mode === 'wait' ? 0.012 * breath : 0), TORSO * Math.sin(fl)];
    head = [lean * 0.2, chest[1] + (mode === 'down' ? 0.16 : 0.235), chest[2] + (mode === 'down' ? 0.16 : 0.03)];
    for (i = 0; i < 2; i++) {
      s = i ? 1 : -1;
      sh[i] = [chest[0] + s * 0.17, chest[1] - 0.01 + (mode === 'run' ? s * 0.012 * Math.sin(ph) : 0), chest[2] + (mode === 'run' ? s * 0.05 * Math.sin(ph) : 0)];
      if (mode === 'run') {
        sw = Math.sin(ph + i * PI);
        amp = i ? 0.55 : 1;                              // the hand with the blaster swings less
        hand[i] = [sh[i][0] + s * (0.11 + (i ? 0.05 : 0)), sh[i][1] - 0.24 + 0.17 * sw * amp, sh[i][2] + 0.06 + 0.36 * sw * amp];
      } else if (mode === 'air') {
        hand[i] = i ? [sh[i][0] + 0.2, sh[i][1] + 0.05, sh[i][2] + 0.2] : [sh[i][0] - 0.24, sh[i][1] + 0.3, sh[i][2] + 0.1];
      } else if (mode === 'aim') {
        hand[i] = i ? [0.36, chest[1] + 0.2 - kick * 0.04, chest[2] + 0.3 - kick * 0.12] : [0.2, chest[1] + 0.1, chest[2] + 0.42 - kick * 0.1];
      } else if (mode === 'cheer') {
        hand[i] = i ? [sh[i][0] + 0.12, sh[i][1] + 0.42, sh[i][2] + 0.05] : [sh[i][0] - 0.2, sh[i][1] + 0.08 + 0.3 * bounce, sh[i][2] + 0.1];
      } else if (mode === 'down') {
        hand[i] = [sh[i][0] + s * 0.2, 0.04, sh[i][2] + 0.12];
      } else {
        hand[i] = [sh[i][0] + s * 0.08, sh[i][1] - 0.44, sh[i][2] + 0.07];
      }
    }
    if (mode === 'aim') { out = [0.6, -0.75, -0.2]; aim = [0.02, 0.5, 0.87]; }
    else if (mode === 'cheer') { out = [0.9, -0.2, -0.3]; aim = [0.2, 0.96, 0.1]; }
    else if (mode === 'run') aim = [0.35, -0.35, 0.87];
    else if (mode === 'air') aim = [0.25, 0.25, 0.93];
    else if (mode === 'down') aim = [0.9, 0, 0.4];
    for (i = 0; i < 2; i++) elbow[i] = elbowOf(sh[i], hand[i], [(i ? 1 : -1) * out[0], out[1], out[2]]);

    function X(v) { return v[0]; }
    function Y(v) { return -(v[1] + v[2] * DEPTH); }

    // Her shadow on the road: smaller the higher she is.
    oval(g, foot.x, foot.y, k * 0.44 * (1 - 0.45 * clamp(y / 2.2, 0, 1)), k * 0.44 * flat(0) * 0.7 * (1 - 0.45 * clamp(y / 2.2, 0, 1)));
    g.fillStyle = c.pal.shade;
    g.fill();

    g.save();
    // Hurt, she blinks while it wears off: but not in the first moment, when the hit itself is shown.
    if (hurt > 0.02 && hurt < 0.86 && Math.floor(hurt * 13) % 2 === 1) g.globalAlpha *= 0.28;
    g.translate(p.x + (hurt > 0.75 ? Math.sin(hurt * 90) * 5 : 0), p.y);
    g.scale(k, k);
    g.rotate(slant * 0.2);
    g.lineJoin = 'round';

    function arm(i) {
      var side = i ? 1 : -1;
      limb(g, X(sh[i]), Y(sh[i]), X(elbow[i]), Y(elbow[i]), 0.115, 0.1, HERO.jacket, HERO.jacketShade, ol, side);
      limb(g, X(elbow[i]), Y(elbow[i]), X(hand[i]), Y(hand[i]), 0.1, 0.085, HERO.jacket, HERO.jacketShade, ol, side);
      g.beginPath();
      g.arc(lerp(X(elbow[i]), X(hand[i]), 0.84), lerp(Y(elbow[i]), Y(hand[i]), 0.84), 0.05, 0, TAU);
      inked(g, HERO.white, ol);
      g.beginPath();
      g.arc(X(hand[i]), Y(hand[i]), 0.048, 0, TAU);
      inked(g, HERO.skin, ol);
    }
    function leg(i) {
      var back = toe[i][1] - ankle[i][1] < -0.06;        // the sole is turned to the camera
      // What is nearer the camera is drawn bigger: a foot kicked up behind her shows its whole sole.
      var big = 1 + clamp(-ankle[i][2], 0, 0.5) * 0.7;
      limb(g, X(hip[i]), Y(hip[i]), X(knee[i]), Y(knee[i]), 0.15, 0.118, HERO.skin, HERO.skinShade, ol, 1);
      limb(g, lerp(X(hip[i]), X(knee[i]), 0.8), lerp(Y(hip[i]), Y(knee[i]), 0.8), X(knee[i]), Y(knee[i]), 0.128, 0.122, HERO.sock, HERO.sockShade, ol, 1);
      limb(g, X(knee[i]), Y(knee[i]), X(ankle[i]), Y(ankle[i]), 0.122, 0.085 * big, HERO.sock, HERO.sockShade, ol, 1);
      limb(g, X(ankle[i]), Y(ankle[i]), X(toe[i]), Y(toe[i]), 0.115 * big, 0.1 * big, HERO.coral, HERO.coralShade, ol, 1);
      if (back) {
        capsule(g, X(ankle[i]), Y(ankle[i]) + 0.01, X(toe[i]), Y(toe[i]) + 0.01, 0.075 * big, 0.065 * big);
        g.fillStyle = HERO.white;
        g.fill();
      } else {
        g.fillStyle = HERO.white;
        g.fillRect(X(ankle[i]) - 0.055, Y(ankle[i]) + 0.034, 0.11, 0.026);
      }
    }

    // What is ahead of her body goes first: the blaster and the arms that reach forward.
    if (hand[1][2] > chest[2] + 0.12 && mode !== 'down') blaster(g, hand[1], aim, ol, kick);
    for (i = 0; i < 2; i++) if (hand[i][2] > chest[2] + 0.1) arm(i);
    order = ankle[0][2] > ankle[1][2] ? [0, 1] : [1, 0];
    leg(order[0]);
    leg(order[1]);

    // The skirt: pleats that swing with her stride.
    cx = X(chest); cy = Y(chest); hx = X(hipC); hy = Y(hipC);
    sway = mode === 'run' ? 0.022 * Math.sin(ph * 2) : (mode === 'air' ? 0 : 0.008 * breath);
    pts = [hx - 0.13, hy - 0.15];
    for (j = 0; j <= 6; j++) pts.push(hx + (j - 3) * 0.078 + sway * (j % 2 ? 1 : -1), hy + (mode === 'air' ? 0.06 : 0.13) + (j % 2 ? 0.03 : 0));
    pts.push(hx + 0.13, hy - 0.15);
    poly(g, pts);
    inked(g, HERO.white, ol * 2);
    g.fill();
    g.fillStyle = HERO.whiteShade;
    for (j = 0; j < 6; j += 2) {
      poly(g, [hx - 0.1 + j * 0.036, hy - 0.15, pts[2 + j * 2], pts[3 + j * 2], pts[4 + j * 2], pts[5 + j * 2]]);
      g.fill();
    }
    poly(g, [hx + 0.04, hy - 0.15, pts[12], pts[13], pts[14], pts[15], hx + 0.13, hy - 0.15]);
    g.fill();

    // The jacket, from behind: short, with a white hem.
    g.beginPath();
    g.moveTo(cx - 0.07, cy - 0.075);
    g.quadraticCurveTo(cx - 0.19, cy - 0.07, cx - 0.21, cy + 0.02);
    g.lineTo(lerp(cx, hx, 0.5) - 0.165, lerp(cy, hy, 0.5));
    g.lineTo(hx - 0.14, hy - 0.13);
    g.lineTo(hx + 0.14, hy - 0.13);
    g.lineTo(lerp(cx, hx, 0.5) + 0.165, lerp(cy, hy, 0.5));
    g.lineTo(cx + 0.21, cy + 0.02);
    g.quadraticCurveTo(cx + 0.19, cy - 0.07, cx + 0.07, cy - 0.075);
    g.closePath();
    inked(g, HERO.jacket, ol * 2);
    g.fill();
    g.fillStyle = HERO.jacketShade;
    poly(g, [cx + 0.03, cy - 0.06, cx + 0.2, cy + 0.01, lerp(cx, hx, 0.5) + 0.16, lerp(cy, hy, 0.5), hx + 0.135, hy - 0.135, hx - 0.02, hy - 0.135]);
    g.fill();
    g.fillStyle = HERO.white;
    poly(g, [hx - 0.137, hy - 0.175, hx + 0.137, hy - 0.175, hx + 0.137, hy - 0.135, hx - 0.137, hy - 0.135]);
    g.fill();
    g.strokeStyle = rim;                                 // the light from ahead, along her shoulder
    g.lineWidth = 0.018;
    g.beginPath();
    g.moveTo(cx - 0.08, cy - 0.062);
    g.quadraticCurveTo(cx - 0.18, cy - 0.058, cx - 0.197, cy + 0.02);
    g.stroke();

    for (i = 0; i < 2; i++) if (hand[i][2] <= chest[2] + 0.1) arm(i);
    if (hand[1][2] <= chest[2] + 0.12 && mode !== 'down') blaster(g, hand[1], aim, ol, kick);

    // The scarf: round her neck, its two ends flying behind her.
    root = [0.02, chest[1] + 0.07, chest[2] - 0.09];
    for (i = 0; i < 2; i++) {
      if (mode === 'run') {
        mid = [-0.1 - i * 0.04, 0.02, -0.4];
        end = [-0.3 + i * 0.16 + 0.07 * Math.sin(ph * 2 + i), -0.03 - i * 0.12 + 0.05 * Math.sin(ph * 2 + 1 + i), -0.9 + i * 0.16];
      } else if (mode === 'air' || mode === 'cheer') {
        mid = [-0.1, 0.14, -0.2];
        end = [-0.24 + i * 0.13, 0.36 - i * 0.1 - (mode === 'cheer' ? 0.3 * (1 - bounce) : 0), -0.4];
      } else {
        sw = 0.03 * Math.sin(now * 1.7 + i) - slant * 0.14;
        mid = [-0.05 + sw * 0.4, -0.2, -0.1];
        end = [-0.1 + i * 0.09 + sw, -0.52 + i * 0.08, -0.1];
      }
      end = [root[0] + end[0], Math.max(0.03, root[1] + end[1]), root[2] + end[2]];
      streamer(g, root, [root[0] + mid[0], root[1] + mid[1], root[2] + mid[2]], end, scarfWide,
        mode === 'run' ? 0.07 : 0.025, mode === 'run' ? ph * 2 + i : now * 2 + i, HERO.scarf, HERO.scarfShade, ol, 1, null);
    }

    // The tank on her back, a hose from it to the blaster, and the water in it sloshing.
    turn = Math.atan2(cx - hx, hy - cy);
    g.strokeStyle = INK;
    g.lineWidth = 0.05;
    g.beginPath();
    g.moveTo(lerp(cx, hx, 0.62) + 0.07, lerp(cy, hy, 0.62));
    g.quadraticCurveTo(X(hand[1]) + 0.12, lerp(cy, hy, 0.8) + 0.08, X(hand[1]) + 0.02, Y(hand[1]) + 0.04);
    g.stroke();
    g.strokeStyle = HERO.waterDeep;
    g.lineWidth = 0.05 - ol * 1.6;
    g.stroke();
    g.save();
    g.translate(lerp(cx, hx, 0.4), lerp(cy, hy, 0.4));
    g.rotate(turn);
    g.fillStyle = INK;                                   // its straps
    g.fillRect(-0.15, -0.12, 0.3, 0.035);
    capsule(g, 0, -0.09, 0, 0.09, 0.215, 0.215);
    inked(g, HERO.tank, ol * 2);
    g.fill();
    capsule(g, 0.05, -0.08, 0.05, 0.09, 0.085, 0.085);
    g.fillStyle = HERO.tankShade;
    g.fill();
    capsule(g, 0, -0.07, 0, 0.08, 0.14, 0.14);
    inked(g, '#e9fbff', ol);
    sw = mode === 'run' ? 0.03 * Math.sin(ph * 2) : 0.012 * Math.sin(now * 3);
    g.fillStyle = HERO.waterDeep;
    g.beginPath();
    g.moveTo(-0.062, -0.02 - sw);
    g.lineTo(0.062, -0.02 + sw);
    g.lineTo(0.062, 0.09);
    g.arc(0, 0.085, 0.062, 0, PI);
    g.closePath();
    g.fill();
    g.fillStyle = HERO.water;
    poly(g, [-0.062, -0.02 - sw, 0.062, -0.02 + sw, 0.062, 0.01 + sw, -0.062, 0.01 - sw]);
    g.fill();
    g.fillStyle = '#ffffff';
    g.fillRect(-0.045, -0.1, 0.022, 0.1);
    g.fillStyle = HERO.coral;
    g.fillRect(-0.05, -0.245, 0.1, 0.05);
    g.lineWidth = ol;
    g.strokeStyle = INK;
    g.strokeRect(-0.05, -0.245, 0.1, 0.05);
    g.restore();

    // Her neck with the scarf round it, then the back of her head.
    cx = X(head); cy = Y(head);
    limb(g, X(chest), Y(chest) - 0.05, cx, cy + 0.08, 0.085, 0.08, HERO.skin, HERO.skinShade, ol, 1);
    oval(g, X(chest), Y(chest) - 0.085, 0.115, 0.06);
    inked(g, HERO.scarf, ol * 2);
    g.fill();
    oval(g, X(chest) + 0.03, Y(chest) - 0.07, 0.08, 0.04);
    g.fillStyle = HERO.scarfShade;
    g.fill();

    // The twin tails behind the head they hang from, streaming.
    for (i = 0; i < 2; i++) {
      s = i ? 1 : -1;
      root = [head[0] + s * 0.165, head[1] + 0.05, head[2] - 0.02];
      if (mode === 'run') {
        mid = [s * 0.3, 0.1, -0.3];
        end = [s * (0.52 + 0.07 * Math.sin(ph * 2 + i * 2)), 0.0 + 0.07 * Math.sin(ph * 2 + i), -1.05];
      } else if (mode === 'air') {
        mid = [s * 0.3, 0.26, -0.1];
        end = [s * 0.5, 0.62, -0.3];
      } else if (mode === 'cheer') {
        mid = [s * 0.3, -0.1 + 0.3 * bounce, -0.1];
        end = [s * 0.48, -0.5 + 0.8 * bounce, -0.2];
      } else if (mode === 'down') {
        mid = [s * 0.14, -0.2, 0];
        end = [s * 0.3, -0.62, -0.05];
      } else {
        sw = 0.03 * Math.sin(now * 1.6 + i) - slant * 0.16;
        mid = [s * 0.2 + sw * 0.4, -0.3, -0.05];
        end = [s * 0.17 + sw, -0.98, -0.1];
      }
      end = [root[0] + end[0], Math.max(0.04, root[1] + end[1]), root[2] + end[2]];
      streamer(g, root, [root[0] + mid[0], root[1] + mid[1], root[2] + mid[2]], end, tailWide,
        mode === 'run' ? 0.06 : (mode === 'air' ? 0.04 : 0.02), mode === 'run' ? ph * 2 + i * 1.7 : now * 2 + i, HERO.hair, HERO.hairShade, ol, -s, HERO.hairLight);
    }

    // The back of her head: a cap of hair with a jagged nape, a band of shine, a parting.
    g.beginPath();
    g.arc(cx, cy, HEAD, PI * 0.96, PI * 0.04);
    g.lineTo(cx + HEAD * 0.72, cy + HEAD * 0.86);
    g.lineTo(cx + HEAD * 0.42, cy + HEAD * 0.7);
    g.lineTo(cx + HEAD * 0.14, cy + HEAD * 1.02);
    g.lineTo(cx - HEAD * 0.14, cy + HEAD * 0.74);
    g.lineTo(cx - HEAD * 0.42, cy + HEAD * 0.98);
    g.lineTo(cx - HEAD * 0.72, cy + HEAD * 0.72);
    g.closePath();
    inked(g, HERO.hair, ol * 2);
    g.fill();
    g.beginPath();
    g.moveTo(cx + HEAD * 0.98, cy + HEAD * 0.12);
    g.lineTo(cx + HEAD * 0.72, cy + HEAD * 0.86);
    g.lineTo(cx + HEAD * 0.42, cy + HEAD * 0.7);
    g.lineTo(cx + HEAD * 0.14, cy + HEAD * 1.02);
    g.lineTo(cx - HEAD * 0.14, cy + HEAD * 0.74);
    g.lineTo(cx - HEAD * 0.42, cy + HEAD * 0.98);
    g.lineTo(cx - HEAD * 0.72, cy + HEAD * 0.72);
    g.lineTo(cx - HEAD * 0.98, cy + HEAD * 0.12);
    g.quadraticCurveTo(cx - HEAD * 0.3, cy + HEAD * 0.62, cx + HEAD * 0.2, cy + HEAD * 0.2);
    g.quadraticCurveTo(cx + HEAD * 0.6, cy - HEAD * 0.05, cx + HEAD * 0.98, cy + HEAD * 0.12);
    g.closePath();
    g.fillStyle = HERO.hairShade;
    g.fill();
    g.lineCap = 'butt';
    g.strokeStyle = HERO.hairLight;
    g.lineWidth = HEAD * 0.2;
    g.beginPath();
    g.arc(cx, cy + HEAD * 0.16, HEAD * 0.74, PI * 1.14, PI * 1.86);
    g.stroke();
    g.fillStyle = HERO.hair;                             // the shine is cut by the strands
    for (j = 0; j < 3; j++) {
      turn = PI * (1.3 + j * 0.2);
      poly(g, [cx + Math.cos(turn - 0.07) * HEAD * 0.87, cy + HEAD * 0.16 + Math.sin(turn - 0.07) * HEAD * 0.87,
        cx + Math.cos(turn + 0.07) * HEAD * 0.87, cy + HEAD * 0.16 + Math.sin(turn + 0.07) * HEAD * 0.87,
        cx + Math.cos(turn) * HEAD * 0.6, cy + HEAD * 0.16 + Math.sin(turn) * HEAD * 0.6]);
      g.fill();
    }
    g.strokeStyle = rim;
    g.lineWidth = 0.02;
    g.beginPath();
    g.arc(cx, cy, HEAD - ol - 0.008, PI * 1.02, PI * 1.62);
    g.stroke();
    g.strokeStyle = INK;
    g.lineWidth = ol;
    g.beginPath();
    g.moveTo(cx + 0.005, cy - HEAD);
    g.quadraticCurveTo(cx + 0.02, cy - HEAD * 0.7, cx - 0.005, cy - HEAD * 0.42);
    g.stroke();
    // A tuft that will not lie flat, and the ribbons that tie the tails.
    g.beginPath();
    g.moveTo(cx - 0.02, cy - HEAD + 0.01);
    g.quadraticCurveTo(cx + 0.0, cy - HEAD - 0.1, cx + 0.085, cy - HEAD - 0.085 + (mode === 'run' ? 0.012 * Math.sin(ph * 2) : 0));
    g.quadraticCurveTo(cx + 0.035, cy - HEAD - 0.045, cx + 0.03, cy - HEAD + 0.012);
    g.closePath();
    inked(g, HERO.hair, ol);
    for (i = 0; i < 2; i++) {
      s = i ? 1 : -1;
      hx = cx + s * 0.168;
      hy = cy - 0.05;
      poly(g, [hx, hy, hx + s * 0.085, hy - 0.075, hx + s * 0.1, hy + 0.005]);
      inked(g, HERO.coral, ol);
      poly(g, [hx, hy, hx + s * 0.02, hy - 0.1, hx - s * 0.05, hy - 0.06]);
      inked(g, HERO.coral, ol);
      g.beginPath();
      g.arc(hx, hy, 0.026, 0, TAU);
      inked(g, HERO.coralShade, ol);
    }
    if (mode === 'down') {                               // the blaster, let go of, beside her
      blaster(g, [0.5, 0.06, 0.1], aim, ol, 0);
    }
    g.restore();
  }

  // ---- her face ---------------------------------------------------------------------------------
  //
  // Seen only where a face belongs: in the cut-in when a boss is beaten or she is, and on the
  // game's card. The pen is at the middle of her face and one unit is half its width.
  // look: 'grin' (eyes wide, a big smile), 'wink', 'set' (the card: brows drawn, a tight smile),
  // 'shut' (beaten). `wind`: -1..1, which way her hair and scarf fly; t: seconds, for their waving.

  function eye(g, sx, look) {
    var cx = sx * 0.47, cy = 0.14, shut = look === 'shut' || (look === 'wink' && sx > 0);
    if (shut) {
      g.strokeStyle = INK;
      g.lineWidth = 0.075;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx - 0.25, cy + (look === 'shut' ? 0.02 : 0.1));
      g.quadraticCurveTo(cx, cy + (look === 'shut' ? 0.2 : -0.16), cx + 0.25, cy + (look === 'shut' ? 0.02 : 0.1));
      g.stroke();
      g.lineWidth = 0.04;
      g.beginPath();
      g.moveTo(cx + sx * 0.25, cy + (look === 'shut' ? 0.02 : 0.1));
      g.lineTo(cx + sx * 0.34, cy + (look === 'shut' ? 0.08 : 0.02));
      g.stroke();
      return;
    }
    oval(g, cx, cy + 0.02, 0.26, 0.29);
    g.fillStyle = '#ffffff';
    g.fill();
    oval(g, cx, cy + 0.04, 0.2, 0.27);
    g.fillStyle = HERO.eye;
    g.fill();
    g.save();                                            // the dark upper half of the iris, hard-edged
    g.translate(cx, cy + 0.04);
    g.scale(0.2, 0.27);
    g.beginPath();
    g.arc(0, 0, 1, PI, TAU);
    g.closePath();
    g.restore();
    g.fillStyle = HERO.eyeDeep;
    g.fill();
    oval(g, cx, cy + 0.19, 0.13, 0.09);
    g.fillStyle = HERO.eyeLight;
    g.fill();
    oval(g, cx, cy + 0.04, 0.075, 0.12);
    g.fillStyle = '#0b1b52';
    g.fill();
    disc(g, cx - 0.085, cy - 0.08, 0.08, '#ffffff');
    disc(g, cx + 0.09, cy + 0.17, 0.038, '#ffffff');
    // The lash: a thick dark crescent over the eye, flicked up at the outer corner.
    g.beginPath();
    g.moveTo(cx - sx * 0.3, cy - 0.02);
    g.quadraticCurveTo(cx - sx * 0.05, cy - 0.4, cx + sx * 0.3, cy - 0.1);
    g.lineTo(cx + sx * 0.4, cy - 0.2);
    g.lineTo(cx + sx * 0.33, cy + 0.02);
    g.quadraticCurveTo(cx - sx * 0.02, cy - 0.27, cx - sx * 0.3, cy - 0.02);
    g.closePath();
    g.fillStyle = INK;
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 0.03;
    g.beginPath();
    g.moveTo(cx - sx * 0.2, cy + 0.3);
    g.quadraticCurveTo(cx, cy + 0.36, cx + sx * 0.22, cy + 0.26);
    g.stroke();
  }

  function face(g, look, wind, t, rim) {
    var i, s, w = clamp(wind, -1, 1), ol = 0.05, root, far;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    // The twin tails behind everything, flying.
    for (i = 0; i < 2; i++) {
      s = i ? 1 : -1;
      root = [s * 1.02, 0.62, 0];
      far = [s * 1.5 + w * 2.6, 0.2 - Math.abs(w) * 0.1 + 0.2 * Math.sin(t * 2.4 + i * 2), 0];
      streamer(g, root, [s * 1.7 + w * 1.1, 0.9, 0], [far[0], far[1] - (1 - Math.abs(w)) * 2.3, 0],
        function (u) { return 0.44 * Math.pow(Math.sin(PI * Math.pow(u, 0.55)), 0.8) + 0.02; },
        0.22, t * 3 + i * 1.3, HERO.hair, HERO.hairShade, ol, -s, HERO.hairLight);
    }
    // The hair behind her head.
    g.beginPath();
    g.moveTo(-1.12, 0.5);
    g.bezierCurveTo(-1.3, -1.5, 1.3, -1.5, 1.12, 0.5);
    g.lineTo(0.8, 0.95);
    g.lineTo(-0.8, 0.95);
    g.closePath();
    inked(g, HERO.hairShade, ol * 2);
    g.fill();
    // Her neck, the jacket's shoulders, and the scarf round her neck with an end flying.
    g.fillStyle = HERO.skinShade;
    g.fillRect(-0.3, 0.8, 0.6, 0.75);
    g.beginPath();
    g.moveTo(-0.42, 1.34);
    g.quadraticCurveTo(-1.5, 1.42, -1.86, 2.1);
    g.lineTo(-1.95, 3.4);
    g.lineTo(1.95, 3.4);
    g.lineTo(1.86, 2.1);
    g.quadraticCurveTo(1.5, 1.42, 0.42, 1.34);
    g.closePath();
    inked(g, HERO.jacket, ol * 2);
    g.fill();
    g.fillStyle = HERO.jacketShade;
    poly(g, [0.2, 1.4, 1.86, 2.1, 1.95, 3.4, 0.9, 3.4]);
    g.fill();
    g.fillStyle = HERO.white;
    poly(g, [-0.12, 1.5, 0.12, 1.5, 0.2, 3.4, -0.2, 3.4]);
    g.fill();
    streamer(g, [0.5, -1.5, 0], [0.9 + w * 1.2, -1.75, 0], [0.8 + w * 3, -1.35 + 0.2 * Math.sin(t * 3), 0],
      function (u) { return 0.2 * (1 - 0.3 * u); }, 0.16, t * 3.4, HERO.scarf, HERO.scarfShade, ol, 1, null);
    g.beginPath();
    g.moveTo(-0.78, 1.18);
    g.quadraticCurveTo(0, 1.52, 0.78, 1.18);
    g.quadraticCurveTo(0.98, 1.5, 0.74, 1.8);
    g.quadraticCurveTo(0, 2.08, -0.74, 1.8);
    g.quadraticCurveTo(-0.98, 1.5, -0.78, 1.18);
    g.closePath();
    inked(g, HERO.scarf, ol * 2);
    g.fill();
    g.fillStyle = HERO.scarfShade;
    g.beginPath();
    g.moveTo(-0.74, 1.8);
    g.quadraticCurveTo(0, 2.08, 0.74, 1.8);
    g.quadraticCurveTo(0.9, 1.6, 0.86, 1.4);
    g.quadraticCurveTo(0, 1.86, -0.74, 1.8);
    g.closePath();
    g.fill();
    // The face itself.
    g.beginPath();
    g.moveTo(-1, -0.35);
    g.bezierCurveTo(-1.02, 0.36, -0.72, 0.84, -0.2, 1.07);
    g.quadraticCurveTo(0, 1.15, 0.2, 1.07);
    g.bezierCurveTo(0.72, 0.84, 1.02, 0.36, 1, -0.35);
    g.bezierCurveTo(0.98, -1.2, -0.98, -1.2, -1, -0.35);
    g.closePath();
    inked(g, HERO.skin, ol * 2);
    g.fill();
    g.fillStyle = HERO.skinShade;                        // the shadow her fringe throws
    poly(g, [-0.98, -0.5, 0.98, -0.5, 0.98, -0.12, 0.6, -0.2, 0.34, -0.08, 0.08, -0.22, -0.2, -0.08, -0.5, -0.22, -0.76, -0.06, -0.98, -0.14]);
    g.fill();
    oval(g, -0.6, 0.52, 0.2, 0.1);
    g.fillStyle = 'rgba(255,110,130,0.42)';
    g.fill();
    oval(g, 0.6, 0.52, 0.2, 0.1);
    g.fill();
    eye(g, -1, look);
    eye(g, 1, look);
    // Brows, a hint of a nose, the mouth.
    g.strokeStyle = INK;
    g.lineWidth = 0.045;
    for (s = -1; s <= 1; s += 2) {
      g.beginPath();
      if (look === 'set') {
        g.moveTo(s * 0.2, -0.3);
        g.quadraticCurveTo(s * 0.45, -0.46, s * 0.74, -0.42);
      } else if (look === 'shut') {
        g.moveTo(s * 0.22, -0.46);
        g.quadraticCurveTo(s * 0.45, -0.42, s * 0.72, -0.3);
      } else {
        g.moveTo(s * 0.22, -0.44);
        g.quadraticCurveTo(s * 0.47, -0.58, s * 0.74, -0.46);
      }
      g.stroke();
    }
    g.lineWidth = 0.03;
    g.beginPath();
    g.moveTo(0.02, 0.44);
    g.lineTo(0.06, 0.5);
    g.stroke();
    if (look === 'grin' || look === 'wink') {
      g.beginPath();
      g.moveTo(-0.24, 0.66);
      g.quadraticCurveTo(0, 0.72, 0.24, 0.66);
      g.quadraticCurveTo(0.16, 0.98, 0, 0.98);
      g.quadraticCurveTo(-0.16, 0.98, -0.24, 0.66);
      g.closePath();
      inked(g, '#a82a4a', ol);
      oval(g, 0, 0.92, 0.1, 0.05);
      g.fillStyle = '#ff8fa3';
      g.fill();
      g.fillStyle = '#ffffff';
      poly(g, [-0.19, 0.69, 0.19, 0.69, 0.16, 0.75, -0.16, 0.75]);
      g.fill();
    } else {
      g.lineWidth = 0.045;
      g.beginPath();
      g.moveTo(-0.16, look === 'set' ? 0.74 : 0.8);
      g.quadraticCurveTo(0, look === 'set' ? 0.84 : 0.74, look === 'set' ? 0.2 : 0.16, look === 'set' ? 0.7 : 0.8);
      g.stroke();
    }
    // The fringe, in spikes, and the locks beside her cheeks.
    g.beginPath();
    g.moveTo(-1.1, 0.1);
    g.bezierCurveTo(-1.34, -1.62, 1.34, -1.62, 1.1, 0.1);
    g.lineTo(0.94, 0.86);
    g.lineTo(0.8, -0.08);
    g.lineTo(0.56, 0.06);
    g.lineTo(0.36, -0.36);
    g.lineTo(0.14, 0.04);
    g.lineTo(-0.04, -0.4);
    g.lineTo(-0.24, 0.02);
    g.lineTo(-0.44, -0.34);
    g.lineTo(-0.62, 0.08);
    g.lineTo(-0.8, -0.08);
    g.lineTo(-0.94, 0.86);
    g.closePath();
    inked(g, HERO.hair, ol * 2);
    g.fill();
    g.fillStyle = HERO.hairShade;
    poly(g, [0.36, -0.36, 0.56, 0.06, 0.8, -0.08, 0.94, 0.86, 1.1, 0.1, 1.08, -0.4, 0.7, -0.3]);
    g.fill();
    poly(g, [-0.04, -0.4, 0.14, 0.04, 0.2, -0.3]);
    g.fill();
    poly(g, [-0.44, -0.34, -0.24, 0.02, -0.2, -0.3]);
    g.fill();
    poly(g, [-0.94, 0.86, -0.8, -0.08, -0.9, -0.2]);
    g.fill();
    // The band of shine across her hair, cut by the strands.
    g.fillStyle = HERO.hairLight;
    g.beginPath();
    g.moveTo(-0.92, -0.62);
    g.quadraticCurveTo(0, -1.12, 0.92, -0.62);
    g.lineTo(0.8, -0.44);
    g.lineTo(0.62, -0.62);
    g.lineTo(0.42, -0.5);
    g.lineTo(0.2, -0.72);
    g.lineTo(0, -0.56);
    g.lineTo(-0.2, -0.72);
    g.lineTo(-0.42, -0.5);
    g.lineTo(-0.62, -0.62);
    g.lineTo(-0.8, -0.44);
    g.closePath();
    g.fill();
    g.strokeStyle = rim;
    g.lineWidth = 0.07;
    g.beginPath();
    g.moveTo(-1.08, -0.5);
    g.quadraticCurveTo(-0.9, -1.2, -0.2, -1.22);
    g.stroke();
    // The tuft on top, and the ribbons.
    g.beginPath();
    g.moveTo(-0.14, -1.18);
    g.quadraticCurveTo(-0.06, -1.78, 0.5, -1.72 + 0.05 * Math.sin(t * 5));
    g.quadraticCurveTo(0.16, -1.5, 0.16, -1.16);
    g.closePath();
    inked(g, HERO.hair, ol);
    for (s = -1; s <= 1; s += 2) {
      poly(g, [s * 1.06, -0.52, s * 1.6, -0.98, s * 1.66, -0.44]);
      inked(g, HERO.coral, ol);
      poly(g, [s * 1.06, -0.52, s * 1.2, -1.14, s * 0.8, -0.86]);
      inked(g, HERO.coral, ol);
      g.beginPath();
      g.arc(s * 1.06, -0.54, 0.15, 0, TAU);
      inked(g, HERO.coralShade, ol);
    }
  }

  // ---- the hazards --------------------------------------------------------------------------------
  //
  // Three to stop for and two to jump. The ones to stop for speak in the colour of the call they
  // are answered with: nothing on the road while one is safe, an amber line before it while it
  // warns, a red line and a red-orange glow while it would hurt. What is jumped is marked in cyan.

  var STOP_RED = '#ff3b30', WARN_AMBER = '#ffb52e', JUMP_CYAN = '#35d6ff', GO_GREEN = '#4ee06a';
  // Metres before a hazard that its stop line lies, and the line's width along the road.
  var LINE_BEFORE = 1.5, LINE_WIDE = 0.9;
  // Heights, metres: of a wall of flame and of the spears (both taller than a leap), of the
  // overhang the rocks fall from, and of a beam.
  var FLAME_HIGH = 2.5, SPEAR_HIGH = 2.3, OVERHANG = 3.75, BEAM_HIGH = 0.6;
  // A hazard nearer than this has no sign over it: she is at it, and the sign would fill the screen.
  var SIGN_NEAR = 2.5;
  // The share of the rocks' danger that the boulders take to fall; after it they lie on the road.
  var ROCKS_FALL = 0.3;

  function hazardOf(h) {
    if (!h || typeof h !== 'object') return null;
    var kind = h.kind, state = h.state === 'warn' || h.state === 'danger' ? h.state : 'safe';
    if (kind !== 'fire' && kind !== 'spikes' && kind !== 'rocks' && kind !== 'gap' && kind !== 'beam') return null;
    return {
      kind: kind, z: clamp(num(h.z, 0), -30, 200), len: clamp(num(h.len, 2), 0.2, 12),
      state: kind === 'gap' || kind === 'beam' ? 'safe' : state, u: unit(h.u), done: !!h.done, seed: unit(h.seed)
    };
  }

  // The line across the road before a hazard, and the glow under one that would hurt.
  function stopLine(g, c, h) {
    var z = h.z - LINE_BEFORE, hw = c.hw, beat = 0.75 + 0.25 * Math.sin(c.now * 11), a = fade(h.z);
    if (h.z + h.len < NEAR || a <= 0) return;
    if (h.state === 'danger') {
      g.fillStyle = alpha(255, 84, 30, 0.34 * a);
      floor(g, -hw, hw, Math.max(NEAR, h.z - 0.5), Math.max(NEAR + 0.01, h.z + h.len + 0.5));
      g.fill();
      g.fillStyle = alpha(255, 120, 40, 0.18 * a);
      floor(g, -hw, hw, Math.max(NEAR, h.z - 2.2), Math.max(NEAR + 0.01, h.z - 0.5));
      g.fill();
    } else if (h.state === 'warn') {
      g.fillStyle = alpha(255, 170, 40, (0.08 + 0.14 * h.u) * a);
      floor(g, -hw, hw, Math.max(NEAR, h.z - 0.4), Math.max(NEAR + 0.01, h.z + h.len + 0.4));
      g.fill();
    }
    if (z < NEAR) return;
    if (h.state === 'safe') {
      g.fillStyle = alpha(255, 255, 255, 0.22 * a);
      floor(g, -hw, hw, z + LINE_WIDE * 0.35, z + LINE_WIDE * 0.65);
      g.fill();
      return;
    }
    g.globalAlpha = a;
    g.fillStyle = INK;
    floor(g, -hw, hw, z - 0.1, z + LINE_WIDE + 0.1);
    g.fill();
    g.fillStyle = h.state === 'danger' ? STOP_RED : WARN_AMBER;
    floor(g, -hw, hw, z, z + LINE_WIDE);
    g.fill();
    g.fillStyle = alpha(255, 255, 255, h.state === 'danger' ? beat : 0.5 + 0.4 * h.u * beat);
    floor(g, -hw, hw, z + LINE_WIDE * 0.3, z + LINE_WIDE * 0.7);
    g.fill();
    g.globalAlpha = 1;
  }

  // Chevrons on the road before what is jumped, pointing ahead.
  function chevrons(g, c, z) {
    var i, a, p0, p1, p2, w = 0.9, beat;
    if (z - 2.2 < NEAR) return;
    for (i = 0; i < 2; i++) {
      a = z - 2.2 + i * 0.85;
      beat = 0.55 + 0.45 * Math.sin(c.now * 8 - i * 1.4);
      p0 = scaleAt(a);
      p1 = scaleAt(a + 0.3);
      p2 = scaleAt(a + 0.62);
      g.beginPath();
      g.moveTo(W / 2 - w * p0, groundY(p0));
      g.lineTo(W / 2, groundY(p1));
      g.lineTo(W / 2 + w * p0, groundY(p0));
      g.lineTo(W / 2 + w * p1, groundY(p1));
      g.lineTo(W / 2, groundY(p2));
      g.lineTo(W / 2 - w * p1, groundY(p1));
      g.closePath();
      g.fillStyle = alpha(53, 214, 255, fade(z) * beat);
      g.fill();
    }
  }

  // The sign over a hazard to stop for, the pen on the road at its z: an amber diamond with an
  // exclamation mark while it warns, a red octagon with a cross while it would hurt; nothing
  // while it is safe. It is drawn bigger from afar than it would be, to be read from there.
  function sign(g, c, h, x, y, z) {
    if (h.state === 'safe' || h.done) return;
    var hot = h.state === 'danger', r = 0.56 * (1 + clamp((z - 8) / 30, 0, 1) * 0.9) * (hot ? 1.1 : 0.85 + 0.25 * h.u), i, a, ol = 0.1 * r;
    if (z < SIGN_NEAR) return;
    g.save();
    g.globalAlpha *= clamp((z - SIGN_NEAR) / 2.5, 0, 1);
    g.translate(x, -y - 0.1 * Math.sin(c.now * 6 + z));
    if (!hot) g.scale(1 + 0.1 * Math.sin(c.now * 15), 1 + 0.1 * Math.sin(c.now * 15));
    g.lineJoin = 'round';
    if (hot) {
      g.beginPath();
      for (i = 0; i < 8; i++) {
        a = PI / 8 + i * PI / 4;
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
      inked(g, STOP_RED, ol * 2);
      g.fill();
      g.strokeStyle = '#ffffff';
      g.lineWidth = r * 0.26;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(-r * 0.4, -r * 0.4);
      g.lineTo(r * 0.4, r * 0.4);
      g.moveTo(r * 0.4, -r * 0.4);
      g.lineTo(-r * 0.4, r * 0.4);
      g.stroke();
      g.lineCap = 'butt';
    } else {
      poly(g, [0, -r * 1.15, r * 1.15, 0, 0, r * 1.15, -r * 1.15, 0]);
      inked(g, Math.sin(c.now * 15) > 0 ? WARN_AMBER : '#fff3c4', ol * 2);
      g.fill();
      g.fillStyle = INK;
      g.fillRect(-r * 0.13, -r * 0.62, r * 0.26, r * 0.72);
      g.fillRect(-r * 0.13, r * 0.26, r * 0.26, r * 0.26);
    }
    g.restore();
  }

  // -- fire: carved heads either side that breathe flame across the road

  // One head on its plinth, facing right, the pen at its foot. heat 0: cold, 1: breathing fire.
  function fireHead(g, c, heat, ol) {
    var st = c.pal.stone, hot = heat > 0.02;
    g.beginPath();
    g.rect(-0.62, -0.55, 1.24, 0.55);
    inked(g, st[1], ol * 2);
    g.fill();
    g.fillStyle = st[0];
    g.fillRect(-0.62, -0.55, 1.24, 0.16);
    poly(g, [-0.5, -0.55, -0.56, -1.5, -0.42, -2.08, -0.16, -1.78, 0.32, -1.72, 0.8, -1.42, 0.86, -1.2, 0.56, -1.16, 0.12, -1.1, 0.56, -0.84, 0.74, -0.76, 0.5, -0.55]);
    inked(g, st[0], ol * 2);
    g.fill();
    g.fillStyle = st[1];                               // the jaw and the back of the head in shade
    poly(g, [-0.5, -0.55, -0.56, -1.5, -0.3, -1.2, -0.05, -0.9, 0.56, -0.84, 0.74, -0.76, 0.5, -0.55]);
    g.fill();
    g.fillStyle = st[2];
    poly(g, [-0.42, -2.08, -0.16, -1.78, 0.32, -1.72, 0.8, -1.42, 0.3, -1.62, -0.2, -1.66, -0.4, -1.9]);
    g.fill();
    // The mouth: dark when cold, then lit from the fire inside.
    poly(g, [0.86, -1.2, 0.56, -1.16, 0.12, -1.1, 0.56, -0.84, 0.74, -0.76, 0.8, -0.9]);
    g.fillStyle = hot ? (heat > 0.6 ? '#fff0a0' : '#ff9a2a') : '#2a1a2e';
    g.fill();
    g.fillStyle = '#fff6e0';                           // teeth
    poly(g, [0.6, -1.165, 0.74, -1.185, 0.68, -1.04]);
    g.fill();
    poly(g, [0.56, -0.86, 0.7, -0.8, 0.66, -0.96]);
    g.fill();
    poly(g, [0.1, -1.5, 0.46, -1.4, 0.14, -1.36]);     // the eye
    g.fillStyle = hot ? '#ffe45c' : '#2a1a2e';
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = ol;
    g.beginPath();
    g.moveTo(-0.3, -1.5);
    g.lineTo(-0.1, -1.36);
    g.moveTo(-0.34, -1.2);
    g.lineTo(-0.12, -1.1);
    g.stroke();
  }

  // A row of flames across the road in one colour: n tongues from x0 to x1, about h high.
  // `shape`, if given, is the share of h a tongue at x stands.
  function flameRow(g, x0, x1, n, w, h, t, seed, colour, shape) {
    var i, x, tall;
    g.beginPath();
    for (i = 0; i < n; i++) {
      x = lerp(x0, x1, (i + 0.5) / n) + 0.12 * Math.sin(t * 3 + i * 2.3 + seed);
      tall = h * (0.72 + 0.28 * Math.sin(t * 9 + i * 1.9 + seed * 7)) * (0.8 + 0.2 * hash(i + seed * 31)) * (shape ? shape(x) : 1);
      flameTo(g, x, 0.05, w, tall, 0.35 * Math.sin(t * 6 + i * 2.9 + seed * 3));
    }
    g.fillStyle = colour;
    g.fill();
  }
  // The same tongue as flame(), added to the path under way.
  function flameTo(g, x, y, w, h, bend) {
    var tx = x + bend * w, ty = y - h;
    g.moveTo(x - w * 0.5, y);
    g.bezierCurveTo(x - w * 0.66, y - h * 0.36, x - w * 0.16 + bend * w * 0.5, y - h * 0.6, tx, ty);
    g.bezierCurveTo(x + w * 0.08 + bend * w * 0.4, y - h * 0.52, x + w * 0.7, y - h * 0.32, x + w * 0.5, y);
    g.closePath();
  }

  function fireGround(g, c, h) {
    if (h.z + h.len < NEAR) return;
    g.fillStyle = alpha(40, 12, 24, 0.3 * fade(h.z));    // the road is scorched between the heads
    floor(g, -c.hw, c.hw, Math.max(NEAR, h.z), Math.max(NEAR + 0.01, h.z + h.len));
    g.fill();
  }

  function fireItem(g, c, z, h) {
    var mid = h.z + h.len / 2, k = place(g, 0, 0, mid), ol = weight(k) / k, hw = c.hw, s, i, t = c.now, heat, size, x, wisp;
    // How hot: cold, flickering up through the warning, full while it burns, with a quick rise and fall.
    size = h.state === 'danger' ? Math.min(easeOut(h.u / 0.1), clamp((1 - h.u) / 0.08, 0, 1)) : 0;
    heat = h.state === 'danger' ? 1 : (h.state === 'warn' ? (0.25 + 0.5 * h.u) * (Math.sin(t * 19 + h.seed * 9) > -0.4 ? 1 : 0.55) : 0);
    g.globalAlpha *= fade(mid);
    g.lineJoin = 'round';
    if (size > 0) {                                      // the back of the wall of flame, behind the heads
      g.save();
      g.translate(0, -h.len * 0.25 * flat(mid) * 2);
      flameRow(g, -hw - 0.3, hw + 0.3, 8, 1.25, FLAME_HIGH * 1.04 * size, t, h.seed + 2, '#e8321a');
      flameRow(g, -hw - 0.2, hw + 0.2, 7, 1.0, FLAME_HIGH * 0.82 * size, t, h.seed + 5, '#ff7a1c');
      g.restore();
    }
    for (s = -1; s <= 1; s += 2) {
      g.save();
      g.translate(s * (hw + KERB + 0.78), 0);
      g.scale(-s * 1.25, 1.25);
      if (heat > 0) {
        disc(g, 0.7, -1.0, 0.5 + 0.5 * heat, alpha(255, 150, 50, 0.25 * heat));
      } else {
        // Cold: a little smoke curls out of the mouth.
        for (i = 0; i < 3; i++) {
          wisp = frac(t * 0.35 + i / 3 + h.seed);
          disc(g, 0.82 + 0.14 * Math.sin(wisp * 7 + i), -1.1 - wisp * 1.1, 0.07 + 0.13 * wisp, alpha(90, 80, 100, 0.5 * (1 - wisp)));
        }
      }
      fireHead(g, c, heat, ol);
      if (heat > 0 && size <= 0) {
        // Warning: tongues of flame lick out of the mouth, longer as the time comes.
        g.save();
        g.translate(0.72, -0.98);
        g.rotate(PI / 2);
        size = 0.3 + 0.9 * h.u;
        flame(g, 0, 0, 0.34, size * (0.7 + 0.3 * Math.sin(t * 23 + s)), 0.3 * Math.sin(t * 13));
        g.fillStyle = '#ff7a1c';
        g.fill();
        flame(g, 0, 0, 0.2, size * 0.6 * (0.7 + 0.3 * Math.sin(t * 29 + s)), 0.2 * Math.sin(t * 17));
        g.fillStyle = '#ffe45c';
        g.fill();
        g.restore();
        size = 0;
      }
      g.restore();
    }
    if (size > 0) {
      // The jets themselves, from mouth to mouth, and the front of the wall over them.
      for (s = -1; s <= 1; s += 2) {
        g.save();
        g.translate(s * (hw + KERB - 0.05), -1.0);
        g.rotate(-s * PI / 2);
        flame(g, 0, 0, 1.0, (hw + KERB + 0.6) * size, 0.08 * Math.sin(t * 11 + s));
        g.fillStyle = '#ff7a1c';
        g.fill();
        flame(g, 0, 0, 0.56, (hw + KERB) * 0.8 * size, 0.08 * Math.sin(t * 14 + s));
        g.fillStyle = '#ffe45c';
        g.fill();
        g.restore();
      }
      g.save();
      g.translate(0, h.len * 0.25 * flat(mid) * 2);
      flameRow(g, -hw - 0.35, hw + 0.35, 9, 1.2, FLAME_HIGH * size, t, h.seed, '#ff4a1a');
      flameRow(g, -hw - 0.2, hw + 0.2, 8, 0.95, FLAME_HIGH * 0.76 * size, t, h.seed + 1, '#ff9a1f');
      flameRow(g, -hw, hw, 7, 0.7, FLAME_HIGH * 0.5 * size, t, h.seed + 3, '#ffe45c');
      flameRow(g, -hw + 0.3, hw - 0.3, 5, 0.42, FLAME_HIGH * 0.26 * size, t, h.seed + 4, '#fffbe0');
      g.restore();
      // Sparks thrown up off the wall.
      g.fillStyle = '#ffe45c';
      for (i = 0; i < 9; i++) {
        wisp = frac(t * 0.9 + hash(i + h.seed * 50));
        x = (hash(i * 3 + h.seed * 20) - 0.5) * hw * 2.2;
        g.fillRect(x + 0.2 * Math.sin(wisp * 9 + i), -FLAME_HIGH * (0.5 + 0.8 * wisp) * size, 0.07 * (1 - wisp) + 0.02, 0.07 * (1 - wisp) + 0.02);
      }
    }
    sign(g, c, h, 0, FLAME_HIGH + 1.25, mid);
    g.restore();
  }

  // -- spikes: a plate in the floor that spears shoot out of

  function spikesGround(g, c, h) {
    var hw = c.hw - 0.12, z0 = Math.max(NEAR, h.z), z1 = h.z + h.len, a = fade(h.z), r, j, p, zz;
    if (z1 <= z0) return;
    g.globalAlpha = a;
    g.fillStyle = INK;
    floor(g, -hw - 0.06, hw + 0.06, Math.max(NEAR, z0 - 0.06), z1 + 0.06);
    g.fill();
    g.fillStyle = '#56546e';
    floor(g, -hw, hw, z0, z1);
    g.fill();
    g.fillStyle = h.state === 'warn' ? WARN_AMBER : (h.state === 'danger' ? '#ff6a4a' : '#7d7b98');
    floor(g, -hw, hw, Math.max(z0, z1 - 0.14), z1);
    g.fill();
    floor(g, -hw, hw, z0, Math.min(z1, z0 + 0.14));
    g.fill();
    g.fillStyle = '#211a2e';                             // the holes the spears come out of
    for (r = 0; r < 2; r++) {
      zz = h.z + h.len * (r ? 0.28 : 0.72);
      if (zz < NEAR) continue;
      p = scaleAt(zz);
      for (j = 0; j < 7; j++) {
        oval(g, W / 2 + spearX(c, r, j) * p, groundY(p), 0.17 * p, 0.17 * p * flat(zz));
        g.fill();
      }
    }
    g.globalAlpha = 1;
  }
  function spearX(c, row, j) { return (j - 3) * (c.hw - 0.45) / 3 + (row ? 0.14 : -0.14) * (j === 3 ? 0 : 1); }

  // One row of the spears, the pen on the floor at its z.
  function spearRow(g, c, z, o) {
    var h = o.h, row = o.row, k = place(g, 0, 0, z), ol = weight(k) / k, j, x, tall, wide, hot = h.state === 'danger';
    g.globalAlpha *= fade(z);
    g.lineJoin = 'miter';
    for (j = 0; j < 7; j++) {
      x = spearX(c, row, j);
      if (hot) {
        // Up in a moment, a little past their height and back; down again just before the end.
        tall = SPEAR_HIGH * (h.u < 0.5 ? overshoot(h.u / 0.07) : clamp((1 - h.u) / 0.07, 0.06, 1)) * (0.92 + 0.08 * hash(j + row * 9 + h.seed * 40));
      } else if (h.state === 'warn') {
        tall = 0.26 + 0.2 * h.u + 0.07 * Math.sin(c.now * 43 + j * 2.1 + row);      // rattling
      } else {
        tall = 0.13;
      }
      wide = Math.min(0.17, tall * 0.45);
      g.beginPath();
      if (tall > 0.7) {
        g.moveTo(x - 0.07, 0);
        g.lineTo(x - 0.07, -tall + 0.52);
        g.lineTo(x - 0.17, -tall + 0.45);
        g.lineTo(x, -tall);
        g.lineTo(x + 0.17, -tall + 0.45);
        g.lineTo(x + 0.07, -tall + 0.52);
        g.lineTo(x + 0.07, 0);
      } else {
        g.moveTo(x - wide, 0);
        g.lineTo(x, -tall);
        g.lineTo(x + wide, 0);
      }
      g.closePath();
      inked(g, '#eef1ff', ol * 2);
      g.fill();
      g.fillStyle = '#8d96c9';                           // the side in shade
      g.beginPath();
      if (tall > 0.7) {
        g.moveTo(x, 0);
        g.lineTo(x, -tall);
        g.lineTo(x + 0.17, -tall + 0.45);
        g.lineTo(x + 0.07, -tall + 0.52);
        g.lineTo(x + 0.07, 0);
      } else {
        g.moveTo(x, 0);
        g.lineTo(x, -tall);
        g.lineTo(x + wide, 0);
      }
      g.closePath();
      g.fill();
      if (h.state !== 'safe') {                          // the tip glows
        g.fillStyle = hot ? '#ff4a2a' : WARN_AMBER;
        poly(g, [x - wide * 0.5, -tall + Math.min(0.24, tall * 0.5), x, -tall, x + wide * 0.5, -tall + Math.min(0.24, tall * 0.5)]);
        g.fill();
      }
    }
    if (row) sign(g, c, h, 0, SPEAR_HIGH + 1.2, z);
    g.restore();
  }

  // -- rocks: an overhang that drops its boulders on a marked stretch

  // A boulder r big about (0, 0): `n` picks its shape.
  function boulder(g, c, r, n, ol) {
    var st = c.pal.stone, i, a, pts = [], shade = [];
    for (i = 0; i < 9; i++) {
      a = i / 9 * TAU + 0.3;
      pts.push(Math.cos(a) * r * (0.8 + 0.25 * hash(n * 13 + i)), Math.sin(a) * r * (0.74 + 0.22 * hash(n * 7 + i)));
    }
    poly(g, pts);
    inked(g, st[0], ol * 2);
    g.fill();
    shade.push(pts[16], pts[17], pts[0], pts[1], pts[2], pts[3], pts[4], pts[5], pts[6], pts[7], r * 0.05, r * 0.3, r * 0.35, -r * 0.1);
    poly(g, shade);
    g.fillStyle = st[1];
    g.fill();
    poly(g, [pts[10], pts[11], pts[12], pts[13], pts[14], pts[15], -r * 0.2, -r * 0.42, -r * 0.5, -r * 0.2]);
    g.fillStyle = st[2];
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = ol;
    g.beginPath();
    g.moveTo(-r * 0.1, -r * 0.5);
    g.lineTo(r * 0.05, -r * 0.12);
    g.lineTo(-r * 0.12, r * 0.15);
    g.stroke();
  }

  // Where the three boulders of a stretch come down, and how big they are.
  function boulderAt(c, h, j) {
    return {
      x: (j - 1) * c.hw * 0.62 + (hash(h.seed * 91 + j) - 0.5) * 0.5,
      z: h.z + h.len * (0.3 + 0.4 * hash(h.seed * 53 + j * 3)),
      r: 0.78 + 0.26 * hash(h.seed * 17 + j * 5)
    };
  }

  function rocksGround(g, c, h) {
    var hw = c.hw, z0 = Math.max(NEAR, h.z), z1 = h.z + h.len, a = fade(h.z), i, zz, j, b, p, grow, s;
    if (z1 <= z0) return;
    // The stretch is marked along both kerbs: yellow and dark blocks.
    g.globalAlpha = a;
    for (i = 0; i < 8; i++) {
      zz = h.z + h.len * i / 8;
      if (zz + h.len / 8 <= NEAR) continue;
      g.fillStyle = h.done ? (i % 2 ? '#8a8494' : '#5b5568') : (i % 2 ? '#ffd23f' : '#2b1533');
      floor(g, -hw - KERB, -hw, Math.max(NEAR, zz), zz + h.len / 8);
      g.fill();
      floor(g, hw, hw + KERB, Math.max(NEAR, zz), zz + h.len / 8);
      g.fill();
    }
    if (h.state === 'warn' || (h.state === 'danger' && h.u < ROCKS_FALL)) {
      // The shadows of what is about to come down, growing.
      grow = h.state === 'warn' ? 0.3 + 0.5 * h.u : 0.8 + 0.2 * h.u / ROCKS_FALL;
      for (j = 0; j < 3; j++) {
        b = boulderAt(c, h, j);
        if (b.z < NEAR) continue;
        p = scaleAt(b.z);
        oval(g, W / 2 + b.x * p, groundY(p), b.r * grow * p, b.r * grow * p * flat(b.z) * 1.1);
        g.fillStyle = alpha(30, 10, 30, 0.2 + 0.3 * grow);
        g.fill();
      }
    }
    if (h.done) {
      // Rubble swept to the sides: no more harm in it.
      for (j = 0; j < 6; j++) {
        s = j % 2 ? 1 : -1;
        zz = h.z + h.len * (0.15 + 0.7 * hash(h.seed * 29 + j));
        if (zz < NEAR + 0.5) continue;
        p = project(s * (hw + KERB + 0.1 + 0.5 * hash(h.seed * 61 + j)), 0.18, zz);
        g.save();
        g.translate(p.x, p.y);
        g.scale(p.k, p.k);
        boulder(g, c, 0.26 + 0.2 * hash(h.seed * 7 + j), h.seed * 100 + j, weight(p.k) / p.k);
        g.restore();
      }
    }
    g.globalAlpha = 1;
  }

  // The overhang itself with the rocks lodged in it, its two piers, and the sign before it.
  function overhang(g, c, z, h) {
    var st = c.pal.stone, k = place(g, 0, 0, z), ol = weight(k) / k, hw = c.hw, px = hw + KERB + 1.0, far = scaleAt(z + h.len) / k;
    var s, j, b, x, shake = h.state === 'warn' ? 0.05 * Math.sin(c.now * 37) * (0.4 + 0.6 * h.u) : 0, lodged = !h.done && h.state !== 'danger';
    var y1 = -OVERHANG, fy = (EYE_UP - OVERHANG) * far - EYE_UP;
    g.globalAlpha *= fade(z);
    g.lineJoin = 'round';
    // Its underside, seen from below: from the front edge back to the far one.
    g.fillStyle = INK;
    poly(g, [-px - 0.7, y1, px + 0.7, y1, (px + 0.7) * far, fy, -(px + 0.7) * far, fy]);
    g.fill();
    for (s = -1; s <= 1; s += 2) {
      poly(g, [s * (px - 0.7), 0, s * (px + 0.75), 0, s * (px + 0.6), -1.6, s * (px + 0.9), y1 - 0.2, s * (px - 0.9), y1 - 0.2, s * (px - 0.5), -1.7]);
      inked(g, st[0], ol * 2);
      g.fill();
      poly(g, [s * (px + 0.1), 0, s * (px + 0.75), 0, s * (px + 0.6), -1.6, s * (px + 0.9), y1 - 0.2, s * (px + 0.2), y1 - 0.2, s * (px + 0.05), -1.7]);
      g.fillStyle = st[1];
      g.fill();
    }
    // The slab across: whole, or broken through in the middle once its rocks have come down.
    for (s = -1; s <= 1; s += 2) {
      x = lodged ? 0 : 1.5 + 0.5 * hash(h.seed * 11 + s);
      poly(g, [s * x, y1 + (lodged ? 0 : 0.2), s * (x + 0.6), y1 - 0.12, s * (px + 1.2), y1, s * (px + 1.5), y1 - 0.7, s * (px + 0.9), y1 - 1.25,
        s * (px - 1.2), y1 - 1.1, s * (x + 0.5), y1 - 1.3, s * (x + (lodged ? 0 : 0.25)), y1 - (lodged ? 1.2 : 0.75)]);
      inked(g, st[0], ol * 2);
      g.fill();
      poly(g, [s * x, y1 + (lodged ? 0 : 0.2), s * (x + 0.6), y1 - 0.12, s * (px + 1.2), y1, s * (px + 1.5), y1 - 0.7, s * (px + 0.4), y1 - 0.5, s * (x + 0.4), y1 - 0.55]);
      g.fillStyle = st[1];
      g.fill();
      g.fillStyle = st[2];
      poly(g, [s * (px + 0.9), y1 - 1.25, s * (px - 1.2), y1 - 1.1, s * (x + 0.5), y1 - 1.3, s * (x + 0.6), y1 - 1.14, s * (px - 1.2), y1 - 0.95, s * (px + 0.8), y1 - 1.08]);
      g.fill();
      g.strokeStyle = INK;                               // cracks
      g.lineWidth = ol * 1.3;
      g.beginPath();
      g.moveTo(s * (x + 1.4), y1 - 1.14);
      g.lineTo(s * (x + 1.2), y1 - 0.8);
      g.lineTo(s * (x + 1.5), y1 - 0.5);
      g.lineTo(s * (x + 1.3), y1 - 0.12);
      g.moveTo(s * (x + 1.2), y1 - 0.8);
      g.lineTo(s * (x + 0.8), y1 - 0.62);
      g.stroke();
    }
    if (lodged) {
      for (j = 0; j < 3; j++) {
        b = boulderAt(c, h, j);
        g.save();
        g.translate(b.x * 0.8 + shake * (j % 2 ? 1 : -1), y1 + 0.12 + Math.abs(shake) * 0.6);
        boulder(g, c, b.r * 0.72, h.seed * 100 + j, ol);
        g.restore();
      }
    }
    // The sign: beware of falling rocks. It flashes while they are about to.
    for (s = -1; s <= 1; s += 2) {
      g.fillStyle = INK;
      g.fillRect(s * (hw + KERB + 0.1) - 0.05, -1.5, 0.1, 1.5);
      if (h.state !== 'safe' && !h.done) {
        sign(g, c, h, s * (hw + KERB + 0.1), 2.0, z);
        continue;
      }
      poly(g, [s * (hw + KERB + 0.1), -2.5, s * (hw + KERB + 0.1) + 0.56, -1.5, s * (hw + KERB + 0.1) - 0.56, -1.5]);
      inked(g, h.done ? '#9a94a8' : '#ffd23f', ol * 2);
      g.fill();
      g.fillStyle = INK;
      g.fillRect(s * (hw + KERB + 0.1) - 0.055, -2.12, 0.11, 0.34);
      g.fillRect(s * (hw + KERB + 0.1) - 0.055, -1.72, 0.11, 0.11);
    }
    g.restore();
  }

  // One boulder coming down, or lying where it fell.
  function boulderItem(g, c, z, o) {
    var h = o.h, b = o.b, j = o.j, t = clamp((h.u - j * 0.03) / (ROCKS_FALL - 0.06), 0, 1), landed = t >= 1;
    var since = landed ? (h.u - j * 0.03 - (ROCKS_FALL - 0.06)) / 0.2 : 0, y = landed ? b.r * 0.7 : lerp(OVERHANG - 0.3, b.r * 0.7, t * t);
    var k = place(g, b.x, 0, z), ol = weight(k) / k, i, puff;
    g.globalAlpha *= fade(z);
    g.lineJoin = 'round';
    oval(g, 0, 0, b.r * 1.05, b.r * 0.3);
    g.fillStyle = c.pal.shade;
    g.fill();
    g.save();
    g.translate(0, -y);
    g.rotate(landed ? 0.2 * (j - 1) : t * 2.4 * (j % 2 ? 1 : -1));
    if (landed && since < 1) g.scale(1 + 0.12 * (1 - since), 1 - 0.14 * (1 - since));
    boulder(g, c, b.r, h.seed * 100 + j, ol);
    g.restore();
    if (!landed) {
      // Streaks behind it as it falls.
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.fillRect(-b.r * 0.5, -y - b.r * 2.2, 0.05, b.r * 1.2);
      g.fillRect(b.r * 0.2, -y - b.r * 2.6, 0.05, b.r * 1.5);
    } else if (since < 1.6) {
      // Dust thrown up where it struck.
      for (i = 0; i < 5; i++) {
        puff = clamp(since / 1.6, 0, 1);
        disc(g, (i - 2) * b.r * 0.55 * (0.6 + puff), -0.2 - puff * (0.5 + 0.3 * hash(i + j)), b.r * (0.3 + 0.35 * puff), alpha(226, 208, 196, 0.75 * (1 - puff)));
      }
    }
    g.restore();
  }

  // Pebbles and dust trickling down while the rocks work loose.
  function pebbles(g, c, z, h) {
    var k = place(g, 0, 0, z + h.len / 2), i, t, x;
    g.globalAlpha *= fade(z);
    for (i = 0; i < 10; i++) {
      t = frac(c.now * (0.9 + 0.5 * hash(i)) + hash(i + h.seed * 30));
      x = (hash(i * 3 + h.seed * 70) - 0.5) * c.hw * 1.8;
      g.fillStyle = i % 3 ? c.pal.stone[1] : c.pal.stone[2];
      g.fillRect(x, -OVERHANG + t * t * OVERHANG, 0.07 + 0.06 * hash(i), 0.07 + 0.06 * hash(i));
      if (i % 3 === 0) {
        g.fillStyle = 'rgba(230,214,200,0.35)';
        g.fillRect(x + 0.3, -OVERHANG, 0.05, 0.4 + 1.2 * t);
      }
    }
    g.restore();
    return k;
  }

  // -- a gap in the road, and a beam across it: both jumped

  function gapGround(g, c, h) {
    var hw = c.hw + KERB + 0.05, z0 = Math.max(NEAR, h.z), z1 = h.z + h.len, a = scaleAt(z0), b = scaleAt(z1), ya = groundY(a), yb = groundY(b);
    var wall = Math.min(ya - yb, 0.34 * b), i, n = 9, x, t, d, lip = c.scene === 1 ? '#3b2532' : (c.scene === 2 ? '#4f5f9f' : '#9a6470');
    if (z1 <= z0 + 0.05) return;
    g.globalAlpha = fade(h.z);
    // What is down there: water under the shrine road, lava in the cavern, clouds under the bridge.
    floor(g, -hw, hw, z0, z1);
    g.fillStyle = c.scene === 1 ? '#ff7a1c' : (c.scene === 2 ? '#16205a' : '#2b7fd6');
    g.fill();
    g.save();
    g.clip();
    for (i = 0; i < 6; i++) {
      t = frac(hash(i + h.seed * 40) + c.now * (c.scene === 1 ? 0.05 : 0.12));
      x = W / 2 + (t * 2 - 1) * hw * a * 1.1;
      d = yb + (ya - yb) * (0.25 + 0.7 * hash(i * 5 + h.seed * 9));
      oval(g, x, d, a * (0.5 + 0.5 * hash(i)), Math.max(2, (ya - yb) * 0.09));
      g.fillStyle = c.scene === 1 ? (i % 2 ? '#ffd24a' : '#7a2018') : (c.scene === 2 ? (i % 2 ? '#8ea6e4' : '#5a74c0') : (i % 2 ? '#9fe0ff' : '#1a5fb8'));
      g.fill();
    }
    if (c.scene === 1) {                                 // the heat coming up
      g.fillStyle = 'rgba(255,230,120,0.35)';
      g.fillRect(W / 2 - hw * a, ya - (ya - yb) * 0.3, hw * a * 2, (ya - yb) * 0.3);
    }
    g.restore();
    // The cut end of the road on the far side, in shade, and the dark under it.
    g.fillStyle = 'rgba(8,6,26,0.4)';
    g.fillRect(W / 2 - hw * b, yb, hw * b * 2, Math.min(ya - yb, wall * 1.8));
    g.fillStyle = lip;
    g.fillRect(W / 2 - hw * b, yb - 1, hw * b * 2, wall + 1);
    g.fillStyle = INK;
    g.fillRect(W / 2 - hw * b, yb + wall - Math.max(1, wall * 0.14), hw * b * 2, Math.max(1, wall * 0.14));
    // Both edges are broken: teeth of paving stick out over the hole.
    g.fillStyle = c.pal.slabB;
    g.beginPath();
    g.moveTo(W / 2 - hw * b, yb - 1);
    for (i = 0; i <= n; i++) {
      x = W / 2 + (i / n * 2 - 1) * hw * b;
      g.lineTo(x, yb + (i % 2 ? 0.5 + 0.5 * hash(i + h.seed * 13) : 0.1) * wall * 0.9);
    }
    g.lineTo(W / 2 + hw * b, yb - 1);
    g.closePath();
    g.fill();
    g.fillStyle = c.pal.slabA;
    g.beginPath();
    g.moveTo(W / 2 - hw * a, ya + 1);
    for (i = 0; i <= n; i++) {
      x = W / 2 + (i / n * 2 - 1) * hw * a;
      g.lineTo(x, ya - (i % 2 ? 0.1 : 0.45 + 0.5 * hash(i + h.seed * 23)) * Math.min(ya - yb, 0.3 * a) * 0.8);
    }
    g.lineTo(W / 2 + hw * a, ya + 1);
    g.closePath();
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = weight(a);
    g.lineJoin = 'round';
    g.stroke();
    g.globalAlpha = 1;
    chevrons(g, c, h.z);
  }

  function beamGround(g, c, h) {
    if (h.z < NEAR) return;
    g.fillStyle = c.pal.shade;
    floor(g, -c.hw - 0.2, c.hw + 0.2, Math.max(NEAR, h.z - 0.12), h.z + h.len + 0.25);
    g.fill();
    chevrons(g, c, h.z);
  }

  // A low barrier: a striped bar on two blocks.
  function beamItem(g, c, z, h) {
    var k = place(g, 0, 0, z), ol = weight(k) / k, hw = c.hw + 0.15, far = scaleAt(z + h.len) / k, s, i, x0, x1, n;
    var top = -BEAM_HIGH, back = (EYE_UP - BEAM_HIGH) * far - EYE_UP, st = c.pal.stone;
    g.globalAlpha *= fade(z);
    g.lineJoin = 'round';
    for (s = -1; s <= 1; s += 2) {
      g.beginPath();
      g.rect(s * (hw - 0.1) - 0.28, top + 0.12, 0.56, BEAM_HIGH - 0.12);
      inked(g, st[0], ol * 2);
      g.fill();
      g.fillStyle = st[1];
      g.fillRect(s * (hw - 0.1), top + 0.12, 0.28, BEAM_HIGH - 0.12);
    }
    // The top of the bar, seen from above, then its face with the stripes.
    poly(g, [-hw - 0.1, top, hw + 0.1, top, (hw + 0.1) * far, back, -(hw + 0.1) * far, back]);
    inked(g, '#f4fbff', ol * 2);
    g.fill();
    g.beginPath();
    g.rect(-hw - 0.1, top, hw * 2 + 0.2, 0.3);
    inked(g, '#f4fbff', ol * 2);
    g.fill();
    g.fillStyle = JUMP_CYAN;
    n = Math.round(hw * 2 / 0.56);
    for (i = 0; i < n; i += 2) {
      x0 = -hw - 0.1 + (hw * 2 + 0.2) * i / n;
      x1 = -hw - 0.1 + (hw * 2 + 0.2) * (i + 1) / n;
      poly(g, [x0 + 0.12, top, x1 + 0.12, top, x1 - 0.12, top + 0.3, x0 - 0.12, top + 0.3]);
      g.fill();
    }
    g.fillStyle = 'rgba(20,60,120,0.28)';                // the lower half of the face in shade
    g.fillRect(-hw - 0.1, top + 0.17, hw * 2 + 0.2, 0.13);
    g.strokeStyle = INK;
    g.lineWidth = ol;
    g.strokeRect(-hw - 0.1, top, hw * 2 + 0.2, 0.3);
    g.restore();
  }

  // Everything of the hazards that lies flat on the road, then what stands, into the list.
  function hazards(g, c, all) {
    var i, j, h, sorted = [], b;
    for (i = 0; i < all.length; i++) {
      h = hazardOf(all[i]);
      if (h && h.z < FADE_FROM && h.z + h.len > -EYE_BACK + 1.5) sorted.push(h);
    }
    sorted.sort(function (a, b2) { return b2.z - a.z; });
    for (i = 0; i < sorted.length; i++) {
      h = sorted[i];
      if (h.kind === 'gap') { gapGround(g, c, h); continue; }
      if (h.kind === 'beam') {
        beamGround(g, c, h);
        if (h.z > BEHIND) add(c, h.z, beamItem, h);
        continue;
      }
      if (h.kind === 'fire') fireGround(g, c, h);
      else if (h.kind === 'spikes') spikesGround(g, c, h);
      else rocksGround(g, c, h);
      if (!h.done) stopLine(g, c, h);
      if (h.kind === 'fire') {
        if (h.z + h.len / 2 > BEHIND) add(c, h.z + h.len / 2, fireItem, h);
      } else if (h.kind === 'spikes') {
        for (j = 0; j < 2; j++) {
          b = h.z + h.len * (j ? 0.28 : 0.72);
          if (b > BEHIND) add(c, b, spearRow, { h: h, row: j });
        }
      } else {
        if (h.z > BEHIND) add(c, h.z, overhang, h);
        if (h.state === 'warn' && h.z + h.len / 2 > BEHIND) add(c, h.z + h.len / 2, pebbles, h);
        if (h.state === 'danger') {
          for (j = 0; j < 3; j++) {
            b = boulderAt(c, h, j);
            if (b.z > BEHIND) add(c, b.z, boulderItem, { h: h, b: b, j: j });
          }
        }
      }
    }
  }

  // ---- the coins: drops of water --------------------------------------------------------------

  function dropItem(g, c, z, o) {
    var p = project(o.x, o.y, z), k = p.k, a = fade(z), turn = Math.cos(c.now * 3.2 + z * 0.7 + o.x), s, ground;
    if (a <= 0) return;
    ground = project(o.x, 0, z);
    oval(g, ground.x, ground.y, k * 0.16, k * 0.16 * flat(z));
    g.fillStyle = c.pal.shade;
    g.fill();
    g.save();
    g.globalAlpha *= a;
    g.translate(p.x, p.y + Math.sin(c.now * 4 + z) * k * 0.03);
    g.scale(k * (0.72 + 0.28 * Math.abs(turn)), k);
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(0, -0.3);
    g.bezierCurveTo(0.05, -0.16, 0.19, -0.08, 0.19, 0.06);
    g.arc(0, 0.06, 0.19, 0, PI);
    g.bezierCurveTo(-0.19, -0.08, -0.05, -0.16, 0, -0.3);
    g.closePath();
    g.fillStyle = '#62ddff';
    g.fill();
    g.lineWidth = weight(k) / k;
    g.strokeStyle = '#123f96';
    g.stroke();
    if (k > 24) {
      g.beginPath();
      g.moveTo(0.19, 0.06);
      g.arc(0, 0.06, 0.19, 0, PI * 0.8);
      g.quadraticCurveTo(0.02, 0.2, 0.12, -0.06);
      g.closePath();
      g.fillStyle = '#1f9ce8';
      g.fill();
      oval(g, -0.07, -0.02, 0.045, 0.085);
      g.fillStyle = '#ffffff';
      g.fill();
    }
    g.restore();
    s = 0.5 + 0.5 * Math.sin(c.now * 5 + z * 1.3);
    if (k > 24 && s > 0.2) {
      glint(g, p.x + k * 0.16, p.y - k * 0.2, k * 0.16 * s, c.now * 0.8);
      g.fillStyle = alpha(255, 255, 255, a);
      g.fill();
    }
  }

  // ---- the bosses -------------------------------------------------------------------------------
  //
  // Three creatures of fire, one to a scenery, each facing the camera with a face to read:
  //   0  FLICKERFOX  a fox spirit with a fan of flame for tails, at the shrine
  //   1  SLAGJAW     a boulder of basalt with a molten maw and two floating fists, in the cavern
  //   2  CINDEROWL   a great owl with wings of flame feathers, over the sky bridge
  // Each is drawn about its own foot (the pen at the middle of its underside, a metre a unit, y
  // down), up to 4.5 high and 4 wide. What it is doing comes as `m`:
  //   t      seconds, for breathing and flickering
  //   wind   0..1: how far it has wound up to attack (its mouth opens, a ball of fire grows in it)
  //   pain   0..1: just hit (its eyes screw shut)
  //   out    0..1: beaten, its fire going out
  //   rank   1, 2, 3: how strong (more tails, horns, feathers; hotter flames)
  //   ol     the weight of its outline
  var BOSS_NAMES = ['FLICKERFOX', 'SLAGJAW', 'CINDEROWL'];
  var BOSS_TITLES = ['the ember fox', 'the molten maw', 'the comet owl'];
  // Where its eyes are, above its foot, and how wide its face is: for the cut-in.
  var BOSS_EYES = [2.62, 2.3, 2.75], BOSS_FACE = [3.4, 3.4, 3.2];
  // Seconds a boss takes to come down into the fight, to wind up, and to fade once beaten.
  var ENTERS = 1.1, WINDS = 0.45, FADES_AT = 1.1, FADES = 0.9;

  var BOSS_PAL = [
    { body: '#ff8a2a', bodyShade: '#d4541c', bodyLit: '#ffb45c', pale: '#fff1d0', paleShade: '#f0c59a', dark: '#3a1a2e', mark: '#e0262e',
      flame: '#ff5a1f', flameMid: '#ffb21f', flameCore: '#fff3b0', eye: '#ffc21f', eyeDeep: '#e2600f', eyeWhite: '#fffbe8' },
    { body: '#62496a', bodyShade: '#382742', bodyLit: '#93708c', pale: '#e9dccb', paleShade: '#b79f98', dark: '#241528', mark: '#ff8a1e',
      flame: '#ff5a1f', flameMid: '#ffb21f', flameCore: '#fff3b0', eye: '#ffe45c', eyeDeep: '#ff9a1e', eyeWhite: '#fff8d0' },
    { body: '#7a2c66', bodyShade: '#4c173f', bodyLit: '#a84a86', pale: '#ffe9b4', paleShade: '#f2bd7c', dark: '#2e1030', mark: '#ff7a1f',
      flame: '#ff5a1f', flameMid: '#ffb21f', flameCore: '#fff3b0', eye: '#ffd21f', eyeDeep: '#f0760f', eyeWhite: '#fffbe8' }
  ];
  // The same creature a rank up burns crimson, and a rank above that blue-white; one that has
  // just been hit is all white for a moment (an impact frame), and a beaten one is ash.
  function tinted(pal, change) {
    var out = {}, key;
    for (key in pal) if (Object.prototype.hasOwnProperty.call(pal, key)) out[key] = change(key, pal[key]);
    return out;
  }
  function isFlame(key) { return key.indexOf('flame') === 0; }
  var BOSS_LOOKS = (function () {
    var all = [], k;
    for (k = 0; k < 3; k++) {
      all.push({
        ranks: [
          BOSS_PAL[k],
          tinted(BOSS_PAL[k], function (key, v) {
            return key === 'flame' ? '#ff2450' : (key === 'flameMid' ? '#ff7a3c' : (key === 'flameCore' ? '#ffe9a8' : (key.indexOf('body') === 0 ? blend(v, '#8a1038', 0.28) : v)));
          }),
          tinted(BOSS_PAL[k], function (key, v) {
            return key === 'flame' ? '#3c78ff' : (key === 'flameMid' ? '#6fd8ff' : (key === 'flameCore' ? '#ffffff' : (key.indexOf('body') === 0 ? blend(v, '#2a1c6a', 0.42) : v)));
          })
        ],
        white: tinted(BOSS_PAL[k], function (key) { return key.indexOf('Shade') > 0 || key === 'dark' || key === 'eyeDeep' ? '#ffb4a8' : '#ffffff'; }),
        ash: tinted(BOSS_PAL[k], function (key, v) { return isFlame(key) ? blend(v, '#b9b6c6', 0.86) : blend(v, '#77738a', 0.66); })
      });
    }
    return all;
  })();

  // Eyes screwed shut with the pain (> <), or gone round and round (beaten), about (x, y).
  function shutEye(g, x, y, r, s, beaten, ol) {
    var a;
    g.strokeStyle = INK;
    g.lineWidth = Math.max(ol * 2.4, r * 0.24);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    if (beaten) {
      for (a = 0; a < 13; a += 0.5) g.lineTo(x + Math.cos(a * s) * r * a / 13, y + Math.sin(a * s) * r * a / 13);
    } else {
      g.moveTo(x + s * r, y - r * 0.7);
      g.lineTo(x - s * r * 0.6, y);
      g.lineTo(x + s * r, y + r * 0.7);
    }
    g.stroke();
  }

  // The ball of fire growing in a mouth at (x, y), and the lines of light it draws in.
  function windUp(g, m, P, x, y) {
    var w = m.wind, i, a, at, r;
    if (w <= 0) return;
    g.strokeStyle = P.flameCore;
    g.lineWidth = m.ol * 1.6;
    g.lineCap = 'round';
    g.beginPath();
    for (i = 0; i < 14; i++) {
      a = i / 14 * TAU + hash(i) * 0.4;
      at = 3.3 - 2.5 * frac(m.t * 1.9 + hash(i + 5));
      g.moveTo(x + Math.cos(a) * at, y + Math.sin(a) * at * 0.9);
      g.lineTo(x + Math.cos(a) * (at - 0.5), y + Math.sin(a) * (at - 0.5) * 0.9);
    }
    g.stroke();
    r = (0.18 + 0.3 * w) * (1 + 0.08 * Math.sin(m.t * 43));
    star(g, x, y, r * 1.7, 0.55, 8, m.t * 2, 3);
    g.fillStyle = P.flame;
    g.fill();
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    inked(g, P.flameMid, m.ol * 2);
    g.fill();
    disc(g, x, y, r * 0.68, P.flameCore);
    disc(g, x - r * 0.2, y - r * 0.22, r * 0.3, '#ffffff');
  }

  // The flames that stand out all round a boss, behind it: its heat. `r`: how far out, metres.
  // Each boss burns its own way, so that the three are told apart by their outline alone: the
  // fox in long licking tongues, the golem in a low crown of broad squat ones, the owl in many
  // thin quills. [tongues more or fewer, their width in metres, their height as a share, how
  // much the tips bend.]
  var AURAS = [[0, 0.9, 1, 0.4], [-3, 1.5, 0.62, 0.15], [5, 0.56, 1.12, 0.25]];
  function aura(g, m, P, cx, cy, r) {
    var style = AURAS[m.kind] || AURAS[0], n = 9 + Math.min(3, m.rank) * 2 + style[0], i, a, tall;
    if (m.out > 0.5) return;
    for (i = 0; i < n; i++) {
      a = (i / n - 0.5 + 0.5 / n) * 4.6;
      tall = (0.9 + 0.5 * hash(i + 7) + 0.25 * Math.sin(m.t * 5 + i * 2.1)) * (1 + 0.5 * m.wind + 0.12 * m.rank) * (1 - m.out * 2) * style[2];
      g.save();
      g.translate(cx + Math.sin(a) * r * 0.86, cy - Math.cos(a) * r);
      g.rotate(a);
      flame(g, 0, 0.3, style[1], tall + 0.3, style[3] * Math.sin(m.t * 4 + i * 1.7));
      g.fillStyle = i % 2 ? P.flame : P.flameMid;
      g.fill();
      g.restore();
    }
  }

  // -- 0: Flickerfox

  function foxEye(g, m, P, s) {
    g.save();
    g.translate(s * 0.68, -0.12);
    g.scale(s, 1 - 0.4 * m.wind);
    g.rotate(-0.24);
    g.beginPath();
    g.moveTo(-0.44, 0.1);
    g.quadraticCurveTo(-0.06, -0.46, 0.54, -0.06);
    g.quadraticCurveTo(0.1, 0.34, -0.44, 0.1);
    g.closePath();
    g.fillStyle = P.eyeWhite;
    g.fill();
    g.save();
    g.clip();
    disc(g, 0.04, -0.05, 0.25, m.wind > 0.5 ? '#ffffff' : P.eye);
    g.beginPath();
    g.arc(0.04, -0.05, 0.25, PI, TAU);
    g.closePath();
    g.fillStyle = m.wind > 0.5 ? P.flameCore : P.eyeDeep;
    g.fill();
    oval(g, 0.04, -0.04, 0.055, 0.2);
    g.fillStyle = INK;
    g.fill();
    disc(g, -0.08, -0.15, 0.075, '#ffffff');
    disc(g, 0.13, 0.04, 0.035, '#ffffff');
    g.restore();
    g.beginPath();                                       // the lid, flicked up at the corner
    g.moveTo(-0.48, 0.12);
    g.quadraticCurveTo(-0.06, -0.52, 0.56, -0.1);
    g.lineTo(0.84, -0.24);
    g.lineTo(0.56, 0.02);
    g.quadraticCurveTo(-0.04, -0.36, -0.44, 0.1);
    g.closePath();
    g.fillStyle = INK;
    g.fill();
    poly(g, [0.3, 0.2, 0.86, -0.06, 0.62, 0.28]);        // the red paint under it
    g.fillStyle = P.mark;
    g.fill();
    g.restore();
  }

  function fox(g, m, P) {
    var t = m.t, ol = m.ol, n = Math.min(7, 3 + (m.rank - 1) * 2), i, a, sway, len, s, open = m.wind, lost = m.out;
    g.lineJoin = 'round';
    // The tails: a fan of flames behind it. Wound up, they stand straight and longer.
    for (i = 0; i < n; i++) {
      a = (i - (n - 1) / 2) * (2.1 / n) * (1 - 0.4 * open);
      sway = 0.13 * Math.sin(t * 2.2 + i * 1.3) * (1 - open) + 0.05 * Math.sin(t * 31 + i) * open;
      len = (2.7 + 0.5 * hash(i + 3)) * (1 + 0.28 * open) * (1 - 0.45 * lost);
      g.save();
      g.translate(a * 0.45, -1.2);
      g.rotate(a + sway);
      flame(g, 0, 0, 1.05, len, 0.36 * Math.sin(t * 3 + i * 2));
      inked(g, P.flame, ol * 2);
      g.fill();
      flame(g, 0, -0.1, 0.64, len * 0.72, 0.3 * Math.sin(t * 3.4 + i * 2));
      g.fillStyle = P.flameMid;
      g.fill();
      flame(g, 0, -0.16, 0.3, len * 0.42, 0.2 * Math.sin(t * 4 + i));
      g.fillStyle = P.flameCore;
      g.fill();
      g.restore();
    }
    // The body: small, seated, with a bib of pale fur and two paws.
    g.beginPath();
    g.moveTo(-0.75, -1.8);
    g.bezierCurveTo(-1.2, -1.0, -1.0, -0.1, -0.3, -0.04);
    g.lineTo(0.3, -0.04);
    g.bezierCurveTo(1.0, -0.1, 1.2, -1.0, 0.75, -1.8);
    g.closePath();
    inked(g, P.body, ol * 2);
    g.fill();
    g.beginPath();
    g.moveTo(0.4, -1.8);
    g.bezierCurveTo(0.7, -1.0, 0.6, -0.3, 0.3, -0.04);
    g.bezierCurveTo(1.0, -0.1, 1.2, -1.0, 0.75, -1.8);
    g.closePath();
    g.fillStyle = P.bodyShade;
    g.fill();
    poly(g, [-0.52, -1.75, 0.52, -1.75, 0.66, -1.22, 0.38, -1.04, 0.44, -0.72, 0.15, -0.64, 0, -0.36, -0.15, -0.64, -0.44, -0.72, -0.38, -1.04, -0.66, -1.22]);
    inked(g, P.pale, ol * 2);
    g.fill();
    poly(g, [0.1, -1.75, 0.52, -1.75, 0.66, -1.22, 0.38, -1.04, 0.44, -0.72, 0.15, -0.64, 0, -0.36, 0.1, -0.9]);
    g.fillStyle = P.paleShade;
    g.fill();
    for (s = -1; s <= 1; s += 2) {
      oval(g, s * 0.52, -0.14 - 0.25 * open, 0.3, 0.2);
      inked(g, m.rank > 1 ? P.dark : P.pale, ol * 2);
      g.fill();
    }
    // The head.
    g.save();
    g.translate(0, -2.5 + 0.05 * Math.sin(t * 2.1) + 0.1 * open);
    g.rotate(0.05 * Math.sin(t * 1.3) * (1 - open));
    for (s = -1; s <= 1; s += 2) {                       // ears
      poly(g, [s * 0.5, -0.55, s * 1.32, -1.9, s * 1.46, -0.25]);
      inked(g, P.body, ol * 2);
      g.fill();
      poly(g, [s * 0.76, -0.62, s * 1.24, -1.5, s * 1.3, -0.48]);
      g.fillStyle = P.dark;
      g.fill();
      if (m.rank > 1) {                                  // tipped with flame
        flame(g, s * 1.32, -1.78, 0.34, 0.7 + 0.1 * Math.sin(t * 9 + s), s * 0.3);
        inked(g, P.flame, ol * 2);
        g.fill();
      }
    }
    g.beginPath();
    g.moveTo(0, -0.8);
    g.quadraticCurveTo(-0.9, -0.86, -1.3, -0.3);
    g.lineTo(-1.98, 0.04);
    g.lineTo(-1.46, 0.22);
    g.lineTo(-1.8, 0.58);
    g.lineTo(-1.2, 0.62);
    g.quadraticCurveTo(-0.7, 1.16, 0, 1.24);
    g.quadraticCurveTo(0.7, 1.16, 1.2, 0.62);
    g.lineTo(1.8, 0.58);
    g.lineTo(1.46, 0.22);
    g.lineTo(1.98, 0.04);
    g.lineTo(1.3, -0.3);
    g.quadraticCurveTo(0.9, -0.86, 0, -0.8);
    g.closePath();
    inked(g, P.body, ol * 2);
    g.fill();
    poly(g, [0.7, -0.76, 1.3, -0.3, 1.98, 0.04, 1.46, 0.22, 1.0, 0.14, 1.12, -0.3]);
    g.fillStyle = P.bodyShade;
    g.fill();
    g.strokeStyle = P.bodyLit;                           // lit along the brow
    g.lineWidth = 0.07;
    g.beginPath();
    g.moveTo(-1.22, -0.3);
    g.quadraticCurveTo(-0.86, -0.76, -0.1, -0.72);
    g.stroke();
    g.beginPath();                                       // the pale cheeks and muzzle
    g.moveTo(-1.8, 0.58);
    g.lineTo(-1.46, 0.22);
    g.quadraticCurveTo(-0.8, 0.12, -0.3, 0.36);
    g.lineTo(0, 0.6);
    g.lineTo(0.3, 0.36);
    g.quadraticCurveTo(0.8, 0.12, 1.46, 0.22);
    g.lineTo(1.8, 0.58);
    g.lineTo(1.2, 0.62);
    g.quadraticCurveTo(0.7, 1.16, 0, 1.24);
    g.quadraticCurveTo(-0.7, 1.16, -1.2, 0.62);
    g.closePath();
    g.fillStyle = P.pale;
    g.fill();
    g.beginPath();
    g.moveTo(0.5, 1.14);
    g.quadraticCurveTo(0.9, 0.98, 1.2, 0.62);
    g.lineTo(1.8, 0.58);
    g.lineTo(1.46, 0.22);
    g.quadraticCurveTo(1.2, 0.5, 0.5, 1.14);
    g.closePath();
    g.fillStyle = P.paleShade;
    g.fill();
    if (m.pain > 0.3 || lost > 0) {
      shutEye(g, -0.68, -0.14, 0.3, -1, lost > 0, ol);
      shutEye(g, 0.68, -0.14, 0.3, 1, lost > 0, ol);
    } else {
      foxEye(g, m, P, -1);
      foxEye(g, m, P, 1);
    }
    poly(g, [0, -0.72, 0.14, -0.46, 0, -0.24, -0.14, -0.46]);          // the mark on its brow
    g.fillStyle = P.mark;
    g.fill();
    disc(g, -0.3, -0.5, 0.06, P.mark);
    disc(g, 0.3, -0.5, 0.06, P.mark);
    poly(g, [-0.14, 0.54, 0.14, 0.54, 0, 0.7]);
    g.fillStyle = INK;
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = Math.max(ol * 1.4, 0.04);
    g.lineCap = 'round';
    if (open > 0.05 || m.pain > 0.3) {
      // The mouth, open: fangs above and below.
      g.beginPath();
      g.moveTo(-0.42, 0.76);
      g.quadraticCurveTo(0, 0.7, 0.42, 0.76);
      g.quadraticCurveTo(0.3, 0.86 + 0.42 * Math.max(open, 0.4), 0, 0.9 + 0.42 * Math.max(open, 0.4));
      g.quadraticCurveTo(-0.3, 0.86 + 0.42 * Math.max(open, 0.4), -0.42, 0.76);
      g.closePath();
      inked(g, '#7a1028', ol * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      poly(g, [-0.3, 0.75, -0.14, 0.74, -0.22, 0.94]);
      g.fill();
      poly(g, [0.3, 0.75, 0.14, 0.74, 0.22, 0.94]);
      g.fill();
    } else {
      g.beginPath();
      g.moveTo(0, 0.7);
      g.quadraticCurveTo(-0.06, 0.94, -0.4, 0.84);
      g.moveTo(0, 0.7);
      g.quadraticCurveTo(0.06, 0.94, 0.4, 0.84);
      g.stroke();
      poly(g, [0.16, 0.88, 0.3, 0.86, 0.24, 1.02]);
      g.fillStyle = '#ffffff';
      g.fill();
    }
    g.lineWidth = Math.max(ol, 0.025);
    g.beginPath();
    for (s = -1; s <= 1; s += 2) {
      g.moveTo(s * 0.95, 0.5);
      g.lineTo(s * 1.72, 0.4);
      g.moveTo(s * 0.95, 0.62);
      g.lineTo(s * 1.66, 0.74);
    }
    g.stroke();
    if (m.rank > 1) {
      // A stronger one wears a crown of flame.
      for (i = -1; i <= 1; i++) {
        flame(g, i * 0.42, -0.74, 0.44, (i ? 0.7 : 1.05) + 0.12 * Math.sin(t * 8 + i), 0.25 * Math.sin(t * 5 + i));
        inked(g, P.flame, ol * 2);
        g.fill();
        flame(g, i * 0.42, -0.76, 0.22, (i ? 0.36 : 0.56), 0.2 * Math.sin(t * 6 + i));
        g.fillStyle = P.flameCore;
        g.fill();
      }
    }
    windUp(g, m, P, 0, 1.05);
    g.restore();
  }

  // -- 1: Slagjaw

  function golemFist(g, m, P, s) {
    var t = m.t, ol = m.ol, lift = m.wind * 1.5, r = 0.62;
    g.save();
    g.translate(s * (2.0 + 0.5 * m.pain), -1.3 - lift + 0.12 * Math.sin(t * 2.4 + s) + 0.06 * Math.sin(t * 37) * m.wind);
    g.rotate(s * (0.2 + 0.4 * m.wind));
    poly(g, [-r, -r * 0.5, -r * 0.5, -r, r * 0.5, -r * 0.96, r, -r * 0.4, r * 0.9, r * 0.5, r * 0.3, r, -r * 0.6, r * 0.86]);
    inked(g, P.body, ol * 2);
    g.fill();
    poly(g, [0, r * 0.2, r, -r * 0.4, r * 0.9, r * 0.5, r * 0.3, r, -r * 0.6, r * 0.86]);
    g.fillStyle = P.bodyShade;
    g.fill();
    poly(g, [-r, -r * 0.5, -r * 0.5, -r, r * 0.5, -r * 0.96, r * 0.2, -r * 0.6, -r * 0.6, -r * 0.5]);
    g.fillStyle = P.bodyLit;
    g.fill();
    g.strokeStyle = P.mark;                              // the molten seams between its knuckles
    g.lineWidth = 0.09;
    g.beginPath();
    g.moveTo(-r * 0.4, -r * 0.4);
    g.lineTo(-r * 0.3, r * 0.5);
    g.moveTo(r * 0.15, -r * 0.5);
    g.lineTo(r * 0.2, r * 0.6);
    g.stroke();
    g.restore();
  }

  function golem(g, m, P) {
    var t = m.t, ol = m.ol, open = Math.max(m.wind, m.out * 0.8, m.pain > 0.3 ? 0.5 : 0), s, i, x, gap = 0.16 + 0.07 * Math.sin(t * 2) + 0.75 * open, hot = m.out > 0 ? 0 : 1;
    var horns = Math.min(3, m.rank);
    g.lineJoin = 'round';
    // Drips of lava under it.
    if (hot) {
      for (i = 0; i < 3; i++) {
        x = (i - 1) * 0.7;
        s = frac(t * 0.5 + i * 0.37);
        capsule(g, x, 0, x, 0.25 + 0.5 * s, 0.26, 0.1);
        g.fillStyle = P.flameMid;
        g.fill();
        disc(g, x, 0.5 + s * 1.3, 0.1 * (1 - s), P.flameMid);
      }
    }
    golemFist(g, m, P, -1);
    golemFist(g, m, P, 1);
    // Horns of dark glass, more of them on a stronger one.
    for (s = -1; s <= 1; s += 2) {
      for (i = 0; i < horns; i++) {
        g.save();
        g.translate(s * (1.0 - i * 0.42), -3.3 - i * 0.14);
        g.rotate(s * (0.52 - i * 0.3));
        poly(g, [-0.3, 0, 0.3, 0, 0.06, -1.25 + i * 0.3]);
        inked(g, P.dark, ol * 2);
        g.fill();
        poly(g, [-0.3, 0, -0.05, 0, 0.06, -1.25 + i * 0.3]);
        g.fillStyle = P.bodyLit;
        g.fill();
        poly(g, [-0.07, -0.86 + i * 0.3, 0.14, -0.86 + i * 0.3, 0.06, -1.25 + i * 0.3]);
        g.fillStyle = hot ? P.mark : P.bodyLit;
        g.fill();
        g.restore();
      }
    }
    // The boulder of a body, lit from below by its own fire.
    poly(g, [-1.15, -0.12, -1.72, -0.95, -1.82, -2.1, -1.4, -3.1, -0.6, -3.56, 0.5, -3.62, 1.32, -3.16, 1.82, -2.2, 1.74, -1.0, 1.2, -0.14, 0.4, 0.06, -0.5, 0.04]);
    inked(g, P.body, ol * 2);
    g.fill();
    poly(g, [0.3, -1.4, 1.1, -2.2, 1.32, -3.16, 1.82, -2.2, 1.74, -1.0, 1.2, -0.14, 0.4, 0.06, 0.1, -0.5]);
    g.fillStyle = P.bodyShade;
    g.fill();
    poly(g, [-1.4, -3.1, -0.6, -3.56, 0.5, -3.62, 1.32, -3.16, 0.6, -3.3, -0.5, -3.26, -1.2, -2.86]);
    g.fillStyle = P.bodyLit;
    g.fill();
    if (hot) {
      g.strokeStyle = m.rim;
      g.lineWidth = 0.08;
      g.beginPath();
      g.moveTo(-1.6, -0.95);
      g.lineTo(-1.08, -0.18);
      g.lineTo(-0.5, -0.03);
      g.stroke();
    }
    // Seams of fire across it.
    for (i = 0; i < 2; i++) {
      g.strokeStyle = i ? (hot ? P.flameCore : P.bodyShade) : (hot ? P.mark : P.dark);
      g.lineWidth = i ? 0.05 : 0.14;
      g.beginPath();
      g.moveTo(-1.74, -1.9);
      g.lineTo(-1.3, -1.7);
      g.lineTo(-1.42, -1.25);
      g.moveTo(1.76, -1.85);
      g.lineTo(1.34, -1.62);
      g.lineTo(1.5, -1.2);
      g.moveTo(-0.3, -3.56);
      g.lineTo(-0.1, -3.2);
      g.lineTo(-0.34, -2.95);
      g.moveTo(0.9, -3.38);
      g.lineTo(0.7, -3.05);
      g.stroke();
    }
    // The maw: molten inside, with teeth of rock; the lower jaw drops as it winds up.
    poly(g, [-1.3, -1.62, 1.3, -1.62, 1.36, -1.3 + gap, 1.0, -0.5 + gap * 0.5, -1.0, -0.5 + gap * 0.5, -1.36, -1.3 + gap]);
    g.fillStyle = hot ? P.flame : P.dark;
    g.fill();
    if (hot) {
      poly(g, [-1.0, -1.5, 1.0, -1.5, 0.9, -1.1 + gap, -0.9, -1.1 + gap]);
      g.fillStyle = P.flameMid;
      g.fill();
      poly(g, [-0.6, -1.45, 0.6, -1.45, 0.5, -1.2 + gap * 0.9, -0.5, -1.2 + gap * 0.9]);
      g.fillStyle = P.flameCore;
      g.fill();
    }
    g.fillStyle = P.pale;
    for (i = 0; i < 5; i++) {                            // the teeth above
      x = -1.0 + i * 0.5;
      poly(g, [x - 0.2, -1.64, x + 0.2, -1.64, x + 0.03 * (i - 2), -1.3]);
      inked(g, P.pale, ol);
    }
    g.save();
    g.translate(0, gap);
    poly(g, [-1.46, -1.36, -1.18, -1.48, 1.18, -1.48, 1.46, -1.36, 1.2, -0.42, 0.5, -0.2, -0.5, -0.2, -1.2, -0.42]);
    inked(g, P.body, ol * 2);
    g.fill();
    poly(g, [0.4, -1.3, 1.46, -1.36, 1.2, -0.42, 0.5, -0.2, 0.1, -0.5]);
    g.fillStyle = P.bodyShade;
    g.fill();
    for (i = 0; i < 4; i++) {                            // ... and the tusks below
      x = -0.84 + i * 0.56;
      poly(g, [x - 0.22, -1.44, x + 0.22, -1.44, x, -1.44 - (i === 0 || i === 3 ? 0.62 : 0.36)]);
      inked(g, P.pale, ol);
      poly(g, [x, -1.44, x + 0.22, -1.44, x, -1.44 - (i === 0 || i === 3 ? 0.62 : 0.36)]);
      g.fillStyle = P.paleShade;
      g.fill();
    }
    g.restore();
    // The eyes burn under a heavy brow.
    if (m.pain > 0.3 || m.out > 0) {
      shutEye(g, -0.72, -2.32, 0.3, -1, m.out > 0, ol);
      shutEye(g, 0.72, -2.32, 0.3, 1, m.out > 0, ol);
    } else {
      for (s = -1; s <= 1; s += 2) {
        poly(g, [s * 0.26, -2.14, s * 1.22, -2.5, s * 1.2, -2.08, s * 0.4, -1.96]);
        g.fillStyle = INK;
        g.fill();
        poly(g, [s * 0.32, -2.16, s * 1.16, -2.62, s * 1.16, -2.14, s * 0.42, -2.02]);
        g.fillStyle = m.wind > 0.5 ? '#ffffff' : P.eye;
        g.fill();
        poly(g, [s * 0.32, -2.16, s * 1.16, -2.62, s * 1.16, -2.4, s * 0.36, -2.1]);
        g.fillStyle = m.wind > 0.5 ? P.flameCore : P.eyeDeep;
        g.fill();
        oval(g, s * 0.76, -2.26, 0.09 - 0.03 * m.wind, 0.15);
        g.fillStyle = INK;
        g.fill();
        disc(g, s * 0.76 - 0.12, -2.34, 0.06, '#ffffff');
      }
    }
    poly(g, [-1.56, -2.86, -0.9, -2.74, 0, -2.3, 0.9, -2.74, 1.56, -2.86, 1.34, -3.2, 0.5, -3.02, 0, -2.76, -0.5, -3.02, -1.34, -3.2]);
    inked(g, P.body, ol * 2);
    g.fill();
    poly(g, [0, -2.3, 0.9, -2.74, 1.56, -2.86, 1.34, -3.2, 0.5, -3.02, 0, -2.76]);
    g.fillStyle = P.bodyShade;
    g.fill();
    if (m.rank > 1 && hot) {
      // A stronger one has a crown of magma.
      for (i = -2; i <= 2; i++) {
        flame(g, i * 0.42, -3.5, 0.44, 0.8 + 0.3 * hash(i + 9) + 0.12 * Math.sin(t * 8 + i), 0.25 * Math.sin(t * 5 + i));
        inked(g, P.flame, ol * 2);
        g.fill();
        flame(g, i * 0.42, -3.52, 0.2, 0.42, 0.2 * Math.sin(t * 6 + i));
        g.fillStyle = P.flameCore;
        g.fill();
      }
    }
    windUp(g, m, P, 0, -1.3 + gap * 0.55);
  }

  // -- 2: Cinderowl

  function owlEye(g, m, P, s) {
    var x = s * 0.56, y = -2.78, small = m.wind > 0.3;
    disc(g, x, y, 0.5, m.wind > 0.5 ? '#ffffff' : P.flame);
    g.beginPath();
    g.arc(x, y, 0.41, 0, TAU);
    inked(g, P.eye, m.ol);
    g.beginPath();
    g.arc(x, y, 0.41, PI, TAU);
    g.closePath();
    g.fillStyle = P.eyeDeep;
    g.fill();
    disc(g, x + s * 0.04, y + 0.02, small ? 0.1 : 0.23, INK);
    disc(g, x - 0.12, y - 0.15, 0.1, '#ffffff');
    disc(g, x + 0.14, y + 0.14, 0.05, '#ffffff');
    // A lid drawn low and slanted: it scowls.
    g.beginPath();
    g.moveTo(x - s * 0.56, y - 0.2 + 0.2 * (small ? 0 : 1));
    g.lineTo(x + s * 0.56, y - 0.5);
    g.lineTo(x + s * 0.5, y - 0.62);
    g.lineTo(x - s * 0.6, y - 0.52);
    g.closePath();
    g.fillStyle = P.body;
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = m.ol * 1.5;
    g.beginPath();
    g.moveTo(x - s * 0.56, y - 0.2 + 0.2 * (small ? 0 : 1));
    g.lineTo(x + s * 0.56, y - 0.5);
    g.stroke();
  }

  function owlWing(g, m, P, s) {
    var t = m.t, ol = m.ol, n = 5 + Math.min(2, m.rank - 1), i, a, len, flap = 0.22 * Math.sin(t * 3.1) * (1 - m.wind) - 0.75 * m.wind + 0.5 * m.out;
    g.save();
    g.translate(s * 1.02, -2.4);
    g.scale(s, 1);
    // The feathers: flames in a fan, from pointing up to pointing down and out.
    for (i = n - 1; i >= 0; i--) {
      a = 0.75 + i * (1.75 / n) + flap * (1 - i * 0.08);
      len = (2.1 - 0.14 * i) * (1 + 0.2 * m.wind) * (1 - 0.4 * m.out);
      g.save();
      g.rotate(a);
      flame(g, 0, -0.2, 0.62, len, 0.3 * Math.sin(t * 4 + i * 1.6));
      inked(g, P.flame, ol * 2);
      g.fill();
      flame(g, 0, -0.26, 0.36, len * 0.7, 0.25 * Math.sin(t * 4.6 + i * 1.6));
      g.fillStyle = P.flameMid;
      g.fill();
      flame(g, 0, -0.3, 0.16, len * 0.4, 0.2 * Math.sin(t * 5 + i));
      g.fillStyle = P.flameCore;
      g.fill();
      g.restore();
    }
    // The shoulder they grow from.
    g.rotate(0.9 + flap * 0.6);
    g.beginPath();
    g.moveTo(-0.5, 0.2);
    g.quadraticCurveTo(-0.4, -0.9, 0.2, -1.0);
    g.quadraticCurveTo(0.62, -0.5, 0.3, 0.3);
    g.closePath();
    inked(g, P.body, ol * 2);
    g.fill();
    g.beginPath();
    g.moveTo(0.2, -1.0);
    g.quadraticCurveTo(0.62, -0.5, 0.3, 0.3);
    g.quadraticCurveTo(0.3, -0.4, 0.2, -1.0);
    g.closePath();
    g.fillStyle = P.bodyShade;
    g.fill();
    g.restore();
  }

  function owl(g, m, P) {
    var t = m.t, ol = m.ol, s, i, j, x, y, open = Math.max(m.wind, m.pain > 0.3 ? 0.5 : 0);
    g.lineJoin = 'round';
    // A tail of three flames under it, and the wings.
    for (i = -1; i <= 1; i++) {
      g.save();
      g.translate(i * 0.36, -0.5);
      g.rotate(PI + i * 0.36 + 0.08 * Math.sin(t * 3 + i));
      flame(g, 0, 0, 0.56, (1.15 - Math.abs(i) * 0.25) * (1 - 0.5 * m.out), 0.2 * Math.sin(t * 4 + i));
      inked(g, P.flame, ol * 2);
      g.fill();
      flame(g, 0, -0.05, 0.28, 0.6 * (1 - 0.5 * m.out), 0.2 * Math.sin(t * 5 + i));
      g.fillStyle = P.flameMid;
      g.fill();
      g.restore();
    }
    owlWing(g, m, P, -1);
    owlWing(g, m, P, 1);
    // The tufts on its head: flames.
    for (s = -1; s <= 1; s += 2) {
      g.save();
      g.translate(s * 0.72, -3.42);
      g.rotate(s * 0.42);
      flame(g, 0, 0.1, 0.62, 1.15 + 0.1 * Math.sin(t * 7 + s) + 0.4 * m.wind, s * 0.3);
      inked(g, P.flame, ol * 2);
      g.fill();
      flame(g, 0, 0.06, 0.32, 0.7, s * 0.24);
      g.fillStyle = P.flameMid;
      g.fill();
      g.restore();
    }
    if (m.rank > 1) {
      for (i = -1; i <= 1; i++) {
        flame(g, i * 0.3, -3.58, 0.4, (i ? 0.66 : 1.0) + 0.12 * Math.sin(t * 8 + i), 0.25 * Math.sin(t * 5 + i));
        inked(g, P.flame, ol * 2);
        g.fill();
        flame(g, i * 0.3, -3.6, 0.2, (i ? 0.34 : 0.52), 0.2 * Math.sin(t * 6 + i));
        g.fillStyle = P.flameCore;
        g.fill();
      }
    }
    // The body: an egg, plum, with a pale belly marked with rows of feathers.
    g.beginPath();
    g.moveTo(0, -3.66);
    g.bezierCurveTo(1.25, -3.66, 1.5, -1.9, 1.24, -0.95);
    g.bezierCurveTo(1.05, -0.2, 0.5, -0.1, 0, -0.1);
    g.bezierCurveTo(-0.5, -0.1, -1.05, -0.2, -1.24, -0.95);
    g.bezierCurveTo(-1.5, -1.9, -1.25, -3.66, 0, -3.66);
    g.closePath();
    inked(g, P.body, ol * 2);
    g.fill();
    g.beginPath();
    g.moveTo(0.5, -3.56);
    g.bezierCurveTo(1.25, -3.3, 1.5, -1.9, 1.24, -0.95);
    g.bezierCurveTo(1.05, -0.2, 0.5, -0.1, 0.2, -0.1);
    g.bezierCurveTo(0.9, -0.6, 1.1, -2.4, 0.5, -3.56);
    g.closePath();
    g.fillStyle = P.bodyShade;
    g.fill();
    g.strokeStyle = P.bodyLit;
    g.lineWidth = 0.08;
    g.beginPath();
    g.moveTo(-1.2, -2.0);
    g.quadraticCurveTo(-1.16, -3.2, -0.4, -3.52);
    g.stroke();
    oval(g, 0, -1.25, 0.84, 1.0);
    inked(g, P.pale, ol * 2);
    g.fill();
    g.save();                                            // its shaded side: a crescent down the right
    g.translate(0, -1.25);
    g.scale(0.8, 0.96);
    g.beginPath();
    g.arc(0, 0, 1, -1.2, 1.2);
    g.restore();
    g.quadraticCurveTo(0.56, -1.25, 0.29, -2.145);
    g.closePath();
    g.fillStyle = P.paleShade;
    g.fill();
    g.strokeStyle = P.mark;
    g.lineWidth = 0.07;
    g.lineCap = 'round';
    g.beginPath();
    for (j = 0; j < 3; j++) {
      for (i = 0; i < 3 - j % 2; i++) {
        x = (i - (2 - j % 2) / 2) * 0.46;
        y = -1.72 + j * 0.42;
        g.moveTo(x - 0.13, y);
        g.lineTo(x, y + 0.15);
        g.lineTo(x + 0.13, y);
      }
    }
    g.stroke();
    // Feet with three claws each.
    for (s = -1; s <= 1; s += 2) {
      for (i = -1; i <= 1; i++) {
        capsule(g, s * 0.46 + i * 0.13, -0.16, s * 0.46 + i * 0.2, 0.2 - 0.14 * m.wind, 0.15, 0.06);
        inked(g, P.flameMid, ol * 2);
        g.fill();
      }
    }
    // The face: two pale discs with a great round eye in each, and a beak between.
    for (s = -1; s <= 1; s += 2) {
      g.beginPath();
      g.arc(s * 0.56, -2.76, 0.68, 0, TAU);
      inked(g, P.pale, ol * 2);
      g.fill();
    }
    disc(g, 0.86, -2.6, 0.34, P.paleShade);
    if (m.pain > 0.3 || m.out > 0) {
      shutEye(g, -0.56, -2.78, 0.34, -1, m.out > 0, ol);
      shutEye(g, 0.56, -2.78, 0.34, 1, m.out > 0, ol);
    } else {
      owlEye(g, m, P, -1);
      owlEye(g, m, P, 1);
    }
    // The brow: a dark V that runs up into the tufts.
    poly(g, [0, -2.86, 0.5, -3.28, 1.22, -3.34, 0.9, -3.56, 0.3, -3.56, 0, -3.3, -0.3, -3.56, -0.9, -3.56, -1.22, -3.34, -0.5, -3.28]);
    inked(g, P.bodyShade, ol * 2);
    g.fill();
    poly(g, [-0.2, -2.56, 0.2, -2.56, 0, -2.2 + 0.1 * open]);
    inked(g, P.flameMid, ol * 2);
    g.fill();
    if (open > 0.05) {
      poly(g, [-0.17, -2.16 + 0.1 * open, 0.17, -2.16 + 0.1 * open, 0, -1.98 + 0.4 * open]);
      inked(g, P.mark, ol * 2);
      g.fill();
    }
    windUp(g, m, P, 0, -1.95 + 0.3 * open);
  }

  var BOSS_DRAW = [fox, golem, owl];

  function bossOf(b) {
    if (!b || typeof b !== 'object') return null;
    var kind = Math.round(num(b.kind, 0));
    return {
      kind: ((kind % 3) + 3) % 3, rank: clamp(Math.round(num(b.rank, 1)), 1, 99),
      x: clamp(num(b.x, 0), -8, 8), y: clamp(num(b.y, 1.5), 0, 6), z: clamp(num(b.z, 14), 4, 40),
      hp: unit(b.hp), hurt: unit(b.hurt), mood: b.mood, age: Math.max(0, num(b.age, 0))
    };
  }

  // What a boss is doing, as its drawing wants it (see above), at `ol` the weight of the line.
  function bossMood(b, t, ol, rim) {
    return {
      t: t, ol: ol, rim: rim, rank: b.rank, kind: b.kind, pain: b.hurt,
      wind: b.mood === 'charge' ? smooth(b.age / WINDS) : 0,
      out: b.mood === 'beaten' ? clamp(b.age / 0.5, 0.01, 1) : 0
    };
  }
  function bossLook(b) {
    var looks = BOSS_LOOKS[b.kind];
    if (b.mood === 'beaten') return b.age < 0.12 ? looks.white : looks.ash;
    return b.hurt > 0.62 ? looks.white : looks.ranks[Math.min(3, b.rank) - 1];
  }

  // The shadow a boss throws on the floor, and the ring that goes out where it lands.
  function bossGround(g, c, b) {
    var p = project(b.x, 0, b.z), enter = b.mood === 'enter' ? 1 - easeOut(b.age / ENTERS) : 0, gone = b.mood === 'beaten' ? clamp((b.age - FADES_AT) / FADES, 0, 1) : 0, ring;
    oval(g, p.x, p.y, p.k * 1.7 * (1 - enter * 0.6), p.k * 1.7 * flat(b.z) * (1 - enter * 0.6));
    g.fillStyle = alpha(30, 8, 30, 0.4 * (1 - gone));
    g.fill();
    if (b.mood === 'enter' && b.age > ENTERS * 0.7 && b.age < ENTERS * 0.7 + 0.6) {
      ring = (b.age - ENTERS * 0.7) / 0.6;
      oval(g, p.x, p.y, p.k * (1.5 + 5 * ring), p.k * (1.5 + 5 * ring) * flat(b.z));
      g.strokeStyle = alpha(255, 220, 140, 1 - ring);
      g.lineWidth = 10 * (1 - ring) + 1;
      g.stroke();
    }
  }

  function bossItem(g, c, z, b) {
    var p = project(b.x, b.y, z), k = p.k, t = c.now, m, P = bossLook(b), enter = 0, gone = 0, grow = 1, sx = 0, sy = 0, turn = 0, i, puff;
    if (b.mood === 'enter') {
      // It comes down out of the sky, a little too far, and settles.
      enter = 1 - overshoot(b.age / ENTERS);
      grow = 0.55 + 0.45 * easeOut(b.age / ENTERS);
    } else if (b.mood === 'beaten') {
      gone = clamp((b.age - FADES_AT) / FADES, 0, 1);
      sy = b.age * b.age * 0.5;
      turn = 0.22 * smooth(b.age / 1.2);
      sx = Math.sin(b.age * 40) * 0.12 * clamp(1 - b.age / 0.5, 0, 1);
    } else if (b.mood === 'charge') {
      sx = Math.sin(t * 47) * 0.05 * smooth(b.age / WINDS);
      grow = 1 + 0.07 * smooth(b.age / WINDS);
    } else {
      grow = 1 + 0.018 * Math.sin(t * 2.3);
    }
    if (b.hurt > 0) {                                    // it flinches from a hit
      sx += Math.sin(b.hurt * 31) * 0.22 * b.hurt;
      sy -= 0.25 * b.hurt * b.hurt;
    }
    if (gone >= 1) return;
    m = bossMood(b, t, weight(k) / k / grow, c.pal.rim);
    g.save();
    g.globalAlpha *= 1 - gone;
    g.translate(p.x + sx * k, p.y - enter * 9 * k + sy * k);
    g.scale(k * grow * (1 + 0.1 * b.hurt), k * grow * (1 - 0.08 * b.hurt));
    g.rotate(turn);
    aura(g, m, P, 0, -2, 1.9);
    BOSS_DRAW[b.kind](g, m, P);
    if (b.mood === 'beaten') {
      // Its fire is out: steam, where there was flame.
      for (i = 0; i < 9; i++) {
        puff = frac(b.age * 0.7 + hash(i + 2));
        disc(g, (hash(i + 20) - 0.5) * 3.4 + 0.3 * Math.sin(puff * 6 + i), -1 - puff * 4, 0.3 + 0.5 * puff, alpha(240, 244, 255, 0.7 * (1 - puff)));
      }
    }
    g.restore();
  }

  // ---- what flies in a fight ------------------------------------------------------------------

  // Metres across the spot a fireball comes down on, and across the ring that closes on it.
  var BOMB_SPOT = 0.9, BOMB_RING = 2.8;
  // How far down the floor a zone runs.
  var ZONE_FAR = 19;

  // Where a fireball will land: a ring on the floor that closes as it comes.
  function bombMark(g, c, o) {
    var p = project(clamp(num(o.tx, 0), -9, 9), 0, 0), u = unit(o.u), f = flat(0), r = lerp(BOMB_RING, BOMB_SPOT, u) * p.k, beat = u > 0.75 ? 0.6 + 0.4 * Math.sin(c.now * 30) : 1, i, a;
    oval(g, p.x, p.y, BOMB_SPOT * p.k, BOMB_SPOT * p.k * f);
    g.fillStyle = alpha(255, 50, 40, (0.18 + 0.4 * u) * beat);
    g.fill();
    g.strokeStyle = alpha(255, 240, 200, beat);
    g.lineWidth = 4;
    g.stroke();
    oval(g, p.x, p.y, r, r * f);
    g.strokeStyle = STOP_RED;
    g.lineWidth = 7;
    g.stroke();
    g.fillStyle = STOP_RED;                              // four ticks that turn as it closes
    for (i = 0; i < 4; i++) {
      a = i * PI / 2 + u * 3;
      poly(g, [p.x + Math.cos(a) * r * 1.16, p.y + Math.sin(a) * r * 1.16 * f, p.x + Math.cos(a + 0.12) * r * 1.42, p.y + Math.sin(a + 0.12) * r * 1.42 * f,
        p.x + Math.cos(a - 0.12) * r * 1.42, p.y + Math.sin(a - 0.12) * r * 1.42 * f]);
      g.fill();
    }
  }

  // The fireball itself: a little face of flame with a tail behind it.
  function bombItem(g, c, z, o) {
    var p = project(o.x, o.y, z), k = p.k, u = o.u, t = c.now, down = u > 0.45, ground = project(o.x, 0, z), ol = weight(k) / k;
    oval(g, ground.x, ground.y, k * 0.4, k * 0.4 * flat(z));
    g.fillStyle = alpha(30, 8, 30, 0.3);
    g.fill();
    g.save();
    g.translate(p.x, p.y);
    g.scale(k, k);
    g.rotate((down ? 0 : PI) + 0.2 * Math.sin(t * 9 + z));
    g.lineJoin = 'round';
    flame(g, 0, 0, 1.0, 1.9 + 0.3 * Math.sin(t * 17 + z), 0.3 * Math.sin(t * 11 + z), true);
    inked(g, '#ff4a1a', ol * 2);
    g.fill();
    flame(g, 0, 0.04, 0.72, 1.2 + 0.2 * Math.sin(t * 19 + z), 0.25 * Math.sin(t * 13 + z), true);
    g.fillStyle = '#ffa21f';
    g.fill();
    flame(g, 0, 0.08, 0.44, 0.6, 0.2 * Math.sin(t * 15 + z), true);
    g.fillStyle = '#fff0a0';
    g.fill();
    g.rotate(down ? 0 : PI);                             // its scowl stays the right way up
    g.fillStyle = INK;
    poly(g, [-0.3, down ? 0.0 : -0.2, -0.06, down ? 0.14 : -0.06, -0.1, down ? 0.24 : 0.04, -0.28, down ? 0.16 : -0.04]);
    g.fill();
    poly(g, [0.3, down ? 0.0 : -0.2, 0.06, down ? 0.14 : -0.06, 0.1, down ? 0.24 : 0.04, 0.28, down ? 0.16 : -0.04]);
    g.fill();
    g.restore();
  }

  // A strip of the floor that is about to burn, or burns.
  function zoneGround(g, c, o) {
    var x0 = o.x0, x1 = o.x1, u = o.u, t = c.now, beat = 0.6 + 0.4 * Math.sin(t * 16), fill, i, z, n;
    if (o.on) {
      g.fillStyle = alpha(255, 140, 40, 0.5 + 0.2 * Math.sin(t * 23));
      floor(g, x0, x1, NEAR, ZONE_FAR);
      g.fill();
      g.fillStyle = alpha(255, 240, 170, 0.55);
      floor(g, lerp(x0, x1, 0.2), lerp(x0, x1, 0.8), NEAR, ZONE_FAR);
      g.fill();
      return;
    }
    // The warning fills up from the far end towards her; when it reaches her, it burns.
    g.fillStyle = alpha(255, 60, 40, 0.16 + 0.1 * u);
    floor(g, x0, x1, NEAR, ZONE_FAR);
    g.fill();
    fill = lerp(ZONE_FAR, NEAR, u);
    g.fillStyle = alpha(255, 84, 30, 0.42 + 0.2 * u * beat);
    floor(g, x0, x1, fill, ZONE_FAR);
    g.fill();
    // Chevrons run down it, towards her.
    g.fillStyle = alpha(255, 226, 150, 0.75);
    n = (x1 - x0) / 2;
    for (i = 0; i < 6; i++) {
      z = ZONE_FAR - frac(t * 0.9 + i / 6) * (ZONE_FAR - NEAR - 1);
      if (z < fill || z < NEAR + 0.6) continue;
      g.beginPath();
      g.moveTo(W / 2 + x0 * scaleAt(z), groundY(scaleAt(z)));
      g.lineTo(W / 2 + (x0 + n) * scaleAt(z - 0.6), groundY(scaleAt(z - 0.6)));
      g.lineTo(W / 2 + x1 * scaleAt(z), groundY(scaleAt(z)));
      g.lineTo(W / 2 + x1 * scaleAt(z + 0.4), groundY(scaleAt(z + 0.4)));
      g.lineTo(W / 2 + (x0 + n) * scaleAt(z - 0.2), groundY(scaleAt(z - 0.2)));
      g.lineTo(W / 2 + x0 * scaleAt(z + 0.4), groundY(scaleAt(z + 0.4)));
      g.closePath();
      g.fill();
    }
    g.fillStyle = alpha(255, 40, 40, 0.6 + 0.4 * beat * u);
    floor(g, x0, x0 + 0.14, NEAR, ZONE_FAR);
    g.fill();
    floor(g, x1 - 0.14, x1, NEAR, ZONE_FAR);
    g.fill();
  }

  // One pillar of the flames that stand on a burning zone.
  function pillarItem(g, c, z, o) {
    var k = place(g, 0, 0, z), u = o.u, rise = Math.min(easeOut(u / 0.12), clamp((1 - u) / 0.18, 0, 1)), w = o.x1 - o.x0, n = Math.max(1, Math.round(w / 1.2)), t = c.now + z;
    // The row in front of her only licks at her shins: caught in a zone she must still be seen,
    // or the player cannot tell which way to lean out of it.
    if (z < 0) rise *= PILLAR_LOW;
    if (rise > 0.01) {
      flameRow(g, o.x0, o.x1, n, w / n * 1.25, 4.2 * rise, t, z, '#ff4a1a');
      flameRow(g, lerp(o.x0, o.x1, 0.06), lerp(o.x1, o.x0, 0.06), n, w / n * 0.95, 3.2 * rise, t, z + 1, '#ff9a1f');
      flameRow(g, lerp(o.x0, o.x1, 0.14), lerp(o.x1, o.x0, 0.14), n, w / n * 0.6, 2.0 * rise, t, z + 3, '#ffe45c');
    }
    g.restore();
    return k;
  }

  // Her water, on its way to the boss: a bright bolt with drops behind it.
  function shotItem(g, c, z, o) {
    var p = project(o.x, o.y, z), q = project(o.x, o.y - 0.1, z - 1.5), k = p.k, i, s;
    g.lineJoin = 'round';
    capsule(g, q.x, q.y, p.x, p.y, k * 0.05, k * 0.3);
    g.fillStyle = '#35c8ff';
    g.fill();
    g.lineWidth = weight(k);
    g.strokeStyle = '#123f96';
    g.stroke();
    capsule(g, lerp(q.x, p.x, 0.35), lerp(q.y, p.y, 0.35), p.x, p.y, k * 0.03, k * 0.17);
    g.fillStyle = '#ffffff';
    g.fill();
    for (i = 0; i < 3; i++) {
      s = frac(c.now * 3 + i / 3);
      disc(g, lerp(p.x, q.x, 0.6 + s * 0.8) + (i - 1) * k * 0.14, lerp(p.y, q.y, 0.6 + s * 0.8), k * 0.05 * (1 - s) + 1, '#9be9ff');
    }
    glint(g, p.x, p.y, k * 0.34, c.now * 2);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fill();
  }

  // ---- the staging: what lies over the world ------------------------------------------------------

  // The height of the wall of fire's flames in the middle of the screen, as a share of what they
  // are at its sides, and the field units from the middle over which they rise to it: at half
  // way the flames then reach her ankles, not her waist.
  var BLAZE_DIP = 0.4, BLAZE_DIP_WIDE = 520;

  // The wall of fire behind her, as much of it as has come up: flames along the foot of the
  // screen and in from its sides, a red heat over everything, embers flying on ahead of it.
  function blaze(g, c, b) {
    var t = c.now, i, s, glow, at, x, y, len, n;
    // The flames stand lower in the middle of the screen, where she is, until the wall has all
    // but caught her: she and the road just ahead are what the player must go on seeing.
    function dip(x) { return lerp(BLAZE_DIP + (1 - BLAZE_DIP) * clamp(Math.abs(x - W / 2) / BLAZE_DIP_WIDE, 0, 1), 1, clamp((b - 0.8) / 0.2, 0, 1)); }
    if (b <= 0.005) return;
    g.fillStyle = alpha(255, 64, 20, 0.2 * b * b);
    g.fillRect(0, 0, W, H);
    // The glow over it: thicker towards the foot of the screen, in a dozen bands.
    glow = (560 * b + 80) / 12;
    for (i = 0; i < 12; i++) {
      g.fillStyle = alpha(255, 120, 30, (0.35 + 0.5 * b) * (i + 1) / 12 * 0.3);
      g.fillRect(0, H - glow * (12 - i), W, glow * (12 - i));
    }
    for (s = -1; s <= 1; s += 2) {                       // in from the sides, low down
      g.save();
      g.translate(s < 0 ? -14 : W + 14, H);
      g.rotate(s * PI / 2);
      g.scale(s, 1);
      flameRow(g, 0, 240 + 520 * b, 5, 190, (70 + 330 * b * b) * 1.0, t, 11 + s, '#ff4a1a');
      flameRow(g, 0, 200 + 460 * b, 4, 150, (50 + 230 * b * b) * 1.0, t, 13 + s, '#ff9a1f');
      g.restore();
    }
    g.save();
    g.translate(0, H + 14);
    flameRow(g, -60, W + 60, 13, 230, 110 + 520 * b, t, 1, '#e8321a', dip);
    flameRow(g, -40, W + 40, 12, 200, 80 + 400 * b, t, 2, '#ff6a1c', dip);
    flameRow(g, -20, W + 20, 11, 170, 50 + 280 * b, t, 3, '#ffa41f', dip);
    flameRow(g, 0, W, 10, 130, 24 + 170 * b, t, 4, '#ffe45c', dip);
    if (b > 0.55) flameRow(g, 40, W - 40, 8, 90, 110 * b, t, 5, '#fffbe0', dip);
    g.restore();
    // Embers: thrown forward past her, towards where the road goes.
    n = Math.round(8 + 34 * b);
    g.lineCap = 'round';
    for (i = 0; i < n; i++) {
      at = frac(t * (0.35 + 0.5 * hash(i + 40)) + hash(i + 50));
      x = lerp(hash(i + 60) * W, W / 2, at * 0.7);
      y = lerp(H + 20, HORIZON + 80, at * (0.5 + 0.4 * b));
      len = (1 - at) * (16 + 30 * b);
      g.strokeStyle = i % 3 ? alpha(255, 190, 60, 1 - at) : alpha(255, 244, 190, 1 - at);
      g.lineWidth = 2 + 5 * (1 - at) * b;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (W / 2 - x) / 900 * len, y - len);
      g.stroke();
    }
    g.lineCap = 'butt';
  }

  // Speed lines: thin wedges in from the edges, towards the vanishing point, redrawn a dozen
  // times a second as an animator would.
  function speedLines(g, c, much) {
    var i, a, r0, w, frame = Math.floor(c.now * 12), cx = W / 2, cy = HORIZON + 50;
    if (much <= 0.01) return;
    g.fillStyle = alpha(255, 255, 255, 0.4 * much);
    g.beginPath();
    for (i = 0; i < 30; i++) {
      a = hash(i * 7 + frame * 13) * TAU;
      r0 = 430 + 300 * hash(i + frame) - 120 * much;
      w = 0.004 + 0.012 * hash(i * 3 + frame);
      g.moveTo(cx + Math.cos(a) * r0 * 1.25, cy + Math.sin(a) * r0 * 0.8);
      g.lineTo(cx + Math.cos(a - w) * 1500, cy + Math.sin(a - w) * 1100);
      g.lineTo(cx + Math.cos(a + w) * 1500, cy + Math.sin(a + w) * 1100);
      g.closePath();
    }
    g.fill();
  }

  // An impact frame: she has been hit. White for a blink, lines bursting from her, then red at the edges.
  function impact(g, c, f, x, y) {
    var i, a, w, hard = clamp((f - 0.6) / 0.4, 0, 1);
    if (f <= 0.02) return;
    g.fillStyle = alpha(255, 36, 48, 0.2 * f);
    g.fillRect(0, 0, W, H);
    g.fillStyle = alpha(255, 30, 50, 0.55 * f);
    g.fillRect(0, 0, W, 26 * f);
    g.fillRect(0, H - 26 * f, W, 26 * f);
    g.fillRect(0, 0, 26 * f, H);
    g.fillRect(W - 26 * f, 0, 26 * f, H);
    if (hard <= 0) return;
    g.fillStyle = alpha(255, 244, 240, 0.34 * hard);
    g.fillRect(0, 0, W, H);
    g.fillStyle = alpha(43, 21, 51, 0.85 * hard);
    g.beginPath();
    for (i = 0; i < 18; i++) {
      a = i / 18 * TAU + hash(i + 3) * 0.3;
      w = 0.012 + 0.03 * hash(i + 9);
      g.moveTo(x + Math.cos(a) * (150 + 90 * hash(i)), y + Math.sin(a) * (150 + 90 * hash(i)));
      g.lineTo(x + Math.cos(a - w) * 1900, y + Math.sin(a - w) * 1900);
      g.lineTo(x + Math.cos(a + w) * 1900, y + Math.sin(a + w) * 1900);
      g.closePath();
    }
    g.fill();
  }

  // -- the short effects, each through its life u

  function effect(g, e) {
    if (!e || typeof e !== 'object') return;
    var x = num(e.x, -999), y = num(e.y, -999), size = clamp(num(e.size, 60), 0, 600), u = unit(e.u), seed = unit(e.seed), i, a, d, r, fade2 = clamp((1 - u) / 0.3, 0, 1);
    if (size <= 0 || x < -400 || x > W + 400 || y < -400 || y > H + 400) return;
    g.lineJoin = 'round';
    if (e.kind === 'splash') {
      // Water: a white burst, a ring going out, and drops that fly up and fall.
      if (u < 0.25) {
        star(g, x, y, size * (0.35 + u * 1.6), 0.5, 7, seed * 6, seed * 9);
        g.fillStyle = alpha(255, 255, 255, 1 - u * 3);
        g.fill();
      }
      oval(g, x, y, size * (0.25 + 0.9 * easeOut(u)), size * (0.25 + 0.9 * easeOut(u)) * 0.55);
      g.strokeStyle = alpha(140, 232, 255, fade2);
      g.lineWidth = Math.max(1, size * 0.09 * (1 - u));
      g.stroke();
      for (i = 0; i < 8; i++) {
        a = (i / 8 + seed) * TAU;
        d = size * (0.25 + (0.6 + 0.5 * hash(i + seed * 20)) * easeOut(u));
        r = size * (0.11 - 0.05 * u) * (0.6 + 0.6 * hash(i * 3 + seed * 7));
        g.beginPath();
        g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8 - size * 0.35 * Math.sin(u * PI) + size * 0.5 * u * u, r, 0, TAU);
        g.fillStyle = alpha(98, 221, 255, fade2);
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = alpha(18, 63, 150, fade2);
        g.stroke();
        disc(g, x + Math.cos(a) * d - r * 0.3, y + Math.sin(a) * d * 0.8 - size * 0.35 * Math.sin(u * PI) + size * 0.5 * u * u - r * 0.3, r * 0.3, alpha(255, 255, 255, fade2));
      }
    } else if (e.kind === 'burst') {
      // Fire: a ball that swells, then pops into smoke.
      if (u < 0.45) {
        r = size * (0.3 + 1.5 * easeOut(u / 0.45));
        star(g, x, y, r * 0.78, 0.62, 9, seed * 6, seed * 9);
        g.fillStyle = '#ff4a1a';
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = INK;
        g.stroke();
        disc(g, x, y, r * 0.5, '#ffa41f');
        disc(g, x, y, r * 0.34, '#ffe45c');
        disc(g, x, y, r * 0.18 * (1 - u), '#ffffff');
      }
      if (u > 0.3) {
        d = (u - 0.3) / 0.7;
        for (i = 0; i < 6; i++) {
          a = (i / 6 + seed) * TAU;
          disc(g, x + Math.cos(a) * size * (0.4 + 0.5 * d), y + Math.sin(a) * size * (0.3 + 0.4 * d) - size * 0.5 * d, size * (0.34 - 0.1 * d) * (0.7 + 0.5 * hash(i + seed * 9)),
            i % 2 ? alpha(92, 62, 84, 0.8 * (1 - d)) : alpha(140, 104, 118, 0.8 * (1 - d)));
        }
      }
    } else if (e.kind === 'spark') {
      // A coin taken: a glint with four points, and a few flecks.
      r = size * Math.sin(Math.min(1, u * 1.15) * PI);
      glint(g, x, y, r, seed * PI + u * 1.2);
      g.fillStyle = '#ffffff';
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = alpha(53, 200, 255, fade2);
      g.stroke();
      for (i = 0; i < 4; i++) {
        a = (i / 4 + seed) * TAU + 0.6;
        disc(g, x + Math.cos(a) * size * (0.4 + u * 0.9), y + Math.sin(a) * size * (0.4 + u * 0.9), size * 0.07 * (1 - u) + 0.5, alpha(160, 238, 255, fade2));
      }
    } else if (e.kind === 'dust') {
      for (i = 0; i < 5; i++) {
        a = (i - 2) / 2;
        disc(g, x + a * size * (0.3 + 0.9 * easeOut(u)), y - size * (0.1 + 0.3 * u) * (1 - Math.abs(a) * 0.5) - size * 0.1 * hash(i + seed * 5),
          size * (0.2 + 0.2 * u) * (0.7 + 0.5 * hash(i + seed * 3)), alpha(232, 214, 200, 0.7 * (1 - u)));
      }
    } else if (e.kind === 'ring') {
      // A shock wave along the floor: two rings, one after the other.
      for (i = 0; i < 2; i++) {
        d = clamp(u * 1.3 - i * 0.3, 0, 1);
        if (d <= 0 || d >= 1) continue;
        oval(g, x, y, size * (0.2 + 1.3 * easeOut(d)), size * (0.2 + 1.3 * easeOut(d)) * 0.42);
        g.strokeStyle = i ? alpha(255, 200, 90, 1 - d) : alpha(255, 255, 255, 1 - d);
        g.lineWidth = Math.max(1, size * 0.2 * (1 - d));
        g.stroke();
      }
    } else if (e.kind === 'star') {
      // A big hit: a jagged star that punches out and shrinks, with lines flying off it.
      r = size * (u < 0.2 ? overshoot(u / 0.2) : 1 - 0.5 * (u - 0.2) / 0.8);
      star(g, x, y, r, 0.48, 9, seed * 6 + u, seed * 9);
      g.fillStyle = alpha(255, 228, 92, fade2);
      g.fill();
      g.lineWidth = Math.max(2, size * 0.05);
      g.strokeStyle = alpha(43, 21, 51, fade2);
      g.stroke();
      star(g, x, y, r * 0.56, 0.5, 9, seed * 6 + u + 0.3, seed * 5);
      g.fillStyle = alpha(255, 255, 255, fade2);
      g.fill();
      g.strokeStyle = alpha(255, 255, 255, fade2);
      g.lineWidth = Math.max(2, size * 0.045);
      g.lineCap = 'round';
      g.beginPath();
      for (i = 0; i < 8; i++) {
        a = (i / 8 + seed) * TAU;
        g.moveTo(x + Math.cos(a) * size * (1.1 + u), y + Math.sin(a) * size * (1.1 + u));
        g.lineTo(x + Math.cos(a) * size * (1.4 + u * 1.6), y + Math.sin(a) * size * (1.4 + u * 1.6));
      }
      g.stroke();
      g.lineCap = 'butt';
    }
  }

  // How far type leans, as a share of its height: every word on the screen is slanted like this.
  var SLANT = -0.2;

  // A pop-up: it punches in, drifts up and fades.
  function word(g, o) {
    if (!o || typeof o !== 'object' || !o.text) return;
    var u = unit(o.u), size = clamp(num(o.size, 40), 6, 200), a = clamp((1 - u) / 0.3, 0, 1), pop = u < 0.15 ? overshoot(u / 0.15) : 1;
    if (a <= 0) return;
    g.save();
    g.globalAlpha *= a;
    g.translate(clamp(num(o.x, 0), -200, W + 200), clamp(num(o.y, 0), -200, H + 200) - size * 1.1 * u);
    g.transform(1, 0, SLANT, 1, 0, 0);
    g.scale(pop, pop);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    type(g, String(o.text), 0, 0, size, typeof o.colour === 'string' ? o.colour : '#ffffff', 900, '#ffffff');
    g.restore();
  }

  var TONES = { stop: STOP_RED, wait: WARN_AMBER, go: GO_GREEN, run: GO_GREEN, jump: JUMP_CYAN, info: '#ffffff' };

  // The big call: heavy slanted type on a dark slanted plate, in the colour of its tone. It
  // stands where it hides nothing: over the far end of the road, between her and a boss, or
  // under the band of a cut-in. Where it is, and how big its type is at its calmest.
  var CALL = { run: [214, 108], boss: [474, 76], intro: [788, 50] };
  // The widest a call may be: longer words are set smaller.
  var CALL_WIDE = 1240;

  function prompt(g, c, p) {
    if (!p || typeof p !== 'object' || !p.text) return;
    var u = unit(p.u), tone = TONES[p.tone] || TONES.info, text = String(p.text), at = CALL[c.phase === 'intro' ? 'intro' : (c.fight ? 'boss' : 'run')], px = at[1] * (0.86 + 0.26 * u), w, y = at[0];
    var urgent = u > 0.66 && Math.sin(c.now * 22) > 0, shake = u > 0.5 ? Math.sin(c.now * 41) * 5 * u : 0;
    g.save();
    g.translate(W / 2 + shake, y);
    g.rotate(-0.035);
    g.font = font(px, 900);
    w = g.measureText(text).width;
    if (w > CALL_WIDE - px * 1.5) px = Math.max(18, px * (CALL_WIDE - px * 1.5) / w);
    g.font = font(px, 900);
    w = Math.min(CALL_WIDE, g.measureText(text).width + px * 1.5);
    slab(g, 0, 0, w + 20, px * 1.36);
    g.fillStyle = INK;
    g.fill();
    slab(g, 0, 0, w, px * 1.2);
    g.fillStyle = tone;
    g.fill();
    slab(g, 0, 0, w - 16, px * 1.2 - 16);
    g.fillStyle = 'rgba(30,14,44,0.94)';
    g.fill();
    g.transform(1, 0, SLANT, 1, 0, 0);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    type(g, text, 0, px * 0.04, px, urgent ? '#ffffff' : tone, 900, urgent ? tone : '#ffffff');
    g.restore();
  }

  function box(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y);
    g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r);
    g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r);
    g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
  }

  // Little pictures of what to do, r big about (x, y): one for each tone of a hint.
  function pictogram(g, tone, x, y, r) {
    g.save();
    g.translate(x, y);
    g.scale(r, r);
    g.beginPath();
    g.arc(0, 0, 1, 0, TAU);
    inked(g, TONES[tone] || '#ffffff', 0.16);
    g.strokeStyle = INK;
    g.fillStyle = INK;
    g.lineWidth = 0.17;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    if (tone === 'run') {                                // a runner in mid-stride
      g.moveTo(0.1, -0.28); g.lineTo(-0.08, 0.14); g.lineTo(0.3, 0.32); g.lineTo(0.22, 0.66);
      g.moveTo(-0.08, 0.14); g.lineTo(-0.4, 0.34); g.lineTo(-0.62, 0.2);
      g.moveTo(0.06, -0.2); g.lineTo(0.44, -0.08); g.moveTo(0.06, -0.2); g.lineTo(-0.36, -0.2);
      g.stroke();
      disc(g, 0.22, -0.52, 0.17, INK);
    } else if (tone === 'stop') {                        // standing still, a hand held up
      g.moveTo(0, -0.26); g.lineTo(0, 0.2); g.lineTo(-0.16, 0.66); g.moveTo(0, 0.2); g.lineTo(0.16, 0.66);
      g.moveTo(0, -0.16); g.lineTo(-0.32, 0.12); g.moveTo(0, -0.16); g.lineTo(0.36, -0.3); g.lineTo(0.42, -0.62);
      g.stroke();
      disc(g, 0, -0.5, 0.17, INK);
    } else if (tone === 'jump') {                        // knees up, off the ground
      g.moveTo(0, -0.34); g.lineTo(0, 0.04); g.lineTo(-0.3, 0.16); g.lineTo(-0.2, 0.42);
      g.moveTo(0, 0.04); g.lineTo(0.3, 0.16); g.lineTo(0.2, 0.42);
      g.moveTo(0, -0.26); g.lineTo(-0.4, -0.5); g.moveTo(0, -0.26); g.lineTo(0.4, -0.5);
      g.moveTo(-0.3, 0.72); g.lineTo(0.3, 0.72);
      g.stroke();
      disc(g, 0, -0.58, 0.17, INK);
    } else if (tone === 'go') {                          // the phone, shaken
      g.rect(-0.2, -0.4, 0.4, 0.8);
      g.moveTo(-0.46, -0.22); g.lineTo(-0.58, 0); g.lineTo(-0.46, 0.22);
      g.moveTo(0.46, -0.22); g.lineTo(0.58, 0); g.lineTo(0.46, 0.22);
      g.stroke();
    } else if (tone === 'wait') {                        // leaning to a side
      g.moveTo(0.24, -0.2); g.lineTo(0, 0.24); g.lineTo(-0.14, 0.66); g.moveTo(0, 0.24); g.lineTo(0.2, 0.66);
      g.moveTo(-0.6, -0.1); g.lineTo(-0.3, -0.1); g.moveTo(-0.44, -0.26); g.lineTo(-0.62, -0.1); g.lineTo(-0.44, 0.06);
      g.stroke();
      disc(g, 0.36, -0.44, 0.17, INK);
    } else {                                             // the phone, held up
      g.rect(-0.22, -0.46, 0.44, 0.92);
      g.stroke();
      disc(g, 0, 0.3, 0.07, INK);
    }
    g.restore();
  }

  // What the game makes of the player's moves: top left, under the HUD.
  var PANEL = { X: 22, Y: 112, W: 430, H: 104 };
  // The pace the bar is full at (1 is the line she runs above), and seconds a lamp stays lit.
  var PACE_FULL = 3, LAMP = 0.45;

  function lamp(g, x, y, since, label, count, glyph) {
    var lit = clamp(1 - Math.max(0, since) / LAMP, 0, 1);
    g.beginPath();
    g.arc(x, y - 6, 25 + 3 * lit, 0, TAU);
    inked(g, lit > 0 ? JUMP_CYAN : '#3a2c58', 4);
    if (lit > 0) disc(g, x, y - 6, 17, alpha(255, 255, 255, lit));
    g.strokeStyle = lit > 0 ? '#123f96' : '#8d86b4';
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    if (glyph === 'jump') {
      g.moveTo(x - 10, y - 4); g.lineTo(x, y - 16); g.lineTo(x + 10, y - 4); g.moveTo(x, y - 14); g.lineTo(x, y + 6);
    } else {
      g.moveTo(x - 7, y - 15); g.lineTo(x - 15, y - 6); g.lineTo(x - 7, y + 3); g.moveTo(x + 7, y - 15); g.lineTo(x + 15, y - 6); g.lineTo(x + 7, y + 3); g.moveTo(x, y - 13); g.lineTo(x, y + 1);
    }
    g.stroke();
    g.lineCap = 'butt';
    g.font = font(17, 800);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillStyle = lit > 0 ? '#ffffff' : '#b9b3d8';
    g.fillText(label + (count > 0 ? ' ' + count : ''), x, y + 42);
  }

  function panel(g, c, p) {
    if (!p || typeof p !== 'object' || (p.mode !== 'run' && p.mode !== 'boss')) return;
    var x = PANEL.X, y = PANEL.Y, bx = x + 22, by = y + 52, bw = 270, bh = 30, at, pace, lean;
    g.save();
    g.lineJoin = 'round';
    box(g, x, y, PANEL.W, PANEL.H, 16);
    g.fillStyle = 'rgba(28,14,46,0.84)';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = INK;
    g.stroke();
    g.font = font(22, 800);
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    box(g, bx, by, bw, bh, 8);
    g.fillStyle = '#17102a';
    g.fill();
    if (p.mode === 'run') {
      pace = clamp(num(p.pace, 0), 0, PACE_FULL);
      g.fillStyle = p.running ? '#ffffff' : '#b9b3d8';
      g.fillText(p.running ? 'PACE  \u00b7  RUNNING' : 'PACE  \u00b7  jog to run', bx, y + 38);
      if (pace > 0.02) {
        box(g, bx + 3, by + 3, Math.max(8, (bw - 6) * pace / PACE_FULL), bh - 6, 5);
        g.fillStyle = p.running ? GO_GREEN : '#8d86b4';
        g.fill();
      }
      at = bx + 3 + (bw - 6) / PACE_FULL;                // the line above which she runs
      g.fillStyle = '#ffffff';
      g.fillRect(at - 2, by - 5, 4, bh + 10);
      lamp(g, x + PANEL.W - 66, y + 50, num(p.jump, 99), 'JUMP', Math.round(num(p.jumps, 0)), 'jump');
    } else {
      lean = clamp(num(p.lean, 0), -1, 1);
      g.fillStyle = '#ffffff';
      g.fillText(lean < -0.15 ? '\u25c0 LEAN' : (lean > 0.15 ? 'LEAN \u25b6' : 'LEAN to dodge'), bx, y + 38);
      at = bx + bw / 2;
      g.fillStyle = JUMP_CYAN;
      g.fillRect(Math.min(at, at + lean * (bw / 2 - 6)), by + 4, Math.abs(lean) * (bw / 2 - 6), bh - 8);
      g.fillStyle = '#8d86b4';
      g.fillRect(at - 1.5, by - 4, 3, bh + 8);
      g.beginPath();
      g.arc(at + lean * (bw / 2 - 12), by + bh / 2, 12, 0, TAU);
      inked(g, '#ffffff', 4);
      lamp(g, x + PANEL.W - 66, y + 50, num(p.shot, 99), 'SHAKE', Math.round(num(p.shots, 0)), 'shake');
    }
    g.restore();
  }

  // How to play, while the round counts in: up to three lines, each with its little picture.
  function hints(g, c, all) {
    var i, n = Math.min(3, all.length), y, h, tone, w = 860;
    for (i = 0; i < n; i++) {
      h = all[i];
      if (!h || !h.text) continue;
      tone = TONES[h.tone] ? h.tone : 'info';
      y = 318 + i * 104;
      g.save();
      g.translate(W / 2 + (i - 1) * -22, y);
      slab(g, 0, 0, w + 14, 92);
      g.fillStyle = INK;
      g.fill();
      slab(g, 0, 0, w, 78);
      g.fillStyle = 'rgba(30,14,44,0.92)';
      g.fill();
      slab(g, -w / 2 + 16, 0, 22, 78);
      g.fillStyle = TONES[tone];
      g.fill();
      pictogram(g, tone, -w / 2 + 84, 0, 34);
      g.transform(1, 0, SLANT, 1, 0, 0);
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      type(g, String(h.text), -w / 2 + 140, 2, 42, '#ffffff', 800);
      g.restore();
    }
  }

  // A boss's name and how much is left of it: top right, under the HUD.
  function lifeBar(g, c, b, show) {
    var x1 = W - 26, y = 150, w = 520, h = 26, i, name = BOSS_NAMES[b.kind], P = BOSS_LOOKS[b.kind].ranks[Math.min(3, b.rank) - 1], jolt = b.hurt > 0 ? Math.sin(b.hurt * 40) * 6 * b.hurt : 0;
    if (show <= 0) return;
    g.save();
    g.globalAlpha *= show;
    g.translate(jolt, 0);
    g.textAlign = 'right';
    g.textBaseline = 'alphabetic';
    g.save();
    g.translate(x1, y - 8);
    g.transform(1, 0, SLANT, 1, 0, 0);
    type(g, name, 0, 0, 34, '#ffffff', 900);
    g.restore();
    g.font = font(34, 900);
    for (i = 0; i < Math.min(5, b.rank); i++) {          // a star for each time it has come back
      star(g, x1 - g.measureText(name).width - 34 - i * 30, y - 20, 14, 0.45, 5, -PI / 2, 1);
      g.fillStyle = '#ffd23f';
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = INK;
      g.stroke();
    }
    slab(g, x1 - w / 2, y + h / 2, w + 10, h + 10);
    g.fillStyle = INK;
    g.fill();
    slab(g, x1 - w / 2, y + h / 2, w, h);
    g.fillStyle = '#3a2c58';
    g.fill();
    if (b.hp > 0) {
      g.save();
      g.clip();
      g.fillStyle = b.hurt > 0.5 ? '#ffffff' : (b.hp < 0.3 ? STOP_RED : P.flame);
      g.fillRect(x1 - w - 10, y, (w + 20) * b.hp, h);
      g.fillStyle = b.hurt > 0.5 ? '#ffffff' : (b.hp < 0.3 ? '#ff9a8a' : P.flameMid);
      g.fillRect(x1 - w - 10, y, (w + 20) * b.hp, h * 0.42);
      g.fillStyle = INK;
      for (i = 1; i < 10; i++) g.fillRect(x1 - w + w * i / 10 - 1.5, y, 3, h);
      g.restore();
    }
    g.restore();
  }

  // -- the cut-ins

  // Seconds a cut-in runs for when the view does not say.
  var INTRO = 2.6, CLEAR = 2.4, DOWN = 2.5;

  // A slanted band across the screen, and what goes on in it: the pen is left at its middle,
  // turned with it, and clipped to it. `slide` -1..1: how far it is off to a side.
  function bandBegin(g, y, h, turn, slide, colour, edge, t) {
    var i, x;
    g.save();
    g.translate(W / 2 + slide * (W + 300), y);
    g.rotate(turn);
    g.fillStyle = INK;
    g.fillRect(-1100, -h / 2 - 16, 2200, h + 32);
    g.fillStyle = edge;
    g.fillRect(-1100, -h / 2 - 8, 2200, h + 16);
    g.beginPath();
    g.rect(-1100, -h / 2, 2200, h);
    g.fillStyle = colour;
    g.fill();
    g.clip();
    // Streaks rush across it.
    g.fillStyle = 'rgba(255,255,255,0.14)';
    for (i = 0; i < 16; i++) {
      x = frac(hash(i + 70) + t * (0.5 + 0.8 * hash(i + 80))) * 2600 - 1300;
      g.fillRect(x, -h / 2 + hash(i + 90) * h, 240 + 420 * hash(i + 3), 3 + 7 * hash(i + 5));
    }
  }

  // A tape of yellow and black with WARNING along it.
  function tape(g, y, turn, t, show) {
    var i, x, off = frac(t * 0.35) * 360;
    if (show <= 0) return;
    g.save();
    g.translate(W / 2, y);
    g.rotate(turn);
    g.globalAlpha *= show;
    g.fillStyle = INK;
    g.fillRect(-1100, -30, 2200, 60);
    g.fillStyle = '#ffd23f';
    g.fillRect(-1100, -24, 2200, 48);
    g.font = font(30, 900);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (i = -4; i < 5; i++) {
      x = i * 360 + off;
      g.fillStyle = INK;
      poly(g, [x - 150, -24, x - 118, -24, x - 142, 24, x - 174, 24]);
      g.fill();
      poly(g, [x + 142, -24, x + 174, -24, x + 150, 24, x + 118, 24]);
      g.fill();
      g.fillText('WARNING', x, 2);
    }
    g.restore();
  }

  // A boss arrives: the screen is letterboxed, a band slides in with its face and its name.
  function introCut(g, c, b) {
    var T = clamp(c.len > 0 ? c.age / c.len : c.age / INTRO, 0, 1), on = Math.min(easeOut(T / 0.14), clamp((1 - T) / 0.1, 0, 1));
    var slide = (1 - easeOut((T - 0.05) / 0.16)) - (T > 0.88 ? smooth((T - 0.88) / 0.12) : 0), punch = clamp((T - 0.2) / 0.1, 0, 1);
    var kind = b ? b.kind : (c.stage - 1) % 3, rank = b ? b.rank : 1, P = BOSS_LOOKS[kind].ranks[Math.min(3, rank) - 1], s = 290 / BOSS_FACE[kind] * 1.5, m, i, px;
    if (on <= 0) return;
    g.fillStyle = alpha(14, 6, 24, 0.55 * on);
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#0d0714';
    g.fillRect(0, 0, W, 78 * on);
    g.fillRect(0, H - 78 * on, W, 78 * on);
    tape(g, 228, 0.05, c.now, on);
    tape(g, 690, -0.03, -c.now, on);
    bandBegin(g, 460, 290, -0.07, slide, blend(P.flame, '#200818', 0.72), P.flameMid, c.now);
    // Its face fills the band: the eyes, mostly.
    g.save();
    g.translate(400 - 60 * T, BOSS_EYES[kind] * s - 6);
    g.scale(s, s);
    m = { t: c.now, ol: 3.4 / s, rim: c.pal.rim, rank: rank, pain: 0, wind: 0, out: 0 };
    aura(g, m, P, 0, -2, 1.9);
    BOSS_DRAW[kind](g, m, P);
    g.restore();
    if (T > 0.3 && T < 0.5) {                            // a glint in its eye
      glint(g, 400 - 60 * T + 0.66 * s, -30, 130 * Math.sin((T - 0.3) / 0.2 * PI), T * 6);
      g.fillStyle = '#ffffff';
      g.fill();
    }
    if (punch > 0) {
      g.transform(1, 0, SLANT, 1, 0, 0);
      g.translate(-700, 30);
      g.scale(1 + 1.4 * (1 - easeOut(punch)), 1 + 1.4 * (1 - easeOut(punch)));
      g.textAlign = 'left';
      g.textBaseline = 'alphabetic';
      px = 132;
      g.font = font(px, 900);
      px = Math.min(px, px * 760 / Math.max(1, g.measureText(BOSS_NAMES[kind]).width));
      type(g, BOSS_NAMES[kind], 0, 52, px, '#ffffff', 900, P.flameMid);
      type(g, BOSS_TITLES[kind].toUpperCase() + (rank > 1 ? '  \u00b7  RANK ' + Math.min(rank, 99) : ''), 6, -64, 34, P.flameCore, 800);
      for (i = 0; i < Math.min(5, rank); i++) {
        star(g, 24 + i * 44, 104, 19, 0.45, 5, -PI / 2, 1);
        g.fillStyle = '#ffd23f';
        g.fill();
        g.lineWidth = 4;
        g.strokeStyle = INK;
        g.stroke();
      }
    }
    g.restore();
  }

  // The boss is beaten: a band with her face, close, and STAGE CLEAR!
  function clearCut(g, c) {
    var T = clamp(c.len > 0 ? c.age / c.len : c.age / CLEAR, 0, 1), on = Math.min(easeOut(T / 0.12), clamp((1 - T) / 0.1, 0, 1));
    var slide = -(1 - easeOut((T - 0.03) / 0.16)) + (T > 0.88 ? smooth((T - 0.88) / 0.12) : 0), punch = clamp((T - 0.18) / 0.1, 0, 1), i, a, r, px;
    if (on <= 0) return;
    g.fillStyle = alpha(255, 255, 255, 0.5 * clamp(1 - T / 0.12, 0, 1));
    g.fillRect(0, 0, W, H);
    bandBegin(g, 300, 300, 0.06, slide, '#1b63d6', '#ffffff', -c.now);
    // Rays behind her, turning slowly.
    g.fillStyle = 'rgba(120,226,255,0.3)';
    g.beginPath();
    for (i = 0; i < 12; i++) {
      a = i / 12 * TAU + c.now * 0.3;
      g.moveTo(-450, 20);
      g.lineTo(-450 + Math.cos(a) * 1900, 20 + Math.sin(a) * 1900);
      g.lineTo(-450 + Math.cos(a + 0.13) * 1900, 20 + Math.sin(a + 0.13) * 1900);
      g.closePath();
    }
    g.fill();
    g.save();
    g.translate(-450 + 30 * T, 6);
    g.rotate(-0.1);
    g.scale(128, 128);
    face(g, 'wink', 0.85, c.now, '#ffffff');
    g.restore();
    for (i = 0; i < 7; i++) {                            // drops of water glinting round her
      r = 14 + 26 * Math.abs(Math.sin(c.now * 3 + i * 1.9));
      glint(g, -700 + hash(i + 4) * 700, -120 + hash(i + 14) * 240, r, c.now + i);
      g.fillStyle = '#ffffff';
      g.fill();
    }
    if (punch > 0) {
      g.transform(1, 0, SLANT, 1, 0, 0);
      g.translate(330, 0);
      g.scale(1 + 1.4 * (1 - easeOut(punch)), 1 + 1.4 * (1 - easeOut(punch)));
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      px = 118;
      type(g, 'STAGE CLEAR!', 0, 24, px, '#fff27a', 900, '#ffffff');
      type(g, 'STAGE ' + Math.min(c.stage, 999) + '  \u00b7  ' + BOSS_NAMES[(c.stage - 1) % 3] + ' PUT OUT', 0, -66, 32, '#ffffff', 800);
    }
    g.restore();
  }

  // Out of hearts: the colour drains from the world, and a quiet band says how far she got.
  function downCut(g, c) {
    var T = clamp(c.len > 0 ? c.age / c.len : c.age / DOWN, 0, 1), grey = smooth(T / 0.5), show = smooth((T - 0.3) / 0.3);
    // A veil of grey takes most of the colour out, and a dark one over it gives the depth back.
    // (Blending by saturation would do it properly, and costs a canvas without a graphics chip
    // six milliseconds a frame.)
    g.fillStyle = alpha(124, 122, 140, 0.66 * grey);
    g.fillRect(0, 0, W, H);
    g.fillStyle = alpha(18, 12, 44, 0.4 * grey);
    g.fillRect(0, 0, W, H);
    if (show <= 0) return;
    g.save();
    g.globalAlpha *= show;
    g.fillStyle = 'rgba(12,8,26,0.84)';
    g.fillRect(0, 418, W, 136);
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(0, 418, W, 2);
    g.fillRect(0, 552, W, 2);
    g.beginPath();
    g.rect(0, 420, W, 132);
    g.clip();
    g.save();
    g.translate(520, 492);
    g.rotate(0.06);
    g.scale(54, 54);
    face(g, 'shut', 0, c.now * 0.3, '#cfd8ff');
    g.restore();
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#ffffff';
    g.font = font(50, 800);
    g.fillText(Math.max(0, Math.round(c.gone)) + ' m', 660, 506);
    g.fillStyle = '#b9c2ea';
    g.font = font(24, 700);
    g.fillText('STAGE ' + Math.min(c.stage, 999), 662, 538);
    g.fillText('SHE RAN', 662, 456);
    g.restore();
  }

  // ---- one view -----------------------------------------------------------------------------------

  var PHASES = { run: 1, intro: 1, boss: 1, clear: 1, down: 1 };
  // Seconds the road takes to open into a boss's floor, and to close again behind one.
  var OPENS = 0.8;

  // Where along a burning zone its pillars of flame stand: the nearest one before her feet.
  var PILLARS = [16.5, 13, 9.5, 6, 2.6, -0.5];
  // The height of the one before her feet, as a share of the others' (4.2 m): under her knees.
  var PILLAR_LOW = 0.2;

  function heroItem(g, c, z, r) { heroine(g, c, z, r); }

  function draw(g, view, now) {
    var v = view || {}, r = v.runner || {}, stage = Math.max(1, Math.round(num(v.stage, 1))), i, it, q, o, b;
    var phase = PHASES[v.phase] === 1 ? v.phase : 'run', age = Math.max(0, num(v.age, 0)), len = Math.max(0, num(v.len, 0));
    var c = {
      now: num(now, 0), phase: phase, age: age, len: len, stage: stage, scene: (stage - 1) % 3,
      gone: num(v.gone, 0), speed: Math.max(0, num(v.speed, 0)), top: Math.max(0.1, num(v.top, 1)),
      fight: phase === 'boss' || phase === 'intro', items: []
    };
    c.pal = SCENES[c.scene];
    // How far the road has opened into a boss's floor, 0..1.
    c.wide = phase === 'run' ? (stage > 1 ? 1 - smooth(age / OPENS) : 0)
      : (phase === 'intro' ? smooth(age / OPENS) : (phase === 'down' && !v.boss ? 0 : 1));
    c.hw = lerp(ROAD, ARENA, c.wide);

    g.save();
    g.lineJoin = 'round';
    g.lineCap = 'butt';
    g.globalAlpha = 1;
    q = unit(v.quake);
    if (q > 0) g.translate(Math.sin(c.now * 97) * q * 16, Math.cos(c.now * 83) * q * 11);
    backdrop(g, c);
    road(g, c);
    hazards(g, c, list(v.hazards));
    roadside(c);
    for (i = 0, it = list(v.coins); i < it.length; i++) {
      if (it[i] && num(it[i].z, 99) < FADE_FROM && num(it[i].z, 99) > BEHIND) {
        add(c, num(it[i].z, 0), dropItem, { x: clamp(num(it[i].x, 0), -20, 20), y: clamp(num(it[i].y, 0.9), -5, 20) });
      }
    }
    for (i = 0, it = list(v.zones); i < it.length; i++) {
      o = it[i];
      if (!o) continue;
      o = { x0: clamp(Math.min(num(o.x0, 0), num(o.x1, 0)), -ARENA, ARENA), x1: clamp(Math.max(num(o.x0, 0), num(o.x1, 0)), -ARENA, ARENA), u: unit(o.u), on: !!o.on };
      if (o.x1 - o.x0 < 0.05) continue;
      zoneGround(g, c, o);
      if (o.on) for (q = 0; q < PILLARS.length; q++) add(c, PILLARS[q], pillarItem, o);
    }
    b = bossOf(v.boss);
    if (b) {
      bossGround(g, c, b);
      add(c, b.z, bossItem, b);
    }
    for (i = 0, it = list(v.bombs); i < it.length; i++) {
      o = it[i];
      if (!o) continue;
      bombMark(g, c, o);
      add(c, clamp(num(o.z, 0), BEHIND, 40), bombItem, { x: clamp(num(o.x, 0), -12, 12), y: clamp(num(o.y, 0), -1, 14), u: unit(o.u) });
    }
    for (i = 0, it = list(v.shots); i < it.length; i++) {
      o = it[i];
      if (o) add(c, clamp(num(o.z, 0), BEHIND, 40), shotItem, { x: clamp(num(o.x, 0), -12, 12), y: clamp(num(o.y, 0), -1, 14) });
    }
    add(c, 0.001, heroItem, r);
    c.items.sort(function (a, b) { return b.z - a.z || a.n - b.n; });
    for (i = 0; i < c.items.length; i++) {
      it = c.items[i];
      it.f(g, c, it.z, it.a, it.b);
    }
    ambience(g, c);
    blaze(g, c, unit(v.blaze));
    if (phase === 'run' && r.moving) speedLines(g, c, clamp((c.speed / c.top - 0.7) / 0.3, 0, 1));
    for (i = 0, it = list(v.fx); i < it.length; i++) effect(g, it[i]);
    for (i = 0, it = list(v.words); i < it.length; i++) word(g, it[i]);
    g.restore();

    // Over the world, and not shaken with it: the flash of a hit, the panel, the cut-ins, the calls.
    o = project(clamp(num(r.x, 0), -9, 9), 0.9, 0);
    impact(g, c, unit(v.flash), o.x, o.y);
    g.save();
    g.lineJoin = 'round';
    g.lineCap = 'butt';
    panel(g, c, v.panel);
    if (b && (phase === 'boss' || phase === 'down')) lifeBar(g, c, b, b.mood === 'enter' ? smooth(b.age / ENTERS) : 1);
    if (phase === 'intro') introCut(g, c, b);
    else if (phase === 'clear') clearCut(g, c);
    else if (phase === 'down') downCut(g, c);
    prompt(g, c, v.prompt);
    hints(g, c, list(v.hints));
    g.restore();
  }

  // The picture on the game's card: she runs out of it to the left, Flickerfox looming behind
  // her, on the shrine road at sunset.
  function card(g, w, h, t) {
    w = Math.max(1, num(w, 340));
    h = Math.max(1, num(h, 180));
    t = num(t, 0);
    var pal = SCENES[0], i, s, x, P = BOSS_LOOKS[0].ranks[0], u, n = pal.skyBands.length - 20;
    g.save();
    g.lineJoin = 'round';
    for (i = 0; i < n; i++) {                            // the sunset, in the bands the game paints it in
      g.fillStyle = pal.skyBands[i + 20];
      g.fillRect(0, h * 0.86 * i / n, w, h * 0.86 / n + 1);
    }
    disc(g, w * 0.62, h * 0.56, h * 0.5, 'rgba(255,226,160,0.3)');
    disc(g, w * 0.62, h * 0.56, h * 0.4, '#fff1c2');
    // Hills, the road, and a gate for it to loom through.
    g.fillStyle = '#b95a86';
    g.beginPath();
    g.moveTo(0, h * 0.72);
    g.quadraticCurveTo(w * 0.2, h * 0.5, w * 0.42, h * 0.7);
    g.quadraticCurveTo(w * 0.7, h * 0.52, w, h * 0.68);
    g.lineTo(w, h);
    g.lineTo(0, h);
    g.closePath();
    g.fill();
    g.fillStyle = pal.slabA;
    g.fillRect(0, h * 0.84, w, h * 0.16);
    g.fillStyle = pal.kerb;
    g.fillRect(0, h * 0.82, w, h * 0.035);
    s = h / 6.2;
    g.save();
    g.translate(w * 0.7, h * 0.86);
    g.scale(s, s);
    g.fillStyle = '#ef4b2f';
    g.fillRect(-3.3, -5.2, 0.5, 5.2);
    g.fillRect(2.8, -5.2, 0.5, 5.2);
    g.fillRect(-3.9, -4.5, 7.8, 0.36);
    g.fillStyle = '#2f1c34';
    g.fillRect(-4.3, -5.5, 8.6, 0.42);
    g.fillStyle = '#a82a35';
    g.fillRect(-3.0, -5.1, 0.2, 5.1);
    g.fillRect(3.1, -5.1, 0.2, 5.1);
    // The fox, winding up.
    g.translate(0, -0.3 + 0.08 * Math.sin(t * 2));
    u = { t: t, ol: 2.2 / s, rim: pal.rim, rank: 1, pain: 0, wind: 0, out: 0 };
    aura(g, u, P, 0, -2, 1.9);
    fox(g, u, P);
    g.restore();
    // Speed lines, then her: close, leaning into her run, hair and scarf streaming back.
    g.fillStyle = 'rgba(255,255,255,0.5)';
    for (i = 0; i < 7; i++) {
      x = frac(hash(i + 3) + t * (0.5 + 0.4 * hash(i))) * w * 1.4 - w * 0.2;
      g.fillRect(x, h * (0.08 + 0.84 * hash(i + 11)), w * (0.1 + 0.14 * hash(i + 5)), Math.max(1, h * 0.012));
    }
    g.save();
    g.translate(w * 0.2, h * 0.53 + h * 0.012 * Math.sin(t * 9));
    g.rotate(-0.12);
    g.scale(h * 0.205, h * 0.205);
    face(g, 'set', 0.55, t, pal.rim);
    g.restore();
    // Her blaster, held out ahead of her.
    g.save();
    g.translate(w * 0.1, h * 0.9 + h * 0.012 * Math.sin(t * 9 + 1));
    g.rotate(-0.25);
    g.scale(h * 0.9, h * 0.9);
    blaster(g, [0, 0, 0], [-1, 0.1, 0], 0.012, 0);
    g.restore();
    g.restore();
  }

  SR.art = { project: project, draw: draw, card: card };
})(typeof window !== 'undefined' ? window : globalThis);
