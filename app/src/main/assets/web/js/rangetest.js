// Range test: shows the player a handful of spots, one after another, to take the paddle to, and
// says at the end which of them it got to. It is how a player finds out whether the paddle goes
// where they expect it to, with or without a calibration, before a match depends on it.
//
// The spots are picked at random, but only among those the paddle can be held at: each is where
// the paddle settles for some way of turning the phone that lies between the ready position and
// one or two of the player's reaches (`tip` keeps that way of turning it).
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var v3 = PS.v3, clamp = PS.clamp;
  var REST = PS.PADDLE_REST;

  var TARGETS = 8;
  var NEAR = 0.13;                // metres from the spot within which the paddle is on it
  var HOLD = 0.5;                 // seconds it has to stay there: a swing passing through is not it
  var GIVE_UP = 8;                // seconds after which a spot is given up on
  var APART = 0.22;               // metres a spot is at least from ready, and from the one before it
  var TRIES = 40;
  var FIXED = [0, 0.4, 0.7, 1];   // how far along a reach the spots are that are fallen back on

  // Without a calibration the paddle follows the tilt alone: ready is the phone pointing at the
  // screen, and its reaches are the top edge turned fully left, right and up.
  var PLAIN_READY = [0, 0, -1];
  var PLAIN_WAYS = [[-1, 0, 1], [1, 0, 1], [0, 1, 1]];

  // `cal`: the calibration in use (PS.readCalibration), or null. `rng`: 0..1, for tests.
  // `paddle`: where the paddle is as the test begins, if known.
  function RangeTest(cal, rng, paddle) {
    var i;
    this.cal = cal || null;
    this.rng = rng || Math.random;
    this._ready = cal ? cal.c : PLAIN_READY;
    this._ways = PLAIN_WAYS;        // how the tip moves from ready for each reach
    if (cal) {
      this._ways = [];
      for (i = 0; i < cal.lines.length; i++) this._ways.push(cal.lines[i].d);
    }
    this.total = this._ways.length ? TARGETS : 0;   // a calibration of no reaches has nothing to test
    this.index = 0;                 // the spot being waited for (0..)
    this.results = [];              // per spot done with: {at, reached, took (s), nearest (m)}
    this.target = null;             // where the paddle is to go
    this.tip = null;                // ... and a way of turning the phone that takes it there
    this._next(paddle || REST);
  }

  // Where the paddle settles for a phone turned so that its top edge points along `tip`.
  RangeTest.prototype._spot = function (tip) {
    return PS.keepInReach((this.cal ? PS.settleSpot(this.cal, tip) : PS.armPosition(tip)).slice());
  };

  // The spot for a phone turned `far` of the way along reach i, with `share` of that along reach j
  // instead; null if those cancel out, leaving no way of turning the phone. `from` is how far
  // that is from where the paddle is now, and `gap` the lesser of that and how far from ready.
  RangeTest.prototype._mix = function (i, j, far, share, paddle) {
    var ways = this._ways;
    var tip = v3.add(this._ready, v3.add(v3.scale(ways[i], far * (1 - share)), v3.scale(ways[j], far * share)));
    var n = v3.len(tip);
    if (n < 0.2) return null;
    tip = v3.scale(tip, 1 / n);
    var at = this._spot(tip), from = v3.len(v3.sub(at, paddle));
    return { at: at, tip: tip, from: from, gap: Math.min(from, v3.len(v3.sub(at, REST))) };
  };

  // Picks the next spot: one the paddle, which is at `paddle` now, has to go to.
  RangeTest.prototype._next = function (paddle) {
    this.hold = 0;                  // seconds the paddle has now been on the spot
    this.waited = 0;                // seconds spent on this spot
    this.nearest = Infinity;        // the nearest the paddle has come to it
    if (this.done()) { this.target = null; this.tip = null; return; }
    var ways = this._ways, rng = this.rng;
    var best = null, tries, i, j, k, pick;
    for (tries = 0; tries < TRIES && !(best && best.gap >= APART); tries++) {
      // Most of the way along one reach, with up to an equal part of another mixed in.
      i = Math.min(ways.length - 1, Math.floor(rng() * ways.length));
      j = Math.min(ways.length - 1, Math.floor(rng() * ways.length));
      pick = this._mix(i, j, 0.55 + 0.45 * rng(), i === j ? 0 : 0.5 * rng(), paddle);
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
    // Leaving the spot for a moment (a tremble at its edge) costs a little of the hold, not all of it.
    this.hold = off < NEAR ? this.hold + dt : Math.max(0, this.hold - 2 * dt);
    var reached = this.hold >= HOLD;
    if (!reached && this.waited < GIVE_UP) return null;
    this.results.push({ at: this.target, reached: reached, took: this.waited, nearest: this.nearest });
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
  // missed: where the spots not reached were, each place named once}.
  RangeTest.prototype.summary = function () {
    var reached = 0, sum = 0, missed = [], i, r, where;
    for (i = 0; i < this.results.length; i++) {
      r = this.results[i];
      if (r.reached) { reached++; sum += r.took; continue; }
      where = PS.whereFromReady(r.at);
      if (missed.indexOf(where) < 0) missed.push(where);
    }
    return { reached: reached, total: this.results.length, took: reached ? sum / reached : null, missed: missed };
  };

  PS.RangeTest = RangeTest;
})(typeof window !== 'undefined' ? window : globalThis);
