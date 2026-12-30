'use strict';
// The chests: how each one looks, and the unboxing scene.
//
// Chests are tiny 3D models drawn with plain 2D canvas polygons, so they look the same with and without WebGL. model()
// builds one from flat faces; to restyle a chest, edit LOOKS and its part of model(). Unbox.open() plays the scene: the
// chest lands, waits for a tap, glows through the tiers up to the best card inside, bursts, and hands out the cards one by
// one. TIER_FX sets how big the show is for each tier.
const Chests = (() => {
  // prettier-ignore
  const LOOKS = {
    crate: { w: 1.5, h: 0.85, d: 1.1, round: 0, body: ['#a8713f', '#96622f'], lid: ['#b98049', '#a56f3a'], band: '#e3c78e', dark: '#4a2d18' },
    iron: { w: 1.6, h: 0.8, d: 1.1, round: 0.42, body: ['#7a4a2e', '#6b3f26'], lid: ['#8a5636', '#794930'], band: '#a9b6c2', dark: '#2e1a12' },
    royal: { w: 1.7, h: 0.82, d: 1.15, round: 0.5, body: ['#2e8c88', '#287d7a'], lid: ['#36a09a', '#2f918c'], band: '#f2c14e', dark: '#123c3e' },
    sunfall: { w: 1.8, h: 0.86, d: 1.2, round: 0.56, body: ['#3a2d55', '#332749'], lid: ['#463667', '#3d2f5a'], band: '#ffc14a', dark: '#140f24' },
  };
  const CAM = 7; // distance of the eye, in chest units

  // Colour times a brightness.
  function lit(hex, k) {
    const n = parseInt(hex.slice(1), 16);
    const c = v => Math.max(0, Math.min(255, Math.round(v * k)));
    return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
  }

  // The faces of a chest in drawing order. lid: 0 closed to 1 open. Each face is { p: points, c: colour, glow }, with its
  // points anticlockwise seen from outside, so faces that look away can be left out.
  function model(kind, lid) {
    const L = LOOKS[kind],
      X = L.w / 2,
      Z = L.d / 2,
      H = L.h,
      inside = [],
      top = [],
      body = [];
    // a flat panel on a side of the body, given in that side's own x and y
    const panel = (list, side, x0, y0, x1, y1, c, out = 0, glow = 0) => {
      const o = out;
      const at = {
        front: (x, y) => [x, y, Z + o],
        right: (x, y) => [X + o, y, -x],
        left: (x, y) => [-X - o, y, x],
      }[side];
      list.push({ p: [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], c, glow });
    };
    // a flat shape on the front, from a list of [x, y] in either direction
    const badge = (list, pts, c, out, glow) => {
      const area = pts.reduce((a, [x, y], i) => a + x * pts[(i + 1) % pts.length][1] - y * pts[(i + 1) % pts.length][0], 0);
      if (area < 0) pts = pts.slice().reverse();
      list.push({ p: pts.map(([x, y]) => [x, y, Z + out]), c, glow });
    };

    // ---------- inside: back wall, side walls, floor
    const t = 0.09;
    inside.push(
      {
        p: [
          [-X + t, 0.1, -Z + t],
          [X - t, 0.1, -Z + t],
          [X - t, H, -Z + t],
          [-X + t, H, -Z + t],
        ],
        c: L.dark,
      },
      {
        p: [
          [-X + t, 0.1, Z - t],
          [-X + t, 0.1, -Z + t],
          [-X + t, H, -Z + t],
          [-X + t, H, Z - t],
        ],
        c: L.dark,
      },
      {
        p: [
          [X - t, 0.1, -Z + t],
          [X - t, 0.1, Z - t],
          [X - t, H, Z - t],
          [X - t, H, -Z + t],
        ],
        c: L.dark,
      },
    );
    // the rim
    const rim = (a, b, c, d) => inside.push({ p: [a, b, c, d], c: L.band });
    rim([-X, H, Z], [X, H, Z], [X - t, H, Z - t], [-X + t, H, Z - t]);
    rim([X, H, Z], [X, H, -Z], [X - t, H, -Z + t], [X - t, H, Z - t]);
    rim([-X, H, -Z], [-X, H, Z], [-X + t, H, Z - t], [-X + t, H, -Z + t]);

    // ---------- body: planks, then bands and fittings on top
    const planks = kind === 'crate' ? 4 : 3;
    for (let i = 0; i < planks; i++) {
      const y0 = (H * i) / planks,
        y1 = (H * (i + 1)) / planks - (kind === 'crate' ? 0.025 : 0.012),
        c = L.body[i % 2];
      for (const [side, half] of [
        ['front', X],
        ['right', Z],
        ['left', Z],
      ]) {
        panel(body, side, -half, y0, half, (H * (i + 1)) / planks, L.dark);
        panel(body, side, -half, y0, half, y1, c, 0.001);
      }
    }
    const bands = kind === 'crate' ? [-0.42, 0.42] : [-0.52, 0.52];
    const bw = kind === 'crate' ? 0.07 : 0.1;
    for (const b of bands) panel(body, 'front', b * X * 1.35 - bw, 0, b * X * 1.35 + bw, H, L.band, 0.025);
    if (kind !== 'crate') {
      // corner caps
      for (const [side, half] of [
        ['front', X],
        ['right', Z],
        ['left', Z],
      ])
        for (const s of [-1, 1]) {
          const a = s > 0 ? half - 0.16 : -half,
            b = s > 0 ? half : -half + 0.16;
          panel(body, side, a, 0, b, 0.16, L.band, 0.012);
          panel(body, side, a, H - 0.14, b, H, L.band, 0.012);
        }
      panel(body, 'front', -X, H - 0.07, X, H, L.band, 0.028);
    }

    // ---------- lid: a cross-section (y, z from the hinge) stretched across the width
    const D = L.d,
      lip = 0.12,
      prof = [[0, 0]];
    if (L.round) {
      const n = 6;
      prof.push([lip, 0]);
      for (let i = 1; i < n; i++) {
        const a = Math.PI * (1 - i / n);
        prof.push([lip + Math.sin(a) * L.round, D / 2 + (Math.cos(a) * D) / 2]);
      }
      prof.push([lip, D], [0, D]);
    } else prof.push([0.2, 0], [0.2, D], [0, D]);
    const open = lid * 1.95,
      cs = Math.cos(open),
      sn = Math.sin(open);
    const hinge = (x, y, z) => [x, H + y * cs + z * sn, -Z + z * cs - y * sn];
    const strip = (x0, x1, grow, colour, glow) => {
      for (let i = 0; i < prof.length - 1; i++) {
        const g = ([y, z]) => [y * (1 + grow) + (y > 0 ? grow * 0.1 : 0), D / 2 + (z - D / 2) * (1 + grow)];
        const [y0, z0] = g(prof[i]),
          [y1, z1] = g(prof[i + 1]);
        top.push({ p: [hinge(x0, y1, z1), hinge(x1, y1, z1), hinge(x1, y0, z0), hinge(x0, y0, z0)], c: colour(i), glow });
      }
    };
    // its inside, seen once it's open
    for (let i = 0; i < prof.length - 1; i++) {
      const [y0, z0] = prof[i],
        [y1, z1] = prof[i + 1];
      top.push({ p: [hinge(-X, y1, z1), hinge(X, y1, z1), hinge(X, y0, z0), hinge(-X, y0, z0)].reverse(), c: L.dark });
    }
    strip(-X, X, 0, i => L.lid[i % 2]);
    top.push({ p: prof.map(([y, z]) => hinge(X, y, z)), c: L.lid[1] });
    top.push({ p: prof.map(([y, z]) => hinge(-X, y, z)).reverse(), c: L.lid[1] });
    for (const b of bands) strip(b * X * 1.35 - bw, b * X * 1.35 + bw, 0.05, () => L.band);
    if (kind !== 'crate') for (const s of [-1, 1]) strip(s > 0 ? X - 0.12 : -X, s > 0 ? X : -X + 0.12, 0.035, () => L.band);

    // ---------- the front fitting, which moves with the body
    const y = H - 0.1;
    if (kind === 'crate') {
      // a knotted rope
      badge(
        body,
        [
          [-0.13, y - 0.2],
          [0.13, y - 0.2],
          [0.17, y],
          [0, y + 0.09],
          [-0.17, y],
        ],
        '#f0d9a6',
        0.06,
      );
      badge(
        body,
        [
          [-0.12, y - 0.42],
          [-0.02, y - 0.2],
          [-0.12, y - 0.2],
        ],
        '#d8bd84',
        0.05,
      );
      badge(
        body,
        [
          [0.04, y - 0.2],
          [0.15, y - 0.46],
          [0.13, y - 0.2],
        ],
        '#d8bd84',
        0.05,
      );
    } else if (kind === 'iron') {
      badge(
        body,
        [
          [-0.17, y - 0.24],
          [0.17, y - 0.24],
          [0.2, y + 0.06],
          [-0.2, y + 0.06],
        ],
        '#c9d4de',
        0.06,
      );
      badge(
        body,
        [
          [-0.035, y - 0.17],
          [0.035, y - 0.17],
          [0.05, y - 0.03],
          [0, y + 0.02],
          [-0.05, y - 0.03],
        ],
        '#2e1a12',
        0.07,
      );
    } else if (kind === 'royal') {
      // a crown with a gem
      badge(
        body,
        [
          [-0.24, y - 0.26],
          [0.24, y - 0.26],
          [0.3, y + 0.12],
          [0.13, y - 0.02],
          [0, y + 0.16],
          [-0.13, y - 0.02],
          [-0.3, y + 0.12],
        ],
        '#ffd970',
        0.06,
      );
      badge(
        body,
        [
          [0, y - 0.22],
          [0.09, y - 0.1],
          [0, y + 0.02],
          [-0.09, y - 0.1],
        ],
        '#e8604c',
        0.075,
      );
      badge(
        body,
        [
          [0, y - 0.1],
          [0.09, y - 0.1],
          [0, y + 0.02],
        ],
        '#ff8a70',
        0.08,
      );
    } else {
      // a sun with rays, and cracks of light in the wood
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2,
          w = 0.13,
          r = i % 2 ? 0.36 : 0.44;
        const at = (q, k) => [Math.cos(q) * k, y - 0.12 + Math.sin(q) * k];
        badge(body, [at(a - w, 0.2), at(a, r), at(a + w, 0.2)], '#ffc14a', 0.055, 0.8);
      }
      badge(
        body,
        [0, 1, 2, 3, 4, 5, 6, 7].map(i => [Math.cos((i / 8) * 6.283) * 0.22, y - 0.12 + Math.sin((i / 8) * 6.283) * 0.22]),
        '#fff0c4',
        0.07,
        1,
      );
      for (const s of [-1, 1]) {
        badge(
          body,
          [
            [s * 0.44, 0.2],
            [s * 0.6, 0.1],
            [s * 0.56, 0.24],
          ],
          '#ff9a3a',
          0.012,
          1,
        );
        badge(
          body,
          [
            [s * 0.8, 0.3],
            [s * 0.7, 0.5],
            [s * 0.76, 0.2],
          ],
          '#ffd970',
          0.012,
          1,
        );
      }
    }
    return { inside, top, body };
  }

  // Draws a chest with the middle of its base at (x, y). s: pixels per unit. o: yaw, pitch, lid (0 to 1), wide and tall
  // (squash and stretch), between (called after the inside is drawn, before the lid: the light goes there).
  function draw(c, kind, x, y, s, o = {}) {
    const yaw = o.yaw === undefined ? -0.42 : o.yaw,
      pitch = o.pitch === undefined ? 0.4 : o.pitch,
      wide = o.wide || 1,
      tall = o.tall || 1;
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw),
      cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const turn = ([px, py, pz]) => {
      px *= wide;
      pz *= wide;
      py *= tall;
      const x1 = px * cy + pz * sy,
        z1 = -px * sy + pz * cy;
      return [x1, py * cp - z1 * sp, py * sp + z1 * cp];
    };
    const flat = ([vx, vy, vz]) => {
      const k = CAM / (CAM - vz);
      return [x + vx * k * s, y - vy * k * s];
    };
    const face = f => {
      const v = f.p.map(turn),
        [a, b, d] = v;
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        w = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
      let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = Math.hypot(...n) || 1;
      n = n.map(q => q / l);
      if (n[0] * -a[0] + n[1] * -a[1] + n[2] * (CAM - a[2]) <= 0) return; // looks away
      const light = 0.66 + 0.5 * Math.max(0, n[0] * -0.4 + n[1] * 0.72 + n[2] * 0.56);
      c.fillStyle = c.strokeStyle = lit(f.c, f.glow ? 1 + f.glow * 0.12 : light);
      c.beginPath();
      v.forEach((q, i) => {
        const [fx, fy] = flat(q);
        if (i) c.lineTo(fx, fy);
        else c.moveTo(fx, fy);
      });
      c.closePath();
      c.fill();
      c.stroke(); // hides the hairline gaps between faces
    };
    c.save();
    c.lineWidth = 0.6;
    c.lineJoin = 'round';
    const M = model(kind, o.lid || 0);
    M.inside.forEach(face);
    if (o.between) o.between(flat(turn([0, LOOKS[kind].h, 0])));
    M.top.forEach(face);
    M.body.forEach(face);
    c.restore();
    // where the front edge of the opening is, for the glow in the gap
    const L = LOOKS[kind];
    return [flat(turn([-L.w / 2, L.h, L.d / 2])), flat(turn([L.w / 2, L.h, L.d / 2]))];
  }

  // A picture of a closed chest for the store, as a canvas.
  function picture(kind, size) {
    const cv = document.createElement('canvas'),
      dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cv.height = size * dpr;
    const c = cv.getContext('2d');
    c.scale(dpr, dpr);
    if (kind === 'sunfall') glow(c, size / 2, size * 0.55, size * 0.5, '#ffb52e', 0.55);
    c.fillStyle = 'rgba(10,8,20,.35)';
    c.beginPath();
    c.ellipse(size / 2, size * 0.83, size * 0.4, size * 0.09, 0, 0, 7);
    c.fill();
    draw(c, kind, size / 2, size * 0.76, size * { crate: 0.4, iron: 0.4, royal: 0.4, sunfall: 0.39 }[kind]);
    return cv;
  }
  // A soft round light.
  function glow(c, x, y, r, col, a) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col);
    g.addColorStop(1, col + '00');
    c.save();
    c.globalAlpha = Math.max(0, Math.min(1, a));
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
    c.restore();
  }
  return { draw, picture, glow };
})();

// ==================== the unboxing scene
const Unbox = (() => {
  // How a card of each tier arrives. spin: half turns of the flip; time: seconds it takes; hold: seconds it hovers and
  // trembles first; bits: how many shards fly; rays: brightness of the sunburst behind it; shake: pixels; sound.
  // prettier-ignore
  const TIER_FX = {
    common: { spin: 1, time: 0.45, hold: 0, bits: 10, rays: 0, shake: 0, sound: 'reveal' },
    uncommon: { spin: 1, time: 0.55, hold: 0, bits: 22, rays: 0, shake: 0, sound: 'reveal2' },
    rare: { spin: 3, time: 0.8, hold: 0.15, bits: 40, rays: 0.35, shake: 3, sound: 'reveal3' },
    epic: { spin: 5, time: 1.05, hold: 0.55, bits: 70, rays: 0.65, shake: 7, sound: 'reveal4' },
    legendary: { spin: 7, time: 1.5, hold: 1.1, bits: 130, rays: 1, shake: 13, sound: 'reveal5' },
  };
  const $ = id => document.getElementById(id);
  let on = null; // the scene that's playing, or null

  // Plays the scene. kind: the chest. got: what was in it (from Eco.open). again: { price, go } for an "Open another"
  // button. done: called when the player leaves.
  function open(kind, got, { again, done } = {}) {
    close();
    const el = $('unbox');
    el.innerHTML = `<canvas id="ubBack"></canvas><div id="ubCard"></div><canvas id="ubFront"></canvas>
      <div id="ubSay"></div><div id="ubHint">Tap to open</div><div id="ubLeft"></div>
      <button class="btn small ghost" id="ubSkip">Skip</button><div id="ubAll"></div>`;
    el.className = 'on';
    const best = Math.max(...got.map(g => TIERS.indexOf(CARDS[g.id].rar)));
    on = {
      kind,
      got,
      again,
      done,
      best,
      phase: 'drop', // drop, wait, charge, burst, cards, all
      t: 0, // seconds in this phase
      i: -1, // the card on show
      busy: false, // is a card still being turned over?
      bits: [],
      rings: [],
      col: RARE.common.c1,
      light: 0, // how brightly the chest shines, eased towards want
      want: 0,
      rays: 0,
      rayWant: 0,
      dark: 0, // extra darkness before something big
      shake: 0,
      lid: 0,
      last: performance.now(),
      timers: [],
    };
    el.onclick = tap;
    $('ubSkip').onclick = e => {
      e.stopPropagation();
      Sound.play('click');
      showAll();
    };
    size();
    Sound.play('whoosh', 0.5);
    requestAnimationFrame(frame);
  }
  // Stops the scene without calling done.
  function close() {
    if (!on) return;
    on.timers.forEach(clearTimeout);
    on = null;
    $('unbox').className = '';
    $('unbox').innerHTML = '';
  }
  function leave() {
    const f = on && on.done;
    close();
    if (f) f();
  }
  // The Back button: first to the summary, then out.
  function back() {
    if (!on) return false;
    if (on.phase === 'all') leave();
    else showAll();
    return true;
  }
  // Runs f after s seconds, unless the scene is over or has moved on to another phase by then.
  function later(s, f) {
    const me = on,
      phase = on.phase;
    on.timers.push(setTimeout(() => on === me && on.phase === phase && f(), s * 1000));
  }
  function size() {
    const d = Math.min(2, window.devicePixelRatio || 1);
    for (const id of ['ubBack', 'ubFront']) {
      const cv = $(id);
      if (cv.width !== Math.round(innerWidth * d) || cv.height !== Math.round(innerHeight * d)) {
        cv.width = Math.round(innerWidth * d);
        cv.height = Math.round(innerHeight * d);
      }
      cv.getContext('2d').setTransform(d, 0, 0, d, 0, 0);
    }
  }
  function go(phase) {
    on.phase = phase;
    on.t = 0;
  }
  // Where the chest stands and how big it is. It steps back to make room for the cards.
  function place() {
    const W = innerWidth,
      H = innerHeight,
      s = Math.min(W * 0.3, H * 0.19, 150);
    return { x: W / 2, y: H * 0.62, s, cx: W / 2, cy: H * 0.4 };
  }

  // ---------- effects
  const many = n => Math.round(n * (Save.d.set.hq ? 1 : 0.5));
  // Throws n shards from a point. up: how much they favour going up, front: draw them over the card.
  function burst(x, y, n, cols, speed, { up = 0, front = true, size = 9, spread = Math.PI * 2, crowns = 0 } = {}) {
    for (let i = 0; i < many(n); i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * spread,
        v = speed * (0.35 + Math.random() * 0.75);
      on.bits.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - up,
        t: 0,
        life: 0.7 + Math.random() * 0.9,
        r: size * (0.4 + Math.random() * 0.8),
        a: Math.random() * 7,
        va: (Math.random() - 0.5) * 12,
        c: cols[i % cols.length],
        front,
        crown: Math.random() < crowns,
      });
    }
  }
  const ring = (x, y, col, r) => on.rings.push({ x, y, col, r, t: 0 });
  const colours = tier => [RARE[tier].c1, RARE[tier].glow, RARE[tier].c2, '#fff4e3'];
  function shake(px) {
    if (Save.d.set.shake) on.shake = Math.max(on.shake, px);
  }
  function drawBit(c, b) {
    const k = 1 - b.t / b.life;
    c.save();
    c.translate(b.x, b.y);
    c.rotate(b.a);
    c.globalAlpha = Math.min(1, k * 2.2);
    c.fillStyle = b.c;
    c.beginPath();
    const r = b.r * (0.4 + k * 0.6);
    if (b.crown) {
      c.scale(r / 7, r / 7);
      c.moveTo(-9, 7);
      for (const [x, y] of [
        [-11, -7],
        [-4, 0],
        [0, -10],
        [4, 0],
        [11, -7],
        [9, 7],
      ])
        c.lineTo(x, y);
    } else {
      c.moveTo(0, -r);
      c.lineTo(r * 0.8, r * 0.7);
      c.lineTo(-r * 0.8, r * 0.5);
    }
    c.fill();
    c.restore();
  }
  // A sunburst of slowly turning wedges.
  function rays(c, x, y, r, col, a, turn) {
    if (a <= 0.01) return;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col);
    g.addColorStop(1, col + '00');
    c.save();
    c.globalAlpha = a * 0.5;
    c.fillStyle = g;
    c.beginPath();
    for (let i = 0; i < 12; i++) {
      const q = turn + (i / 12) * Math.PI * 2,
        w = i % 2 ? 0.1 : 0.17;
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(q - w) * r, y + Math.sin(q - w) * r);
      c.lineTo(x + Math.cos(q + w) * r, y + Math.sin(q + w) * r);
    }
    c.fill();
    c.restore();
  }

  // ---------- one frame
  function frame(now) {
    const o = on;
    if (!o) return;
    const dt = Math.min(0.05, (now - o.last) / 1000);
    o.last = now;
    o.t += dt;
    size();
    const back = $('ubBack').getContext('2d'),
      front = $('ubFront').getContext('2d'),
      W = innerWidth,
      H = innerHeight,
      P = place();
    const ease = (k, v) => (o[k] += (v - o[k]) * Math.min(1, dt * 7));
    ease('light', o.want);
    ease('rays', o.rayWant);
    o.shake *= Math.pow(0.02, dt);
    back.clearRect(0, 0, W, H);
    front.clearRect(0, 0, W, H);
    back.save();
    if (o.shake > 0.4) {
      const q = [(Math.random() - 0.5) * 2 * o.shake, (Math.random() - 0.5) * 2 * o.shake];
      back.translate(...q);
      $('ubCard').style.transform = `translate(${q[0]}px,${q[1]}px)`;
    } else $('ubCard').style.transform = '';
    // the room takes on the colour of what's coming
    Chests.glow(back, W / 2, H * 0.45, Math.max(W, H) * 0.75, o.col, 0.1 + o.light * 0.32);
    rays(back, P.cx, P.cy, Math.max(W, H) * 0.7, o.col, o.rays, now / 4200);

    if (o.phase !== 'all') {
      // the chest: drop, breathe, jump, spring open, then step back
      let y = P.y,
        s = P.s,
        wide = 1,
        tall = 1,
        yaw = -0.42;
      const t = o.t;
      if (o.phase === 'drop') {
        const k = Math.min(1, t / 0.38);
        y = P.y - (1 - k * k) * H * 0.75;
        if (k === 1) {
          if (!o.landed) {
            o.landed = true;
            Sound.play('stomp', 0.8);
            Sound.play('latch', 0.4);
            shake(6);
            burst(P.x, P.y, 16, ['#8a7a9c', '#5a4a6e', '#b9a9c9'], 260, { front: false, spread: Math.PI * 0.9, size: 8 });
          }
          const q = t - 0.38,
            w = Math.exp(-q * 9) * Math.cos(q * 26) * 0.2;
          wide = 1 + w;
          tall = 1 - w;
          if (q > 0.45) go('wait');
        }
      } else if (o.phase === 'wait') {
        const w = Math.sin(t * 3) * 0.012;
        tall = 1 + w;
        wide = 1 - w;
        // a small rattle now and then
        const r = t % 1.8;
        if (r < 0.3) yaw += Math.sin(r * 60) * 0.035 * (1 - r / 0.3);
        o.want = 0.25 + Math.sin(t * 3) * 0.08;
      } else if (o.phase === 'charge') {
        // one jump per tier, up to the best one inside
        const step = 0.42,
          n = Math.min(o.best, Math.floor(t / step)),
          q = t - n * step,
          up = Math.max(0, Math.sin(Math.min(1, q / 0.3) * Math.PI));
        if (o.step !== n) {
          o.step = n;
          o.col = RARE[TIERS[n]].c1;
          o.want = 0.45 + n * 0.16;
          Sound.play('charge_up', 0.6, { rate: 1 + n * 0.19, var: 0 });
          shake(2 + n * 1.6);
          ring(P.x, P.y - P.s * 0.5, RARE[TIERS[n]].c1, P.s * (1.2 + n * 0.25));
          burst(P.x, P.y - P.s * 0.7, 6 + n * 5, colours(TIERS[n]), 300 + n * 60, { spread: Math.PI * 0.8, front: false });
        }
        const tremble = 0.02 + n * 0.012;
        yaw += Math.sin(t * 55) * tremble;
        y -= up * P.s * (0.1 + n * 0.045);
        tall = 1 + up * 0.08;
        wide = 1 - up * 0.05;
        const end = (o.best + 1) * step + (o.best === 4 ? 0.55 : o.best === 3 ? 0.2 : 0);
        // a breath of darkness before a legendary
        o.dark = o.best === 4 && t > end - 0.55 ? Math.min(1, (t - end + 0.55) / 0.3) : 0;
        if (o.dark) o.want = 0.15;
        if (t > end) bang(P);
      } else {
        // open: swing the lid with a little overshoot, then make room
        o.lid = 1 - Math.exp(-o.lidT * 9) * Math.cos(o.lidT * 13);
        o.lidT += dt;
        if (o.phase === 'cards') {
          const k = Math.min(1, t / 0.5),
            q = k * k * (3 - 2 * k);
          y = P.y + (H * 0.95 - P.y) * q;
          s = P.s * (1 - 0.18 * q);
        }
      }
      const shine = o.light,
        bright = o.lid > 0.02;
      if (shine > 0.02) Chests.glow(back, P.x, y - s * 0.7, s * (1.3 + shine * 1.4), o.col, shine * 0.6);
      back.fillStyle = 'rgba(10,8,20,.4)';
      back.beginPath();
      back.ellipse(P.x, Math.max(y, P.y) + s * 0.12, s * 1.05 * wide, s * 0.24, 0, 0, 7);
      back.fill();
      const edge = Chests.draw(back, o.kind, P.x, y, s, {
        yaw,
        lid: o.lid,
        wide,
        tall,
        between: ([gx, gy]) => bright && Chests.glow(back, gx, gy + s * 0.1, s * 1.1, RARE[TIERS[o.best]].glow, 0.9),
      });
      // light through the gap while it's shut, a beam once it's open
      back.save();
      back.globalCompositeOperation = 'lighter';
      if (!bright && shine > 0.05) {
        const [a, b] = edge;
        back.strokeStyle = o.col;
        back.lineCap = 'round';
        for (const [w, al] of [
          [s * 0.16, 0.16],
          [s * 0.08, 0.3],
          [s * 0.025, 0.9],
        ]) {
          back.globalAlpha = al * Math.min(1, shine * 1.3);
          back.lineWidth = w * (1 + shine);
          back.beginPath();
          back.moveTo(...a);
          back.lineTo(...b);
          back.stroke();
        }
      }
      if (bright) {
        const top = y - s * 0.75,
          g = back.createLinearGradient(0, top, 0, top - H * 0.62);
        g.addColorStop(0, o.col);
        g.addColorStop(1, o.col + '00');
        back.fillStyle = g;
        back.globalAlpha = 0.16 + shine * 0.26;
        for (const k of [1, 0.62]) {
          back.beginPath();
          back.moveTo(P.x - s * 0.6 * k, top);
          back.lineTo(P.x + s * 0.6 * k, top);
          back.lineTo(P.x + s * 1.7 * k, top - H * 0.62);
          back.lineTo(P.x - s * 1.7 * k, top - H * 0.62);
          back.fill();
        }
      }
      back.restore();
    }
    if (o.dark > 0.01) {
      back.fillStyle = `rgba(8,6,16,${o.dark * 0.72})`;
      back.fillRect(-20, -20, W + 40, H + 40);
    }
    back.restore();
    // rings and shards
    o.rings = o.rings.filter(r => (r.t += dt) < 0.55);
    for (const r of o.rings) {
      const k = r.t / 0.55;
      back.globalAlpha = (1 - k) * 0.8;
      back.strokeStyle = r.col;
      back.lineWidth = 9 * (1 - k) + 1;
      back.beginPath();
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * Math.PI * 2,
          d = r.r * (0.3 + (1 - Math.pow(1 - k, 3)) * 1.1);
        back.lineTo(r.x + Math.cos(a) * d, r.y + Math.sin(a) * d * 0.9);
      }
      back.stroke();
    }
    back.globalAlpha = 1;
    o.bits = o.bits.filter(b => (b.t += dt) < b.life);
    for (const b of o.bits) {
      b.vx *= Math.pow(0.25, dt);
      b.vy = b.vy * Math.pow(0.4, dt) + 620 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.a += b.va * dt;
      drawBit(b.front ? front : back, b);
    }
    // the best cards keep raining crowns while you look at them
    if (o.rain && (o.phase === 'cards' || o.phase === 'all') && Math.random() < dt * o.rain * (Save.d.set.hq ? 1 : 0.5))
      o.bits.push({
        x: Math.random() * W,
        y: -12,
        vx: 0,
        vy: 60 + Math.random() * 80,
        t: 0,
        life: 2.6,
        r: 5 + Math.random() * 5,
        a: 0,
        va: (Math.random() - 0.5) * 6,
        c: ['#ffd970', '#f2c14e', '#fff0c4'][Math.floor(Math.random() * 3)],
        front: false,
        crown: true,
      });
    requestAnimationFrame(frame);
  }

  // ---------- what happens when
  function tap() {
    const o = on;
    if (!o) return;
    if (o.phase === 'wait' || (o.phase === 'drop' && o.landed)) {
      go('charge');
      o.step = -1;
      $('ubHint').textContent = '';
      Sound.play('latch', 0.8);
    } else if (o.phase === 'charge') o.t += 0.3;
    else if (o.phase === 'cards') {
      if (o.busy) finishCard(true);
      else next();
    }
  }
  // The lid flies open.
  function bang(P) {
    const o = on,
      tier = TIERS[o.best];
    o.dark = 0;
    o.lidT = 0;
    o.lid = 0.03;
    o.want = 0.6 + o.best * 0.1;
    o.col = RARE[tier].c1;
    go('burst');
    Sound.play('chest_open', 0.9);
    if (o.best >= 3) Sound.play('tower', 0.4);
    shake(5 + o.best * 3.5);
    ring(P.x, P.y - P.s * 0.7, RARE[tier].glow, P.s * (1.8 + o.best * 0.5));
    if (o.best >= 2) ring(P.x, P.y - P.s * 0.7, RARE[tier].c1, P.s * (2.8 + o.best * 0.6));
    const { bits } = TIER_FX[tier];
    burst(P.x, P.y - P.s * 0.8, 24 + bits, colours(tier), 560 + o.best * 90, {
      up: 160,
      spread: Math.PI * 0.9,
      crowns: o.best >= 4 ? 0.4 : 0,
    });
    later(0.62 + o.best * 0.07, () => {
      go('cards');
      next();
    });
  }
  // Brings out the next card, or the summary after the last one.
  function next() {
    const o = on;
    o.i++;
    if (o.i >= o.got.length) return showAll();
    const g = o.got[o.i],
      tier = CARDS[g.id].rar,
      F = TIER_FX[tier],
      R = RARE[tier],
      P = place();
    o.busy = true;
    o.rain = 0;
    o.want = 0.25 + TIERS.indexOf(tier) * 0.15;
    o.rayWant = 0;
    o.col = R.c1;
    $('ubSay').className = '';
    $('ubHint').textContent = '';
    const left = o.got.length - o.i - 1;
    $('ubLeft').textContent = left ? left + ' more' : '';
    const box = $('ubCard');
    box.innerHTML = `<div class="ubc t-${tier}"><div class="turn"><div class="face bk"><svg viewBox="0 0 64 54"><polygon points="6,44 3,12 19,27 32,4 45,27 61,12 58,44" fill="${R.c1}"/><polygon points="5,41 59,41 57,52 7,52" fill="${R.c2}"/><polygon points="32,24 37,31 32,38 27,31" fill="${R.glow}"/></svg></div><div class="face fr"></div></div></div>`;
    const card = box.firstChild,
      turn = card.firstChild;
    card.style.setProperty('--c', R.c1);
    card.style.setProperty('--g', R.glow);
    turn.querySelector('.fr').appendChild(UI.kit.cardEl(g.id, { px: 200 }));
    // up out of the chest, face down
    const fly = 0.42;
    Sound.play('whoosh', 0.35, { rate: 1.25 });
    card.animate(
      [
        { transform: `translateY(${innerHeight * 0.48}px) scale(.25) rotate(-14deg)`, opacity: 0.4 },
        { transform: 'translateY(-14px) scale(1.04) rotate(2deg)', opacity: 1, offset: 0.8 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: fly * 1000, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'both' },
    );
    turn.style.transform = 'rotateY(180deg)';
    o.reveal = () => {
      // hold: it hovers and trembles, light leaking out, before the good ones turn
      if (F.hold) {
        card.classList.add('hold');
        Sound.play('charge_up', 0.5, { rate: tier === 'legendary' ? 0.8 : 1.2, var: 0 });
        if (tier === 'legendary') o.dark = 0.85;
      }
      later(F.hold, () => {
        card.classList.remove('hold');
        o.dark = 0;
        turn.animate([{ transform: 'rotateY(180deg)' }, { transform: `rotateY(${180 + 180 * F.spin}deg)` }], {
          duration: F.time * 1000,
          easing: 'cubic-bezier(.15,.7,.25,1)',
          fill: 'both',
        });
        later(F.time * 0.45, () => finishCard(false)); // by now it's mostly face up
      });
    };
    later(fly, o.reveal);
    // The card is face up. quick: an impatient tap, so skip what's left of the flight and the flip.
    o.land = quick => {
      card.classList.remove('hold');
      card.classList.add('out');
      if (quick) {
        card.getAnimations().forEach(a => a.finish());
        turn.getAnimations().forEach(a => a.cancel());
        turn.style.transform = 'none';
      }
      o.dark = 0;
      o.want = 0.35 + TIERS.indexOf(tier) * 0.16;
      o.rayWant = F.rays;
      o.rain = tier === 'legendary' ? 26 : tier === 'epic' ? 5 : 0;
      Sound.play(F.sound, 0.8, { var: 0 });
      shake(F.shake);
      burst(P.cx, P.cy, F.bits, colours(tier), 380 + F.bits * 3, {
        up: 60,
        front: false,
        size: 10,
        crowns: tier === 'legendary' ? 0.35 : 0,
      });
      if (F.bits > 30) {
        ring(P.cx, P.cy, R.glow, 130);
        burst(P.cx, P.cy, F.bits / 3, colours(tier), 520, { up: 60 });
      }
      if (tier === 'legendary') ring(P.cx, P.cy, R.c1, 230);
      const say = $('ubSay');
      say.innerHTML = `<b style="color:${R.c1}">${R.n}</b><span>${CARDS[g.id].n}</span>${g.fresh ? '<i class="new">New card!</i>' : `<i>Duplicate · you have ${g.n}</i>`}`;
      say.className = 'on t-' + tier;
      $('ubHint').textContent = left ? 'Tap for the next' : 'Tap to finish';
    };
  }
  function finishCard(quick) {
    const o = on;
    if (!o || !o.busy) return;
    // drop the timers of the slow version
    o.timers.forEach(clearTimeout);
    o.timers = [];
    o.busy = false;
    o.land(quick);
  }
  // The summary: everything that was in the chest.
  function showAll() {
    const o = on;
    if (!o || o.phase === 'all') return;
    o.timers.forEach(clearTimeout);
    o.timers = [];
    go('all');
    o.dark = 0;
    o.col = RARE[TIERS[o.best]].c1;
    o.want = 0.4;
    o.rayWant = TIER_FX[TIERS[o.best]].rays * 0.5;
    o.rain = o.best === 4 ? 10 : 0;
    $('ubCard').innerHTML = '';
    $('ubSay').className = '';
    $('ubHint').textContent = $('ubLeft').textContent = '';
    $('ubSkip').style.display = 'none';
    const fresh = o.got.filter(g => g.fresh).length,
      dupes = o.got.filter(g => !g.fresh),
      worth = dupes.reduce((a, g) => a + REFUND[CARDS[g.id].rar], 0),
      crown = UI.kit.crownSvg(),
      all = $('ubAll');
    all.className = 'on';
    all.innerHTML = `<h2 class="ol">${CHESTS[o.kind].n}</h2><div class="grid" style="--n:${o.got.length <= 3 ? o.got.length : o.got.length <= 6 ? 3 : 4}"></div>
      <div class="sum">${fresh ? `<b>${fresh} new card${fresh > 1 ? 's' : ''}</b>` : 'Nothing new this time'}${dupes.length ? ` · ${dupes.length} duplicate${dupes.length > 1 ? 's' : ''}` : ''}</div>
      <div class="row"></div>`;
    o.got.forEach((g, i) => {
      const box = document.createElement('div'),
        R = RARE[CARDS[g.id].rar];
      box.className = 'got';
      box.style.setProperty('--c', R.c1);
      box.style.animationDelay = i * 0.06 + 's';
      box.appendChild(UI.kit.cardEl(g.id));
      box.insertAdjacentHTML('beforeend', g.fresh ? '<i class="new">New</i>' : `<i>×${g.n}</i>`);
      all.querySelector('.grid').appendChild(box);
    });
    const row = all.querySelector('.row');
    const button = (html, cls, f) => {
      const b = document.createElement('button');
      b.className = 'btn small ' + cls;
      b.innerHTML = html;
      b.onclick = e => {
        e.stopPropagation();
        Sound.play('click');
        f();
      };
      row.appendChild(b);
      return b;
    };
    // the duplicates from this chest can go right here; the deck screen has the rest
    if (dupes.length) {
      const b = button(`Destroy ${dupes.length > 1 ? 'duplicates' : 'duplicate'} · +${worth} ${crown}`, 'red', () => {
        const pay = dupes.reduce((a, g) => a + Eco.destroy(Save.d, g.id, 1), 0);
        Save.save();
        Sound.play('coins', 0.7);
        all.querySelectorAll('.got').forEach((box, i) => box.classList.toggle('gone', !o.got[i].fresh));
        all.querySelector('.sum').innerHTML = `Destroyed for <b>${pay} ${crown}</b>`;
        b.remove();
      });
    }
    if (o.again && Save.d.crowns >= o.again.price)
      button(`Open another · ${o.again.price.toLocaleString()} ${crown}`, 'blue', o.again.go);
    button('Done', '', leave);
  }
  return {
    open,
    close,
    back,
    get phase() {
      return on && on.phase;
    },
  };
})();
