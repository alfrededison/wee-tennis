// Calibration: the player shows the phone how far they really reach, and the paddle's range on
// the table is fitted to that.
//
// A phone cannot tell where it is, only how it is turned and, for a moment, how it is moving. But
// an arm that reaches somewhere also turns the hand, in a way that is the player's own. So the
// player holds the paddle still in five positions (ready, forward, up, left, right) and two things
// are kept of each:
//   - which way the top of the phone points there. While playing, the paddle settles on the spot
//     of the table that belongs to the position the phone is turned like (settleSpot), and stays
//     there for as long as the reach is held;
//   - how far the hand travelled to get there, from the acceleration summed between two moments
//     of standing still. That sets how far a quick move of the hand carries the paddle.
//
// What the phone keeps and sends back to every display (see shell.js):
//   { c: [x, y, z], f: [...], u: [...], l: [...], r: [...], g: [x, y, z] }
// c, f, u, l, r are unit vectors, the way the top of the phone pointed (game frame, so relative to
// the Recenter heading) at each position; one that could not be told from c is left out. g is
// table metres per metre of hand movement along each axis.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var v3 = PS.v3, clamp = PS.clamp;
  var REST = PS.PADDLE_REST;

  // The positions asked for, in order, and where each one puts the paddle. Forward and up come
  // straight after ready, and right straight after left, so that every distance that is measured
  // is one or two movements long.
  var STEPS = PS.CAL_STEPS = [
    { key: 'c', name: 'Ready', say: 'Hold the phone flat like a remote, its top edge pointing at the screen', at: REST },
    { key: 'f', name: 'Forward', say: 'Reach towards the net as far as you would for a short ball',
      at: [REST[0], REST[1], PS.TABLE.L / 2 - 0.30] },
    { key: 'u', name: 'Up', say: 'Lift the paddle as high as you would for a high ball',
      at: [REST[0], REST[1] + 0.45, REST[2]] },
    { key: 'l', name: 'Left', say: 'Reach as far left as you would for a wide ball', at: [-0.70, REST[1], REST[2]] },
    { key: 'r', name: 'Right', say: 'Reach as far right as you would for a wide ball', at: [0.70, REST[1], REST[2]] }
  ];
  var READY = 0, FORWARD = 1, UP = 2, LEFT = 3, RIGHT = 4;

  var NOMINAL_GAIN = PS.TUNING.translation;   // what the Hand movement setting starts at
  var MIN_GAIN = 1, MAX_GAIN = 4;
  var MIN_TURN = 0.15;            // two directions closer than this (about 9 degrees) are the same
  var MIN_TRAVEL = 0.10;          // metres; less of a move than this cannot be measured
  var AT_READY = 0.15;            // metres from ready within which the hand is taken to be back there
  var SAME_TURN = 0.3;            // a hand known to be back at a position may hold the phone this far
                                  // (about 17 degrees) off how it was turned there
  var ONE_LINE = 0.9;             // cosine: two reaches turning the phone this alike lie on one line
  var MERGE = 0.25;               // ... and this close along it (as a share of the line) are one place
  var MAX_W = 1.3;                // how far past a calibrated position the paddle may go
  var RIDGE = 0.02;

  var STILL_TURN = 0.6;           // rad/s
  var STILL_ACCEL = 1.2;          // m/s^2; an outstretched arm trembles
  var STILL_DRIFT = 0.07;         // how far the tip may wander while "held still"
  var SETTLE = 0.2;               // seconds of stillness after which the hand has really stopped
  var REST_CHANGE = 0.12;         // m/s; the summed speed changes less than this over a hold at rest
  var HOLD = 0.7;                 // seconds a position is held to be taken
  var FIRST_HOLD = 1.2;           // ... longer for the first, which no movement announces
  var GET_READY = 3;              // seconds the player gets to take up the first before it can be
                                  // taken; without them it is the phone as held to tap Calibrate
  var POINTING = 0.866;           // cosine: the first is taken only with the top of the phone within
                                  // 30 degrees of pointing at the screen
  var MAX_MOVE = 5;               // seconds; a move longer than this cannot be measured
  var STEP_TIMEOUT = 30;          // seconds to wait for one position

  function chord(a, b) { return v3.len(v3.sub(a, b)); }
  function numbers(a) {
    return !!a && a.length === 3 && isFinite(a[0]) && isFinite(a[1]) && isFinite(a[2]) &&
      typeof a[0] === 'number' && typeof a[1] === 'number' && typeof a[2] === 'number';
  }
  function unit(a) { return numbers(a) && Math.abs(v3.len(a) - 1) < 0.05; }
  function round(a, places) {
    var k = Math.pow(10, places);
    return [Math.round(a[0] * k) / k, Math.round(a[1] * k) / k, Math.round(a[2] * k) / k];
  }

  // Checks a stored calibration and makes it ready for settleSpot. Null if it is not one.
  //
  // Each position turns the phone some way from ready. Mostly those ways differ (left, right, up),
  // and each is a line of its own. But two positions can turn the phone the same way, one farther
  // than the other (a forward reach that lifts the tip a little, and up, which lifts it a lot):
  // those share a line, the nearer one a stop on the way to the farther.
  PS.readCalibration = function (raw) {
    if (!raw || !unit(raw.c)) return null;
    var cal = { c: raw.c.slice(), lines: [], gain: [1, 1, 1] }, found = [], i, j, k, d, n2;
    for (i = 1; i < STEPS.length; i++) {
      var tip = raw[STEPS[i].key];
      if (tip === undefined || tip === null) continue;
      if (!unit(tip)) return null;
      d = v3.sub(tip, raw.c);
      n2 = v3.dot(d, d);
      if (n2 >= MIN_TURN * MIN_TURN) found.push({ d: d, n2: n2, to: v3.sub(STEPS[i].at, REST) });
    }
    found.sort(function (a, b) { return b.n2 - a.n2; });      // a line is named by its far end
    for (i = 0; i < found.length; i++) {
      var f = found[i], line = null;
      for (j = 0; j < cal.lines.length && !line; j++) {
        if (v3.dot(f.d, cal.lines[j].d) > ONE_LINE * Math.sqrt(f.n2 * cal.lines[j].n2)) line = cal.lines[j];
      }
      // stops: how far along the line (1 = its far end) each position is, and where it puts the paddle
      if (!line) cal.lines.push({ d: f.d, n2: f.n2, stops: [{ at: 1, to: f.to }] });
      else line.stops.push({ at: v3.dot(f.d, line.d) / line.n2, to: f.to });
    }
    for (j = 0; j < cal.lines.length; j++) {
      var stops = cal.lines[j].stops;
      stops.sort(function (a, b) { return a.at - b.at; });
      // Two positions the phone is turned all but alike for cannot be told apart by it: the
      // paddle goes between their spots.
      for (k = stops.length - 1; k > 0; k--) {
        if (stops[k].at - stops[k - 1].at >= MERGE) continue;
        stops[k - 1] = { at: (stops[k].at + stops[k - 1].at) / 2, to: v3.lerp(stops[k].to, stops[k - 1].to, 0.5) };
        stops.splice(k, 1);
      }
    }
    if (raw.g !== undefined && raw.g !== null) {
      if (!numbers(raw.g)) return null;
      for (i = 0; i < 3; i++) {
        if (raw.g[i] < MIN_GAIN || raw.g[i] > MAX_GAIN) return null;
        cal.gain[i] = raw.g[i] / NOMINAL_GAIN;      // as a multiple of the Hand movement setting
      }
    }
    return cal;
  };

  // How far from rest the paddle is, `s` of the way along a line: straight from stop to stop, and
  // on past the last one the way it was going.
  function along(stops, s) {
    var a = 0, from = [0, 0, 0], i;
    for (i = 0; i < stops.length - 1 && s > stops[i].at; i++) { a = stops[i].at; from = stops[i].to; }
    return v3.lerp(from, stops[i].to, (s - a) / (stops[i].at - a));
  }

  // Where the paddle settles for a phone whose top edge points along `tip`. How far the tip has
  // turned from the ready position is split between the lines (each by a weight of 0 or more,
  // found by least squares), and the paddle goes that far along each. At a calibrated position
  // that is its spot; between two it is in between.
  PS.settleSpot = function (cal, tip) {
    var lines = cal.lines, n = lines.length, w = [], left = v3.sub(tip, cal.c), i, j, d, next, by, change;
    for (j = 0; j < n; j++) w.push(0);
    // Coordinate descent; `left` is what of the turn the weights so far leave unexplained. The
    // small ridge picks one answer when two lines are one, run opposite ways (left and right
    // mostly are).
    for (i = 0; i < 40; i++) {
      change = 0;
      for (j = 0; j < n; j++) {
        d = lines[j].d;
        next = clamp((v3.dot(d, left) + lines[j].n2 * w[j]) / (lines[j].n2 * (1 + RIDGE)), 0, MAX_W);
        by = next - w[j];
        if (by === 0) continue;
        left[0] -= d[0] * by; left[1] -= d[1] * by; left[2] -= d[2] * by;
        w[j] = next;
        change = Math.max(change, Math.abs(by));
      }
      if (change < 1e-6) break;
    }
    var p = REST.slice();
    for (j = 0; j < n; j++) {
      by = along(lines[j].stops, w[j] * (1 + RIDGE));
      p[0] += by[0]; p[1] += by[1]; p[2] += by[2];
    }
    return p;
  };

  // Takes the player through the positions. Feed it every motion sample; `step` is the position
  // being waited for and `progress()` how much of the hold is done.
  //
  // A position is taken when the phone has been held still for a while somewhere that is neither
  // the position taken last nor the ready position (going back to ready between reaches is fine,
  // and makes the distances a little better). Between two moments of standing still the
  // acceleration is summed twice, which gives how far the hand went.
  //
  // The first position, ready, is taken only with the phone flat and pointing at the screen, as
  // for Recenter. Everything else is told from it by how the phone has turned since, and a phone
  // held upright has nowhere left to turn to for forward or up: every calibration made on a real
  // phone that began upright had those two within 26 degrees of ready, and a paddle that jumped
  // about; the ones that began flat had them 80 degrees and more away, and played well.
  function Calibrator() {
    this.step = 0;
    this.failed = false;           // gave up waiting for a position
    this.pointing = true;          // false while the first position waits for the phone to point at the screen
    this.tips = [];                // per position taken: the way the top of the phone pointed
    this.spots = [];               // ... and where the hand was, metres from ready (null: not known)
    this.hold = 0;                 // seconds the phone has now been held still at a new position
    this.waited = 0;               // seconds spent on this position
    this._ts = null;
    this._from = null;             // where the hand last stood still (null: not known)
    this._restart();
  }

  // The hand is taken to be standing still, here: the sums start over.
  Calibrator.prototype._restart = function () {
    this.hold = 0;
    this._p = [0, 0, 0];           // summed movement since the hand last stood still
    this._v = [0, 0, 0];
    this._took = 0;                // seconds since then
    this._unsettle();
  };

  // The phone is moving, or may be.
  Calibrator.prototype._unsettle = function () {
    this.hold = 0;
    this._quiet = 0;               // seconds it has now been still
    this._heldAt = null;           // the way the tip pointed as it became still
    this._speedThen = null;        // ... and the summed speed at that moment
    this._settled = false;         // still for long enough to have really stopped
    this._travel = null;           // how far it has come, now that it has stopped (null: not known)
  };

  Calibrator.prototype.done = function () { return this.step >= STEPS.length; };
  Calibrator.prototype.current = function () { return STEPS[Math.min(this.step, STEPS.length - 1)]; };
  Calibrator.prototype._need = function () { return this.step === 0 ? FIRST_HOLD : HOLD; };
  Calibrator.prototype.progress = function () { return clamp(this.hold / this._need(), 0, 1); };
  // Seconds until the first position can be taken (0 from then on).
  Calibrator.prototype.getReady = function () { return this.step === 0 ? Math.max(0, GET_READY - this.waited) : 0; };

  // What the place the phone has stopped at is: 'new', the 'same' one as was taken last, or
  // 'ready' again. `here` is where the hand is, if known. A hand known to be back where it was
  // need not turn the phone quite as it did there; without that, only the turn can say. (Which
  // leaves one mistake open: after samples lost in mid-move, a reach the phone is not turned for
  // passes for ready. That reach is then left out of the calibration.)
  Calibrator.prototype._place = function (tip, here) {
    if (this.step === 0) return 'new';
    var last = this.spots[this.step - 1];
    var off = chord(tip, this.tips[this.step - 1]), offReady = chord(tip, this.tips[0]);
    if (here && last) {
      if (off < SAME_TURN && chord(here, last) < MIN_TRAVEL) return 'same';
    } else if (off < MIN_TURN && (this._travel === null || v3.len(this._travel) < MIN_TRAVEL)) {
      return 'same';
    }
    if (here ? offReady < SAME_TURN && v3.len(here) < AT_READY : offReady < MIN_TURN) return 'ready';
    return 'new';
  };

  // One motion sample: `ts` in ms, `tip` the way the top of the phone points and `accel` its
  // acceleration (m/s^2, or null without an accelerometer), both in the game frame, `turn` its
  // turn rate in rad/s, and `steady` false when samples before this one were lost. Returns true
  // when this sample completed a position.
  Calibrator.prototype.sample = function (ts, tip, accel, turn, steady) {
    if (this.done() || this.failed) return false;
    var dt = this._ts === null ? 0 : (ts - this._ts) / 1000, i;
    this._ts = ts;
    if (!steady || !(dt > 0)) {
      // Samples were lost. A hand that was standing still is taken to be where it was; one that
      // was on the move has got to nobody knows where.
      if (!this._settled) this._from = null;
      else if (this._from && this._travel) this._from = v3.add(this._from, this._travel);
      this._restart();
      return false;
    }
    this.waited += dt;
    if (this.waited > STEP_TIMEOUT) { this.failed = true; return false; }
    this.pointing = this.step > 0 || tip[2] <= -POINTING;
    if (!this.pointing) { this._restart(); return false; }

    if (accel) {
      for (i = 0; i < 3; i++) {
        this._v[i] += accel[i] * dt;
        this._p[i] += this._v[i] * dt;
      }
      this._took += dt;
      if (this._took > MAX_MOVE) {                     // too long a sum to be worth anything
        this._from = null;
        this._restart();
        return false;
      }
    }
    var still = turn < STILL_TURN && (!accel || v3.len(accel) < STILL_ACCEL) &&
      (this._heldAt === null || chord(tip, this._heldAt) < STILL_DRIFT);
    if (!still) { this._unsettle(); return false; }
    if (this._heldAt === null) { this._heldAt = tip.slice(); this._speedThen = this._v.slice(); }
    this._quiet += dt;
    if (this._quiet < SETTLE) return false;
    this._settled = true;
    // The hand is still now, so whatever speed the sum is left with is sensor error. Taking it to
    // have built up evenly over the move, half of it times the time is the error in distance.
    // Worked out afresh on every sample of the hold: a slow reach is still coming to rest as the
    // hold begins.
    if (accel) this._travel = v3.sub(this._p, v3.scale(this._v, this._took / 2));

    var here = this.step === 0 ? [0, 0, 0] : (this._from && this._travel ? v3.add(this._from, this._travel) : null);
    var place = this._place(tip, here);
    // Stillness while the player is still getting ready for the first position does not count.
    var held = this.step === 0 ? Math.max(0, Math.min(this._quiet, this.waited - GET_READY)) : this._quiet;
    this.hold = place === 'new' ? held : 0;
    if (held < (place === 'new' ? this._need() : HOLD)) return false;
    // Held for long enough. But a hand that sets off or arrives gently looks still to the tests
    // above; the summed speed gives it away, by having changed over the hold. (Sensor error alone
    // changes it by less.) Then the hold starts again.
    if (accel && this.step > 0 && chord(this._v, this._speedThen) >= REST_CHANGE) { this._unsettle(); return false; }
    if (place !== 'new') {
      // Standing at a position there is nothing to take at: the sums start over from it, so that
      // waiting here does not add to their error.
      if (place === 'ready') this._from = [0, 0, 0];
      else if (here) this._from = here;
      this._restart();
      return false;
    }

    this.tips.push(tip.slice());
    this.spots.push(here);
    this._from = here;
    this.step++;
    this.waited = 0;
    this._restart();
    return true;
  };

  // How far the hand went between the positions that span each axis, in metres: side to side,
  // up, and forward. Null where it could not be measured.
  Calibrator.prototype.travel = function () {
    var s = this.spots;
    function span(a, b, axis, sign) {
      if (!s[a] || !s[b]) return null;
      var d = (s[b][axis] - s[a][axis]) * sign;
      return d >= MIN_TRAVEL ? d : null;
    }
    return { side: span(LEFT, RIGHT, 0, 1), up: span(READY, UP, 1, 1), forward: span(READY, FORWARD, 2, -1) };
  };

  // The positions whose direction could not be told from ready: there the paddle follows quick
  // moves only.
  Calibrator.prototype.unclear = function () {
    var names = [], i;
    for (i = 1; i < this.tips.length; i++) {
      if (chord(this.tips[i], this.tips[0]) < MIN_TURN) names.push(STEPS[i].name);
    }
    return names;
  };

  // The calibration to keep (see the top of this file), or null if nothing usable came of it.
  Calibrator.prototype.result = function () {
    if (!this.done()) return null;
    var out = { c: round(this.tips[0], 4) }, t = this.travel(), told = 0, i;
    for (i = 1; i < STEPS.length; i++) {
      if (chord(this.tips[i], this.tips[0]) < MIN_TURN) continue;
      out[STEPS[i].key] = round(this.tips[i], 4);
      told++;
    }
    function gain(to, from, axis, hand) {
      if (hand === null) return NOMINAL_GAIN;
      return clamp(Math.abs(STEPS[to].at[axis] - STEPS[from].at[axis]) / hand, MIN_GAIN, MAX_GAIN);
    }
    out.g = round([gain(RIGHT, LEFT, 0, t.side), gain(UP, READY, 1, t.up), gain(FORWARD, READY, 2, t.forward)], 2);
    if (told === 0 && t.side === null && t.up === null && t.forward === null) return null;
    return out;
  };

  PS.Calibrator = Calibrator;
})(typeof window !== 'undefined' ? window : globalThis);
