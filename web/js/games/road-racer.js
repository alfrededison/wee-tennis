// Road Racer: an endless drive down a busy road, seen from above. The phone is the steering
// wheel: twisting it, pointing it left or right, or both, turn the car; the action button burns
// nitro. Traffic goes the same way, slower, and has to be driven round.
//
// Everything is measured in field units. The road stands still across the field and the world
// runs down it at the car's speed, so a thing on the road moves down the screen at (the car's
// speed - its own).
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var clamp = PS.clamp, lerp = PS.lerp;

  var W = 1600, H = 900;
  var LANES = 5, LANE_W = 150;
  var ROAD_L = (W - LANES * LANE_W) / 2, ROAD_R = W - ROAD_L;
  // The kerb either side: it can be driven on, slowly. It is narrow, so that a car hard against
  // its edge is still in the way of whatever comes down the outside lane.
  var SHOULDER = 30;
  var PW = 78, PL = 142;          // the player's car
  var PY = 700;                   // where it sits, once the round is under way
  var X_MIN = ROAD_L - SHOULDER + PW / 2, X_MAX = ROAD_R + SHOULDER - PW / 2;

  var DEAD = 0.1;                 // the wheel this near the middle is straight ahead
  var CURVE = 1.25;               // ... and just past that it turns gently, for a hand that shakes
  var SIDE_V = 620;               // units a second sideways with the wheel hard over
  var KMH = 6;                    // units a second that read as one km/h
  var UNITS_PER_M = KMH * 3.6;
  var BOOST = 0.45;               // how much faster the nitro goes
  var BURN = 0.3, REFILL = 0.035; // of the meter, a second
  var BLINK = 2.2;                // seconds nothing can hit the car after a crash
  var NEAR = 34;                  // a car passed with less room than this is a near miss
  var COIN = 25, CLOSE = 30, FUEL = 10;
  // How far to the side a thing is still picked up: generously, for a pointer that lags. A coin
  // is taken by a car well on its way over to it. A can is in view for a second or less, about
  // what a phone needs to cross one lane, so it is taken from the next lane as well.
  var REACH = 115, CAN_REACH = 170;
  var FLY = 0.2;                  // seconds a thing picked up takes to fly into the car

  // A van is wide enough that the vans of two lanes leave no line between them where a car can
  // sit and never be hit.
  var KINDS = {
    car: { w: 78, len: 140 },
    van: { w: 90, len: 184 },
    lorry: { w: 94, len: 300 }
  };
  // No red: that is the player's.
  var PAINT = ['#3d8bff', '#39c26b', '#ffc93c', '#f2f4f8', '#b56bff', '#19c3c9'];
  var ROOFS = ['#c8553d', '#8a5a44', '#5d7896', '#b9a27f'];
  var CROPS = [['#d9c25a', '#bfa740'], ['#8b6a45', '#74573a'], ['#6fae3f', '#5a9433']];

  function ease(a, b, tau, dt) { return a + (b - a) * (1 - Math.exp(-dt / tau)); }
  function laneX(i) { return ROAD_L + LANE_W * (i + 0.5); }
  function laneOf(x) { return clamp(Math.round((x - ROAD_L) / LANE_W - 0.5), 0, LANES - 1); }
  // A number in 0..1 that is always the same for the same i: for what is drawn but not played.
  function hash(i) { var s = Math.sin(i * 12.9898) * 43758.5453; return s - Math.floor(s); }

  // ---- pictures (all drawn about their own middle, pointing up the field) -----------------------

  function wheels(g, hw, hl, len) {
    g.fillStyle = '#15171c';
    g.fillRect(-hw - 4, -hl + len * 0.13, 10, 30);
    g.fillRect(hw - 6, -hl + len * 0.13, 10, 30);
    g.fillRect(-hw - 4, hl - len * 0.13 - 30, 10, 30);
    g.fillRect(hw - 6, hl - len * 0.13 - 30, 10, 30);
  }

  // One of the traffic. `turn` is the side its indicator is on (-1, 1, or 0), `lit` whether the
  // indicator is in the bright half of its blink.
  function vehicle(g, kind, paint, turn, lit) {
    var k = KINDS[kind], w = k.w, len = k.len, hw = w / 2, hl = len / 2;
    g.fillStyle = 'rgba(0,0,0,0.28)';
    PS.roundRect(g, -hw + 9, -hl + 13, w, len, 16);
    g.fill();
    wheels(g, hw, hl, len);
    if (kind === 'lorry') {
      g.fillStyle = '#e9edf2';
      PS.roundRect(g, -hw, -hl + 80, w, len - 80, 8);
      g.fill();
      g.fillStyle = paint;
      g.fillRect(-hw, -hl + 80 + (len - 80) * 0.4, w, 30);
      g.fillStyle = 'rgba(0,0,0,0.12)';
      g.fillRect(-hw + 8, -hl + 96, w - 16, 5);
      g.fillRect(-hw + 8, hl - 22, w - 16, 5);
      g.fillStyle = '#2a2e38';
      g.fillRect(-12, -hl + 66, 24, 16);                     // the coupling
      g.fillStyle = paint;
      PS.roundRect(g, -hw + 5, -hl, w - 10, 70, 12);
      g.fill();
      g.fillStyle = '#1d2a3a';
      PS.roundRect(g, -hw + 13, -hl + 10, w - 26, 22, 6);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.25)';
      PS.roundRect(g, -hw + 13, -hl + 38, w - 26, 26, 6);
      g.fill();
    } else if (kind === 'van') {
      g.fillStyle = paint;
      PS.roundRect(g, -hw, -hl, w, len, 13);
      g.fill();
      g.fillStyle = '#1d2a3a';
      PS.roundRect(g, -hw + 9, -hl + 18, w - 18, 26, 7);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.3)';
      PS.roundRect(g, -hw + 8, -hl + 54, w - 16, len - 66, 8);
      g.fill();
      g.fillStyle = 'rgba(0,0,0,0.14)';
      g.fillRect(-hw + 8, -hl + 54 + (len - 66) * 0.33, w - 16, 4);
      g.fillRect(-hw + 8, -hl + 54 + (len - 66) * 0.66, w - 16, 4);
    } else {
      g.fillStyle = paint;
      PS.roundRect(g, -hw, -hl, w, len, 20);
      g.fill();
      g.fillStyle = '#1d2a3a';
      PS.roundRect(g, -hw + 9, -hl + 30, w - 18, len - 54, 14);
      g.fill();
      g.fillStyle = paint;
      PS.roundRect(g, -hw + 11, -hl + 56, w - 22, len - 100, 9);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.28)';
      PS.roundRect(g, -hw + 11, -hl + 56, w - 22, len - 100, 9);
      g.fill();
    }
    g.fillStyle = '#fff3b0';
    g.fillRect(-hw + 8, -hl + 2, 18, 7);
    g.fillRect(hw - 26, -hl + 2, 18, 7);
    g.fillStyle = '#e02b2b';
    g.fillRect(-hw + 7, hl - 10, 20, 8);
    g.fillRect(hw - 27, hl - 10, 20, 8);
    if (turn) {
      // The lamps on its corners, and an arrow beside it that can be read from the sofa.
      g.fillStyle = lit ? '#ffb020' : '#8a5a10';
      g.fillRect(turn * hw - (turn > 0 ? 14 : 0), -hl + 2, 14, 16);
      g.fillRect(turn * hw - (turn > 0 ? 14 : 0), hl - 18, 14, 16);
      if (lit) {
        var ax = turn * (hw + 16);
        g.beginPath();
        g.moveTo(ax, -24);
        g.lineTo(ax + turn * 30, 0);
        g.lineTo(ax, 24);
        g.closePath();
        g.fillStyle = '#ffb020';
        g.fill();
        g.lineWidth = 4;
        g.strokeStyle = '#3a2500';
        g.stroke();
      }
    }
  }

  // The player's car: an open racer with a driver in it. `flame` 0..1 is the nitro burning.
  function racer(g, flame, now) {
    var hw = PW / 2, hl = PL / 2, side;
    g.fillStyle = 'rgba(0,0,0,0.3)';
    PS.roundRect(g, -hw + 9, -hl + 13, PW, PL, 18);
    g.fill();
    if (flame > 0.05) {
      for (side = -1; side <= 1; side += 2) {
        var reach = (70 + 26 * Math.sin(now * 47 + side)) * flame;
        g.beginPath();
        g.moveTo(side * 19 - 12, hl - 6);
        g.lineTo(side * 19 + 12, hl - 6);
        g.lineTo(side * 19, hl + reach);
        g.closePath();
        g.fillStyle = '#33d6ff';
        g.fill();
        g.beginPath();
        g.moveTo(side * 19 - 6, hl - 6);
        g.lineTo(side * 19 + 6, hl - 6);
        g.lineTo(side * 19, hl + reach * 0.55);
        g.closePath();
        g.fillStyle = '#fff';
        g.fill();
      }
    }
    g.fillStyle = '#15171c';
    g.fillRect(-hw - 5, -hl + 22, 14, 32);
    g.fillRect(hw - 9, -hl + 22, 14, 32);
    g.fillRect(-hw - 5, hl - 52, 14, 34);
    g.fillRect(hw - 9, hl - 52, 14, 34);
    g.fillStyle = '#ff3b3b';
    PS.roundRect(g, -hw + 12, -hl, PW - 24, 64, 20);         // the nose
    g.fill();
    PS.roundRect(g, -hw + 2, -hl + 26, PW - 4, PL - 32, 18);
    g.fill();
    g.fillStyle = '#fff';
    g.fillRect(-13, -hl + 5, 8, PL - 16);
    g.fillRect(5, -hl + 5, 8, PL - 16);
    g.fillStyle = '#1d2230';
    PS.roundRect(g, -23, -12, 46, 50, 15);                   // the cockpit
    g.fill();
    g.fillStyle = '#9fd8ff';
    PS.roundRect(g, -19, -12, 38, 10, 5);
    g.fill();
    g.fillStyle = '#ffd23c';
    g.beginPath();
    g.arc(0, 14, 13, 0, Math.PI * 2);                        // the driver's helmet
    g.fill();
    g.fillStyle = '#20232b';
    PS.roundRect(g, -hw - 5, hl - 20, PW + 10, 15, 5);       // the wing
    g.fill();
    g.fillStyle = '#ff9a9a';
    g.fillRect(-hw - 1, hl - 16, 14, 7);
    g.fillRect(hw - 13, hl - 16, 14, 7);
    g.fillStyle = '#fff3b0';
    g.fillRect(-hw + 15, -hl + 3, 12, 7);
    g.fillRect(hw - 27, -hl + 3, 12, 7);
  }

  // A star of `points` points, its notches `inner` of the way out.
  function star(g, r, points, inner) {
    g.beginPath();
    for (var i = 0; i < points * 2; i++) {
      var a = -Math.PI / 2 + i * Math.PI / points, d = i % 2 ? r * inner : r;
      if (i) g.lineTo(Math.cos(a) * d, Math.sin(a) * d); else g.moveTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    g.closePath();
  }

  function bolt(g, s) {
    g.beginPath();
    g.moveTo(6 * s, -22 * s);
    g.lineTo(-13 * s, 4 * s);
    g.lineTo(-1 * s, 4 * s);
    g.lineTo(-7 * s, 22 * s);
    g.lineTo(13 * s, -5 * s);
    g.lineTo(1 * s, -5 * s);
    g.closePath();
  }

  // A coin turns as it lies there; a can of nitro is the meter's own blue.
  function pickup(g, kind, spin) {
    if (kind === 'fuel') {
      g.fillStyle = 'rgba(51,214,255,0.25)';
      g.beginPath(); g.arc(0, 0, 50, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#0b6fb8';
      PS.roundRect(g, -27, -30, 54, 66, 10);
      g.fill();
      g.fillStyle = '#33d6ff';
      PS.roundRect(g, -21, -24, 42, 54, 7);
      g.fill();
      g.fillStyle = '#0b6fb8';
      g.fillRect(-12, -44, 24, 16);                          // its cap
      g.fillStyle = '#fff';
      bolt(g, 0.95);
      g.fill();
    } else {
      g.fillStyle = 'rgba(255,220,90,0.25)';
      g.beginPath(); g.arc(0, 0, 42, 0, Math.PI * 2); g.fill();
      g.save();
      g.scale(0.3 + 0.7 * Math.abs(Math.cos(spin)), 1);
      g.fillStyle = '#b97a00';
      g.beginPath(); g.arc(0, 0, 30, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffd23c';
      g.beginPath(); g.arc(0, 0, 25, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff6c8';
      star(g, 15, 5, 0.45);
      g.fill();
      g.restore();
    }
  }

  function tree(g, r, pine, tone) {
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.beginPath(); g.arc(r * 0.22, r * 0.3, r, 0, Math.PI * 2); g.fill();
    if (pine) {
      g.fillStyle = '#1f6b3a';
      star(g, r * 1.1, 9, 0.68);
      g.fill();
      g.fillStyle = '#2f8a4c';
      star(g, r * 0.7, 9, 0.66);
      g.fill();
      g.fillStyle = '#49a862';
      star(g, r * 0.32, 9, 0.62);
      g.fill();
    } else {
      g.fillStyle = tone ? '#2c7a33' : '#33863a';
      g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = tone ? '#48a046' : '#5cb552';
      g.beginPath(); g.arc(-r * 0.2, -r * 0.24, r * 0.62, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.beginPath(); g.arc(-r * 0.3, -r * 0.34, r * 0.3, 0, Math.PI * 2); g.fill();
    }
  }

  // What stands beside the road. `flat` picks the pass: what lies on the ground is drawn before
  // what stands up from it.
  function roadside(g, it, flat) {
    var i;
    if (it.kind === 'field') {
      if (!flat) return;
      var crop = CROPS[it.tone];
      g.fillStyle = crop[0];
      PS.roundRect(g, it.x - it.w / 2, it.y - it.h / 2, it.w, it.h, 14);
      g.fill();
      g.fillStyle = crop[1];
      for (i = 1; i < 6; i++) g.fillRect(it.x - it.w / 2 + it.w * i / 6 - 3, it.y - it.h / 2 + 12, 6, it.h - 24);
      g.lineWidth = 7;
      g.strokeStyle = '#3d7f34';
      PS.roundRect(g, it.x - it.w / 2, it.y - it.h / 2, it.w, it.h, 14);
      g.stroke();
    } else if (it.kind === 'pond') {
      if (!flat) return;
      g.fillStyle = '#d8c98f';
      g.beginPath(); g.arc(it.x, it.y, it.r + 8, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(it.x + it.r * 0.6, it.y + it.r * 0.3, it.r * 0.7 + 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#3f8fd0';
      g.beginPath(); g.arc(it.x, it.y, it.r, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(it.x + it.r * 0.6, it.y + it.r * 0.3, it.r * 0.7, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#74b8ea';
      g.beginPath(); g.arc(it.x - it.r * 0.2, it.y - it.r * 0.2, it.r * 0.45, 0, Math.PI * 2); g.fill();
    } else if (it.kind === 'house') {
      if (flat) {
        // Its drive, down to the road.
        g.fillStyle = '#cdb98a';
        if (it.side === 0) g.fillRect(it.x, it.y - 9, ROAD_L - SHOULDER - it.x, 18);
        else g.fillRect(ROAD_R + SHOULDER, it.y - 9, it.x - ROAD_R - SHOULDER, 18);
        return;
      }
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(it.x - it.w / 2 + 12, it.y - it.h / 2 + 16, it.w, it.h);
      g.fillStyle = ROOFS[it.tone];
      g.fillRect(it.x - it.w / 2, it.y - it.h / 2, it.w, it.h);
      g.fillStyle = 'rgba(0,0,0,0.2)';
      g.fillRect(it.x - it.w / 2, it.y, it.w, it.h / 2);     // the far side of the ridge, in shade
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(it.x - it.w / 2, it.y - 2, it.w, 4);
      g.fillStyle = '#6d4a3a';
      g.fillRect(it.x + it.w * 0.2, it.y - it.h * 0.36, 16, 16);
    } else if (!flat) {
      g.save();
      g.translate(it.x, it.y);
      tree(g, it.r, it.pine, it.tone);
      g.restore();
    }
  }

  function road(g, scroll, left, width, top, bottom, lanes, kerb) {
    var lane = width / lanes, y, i;
    g.fillStyle = '#ece7da';
    g.fillRect(left - kerb, top, kerb, bottom - top);
    g.fillRect(left + width, top, kerb, bottom - top);
    g.fillStyle = '#d8433b';
    var block = kerb * 1.5;
    for (y = top + (scroll % (block * 2)) - block * 2; y < bottom; y += block * 2) {
      g.fillRect(left - kerb, y, kerb, block);
      g.fillRect(left + width, y, kerb, block);
    }
    g.fillStyle = '#474c59';
    g.fillRect(left, top, width, bottom - top);
    g.fillStyle = '#f4f1de';
    var line = Math.max(3, lane * 0.055);
    g.fillRect(left + line, top, line, bottom - top);
    g.fillRect(left + width - line * 2, top, line, bottom - top);
    var dash = lane * 0.5;
    for (i = 1; i < lanes; i++) {
      for (y = top + (scroll % (dash * 2)) - dash * 2; y < bottom; y += dash * 2) {
        g.fillRect(left + lane * i - line / 2, y, line, dash);
      }
    }
  }

  // ---- a round ----------------------------------------------------------------------------------

  function play(env) {
    var rnd = env.random, sound = env.sound;
    function between(a, b) { return a + (b - a) * rnd(); }

    var V0 = env.pick(420, 480, 560), V1 = env.pick(720, 960, 1140);     // cruising: at the start, in the end
    var RAMP = env.pick(150, 120, 100);                                 // seconds from the one to the other
    var GAP0 = env.pick(620, 470, 390), GAP1 = env.pick(420, 290, 225); // road between two of the traffic
    var MAX_BLOCKED = env.pick(2, 3, 3);       // lanes that may be taken in one stretch of road
    // ... and how long that stretch is, from where the newcomer comes in. Above Easy it also
    // reaches down past the player's car, whatever comes in: there the traffic closes in so fast
    // that a shorter one let it come as a staircase across every lane, with no way through.
    var STRETCH = 620, PAST = env.pick(0, PY + 90, PY + 90);
    var SWERVE = env.pick(0.1, 0.3, 0.45);     // how readily a driver changes lane
    var LORRIES = env.pick(0.06, 0.12, 0.16);

    var t = 0, dist = 0, metres = 0, bonus = 0;
    var x = W / 2, vx = 0, tilt = 0, carY = PY - 100;
    var cruise = V0, speed = V0, pace = 1, boostF = 0, boosting = false, nitro = 0.6;
    var blink = 0, shake = 0, flash = 0;
    var spawnAcc = 0, nextGap = 320, pickNext = 1400, chain = 0, chainT = 0;
    var rumbleT = 0, purrT = 1, gear = Math.floor(V0 / KMH / 20), gearT = 0, buzzT = 0;
    var traffic = [], pickups = [], scenery = [], parts = [], floats = [];
    var caught = [];              // what was just picked up, on its way into the car
    var sceneNext = [0, 0];
    var autoLane = laneOf(x), autoAt = -1, autoFire = false;
    var endedAt = -1;             // the picture's clock when the round ended: see draw()
    var idle = 0;                 // pictures drawn since the round last moved: see draw()

    function buzz(power, always) {
      if (!always && buzzT > 0) return;
      buzzT = 0.2;
      env.buzz(power);
    }

    function say(text, colour, at) {
      if (floats.length >= 8) floats.shift();
      floats.push({ x: x, y: (at === undefined ? carY - 110 : at), text: text, colour: colour, life: 1 });
    }

    function spark(px, py, vxx, vyy, life, size, colour) {
      if (parts.length >= 120) parts.shift();
      parts.push({ x: px, y: py, vx: vxx, vy: vyy, life: life, max: life, size: size, colour: colour });
    }

    // ---- the roadside ----

    function makeScenery(side) {
      var r = rnd(), it = { side: side, tone: 0 }, d;
      if (r < 0.15) {
        it.kind = 'field';
        it.w = between(190, 280); it.h = between(240, 400);
        d = between(it.w / 2 - 40, 335 - it.w / 2);
        it.ext = it.h / 2;
        it.tone = Math.floor(rnd() * CROPS.length);
      } else if (r < 0.27) {
        it.kind = 'house';
        it.w = between(110, 145); it.h = between(92, 120);
        d = between(95, 240);
        it.ext = it.h / 2 + 16;
        it.tone = Math.floor(rnd() * ROOFS.length);
      } else if (r < 0.33) {
        it.kind = 'pond';
        it.r = between(48, 72);
        d = between(110, 230);
        it.ext = it.r * 1.3;
      } else {
        it.kind = 'tree';
        it.r = r < 0.5 ? between(18, 28) : between(34, 58);
        it.pine = rnd() < 0.3;
        it.tone = rnd() < 0.5 ? 1 : 0;
        d = between(24, 345 - it.r);
        it.ext = it.r * 1.3;
      }
      it.x = side === 0 ? d : W - d;
      it.y = -it.ext;
      it.gap = it.kind === 'tree' ? between(0, 150) : between(40, 200);
      return it;
    }

    // The field is not bare while the round counts in.
    (function () {
      for (var side = 0; side < 2; side++) {
        var y = H + 60;
        while (y > -120 && scenery.length < 40) {
          var it = makeScenery(side);
          it.y = y - it.ext;
          y -= it.ext * 2 + it.gap;
          scenery.push(it);
        }
        sceneNext[side] = -y;       // the road to go before the next thing comes in above them
      }
    })();

    // ---- traffic ----

    function inLane(c, lane) {
      var lx = laneX(lane);
      // A car that is indicating, or on its way across, takes up the lane it is going to as well.
      return Math.abs(c.x - lx) < 105 || (c.turn !== 0 && (c.turnT > 0 ? c.lane + c.turn : c.lane) === lane);
    }

    function putCar(kind, lane, y, v) {
      var k = KINDS[kind];
      var c = {
        kind: kind, w: k.w, len: k.len, lane: lane, x: laneX(lane), y: y, v: v,
        paint: PAINT[Math.floor(rnd() * PAINT.length) % PAINT.length],
        turn: 0, turnT: 0, think: between(0.1, 1.4),
        close: 999, counted: false, wrecked: false, rot: 0, spin: 0, wvx: 0, life: 0
      };
      traffic.push(c);
      return c;
    }

    function putPickup(kind, lane, y) {
      var p = { kind: kind, x: laneX(lane), y: y, spin: rnd() * 6 };
      pickups.push(p);
      return p;
    }

    // Traffic comes in above the field. Never so much of it side by side that there is no way
    // through: a stretch of road keeps lanes free.
    function spawnCar() {
      var r = rnd(), kind = r < LORRIES ? 'lorry' : (r < LORRIES + 0.22 ? 'van' : 'car');
      var k = KINDS[kind], y0 = -k.len / 2 - 240, open = [], blocked = 0, lane, i, c;
      if (traffic.length >= 18) return false;
      for (lane = 0; lane < LANES; lane++) {
        var top = false, band = false;
        for (i = 0; i < traffic.length; i++) {
          c = traffic[i];
          if (c.wrecked || !inLane(c, lane)) continue;
          if (c.y - c.len / 2 < y0 + k.len / 2 + 160) top = true;
          if (c.y < Math.max(y0 + STRETCH, PAST)) band = true;
        }
        if (band) blocked++;
        // Lorries keep to the slow side.
        if (!top && (kind !== 'lorry' || lane >= 2)) open.push({ lane: lane, band: band });
      }
      var fits = [];
      for (i = 0; i < open.length; i++) if (open[i].band || blocked < MAX_BLOCKED) fits.push(open[i].lane);
      if (!fits.length) return false;
      lane = fits[Math.floor(rnd() * fits.length) % fits.length];
      // The lanes to the left are the faster ones, as on a real road, so they close in slowest.
      var share = 0.64 - 0.035 * lane + between(-0.015, 0.015) - (kind === 'lorry' ? 0.03 : 0);
      putCar(kind, lane, y0, cruise * share);
      return true;
    }

    // Whether `c` may move over into `lane`: nobody is there, and the road around it is empty
    // enough that a car across two lanes for a moment does not shut it.
    function laneFree(c, lane) {
      var i, o, busy = 0, at;
      for (i = 0; i < traffic.length; i++) {
        o = traffic[i];
        if (o === c || o.wrecked || !inLane(o, lane)) continue;
        if (Math.abs(o.y - c.y) < (c.len + o.len) / 2 + 170) return false;
      }
      for (at = 0; at < LANES; at++) {
        for (i = 0; i < traffic.length; i++) {
          o = traffic[i];
          if (o !== c && !o.wrecked && inLane(o, at) && Math.abs(o.y - c.y) < (c.len + o.len) / 2 + 260) { busy++; break; }
        }
      }
      return busy <= LANES - 3;
    }

    function crash(c) {
      var i, away = c.x >= x ? 1 : -1;
      round.lives -= 1;
      blink = BLINK;
      pace = 0.35;
      boosting = false;
      shake = 0.55;
      flash = 0.3;
      chain = 0;
      c.wrecked = true;
      c.turn = 0;
      c.wvx = away * 260;
      c.spin = away * 2.6;
      c.v += 140;
      c.life = 1.8;
      for (i = 0; i < 24; i++) {
        var a = rnd() * Math.PI * 2, s = between(160, 620);
        spark((x + c.x) / 2, carY - PL / 2 + between(-10, 30), Math.cos(a) * s, Math.sin(a) * s - 120,
          between(0.3, 0.75), between(5, 11), i % 3 ? '#ffc93c' : '#ff7a2f');
      }
      for (i = 0; i < 6; i++) spark((x + c.x) / 2, carY - PL / 2, between(-240, 240), between(-200, 120), between(0.6, 1), between(9, 15), '#2a2e38');
      sound.noise(0.35, 0.35);
      sound.tone(140, 0.3, 'sawtooth', 0.25, 0, 45);
      buzz(1, true);
      if (round.lives <= 0) {
        round.lives = 0;
        round.over = true;
        // Nothing is updated after this, so nothing may be left shaking, flashing or burning.
        shake = 0;
        flash = 0;
        boostF = 0;
      } else {
        say('Crash!', '#ff6b5e');
      }
    }

    function updateTraffic(dt) {
      var i, j, c, o, touching = false;
      for (i = traffic.length - 1; i >= 0; i--) {
        c = traffic[i];
        c.y += (speed - c.v) * dt;
        if (c.wrecked) {
          c.x += c.wvx * dt;
          c.rot += c.spin * dt;
          c.life -= dt;
          if (c.life <= 0) traffic.splice(i, 1);
          continue;
        }
        var closing = speed - c.v;
        if (c.turn !== 0) {
          if (c.turnT > 0) {
            c.turnT -= dt;
            if (c.turnT <= 0) {
              // It thinks better of it if it would still be coming across as the player gets there.
              if (c.y + closing * 0.7 > carY - 200 || !laneFree(c, c.lane + c.turn)) c.turn = 0;
              else c.lane += c.turn;
            }
          } else {
            var tx = laneX(c.lane), step = LANE_W / 0.7 * dt;
            if (Math.abs(tx - c.x) <= step) { c.x = tx; c.turn = 0; } else c.x += tx > c.x ? step : -step;
          }
        } else {
          c.think -= dt;
          if (c.think <= 0) {
            c.think = between(1.5, 4);
            // Only where the whole move, indicator first, is over well ahead of the player.
            if (c.kind !== 'lorry' && c.y > -280 && c.y + closing * 1.5 < carY - 230 && rnd() < SWERVE) {
              var dir = rnd() < 0.5 ? -1 : 1;
              if (c.lane + dir < 0 || c.lane + dir >= LANES) dir = -dir;
              if (laneFree(c, c.lane + dir)) { c.turn = dir; c.turnT = 0.8; }
            }
          }
        }
        if (c.y - c.len / 2 > H + 380 || c.y + c.len / 2 < -900) {
          traffic.splice(i, 1);
          continue;
        }

        var dx = Math.abs(c.x - x), level = Math.abs(c.y - carY) < (PL + c.len) / 2 - 10;
        if (level && dx - (PW + c.w) / 2 < c.close) c.close = dx - (PW + c.w) / 2;
        // Two units of grace, no more: with more, a car astride a lane line is out of reach of both lanes.
        if (level && dx < (PW + c.w) / 2 - 2) {
          if (blink > 0) touching = true; else crash(c);
        } else if (!c.counted && c.y - c.len / 2 > carY + PL / 2) {
          c.counted = true;
          if (c.close < NEAR && c.close > -8 && blink <= 0 && pace > 0.9) {
            var worth = CLOSE * (boosting ? 2 : 1);
            bonus += worth;
            say('Close! +' + worth, '#7df9ff');
            sound.tone(700, 0.12, 'sine', 0.12, 0, 1100);
            buzz(0.3);
          }
        }
      }
      // A car that was driven through while the player blinked is not hit the moment that ends.
      if (touching && blink < 0.25) blink = 0.25;

      // Nobody drives into the back of the one in front.
      for (i = 0; i < traffic.length; i++) {
        c = traffic[i];
        if (c.wrecked) continue;
        for (j = 0; j < traffic.length; j++) {
          o = traffic[j];
          if (o === c || o.wrecked || o.y >= c.y || Math.abs(o.x - c.x) >= 100) continue;
          if ((c.y - c.len / 2) - (o.y + o.len / 2) < 70 && c.v > o.v) c.v = o.v;
        }
      }
    }

    function updatePickups(dt) {
      var i, p;
      pickNext -= speed * dt;
      if (pickNext <= 0 && pickups.length < 10) {
        var lane = Math.floor(rnd() * LANES) % LANES;
        if (rnd() < (nitro < 0.4 ? 0.4 : 0.2)) {
          putPickup('fuel', lane, -70);
        } else {
          // A row is laid out by the clock, not the ruler: the faster the road, the further
          // apart its coins, so that the car still has the time to get over for the last of them.
          var n = 3 + Math.floor(rnd() * 3), apart = clamp(speed * 0.22, 125, 220);
          for (i = 0; i < n; i++) putPickup('coin', lane, -60 - i * apart);
        }
        pickNext = between(1900, 3400);
      }
      for (i = pickups.length - 1; i >= 0; i--) {
        p = pickups[i];
        p.y += speed * dt;
        p.spin += dt * 4;
        if (p.y > H + 80) { pickups.splice(i, 1); continue; }
        if (Math.abs(p.x - x) < (p.kind === 'fuel' ? CAN_REACH : REACH) && Math.abs(p.y - carY) < 95) {
          pickups.splice(i, 1);
          // It was taken from some way off, so it is seen to fly in.
          if (caught.length >= 8) caught.shift();
          p.fly = FLY;
          caught.push(p);
          if (p.kind === 'fuel') {
            nitro = Math.min(1, nitro + 0.45);
            bonus += FUEL;
            say('Nitro!', '#7df9ff');
            sound.tone(330, 0.1, 'triangle', 0.2);
            sound.tone(660, 0.18, 'triangle', 0.2, 0.08);
            buzz(0.5);
          } else {
            chain = chainT > 0 ? Math.min(chain + 1, 6) : 0;
            chainT = 1.2;
            bonus += COIN;
            say('+' + COIN, '#ffd23c', carY - 110 - chain * 8);
            sound.tone(880 + chain * 70, 0.08, 'square', 0.1);
            sound.tone(1320 + chain * 70, 0.12, 'square', 0.08, 0.06);
            buzz(0.3);
          }
          for (var k = 0; k < 6; k++) {
            spark(p.x, p.y, between(-200, 200), between(-260, 60), between(0.25, 0.5), between(5, 9), p.kind === 'fuel' ? '#7df9ff' : '#ffe27a');
          }
        }
      }
      for (i = caught.length - 1; i >= 0; i--) {
        p = caught[i];
        p.fly -= dt;
        if (p.fly <= 0) { caught.splice(i, 1); continue; }
        p.x = ease(p.x, x, 0.05, dt);
        p.y = ease(p.y, carY, 0.05, dt);
        p.spin += dt * 10;
      }
    }

    function update(dt, input) {
      if (round.over) return;
      var i, side;
      idle = 0;
      t += dt;
      // Faster and busier as the round goes on; past the ramp it still creeps up, so that no
      // round is for ever.
      var ramp = clamp(t / RAMP, 0, 1), late = Math.max(0, t - RAMP);
      cruise = lerp(V0, V1, ramp) + Math.min(late * 1.2, V1 * 0.3);
      // The car rolls back to its place as the round gets going (the count in is written over it).
      carY = PY - 100 * Math.pow(Math.max(0, 1 - t / 1.2), 2);

      // The wheel: its angle is how fast the car goes sideways, not where it is.
      var steer = clamp((Number(input.x) || 0) + (Number(input.roll) || 0), -1, 1);
      var turn = Math.abs(steer) < DEAD ? 0 : (steer < 0 ? -1 : 1) * Math.pow((Math.abs(steer) - DEAD) / (1 - DEAD), CURVE);
      vx = ease(vx, turn * SIDE_V, 0.12, dt);
      x += vx * dt;
      if (x < X_MIN) { x = X_MIN; if (vx < 0) vx = 0; }
      if (x > X_MAX) { x = X_MAX; if (vx > 0) vx = 0; }
      tilt = ease(tilt, vx / SIDE_V * 0.26, 0.08, dt);
      var off = x - PW / 2 < ROAD_L - 8 || x + PW / 2 > ROAD_R + 8;

      // The nitro: it lights with some in the tank and burns until the button is let go or it is gone.
      if (boosting) {
        if (!input.fire || nitro <= 0) boosting = false;
      } else if (input.fire && (nitro > 0.2 || (input.pressed && nitro > 0.04))) {
        boosting = true;
        sound.noise(0.25, 0.1);
        sound.tone(180, 0.35, 'sawtooth', 0.1, 0, 520);
        buzz(0.4);
      }
      nitro = boosting ? Math.max(0, nitro - BURN * dt) : Math.min(1, nitro + REFILL * dt);
      boostF = ease(boostF, boosting ? 1 : 0, 0.22, dt);
      pace = ease(pace, off ? 0.68 : 1, off ? 0.25 : 0.9, dt);
      speed = cruise * pace * (1 + BOOST * boostF);
      dist += speed * dt;
      // Only road driven is scored. The kerb is where the traffic closes in slowest, so a wheel
      // held hard over would otherwise be paid as well as driving.
      if (!off) metres += speed * dt / UNITS_PER_M;

      if (off) {
        rumbleT -= dt;
        if (rumbleT <= 0) {
          rumbleT = 0.22;
          sound.noise(0.05, 0.08);
          buzz(0.25);
          shake = Math.max(shake, 0.12);
          spark(x + (x < W / 2 ? -PW / 2 : PW / 2), carY + PL / 2 - 20, between(-60, 60), between(40, 160), 0.5, between(10, 16), '#d9cfb4');
        }
      }

      // The engine is heard now and then, and at each step up in speed: higher the faster it goes.
      var kmh = speed / KMH, g2 = Math.floor(kmh / 20);
      gearT -= dt;
      if (g2 > gear && gearT <= 0) {
        gearT = 0.3;
        sound.tone(150 + g2 * 22, 0.1, 'triangle', 0.07, 0, 190 + g2 * 22);
      }
      gear = g2;
      purrT -= dt;
      if (purrT <= 0) {
        purrT = 1.6;
        sound.tone(55 + kmh * 0.45, 0.14, 'triangle', 0.05);
      }

      // More traffic the further the round has gone: it is counted out by the road driven past it.
      var closing = speed - cruise * 0.57;
      if (closing > 0) spawnAcc += closing * dt;
      if (spawnAcc >= nextGap) {
        if (spawnCar()) {
          spawnAcc = 0;
          nextGap = lerp(GAP0, GAP1, ramp) * (1 - Math.min(0.3, late / 500)) * between(0.55, 1.45);
        } else {
          spawnAcc = nextGap - 60;
        }
      }

      blink = Math.max(0, blink - dt);
      updateTraffic(dt);
      updatePickups(dt);

      for (side = 0; side < 2; side++) {
        sceneNext[side] -= speed * dt;
        if (sceneNext[side] <= 0 && scenery.length < 44) {
          var it = makeScenery(side);
          scenery.push(it);
          sceneNext[side] += it.ext * 2 + it.gap;
        }
      }
      for (i = scenery.length - 1; i >= 0; i--) {
        scenery[i].y += speed * dt;
        if (scenery[i].y - scenery[i].ext > H + 60) scenery.splice(i, 1);
      }
      for (i = parts.length - 1; i >= 0; i--) {
        var p = parts[i];
        p.life -= dt;
        if (p.life <= 0) { parts.splice(i, 1); continue; }
        p.x += p.vx * dt;
        p.y += (p.vy + speed * 0.4) * dt;
      }
      for (i = floats.length - 1; i >= 0; i--) {
        floats[i].life -= dt;
        floats[i].y -= 70 * dt;
        if (floats[i].life <= 0) floats.splice(i, 1);
      }
      shake = Math.max(0, shake - dt);
      flash = Math.max(0, flash - dt);
      chainT = Math.max(0, chainT - dt);
      buzzT = Math.max(0, buzzT - dt);

      round.score = Math.floor(metres) + bonus;
      round.x = x;
      round.y = carY;
      round.speed = speed;
      round.nitro = nitro;
      round.blink = blink;
      round.boosting = boosting;
    }

    // ---- the picture ----

    function gauge(g, now) {
      var gx = 244, gy = 470, gw = 96, gh = 362;
      g.fillStyle = 'rgba(10,16,34,0.8)';
      PS.roundRect(g, gx, gy, gw, gh, 20);
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(255,255,255,0.28)';
      g.stroke();
      var colour = boosting ? (Math.sin(now * 30) > 0 ? '#ffffff' : '#7df9ff') : (nitro < 0.2 ? '#ff6b5e' : '#33d6ff');
      g.save();
      g.translate(gx + gw / 2, gy + 38);
      g.fillStyle = colour;
      bolt(g, 1.05);
      g.fill();
      g.restore();
      var bx = gx + 28, by = gy + 74, bw = gw - 56, bh = gh - 122, full = bh * clamp(nitro, 0, 1);
      g.fillStyle = '#05080f';
      PS.roundRect(g, bx - 4, by - 4, bw + 8, bh + 8, 12);
      g.fill();
      if (full > 3) {
        g.fillStyle = colour;
        PS.roundRect(g, bx, by + bh - full, bw, full, Math.min(9, full / 2));
        g.fill();
      }
      g.fillStyle = 'rgba(255,255,255,0.5)';
      for (var i = 1; i < 4; i++) {
        g.fillRect(bx - 16, by + bh * i / 4 - 2, 10, 4);
        g.fillRect(bx + bw + 6, by + bh * i / 4 - 2, 10, 4);
      }
      g.fillStyle = '#fff';
      g.font = PS.font(22, 800);
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.fillText('NITRO', gx + gw / 2, gy + gh - 16);
    }

    function draw(g, now) {
      var i, y, c, p, after = 0;
      // The round stops dead at the last crash, but the wreck and its sparks fly on in the
      // picture, which has a clock of its own.
      if (round.over) {
        if (endedAt < 0) endedAt = now;
        after = clamp(now - endedAt, 0, 3);
      }
      // A round that is not being moved on (paused, or the phone gone) is drawn again and again as
      // it stands. From the second such picture the knock and the red of a crash are left out,
      // not held for as long as the pause lasts; they come back when the round does.
      var still = ++idle > 1;
      g.save();
      if (shake > 0 && !still) {
        // Timed by the round's clock, not the picture's.
        var amp = Math.min(shake, 0.5) * 34;
        g.translate(Math.sin(t * 71) * amp, Math.cos(t * 57) * amp);
      }

      // Grass, mown in bands that run past.
      g.fillStyle = '#4c9a3f';
      g.fillRect(-40, -40, W + 80, H + 80);
      g.fillStyle = '#449238';
      for (y = (dist % 520) - 520 - 40; y < H + 40; y += 520) g.fillRect(-40, y, W + 80, 260);
      for (i = 0; i < scenery.length; i++) roadside(g, scenery[i], true);
      for (i = 0; i < scenery.length; i++) roadside(g, scenery[i], false);

      // The shadows of clouds: nearer the eye than the ground, so they pass a little faster. One
      // path each, or where its puffs overlap would be darker.
      g.fillStyle = 'rgba(10,40,20,0.09)';
      for (i = 0; i < 3; i++) {
        var cy = ((dist * 1.3 + i * 830) % 2500) - 500, cx = i === 1 ? W - 200 : 150 + i * 50;
        g.beginPath();
        g.arc(cx - 120, cy + 30, 90, 0, Math.PI * 2);
        g.arc(cx - 20, cy, 130, 0, Math.PI * 2);
        g.arc(cx + 110, cy + 20, 100, 0, Math.PI * 2);
        g.arc(cx + 40, cy + 90, 95, 0, Math.PI * 2);
        g.fill();
      }

      road(g, dist, ROAD_L, ROAD_R - ROAD_L, -40, H + 40, LANES, SHOULDER);

      // Lamp posts, leaning over the kerb.
      for (y = (dist % 450) - 450; y < H + 60; y += 450) {
        for (i = -1; i <= 1; i += 2) {
          var lx = i < 0 ? ROAD_L - SHOULDER - 16 : ROAD_R + SHOULDER + 16;
          g.fillStyle = 'rgba(0,0,0,0.25)';
          g.fillRect(i < 0 ? lx : lx - 44, y + 12, 52, 7);
          g.fillStyle = '#c9ced8';
          g.fillRect(i < 0 ? lx : lx - 44, y - 4, 44, 8);
          g.fillStyle = '#5a6272';
          g.beginPath(); g.arc(lx, y, 10, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#fff3b0';
          g.beginPath(); g.arc(lx - i * 44, y, 11, 0, Math.PI * 2); g.fill();
        }
      }

      for (i = 0; i < pickups.length; i++) {
        p = pickups[i];
        g.save();
        g.translate(p.x, p.y);
        pickup(g, p.kind, p.spin);
        g.restore();
      }

      for (i = 0; i < traffic.length; i++) {
        c = traffic[i];
        if (c.wrecked && c.life - after <= 0) continue;
        g.save();
        if (c.wrecked) {
          g.translate(c.x + c.wvx * after, c.y + (speed - c.v) * after);
          g.rotate(c.rot + c.spin * after);
          g.globalAlpha = clamp((c.life - after) / 0.6, 0, 1);
        } else {
          g.translate(c.x, c.y);
        }
        vehicle(g, c.kind, c.paint, c.turn, Math.floor(t * 5) % 2 === 0);
        g.restore();
      }
      g.globalAlpha = 1;

      // The player's car: blinking while nothing can hit it, but never gone, so it can be steered.
      g.save();
      g.translate(x, carY);
      g.rotate(tilt);
      if (blink > 0 && !round.over && Math.floor(t * 10) % 2) g.globalAlpha = 0.3;
      racer(g, boostF, now);
      g.restore();
      g.globalAlpha = 1;

      for (i = 0; i < caught.length; i++) {
        p = caught[i];
        if (p.fly - after <= 0) continue;
        var left = p.fly / FLY;
        g.save();
        g.translate(p.x, p.y);
        g.scale(0.4 + 0.6 * left, 0.4 + 0.6 * left);
        g.globalAlpha = clamp(left * 2, 0, 1);
        pickup(g, p.kind, p.spin);
        g.restore();
      }
      g.globalAlpha = 1;

      for (i = 0; i < parts.length; i++) {
        p = parts[i];
        if (p.life - after <= 0) continue;
        g.globalAlpha = clamp((p.life - after) / p.max * 1.5, 0, 1);
        g.fillStyle = p.colour;
        g.fillRect(p.x + p.vx * after - p.size / 2, p.y + p.vy * after - p.size / 2, p.size, p.size);
      }
      g.globalAlpha = 1;

      // The air rushing past while the nitro burns.
      if (boostF > 0.05) {
        g.fillStyle = '#fff';
        g.globalAlpha = 0.5 * boostF;
        for (i = 0; i < 14; i++) {
          var sx = hash(i + 1) * W, len = 130 + hash(i + 31) * 150;
          var sy = ((dist * (1.5 + hash(i + 61)) + hash(i + 91) * 1400) % (H + 400)) - 300;
          g.fillRect(sx, sy, 5, len);
        }
        g.globalAlpha = 1;
      }

      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = PS.font(46, 800);
      g.lineJoin = 'round';
      for (i = 0; i < floats.length; i++) {
        var f = floats[i];
        if (f.life - after <= 0) continue;
        g.globalAlpha = clamp((f.life - after) * 2.5, 0, 1);
        g.lineWidth = 9;
        g.strokeStyle = 'rgba(8,12,28,0.85)';
        g.strokeText(f.text, f.x, f.y);
        g.fillStyle = f.colour;
        g.fillText(f.text, f.x, f.y);
      }
      g.globalAlpha = 1;

      gauge(g, now);

      if (flash > 0 && !still) {
        g.fillStyle = 'rgba(255,60,40,' + (flash * 1.1).toFixed(3) + ')';
        g.fillRect(-40, -40, W + 80, H + 80);
      }
      g.restore();
    }

    // ---- a player of its own ----

    // Picks the lane with the longest clear run that can be got to, liking what lies in it to be
    // collected, and looks again only a few times a second, as a person does.
    function think() {
      var cur = laneOf(x), clear = [], beside = [], i, j, k, c;
      var front = carY - PL / 2, near = 170 + speed * 0.24;
      for (i = 0; i < LANES; i++) { clear.push(1200); beside.push(false); }
      for (k = 0; k < traffic.length; k++) {
        c = traffic[k];
        if (c.wrecked) continue;
        var gap = front - (c.y + c.len / 2);
        if (gap < -(PL + c.len) - 40) continue;              // it is behind already
        for (i = 0; i < LANES; i++) {
          if (!inLane(c, i)) continue;
          if (gap < 70) beside[i] = true;
          if (gap < clear[i]) clear[i] = Math.max(gap, 0);
        }
      }
      var best = cur, bestScore = -1e9;
      for (i = 0; i < LANES; i++) {
        var s = Math.min(clear[i], 900) - 60 * Math.abs(i - cur) + (i === autoLane ? 50 : 0);
        if (clear[i] < near) s -= 500;
        for (k = 0; k < pickups.length; k++) {
          var p = pickups[k];
          if (laneOf(p.x) === i && p.y < carY - 40 && p.y > carY - 700) s += p.kind === 'fuel' ? (nitro < 0.7 ? 220 : 40) : 45;
        }
        // The lanes on the way there have to be clear as well.
        for (j = cur; j !== i;) {
          j += i > cur ? 1 : -1;
          if (beside[j] || clear[j] < 150 * Math.abs(j - cur)) { s -= 1e6; break; }
        }
        if (s > bestScore) { bestScore = s; best = i; }
      }
      autoLane = best;
      autoFire = blink <= 0 && clear[cur] > 720 && Math.abs(laneX(best) - x) < 50 && nitro > (boosting ? 0.03 : 0.4);
    }

    function auto() {
      if (t - autoAt > 0.15 || t < autoAt) {
        autoAt = t;
        think();
      }
      var e = laneX(autoLane) - x, out = 0;
      if (Math.abs(e) > 10) out = (e < 0 ? -1 : 1) * (DEAD + (1 - DEAD) * Math.pow(clamp(Math.abs(e) / 120, 0, 1), 1 / CURVE));
      // A hand is never quite still: the wobble stays inside the wheel's dead middle.
      return { px: clamp(W / 2 + out * W / 2 + 26 * Math.sin(t * 3.1), 0, W), py: 520 + 30 * Math.sin(t * 1.7), fire: autoFire };
    }

    var round = {
      score: 0, lives: env.pick(4, 3, 3), over: false,
      update: update,
      draw: draw,
      status: function () { return Math.round(speed / KMH) + ' km/h'; },
      auto: auto,
      // How the drive stands, for auto() and the tests: where the car is, how fast it goes, what
      // is in the tank, what is on the road; and a way to put something on it.
      x: x, y: carY, speed: speed, nitro: nitro, blink: 0, boosting: false,
      traffic: traffic, pickups: pickups,
      putCar: putCar, putPickup: putPickup
    };
    return round;
  }

  // ---- the card -----------------------------------------------------------------------------------

  function art(g, w, h, t) {
    var i, y, rw = w * 0.7, rl = (w - rw) / 2, lane = rw / 3, k = lane / LANE_W * 0.92;
    g.fillStyle = '#4c9a3f';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#449238';
    for (y = ((t * 150) % 120) - 120; y < h; y += 120) g.fillRect(0, y, w, 60);
    road(g, t * 150, rl, rw, 0, h, 3, 10);
    for (i = 0; i < 4; i++) {
      g.save();
      g.translate(i % 2 ? w - 26 - (i - 1) * 6 : 24 + i * 5, ((i * 83 + t * 150) % (h + 90)) - 45);
      tree(g, 17 + (i % 3) * 3, i === 2, i % 2);
      g.restore();
    }
    g.save();
    g.translate(rl + lane * 0.5, ((t * 34) % (h + 160)) - 80);
    g.scale(k, k);
    vehicle(g, 'car', PAINT[0], 0, false);
    g.restore();
    g.save();
    g.translate(rl + lane * 2.5, ((t * 26 + 120) % (h + 200)) - 100);
    g.scale(k, k);
    vehicle(g, 'van', PAINT[2], -1, Math.floor(t * 3) % 2 === 0);
    g.restore();
    g.save();
    g.translate(rl + lane * 1.5 + Math.sin(t * 1.3) * lane * 0.22, h - 50);
    g.rotate(Math.cos(t * 1.3) * 0.12);
    g.scale(k, k);
    racer(g, 0.7, t);
    g.restore();
  }

  PS.registerGame({
    id: 'road-racer',
    title: 'Road Racer',
    blurb: 'Weave through the traffic and hit the nitro on the open road.',
    controls: 'Twist or turn the phone to steer, like a wheel. Hold BOOST for nitro',
    keys: 'The mouse steers: left or right of the middle. Hold Space for nitro',
    action: 'Boost',
    art: art,
    duo: 'split',
    play: play
  });
})(typeof window !== 'undefined' ? window : globalThis);
