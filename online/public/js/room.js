// The screen's end of a room: opens one under a code of its own, shows the code for the phones to come
// in by, and passes on what they say. shell.js takes it in place of the socket to the phone app.
(function () {
  'use strict';
  var PS = window.PS = window.PS || {};
  function $(id) { return document.getElementById(id); }
  function has(name) { return new RegExp('[?&]' + name + '(=|&|$)').test(location.search); }

  // A phone that opens the site is far more likely to be the controller than the screen. Its own page
  // leads back here with ?solo, to play on the phone itself: then there is no room at all.
  var phone = /iPhone|Android.*Mobile/.test(navigator.userAgent);
  if (has('solo')) { PS.solo = true; return; }
  if (phone && !has('screen')) { location.replace('pad' + (/^#\d{6}$/.test(location.hash) ? location.hash : '')); return; }

  var STALE_MS = 1000;

  // to: { onPhone(slot, here), onText(slot, text) }, slot 0 or 1.
  PS.openRoom = function (to) {
    var id = PS.tab.get('screen') || PS.newId(), code = PS.tab.get('code') || newCode();
    var here = [false, false], up = false, refused = 0, tries = 0, last = [-1, -1];
    PS.tab.set('screen', id);

    function newCode() { return PS.randomText(6, '0123456789'); }

    // A sample that was overtaken by a later one on the way says nothing any more. (One that is much
    // older comes from a phone whose clock was set back.)
    function fresh(slot, text) {
      var at = /^\{"t":"m","ts":(\d+(?:\.\d+)?)/.exec(text);
      if (!at) return true;
      var ts = Number(at[1]), old = ts <= last[slot] && last[slot] - ts < STALE_MS;
      if (!old) last[slot] = ts;
      return !old;
    }
    function said(slot, text) {
      if (!here[slot]) return;
      if (text.slice(0, 9) === '{"t":"rtc') {
        var m;
        try { m = JSON.parse(text); } catch (e) { return; }
        links[slot].take(m);
      } else if (fresh(slot, text)) to.onText(slot, text);
    }
    var links = [0, 1].map(function (slot) {
      return PS.directLink(function (m) { room.send(slot, JSON.stringify(m)); }, function (text) { said(slot, text); });
    });
    function setHere(slot, now) {
      if (here[slot] === now && !now) return;
      // One that is said to be here again has connected anew, and knows nothing.
      links[slot].drop();
      last[slot] = -1;
      here[slot] = now;
      to.onPhone(slot, now);
    }

    var socket = PS.openSocket({
      address: function () { return code + '?role=screen&id=' + id; },
      onUp: function () { up = true; PS.tab.set('code', code); },
      onDown: function () { up = false; setHere(0, false); setHere(1, false); },
      onText: function (text) { said(Number(text[0]) - 1, text.slice(1)); },
      onRoom: function (m) { if (m.t === 'peer' && (m.slot === 1 || m.slot === 2)) setHere(m.slot - 1, !!m.here); },
      onRefused: function (why) {
        if (why === 4409 && tries++ < 5) {
          code = newCode();
          drawn = '';
          socket = PS.openSocket(this);
        } else refused = why;
      }
    });

    // ---- the code on the screen ----

    var box = document.createElement('div');
    box.id = 'room';
    box.innerHTML = '<div id="room-qr"></div><div><div id="room-how">Play with your phone</div>' +
      '<div id="room-code"></div><div id="room-where"></div></div>';
    document.body.appendChild(box);
    var link = $('link'), drawn = '', shown = '';
    var pad = new URL('pad', location.href.split(/[?#]/)[0]).href;

    function draw() {
      if (drawn === code) return;
      drawn = code;
      $('room-code').textContent = code.slice(0, 3) + ' ' + code.slice(3);
      $('room-where').textContent = pad.replace(/^https?:\/\//, '');
      var qr = window.qrcode(0, 'M');
      qr.addData(pad + '#' + code);
      qr.make();
      $('room-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
    }

    var room = {
      send: function (slot, text) { socket.send((slot + 1) + text); },
      code: function () { return code; },
      direct: function (slot) { return links[slot].up(); },
      // Called every frame: the code large in the menu while a phone could still come in, small elsewhere.
      show: function (menu, players) {
        draw();
        var names = players.map(function (p, i) { return here[i] ? 'P' + (i + 1) + ' \u2713' : ''; }).filter(Boolean).join('  ');
        var text = refused === 4000 ? 'This room is open in another tab' : (refused ? 'No room could be opened: reload the page'
          : (!up ? 'Connecting\u2026' : 'Room ' + $('room-code').textContent + (names ? '  \u00b7  ' + names : '')));
        var big = up && menu && !(here[0] && here[1]), state = text + big;
        if (state === shown) return;
        shown = state;
        link.textContent = text;
        link.classList[names && up ? 'add' : 'remove']('on');
        box.hidden = !big;
        $('room-how').textContent = here[0] || here[1] ? 'Room for a second player' : 'Play with your phone';
      }
    };
    return room;
  };

  var style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = 'room.css';
  document.head.appendChild(style);
})();
