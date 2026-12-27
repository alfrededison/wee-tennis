// What the screen and the phone both need to be in a room: the socket to it (src/worker.js says what
// goes over it), and the direct link between the two that a phone's motion takes where it can.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};

  var PING_MS = 5000, DEAD_MS = 14000;
  var ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];

  var MAX_WAITING = 2000;         // bytes given to a link that it has not sent yet; with more it is not idle
  var MAX_MOTION = 60;            // samples: a second of them

  // A phone's motion on its way to a link, a socket or a direct one. While that has stalled the last
  // second of it waits here, and goes out when it is back: a jump is a quarter of a second of samples,
  // and is not seen in the first and the last of them. Each sample sends on what waits before it.
  PS.MotionQueue = function () { this.waiting = []; };
  PS.MotionQueue.prototype.send = function (text, link) {
    if (this.waiting.length >= MAX_MOTION) this.waiting.shift();
    this.waiting.push(text);
    while (this.waiting.length && link.idle()) link.send(this.waiting.shift());
  };
  PS.MotionQueue.prototype.clear = function () { this.waiting = []; };

  // A secret of this page's, or a room code: random enough not to be guessed.
  PS.randomText = function (length, letters) {
    var bytes = new Uint8Array(length), text = '';
    root.crypto.getRandomValues(bytes);
    for (var i = 0; i < length; i++) text += letters[bytes[i] % letters.length];
    return text;
  };
  PS.newId = function () { return PS.randomText(24, 'abcdefghijklmnopqrstuvwxyz234567'); };

  // Kept for as long as this tab is open, over a reload too.
  PS.tab = {
    get: function (key) { try { return root.sessionStorage.getItem('pingswing.' + key); } catch (e) { return null; } },
    set: function (key, text) { try { root.sessionStorage.setItem('pingswing.' + key, text); } catch (e) { /* not kept, then */ } }
  };

  // A socket to a room that comes back by itself. opt:
  //   address()          'code?role=...' to connect to now
  //   onText(text)       what the others say;  onRoom(message)   what the room itself says
  //   onUp(), onDown()   the socket is there, or has gone and is being tried again
  //   onRefused(code)    the room closed it for good (see worker.js): not tried again
  PS.openSocket = function (opt) {
    var ws = null, heard = 0, wait = 500, timer = null, stopped = false, resting = false;

    function retry() {
      clearTimeout(timer);
      if (resting) return;
      timer = setTimeout(open, wait);
      wait = Math.min(wait * 1.7, 8000);
    }
    function gone(it, code) {
      if (ws !== it) return;
      ws = null;
      opt.onDown();
      if (stopped) return;
      if (code >= 4000) { stopped = true; clearInterval(beat); opt.onRefused(code); } else retry();
    }
    function open() {
      var it;
      clearTimeout(timer);
      if (ws || stopped || resting) return;
      try {
        it = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/' + opt.address());
      } catch (e) { retry(); return; }
      ws = it;
      heard = Date.now();
      it.onopen = function () { if (ws === it) { heard = Date.now(); opt.onUp(); } };
      it.onmessage = function (e) {
        if (ws !== it || typeof e.data !== 'string') return;
        heard = Date.now();
        wait = 500;
        if (e.data === 'pong') return;
        if (e.data[0] !== '!') { opt.onText(e.data); return; }
        var m;
        try { m = JSON.parse(e.data.slice(1)); } catch (err) { return; }
        opt.onRoom(m);
      };
      it.onclose = function (e) { gone(it, e.code); };
    }
    function cut() {
      var it = ws;
      if (!it) return;
      gone(it, 0);
      try { it.close(); } catch (e) { /* nothing to close */ }
    }
    var beat = setInterval(function () {
      if (!ws) return;
      // A phone that slept, or a router that went: such a socket says nothing, not even that it is closed.
      if (Date.now() - heard > DEAD_MS) cut();
      else if (ws.readyState === 1) ws.send('ping');
    }, PING_MS);
    open();
    return {
      send: function (text) { if (ws && ws.readyState === 1) ws.send(text); },
      idle: function () { return !!ws && ws.readyState === 1 && ws.bufferedAmount < MAX_WAITING; },
      hurry: function () { resting = false; wait = 500; if (!ws) open(); },
      // Out of the room until hurry() is called.
      rest: function () { resting = true; clearTimeout(timer); cut(); },
      stop: function () { stopped = true; clearTimeout(timer); clearInterval(beat); if (ws) ws.close(); }
    };
  };

  // One end of the direct link, a WebRTC data channel that never waits for a sample that was lost.
  // The phone calls (offer()); the screen answers. `signal(message)` gets a message to the other end,
  // whose take() it goes to; `onText` gets what comes over the link. Without WebRTC, or with a router
  // that lets nothing through, up() stays false and the motion goes through the room.
  PS.directLink = function (signal, onText) {
    var pc = null, channel = null, call = 0, waiting = [];

    function drop() {
      if (channel) channel.onmessage = null;
      if (pc) { pc.onicecandidate = pc.ondatachannel = null; pc.close(); }
      pc = channel = null;
      waiting = [];
    }
    function start(n) {
      drop();
      call = n;
      pc = new root.RTCPeerConnection({ iceServers: ICE });
      pc.onicecandidate = function (e) { if (e.candidate) signal({ t: 'rtc', n: n, ice: e.candidate.toJSON() }); };
      pc.ondatachannel = function (e) { use(e.channel); };
      return pc;
    }
    function use(it) {
      channel = it;
      it.onmessage = function (e) { if (typeof e.data === 'string' && onText) onText(e.data); };
    }
    function describe(it, n, make) {
      return make.then(function (sdp) { return it.setLocalDescription(sdp); }).then(function () {
        if (it === pc) signal({ t: 'rtc', n: n, sdp: { type: it.localDescription.type, sdp: it.localDescription.sdp } });
      });
    }
    function described(it) {
      waiting.splice(0).forEach(function (ice) { it.addIceCandidate(ice).catch(function () {}); });
    }
    function failed(it) { return function () { if (it === pc) drop(); }; }

    return {
      offer: function () {
        if (!root.RTCPeerConnection) return;
        try {
          var it = start(Date.now());
          use(it.createDataChannel('motion', { ordered: false, maxRetransmits: 0 }));
          describe(it, call, it.createOffer()).catch(failed(it));
        } catch (e) { drop(); }
      },
      take: function (m) {
        if (!root.RTCPeerConnection || typeof m.n !== 'number') return;
        try {
          var it;
          if (m.sdp && m.sdp.type === 'offer') {
            it = start(m.n);
            it.setRemoteDescription(m.sdp).then(function () {
              described(it);
              return describe(it, m.n, it.createAnswer());
            }).catch(failed(it));
          } else if (!pc || m.n !== call) {
            return;                   // from a call that is over
          } else if (m.sdp) {
            it = pc;
            it.setRemoteDescription(m.sdp).then(function () { described(it); }).catch(failed(it));
          } else if (m.ice) {
            if (pc.remoteDescription) pc.addIceCandidate(m.ice).catch(function () {});
            else if (waiting.length < 40) waiting.push(m.ice);
          }
        } catch (e) { drop(); }
      },
      up: function () { return !!channel && channel.readyState === 'open' && pc.connectionState === 'connected'; },
      busy: function () { return !!pc && (pc.connectionState === 'new' || pc.connectionState === 'connecting'); },
      idle: function () { return !!channel && channel.readyState === 'open' && channel.bufferedAmount < MAX_WAITING; },
      send: function (text) {
        try { channel.send(text); } catch (e) { drop(); }
      },
      drop: drop
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
