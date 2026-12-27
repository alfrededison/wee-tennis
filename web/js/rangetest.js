// Range test: shows the player a handful of spots, one after another, to take the paddle to, and
// says at the end which of them it got to. It is how a player finds out whether the paddle goes
// where they expect it to, with or without a calibration, before a match depends on it.
//
// Two times are kept of each spot. How long until the paddle was held on it is what the test asks
// for, but a match never asks for that: there the paddle has only to be near enough to the ball
// to meet it. So the test also notes how long it took to come that near the spot.
//
// The spots are picked at random, but only among those the paddle can be held at: each is where
// the paddle settles for some way of turning the phone that lies between the ready position and
// one or two of the player's reaches (`tip` keeps that way of turning it). The reaches take turns,
// so that a test goes forward and up as often as to the sides.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var v3 = PS.v3, clamp = PS.clamp;
  var REST = PS.PADDLE_REST;

  var TARGETS = 8;
  var NEAR = 0.13;                // metres from the spot within which the paddle is on it
  var HOLD = 0.5;                 // seconds it has to stay there: a swing passing through is not it
  var GIVE_UP = 8;                // seconds after which a spot is given up on
  var APART = 0.3;                // metres a spot is, if it can be, from ready and from the paddle:
                                  // beyond the hit zone, so that it is not near enough from the start
  var TRIES = 40;
  var FIXED = [0, 0.4, 0.7, 1];   // how far along a reach the spots are that are fallen back on

  // Without a calibration the paddle follows the tilt alone: ready is the phone pointing at the
  // screen, and its reaches are the top edge turned fully left, right and up.
  var PLAIN_READY = [0, 0, -1];
  var PLAIN_WAYS = [[-1, 0, 1], [1, 0, 1], [0, 1, 1]];

  // `cal`: the calibration in use (PS.readCalibration), or null. `rng`: 0..1, for tests.
  // `paddle`: where the paddle is as the test begins, if known.
  function RangeTest(cal, rng, paddle, tuning) {
    var i;
    this.tuning = tuning || PS.TUNING;
    this.cal = cal || null;
    this.rng = rng || Math.random;
    this._ready = cal ? cal.c : PLAIN_READY;
    // One for each reach: how the tip moves from ready (d), which line of the calibration it is
    // on, how much of the way there belongs to a nearer reach on that line (from), and how many
    // spots have been picked for it (used).
    this._ways = [];
    var add = function (ways, d, line, from) { ways.push({ d: d, line: line, from: from, used: 0 }); };
    if (cal) {
      for (i = 0; i < cal.lines.length; i++) {
        var line = cal.lines[i], stops = line.stops, k;
        for (k = 0; k < stops.length; k++) {
          add(this._ways, v3.scale(line.d, stops[k].at), i, k > 0 ? stops[k - 1].at / stops[k].at : 0);
        }
      }
    } else {
      for (i = 0; i < PLAIN_WAYS.length; i++) add(this._ways, PLAIN_WAYS[i], i, 0);
    }
    this.total = this._ways.length ? TARGETS : 0;   // a calibration of no reaches has nothing to test
    this.index = 0;                 // the spot being waited for (0..)
    // per spot done with: {at, reached, took (s), near (s until close enough to meet a ball
    // there, or null if never), nearest (m)}
    this.results = [];
    this.target = null;             // where the paddle is to go
    this.tip = null;                // ... and a way of turning the phone that takes it there
    this._next(paddle || REST);
  }

  // Where the paddle settles for a phone turned so that its top edge points along `tip`.
  RangeTest.prototype._spot = function (tip) {
    return PS.keepInReach((this.cal ? PS.settleSpot(this.cal, tip) : PS.armPosition(tip, this.tuning)).slice());
  };

  // The spot for a phone turned `far` of the way along reach i, with `share` of that along reach j
  // instead; null if those cancel out, leaving no way of turning the phone. `from` is how far
  // that is from where the paddle is now, and `gap` the lesser of that and how far from ready.
  RangeTest.prototype._mix = function (i, j, far, share, paddle) {
    var ways = this._ways;
    var tip = v3.add(this._ready, v3.add(v3.scale(ways[i].d, far * (1 - share)), v3.scale(ways[j].d, far * share)));
    var n = v3.len(tip);
    if (n < 0.2) return null;
    tip = v3.scale(tip, 1 / n);
    var at = this._spot(tip), from = v3.len(v3.sub(at, paddle));
    return { way: ways[i], at: at, tip: tip, from: from, gap: Math.min(from, v3.len(v3.sub(at, REST))) };
  };

  // Picks the next spot: one the paddle, which is at `paddle` now, has to go to.
  RangeTest.prototype._next = function (paddle) {
    this.hold = 0;                  // seconds the paddle has now been on the spot
    this.waited = 0;                // seconds spent on this spot
    this.nearest = Infinity;        // the nearest the paddle has come to it
    this.near = null;               // seconds it took to come within the hit zone of it
    if (this.done()) { this.target = null; this.tip = null; return; }
    var ways = this._ways, rng = this.rng;
    var best = null, tries, i, j, k, pick;
    var least = Infinity, turn = [], far, share;
    for (i = 0; i < ways.length; i++) least = Math.min(least, ways[i].used);
    for (i = 0; i < ways.length; i++) if (ways[i].used === least) turn.push(i);
    for (tries = 0; tries < TRIES && !(best && best.gap >= APART); tries++) {
      // Most of the way along a reach whose turn it is, with up to half as much of another mixed
      // in. (Less for a reach that lies beyond a nearer one: diluted, it would be the nearer one.)
      i = turn[Math.min(turn.length - 1, Math.floor(rng() * turn.length))];
      j = Math.min(ways.length - 1, Math.floor(rng() * ways.length));
      far = PS.lerp(ways[i].from, 1, 0.7 + 0.3 * rng());
      share = ways[i].line === ways[j].line ? 0 : 0.33 * (1 - ways[i].from) * rng();
      pick = this._mix(i, j, far, share, paddle);
      if (pick && (!best || pick.gap > best.gap)) best = pick;
    }
    if (!best || best.gap < APART) {
      // Reaches so few or so alike (a calibration with one line to it) that nothing far enough
      // along them is clear of the paddle, and a spot next to the paddle would be reached without
      // moving: take the place farthest from it instead, short reaches and the ready position
      // itself included.
      for (i = 0; i < ways.length; i++) {
        for (k = 0; k < FIXED.length; k++) {
          pick = this._mix(i, i, FIXED[k], 0, paddle);
          if (pick && (!best || pick.from > best.from)) best = pick;
        }
      }
    }
    if (best.from < NEAR) {
      // Still nowhere to send the paddle that it is not on already: reaches that take it nowhere
      // (left and right that turn the phone alike come to one reach that ends where it starts).
      // There is nothing to test, and counting such spots as got to would say all is well.
      this.total = this.index;
      this.target = null; this.tip = null;
      return;
    }
    best.way.used++;
    this.target = best.at;
    this.tip = best.tip;
  };

  RangeTest.prototype.done = function () { return this.index >= this.total; };
  RangeTest.prototype.progress = function () { return clamp(this.hold / HOLD, 0, 1); };
  // Seconds until the spot being waited for is given up on.
  RangeTest.prototype.left = function () { return Math.max(0, GIVE_UP - this.waited); };

  // Call once a frame with the seconds since the last one and where the paddle is (or null when
  // it is nowhere). Returns 'reached' or 'missed' when that settled the spot being waited for.
  RangeTest.prototype.update = function (dt, pos) {
    if (this.done() || !(dt > 0)) return null;
    this.waited += dt;
    var off = pos ? v3.len(v3.sub(pos, this.target)) : Infinity;
    if (off < this.nearest) this.nearest = off;
    if (this.near === null && off < this.tuning.hitRadius) this.near = this.waited;
    // Leaving the spot for a moment (a tremble at its edge) costs a little of the hold, not all of it.
    this.hold = off < NEAR ? this.hold + dt : Math.max(0, this.hold - 2 * dt);
    var reached = this.hold >= HOLD;
    if (!reached && this.waited < GIVE_UP) return null;
    this.results.push({ at: this.target, reached: reached, took: this.waited, near: this.near, nearest: this.nearest });
    this.index++;
    // The next one is picked clear of where the paddle is: after a spot it did not get to, that
    // is somewhere else than the spot.
    this._next(pos || this.target);
    return reached ? 'reached' : 'missed';
  };

  // In words, where a spot is as seen from the ready position.
  PS.whereFromReady = function (at) {
    var words = [];
    if (at[1] - REST[1] > 0.10) words.push('high');
    if (at[2] - REST[2] < -0.15) words.push('forward');
    if (at[0] - REST[0] < -0.12) words.push('left');
    else if (at[0] - REST[0] > 0.12) words.push('right');
    return words.length ? words.join(' ') : 'near ready';
  };

  // How it went: {reached, total, took: seconds a reached spot took on average (or null),
  // near: seconds it took on average to come near enough a spot to meet a ball there (or null if
  // it never did), missed: where the spots not reached were, each place named once}.
  RangeTest.prototype.summary = function () {
    var reached = 0, sum = 0, nears = 0, nearSum = 0, missed = [], i, r, where;
    for (i = 0; i < this.results.length; i++) {
      r = this.results[i];
      if (r.near !== null) { nears++; nearSum += r.near; }
      if (r.reached) { reached++; sum += r.took; continue; }
      where = PS.whereFromReady(r.at);
      if (missed.indexOf(where) < 0) missed.push(where);
    }
    return {
      reached: reached, total: this.results.length, took: reached ? sum / reached : null,
      near: nears ? nearSum / nears : null, missed: missed
    };
  };

  PS.RangeTest = RangeTest;
})(typeof window !== 'undefined' ? window : globalThis);
