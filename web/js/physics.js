// Ball flight, bounces, and the shot solvers.
//
// World frame (metres): x to the player's right, y up, z towards the player. The table is centred
// on the origin with the net on z = 0; the player stands at +z, the bot at -z.
//
// Solvers work in the "hitter frame", where the hitter is at +z and hits towards -z. For the
// player that is the world frame; for the bot it is the world turned half a turn (PS.flip).
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var clamp = PS.clamp, lerp = PS.lerp;

  var TABLE = PS.TABLE = { L: 2.74, W: 1.525, H: 0.76, NET_H: 0.1525, NET_OVER: 0.1525 };
  var R = PS.BALL_R = 0.02;
  var G = PS.G = 9.81;
  var SPIN_ACC = 3.5;        // extra downward acceleration at full topspin (negative spin floats)
  var RESTITUTION = 0.9;
  PS.STEP = 1 / 240;

  // Holding the phone still, the paddle sits near PADDLE_REST, shifted a little the way the top
  // of the phone points (as if on a short forearm about ARM_PIVOT). Everything quicker than that
  // comes from the phone's own movement.
  PS.ARM_PIVOT = [0, TABLE.H + 0.20, TABLE.L / 2 + 0.50];
  PS.PADDLE_REST = [0, TABLE.H + 0.20, TABLE.L / 2 + 0.25];   // the pivot less the default reachZ

  // How the phone drives the paddle, and the pointer. The phone app has a Settings screen for these (its sliders
  // are described by ../tuning.json, which must list the same keys and values), and any of them
  // can also be set from the address, e.g. ?tune=translation:2,feed:0. These are what everything starts
  // from; each player's own are on top of them, in their controller's `tuning` (shell.js).
  PS.TUNING = {
    translation: 1.6,     // gain on the phone's own (accelerometer-sensed) movement
    offsetMemory: 0.8,    // seconds over which summed velocity is trusted as movement
    velocityMemory: 0.5,  // seconds over which summed acceleration is trusted as velocity
    smoothing: 0.02,      // seconds; takes sensor jitter out of the drawn paddle
    reachX: 0.3,          // metres from the pivot to the blade when the phone points sideways
    reachY: 0.2,          // ... straight up or down
    reachZ: 0.25,         // ... or straight at the screen
    overlap: 0.5,         // share of a turn's sweep taken to be in that movement already
    hitRadius: 0.24,      // metres from the middle of the blade within which the ball is met
    powerSpeed: 3.0,      // paddle speed (m/s) that gives a full-power shot
    serveSpeed: 0.9,      // m/s of the flick that tosses the ball, and of a stroke driven at it
    feed: 1.0,            // scales how much the bot plays the ball to where the paddle is held
    pointer: 1.0,         // the menu and the arcade games: how far a turn of the phone moves the pointer
    bowl: 1.0,            // Bowling: scales how hard a swing has to be to roll the ball (lower: softer)
    jog: 1.0,             // Splash Run: scales how hard a jog on the spot has to be to run (lower: softer)
    lean: 20,             // Splash Run: degrees of lean that dodge at full speed in a boss fight
    shake: 1.0            // Splash Run: scales how hard a shake has to be to squirt (lower: softer)
  };

  // Sets one of them, there or in `tuning`, if it is one and the value is a sane number. Returns whether it did.
  PS.tune = function (key, value, tuning) {
    if (!Object.prototype.hasOwnProperty.call(PS.TUNING, key)) return false;
    if (typeof value !== 'number' || !isFinite(value) || value < 0 || value > 50) return false;
    (tuning || PS.TUNING)[key] = value;
    return true;
  };

  // Where the ball waits to be served: just in front of where the player holds the paddle.
  PS.serveSpot = function (home) {
    return [clamp(home[0], -0.5, 0.5), clamp(home[1] + 0.03, TABLE.H + 0.2, TABLE.H + 0.45),
      clamp(home[2] - 0.25, TABLE.L / 2 - 0.15, TABLE.L / 2 + 0.6)];
  };

  // Speed comes from timeScale, so the arcs stay those of a real ball at every level. `feed` is
  // how far the bot plays the ball to the player's paddle (1) rather than away from it (0).
  PS.LEVELS = {
    easy: {
      label: 'Easy', timeScale: 0.72, paddleSpeed: 1.1, reaction: 0.28, reach: 0.20, whiff: 0.15,
      spread: 0.30, sigma: 0.14, tSlow: 0.66, tFast: 0.58, netErr: 0.10, feed: 0.9
    },
    normal: {
      label: 'Normal', timeScale: 0.86, paddleSpeed: 1.45, reaction: 0.20, reach: 0.22, whiff: 0.12,
      spread: 0.46, sigma: 0.12, tSlow: 0.62, tFast: 0.50, netErr: 0.07, feed: 0.6
    },
    hard: {
      label: 'Hard', timeScale: 1.0, paddleSpeed: 2.0, reaction: 0.14, reach: 0.25, whiff: 0.07,
      spread: 0.58, sigma: 0.08, tSlow: 0.58, tFast: 0.44, netErr: 0.04, feed: 0.3
    }
  };
  PS.LEVEL_ORDER = ['easy', 'normal', 'hard'];

  function accelY(spin) { return -(G + SPIN_ACC * spin); }

  function Ball() {
    this.p = [0, TABLE.H + 0.3, 0];
    this.v = [0, 0, 0];
    this.spin = 0;          // -1 backspin .. +1 topspin, relative to the direction of travel
    this.floored = false;
  }
  Ball.prototype.clone = function () {
    var b = new Ball();
    b.p = this.p.slice(); b.v = this.v.slice(); b.spin = this.spin; b.floored = this.floored;
    return b;
  };
  PS.Ball = Ball;

  // Advances the ball by dt and appends what it touched to `events`:
  //   {type:'bounce', side:'player'|'ai', x, z, soft}, {type:'net', x, y}, {type:'floor', x, z}
  PS.stepBall = function (ball, dt, events) {
    var p = ball.p, v = ball.v;
    var ay = accelY(ball.spin);
    var x0 = p[0], y0 = p[1], z0 = p[2];
    var x1 = x0 + v[0] * dt;
    var y1 = y0 + v[1] * dt + 0.5 * ay * dt * dt;
    var z1 = z0 + v[2] * dt;
    var vy1 = v[1] + ay * dt;

    if (z0 !== z1 && (z0 > 0) !== (z1 > 0)) {
      var f = z0 / (z0 - z1);
      var yn = y0 + (y1 - y0) * f;
      var xn = x0 + (x1 - x0) * f;
      if (yn - R < TABLE.H + TABLE.NET_H && yn + R > TABLE.H &&
          Math.abs(xn) < TABLE.W / 2 + TABLE.NET_OVER) {
        // Caught by the net: it drops back on the side it came from.
        p[0] = xn; p[1] = yn; p[2] = (z0 > 0 ? 1 : -1) * (R + 0.004);
        v[0] *= 0.3; v[1] = Math.min(vy1, 0) * 0.3; v[2] *= -0.12;
        ball.spin = 0;
        events.push({ type: 'net', x: xn, y: yn });
        return;
      }
    }

    if (vy1 < 0 && y0 - R >= TABLE.H - 1e-6 && y1 - R < TABLE.H) {
      var fb = (y0 - R - TABLE.H) / (y0 - y1);
      var xb = x0 + (x1 - x0) * fb, zb = z0 + (z1 - z0) * fb;
      if (Math.abs(xb) <= TABLE.W / 2 + R && Math.abs(zb) <= TABLE.L / 2 + R) {
        var up = -vy1 * RESTITUTION;
        var soft = up < 0.3;
        var kick = 0.97 * (1 + 0.18 * ball.spin);   // topspin shoots forward, backspin checks
        v[0] *= kick; v[2] *= kick;
        ball.spin *= 0.4;
        y1 = TABLE.H + R;
        vy1 = soft ? 0 : up;
        events.push({ type: 'bounce', side: zb > 0 ? 'player' : 'ai', x: xb, z: zb, soft: soft });
      }
    }

    if (y1 - R < 0) {
      y1 = R;
      vy1 = -vy1 * 0.5;
      if (vy1 < 0.4) vy1 = 0;
      v[0] *= 0.85; v[2] *= 0.85;
      if (!ball.floored) {
        ball.floored = true;
        events.push({ type: 'floor', x: x1, z: z1 });
      }
    }

    p[0] = x1; p[1] = y1; p[2] = z1;
    v[1] = vy1;
  };

  // Runs a copy of the ball forward. Returns the first state for which stop(ball, bounces) is
  // true, or null if the ball reaches the floor (or maxT passes) first.
  PS.predict = function (ball, maxT, stop) {
    var b = ball.clone(), ev = [], bounces = [], t = 0, i;
    while (t < maxT) {
      ev.length = 0;
      PS.stepBall(b, PS.STEP, ev);
      t += PS.STEP;
      for (i = 0; i < ev.length; i++) {
        if (ev[i].type === 'bounce') bounces.push(ev[i]);
        else if (ev[i].type === 'floor') return null;
      }
      if (stop(b, bounces)) return { p: b.p.slice(), v: b.v.slice(), t: t, bounces: bounces };
    }
    return null;
  };

  // Half a turn about the vertical axis: converts positions and velocities between the world
  // frame and the bot's hitter frame (it is its own inverse).
  PS.flip = function (a) { return [-a[0], a[1], -a[2]]; };

  // Velocity that carries the ball from p0 to land on the table at (tx, tz) after T seconds.
  PS.solveShot = function (p0, tx, tz, T, spin) {
    var ay = accelY(spin);
    return [(tx - p0[0]) / T, (TABLE.H + R - p0[1] - 0.5 * ay * T * T) / T, (tz - p0[2]) / T];
  };

  // How far the underside of the ball is above the net tape as it crosses z = 0 (hitter frame).
  // Negative means it hits the net.
  PS.netClearance = function (p0, v, spin) {
    if (v[2] >= 0 || p0[2] <= 0) return Infinity;
    var t = -p0[2] / v[2];
    return p0[1] + v[1] * t + 0.5 * accelY(spin) * t * t - R - (TABLE.H + TABLE.NET_H);
  };

  var NEUTRAL_ELEV = 0.40;   // paddle face within +-23 degrees of vertical plays a clean shot
  var WILD_YAW = 1.05;       // radians (60 degrees) the face may be turned aside before a shot goes wide
  var AIM_GAIN = 0.55;       // fraction of the face's sideways angle that becomes ball direction

  // The player's return (hitter frame == world frame).
  //   swing.power 0..1, swing.yaw: face angle to the right (rad), swing.elev: face tilt upward
  //   (rad), swing.brush: -1 chop .. +1 upward brush.
  // Timing shows up through yaw (the face sweeps round during the swing). A face that is too open
  // sends the ball long; too closed sends it into the net. To the side it is more forgiving: a wrist
  // turns a phone a long way in a swing, so a shot that would go wide is brought back to the edge of
  // the table, unless the face was turned well away (WILD_YAW).
  // With swing.towards (a point beyond the far end), a shot that would land goes that much more its way:
  // swing.assist, 0..1. One that goes long, wide or into the net still does.
  PS.playerShot = function (p0, swing) {
    var power = clamp(swing.power, 0, 1);
    var T = lerp(0.66, 0.36, power);
    var depth = lerp(0.55, 1.05, power);             // metres beyond the net
    var e = clamp(swing.elev, -1.4, 1.4);
    var over = Math.abs(e) > NEUTRAL_ELEV ? e - (e > 0 ? NEUTRAL_ELEV : -NEUTRAL_ELEV) : 0;
    if (over > 0) { depth += over * 1.2; T += over * 0.35; }
    else if (over < 0) { depth += over * 1.6; }
    depth = Math.max(depth, -0.5);
    var spin = clamp(swing.brush || 0, -1, 1) * 0.7;
    var aim = clamp(swing.yaw * AIM_GAIN, -0.7, 0.7);
    var tz = -depth;
    var tx = p0[0] * 0.35 + Math.tan(aim) * (p0[2] - tz);
    var edge = TABLE.W / 2 - 0.12 + Math.max(0, Math.abs(swing.yaw) - WILD_YAW) * 1.5;
    tx = clamp(tx, -edge, edge);
    if (swing.towards && over === 0 && Math.abs(swing.yaw) <= WILD_YAW) {
      tx = lerp(tx, through(p0, swing.towards, tz), swing.assist);
    }
    var v = PS.solveShot(p0, tx, tz, T, spin);
    if (over === 0) {
      // A clean face always clears the net: add loft rather than punish a low contact point.
      for (var i = 0; i < 15 && PS.netClearance(p0, v, spin) < 0.04; i++) {
        T += 0.02;
        v = PS.solveShot(p0, tx, tz, T, spin);
      }
    }
    return { v: v, spin: spin, tx: tx, tz: tz, T: T };
  };

  // The bot's serve (hitter frame): one bounce on the server's half, then over the net. (The
  // player's is playerServe.)
  PS.solveServe = function (p0, power, aim) {
    var z1 = 0.62;
    var T1 = lerp(0.30, 0.23, clamp(power, 0, 1));
    var vz = (z1 - p0[2]) / T1;
    var vy = (TABLE.H + R - p0[1] + 0.5 * G * T1 * T1) / T1;
    return [Math.tan(clamp(aim, -0.22, 0.22)) * -vz, vy, vz];
  };

  // Where to land at the depth tz, on the table, for the ball to go on to the point P.
  function through(p0, P, tz) {
    return clamp(p0[0] + (P[0] - p0[0]) * (tz - p0[2]) / (P[2] - p0[2]), -TABLE.W / 2 + 0.12, TABLE.W / 2 - 0.12);
  }

  // The face's yaw that serves the ball straight at the point P (hitter frame).
  PS.yawTowards = function (p0, P) { return P ? Math.atan2(P[0] - p0[0], p0[2] - P[2]) / AIM_GAIN : 0; };

  // True if a serve from p0 that first bounces z1 from the net after T1 seconds, going vz towards
  // the net and `side` times that to the right, then clears the net and comes down on the other
  // half, each with a little to spare. (The bounce is the one in stepBall, for a ball without spin.)
  function serveIsGood(p0, z1, T1, vz, side) {
    var up = RESTITUTION * ((p0[1] - TABLE.H - R) / T1 + 0.5 * G * T1), on = 0.97 * vz;
    var net = z1 / on, z2 = z1 - on * 2 * up / G, wide = TABLE.W / 2 - 0.06;
    return up * net - 0.5 * G * net * net > TABLE.NET_H + 0.04 && z2 < -0.14 && z2 > -(TABLE.L / 2 - 0.14) &&
      Math.abs(p0[0] + side * (p0[2] - z1)) < wide && Math.abs(p0[0] + side * (p0[2] - z2)) < wide;
  }

  // The player's serve (hitter frame == world frame): as fast as the same stroke would send a ball
  // in a rally, but down onto the player's own half first and from there over the net, as a serve
  // has to go. Where it bounces and how steeply is worked out for the player. A fast one bounces
  // near the player's end of the table, or it would not come up over the net; from low down there
  // may be none that fast, and then it is the legal serve nearest to it in speed. Nor is there from
  // the side with the face looking outwards, so there the serve is aimed straighter, as far as the
  // speed that wins is worth it. And it goes down from the paddle, not up in a loop, if it can.
  PS.playerServe = function (p0, power, yaw) {
    var speed = lerp(3.0, 6.2, clamp(power, 0, 1));           // towards the net, m/s
    var aim = Math.tan(clamp(yaw * AIM_GAIN, -0.22, 0.22));
    var straighter, side, z1, vz, vy, T1, off, best = null, bestOff = Infinity;
    for (straighter = 1; straighter >= 0; straighter -= 0.25) {
      side = aim * straighter;
      for (z1 = 0.2; z1 < Math.min(TABLE.L / 2 - 0.05, p0[2] - 0.05); z1 += 0.04) {
        for (vz = 1.6; vz < 7; vz += 0.1) {
          T1 = (p0[2] - z1) / vz;
          vy = (TABLE.H + R - p0[1] + 0.5 * G * T1 * T1) / T1;
          off = Math.abs(vz - speed) + 1.5 * (1 - straighter) + 2 * Math.max(0, vy);
          if (off < bestOff && serveIsGood(p0, z1, T1, vz, side)) {
            best = [side * vz, vy, -vz];
            bestOff = off;
          }
        }
      }
    }
    return best || PS.solveServe(p0, power, 0);
  };

  function gauss(rng) { return (rng() + rng() + rng() - 1.5) * 2; }
  PS.gauss = gauss;

  function clearNet(p0, tx, tz, T, spin) {
    var v = PS.solveShot(p0, tx, tz, T, spin);
    for (var i = 0; i < 15 && PS.netClearance(p0, v, spin) < 0.03; i++) {
      T += 0.03;
      v = PS.solveShot(p0, tx, tz, T, spin);
    }
    return v;
  }

  // The landing spot and flight time (hitter frame) whose shot from p0 comes through nearest to
  // the point P held by the opponent beyond the far end of the table.
  function shotThrough(p0, P, level, spin) {
    var best = null, depths = [0.55, 0.7, 0.85, 1.0, 1.1, 1.2], i, j;
    for (i = 0; i < depths.length; i++) {
      for (j = 0; j <= 2; j++) {
        var tz = -depths[i], T = lerp(level.tSlow, level.tFast, j / 2);
        var tx = through(p0, P, tz);
        var ball = new Ball();
        ball.p = p0.slice(); ball.v = clearNet(p0, tx, tz, T, spin); ball.spin = spin;
        var at = PS.predict(ball, 2.5, function (b) { return b.p[2] <= P[2]; });
        var miss = at ? Math.abs(at.p[1] - P[1]) + Math.abs(at.p[0] - P[0]) : Infinity;
        if (!best || miss < best.miss) best = { tx: tx, tz: tz, T: T, miss: miss };
      }
    }
    return best;
  }
  function feedOf(level, towards, tuning) {
    return towards ? clamp((level.feed || 0) * (tuning || PS.TUNING).feed, 0, 1) : 0;
  }

  // The bot's return, given where it meets the ball (world frame in, world frame out). With
  // `towards` (world frame: where the player holds the paddle) the shot is played to that point
  // as far as the level's `feed` and that player's say, and placed freely for the rest.
  PS.aiShot = function (p0World, level, rng, towards, tuning) {
    var p0 = PS.flip(p0World);
    var tx = (rng() * 2 - 1) * level.spread + gauss(rng) * level.sigma;
    var tz = -(lerp(0.55, 1.05, rng()) + gauss(rng) * level.sigma * 1.3);
    var T = lerp(level.tSlow, level.tFast, rng());
    var spin = (rng() - 0.35) * 0.7;
    var feed = feedOf(level, towards, tuning);
    if (feed > 0) {
      spin *= 1 - feed;
      var to = shotThrough(p0, PS.flip(towards), level, spin);
      tx = lerp(tx, to.tx, feed); tz = lerp(tz, to.tz, feed); T = lerp(T, to.T, feed);
    }
    var v = clearNet(p0, tx, tz, T, spin);
    if (rng() < level.netErr) {
      // An unforced error: pull the shot down into the net.
      var tNet = -p0[2] / v[2];
      v[1] -= (PS.netClearance(p0, v, spin) + 0.06) / tNet;
    }
    return { v: PS.flip(v), spin: spin };
  };

  PS.aiServe = function (p0World, rng, level, towards, tuning) {
    var p0 = PS.flip(p0World);
    var aim = (rng() * 2 - 1) * 0.18, power = lerp(0.2, 0.8, rng());
    var feed = feedOf(level || {}, towards, tuning);
    if (feed > 0) {
      var P = PS.flip(towards);
      aim = lerp(aim, Math.atan2(P[0] - p0[0], p0[2] - P[2]), feed);
      power = lerp(power, 0.3, feed);
    }
    return { v: PS.flip(PS.solveServe(p0, power, aim)), spin: 0 };
  };
})(typeof window !== 'undefined' ? window : globalThis);
