// Synthesised sound effects. Most browsers only allow audio after a key press or click on the
// page (some TV browsers allow it at once), so unlock() is tried as the page loads and again from
// every press, and everything is silent until one of those has worked.
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};

  function Sound() { this.ctx = null; }

  Sound.prototype.supported = function () { return !!(root.AudioContext || root.webkitAudioContext); };

  Sound.prototype.unlock = function () {
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return false;
    try {
      if (!this.ctx) this.ctx = new AC();
      if (this.ctx.state === 'running') return true;
      var resumed = this.ctx.resume && this.ctx.resume();
      if (resumed && resumed.catch) resumed.catch(function () {});
    } catch (e) {
      this.ctx = null;
      return false;
    }
    try {
      // Older WebKit starts only once a sound has been started from the press itself.
      var src = this.ctx.createBufferSource();
      src.buffer = this.ctx.createBuffer(1, 1, 22050);
      src.connect(this.ctx.destination);
      src.start(0);
    } catch (e) { /* resume() alone has to do */ }
    return true;
  };

  Sound.prototype.ready = function () { return !!this.ctx && this.ctx.state === 'running'; };

  Sound.prototype._tone = function (freq, dur, type, gain, delay, slideTo) {
    if (!this.ready()) return;
    var c = this.ctx, t = c.currentTime + (delay || 0);
    var osc = c.createOscillator(), amp = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    amp.gain.setValueAtTime(gain, t);
    amp.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(amp); amp.connect(c.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  };

  // For the arcade games: a note of `freq` Hz lasting `dur` seconds, of an oscillator `type`, at
  // `gain` (0..1), `delay` seconds from now, sliding to `slideTo` Hz if given.
  Sound.prototype.tone = function (freq, dur, type, gain, delay, slideTo) {
    this._tone(freq, dur, type || 'triangle', gain === undefined ? 0.3 : gain, delay, slideTo);
  };

  // ... and a burst of noise that dies away over `dur` seconds: a crash, an explosion.
  Sound.prototype.noise = function (dur, gain, delay) {
    if (!this.ready()) return;
    var c = this.ctx, t = c.currentTime + (delay || 0), n = Math.max(1, Math.floor(c.sampleRate * dur)), i;
    var buffer = c.createBuffer(1, n, c.sampleRate), data = buffer.getChannelData(0);
    for (i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = c.createBufferSource(), amp = c.createGain();
    src.buffer = buffer;
    amp.gain.setValueAtTime(gain === undefined ? 0.3 : gain, t);
    src.connect(amp); amp.connect(c.destination);
    src.start(t);
  };

  Sound.prototype.paddle = function (power) {
    this._tone(1250 + 500 * power, 0.07, 'triangle', 0.35 + 0.3 * power, 0, 700);
  };
  Sound.prototype.table = function () { this._tone(820, 0.05, 'sine', 0.4, 0, 520); };
  Sound.prototype.net = function () { this._tone(180, 0.16, 'sawtooth', 0.18, 0, 90); };
  Sound.prototype.point = function (won) {
    if (won) { this._tone(660, 0.12, 'triangle', 0.3); this._tone(990, 0.2, 'triangle', 0.3, 0.11); }
    else { this._tone(420, 0.14, 'triangle', 0.28); this._tone(290, 0.24, 'triangle', 0.28, 0.12); }
  };
  // Sound has just come on: say so, so that a press on the TV remote is heard to have worked.
  Sound.prototype.on = function () {
    this._tone(784, 0.14, 'triangle', 0.3); this._tone(1175, 0.24, 'triangle', 0.3, 0.12);
  };
  Sound.prototype.over = function (won) {
    var notes = won ? [523, 659, 784, 1047] : [392, 330, 262, 196];
    for (var i = 0; i < notes.length; i++) this._tone(notes[i], 0.22, 'triangle', 0.3, i * 0.16);
  };

  PS.Sound = Sound;
})(typeof window !== 'undefined' ? window : globalThis);
