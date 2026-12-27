// Turns the phone's sensor stream into the paddle: the paddle on screen moves and turns the way
// the phone does.
//
// Motion message from the phone:
//   { t:'m', ts: ms, q:[x,y,z,w], g:[x,y,z], a:[x,y,z], y: heading }
// q is Android's game rotation vector (device -> a z-up world frame with arbitrary heading),
// g the gyroscope (rad/s, device axes), a the linear acceleration (m/s^2, device axes), and y the
// heading the phone had when the player pressed Recenter while pointing it at the screen (absent
// until then). The phone is the paddle: its screen is the blade face and its top edge the tip.
//
// A phone's sensors give its orientation exactly, and its movement only for a moment: summed
// acceleration is the phone's real velocity for about half a second, after which sensor error
// takes over. (Measured on a real phone: a swing of 2 m/s leaves the sum 0.5 m/s out.) So:
//   - how the paddle is turned is the phone's orientation, as is;
//   - quick movement (a push towards the net, a swing, a reach) is the summed acceleration, shown
//     as it happens and then let go of over the next second;
//   - where the paddle settles is a spot in front of the player, shifted a little the way the top
//     of the phone points, because nothing else about where the phone is can be known for long.
//     Once the player has calibrated (calibrate.js), it settles instead on the spot of the table
//     that belongs to the reach the phone is turned like.
//
// The acceleration a phone reports is never quite zero when the phone is not moving. (Measured on
// a real phone lying on a table: 0.27 m/s^2. Summed as above, that alone held the paddle 17 cm
// from where it belonged, in a direction that turned with the phone, so that after every quick
// change of pose the paddle crept somewhere else for a second.) So whenever the phone is calm,
// neither turning nor pushed, what it reports is taken to be that error and is subtracted from
// then on, and the hand is taken to have stopped.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var quat = PS.quat, v3 = PS.v3, clamp = PS.clamp, T = PS.TABLE;
  var HALF_L = T.L / 2;

  // Android world (x, y, z-up) -> game world (x right, y up, z towards the player), for a phone
  // whose "forward" is the Android +y axis.
  var FIX = quat.fromAxisAngle([1, 0, 0], -Math.PI / 2);

  var MAX_SPEED = 8;              // m/s; no hand goes faster, so more is sensor error
  var MAX_OFFSET = 0.6;           // metres
  var MAX_GAP = 0.1;              // seconds between samples beyond which motion was lost
  var SHOWN_SMOOTH = 0.03;        // seconds the paddle's speed on screen is averaged over
  var STALLED_MS = 150;           // no sample for this long: the paddle's speed is no longer known
  var STALE_MS = 1500;            // ... and for this long: the phone has gone
  // The phone is calm while its turn rate and the acceleration it reports, both smoothed, are
  // below these, and the latter stays as it is: in the middle of a slow reach it passes through
  // zero too, but does not stay there. (It is what is reported that has to be small, not how far
  // that is from the error learnt: with an error once learnt wrong, a phone at rest would never
  // be calm again to learn better.)
  var CALM_TURN = 0.35;           // rad/s
  var CALM_PUSH = 0.5;            // m/s^2
  var CALM_DRIFT = 0.15;          // m/s^2 it may change by meanwhile
  var CALM_SMOOTH = 0.1;          // seconds the two are smoothed over
  var CALM_FOR = 0.25;            // seconds of calm after which the hand is taken to have stopped,
  var CALM_SPEED = 0.25;          // ... if the summed speed is no more than sensor error leaves (m/s;
                                  // up to 0.2 in recorded play). Faster, the hand may be coasting:
  var COAST = 1;                  // then only after this many seconds
  var BIAS_LEARN = 0.3;           // seconds over which the acceleration's error is then learnt
  var STOP = 0.05;                // ... and over which the summed speed is let go of

  // Heading of the phone's top edge in the Android world frame. Mirrors MainActivity.headingOf().
  PS.headingOf = function (q) {
    return Math.atan2(2 * (q[0] * q[1] - q[3] * q[2]), 1 - 2 * (q[0] * q[0] + q[2] * q[2]));
  };

  // Where the paddle settles for a phone whose top edge points along `tip` (unit vector, game
  // frame). Pointing straight at the screen is PS.PADDLE_REST.
  PS.armPosition = function (tip, tuning) {
    var o = PS.ARM_PIVOT, k = tuning || PS.TUNING;
    return [o[0] + k.reachX * tip[0], o[1] + k.reachY * tip[1], o[2] + k.reachZ * tip[2]];
  };

  // Keeps the paddle in the playing area and out of the table top.
  PS.keepInReach = function (p) {
    p[0] = clamp(p[0], -1.4, 1.4);
    p[2] = clamp(p[2], HALF_L - 0.6, HALF_L + 1.6);
    var overTable = Math.abs(p[0]) < T.W / 2 + 0.05 && p[2] < HALF_L + 0.05;
    p[1] = clamp(p[1], overTable ? T.H + 0.06 : T.H - 0.35, T.H + 1.0);
    return p;
  };

  function finite3(a) {
    return !!a && a.length === 3 && isFinite(a[0]) && isFinite(a[1]) && isFinite(a[2]);
  }

  function Controller() {
    this.tuning = PS.TUNING;         // the player's settings
    this.q = quat.identity();        // paddle orientation in the game frame
    this.aimed = false;              // the player has said where the screen is (Recenter)
    this.cal = null;                 // the player's calibration (PS.readCalibration), if any
    this.omega = [0, 0, 0];          // angular velocity, game frame
    this.speed = 0;                  // rad/s
    this.velocity = [0, 0, 0];       // of the phone, game frame, m/s
    this.tip = [0, 0, -1];           // the way the top of the phone points, game frame
    this.accel = null;               // the phone's acceleration, game frame, m/s^2, less its error
    this.felt = null;                // ... and as the phone reported it (a calibration takes this one:
                                     // it deals with the error in its own way, between two rests)
    this.bias = [0, 0, 0];           // that error, as learnt: what the phone reports at rest (device axes)
    this.calm = 0;                   // seconds the phone has now been calm
    this._turn = 0;                  // the turn rate and the reported acceleration, smoothed
    this._push = null;
    this._calmPush = null;           // ... the latter as the calm began
    this.steady = false;             // the last sample followed straight on from the one before
    this.offset = [0, 0, 0];         // how far the phone has just moved from where it settles
    // Calibrated only: the settling spot's own movement, let go of exactly as `offset` is.
    this.sweep = { last: [0, 0, 0], step: [0, 0, 0], shown: [0, 0, 0] };
    this.arm = PS.PADDLE_REST.slice();
    this.pos = PS.PADDLE_REST.slice();
    this.shown = [0, 0, 0];          // how fast it is going there, turning included, m/s
    this.jumps = 0;                  // times the paddle was put somewhere rather than moved there
    this.heading = null;
    this.lastAt = -Infinity;
    this.prevRaw = null;
    this.prevTs = 0;
  }

  Controller.prototype.connected = function (now) { return now - this.lastAt < STALE_MS; };

  // Starts or stops using a calibration. The paddle is put where it now settles, not moved there.
  Controller.prototype.setCalibration = function (cal) {
    this.cal = cal || null;
    this.prevRaw = null;
  };

  Controller.prototype.onMotion = function (m, now) {
    if (!m.q || m.q.length !== 4 || !isFinite(m.q[0] + m.q[1] + m.q[2] + m.q[3]) || !isFinite(m.ts)) return;
    var raw = quat.normalize(m.q);
    var toGame = FIX;
    this.aimed = typeof m.y === 'number' && isFinite(m.y);
    if (this.aimed) toGame = quat.mul(FIX, quat.fromAxisAngle([0, 0, 1], m.y));
    var heading = this.aimed ? m.y : null;
    var recentred = this.prevRaw !== null && heading !== this.heading;
    this.heading = heading;
    this.q = quat.mul(toGame, raw);
    var dt = this.prevRaw ? (m.ts - this.prevTs) / 1000 : 0;
    var steady = dt > 0 && dt <= MAX_GAP && !recentred;

    if (finite3(m.g)) {
      this.omega = quat.rotate(this.q, m.g);
    } else if (steady) {
      // No gyroscope: differentiate the orientation instead.
      var d = quat.mul(raw, quat.conj(this.prevRaw));
      if (d[3] < 0) d = [-d[0], -d[1], -d[2], -d[3]];
      var s = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
      var rate = s > 1e-6 ? 2 * Math.atan2(s, d[3]) / dt / s : 0;
      this.omega = quat.rotate(toGame, [d[0] * rate, d[1] * rate, d[2] * rate]);
    }
    this.speed = v3.len(this.omega);

    var tip = quat.rotate(this.q, [0, 1, 0]);
    // A calibration is of directions relative to the screen: no use until the phone is aimed.
    var cal = this.aimed ? this.cal : null;
    var arm = cal ? PS.settleSpot(cal, tip) : PS.armPosition(tip, this.tuning);
    var v = this.velocity, o = this.offset, k = this.tuning, i;
    var sw = this.sweep, shift = o;                  // shift: what is added to the settling spot
    this.tip = tip;
    var felt = finite3(m.a) ? m.a : null, stopped = false;
    if (!felt || !steady) {
      this.calm = 0; this._turn = this.speed; this._push = felt ? felt.slice() : null;
    } else {
      var blend = 1 - Math.exp(-dt / CALM_SMOOTH);
      this._turn += (this.speed - this._turn) * blend;
      this._push = this._push ? v3.lerp(this._push, felt, blend) : felt.slice();
      var isCalm = this._turn < CALM_TURN && v3.len(this._push) < CALM_PUSH;
      if (isCalm && this.calm > 0 && v3.len(v3.sub(this._push, this._calmPush)) < CALM_DRIFT) {
        this.calm += dt;
      } else {
        this.calm = isCalm ? dt : 0;
        this._calmPush = this._push;
      }
      stopped = this.calm >= (v3.len(this.velocity) < CALM_SPEED ? CALM_FOR : COAST);
      if (stopped) this.bias = v3.lerp(this.bias, this._push, 1 - Math.exp(-dt / BIAS_LEARN));
    }
    this.accel = felt ? quat.rotate(this.q, v3.sub(felt, this.bias)) : null;
    this.felt = felt ? quat.rotate(this.q, felt) : null;
    this.steady = steady;
    if (!steady) {
      // The first sample, a gap in the stream or a Recenter: whatever happened meanwhile is
      // unknown. The paddle is put where it settles, and that is counted so the game does not
      // take the jump for a swing.
      v[0] = v[1] = v[2] = o[0] = o[1] = o[2] = 0;
      sw.last = [0, 0, 0]; sw.step = [0, 0, 0]; sw.shown = [0, 0, 0];
      this.pos = PS.keepInReach(arm.slice());
      this.shown = [0, 0, 0];
      this.jumps++;
    } else {
      var accel = k.translation > 0 ? this.accel : null;
      // A hand that has stopped has no speed, whatever the sum is left with.
      var keepV = Math.exp(-dt / (stopped ? STOP : Math.max(k.velocityMemory, 0.01)));
      var keepO = Math.exp(-dt / Math.max(k.offsetMemory, 0.01));
      for (i = 0; i < 3; i++) {
        var swept = arm[i] - this.arm[i];            // how far turning alone moved the settling spot
        if (accel) {
          v[i] = clamp((v[i] + accel[i] * dt) * keepV, -MAX_SPEED, MAX_SPEED);
          if (cal) {
            // Calibrated, the settling spot goes where a reach goes, so a reach is in both the
            // sweep and the hand's movement. Only what the hand did beyond the sweep is added.
            // To compare the two, the sweep is let go of just as the hand's movement is (the same
            // two fades, of speed and of distance); then as much of the hand's movement as the
            // sweep shows the same way is left out, up to all of it. A turn of the wrist with no
            // movement to match is never held back.
            o[i] = clamp((o[i] + v[i] * dt * k.translation * cal.gain[i]) * keepO, -MAX_OFFSET, MAX_OFFSET);
            sw.step[i] = (sw.step[i] + swept - sw.last[i]) * keepV;
            sw.shown[i] = (sw.shown[i] + sw.step[i]) * keepO;
            sw.last[i] = swept;
            if (shift === o) shift = [0, 0, 0];
            shift[i] = o[i] * sw.shown[i] <= 0 ? o[i]
              : (o[i] > 0 ? Math.max(0, o[i] - sw.shown[i]) : Math.min(0, o[i] - sw.shown[i]));
          } else {
            // Turning the phone about the wrist or elbow moves it too, and the accelerometer has
            // already felt that: take that share of the sweep back out, so it is not shown twice.
            o[i] = clamp((o[i] + v[i] * dt * k.translation - swept * k.overlap) * keepO, -MAX_OFFSET, MAX_OFFSET);
          }
        } else {
          v[i] = swept / dt;                         // no accelerometer: only turning is known
          o[i] = 0;
        }
      }
      var target = PS.keepInReach(v3.add(arm, shift));
      var was = this.pos;
      this.pos = k.smoothing > 0 ? v3.lerp(this.pos, target, 1 - Math.exp(-dt / k.smoothing)) : target;
      this.shown = v3.lerp(this.shown, v3.scale(v3.sub(this.pos, was), 1 / dt), 1 - Math.exp(-dt / SHOWN_SMOOTH));
    }
    this.arm = arm;
    this.prevRaw = raw;
    this.prevTs = m.ts;
    this.lastAt = now;
  };

  // What the game needs each frame: where the paddle is, how it is turned, how fast it is moving
  // (m/s, timed by the sensor's own clock, not by when samples happened to arrive), how fast the
  // wrist is turning it (rad/s), and a count that changes whenever it jumped instead of moving.
  // When the stream has stalled (`now` well past the last sample) the paddle stays where it was
  // last seen, but nothing is known of its speed any more: the swing it was in must not go on
  // counting.
  // With it come the player's settings, which say what it takes to hit the ball.
  Controller.prototype.control = function (now) {
    var stalled = now - this.lastAt > STALLED_MS;
    return {
      pos: this.pos, q: this.q, vel: stalled ? [0, 0, 0] : this.velocity,
      shown: stalled ? [0, 0, 0] : this.shown,
      spin: stalled ? 0 : this.speed, jumps: this.jumps, tuning: this.tuning
    };
  };

  PS.Controller = Controller;

  // Mouse stand-in for playing without a phone: the paddle follows the pointer, Space (or a
  // click) pushes it forward through the ball, and the arrow keys angle its face.
  var STROKE_DEPTH = 0.45, STROKE_BACK_MS = 250;
  function KeyInput() {
    this.z = PS.PADDLE_REST[2] + 0.35;     // where the paddle waits; a stroke goes forward from here
    this.x = 0;
    this.y = PS.PADDLE_REST[1];
    this.strokeAt = -Infinity;
    this.fast = false;
    this.turn = 0;                 // -1 left arrow held, +1 right arrow held
    this.tilt = 0;                 // -1 down arrow held, +1 up arrow held
  }
  KeyInput.prototype.moveTo = function (x, y) {
    this.x = clamp(x, -1.3, 1.3);
    this.y = clamp(y, T.H + 0.08, T.H + 0.9);
  };
  KeyInput.prototype.swingNow = function (now, fast) {
    this.strokeAt = now; this.fast = !!fast;
  };
  KeyInput.prototype.control = function (now) {
    var t = now - this.strokeAt, out = this.fast ? 150 : 300, reach = 0;
    if (t >= 0 && t < out) reach = t / out;
    else if (t >= out && t < out + STROKE_BACK_MS) reach = 1 - (t - out) / STROKE_BACK_MS;
    // Left to itself the face turns a little towards the middle of the table.
    var yaw = this.turn * 0.6 + clamp(-this.x * 0.3, -0.3, 0.3);
    return {
      pos: [this.x, this.y, this.z - STROKE_DEPTH * reach],
      q: PS.poseFromAim(yaw, 0.1 + this.tilt * 0.5),
      spin: 0
    };
  };
  PS.KeyInput = KeyInput;
})(typeof window !== 'undefined' ? window : globalThis);
