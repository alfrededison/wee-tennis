// Splash Run, what the player's body does: jogging on the spot, standing still, a jump, and in a
// boss fight a lean and a shake. See splash-run.js for the game that is played with them.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var SR = PS.SplashRun = PS.SplashRun || {};
  var clamp = PS.clamp;
  var DEG = Math.PI / 180, G = 9.81;

  // ---- what the player's body does --------------------------------------------------------------
  //
  // The moves are told apart by what they are made of. A jog is the ground pushing the body up and
  // letting it down again, step after step: the phone is pushed about for as long as the feet go,
  // and is left alone soon after they stop. In a jump the phone falls freely with the player, for
  // longer than any step leaves the ground. A lean is how the phone is tilted sideways, which it
  // knows well and which a shake only trembles about. A shake is acceleration to and fro.
  // The body works all of them out all the time: it does not know which the game is asking for.
  //
  // The numbers were chosen against made-up players (tests/web/splash-run-body.test.js) and one real
  // one, who takes steps to the side in tests/web/recorded/bowling.json and plays this game in
  // tests/web/recorded/splash-run.json.

  // Longest step anything is summed over, and the silence after which what was under way is forgotten.
  var MAX_STEP = 0.1, LOST = 0.5;

  // ---- jogging ----
  // How hard the phone is pushed (m/s^2) by a jog that counts in full; PS.TUNING.jog scales it.
  // The real player's footfall in a gentle step to the side pushes it by 3 to 5.6 for a third of a
  // second and by 1 to 2.5 for another third after it, and standing as still as he can by 0.3.
  // His jog pushes it by 5 to 25; while he only took the phone up or shifted his hold on it, she
  // ran by herself with 2.5 here. A soft march (3 cm up and down) needs the slider turned down.
  var JOG = 4.5;
  // The share of a push sideways, forward or back that counts. Feet push up and down; swaying,
  // leaning and shifting from one leg to the other go sideways.
  var JOG_SIDE = 0.5;
  // Seconds a push goes on counting. Within a step the push passes through nothing twice, as it
  // turns from up to down and back: this bridges that, and is the least it takes her to stop.
  var JOG_BRIDGE = 0.15;
  // Seconds of pushes on end, as hard as JOG, before she runs: a jolt, or a press on the screen,
  // is over sooner. Softer pushes have to go on for longer (half as hard: four times as long).
  var JOG_START = 0.25;
  // A push of less than this share of JOG is none: she neither starts on it nor carries on.
  // And she stops when the pushes fall to this share of the least they were at any moment of the
  // last JOG_STRIDE seconds (two steps of the slowest jog, a whole swing of the arm): after a hard
  // jog the body goes on settling for half a second, as hard as a soft march pushes, and that is
  // no longer jogging.
  var JOG_LET_UP = 0.4, JOG_STRIDE = 1.05;
  // Seconds after a jump has landed in which she runs on whatever the phone feels: the player
  // lands, gathers and jogs on.
  var JOG_LANDED = 0.35;
  // Seconds the pace shown is averaged over.
  var PACE_SMOOTH = 0.2;

  // ---- a lean ----
  // Degrees of lean that do nothing (nobody stands quite straight), and seconds it is averaged over,
  // to take the trembling of a shake out. PS.TUNING.lean is the lean that counts in full.
  var LEAN_FREE = 4, LEAN_SMOOTH = 0.1;
  // Upright is how the phone is held when the player stands easy. Learnt over UPRIGHT_LEARN seconds
  // while the phone is less than UPRIGHT_NEAR off it; a hold further off than that is a lean, until
  // it has lasted, quite still, for UPRIGHT_ANEW seconds: then the phone is held another way.
  // In practice (the round counts in, a boss arrives) the player is taking the phone up, perhaps
  // from a jog with the arm swinging: PRACTICE_ANEW will do. And whoever does not stand still then
  // is upright as he was on average, over about the last UPRIGHT_MEAN seconds of it: the real
  // player took the phone up flat, ran with it on end and its screen to the side, and never held
  // it still, so that all of the fight was one long lean to the left.
  var UPRIGHT_LEARN = 5, UPRIGHT_NEAR = 5 * DEG, UPRIGHT_ANEW = 5, PRACTICE_ANEW = 0.5, STILL = 0.5, UPRIGHT_MEAN = 0.5;
  // A full lean to one side for this many seconds is no dodge: the phone is held another way.
  var LEAN_STUCK = 3;

  // ---- a shake ----
  // Acceleration (m/s^2) that makes a shake; a step or a lean gives 3 to 6. PS.TUNING.shake scales it.
  var SHAKE = 9;
  // A shake goes there and back, and only the way there is a squirt: the next one comes once the
  // hand has been pushed the other way, or after SHAKE_NEW seconds of no such push.
  var SHAKE_NEW = 0.4, SHAKE_GAP = 0.11;

  // ---- a jump ----
  // The phone is falling from when its upward acceleration drops below FALL_LEAST (in free fall it
  // is -9.8) until it is back above FALL_OVER, and freely if that came to between FALL_MOST and
  // FALL_MEAN on average: the arm is a spring that goes on bobbing in the air, but about -9.8.
  // Harder down than gravity for that long is the hand.
  var FALL_LEAST = -5.5, FALL_OVER = -2.5, FALL_MOST = -14, FALL_MEAN = -8.5;
  // Seconds of it that make a jump. A jogging step is in the air for 0.17 s at the very most, and
  // the phone falls for 0.06 s more as the foot leaves the ground and comes down again; a jump
  // 8 cm high is in the air for 0.26 s. There is very little room between the two.
  var FALL_FOR = 0.245;
  // In the air nothing pushes the phone, so nothing changes how fast it turns either: a turn rate
  // that has changed by this much (rad/s) since the fall began is an arm swinging down, or a wrist
  // shaking, and no fall. A runner whose arm swings is taken to jump by any more than this; the real
  // player, the phone upright in one hand, is seen to jump by this and not by 3.
  var FALL_TURN = 3.3;
  // The speed upwards (m/s) a push shortly before has to have given, so that a hand let drop is no
  // jump: a jump 8 cm high has 1.25. It is the acceleration summed, and let go of over PUSH_FADE seconds.
  var PUSH = 0.6, PUSH_FADE = 0.6;
  // A hard push tells a jump much sooner. The real player pushes off with 2.5 to 3.6 m/s, summed
  // over the last LEAP_OVER seconds before the fall, and with 0.6 to 2 in a step of a jog; in the
  // hardest jogs, with up to 4.5, the arm turns the phone by 5.4 rad/s and more within the fall,
  // and in a jump by 4.7 at the most. After such a push LEAP_FOR seconds of falling will do.
  var LEAP_PUSH = 2.4, LEAP_OVER = 0.3, LEAP_TURN = 5, LEAP_FOR = 0.22, LEAP_MOST = -20;
  // There is no other jump for this long after one: the landing throws the phone up and down again.
  var JUMP_AGAIN = 0.7;
  // The landing of a jump is no shake, for this long after the jump was seen.
  var LANDING = 0.55;

  function Body() {
    this._up = null;              // the way up, by the phone's own axes, when the player stands upright
    this.jumps = this.shakes = 0; // how many there have been
    this.reset();
  }

  // Forgets the move under way, not how the phone is held.
  Body.prototype.reset = function () {
    this.running = false;         // jogging on the spot now
    this.pace = 0;                // how hard: 1 is the least that runs, about 2 an ordinary jog
    this.tilt = 0;                // radians to the right of upright
    this.lean = 0;                // the same as a share of full speed, -1..1
    this._pushes = [];            // the last JOG_STRIDE seconds: { t, push: m/s^2, level: the most of the JOG_BRIDGE up to it, up: m/s it was given upwards }
    this._busy = 0;               // seconds of pushes on end while she stands, the soft ones counted for less
    this._runOn = -9;             // she runs on until then, whatever comes (a jump)
    this._still = 0;
    this._mean = null;            // the way up by the phone's own axes, averaged over UPRIGHT_MEAN
    this._stuck = 0;              // seconds of a full lean to one side on end
    this._dir = null;             // the way the last shake went, and whether it has come back since
    this._back = true;
    this._shookAt = -9;
    this._jumpAt = -9;
    this._rise = 0;               // m/s upwards now,
    this._top = 0;                // ... and the most it has been of late
    this._fall = 0;               // seconds the phone has been falling
    this._lost = 0;               // m/s it has lost in that fall
    this._spin = null;            // how fast the phone was turning as that fall began, rad/s about the game's axes
    this._aloft = false;          // this fall has been called a jump
    this._hard = false;           // ... and came after a push hard enough for one
  };

  // Takes one motion sample in (PS.motionOf). `practice`: the round is counting in, or a boss arrives.
  // Returns { shot, jump }: whether one has just been made.
  Body.prototype.feed = function (s, practice) {
    var got = { shot: false, jump: false }, q = s && s.q, dt = s && s.dt;
    if (!q || !isFinite(q[0] + q[1] + q[2] + q[3]) || !isFinite(s.t)) return got;
    var up = PS.quat.rotate(PS.quat.conj(q), [0, 1, 0]);
    if (!this._up) this._up = up;
    if (this._t !== undefined && Math.abs(s.t - this._t) >= LOST) this.reset();
    this._t = s.t;
    if (!(dt > 0 && dt <= MAX_STEP)) return got;
    this._tuning = s.tuning || PS.TUNING;
    var a = s.accel, w = s.omega;
    if (!w || !isFinite(w[0] + w[1] + w[2])) w = null;
    this._leaning(q, up, w, dt, practice);
    if (!a || !isFinite(a[0] + a[1] + a[2])) return got;
    got.jump = this._jumping(a, w, s.t, dt);
    this._jogging(a, s.t, dt);
    got.shot = this._shaking(a, s.t);
    if (got.jump) this.jumps++;
    if (got.shot) this.shakes++;
    return got;
  };

  Body.prototype._jogging = function (a, t, dt) {
    var need = JOG * (this._tuning.jog > 0 ? this._tuning.jog : 1), least = JOG_LET_UP * need;
    var w = this._pushes, i, most = 0, low = G;
    var side = JOG_SIDE * Math.sqrt(a[0] * a[0] + a[2] * a[2]);
    w.push({ t: t, push: Math.sqrt(a[1] * a[1] + side * side), level: 0, up: a[1] * dt });
    while (t - w[0].t > JOG_STRIDE) w.shift();
    for (i = w.length - 1; i >= 0 && t - w[i].t <= JOG_BRIDGE; i--) most = Math.max(most, w[i].push);
    // What the pushes before these never fell below.
    for (; i >= 0; i--) low = Math.min(low, w[i].level);
    // In the air the phone reads G, however hard the jog: more than that says nothing more.
    var level = w[w.length - 1].level = Math.min(most, G);
    if (!this.running) {
      this._busy = level >= least ? this._busy + dt * Math.min(1, level * level / (need * need)) : 0;
      if (this._busy >= JOG_START) this.running = true;
    } else if (level < Math.max(least, JOG_LET_UP * low) && t >= this._runOn) {
      this.running = false;
      this._busy = 0;
    }
    // Up to the least push that counts, the push itself; above it the cube root, so that the bar
    // has room for a march and a sprint alike.
    var share = most / least;
    this.pace += ((share < 1 ? share : Math.pow(share, 1 / 3)) - this.pace) * (1 - Math.exp(-dt / PACE_SMOOTH));
  };

  // The direction a share of the way from a to b.
  function towards(a, b, share) {
    var c = PS.v3.lerp(a, b, share), n = PS.v3.len(c);
    return n > 1e-6 ? PS.v3.scale(c, 1 / n) : b;
  }

  Body.prototype._leaning = function (q, up, omega, dt, practice) {
    // Where the player's own up points now: how far that is to the side.
    var h = PS.quat.rotate(q, this._up), now = Math.asin(clamp(h[0], -1, 1)), was = this.lean;
    var turning = omega ? Math.sqrt(omega[0] * omega[0] + omega[1] * omega[1] + omega[2] * omega[2]) : 0;
    this._still = turning < STILL ? this._still + dt : 0;
    this._mean = this._mean ? towards(this._mean, up, 1 - Math.exp(-dt / UPRIGHT_MEAN)) : up;
    if (this._still >= (practice ? PRACTICE_ANEW : UPRIGHT_ANEW)) {
      this._up = up;
      this._still = now = this.tilt = 0;
    } else if (practice || this._stuck >= LEAN_STUCK) {
      this._up = this._mean;
      this._stuck = 0;
    } else if (Math.abs(now) < UPRIGHT_NEAR) {
      this._up = towards(this._up, up, 1 - Math.exp(-dt / UPRIGHT_LEARN));
    }
    this.tilt += (now - this.tilt) * (1 - Math.exp(-dt / LEAN_SMOOTH));
    var most = Math.max(LEAN_FREE + 1, this._tuning.lean), over = Math.abs(this.tilt) / DEG - LEAN_FREE;
    this.lean = over <= 0 ? 0 : (this.tilt < 0 ? -1 : 1) * Math.min(1, over / (most - LEAN_FREE));
    this._stuck = Math.abs(this.lean) === 1 && this.lean === was ? this._stuck + dt : 0;
  };

  Body.prototype._shaking = function (a, t) {
    var size = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]), d = this._dir;
    if (size < SHAKE * this._tuning.shake) return false;
    var same = d ? (a[0] * d[0] + a[1] * d[1] + a[2] * d[2]) / size : 1;
    if (d && same < -0.3) this._back = true;
    if (t - this._shookAt > SHAKE_NEW) this._back = true;
    else if (same < 0.3) return false;
    if (!this._back || t - this._shookAt < SHAKE_GAP) return false;
    // The landing of a jump is no shake.
    if (t - this._jumpAt < LANDING) return false;
    this._dir = [a[0] / size, a[1] / size, a[2] / size];
    this._back = false;
    this._shookAt = t;
    return true;
  };

  // The speed upwards (m/s) the phone has been given in the last LEAP_OVER seconds.
  Body.prototype._pushed = function (t) {
    var w = this._pushes, sum = 0;
    for (var i = w.length - 1; i >= 0 && t - w[i].t <= LEAP_OVER; i--) sum += Math.max(0, w[i].up);
    return sum;
  };

  Body.prototype._jumping = function (a, w, t, dt) {
    var y = a[1], seen = false, was = this._spin, swung = 0, mean;
    if (this._fall && was && w) {
      swung = Math.sqrt(Math.pow(w[0] - was[0], 2) + Math.pow(w[1] - was[1], 2) + Math.pow(w[2] - was[2], 2));
    }
    var falling = this._fall ? y <= FALL_OVER && swung <= (this._hard ? LEAP_TURN : FALL_TURN) : y <= FALL_LEAST;
    if (falling) {
      if (!this._fall) {
        this._hard = this._pushed(t) >= LEAP_PUSH;
        this._spin = w ? w.slice() : null;
        this._lost = 0;
      }
      this._fall += dt;
      this._lost += y * dt;
      mean = this._lost / this._fall;
      if (this._fall >= (this._hard ? LEAP_FOR : FALL_FOR)) {
        // Let down too gently for that long, the phone is being carried: the fall is over.
        if (mean > FALL_MEAN) {
          falling = false;
        } else if (!this._aloft && mean >= (this._hard ? LEAP_MOST : FALL_MOST) && this._top >= PUSH && t - this._jumpAt >= JUMP_AGAIN) {
          seen = this._aloft = true;
          this._jumpAt = t;
          this._runOn = t + 9;    // she runs on until the fall has ended, and JOG_LANDED more
        }
      }
    }
    if (!falling && this._fall) {
      if (this._aloft) this._runOn = t + JOG_LANDED;
      this._fall = 0;
      this._aloft = false;
    }
    this._rise = (this._rise + y * dt) * Math.exp(-dt / PUSH_FADE);
    this._top = Math.max(this._rise, this._top * Math.exp(-dt / PUSH_FADE));
    return seen;
  };

  SR.Body = Body;
})(typeof window !== 'undefined' ? window : globalThis);
