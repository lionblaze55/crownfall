'use strict';
// Every 3D model, built from G3's simple meshes: units, towers, scenery, projectiles, card portraits and
// character portraits.
//
// A model function draws at the current matrix with its feet at the origin, facing +Z.
// `st` is the animation state the renderer passes in:
//   t seconds, w walk phase, mv how fast it's moving (0..1), q attack wind-up (0..1),
//   rec recovery since the last hit (0..1), seed the entity id, so units don't animate in unison.
// `Tm` is the team's colours. P(mesh, colour, x, y, z, sx, sy, sz) stamps a part (sizes are half-extents).
const A3 = (() => {
  let AUTO = true;
  const MBC = {};
  // Stamps a part, picking a material from its colour.
  const P = (...a) => {
      if (AUTO) G3.mat(MBC[a[1]] || 'plain');
      G3.part(...a);
    },
    pu = () => G3.push(),
    po = () => G3.pop(),
    T = (x, y, z) => G3.tr(x, y, z),
    S = (x, y, z) => G3.sc(x, y, z);
  const RX = a => G3.rx(a),
    RY = a => G3.ry(a),
    RZ = a => G3.rz(a);
  const TAU = Math.PI * 2;
  // Blending and easing curves.
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const eIn = t => t * t * t,
    eOut = t => 1 - Math.pow(1 - t, 3);
  const TEAMS = [
    { main: '#2f7dff', dark: '#1a47b8', light: '#8fc8ff', glow: '#7fdcff' },
    { main: '#ff3b3b', dark: '#b3192a', light: '#ffa595', glow: '#ff9a5c' },
  ];
  const BONE = '#f2ecdc',
    GOLD = '#ffc933',
    STEEL = '#c9d3dc',
    WOOD = '#9a6435',
    DWOOD = '#6b4423',
    STONE = '#c4beb1';
  for (const [m, list] of Object.entries({
    wood: [
      DWOOD,
      WOOD,
      '#8b5a2b',
      '#6b3e1f',
      '#7a4b25',
      '#a87542',
      '#7a5228',
      '#6b4a2a',
      '#5a3a1e',
      '#a8743e',
      '#9a6a3a',
      '#f1e2b0',
      '#d8c08a',
      '#4a3424',
      '#5a3a24',
    ],
    gold: [GOLD, '#d9b36a'],
    bone: [BONE, '#e6dfcc', '#efe9da', '#f6edd0', '#fbf5e4', '#f4ecd8', '#efe6cc', '#efe7d2'],
    metal: [
      STEEL,
      '#e9eff5',
      '#dfe6ea',
      '#d4dbe1',
      '#8b9097',
      '#3d3f46',
      '#2e3036',
      '#cfd6dc',
      '#e8eef4',
      '#dde3e8',
      '#c3cbd2',
      '#9aa2a9',
      '#7f8a94',
      '#98a4ae',
      '#6c7680',
      '#2f3238',
      '#2a2c31',
      '#4a4d52',
    ],
    stone: [
      STONE,
      '#9e988b',
      '#cfc9bb',
      '#b5afa2',
      '#d0cabd',
      '#dcd6c9',
      '#d9d3c6',
      '#aaa597',
      '#a9a396',
      '#c4beb1',
      '#a39d90',
      '#8f897d',
      '#6f6656',
      '#e2ddd0',
    ],
    fur: ['#f4efe6', '#f1ece2', '#8a5b3b', '#3a2616', '#6a4228', '#e8c35a', '#4a3a30'],
    leaf: ['#3f9a3a', '#52b448', '#2f7a52', '#3a8a5e', '#5fa84e'],
    rock: ['#8d877c', '#a39d92'],
    leather: ['#6cc957', '#5ab34a', '#88dc72', '#5d3a76', '#4a2d5e', '#3a2148', '#f3e49a'],
  }))
    for (const c of list) MBC[c] = m;

  // ---------- poses (arm angle a from straight down, + = forward; weapon angle b likewise)
  const POSE = {
    sword: { ai: 0.45, bi: 2.7, ar: 3.2, br: 4.3, as: 1.35, bs: 1.25 },
    great: { ai: 0.3, bi: 2.85, ar: 3.3, br: 4.5, as: 1.2, bs: 1.1 },
    small: { ai: 0.5, bi: 2.5, ar: 2.9, br: 4.0, as: 1.5, bs: 1.35 },
    dagger: { ai: 0.5, bi: 1.6, ar: -0.8, br: 0.9, as: 1.75, bs: 1.7 },
    fists: { ai: 0.15, bi: 0.15, ar: -1.2, br: -1.2, as: 1.8, bs: 1.8 },
    axe: { ai: 0.5, bi: 2.6, ar: 1.5, br: 1.6, as: 1.5, bs: 1.6 },
    hammer: { ai: 0.6, bi: 2.6, ar: 3.2, br: 4.2, as: 1.3, bs: 1.1 },
    club: { ai: 0.35, bi: 2.95, ar: 3.3, br: 4.4, as: 1.2, bs: 1.0 },
    scythe: { ai: 0.7, bi: 3.0, ar: 2.9, br: 4.1, as: 1.4, bs: 1.5 },
    lance: { ai: 1.35, bi: 1.5, ar: 1.1, br: 1.45, as: 1.6, bs: 1.55 },
    bow: { ai: 1.45, bi: 1.45, ar: 1.5, br: 1.5, as: 1.5, bs: 1.5 },
    musket: { ai: 1.5, bi: 1.55, ar: 1.5, br: 1.55, as: 1.5, bs: 1.55 },
    staff: { ai: 0.6, bi: 0.6, ar: 2.8, br: 2.8, as: 1.6, bs: 1.6 },
    bomb: { ai: 0.7, bi: 0.7, ar: -1.0, br: -1.0, as: 2.5, bs: 2.5 },
    spear: { ai: 0.9, bi: 1.6, ar: -0.9, br: 0.2, as: 2.2, bs: 2.0 },
    hexstaff: { ai: 0.6, bi: 0.6, ar: 2.8, br: 2.8, as: 1.6, bs: 1.6 },
    ram: { ai: 1.2, bi: 1.2, ar: 1.2, br: 1.2, as: 1.2, bs: 1.2 },
  };
  // Arm and weapon angles at this point of the attack. POSE has one entry per weapon style.
  function pose(kind, st) {
    const Q = POSE[kind] || POSE.sword;
    let a,
      b,
      trail = 0,
      fa = 0,
      fb = 0,
      swing = 0;
    if (st.q > 0) {
      if (st.q < 0.72) {
        const e = ease(st.q / 0.72);
        a = lerp(Q.ai, Q.ar, e);
        b = lerp(Q.bi, Q.br, e);
      } else {
        const e = eIn((st.q - 0.72) / 0.28);
        a = lerp(Q.ar, Q.as, e);
        b = lerp(Q.br, Q.bs, e);
        trail = e;
        fa = Q.ar;
        fb = Q.br;
        swing = e;
      }
    } else if (st.rec < 1) {
      const e = eOut(Math.min(1, st.rec * 1.15));
      a = lerp(Q.as, Q.ai, e);
      b = lerp(Q.bs, Q.bi, e);
      if (st.rec < 0.3) {
        trail = 1 - st.rec / 0.3;
        fa = Q.ar;
        fb = Q.br;
      }
      swing = st.rec < 0.25 ? 1 : 0;
    } else {
      const sw = st.mv > 0.1 ? Math.sin(st.w) * 0.35 : Math.sin(st.t * 2.1 + st.seed) * 0.06;
      a = Q.ai + sw;
      b = Q.bi + sw * 0.4;
    }
    return { a, b, trail, fa, fb, swing };
  }

  // ---------- weapons (drawn in hand frame; weapon points along local -Y)
  function weapon(kind, o, st, ghost) {
    const g = ghost > 0,
      A = g ? ghost : undefined,
      C = c => (g ? '#ffffff' : c),
      E = g ? 0.9 : undefined,
      OL = g ? 0 : undefined;
    switch (kind) {
      case 'sword':
      case 'small':
      case 'great': {
        const L = kind === 'great' ? 0.95 : kind === 'small' ? 0.42 : 0.62,
          Wd = kind === 'great' ? 0.1 : kind === 'small' ? 0.045 : 0.065;
        if (!g) {
          P('cyl', DWOOD, 0, 0.05, 0, 0.028, 0.07, 0.028);
          P('sph', GOLD, 0, 0.13, 0, 0.04, 0.04, 0.04);
          P('box', GOLD, 0, -0.02, 0, 0.035, 0.03, Wd * 1.9);
        }
        P('box', C(o.blade || '#e9eff5'), 0, -0.04 - L / 2, 0, 0.018, L / 2, Wd, A, E, OL);
        P('cone', C(o.blade || '#e9eff5'), 0, -0.04 - L - 0.04, 0, 0.018, -0.05, Wd * 0.98, A, E, OL);
        if (o.glowBlade && !g) {
          P('box', o.glowBlade, 0, -0.04 - L / 2, 0, 0.03, L / 2 + 0.02, Wd * 1.35, 0.35, 1, 0);
        }
        break;
      }
      case 'dagger':
        if (!g) P('cyl', DWOOD, 0, 0.03, 0, 0.025, 0.05, 0.025);
        P('box', C('#dfe6ea'), 0, -0.17, 0, 0.015, 0.16, 0.04, A, E, OL);
        break;
      case 'fists':
        break;
      case 'axe':
        if (!g) P('cyl', WOOD, 0, -0.25, 0, 0.032, 0.36, 0.032);
        pu();
        T(0, -0.55, 0.16);
        RX(Math.PI / 2);
        P('cyl', C('#dde3e8'), 0, 0, 0, 0.2, 0.025, 0.2, A, E, OL);
        po();
        P('box', C('#9aa2a9'), 0, -0.55, 0.02, 0.03, 0.12, 0.06, A, E, OL);
        pu();
        T(0, -0.55, -0.1);
        RX(Math.PI / 2);
        P('cyl', C('#c3cbd2'), 0, 0, 0, 0.11, 0.022, 0.11, A, E, OL);
        po();
        break;
      case 'hammer':
        if (!g) P('cyl', WOOD, 0, -0.22, 0, 0.03, 0.3, 0.03);
        pu();
        T(0, -0.52, 0);
        RX(Math.PI / 2);
        P('cyl', C('#8b9097'), 0, 0, 0, 0.11, 0.17, 0.11, A, E, OL);
        po();
        break;
      case 'lance': {
        const th = st.thrust || 0;
        pu();
        T(0, -th, 0);
        if (!g) {
          P('cyl', o.lanceCol || '#f1e2b0', 0, -0.2, 0, 0.04, 0.45, 0.04);
          P('cone', o.team.main, 0, 0.05, 0, 0.1, -0.12, 0.1);
        }
        P('cone', C('#e8eef4'), 0, -1.15, 0, 0.065, -0.5, 0.065, A, E, OL);
        if (!g) {
          pu();
          T(0, -0.55, 0);
          P('box', o.team.main, 0.0, 0, 0.12, 0.01, 0.1, 0.12);
          po();
        }
        po();
        break;
      }
      case 'bow': {
        const pull = st.q > 0 ? ease(Math.min(1, st.q * 1.25)) : 0;
        const vib = st.rec < 0.5 ? Math.sin(st.rec * 60) * (0.5 - st.rec) * 0.06 : 0;
        P('box', DWOOD, 0, -0.04, 0, 0.03, 0.03, 0.06);
        for (const sgn of [1, -1]) {
          pu();
          T(0, -0.04, sgn * 0.1);
          RX(sgn * 0.45);
          P('box', '#8b5a2b', 0, 0, sgn * 0.13, 0.025, 0.025, 0.15);
          po();
        }
        const sy = 0.12 + pull * 0.2 + vib;
        for (const sgn of [1, -1]) {
          pu();
          T(0, (sy + 0.05) / 2 - 0.08, sgn * 0.16);
          RX(-sgn * Math.atan2(0.3, sy + 0.1));
          P('cyl', '#f8f2e2', 0, 0, 0, 0.007, 0.17, 0.007, undefined, 0.5, 0);
          po();
        }
        if (st.q > 0) {
          P('cyl', '#d8c08a', 0, sy - 0.32, 0, 0.012, 0.3, 0.012);
          P('cone', '#cfd6dc', 0, sy - 0.66, 0, 0.03, -0.05, 0.03);
          P('box', o.team.main, 0, sy - 0.05, 0, 0.005, 0.04, 0.03);
        }
        break;
      }
      case 'musket':
        P('box', '#6b3e1f', 0, 0.12, 0, 0.04, 0.18, 0.05);
        P('cyl', '#3d3f46', 0, -0.32, 0, 0.026, 0.38, 0.026);
        P('cyl', GOLD, 0, -0.05, 0, 0.034, 0.04, 0.034);
        if (st.rec < 0.18) {
          const wpos = G3.wp(0, -0.78, 0);
          const f = 1 - st.rec / 0.18;
          G3.bill(wpos[0], wpos[1], wpos[2], 0.25 * f + 0.1, '#fff3a0', f, 4, 0, st.t * 7, 1, 1);
        }
        break;
      case 'staff': {
        const r =
          st.q > 0 ? 0.08 + st.q * 0.09 : st.rec < 0.25 ? 0.17 * (1 - st.rec / 0.25) + 0.07 : 0.07 + Math.sin(st.t * 5) * 0.01;
        if (o.staffCol && !g) {
          P('cube', o.staffCol, 0, 0.3, 0, 0.022, 0.42, 0.022);
          P('pyr', o.staffCol, 0, -0.17, 0, 0.06, -0.07, 0.06);
        }
        P(o.orbMesh || 'sph', o.orb || '#fff2b0', 0, -0.06, 0, r, r, r, undefined, 1, 0);
        const wpos = G3.wp(0, -0.06, 0);
        G3.bill(wpos[0], wpos[1], wpos[2], r * 3.2, o.orbGlow || '#ff9a30', 0.7, 0, 0, 0, 1, 1);
        break;
      }
      case 'spear':
        if (true) {
          pu();
          T(0, -0.05, 0);
          RX(Math.PI);
          P('cube', '#a8743e', 0, 0.05, 0, 0.018, 0.34, 0.018);
          P('pyr', '#d9e1ea', 0, 0.44, 0, 0.04, 0.09, 0.025);
          P('cube', o.team.main, 0, -0.2, 0, 0.03, 0.04, 0.005);
          po();
        }
        break;
      case 'hexstaff': {
        if (!g) {
          P('cube', '#3a2a3a', 0, 0.3, 0, 0.022, 0.42, 0.022);
          P('pyr', '#3a2a3a', 0, -0.17, 0, 0.06, -0.07, 0.06);
        }
        const r =
          st.q > 0 ? 0.07 + st.q * 0.07 : st.rec < 0.25 ? 0.14 * (1 - st.rec / 0.25) + 0.06 : 0.06 + Math.sin(st.t * 5) * 0.01;
        pu();
        RY(st.t * 2);
        P('ico', '#c6a0ff', 0, -0.06, 0, r, r, r, undefined, 1, 0);
        po();
        const wpos = G3.wp(0, -0.06, 0);
        G3.bill(wpos[0], wpos[1], wpos[2], r * 3.2, '#9a5cff', 0.6, 0, 0, 0, 1, 1);
        break;
      }
      case 'club':
        if (!g) P('cyl', DWOOD, 0, -0.12, 0, 0.045, 0.2, 0.045);
        P('tbox', C('#6e4d30'), 0, -0.62, 0, 0.17, -0.36, 0.17, A, E, OL);
        if (!g) {
          for (const y of [-0.55, -0.8]) P('cube', '#8b9097', 0, y, 0, 0.165, 0.03, 0.165);
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * TAU,
              y = i % 2 ? -0.68 : -0.9;
            pu();
            T(Math.cos(a) * 0.15, y, Math.sin(a) * 0.15);
            RY(-a);
            RZ(-Math.PI / 2);
            P('pyr', '#e8e0cc', 0, 0.07, 0, 0.035, 0.09, 0.035);
            po();
          }
        }
        break;
      case 'scythe':
        if (!g) P('cube', '#3a2a3a', 0, -0.1, 0, 0.022, 0.62, 0.022);
        for (let i = 0; i < 4; i++) {
          pu();
          T(0, -0.68 + i * i * 0.022, 0.08 + i * 0.13);
          RX(0.1 + i * 0.17);
          P('cube', C('#d6cfe6'), 0, 0, 0, 0.014, 0.07 - i * 0.014, 0.08, A, E, OL);
          po();
        }
        break;
      case 'bomb':
        if (st.q > 0 || st.rec > 0.55) {
          P('sph', '#2f3238', 0, -0.08, 0, 0.13, 0.13, 0.13);
          P('cyl', '#c9a66b', 0, 0.06, 0, 0.012, 0.04, 0.012);
          const wpos = G3.wp(0, 0.11, 0);
          G3.bill(wpos[0], wpos[1], wpos[2], 0.07 + Math.random() * 0.05, '#ffd04a', 1, 4, 0, st.t * 9, 1, 1);
        }
        break;
    }
  }

  // ---------- blocky low-poly humanoid (Polytopia-style). Feet at origin, faces +Z, ~1.3 tall
  const M = n => G3.mat(n);
  // A person: legs, body, cape, arms, weapon and head, animated from st. `o` is a look from look().
  function humanoid(o, st) {
    const prevAuto = AUTO;
    AUTO = false;
    const Tm = o.team,
      s = o.scale || 1,
      tw = o.torsoW || 1,
      th = o.torsoH || 1,
      aw = o.armW || 1;
    pu();
    S(s, s, s);
    const mv = st.mv,
      w = st.w,
      sw = Math.sin(w);
    const bob = mv > 0.1 ? Math.abs(sw) * 0.06 : Math.sin(st.t * 2.4 + st.seed) * 0.012;
    const breath = 1 + Math.sin(st.t * 2.4 + st.seed) * 0.02;
    const clothMat = o.clothMat || 'cloth';
    // legs: square trousers + chunky boots
    for (const side of [-1, 1]) {
      pu();
      T(side * 0.115 * (o.legW || 1), 0.36, 0);
      RX(mv > 0.1 ? side * sw * 0.75 : 0);
      if (o.skel) {
        M('bone');
        P('cube', BONE, 0, -0.16, 0, 0.03, 0.16, 0.03);
        P('box', BONE, 0, -0.33, 0.04, 0.06, 0.035, 0.085);
      } else {
        M('cloth');
        const lw = o.legW || 1;
        P('tbox', o.pants || '#5a4636', 0, -0.13, 0, 0.075 * lw, 0.14, 0.08 * lw);
        M('leather');
        P('box', o.boot || '#3a2a20', 0, -0.3, 0.035, 0.092 * lw, 0.07, 0.13 * lw);
        P('cube', shade(o.boot || '#3a2a20', -0.35), 0, -0.355, 0.035, 0.095 * lw, 0.018, 0.135 * lw);
        if (o.bootCuff) P('cube', o.bootCuff, 0, -0.235, 0.02, 0.098, 0.03, 0.098);
      }
      po();
    }
    T(0, bob, 0);
    const Q = pose(o.weapon, st);
    const lean = (Q.swing ? 0.18 * Q.swing : 0) + (st.chg ? 0.25 : 0) + (mv > 0.1 ? 0.06 : 0);
    pu();
    T(0, 0.4, 0);
    RX(lean);
    T(0, -0.4, 0);
    const spin = o.weapon === 'axe' && st.q > 0.72 ? eIn((st.q - 0.72) / 0.28) * TAU : 0;
    if (spin) RY(spin);
    if (o.cape) {
      M('cloth');
      pu();
      T(0, 0.84 * th, -0.19);
      RX(0.12 + (mv > 0.1 ? Math.abs(sw) * 0.3 : Math.sin(st.t * 2) * 0.05));
      P('ibox', o.cape, 0, -0.33, -0.02, 0.24 * tw, 0.34, 0.025);
      po();
    }
    if (o.skel) {
      M('bone');
      P('cube', BONE, 0, 0.6, 0, 0.03, 0.2, 0.03);
      for (let i = 0; i < 3; i++) P('cube', BONE, 0, 0.74 - i * 0.09, 0.02, 0.13 - i * 0.018, 0.022, 0.08);
      P('box', BONE, 0, 0.4, 0, 0.11, 0.045, 0.07);
      if (o.rag) {
        M('cloth');
        pu();
        T(0, 0.75, 0.03);
        RZ(0.3);
        P('cube', Tm.main, 0, 0, 0, 0.17, 0.045, 0.1);
        po();
      }
    } else if (o.robe) {
      M(clothMat);
      P('tbox', o.robe, 0, 0.47 * th, 0, 0.32 * tw, 0.45 * th, 0.26);
      P('cube', shade(o.robe, -0.18), 0, 0.47 * th, 0, 0.322 * tw, 0.45 * th, 0.12);
      M('gold');
      P('cube', o.robeTrim || Tm.light, 0, 0.47 * th, 0.24, 0.05, 0.4 * th, 0.03);
      P('tbox', o.robeTrim || Tm.light, 0, 0.06, 0, 0.33 * tw, 0.04, 0.265);
      M('leather');
      P('cube', o.belt || '#5a3a1e', 0, 0.6 * th, 0, 0.255 * tw, 0.035, 0.215);
      M('cloth');
      P('tbox', shade(o.robe, 0.12), 0, 0.84 * th, 0, 0.26 * tw, 0.07, 0.21);
    } else {
      M(o.armor ? 'cloth' : clothMat);
      const top = o.top || Tm.main;
      P('tbox', top, 0, 0.6 * th, 0, 0.27 * tw * breath, 0.27 * th, 0.2 * breath);
      P('tbox', o.skirt || shade(top, -0.12), 0, 0.33 * th, 0, 0.29 * tw, 0.1, 0.22);
      P('cube', o.trim || Tm.light, 0, 0.235 * th, 0, 0.292 * tw, 0.022, 0.222);
      if (o.armor) {
        M('metal');
        P('tbox', o.armor, 0, 0.66 * th, 0.03, 0.23 * tw, 0.2 * th, 0.18);
        for (const sd of [-1, 1]) {
          P('box', o.armor, sd * 0.27 * tw, 0.79 * th, 0, 0.11, 0.06, 0.12);
          P('cube', GOLD, sd * 0.27 * tw, 0.735 * th, 0, 0.112, 0.014, 0.122);
        }
      }
      if (o.belly) {
        M('skin');
        P('ico', o.belly, 0, 0.56, 0.12, 0.3 * tw, 0.22, 0.2);
        for (const sd of [-1, 1]) P('box', o.skin, sd * 0.27 * tw, 0.8, -0.02, 0.17, 0.12, 0.17);
      }
      if (o.strap) {
        M('leather');
        pu();
        T(0, 0.62 * th, 0.205);
        RZ(0.7);
        P('cube', o.strap, 0, 0, 0, 0.045, 0.28, 0.02);
        po();
      }
      if (o.tabard) {
        M('banner');
        P('cube', Tm.main, 0, 0.5 * th, 0.215, 0.12 * tw, 0.2, 0.02);
        P('pyr', Tm.main, 0, 0.28 * th, 0.215, 0.12 * tw, -0.05, 0.02);
      }
      M('leather');
      P('cube', o.belt || '#5a3a1e', 0, 0.45 * th, 0, 0.255 * tw, 0.035, 0.19);
      if (!o.noBuckle) {
        M('gold');
        P('cube', GOLD, 0, 0.45 * th, 0.19, 0.045, 0.04, 0.015);
      }
      if (o.pouch) {
        M('leather');
        P('box', '#7a5230', -0.21 * tw, 0.4 * th, 0.12, 0.055, 0.06, 0.04);
      }
      M('cloth');
      P('cube', o.collar || shade(top, -0.25), 0, 0.875 * th, 0, 0.13, 0.03, 0.12);
    }
    if (o.quiver) {
      M('leather');
      pu();
      T(0.1, 0.62 * th, -0.24);
      RZ(-0.35);
      P('tbox', '#7a5028', 0, 0, 0, 0.07, 0.2, 0.06);
      P('cube', '#5a3a1e', 0, -0.05, 0.065, 0.072, 0.02, 0.005);
      for (let i = -1; i <= 1; i++) {
        P('cube', '#c9915a', i * 0.03, 0.26, 0, 0.008, 0.08, 0.008);
        P('pyr', o.quiver === true ? Tm.light : o.quiver, i * 0.03, 0.33, 0, 0.022, 0.05, 0.008);
      }
      po();
    }
    if (o.bandolier) {
      M('leather');
      pu();
      T(0, 0.62 * th, 0.205);
      RZ(-0.7);
      P('cube', '#4a3020', 0, 0, 0, 0.04, 0.3, 0.02);
      for (let i = -2; i <= 2; i++) P('cube', GOLD, 0, i * 0.09, 0.02, 0.028, 0.02, 0.012);
      po();
    }
    const hy = 1.05 * th + (o.headUp || 0);
    head(o, st, hy);
    const bA = mv > 0.1 ? -sw * 0.45 : 0.12 + Math.sin(st.t * 2.1 + st.seed + 1) * 0.04;
    const arm = () => {
      if (o.skel) {
        M('bone');
        P('cube', BONE, 0, -0.14, 0, 0.024, 0.14, 0.024);
        P('cube', BONE, 0, -0.29, 0, 0.04, 0.04, 0.04);
        return;
      }
      M(o.armor && !o.sleeve ? 'metal' : 'cloth');
      P('cube', o.sleeve || o.armor || Tm.main, 0, -0.08, 0, 0.06 * aw, 0.1, 0.06 * aw);
      M(o.forearm ? 'metal' : 'skin');
      P('cube', o.forearm || o.skin, 0, -0.21, 0.015, 0.05 * aw, 0.07, 0.05 * aw);
      if (o.cuff !== false) {
        M(o.armor ? 'metal' : 'leather');
        P('cube', o.cuffCol || o.armor || '#6b4a2a', 0, -0.165, 0.015, 0.058 * aw, 0.022, 0.058 * aw);
      }
      const f = o.fist || 1;
      M(o.glove ? 'leather' : 'skin');
      P('box', o.glove || o.skin, 0, -0.3, 0.04, 0.065 * aw * f, 0.065 * aw * f, 0.065 * aw * f);
    };
    pu();
    T(-0.3 * tw, 0.78 * th, 0);
    RX(-bA);
    RZ(-0.12);
    arm();
    if (o.offStaff) {
      M('wood');
      P('cube', DWOOD, 0, -0.3, 0.05, 0.025, 0.55, 0.025);
    }
    // a tall shield, until it breaks
    if (o.shield && st.shield !== false) {
      pu();
      RX(bA);
      T(0.1, -0.14, 0.2);
      RY(0.25);
      if (o.shield === 'slab') {
        M('plain');
        T(0.12, -0.16, 0.08);
        RY(-0.2);
        S(1.35, 1.35, 1.35);
        P('cube', '#2b2537', 0, 0, 0, 0.17, 0.29, 0.04);
        P('pyr', '#2b2537', 0, 0.36, 0, 0.17, 0.08, 0.04);
        P('pyr', '#2b2537', 0, -0.37, 0, 0.17, -0.09, 0.04);
        P('wedge', '#6a5f85', 0.05, 0.1, 0.042, 0.07, 0.17, 0.012);
        for (const [x, y, a] of [
          [-0.05, -0.1, 0.5],
          [0.04, -0.2, -0.6],
          [-0.08, 0.16, -0.3],
        ]) {
          pu();
          T(x, y, 0.045);
          RZ(a);
          P('cube', '#ff7a2a', 0, 0, 0, 0.012, 0.09, 0.004, undefined, 1, 0);
          po();
        }
        P('cube', Tm.main, 0, 0.02, 0.05, 0.055, 0.055, 0.012);
        po();
      } else {
        M('wood');
        P('cube', Tm.main, 0, 0, 0, 0.17, 0.27, 0.022);
        P('pyr', Tm.main, 0, -0.33, 0, 0.17, -0.07, 0.022);
        M('metal');
        P('cube', STEEL, 0, 0.25, 0.004, 0.18, 0.025, 0.026);
        P('cube', STEEL, 0, 0, 0.006, 0.03, 0.27, 0.024);
        M('gold');
        P('ico', GOLD, 0, 0.02, 0.03, 0.055, 0.055, 0.03);
        po();
      }
    }
    po();
    const drawArm = (a, b, ghost) => {
      pu();
      T(0.3 * tw, 0.78 * th, 0);
      RZ(0.12);
      RX(-a);
      if (!ghost) arm();
      else if (o.weapon === 'fists') {
        const f = o.fist || 1;
        M('plain');
        P('cube', '#ffffff', 0, -0.3, 0.05, 0.07 * aw * f, 0.07 * aw * f, 0.07 * aw * f, ghost, 0.9, 0);
      }
      pu();
      T(0, -0.3, 0.05);
      RX(-(b - a));
      AUTO = true;
      weapon(o.weapon, o, st, ghost);
      AUTO = false;
      po();
      po();
    };
    drawArm(Q.a, Q.b, 0);
    if (Q.trail > 0.05 && o.weapon !== 'bow' && o.weapon !== 'musket' && o.weapon !== 'staff') {
      for (let k = 1; k <= 3; k++) {
        const f = k * 0.2;
        drawArm(lerp(Q.a, Q.fa, f), lerp(Q.b, Q.fb, f), Q.trail * 0.42 * (1 - k / 4));
      }
    }
    po();
    po();
    AUTO = prevAuto;
  }

  // face sits on the front plane of a cube head (z = fz)
  function face(o, hr, hy) {
    const fz = hr * 0.86,
      sk = shade(o.skin, -0.14);
    M('skin');
    if (!o.noEars) for (const sd of [-1, 1]) P('cube', sk, sd * hr * 0.93, hy - hr * 0.08, 0, hr * 0.07, hr * 0.16, hr * 0.12);
    if (o.nose) {
      pu();
      T(0, hy - hr * 0.18, fz);
      RX(Math.PI / 2);
      P('pyr', sk, 0, hr * 0.28, 0, hr * 0.14, hr * 0.28, hr * 0.1);
      po();
    } else P('cube', sk, 0, hy - hr * 0.16, fz + hr * 0.06, hr * 0.08, hr * 0.1, hr * 0.07);
    M('plain');
    const ec = o.eye || '#241a24',
      ew = o.eyeW || 1;
    for (const sd of [-1, 1]) {
      P('cube', ec, sd * hr * 0.34, hy + hr * 0.04, fz + hr * 0.01, hr * 0.085 * ew, hr * 0.15, hr * 0.03, undefined, 0, 0);
      P(
        'cube',
        '#ffffff',
        sd * hr * 0.34 + hr * 0.03,
        hy + hr * 0.12,
        fz + hr * 0.035,
        hr * 0.03,
        hr * 0.035,
        hr * 0.012,
        undefined,
        1,
        0,
      );
      if (!o.noBrows) {
        pu();
        T(sd * hr * 0.35, hy + hr * (o.angry ? 0.27 : 0.33), fz + hr * 0.03);
        RZ(sd * (o.angry ? 0.38 : -0.08));
        M('hair');
        P('cube', o.brow || shade(o.hair || '#3a2a1a', -0.15), 0, 0, 0, hr * 0.16, hr * 0.04, hr * 0.03, undefined, 0, 0);
        M('plain');
        po();
      }
    }
    if (o.blush)
      for (const sd of [-1, 1])
        P('cube', '#ff8f84', sd * hr * 0.56, hy - hr * 0.2, fz + hr * 0.005, hr * 0.12, hr * 0.06, hr * 0.01, 0.7, 0.25, 0);
    if (o.grin) {
      P('cube', '#4a1612', 0, hy - hr * 0.44, fz + hr * 0.01, hr * 0.3, hr * 0.08, hr * 0.02, undefined, 0, 0);
      for (const sd of [-1, 1])
        P('pyr', '#ffffff', sd * hr * 0.14, hy - hr * 0.42, fz + hr * 0.03, hr * 0.05, -hr * 0.08, hr * 0.01, undefined, 0.3, 0);
    } else if (!o.beard)
      P(
        'cube',
        '#6a2620',
        0,
        hy - hr * 0.42,
        fz + hr * 0.01,
        hr * (o.smile ? 0.14 : 0.09),
        hr * 0.035,
        hr * 0.015,
        undefined,
        0,
        0,
      );
    if (o.mustache) {
      M('hair');
      for (const sd of [-1, 1]) {
        pu();
        T(sd * hr * 0.17, hy - hr * 0.3, fz + hr * 0.05);
        RZ(-sd * 0.35);
        P('box', o.mustCol || o.hair, 0, 0, 0, hr * 0.2, hr * 0.07, hr * 0.06);
        po();
      }
    }
    if (o.beard) {
      M('hair');
      P('ibox', o.beard, 0, hy - hr * 0.62, hr * 0.42, hr * 0.8, hr * 0.42, hr * 0.48);
      pu();
      T(0, hy - hr * 1.12, hr * 0.55);
      P('pyr', o.beard, 0, 0, 0, hr * 0.5, -hr * 0.3, hr * 0.3);
      po();
    }
  }
  // blocky hair: crown slab + back slab + chunky fringe
  function hairCap(o, hr, hy, col, opts) {
    opts = opts || {};
    M(opts.mat || 'hair');
    P('box', col, 0, hy + hr * 0.66, -hr * 0.04, hr * 0.97, hr * 0.28, hr * 0.94);
    P('box', col, 0, hy + hr * 0.1, -hr * 0.62, hr * 0.97, hr * 0.62, hr * 0.36);
    for (const sd of [-1, 1]) P('cube', col, sd * hr * 0.9, hy + hr * 0.22, -hr * 0.1, hr * 0.1, hr * 0.44, hr * 0.7);
    if (!opts.noBangs)
      for (let i = -1; i <= 1; i++) {
        pu();
        T(i * hr * 0.42, hy + hr * 0.5, hr * 0.8);
        RZ(i * 0.2);
        P('pyr', col, 0, 0, 0, hr * 0.24, -hr * 0.24, hr * 0.1);
        po();
      }
  }
  // open-faced helmet shell: crown, two cheeks, back
  function shell(col, hr, hy, k, lowY) {
    const ly = lowY === undefined ? 0.45 : lowY;
    P('box', col, 0, hy + hr * 0.7, -hr * 0.02, hr * 1.04 * k, hr * 0.32, hr * 1.0 * k);
    for (const sd of [-1, 1])
      P(
        'box',
        col,
        sd * hr * 0.98 * k,
        hy + (hr * (0.38 - ly)) / 2 + hr * 0.12,
        -hr * 0.08,
        hr * 0.1,
        (hr * (0.55 + ly)) / 2,
        hr * 0.86,
      );
    P('box', col, 0, hy + hr * 0.12, -hr * 0.92 * k, hr * 1.0 * k, hr * 0.7, hr * 0.12);
  }
  // Head with face, hair and helmet.
  function head(o, st, hy) {
    const Tm = o.team,
      hr = (o.headR || 0.2) * 1.5;
    if (o.skel) {
      M('bone');
      P('box', BONE, 0, hy + hr * 0.06, 0, hr * 0.88, hr * 0.8, hr * 0.84);
      P('box', '#e6dfcc', 0, hy - hr * 0.72, hr * 0.12, hr * 0.6, hr * 0.18, hr * 0.62);
      M('plain');
      for (const sd of [-1, 1]) {
        P('cube', '#2a1d2a', sd * hr * 0.34, hy + 0.01, hr * 0.85, hr * 0.2, hr * 0.2, hr * 0.03, undefined, 0, 0);
        P('cube', Tm.glow, sd * hr * 0.34, hy + 0.01, hr * 0.88, hr * 0.07, hr * 0.07, hr * 0.02, undefined, 1, 0);
      }
      P('pyr', '#3a2a30', 0, hy - hr * 0.3, hr * 0.86, hr * 0.08, -hr * 0.1, hr * 0.02, undefined, 0, 0);
      for (let i = -2; i <= 2; i++)
        P('cube', '#3a2a30', i * hr * 0.12, hy - hr * 0.6, hr * 0.74, hr * 0.02, hr * 0.1, hr * 0.02, undefined, 0, 0);
      if (o.helm === 'skullhat') {
        M('cloth');
        P('pyr', Tm.main, 0, hy + hr * 1.25, -0.02, hr * 0.85, hr * 0.5, hr * 0.85);
        P('cube', Tm.dark, 0, hy + hr * 0.82, -0.02, hr * 0.95, hr * 0.08, hr * 0.95);
      }
      return;
    }
    if (o.ponytail) {
      M('hair');
      const sw = Math.sin(st.t * 3 + st.seed) * 0.12;
      pu();
      T(0, hy + hr * 0.35, -hr * 0.95);
      RX(0.55 + sw);
      P('tbox', o.hair, 0, -0.14, 0, 0.07, 0.16, 0.06);
      P('cube', o.tie || Tm.main, 0, 0.03, 0, 0.06, 0.025, 0.05);
      po();
    }
    if (o.braids) {
      M('hair');
      for (const sd of [-1, 1]) {
        for (let k = 0; k < 3; k++) P('box', o.hair, sd * hr * 0.92, hy - hr * 0.3 - k * 0.09, -0.04, 0.05, 0.05, 0.05);
        M('cloth');
        P('cube', Tm.main, sd * hr * 0.92, hy - hr * 0.3 - 0.3, -0.04, 0.035, 0.025, 0.035);
        M('hair');
      }
    }
    if (o.ears) {
      M('skin');
      for (const sd of [-1, 1]) {
        pu();
        T(sd * hr * 0.9, hy + 0.02, 0);
        RZ(-sd * 1.3);
        P('pyr', o.skin, 0, 0.16, 0, 0.07, 0.22, 0.035);
        po();
      }
    }
    if (o.helm === 'ironclad' || o.helm === 'colossus') {
      M('metal');
      P('box', o.armor, 0, hy + hr * 0.05, 0, hr * 1.02, hr * 1.0, hr * 1.0);
      P('cube', shade(o.armor, -0.22), 0, hy - hr * 0.35, 0, hr * 1.05, hr * 0.06, hr * 1.03);
      M('plain');
      P('cube', '#15171c', 0, hy + hr * 0.02, hr * 0.98, hr * 0.78, hr * 0.13, hr * 0.06, undefined, 0, 0);
      P('cube', Tm.glow, 0, hy + hr * 0.02, hr * 1.04, hr * 0.62, hr * 0.045, 0.01, undefined, 1, 0);
      M('bone');
      for (const sd of [-1, 1]) {
        pu();
        T(sd * hr * 0.86, hy + hr * 0.62, 0);
        RZ(-sd * 0.75);
        P('pyr', o.horn || '#efe7d2', 0, 0.14, 0, 0.06, 0.18, 0.06);
        po();
      }
      M('metal');
      P('cube', shade(o.armor, 0.2), 0, hy + hr * 1.1, 0, 0.03, hr * 0.14, hr * 0.85);
      return;
    }
    M('skin');
    P('box', o.skin, 0, hy, 0, hr * 0.92, hr * 0.88, hr * 0.86);
    face(o, hr, hy);
    const H = o.helm;
    if (H === 'knight') {
      M('metal');
      const col = o.armor || STEEL;
      shell(col, hr, hy, 1.06, 0.2);
      P('cube', shade(col, -0.2), 0, hy + hr * 0.38, hr * 0.02, hr * 1.12, hr * 0.06, hr * 1.06);
      P('cube', shade(col, -0.2), 0, hy + hr * 0.05, hr * 0.92, hr * 0.06, hr * 0.32, hr * 0.06);
      const pf = Math.sin(st.t * 3 + st.seed) * 0.08 + (st.mv > 0.1 ? Math.sin(st.w) * 0.1 : 0);
      M('fur');
      pu();
      T(0, hy + hr * 1.0, -0.02);
      RX(-0.25 + pf);
      P('wedge', o.plume || Tm.main, 0, 0.06, -0.06, 0.03, 0.12, 0.2);
      po();
    } else if (H === 'hood') {
      if (o.hair) hairCap(o, hr, hy, o.hair);
      M('cloth');
      const hc = o.hood || Tm.dark;
      shell(hc, hr, hy, 1.12, 0.55);
      pu();
      T(0, hy + hr * 0.95, -hr * 0.55);
      RX(-0.7);
      P('pyr', hc, 0, 0.06, 0, hr * 0.45, hr * 0.5, hr * 0.45);
      po();
      P('cube', shade(hc, -0.2), 0, hy - hr * 0.78, -hr * 0.1, hr * 0.9, hr * 0.1, hr * 0.8);
    } else if (H === 'valk') {
      if (o.hair) hairCap(o, hr, hy, o.hair);
      M('metal');
      shell('#c4ccd4', hr, hy + hr * 0.12, 1.08, -0.1);
      M('gold');
      P('cube', GOLD, 0, hy + hr * 0.5, 0, hr * 1.14, hr * 0.06, hr * 1.1);
      M('bone');
      for (const sd of [-1, 1]) {
        pu();
        T(sd * hr * 1.0, hy + hr * 0.65, 0);
        RZ(-sd * 0.95);
        P('pyr', '#f4ecd8', 0, 0.12, 0, 0.055, 0.16, 0.055);
        po();
      }
    } else if (H === 'feather') {
      if (o.hair) hairCap(o, hr, hy, o.hair);
      M('leather');
      const hc = o.hat || '#3b2a4a';
      P('cube', hc, 0, hy + hr * 0.72, 0, hr * 1.5, 0.02, hr * 1.4);
      P('tbox', hc, 0, hy + hr * 1.04, 0, hr * 0.82, hr * 0.32, hr * 0.78);
      M('cloth');
      P('cube', Tm.main, 0, hy + hr * 0.8, 0, hr * 0.84, 0.035, hr * 0.8);
      M('fur');
      pu();
      T(hr * 0.55, hy + hr * 1.05, -0.05);
      RZ(-0.45 + Math.sin(st.t * 2.5) * 0.08);
      RX(-0.4);
      P('wedge', o.feather || Tm.light, 0, 0.16, 0, 0.02, 0.2, 0.06);
      po();
    } else if (H === 'pyro') {
      M('cloth');
      const hc = o.hood || Tm.dark;
      shell(hc, hr, hy, 1.12, 0.55);
      pu();
      T(0, hy + hr * 0.95, -hr * 0.25);
      RX(-0.35);
      P('pyr', hc, 0, 0.2, 0, hr * 0.85, 0.3, hr * 0.85);
      po();
      P('cube', o.robeTrim || GOLD, 0, hy - hr * 0.78, -hr * 0.1, hr * 0.9, hr * 0.1, hr * 0.8);
    } else if (H === 'bandana') {
      M('cloth');
      P('box', Tm.main, 0, hy + hr * 0.6, -hr * 0.04, hr * 0.98, hr * 0.36, hr * 0.95);
      P('cube', Tm.dark, 0, hy + hr * 0.3, -hr * 0.02, hr * 1.0, hr * 0.06, hr * 0.97);
      const f = Math.sin(st.t * 6 + st.seed) * 0.2;
      pu();
      T(0, hy + 0.08, -hr);
      RX(0.9 + f);
      P('cube', Tm.main, 0.035, -0.09, 0, 0.03, 0.1, 0.015);
      P('cube', Tm.main, -0.035, -0.08, 0, 0.03, 0.09, 0.015);
      po();
    } else if (H === 'bald') {
      if (o.headband) {
        M('cloth');
        P('cube', Tm.main, 0, hy + hr * 0.42, 0, hr * 0.95, hr * 0.1, hr * 0.9);
        pu();
        T(0, hy + hr * 0.42, -hr * 0.9);
        RX(0.8);
        P('cube', Tm.main, 0.04, -0.08, 0, 0.03, 0.08, 0.012);
        po();
      }
      if (o.hair && o.sideHair) {
        M('hair');
        for (const sd of [-1, 1]) P('box', o.hair, sd * hr * 0.9, hy + hr * 0.1, -hr * 0.25, hr * 0.12, hr * 0.32, hr * 0.5);
      }
    } else if (H === 'crown') {
      if (o.hair) hairCap(o, hr, hy, o.hair, { noBangs: true });
      M('gold');
      P('cube', GOLD, 0, hy + hr * 0.98, 0, hr * 0.78, hr * 0.12, hr * 0.74);
      for (const [cx, cz] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ])
        P('pyr', GOLD, cx * hr * 0.7, hy + hr * 1.25, cz * hr * 0.66, 0.04, 0.09, 0.04);
      M('plain');
      P('cube', '#e8604c', 0, hy + hr * 0.98, hr * 0.76, 0.04, 0.04, 0.012, undefined, 0.5);
      P('cube', '#2e8c88', hr * 0.4, hy + hr * 0.98, hr * 0.76, 0.03, 0.03, 0.01, undefined, 0.5);
    } else if (H === 'witch') {
      if (o.hair) hairCap(o, hr, hy, o.hair, { noBangs: true });
      M('cloth');
      const hc = o.hat || '#3a2450';
      P('hex', hc, 0, hy + hr * 0.7, 0, hr * 1.7, 0.025, hr * 1.7);
      pu();
      T(0, hy + hr * 0.72, -0.02);
      RX(-0.18 + Math.sin(st.t * 1.7 + st.seed) * 0.05);
      P('pyr', hc, 0, hr * 0.85, 0, hr * 0.75, hr * 0.85, hr * 0.75);
      P('cube', o.team.main, 0, hr * 0.12, 0, hr * 0.77, 0.035, hr * 0.77);
      po();
    } else if (H === 'shaggy') {
      M('hair');
      const hc = o.hair;
      P('box', hc, 0, hy + hr * 0.62, -hr * 0.06, hr * 1.02, hr * 0.38, hr * 0.98);
      P('box', hc, 0, hy - hr * 0.05, -hr * 0.66, hr * 1.02, hr * 0.8, hr * 0.38);
      for (const sd of [-1, 1]) P('cube', hc, sd * hr * 0.94, hy, -hr * 0.12, hr * 0.12, hr * 0.62, hr * 0.7);
      for (let i = -2; i <= 2; i++) {
        pu();
        T(i * hr * 0.36, hy + hr * 0.42, hr * 0.82);
        RZ(i * 0.15);
        P('pyr', hc, 0, 0, 0, hr * 0.18, -hr * 0.28, hr * 0.08);
        po();
      }
      if (o.headband) {
        M('cloth');
        P('cube', o.team.main, 0, hy + hr * 0.42, 0.01, hr * 1.06, hr * 0.08, hr * 1.0);
      }
    } else if (H === 'tiara') {
      if (o.hair) hairCap(o, hr, hy, o.hair);
      M('gold');
      P('cube', GOLD, 0, hy + hr * 0.62, hr * 0.62, hr * 0.7, 0.03, 0.03);
      for (let i = -1; i <= 1; i++) P('pyr', GOLD, i * 0.08, hy + hr * 0.76 + (i ? 0 : 0.03), hr * 0.66, 0.03, 0.07, 0.02);
      M('plain');
      P('cube', '#4fd1c5', 0, hy + hr * 0.73, hr * 0.7, 0.022, 0.022, 0.01, undefined, 0.6);
    } else if (H === 'troll') {
      M('hair');
      // moss for hair, a jutting jaw and two tusks
      P('box', o.hair, 0, hy + hr * 0.72, -hr * 0.12, hr * 0.98, hr * 0.32, hr * 0.92);
      P('box', o.hair, 0, hy + hr * 0.05, -hr * 0.72, hr * 0.95, hr * 0.8, hr * 0.3);
      for (let i = -2; i <= 2; i++)
        P('pyr', o.hair, i * hr * 0.35, hy + hr * 1.12, -hr * 0.1, hr * 0.2, hr * (0.3 - Math.abs(i) * 0.05), hr * 0.3);
      M('skin');
      P('box', o.skin, 0, hy - hr * 0.62, hr * 0.32, hr * 0.8, hr * 0.32, hr * 0.7);
      P('box', shade(o.skin, -0.12), 0, hy + hr * 0.36, hr * 0.82, hr * 0.8, hr * 0.12, hr * 0.16);
      P('box', shade(o.skin, 0.1), 0, hy - hr * 0.12, hr * 1.08, hr * 0.26, hr * 0.26, hr * 0.34);
      M('bone');
      for (const sd of [-1, 1]) P('pyr', '#f4ecd2', sd * hr * 0.52, hy - hr * 0.16, hr * 0.98, hr * 0.13, hr * 0.36, hr * 0.13);
    } else if (H === 'flame') {
      // hair made of fire
      for (let i = 0; i < 7; i++) {
        const a = (i / 6) * TAU,
          c0 = i === 6,
          fl = (c0 ? 0.17 : 0.1) + Math.abs(Math.sin(st.t * 6 + i * 2 + st.seed)) * 0.05;
        P(
          'pyr',
          c0 ? '#ffd04a' : i % 2 ? '#ff9a30' : '#ff6a20',
          c0 ? 0 : Math.cos(a) * hr * 0.6,
          hy + hr * 0.75 + fl * 0.8,
          c0 ? -hr * 0.1 : Math.sin(a) * hr * 0.6,
          hr * 0.38,
          fl,
          hr * 0.38,
          undefined,
          0.9,
          0,
        );
      }
    } else if (H === 'bathood') {
      hairCap(o, hr, hy, o.hair, { noBangs: true });
      M('cloth');
      shell(o.hood, hr, hy, 1.12, 0.55);
      for (const sd of [-1, 1]) {
        pu();
        T(sd * hr * 0.72, hy + hr * 1.0, -hr * 0.1);
        RZ(-sd * 0.28);
        P('pyr', o.hood, 0, hr * 0.55, 0, hr * 0.34, hr * 0.75, hr * 0.2);
        P('pyr', Tm.main, 0, hr * 0.42, hr * 0.14, hr * 0.18, hr * 0.5, hr * 0.1);
        po();
        // the high collar
        pu();
        T(sd * hr * 0.95, hy - hr * 0.62, -hr * 0.3);
        RZ(-sd * 0.5);
        P('pyr', Tm.main, 0, hr * 0.4, 0, hr * 0.16, hr * 0.8, hr * 0.6);
        po();
      }
    } else if (o.hair) {
      hairCap(o, hr, hy, o.hair);
    }
  }

  // Lightens or darkens a colour.
  function shade(h, f) {
    return Art.shade(h, f);
  }

  // ---------- unit looks
  function look(id, Tm) {
    switch (id) {
      case 'knight':
        return {
          team: Tm,
          skin: '#f6c49b',
          hair: '#6e4321',
          top: Tm.main,
          armor: STEEL,
          pants: '#4e4a52',
          boot: '#5a3b26',
          helm: 'knight',
          weapon: 'sword',
          mustache: true,
          mustCol: '#7a4a24',
          brow: '#5a3518',
          pouch: true,
          smile: true,
        };
      case 'archers':
        return {
          quiver: true,
          team: Tm,
          skin: '#f7cba6',
          hair: '#ff6fae',
          top: Tm.main,
          skirt: Tm.dark,
          pants: '#6b4f3a',
          boot: '#7a4a2a',
          helm: 'hood',
          hood: '#3f7a3a',
          weapon: 'bow',
          ponytail: true,
          blush: true,
          scale: 0.92,
          brow: '#c2407a',
          smile: true,
          bootCuff: '#c9a066',
        };
      case 'goblins':
        return {
          team: Tm,
          skin: '#86d64f',
          hair: '#2f2010',
          top: '#9a6a3b',
          skirt: '#7a5028',
          pants: '#5d3d1f',
          boot: '#3a2614',
          helm: 'bandana',
          weapon: 'dagger',
          ears: true,
          noEars: true,
          nose: true,
          headR: 0.23,
          grin: true,
          eye: '#d4201e',
          eyeW: 1.15,
          angry: true,
          brow: '#3a5a1a',
          noBuckle: true,
          scale: 0.8,
          cuff: false,
        };
      case 'bonehorde':
      case 'skel':
        return { team: Tm, skel: true, rag: true, weapon: 'small', blade: '#c9cfd6', headR: 0.21, scale: 0.78 };
      case 'bomber':
        return { team: Tm, skel: true, rag: true, weapon: 'bomb', headR: 0.22, helm: 'skullhat', scale: 0.85 };
      case 'giant':
        return {
          team: Tm,
          skin: '#f4bc90',
          hair: '#e0aa45',
          top: '#b08352',
          skirt: '#8a6238',
          trim: '#6a4a2a',
          strap: Tm.main,
          pants: '#6d5236',
          boot: '#4a3523',
          helm: 'bald',
          headband: true,
          weapon: 'fists',
          fist: 1.8,
          armW: 1.55,
          torsoW: 1.2,
          headR: 0.17,
          angry: true,
          beard: '#e0aa45',
          brow: '#c08a2a',
          sideHair: true,
          clothMat: 'leather',
        };
      case 'rifleman':
        return {
          bandolier: true,
          team: Tm,
          skin: '#f7cba6',
          hair: '#6a35a0',
          top: Tm.main,
          skirt: Tm.dark,
          pants: '#3e3a48',
          boot: '#2e2733',
          helm: 'feather',
          hat: '#3b2a4a',
          weapon: 'musket',
          ponytail: true,
          brow: '#4a2070',
          bootCuff: '#c9a066',
          smile: true,
        };
      case 'ironclad':
        return {
          team: Tm,
          skin: '#5d6576',
          armor: '#737d8f',
          top: '#545d6d',
          sleeve: '#646d7e',
          forearm: '#646d7e',
          glove: '#4a5160',
          pants: '#3e4452',
          boot: '#2e333d',
          helm: 'ironclad',
          weapon: 'great',
          blade: '#d9e1ea',
          glowBlade: Tm.glow,
          torsoW: 1.12,
          noBuckle: true,
          tabard: true,
          clothMat: 'metal',
          trim: '#3a404c',
        };
      case 'colossus':
        return {
          team: Tm,
          skin: '#4f4766',
          armor: '#655d80',
          top: '#4a4262',
          sleeve: '#59517a',
          forearm: '#59517a',
          glove: '#3f3955',
          pants: '#37324a',
          boot: '#29253a',
          helm: 'colossus',
          horn: '#ded6c2',
          weapon: 'great',
          blade: '#cfd8e2',
          glowBlade: Tm.glow,
          torsoW: 1.28,
          armW: 1.35,
          noBuckle: true,
          tabard: true,
          clothMat: 'metal',
          trim: '#2f2a40',
        };
      case 'valkyrie':
        return {
          team: Tm,
          skin: '#f5c59c',
          hair: '#ff8a2a',
          top: Tm.main,
          skirt: '#8a5a2a',
          trim: GOLD,
          pants: '#7a4a2a',
          boot: '#4a2e1c',
          helm: 'valk',
          weapon: 'axe',
          braids: true,
          torsoW: 1.05,
          brow: '#c0561a',
          angry: true,
          bootCuff: '#d9b07a',
        };
      case 'pyro':
        return {
          team: Tm,
          skin: '#f3c59c',
          robe: Tm.main,
          robeTrim: '#ffd46a',
          hood: Tm.dark,
          helm: 'pyro',
          weapon: 'staff',
          beard: '#f7f4ee',
          hair: '#f7f4ee',
          brow: '#ffffff',
          sleeve: Tm.main,
          offStaff: false,
          angry: true,
        };
      case 'lancer':
        return {
          team: Tm,
          skin: '#f6c49b',
          hair: '#3b2a1a',
          top: Tm.main,
          armor: '#dfe5ea',
          pants: '#4e4a52',
          boot: '#3b2c22',
          helm: 'knight',
          plume: GOLD,
          weapon: 'lance',
          lanceCol: '#f1e2b0',
          scale: 0.85,
        };
      case 'spearlings':
        return {
          quiver: '#d9e1ea',
          team: Tm,
          skin: '#86d64f',
          hair: '#2f2010',
          top: '#6a8a3b',
          skirt: '#4f6a28',
          pants: '#5d3d1f',
          boot: '#3a2614',
          helm: 'bandana',
          weapon: 'spear',
          ears: true,
          noEars: true,
          nose: true,
          headR: 0.23,
          grin: true,
          eye: '#d4201e',
          eyeW: 1.15,
          angry: true,
          brow: '#3a5a1a',
          noBuckle: true,
          scale: 0.8,
          cuff: false,
          strap: '#7a5028',
        };
      case 'brutes':
      case 'brute':
        return {
          team: Tm,
          skin: '#efb48a',
          hair: '#8a4a22',
          top: '#7a5a3a',
          skirt: '#5d4228',
          trim: Tm.main,
          strap: Tm.main,
          pants: '#4e3a28',
          boot: '#3a2a1c',
          helm: 'shaggy',
          headband: true,
          weapon: 'axe',
          beard: '#8a4a22',
          mustache: true,
          mustCol: '#8a4a22',
          angry: true,
          brow: '#5a2a10',
          torsoW: 1.15,
          armW: 1.2,
          clothMat: 'fur',
          bootCuff: '#c9a066',
        };
      case 'pavisers':
        return {
          team: Tm,
          skin: '#eebd94',
          hair: '#4a3020',
          top: Tm.main,
          armor: STEEL,
          pants: '#4e4a52',
          boot: '#3b2c22',
          helm: 'knight',
          plume: Tm.light,
          weapon: 'small',
          shield: true,
          scale: 0.86,
          brow: '#3a2416',
        };
      case 'sister':
        return {
          team: Tm,
          skin: '#f7cba6',
          hair: '#c98a4a',
          robe: '#f3ead6',
          robeTrim: Tm.main,
          hood: '#f3ead6',
          helm: 'hood',
          weapon: 'staff',
          staffCol: '#a8743e',
          orb: '#fff2b0',
          orbGlow: '#ffcf5a',
          sleeve: '#f3ead6',
          blush: true,
          smile: true,
          brow: '#a86a30',
          scale: 0.95,
        };
      case 'rimecaster':
        return {
          team: Tm,
          skin: '#dfe9f2',
          hair: '#bfe3ff',
          robe: '#9fc8e8',
          robeTrim: '#ffffff',
          hood: '#6f9cc4',
          helm: 'pyro',
          weapon: 'staff',
          staffCol: '#dff4ff',
          orb: '#e8f8ff',
          orbGlow: '#6fc8ff',
          orbMesh: 'ico',
          beard: '#eef8ff',
          brow: '#ffffff',
          sleeve: '#9fc8e8',
          eye: '#3a8fd0',
        };
      case 'stormcaller':
        return {
          team: Tm,
          skin: '#e8b890',
          hair: '#f4f6fa',
          robe: '#3d4a66',
          robeTrim: '#ffe27a',
          helm: 'shaggy',
          weapon: 'staff',
          staffCol: '#5a6478',
          orb: '#e6fbff',
          orbGlow: '#5ad0ff',
          orbMesh: 'ico',
          sleeve: '#3d4a66',
          brow: '#f4f6fa',
          eye: '#2aa8e8',
          angry: true,
        };
      case 'hexwitch':
        return {
          team: Tm,
          skin: '#c9e0b0',
          hair: '#2a1a3a',
          robe: '#3a2450',
          robeTrim: Tm.main,
          hat: '#2e1c40',
          helm: 'witch',
          weapon: 'hexstaff',
          sleeve: '#3a2450',
          nose: true,
          eye: '#9a5cff',
          angry: true,
          brow: '#1a1028',
        };
      case 'cinderbows':
        return {
          quiver: '#ff9a30',
          team: Tm,
          skin: '#6b4c48',
          top: '#3a2c30',
          skirt: Tm.main,
          strap: Tm.main,
          trim: '#ff7a2a',
          pants: '#2e2428',
          boot: '#221a1e',
          helm: 'flame',
          weapon: 'bow',
          eye: '#ffd04a',
          brow: '#2a1a1c',
          smile: true,
          scale: 0.92,
          bootCuff: '#ff7a2a',
        };
      case 'magmancer':
        return {
          team: Tm,
          skin: '#7a524a',
          robe: '#38292e',
          robeTrim: '#ff7a2a',
          belt: Tm.main,
          hair: '#ff8a2a',
          helm: 'flame',
          beard: '#ff9a30',
          weapon: 'staff',
          staffCol: '#4a3c40',
          orb: '#ffb040',
          orbGlow: '#ff5a1a',
          orbMesh: 'ico',
          sleeve: Tm.main,
          eye: '#ffd04a',
          brow: '#ffb040',
          angry: true,
          torsoW: 1.12,
        };
      case 'obsidian':
        return {
          team: Tm,
          skin: '#c98f6e',
          armor: '#3a3347',
          top: '#2b2537',
          sleeve: '#3a3347',
          forearm: '#3a3347',
          glove: '#221d2c',
          pants: '#2b2537',
          boot: '#1c1824',
          helm: 'knight',
          plume: '#ff7a2a',
          brow: '#1c1018',
          angry: true,
          weapon: 'sword',
          blade: '#4a4260',
          glowBlade: '#ff7a2a',
          shield: 'slab',
          tabard: true,
          noBuckle: true,
          torsoW: 1.15,
          armW: 1.15,
          trim: '#ff7a2a',
        };
      case 'troll':
        return {
          team: Tm,
          skin: '#8aa777',
          hair: '#4d6b38',
          top: '#7c9969',
          skirt: '#6a4a2e',
          trim: Tm.main,
          strap: Tm.main,
          belt: '#4a3422',
          pants: '#728f60',
          boot: '#5f7a50',
          helm: 'troll',
          weapon: 'club',
          noEars: true,
          eye: '#ffd84a',
          angry: true,
          brow: '#3c5230',
          noBuckle: true,
          torsoW: 1.75,
          armW: 2.1,
          legW: 1.45,
          headR: 0.185,
          headUp: -0.1,
          belly: '#a3bb8c',
          cuff: false,
          clothMat: 'skin',
        };
      case 'batmother':
        return {
          team: Tm,
          skin: '#e4dcea',
          hair: '#f2f0f6',
          robe: '#33233f',
          robeTrim: Tm.main,
          hood: '#2a1c36',
          cape: Tm.dark,
          helm: 'bathood',
          weapon: 'scythe',
          sleeve: '#33233f',
          eye: '#d42a4a',
          brow: '#5a4a68',
          smile: true,
          belt: '#7a5ca0',
        };
      case 'boar':
        return {
          team: Tm,
          skin: '#ecb68c',
          hair: '#3a2614',
          top: '#6a4a2d',
          skirt: '#5a3d24',
          strap: Tm.main,
          pants: '#5a3d24',
          boot: '#3a2614',
          helm: 'bald',
          mustache: true,
          weapon: 'hammer',
          scale: 0.82,
          angry: true,
          brow: '#2a1a0a',
          clothMat: 'fur',
        };
    }
    return { team: Tm, skin: '#f1c19a', hair: '#6e4321', weapon: 'sword' };
  }

  // ---------- mounts (blocky)
  function horse(Tm, st) {
    const run = st.mv > 0.1,
      g = run ? st.w * 1.25 : 0;
    const bob = run ? Math.abs(Math.sin(g)) * 0.06 : Math.sin(st.t * 2) * 0.01;
    pu();
    T(0, bob, 0);
    const legs = [
      [-0.15, 0.3, 0],
      [0.15, 0.3, Math.PI],
      [-0.15, -0.3, Math.PI * 0.5],
      [0.15, -0.3, Math.PI * 1.5],
    ];
    for (const [lx, lz, ph] of legs) {
      pu();
      T(lx, 0.5, lz);
      RX(run ? Math.sin(g + ph) * 0.6 : 0);
      P('tbox', '#f1ece2', 0, -0.2, 0, 0.06, 0.2, 0.06);
      P('cube', '#4a3a30', 0, -0.43, 0.01, 0.065, 0.04, 0.07);
      po();
    }
    P('box', '#f4efe6', 0, 0.62, 0, 0.22, 0.19, 0.46);
    P('cube', '#e2dccf', 0, 0.48, 0, 0.2, 0.05, 0.42);
    P('cube', Tm.main, 0, 0.73, -0.02, 0.26, 0.14, 0.34);
    P('cube', GOLD, 0, 0.6, -0.02, 0.265, 0.02, 0.345);
    pu();
    T(0, 0.78, 0.4);
    RX(-0.6 + (run ? Math.sin(g * 2) * 0.1 : 0));
    P('tbox', '#f4efe6', 0, 0.15, 0, 0.1, 0.22, 0.12);
    pu();
    T(0, 0.34, 0.08);
    RX(1.15);
    P('tbox', '#f4efe6', 0, 0.06, 0, 0.1, 0.18, 0.11);
    for (const sd of [-1, 1]) P('cube', '#1a1a1a', sd * 0.1, 0.02, 0.05, 0.012, 0.025, 0.025, undefined, 0, 0);
    for (const sd of [-1, 1]) P('pyr', '#e2dccf', sd * 0.06, 0.28, -0.04, 0.025, 0.06, 0.02);
    po();
    P('cube', '#d9b36a', 0, 0.12, -0.12, 0.025, 0.22, 0.05);
    po();
    pu();
    T(0, 0.68, -0.46);
    RX(0.9 + (run ? Math.sin(g * 2) * 0.2 : Math.sin(st.t * 2) * 0.1));
    P('tbox', '#d9b36a', 0, -0.15, 0, 0.05, 0.17, 0.04);
    po();
    po();
    return 0.82 + bob;
  }
  // The tusked mount.
  function boarMount(Tm, st) {
    const run = st.mv > 0.1,
      g = run ? st.w * 1.6 : 0;
    const bob = run ? Math.abs(Math.sin(g)) * 0.06 : 0;
    pu();
    T(0, bob, 0);
    for (const [lx, lz, ph] of [
      [-0.15, 0.2, 0],
      [0.15, 0.2, Math.PI],
      [-0.15, -0.2, Math.PI * 0.5],
      [0.15, -0.2, Math.PI * 1.5],
    ]) {
      pu();
      T(lx, 0.25, lz);
      RX(run ? Math.sin(g + ph) * 0.7 : 0);
      P('cube', '#5a3a24', 0, -0.12, 0, 0.06, 0.13, 0.06);
      po();
    }
    P('tbox', '#8a5b3b', 0, 0.4, 0, 0.27, 0.22, 0.36);
    for (let i = 0; i < 5; i++) P('pyr', '#3a2616', 0, 0.66, 0.2 - i * 0.1, 0.035, 0.08, 0.035);
    P('cube', Tm.main, 0, 0.6, -0.05, 0.23, 0.05, 0.18);
    P('box', '#8a5b3b', 0, 0.42, 0.38, 0.18, 0.16, 0.16);
    P('cube', '#e7a3a0', 0, 0.38, 0.56, 0.08, 0.06, 0.03, undefined, 0.1);
    for (const sd of [-1, 1]) {
      pu();
      T(sd * 0.12, 0.33, 0.5);
      RX(-0.9);
      RZ(-sd * 0.3);
      P('pyr', '#fbf5e4', 0, 0.06, 0, 0.025, 0.09, 0.025);
      po();
      P('cube', '#1a1a1a', sd * 0.09, 0.5, 0.54, 0.02, 0.025, 0.01, undefined, 0, 0);
      pu();
      T(sd * 0.13, 0.6, 0.38);
      RZ(-sd * 0.6);
      P('pyr', '#6a4228', 0, 0.06, 0, 0.05, 0.08, 0.025);
      po();
    }
    po();
    return 0.6 + bob;
  }

  // ---------- creatures
  function bats(Tm, st) {
    const f = Math.sin(st.t * 22 + st.seed * 3);
    const lunge = st.q > 0.72 ? eIn((st.q - 0.72) / 0.28) * 0.2 : st.rec < 0.3 ? (1 - st.rec / 0.3) * 0.2 : 0;
    pu();
    T(0, 0, lunge);
    P('box', '#5d3a76', 0, 0, 0, 0.12, 0.12, 0.11);
    for (const sd of [-1, 1]) {
      pu();
      T(sd * 0.1, 0.04, 0);
      RZ(sd * f * 0.8);
      P('wedge', '#4a2d5e', sd * 0.24, 0, 0, 0.2, 0.012, 0.13);
      P('pyr', '#3a2148', sd * 0.42, -0.02, -0.04, 0.07, 0.012, 0.1);
      po();
      pu();
      T(sd * 0.07, 0.12, 0);
      RZ(-sd * 0.3);
      P('pyr', '#5d3a76', 0, 0.06, 0, 0.035, 0.07, 0.025);
      po();
      P('cube', Tm.glow, sd * 0.05, 0.03, 0.11, 0.025, 0.025, 0.01, undefined, 1, 0);
      P('pyr', '#ffffff', sd * 0.025, -0.06, 0.1, 0.01, -0.03, 0.01, undefined, 0.3, 0);
    }
    po();
  }
  // Small green dragon.
  function whelp(Tm, st) {
    const f = Math.sin(st.t * 9 + st.seed);
    const open = st.q > 0.5 ? (st.q - 0.5) * 2 : st.rec < 0.3 ? 1 - st.rec / 0.3 : 0;
    P('box', '#6cc957', 0, 0, 0, 0.22, 0.19, 0.27);
    P('box', '#f3e49a', 0, -0.06, 0.08, 0.15, 0.12, 0.18);
    pu();
    T(0, 0, -0.25);
    RX(-0.4 + Math.sin(st.t * 3) * 0.15);
    P('pyr', '#5ab34a', 0, 0, -0.22, 0.08, 0.08, 0.25);
    po();
    pu();
    T(0, 0.02, -0.3);
    RX(Math.PI / 2 - 0.4 + Math.sin(st.t * 3) * 0.2);
    P('pyr', '#5ab34a', 0, 0.2, 0, 0.07, 0.22, 0.07);
    po();
    for (const sd of [-1, 1]) {
      pu();
      T(sd * 0.18, 0.12, -0.02);
      RZ(sd * (0.3 + f * 0.7));
      P('wedge', '#88dc72', sd * 0.25, 0, 0, 0.25, 0.012, 0.2);
      P('pyr', '#5ab34a', sd * 0.46, 0, -0.1, 0.07, 0.012, 0.12);
      po();
    }
    P('cube', Tm.main, 0, 0.13, 0.2, 0.12, 0.035, 0.11);
    pu();
    T(0, 0.24, 0.3);
    RX(-0.2 - open * 0.25);
    P('box', '#6cc957', 0, 0.05, 0, 0.15, 0.13, 0.15);
    P('box', '#6cc957', 0, 0.01, 0.17, 0.1, 0.07, 0.1);
    pu();
    T(0, -0.04, 0.14);
    RX(open * 0.6);
    P('cube', '#5ab34a', 0, -0.02, 0.04, 0.09, 0.03, 0.11);
    po();
    if (open > 0) P('cube', '#c93c3c', 0, -0.02, 0.18, 0.06, 0.02, 0.05, undefined, 0.2, 0);
    for (const sd of [-1, 1]) {
      pu();
      T(sd * 0.08, 0.17, -0.05);
      RX(-0.9);
      P('pyr', '#f6edd0', 0, 0.06, 0, 0.025, 0.08, 0.025);
      po();
    }
    for (const sd of [-1, 1]) {
      P('cube', '#1a1a1a', sd * 0.075, 0.1, 0.15, 0.022, 0.035, 0.01, undefined, 0, 0);
      P('cube', '#ffffff', sd * 0.075 + 0.008, 0.12, 0.16, 0.008, 0.008, 0.005, undefined, 1, 0);
    }
    po();
  }
  // Balloon that drops bombs on buildings.
  function skybomber(Tm, st) {
    const sway = Math.sin(st.t * 1.6 + st.seed) * 0.08;
    pu();
    RZ(sway);
    for (const [x, z] of [
      [-0.15, -0.15],
      [0.15, -0.15],
      [-0.15, 0.15],
      [0.15, 0.15],
    ]) {
      pu();
      T(x * 1.6, 0.45, z * 1.6);
      P('cube', '#6b4a2a', 0, 0, 0, 0.008, 0.3, 0.008);
      po();
    }
    P('cube', '#a87542', 0, 0.06, 0, 0.22, 0.12, 0.22);
    P('cube', '#7a5228', 0, 0.17, 0, 0.23, 0.02, 0.23);
    P('box', BONE, 0, 0.28, 0.05, 0.09, 0.09, 0.09);
    for (const sd of [-1, 1]) P('cube', '#2a1d2a', sd * 0.035, 0.29, 0.14, 0.022, 0.022, 0.01, undefined, 0, 0);
    P('ico', Tm.main, 0, 1.05, 0, 0.52, 0.5, 0.52);
    P('pyr', Tm.light, 0, 1.52, 0, 0.2, 0.08, 0.2);
    P('pyr', '#7a5228', 0, 0.6, 0, 0.16, -0.08, 0.16);
    if (!(st.rec < 0.5)) {
      P('cube', '#444', 0, -0.08, 0, 0.008, 0.06, 0.008);
      P('ico', '#2f3238', 0, -0.22, 0, 0.11, 0.11, 0.11);
    }
    po();
  }
  // Winged stone creature.
  function gargoyle(Tm, st) {
    const f = Math.sin(st.t * 10 + st.seed),
      lunge = st.q > 0.72 ? eIn((st.q - 0.72) / 0.28) * 0.25 : st.rec < 0.3 ? (1 - st.rec / 0.3) * 0.25 : 0;
    const S1 = '#8a8794',
      S2 = '#6e6b7a',
      S3 = '#5a5766';
    pu();
    T(0, Math.sin(st.t * 3 + st.seed) * 0.04, lunge);
    P('tbox', S1, 0, 0, 0, 0.2, 0.22, 0.17);
    P('cube', Tm.main, 0, -0.06, 0.15, 0.12, 0.08, 0.03);
    for (const sd of [-1, 1]) {
      pu();
      T(sd * 0.16, 0.12, -0.08);
      RZ(sd * (0.4 + f * 0.6));
      P('wedge', S2, sd * 0.3, 0, 0, 0.3, 0.015, 0.2);
      P('pyr', S3, sd * 0.56, 0, -0.08, 0.08, 0.015, 0.14);
      po();
      pu();
      T(sd * 0.22, 0.08, 0.04);
      RX(-0.6 - lunge * 3);
      P('cube', S2, 0, -0.14, 0, 0.06, 0.14, 0.06);
      P('pyr', '#e6dfcc', 0, -0.3, 0.02, 0.05, -0.06, 0.05);
      po();
      pu();
      T(sd * 0.1, -0.22, 0);
      P('cube', S3, 0, -0.08, 0, 0.055, 0.1, 0.06);
      po();
    }
    pu();
    T(0, 0.28, 0.05);
    P('box', S1, 0, 0.04, 0, 0.14, 0.13, 0.13);
    for (const sd of [-1, 1]) {
      pu();
      T(sd * 0.1, 0.16, -0.02);
      RZ(-sd * 0.5);
      RX(-0.4);
      P('pyr', '#e6dfcc', 0, 0.06, 0, 0.03, 0.1, 0.03);
      po();
      P('cube', Tm.glow, sd * 0.055, 0.06, 0.13, 0.025, 0.018, 0.01, undefined, 1, 0);
    }
    P('cube', '#2a2230', 0, -0.03, 0.13, 0.06, 0.015, 0.01, undefined, 0, 0);
    po();
    pu();
    T(0, -0.1, -0.16);
    RX(-0.9 + Math.sin(st.t * 3) * 0.2);
    P('pyr', S2, 0, 0, -0.2, 0.05, 0.05, 0.22);
    po();
    po();
  }
  // Spinning ball of ice.
  function sprite(Tm, st) {
    const b = Math.sin(st.t * 8 + st.seed) * 0.05;
    pu();
    T(0, 0.3 + b, 0);
    RY(st.t * 1.5);
    P('ico', '#bfeaff', 0, 0, 0, 0.2, 0.24, 0.2, undefined, 0.35);
    P('ico', '#ffffff', 0, 0.06, 0, 0.11, 0.13, 0.11, undefined, 0.6);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      P('pyr', '#e6f7ff', Math.cos(a) * 0.17, 0.12, Math.sin(a) * 0.17, 0.04, 0.12, 0.04, undefined, 0.4);
    }
    po();
    pu();
    T(0, 0.3 + b, 0);
    for (const sd of [-1, 1]) P('cube', '#1f3a5a', sd * 0.065, 0.03, 0.19, 0.025, 0.035, 0.01, undefined, 0, 0);
    P('cube', Tm.main, 0, -0.2, 0, 0.08, 0.02, 0.08);
    po();
    const p = G3.wp(0, 0.3 + b, 0);
    G3.bill(p[0], p[1], p[2], 0.55, '#9fe6ff', 0.35, 0, 0, 0, 1, 1);
  }
  // Two brutes carrying a log.
  function ramcrew(Tm, st) {
    const run = st.mv > 0.1,
      push = st.q > 0.5 ? (st.q - 0.5) * 0.5 : 0;
    pu();
    T(0, 0, push);
    pu();
    T(0, 0.62 + (run ? Math.abs(Math.sin(st.w)) * 0.03 : 0), 0.05);
    RX(Math.PI / 2);
    P('oct', '#7a5230', 0, 0, 0, 0.18, 0.75, 0.18);
    P('oct', '#5a3a20', 0, 0.72, 0, 0.19, 0.04, 0.19);
    P('oct', STEEL, 0, 0.78, 0, 0.2, 0.06, 0.2);
    P('pyr', STEEL, 0, 0.9, 0, 0.14, 0.08, 0.14);
    for (const y of [-0.4, 0.2]) P('oct', Tm.main, 0, y, 0, 0.19, 0.03, 0.19);
    po();
    const L = look('brutes', Tm);
    for (const sd of [-1, 1]) {
      pu();
      T(sd * 0.42, 0, -0.1 + sd * 0.12);
      S(0.82, 0.82, 0.82);
      humanoid(Object.assign({}, L, { weapon: 'ram' }), Object.assign({}, st, { q: 0, rec: 1, seed: st.seed + sd }));
      po();
    }
    po();
  }
  // ---------- buildings
  function cannon(Tm, st) {
    P('hex', '#7f8a94', 0, 0.1, 0, 0.62, 0.1, 0.62);
    P('hex', '#98a4ae', 0, 0.22, 0, 0.52, 0.04, 0.52);
    pu();
    T(0, 0.3, 0);
    RY(st.yaw || 0);
    P('cube', WOOD, 0, 0.12, 0, 0.26, 0.12, 0.3);
    for (const sd of [-1, 1]) {
      pu();
      T(sd * 0.28, 0.15, 0);
      RZ(Math.PI / 2);
      P('hex', '#5a3a1e', 0, 0, 0, 0.15, 0.035, 0.15);
      po();
    }
    const rc = st.rec < 0.25 ? (0.25 - st.rec) * 0.7 : 0;
    pu();
    T(0, 0.32, -rc);
    RX(Math.PI / 2 - 0.12);
    P('oct', '#3d3f46', 0, 0.2, 0, 0.13, 0.42, 0.13);
    P('oct', '#2e3036', 0, 0.62, 0, 0.16, 0.05, 0.16);
    P('oct', Tm.main, 0, 0.0, 0, 0.14, 0.04, 0.14);
    P('ico', '#3d3f46', 0, -0.22, 0, 0.13, 0.13, 0.13);
    if (st.rec < 0.15) {
      const p = G3.wp(0, 0.85, 0);
      G3.bill(p[0], p[1], p[2], 0.5 * (1 - st.rec / 0.15) + 0.15, '#ffe27a', 1 - st.rec / 0.15, 4, 0, st.t * 5, 1, 1);
    }
    po();
    po();
  }
  // The Sunlance: a stone spire with a crystal that glows hotter as its beam ramps up (st.heat 0..2).
  function sunlance(Tm, st) {
    const heat = st.heat || 0,
      hot = ['#ffe9a0', '#ffb347', '#ff6a3a'][heat],
      glow = ['#ffd56e', '#ff9a30', '#ff4a1a'][heat];
    P('hex', '#7f8a94', 0, 0.1, 0, 0.62, 0.1, 0.62);
    P('hex', '#98a4ae', 0, 0.22, 0, 0.5, 0.04, 0.5);
    P('tbox', STONE, 0, 0.62, 0, 0.26, 0.38, 0.26);
    P('cube', Tm.main, 0, 0.5, 0, 0.275, 0.05, 0.275);
    P('hex', '#8a8478', 0, 1.02, 0, 0.3, 0.04, 0.3);
    for (let i = 0; i < 3; i++) {
      pu();
      RY((i * TAU) / 3 + 0.5);
      P('pyr', GOLD, 0.24, 1.2, 0, 0.05, 0.16, 0.05);
      po();
    }
    const bob = Math.sin(st.t * 2.4 + st.seed) * 0.04,
      s = 0.2 + heat * 0.03 + (st.rec < 0.3 ? (0.3 - st.rec) * 0.12 : 0);
    pu();
    T(0, 1.42 + bob, 0);
    RY(st.t * (1.2 + heat * 1.6));
    P('ico', hot, 0, 0, 0, s, s * 1.6, s, undefined, 1, 0);
    po();
    const p = G3.wp(0, 1.42 + bob, 0);
    G3.bill(p[0], p[1], p[2], 0.55 + heat * 0.25, glow, 0.55 + heat * 0.15, 0, 0, 0, 1, 1);
  }
  // The Siege Lobber.
  function mortar(Tm, st) {
    P('hex', '#7f8a94', 0, 0.1, 0, 0.72, 0.1, 0.72);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.5;
      P('cube', '#a89a7a', Math.cos(a) * 0.62, 0.3, Math.sin(a) * 0.62, 0.16, 0.1, 0.12);
    }
    pu();
    T(0, 0.22, 0);
    RY(st.yaw || 0);
    P('cube', WOOD, 0, 0.08, 0, 0.32, 0.08, 0.32);
    const rc = st.rec < 0.3 ? (0.3 - st.rec) * 0.5 : 0;
    pu();
    T(0, 0.3 - rc * 0.3, 0);
    RX(0.55);
    P('thex', '#4a4d55', 0, 0.22, 0, 0.26, 0.3, 0.26);
    P('hex', '#3a3d44', 0, 0.54, 0, 0.24, 0.04, 0.24);
    P('hex', Tm.main, 0, 0.12, 0, 0.27, 0.035, 0.27);
    P('hex', '#15171c', 0, 0.585, 0, 0.16, 0.01, 0.16, undefined, 0, 0);
    if (st.rec < 0.2) {
      const p = G3.wp(0, 0.7, 0);
      G3.bill(p[0], p[1], p[2], 0.7 * (1 - st.rec / 0.2) + 0.2, '#ffe27a', 1 - st.rec / 0.2, 4, 0, st.t * 5, 1, 1);
    }
    po();
    po();
  }
  // The comeback Barricade: sharpened logs behind two beams, with the owner's colours.
  function barricade(Tm, st) {
    P('cube', '#6a4c30', 0, 0.06, 0, 1.0, 0.06, 0.2);
    for (let i = 0; i < 7; i++) {
      const x = -0.84 + i * 0.28,
        h = 0.36 + ((i * 7) % 3) * 0.05;
      P('hex', i % 2 ? WOOD : '#9a6c40', x, h, 0, 0.14, h, 0.14);
      P('cone', '#d9b48a', x, h * 2 + 0.1, 0, 0.13, 0.12, 0.13);
    }
    for (const y of [0.25, 0.58]) P('cube', DWOOD, 0, y, 0.14, 0.98, 0.05, 0.04);
    P('cube', Tm.main, 0, 0.42, 0.19, 0.2, 0.22, 0.015);
    P('cube', Tm.light, 0, 0.42, 0.21, 0.07, 0.07, 0.01);
  }
  // The bosses: one hulking golem, dressed three ways.
  const GOLEMS = {
    gravemaw: { a: '#ddd5c0', b: '#a89f8c', dk: '#4a4254', glow: '#a4ff6a' },
    cinderhulk: { a: '#4a3c40', b: '#33282c', dk: '#1e1618', glow: '#ff7a2a' },
    rimeheart: { a: '#a8cfe8', b: '#6f9cc0', dk: '#3f6486', glow: '#d6fbff' },
    golem: { a: '#7d5548', b: '#573a36', dk: '#2e1f20', glow: '#ff9a2e' },
  };
  function golem(id, st) {
    const g = GOLEMS[id],
      walk = st.mv > 0.1 ? Math.sin(st.w) : 0,
      br = Math.sin(st.t * 1.6) * 0.015;
    // arms: up while winding up, down hard on the hit
    const up = st.q > 0 ? Math.min(1, st.q * 1.3) : 0,
      hit = st.rec < 0.3 ? 1 - st.rec / 0.3 : 0;
    // legs
    for (const s of [-1, 1]) {
      const f = walk * s;
      P('box', g.b, s * 0.2, 0.17, f * 0.12, 0.12, 0.17, 0.13);
      P('box', g.dk, s * 0.21, 0.05, 0.04 + f * 0.14, 0.15, 0.055, 0.19);
    }
    pu();
    T(0, 0.36 + Math.abs(walk) * 0.02 + br, 0);
    RX(0.1 + hit * 0.3 - up * 0.15);
    P('ico', g.b, 0, 0.05, 0, 0.3, 0.2, 0.25);
    P('lo', g.a, 0, 0.36, 0.0, 0.42, 0.32, 0.32);
    // the core in its chest beats faster with every phase
    const beat = 0.075 + 0.015 * Math.sin(st.t * (3 + (st.heat || 0) * 3));
    P('ico', g.glow, 0, 0.36, 0.29, beat, beat * 1.2, 0.06, undefined, 1, 0);
    const cp = G3.wp(0, 0.36, 0.34);
    G3.bill(cp[0], cp[1], cp[2], 1.5 + (st.heat || 0) * 0.5, g.glow, 0.4, 0, 0, 0, 1, 1);
    if (id === 'golem') {
      // the card: seams of lava, a slab on its back, and a band in your colour
      P('cube', st.team.main, 0, 0.16, 0, 0.33, 0.045, 0.27);
      P('box', g.dk, 0, 0.55, -0.2, 0.34, 0.16, 0.16);
      for (const s of [-1, 1]) {
        pu();
        T(s * 0.17, 0.42, 0.29);
        RZ(s * 0.6);
        P('cube', g.glow, 0, 0, 0, 0.014, 0.11, 0.02, undefined, 1, 0);
        po();
      }
      for (let i = 0; i < 3; i++)
        P(
          'pyr',
          i === 1 ? '#ffd04a' : g.glow,
          -0.16 + i * 0.16,
          0.8,
          -0.2,
          0.07,
          0.13 + Math.abs(Math.sin(st.t * 5 + i * 2)) * 0.08,
          0.07,
          undefined,
          1,
          0,
        );
    }
    for (const s of [-1, 1]) {
      // shoulder, arm and fist
      pu();
      T(s * 0.44, 0.5, 0);
      P('ico', g.a, 0, 0.02, 0, 0.18, 0.17, 0.19);
      RX(-up * 2.5 - hit * 0.9 + walk * -s * 0.35);
      RZ(s * 0.16);
      P('box', g.b, s * 0.03, -0.2, 0, 0.085, 0.17, 0.1);
      P('lo', g.a, s * 0.04, -0.44, 0.03, 0.16, 0.16, 0.17);
      if (id === 'cinderhulk' || id === 'golem') P('cube', g.glow, s * 0.03, -0.24, 0.1, 0.03, 0.1, 0.012, undefined, 1, 0);
      po();
      if (id === 'rimeheart')
        for (let i = 0; i < 3; i++) {
          pu();
          T(s * (0.4 + i * 0.07), 0.62, -0.05 + i * 0.05);
          RZ(-s * (0.2 + i * 0.3));
          P('pyr', '#e6fbff', 0, 0.12, 0, 0.055, 0.17 - i * 0.03, 0.055, 0.92);
          po();
        }
    }
    // head
    pu();
    T(0, 0.7, 0.13);
    P('box', g.a, 0, 0.04, 0, 0.15, 0.13, 0.14);
    P('box', g.b, 0, -0.08, 0.03, 0.12, 0.05, 0.12);
    for (const s of [-1, 1]) P('cube', g.glow, s * 0.062, 0.045, 0.142, 0.033, 0.024, 0.008, undefined, 1, 0);
    P('cube', g.dk, 0, -0.025, 0.145, 0.08, 0.012, 0.006);
    if (id === 'gravemaw')
      for (const s of [-1, 1]) {
        pu();
        T(s * 0.13, 0.13, 0);
        RZ(-s * 0.75);
        P('pyr', '#f2ead6', 0, 0.14, 0, 0.045, 0.17, 0.045);
        po();
      }
    else if (id === 'cinderhulk')
      for (let i = 0; i < 3; i++) {
        const fl = 0.12 + Math.abs(Math.sin(st.t * 6 + i * 2)) * 0.09;
        P('pyr', i === 1 ? '#ffd04a' : g.glow, -0.08 + i * 0.08, 0.16 + fl * 0.5, 0, 0.05, fl, 0.05, undefined, 1, 0);
      }
    else if (id === 'rimeheart')
      for (let i = 0; i < 5; i++)
        P('pyr', '#e6fbff', -0.12 + i * 0.06, 0.2 + (i === 2 ? 0.06 : 0), 0, 0.028, 0.08 + (2 - Math.abs(i - 2)) * 0.04, 0.03);
    po();
    if (id === 'gravemaw')
      for (let i = 0; i < 3; i++)
        for (const s of [-1, 1]) {
          pu();
          T(s * 0.14, 0.22 + i * 0.12, 0.28);
          RZ(s * 0.25);
          P('cube', '#f6efdc', 0, 0, 0, 0.1, 0.022, 0.03);
          po();
        }
    if (id === 'cinderhulk')
      for (let i = 0; i < 4; i++) {
        pu();
        T((i % 2 ? 1 : -1) * 0.13, 0.35 + i * 0.09, -0.27);
        RX(-0.9);
        P('pyr', g.dk, 0, 0.1, 0, 0.07, 0.17, 0.07);
        po();
      }
    po();
  }
  // The Amber Well.
  function pump(Tm, st) {
    const k = Math.sin(st.t * 2.2) * 0.5 + 0.5;
    P('hex', '#7a6a56', 0, 0.08, 0, 0.75, 0.08, 0.75);
    for (const [x, z] of [
      [-0.45, -0.45],
      [0.45, -0.45],
      [-0.45, 0.45],
      [0.45, 0.45],
    ])
      P('cube', DWOOD, x, 0.55, z, 0.05, 0.45, 0.05);
    P('oct', '#ffb43c', 0, 0.65, 0, 0.4, 0.42, 0.4, 0.85, 0.35 + k * 0.25);
    P('oct', '#ffd56e', 0, 0.65 - 0.4 + (0.3 + k * 0.4) * 0.4, 0, 0.3, 0.02, 0.3, 0.9, 0.6);
    for (const y of [0.28, 1.04]) P('oct', '#6a4a2a', 0, y, 0, 0.44, 0.05, 0.44);
    P('pyr', Tm.main, 0, 1.25, 0, 0.5, 0.18, 0.5);
    pu();
    T(0.55, 0.95, 0);
    RZ(Math.sin(st.t * 2.2) * 0.35);
    P('cube', '#4a4d55', -0.2, 0, 0, 0.3, 0.03, 0.03);
    P('cube', '#4a4d55', 0, -0.2, 0, 0.03, 0.2, 0.03);
    po();
    P('cube', '#6a4a2a', 0, 0.2, 0.55, 0.06, 0.12, 0.12);
    P('pyr', '#ffb43c', 0, 0.06, 0.64, 0.04, -0.06, 0.04, undefined, 0.5);
  }
  // The Bone Tomb.
  function tomb(Tm, st) {
    const sh = st.spawnShake || 0;
    pu();
    T(Math.sin(st.t * 60) * sh * 0.04, 0, 0);
    P('hex', '#6f6656', 0, 0.08, 0, 0.7, 0.08, 0.6);
    P('cube', '#aaa597', 0, 0.55, -0.1, 0.34, 0.5, 0.11);
    P('pyr', '#aaa597', 0, 1.15, -0.1, 0.34, 0.12, 0.11);
    P('box', BONE, 0, 0.72, 0.03, 0.12, 0.12, 0.05);
    for (const sd of [-1, 1]) P('cube', '#2a1d2a', sd * 0.05, 0.74, 0.08, 0.03, 0.03, 0.01, undefined, 0, 0);
    P('cube', Tm.main, 0, 0.35, 0.02, 0.36, 0.05, 0.03);
    P('hex', '#efe6cc', 0.45, 0.2, 0.25, 0.05, 0.12, 0.05);
    const fl = 0.07 + Math.sin(st.t * 12) * 0.015;
    const p = G3.wp(0.45, 0.38, 0.25);
    G3.bill(p[0], p[1], p[2], fl * 2.5, Tm.glow, 0.8, 0, 0, 0, 1, 1);
    G3.bill(p[0], p[1], p[2], fl, '#fff3b0', 1, 2, 0, 0, 1, 1);
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7;
      P('cube', BONE, Math.cos(a) * 0.5, 0.1, Math.sin(a) * 0.4 + 0.1, 0.08, 0.03, 0.03);
    }
    po();
  }

  // ---------- the lava creatures
  const ROCK = { a: '#5a4648', b: '#3d2f34', dk: '#241b20', glow: '#ff7a2a', hot: '#ffd04a' };
  // A glowing crack: at x y z, turned by a.
  function crack(x, y, z, a, len, rx) {
    pu();
    T(x, y, z);
    if (rx) RX(rx);
    RZ(a);
    P('cube', ROCK.glow, 0, 0, 0, 0.014, len, 0.012, undefined, 1, 0);
    po();
  }
  // Little fire imp.
  function emberling(Tm, st) {
    const sw = Math.sin(st.w),
      run = st.mv > 0.1,
      hop = run ? Math.abs(sw) * 0.09 : Math.sin(st.t * 5 + st.seed) * 0.015,
      bite = st.q > 0.7 ? eIn((st.q - 0.7) / 0.3) : st.rec < 0.3 ? 1 - st.rec / 0.3 : 0;
    for (const s of [-1, 1])
      P('box', ROCK.dk, s * 0.11, 0.06 + (run ? Math.max(0, s * sw) * 0.08 : 0), run ? s * sw * 0.12 : 0.02, 0.07, 0.06, 0.1);
    pu();
    T(0, 0.34 + hop, bite * 0.14);
    RX(bite * 0.35 + (run ? 0.12 : 0));
    P('ico', '#ff8a2a', 0, 0, 0, 0.26, 0.25, 0.24, undefined, 0.75);
    P('box', ROCK.b, 0, -0.12, -0.02, 0.21, 0.1, 0.19);
    P('cube', Tm.main, 0, -0.04, 0, 0.225, 0.035, 0.21);
    for (const s of [-1, 1]) {
      pu();
      T(s * 0.24, -0.02, 0.02);
      RX(-0.5 - bite * 1.4 + (run ? s * sw * 0.7 : 0));
      RZ(s * 0.35);
      P('cube', ROCK.b, 0, -0.1, 0, 0.04, 0.1, 0.04);
      P('box', ROCK.glow, 0, -0.21, 0.01, 0.055, 0.05, 0.055, undefined, 0.6);
      po();
      P('cube', '#2a1410', s * 0.09, 0.07, 0.215, 0.035, 0.055, 0.02, undefined, 0, 0);
      P('cube', '#fff6c8', s * 0.09 + 0.012, 0.095, 0.235, 0.012, 0.014, 0.006, undefined, 1, 0);
    }
    P('cube', '#2a1410', 0, -0.035 - bite * 0.02, 0.225, 0.07, 0.018 + bite * 0.03, 0.02, undefined, 0, 0);
    for (let i = 0; i < 5; i++) {
      const c0 = i === 4,
        a = (i / 4) * TAU + 0.8,
        fl = (c0 ? 0.16 : 0.09) + Math.abs(Math.sin(st.t * 8 + i * 1.9 + st.seed)) * 0.05;
      P(
        'pyr',
        c0 ? ROCK.hot : i % 2 ? '#ff9a30' : '#ff5a1a',
        c0 ? 0 : Math.cos(a) * 0.12,
        0.2 + fl * 0.6,
        c0 ? -0.02 : Math.sin(a) * 0.12,
        0.085,
        fl,
        0.085,
        undefined,
        1,
        0,
      );
    }
    const p = G3.wp(0, 0.1, 0);
    G3.bill(p[0], p[1], p[2], 0.7, '#ff7a2a', 0.35, 0, 0, 0, 1, 1);
    po();
  }
  // Tortoise with a volcano for a shell.
  function slagback(Tm, st) {
    const run = st.mv > 0.1,
      g = st.w * 0.9,
      bite = st.q > 0.7 ? eIn((st.q - 0.7) / 0.3) : st.rec < 0.35 ? 1 - st.rec / 0.35 : 0,
      back = st.q > 0 && st.q <= 0.7 ? ease(st.q / 0.7) : 0;
    for (const [x, z, ph] of [
      [-0.3, 0.26, 0],
      [0.3, 0.26, Math.PI],
      [-0.3, -0.28, Math.PI],
      [0.3, -0.28, 0],
    ]) {
      pu();
      T(x, 0.26, z);
      RX(run ? Math.sin(g + ph) * 0.45 : 0);
      P('tbox', '#8a6a5a', 0, -0.13, 0, 0.12, 0.14, 0.13);
      P('cube', ROCK.dk, 0, -0.235, 0.05, 0.12, 0.03, 0.12);
      po();
    }
    const bob = run ? Math.abs(Math.sin(g)) * 0.03 : Math.sin(st.t * 2) * 0.01;
    pu();
    T(0, bob, 0);
    P('box', '#a07c66', 0, 0.3, 0, 0.36, 0.12, 0.44);
    P('cube', Tm.main, 0, 0.38, 0, 0.45, 0.045, 0.53);
    P('tbox', ROCK.a, 0, 0.55, -0.02, 0.44, 0.2, 0.5);
    P('tbox', ROCK.b, 0, 0.8, -0.04, 0.29, 0.12, 0.32);
    P('box', ROCK.glow, 0, 0.92, -0.04, 0.17, 0.02, 0.18, undefined, 1, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.78;
      P('pyr', ROCK.dk, Math.cos(a) * 0.36, 0.72, Math.sin(a) * 0.4 - 0.02, 0.09, 0.14, 0.09);
    }
    for (const s of [-1, 1]) {
      pu();
      T(s * 0.4, 0.54, 0);
      RZ(s * 0.24);
      crack(0, 0, 0.12, 0.3, 0.12);
      crack(0, 0, -0.16, -0.4, 0.11);
      P('cube', ROCK.glow, 0, 0.0, -0.02, 0.022, 0.016, 0.14, undefined, 1, 0);
      po();
    }
    crack(-0.13, 0.56, 0.45, 0.5, 0.12, -0.24);
    crack(0.12, 0.6, 0.44, -0.35, 0.1, -0.24);
    const fl = 0.1 + Math.abs(Math.sin(st.t * 5 + st.seed)) * 0.07;
    P('pyr', ROCK.hot, 0, 0.98, -0.04, 0.09, fl, 0.09, undefined, 1, 0);
    const p = G3.wp(0, 0.95, 0);
    G3.bill(p[0], p[1], p[2], 0.9, '#ff7a2a', 0.45, 0, 0, 0, 1, 1);
    // head
    pu();
    T(0, 0.4, 0.5 - back * 0.14 + bite * 0.24);
    RX(-0.1 + bite * 0.25);
    P('box', '#a07c66', 0, 0, -0.06, 0.12, 0.1, 0.16);
    P('box', '#b08a72', 0, 0.08, 0.14, 0.17, 0.14, 0.17);
    P('pyr', ROCK.dk, 0, 0.26, 0.12, 0.05, 0.09, 0.05);
    P('box', '#8a6a5a', 0, -0.03 - bite * 0.04, 0.17, 0.15, 0.045, 0.16);
    P('pyr', '#e8dcc0', 0, 0.03, 0.33, 0.05, -0.08, 0.04);
    for (const s of [-1, 1]) {
      P('cube', '#ffd84a', s * 0.095, 0.11, 0.315, 0.03, 0.03, 0.012, undefined, 0.6, 0);
      P('cube', '#241a18', s * 0.09, 0.105, 0.325, 0.012, 0.022, 0.01, undefined, 0, 0);
      pu();
      T(s * 0.095, 0.155, 0.31);
      RZ(s * 0.35);
      P('cube', '#6a4e42', 0, 0, 0, 0.05, 0.015, 0.03);
      po();
    }
    po();
    P('pyr', '#8a6a5a', 0, 0.32, -0.56, 0.06, 0.07, 0.12);
    po();
  }
  // Long, low and quick.
  function salamander(Tm, st) {
    const run = st.mv > 0.1,
      g = st.w * 1.4,
      wag = Math.sin(run ? g : st.t * 2 + st.seed) * (run ? 0.3 : 0.12),
      bite = st.q > 0.7 ? eIn((st.q - 0.7) / 0.3) : st.rec < 0.35 ? 1 - st.rec / 0.35 : 0;
    const A = '#d8452a',
      B = '#a82c22',
      C = '#ffc05a';
    for (const [x, z, ph] of [
      [-1, 0.28, 0],
      [1, 0.28, Math.PI],
      [-1, -0.24, Math.PI],
      [1, -0.24, 0],
    ]) {
      const f = run ? Math.sin(g + ph) : 0;
      pu();
      T(x * 0.2, 0.22, z);
      RY(f * 0.5 * x);
      P('box', B, x * 0.12, 0, 0, 0.13, 0.06, 0.07);
      P('cube', B, x * 0.23, -0.1, 0.02, 0.05, 0.11, 0.055);
      P('box', '#2e1f20', x * 0.24, -0.19, 0.06, 0.075, 0.03, 0.1);
      po();
    }
    pu();
    T(0, 0.27, 0);
    P('box', A, 0, 0.03, 0.16, 0.2, 0.13, 0.26);
    P('box', C, 0, -0.06, 0.12, 0.15, 0.07, 0.3);
    P('box', A, 0, 0.02, -0.24, 0.17, 0.12, 0.2);
    P('cube', Tm.main, 0, 0.13, 0.0, 0.21, 0.05, 0.16);
    P('cube', GOLD, 0, 0.09, 0.0, 0.214, 0.014, 0.165);
    for (const s of [-1, 1]) for (const z of [0.3, -0.28]) P('box', '#2e1f20', s * 0.15, 0.07, z, 0.05, 0.05, 0.06);
    // tail, each piece bending a little more
    pu();
    T(0, 0.02, -0.4);
    for (let i = 0; i < 4; i++) {
      RY(wag * 0.7);
      P('box', i % 2 ? '#2e1f20' : A, 0, 0, -0.1, 0.12 - i * 0.025, 0.09 - i * 0.018, 0.12);
      T(0, 0.012, -0.19);
    }
    P('pyr', ROCK.hot, 0, 0.1, 0, 0.07, 0.15 + Math.abs(Math.sin(st.t * 7)) * 0.06, 0.07, undefined, 1, 0);
    po();
    // the burning crest
    for (let i = 0; i < 5; i++) {
      const fl = 0.08 + (i === 1 || i === 2 ? 0.035 : 0) + Math.abs(Math.sin(st.t * 7 + i * 1.7)) * 0.04;
      P('pyr', i % 2 ? ROCK.hot : '#ff8a2a', 0, 0.16 + fl * 0.6, 0.34 - i * 0.16, 0.05, fl, 0.07, undefined, 1, 0);
    }
    pu();
    T(0, 0.08, 0.42 + bite * 0.12);
    RX(-0.12 - (bite ? 0.2 : 0));
    RY(-wag * 0.5);
    P('box', A, 0, 0.05, 0.1, 0.2, 0.1, 0.19);
    P('box', A, 0, 0.02, 0.29, 0.14, 0.065, 0.1);
    pu();
    T(0, -0.03, 0.06);
    RX(0.06 + bite * 0.5);
    P('box', C, 0, -0.02, 0.15, 0.16, 0.035, 0.17);
    po();
    for (const s of [-1, 1]) {
      P('box', '#2e1f20', s * 0.14, 0.13, 0.13, 0.065, 0.065, 0.07);
      P('cube', '#ffe27a', s * 0.15, 0.145, 0.205, 0.04, 0.035, 0.012, undefined, 0.8, 0);
      P('cube', '#1a0f10', s * 0.15, 0.145, 0.218, 0.012, 0.03, 0.008, undefined, 0, 0);
      P('cube', '#4a1a18', s * 0.05, 0.05, 0.39, 0.016, 0.014, 0.01, undefined, 0, 0);
    }
    po();
    const p = G3.wp(0, 0.25, 0);
    G3.bill(p[0], p[1], p[2], 0.8, '#ff7a2a', 0.28, 0, 0, 0, 1, 1);
    po();
  }
  // The burning bird.
  function phoenix(Tm, st) {
    const f = Math.sin(st.t * 6.5 + st.seed),
      dive = st.q > 0.72 ? eIn((st.q - 0.72) / 0.28) * 0.18 : st.rec < 0.3 ? (1 - st.rec / 0.3) * 0.18 : 0;
    pu();
    T(0, -f * 0.04, dive);
    RX(-0.4 + dive * 2);
    P('ico', '#e8502a', 0, 0, 0, 0.2, 0.2, 0.29);
    P('ico', '#ffb03a', 0, -0.05, 0.08, 0.15, 0.15, 0.22, undefined, 0.3);
    P('cube', Tm.main, 0, 0.1, 0.18, 0.13, 0.04, 0.1);
    for (const s of [-1, 1]) {
      // each wing in two parts, with feathers going from red to yellow
      pu();
      T(s * 0.13, 0.08, 0.02);
      RZ(s * (0.3 + f * 0.5));
      RX(-0.55);
      S(1.25, 1, 1.35);
      P('wedge', '#c93a22', s * 0.2, 0, 0.02, 0.2, 0.022, 0.19);
      for (let i = 0; i < 3; i++)
        P('cube', '#ff8a2a', s * (0.1 + i * 0.12), -0.006, -0.2 - i * 0.012, 0.052, 0.012, 0.13, undefined, 0.5);
      T(s * 0.38, 0, 0);
      RZ(s * f * 0.4);
      P('wedge', '#e8602a', s * 0.17, 0, 0.0, 0.18, 0.018, 0.16);
      for (let i = 0; i < 4; i++) {
        pu();
        T(s * (0.06 + i * 0.1), -0.004, -0.14);
        RY(-s * i * 0.2);
        P('cube', i > 1 ? '#ffe27a' : '#ffb03a', 0, 0, -0.11, 0.042, 0.01, 0.16, undefined, 0.8);
        po();
      }
      po();
    }
    for (let i = -1; i <= 1; i++) {
      pu();
      T(i * 0.05, 0, -0.24);
      RY(i * 0.32 + Math.sin(st.t * 3 + i) * 0.08);
      RX(-0.2 + Math.sin(st.t * 3 + 1) * 0.1);
      P('cube', i ? '#ff8a2a' : '#ffb03a', 0, 0, -0.24, 0.045, 0.012, 0.26, undefined, 0.5);
      P('ico', '#ffe27a', 0, 0.005, -0.52, 0.065, 0.02, 0.09, undefined, 1);
      po();
    }
    pu();
    T(0, 0.2, 0.26);
    P('box', '#e8502a', 0, 0, 0, 0.12, 0.13, 0.13);
    P('box', '#ffb03a', 0, -0.04, 0.05, 0.1, 0.07, 0.1);
    pu();
    T(0, 0, 0.13);
    RX(Math.PI / 2 + 0.25);
    P('pyr', '#ffe9b0', 0, 0.08, 0, 0.045, 0.1, 0.05);
    po();
    for (const s of [-1, 1]) {
      P('cube', '#fff6d0', s * 0.085, 0.045, 0.125, 0.028, 0.028, 0.012, undefined, 0.9, 0);
      P('cube', '#1a0f10', s * 0.08, 0.043, 0.138, 0.012, 0.02, 0.008, undefined, 0, 0);
    }
    for (let i = 0; i < 3; i++) {
      pu();
      T(0, 0.12, 0.04 - i * 0.07);
      RX(-0.35 - i * 0.35);
      P(
        'pyr',
        i === 1 ? ROCK.hot : '#ff8a2a',
        0,
        0.09,
        0,
        0.035,
        0.13 + Math.abs(Math.sin(st.t * 7 + i * 2)) * 0.04,
        0.03,
        undefined,
        1,
        0,
      );
      po();
    }
    po();
    const p = G3.wp(0, 0, 0);
    G3.bill(p[0], p[1], p[2], 1.1, '#ff8a2a', 0.4, 0, 0, 0, 1, 1);
    po();
  }
  // A straw man on a pole, with a target on his chest.
  function dummy(Tm, st) {
    const w = Math.sin(st.t * 1.7 + st.seed) * 0.03;
    P('cyl', '#8a5a34', 0, 0.06, 0, 0.3, 0.06, 0.3);
    P('cyl', '#7a4a2a', 0, 0.4, 0, 0.06, 0.4, 0.06);
    pu();
    T(0, 0.55, 0);
    RZ(w);
    P('cyl', '#8a5a34', 0, 0.42, -0.02, 0.05, 0.05, 0.05);
    pu();
    T(0, 0.4, 0);
    RZ(Math.PI / 2);
    P('cyl', '#8a5a34', 0, 0, 0, 0.05, 0.6, 0.05);
    po();
    P('tbox', '#e0b450', 0, 0.25, 0, 0.3, 0.34, 0.22);
    P('cube', '#a8743a', 0, 0.04, 0, 0.27, 0.035, 0.2);
    for (const s of [-1, 1]) {
      P('box', '#e0b450', s * 0.46, 0.4, 0, 0.16, 0.1, 0.1);
      P('pyr', '#f0cc70', s * 0.64, 0.4, 0, 0.07, 0.12, 0.07);
    }
    pu();
    T(0, 0.28, 0.2);
    RX(Math.PI / 2);
    P('oct', '#fff4e3', 0, 0, 0, 0.2, 0.025, 0.2);
    P('oct', '#e8604c', 0, 0.02, 0, 0.14, 0.025, 0.14);
    P('oct', '#fff4e3', 0, 0.04, 0, 0.07, 0.025, 0.07);
    po();
    P('box', '#d8b48a', 0, 0.8, 0, 0.19, 0.2, 0.18);
    for (const s of [-1, 1]) P('cube', '#3a2a20', s * 0.07, 0.83, 0.18, 0.028, 0.035, 0.012, undefined, 0, 0);
    P('cube', '#3a2a20', 0, 0.71, 0.18, 0.07, 0.014, 0.012, undefined, 0, 0);
    P('cyl', Tm.main, 0, 0.97, 0, 0.3, 0.025, 0.3);
    P('cone', Tm.main, 0, 1.13, 0, 0.17, 0.16, 0.17);
    po();
  }
  // Its egg, in a nest of embers. st.heat 0..1 is how close it is to hatching.
  function egg(Tm, st) {
    const h = st.heat || 0,
      sh = Math.sin(st.t * (14 + h * 22)) * 0.09 * h;
    P('hex', ROCK.dk, 0, 0.05, 0, 0.44, 0.05, 0.44);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      pu();
      T(Math.cos(a) * 0.33, 0.13, Math.sin(a) * 0.33);
      RY(-a + 1.2);
      RZ(0.35);
      P('box', i % 2 ? ROCK.b : '#6a4a2a', 0, 0, 0, 0.17, 0.045, 0.06);
      po();
    }
    P('cube', Tm.main, 0, 0.09, 0.42, 0.09, 0.05, 0.03);
    pu();
    T(0, 0.14, 0);
    RZ(sh);
    P('ico', '#f0713a', 0, 0.3, 0, 0.26, 0.34, 0.26, undefined, 0.25 + h * 0.5);
    P('ico', '#ffb84a', 0, 0.2, 0, 0.24, 0.2, 0.24, undefined, 0.4 + h * 0.5);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.3;
      pu();
      RY(a);
      T(0, 0.36 + (i % 2) * 0.1, 0.235 - (i % 2) * 0.03);
      RZ(i % 2 ? 0.7 : -0.6);
      P('cube', '#fff0b0', 0, 0, 0, 0.012, 0.03 + h * 0.08, 0.012, undefined, 1, 0);
      po();
    }
    po();
    const p = G3.wp(0, 0.4, 0);
    G3.bill(p[0], p[1], p[2], 0.8 + h * 0.6, '#ff8a2a', 0.35 + h * 0.4, 0, 0, 0, 1, 1);
  }
  // The Batmother, with two bats that never leave her.
  function batmother(Tm, st) {
    humanoid(look('batmother', Tm), st);
    for (let i = 0; i < 2; i++) {
      const a = st.t * 1.8 + i * Math.PI + st.seed;
      pu();
      T(Math.cos(a) * 0.55, 0.95 + Math.sin(st.t * 2.6 + i * 2) * 0.14, Math.sin(a) * 0.55);
      RY(-a);
      S(0.5, 0.5, 0.5);
      bats(Tm, Object.assign({}, st, { q: 0, rec: 1, seed: i * 2 }));
      po();
    }
  }

  // ---------- dispatcher: draws at current matrix (feet at origin, facing +Z)
  function unit(id, st) {
    const Tm = st.team;
    switch (id) {
      case 'bats':
        bats(Tm, st);
        break;
      case 'whelp':
        whelp(Tm, st);
        break;
      case 'skybomber':
        skybomber(Tm, st);
        break;
      case 'cannon':
        cannon(Tm, st);
        break;
      case 'tomb':
        tomb(Tm, st);
        break;
      case 'gargoyle':
        gargoyle(Tm, st);
        break;
      case 'sprite':
        sprite(Tm, st);
        break;
      case 'ramcrew':
        ramcrew(Tm, st);
        break;
      case 'mortar':
        mortar(Tm, st);
        break;
      case 'sunlance':
        sunlance(Tm, st);
        break;
      case 'wall':
        barricade(Tm, st);
        break;
      case 'gravemaw':
      case 'cinderhulk':
      case 'rimeheart':
      case 'golem':
        golem(id, st);
        break;
      case 'emberlings':
        emberling(Tm, st);
        break;
      case 'slagback':
        slagback(Tm, st);
        break;
      case 'salamander':
        salamander(Tm, st);
        break;
      case 'phoenix':
        phoenix(Tm, st);
        break;
      case 'dummy':
        dummy(Tm, st);
        break;
      case 'egg':
        egg(Tm, st);
        break;
      case 'batmother':
        batmother(Tm, st);
        break;
      case 'pump':
        pump(Tm, st);
        break;
      case 'lancer': {
        const top = horse(Tm, st);
        pu();
        T(0, top - 0.32, -0.02);
        humanoid(look('lancer', Tm), Object.assign({}, st, { mv: 0 }));
        po();
        break;
      }
      case 'boar': {
        const top = boarMount(Tm, st);
        pu();
        T(0, top - 0.3, -0.06);
        humanoid(look('boar', Tm), Object.assign({}, st, { mv: 0 }));
        po();
        break;
      }
      default:
        humanoid(look(id, Tm), st);
    }
  }

  // ---------- towers (hexagonal / square keeps with pyramid roofs)
  const ST1 = '#d4ccbd',
    ST2 = '#b9b0a1',
    ST3 = '#9a917f',
    ROOFD = '#4a3a30';
  // Waving banner.
  function banner(Tm, st, x, y, z, w, h, ph) {
    const wv = Math.sin(st.t * 2.6 + ph + st.seed) * 0.12;
    pu();
    T(x, y, z);
    RX(wv * 0.25);
    G3.mat('banner');
    G3.part('cube', Tm.main, 0, -h * 0.5, 0.02, w, h * 0.5, 0.025);
    G3.part('pyr', Tm.main, 0, -h - 0.08, 0.02, w, -0.12, 0.025);
    G3.part('cube', GOLD, 0, -h * 0.45, 0.05, w * 0.35, w * 0.35, 0.01);
    G3.part('cube', DWOOD, 0, 0.02, 0.02, w * 1.15, 0.03, 0.03);
    po();
  }
  // Side tower, with its archer on top.
  function princessTower(Tm, st, faceZ) {
    P('hex', ST3, 0, 0.06, 0, 1.5, 0.08, 1.5);
    P('thex', ST1, 0, 0.7, 0, 1.2, 0.64, 1.2);
    P('hex', ST2, 0, 0.36, 0, 1.17, 0.06, 1.17);
    P('hex', ST2, 0, 0.86, 0, 1.08, 0.05, 1.08);
    P('hex', Tm.main, 0, 1.3, 0, 1.08, 0.05, 1.08);
    for (let i = 0; i < 6; i++) {
      if (i === 1) continue;
      const a = (i / 6) * TAU + Math.PI / 6;
      pu();
      T(Math.cos(a) * 1.08, 1.02, Math.sin(a) * 1.08);
      RY(-a + Math.PI / 2);
      P('cube', '#2a2230', 0, 0, 0, 0.07, 0.14, 0.03, undefined, 0, 0);
      P('pyr', '#2a2230', 0, 0.17, 0, 0.07, 0.04, 0.03, undefined, 0, 0);
      po();
    }
    P('hex', ST1, 0, 1.43, 0, 1.3, 0.09, 1.3);
    P('hex', '#8a6a48', 0, 1.53, 0, 1.12, 0.01, 1.12);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      pu();
      T(Math.cos(a) * 1.13, 1.66, Math.sin(a) * 1.13);
      RY(-a);
      P('cube', ST2, 0, 0, 0, 0.17, 0.14, 0.3);
      P('pyr', Tm.main, 0, 0.2, 0, 0.17, 0.06, 0.3);
      po();
    }
    pu();
    RY(faceZ > 0 ? 0 : Math.PI);
    P('cube', '#4a3424', 0, 0.38, 1.06, 0.24, 0.3, 0.04);
    P('pyr', '#4a3424', 0, 0.76, 1.06, 0.24, 0.08, 0.04);
    banner(Tm, st, -0.62, 1.22, 0.92, 0.17, 0.42, 0);
    banner(Tm, st, 0.62, 1.22, 0.92, 0.17, 0.42, 1);
    po();
    if (!st.dead) {
      pu();
      T(0, 1.52, 0);
      RY(st.aimYaw || 0);
      S(0.95, 0.95, 0.95);
      humanoid(
        {
          team: Tm,
          skin: '#f8d4b6',
          hair: '#ffd36e',
          top: Tm.main,
          pants: Tm.dark,
          boot: '#4a3326',
          helm: 'tiara',
          weapon: 'bow',
          ponytail: true,
          blush: true,
        },
        st,
      );
      po();
    }
  }
  // King tower, with the king on top.
  function kingTower(Tm, st, faceZ) {
    P('cube', ST3, 0, 0.07, 0, 2.05, 0.1, 2.05);
    P('ibox', ST2, 0, 0.32, 0, 1.68, 0.18, 1.68);
    P('tbox', ST1, 0, 1.08, 0, 1.68, 0.62, 1.68);
    P('cube', Tm.main, 0, 1.72, 0, 1.4, 0.05, 1.4);
    P('cube', ST1, 0, 1.86, 0, 1.6, 0.1, 1.6);
    P('cube', '#8a6a48', 0, 1.965, 0, 1.4, 0.01, 1.4);
    for (let i = -3; i <= 3; i++) P('cube', '#6f5238', i * 0.4, 1.972, 0, 0.012, 0.006, 1.38);
    P('oct', '#9a6a3e', -1.05, 2.2, -1.05, 0.18, 0.24, 0.18);
    P('oct', '#4a4d55', -1.05, 2.3, -1.05, 0.185, 0.02, 0.185);
    P('cube', '#b07b48', 1.02, 2.15, -1.02, 0.2, 0.18, 0.2);
    P('cube', '#7a5028', 1.02, 2.15, -1.02, 0.205, 0.03, 0.205);
    P('cube', '#b07b48', 1.05, 2.15, -0.55, 0.15, 0.18, 0.15);
    for (let i = -2; i <= 2; i++) {
      const x = i * 0.58;
      for (const [px, pz] of [
        [x, 1.5],
        [x, -1.5],
        [1.5, x],
        [-1.5, x],
      ])
        P('cube', ST2, px, 2.1, pz, 0.17, 0.14, 0.17);
    }
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        P('cube', ST1, sx * 1.62, 1.1, sz * 1.62, 0.36, 1.1, 0.36);
        P('cube', ST2, sx * 1.62, 2.24, sz * 1.62, 0.42, 0.06, 0.42);
        G3.mat('roof');
        G3.part('pyr', Tm.main, sx * 1.62, 2.64, sz * 1.62, 0.44, 0.36, 0.44);
        G3.part('pyr', Tm.dark, sx * 1.62, 2.64, sz * 1.62, 0.445, 0.362, 0.2);
        P('pyr', GOLD, sx * 1.62, 3.08, sz * 1.62, 0.05, 0.1, 0.05);
      }
    pu();
    if (faceZ < 0) RY(Math.PI);
    P('cube', '#4a3424', 0, 0.52, 1.72, 0.42, 0.44, 0.04);
    P('pyr', '#4a3424', 0, 1.09, 1.72, 0.42, 0.14, 0.04);
    P('cube', ST2, 0, 1.28, 1.72, 0.52, 0.06, 0.05);
    banner(Tm, st, -0.95, 1.55, 1.72, 0.24, 0.55, 0);
    banner(Tm, st, 0.95, 1.55, 1.72, 0.24, 0.55, 1);
    po();
    pu();
    T(0, 1.98, -0.25 * faceZ);
    const asleep = !st.awake;
    pu();
    RY(faceZ > 0 ? 0 : Math.PI);
    if (asleep) {
      RX(0.18 + Math.sin(st.t * 1.5) * 0.05);
    }
    humanoid(
      {
        team: Tm,
        skin: '#f6c49b',
        hair: '#f0f0f0',
        robe: Tm.main,
        robeTrim: GOLD,
        beard: '#f5f5f5',
        weapon: 'fists',
        scale: 1.15,
        headR: 0.22,
        cape: Tm.dark,
        helm: 'crown',
        sleeve: Tm.main,
      },
      Object.assign({}, st, { q: 0, rec: 1, mv: 0 }),
    );
    po();
    if (asleep) {
      const z = (st.t * 0.6) % 1;
      const p = G3.wp(0.3 + z * 0.2, 1.7 + z * 0.6, 0);
      G3.bill(p[0], p[1], p[2], 0.1 + z * 0.1, '#ffffff', 1 - z, 3, 0, 0.6, 1, 0);
    }
    po();
    if (!asleep) {
      pu();
      T(0, 2.2, 0.75 * faceZ);
      RY(st.aimYaw || 0);
      const rc = st.rec < 0.25 ? (0.25 - st.rec) * 0.6 : 0;
      P('cube', WOOD, 0, 0, 0, 0.3, 0.12, 0.3);
      pu();
      T(0, 0.2, -rc);
      RX(Math.PI / 2 - 0.1);
      P('oct', '#3d3f46', 0, 0.2, 0, 0.15, 0.45, 0.15);
      P('oct', '#2e3036', 0, 0.64, 0, 0.18, 0.05, 0.18);
      P('oct', GOLD, 0, 0, 0, 0.16, 0.04, 0.16);
      if (st.rec < 0.15) {
        const p = G3.wp(0, 0.9, 0);
        G3.bill(p[0], p[1], p[2], 0.6 * (1 - st.rec / 0.15) + 0.2, '#ffe27a', 1 - st.rec / 0.15, 4, 0, st.t * 5, 1, 1);
      }
      po();
      po();
    }
  }
  // Rubble where a tower stood.
  function ruins(king, Tm, seed) {
    let s = seed * 9301 + 49297;
    const rnd = () => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
    if (king) P('cube', ST3, 0, 0.07, 0, 2.0, 0.1, 2.0);
    else P('hex', ST3, 0, 0.06, 0, 1.5, 0.08, 1.5);
    const R = king ? 1.5 : 1.1;
    if (king) P('tbox', ST2, 0, 0.3, 0, R, 0.25, R);
    else P('thex', ST2, 0, 0.3, 0, R, 0.25, R);
    for (let i = 0; i < 10; i++) {
      const a = rnd() * TAU,
        d = rnd() * R;
      pu();
      T(Math.cos(a) * d, 0.55 + rnd() * 0.2, Math.sin(a) * d);
      RY(rnd() * 3);
      RZ((rnd() - 0.5) * 0.6);
      P('cube', rnd() < 0.5 ? ST1 : ST2, 0, 0, 0, 0.16 + rnd() * 0.14, 0.1 + rnd() * 0.08, 0.14 + rnd() * 0.1);
      po();
    }
    pu();
    T(0.3, 0.55, 0.2);
    RZ(0.5);
    P('cube', DWOOD, 0, 0.4, 0, 0.025, 0.45, 0.025);
    P('cube', Tm.main, 0.2, 0.7, 0, 0.18, 0.12, 0.015);
    po();
  }

  // ---------- props (Firewatch silhouettes: layered pines, faceted canopies, chunky rocks)
  // One piece of scenery: trees, rocks, cacti, crystals, columns and so on. `kind` picks which; SC in render.js lists
  // what each arena uses.
  function tree(kind, s, seed) {
    pu();
    S(s, s, s);
    RY(seed * 0.7);
    const v = (seed * 37) % 5;
    if (kind === 'pine') {
      P('tbox', '#5a3d28', 0, 0.3, 0, 0.1, 0.3, 0.1);
      G3.mat('leaf');
      const cs = ['#2f6f52', '#357a58', '#2a6449'];
      for (let k = 0; k < 3; k++)
        G3.part('cone', cs[(k + v) % 3], 0, 0.85 + k * 0.5, 0, 0.78 - k * 0.2, 0.55 - k * 0.04, 0.78 - k * 0.2);
    } else if (kind === 'mush') {
      P('hex', '#f1e8d0', 0, 0.3, 0, 0.1, 0.3, 0.1);
      P('cone', seed % 2 ? '#e0453a' : '#b04ad0', 0, 0.72, 0, 0.48, 0.2, 0.48);
      P('cube', '#ffffff', 0.15, 0.82, 0.15, 0.06, 0.03, 0.06);
    } else if (kind === 'cactus') {
      P('oct', '#5fa84e', 0, 0.6, 0, 0.17, 0.6, 0.17);
      P('pyr', '#5fa84e', 0, 1.26, 0, 0.17, 0.06, 0.17);
      pu();
      T(0.25, 0.7, 0);
      P('cube', '#5fa84e', 0, 0, 0, 0.09, 0.09, 0.09);
      P('oct', '#58a048', 0.08, 0.25, 0, 0.09, 0.25, 0.09);
      po();
    } else if (kind === 'rock') {
      G3.mat('rock');
      pu();
      RY(v);
      G3.part('lo', '#8d877c', 0, 0.22, 0, 0.55, 0.38, 0.48);
      G3.part('lo', '#a39d92', 0.32, 0.3, 0.18, 0.28, 0.24, 0.26);
      po();
    } else if (kind === 'hay') {
      pu();
      T(0, 0.4, 0);
      RZ(Math.PI / 2);
      P('oct', '#e8c35a', 0, 0, 0, 0.4, 0.45, 0.4);
      po();
    } else if (kind === 'cloud') {
      P('lo', '#ffffff', 0, 0.4, 0, 0.6, 0.35, 0.5);
      P('lo', '#ffffff', 0.45, 0.35, 0, 0.4, 0.28, 0.4);
    } else if (kind === 'bones') {
      P('box', BONE, 0, 0.25, 0, 0.25, 0.22, 0.25);
      P('cube', '#8a857a', 0.5, 0.5, 0, 0.12, 0.5, 0.07);
      P('cube', '#8a857a', 0.5, 0.75, 0, 0.3, 0.06, 0.07);
    } else if (kind === 'anvil') {
      P('cube', '#4a4d52', 0, 0.45, 0, 0.45, 0.1, 0.2);
      P('tbox', '#4a4d52', 0, 0.2, 0, 0.2, 0.2, 0.15);
    } else if (kind === 'bush') {
      const hs = v % 2 ? ['#5f9a48', '#4f8a3e'] : ['#6aa84f', '#558f40'];
      P('lo', hs[0], 0, 0.28, 0, 0.42, 0.32, 0.38);
      P('lo', hs[1], 0.28, 0.22, 0.1, 0.26, 0.22, 0.26);
      P('lo', hs[0], -0.22, 0.2, -0.08, 0.24, 0.2, 0.22);
    } else if (kind === 'tuft') {
      for (let i = 0; i < 4; i++) {
        const a = i * 1.7 + v;
        pu();
        T(Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1);
        RZ(Math.cos(a) * 0.35);
        RX(Math.sin(a) * 0.35);
        P('pyr', i % 2 ? '#5d9a45' : '#76b356', 0, 0.16, 0, 0.035, 0.16, 0.035);
        po();
      }
    } else if (kind === 'flower') {
      const fc = ['#f2c14e', '#ffffff', '#e8604c', '#c98ae6', '#ffb3c8'][v];
      P('cube', '#4f8a3e', 0, 0.1, 0, 0.012, 0.1, 0.012);
      for (let i = 0; i < 4; i++) P('cube', fc, Math.cos(i * 1.57) * 0.05, 0.21, Math.sin(i * 1.57) * 0.05, 0.035, 0.012, 0.035);
      P('cube', '#f2c14e', 0, 0.22, 0, 0.025, 0.015, 0.025);
    } else if (kind === 'stump') {
      P('oct', '#7a5230', 0, 0.16, 0, 0.22, 0.16, 0.22);
      P('oct', '#d9b07a', 0, 0.325, 0, 0.18, 0.006, 0.18);
      P('cube', '#6a4428', 0.2, 0.05, 0.1, 0.12, 0.04, 0.05);
    } else if (kind === 'log') {
      pu();
      T(0, 0.17, 0);
      RZ(Math.PI / 2);
      P('oct', '#7a5230', 0, 0, 0, 0.17, 0.7, 0.17);
      P('oct', '#d9b07a', 0, 0.705, 0, 0.14, 0.005, 0.14);
      P('oct', '#d9b07a', 0, -0.705, 0, 0.14, 0.005, 0.14);
      po();
      P('lo', '#5f9a48', 0.35, 0.3, 0.05, 0.12, 0.1, 0.12);
    } else if (kind === 'fence') {
      for (const x of [-0.8, 0, 0.8]) P('cube', '#8a6440', x, 0.3, 0, 0.05, 0.3, 0.05);
      P('cube', '#a87a4a', 0, 0.42, 0, 0.85, 0.035, 0.025);
      P('cube', '#a87a4a', 0, 0.22, 0, 0.85, 0.035, 0.025);
    } else if (kind === 'reeds') {
      for (let i = 0; i < 6; i++) {
        const a = i * 1.1 + v;
        pu();
        T(Math.cos(a) * 0.15, 0, Math.sin(a) * 0.12);
        RZ(Math.cos(a * 3) * 0.12);
        P('cube', '#6a8a3e', 0, 0.3 + (i % 3) * 0.06, 0, 0.012, 0.3 + (i % 3) * 0.06, 0.012);
        if (i % 2) P('cube', '#6a4a2a', 0, 0.6 + (i % 3) * 0.12, 0, 0.025, 0.07, 0.025);
        po();
      }
    } else if (kind === 'crystal') {
      for (let i = 0; i < 3; i++) {
        pu();
        T((i - 1) * 0.18, 0, (i % 2) * 0.12);
        RZ((i - 1) * 0.3);
        P(
          'pyr',
          i === 1 ? '#c6a0ff' : '#9a7ae0',
          0,
          0.35 + (i === 1 ? 0.15 : 0),
          0,
          0.09,
          0.35 + (i === 1 ? 0.15 : 0),
          0.09,
          undefined,
          0.35,
        );
        po();
      }
    } else if (kind === 'crate') {
      P('cube', '#b07b48', 0, 0.25, 0, 0.25, 0.25, 0.25);
      P('cube', '#7a5028', 0, 0.25, 0, 0.26, 0.04, 0.26);
      P('cube', '#b07b48', 0.15, 0.62, 0.05, 0.13, 0.13, 0.13);
    } else if (kind === 'barrel') {
      P('oct', '#9a6a3e', 0, 0.3, 0, 0.2, 0.3, 0.2);
      for (const y of [0.1, 0.5]) P('oct', '#4a4d55', 0, y, 0, 0.205, 0.025, 0.205);
    } else if (kind === 'mesa') {
      P('tbox', '#b8603e', 0, 2.5, 0, 3.2, 2.5, 2.4);
      P('cube', '#d0784a', 0, 5.05, 0, 2.55, 0.08, 1.9);
      P('cube', '#9a4a32', 0, 1.6, 0, 3.0, 0.15, 2.25);
    } else if (kind === 'mountain') {
      const rc = ['#7a8a9a', '#6a7a8a', '#8a8070'][v % 3];
      P('pyr', rc, 0, 6, 0, 6, 6, 5);
      pu();
      T(0, 9.2, 0);
      P('pyr', '#f4f6fa', 0, 0, 0, 1.95, 2.8, 1.62);
      po();
      P('pyr', Art.shade(rc, -0.15), 3.5, 3.5, 1, 3.5, 3.5, 3);
    } else if (kind === 'icicle') {
      for (let i = 0; i < 3; i++)
        P('pyr', '#e6f6ff', (i - 1) * 0.2, 0.3 + (i % 2) * 0.15, (i % 2) * 0.1, 0.1, 0.3 + (i % 2) * 0.15, 0.1);
    } else if (kind === 'ember') {
      P('lo', '#3a2a2a', 0, 0.25, 0, 0.45, 0.3, 0.4);
      P('cube', '#ff8a3c', 0.1, 0.42, 0.05, 0.12, 0.02, 0.06, undefined, 1);
      P('cube', '#ffb43c', -0.12, 0.38, -0.1, 0.08, 0.02, 0.1, undefined, 1);
    } else if (kind === 'palm') {
      let y = 0;
      for (let k = 0; k < 5; k++) {
        P('oct', k % 2 ? '#a8784a' : '#8a6038', 0.06 * k * k * 0.25, y + 0.22, 0, 0.12 - k * 0.012, 0.23, 0.12 - k * 0.012);
        y += 0.44;
      }
      pu();
      T(0.25, y, 0);
      for (let i = 0; i < 6; i++) {
        pu();
        RY((i * TAU) / 6);
        RZ(-0.55);
        P('wedge', i % 2 ? '#4f9a3e' : '#6ab04f', 0.55, 0, 0, 0.6, 0.02, 0.16);
        po();
      }
      P('lo', '#7a5230', 0, -0.08, 0, 0.12, 0.1, 0.12);
      po();
    } else if (kind === 'drytuft') {
      for (let i = 0; i < 4; i++) {
        const a = i * 1.7 + v;
        pu();
        T(Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1);
        RZ(Math.cos(a) * 0.4);
        RX(Math.sin(a) * 0.4);
        P('pyr', i % 2 ? '#c9a24a' : '#b08a3a', 0, 0.15, 0, 0.03, 0.15, 0.03);
        po();
      }
    } else if (kind === 'dune') {
      P('lo', '#e0b870', 0, 0, 0, 9, 3.2, 5);
      P('lo', '#d4a85e', 5, -0.4, 2, 6, 2.4, 4);
    } else if (kind === 'icespike') {
      for (let i = 0; i < 4; i++) {
        pu();
        T((i - 1.5) * 0.25, 0, (i % 2) * 0.2);
        RZ((i - 1.5) * 0.25);
        P('pyr', i % 2 ? '#d8f0ff' : '#a8d4f0', 0, 0.5 + (i % 3) * 0.2, 0, 0.13, 0.5 + (i % 3) * 0.2, 0.13, undefined, 0.15);
        po();
      }
    } else if (kind === 'floe') {
      P('hex', '#f4faff', 0, 0, 0, 0.45, 0.04, 0.35);
      P('hex', '#d8ecf8', 0.1, 0.045, 0.05, 0.3, 0.01, 0.22);
    } else if (kind === 'pillar') {
      P('oct', '#8e8c84', 0, 0.08, 0, 0.36, 0.08, 0.36);
      const n = 2 + (v % 3);
      let y = 0.16;
      for (let k = 0; k < n; k++) {
        P('oct', k % 2 ? '#b4b0a4' : '#a6a296', 0, y + 0.28, 0, 0.24, 0.28, 0.24);
        y += 0.56;
      }
      if (v % 2) P('oct', '#9a978c', 0, y + 0.06, 0, 0.32, 0.06, 0.32);
      else {
        pu();
        T(0.45, 0.12, 0.1);
        RZ(1.4);
        P('oct', '#a6a296', 0, 0, 0, 0.22, 0.26, 0.22);
        po();
      }
      P('lo', '#6aa84f', 0.1, y + 0.02, 0.05, 0.14, 0.06, 0.14);
    } else if (kind === 'cairn') {
      let y = 0;
      for (let k = 0; k < 4; k++) {
        const r = 0.22 - k * 0.04;
        P('lo', k % 2 ? '#a8a8a0' : '#8a8a86', 0, y + r * 0.6, 0, r, r * 0.6, r);
        y += r * 1.1;
      }
    } else if (kind === 'obsidian') {
      for (let i = 0; i < 3; i++) {
        pu();
        T((i - 1) * 0.3, 0, (i % 2) * 0.2);
        RZ((i - 1) * 0.3);
        P('pyr', '#1f1a22', 0, 0.45 + (i === 1 ? 0.25 : 0), 0, 0.16, 0.45 + (i === 1 ? 0.25 : 0), 0.14);
        po();
      }
      P('cube', '#ff7a2a', 0, 0.05, 0.1, 0.4, 0.02, 0.05, undefined, 1);
    } else if (kind === 'banner') {
      P('cube', DWOOD, 0, 0.9, 0, 0.04, 0.9, 0.04);
      P('cube', seed % 2 ? '#b8902f' : '#7b2d8e', 0.3, 1.5, 0, 0.28, 0.3, 0.02);
    } else {
      G3.mat('wood');
      G3.part('tbox', '#6a4a30', 0, 0.45, 0, 0.13, 0.45, 0.13);
      G3.mat('leaf');
      const hues =
        kind === 'autumn' ? ['#e0782e', '#c9542e', '#f2a640', '#b8402e'] : ['#5a9a4a', '#4c8c46', '#6aa84f', '#7fb85a'];
      G3.part('lo', hues[v % 4], 0, 1.35, 0, 0.72, 0.72, 0.72);
      G3.part('lo', hues[(v + 1) % 4], 0.35, 1.05, 0.2, 0.42, 0.42, 0.42);
      G3.part('lo', hues[(v + 2) % 4], -0.3, 1.15, -0.2, 0.4, 0.4, 0.4);
    }
    po();
  }

  // ---------- spell & projectile models
  function arrow(len) {
    P('cyl', '#d8c08a', 0, 0, 0, 0.02, len, 0.02);
    P('cone', '#cfd6dc', 0, len + 0.06, 0, 0.045, 0.08, 0.045);
    P('box', '#e84a4a', 0, -len + 0.05, 0, 0.005, 0.07, 0.04);
  }
  // A spell in flight.
  function spellModel(id, t) {
    switch (id) {
      case 'fireball':
        P('ico', '#ffb43c', 0, 0, 0, 0.42, 0.42, 0.42, undefined, 1, 0);
        P('ico', '#fff0c4', 0.08, 0.08, 0.1, 0.25, 0.25, 0.25, undefined, 1, 0);
        break;
      case 'rocket':
        P('cyl', '#eeeeee', 0, 0, 0, 0.16, 0.45, 0.16);
        P('cone', '#e84a4a', 0, 0.6, 0, 0.16, 0.18, 0.16);
        for (let i = 0; i < 4; i++) {
          pu();
          RY((i * Math.PI) / 2);
          P('box', '#e84a4a', 0.2, -0.35, 0, 0.1, 0.12, 0.015);
          po();
        }
        P('cyl', GOLD, 0, 0.1, 0, 0.165, 0.04, 0.165);
        break;
      case 'gobdrop':
        P('cyl', '#a8743e', 0, 0, 0, 0.32, 0.38, 0.32);
        P('cyl', '#5f6268', 0, 0.25, 0, 0.33, 0.04, 0.33);
        P('cyl', '#5f6268', 0, -0.25, 0, 0.33, 0.04, 0.33);
        P('cyl', '#8a5a2b', 0, 0.39, 0, 0.3, 0.02, 0.3);
        break;
      case 'arrows':
        for (let i = -2; i <= 2; i++) {
          pu();
          T(i * 0.1, 0, Math.abs(i) * 0.03);
          RZ(i * 0.12);
          arrow(0.5);
          po();
        }
        break;
      case 'zap': {
        const pts = [
          [0.15, 0.6],
          [-0.2, 0.1],
          [0.05, 0.05],
          [-0.15, -0.6],
          [0.25, 0.0],
          [0.0, 0.0],
          [0.2, 0.6],
        ];
        for (let i = 0; i < pts.length - 1; i++) {
          const [x0, y0] = pts[i],
            [x1, y1] = pts[i + 1];
          pu();
          T((x0 + x1) / 2, (y0 + y1) / 2, 0);
          RZ(Math.atan2(x0 - x1, y1 - y0));
          P('box', '#fff36b', 0, 0, 0, 0.07, Math.hypot(x1 - x0, y1 - y0) / 2 + 0.04, 0.06, undefined, 0.8);
          po();
        }
        break;
      }
      case 'freeze':
        for (let i = 0; i < 3; i++) {
          pu();
          RZ((i * Math.PI) / 3);
          P('box', '#e8f8ff', 0, 0, 0, 0.05, 0.55, 0.05, undefined, 0.6);
          for (const sg of [-1, 1]) {
            pu();
            T(0, sg * 0.32, 0);
            RZ(0.7);
            P('box', '#e8f8ff', 0, 0, 0, 0.035, 0.14, 0.035, undefined, 0.6);
            RZ(-1.4);
            P('box', '#e8f8ff', 0, 0, 0, 0.035, 0.14, 0.035, undefined, 0.6);
            po();
          }
          po();
        }
        P('sph', '#7fd0ff', 0, 0, 0, 0.12, 0.12, 0.08, undefined, 0.5);
        break;
    }
  }

  // ---------- portraits & avatars (rendered once via FBO)
  const _cache = new Map();
  // Card art, rendered from the model and cached.
  function portrait(id, size, ti) {
    const key = id + '|' + size + '|' + ti;
    if (_cache.has(key)) return _cache.get(key);
    const d = CARDS[id] || UNITS[id];
    const W = size * 2,
      H = Math.round(size * 1.2) * 2;
    const Tm = TEAMS[ti || 0];
    let img;
    const st = { team: Tm, t: 1.3, w: 0, mv: 0, q: 0.35, rec: 1, seed: 1, yaw: 0.5, aimYaw: 0 };
    if (d.type === 'spell') {
      _cache.set(key, null);
      return null;
    }
    if (false) {
      img = G3.renderOff(
        W,
        H,
        [0, 0.1, 3.2],
        [0, 0, 0],
        0.5,
        () => {
          pu();
          RY(0.35);
          RX(0.2);
          spellModel(id, 1);
          if (id === 'gobdrop') {
            pu();
            T(0, 0.48, 0);
            S(0.55, 0.55, 0.55);
            head(look('goblins', Tm), st, 0);
            po();
          }
          po();
        },
        { ol: 0.02 },
      );
    } else {
      const vis = d.vis || 1;
      const big =
        {
          brutes: 1.05,
          ramcrew: 1.25,
          gargoyle: 0.72,
          mortar: 1.1,
          pump: 1.35,
          sprite: 0.55,
          hexwitch: 1.05,
          sister: 1.02,
          rimecaster: 1.05,
          stormcaller: 1.05,
          sunlance: 1.4,
          pavisers: 0.98,
          spearlings: 0.95,
          giant: 1.35,
          colossus: 1.45,
          lancer: 1.3,
          boar: 1.1,
          skybomber: 1.9,
          whelp: 0.9,
          bats: 0.7,
          cannon: 1.15,
          tomb: 1.25,
          goblins: 0.95,
          bonehorde: 0.95,
          bomber: 0.9,
          archers: 1.0,
          gravemaw: 0.95,
          cinderhulk: 0.95,
          rimeheart: 0.98,
          emberlings: 0.75,
          slagback: 0.95,
          salamander: 0.85,
          phoenix: 1.0,
          golem: 0.95,
          troll: 1.22,
          cinderbows: 1.02,
          batmother: 1.12,
          magmancer: 1.1,
          obsidian: 1.1,
        }[id] || 1.05;
      const cy = d.air ? 0.55 : id === 'sprite' ? 0.4 : 0.62 * big;
      img = G3.renderOff(
        W,
        H,
        [1.1 * big, cy + 0.55 * big, 3.0 * big],
        [0, cy, 0],
        0.62,
        () => {
          const draw = (x, z, k) => {
            pu();
            T(x, d.air && id !== 'skybomber' ? 0.4 : 0, z);
            RY(0.25);
            S(k, k, k);
            unit(id, st);
            po();
          };
          if (
            id === 'bonehorde' ||
            id === 'goblins' ||
            id === 'archers' ||
            id === 'bats' ||
            id === 'spearlings' ||
            id === 'pavisers' ||
            id === 'brutes' ||
            id === 'emberlings' ||
            id === 'cinderbows'
          ) {
            draw(-0.45, -0.4, 0.95);
            draw(0.45, -0.4, 0.95);
          }
          draw(0, 0, 1);
        },
        { ol: 0.022 },
      );
    }
    _cache.set(key, img);
    return img;
  }
  // story speakers that are not humanoids
  function crowBust(av) {
    const K = '#2a2733',
      K2 = '#3a3646';
    P('tbox', K, 0, 0.62, -0.05, 0.3, 0.3, 0.26);
    P('cube', av.coat || '#2e8c88', 0, 0.78, 0.02, 0.27, 0.05, 0.24);
    P('wedge', av.coat || '#2e8c88', 0.12, 0.66, 0.2, 0.05, 0.12, 0.03);
    P('box', K, 0, 1.02, 0.04, 0.24, 0.22, 0.22);
    P('box', K2, 0, 1.2, -0.02, 0.18, 0.06, 0.18);
    for (const sd of [-1, 1]) {
      P('cube', '#ffffff', sd * 0.12, 1.06, 0.2, 0.06, 0.07, 0.02);
      P('cube', '#141218', sd * 0.115, 1.055, 0.215, 0.035, 0.045, 0.01, undefined, 0, 0);
      P('cube', '#ffffff', sd * 0.115 + 0.012, 1.07, 0.222, 0.01, 0.012, 0.005, undefined, 1, 0);
      P('cube', K2, sd * 0.13, 1.15, 0.2, 0.08, 0.02, 0.02);
    }
    pu();
    T(0, 0.98, 0.22);
    RX(Math.PI / 2);
    P('pyr', '#f2c14e', 0, 0.16, 0, 0.09, 0.16, 0.06);
    po();
    pu();
    T(0, 0.95, 0.22);
    RX(Math.PI / 2 + 0.2);
    P('pyr', '#d99a2b', 0, 0.08, -0.02, 0.05, 0.08, 0.03);
    po();
    for (let i = -1; i <= 1; i++) {
      pu();
      T(i * 0.06, 1.22, -0.05);
      RX(-0.5 - Math.abs(i) * 0.2);
      RZ(i * 0.3);
      P('pyr', K, 0, 0.08, 0, 0.03, 0.1, 0.02);
      po();
    }
    for (const sd of [-1, 1]) {
      pu();
      T(sd * 0.3, 0.6, -0.05);
      RZ(sd * 0.25);
      P('wedge', K2, 0, 0, 0, 0.05, 0.22, 0.2);
      po();
    }
  }
  // The Hollow King's portrait.
  function hollowBust(av, Tm) {
    P('tbox', '#1a1424', 0, 0.62, 0, 0.36, 0.3, 0.26);
    for (const sd of [-1, 1]) {
      P('box', '#2a2238', sd * 0.36, 0.86, 0, 0.14, 0.08, 0.15);
      P('pyr', '#2a2238', sd * 0.4, 0.98, 0, 0.06, 0.12, 0.06);
    }
    P('box', '#2a2238', 0, 1.05, 0, 0.27, 0.26, 0.26);
    P('cube', '#0e0b16', 0, 1.04, 0.255, 0.21, 0.05, 0.02, undefined, 0, 0);
    for (const sd of [-1, 1]) P('cube', '#c6a0ff', sd * 0.09, 1.045, 0.27, 0.045, 0.022, 0.01, undefined, 1, 0);
    P('cube', '#3a3354', 0, 1.33, 0, 0.27, 0.04, 0.25);
    for (const [x, z, h] of [
      [-0.22, 0.2, 0.16],
      [0, 0.22, 0.24],
      [0.22, 0.2, 0.16],
      [-0.22, -0.2, 0.12],
      [0.22, -0.2, 0.12],
    ])
      P('pyr', '#3a3354', x, 1.37 + h, z, 0.05, h, 0.04);
    P('cube', '#c6a0ff', 0, 1.36, 0.255, 0.04, 0.04, 0.01, undefined, 1, 0);
    const p = G3.wp(0, 1.05, 0.3);
    G3.bill(p[0], p[1], p[2], 0.6, '#9a5cff', 0.35, 0, 0, 0, 1, 1);
  }
  // A character portrait from its `av` description (skin, hair, helm, coat, eyes).
  function avatar(av, size, ti) {
    const Tm = TEAMS[ti === undefined ? 1 : ti];
    const helmMap = {
      squire: null,
      goblin: 'bandana',
      skull: null,
      feather: 'feather',
      tiara: 'tiara',
      horned: 'valk',
      ice: 'tiara',
      flame: null,
      crown: 'crown',
      none: null,
      hood: 'hood',
      witch: 'witch',
      shaggy: 'shaggy',
    };
    const o = {
      team: Tm,
      skin: av.skin,
      hair: av.helm === 'flame' ? '#ff7b2e' : av.hair,
      top: av.coat,
      robe: null,
      helm: helmMap[av.helm] || null,
      beard: av.beard ? (av.hair === '#222' ? '#3a2a1a' : av.hair) : null,
      ears: av.helm === 'goblin',
      nose: av.helm === 'goblin',
      skel: av.helm === 'skull',
      angry: av.eyes === 'angry' || av.eyes === 'fire' || av.eyes === 'sly',
      blush: av.eyes === 'happy' || av.eyes === 'wide',
      weapon: 'fists',
      headR: 0.21,
      eye: av.eyes === 'fire' ? '#ff7a20' : av.eyes === 'cold' ? '#3f9fff' : av.eyes === 'void' ? '#b48cff' : undefined,
      hat: '#3b2a4a',
      armor: av.helm === 'horned' ? '#8a93a3' : null,
      cape: av.coat,
    };
    const img = G3.renderOff(
      size * 2,
      size * 2,
      [0.35, 1.05, 1.55],
      [0, 0.88, 0],
      0.62,
      () => {
        pu();
        RY(-0.12);
        const st = { team: Tm, t: 0.5, w: 0, mv: 0, q: 0, rec: 1, seed: 0 };
        if (av.kind === 'crow') {
          crowBust(av);
          po();
          return;
        }
        if (av.kind === 'hollow') {
          hollowBust(av, Tm);
          po();
          return;
        }
        humanoid(o, st);
        if (av.helm === 'flame')
          for (let i = -2; i <= 2; i++)
            P(
              'cone',
              i % 2 ? '#ffd04a' : '#ff7b2e',
              i * 0.09,
              1.25 - Math.abs(i) * 0.03,
              -0.04,
              0.07,
              0.17 - Math.abs(i) * 0.03,
              0.07,
              undefined,
              0.6,
            );
        if (av.helm === 'ice')
          for (let i = -2; i <= 2; i++)
            P(
              'cone',
              '#d8f3ff',
              i * 0.08,
              1.25 - Math.abs(i) * 0.04,
              0.05,
              0.04,
              0.14 - Math.abs(i) * 0.03,
              0.04,
              undefined,
              0.3,
            );
        if (av.helm === 'squire') P('cyl', '#7fa8c9', 0, 1.2, 0, 0.29, 0.05, 0.29);
        if (av.helm === 'skull') P('cone', '#4b3a5c', 0, 1.3, -0.03, 0.3, 0.22, 0.3);
        po();
      },
      { ol: 0.018 },
    );
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d');
    // flat faceted backdrop tinted by the opponent's coat colour
    const L1 = Art.shade(av.coat, 0.35),
      L2 = Art.shade(av.coat, 0.1),
      L3 = Art.shade(av.coat, -0.25),
      L4 = Art.shade(av.coat, -0.5);
    x.fillStyle = L2;
    x.fillRect(0, 0, size, size);
    const tri = (pts, col) => {
      x.beginPath();
      x.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) x.lineTo(pts[i], pts[i + 1]);
      x.closePath();
      x.fillStyle = col;
      x.fill();
    };
    const S2 = size;
    tri([0, 0, S2 * 0.6, 0, 0, S2 * 0.5], L1);
    tri([S2, 0, S2, S2 * 0.6, S2 * 0.55, 0], L3);
    tri([0, S2 * 0.72, S2 * 0.35, S2 * 0.48, S2 * 0.7, S2 * 0.7, S2, S2 * 0.52, S2, S2, 0, S2], L3);
    tri([0, S2 * 0.86, S2 * 0.5, S2 * 0.72, S2, S2 * 0.9, S2, S2, 0, S2], L4);
    x.drawImage(img, 0, 0, size, size);
    return c;
  }

  return { TEAMS, unit, humanoid, look, princessTower, kingTower, ruins, tree, spellModel, arrow, portrait, avatar, head };
})();
