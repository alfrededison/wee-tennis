// Wires the page together: the socket to the phone, the input source, the game loop and the HUD.
//
// Phone -> page:  {t:'m', ...} motion (see controller.js)
//                 {t:'cmd', c:'pause'|'restart'|'level'|'recenter', v?}
//                 {t:'cmd', c:'tune', k: key of PS.TUNING, v: number}   a setting on the phone
//                 {t:'cmd', c:'calibrate'}   start calibrating, or stop if under way
//                 {t:'cmd', c:'cal', v: calibration or null}   the one the phone keeps (calibrate.js)
//                 {t:'cmd', c:'range'}   start a range test (rangetest.js), or stop the one under way
//                 {t:'cmd', c:'app', v: id}   which installation of the app this is, on connecting
// Page -> phone:  {t:'state', phase, you, bot, server, level, paused, winner, cal, test}
//                   cal: the calibration position being waited for (0..), or -1
//                   test: the range test spot being waited for (0..), or -1
//                 {t:'hit', p}   the player's paddle met the ball, or got to a range test spot
//                                (the phone buzzes)
//                 {t:'point', won}
//                 {t:'cal', v: calibration}   a calibration has just been made, for the phone to keep
(function () {
  'use strict';
  var PS = window.PS;
  function $(id) { return document.getElementById(id); }

  var params = {};
  location.search.replace(/^\?/, '').split('&').forEach(function (kv) {
    if (!kv) return;
    var i = kv.indexOf('=');
    params[i < 0 ? kv : kv.slice(0, i)] = i < 0 ? '' : kv.slice(i + 1);
  });

  // ?tune=reachX:0.5,translation:0 sets paddle settings (see PS.TUNING) from the address. Those
  // then stay as given, whatever the phone's Settings screen says.
  var tunedHere = {};
  decodeURIComponent(params.tune || '').split(',').forEach(function (kv) {
    var pair = kv.split(':');
    if (pair[1] !== undefined && pair[1] !== '' && PS.tune(pair[0], Number(pair[1]))) tunedHere[pair[0]] = true;
  });

  var game = new PS.Game({ level: PS.LEVELS[params.level] ? params.level : 'normal' });
  var controller = new PS.Controller();
  var keys = new PS.KeyInput();
  var auto = new PS.AutoPlayer();
  var renderer = new PS.Renderer($('scene'));
  var sound = new PS.Sound();

  // Who is moving the paddle: null (nobody yet), 'phone', 'keys' (mouse + Space) or 'auto' (demo).
  var mode = 'auto' in params ? 'auto' : null;
  var socket = null;
  var heldUp = false;             // the match was paused because the phone went quiet, or is calibrating or being tested
  var calibrator = null;          // a calibration under way (PS.Calibrator)
  var rangeTest = null;           // a range test under way (PS.RangeTest)
  var calibratedAt = -Infinity;   // when the last of either ended, with the arm wherever that left it
  var calText = 'null';           // the calibration in use, as the phone sent it
  var notice = null, noticeUntil = 0;   // [title, sub] shown over the game for a moment
  var tuneToasts = false;         // show a setting that the phone changes
  var powerAt = -Infinity;
  var toast = '', toastUntil = 0;
  var restartAt = 0;
  var RESUME_MS = 3000;
  var appId = null;               // the installation of the phone app this page came from

  // ---- phone link ----------------------------------------------------------------------------

  function send(obj) {
    if (socket && socket.readyState === 1) socket.send(JSON.stringify(obj));
  }

  function connect() {
    if (!window.WebSocket || location.protocol.indexOf('http') !== 0) return;
    var ws;
    try {
      ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    } catch (e) {
      setTimeout(connect, 2000);
      return;
    }
    socket = ws;
    ws.onopen = function () {
      lastState = '';
      // The phone sends all its settings as a display connects; only later changes are news.
      tuneToasts = false;
      setTimeout(function () { tuneToasts = true; }, 1500);
    };
    ws.onmessage = function (e) {
      var m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      if (!m) return;
      if (m.t === 'm') onMotion(m);
      else if (m.t === 'cmd') onCommand(m);
    };
    ws.onclose = function () {
      if (socket === ws) socket = null;
      setTimeout(connect, 1000);
    };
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

  function useCalibration(raw) {
    var text = JSON.stringify(raw === undefined ? null : raw);
    if (text === calText) return;
    calText = text;
    controller.setCalibration(PS.readCalibration(raw));
    // Its spots were those of the calibration there was.
    if (rangeTest) { endRangeTest(); showNotice('Range test stopped', 'The calibration changed', RESUME_MS); }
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
    useCalibration(cal);
    send({ t: 'cal', v: cal });
    var parts = [];
    function cm(d) { return Math.round(d * 100) + ' cm '; }
    if (t.side !== null) parts.push(cm(t.side) + 'side to side');
    if (t.forward !== null) parts.push(cm(t.forward) + 'forward');
    if (t.up !== null) parts.push(cm(t.up) + 'up');
    var sub = parts.length ? 'Your reach: ' + parts.join(', ') : 'Your reach now spans the table';
    if (unclear.length) sub += '. ' + unclear.join(', ') + ': the phone was turned as when ready, so only quick moves show';
    showNotice('Calibrated', sub, 6000);
  }

  function onMotion(m) {
    controller.onMotion(m, performance.now());
    if (calibrator) {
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
    if (mode !== 'phone') {
      // A phone outranks the keyboard and the demo: start over with it.
      mode = 'phone';
      game.phase = 'idle';
      game.paused = false;
    }
  }

  function onCommand(m) {
    if (m.c === 'level') {
      game.setLevel(m.v);
    } else if (m.c === 'pause') {
      if (!calibrator && !rangeTest && game.phase !== 'idle' && game.phase !== 'over') {
        // Resume tapped while the match waits for the hand after a calibration: no more waiting.
        if (heldUp) calibratedAt = -Infinity;
        game.paused = !game.paused; heldUp = false;
      }
    } else if (m.c === 'restart') {
      if (mode === 'phone' && controller.aimed && !calibrator && !rangeTest) game.startMatch();
    } else if (m.c === 'recenter') {
      toast = 'Recentered'; toastUntil = performance.now() + 1500;
      // The positions taken so far were measured from where the screen used to be.
      if (calibrator) calibrator = new PS.Calibrator();
    } else if (m.c === 'calibrate') {
      rangeTest = null;             // a calibration takes the place of a test
      if (calibrator) {
        endCalibration();
        showNotice('Calibration cancelled', '', RESUME_MS);
      } else if (mode === 'phone' && controller.aimed) {
        calibrator = new PS.Calibrator();
        noticeUntil = 0;
      } else {
        showNotice('Recenter first', 'Point your phone at this screen and tap RECENTER, then calibrate', 4000);
      }
    } else if (m.c === 'app') {
      // The app has been updated while this page was open: get the page that goes with it.
      if (appId !== null && m.v !== appId) location.reload();
      appId = m.v;
    } else if (m.c === 'cal') {
      useCalibration(m.v);
    } else if (m.c === 'range') {
      if (rangeTest) {
        endRangeTest();
        showNotice('Range test stopped', '', RESUME_MS);
      } else if (calibrator) {
        // One thing at a time: the calibration goes on.
      } else if (mode === 'phone' && controller.aimed) {
        rangeTest = new PS.RangeTest(controller.cal, null, controller.pos);
        noticeUntil = 0;
        if (rangeTest.done()) {
          endRangeTest();
          showNotice('Nothing to test', 'The calibration takes the paddle nowhere. Calibrate again', 4000);
        }
      } else {
        showNotice('Recenter first', 'Point your phone at this screen and tap RECENTER, then test', 4000);
      }
    } else if (m.c === 'tune') {
      if (!tunedHere[m.k] && PS.TUNING[m.k] !== m.v && PS.tune(m.k, m.v) && tuneToasts) {
        toast = m.k + ' ' + m.v; toastUntil = performance.now() + 1500;
      }
    }
  }

  // ---- keyboard and mouse ----------------------------------------------------------------------

  function phoneActive() { return mode === 'phone' && controller.connected(performance.now()); }

  var ARROWS = {
    ArrowLeft: ['turn', -1], ArrowRight: ['turn', 1], ArrowUp: ['tilt', 1], ArrowDown: ['tilt', -1],
    Left: ['turn', -1], Right: ['turn', 1], Up: ['tilt', 1], Down: ['tilt', -1]
  };
  // Any press on this page lets the browser play sound: a key, the TV remote's OK, a click, a touch.
  ['keydown', 'keyup', 'mousedown', 'pointerdown', 'pointerup', 'touchend', 'click'].forEach(function (type) {
    window.addEventListener(type, function () { sound.unlock(); }, true);
  });
  sound.unlock();   // and some TV browsers let it play without one

  window.addEventListener('keydown', function (e) {
    var now = performance.now();
    if (e.key === 'Enter') {
      // A TV remote's OK is Enter, pressed there for sound: a match played with the phone is
      // not to start over with the keyboard for that, not even while the phone has gone quiet.
      if (phoneActive() || (mode === 'phone' && game.phase !== 'over')) return;
      if (mode !== 'keys') { mode = 'keys'; game.startMatch(); }
      else if (game.phase === 'idle' || game.phase === 'over') game.startMatch();
    } else if (e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      if (mode === 'keys' && !e.repeat) keys.swingNow(now, e.shiftKey);
    } else if (ARROWS[e.key]) {
      if (mode === 'keys') { e.preventDefault(); keys[ARROWS[e.key][0]] = ARROWS[e.key][1]; }
    } else if (e.key === 'p' || e.key === 'P') {
      if (!phoneActive() && game.phase !== 'idle' && game.phase !== 'over') game.paused = !game.paused;
    } else if (e.key === '1' || e.key === '2' || e.key === '3') {
      if (!phoneActive()) game.setLevel(PS.LEVEL_ORDER[Number(e.key) - 1]);
    }
  });
  window.addEventListener('keyup', function (e) {
    if (ARROWS[e.key] && keys[ARROWS[e.key][0]] === ARROWS[e.key][1]) keys[ARROWS[e.key][0]] = 0;
  });
  window.addEventListener('mousemove', function (e) {
    // The paddle goes where the pointer is, at the depth the paddle waits at.
    var at = renderer.unproject(e.clientX, e.clientY, keys.z);
    keys.moveTo(at[0], at[1]);
  });
  window.addEventListener('mousedown', function () {
    if (mode === 'keys') keys.swingNow(performance.now(), false);
  });
  window.addEventListener('resize', function () { renderer.resize(); });

  // ---- HUD -----------------------------------------------------------------------------------

  var shown = {};
  var wasHeard = false;           // sound was playing at the last look
  function setText(id, text) {
    if (shown[id] === text) return;
    shown[id] = text;
    $(id).textContent = text;
  }
  function setFlag(id, key, on, apply) {
    var k = id + ':' + key;
    if (shown[k] === on) return;
    shown[k] = on;
    apply($(id), on);
  }
  function toggleClass(name) {
    return function (el, on) { if (on) el.classList.add(name); else el.classList.remove(name); };
  }
  function setHidden(el, on) { el.hidden = on; }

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

  function bannerText(now) {
    if (mode === null) return ['Ping Swing', 'Waiting for your phone\u2026'];
    if (mode === 'phone') {
      if (!controller.connected(now)) return ['Phone disconnected', 'Open the Ping Swing app again to carry on'];
      if (!controller.aimed) return ['Point your phone at this screen', 'then tap RECENTER on the phone'];
      if (calibrator) {
        var step = calibrator.current(), wait = Math.ceil(calibrator.getReady());
        var say = step.say + (wait > 0 ? ' \u00b7 ' + wait : ', and hold still');
        // Once the time to get ready is up, a phone that is not pointing is what it is waiting for.
        if (!calibrator.pointing && wait === 0) say = 'Not yet: lay the phone flat and point its top edge at the screen';
        return ['Calibrate ' + (calibrator.step + 1) + '/' + PS.CAL_STEPS.length + ' \u00b7 ' + step.name, say];
      }
      if (rangeTest) {
        var left = Math.ceil(rangeTest.left());
        return ['Range test ' + (rangeTest.index + 1) + '/' + rangeTest.total,
          'Take the paddle into the ring and hold it there' + (left <= 3 ? ' \u00b7 ' + left : '')];
      }
    }
    if (now < noticeUntil) return notice;
    if (game.paused) return ['Paused', mode === 'phone' ? 'Tap RESUME on the phone' : 'Press P to carry on'];
    if (game.phase === 'serve') {
      if (game.server !== 'player') return ['Bot to serve', ''];
      if (game.toss) return ['Now hit it', mode === 'keys' ? 'Press Space as the ball comes down' : 'Swing as the ball comes down'];
      return ['Your serve', mode === 'keys' ? 'Press Space to toss the ball' : 'Flick the phone to toss the ball'];
    }
    if (game.phase === 'point' && game.lastPoint) {
      return POINT_TEXT[game.lastPoint.winner === 'player' ? 'won' : 'lost'][game.lastPoint.reason];
    }
    if (game.phase === 'over') {
      return [game.winner === 'player' ? 'You win!' : 'The bot wins',
        game.score.player + ' \u2013 ' + game.score.ai + '  \u00b7  ' +
        (mode === 'phone' ? 'Tap NEW GAME on the phone' : 'Press Enter to play again')];
    }
    return null;
  }

  function footerText(now) {
    if (now < toastUntil) return toast;
    var text = '';
    if (mode === null) text = 'No phone handy? Press Enter to try it with the mouse and Space bar';
    else if (mode === 'keys') text = 'Mouse moves the paddle \u00b7 Space swings \u00b7 Shift+Space smashes \u00b7 Arrows angle it \u00b7 P pauses \u00b7 1 2 3 level';
    else if (mode === 'phone') text = 'Vol+ on the phone recenters \u00b7 Vol\u2212 pauses';
    else text = 'Demo';
    return text;
  }

  function updateHud(now) {
    setText('pts-you', String(game.score.player));
    setText('pts-bot', String(game.score.ai));
    setText('level', game.level().label.toUpperCase());
    var serving = game.phase !== 'idle' && game.phase !== 'over';
    setFlag('serve-you', 'on', serving && game.server === 'player', toggleClass('on'));
    setFlag('serve-bot', 'on', serving && game.server === 'ai', toggleClass('on'));

    var live = phoneActive();
    setText('link', live ? 'Phone connected' : (mode === 'phone' ? 'Phone disconnected' : 'Waiting for phone'));
    setFlag('link', 'on', live, toggleClass('on'));

    var b = bannerText(now);
    setFlag('banner', 'hidden', !b, setHidden);
    if (b) { setText('banner-title', b[0]); setText('banner-sub', b[1]); }
    setFlag('banner', 'small', !!b && (!!calibrator || !!rangeTest || (game.phase === 'serve' && !game.paused && mode !== null)),
      toggleClass('small'));

    // Playing with the phone gives this page no press to turn its sound on with: ask for one.
    var heard = sound.ready();
    if (heard && !wasHeard) sound.on();
    wasHeard = heard;
    setFlag('sound', 'hidden', heard, setHidden);
    setText('sound', sound.supported() ? 'Sound is off \u00b7 press OK on the TV remote, or any key here'
      : 'This browser cannot play sound');

    setFlag('power', 'hidden', now - powerAt > 1600, setHidden);
    setText('footer', footerText(now));
  }

  var lastState = '';
  function sendState() {
    var s = {
      t: 'state', phase: game.phase, you: game.score.player, bot: game.score.ai,
      server: game.server, level: game.levelKey, paused: game.paused, winner: game.winner,
      cal: calibrator ? calibrator.step : -1, test: rangeTest ? rangeTest.index : -1
    };
    var text = JSON.stringify(s);
    if (text === lastState) return;
    lastState = text;
    if (socket && socket.readyState === 1) socket.send(text);
    else lastState = '';
  }

  // ---- loop ----------------------------------------------------------------------------------

  function drainEvents(now) {
    var ev = game.events, i, e;
    for (i = 0; i < ev.length; i++) {
      e = ev[i];
      if (e.type === 'paddle') {
        sound.paddle(e.power);
        renderer.addFlash(e.p, now);
        if (e.who === 'player') {
          powerAt = now;
          $('power-fill').style.height = Math.round(e.power * 100) + '%';
          if (mode === 'phone') send({ t: 'hit', p: Math.round(e.power * 100) / 100 });
        }
      } else if (e.type === 'bounce') {
        sound.table();
        renderer.addMark(e.x, e.z, now);
      } else if (e.type === 'net') {
        sound.net();
      } else if (e.type === 'point') {
        sound.point(e.winner === 'player');
        if (mode === 'phone') send({ t: 'point', won: e.winner === 'player' });
      } else if (e.type === 'over') {
        sound.over(e.winner === 'player');
        restartAt = now + 4000;
      }
    }
    ev.length = 0;
  }

  var last = 0;
  function frame(ts) {
    var now = performance.now();
    var dt = Math.min(0.05, Math.max(0, (ts - last) / 1000));
    last = ts;

    var control = null, guide = null;
    if (mode === 'phone') {
      // The phone can play once its motion is arriving and it has been aimed with Recenter (it
      // asks for a new aim whenever its app has been in the background).
      var ready = controller.connected(now) && controller.aimed;
      if (calibrator && !ready) endCalibration();
      if (rangeTest && !ready) endRangeTest();
      // While calibrating, the paddle is shown on the spot being calibrated instead (the guide).
      if (calibrator) guide = { at: calibrator.current().at, q: controller.q, hold: calibrator.progress() };
      // The paddle follows the phone whenever its motion is arriving, aimed or not.
      control = controller.connected(now) && !calibrator ? controller.control(now) : null;
      // In a range test the paddle is the player's own, and the spot to take it to is shown too.
      if (rangeTest) {
        var went = rangeTest.update(dt, control && control.pos);
        if (went === 'reached') { sound.table(); send({ t: 'hit', p: 0.3 }); }
        else if (went === 'missed') sound.net();
        if (rangeTest.done()) finishRangeTest();
        else guide = { at: rangeTest.target, hold: rangeTest.progress(), target: true };
      }
      // After a calibration or a test the match waits a moment more, for the hand to come back to ready.
      var playing = ready && !calibrator && !rangeTest && now - calibratedAt >= RESUME_MS;
      if (playing && game.phase === 'idle') game.startMatch();
      // Losing that mid-match pauses the match; getting it back carries on.
      if (!playing && !game.paused && game.phase !== 'idle' && game.phase !== 'over') { game.paused = true; heldUp = true; }
      else if (playing && heldUp) { game.paused = false; heldUp = false; }
    } else if (mode === 'keys') {
      control = keys.control(now);
    } else if (mode === 'auto') {
      if (game.phase === 'idle' || (game.phase === 'over' && now >= restartAt)) game.startMatch();
      control = auto.control(game);
    }

    game.update(dt, control);
    drainEvents(now);
    renderer.draw(game, now, guide);
    updateHud(now);
    sendState();
    requestAnimationFrame(frame);
  }

  window.pingSwing = {
    game: game, controller: controller, keys: keys, renderer: renderer,
    mode: function () { return mode; },
    calibrating: function () { return calibrator ? calibrator.step : -1; },
    rangeTest: function () { return rangeTest; }
  };

  connect();
  requestAnimationFrame(function (ts) { last = ts; requestAnimationFrame(frame); });
})();
