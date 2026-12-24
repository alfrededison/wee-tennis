// The game library: what a game is, the list of them, where the phone points, and the host that
// runs the arcade games.
//
// A game is a file in games/ that registers itself with PS.registerGame({...}):
//   id        short name: the address's #hash, and what the phone's `game` command carries
//   title     on its card, in the HUD and on the phone
//   blurb     one line for its card
//   art       function (g, w, h, t): draws the card's picture in a w x h box (t: seconds)
// and one of
//   play      function (env) -> a round of an arcade game (below). PS.Arcade runs it: the count
//             in, pausing, the score and the best score, the end of the round and the next one.
//   create    function (ctx) -> a game that runs itself (table tennis); see shell.js.
// with, for an arcade game,
//   controls  how to play with the phone, in one line
//   keys      ... and with the mouse and the keyboard
//   action    what the phone's action button does ('Fire'); left out, the phone shows no button
//   sides     true: the phone shows two more buttons, left and right, and the round's side() is
//             told of them
//   grip      true: the phone is swung or shaken, not only pointed. While a round is on it takes no
//             touch that comes with a swing, so that the hand around it presses nothing
//   countIn   seconds a round counts in for (3 when left out): longer where the phone has to be
//             taken up another way first
//
// An arcade round is played and drawn in a field of PS.FIELD.W x PS.FIELD.H units (16:9, x to the
// right, y down, the origin top left), which the host fits to the screen. `play(env)` returns
//   { score: 0,                      a number, shown as it changes
//     lives: 3,                      optional: shown as hearts
//     over: false,                   set it true and the round has ended (won: true if it was won)
//     update: function (dt, input),  dt seconds on; not called while paused, counting in or over
//     draw: function (g, now),       the whole field, every frame (now: seconds, never stops)
//     status: function () -> text,   optional: a few words for the HUD ('Wave 3')
//     motion: function (s, counting),  optional: every motion sample of the phone as it comes,
//                                    about 100 a second, while the round counts in (counting:
//                                    true) or is played; none while paused or over. s: PS.motionOf
//     side: function (way),          optional: a side button of the phone went down (way -1: left,
//                                    1: right) or came up (0; also when the round is paused)
//     auto: function () -> { px, py, fire }   optional: where a player would point now; plays
//                                    the demo (?auto) and the recorded test }
// env:   level                       'easy' | 'normal' | 'hard'
//        pick(easy, normal, hard)    the one of the three for the level
//        random()                    as Math.random (a test passes its own)
//        sound.tone(freq, seconds, type, gain, delay, slideTo), sound.noise(seconds, gain, delay)
//        buzz(power)                 the phone buzzes, 0..1
// input: x, y                        where the phone points, or the mouse is: -1..1 across and up
//        px, py                      the same in field units
//        roll                        the phone twisted like a steering wheel, -1..1 (0: a mouse)
//        fire                        the action button (or Space, or the mouse button) is down
//        pressed                     ... and went down since the last update
//        phone                       a phone is playing, and its motion comes to motion(). False
//                                    with the mouse and in the demo: those have only the above
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var clamp = PS.clamp, v3 = PS.v3, quat = PS.quat;

  PS.FIELD = { W: 1600, H: 900 };
  PS.GAMES = Object.create(null);   // by id; nothing else in it, so an odd #address names no game
  PS.GAME_LIST = [];              // in the order their cards are shown
  PS.ARCADE_LEVELS = ['easy', 'normal', 'hard'];
  var LEVEL_LABEL = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

  PS.registerGame = function (def) {
    if (!def || !/^[a-z][a-z0-9-]{0,23}$/.test(def.id || '') || def.id === 'menu') throw new Error('bad game id: ' + (def && def.id));
    if (PS.GAMES[def.id]) throw new Error('game registered twice: ' + def.id);
    if (!def.title || (typeof def.play !== 'function' && typeof def.create !== 'function')) {
      throw new Error('game ' + def.id + ' needs a title and play() or create()');
    }
    PS.GAMES[def.id] = def;
    PS.GAME_LIST.push(def);
    return def;
  };

  // The font everything on the canvas is written in.
  PS.font = function (px, weight) {
    return (weight || 700) + ' ' + px + 'px system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  };

  // ---- the phone as a pointer -------------------------------------------------------------------
  //
  // The arcade games and the menu are played with the phone held flat like a remote, its top edge
  // towards the screen. Only how the phone is turned is used, which a phone knows exactly and for
  // as long as it likes (controller.js has the long story about where it is).

  var AIM_YAW = 0.5;              // radians the phone turns sideways to go from the middle to an edge
  var AIM_PITCH = 0.32;           // ... and up or down
  var ROLL_FULL = 0.6;            // radians of twist that count as all the way

  // Where a phone whose top edge points along `tip` (unit vector, game frame) is pointing on the
  // screen: x, y in -1..1, the middle being straight at the screen and level.
  PS.pointAt = function (tip) {
    var k = (PS.TUNING && PS.TUNING.pointer) || 1;
    var yaw = Math.atan2(tip[0], -tip[2]), pitch = Math.asin(clamp(tip[1], -1, 1));
    return { x: clamp(yaw * k / AIM_YAW, -1, 1), y: clamp(pitch * k / AIM_PITCH, -1, 1) };
  };

  // How far a phone turned as `q` (game frame) is twisted about its own length, as a steering
  // wheel is turned: -1 all the way left .. 1 all the way right, 0 with the screen facing up.
  PS.rollOf = function (q) {
    var tip = quat.rotate(q, [0, 1, 0]), face = quat.rotate(q, [0, 0, 1]);
    var right = v3.cross(tip, [0, 1, 0]), n = v3.len(right);
    if (n < 0.2) return 0;        // pointing straight up or down: there is no telling
    right = v3.scale(right, 1 / n);
    var up = v3.cross(right, tip);
    return clamp(Math.atan2(v3.dot(face, right), v3.dot(face, up)) / ROLL_FULL, -1, 1);
  };

  // One motion sample as a round's motion() gets it, from the controller that has just taken it
  // in. The frame is the game's: x to the player's right, y up, z from the screen to the player.
  //   t      seconds, by the phone's clock
  //   dt     seconds since the sample before; 0 when that is not known (the first one, after a gap
  //          in the stream, a pause or a Recenter): nothing may be summed over it
  //   q      how the phone is turned (its own axes -> the game's), tip: the way its top edge
  //          points, face: the way its screen looks
  //   omega  how fast it is turning, rad/s about the game's axes
  //   accel  its acceleration without gravity, m/s^2, less what it reports at rest; null on a
  //          phone that cannot tell
  //   heading  the direction the player called "towards the screen" with the last Recenter, radians in
  //          the phone's own world. One that has changed by an angle means that everything above is
  //          turned about y by as much from here on
  PS.motionOf = function (controller, t, dt) {
    return {
      t: t, dt: dt, q: controller.q, tip: controller.tip, face: quat.rotate(controller.q, [0, 0, 1]),
      omega: controller.omega, accel: controller.accel, heading: controller.heading
    };
  };

  // ---- arcade games ---------------------------------------------------------------------------

  function nothing() {}

  // What a round is given to play in. `over` replaces any of it: the host passes the real sound
  // and buzz, a test its own random().
  PS.arcadeEnv = function (level, over) {
    var at = PS.ARCADE_LEVELS.indexOf(level);
    if (at < 0) { at = 1; level = 'normal'; }
    var env = {
      level: level,
      pick: function (easy, normal, hard) { return at === 0 ? easy : (at === 1 ? normal : hard); },
      random: Math.random,
      sound: { tone: nothing, noise: nothing },
      buzz: nothing
    };
    for (var k in over || {}) if (Object.prototype.hasOwnProperty.call(over, k) && over[k]) env[k] = over[k];
    return env;
  };

  var COUNT_IN = 3;               // seconds a round waits before it starts, saying how to play
  var AGAIN_MS = 1200;            // a round that has ended takes no press sooner than this
  var DEMO_AGAIN_MS = 4000;       // ... and the demo starts the next one by itself after this
  var NOTICE_MS = 2500;

  function hearts(lives) {
    var text = '', n = Math.min(Math.max(0, Math.round(Number(lives) || 0)), 8);
    while (n-- > 0) text += '\u2665';
    return text;
  }

  // Runs one arcade game (a `def` with play()) for the shell: see the ctx in shell.js.
  function Arcade(def, ctx) {
    this.def = def;
    this.ctx = ctx;
    this.paused = false;
    this.notice = null;
    this.noticeUntil = 0;
    ctx.hud.setFlag('arcade', 'hidden', false, ctx.hud.setHidden);
    this._begin();
  }

  // The level is the player's, not one game's: it goes with them from game to game, table tennis
  // included (?level= in the address sets it to begin with).
  Arcade.level = 'normal';

  Arcade.prototype._bestKey = function () { return 'best.' + this.def.id + '.' + Arcade.level; };

  Arcade.prototype._begin = function () {
    var ctx = this.ctx;
    this.round = this.def.play(PS.arcadeEnv(Arcade.level, { sound: ctx.sound, buzz: ctx.buzz }));
    this.countdown = this.def.countIn > 0 ? this.def.countIn : COUNT_IN;
    this.fedAt = null;              // the phone's time of the last motion sample the round was given
    this.endedAt = 0;
    this.newBest = false;
    this.best = Number(ctx.store.get(this._bestKey())) || 0;
  };

  Arcade.prototype._ended = function (now) {
    var ctx = this.ctx, score = Number(this.round.score) || 0, demo = ctx.mode() === 'auto';
    this.endedAt = now;
    this.newBest = !demo && score > this.best;
    if (this.newBest) {
      this.best = score;
      ctx.store.set(this._bestKey(), String(score));
    }
    var good = this.newBest || !!this.round.won;
    ctx.sound.over(good);
    if (ctx.mode() === 'phone') ctx.send({ t: 'point', won: good });
  };

  // Whoever is playing can play now: a phone has to be there and aimed.
  Arcade.prototype._ready = function () {
    var mode = this.ctx.mode();
    return mode === 'keys' || mode === 'auto' || (mode === 'phone' && this.ctx.phoneReady());
  };

  Arcade.prototype.frame = function (dt, now) {
    var ctx = this.ctx, round = this.round, input = ctx.input;
    if (!this._ready() || this.paused) {
      // Nothing moves: the banner says why.
    } else if (round.over) {
      var demo = ctx.mode() === 'auto';
      if (now - this.endedAt >= (demo ? DEMO_AGAIN_MS : AGAIN_MS) && (demo || input.pressed)) this._begin();
    } else if (this.countdown > 0) {
      this.countdown -= dt;
    } else {
      round.update(dt, input);
      if (round.over) this._ended(now);
    }
    ctx.begin();
    try {
      this.round.draw(ctx.g, now / 1000);
    } finally {
      ctx.end();
    }
    this._hud();
  };

  Arcade.prototype._hud = function () {
    var hud = this.ctx.hud, round = this.round, extra = [];
    var status = round.status ? round.status() : '';
    if (status) extra.push(String(status));
    extra.push(LEVEL_LABEL[Arcade.level]);
    if (this.best > 0) extra.push('Best ' + this.best);
    hud.setText('arcade-title', this.def.title.toUpperCase());
    hud.setText('arcade-score', String(Math.round(Number(round.score) || 0)));
    hud.setText('arcade-extra', extra.join(' \u00b7 ').toUpperCase());
    hud.setText('arcade-lives', hearts(round.lives));
  };

  Arcade.prototype.banner = function (now) {
    var ctx = this.ctx, def = this.def, round = this.round, mode = ctx.mode();
    if (mode === null) return { title: def.title, sub: 'Waiting for your phone\u2026 or press Enter to play with the mouse' };
    if (mode === 'phone') {
      if (!ctx.phoneActive()) return { title: 'Phone disconnected', sub: 'Open the Ping Swing app again to carry on' };
      if (!ctx.controller.aimed) return { title: 'Point your phone at this screen', sub: 'then tap RECENTER on the phone' };
    }
    if (now < this.noticeUntil) return this.notice;
    if (round.over) {
      var score = Math.round(Number(round.score) || 0);
      var again = mode === 'phone' ? 'Tap NEW GAME on the phone' + (def.action ? ', or ' + def.action.toUpperCase() : '')
        : (mode === 'auto' ? 'Demo' : 'Press Enter to play again');
      return {
        title: round.won ? 'You win!' : (this.newBest ? 'New best!' : 'Game over'),
        sub: 'Score ' + score + '  \u00b7  ' + again
      };
    }
    if (this.paused) return { title: 'Paused', sub: mode === 'phone' ? 'Tap RESUME on the phone' : 'Press P to carry on' };
    if (this.countdown > 0) {
      var how = mode === 'phone' ? def.controls : def.keys;
      return { title: def.title + ' \u00b7 ' + Math.ceil(this.countdown), sub: how || '', small: true };
    }
    return null;
  };

  Arcade.prototype.footer = function () {
    var mode = this.ctx.mode();
    // Where the phone is swung, the hand around it would press the volume keys: there they are not said to do anything.
    if (mode === 'phone' && this.def.grip) return 'RECENTER, PAUSE and GAMES are on the phone';
    if (mode === 'phone') return 'Vol+ on the phone recenters \u00b7 Vol\u2212 pauses \u00b7 Games on the phone for another game';
    if (mode === 'keys') return (this.def.keys || 'The mouse points, Space is the button') + ' \u00b7 P pauses \u00b7 1 2 3 level \u00b7 Esc for the games';
    if (mode === 'auto') return 'Demo';
    return 'No phone handy? Press Enter to play with the mouse';
  };

  // The phone's motion, sample by sample, for a round that wants it.
  Arcade.prototype.onMotion = function (m) {
    var round = this.round, t = m.ts / 1000;
    if (!round.motion || this.paused || round.over || !this._ready()) {
      this.fedAt = null;
      return;
    }
    var dt = this.ctx.controller.steady && this.fedAt !== null ? t - this.fedAt : 0;
    this.fedAt = t;
    round.motion(PS.motionOf(this.ctx.controller, t, dt > 0 ? dt : 0), this.countdown > 0);
  };

  // What the phone shows: see the `state` message in shell.js.
  Arcade.prototype.state = function () {
    var round = this.round, def = this.def;
    return {
      sides: !!def.sides, grip: !!def.grip && !round.over && !this.paused,
      phase: round.over ? 'over' : (this.countdown > 0 ? 'ready' : 'play'),
      paused: this.paused, level: Arcade.level, title: def.title,
      score: String(Math.round(Number(round.score) || 0)),
      sub: this.best > 0 ? 'Best ' + this.best : '',
      hint: def.controls || '', action: def.action || ''
    };
  };

  Arcade.prototype.restart = function () {
    this.paused = false;
    this._begin();
  };

  Arcade.prototype.setLevel = function (key, now) {
    if (!LEVEL_LABEL[key] || key === Arcade.level) return;
    Arcade.level = key;
    this.restart();
    this.notice = { title: LEVEL_LABEL[key], sub: 'A new round at this level', small: true };
    this.noticeUntil = now + NOTICE_MS;
  };

  Arcade.prototype.onCommand = function (m, now) {
    if (m.c === 'pause') {
      if (!this.round.over) this.paused = !this.paused;
      if (this.round.side) this.round.side(0);
    } else if (m.c === 'side') {
      // It has come up for certain if the phone said anything else than a side.
      if (this.round.side) this.round.side(this.paused || (m.v !== '-1' && m.v !== '1') ? 0 : Number(m.v));
    } else if (m.c === 'restart') {
      this.restart();
    } else if (m.c === 'level') {
      this.setLevel(m.v, now);
    }
  };

  Arcade.prototype.onKey = function (e, down, now) {
    if (!down || this.ctx.phoneActive()) return;
    var k = e.key;
    if (k === 'Enter') {
      if (this.round.over) this.restart();
    } else if (k === 'p' || k === 'P') {
      if (!this.round.over && this.ctx.mode() === 'keys') this.paused = !this.paused;
    } else if (k === '1' || k === '2' || k === '3') {
      this.setLevel(PS.ARCADE_LEVELS[Number(k) - 1], now);
    }
  };

  Arcade.prototype.ended = function () { return this.round.over; };

  // Where the demo points: the game's own idea of it, if it has one.
  Arcade.prototype.autoInput = function () {
    return !this.round.over && this.round.auto ? this.round.auto() : null;
  };

  Arcade.prototype.destroy = function () {
    this.ctx.hud.setFlag('arcade', 'hidden', true, this.ctx.hud.setHidden);
  };

  PS.Arcade = Arcade;
})(typeof window !== 'undefined' ? window : globalThis);
