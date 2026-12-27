// What a phone's browser knows of its motion, made into the samples the app sends (MotionSensors.kt):
//   { ts: ms, q: [x,y,z,w], g: [x,y,z] rad/s or null, a: [x,y,z] m/s^2 or null }
// q turns the phone's own axes (x right, y to the top edge, z out of the screen) into a z-up world.
//
// Browsers do not agree on everything, and what they are is no sure guide to what they do. Both of
// the things that differ show in the readings themselves, so that is where they are taken from:
//   - an iPhone gives accelerations the other way round. Gravity tells: a phone at rest is to report
//     9.81 upwards, and which way is up is known from how it is turned.
//   - which axis alpha, beta and gamma turn about. How the phone has turned meanwhile tells.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};
  var quat = PS.quat, v3 = PS.v3, DEG = Math.PI / 180;

  // deviceorientation's angles as a quaternion: a turn about z, then x, then y.
  PS.quatOfAngles = function (alpha, beta, gamma) {
    return quat.normalize(quat.mul(quat.fromAxisAngle([0, 0, 1], alpha * DEG),
      quat.mul(quat.fromAxisAngle([1, 0, 0], beta * DEG), quat.fromAxisAngle([0, 1, 0], gamma * DEG))));
  };

  // Where the top edge points in that world, or null when too steeply up or down to say. As headingOf()
  // in PaddleService.kt.
  PS.phoneHeading = function (q) {
    var x = 2 * (q[0] * q[1] - q[3] * q[2]), y = 1 - 2 * (q[0] * q[0] + q[2] * q[2]);
    return x * x + y * y < 0.25 ? null : Math.atan2(x, y);
  };

  // Knows when the phone was last swung or shaken: a hand that does that may touch the screen, and means
  // no button by it. The numbers are PaddleService.SwingGuard's, which says where they come from.
  var SWUNG_TURN = 3, SWUNG_PUSH = 8, SETTLES_MS = 200;

  function triple(o, a, b, c) {
    return o && typeof o[a] === 'number' && typeof o[b] === 'number' && typeof o[c] === 'number' ? [o[a], o[b], o[c]] : null;
  }

  PS.PhoneMotion = function (onSample) {
    var q = null, up = 1, before = null, beforeAt = 0, asXyz = 0, asZxy = 0, swungAt = -Infinity;

    this.latest = function () { return q; };
    this.swungSince = function (time) { return swungAt > time - SETTLES_MS; };

    this.onOrientation = function (e) {
      var angles = triple(e, 'alpha', 'beta', 'gamma');
      if (angles) q = PS.quatOfAngles(angles[0], angles[1], angles[2]);
    };

    // The samples go by this one: it comes steadily, where some browsers tell of a turn only when there was one.
    // `now` is in ms, by a clock that goes on over a reload of the page.
    this.onMotion = function (e, now) {
      if (!q) return;
      var a = triple(e.acceleration, 'x', 'y', 'z'), whole = triple(e.accelerationIncludingGravity, 'x', 'y', 'z');
      var r = triple(e.rotationRate, 'alpha', 'beta', 'gamma'), g = null;
      if (a && whole) {
        var pull = v3.dot(v3.sub(whole, a), quat.rotate(quat.conj(q), [0, 0, 1]));
        if (Math.abs(pull) > 5) up = pull > 0 ? 1 : -1;
      }
      if (a) a = v3.scale(a, up);
      if (r) {
        var zxy = [r[1], r[2], r[0]], dt = (now - beforeAt) / 1000;
        if (before && dt > 0 && dt < 0.1) {
          var d = quat.mul(quat.conj(before), q), s = d[3] < 0 ? -1 : 1;
          var turned = [d[0] * s, d[1] * s, d[2] * s];
          asXyz = asXyz * 0.995 + v3.dot(turned, r);
          asZxy = asZxy * 0.995 + v3.dot(turned, zxy);
        }
        g = v3.scale(asZxy > asXyz + 0.5 ? zxy : r, DEG);
      }
      before = q;
      beforeAt = now;
      if ((g && v3.len(g) > SWUNG_TURN) || (a && v3.len(a) > SWUNG_PUSH)) swungAt = now;
      onSample({ ts: now, q: q, g: g, a: a });
    };
  };

  // A sample as it is sent: `heading` is where the phone pointed at the last Recenter, null before it.
  PS.motionText = function (s, heading) {
    function list(v, digits) { return '[' + v.map(function (n) { return isFinite(n) ? +n.toFixed(digits) : 0; }).join(',') + ']'; }
    return '{"t":"m","ts":' + s.ts.toFixed(1) + ',"q":' + list(s.q, 5) + (s.g ? ',"g":' + list(s.g, 3) : '') +
      (s.a ? ',"a":' + list(s.a, 3) : '') + (heading === null ? '' : ',"y":' + heading.toFixed(5)) + '}';
  };
})(typeof window !== 'undefined' ? window : globalThis);
