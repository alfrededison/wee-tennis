// Wires the page together: the socket to the phone, who is playing and with what, the menu and
// the game that is on, the frame loop and the HUD around it.
//
// Phone -> page:  {t:'m', ...} motion (see controller.js)
//                 {t:'cmd', c:'app', v: id}   which installation of the app this is, on connecting
//                 {t:'cmd', c:'tune', k: key of PS.TUNING, v: number}   a setting on the phone
//                 {t:'cmd', c:'cal', v: calibration or null}   the one the phone keeps (calibrate.js)
//                 {t:'cmd', c:'game', v: id}   open that game;  {t:'cmd', c:'menu'}   back to the menu
//                 {t:'cmd', c:'act', v: 1 or 0}   the action button went down, or came up
//                 {t:'cmd', c:'side', v: '-1' or '1' or '0'}   a side button went down (left, right), or came up
//                 {t:'cmd', c:'recenter'}   the phone has been aimed anew
//                 {t:'cmd', c:'pause'|'restart'|'level', v?} and anything else: the game's own
//                   (games/tennis.js lists table tennis's)
// Page -> phone:  {t:'games', v: [{id, title}]}   the games there are, on connecting
//                 {t:'state', game, phase, paused, ...}   whenever it changes. game: the id of the
//                   game that is on, or 'menu'. The rest is the game's:
//                   table tennis: you, bot, server, level, winner,
//                     cal: the calibration position being waited for (0..), or -1
//                     test: the range test spot being waited for (0..), or -1
//                   an arcade game: title, score and sub (texts), level, hint (how to play),
//                     action (what the action button does, '' for none), sides (two
//                     more buttons, left and right, are of use), grip (a round is on that is
//                     played by swinging the phone: touches that come with a swing are none)
//                 {t:'hit', p}   something was hit, caught or reached (the phone buzzes)
//                 {t:'point', won}   a point, or a round, has ended
//                 {t:'cal', v: calibration}   a calibration has just been made, for the phone to keep
//
// What a game gets (ctx), and what it gives back from create(ctx):
//   ctx.canvas, ctx.g              the canvas and its 2D context
//   ctx.params                     the address's ?query
//   ctx.controller, ctx.sound      PS.Controller, fed every motion sample; PS.Sound
//   ctx.mode()                     who is playing: null (nobody yet), 'phone', 'keys' or 'auto'
//   ctx.phoneActive()              ... a phone, and its motion is arriving;  phoneReady(): and aimed
//   ctx.input                      where the player points and the action button (games.js)
//   ctx.send(obj), ctx.buzz(power) to the phone
//   ctx.begin(), ctx.end()         around drawing in the 1600 x 900 field (games.js)
//   ctx.hud                        setText(id, text), setFlag(id, key, on, apply), toggleClass, setHidden
//   ctx.store                      get(key), set(key, text): kept by this browser
//   ctx.useCalibration(raw), ctx.launch(id, byHand), ctx.menu()
//   -> { frame(dt, now),           update and draw
//        banner(now) -> {title, sub, small} or null,  footer(now) -> text,  state() -> for the phone,
//        onCommand(m, now), onMotion(m, now), onMode(mode), onKey(e, down, now),
//        onMouseMove(e), onMouseDown(e, fieldX, fieldY), autoInput(), resize(), destroy(),
//        ended() -> whether what was being played is over (so the keyboard may take it up) }
//      all but frame are optional.
(function () {
  'use strict';
  var PS = window.PS, F = PS.FIELD, clamp = PS.clamp;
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

  // ?level=hard: the level every game starts at, until the player picks another.
  if (PS.ARCADE_LEVELS.indexOf(params.level) >= 0) PS.Arcade.level = params.level;

  var canvas = $('scene'), g = canvas.getContext('2d');
  var controller = new PS.Controller();
  var sound = new PS.Sound();

  // Who is playing: null (nobody yet), 'phone', 'keys' (mouse and keyboard) or 'auto' (demo).
  var mode = 'auto' in params ? 'auto' : null;
  var socket = null;
  var active = null;              // the menu, or the game that is on
  var current = null;             // ... its id; null for the menu
  var calText = 'null';           // the calibration in use, as the phone sent it
  var tuneToasts = false;         // show a setting that the phone changes
  var toast = '', toastUntil = 0;
  var appId = null;               // the installation of the phone app this page came from
  var wasHeard = false;           // sound was playing at the last look
  var view = { w: 0, h: 0, css: 1, scale: 1, ox: 0, oy: 0 };   // the canvas, and the field's place in it

  function phoneActive() { return mode === 'phone' && controller.connected(performance.now()); }
  function phoneReady() { return phoneActive() && controller.aimed; }

  function setMode(to) {
    if (mode === to) return;
    mode = to;
    if (active && active.onMode) active.onMode(to);
  }

  function say(text, ms) {
    toast = text;
    toastUntil = performance.now() + (ms || 1500);
  }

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
      send({ t: 'games', v: PS.GAME_LIST.map(function (def) { return { id: def.id, title: def.title }; }) });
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
      act = false;                  // a button held as the link went is not held for ever
      if (active && active.onCommand) active.onCommand({ t: 'cmd', c: 'side', v: '0' }, performance.now());
      setTimeout(connect, 1000);
    };
  }

  // Starts or stops using a calibration, as the phone sent it. Returns whether it is another one.
  function useCalibration(raw) {
    var text = JSON.stringify(raw === undefined ? null : raw);
    if (text === calText) return false;
    calText = text;
    controller.setCalibration(PS.readCalibration(raw));
    return true;
  }

  function onMotion(m) {
    var now = performance.now();
    controller.onMotion(m, now);
    if (mode !== 'phone') setMode('phone');       // a phone outranks the keyboard and the demo
    if (active.onMotion) active.onMotion(m, now);
  }

  function onCommand(m) {
    var now = performance.now();
    if (m.c === 'app') {
      // The app has been updated while this page was open: get the page that goes with it.
      if (appId !== null && m.v !== appId) location.reload();
      appId = m.v;
    } else if (m.c === 'tune') {
      if (!tunedHere[m.k] && PS.TUNING[m.k] !== m.v && PS.tune(m.k, m.v) && tuneToasts) say(m.k + ' ' + m.v);
    } else if (m.c === 'menu') {
      show(null);
    } else if (m.c === 'game') {
      if (m.v !== current && PS.GAMES[m.v]) show(m.v);
    } else if (m.c === 'act') {
      if (m.v && !act) pressed = 'phone';
      act = !!m.v;
    } else {
      if (m.c === 'recenter') say('Recentered');
      else if (m.c === 'cal') m.changed = useCalibration(m.v);
      if (active.onCommand) active.onCommand(m, now);
    }
  }

  // ---- pointing and pressing -------------------------------------------------------------------

  var POINT_SMOOTH = 0.04;        // seconds; takes the hand's tremble out of the pointer
  var ARROW_SPEED = 1.6;          // how fast an arrow key carries the pointer: field halves a second
  var ARROWS = {
    ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', 1], ArrowDown: ['y', -1],
    Left: ['x', -1], Right: ['x', 1], Up: ['y', 1], Down: ['y', -1]
  };

  var mouse = { x: 0, y: 0, down: false };
  var arrows = { x: 0, y: 0 };    // the arrow keys held: -1, 0 or 1 each way
  var byArrows = false;           // the arrow keys, not the mouse, moved the pointer last
  var space = false;              // Space is down
  var act = false;                // the phone's action button is down
  var pressed = null;             // a press no frame has seen yet: 'phone', 'key' or 'mouse'
  var input = { x: 0, y: 0, px: F.W / 2, py: F.H / 2, roll: 0, fire: false, pressed: false, by: null, pointing: false, phone: false };

  function toField(e) {
    return [(e.clientX * view.css - view.ox) / view.scale, (e.clientY * view.css - view.oy) / view.scale];
  }

  // What the player is doing this frame, from whoever is playing.
  function readInput(dt, now) {
    if (phoneActive()) {
      var at = controller.aimed ? PS.pointAt(controller.tip) : { x: 0, y: 0 };
      var blend = 1 - Math.exp(-dt / POINT_SMOOTH);
      input.x += (at.x - input.x) * blend;
      input.y += (at.y - input.y) * blend;
      input.roll = controller.aimed ? PS.rollOf(controller.q) : 0;
      input.fire = act;
      input.pointing = true;
    } else if (mode === 'auto') {
      var want = active.autoInput ? active.autoInput() : null;
      if (want) {
        input.x = clamp(want.px / F.W * 2 - 1, -1, 1);
        input.y = clamp(1 - want.py / F.H * 2, -1, 1);
      } else {
        input.x = Math.sin(now / 1100) * 0.8;
        input.y = Math.sin(now / 1700) * 0.5;
      }
      input.roll = 0;
      input.fire = want ? !!want.fire : true;
      input.pointing = false;
    } else {
      if (byArrows) {
        input.x = clamp(input.x + arrows.x * ARROW_SPEED * dt, -1, 1);
        input.y = clamp(input.y + arrows.y * ARROW_SPEED * dt, -1, 1);
      } else {
        input.x = mouse.x;
        input.y = mouse.y;
      }
      input.roll = 0;
      input.fire = space || mouse.down;
      input.pointing = !byArrows;
    }
    input.px = (input.x + 1) / 2 * F.W;
    input.py = (1 - input.y) / 2 * F.H;
    input.phone = phoneActive();
    input.pressed = pressed !== null;
    input.by = pressed;
    pressed = null;
  }

  // Any press on this page lets the browser play sound: a key, the TV remote's OK, a click, a touch.
  ['keydown', 'keyup', 'mousedown', 'pointerdown', 'pointerup', 'touchend', 'click'].forEach(function (type) {
    window.addEventListener(type, function () { sound.unlock(); }, true);
  });
  sound.unlock();   // and some TV browsers let it play without one

  window.addEventListener('keydown', function (e) {
    var now = performance.now(), k = e.key;
    if (k === 'Escape' || k === 'Esc') {
      if (current) show(null);
      return;
    }
    if (k === 'Enter') {
      // A TV remote's OK is Enter, pressed there for sound: with the phone playing, the press
      // that turns the sound on does nothing else, and what is played with the phone is not to
      // start over with the keyboard, not even while the phone has gone quiet, until it is over.
      if (mode === 'phone' && !wasHeard) return;
      if (mode !== 'phone' || (!phoneActive() && (!active.ended || active.ended()))) setMode('keys');
    }
    if (ARROWS[k]) {
      e.preventDefault();
      arrows[ARROWS[k][0]] = ARROWS[k][1];
      byArrows = true;
    } else if (k === ' ' || k === 'Spacebar') {
      e.preventDefault();
      if (!e.repeat && !phoneActive()) pressed = 'key';
      space = true;
    }
    if (active.onKey) active.onKey(e, true, now);
  });
  window.addEventListener('keyup', function (e) {
    var k = e.key;
    if (ARROWS[k] && arrows[ARROWS[k][0]] === ARROWS[k][1]) arrows[ARROWS[k][0]] = 0;
    if (k === ' ' || k === 'Spacebar') space = false;
    if (active.onKey) active.onKey(e, false, performance.now());
  });
  window.addEventListener('mousemove', function (e) {
    var at = toField(e);
    mouse.x = clamp(at[0] / F.W * 2 - 1, -1, 1);
    mouse.y = clamp(1 - at[1] / F.H * 2, -1, 1);
    byArrows = false;
    if (active.onMouseMove) active.onMouseMove(e);
  });
  window.addEventListener('mousedown', function (e) {
    mouse.down = true;
    if (!phoneActive()) pressed = 'mouse';
    var at = toField(e);
    if (active.onMouseDown) active.onMouseDown(e, at[0], at[1]);
  });
  window.addEventListener('mouseup', function () { mouse.down = false; });
  window.addEventListener('blur', function () {
    mouse.down = space = false;
    arrows.x = arrows.y = 0;
  });

  // ---- the canvas ------------------------------------------------------------------------------

  function resize() {
    var w = Math.max(320, window.innerWidth || 1280), h = Math.max(200, window.innerHeight || 720);
    // Never render more than 1920 pixels wide: plenty for a TV, and cheap enough for one.
    var scale = Math.min(Math.min(window.devicePixelRatio || 1, 2), 1920 / w);
    canvas.width = view.w = Math.round(w * scale);
    canvas.height = view.h = Math.round(h * scale);
    view.css = scale;
    view.scale = Math.min(view.w / F.W, view.h / F.H);
    view.ox = (view.w - F.W * view.scale) / 2;
    view.oy = (view.h - F.H * view.scale) / 2;
    if (active && active.resize) active.resize();
  }
  window.addEventListener('resize', resize);

  // Between these two, what is drawn is in field units and kept to the field.
  function begin() {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#060a18';
    g.fillRect(0, 0, view.w, view.h);
    g.save();
    g.setTransform(view.scale, 0, 0, view.scale, view.ox, view.oy);
    g.beginPath();
    g.rect(0, 0, F.W, F.H);
    g.clip();
  }
  function end() { g.restore(); }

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

  function updateHud(now) {
    var live = phoneActive();
    setText('link', live ? 'Phone connected' : (mode === 'phone' ? 'Phone disconnected' : 'Waiting for phone'));
    setFlag('link', 'on', live, toggleClass('on'));

    var b = active.banner ? active.banner(now) : null;
    setFlag('banner', 'hidden', !b, setHidden);
    if (b) { setText('banner-title', b.title); setText('banner-sub', b.sub || ''); }
    setFlag('banner', 'small', !!b && !!b.small, toggleClass('small'));

    // Playing with the phone gives this page no press to turn its sound on with: ask for one.
    var heard = sound.ready();
    if (heard && !wasHeard) sound.on();
    wasHeard = heard;
    setFlag('sound', 'hidden', heard, setHidden);
    setText('sound', sound.supported() ? 'Sound is off \u00b7 press OK on the TV remote, or any key here'
      : 'This browser cannot play sound');

    setText('footer', now < toastUntil ? toast : (active.footer ? active.footer(now) : ''));
  }

  var lastState = '';
  function sendState() {
    var s = active.state ? active.state() : {};
    s.t = 'state';
    s.game = current || 'menu';
    var text = JSON.stringify(s);
    if (text === lastState) return;
    lastState = text;
    if (socket && socket.readyState === 1) socket.send(text);
    else lastState = '';
  }

  // ---- the menu and the games --------------------------------------------------------------------

  var store = {
    get: function (key) {
      try { return window.localStorage.getItem('pingswing.' + key); } catch (e) { return null; }
    },
    set: function (key, text) {
      try { window.localStorage.setItem('pingswing.' + key, text); } catch (e) { /* not kept, then */ }
    }
  };

  var ctx = {
    canvas: canvas, g: g, params: params, controller: controller, sound: sound, input: input,
    mode: function () { return mode; },
    phoneActive: phoneActive, phoneReady: phoneReady,
    send: send,
    buzz: function (power) {
      if (mode === 'phone') send({ t: 'hit', p: Math.round(clamp(Number(power) || 0, 0, 1) * 100) / 100 });
    },
    begin: begin, end: end,
    hud: { setText: setText, setFlag: setFlag, toggleClass: toggleClass, setHidden: setHidden },
    store: store,
    useCalibration: useCalibration,
    // byHand: chosen on this page, with the mouse or the keyboard, which is then how it is played.
    launch: function (id, byHand) {
      if (byHand && !phoneActive()) setMode('keys');
      show(id);
    },
    menu: function () { show(null); }
  };

  // Puts a game on, or the menu (null), in place of what is on.
  function show(id) {
    var def = id ? PS.GAMES[id] : null;
    if (active && active.destroy) active.destroy();
    active = null;
    current = def ? def.id : null;
    resize();                     // a clean canvas, whatever the last game left it as
    pressed = null;
    if (def) {
      try {
        active = def.create ? def.create(ctx) : new PS.Arcade(def, ctx);
      } catch (e) {
        // A game that cannot even start: the menu instead, with nothing of the game's left over it.
        setTimeout(function () { throw e; }, 0);
        current = null;
        ['arcade', 'scoreboard', 'power'].forEach(function (el) { setFlag(el, 'hidden', true, setHidden); });
        say(def.title + ' could not start', 5000);
      }
    }
    if (!active) active = new PS.Menu(ctx);
    try {
      history.replaceState(null, '', location.pathname + location.search + (current ? '#' + current : ''));
    } catch (e) { /* the address stays as it was */ }
  }

  window.addEventListener('hashchange', function () {
    var id = location.hash.slice(1) || null;
    if (id !== current && (!id || PS.GAMES[id])) show(id);
  });

  // ---- loop ----------------------------------------------------------------------------------

  var last = 0;
  function frame(ts) {
    var now = performance.now();
    var dt = Math.min(0.05, Math.max(0, (ts - last) / 1000));
    last = ts;
    readInput(dt, now);
    try {
      active.frame(dt, now);
    } catch (e) {
      // A game that breaks must not take the page with it: back to the menu, and say so.
      setTimeout(function () { throw e; }, 0);
      if (current) {
        var title = PS.GAMES[current].title;
        show(null);
        say(title + ' ran into a problem and was closed', 5000);
      }
    }
    updateHud(now);
    sendState();
    requestAnimationFrame(frame);
  }

  // For the scenarios in tests/e2e (a game adds its own to it).
  window.pingSwing = {
    controller: controller, input: input, view: view,
    mode: function () { return mode; },
    current: function () { return current; },
    active: function () { return active; },
    round: function () { return active && active.round ? active.round : null; },
    show: show
  };

  resize();
  show(PS.GAMES[location.hash.slice(1)] ? location.hash.slice(1) : null);
  connect();
  requestAnimationFrame(function (ts) { last = ts; requestAnimationFrame(frame); });
})();
