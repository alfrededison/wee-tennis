// A stand-in for a canvas's 2D context, for drawing code run under node: it takes every call and
// every property, draws nothing, and counts the calls so a test can tell that something was drawn.
function stubContext() {
  const calls = {};
  const gradient = { addColorStop() {} };
  const own = {
    calls,
    measureText: (text) => ({ width: String(text).length * 10 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createPattern: () => ({}),
    getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    canvas: { width: 1600, height: 900 },
  };
  return new Proxy(own, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key !== 'string') return undefined;
      return (...args) => {
        calls[key] = (calls[key] || 0) + 1;
        for (const a of args) {
          if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${key}() was given ${a}`);
        }
      };
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
}

// A seeded Math.random (mulberry32), so a round plays out the same way every run.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// What a round's update() is given, for a pointer at field point (px, py).
function inputAt(px, py, more) {
  return Object.assign({
    x: px / 1600 * 2 - 1, y: 1 - py / 900 * 2, px, py, roll: 0, fire: false, pressed: false,
  }, more);
}

module.exports = { stubContext, rng, inputAt };
