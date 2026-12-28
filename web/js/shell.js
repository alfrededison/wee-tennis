// Wires the page together: the socket to the phone, who is playing and with what, the menu and
// the game that is on, the frame loop and the HUD around it.
//
// Phone -> page:  {t:'m', ...} motion (see controller.js)
//                 {t:'cmd', c:'app', v: id}   which version of this page the app serves, on connecting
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
//                   table tennis: you, bot, server, level, winner, as the player of that phone has it,
//                     rival: the other player's name, when it is not the bot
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
// Every phone is a player of its own (makePlayer), and there may be two. One of them leads: whoever chose
// the game plays it, if it is for one. To the state a phone is sent belong  player: 1 or 2, and
// watching: a game for one is on, and it is the other's; the hint then says how to come in.
//
// The app that serves this page is player 1, and passes on what a second phone with the app says that
// has come in by the code of the invite (GameServer.kt). On the same socket, then:
//   2text                              from, or to, player 2: the above
//   !{t:'room', code}                  from the server itself: the code to come in by
//   !{t:'peer', slot: 2, here}         ... player 2 has come, or gone
//
// With the page on the web (online/) there is no app to serve it: both phones then come in by a room
// code, and PS.openRoom (online/public/js/room.js) stands in for the socket.
//
// What a game gets (ctx), and what it gives back from create(ctx):
//   ctx.canvas, ctx.g              the canvas and its 2D context
//   ctx.params                     the address's ?query
//   ctx.controller, ctx.sound      PS.Controller, fed every motion sample; PS.Sound. The controller is
//                                  the leading player's: another one when the lead changes hands
//   ctx.duo()                      the two players, when two phones are here and give their motion; else
//                                  null. Of each: slot, controller, input, connected(), ready() (and aimed)
//   ctx.room, ctx.comeBack         the page is on the web; what to tell a player whose phone has gone
//   ctx.forTwo()                   a second phone is here, or could come in
//   ctx.mode()                     who is playing: null (nobody yet), 'phone', 'keys' or 'auto'
//   ctx.phoneActive()              ... a phone, and its motion is arriving;  phoneReady(): and aimed
//   ctx.input                      where the player points and the action button (games.js)
//   ctx.send(obj), ctx.buzz(power) to the phone, the leading player's; (.., player) to that player's
//   ctx.begin(), ctx.end()         around drawing in the 1600 x 900 field (games.js)
//   ctx.hud                        setText(id, text), setFlag(id, key, on, apply), toggleClass, setHidden
//   ctx.store                      get(key), set(key, text): kept by this browser
//   ctx.useCalibration(raw, player), ctx.launch(id, byHand), ctx.menu()
//   -> { frame(dt, now),           update and draw
//        banner(now) -> {title, sub, small} or null,  footer(now) -> text,
//        state(player) -> for that player's phone,  duo: two are playing it,
//        onCommand(m, now, player), onMotion(m, now, player), onMode(mode), onKey(e, down, now),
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
  var sound = new PS.Sound();

  // Who is playing: null (nobody yet), 'phone', 'keys' (mouse and keyboard) or 'auto' (demo).
  var mode = 'auto' in params ? 'auto' : (PS.solo ? 'keys' : null);
  var socket = null;
  var room = null;                // the room the phones come into, for a page on the web
  var invite = null;              // the way in for a second phone, for a page that the app serves
  var active = null;              // the menu, or the game that is on
  var current = null;             // ... its id; null for the menu
  var tuneToasts = false;         // show a setting that the phone changes
  var toast = '', toastUntil = 0;
  var appId = null;               // the version of this page that the app serves
  var wasHeard = false;           // sound was playing at the last look
  var view = { w: 0, h: 0, css: 1, scale: 1, ox: 0, oy: 0 };   // the canvas, and the field's place in it

  // One phone and who holds it.
  function makePlayer(slot) {
    var controller = new PS.Controller();
    // Their own settings, over those that hold for everyone.
    controller.tuning = Object.create(PS.TUNING);
    return {
      slot: slot, controller: controller,
      here: false,                // it is linked to this page
      input: { x: 0, y: 0, px: F.W / 2, py: F.H / 2, roll: 0, fire: false, pressed: false, by: null, pointing: false, phone: false },
      act: false,                 // its action button is down
      pressed: null,              // a press no frame has seen yet: 'phone', 'key' or 'mouse'
      calText: 'null',            // the calibration in use, as it sent it
      lastState: '',              // what it was last told
      connected: function () { return controller.connected(performance.now()); },
      // A phone that was put away may stay linked for a while, but gives no motion.
      present: function () { return this.here && this.connected(); },
      ready: function () { return this.present() && controller.aimed; }
    };
  }
  var players = [makePlayer(0), makePlayer(1)];
  var lead = players[0];

  function phoneActive() { return mode === 'phone' && lead.connected(); }
  function phoneReady() { return phoneActive() && lead.controller.aimed; }

  // Whether that made a difference.
  function applyTune(player, key, value) {
    var tuning = player.controller.tuning;
    return !tunedHere[key] && tuning[key] !== value && PS.tune(key, value, tuning);
  }

  function bothHere() { return players[0].here && players[1].here; }

  // Hands the lead over: the game and the menu are the leading player's from here on.
  function setLead(player) {
    if (lead === player) return;
    lead = player;
    ctx.controller = player.controller;
    ctx.input = player.input;
  }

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

  function linked() { return room || (!!socket && socket.readyState === 1); }

  function send(obj, player) {
    var text = JSON.stringify(obj), slot = (player || lead).slot;
    if (room) room.send(slot, text);
    else if (linked()) socket.send(slot ? '2' + text : text);
  }

  // A button held as the link went is not held for ever.
  function release(player) {
    player.act = false;
    if (active && active.onCommand && plays(player)) active.onCommand({ t: 'cmd', c: 'side', v: '0' }, performance.now(), player);
  }

  // A phone has linked to this page: it is told of the games there are.
  function onLinked(player) {
    release(player);
    player.here = true;
    player.lastState = '';
    send({ t: 'games', v: PS.GAME_LIST.map(function (def) { return { id: def.id, title: def.title }; }) }, player);
    // A phone sends all its settings as it connects; only later changes are news.
    tuneToasts = false;
    setTimeout(function () { tuneToasts = true; }, 1500);
    // Nobody leads a menu whose leader has gone. A game in progress waits for them.
    if (!lead.here && !current) setLead(player);
  }

  function onUnlinked(player) {
    player.here = false;
    release(player);
    if (!current && player === lead) players.some(function (other) { if (other.here) setLead(other); return other.here; });
  }

  function onText(text, player) {
    var m;
    try { m = JSON.parse(text); } catch (err) { return; }
    if (!m) return;
    if (m.t === 'm') onMotion(m, player);
    else if (m.t === 'cmd') onCommand(m, player);
  }

  // What comes from the app that serves this page.
  function onApp(text) {
    if (text[0] === '2') { onText(text.slice(1), players[1]); return; }
    if (text[0] !== '!') { onText(text, players[0]); return; }
    var m;
    try { m = JSON.parse(text.slice(1)); } catch (err) { return; }
    if (m.t === 'room') {
      invite = invite || PS.makeInvite();
      invite.draw(location.protocol + '//' + location.host + '/pad', String(m.code));
    } else if (m.t === 'peer' && m.slot === 2) (m.here ? onLinked : onUnlinked)(players[1]);
  }

  function connect() {
    if (PS.openRoom) {
      room = ctx.room = PS.openRoom({
        onPhone: function (slot, here) { (here ? onLinked : onUnlinked)(players[slot]); },
        onText: function (slot, text) { onText(text, players[slot]); }
      });
      if (room) ctx.comeBack = 'Open the controller page on the phone again to carry on';
      return;
    }
    if (PS.solo || !window.WebSocket || location.protocol.indexOf('http') !== 0) return;
    var ws;
    try {
      ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    } catch (e) {
      setTimeout(connect, 2000);
      return;
    }
    socket = ws;
    ws.onopen = function () { onLinked(players[0]); };
    ws.onmessage = function (e) { onApp(e.data); };
    ws.onclose = function () {
      if (socket === ws) socket = null;
      players.forEach(onUnlinked);
      setTimeout(connect, 1000);
    };
  }

  // Starts or stops using a calibration, as the phone sent it. Returns whether it is another one.
  function useCalibration(raw, player) {
    var text = JSON.stringify(raw === undefined ? null : raw);
    player = player || lead;
    if (text === player.calText) return false;
    player.calText = text;
    player.controller.setCalibration(PS.readCalibration(raw));
    return true;
  }

  // Whether what this phone does is for the game that is on: one for a single player is the leader's.
  function plays(player) { return player === lead || !!(active && active.duo); }

  function onMotion(m, player) {
    var now = performance.now();
    player.controller.onMotion(m, now);
    if (mode !== 'phone') setMode('phone');       // a phone outranks the keyboard and the demo
    if (active.onMotion && plays(player)) active.onMotion(m, now, player);
  }

  function onCommand(m, player) {
    var now = performance.now();
    if (m.c === 'app') {
      if (room || player.slot) return;      // it was not from that phone that this page came
      // The app has got a newer page since this one was loaded: change to that.
      if (appId !== null && m.v !== appId) location.reload();
      appId = m.v;
    } else if (m.c === 'tune') {
      if (applyTune(player, m.k, m.v) && tuneToasts) say((bothHere() ? 'Player ' + (player.slot + 1) + ': ' : '') + m.k + ' ' + m.v);
    } else if (m.c === 'menu') {
      setLead(player);
      show(null);
    } else if (m.c === 'game') {
      if (!PS.GAMES[m.v] || (m.v === current && plays(player))) return;
      setLead(player);
      show(m.v);
    } else if (m.c === 'act') {
      if (!current && m.v) setLead(player);       // whoever presses in the menu chooses
      if (m.v && !player.act) player.pressed = 'phone';
      player.act = !!m.v;
    } else {
      if (m.c === 'recenter') say(room || bothHere() ? 'Player ' + (player.slot + 1) + ' recentered' : 'Recentered');
      else if (m.c === 'cal') m.changed = useCalibration(m.v, player);
      // A new round takes in whoever is here: the second player who has come since the last one
      // began, or the one who is left of two.
      if (m.c === 'restart' && player !== lead && current && (!lead.present() || (PS.GAMES[current].duo && !active.duo))) {
        if (!lead.present()) {
          setLead(player);
          show(current);              // with the lead the phone it is played with is another
          return;
        }
      } else if (!plays(player)) {
        return;
      }
      if (active.onCommand) active.onCommand(m, now, player);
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

  function toField(e) {
    return [(e.clientX * view.css - view.ox) / view.scale, (e.clientY * view.css - view.oy) / view.scale];
  }

  // What a player is doing this frame: with their phone, or the one who leads also in another way.
  function readInput(player, dt, now) {
    var input = player.input, controller = player.controller, byPhone = mode === 'phone' && player.connected();
    if (byPhone) {
      var at = controller.aimed ? PS.pointAt(controller.tip, controller.tuning) : { x: 0, y: 0 };
      var blend = 1 - Math.exp(-dt / POINT_SMOOTH);
      input.x += (at.x - input.x) * blend;
      input.y += (at.y - input.y) * blend;
      input.roll = controller.aimed ? PS.rollOf(controller.q) : 0;
      input.fire = player.act;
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
    input.phone = byPhone;
    input.pressed = player.pressed !== null;
    input.by = player.pressed;
    player.pressed = null;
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
      if (!e.repeat && !phoneActive()) lead.pressed = 'key';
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
  function pointerMoved(e) {
    var at = toField(e);
    mouse.x = clamp(at[0] / F.W * 2 - 1, -1, 1);
    mouse.y = clamp(1 - at[1] / F.H * 2, -1, 1);
    byArrows = false;
    if (active.onMouseMove) active.onMouseMove(e);
  }
  function pointerDown(e) {
    // The two buttons for a touch screen are not in the game that is behind them.
    if (e.target && e.target.closest && e.target.closest('#touch')) return;
    mouse.down = true;
    if (!phoneActive()) lead.pressed = 'mouse';
    var at = toField(e);
    if (active.onMouseDown) active.onMouseDown(e, at[0], at[1]);
  }
  window.addEventListener('mousemove', pointerMoved);
  window.addEventListener('mousedown', pointerDown);
  window.addEventListener('mouseup', function () { mouse.down = false; });

  // A finger on a touch screen is the mouse with its button down. It has no keys to pause with or to go
  // back to the games: two buttons on the screen do that.
  var finger = null;              // the touch that is followed
  function touchOf(e) {
    for (var i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === finger) return e.changedTouches[i];
    return null;
  }
  canvas.addEventListener('touchstart', function (e) {
    e.preventDefault();           // or the browser makes a mouse of it as well
    setFlag('touch', 'hidden', false, setHidden);
    if (finger !== null) return;
    finger = e.changedTouches[0].identifier;
    if (mode === null && current) setMode('keys');
    pointerMoved(e.changedTouches[0]);
    pointerDown(e.changedTouches[0]);
  }, { passive: false });
  canvas.addEventListener('touchmove', function (e) {
    e.preventDefault();
    var touch = touchOf(e);
    if (touch) pointerMoved(touch);
  }, { passive: false });
  ['touchend', 'touchcancel'].forEach(function (type) {
    canvas.addEventListener(type, function (e) {
      if (!touchOf(e)) return;
      finger = null;
      mouse.down = false;
    });
  });
  $('touch-games').addEventListener('click', function () { if (current) show(null); });
  $('touch-pause').addEventListener('click', function () {
    if (active.onKey) active.onKey({ key: 'p' }, true, performance.now());
  });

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

  // One plays a game for two, and the other has come since it began. Nothing is taken from the one who
  // plays: both are told that a new game is for both. Large for a moment, and then in the footer.
  var INVITE_MS = 6000;
  var invited = null, invitedAt = 0;      // the game (active) they were last told so in, and since when

  function canComeIn() { return !!current && !!PS.GAMES[current].duo && !active.duo && !!ctx.duo(); }

  function updateHud(now) {
    var live = phoneActive(), waiting = canComeIn();
    if (!waiting) invited = null;
    else if (invited !== active) { invited = active; invitedAt = now; }
    if (room) room.show(!current, players);
    else {
      setFlag('link', 'hidden', !!ctx.solo, setHidden);
      setText('link', live ? (players[0].present() && players[1].present() ? '2 phones connected' : 'Phone connected') : (mode === 'phone' ? 'Phone disconnected' : 'Waiting for phone'));
      setFlag('link', 'on', live, toggleClass('on'));
      if (invite) invite.show(!current && players[0].here && !players[1].here, 'Player 2: scan with the app');
    }
    setFlag('touch-games', 'hidden', !current, setHidden);
    setFlag('touch-pause', 'hidden', !current || mode !== 'keys', setHidden);

    var b = active.banner ? active.banner(now) : null;
    if (!b && waiting && now - invitedAt < INVITE_MS) b = { title: 'Player ' + (2 - lead.slot) + ' is here', sub: 'Tap NEW GAME to play together', small: true };
    setFlag('banner', 'hidden', !b, setHidden);
    if (b) { setText('banner-title', b.title); setText('banner-sub', b.sub || ''); }
    setFlag('banner', 'small', !!b && !!b.small, toggleClass('small'));

    // Playing with the phone gives this page no press to turn its sound on with: ask for one.
    var heard = sound.ready();
    if (heard && !wasHeard) sound.on();
    wasHeard = heard;
    setFlag('sound', 'hidden', heard, setHidden);
    setText('sound', sound.supported() ? (ctx.solo ? 'Sound is off \u00b7 tap the screen' : 'Sound is off \u00b7 press OK on the TV remote, or any key here')
      : 'This browser cannot play sound');

    setText('footer', now < toastUntil ? toast : (waiting ? 'Player ' + (2 - lead.slot) + ' is here \u00b7 Tap NEW GAME to play together'
      : (active.footer && !ctx.solo ? active.footer(now) : '')));
  }

  function sendState() {
    if (!linked()) return;
    players.forEach(function (player) {
      if (!player.here) return;
      var s = active.state ? active.state(player) : {};
      s.t = 'state';
      s.game = current || 'menu';
      s.player = player.slot + 1;
      s.watching = !!current && !plays(player);
      // Its buttons would do nothing, and its hand is not in the game.
      if (s.watching) {
        s.action = '';
        s.sides = s.grip = false;
        s.hint = 'Player ' + (lead.slot + 1) + ' is playing. ' + (PS.GAMES[current].duo ? 'Tap New game to play together.' : 'Pick a game marked 2P to play together.');
      }
      var text = JSON.stringify(s);
      if (text === player.lastState) return;
      player.lastState = text;
      send(s, player);
    });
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
    canvas: canvas, g: g, params: params, controller: lead.controller, sound: sound, input: lead.input,
    room: null, comeBack: '',
    solo: !!PS.solo,              // this very phone is all there is: nobody is waited for
    duo: function () { return mode === 'phone' && players[0].present() && players[1].present() ? players : null; },
    players: function () { return players; },
    forTwo: function () { return !!room || !!invite; },
    mode: function () { return mode; },
    phoneActive: phoneActive, phoneReady: phoneReady,
    send: send,
    buzz: function (power, player) {
      if (mode === 'phone') send({ t: 'hit', p: Math.round(clamp(Number(power) || 0, 0, 1) * 100) / 100 }, player);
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
    players.forEach(function (player) { player.pressed = null; });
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
    players.forEach(function (player) { readInput(player, dt, now); });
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
    get controller() { return lead.controller; }, get input() { return lead.input; }, view: view,
    players: players,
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
