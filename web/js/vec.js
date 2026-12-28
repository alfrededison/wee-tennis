// Small vector and quaternion helpers. Vectors are [x, y, z]; quaternions are [x, y, z, w].
// Written in ES5 on purpose: smart-TV browsers are often years behind.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};

  PS.clamp = function (x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); };
  PS.lerp = function (a, b, t) { return a + (b - a) * t; };

  var v3 = PS.v3 = {
    add: function (a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; },
    sub: function (a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; },
    scale: function (a, s) { return [a[0] * s, a[1] * s, a[2] * s]; },
    dot: function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; },
    cross: function (a, b) {
      return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    },
    len: function (a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); },
    lerp: function (a, b, t) {
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
  };

  var quat = PS.quat = {
    identity: function () { return [0, 0, 0, 1]; },
    // Hamilton product: rotating by mul(a, b) applies b first, then a.
    mul: function (a, b) {
      return [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
      ];
    },
    conj: function (q) { return [-q[0], -q[1], -q[2], q[3]]; },
    normalize: function (q) {
      var n = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
      return n > 0 ? [q[0] / n, q[1] / n, q[2] / n, q[3] / n] : [0, 0, 0, 1];
    },
    fromAxisAngle: function (axis, angle) {
      var s = Math.sin(angle / 2);
      return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
    },
    rotate: function (q, v) {
      var u = [q[0], q[1], q[2]];
      var t = v3.scale(v3.cross(u, v), 2);
      return v3.add(v3.add(v, v3.scale(t, q[3])), v3.cross(u, t));
    }
  };

  // Where a paddle with face normal n (either side) sends a ball it meets: `yaw` is the face's
  // angle to the right of straight down the table and `elev` its tilt upward, in radians. A
  // blade met nearly edge-on has no say: the ball then goes straight, however the edge is turned.
  PS.aimOf = function (n) {
    if (n[2] > 0) n = [-n[0], -n[1], -n[2]];
    var square = PS.clamp((-n[2] - 0.25) / 0.45, 0, 1);       // 0 edge-on .. 1 facing the table
    return { yaw: Math.atan2(n[0], -n[2]) * square, elev: Math.asin(PS.clamp(n[1], -1, 1)) * square };
  };

  // Paddle pose for inputs that have no real orientation (keyboard, auto-play): blade up, face
  // turned `yaw` to the right and tilted `elev` upward.
  PS.poseFromAim = function (yaw, elev) {
    return quat.mul(quat.fromAxisAngle([0, 1, 0], -yaw), quat.fromAxisAngle([1, 0, 0], elev));
  };
})(typeof window !== 'undefined' ? window : globalThis);
