// Wires the page together: the socket to the phone, the input source, the game loop and the HUD.
//
// Phone -> page:  {t:'m', ...} motion (see controller.js)
//                 {t:'cmd', c:'pause'|'restart'|'level'|'recenter', v?}
//                 {t:'cmd', c:'tune', k: key of PS.TUNING, v: number}   a setting on the phone
// Page -> phone:  {t:'state', phase, you, bot, server, level, paused, winner}
//                 {t:'hit', p}   the player's paddle met the ball (the phone buzzes)
//                 {t:'point', won}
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
  var lostPhone = false;          // the match was paused because the phone went quiet
  var tuneToasts = false;         // show a setting that the phone changes
  var powerAt = -Infinity;
  var toast = '', toastUntil = 0;
  var restartAt = 0;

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

  function onMotion(m) {
    controller.onMotion(m, performance.now());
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
      if (game.phase !== 'idle' && game.phase !== 'over') { game.paused = !game.paused; lostPhone = false; }
    } else if (m.c === 'restart') {
      if (mode === 'phone' && controller.calibrated) game.startMatch();
    } else if (m.c === 'recenter') {
      toast = 'Recentered'; toastUntil = performance.now() + 1500;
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
  window.addEventListener('keydown', function (e) {
    sound.unlock();
    var now = performance.now();
    if (e.key === 'Enter') {
      if (phoneActive()) return;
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
    sound.unlock();
    if (mode === 'keys') keys.swingNow(performance.now(), false);
  });
  window.addEventListener('resize', function () { renderer.resize(); });

  // ---- HUD -----------------------------------------------------------------------------------

  var shown = {};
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
      if (!controller.calibrated) return ['Point your phone at this screen', 'then tap RECENTER on the phone'];
    }
    if (game.paused) return ['Paused', mode === 'phone' ? 'Tap RESUME on the phone' : 'Press P to carry on'];
    if (game.phase === 'serve') {
      if (game.server !== 'player') return ['Bot to serve', ''];
      return ['Your serve', mode === 'keys' ? 'Put the paddle behind the ball and press Space' : 'Swing the paddle through the ball'];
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
    if (!sound.ready()) text += '  \u00b7  Press any key here for sound';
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
    setFlag('banner', 'small', !!b && game.phase === 'serve' && !game.paused && mode !== null, toggleClass('small'));

    setFlag('power', 'hidden', now - powerAt > 1600, setHidden);
    setText('footer', footerText(now));
  }

  var lastState = '';
  function sendState() {
    var s = {
      t: 'state', phase: game.phase, you: game.score.player, bot: game.score.ai,
      server: game.server, level: game.levelKey, paused: game.paused, winner: game.winner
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

    var control = null;
    if (mode === 'phone') {
      // The phone can play once its motion is arriving and it has been aimed with Recenter (it
      // asks for a new aim whenever its app has been in the background).
      var ready = controller.connected(now) && controller.calibrated;
      // The paddle follows the phone whenever its motion is arriving, calibrated or not.
      control = controller.connected(now) ? controller.control(now) : null;
      if (ready && game.phase === 'idle') game.startMatch();
      // Losing that mid-match pauses the match; getting it back carries on.
      if (!ready && !game.paused && game.phase !== 'idle' && game.phase !== 'over') { game.paused = true; lostPhone = true; }
      else if (ready && lostPhone) { game.paused = false; lostPhone = false; }
    } else if (mode === 'keys') {
      control = keys.control(now);
    } else if (mode === 'auto') {
      if (game.phase === 'idle' || (game.phase === 'over' && now >= restartAt)) game.startMatch();
      control = auto.control(game);
    }

    game.update(dt, control);
    drainEvents(now);
    renderer.draw(game, now);
    updateHud(now);
    sendState();
    requestAnimationFrame(frame);
  }

  window.pingSwing = {
    game: game, controller: controller, keys: keys, renderer: renderer,
    mode: function () { return mode; }
  };

  connect();
  requestAnimationFrame(function (ts) { last = ts; requestAnimationFrame(frame); });
})();
