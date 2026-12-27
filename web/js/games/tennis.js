// Table tennis, as one of the library's games: the match, its HUD, calibrating and the range
// test. With two phones here the two play each other, each seeing the table from their own end on
// half of the screen; else it is against the bot. The shell (shell.js) owns the link to the phone and
// passes on what this needs of it.
//
// From the phone it takes  {t:'cmd', c:'pause'|'restart'|'level'|'recenter', v?}
//                          {t:'cmd', c:'calibrate'}   start calibrating, or stop if under way
//                          {t:'cmd', c:'cal', changed}   the calibration in use is another one
//                          {t:'cmd', c:'range'}   start a range test (rangetest.js), or stop the one under way
// and to the phone it says its state (phase, you, bot, server, level, paused, winner, cal, test:
// see shell.js) and
//                 {t:'hit', p}   the player's paddle met the ball, or got to a range test spot
//                                (the phone buzzes)
//                 {t:'point', won}
//                 {t:'cal', v: calibration}   a calibration has just been made, for the phone to keep
(function () {
  'use strict';
  var PS = window.PS;
  function $(id) { return document.getElementById(id); }

  var RESUME_MS = 3000;

  var ARROWS = {
    ArrowLeft: ['turn', -1], ArrowRight: ['turn', 1], ArrowUp: ['tilt', 1], ArrowDown: ['tilt', -1],
    Left: ['turn', -1], Right: ['turn', 1], Up: ['tilt', 1], Down: ['tilt', -1]
  };

  var POINT_TEXT = {
    // [who hit last][reason] when the bot takes the point
    lost: {
      net: ['Into the net', 'Tilt the paddle face up a little'],
      long: ['Long', 'Swing softer, or tilt the face down'],
      wide: ['Wide', 'The ball goes where the paddle faces'],
      short: ['Too short', 'Lift the paddle face a little'],
      fault: ['Fault', ''],
      miss: ['Missed it', 'Move the paddle into the path of the ball'],
      double: ['Missed it', 'Move the paddle into the path of the ball']
    },
    won: {
      net: ['Point!', 'The bot found the net'],
      long: ['Point!', 'The bot hit it long'],
      wide: ['Point!', 'The bot hit it wide'],
      short: ['Point!', 'The bot mishit it'],
      fault: ['Point!', 'Service fault'],
      miss: ['Point!', 'Too good for the bot'],
      double: ['Point!', 'Too good for the bot']
    }
  };

  // Two people: how the point was lost, after the name of the one who lost it.
  var LOST_BY = {
    net: 'found the net', long: 'hit it long', wide: 'hit it wide', short: 'hit it too short', fault: 'served a fault',
    miss: 'did not get to it', double: 'did not get to it'
  };
  var SIDES = ['player', 'ai'];       // the sides of the table the first and the second player have in PS.Game
  function playerName(i) { return 'Player ' + (i + 1); }

  function create(ctx) {
    var send = ctx.send;
    var setText = ctx.hud.setText, setFlag = ctx.hud.setFlag;
    var toggleClass = ctx.hud.toggleClass, setHidden = ctx.hud.setHidden;

    var game, duo, seats, renderers;     // see begin()
    var keys = new PS.KeyInput();
    var auto = new PS.AutoPlayer();
    var sound = ctx.sound;
    var press = ctx.solo ? 'Tap' : 'Press Space';

    // Who is moving the paddle: null (nobody yet), 'phone', 'keys' (mouse + Space) or 'auto' (demo).
    // The shell decides; onMode() below is told of every change.
    var mode = ctx.mode();
    var heldUp = false;             // the match was paused because the phone went quiet, or is calibrating or being tested
    var calibrator = null;          // a calibration under way (PS.Calibrator)
    var rangeTest = null;           // a range test under way (PS.RangeTest)
    var busy = 0;                   // the seat of whoever is doing one of these
    var calibratedAt = -Infinity;   // when the last of either ended, with the arm wherever that left it
    var notice = null, noticeUntil = 0;   // [title, sub] shown over the game for a moment
    var powerAt = -Infinity;
    var restartAt = 0;

    // Sets the table for whoever is here: `duo` is the two players (ctx.duo()), or null for one against the
    // bot. A seat is a player's place in the game: its controller, and the player to send to (the
    // leading one, where that is left out).
    function begin() {
      duo = ctx.duo ? ctx.duo() : null;
      calibrator = rangeTest = null;
      busy = 0;
      heldUp = false;
      // The level is the one the player last chose, in this game or another (PS.Arcade.level).
      game = new PS.Game({ level: PS.LEVELS[PS.Arcade.level] ? PS.Arcade.level : 'normal', versus: !!duo });
      seats = duo ? duo.map(function (player) { return { controller: player.controller, player: player }; })
        : [{ controller: ctx.controller, player: undefined }];
      renderers = duo ? duo.map(function (player, i) {
        var mine = PS.PLAYER_COLOURS[i], theirs = PS.PLAYER_COLOURS[1 - i];
        return new PS.Renderer(ctx.canvas, i, { near: mine, far: theirs, light: theirs });
      }) : [new PS.Renderer(ctx.canvas)];
      setText('name-you', duo ? 'PLAYER 1' : 'YOU');
      setText('name-bot', duo ? 'PLAYER 2' : 'BOT');
      setFlag('scoreboard', 'duo', !!duo, toggleClass('duo'));
      hook.game = game;
      hook.renderer = renderers[0];
    }

    function seatOf(player) { return duo ? duo.indexOf(player) : 0; }
    function seatReady(i, now) {
      return duo ? duo[i].ready() : seats[i].controller.connected(now) && seats[i].controller.aimed;
    }
    // Before what the screen says to one of two.
    function whose(i) { return duo ? playerName(i) + ' \u00b7 ' : ''; }

    function setLevel(key) {
      game.setLevel(key);
      PS.Arcade.level = game.levelKey;
    }

    function showNotice(title, sub, ms) {
      notice = [title, sub];
      noticeUntil = performance.now() + ms;
    }

    function endCalibration() {
      calibrator = null;
      calibratedAt = performance.now();
    }

    function endRangeTest() {
      rangeTest = null;
      calibratedAt = performance.now();
    }

    // The last spot is done with: say how it went.
    function finishRangeTest() {
      var s = rangeTest.summary();
      endRangeTest();
      // What a match asks for is the first of the two times: the paddle near enough to meet the ball.
      var near = s.near === null ? '' : 'Near enough to hit in ' + s.near.toFixed(1) + ' s';
      var sub = s.missed.length ? 'Not reached: ' + s.missed.join(', ') + (near ? ' \u00b7 ' + near.toLowerCase() : '')
        : near + ' \u00b7 held in the ring in ' + s.took.toFixed(1) + ' s';
      showNotice('Range test: ' + s.reached + ' of ' + s.total, sub, 7000);
    }

    // The last position has been taken: put the calibration to use and give it to the phone to keep.
    function finishCalibration() {
      var cal = calibrator.result(), t = calibrator.travel(), unclear = calibrator.unclear();
      endCalibration();
      if (!cal) {
        showNotice('Calibration failed', 'The positions all looked the same to the phone. Try again with bigger moves', 5000);
        return;
      }
      ctx.useCalibration(cal, seats[busy].player);
      send({ t: 'cal', v: cal }, seats[busy].player);
      var parts = [];
      function cm(d) { return Math.round(d * 100) + ' cm '; }
      if (t.side !== null) parts.push(cm(t.side) + 'side to side');
      if (t.forward !== null) parts.push(cm(t.forward) + 'forward');
      if (t.up !== null) parts.push(cm(t.up) + 'up');
      var sub = parts.length ? 'Your reach: ' + parts.join(', ') : 'Your reach now spans the table';
      if (unclear.length) sub += '. ' + unclear.join(', ') + ': the phone was turned as when ready, so only quick moves show';
      showNotice('Calibrated', sub, 6000);
    }

    // The shell has already given the sample to the controller.
    function onMotion(m, now, player) {
      if (!calibrator || seatOf(player) !== busy) return;
      var controller = seats[busy].controller;
      var took = calibrator.sample(m.ts, controller.tip, controller.felt, controller.speed,
        controller.steady && controller.aimed);
      if (took) sound.table();
      if (calibrator.done()) finishCalibration();
      else if (calibrator.failed) {
        var why = calibrator.pointing ? 'No position was held still' : 'The phone was never pointed at the screen';
        endCalibration();
        showNotice('Calibration stopped', why, 4000);
      }
    }

    function onMode(to) {
      mode = to;
      if (duo || ctx.duo()) begin();
      if (to === 'phone') {
        // A phone outranks the keyboard and the demo: start over with it.
        game.phase = 'idle';
        game.paused = false;
      } else if (to === 'keys') {
        game.startMatch();
      }
    }

    function onCommand(m, now, player) {
      var who = seatOf(player);
      if (who < 0) return;
      var aimed = mode === 'phone' && seats[who].controller.aimed;
      var other = (calibrator || rangeTest) && who !== busy;      // the other player is at one of these
      if (m.c === 'level') {
        setLevel(m.v);
      } else if (m.c === 'pause') {
        if (!calibrator && !rangeTest && game.phase !== 'idle' && game.phase !== 'over') {
          // Resume tapped while the match waits for the hand after a calibration: no more waiting.
          if (heldUp) calibratedAt = -Infinity;
          game.paused = !game.paused; heldUp = false;
        }
      } else if (m.c === 'restart') {
        // One who has come since, or gone, makes it another game.
        if (!!ctx.duo() !== !!duo) begin();
        else if (aimed && !calibrator && !rangeTest) game.startMatch();
      } else if (m.c === 'recenter') {
        // The positions taken so far were measured from where the screen used to be.
        if (calibrator && !other) calibrator = new PS.Calibrator();
      } else if (m.c === 'cal') {
        // Its spots were those of the calibration there was.
        if (m.changed && rangeTest && !other) { endRangeTest(); showNotice('Range test stopped', 'The calibration changed', RESUME_MS); }
      } else if (m.c === 'calibrate') {
        if (other) return;
        rangeTest = null;             // a calibration takes the place of a test
        if (calibrator) {
          endCalibration();
          showNotice('Calibration cancelled', '', RESUME_MS);
        } else if (aimed) {
          busy = who;
          calibrator = new PS.Calibrator();
          noticeUntil = 0;
        } else {
          showNotice(whose(who) + 'Recenter first', 'Point your phone at this screen and tap RECENTER, then calibrate', 4000);
        }
      } else if (m.c === 'range') {
        if (other) return;
        if (rangeTest) {
          endRangeTest();
          showNotice('Range test stopped', '', RESUME_MS);
        } else if (calibrator) {
          // One thing at a time: the calibration goes on.
        } else if (aimed) {
          busy = who;
          rangeTest = new PS.RangeTest(seats[who].controller.cal, null, seats[who].controller.pos, seats[who].controller.tuning);
          noticeUntil = 0;
          if (rangeTest.done()) {
            endRangeTest();
            showNotice('Nothing to test', 'The calibration takes the paddle nowhere. Calibrate again', 4000);
          }
        } else {
          showNotice(whose(who) + 'Recenter first', 'Point your phone at this screen and tap RECENTER, then test', 4000);
        }
      }
    }

    // ---- keyboard and mouse ----------------------------------------------------------------------

    function phoneActive() { return mode === 'phone' && (!!duo || ctx.controller.connected(performance.now())); }

    // The shell has seen the key first: Enter with nobody playing has already made this a
    // keyboard match (onMode).
    function onKey(e, down, now) {
      if (!down) {
        if (ARROWS[e.key] && keys[ARROWS[e.key][0]] === ARROWS[e.key][1]) keys[ARROWS[e.key][0]] = 0;
        return;
      }
      if (e.key === 'Enter') {
        if (phoneActive()) return;
        if (mode === 'keys' && (game.phase === 'idle' || game.phase === 'over')) game.startMatch();
      } else if (e.key === ' ' || e.key === 'Spacebar') {
        if (mode === 'keys' && !e.repeat) keys.swingNow(now, e.shiftKey);
      } else if (ARROWS[e.key]) {
        if (mode === 'keys') keys[ARROWS[e.key][0]] = ARROWS[e.key][1];
      } else if (e.key === 'p' || e.key === 'P') {
        if (!phoneActive() && game.phase !== 'idle' && game.phase !== 'over') game.paused = !game.paused;
      } else if (e.key === '1' || e.key === '2' || e.key === '3') {
        if (!phoneActive()) setLevel(PS.LEVEL_ORDER[Number(e.key) - 1]);
      }
    }

    function onMouseMove(e) {
      // The paddle goes where the pointer is, at the depth the paddle waits at.
      var at = renderers[0].unproject(e.clientX, e.clientY, keys.z);
      keys.moveTo(at[0], at[1]);
    }

    function onMouseDown() {
      if (mode !== 'keys') return;
      if (ctx.solo && game.phase === 'over') game.startMatch();
      else keys.swingNow(performance.now(), false);
    }

    // ---- HUD -----------------------------------------------------------------------------------

    function bannerText(now) {
      if (mode === null) return ['Table Tennis', 'Waiting for your phone\u2026'];
      if (duo) {
        var missing = PS.missingBanner(duo);
        if (missing) return [missing.title, missing.sub];
      }
      if (mode === 'phone') {
        var controller = seats[busy].controller;
        if (!controller.connected(now)) return ['Phone disconnected', ctx.comeBack || 'Open the Ping Swing app again to carry on'];
        if (!controller.aimed) return ['Point your phone at this screen', 'then tap RECENTER on the phone'];
        if (calibrator) {
          var step = calibrator.current(), wait = Math.ceil(calibrator.getReady());
          var say = step.say + (wait > 0 ? ' \u00b7 ' + wait : ', and hold still');
          // Once the time to get ready is up, a phone that is not pointing is what it is waiting for.
          if (!calibrator.pointing && wait === 0) say = 'Not yet: lay the phone flat and point its top edge at the screen';
          return [whose(busy) + 'Calibrate ' + (calibrator.step + 1) + '/' + PS.CAL_STEPS.length + ' \u00b7 ' + step.name, say];
        }
        if (rangeTest) {
          var left = Math.ceil(rangeTest.left());
          return [whose(busy) + 'Range test ' + (rangeTest.index + 1) + '/' + rangeTest.total,
            'Take the paddle into the ring and hold it there' + (left <= 3 ? ' \u00b7 ' + left : '')];
        }
      }
      if (now < noticeUntil) return notice;
      if (game.paused) return ['Paused', mode === 'phone' ? 'Tap RESUME on the phone' : 'Press P to carry on'];
      if (duo) return duoText();
      if (game.phase === 'serve') {
        if (game.server !== 'player') return ['Bot to serve', ''];
        if (game.toss) return ['Now hit it', mode === 'keys' ? press + ' as the ball comes down' : 'Swing as the ball comes down'];
        return ['Your serve', mode === 'keys' ? press + ' to toss the ball' : 'Flick the phone to toss the ball'];
      }
      if (game.phase === 'point' && game.lastPoint) {
        return POINT_TEXT[game.lastPoint.winner === 'player' ? 'won' : 'lost'][game.lastPoint.reason];
      }
      if (game.phase === 'over') {
        return [game.winner === 'player' ? 'You win!' : 'The bot wins',
          game.score.player + ' \u2013 ' + game.score.ai + '  \u00b7  ' +
          (mode === 'phone' ? 'Tap NEW GAME on the phone' : (ctx.solo ? 'Tap to play again' : 'Press Enter to play again'))];
      }
      return null;
    }

    // How a match between two people stands.
    function duoText() {
      var point = game.lastPoint;
      if (game.phase === 'serve') {
        var server = playerName(SIDES.indexOf(game.server));
        return game.toss ? [server + ': now hit it', 'Swing as the ball comes down'] : [server + ' to serve', 'Flick the phone to toss the ball'];
      }
      if (game.phase === 'point' && point) {
        return ['Point for ' + playerName(SIDES.indexOf(point.winner)),
          playerName(1 - SIDES.indexOf(point.winner)) + ' ' + LOST_BY[point.reason]];
      }
      if (game.phase === 'over') {
        return [playerName(SIDES.indexOf(game.winner)) + ' wins!',
          game.score.player + ' \u2013 ' + game.score.ai + '  \u00b7  Tap NEW GAME for a rematch'];
      }
      return null;
    }

    function banner(now) {
      var b = bannerText(now);
      if (!b) return null;
      return {
        title: b[0], sub: b[1],
        small: !!calibrator || !!rangeTest || (game.phase === 'serve' && !game.paused && mode !== null)
      };
    }

    function footer() {
      if (mode === null) return 'No phone handy? Press Enter to try it with the mouse and Space bar';
      if (mode === 'keys') return 'Mouse moves the paddle \u00b7 Space swings \u00b7 Shift+Space smashes \u00b7 Arrows angle it \u00b7 P pauses \u00b7 1 2 3 level \u00b7 Esc for the games';
      if (mode === 'phone' && ctx.room) return 'RECENTER, PAUSE and GAMES are on the phone';
      if (mode === 'phone') return 'Vol+ on the phone recenters \u00b7 Vol\u2212 pauses';
      return 'Demo';
    }

    function updateHud(now) {
      setText('pts-you', String(game.score.player));
      setText('pts-bot', String(game.score.ai));
      setText('level', game.level().label.toUpperCase());
      var serving = game.phase !== 'idle' && game.phase !== 'over';
      setFlag('serve-you', 'on', serving && game.server === 'player', toggleClass('on'));
      setFlag('serve-bot', 'on', serving && game.server === 'ai', toggleClass('on'));
      setFlag('power', 'hidden', now - powerAt > 1600, setHidden);
    }

    // As the player of that phone has it: `you` are they, whichever side of the table is theirs.
    function state(player) {
      var i = Math.max(0, seatOf(player)), side = SIDES[i];
      function mine(who) { return who && (who === side ? 'player' : 'ai'); }
      return {
        phase: game.phase, you: game.score[side], bot: game.score[SIDES[1 - i]],
        server: mine(game.server), level: game.levelKey, paused: game.paused, winner: mine(game.winner),
        cal: calibrator && busy === i ? calibrator.step : -1, test: rangeTest && busy === i ? rangeTest.index : -1,
        rival: duo ? playerName(1 - i) : undefined
      };
    }

    // ---- loop ----------------------------------------------------------------------------------

    // Each of the renderers has the table from its own player's end.
    function onTable(p, i) { return i ? PS.flip(p) : p; }

    function drainEvents(now) {
      var ev = game.events, i;
      function each(e) {
        var who = SIDES.indexOf(e.who), won = !!duo || e.winner === 'player';
        if (e.type === 'paddle') {
          sound.paddle(e.power);
          renderers.forEach(function (renderer, i) { renderer.addFlash(onTable(e.p, i), now); });
          if (who === 0 && !duo) {
            powerAt = now;
            $('power-fill').style.height = Math.round(e.power * 100) + '%';
          }
          if (mode === 'phone' && seats[who]) send({ t: 'hit', p: Math.round(e.power * 100) / 100 }, seats[who].player);
        } else if (e.type === 'bounce') {
          sound.table();
          renderers.forEach(function (renderer, i) {
            var at = onTable([e.x, 0, e.z], i);
            renderer.addMark(at[0], at[2], now);
          });
        } else if (e.type === 'net') {
          sound.net();
        } else if (e.type === 'point') {
          sound.point(won);
          if (mode === 'phone') seats.forEach(function (seat, i) { send({ t: 'point', won: e.winner === SIDES[i] }, seat.player); });
        } else if (e.type === 'over') {
          sound.over(won);
          restartAt = now + 4000;
        }
      }
      for (i = 0; i < ev.length; i++) each(ev[i]);
      ev.length = 0;
    }

    function frame(dt, now) {
      var controls = [null, null], guides = [null, null];
      if (mode === 'phone') {
        // A phone can play once its motion is arriving and it has been aimed with Recenter (it
        // asks for a new aim whenever its app has been in the background). Of two, both have to.
        var ready = seats.every(function (seat, i) { return seatReady(i, now); });
        if (calibrator && !seatReady(busy, now)) endCalibration();
        if (rangeTest && !seatReady(busy, now)) endRangeTest();
        // While calibrating, the paddle is shown on the spot being calibrated instead (the guide).
        if (calibrator) guides[busy] = { at: calibrator.current().at, q: seats[busy].controller.q, hold: calibrator.progress() };
        // The paddle follows the phone whenever its motion is arriving, aimed or not.
        seats.forEach(function (seat, i) {
          if (seat.controller.connected(now) && !(calibrator && i === busy)) controls[i] = seat.controller.control(now);
        });
        // In a range test the paddle is the player's own, and the spot to take it to is shown too.
        if (rangeTest) {
          var went = rangeTest.update(dt, controls[busy] && controls[busy].pos);
          if (went === 'reached') { sound.table(); send({ t: 'hit', p: 0.3 }, seats[busy].player); }
          else if (went === 'missed') sound.net();
          if (rangeTest.done()) finishRangeTest();
          else guides[busy] = { at: rangeTest.target, hold: rangeTest.progress(), target: true };
        }
        // After a calibration or a test the match waits a moment more, for the hand to come back to ready.
        var playing = ready && !calibrator && !rangeTest && now - calibratedAt >= RESUME_MS;
        if (playing && game.phase === 'idle') game.startMatch();
        // Losing that mid-match pauses the match; getting it back carries on.
        if (!playing && !game.paused && game.phase !== 'idle' && game.phase !== 'over') { game.paused = true; heldUp = true; }
        else if (playing && heldUp) { game.paused = false; heldUp = false; }
      } else if (mode === 'keys') {
        controls[0] = keys.control(now);
      } else if (mode === 'auto') {
        if (game.phase === 'idle' || (game.phase === 'over' && now >= restartAt)) game.startMatch();
        controls[0] = auto.control(game);
      }

      game.update(dt, controls[0], controls[1]);
      drainEvents(now);
      renderers.forEach(function (renderer, i) { renderer.draw(game.seenBy(SIDES[i]), now, guides[i]); });
      if (duo) divide();
      updateHud(now);
    }

    // The line between the two halves of the screen.
    function divide() {
      var g = ctx.g, w = ctx.canvas.width, h = ctx.canvas.height;
      g.fillStyle = '#060a18';
      g.fillRect(Math.floor(w / 2) - 3, 0, 6, h);
    }

    function destroy() {
      setFlag('scoreboard', 'hidden', true, setHidden);
      setFlag('power', 'hidden', true, setHidden);
    }

    // For the scenarios in tests/e2e.
    var hook = window.pingSwing = window.pingSwing || {};
    begin();
    setFlag('scoreboard', 'hidden', false, setHidden);
    // Chosen from the menu with the mouse or the keyboard: that is how it is played.
    if (mode === 'keys') game.startMatch();

    hook.keys = keys;
    hook.calibrating = function () { return calibrator ? calibrator.step : -1; };
    hook.rangeTest = function () { return rangeTest; };

    return {
      get duo() { return duo; },
      frame: frame, banner: banner, footer: footer, state: state, destroy: destroy,
      onMotion: onMotion, onMode: onMode, onCommand: onCommand,
      onKey: onKey, onMouseMove: onMouseMove, onMouseDown: onMouseDown,
      ended: function () { return game.phase === 'over'; },
      resize: function () { renderers.forEach(function (renderer) { renderer.resize(); }); }
    };
  }

  // A paddle of the card's picture: its blade at (x, y), r across, turned by `turn`.
  function artPaddle(g, x, y, r, turn, rubber) {
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.fillStyle = '#d9b48a';
    g.fillRect(-r * 0.16, r * 0.85, r * 0.32, r * 1.05);
    g.fillStyle = rubber;
    g.save();
    g.scale(0.84, 1);
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.restore();
    g.restore();
  }

  // The card's picture: the table from above its near end, and a rally. Two paddles, the player's
  // near and red, the bot's far and blue, hit the ball to and fro over the net.
  var ART_RALLY = 1.7;            // seconds from one paddle to the other and back
  var ART_BOUNCE = 0.68;          // how far along its way the ball meets the table
  function art(g, w, h, t) {
    var hall = g.createLinearGradient(0, 0, 0, h);
    hall.addColorStop(0, '#0b1433');
    hall.addColorStop(1, '#1a2c58');
    g.fillStyle = hall;
    g.fillRect(0, 0, w, h);

    var cx = w / 2, top = h * 0.42, bottom = h * 1.05, half0 = w * 0.19, half1 = w * 0.47;
    // Where in the rally it is: the near paddle hits at 0, the far one at a half. `swing` is 1 as
    // a paddle meets the ball and gone a moment before and after.
    var c = (t / ART_RALLY) % 1, out = c < 0.5, v = out ? c * 2 : c * 2 - 1;
    var nearSwing = Math.max(0, 1 - Math.min(c, 1 - c) / 0.11), farSwing = Math.max(0, 1 - Math.abs(c - 0.5) / 0.11);
    var near = { x: cx + w * 0.16, y: h * 0.8, r: h * 0.17 }, far = { x: cx - w * 0.08, y: h * 0.31, r: h * 0.085 };

    // The ball: from one paddle to the other, over the net in one arc, off the table in a small one.
    var e = out ? v : 1 - v;                                  // 0 at the near paddle, 1 at the far one
    var size = 1 - 0.5 * e;
    var bx = near.x + (far.x - near.x) * e, floor = near.y + (far.y - near.y) * e + h * 0.05 * size;
    var lift = v < ART_BOUNCE ? Math.sin(Math.PI * v / ART_BOUNCE) * h * 0.26 : Math.sin(Math.PI * (v - ART_BOUNCE) / (1 - ART_BOUNCE)) * h * 0.11;
    function ball() {
      g.fillStyle = '#ffb347';
      g.beginPath(); g.arc(bx, floor - h * 0.05 * size - lift * size, h * 0.048 * size, 0, Math.PI * 2); g.fill();
    }

    // The bot's paddle is beyond the far end: the table hides the end of its handle.
    artPaddle(g, far.x + w * 0.012 * Math.sin(t * 2.3), far.y + h * 0.05 * farSwing, far.r, 0.35 - 0.8 * farSwing, '#2f6fe0');

    g.beginPath();
    g.moveTo(cx - half0, top); g.lineTo(cx + half0, top); g.lineTo(cx + half1, bottom); g.lineTo(cx - half1, bottom);
    g.closePath();
    g.fillStyle = '#1f6f8f';
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 3;
    g.stroke();
    g.beginPath(); g.moveTo(cx, top); g.lineTo(cx, bottom); g.stroke();

    var netY = top + (bottom - top) * 0.36, netHalf = half0 + (half1 - half0) * 0.36;
    if (e < 0.9) {                                            // its shadow, while it is over the table
      g.fillStyle = 'rgba(4,10,28,0.35)';
      g.save();
      g.translate(bx, floor);
      g.scale(1, 0.4);
      g.beginPath(); g.arc(0, 0, h * 0.05 * size, 0, Math.PI * 2); g.fill();
      g.restore();
    }
    if (e > 0.5) ball();                                      // beyond the net
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.fillRect(cx - netHalf - 6, netY - h * 0.09, 2 * netHalf + 12, h * 0.09);
    g.fillStyle = '#fff';
    g.fillRect(cx - netHalf - 6, netY - h * 0.09, 2 * netHalf + 12, 3);

    artPaddle(g, near.x + w * 0.015 * Math.sin(t * 1.9), near.y - h * 0.07 * nearSwing, near.r, -0.5 + 0.8 * nearSwing, '#e2483d');
    if (e <= 0.5) ball();
  }

  PS.registerGame({
    id: 'tennis',
    title: 'Table Tennis',
    duo: 'versus',
    blurb: 'Swing the phone like a paddle and beat the bot to 11',
    art: art,
    create: create
  });
})();
