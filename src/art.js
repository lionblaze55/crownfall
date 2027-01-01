'use strict';
// 2D drawing: colour helpers, spell icons, card art backgrounds, and a full 2D version of every unit and
// tower. The 2D units are the fallback when WebGL 2 isn't available (or with ?r2d=1); art3d.js has the
// models you normally see.
//
// Units are drawn at the origin with their feet at (0, 0) and 1 unit = one tile, up being negative y.
// Common parameters: c = canvas context, T = team colours, st = animation state (see art3d.js).
const Art = (() => {
  const TAU = Math.PI * 2;
  const TEAMS = [
    { main: '#2f80ff', dark: '#1b4cc2', light: '#9fd0ff', glow: '#6fd0ff' },
    { main: '#ff4545', dark: '#b81d2b', light: '#ffb0a0', glow: '#ff8a5c' },
  ];
  // ---- color helpers with hit-flash / freeze tint
  const _rgb = new Map(),
    _mix = new Map();
  // '#rrggbb' to [r, g, b], cached.
  function rgb(h) {
    let v = _rgb.get(h);
    if (!v) {
      const n = parseInt(h.slice(1), 16);
      v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      _rgb.set(h, v);
    }
    return v;
  }
  let FL = 0,
    FZ = 0;
  // Hit flash and frozen look for what's drawn next.
  function setTint(fl, fz) {
    FL = Math.round(Math.min(1, Math.max(0, fl)) * 8) / 8;
    FZ = fz ? 1 : 0;
  }
  // Applies that tint to a colour.
  function K(h) {
    if (!FL && !FZ) return h;
    if (h[0] !== '#') return h;
    const key = h + FL + FZ;
    let r = _mix.get(key);
    if (r) return r;
    let [R, G, B] = rgb(h);
    if (FZ) {
      R = R * 0.5 + 140 * 0.5;
      G = G * 0.5 + 210 * 0.5;
      B = B * 0.5 + 255 * 0.5;
    }
    if (FL) {
      R += (255 - R) * FL * 0.85;
      G += (255 - G) * FL * 0.85;
      B += (255 - B) * FL * 0.85;
    }
    r = 'rgb(' + (R | 0) + ',' + (G | 0) + ',' + (B | 0) + ')';
    _mix.set(key, r);
    return r;
  }
  // Lightens (f > 0) or darkens (f < 0) a colour.
  function shade(h, f) {
    const [R, G, B] = rgb(h);
    const m = v => Math.max(0, Math.min(255, f > 0 ? v + (255 - v) * f : v * (1 + f))) | 0;
    return '#' + ((1 << 24) | (m(R) << 16) | (m(G) << 8) | m(B)).toString(16).slice(1);
  }
  const OUT = 'rgba(28,18,38,0.78)';
  let OL = true;
  // Outlines on or off.
  function setOutline(v) {
    OL = !!v;
  }
  let LW = 0.04;
  // Ellipse.
  function E(c, x, y, rx, ry, fill, stroke, rot) {
    c.beginPath();
    c.ellipse(x, y, Math.abs(rx), Math.abs(ry), rot || 0, 0, TAU);
    if (fill) {
      c.fillStyle = K(fill);
      c.fill();
    }
    if (stroke !== false && OL) {
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
    }
  }
  // Circle.
  function Cc(c, x, y, r, fill, stroke) {
    E(c, x, y, r, r, fill, stroke);
  }
  // Rounded rectangle path.
  function RR(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  // Filled rounded rectangle.
  function FR(c, x, y, w, h, r, fill, stroke) {
    RR(c, x, y, w, h, r);
    c.fillStyle = K(fill);
    c.fill();
    if (stroke !== false && OL) {
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
    }
  }
  // Thick line with round ends.
  function Ln(c, x1, y1, x2, y2, w, col, out) {
    c.lineCap = 'round';
    if (out !== false && OL) {
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.lineWidth = w + LW * 2;
      c.strokeStyle = OUT;
      c.stroke();
    }
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.lineWidth = w;
    c.strokeStyle = K(col);
    c.stroke();
  }
  // Polygon from a flat list of coordinates.
  function poly(c, pts, fill, stroke) {
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.closePath();
    if (fill) {
      c.fillStyle = K(fill);
      c.fill();
    }
    if (stroke !== false && OL) {
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
    }
  }
  // Blending and easing curves.
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const eIn = t => t * t * t;
  const eOut = t => 1 - Math.pow(1 - t, 3);

  // ---- attack poses: a = arm angle (0 down, +front), b = weapon angle
  const POSE = {
    sword: { ai: 0.5, bi: 2.75, ar: 3.1, br: 4.4, as: 1.35, bs: 1.15 },
    great: { ai: 0.3, bi: 2.9, ar: 3.3, br: 4.5, as: 1.2, bs: 1.0 },
    small: { ai: 0.5, bi: 2.5, ar: 2.8, br: 4.0, as: 1.5, bs: 1.3 },
    dagger: { ai: 0.45, bi: 1.6, ar: -0.7, br: 1.0, as: 1.7, bs: 1.65 },
    fists: { ai: 0.15, bi: 0, ar: -1.1, br: 0, as: 1.75, bs: 0 },
    axe: { ai: 0.4, bi: 2.6, ar: -1.3, br: -1.9, as: -1.3 + TAU, bs: -1.9 + TAU },
    hammer: { ai: 0.6, bi: 2.6, ar: 3.2, br: 4.2, as: 1.25, bs: 1.0 },
    lance: { ai: 1.35, bi: 1.5, ar: 0.9, br: 1.45, as: 1.6, bs: 1.55 },
    bow: { ai: 1.45, bi: 0, ar: 1.5, br: 0, as: 1.5, bs: 0 },
    musket: { ai: 1.5, bi: 1.55, ar: 1.5, br: 1.55, as: 1.5, bs: 1.55 },
    staff: { ai: 0.6, bi: 0, ar: 2.7, br: 0, as: 1.6, bs: 0 },
    bomb: { ai: 0.7, bi: 0, ar: -1.0, br: 0, as: 2.4, bs: 0 },
  };
  // Arm and weapon angles at this point of the attack.
  function pose(kind, st) {
    const P = POSE[kind] || POSE.sword;
    let a,
      b,
      trail = 0,
      tFrom = null;
    if (st.q > 0) {
      if (st.q < 0.72) {
        const e = ease(st.q / 0.72);
        a = lerp(P.ai, P.ar, e);
        b = lerp(P.bi, P.br, e);
      } else {
        const e = eIn((st.q - 0.72) / 0.28);
        a = lerp(P.ar, P.as, e);
        b = lerp(P.br, P.bs, e);
        trail = e;
        tFrom = [P.ar, P.br];
      }
    } else if (st.rec < 1) {
      const e = eOut(Math.min(1, st.rec * 1.15));
      a = lerp(P.as, P.ai, e);
      b = lerp(P.bs, P.bi, e);
      if (st.rec < 0.3) {
        trail = 1 - st.rec / 0.3;
        tFrom = [P.ar, P.br];
      }
    } else {
      a = P.ai + (st.mv > 0.1 ? Math.sin(st.w) * 0.28 : Math.sin(st.t * 2.1 + st.seed) * 0.05);
      b = P.bi + (st.mv > 0.1 ? Math.sin(st.w) * 0.12 : 0);
    }
    return { a, b, trail, tFrom };
  }
  // Unit vector for an arm angle.
  const dirv = a => [Math.sin(a), Math.cos(a)];

  // swoosh trail between tip angles
  function swoosh(c, sx, sy, R0, R1, a0, a1, alpha, col) {
    if (alpha <= 0.02) return;
    // convert our angle (from down, +front) to canvas angle
    const ca0 = Math.PI / 2 - a0,
      ca1 = Math.PI / 2 - a1;
    c.save();
    c.globalAlpha = alpha * 0.75;
    c.beginPath();
    c.arc(sx, sy, R1, ca0, ca1, ca1 < ca0);
    c.arc(sx, sy, R0, ca1, ca0, !(ca1 < ca0));
    c.closePath();
    const g = c.createRadialGradient(sx, sy, R0, sx, sy, R1);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, col || 'rgba(255,255,255,0.95)');
    c.fillStyle = g;
    c.fill();
    c.restore();
  }

  // ---- weapon drawers (at hand position hx,hy with direction angle b)
  function weapon(c, kind, hx, hy, b, st, o) {
    const [dx, dy] = dirv(b);
    if (kind === 'sword' || kind === 'small' || kind === 'great') {
      const L = kind === 'great' ? 0.95 : kind === 'small' ? 0.38 : 0.62,
        W = kind === 'great' ? 0.11 : kind === 'small' ? 0.05 : 0.07;
      const ex = hx + dx * L,
        ey = hy + dy * L;
      Ln(c, hx - dx * 0.07, hy - dy * 0.07, hx, hy, 0.045, '#6b4423');
      Ln(c, hx + dx * 0.02, hy + dy * 0.02, ex, ey, W, o.blade || '#e8eef4');
      Ln(c, hx + dx * 0.1, hy + dy * 0.1, ex - dx * 0.05, ey - dy * 0.05, W * 0.3, '#ffffff', false);
      Ln(c, hx - dy * 0.1, hy + dx * 0.1, hx + dy * 0.1, hy - dx * 0.1, 0.05, o.guard || '#d4a72c');
      if (o.glowBlade) {
        c.save();
        c.globalAlpha = 0.35 + Math.sin(st.t * 6) * 0.1;
        Ln(c, hx + dx * 0.1, hy + dy * 0.1, ex, ey, W * 2.2, o.glowBlade, false);
        c.restore();
      }
    } else if (kind === 'dagger') {
      Ln(c, hx, hy, hx + dx * 0.3, hy + dy * 0.3, 0.05, '#dfe6ea');
      Ln(c, hx - dx * 0.05, hy - dy * 0.05, hx + dx * 0.03, hy + dy * 0.03, 0.05, '#5a3a1e');
    } else if (kind === 'fists') {
      Cc(c, hx, hy, 0.1 * (o.fist || 1), o.skin);
    } else if (kind === 'axe' || kind === 'hammer') {
      const L = 0.62,
        ex = hx + dx * L,
        ey = hy + dy * L;
      Ln(c, hx - dx * 0.12, hy - dy * 0.12, ex, ey, 0.05, '#7a4b25');
      c.save();
      c.translate(ex, ey);
      c.rotate(-b + Math.PI);
      if (kind === 'axe') {
        poly(c, [0, 0.04, 0.24, -0.12, 0.28, 0.06, 0.24, 0.2, 0, 0.1], '#cfd6dc');
        poly(c, [0, 0.04, -0.13, -0.05, -0.16, 0.06, -0.13, 0.16, 0, 0.1], '#aeb6bd');
      } else {
        FR(c, -0.15, -0.09, 0.3, 0.2, 0.04, '#8a8f96');
        FR(c, -0.17, -0.1, 0.06, 0.22, 0.02, '#6d7279');
        FR(c, 0.11, -0.1, 0.06, 0.22, 0.02, '#6d7279');
      }
      c.restore();
    } else if (kind === 'lance') {
      const L = 1.35,
        rx = st.thrust || 0;
      const bx = hx + dx * rx,
        by = hy + dy * rx;
      Ln(c, bx - dx * 0.4, by - dy * 0.4, bx + dx * L, by + dy * L, 0.07, o.lanceCol || '#e9d08a');
      poly(
        c,
        [
          bx + dx * L + dx * 0.25,
          by + dy * L + dy * 0.25,
          bx + dx * L - dy * 0.09,
          by + dy * L + dx * 0.09,
          bx + dx * L + dy * 0.09,
          by + dy * L - dx * 0.09,
        ],
        '#e8eef4',
      );
      c.save();
      c.translate(bx + dx * 0.05, by + dy * 0.05);
      c.rotate(-b + Math.PI / 2);
      poly(c, [0, -0.12, 0.18, 0, 0, 0.12], o.team.main);
      c.restore();
    } else if (kind === 'bow') {
      const pull = st.q > 0 ? ease(Math.min(1, st.q * 1.2)) : 0;
      const vib = st.rec < 0.5 ? Math.sin(st.rec * 60) * (0.5 - st.rec) * 0.06 : 0;
      c.save();
      c.translate(hx, hy);
      c.beginPath();
      c.moveTo(0, -0.32);
      c.quadraticCurveTo(0.2, 0, 0, 0.32);
      c.lineWidth = 0.05 + LW;
      c.strokeStyle = OUT;
      c.stroke();
      c.lineWidth = 0.05;
      c.strokeStyle = K('#8b5a2b');
      c.stroke();
      const sx = -0.02 - pull * 0.24 + vib;
      c.beginPath();
      c.moveTo(0, -0.31);
      c.lineTo(sx, 0);
      c.lineTo(0, 0.31);
      c.lineWidth = 0.015;
      c.strokeStyle = '#f5f0e0';
      c.stroke();
      if (st.q > 0) {
        Ln(c, sx, 0, sx + 0.42, 0, 0.025, '#d8c08a', false);
        poly(c, [sx + 0.48, 0, sx + 0.4, -0.04, sx + 0.4, 0.04], '#cfd6dc', false);
        poly(c, [sx, 0, sx + 0.07, -0.05, sx + 0.07, 0.05], o.team.main, false);
      }
      c.restore();
    } else if (kind === 'musket') {
      const L = 0.75,
        ex = hx + dx * L,
        ey = hy + dy * L;
      Ln(c, hx - dx * 0.22, hy - dy * 0.22, hx + dx * 0.1, hy + dy * 0.1, 0.09, '#6b3e1f');
      Ln(c, hx, hy, ex, ey, 0.05, '#3d3f46');
      Ln(c, hx + dx * 0.15, hy + dy * 0.15, hx + dx * 0.3, hy + dy * 0.3, 0.06, '#d4a72c');
      if (st.rec < 0.18) {
        const f = 1 - st.rec / 0.18;
        c.save();
        c.globalAlpha = f;
        c.translate(ex, ey);
        c.rotate(-b + Math.PI / 2);
        poly(c, [0, 0, 0.3 * f + 0.1, -0.1, 0.45 * f + 0.15, 0, 0.3 * f + 0.1, 0.1], '#fff3a0', false);
        Cc(c, 0.05, 0, 0.09, '#ffcf4a', false);
        c.restore();
      }
    } else if (kind === 'staff') {
      const g =
        st.q > 0 ? 0.08 + st.q * 0.1 : st.rec < 0.25 ? 0.18 * (1 - st.rec / 0.25) + 0.06 : 0.06 + Math.sin(st.t * 5) * 0.01;
      c.save();
      c.globalAlpha = 0.45;
      Cc(c, hx, hy, g * 2.0, '#ffb340', false);
      c.restore();
      Cc(c, hx, hy, g, '#fff1a8', false);
      Cc(c, hx, hy, g * 0.6, '#ffffff', false);
    } else if (kind === 'bomb') {
      if (st.q > 0 || st.rec > 0.55) {
        Cc(c, hx, hy - 0.06, 0.13, '#2f3238');
        Cc(c, hx - 0.04, hy - 0.1, 0.035, '#8a8f99', false);
        Ln(c, hx + 0.05, hy - 0.17, hx + 0.1, hy - 0.25, 0.025, '#c9a66b', false);
        const fl = 0.04 + Math.random() * 0.03;
        Cc(c, hx + 0.1, hy - 0.26, fl, '#ffd04a', false);
      }
    }
  }

  // ---- generic humanoid
  function humanoid(c, o, st) {
    const T = o.team,
      s = o.scale || 1;
    c.save();
    c.scale(s, s);
    const mv = st.mv,
      w = st.w,
      sw = Math.sin(w);
    const bob = mv > 0.1 ? Math.abs(sw) * 0.05 : Math.sin(st.t * 2.4 + st.seed) * 0.012;
    const la = mv > 0.1 ? sw * 0.11 : 0;
    const legH = o.skel ? 0.2 : 0.17;
    // legs
    const legCol = o.pants || '#5a4636',
      boot = o.boot || '#3a2a20';
    for (const side of [-1, 1]) {
      const off = side * la,
        lift = mv > 0.1 ? Math.max(0, side * sw) * 0.05 : 0;
      if (o.skel) {
        Ln(c, side * 0.08, -legH, side * 0.08 + off, -0.03 - lift, 0.04, '#efe9da');
        E(c, side * 0.09 + off, -0.03 - lift, 0.06, 0.035, '#efe9da');
      } else {
        Ln(c, side * 0.08, -legH - 0.05, side * 0.09 + off, -0.05 - lift, 0.09, legCol);
        E(c, side * 0.1 + off, -0.04 - lift, 0.075, 0.05, boot);
      }
    }
    c.translate(0, -bob);
    const P = pose(o.weapon, st);
    const shX = o.skel ? 0.13 : 0.17,
      shY = o.skel ? -0.5 : -0.52 * (o.torsoH || 1);
    const armL = (o.skel ? 0.24 : 0.24) * (o.armL || 1);
    const [adx, ady] = dirv(P.a);
    let hx = shX + adx * armL,
      hy = shY + ady * armL;
    if (o.weapon === 'lance') {
      const th =
        st.q > 0.72 ? lerp(-0.1, 0.3, eIn((st.q - 0.72) / 0.28)) : st.rec < 1 ? lerp(0.3, -0.05, eOut(st.rec)) : st.chg ? 0.1 : 0;
      st.thrust = th;
    }
    if (o.weapon === 'musket' && st.rec < 0.3) {
      hx -= (0.3 - st.rec) * 0.35;
    }
    const drawArm = () => {
      if (P.trail > 0 && P.tFrom) {
        const len =
          (o.weapon === 'great'
            ? 1.1
            : o.weapon === 'axe'
              ? 0.8
              : o.weapon === 'fists'
                ? 0.32
                : o.weapon === 'dagger'
                  ? 0.5
                  : 0.82) * (o.armL || 1);
        const a0 = P.tFrom[0] * 0.5 + P.tFrom[1] * 0.5,
          a1 = P.a * 0.5 + P.b * 0.5;
        swoosh(c, shX, shY, len * 0.45, len, a0, a1, P.trail * (o.weapon === 'fists' ? 0.5 : 1), o.trailCol);
      }
      const sleeve = o.sleeve || o.armor || T.main;
      if (o.skel) Ln(c, shX, shY, hx, hy, 0.04, '#efe9da');
      else {
        Ln(c, shX, shY, (shX + hx) / 2, (shY + hy) / 2, 0.1 * (o.armW || 1), sleeve);
        Ln(c, (shX + hx) / 2, (shY + hy) / 2, hx, hy, 0.085 * (o.armW || 1), o.forearm || o.skin);
      }
      if (o.weapon !== 'fists') Cc(c, hx, hy, 0.055 * (o.armW || 1), o.glove || o.skin);
      weapon(c, o.weapon, hx, hy, P.b, st, o);
    };
    const back = st.back;
    // cape
    if (o.cape) {
      c.save();
      const fl = mv > 0.1 ? Math.sin(w * 2) * 0.04 : Math.sin(st.t * 2) * 0.02;
      poly(c, [-0.17, -0.62, 0.15, -0.62, 0.2 - fl, -0.12, -0.24 - fl, -0.14], o.cape);
      c.restore();
    }
    // back arm (off hand)
    const bA = mv > 0.1 ? -Math.sin(w) * 0.3 : 0.15;
    const [bdx, bdy] = dirv(bA - 0.2);
    const bhx = -shX + bdx * armL * 0.9,
      bhy = shY + bdy * armL * 0.9;
    if (o.skel) Ln(c, -shX, shY, bhx, bhy, 0.04, '#efe9da');
    else {
      Ln(c, -shX, shY, bhx, bhy, 0.09 * (o.armW || 1), o.sleeve || o.armor || T.main);
      Cc(c, bhx, bhy, 0.05 * (o.armW || 1), o.glove || o.skin);
    }
    if (o.offStaff) {
      Ln(c, bhx, bhy + 0.25, bhx, bhy - 0.6, 0.05, '#6b4423');
      Cc(c, bhx, bhy - 0.62, 0.06, T.light);
    }
    if (back) drawArm();
    // torso
    const tw = o.torsoW || 1,
      th = o.torsoH || 1;
    if (o.skel) {
      Ln(c, 0, -0.22, 0, -0.55, 0.05, '#efe9da');
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.ellipse(0, -0.5 + i * 0.09, 0.12 - i * 0.015, 0.035, 0, 0, TAU);
        c.lineWidth = 0.035;
        c.strokeStyle = K('#efe9da');
        c.stroke();
      }
      E(c, 0, -0.22, 0.09, 0.04, '#efe9da');
      if (o.rag) poly(c, [-0.14, -0.58, 0.16, -0.6, 0.1, -0.44, -0.12, -0.42], T.main);
    } else if (o.robe) {
      poly(c, [-0.2 * tw, -0.64 * th, 0.2 * tw, -0.64 * th, 0.27 * tw, -0.1, -0.27 * tw, -0.1], o.robe);
      poly(c, [-0.06, -0.64 * th, 0.06, -0.64 * th, 0.04, -0.1, -0.04, -0.1], o.robeTrim || T.light, false);
      E(c, 0, -0.38 * th, 0.2 * tw, 0.05, o.belt || '#5a3a1e');
    } else {
      E(c, 0, -0.38 * th, 0.22 * tw, 0.25 * th, o.top || T.main);
      if (o.armor) {
        E(c, 0, -0.43 * th, 0.19 * tw, 0.18 * th, o.armor);
        E(c, -0.06 * tw, -0.48 * th, 0.06, 0.05, shade(o.armor, 0.45), false);
      }
      if (o.strap) Ln(c, -0.16 * tw, -0.58 * th, 0.14 * tw, -0.2 * th, 0.06, o.strap);
      E(c, 0, -0.2 * th, 0.21 * tw, 0.055, o.belt || '#5a3a1e');
      if (!o.noBuckle) FR(c, -0.04, -0.235 * th, 0.08, 0.07, 0.015, '#e5b53a');
      if (o.tabard) poly(c, [-0.09, -0.2 * th, 0.09, -0.2 * th, 0.07, -0.05, -0.07, -0.05], T.main);
    }
    // head
    head(c, o, st, back);
    if (!back) drawArm();
    c.restore();
  }

  // Head with face, hair and helmet.
  function head(c, o, st, back) {
    const T = o.team,
      hr = o.headR || 0.2,
      hy = -0.8 * (o.torsoH || 1) - (o.headUp || 0);
    if (o.skel) {
      Cc(c, 0, hy, hr * 0.95, '#f3eee0');
      E(c, 0, hy + hr * 0.6, hr * 0.55, hr * 0.3, '#e6dfcc');
      if (!back) {
        E(c, -0.065, hy, 0.05, 0.055, '#2a1d2a', false);
        E(c, 0.07, hy, 0.05, 0.055, '#2a1d2a', false);
        Cc(c, -0.065, hy, 0.018, T.glow, false);
        Cc(c, 0.07, hy, 0.018, T.glow, false);
        for (let i = -2; i <= 2; i++) Ln(c, i * 0.03, hy + hr * 0.5, i * 0.03, hy + hr * 0.7, 0.012, '#9a917e', false);
      }
      if (o.helm === 'skullhat') poly(c, [-0.2, hy - 0.08, 0.2, hy - 0.08, 0, hy - 0.32], T.main);
      return;
    }
    if (o.ponytail) {
      const sw = Math.sin(st.t * 3) * 0.03;
      poly(c, [-0.12, hy - 0.08, -0.3 + sw, hy + 0.12, -0.24 + sw, hy + 0.22, -0.08, hy + 0.05], o.hair);
    }
    if (o.braids) {
      for (const s of [-1, 1]) {
        Ln(c, s * 0.17, hy, s * 0.21, hy + 0.32, 0.07, o.hair);
        Cc(c, s * 0.21, hy + 0.34, 0.045, o.hair);
      }
    }
    if (o.ears) {
      poly(c, [-hr * 0.8, hy, -hr * 2.0, hy - 0.12, -hr * 0.85, hy + 0.08], o.skin);
      poly(c, [hr * 0.8, hy, hr * 2.0, hy - 0.12, hr * 0.85, hy + 0.08], o.skin);
    }
    Cc(c, 0, hy, hr, o.skin);
    if (o.helm === 'ironclad' || o.helm === 'colossus') {
      // full helmet with visor glow
      Cc(c, 0, hy, hr * 1.08, o.armor);
      if (!back) {
        FR(c, -hr * 0.75, hy - hr * 0.2, hr * 1.5, hr * 0.38, 0.03, '#1a1c22');
        c.save();
        c.globalAlpha = 0.8 + Math.sin(st.t * 4) * 0.2;
        FR(c, -hr * 0.55, hy - hr * 0.08, hr * 1.1, hr * 0.14, 0.02, T.glow, false);
        c.restore();
      }
      for (const s of [-1, 1])
        poly(c, [s * hr * 0.7, hy - hr * 0.6, s * hr * 1.7, hy - hr * 1.5, s * hr * 1.0, hy - hr * 0.35], o.horn || '#e9e2cf');
      E(c, -hr * 0.35, hy - hr * 0.45, hr * 0.25, hr * 0.15, shade(o.armor, 0.5), false);
      return;
    }
    if (!back) {
      const ex = o.eyeX || 0.075,
        ey = hy + (o.eyeY || 0);
      if (o.angry) {
        Ln(c, -ex - 0.04, ey - 0.07, -ex + 0.03, ey - 0.045, 0.025, '#2a1a12', false);
        Ln(c, ex + 0.04, ey - 0.07, ex - 0.03, ey - 0.045, 0.025, '#2a1a12', false);
      }
      E(c, -ex + 0.03, ey, 0.03, 0.04, '#ffffff', false);
      E(c, ex + 0.03, ey, 0.03, 0.04, '#ffffff', false);
      Cc(c, -ex + 0.04, ey + 0.005, 0.018, o.eye || '#2a1a12', false);
      Cc(c, ex + 0.04, ey + 0.005, 0.018, o.eye || '#2a1a12', false);
      if (o.nose) E(c, 0.1, hy + 0.06, 0.07, 0.035, shade(o.skin, -0.12));
      if (o.mustache) {
        poly(c, [0.03, hy + 0.08, 0.17, hy + 0.06, 0.2, hy + 0.12, 0.05, hy + 0.11], o.hair, false);
        poly(c, [0.0, hy + 0.08, -0.12, hy + 0.06, -0.14, hy + 0.12, -0.01, hy + 0.11], o.hair, false);
      }
      if (o.beard) poly(c, [-0.15, hy + 0.04, 0.17, hy + 0.04, 0.12, hy + 0.3, 0.02, hy + 0.38, -0.1, hy + 0.28], o.beard);
      if (o.blush) {
        c.save();
        c.globalAlpha = 0.35;
        E(c, 0.13, hy + 0.06, 0.04, 0.025, '#ff6d6d', false);
        c.restore();
      }
      if (o.grin) {
        c.beginPath();
        c.arc(0.06, hy + 0.08, 0.06, 0.2, Math.PI - 0.4);
        c.lineWidth = 0.02;
        c.strokeStyle = '#3a1a12';
        c.stroke();
      }
    }
    // hair / helmets
    const H = o.helm;
    if (H === 'knight') {
      c.beginPath();
      c.arc(0, hy, hr * 1.06, Math.PI * 0.95, Math.PI * 2.05);
      c.closePath();
      c.fillStyle = K(o.armor || '#c9d1d9');
      c.fill();
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
      if (!back) FR(c, -0.02, hy - hr * 0.15, hr * 1.0, hr * 0.18, 0.02, '#8d959e', false);
      const pf = Math.sin(st.t * 3 + st.seed) * 0.03 + (st.mv > 0.1 ? Math.sin(st.w) * 0.04 : 0);
      poly(
        c,
        [-0.02, hy - hr * 1.0, 0.06, hy - hr * 1.6, -0.12 - pf, hy - hr * 1.9, -0.32 - pf, hy - hr * 1.2, -0.14, hy - hr * 0.9],
        o.plume || T.main,
      );
    } else if (H === 'hood') {
      c.beginPath();
      c.arc(0, hy - 0.01, hr * 1.12, Math.PI * 0.85, Math.PI * 2.15);
      c.quadraticCurveTo(hr * 0.2, hy - hr * 1.6, -hr * 0.9, hy - hr * 0.9);
      c.closePath();
      c.fillStyle = K(o.hood || T.main);
      c.fill();
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
      if (back) Cc(c, 0, hy, hr * 1.05, o.hood || T.main);
    } else if (H === 'valk') {
      c.beginPath();
      c.arc(0, hy, hr * 1.04, Math.PI, TAU);
      c.closePath();
      c.fillStyle = K('#c0c7cf');
      c.fill();
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
      for (const s of [-1, 1])
        poly(c, [s * hr * 0.8, hy - hr * 0.5, s * hr * 1.6, hy - hr * 1.3, s * hr * 1.0, hy - hr * 0.2], '#f2ead6');
      FR(c, -hr, hy - 0.03, hr * 2, 0.05, 0.02, T.main, false);
    } else if (H === 'feather') {
      E(c, 0, hy - hr * 0.75, hr * 1.5, hr * 0.28, o.hat || '#3b2a4a');
      c.beginPath();
      c.arc(0, hy - hr * 0.8, hr * 0.85, Math.PI, TAU);
      c.closePath();
      c.fillStyle = K(o.hat || '#3b2a4a');
      c.fill();
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
      FR(c, -hr * 0.85, hy - hr * 0.95, hr * 1.7, 0.05, 0.01, T.main, false);
      const pf = Math.sin(st.t * 2.5 + st.seed) * 0.04;
      poly(c, [hr * 0.3, hy - hr * 1.0, hr * 1.4 + pf, hy - hr * 2.2, hr * 0.7, hy - hr * 1.2], T.light);
    } else if (H === 'pyro') {
      c.beginPath();
      c.arc(0, hy, hr * 1.15, Math.PI * 0.8, Math.PI * 2.2);
      c.lineTo(hr * 0.1, hy - hr * 2.4);
      c.closePath();
      c.fillStyle = K(o.hood || T.dark);
      c.fill();
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
      if (back) Cc(c, 0, hy, hr * 1.1, o.hood || T.dark);
    } else if (H === 'bandana') {
      c.beginPath();
      c.arc(0, hy, hr * 1.02, Math.PI * 1.05, Math.PI * 1.95);
      c.closePath();
      c.fillStyle = K(T.main);
      c.fill();
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
      const f = Math.sin(st.t * 6 + st.seed) * 0.03;
      poly(c, [-hr * 0.9, hy - hr * 0.4, -hr * 1.6, hy - hr * 0.1 + f, -hr * 1.5, hy + hr * 0.25 + f], T.main);
    } else if (H === 'bald') {
      E(c, -hr * 0.35, hy - hr * 0.5, hr * 0.3, hr * 0.18, shade(o.skin, 0.35), false);
      if (o.headband) FR(c, -hr * 1.0, hy - hr * 0.45, hr * 2.0, hr * 0.28, 0.02, T.main);
    } else if (o.hair) {
      c.beginPath();
      c.arc(0, hy - 0.01, hr * 1.04, Math.PI * 0.95, Math.PI * 2.05);
      c.closePath();
      c.fillStyle = K(o.hair);
      c.fill();
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
      if (back) Cc(c, 0, hy, hr * 1.02, o.hair);
    }
  }

  // ---- unit look table
  function look(id, T) {
    switch (id) {
      case 'knight':
        return {
          team: T,
          skin: '#f1c19a',
          hair: '#6e4321',
          top: T.main,
          armor: '#c9d1d9',
          pants: '#4e4a52',
          boot: '#3b2c22',
          helm: 'knight',
          weapon: 'sword',
          mustache: true,
          scale: 1,
        };
      case 'archers':
        return {
          team: T,
          skin: '#f3c9a4',
          hair: '#ff78b3',
          top: T.main,
          pants: '#6b4f3a',
          boot: '#5a3a26',
          helm: 'hood',
          hood: T.dark,
          weapon: 'bow',
          ponytail: true,
          blush: true,
          scale: 0.92,
        };
      case 'goblins':
        return {
          team: T,
          skin: '#79cc48',
          hair: '#2f2010',
          top: '#8a5a2b',
          pants: '#5d3d1f',
          boot: '#3a2614',
          helm: 'bandana',
          weapon: 'dagger',
          ears: true,
          nose: true,
          headR: 0.22,
          grin: true,
          eye: '#d4201e',
          noBuckle: true,
          scale: 0.8,
          trailCol: 'rgba(220,255,200,0.9)',
        };
      case 'bonehorde':
      case 'skel':
        return { team: T, skel: true, rag: true, weapon: 'small', blade: '#c9cfd6', headR: 0.2, scale: 0.78 };
      case 'bomber':
        return { team: T, skel: true, rag: true, weapon: 'bomb', headR: 0.21, helm: 'skullhat', scale: 0.85 };
      case 'giant':
        return {
          team: T,
          skin: '#f0b98e',
          hair: '#d9a441',
          top: '#a87b4f',
          strap: T.main,
          pants: '#6d5236',
          boot: '#4a3523',
          helm: 'bald',
          headband: true,
          weapon: 'fists',
          fist: 1.6,
          armW: 1.6,
          torsoW: 1.15,
          headR: 0.18,
          angry: true,
          scale: 1.0,
          beard: '#d9a441',
        };
      case 'rifleman':
        return {
          team: T,
          skin: '#f3c9a4',
          hair: '#5a2d82',
          top: T.main,
          pants: '#3e3a48',
          boot: '#2e2733',
          helm: 'feather',
          hat: '#3b2a4a',
          weapon: 'musket',
          ponytail: true,
          scale: 0.98,
        };
      case 'ironclad':
        return {
          team: T,
          skin: '#5d6576',
          armor: '#6c7586',
          top: '#4f5767',
          sleeve: '#5d6576',
          forearm: '#5d6576',
          glove: '#4a5160',
          pants: '#3e4452',
          boot: '#2e333d',
          helm: 'ironclad',
          weapon: 'great',
          blade: '#d9e1ea',
          glowBlade: T.glow,
          torsoW: 1.1,
          scale: 0.98,
          noBuckle: true,
          tabard: true,
          trailCol: T.light,
        };
      case 'colossus':
        return {
          team: T,
          skin: '#4f4766',
          armor: '#5f5878',
          top: '#47405e',
          sleeve: '#544c6e',
          forearm: '#544c6e',
          glove: '#3f3955',
          pants: '#37324a',
          boot: '#29253a',
          helm: 'colossus',
          horn: '#d8d0bc',
          weapon: 'great',
          blade: '#cfd8e2',
          glowBlade: T.glow,
          torsoW: 1.25,
          armW: 1.3,
          scale: 1.0,
          noBuckle: true,
          tabard: true,
          trailCol: T.light,
        };
      case 'valkyrie':
        return {
          team: T,
          skin: '#f2c39a',
          hair: '#ff8a2a',
          top: T.main,
          armor: null,
          pants: '#7a4a2a',
          boot: '#4a2e1c',
          helm: 'valk',
          weapon: 'axe',
          braids: true,
          torsoW: 1.05,
          scale: 1.0,
          trailCol: 'rgba(255,240,200,0.95)',
        };
      case 'pyro':
        return {
          team: T,
          skin: '#f0c39a',
          robe: T.main,
          robeTrim: '#ffd46a',
          hood: T.dark,
          helm: 'pyro',
          weapon: 'staff',
          beard: '#f4f1ea',
          hair: '#f4f1ea',
          sleeve: T.main,
          scale: 0.98,
        };
      case 'lancer':
        return {
          team: T,
          skin: '#f1c19a',
          hair: '#3b2a1a',
          top: T.main,
          armor: '#d7dde3',
          pants: '#4e4a52',
          boot: '#3b2c22',
          helm: 'knight',
          plume: '#ffd34d',
          weapon: 'lance',
          lanceCol: '#f1e2b0',
          scale: 0.85,
        };
      case 'spearlings':
        return {
          team: T,
          skin: '#79cc48',
          hair: '#2f2010',
          top: '#6a8a3b',
          pants: '#5d3d1f',
          boot: '#3a2614',
          helm: 'bandana',
          weapon: 'dagger',
          ears: true,
          nose: true,
          headR: 0.22,
          grin: true,
          eye: '#d4201e',
          noBuckle: true,
          scale: 0.8,
        };
      case 'brutes':
      case 'brute':
        return {
          team: T,
          skin: '#efb48a',
          hair: '#8a4a22',
          top: '#7a5a3a',
          strap: T.main,
          pants: '#4e3a28',
          boot: '#3a2a1c',
          helm: 'bald',
          headband: true,
          weapon: 'axe',
          beard: '#8a4a22',
          mustache: true,
          angry: true,
          torsoW: 1.15,
          armW: 1.2,
          scale: 1.0,
        };
      case 'pavisers':
        return {
          team: T,
          skin: '#eebd94',
          hair: '#4a3020',
          top: T.main,
          armor: '#c9d3dc',
          helm: 'knight',
          weapon: 'small',
          scale: 0.86,
        };
      case 'sister':
        return {
          team: T,
          skin: '#f7cba6',
          robe: '#f3ead6',
          robeTrim: T.main,
          hood: '#f3ead6',
          helm: 'hood',
          weapon: 'staff',
          hair: '#c98a4a',
          sleeve: '#f3ead6',
          scale: 0.95,
        };
      case 'rimecaster':
        return {
          team: T,
          skin: '#dfe9f2',
          robe: '#9fc8e8',
          robeTrim: '#ffffff',
          hood: '#6f9cc4',
          helm: 'pyro',
          weapon: 'staff',
          beard: '#eef8ff',
          hair: '#bfe3ff',
          sleeve: '#9fc8e8',
          scale: 0.98,
        };
      case 'stormcaller':
        return {
          team: T,
          skin: '#e8b890',
          robe: '#3d4a66',
          robeTrim: '#ffe27a',
          hood: '#2e3850',
          helm: 'pyro',
          weapon: 'staff',
          hair: '#f4f6fa',
          sleeve: '#3d4a66',
          scale: 0.98,
        };
      case 'hexwitch':
        return {
          team: T,
          skin: '#c9e0b0',
          robe: '#3a2450',
          robeTrim: T.main,
          hood: '#2e1c40',
          helm: 'pyro',
          weapon: 'staff',
          hair: '#2a1a3a',
          sleeve: '#3a2450',
          nose: true,
          scale: 0.98,
        };
      case 'cinderbows':
        return {
          team: T,
          skin: '#6b4c48',
          hair: '#ff8a2a',
          top: '#3a2c30',
          strap: T.main,
          pants: '#2e2428',
          boot: '#221a1e',
          weapon: 'bow',
          scale: 0.9,
        };
      case 'magmancer':
        return {
          team: T,
          skin: '#7a524a',
          robe: '#38292e',
          robeTrim: '#ff7a2a',
          hood: '#ff8a2a',
          helm: 'pyro',
          weapon: 'staff',
          beard: '#ff9a30',
          hair: '#ff8a2a',
          sleeve: T.main,
          scale: 0.98,
        };
      case 'obsidian':
        return {
          team: T,
          skin: '#c98f6e',
          armor: '#3a3347',
          top: '#2b2537',
          pants: '#2b2537',
          boot: '#1c1824',
          helm: 'knight',
          weapon: 'sword',
          blade: '#4a4260',
          glowBlade: '#ff7a2a',
          tabard: true,
          torsoW: 1.1,
          scale: 1,
        };
      case 'troll':
        return {
          team: T,
          skin: '#8aa777',
          hair: '#4d6b38',
          top: '#7c9969',
          strap: T.main,
          pants: '#6a4a2e',
          boot: '#5f7a50',
          helm: 'bald',
          headband: true,
          weapon: 'hammer',
          torsoW: 1.35,
          armW: 1.6,
          angry: true,
          nose: true,
          scale: 0.95,
        };
      case 'golem':
        return {
          team: T,
          skin: '#7d5548',
          top: '#573a36',
          strap: T.main,
          pants: '#2e1f20',
          boot: '#2e1f20',
          helm: 'bald',
          weapon: 'fists',
          torsoW: 1.35,
          armW: 1.7,
          angry: true,
          scale: 0.95,
        };
      case 'batmother':
        return {
          team: T,
          skin: '#e4dcea',
          robe: '#33233f',
          robeTrim: T.main,
          hood: '#2a1c36',
          helm: 'pyro',
          weapon: 'sword',
          blade: '#d6cfe6',
          hair: '#f2f0f6',
          sleeve: '#33233f',
          scale: 0.98,
        };
      case 'boar':
        return {
          team: T,
          skin: '#e9b48b',
          hair: '#3a2614',
          top: '#6a4a2d',
          strap: T.main,
          pants: '#5a3d24',
          boot: '#3a2614',
          helm: 'bald',
          mustache: true,
          weapon: 'hammer',
          scale: 0.82,
          angry: true,
        };
    }
    return { team: T, skin: '#f1c19a', hair: '#6e4321', weapon: 'sword', scale: 1 };
  }

  // ---- mounts
  function horse(c, T, st) {
    const g = st.mv > 0.1 ? st.w * 1.3 : 0,
      run = st.mv > 0.1 ? 1 : 0;
    const bob = run ? Math.abs(Math.sin(g)) * 0.05 : 0;
    c.save();
    c.translate(0, -bob);
    const legs = [
      [-0.32, 0],
      [-0.22, Math.PI],
      [0.24, Math.PI * 0.5],
      [0.34, Math.PI * 1.5],
    ];
    for (const [lx, ph] of legs) {
      const sw = run ? Math.sin(g + ph) * 0.14 : 0;
      Ln(c, lx, -0.34, lx + sw, -0.04, 0.07, '#e9e3d6');
      E(c, lx + sw, -0.03, 0.05, 0.03, '#4a3a30');
    }
    E(c, 0, -0.42, 0.42, 0.17, '#f2ede3');
    poly(c, [-0.3, -0.56, 0.3, -0.56, 0.36, -0.3, -0.36, -0.3], T.main);
    FR(c, -0.36, -0.34, 0.72, 0.05, 0.02, '#ffd34d', false);
    // neck + head
    poly(c, [0.28, -0.5, 0.48, -0.78, 0.6, -0.72, 0.42, -0.4], '#f2ede3');
    E(c, 0.62, -0.74, 0.14, 0.08, '#f2ede3', true, 0.5);
    Cc(c, 0.6, -0.78, 0.018, '#1a1a1a', false);
    poly(c, [0.4, -0.8, 0.5, -0.86, 0.3, -0.48, 0.24, -0.52], '#c9a66b');
    const tl = run ? Math.sin(g * 2) * 0.05 : Math.sin(st.t * 2) * 0.03;
    poly(c, [-0.4, -0.48, -0.62, -0.38 + tl, -0.56, -0.26 + tl], '#c9a66b');
    c.restore();
    return -0.5 - bob;
  }
  function boarMount(c, T, st) {
    const g = st.mv > 0.1 ? st.w * 1.6 : 0,
      run = st.mv > 0.1 ? 1 : 0;
    const bob = run ? Math.abs(Math.sin(g)) * 0.05 : 0;
    c.save();
    c.translate(0, -bob);
    for (const [lx, ph] of [
      [-0.24, 0],
      [-0.14, Math.PI],
      [0.16, Math.PI * 0.5],
      [0.26, Math.PI * 1.5],
    ]) {
      const sw = run ? Math.sin(g + ph) * 0.1 : 0;
      Ln(c, lx, -0.22, lx + sw, -0.03, 0.07, '#5a3a24');
    }
    E(c, 0, -0.32, 0.36, 0.2, '#7a5236');
    for (let i = 0; i < 5; i++)
      poly(c, [-0.25 + i * 0.1, -0.48, -0.2 + i * 0.1, -0.62, -0.15 + i * 0.1, -0.48], '#3a2616', false);
    poly(c, [-0.2, -0.5, 0.2, -0.5, 0.24, -0.3, -0.24, -0.3], T.main);
    E(c, 0.36, -0.3, 0.16, 0.13, '#7a5236');
    E(c, 0.5, -0.27, 0.06, 0.05, '#e7a3a0');
    poly(c, [0.42, -0.22, 0.56, -0.12, 0.44, -0.18], '#f6f0de');
    Cc(c, 0.38, -0.36, 0.022, '#1a1a1a', false);
    poly(c, [0.28, -0.42, 0.32, -0.54, 0.38, -0.42], '#5a3a24');
    c.restore();
    return -0.42 - bob;
  }

  // ---- special units
  function bats(c, T, st) {
    const f = Math.sin(st.t * 22 + st.seed * 3);
    const lunge = st.q > 0.72 ? eIn((st.q - 0.72) / 0.28) * 0.15 : st.rec < 0.3 ? (1 - st.rec / 0.3) * 0.15 : 0;
    c.save();
    c.translate(lunge, 0);
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(s * 0.06, -0.05);
      c.quadraticCurveTo(s * 0.35, -0.3 - f * 0.25, s * 0.55, -0.05 - f * 0.3);
      c.lineTo(s * 0.4, 0.02 - f * 0.1);
      c.lineTo(s * 0.28, 0.08 - f * 0.05);
      c.lineTo(s * 0.12, 0.08);
      c.closePath();
      c.fillStyle = K('#4a2d5e');
      c.fill();
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
    }
    E(c, 0, 0, 0.14, 0.13, '#5d3a76');
    poly(c, [-0.1, -0.08, -0.06, -0.24, -0.02, -0.1], '#5d3a76');
    poly(c, [0.1, -0.08, 0.06, -0.24, 0.02, -0.1], '#5d3a76');
    if (!st.back) {
      Cc(c, -0.05, -0.02, 0.03, T.glow, false);
      Cc(c, 0.05, -0.02, 0.03, T.glow, false);
      poly(c, [-0.03, 0.06, -0.015, 0.11, 0, 0.06], '#fff', false);
      poly(c, [0.0, 0.06, 0.015, 0.11, 0.03, 0.06], '#fff', false);
    }
    c.restore();
  }
  function whelp(c, T, st) {
    const f = Math.sin(st.t * 9 + st.seed);
    const open = st.q > 0.5 ? (st.q - 0.5) * 2 : st.rec < 0.3 ? 1 - st.rec / 0.3 : 0;
    // tail
    const tw = Math.sin(st.t * 3) * 0.08;
    poly(c, [-0.2, -0.05, -0.55, 0.05 + tw, -0.62, -0.02 + tw, -0.2, -0.15], '#56b04a');
    // wings
    for (const s of [-1, 1]) {
      const wy = -0.2 - f * 0.25 * (s > 0 ? 1 : 0.8);
      c.beginPath();
      c.moveTo(-0.05, -0.2);
      c.quadraticCurveTo(s * 0.15 - 0.1, wy - 0.35, s * 0.12 - 0.35, wy - 0.15);
      c.lineTo(-0.3, -0.05);
      c.closePath();
      c.fillStyle = K(s > 0 ? '#7fd36b' : '#4f9e43');
      c.fill();
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
    }
    E(c, 0, -0.12, 0.26, 0.2, '#66c255');
    E(c, 0.05, -0.05, 0.16, 0.12, '#f3e49a', false);
    // collar
    E(c, 0.18, -0.25, 0.08, 0.1, T.main);
    // head
    c.save();
    c.translate(0.28, -0.32);
    E(c, 0, 0, 0.17, 0.14, '#66c255');
    poly(c, [0.08, -0.02, 0.3, -0.02 - open * 0.02, 0.28, 0.06, 0.08, 0.06], '#66c255');
    if (open > 0) poly(c, [0.1, 0.04, 0.3, 0.06 + open * 0.08, 0.1, 0.08 + open * 0.05], '#c93c3c');
    poly(c, [-0.06, -0.1, -0.14, -0.26, -0.01, -0.12], '#f6edd0');
    poly(c, [0.04, -0.12, 0.0, -0.28, 0.1, -0.12], '#f6edd0');
    if (!st.back) {
      Cc(c, 0.06, -0.04, 0.035, '#fff', false);
      Cc(c, 0.07, -0.04, 0.02, '#1a1a1a', false);
    }
    c.restore();
  }
  function skybomber(c, T, st) {
    const sway = Math.sin(st.t * 1.6 + st.seed) * 0.04;
    c.save();
    c.rotate(sway);
    // ropes
    for (const s of [-1, 1]) Ln(c, s * 0.16, -0.25, s * 0.32, -0.62, 0.015, '#6b4a2a', false);
    // basket
    FR(c, -0.2, -0.28, 0.4, 0.22, 0.04, '#9a6a3a');
    for (let i = 0; i < 3; i++) Ln(c, -0.18, -0.24 + i * 0.07, 0.18, -0.24 + i * 0.07, 0.012, '#6b4a2a', false);
    // pilot skull
    Cc(c, 0.02, -0.34, 0.09, '#f3eee0');
    if (!st.back) {
      Cc(c, 0.0, -0.35, 0.022, '#2a1d2a', false);
      Cc(c, 0.05, -0.35, 0.022, '#2a1d2a', false);
    }
    // envelope
    const g = c.createRadialGradient(-0.12, -0.95, 0.05, 0, -0.85, 0.5);
    g.addColorStop(0, FL ? '#fff' : shade(T.main, 0.45));
    g.addColorStop(1, FZ ? '#9fd6ff' : T.dark);
    c.beginPath();
    c.ellipse(0, -0.9, 0.42, 0.4, 0, 0, TAU);
    c.fillStyle = g;
    c.fill();
    c.lineWidth = LW;
    c.strokeStyle = OUT;
    c.stroke();
    for (const s of [-0.22, 0, 0.22]) {
      c.beginPath();
      c.ellipse(s * 0.9, -0.9, 0.06, 0.39, 0, 0, TAU);
      c.fillStyle = K(T.light);
      c.globalAlpha = 0.5;
      c.fill();
      c.globalAlpha = 1;
    }
    poly(c, [-0.16, -0.54, 0.16, -0.54, 0.1, -0.46, -0.1, -0.46], '#7a5236');
    // hanging bomb
    if (!(st.rec < 0.5)) {
      Ln(c, 0, -0.07, 0, 0.02, 0.012, '#444', false);
      Cc(c, 0, 0.1, 0.1, '#2f3238');
      Cc(c, -0.03, 0.06, 0.03, '#8a8f99', false);
    }
    c.restore();
  }
  // ---- buildings
  function cannon(c, T, st) {
    E(c, 0, -0.12, 0.62, 0.36, '#7f8a94');
    E(c, 0, -0.2, 0.52, 0.3, '#9aa6b0');
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      E(c, Math.cos(a) * 0.45, -0.2 + Math.sin(a) * 0.25, 0.08, 0.05, '#6c7680', false);
    }
    const ang = st.aim || 0;
    const rc = st.rec < 0.25 ? (0.25 - st.rec) * 0.6 : 0;
    c.save();
    c.translate(0, -0.42);
    E(c, 0, 0.02, 0.26, 0.16, '#6b4a2a');
    c.rotate(ang);
    const bx = -rc;
    FR(c, bx - 0.12, -0.11, 0.72, 0.22, 0.08, '#3d3f46');
    FR(c, bx + 0.52, -0.13, 0.1, 0.26, 0.04, '#2e3036');
    FR(c, bx + 0.05, -0.115, 0.08, 0.23, 0.02, T.main, false);
    E(c, bx + 0.0, -0.06, 0.18, 0.04, 'rgba(255,255,255,0.25)', false);
    if (st.rec < 0.15) {
      c.globalAlpha = 1 - st.rec / 0.15;
      Cc(c, bx + 0.75, 0, 0.16, '#ffe27a', false);
      Cc(c, bx + 0.75, 0, 0.09, '#fff', false);
      c.globalAlpha = 1;
    }
    c.restore();
    Cc(c, 0, -0.42, 0.12, '#55585f');
  }
  // The Sunlance in the 2D view: a spire with a glowing crystal.
  function sunlance(c, T, st) {
    const hot = ['#ffe9a0', '#ffb347', '#ff6a3a'][st.heat || 0];
    E(c, 0, -0.12, 0.62, 0.36, '#7f8a94');
    E(c, 0, -0.2, 0.5, 0.28, '#9aa6b0');
    poly(c, [-0.24, -0.2, 0.24, -0.2, 0.16, -1.0, -0.16, -1.0], '#c4beb1');
    FR(c, -0.22, -0.5, 0.44, 0.1, 0.02, T.main, false);
    c.globalAlpha = 0.45;
    Cc(c, 0, -1.32, 0.36, hot, false);
    c.globalAlpha = 1;
    poly(c, [0, -1.62, 0.2, -1.32, 0, -1.02, -0.2, -1.32], hot);
    poly(c, [0, -1.62, 0.2, -1.32, 0, -1.32], '#fff6d8', false);
  }
  function tomb(c, T, st) {
    const sh = st.spawnShake || 0;
    c.save();
    c.translate(Math.sin(st.t * 60) * sh * 0.03, 0);
    E(c, 0, -0.05, 0.6, 0.26, '#5f5a50');
    for (let i = 0; i < 5; i++)
      Ln(c, -0.4 + i * 0.2, -0.05, -0.35 + i * 0.2 + (i % 2 ? 0.1 : -0.1), 0.12, 0.02, '#3d382f', false);
    FR(c, -0.32, -0.95, 0.64, 0.9, 0.3, '#a8a497');
    FR(c, -0.26, -0.9, 0.52, 0.8, 0.26, '#bdb9ac', false);
    Cc(c, 0, -0.62, 0.13, '#f0ead8');
    Cc(c, -0.045, -0.63, 0.03, '#2a1d2a', false);
    Cc(c, 0.045, -0.63, 0.03, '#2a1d2a', false);
    FR(c, -0.06, -0.52, 0.12, 0.06, 0.02, '#e3dcc8', false);
    FR(c, -0.34, -0.3, 0.68, 0.1, 0.03, T.main);
    const fl = 0.06 + Math.sin(st.t * 12) * 0.015;
    FR(c, 0.36, -0.36, 0.08, 0.2, 0.02, '#efe6cc');
    c.save();
    c.globalAlpha = 0.5;
    Cc(c, 0.4, -0.42, fl * 2, T.glow, false);
    c.restore();
    Cc(c, 0.4, -0.42, fl, '#fff3b0', false);
    c.restore();
  }

  // ---- master dispatcher. ctx positioned at feet; units: 1 = one "body" unit
  function unit(c, id, st) {
    const T = st.team;
    LW = 0.04;
    setTint(st.flash || 0, st.frz);
    if (UNITS[id] && UNITS[id].boss) id = 'colossus'; // the 2D view borrows a look for the bosses
    switch (id) {
      case 'wall':
        for (let i = 0; i < 6; i++) FR(c, -0.95 + i * 0.32, -0.85, 0.28, 0.95, 0.06, i % 2 ? '#a8743e' : '#8a5c30');
        FR(c, -1.0, -0.55, 2.0, 0.14, 0.03, '#5a3c22');
        FR(c, -0.18, -0.6, 0.36, 0.3, 0.03, T.main);
        break;
      case 'bats':
        bats(c, T, st);
        break;
      case 'whelp':
        whelp(c, T, st);
        break;
      case 'skybomber':
        skybomber(c, T, st);
        break;
      case 'cannon':
        cannon(c, T, st);
        break;
      case 'tomb':
        tomb(c, T, st);
        break;
      case 'sunlance':
        sunlance(c, T, st);
        break;
      case 'mortar':
        cannon(c, T, Object.assign({}, st, { yaw: -1.2 }));
        break;
      case 'gargoyle':
        c.save();
        c.scale(1.5, 1.5);
        bats(c, Object.assign({}, T, { glow: T.glow }), st);
        c.restore();
        break;
      case 'sprite': {
        const b = Math.sin(st.t * 8) * 0.04;
        poly(c, [0, -0.62 + b, 0.2, -0.36 + b, 0, -0.1 + b, -0.2, -0.36 + b], '#bfeaff');
        poly(c, [0, -0.62 + b, 0.2, -0.36 + b, 0, -0.36 + b], '#ffffff');
        E(c, -0.06, -0.38 + b, 0.025, 0.035, '#1f3a5a', false);
        E(c, 0.06, -0.38 + b, 0.025, 0.035, '#1f3a5a', false);
        break;
      }
      case 'emberlings': {
        const h = st.mv > 0.1 ? Math.abs(Math.sin(st.w)) * 0.08 : 0,
          f = Math.abs(Math.sin(st.t * 8 + st.seed)) * 0.08;
        FR(c, -0.16, -0.12, 0.12, 0.12, 0.03, '#241b20');
        FR(c, 0.04, -0.12, 0.12, 0.12, 0.03, '#241b20');
        poly(c, [-0.2, -0.48 - h, -0.12, -0.72 - f - h, 0, -0.55 - h, 0.1, -0.78 - f - h, 0.2, -0.48 - h], '#ffd04a');
        E(c, 0, -0.32 - h, 0.23, 0.22, '#ff8a2a');
        FR(c, -0.22, -0.26 - h, 0.44, 0.07, 0.02, T.main);
        if (!st.back) for (const s of [-1, 1]) E(c, s * 0.08, -0.38 - h, 0.03, 0.05, '#2a1410', false);
        break;
      }
      case 'slagback':
        for (const x of [-0.34, 0.2]) FR(c, x, -0.2, 0.16, 0.2, 0.04, '#8a6a5a');
        E(c, 0.42, -0.32, 0.18, 0.15, '#b08a72');
        Cc(c, 0.48, -0.36, 0.03, '#ffd84a', false);
        poly(c, [-0.5, -0.2, -0.34, -0.62, -0.14, -0.84, 0.14, -0.84, 0.32, -0.62, 0.46, -0.2], '#5a4648');
        poly(c, [-0.14, -0.84, 0, -1.0 - Math.abs(Math.sin(st.t * 5)) * 0.08, 0.14, -0.84], '#ffb030', false);
        Ln(c, -0.2, -0.65, -0.28, -0.35, 0.04, '#ff7a2a');
        Ln(c, 0.1, -0.7, 0.2, -0.36, 0.04, '#ff7a2a');
        FR(c, -0.48, -0.26, 0.94, 0.09, 0.03, T.main);
        break;
      case 'salamander': {
        const w = Math.sin(st.mv > 0.1 ? st.w * 1.4 : st.t * 2) * 0.06;
        poly(c, [-0.3, -0.3, -0.85, -0.2 + w, -0.3, -0.12], '#a82c22');
        for (const x of [-0.26, 0.18]) Ln(c, x, -0.15, x + w, -0.02, 0.09, '#a82c22');
        E(c, 0, -0.24, 0.38, 0.15, '#d8452a');
        E(c, 0.44, -0.3, 0.2, 0.13, '#d8452a');
        Cc(c, 0.46, -0.38, 0.045, '#ffe27a');
        FR(c, -0.14, -0.4, 0.26, 0.2, 0.03, T.main);
        for (let i = 0; i < 4; i++)
          poly(c, [0.26 - i * 0.17, -0.38, 0.2 - i * 0.17, -0.56, 0.14 - i * 0.17, -0.38], '#ffb030', false);
        break;
      }
      case 'phoenix': {
        const f = Math.sin(st.t * 6.5 + st.seed) * 0.16;
        for (const s of [-1, 1]) {
          poly(c, [0, -0.1, s * 0.4, -0.32 - f, s * 0.72, -0.12 - f, s * 0.4, 0.12, 0, 0.1], '#ff8a2a');
          poly(c, [s * 0.72, -0.12 - f, s * 0.4, 0.12, s * 0.42, -0.06], '#ffe27a', false);
        }
        poly(c, [-0.08, 0.1, 0, 0.5, 0.08, 0.1], '#ffb03a');
        E(c, 0, 0, 0.16, 0.2, '#e8502a');
        FR(c, -0.12, -0.16, 0.24, 0.06, 0.02, T.main);
        Cc(c, 0, -0.26, 0.12, '#e8502a');
        poly(c, [-0.06, -0.36, 0, -0.54, 0.06, -0.36], '#ffd04a', false);
        if (!st.back) poly(c, [-0.04, -0.25, 0.04, -0.25, 0, -0.14], '#ffe9b0', false);
        break;
      }
      case 'dummy':
        Ln(c, 0, 0, 0, -0.5, 0.08, '#7a4a2a');
        Ln(c, -0.4, -0.55, 0.4, -0.55, 0.07, '#8a5a34');
        FR(c, -0.2, -0.72, 0.4, 0.42, 0.06, '#e0b450');
        Cc(c, 0, -0.5, 0.14, '#e8604c');
        Cc(c, 0, -0.5, 0.06, '#fff4e3', false);
        E(c, 0, -0.88, 0.15, 0.15, '#d8b48a');
        poly(c, [-0.24, -0.97, 0, -1.25, 0.24, -0.97], T.main);
        break;
      case 'egg':
        E(c, 0, -0.04, 0.4, 0.14, '#3d2f34');
        E(c, Math.sin(st.t * 30) * 0.02 * (st.heat || 0), -0.38, 0.24, 0.32, '#ff9a3a');
        E(c, 0, -0.3, 0.14, 0.18, '#ffd04a', false);
        break;
      case 'pump': {
        E(c, 0, 0.02, 0.7, 0.3, '#7a6a56');
        FR(c, -0.38, -1.05, 0.76, 0.95, 0.08, '#ffb43c');
        FR(c, -0.42, -0.3, 0.84, 0.1, 0.03, '#6a4a2a');
        FR(c, -0.42, -1.1, 0.84, 0.1, 0.03, '#6a4a2a');
        poly(c, [-0.5, -1.1, 0.5, -1.1, 0, -1.45], T.main);
        break;
      }
      case 'ramcrew': {
        FR(c, -0.75, -0.72, 1.5, 0.22, 0.1, '#7a5230');
        FR(c, 0.7, -0.74, 0.12, 0.26, 0.04, '#c9d3dc');
        c.save();
        c.translate(-0.35, 0);
        c.scale(0.8, 0.8);
        humanoid(c, look('brute', T), Object.assign({}, st, { q: 0, rec: 1 }));
        c.restore();
        c.save();
        c.translate(0.3, 0);
        c.scale(0.8, 0.8);
        humanoid(c, look('brute', T), Object.assign({}, st, { q: 0, rec: 1, seed: st.seed + 1 }));
        c.restore();
        break;
      }
      case 'lancer': {
        const top = horse(c, T, st);
        c.save();
        c.translate(-0.05, top + 0.18);
        humanoid(c, look('lancer', T), Object.assign({}, st, { mv: 0 }));
        c.restore();
        break;
      }
      case 'boar': {
        const top = boarMount(c, T, st);
        c.save();
        c.translate(-0.05, top + 0.16);
        humanoid(c, look('boar', T), Object.assign({}, st, { mv: 0 }));
        c.restore();
        break;
      }
      default:
        humanoid(c, look(id, T), st);
    }
    setTint(0, 0);
  }

  // ---- towers
  function princessTower(c, T, st) {
    LW = 0.045;
    setTint(st.flash || 0, st.frz);
    const base = st.part !== 'top',
      top = st.part !== 'base';
    if (base) {
      E(c, 0, 0.05, 1.05, 0.42, '#6d6a62');
      FR(c, -0.92, -1.35, 1.84, 1.4, 0.18, '#b9b4a8');
      c.save();
      RR(c, -0.92, -1.35, 1.84, 1.4, 0.18);
      c.clip();
      for (let r = 0; r < 4; r++)
        for (let i = 0; i < 5; i++) {
          const x = -0.92 + i * 0.42 + (r % 2 ? 0.21 : 0),
            y = -1.33 + r * 0.35;
          c.strokeStyle = 'rgba(70,60,50,0.35)';
          c.lineWidth = 0.03;
          c.strokeRect(x, y, 0.42, 0.35);
        }
      c.fillStyle = 'rgba(0,0,0,0.12)';
      c.fillRect(0.4, -1.35, 0.6, 1.4);
      c.restore();
      E(c, 0, -1.38, 1.0, 0.36, '#d6d1c4');
      for (let i = 0; i < 7; i++) {
        const a = Math.PI + (i / 6) * Math.PI;
        FR(c, Math.cos(a) * 0.9 - 0.11, -1.38 + Math.sin(a) * 0.32 - 0.28, 0.22, 0.28, 0.05, '#cbc5b6');
      }
    }
    if (top) {
      const wv = Math.sin(st.t * 3 + st.seed) * 0.04;
      poly(c, [-0.3, -1.1, 0.3, -1.1, 0.3 + wv, -0.35, 0, -0.5, -0.3 + wv, -0.35], T.main);
      poly(c, [-0.12, -0.9, 0.12, -0.9, 0, -0.68], '#ffd34d', false);
      if (!st.dead) {
        c.save();
        c.translate(0, -1.42);
        c.scale(0.9, 0.9);
        if (st.mirror) c.scale(-1, 1);
        humanoid(
          c,
          {
            team: T,
            skin: '#f6d2b5',
            hair: '#ffd36e',
            top: T.main,
            pants: T.dark,
            boot: '#4a3326',
            helm: 'tiara',
            weapon: 'bow',
            ponytail: true,
            blush: true,
            scale: 1,
            torsoH: 0.9,
          },
          st,
        );
        poly(c, [-0.12, -0.92, -0.08, -1.04, -0.03, -0.95, 0.02, -1.08, 0.06, -0.95, 0.11, -1.04, 0.14, -0.92], '#ffd34d');
        c.restore();
      }
      for (const i of [-1, 0, 1]) {
        FR(c, i * 0.62 - 0.11, -1.62 + Math.abs(i) * 0.12, 0.22, 0.24, 0.05, '#e2ddd0');
      }
    }
    setTint(0, 0);
  }
  function kingTower(c, T, st) {
    LW = 0.05;
    setTint(st.flash || 0, st.frz);
    const base = st.part !== 'top',
      top = st.part !== 'base';
    if (base) {
      E(c, 0, 0.08, 1.45, 0.55, '#6d6a62');
      FR(c, -1.3, -1.6, 2.6, 1.65, 0.25, '#bdb8ab');
      c.save();
      RR(c, -1.3, -1.6, 2.6, 1.65, 0.25);
      c.clip();
      for (let r = 0; r < 5; r++)
        for (let i = 0; i < 7; i++) {
          const x = -1.3 + i * 0.42 + (r % 2 ? 0.21 : 0),
            y = -1.58 + r * 0.34;
          c.strokeStyle = 'rgba(70,60,50,0.35)';
          c.lineWidth = 0.03;
          c.strokeRect(x, y, 0.42, 0.34);
        }
      c.fillStyle = 'rgba(0,0,0,0.12)';
      c.fillRect(0.55, -1.6, 0.8, 1.7);
      c.restore();
      FR(c, -0.32, -0.75, 0.64, 0.8, 0.3, '#4a3424');
      for (let i = -1; i <= 1; i++) Ln(c, i * 0.15, -0.7, i * 0.15, 0.02, 0.03, '#2e1f14', false);
      E(c, 0, -1.65, 1.35, 0.45, '#ddd8cb');
    }
    if (top) {
      for (const s of [-1, 1]) {
        const wv = Math.sin(st.t * 2.6 + s + st.seed) * 0.05;
        poly(
          c,
          [
            s * 0.95 - 0.25,
            -1.35,
            s * 0.95 + 0.25,
            -1.35,
            s * 0.95 + 0.25 + wv,
            -0.4,
            s * 0.95,
            -0.55,
            s * 0.95 - 0.25 + wv,
            -0.4,
          ],
          T.main,
        );
        poly(c, [s * 0.95 - 0.1, -1.1, s * 0.95 + 0.1, -1.1, s * 0.95, -0.9], '#ffd34d', false);
      }
      c.save();
      c.translate(0, -1.62);
      const asleep = !st.awake;
      const kst = Object.assign({}, st, { q: 0, rec: 1, mv: 0, back: false });
      c.save();
      if (asleep) c.translate(0, Math.sin(st.t * 1.5) * 0.02);
      humanoid(
        c,
        {
          team: T,
          skin: '#f1c19a',
          hair: '#e8e8e8',
          top: T.main,
          robe: T.main,
          robeTrim: '#ffd34d',
          beard: '#f1f1f1',
          weapon: 'fists',
          scale: 1.05,
          headR: 0.22,
          cape: T.dark,
        },
        kst,
      );
      poly(c, [-0.17, -0.98, -0.2, -1.2, -0.09, -1.08, 0, -1.26, 0.09, -1.08, 0.2, -1.2, 0.17, -0.98], '#ffd34d');
      Cc(c, 0, -1.2, 0.03, '#ff4d6d', false);
      if (asleep) {
        c.fillStyle = '#fff';
        c.font = 'bold 0.28px sans-serif';
        const z = (st.t * 0.6) % 1;
        c.globalAlpha = 1 - z;
        c.fillText('z', 0.25 + z * 0.2, -1.0 - z * 0.5);
        c.globalAlpha = 1;
      }
      c.restore();
      if (!asleep) {
        const rc = st.rec < 0.25 ? (0.25 - st.rec) * 0.5 : 0;
        c.save();
        c.translate(0, -0.25);
        c.rotate(st.aim || 0);
        FR(c, -0.1 - rc, -0.12, 0.75, 0.24, 0.1, '#3d3f46');
        FR(c, 0.55 - rc, -0.14, 0.1, 0.28, 0.04, '#2e3036');
        FR(c, 0.05 - rc, -0.125, 0.08, 0.25, 0.02, '#ffd34d', false);
        if (st.rec < 0.15) {
          c.globalAlpha = 1 - st.rec / 0.15;
          Cc(c, 0.8, 0, 0.18, '#ffe27a', false);
          c.globalAlpha = 1;
        }
        c.restore();
      }
      c.restore();
      for (const i of [-2, -1, 0, 1, 2]) FR(c, i * 0.55 - 0.13, -1.95 + Math.abs(i) * 0.1, 0.26, 0.3, 0.06, '#ebe6da');
    }
    setTint(0, 0);
  }

  // ---- spell icons (for cards)
  // flat faceted spell icons (Polytopia geometry, Firewatch palette)
  function fp(c, pts, col) {
    c.beginPath();
    for (let i = 0; i < pts.length; i += 2) i ? c.lineTo(pts[i], pts[i + 1]) : c.moveTo(pts[i], pts[i + 1]);
    c.closePath();
    c.fillStyle = col;
    c.fill();
  }
  // Regular polygon.
  function ngon(c, x, y, r, n, rot, col) {
    const p = [];
    for (let k = 0; k < n; k++) {
      const a = rot + (k / n) * TAU;
      p.push(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    fp(c, p, col);
  }
  // Polygon with a lit and a shaded side per facet.
  function facetGem(c, x, y, r, n, rot, light, dark) {
    for (let k = 0; k < n; k++) {
      const a0 = rot + (k / n) * TAU,
        a1 = rot + ((k + 1) / n) * TAU;
      fp(
        c,
        [x, y, x + Math.cos(a0) * r, y + Math.sin(a0) * r, x + Math.cos(a1) * r, y + Math.sin(a1) * r],
        Math.sin((a0 + a1) / 2 - 2.2) > 0 ? dark : light,
      );
    }
  }
  // The picture on a spell card.
  function spellIcon(c, id, s) {
    c.save();
    c.scale(s, s);
    if (id === 'fireball') {
      for (let i = 0; i < 4; i++)
        fp(
          c,
          [-0.18 + i * 0.1, 0.22 - i * 0.02, -0.62 - i * 0.04, 0.62 - i * 0.03, -0.04 + i * 0.1, 0.36],
          ['#e8604c', '#f39a4a', '#ffc98f', '#f39a4a'][i],
        );
      facetGem(c, 0.05, -0.05, 0.4, 7, 0.3, '#ffc24a', '#e8604c');
      facetGem(c, 0.05, -0.05, 0.22, 5, 0.1, '#fff0c4', '#ffc24a');
    } else if (id === 'arrows') {
      for (let i = -2; i <= 2; i++) {
        c.save();
        c.rotate(i * 0.2);
        fp(c, [-0.025, 0.5, 0.025, 0.5, 0.025, -0.4, -0.025, -0.4], '#c9915a');
        fp(c, [0, -0.64, -0.1, -0.4, 0, -0.44], '#fff4e3');
        fp(c, [0, -0.64, 0.1, -0.4, 0, -0.44], '#b9a9c9');
        fp(c, [0, 0.38, -0.12, 0.62, 0, 0.54], '#e8604c');
        fp(c, [0, 0.38, 0.12, 0.62, 0, 0.54], '#9c3a2c');
        c.restore();
      }
    } else if (id === 'zap') {
      ngon(c, 0, 0, 0.56, 6, Math.PI / 6, 'rgba(79,209,197,0.35)');
      fp(c, [0.12, -0.62, -0.3, 0.06, -0.02, 0.06, 0.04, -0.1], '#fff4b0');
      fp(c, [0.12, -0.62, 0.04, -0.1, 0.32, -0.1, 0.02, -0.1], '#f2c14e');
      fp(c, [0.32, -0.1, -0.16, 0.62, -0.02, 0.06, 0.04, -0.1], '#f2c14e');
      fp(c, [-0.02, 0.06, -0.16, 0.62, -0.3, 0.06], '#d99a2b');
    } else if (id === 'freeze') {
      facetGem(c, 0, 0, 0.56, 6, Math.PI / 6, 'rgba(160,220,240,0.5)', 'rgba(90,160,200,0.5)');
      for (let i = 0; i < 6; i++) {
        c.save();
        c.rotate((i * Math.PI) / 3);
        fp(c, [-0.04, 0, 0.04, 0, 0.03, -0.5, -0.03, -0.5], '#fff4e3');
        fp(c, [0, -0.28, 0.16, -0.42, 0.13, -0.45, 0, -0.34], '#e6f6ff');
        fp(c, [0, -0.28, -0.16, -0.42, -0.13, -0.45, 0, -0.34], '#e6f6ff');
        c.restore();
      }
      ngon(c, 0, 0, 0.12, 6, 0, '#2e8c88');
    } else if (id === 'rocket') {
      c.save();
      c.rotate(0.6);
      fp(c, [-0.12, 0.42, 0.12, 0.42, 0, 0.82], '#f39a4a');
      fp(c, [-0.07, 0.42, 0.07, 0.42, 0, 0.66], '#fff0c4');
      fp(c, [-0.14, -0.42, 0, -0.42, 0, 0.42, -0.14, 0.42], '#fff4e3');
      fp(c, [0, -0.42, 0.14, -0.42, 0.14, 0.42, 0, 0.42], '#b9a9c9');
      fp(c, [-0.14, -0.42, 0, -0.72, 0, -0.42], '#e8604c');
      fp(c, [0, -0.72, 0.14, -0.42, 0, -0.42], '#9c3a2c');
      fp(c, [-0.14, 0.2, -0.32, 0.46, -0.14, 0.42], '#e8604c');
      fp(c, [0.14, 0.2, 0.32, 0.46, 0.14, 0.42], '#9c3a2c');
      fp(c, [-0.14, -0.08, 0.14, -0.08, 0.14, 0.0, -0.14, 0.0], '#f2c14e');
      c.restore();
    } else if (id === 'blight') {
      for (const [x, y, r, col] of [
        [-0.22, 0.12, 0.3, '#7a5a9a'],
        [0.22, 0.08, 0.32, '#9fc25a'],
        [0, -0.18, 0.36, '#b6e05a'],
        [-0.05, 0.3, 0.26, '#6f8f3a'],
      ])
        facetGem(c, x, y, r, 6, x * 3, col, shade(col, -0.25));
      for (let i = 0; i < 5; i++) ngon(c, -0.45 + i * 0.22, -0.5 + (i % 2) * 0.12, 0.05, 4, 0.4, '#e6f5b0');
    } else if (id === 'wardrums') {
      // a war drum seen from the front, with two sticks crossed over it
      fp(c, [-0.44, -0.12, 0.44, -0.12, 0.36, 0.46, -0.36, 0.46], '#9c3a2c');
      fp(c, [0, -0.12, 0.44, -0.12, 0.36, 0.46, 0, 0.46], '#7a2c22');
      for (let i = 0; i < 4; i++) {
        const x0 = -0.4 + i * 0.22;
        fp(c, [x0, -0.1, x0 + 0.11, 0.44, x0 + 0.15, 0.44, x0 + 0.04, -0.1], '#f2c14e');
      }
      fp(c, [-0.48, -0.24, 0.48, -0.24, 0.44, -0.08, -0.44, -0.08], '#fff4e3');
      fp(c, [0, -0.24, 0.48, -0.24, 0.44, -0.08, 0, -0.08], '#ffe6bf');
      fp(c, [-0.48, -0.1, 0.48, -0.1, 0.46, -0.03, -0.46, -0.03], '#f2c14e');
      fp(c, [-0.38, 0.4, 0.38, 0.4, 0.36, 0.48, -0.36, 0.48], '#f2c14e');
      for (const sg of [-1, 1]) {
        c.save();
        c.translate(sg * 0.1, -0.42);
        c.rotate(sg * 0.6);
        fp(c, [-0.035, -0.3, 0.035, -0.3, 0.035, 0.24, -0.035, 0.24], sg < 0 ? '#c9915a' : '#a8743e');
        facetGem(c, 0, 0.26, 0.09, 6, 0, '#fff4e3', '#e8d8bf');
        c.restore();
      }
    } else if (id === 'mend') {
      facetGem(c, 0, 0, 0.56, 6, Math.PI / 6, '#ffd56e', '#f39a4a');
      fp(
        c,
        [
          -0.1, -0.38, 0.1, -0.38, 0.1, -0.1, 0.38, -0.1, 0.38, 0.1, 0.1, 0.1, 0.1, 0.38, -0.1, 0.38, -0.1, 0.1, -0.38, 0.1,
          -0.38, -0.1, -0.1, -0.1,
        ],
        '#fff4e3',
      );
      fp(c, [0.1, -0.38, 0.1, -0.1, 0.38, -0.1, 0.38, 0.1, 0.1, 0.1], '#ffe6bf');
    } else if (id === 'gobdrop') {
      c.save();
      c.rotate(-0.3);
      fp(c, [-0.36, -0.4, 0.36, -0.4, 0.36, 0.42, -0.36, 0.42], '#c9915a');
      fp(c, [0, -0.4, 0.36, -0.4, 0.36, 0.42, 0, 0.42], '#9a6a3e');
      for (const y of [-0.25, 0.22]) fp(c, [-0.38, y, 0.38, y, 0.38, y + 0.08, -0.38, y + 0.08], '#3a2d55');
      c.restore();
      c.save();
      c.translate(0.05, -0.4);
      fp(c, [-0.14, 0, -0.42, -0.14, -0.16, 0.08], '#6fae4a');
      fp(c, [0.14, 0, 0.42, -0.14, 0.16, 0.08], '#4f8a3a');
      facetGem(c, 0, 0, 0.19, 6, 0, '#86b96f', '#5e9a48');
      fp(c, [-0.1, -0.05, -0.02, -0.05, -0.06, 0.02], '#fff4e3');
      fp(c, [0.02, -0.05, 0.1, -0.05, 0.06, 0.02], '#fff4e3');
      c.restore();
    }
    c.restore();
  }
  // Firewatch-style faceted backdrop: banded sky, polygon sun, two mountain ridges, ground
  const BGPAL = {
    troop: {
      sky: ['#f6c58a', '#f39a4a', '#e2774f'],
      sun: '#fff0c4',
      far: '#c4706a',
      near: '#8a4a62',
      gnd: ['#5a8a4a', '#4a7a3e'],
    },
    building: {
      sky: ['#bfe0cf', '#7fb39a', '#3a7a7a'],
      sun: '#fff6d8',
      far: '#3d7472',
      near: '#26505a',
      gnd: ['#6a6a7a', '#55556a'],
    },
    spell: {
      sky: ['#6a3d6e', '#4a2f5a', '#2f2350'],
      sun: '#ffc98f',
      far: '#3a2d55',
      near: '#241f3d',
      gnd: ['#1b1830', '#1b1830'],
    },
  };
  // The faceted background behind card art.
  function lowpolyBG(c, W, H, kind, seed) {
    const P = BGPAL[kind] || BGPAL.troop;
    let sd = (seed || 7) * 131 + 17;
    const r = () => {
      sd = (sd * 9301 + 49297) % 233280;
      return sd / 233280;
    };
    const bands = [0, 0.22, 0.4, 0.62];
    for (let i = 0; i < 3; i++) {
      c.fillStyle = P.sky[i];
      c.fillRect(0, H * bands[i], W, H * (bands[i + 1] - bands[i]) + 1);
    }
    ngon(c, W * (0.25 + r() * 0.5), H * 0.3, W * 0.17, 7, r(), P.sun);
    const ridge = (base, amp, n, col) => {
      const p = [0, H];
      for (let i = 0; i <= n; i++) p.push((i / n) * W, H * (base - amp * (i % 2 ? 0.6 + r() * 0.4 : r() * 0.35)));
      p.push(W, H);
      fp(c, p, col);
    };
    ridge(0.6, 0.26, 4, P.far);
    ridge(0.7, 0.18, 6, P.near);
    fp(c, [0, H * 0.78, W, H * 0.74, W, H, 0, H], P.gnd[0]);
    fp(c, [0, H * 0.9, W * 0.6, H * 0.84, W, H * 0.9, W, H, 0, H], P.gnd[1]);
  }
  // ---- card portrait (offscreen canvas cache)
  const _port = new Map();
  let FG3 = null;
  // Card art as a canvas, cached. Uses the 3D model when WebGL is there.
  function portrait(id, size, teamIdx) {
    const key = id + '|' + size + '|' + (teamIdx || 0);
    if (_port.has(key)) return _port.get(key);
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = Math.round(size * 1.2);
    const c = cv.getContext('2d'),
      W = cv.width,
      H = cv.height;
    const d = CARDS[id] || UNITS[id];
    // backdrop
    lowpolyBG(
      c,
      W,
      H,
      d.type === 'spell' ? 'spell' : d.type === 'building' ? 'building' : 'troop',
      id.length * 7 + id.charCodeAt(0),
    );
    if (FG3) {
      try {
        const im = FG3(id, size, teamIdx || 0);
        if (im) {
          c.drawImage(im, 0, 0, W, H);
          _port.set(key, cv);
          return cv;
        }
      } catch (e) {
        console.warn(e);
      }
    }
    const st = {
      team: TEAMS[teamIdx || 0],
      t: 1.3,
      w: 0,
      mv: 0,
      q: 0,
      rec: 1,
      back: false,
      seed: 1,
      flash: 0,
      frz: 0,
      aim: -0.4,
    };
    c.save();
    if (d.type === 'spell') {
      c.translate(W / 2, H * 0.5);
      spellIcon(c, id, W * 0.8);
    } else {
      const big =
        {
          giant: 0.42,
          colossus: 0.44,
          lancer: 0.36,
          boar: 0.4,
          skybomber: 0.42,
          whelp: 0.6,
          bats: 0.8,
          cannon: 0.6,
          tomb: 0.55,
          goblins: 0.6,
          bonehorde: 0.6,
          bomber: 0.58,
          archers: 0.56,
        }[id] || 0.52;
      const k = W * big;
      c.translate(W * (id === 'lancer' || id === 'boar' ? 0.4 : 0.5), H * (d.air ? 0.72 : 0.9));
      c.scale(k, k);
      if (d.air) {
        c.save();
        c.globalAlpha = 0.25;
        E(c, 0, 0.25, 0.35, 0.1, '#000', false);
        c.restore();
      } else {
        c.save();
        c.globalAlpha = 0.3;
        E(c, 0, 0, 0.45, 0.13, '#000', false);
        c.restore();
      }
      if (id === 'bonehorde' || id === 'goblins' || id === 'archers') {
        c.save();
        c.translate(-0.45, -0.05);
        c.scale(0.8, 0.8);
        unit(c, id, Object.assign({}, st, { seed: 2 }));
        c.restore();
        c.save();
        c.translate(0.45, -0.05);
        c.scale(0.8, 0.8);
        unit(c, id, Object.assign({}, st, { seed: 3 }));
        c.restore();
      }
      if (id === 'bats') {
        c.save();
        c.translate(-0.4, -0.5);
        c.scale(0.7, 0.7);
        unit(c, id, Object.assign({}, st, { t: 2 }));
        c.restore();
      }
      unit(c, id, st);
    }
    c.restore();
    _port.set(key, cv);
    return cv;
  }

  // ---- opponent / player avatar
  function avatar(av, size, teamIdx) {
    if (api.avatar3d) {
      try {
        return api.avatar3d(av, size, teamIdx);
      } catch (e) {
        console.warn(e);
      }
    }
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const c = cv.getContext('2d');
    const T = TEAMS[teamIdx === undefined ? 1 : teamIdx];
    if (av.kind === 'crow' || av.kind === 'hollow') {
      lowpolyBG(c, size, size, av.kind === 'crow' ? 'building' : 'spell', 3);
      c.save();
      c.translate(size / 2, size * 0.55);
      c.scale(size / 2.4, size / 2.4);
      if (av.kind === 'crow') {
        fp(c, [-0.45, -0.5, 0.45, -0.5, 0.5, 0.3, -0.5, 0.3], '#2a2733');
        fp(c, [-0.08, -0.05, 0.08, -0.05, 0, 0.35], '#f2c14e');
        fp(c, [-0.32, -0.22, -0.12, -0.22, -0.12, -0.06, -0.32, -0.06], '#fff');
        fp(c, [0.12, -0.22, 0.32, -0.22, 0.32, -0.06, 0.12, -0.06], '#fff');
        fp(c, [-0.5, 0.3, 0.5, 0.3, 0.6, 0.9, -0.6, 0.9], '#2e8c88');
      } else {
        fp(c, [-0.45, -0.55, 0.45, -0.55, 0.45, 0.3, -0.45, 0.3], '#2a2238');
        fp(c, [-0.32, -0.15, 0.32, -0.15, 0.32, -0.05, -0.32, -0.05], '#c6a0ff');
        fp(c, [-0.45, -0.55, -0.3, -0.85, -0.15, -0.55, 0, -0.95, 0.15, -0.55, 0.3, -0.85, 0.45, -0.55], '#3a3354');
        fp(c, [-0.6, 0.3, 0.6, 0.3, 0.7, 0.9, -0.7, 0.9], '#16122a');
      }
      c.restore();
      return cv;
    }
    const g = c.createRadialGradient(size / 2, size * 0.35, 4, size / 2, size / 2, size * 0.7);
    g.addColorStop(0, shade(av.coat, 0.4));
    g.addColorStop(1, shade(av.coat, -0.45));
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    c.save();
    c.translate(size / 2, size * 1.02);
    const k = size * 0.95;
    c.scale(k, k);
    LW = 0.025;
    const o = {
      team: T,
      skin: av.skin,
      hair: av.hair,
      top: av.coat,
      beard: av.beard ? (av.hair === '#222' ? '#3a2a1a' : av.hair) : null,
      headR: 0.22,
      scale: 1,
    };
    // shoulders
    E(c, 0, -0.32, 0.42, 0.3, av.coat);
    FR(c, -0.08, -0.6, 0.16, 0.12, 0.04, '#ffd34d', false);
    const hy = -0.78;
    if (av.helm === 'goblin') {
      poly(c, [-0.16, hy, -0.5, hy - 0.16, -0.18, hy + 0.08], av.skin);
      poly(c, [0.16, hy, 0.5, hy - 0.16, 0.18, hy + 0.08], av.skin);
    }
    Cc(c, 0, hy, 0.22, av.skin);
    const st = { t: 0, back: false, seed: 0, mv: 0 };
    // eyes by mood
    const ey = hy - 0.01;
    const eyeCol = av.eyes === 'hollow' ? '#1a1020' : av.eyes === 'fire' ? '#ff7a20' : av.eyes === 'cold' ? '#5fb8ff' : '#2a1a12';
    if (av.eyes === 'hollow') {
      E(c, -0.08, ey, 0.055, 0.06, '#1a1020', false);
      E(c, 0.08, ey, 0.055, 0.06, '#1a1020', false);
      Cc(c, -0.08, ey, 0.02, T.glow, false);
      Cc(c, 0.08, ey, 0.02, T.glow, false);
    } else {
      E(c, -0.08, ey, 0.045, 0.05, '#fff', false);
      E(c, 0.08, ey, 0.045, 0.05, '#fff', false);
      Cc(c, -0.075, ey + 0.005, 0.025, eyeCol, false);
      Cc(c, 0.085, ey + 0.005, 0.025, eyeCol, false);
      if (av.eyes === 'angry' || av.eyes === 'sly' || av.eyes === 'fire') {
        Ln(c, -0.14, ey - 0.08, -0.03, ey - 0.05, 0.025, '#2a1a12', false);
        Ln(c, 0.14, ey - 0.08, 0.03, ey - 0.05, 0.025, '#2a1a12', false);
      }
      if (av.eyes === 'happy' || av.eyes === 'wide') {
        c.beginPath();
        c.arc(0, hy + 0.08, 0.07, 0.2, Math.PI - 0.2);
        c.lineWidth = 0.022;
        c.strokeStyle = '#3a1a12';
        c.stroke();
      } else {
        Ln(c, -0.05, hy + 0.11, 0.05, hy + 0.11, 0.02, '#3a1a12', false);
      }
    }
    if (av.helm === 'skull') {
      for (let i = -2; i <= 2; i++) Ln(c, i * 0.03, hy + 0.1, i * 0.03, hy + 0.15, 0.012, '#8a8070', false);
    }
    if (av.beard)
      poly(c, [-0.18, hy + 0.04, 0.18, hy + 0.04, 0.12, hy + 0.32, 0, hy + 0.4, -0.12, hy + 0.32], o.beard || av.hair);
    // headgear
    const H = av.helm;
    const cap = col => {
      c.beginPath();
      c.arc(0, hy - 0.01, 0.235, Math.PI * 0.95, Math.PI * 2.05);
      c.closePath();
      c.fillStyle = col;
      c.fill();
      c.lineWidth = LW;
      c.strokeStyle = OUT;
      c.stroke();
    };
    if (H === 'squire') {
      cap(av.hair);
      E(c, 0, hy - 0.2, 0.26, 0.06, '#7fa8c9');
    } else if (H === 'goblin') {
      cap(T.main);
    } else if (H === 'skull') {
      poly(c, [-0.3, hy - 0.06, 0.3, hy - 0.06, 0.05, hy - 0.5, 0.12, hy - 0.3], '#4b3a5c');
    } else if (H === 'feather') {
      E(c, 0, hy - 0.17, 0.34, 0.07, '#3b2a4a');
      c.beginPath();
      c.arc(0, hy - 0.18, 0.2, Math.PI, TAU);
      c.fillStyle = '#3b2a4a';
      c.fill();
      poly(c, [0.05, hy - 0.25, 0.32, hy - 0.55, 0.15, hy - 0.25], '#ff9a5c');
    } else if (H === 'tiara') {
      cap(av.hair);
      poly(
        c,
        [-0.14, hy - 0.2, -0.1, hy - 0.32, -0.04, hy - 0.22, 0, hy - 0.36, 0.04, hy - 0.22, 0.1, hy - 0.32, 0.14, hy - 0.2],
        '#bfe9ff',
      );
    } else if (H === 'horned') {
      c.beginPath();
      c.arc(0, hy, 0.25, Math.PI, TAU);
      c.closePath();
      c.fillStyle = '#6c7586';
      c.fill();
      c.stroke();
      for (const s of [-1, 1]) poly(c, [s * 0.18, hy - 0.12, s * 0.42, hy - 0.4, s * 0.24, hy - 0.04], '#e9e2cf');
    } else if (H === 'ice') {
      cap(av.hair);
      for (let i = -2; i <= 2; i++)
        poly(c, [i * 0.08 - 0.04, hy - 0.18, i * 0.08, hy - 0.36 + Math.abs(i) * 0.06, i * 0.08 + 0.04, hy - 0.18], '#d8f3ff');
    } else if (H === 'flame') {
      for (let i = -2; i <= 2; i++)
        poly(
          c,
          [i * 0.09 - 0.07, hy - 0.12, i * 0.09 + 0.02, hy - 0.46 + Math.abs(i) * 0.08, i * 0.09 + 0.07, hy - 0.12],
          i % 2 ? '#ffd04a' : '#ff7b2e',
        );
      cap('#5a2a1a');
    } else if (H === 'crown') {
      cap(av.hair);
      poly(
        c,
        [-0.2, hy - 0.15, -0.24, hy - 0.42, -0.11, hy - 0.28, 0, hy - 0.48, 0.11, hy - 0.28, 0.24, hy - 0.42, 0.2, hy - 0.15],
        '#ffd34d',
      );
      Cc(c, 0, hy - 0.4, 0.035, '#ff4d6d', false);
    } else if (H === 'none') {
      cap(av.hair);
    }
    c.restore();
    return cv;
  }

  const api = {
    lowpolyBG,
    usePortrait3d(fn) {
      FG3 = fn;
      _port.clear();
    },
    avatar3d: null,
    setOutline,
    TEAMS,
    unit,
    princessTower,
    kingTower,
    portrait,
    avatar,
    spellIcon,
    shade,
    E,
    Cc,
    FR,
    Ln,
    poly,
    RR,
    setTint,
    look,
    humanoid,
  };
  return api;
})();
