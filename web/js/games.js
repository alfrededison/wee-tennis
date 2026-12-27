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
//   duo       how two players, each with a phone, play it against each other; left out, it is for one.
//             'split'   each has a round of their own, both at once and side by side; the higher score wins
//             'turns'   the same, one after the other; the round's turns() says when
//             'versus'  in one game with each other: for a create(ctx) of the game's own, which sees to it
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
//     turns: function () -> number,  only with duo: 'turns': how many turns have been taken in full. One
//                                    more, and the other player is on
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
  PS.pointAt = function (tip, tuning) {
    var k = (tuning || PS.TUNING || {}).pointer || 1;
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
  //   tuning   the player's settings (PS.TUNING's keys); left out, those
  PS.motionOf = function (controller, t, dt) {
    return {
      t: t, dt: dt, q: controller.q, tip: controller.tip, face: quat.rotate(controller.q, [0, 0, 1]),
      omega: controller.omega, accel: controller.accel, heading: controller.heading,
      tuning: controller.tuning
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
  var TURN_MS = 2000;             // how long the screen says whose turn it is
  var SPLIT_GAP = 6;              // field units around each half of the screen that two players share

  // The same numbers for whoever is given the same seed: two players who race each other start out
  // with the same traffic, the same presents and the same penalties.
  PS.seeded = function (seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  PS.PLAYER_COLOURS = ['#ffb347', '#5fd4ff'];

  function hearts(lives) {
    var text = '', n = Math.min(Math.max(0, Math.round(Number(lives) || 0)), 8);
    while (n-- > 0) text += '\u2665';
    return text;
  }

  function scoreOf(round) { return Math.round(Number(round.score) || 0); }

  // Runs one arcade game (a `def` with play()) for the shell: see the ctx in shell.js.
  //
  // `rounds` holds one round, or, with two players (`duo`, from ctx.duo()), one for each of them.
  // `round` is the one that is on: with two who play at once, simply the first.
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
    var ctx = this.ctx, def = this.def;
    this.duo = def.duo && ctx.duo ? ctx.duo() : null;
    if (this.duo) {
      var seed = Math.floor(Math.random() * 4294967296);
      this.rounds = this.duo.map(function (player) {
        return def.play(PS.arcadeEnv(Arcade.level, {
          sound: ctx.sound, random: PS.seeded(seed), buzz: function (power) { ctx.buzz(power, player); }
        }));
      });
    } else {
      this.rounds = [def.play(PS.arcadeEnv(Arcade.level, { sound: ctx.sound, buzz: ctx.buzz }))];
    }
    this.on = 0;                    // whose turn it is, where they take turns
    this.round = this.rounds[0];
    this.taken = this.rounds.map(function () { return 0; });      // the turns each has had
    this.countdown = def.countIn > 0 ? def.countIn : COUNT_IN;
    this.fedAt = this.rounds.map(function () { return null; });   // the phone's time of the last motion sample each round was given
    this.endedAt = 0;
    this.newBest = false;
    this.best = this.duo ? 0 : Number(ctx.store.get(this._bestKey())) || 0;
  };

  Arcade.prototype._turns = function () { return !!this.duo && this.def.duo === 'turns'; };

  // The round, or both of them, are over.
  Arcade.prototype._over = function () {
    return this.rounds.every(function (round) { return round.over; });
  };

  // Which of the two won: 0 or 1, or -1 when they are level.
  Arcade.prototype._winner = function () {
    var a = scoreOf(this.rounds[0]), b = scoreOf(this.rounds[1]);
    return a === b ? -1 : (a > b ? 0 : 1);
  };

  Arcade.prototype._ended = function (now) {
    var ctx = this.ctx, demo = ctx.mode() === 'auto';
    this.endedAt = now;
    if (this.duo) {
      var winner = this._winner();
      ctx.sound.over(true);
      this.duo.forEach(function (player, i) { ctx.send({ t: 'point', won: winner !== 1 - i }, player); });
      return;
    }
    var score = Number(this.round.score) || 0;
    this.newBest = !demo && score > this.best;
    if (this.newBest) {
      this.best = score;
      ctx.store.set(this._bestKey(), String(score));
    }
    var good = this.newBest || !!this.round.won;
    ctx.sound.over(good);
    if (ctx.mode() === 'phone') ctx.send({ t: 'point', won: good });
  };

  // Whoever is playing can play now: a phone has to be there and aimed. Of two, both have to.
  Arcade.prototype._ready = function () {
    var mode = this.ctx.mode();
    if (this.duo) return this.duo.every(function (player) { return player.ready(); });
    return mode === 'keys' || mode === 'auto' || (mode === 'phone' && this.ctx.phoneReady());
  };

  // Those who take turns: one more has been taken, and the other is on, unless theirs are all taken.
  Arcade.prototype._passTurn = function (now) {
    var turns = this.round.turns ? this.round.turns() : 0, next = 1 - this.on;
    if (turns <= this.taken[this.on] && !this.round.over) return;
    this.taken[this.on] = turns;
    if (this.rounds[next].over) return;
    if (this.round.side) this.round.side(0);
    this.on = next;
    this.round = this.rounds[next];
    this.fedAt[next] = null;
    this.notice = { title: 'Player ' + (next + 1), sub: 'Your turn', small: true };
    this.noticeUntil = now + TURN_MS;
    this.ctx.buzz(0.6, this.duo[next]);
  };

  Arcade.prototype.frame = function (dt, now) {
    var ctx = this.ctx, input = ctx.input, i;
    if (!this._ready() || this.paused) {
      // Nothing moves: the banner says why.
    } else if (this._over()) {
      var demo = ctx.mode() === 'auto';
      var pressed = this.duo ? this.duo.some(function (player) { return player.input.pressed; }) : input.pressed;
      if (now - this.endedAt >= (demo ? DEMO_AGAIN_MS : AGAIN_MS) && (demo || pressed)) this._begin();
    } else if (this.countdown > 0) {
      this.countdown -= dt;
    } else {
      if (this._turns()) {
        this.round.update(dt, this.duo[this.on].input);
        this._passTurn(now);
      } else {
        for (i = 0; i < this.rounds.length; i++) {
          if (!this.rounds[i].over) this.rounds[i].update(dt, this.duo ? this.duo[i].input : input);
        }
      }
      if (this._over()) this._ended(now);
    }
    ctx.begin();
    try {
      if (this.duo && !this._turns()) this._drawSplit(ctx.g, now / 1000);
      else this.round.draw(ctx.g, now / 1000);
    } finally {
      ctx.end();
    }
    this._hud();
  };

  // Two rounds side by side, each a field of half the size, with its player's name and score over it.
  Arcade.prototype._drawSplit = function (g, now) {
    var W = PS.FIELD.W, H = PS.FIELD.H, i, round, x, top = (H - H / 2) / 2;
    g.fillStyle = '#0b1433';
    g.fillRect(0, 0, W, H);
    for (i = 0; i < 2; i++) {
      round = this.rounds[i];
      x = i * W / 2;
      g.save();
      g.translate(x + SPLIT_GAP, top);
      g.scale((W / 2 - 2 * SPLIT_GAP) / W, (W / 2 - 2 * SPLIT_GAP) / W);
      g.beginPath();
      g.rect(0, 0, W, H);
      g.clip();
      round.draw(g, now);
      g.restore();
      g.save();
      if (round.over) {
        g.fillStyle = 'rgba(6,10,24,0.6)';
        g.fillRect(x + SPLIT_GAP, top, W / 2 - 2 * SPLIT_GAP, H / 2);
      }
      g.textBaseline = 'alphabetic';
      g.textAlign = 'left';
      g.fillStyle = PS.PLAYER_COLOURS[i];
      g.font = PS.font(38, 800);
      g.fillText('PLAYER ' + (i + 1), x + 40, top - 34);
      g.fillStyle = '#ff6b5e';
      g.font = PS.font(34, 700);
      g.fillText(hearts(round.lives), x + 250, top - 34);
      g.textAlign = 'right';
      g.fillStyle = '#fff';
      g.font = PS.font(72, 800);
      g.fillText(String(scoreOf(round)), x + W / 2 - 40, top - 26);
      g.textAlign = 'center';
      g.fillStyle = '#c7d3f2';
      g.font = PS.font(28, 700);
      g.fillText(round.over ? 'Out! Waiting for the other player' : String((round.status && round.status()) || ''), x + W / 4, top + H / 2 + 44);
      g.restore();
    }
    g.fillStyle = 'rgba(255,255,255,0.2)';
    g.fillRect(W / 2 - 2, top - 90, 4, H / 2 + 160);
  };

  Arcade.prototype._hud = function () {
    var hud = this.ctx.hud, round = this.round, extra = [], turns = this._turns(), self = this;
    var status = round.status && (!this.duo || turns) ? round.status() : '';
    if (status) extra.push(String(status));
    extra.push(LEVEL_LABEL[Arcade.level]);
    if (this.best > 0) extra.push('Best ' + this.best);
    hud.setText('arcade-title', this.def.title.toUpperCase());
    hud.setText('arcade-score', this.duo ? '' : String(scoreOf(round)));
    hud.setText('arcade-extra', extra.join(' \u00b7 ').toUpperCase());
    hud.setText('arcade-lives', this.duo && !turns ? '' : hearts(round.lives));
    // Taking turns, both scores are in the HUD; side by side, each is over its own half.
    ['arcade-p1', 'arcade-p2'].forEach(function (id, i) {
      hud.setText(id, turns ? 'P' + (i + 1) + ' ' + scoreOf(self.rounds[i]) : '');
      hud.setFlag(id, 'on', turns && self.on === i, hud.toggleClass('on'));
    });
  };

  // What two players are told while one of their phones cannot play; null when both can.
  PS.missingBanner = function (duo) {
    for (var i = 0; i < duo.length; i++) {
      if (duo[i].ready()) continue;
      var player = 'Player ' + (i + 1);
      if (!duo[i].present()) return { title: player + ' has gone', sub: 'Bring the phone back, or tap NEW GAME to play on alone' };
      return { title: player + ': point your phone at this screen', sub: 'then tap RECENTER on the phone' };
    }
    return null;
  };

  Arcade.prototype._duoBanner = function (now) {
    var missing = PS.missingBanner(this.duo), a = scoreOf(this.rounds[0]), b = scoreOf(this.rounds[1]);
    if (missing) return missing;
    if (this._over()) {
      var winner = this._winner();
      return { title: winner < 0 ? 'A draw!' : 'Player ' + (winner + 1) + ' wins!', sub: a + ' \u2013 ' + b + '  \u00b7  Tap NEW GAME for a rematch' };
    }
    if (this.paused) return { title: 'Paused', sub: 'Tap RESUME on the phone' };
    if (this.countdown > 0) {
      return {
        title: (this._turns() ? 'Player 1 starts' : this.def.title) + ' \u00b7 ' + Math.ceil(this.countdown),
        sub: this.def.controls || '', small: true
      };
    }
    return now < this.noticeUntil ? this.notice : null;
  };

  Arcade.prototype.banner = function (now) {
    var ctx = this.ctx, def = this.def, round = this.round, mode = ctx.mode();
    if (this.duo) return this._duoBanner(now);
    if (mode === null) return { title: def.title, sub: 'Waiting for your phone\u2026 or press Enter to play with the mouse' };
    if (mode === 'phone') {
      if (!ctx.phoneActive()) return { title: 'Phone disconnected', sub: ctx.comeBack || 'Open the Ping Swing app again to carry on' };
      if (!ctx.controller.aimed) return { title: 'Point your phone at this screen', sub: 'then tap RECENTER on the phone' };
    }
    if (now < this.noticeUntil) return this.notice;
    if (round.over) {
      var again = mode === 'phone' ? 'Tap NEW GAME on the phone' + (def.action ? ', or ' + def.action.toUpperCase() : '')
        : (mode === 'auto' ? 'Demo' : (ctx.solo ? 'Tap to play again' : 'Press Enter to play again'));
      return {
        title: round.won ? 'You win!' : (this.newBest ? 'New best!' : 'Game over'),
        sub: 'Score ' + scoreOf(round) + '  \u00b7  ' + again
      };
    }
    if (this.paused) return { title: 'Paused', sub: mode === 'phone' ? 'Tap RESUME on the phone' : 'Press P to carry on' };
    if (this.countdown > 0) {
      var how = mode === 'phone' ? def.controls : def.keys;
      if (ctx.solo) how = String(how || '').replace(/\bThe mouse\b/g, 'A finger').replace(/\bthe mouse\b/g, 'a finger');
      return { title: def.title + ' \u00b7 ' + Math.ceil(this.countdown), sub: how || '', small: true };
    }
    return null;
  };

  Arcade.prototype.footer = function () {
    var mode = this.ctx.mode();
    // Where the phone is swung, the hand around it would press the volume keys: there they are not said to do anything.
    // Nor does a phone that plays from its browser have them.
    if (mode === 'phone' && (this.def.grip || this.ctx.room)) return 'RECENTER, PAUSE and GAMES are on the phone';
    if (mode === 'phone') return 'Vol+ on the phone recenters \u00b7 Vol\u2212 pauses \u00b7 Games on the phone for another game';
    if (mode === 'keys') return (this.def.keys || 'The mouse points, Space is the button') + ' \u00b7 P pauses \u00b7 1 2 3 level \u00b7 Esc for the games';
    if (mode === 'auto') return 'Demo';
    return 'No phone handy? Press Enter to play with the mouse';
  };

  // The round that `player` is in: 0 or 1, or -1 when the player is in none.
  Arcade.prototype._indexOf = function (player) {
    return this.duo ? this.duo.indexOf(player) : 0;
  };

  // A phone's motion, sample by sample, for a round that wants it.
  Arcade.prototype.onMotion = function (m, now, player) {
    var i = this._indexOf(player), round = this.rounds[i], t = m.ts / 1000;
    if (!round) return;
    if (!round.motion || this.paused || round.over || (this._turns() && i !== this.on) || !this._ready()) {
      this.fedAt[i] = null;
      return;
    }
    var controller = this.duo ? player.controller : this.ctx.controller;
    var dt = controller.steady && this.fedAt[i] !== null ? t - this.fedAt[i] : 0;
    this.fedAt[i] = t;
    round.motion(PS.motionOf(controller, t, dt > 0 ? dt : 0), this.countdown > 0);
  };

  // What the phone shows: see the `state` message in shell.js.
  Arcade.prototype.state = function (player) {
    var i = Math.max(0, this._indexOf(player)), round = this.rounds[i], def = this.def;
    var waits = this._turns() && i !== this.on, over = this._over();
    return {
      sides: !!def.sides && !waits, grip: !!def.grip && !round.over && !this.paused && !waits,
      phase: over ? 'over' : (this.countdown > 0 ? 'ready' : 'play'),
      paused: this.paused, level: Arcade.level, title: def.title,
      score: String(scoreOf(round)),
      sub: this.duo ? 'Player ' + (2 - i) + ': ' + scoreOf(this.rounds[1 - i]) : (this.best > 0 ? 'Best ' + this.best : ''),
      hint: waits && !over ? 'Player ' + (this.on + 1) + ' is on. You are next' : def.controls || '',
      action: def.action || ''
    };
  };

  Arcade.prototype.restart = function () {
    this.paused = false;
    this.noticeUntil = 0;
    this._begin();
  };

  Arcade.prototype.setLevel = function (key, now) {
    if (!LEVEL_LABEL[key] || key === Arcade.level) return;
    Arcade.level = key;
    this.restart();
    this.notice = { title: LEVEL_LABEL[key], sub: 'A new round at this level', small: true };
    this.noticeUntil = now + NOTICE_MS;
  };

  Arcade.prototype.onCommand = function (m, now, player) {
    var i = this._indexOf(player), round = this.rounds[i];
    if (m.c === 'pause') {
      if (!this._over()) this.paused = !this.paused;
      this.rounds.forEach(function (each) { if (each.side) each.side(0); });
    } else if (m.c === 'side') {
      // It has come up for certain if the phone said anything else than a side.
      var held = !this.paused && !(this._turns() && i !== this.on) && (m.v === '-1' || m.v === '1');
      if (round && round.side) round.side(held ? Number(m.v) : 0);
    } else if (m.c === 'restart') {
      this.restart();
    } else if (m.c === 'level') {
      this.setLevel(m.v, now);
    }
  };

  Arcade.prototype.onKey = function (e, down, now) {
    if (!down || this.duo || this.ctx.phoneActive()) return;
    var k = e.key;
    if (k === 'Enter') {
      if (this.round.over) this.restart();
    } else if (k === 'p' || k === 'P') {
      if (!this.round.over && this.ctx.mode() === 'keys') this.paused = !this.paused;
    } else if (k === '1' || k === '2' || k === '3') {
      this.setLevel(PS.ARCADE_LEVELS[Number(k) - 1], now);
    }
  };

  Arcade.prototype.ended = function () { return this._over(); };

  // Where the demo points: the game's own idea of it, if it has one.
  Arcade.prototype.autoInput = function () {
    return !this.round.over && this.round.auto ? this.round.auto() : null;
  };

  Arcade.prototype.destroy = function () {
    this.ctx.hud.setFlag('arcade', 'hidden', true, this.ctx.hud.setHidden);
  };

  PS.Arcade = Arcade;
})(typeof window !== 'undefined' ? window : globalThis);
