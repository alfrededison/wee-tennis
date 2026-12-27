// The library's front page: a card for every game. The phone points at one and its action button
// (PLAY) opens it; so do a click, or the arrow keys and Enter. The phone's own Games list opens
// one without pointing.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var F = PS.FIELD;

  var GAP = 30, TOP = 240, BOTTOM = 846, SIDE = 75;

  // Where the cards go, for `n` games: up to four in a row, each row centred.
  PS.menuLayout = function (n) {
    var cols = n <= 4 ? Math.max(n, 1) : (n <= 8 ? 4 : (n <= 10 ? 5 : 6));
    var rows = Math.max(1, Math.ceil(n / cols));
    var w = Math.min(340, (F.W - 2 * SIDE - GAP * (cols - 1)) / cols);
    var h = Math.min(300, (BOTTOM - TOP - GAP * (rows - 1)) / rows);
    var top = TOP + (BOTTOM - TOP - rows * h - (rows - 1) * GAP) / 2, boxes = [];
    for (var i = 0; i < n; i++) {
      var row = Math.floor(i / cols), inRow = row < rows - 1 ? cols : n - cols * (rows - 1);
      var left = (F.W - inRow * w - (inRow - 1) * GAP) / 2;
      boxes.push({ x: left + (i - row * cols) * (w + GAP), y: top + row * (h + GAP), w: w, h: h });
    }
    boxes.cols = cols;
    return boxes;
  };

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y); g.arcTo(x + w, y, x + w, y + r, r);
    g.lineTo(x + w, y + h - r); g.arcTo(x + w, y + h, x + w - r, y + h, r);
    g.lineTo(x + r, y + h); g.arcTo(x, y + h, x, y + h - r, r);
    g.lineTo(x, y + r); g.arcTo(x, y, x + r, y, r);
    g.closePath();
  }
  PS.roundRect = roundRect;

  // Breaks `text` into at most `max` lines no wider than `width`, in the font g now has.
  function wrap(g, text, width, max) {
    var words = String(text || '').split(' '), lines = [], line = '';
    for (var i = 0; i < words.length; i++) {
      var longer = line ? line + ' ' + words[i] : words[i];
      if (line && g.measureText(longer).width > width) {
        lines.push(line);
        line = words[i];
      } else {
        line = longer;
      }
    }
    if (line) lines.push(line);
    return lines.slice(0, max);
  }

  function Menu(ctx) {
    this.ctx = ctx;
    this.list = PS.GAME_LIST;
    this.boxes = PS.menuLayout(this.list.length);
    this.sel = 0;                   // the card that a press opens
  }

  Menu.prototype._at = function (px, py) {
    for (var i = 0; i < this.boxes.length; i++) {
      var b = this.boxes[i];
      if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) return i;
    }
    return -1;
  };

  Menu.prototype._open = function (i, byHand) {
    if (this.list[i]) this.ctx.launch(this.list[i].id, byHand);
  };

  // The phone is pointing, or the mouse is: its card is the chosen one.
  Menu.prototype._pointing = function () {
    var ctx = this.ctx;
    return ctx.input.pointing && (ctx.mode() !== 'phone' || ctx.phoneReady());
  };

  Menu.prototype.frame = function (dt, now) {
    var ctx = this.ctx, input = ctx.input;
    if (this._pointing()) {
      var over = this._at(input.px, input.py);
      if (over >= 0) this.sel = over;
    }
    // A click is taken where it lands (onMouseDown); the phone's button and Space open the chosen card.
    if (input.pressed && input.by !== 'mouse') this._open(this.sel, input.by !== 'phone');
    ctx.begin();
    try {
      this._draw(ctx.g, now / 1000);
    } finally {
      ctx.end();
    }
  };

  Menu.prototype._prompt = function () {
    var ctx = this.ctx, mode = ctx.mode();
    if (ctx.solo) return 'Tap a game to play it here';
    if (mode === 'phone') {
      if (!ctx.phoneActive()) return ctx.comeBack || 'Phone disconnected: open the Ping Swing app again';
      if (!ctx.controller.aimed && ctx.forTwo()) return 'Point your phone here and tap RECENTER';
      if (!ctx.controller.aimed) return 'Point your phone at this screen and tap RECENTER, or pick from Games on the phone';
      if (ctx.duo && ctx.duo()) return 'Point a phone at a game and tap PLAY. Those marked 2P are for you both';
      return 'Point your phone at a game and tap PLAY';
    }
    if (mode === 'keys') return 'Click a game, or use the arrow keys and Enter';
    if (ctx.room) return 'Scan the code with a phone, or click a game';     // the code takes some of the room
    return 'Waiting for your phone\u2026 or click a game to play it with the mouse';
  };

  Menu.prototype._draw = function (g, t) {
    var ctx = this.ctx, i;
    var sky = g.createLinearGradient(0, 0, 0, F.H);
    sky.addColorStop(0, '#0b1433');
    sky.addColorStop(1, '#060a18');
    g.fillStyle = sky;
    g.fillRect(0, 0, F.W, F.H);

    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#ffcf66';
    g.font = PS.font(26, 800);
    g.fillText('P I N G   S W I N G', F.W / 2, 96);
    g.fillStyle = '#fff';
    g.font = PS.font(64, 800);
    g.fillText('Pick a game', F.W / 2, 166);
    g.fillStyle = '#c7d3f2';
    g.font = PS.font(26, 600);
    g.fillText(this._prompt(), F.W / 2, 208);

    for (i = 0; i < this.list.length; i++) if (i !== this.sel) this._card(g, i, t, false);
    if (this.list[this.sel]) this._card(g, this.sel, t, true);        // on top: it is a little bigger

    if (ctx.mode() !== 'phone') return;
    var duo = ctx.duo && ctx.duo();
    if (duo) {
      for (i = 0; i < duo.length; i++) if (duo[i].ready()) this._cursor(g, duo[i].input, PS.PLAYER_COLOURS[i]);
    } else if (ctx.phoneReady()) {
      this._cursor(g, ctx.input, '#ffcf66');
    }
  };

  // Where a phone points.
  Menu.prototype._cursor = function (g, at, colour) {
    g.lineWidth = 6;
    g.strokeStyle = 'rgba(6,10,24,0.8)';
    g.beginPath(); g.arc(at.px, at.py, 20, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 3;
    g.strokeStyle = colour;
    g.beginPath(); g.arc(at.px, at.py, 20, 0, Math.PI * 2); g.stroke();
    g.fillStyle = colour;
    g.beginPath(); g.arc(at.px, at.py, 4, 0, Math.PI * 2); g.fill();
  };

  Menu.prototype._card = function (g, i, t, chosen) {
    var def = this.list[i], b = this.boxes[i];
    var grow = chosen ? 1.06 : 1, w = b.w * grow, h = b.h * grow;
    var x = b.x - (w - b.w) / 2, y = b.y - (h - b.h) / 2, artH = Math.round(h * 0.6), r = 18;

    g.save();
    if (chosen) { g.shadowColor = 'rgba(255,207,102,0.45)'; g.shadowBlur = 40; }
    roundRect(g, x, y, w, h, r);
    g.fillStyle = chosen ? '#18244f' : '#101a3c';
    g.fill();
    g.restore();

    // The game's own picture, kept to the top of its card.
    g.save();
    roundRect(g, x, y, w, h, r);
    g.clip();
    g.beginPath(); g.rect(x, y, w, artH); g.clip();
    g.translate(x, y);
    g.fillStyle = '#0a1230';
    g.fillRect(0, 0, w, artH);
    if (def.art) {
      try { def.art(g, w, artH, t); } catch (e) { /* a card without its picture is still a card */ }
    }
    g.restore();
    if (!chosen) {
      g.fillStyle = 'rgba(6,10,24,0.35)';
      g.fillRect(x, y, w, artH);
    }

    if (def.duo && this.ctx.forTwo()) {
      roundRect(g, x + w - 66, y + 12, 54, 34, 17);
      g.fillStyle = PS.PLAYER_COLOURS[1];
      g.fill();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#06202c';
      g.font = PS.font(20, 800);
      g.fillText('2P', x + w - 39, y + 30);
    }

    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#fff';
    g.font = PS.font(30, 800);
    g.fillText(def.title, x + 20, y + artH + 42);
    g.fillStyle = '#a9b8dc';
    g.font = PS.font(19, 500);
    var lines = wrap(g, def.blurb, w - 40, 2);
    for (var k = 0; k < lines.length; k++) g.fillText(lines[k], x + 20, y + artH + 72 + k * 25);

    roundRect(g, x, y, w, h, r);
    g.lineWidth = chosen ? 5 : 2;
    g.strokeStyle = chosen ? '#ffcf66' : 'rgba(255,255,255,0.14)';
    g.stroke();
  };

  Menu.prototype.onMouseDown = function (e, fx, fy) {
    var over = this._at(fx, fy);
    if (over >= 0) this._open(over, true);
  };

  Menu.prototype.onKey = function (e, down) {
    if (!down) return;
    var n = this.list.length, cols = this.boxes.cols, k = e.key, to = this.sel;
    if (k === 'ArrowLeft' || k === 'Left') to = this.sel - 1;
    else if (k === 'ArrowRight' || k === 'Right') to = this.sel + 1;
    else if (k === 'ArrowUp' || k === 'Up') to = this.sel - cols;
    else if (k === 'ArrowDown' || k === 'Down') to = this.sel + cols;
    else if (k === 'Enter') { this._open(this.sel, true); return; }
    if (to >= 0 && to < n) this.sel = to;
  };

  Menu.prototype.footer = function () {
    if (this.ctx.solo) return '';
    if (this.ctx.mode() === 'phone') return this.ctx.room ? '' : 'Vol+ on the phone recenters';
    return 'No phone handy? Every game can be played with the mouse and the keyboard';
  };

  Menu.prototype.state = function () {
    return { phase: 'menu', action: 'Play', title: '' };
  };

  PS.Menu = Menu;
})(typeof window !== 'undefined' ? window : globalThis);
