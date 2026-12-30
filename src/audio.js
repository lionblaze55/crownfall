'use strict';
// All sound and music. There are no audio files: every effect is a recipe in R that computes its samples
// once, on first use, and is then played as an ordinary buffer.
//
// To change a sound, edit its recipe in R. To change which sound a unit uses, edit SFX, SHOT, HIT or SPELL
// further down; events() turns what happened in the simulation into calls to play().
const Sound = (() => {
  let ac = null,
    master,
    sfxBus,
    musBus,
    ambBus,
    verb,
    verbSend,
    on = true,
    musicOn = true,
    vol = 0.3; // until the saved setting is applied
  const SR = 24000,
    bank = {},
    last = {},
    live = {};
  let voices = 0;

  // ---------- tiny DSP kit (all offline, into Float32Arrays)
  let seed = 1234567;
  // Random number in -1..1. Seeded per sound, so each one comes out the same every time.
  const rnd = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) / 4294967296) * 2 - 1;
  };
  // Seconds to samples.
  const N = s => Math.max(1, Math.round(s * SR));
  // Filter: 'lp' low-pass, 'hp' high-pass, 'bp' band-pass.
  function biquad(type, x, f, q, fEnd) {
    // RBJ biquad with optional linear cutoff sweep; recomputes coefficients every 16 samples
    const y = new Float32Array(x.length);
    let x1 = 0,
      x2 = 0,
      y1 = 0,
      y2 = 0,
      b0,
      b1,
      b2,
      a1,
      a2;
    const coef = fc => {
      const w = (2 * Math.PI * Math.min(fc, SR * 0.45)) / SR,
        cs = Math.cos(w),
        al = Math.sin(w) / (2 * q);
      let B0, B1, B2;
      const A0 = 1 + al;
      if (type === 'lp') {
        B0 = (1 - cs) / 2;
        B1 = 1 - cs;
        B2 = (1 - cs) / 2;
      } else if (type === 'hp') {
        B0 = (1 + cs) / 2;
        B1 = -(1 + cs);
        B2 = (1 + cs) / 2;
      } else {
        B0 = al;
        B1 = 0;
        B2 = -al;
      }
      b0 = B0 / A0;
      b1 = B1 / A0;
      b2 = B2 / A0;
      a1 = (-2 * cs) / A0;
      a2 = (1 - al) / A0;
    };
    for (let i = 0; i < x.length; i++) {
      if (i % 16 === 0) coef(fEnd ? f + (fEnd - f) * (i / x.length) : f);
      const o = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x[i];
      y2 = y1;
      y1 = o;
      y[i] = o;
    }
    return y;
  }
  // Attack and decay envelope, in seconds.
  function env(n, a, d, sus) {
    const e = new Float32Array(n),
      na = Math.max(1, N(a));
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      e[i] = i < na ? i / na : (sus || 0) + (1 - (sus || 0)) * Math.exp(-(t - a) / Math.max(0.001, d));
    }
    return e;
  }
  // Oscillator that glides from f0 to f1: 'sin', 'tri', 'saw' or 'sq'.
  function osc(type, n, f0, f1, opts) {
    opts = opts || {};
    const o = new Float32Array(n);
    let ph = opts.ph || 0;
    const vib = opts.vib || 0,
      vr = opts.vr || 6;
    for (let i = 0; i < n; i++) {
      const k = i / n,
        f = (f1 ? f0 * Math.pow(f1 / f0, k) : f0) * (1 + vib * Math.sin((2 * Math.PI * vr * i) / SR));
      ph += f / SR;
      ph -= Math.floor(ph);
      o[i] =
        type === 'sin'
          ? Math.sin(2 * Math.PI * ph)
          : type === 'saw'
            ? 2 * ph - 1
            : type === 'sq'
              ? ph < (opts.pw || 0.5)
                ? 1
                : -1
              : 1 - 4 * Math.abs(ph - 0.5);
    }
    return o;
  }
  // White noise.
  function noise(n) {
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) o[i] = rnd();
    return o;
  }
  // Multiplies two signals.
  const mul = (a, b) => {
    for (let i = 0; i < a.length; i++) a[i] *= b[i];
    return a;
  };
  // Changes the volume of a signal.
  const gain = (a, g) => {
    for (let i = 0; i < a.length; i++) a[i] *= g;
    return a;
  };
  // Adds x into out, starting `at` seconds in.
  function mixInto(out, x, at, g) {
    const o = Math.round(at * SR);
    for (let i = 0; i < x.length && o + i < out.length; i++) if (o + i >= 0) out[o + i] += x[i] * (g === undefined ? 1 : g);
    return out;
  }
  // layered building blocks
  const T = (type, dur, f0, f1, a, d, opts) => mul(osc(type, N(dur), f0, f1, opts), env(N(dur), a, d, opts && opts.sus));
  // Shaped, filtered noise.
  function Nz(dur, a, d, filt) {
    let x = mul(noise(N(dur)), env(N(dur), a, d));
    if (filt) for (const f of filt) x = biquad(f[0], x, f[1], f[2] || 0.8, f[3]);
    return x;
  }
  // formant voice: a sawtooth glottal source through two vowel formants
  const VOW = { a: [800, 1200], e: [500, 1800], o: [450, 850], u: [350, 700], i: [320, 2300] };
  // A short voice: a buzzy tone through vowel-shaped filters. Used for shouts, grunts and squeaks.
  function voice(dur, f0, f1, vow, opts) {
    opts = opts || {};
    const n = N(dur);
    const src = osc('saw', n, f0, f1, { vib: opts.vib || 0.02, vr: opts.vr || 7 });
    const v = VOW[vow] || VOW.a,
      k = opts.form || 1;
    const a = biquad('bp', src, v[0] * k, 5),
      b = biquad('bp', src, v[1] * k, 7);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) y[i] = a[i] * 1.0 + b[i] * 0.55;
    const br = opts.breath ? biquad('bp', noise(n), v[1] * k, 2) : null;
    if (br) for (let i = 0; i < n; i++) y[i] += br[i] * opts.breath;
    return mul(y, env(n, opts.a || 0.02, opts.d || dur * 0.45, opts.sus || 0.3));
  }
  // Evens out the volume and fades the ends so nothing clicks.
  function finish(x, peak) {
    let m = 0;
    for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
    const g = m > 0 ? (peak || 0.9) / m : 1,
      fo = Math.min(x.length, N(0.01));
    for (let i = 0; i < x.length; i++) x[i] *= g * (i > x.length - fo ? (x.length - i) / fo : 1);
    return x;
  }
  // Empty buffer.
  const buf = dur => new Float32Array(N(dur));

  // ---------- recipes (name -> Float32Array). Each one is a small layered patch.
  const R = {
    // UI
    click: () => finish(mixInto(T('tri', 0.06, 1400, 900, 0.002, 0.02), T('sin', 0.04, 2600, 2200, 0.001, 0.01), 0, 0.3), 0.5),
    card: () => finish(mixInto(Nz(0.07, 0.002, 0.03, [['bp', 2400, 1.2]]), T('tri', 0.06, 700, 1000, 0.003, 0.03), 0, 0.6), 0.5),
    error: () =>
      finish(mixInto(T('sq', 0.18, 180, 150, 0.004, 0.08, { pw: 0.3 }), T('sq', 0.18, 120, 100, 0.004, 0.08), 0, 0.5), 0.4),
    tick: () => finish(T('sin', 0.05, 1500, 1500, 0.001, 0.015), 0.4),
    pop: () => finish(T('sin', 0.12, 300, 1100, 0.002, 0.05), 0.7),
    deploy: () => {
      const o = buf(0.35);
      mixInto(o, Nz(0.25, 0.005, 0.07, [['bp', 700, 1.1, 2600]]), 0, 0.6);
      mixInto(o, T('sin', 0.3, 170, 55, 0.003, 0.09), 0.05, 1);
      return finish(o, 0.8);
    },
    land: () => finish(mixInto(T('sin', 0.18, 140, 50, 0.002, 0.05), Nz(0.12, 0.002, 0.04, [['lp', 900, 0.7]]), 0, 0.6), 0.6),
    stomp: () => finish(mixInto(T('sin', 0.3, 90, 35, 0.002, 0.09), Nz(0.2, 0.003, 0.05, [['lp', 500, 0.7]]), 0, 0.7), 0.8),
    build: () => {
      const o = buf(0.45);
      for (let i = 0; i < 3; i++) {
        mixInto(o, Nz(0.08, 0.001, 0.025, [['bp', 1400 - i * 200, 2]]), i * 0.11, 0.8);
        mixInto(o, T('tri', 0.1, 240 - i * 30, 160, 0.002, 0.03), i * 0.11, 0.5);
      }
      return finish(o, 0.7);
    },
    // melee
    slash: () => {
      const o = buf(0.3);
      mixInto(o, Nz(0.16, 0.01, 0.05, [['bp', 1800, 1.4, 5200]]), 0, 0.7);
      mixInto(o, T('sq', 0.18, 2350, 2100, 0.001, 0.05, { pw: 0.2 }), 0.07, 0.12);
      mixInto(o, T('sin', 0.22, 3100, 3000, 0.001, 0.07), 0.07, 0.25);
      return finish(o, 0.75);
    },
    heavyslash: () => {
      const o = buf(0.45);
      mixInto(o, Nz(0.25, 0.02, 0.08, [['bp', 900, 1.2, 3000]]), 0, 0.8);
      mixInto(o, T('sin', 0.3, 120, 45, 0.002, 0.08), 0.12, 1);
      mixInto(o, Nz(0.15, 0.002, 0.05, [['lp', 1200, 0.8]]), 0.12, 0.6);
      mixInto(o, T('sq', 0.25, 1700, 1500, 0.001, 0.07, { pw: 0.2 }), 0.12, 0.1);
      return finish(o, 0.9);
    },
    axe: () => {
      const o = buf(0.35);
      mixInto(o, Nz(0.15, 0.015, 0.05, [['bp', 1200, 1.3, 2800]]), 0, 0.6);
      mixInto(o, T('sin', 0.18, 200, 70, 0.002, 0.05), 0.09, 0.9);
      mixInto(o, Nz(0.1, 0.001, 0.03, [['bp', 600, 1.5]]), 0.09, 0.8);
      return finish(o, 0.85);
    },
    stab: () =>
      finish(mixInto(Nz(0.08, 0.004, 0.025, [['hp', 2500, 0.8]]), T('tri', 0.07, 900, 500, 0.002, 0.02), 0.02, 0.4), 0.6),
    punch: () => finish(mixInto(T('sin', 0.22, 130, 45, 0.002, 0.07), Nz(0.1, 0.002, 0.03, [['lp', 900, 0.8]]), 0, 0.8), 0.95),
    lance: () => {
      const o = buf(0.35);
      mixInto(o, Nz(0.1, 0.02, 0.04, [['bp', 2000, 1.5]]), 0, 0.5);
      mixInto(o, T('sin', 0.25, 160, 55, 0.002, 0.08), 0.06, 1);
      mixInto(o, T('sq', 0.2, 1900, 1700, 0.001, 0.05, { pw: 0.25 }), 0.06, 0.1);
      return finish(o, 0.9);
    },
    tusk: () => finish(mixInto(T('sin', 0.22, 150, 60, 0.002, 0.07), Nz(0.12, 0.002, 0.04, [['bp', 500, 1.2]]), 0, 0.8), 0.9),
    bite: () =>
      finish(mixInto(Nz(0.06, 0.002, 0.02, [['bp', 3200, 3]]), T('sq', 0.05, 1600, 900, 0.001, 0.02, { pw: 0.3 }), 0, 0.15), 0.5),
    claw: () => {
      const o = buf(0.3);
      for (let i = 0; i < 3; i++) mixInto(o, Nz(0.07, 0.003, 0.025, [['bp', 2600 - i * 300, 3]]), i * 0.045, 0.7);
      mixInto(o, T('sin', 0.15, 180, 80, 0.002, 0.04), 0.1, 0.7);
      return finish(o, 0.75);
    },
    boneclack: () => {
      const o = buf(0.2);
      for (let i = 0; i < 3; i++) mixInto(o, T('sq', 0.03, 900 + i * 230, 700, 0.001, 0.01, { pw: 0.15 }), i * 0.035, 0.6);
      mixInto(o, Nz(0.05, 0.001, 0.015, [['bp', 2200, 4]]), 0, 0.7);
      return finish(o, 0.55);
    },
    ramhit: () => {
      const o = buf(0.8);
      mixInto(o, T('sin', 0.5, 90, 35, 0.002, 0.14), 0, 1);
      mixInto(o, Nz(0.4, 0.002, 0.12, [['lp', 1600, 0.7, 300]]), 0, 0.9);
      for (let i = 0; i < 5; i++) mixInto(o, Nz(0.06, 0.001, 0.02, [['bp', 700 + i * 260, 3]]), 0.08 + i * 0.05, 0.5);
      return finish(o, 0.95);
    },
    // ranged
    bow: () => {
      const o = buf(0.3);
      mixInto(o, T('tri', 0.12, 330, 260, 0.001, 0.04), 0, 0.6);
      mixInto(o, Nz(0.18, 0.02, 0.05, [['bp', 2400, 2, 900]]), 0.02, 0.6);
      return finish(o, 0.55);
    },
    spearthrow: () =>
      finish(mixInto(Nz(0.22, 0.03, 0.06, [['bp', 600, 1.5, 2400]]), T('tri', 0.06, 400, 200, 0.002, 0.02), 0, 0.3), 0.55),
    musket: () => {
      const o = buf(0.7);
      mixInto(o, Nz(0.06, 0.0005, 0.012, [['hp', 1500, 0.7]]), 0, 1);
      mixInto(o, Nz(0.5, 0.001, 0.14, [['lp', 2600, 0.7, 300]]), 0, 0.7);
      mixInto(o, T('sin', 0.2, 180, 50, 0.001, 0.05), 0, 0.7);
      return finish(o, 0.85);
    },
    cannon: () => {
      const o = buf(0.9);
      mixInto(o, T('sin', 0.6, 110, 32, 0.002, 0.16), 0, 1);
      mixInto(o, Nz(0.6, 0.001, 0.15, [['lp', 1800, 0.7, 150]]), 0, 0.9);
      mixInto(o, Nz(0.05, 0.0005, 0.01, [['hp', 1000, 0.7]]), 0, 0.5);
      return finish(o, 0.95);
    },
    mortar: () => {
      const o = buf(1.0);
      mixInto(o, T('sin', 0.4, 80, 40, 0.002, 0.1), 0, 1);
      mixInto(o, Nz(0.3, 0.002, 0.08, [['lp', 900, 0.7]]), 0, 0.7);
      mixInto(o, T('sin', 0.6, 1800, 900, 0.1, 0.5, { sus: 0.4 }), 0.25, 0.12);
      return finish(o, 0.9);
    },
    fireorb: () => {
      const o = buf(0.5);
      mixInto(o, Nz(0.4, 0.03, 0.12, [['bp', 500, 0.9, 1400]]), 0, 1);
      mixInto(o, T('saw', 0.25, 160, 90, 0.02, 0.08), 0, 0.15);
      return finish(o, 0.6);
    },
    breath: () =>
      finish(mixInto(Nz(0.45, 0.04, 0.14, [['bp', 700, 0.7, 300]]), Nz(0.3, 0.02, 0.1, [['hp', 3000, 0.7]]), 0, 0.3), 0.6),
    hexcast: () => {
      const o = buf(0.55);
      for (let i = 0; i < 5; i++) mixInto(o, T('sin', 0.3, 700 + i * 180, 1400 + i * 260, 0.01, 0.1), i * 0.04, 0.3);
      mixInto(o, Nz(0.3, 0.02, 0.1, [['bp', 3000, 2]]), 0, 0.3);
      return finish(o, 0.55);
    },
    fuse: () => finish(mixInto(Nz(0.3, 0.01, 0.12, [['hp', 4000, 0.7]]), T('tri', 0.1, 500, 300, 0.002, 0.03), 0, 0.4), 0.45),
    // impacts
    thunk: () => finish(mixInto(Nz(0.06, 0.001, 0.02, [['bp', 900, 1.5]]), T('sin', 0.08, 260, 120, 0.001, 0.02), 0, 0.7), 0.5),
    ping: () => finish(mixInto(T('sin', 0.2, 2900, 2700, 0.001, 0.05), Nz(0.04, 0.001, 0.01, [['hp', 3000, 0.7]]), 0, 0.5), 0.4),
    boom_s: () => {
      const o = buf(0.6);
      mixInto(o, T('sin', 0.4, 140, 45, 0.002, 0.1), 0, 0.8);
      mixInto(o, Nz(0.45, 0.001, 0.11, [['lp', 2000, 0.7, 200]]), 0, 0.9);
      return finish(o, 0.8);
    },
    boom_m: () => {
      const o = buf(1.1);
      mixInto(o, T('sin', 0.7, 100, 30, 0.002, 0.2), 0, 1);
      mixInto(o, Nz(0.9, 0.001, 0.2, [['lp', 2400, 0.7, 120]]), 0, 1);
      mixInto(o, Nz(0.25, 0.001, 0.05, [['bp', 1500, 1]]), 0.03, 0.4);
      return finish(o, 0.95);
    },
    boom_l: () => {
      const o = buf(1.6);
      mixInto(o, T('sin', 1.1, 80, 24, 0.002, 0.32), 0, 1);
      mixInto(o, Nz(1.3, 0.001, 0.3, [['lp', 2600, 0.7, 90]]), 0, 1);
      for (let i = 0; i < 6; i++) mixInto(o, Nz(0.08, 0.001, 0.03, [['bp', 800 + i * 300, 2]]), 0.2 + i * 0.09, 0.3);
      return finish(o, 1.0);
    },
    firehit: () =>
      finish(mixInto(Nz(0.4, 0.005, 0.11, [['bp', 800, 0.8, 300]]), T('sin', 0.2, 160, 60, 0.002, 0.05), 0, 0.5), 0.6),
    hexhit: () => {
      const o = buf(0.4);
      for (let i = 0; i < 4; i++) mixInto(o, T('sin', 0.2, 1900 - i * 220, 900, 0.002, 0.05), i * 0.03, 0.4);
      mixInto(o, T('sin', 0.25, 220, 90, 0.002, 0.07), 0, 0.5);
      return finish(o, 0.55);
    },
    iceburst: () => {
      const o = buf(0.7);
      for (let i = 0; i < 9; i++) mixInto(o, T('sin', 0.25, 2200 + (i % 4) * 400, 2600 + i * 90, 0.002, 0.07), i * 0.03, 0.25);
      mixInto(o, Nz(0.35, 0.002, 0.09, [['hp', 4500, 0.7]]), 0, 0.6);
      mixInto(o, T('sin', 0.2, 300, 120, 0.002, 0.05), 0, 0.5);
      return finish(o, 0.7);
    },
    woodbreak: () => {
      const o = buf(0.6);
      for (let i = 0; i < 6; i++) mixInto(o, Nz(0.09, 0.001, 0.03, [['bp', 500 + ((i * 137) % 900), 2.5]]), i * 0.05, 0.8);
      mixInto(o, T('sin', 0.3, 120, 50, 0.002, 0.08), 0, 0.6);
      return finish(o, 0.75);
    },
    // spells
    whoosh: () => finish(Nz(0.45, 0.12, 0.12, [['bp', 300, 1.1, 2200]]), 0.55),
    whoosh_fire: () => {
      const o = buf(0.7);
      mixInto(o, Nz(0.6, 0.15, 0.16, [['bp', 300, 0.9, 1500]]), 0, 1);
      mixInto(o, Nz(0.5, 0.1, 0.15, [['hp', 2500, 0.7]]), 0, 0.25);
      return finish(o, 0.65);
    },
    volley: () => {
      const o = buf(1.2);
      for (let i = 0; i < 9; i++) mixInto(o, Nz(0.3, 0.05, 0.08, [['bp', 2600 - i * 90, 2.5, 1200]]), i * 0.035, 0.35);
      for (let i = 0; i < 10; i++)
        mixInto(o, Nz(0.05, 0.001, 0.015, [['bp', 900 + ((i * 211) % 700), 1.6]]), 0.45 + i * 0.05 + (i % 3) * 0.013, 0.5);
      return finish(o, 0.75);
    },
    zap: () => {
      const o = buf(0.6);
      const x = noise(N(0.5));
      for (let i = 0; i < x.length; i++) x[i] = Math.sign(x[i]) * (Math.random() < 0.08 ? 1 : 0.15);
      mixInto(o, mul(biquad('hp', x, 1200, 0.7), env(x.length, 0.002, 0.12)), 0, 0.8);
      for (let i = 0; i < 4; i++) mixInto(o, T('saw', 0.08, 1400 - i * 250, 300, 0.001, 0.025), i * 0.03, 0.25);
      mixInto(o, T('sin', 0.3, 110, 50, 0.002, 0.08), 0, 0.6);
      return finish(o, 0.8);
    },
    freeze: () => {
      const o = buf(1.2);
      for (let i = 0; i < 12; i++) mixInto(o, T('sin', 0.5, 1800 + (i % 5) * 330, 2600 + i * 60, 0.01, 0.16), i * 0.045, 0.2);
      mixInto(o, Nz(0.9, 0.05, 0.25, [['hp', 5000, 0.7]]), 0, 0.4);
      mixInto(o, T('sin', 0.6, 220, 150, 0.05, 0.2), 0, 0.25);
      return finish(o, 0.7);
    },
    rocket_launch: () => {
      const o = buf(0.9);
      mixInto(o, Nz(0.8, 0.05, 0.3, [['bp', 400, 0.9, 2000]]), 0, 1);
      mixInto(o, T('saw', 0.7, 90, 260, 0.05, 0.3, { sus: 0.2 }), 0, 0.12);
      return finish(o, 0.7);
    },
    whistle: () => finish(T('sin', 0.9, 1900, 700, 0.05, 0.5, { sus: 0.6, vib: 0.01 }), 0.35),
    blight: () => {
      const o = buf(1.1);
      for (let i = 0; i < 14; i++)
        mixInto(o, T('sin', 0.1, 200 + ((i * 97) % 400), 500 + ((i * 53) % 500), 0.005, 0.035), i * 0.07 + (i % 3) * 0.02, 0.35);
      mixInto(o, Nz(1.0, 0.1, 0.3, [['bp', 900, 0.7]]), 0, 0.35);
      return finish(o, 0.55);
    },
    // war drums: four hits, the last two close together
    wardrums: () => {
      const o = buf(1.5);
      [0, 0.32, 0.64, 0.8].forEach((t, i) => {
        mixInto(o, T('sin', 0.3, 150, 60, 0.002, 0.14), t, i === 3 ? 1 : 0.8);
        mixInto(o, Nz(0.09, 0.002, 0.04, [['lp', 900, 1]]), t, 0.5);
      });
      return finish(o, 0.8);
    },
    // a short hum for the Sunlance's beam
    beam: () => {
      const o = buf(0.3);
      mixInto(o, T('saw', 0.26, 420, 520, 0.02, 0.12, { sus: 0.5 }), 0, 0.25);
      mixInto(o, T('sin', 0.26, 1260, 1560, 0.02, 0.12, { sus: 0.5 }), 0, 0.2);
      return finish(o, 0.25);
    },
    // a soft bell for the Lantern Sister's healing
    chime: () => {
      const o = buf(0.9);
      [784, 1175].forEach((f, i) => mixInto(o, T('sin', 0.8, f, f, 0.005, 0.5), i * 0.06, 0.4));
      return finish(o, 0.35);
    },
    mend: () => {
      const o = buf(1.4);
      [523, 659, 784, 1047].forEach((f, i) => mixInto(o, T('sin', 1.0, f, f, 0.02, 0.4, { vib: 0.004 }), i * 0.07, 0.35));
      mixInto(o, Nz(0.8, 0.2, 0.3, [['bp', 4000, 2]]), 0, 0.12);
      return finish(o, 0.55);
    },
    summon: () => {
      const o = buf(0.8);
      mixInto(o, T('saw', 0.6, 80, 140, 0.05, 0.2), 0, 0.3);
      mixInto(o, Nz(0.5, 0.05, 0.15, [['lp', 600, 0.7]]), 0, 0.5);
      for (let i = 0; i < 3; i++) mixInto(o, T('sq', 0.03, 900 + i * 230, 700, 0.001, 0.01, { pw: 0.15 }), 0.3 + i * 0.05, 0.4);
      return finish(o, 0.6);
    },
    gen: () => {
      const o = buf(0.5);
      for (let i = 0; i < 3; i++) mixInto(o, T('sin', 0.08, 300 + i * 90, 600 + i * 120, 0.002, 0.03), i * 0.05, 0.5);
      mixInto(o, T('sin', 0.3, 1568, 1568, 0.002, 0.1), 0.15, 0.3);
      mixInto(o, T('sin', 0.3, 2093, 2093, 0.002, 0.1), 0.2, 0.25);
      return finish(o, 0.5);
    },
    thunder: () => {
      const o = buf(2.2);
      mixInto(o, Nz(0.08, 0.0005, 0.02, [['hp', 1200, 0.7]]), 0, 1);
      mixInto(o, Nz(2.0, 0.01, 0.5, [['lp', 800, 0.7, 60]]), 0.02, 1);
      mixInto(o, T('sin', 1.2, 70, 30, 0.02, 0.4), 0.02, 0.6);
      return finish(o, 0.95);
    },
    // deaths / creature sounds
    bones: () => {
      const o = buf(0.5);
      for (let i = 0; i < 7; i++)
        mixInto(o, T('sq', 0.035, 700 + ((i * 337) % 900), 500, 0.001, 0.012, { pw: 0.15 }), i * 0.04 + (i % 2) * 0.015, 0.5);
      return finish(o, 0.55);
    },
    rattle: () => {
      const o = buf(0.4);
      for (let i = 0; i < 8; i++)
        mixInto(o, T('sq', 0.025, 1100 + ((i * 211) % 700), 900, 0.001, 0.01, { pw: 0.12 }), i * 0.035, 0.5);
      return finish(o, 0.45);
    },
    crumble: () => {
      const o = buf(1.0);
      for (let i = 0; i < 10; i++) mixInto(o, Nz(0.12, 0.002, 0.04, [['bp', 300 + ((i * 173) % 900), 2]]), i * 0.07, 0.7);
      mixInto(o, T('sin', 0.5, 90, 35, 0.005, 0.15), 0, 0.7);
      return finish(o, 0.8);
    },
    poof: () => finish(Nz(0.3, 0.005, 0.08, [['bp', 1500, 0.8, 500]]), 0.5),
    squeak: () => finish(voice(0.18, 1100, 1600, 'i', { a: 0.005, d: 0.06, form: 1.4 }), 0.45),
    squeak_low: () => finish(voice(0.3, 520, 260, 'o', { a: 0.01, d: 0.12, form: 1.2 }), 0.55),
    flap: () => {
      const o = buf(0.45);
      for (let i = 0; i < 4; i++) mixInto(o, Nz(0.07, 0.01, 0.025, [['bp', 700, 1.2]]), i * 0.09, 0.7);
      return finish(o, 0.45);
    },
    stoneflap: () => {
      const o = buf(0.6);
      for (let i = 0; i < 3; i++) mixInto(o, Nz(0.12, 0.02, 0.04, [['bp', 400, 1]]), i * 0.15, 0.8);
      mixInto(o, voice(0.4, 110, 80, 'o', { a: 0.05, d: 0.15, breath: 0.4 }), 0.1, 0.5);
      return finish(o, 0.6);
    },
    roar_s: () => {
      const o = buf(0.7);
      mixInto(o, voice(0.6, 260, 180, 'a', { a: 0.04, d: 0.25, vib: 0.06, vr: 18, breath: 0.6 }), 0, 1);
      mixInto(o, Nz(0.5, 0.05, 0.2, [['bp', 1200, 0.8]]), 0, 0.3);
      return finish(o, 0.6);
    },
    boar: () => {
      const o = buf(0.6);
      for (let i = 0; i < 2; i++)
        mixInto(o, voice(0.16, 160, 120, 'o', { a: 0.01, d: 0.06, breath: 1.2, vib: 0.1, vr: 30 }), i * 0.17, 0.8);
      return finish(o, 0.6);
    },
    horse: () => {
      const o = buf(0.9);
      mixInto(o, voice(0.7, 520, 380, 'e', { a: 0.03, d: 0.3, vib: 0.08, vr: 14, breath: 0.4 }), 0, 0.9);
      for (let i = 0; i < 4; i++) mixInto(o, T('sin', 0.05, 300, 150, 0.001, 0.015), 0.35 + i * 0.09, 0.4);
      return finish(o, 0.55);
    },
    balloon: () => finish(mixInto(Nz(0.6, 0.1, 0.25, [['lp', 500, 0.8]]), T('sin', 0.5, 90, 110, 0.05, 0.2), 0, 0.3), 0.45),
    pop_big: () => finish(mixInto(T('sin', 0.3, 400, 80, 0.001, 0.07), Nz(0.3, 0.001, 0.07, [['lp', 3000, 0.7]]), 0, 0.8), 0.8),
    clank: () => {
      const o = buf(0.45);
      for (let i = 0; i < 3; i++) mixInto(o, T('sq', 0.12, 620 + i * 140, 580, 0.001, 0.04, { pw: 0.2 }), i * 0.09, 0.2);
      mixInto(o, T('sin', 0.25, 140, 60, 0.002, 0.07), 0, 0.6);
      return finish(o, 0.6);
    },
    clank_big: () => {
      const o = buf(0.8);
      for (let i = 0; i < 4; i++) mixInto(o, T('sq', 0.15, 420 + i * 90, 380, 0.001, 0.05, { pw: 0.2 }), i * 0.12, 0.18);
      mixInto(o, T('sin', 0.5, 80, 35, 0.002, 0.14), 0, 0.9);
      mixInto(o, voice(0.5, 80, 70, 'o', { a: 0.05, d: 0.2, breath: 0.5 }), 0.1, 0.5);
      return finish(o, 0.8);
    },
    clank_fall: () => {
      const o = buf(1.0);
      for (let i = 0; i < 6; i++) mixInto(o, T('sq', 0.1, 500 - i * 40, 420, 0.001, 0.035, { pw: 0.2 }), i * 0.08, 0.18);
      mixInto(o, T('sin', 0.5, 110, 40, 0.002, 0.14), 0.45, 0.8);
      return finish(o, 0.7);
    },
    tinkle: () => {
      const o = buf(0.5);
      [2093, 2637, 3136].forEach((f, i) => mixInto(o, T('sin', 0.3, f, f, 0.002, 0.1), i * 0.05, 0.35));
      return finish(o, 0.45);
    },
    cackle: () => {
      const o = buf(1.0);
      for (let i = 0; i < 5; i++)
        mixInto(o, voice(0.12, 420 - i * 22, 360 - i * 20, 'a', { a: 0.005, d: 0.05, form: 1.15, breath: 0.25 }), i * 0.13, 0.9);
      return finish(o, 0.55);
    },
    sizzle: () =>
      finish(mixInto(Nz(0.3, 0.003, 0.09, [['hp', 3500, 0.7]]), Nz(0.08, 0.001, 0.025, [['bp', 1100, 1.5]]), 0, 0.9), 0.45),
    hiss: () => {
      const o = buf(0.8);
      mixInto(o, Nz(0.7, 0.08, 0.25, [['bp', 5200, 1, 3000]]), 0, 0.8);
      mixInto(o, voice(0.4, 170, 120, 'e', { a: 0.05, d: 0.15, breath: 1.2, vib: 0.08, vr: 26 }), 0.1, 0.5);
      return finish(o, 0.5);
    },
    bite_big: () => {
      const o = buf(0.3);
      mixInto(o, T('sin', 0.16, 210, 70, 0.001, 0.045), 0, 0.9);
      mixInto(o, Nz(0.08, 0.001, 0.025, [['bp', 1500, 2]]), 0, 0.9);
      return finish(o, 0.6);
    },
    stonewalk: () => {
      const o = buf(0.8);
      for (let i = 0; i < 3; i++) {
        mixInto(o, T('sin', 0.2, 110, 45, 0.002, 0.06), i * 0.2, 0.8);
        mixInto(o, Nz(0.14, 0.002, 0.05, [['bp', 420 + i * 90, 1.6]]), i * 0.2, 0.7);
      }
      return finish(o, 0.6);
    },
    lavaspill: () => {
      const o = buf(1.1);
      for (let i = 0; i < 6; i++)
        mixInto(o, T('sin', 0.12, 150 + ((i * 71) % 130), 330 + ((i * 53) % 160), 0.004, 0.035), i * 0.11, 0.55);
      mixInto(o, Nz(1.0, 0.01, 0.3, [['bp', 500, 0.7, 2600]]), 0, 0.6);
      return finish(o, 0.65);
    },
    glass: () => {
      const o = buf(0.8);
      for (let i = 0; i < 9; i++)
        mixInto(o, T('sin', 0.18, 1700 + ((i * 617) % 2600), 1650 + ((i * 617) % 2600), 0.001, 0.045), i * 0.035, 0.28);
      mixInto(o, Nz(0.2, 0.001, 0.05, [['hp', 2600, 0.7]]), 0, 0.8);
      return finish(o, 0.6);
    },
    clubhit: () => {
      const o = buf(0.6);
      mixInto(o, T('sin', 0.35, 130, 38, 0.001, 0.1), 0, 1);
      mixInto(o, Nz(0.12, 0.001, 0.035, [['bp', 520, 1.4]]), 0, 1);
      return finish(o, 0.85);
    },
    screech: () => {
      const o = buf(0.8);
      mixInto(o, voice(0.55, 900, 640, 'i', { a: 0.02, d: 0.22, form: 1.4, vib: 0.05, vr: 16, breath: 0.4 }), 0, 0.9);
      mixInto(o, Nz(0.6, 0.05, 0.2, [['bp', 900, 0.8, 300]]), 0.08, 0.6);
      return finish(o, 0.5);
    },
    v_imp: () => {
      const o = buf(0.45);
      for (let i = 0; i < 4; i++)
        mixInto(o, voice(0.07, 760 - i * 60, 640 - i * 50, 'a', { a: 0.004, d: 0.025, form: 1.5, breath: 0.4 }), i * 0.08, 0.9);
      return finish(o, 0.42);
    },
    v_troll: () => {
      const o = buf(0.9);
      mixInto(o, voice(0.7, 74, 58, 'a', { a: 0.05, d: 0.3, breath: 0.7, vib: 0.08, vr: 22 }), 0, 1);
      return finish(o, 0.75);
    },
    v_batmother: () => {
      const o = buf(1.0);
      for (let i = 0; i < 3; i++)
        mixInto(o, voice(0.16, 300 - i * 24, 250 - i * 20, 'a', { a: 0.01, d: 0.07, form: 1.1, breath: 0.35 }), i * 0.17, 0.9);
      for (let i = 0; i < 4; i++) mixInto(o, Nz(0.07, 0.01, 0.025, [['bp', 700, 1.2]]), 0.35 + i * 0.09, 0.5);
      return finish(o, 0.5);
    },
    // little voice barks: deploy cues and death grunts
    v_hup: () => finish(voice(0.22, 190, 150, 'u', { a: 0.01, d: 0.08, breath: 0.2 }), 0.5),
    v_hey_f: () => finish(voice(0.22, 330, 380, 'e', { a: 0.01, d: 0.08, form: 1.15, breath: 0.15 }), 0.45),
    v_hya_f: () => finish(voice(0.3, 360, 300, 'a', { a: 0.01, d: 0.12, form: 1.15, breath: 0.2 }), 0.5),
    v_hm: () => finish(voice(0.3, 150, 140, 'u', { a: 0.03, d: 0.12, breath: 0.1 }), 0.45),
    v_gob: () => {
      const o = buf(0.4);
      for (let i = 0; i < 3; i++)
        mixInto(o, voice(0.09, 600 + i * 40, 520, 'e', { a: 0.004, d: 0.03, form: 1.5, breath: 0.2 }), i * 0.1, 0.9);
      return finish(o, 0.45);
    },
    v_giant: () => {
      const o = buf(0.6);
      mixInto(o, voice(0.5, 85, 70, 'o', { a: 0.04, d: 0.2, breath: 0.4 }), 0, 1);
      mixInto(o, T('sin', 0.3, 90, 40, 0.002, 0.08), 0.15, 0.6);
      return finish(o, 0.7);
    },
    v_brute: () => {
      const o = buf(0.5);
      for (let i = 0; i < 2; i++)
        mixInto(o, voice(0.18, 130 + i * 15, 110, 'a', { a: 0.01, d: 0.07, breath: 0.4 }), i * 0.19, 0.9);
      return finish(o, 0.6);
    },
    v_oof: () => finish(voice(0.2, 170, 110, 'u', { a: 0.005, d: 0.07, breath: 0.4 }), 0.45),
    v_oof_f: () => finish(voice(0.2, 300, 200, 'o', { a: 0.005, d: 0.07, form: 1.15, breath: 0.35 }), 0.4),
    v_squeak: () => finish(voice(0.15, 700, 1000, 'i', { a: 0.004, d: 0.05, form: 1.5 }), 0.4),
    v_groan: () => finish(voice(0.6, 95, 60, 'o', { a: 0.03, d: 0.25, breath: 0.5 }), 0.6),
    // story
    caw: () => {
      const o = buf(0.5);
      for (let i = 0; i < 2; i++)
        mixInto(o, voice(0.16, 520, 380, 'a', { a: 0.004, d: 0.06, form: 1.3, breath: 1.0, vib: 0.1, vr: 40 }), i * 0.2, 0.9);
      return finish(o, 0.4);
    },
    talk: () => {
      const o = buf(0.35);
      const v = ['a', 'e', 'o'];
      for (let i = 0; i < 3; i++) mixInto(o, voice(0.07, 220 + (i % 2) * 40, 210, v[i], { a: 0.004, d: 0.03 }), i * 0.08, 0.8);
      return finish(o, 0.3);
    },
    hollow: () => {
      const o = buf(1.2);
      mixInto(o, voice(1.0, 55, 45, 'o', { a: 0.1, d: 0.5, breath: 0.6, vib: 0.03, vr: 4 }), 0, 1);
      mixInto(o, T('sin', 1.0, 41, 40, 0.1, 0.5), 0, 0.5);
      return finish(o, 0.6);
    },
    chapter: () => {
      const o = buf(2.4);
      mixInto(o, T('sin', 2.2, 98, 97, 0.005, 0.8), 0, 0.7);
      mixInto(o, T('sin', 2.0, 196.5, 196, 0.005, 0.5), 0, 0.3);
      mixInto(o, T('sin', 1.6, 293, 293, 0.005, 0.4), 0.02, 0.2);
      [392, 494, 587, 784].forEach((f, i) => mixInto(o, T('tri', 1.2, f, f, 0.01, 0.4), 0.3 + i * 0.12, 0.12));
      return finish(o, 0.6);
    },
    // match events
    tower: () => {
      const o = buf(2.0);
      mixInto(o, T('sin', 1.2, 70, 25, 0.005, 0.35), 0, 1);
      mixInto(o, Nz(1.6, 0.005, 0.4, [['lp', 1600, 0.7, 70]]), 0, 1);
      for (let i = 0; i < 9; i++) mixInto(o, Nz(0.12, 0.002, 0.04, [['bp', 400 + ((i * 191) % 900), 2]]), 0.15 + i * 0.1, 0.5);
      return finish(o, 1.0);
    },
    crown: () => {
      const o = buf(1.2);
      [523, 659, 784, 1047].forEach((f, i) => {
        mixInto(o, T('tri', 0.5, f, f, 0.005, 0.18), i * 0.09, 0.4);
        mixInto(o, T('sin', 0.6, f * 2, f * 2, 0.005, 0.2), i * 0.09, 0.15);
      });
      return finish(o, 0.6);
    },
    horn: () => {
      const o = buf(1.0);
      mixInto(o, T('saw', 0.9, 196, 196, 0.08, 0.5, { sus: 0.5, vib: 0.006 }), 0, 0.5);
      mixInto(o, T('saw', 0.9, 294, 294, 0.1, 0.5, { sus: 0.5, vib: 0.006 }), 0.05, 0.35);
      return finish(biquad('lp', o, 1600, 0.8), 0.6);
    },
    x2: () => {
      const o = buf(1.0);
      [440, 554, 659, 880, 1109].forEach((f, i) => mixInto(o, T('saw', 0.25, f, f, 0.005, 0.08), i * 0.07, 0.25));
      mixInto(o, Nz(0.6, 0.2, 0.2, [['bp', 2000, 1]]), 0, 0.2);
      return finish(biquad('lp', o, 4000, 0.7), 0.55);
    },
    gong: () => {
      const o = buf(2.4);
      [110, 163, 247, 331].forEach((f, i) => mixInto(o, T('sin', 2.2, f, f * 0.995, 0.005, 0.7 - i * 0.1), 0, 0.4 - i * 0.07));
      mixInto(o, Nz(0.3, 0.001, 0.08, [['bp', 1500, 1]]), 0, 0.2);
      return finish(o, 0.7);
    },
    emote: () => finish(mixInto(T('sin', 0.1, 700, 1000, 0.003, 0.04), T('sin', 0.1, 1000, 1300, 0.003, 0.04), 0.08, 0.8), 0.45),
    charge: () => {
      const o = buf(0.8);
      for (let i = 0; i < 6; i++) mixInto(o, T('sin', 0.05, 200, 90, 0.001, 0.015), i * 0.11, 0.6);
      mixInto(o, T('saw', 0.6, 200, 420, 0.1, 0.2, { sus: 0.4 }), 0, 0.08);
      return finish(o, 0.55);
    },
    spawn: () => finish(Nz(0.25, 0.01, 0.08, [['lp', 600, 0.7]]), 0.4),
    // chests (see chest.js)
    latch: () => {
      const o = buf(0.4);
      mixInto(o, Nz(0.05, 0.001, 0.015, [['bp', 3200, 3]]), 0, 0.9);
      mixInto(o, T('sq', 0.09, 420, 300, 0.001, 0.02, { pw: 0.3 }), 0.02, 0.3);
      mixInto(o, Nz(0.06, 0.001, 0.02, [['bp', 1900, 3]]), 0.11, 0.8);
      mixInto(o, T('sin', 0.15, 190, 90, 0.002, 0.04), 0.11, 0.7);
      return finish(o, 0.6);
    },
    // rises a little; play it faster for each step up
    charge_up: () => {
      const o = buf(0.55);
      mixInto(o, T('tri', 0.4, 220, 440, 0.02, 0.14), 0, 0.6);
      mixInto(o, T('sin', 0.45, 440, 880, 0.02, 0.14), 0.03, 0.35);
      mixInto(o, Nz(0.4, 0.15, 0.1, [['bp', 900, 1.5, 3200]]), 0, 0.3);
      mixInto(o, T('sin', 0.2, 110, 60, 0.002, 0.07), 0, 0.8);
      return finish(o, 0.6);
    },
    chest_open: () => {
      const o = buf(1.6);
      mixInto(o, T('sin', 0.5, 130, 40, 0.002, 0.15), 0, 1);
      mixInto(o, Nz(0.9, 0.01, 0.25, [['bp', 600, 0.8, 5000]]), 0, 0.7);
      [392, 494, 587, 784, 988, 1175].forEach((f, i) => {
        mixInto(o, T('tri', 0.8, f, f, 0.005, 0.28), 0.05 + i * 0.035, 0.22);
        mixInto(o, T('sin', 0.9, f * 2, f * 2, 0.005, 0.3), 0.05 + i * 0.035, 0.1);
      });
      return finish(o, 0.75);
    },
    // a card turned over, one sound per tier
    reveal: () => finish(mixInto(T('tri', 0.25, 523, 523, 0.003, 0.09), T('sin', 0.25, 784, 784, 0.003, 0.08), 0.05, 0.6), 0.45),
    reveal2: () => {
      const o = buf(0.6);
      [523, 659, 784].forEach((f, i) => mixInto(o, T('tri', 0.35, f, f, 0.003, 0.12), i * 0.06, 0.5));
      return finish(o, 0.5);
    },
    reveal3: () => {
      const o = buf(1.1);
      [440, 554, 659, 880, 1109].forEach((f, i) => {
        mixInto(o, T('tri', 0.5, f, f, 0.003, 0.18), i * 0.055, 0.4);
        mixInto(o, T('sin', 0.6, f * 2, f * 2, 0.003, 0.2), i * 0.055, 0.18);
      });
      mixInto(o, Nz(0.5, 0.005, 0.15, [['bp', 5200, 2]]), 0.05, 0.2);
      return finish(o, 0.6);
    },
    reveal4: () => {
      const o = buf(1.9);
      mixInto(o, T('sin', 0.8, 98, 49, 0.003, 0.25), 0, 0.9);
      [311, 392, 466, 622, 784, 932, 1245].forEach((f, i) => {
        mixInto(o, T('saw', 0.6, f, f, 0.01, 0.22), i * 0.06, 0.12);
        mixInto(o, T('sin', 1.0, f * 2, f * 2, 0.005, 0.35), i * 0.06, 0.2);
      });
      mixInto(o, Nz(1.2, 0.02, 0.35, [['bp', 4200, 1.5, 9000]]), 0, 0.3);
      return finish(o, 0.7);
    },
    reveal5: () => {
      const o = buf(3.2);
      mixInto(o, T('sin', 1.4, 82, 41, 0.003, 0.45), 0, 1);
      mixInto(o, Nz(1.6, 0.005, 0.4, [['lp', 5000, 0.7, 400]]), 0, 0.5);
      // brass: three chords up to the home key
      [
        [262, 330, 392],
        [294, 370, 440],
        [392, 494, 587, 784],
      ].forEach((chord, i) =>
        chord.forEach(f => {
          mixInto(o, T('saw', i < 2 ? 0.3 : 1.6, f, f, 0.015, i < 2 ? 0.12 : 0.6, { sus: 0.4, vib: 0.004 }), i * 0.17, 0.14);
          mixInto(o, T('tri', i < 2 ? 0.3 : 1.6, f / 2, f / 2, 0.01, 0.4), i * 0.17, 0.16);
        }),
      );
      [1568, 1976, 2349, 3136].forEach((f, i) => mixInto(o, T('sin', 1.4, f, f, 0.004, 0.4), 0.42 + i * 0.09, 0.14));
      return finish(o, 0.85);
    },
    coins: () => {
      const o = buf(0.7);
      for (let i = 0; i < 5; i++) {
        const f = 2100 + ((i * 613) % 900);
        mixInto(o, T('sin', 0.22, f, f, 0.001, 0.05), i * 0.055, 0.5);
        mixInto(o, T('sin', 0.18, f * 1.51, f * 1.51, 0.001, 0.03), i * 0.055, 0.3);
      }
      return finish(o, 0.45);
    },
    win: () => {
      const o = buf(2.2);
      [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => {
        mixInto(o, T('tri', 0.5, f, f, 0.005, 0.2), i * 0.13, 0.4);
        mixInto(o, T('sin', 0.6, f / 2, f / 2, 0.005, 0.25), i * 0.13, 0.2);
      });
      return finish(o, 0.65);
    },
    lose: () => {
      const o = buf(2.2);
      [392, 349, 311, 262].forEach((f, i) => mixInto(o, T('tri', 0.6, f, f * 0.98, 0.01, 0.28), i * 0.24, 0.45));
      mixInto(o, T('sin', 1.4, 131, 130, 0.05, 0.6), 0.7, 0.3);
      return finish(o, 0.6);
    },
  };
  // aliases for older event names
  Object.assign(R, {
    sword: R.slash,
    heavy: R.heavyslash,
    shot: R.musket,
    boom: R.boom_m,
    smallboom: R.boom_s,
    fire: R.fireorb,
    arrows: R.volley,
    death: R.v_oof,
    wake: R.horn,
  });

  // The rendered buffer for a recipe, made the first time it's asked for.
  function get(name) {
    if (bank[name]) return bank[name];
    const f = R[name];
    if (!f || !ac) return null;
    seed = 1234567 + name.length * 7919;
    const d = f(),
      b = ac.createBuffer(1, d.length, SR);
    b.copyToChannel(d, 0);
    return (bank[name] = b);
  }
  // Reverb from a burst of fading noise.
  function mkReverb() {
    const len = Math.round(ac.sampleRate * 1.3),
      ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 200 ? i / 200 : 1);
    }
    const c = ac.createConvolver();
    c.buffer = ir;
    return c;
  }
  // Starts audio. Browsers only allow it after a tap, so ui.js calls this on the first touch.
  function init() {
    if (ac) {
      if (ac.state === 'suspended') ac.resume();
      return;
    }
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.18;
      master = ac.createGain();
      master.gain.value = vol;
      master.connect(comp);
      comp.connect(ac.destination);
      verb = mkReverb();
      const vg = ac.createGain();
      vg.gain.value = 0.55;
      verb.connect(vg);
      vg.connect(master);
      verbSend = ac.createGain();
      verbSend.gain.value = 1;
      verbSend.connect(verb);
      sfxBus = ac.createGain();
      sfxBus.gain.value = 0.85;
      sfxBus.connect(master);
      musBus = ac.createGain();
      musBus.gain.value = 0.3;
      musBus.connect(master);
      const mv = ac.createGain();
      mv.gain.value = 0.35;
      musBus.connect(mv);
      mv.connect(verbSend);
      ambBus = ac.createGain();
      ambBus.gain.value = 0;
      ambBus.connect(master);
      // warm the most common sounds in idle time so the first battle does not hitch
      const warm = ['click', 'card', 'deploy', 'slash', 'bow', 'thunk', 'boom_s', 'v_hup', 'v_gob', 'cannon', 'musket', 'pop'];
      let k = 0;
      const step = () => {
        if (k < warm.length) {
          get(warm[k++]);
          setTimeout(step, 30);
        }
      };
      setTimeout(step, 50);
    } catch (e) {
      ac = null;
    }
  }
  // play a bank sound. o: { v: volume, x: arena x (0..18) for stereo, rate: pitch, verb: reverb send, var: random pitch spread }
  function play(name, v, o) {
    if (!ac || !on) return;
    o = o || {};
    const now = ac.currentTime;
    if (last[name] && now - last[name] < (o.gap || 0.04)) return;
    if (voices > 46 || (live[name] || 0) > (o.max || 5)) return;
    const b = get(name);
    if (!b) return;
    last[name] = now;
    const s = ac.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = (o.rate || 1) * (1 + (Math.random() * 2 - 1) * (o.var === undefined ? 0.06 : o.var));
    const g = ac.createGain();
    g.gain.value = v === undefined ? 1 : v;
    let node = g;
    if (o.x !== undefined && ac.createStereoPanner) {
      const p = ac.createStereoPanner();
      p.pan.value = Math.max(-0.8, Math.min(0.8, ((o.x - 9) / 9) * 0.75 * (o.flip ? -1 : 1)));
      g.connect(p);
      node = p;
    }
    s.connect(g);
    node.connect(sfxBus);
    const vs = o.verb === undefined ? 0.18 : o.verb;
    if (vs > 0) {
      const sg = ac.createGain();
      sg.gain.value = vs;
      node.connect(sg);
      sg.connect(verbSend);
    }
    voices++;
    live[name] = (live[name] || 0) + 1;
    s.onended = () => {
      voices--;
      live[name]--;
    };
    s.start(now + 0.005);
  }

  // ---------- ambience: a looping bed per arena plus scheduled one-shots (birds, drips, crackles)
  const AMB = {
    meadow: ['wind', 'birds', 'river'],
    forest: ['wind', 'birds', 'river'],
    farm: ['wind', 'birds', 'river'],
    autumn: ['wind', 'birds', 'river'],
    royal: ['wind', 'birds', 'river'],
    cliffs: ['gust', 'river'],
    canyon: ['gust'],
    badlands: ['gust'],
    snow: ['gust'],
    boneyard: ['eerie', 'crows'],
    marsh: ['marsh', 'frogs'],
    ruins: ['marsh', 'drips'],
    desert: ['gust'],
    ice: ['gust'],
    stone: ['wind', 'crows'],
    lava: ['lava', 'crackle'],
    dusk: ['night', 'crickets'],
    forge: ['lava', 'crackle'],
    volcano: ['lava', 'crackle'],
    storm: ['rain', 'gust'],
    eclipse: ['eerie', 'night'],
  };
  const LOOP = {
    wind: () => gain(biquad('lp', noise(N(6)), 500, 0.5), 0.5),
    gust: () => {
      const x = biquad('bp', noise(N(6)), 600, 0.6);
      for (let i = 0; i < x.length; i++)
        x[i] *= 0.35 + 0.3 * Math.sin(((2 * Math.PI * i) / x.length) * 2) + 0.2 * Math.sin(((2 * Math.PI * i) / x.length) * 5);
      return x;
    },
    river: () => {
      const x = biquad('bp', noise(N(6)), 1400, 0.4);
      for (let i = 0; i < x.length; i++) x[i] *= 0.25 + 0.1 * Math.sin(i / 900) * Math.sin(i / 2300);
      return x;
    },
    rain: () => {
      const x = gain(biquad('hp', noise(N(6)), 2500, 0.5), 0.6);
      for (let k = 0; k < 220; k++)
        mixInto(x, T('sin', 0.02, 2400 + ((k * 977) % 3000), 1800, 0.001, 0.006), (k * 0.0271) % 6, 0.12);
      return x;
    },
    lava: () => {
      const x = gain(biquad('lp', noise(N(6)), 160, 0.7), 1.2);
      for (let k = 0; k < 40; k++) mixInto(x, Nz(0.04, 0.001, 0.01, [['bp', 900 + ((k * 331) % 1400), 2]]), (k * 0.149) % 6, 0.2);
      return x;
    },
    eerie: () => {
      const x = new Float32Array(N(6));
      const a = osc('sin', x.length, 55),
        b = osc('sin', x.length, 55.6),
        c = osc('sin', x.length, 82.7);
      for (let i = 0; i < x.length; i++) x[i] = (a[i] + b[i] * 0.8 + c[i] * 0.3) * 0.2;
      mixInto(x, gain(biquad('bp', noise(x.length), 400, 0.8), 0.25), 0, 1);
      return x;
    },
    marsh: () => gain(biquad('lp', noise(N(6)), 350, 0.6), 0.45),
    night: () => gain(biquad('lp', noise(N(6)), 280, 0.6), 0.35),
  };
  const ONE = {
    birds: () => {
      const o = buf(0.6);
      const f = 2400 + Math.random() * 1600,
        n = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) mixInto(o, T('sin', 0.09, f * (1 + i * 0.05), f * 1.3, 0.005, 0.03), i * 0.11, 0.4);
      return o;
    },
    crows: () => {
      const o = buf(0.6);
      for (let i = 0; i < 2; i++)
        mixInto(o, voice(0.15, 480, 360, 'a', { a: 0.004, d: 0.05, form: 1.3, breath: 1.0 }), i * 0.2, 0.3);
      return o;
    },
    frogs: () => {
      const o = buf(0.5);
      for (let i = 0; i < 3; i++) mixInto(o, voice(0.07, 140, 120, 'o', { a: 0.004, d: 0.025, vib: 0.2, vr: 60 }), i * 0.09, 0.5);
      return o;
    },
    crickets: () => {
      const o = buf(0.6);
      for (let i = 0; i < 6; i++) mixInto(o, T('sin', 0.03, 4200, 4200, 0.002, 0.01), i * 0.05, 0.15);
      return o;
    },
    drips: () => {
      const o = buf(0.3);
      mixInto(o, T('sin', 0.12, 1200 + Math.random() * 800, 2200, 0.001, 0.03), 0, 0.3);
      return o;
    },
    crackle: () => {
      const o = buf(0.4);
      for (let i = 0; i < 4; i++) mixInto(o, Nz(0.02, 0.001, 0.006, [['bp', 2000 + i * 500, 2]]), Math.random() * 0.3, 0.3);
      return o;
    },
  };
  let ambNodes = [],
    ambTimer = null,
    ambKey = null;
  // Starts an arena's background sound: a loop plus occasional birds, drips or crackles. AMB lists them.
  function ambience(theme) {
    if (!ac) {
      ambKey = theme;
      return;
    }
    if (ambKey === theme && ambNodes.length) return;
    stopAmb();
    ambKey = theme;
    if (!theme) return;
    const kinds = AMB[theme] || AMB.meadow;
    for (const k of kinds) {
      if (LOOP[k]) {
        const key = 'amb_' + k;
        if (!bank[key]) {
          seed = 99 + k.length;
          const d = LOOP[k]();
          const fo = N(0.4);
          for (let i = 0; i < fo; i++) {
            const t = i / fo;
            const a = d[i],
              b = d[d.length - fo + i];
            d[i] = a * t + b * (1 - t);
          }
          const bb = ac.createBuffer(1, d.length - fo, SR);
          bb.copyToChannel(d.subarray(0, d.length - fo), 0);
          bank[key] = bb;
        }
        const s = ac.createBufferSource();
        s.buffer = bank[key];
        s.loop = true;
        const g = ac.createGain();
        g.gain.value = k === 'river' ? 0.5 : 0.8;
        s.connect(g);
        g.connect(ambBus);
        s.start();
        ambNodes.push(s);
      }
    }
    const shots = kinds.filter(k => ONE[k]);
    if (shots.length)
      ambTimer = setInterval(() => {
        if (!ac || document.hidden || Math.random() > 0.35) return;
        const k = shots[Math.floor(Math.random() * shots.length)],
          d = ONE[k](),
          b = ac.createBuffer(1, d.length, SR);
        b.copyToChannel(finish(d, 0.5), 0);
        const s = ac.createBufferSource();
        s.buffer = b;
        s.playbackRate.value = 0.9 + Math.random() * 0.2;
        const g = ac.createGain();
        g.gain.value = 0.25 + Math.random() * 0.2;
        let node = g;
        if (ac.createStereoPanner) {
          const p = ac.createStereoPanner();
          p.pan.value = Math.random() * 1.6 - 0.8;
          g.connect(p);
          node = p;
        }
        s.connect(g);
        node.connect(ambBus);
        const sg = ac.createGain();
        sg.gain.value = 0.4;
        node.connect(sg);
        sg.connect(verbSend);
        s.start();
      }, 700);
    ambBus.gain.setTargetAtTime(on ? 0.22 : 0, ac.currentTime, 0.8);
  }
  // Stops it.
  function stopAmb() {
    for (const s of ambNodes) {
      try {
        s.stop();
      } catch (e) {}
    }
    ambNodes = [];
    clearInterval(ambTimer);
    ambTimer = null;
    ambKey = null;
    if (ambBus) ambBus.gain.setTargetAtTime(0, ac.currentTime, 0.2);
  }

  // ---------- music: sampled instruments (Karplus-Strong pluck, saw pad, bass, drums, bell) + a pattern sequencer
  const INST = {
    pluck: () => {
      const n = N(1.6),
        p = Math.round(SR / 261.63),
        y = new Float32Array(n);
      const b = new Float32Array(p);
      for (let i = 0; i < p; i++) b[i] = rnd();
      let k = 0;
      for (let i = 0; i < n; i++) {
        const a = b[k],
          c = b[(k + 1) % p];
        y[i] = a;
        b[k] = (a + c) * 0.497;
        k = (k + 1) % p;
      }
      return finish(biquad('lp', y, 3800, 0.7), 0.8);
    },
    pad: () => {
      const n = N(3.2),
        y = new Float32Array(n);
      for (const d of [0.994, 1, 1.006]) {
        const o = osc('saw', n, 130.81 * d);
        for (let i = 0; i < n; i++) y[i] += o[i] / 3;
      }
      return finish(mul(biquad('lp', y, 900, 0.8), env(n, 0.5, 1.4, 0.55)), 0.7);
    },
    bass: () => {
      const n = N(0.9);
      const y = osc('tri', n, 65.41),
        s = osc('sin', n, 65.41);
      for (let i = 0; i < n; i++) y[i] = y[i] * 0.7 + s[i] * 0.6;
      return finish(mul(y, env(n, 0.005, 0.35, 0.25)), 0.8);
    },
    kick: () => finish(mixInto(T('sin', 0.35, 150, 42, 0.001, 0.1), Nz(0.03, 0.0005, 0.008, [['lp', 3000, 0.7]]), 0, 0.4), 0.9),
    snare: () => finish(mixInto(Nz(0.22, 0.001, 0.06, [['bp', 2200, 0.7]]), T('tri', 0.1, 220, 160, 0.001, 0.03), 0, 0.6), 0.7),
    hat: () => finish(Nz(0.05, 0.0005, 0.014, [['hp', 7000, 0.7]]), 0.4),
    tom: () => finish(T('sin', 0.3, 130, 70, 0.001, 0.09), 0.7),
    bell: () => {
      const n = N(2.2),
        y = new Float32Array(n);
      const m = osc('sin', n, 523.25 * 3.5);
      let ph = 0;
      const e = env(n, 0.002, 0.6);
      for (let i = 0; i < n; i++) {
        ph += (523.25 * (1 + m[i] * 0.4 * e[i])) / SR;
        y[i] = Math.sin(2 * Math.PI * ph) * e[i];
      }
      return finish(y, 0.7);
    },
    lead: () => {
      const n = N(0.8);
      const y = osc('sq', n, 261.63, 0, { pw: 0.3, vib: 0.008, vr: 5 });
      return finish(mul(biquad('lp', y, 2400, 1), env(n, 0.01, 0.3, 0.35)), 0.6);
    },
  };
  const BASEF = { pluck: 60, pad: 48, bass: 36, bell: 72, lead: 60 };
  // Plays one note of an instrument by resampling its recording.
  function note(inst, midi, t, v, dur) {
    const key = 'mi_' + inst;
    if (!bank[key]) {
      seed = 777 + inst.length;
      const d = INST[inst](),
        b = ac.createBuffer(1, d.length, SR);
      b.copyToChannel(d, 0);
      bank[key] = b;
    }
    const s = ac.createBufferSource();
    s.buffer = bank[key];
    if (BASEF[inst] !== undefined) s.playbackRate.value = Math.pow(2, (midi - BASEF[inst]) / 12);
    const g = ac.createGain();
    g.gain.setValueAtTime(v, t);
    if (dur) {
      g.gain.setValueAtTime(v, t + dur);
      g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.12);
    }
    s.connect(g);
    g.connect(musBus);
    s.start(t);
    s.stop(t + (dur ? dur + 0.15 : bank[key].duration / s.playbackRate.value));
  }
  // songs: chords as [root midi, quality], 1 chord per bar of 8 eighths
  const SONG = {
    menu: {
      bpm: 84,
      chords: [
        [62, 'M'],
        [57, 'M'],
        [59, 'm'],
        [55, 'M'],
      ],
      drums: 0,
      mel: [9, 7, 4, 7, 9, 11, 12, 11, 9, 7, 4, 2, 4, 7, 4, 2],
    },
    story: {
      bpm: 70,
      chords: [
        [64, 'm'],
        [60, 'M'],
        [55, 'M'],
        [62, 'M'],
      ],
      drums: 0,
      mel: [7, 4, 0, 4, 7, 9, 7, 4],
    },
    battle: {
      bpm: 112,
      chords: [
        [57, 'm'],
        [53, 'M'],
        [60, 'M'],
        [55, 'M'],
      ],
      drums: 1,
      mel: [12, 11, 9, 7, 9, 12, 14, 12, 16, 14, 12, 11, 12, 9, 7, 9],
    },
    dark: {
      bpm: 104,
      chords: [
        [62, 'm'],
        [58, 'M'],
        [55, 'm'],
        [57, 'M'],
      ],
      drums: 1,
      mel: [12, 10, 9, 7, 9, 10, 12, 15, 14, 12, 10, 9, 10, 7, 9, 5],
    },
  };
  const TRI = { M: [0, 4, 7], m: [0, 3, 7] };
  let musTimer = null,
    step = 0,
    nextT = 0,
    intense = 0,
    musMode = 'menu',
    dark = false;
  // Picks the song: menu, story or battle. opts.dark uses the darker battle theme.
  function music(mode, opts) {
    musMode = mode;
    dark = !!(opts && opts.dark);
    if (!ac) return;
    if (musTimer) return;
    nextT = ac.currentTime + 0.1;
    step = 0;
    musTimer = setInterval(sched, 80);
  }
  // 1 speeds the battle music up and adds drums, for the double-mana minute.
  function setIntense(v) {
    intense = v;
  }
  // Schedules the next notes a little ahead of time. Runs on a timer.
  function sched() {
    if (!ac || !musicOn || document.hidden) {
      if (ac) nextT = ac.currentTime + 0.1;
      return;
    }
    const S = SONG[musMode === 'battle' ? (dark ? 'dark' : 'battle') : musMode] || SONG.menu;
    const bpm = S.bpm + (S.drums && intense ? 16 : 0),
      sp = 60 / bpm / 2;
    while (nextT < ac.currentTime + 0.3) {
      const t = nextT,
        s = step % 64,
        bar = Math.floor(s / 8),
        e8 = s % 8;
      const [root, q] = S.chords[bar % S.chords.length],
        tri = TRI[q];
      if (e8 === 0) for (const k of tri) note('pad', root - 12 + k, t, S.drums ? 0.09 : 0.13, sp * 7.5);
      if (S.drums) {
        if (e8 === 0 || e8 === 4 || (intense && e8 === 6)) note('kick', 0, t, 0.5);
        if (e8 === 2 || e8 === 6) note('snare', 0, t, 0.28);
        note('hat', 0, t, e8 % 2 ? 0.1 : 0.16);
        if (intense) note('hat', 0, t + sp / 2, 0.07);
        note('bass', root - 24 + (e8 === 3 || e8 === 7 ? 12 : 0), t, 0.34, sp * 0.9);
        note('pluck', root + tri[[0, 1, 2, 1][e8 % 4]] + (e8 >= 4 ? 12 : 0), t, 0.14);
        if (bar % 4 >= 2 && e8 % 2 === 0)
          note('lead', root + S.mel[(Math.floor(s / 2) + bar * 3) % S.mel.length] - (q === 'm' ? 0 : 0), t, 0.07, sp * 1.7);
        if (s === 63) note('tom', 0, t, 0.3);
      } else {
        note('pluck', root + tri[[0, 1, 2, 1, 2, 1, 0, 1][e8]] + (e8 >= 4 ? 12 : 0), t, musMode === 'story' ? 0.08 : 0.12);
        if (e8 === 0) note('bass', root - 24, t, 0.22, sp * 6);
        if (e8 % 4 === 2 && bar % 2 === 1) note('bell', root + S.mel[(Math.floor(s / 4) + bar) % S.mel.length], t, 0.06);
      }
      nextT += sp;
      step++;
    }
  }
  // Sound effects on or off.
  function setOn(v) {
    on = v;
    if (ambBus && ac) ambBus.gain.setTargetAtTime(v && ambNodes.length ? 0.22 : 0, ac.currentTime, 0.2);
  }
  // Music on or off.
  function setMusic(v) {
    musicOn = v;
    if (musBus) musBus.gain.setTargetAtTime(v ? 0.3 : 0, ac.currentTime, 0.1);
  }
  // Overall volume, 0..1.
  function setVol(v) {
    vol = v;
    if (master) master.gain.setTargetAtTime(v, ac.currentTime, 0.05);
  }
  document.addEventListener('visibilitychange', () => {
    if (!ac) return;
    if (document.hidden) ac.suspend();
    else ac.resume();
  });

  // ---------- per-card sound identity
  const SFX = {
    knight: { dep: 'v_hup', atk: 'slash', die: 'v_oof' },
    archers: { dep: 'v_hey_f', die: 'v_oof_f' },
    goblins: { dep: 'v_gob', atk: 'stab', die: 'v_squeak' },
    giant: { dep: 'v_giant', atk: 'punch', die: 'v_groan', ready: 'stomp' },
    valkyrie: { dep: 'v_hya_f', atk: 'axe', die: 'v_oof_f' },
    pyro: { dep: 'v_hm', die: 'v_oof' },
    rifleman: { dep: 'v_hup', die: 'v_oof' },
    boar: { dep: 'boar', atk: 'tusk', die: 'v_oof' },
    ironclad: { dep: 'clank', atk: 'heavyslash', die: 'clank_fall' },
    bonehorde: { dep: 'rattle', atk: 'boneclack', die: 'bones' },
    skel: { atk: 'boneclack', die: 'bones' },
    bats: { dep: 'flap', atk: 'bite', die: 'squeak' },
    whelp: { dep: 'roar_s', die: 'squeak_low' },
    bomber: { dep: 'rattle', die: 'bones' },
    lancer: { dep: 'horse', atk: 'lance', die: 'v_oof' },
    skybomber: { dep: 'balloon', die: 'pop_big' },
    colossus: { dep: 'clank_big', atk: 'heavyslash', die: 'clank_fall', ready: 'stomp' },
    cannon: { dep: 'build', die: 'crumble' },
    tomb: { dep: 'build', die: 'crumble' },
    mortar: { dep: 'build', die: 'crumble' },
    pump: { dep: 'build', die: 'crumble' },
    spearlings: { dep: 'v_gob', die: 'v_squeak' },
    pavisers: { dep: 'v_hup', atk: 'slash', die: 'v_oof' },
    sister: { dep: 'chime', die: 'v_oof_f' },
    rimecaster: { dep: 'v_hm', die: 'v_oof' },
    stormcaller: { dep: 'v_hm', die: 'v_oof_f' },
    sunlance: { dep: 'build', die: 'crumble' },
    brutes: { dep: 'v_brute', atk: 'axe', die: 'v_groan' },
    brute: { atk: 'axe', die: 'v_groan' },
    gargoyle: { dep: 'stoneflap', atk: 'claw', die: 'crumble' },
    ramcrew: { dep: 'v_brute', die: 'woodbreak' },
    hexwitch: { dep: 'cackle', die: 'v_oof_f' },
    sprite: { dep: 'tinkle', die: 'tinkle' },
    emberlings: { dep: 'v_imp', atk: 'sizzle', die: 'v_squeak' },
    cinderbows: { dep: 'v_hey_f', die: 'v_oof_f' },
    slagback: { dep: 'stonewalk', atk: 'bite_big', die: 'lavaspill' },
    slaglet: { atk: 'bite_big', die: 'lavaspill' },
    magmancer: { dep: 'v_hm', die: 'v_groan' },
    obsidian: { dep: 'clank', atk: 'heavyslash', die: 'glass' },
    troll: { dep: 'v_troll', atk: 'clubhit', die: 'v_groan', ready: 'stomp' },
    golem: { dep: 'stonewalk', atk: 'punch', die: 'crumble', ready: 'stomp' },
    salamander: { dep: 'hiss', atk: 'sizzle', die: 'squeak_low' },
    phoenix: { dep: 'screech', die: 'firehit' },
    egg: { die: 'glass' },
    batmother: { dep: 'v_batmother', atk: 'slash', die: 'v_oof_f' },
    bat: { dep: 'flap', atk: 'bite', die: 'squeak' },
    gobling: { dep: 'v_gob', atk: 'stab', die: 'v_squeak' },
  };
  const SHOT = {
    arrow: 'bow',
    tarrow: 'bow',
    bullet: 'musket',
    cball: 'cannon',
    kball: 'cannon',
    fire: 'breath',
    orb: 'fireorb',
    bomb: 'fuse',
    drop: 'whistle',
    spear: 'spearthrow',
    hexbolt: 'hexcast',
    rime: 'hexcast',
    lumen: 'hexcast',
    mbomb: 'mortar',
    spit: 'hexcast',
    ember: 'bow',
    lava: 'fireorb',
  };
  const HIT = {
    arrow: 'thunk',
    tarrow: 'thunk',
    spear: 'thunk',
    bullet: 'ping',
    cball: 'boom_s',
    kball: 'boom_s',
    bomb: 'boom_s',
    orb: 'firehit',
    fire: 'firehit',
    drop: 'boom_m',
    mbomb: 'boom_m',
    hexbolt: 'hexhit',
    lumen: 'hexhit',
    rime: 'iceburst',
    spit: 'hexhit',
    ember: 'sizzle',
    lava: 'firehit',
  };
  const SPELL_CAST = {
    fireball: 'whoosh_fire',
    rocket: 'rocket_launch',
    arrows: 'volley',
    gobdrop: 'whistle',
    zap: 'zap',
    freeze: 'freeze',
    blight: 'blight',
    mend: 'mend',
    wardrums: 'wardrums',
  };
  const SPELL_HIT = { fireball: 'boom_m', rocket: 'boom_l', gobdrop: 'woodbreak' };
  // translate a batch of sim events into sounds. flip: the local player sits at the top (mirror stereo)
  function events(ev, S, me) {
    if (!ac || !on) return;
    const flip = me === 1,
      find = id => S.ents.find(e => e.id === id);
    for (const e of ev) {
      const X = e.x;
      switch (e.e) {
        case 'deploy': {
          play('deploy', e.p === me ? 0.8 : 0.55, { x: X, flip, verb: 0.1 });
          const s = SFX[e.card];
          if (s && s.dep) setTimeout(() => play(s.dep, e.p === me ? 0.75 : 0.55, { x: X, flip, gap: 0.08 }), 180);
          break;
        }
        case 'ready': {
          const u = find(e.id),
            s = u && SFX[u.card];
          play(s && s.ready ? s.ready : 'land', s && s.ready ? 0.7 : 0.3, { x: u ? u.x : 9, flip, max: 3 });
          break;
        }
        case 'cast':
          play(SPELL_CAST[e.type] || 'whoosh', 0.8, { x: X, flip, verb: 0.25 });
          break;
        case 'melee': {
          if (e.kami === 'sprite') {
            play('iceburst', 0.8, { x: X, flip });
            break;
          }
          if (e.kami === 'ramcrew') {
            play('ramhit', 0.9, { x: X, flip });
            break;
          }
          const u = find(e.id),
            s = u && SFX[u.card];
          play(s && s.atk ? s.atk : e.big ? 'heavyslash' : 'slash', e.big ? 0.75 : 0.55, { x: X, flip, max: 6 });
          break;
        }
        case 'chargehit':
          play('lance', 0.9, { x: X, flip });
          break;
        case 'shoot': {
          const u = find(e.id);
          const k = SHOT[e.kind] || 'pop';
          play(k, u && u.k === 'tower' ? 0.35 : 0.45, { x: X, flip, max: 6 });
          break;
        }
        case 'impact': {
          const k = HIT[e.kind];
          if (k) play(k, k.startsWith('boom') ? 0.7 : 0.35, { x: X, flip, max: 6 });
          break;
        }
        case 'spell': {
          if (e.wave > 0 && e.type !== 'arrows') break;
          const k = SPELL_HIT[e.type];
          if (k) play(k, 0.95, { x: X, flip, verb: 0.3 });
          break;
        }
        case 'death': {
          const s = SFX[e.card];
          play(s && s.die ? s.die : e.k === 'bld' ? 'crumble' : 'poof', 0.45, { x: X, flip, max: 4, gap: 0.06 });
          break;
        }
        case 'towerdown':
          play('tower', 1, { x: X, flip, verb: 0.35 });
          setTimeout(() => play('crown', 0.8), 550);
          break;
        case 'wake':
          play('horn', 0.7, { verb: 0.3 });
          break;
        case 'x2':
          play('x2', 0.8);
          break;
        case 'ot':
          play('gong', 0.8, { verb: 0.4 });
          break;
        case 'charge': {
          const u = find(e.id);
          play(u && u.card === 'lancer' ? 'horse' : 'charge', 0.6, { x: u ? u.x : 9, flip });
          break;
        }
        case 'pool':
          play('sizzle', e.r > 1.2 ? 0.6 : 0.25, { x: X, flip, max: 2 });
          break;
        case 'hatch':
          play('screech', 0.8, { x: X, flip, verb: 0.2 });
          break;
        case 'spawn':
          play('spawn', 0.35, { x: X, flip, max: 3 });
          break;
        case 'summon':
          play('summon', 0.6, { x: X, flip });
          break;
        case 'gen':
          play('gen', e.owner === me ? 0.6 : 0.3, { x: X, flip });
          break;
        case 'chain':
          play('zap', 0.45, { x: X, flip, max: 3 });
          break;
        case 'beam':
          play('beam', 0.3 + e.st * 0.12, { x: X, flip, max: 2 });
          break;
        case 'power':
          play(
            { surge: 'gen', wall: 'build', rally: 'horn', quake: 'boom_l', masons: 'build', guard: 'v_hup' }[e.id] || 'crown',
            0.8,
            { verb: 0.2 },
          );
          break;
        case 'bridgecrack':
          play('woodbreak', 0.6, { x: X, flip });
          break;
        case 'bridgedown':
          play('woodbreak', 0.9, { x: X, flip });
          play('crumble', 0.8, { x: X, flip, verb: 0.2 });
          break;
        case 'bridgeup':
          play('build', 0.6, { x: X, flip });
          break;
        case 'arenawarn':
          play(e.k === 'lava' ? 'fuse' : 'gust', 0.8, { x: 9, flip });
          break;
        case 'arena':
          if (e.on) play(e.k === 'lava' ? 'whoosh_fire' : 'gust', 0.9, { x: 9, flip, verb: 0.2 });
          break;
        case 'mark':
          if (e.kind !== 'rock') play('fuse', 0.4, { x: X, flip, max: 2 });
          break;
        case 'strike':
          play(e.kind === 'ice' ? 'freeze' : 'boom_m', 0.7, { x: X, flip, max: 3 });
          break;
        case 'slam':
          play('stomp', 0.9, { x: X, flip });
          break;
        case 'bossphase':
        case 'bossact':
          if (e.e === 'bossphase' || e.act === 'roar') play('v_giant', 1, { x: X, flip, verb: 0.4 });
          break;
        case 'shieldbreak':
          play('woodbreak', 0.4, { x: X, flip, max: 3 });
          break;
        case 'healpulse':
          play('chime', 0.3, { x: X, flip, max: 2 });
          break;
        case 'storm':
          play('thunder', 1, { x: X, flip, verb: 0.4, var: 0.12 });
          break;
      }
    }
  }
  return {
    init,
    play,
    events,
    music,
    setIntense,
    setOn,
    setMusic,
    setVol,
    ambience,
    stopAmb,
    get ctx() {
      return ac;
    },
    _R: R,
    _render: name => {
      const f = R[name] || INST[name] || LOOP[name];
      seed = 1234567;
      return f ? f() : null;
    },
    SR,
  };
})();
