// Bowling: ten frames of ten-pin by the real rules, rolled with a swing of the whole arm. The
// player stands facing the screen with the phone gripped at the end of a hanging arm, swings it
// back and then forward past the leg, and the ball leaves by itself. The phone stays in the hand.
//
// Three parts, each on its own and tested on its own (PS.Bowling):
//   Swing   sees the swings in how the phone turns: when the ball leaves, how fast, which way,
//           and which way the player's plain swing goes, which is learnt and called straight on
//   tally   the scorecard: frames, marks and running totals from the pins of each ball
//   Deck    the ten pins and the ball among them, a small simulation seen from above
//
// Where a ball meets the pins is made of two things: where the player sent it, and the spot
// where a ball does most to the pins that are left (Deck.best). The easier the level the more it
// leans towards the second. The line on the lane shows where a plain swing would go.
//
// With the mouse (and in the demo) the pointer's place across the pins is the aim; a press takes
// the ball back and letting go rolls it, faster the longer it was held.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var W = 1600, H = 900, TAU = Math.PI * 2, DEG = Math.PI / 180;
  var INK = '#1c0f16';

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function length(x, y) { return Math.sqrt(x * x + y * y); }
  function wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }      // an angle as -PI..PI

  // ---- seeing the swing -------------------------------------------------------------------------
  //
  // The arm swings about the shoulder, so the phone at the end of it turns about a level axis that
  // lies across the way it swings, and that holds however the phone lies in the hand. In the
  // game's frame (x right, y up, z towards the player) a hand hanging r below the shoulder moves
  // at omega x r: towards the screen as fast as omega.x says, to the right as fast as omega.z says.
  // The axis of a swing in one plane stays the same from end to end, so which way the swing goes is
  // read off it, atan2(omega.z, omega.x), without knowing where the arm is. A twist of the wrist
  // turns the phone about the arm, and which way that lies the pull on the phone tells.
  //
  // How far back or forward the arm is, is how far the phone is tipped from the way it lies while
  // the arm hangs, or waits however the player holds it (the one recorded points at the screen with
  // the elbow bent), which is learnt whenever the arm rests (`hang`). A phone knows which way is up
  // for as long as it likes, so an arm held back to aim stays back, and an arm that only comes down
  // from the front has not been taken back.
  //
  // A throw is a turn forward that is big and quick enough, from behind that hanging pose; or one
  // where the hand itself went forward fast (a throw from an elbow that bent as it was drawn back,
  // or from no backswing at all). The ball leaves as the forward turn passes its fastest, which is
  // where the arm goes by the leg or just after. These numbers come from made-up arms and from the
  // throws of one real player so far (tests/web/bowling.test.js, tests/web/recorded), and
  // PS.TUNING.bowl (the phone's "Bowling: swing" slider) scales how fast a swing has to be.

  // Seconds the turning is averaged over: takes out the shudder of a footstep, and costs the ball
  // only as much delay.
  var SMOOTH = 0.015;
  // Nothing is summed over a longer step than this; after LOST seconds without a sample whatever
  // swing there was is forgotten, and after AWAY (a pause, from which the player may come back
  // standing a little differently) the way the player swings counts for no more than one swing.
  var MAX_STEP = 0.1, LOST = 0.5, AWAY = 2;
  // The arm has turned round once it has gone this far the other way: more than it trembles.
  var TURNED_ROUND = 4 * DEG;
  // The arm rests while it turns slower than this (rad/s) for this long (seconds). Loose, since an
  // arm that hangs is never quite still, but the moment a swing takes to turn round (about a tenth
  // of a second below this rate) is not a rest.
  var REST_TURN = 0.8, REST_FOR = 0.25;
  // An arm at rest within HANGS of the way it hung before is hanging, and how it hangs is learnt
  // over HANG_LEARN seconds: slowly, for a gentle backswing begins as slowly as a rest. An arm at
  // rest further back is held there to aim, and only after AIMS seconds taken to hang so; but
  // behind BACK_MOST nobody holds it: there the phone has been lowered from in front, and that is
  // clear after LOWERED seconds. At rest in front it is after RESTS (the phone is taken another way,
  // or looked at for long).
  var HANGS = 12 * DEG, HANG_LEARN = 2.5, RESTS = 2, AIMS = 6, LOWERED = 0.6, BACK_MOST = 75 * DEG;
  // How far behind the hanging pose the arm has to have been before a forward swing is a throw.
  // Small, for players who hardly take it back, and yet more than an arm that hangs sways.
  var BACK_MIN = 8 * DEG;
  // ... or how fast (m/s) the hand itself has to go forward without that: its acceleration summed,
  // and let go of over PUSH_FADE seconds, for as long as such a sum is good. A throw from a bent
  // elbow or without a backswing gives 1.8 to 3.6, raising the phone to look at it 0.8 to 1.8; but
  // that one lifts the forearm alone, whose hand goes 0.3 m for a radian of turn, and a swing from
  // the shoulder over 0.5: at least REACH.
  var PUSH_MIN = 1.4, PUSH_FADE = 0.5, REACH = 0.42;
  // Such a ball leaves once the hand has slowed by this share. Its phone's turn says little of how
  // hard it was thrown: that is the hand's speed over an ARM's length (m).
  var PUSH_FALL = 0.05, ARM = 0.6;
  // A forward swing's fastest turn (rad/s) has to be at least this: a relaxed swing has 3 to 4, a
  // gentle one 2.
  var SPEED_MIN = 1.5;
  // ... and that times how far the arm has come (rad) by then at least EFFORT_MIN. An arm that
  // swings as its owner walks is as quick as a gentle throw and goes as far, but takes no time over
  // it: less than UNHURRIED seconds after it went back it is at its fastest forward again. That
  // quick, it has to be EFFORT_QUICK (walking gives 1.2 to 2, a brisk walk 2.2 and more: that one
  // may still roll a ball).
  var EFFORT_MIN = 0.8, EFFORT_QUICK = 2.2, UNHURRIED = 0.8;
  // An arm that is only let down again after it was held back slows down as it comes to hang. So a
  // swing that is not even EFFORT_QUICK rolls its ball no sooner than it passes the leg (within
  // BY_LEG), and only if it still has this share of its fastest turn there.
  var BY_LEG = 5 * DEG, GOES_ON = 0.7;
  // A swing that came to this share of what it had to is told what was missing.
  var NEARLY = 0.5;
  // The ball leaves when the turn has fallen this share below its fastest: some 40 ms after it. In
  // the first degrees of the swing, behind the leg, it has to fall further, for there a slower
  // moment is only a hitch, and the real swing is still to come.
  var FALL = 0.03, FALL_EARLY = 0.25, EARLY = 20 * DEG, SETTLED = 45 * DEG;
  // ... or when the arm is this far forward of hanging. An elbow that bends at the end goes on
  // speeding the phone up long after the hand has passed the leg.
  var PAST = 32 * DEG;
  // A phone turned over in the hand turns as fast as one swung on an arm, but goes nowhere. An
  // arm's length shows in the acceleration: it is about the turn rate squared times the length.
  // This is the length (m) below which nothing swings. In the one player recorded so far a throw has
  // 0.43 to 0.51, a wrist turned over and back 0.04 to 0.15, and that turned faster (15 to 20 rad/s)
  // than the throws did. An accelerometer may top out in a hard swing: FELT_ENOUGH (m/s^2) will do,
  // twice what the quickest wrist came to. Both are taken over the last FELT_OVER seconds: a hand
  // that sets out slowly says nothing yet.
  var LEVER_MIN = 0.25, FELT_ENOUGH = 18, FELT_OVER = 0.1;
  // Seconds over which the way of the swing is taken, up to the moment the ball leaves. It is the way
  // the phone turns, just as it comes: 17 recorded throws of one player, meant to go much the same
  // way, scattered by 3 to 5 degrees (standard deviation) by that. Taking out what a twist adds, by
  // where the arm was thought to be, made it 8: how the phone is held before a throw
  // says little about the arm.
  var WAY_OVER = 0.05;
  // Radians of twist about the arm, up to the moment the ball leaves, that do nothing (the recorded
  // throws had up to 23 degrees that nobody meant), and that bend the ball fully. Where the arm is the
  // phone feels: whatever goes round is pulled to the middle, so its acceleration, over PULL_OVER
  // seconds, points up the arm.
  var TWIST_FREE = 28 * DEG, TWIST_FULL = 50 * DEG, PULL_OVER = 0.06;
  // How fast a swing (rad/s) is a full-power ball, and the slowest that is more than the least.
  // (The recorded player's throws, meant as ordinary ones, came to 9 to 18.)
  var SPEED_SOFT = 2, SPEED_FULL = 16;

  // The way the player's plain swing goes is learnt from this many of the last swings: enough for
  // one swing not to matter much, few enough to follow a heading that drifts.
  var LEARN_FROM = 9;
  // Once SETTLES swings have been seen, one more moves it by no more than this: enough for a heading
  // that drifts, and little enough that a player who means to bowl to one side goes on doing so.
  var SETTLES = 4, MIDDLE_STEP = 1 * DEG;
  // Of a first ball nobody practised for, straight on is not known yet: this share of how far it is
  // off the screen's middle is believed, up to FIRST_MOST. All of it would punish a careless
  // Recenter, and none would send every first ball down the middle whatever the player did.
  var FIRST_SHARE = 0.5, FIRST_MOST = 6 * DEG;
  // The first swing after a pause that is this far off the ones before it is no aim and no scatter:
  // the player stands elsewhere now, and it alone is believed.
  var ELSEWHERE = 25 * DEG;

  // With the arm drawn back the player aims: where the arm points then, turned about, is the way the
  // ball is to go. That is read off the phone's long side, once it points away from the screen by more
  // than AWAY_LEAST (its share of level that way). Aiming begins when the arm has been held still there
  // (under AIM_BEGIN rad/s) for HELD seconds on end; from then on the line on the lane follows the arm
  // while that turns slower than AIM_STILL, smoothed over AIM_SMOOTH seconds, and the ball goes where
  // the line was, if it leaves within AIM_KEPT seconds. A swing that only turns round back there never
  // begins to aim: no line shows, and its ball goes the way of the hand.
  var AWAY_LEAST = 0.5, AIM_BEGIN = 0.8, HELD = 0.3, AIM_STILL = 1.5, AIM_SMOOTH = 0.06, AIM_KEPT = 1.2;
  // An arm held back there is no arm at rest, however still it is, for this many seconds.
  var HELD_LONGEST = 12;

  // A way the player has of doing something: the angle it usually has, and the last ones it has been
  // learnt from.
  function Habit() {
    this.middle = 0;
    this._ways = [];
    this._back = false;           // back from a pause, and not a swing since
  }

  // A habit of its own: `middle` is the way the player's plain swing goes, radians to the right of
  // the screen.
  function Swing() {
    Habit.call(this);
    this.drawn = new Habit();     // the way the arm drawn back points: as `aim`
    this._hang = null;            // the way up, by the phone's own axes, while the arm hangs
    this._t = null;               // the last sample's time,
    this._heading = null;         // ... and the Recenter it was measured by
    this.reset();
  }

  // Forgets the swing under way, not the player.
  Swing.prototype.reset = function () {
    this.armed = false;           // the arm has rested since the last throw
    this.angle = 0;               // radians the arm is forward of where it hangs (< 0: back)
    this.rate = 0;                // rad/s it is swinging forward
    this.forward = false;         // the arm is on its way forward
    this.way = null;              // the way the swing goes so far, as `middle`
    this.aim = null;              // the way the arm drawn back aims the ball, as `middle`, or null
    this._aimFrom = 0;            // ... and where that was as the aiming began
    this._aimFor = 0;             // seconds the arm has been held still there
    this._away = false;           // the phone points away from where the player swings
    this._aimAt = 0;
    this.missed = '';             // why the last forward swing was no throw: 'back' (no backswing),
                                  // 'soft', 'rest' (the arm had not come to rest) or ''
    this._w = null;               // the turn rate, smoothed
    this._v = [0, 0, 0];          // m/s the hand is moving, summed up and let go of
    this._calm = 0;
    this._sum = 0;                // the turn forward added up,
    this._low = 0;                // ... what it was at the furthest back,
    this._far = 0;                // ... and at the furthest forward since then
    this._lowAngle = 0;           // `angle` at the furthest back
    this._out = 0;                // seconds since the arm left where it hangs to go back
    this._begin();
  };

  // A forward swing sets out.
  Swing.prototype._begin = function () {
    this.back = Math.max(0, -this._lowAngle);
    this._peak = 0;
    this._judged = false;         // this peak has been looked at
    this._thrown = false;
    this._x = this._z = 0;        // the axis of the swing over the last WAY_OVER seconds
    this._twist = 0;
    this._pull = [0, 0, 0];       // the acceleration lately
    this._felt = this._spun = this._for = 0;
    this._push = 0;               // m/s: the fastest the hand has gone forward
    this._effort = 0;             // the most the swing has come to, as a share of what it had to
    this._late = false;           // it would have been a throw, had the arm rested before
  };

  // Teaches the player's own straight on: a swing went `way`. `meant`: the angle off it the player
  // had a reason to aim at (pins standing on one side); a swing between straight on and that may
  // have been meant, and teaches nothing. What is learnt is the mean of the middle third of the
  // swings, so that a wild one has no say from the third swing on.
  Habit.prototype.learn = Swing.prototype.learn = function (way, meant) {
    var off = wrap(way - this.middle), ways = this._ways, sum = 0, i, sorted, drop;
    meant = meant || 0;
    if (this._back && Math.abs(off) > ELSEWHERE) ways.length = 0;
    this._back = false;
    if (ways.length || meant) off = off > Math.max(0, meant) ? off - Math.max(0, meant) : Math.min(0, off - Math.min(0, meant));
    if (ways.length && meant && !off) return;
    ways.push(this.middle + off);
    if (ways.length > LEARN_FROM) ways.shift();
    sorted = ways.slice().sort(function (a, b) { return a - b; });
    drop = Math.floor(ways.length / 3);
    for (i = drop; i < ways.length - drop; i++) sum += sorted[i];
    sum /= ways.length - 2 * drop;
    if (ways.length > SETTLES) sum = clamp(sum, this.middle - MIDDLE_STEP, this.middle + MIDDLE_STEP);
    this.middle = sum;            // however far round: a Recenter may have been made facing anywhere
  };

  // How far off the player's straight on a swing that went `way` is (radians, > 0: to the right), by
  // what the swings before it have taught. So it is asked first and taught (learn) after: measured
  // by a middle that it has itself just moved, every swing would look straighter than it was.
  Habit.prototype.offOf = Swing.prototype.offOf = function (way) {
    var off = wrap(way - this.middle);
    if (!this._ways.length) return clamp(off * FIRST_SHARE, -FIRST_MOST, FIRST_MOST);
    return this._back && Math.abs(off) > ELSEWHERE ? 0 : off;
  };

  // The phone has been recentred, in play or in a pause: everything it reports is turned about the
  // upright by `by` radians. The player swings as before, so the way of that is turned along.
  Habit.prototype._recentred = Swing.prototype._recentred = function (by) {
    // However far round that is. A hand that grips the phone may recenter it with the arm drawn
    // back, and then forward is where the player swings, not where the screen is said to be.
    var turned = this.middle - by, i;
    // Before the first swing there is nothing to turn: straight on is where the screen is now said to be.
    if (!this._ways.length) return;
    this.middle = wrap(turned);
    // The swings by the same amount, so that they stay beside it and none is a whole turn away.
    by += turned - this.middle;
    for (i = 0; i < this._ways.length; i++) this._ways[i] -= by;
  };

  // The forward swing is over. If it was no throw, but might have been meant as one, says why.
  Swing.prototype._why = function () {
    if (!this._thrown && this._effort >= NEARLY) {
      if (this._late) this.missed = 'rest';
      else if (this.back >= BACK_MIN) this.missed = 'soft';
      else this.missed = 'back';
    }
    this._effort = this._peak = this._push = 0;
  };

  // Follows where the arm drawn back points. `tip`: the way the phone's top edge points, `spin`: rad/s.
  Swing.prototype._aiming = function (tip, spin, t, dt) {
    var way = Math.atan2(-tip[0], tip[2]);
    // Away from where this player swings, which is where the screen is unless a Recenter went wrong.
    this._away = tip[2] * Math.cos(this.middle) - tip[0] * Math.sin(this.middle) > AWAY_LEAST;
    if (this.aim === null) {
      this._aimFor = this._away && spin < AIM_BEGIN ? this._aimFor + dt : 0;
      if (this._aimFor < HELD) return;
      this.aim = this._aimFrom = way;
      this._aimAt = t;
      // Never seen before: the first time it points straight on, and is steered from there.
      if (!this.drawn._ways.length) this.drawn.middle = way;
    } else if (this._away) {
      if (spin > AIM_STILL) return;
      this.aim = wrap(this.aim + wrap(way - this.aim) * (1 - Math.exp(-dt / AIM_SMOOTH)));
      this._aimAt = t;
    } else if (t - this._aimAt > (spin < REST_TURN ? REST_FOR : AIM_KEPT)) {
      this.aim = null;            // let down again, or long ago
      this._aimFor = 0;
    }
  };

  // Radians to the right of straight on that the arm drawn back aims, or null when it does not.
  Swing.prototype.aimed = function () {
    if (this.aim === null) return null;
    return this.drawn._ways.length ? this.drawn.offOf(this.aim) : wrap(this.aim - this.drawn.middle);
  };

  // The arm is at rest: learns how it hangs. `up`: the way up by the phone's axes.
  Swing.prototype._rest = function (up, dt) {
    var a = this.angle, h = this._hang, blend = 1 - Math.exp(-dt / HANG_LEARN), i, n;
    var wait = this._away && a < -BACK_MIN ? HELD_LONGEST : Math.abs(a) < HANGS ? REST_FOR : (a > 0 ? RESTS : (a > -BACK_MOST ? AIMS : LOWERED));
    if (this._calm < wait) return;
    if (wait !== REST_FOR) {
      this._hang = up;
    } else {
      for (i = 0; i < 3; i++) h[i] += (up[i] - h[i]) * blend;
      n = Math.sqrt(h[0] * h[0] + h[1] * h[1] + h[2] * h[2]);
      for (i = 0; i < 3; i++) h[i] /= n;
    }
    this.forward = false;
    this._low = this._sum;
    this._lowAngle = a;           // it may be a slow backswing that has just begun
    this.way = null;
  };

  // Takes one motion sample in (PS.motionOf). Returns the throw if the ball leaves with it:
  //   way     radians to the right of straight at the screen that the hand was going
  //   speed   the fastest the arm turned, rad/s, scaled by PS.TUNING.bowl
  //   power   0..1 from that
  //   curve   -1 (bends to the left) .. 1, from the twist of the wrist
  // and null otherwise.
  Swing.prototype.feed = function (s) {
    var w = s && s.omega, q = s && s.q;
    if (!w || !q || !isFinite(w[0] + w[1] + w[2] + q[0] + q[1] + q[2] + q[3]) || !isFinite(s.t)) return null;
    var gap = this._t === null ? 0 : Math.abs(s.t - this._t), dt = s.dt;
    if (gap >= LOST) this.reset();
    if (gap >= AWAY && this._ways.length) {
      this._ways = [this.middle];
      this._back = true;
      if (this.drawn._ways.length) this.drawn._ways = [this.drawn.middle];
      this.drawn._back = true;
    }
    if (isFinite(s.heading) && s.heading !== null) {
      if (this._heading !== null && s.heading !== this._heading) {
        this._recentred(s.heading - this._heading);
        this.drawn._recentred(s.heading - this._heading);
        this.aim = null;
      }
      this._heading = s.heading;
    }
    this._t = s.t;
    this.missed = '';
    if (!(dt > 0 && dt <= MAX_STEP) || !this._w) {
      this._w = w.slice();
      this._v = [0, 0, 0];
      return null;
    }
    var blend = 1 - Math.exp(-dt / SMOOTH), keep = Math.exp(-dt / PUSH_FADE), i, a = s.accel;
    for (i = 0; i < 3; i++) {
      this._w[i] += (w[i] - this._w[i]) * blend;
      if (a) this._v[i] = (this._v[i] + a[i] * dt) * keep;
    }
    var x = this._w[0], y = this._w[1], z = this._w[2], cm = Math.cos(this.middle), sm = Math.sin(this.middle);
    // Forward is the way this player swings, so that a Recenter far out costs no speed.
    var rate = this.rate = x * cm + z * sm;
    this._sum += rate * dt;

    var up = PS.quat.rotate(PS.quat.conj(q), [0, 1, 0]);
    if (!this._hang) this._hang = up;
    // Where what was up while the arm hung points now: tipped forward as far as the arm is.
    var h = PS.quat.rotate(q, this._hang);
    // From a phone that waits pointing at the screen to one drawn right back is half a turn and more:
    // followed from sample to sample, so that far back does not become far in front.
    var angle = Math.atan2(h[2] * cm - h[0] * sm, h[1]);
    this.angle = angle + TAU * Math.round((this.angle - angle) / TAU);

    this._aiming(PS.quat.rotate(q, [0, 1, 0]), length(length(x, z), y), s.t, dt);
    this._calm = length(length(x, z), y) < REST_TURN ? this._calm + dt : 0;
    if (this._calm >= REST_FOR) {
      // At rest it is plain where the arm is, however it came there (a follow-through may end over the
      // shoulder and stay): with the phone pointing away it is behind, and otherwise less than half a
      // turn from where it hangs.
      this.angle = this._away && angle > HANGS ? angle - TAU : angle;
      if (this._away && this.angle < -HANGS) {
        this.forward = false;
        this._low = this._sum;
        this._lowAngle = this.angle;
      }
      this.armed = true;
      if (this.forward) this._why();
      this._rest(up, dt);
    }

    this._out = !this.forward && this.angle > -TURNED_ROUND ? 0 : this._out + dt;
    if (!this.forward) {
      if (this._sum < this._low) {
        this._low = this._sum;
        this._lowAngle = this.angle;
      }
      if (rate < -SPEED_MIN / 2) this.way = Math.atan2(-z, -x);
      if (this._sum - this._low <= TURNED_ROUND) return null;
      this.forward = true;
      this._far = this._sum;
      this._begin();
    }
    this._far = Math.max(this._far, this._sum);
    if (this._far - this._sum > TURNED_ROUND) {
      this._why();
      this.forward = false;
      this._low = this._sum;
      this._lowAngle = this.angle;
      return null;
    }

    var fade = Math.exp(-dt / WAY_OVER), turned = this._sum - this._low;
    this._x = this._x * fade + x * dt;
    this._z = this._z * fade + z * dt;
    if (a) {
      var pulled = this._pull, fades = Math.exp(-dt / PULL_OVER), much;
      for (i = 0; i < 3; i++) pulled[i] = pulled[i] * fades + a[i] * dt;
      much = length(length(pulled[0], pulled[1]), pulled[2]);
      // Up the arm: seen from above, a hand that hangs and turns against the clock is > 0.
      if (much > 0.01) this._twist += (x * pulled[0] + y * pulled[1] + z * pulled[2]) / much * dt;
    } else {
      this._twist += y * dt;      // a phone that cannot tell: the arm hangs, near enough
    }
    var lately = Math.exp(-dt / FELT_OVER);
    if (a) this._felt = this._felt * lately + Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) * dt;
    this._spun = this._spun * lately + (x * x + y * y + z * z) * dt;
    this._for = this._for * lately + dt;
    if (rate > SPEED_MIN / 2) this.way = Math.atan2(this._z, this._x);
    if (rate > this._peak) {
      this._peak = rate;
      this._judged = false;
    }
    if (this._thrown) return null;
    var turnedOver = a && this._felt < Math.min(LEVER_MIN * this._spun, FELT_ENOUGH * this._for);
    var ease = clamp(Number((s.tuning || PS.TUNING || {}).bowl) || 1, 0.2, 4), speed;
    if (this.back < BACK_MIN) {
      var push = this._v[0] * sm - this._v[2] * cm;
      this._push = Math.max(this._push, push);
      if (this._push < REACH * this._peak) return null;
      this._effort = Math.max(this._effort, Math.min(this._push / PUSH_MIN, this._peak / SPEED_MIN) / ease);
      if (this._push < PUSH_MIN * ease || push > this._push * (1 - PUSH_FALL) || this._peak < SPEED_MIN * ease) return null;
      if (turnedOver) { this._effort = 0; return null; }
      speed = Math.max(this._peak, this._push / ARM) / ease;
    } else {
      if (this._judged) return null;
      var fall = this.angle > 0 ? FALL : lerp(FALL_EARLY, FALL, clamp((turned - EARLY) / (SETTLED - EARLY), 0, 1));
      if (rate > this._peak * (1 - fall) && this.angle < PAST) return null;
      speed = this._peak / ease;
      var effort = speed * turned, gentle = effort < EFFORT_QUICK;
      if (gentle && this.angle < -BY_LEG && rate > this._peak * GOES_ON) return null;
      this._judged = true;
      effort = gentle && (this._out < UNHURRIED || rate < this._peak * GOES_ON) ? effort / EFFORT_QUICK : effort / EFFORT_MIN;
      this._effort = Math.max(this._effort, Math.min(effort, speed / SPEED_MIN));
      if (speed < SPEED_MIN || effort < 1) return null;
      if (turnedOver) { this._effort = 0; return null; }
    }
    if (!this.armed) { this._late = true; return null; }
    var way = Math.atan2(this._z, this._x);
    speed /= Math.max(0.5, Math.cos(way - this.middle));
    this.armed = false;
    this._calm = 0;
    this._thrown = true;
    var twist = Math.abs(this._twist), drawn = this.aim === null ? null : this._aimFrom, aimed = this.aimed();
    this.aim = null;
    this._aimFor = 0;
    return {
      // If the arm was held back to aim: how far to the right of straight on it aimed, and where it
      // pointed as that began. Otherwise null.
      aimed: aimed, drawn: drawn,
      way: way, speed: speed,
      power: clamp((speed - SPEED_SOFT) / (SPEED_FULL - SPEED_SOFT), 0, 1),
      // Seen from above, a hand that turns against the clock bends the ball to the left.
      curve: (this._twist > 0 ? -1 : 1) * clamp((twist - TWIST_FREE) / (TWIST_FULL - TWIST_FREE), 0, 1)
    };
  };

  // ---- the scorecard ----------------------------------------------------------------------------

  function mark(pins, strike) { return pins === 10 && strike ? 'X' : (pins ? String(pins) : '-'); }

  // The card for the pins each ball has knocked down, by the rules of ten-pin:
  //   frames  ten of { marks: what is written in its boxes, total: the running total, or null
  //           while balls that count towards it are still to come }
  //   score   everything scored so far, the bonuses that are known included
  //   frame, ball    which frame (0..9) and which ball in it (0..2) is next
  //   fresh   all ten pins are set up for it
  //   over    there is no next one
  function tally(rolls) {
    var card = { frames: [], score: 0, frame: 9, ball: 0, fresh: true, over: false };
    var at = 0, total = 0, known = true, next = -1, f, a, b, c, marks, need, got, i;
    for (f = 0; f < 10; f++) {
      a = rolls[at]; b = rolls[at + 1]; c = rolls[at + 2];
      marks = [];
      need = a === 10 || a + b === 10 ? 3 : 2;        // balls that count towards the frame
      got = 0;
      for (i = 0; i < need; i++) if (rolls[at + i] !== undefined) { got++; card.score += rolls[at + i]; }
      total += (a || 0) + (b || 0) + (need === 3 ? c || 0 : 0);
      known = known && got === need;
      if (a !== undefined) marks.push(mark(a, true));
      if (f < 9) {
        if (a !== 10 && b !== undefined) marks.push(a + b === 10 ? '/' : mark(b));
        if (next < 0 && (a === undefined || (a !== 10 && b === undefined))) {
          next = f;
          card.ball = a === undefined ? 0 : 1;
          card.fresh = card.ball === 0;
        }
        at += a === 10 ? 1 : 2;
      } else {
        // The last frame: a strike or a spare is played on for its bonus, with new pins each time.
        if (b !== undefined) marks.push(a !== 10 && a + b === 10 ? '/' : mark(b, a === 10));
        if (need === 3 && c !== undefined) marks.push(a === 10 && b !== 10 && b + c === 10 ? '/' : mark(c, a !== 10 || b === 10));
        if (next < 0) {
          next = 9;
          card.ball = got;
          card.over = got === need;
          card.fresh = got === 0 || (got === 1 && a === 10) || (got === 2 && (b === 10 || (a !== 10 && a + b === 10)));
        }
      }
      card.frames.push({ marks: marks, total: known ? total : null });
    }
    card.frame = next;
    return card;
  }

  // ---- the pins ---------------------------------------------------------------------------------
  //
  // Seen from above, metres: x to the right of the middle of the lane, z beyond the head pin.
  // A standing pin that is knocked hard enough falls, and as it goes over it reaches further than
  // it did on its foot: that is how one pin takes another with it. Every knock is a little off
  // true, so the same ball twice need not do the same.

  var LANE = 0.525;               // half the lane's width
  var BALL_R = 0.108, BALL_KG = 6.4;
  var PIN_R = 0.06, PIN_KG = 1.5;
  // How far a falling pin reaches from its middle once it is over: a gentle ball's, and a hard one's,
  // whose pins fly about more. That is what a full swing earns.
  var REACH_SOFT = 0.06, REACH_HARD = 0.18;
  var PIN_FALL = 0.22;            // seconds it takes to go over
  var ROW = 0.264, SPACE = 0.1524;                    // between the rows, and half of between neighbours
  var BOUNCE = 0.5;               // the share of a knock's speed that comes back
  var TOPPLE = 1;                 // m/s: a pin given less than this rocks and stands
  var SLIDE = 3.2;                // m/s^2 a fallen pin is slowed by
  var KNOCK_OFF = 0.28;           // radians a knock may be off true, either way
  var WALL = 0.7, PIT = 1.25;     // the walls beside the pins, and where the deck ends behind them
  var BEFORE = 0.5;               // m before the head pin where the ball becomes the deck's
  var STILL = 0.12;               // m/s below which a pin has stopped
  var FINE = 1 / 240;             // seconds in a step of it

  var PIN_SPOT = (function () {
    var list = [], row, i;
    for (row = 0; row < 4; row++) for (i = 0; i <= row; i++) list.push({ x: (2 * i - row) * SPACE, z: row * ROW });
    return list;                  // in the order pins are numbered in: 1 in front, 7 to 10 at the back
  })();

  function Deck() {
    this.life = 0.5;              // how lively the pins are, 0..1
    this.set();
  }

  // Ten new pins; or, with a list of indexes, those only.
  Deck.prototype.set = function (only) {
    this.pins = [];
    this.ball = null;
    for (var i = 0; i < 10; i++) {
      this.pins.push({
        x: PIN_SPOT[i].x, z: PIN_SPOT[i].z, vx: 0, vz: 0, up: true, on: !only || only.indexOf(i) >= 0,
        fall: 0, lean: 0          // how far over it is, 0..1, and to which side
      });
    }
  };

  // The indexes of the pins that stand.
  Deck.prototype.standing = function () {
    var list = [];
    for (var i = 0; i < 10; i++) if (this.pins[i].on && this.pins[i].up) list.push(i);
    return list;
  };

  // A ball comes on to the deck, BEFORE the head pin. `life`: 0..1, from how hard it was thrown.
  Deck.prototype.roll = function (x, vx, vz, life) {
    this.life = life;
    this.ball = { x: x, z: -BEFORE, vx: vx, vz: vz };
  };

  // Something has met pin `p`. Returns the speed it gave the pin, 0 if they did not touch.
  function knock(p, o, reach, kg, random) {
    var dx = p.x - o.x, dz = p.z - o.z, d = length(dx, dz);
    if (d >= reach || d < 1e-6) return 0;
    var turn = (random() * 2 - 1) * KNOCK_OFF, c = Math.cos(turn), n = Math.sin(turn);
    var nx = (dx * c - dz * n) / d, nz = (dx * n + dz * c) / d;
    var closing = (o.vx - p.vx) * nx + (o.vz - p.vz) * nz;
    if (closing <= 0) return 0;
    var push = (1 + BOUNCE) * closing / (1 / kg + 1 / PIN_KG), gave = push / PIN_KG;
    if (p.up && gave < TOPPLE) return 0;
    p.vx += nx * gave;
    p.vz += nz * gave;
    o.vx -= nx * push / kg;
    o.vz -= nz * push / kg;
    if (p.up) {
      p.up = false;
      p.lean = p.vx < 0 ? -1 : 1;
    }
    return gave;
  }

  // `dt` seconds on. Returns how many pins went down in it.
  Deck.prototype.step = function (dt, random) {
    var down = 0, pins = this.pins, ball = this.ball, i, j, p, q, was, slow, v;
    var reach = lerp(REACH_SOFT, REACH_HARD, this.life);
    for (var t = dt; t > 1e-9; t -= FINE) {
      var h = Math.min(t, FINE);
      if (ball) {
        ball.x += ball.vx * h;
        ball.z += ball.vz * h;
        if (ball.z > PIT) ball = this.ball = null;
      }
      for (i = 0; i < 10; i++) {
        p = pins[i];
        if (!p.on) continue;
        if (ball && knock(p, ball, BALL_R + PIN_R, BALL_KG, random) && p.fall === 0) down++;
        if (p.up) continue;
        p.fall = Math.min(1, p.fall + h / PIN_FALL);
        v = length(p.vx, p.vz);
        slow = v > 0 ? Math.max(0, 1 - SLIDE * h / v) : 0;
        p.vx *= slow;
        p.vz *= slow;
        p.x += p.vx * h;
        p.z += p.vz * h;
        if (Math.abs(p.x) > WALL && p.x * p.vx > 0) p.vx *= -0.5;
        if (p.z > PIT) { p.on = false; continue; }
        for (j = 0; j < 10; j++) {
          q = pins[j];
          if (j === i || !q.on || (!q.up && j < i)) continue;
          was = q.up;
          knock(q, p, PIN_R + (q.up ? lerp(PIN_R, reach, p.fall) : PIN_R), PIN_KG, random);
          if (was && !q.up) down++;
        }
      }
    }
    return down;
  };

  // Nothing on the deck moves any more.
  Deck.prototype.still = function () {
    if (this.ball) return false;
    for (var i = 0; i < 10; i++) {
      var p = this.pins[i];
      if (p.on && !p.up && (p.fall < 1 || length(p.vx, p.vz) > STILL)) return false;
    }
    return true;
  };

  // Where across the lane a straight ball does most to the pins `list`: tried out, true knocks
  // only, every TRY metres. A place counts with its neighbours, so that a near miss does well too,
  // and of two as good the one nearer the middle is taken.
  var TRY = 0.03, TRY_SPEED = 11;
  function square() { return 0.5; }
  Deck.best = function (list) {
    var got = [], x, i, n = Math.floor(LANE / TRY), deck = new Deck(), best = 0, most = -1, sum, t;
    for (i = -n; i <= n; i++) {
      deck.set(list);
      deck.roll(i * TRY, 0, TRY_SPEED, 0.3);
      for (t = 0; t < 0.6 && !deck.still(); t += 0.02) deck.step(0.02, square);
      got.push(list.length - deck.standing().length);
    }
    for (i = 0; i < got.length; i++) {
      x = (i - n) * TRY;
      sum = 4 * got[i] - Math.abs(x) * 0.2;
      for (t = 1; t <= 3; t++) sum += (4 - t) * ((got[i - t] || 0) + (got[i + t] || 0));
      if (sum > most) { most = sum; best = x; }
    }
    return best;
  };

  // A split: the head pin is down, and the pins that are left do not all stand next to one another.
  function isSplit(list) {
    if (list.length < 2 || list[0] === 0) return false;
    var seen = [list[0]], i, j;
    for (i = 0; i < seen.length; i++) {
      for (j = 0; j < list.length; j++) {
        if (seen.indexOf(list[j]) < 0 && length(PIN_SPOT[seen[i]].x - PIN_SPOT[list[j]].x, PIN_SPOT[seen[i]].z - PIN_SPOT[list[j]].z) < 2.1 * SPACE) seen.push(list[j]);
      }
    }
    return seen.length < list.length;
  }

  // ---- the alley, in perspective ----------------------------------------------------------------
  //
  // The lane runs away from the player, who stands at its near end: x metres to the right of its
  // middle, s metres from the foul line. A real pin deck seen from there is a flat row of pins one
  // behind the other, so everything beyond the head pin is drawn DEEP times as deep as it is.

  var HEAD = 18.3;                // m from the foul line to the head pin
  var DEEP = 7;
  var VIEW = { X: 800, Y: 30, H: 620, PPM: 905 };     // the vanishing point, how far under it the foul line is, pixels a metre there
  var FAR = 0.42;                 // how big a thing by the head pin is, next to the same at the foul line
  var GUTTER = 0.25;              // m, how wide the gutters are
  var PANEL = 113;                // where the panels above the pins end, on the screen
  // The scorecard: under the lane, and above the words the page itself puts at the foot of the
  // screen ('Sound is off', from 785 down), which may stay there for the whole game.
  var CARD_Y = 674, CARD_H = 106;

  function scaleAt(s) {
    return 1 / (1 + (1 / FAR - 1) * (s <= HEAD ? s : HEAD + (s - HEAD) * DEEP) / HEAD);
  }
  function atX(x, k) { return VIEW.X + x * VIEW.PPM * k; }
  function atY(k) { return VIEW.Y + VIEW.H * k; }

  // The path of a strip of floor from x0 to x1 metres across, between the scales k0 and k1.
  function strip(g, x0, x1, k0, k1) {
    g.beginPath();
    g.moveTo(atX(x0, k0), atY(k0));
    g.lineTo(atX(x1, k0), atY(k0));
    g.lineTo(atX(x1, k1), atY(k1));
    g.lineTo(atX(x0, k1), atY(k1));
    g.closePath();
  }

  function oval(g, x, y, rx, ry) {
    g.save();
    g.translate(x, y);
    g.scale(Math.max(rx, 0.01), Math.max(ry, 0.01));
    g.beginPath();
    g.arc(0, 0, 1, 0, TAU);
    g.restore();
  }

  // A pin `h` high standing on (x, y), or `lean` radians over.
  function drawPin(g, x, y, h, lean, alpha) {
    if (!(alpha > 0.01)) return;
    g.save();
    g.globalAlpha *= alpha;
    g.translate(x, y);
    g.rotate(lean);
    g.scale(h, h);
    g.beginPath();
    g.moveTo(-0.08, 0);
    g.bezierCurveTo(-0.13, -0.12, -0.2, -0.25, -0.155, -0.42);
    g.bezierCurveTo(-0.12, -0.56, -0.06, -0.62, -0.068, -0.73);
    g.bezierCurveTo(-0.075, -0.8, -0.1, -0.84, -0.09, -0.9);
    g.bezierCurveTo(-0.075, -1.02, 0.075, -1.02, 0.09, -0.9);
    g.bezierCurveTo(0.1, -0.84, 0.075, -0.8, 0.068, -0.73);
    g.bezierCurveTo(0.06, -0.62, 0.12, -0.56, 0.155, -0.42);
    g.bezierCurveTo(0.2, -0.25, 0.13, -0.12, 0.08, 0);
    g.closePath();
    g.lineWidth = 0.05;
    g.strokeStyle = INK;
    g.stroke();
    g.fillStyle = '#fffaf0';
    g.fill();
    g.fillStyle = '#e0352f';
    g.fillRect(-0.074, -0.75, 0.148, 0.045);
    g.fillRect(-0.075, -0.665, 0.15, 0.045);
    g.fillStyle = 'rgba(70,40,70,0.2)';               // its shaded side
    g.beginPath();
    g.moveTo(0.08, 0);
    g.bezierCurveTo(0.13, -0.12, 0.2, -0.25, 0.155, -0.42);
    g.bezierCurveTo(0.12, -0.56, 0.06, -0.62, 0.068, -0.73);
    g.lineTo(0.03, -0.73);
    g.bezierCurveTo(0.03, -0.6, 0.09, -0.45, 0.085, -0.3);
    g.bezierCurveTo(0.08, -0.15, 0.05, -0.05, 0.03, 0);
    g.closePath();
    g.fill();
    g.restore();
  }

  // Where the three finger holes are on the ball: radians round it, and to the side.
  var HOLES = [[0, -0.2], [0, 0.2], [0.42, 0.02]];

  // The ball, turned forward by `turn` radians.
  function drawBall(g, x, y, r, turn, alpha) {
    if (!(r > 0.5) || !(alpha > 0.01)) return;
    var shine = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r), i, a, c;
    shine.addColorStop(0, '#7fd4ff');
    shine.addColorStop(0.35, '#1f7fe0');
    shine.addColorStop(1, '#0b2f78');
    g.save();
    g.globalAlpha *= alpha;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fillStyle = shine;
    g.fill();
    g.lineWidth = Math.max(1.5, r * 0.06);
    g.strokeStyle = INK;
    g.stroke();
    g.fillStyle = '#081a44';
    for (i = 0; i < 3; i++) {
      a = turn + HOLES[i][0];
      c = Math.cos(a);                                // towards the viewer: a hole at the back is not seen
      if (c < 0.12) continue;
      oval(g, x + HOLES[i][1] * r * 1.4, y - Math.sin(a) * r * 0.92, r * 0.12, r * 0.12 * c);
      g.fill();
    }
    oval(g, x - r * 0.38, y - r * 0.46, r * 0.2, r * 0.13);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.fill();
    g.restore();
  }

  function shadow(g, x, y, rx, alpha) {
    oval(g, x, y, rx, rx * 0.26);
    g.fillStyle = 'rgba(40,14,10,' + alpha.toFixed(3) + ')';
    g.fill();
  }

  // Text with a dark edge, readable over anything.
  function label(g, text, x, y, px, colour, weight) {
    g.font = PS.font(px, weight || 800);
    g.lineJoin = 'round';
    g.lineWidth = Math.max(4, px * 0.17);
    g.strokeStyle = 'rgba(28,10,20,0.92)';
    g.strokeText(text, x, y);
    g.fillStyle = colour;
    g.fillText(text, x, y);
  }

  function panel(g, x, y, w, h) {
    PS.roundRect(g, x, y, w, h, 22);
    g.fillStyle = 'rgba(30,12,26,0.82)';
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(255,190,120,0.35)';
    g.stroke();
  }

  // The hall, and the lanes on either side with their own pins. `glow` (0..1) lights it all up.
  function drawHall(g, now, glow) {
    var k0 = scaleAt(-4), k1 = scaleAt(HEAD + 1.4), i, side, x, hue, deck = scaleAt(HEAD), wall;
    wall = g.createLinearGradient(0, 0, 0, atY(k1));
    wall.addColorStop(0, '#2a0f2c');
    wall.addColorStop(1, '#5b2140');
    g.fillStyle = wall;
    g.fillRect(0, 0, W, atY(k1) + 2);
    g.fillStyle = '#6d3a2c';                          // the carpeted floor under everything
    g.fillRect(0, atY(k1), W, H - atY(k1));
    for (side = -1; side <= 1; side += 2) {
      for (i = 1; i <= 2; i++) {
        x = side * i * 2.05;
        g.fillStyle = '#1a0d18';
        strip(g, x - LANE - GUTTER, x + LANE + GUTTER, k0, k1);
        g.fill();
        g.fillStyle = '#c08648';
        strip(g, x - LANE, x + LANE, k0, k1);
        g.fill();
      }
    }
    // The pits, dark, with the pins of the other lanes lit in front of them.
    g.fillStyle = '#160a16';
    g.fillRect(0, 96, W, atY(k1) - 96);
    for (side = -1; side <= 1; side += 2) {
      for (i = 9; i >= 0; i--) {
        var k = scaleAt(HEAD + PIN_SPOT[i].z);
        drawPin(g, atX(side * 2.05 + PIN_SPOT[i].x, k), atY(k), 0.33 * VIEW.PPM * k, 0, 0.55);
      }
    }
    // The panels above the pins, with a row of lamps that chase one another when there is cause to.
    g.fillStyle = '#7b2450';
    g.fillRect(0, 26, W, PANEL - 27);
    g.fillStyle = '#ff9f43';
    g.fillRect(0, PANEL - 7, W, 7);
    for (i = 0; i < 27; i++) {
      hue = glow > 0.05 && (Math.floor(now * 9) + i) % 3 === 0 ? 1 : 0.35;
      g.globalAlpha = hue;
      g.fillStyle = i % 2 ? '#ffe08a' : '#ff7eb6';
      g.beginPath();
      g.arc(20 + i * 60, 68, 11, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
    // The dividers between the lanes.
    for (side = -1; side <= 1; side += 2) {
      g.fillStyle = '#8b3a52';
      strip(g, side * (LANE + GUTTER), side * (2.05 - LANE - GUTTER), k0, deck);
      g.fill();
    }
  }

  // The path of a long side of a rail beside the lane: from h0 high at x0 to h1 high at x1.
  function rail(g, x0, x1, h0, h1, k0, k1) {
    g.beginPath();
    g.moveTo(atX(x0, k0), atY(k0) - h0 * k0);
    g.lineTo(atX(x1, k0), atY(k0) - h1 * k0);
    g.lineTo(atX(x1, k1), atY(k1) - h1 * k1);
    g.lineTo(atX(x0, k1), atY(k1) - h0 * k1);
    g.closePath();
  }

  // The player's own lane: boards, dots and arrows, the gutters, and on Easy the bumpers.
  function drawLane(g, bumpers, glow, now) {
    var k0 = scaleAt(-4), kf = scaleAt(0), k1 = scaleAt(HEAD + 1.4), i, x, k, side, wood;
    g.fillStyle = '#23121c';
    strip(g, -LANE - GUTTER, LANE + GUTTER, k0, k1);
    g.fill();
    g.fillStyle = '#120810';
    strip(g, -LANE - GUTTER * 0.7, LANE + GUTTER * 0.7, k0, k1);
    g.fill();
    wood = g.createLinearGradient(0, atY(k1), 0, atY(kf));
    wood.addColorStop(0, '#ffe2ac');
    wood.addColorStop(0.35, '#eab56c');
    wood.addColorStop(1, '#d9954a');
    g.fillStyle = wood;
    strip(g, -LANE, LANE, kf, k1);
    g.fill();
    g.strokeStyle = 'rgba(120,62,20,0.28)';
    g.lineWidth = 2;
    g.beginPath();
    for (i = -7; i <= 7; i++) {
      x = i * LANE / 7.5;
      g.moveTo(atX(x, kf), atY(kf));
      g.lineTo(atX(x, k1), atY(k1));
    }
    g.stroke();
    // The lamps in the polish.
    g.fillStyle = 'rgba(255,246,214,' + (0.16 + 0.14 * glow * Math.abs(Math.sin(now * 8))).toFixed(3) + ')';
    strip(g, -0.12, 0.12, kf, k1);
    g.fill();
    // The approach in front of the foul line.
    g.fillStyle = '#b8763a';
    strip(g, -3, 3, k0, kf);
    g.fill();
    g.fillStyle = INK;
    g.fillRect(atX(-LANE - GUTTER, kf), atY(kf) - 4, atX(LANE + GUTTER, kf) - atX(-LANE - GUTTER, kf), 8);
    g.fillStyle = '#7c3418';
    for (i = -3; i <= 3; i++) {                       // seven arrows, the middle one furthest away
      x = i * 0.13;
      k = scaleAt(4.9 - Math.abs(i) * 0.3);
      g.beginPath();
      g.moveTo(atX(x, k), atY(k) - 26 * k);
      g.lineTo(atX(x, k) + 13 * k, atY(k) + 10 * k);
      g.lineTo(atX(x, k) - 13 * k, atY(k) + 10 * k);
      g.closePath();
      g.fill();
    }
    if (bumpers) {
      for (side = -1; side <= 1; side += 2) {
        rail(g, side * (LANE + 0.02), side * (LANE + 0.02), 0, 44, kf, k1);
        g.fillStyle = side < 0 ? '#b8326a' : '#1b8f9c';         // the face towards the lane
        g.fill();
        rail(g, side * (LANE + 0.02), side * (LANE + 0.1), 44, 44, kf, k1);
        g.fillStyle = side < 0 ? '#ff6d9d' : '#4fdbe6';         // and the top
        g.fill();
      }
    }
  }

  // ---- a round ----------------------------------------------------------------------------------

  // Metres across the pins for a degree the swing is off the player's own straight on. A real lane
  // is so long that two degrees are the gutter, and an arm is not good to that: here 17 are, from the
  // middle.
  var PER_DEGREE = 0.03;
  // Off the middle of the head pin by this much, a ball goes in between it and the next: the pocket.
  var POCKET = 0.06;
  // ... and for a degree that the arm drawn back is turned: more, for that is done with the eye on the line.
  var PER_AIMED = 0.045;
  // A swing from the edge of the lane that goes wide towards the gutter beside it does so by this
  // share only; from less far out, by more of it.
  var OUTSIDE = 0.5;
  var BOW = 0.22;                 // m a fully curved ball bows out, half way down the lane
  var BEND = 0.12;                // ... and how much further to its side it ends
  var ROLL_SLOW = 9, ROLL_FAST = 14;                  // m/s, for the softest and the hardest swing: 2 to 1.3 s to the pins
  var DECK_PACE = 0.7;            // the pins fall a little slower than in life, to be seen
  var DECK_MOST = 1.2;            // seconds the falling is watched for
  var RESET = 0.95;               // seconds to sweep the deck and set the pins: with the roll, the ball is back in 3 to 4 s
  var NOTE = 2.4;                 // seconds a word about the last ball stays, if no ball is ready before
  var LAST_LOOK = 2.4;            // seconds the last ball is given before the round is over
  var HOLD_FULL = 0.7;            // seconds the button is held for full speed
  var HOLD_LEAST = 0.3;           // the power of a mere click
  // How far to a side of the middle of the lane (m) a ball can start, and how fast it slides there
  // (m/s) while a side button is held: edge to edge in 1.7 seconds. It ticks in the hand every TICK
  // metres.
  var START_MOST = 0.38, GLIDE = 0.45, TICK = 0.095;
  // A hand that swings the phone may touch the buttons: they do nothing while it turns faster than
  // this (rad/s).
  var STEADY = 2.4;
  var AIM_WIDEST = 0.6;           // m to either side that the arm can aim: just into the gutter
  var AIM_MOST = 0.5;             // m to either side that the mouse can aim
  var DRAG_LEAST = 0.03;          // ... and has to be moved to aim anywhere but straight on
  var PRACTICE_END = 14;          // m down the lane where a practice ball fades away
  var CONFETTI = ['#ffd23f', '#ff7eb6', '#4fd1ff', '#8df0b0', '#ffffff'];

  // In step with the ten bars of the gauge: full power is all of them.
  function powerWord(p) {
    return p >= 0.95 ? 'Full power!' : (p > 0.75 ? 'Very strong' : (p > 0.45 ? 'Strong' : (p > 0.15 ? 'Steady' : 'Gentle')));
  }
  function wayWord(degrees) {
    var a = Math.abs(degrees);
    return a < 2.5 ? 'Straight' : (a < 7 ? 'A little ' : 'Far ') + (degrees < 0 ? 'left' : 'right');
  }

  // Less of a curve than this moves the ball by a few centimetres: nothing to tell the player of.
  var CURVE_TOLD = 0.25;
  function curveWord(c) {
    return Math.abs(c) < CURVE_TOLD ? 'No curve' : (Math.abs(c) > 0.6 ? 'Big curve to the ' : 'Curves to the ') + (c < 0 ? 'left' : 'right');
  }

  function limb(g, x0, y0, x1, y1, wide, colour) {
    g.lineCap = 'round';
    g.lineWidth = wide;
    g.strokeStyle = colour;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  }

  // How to throw, shown until the first ball has been thrown: a player seen from the side whose arm
  // hangs, goes back, comes forward and lets a ball go, but not the phone.
  // The arm's degrees forward at each of these seconds; the ball leaves at LETS_GO.
  var SHOWN = [[0, 0], [0.7, 0], [1.45, -55], [2, 60], [2.7, 60], [3.2, 0]], LETS_GO = 1.76;
  var HOW = { X: 1176, Y: 150, W: 388, H: 440 };
  function drawHowTo(g, now) {
    var t = now % SHOWN[SHOWN.length - 1][0], i = 1, arm, step, floor = HOW.Y + 340, x = HOW.X + 158, y = HOW.Y + 158, hx, hy;
    while (SHOWN[i][0] <= t && i < SHOWN.length - 1) i++;
    arm = lerp(SHOWN[i - 1][1], SHOWN[i][1], smooth((t - SHOWN[i - 1][0]) / (SHOWN[i][0] - SHOWN[i - 1][0]))) * DEG;
    step = 26 * smooth((t - 1.3) / 0.5) * (1 - smooth((t - 2.7) / 0.5));      // the step into the swing
    panel(g, HOW.X, HOW.Y, HOW.W, HOW.H);
    limb(g, HOW.X + 26, floor + 6, HOW.X + HOW.W - 26, floor + 6, 6, 'rgba(255,190,120,0.45)');
    // The way the hand goes, with an arrow at its end.
    g.lineWidth = 7;
    g.strokeStyle = 'rgba(255,210,63,0.4)';
    g.beginPath();
    g.arc(x, y, 122, Math.PI / 2 - 60 * DEG, Math.PI / 2 + 55 * DEG);
    g.stroke();
    hx = x + 122 * Math.sin(60 * DEG);
    hy = y + 122 * Math.cos(60 * DEG);
    g.fillStyle = 'rgba(255,210,63,0.75)';
    g.beginPath();
    g.moveTo(hx + 12, hy - 22); g.lineTo(hx - 15, hy - 4); g.lineTo(hx + 14, hy + 11);
    g.closePath();
    g.fill();
    limb(g, x - 4, y + 88, x - 18 - step, floor - 6, 24, '#3d5a9e');
    limb(g, x - 4, y + 88, x + 12 + step, floor - 6, 26, '#4f74c8');
    limb(g, x, y + 6, x - 4, y + 84, 44, '#2fb7a5');
    g.fillStyle = '#ffd9b0';
    g.beginPath();
    g.arc(x + 6, y - 54, 29, 0, TAU);
    g.fill();
    hx = x + 104 * Math.sin(arm);
    hy = y + 104 * Math.cos(arm);
    if (t < LETS_GO) {
      drawBall(g, x + 140 * Math.sin(arm), y + 140 * Math.cos(arm), 25, 0.5, 1);
    } else {
      drawBall(g, x + 30 + 210 * (t - LETS_GO), floor - 24, 25, 9 * (t - LETS_GO), clamp((2.55 - t) / 0.2, 0, 1));
    }
    limb(g, x, y + 4, hx, hy, 20, '#ffd9b0');
    limb(g, x, y + 4, x + 34 * Math.sin(arm), y + 4 + 34 * Math.cos(arm), 26, '#238f81');
    g.save();                                         // the phone, in the hand all along
    g.translate(hx, hy);
    g.rotate(-arm);
    PS.roundRect(g, -13, -20, 26, 50, 6);
    g.fillStyle = '#ffffff';
    g.fill();
    g.fillStyle = '#ff4f8b';
    g.fillRect(-8, -13, 16, 36);
    g.restore();
    g.textAlign = 'center';
    label(g, t < 0.7 || t >= 2.7 ? 'Arm down' : (t < 1.45 ? 'Back' : 'Forward!'), HOW.X + HOW.W / 2, HOW.Y + 392, 56, '#ffffff');
  }

  function play(env) {
    var sound = env.sound, random = env.random;
    // How much of the way from where the player sent the ball to where it does most it is helped:
    // with all ten pins up, and, more, with a few left, which a plain swing would often go past.
    var helpAll = env.pick(0.3, 0.15, 0), helpLeft = env.pick(0.72, 0.38, 0.05);
    var bumpers = env.pick(1, 0, 0) === 1;
    var good = env.pick(110, 130, 150);               // a good game at this level
    var wobble = env.pick(0.02, 0.03, 0.04);          // m: a ball rolled with the mouse is not quite true either

    var swing = new Swing(), deck = new Deck();
    var time = 0;
    var rolls = [], card = tally(rolls);
    var phase = 'ready';          // 'ready' for a swing, 'roll', 'pins' as they fall, 'reset', 'end'
    var timer = 0;                // seconds into it
    var before = 10, spot = POCKET, set = false;      // pins standing before this ball; where it does most; the next pins are down
    var ball = null;              // on its way: see launch()
    var trial = null;             // ... a practice ball
    var last = null;              // the last swing, for the gauge
    var framesDone = 0;           // frames bowled, and the pins set again
    var thrown = 0, run = 0;      // balls rolled; strikes in a row
    var from = 0, moved = false;                      // where the next ball starts (m right of the middle); the player has moved it
    var hasAimed = false;                             // the player has thrown with the arm held back to aim
    var pushed = 0, sliding = 0;                      // the side button held on the phone (-1, 0 or 1), and whether it moves the ball just now
    var hold = -1, wasDown = false;                   // seconds the button has taken the ball back for, or -1; it was down
    var byPhone = false, aimX = 0, pressedX = 0, waiting = 0;
    var note = null, hint = '', hintAge = 9, party = 0, bits = [];
    var bot = { x: 0, wait: 0.8, hold: 0.5 };

    var round = {
      score: 0, over: false, won: false,
      update: update, draw: draw, motion: motion, auto: auto, side: side,
      turns: function () { return framesDone; },      // a frame each, with two players
      status: function () { return card.over ? '' : 'Frame ' + (card.frame + 1) + ' \u00b7 good game ' + good; },
      // How things stand, for tests: the phase, the pins that stand, every ball's pins so far, the
      // place across the pins a plain swing (or the mouse) would send the ball to, where on the
      // lane it starts, the last swing and the way the player's swing is taken to go.
      lane: function () {
        return {
          phase: phase, standing: deck.standing(), rolls: rolls.slice(), card: card, to: goesTo(lineOff()), from: from, spot: target(0),
          last: last, middle: swing.middle, armed: swing.armed, ball: ball, trial: trial, good: good, hint: hintAge < 2 ? hint : '',
          note: note ? note.title : ''
        };
      }
    };

    // Where a ball does most to the pins that stand, for one that comes to `x` by itself.
    function target(x) { return before === 10 ? (x < 0 ? -POCKET : POCKET) : spot; }

    // Where a ball sent to `x` ends up among the pins, with the help of the level.
    function help() { return before === 10 ? helpAll : helpLeft; }
    function goesTo(x) { return lerp(x, target(x), help()); }

    // Where on the pins the arm aims that is turned by so much (radians).
    function aimedAt(by) { return clamp(from + by / DEG * PER_AIMED, -AIM_WIDEST, AIM_WIDEST); }

    // Where the player is sending the ball now, before the help: with the mouse where it points;
    // with the phone straight down the lane from where it starts, or where the arm drawn back aims.
    function lineOff() {
      if (!byPhone) return aimX;
      var aimed = swing.aimed();
      return aimed === null ? from : aimedAt(aimed);
    }

    // A ball leaves the hand for `x` metres across the pins. It bows out against its curve.
    function launch(x, power, curve) {
      var v = lerp(ROLL_SLOW, ROLL_FAST, power), T = HEAD / v, side = 8 * BOW * curve / (T * T);
      return { x: from, s: 0, vx: (x - from + BEND * curve * (1 - help())) / T - side * T / 2, vs: v, bend: side, power: power, turn: 0, gutter: 0, age: 0 };
    }

    // One step of a ball on the lane. Returns true once it has come to the pins.
    function stepBall(b, dt) {
      b.age += dt;
      b.s += b.vs * dt;
      b.turn += b.vs * dt / 0.35;                     // slower than it would roll: that would only flicker
      if (b.gutter) {
        b.x += (b.gutter * (LANE + GUTTER / 2) - b.x) * (1 - Math.exp(-dt / 0.06));
      } else {
        b.vx += b.bend * dt;
        b.x += b.vx * dt;
        var most = bumpers ? LANE - BALL_R : LANE;
        if (Math.abs(b.x) > most && b.x * b.vx > 0) {
          if (bumpers) {
            b.vx *= -0.6;
            b.bend = 0;
            sound.tone(240, 0.1, 'triangle', 0.2, 0, 180);
          } else {
            b.gutter = b.x < 0 ? -1 : 1;
            if (b === ball) say('Gutter ball', '#ffb9b0', '');
            sound.tone(150, 0.35, 'triangle', 0.25, 0, 70);
          }
        }
      }
      return b.s >= HEAD - BEFORE;
    }

    function say(title, colour, sub) { note = { title: title, colour: colour, sub: sub || '', age: 0 }; }
    // Says something small for `secs` seconds (2 when left out).
    function tell(text, secs) { hint = text; hintAge = 2 - (secs || 2); }

    function rollSound(power) {
      sound.tone(120, 0.16, 'sine', 0.4, 0, 60);
      sound.noise(0.05, 0.16);
      sound.noise(HEAD / lerp(ROLL_SLOW, ROLL_FAST, power), 0.035, 0.05);
      sound.tone(62 + 20 * power, HEAD / lerp(ROLL_SLOW, ROLL_FAST, power), 'triangle', 0.16, 0.05, 48);
    }

    function roll(x, power, curve) {
      ball = launch(x, power, curve);
      phase = 'roll';
      timer = 0;
      thrown++;
      hold = -1;
      note = null;
      hintAge = 9;
      rollSound(power);
      env.buzz(0.45 + 0.45 * power);
    }

    // The ball has left the hand of a player with a phone.
    function onThrow(t, counting) {
      // A player who aims at pins on one side, or starts on one side and bowls across, swings that
      // way: not to be taken for the usual. What goes wide of both is learnt from, though: taken
      // wrongly at first, the player's straight on would send ball after ball into the gutter.
      var meant = clamp(((counting || before === 10 ? 0 : spot) - from) / PER_DEGREE, -14, 14) * DEG;
      var off = swing.offOf(t.way) / DEG;
      // Nor is anything done while the ball is not there, which may be a fist shaken at a strike.
      if (off * from > 0) off *= 1 - (1 - OUTSIDE) * Math.min(1, Math.abs(from) / START_MOST);
      var to = from + off * PER_DEGREE;
      if (t.aimed !== null) {
        to = aimedAt(t.aimed);
        off = (to - from) / PER_DEGREE;
        if (!counting) hasAimed = true;
      }
      if (counting || phase === 'ready') {
        // The hand of a player who has aimed goes after the line, wherever that was: it says nothing of
        // the usual. Nor does where the arm was turned to, only where it was held to begin with.
        if (t.aimed === null) swing.learn(t.way, meant);
        else swing.drawn.learn(t.drawn, meant * PER_DEGREE / PER_AIMED);
      }
      last = { off: off, power: t.power, speed: t.speed, curve: t.curve, age: 0, idle: false };
      if (counting) {
        trial = launch(goesTo(to), t.power, t.curve);
        rollSound(t.power);
        env.buzz(0.4);
      } else if (phase === 'ready') {
        roll(goesTo(to), t.power, t.curve);
      } else {
        last.idle = true;
        tell('Wait for your ball');
        sound.noise(0.12, 0.06);
      }
    }

    // A side button of the phone went down (-1: left, 1: right) or came up (0).
    function side(way) { pushed = way; }

    // The ball that waits slides while the button is held.
    function slide(s, counting) {
      var w = s.omega, was = from;
      sliding = 0;
      if (!pushed || !(s.dt > 0) || !(counting ? !trial : phase === 'ready')) return;
      if (w && !(length(length(w[0], w[1]), w[2]) < STEADY)) return;
      sliding = pushed;
      from = clamp(from + pushed * GLIDE * Math.min(s.dt, 0.05), -START_MOST, START_MOST);
      if (from === was) return;
      moved = true;
      if (Math.floor(from / TICK) !== Math.floor(was / TICK)) {
        env.buzz(0.12);
        sound.tone(260, 0.04, 'triangle', 0.08);
      }
    }

    function motion(s, counting) {
      byPhone = true;
      if (counting && s.dt > 0) passTime(Math.min(s.dt, 0.05));      // the host calls no update() yet
      var t = swing.feed(s);
      slide(s, counting);
      if (t) onThrow(t, counting);
      else if (swing.missed && (counting || phase === 'ready')) {
        tell(swing.missed === 'back' ? 'Arm back first, then forward'
          : (swing.missed === 'rest' ? 'Let your arm hang still first' : 'Swing a little harder'));
      }
    }

    // The deck has settled: count the pins, and say what they were worth.
    function scoreBall() {
      var left = deck.standing(), pins = before - left.length, wasFrame = card.frame, first = card.fresh, strike = first && pins === 10;
      var split = !first && isSplit(startedWith);
      rolls.push(pins);
      card = tally(rolls);
      round.score = card.score;
      run = strike ? run + 1 : 0;
      if (strike) {
        celebrate(1, run === 2 ? 'Double!' : (run === 3 ? 'Turkey!' : (run > 3 ? run + ' in a row!' : 'Strike!')), '#ffd23f', '');
      } else if (left.length === 0) {
        celebrate(split ? 1 : 0.7, split ? 'Split picked up!' : 'Spare!', split ? '#ffd23f' : '#8df0b0', '');
      } else if (pins === 0) {
        if (!note) say('Missed them', '#ffb9b0', '');
        sound.tone(300, 0.3, 'sine', 0.1, 0, 200);
      } else {
        say(pins + (pins === 1 ? ' pin' : ' pins'), '#ffffff', first && isSplit(left) ? 'A split!'
          : (first && last && byPhone && last.power < 0.15 ? 'A bigger swing makes the pins fly' : ''));
        sound.tone(523, 0.12, 'triangle', 0.14);
      }
      if (card.over) {
        phase = 'end';
        round.won = card.score >= good;
        timer = 0;
        return;
      }
      if (wasFrame !== card.frame && card.frame === 9) note.sub = 'Last frame';
      phase = 'reset';
      timer = 0;
      set = false;
    }

    function celebrate(much, title, colour, sub) {
      var notes = [523, 659, 784, 1047, 1319], i, n = much >= 1 ? 5 : 3;
      say(title, colour, sub);
      party = much;
      for (i = 0; i < n; i++) sound.tone(notes[i], 0.22, 'triangle', 0.2, 0.05 + i * 0.09);
      if (much >= 1) sound.noise(0.9, 0.08, 0.1);
      env.buzz(1);
      for (i = 0; i < 60 * much; i++) {
        bits.push({
          x: 400 + random() * 800, y: 250 + random() * 60, vx: (random() - 0.5) * 900, vy: -200 - random() * 420,
          turn: random() * TAU, spin: (random() - 0.5) * 14, size: 9 + random() * 11, age: 0, life: 1.4 + random() * 0.9,
          colour: CONFETTI[i % CONFETTI.length]
        });
      }
    }

    var startedWith = deck.standing();                // the pins that stood before this ball

    // The pins for the next ball are set: all ten, or those that were left.
    function setPins() {
      var left = card.fresh ? null : deck.standing();
      deck.set(left);
      startedWith = deck.standing();
      before = startedWith.length;
      spot = before === 10 ? POCKET : Deck.best(startedWith);
      set = true;
      sound.tone(420, 0.07, 'square', 0.05);
      sound.tone(330, 0.09, 'square', 0.05, 0.08);
    }

    // What only looks: the words, the sparks, a practice ball.
    function passTime(dt) {
      var i, b;
      time += dt;
      hintAge += dt;
      party *= Math.exp(-dt / 0.9);
      if (last) last.age += dt;
      if (note) {
        note.age += dt;
        if (note.age > NOTE) note = null;
      }
      if (trial && (stepBall(trial, dt) || trial.s > PRACTICE_END)) trial = null;
      for (i = bits.length - 1; i >= 0; i--) {
        b = bits[i];
        b.age += dt;
        b.vy += 900 * dt;
        b.vx *= Math.exp(-dt / 0.8);
        b.x += b.vx * dt;
        b.y += Math.min(b.vy, 260) * dt;
        b.turn += b.spin * dt;
        if (b.age > b.life) bits.splice(i, 1);
      }
    }

    function update(dt, input) {
      if (round.over || !(dt > 0)) return;
      dt = Math.min(dt, 0.05);
      byPhone = !!(input && input.phone);
      timer += dt;
      if (phase === 'ready') {
        waiting = byPhone && !swing.armed ? waiting + dt : 0;
        if (waiting > 1.5 && hintAge > 2) tell('Let your arm hang still first');
        if (!byPhone && input) byHand(dt, input);
      } else if (phase === 'roll') {
        if (stepBall(ball, dt)) {
          phase = 'pins';
          timer = 0;
          if (!ball.gutter) {
            deck.roll(ball.x, ball.vx, ball.vs, ball.power);
          }
        }
      } else if (phase === 'pins') {
        stepPins(dt);
      } else if (phase === 'reset') {
        if (!set && timer >= RESET * 0.5) setPins();
        if (timer >= RESET) {
          phase = 'ready';
          framesDone = card.frame;
          timer = 0;
          ball = null;
          if (note) note.age = Math.max(note.age, NOTE - 0.4);     // out of the way of the next ball
          // Said twice, to those who have not found it yet.
          if (byPhone && !hasAimed && (thrown === 2 || thrown === 4)) tell('Hold your arm back to turn the line', 3.5);
          if (byPhone && !moved && (thrown === 1 || thrown === 3)) tell('\u25c0 \u25b6 on the phone move your ball', 3.5);
          bot.wait = 0.9 + 0.8 * random();
          bot.x = target(random() - 0.5) + (random() + random() - 1) * env.pick(0.16, 0.13, 0.1);
          bot.hold = 0.3 + 0.45 * random();
        }
      } else if (phase === 'end' && timer >= LAST_LOOK) {
        round.over = true;
      }
      wasDown = !!(input && input.fire);
      passTime(dt);
    }

    // The mouse: the ball starts where the button is pressed, and goes to where the mouse has been
    // taken by the time it is let go: straight on if it has not moved. Holding takes the ball back.
    function byHand(dt, input) {
      var px = typeof input.px === 'number' && isFinite(input.px) ? input.px : VIEW.X;
      var x = clamp((px - VIEW.X) / (VIEW.PPM * FAR), -AIM_MOST, AIM_MOST);
      if (hold < 0) {
        aimX = from = clamp(x, -START_MOST, START_MOST);
        pressedX = x;
        // The demo only holds the button: nobody presses it.
        if (input.pressed || (input.fire && !wasDown)) hold = 0;
        return;
      }
      // Until the mouse has been moved on purpose the ball goes straight on, from the edge as well.
      aimX = Math.abs(x - pressedX) < DRAG_LEAST ? from : x;
      if (input.fire) { hold = Math.min(hold + dt, HOLD_FULL); return; }
      var power = lerp(HOLD_LEAST, 1, hold / HOLD_FULL);
      last = null;
      roll(goesTo(aimX + (random() + random() - 1) * wobble * 2), power, 0);
    }

    function stepPins(dt) {
      var down = deck.step(dt * DECK_PACE, random), i;
      if (ball.gutter) stepBall(ball, dt);
      if (down) {
        // The clatter: wood on wood, a little of it for each pin.
        sound.noise(0.1 + 0.05 * down, 0.14 + 0.05 * Math.min(down, 5));
        for (i = 0; i < Math.min(down, 4); i++) sound.tone(620 + random() * 700, 0.06, 'triangle', 0.16, i * 0.025);
        env.buzz(clamp(0.35 + 0.15 * down, 0, 1));
      }
      if (timer < 0.35 || (!deck.still() && timer < DECK_MOST)) return;
      // Whatever still slides after that slides on unseen.
      for (i = 0; i < 40 && !deck.still(); i++) deck.step(0.05, random);
      scoreBall();
    }

    // The demo: aims near the best place, holds the button for a moment, lets go.
    function auto() {
      return {
        px: VIEW.X + bot.x * VIEW.PPM * FAR, py: 300,
        fire: phase === 'ready' && timer > bot.wait && timer < bot.wait + bot.hold
      };
    }

    // ---- drawing ----

    function drawGuide(g, now) {
      var x = lineOff(), i, u, k, to = goesTo(x), r, at;
      // Chevrons along the way a plain swing (or the mouse) would send the ball.
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (i = 0; i < 11; i++) {
        u = (i + (now * 1.2) % 1) / 11;
        k = scaleAt(HEAD * u);
        g.globalAlpha = 0.85 * Math.sin(Math.PI * clamp(u * 1.05, 0, 1));
        g.strokeStyle = '#c2255c';
        g.lineWidth = 15 * k;
        at = atX(lerp(from, to, u), k);
        g.beginPath();
        g.moveTo(at - 34 * k, atY(k) + 14 * k);
        g.lineTo(at, atY(k) - 10 * k);
        g.lineTo(at + 34 * k, atY(k) + 14 * k);
        g.stroke();
      }
      g.globalAlpha = 1;
      k = scaleAt(HEAD - 0.6);
      r = 1 + 0.12 * Math.sin(now * 6);
      oval(g, atX(to, k), atY(k), 40 * r, 13 * r);
      g.lineWidth = 7;
      g.strokeStyle = '#c2255c';
      g.stroke();
    }

    function drawRolling(g, b, alpha) {
      var k = scaleAt(b.s), r = BALL_R * VIEW.PPM * k, sink = b.gutter ? r * 0.7 : 0;
      shadow(g, atX(b.x, k), atY(k) + 2, r * 1.05, 0.4 * alpha);
      drawBall(g, atX(b.x, k), atY(k) - r + sink, r, b.turn, alpha);
    }

    function drawDeck(g) {
      var i, j, p, k, order = [], ballAt = deck.ball, drop = 0, swept = 0, done = !ballAt;
      if (phase === 'reset') {
        if (set) drop = 1 - smooth((timer / RESET - 0.5) / 0.4); else swept = smooth(timer / RESET / 0.45);
      }
      for (i = 0; i < 10; i++) if (deck.pins[i].on) order.push(deck.pins[i]);
      order.sort(function (a, b) { return b.z - a.z; });
      g.save();
      g.beginPath();
      g.rect(0, PANEL, W, H - PANEL);                 // new pins come down from behind the panels
      g.clip();
      for (j = 0; j <= order.length; j++) {
        p = order[j];
        if (!done && (!p || p.z < ballAt.z)) {
          drawRolling(g, { x: ballAt.x, s: HEAD + ballAt.z, turn: ball ? ball.turn : 0, gutter: 0 }, 1);
          done = true;
        }
        if (!p) break;
        var z = p.up ? p.z : p.z + swept * (PIT - p.z);
        k = scaleAt(HEAD + z);
        // Pins that were left standing are only put back; the others come down from above.
        var lift = drop * (card.fresh ? 190 : 0), high = 0.33 * VIEW.PPM * k;
        if (p.up && lift < 6) {
          g.fillStyle = 'rgba(255,255,255,0.22)';       // its reflection in the lane
          g.fillRect(atX(p.x, k) - high * 0.09, atY(k), high * 0.18, high * 0.3);
        }
        shadow(g, atX(p.x, k), atY(k), high * 0.17, 0.35 * (1 - drop));
        var hop = p.up ? 0 : Math.sin(Math.PI * clamp(p.fall, 0, 1)) * high * 0.25 * deck.life;
        // It goes over about its middle, which is where the deck has it.
        drawPin(g, atX(p.x, k) - p.lean * smooth(p.fall) * high * 0.5, atY(k) - lift - hop, high, p.lean * smooth(p.fall) * 1.5, p.up ? 1 : 1 - swept);
      }
      if (phase === 'reset') {
        // The bar that sweeps the fallen pins away.
        k = scaleAt(HEAD + (set ? PIT : lerp(-0.3, PIT, swept)));
        g.fillStyle = '#4a2540';
        g.fillRect(atX(-LANE - 0.05, k), atY(k) - 46 * k * (set ? drop : 1), (LANE + 0.05) * 2 * VIEW.PPM * k, 40 * k * (set ? drop : 1));
      }
      g.restore();
    }

    // The ball in the hand, on its way back and forth with the arm.
    function drawHeld(g) {
      var arm = byPhone ? clamp(swing.angle, -1.2, 0.6) : (hold >= 0 ? -1.1 * smooth(hold / HOLD_FULL) : 0);
      var ready = !byPhone || swing.armed || swing.forward || swing.angle < -BACK_MIN;
      var k = scaleAt(0.4 + arm * 0.8), r = BALL_R * VIEW.PPM * k, x = atX(from, k), side, lit;
      var y = atY(k) - r - 26 + 30 * Math.abs(arm);
      if (ready && arm > -0.12) {
        oval(g, x, y, r * (1.18 + 0.05 * Math.sin(time * 5)), r * (1.18 + 0.05 * Math.sin(time * 5)));
        g.lineWidth = 8;
        g.strokeStyle = 'rgba(255,210,63,0.75)';
        g.stroke();
      }
      // It can go to either side: an arrow for each, lit while it does.
      for (side = -1; byPhone && ready && arm > -0.12 && side <= 1; side += 2) {
        if (side * from >= START_MOST) continue;
        lit = side * sliding > 0;
        g.fillStyle = lit ? '#ffd23f' : 'rgba(60,24,16,0.45)';
        g.beginPath();
        g.moveTo(x + side * (r * 1.45 + 34), y);
        g.lineTo(x + side * r * 1.45, y - 24);
        g.lineTo(x + side * r * 1.45, y + 24);
        g.closePath();
        g.fill();
      }
      shadow(g, x, atY(k) + 6, r * 0.95, 0.35);
      drawBall(g, x, y, r, 0.5 + arm, ready ? 1 : 0.55);
    }

    // What the last swing was: how hard, which way, and its curve.
    function drawGauge(g) {
      var x = 36, y = 150, w = 330, i, a;
      if (!last || !byPhone) return;
      var fresh = last.age < 0.35 ? 1 : 0;
      panel(g, x, y, w, 326);
      g.textAlign = 'center';
      g.font = PS.font(24, 700);
      g.fillStyle = '#ffcf9e';
      g.fillText('YOUR SWING', x + w / 2, y + 30);
      label(g, powerWord(last.power), x + w / 2, y + 74, 42, fresh ? '#ffd23f' : '#ffffff');
      for (i = 0; i < 10; i++) {
        PS.roundRect(g, x + 26 + i * 28, y + 104, 23, 26, 6);
        g.fillStyle = i < Math.max(1, Math.round(last.power * 10)) ? (i > 7 ? '#ff6b5e' : (i > 4 ? '#ffb13f' : '#58d68d')) : 'rgba(255,255,255,0.15)';
        g.fill();
      }
      // The way it went, over the player's own straight on.
      var cx = x + w / 2, cy = y + 246;
      g.lineCap = 'round';
      g.lineWidth = 5;
      g.strokeStyle = 'rgba(255,255,255,0.3)';
      g.beginPath();
      g.moveTo(cx, cy); g.lineTo(cx, cy - 92);
      g.moveTo(cx + 92 * Math.sin(-0.9), cy - 92 * Math.cos(0.9));
      g.arc(cx, cy, 92, -Math.PI / 2 - 0.9, -Math.PI / 2 + 0.9);
      g.stroke();
      a = clamp(last.off / 15, -1, 1) * 0.9;          // drawn wider than it was, to be seen
      g.lineWidth = 12;
      g.strokeStyle = '#ffd23f';
      g.beginPath();
      g.moveTo(cx, cy);
      g.quadraticCurveTo(cx + 46 * Math.sin(a) - 26 * last.curve, cy - 46 * Math.cos(a), cx + 84 * Math.sin(a), cy - 84 * Math.cos(a));
      g.stroke();
      g.fillStyle = '#ffd23f';
      g.beginPath();
      g.arc(cx + 84 * Math.sin(a), cy - 84 * Math.cos(a), 12, 0, TAU);
      g.fill();
      label(g, wayWord(last.off), cx, y + 276, 32, '#ffffff');
      g.font = PS.font(25, 700);
      g.fillStyle = Math.abs(last.curve) >= CURVE_TOLD ? '#8fe0ff' : 'rgba(255,255,255,0.55)';
      g.fillText(curveWord(last.curve), cx, y + 308);
    }

    // Which pins stand, from above. The corner over it is the QR code's, in a room (style.css, #room.small).
    function drawInset(g) {
      var x = 1256, y = 270, i, p, list = deck.standing(), up;
      panel(g, x, y, 308, 232);
      for (i = 0; i < 10; i++) {
        p = PIN_SPOT[i];
        up = list.indexOf(i) >= 0;
        g.beginPath();
        g.arc(x + 154 + p.x * 225, y + 176 - p.z * 180, up ? 20 : 9, 0, TAU);
        g.fillStyle = up ? '#fffaf0' : 'rgba(255,255,255,0.22)';
        g.fill();
        if (up) {
          g.beginPath();
          g.arc(x + 154 + p.x * 225, y + 176 - p.z * 180, 9, 0, TAU);
          g.fillStyle = '#e0352f';
          g.fill();
        }
      }
      g.textAlign = 'center';
      g.font = PS.font(24, 700);
      g.fillStyle = '#ffcf9e';
      g.fillText(card.over ? '' : 'BALL ' + (card.ball + 1), x + 154, y + 213);
    }

    function drawCard(g, now) {
      var x = 40, y = CARD_Y, h = CARD_H, f, i, w, fr, on, boxes;
      g.textAlign = 'center';
      for (f = 0; f < 10; f++) {
        w = f < 9 ? 146 : 206;
        fr = card.frames[f];
        on = !card.over && f === card.frame;
        PS.roundRect(g, x + 2, y, w - 4, h, 10);
        g.fillStyle = on ? 'rgba(120,38,84,0.96)' : 'rgba(30,12,26,0.92)';
        g.fill();
        g.lineWidth = on ? 5 : 2;
        g.strokeStyle = on ? 'rgba(255,210,63,' + (0.7 + 0.3 * Math.sin(now * 4)).toFixed(3) + ')' : 'rgba(255,190,120,0.35)';
        g.stroke();
        g.font = PS.font(24, 700);
        g.fillStyle = on ? '#ffd23f' : '#c79a86';
        g.fillText(String(f + 1), x + 24, y + 24);
        boxes = f < 9 ? 2 : 3;
        for (i = 0; i < boxes; i++) {
          var bx = x + w - 8 - (boxes - i) * 48;
          PS.roundRect(g, bx, y + 7, 44, 42, 6);
          g.fillStyle = 'rgba(255,255,255,0.1)';
          g.fill();
          // A strike is written in the second box, as on paper.
          var text = f < 9 && fr.marks[0] === 'X' ? (i === 1 ? 'X' : '') : fr.marks[i];
          if (!text) continue;
          g.font = PS.font(36, 800);
          g.fillStyle = text === 'X' ? '#ffd23f' : (text === '/' ? '#8df0b0' : '#ffffff');
          g.fillText(text, bx + 22, y + 29);
        }
        if (fr.total !== null) {
          g.font = PS.font(46, 800);
          g.fillStyle = '#ffffff';
          g.fillText(String(fr.total), x + w / 2, y + 79);
        }
        x += w;
      }
    }

    function drawWords(g) {
      var a, i, b;
      for (i = 0; i < bits.length; i++) {
        b = bits[i];
        g.save();
        g.globalAlpha = clamp((b.life - b.age) / 0.4, 0, 1);
        g.translate(b.x, b.y);
        g.rotate(b.turn);
        g.fillStyle = b.colour;
        g.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
        g.restore();
      }
      g.textAlign = 'center';
      if (note) {
        a = clamp((NOTE - note.age) / 0.4, 0, 1);
        g.globalAlpha = a;
        label(g, note.title, W / 2, 420, Math.round((note.title.length > 14 ? 84 : 112) * (0.7 + 0.3 * smooth(note.age / 0.14))), note.colour);
        if (note.sub) label(g, note.sub, W / 2, 506, 42, '#ffffff', 700);
        g.globalAlpha = 1;
      } else if (byPhone && hintAge < 2) {
        g.globalAlpha = clamp((2 - hintAge) / 0.3, 0, 1);
        label(g, hint, W / 2, 336, 50, '#8fe0ff');
        g.globalAlpha = 1;
      } else if (untaught() && !trial) {
        // The one thing that must not go wrong, as large as it will go between the pins and the ball.
        label(g, 'Swing \u2013 and keep', W / 2, 300, 68, '#ffd23f');
        label(g, 'hold of the phone!', W / 2, 370, 68, '#ffd23f');
      }
    }

    // Before the first ball of a player with a phone.
    function untaught() { return byPhone && !thrown; }

    function draw(g, now) {
      now = typeof now === 'number' && isFinite(now) ? now : time;
      g.save();
      g.textBaseline = 'middle';
      drawHall(g, now, party);
      drawLane(g, bumpers, party, now);
      if (phase === 'ready') drawGuide(g, now);
      if (ball && ball.gutter && (phase === 'roll' || phase === 'pins')) drawRolling(g, ball, 1);
      drawDeck(g);
      if (ball && phase === 'roll' && !ball.gutter) drawRolling(g, ball, 1);
      if (trial) drawRolling(g, trial, 0.6 * clamp((PRACTICE_END - trial.s) / 3, 0, 1));
      if (phase === 'ready' && !trial) drawHeld(g);
      drawGauge(g);
      if (untaught()) drawHowTo(g, now); else drawInset(g);
      drawCard(g, now);
      drawWords(g);
      g.restore();
    }

    return round;
  }

  // The card: a ball rolls down the lane into the pins, over and over.
  function art(g, w, h, t) {
    var c = (t * 0.4) % 1, k = h / 190, hit = 0.55, i, x, y, u, size, go, p;
    var top = h * 0.36, wide = function (v) { return w * lerp(0.42, 0.13, v); };
    var wall = g.createLinearGradient(0, 0, 0, top);
    wall.addColorStop(0, '#7b2450');
    wall.addColorStop(1, '#2a0f2c');
    g.fillStyle = wall;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#6d3a2c';
    g.fillRect(0, top, w, h - top);
    for (i = 0; i < 2; i++) {
      x = i ? 1 : 1.22;
      g.beginPath();
      g.moveTo(w / 2 - wide(0) * x, h);
      g.lineTo(w / 2 + wide(0) * x, h);
      g.lineTo(w / 2 + wide(1) * x, top);
      g.lineTo(w / 2 - wide(1) * x, top);
      g.closePath();
      g.fillStyle = i ? '#eab56c' : '#1a0d18';
      g.fill();
    }
    g.strokeStyle = 'rgba(120,62,20,0.3)';
    g.lineWidth = 1.5;
    g.beginPath();
    for (i = -2; i <= 2; i++) { g.moveTo(w / 2 + wide(0) * i / 2.5, h); g.lineTo(w / 2 + wide(1) * i / 2.5, top); }
    g.stroke();
    go = clamp((c - hit) / 0.2, 0, 1);
    for (i = 9; i >= 0; i--) {
      p = PIN_SPOT[i];
      x = w / 2 + p.x * 112 * k;
      y = top + 16 * k - p.z * 22 * k;
      var side = p.x > 0 || i === 4 ? 1 : -1;
      drawPin(g, x + side * go * (10 + i * 3) * k, y - Math.sin(go * Math.PI) * (12 + i * 2) * k, 46 * k, side * go * 1.7, 1 - smooth((c - 0.8) / 0.12));
    }
    if (c < hit + 0.08) {
      u = clamp(c / hit, 0, 1);
      u = u * 1.75 / (0.75 + u);                      // quick near by, slower far away
      size = lerp(27, 11, Math.min(u, 1)) * k;
      x = w / 2 + (0.1 - 0.06 * u) * w * Math.sin(u * 2.4);
      y = lerp(h * 0.9, top + 10 * k, u);
      oval(g, x, y + size * 0.9, size, size * 0.25);
      g.fillStyle = 'rgba(40,14,10,0.35)';
      g.fill();
      drawBall(g, x, y, size, t * 9, 1);
    } else if (c < 0.92) {
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.globalAlpha = clamp((0.92 - c) / 0.08, 0, 1);
      label(g, 'STRIKE!', w / 2, h * 0.68, Math.round(34 * k * (0.7 + 0.3 * smooth((c - hit - 0.08) / 0.05))), '#ffd23f');
      g.globalAlpha = 1;
    }
  }

  PS.Bowling = {
    Swing: Swing, tally: tally, Deck: Deck, isSplit: isSplit, PIN_SPOT: PIN_SPOT,
    LANE: LANE, POCKET: POCKET, PER_DEGREE: PER_DEGREE
  };

  PS.registerGame({
    id: 'bowling',
    title: 'Bowling',
    blurb: 'Swing your arm and roll the ball: ten frames, strikes and spares.',
    controls: 'Let your arm hang, swing it back, then forward. \u25c0 \u25b6 move the ball. Keep hold of the phone!',
    keys: 'Press where the ball is to start, drag to where it is to go, let go to roll. Hold longer for speed',
    grip: true,
    sides: true,
    countIn: 5,
    duo: 'turns',
    art: art,
    play: play
  });
})(typeof window !== 'undefined' ? window : globalThis);
