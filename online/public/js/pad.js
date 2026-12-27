// The phone as a controller without the app: comes into a screen's room by its code, streams the
// phone's motion there and shows the buttons. It is MainActivity and PaddleService over again as far as
// a browser goes, and says the same things to the page (shell.js lists them). What a browser cannot do:
// go on with the screen off, take the volume keys, or, on an iPhone, buzz.
(function () {
  'use strict';
  var PS = window.PS;
  function $(id) { return document.getElementById(id); }

  var LEVELS = ['easy', 'normal', 'hard'], LEVEL_LABEL = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
  var NO_MOTION_MS = 2500;        // a phone that has given no motion by then has none to give
  var CALL_AGAIN_MS = 20000, CALLS = 3;

  var store = {
    get: function (key) { try { return JSON.parse(localStorage.getItem('pingswing.pad.' + key)); } catch (e) { return null; } },
    set: function (key, value) { try { localStorage.setItem('pingswing.pad.' + key, JSON.stringify(value)); } catch (e) { /* not kept, then */ } }
  };

  var id = PS.tab.get('pad') || PS.newId();
  PS.tab.set('pad', id);

  var socket = null, code = '', slot = Number(PS.tab.get('slot')) || 0;
  var screenHere = false, up = false, heading = null, joining = false;
  var games = [], game = {}, side = 0;
  var settings = [], tuned = store.get('tune') || {}, calibration = store.get('cal');
  var calls = 0, calledAt = 0;

  // ---- motion ------------------------------------------------------------------------------------

  // By a clock that a reload of the page does not set back.
  function now() { return performance.timeOrigin + performance.now(); }

  var link = PS.directLink(function (m) { if (socket) socket.send(JSON.stringify(m)); });
  var queue = new PS.MotionQueue();
  var motion = new PS.PhoneMotion(function (sample) {
    if (!socket || !screenHere) { queue.clear(); return; }
    var direct = link.up();
    queue.send(PS.motionText(sample, heading), direct ? link : socket);
    if (direct) calls = 0; else {
      // Through the room for now; every so often the direct way is tried again.
      if (!link.busy() && calls < CALLS && sample.ts - calledAt > CALL_AGAIN_MS) call();
    }
  });

  function call() {
    calls++;
    calledAt = now();
    link.offer();
  }

  // Some browsers, an iPhone's above all, give motion only when asked, and only take the question from a tap.
  function askForMotion() {
    var asks = [window.DeviceMotionEvent, window.DeviceOrientationEvent].filter(function (E) { return E && E.requestPermission; });
    return Promise.all(asks.map(function (E) { return E.requestPermission(); })).then(function (answers) {
      if (answers.some(function (a) { return a !== 'granted'; })) throw new Error('denied');
    });
  }

  var listening = false;
  function listen() {
    if (listening) return;
    listening = true;
    window.addEventListener('deviceorientation', motion.onOrientation);
    window.addEventListener('devicemotion', function (e) { motion.onMotion(e, performance.timeOrigin + (e.timeStamp || performance.now())); });
  }

  function motionComes() {
    return new Promise(function (resolve, reject) {
      var began = Date.now();
      (function look() {
        if (motion.latest()) resolve();
        else if (Date.now() - began > NO_MOTION_MS) reject(new Error('none'));
        else setTimeout(look, 50);
      })();
    });
  }

  // The screen has to stay on: with it off a browser gets no motion.
  var lock = null;
  function stayOn() {
    if (!navigator.wakeLock || !socket || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(function (it) { lock = it; }, function () { /* it dims, then */ });
  }

  // ---- the room ----------------------------------------------------------------------------------

  function complain(text) { $('complaint').textContent = text; }

  function join() {
    var typed = $('code').value.replace(/\D/g, '');
    if (joining) return;
    if (typed.length !== 6) { complain('The code is the six digits on the TV or PC.'); return; }
    complain('');
    joining = true;
    askForMotion().then(function () {
      listen();
      return motionComes();
    }).then(function () {
      joining = false;
      code = typed;
      try { history.replaceState(null, '', location.pathname + '#' + code); } catch (e) { /* no matter */ }
      enter();
    }, function (why) {
      joining = false;
      if (why.message === 'none') {
        complain(window.isSecureContext ? 'This device gives no motion. Open this page on a phone, in Chrome or Safari.'
          : 'A phone gives its motion only to a page opened with https://');
      } else {
        complain('Without the motion sensors the phone cannot play. Allow them when asked, or in the site settings of the browser; on an iPhone, close this tab and open it again to be asked anew.');
      }
    });
  }

  function enter() {
    $('join').hidden = true;
    $('pad').hidden = false;
    if (document.activeElement) document.activeElement.blur();
    socket = PS.openSocket({
      address: function () { return code + '?role=pad&id=' + id + (slot ? '&slot=' + slot : ''); },
      onUp: function () { up = true; render(); },
      onDown: function () { up = false; setScreen(false); },
      onText: onText,
      onRoom: function (m) {
        if (m.t === 'welcome') {
          slot = m.slot;
          PS.tab.set('slot', String(slot));
          render();
        } else if (m.t === 'screen') setScreen(!!m.here);
      },
      onRefused: function (why) {
        leave(why === 4404 ? 'There is no room ' + code + '. Look at the code on the TV or PC.'
          : (why === 4403 ? 'Two players are in that room already.' : (why === 4000 ? 'This phone has joined in another tab.' : 'The room closed the connection.')));
      }
    });
    stayOn();
    render();
  }

  function leave(text) {
    if (socket) socket.stop();
    socket = null;
    link.drop();
    screenHere = up = false;
    games = [];
    game = {};
    slot = 0;
    PS.tab.set('slot', '');
    if (lock) { lock.release().catch(function () {}); lock = null; }
    Array.prototype.forEach.call(document.querySelectorAll('dialog[open]'), function (d) { d.close(); });
    $('pad').hidden = true;
    $('join').hidden = false;
    complain(text || '');
  }

  function setScreen(here) {
    screenHere = here;
    link.drop();
    if (here) {
      // A page that has just connected knows none of the player's settings.
      settings.forEach(function (s) { tellTune(s); });
      command('cal', calibration);
      calls = 0;
      call();
    } else {
      game = {};
      games = [];
      side = 0;
    }
    render();
  }

  function send(obj) { if (socket && screenHere) socket.send(JSON.stringify(obj)); }
  function command(name, value) {
    var m = { t: 'cmd', c: name };
    if (value !== undefined) m.v = value;
    send(m);
  }

  function buzz(pattern) {
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* it cannot */ }
  }

  function onText(text) {
    var m;
    try { m = JSON.parse(text); } catch (e) { return; }
    if (!m) return;
    if (m.t === 'rtc') link.take(m);
    else if (m.t === 'hit') buzz(Math.round(18 + 50 * Math.min(1, Math.max(0, Number(m.p) || 0))));
    else if (m.t === 'point') buzz(m.won ? [40, 70, 60] : 160);
    else if (m.t === 'games' && Array.isArray(m.v)) { games = m.v; render(); }
    else if (m.t === 'cal' && m.v) {
      buzz([40, 70, 60]);         // the last position was taken, and that is all of them
      keepCalibration(m.v);
    } else if (m.t === 'state') {
      if (m.cal > 0 && m.cal > game.cal) buzz(25);
      game = m;
      render();
    }
  }

  function keepCalibration(v) {
    calibration = v;
    store.set('cal', v);
    command('cal', v);
    render();
  }

  // ---- buttons -----------------------------------------------------------------------------------

  // The hand around a phone that is swung touches the screen, and presses nothing by it.
  function isGrip(since) { return !!game.grip && motion.swungSince(since); }

  // down() as the finger comes down, up() as it goes, whichever way it goes.
  function onHold(button, down, up) {
    var held = null;
    button.addEventListener('pointerdown', function (e) {
      if (held !== null || isGrip(now())) return;
      held = e.pointerId;
      try { button.setPointerCapture(held); } catch (err) { /* it is told of the end all the same */ }
      button.classList.add('down');
      down();
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (type) {
      button.addEventListener(type, function (e) {
        if (e.pointerId !== held) return;
        held = null;
        button.classList.remove('down');
        up();
      });
    });
  }

  function onTap(button, tap) {
    var downAt = 0;
    button.addEventListener('pointerdown', function () { downAt = now(); });
    button.addEventListener('click', function () { if (!downAt || !isGrip(downAt)) tap(); });
  }

  function pushSide(way) {
    if (way === side) return;
    side = way;
    command('side', String(way));
  }

  var toastTimer = null;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $('toast').hidden = true; }, 3000);
  }

  function recenter() {
    var q = motion.latest(), to = q && PS.phoneHeading(q);
    if (to === null) {
      toast('Hold the phone flat like a remote, top edge towards the screen, then tap Recenter.');
      return;
    }
    heading = to;
    command('recenter');
    buzz(15);
    render();
  }

  // Something to choose from: items are [text, what it does].
  function choose(title, items) {
    var box = $('list-items');
    $('list-title').textContent = title;
    box.textContent = '';
    items.forEach(function (item) {
      var button = document.createElement('button');
      button.textContent = item[0];
      button.onclick = function () { $('list').close(); item[1](); };
      box.appendChild(button);
    });
    $('list').showModal();
  }

  onHold($('action'), function () { send({ t: 'cmd', c: 'act', v: 1 }); }, function () { send({ t: 'cmd', c: 'act', v: 0 }); });
  // With both held the last one pressed counts, and letting go of the other changes nothing.
  onHold($('left'), function () { pushSide(-1); }, function () { if (side === -1) pushSide(0); });
  onHold($('right'), function () { pushSide(1); }, function () { if (side === 1) pushSide(0); });
  onTap($('recenter'), recenter);
  onTap($('pause'), function () { command('pause'); });
  onTap($('restart'), function () { command('restart'); });
  onTap($('level'), function () { command('level', LEVELS[(LEVELS.indexOf(game.level) + 1) % LEVELS.length]); });
  onTap($('games'), function () {
    choose('Games', games.map(function (g) {
      return [String(g.title), function () { command('game', g.id); }];
    }).concat([['Show all the games on the screen', function () { command('menu'); }]]));
  });
  onTap($('calibrate'), function () {
    if (game.cal >= 0) command('calibrate');
    else if (heading === null) toast('Tap Recenter first.');
    else if (!calibration) command('calibrate');
    else choose('Calibrated \u2713', [
      ['Calibrate again', function () { command('calibrate'); }],
      ['Remove the calibration', function () { keepCalibration(null); }]
    ]);
  });
  onTap($('range'), function () {
    if (heading === null) toast('Tap Recenter first.');
    else command('range');
  });
  onTap($('settings'), function () { $('tuning').showModal(); });
  onTap($('leave'), function () { leave(); });
  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (button) {
    button.onclick = function () { button.closest('dialog').close(); };
  });

  // ---- settings ----------------------------------------------------------------------------------

  function tuneOf(s) { return typeof tuned[s.key] === 'number' ? tuned[s.key] : s.value; }
  function tellTune(s) { send({ t: 'cmd', c: 'tune', k: s.key, v: tuneOf(s) }); }

  fetch('tuning.json').then(function (r) { return r.json(); }).then(function (list) {
    var refresh = [];
    settings = list;
    list.forEach(function (s) {
      var label = document.createElement('label'), value = document.createElement('output');
      var bar = document.createElement('input'), hint = document.createElement('small');
      function show() {
        bar.value = tuneOf(s);
        value.textContent = tuneOf(s).toFixed(2) + (tuneOf(s) === s.value ? '' : ' \u2022');
      }
      label.textContent = s.label;
      label.appendChild(value);
      hint.textContent = s.hint;
      bar.type = 'range';
      bar.min = s.min; bar.max = s.max; bar.step = s.step;
      bar.oninput = function () {
        tuned[s.key] = Number(bar.value);
        store.set('tune', tuned);
        tellTune(s);
        show();
      };
      [label, bar, hint].forEach(function (el) { $('sliders').appendChild(el); });
      refresh.push(show);
      show();
      tellTune(s);                // in case the screen was there before this list
    });
    $('reset').onclick = function () {
      tuned = {};
      store.set('tune', tuned);
      settings.forEach(tellTune);
      refresh.forEach(function (show) { show(); });
    };
  }).catch(function () { $('settings').hidden = true; });

  // ---- what is shown -----------------------------------------------------------------------------

  function hintOf(tennis, menu) {
    if (!up) return 'Connecting\u2026';
    if (!screenHere) return 'Waiting for the screen: is the game page still open there?';
    if (game.watching) return 'Player ' + (3 - slot) + ' is playing. Pick a game marked 2P to play together.';
    if (menu) return heading === null ? 'Point the phone at the screen and tap Recenter, or tap Games to pick one here.' : 'Point the phone at a game and tap PLAY, or tap Games to pick one here.';
    if (heading === null) return 'Point the top of the phone at the screen and tap Recenter.';
    if (game.cal >= 0) return 'Calibrating: follow the steps on the screen.';
    if (game.test >= 0) return 'Range test: take the paddle into each ring on the screen and hold it there.';
    if (game.paused) return 'Paused.';
    if (tennis && game.phase === 'over') return game.winner === 'player' ? 'You win! Tap New game to play again.' : (game.rival || 'The bot') + ' wins. Tap New game for a rematch.';
    if (tennis && game.phase === 'serve' && game.server === 'player') return 'Your serve: flick the phone to toss the ball, then hit it as it comes down';
    if (tennis) return 'The paddle on the screen follows your phone. Swing it through the ball.';
    return game.phase === 'over' ? 'Game over. Tap New game to play again.' : String(game.hint || '');
  }

  function render() {
    var tennis = game.game === 'tennis', menu = !game.game || game.game === 'menu', watching = !!game.watching;
    var canPlay = screenHere && heading !== null && !menu;
    $('pad').className = slot === 2 ? 'second' : '';
    $('who').textContent = 'PLAYER ' + (slot || 1);
    $('status').textContent = screenHere ? 'Room ' + code : 'Not connected';
    $('status').className = screenHere ? 'on' : '';
    $('score').textContent = !screenHere ? '' : (menu ? 'Pick a game' : (watching ? String(game.title || 'Table Tennis')
      : (tennis ? 'YOU ' + game.you + ' : ' + game.bot + ' ' + String(game.rival || 'bot').toUpperCase() : game.score + (game.sub ? ' \u00b7 ' + game.sub : ''))));
    $('hint').textContent = hintOf(tennis, menu);
    $('action').hidden = !(screenHere && game.action);
    $('action').textContent = String(game.action || '').toUpperCase();
    $('sides').hidden = !(screenHere && game.sides);
    if ($('sides').hidden) pushSide(0);
    $('pause').disabled = !canPlay || watching || game.phase === 'idle' || game.phase === 'over';
    $('pause').textContent = game.paused ? 'Resume' : 'Pause';
    $('restart').disabled = !canPlay;
    $('level').disabled = !screenHere || watching || !game.level;
    $('level').textContent = LEVEL_LABEL[game.level] ? 'Level: ' + LEVEL_LABEL[game.level] : 'Level';
    $('games').disabled = !screenHere || !games.length;
    $('calibrate').hidden = $('range').hidden = !tennis || watching;
    $('calibrate').textContent = game.cal >= 0 ? 'Stop calibrating' : (calibration ? 'Calibrated \u2713' : 'Calibrate');
    $('range').textContent = game.test >= 0 ? 'Stop test' : 'Test range';
    $('range').disabled = game.cal >= 0;
  }

  // A phone that is locked or put away gives no motion, and its connection may live on: it leaves the
  // room, so that the other player can go on alone, and comes back as the page is looked at again.
  document.addEventListener('visibilitychange', function () {
    if (!socket) return;
    if (document.visibilityState !== 'visible') {
      socket.rest();
      return;
    }
    stayOn();
    socket.hurry();
  });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  $('join').addEventListener('submit', function (e) { e.preventDefault(); join(); });
  $('code').addEventListener('input', function () {
    var digits = this.value.replace(/\D/g, '').slice(0, 6);
    this.value = digits.length > 3 ? digits.slice(0, 3) + ' ' + digits.slice(3) : digits;
  });
  function fromAddress() {
    var at = /^#(\d{6})$/.exec(location.hash);
    if (at && !socket) $('code').value = at[1].slice(0, 3) + ' ' + at[1].slice(3);
  }
  // The app does it better, for those who have it: it takes the room over from this page (MainActivity.kt).
  $('app').hidden = !/Android/.test(navigator.userAgent);
  $('app').addEventListener('click', function (e) {
    var typed = $('code').value.replace(/\D/g, '');
    this.href = 'pingswing://join?room=' + encodeURIComponent(location.href.split(/[?#]/)[0] + '#' + typed);
    if (typed.length === 6) return;
    complain('Type the code first.');
    e.preventDefault();
  });
  window.addEventListener('hashchange', fromAddress);
  fromAddress();

  // For tests/online/room.js.
  window.pingPad = { direct: function () { return link.up(); } };
})();
