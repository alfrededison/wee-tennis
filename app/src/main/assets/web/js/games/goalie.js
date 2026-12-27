// Goalie: penalty after penalty, seen by the keeper from the goal line. The gloves go where the
// player points; a ball that reaches the goal with the gloves near it is saved, any other one is
// a goal and costs a life. Shots that are going wide or over are simply left alone.
//
// A shot is made up when the striker starts his run (where it will arrive, how long it flies, how
// much it swerves), so that the run can give it away and Easy can mark the place. The ball then
// flies from the penalty spot to that place in the goal's plane: ballAt() says where it is on the
// way, in a perspective that keeps it small for most of the flight and has it rush in at the end.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};

  var W = 1600, H = 900, TAU = Math.PI * 2;
  var GOAL = { L: 200, R: 1400, T: 170, B: 760 };     // the mouth the ball is kept out of
  var POST = 26;                  // how thick the posts and the bar are, outside that mouth
  var HORIZON = 300;              // where the pitch ends, and where everything going away meets
  var LINE_Y = 800;               // the goal line, at the keeper's feet
  var SPOT = { x: 800, y: 470 };  // the penalty spot
  var FAR = 0.34;                 // how big a thing on the spot is, next to the same on the goal line
  var DEPTH = 1 / FAR;
  var BALL_R = 50;                // the ball as it arrives
  var MID = { x: 800, y: 470 };   // the middle of the mouth, where shots are counted out from
  var REACH = { x: 530, y: 230 }; // ... and how far from it a ball can arrive and still be in
  var GLOVE = { L: 150, R: 1450, T: 215, B: 790, SIZE: 1.15, EASE: 0.07 };
  var HOLD = 0.42;                // seconds a saved ball stays in the gloves
  var REACH_WIDE = 1.45;          // how much further the gloves reach sideways than up and down
  var RUSH = 0.008;               // how much quicker each shot is than the last, once the round is at its hardest
  var RUSH_MOST = 0.15;           // ... until a shot takes this much of its time: a pace nobody keeps up with for long
  var LAST_GOAL = 1.3;            // seconds the goal that takes the last life is given before the round is over
  var NAVY = '#0d1730';

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function dist(x, y) { return Math.sqrt(x * x + y * y); }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  // A number in 0..1 that jumps about with n, for twinkles that need no state.
  function hash(n) { var s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); }

  // The path of an oval, to fill or stroke.
  function oval(g, x, y, rx, ry) {
    g.save();
    g.translate(x, y);
    g.scale(Math.max(rx, 0.01), Math.max(ry, 0.01));
    g.beginPath();
    g.arc(0, 0, 1, 0, TAU);
    g.restore();
  }

  // The path of a star of `points` points.
  function starPath(g, x, y, r, points, turn) {
    g.beginPath();
    for (var i = 0; i < points * 2; i++) {
      var a = turn + i * Math.PI / points, rr = i % 2 ? r * 0.42 : r;
      if (i === 0) g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      else g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath();
  }

  // The path of a shape of `n` equal sides.
  function polygon(g, x, y, r, n, turn) {
    g.beginPath();
    for (var i = 0; i < n; i++) {
      var a = turn + i * TAU / n;
      if (i === 0) g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      else g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    g.closePath();
  }

  function heartPath(g, x, y, s) {
    g.beginPath();
    g.moveTo(x, y + s * 0.9);
    g.bezierCurveTo(x - s * 1.5, y - s * 0.1, x - s * 0.7, y - s * 1.1, x, y - s * 0.35);
    g.bezierCurveTo(x + s * 0.7, y - s * 1.1, x + s * 1.5, y - s * 0.1, x, y + s * 0.9);
    g.closePath();
  }

  // Where a ball is when `u` of its flight is behind it (0 on the spot, 1 in the goal's plane):
  // x, y and radius on the screen, and gy, the height of the grass under it, for its shadow. A
  // straight flight seen in perspective covers little of the screen at first and most of it at
  // the end; some of that is traded for an even pace, so the way it is going shows early enough.
  function ballAt(b, u) {
    var scale = 1 / (DEPTH - (DEPTH - 1) * u);
    var p = 0.3 * u + 0.7 * (scale - FAR) / (1 - FAR);
    var size = FAR + (1 - FAR) * p, bend = Math.sin(Math.PI * u) * size;
    return {
      x: b.sx + (b.tx - b.sx) * p + b.swerve * bend,
      y: b.sy + (b.ty - b.sy) * p - b.lift * bend,
      r: BALL_R * size,
      gy: SPOT.y + (LINE_Y - SPOT.y) * p
    };
  }

  // ---- the things in the picture ----------------------------------------------------------------

  var BALL_LOOK = {
    plain: { fill: '#fbfcff', shade: '#c3cbe0', patch: '#1d2a4d' },
    gold: { fill: '#ffd23f', shade: '#e0a51c', patch: '#a86a00' },
    heart: { fill: '#ff6b9a', shade: '#e04a7c', patch: '#ffffff' }
  };

  // `line` is the least its outline may be: 3 in the field, less on the small card.
  function drawBall(g, x, y, r, kind, spin, alpha, line) {
    if (!(r > 0.5) || !(alpha > 0.01)) return;
    var look = BALL_LOOK[kind] || BALL_LOOK.plain, i, a;
    g.save();
    g.globalAlpha = alpha;
    g.translate(x, y);
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fillStyle = look.shade;
    g.fill();
    g.save();
    g.clip();
    g.beginPath();
    g.arc(-r * 0.16, -r * 0.2, r * 0.96, 0, TAU);
    g.fillStyle = look.fill;
    g.fill();
    g.fillStyle = look.patch;
    if (kind === 'heart') {
      heartPath(g, 0, 0, r * 0.5);
      g.fill();
    } else {
      polygon(g, 0, 0, r * 0.38, 5, spin);
      g.fill();
      for (i = 0; i < 5; i++) {
        a = spin + Math.PI / 5 + i * TAU / 5;
        polygon(g, Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98, r * 0.36, 5, a);
        g.fill();
      }
    }
    g.restore();
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.lineWidth = Math.max(line, r * 0.08);
    g.strokeStyle = NAVY;
    g.stroke();
    if (kind === 'gold') {
      g.fillStyle = 'rgba(255,255,255,0.9)';
      starPath(g, -r * 0.42, -r * 0.42, r * 0.3, 4, spin * 0.5);
      g.fill();
    }
    g.restore();
  }

  var STAR_COLOURS = { plain: ['#ffffff', '#ffd23f', '#9ad1ff'], gold: ['#ffd23f', '#fff6c2'], heart: ['#ff6b9a', '#ffffff'] };

  var FINGER_X = [-37.5, -12.5, 12.5, 37.5], FINGER_H = [48, 66, 74, 62];   // little finger first

  function glovePart(g, i, curl) {
    if (i === 0) {
      PS.roundRect(g, -32, 36, 64, 50, 12);                           // the cuff
    } else if (i <= 4) {
      var h = FINGER_H[i - 1] * (1 - 0.4 * curl);
      PS.roundRect(g, FINGER_X[i - 1] - 12, -34 - h, 24, h + 22, 12);
    } else if (i === 5) {
      g.save();                                                       // the thumb, on the inside
      g.translate(40, 16);
      g.rotate(0.8 - 0.3 * curl);
      PS.roundRect(g, -12, -48, 24, 58, 12);
      g.restore();
    } else {
      PS.roundRect(g, -50, -42, 100, 92, 28);                         // the back of the hand
    }
  }

  // One glove, seen from the back as its wearer sees it: the left hand's, or with mirror -1 the
  // right's. `curl` (0..1) folds the fingers round a ball.
  function drawGlove(g, x, y, s, turn, mirror, curl) {
    var i;
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.scale(mirror * s, s);
    g.lineJoin = 'round';
    g.lineWidth = 10;
    g.strokeStyle = NAVY;
    for (i = 0; i <= 6; i++) { glovePart(g, i, curl); g.stroke(); }
    for (i = 0; i <= 6; i++) {
      glovePart(g, i, curl);
      g.fillStyle = i === 0 ? '#1d3557' : '#ff8a1e';
      g.fill();
    }
    g.fillStyle = '#fff6e5';
    for (i = 0; i < 4; i++) {
      PS.roundRect(g, FINGER_X[i] - 12, -34 - FINGER_H[i] * (1 - 0.4 * curl), 24, 24, 12);     // finger tips
      g.fill();
    }
    PS.roundRect(g, -34, -6, 68, 40, 16);                             // the pad on the back of the hand
    g.fill();
    g.fillRect(-32, 52, 64, 12);                                      // the strap
    g.strokeStyle = 'rgba(13,23,48,0.55)';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    for (i = -1; i <= 1; i++) { g.moveTo(i * 25, -62 + 22 * curl); g.lineTo(i * 25, -26); }
    g.stroke();
    g.restore();
  }

  // The pair, `off` apart from the middle each and leaning out by `lean`.
  function drawGloves(g, x, y, s, off, lean, curl) {
    drawGlove(g, x - off * s, y, s, -lean, 1, curl);
    drawGlove(g, x + off * s, y, s, lean, -1, curl);
  }

  // The striker, facing the goal, his feet at (x, y). `stride` swings his legs, `kick` (0..1) is
  // his kicking leg coming through, `lean` (-1..1) is the way his body goes.
  function drawStriker(g, x, y, s, stride, kick, lean) {
    var lift = Math.sin(stride), swing = Math.sin(Math.PI * clamp(kick, 0, 1));
    var leftY = -5 - Math.max(0, lift) * 16, rightY = -5 - Math.max(0, -lift) * 16 - swing * 24;
    var rightX = 10 + swing * 12, arm = lift * 14;
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    oval(g, 0, 2, 36, 8);
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.fill();
    g.lineCap = 'round';
    g.lineWidth = 11;
    g.strokeStyle = '#f4f6fb';
    g.beginPath();
    g.moveTo(-9, -62); g.lineTo(-10, leftY);
    g.moveTo(9, -62); g.lineTo(rightX, rightY);
    g.stroke();
    g.fillStyle = '#15171f';
    g.beginPath(); g.arc(-10, leftY, 8, 0, TAU); g.fill();
    g.beginPath(); g.arc(rightX, rightY, 8 + swing * 3, 0, TAU); g.fill();
    g.fillStyle = '#1d3557';
    PS.roundRect(g, -21, -80, 42, 26, 8);
    g.fill();
    // From the waist up he leans the way the ball is going to go.
    g.translate(lean * 9, 0);
    g.rotate(lean * 0.16);
    g.lineWidth = 10;
    g.strokeStyle = '#e63946';
    g.beginPath();
    g.moveTo(-22, -118); g.lineTo(-34, -92 + arm);
    g.moveTo(22, -118); g.lineTo(34, -92 - arm);
    g.stroke();
    g.fillStyle = '#f1c27d';
    g.beginPath(); g.arc(-34, -90 + arm, 6, 0, TAU); g.fill();
    g.beginPath(); g.arc(34, -90 - arm, 6, 0, TAU); g.fill();
    g.fillStyle = '#e63946';
    PS.roundRect(g, -23, -128, 46, 56, 11);
    g.fill();
    g.fillStyle = '#f4f6fb';
    g.fillRect(-5, -127, 10, 54);
    g.fillStyle = '#f1c27d';
    g.beginPath(); g.arc(lean * 4, -141, 15, 0, TAU); g.fill();
    g.fillStyle = '#3b2416';
    g.beginPath(); g.arc(lean * 4, -144, 15, Math.PI, TAU); g.closePath(); g.fill();
    g.restore();
  }

  // The crowd: five rows of heads, laid out once.
  var CROWD_COLOURS = ['#b23a48', '#c9d1e4', '#d9a93a', '#4a7fc0', '#c2724a'];
  var CROWD = (function () {
    var list = [], seed = 20261, row, x;
    function next() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (row = 0; row < 5; row++) {
      for (x = -24 + (row % 2) * 17; x < W + 40; x += 34) {
        list.push({ x: x + next() * 8 - 4, y: 142 + row * 28, c: Math.floor(next() * 5) % 5, ph: next() * TAU });
      }
    }
    return list;
  })();

  function drawFloodlight(g, x) {
    var glow = g.createRadialGradient(x, 44, 6, x, 44, 170), i;
    glow.addColorStop(0, 'rgba(255,250,214,0.42)');
    glow.addColorStop(1, 'rgba(255,250,214,0)');
    g.fillStyle = '#2a335e';
    g.fillRect(x - 6, 50, 12, 70);
    PS.roundRect(g, x - 54, 20, 108, 46, 9);
    g.fill();
    g.fillStyle = '#fffbe0';
    for (i = 0; i < 6; i++) {
      g.beginPath();
      g.arc(x - 34 + (i % 3) * 34, 33 + Math.floor(i / 3) * 20, 8, 0, TAU);
      g.fill();
    }
    g.fillStyle = glow;
    g.fillRect(x - 170, -126, 340, 340);
  }

  // Everything that stands still: the sky, the stand and its crowd, the pitch and its lines.
  // `cheer` (0..1) has the crowd on its feet, `groan` has it sink.
  function drawBackdrop(g, now, time, cheer, groan) {
    var i, c, p, y, x, z, far, near;
    var sky = g.createLinearGradient(0, -40, 0, HORIZON);
    sky.addColorStop(0, '#070b24');
    sky.addColorStop(1, '#2a3a7a');
    g.fillStyle = sky;
    g.fillRect(-40, -40, W + 80, HORIZON + 40);
    drawFloodlight(g, 310);
    drawFloodlight(g, 1290);

    g.fillStyle = '#0f1736';
    g.fillRect(-40, 96, W + 80, 26);                  // the roof of the stand
    g.fillStyle = '#1a2350';
    g.fillRect(-40, 122, W + 80, HORIZON - 122);
    for (c = 0; c < CROWD_COLOURS.length; c++) {
      g.fillStyle = CROWD_COLOURS[c];
      g.beginPath();
      for (i = 0; i < CROWD.length; i++) {
        p = CROWD[i];
        if (p.c !== c) continue;
        y = p.y - 2 * Math.sin(now * 1.7 + p.ph) - cheer * 11 * Math.abs(Math.sin(time * 9 + p.ph)) + groan * 5;
        g.moveTo(p.x + 10, y);
        g.arc(p.x, y, 10, 0, TAU);
      }
      g.fill();
    }
    if (cheer > 0.25) {
      // Cameras going off here and there.
      g.fillStyle = '#ffffff';
      for (i = 0; i < 6; i++) {
        p = CROWD[Math.floor(hash(Math.floor(time * 13) + i * 7.3) * CROWD.length) % CROWD.length];
        starPath(g, p.x, p.y - 6, 15, 4, 0);
        g.fill();
      }
    }
    // The boards along the far touchline.
    for (i = 0, x = -40; x < W + 40; x += 210, i++) {
      g.fillStyle = ['#f4f6fb', '#e63946', '#ffd23f', '#3a86ff'][i % 4];
      g.fillRect(x, 272, 204, 32);
      g.fillStyle = 'rgba(13,23,48,0.5)';
      g.fillRect(x + 40, 284, 124, 8);
    }

    // The pitch, mown in bands across: the further away, the thinner they look.
    g.fillStyle = '#2b9348';
    g.fillRect(-40, HORIZON, W + 80, H - HORIZON + 40);
    g.fillStyle = '#38b15a';
    for (i = -1; i < 14; i += 2) {
      z = 1 + i * 0.4;
      near = Math.min(H + 40, HORIZON + 500 / z);
      far = HORIZON + 500 / (z + 0.4);
      g.fillRect(-40, far, W + 80, near - far);
    }
    var haze = g.createLinearGradient(0, HORIZON, 0, HORIZON + 150);
    haze.addColorStop(0, 'rgba(190,225,255,0.3)');
    haze.addColorStop(1, 'rgba(190,225,255,0)');
    g.fillStyle = haze;
    g.fillRect(-40, HORIZON, W + 80, 150);

    // The lines, each where it would be seen from the goal line.
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.lineCap = 'butt';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-40, 349); g.lineTo(W + 40, 349);        // half way
    g.rect(770, 308, 60, 18);                         // the other goal
    g.stroke();
    oval(g, 800, 349, 147, 9);
    g.stroke();
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-40, 428); g.lineTo(W + 40, 428);        // the edge of the penalty area, and its arc
    g.moveTo(493, 428); g.quadraticCurveTo(800, 392, 1107, 428);
    g.stroke();
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(-700, LINE_Y); g.lineTo(39, 554); g.lineTo(1561, 554); g.lineTo(2300, LINE_Y);   // the six-yard box
    g.stroke();
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(-40, LINE_Y); g.lineTo(W + 40, LINE_Y);
    g.stroke();
    oval(g, SPOT.x, SPOT.y, 13, 5);
    g.fill();
  }

  var NET_RINGS = [1.1, 1.22, 1.38, 1.6, 1.9];        // the strands across, further apart the nearer they are

  // The goal as its keeper sees it from inside: the posts and the bar round the mouth, and the
  // net running back from them past the edges of the view. `wobble` shakes the net.
  function drawFrame(g, time, wobble) {
    var left = GOAL.L - POST, right = GOAL.R + POST, top = GOAL.T - POST;
    var lx = GOAL.L - POST / 2, rx = GOAL.R + POST / 2, ty = GOAL.T - POST / 2;
    var i, f, x, y, k = 2.7;
    // What is seen through the net is a shade darker, so the mouth stands out.
    g.fillStyle = 'rgba(6,10,26,0.3)';
    g.fillRect(-40, -40, left + 40, H + 80);
    g.fillRect(right, -40, W - right + 40, H + 80);
    g.fillRect(left, -40, right - left, top + 40);

    g.strokeStyle = 'rgba(255,255,255,0.32)';
    g.lineWidth = 3;
    g.lineCap = 'butt';
    g.beginPath();
    for (y = ty; y <= LINE_Y; y += 64.3) {
      g.moveTo(lx, y); g.lineTo(MID.x + (lx - MID.x) * k, HORIZON + (y - HORIZON) * k);
      g.moveTo(rx, y); g.lineTo(MID.x + (rx - MID.x) * k, HORIZON + (y - HORIZON) * k);
    }
    for (x = lx + 76.6; x < rx - 10; x += 76.6) {
      g.moveTo(x, ty); g.lineTo(MID.x + (x - MID.x) * k, HORIZON + (ty - HORIZON) * k);
    }
    for (i = 0; i < NET_RINGS.length; i++) {
      f = NET_RINGS[i] * (1 + wobble * 0.035 * Math.sin(time * 38 + i * 1.3));
      g.moveTo(MID.x + (lx - MID.x) * f, HORIZON + (LINE_Y - HORIZON) * f);
      g.lineTo(MID.x + (lx - MID.x) * f, HORIZON + (ty - HORIZON) * f);
      g.lineTo(MID.x + (rx - MID.x) * f, HORIZON + (ty - HORIZON) * f);
      g.lineTo(MID.x + (rx - MID.x) * f, HORIZON + (LINE_Y - HORIZON) * f);
    }
    g.stroke();

    g.fillStyle = NAVY;
    g.fillRect(left - 4, top - 4, POST + 8, LINE_Y - top + 10);
    g.fillRect(GOAL.R - 4, top - 4, POST + 8, LINE_Y - top + 10);
    g.fillRect(left - 4, top - 4, right - left + 8, POST + 8);
    g.fillStyle = '#f7f9ff';
    g.fillRect(left, top, POST, LINE_Y - top + 2);
    g.fillRect(GOAL.R, top, POST, LINE_Y - top + 2);
    g.fillRect(left, top, right - left, POST);
    g.fillStyle = '#bcc6dd';                          // the sides that face the pitch are in shade
    g.fillRect(GOAL.L - 8, GOAL.T, 8, LINE_Y - GOAL.T + 2);
    g.fillRect(GOAL.R, GOAL.T, 8, LINE_Y - GOAL.T + 2);
    g.fillRect(GOAL.L - 8, GOAL.T - 8, GOAL.R - GOAL.L + 16, 8);
  }

  // The net behind the keeper, bulging where a ball has gone in: a mesh over the whole view,
  // pushed out round (cx, cy). `a` runs from 0, as the ball goes in, to 1, when it is still again.
  function drawBulge(g, cx, cy, a) {
    var push = 0.5 * Math.exp(-3.2 * a) * Math.cos(a * 17), wide = 2 * 300 * 300;
    var x, y, dx, dy, f;
    g.fillStyle = 'rgba(255,70,70,' + (0.2 * (1 - a)).toFixed(3) + ')';
    g.fillRect(-40, -40, W + 80, H + 80);
    g.strokeStyle = 'rgba(255,255,255,' + (0.5 * (1 - a) * (1 - a)).toFixed(3) + ')';
    g.lineWidth = 4;
    g.lineJoin = 'round';
    g.beginPath();
    for (x = 0; x <= W; x += 100) {
      for (y = -60; y <= H + 60; y += 60) {
        dx = x - cx; dy = y - cy;
        f = push * Math.exp(-(dx * dx + dy * dy) / wide);
        if (y === -60) g.moveTo(x + dx * f, y + dy * f); else g.lineTo(x + dx * f, y + dy * f);
      }
    }
    for (y = 0; y <= H; y += 100) {
      for (x = -60; x <= W + 60; x += 60) {
        dx = x - cx; dy = y - cy;
        f = push * Math.exp(-(dx * dx + dy * dy) / wide);
        if (x === -60) g.moveTo(x + dx * f, y + dy * f); else g.lineTo(x + dx * f, y + dy * f);
      }
    }
    g.stroke();
  }

  // ---- a round ------------------------------------------------------------------------------------

  // What a save is worth before the streak is counted, and what it is called: the further the
  // keeper had to go for it, the more.
  function worth(tx, ty) {
    var side = Math.abs(tx - MID.x) > 360, high = ty < 320, low = ty > 620;
    if (side && high) return [50, 'Top corner!'];
    if (side && low) return [40, 'Low corner!'];
    if (side) return [25, 'Full stretch!'];
    if (high) return [25, 'Tipped over!'];
    if (low) return [20, 'Down low!'];
    return [10, 'Saved!'];
  }

  function play(env) {
    var sound = env.sound, random = env.random;
    var maxLives = env.pick(6, 5, 4);
    // How near the ball the gloves must be, up or down; sideways it is REACH_WIDE times as far, for
    // the pair is wider than it is tall and a ball that meets a glove has to count.
    var catchR = env.pick(180, 150, 130);
    var rampShots = env.pick(44, 28, 24);             // shots until the round is as hard as it gets
    var easy = env.pick(1, 0, 0) === 1, hard = env.pick(0, 0, 1) === 1;

    var time = 0;
    var faced = 0;                // shots made up so far
    var streak = 0;               // saves in a row
    var sinceHeart = 0;           // shots since a heart ball
    var phase = 'gap';            // 'gap' between shots, 'runup', then 'flight' until every ball is dealt with
    var timer = 0.8, tell = 1, gapFor = 2;            // gapFor: how long this gap was to be (the first is under way)
    var balls = [], stars = [], floats = [];
    var glove = { x: 800, y: 560, speed: 0, kx: 0, ky: 0, grip: 0 };
    var bot = { x: 800, y: 560 };                     // where auto() points
    var striker = { x: 905, y: 446, side: 1, fromX: 905, fromY: 446, stride: 0, kick: -1, lean: 0, leanTo: 0 };
    var shake = 0, cheer = 0, groan = 0, bulge = null;
    var ending = 0;               // seconds until the round is over, once the last life has gone

    var round = {
      score: 0, lives: maxLives, over: false,
      update: update, draw: draw,
      status: function () { return streak > 0 ? streak + (streak === 1 ? ' save' : ' saves') : ''; },
      auto: function () { return { px: bot.x, py: bot.y, fire: false }; },
      // The shots on their way or about to be taken, soonest first: where each will arrive (x, y),
      // its kind ('plain', 'gold', 'heart'), wide ('' if it is on target, else 'wide', 'over' or
      // 'post'), the seconds left until it arrives, how long it flies, and whether its place is
      // marked. For tests.
      shots: function () {
        var list = [];
        for (var i = 0; i < balls.length; i++) {
          var b = balls[i];
          if (live(b)) list.push({ x: b.tx, y: b.ty, kind: b.kind, wide: b.wide, left: timeLeft(b), flight: b.T, marked: time >= b.markAt });
        }
        list.sort(function (p, q) { return p.left - q.left; });
        return list;
      }
    };

    function live(b) { return b.state === 'wait' || b.state === 'fly'; }

    function timeLeft(b) {
      if (b.state === 'fly') return (1 - b.u) * b.T;
      return (phase === 'runup' ? timer : 0) + Math.max(0, b.delay) + b.T;
    }

    // How hard the round has become, 0..1 ...
    function difficulty() { return clamp(faced / rampShots, 0, 1); }

    // ... and past that everything goes on getting quicker, so that a round comes to an end.
    function rush() { return Math.max(RUSH_MOST, 1 - RUSH * Math.max(0, faced - rampShots)); }

    function say(x, y, text, colour, size) {
      if (floats.length >= 8) floats.shift();
      floats.push({ x: clamp(x, 260, W - 260), y: y, text: text, colour: colour, size: size || 46, age: 0 });
    }

    // Says it beside a ball's place in the goal, clear of the score bar.
    function sayAt(b, text, colour, size) {
      say(b.tx, b.ty < 330 ? b.ty + 120 : b.ty - 80, text, colour, size);
    }

    function burst(x, y, n, colours) {
      for (var i = 0; i < n && stars.length < 90; i++) {
        var a = random() * TAU, v = 260 + random() * 520;
        stars.push({
          x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 180, age: 0, life: 0.5 + random() * 0.4,
          turn: random() * TAU, size: 12 + random() * 14, colour: colours[i % colours.length]
        });
      }
    }

    // Makes up one shot, to be kicked `delay` seconds after the run-up ends. `after` is the shot
    // it follows in a double: it arrives a stride or two from that one, and is never a special.
    function makeShot(delay, after) {
      var d = difficulty(), gentle = faced < 3;       // the first few are slow and near the middle
      var r = [], i;
      for (i = 0; i < 12; i++) r.push(random());      // as many for every shot, so a round replays alike
      var b = {
        state: 'wait', delay: delay, u: 0, age: 0, kind: 'plain', wide: '',
        sx: SPOT.x + (after ? 46 : 0), sy: SPOT.y - BALL_R * FAR,
        tx: 0, ty: 0, swerve: 0, lift: 30 + 50 * r[7], spin: r[7] * TAU, spinRate: (r[8] < 0.5 ? -1 : 1) * (4 + 5 * r[8]),
        hx: 0, hy: 0, T: 1, lean: 0, markAt: 0, botAt: 0, botX: 0, botY: 0
      };
      var T = env.pick(1.45, 1.15, 0.95) * (1 - 0.3 * d) * rush() * (gentle ? 1.15 : 1);

      if (after) {
        b.tx = clamp(after.tx + (after.tx > MID.x ? -1 : 1) * (260 + 220 * r[2]), MID.x - REACH.x, MID.x + REACH.x);
        b.ty = clamp(after.ty + (r[3] * 2 - 1) * 200, MID.y - REACH.y, MID.y + REACH.y);
      } else if (!gentle && r[0] < env.pick(0.1, 0.13, 0.15)) {
        // Off target on purpose: over the bar (to one side of the score), on to a post, or wide.
        if (r[1] < 0.28) {
          b.wide = 'over';
          b.tx = r[2] < 0.5 ? 250 + r[3] * 200 : 1150 + r[3] * 180;
          b.ty = 68 + r[4] * 26;
        } else if (r[1] < 0.5) {
          b.wide = 'post';
          b.tx = r[2] < 0.5 ? GOAL.L - POST / 2 : GOAL.R + POST / 2;
          b.ty = 280 + r[3] * 380;
        } else {
          b.wide = 'wide';
          b.tx = r[2] < 0.5 ? 60 + r[3] * 55 : W - 60 - r[3] * 55;
          b.ty = 260 + r[4] * 420;
        }
      } else {
        // On target: nearer the corners, and more often right in them, as the round goes on.
        var out = gentle ? 0.4 : lerp(env.pick(0.4, 0.5, 0.62), 1, d), bias = gentle ? 1 : 1 - 0.55 * d;
        var fx = r[2] * 2 - 1, fy = r[3] * 2 - 1;
        b.tx = MID.x + (fx < 0 ? -1 : 1) * Math.pow(Math.abs(fx), bias) * out * REACH.x;
        b.ty = MID.y + (fy < 0 ? -1 : 1) * Math.pow(Math.abs(fy), bias) * out * REACH.y;
        if (!gentle) {
          if (round.lives < maxLives && sinceHeart >= 9 && r[4] < 0.25) b.kind = 'heart';
          else if (faced >= 4 && r[4] > 0.88) b.kind = 'gold';
          if (d > env.pick(2, 0.25, 0.08) && r[5] < env.pick(0, 0.4, 0.55)) {
            b.swerve = (r[6] < 0.5 ? -1 : 1) * env.pick(0, 130, 220) * (0.6 + 0.4 * r[9]);
          }
        }
      }
      if (b.kind === 'heart') { T *= 1.1; sinceHeart = 0; } else { sinceHeart++; }
      b.T = T;

      // How much the striker's body gives the side away: less on the harder levels and later
      // on, and on Hard now and then the wrong way.
      b.lean = (b.tx < MID.x ? -1 : 1) * clamp(Math.abs(b.tx - MID.x) / 300, 0, 1) * env.pick(1, 0.75, 0.45) * (1 - 0.6 * d);
      if (hard && d > 0.3 && r[5] > 0.8) b.lean = -b.lean;

      // On Easy the place is marked: from the start of the run at first, later only as he kicks.
      b.markAt = easy && !b.wide ? time + tell * d : Infinity;

      // The demo's keeper sees what a person would, the mark or else the ball once it is on its
      // way. It is a little slow, and a little off.
      var slow = r[10] < env.pick(0.02, 0.06, 0.12) ? 0.3 : 0;
      b.botAt = (easy ? b.markAt + 0.3 + 0.3 * r[10] : time + tell + delay + env.pick(0.1, 0.14, 0.16) + env.pick(0.1, 0.2, 0.24) * r[10]) + slow;
      b.botX = (r[11] + r[9] - 1) * env.pick(45, 70, 95);
      b.botY = (r[8] + r[6] - 1) * env.pick(45, 70, 95);

      faced++;
      return b;
    }

    function nextVolley() {
      var d = difficulty(), again = random();
      tell = env.pick(1.0, 0.8, 0.65) * (1 - 0.35 * d) * (0.4 + 0.6 * rush()) * (faced < 3 ? 1.2 : 1);
      var first = makeShot(0, null);
      balls.push(first);
      if (hard && d > 0.2 && again < 0.25 && !first.wide && first.kind === 'plain') {
        balls.push(makeShot(0.45, first));
        say(SPOT.x, 620, 'Double!', '#ffd23f', 54);
      }
      striker.fromX = striker.x;
      striker.fromY = striker.y;
      striker.leanTo = first.lean;
      striker.kick = -1;
      if (faced === 1) sound.tone(2300, 0.28, 'sine', 0.07);          // the referee's whistle, once
      phase = 'runup';
      timer = tell;
    }

    function kick(b) {
      b.state = 'fly';
      b.u = 0;
      striker.kick = 0;
      striker.leanTo = 0;
      sound.noise(0.06, 0.22);
      sound.tone(150, 0.12, 'sine', 0.3, 0, 60);
    }

    function save(b) {
      var w = worth(b.tx, b.ty), points, name = w[1], colour = '#ffffff';
      streak++;
      points = w[0] + 5 * Math.min(streak - 1, 10);
      if (b.kind === 'gold') { points *= 3; name = 'Golden save!'; colour = '#ffd23f'; }
      if (b.kind === 'heart' && round.lives < maxLives) { round.lives++; name = 'A life back!'; colour = '#ff9dbd'; }
      round.score += points;
      sayAt(b, '+' + points + ' ' + name, colour);
      if (streak % 5 === 0) {
        say(MID.x, 640, streak + ' in a row!', '#ffd23f', 58);
        sound.tone(659, 0.1, 'square', 0.1, 0.3);
        sound.tone(880, 0.1, 'square', 0.1, 0.4);
        sound.tone(1319, 0.22, 'square', 0.1, 0.5);
      }
      burst(b.tx, b.ty, b.kind === 'gold' ? 24 : 14, STAR_COLOURS[b.kind] || STAR_COLOURS.plain);
      // The ball knocks the gloves back the way it was going.
      var dx = b.tx - b.sx, dy = b.ty - b.sy, n = dist(dx, dy) || 1;
      glove.kx = dx / n * 30;
      glove.ky = dy / n * 30;
      cheer = b.kind === 'gold' ? 1.3 : 1;
      groan = 0;
      sound.tone(190, 0.14, 'sine', 0.35, 0, 70);
      sound.noise(0.09, 0.3);
      sound.noise(0.7, 0.1, 0.05);
      sound.tone(523, 0.12, 'triangle', 0.16, 0.04);
      sound.tone(784, 0.2, 'triangle', 0.16, 0.14);
      if (b.kind !== 'plain') sound.tone(1047, 0.3, 'triangle', 0.14, 0.26);
      env.buzz(0.6);
      b.state = 'held';
      b.age = 0;
    }

    function concede(b) {
      round.lives--;
      streak = 0;
      shake = 1;
      groan = 1;
      cheer = 0;
      bulge = { x: b.tx, y: b.ty, age: 0 };
      sayAt(b, 'Goal!', '#ff6b6b', 60);
      sound.noise(0.25, 0.3);
      sound.tone(220, 0.6, 'sawtooth', 0.12, 0.05, 110);
      sound.noise(0.6, 0.07, 0.1);
      env.buzz(1);
      b.state = 'in';
      b.age = 0;
      // The round is not over yet: the host stops calling update() the moment it is, and the
      // shake, the red and the net of this goal would stay on the screen as they are now.
      if (round.lives <= 0) { round.lives = 0; ending = LAST_GOAL; }
    }

    // The ball has reached the goal's plane.
    function arrive(b) {
      b.u = 1;
      b.age = 0;
      if (b.wide === 'post') {
        b.state = 'bounce';
        shake = Math.max(shake, 0.25);
        sayAt(b, 'Off the post!', '#ffffff');
        sound.tone(900, 0.3, 'triangle', 0.22, 0, 860);
        sound.tone(1350, 0.25, 'sine', 0.1);
      } else if (b.wide) {
        b.state = 'gone';
        say(b.tx, b.wide === 'over' ? 230 : b.ty - 80, b.wide === 'over' ? 'Over the bar!' : 'Wide!', '#ffffff');
        sound.tone(330, 0.35, 'sine', 0.08, 0, 240);
      } else if (dist((glove.x - b.tx) / REACH_WIDE, glove.y - b.ty) <= catchR) {
        save(b);
      } else if (b.kind === 'heart') {
        // A heart that gets by is a chance missed and no more.
        b.state = 'gone';
        sayAt(b, 'Missed it!', '#ff9dbd');
        sound.tone(392, 0.3, 'sine', 0.1, 0, 262);
      } else {
        concede(b);
      }
    }

    function stepBalls(dt) {
      var i, b, alive = 0;
      for (i = balls.length - 1; i >= 0; i--) {
        b = balls[i];
        // With the last life gone nothing more can be saved or let in: a ball still to come is taken away.
        if (ending > 0 && live(b)) { balls.splice(i, 1); continue; }
        b.spin += b.spinRate * dt;
        if (b.state === 'wait') {
          if (phase === 'flight') {
            b.delay -= dt;
            if (b.delay <= 0) kick(b);
          }
        } else if (b.state === 'fly') {
          b.u += dt / b.T;
          if (b.u >= 1) arrive(b);
        } else {
          b.age += dt;
          if (b.state === 'held' && b.age >= HOLD) {
            // Thrown back out, from wherever the gloves have got to.
            b.state = 'thrown';
            b.age = 0;
            b.hx = glove.x;
            b.hy = glove.y;
          } else if ((b.state === 'thrown' && b.age >= 0.55) || (b.state === 'in' && b.age >= 0.3) ||
              (b.state === 'gone' && b.age >= 0.35) || (b.state === 'bounce' && b.age >= 0.6)) {
            balls.splice(i, 1);
            continue;
          }
        }
        if (live(b)) alive++;
      }
      return alive;
    }

    function stepStriker(dt) {
      var s = striker, i, next = null, toX, toY;
      for (i = 0; i < balls.length; i++) if (balls[i].state === 'wait') { next = balls[i]; break; }
      if (phase === 'runup') {
        var p = smooth(1 - timer / tell);
        s.x = lerp(s.fromX, (next ? next.sx : SPOT.x) + s.side * 30, p);
        s.y = lerp(s.fromY, 462, p);
        s.stride += dt * 15;
      } else {
        if (s.kick >= 0) s.kick += dt;
        if (next) {
          toX = next.sx + s.side * 30; toY = 462;      // a step across to the second ball of a double
        } else if (s.kick >= 0 && s.kick < 0.4) {
          toX = s.x; toY = s.y;                        // he watches his shot for a moment
        } else {
          toX = SPOT.x + s.side * 105; toY = 446;      // and walks back to where he runs from
        }
        var a = 1 - Math.exp(-dt / (next ? 0.1 : 0.35));
        if (Math.abs(toX - s.x) + Math.abs(toY - s.y) > 4) s.stride += dt * 11;
        s.x += (toX - s.x) * a;
        s.y += (toY - s.y) * a;
      }
      s.lean += (s.leanTo - s.lean) * (1 - Math.exp(-dt / 0.15));
    }

    // The demo's keeper: to the ball that arrives next once it has been seen, else back towards
    // the middle; never faster than an arm goes.
    function stepBot(dt) {
      var i, b, left, soonest = Infinity, toX = MID.x, toY = 560, ease = 0.5;
      for (i = 0; i < balls.length; i++) {
        b = balls[i];
        if (!live(b) || b.wide || time < b.botAt) continue;
        left = timeLeft(b);
        if (left < soonest) { soonest = left; toX = b.tx + b.botX; toY = b.ty + b.botY; ease = 0.09; }
      }
      var a = 1 - Math.exp(-dt / ease), dx = (toX - bot.x) * a, dy = (toY - bot.y) * a;
      var far = dist(dx, dy), most = 3000 * dt;
      if (far > most) { dx *= most / far; dy *= most / far; }
      bot.x = clamp(bot.x + dx, GLOVE.L, GLOVE.R);
      bot.y = clamp(bot.y + dy, GLOVE.T, GLOVE.B);
    }

    function update(dt, input) {
      if (round.over || !(dt > 0)) return;
      dt = Math.min(dt, 0.05);
      time += dt;

      // The gloves ease to where the player points.
      var px = input && typeof input.px === 'number' && isFinite(input.px) ? input.px : glove.x;
      var py = input && typeof input.py === 'number' && isFinite(input.py) ? input.py : glove.y;
      var a = 1 - Math.exp(-dt / GLOVE.EASE);
      var nx = glove.x + (clamp(px, GLOVE.L, GLOVE.R) - glove.x) * a;
      var ny = glove.y + (clamp(py, GLOVE.T, GLOVE.B) - glove.y) * a;
      glove.speed += (dist(nx - glove.x, ny - glove.y) / dt - glove.speed) * (1 - Math.exp(-dt / 0.08));
      glove.x = nx;
      glove.y = ny;
      var fade = Math.exp(-dt / 0.11);
      glove.kx *= fade;
      glove.ky *= fade;

      if (ending > 0) {
        // The last goal plays out and no more shots are made; then the round is over, on a still picture.
        ending -= dt;
        if (ending <= 0) round.over = true;
      } else if (phase === 'gap') {
        timer -= dt;
        if (timer <= 0) nextVolley();
      } else if (phase === 'runup') {
        timer -= dt;
        if (timer <= 0) { timer = 0; phase = 'flight'; }
      }
      var alive = stepBalls(dt);
      if (phase === 'flight' && alive === 0) {
        phase = 'gap';
        gapFor = timer = env.pick(1.2, 0.95, 0.7) * (1 - 0.4 * difficulty()) * (0.4 + 0.6 * rush());
        striker.side = -striker.side;                 // he comes at the next one from the other side
      }
      stepStriker(dt);

      var holding = 0, i;
      for (i = 0; i < balls.length; i++) if (balls[i].state === 'held') holding = 1;
      glove.grip += (holding - glove.grip) * (1 - Math.exp(-dt / 0.05));

      for (i = stars.length - 1; i >= 0; i--) {
        var s = stars[i];
        s.age += dt;
        s.vy += 900 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.turn += dt * 6;
        if (s.age >= s.life) stars.splice(i, 1);
      }
      for (i = floats.length - 1; i >= 0; i--) {
        floats[i].age += dt;
        floats[i].y -= 62 * dt;
        if (floats[i].age >= 1.25) floats.splice(i, 1);
      }
      shake *= Math.exp(-dt / 0.22);
      cheer *= Math.exp(-dt / 0.7);
      groan *= Math.exp(-dt / 0.9);
      if (bulge) {
        bulge.age += dt;
        if (bulge.age >= 0.75) bulge = null;
      }
      stepBot(dt);
    }

    // ---- drawing ----

    // A ball out on the pitch: waiting on the spot, in flight, or on its way back out.
    function drawFarBall(g, b) {
      var at, p, j, tail, look;
      if (b.state === 'wait') {
        at = ballAt(b, 0);
        oval(g, at.x, at.gy, at.r * 1.05, at.r * 0.3);
        g.fillStyle = 'rgba(0,0,0,0.3)';
        g.fill();
        // The first is the ball that was on the spot already; the second of a double is put down beside it.
        drawBall(g, at.x, at.y, at.r * (b.sx !== SPOT.x && phase === 'runup' ? smooth((tell - timer) / 0.15) : 1), b.kind, 0, 1, 3);
      } else if (b.state === 'fly') {
        at = ballAt(b, b.u);
        oval(g, at.x, at.gy, at.r * 1.05, at.r * 0.3);
        g.fillStyle = 'rgba(0,0,0,0.3)';
        g.fill();
        look = BALL_LOOK[b.kind] || BALL_LOOK.plain;
        g.fillStyle = look.fill;
        for (j = 4; j >= 1; j--) {
          if (b.u - j * 0.035 <= 0) continue;
          tail = ballAt(b, b.u - j * 0.035);
          g.globalAlpha = 0.07 * (5 - j);
          g.beginPath();
          g.arc(tail.x, tail.y, tail.r, 0, TAU);
          g.fill();
        }
        g.globalAlpha = 1;
        drawBall(g, at.x, at.y, at.r, b.kind, b.spin, 1, 3);
      } else if (b.state === 'thrown') {
        p = clamp(b.age / 0.55, 0, 1);
        drawBall(g, lerp(b.hx, MID.x + (b.hx - MID.x) * 0.3, p), lerp(b.hy, 410, p) - 130 * Math.sin(Math.PI * p),
          BALL_R * (1 - 0.72 * p), b.kind, b.spin, p > 0.7 ? (1 - p) / 0.3 : 1, 3);
      } else if (b.state === 'gone') {
        // Past the goal, outside the net.
        p = clamp(b.age / 0.35, 0, 1);
        drawBall(g, b.tx + (b.tx - b.sx) * 0.2 * p, b.ty + (b.ty - b.sy) * 0.2 * p, BALL_R * (1 + 0.8 * p), b.kind, b.spin, 1 - p, 3);
      } else if (b.state === 'bounce') {
        p = clamp(b.age / 0.6, 0, 1);
        drawBall(g, b.tx + (b.tx < MID.x ? 1 : -1) * 230 * p, b.ty - 60 * p + 300 * p * p, BALL_R * (1 - 0.45 * p), b.kind, b.spin,
          p > 0.6 ? (1 - p) / 0.4 : 1, 3);
      }
    }

    // On Easy, a faint mark where a ball that is on target will arrive.
    function drawMark(g, b, now) {
      var r = BALL_R + 14 + 5 * Math.sin(now * 6), i, a;
      g.strokeStyle = 'rgba(255,255,255,0.42)';
      g.lineWidth = 6;
      g.lineCap = 'round';
      g.beginPath();
      for (i = 0; i < 6; i++) {
        a = now * 1.5 + i * TAU / 6;
        g.moveTo(b.tx + Math.cos(a) * r, b.ty + Math.sin(a) * r);
        g.arc(b.tx, b.ty, r, a, a + 0.55);
      }
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.3)';
      g.beginPath();
      g.arc(b.tx, b.ty, 9, 0, TAU);
      g.fill();
    }

    function draw(g, now) {
      var i, b, p, s, f, alpha, at;
      var gx = glove.x + glove.kx, gy = glove.y + glove.ky;
      var fast = clamp(glove.speed / 2600, 0, 1), knock = dist(glove.kx, glove.ky) / 30;
      now = typeof now === 'number' && isFinite(now) ? now : time;

      g.save();
      g.fillStyle = '#070b24';
      g.fillRect(0, 0, W, H);
      // Conceding shakes the view; everything is painted a little past the edges to allow for it.
      if (shake > 0.02) g.translate(Math.sin(time * 67) * 14 * shake, Math.cos(time * 53) * 10 * shake);

      drawBackdrop(g, now, time, clamp(cheer, 0, 1), groan);
      drawStriker(g, striker.x, striker.y, 1.03 + clamp((striker.y - 446) / 16, 0, 1) * 0.17, striker.stride,
        striker.kick >= 0 ? striker.kick / 0.24 : 0, striker.lean);
      if (phase === 'gap') {
        // The next ball is put on the spot while the striker walks back.
        p = smooth((gapFor - timer - 0.25) / 0.15);
        if (p > 0) {
          oval(g, SPOT.x, SPOT.y, BALL_R * FAR * 1.05 * p, BALL_R * FAR * 0.3 * p);
          g.fillStyle = 'rgba(0,0,0,0.3)';
          g.fill();
          drawBall(g, SPOT.x, SPOT.y - BALL_R * FAR, BALL_R * FAR * p, 'plain', 0, 1, 3);
        }
      }
      for (i = balls.length - 1; i >= 0; i--) drawFarBall(g, balls[i]);       // the later of a double is the further

      drawFrame(g, time, bulge ? 1 - bulge.age / 0.75 : 0);
      if (easy) {
        for (i = 0; i < balls.length; i++) if (live(balls[i]) && time >= balls[i].markAt) drawMark(g, balls[i], now);
      }

      // A saved ball is drawn into the gloves, which close round it.
      for (i = 0; i < balls.length; i++) {
        b = balls[i];
        if (b.state !== 'held') continue;
        p = smooth(b.age / 0.1);
        drawBall(g, lerp(b.tx, gx, p), lerp(b.ty, gy - 8, p), BALL_R, b.kind, b.spin, 1, 3);
      }
      // Held apart at the ready, so the striker can be watched between them, and further apart
      // still when they are flung across the goal.
      drawGloves(g, gx, gy + 12, GLOVE.SIZE * (1 + 0.1 * knock), 106 + 24 * fast - 28 * glove.grip,
        0.13 + 0.22 * fast - 0.38 * glove.grip, glove.grip);

      for (i = 0; i < balls.length; i++) {
        b = balls[i];
        if (b.state === 'fly' && b.u > 0.45) {
          // A ball coming in behind the gloves shows through them, faintly: it has to be seen.
          at = ballAt(b, b.u);
          drawBall(g, at.x, at.y, at.r, b.kind, b.spin, 0.4 * smooth((b.u - 0.45) / 0.2), 3);
        } else if (b.state === 'in') {
          // One that got past goes by the keeper and into the net behind.
          p = clamp(b.age / 0.3, 0, 1);
          drawBall(g, b.tx + (b.tx - MID.x) * 0.3 * p, b.ty + (b.ty - 420) * 0.3 * p, BALL_R * (1 + 1.5 * p), b.kind, b.spin, 1 - p, 3);
        }
      }

      for (i = 0; i < stars.length; i++) {
        s = stars[i];
        g.globalAlpha = clamp(1 - s.age / s.life, 0, 1);
        g.fillStyle = s.colour;
        starPath(g, s.x, s.y, s.size, 4, s.turn);
        g.fill();
      }
      g.globalAlpha = 1;

      if (bulge) drawBulge(g, bulge.x, bulge.y, clamp(bulge.age / 0.75, 0, 1));

      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      for (i = 0; i < floats.length; i++) {
        f = floats[i];
        alpha = clamp((1.25 - f.age) / 0.4, 0, 1);
        g.globalAlpha = alpha;
        g.font = PS.font(Math.round(f.size * (0.7 + 0.3 * smooth(f.age / 0.12))), 800);
        g.lineWidth = 10;
        g.strokeStyle = 'rgba(8,14,34,0.9)';
        g.strokeText(f.text, f.x, f.y);
        g.fillStyle = f.colour;
        g.fillText(f.text, f.x, f.y);
      }
      g.globalAlpha = 1;
      g.restore();
    }

    return round;
  }

  // The card: a small goal, the striker, and a ball flying into a pair of gloves, over and over.
  function art(g, w, h, t) {
    var cycle = t * 0.45, n = Math.floor(cycle), c = cycle - n;
    var side = n % 2 ? -1 : 1, high = n % 3 === 0;
    var tx = w * (0.5 + 0.25 * side), ty = h * (high ? 0.38 : 0.6);
    var u = clamp(c / 0.55, 0, 1), scale = 1 / (DEPTH - (DEPTH - 1) * u);
    var p = 0.3 * u + 0.7 * (scale - FAR) / (1 - FAR), R = h * 0.105;
    var go = smooth(c / 0.5) * (1 - smooth((c - 0.82) / 0.18));       // the gloves go out, and come back
    var gx = lerp(w * 0.5, tx, go), gy = lerp(h * 0.72, ty, go);
    var held = c >= 0.55 && c < 0.85, grip = held ? smooth((c - 0.55) / 0.06) : 0;
    var i, y0 = h * 0.3, z, near, far, k = h / 190;

    g.fillStyle = '#1a2350';
    g.fillRect(0, 0, w, y0);
    for (i = 0; i < 2 * Math.ceil(w / 15); i++) {
      g.fillStyle = CROWD_COLOURS[(i * 3 + (i >> 2)) % 5];
      g.beginPath();
      g.arc((i >> 1) * 15 + (i % 2) * 7, h * (0.09 + 0.1 * (i % 2)) - (held ? 2 * Math.abs(Math.sin(t * 9 + i)) : 0), 5, 0, TAU);
      g.fill();
    }
    g.fillStyle = '#2b9348';
    g.fillRect(0, y0, w, h - y0);
    g.fillStyle = '#38b15a';
    for (i = 0; i < 8; i += 2) {
      z = 1 + i * 0.45;
      near = y0 + (h - y0) / z;
      far = y0 + (h - y0) / (z + 0.45);
      g.fillRect(0, far, w, near - far);
    }
    g.fillStyle = '#f4f6fb';
    g.fillRect(0, y0 - 5 * k, w, 5 * k);

    drawStriker(g, w * 0.5 + 9 * k, h * 0.5, 0.3 * k, t * 6, c < 0.12 ? c / 0.12 : 0, 0);
    if (!held && c < 0.85) {
      oval(g, lerp(w * 0.5, tx, p), lerp(h * 0.5, h * 0.95, p), R * (FAR + (1 - FAR) * p), R * 0.3 * (FAR + (1 - FAR) * p));
      g.fillStyle = 'rgba(0,0,0,0.28)';
      g.fill();
      drawBall(g, lerp(w * 0.5, tx, p), lerp(h * 0.47, ty, p) - 8 * k * Math.sin(Math.PI * u), R * (FAR + (1 - FAR) * p), 'plain', t * 5, 1, 1.5);
    }

    // The posts and the bar, at the edges of the card.
    g.fillStyle = NAVY;
    g.fillRect(w * 0.05 - 2, h * 0.1 - 2, w * 0.9 + 4, 7 * k + 4);
    g.fillRect(w * 0.05 - 2, h * 0.1 - 2, 7 * k + 4, h);
    g.fillRect(w * 0.95 - 7 * k - 2, h * 0.1 - 2, 7 * k + 4, h);
    g.fillStyle = '#f7f9ff';
    g.fillRect(w * 0.05, h * 0.1, w * 0.9, 7 * k);
    g.fillRect(w * 0.05, h * 0.1, 7 * k, h);
    g.fillRect(w * 0.95 - 7 * k, h * 0.1, 7 * k, h);

    if (held) drawBall(g, gx, gy - 3 * k, R, 'plain', 1, 1, 1.5);
    drawGloves(g, gx, gy + 5 * k, 0.5 * k, 84 - 6 * grip, 0.13 - 0.38 * grip, grip);
    if (held) {
      g.fillStyle = '#ffd23f';
      for (i = 0; i < 5; i++) {
        starPath(g, gx + Math.cos(i * 1.26 + 0.4) * (R + (c - 0.55) * 260 * k), gy + Math.sin(i * 1.26 + 0.4) * (R + (c - 0.55) * 260 * k),
          7 * k * clamp(1 - (c - 0.55) / 0.3, 0, 1) + 0.6, 4, t * 4);
        g.fill();
      }
    }
  }

  PS.registerGame({
    id: 'goalie',
    title: 'Goalie',
    blurb: 'Penalty after penalty: get your gloves to the ball.',
    controls: 'Point the phone to move the gloves to the ball',
    keys: 'The mouse moves the gloves',
    art: art,
    duo: 'split',
    play: play
  });
})(typeof window !== 'undefined' ? window : globalThis);
