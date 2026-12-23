'use strict';
// A small WebGL 2 renderer for low-poly scenes, exposed as G3.
//
// Drawing works like a sketch: push()/tr()/rx()... move a matrix, part('cube', '#f39a4a', x, y, z, sx, sy, sz)
// stamps a mesh there, and end() draws everything collected since begin(). Parts are instanced, so hundreds
// of them cost a few draw calls. Scenery that never moves is baked once into plain triangles with bake().
//
// World axes: x to the right along the arena, y up, z along the arena (the simulation's y).
const G3 = (() => {
  let gl = null,
    cv = null,
    ok = false,
    W = 1,
    H = 1,
    dpr = 1;
  const TAU = Math.PI * 2;
  // ---------------- math (column-major)
  // New empty 4x4 matrix.
  const m4 = () => new Float32Array(16);
  // Identity matrix.
  function ident(o) {
    o.fill(0);
    o[0] = o[5] = o[10] = o[15] = 1;
    return o;
  }
  // o = a * b.
  function mul(o, a, b) {
    const r = new Float32Array(16);
    for (let c = 0; c < 4; c++)
      for (let rI = 0; rI < 4; rI++) {
        r[c * 4 + rI] = a[rI] * b[c * 4] + a[4 + rI] * b[c * 4 + 1] + a[8 + rI] * b[c * 4 + 2] + a[12 + rI] * b[c * 4 + 3];
      }
    o.set(r);
    return o;
  }
  // Perspective projection.
  function persp(o, fovy, asp, n, f) {
    const t = 1 / Math.tan(fovy / 2);
    o.fill(0);
    o[0] = t / asp;
    o[5] = t;
    o[10] = (f + n) / (n - f);
    o[11] = -1;
    o[14] = (2 * f * n) / (n - f);
    return o;
  }
  // View matrix for a camera at e looking at t.
  function lookAt(o, e, t, u) {
    let zx = e[0] - t[0],
      zy = e[1] - t[1],
      zz = e[2] - t[2];
    let l = Math.hypot(zx, zy, zz);
    zx /= l;
    zy /= l;
    zz /= l;
    let xx = u[1] * zz - u[2] * zy,
      xy = u[2] * zx - u[0] * zz,
      xz = u[0] * zy - u[1] * zx;
    l = Math.hypot(xx, xy, xz);
    xx /= l;
    xy /= l;
    xz /= l;
    const yx = zy * xz - zz * xy,
      yy = zz * xx - zx * xz,
      yz = zx * xy - zy * xx;
    o[0] = xx;
    o[1] = yx;
    o[2] = zx;
    o[3] = 0;
    o[4] = xy;
    o[5] = yy;
    o[6] = zy;
    o[7] = 0;
    o[8] = xz;
    o[9] = yz;
    o[10] = zz;
    o[11] = 0;
    o[12] = -(xx * e[0] + xy * e[1] + xz * e[2]);
    o[13] = -(yx * e[0] + yy * e[1] + yz * e[2]);
    o[14] = -(zx * e[0] + zy * e[1] + zz * e[2]);
    o[15] = 1;
    return o;
  }
  // Inverse of a matrix, for turning screen points back into world points.
  function invert(o, m) {
    const a = m,
      inv = new Float32Array(16);
    inv[0] =
      a[5] * a[10] * a[15] -
      a[5] * a[11] * a[14] -
      a[9] * a[6] * a[15] +
      a[9] * a[7] * a[14] +
      a[13] * a[6] * a[11] -
      a[13] * a[7] * a[10];
    inv[4] =
      -a[4] * a[10] * a[15] +
      a[4] * a[11] * a[14] +
      a[8] * a[6] * a[15] -
      a[8] * a[7] * a[14] -
      a[12] * a[6] * a[11] +
      a[12] * a[7] * a[10];
    inv[8] =
      a[4] * a[9] * a[15] -
      a[4] * a[11] * a[13] -
      a[8] * a[5] * a[15] +
      a[8] * a[7] * a[13] +
      a[12] * a[5] * a[11] -
      a[12] * a[7] * a[9];
    inv[12] =
      -a[4] * a[9] * a[14] +
      a[4] * a[10] * a[13] +
      a[8] * a[5] * a[14] -
      a[8] * a[6] * a[13] -
      a[12] * a[5] * a[10] +
      a[12] * a[6] * a[9];
    inv[1] =
      -a[1] * a[10] * a[15] +
      a[1] * a[11] * a[14] +
      a[9] * a[2] * a[15] -
      a[9] * a[3] * a[14] -
      a[13] * a[2] * a[11] +
      a[13] * a[3] * a[10];
    inv[5] =
      a[0] * a[10] * a[15] -
      a[0] * a[11] * a[14] -
      a[8] * a[2] * a[15] +
      a[8] * a[3] * a[14] +
      a[12] * a[2] * a[11] -
      a[12] * a[3] * a[10];
    inv[9] =
      -a[0] * a[9] * a[15] +
      a[0] * a[11] * a[13] +
      a[8] * a[1] * a[15] -
      a[8] * a[3] * a[13] -
      a[12] * a[1] * a[11] +
      a[12] * a[3] * a[9];
    inv[13] =
      a[0] * a[9] * a[14] -
      a[0] * a[10] * a[13] -
      a[8] * a[1] * a[14] +
      a[8] * a[2] * a[13] +
      a[12] * a[1] * a[10] -
      a[12] * a[2] * a[9];
    inv[2] =
      a[1] * a[6] * a[15] -
      a[1] * a[7] * a[14] -
      a[5] * a[2] * a[15] +
      a[5] * a[3] * a[14] +
      a[13] * a[2] * a[7] -
      a[13] * a[3] * a[6];
    inv[6] =
      -a[0] * a[6] * a[15] +
      a[0] * a[7] * a[14] +
      a[4] * a[2] * a[15] -
      a[4] * a[3] * a[14] -
      a[12] * a[2] * a[7] +
      a[12] * a[3] * a[6];
    inv[10] =
      a[0] * a[5] * a[15] -
      a[0] * a[7] * a[13] -
      a[4] * a[1] * a[15] +
      a[4] * a[3] * a[13] +
      a[12] * a[1] * a[7] -
      a[12] * a[3] * a[5];
    inv[14] =
      -a[0] * a[5] * a[14] +
      a[0] * a[6] * a[13] +
      a[4] * a[1] * a[14] -
      a[4] * a[2] * a[13] -
      a[12] * a[1] * a[6] +
      a[12] * a[2] * a[5];
    inv[3] =
      -a[1] * a[6] * a[11] +
      a[1] * a[7] * a[10] +
      a[5] * a[2] * a[11] -
      a[5] * a[3] * a[10] -
      a[9] * a[2] * a[7] +
      a[9] * a[3] * a[6];
    inv[7] =
      a[0] * a[6] * a[11] -
      a[0] * a[7] * a[10] -
      a[4] * a[2] * a[11] +
      a[4] * a[3] * a[10] +
      a[8] * a[2] * a[7] -
      a[8] * a[3] * a[6];
    inv[11] =
      -a[0] * a[5] * a[11] +
      a[0] * a[7] * a[9] +
      a[4] * a[1] * a[11] -
      a[4] * a[3] * a[9] -
      a[8] * a[1] * a[7] +
      a[8] * a[3] * a[5];
    inv[15] =
      a[0] * a[5] * a[10] -
      a[0] * a[6] * a[9] -
      a[4] * a[1] * a[10] +
      a[4] * a[2] * a[9] +
      a[8] * a[1] * a[6] -
      a[8] * a[2] * a[5];
    let det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
    det = 1 / det;
    for (let i = 0; i < 16; i++) o[i] = inv[i] * det;
    return o;
  }
  // ---------------- matrix stack for building scenes
  const ST = [];
  for (let i = 0; i < 48; i++) ST.push(m4());
  let sp = 0;
  ident(ST[0]);
  // Empties the matrix stack.
  function reset() {
    sp = 0;
    ident(ST[0]);
  }
  // Saves the current matrix.
  function push() {
    ST[sp + 1].set(ST[sp]);
    sp++;
  }
  // Goes back to the last saved matrix.
  function pop() {
    sp--;
  }
  // Moves.
  function tr(x, y, z) {
    const m = ST[sp];
    m[12] += m[0] * x + m[4] * y + m[8] * z;
    m[13] += m[1] * x + m[5] * y + m[9] * z;
    m[14] += m[2] * x + m[6] * y + m[10] * z;
  }
  // Scales.
  function sc(x, y, z) {
    const m = ST[sp];
    for (let i = 0; i < 3; i++) {
      m[i] *= x;
      m[4 + i] *= y;
      m[8 + i] *= z;
    }
  }
  function rotAxis(i0, i1, a) {
    // rotate columns i0,i1 (post-multiply)
    const m = ST[sp],
      c = Math.cos(a),
      s = Math.sin(a);
    for (let k = 0; k < 3; k++) {
      const p = m[i0 + k],
        q = m[i1 + k];
      m[i0 + k] = p * c + q * s;
      m[i1 + k] = q * c - p * s;
    }
  }
  // Where a local point is in the world.
  function wp(x, y, z) {
    const m = ST[sp];
    return [
      m[12] + m[0] * x + m[4] * y + m[8] * z,
      m[13] + m[1] * x + m[5] * y + m[9] * z,
      m[14] + m[2] * x + m[6] * y + m[10] * z,
    ];
  }
  const rx = a => rotAxis(4, 8, a); // about X: y->z
  const ry = a => rotAxis(8, 0, a); // about Y: z->x
  const rz = a => rotAxis(0, 4, a); // about Z: x->y
  // ---------------- colours & global tint
  const _c = new Map();
  // '#rrggbb' to [r, g, b] in 0..1, cached.
  function col(h) {
    let v = _c.get(h);
    if (v) return v;
    const n = parseInt(h.slice(1), 16);
    v = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    _c.set(h, v);
    return v;
  }
  let TF = 0,
    TZ = 0,
    TA = 1,
    TOL = 1,
    TE = 0;
  // painted materials: [layer, texScale(repeats per unit), strength, metal]
  const MATS = {
    plain: [0, 1.3, 0.4, 0],
    cloth: [1, 2.4, 0.55, 0],
    wood: [2, 1.6, 0.75, 0],
    stone: [3, 0.85, 0.7, 0],
    metal: [4, 1.8, 0.45, 1],
    skin: [5, 1.6, 0.25, 0],
    hair: [6, 2.6, 0.6, 0],
    leather: [7, 2.2, 0.55, 0],
    gold: [8, 2.2, 0.5, 1],
    fur: [9, 2.6, 0.6, 0],
    bone: [10, 2.2, 0.4, 0],
    leaf: [11, 1.1, 0.75, 0],
    cobble: [12, 0.9, 0.7, 0],
    roof: [13, 1.7, 0.75, 0],
    rock: [14, 1.0, 0.7, 0],
    banner: [15, 1.8, 0.6, 0],
  };
  let TM = MATS.plain;
  // Sets the material (shine, rim light, texture) for the parts that follow. See MATS.
  function mat(name) {
    TM = MATS[name] || MATS.plain;
  }
  // Sets the hit flash, frozen look and opacity for the parts that follow.
  function tint(flash, frz, alpha) {
    TF = flash || 0;
    TZ = frz ? 1 : 0;
    TA = alpha === undefined ? 1 : alpha;
  }
  // Outline thickness for the parts that follow.
  function outline(v) {
    TOL = v;
  }
  // Glow for the parts that follow.
  function emissive(v) {
    TE = v;
  }
  // ---------------- batches
  // A growing list of numbers, one row per instance. Reused every frame.
  class Batch {
    constructor(stride) {
      this.s = stride;
      this.d = new Float32Array(stride * 256);
      this.n = 0;
    }
    grow() {
      const nd = new Float32Array(this.d.length * 2);
      nd.set(this.d);
      this.d = nd;
    }
  }
  const MESH = {}; // name -> {vao, cnt, buf, op:Batch, tr:Batch}
  // part(mesh, colour, x,y,z, sx,sy,sz, o)  o: {a, e, ol}
  function part(name, c, x, y, z, sx, sy, sz, a, e, ol) {
    if (name === 'sph' && sx < 0.07 && sy < 0.07 && sz < 0.07) name = 'lo';
    const M = MESH[name];
    if (!M) return;
    if (BAKE) {
      bakePart(M, c, x, y, z, sx, sy, sz, a, e);
      return;
    }
    const alpha = (a === undefined ? 1 : a) * TA;
    const B = alpha < 0.999 ? M.tr : M.op;
    if ((B.n + 1) * 28 > B.d.length) B.grow();
    const m = ST[sp],
      d = B.d,
      o = B.n * 28;
    let fx = 1;
    if (sy < 0) {
      sy = -sy;
      fx = -1;
    } // mirror via 180deg roll keeps winding valid
    d[o] = m[0] * sx * fx;
    d[o + 1] = m[1] * sx * fx;
    d[o + 2] = m[2] * sx * fx;
    d[o + 3] = 0;
    d[o + 4] = m[4] * sy * fx;
    d[o + 5] = m[5] * sy * fx;
    d[o + 6] = m[6] * sy * fx;
    d[o + 7] = 0;
    d[o + 8] = m[8] * sz;
    d[o + 9] = m[9] * sz;
    d[o + 10] = m[10] * sz;
    d[o + 11] = 0;
    d[o + 12] = m[12] + m[0] * x + m[4] * y + m[8] * z;
    d[o + 13] = m[13] + m[1] * x + m[5] * y + m[9] * z;
    d[o + 14] = m[14] + m[2] * x + m[6] * y + m[10] * z;
    d[o + 15] = 1;
    const cc = typeof c === 'string' ? col(c) : c;
    d[o + 16] = cc[0];
    d[o + 17] = cc[1];
    d[o + 18] = cc[2];
    d[o + 19] = alpha;
    d[o + 20] = TF;
    d[o + 21] = TZ;
    d[o + 22] = e === undefined ? TE : e;
    d[o + 23] = (ol === undefined ? TOL : ol) * (alpha < 0.999 ? 0 : 1);
    d[o + 24] = TM[0];
    d[o + 25] = TM[1];
    d[o + 26] = TM[2];
    d[o + 27] = TM[3];
    B.n++;
  }
  // ---- static baking: run a draw function once and freeze its parts into one vertex-coloured mesh
  let BAKE = null;
  const STATIC = [];
  // part() while baking: transforms the mesh on the CPU and adds its triangles, darkened near the ground.
  function bakePart(M, c, x, y, z, sx, sy, sz, a, e) {
    if (a !== undefined && a < 0.999) return;
    const m = ST[sp],
      cc = typeof c === 'string' ? col(c) : c,
      P = M.cpuP,
      I = M.cpuI,
      B = BAKE;
    const k = e ? 1 + e * 0.6 : 1;
    for (let i = 0; i < I.length; i++) {
      const v = I[i] * 3,
        px = P[v] * sx + x,
        py = P[v + 1] * sy + y,
        pz = P[v + 2] * sz + z;
      const wy = m[1] * px + m[5] * py + m[9] * pz + m[13];
      const ao = 0.78 + 0.22 * Math.min(1, Math.max(0, (wy - B.base) / 0.6));
      B.pos.push(m[0] * px + m[4] * py + m[8] * pz + m[12], wy, m[2] * px + m[6] * py + m[10] * pz + m[14]);
      B.col.push(cc[0] * k * ao, cc[1] * k * ao, cc[2] * k * ao);
    }
  }
  // Runs fn and turns every part it draws into one static mesh.
  function bake(fn) {
    BAKE = { pos: [], col: [], base: 0 };
    try {
      fn();
    } finally {
      const B = BAKE;
      BAKE = null;
      if (B.pos.length) STATIC.push(triMesh(new Float32Array(B.pos), new Float32Array(B.col)));
    }
  }
  // Ground height under the thing being baked, for the darkening at its foot.
  function bakeBase(y) {
    if (BAKE) BAKE.base = y;
  }
  // Throws away the baked meshes when the arena changes.
  function clearStatic() {
    for (const m of STATIC) {
      gl.deleteVertexArray(m.vao);
      gl.deleteBuffer(m.buf);
    }
    STATIC.length = 0;
  }
  // billboards: x,y,z world, size, colour, alpha, shape, flat, rot, stretch, additive
  const BB = { a: null, add: null, flat: null };
  // A flat shape that faces the camera (or lies on the ground, with flat): smoke, sparks, rings, shadows.
  function bill(x, y, z, size, c, alpha, shape, flat, rot, stretch, additive) {
    if (BAKE) return;
    const B = flat ? BB.flat : additive ? BB.add : BB.a;
    if ((B.n + 1) * 12 > B.d.length) B.grow();
    const d = B.d,
      o = B.n * 12,
      cc = typeof c === 'string' ? col(c) : c;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = size;
    d[o + 4] = cc[0];
    d[o + 5] = cc[1];
    d[o + 6] = cc[2];
    d[o + 7] = alpha;
    d[o + 8] = shape || 0;
    d[o + 9] = flat ? 1 : 0;
    d[o + 10] = rot || 0;
    d[o + 11] = stretch || 1;
    B.n++;
  }

  // ---------------- shaders
  const VS_LIT = `#version 300 es
  layout(location=0) in vec3 a_p; layout(location=1) in vec3 a_n;
  layout(location=2) in vec4 m0; layout(location=3) in vec4 m1; layout(location=4) in vec4 m2; layout(location=5) in vec4 m3;
  layout(location=6) in vec4 i_c; layout(location=7) in vec4 i_e; layout(location=8) in vec4 i_m;
  uniform mat4 u_vp; uniform float u_ol;
  out vec3 v_n; out vec3 v_w; out vec4 v_c; out vec4 v_e; out vec3 v_op; out vec3 v_on; out vec4 v_m;
  void main(){
    mat4 m = mat4(m0,m1,m2,m3); vec4 w = m*vec4(a_p,1.0);
    mat3 m3 = mat3(m); vec3 n = normalize(m3*(a_n/vec3(dot(m3[0],m3[0]), dot(m3[1],m3[1]), dot(m3[2],m3[2]))));
    if (u_ol > 0.0) {
      if (i_e.w < 0.5) { gl_Position = vec4(2.0,2.0,2.0,1.0); return; }
      float wob = 0.65 + 0.35*sin(w.x*11.0 + w.y*7.0) + 0.25*sin(w.z*13.0 - w.y*5.0);
      w.xyz += n*u_ol*i_e.w*wob;
    }
    v_op = a_p*vec3(length(m3[0]), length(m3[1]), length(m3[2])); v_on = a_n; v_m = i_m;
    v_n = n; v_w = w.xyz; v_c = i_c; v_e = i_e; gl_Position = u_vp*w;
  }`;
  const FS_LIT = `#version 300 es
  precision highp float;
  in vec3 v_n; in vec3 v_w; in vec4 v_c; in vec4 v_e; in vec3 v_op; in vec3 v_on; in vec4 v_m; out vec4 o;
  uniform vec3 u_l; uniform vec3 u_cam; uniform vec3 u_lc; uniform vec3 u_sc; uniform vec3 u_amb; uniform vec3 u_fogc; uniform vec2 u_fogr; uniform int u_mode; uniform vec3 u_olc;
  vec3 shadeLP(vec3 base, vec3 wpos, float metal) {
    vec3 n = normalize(cross(dFdx(wpos), dFdy(wpos)));
    vec3 v = normalize(u_cam - wpos);
    if (dot(n, v) < 0.0) n = -n;
    float d = max(dot(n, u_l), 0.0);
    // hand-painted facets: each face direction gets its own small value shift
    float j = fract(sin(dot(floor(n*7.0 + 0.5), vec3(12.9898, 78.233, 37.719)))*43758.5453) - 0.5;
    vec3 c = base*(1.0 + j*0.09)*(u_sc*0.92 + u_lc*d*1.06) + base*u_amb*(0.45 + 0.55*max(n.y, 0.0))*0.42;
    // contact darkening near the ground and a warm rim on silhouettes
    c *= mix(0.8, 1.0, smoothstep(0.0, 0.55, wpos.y));
    float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    c += rim*0.2*u_lc*base;
    vec3 h = normalize(u_l + v);
    c += metal*pow(max(dot(n, h), 0.0), 14.0)*0.5*u_lc;
    return c;
  }
  vec3 fogLP(vec3 c, vec3 wpos) {
    float dist = length(wpos - u_cam);
    float f = smoothstep(u_fogr.x, u_fogr.y, dist);
    float hf = smoothstep(2.0, 26.0, wpos.y)*0.25;
    return mix(c, u_fogc, clamp(f*0.92 + hf*f, 0.0, 0.95));
  }
  void main(){
    if (u_mode == 1) { o = vec4(u_olc, 1.0); return; }
    vec3 base = v_c.rgb;
    vec3 c = shadeLP(base, v_w, v_m.w);
    c = mix(c, base*1.2 + 0.12, v_e.z);
    c = mix(c, vec3(0.72,0.9,1.0)*0.95, v_e.y*0.55);
    c = mix(c, vec3(1.0,0.98,0.94), v_e.x*0.75);
    c = fogLP(c, v_w);
    o = vec4(c, v_c.a);
  }`;
  const VS_TER = `#version 300 es
  layout(location=0) in vec3 a_p; layout(location=1) in vec3 a_c;
  uniform mat4 u_vp; uniform float u_t; uniform float u_wave;
  out vec3 v_w; out vec3 v_c;
  void main(){ vec3 p = a_p; if (u_wave > 0.5) p.y += sin(p.x*0.7 + u_t*1.1)*0.02 + sin(p.z*1.6 - u_t*0.9 + p.x*0.4)*0.012; v_w = p; v_c = a_c; gl_Position = u_vp*vec4(p, 1.0); }`;
  const FS_TER = `#version 300 es
  precision highp float;
  in vec3 v_w; in vec3 v_c; out vec4 o; uniform float u_wave; uniform float u_t; uniform float u_glow;
  uniform vec3 u_l; uniform vec3 u_cam; uniform vec3 u_lc; uniform vec3 u_sc; uniform vec3 u_amb; uniform vec3 u_fogc; uniform vec2 u_fogr;
  vec3 shadeLP(vec3 base, vec3 wpos, float metal) {
    vec3 n = normalize(cross(dFdx(wpos), dFdy(wpos)));
    vec3 v = normalize(u_cam - wpos);
    if (dot(n, v) < 0.0) n = -n;
    float d = max(dot(n, u_l), 0.0);
    float j = fract(sin(dot(floor(n*9.0 + 0.5), vec3(12.9898, 78.233, 37.719)))*43758.5453) - 0.5;
    vec3 c = base*(1.0 + j*0.07)*(u_sc*0.92 + u_lc*d*1.06) + base*u_amb*(0.45 + 0.55*max(n.y, 0.0))*0.42;
    vec3 h = normalize(u_l + v);
    c += metal*pow(max(dot(n, h), 0.0), 14.0)*0.5*u_lc;
    return c;
  }
  vec3 fogLP(vec3 c, vec3 wpos) {
    float dist = length(wpos - u_cam);
    float f = smoothstep(u_fogr.x, u_fogr.y, dist);
    float hf = smoothstep(2.0, 26.0, wpos.y)*0.25;
    return mix(c, u_fogc, clamp(f*0.92 + hf*f, 0.0, 0.95));
  }
  void main(){
    if (u_wave > 0.5) {
      // water / lava: smooth lighting (no faceted flicker) with slow drifting highlight bands
      vec3 w = v_c*(u_sc*0.8 + u_lc*0.8) + v_c*u_amb*0.3;
      float band = sin(v_w.x*0.8 - u_t*0.9 + sin(v_w.z*1.7 + u_t*0.6)*1.2);
      w += vec3(1.0, 0.97, 0.9)*smoothstep(0.8, 1.0, band)*0.09*(1.0 - u_glow);
      w = mix(w, v_c*(1.25 + 0.15*sin(u_t*1.5 + v_w.x*0.4)) + vec3(0.08, 0.02, 0.0), u_glow);
      o = vec4(fogLP(w, v_w), 0.95);
      return;
    }
    vec3 c = shadeLP(v_c, v_w, 0.0);
    o = vec4(fogLP(c, v_w), 1.0);
  }`;
  const VS_SKY = `#version 300 es
  out vec2 v_uv; void main(){ vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0); v_uv = p*0.5 + 0.5; gl_Position = vec4(p, 0.9999, 1.0); }`;
  const FS_SKY = `#version 300 es
  precision mediump float; in vec2 v_uv; out vec4 o; uniform vec3 u_top; uniform vec3 u_hz; uniform vec3 u_bot;
  void main(){ float y = v_uv.y; vec3 c = y > 0.55 ? mix(u_hz, u_top, smoothstep(0.55, 1.0, y)) : mix(u_bot, u_hz, smoothstep(0.0, 0.55, y)); o = vec4(c, 1.0); }`;
  const VS_BB = `#version 300 es
  layout(location=0) in vec2 a_q;
  layout(location=1) in vec4 i0; layout(location=2) in vec4 i1; layout(location=3) in vec4 i2;
  uniform mat4 u_vp; uniform vec3 u_r; uniform vec3 u_u;
  out vec2 v_q; out vec4 v_c; flat out float v_s;
  void main(){
    float c = cos(i2.z), s = sin(i2.z);
    vec2 q = vec2(a_q.x*i2.w, a_q.y);
    vec2 r = vec2(q.x*c - q.y*s, q.x*s + q.y*c)*i0.w;
    vec3 p = i0.xyz + (i2.y > 0.5 ? vec3(r.x, 0.0, r.y) : u_r*r.x + u_u*r.y);
    v_q = a_q; v_c = i1; v_s = i2.x; gl_Position = u_vp*vec4(p,1.0);
  }`;
  const FS_BB = `#version 300 es
  precision mediump float;
  in vec2 v_q; in vec4 v_c; flat in float v_s; out vec4 o;
  void main(){
    float r = length(v_q), a;
    if (v_s < 0.5) a = pow(max(0.0, 1.0 - r), 1.6);
    else if (v_s < 1.5) a = smoothstep(0.62, 0.8, r)*(1.0 - smoothstep(0.88, 1.0, r));
    else if (v_s < 2.5) a = 1.0 - smoothstep(0.8, 1.0, r);
    else if (v_s < 3.5) a = 1.0 - smoothstep(0.9, 1.0, max(abs(v_q.x), abs(v_q.y)));
    else { float ang = atan(v_q.y, v_q.x); float st = 0.55 + 0.45*cos(ang*5.0); a = 1.0 - smoothstep(st*0.8, st, r); }
    if (a <= 0.004) discard;
    o = vec4(v_c.rgb, v_c.a*a);
  }`;
  const VS_GR = `#version 300 es
  layout(location=0) in vec3 a_p; layout(location=1) in vec2 a_uv;
  uniform mat4 u_vp; out vec2 v_uv; out vec3 v_w;
  void main(){ v_uv = a_uv; v_w = a_p; gl_Position = u_vp*vec4(a_p,1.0); }`;
  const FS_GR = `#version 300 es
  precision highp float;
  in vec2 v_uv; in vec3 v_w; out vec4 o; uniform sampler2D u_t; uniform float u_b; uniform vec3 u_fog; uniform vec2 u_fc; uniform vec3 u_lit; uniform vec3 u_cam;
  void main(){ vec3 c = texture(u_t, v_uv).rgb*u_lit; float f = smoothstep(u_fc.x, u_fc.y, length(v_w - u_cam)); o = vec4(mix(c, u_fog, f*0.92), 1.0); }`;
  const FS_WATER = `#version 300 es
  precision mediump float;
  in vec2 v_uv; in vec3 v_w; out vec4 o; uniform float u_t; uniform vec3 u_c1; uniform vec3 u_c2; uniform float u_lava;
  void main(){
    float edge = min(v_uv.y, 1.0 - v_uv.y);
    float w1 = sin(v_w.x*2.2 + u_t*1.7 + sin(v_w.z*3.0 + u_t)*1.3);
    float w2 = sin(v_w.x*3.7 - u_t*2.3 + v_w.z*5.0);
    float m = smoothstep(0.55, 0.95, w1*0.6 + w2*0.4);
    vec3 c = mix(u_c1*0.82, u_c1, smoothstep(0.0, 0.35, edge));
    c = mix(c, u_c2, m*0.55);
    c = mix(c, vec3(1.0), (1.0 - smoothstep(0.0, 0.09, edge))*0.55*(1.0 - u_lava));
    c += u_lava*0.18*(0.5 + 0.5*sin(u_t*2.0 + v_w.x));
    o = vec4(c, 1.0);
  }`;
  // Compiles a shader.
  function sh(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  // Links a shader program and looks up its uniforms.
  function prog(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(p, i);
      u[a.name] = gl.getUniformLocation(p, a.name);
    }
    return { p, u };
  }
  let PL, PB, PG, PW, PT, PS;

  // ---------------- mesh generation
  function meshSphere(seg, rings) {
    const P = [],
      N = [],
      I = [];
    for (let r = 0; r <= rings; r++) {
      const v = r / rings,
        th = v * Math.PI;
      for (let s = 0; s <= seg; s++) {
        const u = s / seg,
          ph = u * TAU;
        const x = Math.sin(th) * Math.cos(ph),
          y = Math.cos(th),
          z = Math.sin(th) * Math.sin(ph);
        P.push(x, y, z);
        N.push(x, y, z);
      }
    }
    for (let r = 0; r < rings; r++)
      for (let s = 0; s < seg; s++) {
        const a = r * (seg + 1) + s,
          b = a + seg + 1;
        I.push(a, a + 1, b, b, a + 1, b + 1);
      }
    return { P, N, I };
  }
  // Box with rounded edges.
  function meshRBox(n, rad) {
    const P = [],
      N = [],
      I = [];
    const faces = [
      [0, 1, 2, 1],
      [0, 1, 2, -1],
      [1, 2, 0, 1],
      [1, 2, 0, -1],
      [2, 0, 1, 1],
      [2, 0, 1, -1],
    ];
    for (const [a, b, c, sgn] of faces) {
      const base = P.length / 3;
      for (let i = 0; i <= n; i++)
        for (let j = 0; j <= n; j++) {
          const q = [0, 0, 0];
          q[a] = -1 + (2 * i) / n;
          q[b] = -1 + (2 * j) / n;
          q[c] = sgn;
          const inn = q.map(v => Math.max(-1 + rad, Math.min(1 - rad, v)));
          let nx = q[0] - inn[0],
            ny = q[1] - inn[1],
            nz = q[2] - inn[2];
          const l = Math.hypot(nx, ny, nz) || 1;
          nx /= l;
          ny /= l;
          nz /= l;
          P.push(inn[0] + nx * rad, inn[1] + ny * rad, inn[2] + nz * rad);
          N.push(nx, ny, nz);
        }
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const p0 = base + i * (n + 1) + j,
            p1 = p0 + 1,
            p2 = p0 + n + 1,
            p3 = p2 + 1;
          if (sgn > 0) I.push(p0, p2, p1, p1, p2, p3);
          else I.push(p0, p1, p2, p1, p3, p2);
        }
    }
    return { P, N, I };
  }
  // Cylinder, cone or tapered cylinder.
  function meshCyl(seg, cone, taper) {
    const P = [],
      N = [],
      I = [];
    const top = cone ? 0 : taper || 1;
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * TAU,
        x = Math.cos(a),
        z = Math.sin(a);
      const ny = cone ? 0.5 : (1 - top) * 0.5,
        l = Math.hypot(1, ny);
      P.push(x, -1, z);
      N.push(x / l, ny / l, z / l);
      P.push(x * top, 1, z * top);
      N.push(x / l, ny / l, z / l);
    }
    for (let s = 0; s < seg; s++) {
      const a = s * 2;
      I.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    const capT = (y, nyv) => {
      const c = P.length / 3;
      P.push(0, y, 0);
      N.push(0, nyv, 0);
      for (let s = 0; s <= seg; s++) {
        const a = (s / seg) * TAU;
        P.push(Math.cos(a), y, Math.sin(a));
        N.push(0, nyv, 0);
      }
      for (let s = 0; s < seg; s++) {
        if (nyv > 0) I.push(c, c + 2 + s, c + 1 + s);
        else I.push(c, c + 1 + s, c + 2 + s);
      }
    };
    capT(-1, -1);
    if (!cone) {
      const c0 = P.length / 3;
      capT(1, 1);
      for (let i = c0 * 3; i < P.length; i += 3) {
        if (P[i + 1] === 1) {
          P[i] *= top;
          P[i + 2] *= top;
        }
      }
    }
    return { P, N, I };
  }
  // n-sided prism / frustum; rot offsets the first corner; r scales corner radius (sqrt2 for a box-aligned square)
  function meshPrism(seg, top, rot, r) {
    const P = [],
      N = [],
      I = [];
    r = r || 1;
    rot = rot || 0;
    const ring = (y, k) => {
      const out = [];
      for (let s = 0; s < seg; s++) {
        const a = rot + (s / seg) * TAU;
        out.push([Math.cos(a) * r * k, y, Math.sin(a) * r * k]);
      }
      return out;
    };
    const B = ring(-1, 1),
      Tp = ring(1, top);
    const quad = (a, b, c, d) => {
      const o = P.length / 3;
      for (const v of [a, b, c, d]) {
        P.push(v[0], v[1], v[2]);
        N.push(v[0], 0.3, v[2]);
      }
      I.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
    };
    for (let s = 0; s < seg; s++) {
      const s2 = (s + 1) % seg;
      quad(B[s], Tp[s], B[s2], Tp[s2]);
    }
    const cap = (R, y, up) => {
      if (top === 0 && up) return;
      const c = P.length / 3;
      P.push(0, y, 0);
      N.push(0, up ? 1 : -1, 0);
      for (const v of R) {
        P.push(v[0], v[1], v[2]);
        N.push(0, up ? 1 : -1, 0);
      }
      for (let s = 0; s < seg; s++) {
        const s2 = (s + 1) % seg;
        if (up) I.push(c, c + 1 + s2, c + 1 + s);
        else I.push(c, c + 1 + s, c + 1 + s2);
      }
    };
    cap(B, -1, false);
    cap(Tp, 1, true);
    return { P, N, I };
  }
  // Icosahedron; jit pushes its corners about for rocks and leaves.
  function meshIco(jit) {
    const t = (1 + Math.sqrt(5)) / 2;
    const V = [
      [-1, t, 0],
      [1, t, 0],
      [-1, -t, 0],
      [1, -t, 0],
      [0, -1, t],
      [0, 1, t],
      [0, -1, -t],
      [0, 1, -t],
      [t, 0, -1],
      [t, 0, 1],
      [-t, 0, -1],
      [-t, 0, 1],
    ].map((v, i) => {
      const l = Math.hypot(...v),
        k = 1 + (jit ? (((i * 7919) % 13) / 13 - 0.5) * jit : 0);
      return v.map(c => (c / l) * k);
    });
    const F = [
      [0, 11, 5],
      [0, 5, 1],
      [0, 1, 7],
      [0, 7, 10],
      [0, 10, 11],
      [1, 5, 9],
      [5, 11, 4],
      [11, 10, 2],
      [10, 7, 6],
      [7, 1, 8],
      [3, 9, 4],
      [3, 4, 2],
      [3, 2, 6],
      [3, 6, 8],
      [3, 8, 9],
      [4, 9, 5],
      [2, 4, 11],
      [6, 2, 10],
      [8, 6, 7],
      [9, 8, 1],
    ];
    const P = [],
      N = [],
      I = [];
    for (const f of F) {
      const o = P.length / 3;
      for (const k of f) {
        P.push(...V[k]);
        N.push(...V[k]);
      }
      I.push(o, o + 2, o + 1);
    }
    return { P, N, I };
  }
  // Half sphere.
  function meshHemi(seg, rings) {
    const P = [],
      N = [],
      I = [];
    for (let r = 0; r <= rings; r++) {
      const th = ((r / rings) * Math.PI) / 2;
      for (let s2 = 0; s2 <= seg; s2++) {
        const ph = (s2 / seg) * TAU;
        const x = Math.sin(th) * Math.cos(ph),
          y = Math.cos(th),
          z = Math.sin(th) * Math.sin(ph);
        P.push(x, y, z);
        N.push(x, y, z);
      }
    }
    for (let r = 0; r < rings; r++)
      for (let s2 = 0; s2 < seg; s2++) {
        const a = r * (seg + 1) + s2,
          b = a + seg + 1;
        I.push(a, a + 1, b, b, a + 1, b + 1);
      }
    const c = P.length / 3;
    P.push(0, 0, 0);
    N.push(0, -1, 0);
    for (let s2 = 0; s2 <= seg; s2++) {
      const ph = (s2 / seg) * TAU;
      P.push(Math.cos(ph), 0, Math.sin(ph));
      N.push(0, -1, 0);
    }
    for (let s2 = 0; s2 < seg; s2++) I.push(c, c + 1 + s2, c + 2 + s2);
    return { P, N, I };
  }
  // Sphere stretched into a capsule.
  function meshCapsule(seg, rings) {
    const g = meshSphere(seg, rings);
    for (let i = 0; i < g.P.length; i += 3) {
      g.P[i] *= 0.5;
      g.P[i + 2] *= 0.5;
      g.P[i + 1] = g.P[i + 1] * 0.5 + (g.P[i + 1] >= 0 ? 0.5 : -0.5);
    }
    return g;
  }
  // Ring.
  function meshTorus(seg, sides, r) {
    const P = [],
      N = [],
      I = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * TAU,
        ca = Math.cos(a),
        sa = Math.sin(a);
      for (let j = 0; j <= sides; j++) {
        const b = (j / sides) * TAU,
          cb = Math.cos(b),
          sb = Math.sin(b);
        P.push((1 + r * cb) * ca, r * sb, (1 + r * cb) * sa);
        N.push(cb * ca, sb, cb * sa);
      }
    }
    for (let i = 0; i < seg; i++)
      for (let j = 0; j < sides; j++) {
        const a = i * (sides + 1) + j,
          b = a + sides + 1;
        I.push(a, a + 1, b, a + 1, b + 1, b);
      }
    return { P, N, I };
  }
  // Sends a mesh to the graphics card and keeps a copy for baking.
  function upload(name, g) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    const inter = new Float32Array(g.P.length * 2);
    for (let i = 0; i < g.P.length / 3; i++) {
      inter.set(g.P.slice(i * 3, i * 3 + 3), i * 6);
      inter.set(g.N.slice(i * 3, i * 3 + 3), i * 6 + 3);
    }
    gl.bufferData(gl.ARRAY_BUFFER, inter, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.I), gl.STATIC_DRAW);
    const inst = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, inst);
    for (let k = 0; k < 7; k++) {
      gl.enableVertexAttribArray(2 + k);
      gl.vertexAttribPointer(2 + k, 4, gl.FLOAT, false, 112, k * 16);
      gl.vertexAttribDivisor(2 + k, 1);
    }
    gl.bindVertexArray(null);
    MESH[name] = {
      vao,
      cnt: g.I.length,
      inst,
      op: new Batch(28),
      tr: new Batch(28),
      cpuP: Float32Array.from(g.P),
      cpuI: Uint16Array.from(g.I),
    };
  }
  let matTex = null,
    skyVao = null;
  let bbVao,
    bbInst,
    grVaos = [],
    waterVao = null,
    grTex = null,
    sceneTex = null;
  // Sets up the quad that bill() draws.
  function initBB() {
    bbVao = gl.createVertexArray();
    gl.bindVertexArray(bbVao);
    const q = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, q);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    bbInst = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bbInst);
    for (let k = 0; k < 3; k++) {
      gl.enableVertexAttribArray(1 + k);
      gl.vertexAttribPointer(1 + k, 4, gl.FLOAT, false, 48, k * 16);
      gl.vertexAttribDivisor(1 + k, 1);
    }
    gl.bindVertexArray(null);
    BB.a = new Batch(12);
    BB.add = new Batch(12);
    BB.flat = new Batch(12);
  }
  // One textured rectangle on the ground.
  function quadVao(x0, z0, x1, z1, y, u0, v0, u1, v1) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([x0, y, z0, u0, v0, x1, y, z0, u1, v0, x0, y, z1, u0, v1, x1, y, z1, u1, v1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);
    return vao;
  }
  // Canvas to texture.
  function makeTex(canvas, repeat) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wr = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
    return t;
  }

  // Starts WebGL. Returns false if WebGL 2 isn't there, and the game falls back to 2D.
  function init(canvas) {
    cv = canvas;
    try {
      gl = cv.getContext('webgl2', {
        antialias: true,
        alpha: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      });
      if (!gl) return false;
      PL = prog(VS_LIT, FS_LIT);
      PB = prog(VS_BB, FS_BB);
      PG = prog(VS_GR, FS_GR);
      PW = prog(VS_GR, FS_WATER);
      PT = prog(VS_TER, FS_TER);
      PS = prog(VS_SKY, FS_SKY);
      // low-poly kit: everything is deliberately coarse so the flat shading reads as facets
      upload('sph', meshSphere(6, 4));
      upload('lo', meshIco(0.18));
      upload('ico', meshIco(0));
      upload('box', meshRBox(2, 0.12));
      upload('cube', meshRBox(1, 0.0));
      upload('cyl', meshCyl(6, false));
      upload('cone', meshCyl(6, true));
      upload('hemi', meshHemi(6, 2));
      upload('cap', meshCapsule(6, 2));
      upload('tcyl', meshCyl(6, false, 0.6));
      upload('torus', meshTorus(6, 3, 0.3));
      upload('hex', meshPrism(6, 1, Math.PI / 6));
      upload('thex', meshPrism(6, 0.82, Math.PI / 6));
      upload('oct', meshPrism(8, 1, Math.PI / 8));
      upload('tbox', meshPrism(4, 0.78, Math.PI / 4, Math.SQRT2));
      upload('ibox', meshPrism(4, 1.22, Math.PI / 4, Math.SQRT2));
      upload('pyr', meshPrism(4, 0, Math.PI / 4, Math.SQRT2));
      upload('wedge', meshPrism(3, 1, Math.PI / 2));

      initBB();
      skyVao = gl.createVertexArray();
      ok = true;
    } catch (e) {
      console.warn('WebGL2 unavailable:', e);
      ok = false;
    }
    return ok;
  }
  // Matches the canvas to the screen.
  function resize(w, h, ratio) {
    W = w;
    H = h;
    dpr = ratio;
    cv.width = Math.round(w * ratio);
    cv.height = Math.round(h * ratio);
  }

  // ---------------- ground (arena texture + scenery)
  let terr = null,
    wat = null;
  // Mesh from plain positions and colours, with a flat normal per triangle.
  function triMesh(pos, colr) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    const n = pos.length / 3,
      inter = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      inter[i * 6] = pos[i * 3];
      inter[i * 6 + 1] = pos[i * 3 + 1];
      inter[i * 6 + 2] = pos[i * 3 + 2];
      inter[i * 6 + 3] = colr[i * 3];
      inter[i * 6 + 4] = colr[i * 3 + 1];
      inter[i * 6 + 5] = colr[i * 3 + 2];
    }
    gl.bufferData(gl.ARRAY_BUFFER, inter, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);
    return { vao, n, buf: b };
  }
  // Sets the landscape around the arena and the river surface.
  function setTerrain(pos, colr, wpos, wcol) {
    for (const m of [terr, wat])
      if (m) {
        gl.deleteVertexArray(m.vao);
        gl.deleteBuffer(m.buf);
      }
    terr = triMesh(pos, colr);
    wat = wpos ? triMesh(wpos, wcol) : null;
  }
  // Sets the arena floor texture.
  function setGround(arenaCanvas, sceneCanvas, sceneTile) {
    if (grTex) gl.deleteTexture(grTex);
    if (sceneTex) gl.deleteTexture(sceneTex);
    grTex = makeTex(arenaCanvas, false);
    sceneTex = makeTex(sceneCanvas, true);
    grVaos = [
      { vao: quadVao(-40, -40, 58, 72, -0.02, 0, 0, 98 / sceneTile, 112 / sceneTile), tex: () => sceneTex },
      { vao: quadVao(-0.5, -0.5, 18.5, 32.5, 0, 0, 0, 1, 1), tex: () => grTex },
    ];
    waterVao = quadVao(-40, 15, 58, 17, 0.015, 0, 0, 1, 1);
  }

  // ---------------- camera
  const V = m4(),
    Pm = m4(),
    VP = m4(),
    IVP = m4(),
    Sh = m4();
  const cam = { eye: [0, 0, 0], tgt: [0, 0, 0], right: [1, 0, 0], up: [0, 1, 0], yaw: 0, vx: 0, vy: 0 };
  let light = [0, 1, 0];
  let lastCam = null;
  // Nudges the camera for this frame.
  function shake(jx, jy) {
    if (lastCam) {
      const a = lastCam.slice();
      a[5] += jx;
      a[6] += jy;
      setCam(...a);
      lastCam[5] -= 0;
    }
  }
  // Points the camera.
  function setCam(tgt, yaw, pitch, dist, fov, shiftX, shiftY, w, h) {
    const cy = Math.cos(pitch),
      sy = Math.sin(pitch);
    const dx = Math.sin(yaw) * cy,
      dz = Math.cos(yaw) * cy;
    cam.eye = [tgt[0] + dx * dist, tgt[1] + sy * dist, tgt[2] + dz * dist];
    cam.tgt = tgt;
    cam.yaw = yaw;
    lookAt(V, cam.eye, tgt, [0, 1, 0]);
    persp(Pm, fov, w / h, 0.5, 200);
    ident(Sh);
    Sh[12] = shiftX || 0;
    Sh[13] = shiftY || 0;
    mul(Pm, Sh, Pm);
    mul(VP, Pm, V);
    invert(IVP, VP);
    cam.right = [V[0], V[4], V[8]];
    cam.up = [V[1], V[5], V[9]];
    const lx = -0.75,
      lz = 0.35; // low sun from the left (long Firewatch light)
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const L = [lx * c + lz * s, 0.85, -lx * s + lz * c],
      l = Math.hypot(...L);
    light = L.map(v => v / l);
  }
  // World point to clip space.
  function projectNDC(x, y, z) {
    const m = VP,
      w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, w];
  }
  // world (x along arena, h up, y along arena) -> CSS px
  function project(x, h, y) {
    const p = projectNDC(x, h, y);
    return [(p[0] * 0.5 + 0.5) * W, (0.5 - p[1] * 0.5) * H, p[2]];
  }
  // Screen point to the spot on the ground under it.
  function unproject(sx, sy) {
    const nx = (sx / W) * 2 - 1,
      ny = 1 - (sy / H) * 2;
    const t = z => {
      const m = IVP;
      const x = m[0] * nx + m[4] * ny + m[8] * z + m[12],
        y = m[1] * nx + m[5] * ny + m[9] * z + m[13],
        zz = m[2] * nx + m[6] * ny + m[10] * z + m[14],
        w = m[3] * nx + m[7] * ny + m[11] * z + m[15];
      return [x / w, y / w, zz / w];
    };
    const a = t(-1),
      b = t(1);
    const k = a[1] / (a[1] - b[1]);
    return { x: a[0] + (b[0] - a[0]) * k, y: a[2] + (b[2] - a[2]) * k };
  }
  // fit arena (with some height) inside a CSS-px rect
  function fit(rect, flip, pitch, fov) {
    const yaw = flip ? Math.PI : 0;
    const tgt = [9, 0, 16];
    const nz = flip ? 1 : 31,
      fz = flip ? 31.5 : 0.5;
    const pts = [
      [0.9, 0, nz],
      [17.1, 0, nz],
      [-0.5, 0, fz],
      [18.5, 0, fz],
      [9, 0, flip ? -0.5 : 32.5],
      [9, 5.6, flip ? 30 : 2], // top of the far king tower
    ];
    const wN = (rect.w / W) * 2,
      hN = (rect.h / H) * 2;
    let lo = 5,
      hi = 200,
      best = 60,
      sx = 0,
      sy = 0;
    for (let it = 0; it < 30; it++) {
      const d = (lo + hi) / 2;
      setCam(tgt, yaw, pitch, d, fov, 0, 0, W, H);
      let x0 = 9,
        x1 = -9,
        y0 = 9,
        y1 = -9;
      for (const p of pts) {
        const q = projectNDC(p[0], p[1], p[2]);
        x0 = Math.min(x0, q[0]);
        x1 = Math.max(x1, q[0]);
        y0 = Math.min(y0, q[1]);
        y1 = Math.max(y1, q[1]);
      }
      if (x1 - x0 <= wN && y1 - y0 <= hN) {
        hi = d;
        best = d;
        const cxN = ((rect.x + rect.w / 2) / W) * 2 - 1,
          byN = 1 - ((rect.y + rect.h) / H) * 2;
        sx = cxN - (x0 + x1) / 2;
        sy = byN - y0;
      } else lo = d;
    }
    setCam(tgt, yaw, pitch, best, fov, sx, sy, W, H);
    lastCam = [tgt, yaw, pitch, best, fov, sx, sy, W, H];
    return { dist: best, sx, sy, yaw };
  }
  // How many pixels one tile takes up at a spot.
  function scaleAt(x, y) {
    const a = project(x - 0.5, 0, y),
      b = project(x + 0.5, 0, y);
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  }

  // ---------------- frame
  let theme = {
    sky: [0.6, 0.8, 1],
    gnd: [0.5, 0.45, 0.35],
    fog: [0.95, 0.78, 0.62],
    fogr: [30, 120],
    lc: [1.0, 0.86, 0.66],
    sc: [0.42, 0.42, 0.6],
    amb: [0.6, 0.7, 0.9],
    skyTop: [0.35, 0.45, 0.7],
    skyHz: [0.98, 0.75, 0.55],
    water: '#3db4e8',
    water2: '#7fd9ff',
    lava: 0,
    olc: [0.12, 0.07, 0.15],
  };
  // Sets light, shadow, fog and sky colours.
  function setTheme(t) {
    Object.assign(theme, t);
  }
  // Starts a frame.
  function begin() {
    reset();
    TF = TZ = 0;
    TA = 1;
    TOL = 1;
    TE = 0;
    TM = MATS.plain;
    for (const k in MESH) {
      MESH[k].op.n = 0;
      MESH[k].tr.n = 0;
    }
    BB.a.n = BB.add.n = BB.flat.n = 0;
  }
  // Passes the light colours to a shader.
  function setLightU(Pr) {
    gl.uniform3fv(Pr.u.u_l, light);
    gl.uniform3fv(Pr.u.u_lc, theme.lc);
    gl.uniform3fv(Pr.u.u_sc, theme.sc);
    gl.uniform3fv(Pr.u.u_amb, theme.amb);
    gl.uniform3fv(Pr.u.u_fogc, theme.fog);
    gl.uniform2fv(Pr.u.u_fogr, theme.fogr);
  }
  // Draws the collected parts: outlines first, then the lit meshes.
  function drawMeshes(which, olWidth, vp, camEye) {
    gl.useProgram(PL.p);
    gl.uniformMatrix4fv(PL.u.u_vp, false, vp);
    gl.uniform3fv(PL.u.u_cam, camEye);
    setLightU(PL);
    gl.uniform3fv(PL.u.u_olc, theme.olc);
    for (const k in MESH) {
      const M = MESH[k],
        B = M[which];
      if (!B.n) continue;
      gl.bindVertexArray(M.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, M.inst);
      gl.bufferData(gl.ARRAY_BUFFER, B.d.subarray(0, B.n * 28), gl.STREAM_DRAW);
      if (which === 'op') {
        gl.uniform1f(PL.u.u_ol, 0);
        gl.uniform1i(PL.u.u_mode, 0);
        gl.cullFace(gl.BACK);
        gl.drawElementsInstanced(gl.TRIANGLES, M.cnt, gl.UNSIGNED_SHORT, 0, B.n);
        if (olWidth > 0) {
          gl.uniform1f(PL.u.u_ol, olWidth);
          gl.uniform1i(PL.u.u_mode, 1);
          gl.cullFace(gl.FRONT);
          gl.drawElementsInstanced(gl.TRIANGLES, M.cnt, gl.UNSIGNED_SHORT, 0, B.n);
          gl.cullFace(gl.BACK);
        }
      } else {
        gl.uniform1f(PL.u.u_ol, 0);
        gl.uniform1i(PL.u.u_mode, 0);
        gl.drawElementsInstanced(gl.TRIANGLES, M.cnt, gl.UNSIGNED_SHORT, 0, B.n);
      }
    }
  }
  // Draws the collected billboards.
  function drawBB(B, additive) {
    if (!B.n) return;
    gl.useProgram(PB.p);
    gl.uniformMatrix4fv(PB.u.u_vp, false, VP);
    gl.uniform3fv(PB.u.u_r, cam.right);
    gl.uniform3fv(PB.u.u_u, cam.up);
    gl.bindVertexArray(bbVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, bbInst);
    gl.bufferData(gl.ARRAY_BUFFER, B.d.subarray(0, B.n * 12), gl.STREAM_DRAW);
    gl.blendFunc(gl.SRC_ALPHA, additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, B.n);
    gl.enable(gl.CULL_FACE);
  }
  // Draws the frame: sky, ground, scenery, water, units, effects.
  function end(time, olWidth) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(theme.fog[0], theme.fog[1], theme.fog[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.useProgram(PS.p);
    gl.uniform3fv(PS.u.u_top, theme.skyTop);
    gl.uniform3fv(PS.u.u_hz, theme.skyHz);
    gl.uniform3fv(PS.u.u_bot, theme.fog);
    gl.bindVertexArray(skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    if (terr) {
      gl.useProgram(PT.p);
      gl.uniformMatrix4fv(PT.u.u_vp, false, VP);
      gl.uniform3fv(PT.u.u_cam, cam.eye);
      setLightU(PT);
      gl.uniform1f(PT.u.u_t, time);
      gl.uniform1f(PT.u.u_wave, 0);
      gl.bindVertexArray(terr.vao);
      gl.drawArrays(gl.TRIANGLES, 0, terr.n);
      for (const m of STATIC) {
        gl.bindVertexArray(m.vao);
        gl.drawArrays(gl.TRIANGLES, 0, m.n);
      }
    }
    if (grVaos.length) {
      gl.useProgram(PG.p);
      gl.uniformMatrix4fv(PG.u.u_vp, false, VP);
      gl.uniform1i(PG.u.u_t, 0);
      gl.uniform3fv(PG.u.u_fog, theme.fog);
      gl.activeTexture(gl.TEXTURE0);
      const g = grVaos[1];
      gl.bindTexture(gl.TEXTURE_2D, g.tex());
      gl.uniform1f(PG.u.u_b, 1.0);
      gl.uniform2fv(PG.u.u_fc, theme.fogr);
      gl.uniform3fv(PG.u.u_cam, cam.eye);
      gl.uniform3fv(
        PG.u.u_lit,
        [0, 1, 2].map(i => theme.sc[i] + theme.lc[i] * Math.max(0, light[1]) + theme.amb[i] * 0.42),
      );
      gl.bindVertexArray(g.vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (wat) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(PT.p);
      gl.uniformMatrix4fv(PT.u.u_vp, false, VP);
      gl.uniform3fv(PT.u.u_cam, cam.eye);
      setLightU(PT);
      gl.uniform1f(PT.u.u_t, time);
      gl.uniform1f(PT.u.u_wave, 1);
      if (PT.u.u_glow) gl.uniform1f(PT.u.u_glow, theme.lava ? 1 : 0);
      gl.bindVertexArray(wat.vao);
      gl.drawArrays(gl.TRIANGLES, 0, wat.n);
      gl.disable(gl.BLEND);
    }
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    // flat decals / shadows
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    drawBB(BB.flat, false);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    drawMeshes('op', olWidth, VP, cam.eye);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    drawMeshes('tr', 0, VP, cam.eye);
    drawBB(BB.a, false);
    drawBB(BB.add, true);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  // ---------------- offscreen render (portraits)
  let fbo = null,
    fboTex = null,
    fboDepth = null,
    fboW = 0,
    fboH = 0;
  // Draws a small scene into its own canvas, for card art and portraits.
  function renderOff(w, h, eye, tgt, fov, drawFn, opts) {
    if (!ok) return null;
    if (w !== fboW || h !== fboH) {
      if (fbo) {
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(fboTex);
        gl.deleteRenderbuffer(fboDepth);
      }
      fbo = gl.createFramebuffer();
      fboTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, fboTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      fboDepth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, fboDepth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fboDepth);
      fboW = w;
      fboH = h;
    }
    const saveL = light,
      saveTheme = Object.assign({}, theme);
    begin();
    drawFn();
    const v = m4(),
      p = m4(),
      vp = m4();
    lookAt(v, eye, tgt, [0, 1, 0]);
    persp(p, fov, w / h, 0.1, 100);
    mul(vp, p, v);
    const ld = [-0.5, 0.9, 0.8],
      l = Math.hypot(...ld);
    light = ld.map(q => q / l);
    theme.fogr = [500, 600];
    theme.lc = [0.95, 0.86, 0.72];
    theme.sc = [0.42, 0.42, 0.58];
    theme.amb = [0.7, 0.75, 0.9];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    drawMeshes('op', 0, vp, eye);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    drawMeshes('tr', 0, vp, eye);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    light = saveL;
    Object.assign(theme, saveTheme);
    const c2 = document.createElement('canvas');
    c2.width = w;
    c2.height = h;
    const x = c2.getContext('2d');
    const id = x.createImageData(w, h);
    for (let y = 0; y < h; y++) id.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    x.putImageData(id, 0, 0);
    return c2;
  }

  return {
    init,
    resize,
    get ok() {
      return ok;
    },
    wp,
    mat,
    begin,
    end,
    part,
    bill,
    bake,
    bakeBase,
    clearStatic,
    push,
    pop,
    tr,
    sc,
    rx,
    ry,
    rz,
    tint,
    outline,
    emissive,
    col,
    setGround,
    setTerrain,
    setTheme,
    fit,
    shake,
    project,
    unproject,
    scaleAt,
    renderOff,
    cam,
    get canvas() {
      return cv;
    },
  };
})();
