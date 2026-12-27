// Sky Glider: a little propeller plane flies to the right through an endless sky, and tipping the
// phone up and down flies it. The world scrolls past; the plane stays in the left third and
// swoops towards the height the pointer is at. Rings and stars are strung along one winding line
// through the sky, and everything that hurts (storm clouds, birds, balloons, peaks, masts) is
// kept well clear of that line: so there is always a way through, and no ring sits behind
// something deadly. The day goes by as the round does: morning, sunset, a night full of stars.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var clamp = PS.clamp, lerp = PS.lerp;
  var W = PS.FIELD.W, H = PS.FIELD.H, TAU = Math.PI * 2;

  var PLANE_X = 420;              // where the plane flies, and how far left and right nudge it
  var NUDGE = 60;
  var TOP = 140, BOTTOM = 790;    // the heights the plane keeps between
  var EASE = 0.15;                // seconds the plane takes to follow the pointer: a swoop, not a jump
  var PLANE_R = 24;               // the plane as a disc, for what it hits: smaller than it looks
  var M = 12;                     // field units to the metre
  var DAY = 200;                  // seconds from one dawn to the next
  var DAWN = 0.05;                // the time of day a round starts at (0 dawn .. 0.52 sunset .. 0.7 night)

  var WAY = 560;                  // the line through the sky turns at points this far apart
  var PATH_TOP = 215, PATH_BOT = 690;
  var RING_RY = 84, RING_SQ = 0.38;       // a ring is seen half from the side
  var RING_OPEN = 78;             // how far from its middle the plane may thread it
  var RING_GAP = 250;
  var LATE = 0.5;                 // once the sky is full: how much faster still, for every such distance more
  var BOOST = 1.38;               // a tailwind's speed, and how long it blows
  var WIND = 5;
  var BIRD_V = 70;                // birds fly towards the plane, in a V: each as a disc, and how far apart
  var BIRD_R = 22, BIRD_DX = 52, BIRD_DY = 38;
  var PEAK_SKIN = 30, TOWER_SKIN = 48;    // how far above a peak's tip, and a mast's deck, the plane is caught
  var REACH = { star: 58, heart: 66, wind: 70 };
  // Half the width of each danger, for setting them apart.
  var HALF = { cloud: 140, birds: 30, balloon: 62, peak: 160, tower: 30 };
  // A storm cloud as discs, for what touches it: its puffs, a little smaller than they are drawn.
  var CLOUD = [[-92, 14, 38], [-46, -14, 52], [10, -28, 56], [64, -10, 50], [100, 16, 36], [-30, 14, 40], [30, 14, 40]];
  var CHIME = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568, 1760];
  var BALLOONS = [
    [[235, 80, 80], [255, 208, 80]], [[66, 150, 235], [250, 250, 255]],
    [[150, 92, 220], [255, 176, 70]], [[52, 176, 128], [255, 240, 200]]
  ];

  // ---- colours and the sky ----------------------------------------------------------------------

  function mix(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  function rgb(c) {
    return 'rgb(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ')';
  }
  function rgba(c, a) {
    return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + Math.round(clamp(a, 0, 1) * 1000) / 1000 + ')';
  }
  // A number in 0..1 that is always the same for the same n: the backdrop's own dice, so that it
  // takes nothing from the round's random().
  function hash(n) {
    var s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  }

  // The sky through the day: top and low are the sky itself, far/mid/near the land from the
  // furthest mountains to the ground, cloud the fair-weather clouds, night how dark it is.
  var NIGHT = { top: [7, 11, 36], low: [27, 42, 92], far: [34, 46, 92], mid: [22, 31, 68], near: [13, 20, 44], cloud: [104, 120, 168], night: 1 };
  var SKY = [
    { at: 0, top: [74, 111, 181], low: [255, 201, 163], far: [150, 140, 182], mid: [96, 104, 150], near: [58, 84, 96], cloud: [255, 234, 222], night: 0 },
    { at: 0.1, top: [63, 143, 224], low: [191, 230, 255], far: [140, 172, 216], mid: [90, 142, 168], near: [60, 122, 90], cloud: [255, 255, 255], night: 0 },
    { at: 0.32, top: [47, 127, 224], low: [168, 221, 255], far: [128, 166, 216], mid: [84, 142, 160], near: [58, 126, 84], cloud: [255, 255, 255], night: 0 },
    { at: 0.44, top: [72, 110, 200], low: [255, 214, 150], far: [150, 140, 182], mid: [100, 106, 140], near: [64, 96, 80], cloud: [255, 238, 212], night: 0 },
    { at: 0.52, top: [88, 60, 140], low: [255, 138, 79], far: [142, 92, 132], mid: [88, 62, 106], near: [50, 48, 72], cloud: [255, 188, 158], night: 0.15 },
    { at: 0.6, top: [30, 27, 77], low: [176, 80, 122], far: [82, 58, 112], mid: [50, 40, 86], near: [28, 30, 58], cloud: [188, 140, 170], night: 0.6 },
    { at: 0.7, top: NIGHT.top, low: NIGHT.low, far: NIGHT.far, mid: NIGHT.mid, near: NIGHT.near, cloud: NIGHT.cloud, night: 1 },
    { at: 0.92, top: NIGHT.top, low: NIGHT.low, far: NIGHT.far, mid: NIGHT.mid, near: NIGHT.near, cloud: NIGHT.cloud, night: 1 },
    { at: 1, top: [74, 111, 181], low: [255, 201, 163], far: [150, 140, 182], mid: [96, 104, 150], near: [58, 84, 96], cloud: [255, 234, 222], night: 0 }
  ];

  function skyAt(tod) {
    var i = 1;
    while (i < SKY.length - 1 && SKY[i].at <= tod) i++;
    var a = SKY[i - 1], b = SKY[i], f = clamp((tod - a.at) / (b.at - a.at), 0, 1);
    return {
      top: mix(a.top, b.top, f), low: mix(a.low, b.low, f), far: mix(a.far, b.far, f), mid: mix(a.mid, b.mid, f),
      near: mix(a.near, b.near, f), cloud: mix(a.cloud, b.cloud, f), night: lerp(a.night, b.night, f)
    };
  }

  // ---- shapes -----------------------------------------------------------------------------------

  // A whole circle added to the path being made.
  function disc(g, x, y, r) {
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, TAU);
  }

  // Jagged mountains and rolling hills, as heights 0..1 along the ground.
  function peaks(x) {
    return 0.58 * (1 - Math.abs(Math.sin(x * 0.004))) + 0.3 * (1 - Math.abs(Math.sin(x * 0.0091 + 1.3))) +
      0.12 * (0.5 + 0.5 * Math.sin(x * 0.023 + 0.7));
  }
  function rolls(x) {
    return 0.5 + 0.32 * Math.sin(x * 0.0052) + 0.18 * Math.sin(x * 0.0127 + 2.1);
  }

  // A line of land across a view w wide and h high, scrolled `off` along. The corners are at
  // fixed places on the land, not on the screen, so the outline does not crawl as it scrolls.
  function ridge(g, off, base, amp, fn, step, w, h) {
    var x = Math.floor(off / step) * step - step;
    g.beginPath();
    g.moveTo(-2 * step, h + 40);
    for (; x <= off + w + step; x += step) g.lineTo(x - off, base - amp * fn(x));
    g.lineTo(w + 2 * step, h + 40);
    g.closePath();
    g.fill();
  }

  // A fair-weather cloud.
  function puff(g, x, y, s) {
    g.beginPath();
    disc(g, x - 50 * s, y + 8 * s, 28 * s);
    disc(g, x - 14 * s, y - 12 * s, 40 * s);
    disc(g, x + 32 * s, y - 2 * s, 32 * s);
    disc(g, x + 62 * s, y + 12 * s, 22 * s);
    g.rect(x - 52 * s, y + 6 * s, 116 * s, 28 * s);
    g.fill();
  }

  function sun(g, x, y, r, low) {
    var glow = g.createRadialGradient(x, y, r * 0.5, x, y, r * 4.2);
    var warm = mix([255, 244, 190], [255, 150, 80], low);
    glow.addColorStop(0, rgba(warm, 0.6));
    glow.addColorStop(1, rgba(warm, 0));
    g.fillStyle = glow;
    g.beginPath(); disc(g, x, y, r * 4.2); g.fill();
    g.fillStyle = rgb(mix([255, 250, 214], [255, 176, 96], low));
    g.beginPath(); disc(g, x, y, r); g.fill();
  }

  function moon(g, x, y, r) {
    var glow = g.createRadialGradient(x, y, r * 0.6, x, y, r * 3.6);
    glow.addColorStop(0, 'rgba(190,208,255,0.32)');
    glow.addColorStop(1, 'rgba(190,208,255,0)');
    g.fillStyle = glow;
    g.beginPath(); disc(g, x, y, r * 3.6); g.fill();
    g.fillStyle = '#eef1ff';
    g.beginPath(); disc(g, x, y, r); g.fill();
    g.fillStyle = '#cdd5ee';
    g.beginPath();
    disc(g, x - r * 0.34, y - r * 0.2, r * 0.24);
    disc(g, x + r * 0.3, y + r * 0.28, r * 0.18);
    disc(g, x + r * 0.2, y - r * 0.44, r * 0.12);
    g.fill();
  }

  // Half of a ring: the far half is drawn before the plane and the near half after it, so the
  // plane is seen to go through. The squash is undone before the stroke, so the line stays even.
  function ringHalf(g, x, y, near, k, colour, width) {
    g.save();
    g.translate(x, y);
    g.scale(RING_SQ * k, k);
    g.beginPath();
    if (near) g.arc(0, 0, RING_RY, Math.PI / 2, Math.PI * 1.5);
    else g.arc(0, 0, RING_RY, -Math.PI / 2, Math.PI / 2);
    g.restore();
    g.lineWidth = width;
    g.strokeStyle = colour;
    g.stroke();
  }

  function ring(g, x, y, near, k, alpha, hot) {
    g.lineCap = 'round';
    ringHalf(g, x, y, near, k, rgba([92, 52, 0], 0.55 * alpha), 20);
    ringHalf(g, x, y, near, k, rgba(hot ? [255, 255, 255] : (near ? [255, 208, 64] : [226, 160, 34]), alpha), 12);
    if (near) ringHalf(g, x - 2, y, near, k * 0.985, rgba([255, 248, 200], 0.9 * alpha), 4);
  }

  function starShape(g, x, y, r, rot) {
    g.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = rot + i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? r * 0.5 : r;
      if (i) g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      else g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath();
  }

  function star(g, x, y, r, rot) {
    g.lineJoin = 'round';
    starShape(g, x, y, r, rot);
    g.lineWidth = 7;
    g.strokeStyle = 'rgba(110,60,0,0.7)';
    g.stroke();
    g.fillStyle = '#ffd84a';
    g.fill();
    starShape(g, x, y - r * 0.05, r * 0.45, rot);
    g.fillStyle = '#fff6c4';
    g.fill();
  }

  function heartShape(g, x, y, s) {
    g.beginPath();
    g.moveTo(x, y + 0.95 * s);
    g.bezierCurveTo(x - 1.5 * s, y + 0.05 * s, x - 0.95 * s, y - 1.05 * s, x, y - 0.35 * s);
    g.bezierCurveTo(x + 0.95 * s, y - 1.05 * s, x + 1.5 * s, y + 0.05 * s, x, y + 0.95 * s);
    g.closePath();
  }

  function heart(g, x, y, s) {
    g.fillStyle = 'rgba(255,255,255,0.28)';
    g.beginPath(); disc(g, x, y, s * 1.7); g.fill();
    g.lineWidth = 4;
    g.strokeStyle = '#ffffff';
    g.stroke();
    heartShape(g, x, y + s * 0.05, s);
    g.fillStyle = '#ff4d6a';
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.beginPath(); disc(g, x - s * 0.42, y - s * 0.3, s * 0.2); g.fill();
  }

  // The tailwind: three chevrons blowing to the right in a bubble.
  function gust(g, x, y, r, t) {
    g.fillStyle = 'rgba(120,232,255,0.3)';
    g.beginPath(); disc(g, x, y, r); g.fill();
    g.lineWidth = 5;
    g.strokeStyle = '#eafcff';
    g.stroke();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 7;
    for (var k = 0; k < 3; k++) {
      var cx = x - 20 + k * 17 + 5 * Math.sin(t * 7 - k * 0.9);
      g.strokeStyle = k === 2 ? '#ffffff' : (k === 1 ? '#c8f6ff' : '#8fe6ff');
      g.beginPath();
      g.moveTo(cx - 7, y - 15); g.lineTo(cx + 7, y); g.lineTo(cx - 7, y + 15);
      g.stroke();
    }
  }

  function cloudShape(g, grow) {
    g.beginPath();
    disc(g, -92, 14, 42 + grow);
    disc(g, -46, -18, 54 + grow);
    disc(g, 10, -30, 60 + grow);
    disc(g, 64, -12, 52 + grow);
    disc(g, 100, 16, 40 + grow);
    g.rect(-96, 14, 196, 42 + grow);
  }

  // A storm cloud with a scowl. `lit` is the moment its lightning goes off; `dusk` (a colour and
  // how much of it) sinks it into the evening without losing its pale rim.
  function stormCloud(g, x, y, s, lit, dusk, k) {
    var body = lit ? [226, 232, 255] : mix([76, 82, 116], dusk, k);
    var rim = lit ? [255, 255, 255] : mix([168, 178, 220], dusk, k * 0.5);
    var belly = lit ? [188, 198, 240] : mix([52, 56, 86], dusk, k);
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    if (lit) {
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.lineWidth = 9;
      g.strokeStyle = '#fff27a';
      g.beginPath();
      g.moveTo(-4, 50); g.lineTo(-24, 74); g.lineTo(-6, 74); g.lineTo(-22, 98);
      g.stroke();
    }
    g.fillStyle = rgb(rim);
    cloudShape(g, 6);
    g.fill();
    g.fillStyle = rgb(body);
    cloudShape(g, 0);
    g.fill();
    g.fillStyle = rgb(belly);
    PS.roundRect(g, -112, 30, 228, 26, 13);
    g.fill();
    g.fillStyle = lit ? '#2b3050' : '#ffffff';
    g.beginPath();
    g.moveTo(-46, -12); g.lineTo(-14, 2); g.lineTo(-16, 16); g.lineTo(-44, 10); g.closePath();
    g.moveTo(58, -12); g.lineTo(26, 2); g.lineTo(28, 16); g.lineTo(56, 10); g.closePath();
    g.fill();
    g.fillStyle = lit ? '#ffffff' : '#20243c';
    g.beginPath();
    disc(g, -25, 7, 5);
    disc(g, 37, 7, 5);
    g.fill();
    g.restore();
  }

  // A white bird flying to the left; flap is -1 (wings down) .. 1 (wings up).
  function bird(g, x, y, flap) {
    g.save();
    g.translate(x, y);
    g.scale(1.25, 1.25);
    g.lineJoin = 'round';
    g.lineWidth = 3;
    g.strokeStyle = '#2b3350';
    g.fillStyle = '#f6f8fd';
    g.beginPath();
    g.moveTo(20, -5); g.lineTo(42, -12); g.lineTo(40, 5); g.closePath();
    g.fill(); g.stroke();
    g.save();
    g.scale(1, 0.52);
    g.beginPath(); disc(g, 0, 0, 26);
    g.restore();
    g.fill(); g.stroke();
    g.beginPath(); disc(g, -22, -7, 10);
    g.fill(); g.stroke();
    g.fillStyle = '#ff9d2e';
    g.beginPath();
    g.moveTo(-30, -11); g.lineTo(-48, -6); g.lineTo(-30, -2); g.closePath();
    g.fill();
    g.fillStyle = '#20243c';
    g.beginPath(); disc(g, -25, -9, 3); g.fill();
    g.fillStyle = '#b4bdd4';
    g.beginPath();
    g.moveTo(-10, -2); g.lineTo(16, -2); g.lineTo(8, -4 - 32 * flap); g.closePath();
    g.fill(); g.stroke();
    g.restore();
  }

  function balloon(g, x, y, look, t) {
    var a = look[0], b = look[1];
    g.save();
    g.translate(x, y);
    g.lineWidth = 3;
    g.strokeStyle = '#4a3a2a';
    g.beginPath();
    g.moveTo(-30, 50); g.lineTo(-15, 100);
    g.moveTo(30, 50); g.lineTo(15, 100);
    g.stroke();
    g.fillStyle = rgb(mix(a, [0, 0, 0], 0.25));
    g.beginPath();
    g.moveTo(-36, 50); g.lineTo(36, 50); g.lineTo(15, 86); g.lineTo(-15, 86); g.closePath();
    g.fill();
    g.fillStyle = rgb(a);
    g.beginPath(); disc(g, 0, 0, 64); g.fill();
    // The gores of the envelope: the same circle, seen ever more edge-on.
    g.fillStyle = rgb(b);
    g.save(); g.scale(0.66, 1); g.beginPath(); disc(g, 0, 0, 64); g.restore(); g.fill();
    g.fillStyle = rgb(a);
    g.save(); g.scale(0.3, 1); g.beginPath(); disc(g, 0, 0, 64); g.restore(); g.fill();
    g.strokeStyle = 'rgba(30,30,60,0.55)';
    g.beginPath(); disc(g, 0, 0, 64); g.stroke();
    // The burner, and the basket under it.
    g.fillStyle = rgba([255, 200, 90], 0.55 + 0.35 * Math.sin(t * 9));
    g.beginPath(); disc(g, 0, 92, 7); g.fill();
    g.fillStyle = '#8a5a34';
    PS.roundRect(g, -19, 98, 38, 28, 6);
    g.fill();
    g.strokeStyle = '#4a3a2a';
    g.stroke();
    g.restore();
  }

  // A peak rising from below the field to (x, top), twice as high as it is wide at any height.
  function peak(g, x, top, dusk, k) {
    var base = H + 40, h = base - top, hw = h * 0.5;
    g.fillStyle = rgb(mix([136, 126, 160], dusk, k));
    g.beginPath();
    g.moveTo(x - hw, base); g.lineTo(x, top);
    g.lineTo(x + hw * 0.1, top + h * 0.3); g.lineTo(x - hw * 0.05, top + h * 0.62); g.lineTo(x + hw * 0.08, base);
    g.closePath();
    g.fill();
    g.fillStyle = rgb(mix([92, 84, 118], dusk, k));
    g.beginPath();
    g.moveTo(x, top); g.lineTo(x + hw, base); g.lineTo(x + hw * 0.08, base);
    g.lineTo(x - hw * 0.05, top + h * 0.62); g.lineTo(x + hw * 0.1, top + h * 0.3);
    g.closePath();
    g.fill();
    g.fillStyle = rgb(mix([255, 255, 255], dusk, k * 0.35));
    g.beginPath();
    g.moveTo(x, top - 2);
    g.lineTo(x + hw * 0.25, top + h * 0.25); g.lineTo(x + hw * 0.1, top + h * 0.18);
    g.lineTo(x + hw * 0.02, top + h * 0.28); g.lineTo(x - hw * 0.09, top + h * 0.18);
    g.lineTo(x - hw * 0.25, top + h * 0.25);
    g.closePath();
    g.fill();
  }

  // A striped mast with a warning light on top.
  function tower(g, x, top, on) {
    var y, n = 0;
    for (y = top + 14; y < H + 40; y += 56) {
      g.fillStyle = n++ % 2 ? '#f6f2ea' : '#e5484d';
      g.fillRect(x - 20, y, 40, 57);
    }
    g.lineWidth = 3;
    g.strokeStyle = '#3a2030';
    g.strokeRect(x - 20, top + 14, 40, H + 40 - top);
    g.fillStyle = '#3a3048';
    PS.roundRect(g, x - 32, top, 64, 16, 5);
    g.fill();
    g.fillRect(x - 3, top - 22, 6, 24);
    if (on) {
      g.fillStyle = 'rgba(255,70,70,0.4)';
      g.beginPath(); disc(g, x, top - 28, 26); g.fill();
    }
    g.fillStyle = on ? '#ff5a5a' : '#8a2a36';
    g.beginPath(); disc(g, x, top - 28, 10); g.fill();
  }

  // The plane, nose to the right. `spin` (radians) turns the propeller and flaps the pilot's scarf.
  function plane(g, x, y, tilt, spin) {
    g.save();
    g.translate(x, y);
    g.rotate(tilt);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    // Wheel.
    g.lineWidth = 4;
    g.strokeStyle = '#3a2a30';
    g.beginPath(); g.moveTo(12, 18); g.lineTo(16, 34); g.stroke();
    g.fillStyle = '#2b2b3a';
    g.beginPath(); disc(g, 16, 36, 8); g.fill();
    // Tail.
    g.lineWidth = 3;
    g.strokeStyle = '#7a1620';
    g.fillStyle = '#c9303b';
    g.beginPath();
    g.moveTo(-58, -6); g.lineTo(-74, -36); g.lineTo(-54, -36); g.lineTo(-34, -12); g.closePath();
    g.fill(); g.stroke();
    g.fillStyle = '#fff3d6';
    g.beginPath();
    g.moveTo(-66, -1); g.lineTo(-42, -1); g.lineTo(-50, 10); g.lineTo(-74, 10); g.closePath();
    g.fill();
    // The pilot, scarf flying.
    var wave = 5 * Math.sin(spin * 0.45);
    g.fillStyle = '#ffd24a';
    g.beginPath();
    g.moveTo(0, -30); g.lineTo(-32, -38 + wave); g.lineTo(-28, -24 + wave); g.closePath();
    g.fill();
    g.fillStyle = '#ffd9a8';
    g.beginPath(); disc(g, 6, -30, 11); g.fill();
    g.fillStyle = '#6a4630';
    g.beginPath(); g.arc(6, -30, 11, Math.PI * 0.95, Math.PI * 1.95); g.closePath(); g.fill();
    g.fillStyle = '#2b3350';
    g.fillRect(8, -33, 10, 6);
    // Body.
    g.fillStyle = '#e8414b';
    g.beginPath();
    g.moveTo(-66, -4);
    g.quadraticCurveTo(-34, -24, 16, -24);
    g.quadraticCurveTo(50, -24, 58, -2);
    g.quadraticCurveTo(52, 22, 12, 22);
    g.quadraticCurveTo(-34, 18, -66, 4);
    g.closePath();
    g.fill(); g.stroke();
    g.lineWidth = 6;
    g.strokeStyle = '#fff3d6';
    g.beginPath(); g.moveTo(-54, 1); g.quadraticCurveTo(0, 7, 50, 3); g.stroke();
    // Windshield.
    g.fillStyle = '#bfe9ff';
    g.beginPath();
    g.moveTo(18, -24); g.lineTo(32, -22); g.lineTo(22, -40); g.closePath();
    g.fill();
    // The near wing.
    g.lineWidth = 3;
    g.strokeStyle = '#b08f4a';
    g.fillStyle = '#fff3d6';
    g.beginPath();
    g.moveTo(-16, 2); g.lineTo(26, 2); g.lineTo(10, 30); g.lineTo(-30, 30); g.closePath();
    g.fill(); g.stroke();
    g.fillStyle = '#e8414b';
    g.beginPath(); disc(g, -4, 17, 7); g.fill();
    // Nose and propeller: a blur, and one blade seen turning.
    g.fillStyle = '#ffcf4a';
    g.beginPath(); g.arc(56, -1, 11, -Math.PI / 2, Math.PI / 2); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.38)';
    g.save(); g.translate(68, -1); g.scale(0.22, 1); g.beginPath(); disc(g, 0, 0, 36); g.restore(); g.fill();
    var blade = 34 * Math.cos(spin);
    g.lineWidth = 5;
    g.strokeStyle = '#5a4630';
    g.beginPath(); g.moveTo(68, -1 - blade); g.lineTo(68, -1 + blade); g.stroke();
    g.restore();
  }

  // The stars of the night sky, and now and then a shooting one.
  function nightSky(g, night, now, w, h) {
    if (night <= 0.02) return;
    g.fillStyle = '#ffffff';
    for (var i = 0; i < 56; i++) {
      var size = 3 + Math.floor(hash(i + 90) * 3);
      g.globalAlpha = night * (0.55 + 0.45 * Math.sin(now * (1.2 + hash(i + 20) * 2) + i * 1.7));
      g.fillRect(hash(i) * w, hash(i + 50) * h * 0.66, size, size);
    }
    var n = Math.floor(now / 7), f = (now / 7 - n) * 7 / 0.7;
    if (f < 1 && night > 0.6) {
      var x = (0.15 + 0.6 * hash(n + 3)) * w + f * 320, y = (0.08 + 0.3 * hash(n + 9)) * h + f * 130;
      g.globalAlpha = night * (1 - f);
      g.lineWidth = 4;
      g.lineCap = 'round';
      g.strokeStyle = '#ffffff';
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - 90, y - 36); g.stroke();
    }
    g.globalAlpha = 1;
  }

  // Everything behind the game: the sky of that time of day, sun or moon, and the land in layers
  // that scroll the slower the further away they are.
  function backdrop(g, scroll, tod, now, pal) {
    var n, x, y, s, off, sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, rgb(pal.top));
    sky.addColorStop(0.78, rgb(pal.low));
    sky.addColorStop(1, rgb(pal.low));
    g.fillStyle = sky;
    g.fillRect(-40, -40, W + 80, H + 80);
    nightSky(g, pal.night, now, W, H);

    // The sun climbs from the mountains, crosses and sets; the moon takes over for the night.
    var p = (tod + 0.02) / 0.58, q = (tod - 0.56) / 0.44;
    if (tod > 0.97) p = (tod - 0.98) / 0.58;
    if (p > -0.05 && p < 1.05) {
      y = 690 - Math.sin(Math.PI * clamp(p, 0, 1)) * 540 + (p < 0 ? -p : (p > 1 ? p - 1 : 0)) * 1500;
      sun(g, lerp(980, 1330, p), y, 56, clamp(1.5 - Math.sin(Math.PI * clamp(p, 0, 1)) * 3, 0, 1));
    }
    if (q > 0 && q < 1) moon(g, lerp(1020, 1320, q), 700 - Math.sin(Math.PI * q) * 520, 46);

    // The far range, with the light catching its top.
    off = scroll * 0.05;
    g.fillStyle = rgb(mix(pal.far, pal.low, 0.45));
    ridge(g, off, 650, 210, peaks, 20, W, H);
    g.fillStyle = rgb(pal.far);
    ridge(g, off, 676, 210, peaks, 20, W, H);

    // High, small clouds a long way off.
    off = scroll * 0.09;
    g.fillStyle = rgba(pal.cloud, 0.5 - 0.2 * pal.night);
    for (n = Math.floor(off / 520) - 1; n * 520 - off < W + 200; n++) {
      puff(g, n * 520 + hash(n) * 300 - off, 170 + hash(n + 40) * 250, 0.7 + hash(n + 80) * 0.5);
    }

    off = scroll * 0.12 + 700;
    g.fillStyle = rgb(mix(pal.far, pal.mid, 0.6));
    ridge(g, off, 730, 170, peaks, 20, W, H);

    // Nearer, bigger clouds.
    off = scroll * 0.22;
    g.fillStyle = rgba(pal.cloud, 0.72 - 0.3 * pal.night);
    for (n = Math.floor(off / 760) - 1; n * 760 - off < W + 300; n++) {
      puff(g, n * 760 + hash(n + 7) * 420 - off, 150 + hash(n + 47) * 330, 1.2 + hash(n + 87) * 0.9);
    }

    off = scroll * 0.32;
    g.fillStyle = rgb(pal.mid);
    ridge(g, off, 810, 100, rolls, 40, W, H);

    // The near hills, with pines along them.
    off = scroll * 0.6 + 400;
    var wood = mix(pal.mid, pal.near, 0.6);
    g.fillStyle = rgb(wood);
    ridge(g, off, 858, 62, rolls, 40, W, H);
    g.fillStyle = rgb(mix(wood, [8, 20, 30], 0.35));
    g.beginPath();
    for (n = Math.floor(off / 90) - 1; n * 90 - off < W + 60; n++) {
      if (hash(n + 13) < 0.42) continue;
      x = n * 90 + hash(n + 0.5) * 60;
      y = 858 - 62 * rolls(x) + 6;
      s = 26 + hash(n + 31) * 20;
      x -= off;
      g.moveTo(x - s * 0.42, y); g.lineTo(x, y - s * 1.5); g.lineTo(x + s * 0.42, y);
      g.moveTo(x - s * 0.34, y - s * 0.6); g.lineTo(x, y - s * 1.9); g.lineTo(x + s * 0.34, y - s * 0.6);
    }
    g.fill();

    g.fillStyle = rgb(pal.near);
    ridge(g, scroll, 884, 20, rolls, 40, W, H);
  }

  // ---- a round ----------------------------------------------------------------------------------

  function play(env) {
    var rand = env.random, sound = env.sound;
    var maxLives = env.pick(5, 4, 3);
    var V0 = env.pick(290, 350, 410), V1 = env.pick(430, 540, 650);      // field units a second
    var FULL = env.pick(6500, 4500, 3500);          // metres until the sky is as full as it gets
    var SWING = env.pick(170, 225, 260);            // how far the line may climb or dive between turns
    var GAP0 = env.pick(1050, 700, 560), GAP1 = env.pick(600, 300, 220);      // clear sky between dangers
    // How far off the line the plane may stray and still be touched by nothing beside it: never
    // less than a ring's opening, so that a ring can be threaded anywhere in it.
    var CLEAR0 = env.pick(165, 118, 100), CLEAR1 = env.pick(125, 90, 84);
    var BLOCK0 = env.pick(0.15, 0.3, 0.4), BLOCK1 = env.pick(0.35, 0.6, 0.75);    // how often one sits right on the line

    var time = 0, scroll = 0, speed = V0, wind = 0, boost = 0;
    var planeX = PLANE_X, planeY = 450, vy = 0, tilt = 0;
    var streak = 0, invuln = 0, shake = 0, redness = 0, fall = 0, fallV = 0;
    var counted = 0, buzzWait = 0, smokeWait = 0, autoY = 450;
    var rings = [], items = [], hazards = [], parts = [], texts = [], trail = [];
    var blocks = [];                                // the stretches kept clear around what is on the line
    var way = [450, 450], way0 = 0;                 // the heights the line turns at, from turn `way0` on
    var lineX = PLANE_X + 900;                      // how far along the line has things on it
    var hazX = PLANE_X + V0 * 10;                   // ... and the sky has dangers in it: none for ten seconds
    var heartAt = 12000, windAt = 5200;

    var round = {
      score: 0, lives: maxLives, over: false,
      update: update, draw: draw, auto: auto,
      status: function () { return Math.floor(scroll / M) + ' m'; },
      // For the tests, and for looking at a round from the console.
      look: function () {
        return {
          time: time, speed: speed, metres: scroll / M, x: scroll + planeX, y: planeY, streak: streak,
          wind: wind, invulnerable: invuln, rings: rings, items: items, hazards: hazards,
          pathAt: pathY, boxOf: boxOf, hits: hits
        };
      }
    };

    // ---- the line through the sky ----

    function wayAt(i) {
      while (way0 + way.length <= i) {
        var next = way[way.length - 1] + (rand() * 2 - 1) * SWING;
        // A line that would leave the sky turns back in.
        if (next < PATH_TOP) next = PATH_TOP + (PATH_TOP - next) * 0.6;
        if (next > PATH_BOT) next = PATH_BOT - (next - PATH_BOT) * 0.6;
        way.push(clamp(next, PATH_TOP, PATH_BOT));
      }
      return way[Math.max(0, i - way0)];
    }

    function pathY(x) {
      var u = Math.max(0, x) / WAY, i = Math.floor(u), f = u - i;
      f = f * f * (3 - 2 * f);
      return lerp(wayAt(i), wayAt(i + 1), f);
    }

    // The highest and lowest the line gets between a and b.
    function pathRange(a, b) {
      var lo = pathY(b), hi = lo, x, y;
      for (x = a; x < b; x += 40) {
        y = pathY(x);
        if (y < lo) lo = y;
        if (y > hi) hi = y;
      }
      return { min: lo, max: hi };
    }

    function hardness(x) { return clamp(x / M / FULL, 0, 1); }

    // ---- putting things in the sky ----

    function addLine() {
      var x = lineX, end = x, gap = 240 + rand() * 240, n, i;
      // A heart now and then for a plane that has lost a life, but only until the sky is full:
      // from there on nothing is given back, so that every round comes to its end.
      if (round.lives < maxLives && x > heartAt && hardness(x) < 1) {
        items.push({ kind: 'heart', x: x, y: pathY(x), seed: rand() * 9 });
        heartAt = x + 14000 + rand() * 8000;
        gap = 150 + gap * 0.5;
      } else if (x > windAt) {
        items.push({ kind: 'wind', x: x, y: pathY(x), seed: rand() * 9 });
        windAt = x + 8000 + rand() * 6000;
        gap = 150 + gap * 0.5;
      } else if (rand() < 0.58) {
        n = 3 + Math.floor(rand() * env.pick(3, 4, 4));
        for (i = 0; i < n; i++) rings.push({ x: x + i * RING_GAP, y: pathY(x + i * RING_GAP), state: 0, flash: 0 });
        end = x + (n - 1) * RING_GAP;
      } else {
        n = 4 + Math.floor(rand() * 5);
        for (i = 0; i < n; i++) {
          items.push({ kind: 'star', x: x + i * 95, y: pathY(x + i * 95) + 26 * Math.sin(i * 1.1), seed: i * 0.7 });
        }
        end = x + (n - 1) * 95;
      }
      if (rand() < lerp(BLOCK0, BLOCK1, hardness(end))) gap = blocker(end) || gap;
      lineX = end + gap;
    }

    // Something right on the line, in a stretch of it with nothing to pick up: it has to be
    // flown round, over or under. Returns how far past `end` the line may carry things again,
    // or 0 if there is no room for it here.
    function blocker(end) {
      var d = hardness(end), room = Math.max(320, lerp(GAP0, GAP1, d) * 0.8), seed = rand() * 100;
      var kinds = ['cloud', 'balloon', 'peak', 'birds', 'tower'], weight = [3, 2, 2, 1 + 2 * d, d > 0.12 ? 1.5 : 0];
      var r = rand() * (weight[0] + weight[1] + weight[2] + weight[3] + weight[4]), k = 0, o, b, x, s;
      while (k < 4 && r >= weight[k]) r -= weight[k++];
      var kind = kinds[k];
      // Birds will have flown some way towards the plane by the time they meet.
      x = end + 280 + HALF[kind] + (kind === 'birds' ? 280 : 0);
      if (x - HALF[kind] - 120 - room < hazX) return 0;
      if (kind === 'cloud') {
        s = 0.9 + rand() * 0.25;
        o = { kind: kind, x: x, y: clamp(pathY(x), 170, 700), s: s, seed: seed };
      } else if (kind === 'balloon') {
        o = { kind: kind, x: x, y: clamp(pathY(x) - 30, 200, 640), seed: seed };
      } else if (kind === 'peak') {
        o = { kind: kind, x: x, y: Math.max(pathY(x) - 40, 330), seed: seed };
        o.hw = (H - o.y) * 0.5;
        o.x += o.hw - HALF.peak;
      } else if (kind === 'tower') {
        o = { kind: kind, x: x, y: Math.max(pathY(x) - 20, 320), seed: seed };
      } else {
        o = { kind: kind, x: x, y: clamp(pathY(x - 150), 180, 740), rows: rand() < 0.2 + 0.5 * d ? 2 : 1, seed: seed };
      }
      o.y0 = o.y;
      o.on = true;
      hazards.push(o);
      b = boxOf(o, o.x);
      blocks.push({ l: b.l - room, r: b.r + room });
      return b.r - end + 400;
    }

    // The height for something that hangs in the air around x: above the line or below it, so
    // that a plane within `clear` of the line is not touched anywhere the thing will be while
    // the plane goes by. left, right, up and down are how far it reaches. null: no room here.
    function hang(x, left, right, up, down, yMin, yMax, above, clear, extra) {
      var pr = pathRange(x - left, x + right);
      var a = pr.min - clear - PLANE_R - down, b = pr.max + clear + PLANE_R + up;
      var okA = a >= yMin, okB = b <= yMax;
      if (!okA && !okB) return null;
      if (okA && okB ? rand() < above : okA) return Math.max(yMin, a - extra);
      return Math.min(yMax, b + extra);
    }

    function place(kind, x, d) {
      var clear = Math.max(lerp(CLEAR0, CLEAR1, d), RING_OPEN + 6), extra = rand() * 60, seed = rand() * 100, pr, y, s, rows;
      if (kind === 'peak') {
        pr = pathRange(x - 290, x + 290);
        y = Math.max(pr.max + clear + PEAK_SKIN + extra, 360);
        return y > 770 ? null : { kind: kind, x: x, y: y, hw: (H - y) * 0.5, seed: seed };
      }
      if (kind === 'tower') {
        pr = pathRange(x - 90, x + 90);
        y = Math.max(pr.max + clear + TOWER_SKIN + extra, 300);
        return y > 740 ? null : { kind: kind, x: x, y: y, seed: seed };
      }
      if (kind === 'cloud') {
        s = 0.9 + rand() * 0.3;
        y = hang(x, 136 * s + 40, 136 * s + 40, 84 * s, 54 * s, 150, 700, 0.7, clear, extra);
        return y === null ? null : { kind: kind, x: x, y: y, s: s, seed: seed };
      }
      if (kind === 'birds') {
        // They fly on towards the plane, so the line has to be clear of them all that way.
        rows = rand() < 0.25 + 0.5 * d ? 2 : 1;
        y = hang(x, 350, BIRD_DX * rows + 70, BIRD_DY * rows + BIRD_R + 16, BIRD_DY * rows + BIRD_R + 16, 160, 760, 0.5, clear, extra);
        return y === null ? null : { kind: kind, x: x, y: y, y0: y, rows: rows, seed: seed };
      }
      y = hang(x, 100, 100, 82, 152, 200, 690, 0.3, clear, extra);
      return y === null ? null : { kind: 'balloon', x: x, y: y, y0: y, seed: seed };
    }

    function addHazard() {
      var d = hardness(hazX), kinds = ['cloud', 'peak', 'balloon', 'birds', 'tower'];
      var weight = [3, 3, 2, 0.6 + 3 * d, d > 0.12 ? 2 : 0];
      var r = rand() * (weight[0] + weight[1] + weight[2] + weight[3] + weight[4]), k = 0;
      while (k < 4 && r >= weight[k]) r -= weight[k++];
      var kind = kinds[k], other = kind === 'cloud' ? 'birds' : 'cloud';
      var o = place(kind, hazX + HALF[kind], d) || place(other, hazX + HALF[other], d);
      if (!o) { hazX += 240; return; }
      var b = boxOf(o, o.x), gap = lerp(GAP0, GAP1, d) * (0.75 + 0.5 * rand());
      // Not next to something that is already on the line: the two together would be a wall.
      while (blocks.length && blocks[0].r < b.l) blocks.shift();
      if (blocks.length && blocks[0].l < b.r) {
        hazX = blocks[0].r + gap * 0.3;
        return;
      }
      hazards.push(o);
      hazX = b.r + gap;
    }

    // The box a danger fills (l, r, t, b in the world). A peak is no box: `near` is where along
    // it the plane is, and the top is the slope's height there.
    function boxOf(o, near) {
      var s, dx;
      if (o.kind === 'cloud') { s = o.s; return { l: o.x - 136 * s, r: o.x + 136 * s, t: o.y - 86 * s, b: o.y + 56 * s }; }
      if (o.kind === 'birds') return { l: o.x - 40, r: o.x + BIRD_DX * o.rows + 34, t: o.y - BIRD_DY * o.rows - 26, b: o.y + BIRD_DY * o.rows + 26 };
      if (o.kind === 'balloon') return { l: o.x - 62, r: o.x + 62, t: o.y - 62, b: o.y + 132 };
      if (o.kind === 'tower') return { l: o.x - 30, r: o.x + 30, t: o.y - 30, b: H + 100 };
      dx = Math.abs((near === undefined ? o.x : near) - o.x);
      return { l: o.x - o.hw, r: o.x + o.hw, t: o.y + 2 * Math.max(0, dx - 12), b: H + 100 };
    }

    function touch(px, py, cx, cy, r) {
      var dx = px - cx, dy = py - cy, rr = r + PLANE_R;
      return dx * dx + dy * dy < rr * rr;
    }

    // Is a plane at (px, py) in the world into this?
    function hits(o, px, py) {
      var s, k, dx;
      if (o.kind === 'cloud') {
        s = o.s;
        for (k = 0; k < CLOUD.length; k++) {
          if (touch(px, py, o.x + CLOUD[k][0] * s, o.y + CLOUD[k][1] * s, CLOUD[k][2] * s)) return true;
        }
        return false;
      }
      if (o.kind === 'birds') {
        if (touch(px, py, o.x, o.y, BIRD_R)) return true;
        for (k = 1; k <= o.rows; k++) {
          if (touch(px, py, o.x + BIRD_DX * k, o.y - BIRD_DY * k, BIRD_R) || touch(px, py, o.x + BIRD_DX * k, o.y + BIRD_DY * k, BIRD_R)) return true;
        }
        return false;
      }
      if (o.kind === 'balloon') {
        return touch(px, py, o.x, o.y, 60) || touch(px, py, o.x, o.y + 74, 22) || touch(px, py, o.x, o.y + 112, 18);
      }
      dx = Math.abs(px - o.x);
      if (o.kind === 'tower') return dx < 40 && py + TOWER_SKIN > o.y;
      return dx < o.hw && py + PEAK_SKIN > o.y + 2 * Math.max(0, dx - 12);
    }

    // ---- what happens ----

    function gain(n) {
      var got = n * (wind > 0 ? 2 : 1);
      round.score += got;
      return got;
    }

    function buzz(power) {
      if (buzzWait > 0 && power < 1) return;
      buzzWait = 0.2;
      env.buzz(power);
    }

    function say(text, x, y, colour, size) {
      if (texts.length >= 10) texts.shift();
      texts.push({ text: text, x: x, y: y, life: 1, colour: colour, size: size });
    }

    function burst(kind, x, y, n, colour) {
      for (var i = 0; i < n && parts.length < 140; i++) {
        var a = rand() * TAU, v = (kind === 'spark' ? 160 : 70) + rand() * (kind === 'spark' ? 260 : 150);
        var life = kind === 'spark' ? 0.35 + rand() * 0.3 : 0.7 + rand() * 0.7;
        parts.push({
          kind: kind, x: x, y: y, vx: Math.cos(a) * v + (kind === 'spark' ? speed * 0.5 : 0), vy: Math.sin(a) * v,
          life: life, max: life, r: kind === 'spark' ? 8 + rand() * 6 : 14 + rand() * 12,
          rot: rand() * TAU, vr: (rand() * 2 - 1) * 6, colour: colour
        });
      }
    }

    function thread(r) {
      var sx = r.x - scroll, got;
      streak++;
      r.state = 1;
      got = gain(10 + 5 * Math.min(streak - 1, 8));
      say('+' + got, sx + 30, r.y - 104, '#ffe27a', 44);
      if (streak >= 3) say('x' + streak, sx + 30, r.y + 112, '#ffffff', streak % 5 === 0 ? 54 : 36);
      burst('spark', r.x, r.y, 9, '#fff0a0');
      var note = CHIME[Math.min(streak - 1, CHIME.length - 1)];
      sound.tone(note, 0.2, 'sine', 0.22);
      sound.tone(note * 1.5, 0.28, 'triangle', 0.09, 0.05);
      buzz(0.35);
    }

    function miss(r) {
      r.state = 2;
      if (streak >= 2) sound.tone(196, 0.16, 'sine', 0.12, 0, 150);
      streak = 0;
    }

    function collect(it) {
      var sx = it.x - scroll, got;
      if (it.kind === 'star') {
        got = gain(5);
        say('+' + got, sx, it.y - 44, '#ffe27a', 30);
        burst('spark', it.x, it.y, 5, '#ffe27a');
        sound.tone(1320, 0.08, 'triangle', 0.13);
        sound.tone(1760, 0.1, 'triangle', 0.1, 0.06);
        buzz(0.2);
      } else if (it.kind === 'heart') {
        if (round.lives < maxLives) {
          round.lives++;
          say('+1 life', sx, it.y - 60, '#ff8fa3', 44);
        } else {
          say('+' + gain(25), sx, it.y - 60, '#ff8fa3', 44);
        }
        burst('spark', it.x, it.y, 12, '#ff8fa3');
        sound.tone(660, 0.14, 'sine', 0.22);
        sound.tone(880, 0.14, 'sine', 0.22, 0.12);
        sound.tone(1320, 0.24, 'sine', 0.22, 0.24);
        buzz(0.6);
      } else {
        wind = WIND;
        say('Tailwind! Double points', 820, 330, '#aef2ff', 56);
        burst('spark', it.x, it.y, 12, '#aef2ff');
        sound.noise(0.5, 0.16);
        sound.tone(330, 0.5, 'sawtooth', 0.12, 0, 990);
        buzz(0.6);
      }
    }

    function hurt(o) {
      var wx = scroll + planeX;
      round.lives--;
      streak = 0;
      invuln = 2.2;
      shake = 0.45;
      redness = 0.35;
      // Knocked back from whatever it was, and the pointer brings it home again.
      planeY = clamp(planeY + (o.kind === 'peak' || o.kind === 'tower' || planeY < o.y ? -46 : 46), TOP, BOTTOM);
      if (o.kind === 'birds') burst('feather', wx + 20, planeY, 16, '#ffffff');
      else burst('smoke', wx + 20, planeY, 12, o.kind === 'cloud' ? '#c9d2f2' : '#8a8494');
      burst('spark', wx + 20, planeY, 6, '#ffd24a');
      say(o.kind === 'birds' ? 'Squawk!' : (o.kind === 'cloud' ? 'Zap!' : 'Bump!'), planeX + 40, planeY - 80, '#ff9a8a', 46);
      sound.noise(0.3, 0.32);
      sound.tone(170, 0.36, 'sawtooth', 0.24, 0, 60);
      if (o.kind === 'cloud') sound.tone(1400, 0.12, 'square', 0.1, 0.02, 300);
      buzz(1);
      if (round.lives <= 0) {
        round.lives = 0;
        fall = 0.0001;
        fallV = -260;
        sound.tone(520, 1.1, 'sawtooth', 0.16, 0.1, 90);
      }
    }

    function drift(dt) {
      var i, p, t;
      for (i = parts.length - 1; i >= 0; i--) {
        p = parts[i];
        p.life -= dt;
        if (p.life <= 0) { parts.splice(i, 1); continue; }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        if (p.kind === 'feather') {
          // Feathers stop and then flutter down.
          p.vx *= Math.exp(-dt * 3);
          p.vy += (90 - p.vy) * (1 - Math.exp(-dt * 3));
        } else if (p.kind === 'smoke') {
          p.vx *= Math.exp(-dt * 2);
          p.vy = p.vy * Math.exp(-dt * 2) - 30 * dt;
        } else {
          p.vy += 300 * dt;
        }
      }
      for (i = texts.length - 1; i >= 0; i--) {
        t = texts[i];
        t.life -= dt * 0.95;
        t.y -= 46 * dt;
        t.x -= 30 * dt;
        if (t.life <= 0) texts.splice(i, 1);
      }
    }

    function update(dt, input) {
      var i, r, it, o, dx, dy, wx, b;
      if (round.over || !(dt > 0)) return;
      time += dt;
      shake = Math.max(0, shake - dt);
      redness = Math.max(0, redness - dt);
      buzzWait -= dt;
      drift(dt);

      if (fall > 0) {
        // Out of lives: the plane tumbles out of the sky, and that is the round. Any tailwind
        // dies away as it goes.
        fall += dt;
        boost *= Math.exp(-dt / 0.35);
        fallV += 1300 * dt;
        planeY += fallV * dt;
        tilt += dt * 5;
        scroll += speed * Math.max(0, 1 - fall / 1.2) * dt;
        smokeWait -= dt;
        if (smokeWait <= 0) {
          smokeWait = 0.06;
          burst('smoke', scroll + planeX - 30, planeY, 1, '#5a5666');
        }
        // The round is over once it has fallen out of the picture, and nothing is left hanging
        // in a sky that no longer moves: no smoke, no words, no streaks, no ring in mid-flash.
        if (planeY > H + 80) {
          round.over = true;
          parts.length = 0;
          texts.length = 0;
          trail.length = 0;
          boost = 0;
          for (i = rings.length - 1; i >= 0; i--) if (rings[i].state === 1) rings.splice(i, 1);
        }
        return;
      }

      // On it goes, faster with the distance, faster still with the wind behind.
      wind = Math.max(0, wind - dt);
      boost += ((wind > 0 ? 1 : 0) - boost) * (1 - Math.exp(-dt / 0.35));
      speed = lerp(V0, V1, hardness(scroll)) * (1 + LATE * Math.max(0, scroll / M / FULL - 1)) * (1 + (BOOST - 1) * boost);
      scroll += speed * dt;
      i = Math.floor(scroll / M / 10);
      if (i > counted) {
        gain(i - counted);
        counted = i;
      }

      // The plane swoops towards the pointer's height, nose up or down with the climb.
      var py = input && typeof input.py === 'number' && input.py === input.py ? input.py : planeY;
      var ix = input && typeof input.x === 'number' && input.x === input.x ? clamp(input.x, -1, 1) : 0;
      var ny = planeY + (clamp(py, TOP, BOTTOM) - planeY) * (1 - Math.exp(-dt / EASE));
      vy += ((ny - planeY) / dt - vy) * (1 - Math.exp(-dt / 0.1));
      planeY = ny;
      planeX += (PLANE_X + ix * NUDGE - planeX) * (1 - Math.exp(-dt / 0.3));
      tilt = clamp(Math.atan2(vy, speed) * 0.85, -0.55, 0.55);
      invuln = Math.max(0, invuln - dt);
      wx = scroll + planeX;
      if (!trail.length || wx - trail[trail.length - 1].x >= 18) {
        trail.push({ x: wx, y: planeY, a: tilt });
        if (trail.length > 20) trail.shift();
      }

      for (i = rings.length - 1; i >= 0; i--) {
        r = rings[i];
        if (r.state === 0 && r.x <= wx) {
          if (Math.abs(planeY - r.y) <= RING_OPEN) thread(r);
          else miss(r);
        }
        if (r.state === 1) r.flash += dt;
        if (r.x - scroll < -120 || (r.state === 1 && r.flash > 0.45)) rings.splice(i, 1);
      }

      for (i = items.length - 1; i >= 0; i--) {
        it = items[i];
        dx = it.x - wx;
        dy = it.y - planeY;
        if (dx * dx + dy * dy < REACH[it.kind] * REACH[it.kind]) {
          collect(it);
          items.splice(i, 1);
        } else if (it.x - scroll < -120) {
          items.splice(i, 1);
        }
      }

      for (i = hazards.length - 1; i >= 0; i--) {
        o = hazards[i];
        if (o.kind === 'birds') {
          if (o.x - scroll < W + 100) o.x -= BIRD_V * dt;
          o.y = o.y0 + 10 * Math.sin(time * 2 + o.seed);
        } else if (o.kind === 'balloon') {
          o.y = o.y0 + 22 * Math.sin(time * 0.9 + o.seed);
        }
        b = boxOf(o, o.x);
        if (b.r - scroll < -160) { hazards.splice(i, 1); continue; }
        if (invuln <= 0 && fall === 0 && hits(o, wx, planeY)) hurt(o);
      }

      // More of the sky, as it comes into view.
      while (lineX < scroll + W + 500) addLine();
      while (hazX < scroll + W + 500) addHazard();
      while (way.length > 8 && (way0 + 2) * WAY < scroll) { way.shift(); way0++; }
    }

    // Where a decent pilot points: at the height of the next ring or pick-up, and round any
    // danger that is close ahead. Not a perfect one: the hand wavers, and it looks only so far.
    function auto() {
      var wx = scroll + planeX, from = wx + 30 + speed * 0.1, to = wx + 620, next = null, near = [], i, o, b, ty, up, down, m = 50;
      for (i = 0; i < rings.length; i++) {
        o = rings[i];
        if (o.state === 0 && o.x > from && o.x < to && (!next || o.x < next.x)) next = o;
      }
      for (i = 0; i < items.length; i++) {
        o = items[i];
        if (o.x > from && o.x < to && (!next || o.x < next.x)) next = o;
      }
      if (next) autoY = next.y;
      // What is in the way, nearest first. Each is passed over or under, whichever is nearer
      // to where the one before leaves the plane, and once chosen that is kept to.
      for (i = 0; i < hazards.length; i++) {
        o = hazards[i];
        b = boxOf(o, clamp(o.x, wx - 40, wx + 300));
        if (b.r < wx - 70 || b.l > wx + 300 + speed * 0.25) continue;
        b.o = o;
        near.push(b);
      }
      near.sort(function (p, q) { return p.l - q.l; });
      ty = autoY;
      for (i = 0; i < near.length; i++) {
        b = near[i];
        o = b.o;
        up = b.t - m;
        down = b.b + m;
        if (!o.side) {
          if (down > BOTTOM - 10) o.side = -1;
          else if (up < TOP + 10) o.side = 1;
          else o.side = ty - up < down - ty ? -1 : 1;
        }
        ty = o.side < 0 ? Math.min(ty, up) : Math.max(ty, down);
      }
      // Then the nearest has the last word on where to be right now.
      ty = autoY;
      for (i = near.length - 1; i >= 0; i--) {
        b = near[i];
        ty = b.o.side < 0 ? Math.min(ty, b.t - m) : Math.max(ty, b.b + m);
      }
      ty += 22 * Math.sin(time * 1.9) + 10 * Math.sin(time * 4.7);
      return { px: 800 + 260 * Math.sin(time * 0.45), py: clamp(ty, 60, H - 40) };
    }

    // ---- drawing ----

    function drawTrail(g) {
      var i, a, b, k, n = trail.length, wx = scroll + planeX;
      if (n < 2) return;
      g.lineCap = 'butt';
      // Two streaks: off the wingtip and off the tail. The newest end is joined to the plane,
      // until it tumbles.
      for (k = 0; k < 2; k++) {
        var ox = k ? -70 : -28, oy = k ? -34 : 30;
        for (i = 1; i <= (fall > 0 ? n - 1 : n); i++) {
          a = trail[i - 1];
          b = i < n ? trail[i] : { x: wx, y: planeY, a: tilt };
          g.strokeStyle = rgba([255, 255, 255], (0.1 + 0.5 * boost + 0.45 * i / n) * (i / n));
          g.lineWidth = 3 + 3 * i / n;
          g.beginPath();
          g.moveTo(a.x - scroll + ox * Math.cos(a.a) - oy * Math.sin(a.a), a.y + ox * Math.sin(a.a) + oy * Math.cos(a.a));
          g.lineTo(b.x - scroll + ox * Math.cos(b.a) - oy * Math.sin(b.a), b.y + ox * Math.sin(b.a) + oy * Math.cos(b.a));
          g.stroke();
        }
      }
    }

    function drawParts(g) {
      var i, p, f;
      for (i = 0; i < parts.length; i++) {
        p = parts[i];
        f = clamp(p.life / p.max, 0, 1);
        g.fillStyle = p.colour;
        if (p.kind === 'spark') {
          g.globalAlpha = f;
          g.save();
          g.translate(p.x - scroll, p.y);
          g.rotate(p.rot);
          g.fillRect(-p.r * f / 2 - 2, -p.r * f / 2 - 2, p.r * f + 4, p.r * f + 4);
          g.restore();
        } else if (p.kind === 'smoke') {
          g.globalAlpha = 0.7 * f;
          g.beginPath(); disc(g, p.x - scroll, p.y, p.r * (2.4 - 1.4 * f)); g.fill();
        } else {
          g.globalAlpha = Math.min(1, f * 2);
          g.save();
          g.translate(p.x - scroll, p.y);
          g.rotate(p.rot);
          g.scale(1, 0.38);
          g.beginPath(); disc(g, 0, 0, p.r);
          g.restore();
          g.fill();
        }
      }
      g.globalAlpha = 1;
    }

    function drawTexts(g) {
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      for (var i = 0; i < texts.length; i++) {
        var t = texts[i];
        g.globalAlpha = clamp(t.life / 0.35, 0, 1);
        g.font = PS.font(t.size, 800);
        g.lineWidth = 8;
        g.strokeStyle = 'rgba(10,16,44,0.8)';
        g.strokeText(t.text, t.x, t.y);
        g.fillStyle = t.colour;
        g.fillText(t.text, t.x, t.y);
      }
      g.globalAlpha = 1;
    }

    function drawHazard(g, o, pal) {
      var x = o.x - scroll, k, lit, dusk = pal.night * 0.5;
      if (o.kind === 'cloud') {
        // Lightning comes in fits: a few flickers, then the cloud broods for a while. None once
        // the round is over: the sky stands still then, and a flash would never go out.
        lit = !round.over && Math.sin(time * 2.1 + o.seed) > 0.3 && Math.sin(time * 9 + o.seed) * Math.sin(time * 23 + o.seed * 1.7) > 0.5;
        stormCloud(g, x, o.y, o.s, lit, NIGHT.mid, dusk);
      } else if (o.kind === 'birds') {
        for (k = o.rows; k >= 1; k--) {
          bird(g, x + BIRD_DX * k, o.y - BIRD_DY * k, Math.sin(time * 11 + o.seed + k * 1.3));
          bird(g, x + BIRD_DX * k, o.y + BIRD_DY * k, Math.sin(time * 11 + o.seed + k * 2.1));
        }
        bird(g, x, o.y, Math.sin(time * 11 + o.seed));
      } else if (o.kind === 'balloon') {
        balloon(g, x, o.y, BALLOONS[Math.floor(o.seed) % BALLOONS.length], time);
      } else if (o.kind === 'peak') {
        peak(g, x, o.y, NIGHT.far, dusk * 1.3);
      } else {
        tower(g, x, o.y, Math.sin(time * 6 + o.seed) > 0);
      }
    }

    function draw(g, now) {
      var tod = (DAWN + time / DAY) % 1, pal = skyAt(tod), i, r, it, x, n, f;
      var next = null, wx = scroll + planeX;
      now = typeof now === 'number' && now === now ? now : 0;

      g.save();
      if (shake > 0) g.translate(Math.sin(time * 71) * 22 * shake, Math.cos(time * 57) * 16 * shake);
      backdrop(g, scroll, tod, now, pal);

      // With the wind behind, the air is seen going by.
      if (boost > 0.03) {
        g.lineCap = 'round';
        g.lineWidth = 5;
        g.strokeStyle = rgba([255, 255, 255], 0.5 * boost);
        g.beginPath();
        for (n = Math.floor(scroll * 1.7 / 330) - 1; n * 330 - scroll * 1.7 < W; n++) {
          x = n * 330 + hash(n) * 200 - scroll * 1.7;
          f = 150 + hash(n + 60) * 600;
          g.moveTo(x, f);
          g.lineTo(x + 240 * boost, f);
        }
        g.stroke();
      }

      for (i = 0; i < hazards.length; i++) {
        if (hazards[i].kind === 'peak' || hazards[i].kind === 'tower') drawHazard(g, hazards[i], pal);
      }
      // The ground the peaks and masts stand on.
      g.fillStyle = rgb(mix(pal.near, [0, 0, 0], 0.25));
      ridge(g, scroll + 900, 896, 14, rolls, 40, W, H);

      for (i = 0; i < rings.length; i++) {
        r = rings[i];
        if (r.state === 0 && r.x > wx && (!next || r.x < next.x)) next = r;
      }
      for (i = 0; i < rings.length; i++) {
        r = rings[i];
        if (r.state === 0) ring(g, r.x - scroll, r.y, false, r === next ? 1 + 0.05 * Math.sin(time * 9) : 1, 1, false);
        else if (r.state === 2) ring(g, r.x - scroll, r.y, false, 1, 0.3, false);
      }

      for (i = 0; i < items.length; i++) {
        it = items[i];
        x = it.x - scroll;
        if (x > W + 80) continue;
        if (it.kind === 'star') star(g, x, it.y + 6 * Math.sin(time * 3 + it.seed), 26, 0.25 * Math.sin(time * 2.2 + it.seed));
        else if (it.kind === 'heart') heart(g, x, it.y, 24 + 3 * Math.sin(time * 6));
        else gust(g, x, it.y, 46, time);
      }

      for (i = 0; i < hazards.length; i++) {
        if (hazards[i].kind !== 'peak' && hazards[i].kind !== 'tower') drawHazard(g, hazards[i], pal);
      }

      drawTrail(g);
      // Blinking while nothing can hurt it; gone once the round is over, as it has fallen out of
      // the picture by then.
      if (!round.over) {
        if (invuln > 0 && fall === 0 && Math.floor(invuln * 9) % 2 === 0) g.globalAlpha = 0.35;
        plane(g, planeX, planeY, tilt, now * 38);
        g.globalAlpha = 1;
      }

      for (i = 0; i < rings.length; i++) {
        r = rings[i];
        if (r.state === 0) ring(g, r.x - scroll, r.y, true, r === next ? 1 + 0.05 * Math.sin(time * 9) : 1, 1, false);
        else if (r.state === 2) ring(g, r.x - scroll, r.y, true, 1, 0.3, false);
        else {
          // Threaded: it flashes white, swells and is gone.
          f = clamp(r.flash / 0.45, 0, 1);
          ring(g, r.x - scroll, r.y, false, 1 + 0.5 * f, 1 - f, true);
          ring(g, r.x - scroll, r.y, true, 1 + 0.5 * f, 1 - f, true);
        }
      }

      drawParts(g);

      // The tailwind's time left, riding behind the plane's tail: clear of what the rings say.
      x = planeX - 140;
      f = planeY - 70;
      if (wind > 0 && fall === 0) {
        g.lineCap = 'round';
        g.lineWidth = 8;
        g.strokeStyle = 'rgba(10,16,44,0.55)';
        g.fillStyle = 'rgba(10,16,44,0.4)';
        g.beginPath(); g.arc(x, f, 30, 0, TAU); g.fill(); g.stroke();
        g.strokeStyle = '#aef2ff';
        g.beginPath(); g.arc(x, f, 30, -Math.PI / 2, -Math.PI / 2 + TAU * wind / WIND); g.stroke();
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = PS.font(30, 800);
        g.fillStyle = '#ffffff';
        g.fillText('x2', x, f + 1);
      }
      g.restore();

      drawTexts(g);
      if (redness > 0) {
        g.fillStyle = rgba([255, 80, 60], redness * 0.9);
        g.fillRect(0, 0, W, H);
      }
    }

    while (lineX < W + 500) addLine();
    return round;
  }

  // ---- the card ---------------------------------------------------------------------------------

  // A late afternoon: the plane following a line of rings over the mountains.
  function art(g, w, h, t) {
    var k = h / 450, vw = w / k, pal = skyAt(0.46), off = t * 70, i, x, y, px = vw * 0.3;
    g.save();
    g.scale(k, k);
    var sky = g.createLinearGradient(0, 0, 0, 450);
    sky.addColorStop(0, rgb(pal.top));
    sky.addColorStop(0.85, rgb(pal.low));
    sky.addColorStop(1, rgb(pal.low));
    g.fillStyle = sky;
    g.fillRect(0, 0, vw, 450);
    sun(g, vw * 0.78, 250, 46, 0.5);
    g.fillStyle = rgb(mix(pal.far, pal.low, 0.45));
    ridge(g, off * 0.08 + 200, 350, 170, peaks, 20, vw, 450);
    g.fillStyle = rgb(pal.far);
    ridge(g, off * 0.08 + 200, 370, 170, peaks, 20, vw, 450);
    g.fillStyle = rgba(pal.cloud, 0.85);
    for (i = Math.floor(off * 0.2 / 420) - 1; i * 420 - off * 0.2 < vw + 150; i++) {
      puff(g, i * 420 + hash(i) * 200 - off * 0.2, 70 + hash(i + 40) * 120, 0.8 + hash(i + 80) * 0.5);
    }
    g.fillStyle = rgb(pal.mid);
    ridge(g, off * 0.35, 440, 70, rolls, 40, vw, 450);
    g.fillStyle = rgb(mix(pal.mid, pal.near, 0.6));
    ridge(g, off * 0.7 + 400, 462, 40, rolls, 40, vw, 450);

    // Four rings come round and round; the plane's height is the line through them.
    var phase = (px + off * 1.3) / 260 * Math.PI / 2;
    var py = 215 + 72 * Math.sin(phase);
    var at = [];
    for (i = 0; i < 4; i++) {
      x = (((i * 260 - off * 1.3) % 1040) + 1040) % 1040 - 100;
      at.push([x, 215 + 72 * Math.sin(i * Math.PI / 2)]);
    }
    for (i = 0; i < 4; i++) ring(g, at[i][0], at[i][1], false, 0.86, 1, false);
    for (i = 0; i < 4; i++) {
      x = at[i][0] + 130;
      y = 215 + 72 * Math.sin((i + 0.5) * Math.PI / 2);
      if (x > px + 40) star(g, x, y, 20, 0.2 * Math.sin(t * 2 + i));
    }
    g.lineCap = 'round';
    for (i = 0; i < 7; i++) {
      g.strokeStyle = rgba([255, 255, 255], 0.55 - i * 0.075);
      g.lineWidth = 6 - i * 0.4;
      for (x = 0; x < 2; x++) {
        g.beginPath();
        g.moveTo(px - (x ? 70 : 28) - i * 22, 215 + 72 * Math.sin(phase - i * 22 / 260 * Math.PI / 2) + (x ? -34 : 30));
        g.lineTo(px - (x ? 70 : 28) - (i + 1) * 22, 215 + 72 * Math.sin(phase - (i + 1) * 22 / 260 * Math.PI / 2) + (x ? -34 : 30));
        g.stroke();
      }
    }
    plane(g, px, py, 0.42 * Math.cos(phase), t * 38);
    for (i = 0; i < 4; i++) ring(g, at[i][0], at[i][1], true, 0.86, 1, false);
    g.restore();
  }

  PS.registerGame({
    id: 'sky-glider',
    title: 'Sky Glider',
    blurb: 'Thread the rings, dodge the storms, fly into the night',
    controls: 'Tip the phone up and down to fly: thread the rings, keep clear of clouds and peaks',
    keys: 'The mouse flies the plane: up and down',
    art: art,
    duo: 'split',
    play: play
  });
})(typeof window !== 'undefined' ? window : globalThis);
