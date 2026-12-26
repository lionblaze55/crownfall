'use strict';
// Paints textures on canvases at start-up: the material tiles and the arena floor.
const Paint = (() => {
  const TAU = Math.PI * 2;
  // Seeded random numbers, so the textures are the same every time.
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      s >>>= 0;
      return s / 4294967296;
    };
  }
  // Grey as a CSS colour, for material tiles.
  const g = v => {
    v = Math.max(0, Math.min(255, v | 0));
    return `rgb(${v},${v},${v})`;
  };
  // Tinted grey.
  const gt = (v, tr, tg, tb) =>
    `rgb(${Math.max(0, Math.min(255, v + (tr || 0))) | 0},${Math.max(0, Math.min(255, v + (tg || 0))) | 0},${Math.max(0, Math.min(255, v + (tb || 0))) | 0})`;
  // New canvas.
  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h || w;
    return c;
  }
  // draw with wrap-around so the texture tiles seamlessly
  function wrap(x, S, fn) {
    for (const dx of [-S, 0, S])
      for (const dy of [-S, 0, S]) {
        x.save();
        x.translate(dx, dy);
        fn();
        x.restore();
      }
  }
  // One brush stroke.
  function stroke(x, x0, y0, len, ang, w, col, curve) {
    x.strokeStyle = col;
    x.lineWidth = w;
    x.lineCap = 'round';
    x.beginPath();
    x.moveTo(x0, y0);
    const mx = x0 + Math.cos(ang) * len * 0.5 + Math.cos(ang + 1.57) * (curve || 0),
      my = y0 + Math.sin(ang) * len * 0.5 + Math.sin(ang + 1.57) * (curve || 0);
    x.quadraticCurveTo(mx, my, x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
    x.stroke();
  }
  // Soft random blobs.
  function blotches(x, S, r, n, spread, rmin, rmax, alpha) {
    for (let i = 0; i < n; i++) {
      const cx = r() * S,
        cy = r() * S,
        rad = rmin + r() * (rmax - rmin),
        v = 128 + (r() - 0.5) * spread;
      wrap(x, S, () => {
        const gr = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
        gr.addColorStop(0, `rgba(${v | 0},${v | 0},${v | 0},${alpha})`);
        gr.addColorStop(1, `rgba(${v | 0},${v | 0},${v | 0},0)`);
        x.fillStyle = gr;
        x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
      });
    }
  }
  // Many short brush strokes.
  function brushes(x, S, r, n, len, w, spread, angBase, angVar, alpha) {
    x.globalAlpha = alpha;
    for (let i = 0; i < n; i++) {
      const x0 = r() * S,
        y0 = r() * S,
        a = angBase + (r() - 0.5) * angVar,
        v = 128 + (r() - 0.5) * spread,
        L = len * (0.5 + r()),
        W = w * (0.6 + r() * 0.8),
        cu = (r() - 0.5) * L * 0.4;
      wrap(x, S, () => stroke(x, x0, y0, L, a, W, g(v), cu));
    }
    x.globalAlpha = 1;
  }
  const S = 256;
  const P = {};
  P.plain = (x, r) => {
    blotches(x, S, r, 40, 34, 20, 70, 0.5);
    brushes(x, S, r, 160, 26, 6, 30, 0, 6.3, 0.35);
  };
  P.cloth = (x, r) => {
    blotches(x, S, r, 30, 30, 20, 60, 0.5);
    x.globalAlpha = 0.18;
    for (let i = 0; i < S; i += 4) {
      x.fillStyle = g(i % 8 ? 100 : 160);
      x.fillRect(0, i, S, 1.5);
      x.fillRect(i, 0, 1.5, S);
    }
    x.globalAlpha = 1;
    brushes(x, S, r, 90, 40, 7, 40, 1.4, 0.6, 0.3);
    x.globalAlpha = 0.35;
    x.setLineDash([5, 5]);
    x.strokeStyle = g(185);
    x.lineWidth = 1.5;
    x.beginPath();
    x.moveTo(0, 40);
    x.lineTo(S, 40);
    x.moveTo(0, 168);
    x.lineTo(S, 168);
    x.stroke();
    x.setLineDash([]);
    x.globalAlpha = 1;
  };
  P.wood = (x, r) => {
    x.fillStyle = g(132);
    x.fillRect(0, 0, S, S);
    for (let i = 0; i < 46; i++) {
      const y = r() * S,
        v = 128 + (r() - 0.5) * 70;
      x.strokeStyle = g(v);
      x.lineWidth = 1 + r() * 3;
      x.globalAlpha = 0.55;
      x.beginPath();
      for (let k = 0; k <= 16; k++) {
        const xx = (k / 16) * S,
          yy = y + Math.sin(k * 0.8 + i) * 3 * r();
        k ? x.lineTo(xx, yy) : x.moveTo(xx, yy);
      }
      x.stroke();
      x.beginPath();
      for (let k = 0; k <= 16; k++) {
        const xx = (k / 16) * S,
          yy = y + S + Math.sin(k * 0.8 + i) * 2;
        k ? x.lineTo(xx, yy - S) : x.moveTo(xx, yy - S);
      }
      x.stroke();
    }
    x.globalAlpha = 1;
    for (let i = 0; i < 4; i++) {
      const cx = r() * S,
        cy = r() * S;
      wrap(x, S, () => {
        x.strokeStyle = g(70);
        x.lineWidth = 2;
        for (let k = 1; k < 4; k++) {
          x.beginPath();
          x.ellipse(cx, cy, 4 * k + 3, 2 * k + 1.5, 0, 0, TAU);
          x.stroke();
        }
      });
    }
    x.fillStyle = g(60);
    for (const y of [0, 64, 128, 192]) x.fillRect(0, y, S, 3);
    x.fillStyle = g(175);
    for (const y of [3, 67, 131, 195]) x.fillRect(0, y, S, 2);
  };
  P.stone = (x, r) => {
    x.fillStyle = g(85);
    x.fillRect(0, 0, S, S);
    const rows = 5,
      rh = S / rows;
    for (let j = 0; j < rows; j++) {
      const off = j % 2 ? rh * 0.7 : 0;
      let xx = -off;
      while (xx < S) {
        const w = rh * (1.1 + r() * 0.9),
          v = 120 + (r() - 0.5) * 50;
        const bx = xx + 3,
          by = j * rh + 3,
          bw = w - 6,
          bh = rh - 6;
        wrap(x, S, () => {
          x.fillStyle = g(v);
          x.beginPath();
          x.roundRect(bx, by, bw, bh, 7);
          x.fill();
          x.fillStyle = g(v + 32);
          x.beginPath();
          x.roundRect(bx + 2, by + 2, bw - 8, 5, 3);
          x.fill();
          x.fillStyle = g(v - 30);
          x.fillRect(bx + 4, by + bh - 6, bw - 8, 4);
        });
        xx += w;
      }
    }
    brushes(x, S, r, 140, 10, 3, 60, 0, 6.3, 0.25);
    for (let i = 0; i < 18; i++) {
      const x0 = r() * S,
        y0 = r() * S;
      wrap(x, S, () => stroke(x, x0, y0, 10 + r() * 14, r() * 6.3, 1.5, g(55), 3));
    }
  };
  P.metal = (x, r) => {
    const gr = x.createLinearGradient(0, 0, 0, S);
    gr.addColorStop(0, g(150));
    gr.addColorStop(0.5, g(118));
    gr.addColorStop(1, g(140));
    x.fillStyle = gr;
    x.fillRect(0, 0, S, S);
    brushes(x, S, r, 260, 60, 1.5, 70, 0, 0.08, 0.35);
    for (let i = 0; i < 25; i++) {
      const x0 = r() * S,
        y0 = r() * S;
      wrap(x, S, () => stroke(x, x0, y0, 6 + r() * 20, r() * 6.3, 1, g(r() < 0.5 ? 70 : 210), 0));
    }
    for (let i = 0; i < 6; i++) {
      const x0 = r() * S,
        y0 = r() * S;
      wrap(x, S, () => {
        x.fillStyle = g(90);
        x.beginPath();
        x.arc(x0, y0, 4, 0, TAU);
        x.fill();
        x.fillStyle = g(190);
        x.beginPath();
        x.arc(x0 - 1, y0 - 1, 1.8, 0, TAU);
        x.fill();
      });
    }
  };
  P.skin = (x, r) => {
    blotches(x, S, r, 50, 16, 20, 80, 0.6);
    brushes(x, S, r, 60, 30, 10, 14, 0, 6.3, 0.25);
    for (let i = 0; i < 30; i++) {
      const x0 = r() * S,
        y0 = r() * S;
      wrap(x, S, () => {
        x.fillStyle = gt(118, 14, -4, -6);
        x.globalAlpha = 0.25;
        x.beginPath();
        x.arc(x0, y0, 6 + r() * 10, 0, TAU);
        x.fill();
        x.globalAlpha = 1;
      });
    }
  };
  P.hair = (x, r) => {
    blotches(x, S, r, 20, 40, 30, 80, 0.5);
    brushes(x, S, r, 420, 70, 2.5, 110, 1.57, 0.35, 0.55);
  };
  P.leather = (x, r) => {
    blotches(x, S, r, 70, 50, 10, 40, 0.6);
    for (let i = 0; i < 40; i++) {
      const x0 = r() * S,
        y0 = r() * S;
      wrap(x, S, () => stroke(x, x0, y0, 8 + r() * 18, r() * 6.3, 1.2, g(80), 4));
    }
    x.globalAlpha = 0.5;
    x.setLineDash([4, 4]);
    x.strokeStyle = g(190);
    x.lineWidth = 2;
    x.strokeRect(10, 10, S - 20, S - 20);
    x.setLineDash([]);
    x.globalAlpha = 1;
  };
  P.gold = (x, r) => {
    blotches(x, S, r, 40, 50, 20, 60, 0.6);
    for (let i = 0; i < 26; i++) {
      const cx = r() * S,
        cy = r() * S,
        rad = 8 + r() * 16;
      wrap(x, S, () => {
        x.strokeStyle = g(r() < 0.5 ? 200 : 80);
        x.lineWidth = 2;
        x.beginPath();
        x.arc(cx, cy, rad, r() * 6, r() * 6 + 3.5);
        x.stroke();
      });
    }
    for (let i = 0; i < 30; i++) {
      const x0 = r() * S,
        y0 = r() * S;
      wrap(x, S, () => {
        x.fillStyle = g(240);
        x.beginPath();
        x.arc(x0, y0, 1.5 + r() * 1.5, 0, TAU);
        x.fill();
      });
    }
  };
  P.fur = (x, r) => {
    blotches(x, S, r, 30, 40, 20, 60, 0.5);
    brushes(x, S, r, 900, 12, 2.2, 90, 1.3, 1.2, 0.5);
  };
  P.bone = (x, r) => {
    blotches(x, S, r, 40, 24, 20, 60, 0.5);
    for (let i = 0; i < 20; i++) {
      const x0 = r() * S,
        y0 = r() * S;
      wrap(x, S, () => stroke(x, x0, y0, 10 + r() * 30, r() * 6.3, 1.2, g(90), 6));
    }
  };
  P.leaf = (x, r) => {
    x.fillStyle = g(110);
    x.fillRect(0, 0, S, S);
    for (let i = 0; i < 520; i++) {
      const x0 = r() * S,
        y0 = r() * S,
        a = r() * 6.3,
        v = 128 + (r() - 0.5) * 90,
        sz = 6 + r() * 9;
      wrap(x, S, () => {
        x.fillStyle = g(v);
        x.beginPath();
        x.ellipse(x0, y0, sz, sz * 0.5, a, 0, TAU);
        x.fill();
        x.strokeStyle = g(v - 30);
        x.lineWidth = 1;
        x.beginPath();
        x.moveTo(x0 - Math.cos(a) * sz, y0 - Math.sin(a) * sz);
        x.lineTo(x0 + Math.cos(a) * sz, y0 + Math.sin(a) * sz);
        x.stroke();
      });
    }
  };
  P.cobble = (x, r) => {
    x.fillStyle = g(80);
    x.fillRect(0, 0, S, S);
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < 8; i++) {
        const cx = i * 32 + 16 + (j % 2) * 16 + (r() - 0.5) * 6,
          cy = j * 32 + 16 + (r() - 0.5) * 6,
          v = 125 + (r() - 0.5) * 50,
          rx = 12 + r() * 3,
          ry = 11 + r() * 3;
        wrap(x, S, () => {
          x.fillStyle = g(v);
          x.beginPath();
          x.ellipse(cx, cy, rx, ry, r(), 0, TAU);
          x.fill();
          x.fillStyle = g(v + 35);
          x.beginPath();
          x.ellipse(cx - 3, cy - 4, rx * 0.55, ry * 0.35, 0, 0, TAU);
          x.fill();
          x.fillStyle = g(v - 35);
          x.beginPath();
          x.ellipse(cx + 2, cy + ry * 0.6, rx * 0.7, ry * 0.25, 0, 0, TAU);
          x.fill();
        });
      }
  };
  P.roof = (x, r) => {
    x.fillStyle = g(90);
    x.fillRect(0, 0, S, S);
    const rows = 8,
      w = 32;
    for (let j = rows; j >= 0; j--)
      for (let i = -1; i <= 8; i++) {
        const cx = i * w + ((j % 2) * w) / 2 + w / 2,
          cy = j * (S / rows),
          v = 130 + (r() - 0.5) * 40;
        x.fillStyle = g(v);
        x.beginPath();
        x.arc(cx, cy, w / 2 - 1, 0, Math.PI);
        x.lineTo(cx - w / 2 + 1, cy - 6);
        x.lineTo(cx + w / 2 - 1, cy - 6);
        x.fill();
        x.fillStyle = g(v + 30);
        x.fillRect(cx - w / 2 + 4, cy - 4, w - 8, 3);
        x.strokeStyle = g(70);
        x.lineWidth = 1.5;
        x.beginPath();
        x.arc(cx, cy, w / 2 - 1, 0, Math.PI);
        x.stroke();
      }
  };
  P.rock = (x, r) => {
    blotches(x, S, r, 60, 60, 20, 70, 0.6);
    for (let i = 0; i < 30; i++) {
      const x0 = r() * S,
        y0 = r() * S;
      wrap(x, S, () => stroke(x, x0, y0, 15 + r() * 40, r() * 6.3, 2, g(60), 10));
    }
    brushes(x, S, r, 120, 14, 4, 60, 0, 6.3, 0.3);
    for (let i = 0; i < 25; i++) {
      const x0 = r() * S,
        y0 = r() * S;
      wrap(x, S, () => {
        x.fillStyle = gt(110, -20, 15, -25);
        x.globalAlpha = 0.4;
        x.beginPath();
        x.arc(x0, y0, 5 + r() * 10, 0, TAU);
        x.fill();
        x.globalAlpha = 1;
      });
    }
  };
  P.banner = (x, r) => {
    blotches(x, S, r, 20, 30, 30, 70, 0.5);
    x.strokeStyle = g(185);
    x.lineWidth = 3;
    x.globalAlpha = 0.6;
    for (let i = -S; i < S * 2; i += 64) {
      x.beginPath();
      x.moveTo(i, 0);
      x.lineTo(i + S, S);
      x.moveTo(i + S, 0);
      x.lineTo(i, S);
      x.stroke();
    }
    x.globalAlpha = 0.5;
    x.fillStyle = g(200);
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 4; i++) {
        x.beginPath();
        x.arc(i * 64 + 32, j * 64, 4, 0, TAU);
        x.fill();
      }
    x.globalAlpha = 1;
    brushes(x, S, r, 60, 40, 6, 30, 1.57, 0.4, 0.25);
  };
  const ORDER = [
    'plain',
    'cloth',
    'wood',
    'stone',
    'metal',
    'skin',
    'hair',
    'leather',
    'gold',
    'fur',
    'bone',
    'leaf',
    'cobble',
    'roof',
    'rock',
    'banner',
  ];
  // All the material tiles, in the order the shader expects.
  function materials() {
    return ORDER.map((k, i) => {
      const c = canvas(S);
      const x = c.getContext('2d');
      x.fillStyle = g(128);
      x.fillRect(0, 0, S, S);
      P[k](x, rng(1000 + i * 77));
      return c;
    });
  }

  // ---------- painted arena ground: 19 x 33 tiles (incl. half-tile border)
  function arena(T, towerPos) {
    const tp = 44,
      W = 19 * tp,
      H = 33 * tp,
      r = rng(9001);
    const c = canvas(W, H),
      x = c.getContext('2d');
    const X = wx => (wx + 0.5) * tp,
      Y = wy => (wy + 0.5) * tp;
    const sh = Art.shade;
    x.fillStyle = T.g2;
    x.fillRect(0, 0, W, H);
    // big soft colour blotches
    for (let i = 0; i < 260; i++) {
      const cx = r() * W,
        cy = r() * H,
        rad = 40 + r() * 150;
      const col = [T.g1, T.g2, sh(T.g1, 0.15), sh(T.g1, 0.25), sh(T.g2, -0.06)][Math.floor(r() * 5)];
      const gr = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
      gr.addColorStop(0, col);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      x.globalAlpha = 0.35;
      x.fillStyle = gr;
      x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
    x.globalAlpha = 1;
    // faint checker for placement readability
    x.fillStyle = 'rgba(255,255,255,0.05)';
    for (let j = 0; j < 32; j++) for (let i = 0; i < 18; i++) if ((i + j) % 2) x.fillRect(X(i), Y(j), tp, tp);
    // brush grass strokes
    x.globalAlpha = 0.8;
    for (let i = 0; i < 4200; i++) {
      const x0 = r() * W,
        y0 = r() * H,
        v = r();
      stroke(
        x,
        x0,
        y0,
        6 + r() * 9,
        -1.57 + (r() - 0.5) * 1.1,
        1.5 + r() * 1.5,
        v < 0.3 ? sh(T.g1, -0.1 - r() * 0.06) : v < 0.9 ? sh(T.g1, 0.12 + r() * 0.16) : sh(T.g2, -0.16),
        (r() - 0.5) * 4,
      );
    }
    x.globalAlpha = 1;
    // worn dirt lanes
    const lane = (x0, y0, x1, y1, w) => {
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.6);
      for (let k = 0; k <= n; k++) {
        const t = k / n,
          px = x0 + (x1 - x0) * t + (r() - 0.5) * 0.4,
          py = y0 + (y1 - y0) * t + (r() - 0.5) * 0.4;
        for (let q = 0; q < 5; q++) {
          x.globalAlpha = 0.16;
          x.fillStyle = q % 2 ? T.path : sh(T.path, -0.12);
          x.beginPath();
          x.ellipse(
            X(px + (r() - 0.5) * w),
            Y(py + (r() - 0.5) * w * 0.7),
            tp * (0.35 + r() * 0.4),
            tp * (0.25 + r() * 0.3),
            r() * 3,
            0,
            TAU,
          );
          x.fill();
        }
      }
      x.globalAlpha = 1;
      for (let k = 0; k < n * 3; k++) {
        const t = r(),
          px = x0 + (x1 - x0) * t + (r() - 0.5) * w,
          py = y0 + (y1 - y0) * t + (r() - 0.5) * w;
        x.fillStyle = sh(T.path, (r() - 0.5) * 0.5);
        x.beginPath();
        x.ellipse(X(px), Y(py), 2 + r() * 3, 1.5 + r() * 2, r() * 3, 0, TAU);
        x.fill();
      }
    };
    for (const bx of BR) {
      lane(bx, 6.5, bx, 25.5, 1.5);
    }
    lane(BR[0], 6.2, BR[BR.length - 1], 6.2, 0.9);
    lane(BR[0], 25.8, BR[BR.length - 1], 25.8, 0.9);
    // cobblestone plazas under towers
    for (const p of [0, 1])
      for (let w = 0; w <= BR.length; w++) {
        const t = towerPos(p, w),
          h = w === BR.length ? 2.4 : 1.9;
        x.fillStyle = 'rgba(40,30,20,0.25)';
        x.beginPath();
        x.roundRect(X(t.x - h) + 4, Y(t.y - h) + 6, h * 2 * tp, h * 2 * tp, 18);
        x.fill();
        x.fillStyle = sh(T.stone, -0.35);
        x.beginPath();
        x.roundRect(X(t.x - h), Y(t.y - h), h * 2 * tp, h * 2 * tp, 18);
        x.fill();
        for (let j = 0; j < h * 2 * 2.2; j++)
          for (let i = 0; i < h * 2 * 2.2; i++) {
            const cx = X(t.x - h) + ((i + 0.5 + (j % 2) * 0.5) * tp) / 2.2,
              cy = Y(t.y - h) + ((j + 0.5) * tp) / 2.2;
            if (cx > X(t.x + h) - 6 || cy > Y(t.y + h) - 6) continue;
            const v = (r() - 0.5) * 0.3;
            x.fillStyle = sh(T.stone, v);
            x.beginPath();
            x.ellipse(cx, cy, tp * 0.2, tp * 0.18, r(), 0, TAU);
            x.fill();
            x.fillStyle = sh(T.stone, v + 0.25);
            x.beginPath();
            x.ellipse(cx - 2, cy - 3, tp * 0.1, tp * 0.06, 0, 0, TAU);
            x.fill();
          }
        // grass tufts creeping over plaza edge
        for (let k = 0; k < 60; k++) {
          const a = r() * TAU,
            px = X(t.x) + Math.cos(a) * h * tp * (0.95 + r() * 0.15),
            py = Y(t.y) + Math.sin(a) * h * tp * (0.95 + r() * 0.15);
          stroke(x, px, py, 6 + r() * 6, -1.57 + (r() - 0.5), 2, sh(T.g1, -0.1 + r() * 0.2), 2);
        }
      }
    // flowers & clover clusters
    const fcols = T.lava
      ? ['#ffb070', '#ffd36b']
      : T.ice
        ? ['#ffffff', '#cdefff']
        : ['#fff6a0', '#ffffff', '#ffb3d1', '#c7e9ff', '#ffd36b'];
    for (let i = 0; i < 70; i++) {
      const cx = r() * W,
        cy = r() * H,
        col = fcols[Math.floor(r() * fcols.length)];
      for (let k = 0; k < 6; k++) {
        const fx = cx + (r() - 0.5) * 30,
          fy = cy + (r() - 0.5) * 22;
        x.fillStyle = sh(T.g1, -0.25);
        x.beginPath();
        x.arc(fx, fy + 2, 3.2, 0, TAU);
        x.fill();
        for (let pt = 0; pt < 5; pt++) {
          const a = (pt / 5) * TAU;
          x.fillStyle = col;
          x.beginPath();
          x.arc(fx + Math.cos(a) * 2.6, fy + Math.sin(a) * 2.6, 2, 0, TAU);
          x.fill();
        }
        x.fillStyle = '#ffcc33';
        x.beginPath();
        x.arc(fx, fy, 1.4, 0, TAU);
        x.fill();
      }
    }
    for (let i = 0; i < 90; i++) {
      const cx = r() * W,
        cy = r() * H;
      x.fillStyle = sh(T.stone, (r() - 0.6) * 0.4);
      x.beginPath();
      x.ellipse(cx, cy, 2 + r() * 4, 1.5 + r() * 3, r() * 3, 0, TAU);
      x.fill();
    }
    // river bed (under the water plane)
    x.fillStyle = sh(T.edge, -0.45);
    x.fillRect(0, Y(15) - 6, W, 2 * tp + 12);
    // soft vignette at arena edge
    const vg = x.createLinearGradient(0, 0, W, 0);
    vg.addColorStop(0, 'rgba(30,20,10,0.25)');
    vg.addColorStop(0.06, 'rgba(0,0,0,0)');
    vg.addColorStop(0.94, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(30,20,10,0.25)');
    x.fillStyle = vg;
    x.fillRect(0, 0, W, H);
    return c;
  }
  // Tiling texture for the land around the arena.
  function scene(T) {
    const Sz = 512,
      r = rng(321),
      c = canvas(Sz),
      x = c.getContext('2d'),
      sh = Art.shade;
    x.fillStyle = sh(T.border, 0.08);
    x.fillRect(0, 0, Sz, Sz);
    for (let i = 0; i < 160; i++) {
      const cx = r() * Sz,
        cy = r() * Sz,
        rad = 30 + r() * 90,
        col = sh(T.border, (r() - 0.4) * 0.35);
      wrap(x, Sz, () => {
        const gr = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
        gr.addColorStop(0, col);
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        x.globalAlpha = 0.45;
        x.fillStyle = gr;
        x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
        x.globalAlpha = 1;
      });
    }
    for (let i = 0; i < 2600; i++) {
      const x0 = r() * Sz,
        y0 = r() * Sz,
        col = sh(T.border, (r() - 0.45) * 0.45);
      wrap(x, Sz, () => stroke(x, x0, y0, 7 + r() * 9, -1.57 + (r() - 0.5), 2 + r() * 1.5, col, (r() - 0.5) * 4));
    }
    const fcols = T.lava ? ['#ff9a4a'] : T.ice ? ['#ffffff'] : ['#fff6a0', '#ffffff', '#ffb3d1'];
    for (let i = 0; i < 40; i++) {
      const fx = r() * Sz,
        fy = r() * Sz,
        col = fcols[i % fcols.length];
      wrap(x, Sz, () => {
        for (let pt = 0; pt < 5; pt++) {
          const a = (pt / 5) * TAU;
          x.fillStyle = col;
          x.beginPath();
          x.arc(fx + Math.cos(a) * 2.6, fy + Math.sin(a) * 2.6, 2, 0, TAU);
          x.fill();
        }
      });
    }
    return c;
  }
  return { materials, arena, scene };
})();
// ===== low-poly flat arena floor (crisp tiles, angular lanes, hex plazas) =====
Paint.arenaLP = (T, towerPos, mood) => {
  const tp = 40,
    W = 19 * tp,
    H = 33 * tp;
  let sd = 4711;
  const r = () => {
    sd ^= sd << 13;
    sd ^= sd >>> 17;
    sd ^= sd << 5;
    sd >>>= 0;
    return sd / 4294967296;
  };
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  const X = wx => (wx + 0.5) * tp,
    Y = wy => (wy + 0.5) * tp,
    sh = Art.shade;
  // Blends two colours.
  const mix = (a, b, t) => {
    const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const A = p(a),
      B = p(b);
    return (
      '#' +
      A.map((v, i) =>
        Math.round(v + (B[i] - v) * t)
          .toString(16)
          .padStart(2, '0'),
      ).join('')
    );
  };
  const g = Art.shade(mood ? mix(T.g1, mood, 0.5) : T.g1, -0.05);
  // Fills a triangle.
  const tri = (a, b, cc, col) => {
    x.fillStyle = col;
    x.beginPath();
    x.moveTo(a[0], a[1]);
    x.lineTo(b[0], b[1]);
    x.lineTo(cc[0], cc[1]);
    x.closePath();
    x.fill();
  };
  // 1. faceted ground: jittered triangle mesh with a soft north-west light
  const cs = 1.5 * tp,
    nx = Math.ceil(W / cs) + 1,
    ny = Math.ceil(H / cs) + 1,
    V = [];
  for (let j = 0; j <= ny; j++) {
    V.push([]);
    for (let i = 0; i <= nx; i++) {
      const ed = i === 0 || j === 0 || i === nx || j === ny;
      V[j].push([i * cs + (ed ? 0 : (r() - 0.5) * cs * 0.7), j * cs + (ed ? 0 : (r() - 0.5) * cs * 0.7)]);
    }
  }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const a = V[j][i],
        b = V[j][i + 1],
        d = V[j + 1][i],
        e = V[j + 1][i + 1],
        fl = (i + j) % 2;
      const t1 = fl ? [a, b, e] : [a, b, d],
        t2 = fl ? [a, e, d] : [b, e, d];
      for (const t of [t1, t2]) {
        const cx = (t[0][0] + t[1][0] + t[2][0]) / 3,
          cy = (t[0][1] + t[1][1] + t[2][1]) / 3;
        const k = (Math.sin(cx * 0.013 + cy * 0.007) * 0.5 + (r() - 0.5)) * 0.11;
        tri(t[0], t[1], t[2], sh(g, k));
      }
    }
  // 2. very faint tile grid so placement stays readable
  x.fillStyle = 'rgba(0,0,0,0.012)';
  for (let j = 0; j < 32; j++) for (let i = 0; i < 18; i++) if ((i + j) % 2) x.fillRect(X(i), Y(j), tp, tp);
  // 3. clean angular lanes with a darker lip
  const path = mood ? mix(T.path, '#f0d2a0', 0.25) : T.path;
  // Paints a path between two points.
  const lane = (x0, y0, x1, y1, w) => {
    const dx = x1 - x0,
      dy = y1 - y0,
      len = Math.hypot(dx, dy),
      ux = -dy / len,
      uy = dx / len,
      n = Math.max(2, Math.round(len / 2.2));
    const L = [],
      R = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n,
        px = x0 + dx * t,
        py = y0 + dy * t,
        j = k === 0 || k === n ? 0 : (r() - 0.5) * 0.18;
      L.push([X(px + ux * (w + j)), Y(py + uy * (w + j))]);
      R.push([X(px - ux * (w - j)), Y(py - uy * (w - j))]);
    }
    const poly = (A, B, col, grow) => {
      x.fillStyle = col;
      x.beginPath();
      A.forEach((p, k) => (k ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
      for (let k = B.length - 1; k >= 0; k--) x.lineTo(B[k][0], B[k][1]);
      x.closePath();
      if (grow) {
        x.lineWidth = grow;
        x.strokeStyle = col;
        x.lineJoin = 'miter';
        x.stroke();
      }
      x.fill();
    };
    poly(L, R, sh(path, -0.16), 6);
    poly(L, R, path);
    for (let k = 0; k < n; k++) {
      tri(L[k], R[k], L[k + 1], sh(path, 0.04));
      tri(R[k], R[k + 1], L[k + 1], sh(path, -0.03));
    }
  };
  // a road down every lane, one along each row of towers, and with a single lane a short one up to each castle
  for (const bx of BR) lane(bx, towerPos(1, BR.indexOf(bx)).y, bx, towerPos(0, BR.indexOf(bx)).y, 0.72 * Math.min(1.35, BRW));
  if (BR.length > 1) {
    lane(BR[0], 6.3, BR[BR.length - 1], 6.3, 0.42);
    lane(BR[0], 25.7, BR[BR.length - 1], 25.7, 0.42);
  }
  // 4. stone plinths under towers (hex for princess, square for king) with triangle facets
  const stone = T.stone;
  for (const p of [0, 1])
    for (let w = 0; w <= BR.length; w++) {
      const t = towerPos(p, w),
        king = w === BR.length,
        R0 = king ? 2.45 : 1.85,
        n = king ? 4 : 6,
        rot = king ? Math.PI / 4 : Math.PI / 6,
        Rr = king ? R0 * Math.SQRT2 : R0;
      const pts = [];
      for (let k = 0; k < n; k++) {
        const a = rot + (k / n) * Math.PI * 2;
        pts.push([X(t.x + Math.cos(a) * Rr), Y(t.y + Math.sin(a) * Rr)]);
      }
      const ctr = [X(t.x), Y(t.y)];
      x.fillStyle = sh(stone, -0.35);
      x.beginPath();
      pts.forEach((q, k) => (k ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])));
      x.closePath();
      x.lineWidth = 10;
      x.strokeStyle = sh(stone, -0.35);
      x.stroke();
      x.fill();
      for (let k = 0; k < n; k++) tri(ctr, pts[k], pts[(k + 1) % n], sh(stone, [0.06, -0.04, 0.02, -0.08, 0.04, -0.02][k]));
    }
  // 5. sparse triangle tufts and flowers
  const fcols = T.lava ? ['#ffb070'] : T.ice ? ['#ffffff'] : ['#fff1b8', '#ffffff', '#ffb3c8', '#ffd36b'];
  for (let i = 0; i < 160; i++) {
    const px = r() * W,
      py = r() * H,
      s2 = 4 + r() * 4;
    x.fillStyle = sh(g, r() < 0.5 ? -0.14 : 0.1);
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + s2 * 0.5, py - s2 * 1.5);
    x.lineTo(px + s2, py);
    x.fill();
  }
  for (let i = 0; i < 50; i++) {
    const px = r() * W,
      py = r() * H;
    x.fillStyle = fcols[i % fcols.length];
    x.beginPath();
    x.moveTo(px, py - 4);
    x.lineTo(px + 3.5, py + 2);
    x.lineTo(px - 3.5, py + 2);
    x.fill();
  }
  // 5a. glowing cracks on lava ground, frost glints on ice
  if (T.lava)
    for (let i = 0; i < 34; i++) {
      let px = r() * W,
        py = r() * H;
      x.strokeStyle = i % 3 ? 'rgba(255,122,42,0.55)' : 'rgba(255,200,90,0.6)';
      x.lineWidth = 1.5 + r() * 1.5;
      x.beginPath();
      x.moveTo(px, py);
      for (let k = 0; k < 4; k++) {
        px += (r() - 0.5) * 40;
        py += (r() - 0.5) * 40;
        x.lineTo(px, py);
      }
      x.stroke();
    }
  if (T.ice)
    for (let i = 0; i < 60; i++) {
      const px = r() * W,
        py = r() * H;
      x.fillStyle = 'rgba(255,255,255,0.55)';
      x.beginPath();
      x.moveTo(px, py - 4);
      x.lineTo(px + 2, py);
      x.lineTo(px, py + 4);
      x.lineTo(px - 2, py);
      x.fill();
    }
  // 5b. painterly light: warm from the upper left, cool toward the lower right, darker toward the walls
  const lg = x.createLinearGradient(0, 0, W, H);
  lg.addColorStop(0, 'rgba(255,236,200,0.10)');
  lg.addColorStop(0.55, 'rgba(255,236,200,0)');
  lg.addColorStop(1, 'rgba(40,30,80,0.12)');
  x.fillStyle = lg;
  x.fillRect(0, 0, W, H);
  for (const [x0, y0, x1, y1, w0, h0] of [
    [0, 0, 60, 0, 60, H],
    [W, 0, W - 60, 0, 60, H],
  ]) {
    const eg = x.createLinearGradient(x0, 0, x1, 0);
    eg.addColorStop(0, 'rgba(20,15,40,0.16)');
    eg.addColorStop(1, 'rgba(20,15,40,0)');
    x.fillStyle = eg;
    x.fillRect(Math.min(x0, x1), 0, 60, H);
  }
  // 6. river bed under the water strip
  x.fillStyle = sh(T.edge, -0.45);
  x.fillRect(0, Y(15) - 4, W, 2 * tp + 8);
  return c;
};
