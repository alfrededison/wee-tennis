// Draws the hall, table, bot, ball and paddles on a 2D canvas with a hand-rolled perspective
// camera. No WebGL: it has to run in whatever browser a TV ships with.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var T = PS.TABLE, v3 = PS.v3, quat = PS.quat, clamp = PS.clamp;
  var HALF_L = T.L / 2, HALF_W = T.W / 2;
  var DEG = Math.PI / 180;

  // half: 0 or 1 to draw on the left or the right half of the canvas only, for two who play each other:
  // each sees the table from their own end. look: the colours of the one at the near end and the far one.
  function Renderer(canvas, half, look) {
    this.canvas = canvas;
    this.half = half === undefined ? -1 : half;
    this.look = look || { near: '#e2483d', far: '#2f6fe0', light: '#ff6b5e' };
    this.g = canvas.getContext('2d');
    this.cam = [0, 1.55, 3.35];
    var pitch = 0.225;                     // looking slightly down at the table
    this.sp = Math.sin(pitch); this.cp = Math.cos(pitch);
    this.trail = [];
    this.marks = [];                       // where the ball bounced: {x, z, at}
    this.flashes = [];                     // paddle contacts: {p, at}
    this.resize();
  }

  Renderer.prototype.resize = function () {
    var w = Math.max(320, root.innerWidth || 1280), h = Math.max(200, root.innerHeight || 720);
    // Never render more than 1920 pixels wide: plenty for a TV, and cheap enough for one.
    var scale = Math.min(Math.min(root.devicePixelRatio || 1, 2), 1920 / w);
    this.left = 0;
    this.canvas.width = this.w = Math.round(w * scale);
    this.canvas.height = this.h = Math.round(h * scale);
    if (this.half >= 0) {
      this.left = this.half * Math.floor(this.w / 2);
      this.w = Math.floor(this.w / 2);
    }
    this.f = Math.min((this.h / 2) / Math.tan(21 * DEG), (this.w / 2) / Math.tan((this.half < 0 ? 33 : 26) * DEG));
    this.cx = this.w / 2; this.cy = this.h / 2;
  };

  // World point -> [screen x, screen y, pixels per metre at that depth].
  Renderer.prototype.project = function (p) {
    var x = p[0] - this.cam[0], y = p[1] - this.cam[1], z = p[2] - this.cam[2];
    var depth = -y * this.sp - z * this.cp;
    if (depth < 0.05) depth = 0.05;
    var s = this.f / depth;
    return [this.cx + x * s, this.cy - (y * this.cp - z * this.sp) * s, s];
  };

  // The point at depth z that is drawn at canvas pixel (sx, sy): where a pointer is aiming.
  Renderer.prototype.unproject = function (sx, sy, z) {
    var xc = (sx - this.cx) / this.f, yc = -(sy - this.cy) / this.f;
    var dir = [xc, yc * this.cp - this.sp, -yc * this.sp - this.cp];
    var t = (z - this.cam[2]) / dir[2];
    return [this.cam[0] + dir[0] * t, this.cam[1] + dir[1] * t, z];
  };

  // True when the table top is between the camera and p, so p must not be drawn over it.
  Renderer.prototype._behindTable = function (p) {
    if (p[1] >= T.H) return false;
    var t = (this.cam[1] - T.H) / (this.cam[1] - p[1]);
    var x = this.cam[0] + (p[0] - this.cam[0]) * t, z = this.cam[2] + (p[2] - this.cam[2]) * t;
    return Math.abs(x) < HALF_W && Math.abs(z) < HALF_L;
  };

  Renderer.prototype._path = function (pts) {
    var g = this.g, i, q;
    g.beginPath();
    for (i = 0; i < pts.length; i++) {
      q = this.project(pts[i]);
      if (i === 0) g.moveTo(q[0], q[1]); else g.lineTo(q[0], q[1]);
    }
    g.closePath();
  };

  Renderer.prototype._fill = function (pts, style) {
    this._path(pts);
    this.g.fillStyle = style;
    this.g.fill();
  };

  Renderer.prototype.addMark = function (x, z, now) {
    this.marks.push({ x: x, z: z, at: now });
    if (this.marks.length > 6) this.marks.shift();
  };
  Renderer.prototype.addFlash = function (p, now) {
    this.flashes.push({ p: p, at: now });
    if (this.flashes.length > 4) this.flashes.shift();
  };

  // game: PS.Game; now: ms. guide: while calibrating, {at: the spot being calibrated, q: how the
  // phone is turned, hold: 0..1 how long it has been held still}; it is drawn in place of the
  // player's paddle. In a range test, {at: the spot to take the paddle to, hold, target: true};
  // that is drawn as well as the paddle.
  Renderer.prototype.draw = function (game, now, guide) {
    if (this.half < 0) { this._scene(game, now, guide); return; }
    var g = this.g;
    g.save();
    g.beginPath();
    g.rect(this.left, 0, this.w, this.h);
    g.clip();
    g.translate(this.left, 0);
    this._scene(game, now, guide);
    g.restore();
  };

  Renderer.prototype._scene = function (game, now, guide) {
    var self = this, far = game.rival ? opponent(game.rival) : botOf(game.ai);
    this._hall();
    this._table();
    this._marks(now);

    var items = [
      { z: far.at[2] - 0.5, draw: function () { self._bot(far, game.ball.p, now); } },
      { z: game.ball.p[2], draw: function () { self._ball(game); } },
      { z: 0, draw: function () { self._net(); } }
    ];
    if (!guide || guide.target) items.push({ z: game.player.pos[2] + 0.02, draw: function () { self._playerPaddle(game); } });
    // A range test's spot goes in front of everything: it has to be seen through the paddle.
    if (guide) items.push({ z: guide.target ? Infinity : guide.at[2] + 0.02, draw: function () { self._guide(guide, now); } });
    items.sort(function (a, b) { return a.z - b.z; });
    for (var i = 0; i < items.length; i++) items[i].draw();
    this._flashes(now);
  };

  // Who stands at the far end: where the paddle is and how it is turned, and where the body is.
  function botOf(ai) {
    return {
      at: [ai.x, ai.y, ai.z], x: ai.x * 0.82,
      q: quat.mul(quat.fromAxisAngle([0, 1, 0], Math.sin(ai.swing * Math.PI) * 0.9), quat.fromAxisAngle([0, 0, 1], -0.55))
    };
  }
  var TURNED = quat.fromAxisAngle([0, 1, 0], Math.PI);
  // Another person: the paddle goes where theirs does, the body keeps to where they hold it.
  function opponent(hand) {
    return { person: true, at: PS.flip(hand.pos), x: -hand.home[0] * 0.82, q: quat.mul(TURNED, hand.q) };
  }

  Renderer.prototype._hall = function () {
    var g = this.g, w = this.w, h = this.h;
    var wallBase = this.project([0, 0, -7])[1];
    var wall = g.createLinearGradient(0, 0, 0, wallBase);
    wall.addColorStop(0, '#060a18');
    wall.addColorStop(1, '#1a2c58');
    g.fillStyle = wall;
    g.fillRect(0, 0, w, wallBase + 1);

    // Strip lights along the back wall.
    var i, a, b;
    for (i = -3; i <= 3; i++) {
      a = this.project([i * 2.4 - 0.8, 3.1, -7]); b = this.project([i * 2.4 + 0.8, 2.95, -7]);
      g.fillStyle = 'rgba(150,190,255,0.16)';
      g.fillRect(a[0], a[1], b[0] - a[0], Math.max(2, b[1] - a[1]));
    }

    var floor = g.createLinearGradient(0, wallBase, 0, h);
    floor.addColorStop(0, '#22365f');
    floor.addColorStop(1, '#0d1630');
    g.fillStyle = floor;
    g.fillRect(0, wallBase, w, h - wallBase);

    // The playing court: a lighter mat with a border, which is what gives the floor its depth.
    this._fill([[-2.7, 0, -4.6], [2.7, 0, -4.6], [2.7, 0, 3.1], [-2.7, 0, 3.1]], 'rgba(214,92,74,0.20)');
    this._path([[-2.7, 0, -4.6], [2.7, 0, -4.6], [2.7, 0, 3.1], [-2.7, 0, 3.1]]);
    g.strokeStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = Math.max(1, this.h / 400);
    g.stroke();
  };

  Renderer.prototype._table = function () {
    var g = this.g, i;
    var W = HALF_W, L = HALF_L, H = T.H;
    this._fill([[-W - 0.06, 0, -L - 0.06], [W + 0.06, 0, -L - 0.06], [W + 0.06, 0, L + 0.06], [-W - 0.06, 0, L + 0.06]],
      'rgba(0,0,0,0.38)');

    var legs = [[-0.6, -1.05], [0.6, -1.05], [-0.6, 1.05], [0.6, 1.05]];
    for (i = 0; i < legs.length; i++) {
      var a = this.project([legs[i][0], 0, legs[i][1]]), b = this.project([legs[i][0], H - 0.04, legs[i][1]]);
      g.strokeStyle = '#0a1020';
      g.lineWidth = Math.max(2, 0.05 * a[2]);
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    }

    // Near edge of the slab, then the top.
    this._fill([[-W, H - 0.045, L], [W, H - 0.045, L], [W, H, L], [-W, H, L]], '#0e3566');
    var far = this.project([0, H, -L])[1], near = this.project([0, H, L])[1];
    var top = g.createLinearGradient(0, far, 0, near);
    top.addColorStop(0, '#1a56a0');
    top.addColorStop(1, '#2b7fd6');
    this._fill([[-W, H, -L], [W, H, -L], [W, H, L], [-W, H, L]], top);

    var white = 'rgba(255,255,255,0.92)', e = 0.02, y = H + 0.001;
    this._fill([[-W, y, -L], [W, y, -L], [W, y, -L + e], [-W, y, -L + e]], white);
    this._fill([[-W, y, L - e], [W, y, L - e], [W, y, L], [-W, y, L]], white);
    this._fill([[-W, y, -L], [-W + e, y, -L], [-W + e, y, L], [-W, y, L]], white);
    this._fill([[W - e, y, -L], [W, y, -L], [W, y, L], [W - e, y, L]], white);
    this._fill([[-0.004, y, -L], [0.004, y, -L], [0.004, y, L], [-0.004, y, L]], 'rgba(255,255,255,0.75)');
  };

  Renderer.prototype._net = function () {
    var g = this.g, H = T.H, top = T.H + T.NET_H, X = HALF_W + T.NET_OVER, i, a, b;
    this._fill([[-X, H, 0], [X, H, 0], [X, top, 0], [-X, top, 0]], 'rgba(225,235,255,0.10)');
    g.beginPath();
    for (i = 0; i <= 44; i++) {
      var x = -X + (2 * X) * i / 44;
      a = this.project([x, H, 0]); b = this.project([x, top, 0]);
      g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]);
    }
    for (i = 1; i <= 3; i++) {
      a = this.project([-X, H + T.NET_H * i / 4, 0]); b = this.project([X, H + T.NET_H * i / 4, 0]);
      g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]);
    }
    g.strokeStyle = 'rgba(255,255,255,0.24)';
    g.lineWidth = 1;
    g.stroke();
    this._fill([[-X, top - 0.014, 0], [X, top - 0.014, 0], [X, top, 0], [-X, top, 0]], '#f4f7ff');
    for (i = -1; i <= 1; i += 2) {
      a = this.project([i * X, H - 0.03, 0]); b = this.project([i * X, top + 0.01, 0]);
      g.strokeStyle = '#0a0e1a';
      g.lineWidth = Math.max(2, 0.022 * a[2]);
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    }
  };

  Renderer.prototype._marks = function (now) {
    var g = this.g, i;
    for (i = 0; i < this.marks.length; i++) {
      var m = this.marks[i], age = (now - m.at) / 1000;
      if (age > 0.7) continue;
      var c = this.project([m.x, T.H + 0.002, m.z]);
      var r = (0.03 + age * 0.14) * c[2];
      g.beginPath();
      g.ellipse(c[0], c[1], r, r * 0.36, 0, 0, Math.PI * 2);
      g.strokeStyle = 'rgba(255,255,255,' + (0.7 * (1 - age / 0.7)).toFixed(3) + ')';
      g.lineWidth = Math.max(1.5, 0.008 * c[2]);
      g.stroke();
    }
  };

  Renderer.prototype._flashes = function (now) {
    var g = this.g, i;
    for (i = 0; i < this.flashes.length; i++) {
      var fl = this.flashes[i], age = (now - fl.at) / 1000;
      if (age > 0.2) continue;
      var c = this.project(fl.p);
      g.beginPath();
      g.arc(c[0], c[1], (0.04 + age * 0.9) * c[2], 0, Math.PI * 2);
      g.strokeStyle = 'rgba(255,240,180,' + (0.9 * (1 - age / 0.2)).toFixed(3) + ')';
      g.lineWidth = Math.max(2, 0.012 * c[2]);
      g.stroke();
    }
  };

  Renderer.prototype._ball = function (game) {
    var g = this.g, p = game.ball.p, i;
    var onTable = Math.abs(p[0]) < HALF_W && Math.abs(p[2]) < HALF_L && p[1] >= T.H;
    var ground = onTable ? T.H + 0.002 : 0.002;
    var shadow = [p[0], ground, p[2]];
    var c = this.project(p), s = this.project(shadow);
    var rad = Math.max(3, PS.BALL_R * 1.7 * c[2]);

    if (!this._behindTable(shadow)) {
      var height = Math.max(0, p[1] - ground);
      g.beginPath();
      g.ellipse(s[0], s[1], rad * 1.15 * s[2] / c[2], rad * 0.42 * s[2] / c[2], 0, 0, Math.PI * 2);
      g.fillStyle = 'rgba(0,0,0,' + clamp(0.45 - height * 0.3, 0.12, 0.45).toFixed(3) + ')';
      g.fill();
    }

    if (game.phase === 'rally') {
      this.trail.push(p.slice());
      if (this.trail.length > 9) this.trail.shift();
    } else {
      this.trail.length = 0;
    }
    for (i = 0; i < this.trail.length - 1; i++) {
      var t = this.project(this.trail[i]), k = (i + 1) / this.trail.length;
      g.beginPath();
      g.arc(t[0], t[1], Math.max(1.5, PS.BALL_R * 1.7 * t[2] * (0.35 + 0.6 * k)), 0, Math.PI * 2);
      g.fillStyle = 'rgba(255,225,150,' + (0.22 * k).toFixed(3) + ')';
      g.fill();
    }

    if (this._behindTable(p)) return;
    var grad = g.createRadialGradient(c[0] - rad * 0.35, c[1] - rad * 0.4, rad * 0.1, c[0], c[1], rad);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, '#ffb347');
    g.beginPath();
    g.arc(c[0], c[1], rad, 0, Math.PI * 2);
    g.fillStyle = grad;
    g.fill();
  };

  // A paddle: `center` is the middle of the blade, q its orientation (blade in the local x-y
  // plane, tip along +y, forehand face along +z).
  Renderer.prototype._paddle = function (center, q, size, front, back, alpha) {
    var g = this.g, i;
    var u = quat.rotate(q, [1, 0, 0]), b = quat.rotate(q, [0, 1, 0]), n = quat.rotate(q, [0, 0, 1]);
    var r = 0.085 * size;
    var showFront = v3.dot(n, v3.sub(this.cam, center)) > 0;
    var c = this.project(center);
    g.globalAlpha = alpha;

    var h0 = v3.add(center, v3.scale(b, -r * 0.9)), h1 = v3.add(center, v3.scale(b, -(r * 0.9 + 0.105 * size)));
    var hw = v3.scale(u, 0.015 * size);
    this._path([v3.sub(h0, hw), v3.add(h0, hw), v3.add(h1, hw), v3.sub(h1, hw)]);
    g.fillStyle = '#c9995a';
    g.fill();
    g.strokeStyle = '#6f5026';
    g.lineWidth = Math.max(1, 0.004 * c[2]);
    g.stroke();

    var pts = [];
    for (i = 0; i < 28; i++) {
      var a = i / 28 * Math.PI * 2;
      pts.push(v3.add(center, v3.add(v3.scale(u, Math.cos(a) * r * 0.94), v3.scale(b, Math.sin(a) * r * 1.04))));
    }
    this._path(pts);
    g.fillStyle = showFront ? front : back;
    g.fill();
    g.strokeStyle = 'rgba(10,10,20,0.75)';
    g.lineWidth = Math.max(1.5, 0.008 * c[2]);
    g.stroke();
    g.globalAlpha = 1;
  };

  // The shadow something at p throws on the table or the floor, which is what shows how far
  // forward it is.
  Renderer.prototype._shadow = function (p, fill) {
    var g = this.g;
    var onTable = Math.abs(p[0]) < HALF_W && Math.abs(p[2]) < HALF_L && p[1] >= T.H;
    var ground = [p[0], onTable ? T.H + 0.002 : 0.002, p[2]];
    if (this._behindTable(ground)) return;
    var s = this.project(ground);
    g.beginPath();
    g.ellipse(s[0], s[1], 0.11 * s[2], 0.04 * s[2], 0, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  };

  // The player's paddle is drawn exactly where the game has it.
  Renderer.prototype._playerPaddle = function (game) {
    var pl = game.player, p = pl.pos;
    this._shadow(p, 'rgba(0,0,0,0.28)');
    this._paddle(p, pl.q, 1.25, this.look.near, '#23262e', 0.78);   // the ball stays visible through it
  };

  // The spot being calibrated: the paddle as the phone is turned, in a ring that fills as the
  // phone is held still. Or the spot of a range test: the ring alone, with a shadow of its own to
  // show how far forward it is, filling as the paddle stays in it.
  Renderer.prototype._guide = function (guide, now) {
    var g = this.g, c = this.project(guide.at);
    var r = (0.19 + 0.012 * Math.sin(now / 260)) * c[2];
    if (guide.target) {
      this._shadow(guide.at, 'rgba(141,240,176,0.35)');
      g.beginPath();
      g.arc(c[0], c[1], r, 0, Math.PI * 2);
      g.fillStyle = 'rgba(141,240,176,0.16)';
      g.fill();
    } else {
      this._paddle(guide.at, guide.q, 1.25, this.look.near, '#23262e', 0.9);
    }
    g.lineWidth = Math.max(3, 0.02 * c[2]);
    g.beginPath();
    g.arc(c[0], c[1], r, 0, Math.PI * 2);
    g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.stroke();
    if (guide.hold > 0) {
      g.beginPath();
      g.arc(c[0], c[1], r, -Math.PI / 2, -Math.PI / 2 + guide.hold * Math.PI * 2);
      g.strokeStyle = '#8df0b0';
      g.stroke();
    }
  };

  Renderer.prototype._bot = function (far, ball, now) {
    var g = this.g;
    var bob = Math.sin(now / 420) * 0.02;
    var body = [far.x, T.H + 0.60 + bob, Math.min(far.at[2] - 0.5, -HALF_L - 0.7)];
    var r = 0.21;
    var c = this.project(body), s = c[2];

    // Hover jet.
    var jet = g.createLinearGradient(0, c[1] + r * s, 0, c[1] + r * s * 2.3);
    jet.addColorStop(0, 'rgba(110,220,255,0.55)');
    jet.addColorStop(1, 'rgba(110,220,255,0)');
    g.beginPath();
    g.moveTo(c[0] - r * 0.45 * s, c[1] + r * 0.8 * s);
    g.lineTo(c[0] + r * 0.45 * s, c[1] + r * 0.8 * s);
    g.lineTo(c[0] + r * 0.16 * s, c[1] + r * 2.3 * s);
    g.lineTo(c[0] - r * 0.16 * s, c[1] + r * 2.3 * s);
    g.closePath();
    g.fillStyle = jet;
    g.fill();

    // Arm to the paddle.
    var hand = far.at;
    var hp = this.project(hand);
    g.strokeStyle = '#7f93bd';
    g.lineWidth = Math.max(2, 0.035 * s);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(c[0] + (hp[0] >= c[0] ? 1 : -1) * r * 0.8 * s, c[1] + r * 0.2 * s);
    g.lineTo(hp[0], hp[1] + 0.12 * hp[2]);
    g.stroke();
    g.lineCap = 'butt';

    // Antenna, body, visor, eyes.
    g.strokeStyle = '#9fb2d9';
    g.lineWidth = Math.max(1.5, 0.014 * s);
    g.beginPath(); g.moveTo(c[0], c[1] - r * 0.9 * s); g.lineTo(c[0], c[1] - r * 1.45 * s); g.stroke();
    g.beginPath(); g.arc(c[0], c[1] - r * 1.5 * s, Math.max(2, 0.03 * s), 0, Math.PI * 2);
    g.fillStyle = this.look.light; g.fill();

    var shade = g.createRadialGradient(c[0] - r * 0.35 * s, c[1] - r * 0.45 * s, r * 0.1 * s, c[0], c[1], r * s);
    shade.addColorStop(0, '#ffffff');
    shade.addColorStop(1, '#8fa3cf');
    g.beginPath(); g.arc(c[0], c[1], r * s, 0, Math.PI * 2);
    g.fillStyle = shade; g.fill();

    var vw = r * 1.3 * s, vh = r * 0.58 * s, vx = c[0] - vw / 2, vy = c[1] - r * 0.42 * s;
    g.fillStyle = '#131a2e';
    g.beginPath();
    g.moveTo(vx + vh / 2, vy);
    g.lineTo(vx + vw - vh / 2, vy);
    g.arc(vx + vw - vh / 2, vy + vh / 2, vh / 2, -Math.PI / 2, Math.PI / 2);
    g.lineTo(vx + vh / 2, vy + vh);
    g.arc(vx + vh / 2, vy + vh / 2, vh / 2, Math.PI / 2, Math.PI * 1.5);
    g.closePath();
    g.fill();
    var look = clamp((ball[0] - body[0]) * 0.5, -1, 1) * r * 0.16 * s;
    g.fillStyle = '#6fe3ff';
    g.beginPath(); g.arc(c[0] - r * 0.3 * s + look, vy + vh / 2, vh * 0.24, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(c[0] + r * 0.3 * s + look, vy + vh / 2, vh * 0.24, 0, Math.PI * 2); g.fill();

    this._paddle(hand, far.q, 1.15, this.look.far, far.person ? this.look.far : '#23262e', 1);
  };

  PS.Renderer = Renderer;
})(typeof window !== 'undefined' ? window : globalThis);
