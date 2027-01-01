'use strict';
// Draws the battle: arena, units, projectiles, effects, weather and the in-battle HUD.
//
// Two canvases are stacked: #gl for the 3D scene and #cv on top for the HUD, health bars and effects that
// are easier in 2D. Without WebGL 2 everything goes to #cv (frame(); the 3D version is frame3d()).
// The renderer only reads the simulation. Positions are blended between the last two ticks (alpha), so
// movement is smooth at any frame rate. In multiplayer the guest's view is flipped so your side is always
// at the bottom.
const R = (() => {
  const TAU = Math.PI * 2;
  const FONT = "'Trebuchet MS','Segoe UI',Roboto,'Arial Black',sans-serif";
  let cv,
    c,
    W = 0,
    H = 0,
    dpr = 1,
    S = 20,
    ox = 0,
    oy = 0,
    flip = false,
    theme = THEMES.meadow,
    themeId = 'meadow';
  let ground = null,
    groundKey = '';
  const vis = new Map(); // per entity: smoothed position, facing, walk phase, flash (see updVis)
  let parts = [],
    decals = [],
    flying = [],
    banners = [],
    bubbles = [],
    plays = [],
    crownsFly = [];
  let shake = 0,
    time = 0,
    me = 0,
    stormFlash = 0;
  const L = { top: 0, panelY: 0, panelH: 0, cards: [], next: null, elix: null, arena: null, pause: null };
  let quality = 2;

  let mode3d = false,
    glCv = null;
  // Sets up the canvases and picks 3D or 2D.
  function init(canvas) {
    cv = canvas;
    c = cv.getContext('2d');
    glCv = document.getElementById('gl');
    const q = new URLSearchParams(location.search);
    if (glCv && q.get('r2d') !== '1' && typeof G3 !== 'undefined') mode3d = G3.init(glCv);
    if (!mode3d && glCv) glCv.style.display = 'none';
    if (mode3d) {
      Art.usePortrait3d(A3.portrait);
      Art.avatar3d = A3.avatar;
    }
    resize();
  }
  // Fits the canvases to the screen. Performance mode renders at three quarters of the resolution.
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1) * (quality === 1 ? 0.75 : 1);
    W = Math.max(200, cv.clientWidth);
    H = Math.max(200, cv.clientHeight);
    ratio = window.devicePixelRatio;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    if (mode3d) G3.resize(W, H, Math.min(quality === 2 ? 1.6 : 1.0, window.devicePixelRatio || 1));
    layout();
  }
  // Some desktop browsers skip the resize event (snapping a window, moving it to another monitor), so each
  // frame checks that the canvas still matches the window.
  let ratio = 0;
  function checkSize() {
    if (cv.clientWidth < 1 || cv.clientHeight < 1) return;
    if (W === Math.max(200, cv.clientWidth) && H === Math.max(200, cv.clientHeight) && ratio === window.devicePixelRatio) return;
    resize();
    window.dispatchEvent(new Event('resize')); // the buttons over the battle move too
  }
  // Works out where the arena, top bar, hand and buttons go.
  function layout() {
    const panelH = Math.round(Math.min(H * 0.205, W * 0.42, 240));
    const topH = Math.round(Math.min(48, H * 0.06));
    const avH = H - panelH - topH - 6;
    S = Math.min(W / AW, avH / AH);
    S = Math.max(8, S);
    const aw = AW * S,
      ah = AH * S;
    ox = Math.round((W - aw) / 2);
    oy = Math.round(topH + (avH - ah) / 2 + 3);
    L.top = topH;
    L.panelY = H - panelH;
    L.panelH = panelH;
    L.arena = { x: ox, y: oy, w: aw, h: ah };
    // cards
    const pw = Math.min(W, Math.max(520, panelH * 3.2)),
      px0 = (W - pw) / 2;
    const elixH = Math.max(12, Math.round(panelH * 0.15));
    const gap = Math.max(5, Math.round(pw * 0.018));
    let cardW = Math.floor((pw - 16 - gap * 5) / 4.58);
    let cardH = Math.round(cardW * 1.24);
    const maxH = panelH - elixH - 22;
    if (cardH > maxH) {
      cardH = maxH;
      cardW = Math.round(cardH / 1.24);
    }
    const nextW = Math.round(cardW * 0.58);
    let x = px0 + Math.max(8, (pw - (nextW + cardW * 4 + gap * 4)) / 2);
    L.next = { x, y: L.panelY + 10 + (cardH - nextW * 1.24) - 2, w: nextW, h: nextW * 1.24 };
    x += nextW + gap;
    L.cards = [];
    for (let i = 0; i < 4; i++) {
      L.cards.push({ x, y: L.panelY + 8, w: cardW, h: cardH });
      x += cardW + gap;
    }
    // mana bar: the full width on a phone, as wide as the hand on a desktop
    const hand = nextW + (cardW + gap) * 4,
      barW = W > hand * 1.4 ? hand + 24 : W,
      bx = (W - barW) / 2;
    const gemR = elixH * 0.95,
      ex = Math.round(bx + 10 + gemR * 2 + 6),
      sk = elixH * 0.3;
    L.elix = { x: ex, y: H - elixH - 8, w: bx + barW - ex - 10 - sk, h: elixH, gx: bx + 10 + gemR, gr: gemR };
    L.pause = { x: 6, y: 6, w: topH - 12, h: topH - 12 };
    ground = null;
    camKey = '';
  }
  // World to screen and back, for the 2D view (Y, WX and WY are the same idea).
  const X = x => ox + x * S;
  const Y = y => oy + (flip ? AH - y : y) * S;
  const WY = sy => {
    const v = (sy - oy) / S;
    return flip ? AH - v : v;
  };
  const WX = sx => (sx - ox) / S;

  // ---------- ground prerender
  function srand(seed) {
    let s = seed >>> 0 || 1;
    return () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      s >>>= 0;
      return s / 4294967296;
    };
  }
  // 2D view: draws the whole arena once into a canvas.
  function buildGround() {
    const g = document.createElement('canvas');
    g.width = Math.round(W * dpr);
    g.height = Math.round(H * dpr);
    const x = g.getContext('2d');
    x.scale(dpr, dpr);
    const T = theme,
      rnd = srand(777);
    // backdrop
    const bg = x.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, Art.shade(T.border, -0.2));
    bg.addColorStop(1, Art.shade(T.border, -0.45));
    x.fillStyle = bg;
    x.fillRect(0, 0, W, H);
    // side decorations
    for (let i = 0; i < 70; i++) {
      const side = i % 2,
        sx = side ? ox + AW * S + 6 + rnd() * Math.max(10, ox - 10) : ox - 6 - rnd() * Math.max(10, ox - 10);
      const sy = rnd() * H;
      if (sx < -20 || sx > W + 20) continue;
      decoItem(x, T, sx, sy, S * (0.6 + rnd() * 0.6), rnd);
    }
    // arena shadow & wall
    x.fillStyle = 'rgba(0,0,0,0.35)';
    x.fillRect(ox - S * 0.35, oy - S * 0.2, AW * S + S * 0.7, AH * S + S * 0.7);
    x.fillStyle = T.stone;
    Art.RR(x, ox - S * 0.4, oy - S * 0.4, AW * S + S * 0.8, AH * S + S * 0.8, S * 0.4);
    x.fill();
    x.fillStyle = Art.shade(T.stone, -0.25);
    for (let i = 0; i < AW * 2; i++) {
      x.fillRect(ox + i * S * 0.5, oy - S * 0.4, S * 0.25, S * 0.12);
      x.fillRect(ox + i * S * 0.5, oy + AH * S + S * 0.28, S * 0.25, S * 0.12);
    }
    // tiles
    for (let j = 0; j < AH; j++)
      for (let i = 0; i < AW; i++) {
        const v = (rnd() - 0.5) * 0.05;
        x.fillStyle = Art.shade((i + j) % 2 ? T.g1 : T.g2, v);
        x.fillRect(ox + i * S, oy + j * S, S + 0.5, S + 0.5);
      }
    // lanes (lighter path from bridge to towers)
    x.save();
    x.globalAlpha = 0.22;
    x.fillStyle = T.path;
    for (const bx of BR) {
      x.fillRect(X(bx) - S, oy + 6.5 * S, 2 * S, 19 * S);
    }
    const bl = BR[0],
      br = BR[BR.length - 1];
    x.fillRect(Math.min(X(bl), X(br)), oy + 25 * S, Math.abs(X(br) - X(bl)), S);
    x.fillRect(Math.min(X(bl), X(br)), oy + 6 * S, Math.abs(X(br) - X(bl)), S);
    x.restore();
    // grass tufts / flowers
    for (let i = 0; i < 260; i++) {
      const gx = ox + rnd() * AW * S,
        gy = oy + rnd() * AH * S;
      if (Math.abs(WY(gy) - 16) < 1.3) continue;
      x.strokeStyle = Art.shade(T.g1, -0.18);
      x.lineWidth = Math.max(1, S * 0.05);
      x.beginPath();
      x.moveTo(gx, gy);
      x.lineTo(gx - S * 0.08, gy - S * 0.18);
      x.moveTo(gx, gy);
      x.lineTo(gx + S * 0.06, gy - S * 0.2);
      x.stroke();
      if (i % 9 === 0) {
        x.fillStyle = ['#fff6a0', '#ffffff', '#ffb3d1', '#c7e9ff'][i % 4];
        if (T.ice || T.lava) x.fillStyle = T.lava ? '#ff9a4a' : '#ffffff';
        x.beginPath();
        x.arc(gx, gy - S * 0.1, S * 0.06, 0, TAU);
        x.fill();
      }
    }
    // tower pads
    for (const p of [0, 1])
      for (let w = 0; w <= BR.length; w++) {
        const tp = Sim.towerPos(p, w),
          h = w === BR.length ? 2.15 : 1.65;
        x.fillStyle = Art.shade(T.stone, -0.1);
        Art.RR(x, X(tp.x) - h * S, Y(tp.y) - h * S, h * 2 * S, h * 2 * S, S * 0.3);
        x.fill();
        x.fillStyle = T.stone;
        Art.RR(x, X(tp.x) - (h - 0.2) * S, Y(tp.y) - (h - 0.2) * S, (h - 0.2) * 2 * S, (h - 0.2) * 2 * S, S * 0.25);
        x.fill();
        x.strokeStyle = 'rgba(0,0,0,0.12)';
        x.lineWidth = 1;
        for (let k = 1; k < 4; k++) {
          x.beginPath();
          x.moveTo(X(tp.x) - (h - 0.2) * S, Y(tp.y) - (h - 0.2) * S + (k * (h - 0.2) * S) / 2);
          x.lineTo(X(tp.x) + (h - 0.2) * S, Y(tp.y) - (h - 0.2) * S + (k * (h - 0.2) * S) / 2);
          x.stroke();
        }
      }
    // river
    const ry = Math.min(Y(RY0), Y(RY1)),
      rh = 2 * S;
    const wg = x.createLinearGradient(0, ry, 0, ry + rh);
    wg.addColorStop(0, Art.shade(T.water, -0.25));
    wg.addColorStop(0.5, T.water);
    wg.addColorStop(1, Art.shade(T.water, -0.25));
    x.fillStyle = Art.shade(T.edge, -0.2);
    x.fillRect(ox, ry - S * 0.18, AW * S, rh + S * 0.36);
    x.fillStyle = wg;
    x.fillRect(ox, ry, AW * S, rh);
    // bridges
    for (const bx of BR) {
      const bx0 = X(bx) - S * (BRW + 0.05),
        bw = S * (BRW * 2 + 0.1),
        by0 = ry - S * 0.45,
        bh = rh + S * 0.9;
      x.fillStyle = 'rgba(0,0,0,0.3)';
      x.fillRect(bx0 + S * 0.1, by0 + S * 0.15, bw, bh);
      x.fillStyle = T.ice ? '#c9b49a' : '#a87645';
      x.fillRect(bx0, by0, bw, bh);
      x.strokeStyle = 'rgba(60,35,15,0.6)';
      x.lineWidth = Math.max(1, S * 0.05);
      for (let k = 0; k <= 8; k++) {
        x.beginPath();
        x.moveTo(bx0, by0 + (k * bh) / 8);
        x.lineTo(bx0 + bw, by0 + (k * bh) / 8);
        x.stroke();
      }
      x.fillStyle = '#7a5028';
      x.fillRect(bx0 - S * 0.12, by0 - S * 0.1, S * 0.2, bh + S * 0.2);
      x.fillRect(bx0 + bw - S * 0.08, by0 - S * 0.1, S * 0.2, bh + S * 0.2);
      for (let k = 0; k < 4; k++) {
        x.fillStyle = '#5a3818';
        x.fillRect(bx0 - S * 0.16, by0 + (k * bh) / 3 - S * 0.12, S * 0.28, S * 0.28);
        x.fillRect(bx0 + bw - S * 0.12, by0 + (k * bh) / 3 - S * 0.12, S * 0.28, S * 0.28);
      }
    }
    // center line markers (deploy boundary hints)
    x.strokeStyle = 'rgba(255,255,255,0.12)';
    x.lineWidth = 1;
    for (let i = 0; i <= AW; i++) {
      x.beginPath();
      x.moveTo(ox + i * S, oy);
      x.lineTo(ox + i * S, oy + AH * S);
      x.stroke();
    }
    ground = g;
    groundKey = themeId + flip + W + H + BR.length;
  }
  // 2D view: one bit of scenery.
  function decoItem(x, T, sx, sy, s, rnd) {
    const d = T.deco;
    x.save();
    x.translate(sx, sy);
    x.fillStyle = 'rgba(0,0,0,0.25)';
    x.beginPath();
    x.ellipse(0, s * 0.1, s * 0.6, s * 0.2, 0, 0, TAU);
    x.fill();
    if (d === 'pines' || d === 'mushrooms' || d === 'flowers' || d === 'banners' || d === 'hay' || d === 'clouds') {
      if (d === 'pines') {
        x.fillStyle = '#2f6b4a';
        for (let k = 0; k < 3; k++) {
          x.beginPath();
          x.moveTo(-s * (0.7 - k * 0.15), -s * k * 0.45);
          x.lineTo(0, -s * (0.9 + k * 0.45));
          x.lineTo(s * (0.7 - k * 0.15), -s * k * 0.45);
          x.fill();
        }
        x.fillStyle = '#fff';
        x.globalAlpha = 0.8;
        x.beginPath();
        x.moveTo(-s * 0.2, -s * 1.5);
        x.lineTo(0, -s * 1.85);
        x.lineTo(s * 0.2, -s * 1.5);
        x.fill();
      } else if (d === 'mushrooms') {
        x.fillStyle = '#f1e8d0';
        x.fillRect(-s * 0.08, -s * 0.4, s * 0.16, s * 0.4);
        x.fillStyle = rnd() < 0.5 ? '#e0453a' : '#b04ad0';
        x.beginPath();
        x.ellipse(0, -s * 0.42, s * 0.36, s * 0.22, 0, Math.PI, TAU);
        x.fill();
        x.fillStyle = '#fff';
        x.beginPath();
        x.arc(-s * 0.1, -s * 0.5, s * 0.05, 0, TAU);
        x.arc(s * 0.12, -s * 0.47, s * 0.04, 0, TAU);
        x.fill();
      } else if (d === 'hay') {
        x.fillStyle = '#e8c35a';
        x.beginPath();
        x.ellipse(0, -s * 0.3, s * 0.5, s * 0.35, 0, 0, TAU);
        x.fill();
        x.strokeStyle = '#b08a2a';
        x.lineWidth = 1.5;
        x.beginPath();
        x.moveTo(-s * 0.45, -s * 0.3);
        x.lineTo(s * 0.45, -s * 0.3);
        x.stroke();
      } else if (d === 'clouds') {
        x.fillStyle = 'rgba(255,255,255,0.85)';
        for (let k = 0; k < 3; k++) {
          x.beginPath();
          x.arc((k - 1) * s * 0.4, -s * 0.3 - (k === 1 ? s * 0.15 : 0), s * 0.35, 0, TAU);
          x.fill();
        }
      } else if (d === 'banners') {
        x.fillStyle = '#7a5028';
        x.fillRect(-s * 0.04, -s * 1.4, s * 0.08, s * 1.4);
        x.fillStyle = rnd() < 0.5 ? '#b8902f' : '#7b2d8e';
        x.beginPath();
        x.moveTo(s * 0.04, -s * 1.35);
        x.lineTo(s * 0.6, -s * 1.2);
        x.lineTo(s * 0.04, -s * 0.95);
        x.fill();
      } else {
        x.fillStyle = '#3f8a35';
        x.beginPath();
        x.arc(0, -s * 0.35, s * 0.45, 0, TAU);
        x.fill();
        x.fillStyle = '#56a845';
        x.beginPath();
        x.arc(-s * 0.12, -s * 0.48, s * 0.28, 0, TAU);
        x.fill();
        x.fillStyle = ['#ff7aa8', '#fff27a', '#ffffff'][(rnd() * 3) | 0];
        x.beginPath();
        x.arc(s * 0.15, -s * 0.5, s * 0.07, 0, TAU);
        x.fill();
      }
    } else if (d === 'cactus') {
      x.fillStyle = '#5a9e4a';
      x.fillRect(-s * 0.12, -s * 1.0, s * 0.24, s * 1.0);
      x.fillRect(-s * 0.4, -s * 0.7, s * 0.16, s * 0.4);
      x.fillRect(-s * 0.4, -s * 0.4, s * 0.3, s * 0.12);
      x.fillRect(s * 0.26, -s * 0.8, s * 0.14, s * 0.35);
    } else if (d === 'bones') {
      x.fillStyle = '#e8e2d0';
      x.fillRect(-s * 0.35, -s * 0.12, s * 0.7, s * 0.1);
      x.beginPath();
      x.arc(-s * 0.36, -s * 0.07, s * 0.09, 0, TAU);
      x.arc(s * 0.36, -s * 0.07, s * 0.09, 0, TAU);
      x.fill();
      if (rnd() < 0.4) {
        x.fillStyle = '#8a857a';
        x.fillRect(-s * 0.2, -s * 0.9, s * 0.4, s * 0.8);
      }
    } else if (d === 'anvils') {
      x.fillStyle = '#4a4d52';
      x.fillRect(-s * 0.35, -s * 0.45, s * 0.7, s * 0.18);
      x.fillRect(-s * 0.12, -s * 0.3, s * 0.24, s * 0.3);
      x.fillStyle = 'rgba(255,140,40,0.6)';
      x.beginPath();
      x.arc(0, -s * 0.55, s * 0.12, 0, TAU);
      x.fill();
    } else {
      x.fillStyle = Art.shade(T.stone, -0.15);
      x.beginPath();
      x.ellipse(0, -s * 0.2, s * 0.45, s * 0.3, 0, 0, TAU);
      x.fill();
      x.fillStyle = Art.shade(T.stone, 0.15);
      x.beginPath();
      x.ellipse(-s * 0.1, -s * 0.28, s * 0.2, s * 0.12, 0, 0, TAU);
      x.fill();
    }
    x.restore();
  }

  // ---------- particles
  function P(o) {
    if (parts.length > (quality === 1 ? 260 : 650)) parts.shift();
    o.life = o.life || 0;
    parts.push(o);
    return o;
  }
  const rr = (a, b) => a + Math.random() * (b - a);
  // Smoke.
  function puff(x, y, n, col, sz, up) {
    for (let i = 0; i < n; i++)
      P({
        t: 'smoke',
        x: x + rr(-0.3, 0.3),
        y: y + rr(-0.3, 0.3),
        z: rr(0, 0.3),
        vx: rr(-1, 1),
        vy: rr(-1, 1),
        vz: rr(0.3, 1.2) * (up || 1),
        max: rr(0.5, 1.0),
        sz: sz * rr(0.6, 1.1),
        grow: 1.6,
        col: col || '#e8e4dc',
      });
  }
  // Sparks flying outwards.
  function sparks(x, y, n, col, spd, z) {
    for (let i = 0; i < n; i++) {
      const a = rr(0, TAU),
        v = rr(2, 6) * (spd || 1);
      P({
        t: 'spark',
        x,
        y,
        z: z || 0.5,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v * 0.6,
        vz: rr(1, 4),
        g: 12,
        max: rr(0.2, 0.45),
        sz: rr(0.04, 0.08),
        col: col || '#fff3a0',
      });
    }
  }
  // Expanding ring.
  function ring(x, y, r0, r1, col, dur, w) {
    P({ t: 'ring', x, y, z: 0, r0, r1, max: dur || 0.4, col: col || '#ffffff', w: w || 0.15 });
  }
  // Flames.
  function fire(x, y, n, sz, up) {
    for (let i = 0; i < n; i++)
      P({
        t: 'fire',
        x: x + rr(-0.4, 0.4) * sz,
        y: y + rr(-0.4, 0.4) * sz,
        z: rr(0, 0.5),
        vx: rr(-1.5, 1.5) * sz,
        vy: rr(-1.5, 1.5) * sz,
        vz: rr(0.5, 2.5) * (up || 1),
        max: rr(0.3, 0.7),
        sz: rr(0.25, 0.5) * sz,
        grow: -0.6,
      });
  }
  // Every frame: flames on whatever is burning, bubbles on the lava. Rates are per second.
  function embers(G, dt) {
    for (const e of G.ents) {
      if (!(e.burn > 0) || e.frz > 0) continue;
      const v = vis.get(e.id);
      if (!v || Math.random() > dt * (16 + e.r * 22)) continue;
      const a = rr(0, TAU),
        d = e.r * rr(0.85, 1.15) + 0.08,
        top = (v.top || 1.4) * (e.k === 'tower' ? 0.9 : 0.75);
      P({
        t: 'flame',
        x: e.x + Math.cos(a) * d,
        y: e.y + Math.sin(a) * d,
        z: (e.air ? 1.4 : 0.1) + rr(0, e.air ? 0.5 : top),
        vx: 0,
        vy: 0,
        vz: rr(1, 1.9),
        max: rr(0.3, 0.55),
        sz: rr(0.24, 0.42),
        grow: -0.7,
      });
    }
    for (const q of G.pools || []) {
      if (Math.random() > dt * 7 * q.r * q.r) continue;
      const a = rr(0, TAU),
        d = Math.sqrt(Math.random()) * q.r * 0.85;
      P({
        t: 'flame',
        x: q.x + Math.cos(a) * d,
        y: q.y + Math.sin(a) * d,
        z: 0.05,
        vx: 0,
        vy: 0,
        vz: rr(0.5, 1.3),
        max: rr(0.25, 0.5),
        sz: rr(0.1, 0.22),
        grow: -0.6,
      });
    }
  }
  // How far a pool has spread, 0..1: it pours out quickly and shrinks at the end.
  const poolSize = q => Math.min(1, (q.T - q.t) / 6 + 0.25) * Math.min(1, 0.35 + q.t / 16);
  // Tumbling chunks.
  function debris(x, y, n, col, pw) {
    for (let i = 0; i < n; i++) {
      const a = rr(0, TAU),
        v = rr(1, 4) * (pw || 1);
      P({
        t: 'debris',
        x,
        y,
        z: rr(0.2, 1),
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v * 0.7,
        vz: rr(3, 8) * (pw || 1),
        g: 18,
        max: rr(0.8, 1.6),
        sz: rr(0.08, 0.2) * (pw || 1),
        col: col || '#9a948a',
        rot: rr(0, TAU),
        vr: rr(-12, 12),
        bounce: 1,
      });
    }
  }
  // All of the above.
  function explosion(x, y, sz, opts) {
    opts = opts || {};
    P({ t: 'flash', x, y, z: 0.3, max: 0.18, sz: sz * 1.4, col: opts.flash || '#fff6d0' });
    ring(x, y, 0.2, sz * 1.25, opts.ring || '#ffe7a8', 0.35, 0.2);
    fire(x, y, Math.round(10 * sz), sz, 1.2);
    puff(x, y, Math.round(6 * sz), opts.smoke || '#7a716a', sz * 0.6, 1.5);
    sparks(x, y, Math.round(8 * sz), '#ffd36b', 1.2);
    if (!opts.noDecal) decals.push({ t: 'scorch', x, y, r: sz * 0.8, life: 0, max: 4 });
    if (sz > 1.4) shake = Math.max(shake, sz * 2.5);
  }
  // ---- screen-space weather layer: rain, snow, leaves, embers, motes, fireflies
  const WXK = {
    desert: 'dust',
    ice: 'snow',
    lava: 'ember',
    storm: 'rain',
    snow: 'snow',
    autumn: 'leaf',
    volcano: 'ember',
    eclipse: 'mote',
    dusk: 'mote',
    marsh: 'fly',
    ruins: 'fly',
    forge: 'ember',
  };
  let wxP = null,
    wxKind = null;
  // The arena's weather over the picture: rain, snow, leaves, embers, dust. WXK says which arena has what.
  function weather(dt) {
    const k = WXK[themeId];
    if (stormFlash > 0) {
      c.fillStyle = `rgba(230,240,255,${(stormFlash * 0.35).toFixed(3)})`;
      c.fillRect(0, 0, W, H);
      stormFlash = Math.max(0, stormFlash - dt * 3);
    }
    if (!k) return;
    if (wxKind !== k || !wxP) {
      wxKind = k;
      wxP = [];
      const n = k === 'rain' ? 140 : k === 'snow' ? 90 : k === 'leaf' ? 26 : k === 'dust' ? 50 : 40;
      for (let i = 0; i < n; i++)
        wxP.push({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random(), p: Math.random() * TAU });
    }
    const top = L.top,
      h = L.panelY - top;
    c.save();
    for (const q of wxP) {
      if (k === 'rain') {
        q.y += dt * 1.6 * q.s;
        q.x -= dt * 0.25 * q.s;
      } else if (k === 'snow') {
        q.y += dt * 0.08 * q.s;
        q.x += Math.sin(time * 0.8 + q.p) * dt * 0.02;
      } else if (k === 'leaf') {
        q.y += dt * 0.1 * q.s;
        q.x += Math.sin(time * 1.3 + q.p) * dt * 0.05 + dt * 0.03;
      } else if (k === 'ember') {
        q.y -= dt * 0.07 * q.s;
        q.x += Math.sin(time * 2 + q.p) * dt * 0.02;
      } else if (k === 'dust') {
        q.x += dt * 0.06 * q.s;
        q.y += Math.sin(time * 0.9 + q.p) * dt * 0.01;
      } else {
        q.y -= dt * 0.025 * q.s;
        q.x += Math.sin(time * 0.7 + q.p) * dt * 0.015;
      }
      if (q.y > 1.05) {
        q.y = -0.05;
        q.x = Math.random();
      }
      if (q.y < -0.05) {
        q.y = 1.05;
        q.x = Math.random();
      }
      if (q.x < -0.05) q.x += 1.1;
      if (q.x > 1.05) q.x -= 1.1;
      const x = q.x * W,
        y = top + q.y * h;
      if (k === 'rain') {
        c.strokeStyle = 'rgba(200,220,255,0.35)';
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x - 4 * q.s, y + 16 * q.s);
        c.stroke();
      } else if (k === 'snow') {
        c.fillStyle = 'rgba(255,255,255,0.8)';
        const r = 1.4 + q.s * 1.6;
        c.fillRect(x - r / 2, y - r / 2, r, r);
      } else if (k === 'leaf') {
        c.save();
        c.translate(x, y);
        c.rotate(time * 2 * q.s + q.p);
        c.fillStyle = q.p > 3 ? '#e0782e' : '#f2a640';
        c.beginPath();
        c.moveTo(0, -5);
        c.lineTo(3, 0);
        c.lineTo(0, 5);
        c.lineTo(-3, 0);
        c.fill();
        c.restore();
      } else {
        const tw = 0.5 + 0.5 * Math.sin(time * 3 + q.p * 5);
        c.globalAlpha = k === 'fly' ? 0.25 + tw * 0.6 : 0.5 + tw * 0.4;
        c.fillStyle = k === 'ember' ? '#ffb43c' : k === 'fly' ? '#e6ff9a' : k === 'dust' ? 'rgba(240,210,150,0.8)' : '#c6a0ff';
        const r = k === 'fly' ? 2.2 : 2.6 * q.s;
        c.beginPath();
        c.moveTo(x, y - r);
        c.lineTo(x + r, y);
        c.lineTo(x, y + r);
        c.lineTo(x - r, y);
        c.fill();
        c.globalAlpha = 1;
      }
    }
    c.restore();
  }
  // Lightning at a spot.
  function bolt(x, y) {
    const pts = [];
    let px = x + rr(-0.5, 0.5),
      py = 0;
    const segs = 9;
    for (let i = 0; i <= segs; i++) {
      pts.push([px + rr(-0.35, 0.35), py]);
      py += 9 / segs;
    }
    P({ t: 'bolt', x, y, z: 0, pts, max: 0.28 });
  }
  // Text that floats up from the battlefield.
  function text(x, y, s, col, size) {
    P({ t: 'text', x, y, z: 1.2, vz: 1.2, max: 1.0, s, col: col || '#fff', sz: size || 0.6 });
  }

  // ---------- events from sim
  function onEvents(evs, G) {
    for (const ev of evs) {
      switch (ev.e) {
        case 'play': {
          if (ev.p !== me) {
            plays.push({ card: ev.card, x: ev.x, y: ev.y, life: 0, max: 1.3 });
            if (plays.length > 3) plays.shift();
          } else text(ev.x, ev.y, '-' + CARDS[ev.card].cost, '#ffc24a', 0.7);
          break;
        }
        case 'cast': {
          flying.push({ type: ev.type, sx: ev.sx, sy: ev.sy, x: ev.x, y: ev.y, T: ev.T / TICK, life: 0, owner: ev.owner });
          if (CARDS[ev.type].delay)
            ring(
              ev.x,
              ev.y,
              CARDS[ev.type].rad,
              CARDS[ev.type].rad,
              { zap: '#9ff0ff', blight: '#b6e05a', mend: '#ffd56e', wardrums: '#ff8a5c' }[ev.type] || '#cdf2ff',
              0.2,
              0.08,
            );
          break;
        }
        case 'ready': {
          const e = G.ents.find(q => q.id === ev.id);
          if (e && !e.air) {
            puff(e.x, e.y, 3, '#efe8d6', 0.3, 0.4);
          }
          break;
        }
        case 'storm': {
          const q = ev;
          bolt(q.x, q.y);
          bolt(q.x + 0.2, q.y - 0.1);
          P({ t: 'flash', x: q.x, y: q.y, z: 0.3, max: 0.3, sz: 2.4, col: '#e6f0ff' });
          ring(q.x, q.y, 0.3, 1.8, '#cfe0ff', 0.35, 0.2);
          sparks(q.x, q.y, 12, '#e6f0ff', 1.2, 0.6);
          decals.push({ t: 'scorch', x: q.x, y: q.y, r: 0.9, life: 0, max: 6 });
          shake = Math.max(shake, 3);
          stormFlash = 1;
          break;
        }
        case 'chain': {
          // lightning from the caster's staff through every target, with a kink in each leg
          const pts = [[ev.x, ev.y, 1.15]];
          for (const q of ev.pts) {
            const a = pts[pts.length - 1],
              z = q[2] ? 1.6 : 0.55;
            pts.push([(a[0] + q[0]) / 2 + rr(-0.3, 0.3), (a[1] + q[1]) / 2 + rr(-0.3, 0.3), (a[2] + z) / 2 + rr(0, 0.5)]);
            pts.push([q[0], q[1], z]);
            P({ t: 'flash', x: q[0], y: q[1], z, max: 0.18, sz: 0.8, col: '#bff4ff' });
            sparks(q[0], q[1], 4, '#9ff0ff', 0.9, z);
          }
          P({ t: 'line', x: ev.x, y: ev.y, z: 0, pts, col: '#8ff0ff', w: 1, max: 0.22 });
          break;
        }
        case 'beam': {
          const e = G.ents.find(q => q.id === ev.id),
            t = G.ents.find(q => q.id === ev.tid);
          if (!e) break;
          const v = vis.get(e.id);
          if (v) v.heat = ev.st;
          const z = t && t.air ? 1.6 : t && t.k !== 'troop' ? 1.2 : 0.55,
            col = ['#ffe9a0', '#ffb347', '#ff6a3a'][ev.st];
          P({
            t: 'line',
            x: e.x,
            y: e.y,
            z: 0,
            pts: [
              [e.x, e.y, 2.0],
              [ev.x, ev.y, z],
            ],
            col,
            w: 0.8 + ev.st * 0.7,
            max: 0.42,
            steady: true,
          });
          P({ t: 'flash', x: ev.x, y: ev.y, z, max: 0.2, sz: 0.5 + ev.st * 0.25, col });
          if (ev.st) sparks(ev.x, ev.y, 2 + ev.st * 2, col, 0.9, z);
          break;
        }
        case 'shieldbreak':
          sparks(ev.x, ev.y, 8, '#dfe6ee', 1.1, 0.7);
          puff(ev.x, ev.y, 3, '#c9a37a', 0.3, 0.5);
          text(ev.x, ev.y, 'SHIELD', '#dfe6ee', 0.45);
          break;
        case 'healpulse':
          ring(ev.x, ev.y, 0.3, ev.rad, '#ffd56e', 0.5, 0.1);
          for (let i = 0; i < 5; i++)
            P({
              t: 'spark',
              x: ev.x + rr(-1.5, 1.5),
              y: ev.y + rr(-1.5, 1.5),
              z: 0.1,
              vx: 0,
              vy: 0,
              vz: rr(1.2, 2.4),
              g: -1,
              max: rr(0.5, 0.8),
              sz: rr(0.05, 0.09),
              col: '#ffe9a0',
            });
          break;
        case 'gen':
          text(ev.x, ev.y, '+1', '#ffc24a', 0.8);
          sparks(ev.x, ev.y, 6, '#ffd56e', 0.7, 1.0);
          break;
        case 'summon':
          ring(ev.x, ev.y, 0.3, 1.8, '#b48cff', 0.4, 0.12);
          for (const id of ev.ids) {
            const e = G.ents.find(q => q.id === id);
            if (e) puff(e.x, e.y, 2, '#c6b0ff', 0.3, 0.5);
          }
          break;
        case 'melee': {
          if (ev.kami === 'sprite') {
            for (let i = 0; i < 14; i++) {
              const a = rr(0, TAU),
                v = rr(1, 3.5);
              P({
                t: 'ice',
                x: ev.x,
                y: ev.y,
                z: 0.4,
                vx: Math.cos(a) * v,
                vy: Math.sin(a) * v * 0.7,
                vz: rr(1, 4),
                g: 12,
                max: rr(0.4, 0.8),
                sz: rr(0.06, 0.14),
                rot: rr(0, TAU),
                vr: rr(-8, 8),
                bounce: 1,
              });
            }
            P({ t: 'flash', x: ev.x, y: ev.y, z: 0, max: 0.25, sz: 1.8, col: '#e6f8ff' });
            ring(ev.x, ev.y, 0.3, 1.5, '#e6f8ff', 0.35, 0.2);
          }
          if (ev.kami === 'ramcrew') {
            for (let i = 0; i < 6; i++)
              P({
                t: 'plank',
                x: ev.x,
                y: ev.y,
                z: 0.6,
                vx: rr(-3, 3),
                vy: rr(-2, 2),
                vz: rr(2, 6),
                g: 16,
                max: rr(0.7, 1.2),
                sz: 0.18,
                rot: rr(0, TAU),
                vr: rr(-12, 12),
                bounce: 1,
              });
            shake = Math.max(shake, 4);
          }
          sparks(ev.x, ev.y, ev.big ? 10 : 4, ev.big ? '#bfe6ff' : '#fff3a0', ev.big ? 1.4 : 1, 0.6);
          if (ev.spin) ring(ev.x, ev.y, 0.3, 1.2, '#ffffff', 0.25, 0.1);
          if (ev.big) shake = Math.max(shake, 2.5);
          break;
        }
        case 'impact':
          impactFx(ev);
          break;
        case 'spell':
          spellFx(ev);
          break;
        case 'death': {
          const d = UNITS[ev.card] || {};
          const big = (d.vis || 1) > 1.3;
          if (ev.card === 'egg') {
            debris(ev.x, ev.y, 9, '#ffb84a', 0.8);
            puff(ev.x, ev.y, 4, '#6a5a58', 0.4, 0.8);
          } else if (d.fireproof && ev.card !== 'obsidian') {
            // the lava troops go up in flames
            fire(ev.x, ev.y, big ? 16 : 7, big ? 1 : 0.55, 1.5);
            debris(ev.x, ev.y, big ? 12 : 5, '#4a3c40', big ? 0.9 : 0.6);
            puff(ev.x, ev.y, big ? 7 : 3, '#5a5050', big ? 0.8 : 0.4, 1.2);
          } else if (ev.k === 'bld') {
            debris(ev.x, ev.y, 14, ev.card === 'tomb' ? '#a8a497' : '#7f8a94', 1);
            puff(ev.x, ev.y, 8, '#9a958c', 0.7, 1.2);
            shake = Math.max(shake, 2);
          } else if (ev.card === 'bonehorde' || ev.card === 'skel' || ev.card === 'bomber') {
            for (let i = 0; i < 4; i++)
              P({
                t: 'bone',
                x: ev.x,
                y: ev.y,
                z: 0.4,
                vx: rr(-2, 2),
                vy: rr(-2, 2),
                vz: rr(2, 5),
                g: 16,
                max: rr(0.6, 1.0),
                sz: 0.12,
                rot: rr(0, TAU),
                vr: rr(-10, 10),
                bounce: 1,
              });
            puff(ev.x, ev.y, 2, '#ece6d4', 0.3);
          } else if (ev.card === 'skybomber') {
            puff(ev.x, ev.y, 6, ev.owner === me ? '#7fb4ff' : '#ff8a8a', 0.6, 1);
          } else {
            puff(ev.x, ev.y + (ev.air ? 0 : 0), big ? 10 : 5, '#f0ece4', big ? 0.9 : 0.5, 1.1);
            P({
              t: 'soul',
              x: ev.x,
              y: ev.y,
              z: 0.6,
              vz: 1.4,
              max: 1.0,
              sz: big ? 0.5 : 0.3,
              col: ev.owner === me ? '#9fd0ff' : '#ffb0a0',
            });
          }
          if (ev.air)
            for (let i = 0; i < 4; i++)
              P({
                t: 'feather',
                x: ev.x,
                y: ev.y,
                z: 1.4,
                vx: rr(-1, 1),
                vy: rr(-0.5, 0.5),
                vz: rr(-0.2, 0.6),
                g: 1.2,
                max: 1.2,
                sz: 0.12,
                rot: rr(0, TAU),
                vr: rr(-4, 4),
                col: ev.card === 'whelp' ? '#66c255' : '#5d3a76',
              });
          vis.delete(ev.id);
          break;
        }
        case 'towerdown': {
          explosion(ev.x, ev.y, 2.2, { noDecal: true, smoke: '#c9c0b0' });
          debris(ev.x, ev.y, 30, theme.stone, 1.6);
          debris(ev.x, ev.y, 10, ev.owner === me ? '#2f80ff' : '#ff4545', 1.2);
          for (let i = 0; i < 3; i++) setTimeout(() => puff(ev.x + rr(-1, 1), ev.y + rr(-1, 1), 3, '#d8cfc0', 0.7, 1.1), i * 160);
          shake = Math.max(shake, 9);
          const q0 = PJ(ev.x, ev.y, 2.5);
          crownsFly.push({
            x: q0[0],
            y: q0[1],
            life: 0,
            max: 1.1,
            to: ev.owner === me ? 'enemy' : 'me',
            n: ev.king ? BR.length + 1 : 1,
          });
          banner(
            ev.owner === me ? (ev.king ? 'KING TOWER DESTROYED' : 'TOWER LOST') : ev.king ? 'KING TOWER DOWN!' : 'TOWER DOWN!',
            ev.owner === me ? '#e8604c' : '#4fd1c5',
            1.6,
          );
          break;
        }
        case 'wake': {
          const t = G.ents.find(q => q.k === 'tower' && q.king && q.owner === ev.owner);
          if (t) {
            text(t.x, t.y - (ev.owner === 0 ? 1 : -1) * 0, '!', '#ffd34d', 1.4);
            ring(t.x, t.y, 1, 3, '#ffd34d', 0.5, 0.15);
          }
          break;
        }
        case 'x2':
          banner(G.feat && G.feat.day ? 'NIGHT FALLS · 2× MANA' : '2× MANA', '#ffc24a', 2.2);
          break;
        case 'power': {
          const mine = ev.team === me;
          text(ev.x, ev.y, POWERS[ev.id].n.toUpperCase() + '!', mine ? '#ffe27a' : '#ff9a8a', 0.8);
          ring(ev.x, ev.y, 0.4, ev.id === 'quake' ? 9 : 4, mine ? '#ffe27a' : '#ff9a8a', 0.6, 0.25);
          if (ev.id === 'quake') {
            shake = Math.max(shake, 8);
            for (let i = 0; i < 12; i++) puff(rr(1, 17), ev.team === 0 ? rr(18, 28) : rr(4, 14), 2, '#cdbfa8', 0.5, 0.7);
          }
          break;
        }
        case 'bridgecrack':
          text(ev.x, 16, 'CREAK!', '#ffd34d', 0.7);
          debris(ev.x, 16, 6, '#a87645', 0.7);
          break;
        case 'bridgedown':
          debris(ev.x, 16, 26, '#a87645', 1.3);
          puff(ev.x, 16, 8, theme.lava ? '#ffb070' : '#dff2ff', 0.7, 1);
          ring(ev.x, 16, 0.3, 2.4, theme.water2, 0.5, 0.2);
          text(ev.x, 16, 'BRIDGE DOWN', '#ff9a6a', 0.75);
          shake = Math.max(shake, 6);
          break;
        case 'bridgeup':
          puff(ev.x, 16, 6, '#f3ecd9', 0.5, 0.6);
          text(ev.x, 16, 'REBUILT', '#bfe8a0', 0.6);
          break;
        case 'arenawarn':
          if (ev.k === 'lava') text(BR[ev.lane], 16, 'LAVA!', '#ffb04a', 0.8);
          else banner('SANDSTORM', '#f0c070', 1.4);
          break;
        case 'strike':
          if (ev.kind === 'ice') {
            ring(ev.x, ev.y, 0.3, ev.r, '#bff0ff', 0.5, 0.2);
            P({ t: 'flash', x: ev.x, y: ev.y, z: 0.4, max: 0.25, sz: 2.2, col: '#dff6ff' });
            sparks(ev.x, ev.y, 12, '#dff6ff', 1.2, 0.5);
          } else if (ev.kind === 'fire') explosion(ev.x, ev.y, 1.5, {});
          else {
            debris(ev.x, ev.y, 16, theme.stone, 1.1);
            puff(ev.x, ev.y, 8, '#cdc3b0', 0.7, 1);
            ring(ev.x, ev.y, 0.3, ev.r * 1.2, '#e8dcc0', 0.35, 0.2);
            decals.push({ t: 'scorch', x: ev.x, y: ev.y, r: 1, life: 0, max: 5 });
          }
          shake = Math.max(shake, 4);
          break;
        case 'slam':
          ring(ev.x, ev.y, 0.4, ev.r * 1.2, '#ffe7c0', 0.35, 0.25);
          puff(ev.x, ev.y, 7, '#cdbfa8', 0.6, 0.9);
          debris(ev.x, ev.y, 8, theme.stone, 0.9);
          shake = Math.max(shake, 5);
          break;
        case 'bossphase':
          banner(ev.n === 1 ? 'DRIVEN BACK!' : 'ONE LAST PUSH!', '#ff8a5a', 2);
          ring(ev.x, ev.y, 0.5, 6, '#ff8a5a', 0.7, 0.3);
          shake = Math.max(shake, 9);
          break;
        case 'bossact':
          if (ev.act === 'roar') {
            ring(ev.x, ev.y, 0.5, 5, '#ffd0a0', 0.5, 0.3);
            ring(ev.x, ev.y, 0.2, 3.5, '#ffffff', 0.4, 0.2);
            text(ev.x, ev.y, 'ROAR!', '#ffd34d', 0.9);
            shake = Math.max(shake, 6);
          }
          break;
        case 'ot':
          banner('OVERTIME', '#f2c14e', 2.2);
          setTimeout(() => banner('SUDDEN DEATH', '#e8604c', 1.8), 1500);
          break;
        case 'charge': {
          const e = G.ents.find(q => q.id === ev.id);
          if (e) {
            puff(e.x, e.y, 4, '#e8dcc0', 0.35, 0.3);
            text(e.x, e.y, 'CHARGE!', '#ffd34d', 0.5);
          }
          break;
        }
        case 'chargehit':
          sparks(ev.x, ev.y, 14, '#ffe27a', 1.6);
          ring(ev.x, ev.y, 0.2, 1.4, '#ffe27a', 0.3, 0.15);
          shake = Math.max(shake, 3);
          break;
        case 'pool':
          fire(ev.x, ev.y, ev.r > 1.2 ? 12 : 4, ev.r * 0.7, 1.4);
          ring(ev.x, ev.y, 0.2, ev.r, '#ffb04a', 0.35, 0.16);
          break;
        case 'regen': {
          const v = vis.get(ev.id);
          for (let i = 0; i < 2; i++)
            P({
              t: 'spark',
              x: ev.x + rr(-0.5, 0.5),
              y: ev.y + rr(-0.3, 0.3),
              z: rr(0.3, (v && v.top) || 1.4),
              vx: 0,
              vy: 0,
              vz: rr(0.8, 1.5),
              g: -1,
              max: rr(0.5, 0.8),
              sz: rr(0.06, 0.1),
              col: '#8dff7a',
            });
          break;
        }
        case 'hatch':
          explosion(ev.x, ev.y, 1.8, { noDecal: true, ring: '#ffe27a' });
          ring(ev.x, ev.y, 0.3, 2.2, '#fff0b0', 0.5, 0.2);
          fire(ev.x, ev.y, 14, 0.9, 2.2);
          break;
        case 'spawn': {
          puff(ev.x, ev.y, 4, '#7a6a52', 0.4, 0.6);
          debris(ev.x, ev.y, 4, '#6b5a40', 0.5);
          const v = vis.get(ev.from);
          if (v) v.spawnShake = 1;
          break;
        }
      }
    }
  }
  // The effect when a projectile lands.
  function impactFx(ev) {
    switch (ev.kind) {
      case 'arrow':
      case 'tarrow':
        sparks(ev.x, ev.y, 3, '#fff', 0.6, ev.air ? 1.4 : 0.5);
        break;
      case 'bullet':
        sparks(ev.x, ev.y, 5, '#fff3a0', 0.8, ev.air ? 1.4 : 0.6);
        break;
      case 'spit':
        P({ t: 'flash', x: ev.x, y: ev.y, z: ev.air ? 1.4 : 0.4, max: 0.15, sz: 0.4, col: '#c89cff' });
        break;
      case 'fire':
        explosion(ev.x, ev.y, 0.9, { noDecal: true, ring: '#ffb04a' });
        break;
      case 'orb':
        explosion(ev.x, ev.y, 1.0, { ring: '#ff9a3a' });
        break;
      case 'ember':
        sparks(ev.x, ev.y, 5, '#ffb04a', 0.8, ev.air ? 1.4 : 0.5);
        break;
      case 'lava':
        fire(ev.x, ev.y, 6, 0.6, 1.6);
        debris(ev.x, ev.y, 4, '#4a3c40', 0.6);
        break;
      case 'bomb':
        explosion(ev.x, ev.y, 1.0, { smoke: '#5a5550' });
        break;
      case 'drop':
        explosion(ev.x, ev.y, 1.5, { smoke: '#5a5550' });
        break;
      case 'cball':
      case 'kball':
        sparks(ev.x, ev.y, 6, '#ffd36b', 0.8, 0.5);
        puff(ev.x, ev.y, 2, '#8a847a', 0.3);
        break;
      case 'spear':
        sparks(ev.x, ev.y, 3, '#e8eef4', 0.6, ev.air ? 1.4 : 0.5);
        break;
      case 'hexbolt':
        P({ t: 'flash', x: ev.x, y: ev.y, z: ev.air ? 1.4 : 0.4, max: 0.2, sz: 1.0, col: '#c6a0ff' });
        ring(ev.x, ev.y, 0.2, 1.0, '#b48cff', 0.25, 0.1);
        break;
      case 'lumen':
        P({ t: 'flash', x: ev.x, y: ev.y, z: ev.air ? 1.4 : 0.4, max: 0.18, sz: 0.7, col: '#fff0c4' });
        break;
      case 'rime':
        P({ t: 'flash', x: ev.x, y: ev.y, z: ev.air ? 1.4 : 0.4, max: 0.2, sz: 0.9, col: '#dff6ff' });
        ring(ev.x, ev.y, 0.2, 1.0, '#9fdcff', 0.3, 0.1);
        for (let i = 0; i < 6; i++) {
          const a = rr(0, TAU),
            sp = rr(0.8, 2.2);
          P({
            t: 'ice',
            x: ev.x,
            y: ev.y,
            z: ev.air ? 1.4 : 0.4,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp * 0.7,
            vz: rr(1, 3),
            g: 12,
            max: rr(0.3, 0.6),
            sz: rr(0.05, 0.1),
            rot: rr(0, TAU),
            vr: rr(-8, 8),
          });
        }
        break;
      case 'mbomb':
        explosion(ev.x, ev.y, 1.5, { smoke: '#5a5550' });
        break;
    }
  }
  // The effect when a spell lands.
  function spellFx(ev) {
    const d = CARDS[ev.type];
    switch (ev.type) {
      case 'fireball':
        explosion(ev.x, ev.y, 2.2, { ring: '#ffb04a' });
        ring(ev.x, ev.y, 0.5, d.rad, '#ffcf7a', 0.45, 0.25);
        break;
      case 'rocket':
        explosion(ev.x, ev.y, 2.8, { ring: '#ffe27a', smoke: '#4a4440' });
        ring(ev.x, ev.y, 0.5, d.rad + 0.8, '#ffffff', 0.5, 0.3);
        shake = Math.max(shake, 10);
        break;
      case 'arrows': {
        for (let i = 0; i < 14; i++) {
          const a = rr(0, TAU),
            r = Math.sqrt(Math.random()) * d.rad;
          const x = ev.x + Math.cos(a) * r,
            y = ev.y + Math.sin(a) * r;
          P({ t: 'stuck', x, y, z: 0, max: rr(1.2, 2.0), rot: rr(-0.4, 0.4) });
          if (i % 3 === 0) puff(x, y, 1, '#e6dcc4', 0.2, 0.3);
        }
        ring(ev.x, ev.y, d.rad * 0.6, d.rad, '#fff', 0.25, 0.06);
        break;
      }
      case 'zap': {
        for (let i = 0; i < 3; i++) bolt(ev.x + rr(-0.6, 0.6), ev.y + rr(-0.4, 0.4));
        P({ t: 'flash', x: ev.x, y: ev.y, z: 0, max: 0.2, sz: d.rad * 1.1, col: '#bff6ff' });
        ring(ev.x, ev.y, 0.2, d.rad, '#9ff0ff', 0.3, 0.2);
        sparks(ev.x, ev.y, 14, '#c9f7ff', 1.5);
        shake = Math.max(shake, 3);
        break;
      }
      case 'freeze': {
        decals.push({ t: 'frost', x: ev.x, y: ev.y, r: d.rad, life: 0, max: d.frz });
        for (let i = 0; i < 26; i++) {
          const a = rr(0, TAU),
            v = rr(1, 4);
          P({
            t: 'ice',
            x: ev.x,
            y: ev.y,
            z: 0.3,
            vx: Math.cos(a) * v,
            vy: Math.sin(a) * v * 0.7,
            vz: rr(1, 5),
            g: 12,
            max: rr(0.5, 1.0),
            sz: rr(0.08, 0.18),
            rot: rr(0, TAU),
            vr: rr(-8, 8),
            bounce: 1,
          });
        }
        P({ t: 'flash', x: ev.x, y: ev.y, z: 0, max: 0.3, sz: d.rad * 1.2, col: '#e6f8ff' });
        ring(ev.x, ev.y, 0.4, d.rad, '#e6f8ff', 0.5, 0.25);
        break;
      }
      case 'blight': {
        for (let i = 0; i < 9; i++) {
          const a = rr(0, TAU),
            r = Math.sqrt(Math.random()) * d.rad;
          P({
            t: 'smoke',
            x: ev.x + Math.cos(a) * r,
            y: ev.y + Math.sin(a) * r,
            z: rr(0, 0.4),
            vx: rr(-0.3, 0.3),
            vy: rr(-0.3, 0.3),
            vz: rr(0.1, 0.5),
            max: rr(0.9, 1.4),
            sz: rr(0.35, 0.6),
            grow: 1.2,
            col: i % 3 ? '#9fc25a' : '#7a5a9a',
          });
        }
        if (ev.wave === 0)
          decals.push({ t: 'frost', x: ev.x, y: ev.y, r: d.rad, life: 0, max: (d.waves * d.waveT) / TICK, col: '#6f8f3a' });
        ring(ev.x, ev.y, d.rad * 0.85, d.rad, '#b6e05a', 0.5, 0.08);
        break;
      }
      case 'wardrums': {
        ring(ev.x, ev.y, 0.4, d.rad, ev.wave % 2 ? '#ffb347' : '#ff6a4a', 0.45, 0.14);
        if (ev.wave === 0) {
          decals.push({
            t: 'frost',
            x: ev.x,
            y: ev.y,
            r: d.rad,
            life: 0,
            max: (d.waves * d.waveT) / TICK,
            col: '#c9482f',
            edge: '#ff8a5c',
          });
          text(ev.x, ev.y, 'CHARGE!', '#ffb347', 0.65);
          shake = Math.max(shake, 2);
        }
        break;
      }
      case 'mend': {
        for (let i = 0; i < 10; i++) {
          const a = rr(0, TAU),
            r = Math.sqrt(Math.random()) * d.rad;
          P({
            t: 'spark',
            x: ev.x + Math.cos(a) * r,
            y: ev.y + Math.sin(a) * r,
            z: 0.1,
            vx: 0,
            vy: 0,
            vz: rr(1.5, 3),
            g: -1,
            max: rr(0.6, 1.0),
            sz: rr(0.06, 0.11),
            col: i % 2 ? '#ffd56e' : '#fff0c4',
          });
        }
        ring(ev.x, ev.y, 0.3, d.rad, '#ffd56e', 0.45, 0.15);
        if (ev.wave === 0) text(ev.x, ev.y, 'HEAL', '#ffd56e', 0.6);
        break;
      }
      case 'gobdrop': {
        for (let i = 0; i < 8; i++)
          P({
            t: 'plank',
            x: ev.x,
            y: ev.y,
            z: 0.6,
            vx: rr(-3, 3),
            vy: rr(-2, 2),
            vz: rr(2, 6),
            g: 16,
            max: rr(0.7, 1.2),
            sz: 0.18,
            rot: rr(0, TAU),
            vr: rr(-12, 12),
            bounce: 1,
          });
        puff(ev.x, ev.y, 6, '#d9cdb0', 0.5, 0.8);
        ring(ev.x, ev.y, 0.3, 1.6, '#fff', 0.3, 0.1);
        break;
      }
    }
  }
  // Big message across the screen.
  function banner(s, col, dur) {
    banners.push({ s, col, life: 0, max: dur || 1.6 });
  }
  // Emote speech bubble.
  function bubble(owner, s) {
    bubbles.push({ owner, s, life: 0, max: 2.6 });
  }

  // ---------- main battle frame
  function frame(G, alpha, dt, ui) {
    checkSize();
    if (mode3d) return frame3d(G, alpha, dt, ui);
    time += dt;
    me = ui.me;
    flip = me === 1;
    theme = THEMES[ui.theme] || THEMES.meadow;
    themeId = ui.theme;
    Sim.useLanes(G);
    if (!ground || groundKey !== themeId + flip + W + H + BR.length) buildGround();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    // shake
    let sx = 0,
      sy = 0;
    if (shake > 0.05 && ui.shake !== false) {
      sx = rr(-1, 1) * shake;
      sy = rr(-1, 1) * shake;
      shake *= Math.pow(0.0015, dt);
    } else shake = 0;
    c.save();
    c.translate(sx, sy);
    c.drawImage(ground, -sx * 0, 0, W, H);
    water(G);
    // decals
    for (let i = decals.length - 1; i >= 0; i--) {
      const d = decals[i];
      d.life += dt;
      if (d.life >= d.max) {
        decals.splice(i, 1);
        continue;
      }
      drawDecal(d);
    }
    for (const q of G.pools || []) {
      const k = poolSize(q);
      for (const [f, col] of [
        [1, '#4a2018'],
        [0.9, '#e8501a'],
        [0.6, '#ffb030'],
      ]) {
        c.fillStyle = col;
        c.beginPath();
        c.ellipse(X(q.x), Y(q.y), q.r * S * k * f, q.r * S * k * f * 0.9, 0, 0, TAU);
        c.fill();
      }
    }
    embers(G, dt);
    for (const s of ui.spots || []) {
      c.fillStyle = 'rgba(255,211,77,0.35)';
      c.strokeStyle = '#fff0b0';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(X(s.x), Y(s.y), s.r * S * (1 + 0.06 * Math.sin(time * 5)), 0, TAU);
      c.fill();
      c.stroke();
    }
    if (ui.drag && ui.drag.overArena && ui.drag.def.type !== 'spell' && !ui.drag.def.anywhere) zoneOverlay(G);
    field2d(G);
    // ruins
    for (const r of G.ruins) drawRuin(r);
    // shadows
    const list = [];
    for (const e of G.ents) {
      const v = updVis(e, G, alpha, dt);
      if (e.owner !== me && Sim.hidden(G, e)) continue;
      list.push({ e, v });
      shadow(e, v);
    }
    // sort ground then air by screen y
    list.sort((a, b) => a.e.air - b.e.air || a.v.sy - b.v.sy);
    for (const it of list) drawEnt(it.e, it.v, G);
    drawProjs(G, alpha);
    drawFlying(dt);
    drawParts(dt);
    const [dusk2, night2] = skyOf(G);
    if (dusk2 + night2 > 0) {
      c.fillStyle = night2 > 0 ? `rgba(12,16,60,${(night2 * 0.42).toFixed(3)})` : `rgba(240,120,50,${(dusk2 * 0.16).toFixed(3)})`;
      c.fillRect(0, 0, W, H);
    }
    sandOverlay(G, dt);
    for (const it of list) bars(it.e, it.v, G);
    drawPlays(dt);
    if (ui.drag && ui.drag.overArena) ghost(G, ui.drag);
    c.restore();
    if (!ui.noHud) hud(G, ui, dt);
  }

  // 2D view: the river.
  function water(G) {
    const ry = Math.min(Y(RY0), Y(RY1));
    c.save();
    c.beginPath();
    c.rect(ox, ry, AW * S, 2 * S);
    c.clip();
    c.strokeStyle = theme.water2;
    c.lineWidth = Math.max(1, S * 0.07);
    c.globalAlpha = theme.lava ? 0.55 : 0.45;
    for (let k = 0; k < 7; k++) {
      const yy = ry + S * (0.25 + k * 0.26),
        off = (time * (k % 2 ? 0.6 : -0.45) * S + k * 37) % (S * 3);
      c.beginPath();
      for (let x0 = ox - S * 3 + off; x0 < ox + AW * S + S; x0 += S * 3) {
        c.moveTo(x0, yy);
        c.quadraticCurveTo(x0 + S * 0.4, yy - S * 0.12, x0 + S * 0.8, yy);
      }
      c.stroke();
    }
    if (theme.lava) {
      c.globalAlpha = 0.25 + Math.sin(time * 2) * 0.08;
      c.fillStyle = '#ffd04a';
      c.fillRect(ox, ry, AW * S, 2 * S);
    }
    c.restore();
    // bridges over animated water
    for (const bx of BR) {
      const st = G && G.br && G.br[BR.indexOf(bx)];
      if (st && st.d > 0) {
        c.fillStyle = theme.water;
        c.fillRect(X(bx) - S * (BRW + 0.3), ry, S * (BRW * 2 + 0.6), 2 * S);
        continue;
      }
      const bx0 = X(bx) - S * (BRW + 0.05),
        bw = S * (BRW * 2 + 0.1),
        by0 = ry - S * 0.45,
        bh = 2 * S + S * 0.9;
      c.fillStyle = theme.ice ? '#c9b49a' : '#a87645';
      c.fillRect(bx0, by0, bw, bh);
      c.strokeStyle = 'rgba(60,35,15,0.6)';
      c.lineWidth = Math.max(1, S * 0.05);
      for (let k = 0; k <= 8; k++) {
        c.beginPath();
        c.moveTo(bx0, by0 + (k * bh) / 8);
        c.lineTo(bx0 + bw, by0 + (k * bh) / 8);
        c.stroke();
      }
      c.fillStyle = '#7a5028';
      c.fillRect(bx0 - S * 0.12, by0 - S * 0.1, S * 0.2, bh + S * 0.2);
      c.fillRect(bx0 + bw - S * 0.08, by0 - S * 0.1, S * 0.2, bh + S * 0.2);
      if (st && st.w > 0) {
        c.fillStyle = `rgba(30,15,10,${(Math.min(1, st.w / BRIDGE.cap) * (st.c > 0 ? 0.6 + Math.sin(time * 30) * 0.2 : 0.4)).toFixed(2)})`;
        c.fillRect(bx0, by0, bw, bh);
      }
    }
  }
  // 2D view: thickets, spots about to be struck, and lava on a bridge.
  function field2d(G) {
    const disc = (x, y, r, col) => {
      c.fillStyle = col;
      c.beginPath();
      c.arc(X(x), Y(y), r * S, 0, TAU);
      c.fill();
    };
    if (G.feat && G.feat.arena && G.arena === 'forest')
      for (const [x, y] of THICKETS) disc(x, y, THICKET_R, 'rgba(30,80,40,0.45)');
    for (const m of G.marks || []) {
      const col = { rock: '30,20,16', fire: '255,90,30', ice: '150,220,255' }[m.kind];
      disc(m.x, m.y, m.r, `rgba(${col},0.25)`);
      disc(m.x, m.y, m.r * (1 - m.t / m.T), `rgba(${col},0.45)`);
    }
    if (G.fx && G.fx.k === 'lava') {
      c.fillStyle = `rgba(255,110,30,${G.fx.on ? 0.85 : 0.35 + 0.2 * Math.sin(time * 12)})`;
      c.fillRect(X(BR[G.fx.lane]) - S * 1.6, Math.min(Y(RY0), Y(RY1)), S * 3.2, 2 * S);
    }
  }
  // The badge for the time of day: a sun or a moon.
  function sunMoon(x, y, r, night) {
    c.fillStyle = night ? '#cfd8ff' : '#ffd04a';
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
    if (night) {
      c.fillStyle = UI.ink;
      c.beginPath();
      c.arc(x + r * 0.45, y - r * 0.25, r * 0.8, 0, TAU);
      c.fill();
    } else {
      c.strokeStyle = '#ffd04a';
      c.lineWidth = Math.max(1, r * 0.25);
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8;
        c.beginPath();
        c.moveTo(x + Math.cos(a) * r * 1.25, y + Math.sin(a) * r * 1.25);
        c.lineTo(x + Math.cos(a) * r * 1.65, y + Math.sin(a) * r * 1.65);
        c.stroke();
      }
    }
  }
  // 2D view: a mark on the ground.
  function drawDecal(d) {
    const f = 1 - d.life / d.max;
    if (d.t === 'scorch') {
      c.save();
      c.globalAlpha = 0.35 * f;
      c.fillStyle = '#2a1e18';
      c.beginPath();
      c.ellipse(X(d.x), Y(d.y), d.r * S, d.r * S * 0.75, 0, 0, TAU);
      c.fill();
      c.restore();
    } else if (d.t === 'frost') {
      c.save();
      const a = Math.min(1, d.life * 4) * Math.min(1, (d.max - d.life) * 2);
      c.globalAlpha = 0.35 * a;
      c.fillStyle = d.col || '#d8f6ff';
      c.beginPath();
      c.arc(X(d.x), Y(d.y), d.r * S, 0, TAU);
      c.fill();
      c.globalAlpha = 0.6 * a;
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2;
      c.stroke();
      for (let i = 0; i < 8; i++) {
        const an = (i / 8) * TAU + 0.3;
        c.beginPath();
        c.moveTo(X(d.x), Y(d.y));
        c.lineTo(X(d.x) + Math.cos(an) * d.r * S * 0.9, Y(d.y) + Math.sin(an) * d.r * S * 0.9);
        c.stroke();
      }
      c.restore();
    }
  }
  // 2D view: tints the tiles where you can't deploy.
  function zoneOverlay(G) {
    c.save();
    c.fillStyle = 'rgba(255,40,40,0.22)';
    for (let j = 0; j < AH; j++)
      for (let i = 0; i < AW; i++) {
        const wx = i + 0.5,
          wy = j + 0.5;
        if (!Sim.canDeploy(G, me, 'knight', wx, wy) && !Sim.inTowerFoot(G, wx, wy)) {
          c.fillRect(X(i), flip ? Y(j + 1) : Y(j), S, S);
        }
      }
    c.restore();
  }
  // 2D view: a fallen tower.
  function drawRuin(r) {
    const x = X(r.x),
      y = Y(r.y),
      s = S * (r.king ? 1.35 : 1.05);
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.25)';
    c.beginPath();
    c.ellipse(x, y + s * 0.2, s * 1.1, s * 0.45, 0, 0, TAU);
    c.fill();
    const rnd = srand(r.lane * 31 + r.owner * 7 + 3);
    for (let i = 0; i < 9; i++) {
      c.fillStyle = Art.shade(theme.stone, (rnd() - 0.6) * 0.4);
      const a = rnd() * TAU,
        d = rnd() * s * 0.8;
      c.beginPath();
      c.ellipse(
        x + Math.cos(a) * d,
        y + Math.sin(a) * d * 0.5,
        s * (0.2 + rnd() * 0.25),
        s * (0.12 + rnd() * 0.15),
        rnd(),
        0,
        TAU,
      );
      c.fill();
    }
    c.fillStyle = r.owner === me ? '#1b4cc2' : '#b81d2b';
    c.fillRect(x - s * 0.1, y - s * 0.6, s * 0.06, s * 0.6);
    c.beginPath();
    c.moveTo(x - s * 0.04, y - s * 0.6);
    c.lineTo(x + s * 0.35, y - s * 0.48);
    c.lineTo(x - s * 0.04, y - s * 0.36);
    c.fill();
    c.restore();
  }

  // visual state
  function updVis(e, G, a, dt) {
    let v = vis.get(e.id);
    let ix = e.px + (e.x - e.px) * a,
      iy = e.py + (e.y - e.py) * a;
    // ease towards the simulated spot, so small shoves and turns in a crowd don't show as twitches
    if (v && e.k === 'troop' && Math.abs(ix - v.lx) + Math.abs(iy - v.ly) < 1.5) {
      const k = 1 - Math.exp(-dt * 20);
      ix = v.lx + (ix - v.lx) * k;
      iy = v.ly + (iy - v.ly) * k;
    }
    if (!v) {
      v = {
        w: Math.random() * 6,
        fx: 0,
        fy: e.owner === me ? -1 : 1,
        mv: 0,
        flash: 0,
        hitT: e.hitT,
        lx: ix,
        ly: iy,
        seed: Math.random() * 10,
        landed: e.deploy <= 0,
        born: time,
        hpShow: 0,
        spawnShake: 0,
      };
      vis.set(e.id, v);
    }
    const dx = ix - v.lx,
      dy = iy - v.ly,
      dd = Math.sqrt(dx * dx + dy * dy);
    v.lx = ix;
    v.ly = iy;
    if (dt > 0) {
      const sp = dd / dt;
      v.mv += ((sp > 0.25 ? 1 : 0) - v.mv) * Math.min(1, dt * 10);
    }
    v.w += dd * 6.5;
    // facing (screen space)
    let fx = e.fx || 0,
      fy = e.fy || 0;
    if (flip) fy = -fy;
    const fl = Math.sqrt(fx * fx + fy * fy);
    if (fl > 1e-4) {
      fx /= fl;
      fy /= fl;
      v.fx += (fx - v.fx) * Math.min(1, dt * 12);
      v.fy += (fy - v.fy) * Math.min(1, dt * 12);
    }
    if (e.hitT !== v.hitT) {
      v.hitT = e.hitT;
      v.flash = 1;
      v.hpShow = 3;
    }
    v.flash = Math.max(0, v.flash - dt * 7);
    v.hpShow = Math.max(0, v.hpShow - dt);
    v.spawnShake = Math.max(0, (v.spawnShake || 0) - dt * 3);
    v.x = X(ix);
    v.sy = Y(iy);
    v.wx = ix;
    v.wy = iy;
    // attack phases
    v.q = e.wind > 0 ? Math.min(1, Math.max(0.001, (e.windT - e.wind + a) / e.windT)) : 0;
    const since = (G.tick - 1 - e.last + a) / TICK;
    v.rec = e.last < 0 ? 1 : Math.min(1, Math.max(0, since / (e.proj ? 0.32 : 0.4)));
    if (e.k === 'tower') {
      v.rec = e.last < 0 ? 1 : Math.min(1, Math.max(0, since / 0.3));
      v.q = e.tgt && e.cd > 0 ? Math.max(0, 1 - e.cd / (e.hsT * 0.7)) : 0;
    }
    if (e.deploy > 0) {
      v.dp = 1 - (e.deploy - a) / e.deployT;
    } else {
      v.dp = 1;
      if (!v.landed) {
        v.landed = true;
      }
    }
    return v;
  }
  // 2D view: the shadow under a unit.
  function shadow(e, v) {
    const d = UNITS[e.card] || {};
    let r = e.k === 'tower' ? e.r * 0.85 : e.k === 'bld' ? e.r * 0.8 : e.r * 1.05 * Math.max(0.9, d.vis || 1);
    let al = 0.28;
    if (e.air) {
      al = 0.18;
      r *= 0.9;
    }
    if (e.deploy > 0 && v.dp < 0.3) al *= v.dp / 0.3;
    c.fillStyle = 'rgba(0,0,0,' + al + ')';
    c.beginPath();
    c.ellipse(v.x, v.sy + S * 0.05, r * S, r * S * 0.45, 0, 0, TAU);
    c.fill();
    if (e.deploy > 0 && e.k !== 'tower') {
      // deploy timer ring
      c.strokeStyle = e.owner === me ? 'rgba(120,190,255,0.9)' : 'rgba(255,120,120,0.9)';
      c.lineWidth = 2;
      c.beginPath();
      c.ellipse(v.x, v.sy + S * 0.05, r * S * 1.1, r * S * 0.5, 0, -Math.PI / 2, -Math.PI / 2 + TAU * v.dp);
      c.stroke();
    }
  }
  // 2D view: one unit, building or tower.
  function drawEnt(e, v, G) {
    const team = Art.TEAMS[e.owner === me ? 0 : 1];
    const t = time;
    if (e.k === 'tower') {
      const st = {
        team,
        t,
        w: 0,
        mv: 0,
        q: v.q,
        rec: v.rec,
        back: false,
        seed: e.id,
        flash: v.flash * 0.6,
        frz: e.frz > 0,
        awake: !e.king || G.players[e.owner].awake,
        mirror: v.fx < 0,
      };
      // aim angle for king cannon in screen space
      st.aim = Math.atan2(v.fy, v.fx);
      const k = S * (e.king ? 1.25 : 1.05);
      const bimg = towerBase(e.king, e.owner === me ? 0 : 1, k);
      c.drawImage(bimg, v.x - 1.6 * k, v.sy + S * 0.5 - 2.3 * k, 3.2 * k, 3.1 * k);
      if (v.flash > 0.05) {
        c.save();
        c.globalAlpha = v.flash * 0.35;
        c.globalCompositeOperation = 'lighter';
        c.drawImage(bimg, v.x - 1.6 * k, v.sy + S * 0.5 - 2.3 * k, 3.2 * k, 3.1 * k);
        c.restore();
      }
      c.save();
      c.translate(v.x, v.sy + S * 0.5);
      c.scale(k, k);
      st.part = 'top';
      if (e.king) Art.kingTower(c, team, st);
      else Art.princessTower(c, team, st);
      c.restore();
      if (e.frz > 0) iceOverlay(v.x, v.sy - S * 0.8, S * 1.6);
      return;
    }
    const d = UNITS[e.card] || {};
    const art = d.art || e.card;
    let z = 0;
    if (e.air) z = 1.35 + Math.sin(t * 2 + v.seed) * 0.12;
    if (e.card === 'boar' && e.y > RY0 - 0.2 && e.y < RY1 + 0.2 && e.deploy <= 0) {
      const f = Math.min(1, Math.max(0, (e.y - (RY0 - 0.2)) / 2.4));
      z = Math.sin(f * Math.PI) * 1.6;
    }
    let alpha = 1,
      drop = 0,
      sq = 1;
    if (e.deploy > 0) {
      alpha = 0.55 + 0.25 * Math.sin(t * 10);
      if (v.dp < 0.28) {
        const f = v.dp / 0.28;
        drop = (1 - f) * (1 - f) * 5;
        alpha = Math.min(1, f * 2);
      } else if (v.dp < 0.4) {
        const f = (v.dp - 0.28) / 0.12;
        sq = 1 - Math.sin(f * Math.PI) * 0.18;
        if (!v.dust) {
          v.dust = true;
          puff(e.x, e.y, 4, '#eee6d2', 0.3, 0.3);
          ring(e.x, e.y, 0.2, 0.9, '#ffffff', 0.25, 0.08);
        }
      }
    }
    // charge dust
    if (e.chg && Math.random() < 0.5)
      P({
        t: 'smoke',
        x: e.x + rr(-0.2, 0.2),
        y: e.y + rr(-0.2, 0.2),
        z: 0.05,
        vx: 0,
        vy: 0,
        vz: 0.3,
        max: 0.4,
        sz: 0.25,
        grow: 1.4,
        col: '#e8dcc0',
      });
    const scale = S * 1.8 * (d.vis || 1);
    const back = v.fy < -0.35 && Math.abs(v.fy) > Math.abs(v.fx) * 0.6;
    const st = {
      team,
      t,
      w: v.w,
      mv: e.deploy > 0 ? 0 : v.mv,
      q: v.q,
      rec: v.rec,
      back,
      seed: v.seed,
      flash: v.flash,
      frz: e.frz > 0,
      chg: e.chg,
      spawnShake: v.spawnShake,
      heat: e.tgt && e.ramp ? v.heat || 0 : 0,
    };
    if (e.k === 'bld') st.aim = Math.atan2(v.fy, v.fx);
    for (const [on, col] of [
      [e.burn > 0, 'rgba(255,140,30,0.55)'],
      [e.rage > 0, 'rgba(255,90,42,0.5)'],
      [e.slow > 0, 'rgba(159,220,255,0.6)'],
    ])
      if (on) {
        c.fillStyle = col;
        c.beginPath();
        c.ellipse(v.x, v.sy, S * (e.r * 1.5 + 0.2), S * (e.r * 1.5 + 0.2) * 0.6, 0, 0, TAU);
        c.fill();
      }
    if (e.frz > 0 || e.stun > 0) {
      st.mv = 0;
      st.t = v.frT !== undefined ? v.frT : (v.frT = t);
    } else v.frT = undefined;
    c.save();
    c.globalAlpha = alpha;
    c.translate(v.x, v.sy - (z + drop) * S);
    if (e.k !== 'bld' && v.fx < -0.05) c.scale(-1, 1);
    c.scale(scale, scale * sq);
    Art.setOutline(quality === 2 && scale > 27);
    Art.unit(c, art, st);
    Art.setOutline(quality === 2);
    c.restore();
    if (e.shield > 0) {
      // a shield in front of the unit, until it breaks
      c.fillStyle = team.main;
      c.strokeStyle = '#dfe6ee';
      c.lineWidth = Math.max(1, S * 0.05);
      c.beginPath();
      c.rect(v.x - S * 0.42 * (d.vis || 1), v.sy - (z + 0.75) * S * (d.vis || 1), S * 0.3, S * 0.5);
      c.fill();
      c.stroke();
    }
    if (e.frz > 0) iceOverlay(v.x, v.sy - (z + 0.5) * S * (d.vis || 1), S * 1.2 * (d.vis || 1));
    if (e.stun > 0) stars(v.x, v.sy - (z + 1.4 * (d.vis || 1)) * S);
  }
  const baseCache = new Map();
  // 2D view: the part of a tower that never moves, cached.
  function towerBase(king, ti, k) {
    const key = (king ? 'k' : 'p') + ti + '|' + Math.round(k * dpr * 10) + '|' + quality;
    let b = baseCache.get(key);
    if (b) return b;
    b = document.createElement('canvas');
    const px = k * dpr;
    b.width = Math.ceil(3.2 * px);
    b.height = Math.ceil(3.1 * px);
    const x = b.getContext('2d');
    x.scale(px, px);
    x.translate(1.6, 2.3);
    const st = { team: Art.TEAMS[ti], t: 0, part: 'base', seed: 0 };
    if (king) Art.kingTower(x, Art.TEAMS[ti], st);
    else Art.princessTower(x, Art.TEAMS[ti], st);
    if (baseCache.size > 24) baseCache.clear();
    baseCache.set(key, b);
    return b;
  }
  // 2D view: ice over a frozen unit.
  function iceOverlay(x, y, s) {
    c.save();
    c.globalAlpha = 0.45;
    c.fillStyle = '#d8f4ff';
    Art.RR(c, x - s * 0.5, y - s * 0.55, s, s * 1.05, s * 0.15);
    c.fill();
    c.globalAlpha = 0.8;
    c.strokeStyle = '#ffffff';
    c.lineWidth = 1.5;
    c.stroke();
    c.beginPath();
    c.moveTo(x - s * 0.3, y - s * 0.4);
    c.lineTo(x - s * 0.1, y - s * 0.15);
    c.stroke();
    c.restore();
  }
  // Stars circling a stunned unit.
  function stars(x, y) {
    for (let i = 0; i < 3; i++) {
      const a = time * 5 + (i * TAU) / 3;
      drawStar(x + Math.cos(a) * S * 0.4, y + Math.sin(a) * S * 0.15, S * 0.12, '#fff36b');
    }
  }
  // One star.
  function drawStar(x, y, r, col) {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU - Math.PI / 2,
        rr2 = i % 2 ? r * 0.45 : r;
      c.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2);
    }
    c.closePath();
    c.fillStyle = col;
    c.fill();
  }

  // 2D view: health bars.
  function bars(e, v, G) {
    const mine = e.owner === me;
    if (e.k === 'tower') {
      const w = S * (e.king ? 3.0 : 2.4),
        h = Math.max(6, S * 0.36);
      const x = v.x - w / 2,
        y = v.sy + (mine ? S * (e.king ? 1.55 : 1.25) : -S * (e.king ? 3.3 : 2.85));
      c.fillStyle = 'rgba(0,0,0,0.55)';
      Art.RR(c, x - 2, y - 2, w + 4, h + 4, h * 0.5);
      c.fill();
      const f = Math.max(0, e.hp / e.maxHp);
      c.fillStyle = mine ? '#3e8cff' : '#ff4b4b';
      Art.RR(c, x, y, Math.max(h, w * f), h, h * 0.45);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.35)';
      c.fillRect(x + 2, y + 1, Math.max(0, w * f - 4), h * 0.3);
      c.font = `900 ${Math.round(h * 0.95)}px ${FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineWidth = 3;
      c.strokeStyle = 'rgba(0,0,0,0.7)';
      c.strokeText(Math.ceil(e.hp), v.x, y + h / 2 + 1);
      c.fillStyle = '#fff';
      c.fillText(Math.ceil(e.hp), v.x, y + h / 2 + 1);
      return;
    }
    if (e.hp >= e.maxHp && e.k !== 'bld') return;
    const d = UNITS[e.card] || {};
    const w = S * Math.max(0.8, Math.min(1.8, e.r * 2.2)),
      h = Math.max(3, S * 0.16);
    const z = e.air ? 1.35 : 0;
    const x = v.x - w / 2,
      y = v.sy - (z + 1.75 * (d.vis || 1) + 0.25) * S;
    c.fillStyle = 'rgba(0,0,0,0.6)';
    c.fillRect(x - 1, y - 1, w + 2, h + 2);
    c.fillStyle = mine ? '#4a9aff' : '#ff5555';
    c.fillRect(x, y, w * Math.max(0, e.hp / e.maxHp), h);
  }

  // 2D view: projectiles.
  function drawProjs(G, a) {
    for (const p of G.projs) {
      const dx = p.tx - p.x,
        dy = p.ty - p.y,
        rem = Math.sqrt(dx * dx + dy * dy);
      const st = p.spd * DT * a;
      let ix = p.x,
        iy = p.y;
      if (rem > 1e-4) {
        const m = Math.min(st, rem);
        ix += (dx / rem) * m;
        iy += (dy / rem) * m;
      }
      const prog = Math.min(1, Math.max(0, 1 - (rem - st) / p.d0));
      const sx = X(ix),
        sy0 = Y(iy);
      const ang = Math.atan2(flip ? -dy : dy, dx);
      const startZ = p.kind === 'tarrow' ? 2.6 : p.kind === 'kball' ? 2.8 : 0.9;
      let z = startZ * (1 - prog) + 0.5 * prog;
      if (p.kind === 'bomb' || p.kind === 'cball' || p.kind === 'kball' || p.kind === 'orb')
        z += Math.sin(prog * Math.PI) * Math.min(2.5, p.d0 * 0.35);
      if (p.kind === 'mbomb') z += Math.sin(prog * Math.PI) * Math.min(5, p.d0 * 0.45);
      if (p.kind === 'drop') {
        const f = p.fall / 8;
        z = 1.3 * Math.max(0, Math.min(1, f));
      }
      const sy = sy0 - z * S;
      c.save();
      switch (p.kind) {
        case 'arrow':
        case 'tarrow':
        case 'spear': {
          c.translate(sx, sy);
          c.rotate(ang);
          c.strokeStyle = '#d8c08a';
          c.lineWidth = Math.max(1.5, S * 0.06);
          c.beginPath();
          c.moveTo(-S * 0.4, 0);
          c.lineTo(S * 0.25, 0);
          c.stroke();
          c.fillStyle = '#e8eef4';
          c.beginPath();
          c.moveTo(S * 0.38, 0);
          c.lineTo(S * 0.2, -S * 0.08);
          c.lineTo(S * 0.2, S * 0.08);
          c.fill();
          c.fillStyle = p.owner === me ? '#5fa8ff' : '#ff6b6b';
          c.fillRect(-S * 0.42, -S * 0.06, S * 0.12, S * 0.12);
          break;
        }
        case 'bullet': {
          c.translate(sx, sy);
          c.rotate(ang);
          c.fillStyle = '#fff7c0';
          c.fillRect(-S * 0.35, -1.5, S * 0.5, 3);
          c.globalAlpha = 0.4;
          c.fillRect(-S * 0.8, -1, S * 0.5, 2);
          break;
        }
        case 'hexbolt':
        case 'rime':
        case 'lumen':
        case 'spit': {
          c.fillStyle = { hexbolt: '#c6a0ff', rime: '#bfe9ff', lumen: '#ffe08a' }[p.kind] || '#b07aff';
          c.beginPath();
          c.arc(sx, sy, S * 0.12, 0, TAU);
          c.fill();
          c.globalAlpha = 0.4;
          c.beginPath();
          c.arc(sx, sy, S * 0.22, 0, TAU);
          c.fill();
          break;
        }
        case 'fire':
        case 'ember':
        case 'lava':
        case 'orb': {
          if (Math.random() < 0.7) P({ t: 'fire', x: ix, y: iy, z, vx: 0, vy: 0, vz: 0.2, max: 0.25, sz: 0.25, grow: -1 });
          const g = c.createRadialGradient(sx, sy, 1, sx, sy, S * 0.35);
          g.addColorStop(0, '#fffbe0');
          g.addColorStop(0.4, '#ffc040');
          g.addColorStop(1, 'rgba(255,80,20,0)');
          c.fillStyle = g;
          c.beginPath();
          c.arc(sx, sy, S * 0.35, 0, TAU);
          c.fill();
          break;
        }
        case 'bomb':
        case 'drop':
        case 'mbomb': {
          c.fillStyle = 'rgba(0,0,0,0.25)';
          c.beginPath();
          c.ellipse(sx, sy0, S * 0.18, S * 0.08, 0, 0, TAU);
          c.fill();
          c.fillStyle = '#2f3238';
          c.beginPath();
          c.arc(sx, sy, S * (p.kind === 'drop' ? 0.24 : 0.17), 0, TAU);
          c.fill();
          c.fillStyle = '#ffd04a';
          c.beginPath();
          c.arc(sx + S * 0.1, sy - S * 0.18, S * 0.06 * (0.7 + Math.random() * 0.6), 0, TAU);
          c.fill();
          break;
        }
        case 'cball':
        case 'kball': {
          c.fillStyle = 'rgba(0,0,0,0.25)';
          c.beginPath();
          c.ellipse(sx, sy0, S * 0.15, S * 0.07, 0, 0, TAU);
          c.fill();
          c.fillStyle = '#2a2c31';
          c.beginPath();
          c.arc(sx, sy, S * 0.16, 0, TAU);
          c.fill();
          c.fillStyle = 'rgba(255,255,255,0.4)';
          c.beginPath();
          c.arc(sx - S * 0.05, sy - S * 0.05, S * 0.05, 0, TAU);
          c.fill();
          break;
        }
      }
      c.restore();
    }
  }

  // 2D view: spells in flight.
  function drawFlying(dt) {
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i];
      f.life += dt;
      const p = Math.min(1, f.life / Math.max(0.05, f.T));
      if (p >= 1) {
        flying.splice(i, 1);
        continue;
      }
      if (CARDS[f.type].delay) continue;
      const wx = f.sx + (f.x - f.sx) * p,
        wy = f.sy + (f.y - f.sy) * p;
      const dist = Math.hypot(f.x - f.sx, f.y - f.sy);
      const z = Math.sin(p * Math.PI) * Math.min(6, dist * 0.35) + (1 - p) * 2.5;
      const sx = X(wx),
        sy = Y(wy) - z * S;
      // target telegraph
      c.save();
      c.globalAlpha = 0.25 + 0.15 * Math.sin(time * 12);
      c.strokeStyle = f.owner === me ? '#9fd0ff' : '#ffb0a0';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(X(f.x), Y(f.y), (CARDS[f.type].rad || 1) * S, 0, TAU);
      c.stroke();
      c.restore();
      // shadow
      c.fillStyle = 'rgba(0,0,0,0.25)';
      c.beginPath();
      c.ellipse(X(wx), Y(wy), S * 0.4, S * 0.18, 0, 0, TAU);
      c.fill();
      if (f.type === 'fireball') {
        fire(wx, wy, 2, 0.6, 0.4);
        const pp = parts[parts.length - 1];
        if (pp) pp.z = z;
        const pp2 = parts[parts.length - 2];
        if (pp2) pp2.z = z;
        const g = c.createRadialGradient(sx, sy, 2, sx, sy, S * 0.75);
        g.addColorStop(0, '#fffbe0');
        g.addColorStop(0.35, '#ffb030');
        g.addColorStop(1, 'rgba(232,58,16,0)');
        c.fillStyle = g;
        c.beginPath();
        c.arc(sx, sy, S * 0.75, 0, TAU);
        c.fill();
      } else if (f.type === 'rocket') {
        const ang = Math.atan2(Y(f.y) - Y(f.sy) - Math.cos(p * Math.PI) * 6 * S * 0.3, X(f.x) - X(f.sx));
        P({ t: 'smoke', x: wx, y: wy, z, vx: 0, vy: 0, vz: 0, max: 0.7, sz: 0.3, grow: 1.6, col: '#cfc8c0' });
        c.save();
        c.translate(sx, sy);
        c.rotate(ang + Math.PI / 2);
        c.scale(S * 0.9, S * 0.9);
        Art.spellIcon(c, 'rocket', 0.7);
        c.restore();
      } else if (f.type === 'arrows') {
        for (let k = 0; k < 9; k++) {
          const kp = Math.min(1, Math.max(0, p * 1.15 - (k % 3) * 0.06));
          const ax = f.sx + (f.x - f.sx) * kp + (((k * 37) % 7) - 3) * 0.35,
            ay = f.sy + (f.y - f.sy) * kp + (((k * 53) % 5) - 2) * 0.35;
          const az = Math.sin(kp * Math.PI) * Math.min(6, dist * 0.35) + (1 - kp) * 2.5;
          const dz = Math.cos(kp * Math.PI);
          c.save();
          c.translate(X(ax), Y(ay) - az * S);
          c.rotate(Math.atan2(-dz * 2.5 + (flip ? -1 : 1) * Math.sign(f.y - f.sy) * 1, (f.x - f.sx) * 0.1) + 0);
          c.strokeStyle = '#d8c08a';
          c.lineWidth = Math.max(1.5, S * 0.06);
          c.beginPath();
          c.moveTo(0, -S * 0.35);
          c.lineTo(0, S * 0.3);
          c.stroke();
          c.fillStyle = '#e8eef4';
          c.beginPath();
          c.moveTo(0, S * 0.42);
          c.lineTo(-S * 0.07, S * 0.26);
          c.lineTo(S * 0.07, S * 0.26);
          c.fill();
          c.restore();
        }
      } else if (f.type === 'gobdrop') {
        c.save();
        c.translate(sx, sy);
        c.rotate(f.life * 9);
        c.scale(S * 1.1, S * 1.1);
        Art.spellIcon(c, 'gobdrop', 0.8);
        c.restore();
      }
    }
  }

  // 2D view: particles.
  function drawParts(dt) {
    const g = c;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life >= p.max) {
        parts.splice(i, 1);
        continue;
      }
      const f = p.life / p.max;
      if (p.vx !== undefined) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      if (p.vz !== undefined) {
        p.z += p.vz * dt;
        if (p.g) p.vz -= p.g * dt;
        if (p.bounce && p.z < 0) {
          p.z = 0;
          p.vz = -p.vz * 0.35;
          p.vx *= 0.6;
          p.vy *= 0.6;
        }
      }
      if (p.vr) p.rot += p.vr * dt * (p.z <= 0.01 && p.bounce ? 0.2 : 1);
      const x = X(p.x),
        y = Y(p.y) - (p.z || 0) * S;
      switch (p.t) {
        case 'smoke': {
          const r = p.sz * S * (1 + f * (p.grow || 1));
          g.globalAlpha = (1 - f) * 0.7;
          g.fillStyle = p.col;
          g.beginPath();
          g.arc(x, y, r, 0, TAU);
          g.fill();
          break;
        }
        case 'flame':
        case 'fire': {
          const r = Math.max(0.5, p.sz * S * (1 + f * (p.grow || 0)));
          g.globalCompositeOperation = 'lighter';
          g.globalAlpha = (1 - f) * 0.9;
          g.fillStyle = f < 0.3 ? '#fff0a0' : f < 0.6 ? '#ffa030' : '#c83a10';
          g.beginPath();
          g.arc(x, y, r, 0, TAU);
          g.fill();
          g.globalCompositeOperation = 'source-over';
          break;
        }
        case 'spark': {
          g.globalAlpha = 1 - f;
          g.strokeStyle = p.col;
          g.lineWidth = Math.max(1, p.sz * S);
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x - p.vx * 0.03 * S, y - (flip ? -p.vy : p.vy) * 0.03 * S + p.vz * 0.03 * S);
          g.stroke();
          break;
        }
        case 'ring': {
          const r = (p.r0 + (p.r1 - p.r0) * (1 - Math.pow(1 - f, 2))) * S;
          g.globalAlpha = (1 - f) * 0.9;
          g.strokeStyle = p.col;
          g.lineWidth = Math.max(1, p.w * S * (1 - f) + 1);
          g.beginPath();
          g.ellipse(x, y, r, r * 0.85, 0, 0, TAU);
          g.stroke();
          break;
        }
        case 'flash': {
          g.globalCompositeOperation = 'lighter';
          const r = p.sz * S * (0.6 + f * 0.6);
          g.fillStyle = p.col;
          g.globalAlpha = (1 - f) * 0.35;
          g.beginPath();
          g.arc(x, y, r, 0, TAU);
          g.fill();
          g.globalAlpha = (1 - f) * 0.5;
          g.beginPath();
          g.arc(x, y, r * 0.55, 0, TAU);
          g.fill();
          g.globalCompositeOperation = 'source-over';
          break;
        }
        case 'debris':
        case 'plank':
        case 'bone':
        case 'ice':
        case 'feather': {
          g.globalAlpha = f > 0.75 ? (1 - f) * 4 : 1;
          g.save();
          g.translate(x, y);
          g.rotate(p.rot);
          const s = p.sz * S;
          if (p.t === 'debris') {
            g.fillStyle = p.col;
            g.fillRect(-s, -s * 0.7, s * 2, s * 1.4);
            g.fillStyle = 'rgba(0,0,0,0.25)';
            g.fillRect(-s, s * 0.2, s * 2, s * 0.5);
          } else if (p.t === 'plank') {
            g.fillStyle = '#a8743e';
            g.fillRect(-s * 1.4, -s * 0.35, s * 2.8, s * 0.7);
            g.fillStyle = '#5f6268';
            g.fillRect(-s * 0.3, -s * 0.35, s * 0.25, s * 0.7);
          } else if (p.t === 'bone') {
            g.fillStyle = '#efe9da';
            g.fillRect(-s, -s * 0.18, s * 2, s * 0.36);
            g.beginPath();
            g.arc(-s, 0, s * 0.3, 0, TAU);
            g.arc(s, 0, s * 0.3, 0, TAU);
            g.fill();
          } else if (p.t === 'ice') {
            g.fillStyle = '#e6f8ff';
            g.beginPath();
            g.moveTo(0, -s * 1.3);
            g.lineTo(s * 0.5, 0);
            g.lineTo(0, s * 1.3);
            g.lineTo(-s * 0.5, 0);
            g.fill();
          } else {
            g.fillStyle = p.col;
            g.beginPath();
            g.ellipse(0, 0, s, s * 0.35, 0, 0, TAU);
            g.fill();
          }
          g.restore();
          break;
        }
        case 'stuck': {
          g.globalAlpha = f > 0.8 ? (1 - f) * 5 : 1;
          g.save();
          g.translate(x, y);
          g.rotate(p.rot);
          g.strokeStyle = '#c8a466';
          g.lineWidth = Math.max(1.2, S * 0.05);
          g.beginPath();
          g.moveTo(0, 0);
          g.lineTo(0, -S * 0.4);
          g.stroke();
          g.fillStyle = '#e84a4a';
          g.fillRect(-S * 0.05, -S * 0.45, S * 0.1, S * 0.12);
          g.restore();
          break;
        }
        case 'line': {
          g.globalAlpha = (1 - f) * (p.steady || Math.random() > 0.3 ? 1 : 0.4);
          g.lineCap = 'round';
          for (const [w, col] of [
            [Math.max(2, S * 0.14 * p.w), p.col],
            [Math.max(1, S * 0.05 * p.w), '#ffffff'],
          ]) {
            g.strokeStyle = col;
            g.lineWidth = w;
            g.beginPath();
            p.pts.forEach((q, k) => (k ? g.lineTo(X(q[0]), Y(q[1]) - q[2] * S) : g.moveTo(X(q[0]), Y(q[1]) - q[2] * S)));
            g.stroke();
          }
          break;
        }
        case 'bolt': {
          g.globalAlpha = (1 - f) * (Math.random() < 0.3 ? 0.4 : 1);
          g.strokeStyle = '#ffffff';
          g.lineWidth = Math.max(2, S * 0.12);
          g.lineCap = 'round';
          g.beginPath();
          for (let k = 0; k < p.pts.length; k++) {
            const q = p.pts[k];
            const px = X(q[0]),
              py = Y(p.y) - (9 - q[1]) * S;
            if (k) g.lineTo(px, py);
            else g.moveTo(px, py);
          }
          g.stroke();
          g.strokeStyle = '#8ff0ff';
          g.lineWidth = Math.max(1, S * 0.05);
          g.stroke();
          break;
        }
        case 'text': {
          g.globalAlpha = f > 0.7 ? (1 - f) / 0.3 : 1;
          const sz = Math.round(p.sz * S * (f < 0.1 ? 0.6 + f * 4 : 1));
          g.font = `900 ${sz}px ${FONT}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = Math.max(2, sz * 0.18);
          g.strokeStyle = 'rgba(20,10,30,0.85)';
          g.strokeText(p.s, x, y);
          g.fillStyle = p.col;
          g.fillText(p.s, x, y);
          break;
        }
        case 'soul': {
          g.globalAlpha = (1 - f) * 0.7;
          g.fillStyle = p.col;
          const r = p.sz * S;
          g.beginPath();
          g.arc(x + Math.sin(f * 10) * S * 0.1, y, r * (1 - f * 0.4), 0, TAU);
          g.fill();
          break;
        }
      }
      g.globalAlpha = 1;
    }
  }
  // Shows the card the opponent just played, over the spot.
  function drawPlays(dt) {
    for (let i = plays.length - 1; i >= 0; i--) {
      const p = plays[i];
      p.life += dt;
      if (p.life >= p.max) {
        plays.splice(i, 1);
        continue;
      }
      const f = p.life / p.max,
        img = Art.portrait(p.card, 64, 1);
      const w = S * 1.6,
        h = w * 1.2,
        x = X(p.x) - w / 2,
        y = Y(p.y) - h - S * 1.2 - f * S * 0.8;
      c.save();
      c.globalAlpha = f > 0.7 ? (1 - f) / 0.3 : Math.min(1, f * 6);
      c.fillStyle = '#ff5050';
      Art.RR(c, x - 2, y - 2, w + 4, h + 4, 5);
      c.fill();
      c.drawImage(img, x, y, w, h);
      c.restore();
    }
  }

  // 2D view: preview of the card being dragged.
  function ghost(G, dg) {
    const d = dg.def,
      wx = dg.wx,
      wy = dg.wy;
    const x = X(wx),
      y = Y(wy);
    c.save();
    if (d.type === 'spell') {
      const r = (d.rad || 1.2) * S;
      c.globalAlpha = 0.25;
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
      c.globalAlpha = 0.9;
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2;
      c.setLineDash([6, 5]);
      c.lineDashOffset = -time * 20;
      c.stroke();
      c.setLineDash([]);
      if (d.anywhere) {
        c.globalAlpha = 0.85;
        c.translate(x, y - S * 0.5);
        c.scale(S * 1.1, S * 1.1);
        Art.spellIcon(c, dg.card, 0.6);
      }
    } else {
      const ok = dg.valid;
      c.globalAlpha = 0.3;
      c.fillStyle = ok ? '#ffffff' : '#ff3030';
      const fr = d.type === 'building' ? 1.0 : 0.5;
      c.fillRect(x - fr * S, y - fr * S, fr * 2 * S, fr * 2 * S);
      if (d.rng && d.rng > 2 && ok) {
        c.globalAlpha = 0.18;
        c.strokeStyle = '#fff';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(x, y, (d.rng + d.r) * S, 0, TAU);
        c.stroke();
      }
      c.globalAlpha = ok ? 0.7 : 0.45;
      const team = Art.TEAMS[0],
        n = d.count || 1,
        f = FORM[n] || FORM[1];
      for (let i = 0; i < n; i++) {
        const ox2 = f[i][0],
          oy2 = me === 0 ? f[i][1] : -f[i][1];
        c.save();
        c.translate(X(wx + ox2), Y(wy + oy2) - (d.air ? 1.35 * S : 0));
        const k = S * 1.8 * (d.vis || 1);
        c.scale(k, k);
        Art.unit(c, dg.card, {
          team,
          t: time,
          w: 0,
          mv: 0,
          q: 0,
          rec: 1,
          back: true,
          seed: i,
          flash: ok ? 0 : 0.6,
          frz: false,
          aim: -Math.PI / 2,
        });
        c.restore();
      }
    }
    c.restore();
  }

  // ---------- HUD
  // ---------- flat low-poly HUD (Firewatch palette + Polytopia geometry)
  const UI = {
    ink: '#1b1830',
    night: '#241f3d',
    plum: '#3a2d55',
    sun: '#f39a4a',
    peach: '#ffc98f',
    coral: '#e8604c',
    teal: '#2e8c88',
    cream: '#fff4e3',
    gold: '#f2c14e',
    mute: '#b9a9c9',
    blue: '#4a8fe8',
    red: '#e8604c',
    elix: '#ffb43c',
    elixL: '#ffd56e',
    elixD: '#b5652a',
    elixDD: '#7a3f22',
  };
  const HFONT = "'Avenir Next','Montserrat','Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
  // Text in the HUD style.
  function txt(s, x, y, size, col, align, stroke) {
    c.font = `800 ${size}px ${HFONT}`;
    c.textAlign = align || 'left';
    c.textBaseline = 'middle';
    c.fillStyle = 'rgba(20,14,35,0.45)';
    c.fillText(s, x, y + Math.max(1, size * 0.09));
    c.fillStyle = col || UI.cream;
    c.fillText(s, x, y);
  }
  // Traces a hexagon.
  function hexPath(x, y, r, flat) {
    c.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + (flat ? 0 : Math.PI / 6);
      c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    c.closePath();
  }
  // Fills a polygon.
  function facetPoly(pts, col) {
    c.beginPath();
    pts.forEach((p, k) => (k ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
    c.closePath();
    c.fillStyle = col;
    c.fill();
  }
  // Low-poly crown.
  function crownIcon(x, y, s, col, on) {
    const a = on ? '#f2c14e' : 'rgba(255,244,227,0.26)',
      b = on ? '#d99a2b' : 'rgba(255,244,227,0.18)',
      c2 = on ? '#ffd970' : 'rgba(255,244,227,0.32)',
      d = on ? '#b5652a' : 'rgba(255,244,227,0.2)';
    c.save();
    c.translate(x, y);
    facetPoly(
      [
        [-s, s * 0.45],
        [-s * 1.1, -s * 0.5],
        [-s * 0.42, s * 0.0],
      ],
      a,
    );
    facetPoly(
      [
        [-s, s * 0.45],
        [-s * 0.42, s * 0.0],
        [0, s * 0.45],
      ],
      b,
    );
    facetPoly(
      [
        [-s * 0.42, s * 0.0],
        [0, -s * 0.85],
        [0, s * 0.45],
      ],
      c2,
    );
    facetPoly(
      [
        [0, -s * 0.85],
        [s * 0.42, s * 0.0],
        [0, s * 0.45],
      ],
      a,
    );
    facetPoly(
      [
        [0, s * 0.45],
        [s * 0.42, s * 0.0],
        [s, s * 0.45],
      ],
      b,
    );
    facetPoly(
      [
        [s * 0.42, s * 0.0],
        [s * 1.1, -s * 0.5],
        [s, s * 0.45],
      ],
      c2,
    );
    facetPoly(
      [
        [-s * 1.05, s * 0.38],
        [s * 1.05, s * 0.38],
        [s, s * 0.75],
        [-s, s * 0.75],
      ],
      d,
    );
    if (on) {
      facetPoly(
        [
          [0, -s * 0.1],
          [s * 0.2, s * 0.15],
          [0, s * 0.4],
          [-s * 0.2, s * 0.15],
        ],
        col,
      );
    }
    c.restore();
  }
  // Top bar, clock, crowns, banners and the opponent's name.
  function hud(G, ui, dt) {
    const P = G.players[me],
      O = G.players[1 - me];
    // top bar: flat ink strip with a sunset accent
    c.fillStyle = 'rgba(27,24,48,0.92)';
    c.fillRect(0, 0, W, L.top);
    c.fillStyle = UI.sun;
    c.fillRect(0, L.top, W, 3);
    c.fillStyle = UI.coral;
    c.fillRect(0, L.top, W * 0.33, 3);
    c.fillStyle = UI.teal;
    c.fillRect(W * 0.67, L.top, W * 0.33, 3);
    const fs = Math.round(L.top * 0.34);
    const nameX = ui.pausable ? L.pause.x + L.pause.w + 10 : 10;
    if (ui.oppAvatar) {
      c.save();
      hexPath(nameX + (L.top - 10) / 2, L.top / 2, (L.top - 8) / 2, true);
      c.clip();
      c.drawImage(ui.oppAvatar, nameX, 4, L.top - 8, L.top - 8);
      c.restore();
    }
    const nx = nameX + (ui.oppAvatar ? L.top - 2 : 0);
    const maxNW = W - Math.round(L.top * 1.9) - 8 - 54 - nx; // room for the clock and the ×2 badge
    let nfs = fs;
    c.font = `800 ${nfs}px ${HFONT}`;
    while (nfs > 9 && c.measureText(O.name.toUpperCase()).width > maxNW) {
      nfs--;
      c.font = `800 ${nfs}px ${HFONT}`;
    }
    txt(O.name.toUpperCase(), nx, L.top * 0.38, nfs, UI.peach);
    c.font = `700 ${Math.round(fs * 0.68)}px ${HFONT}`;
    c.fillStyle = UI.mute;
    c.textAlign = 'left';
    c.fillText((ui.oppSub || '').toUpperCase(), nx, L.top * 0.74);
    if (!ui.lesson) {
      // timer
      const tl = Sim.timeLeft(G),
        m = Math.floor(tl / 60),
        s = Math.floor(tl % 60);
      const tw = Math.round(L.top * 1.9),
        tx = W - tw - 8;
      c.fillStyle = G.ot ? UI.coral : UI.plum;
      c.beginPath();
      c.moveTo(tx + 8, 6);
      c.lineTo(tx + tw, 6);
      c.lineTo(tx + tw - 8, L.top - 6);
      c.lineTo(tx, L.top - 6);
      c.closePath();
      c.fill();
      c.font = `700 ${Math.round(fs * 0.55)}px ${HFONT}`;
      c.fillStyle = UI.peach;
      c.textAlign = 'center';
      const ph = Sim.phase(G);
      c.fillText(
        G.ot ? 'OVERTIME' : ph ? (ph === 2 ? 'NIGHT' : 'DAY') : 'TIME LEFT',
        tx + tw / 2 + (ph && !G.ot ? 6 : 0),
        L.top * 0.3,
      );
      if (ph && !G.ot) sunMoon(tx + tw / 2 - fs * 0.95, L.top * 0.28, Math.max(3.5, fs * 0.24), ph === 2);
      const warn = tl <= 10 && Math.floor(time * 2) % 2 === 0;
      txt(
        m + ':' + (s < 10 ? '0' : '') + s,
        tx + tw / 2,
        L.top * 0.66,
        Math.round(fs * 1.1),
        warn ? UI.coral : UI.cream,
        'center',
      );
      const rate = Sim.manaRate(G);
      const erate = (G.erate || 1) * rate;
      if (erate !== 1) {
        const bx = tx - 30;
        c.fillStyle = UI.elix;
        hexPath(bx, L.top / 2, 14, false);
        c.fill();
        c.font = `900 ${Math.round(fs * 0.8)}px ${HFONT}`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillStyle = UI.ink;
        c.fillText('×' + Math.round(erate * 10) / 10, bx, L.top / 2 + 1);
      }
    }
    if (ui.netInfo) {
      c.font = `700 11px ${HFONT}`;
      c.fillStyle = ui.netWarn ? UI.coral : 'rgba(255,244,227,0.6)';
      c.textAlign = 'right';
      c.fillText(ui.netInfo, W - 8, L.top + 14);
    }
    // crown tally: slim vertical pill at the right edge (beside the arena in a wide window), split by the river line
    const rv = PJ(AW, 16),
      SS = mode3d ? Math.abs(rv[0] - PJ(0, 16)[0]) / AW : S;
    const cs = Math.max(8, Math.min(13, Math.round(W * 0.024))),
      cgap = cs * 2.05,
      pw = cs * 2.9,
      px = Math.min(W - pw - 4, Math.max(rv[0], PJ(0, 16)[0]) + SS * 3),
      ry = rv[1];
    const crownAt = (row, i) => [px + pw / 2, row ? ry + cs * 1.6 + i * cgap : ry - cs * 1.6 - i * cgap];
    const nc = BR.length + 1; // one crown per tower
    if (G.boss) bossBar(G);
    c.save();
    if (G.boss) c.globalAlpha = 0; // a boss has no towers to count
    c.fillStyle = 'rgba(27,24,48,0.72)';
    c.beginPath();
    c.moveTo(px + 4, ry - cs * 1.6 - (nc - 1) * cgap - cs * 1.3);
    c.lineTo(px + pw, ry - cs * 1.6 - (nc - 1) * cgap - cs * 1.3 + 4);
    c.lineTo(px + pw, ry + cs * 1.6 + (nc - 1) * cgap + cs * 1.3);
    c.lineTo(px, ry + cs * 1.6 + (nc - 1) * cgap + cs * 1.3 - 4);
    c.closePath();
    c.fill();
    c.fillStyle = UI.red;
    c.fillRect(px + 3, ry - cs * 0.5 - 3, pw - 3, 3);
    c.fillStyle = UI.blue;
    c.fillRect(px + 3, ry + cs * 0.5, pw - 3, 3);
    for (const [row, col, n] of [
      [0, UI.red, O.crowns],
      [1, UI.blue, P.crowns],
    ])
      for (let i = 0; i < nc; i++) {
        const q = crownAt(row, i);
        if (!G.boss) crownIcon(q[0], q[1], cs, col, n > i);
      }
    c.restore();
    for (let i = crownsFly.length - 1; i >= 0; i--) {
      const f = crownsFly[i];
      f.life += dt;
      const p = Math.min(1, f.life / f.max);
      const row = f.to === 'me' ? 1 : 0,
        tgt = crownAt(row, Math.max(0, Math.min(nc - 1, (row ? P.crowns : O.crowns) - 1)));
      const e = 1 - Math.pow(1 - p, 3),
        x = f.x + (tgt[0] - f.x) * e,
        y = f.y + (tgt[1] - f.y) * e - Math.sin(p * Math.PI) * SS * 3;
      crownIcon(x, y, cs * (2.6 - p * 1.6), f.to === 'me' ? UI.blue : UI.red, true);
      if (p >= 1) crownsFly.splice(i, 1);
    }
    // emote bubbles: flat speech polygons
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.life += dt;
      if (b.life > b.max) {
        bubbles.splice(i, 1);
        continue;
      }
      const f = b.life / b.max,
        kp = Sim.towerPos(b.owner, -1);
      const sc = f < 0.1 ? f / 0.1 : f > 0.85 ? (1 - f) / 0.15 : 1;
      const kq = PJ(kp.x, kp.y, 3.4),
        bx = kq[0] + SS * 2.4,
        by = kq[1] - SS * 0.4;
      c.save();
      c.translate(bx, by);
      c.scale(sc, sc);
      const fz = Math.round(Math.max(12, S * 0.62));
      c.font = `800 ${fz}px ${HFONT}`;
      const w2 = c.measureText(b.s.toUpperCase()).width + fz * 1.4,
        h2 = fz * 2;
      c.fillStyle = b.owner === me ? UI.teal : UI.coral;
      c.beginPath();
      c.moveTo(-w2 / 2, -h2 / 2);
      c.lineTo(w2 / 2, -h2 / 2);
      c.lineTo(w2 / 2 - 6, h2 / 2);
      c.lineTo(-w2 / 2 + 14, h2 / 2);
      c.lineTo(-w2 / 2 + 2, h2 / 2 + 10);
      c.lineTo(-w2 / 2 + 4, h2 / 2);
      c.closePath();
      c.fill();
      c.fillStyle = UI.cream;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(b.s.toUpperCase(), 0, 1);
      c.restore();
    }
    // banners: angled ribbon
    if (banners.length) {
      const b = banners[0];
      b.life += dt;
      if (b.life > b.max) banners.shift();
      else {
        const f = b.life / b.max,
          k = f < 0.12 ? f / 0.12 : f > 0.85 ? (1 - f) / 0.15 : 1;
        c.save();
        c.translate(W / 2, PJ(9, 16)[1]);
        const bw = W * 1.1 * Math.min(1, k * 1.2),
          bh = 54;
        c.fillStyle = 'rgba(27,24,48,0.9)';
        c.beginPath();
        c.moveTo(-bw / 2, -bh / 2);
        c.lineTo(bw / 2, -bh / 2 - 8);
        c.lineTo(bw / 2, bh / 2 - 8);
        c.lineTo(-bw / 2, bh / 2);
        c.closePath();
        c.fill();
        c.fillStyle = b.col;
        c.beginPath();
        c.moveTo(-bw / 2, bh / 2 - 4);
        c.lineTo(bw / 2, bh / 2 - 12);
        c.lineTo(bw / 2, bh / 2 - 6);
        c.lineTo(-bw / 2, bh / 2 + 2);
        c.closePath();
        c.fill();
        c.globalAlpha = Math.min(1, k * 2);
        txt(b.s, 0, -4, 28, b.col, 'center');
        c.restore();
      }
    }
    panel(G, ui, dt);
  }
  // The boss's name and health under the top bar, with a notch at each third where it's driven back.
  function bossBar(G) {
    const b = G.ents.find(e => e.boss),
      f = b ? Math.max(0, b.hp / b.maxHp) : 0,
      w = Math.min(W - 116, 420),
      x = (W - w) / 2,
      y = L.top + 12,
      h = 13;
    c.fillStyle = 'rgba(27,24,48,0.88)';
    c.fillRect(x - 3, y - 3, w + 6, h + 6);
    c.fillStyle = UI.coral;
    c.fillRect(x, y, w * f, h);
    c.fillStyle = 'rgba(255,255,255,0.18)';
    c.fillRect(x, y, w * f, h * 0.4);
    c.fillStyle = UI.cream;
    for (const k of [1 / 3, 2 / 3]) c.fillRect(x + w * k - 1, y - 3, 2, h + 6);
    txt(UNITS[G.boss].n.toUpperCase() + '  ' + Math.ceil(f * 100) + '%', W / 2, y + h / 2 + 1, 11, UI.cream, 'center');
  }
  // faceted elixir gem with count
  function drop(x, y, r, n) {
    c.save();
    c.translate(x, y);
    facetPoly(
      [
        [0, -r * 1.15],
        [r * 0.95, -r * 0.35],
        [0, -r * 0.1],
      ],
      '#ffe6a0',
    );
    facetPoly(
      [
        [0, -r * 1.15],
        [0, -r * 0.1],
        [-r * 0.95, -r * 0.35],
      ],
      UI.elixL,
    );
    facetPoly(
      [
        [-r * 0.95, -r * 0.35],
        [0, -r * 0.1],
        [0, r * 1.15],
        [-r * 0.95, r * 0.4],
      ],
      UI.elix,
    );
    facetPoly(
      [
        [r * 0.95, -r * 0.35],
        [r * 0.95, r * 0.4],
        [0, r * 1.15],
        [0, -r * 0.1],
      ],
      UI.elixD,
    );
    if (n !== undefined) {
      c.font = `900 ${Math.round(r * 1.1)}px ${HFONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = UI.ink;
      c.fillText(String(n), 0, r * 0.14);
    }
    c.restore();
  }
  const cardAnim = [0, 0, 0, 0],
    lastHand = [null, null, null, null];
  // One card in the hand.
  function drawCard(id, x, y, w, h, opts) {
    const d = CARDS[id];
    if (!d) return;
    const rar = RARE[d.rar];
    c.save();
    if (opts.glow) {
      c.fillStyle = UI.gold;
      c.fillRect(x - 3, y - 3, w + 6, h + 6);
    }
    c.fillStyle = rar.c1;
    Art.RR(c, x, y, w, h, Math.max(4, w * 0.08));
    c.fill();
    c.fillStyle = rar.c2;
    c.fillRect(x, y + h - Math.max(4, w * 0.08), w, Math.max(4, w * 0.08));
    const b = Math.max(3, w * 0.06);
    c.save();
    Art.RR(c, x + b, y + b, w - b * 2, h - b * 2, Math.max(3, w * 0.05));
    c.clip();
    c.drawImage(Art.portrait(id, 96, 0), x + b, y + b, w - b * 2, h - b * 2);
    if (opts.dim > 0) {
      c.fillStyle = 'rgba(27,24,48,0.68)';
      c.fillRect(x, y, w, h);
      c.fillStyle = 'rgba(255,180,60,0.32)';
      const fh = (h - b * 2) * (1 - opts.dim);
      c.fillRect(x, y + h - b - fh, w, fh);
    }
    if (opts.pending) {
      c.fillStyle = 'rgba(27,24,48,0.55)';
      c.fillRect(x, y, w, h);
    }
    c.restore();
    if (opts.cost !== false) {
      const r = Math.max(8, w * 0.16),
        hx = x + r * 0.95,
        hy = y + r * 1.0;
      c.fillStyle = UI.ink;
      hexPath(hx, hy, r + 2, false);
      c.fill();
      c.fillStyle = UI.elix;
      hexPath(hx, hy, r, false);
      c.fill();
      facetPoly(
        [
          [hx, hy - r],
          [hx + r * 0.866, hy - r * 0.5],
          [hx + r * 0.866, hy + r * 0.5],
          [hx, hy],
        ],
        UI.elixL,
      );
      facetPoly(
        [
          [hx, hy + r],
          [hx - r * 0.866, hy + r * 0.5],
          [hx, hy],
        ],
        UI.elixD,
      );
      c.font = `900 ${Math.round(r * 1.15)}px ${HFONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = UI.ink;
      c.fillText(String(d.cost), hx, hy + 1);
    }
    if (opts.sky) {
      // this card is at its best right now
      const r = Math.max(6, w * 0.12),
        sx = x + w - r * 1.5,
        sy = y + r * 1.5;
      c.fillStyle = UI.ink;
      c.beginPath();
      c.arc(sx, sy, r * 1.35, 0, TAU);
      c.fill();
      sunMoon(sx, sy, r * 0.62, opts.sky === 2);
    }
    c.restore();
  }
  // The bottom panel: hand, next card and mana bar.
  function panel(G, ui, dt) {
    const P = G.players[ui.seat || me]; // the seat is 2 for the second player of a boss fight
    c.fillStyle = UI.ink;
    c.fillRect(0, L.panelY, W, H - L.panelY);
    c.fillStyle = UI.night;
    c.beginPath();
    c.moveTo(0, L.panelY);
    c.lineTo(W, L.panelY);
    c.lineTo(W, L.panelY + (H - L.panelY) * 0.55);
    c.lineTo(0, L.panelY + (H - L.panelY) * 0.7);
    c.closePath();
    c.fill();
    c.fillStyle = UI.sun;
    c.fillRect(0, L.panelY, W, 3);
    const nx = L.next;
    c.font = `800 10px ${HFONT}`;
    c.fillStyle = UI.mute;
    c.textAlign = 'center';
    if (P.queue[0]) c.fillText('NEXT', nx.x + nx.w / 2, nx.y - 8);
    if (P.queue[0]) drawCard(P.queue[0], nx.x, nx.y, nx.w, nx.h, { cost: true });
    const el = P.e / EU - (ui.pendingCost || 0);
    for (let i = 0; i < 4; i++) {
      const id = P.hand[i],
        r = L.cards[i];
      if (lastHand[i] !== id) {
        if (lastHand[i] !== null) cardAnim[i] = 1;
        lastHand[i] = id;
      }
      cardAnim[i] = Math.max(0, cardAnim[i] - dt * 3.2);
      const an = cardAnim[i],
        e = an > 0 ? 1 - Math.pow(an, 3) : 1;
      let x = r.x,
        y = r.y,
        w = r.w,
        h = r.h;
      if (an > 0) {
        x = nx.x + (r.x - nx.x) * e;
        y = nx.y + (r.y - nx.y) * e;
        w = nx.w + (r.w - nx.w) * e;
        h = nx.h + (r.h - nx.h) * e;
      }
      if (ui.sel === i) y -= 10;
      if (ui.drag && ui.drag.slot === i && ui.drag.overArena) continue;
      const d = CARDS[id];
      if (!d) continue; // an empty slot, in the training camp
      const dim = el + 1e-9 >= d.cost ? 0 : Math.max(0.001, 1 - Math.max(0, el) / d.cost);
      const pending = ui.pending && ui.pending.indexOf(id) >= 0;
      if (ui.drag && ui.drag.slot === i && !ui.drag.overArena) {
        x = ui.drag.sx - w / 2;
        y = ui.drag.sy - h * 0.7;
      }
      const w8 = WHEN[id],
        ph = w8 ? Sim.phase(G) : 0;
      drawCard(id, x, y, w, h, {
        glow: ui.sel === i,
        dim,
        pending,
        sky: ph === 1 && w8.day ? 1 : ph === 2 && w8.night && id !== 'sunlance' ? 2 : 0,
      });
    }
    // elixir: ten flat parallelogram cells
    const E = L.elix,
      ef = Math.max(0, Math.min(10, P.e / EU));
    const gap = 3,
      seg = (E.w - gap * 9) / 10,
      sk = E.h * 0.3;
    for (let i = 0; i < 10; i++) {
      const x0 = E.x + i * (seg + gap),
        fill = Math.max(0, Math.min(1, ef - i));
      c.fillStyle = 'rgba(255,244,227,0.08)';
      c.beginPath();
      c.moveTo(x0 + sk, E.y);
      c.lineTo(x0 + seg + sk, E.y);
      c.lineTo(x0 + seg, E.y + E.h);
      c.lineTo(x0, E.y + E.h);
      c.closePath();
      c.fill();
      if (fill > 0) {
        const fw = seg * fill;
        c.fillStyle = fill >= 1 ? UI.elix : UI.elixDD;
        c.beginPath();
        c.moveTo(x0 + sk, E.y);
        c.lineTo(x0 + fw + sk, E.y);
        c.lineTo(x0 + fw, E.y + E.h);
        c.lineTo(x0, E.y + E.h);
        c.closePath();
        c.fill();
        if (fill >= 1) {
          c.fillStyle = UI.elixL;
          c.beginPath();
          c.moveTo(x0 + sk, E.y);
          c.lineTo(x0 + seg + sk, E.y);
          c.lineTo(x0 + seg + sk * 0.6, E.y + E.h * 0.4);
          c.lineTo(x0 + sk * 0.6, E.y + E.h * 0.4);
          c.closePath();
          c.fill();
        }
      }
    }
    if (ef >= 10) {
      c.save();
      c.globalAlpha = 0.4 + 0.3 * Math.sin(time * 6);
      c.fillStyle = UI.cream;
      c.fillRect(E.x, E.y + E.h + 3, E.w, 2);
      c.restore();
    }
    drop(E.gx, E.y + E.h / 2, E.gr, Math.floor(ef));
    if (ui.pausable) {
      const p = L.pause;
      c.fillStyle = UI.plum;
      c.beginPath();
      c.moveTo(p.x + 4, p.y);
      c.lineTo(p.x + p.w, p.y);
      c.lineTo(p.x + p.w - 4, p.y + p.h);
      c.lineTo(p.x, p.y + p.h);
      c.closePath();
      c.fill();
      c.fillStyle = UI.cream;
      // three bars: it opens the match menu (which pauses a match against the computer)
      for (let k = 0; k < 3; k++) c.fillRect(p.x + p.w * 0.28, p.y + p.h * (0.27 + k * 0.18), p.w * 0.44, p.h * 0.1);
    }
    if (ui.toast) {
      const f = ui.toast.t;
      c.save();
      c.globalAlpha = Math.min(1, f * 3);
      c.font = `800 14px ${HFONT}`;
      const tw2 = c.measureText(ui.toast.s.toUpperCase()).width + 28;
      c.fillStyle = UI.coral;
      c.fillRect(W / 2 - tw2 / 2, L.panelY - 34, tw2, 26);
      txt(ui.toast.s.toUpperCase(), W / 2, L.panelY - 21, 14, UI.cream, 'center');
      c.restore();
    }
  }

  // ======================= 3D path =======================
  let camKey = '',
    g3fx = '', // region whose arena effect is on, or nothing
    g3key = '',
    props = [],
    walls = [],
    vign = null;
  const UK = 1.55; // unit visual scale (tiles per body unit)
  const ov = []; // overlay items gathered from particles
  // World point to screen point, in either view.
  function PJ(x, y, z) {
    if (mode3d) {
      const p = G3.project(x, z || 0, y);
      return [p[0], p[1]];
    }
    return [ox + x * S, oy + (flip ? AH - y : y) * S - (z || 0) * S];
  }
  // Pixels per tile at a spot, in either view.
  function SCA(x, y) {
    return mode3d ? G3.scaleAt(x, y) : S;
  }
  // Turns one angle towards another the short way round.
  const lerpAng = (a, b, t) => {
    let d = b - a;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    return a + d * Math.min(1, t);
  };
  function hexRGB(h) {
    return G3.col(h);
  }
  const MOOD = {
    meadow: {
      lc: [1.0, 0.86, 0.64],
      sc: [0.4, 0.4, 0.58],
      amb: [0.75, 0.7, 0.85],
      fog: [0.98, 0.77, 0.6],
      skyTop: [0.42, 0.52, 0.78],
      hills: ['#7cba5a', '#68a852', '#4f8f50'],
      rock: '#9b8b7c',
      peak: '#f3e6d8',
      tree: 'round',
    },
    forest: {
      lc: [1.0, 0.8, 0.56],
      sc: [0.24, 0.34, 0.44],
      amb: [0.5, 0.7, 0.72],
      fog: [0.36, 0.56, 0.55],
      skyTop: [0.2, 0.3, 0.42],
      hills: ['#3f8056', '#2f6c52', '#24564b'],
      rock: '#5e6b6a',
      peak: '#a9c2b8',
      tree: 'pine',
    },
    boneyard: {
      lc: [0.95, 0.76, 0.72],
      sc: [0.34, 0.3, 0.5],
      amb: [0.62, 0.55, 0.75],
      fog: [0.55, 0.47, 0.63],
      skyTop: [0.25, 0.2, 0.38],
      hills: ['#7d8a6a', '#66705a', '#4f4d5c'],
      rock: '#6a6070',
      peak: '#b0a6b8',
      tree: 'dead',
    },
    canyon: {
      lc: [1.0, 0.8, 0.55],
      sc: [0.5, 0.34, 0.42],
      amb: [0.85, 0.65, 0.6],
      fog: [0.98, 0.64, 0.42],
      skyTop: [0.55, 0.42, 0.62],
      hills: ['#d9945c', '#c27640', '#a35834'],
      rock: '#a85a3a',
      peak: '#f2c08a',
      tree: 'cactus',
    },
    farm: {
      lc: [1.0, 0.88, 0.62],
      sc: [0.42, 0.4, 0.55],
      amb: [0.8, 0.75, 0.7],
      fog: [0.99, 0.85, 0.62],
      skyTop: [0.45, 0.58, 0.8],
      hills: ['#9cc25a', '#80ae4c', '#c9a24a'],
      rock: '#a08a6a',
      peak: '#f3e6d0',
      tree: 'round',
    },
    cliffs: {
      lc: [0.86, 0.8, 0.72],
      sc: [0.38, 0.42, 0.58],
      amb: [0.54, 0.64, 0.74],
      fog: [0.66, 0.8, 0.9],
      skyTop: [0.4, 0.6, 0.88],
      hills: ['#8fcf9f', '#70b08f', '#9aa8b8'],
      rock: '#8a98aa',
      peak: '#ffffff',
      tree: 'pine',
    },
    forge: {
      lc: [1.0, 0.7, 0.45],
      sc: [0.34, 0.29, 0.34],
      amb: [0.6, 0.5, 0.5],
      fog: [0.45, 0.33, 0.3],
      skyTop: [0.2, 0.15, 0.18],
      hills: ['#6c6660', '#57524d', '#403b39'],
      rock: '#4a4442',
      peak: '#7a6a62',
      tree: 'rock',
    },
    snow: {
      lc: [0.76, 0.68, 0.64],
      sc: [0.38, 0.4, 0.58],
      amb: [0.54, 0.56, 0.72],
      fog: [0.82, 0.74, 0.8],
      skyTop: [0.5, 0.5, 0.76],
      hills: ['#c2d2e2', '#aec0d4', '#98acc4'],
      rock: '#8a98b0',
      peak: '#ffffff',
      tree: 'pine',
    },
    volcano: {
      lc: [1.0, 0.6, 0.4],
      sc: [0.34, 0.22, 0.3],
      amb: [0.6, 0.35, 0.35],
      fog: [0.55, 0.25, 0.22],
      skyTop: [0.18, 0.08, 0.1],
      hills: ['#5a4038', '#4a322c', '#3a2622'],
      rock: '#2e2220',
      peak: '#ff7a3a',
      tree: 'rock',
    },
    autumn: {
      lc: [1.0, 0.78, 0.5],
      sc: [0.42, 0.32, 0.45],
      amb: [0.85, 0.62, 0.55],
      fog: [0.98, 0.66, 0.42],
      skyTop: [0.5, 0.38, 0.58],
      hills: ['#c9a24a', '#b5763a', '#8a4a3a'],
      rock: '#8a6a5a',
      peak: '#f2d0a0',
      tree: 'autumn',
    },
    marsh: {
      lc: [0.95, 0.88, 0.7],
      sc: [0.28, 0.36, 0.4],
      amb: [0.55, 0.7, 0.65],
      fog: [0.55, 0.68, 0.6],
      skyTop: [0.25, 0.38, 0.4],
      hills: ['#5f8a5a', '#4a7550', '#3a5f4a'],
      rock: '#5a6660',
      peak: '#9ab8a8',
      tree: 'marsh',
    },
    dusk: {
      lc: [1.0, 0.7, 0.62],
      sc: [0.3, 0.28, 0.55],
      amb: [0.55, 0.5, 0.85],
      fog: [0.62, 0.5, 0.75],
      skyTop: [0.2, 0.18, 0.42],
      hills: ['#6a7aa8', '#55608f', '#3f4675'],
      rock: '#5a5070',
      peak: '#e8c8e8',
      tree: 'pine',
    },
    badlands: {
      lc: [1.0, 0.74, 0.5],
      sc: [0.48, 0.3, 0.4],
      amb: [0.85, 0.58, 0.55],
      fog: [0.95, 0.58, 0.42],
      skyTop: [0.48, 0.3, 0.48],
      hills: ['#c96a44', '#a8503a', '#7a3a30'],
      rock: '#8a4a3a',
      peak: '#f2b080',
      tree: 'cactus',
    },
    desert: {
      lc: [0.9, 0.78, 0.58],
      sc: [0.42, 0.32, 0.38],
      amb: [0.72, 0.58, 0.5],
      fog: [0.98, 0.82, 0.6],
      skyTop: [0.45, 0.55, 0.75],
      hills: ['#d2a35c', '#c4944e', '#ae7e42'],
      rock: '#a06a40',
      peak: '#f0d8a8',
      tree: 'desert',
      dirt: '#c89858',
    },
    ice: {
      lc: [0.7, 0.72, 0.8],
      sc: [0.34, 0.4, 0.56],
      amb: [0.5, 0.58, 0.74],
      fog: [0.74, 0.82, 0.92],
      skyTop: [0.4, 0.55, 0.8],
      hills: ['#b8cad9', '#a4b9cc', '#8ea6bd'],
      rock: '#7f94aa',
      peak: '#ffffff',
      tree: 'ice',
      dirt: '#9fb4c8',
    },
    stone: {
      lc: [1.0, 0.9, 0.75],
      sc: [0.36, 0.38, 0.48],
      amb: [0.65, 0.68, 0.78],
      fog: [0.72, 0.74, 0.76],
      skyTop: [0.35, 0.42, 0.55],
      hills: ['#8f9a80', '#7f8a72', '#6a6f66'],
      rock: '#8a8a86',
      peak: '#e8eaec',
      tree: 'stone',
      dirt: '#a89878',
    },
    lava: {
      lc: [1.0, 0.66, 0.45],
      sc: [0.28, 0.16, 0.2],
      amb: [0.6, 0.3, 0.28],
      fog: [0.36, 0.18, 0.14],
      skyTop: [0.14, 0.06, 0.06],
      hills: ['#3a3236', '#2f282c', '#262024'],
      rock: '#2a2226',
      peak: '#ff7a2a',
      tree: 'lava',
      dirt: '#4a3a34',
    },
    ruins: {
      lc: [1.0, 0.86, 0.66],
      sc: [0.3, 0.4, 0.45],
      amb: [0.55, 0.72, 0.7],
      fog: [0.56, 0.74, 0.7],
      skyTop: [0.22, 0.4, 0.42],
      hills: ['#6f9a7a', '#5d8a6c', '#4a7060'],
      rock: '#7a8a80',
      peak: '#c8d8d0',
      tree: 'marsh',
      dirt: '#a89a78',
    },
    storm: {
      lc: [0.8, 0.84, 0.9],
      sc: [0.3, 0.34, 0.42],
      amb: [0.5, 0.56, 0.66],
      fog: [0.46, 0.52, 0.58],
      skyTop: [0.16, 0.2, 0.26],
      hills: ['#6a7a70', '#5a6a62', '#4a5852'],
      rock: '#5a6066',
      peak: '#b8c0c8',
      tree: 'pine',
      dirt: '#8a7a62',
    },
    eclipse: {
      lc: [0.95, 0.7, 1.0],
      sc: [0.26, 0.2, 0.42],
      amb: [0.5, 0.4, 0.8],
      fog: [0.36, 0.28, 0.5],
      skyTop: [0.08, 0.06, 0.16],
      hills: ['#4a4066', '#3f3658', '#332c4a'],
      rock: '#3a3448',
      peak: '#c6a0ff',
      tree: 'dead',
      dirt: '#5a4a6a',
    },
    royal: {
      lc: [1.0, 0.8, 0.6],
      sc: [0.42, 0.36, 0.58],
      amb: [0.78, 0.68, 0.82],
      fog: [0.98, 0.67, 0.56],
      skyTop: [0.45, 0.38, 0.65],
      hills: ['#86c26a', '#69a85a', '#4e8a5c'],
      rock: '#9a8070',
      peak: '#f6e2d0',
      tree: 'round',
    },
  };
  // Smooth 2D noise for hills and colour patches.
  function vnoise(x, z) {
    const h = (i, j) => {
      let n = i * 374761393 + j * 668265263;
      n = (n ^ (n >>> 13)) * 1274126177;
      return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    };
    const xi = Math.floor(x),
      zi = Math.floor(z),
      fx = x - xi,
      fz = z - zi,
      sx = fx * fx * (3 - 2 * fx),
      sz = fz * fz * (3 - 2 * fz);
    const a = h(xi, zi),
      b = h(xi + 1, zi),
      c2 = h(xi, zi + 1),
      d = h(xi + 1, zi + 1);
    return a + (b - a) * sx + (c2 - a) * sz + (a - b - c2 + d) * sx * sz;
  }
  // Height of the landscape around the arena.
  function hgt(x, z) {
    const dx = Math.max(-1.4 - x, x - 19.4, 0),
      dz = Math.max(-1.4 - z, z - 33.4, 0),
      d = Math.hypot(dx, dz);
    let h = d > 0 ? d * 0.2 + (vnoise(x * 0.16, z * 0.16) - 0.35) * Math.min(1, d / 3) * 2.2 : 0;
    const far = Math.max(0, Math.abs(z - 16) - 23);
    h += far * far * 0.03 + (vnoise(x * 0.07 + 3, z * 0.05) * 1.4 - 0.3) * Math.min(1, far / 5) * 8;
    const side = Math.max(0, Math.abs(x - 9) - 16);
    h += side * side * 0.03;
    if (d > 0) {
      const rz = Math.abs(z - 16),
        k = Math.min(1, Math.max(0, (rz - 1.4) / 5));
      const kk = k * k * (3 - 2 * k);
      h = h * kk - 0.45 * (1 - kk);
    }
    return h;
  }
  // Builds an arena: floor, hills, river and scenery, baked into static meshes. Runs once per arena.
  function build3d() {
    const T = theme,
      rnd = srand(4242 + themeId.length * 77),
      md = MOOD[themeId] || MOOD.meadow;
    const gtex = Paint.arenaLP(T, Sim.towerPos, md.hills[0]);
    G3.setGround(gtex, gtex, 7);
    const fog = md.fog;
    G3.setTheme({
      lc: md.lc,
      sc: md.sc,
      amb: md.amb,
      fog,
      fogr: [44, 115],
      skyTop: md.skyTop,
      skyHz: fog.map(v => Math.min(1, v * 1.06)),
      water: T.water,
      water2: T.water2,
      lava: T.lava ? 1 : 0,
      olc: [0.12, 0.07, 0.15],
    });
    // faceted terrain
    const pos = [],
      col = [],
      step = 2.0;
    const rgb = h => G3.col(h);
    const inArena = (x, z) => x >= -0.45 && x <= 18.45 && z >= -0.45 && z <= 32.45;
    const vy = (x, z) => (inArena(x, z) ? -0.05 : hgt(x, z));
    for (let z = -72; z < 104; z += step)
      for (let x = -84; x < 102; x += step) {
        const outer = x < -44 || x >= 62; // only seen in very wide windows
        if (inArena(x, z) && inArena(x + step, z + step)) continue;
        const jx = (xx, zz) => (inArena(xx, zz) || Math.abs(zz - 16) < 1.6 ? 0 : (vnoise(xx * 1.3, zz * 1.3) - 0.5) * 0.9);
        const P0 = [x + jx(x, z), 0, z],
          P1 = [x + step + jx(x + step, z), 0, z],
          P2 = [x + jx(x, z + step), 0, z + step],
          P3 = [x + step + jx(x + step, z + step), 0, z + step];
        for (const p of [P0, P1, P2, P3]) p[1] = vy(p[0], p[2]);
        for (const tri of [
          [P0, P2, P1],
          [P1, P2, P3],
        ]) {
          const hh = (tri[0][1] + tri[1][1] + tri[2][1]) / 3,
            cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3,
            cz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
          const ux = tri[1][0] - tri[0][0],
            uy = tri[1][1] - tri[0][1],
            uz = tri[1][2] - tri[0][2],
            wx2 = tri[2][0] - tri[0][0],
            wy2 = tri[2][1] - tri[0][1],
            wz2 = tri[2][2] - tri[0][2];
          const nx = uy * wz2 - uz * wy2,
            ny = uz * wx2 - ux * wz2,
            nz = ux * wy2 - uy * wx2,
            slope = Math.abs(ny) / Math.hypot(nx, ny, nz);
          const pn = vnoise(cx * 0.12 + 7, cz * 0.12 - 3),
            pn2 = vnoise(cx * 0.31 - 11, cz * 0.31 + 5);
          let c;
          if (hh < -0.15) c = Art.shade(T.edge, -0.4);
          else if (hh > 13) c = md.peak;
          else if (slope < 0.72 && hh > 1.2) c = Art.shade(md.rock, (pn2 - 0.5) * 0.15);
          else if (hh > 5) c = md.hills[2];
          else c = pn2 > 0.78 && hh < 3 ? md.dirt || Art.shade(T.path, -0.12) : md.hills[pn > 0.5 ? 0 : 1];
          const cc = rgb(c),
            j = 0.94 + (outer ? pn2 : rnd()) * 0.1;
          for (const p of tri) {
            pos.push(p[0], p[1], p[2]);
            col.push(cc[0] * j, cc[1] * j, cc[2] * j);
          }
        }
      }
    // faceted water strip
    const wpos = [],
      wcol = [],
      wc = rgb(T.water),
      wc2 = rgb(T.water2);
    for (let x = -44; x < 62; x += 1.5)
      for (let zi = 0; zi < 4; zi++) {
        const z = 14.7 + zi * 0.65;
        const q = [
          [x, z],
          [x + 1.5, z],
          [x, z + 0.65],
          [x + 1.5, z + 0.65],
        ].map(p => [p[0], 0.1, p[1]]);
        for (const tri of [
          [q[0], q[2], q[1]],
          [q[1], q[2], q[3]],
        ])
          for (const p of tri) {
            const m = 1 - Math.min(1, Math.abs(p[2] - 16) / 1.3);
            const k = m * m * 0.55;
            wpos.push(p[0], p[1], p[2]);
            wcol.push(wc[0] + (wc2[0] - wc[0]) * k, wc[1] + (wc2[1] - wc[1]) * k, wc[2] + (wc2[2] - wc[2]) * k);
          }
      }
    G3.setTerrain(new Float32Array(pos), new Float32Array(col), new Float32Array(wpos), new Float32Array(wcol));
    // ---- scenery: clustered groves, small scatter, far ranges, arena dressing. All baked into one static mesh.
    const SC = {
      round: {
        big: ['tree', 'tree', 'pine', 'bush'],
        small: ['tuft', 'tuft', 'tuft', 'flower', 'flower', 'rock', 'bush', 'bush', 'stump'],
        far: 'mountain',
      },
      pine: { big: ['pine', 'pine', 'pine', 'tree'], small: ['tuft', 'bush', 'stump', 'log', 'rock', 'tuft'], far: 'mountain' },
      dead: { big: ['bones', 'pine', 'rock', 'rock'], small: ['rock', 'tuft', 'bones', 'stump'], far: 'mountain' },
      cactus: { big: ['cactus', 'cactus', 'rock', 'rock'], small: ['rock', 'tuft', 'cactus', 'rock'], far: 'mesa' },
      rock: { big: ['rock', 'anvil', 'rock', 'ember'], small: ['rock', 'ember', 'crate', 'barrel'], far: 'mountain' },
      autumn: {
        big: ['autumn', 'autumn', 'pine', 'autumn'],
        small: ['tuft', 'flower', 'stump', 'log', 'rock', 'bush'],
        far: 'mountain',
      },
      marsh: { big: ['pine', 'mush', 'pine', 'bush'], small: ['reeds', 'reeds', 'mush', 'tuft', 'log'], far: 'mountain' },
      desert: { big: ['palm', 'cactus', 'rock', 'palm', 'cactus'], small: ['drytuft', 'rock', 'cactus', 'drytuft'], far: 'dune' },
      ice: { big: ['icespike', 'pine', 'icespike', 'rock'], small: ['rock', 'icicle', 'icespike'], far: 'mountain' },
      stone: {
        big: ['pillar', 'rock', 'pine', 'rock', 'pillar'],
        small: ['rock', 'rock', 'tuft', 'cairn', 'tuft'],
        far: 'mountain',
      },
      lava: { big: ['obsidian', 'rock', 'ember', 'obsidian'], small: ['ember', 'rock', 'obsidian'], far: 'mountain' },
    }[md.tree] || { big: ['tree'], small: ['tuft'], far: 'mountain' };
    const cold = T.ice || themeId === 'snow',
      hot = T.lava;
    let small = SC.small.slice();
    if (cold && md.tree !== 'ice') small = ['rock', 'icicle', 'rock', 'stump'];
    if (hot && md.tree !== 'lava') small = ['rock', 'ember', 'rock', 'ember'];
    if (themeId === 'dusk' || themeId === 'eclipse') small = small.concat(['crystal', 'crystal']);
    if (themeId === 'farm') small = small.concat(['fence', 'hay', 'fence']);
    if (themeId === 'forge') small = small.concat(['crate', 'barrel', 'anvil']);
    props = [];
    const ok = (px, pz, pad) =>
      !(px > -1.8 - pad && px < 19.8 + pad && pz > -1.8 - pad && pz < 33.8 + pad) && Math.abs(pz - 16) > 2.2;
    for (let c = 0; c < 34; c++) {
      const cx = -28 + rnd() * 74,
        cz = -40 + rnd() * 110,
        n = 3 + Math.floor(rnd() * 6);
      for (let k = 0; k < n; k++) {
        const px = cx + (rnd() - 0.5) * 7,
          pz = cz + (rnd() - 0.5) * 7;
        if (!ok(px, pz, 0)) continue;
        const h = hgt(px, pz);
        if (h > 10 || h < 0) continue;
        props.push({
          x: px,
          y: h - 0.05,
          z: pz,
          k: SC.big[Math.floor(rnd() * SC.big.length)],
          s: 0.75 + rnd() * 0.9,
          r: rnd() * TAU,
          seed: c * 9 + k,
        });
      }
    }
    for (let i = 0; i < 900 && props.length < 520; i++) {
      const px = -24 + rnd() * 66,
        pz = -30 + rnd() * 92;
      if (!ok(px, pz, -0.6)) continue;
      const h = hgt(px, pz);
      if (h > 8 || h < 0) continue;
      props.push({
        x: px,
        y: h - 0.02,
        z: pz,
        k: small[Math.floor(rnd() * small.length)],
        s: 0.8 + rnd() * 0.7,
        r: rnd() * TAU,
        seed: i,
      });
    }
    for (let i = 0; i < 14; i++) {
      const a = i / 14;
      props.push({
        x: -40 + a * 98 + (rnd() - 0.5) * 6,
        y: hgt(-40 + a * 98, -62) - 1,
        z: -64 - rnd() * 10,
        k: SC.far,
        s: 1.4 + rnd() * 1.2,
        r: rnd() * 0.6 - 0.3,
        seed: i,
      });
    }
    // arena dressing: grass and flowers hugging the inner walls, reeds by the river
    const dress = cold ? ['icicle'] : hot ? ['ember'] : ['tuft', 'tuft', 'flower', 'tuft'],
      dk = cold || hot ? 0.45 : 1;
    for (let i = 0; i < 70; i++) {
      const side = i % 4,
        t = rnd();
      let px, pz;
      if (side === 0) {
        px = -0.15 + rnd() * 0.35;
        pz = t * 32;
      } else if (side === 1) {
        px = 17.8 + rnd() * 0.35;
        pz = t * 32;
      } else if (side === 2) {
        px = t * 18;
        pz = -0.15 + rnd() * 0.3;
      } else {
        px = t * 18;
        pz = 31.85 + rnd() * 0.3;
      }
      if (Math.abs(pz - 16) < 1.8) continue;
      props.push({
        x: px,
        y: 0,
        z: pz,
        k: dress[Math.floor(rnd() * dress.length)],
        s: (0.6 + rnd() * 0.5) * dk,
        r: rnd() * TAU,
        seed: i,
      });
    }
    if (!cold && !hot)
      for (let i = 0; i < 18; i++) {
        const px = -0.3 + rnd() * 18.6;
        if (BR.some(bx => Math.abs(px - bx) < BRW + 0.5)) continue;
        props.push({
          x: px,
          y: -0.05,
          z: i % 2 ? RY0 - 0.15 : RY1 + 0.15,
          k: 'reeds',
          s: 0.7 + rnd() * 0.4,
          r: rnd() * TAU,
          seed: i,
        });
      }
    if (themeId === 'ice')
      for (let i = 0; i < 26; i++) {
        const px = -0.3 + rnd() * 18.6;
        if (BR.some(bx => Math.abs(px - bx) < BRW + 0.9) || px < 0.4 || px > 17.6) continue;
        props.push({ x: px, y: 0.1, z: 15.4 + rnd() * 1.2, k: 'floe', s: 0.35 + rnd() * 0.35, r: rnd() * TAU, seed: i });
      }
    G3.clearStatic();
    G3.bake(() => {
      for (const p of props) {
        G3.bakeBase(p.y);
        G3.push();
        G3.tr(p.x, p.y, p.z);
        G3.ry(p.r);
        A3.tree(p.k, p.s, p.seed);
        G3.pop();
      }
      G3.bakeBase(0);
      staticArena();
    });
    g3key = themeId + BR.length + g3fx;
    skyKey = '';
  }
  // Frames the arena between the top bar and the hand.
  function fitCam() {
    const r = { x: 2, y: L.top - 6, w: W - 4, h: L.panelY - L.top + 4 };
    G3.fit(r, flip, 0.84, 0.92);
    const cs = [PJ(-0.5, -0.5), PJ(18.5, -0.5), PJ(-0.5, 32.5), PJ(18.5, 32.5)];
    const xs = cs.map(p => p[0]),
      ys = cs.map(p => p[1]);
    L.arena = {
      x: Math.min(...xs),
      y: Math.min(...ys),
      w: Math.max(...xs) - Math.min(...xs),
      h: Math.max(...ys) - Math.min(...ys),
    };
    S = G3.scaleAt(9, flip ? 8 : 24);
  }
  // The low walls, river banks and bridges, in the arena's stone colour.
  function staticArena() {
    // arena curb: continuous low stone walls with posts, open where the river passes
    const wc = theme.stone,
      wd = Art.shade(theme.stone, -0.22),
      wl = Art.shade(theme.stone, 0.1);
    const curb = (x0, z0, x1, z1) => {
      const cx = (x0 + x1) / 2,
        cz = (z0 + z1) / 2,
        hx = Math.abs(x1 - x0) / 2 + 0.12,
        hz = Math.abs(z1 - z0) / 2 + 0.12;
      G3.part('cube', wc, cx, 0.12, cz, hx, 0.14, hz);
      G3.part('cube', wl, cx, 0.27, cz, hx, 0.012, hz);
    };
    curb(-0.5, -0.5, -0.5, 14.6);
    curb(-0.5, 17.4, -0.5, 32.5);
    curb(18.5, -0.5, 18.5, 14.6);
    curb(18.5, 17.4, 18.5, 32.5);
    curb(-0.5, -0.5, 18.5, -0.5);
    curb(-0.5, 32.5, 18.5, 32.5);
    for (let z = -0.5; z <= 32.5; z += 2.5) {
      if (z > 14 && z < 18) continue;
      for (const xx of [-0.5, 18.5]) G3.part('cube', wd, xx, 0.2, z, 0.17, 0.22, 0.17);
    }
    for (let xx = 2; xx <= 17; xx += 2.5) for (const z of [-0.5, 32.5]) G3.part('cube', wd, xx, 0.2, z, 0.17, 0.22, 0.17);
    // river banks: long stone lips with gaps for the bridges
    const segs = BR.map((bx, i) => [i ? BR[i - 1] + BRW + 0.25 : -0.5, bx - BRW - 0.25]);
    segs.push([BR[BR.length - 1] + BRW + 0.25, 18.5]);
    for (const [a0, a1] of segs)
      for (const z of [RY0 - 0.32, RY1 + 0.32]) {
        G3.part('cube', wd, (a0 + a1) / 2, 0.03, z, (a1 - a0) / 2, 0.08, 0.13);
        G3.part('cube', wc, (a0 + a1) / 2, 0.115, z, (a1 - a0) / 2, 0.01, 0.13);
      }
    if (g3fx === 'forest')
      // low bushes around the thickets
      for (const [tx, tz] of THICKETS)
        for (let i = 0; i < 13; i++) {
          const a = (i * TAU) / 13 + tz,
            r = i % 3 ? THICKET_R * 0.95 : THICKET_R * 0.6,
            s = 0.24 + ((i * 5) % 4) * 0.05;
          G3.part(
            'lo',
            ['#3f8a3c', '#4f9a44', '#357a38'][i % 3],
            tx + Math.cos(a) * r,
            s * 0.55,
            tz + Math.sin(a) * r,
            s * 1.15,
            s,
            s * 1.1,
          );
        }
  }
  // The bridges, drawn every frame because heavy troops wear them down: planks go missing, then the whole thing falls and
  // is put back plank by plank.
  function bridges3d(G) {
    const wood = theme.ice ? '#cdb79c' : '#b07b48',
      dk = theme.ice ? '#9a8670' : '#7a5028';
    BR.forEach((bx, i) => {
      const st = (G.br && G.br[i]) || { w: 0, c: 0, d: 0 },
        worn = Math.min(1, st.w / BRIDGE.cap),
        shaky = st.c > 0 ? 1 : 0,
        left = st.d > 0 ? Math.max(0, 7 - Math.ceil(st.d / 9)) : 7; // planks back so far while it's rebuilt
      for (let k = 0; k < 7; k++) {
        if (st.d > 0 && k >= left && k !== 0 && k !== 6) continue;
        const loose = st.d <= 0 && worn > 0.3 && (k * 3 + i) % 7 < worn * 5,
          j = shaky ? Math.sin(time * 34 + k * 2) * 0.04 : 0;
        G3.push();
        G3.tr(bx + j + (loose ? 0.09 : 0), 0.12 - (loose ? 0.035 : 0), RY0 - 0.55 + k * 0.52);
        if (loose) G3.ry((k % 2 ? 1 : -1) * 0.13);
        G3.part(
          'box',
          loose ? Art.shade(wood, -0.24) : k % 2 ? wood : Art.shade(wood, -0.07),
          0,
          0,
          0,
          BRW + 0.08 - (loose ? 0.12 : 0),
          0.07,
          0.27,
        );
        G3.pop();
      }
      for (const sd of [-1, 1]) {
        if (st.d <= 0 && !(worn > 0.75 && sd > 0)) G3.part('box', dk, bx + sd * (BRW + 0.08), 0.36, 16, 0.07, 0.06, 1.75);
        for (const z of [RY0 - 0.6, 16, RY1 + 0.6]) {
          if (st.d > 0 && z === 16) continue;
          G3.part('box', dk, bx + sd * (BRW + 0.08), 0.25, z, 0.1, 0.25, 0.1);
        }
      }
      if (st.d > 0)
        // wreckage in the river
        for (let k = 0; k < 4; k++) {
          G3.push();
          G3.tr(bx - 0.9 + k * 0.6, 0.02 + Math.sin(time * 2 + k) * 0.03, 15.5 + ((k * 7) % 4) * 0.3);
          G3.ry(k * 1.3 + Math.sin(time * 0.7 + k) * 0.2);
          G3.part('box', Art.shade(wood, -0.2), 0, 0, 0, 0.5, 0.05, 0.14);
          G3.pop();
        }
    });
  }
  // Thickets, spots about to be struck, lava on a bridge, and the glow of the towers at night.
  function field3d(G, dt, night) {
    if (g3fx === 'forest') for (const [x, y] of THICKETS) G3.bill(x, 0.022, y, THICKET_R * 1.15, '#1f5a2c', 0.42, 0, 1);
    for (const m of G.marks || []) {
      const col = { rock: '#1e1410', fire: '#ff5a1e', ice: '#8fdcff' }[m.kind],
        p = 1 - m.t / m.T;
      G3.bill(m.x, 0.05, m.y, m.r, col, 0.28, 2, 1);
      G3.bill(m.x, 0.055, m.y, m.r * p, col, 0.4, 2, 1);
      G3.bill(m.x, 0.06, m.y, m.r, m.kind === 'rock' ? '#fff0d0' : col, 0.9, 1, 1);
      if (m.t < 14 && m.kind !== 'ice') {
        const z = m.t * 0.75;
        G3.part(
          'lo',
          m.kind === 'fire' ? '#ff8a3a' : theme.stone,
          m.x,
          z + 0.5,
          m.y,
          0.62,
          0.6,
          0.62,
          undefined,
          m.kind === 'fire' ? 1 : 0,
        );
        if (m.kind === 'fire') fire(m.x, m.y, 1, 0.8, 1);
      }
    }
    const f = G.fx;
    if (f && f.k === 'lava') {
      const bx = BR[f.lane];
      if (f.on) {
        const k = Math.min(1, (50 - f.t) / 6, f.t / 8);
        G3.part('box', '#ff6a1a', bx, 0.16 + 0.12 * k, 16, BRW + 0.7, 0.14 * k + 0.01, 1.35, undefined, 0.85, 0);
        G3.bill(bx, 0.6, 16, 3.2, '#ff8a2a', 0.45 * k, 0, 0, 0, 1, 1);
        if (Math.random() < dt * 40) fire(bx + rr(-1.2, 1.2), 16 + rr(-1, 1), 1, 0.7, 1.2);
      } else G3.bill(bx, 0.24, 16, 1.9, '#ff7a1e', 0.45 + 0.3 * Math.sin(time * 12), 0, 1);
    }
    if (night > 0.02)
      for (const e of G.ents)
        if (e.k === 'tower') {
          G3.bill(e.x, 0.028, e.y, e.king ? 4.2 : 3.4, '#ffc06a', 0.26 * night, 0, 1);
          G3.bill(e.x, e.king ? 1.9 : 1.5, e.y, e.king ? 3 : 2.3, '#ffb04a', 0.3 * night, 0, 0, 0, 1, 1);
        }
  }
  // How far the sun has gone down: [dusk, night], both 0 to 1. The last 20 seconds of the day turn golden, then night
  // falls within 4 seconds. The Hollow is dark already, so its light never changes.
  function skyOf(G) {
    if (!G.feat || !G.feat.day || (G.feat.arena && G.arena === 'hollow')) return [0, 0];
    const lead = Math.min(20 * TICK, G.x2T / 2);
    return [Math.max(0, Math.min(1, (G.tick - (G.x2T - lead)) / lead)), Math.max(0, Math.min(1, (G.tick - G.x2T) / 80))];
  }
  let skyKey = '';
  // Moves the arena's light, fog and sky towards sunset and night.
  function light3d(dusk, night) {
    const k = themeId + '|' + dusk.toFixed(3) + '|' + night.toFixed(3);
    if (k === skyKey) return;
    skyKey = k;
    const md = MOOD[themeId] || MOOD.meadow,
      g = dusk * (1 - night);
    const mixv = (base, dm, nt, abs) =>
      base.map((v, i) => {
        const d = v * (1 + (dm[i] - 1) * g),
          n = abs ? nt[i] : v * nt[i];
        return d + (n - d) * night;
      });
    const fog = mixv(md.fog, [1.08, 0.82, 0.66], [0.07, 0.08, 0.18], true);
    G3.setTheme({
      lc: mixv(md.lc, [1.12, 0.8, 0.52], [0.38, 0.46, 0.68]),
      sc: mixv(md.sc, [1.05, 0.86, 0.72], [0.46, 0.54, 0.74]),
      amb: mixv(md.amb, [1.05, 0.82, 0.7], [0.5, 0.58, 0.84]),
      fog,
      skyTop: mixv(md.skyTop, [1.1, 0.75, 0.7], [0.02, 0.03, 0.1], true),
      skyHz: fog.map(v => Math.min(1, v * (1.06 + night * 0.7))),
    });
  }
  let sandK = 0;
  // A sandstorm over the picture: a tan haze and streaks blowing across.
  function sandOverlay(G, dt) {
    const on = G.fx && G.fx.k === 'desert' ? (G.fx.on ? 1 : 0.3) : 0;
    sandK += (on - sandK) * Math.min(1, dt * 2.5);
    if (sandK < 0.01) return;
    c.save();
    c.fillStyle = `rgba(222,168,96,${(sandK * 0.34).toFixed(3)})`;
    c.fillRect(0, L.top, W, L.panelY - L.top);
    c.strokeStyle = '#ffe6b8';
    c.lineWidth = 1.5;
    for (let i = 0; i < 46; i++) {
      const sp = 0.6 + (i % 5) * 0.16,
        x = ((i * 0.618 + time * sp) % 1.2) * W - W * 0.1,
        y = L.top + ((i * 0.37) % 1) * (L.panelY - L.top) + Math.sin(time * 2 + i) * 6;
      c.globalAlpha = sandK * (0.15 + (i % 4) * 0.08);
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 26 + (i % 7) * 7, y - 3);
      c.stroke();
    }
    c.restore();
  }
  // One unit, building or tower: works out its animation state and draws the model.
  function ent3d(e, v, G, dt) {
    const mine = e.owner === me,
      team = A3.TEAMS[mine ? 0 : 1];
    const fl = Math.abs(e.fx || 0) + Math.abs(e.fy || 0);
    const tyaw = fl > 1e-4 ? Math.atan2(e.fx, e.fy) : e.owner === 0 ? Math.PI : 0;
    if (v.yaw === undefined) v.yaw = tyaw;
    else v.yaw = lerpAng(v.yaw, tyaw, dt * (e.k === 'tower' ? 8 : 11));
    if (e.k === 'tower') {
      const st = {
        team,
        t: time,
        w: 0,
        mv: 0,
        q: v.q,
        rec: v.rec,
        seed: e.id,
        awake: !e.king || G.players[e.owner].awake,
        aimYaw: v.yaw,
      };
      G3.tint(v.flash * 0.45, e.frz > 0, 1);
      G3.push();
      G3.tr(e.x, 0, e.y);
      if (e.king) A3.kingTower(team, st, e.owner === 0 ? 1 : -1);
      else A3.princessTower(team, st, e.owner === 0 ? 1 : -1);
      G3.pop();
      G3.tint(0, 0, 1);
      if (e.frz > 0) G3.part('box', '#cdeeff', e.x, 1.3, e.y, e.king ? 2.0 : 1.5, 1.4, e.king ? 2.0 : 1.5, 0.35, 0.4, 0);
      if (e.slow > 0) G3.bill(e.x, 0.05, e.y, e.king ? 2.6 : 2.1, '#9fdcff', 0.5, 0, 1);
      return;
    }
    const d = UNITS[e.card] || {},
      art = d.art || e.card;
    let z = 0;
    if (e.air) z = 1.45 + Math.sin(time * 2 + v.seed) * 0.12;
    if (e.card === 'boar' && e.y > RY0 - 0.4 && e.y < RY1 + 0.4 && e.deploy <= 0) {
      const f = Math.min(1, Math.max(0, (e.y - (RY0 - 0.4)) / 2.8));
      z = Math.sin((e.owner === 0 ? 1 - f : f) * Math.PI) * 1.4;
    }
    if (e.card === 'salamander' && e.y > RY0 - 0.3 && e.y < RY1 + 0.3 && e.deploy <= 0) {
      const f = Math.min(1, Math.max(0, (e.y - (RY0 - 0.3)) / 2.6));
      z = -Math.sin(f * Math.PI) * 0.34; // half under water
      if (Math.random() < 0.25) ring(e.x, e.y, 0.3, 0.9, '#e8f6ff', 0.4, 0.05);
    }
    let alpha = 1,
      drop = 0,
      sq = 1;
    if (e.deploy > 0) {
      if (v.dp < 0.28) {
        const f = v.dp / 0.28;
        drop = (1 - f) * (1 - f) * 6;
        sq = 1 + (1 - f) * 0.25;
      } else if (v.dp < 0.45) {
        const f = (v.dp - 0.28) / 0.17;
        sq = 1 - Math.sin(f * Math.PI) * 0.28;
        if (!v.dust) {
          v.dust = true;
          puff(e.x, e.y, 5, '#f3ecd9', 0.35, 0.35);
          ring(e.x, e.y, 0.2, 1.1, '#ffffff', 0.3, 0.1);
        }
      } else alpha = 1;
    } else if (v.mv > 0.1) sq = 1 + Math.sin(v.w * 2) * 0.03;
    if (e.chg && Math.random() < 0.5)
      P({
        t: 'smoke',
        x: e.x + rr(-0.2, 0.2),
        y: e.y + rr(-0.2, 0.2),
        z: 0.05,
        vx: 0,
        vy: 0,
        vz: 0.3,
        max: 0.4,
        sz: 0.25,
        grow: 1.4,
        col: '#e8dcc0',
      });
    if (v.faint) alpha = 0.5;
    const k = UK * (d.vis || 1);
    const st = {
      team,
      t: time,
      w: v.w,
      mv: e.deploy > 0 ? 0 : v.mv,
      q: v.q,
      rec: v.rec,
      seed: v.seed,
      chg: e.chg,
      spawnShake: v.spawnShake,
      yaw: v.yaw,
      shield: e.shield > 0,
      heat: e.boss ? e.phase : e.hatT ? 1 - e.hatT / (d.hatchT * TICK) : e.tgt && e.ramp ? v.heat || 0 : 0,
    };
    if (e.frz > 0 || e.stun > 0) {
      st.mv = 0;
      st.t = v.frT !== undefined ? v.frT : (v.frT = time);
    } else v.frT = undefined;
    const ix = v.wx,
      iy = v.wy;
    // war drums: a hot pulse underfoot; slowed: a pale blue one
    if (e.rage > 0) G3.bill(ix, 0.04, iy, e.r * 1.7 + 0.25, '#ff5a2a', 0.45 + 0.25 * Math.sin(time * 14), 0, 1);
    if (e.slow > 0) G3.bill(ix, 0.045, iy, e.r * 1.5 + 0.2, '#9fdcff', 0.6, 0, 1);
    // on fire: a flickering glow round it
    if (e.burn > 0) G3.bill(ix, z + 0.6, iy, e.r * 2 + 0.6, '#ff6a1a', 0.4 + 0.15 * Math.sin(time * 17 + v.seed), 0, 0, 0, 1, 1);
    // shadow
    const sr = (e.k === 'bld' ? e.r * 0.95 : e.r * 1.15 * Math.max(0.85, d.vis || 1)) * (e.air ? 0.85 : 1);
    G3.bill(ix, 0.025, iy, sr, '#1a1020', (e.air ? 0.22 : 0.32) * (drop > 0 ? Math.max(0.2, 1 - drop / 6) : 1), 0, 1);
    if (e.deploy > 0) G3.bill(ix, 0.03, iy, sr * 1.25, mine ? '#7fc0ff' : '#ff8a8a', 0.5 + 0.3 * Math.sin(time * 10), 1, 1);
    G3.tint(v.flash, e.frz > 0, alpha);
    G3.push();
    G3.tr(ix, z + drop, iy);
    if (e.k !== 'bld') G3.ry(v.yaw);
    G3.sc(k / Math.sqrt(sq), k * sq, k / Math.sqrt(sq));
    A3.unit(art, st);
    G3.pop();
    G3.tint(0, 0, 1);
    const top = z + 1.3 * k + 0.1;
    if (e.frz > 0) G3.part('box', '#cdeeff', ix, z + top * 0.45, iy, e.r * 1.25 + 0.1, top * 0.5, e.r * 1.25 + 0.1, 0.38, 0.4, 0);
    if (e.stun > 0)
      for (let i = 0; i < 3; i++) {
        const a = time * 5 + (i * TAU) / 3;
        G3.bill(ix + Math.cos(a) * 0.35, top + 0.1, iy + Math.sin(a) * 0.35, 0.13, '#fff36b', 1, 4, 0, time * 4, 1, 1);
      }
    v.top = top;
  }
  // Projectiles.
  function projs3d(G, a) {
    for (const p of G.projs) {
      const dx = p.tx - p.x,
        dy = p.ty - p.y,
        rem = Math.sqrt(dx * dx + dy * dy);
      const stp = p.spd * DT * a;
      let ix = p.x,
        iy = p.y;
      if (rem > 1e-4) {
        const m = Math.min(stp, rem);
        ix += (dx / rem) * m;
        iy += (dy / rem) * m;
      }
      const prog = Math.min(1, Math.max(0, 1 - (rem - stp) / p.d0));
      const startZ = p.kind === 'tarrow' ? 2.2 : p.kind === 'kball' ? 2.6 : 0.85;
      const arcH =
        p.kind === 'mbomb'
          ? Math.min(5, p.d0 * 0.45)
          : p.kind === 'bomb' || p.kind === 'cball' || p.kind === 'kball' || p.kind === 'orb'
            ? Math.min(2.5, p.d0 * 0.35)
            : p.kind === 'arrow' || p.kind === 'tarrow' || p.kind === 'spear'
              ? Math.min(1.2, p.d0 * 0.12)
              : 0;
      let z = startZ * (1 - prog) + 0.6 * prog + Math.sin(prog * Math.PI) * arcH;
      if (p.kind === 'drop') z = 1.4 * Math.max(0, Math.min(1, p.fall / 8));
      const yaw = Math.atan2(dx, dy),
        slope = (0.6 - startZ) / Math.max(0.3, p.d0) + (Math.cos(prog * Math.PI) * Math.PI * arcH) / Math.max(0.3, p.d0);
      const pitch = Math.atan(slope);
      G3.bill(ix, 0.025, iy, 0.15, '#000000', 0.22, 0, 1);
      switch (p.kind) {
        case 'arrow':
        case 'tarrow':
          G3.push();
          G3.tr(ix, z, iy);
          G3.ry(yaw);
          G3.rx(Math.PI / 2 - pitch);
          G3.sc(1.1, 1.1, 1.1);
          A3.arrow(0.32);
          G3.pop();
          break;
        case 'bullet':
          G3.part('sph', '#fff3b0', ix, z, iy, 0.07, 0.07, 0.07, undefined, 1, 0);
          G3.bill(ix, z, iy, 0.25, '#ffd36b', 0.8, 0, 0, 0, 1, 1);
          break;
        case 'spit':
          G3.part('sph', '#b47cff', ix, z, iy, 0.09, 0.09, 0.09, undefined, 0.8, 0);
          G3.bill(ix, z, iy, 0.3, '#c89cff', 0.6, 0, 0, 0, 1, 1);
          break;
        case 'ember':
          if (Math.random() < 0.6) P({ t: 'fire', x: ix, y: iy, z, vx: 0, vy: 0, vz: 0.2, max: 0.25, sz: 0.14, grow: -1 });
          G3.push();
          G3.tr(ix, z, iy);
          G3.ry(yaw);
          G3.rx(Math.PI / 2 - pitch);
          A3.arrow(0.35);
          G3.pop();
          G3.bill(ix, z, iy, 0.35, '#ff9a30', 0.85, 0, 0, 0, 1, 1);
          break;
        case 'lava':
          if (Math.random() < 0.8) P({ t: 'fire', x: ix, y: iy, z, vx: 0, vy: 0, vz: -0.3, max: 0.35, sz: 0.2, grow: -1 });
          G3.push();
          G3.tr(ix, z, iy);
          G3.ry(time * 7);
          G3.rx(time * 5);
          G3.part('ico', '#4a2a26', 0, 0, 0, 0.19, 0.19, 0.19);
          G3.part('cube', '#ff8a20', 0, 0, 0, 0.14, 0.14, 0.14, undefined, 1, 0);
          G3.pop();
          G3.bill(ix, z, iy, 0.55, '#ff6a20', 0.8, 0, 0, 0, 1, 1);
          break;
        case 'fire':
        case 'orb':
          if (Math.random() < 0.8) P({ t: 'fire', x: ix, y: iy, z, vx: 0, vy: 0, vz: 0.3, max: 0.3, sz: 0.22, grow: -1 });
          G3.part('sph', '#ffd25a', ix, z, iy, 0.18, 0.18, 0.18, undefined, 1, 0);
          G3.bill(ix, z, iy, 0.6, '#ff9a30', 0.85, 0, 0, 0, 1, 1);
          break;
        case 'bomb':
        case 'drop': {
          const r = p.kind === 'drop' ? 0.2 : 0.15;
          G3.part('sph', '#2f3238', ix, z, iy, r, r, r);
          G3.bill(ix + 0.06, z + r + 0.05, iy, 0.08 + Math.random() * 0.05, '#ffd04a', 1, 4, 0, time * 9, 1, 1);
          break;
        }
        case 'cball':
        case 'kball':
          G3.part('sph', '#2a2c31', ix, z, iy, 0.15, 0.15, 0.15);
          break;
        case 'mbomb':
          G3.part('ico', '#2a2c31', ix, z, iy, 0.2, 0.2, 0.2);
          G3.bill(ix + 0.08, z + 0.25, iy, 0.1 + Math.random() * 0.05, '#ffd04a', 1, 4, 0, time * 9, 1, 1);
          break;
        case 'spear':
          G3.push();
          G3.tr(ix, z, iy);
          G3.ry(yaw);
          G3.rx(Math.PI / 2 - pitch);
          G3.part('cube', '#a8743e', 0, 0, 0, 0.02, 0.32, 0.02);
          G3.part('pyr', '#d9e1ea', 0, 0.38, 0, 0.045, 0.09, 0.03);
          G3.pop();
          break;
        case 'hexbolt':
        case 'rime':
        case 'lumen': {
          const cols = {
            hexbolt: ['#c6a0ff', '#9a5cff', '#d6c0ff'],
            rime: ['#e8f8ff', '#6fc8ff', '#ffffff'],
            lumen: ['#fff2b0', '#ffb347', '#fff0c4'],
          }[p.kind];
          G3.push();
          G3.tr(ix, z, iy);
          G3.ry(time * 8);
          G3.part('ico', cols[0], 0, 0, 0, 0.14, 0.14, 0.14, undefined, 1, 0);
          G3.pop();
          G3.bill(ix, z, iy, 0.5, cols[1], 0.7, 0, 0, 0, 1, 1);
          if (Math.random() < 0.5)
            P({ t: 'spark', x: ix, y: iy, z, vx: 0, vy: 0, vz: 0.2, g: 0, max: 0.3, sz: 0.06, col: cols[2] });
          break;
        }
      }
    }
  }
  // Spells in flight.
  function flying3d(dt) {
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i];
      f.life += dt;
      const p = Math.min(1, f.life / Math.max(0.05, f.T));
      if (p >= 1) {
        flying.splice(i, 1);
        continue;
      }
      const rad = CARDS[f.type].rad || 1.2;
      G3.bill(f.x, 0.04, f.y, rad, f.owner === me ? '#9fd0ff' : '#ffb0a0', 0.35 + 0.2 * Math.sin(time * 12), 1, 1);
      if (CARDS[f.type].delay) continue;
      const dist = Math.hypot(f.x - f.sx, f.y - f.sy);
      const H = Math.min(6, dist * 0.35);
      const wx = f.sx + (f.x - f.sx) * p,
        wy = f.sy + (f.y - f.sy) * p;
      const z = Math.sin(p * Math.PI) * H + (1 - p) * 2.5 + 0.3;
      G3.bill(wx, 0.03, wy, 0.45, '#000000', 0.25, 0, 1);
      const yaw = Math.atan2(f.x - f.sx, f.y - f.sy),
        pitch = Math.atan((Math.cos(p * Math.PI) * Math.PI * H - 2.5) / Math.max(0.5, dist));
      if (f.type === 'fireball') {
        fire(wx, wy, 2, 0.6, 0.4);
        for (let k = 1; k <= 2; k++) {
          const q = parts[parts.length - k];
          if (q) q.z = z;
        }
        G3.push();
        G3.tr(wx, z, wy);
        G3.ry(time * 6);
        A3.spellModel('fireball');
        G3.pop();
        G3.bill(wx, z, wy, 1.1, '#ff8a20', 0.9, 0, 0, 0, 1, 1);
      } else if (f.type === 'rocket') {
        P({ t: 'smoke', x: wx, y: wy, z, vx: 0, vy: 0, vz: 0, max: 0.8, sz: 0.3, grow: 1.6, col: '#d8d2ca' });
        G3.push();
        G3.tr(wx, z, wy);
        G3.ry(yaw);
        G3.rx(Math.PI / 2 - pitch);
        G3.sc(1.2, 1.2, 1.2);
        A3.spellModel('rocket');
        G3.pop();
        const tp = [wx - Math.sin(yaw) * 0.7, z - Math.sin(pitch) * 0.7, wy - Math.cos(yaw) * 0.7];
        G3.bill(tp[0], tp[1], tp[2], 0.45, '#ffb030', 0.9, 0, 0, 0, 1, 1);
      } else if (f.type === 'arrows') {
        for (let k2 = 0; k2 < 11; k2++) {
          const kp = Math.min(1, Math.max(0, p * 1.15 - (k2 % 3) * 0.06));
          const ax = f.sx + (f.x - f.sx) * kp + (((k2 * 37) % 7) - 3) * 0.32,
            ay = f.sy + (f.y - f.sy) * kp + (((k2 * 53) % 5) - 2) * 0.32;
          const az = Math.sin(kp * Math.PI) * H + (1 - kp) * 2.5 + 0.3;
          const pt = Math.atan((Math.cos(kp * Math.PI) * Math.PI * H - 2.5) / Math.max(0.5, dist));
          G3.push();
          G3.tr(ax, az, ay);
          G3.ry(yaw);
          G3.rx(Math.PI / 2 - pt);
          A3.arrow(0.35);
          G3.pop();
        }
      } else if (f.type === 'gobdrop') {
        G3.push();
        G3.tr(wx, z, wy);
        G3.rx(f.life * 8);
        G3.sc(0.9, 0.9, 0.9);
        A3.spellModel('gobdrop');
        G3.pop();
      }
    }
  }
  // Particles. The ones that need text go to the 2D canvas.
  function parts3d(dt) {
    ov.length = 0;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life >= p.max) {
        parts.splice(i, 1);
        continue;
      }
      const f = p.life / p.max;
      if (p.vx !== undefined) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      if (p.vz !== undefined) {
        p.z += p.vz * dt;
        if (p.g) p.vz -= p.g * dt;
        if (p.bounce && p.z < 0) {
          p.z = 0;
          p.vz = -p.vz * 0.35;
          p.vx *= 0.6;
          p.vy *= 0.6;
        }
      }
      if (p.vr) p.rot += p.vr * dt * (p.z <= 0.01 && p.bounce ? 0.2 : 1);
      const z = p.z || 0;
      switch (p.t) {
        case 'smoke': {
          const r = p.sz * (1 + f * (p.grow || 1)) * 0.9;
          G3.push();
          G3.tr(p.x, z + 0.1 + r * 0.5, p.y);
          G3.ry(p.life * 1.5 + (p.rot || 0));
          G3.part('lo', p.col, 0, 0, 0, r, r * 0.85, r, (1 - f) * 0.85, 0.15, 0);
          G3.pop();
          break;
        }
        case 'fire': {
          const r = Math.max(0.03, p.sz * (1 + f * (p.grow || 0))) * 0.8;
          G3.push();
          G3.tr(p.x, z + 0.15, p.y);
          G3.ry(p.life * 6);
          G3.rx(p.life * 4);
          G3.part('cube', f < 0.3 ? '#fff0a0' : f < 0.6 ? '#ffa030' : '#d8461a', 0, 0, 0, r, r, r, (1 - f) * 0.95, 1, 0);
          G3.pop();
          break;
        }
        case 'flame': {
          // a tongue of fire that stands upright
          const r = p.sz * (1 - f * 0.7) * 0.62;
          G3.push();
          G3.tr(p.x, z, p.y);
          G3.ry(p.x * 9 + p.life * 3);
          G3.part('pyr', f < 0.35 ? '#ffc62e' : f < 0.65 ? '#ff8a1a' : '#e8481a', 0, r, 0, r, r * 1.9, r, 1 - f * f * 0.7, 1, 0);
          G3.pop();
          break;
        }
        case 'spark': {
          const r = Math.max(0.03, p.sz * 0.9);
          G3.push();
          G3.tr(p.x, z, p.y);
          G3.ry(p.life * 9);
          G3.rz(0.6);
          G3.part('cube', p.col, 0, 0, 0, r, r, r, 1 - f, 1, 0);
          G3.pop();
          break;
        }
        case 'ring': {
          const r = p.r0 + (p.r1 - p.r0) * (1 - Math.pow(1 - f, 2));
          G3.bill(p.x, 0.05, p.y, r, p.col, (1 - f) * 0.9, 1, 1);
          break;
        }
        case 'flash':
          G3.bill(p.x, z + 0.3, p.y, p.sz * (0.7 + f * 0.6), p.col, (1 - f) * 0.8, 0, 0, 0, 1, 1);
          break;
        case 'soul':
          G3.bill(p.x + Math.sin(f * 10) * 0.1, z + 0.3, p.y, p.sz * (1 - f * 0.4), p.col, (1 - f) * 0.7, 0, 0);
          break;
        case 'debris':
        case 'plank':
        case 'bone':
        case 'ice':
        case 'feather': {
          const a = f > 0.8 ? (1 - f) * 5 : 1,
            s = p.sz;
          G3.push();
          G3.tr(p.x, z + s * 0.5, p.y);
          G3.ry(p.rot);
          G3.rx(p.rot * 0.7);
          if (p.t === 'debris') G3.part('box', p.col, 0, 0, 0, s, s * 0.7, s * 0.8, a);
          else if (p.t === 'plank') G3.part('box', '#a8743e', 0, 0, 0, s * 1.4, s * 0.3, s * 0.5, a);
          else if (p.t === 'bone') {
            G3.part('cyl', '#efe9da', 0, 0, 0, s * 0.18, s, s * 0.18, a);
            G3.part('sph', '#efe9da', 0, s, 0, s * 0.3, s * 0.3, s * 0.3, a);
            G3.part('sph', '#efe9da', 0, -s, 0, s * 0.3, s * 0.3, s * 0.3, a);
          } else if (p.t === 'ice') G3.part('cone', '#e6f8ff', 0, 0, 0, s * 0.5, s * 1.3, s * 0.5, a * 0.85, 0.4, 0);
          else G3.part('sph', p.col, 0, 0, 0, s, s * 0.2, s * 0.45, a);
          G3.pop();
          break;
        }
        case 'stuck': {
          const a = f > 0.8 ? (1 - f) * 5 : 1;
          G3.push();
          G3.tr(p.x, 0.2, p.y);
          G3.rz(p.rot);
          G3.rx(0.25);
          G3.tint(0, 0, a);
          A3.arrow(0.25);
          G3.tint(0, 0, 1);
          G3.pop();
          break;
        }
        case 'text':
        case 'bolt':
        case 'line':
          ov.push(p);
          break;
      }
    }
  }
  // Marks on the ground: scorches, frost, spell circles.
  function decals3d(dt) {
    for (let i = decals.length - 1; i >= 0; i--) {
      const d = decals[i];
      d.life += dt;
      if (d.life >= d.max) {
        decals.splice(i, 1);
        continue;
      }
      const f = 1 - d.life / d.max;
      if (d.t === 'scorch') {
        if (Math.abs(d.y - 16) < 1.5) continue;
        G3.bill(d.x, 0.02, d.y, d.r, '#2a1e18', 0.32 * f, 2, 1);
      } else {
        const a = Math.min(1, d.life * 4) * Math.min(1, (d.max - d.life) * 2);
        G3.bill(d.x, 0.03, d.y, d.r, d.col || '#dff7ff', 0.4 * a, 2, 1);
        G3.bill(d.x, 0.035, d.y, d.r, d.edge || (d.col ? '#b6e05a' : '#ffffff'), 0.8 * a, 1, 1);
      }
    }
  }
  // Lava on the ground: a dark crust, the melt, and a few bright spots that drift about in it.
  function pools3d(G) {
    for (const q of G.pools || []) {
      const k = q.r * poolSize(q),
        s = q.x * 3.7 + q.y;
      G3.bill(q.x, 0.05, q.y, k * 1.12, '#38171a', 0.85, 2, 1);
      G3.bill(q.x, 0.056, q.y, k, '#e8481a', 0.95, 2, 1);
      G3.bill(q.x, 0.062, q.y, k * 0.72, '#ff8a20', 0.9, 2, 1);
      for (let i = 0; i < 5; i++) {
        const a = s + i * 1.26 + time * (i % 2 ? 0.35 : -0.25),
          d = k * (0.25 + (i % 3) * 0.2);
        G3.bill(
          q.x + Math.cos(a) * d,
          0.068,
          q.y + Math.sin(a) * d,
          k * (0.16 + 0.05 * Math.sin(time * 3 + i * 2)),
          '#ffe07a',
          0.9,
          2,
          1,
        );
      }
      G3.bill(q.x, 0.075, q.y, k * 1.7, '#ff6a20', 0.3 + 0.06 * Math.sin(time * 4 + s), 0, 1, 0, 1, 1);
    }
  }
  // The circles a lesson asks for a card in, with an arrow bobbing over each.
  function spots3d(spots) {
    for (const s of spots || []) {
      const k = s.r * (1 + 0.06 * Math.sin(time * 5));
      G3.bill(s.x, 0.07, s.y, k, '#f2802a', 0.45, 2, 1);
      G3.bill(s.x, 0.08, s.y, k * 1.15, '#c8401a', 1, 1, 1);
      G3.bill(s.x, 0.09, s.y, k * 0.8, '#fff4e3', 1, 1, 1);
      G3.push();
      G3.tr(s.x, 1.5 + 0.25 * Math.sin(time * 5), s.y);
      G3.ry(time * 2);
      G3.part('pyr', '#f2802a', 0, 0, 0, 0.36, -0.55, 0.36, undefined, 0.5);
      G3.pop();
    }
  }
  // Tints the tiles where you can't deploy.
  function zone3d(G) {
    for (let j = 0; j < AH; j++)
      for (let i = 0; i < AW; i++) {
        const wx = i + 0.5,
          wy = j + 0.5;
        if (!Sim.canDeploy(G, me, 'knight', wx, wy) && !Sim.inTowerFoot(G, wx, wy))
          G3.bill(wx, 0.04, wy, 0.5, '#ff3030', 0.28, 3, 1);
      }
  }
  // Preview of the card being dragged, with its range.
  function ghost3d(G, dg) {
    const d = dg.def,
      wx = dg.wx,
      wy = dg.wy;
    if (d.type === 'spell') {
      const r = d.rad || 1.2;
      G3.bill(wx, 0.05, wy, r, '#ffffff', 0.25, 2, 1);
      G3.bill(wx, 0.06, wy, r, '#ffffff', 0.9, 1, 1);
      if (d.anywhere) {
        G3.push();
        G3.tr(wx, 1.2, wy);
        G3.ry(time * 2);
        G3.tint(0, 0, 0.75);
        A3.spellModel(dg.card);
        G3.tint(0, 0, 1);
        G3.pop();
      }
      return;
    }
    const ok = dg.valid,
      fr = d.type === 'building' ? 1.0 : 0.5;
    G3.bill(wx, 0.05, wy, fr, ok ? '#ffffff' : '#ff3030', 0.35, 3, 1);
    if (d.rng && d.rng > 2 && ok) G3.bill(wx, 0.06, wy, d.rng + d.r, '#ffffff', 0.5, 1, 1);
    const team = A3.TEAMS[0],
      n = d.count || 1,
      f = FORM[n] || FORM[1];
    G3.tint(ok ? 0 : 0.5, false, ok ? 0.6 : 0.4);
    for (let i = 0; i < n; i++) {
      const ox2 = f[i][0],
        oy2 = me === 0 ? f[i][1] : -f[i][1];
      const k = UK * (d.vis || 1);
      G3.push();
      G3.tr(wx + ox2, d.air ? 1.45 : 0, wy + oy2);
      G3.ry(me === 0 ? Math.PI : 0);
      G3.sc(k, k, k);
      A3.unit(dg.card, { team, t: time, w: 0, mv: 0, q: 0, rec: 1, seed: i, yaw: me === 0 ? Math.PI : 0 });
      G3.pop();
    }
    G3.tint(0, 0, 1);
  }
  // One frame of the battle in 3D, then the HUD on top.
  function frame3d(G, alpha, dt, ui) {
    time += dt;
    me = ui.me;
    flip = me === 1;
    theme = THEMES[ui.theme] || THEMES.meadow;
    themeId = ui.theme;
    Sim.useLanes(G);
    g3fx = G.feat && G.feat.arena ? G.arena : '';
    if (g3key !== themeId + BR.length + g3fx) build3d();
    const [dusk, night] = skyOf(G);
    light3d(dusk, night);
    const key = flip + '|' + W + '|' + H;
    if (camKey !== key) {
      fitCam();
      camKey = key;
    }
    if (shake > 0.05 && ui.shake !== false) {
      G3.shake(rr(-1, 1) * shake * 0.0022, rr(-1, 1) * shake * 0.0022);
      shake *= Math.pow(0.0015, dt);
    } else if (shake) {
      shake = 0;
      G3.shake(0, 0);
    }
    G3.begin();
    decals3d(dt);
    pools3d(G);
    embers(G, dt);
    bridges3d(G);
    field3d(G, dt, night);
    spots3d(ui.spots);
    if (ui.drag && ui.drag.overArena && ui.drag.def.type !== 'spell' && !ui.drag.def.anywhere) zone3d(G);
    for (const r of G.ruins) {
      G3.push();
      G3.tr(r.x, 0, r.y);
      A3.ruins(r.king, A3.TEAMS[r.owner === me ? 0 : 1], r.lane * 3 + r.owner + 1);
      G3.pop();
    }
    const list = [];
    for (const e of G.ents) {
      const v = updVis(e, G, alpha, dt);
      if (e.k === 'troop' && Sim.hidden(G, e)) {
        // in a thicket: the other side sees nothing, you see your own troops faintly
        if (e.owner !== me) continue;
        v.faint = true;
      } else v.faint = false;
      list.push({ e, v });
      ent3d(e, v, G, dt);
    }
    projs3d(G, alpha);
    flying3d(dt);
    parts3d(dt);
    if (ui.drag && ui.drag.overArena) ghost3d(G, ui.drag);
    G3.end(time, 0);
    // ---- 2D overlay
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    if (!vign || vign.w !== W || vign.h !== H) {
      vign = {
        w: W,
        h: H,
        g: c.createRadialGradient(W / 2, H * 0.48, Math.min(W, H) * 0.35, W / 2, H * 0.48, Math.max(W, H) * 0.75),
      };
      vign.g.addColorStop(0, 'rgba(40,20,10,0)');
      vign.g.addColorStop(1, 'rgba(40,20,10,0.38)');
    }
    weather(dt);
    sandOverlay(G, dt);
    if (!ui.noHud) for (const it of list) bars3d(it.e, it.v, G);
    for (const p of ov) {
      const f = p.life / p.max;
      if (p.t === 'text') {
        const q = PJ(p.x, p.y, p.z),
          sc0 = SCA(p.x, p.y);
        c.globalAlpha = f > 0.7 ? (1 - f) / 0.3 : 1;
        const sz = Math.round(p.sz * sc0 * 1.1 * (f < 0.1 ? 0.6 + f * 4 : 1));
        txt(p.s, q[0], q[1], sz, p.col, 'center');
        c.globalAlpha = 1;
      } else if (p.t === 'line') {
        // a beam or a chain of lightning between points in the world
        c.globalAlpha = (1 - f) * (p.steady || Math.random() > 0.3 ? 1 : 0.4);
        c.lineCap = 'round';
        c.lineJoin = 'round';
        const pts = p.pts.map(q => PJ(q[0], q[1], q[2])),
          sc0 = SCA(p.x, p.y);
        for (const [w, col] of [
          [Math.max(3, sc0 * 0.16 * p.w), p.col],
          [Math.max(1.5, sc0 * 0.06 * p.w), '#ffffff'],
        ]) {
          c.strokeStyle = col;
          c.lineWidth = w;
          c.beginPath();
          pts.forEach((q, k) => (k ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])));
          c.stroke();
        }
        c.globalAlpha = 1;
      } else {
        c.globalAlpha = (1 - f) * (Math.random() < 0.3 ? 0.4 : 1);
        c.lineCap = 'round';
        const pts = p.pts.map(q => PJ(q[0], p.y, 9 - q[1]));
        for (const [w, col] of [
          [Math.max(3, S * 0.16), '#ffffff'],
          [Math.max(1.5, S * 0.06), '#8ff0ff'],
        ]) {
          c.strokeStyle = col;
          c.lineWidth = w;
          c.beginPath();
          pts.forEach((q, k) => (k ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])));
          c.stroke();
        }
        c.globalAlpha = 1;
      }
    }
    // opponent card pops
    for (let i = plays.length - 1; i >= 0; i--) {
      const p = plays[i];
      p.life += dt;
      if (p.life >= p.max) {
        plays.splice(i, 1);
        continue;
      }
      const f = p.life / p.max,
        img = Art.portrait(p.card, 64, 1),
        sc0 = SCA(p.x, p.y);
      const q = PJ(p.x, p.y, 2.0 + f * 0.6),
        w = sc0 * 1.15,
        h = w * 1.2;
      c.save();
      c.globalAlpha = f > 0.7 ? (1 - f) / 0.3 : Math.min(1, f * 6);
      c.fillStyle = '#ff5050';
      Art.RR(c, q[0] - w / 2 - 2, q[1] - h - 2, w + 4, h + 4, 5);
      c.fill();
      c.drawImage(img, q[0] - w / 2, q[1] - h, w, h);
      c.restore();
    }
    if (!ui.noHud) hud(G, ui, dt);
  }
  // Health bars, on the 2D canvas.
  function bars3d(e, v, G) {
    const mine = e.owner === me,
      col = mine ? UI.blue : UI.red;
    if (e.k === 'tower') {
      const q = PJ(e.x, e.y, e.king ? 3.7 : 2.85),
        sc0 = SCA(e.x, e.y);
      const w = sc0 * (e.king ? 2.8 : 2.2),
        h = Math.max(8, sc0 * 0.42),
        x = q[0] - w / 2,
        y = q[1] - h;
      c.fillStyle = 'rgba(27,24,48,0.85)';
      c.fillRect(x - 2, y - 2, w + 4, h + 4);
      const f = Math.max(0, e.hp / e.maxHp);
      c.fillStyle = col;
      c.fillRect(x, y, w * f, h);
      c.fillStyle = 'rgba(255,255,255,0.18)';
      c.fillRect(x, y, w * f, h * 0.4);
      txt(String(Math.ceil(e.hp)), q[0], y + h / 2 + 1, Math.round(h * 0.9), UI.cream, 'center');
      if (e.king) {
        c.fillStyle = col;
        hexPath(x - h * 0.2, y + h / 2, h * 0.75, false);
        c.fill();
        c.fillStyle = UI.gold;
        hexPath(x - h * 0.2, y + h / 2, h * 0.45, false);
        c.fill();
      }
      return;
    }
    if ((e.hp >= e.maxHp && e.k !== 'bld') || e.boss) return; // a boss has the big bar at the top
    const top = v.top || 1.4,
      q = PJ(v.wx, v.wy, top + 0.15),
      sc0 = SCA(v.wx, v.wy);
    const w = sc0 * Math.max(0.8, Math.min(1.8, e.r * 2.2)),
      h = Math.max(4, sc0 * 0.18);
    c.fillStyle = 'rgba(27,24,48,0.85)';
    c.fillRect(q[0] - w / 2 - 1, q[1] - 1, w + 2, h + 2);
    c.fillStyle = col;
    c.fillRect(q[0] - w / 2, q[1], w * Math.max(0, e.hp / e.maxHp), h);
  }
  // Forgets everything from the last battle.
  function clear() {
    vis.clear();
    parts = [];
    decals = [];
    flying = [];
    banners = [];
    bubbles = [];
    plays = [];
    crownsFly = [];
    shake = 0;
    for (let i = 0; i < 4; i++) {
      lastHand[i] = null;
      cardAnim[i] = 0;
    }
  }
  // 2 = full, 1 = performance (lower resolution, no outlines, fewer particles).
  function setQuality(q) {
    if (q === quality && cv.width) return;
    quality = q;
    Art.setOutline(q === 2);
    resize();
  }
  // Screen point to arena position.
  function pick(sx, sy) {
    if (mode3d) return G3.unproject(sx, sy);
    return { x: WX(sx), y: WY(sy) };
  }

  return {
    init,
    resize,
    frame,
    onEvents,
    banner,
    bubble,
    clear,
    L,
    X,
    Y,
    WX,
    WY,
    pick,
    project: PJ,
    get mode3d() {
      return mode3d;
    },
    get S() {
      return S;
    },
    get W() {
      return W;
    },
    get H() {
      return H;
    },
    setQuality,
    get flip() {
      return flip;
    },
    set flip(v) {
      flip = v;
    },
  };
})();
