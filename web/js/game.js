// Match logic: serving, rallies, the rules, the bot, and the player's paddle meeting the ball.
//
// The game never reads sensors. Each frame it is handed a `control`, which is simply where the
// player's paddle is right now:
//   { pos: [x, y, z] middle of the blade, q: its orientation, spin: wrist turn rate in rad/s,
//     vel: optional velocity in m/s (else taken from how pos changes),
//     jumps: optional count that changes when the paddle was put somewhere, not moved there }
// (see Controller.control). The paddle does nothing by itself: the ball is hit when it comes
// within reach of the blade, as hard as the blade was moving. What the game does do is have the
// bot play the ball towards where the player holds the paddle (more on easier levels).
//
// Two people can play each other (opts.versus): the second one, the `rival`, then has the bot's side,
// 'ai', and hands in a `control` of their own. Everything about a hand is in the frame of the one
// who holds it, who stands at +z and hits towards -z; `_seen` turns the ball's place and speed into it.
//
// What happened is reported through `events`, which the caller drains:
//   {type:'paddle', who, power, p} {type:'bounce', x, z} {type:'net'} {type:'serve', who} {type:'toss'}
//   {type:'point', winner, reason, hitter} {type:'over', winner}
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var T = PS.TABLE, clamp = PS.clamp, v3 = PS.v3, quat = PS.quat;
  var HALF_L = T.L / 2;

  var AI_Z = -(HALF_L + 0.30);
  var AI_PLANE = AI_Z + 0.18;       // the bot meets the ball here at the latest
  var CONTACT_Y = T.H + 0.30;
  var REST_Y = T.H + 0.25;
  var WIN_SCORE = 11;
  var TOSS_G = PS.G * 0.5;          // a tossed ball floats a little, to give more time to hit it:
  var TOSS_SPEED = 2.2;             // m/s upwards; it rises half a metre and is back in 0.9 s
  var TOSS_FLOOR = T.H + 0.15;      // a tossed ball is hit no lower than this: hit off the table top it
                                    // would look like a ball that had bounced there
  var TOSS_GONE = T.H + 0.03;       // one that is not hit falls to here, and is then back in the hand
  var TOSS_HIGH = T.H + 0.3;        // ... and no higher than this: no serve from up there is a fast one
  var TOSS_AGAIN = 0.4;             // seconds after a toss nobody hit before the next one
  var SERVE_REACH = 0.3;            // a serve is the paddle driven at the ball from within this distance
  var SERVE_TOUCH = 0.12;           // ... or the paddle seen to run into it: this near its middle, the
  var SERVE_NUDGE = 0.3;            // blade is on the ball, and this speed (m/s) will do
  var SERVE_LEFT = 0.5;             // a stroke made early misses if the paddle is this far off when the ball is down
  var SERVE_WEAK = 0.25;            // ... and one weaker than this was no stroke, only the paddle being moved about
  var SERVE_WINDUP = 0.12;          // seconds a serve may wait for the stroke to reach full speed
  var MIN_POWER = 0.06;             // a ball that simply runs into a still paddle
  var TOUCHING = 0.08;              // the ball this near the middle of the blade is hit at once
  var TELEPORT = 0.6;               // a paddle that moved this far in one frame did not sweep there
  var HOME_MEMORY = 1.0;            // seconds over which "where the paddle is held" is averaged
  var SWING_OUT = 0.7;              // seconds after a hit in which it is still away on the stroke, not held
  var REST_POSE = quat.fromAxisAngle([0, 0, 1], -0.5);

  function other(who) { return who === 'player' ? 'ai' : 'player'; }

  // A paddle in somebody's hand.
  // held: someone is controlling the paddle this frame. from: where it was last frame, or null
  // when it has only just appeared (or jumped) and so cannot have swept through anything.
  // vel: how fast the hand is moving it; shown: how fast it is moving on screen, turning included.
  // home: where the paddle has been lately, which is where the ball is played and served to.
  function newHand(who) {
    return {
      who: who, tuning: PS.TUNING,
      pos: PS.PADDLE_REST.slice(), vel: [0, 0, 0], shown: [0, 0, 0], q: REST_POSE, spin: 0,
      held: false, from: null, jumps: undefined, home: PS.PADDLE_REST.slice(),
      gap: null,                    // how far the ball was from the blade a moment ago
      sinceHit: Infinity,           // seconds since this hand last hit the ball
      stroke: null                  // a serve stroke under way: its best power so far, the face's yaw then, its age,
                                    // and whether it was begun while the ball was still too high to hit
    };
  }

  function Game(opts) {
    opts = opts || {};
    this.rng = opts.rng || Math.random;
    this.levelKey = opts.level || 'normal';
    this.ball = new PS.Ball();
    this.player = newHand('player');
    this.rival = opts.versus ? newHand('ai') : null;     // the other person, in the bot's place
    this.hands = this.rival ? [this.player, this.rival] : [this.player];
    this.ai = { x: 0, y: REST_Y, z: AI_Z, swing: 0, targetX: 0, moveAt: 0 };
    this.score = { player: 0, ai: 0 };
    this.firstServer = 'player';
    this.server = 'player';
    this.phase = 'idle';            // idle | serve | rally | point | over
    this.paused = false;
    this.time = 0;                  // game time (scaled by the level), seconds
    this.rally = null;
    this.winner = null;
    this.lastPoint = null;
    this.events = [];
    this._ev = [];
    this.toss = null;               // the server's toss under way: {v: m/s up, y: height it left from, at: time}
    this._holdBall();
  }

  // The hand on that side of the table; null for the bot, which has none.
  Game.prototype.hand = function (who) { return who === 'player' ? this.player : this.rival; };

  // A place or a speed as the holder of a paddle has it, or back from there.
  Game.prototype._seen = function (hand, v) { return hand.who === 'ai' ? PS.flip(v) : v; };

  // Forgets how the ball and the paddles were going at each other.
  Game.prototype._letGo = function (strokes) {
    this.hands.forEach(function (hand) {
      hand.gap = null;
      if (strokes) hand.stroke = null;
    });
  };

  Game.prototype.level = function () { return PS.LEVELS[this.levelKey]; };

  Game.prototype.setLevel = function (key) {
    if (PS.LEVELS[key]) this.levelKey = key;
  };

  Game.prototype.startMatch = function () {
    this.score.player = 0; this.score.ai = 0;
    this.winner = null; this.lastPoint = null; this.paused = false;
    this.firstServer = 'player'; this.server = 'player';
    this.ai.x = 0; this.ai.targetX = 0;
    this.beginServe();
  };

  Game.prototype.beginServe = function () {
    this.phase = 'serve';
    this.rally = null;
    this.serveReadyAt = this.time + 0.8;
    this.aiServeAt = this.time + 1.4;
    this.ball.v = [0, 0, 0]; this.ball.spin = 0; this.ball.floored = false;
    this.ai.targetX = 0; this.ai.moveAt = this.time;
    this._letGo(true);
    this.toss = null;
    this._holdBall();
    this.events.push({ type: 'serve', who: this.server });
  };

  // Before a serve the ball waits: in the air in front of who serves, or at the bot's paddle.
  Game.prototype._holdBall = function () {
    var p = this.ball.p, hand = this.hand(this.server);
    if (hand) {
      var spot = this._seen(hand, PS.serveSpot(hand.home));
      p[0] = spot[0]; p[1] = spot[1]; p[2] = spot[2];
    } else {
      p[0] = this.ai.x; p[1] = CONTACT_Y; p[2] = this.ai.z + 0.1;
    }
  };

  // rivalControl: the other person's, where there is one.
  Game.prototype.update = function (dtReal, control, rivalControl) {
    var i;
    this._followControl(this.player, dtReal, control);
    if (this.rival) this._followControl(this.rival, dtReal, rivalControl);
    if (this.paused) {
      for (i = 0; i < this.hands.length; i++) this.hands[i].from = null;
      this._letGo(true);
      return;
    }
    var dt = dtReal * this.level().timeScale;
    this.time += dt;
    this.ai.swing = Math.max(0, this.ai.swing - dtReal * 4);

    if (this.phase === 'serve') {
      var server = this.hand(this.server);
      this._moveBot(dt);
      if (this.toss) { this._watchServe(server, dt, dtReal); return; }
      this._holdBall();
      if (server) {
        if (this.time >= this.serveReadyAt && this._flicked(server)) this._tossBall();
      } else if (this.time >= this.aiServeAt && Math.abs(this.ai.x) < 0.05) {
        this._aiServe();
      }
      return;
    }
    if (this.phase === 'rally') {
      this._advance(dt);
    } else if (this.phase === 'point') {
      this._advance(dt);              // the dead ball keeps rolling
      if (this.time >= this.nextAt) {
        if (this.winner) {
          this.phase = 'over';
          this.events.push({ type: 'over', winner: this.winner });
        } else {
          this.beginServe();
        }
      }
    }
    this._moveBot(dt);
  };

  // A person's paddle is wherever the control says, and moves as fast as that changes.
  Game.prototype._followControl = function (pl, dtReal, control) {
    if (!control || !control.pos) {
      pl.held = false; pl.from = null; pl.vel = [0, 0, 0]; pl.shown = [0, 0, 0]; pl.spin = 0;
      pl.pos = PS.PADDLE_REST.slice(); pl.q = REST_POSE; pl.home = PS.PADDLE_REST.slice();
      return;
    }
    var prev = pl.held && control.jumps === pl.jumps ? pl.pos : null;
    var next = control.pos.slice();
    pl.jumps = control.jumps;
    if (prev && dtReal > 0 && v3.len(v3.sub(next, prev)) < TELEPORT) {
      pl.from = prev;
      // Averaged over a few frames: one frame's difference of a jittery position is too noisy.
      // By the phone's own clock where there is one: after a hitch in the Wi-Fi the paddle covers in
      // one frame what took the hand many.
      pl.shown = control.shown ? control.shown.slice() : v3.lerp(pl.shown, v3.scale(v3.sub(next, prev), 1 / dtReal), 0.5);
      pl.vel = control.vel ? control.vel.slice() : pl.shown.slice();
      // A stroke is not where the paddle is held: the bot would play its return to where the last
      // one ended, and the player is back at ready by then.
      pl.sinceHit += dtReal;
      if (!this.toss && pl.sinceHit > SWING_OUT) pl.home = v3.lerp(pl.home, next, 1 - Math.exp(-dtReal / HOME_MEMORY));
    } else {
      pl.from = null;
      pl.vel = [0, 0, 0];
      pl.shown = [0, 0, 0];
      pl.home = next.slice();
    }
    pl.pos = next;
    pl.q = control.q || REST_POSE;
    pl.spin = control.spin || 0;
    pl.tuning = control.tuning || PS.TUNING;
    pl.held = true;
  };

  // A serve takes two actions, as at a real table. First any quick move of the paddle, whichever
  // way it goes, tosses the ball up. Then the ball is hit as it comes down. One that is not hit
  // costs nothing: it goes back to waiting in front of the player.
  Game.prototype._flicked = function (pl) {
    return pl.held && !!pl.from && Math.max(v3.len(pl.vel), v3.len(pl.shown)) >= pl.tuning.serveSpeed;
  };

  Game.prototype._tossBall = function () {
    this.toss = { v: TOSS_SPEED, y: this.ball.p[1], at: this.time };
    this._letGo(true);
    this.events.push({ type: 'toss' });
  };

  // Seconds from the toss until the ball is back at the height it left from.
  Game.prototype.tossTime = function () { return 2 * TOSS_SPEED / TOSS_G; };

  // True when the paddle is being driven at the tossed ball from close by: that is a serve. It
  // is driven by the hand's own movement (vel) or by turning the phone, which carries the paddle
  // on screen (shown) with hardly any movement of the hand. The player sees the paddle go through
  // the ball either way. Turning counts only if it takes the paddle clearly towards the net: coming
  // back to ready from a reach may lead through the ball too, and is no serve.
  Game.prototype._drivenAtBall = function (pl) {
    if (!pl.held || !pl.from) return false;
    var rel = v3.sub(this._seen(pl, this.ball.p), pl.pos), dist = v3.len(rel), near = Math.max(dist, 0.05);
    if (dist < SERVE_REACH && v3.dot(pl.vel, rel) >= pl.tuning.serveSpeed * near) return true;
    if (-pl.shown[2] < 0.25 * v3.len(pl.shown)) return false;
    var speed = v3.dot(pl.shown, rel) / near;
    return (dist < SERVE_TOUCH && speed >= SERVE_NUDGE) || (dist < SERVE_REACH && speed >= pl.tuning.serveSpeed);
  };

  // The serve goes once the paddle driven at the ball stops speeding up (or shortly after, if it
  // keeps on), so that it carries the power of the whole stroke and not of its first moment.
  Game.prototype._watchServe = function (pl, dt, dtReal) {
    var stroke = pl.stroke, toss = this.toss, p = this.ball.p;
    p[1] += toss.v * dt - TOSS_G * dt * dt / 2;
    toss.v -= TOSS_G * dt;
    if (toss.v > 0) return;                            // still on its way up
    var down = p[1] <= TOSS_FLOOR;
    if (!stroke && down) {
      if (p[1] > TOSS_GONE) return;                    // too late to hit it
      this.toss = null;
      this.serveReadyAt = this.time + TOSS_AGAIN;
      this._holdBall();
      return;
    }
    var power = clamp(Math.max(this._hitPower(pl), -pl.shown[2] / pl.tuning.powerSpeed), 0, 1);
    var high = p[1] > TOSS_HIGH;
    if (stroke && stroke.early && !high) {
      // The ball has come down to a stroke made while it was still up there.
      stroke.early = false;
      if (stroke.power < SERVE_WEAK || v3.len(v3.sub(this._seen(pl, p), pl.pos)) > SERVE_LEFT) stroke = pl.stroke = null;
    }
    if (!stroke) {
      // Driven at from close by, or met like any other ball; but a paddle merely held there, as
      // the flick for the toss may have left it, serves nothing.
      var met = this._bladeMeetsBall(pl, 1) && Math.max(v3.len(pl.vel), v3.len(pl.shown)) >= SERVE_NUDGE;
      if (this._drivenAtBall(pl) || met) pl.stroke = { power: power, yaw: this._faceYaw(pl), age: 0, early: high };
      return;
    }
    stroke.age += dtReal;
    if (power > stroke.power) { stroke.power = power; stroke.yaw = this._faceYaw(pl); }
    // However late the stroke, the ball does not wait for it further down.
    if (down) p[1] = TOSS_FLOOR;
    // Nor is it hit while still high up: a stroke made early keeps its power and its direction
    // until the ball is down.
    if (down || (!high && (power < stroke.power * 0.9 || stroke.age >= SERVE_WINDUP))) this._playerServe(stroke.power, stroke.yaw, pl);
  };

  // True when the ball has just come as near to the blade as it is going to and that is within
  // reach of it (or the ball is right on the blade). However the blade is turned: a real blade
  // met edge-on would miss, but nobody can see their own phone's edge on a TV. `f` is how far
  // through this frame's movement of the paddle to look (1 = where it is now).
  Game.prototype._bladeMeetsBall = function (pl, f) {
    if (!pl.held || !pl.from) { pl.gap = null; return false; }
    var gap = v3.len(v3.sub(this._seen(pl, this.ball.p), v3.lerp(pl.from, pl.pos, f)));
    var was = pl.gap;
    pl.gap = gap;
    if (gap < TOUCHING) return true;
    return was !== null && gap > was && was < pl.tuning.hitRadius;
  };

  // 0..1 from how fast the paddle is going towards the net or the way its face looks; a flick of
  // the wrist counts too, as long as the paddle is not being pulled away.
  Game.prototype._hitPower = function (pl) {
    var face = quat.rotate(pl.q, [0, 0, 1]);
    if (face[2] > 0) face = v3.scale(face, -1);
    var into = Math.max(-pl.vel[2], v3.dot(pl.vel, face));
    var flick = pl.vel[2] < 0.5 ? (pl.spin - 2.5) / 6 : 0;
    return clamp(Math.max(into / pl.tuning.powerSpeed, flick), MIN_POWER, 1);
  };

  Game.prototype._advance = function (dt) {
    var steps = Math.max(1, Math.ceil(dt / PS.STEP)), h = dt / steps, ev = this._ev, i, j, hand;
    for (i = 0; i < steps; i++) {
      ev.length = 0;
      PS.stepBall(this.ball, h, ev);
      for (j = 0; j < ev.length; j++) this._onBallEvent(ev[j]);
      if (this.phase !== 'rally') continue;
      if (!this.rival) this._aiCheck();
      for (j = 0; j < this.hands.length; j++) {
        hand = this.hands[j];
        if (!this.canHit(hand.who)) hand.gap = null;
        else if (this._bladeMeetsBall(hand, (i + 1) / steps)) this._playerHit(this._hitPower(hand), hand);
      }
      var p = this.ball.p, r = this.rally;
      // Where an unreturned ball dropped below table height says whether it was long or wide.
      if (!r.exit && this.ball.v[1] < 0 && p[1] < T.H) r.exit = [p[0], p[2]];
      if (Math.abs(p[0]) > 5 || p[2] > 4.5 || p[2] < (this.rival ? -4.5 : -6)) this._dead();
    }
  };

  function newRally(hitter, isServe) {
    return {
      lastHitter: hitter, isServe: isServe, serveBounced: false,
      bounces: 0,             // bounces on the receiver's half since the hit
      net: false, aiChecked: false,
      exit: null              // [x, z] where the ball fell below table height
    };
  }

  // The ball is that side's to hit: the other one sent it and it has bounced once on this half.
  Game.prototype.canHit = function (who) {
    var r = this.rally;
    return !!r && this.phase === 'rally' && r.lastHitter === other(who) && r.bounces === 1;
  };
  Game.prototype.playerCanHit = function () { return this.canHit('player'); };

  // The way the paddle's face looks to the side, in radians to the right.
  Game.prototype._faceYaw = function (pl) { return PS.aimOf(quat.rotate(pl.q, [0, 0, 1])).yaw; };

  // Nobody can run after a ball in front of a TV. The bot plays to where the paddle is held, as far as
  // the level's `feed` and their own say; so does a person's shot at another one, from the way it was aimed.
  // The rest of it stays theirs: how hard it is, and whether it is long, wide or in the net.
  Game.prototype._assist = function (pl) {
    return this.rival ? clamp(this.level().feed * this.hand(other(pl.who)).tuning.feed, 0, 1) : 0;
  };

  // A serve is hit like any other ball: it goes the way the face looks and as hard as the stroke
  // was, only by way of the server's own half (PS.playerServe).
  Game.prototype._playerServe = function (power, yaw, pl) {
    pl = pl || this.player;
    var b = this.ball, p0 = this._seen(pl, b.p), assist = this._assist(pl);
    if (yaw === undefined) yaw = this._faceYaw(pl);
    if (assist > 0) yaw = PS.lerp(yaw, PS.yawTowards(p0, this._feedTo(other(pl.who), pl)), assist);
    this.toss = null;
    b.v = this._seen(pl, PS.playerServe(p0, power, yaw));
    b.spin = 0;
    this._afterPlayerHit(power, true, pl);
  };

  Game.prototype._playerHit = function (power, pl) {
    pl = pl || this.player;
    var b = this.ball, assist = this._assist(pl);
    var aim = PS.aimOf(quat.rotate(pl.q, [0, 0, 1]));
    var shot = PS.playerShot(this._seen(pl, b.p), {
      power: power, yaw: aim.yaw, elev: aim.elev,
      brush: pl.vel[2] < 0 ? clamp(pl.vel[1] / 2, -1, 1) : 0,
      towards: assist > 0 ? this._feedTo(other(pl.who), pl) : null, assist: assist
    });
    b.v = this._seen(pl, shot.v); b.spin = shot.spin;
    this._afterPlayerHit(power, false, pl);
  };

  Game.prototype._afterPlayerHit = function (power, isServe, pl) {
    var b = this.ball;
    this.phase = 'rally';
    this.rally = newRally(pl.who, isServe);
    pl.sinceHit = 0;
    this._letGo(false);
    this.events.push({ type: 'paddle', who: pl.who, power: power, p: b.p.slice() });
    if (this.rival) return;

    // The bot reads the shot, then starts moving after its reaction time.
    var lv = this.level();
    var meet = PS.predict(b, 3, function (ball, bounces) {
      var last = bounces.length ? bounces[bounces.length - 1] : null;
      return !!last && last.side === 'ai' && (ball.p[2] <= AI_PLANE || ball.v[1] < 0);
    });
    if (meet) this.ai.targetX = meet.p[0] + PS.gauss(this.rng) * 0.04;
    this.ai.moveAt = this.time + lv.reaction;
  };

  // Where a ball is played to for the one on that side to reach it: where that paddle is held. As the
  // hitter has it (`by`, a hand), or in the world.
  Game.prototype._feedTo = function (who, by) {
    var pl = this.hand(who);
    if (!pl.held) return null;
    var at = [clamp(pl.home[0], -0.75, 0.75), clamp(pl.home[1], T.H + 0.1, T.H + 0.45), clamp(pl.home[2], HALF_L + 0.05, HALF_L + 0.9)];
    return by ? this._seen(by, this._seen(pl, at)) : at;
  };

  Game.prototype._aiServe = function () {
    var b = this.ball;
    var shot = PS.aiServe(b.p, this.rng, this.level(), this._feedTo('player'), this.player.tuning);
    b.v = shot.v; b.spin = shot.spin;
    this._afterAiHit(true, 0.4);
  };

  Game.prototype._aiCheck = function () {
    var r = this.rally, b = this.ball;
    if (r.lastHitter !== 'player' || r.bounces !== 1 || r.aiChecked) return;
    if (b.p[2] > AI_PLANE && b.v[1] >= 0) return;
    r.aiChecked = true;
    var lv = this.level();
    var speed = Math.sqrt(b.v[0] * b.v[0] + b.v[2] * b.v[2]);
    var whiff = lv.whiff * (speed / 6) * (speed / 6);
    if (Math.abs(this.ai.x - b.p[0]) > lv.reach || this.rng() < whiff) return;   // beaten
    var shot = PS.aiShot(b.p, lv, this.rng, this._feedTo('player'), this.player.tuning);
    b.v = shot.v; b.spin = shot.spin;
    this._afterAiHit(false, 0.5);
  };

  Game.prototype._afterAiHit = function (isServe, power) {
    var b = this.ball;
    this.phase = 'rally';
    this.rally = newRally('ai', isServe);
    this._letGo(false);
    this.ai.swing = 1;
    this.ai.y = b.p[1];
    this.ai.targetX = this.ai.x * 0.3;                 // drift back towards the middle
    this.ai.moveAt = this.time + 0.15;
    this.events.push({ type: 'paddle', who: 'ai', power: power, p: b.p.slice() });
  };

  Game.prototype._onBallEvent = function (e) {
    var r = this.rally;
    if (e.type === 'net') {
      if (r && this.phase === 'rally') r.net = true;
      this.events.push({ type: 'net' });
      return;
    }
    if (e.type === 'floor') {
      if (this.phase === 'rally') this._dead();
      return;
    }
    if (!e.soft) this.events.push({ type: 'bounce', x: e.x, z: e.z });
    if (this.phase !== 'rally') return;
    var hitter = r.lastHitter;
    if (r.isServe && !r.serveBounced) {
      // A serve has to bounce on the server's own half first.
      if (e.side === hitter) r.serveBounced = true;
      else this._award(other(hitter), 'fault');
      return;
    }
    if (e.side === hitter) {
      this._award(other(hitter), r.net ? 'net' : 'short');
      return;
    }
    r.bounces++;
    if (r.bounces >= 2) this._award(hitter, 'double');
  };

  // The ball left play without being returned.
  Game.prototype._dead = function () {
    var r = this.rally, hitter = r.lastHitter;
    if (r.bounces >= 1) { this._award(hitter, 'miss'); return; }
    var at = r.exit || [this.ball.p[0], this.ball.p[2]];
    var reason = 'long';
    if (r.net) reason = 'net';
    else if (Math.abs(at[0]) - T.W / 2 > Math.abs(at[1]) - HALF_L) reason = 'wide';
    this._award(other(hitter), reason);
  };

  Game.prototype._award = function (winner, reason) {
    var s = this.score;
    s[winner]++;
    this.phase = 'point';
    this.nextAt = this.time + 1.7;
    this.lastPoint = { winner: winner, reason: reason, hitter: this.rally.lastHitter };
    this.events.push({ type: 'point', winner: winner, reason: reason, hitter: this.rally.lastHitter });
    if ((s.player >= WIN_SCORE || s.ai >= WIN_SCORE) && Math.abs(s.player - s.ai) >= 2) {
      this.winner = winner;
      return;
    }
    // Two serves each; from 10-all, one each.
    var total = s.player + s.ai;
    var turn = (s.player >= WIN_SCORE - 1 && s.ai >= WIN_SCORE - 1) ? total : Math.floor(total / 2);
    this.server = turn % 2 === 0 ? this.firstServer : other(this.firstServer);
  };

  function approach(cur, target, maxStep) {
    var d = target - cur;
    return Math.abs(d) <= maxStep ? target : cur + (d > 0 ? maxStep : -maxStep);
  }

  Game.prototype._moveBot = function (dt) {
    var ai = this.ai, r = this.rally, b = this.ball, lv = this.level();
    var y = REST_Y;
    if (this.phase === 'rally' && r.lastHitter === 'player' && b.p[2] < 0) y = b.p[1];
    if (this.time >= ai.moveAt) ai.x = approach(ai.x, clamp(ai.targetX, -1.4, 1.4), lv.paddleSpeed * dt);
    ai.y = approach(ai.y, clamp(y, T.H + 0.08, T.H + 0.7), 2.5 * dt);
  };

  // The game as the one on that side has it: with the ball coming from the far end, and themselves for
  // the player. Only to look at: what the renderer and AutoPlayer need of it.
  Game.prototype.seenBy = function (who) {
    if (who === 'player') return this;
    var r = this.rally, ball = this.ball.clone();
    ball.p = PS.flip(ball.p); ball.v = PS.flip(ball.v);
    // The same one for as long as the rally is: that is how a new one is told.
    if (this._mirrored !== r) {
      this._mirrored = r;
      this._mirror = r ? { lastHitter: other(r.lastHitter) } : null;
    }
    return {
      ball: ball, player: this.rival, rival: this.player, rally: this._mirror, phase: this.phase, time: this.time,
      server: other(this.server), toss: this.toss, serveReadyAt: this.serveReadyAt, tossTime: this.tossTime
    };
  };

  PS.Game = Game;

  // Plays the player's side by moving a paddle like anyone else would: the attract mode, and
  // what the tests drive the game with. It carries the paddle to where the ball will be and
  // pushes it forward through the ball.
  var STROKE = 0.45;                // metres the paddle travels forward in a stroke
  var WAIT = [0, PS.PADDLE_REST[1], PS.PADDLE_REST[2] + 0.35];   // where it stands between strokes
  function AutoPlayer(rng) {
    this.rng = rng || Math.random;
    this.forRally = undefined;
    this.plan = null;
    this.pos = WAIT.slice();
    this.lastTime = null;
  }
  AutoPlayer.prototype.control = function (game) {
    var rest = WAIT, g = this.rng;
    if (this.forRally !== game.rally || !this.plan) {
      this.forRally = game.rally;
      var power = 0.25 + 0.5 * g();
      this.plan = {
        yaw: (g() - 0.5) * 0.6, elev: (g() - 0.5) * 0.4,
        speed: 1 + 4.5 * power,             // of the stroke, m/s of game time
        meet: null, at: 0
      };
      if (game.rally && game.rally.lastHitter === 'ai') {
        // Where and when the ball will come through, a little in front of the resting paddle.
        var meet = PS.predict(game.ball, 3, function (ball, bounces) {
          var last = bounces.length ? bounces[bounces.length - 1] : null;
          return !!last && last.side === 'player' && ball.p[2] >= rest[2] - STROKE / 2;
        });
        if (meet) {
          this.plan.meet = meet.p; this.plan.at = game.time + meet.t;
          if (g() < 0.1) meet.p[0] += g() < 0.5 ? 0.4 : -0.4;      // now and then it misjudges one
        }
      }
    }
    var plan = this.plan, tx = rest[0], ty = rest[1], strokeFrom = Infinity;
    var takes = STROKE / plan.speed;
    if (game.phase === 'serve' && game.server === 'player') {
      // One stroke tosses the ball, the next hits it on its way down.
      tx = game.ball.p[0]; ty = game.toss ? game.toss.y : game.ball.p[1];
      strokeFrom = game.toss ? game.toss.at + game.tossTime() - takes / 2 : game.serveReadyAt + 0.3;
    } else if (plan.meet && game.phase === 'rally' && game.rally.lastHitter === 'ai') {
      tx = plan.meet[0]; ty = plan.meet[1];
      strokeFrom = plan.at - takes / 2;       // half-way through the stroke as the ball arrives
    }
    var dt = this.lastTime === null ? 0 : Math.max(0, game.time - this.lastTime);
    this.lastTime = game.time;
    var reach = clamp((game.time - strokeFrom) / takes, 0, 1);
    this.pos[0] = approach(this.pos[0], tx, 4 * dt);
    this.pos[1] = approach(this.pos[1], ty, 3 * dt);
    this.pos[2] = reach > 0 ? rest[2] - STROKE * reach : approach(this.pos[2], rest[2], 2 * dt);
    return { pos: this.pos.slice(), q: PS.poseFromAim(plan.yaw, plan.elev), spin: 0 };
  };
  PS.AutoPlayer = AutoPlayer;
})(typeof window !== 'undefined' ? window : globalThis);
