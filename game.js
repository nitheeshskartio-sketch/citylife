// CityLife (Thiruvananthapuram) — a miniature, low-memory Three.js model of MG Road (East Fort → Palayam)
// Streets and building outlines: © OpenStreetMap contributors (ODbL); more building outlines from Google Open Buildings (CC BY 4.0). All 3D is generated here.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const S = 0.1; // miniature scale: 1 scene unit = 10 real metres
const $ = id => document.getElementById(id);
const setLoad = (t, f) => { const sw = $('switch'), m = $('loadmsg') || sw?.querySelector('.lmsg'), b = $('loadbar') || sw?.querySelector('.ltrack i'); if (m) m.textContent = t; if (b) b.style.width = Math.round(f * 100) + '%'; }; // the first loading screen, or the one shown when the area changes
const frame = () => new Promise(r => requestAnimationFrame(() => r()));
let seed = 12345;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = a => a[Math.floor(rnd() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapA = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const C = h => new THREE.Color(h);
const isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touchy');

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.info.autoReset = false; // counted over the whole frame (all passes), reset at its start
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
$('stage').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const root = new THREE.Group(); root.scale.setScalar(S); scene.add(root);
// ---------- hills (the Ponmudi road): an area may carry ground heights; every vertex drawn is lifted by the height under it, so the roads,
// buildings, trees, people and vehicles laid out on flat ground all follow the hills (the map data stays flat, the physics stays 2D) ----------
// three.js copies a material's uniforms when it first compiles it, so these values are plain objects that the copy keeps by reference (not a Vector4
// or an Array, which would be cloned): every material then follows the ground of the area you are in, also after the area changes in place
const uv4 = (x, y, z, w) => ({ x, y, z, w, set(a, b, c, d) { this.x = a; this.y = b; this.z = c; this.w = d; return this; } });
let TERR = null; const terrU = { uTerrT: { value: { 0: null, length: 1 } }, uTerrB: { value: uv4(0, 0, 1, S) }, uTerrN: { value: uv4(1, 1, 0, 0) } };
THREE.ShaderChunk.common += `
uniform sampler2D uTerrT[1]; uniform vec4 uTerrB; uniform vec4 uTerrN;
float terrT_(ivec2 p) { return texelFetch(uTerrT[0], clamp(p, ivec2(0), ivec2(uTerrN.xy) - 1), 0).r; }
float terrainY(vec2 w) { if (uTerrN.z < .5) return 0.; vec2 g = (w / uTerrB.w - uTerrB.xy) / uTerrB.z; ivec2 i = ivec2(floor(g)); vec2 f = g - floor(g);
  return mix(mix(terrT_(i), terrT_(i + ivec2(1, 0)), f.x), mix(terrT_(i + ivec2(0, 1)), terrT_(i + ivec2(1, 1)), f.x), f.y) * uTerrB.w; }
`;
{ const a = THREE.ShaderChunk.project_vertex, b = THREE.ShaderChunk.worldpos_vertex;
  const lift = `vec4 to_ = vec4(0., 0., 0., 1.);
#ifdef USE_INSTANCING
  to_ = instanceMatrix * to_;
#endif
  to_ = modelMatrix * to_;`; // the object's own origin: at the map origin for meshes built in map coordinates (those bend with the ground)
  THREE.ShaderChunk.project_vertex = a.replace('mvPosition = modelViewMatrix * mvPosition;', lift + '\nvec4 tw_ = modelMatrix * mvPosition; tw_.y += abs(to_.x) + abs(to_.z) > .001 ? terrainY(to_.xz) : terrainY(tw_.xz); mvPosition = viewMatrix * tw_;');
  THREE.ShaderChunk.worldpos_vertex = b.replace('worldPosition = modelMatrix * worldPosition;', 'worldPosition = modelMatrix * worldPosition; { ' + lift + '\n worldPosition.y += abs(to_.x) + abs(to_.z) > .001 ? terrainY(to_.xz) : terrainY(worldPosition.xz); }');
  if (a === THREE.ShaderChunk.project_vertex || b === THREE.ShaderChunk.worldpos_vertex) console.warn('terrain: shader chunks not patched');
  for (const k in THREE.ShaderLib) Object.assign(THREE.ShaderLib[k].uniforms, terrU); }
function setupTerrain() { // called once the area's map file is in, before anything is built or drawn
  const t = D.terr; if (!t) return; const bin = atob(t.dm), n0 = t.nx * t.nz, a0 = new Float32Array(n0);
  for (let i = 0; i < n0; i++) { let v = bin.charCodeAt(2 * i) | bin.charCodeAt(2 * i + 1) << 8; if (v > 32767) v -= 65536; a0[i] = v / 10; }
  // a finer 5 m grid, so the road shelves cut into the hillside can be narrow and exact (the map file's grid is too coarse for a hairpin)
  const f = Math.max(1, Math.round(t.d / 5)), d = t.d / f, nx = (t.nx - 1) * f + 1, nz = (t.nz - 1) * f + 1, n = nx * nz, a = new Float32Array(n);
  for (let j = 0; j < nz; j++) { const gz = j / f, j0 = Math.min(t.nz - 2, Math.floor(gz)), fz = gz - j0;
    for (let i = 0; i < nx; i++) { const gx = i / f, i0 = Math.min(t.nx - 2, Math.floor(gx)), fx = gx - i0, k = j0 * t.nx + i0;
      a[j * nx + i] = (a0[k] * (1 - fx) + a0[k + 1] * fx) * (1 - fz) + (a0[k + t.nx] * (1 - fx) + a0[k + t.nx + 1] * fx) * fz; } }
  if (D.sea && D.sea.length || D.cliffs && D.cliffs.length) { // the coast (Varkala): the sea flat at sea level, a beach sloping up out of it, and the
    // mapped cliffs cut as sheer red faces from the plateau down to the beach (the 20 m height grid alone smooths them into a slope)
    const SEA = -(t.base || 0), sea = new Uint8Array(n), dist = new Float32Array(n).fill(1e9), src = a.slice();
    for (const f of D.sea || []) { const p = V(f); for (let j = 0; j < nz; j++) { const z = t.z0 + j * d, xs = [];
      for (let k = 0; k < p.length; k++) { const A = p[k], B = p[(k + 1) % p.length]; if ((A[1] > z) !== (B[1] > z)) xs.push(A[0] + (z - A[1]) / (B[1] - A[1]) * (B[0] - A[0])); }
      xs.sort((u, v) => u - v); for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - t.x0) / d)); i <= Math.min(nx - 1, Math.floor((xs[k + 1] - t.x0) / d)); i++) sea[j * nx + i] = 1; } }
    for (let i = 0; i < n; i++) if (sea[i] || src[i] <= SEA + .3) { sea[i] = 1; dist[i] = 0; a[i] = SEA - .6; }
    const dg = d * Math.SQRT2; // distance from the water's edge, two chamfer passes
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (i) dist[k] = Math.min(dist[k], dist[k - 1] + d); if (j) { dist[k] = Math.min(dist[k], dist[k - nx] + d); if (i) dist[k] = Math.min(dist[k], dist[k - nx - 1] + dg); if (i < nx - 1) dist[k] = Math.min(dist[k], dist[k - nx + 1] + dg); } }
    for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const k = j * nx + i; if (i < nx - 1) dist[k] = Math.min(dist[k], dist[k + 1] + d); if (j < nz - 1) { dist[k] = Math.min(dist[k], dist[k + nx] + d); if (i < nx - 1) dist[k] = Math.min(dist[k], dist[k + nx + 1] + dg); if (i) dist[k] = Math.min(dist[k], dist[k + nx - 1] + dg); } }
    for (let i = 0; i < n; i++) if (!sea[i] && dist[i] < 60) a[i] = Math.min(a[i], SEA + .5 + dist[i] * .06 + Math.max(0, dist[i] - 30) * .5); // the beach: a shallow slope for 30 m, then the land again
    const H0 = (x, z) => src[clamp(Math.round((z - t.z0) / d), 0, nz - 1) * nx + clamp(Math.round((x - t.x0) / d), 0, nx - 1)];
    const best = new Float32Array(n).fill(1e9), sgn = new Float32Array(n), top = new Float32Array(n);
    for (const f of D.cliffs || []) { const p = V(f), c = cumul(p), L = c[c.length - 1]; if (L < 10) continue;
      for (let k = 0, ns = Math.ceil(L / 4); k <= ns; k++) { const q = along(p, c, L * k / ns), q2 = along(p, c, Math.min(L, L * k / ns + 2)), q1 = along(p, c, Math.max(0, L * k / ns - 2)), tl = Math.hypot(q2[0] - q1[0], q2[1] - q1[1]) || 1;
        let nxv = -(q2[1] - q1[1]) / tl, nzv = (q2[0] - q1[0]) / tl; if (H0(q[0] + nxv * 30, q[1] + nzv * 30) < H0(q[0] - nxv * 30, q[1] - nzv * 30)) { nxv = -nxv; nzv = -nzv; } // the normal points inland
        const T_ = Math.max(SEA + 8, H0(q[0] + nxv * 45, q[1] + nzv * 45), H0(q[0] + nxv * 25, q[1] + nzv * 25)), R = 45;
        for (let j = Math.max(0, Math.floor((q[1] - R - t.z0) / d)); j <= Math.min(nz - 1, Math.ceil((q[1] + R - t.z0) / d)); j++) for (let i = Math.max(0, Math.floor((q[0] - R - t.x0) / d)); i <= Math.min(nx - 1, Math.ceil((q[0] + R - t.x0) / d)); i++) {
          const dx = t.x0 + i * d - q[0], dz = t.z0 + j * d - q[1], dd = Math.hypot(dx, dz), id = j * nx + i; if (dd < best[id]) { best[id] = dd; sgn[id] = dx * nxv + dz * nzv; top[id] = T_; } } } }
    for (let i = 0; i < n; i++) if (best[i] < 45 && !sea[i]) { const sd = sgn[i];
      if (sd > 1.5) { const w = sd < 30 ? 1 : 1 - (sd - 30) / 15; a[i] = Math.max(a[i], a[i] * (1 - w) + top[i] * w); } // the plateau runs level right to the edge
      else a[i] = Math.min(a[i], SEA + 1 + Math.max(0, -sd) * .04); } } // the foot: the beach
  let dams = [], g0 = null; if (D.dams && D.dams.length) { // the dams: the ground raised along each to its crest, so a road mapped over one runs on top of the wall
    const src = a.slice(); g0 = (x, z) => { const gx = clamp((x - t.x0) / d, 0, nx - 1.001), gz = clamp((z - t.z0) / d, 0, nz - 1.001), i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, k = j * nx + i; return (src[k] * (1 - fx) + src[k + 1] * fx) * (1 - fz) + (src[k + nx] * (1 - fx) + src[k + nx + 1] * fx) * fz; };
    dams = damLayout(g0);
    for (const dm of dams) for (const [x, z] of dm.p) { const i0 = Math.max(0, Math.floor((x - 4 - t.x0) / d)), i1 = Math.min(nx - 1, Math.ceil((x + 4 - t.x0) / d)), j0 = Math.max(0, Math.floor((z - 4 - t.z0) / d)), j1 = Math.min(nz - 1, Math.ceil((z + 4 - t.z0) / d));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.hypot(t.x0 + i * d - x, t.z0 + j * d - z) < 3.6) a[j * nx + i] = Math.max(a[j * nx + i], dm.crest); } }
  { // roads are cut into the hillside: level across, the slope eased along them, blending back into the hill beyond
    const src = a.slice(), H0 = (x, z) => { const gx = clamp((x - t.x0) / d, 0, nx - 1.001), gz = clamp((z - t.z0) / d, 0, nz - 1.001), i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, k = j * nx + i; return (src[k] * (1 - fx) + src[k + 1] * fx) * (1 - fz) + (src[k + nx] * (1 - fx) + src[k + nx + 1] * fx) * fz; };
    const best = new Float32Array(n).fill(1e9), tgt = new Float32Array(n), wt = new Float32Array(n);
    for (const r of D.roads) { if (r[2]) continue; const tn = D.types[r[0]];
      const p = V(r[5]), c = cumul(p), L = c[c.length - 1]; if (L < 5) continue; const hw = Math.min(roadW(tn, r[3], r[1]), 6.8) / 2, R0 = hw + 9, R1 = hw + 30, ns = Math.ceil(L / 5), hs = [], xs = [];
      const onDam = []; for (let k = 0; k <= ns; k++) { const q = along(p, c, L * k / ns); xs.push(q); let hq = H0(q[0], q[1]), od = 0;
        for (const dm of dams) for (const u of dm.p) if (Math.abs(u[0] - q[0]) < 6 && Math.abs(u[1] - q[1]) < 6 && Math.hypot(u[0] - q[0], u[1] - q[1]) < 6) { hq = dm.crest; od = 1; break; } // along the top of a dam
        hs.push(hq); onDam.push(od); }
      const sm = hs.map((_, k) => { let s_ = 0, w_ = 0; for (let j = Math.max(0, k - 2); j <= Math.min(ns, k + 2); j++) { s_ += hs[j]; w_++; } return s_ / w_; }); // eased a little along the road (±10 m), so roads still meet level at junctions
      for (let k = 0; k <= ns; k++) { const [x, z] = xs[k], i0 = Math.max(0, Math.floor((x - R1 - t.x0) / d)), i1 = Math.min(nx - 1, Math.ceil((x + R1 - t.x0) / d)), j0 = Math.max(0, Math.floor((z - R1 - t.z0) / d)), j1 = Math.min(nz - 1, Math.ceil((z + R1 - t.z0) / d));
        const r0 = onDam[k] ? hw + .5 : R0, r1 = onDam[k] ? hw + 1.5 : R1; // on a dam: only the carriageway itself, the wall's faces do the rest
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dd = Math.hypot(t.x0 + i * d - x, t.z0 + j * d - z), id = j * nx + i;
          if (dd < best[id] && dd < r1) { best[id] = dd; tgt[id] = onDam[k] ? hs[k] : sm[k]; wt[id] = dd < r0 ? 1 : 1 - (dd - r0) / (r1 - r0); } } } }
    for (let i = 0; i < n; i++) if (wt[i] > 0) { const w = wt[i] * wt[i] * (3 - 2 * wt[i]); a[i] = a[i] * (1 - w) + tgt[i] * w; } }
  let lo = 1e9, hi = -1e9; for (let i = 0; i < n; i++) { lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]); }
  TERR = { x0: t.x0, z0: t.z0, d, nx, nz, h: a, lo, hi, base: t.base || 0, dams, g0 }; TERR.lowland = hi + TERR.base < 150; // the coast (Varkala): no hill forest, no big game
  const tex = new THREE.DataTexture(a, nx, nz, THREE.RedFormat, THREE.FloatType); tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.needsUpdate = true;
  terrU.uTerrT.value[0] = tex; terrU.uTerrB.value.set(t.x0, t.z0, d, S); terrU.uTerrN.value.set(nx, nz, 1, 0); }
function terrH(x, z) { // ground height (m) at a map point, as the shaders see it
  if (!TERR) return 0; const T = TERR, gx = (x - T.x0) / T.d, gz = (z - T.z0) / T.d, i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
  const h = (a, b) => T.h[clamp(b, 0, T.nz - 1) * T.nx + clamp(a, 0, T.nx - 1)];
  return (h(i, j) * (1 - fx) + h(i + 1, j) * fx) * (1 - fz) + (h(i, j + 1) * (1 - fx) + h(i + 1, j + 1) * fx) * fz; }
{ // objects are culled by where they are drawn, on the hills, not where the flat map has them
  const sp = new THREE.Sphere(), orig = THREE.Frustum.prototype.intersectsObject;
  THREE.Frustum.prototype.intersectsObject = function (o) { const m = o.material; if (!TERR || !m || m.isShaderMaterial) return orig.call(this, o); // shader passes (the screen-filling quads of the picture effects) are not lifted
    const bs = o.boundingSphere !== undefined ? (o.boundingSphere || (o.computeBoundingSphere(), o.boundingSphere)) : (o.geometry.boundingSphere || (o.geometry.computeBoundingSphere(), o.geometry.boundingSphere));
    sp.copy(bs).applyMatrix4(o.matrixWorld);
    if (sp.radius > 25) { sp.center.y += (TERR.lo + TERR.hi) / 2 * S; sp.radius += (TERR.hi - TERR.lo) / 2 * S; } else { sp.center.y += terrH(sp.center.x / S, sp.center.z / S) * S; sp.radius += .4; }
    return this.intersectsSphere(sp); }; }
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.02, 1200);
const hemi = new THREE.HemisphereLight(0xd9ecff, 0x6b5a3a, 1.3); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d0, 2.6);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);
scene.fog = new THREE.Fog(0xcfe0d4, 120, 520);
// sky reflections for paint, chrome and window glass (a small prefiltered gradient sky + sun)
const pmrem = new THREE.PMREMGenerator(renderer);
function skyEnv(top, hor, bot, sunCol) {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide,
    uniforms: { top: { value: C(top) }, hor: { value: C(hor) }, bot: { value: C(bot) } },
    vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform vec3 top,hor,bot;varying vec3 p;void main(){vec3 c=p.y>0.?mix(hor,top,pow(p.y,.55)):mix(hor,bot,pow(-p.y,.35));gl_FragColor=vec4(c,1.);}' })));
  const sm = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(sunCol).multiplyScalar(12) })); sm.position.set(28, 34, 18); s.add(sm);
  const t = pmrem.fromScene(s, 0).texture; s.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); return t;
}
const ENVS = [skyEnv(0x5d9bd5, 0xe9efe9, 0x55603f, 0xfff2d8), skyEnv(0x6a5a8a, 0xf6b37f, 0x3e3a2c, 0xff9a50), skyEnv(0x0a1228, 0x1c2742, 0x0b0d10, 0x445577)];
scene.environment = ENVS[0];
scene.background = new THREE.Color(0xcfe0d4);

// ---------- small helpers ----------
const V = f => { const a = []; for (let i = 0; i < f.length; i += 2) a.push([f[i], f[i + 1]]); return a; };
function area(p) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; } return a / 2; }
function pip(x, z, p) { let ins = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const xi = p[i][0], zi = p[i][1], xj = p[j][0], zj = p[j][1]; if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) ins = !ins; } return ins; }
function cumul(p) { const c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return c; }
function along(p, c, s) { // point + tangent at arc length s
  s = clamp(s, 0, c[c.length - 1]);
  let i = 1; while (i < c.length - 1 && c[i] < s) i++;
  const a = p[i - 1], b = p[i], L = (c[i] - c[i - 1]) || 1, f = (s - c[i - 1]) / L;
  const tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, tx, tz];
}
class GB { // flat-shaded geometry builder with vertex colours
  constructor(uv) { this.p = []; this.c = []; this.u = uv ? [] : null; }
  tri(a, b, c, col, ua, ub, uc, up) {
    if (TERR) { const e = Math.max(Math.hypot(a[0] - b[0], a[2] - b[2]), Math.hypot(b[0] - c[0], b[2] - c[2]), Math.hypot(c[0] - a[0], c[2] - a[2]));
      if (e > 12) { const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], mu = (p, q) => p && q ? [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] : undefined;
        const ab = m(a, b), bc = m(b, c), ca = m(c, a), uab = mu(ua, ub), ubc = mu(ub, uc), uca = mu(uc, ua);
        this.tri(a, ab, ca, col, ua, uab, uca, up); this.tri(ab, b, bc, col, uab, ub, ubc, up); this.tri(ca, bc, c, col, uca, ubc, uc, up); this.tri(ab, bc, ca, col, uab, ubc, uca, up); return; } }
    if (up) { const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]); if (ny < 0) { [b, c] = [c, b]; [ub, uc] = [uc, ub]; } }
    this.p.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) this.c.push(col.r, col.g, col.b);
    if (this.u) this.u.push(...(ua || [0, 0]), ...(ub || [0, 0]), ...(uc || [0, 0]));
  }
  quad(a, b, c, d, col, ua, ub, uc, ud, up) { this.tri(a, b, c, col, ua, ub, uc, up); this.tri(a, c, d, col, ua, uc, ud, up); }
  // vertical quad a,b (bottom) c,d (top) with a colour for the bottom edge and one for the top edge
  vquad(a, b, c, d, cb, ct, ua, ub, uc, ud) {
    if (TERR && Math.hypot(b[0] - a[0], b[2] - a[2]) > 12) { const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], mu = (p, q) => p && q ? [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] : undefined; // a long wall: in pieces, so it follows the ground
      const ab = m(a, b), dc = m(d, c); this.vquad(a, ab, dc, d, cb, ct, ua, mu(ua, ub), mu(ud, uc), ud); this.vquad(ab, b, c, dc, cb, ct, mu(ua, ub), ub, uc, mu(ud, uc)); return; }
    for (const [P, Q, R, cp, cq, cr, up_, uq, ur] of [[a, b, c, cb, cb, ct, ua, ub, uc], [a, c, d, cb, ct, ct, ua, uc, ud]]) {
      this.p.push(...P, ...Q, ...R); for (const k of [cp, cq, cr]) this.c.push(k.r, k.g, k.b); if (this.u) this.u.push(...up_, ...uq, ...ur); }
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.u) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.computeVertexNormals(); g.computeBoundingSphere(); g.computeBoundingBox();
    this.p = this.c = this.u = null;
    // static scenery: once the vertex data is on the GPU, drop the JavaScript copy to keep memory low
    if (KEEP_ARRAYS) GEOS.push(g); for (const k in g.attributes) g.attributes[k].onUpload(function () { this.up = true; if (!KEEP_ARRAYS) this.array = null; });
    return g;
  }
}
// geometry built during loading keeps its vertex data until the road-clearance sweep has run, then the copies are freed
const GEOS = []; let KEEP_ARRAYS = true;
function freeGeoArrays() { KEEP_ARRAYS = location.search.includes('keep'); if (KEEP_ARRAYS) return; for (const g of GEOS) for (const k in g.attributes) if (g.attributes[k].up) g.attributes[k].array = null; GEOS.length = 0; }
function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; return t;
}
// coloured box/cylinder parts merged into one geometry → one draw call per vehicle
function part(g, x, y, z, hex, rx = 0, ry = 0, rz = 0) {
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  const col = C(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (g.index) g = g.toNonIndexed();
  return g;
}
const box = (w, h, d, x, y, z, c, rx, ry, rz) => part(new THREE.BoxGeometry(w, h, d), x, y, z, c, rx, ry, rz);
const cyl = (r1, r2, h, x, y, z, c, rx = 0, ry = 0, rz = 0, seg = 10) => part(new THREE.CylinderGeometry(r1, r2, h, seg), x, y, z, c, rx, ry, rz);
const wheel = (x, y, z, r, w) => [cyl(r, r, w, x, y, z, 0x1b1b1b, 0, 0, Math.PI / 2, 12), cyl(r * .5, r * .5, w + .02, x, y, z, 0x9a9a9a, 0, 0, Math.PI / 2, 8)];
const vcMat = new THREE.MeshLambertMaterial({ vertexColors: true });
function model(parts, mat = vcMat) {
  if (!parts.flat().length) return new THREE.Group();
  const g = mergeGeometries(parts.flat().map(p => { p.deleteAttribute('uv'); return p; }));
  const m = new THREE.Mesh(g, mat); m.castShadow = true; return m;
}

// ---------- textures ----------
// facade texture: 4 bays × 4 floors (14 m × 13.2 m). Kerala windows with grills, sunshade shadows, monsoon streaks
const BAYS = []; for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) BAYS.push([bx * 128, fy * 128, (bx + fy * 3) % 7 !== 3]);
const winTex = canvasTex(512, 512, (x, w, h) => {
  x.fillStyle = '#f3f0e8'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${Math.random() < .5 ? '90,80,60' : '255,255,255'},${Math.random() * .06})`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 4, 1 + Math.random() * 4); }
  for (const [ox, oy, win] of BAYS) {
    x.fillStyle = 'rgba(0,0,0,.06)'; x.fillRect(ox, oy + 120, 128, 8);
    if (!win) continue;
    x.fillStyle = 'rgba(0,0,0,.2)'; x.fillRect(ox + 18, oy + 22, 92, 8);
    x.fillStyle = '#d9d3c5'; x.fillRect(ox + 24, oy + 28, 80, 70);
    const g = x.createLinearGradient(0, oy + 30, 0, oy + 96); g.addColorStop(0, '#6d8798'); g.addColorStop(1, '#2a3640'); x.fillStyle = g; x.fillRect(ox + 28, oy + 32, 72, 62);
    x.fillStyle = '#1d1d1d'; for (let k = 0; k < 8; k++) x.fillRect(ox + 31 + k * 9, oy + 32, 2, 62); x.fillRect(ox + 28, oy + 62, 72, 2);
    x.fillStyle = '#e9e4d8'; x.fillRect(ox + 62, oy + 32, 4, 62); x.fillRect(ox + 22, oy + 97, 84, 4);
    for (let k = 0; k < 5; k++) { const sx = ox + 26 + Math.random() * 76, sw = 2 + Math.random() * 6, sl = 8 + Math.random() * 22, sg = x.createLinearGradient(0, oy + 101, 0, oy + 101 + sl); sg.addColorStop(0, 'rgba(70,60,45,.28)'); sg.addColorStop(1, 'rgba(70,60,45,0)'); x.fillStyle = sg; x.fillRect(sx, oy + 101, sw, sl); }
  }
  for (let i = 0; i < 40; i++) { const gx = Math.random() * w, gy = Math.random() * h, r = 10 + Math.random() * 40, rg = x.createRadialGradient(gx, gy, 1, gx, gy, r); rg.addColorStop(0, 'rgba(60,70,40,.07)'); rg.addColorStop(1, 'rgba(60,70,40,0)'); x.fillStyle = rg; x.fillRect(gx - r, gy - r, r * 2, r * 2); }
});
winTex.wrapS = winTex.wrapT = THREE.RepeatWrapping;
const winRM = canvasTex(512, 512, (x, w, h) => { // G = roughness, B = metalness
  x.fillStyle = 'rgb(0,235,0)'; x.fillRect(0, 0, w, h);
  for (const [ox, oy, win] of BAYS) if (win) { x.fillStyle = 'rgb(0,120,0)'; x.fillRect(ox + 24, oy + 28, 80, 70); x.fillStyle = 'rgb(0,150,35)'; x.fillRect(ox + 28, oy + 32, 72, 62); /* window glass: satin, barely metallic, so it does not mirror the sky into your eyes */ }
}, false);
winRM.wrapS = winRM.wrapT = THREE.RepeatWrapping;
const winEm = canvasTex(512, 512, (x, w, h) => {
  x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
  for (const [ox, oy, win] of BAYS) { if (!win || Math.random() < .45) continue; x.fillStyle = Math.random() < .3 ? '#cfe3ff' : '#ffc66b'; x.fillRect(ox + 28, oy + 32, 72, 62); x.fillStyle = '#000'; for (let k = 0; k < 8; k++) x.fillRect(ox + 31 + k * 9, oy + 32, 2, 62); }
});
winEm.wrapS = winEm.wrapT = THREE.RepeatWrapping;
const groundTex = canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = '#7f9a52'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 1600; i++) { x.fillStyle = pick(['#6f8c45', '#8fa85e', '#a07850', '#93a35c', '#6b8640', '#b08a5e']); x.globalAlpha = .35; const r = 2 + Math.random() * 9; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, r, 0, 7); x.fill(); }
});
groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;

// shop signboard atlas: 4 columns × 8 rows
const SHOPS = [
  ['ഹോട്ടൽ', 'HOTEL', '#b3261e', '#fff'], ['ബേക്കറി', 'BAKERY', '#f2c230', '#3a1d00'], ['മെഡിക്കൽസ്', 'MEDICALS', '#0d7d4f', '#fff'],
  ['ജ്വല്ലറി', 'JEWELLERY', '#6b0f2a', '#f7d77a'], ['ടെക്സ്റ്റൈൽസ്', 'TEXTILES', '#1f4fa0', '#fff'], ['ചായക്കട', 'TEA STALL', '#f6efe0', '#a3200f'],
  ['സ്റ്റോഴ്സ്', 'STORES', '#0f5c6b', '#ffe8a3'], ['ലോട്ടറി', 'LOTTERY', '#e8541a', '#fff'], ['മൊബൈൽസ്', 'MOBILES', '#2b2b2b', '#39d0ff'],
  ['ബുക്സ്', 'BOOK HOUSE', '#7a3e12', '#fff3d6'], ['സിൽക്സ്', 'SILKS', '#9d1258', '#ffd84d'], ['ഹാർഡ്‌വെയർ', 'HARDWARE', '#d3d3cf', '#1c3d8f'],
  ['ഫാൻസി', 'FANCY', '#ff7ab3', '#3b0030'], ['ബാങ്ക്', 'BANK', '#123d74', '#fff'], ['ഒപ്റ്റിക്കൽസ്', 'OPTICALS', '#ffffff', '#c8102e'], ['സൂപ്പർമാർക്കറ്റ്', 'SUPERMARKET', '#1d8a3a', '#fff'],
];
let atlas, realAtlas = null, shopMat2 = null, realShops = [];
const SHOPG = new Map(), SHOP_COL = { clothes: ['#1f4fa0', '#fff'], fashion: ['#1f4fa0', '#fff'], boutique: ['#9d1258', '#ffd84d'], tailor: ['#3b5e8c', '#fff'], textiles: ['#9d1258', '#ffd84d'],
  jewelry: ['#6b0f2a', '#f7d77a'], bakery: ['#f2c230', '#3a1d00'], confectionery: ['#ff7ab3', '#3b0030'], supermarket: ['#1d8a3a', '#fff'], convenience: ['#0f5c6b', '#ffe8a3'], general: ['#0f5c6b', '#ffe8a3'],
  mobile_phone: ['#2b2b2b', '#39d0ff'], electronics: ['#123d74', '#fff'], computer: ['#123d74', '#fff'], hardware: ['#d3d3cf', '#1c3d8f'], books: ['#7a3e12', '#fff3d6'], stationery: ['#7a3e12', '#fff3d6'],
  optician: ['#ffffff', '#c8102e'], shoes: ['#3d2b1f', '#ffd27a'], hairdresser: ['#5a2a6b', '#fff'], beauty: ['#5a2a6b', '#fff'], car: ['#b3261e', '#fff'], car_repair: ['#4a4d50', '#ffd84d'], motorcycle: ['#b3261e', '#fff'],
  furniture: ['#6b4a2b', '#fff'], chemist: ['#0d7d4f', '#fff'], medical_supply: ['#0d7d4f', '#fff'], butcher: ['#8f1d1d', '#fff'], greengrocer: ['#2f7d32', '#fff'], gift: ['#e8541a', '#fff'], sports: ['#0b6e4f', '#fff'], photo: ['#222', '#ffcf4d'] };
const SHOP_WORD = { clothes: 'TEXTILES', fashion: 'FASHIONS', boutique: 'BOUTIQUE', tailor: 'TAILORS', jewelry: 'JEWELLERS', bakery: 'BAKERY', confectionery: 'SWEETS', supermarket: 'SUPERMARKET', convenience: 'STORES', general: 'STORES',
  mobile_phone: 'MOBILES', electronics: 'ELECTRONICS', computer: 'COMPUTERS', hardware: 'HARDWARES', books: 'BOOK STALL', stationery: 'STATIONERY', optician: 'OPTICALS', shoes: 'FOOTWEAR', hairdresser: 'SALOON', beauty: 'BEAUTY PARLOUR',
  car: 'MOTORS', car_repair: 'WORKSHOP', motorcycle: 'MOTORS', furniture: 'FURNITURE', chemist: 'MEDICALS', medical_supply: 'MEDICALS', butcher: 'MEAT STALL', greengrocer: 'VEGETABLES', gift: 'GIFT HOUSE', sports: 'SPORTS', photo: 'STUDIO' };
const cellR = i => { const u0 = (i % 4) / 4, v1 = 1 - Math.floor(i / 4) / 40; return [u0, v1 - 1 / 40, u0 + .25, v1]; };
function makeRealShops() { // the real names of the shops along the street (OpenStreetMap), painted on the boards
  realShops = (D.shops || []).slice(0, 160); SHOPG.clear(); if (!realShops.length) return;
  realShops.forEach(([, , , x, z], i) => { const k = Math.floor(x / 25) + ',' + Math.floor(z / 25); if (!SHOPG.has(k)) SHOPG.set(k, []); SHOPG.get(k).push(i); });
  realAtlas = canvasTex(2048, 2048, (x) => {
    realShops.forEach(([en, ml, kind], i) => { const cx = (i % 4) * 512, cy = Math.floor(i / 4) * 51.2, [bg, fg] = SHOP_COL[kind] || pick([['#b3261e', '#fff'], ['#0f5c6b', '#ffe8a3'], ['#1f4fa0', '#fff'], ['#f6efe0', '#a3200f'], ['#2b2b2b', '#ffcf4d']]);
      x.fillStyle = bg; x.fillRect(cx, cy, 512, 51.2); x.strokeStyle = fg; x.globalAlpha = .45; x.lineWidth = 3; x.strokeRect(cx + 4, cy + 4, 504, 43); x.globalAlpha = 1;
      x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; const word = SHOP_WORD[kind] || '', nm = en.toUpperCase();
      if (ml) { x.font = '800 20px "Baloo Chettan 2", sans-serif'; x.fillText(ml, cx + 256, cy + 15, 490); x.font = '800 18px "Baloo Chettan 2", sans-serif'; x.fillText(nm, cx + 256, cy + 37, 490); }
      else { x.font = '800 27px "Baloo Chettan 2", sans-serif'; x.fillText(nm, cx + 256, cy + (word && !nm.includes(word) ? 20 : 27), 490); if (word && !nm.includes(word)) { x.font = '700 13px "Baloo Chettan 2", sans-serif'; x.fillText(word, cx + 256, cy + 41, 490); } } });
  });
  shopMat2 = new THREE.MeshLambertMaterial({ map: realAtlas, side: THREE.DoubleSide, emissiveMap: realAtlas, emissive: 0xffffff, emissiveIntensity: 0 });
}
function realShopAt(x, z) { if (!realShops.length) return -1; let bi = -1, bd = 22; const gx = Math.floor(x / 25), gz = Math.floor(z / 25);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of SHOPG.get((gx + i) + ',' + (gz + j)) || []) { const d = Math.hypot(realShops[k][3] - x, realShops[k][4] - z); if (d < bd) { bd = d; bi = k; } } return bi; }
function makeAtlas() {
  atlas = canvasTex(1024, 1024, (x) => {
    for (let i = 0; i < 32; i++) {
      const cx = (i % 4) * 256, cy = Math.floor(i / 4) * 128;
      if (i < 24) {
        const [ml, en, bg, fg] = SHOPS[i % SHOPS.length];
        x.fillStyle = bg; x.fillRect(cx, cy, 256, 128);
        x.strokeStyle = fg; x.globalAlpha = .5; x.lineWidth = 4; x.strokeRect(cx + 6, cy + 6, 244, 116); x.globalAlpha = 1;
        x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
        const pre = i >= 16 ? pick(['SREE ', 'NEW ', 'KERALA ', 'CITY ']) : '';
        x.font = '800 50px "Baloo Chettan 2", sans-serif'; x.fillText(ml, cx + 128, cy + 50, 236);
        x.font = '700 26px "Baloo Chettan 2", sans-serif'; x.fillText(pre + en, cx + 128, cy + 100, 236);
      } else if (i < 28) { // shop interior: shelves with goods
        x.fillStyle = '#3a2a1a'; x.fillRect(cx, cy, 256, 128);
        for (let r = 0; r < 4; r++) { x.fillStyle = '#6d4c2f'; x.fillRect(cx, cy + 28 + r * 28, 256, 4); for (let k = 0; k < 18; k++) { x.fillStyle = `hsl(${Math.random() * 360},65%,${45 + Math.random() * 20}%)`; x.fillRect(cx + 4 + k * 14, cy + 8 + r * 28, 10, 20); } }
        x.fillStyle = 'rgba(255,220,150,.25)'; x.fillRect(cx, cy, 256, 128);
      } else { // awning stripes
        const c2 = ['#c8102e', '#1f6f3a', '#1f4fa0', '#e8a20c'][i - 28];
        for (let k = 0; k < 16; k++) { x.fillStyle = k % 2 ? '#f6efe0' : c2; x.fillRect(cx + k * 16, cy, 16, 128); }
      }
    }
  });
}
const cell = i => { const u0 = (i % 4) / 4, v1 = 1 - Math.floor(i / 4) / 8; return [u0, v1 - 1 / 8, u0 + .25, v1]; };
function textTex(lines, w, h, bg, fg) {
  return canvasTex(w, h, (x) => {
    x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
    lines.forEach(([t, sz, y]) => { x.font = `800 ${sz}px "Baloo Chettan 2", sans-serif`; x.fillText(t, w / 2, y, w - 16); });
  });
}

// ---------- world state ----------
let D, bounds, route, rcum, RLEN, stops = [], links = [], jAdj = [], roadsP = [];
// ---------- areas: the wider city is cut into overlapping areas; only the one around the bus is built ----------
let REGIONS = [], REGION = null, regT = 0, switching = false;
const BUILD = '20270102b'; // bump when the map files change, so no browser mixes old and new ones
const regionAt = (x, z) => REGIONS.find(r => x >= r.cell[0] && x <= r.cell[2] && z >= r.cell[1] && z <= r.cell[3]);
async function loadRegionData(id) {
  if (window.TRIV_REGIONS) { const b = atob(TRIV_REGIONS.data[id]), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).json(); }
  const r = await fetch('regions/' + id + '.json?v=' + BUILD, { cache: 'no-cache' }); if (!r.ok) throw new Error('map file regions/' + id + '.json: ' + r.status); return await r.json();
}
// the trip state is handed across the area change in the tab's session storage; the window name and, only if the browser refuses storage, the address are fallbacks
const cleanURL = () => { try { if (location.hash.includes('trip=')) history.replaceState(null, '', location.pathname + location.search); } catch (e) {} };
function readTrip() {
  let st = null;
  try { const j = sessionStorage.getItem('triv-trip'); if (j) { sessionStorage.removeItem('triv-trip'); st = JSON.parse(j); } } catch (e) {}
  try { if (typeof window.name === 'string' && window.name.startsWith('triv-trip:')) { if (!st) st = JSON.parse(window.name.slice(10)); window.name = ''; } } catch (e) { window.name = ''; }
  if (!st) try { const m = location.hash.match(/trip=([^&]+)/); if (m) st = JSON.parse(decodeURIComponent(m[1])); } catch (e) {}
  cleanURL(); return st; }
// progress kept between visits: where you were, your vehicle, its damage, fares, the clock and camera. Reopening the game carries on from there
const SAVE_KEY = 'citylife-save';
function readSave() { try { const j = localStorage.getItem(SAVE_KEY); const sv = j && JSON.parse(j); return sv && sv.x !== undefined ? sv : null; } catch (e) { return null; } }
function writeSave() { if (!REGION || switching || !bus || bus.x === undefined) return; try { localStorage.setItem(SAVE_KEY, JSON.stringify(Object.assign(tripState(), { v: 0, t: Date.now() }))); } catch (e) {} }
function startOver() { try { localStorage.removeItem(SAVE_KEY); sessionStorage.removeItem('triv-trip'); sessionStorage.removeItem('triv-shot'); } catch (e) {} switching = true; window.name = ''; try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} location.reload(); }
function tripState(extra) { return Object.assign({ nav: nav && !nav.arrived ? [Math.round(nav.dest.x), Math.round(nav.dest.z), nav.dest.name] : undefined, dmg: bus.dmgBy ? Object.assign({}, bus.dmgBy, { [VP.k]: [bus.dmg, bus.broken] }) : undefined, r: REGION.id, x: +bus.x.toFixed(1), z: +bus.z.toFixed(1), h: +bus.h.toFixed(3), v: +bus.v.toFixed(2), fare: bus.fare, rdir: bus.rdir, cam: camMode, auto: bus.auto, veh: VP.k, ssn: SEASON || undefined, taxi: taxiState(), clk: [Math.round(CLOCK.min * 10) / 10, CLOCK.day, rateIdx] }, extra || {}); }
const LOAD_TIPS = ['Press F to get out and walk, and F again by a vehicle to get in', 'Hold Space for the handbrake', 'Press C to change the camera', 'Hold Shift to run when on foot', 'Brake before a bend: the nose dips and the car turns in', 'Go easy over the speed humps, or the wheels leave the road'];
const swLog = []; // times of the recent area changes: never more than 4 in 40 s (a guard against going back and forth at an edge)
async function switchRegion(r, st) { // the next area is built in place, without reloading the page: the shaders, vehicle models, sounds and settings all stay
  if (switching) return; { const now = Date.now(); while (swLog.length && now - swLog[0] > 40000) swLog.shift(); if (swLog.length >= 4) return; swLog.push(now); }
  switching = true; if (engG) engG.gain.value = 0;
  let shot = ''; try { composer.render(0); shot = renderer.domElement.toDataURL('image/jpeg', .72); } catch (e) {} // the last picture, kept on screen (blurred) until the next area is ready
  // a loading screen over the last picture: where you are going, how far along it is, and a tip
  const ov = document.createElement('div'); ov.id = 'switch'; ov.className = 'trans det'; if (shot) ov.style.setProperty('--shot', `url(${shot})`);
  ov.innerHTML = `<div><p class="lk">Now entering</p><h1>${esc(r.name || 'Next area')}</h1><div class="ltrack"><i></i></div><div class="lmsg">Loading the streets…</div><div class="ltip">${esc(LOAD_TIPS[Math.floor(Math.random() * LOAD_TIPS.length)])}</div></div>`;
  document.body.appendChild(ov); requestAnimationFrame(() => ov.classList.add('on'));
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(Object.assign({}, st, { v: 0, t: Date.now() }))); } catch (e) {}
  await new Promise(q => setTimeout(q, 280)); // the screen fades in before the old area is taken down
  try {
    const old = resetArea(); await buildArea(st); disposeUnused(old);
    last = performance.now(); switching = false; $('area').textContent = REGION.name;
    ov.classList.remove('on'); setTimeout(() => ov.remove(), 300);
  } catch (err) { console.error('area change in place failed, reloading', err); reloadTo(r, st, shot); }
}
function reloadTo(r, st, shot) { // the fallback: hand the trip over in the tab's storage and load the page again
  try { if (shot) sessionStorage.setItem('triv-shot', shot); sessionStorage.setItem('triv-next', r.name || ''); } catch (e) {}
  const js = JSON.stringify(st); let kept = false; try { sessionStorage.setItem('triv-trip', js); kept = sessionStorage.getItem('triv-trip') === js; } catch (e) {} try { window.name = 'triv-trip:' + js; } catch (e) {}
  const h = kept ? '' : '#trip=' + encodeURIComponent(js); // the address carries it only when storage is refused
  setTimeout(() => { try { history.replaceState(null, '', location.pathname + location.search + h); } catch (e) { if (h) try { location.hash = h; } catch (e2) {} } try { location.reload(); } catch (e) { location.href = location.href.split('#')[0] + h; } }, 80);
}
function checkRegion(dt) { // drive out of this area's own ground and the next one is built around the bus
  regT += dt; if (regT < .4 || switching || !D.region) return; regT = 0; prefetchAhead();
  const c = D.region.cell, m = 250; if (bus.x > c[0] - m && bus.x < c[2] + m && bus.z > c[1] - m && bus.z < c[3] + m) return;
  const r = regionAt(bus.x, bus.z); if (r && r.id !== REGION.id) switchRegion(r, tripState({ r: r.id }));
}
const prefetched = new Set();
function prefetchAhead() { // approaching the edge of the area: fetch the next area's map file early, so the change is quick
  if (window.TRIV_REGIONS || !D.region) return; const c = D.region.cell;
  for (const t of [0, 4, 8]) { const x = bus.x + Math.sin(bus.h) * bus.v * t, z = bus.z + Math.cos(bus.h) * bus.v * t; if (x > c[0] - 150 && x < c[2] + 150 && z > c[1] - 150 && z < c[3] + 150) continue;
    const r = regionAt(x, z); if (r && r.id !== REGION.id && !prefetched.has(r.id)) { prefetched.add(r.id); fetch('regions/' + r.id + '.json?v=' + BUILD, { cache: 'no-cache' }).catch(() => prefetched.delete(r.id)); } }
}
function buildGoTo() { const g = $('goto'); if (!g || g.childElementCount) return;
  for (const [nm, lat, lon] of PLACES) { const b = document.createElement('button'); b.textContent = nm; b.onclick = () => { $('menu').classList.remove('open'); goTo(lat, lon); }; g.appendChild(b); } }
function goTo(lat, lon) { const x = (lon - 76.949) * 111320 * Math.cos(8.4935 * Math.PI / 180), z = -(lat - 8.4935) * 110574, r = regionAt(x, z); if (!r) return;
  if (r.id === REGION.id) { bus.x = x; bus.z = z; spawnNear(x, z); placeOnNearestRoad(); return; } // already in this area: just move the bus there
  switchRegion(r, tripState({ r: r.id, x, z, v: 0, go: 1 })); }
function spawnAt(x, z) { // a teleport: the nearest road of any kind to the spot, on its left side
  const S = roadSegsNear(x, z, 600, 1)[0]; if (!S) { spawnNear(x, z); return; } const r = roadsP[S.ri], off = r.ow ? 0 : Math.min(r.w / 4, 2.4);
  Object.assign(bus, { x: S.px + S.tz * off, z: S.pz - S.tx * off, h: Math.atan2(S.tx, S.tz), v: 0 }); }
function spawnNear(x, z) { // put the bus on the nearest proper road, facing along it
  let best = null; for (const l of links) for (let i = 0; i + 1 < l.p.length; i++) { const a = l.p[i], b = l.p[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L2, 0, 1), px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(px - x, pz - z);
    if (!best || d < best.d) { const L = Math.sqrt(L2), tx = dx / L, tz = dz / L, off = l.ow ? 0 : Math.min(l.w / 4, 2.6); best = { d, x: px + tz * off, z: pz - tx * off, h: Math.atan2(tx, tz) }; } }
  if (best) Object.assign(bus, { x: best.x, z: best.z, h: best.h, v: 0 });
}
const PLACES = [['East Fort', 8.4823, 76.9481], ['Padmanabhaswamy Temple', 8.4831, 76.9452], ['Thampanoor', 8.4878, 76.9519], ['Palayam', 8.5040, 76.9506], ['Museum & Zoo', 8.5085, 76.9545],
  ['Vellayambalam', 8.5115, 76.9623], ['Kowdiar', 8.5220, 76.9602], ['Pattom', 8.5186, 76.9424], ['Medical College', 8.5229, 76.9296], ['Lulu Mall', 8.5140, 76.8995], ['Akkulam', 8.5211, 76.9068],
  ['Shanghumugham Beach', 8.4816, 76.9127], ['Airport', 8.4826, 76.9205], ['Technopark', 8.5581, 76.8769], ['Kazhakkoottam', 8.5660, 76.8738], ['Pothencode', 8.6184, 76.8977],
  ['Kovalam', 8.3903, 76.9785], ['Vizhinjam', 8.3818, 76.9916], ['Neyyattinkara', 8.3995, 77.0872], ['Nedumangad', 8.6030, 77.0000]];
const bHash = new Map(); const BCELL = 20; const bPolys = [];
const hk = (i, j) => i * 100003 + j;
function hashPoly(idx, p) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const q of p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
  for (let i = Math.floor(x0 / BCELL); i <= Math.floor(x1 / BCELL); i++) for (let j = Math.floor(z0 / BCELL); j <= Math.floor(z1 / BCELL); j++) {
    const k = hk(i, j); if (!bHash.has(k)) bHash.set(k, []); bHash.get(k).push(idx);
  }
}
const oHash = new Map();
function onDeckRoad(x, z, m = .4) { for (const c of CROSS) { if (c.fly || x < c.bb[0] - 3 || x > c.bb[2] + 3 || z < c.bb[1] - 3 || z > c.bb[3] + 3) continue; const o = onDeck(c, x, z); if (o && !o.past && o.d < c.w / 2 + m && c.hAt(o.s) > .15) return true; } return false; }
// what an obstacle is made of, for the bus hitting it: H hard (walls, trees, poles, pillars: stops dead, heavy damage), C a parked car or auto,
// M street furniture (stalls, shelters, boards, parked bikes: smaller dents), A an animal, S soft (bushes, hedges, banana plants: the bus pushes through, slowed)
const OBK = { H: 3.0, C: 2.4, M: 1.2, A: .6, S: 0 };
function addObs(x, z, r, kind = 'H') { if (r < 1 && onDeckRoad(x, z)) return; // never a post on a bridge deck's road surface
  const k = hk(Math.floor(x / BCELL), Math.floor(z / BCELL)); if (!oHash.has(k)) oHash.set(k, []); oHash.get(k).push([x, z, r, kind]); }
function obsAt(x, z, rad) {
  const ci = Math.floor(x / BCELL), cj = Math.floor(z / BCELL);
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const [ox, oz, r] of oHash.get(hk(i, j)) || []) if (Math.hypot(ox - x, oz - z) < r + rad) return true;
  return false;
}
// first distance along the bus's lane (shifted sideways by off) where something solid is in the way, or null
function laneBlocked(s0, off, from, range) {
  const d = bus.rdir;
  for (let t = from; t <= range; t += 1.5) {
    const [x, z, tx, tz] = alongD(clamp(s0 + t * d, 0, RLEN), d), lx = tz * d, lz = -tx * d;
    for (const w of [-1.1, 0, 1.1]) { const px = x + lx * (2.4 + off + w), pz = z + lz * (2.4 + off + w); if (obsAt(px, pz, .35) || inBuilding(px, pz)) return t; }
  }
  return null;
}
function inBuilding(x, z) {
  const l = bHash.get(hk(Math.floor(x / BCELL), Math.floor(z / BCELL))); if (!l) return false;
  for (const i of l) if (pip(x, z, bPolys[i])) return true; return false;
}

// ---------- build: ground & diorama base ----------
function buildGround() {
  const ou = D.region ? D.region.outer : [1, 1, 1, 1], E = 3000; // where the city carries on into the next area, the land does too
  const x0 = bounds[0] - (ou[0] ? 0 : E), z0 = bounds[1] - (ou[1] ? 0 : E), x1 = bounds[2] + (ou[2] ? 0 : E), z1 = bounds[3] + (ou[3] ? 0 : E), w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  groundTex.repeat.set(w / 60, d / 60);
  if (TERR) { buildHillGround(x0, z0, w, d); buildBoundaryWall(); return; }
  const g = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ map: groundTex }));
  g.rotation.x = -Math.PI / 2; g.position.set(cx, 0, cz); g.receiveShadow = true; root.add(g);
  const base = new THREE.Mesh(new THREE.BoxGeometry(w + 24, 40, d + 24), new THREE.MeshLambertMaterial({ color: 0x6e4a2c }));
  base.position.set(cx, -20.05, cz); root.add(base);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 30, 6, d + 30), new THREE.MeshLambertMaterial({ color: 0x3b2716 }));
  trim.position.set(cx, -38, cz); root.add(trim);
  const table = new THREE.Mesh(new THREE.PlaneGeometry(w * 6, d * 3), new THREE.MeshLambertMaterial({ color: 0xb9c9bb }));
  table.rotation.x = -Math.PI / 2; table.position.set(cx, -41, cz); table.receiveShadow = true; root.add(table);
  buildBoundaryWall();
}

// the edge of the mapped city: an old laterite fort-style wall (like the walls around East Fort) closes the map on every side
const lateriteTex = canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = '#8e4a30'; x.fillRect(0, 0, w, h);
  for (let r = 0; r < 8; r++) for (let c = -1; c < 5; c++) { const bx = c * 64 + (r % 2) * 32, by = r * 32, g = Math.random() * 30 - 15;
    x.fillStyle = `rgb(${150 + g | 0},${78 + g * .6 | 0},${50 + g * .4 | 0})`; x.fillRect(bx + 2, by + 2, 60, 28);
    for (let k = 0; k < 40; k++) { x.fillStyle = `rgba(${Math.random() < .5 ? '70,30,20' : '200,140,100'},.35)`; x.fillRect(bx + 2 + Math.random() * 58, by + 2 + Math.random() * 26, 2, 2); } } // pitted laterite blocks
  for (let k = 0; k < 9; k++) { const sx = Math.random() * w, g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(30,25,20,.35)'); g.addColorStop(.6, 'rgba(30,25,20,.08)'); g.addColorStop(1, 'rgba(30,25,20,0)'); x.fillStyle = g; x.fillRect(sx, 0, 8 + Math.random() * 20, h); } // monsoon streaks from the top
  x.fillStyle = 'rgba(45,70,30,.35)'; for (let k = 0; k < 50; k++) x.fillRect(Math.random() * w, h - 8 - Math.random() * 26, 6 + Math.random() * 14, 30); // moss at the foot
});
lateriteTex.wrapS = lateriteTex.wrapT = THREE.RepeatWrapping;
// ---------- protection by the water: a parapet all round every pond and temple tank, and along rivers, canals and streams where a road or path runs beside them ----------
function buildWaterWalls() {
  const gb = new GB(), lat = C(0x9a5a3e), latTop = C(0xc9c2b2), con = C(0xd8d4c8), conD = C(0x8f8b82), rail = C(0x3b4a5a), wall = [];
  const area2 = p => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; } return Math.abs(a / 2); };
  const ok = (x, z) => !inBuilding(x, z) && !onRoad(x, z, .35, false) && !onDeckRoad(x, z, 1.5);
  // walk a line and lay a wall wherever the test passes; style 'pond' (laterite parapet), 'rail' (concrete posts and two steel rails), 'low' (a low concrete kerb wall)
  const run = (p, closed, want, style, push = 0) => { const pts = closed ? [...p, p[0]] : p; let cur = [];
    const flush = () => { if (cur.length > 1) wall.push([cur, style]); cur = []; };
    for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .1) continue; const n = Math.max(1, Math.ceil(L / 1.5)), nx = -(b[1] - a[1]) / L * push, nz = (b[0] - a[0]) / L * push;
      for (let k = (i ? 1 : 0); k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n + nx, z = a[1] + (b[1] - a[1]) * k / n + nz; if (ok(x, z) && want(x, z)) cur.push([x, z]); else flush(); } }
    flush(); };
  const nearRoad = (x, z) => onRoad(x, z, 14, false);
  for (const f of D.water) { const p = V(f); if (p.length < 3) continue; const A = area2(p);
    // the parapet stands just outside the water's edge
    let cx = 0, cz = 0; p.forEach(q => { cx += q[0]; cz += q[1]; }); cx /= p.length; cz /= p.length;
    const out = p.map(([x, z]) => { const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz) || 1; return [x + dx / d * .6, z + dz / d * .6]; });
    if (A < 30000) run(out, true, () => true, 'pond'); else run(out, true, nearRoad, 'rail'); }
  for (const [w, f] of D.wlines || []) { const p = V(f);
    for (const sg of [-1, 1]) run(p, false, nearRoad, w >= 8 ? 'rail' : 'low', sg * (w / 2 + (w < 3 ? 1.3 : .5))); }
  for (const [pts, style] of wall) {
    for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > 2.5) continue; const tx = (b[0] - a[0]) / (L || 1), tz = (b[1] - a[1]) / (L || 1), ox = -tz * .14, oz = tx * .14;
      if (style === 'rail') { for (const y of [.55, 1.0]) gb.vquad([a[0], y, a[1]], [b[0], y, b[1]], [b[0], y + .07, b[1]], [a[0], y + .07, a[1]], rail, rail); }
      else { const h = style === 'pond' ? .95 : .7, c = style === 'pond' ? lat : con, cd = style === 'pond' ? lat.clone().multiplyScalar(.6) : conD, top = style === 'pond' ? latTop : con;
        gb.vquad([a[0] - ox, 0, a[1] - oz], [b[0] - ox, 0, b[1] - oz], [b[0] - ox, h, b[1] - oz], [a[0] - ox, h, a[1] - oz], cd, c);
        gb.vquad([b[0] + ox, 0, b[1] + oz], [a[0] + ox, 0, a[1] + oz], [a[0] + ox, h, a[1] + oz], [b[0] + ox, h, b[1] + oz], cd, c);
        gb.quad([a[0] - ox * 1.4, h, a[1] - oz * 1.4], [b[0] - ox * 1.4, h, b[1] - oz * 1.4], [b[0] + ox * 1.4, h, b[1] + oz * 1.4], [a[0] + ox * 1.4, h, a[1] + oz * 1.4], top); }
      addObs(a[0], a[1], .3); }
    if (style === 'rail') for (let i = 0; i < pts.length; i += 2) { const [x, z] = pts[i], r = .1;
      gb.vquad([x - r, 0, z - r], [x + r, 0, z - r], [x + r, 1.15, z - r], [x - r, 1.15, z - r], con, con); gb.vquad([x + r, 0, z + r], [x - r, 0, z + r], [x - r, 1.15, z + r], [x + r, 1.15, z + r], con, con);
      gb.vquad([x + r, 0, z - r], [x + r, 0, z + r], [x + r, 1.15, z + r], [x + r, 1.15, z - r], conD, conD); gb.vquad([x - r, 0, z + r], [x - r, 0, z - r], [x - r, 1.15, z - r], [x - r, 1.15, z + r], conD, conD); } }
  if (gb.p.length) { const m = new THREE.Mesh(gb.geo(), vcDS); m.castShadow = m.receiveShadow = true; root.add(m); }
}
// ---------- the hills: forest by altitude, parapets where the ground falls away, hairpin boards, passing showers, dim light under the trees ----------
let forestGrid = null, forestDim = 0, showerT = 60, showerOn = 0, showerAmt = 0;
function hillShower(dt) { // now and then a shower drifts over the hills (only above the plains; the weather menu's Clear keeps it dry)
  const alt = terrH(bus.x, bus.z) + TERR.base; if ((showerT -= dt) < 0) { if (showerOn) { showerOn = 0; showerT = 120 + rnd() * 240; } else { showerOn = 1; showerT = 40 + rnd() * 70; showerAmt = .45 + rnd() * .4; } }
  return showerOn && alt > 250 ? showerAmt : 0; }
function forestAt(x, z) { if (!forestGrid) return 0; const g = forestGrid, i = Math.floor((x - g.x0) / 50), j = Math.floor((z - g.z0) / 50); if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) return 0; return Math.min(1, g.n[j * g.nx + i] / 5); }
function buildHillLife() {
  const [bx0, bz0, bx1, bz1] = bounds, alt = (x, z) => terrH(x, z) + TERR.base, nearRd = (x, z, m) => onRoad(x, z, m, false);
  const clear = (x, z) => !inBuilding(x, z) && !nearRd(x, z, 2.5) && !inWaterAt(x, z);
  // trees: kinds 0 evergreen giant, 1 evergreen, 2 rubber, 3 coconut-like palm cluster, 4 shola (dark, round, in the folds up top)
  const T = [[], [], [], [], []];
  const fg = { x0: bx0, z0: bz0, nx: Math.ceil((bx1 - bx0) / 50), nz: Math.ceil((bz1 - bz0) / 50) }; fg.n = new Uint8Array(fg.nx * fg.nz);
  const put = (k, x, z, sc) => { T[k].push([x, z, sc, rnd() * 6.28]); if (k !== 2 && k !== 3) { const i = Math.floor((x - bx0) / 50), j = Math.floor((z - bz0) / 50); if (i >= 0 && j >= 0 && i < fg.nx && j < fg.nz && fg.n[j * fg.nx + i] < 250) fg.n[j * fg.nx + i]++; } };
  seed = tseed(Math.round(bx0), Math.round(bz0), 4242);
  for (let z = bz0; z < bz1; z += 18) for (let x = bx0; x < bx1; x += 18) {
    const dRoad = nearRd(x, z, 120) ? 0 : nearRd(x, z, 400) ? 1 : 2; if (dRoad === 2 && ((x - bx0) / 18 + (z - bz0) / 18) % 3) continue; // far from the road: sparser but bigger
    const px = x + (rnd() - .5) * 14, pz = z + (rnd() - .5) * 14; if (!clear(px, pz)) continue; const a = alt(px, pz), sc = dRoad === 2 ? 1.7 : 1;
    if (TERR.lowland) { const r = rnd(); if (a < 3) continue; if (r < .5) put(3, px, pz, .9 + rnd() * .3); else if (r < .62) put(1, px, pz, sc * .8); }
    else if (a < 260) { const r = rnd(); if (r < .45) put(2, px, pz, .9 + rnd() * .2); else if (r < .7) put(3, px, pz, .9); else if (r < .85) put(1, px, pz, sc); }
    else if (a < 820) { const r = rnd(); if (r < .3) put(0, px, pz, sc * (1 + rnd() * .5)); else put(1, px, pz, sc * (.8 + rnd() * .5)); if (dRoad < 2) { const qx = px + 7 + rnd() * 3, qz = pz - 6 + rnd() * 3; if (clear(qx, qz)) put(rnd() < .25 ? 0 : 1, qx, qz, .9); } }
    else { const fold = terrH(px, pz) < (terrH(px + 60, pz) + terrH(px - 60, pz) + terrH(px, pz + 60) + terrH(px, pz - 60)) / 4 - 4; if (fold) { put(4, px, pz, sc * 1.2); if (rnd() < .7) put(4, px + 7, pz + 4, sc); } else if (rnd() < .03) put(1, px, pz, .8); } }
  forestGrid = fg;
  const K = (parts) => mergeGeometries(parts), ico = (r, x, y, z, c, sy = 1) => part(new THREE.IcosahedronGeometry(r, 0).scale(1, sy, 1), x, y, z, c);
  const GEO = [K([cyl(.35, .55, 9, 0, 4.5, 0, 0x5b4636, 0, 0, 0, 6), ico(3.6, 0, 10.5, 0, 0x2f5a2a, .6), ico(2.6, 1.6, 12.2, .8, 0x3b6b31, .6), ico(2.4, -1.5, 11.6, -.9, 0x27502a, .6)]),
    K([cyl(.22, .35, 5, 0, 2.5, 0, 0x5b4636, 0, 0, 0, 5), ico(2.4, 0, 6.2, 0, 0x35652e, .75), ico(1.6, .9, 7.3, .3, 0x437a36, .7)]),
    K([cyl(.12, .16, 5.5, 0, 2.75, 0, 0x8a8270, 0, 0, 0, 5), ico(1.3, 0, 6, 0, 0x4c7d34, .8)]),
    K([cyl(.14, .2, 7, .4, 3.5, 0, 0x7a6a55, 0, 0, .08, 5), ico(1.5, .9, 7.2, 0, 0x5f8f2e, .35)]),
    K([cyl(.25, .35, 3, 0, 1.5, 0, 0x4b3a2c, 0, 0, 0, 5), ico(3, 0, 4, 0, 0x1f4220, .7), ico(2.2, 1.8, 3.5, 1, 0x284d25, .7)])];
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true }), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
  T.forEach((L, k) => { if (!L.length) return; L.length = Math.min(L.length, [3000, 9000, 4000, 1500, 3000][k]);
    // in blocks of about 1 km, so only the ones in view are drawn
    const blocks = new Map(); for (const t of L) { const key = Math.floor(t[0] / 1000) + ',' + Math.floor(t[1] / 1000); (blocks.get(key) || blocks.set(key, []).get(key)).push(t); }
    for (const B of blocks.values()) { const im = new THREE.InstancedMesh(GEO[k], mat, B.length); B.forEach(([x, z, sc, r], i) => { const tint = .8 + rnd() * .4; im.setMatrixAt(i, m4.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, r, 0)), sv.set(sc, sc * (.85 + rnd() * .3), sc))); im.setColorAt(i, new THREE.Color(tint, tint * (.95 + rnd() * .1), tint)); if (sc < 1.3) addObs(x, z, k === 0 ? .7 : .45, 'T'); });
      im.castShadow = k < 2 || k === 4; im.receiveShadow = false; im.userData.keep = true; root.add(im); } });
  // parapets: a low wall, striped black and white, wherever the ground falls away beside the road
  const gb = new GB(), wh = C(0xf1efe8), bk = C(0x222222);
  for (const r of roadsP) { if (r.br || r.cls > 2) continue; const L = r.c[r.c.length - 1];
    for (const sd of [-1, 1]) { let k = 0; for (let s = 0; s + 1.5 < L; s += 1.5, k++) { const [x, z, tx, tz] = along(r.p, r.c, s), [x2, z2] = along(r.p, r.c, s + 1.5), o = r.w / 2 + .5;
      const ax = x - tz * o * sd, az = z + tx * o * sd, bx = x2 - tz * o * sd, bz = z2 + tx * o * sd, drop = terrH(x, z) - terrH(x - tz * (o + 7) * sd, z + tx * (o + 7) * sd);
      if (drop < 2.2 || nearRd(ax - tz * sd * .8, az + tx * sd * .8, 0)) continue; const c = k % 2 ? bk : wh;
      gb.vquad([ax, 0, az], [bx, 0, bz], [bx, .65, bz], [ax, .65, az], c, c); gb.vquad([bx - tz * .25 * sd, 0, bz + tx * .25 * sd], [ax - tz * .25 * sd, 0, az + tx * .25 * sd], [ax - tz * .25 * sd, .65, az + tx * .25 * sd], [bx - tz * .25 * sd, .65, bz + tx * .25 * sd], c, c);
      gb.quad([ax, .65, az], [bx, .65, bz], [bx - tz * .25 * sd, .65, bz + tx * .25 * sd], [ax - tz * .25 * sd, .65, az + tx * .25 * sd], c, 0, 0, 0, 0, true); addObs(ax, az, .35, 'W'); } } }
  if (gb.p.length) { const m = new THREE.Mesh(gb.geo(), vcDS); m.castShadow = true; root.add(m); }
  // hairpin boards: numbered from the bottom, with yellow chevrons on the outside of the bend
  const chev = canvasTex(128, 128, (x) => { x.fillStyle = '#f5c400'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#111'; x.beginPath(); x.moveTo(34, 14); x.lineTo(84, 64); x.lineTo(34, 114); x.lineTo(54, 114); x.lineTo(104, 64); x.lineTo(54, 14); x.fill(); });
  const post = new THREE.MeshLambertMaterial({ color: 0x777777 });
  for (const [px, pz, n, N] of D.terr.pins || []) { const S0 = roadSegsNear(px, pz, 30, 1)[0]; if (!S0) continue; const r = roadsP[S0.ri], cs = r.c;
    let best = 0, bd = 1e9; for (let i = 0; i < r.p.length; i++) { const d = Math.hypot(r.p[i][0] - S0.px, r.p[i][1] - S0.pz); if (d < bd) { bd = d; best = cs[i]; } }
    const [x0, z0] = along(r.p, cs, best), [xa, za] = along(r.p, cs, Math.max(0, best - 25)), [xb, zb] = along(r.p, cs, Math.min(cs[cs.length - 1], best + 25));
    let ox = x0 - (xa + xb) / 2, oz = z0 - (za + zb) / 2; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol; // outside of the bend
    const face = Math.atan2(-ox, -oz);
    for (let k = -2; k <= 2; k++) { const a = face + k * .35, d = r.w / 2 + 2.2, x = x0 + Math.sin(a + Math.PI) * d, z = z0 + Math.cos(a + Math.PI) * d; if (inBuilding(x, z)) continue;
      const g = new THREE.Group(), pl = new THREE.Mesh(new THREE.PlaneGeometry(.8, .8), new THREE.MeshLambertMaterial({ map: chev, side: THREE.DoubleSide })); pl.position.y = 1.2; pl.scale.x = k < 0 ? -1 : 1; g.add(pl);
      const ps = new THREE.Mesh(new THREE.BoxGeometry(.08, 1.2, .08), post); ps.position.y = .6; g.add(ps); g.position.set(x, 0, z); g.rotation.y = a; root.add(g); }
    const nb = canvasTex(256, 128, (x) => { x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 128); x.strokeStyle = '#c8102e'; x.lineWidth = 10; x.strokeRect(6, 6, 244, 116); x.fillStyle = '#111'; x.textAlign = 'center'; x.font = '800 30px system-ui'; x.fillText('HAIRPIN', 128, 50); x.font = '900 44px system-ui'; x.fillText(n + ' / ' + N, 128, 100); });
    const [sx, sz] = along(r.p, cs, Math.max(0, best - 45)), [tx2, tz2] = along(r.p, cs, Math.max(0, best - 44)), th = Math.atan2(tx2 - sx, tz2 - sz), side = r.w / 2 + 1.6;
    const bxp = sx - Math.cos(th) * side, bzp = sz + Math.sin(th) * side, g = new THREE.Group(), pl = new THREE.Mesh(new THREE.PlaneGeometry(1.4, .7), new THREE.MeshLambertMaterial({ map: nb, side: THREE.DoubleSide })); pl.position.y = 1.9; g.add(pl);
    const ps = new THREE.Mesh(new THREE.BoxGeometry(.09, 1.9, .09), post); ps.position.y = .95; g.add(ps); g.position.set(bxp, 0, bzp); g.rotation.y = th + Math.PI; root.add(g); }
}
// dam walls (Neyyar): a masonry wall along the crest line with a level top and a road on it, the downstream face battered;
// (sea cliffs are cut into the ground itself, in setupTerrain). The wall stands on the height grid, so its heights are given
// relative to the ground under each vertex.
function damLayout(G) { // the mapped dams: each reduced to its axis, with a level crest set from the ground either side (G: height at a map point)
  const dens = (p, st) => { const out = []; for (let i = 0; i + 1 < p.length; i++) { const a = p[i], b = p[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / st)); for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); } out.push(p[p.length - 1]); return out; };
  const out = [];
  for (const f of D.dams || []) { let q = V(f); if (q.length < 2) continue;
    if (q.length > 3 && Math.hypot(q[0][0] - q[q.length - 1][0], q[0][1] - q[q.length - 1][1]) < 1) { let A = q[0], B = q[1], bd = 0; for (const u of q) for (const w of q) { const d = Math.hypot(u[0] - w[0], u[1] - w[1]); if (d > bd) { bd = d; A = u; B = w; } } q = [A, B]; } // mapped as an outline: its long axis
    const p = dens(q, 4); let crest = -1e9, dn = 0, gmin = 1e9;
    for (let i = 0; i < p.length; i++) { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
      const h1 = G(p[i][0] + nx * 30, p[i][1] + nz * 30), h2 = G(p[i][0] - nx * 30, p[i][1] - nz * 30); gmin = Math.min(gmin, G(p[i][0], p[i][1]));
      dn += h1 - h2; crest = Math.max(crest, Math.min(h1, h2) + 3); }
    crest = Math.max(crest, gmin + 8) + 2; out.push({ p, crest, sd: dn > 0 ? -1 : 1 }); } // the downstream side: where the ground is lower
  return out;
}
function buildDamsAndCliffs() {
  const gb = new GB(), cw = C(0xc9c3b4), cd = C(0xa59e8e), top = C(0x77736c), G = TERR.g0 || terrH;
  for (const { p, crest, sd } of TERR.dams || []) {
    const Y = (x, z, y) => y - terrH(x, z), W = 6, B = .7, U = .25; // crest width, and the batter of each face
    for (let i = 0; i + 1 < p.length; i++) { const a = p[i], b = p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * sd, nz = (b[0] - a[0]) / L * sd;
      const hA = Math.max(0, crest - G(a[0], a[1])), hB = Math.max(0, crest - G(b[0], b[1])), V3 = (q, off, y) => [q[0] + nx * off, Y(q[0] + nx * off, q[1] + nz * off, y), q[1] + nz * off];
      gb.vquad(V3(b, -W / 2 - (hB + 6) * U, crest - hB - 6), V3(a, -W / 2 - (hA + 6) * U, crest - hA - 6), V3(a, -W / 2, crest + 1.1), V3(b, -W / 2, crest + 1.1), cw, cw); // upstream face, down into the water
      gb.quad(V3(a, -W / 2, crest + .02), V3(b, -W / 2, crest + .02), V3(b, W / 2, crest + .02), V3(a, W / 2, crest + .02), top, 0, 0, 0, 0, true); // the road on top
      for (const o of [-W / 2, W / 2 - .3]) { gb.vquad(V3(a, o, crest), V3(b, o, crest), V3(b, o, crest + 1.1), V3(a, o, crest + 1.1), cd, cd); gb.quad(V3(a, o, crest + 1.1), V3(b, o, crest + 1.1), V3(b, o + .3, crest + 1.1), V3(a, o + .3, crest + 1.1), cw, 0, 0, 0, 0, true); } // parapets
      gb.vquad(V3(a, W / 2 + hA * B, crest - hA - 2), V3(b, W / 2 + hB * B, crest - hB - 2), V3(b, W / 2, crest), V3(a, W / 2, crest), cd, cw); // the battered downstream face
      addObs(a[0] + nx * W / 2, a[1] + nz * W / 2, .3, 'W'); addObs(a[0] - nx * W / 2, a[1] - nz * W / 2, .3, 'W'); } }
  if (gb.p.length) { const m = new THREE.Mesh(gb.geo(), vcDS); m.castShadow = m.receiveShadow = true; m.userData.keep = true; root.add(m); } // kept whole by the road sweep: a road runs along the crest
}
function buildHillGround(x0, z0, w, d) {
  const st = 20, nx = Math.ceil(w / st), nz = Math.ceil(d / st); w = nx * st; d = nz * st; x0 = TERR.x0 + st * Math.floor((x0 - TERR.x0) / st); z0 = TERR.z0 + st * Math.floor((z0 - TERR.z0) / st); // lined up with the terrain grid
  const fx0 = x0 + st * Math.max(0, Math.floor((bounds[0] - 40 - x0) / st)), fz0 = z0 + st * Math.max(0, Math.floor((bounds[1] - 40 - z0) / st)), fx1 = Math.min(x0 + w, x0 + st * Math.ceil((bounds[2] + 40 - x0) / st)), fz1 = Math.min(z0 + d, z0 + st * Math.ceil((bounds[3] + 40 - z0) / st));
  hillGroundPart(x0, z0, w, d, st, [fx0, fz0, fx1, fz1]); hillGroundPart(fx0, fz0, fx1 - fx0, fz1 - fz0, 5, null); // on the terrain grid's own 5 m nodes, so the ground meets the road shelves exactly
}
function hillGroundPart(x0, z0, w, d, st, hole) {
  const nx = Math.round(w / st), nz = Math.round(d / st), geo = new THREE.PlaneGeometry(w, d, nx, nz); geo.rotateX(-Math.PI / 2); geo.translate(x0 + w / 2, 0, z0 + d / 2);
  if (!hole) { const P = geo.attributes.position; for (let i = 0; i < P.count; i++) if (onRoad(P.getX(i), P.getZ(i), 1.5, false)) P.setY(i, -.35); } // tucked just under the carriageway, so no grass shows through it
  if (hole) { const P = geo.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i); if (x > hole[0] + 1 && x < hole[2] - 1 && z > hole[1] + 1 && z < hole[3] - 1) P.setY(i, -40); } }
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), polys = [];
  const add = (list, c) => { for (const f of list || []) { const p = V(f); if (p.length < 3) continue; let a = 1e9, b = 1e9, e = -1e9, g = -1e9; for (const q of p) { a = Math.min(a, q[0]); b = Math.min(b, q[1]); e = Math.max(e, q[0]); g = Math.max(g, q[1]); } polys.push({ p, bb: [a, b, e, g], c }); } };
  add(D.fields, [.82, 1.05, .62]); add(D.woods, [.42, .62, .36]); add(D.parks, [.6, .85, .5]);
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), z = pos.getZ(i), a = terrH(x, z) + TERR.base; let c = a > 820 ? [.78, .9, .6] : a > 260 ? [.42, .58, .36] : a < .2 && TERR.lowland ? [.2, .45, .62] : a < 2.6 && TERR.lowland ? [.93, .85, .62] : [.8, .9, .7]; // grass up top, dark forest floor on the slopes, farmland below
    for (const q of polys) if (x > q.bb[0] && x < q.bb[2] && z > q.bb[1] && z < q.bb[3] && pip(x, z, q.p)) { c = q.c; break; }
    const sl = Math.min(1, Math.hypot(terrH(x + 10, z) - terrH(x - 10, z), terrH(x, z + 10) - terrH(x, z - 10)) / 20); // steep slopes: bare red laterite and rock show through
    col[i * 3] = c[0] * (1 - sl * .25) + sl * .25 * .85; col[i * 3 + 1] = c[1] * (1 - sl * .35) + sl * .35 * .55; col[i * 3 + 2] = c[2] * (1 - sl * .3) + sl * .3 * .4; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!hillGroundMat) hillGroundMat = new THREE.MeshLambertMaterial({ map: groundTex, vertexColors: true });
  const g = new THREE.Mesh(geo, hillGroundMat); g.receiveShadow = true; g.userData.keep = true; root.add(g);
}
let hillGroundMat = null;
function buildBoundaryWall() {
  const [x0, z0, x1, z1] = bounds, H = 7.5, T = 2.2, mat = new THREE.MeshLambertMaterial({ map: lateriteTex }), lime = new THREE.MeshLambertMaterial({ color: 0xe9e3d3 });
  const out = D.region ? D.region.outer : [1, 1, 1, 1]; // west, north, east, south: only where no other area of the city carries on
  let sides = [[x0, z0, x1, z0, out[1]], [x1, z0, x1, z1, out[2]], [x1, z1, x0, z1, out[3]], [x0, z1, x0, z0, out[0]]].filter(q => q[4]).map(q => q.slice(0, 4)), boxes = [];
  if (TERR || (D.sea || []).length) { // no wall out over the sea, lakes or rivers, so it runs in pieces along the dry land
    const dry = (x, z) => !(TERR && TERR.lowland && terrH(x, z) + TERR.base < .2) && !inWaterAt(x, z), runs = [];
    for (const [ax, az, bx, bz] of sides) { const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 10); let st = null;
      for (let k = 0; k <= n; k++) { const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, ok = k < n && dry(x + (bx - ax) / n / 2, z + (bz - az) / n / 2);
        if (ok && st === null) st = t; if (!ok && st !== null) { if ((t - st) * L > 12) runs.push([ax + (bx - ax) * st, az + (bz - az) * st, x, z]); st = null; } } }
    sides = runs; }
  if (!sides.length) return;
  for (const [ax, az, bx, bz] of sides) {
    const L = Math.hypot(bx - ax, bz - az) + T * 2, cx = (ax + bx) / 2, cz = (az + bz) / 2, ry = Math.atan2(bx - ax, bz - az);
    const g = new THREE.BoxGeometry(T, H, L, 1, 1, TERR ? Math.ceil(L / 10) : 1), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (Math.abs(g.attributes.normal.getX(i)) > .5 ? L / 8 : T / 8), uv.getY(i) * H / 8);
    const m = new THREE.Mesh(g, mat); m.position.set(cx, H / 2, cz); m.rotation.y = ry; root.add(m);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(T + .5, .45, L, 1, 1, TERR ? Math.ceil(L / 10) : 1), lime); cap.position.set(cx, H + .22, cz); cap.rotation.y = ry; root.add(cap); // lime-washed coping
    const n = Math.floor(L / 3.2), ux = (bx - ax) / (L - T * 2), uz = (bz - az) / (L - T * 2);
    for (let k = 0; k <= n; k++) { const t = -T + k * 3.2; boxes.push([ax + ux * t, H + .45 + .55, az + uz * t, 1.6, 1.1, T, ry]); } // merlons (battlements)
    for (let t = 20; t < L - T * 2 - 10; t += 42) boxes.push([ax + ux * t, H / 2, az + uz * t, 3.4, H, 3.6, ry]); // buttresses
  }
  const ib = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lime, boxes.length), o = new THREE.Object3D();
  boxes.forEach(([x, y, z, w, h, d, ry], i) => { o.position.set(x, y, z); o.rotation.set(0, ry, 0); o.scale.set(d, h, w); o.updateMatrix(); ib.setMatrixAt(i, o.matrix); });
  root.add(ib);
}

// ---------- build: roads, rails, parks ----------
const flyEnds = new Map(); let pillarsMoved = 0, flyProf = null;
// height of every mapped flyover, worked out over the whole connected structure: pieces whose ends meet (within a few metres)
// stay up, and the deck only comes down to the ground, over 70 m, where it really ends on a ground road
function flyHeight(ri) {
  if (!flyProf) { flyProf = new Map(); const R = [];
    D.roads.forEach((r, i) => { if (r[2]) { const p = V(r[5]); R.push({ i, p, c: cumul(p) }); } });
    const nodes = [], base = []; R.forEach(r => { base.push(nodes.length); r.p.forEach(q => nodes.push(q)); });
    const adj = nodes.map(() => []), link = (a, b, w) => { adj[a].push([b, w]); adj[b].push([a, w]); };
    R.forEach((r, k) => { for (let m = 0; m < r.p.length - 1; m++) link(base[k] + m, base[k] + m + 1, r.c[m + 1] - r.c[m]); });
    const trueEnd = [];
    R.forEach((r, k) => { for (const m of [0, r.p.length - 1]) { const a = base[k] + m; let joined = false;
      R.forEach((o, j) => { if (j === k) return; o.p.forEach((q, n) => { const d = Math.hypot(q[0] - r.p[m][0], q[1] - r.p[m][1]); if (d < 3.5) { link(a, base[j] + n, d); joined = true; } }); });
      if (!joined) trueEnd.push(a); } });
    const dij = (src) => { const g = new Float64Array(nodes.length).fill(Infinity), done = new Uint8Array(nodes.length); g[src] = 0;
      for (;;) { let u = -1; for (let a = 0; a < nodes.length; a++) if (!done[a] && g[a] < Infinity && (u < 0 || g[a] < g[u])) u = a; if (u < 0) break; done[u] = 1; for (const [b, w] of adj[u]) if (g[u] + w < g[b]) g[b] = g[u] + w; } return g; };
    const GE = trueEnd.map(dij), off = trueEnd.map(() => 0);
    // roads that pass beneath (crossing at an angle, not the road the ramp lands on)
    const ground = D.roads.filter(r => !r[2]).map(r => { const p = V(r[5]); let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const q of p) { x0 = Math.min(x0, q[0]); z0 = Math.min(z0, q[1]); x1 = Math.max(x1, q[0]); z1 = Math.max(z1, q[1]); } return { p, bb: [x0, z0, x1, z1] }; });
    const inter = (a, b, c, d) => { const r1x = b[0] - a[0], r1z = b[1] - a[1], r2x = d[0] - c[0], r2z = d[1] - c[1], den = r1x * r2z - r1z * r2x; if (Math.abs(den) < 1e-9) return null; const t = ((c[0] - a[0]) * r2z - (c[1] - a[1]) * r2x) / den, u = ((c[0] - a[0]) * r1z - (c[1] - a[1]) * r1x) / den; return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, Math.abs(den) / (Math.hypot(r1x, r1z) * Math.hypot(r2x, r2z))] : null; };
    const cross = []; R.forEach((r, k) => { for (let m = 0; m < r.p.length - 1; m++) { const a = r.p[m], b = r.p[m + 1];
      for (const G of ground) { if (Math.max(a[0], b[0]) < G.bb[0] || Math.min(a[0], b[0]) > G.bb[2] || Math.max(a[1], b[1]) < G.bb[1] || Math.min(a[1], b[1]) > G.bb[3]) continue;
        for (let n = 0; n < G.p.length - 1; n++) { const it = inter(a, b, G.p[n], G.p[n + 1]); if (it && it[1] > .45) cross.push([k, m, it[0], r.c[m] + (r.c[m + 1] - r.c[m]) * it[0]]); } } } });
    const gAt = (gArr, k, m, t) => gArr[base[k] + m] + (gArr[base[k] + m + 1] - gArr[base[k] + m]) * t;
    for (const [k, m, t] of cross) { let e = -1, best = Infinity; GE.forEach((gArr, i) => { const v = gAt(gArr, k, m, t); if (v < best) { best = v; e = i; } });
      if (e >= 0 && best > 3 && best <= 25) off[e] = Math.max(off[e], best + 7); } // a road crosses right at the ramp foot: the ramp lands before it and meets it at road level
    const g = new Float64Array(nodes.length).fill(Infinity); GE.forEach((gArr, i) => { for (let a = 0; a < nodes.length; a++) g[a] = Math.min(g[a], Math.max(0, gArr[a] - off[i])); });
    R.forEach((r, k) => { const need = [];
      for (const [kk, m, t, sc] of cross) { if (kk !== k) continue; const gg = gAt(g, k, m, t); if (gg > 25) need.push([sc, gg]); } // farther up: the ramp climbs to give the road below 5.6 m
      flyProf.set(r.i, { c: r.c, g: r.p.map((_, m) => g[base[k] + m]), need }); }); }
  const P = flyProf.get(ri), L = P.c[P.c.length - 1];
  return (s) => { if (s < 0 || s > L) return 0; let m = 0; while (m < P.c.length - 2 && P.c[m + 1] < s) m++; const t = (s - P.c[m]) / Math.max(1e-6, P.c[m + 1] - P.c[m]), gg0 = P.g[m] + (P.g[m + 1] - P.g[m]) * t, gg = isFinite(gg0) ? gg0 : 70;
    let e = 6.5 * Math.min(1, gg / 70);
    for (const [sc, gc] of P.need) e = Math.max(e, Math.min(5.6 - Math.abs(s - sc) * 6.5 / 70, 5.6 * gg / gc)); // climb straight from the true end to clear the road below
    return Math.min(6.5, e); }; }
// a flyover deck as a real structure: box-girder sides under the deck edge, a soffit, concrete crash barriers, and white edge and lane lines
function flyStructure(gb, lines, p, c, w, yTop, elev) {
  const L = c[c.length - 1], conc = C(0xbab6ac), concD = C(0x8e8a80), fas = C(0xa6a298), sof = C(0x7d7a72), wl = C(0xf2efe6);
  const at = (s, o, dy) => { const [x, z, tx, tz] = along(p, c, s); return [x - tz * o, yTop + elev(s, L) + dy, z + tx * o]; };
  const n = Math.max(2, Math.ceil(L / 2.5));
  for (let i = 0; i < n; i++) { const s0 = L * i / n, s1 = L * (i + 1) / n, e0 = elev(s0, L), e1 = elev(s1, L);
    if (e0 < .3 && e1 < .3) continue; // where the deck has landed it is an ordinary road: no barriers across the junction
    for (const sd of [1, -1]) { const o = sd * w / 2, ob = sd * (w / 2 + .32);
      // crash barrier: inner face, top, outer face
      gb.vquad(at(s0, o, 0), at(s1, o, 0), at(s1, o, .85), at(s0, o, .85), concD, conc); gb.quad(at(s0, o, .85), at(s1, o, .85), at(s1, ob, .85), at(s0, ob, .85), conc);
      // girder side: from the barrier top down past the deck, never below the ground on the ramps
      const d0 = -Math.min(1.3, yTop + e0 - .05), d1 = -Math.min(1.3, yTop + e1 - .05);
      gb.vquad(at(s0, ob, d0), at(s1, ob, d1), at(s1, ob, .85), at(s0, ob, .85), sof, fas);
      gb.quad(at(s0, ob, .85), at(s1, ob, .85), at(s1, ob, .82), at(s0, ob, .82), conc); }
    // soffit (underside), so the deck reads as solid from below
    const d0 = -Math.min(1.3, yTop + e0 - .05), d1 = -Math.min(1.3, yTop + e1 - .05), ob = w / 2 + .32;
    gb.quad(at(s0, -ob, d0), at(s1, -ob, d1), at(s1, ob, d1), at(s0, ob, d0), sof);
    // markings: edge lines, and a dashed line between lanes
    for (const sd of [1, -1]) { const o = sd * (w / 2 - .45); lines.quad(at(s0, o - .08, .03), at(s1, o - .08, .03), at(s1, o + .08, .03), at(s0, o + .08, .03), wl, 0, 0, 0, 0, true); }
    if (w >= 6.5 && i % 2 === 0) lines.quad(at(s0, -.07, .03), at(s0 + (s1 - s0) * .6, -.07, .03), at(s0 + (s1 - s0) * .6, .07, .03), at(s0, .07, .03), wl, 0, 0, 0, 0, true); } }
function ribbon(gb, p, w, y, col, elev) {
  if (!elev && CROSS.length && p.some(q => CROSS.some(k => q[0] > k.bb[0] - 40 && q[0] < k.bb[2] + 40 && q[1] > k.bb[1] - 40 && q[1] < k.bb[3] + 40))) { const d = [p[0]];
    for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); for (let k = 1; k <= n; k++) d.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); } p = d; }
  const c = cumul(p), L = c[c.length - 1];
  const sides = p.map((q, i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    let m = 1;
    if (i > 0 && i < p.length - 1) { const ax = q[0] - a[0], az = q[1] - a[1], la = Math.hypot(ax, az) || 1; m = 1 / clamp(Math.abs((ax / la) * dx + (az / la) * dz), .5, 1); }
    const nx = -dz * w / 2 * m, nz = dx * w / 2 * m, yy = y + (elev ? elev(c[i], L) : 0);
    if (elev || !CROSS.length) return [[q[0] + nx, yy, q[1] + nz], [q[0] - nx, yy, q[1] - nz]];
    return [[q[0] + nx, yy + elevAt(q[0] + nx, q[1] + nz, dx, dz), q[1] + nz], [q[0] - nx, yy + elevAt(q[0] - nx, q[1] - nz, dx, dz), q[1] - nz]];
  });
  for (let i = 0; i < p.length - 1; i++) gb.quad(sides[i][0], sides[i][1], sides[i + 1][1], sides[i + 1][0], col, 0, 0, 0, 0, true);
  return c;
}
// realistic carriageway widths: every road fits two vehicles side by side
const MINW = { trunk: 15, primary: 14, secondary: 12, tertiary: 9, unclassified: 8, residential: 7, living_street: 6, service: 5, primary_link: 8, secondary_link: 8 };
function roadW(tn, ow, w) { let m = MINW[tn] || 6; if (ow && m > 8) m = Math.max(8, m * .6); return Math.max(w, m); }
// spatial hash of road segments, used to keep trees, poles and props off the carriageway
const rHash = new Map(); const RC = 20;
function hashRoad(p, hw, walk, kind = 0) { // kind: 0 ground carriageway, 1 railway, 2 elevated flyover
  for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1], r = hw + walk + 4;
    const i0 = Math.floor((Math.min(a[0], b[0]) - r) / RC), i1 = Math.floor((Math.max(a[0], b[0]) + r) / RC), j0 = Math.floor((Math.min(a[1], b[1]) - r) / RC), j1 = Math.floor((Math.max(a[1], b[1]) + r) / RC);
    for (let x = i0; x <= i1; x++) for (let z = j0; z <= j1; z++) { const k = hk(x, z); if (!rHash.has(k)) rHash.set(k, []); rHash.get(k).push([a, b, hw, walk, kind]); } }
}
function onRoad(x, z, m, withWalk = true) {
  for (const [a, b, hw, walk] of rHash.get(hk(Math.floor(x / RC), Math.floor(z / RC))) || []) if (segD(x, z, a, b) < hw + (withWalk ? walk : 0) + m) return true;
  return false;
}
// last check after everything is built: nothing may stand in a lane between 0.25 m and 4.6 m (a bus is 3.3 m tall).
// Instanced props that intrude are removed whole; merged scenery loses just the intruding faces (an awning tip, a parapet over the other carriageway).
const _radial = new WeakMap();
function radialOrder(g) { // vertex indices sorted from the farthest to the nearest (horizontally) from the prop's own axis
  let r = _radial.get(g); if (r) return r; const p = g.attributes.position, n = p.count, d = new Float32Array(n), ids = new Uint32Array(n);
  for (let j = 0; j < n; j++) { d[j] = Math.hypot(p.getX(j), p.getZ(j)); ids[j] = j; } ids.sort((a, b) => d[b] - d[a]); r = { ids, d }; _radial.set(g, r); return r; }
function carriageDist(x, z, R) { // distance from a point to the nearest ground carriageway edge (negative inside), searched within R
  let best = 1e9; const i0 = Math.floor((x - R) / RC), i1 = Math.floor((x + R) / RC), j0 = Math.floor((z - R) / RC), j1 = Math.floor((z + R) / RC);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const e of rHash.get(hk(i, j)) || []) if (!e[4]) best = Math.min(best, segD(x, z, e[0], e[1]) - e[2]);
  return best; }
function sweepRoads(dyn, base = root, only = null) {
  base.updateMatrixWorld(true); const v = new THREE.Vector3(), m4 = new THREE.Matrix4(), mw = new THREE.Matrix4(); let props = 0, faces = 0;
  const skip = o => { for (let q = o; q && q !== root; q = q.parent) if (q.userData.keep || dyn.has(q)) return true; return false; };
  const list = []; (only ? { traverse: f => only.forEach(f) } : base).traverse(o => { if ((o.isMesh || o.isInstancedMesh) && o.geometry?.attributes?.position?.array && !skip(o)) list.push(o); });
  const bad = (x, y, z) => { if (Math.abs(x) > 1e4 || y < .25 || !onCarriage(x, z, -.3)) return false; const hh = y - elevAt(x, z); return hh > .25 && hh < 4.6; };
  const prof = [];
  for (const o of list) { const tO = performance.now(); try {
    const pos = o.geometry.attributes.position, n = pos.count;
    if (o.isInstancedMesh) { let changed = false; if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); const bs = o.geometry.boundingSphere;
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m4); if (m4.elements[0] === 0 && m4.elements[5] === 0) continue; mw.multiplyMatrices(o.matrixWorld, m4); v.copy(bs.center).applyMatrix4(mw); if (!onCarriage(v.x / S, v.z / S, bs.radius * mw.getMaxScaleOnAxis() / S)) continue; const { ids, d } = radialOrder(o.geometry), e = mw.elements, sxz = Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[8], e[9], e[10])) / S, cx = e[12] / S, cz = e[14] / S;
        const tilt = Math.abs(e[4]) + Math.abs(e[6]) > 1e-4 * Math.abs(e[5]) + 1e-9, reach = tilt ? -1e9 : carriageDist(cx, cz, bs.radius * sxz + 2) + .3; // upright props: a vertex nearer the axis than this cannot be in a lane
        for (const j of ids) { if (d[j] * sxz < reach) break; v.fromBufferAttribute(pos, j).applyMatrix4(mw); if (bad(v.x / S, v.y / S, v.z / S)) { o.setMatrixAt(i, _zero); props++; changed = true; break; } } }
      if (changed) o.instanceMatrix.needsUpdate = true; continue; }
    const flag = new Uint8Array(n); let any = false; mw.copy(o.matrixWorld);
    for (let j = 0; j < n; j++) { v.fromBufferAttribute(pos, j).applyMatrix4(mw); if (bad(v.x / S, v.y / S, v.z / S)) { flag[j] = 1; any = true; } }
    if (!any) continue; const idx = o.geometry.index, a = pos.array;
    if (idx) { const ia = idx.array; for (let t = 0; t < ia.length; t += 3) if (flag[ia[t]] || flag[ia[t + 1]] || flag[ia[t + 2]]) { ia[t + 1] = ia[t + 2] = ia[t]; faces++; } idx.needsUpdate = true; }
    else for (let t = 0; t + 2 < n; t += 3) if (flag[t] || flag[t + 1] || flag[t + 2]) { for (const q of [1, 2]) { a[(t + q) * 3] = a[t * 3]; a[(t + q) * 3 + 1] = a[t * 3 + 1]; a[(t + q) * 3 + 2] = a[t * 3 + 2]; } faces++; }
    pos.needsUpdate = true;
  } finally { const dt = performance.now() - tO; if (dt > 40) prof.push([o.isInstancedMesh ? 'inst' + o.count : 'mesh', o.geometry.attributes.position.count, Math.round(dt)]); } }
  return { props, faces };
}
// strictly the ground-level driving surface (no railway, no flyover deck, no footpath)
function onCarriage(x, z, m) {
  for (const e of rHash.get(hk(Math.floor(x / RC), Math.floor(z / RC))) || []) if (!e[4] && segD(x, z, e[0], e[1]) < e[2] + m) return true;
  return false;
}
function buildRoads() {
  computeCrossings();
  const gb = new GB(), lines = new GB(), pillars = [], sg = new GB();
  const asph = [C(0x4b4d51), C(0x55575a), C(0x77726a), C(0x8a8378)], walk = C(0xb3ab9c), white = C(0xf2efe6), deck = C(0x8b8b86);
  for (const r of D.roads) if (r[2]) { const p = V(r[5]); for (const q of [p[0], p[p.length - 1]]) { const k = Math.round(q[0]) + ',' + Math.round(q[1]); flyEnds.set(k, (flyEnds.get(k) || 0) + 1); } }
  for (const r of D.roads) {
    const [t, w0, br, ow, name, flat] = r, p = V(flat), tn = D.types[t]; let w = roadW(tn, ow, w0);
    const cls = ['trunk', 'primary', 'secondary', 'primary_link', 'secondary_link'].includes(tn) ? 0 : ['tertiary', 'unclassified'].includes(tn) ? 1 : tn === 'service' ? 3 : 2;
    if (TERR) w = Math.min(w, [6.8, 5.2, 4.2, 3.5][cls]); // hill roads: the real narrow ghat road
    const y = [0.16, 0.13, 0.1, 0.08][cls];
    let elev = null;
    if (br) {
      const fh = flyHeight(D.roads.indexOf(r)); elev = (s) => fh(s);
      ribbon(gb, p, w, y + .3, deck, elev);
      const c = cumul(p), L = c[c.length - 1];
      for (let s = 10; s < L - 5; s += 24) { const cand = []; for (const ds of [0, 4, -4, 8, -8]) { const s2 = s + ds, e = elev(s2, L); if (s2 > 5 && s2 < L - 5 && e > 2) { const [x, z, tx, tz] = along(p, c, s2); cand.push([x, z, e + y + .45, Math.atan2(tx, tz), w]); } } if (cand.length) pillars.push(cand); }
      flyStructure(sg, lines, p, c, w, y + .45, elev); // a few spots per pillar: the first one clear of the lanes below is used
    } else if (cls < 2) ribbon(gb, p, w + 3.4, .05, walk);
    ribbon(gb, p, w, y + (br ? 0.45 : 0), asph[cls], elev);
    roadsP.push({ p, c: cumul(p), w, cls, br, name, ow, ml: r[6] || '' }); hashRoad(p, w / 2, cls < 2 && !br ? 1.7 : 0, br ? 2 : 0);
    if (cls === 0 && !ow && !br) { // dashed centre line
      const c = cumul(p), L = c[c.length - 1];
      for (let s = 2; s < L - 3; s += 9) {
        const [x, z, tx, tz] = along(p, c, s), nx = -tz * .09, nz = tx * .09, yy = y + .02 + elevAt(x, z, tx, tz);
        const y2 = yy + elevAt(x + tx * 3.5, z + tz * 3.5, tx, tz) - elevAt(x, z, tx, tz);
        lines.quad([x + nx, yy, z + nz], [x - nx, yy, z - nz], [x - nx + tx * 3.5, y2, z - nz + tz * 3.5], [x + nx + tx * 3.5, y2, z + nz + tz * 3.5], white, 0, 0, 0, 0, true);
      }
    }
  }
  for (const f of D.rails) { const p = V(f); hashRoad(p, 1.8, 0, 1); }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  // asphalt: fine aggregate, worn patches, tar-sealed cracks and repair patches, mapped in world space so it never stretches on curves
  const asphaltTex = canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#c9c9c9'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) { const g = 150 + Math.random() * 105 | 0; x.fillStyle = `rgb(${g},${g},${g - 3})`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 1.5, 1 + Math.random() * 1.5); }
    for (let i = 0; i < 14; i++) { const cx = Math.random() * w, cy = Math.random() * h, r = 20 + Math.random() * 60, g = x.createRadialGradient(cx, cy, 0, cx, cy, r); const dark = Math.random() < .5;
      g.addColorStop(0, dark ? 'rgba(60,60,60,.22)' : 'rgba(255,255,250,.16)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2); }
    x.strokeStyle = 'rgba(40,40,40,.45)'; x.lineWidth = 1.6; for (let i = 0; i < 9; i++) { let px = Math.random() * w, py = Math.random() * h; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 9; k++) { px += (Math.random() - .5) * 40; py += (Math.random() - .5) * 40; x.lineTo(px, py); } x.stroke(); }
    for (let i = 0; i < 3; i++) { const cx = Math.random() * w, cy = Math.random() * h, rx = 14 + Math.random() * 22, ry = 10 + Math.random() * 16; // repair patches: irregular, faint, soft-edged (hard dark squares read as blocks on the road)
      x.beginPath(); for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2, f = .75 + Math.random() * .4; x.lineTo(cx + Math.cos(a) * rx * f, cy + Math.sin(a) * ry * f); } x.closePath();
      x.fillStyle = `rgba(${Math.random() < .5 ? '95,95,96' : '140,140,138'},.14)`; x.fill(); x.strokeStyle = 'rgba(60,60,60,.12)'; x.lineWidth = 1.2; x.stroke(); }
  });
  asphaltTex.wrapS = asphaltTex.wrapT = THREE.RepeatWrapping; asphaltTex.anisotropy = 8;
  const rg = gb.geo(); { const pa = rg.attributes.position, uv = new Float32Array(pa.count * 2); for (let i = 0; i < pa.count; i++) { uv[i * 2] = pa.getX(i) / 7; uv[i * 2 + 1] = pa.getZ(i) / 7; } rg.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); rg.attributes.uv.onUpload(function () { this.array = null; }); }
  const rmat = new THREE.MeshLambertMaterial({ vertexColors: true, map: asphaltTex, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const m = new THREE.Mesh(rg, rmat); m.receiveShadow = true; root.add(m); roadMat = rmat;
  const lm = new THREE.Mesh(lines.geo(), mat); root.add(lm);
  { const clear = pillars.map(cand => cand.find(([x, z]) => !onCarriage(x, z, 1))).filter(Boolean); pillarsMoved = pillars.length - clear.length; pillars.length = 0; pillars.push(...clear); }
  if (sg.p.length) { const m = new THREE.Mesh(sg.geo(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.castShadow = true; m.receiveShadow = true; m.userData.keep = true; root.add(m); }
  if (pillars.length) {
    const pm = new THREE.MeshLambertMaterial({ color: 0x9a978f }), im = new THREE.InstancedMesh(new THREE.CylinderGeometry(.85, .85, 1, 14).translate(0, .5, 0), pm, pillars.length);
    const cap = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), new THREE.MeshLambertMaterial({ color: 0xa9a59b }), pillars.length);
    const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
    pillars.forEach(([x, z, top, h, w], i) => { const capB = top - 1.3 - 1.1; // a round pier and, on it, a pier cap (hammerhead) across the deck
      im.setMatrixAt(i, mt.compose(new THREE.Vector3(x, 0, z), q.identity(), new THREE.Vector3(1, Math.max(.5, capB), 1)));
      cap.setMatrixAt(i, mt.compose(new THREE.Vector3(x, capB, z), q.setFromAxisAngle(Y, h), new THREE.Vector3(w * .82, 1.1, 1.9))); });
    im.castShadow = true; cap.castShadow = true; root.add(im); root.add(cap);
  }
  const pg = new GB();
  const fill = (f, y, col) => { const p = V(f); if (p.length < 3) return; const tri = THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q[0], q[1])), []); for (const [a, b, c] of tri) pg.tri([p[a][0], y, p[a][1]], [p[b][0], y, p[b][1]], [p[c][0], y, p[c][1]], col, 0, 0, 0, true); };
  if (!TERR) { (D.fields || []).forEach(f => fill(f, .022, C(0x8db84a)));  // paddy and fields
    (D.woods || []).forEach(f => fill(f, .024, C(0x46743a)));   // woods, scrub, wetland
    D.parks.forEach(f => fill(f, .03, C(0x5f9a3e))); }
  (D.sand || []).forEach(f => fill(f, .034, C(0xe3cf9b)));   // the beach
  D.water.forEach(f => fill(f, .04, C(0x3d7fa8)));
  for (const [w, f] of D.wlines || []) { const p = V(f), drain = w < 3, col = drain ? C(0x4a5a52) : C(0x3d7fa8), y = .038;
    for (let i = 0; i + 1 < p.length; i++) { const a = p[i], b = p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * w / 2, nz = (b[0] - a[0]) / L * w / 2;
      pg.quad([a[0] - nx, y, a[1] - nz], [b[0] - nx, y, b[1] - nz], [b[0] + nx, y, b[1] + nz], [a[0] + nx, y, a[1] + nz], col);
      if (drain) for (const sg of [-1, 1]) { const ex = nx * sg * 1.25, ez = nz * sg * 1.25; pg.quad([a[0] + nx * sg, y + .01, a[1] + nz * sg], [b[0] + nx * sg, y + .01, b[1] + nz * sg], [b[0] + ex, y + .01, b[1] + ez], [a[0] + ex, y + .01, a[1] + ez], C(0x9a968c)); } }
    for (let i = 1; i + 1 < p.length; i++) { const [cx, cz] = p[i], r = w / 2; for (let k = 0; k < 8; k++) { const a0 = k / 8 * 6.283, a1 = (k + 1) / 8 * 6.283; pg.tri([cx, y, cz], [cx + Math.cos(a1) * r, y, cz + Math.sin(a1) * r], [cx + Math.cos(a0) * r, y, cz + Math.sin(a0) * r], col); } } }
  (D.sea || []).forEach(f => fill(f, .045, C(0x2a6d95)));   // the Arabian Sea
  if (D.aero) buildAeroGround(pg, fill);
  const pm = new THREE.Mesh(pg.geo(), mat); pm.receiveShadow = true; root.add(pm);
}

// ---------- build: buildings, shops, roofs ----------
const CHAR_OF = { heritage: ['East Fort', 'Pettah', 'Thampanoor', 'Palayam', 'Vanchiyoor', 'Karamana', 'Kalady', 'Attakulangara', 'Eanchakkal', 'Muttathara', 'Poojappura'],
  posh: ['Kowdiar', 'Sasthamangalam', 'Vellayambalam', 'Pattom', 'Kesavadasapuram', 'Kumarapuram', 'Nalanchira', 'Kudappanakunnu', 'Peroorkada 1', 'Peroorkada 2', 'Ulloor'],
  coastal: ['Shanghumugham', 'Valiyathura', 'Beemapally', 'Veli', 'Kochuveli', 'Vizhinjam', 'Kovalam'],
  rural: ['Pothencode', 'Vattappara', 'Nedumangad', 'Karanadu', 'Kattakada', 'Peyad', 'Maranalloor', 'Neyyatinkara', 'Chenkottukonam', 'Ulloorkonam', 'Karakulam', 'Thiruvallam', 'Venganoor', 'Azhangal', 'Karumom', 'Nemom', 'Thirumala', 'Elippode'] };
let seaGrid = null;
function nearSea(x, z) { // within ~600 m of the shore
  if (!D.sea || !D.sea.length) return false;
  if (!seaGrid) { seaGrid = new Set(); const polys = D.sea.map(V), G = 150, [x0, z0, x1, z1] = D.box, wet = new Set();
    for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gz = Math.floor(z0 / G); gz <= Math.floor(z1 / G); gz++) if (polys.some(pp => pip((gx + .5) * G, (gz + .5) * G, pp))) wet.add(gx + ',' + gz);
    for (const k of wet) { const [gx, gz] = k.split(',').map(Number); for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) if (i * i + j * j <= 17) seaGrid.add((gx + i) + ',' + (gz + j)); } }
  return seaGrid.has(Math.floor(x / 150) + ',' + Math.floor(z / 150)); }
function charAt(x, z) {
  if (nearSea(x, z)) return 'coastal';
  const nm = REGION ? REGION.name : ''; for (const k in CHAR_OF) if (CHAR_OF[k].includes(nm)) return k === 'coastal' ? 'suburb' : k;
  return 'suburb'; }
const PAL_OF = { heritage: [0xf2e8cf, 0xe9d49a, 0xf6efdf, 0xe3c98f, 0xd9e2e8, 0xefe4c9, 0xf7f3ea],
  posh: [0xfafafa, 0xf1efe9, 0xe7e3da, 0xdcdad5, 0xefe6d6, 0xf7f4ee],
  coastal: [0x7ec8e3, 0x5fb8c9, 0xf4a6c0, 0xb7e07c, 0xffe066, 0xc5a3e0, 0x9ad9c4, 0xffb27a, 0x6fa8dc],
  rural: [0xf3eee2, 0xf6e7b8, 0xd9ead3, 0xcfe3ef, 0xf4d6d1, 0xeadcc5, 0xf0c9a0, 0xe7dccb] };
const PAL = [0xf3eee2, 0xf6e7b8, 0xd9ead3, 0xcfe3ef, 0xf4d6d1, 0xeadcc5, 0xfafafa, 0xe9e0f0, 0xffe2a6, 0xc9dfc0, 0xf0c9a0, 0xdcdcdc];
let bldMat, shopMat, bulbMat;
// oriented bounding box of a footprint, aligned to its longest wall
function obbOf(p) {
  let best = 0, ang = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > best) { best = L; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); } }
  const ux = Math.cos(ang), uz = Math.sin(ang), vx = -uz, vz = ux; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (const q of p) { const u = q[0] * ux + q[1] * uz, v = q[0] * vx + q[1] * vz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const W = (u, v) => [u * ux + v * vx, u * uz + v * vz];
  return { ux, uz, vx, vz, u0, u1, v0, v1, W };
}
// Kerala hipped roof of clay tiles: steep pitch, deep eaves, tile courses, dark soffit and a ridge line
function keralaRoof(g, ob, H, rc, temple) {
  let { u0, u1, v0, v1 } = ob; const o = .75; u0 -= o; u1 += o; v0 -= o; v1 += o;
  let along = (u1 - u0) >= (v1 - v0);
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, a = along ? (u1 - u0) / 2 : (v1 - v0) / 2, b = along ? (v1 - v0) / 2 : (u1 - u0) / 2;
  const rh = Math.min(4.2, b * (temple ? .75 : .62)), k = rh / (b * .9), ye = H - .15 - (o + .35) * k, r = Math.max(0, a - b * .9); // the eaves set low enough that the slope meets the wall tops: no gap under the roof to see through
  const P = (x, y, h) => { const [u, v] = along ? [cu + x, cv + y] : [cu + y, cv + x]; const [wx, wz] = ob.W(u, v); return [wx, h, wz]; };
  const E = [P(-a, -b, ye), P(a, -b, ye), P(a, b, ye), P(-a, b, ye)], R0 = P(-r, 0, ye + rh), R1 = P(r, 0, ye + rh);
  const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
  const bands = (e0, e1, r0, r1) => { for (let k = 0; k < 4; k++) { const t0 = k / 4, t1 = (k + 1) / 4, c = rc.clone().multiplyScalar(k % 2 ? 1.06 : .94);
    g.quad(lerp(e0, r0, t0), lerp(e1, r1, t0), lerp(e1, r1, t1), lerp(e0, r0, t1), c, 0, 0, 0, 0, true); } };
  bands(E[0], E[1], R0, R1); bands(E[2], E[3], R1, R0); bands(E[1], E[2], R1, R1); bands(E[3], E[0], R0, R0);
  { const ai = Math.max(.2, a - o - .25), bi = Math.max(.2, b - o - .25), I = [P(-ai, -bi, ye), P(ai, -bi, ye), P(ai, bi, ye), P(-ai, bi, ye)], sc = C(0x6e5a48); // the soffit: only a band under the overhang (a full dark plane showed through as a black sheet wherever a wall was cut back)
    for (let i = 0; i < 4; i++) g.quad(E[i], E[(i + 1) % 4], I[(i + 1) % 4], I[i], sc); }
  const rd = rc.clone().multiplyScalar(.6), up = [0, .09, 0];
  if (r > .1) g.quad(R0, R1, R1.map((x, i) => x + up[i]), R0.map((x, i) => x + up[i]), rd); // ridge tiles
  for (let i = 0; i < 4; i++) { const e = E[i], f = E[(i + 1) % 4]; g.vquad(e, f, [f[0], f[1] + .12, f[2]], [e[0], e[1] + .12, e[2]], C(0x4a3326), C(0x4a3326)); } // fascia board
}
// front sit-out (porch) facing the nearest road: red-oxide floor on a plinth, white pillars, low half-walls and a tiled lean-to roof
function keralaPorch(g, ob, H, wallC, rc) {
  const { u0, u1, v0, v1 } = ob, cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  const sides = [[u0, cv, -1, 0, v1 - v0], [u1, cv, 1, 0, v1 - v0], [cu, v0, 0, -1, u1 - u0], [cu, v1, 0, 1, u1 - u0]];
  let pick_ = null, bd = 1e9;
  for (const [u, v, du, dv, len] of sides) { if (len < 4) continue; const [x, z] = ob.W(u + du * 9, v + dv * 9); for (const d of [4, 9, 14]) { const [qx, qz] = ob.W(u + du * d, v + dv * d); if (onRoad(qx, qz, .5)) { if (d < bd) { bd = d; pick_ = [u, v, du, dv, len]; } break; } } }
  if (!pick_) return;
  const [u, v, du, dv, len] = pick_, pw = Math.min(len * .5, 4.6), dep = 2.3, tu = -dv, tv = du; // tu,tv runs along the facade
  const off = (rnd() - .5) * (len - pw) * .6;
  const P = (s, d, y) => { const [x, z] = ob.W(u + du * d + tu * (s + off), v + dv * d + tv * (s + off)); return [x, y, z]; };
  for (const [s, d] of [[-pw / 2, dep + .1], [pw / 2, dep + .1], [0, dep + .1]]) { const [x, , z] = P(s, d, 0); if (onRoad(x, z, .2) || inBuilding(x, z)) return; }
  const red = C(0x8a3324), plinth = C(0x6d6a63), white = C(0xf6f4ee), wall = wallC.clone();
  g.quad(P(-pw / 2, 0, .5), P(pw / 2, 0, .5), P(pw / 2, dep, .5), P(-pw / 2, dep, .5), red, 0, 0, 0, 0, true);
  g.vquad(P(-pw / 2, dep, 0), P(pw / 2, dep, 0), P(pw / 2, dep, .5), P(-pw / 2, dep, .5), plinth, plinth);
  for (const sg of [-1, 1]) g.vquad(P(sg * pw / 2, 0, 0), P(sg * pw / 2, dep, 0), P(sg * pw / 2, dep, .5), P(sg * pw / 2, 0, .5), plinth, plinth);
  // steps in the middle
  g.quad(P(-.6, dep, .25), P(.6, dep, .25), P(.6, dep + .45, .25), P(-.6, dep + .45, .25), plinth, 0, 0, 0, 0, true);
  g.vquad(P(-.6, dep + .45, 0), P(.6, dep + .45, 0), P(.6, dep + .45, .25), P(-.6, dep + .45, .25), plinth, plinth);
  // pillars
  for (const s of [-pw / 2 + .2, pw / 2 - .2]) { const w = .13;
    for (const [a, b] of [[[-w, -w], [w, -w]], [[w, -w], [w, w]], [[w, w], [-w, w]], [[-w, w], [-w, -w]]]) g.vquad(P(s + a[0], dep - .2 + a[1], .5), P(s + b[0], dep - .2 + b[1], .5), P(s + b[0], dep - .2 + b[1], 2.95), P(s + a[0], dep - .2 + a[1], 2.95), white, white); }
  // sit-out half walls (thinna) either side of the steps
  for (const [s0, s1] of [[-pw / 2 + .35, -.75], [.75, pw / 2 - .35]]) if (s1 - s0 > .3) {
    g.vquad(P(s0, dep - .12, .5), P(s1, dep - .12, .5), P(s1, dep - .12, 1.05), P(s0, dep - .12, 1.05), wall, wall);
    g.quad(P(s0, dep - .28, 1.05), P(s1, dep - .28, 1.05), P(s1, dep - .04, 1.05), P(s0, dep - .04, 1.05), red, 0, 0, 0, 0, true); }
  // lean-to tiled roof
  const yb = Math.min(H - .4, 3.35), yf = 2.95;
  for (let k = 0; k < 3; k++) { const t0 = k / 3, t1 = (k + 1) / 3, d0 = (dep + .45) * t0, d1 = (dep + .45) * t1, c = rc.clone().multiplyScalar(k % 2 ? 1.05 : .93);
    g.quad(P(-pw / 2 - .3, d0, yb + (yf - yb) * t0), P(pw / 2 + .3, d0, yb + (yf - yb) * t0), P(pw / 2 + .3, d1, yb + (yf - yb) * t1), P(-pw / 2 - .3, d1, yb + (yf - yb) * t1), c, 0, 0, 0, 0, true); }
  g.vquad(P(-pw / 2 - .3, dep + .45, yf - .12), P(pw / 2 + .3, dep + .45, yf - .12), P(pw / 2 + .3, dep + .45, yf), P(-pw / 2 - .3, dep + .45, yf), C(0x4a3326), C(0x4a3326));
}
// push a building outline back off the carriageway and footpath (OSM outlines and our road widths don't always agree)
function roadPen(x, z) { let best = null;
  for (const [a, b, hw, walk] of rHash.get(hk(Math.floor(x / RC), Math.floor(z / RC))) || []) {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz, f = L ? clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L, 0, 1) : 0, px = a[0] + dx * f, pz = a[1] + dz * f, d = Math.hypot(x - px, z - pz), pen = hw + walk + .45 - d;
    if (pen > 0 && (!best || pen > best.pen)) { let nx = x - px, nz = z - pz; const l = Math.hypot(nx, nz); if (l > 1e-3) { nx /= l; nz /= l; } else { const ll = Math.sqrt(L) || 1; nx = -dz / ll; nz = dx / ll; } best = { pen, nx, nz }; } }
  return best; }
function clearOfRoad(p) {
  const A0 = Math.abs(area(p)); let moved = false; const n = p.length;
  for (let it = 0; it < 10; it++) { let any = false;
    for (let i = 0; i < n; i++) { const q = p[i], r = roadPen(q[0], q[1]); if (r) { q[0] += r.nx * (r.pen + .05); q[1] += r.nz * (r.pen + .05); any = true; } }
    for (let i = 0; i < n; i++) { const a = p[i], b = p[(i + 1) % n]; for (const t of [.25, .5, .75]) { const r = roadPen(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); if (r) { for (const q of [a, b]) { q[0] += r.nx * (r.pen * .6 + .05); q[1] += r.nz * (r.pen * .6 + .05); } any = true; } } }
    if (!any) break; moved = true; }
  if (!moved) return true;
  const A1 = Math.abs(area(p)); if (A1 < A0 * .45 || A1 < 12) return false;
  for (let i = 0; i < n; i++) { const a = p[i], b = p[(i + 1) % n]; for (const t of [0, .5]) if (roadPen(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return false; }
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; if (segX(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return false; } // folded over itself
  return true; }
let bldMoved = 0, bldDropped = 0;
function underDeck(p) { // any corner, edge point or the middle of the footprint beneath a deck (with a little margin)
  const pts = [...p]; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; for (const t of [.25, .5, .75]) pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  pts.push([p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length]);
  for (const c of CROSS) for (const [x, z] of pts) { if (x < c.bb[0] || x > c.bb[2] || z < c.bb[1] || z > c.bb[3]) continue; const o = onDeck(c, x, z); if (o && o.d < c.w / 2 + 2.5 && (c.hAt(o.s) > .8 || (o.d < c.w / 2 + .5 && !o.past))) return true; } // nothing on a ramp's road, however low
  return false; }
// Buildings stream in tiles: at load only their footprints are settled (pulled clear of the roads, hashed for collisions);
// the walls, roofs and shop fronts of a tile are generated when the bus or camera comes near and freed again when far away.
const SEC = [4, 121, -483, -329];
function buildBuildings() {
  makeAtlas(); makeRealShops();
  bldMat = new THREE.MeshStandardMaterial({ map: winTex, roughnessMap: winRM, metalnessMap: winRM, roughness: 1, metalness: 1, vertexColors: true, emissiveMap: winEm, emissive: 0xffffff, emissiveIntensity: 0 }); envMats.push([bldMat, .45]);
  roofMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  shopMat = new THREE.MeshLambertMaterial({ map: atlas, side: THREE.DoubleSide, emissiveMap: atlas, emissive: 0xffffff, emissiveIntensity: 0 });
  tankGeo = new THREE.CylinderGeometry(.6, .6, 1.2, 10).translate(0, .6, 0); tankMat = new THREE.MeshLambertMaterial({ color: 0x222222 });
  const HSKIP = pickHeritage(), hq = [];
  D.buildings.forEach((b, bi) => {
    let [H, kind, shopIdx, flat] = b; let p = V(flat); const n = p.length;
    { const before = JSON.stringify(p); if (!clearOfRoad(p)) { bldDropped++; return; } if (JSON.stringify(p) !== before) bldMoved++; }
    if (underDeck(p)) { bldDropped++; return; }
    if (HSKIP.has(bi)) { bPolys.push(p); hashPoly(bPolys.length - 1, p); hq.push([p, HSKIP.get(bi)]); return; }
    const shopEdges = shopIdx.map(i => [p[i], p[(i + 1) % n]]);
    let A = area(p); if (A > 0) { p = p.slice().reverse(); A = -A; }
    A = Math.abs(A);
    let cx = 0, cz = 0; p.forEach(q => { cx += q[0]; cz += q[1]; }); cx /= n; cz /= n;
    bPolys.push(p); hashPoly(bPolys.length - 1, p);
    const rec = { b, p, n, A, cx, cz, shopEdges }; bldBody(rec, null); tileAt(cx, cz).bld.push(rec);
  });
  for (const [p, o] of hq) heritage(p, o);
  // distant view: every building as a plain block (one cheap mesh per tile, always resident)
  const proxyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const t of tiles.values()) if (t.bld.length) { const gb = new GB(); for (const rec of t.bld) proxyBody(gb, rec);
    const m = new THREE.Mesh(gb.geo(), proxyMat); m.receiveShadow = true; m.userData.tile = true; root.add(m); t.proxy = m; }
}
function proxyBody(gb, rec) {
  const { b, p, n, cx, cz } = rec; let [H, kind] = b; if (cx > SEC[0] && cx < SEC[1] && cz > SEC[2] && cz < SEC[3]) kind = 7;
  if (kind === 1) H = Math.min(H, 6); if (kind === 2 || kind === 3) H = Math.max(H, 9); if (kind === 7) H = 17;
  const h = Math.abs((b[3][0] * 73856093) ^ (b[3][1] * 19349663)) >>> 0, col = C(kind === 2 || kind === 3 ? 0xfbfbf8 : kind === 7 ? 0xf1e6c8 : PAL[h % PAL.length]).multiplyScalar(.9), dark = col.clone().multiplyScalar(.72);
  for (let i = 0; i < n; i++) { const a = p[i], c = p[(i + 1) % n]; gb.vquad([a[0], 0, a[1]], [c[0], 0, c[1]], [c[0], H, c[1]], [a[0], H, a[1]], dark, col); }
  const rc = C(kind === 1 || kind === 4 || H <= 7.5 ? 0xa8482a : 0x9c9b95), tri = THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q[0], q[1])), []);
  for (const [a, bb, c] of tri) gb.tri([p[a][0], H, p[a][1]], [p[bb][0], H, p[bb][1]], [p[c][0], H, p[c][1]], rc, 0, 0, 0, true);
}
// ---------- streaming: the city in 200 m tiles ----------
// near (430 m): full building detail, street furniture, kerbs and markings; middle (1150 m): trees, poles, walls; beyond: plain blocks.
// Detail is generated a slice at a time (a few ms per frame, nearest tile first) and freed when the bus and camera are 640 m away.
const TILE = 200, DETAIL_R = 430, DROP_R = 640, MID_R = 1150;
const tiles = new Map(); let tileQ = [], tileT = 0; const _c3 = new THREE.Color();
function tileAt(x, z) { const i = Math.floor(x / TILE), j = Math.floor(z / TILE), k = i + ',' + j; let t = tiles.get(k);
  if (!t) { t = { k, i, j, roads: null, cx: (i + .5) * TILE, cz: (j + .5) * TILE, detail: new THREE.Group(), mid: new THREE.Group(), bld: [], proxy: null, built: false, job: null, d: 0 }; t.group = t.detail; root.add(t.detail, t.mid); tiles.set(k, t); }
  return t; }
function indexRoadTiles() { // which roads pass through each tile (sampled every 5 m)
  roadsP.forEach((r, ri) => { if (r.br) return; const L = r.c[r.c.length - 1];
    for (let s = 0; s < L + 5; s += 5) { const [x, z] = along(r.p, r.c, Math.min(s, L)); (tileAt(x, z).roads ||= new Set()).add(ri); } }); }
const own = (t, r, s) => { const [x, z] = along(r.p, r.c, s); return Math.floor(x / TILE) === t.i && Math.floor(z / TILE) === t.j; }; // this stretch of road starts inside tile t
const tseed = (...a) => { let h = 2166136261; for (const v of a) { h ^= (typeof v === 'number' ? Math.round(v * 10) : [...String(v)].reduce((q, c) => q * 31 + c.charCodeAt(0), 7)) | 0; h = Math.imul(h, 16777619); } return Math.abs(h) % 2147483646 + 1; };
const vcDS = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); // shared material for street pieces
function dropOnUpload(g) { if (location.search.includes('keep')) return; for (const k in g.attributes) g.attributes[k].onUpload(function () { this.array = null; }); }
function splitMesh(o, which) {
  const g = o.geometry, idx = g.index, P = g.attributes.position.array, names = Object.keys(g.attributes), T = idx ? idx.count : g.attributes.position.count, buckets = new Map();
  const same = (a, b) => P[a * 3] === P[b * 3] && P[a * 3 + 1] === P[b * 3 + 1] && P[a * 3 + 2] === P[b * 3 + 2];
  for (let t = 0; t + 2 < T; t += 3) { const a = idx ? idx.array[t] : t, b = idx ? idx.array[t + 1] : t + 1, c = idx ? idx.array[t + 2] : t + 2;
    if (same(a, b) && same(b, c)) continue; // faces removed by the road sweep
    const x = (P[a * 3] + P[b * 3] + P[c * 3]) / 3, z = (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3, k = Math.floor(x / TILE) + ',' + Math.floor(z / TILE);
    let L = buckets.get(k); if (!L) buckets.set(k, L = { x, z, v: [] }); L.v.push(a, b, c); }
  for (const L of buckets.values()) { const ng = new THREE.BufferGeometry();
    for (const nm of names) { const at = g.attributes[nm], sz = at.itemSize, src = at.array, arr = new src.constructor(L.v.length * sz);
      for (let i = 0; i < L.v.length; i++) { const o2 = L.v[i] * sz; for (let q = 0; q < sz; q++) arr[i * sz + q] = src[o2 + q]; }
      ng.setAttribute(nm, new THREE.BufferAttribute(arr, sz, at.normalized)); }
    ng.computeBoundingSphere(); dropOnUpload(ng);
    const m = new THREE.Mesh(ng, o.material); m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.renderOrder = o.renderOrder; m.userData.tile = true; tileAt(L.x, L.z)[which].add(m); }
  root.remove(o); g.dispose();
}
function splitInstanced(o) {
  const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); const buckets = new Map(), m4 = new THREE.Matrix4(); let smax = 0;
  for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m4); smax = Math.max(smax, m4.getMaxScaleOnAxis()); } const big = g.boundingSphere.radius * smax > 2.5;
  for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m4); const e = m4.elements; if (e[0] === 0 && e[5] === 0 && e[10] === 0) continue;
    const k = Math.floor(e[12] / TILE) + ',' + Math.floor(e[14] / TILE); let L = buckets.get(k); if (!L) buckets.set(k, L = { x: e[12], z: e[14], ids: [] }); L.ids.push(i); }
  for (const L of buckets.values()) { const im = new THREE.InstancedMesh(g, o.material, L.ids.length);
    L.ids.forEach((id, j) => { o.getMatrixAt(id, m4); im.setMatrixAt(j, m4); if (o.instanceColor) { o.getColorAt(id, _c3); im.setColorAt(j, _c3); } });
    im.castShadow = o.castShadow; im.receiveShadow = o.receiveShadow; im.computeBoundingSphere(); im.userData.tile = true; tileAt(L.x, L.z)[big ? 'mid' : 'detail'].add(im); }
  root.remove(o);
}
function splitStatic(dyn) { // cut the city-wide scenery meshes into per-tile pieces
  let n = 0;
  for (const o of root.children.slice()) {
    if (o.userData.keep || o.userData.tile || dyn.has(o) || !(o.isMesh || o.isInstancedMesh)) continue;
    if (o.position.lengthSq() || o.rotation.x || o.rotation.y || o.rotation.z || o.scale.x !== 1 || o.scale.y !== 1 || o.scale.z !== 1) continue; // only meshes built in map coordinates
    const g = o.geometry; if (!g.attributes.position?.array || g.groups.length) continue;
    if (o.isInstancedMesh) { if (o.count >= 24) { splitInstanced(o); n++; } continue; }
    if (!g.boundingBox) g.computeBoundingBox(); const bb = g.boundingBox; if (Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) < TILE * 1.5) continue;
    splitMesh(o, bb.max.y < 1.0 ? 'detail' : 'mid'); n++;
  }
  return n;
}
function updateTiles(dt, force) {
  tileT -= dt; if (tileT > 0 && !force) return; tileT = .2;
  const c = camWorld(), want = [];
  for (const t of tiles.values()) {
    t.d = Math.max(0, Math.min(Math.hypot(t.cx - bus.x, t.cz - bus.z), Math.hypot(t.cx - c.x, t.cz - c.z)) - TILE * .71);
    const det = t.d < DETAIL_R; t.detail.visible = det; t.mid.visible = t.d < MID_R;
    if (det && !t.built && (t.bld.length || t.roads)) want.push(t);
    if (t.built && t.d > DROP_R) dropTileBuildings(t);
    if (t.proxy) t.proxy.visible = !(t.built && det);
  }
  want.sort((a, b) => a.d - b.d); tileQ = want;
  for (const v of vehicles) { const far = Math.min(Math.hypot(v.x - bus.x, v.z - bus.z), Math.hypot(v.x - c.x, v.z - c.z)) > DETAIL_R + 120; if (!v.away) v.mesh.visible = !far; }
}
function stepTile(t, until) { // build part of a tile's detail; true when it is finished
  if (t.built) return true;
  if (!t.job) t.job = { out: { walls: new GB(true), roofs: new GB(), shops: new GB(true), shops2: new GB(true), tanks: [], extra: [] }, i: 0, st: 0 };
  const j = t.job; while (j.i < t.bld.length) { bldBody(t.bld[j.i++], j.out); if (performance.now() > until) return false; }
  const first = !t.streetOnce; // obstacles (walls, parked bikes, lamps) are registered once per tile
  if (!t.roads) j.st = 6;
  while (j.st < 6) { const st = j.st++, tq = performance.now(); if (t.roads) [edgesTile, wallsTile, wallsTile2, greenStage, yardStage, scapeTile][st](t, j.out.extra, first); tileStats.maxStage = Math.max(tileStats.maxStage || 0, performance.now() - tq);  if (until !== Infinity) return false; } // one street stage per frame, then the assembly in a frame of its own
  t.streetOnce = true;
  const tf = performance.now(); if (!j.ms) { j.ms = finishTile(t, j.out); if (until !== Infinity) { tileStats.maxFinish = Math.max(tileStats.maxFinish, performance.now() - tf); return false; } } // the meshes in one frame, hidden…
  sweepTile(t, j.ms); tileStats.maxFinish = Math.max(tileStats.maxFinish, performance.now() - tf); t.job = null; // …cleared off the roads and shown in the next if (t.proxy) t.proxy.visible = !t.detail.visible; return true;
}
const tileStats = { maxPump: 0, maxFinish: 0 };
function pumpTiles(budget) { const t0 = performance.now(); while (tileQ.length && performance.now() - t0 < budget) { if (stepTile(tileQ[0], t0 + budget)) tileQ.shift(); } tileStats.maxPump = Math.max(tileStats.maxPump, performance.now() - t0); }
let roofMat, tankGeo, tankMat;
function bldBody(rec, out) { // out === null: data pass only (roof hoarding spots); otherwise write this building's geometry into out
  const { b, p, n, A, cx, cz, shopEdges } = rec; let [H, kind, shopIdx] = b;
  { const { walls, roofs, shops, tanks } = out || {};
    seed = (b[3][0] * 1000 + b[3][1] * 7) | 0 || 7; seed = Math.abs(seed) % 2147483646 + 1; rnd();
    if (cx > SEC[0] && cx < SEC[1] && cz > SEC[2] && cz < SEC[3]) kind = 7;
    const ch = charAt(cx, cz); let col = C(pick(PAL_OF[ch] || PAL));
    if (kind === 1) { col = C(pick([0xf0e6d0, 0xe8c99a, 0xf5f0e6])); H = Math.min(H, 6); }
    if (kind === 2 || kind === 3) { col = C(0xfbfbf8); H = Math.max(H, 9); }
    if (kind === 6) col = C(pick([0xc96f4a, 0xe6d4b2, 0xf1e9d8]));
    if (kind === 7) { col = C(0xf1e6c8); H = 17; }
    const sub = b[4] || 0, inst = sub === 1 || sub === 2 || sub === 6; // what OpenStreetMap says it is: 1 school, 2 college, 3 hospital, 4 apartments, 5 hotel, 6 government, 7 stadium, 8 cinema
    if (inst) col = C(pick(sub === 6 ? [0xf1e6c8, 0xefe2bf, 0xf6efdc] : [0xf0dca0, 0xeedcb0, 0xf3e7c6, 0xe9cf8f])); // cream and ochre lime-wash
    if (sub === 3) col = C(pick([0xf7f9fb, 0xeef4f7, 0xf4f1ea])); if (sub === 7) col = C(0xc9c5bc);
    const k2 = 0.85 + rnd() * .15; col.multiplyScalar(k2);
    if (b[5] && !out) pubBoard(rec, H, kind);
    if (H >= 9 && kind !== 1 && kind !== 7 && A > 80 && project(cx, cz).d < 70 && rnd() < .3 && !out) roofSpots.push({ p, H, cx, cz });
    if (!out) return;
    // walls
    let u = 0; const near = true; // full detail wherever the tile is built (tiles only build around the bus and camera)
    const glassy = near && !inst && sub !== 4 && kind !== 1 && kind !== 7 && kind !== 2 && kind !== 3 && ((kind === 5 && H >= 12) || H >= 19) && A > 150 && (seed % 5) < 3; // newer offices and showrooms: blue glass fronts
    const truss = !glassy && (kind === 0 || kind === 4 || kind === 5) && H >= 6 && H <= 15 && A > 55 && A < 420 && n <= 8 && (seed % 100) < 38; // the Kerala terrace roof on posts, against monsoon leaks
    for (let i = 0; i < n; i++) {
      const a = p[i], c = p[(i + 1) % n], L = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const u0 = u / 14, u1 = (u + L) / 14, v1 = H / 13.2;
      const vb = 1.1 / 13.2, stoneBase = ch === 'posh' && (kind === 4 || kind === 0) && H < 13 && !shopIdx.length, cAO = stoneBase ? C(0x6e6962) : col.clone().multiplyScalar(.5);
      walls.vquad([a[0], 0, a[1]], [c[0], 0, c[1]], [c[0], 1.1, c[1]], [a[0], 1.1, a[1]], cAO, stoneBase ? C(0x8d877e) : col, [u0, 0], [u1, 0], [u1, vb], [u0, vb]); // posh villas: a grey stone-clad base
      walls.vquad([a[0], 1.1, a[1]], [c[0], 1.1, c[1]], [c[0], H, c[1]], [a[0], H, a[1]], col, col.clone().multiplyScalar(1.03), [u0, vb], [u1, vb], [u1, v1], [u0, v1]);
      // concrete sunshades over each row of windows (only near the route, where they are seen)
      if (glassy && L > 5) { // curtain wall: tinted glass from the first floor up, with aluminium mullions and floor bands
        const ex = (c[0] - a[0]) / L, ez = (c[1] - a[1]) / L, nx = -ez, nz = ex, gl = C(seed % 2 ? 0x3d6f86 : 0x2f5a6e), gl2 = gl.clone().multiplyScalar(1.25), mu = C(0xc8ccd0);
        const Q = (s0, s1, y0, y1, d) => [[a[0] + ex * s0 + nx * d, y0, a[1] + ez * s0 + nz * d], [a[0] + ex * s1 + nx * d, y0, a[1] + ez * s1 + nz * d], [a[0] + ex * s1 + nx * d, y1, a[1] + ez * s1 + nz * d], [a[0] + ex * s0 + nx * d, y1, a[1] + ez * s0 + nz * d]];
        const g0 = 3.6, g1 = H - .5; { const [q0, q1, q2, q3] = Q(.3, L - .3, g0, g1, .06); roofs.vquad(q0, q1, q2, q3, gl, gl2); }
        for (let y = g0 + 3.3; y < g1; y += 3.3) { const [q0, q1, q2, q3] = Q(.3, L - .3, y - .12, y + .12, .09); roofs.vquad(q0, q1, q2, q3, mu, mu); }
        for (let sx = .3; sx <= L - .3 + 1e-6; sx += (L - .6) / Math.max(1, Math.round((L - .6) / 1.6))) { const [q0, q1, q2, q3] = Q(sx - .05, sx + .05, g0, g1, .09); roofs.vquad(q0, q1, q2, q3, mu, mu); }
      }
      if (near && inst && L > 10 && !shopEdges.some(([sa, sc]) => (sa === a && sc === c) || (sa === c && sc === a))) { // schools, colleges, offices: open corridors with parapets on every floor
        const ex = (c[0] - a[0]) / L, ez = (c[1] - a[1]) / L; let nx = -ez, nz = ex; const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2; if (pip(mx + nx * .4, mz + nz * .4, p)) { nx = -nx; nz = -nz; }
        const sl = col.clone().multiplyScalar(.97), sh = col.clone().multiplyScalar(.6), trim = C(sub === 6 ? 0x8a5a3a : 0x7a2f2a), d = 1.6;
        const O = (s1, y, o) => [a[0] + ex * s1 + nx * o, y, a[1] + ez * s1 + nz * o];
        for (let y = 3.6; y < H - 1.2; y += 3.6) { const s0 = .3, s1 = L - .3;
          roofs.quad(O(s0, y, 0), O(s0, y, d), O(s1, y, d), O(s1, y, 0), sh); roofs.quad(O(s0, y + .15, 0), O(s1, y + .15, 0), O(s1, y + .15, d), O(s0, y + .15, d), sl);
          roofs.vquad(O(s0, y, d), O(s1, y, d), O(s1, y + 1, d), O(s0, y + 1, d), sl.clone().multiplyScalar(.9), sl); roofs.vquad(O(s0, y + .85, d + .01), O(s1, y + .85, d + .01), O(s1, y + 1, d + .01), O(s0, y + 1, d + .01), trim, trim); // parapet with a painted band
          for (let q = s0; q <= s1 + 1e-6; q += Math.max(2.5, (s1 - s0) / Math.max(1, Math.round((s1 - s0) / 3.2)))) roofs.vquad(O(q - .14, y + 1, d - .2), O(q + .14, y + 1, d - .2), O(q + .14, y + 3.6, d - .2), O(q - .14, y + 3.6, d - .2), sl, sl); } // corridor pillars
      }
      if (near && !glassy && !inst && L > 2.5 && kind !== 1 && kind !== 7) {
        const ex = (c[0] - a[0]) / L, ez = (c[1] - a[1]) / L, nx = -ez, nz = ex, top = col.clone().multiplyScalar(.97), und = col.clone().multiplyScalar(.6);
        for (let y = 2.62; y < H - .4; y += 3.3) {
          const A0 = [a[0] + ex * .15, y, a[1] + ez * .15], B0 = [c[0] - ex * .15, y, c[1] - ez * .15];
          const o = (P, dy, d) => [P[0] + nx * d, P[1] + dy, P[2] + nz * d];
          roofs.quad(o(A0, .08, 0), o(B0, .08, 0), o(B0, .08, .55), o(A0, .08, .55), top);
          roofs.quad(o(A0, 0, 0), o(A0, 0, .55), o(B0, 0, .55), o(B0, 0, 0), und);
          roofs.quad(o(A0, 0, .55), o(A0, .08, .55), o(B0, .08, .55), o(B0, 0, .55), top);
        }
      }
      u += L;
    }
    // roof
    const pitched = inst && sub !== 6 ? n <= 10 && A < 1400 && H < 12 : ((kind === 4 && rnd() < ({ coastal: .3, posh: .55, heritage: .9, rural: .9 }[ch] ?? .75)) || kind === 1 || (H <= 7.5 && rnd() < ({ coastal: .2, posh: .35, heritage: .8, rural: .85 }[ch] ?? .5))) && n <= 8 && A < 450 && ![2, 3, 6, 7].includes(kind); // old school blocks keep their tiled roofs
    if (pitched) {
      const rc = C(kind === 1 ? 0x7a3b22 : pick([0xa8482a, 0xb55a33, 0x99412a, 0x8c3d27])).multiplyScalar(.9 + rnd() * .15);
      const ob = obbOf(p), rect = A / ((ob.u1 - ob.u0) * (ob.v1 - ob.v0));
      if (rect > .72) keralaRoof(roofs, ob, H, rc, kind === 1);
      else {
        const ap = [cx, H + Math.min(3.2, .32 * Math.sqrt(A)), cz];
        const rad = p.reduce((s, q) => s + Math.hypot(q[0] - cx, q[1] - cz), 0) / n, k = 1 + .7 / Math.max(2, rad);
        const e = p.map(q => [cx + (q[0] - cx) * k, H - .2, cz + (q[1] - cz) * k]);
        for (let i = 0; i < n; i++) roofs.tri(e[i], e[(i + 1) % n], ap, rc, 0, 0, 0, true);
      }
      if ((kind === 4 || H <= 7.5) && !shopIdx.length && kind !== 1 && rect > .6 && near) keralaPorch(roofs, ob, H, col, rc);
    } else {
      const rc = C(kind === 7 ? 0xd9ccb0 : pick([0x9c9b95, 0x8e8d87, 0xaaa79e, 0x7d7c78]));
      const tri = THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q[0], q[1])), []);
      for (const [a, bb, c] of tri) roofs.tri([p[a][0], H, p[a][1]], [p[bb][0], H, p[bb][1]], [p[c][0], H, p[c][1]], rc, 0, 0, 0, true);
      const pc = col.clone().multiplyScalar(.93), cap = C(0x8e8b84);
      for (let i = 0; i < n; i++) { const a = p[i], c = p[(i + 1) % n], L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, nx = -(c[1] - a[1]) / L, nz = (c[0] - a[0]) / L, ins = .2;
        roofs.vquad([a[0], H, a[1]], [c[0], H, c[1]], [c[0], H + .85, c[1]], [a[0], H + .85, a[1]], pc.clone().multiplyScalar(.85), pc);
        roofs.quad([a[0], H + .85, a[1]], [c[0], H + .85, c[1]], [c[0] - nx * ins, H + .85, c[1] - nz * ins], [a[0] - nx * ins, H + .85, a[1] - nz * ins], cap);
        roofs.quad([a[0] - nx * ins, H, a[1] - nz * ins], [c[0] - nx * ins, H, c[1] - nz * ins], [c[0] - nx * ins, H + .85, c[1] - nz * ins], [a[0] - nx * ins, H + .85, a[1] - nz * ins], pc.clone().multiplyScalar(.8)); }
      if (truss) { // light roof raised on steel posts over the terrace: open on all sides under the eaves
        const ob = obbOf(p), ins = .5, ob2 = { ...ob, u0: ob.u0 + ins, u1: ob.u1 - ins, v0: ob.v0 + ins, v1: ob.v1 - ins };
        const sheet = C(pick([0xa8482a, 0xb55a33, 0x8c3d27, 0x7a2e2e, 0x5b6e7a, 0x6a7f5a])).multiplyScalar(.9 + rnd() * .15), post = C(0x4a4d50);
        if (ob2.u1 - ob2.u0 > 3 && ob2.v1 - ob2.v0 > 3) {
          keralaRoof(roofs, { ...ob2, u0: ob2.u0 + .55, u1: ob2.u1 - .55, v0: ob2.v0 + .55, v1: ob2.v1 - .55 }, H + 2.4, sheet, false);
          for (const [u, v] of [[ob2.u0, ob2.v0], [ob2.u1, ob2.v0], [ob2.u1, ob2.v1], [ob2.u0, ob2.v1]]) { const [x, z] = ob.W(u, v);
            roofs.vquad([x - .07, H, z], [x + .07, H, z], [x + .07, H + 2.1, z], [x - .07, H + 2.1, z], post, post); roofs.vquad([x, H, z - .07], [x, H, z + .07], [x, H + 2.1, z + .07], [x, H + 2.1, z - .07], post, post); }
        } else if (A > 40 && rnd() < .4 && pip(cx, cz, p)) tanks.push([cx + (rnd() - .5) * 2, H, cz + (rnd() - .5) * 2]);
      } else if (A > 40 && rnd() < .4 && pip(cx, cz, p)) tanks.push([cx + (rnd() - .5) * 2, H, cz + (rnd() - .5) * 2]);
    }
    // shop fronts on walls facing main roads
    for (const [a, c] of shopEdges) {
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 4) continue;
      const tx = (c[0] - a[0]) / L, tz = (c[1] - a[1]) / L; let nx = -tz, nz = tx;
      const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2; if (pip(mx + nx * .5, mz + nz * .5, p)) { nx = -nx; nz = -nz; }
      const sw = Math.min(L * .85, 9), h0 = Math.min(3.0, H - 1.4), o = .14;
      const P = (s, y, off) => [mx + tx * s + nx * off, y, mz + tz * s + nz * off];
      const gen = Math.floor(rnd() * 24), rsI = realShopAt(mx, mz), [s0, t0, s1, t1] = rsI >= 0 ? cellR(rsI) : cell(gen), board = rsI >= 0 && out && out.shops2 ? out.shops2 : shops;
      // outward-facing quad order: compute so normal points along n
      const q = (sA, sB, y0, y1, oA, oB, uv, tg = shops) => {
        const A1 = P(sA, y0, oA), B1 = P(sB, y0, oA), B2 = P(sB, y1, oB), A2 = P(sA, y1, oB);
        const ex = B1[0] - A1[0], ez = B1[2] - A1[2], fy = A2[1] - A1[1];
        const outx = -ez * fy; // normal x of (B1-A1)×(A2-A1) ≈ (-ez*fy, ., ex*fy)
        const outz = ex * fy;
        if (outx * nx + outz * nz < 0) tg.quad(B1, A1, A2, B2, C(0xffffff), [uv[2], uv[1]], [uv[0], uv[1]], [uv[0], uv[3]], [uv[2], uv[3]]);
        else tg.quad(A1, B1, B2, A2, C(0xffffff), [uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]);
      };
      q(-sw / 2, sw / 2, h0 + .15, h0 + 1.25, o, o, [s0, t0, s1, t1], board);
      q(-sw / 2 + .2, sw / 2 - .2, 0, h0 - .4, .06, .06, cell(24 + Math.floor(rnd() * 4)));
      const aw = cell(28 + Math.floor(rnd() * 4));
      q(-sw / 2, sw / 2, h0 - .5, h0 + .05, 1.3, .1, aw); // awning (sloped)
      for (let y = 3.3; y < H - 2.4; y += 3.3) { if (rnd() < .45) continue; // balconies with solid parapets on upper floors
        const bw = Math.min(L * .55, 6) / 2, d = 1.05, bc = col.clone().multiplyScalar(.98), sh = col.clone().multiplyScalar(.62);
        const B = (s1, dy, o) => [mx + tx * s1 + nx * o, y + dy, mz + tz * s1 + nz * o];
        roofs.quad(B(-bw, 0, 0), B(bw, 0, 0), B(bw, 0, d), B(-bw, 0, d), sh); roofs.quad(B(-bw, .15, 0), B(bw, .15, 0), B(bw, .15, d), B(-bw, .15, d), bc);
        roofs.vquad(B(-bw, 0, d), B(bw, 0, d), B(bw, 1.05, d), B(-bw, 1.05, d), bc.clone().multiplyScalar(.85), bc);
        for (const e of [-bw, bw]) roofs.vquad(B(e, 0, 0), B(e, 0, d), B(e, 1.05, d), B(e, 1.05, 0), bc.clone().multiplyScalar(.85), bc);
        roofs.quad(B(-bw, 1.05, d - .1), B(bw, 1.05, d - .1), B(bw, 1.05, d + .02), B(-bw, 1.05, d + .02), C(0x9a958c)); }
    }
  }
}
function finishTile(t, out) {
  const ms = [];
  const add = (m, cast, recv) => { m.castShadow = cast; m.receiveShadow = recv; t.group.add(m); ms.push(m); };
  if (out.walls.p.length) add(new THREE.Mesh(out.walls.geo(), bldMat), true, true); if (out.roofs.p.length) add(new THREE.Mesh(out.roofs.geo(), roofMat), true, true); if (out.shops.p.length) add(new THREE.Mesh(out.shops.geo(), shopMat), true, false); if (out.shops2 && out.shops2.p.length) add(new THREE.Mesh(out.shops2.geo(), shopMat2), true, false);
  if (out.tanks.length) { const im = new THREE.InstancedMesh(tankGeo, tankMat, out.tanks.length), mt = new THREE.Matrix4(); out.tanks.forEach((q, i) => im.setMatrixAt(i, mt.makeTranslation(q[0], q[1], q[2]))); im.computeBoundingSphere(); add(im, true, false); }
  for (const m of out.extra) { if (m.isInstancedMesh) m.computeBoundingSphere(); t.group.add(m); ms.push(m); }
  for (const m of ms) { m.userData.wasVis = m.visible; m.visible = false; } return ms; }
function sweepTile(t, ms) { for (const m of ms) { m.visible = m.userData.wasVis; delete m.userData.wasVis; }
  t.bMeshes = ms; t.built = true; t.group.updateMatrixWorld(true); sweepRoads(new Set(), t.group, ms);
}
function dropTileBuildings(t) { for (const m of t.bMeshes || []) { t.group.remove(m); if (!m.isInstancedMesh) m.geometry.dispose(); else m.dispose(); } t.bMeshes = null; t.built = false; }

// ---------- raised footpaths with black & white kerbs, open drains with slab covers ----------
function edgesTile(t, out) {
  const gb = new GB();
  const kerbB = C(0x1c1c1c), kerbW = C(0xf1efe8), tileA = C(0xb4ab9b), tileB = C(0xa49b8c), conc = C(0x9d998f), concD = C(0x7c786f), water = C(0x2c3328), slab = C(0xa9a59b), slabD = C(0x8f8b82);
  const seg = (r, side, s0, s1, off) => { // corner points of a strip between offsets off[0]..off[1] on one side of road r
    const [x0, z0, tx0, tz0] = along(r.p, r.c, s0), [x1, z1, tx1, tz1] = along(r.p, r.c, s1);
    return (o, y, end) => end ? [x1 - tz1 * o * side, y, z1 + tx1 * o * side] : [x0 - tz0 * o * side, y, z0 + tx0 * o * side];
  };
  const drain = (P, a, b, yTop, covered) => { // a..b offsets, lips 0.12 wide
    const lip = .12;
    for (const [o0, o1] of [[a, a + lip], [b - lip, b]]) { gb.quad(P(o0, yTop, 0), P(o1, yTop, 0), P(o1, yTop, 1), P(o0, yTop, 1), conc, 0, 0, 0, 0, true); }
    gb.quad(P(a + lip, .05, 0), P(b - lip, .05, 0), P(b - lip, .05, 1), P(a + lip, .05, 1), water, 0, 0, 0, 0, true);
    if (covered) gb.quad(P(a + .02, yTop + .05, 0), P(b - .02, yTop + .05, 0), P(b - .02, yTop + .05, 1), P(a + .02, yTop + .05, 1), rnd() < .5 ? slab : slabD, 0, 0, 0, 0, true);
  };
  const clear = (x, z) => !onRoad(x, z, .15, false) && !inBuilding(x, z);
  for (const ri of t.roads) { const r = roadsP[ri];
    if (r.br) continue; seed = tseed(t.k, ri, 9191);
    const L = r.c[r.c.length - 1], [mx, mz] = along(r.p, r.c, L / 2);
    const yR = [.16, .13, .1, .08][r.cls], fy = yR + .2, hw = r.w / 2, step = 3;
    for (const side of r.cls === 3 ? [tseed(ri, 3, 5) % 2 ? 1 : -1] : [1, -1]) {
      let run = 0, cov = true;
      for (let s = 0; s < L - .5; s += step) {
        if (!own(t, r, s)) continue;
        const s1 = Math.min(L, s + step), P = seg(r, side, s, s1);
        { const q = P(hw + .85, 0, 0), q2 = P(hw + .85, 0, 1); if (elevAt(q[0], q[2]) > .15 || elevAt(q2[0], q2[2]) > .15) continue; }
        if (r.ow && side === 1 && r.cls < 2) { const g = medianGap(P, hw); if (g !== null && g < 12) continue; } // that side is a median, not a footpath
        if (r.cls < 2) {
          const mid = P(hw + .85, 0, 0), midE = P(hw + .85, 0, 1);
          if (clear(mid[0], mid[2]) && clear(midE[0], midE[2])) {
            // kerb stones (painted black and white, 1 m each), kerb top, footpath tiles, back face
            const H = (o, y, t) => { const a = P(o, y, 0), b = P(o, y, 1); return [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t]; };
            for (const [t0, t1, k] of [[0, .5, 0], [.5, 1, 1]]) {
              const col = ((Math.floor(s / step) * 2 + k) % 2) ? kerbW : kerbB;
              gb.vquad(H(hw, yR, t0), H(hw, yR, t1), H(hw, fy, t1), H(hw, fy, t0), col, col);
              gb.quad(H(hw, fy, t0), H(hw + .22, fy, t0), H(hw + .22, fy, t1), H(hw, fy, t1), col, 0, 0, 0, 0, true);
            }
            gb.quad(P(hw + .22, fy, 0), P(hw + 1.7, fy, 0), P(hw + 1.7, fy, 1), P(hw + .22, fy, 1), (Math.floor(s / step) % 2) ? tileA : tileB, 0, 0, 0, 0, true);
            gb.vquad(P(hw + 1.7, 0, 1), P(hw + 1.7, 0, 0), P(hw + 1.7, fy, 0), P(hw + 1.7, fy, 1), concD, conc);
            const dm = P(hw + 2.05, 0, 0); if (clear(dm[0], dm[2])) { if (--run <= 0) { run = 2 + Math.floor(rnd() * 5); cov = rnd() < .7; } drain(P, hw + 1.72, hw + 2.4, .3, cov); }
          }
        } else {
          const dm = P(hw + .3, 0, 0), dmE = P(hw + .3, 0, 1);
          if (clear(dm[0], dm[2]) && clear(dmE[0], dmE[2]) && !onDeckRoad(dm[0], dm[2], .8)) { if (--run <= 0) { run = 2 + Math.floor(rnd() * 4); cov = rnd() < .45; } drain(P, hw + .02, hw + (r.cls === 3 ? .5 : .62), .22, cov); }
        }
      }
    }
  }
  if (!gb.p.length) return; const m = new THREE.Mesh(gb.geo(), vcDS); m.receiveShadow = true; out.push(m);
}

// ---------- compound walls and gates along residential lanes ----------
const windU = { value: 0 }; let yardKit = null;
// compound walls around the houses, with a gate to the road; their look follows the street character of the place
const GATE_COL = [0x1f5e3a, 0x1d4f91, 0x1b1b1b, 0x6b1f2a, 0x2f6f73, 0x4a4a4a];
function compounds(t, gb, post, yard, first) {
  const used = new Set(), mark = (x, z) => used.add(Math.round(x / .9) + ',' + Math.round(z / .9)), taken = (x, z) => { const i = Math.round(x / .9), j = Math.round(z / .9); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (used.has((i + a) + ',' + (j + b))) return true; return false; };
  const clear = (x, z) => !inBuilding(x, z) && !onRoad(x, z, .35, false) && !onDeckRoad(x, z, 1.2) && !taken(x, z);
  const V3 = (q, y) => [q[0], y, q[1]];
  for (const rec of t.bld) { const { b, p, A, cx, cz, shopEdges } = rec, H = b[0], kind = b[1], sub = b[4] || 0;
    if (shopEdges.length || A > 900 || A < 25 || H > 12.5 || sub || !(kind === 4 || kind === 0)) continue;
    seed = tseed(Math.round(cx * 10), Math.round(cz * 10), 5151); const ch = charAt(cx, cz);
    if (ch === 'coastal' && rnd() < .3) continue; if (ch === 'rural' && rnd() < .15) continue; // some plots are simply open
    const m = { posh: 3.4, suburb: 2.4, heritage: 1.7, rural: 4.5, coastal: 1.8 }[ch] + rnd() * 1.2, ob = obbOf(p);
    const C4 = [ob.W(ob.u0 - m, ob.v0 - m), ob.W(ob.u1 + m, ob.v0 - m), ob.W(ob.u1 + m, ob.v1 + m), ob.W(ob.u0 - m, ob.v1 + m)];
    // which side faces a road: the gate goes there
    let front = -1, fd = 1e9; for (let i = 0; i < 4; i++) { const a = C4[i], c = C4[(i + 1) % 4], mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2, ox = mx - cx, oz = mz - cz, ol = Math.hypot(ox, oz) || 1;
      for (let d = 0; d < 9; d += 1.5) if (onRoad(mx + ox / ol * d, mz + oz / ol * d, 0, false)) { if (d < fd) { fd = d; front = i; } break; } }
    // style
    let style, wallH, wc, capC, gateC = C(pick(GATE_COL));
    if (ch === 'heritage') { style = 'laterite'; wallH = 1.45; wc = C(pick([0x8a4a34, 0x93573d, 0x7e4530, 0xd9cdb4])); capC = C(0xb5452a); gateC = C(pick([0x4a2c1a, 0x1f4a2e, 0x3b2a1e])); }
    else if (ch === 'posh') { style = 'posh'; wallH = 1.85; wc = C(pick([0xf3eee4, 0xfafafa, 0xe8e2d6, 0xdcd8d0])); capC = C(0x9a958c); gateC = C(0x161616); }
    else if (ch === 'coastal') { style = rnd() < .35 ? 'ola' : 'low'; wallH = style === 'ola' ? 1.6 : .95; wc = style === 'ola' ? C(pick([0x9b8650, 0x8a7a48, 0xa8925a])) : C(pick(PAL_OF.coastal)); capC = C(0xf2f2ee); }
    else if (ch === 'rural') { const r0 = rnd(); style = r0 < .35 ? 'hedge' : r0 < .6 ? 'barbed' : 'rubble'; wallH = style === 'hedge' ? 1.25 : style === 'barbed' ? 1.4 : .95; wc = style === 'hedge' ? C(pick([0x3f7a34, 0x4f8a3a, 0x356b2e])) : style === 'rubble' ? C(pick([0x8d8a83, 0x9c5a3c, 0x7f7b73])) : C(0x9a978f); capC = wc.clone().multiplyScalar(.85); gateC = C(pick([0x6b4a2b, 0x5a3d22, 0x1f5e3a])); }
    else { style = 'plaster'; wallH = 1.5; wc = C(pick([0xf0e8d8, 0xe9e1cc, 0xdfe8e0, 0xf3dfd0, 0xe5e5e5, 0xf6efc8, 0xd8e4ef])); capC = C(0xa9a49a); }
    const dark = wc.clone().multiplyScalar(.6), gw = style === 'posh' ? 3.6 : style === 'hedge' || style === 'barbed' ? 2.4 : 3.0;
    let gateDone = false;
    for (let i = 0; i < 4; i++) { const a = C4[i], c = C4[(i + 1) % 4], L = Math.hypot(c[0] - a[0], c[1] - a[1]), tx = (c[0] - a[0]) / L, tz = (c[1] - a[1]) / L, nx = -tz, nz = tx;
      const g0 = i === front ? L / 2 - gw / 2 + (rnd() - .5) * Math.max(0, L - gw - 2) * .5 : -1, g1 = g0 + gw;
      const P = (s1) => [a[0] + tx * s1, a[1] + tz * s1];
      let run = null; const runs = [];
      for (let s1 = 0; s1 <= L + 1e-6; s1 += Math.min(1, L)) { const q = P(s1), inGate = s1 > g0 && s1 < g1, ok = !inGate && clear(q[0], q[1]);
        if (ok) { if (!run) run = [s1]; run[1] = s1; } else if (run) { runs.push(run); run = null; } }
      if (run) runs.push(run);
      for (const [s0, s1] of runs) { if (s1 - s0 < .9) continue; const A1 = P(s0), B1 = P(s1), T = style === 'hedge' ? .45 : .18, ox = nx * T, oz = nz * T;
        if (style === 'barbed') { // concrete posts and three strands of wire
          for (let q = s0; q <= s1 + 1e-6; q += 2.4) { const Q = P(Math.min(q, s1)); post(Q[0], Q[1], .14, wallH, wc); if (first) addObs(Q[0], Q[1], .12); }
          for (const y of [.45, .85, 1.25]) gb.vquad(V3(A1, y), V3(B1, y), V3(B1, y + .025), V3(A1, y + .025), C(0x555555), C(0x555555));
        } else {
          gb.vquad([A1[0] - ox, 0, A1[1] - oz], [B1[0] - ox, 0, B1[1] - oz], [B1[0] - ox, wallH, B1[1] - oz], [A1[0] - ox, wallH, A1[1] - oz], dark, wc);
          gb.vquad([B1[0] + ox, 0, B1[1] + oz], [A1[0] + ox, 0, A1[1] + oz], [A1[0] + ox, wallH, A1[1] + oz], [B1[0] + ox, wallH, B1[1] + oz], dark, wc);
          if (style === 'posh') { for (const sgn of [-1, 1]) gb.vquad([A1[0] + sgn * ox * 1.15, 0, A1[1] + sgn * oz * 1.15], [B1[0] + sgn * ox * 1.15, 0, B1[1] + sgn * oz * 1.15], [B1[0] + sgn * ox * 1.15, .55, B1[1] + sgn * oz * 1.15], [A1[0] + sgn * ox * 1.15, .55, A1[1] + sgn * oz * 1.15], C(0x5f5a54), C(0x7a756d)); } // stone base
          if (style === 'laterite') { gb.quad([A1[0] - ox * 1.8, wallH - .05, A1[1] - oz * 1.8], [B1[0] - ox * 1.8, wallH - .05, B1[1] - oz * 1.8], [B1[0], wallH + .22, B1[1]], [A1[0], wallH + .22, A1[1]], capC); gb.quad([A1[0], wallH + .22, A1[1]], [B1[0], wallH + .22, B1[1]], [B1[0] + ox * 1.8, wallH - .05, B1[1] + oz * 1.8], [A1[0] + ox * 1.8, wallH - .05, A1[1] + oz * 1.8], capC); } // red tiled coping
          else if (style !== 'hedge' && style !== 'ola') gb.quad([A1[0] - ox * 1.3, wallH, A1[1] - oz * 1.3], [B1[0] - ox * 1.3, wallH, B1[1] - oz * 1.3], [B1[0] + ox * 1.3, wallH, B1[1] + oz * 1.3], [A1[0] + ox * 1.3, wallH, A1[1] + oz * 1.3], capC);
          else gb.quad([A1[0] - ox, wallH, A1[1] - oz], [B1[0] - ox, wallH, B1[1] - oz], [B1[0] + ox, wallH, B1[1] + oz], [A1[0] + ox, wallH, A1[1] + oz], style === 'hedge' ? wc.clone().multiplyScalar(1.12) : wc);
          if (style === 'plaster' || style === 'posh') for (let q = s0 + 3; q < s1 - 1; q += 3) { const Q = P(q); post(Q[0], Q[1], .32, wallH + .12, wc.clone().multiplyScalar(.96)); }
          if (first) for (let q = s0; q <= s1; q += 1.6) { const Q = P(q); addObs(Q[0], Q[1], .22, style === 'hedge' ? 'S' : 'H'); } }
        for (let q = s0; q <= s1; q += .9) { const Q = P(q); mark(Q[0], Q[1]); } }
      // the gate: two pillars and the leaves between them
      if (i === front && !gateDone && g0 > .5 && g1 < L - .5) { const A1 = P(g0), B1 = P(g1); const free = q => !inBuilding(q[0], q[1]) && !onRoad(q[0], q[1], .2, false); if (!free(A1) || !free(B1)) continue; gateDone = true;
        const ph = style === 'posh' ? 2.3 : style === 'hedge' || style === 'barbed' ? 1.5 : wallH + .4, pw = style === 'posh' ? .62 : .46;
        post(A1[0], A1[1], pw, ph, style === 'hedge' ? C(0x9a978f) : wc); post(B1[0], B1[1], pw, ph, style === 'hedge' ? C(0x9a978f) : wc);
        if (first) { addObs(A1[0], A1[1], pw / 2 + .05); addObs(B1[0], B1[1], pw / 2 + .05); }
        if (style === 'posh') for (const Q of [A1, B1]) post(Q[0], Q[1], .26, ph + .42, C(0xfff4d6)); // lamp globes on the pillars
        const leaf = (u0, u1, gh, col) => { const L0 = P(u0), L1 = P(u1); gb.vquad(V3(L0, .08), V3(L1, .08), V3(L1, .2), V3(L0, .2), col, col); gb.vquad(V3(L0, gh - .12), V3(L1, gh - .12), V3(L1, gh), V3(L0, gh), col, col);
          for (let q = u0 + .12; q < u1 - .05; q += .2) { const Q0 = P(q - .025), Q1 = P(q + .025); gb.vquad(V3(Q0, .08), V3(Q1, .08), V3(Q1, gh), V3(Q0, gh), col, col.clone().multiplyScalar(1.3)); } };
        const gh = style === 'posh' ? 1.9 : style === 'hedge' || style === 'barbed' ? 1.2 : wallH - .05;
        if (style === 'posh') { leaf(g0 + .32, (g0 + g1) / 2 - .02, gh, gateC); leaf((g0 + g1) / 2 + .02, g1 - .32, gh, gateC); const G0 = P(g0 + .3), G1 = P(g1 - .3), gold = C(0xc9a23a); gb.vquad(V3(G0, gh - .32), V3(G1, gh - .32), V3(G1, gh - .24), V3(G0, gh - .24), gold, gold); }
        else if (style === 'laterite' && rnd() < .3) { // a padippura: a little tiled gatehouse roof over the gate
          leaf(g0 + .25, g1 - .25, gh, gateC); const R0 = P(g0 - .5), R1 = P(g1 + .5), rc = C(0xa8442a), y0 = ph + .1, y1 = ph + 1.1, d = 1.1;
          gb.quad([R0[0] - nx * d, y0, R0[1] - nz * d], [R1[0] - nx * d, y0, R1[1] - nz * d], [R1[0], y1, R1[1]], [R0[0], y1, R0[1]], rc); gb.quad([R0[0], y1, R0[1]], [R1[0], y1, R1[1]], [R1[0] + nx * d, y0, R1[1] + nz * d], [R0[0] + nx * d, y0, R0[1] + nz * d], rc.clone().multiplyScalar(.85)); }
        else if (style === 'ola' || (style === 'low' && rnd() < .5)) { /* an open gap, no gate */ }
        else if (rnd() < .3 && style === 'plaster') leaf(g0 + .25, g1 - .25, gh, gateC); // a sliding gate: one long leaf
        else { leaf(g0 + .25, (g0 + g1) / 2 - .02, gh, gateC); leaf((g0 + g1) / 2 + .02, g1 - .25, gh, gateC); }
        // the front yard inside the gate: plants
        const ix = (A1[0] + B1[0]) / 2, iz = (A1[1] + B1[1]) / 2; const dx = cx - ix, dz = cz - iz, dl = Math.hypot(dx, dz) || 1; if (rnd() < .8) yard.push([ix + dx / dl * 1.6 + tx * (rnd() < .5 ? 2 : -2), iz + dz / dl * 1.6 + tz * (rnd() < .5 ? 2 : -2)]); } } }
  return taken;
}
function wallsTile(t, out, first) { // compound walls first; the walls along the roads follow in the next frame (wallsTile2)
  const gb = new GB(), cap = C(0x8f8a80), yard = [];
  const post = (x, z, w, h, col) => { const r = w / 2; const P = (dx, y, dz) => [x + dx, y, z + dz];
    gb.vquad(P(-r, 0, -r), P(r, 0, -r), P(r, h, -r), P(-r, h, -r), col, col); gb.vquad(P(r, 0, -r), P(r, 0, r), P(r, h, r), P(r, h, -r), col, col);
    gb.vquad(P(r, 0, r), P(-r, 0, r), P(-r, h, r), P(r, h, r), col, col); gb.vquad(P(-r, 0, r), P(-r, 0, -r), P(-r, h, -r), P(-r, h, r), col, col);
    gb.quad(P(-r, h, -r), P(r, h, -r), P(r, h, r), P(-r, h, r), cap); };
  t.wj = { gb, post, yard, taken: compounds(t, gb, post, yard, first) }; }
function wallsTile2(t, out, first) {
  const { gb, post, yard, taken } = t.wj; t.wj = null; const cols = [0xeae3d2, 0xb3573b, 0xd2ccbe, 0xe0d6a8, 0xa9503a], cap = C(0x8f8a80), gate = C(0x2b3036);
  for (const ri of t.roads) { const r = roadsP[ri]; // walls along the empty plots of inner roads, with a gate now and then
    if (r.br || r.cls !== 2) continue; const L = r.c[r.c.length - 1];
    for (const side of [-1, 1]) { seed = tseed(ri, side, 777); let s = 2 + rnd() * 4; const off = side * (r.w / 2 + 1.0);
      const P = ss => { const [x, z, tx, tz] = along(r.p, r.c, ss); return [x - tz * off, z + tx * off]; };
      while (s < L - 6) { seed = tseed(ri, side, s);
        const s1 = Math.min(L - 2, s + 6 + rnd() * 7); if (!own(t, r, s)) { s = s1 + 2.6; continue; }
        const pts = []; for (let q = s; q < s1; q += 3) pts.push(P(q)); pts.push(P(s1));
        if (pts.every(q => !inBuilding(q[0], q[1]) && !onRoad(q[0], q[1], .05, false) && !onDeckRoad(q[0], q[1], 1.2) && !taken(q[0], q[1])) && rnd() < .7) {
          const ch = charAt(pts[0][0], pts[0][1]), col = C(ch === 'heritage' ? pick([0x8a4a34, 0x93573d, 0xd9cdb4]) : ch === 'rural' ? pick([0x8d8a83, 0x9c5a3c, 0x7f7b73]) : pick(cols)), dark = col.clone().multiplyScalar(.55), h = ch === 'rural' ? 1.0 : 1.35;
          for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1];
            gb.vquad([a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], h, b[1]], [a[0], h, a[1]], dark, col);
            const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l * .1, nz = dx / l * .1;
            gb.quad([a[0] - nx, h, a[1] - nz], [b[0] - nx, h, b[1] - nz], [b[0] + nx, h + .06, b[1] + nz], [a[0] + nx, h + .06, a[1] + nz], cap);
            if (first) addObs(a[0], a[1], .25); }
          const e = pts[pts.length - 1]; post(e[0], e[1], .42, h + .25, col);
          if (rnd() < .45 && s1 + 2.6 < L - 2) { const g2 = P(s1 + 2.6); post(g2[0], g2[1], .42, h + .25, col);
            gb.vquad([e[0], .05, e[1]], [g2[0], .05, g2[1]], [g2[0], h + .1, g2[1]], [e[0], h + .1, e[1]], gate, gate.clone().multiplyScalar(1.4)); } }
        s = s1 + 2.6; } } }
  if (gb.p.length) { const m = new THREE.Mesh(gb.geo(), vcDS); m.castShadow = m.receiveShadow = true; out.push(m); }
  t.yard = yard; // trees and the yards follow in frames of their own (each seeds its own randomness, so the tile comes out the same)
}
const greenStage = (t, out, first) => greenTile(t, out, first);
const yardStage = (t, out, first) => { const y = t.yard || []; t.yard = null; yardTile(y.filter(([x, z]) => !inBuilding(x, z) && !onRoad(x, z, 1.2)), out, first, t); };

// ---------- landmarks ----------
function buildLandmarks() {
  const L = D.lm || {}, parts = [];
  if (L.gopuram) buildGopuram(parts); // Sree Padmanabhaswamy temple east gopuram, seven tiers, and the compound wall
  // Padmanabha Theertham (temple tank) with steps
  if (L.templeTank) { const [x, z] = L.templeTank;
    for (let s = 0; s < 4; s++) parts.push(box(46 - s * 4, .5, 46 - s * 4, x + 12, .25 - s * .1, z, s % 2 ? 0x9e8f78 : 0xb3a58c));
    parts.push(box(30, .3, 30, x + 12, .02, z, 0x2f6f8a)); }
  // East Fort gate with fort walls
  if (L.fortGate) { const [x, z] = L.fortGate;
    parts.push(box(8, 12, 7, x, 6, z - 9, 0xe6dccb), box(8, 12, 7, x, 6, z + 9, 0xe6dccb), box(8, 4, 25, x, 10, z, 0xe6dccb));
    for (let k = -5; k <= 5; k++) parts.push(box(8.4, 1.2, 1.2, x, 12.6, z + k * 2.2, 0xd4c7b0));
    parts.push(box(4, 5, 80, x - 2, 2.5, z - 52, 0xcfc2a8), box(4, 5, 80, x - 2, 2.5, z + 52, 0xcfc2a8)); }
  // Secretariat central tower + dome
  if (L.secretariat) { const [x0, z0] = [12, -406];
    parts.push(box(16, 24, 20, x0, 12, z0, 0xf3e8cc));
    for (let k = -3; k <= 3; k++) parts.push(cyl(.7, .7, 12, x0 - 9, 6, z0 + k * 2.8, 0xfffaf0));
    parts.push(box(2, 1.6, 22, x0 - 9, 12.8, z0, 0xe8dcc0));
    parts.push(cyl(5, 6, 6, x0, 27, z0, 0xf3e8cc, 0, 0, 0, 16));
    const dome = new THREE.SphereGeometry(5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2); parts.push(part(dome, x0, 30, z0, 0xc9a15a));
    parts.push(cyl(.1, .5, 3, x0, 36.2, z0, 0xd4af37)); }
  // Statue junction: statue on a pedestal
  if (L.statue) { const clear = (x, z, r) => !onCarriage(x, z, r + .6) && !inBuilding(x, z); // the pedestal must stand clear of every lane
    let [x, z] = L.statue; if (!clear(x, z, 4.4)) find: for (let rad = 1; rad <= 40; rad++) for (let a = 0; a < 32; a++) { const X = x + Math.cos(a * Math.PI / 16) * rad, Z = z + Math.sin(a * Math.PI / 16) * rad; if (clear(X, Z, 4.4)) { x = X; z = Z; break find; } }
    L.statue = [x, z];
    parts.push(cyl(4, 4.4, .6, x, .3, z, 0x6f9a4a, 0, 0, 0, 20), box(2.6, 3.2, 2.6, x, 2.2, z, 0xd8d2c4), box(1.8, .4, 1.8, x, 3.9, z, 0xb8b0a0));
    parts.push(box(.8, 1.6, .6, x, 4.9, z, 0x3d4a45), box(.5, .5, .5, x, 6, z, 0x3d4a45), box(1, .9, .7, x, 4.3, z, 0x3d4a45)); }
  // Palayam Juma Masjid: white with green dome and two minarets
  if (L.mosque) { const [x, z] = L.mosque;
    const dome = new THREE.SphereGeometry(5, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2); parts.push(part(dome, x, 11, z, 0x2f8f5b));
    parts.push(cyl(.15, .4, 2.5, x, 16.8, z, 0xd4af37));
    for (const s of [-1, 1]) { parts.push(cyl(1, 1.1, 26, x + s * 11, 13, z - 9, 0xfafaf5, 0, 0, 0, 10), cyl(1.4, 1.4, .6, x + s * 11, 20, z - 9, 0xe9e9e0), cyl(0, 1.1, 3, x + s * 11, 27.5, z - 9, 0x2f8f5b, 0, 0, 0, 10)); } }
  // St. Joseph's Cathedral & Basilica spires
  for (const [x, z, h] of [L.cathedral && [...L.cathedral, 34], L.basilica && [...L.basilica, 28]].filter(Boolean)) {
    parts.push(box(6, h * .6, 6, x, h * .3, z, 0xfbfaf6), cyl(0, 3.6, h * .45, x, h * .6 + h * .22, z, 0xf4f2ea, 0, Math.PI / 4, 0, 4), box(.25, 2.4, .25, x, h * 1.07 + 1, z, 0xd4af37), box(1.4, .25, .25, x, h * 1.07 + 1.4, z, 0xd4af37));
  }
  root.add(model(parts));
  if (L.statue) { const [sx, sz] = L.statue; addObs(sx, sz, 4.2); }
  if (L.fortGate) { const [fx, fz] = L.fortGate; for (const d of [-1, 1]) for (const ox of [-2.1, 2.1]) for (const oz of [7.4, 10.6]) addObs(fx + ox, fz + d * oz, 1.9); // the two towers (8 × 7 m), not past their faces into the gateway
  for (const d of [-36, -26, -16, 16, 26, 36, -46, -56, -66, -76, -86, 46, 56, 66, 76, 86]) addObs(fx - 2, fz + d + Math.sign(d) * 6, 3); }
  if (L.gopuram) { const [gx, gz] = L.gopuram; for (let k = -15; k <= 15; k += 5) addObs(gx, gz + k, 10); }
  for (const q of [L.cathedral, L.basilica]) if (q) addObs(q[0], q[1], 4);
  if (L.mosque) { const [mx, mz] = L.mosque; for (const s of [-1, 1]) addObs(mx + s * 11, mz - 9, 1.3); }
}

// ---------- trees, poles ----------
let bulbs;
function buildGreenery() {
  if (TERR) { buildHillLife(); buildDamsAndCliffs(); }
  const palms = [], broad = [];
  const ok = (x, z) => x > bounds[0] + 4 && x < bounds[2] - 4 && z > bounds[1] + 4 && z < bounds[3] - 4 && !inBuilding(x, z) && !onRoad(x, z, 1.2);
  seed = 99;
  for (const r of TERR ? [] : roadsP) {
    if (r.br || r.cls === 0) continue;
    const L = r.c[r.c.length - 1];
    for (let s = 6; s < L; s += 13) for (const side of [-1, 1]) {
      if (rnd() > .42) continue;
      const [x, z, tx, tz] = along(r.p, r.c, s), off = side * (r.w / 2 + 2.2 + rnd() * 4);
      const px = x - tz * off, pz = z + tx * off; if (ok(px, pz)) (rnd() < .72 ? palms : broad).push([px, pz]);
    }
  }
  for (const r of roadsP) if (r.cls === 0 && !r.br) { const L = r.c[r.c.length - 1]; for (let s = 20; s < L; s += 45) { const [x, z, tx, tz] = along(r.p, r.c, s), off = (rnd() < .5 ? -1 : 1) * (r.w / 2 + 2.6); if (ok(x - tz * off, z + tx * off) && rnd() < .6) broad.push([x - tz * off, z + tx * off]); } }
  for (const f of D.parks) { const p = V(f); const a = Math.abs(area(p)); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; p.forEach(q => { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); });
    for (let k = 0; k < Math.min(60, a / 300); k++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (pip(x, z, p) && ok(x, z) && rnd() < .5) (rnd() < .5 ? palms : broad).push([x, z]); } }
  if (!TERR) for (let k = 0; k < 700; k++) { const x = bounds[0] + rnd() * (bounds[2] - bounds[0]), z = bounds[1] + rnd() * (bounds[3] - bounds[1]); if (ok(x, z) && !onRoad(x, z, 3)) (rnd() < .65 ? palms : broad).push([x, z]); }
  const NP = Math.min(palms.length, 1400), NB = Math.min(broad.length, 700);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  for (let i = 0; i < NP; i++) addObs(palms[i][0], palms[i][1], .3);
  for (let i = 0; i < NB; i++) addObs(broad[i][0], broad[i][1], .5);
  // --- coconut palm: curved trunk with growth rings (unit height, bent towards +x)
  const trunkG = new THREE.CylinderGeometry(.13, .2, 1, 8, 18, false).translate(0, .5, 0);
  { const pos = trunkG.attributes.position, col = []; for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setX(i, pos.getX(i) + .9 * y * y); const ring = (Math.floor(y * 36) % 2) ? .82 : 1, base = .85 + .25 * y; col.push(.55 * ring * base, .45 * ring * base, .34 * ring * base); }
    trunkG.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); trunkG.computeVertexNormals(); }
  // frond: an arching rachis with a leaflet texture, folded into a shallow V; a crown is 13 green + 3 dry fronds and a coconut bunch
  const leafTex = canvasTex(256, 64, (x, w, h) => { x.clearRect(0, 0, w, h); x.strokeStyle = '#5a7a2a'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, 32); x.lineTo(w, 32); x.stroke();
    for (let i = 0; i < 46; i++) { const px = 6 + i * 5.4, L = 30 * Math.sin(Math.PI * Math.min(1, (i + 4) / 50)); x.strokeStyle = `rgb(${70 + Math.random() * 40},${120 + Math.random() * 40},${40 + Math.random() * 20})`; x.lineWidth = 2.6;
      for (const sd of [-1, 1]) { x.beginPath(); x.moveTo(px, 32); x.quadraticCurveTo(px + 6, 32 + sd * L * .5, px + 13, 32 + sd * L); x.stroke(); } } });
  const makeCrown = (N, NF) => { const crown = [], cCol = [], cUv = [];
  const frond = (ang, up, len, dry) => { const ca = Math.cos(ang), sa = Math.sin(ang);
    const pt = (t) => { const r = len * t, y = up * t * len - 1.25 * (t * t) * len * .55 - (dry ? 1.6 * t : 0); return [r, y]; };
    for (let k = 0; k < N; k++) { const t0 = k / N, t1 = (k + 1) / N, [r0, y0] = pt(t0), [r1, y1] = pt(t1), w0 = .55 * Math.sin(Math.PI * Math.min(1, t0 * 1.1 + .08)) + .05, w1 = .55 * Math.sin(Math.PI * Math.min(1, t1 * 1.1 + .08)) + .05;
      const P = (r, y, s) => [ca * r - sa * s, y + Math.abs(s) * .35, sa * r + ca * s];
      const c = dry ? [.55, .45, .28] : [.75 + Math.random() * .15, .85 + Math.random() * .15, .7];
      for (const sd of [-1, 1]) { const A = P(r0, y0, 0), B = P(r1, y1, 0), Cc = P(r1, y1, sd * w1), Dd = P(r0, y0, sd * w0), v0 = .5, vA = .5 + sd * .5 * (w0 / .6), vB = .5 + sd * .5 * (w1 / .6);
        crown.push(...A, ...B, ...Cc, ...A, ...Cc, ...Dd); for (let n = 0; n < 6; n++) cCol.push(...c);
        cUv.push(t0, v0, t1, v0, t1, vB, t0, v0, t1, vB, t0, vA); } } };
  for (let k = 0; k < NF; k++) frond(k / NF * Math.PI * 2 + Math.random() * .3, .9 - (k % 3) * .35, 3.6 + Math.random() * 1.2, false);
  for (let k = 0; k < 3; k++) frond(k * 2.1 + .5, -.6, 2.6, true);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(crown, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cCol, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2)); g.computeVertexNormals(); return g; };
  const crownG = makeCrown(9, 13), crownLo = makeCrown(4, 10);
  const nutG = mergeGeometries(Array.from({ length: 7 }, (_, k) => new THREE.SphereGeometry(.14, 7, 5).translate(Math.cos(k * .9) * .22, -.25 - (k % 3) * .1, Math.sin(k * .9) * .22)));
  const sway = (mat, amp, radial) => { mat.onBeforeCompile = (sh) => { sh.uniforms.uWind = windU; sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 wp_ = instanceMatrix * vec4(0., 0., 0., 1.); float ph_ = wp_.x * .07 + wp_.z * .05;
      float k_ = ${radial ? 'length(position.xz) * .35' : 'max(position.y, 0.) * max(position.y, 0.)'};
      transformed.x += (sin(uWind * 1.3 + ph_) + .4 * sin(uWind * 3.1 + ph_ * 2.)) * ${amp} * k_;
      transformed.z += cos(uWind * 1.1 + ph_) * ${amp * .7} * k_;
      ${radial ? 'transformed.y += sin(uWind * 2.3 + ph_ + position.x) * .05 * k_;' : ''}`); }; return mat; };
  const trunks = new THREE.InstancedMesh(trunkG, sway(new THREE.MeshLambertMaterial({ vertexColors: true }), .025, false), NP);
  const fronds = new THREE.InstancedMesh(crownG, sway(new THREE.MeshLambertMaterial({ vertexColors: true, map: leafTex, alphaTest: .45, side: THREE.DoubleSide }), .09, true), NP);
  const nuts = new THREE.InstancedMesh(nutG, new THREE.MeshLambertMaterial({ color: 0x5f7a24 }), NP);
  for (let i = 0; i < NP; i++) { const [x, z] = palms[i], H = 9 + rnd() * 7, yaw = rnd() * 6.28;
    e.set(0, yaw, 0); q.setFromEuler(e); trunks.setMatrixAt(i, m.compose(v.set(x, 0, z), q, sc.set(1, H, 1)));
    const top = new THREE.Vector3(.9, H, 0).applyQuaternion(q).add(new THREE.Vector3(x, 0, z));
    e.set(0, rnd() * 6.28, 0); q.setFromEuler(e); const s = .85 + rnd() * .35; fronds.setMatrixAt(i, m.compose(top, q, sc.set(s, s, s))); nuts.setMatrixAt(i, m.compose(top, q, sc.set(1, 1, 1)));
    fronds.setColorAt(i, C(pick([0xffffff, 0xe8f5d0, 0xf5ffe0, 0xd8e8b8]))); }
  trunks.castShadow = fronds.castShadow = true; root.add(trunks, fronds, nuts);
  // --- broad trees (mango, jackfruit, rain tree): branching trunk + canopy of lumpy leaf clumps, three variants
  const canopyVariant = (seedK, det = 2) => { const parts = []; let sd = seedK; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    const n = 6 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) { const a = r() * 6.28, d = k ? .35 + r() * .45 : 0, R = .45 + r() * .3;
      const g = new THREE.IcosahedronGeometry(R, det); const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); const nz = 1 + .22 * Math.sin(v.x * 9 + k) * Math.sin(v.y * 7) * Math.sin(v.z * 8 + 2 * k); v.multiplyScalar(nz); pos.setXYZ(i, v.x, v.y, v.z); }
      g.translate(Math.cos(a) * d, (k ? r() * .35 - .05 : .15), Math.sin(a) * d); parts.push(g); }
    const g = mergeGeometries(parts.map(p => p.toNonIndexed())); const pos = g.attributes.position, col = [];
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i), t = clamp((y + .6) / 1.4, 0, 1), jit = .85 + Math.random() * .3; col.push((.18 + .2 * t) * jit, (.33 + .3 * t) * jit, (.12 + .1 * t) * jit); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g; };
  const trunkVariant = () => mergeGeometries([new THREE.CylinderGeometry(.22, .34, 1, 7).translate(0, .5, 0), new THREE.CylinderGeometry(.08, .14, .55, 5).rotateZ(.75).translate(.2, .85, 0), new THREE.CylinderGeometry(.07, .13, .5, 5).rotateZ(-.7).rotateY(2).translate(-.12, .8, .12), new THREE.CylinderGeometry(.06, .11, .45, 5).rotateX(.7).translate(0, .9, .18)]);
  const tG = trunkVariant(), VARS = [canopyVariant(11), canopyVariant(57), canopyVariant(301)];
  const bt = new THREE.InstancedMesh(tG, new THREE.MeshLambertMaterial({ color: 0x4f3d2f }), NB);
  const bcs = VARS.map(g => { const im = new THREE.InstancedMesh(g, sway(new THREE.MeshLambertMaterial({ vertexColors: true }), .02, false), NB); im.count = 0; return im; });
  for (let i = 0; i < NB; i++) { const [x, z] = broad[i], H = 3 + rnd() * 3, R = 3.2 + rnd() * 3.5, vi = Math.floor(rnd() * 3), im = bcs[vi];
    bt.setMatrixAt(i, m.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, rnd() * 6, 0)), sc.set(R * .55, H + R * .35, R * .55)));
    im.setMatrixAt(im.count, m.compose(v.set(x, H + R * .55, z), q.setFromEuler(e.set(0, rnd() * 6, 0)), sc.set(R * 1.15, R * .85, R * 1.15)));
    im.setColorAt(im.count, C(pick([0xffffff, 0xe0f0d0, 0xf0ffe8, 0xd0e0c0, 0xfff5d8]))); im.count++; }
  bt.castShadow = true; root.add(bt); bcs.forEach(im => { im.castShadow = true; root.add(im); });
  treeKit = makeTreeKit({ trunkG: new THREE.CylinderGeometry(.13, .2, 1, 5, 8, false).translate(0, .5, 0), trunkHi: trunkG, crownG: crownLo, nutG: new THREE.SphereGeometry(.3, 5, 3).translate(0, -.35, 0), trM: trunks.material, frM: fronds.material, nuM: nuts.material, tG, VARS: [canopyVariant(11, 1), canopyVariant(57, 1), canopyVariant(301, 1)], btM: bt.material, cM: bcs[0].material });
  // --- yard plants: banana clumps and hibiscus bushes inside compound walls and around houses near the route
  const banTex = canvasTex(128, 32, (x, w, h) => { x.clearRect(0, 0, w, h); const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#6fae3c'); g.addColorStop(.5, '#4f8a2a'); g.addColorStop(1, '#6fae3c'); x.fillStyle = g;
    x.beginPath(); x.moveTo(0, 16); x.quadraticCurveTo(64, -6, 128, 16); x.quadraticCurveTo(64, 38, 0, 16); x.fill(); x.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 9; i++) { const px = 20 + Math.random() * 100; x.fillRect(px, Math.random() < .5 ? 0 : 22, 2, 10); } x.globalCompositeOperation = 'source-over'; x.fillStyle = '#d9e6a0'; x.fillRect(0, 15, 128, 2); });
  const bl = []; const blUv = [];
  for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28, ca = Math.cos(a), sa = Math.sin(a), N = 5;
    for (let s2 = 0; s2 < N; s2++) { const t0 = s2 / N, t1 = (s2 + 1) / N, f = (t) => [t * 1.6, 2.1 + .9 * t - 1.3 * t * t], [r0, y0] = f(t0), [r1, y1] = f(t1), w = .26;
      const P = (r, y, s) => [ca * r - sa * s, y, sa * r + ca * s];
      bl.push(...P(r0, y0, -w), ...P(r1, y1, -w), ...P(r1, y1, w), ...P(r0, y0, -w), ...P(r1, y1, w), ...P(r0, y0, w)); blUv.push(t0, 0, t1, 0, t1, 1, t0, 0, t1, 1, t0, 1); } }
  const banG = new THREE.BufferGeometry(); banG.setAttribute('position', new THREE.Float32BufferAttribute(bl, 3)); banG.setAttribute('uv', new THREE.Float32BufferAttribute(blUv, 2)); banG.computeVertexNormals();
  const banStem = new THREE.CylinderGeometry(.09, .14, 2.2, 7).translate(0, 1.1, 0);
  const shrubG = (() => { const g = new THREE.IcosahedronGeometry(.7, 2).toNonIndexed(), pos = g.attributes.position, col = [];
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); v.multiplyScalar(1 + .18 * Math.sin(v.x * 11) * Math.sin(v.z * 9) * Math.sin(v.y * 13)); v.y = Math.max(v.y * .8, -.2); pos.setXYZ(i, v.x, v.y + .45, v.z); }
    for (let i = 0; i < pos.count; i += 3) { const fl = Math.random() < .08 && pos.getY(i) > .5, c = fl ? [.85, .08, .1] : [.16 + Math.random() * .08, .36 + Math.random() * .12, .12]; for (let n = 0; n < 3; n++) col.push(...c); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g; })();
  yardKit = { banG, banStem, shrubG, banLM: sway(new THREE.MeshLambertMaterial({ map: banTex, alphaTest: .4, side: THREE.DoubleSide }), .05, true), banSM: new THREE.MeshLambertMaterial({ color: 0x7d8f3c }), shrM: sway(new THREE.MeshLambertMaterial({ vertexColors: true }), .03, false) };
  // KSEB electric poles along every road: tapered concrete poles, a cross-arm with insulators and four sagging lines,
  // the black TV / internet cable bundles lower down (with coiled spare loops), service wires to the houses, a transformer now and then
  const poles = [], wire = [], coils = [], trafos = [], lamps2 = [];
  const sagSpan = (ax, ay, az, bx, by, bz, sag, n = 5) => { for (let k = 0; k < n; k++) { const t0 = k / n, t1 = (k + 1) / n, y0 = ay + (by - ay) * t0 - sag * 4 * t0 * (1 - t0), y1 = ay + (by - ay) * t1 - sag * 4 * t1 * (1 - t1);
    wire.push(ax + (bx - ax) * t0, y0, az + (bz - az) * t0, ax + (bx - ax) * t1, y1, az + (bz - az) * t1); } };
  const ARM = [-.72, -.26, .26, .72];
  roadsP.forEach((r, ri) => { if (r.cls > 2 || r.br) return; const L = r.c[r.c.length - 1]; if (L < 20) return;
    seed = tseed(ri, 4040); const side = r.cls <= 1 ? 1 : (rnd() < .5 ? 1 : -1), step = r.cls <= 1 ? 34 : 38 + rnd() * 6; let prev = null, n = 0;
    for (let s = 6 + rnd() * 10; s < L - 4; s += step) { const [x, z, tx, tz] = along(r.p, r.c, s), off = (r.w / 2 + (r.cls <= 1 ? 1.5 : 1.0)) * side, px = x - tz * off, pz = z + tx * off;
      if (inBuilding(px, pz) || onRoad(px, pz, .45, false) || elevAt(px, pz) > .2 || poles.some(q => Math.abs(q[0] - px) < 3 && Math.abs(q[1] - pz) < 3)) { prev = null; continue; }
      const h = Math.atan2(tx, tz), ax = tz, az = -tx; poles.push([px, pz, h]); n++;
      if (prev) { // the lines: each insulator to the matching one on the last pole
        for (const o of ARM) sagSpan(prev[0] + prev[3] * o, 8.35, prev[1] + prev[4] * o, px + ax * o, 8.35, pz + az * o, .35);
        for (const [y, o] of [[6.1, .18], [6.45, -.12]]) sagSpan(prev[0] + prev[3] * o, y, prev[1] + prev[4] * o, px + ax * o, y, pz + az * o, .75); }
      prev = [px, pz, h, ax, az];
      if (rnd() < .22) coils.push([px - side * az * .02, 6.2, pz, h]);
      if (r.cls <= 1 && n % 11 === 5) trafos.push([px + tz * side * .75, pz - tx * side * .75, h]);
      if (r.cls === 2 && n % 2 === 0) lamps2.push([px, pz, h, side]);
      // a service wire to the nearest house on this side, from the cross-arm to its wall
      for (let d = 3; d < 13; d += 1.5) { const hx = px - tz * side * d, hz = pz + tx * side * d; if (inBuilding(hx, hz)) { if (rnd() < .7) sagSpan(px + ax * .72 * side, 8.3, pz + az * .72 * side, hx, 4.6, hz, .25, 3); break; } } } });
  const pg = mergeGeometries([new THREE.BoxGeometry(.26, 9.2, .2).translate(0, 4.6, 0), new THREE.BoxGeometry(.34, .5, .28).translate(0, .25, 0), // tapered concrete pole (scaled below) and its foot
    new THREE.BoxGeometry(1.8, .13, .13).translate(0, 8.25, 0), ...ARM.map(o => new THREE.CylinderGeometry(.06, .08, .22, 6).translate(o, 8.42, 0)), new THREE.BoxGeometry(.5, .07, .07).translate(0, 6.2, 0)].map(g => g.toNonIndexed()));
  { const pos = pg.attributes.position, col = []; for (let i = 0; i < pos.count; i++) { const y = pos.getY(i), insul = y > 8.31 && y < 8.54 && Math.abs(pos.getX(i)) > .1; if (y > 4 && y < 9.21 && Math.abs(pos.getX(i)) < .14 && Math.abs(pos.getZ(i)) < .11) pos.setX(i, pos.getX(i) * (1 - (y - 4) / 12)); // taper the shaft
      const c = insul ? [.95, .95, .92] : y > 8.17 && y < 8.32 ? [.2, .21, .22] : y < .5 ? [.45, .43, .4] : [.56, .55, .52]; col.push(...c); }
    pg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); pg.computeVertexNormals(); }
  const pm = new THREE.InstancedMesh(pg, new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, poles.length));
  bulbMat = new THREE.MeshLambertMaterial({ color: 0xdddddd, emissive: 0xffd27a, emissiveIntensity: 0 });
  bulbs = new THREE.InstancedMesh(new THREE.BoxGeometry(.5, .25, .9), bulbMat, Math.max(1, poles.length + lamps2.length));
  let bi = 0;
  poles.forEach(([x, z, h], i) => { pm.setMatrixAt(i, m.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, h, 0)), sc.set(1, 1, 1))); });
  // street lights: a short bracket off the pole over the road, on main roads at every pole, on inner roads every other one
  const brG = new THREE.BoxGeometry(.07, .07, 1.5).translate(0, 7.3, .75), brs = [];
  for (const [x, z, h, side] of lamps2) brs.push([x, z, h + (side > 0 ? Math.PI / 2 : -Math.PI / 2)]); // the bracket reaches out over the road
  poles.forEach(([x, z, h], i) => { if (i % 2 === 0 && !lamps2.some(q => q[0] === x && q[1] === z)) brs.push([x, z, h + Math.PI / 2]); });
  const brM = new THREE.InstancedMesh(brG, new THREE.MeshLambertMaterial({ color: 0x6b6f73 }), Math.max(1, brs.length));
  brs.forEach(([x, z, h], i) => { brM.setMatrixAt(i, m.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, h, 0)), sc.set(1, 1, 1))); if (bi < bulbs.count) bulbs.setMatrixAt(bi++, m.compose(v.set(x + Math.sin(h) * 1.45, 7.22, z + Math.cos(h) * 1.45), q.setFromEuler(e.set(0, h, 0)), sc.set(.7, 1, .5))); });
  bulbs.count = bi; brM.count = brs.length;
  { const pl = new THREE.InstancedMesh(poolGeo, poolMat, Math.max(1, brs.length)); brs.forEach(([x, z, h], i) => pl.setMatrixAt(i, m.compose(v.set(x + Math.sin(h) * 2.2, .26, z + Math.cos(h) * 2.2), q.identity(), sc.set(22, 1, 22)))); pl.count = brs.length; pl.renderOrder = 2; root.add(pl); }
  poles.forEach(([x, z]) => addObs(x, z, .25));
  pm.castShadow = true; root.add(pm, bulbs, brM);
  if (coils.length) { const cm = new THREE.InstancedMesh(new THREE.TorusGeometry(.32, .035, 4, 10), new THREE.MeshLambertMaterial({ color: 0x1a1a1a }), coils.length);
    coils.forEach(([x, y, z, h], i) => cm.setMatrixAt(i, m.compose(v.set(x, y - .3, z), q.setFromEuler(e.set(0, h + Math.PI / 2, 0)), sc.set(1, 1, 1)))); root.add(cm); }
  if (trafos.length) { // a pole-mounted transformer: grey tank with fins and three bushings, on a platform
    const tg = mergeGeometries([box(1.1, 1.3, .8, 0, 4.6, 0, 0x8e9396), box(1.2, .08, 1.0, 0, 3.92, 0, 0x55585a), ...[-.35, 0, .35].map(o => cyl(.05, .07, .35, o, 5.42, 0, 0xc9532c)), box(1.14, .9, .06, 0, 4.6, .43, 0x7b8083), box(1.14, .9, .06, 0, 4.6, -.43, 0x7b8083)].flat());
    const tm = new THREE.InstancedMesh(tg, vcMat, trafos.length); trafos.forEach(([x, z, h], i) => tm.setMatrixAt(i, m.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, h, 0)), sc.set(1, 1, 1)))); tm.castShadow = true; root.add(tm);
    trafos.forEach(([x, z]) => addObs(x, z, .5)); }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  root.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x101010 })));
}
// ---------- Kerala trees on open ground: coconut, areca, jackfruit, mango, rain tree, papaya, drumstick, banana, hibiscus ----------
let treeKit = null;
function makeTreeKit(K) {
  { const pos = K.trunkG.attributes.position, col = []; for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setX(i, pos.getX(i) + .9 * y * y); const ring = (Math.floor(y * 8) % 2) ? .85 : 1; col.push(.55 * ring, .47 * ring, .36 * ring); }
    K.trunkG.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); K.trunkG.computeVertexNormals(); }
  const recol = (g, f) => { const c = g.attributes.color.clone(); for (let i = 0; i < c.count; i++) { const [r, gg, b] = f(c.getX(i), c.getY(i), c.getZ(i), g.attributes.position.getY(i)); c.setXYZ(i, r, gg, b); } const n = g.clone(); n.setAttribute('color', c); return n; };
  // jackfruit: a tall, very dense dark crown; mango: a broad dome, deep green with coppery new leaves on top
  K.jackG = recol(K.VARS[1], (r, g, b) => [r * .6, g * .7, b * .75]);
  K.mangoG = recol(K.VARS[0], (r, g, b, y) => y > .45 && Math.random() < .35 ? [.55, .36, .2] : [r * .78, g * .85, b * .7]);
  K.rainG = recol(K.VARS[2], (r, g, b) => [r * .95, g * 1.05, b * .8]);
  K.drumG = recol(K.VARS[2], (r, g, b) => [r * 1.25 + .05, g * 1.3 + .05, b * 1.1]);
  // jackfruits hang on the trunk and the big branches
  K.jfG = mergeGeometries(Array.from({ length: 9 }, (_, k) => new THREE.SphereGeometry(.26, 5, 3).scale(1, 1.55, 1).translate(Math.cos(k * 2.4) * (.42 + (k % 3) * .12), 1.3 + k * .38, Math.sin(k * 2.4) * (.42 + (k % 3) * .12))));
  K.jfM = new THREE.MeshLambertMaterial({ color: 0x8f9a34 });
  // papaya: a thin pale trunk with leaf scars, a small crown of long-stalked leaves and fruit under it
  K.papT = new THREE.CylinderGeometry(.07, .12, 1, 6).translate(0, .5, 0); K.papTM = new THREE.MeshLambertMaterial({ color: 0x9c9a82 });
  K.papF = mergeGeometries(Array.from({ length: 6 }, (_, k) => new THREE.SphereGeometry(.13, 4, 3).scale(1, 1.5, 1).translate(Math.cos(k * 1.05) * .16, -.15 - (k % 2) * .16, Math.sin(k * 1.05) * .16)));
  K.papFM = new THREE.MeshLambertMaterial({ color: 0xc9a23a });
  // rain tree / drumstick: a slimmer, taller trunk
  return K; }
function blockGround(t) { // water, sea, runways, aprons and railway lines inside this tile: nothing grows there
  const x0 = t.i * TILE - 6, z0 = t.j * TILE - 6, x1 = x0 + TILE + 12, z1 = z0 + TILE + 12, polys = [], lines = [];
  const bb = p => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const q of p) { a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[0]); d = Math.max(d, q[1]); } return a < x1 && c > x0 && b < z1 && d > z0; };
  for (const f of [...(D.water || []), ...(D.sea || []), ...((D.aero && D.aero.apron) || [])]) { const p = V(f); if (bb(p)) polys.push(p); }
  for (const f of D.rails || []) { const p = V(f); if (bb(p)) lines.push([p, 5]); }
  for (const [w, f] of D.wlines || []) { const p = V(f); if (bb(p)) lines.push([p, w / 2 + 1.2]); }
  for (const k of ['runway', 'taxiway']) for (const [w, f] of (D.aero && D.aero[k]) || []) { const p = V(f); if (bb(p)) lines.push([p, w / 2 + 8]); }
  const sand = (D.sand || []).map(V).filter(bb);
  return { wet: (x, z) => polys.some(p => pip(x, z, p)) || lines.some(([p, w]) => { for (let i = 0; i + 1 < p.length; i++) if (segD(x, z, p[i], p[i + 1]) < w) return true; return false; }),
    sandy: (x, z) => sand.some(p => pip(x, z, p)) }; }
function greenTile(t, out, first) {
  if (!treeKit || !yardKit) return; const K = treeKit, Y = yardKit, G = blockGround(t);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const L = { coco: [], areca: [], jack: [], mango: [], rain: [], drum: [], papaya: [], banana: [], shrub: [] };
  const roomy = (x, z, r) => !inBuilding(x, z) && !inBuilding(x + r, z) && !inBuilding(x - r, z) && !inBuilding(x, z + r) && !inBuilding(x, z - r);
  const STEP = 7.5;
  for (let gx = 0; gx < TILE; gx += STEP) for (let gz = 0; gz < TILE; gz += STEP) {
    seed = tseed(t.i * 1000 + Math.round(gx), t.j * 1000 + Math.round(gz), 8181);
    const x = t.i * TILE + gx + rnd() * STEP, z = t.j * TILE + gz + rnd() * STEP, ch = charAt(x, z);
    const dens = { heritage: .32, posh: .5, suburb: .5, coastal: .62, rural: .72 }[ch]; if (rnd() > dens) continue;
    if (x < bounds[0] + 4 || x > bounds[2] - 4 || z < bounds[1] + 4 || z > bounds[3] - 4) continue;
    if (onRoad(x, z, 1.6) || onDeckRoad(x, z, 3) || G.wet(x, z)) continue;
    if (G.sandy(x, z)) { if (rnd() < .5 && roomy(x, z, 1)) L.coco.push([x, z]); continue; } // the beach: only coconut palms
    const r0 = rnd(), big = roomy(x, z, 3.5), mid = big || roomy(x, z, 2), small = mid || roomy(x, z, .8); if (!small) continue;
    const nearMain = onRoad(x, z, 7) && !onRoad(x, z, 3.5);
    let kind;
    if (ch === 'coastal') kind = r0 < .62 ? 'coco' : r0 < .7 ? 'mango' : r0 < .76 ? 'banana' : r0 < .82 ? 'jack' : r0 < .86 ? 'papaya' : 'shrub';
    else if (ch === 'rural') kind = r0 < .34 ? 'coco' : r0 < .45 ? 'areca' : r0 < .58 ? 'jack' : r0 < .68 ? 'mango' : r0 < .8 ? 'banana' : r0 < .84 ? 'papaya' : r0 < .87 ? 'drum' : r0 < .89 ? 'rain' : 'shrub';
    else if (ch === 'posh') kind = r0 < .26 ? 'coco' : r0 < .36 ? 'mango' : r0 < .43 ? 'jack' : r0 < .5 ? 'rain' : r0 < .56 ? 'areca' : r0 < .62 ? 'banana' : 'shrub';
    else kind = r0 < .3 ? 'coco' : r0 < .4 ? 'mango' : r0 < .48 ? 'jack' : r0 < .53 ? 'areca' : r0 < .64 ? 'banana' : r0 < .68 ? 'papaya' : r0 < .72 ? 'drum' : r0 < .76 ? 'rain' : 'shrub';
    if (nearMain && rnd() < .25) kind = 'rain'; // old rain trees shade the main roads
    if ((kind === 'jack' || kind === 'mango' || kind === 'rain') && !big) kind = mid ? 'coco' : 'shrub';
    if ((kind === 'coco' || kind === 'areca') && !mid) kind = 'banana';
    if (kind === 'areca') { for (let k = 0; k < 3 + (rnd() * 3 | 0); k++) { const ax = x + (rnd() - .5) * 4, az = z + (rnd() - .5) * 4; if (!inBuilding(ax, az) && !onRoad(ax, az, 1.2)) L.areca.push([ax, az]); } continue; } // areca stands in clusters
    L[kind].push([x, z]); }
  const IM = (g, mat, n, shadow = true) => { const im = new THREE.InstancedMesh(g, mat, Math.max(1, n)); im.count = n; im.castShadow = shadow; out.push(im); return im; };
  // coconut and areca palms (areca: thin, straight, tall, with a small crown)
  const palms = [...L.coco.map(p => [p, 0]), ...L.areca.map(p => [p, 1])];
  if (palms.length) { const tr = IM(K.trunkG, K.trM, palms.length), fr = IM(K.crownG, K.frM, palms.length), nu = IM(K.nutG, K.nuM, L.coco.length, false); let ni = 0;
    palms.forEach(([[x, z], ar], i) => { seed = tseed(Math.round(x * 3), Math.round(z * 3), 77); const H = ar ? 11 + rnd() * 5 : 8 + rnd() * 9, sx = ar ? .42 : 1, bend = ar ? .15 : 1;
      q.setFromEuler(e.set(0, rnd() * 6.28, 0)); tr.setMatrixAt(i, m.compose(v.set(x, 0, z), q, sc.set(sx, H, ar ? .42 : 1)));
      const top = new THREE.Vector3(.9 * sx, H, 0).applyQuaternion(q).add(new THREE.Vector3(x, 0, z)); q.setFromEuler(e.set(0, rnd() * 6.28, 0)); const s2 = ar ? .42 + rnd() * .08 : .85 + rnd() * .35;
      fr.setMatrixAt(i, m.compose(top, q, sc.set(s2, s2 * (ar ? .9 : 1), s2))); fr.setColorAt(i, C(ar ? 0xd8f0b0 : pick([0xffffff, 0xe8f5d0, 0xf5ffe0, 0xd8e8b8])));
      if (!ar) nu.setMatrixAt(ni++, m.compose(top, q, sc.set(1, 1, 1))); if (first) addObs(x, z, ar ? .15 : .3); }); }
  // broadleaf trees: trunk + crown, each kind with its own size and shape
  const BRO = { jack: [K.jackG, [4.5, 6.5], [3.0, 4.2], [1.0, 1.25]], mango: [K.mangoG, [2.2, 3.2], [3.6, 5.0], [1.25, .8]], rain: [K.rainG, [4.5, 6.0], [5.0, 7.0], [1.45, .72]], drum: [K.drumG, [3.5, 5.0], [1.6, 2.3], [1.0, .8]] };
  for (const k in BRO) { const list = L[k]; if (!list.length) continue; const [cg, [h0, h1], [r0, r1], [sw, sh]] = BRO[k];
    const tm = IM(K.tG, K.btM, list.length), cm = IM(cg, K.cM, list.length), jf = k === 'jack' ? IM(K.jfG, K.jfM, list.length, false) : null;
    list.forEach(([x, z], i) => { seed = tseed(Math.round(x * 3), Math.round(z * 3), 79); const H = h0 + rnd() * (h1 - h0), R = r0 + rnd() * (r1 - r0), ry = rnd() * 6.28, tw = k === 'drum' ? .3 : k === 'rain' ? .6 : .55;
      tm.setMatrixAt(i, m.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, ry, 0)), sc.set(R * tw, H + R * .35 * sh, R * tw)));
      cm.setMatrixAt(i, m.compose(v.set(x, H + R * .55 * sh, z), q.setFromEuler(e.set(0, rnd() * 6, 0)), sc.set(R * 1.15 * sw, R * .85 * sh, R * 1.15 * sw)));
      cm.setColorAt(i, C(pick([0xffffff, 0xe8f0e0, 0xf4f8ea, 0xdde8d0])));
      if (jf) jf.setMatrixAt(i, m.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, ry, 0)), sc.set(1, H / 6, 1)));
      if (first) addObs(x, z, k === 'drum' ? .25 : .55); }); }
  // papaya
  if (L.papaya.length) { const pt = IM(K.papT, K.papTM, L.papaya.length), pc = IM(K.crownG, K.frM, L.papaya.length), pf = IM(K.papF, K.papFM, L.papaya.length, false);
    L.papaya.forEach(([x, z], i) => { seed = tseed(Math.round(x * 3), Math.round(z * 3), 83); const H = 3 + rnd() * 2.5; pt.setMatrixAt(i, m.compose(v.set(x, 0, z), q.identity(), sc.set(1, H, 1)));
      pc.setMatrixAt(i, m.compose(v.set(x, H, z), q.setFromEuler(e.set(0, rnd() * 6, 0)), sc.set(.32, .2, .32))); pc.setColorAt(i, C(0xc8e890)); pf.setMatrixAt(i, m.compose(v.set(x, H, z), q, sc.set(1, 1, 1))); if (first) addObs(x, z, .12); }); }
  // banana clumps and hibiscus / croton bushes
  if (L.banana.length) { const bl = IM(Y.banG, Y.banLM, L.banana.length), bs = IM(Y.banStem, Y.banSM, L.banana.length, false);
    L.banana.forEach(([x, z], i) => { seed = tseed(Math.round(x * 3), Math.round(z * 3), 89); const s2 = .8 + rnd() * .5; m.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, rnd() * 6, 0)), sc.set(s2, s2, s2)); bl.setMatrixAt(i, m); bs.setMatrixAt(i, m); if (first) addObs(x, z, .2); }); }
  if (L.shrub.length) { const sh = IM(Y.shrubG, Y.shrM, L.shrub.length * 2, false); let n = 0;
    L.shrub.forEach(([x, z]) => { seed = tseed(Math.round(x * 3), Math.round(z * 3), 97); for (let k = 0; k < 2; k++) { const s2 = .8 + rnd() * .8; sh.setMatrixAt(n++, m.compose(v.set(x + (rnd() - .5) * 2.4, 0, z + (rnd() - .5) * 2.4), q.setFromEuler(e.set(0, rnd() * 6, 0)), sc.set(s2 * 1.3, s2, s2 * 1.3))); } }); sh.count = n; }
}
function yardTile(yard, out, first, t) { // banana clumps and hibiscus bushes inside the compound walls of one tile
  if (!yard.length || !yardKit) return; const K = yardKit, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  seed = tseed(t.k, 31); const NBn = Math.floor(yard.length * .45), NS = yard.length - NBn;
  const banL = new THREE.InstancedMesh(K.banG, K.banLM, Math.max(1, NBn)), banS = new THREE.InstancedMesh(K.banStem, K.banSM, Math.max(1, NBn)), shr = new THREE.InstancedMesh(K.shrubG, K.shrM, Math.max(1, NS));
  banL.count = banS.count = NBn; shr.count = NS;
  yard.forEach(([x, z], k) => { const s2 = .75 + rnd() * .5; q.setFromEuler(e.set(0, rnd() * 6, 0));
    if (k < NBn) { banL.setMatrixAt(k, m.compose(v.set(x, 0, z), q, sc.set(s2, s2, s2))); banS.setMatrixAt(k, m); if (first) addObs(x, z, .2, 'S'); }
    else { shr.setMatrixAt(k - NBn, m.compose(v.set(x, 0, z), q, sc.set(s2 * 1.2, s2, s2 * 1.2))); if (first) addObs(x, z, .55 * s2, 'S'); } });
  banL.castShadow = shr.castShadow = true; if (NBn) out.push(banL, banS); if (NS) out.push(shr);
}
function segD(x, z, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz; const f = L ? clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L, 0, 1) : 0; return Math.hypot(x - a[0] - dx * f, z - a[1] - dz * f); }

// ---------- route & bus stops ----------
function project(x, z) {
  let best = 1e9, bs = 0, bi = 0;
  for (let i = 0; i < route.length - 1; i++) { const a = route[i], b = route[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz; const f = L ? clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L, 0, 1) : 0; const d = Math.hypot(x - a[0] - dx * f, z - a[1] - dz * f); if (d < best) { best = d; bs = rcum[i] + Math.sqrt(L) * f; bi = i; } }
  return { s: bs, d: best, i: bi };
}
// the return trip (towards East Fort) follows the other carriageway of MG Road; routeS[i] pairs with northbound distance i*8 m
let routeS = [];
const sOfS = (i) => Math.min(i * 8, RLEN);
function alongD(s, d) {
  if (d > 0) return along(route, rcum, s);
  const n = routeS.length, f = clamp(s, 0, RLEN), i = Math.min(n - 2, Math.floor(f / 8)), a = routeS[i], b = routeS[i + 1], seg = sOfS(i + 1) - sOfS(i) || 1, t = clamp((f - sOfS(i)) / seg, 0, 1);
  const k0 = routeS[Math.max(0, i - 1)], k1 = routeS[Math.min(n - 1, i + 2)]; let tx = k1[0] - k0[0], tz = k1[1] - k0[1]; const L = Math.hypot(tx, tz) || 1;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, tx / L, tz / L];
}
function projectD(x, z, d) {
  if (d > 0) return project(x, z);
  let best = 1e9, bs = 0;
  for (let i = 0; i < routeS.length - 1; i++) { const a = routeS[i], b = routeS[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz; const f = L ? clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L, 0, 1) : 0; const dd = Math.hypot(x - a[0] - dx * f, z - a[1] - dz * f); if (dd < best) { best = dd; bs = sOfS(i) + (sOfS(i + 1) - sOfS(i)) * f; } }
  return { s: bs, d: best };
}
const ML = { 'East Fort': 'കിഴക്കേകോട്ട', 'Overbridge': 'ഓവർബ്രിഡ്ജ്', 'Ayurveda College': 'ആയുർവേദ കോളേജ്', 'Statue': 'സ്റ്റാച്യു', 'Spencer Junction': 'സ്പെൻസർ ജംഗ്ഷൻ', 'VJT Hall': 'വി.ജെ.ടി ഹാൾ', 'Palayam': 'പാളയം' };
function buildStops() {
  const shelter = [box(6, .18, 2.6, 0, 3, -.3, 0x2e6f9e), box(.15, 3, .15, -2.8, 1.5, .8, 0x777777), box(.15, 3, .15, 2.8, 1.5, .8, 0x777777), box(6, 2.4, .1, 0, 1.6, -1.5, 0xcfd9df), box(4.5, .1, .5, 0, .55, -1.1, 0x8a6a45), box(.12, .55, .12, -2, .28, -1.1, 0x555555), box(.12, .55, .12, 2, .28, -1.1, 0x555555)];
  const shG = mergeGeometries(shelter.map(g => { g.deleteAttribute('uv'); return g; }));
  for (const [name, x, z] of D.stops) {
    const pr = project(x, z);
    for (const dir of [1, -1]) { // Kerala drives on the left: a shelter on the left kerb for each direction
      const [rx, rz, tx0, tz0] = alongD(pr.s, dir), tx = tx0 * dir, tz = tz0 * dir, lx = tz, lz = -tx;
      // the whole shelter (6.4 × 2.6 m) plus the waiting area in front of it must be off every carriageway and out of buildings
      const bad = (cx, cz) => { let n = 0; for (let ax = -3.2; ax <= 3.21; ax += 1.6) for (let az = -1.6; az <= 2.41; az += 1) {
        const x = cx + tx * ax - lx * az, z = cz + tz * ax - lz * az; if (onRoad(x, z, .35, false)) n += 3; else if (az < 1.1 && inBuilding(x, z)) n++; } return n; };
      let best = null;
      for (const sh of [0, 4, -4, 8, -8, 12, -12, 18, -18, 24, -24]) {
        const [qx, qz, qtx, qtz] = alongD(clamp(pr.s + sh * dir, 0, RLEN), dir), qlx = qtz * dir, qlz = -qtx * dir;
        for (let off = 3; off < 30; off += .5) { const cx = qx + qlx * off, cz = qz + qlz * off, n = bad(cx, cz);
          if (!best || n < best.n) best = { n, cx, cz }; if (n === 0) break; }
        if (best.n === 0) break;
      }
      let sx = best.cx, sz = best.cz;
      const h = Math.atan2(-lx, -lz);
      const g = new THREE.Group(); g.position.set(sx, 0, sz); g.rotation.y = h;
      const sm = new THREE.Mesh(shG, vcMat); sm.castShadow = true; g.add(sm);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), new THREE.MeshBasicMaterial({ map: textTex([[ML[name] || name, 46, 46], [name.toUpperCase() + (dir > 0 ? ' · TO PALAYAM' : ' · TO EAST FORT'), 26, 98]], 512, 128, '#0d5c3c', '#fff') }));
      sign.position.set(0, 3.65, .2); g.add(sign);
      const back = sign.clone(); back.rotation.y = Math.PI; back.position.z = .18; g.add(back);
      root.add(g);
      for (const k of [-2.8, 0, 2.8]) addObs(sx + tx * k - lx * .8, sz + tz * k - lz * .8, .9, 'M');
      stops.push({ name, bad: best.n, key: name + "|" + dir, dir, ml: ML[name] || name, s: pr.s, x: sx, z: sz, h, tx, tz, wait: [], timer: 0 });
    }
  }
  stops.sort((a, b) => a.s - b.s);
  const pm = new THREE.MeshBasicMaterial({ color: 0xffc400, fog: false }); stopPin = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.4, 16), pm); cone.rotation.x = Math.PI; cone.position.y = 1.2; stopPin.add(cone);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, .22, 8, 24), pm); ring.rotation.x = Math.PI / 2; ring.position.y = -4.6; stopPin.add(ring);
  stopPin = null; // no floating markers in the world: the minimap shows the next stop
}
let stopPin = null, nextStopRef = null;
// ---------- speed humps on inner roads and lanes (yellow and black), felt by the bus and slowed for by traffic ----------
const HUMPS = [], humpHash = new Map(), HC = 20;
function buildHumps() {
  const segG = new Map(), SG = 30; // a grid of road pieces, to keep humps away from junctions
  roadsP.forEach((r, ri) => { for (let i = 0; i < r.p.length - 1; i++) { const a = r.p[i], b = r.p[i + 1];
    for (let gx = Math.floor((Math.min(a[0], b[0]) - 12) / SG); gx <= Math.floor((Math.max(a[0], b[0]) + 12) / SG); gx++) for (let gz = Math.floor((Math.min(a[1], b[1]) - 12) / SG); gz <= Math.floor((Math.max(a[1], b[1]) + 12) / SG); gz++) { const k = gx + ',' + gz; (segG.get(k) || segG.set(k, []).get(k)).push([ri, a, b]); } } });
  const otherNear = (x, z, ri) => { for (const [rj, a, b] of segG.get(Math.floor(x / SG) + ',' + Math.floor(z / SG)) || []) { if (rj === ri) continue; const r = roadsP[rj], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0, 1); if (Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < r.w / 2 + 11) return true; } return false; };
  const gb = new GB(), Y = C(0xf2c200), K = C(0x1d1d1d);
  roadsP.forEach((r, ri) => { if (r.br || r.cls < 2) return; const L = r.c[r.c.length - 1]; if (L < 50) return; seed = tseed(ri, 4242, 7);
    for (let s = 20 + rnd() * 30; s < L - 20; s += 75 + rnd() * 70) { const [x, z, tx, tz] = along(r.p, r.c, s);
      if (otherNear(x, z, ri) || elevAt(x, z) > .02 || onDeckRoad(x, z, 3)) continue;
      const [, , tx2, tz2] = along(r.p, r.c, s + 4), [, , tx3, tz3] = along(r.p, r.c, s - 4); if (tx2 * tx3 + tz2 * tz3 < .97) continue; // only on a straight piece
      const hw = r.w / 2 + .1, H = { x, z, tx, tz, hw, len: .85 }; HUMPS.push(H);
      const k = Math.floor(x / HC) + ',' + Math.floor(z / HC); (humpHash.get(k) || humpHash.set(k, []).get(k)).push(H);
      const y0 = (r.cls === 3 ? .08 : .1) + .005, prof = [[-.85, 0], [-.45, .07], [0, .1], [.45, .07], [.85, 0]], n = Math.max(2, Math.round(hw * 2 / .55));
      const P = (u, v, y) => [x + tx * u - tz * v, y0 + y, z + tz * u + tx * v];
      for (let i = 0; i < n; i++) { const v0 = -hw + i * 2 * hw / n, v1 = v0 + 2 * hw / n, col = i % 2 ? K : Y;
        for (let j = 0; j < prof.length - 1; j++) { const [u0, h0] = prof[j], [u1, h1] = prof[j + 1]; gb.quad(P(u0, v0, h0), P(u0, v1, h0), P(u1, v1, h1), P(u1, v0, h1), col, 0, 0, 0, 0, true); } }
      for (const sd of [-1, 1]) for (let j = 0; j < prof.length - 1; j++) { const [u0, h0] = prof[j], [u1, h1] = prof[j + 1], v = sd * hw; gb.tri(P(u0, v, 0), P(u1, v, 0), P(u1, v, h1), Y); gb.tri(P(u0, v, 0), P(u1, v, h1), P(u0, v, h0), Y); } } });
  if (gb.p.length) keepAdded(() => { const m = new THREE.Mesh(gb.geo(), vcDS); m.receiveShadow = true; root.add(m); }); }
function humpAt(x, z) { // the hump height under a point (0 off any hump)
  const L = humpHash.get(Math.floor(x / HC) + ',' + Math.floor(z / HC)); if (!L) return 0; let h = 0;
  for (const H of L) { const u = (x - H.x) * H.tx + (z - H.z) * H.tz, v = -(x - H.x) * H.tz + (z - H.z) * H.tx; if (Math.abs(u) < H.len && Math.abs(v) < H.hw + .3) h = Math.max(h, .1 * (.5 + .5 * Math.cos(Math.PI * u / H.len))); }
  return h; }
function humpAhead(x, z, hx, hz, dist) { // distance to the nearest hump ahead within dist (null if none)
  let best = null; for (let gx = Math.floor((x - dist) / HC); gx <= Math.floor((x + dist) / HC); gx++) for (let gz = Math.floor((z - dist) / HC); gz <= Math.floor((z + dist) / HC); gz++) for (const H of humpHash.get(gx + ',' + gz) || []) {
    const dx = H.x - x, dz = H.z - z, a = dx * hx + dz * hz; if (a < -1 || a > dist) continue; if (Math.abs(-dx * hz + dz * hx) > H.hw + 1.5) continue; if (best === null || a < best) best = a; }
  return best; }
// ---------- names from OpenStreetMap: boards on public buildings, street and junction name boards ----------
// the bicycle model shared by all traffic: rear axle (bx,bz), heading rh, steer angle sa; cx,cz,th is where the vehicle should be on its lane
// how heavy a road user is (tonnes): a crash is shared by weight
const massOf = o => ({ decker: 12, trailer: 11, elelorry: 11, shuttle: 2.4, jeep: 1.5, amby: 1.3, fishvan: 1.6, cart: .6, bus: 12, lorry: 10, tanker: 11, mini: 1.6, schoolvan: 1.8, van: 1.8, car: 1.2, auto: .45, scooter: .2, bicycle: .1, cow: .5, elephant: 4.5, gaur: 1, sambar: .25, chital: .08, boar: .1 })[o.t] ?? (o.heavy ? 9 : 1.4);
function dentOn(o, Q, cx, cz, hurt) { // a dent where it was hit
  if (!o.mesh || (o.dents ||= []).length >= 4) return; const c = Math.cos(Q.h), s = Math.sin(Q.h), dx = cx - Q.x, dz = cz - Q.z, lx = dx * c - dz * s, lz = dx * s + dz * c, L = (o.len || 4.2) / 2, hw = o.hw || .9, sz = clamp(.35 + hurt * .05, .35, 1.1);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz * .75), dentMat);
  if (Math.abs(lz) > L - .5) m.position.set(clamp(lx, -hw + .2, hw - .2), .65, Math.sign(lz) * (L + .03)), m.rotation.y = lz < 0 ? Math.PI : 0;
  else m.position.set(Math.sign(lx || 1) * (hw + .03), .7, clamp(lz, -L + .3, L - .3)), m.rotation.y = Math.sign(lx || 1) * Math.PI / 2;
  o.mesh.add(m); o.dents.push(m); }
function driveBicycle(v, cx, cz, th, ahead, dt) {
  if (v.kn) { // knocked by a crash: it slides and spins on its tyres until friction stops it, then the driver carries on
    const k = v.kn, wb = v.wb || 2.5; k.t -= dt; const px = v.rx ?? cx, pz = v.rz ?? cz, nx = px + k.vx * dt, nz = pz + k.vz * dt;
    if (inBuilding(nx, nz)) { k.vx = k.vz = 0; k.w *= .5; } else { v.rx = nx; v.rz = nz; }
    v.rh = (v.rh ?? th) + k.w * dt; const f = Math.pow(.1, dt); k.vx *= f; k.vz *= f; k.w *= Math.pow(.08, dt);
    v.bx = v.rx - Math.sin(v.rh) * wb / 2; v.bz = v.rz - Math.cos(v.rh) * wb / 2; v.sa = 0; v.vd = 0; v.speed = 0;
    if (k.t <= 0 && Math.hypot(k.vx, k.vz) < .4 && Math.abs(k.w) < .2) v.kn = null; return; }
  if (v.local && v.hitT > 0) { v.hitT -= dt; v.speed = 0; } // a shaken driver waits a moment
  const wb = v.wb, lock = v.t === 'bus' || v.heavy ? .6 : v.t === 'scooter' ? .75 : .65;
  if (v.bx === undefined || Math.hypot(cx - (v.rx ?? 1e9), cz - (v.rz ?? 1e9)) > 12) { v.rh = th; v.bx = cx - Math.sin(th) * wb / 2; v.bz = cz - Math.cos(th) * wb / 2; v.sa = 0; }
  const look = clamp(1.5 + v.speed * .55, 2, 9), hx0 = Math.sin(v.rh), hz0 = Math.cos(v.rh); let Tx, Tz;
  for (let ds = wb / 2 + look; ds < wb / 2 + look + 16; ds += 1) { [Tx, Tz] = ahead(ds); if ((Tx - v.bx) * hx0 + (Tz - v.bz) * hz0 > wb * .6 + look * .6) break; } // aim only at lane ahead of the bonnet, never back round a corner
  const dx = Tx - v.bx, dz = Tz - v.bz, Ld = Math.max(1, Math.hypot(dx, dz)), al = wrapA(Math.atan2(dx, dz) - v.rh);
  const want = clamp(Math.atan2(2 * wb * Math.sin(al), Ld), -lock, lock);
  v.sa = (v.sa || 0) + clamp(want - (v.sa || 0), -1.8 * dt, 1.8 * dt); // a driver turns the wheel at a human speed
  const fx = Math.sin(v.rh), fz = Math.cos(v.rh), mx = v.bx + fx * wb / 2, mz = v.bz + fz * wb / 2;
  const lag = (cx - mx) * fx + (cz - mz) * fz; // how far the body is behind (or ahead of) where it should be along the lane
  const vd = v.hold ? 0 : Math.max(0, v.speed + clamp(lag * 1.2, -v.speed * .6 - .2, 2)); // never backwards: a vehicle ahead of its slot just slows
  v.rh += vd / wb * Math.tan(v.sa) * dt; v.bx += Math.sin(v.rh) * vd * dt; v.bz += Math.cos(v.rh) * vd * dt;
  v.rx = v.bx + Math.sin(v.rh) * wb / 2; v.rz = v.bz + Math.cos(v.rh) * wb / 2; v.vd = vd; }
const locals = []; let localEnds = null; // scooters, autos, cars and goods carriers on the inner roads and lanes around the bus
function buildLocals() {
  localEnds = new Map(); const key = (q) => Math.round(q[0] / 2) + ',' + Math.round(q[1] / 2);
  roadsP.forEach((r, ri) => { if (r.br || r.cls < 2) return; for (const [q, at] of [[r.p[0], 0], [r.p[r.p.length - 1], 1]]) { const k = key(q); (localEnds.get(k) || localEnds.set(k, []).get(k)).push({ ri, at }); } });
  localEnds.key = key;
  const kinds = ['scooter', 'scooter', 'scooter', 'scooter', 'scooter', 'scooter', 'auto', 'auto', 'auto', 'auto', 'car', 'car', 'car', 'mini', 'scooter', 'auto'];
  for (const t of kinds) { let mesh, len, hw, vmax;
    if (t === 'car') { const ty = pick(['hatch', 'hatch', 'sedan']); mesh = makeCar(pick([0xffffff, 0xd9d9d9, 0x9aa3ab, 0xb3121b, 0x1f4fa0, 0x8b8b8b]), ty); len = ty === 'hatch' ? 3.9 : 4.5; hw = .9; vmax = 6.5; }
    else if (t === 'auto') { mesh = makeAuto(); len = 2.6; hw = .7; vmax = 6; }
    else if (t === 'mini') { mesh = makeHeavy('mini', Math.floor(rnd() * 8)); len = 3.9; hw = .78; vmax = 5.5; }
    else { mesh = makeScooter(pick([0xe8e2d6, 0x2b2b2b, 0x1f4fa0, 0xb3121b, 0x7a7a7a])); len = 1.8; hw = .4; vmax = 7.5; }
    const v = { t, mesh, len, hw, vmax: vmax * (.85 + rnd() * .3), speed: 0, x: 0, z: 0, h: 0, ri: -1, s: 0, dir: 1, local: true };
    mesh.visible = false; root.add(mesh); locals.push(v); } }
function placeLocal(v) { // put it on an inner road near the bus but out of sight
  const cand = []; const fx = bus.x, fz = bus.z;
  roadsP.forEach((r, ri) => { if (r.br || r.cls < 2) return; const L = r.c[r.c.length - 1]; if (L < 35) return; const m = r.p[r.p.length >> 1]; const d = Math.hypot(m[0] - fx, m[1] - fz); if (d > 70 && d < 330) cand.push(ri); });
  for (let tr = 0; tr < 25 && cand.length; tr++) { const ri = pick(cand), r = roadsP[ri], L = r.c[r.c.length - 1]; v.ri = ri; v.dir = rnd() < .5 ? 1 : -1; v.s = 6 + rnd() * (L - 12); poseLocal(v, 0);
    if (farFromView(v.x, v.z) && !inBuilding(v.x, v.z) && elevAt(v.x, v.z) < .05 && !locals.some(o => o !== v && o.ri >= 0 && Math.hypot(o.x - v.x, o.z - v.z) < 12)) { v.h = v.th; v.speed = 0; v.mesh.visible = true; v.wait = 0; v.bx = undefined; v.parkedEnd = false; return true; } }
  v.ri = -1; v.mesh.visible = false; return false; }
function poseLocal(v, dt) {
  const r = roadsP[v.ri], L = r.c[r.c.length - 1], u = v.dir > 0 ? v.s : L - v.s; let [x, z, tx, tz] = along(r.p, r.c, clamp(u, 0, L)); if (v.dir < 0) { tx = -tx; tz = -tz; }
  const off = Math.max(.3, Math.min(r.w / 2 - v.hw - .25, r.w * .22 + (v.t === 'scooter' ? .35 : 0))) + (v.pull || 0); v.x = x + tz * off; v.z = z - tx * off; v.th = Math.atan2(tx, tz); }
function updateLocals(dt) {
  if (!localEnds) return;
  for (const v of locals) {
    if (v.ri < 0 || Math.hypot(v.x - bus.x, v.z - bus.z) > 380) { if ((v.retry = (v.retry || 0) - dt) <= 0) { v.retry = 1 + rnd(); placeLocal(v); } continue; }
    const r = roadsP[v.ri], L = r.c[r.c.length - 1], hx = Math.sin(v.h), hz = Math.cos(v.h);
    let target = v.vmax; const hd = humpAhead(v.x, v.z, hx, hz, 22); if (hd !== null) target = Math.min(target, 1.8 + Math.max(0, hd - 3) * .35); // slow for the hump
    if (humpAt(v.x, v.z) > 0) target = Math.min(target, 2);
    // the bus or another vehicle ahead: stop; the bus coming the other way on a narrow lane: pull in to the left and wait
    let gap = 99; const me = { x: v.x, z: v.z, h: v.h, len: v.len, hw: v.hw };
    for (const o of [{ x: bus.x, z: bus.z, h: bus.h, len: VP.len + .1, hw: VP.hw + .05, isBus: true }].concat(locals.filter(q => q !== v && q.ri >= 0), leftVehs)) { const dx = o.x - v.x, dz = o.z - v.z, a = dx * hx + dz * hz, lat = Math.abs(-dx * hz + dz * hx);
      if (a > 0 && a < 30 && lat < (o.hw || 1) + v.hw + .6) gap = Math.min(gap, a - (o.len || 4) / 2 - v.len / 2);
      if (o.isBus && a > 0 && a < 40 && lat < 4) { const oncoming = Math.cos(o.h - v.h) < -.5; v.pullT = oncoming && r.w < 7.5 ? 1 : 0; } }
    if (gap < 99) target = Math.min(target, Math.max(0, (gap - 2.2) * .9));
    if (v.jack) target = 0; // someone is getting in
    if (v.pullT) target = Math.min(target, Math.hypot(bus.x - v.x, bus.z - v.z) < 22 ? 0 : 2.5);
    v.pull = (v.pull || 0) + ((v.pullT ? .9 : 0) - (v.pull || 0)) * Math.min(1, dt * 1.5); v.pullT = 0;
    if (pedNear(v.x, v.z, v.h, 3.5)) target = 0;
    v.speed += clamp(target - v.speed, -7 * dt, 2.2 * dt); v.speed = Math.max(0, v.speed);
    if (v.speed < .2) { v.wait += dt; if (v.wait > 20 && farFromView(v.x, v.z)) { placeLocal(v); continue; } } else v.wait = 0;
    { const gap = v.rx === undefined ? 0 : Math.hypot(v.x - v.rx, v.z - v.rz), ahd = v.rx === undefined ? 1 : (v.x - v.rx) * Math.sin(v.rh) + (v.z - v.rz) * Math.cos(v.rh); v.s += v.speed * dt * (ahd > 0 ? clamp(1 - (gap - 1) / 2, 0, 1) : 1.3); }
    if (v.s > L - 1) { // end of this road: carry on into another inner road that meets it, else turn round (or vanish if nobody is looking)
      const end = v.dir > 0 ? r.p[r.p.length - 1] : r.p[0], opts = (localEnds.get(localEnds.key(end)) || []).filter(o => o.ri !== v.ri && roadsP[o.ri].c[roadsP[o.ri].c.length - 1] > 15);
      const [, , etx, etz] = along(r.p, r.c, v.dir > 0 ? L : 0), hin = Math.atan2(etx * v.dir, etz * v.dir);
      const turnOf = (o) => { const q = roadsP[o.ri], [, , tx, tz] = along(q.p, q.c, o.at === 0 ? 0 : q.c[q.c.length - 1]); return Math.abs(wrapA(Math.atan2(tx * (o.at === 0 ? 1 : -1), tz * (o.at === 0 ? 1 : -1)) - hin)); };
      const ok = opts.filter(o => turnOf(o) < 2.1); // no hairpins: real vehicles can't turn that sharp at a lane corner
      if (ok.length) { const o = pick(ok); v.ri = o.ri; v.dir = o.at === 0 ? 1 : -1; v.s = 0; }
      else if (farFromView(v.x, v.z)) { placeLocal(v); continue; }
      else { v.s = L - 1; v.speed = 0; v.wait = Math.max(v.wait, 0); v.parkedEnd = true; } } // a car waits at the dead end until nobody is looking
    if (v.parkedEnd) { v.speed = 0; if (farFromView(v.x, v.z)) { v.parkedEnd = false; placeLocal(v); } continue; }
    poseLocal(v, dt); v.wb ||= v.t === 'scooter' ? 1.2 : v.t === 'auto' ? 1.9 : 2.5;
    const rr = roadsP[v.ri], ahead = (ds) => { const LL = rr.c[rr.c.length - 1], ss = clamp(v.s + ds, 0, LL), u = v.dir > 0 ? ss : LL - ss; let [x, z, tx, tz] = along(rr.p, rr.c, u); if (v.dir < 0) { tx = -tx; tz = -tz; } const off = Math.max(.3, Math.min(rr.w / 2 - v.hw - .25, rr.w * .22 + (v.t === 'scooter' ? .35 : 0))) + (v.pull || 0); return [x + tz * off, z - tx * off]; };
    driveBicycle(v, v.x, v.z, v.th, ahead, dt); v.h = v.rh;
    const hh = humpAt(v.rx, v.rz); v.mesh.position.set(v.rx, elevAt(v.rx, v.rz) + hh, v.rz); v.mesh.rotation.y = v.rh;
    animVeh(v, v.mesh, v.vd, v.rh, dt, v.t === 'mini' ? 'car' : v.t); } }
const SIGNS = []; let signT = 0;
function outwardEdge(p) { // the wall that faces the nearest road (nearest road point straight out from its middle)
  let best = null; for (let i = 0; i < p.length; i++) { const a = p[i], c = p[(i + 1) % p.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 4) continue;
    let nx = -(c[1] - a[1]) / L, nz = (c[0] - a[0]) / L; const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2; if (pip(mx + nx * .4, mz + nz * .4, p)) { nx = -nx; nz = -nz; }
    let dd = 40; for (const d of [2, 4, 6, 9, 13, 18, 25, 35]) if (onRoad(mx + nx * d, mz + nz * d, 0, false)) { dd = d; break; }
    const sc = dd - Math.min(L, 30) * .05; if (!best || sc < best.sc) best = { sc, a, c, L, nx, nz, mx, mz }; }
  return best; }
function pubBoard(rec, H, kind) {
  const e = outwardEdge(rec.p); if (!e) return; const sub = rec.b[4] || 0, corr = (sub === 1 || sub === 2 || sub === 6) && e.L > 10 && H > 4.8; // a corridor runs along that wall: the board goes on its parapet
  const w = clamp(e.L * .7, 3, 9), y = corr ? 4.1 : Math.min(H - .9, 4.7), off = corr ? 1.63 : .14, h = corr ? Math.min(w / 4.6, .95) : w / 4.6;
  const bg = rec.b[4] === 3 ? '#0d4f8b' : kind === 1 ? '#7a1f12' : kind === 2 || kind === 3 ? '#21415e' : '#0d5c3c'; // hospitals blue, temples maroon, churches/mosques navy, the rest Kerala government green
  SIGNS.push({ x: e.mx + e.nx * off, y, z: e.mz + e.nz * off, ry: Math.atan2(e.nx, e.nz), w, h, en: rec.b[5], ml: rec.b[6] || '', bg, pole: false }); }
function buildStreetSigns() {
  const near = (x, z, name, r) => SIGNS.some(q => q.en === name && Math.hypot(q.x - x, q.z - z) < r);
  roadsP.forEach(r => { if (!r.name || r.br || r.cls > 2) return; const L = r.c[r.c.length - 1]; if (L < 30) return;
    const at = [12, L - 12]; for (let s = 230; s < L - 120; s += 230) at.push(s);
    for (const s of at) for (const side of [1, -1]) { const [x, z, tx, tz] = along(r.p, r.c, s), off = r.w / 2 + (r.cls < 2 ? 1.1 : .8), px = x - tz * off * side, pz = z + tx * off * side;
      if (near(px, pz, r.name, 90) || inBuilding(px, pz) || onCarriage(px, pz, .3) || onDeckRoad(px, pz, 1) || elevAt(px, pz) > .1) continue;
      SIGNS.push({ x: px, y: 2.35, z: pz, ry: Math.atan2(tx, tz), w: 2.6, h: .78, en: r.name, ml: r.ml, bg: '#1f4f9e', pole: true, two: true }); addObs(px, pz, .1); break; } });
  for (const [en, ml, x, z, kind] of D.places || []) { if (kind !== 1) continue; // named junctions: a big green board at a corner
    let spot = null; for (let rad = 7; rad <= 22 && !spot; rad += 3) for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, px = x + Math.cos(a) * rad, pz = z + Math.sin(a) * rad;
      if (!onCarriage(px, pz, .4) && !inBuilding(px, pz) && onRoad(px, pz, 2.5, false) && !onDeckRoad(px, pz, 1) && elevAt(px, pz) < .1) { spot = [px, pz, Math.atan2(x - px, z - pz)]; break; } }
    if (spot) { SIGNS.push({ x: spot[0], y: 3.1, z: spot[1], ry: spot[2], w: 3.8, h: 1.1, en, ml, bg: '#12663f', pole: true, two: true, tall: true }); addObs(spot[0], spot[1], .12); } }
  // every town, village, hamlet and locality of the map: a two-sided name board at the kerb of the nearest proper road, where the place is
  // landmarks and named public buildings (temples, churches, mosques, schools, colleges, hospitals, offices, stations) get a brown board too
  const PUB = /temple|kshetr|devi|church|mosque|masjid|juma|school|college|university|hospital|clinic|office|station|bhavan|library|museum|stadium|court|police|post|bank|hall|park|market|sabha|palace|fort|zoo|gallery|institute|centre|center/i;
  const extra = (D.labels || []).map(([en, x, z]) => [en, '', x, z, 4]);
  for (const b of D.buildings || []) if (b[5] && PUB.test(b[5])) { const f = b[3]; let sx = 0, sz = 0; for (let i = 0; i < f.length; i += 2) { sx += f[i]; sz += f[i + 1]; } extra.push([b[5], b[6] || '', sx / (f.length / 2), sz / (f.length / 2), 4]); }
  for (const [en, ml, x, z, kind] of [...(D.places || []), ...extra]) { if (kind === 1) continue;
    const nk = n => n.toLowerCase().replace(/[^a-z]/g, '').replace(/u$/, ''); // Nedumangad / Nedumangadu are one place
    if (SIGNS.some(q => nk(q.en) === nk(en) && Math.hypot(q.x - x, q.z - z) < (kind === 4 ? 250 : 1500))) continue;
    let best = null;
    for (const r of roadsP) { if (r.br || r.cls > 3 || r.w < 4) continue; const b = r.bb; if (b && (x < b[0] - 160 || x > b[2] + 160 || z < b[1] - 160 || z > b[3] + 160)) continue;
      for (let i = 0; i + 1 < r.p.length; i++) { const a = r.p[i], c = r.p[i + 1], dx = c[0] - a[0], dz = c[1] - a[1], L2 = dx * dx + dz * dz; if (L2 < 1) continue;
        const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L2, 0, 1), px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(px - x, pz - z) + r.cls * 25; // prefer the main road through the place
        if (d < (kind === 4 ? 90 : 160) + r.cls * 25 && (!best || d < best.d)) { const L = Math.sqrt(L2); best = { d, r, px, pz, tx: dx / L, tz: dz / L }; } } }
    if (!best) continue; const { r, tx, tz } = best; let spot = null;
    for (const along_ of [0, 8, -8, 16, -16, 26, -26]) for (const side of [1, -1]) { if (spot) break; const off = r.w / 2 + 1.1, px = best.px + tx * along_ - tz * off * side, pz = best.pz + tz * along_ + tx * off * side;
      if (!inBuilding(px, pz) && !onCarriage(px, pz, .4) && !onDeckRoad(px, pz, 1) && elevAt(px, pz) < .1 && !obsAt(px, pz, .6)) spot = [px, pz]; }
    if (!spot) continue; const big = kind === 3, lm = kind === 4;
    SIGNS.push({ x: spot[0], y: big ? 3.3 : lm ? 2.5 : 2.9, z: spot[1], ry: Math.atan2(tx, tz), w: big ? 4.4 : lm ? 3.0 : 3.2, h: big ? 1.3 : lm ? .8 : .95, en: en.length > 34 ? en.slice(0, 32) + '…' : en, ml, bg: big ? '#0b4a8f' : lm ? '#6b3a1e' : '#1d5fa8', pole: true, two: true, tall: true });
    addObs(spot[0] - tx * (big ? 2 : 1.4), spot[1] - tz * (big ? 2 : 1.4), .12); addObs(spot[0] + tx * (big ? 2 : 1.4), spot[1] + tz * (big ? 2 : 1.4), .12); } }
const signPoleGeo = new THREE.CylinderGeometry(.06, .06, 1, 8).translate(0, .5, 0), signPoleMat = new THREE.MeshLambertMaterial({ color: 0x6b6f73 });
function makeSign(q) {
  const ml = q.ml && q.ml !== q.en, tx = canvasTex(512, Math.round(512 * q.h / q.w), (c, w, h) => { c.fillStyle = q.bg; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 5; c.strokeRect(6, 6, w - 12, h - 12);
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; const fit = (t, px, y) => { let sz = px; c.font = `800 ${sz}px "Baloo Chettan 2", sans-serif`; while (c.measureText(t).width > w - 34 && sz > 14) { sz -= 2; c.font = `800 ${sz}px "Baloo Chettan 2", sans-serif`; } c.fillText(t, w / 2, y); };
    if (ml) { fit(q.ml, h * .36, h * .34); fit(q.en, h * .26, h * .72); } else fit(q.en, h * .42, h * .52); });
  const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ map: tx }), pl = new THREE.Mesh(new THREE.PlaneGeometry(q.w, q.h), mat); pl.position.y = q.y; g.add(pl);
  if (q.two) { const bk = pl.clone(); bk.rotation.y = Math.PI; g.add(bk); }
  if (q.pole) for (const sx of q.tall ? [-q.w / 2 + .2, q.w / 2 - .2] : [0]) { const pole = new THREE.Mesh(signPoleGeo, signPoleMat); pole.scale.y = q.y + q.h / 2; pole.position.x = sx; g.add(pole); }
  g.position.set(q.x, 0, q.z); g.rotation.y = q.ry; root.add(g); q.obj = g; q.tex = tx; q.mat = mat; }
function dropSign(q) { root.remove(q.obj); q.tex.dispose(); q.mat.dispose(); q.obj.children.forEach(m => { if (m.geometry !== signPoleGeo) m.geometry.dispose(); }); q.obj = null; }
function updateSigns(dt) { // only the boards around the bus and camera exist; their textures are made and freed as you move
  signT -= dt; if (signT > 0) return; signT = .4; const fx = camMode === 6 ? controls.target.x / S : bus.x, fz = camMode === 6 ? controls.target.z / S : bus.z; let made = 0;
  for (const q of SIGNS) { const d = Math.min(Math.hypot(q.x - bus.x, q.z - bus.z), Math.hypot(q.x - fx, q.z - fz));
    if (!q.obj && d < 240 && made < 4) { makeSign(q); made++; } else if (q.obj && d > 320) dropSign(q); } } // marks the next stop: a floating pin over its shelter and a dot on the minimap

// ---------- vehicles: physically based paint, glass, chrome, rubber, lights ----------
const matCache = {};
const envMats = [];
const std = (o) => { const m = new THREE.MeshStandardMaterial(o); envMats.push([m, o.envMapIntensity ?? 1]); return m; };
function paintMat(hex) { if (!matCache[hex]) { const m = new THREE.MeshPhysicalMaterial({ color: hex, roughness: .32, metalness: .3, clearcoat: 1, clearcoatRoughness: .08 }); envMats.push([m, 1]); matCache[hex] = m; } return matCache[hex]; }
const glassMat = (() => { const m = new THREE.MeshPhysicalMaterial({ color: 0x18222a, roughness: .12, metalness: .2 }); envMats.push([m, .85]); return m; })(); // tinted glass fronts: soft, not mirror-bright
const chromeMat = std({ color: 0xe8e8e8, roughness: .15, metalness: 1, envMapIntensity: 1.2 });
const trimMat = std({ vertexColors: true, roughness: .78, metalness: 0, envMapIntensity: .4 });
const headMat = std({ color: 0xfffbea, emissive: 0xfff0c8, emissiveIntensity: .3, roughness: .1, metalness: .2 });
const amberMat = std({ color: 0x8a5200, emissive: 0xff9a00, emissiveIntensity: .15, roughness: .3 });
const tailBase = new THREE.MeshStandardMaterial({ color: 0x4a0505, emissive: 0xff1010, emissiveIntensity: .3, roughness: .25 });
let tailIdle = .3;
const shadowTex = canvasTex(128, 128, (x) => { const g = x.createRadialGradient(64, 64, 6, 64, 64, 64); g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(.55, 'rgba(0,0,0,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); });
const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4 });
function blob(w, l) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), shadowMat); m.rotation.x = -Math.PI / 2; m.position.y = .22; m.renderOrder = 1; return m; }
// a side profile (z, y) extruded across the width with rounded edges
function prof(pts, width, bev = .04) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), { depth: width - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 4 });
  g.rotateY(-Math.PI / 2); g.translate((width - 2 * bev) / 2, 0, 0); return g;
}
const rbox = (w, h, d, x, y, z, c, r = .06) => part(new RoundedBoxGeometry(w, h, d, 2, r), x, y, z, c);
const kit = () => ({ paint: {}, glass: [], chrome: [], trim: [], head: [], tail: [], amber: [] });
const addP = (k, hex, g) => (k.paint[hex] ||= []).push(g);
function assemble(k, tail = tailBase.clone()) {
  const grp = new THREE.Group();
  const add = (list, mat, shadow = true) => { if (!list.length) return; const g = mergeGeometries(list.map(g => { if (g.attributes.uv) g.deleteAttribute('uv'); return g; })); const m = new THREE.Mesh(g, mat); m.castShadow = shadow; grp.add(m); };
  for (const hex in k.paint) add(k.paint[hex], paintMat(+hex));
  add(k.glass, glassMat); add(k.chrome, chromeMat); add(k.trim, trimMat); add(k.head, headMat, false); add(k.tail, tail, false); add(k.amber, amberMat, false);
  // the body sits on its own node so it can pitch, roll and bounce on the suspension while the wheels stay on the road
  const body = new THREE.Group(); while (grp.children.length) body.add(grp.children[0]); grp.add(body);
  const wheels = [];
  for (const w of k.wheels || []) {
    const steer = new THREE.Group(); steer.position.set(w.x, w.y, w.z); const spin = new THREE.Group(); steer.add(spin);
    const m = new THREE.Mesh(w.geo, wheelMat); m.castShadow = true; w.geo.computeBoundingBox(); const bb = w.geo.boundingBox, lw = new THREE.Mesh(lowWheel((bb.max.y - bb.min.y) / 2, bb.max.x - bb.min.x), wheelMat); lw.castShadow = true;
    const lod = new THREE.LOD(); lod.addLevel(m, 0); lod.addLevel(lw, 1.8); spin.add(lod); // full detail only within ~18 m
    grp.add(steer); wheels.push({ steer, spin, r: w.r, front: w.z > .1 });
  }
  grp.rotation.order = 'YXZ'; grp.userData.tail = tail; grp.userData.body = body; grp.userData.wheels = wheels; return grp;
}
// a wheel is its own little model (tyre with tread blocks, sidewall, rim, hub, spokes) so it can spin and steer
const wheelGeos = new Map(); // one wheel model per size, shared by every vehicle that uses it
function addWheel(k, x, y, z, r, w, both) {
  const key = [r, w, both ? 2 : Math.sign(x) || 1].join(); let geo = wheelGeos.get(key);
  if (geo) { (k.wheels ||= []).push({ x, y, z, r, geo }); return; }
  // each part is tagged rubber or metal through its uv, so one material (and one draw call) gives a soft matt tyre and a shiny rim
  const g = [], RUB = .25, MET = .75, tag = (q, u) => { const n = q.attributes.position.count, a = new Float32Array(n * 2); for (let i = 0; i < n; i++) { a[i * 2] = u; a[i * 2 + 1] = .5; } q.setAttribute('uv', new THREE.BufferAttribute(a, 2)); return q; };
  const R = (q) => g.push(tag(q, RUB)), Mt = (q) => g.push(tag(q, MET)), X = Math.PI / 2, sides = both ? [1, -1] : [Math.sign(x) || 1];
  if (r >= .45 && w <= .13) { // train and cart wheels: plain steel
    Mt(cyl(r, r, w, 0, 0, 0, 0x3a3a3a, 0, 0, X, 22)); Mt(cyl(r * .93, r * .93, w + .01, 0, 0, 0, 0x55585b, 0, 0, X, 22));
    for (const sd of sides) Mt(cyl(r * .2, r * .2, .05, sd * (w / 2 + .025), 0, 0, 0x2a2a2a, 0, 0, X, 8));
  } else {
    const h = w / 2, ri = r * (r >= .44 ? .6 : .66); // tyre: a rounded sidewall and tread with two grooves
    const pr = [[ri, -h * .96], [r * .84, -h], [r * .95, -h * .93], [r, -h * .72], [r, -h * .32], [r * .975, -h * .28], [r * .975, -h * .14], [r, -h * .1], [r, h * .1], [r * .975, h * .14], [r * .975, h * .28], [r, h * .32], [r, h * .72], [r * .95, h * .93], [r * .84, h], [ri, h * .96]];
    R(part(new THREE.LatheGeometry(pr.map(([a, b]) => new THREE.Vector2(a, b)), 20).rotateZ(-X), 0, 0, 0, 0x191919));
    for (let a = 0; a < 16; a++) { const an = a / 16 * Math.PI * 2, st = a % 2 ? 1 : -1; for (const sh of [-1, 1]) R(box(w * .3, .012, r * .11, sh * w * .5 * (sh === st ? .62 : .5), Math.cos(an) * (r - .004), Math.sin(an) * (r - .004), 0x0c0c0c, an)); } // shoulder tread blocks
    for (const sd of sides) {
      const fx = sd * h;
      Mt(part(new THREE.CylinderGeometry(ri, ri, w * .92, 20, 1, true), 0, 0, 0, 0x7d8185, 0, 0, X)); // rim barrel
      Mt(part(new THREE.TorusGeometry(ri * .99, r * .028, 5, 20), fx - sd * .008, 0, 0, 0xd9dcdf, 0, X, 0)); // polished lip
      Mt(cyl(ri * .95, ri * .95, .012, fx - sd * .07, 0, 0, 0x3c3f42, 0, 0, X, 24)); // dark inside of the wheel
      if (r >= .44) { // bus and lorry: a painted steel disc with vent holes and a ring of wheel nuts
        Mt(cyl(ri * .93, ri * .93, .014, fx - sd * .03, 0, 0, 0xb9bcbf, 0, 0, X, 24));
        for (let a = 0; a < 8; a++) { const an = a / 8 * Math.PI * 2; Mt(cyl(r * .07, r * .07, .02, fx - sd * .026, Math.cos(an) * ri * .66, Math.sin(an) * ri * .66, 0x1a1a1a, 0, 0, X, 10)); }
        Mt(cyl(r * .26, r * .28, .05, fx - sd * .01, 0, 0, 0x8e9296, 0, 0, X, 16)); Mt(cyl(r * .12, r * .12, .04, fx + sd * .018, 0, 0, 0x5a5d60, 0, 0, X, 12));
        for (let a = 0; a < 10; a++) { const an = a / 10 * Math.PI * 2; Mt(cyl(r * .025, r * .025, .035, fx + sd * .012, Math.cos(an) * r * .19, Math.sin(an) * r * .19, 0xe2e2e2, 0, 0, X, 6)); }
      } else { // cars, autos and scooters: five twin-spoke alloys over a brake disc
        Mt(cyl(ri * .74, ri * .74, .02, fx - sd * .09, 0, 0, 0x7a7671, 0, 0, X, 24)); Mt(cyl(ri * .42, ri * .42, .024, fx - sd * .09, 0, 0, 0x4a4846, 0, 0, X, 16)); // disc and its hat
        for (let a = 0; a < 5; a++) for (const o of [-.15, .15]) { const an = a / 5 * Math.PI * 2 + o; Mt(box(.024, ri * .74, r * .075, fx - sd * .02, Math.cos(an) * ri * .56, Math.sin(an) * ri * .56, 0xd3d6d9, an)); }
        Mt(cyl(r * .2, r * .22, .04, fx - sd * .01, 0, 0, 0xc9ccd0, 0, 0, X, 16)); Mt(cyl(r * .09, r * .09, .02, fx + sd * .014, 0, 0, 0x2a2b2e, 0, 0, X, 12)); // hub and centre cap
        for (let a = 0; a < 5; a++) { const an = (a + .5) / 5 * Math.PI * 2; Mt(cyl(r * .022, r * .022, .03, fx + sd * .008, Math.cos(an) * r * .14, Math.sin(an) * r * .14, 0xe6e6e6, 0, 0, X, 6)); } // wheel nuts
      }
    }
  }
  geo = mergeGeometries(g); wheelGeos.set(key, geo);
  (k.wheels ||= []).push({ x, y, z, r, geo });
}
const lowWheels = new Map();
function lowWheel(r, w) { // a cheap wheel (~100 triangles) for parked copies and vehicles seen from afar
  const key = r.toFixed(3) + ',' + w.toFixed(3); let g = lowWheels.get(key); if (g) return g;
  const tg = (q, u) => { const n = q.attributes.position.count, a = new Float32Array(n * 2); for (let i = 0; i < n; i++) { a[i * 2] = u; a[i * 2 + 1] = .5; } q.setAttribute('uv', new THREE.BufferAttribute(a, 2)); return q; };
  g = mergeGeometries([tg(cyl(r, r, w, 0, 0, 0, 0x191919, 0, 0, Math.PI / 2, 12), .25), tg(cyl(r * .62, r * .62, w + .02, 0, 0, 0, 0xb4b8bc, 0, 0, Math.PI / 2, 10), .75), tg(cyl(r * .2, r * .2, w + .04, 0, 0, 0, 0x55585c, 0, 0, Math.PI / 2, 6), .75)]);
  lowWheels.set(key, g); return g; }
const wheelPM = (() => { const t = new THREE.DataTexture(new Uint8Array([0, 232, 0, 255, 0, 58, 235, 255]), 2, 1); t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })(); // G = roughness, B = metalness: rubber | metal
const wheelMat = std({ vertexColors: true, roughness: 1, metalness: 1, roughnessMap: wheelPM, metalnessMap: wheelPM, envMapIntensity: 1 });
const CARS = {
  hatch: { W: 1.7, body: [[-1.92, .3], [1.9, .3], [1.97, .48], [1.92, .74], [1.05, .92], [-1.8, .98], [-1.95, .8]], glass: [[1.02, .9], [.2, 1.42], [-1.45, 1.45], [-1.82, .96]], roof: [[.22, 1.41], [-1.45, 1.44], [-1.48, 1.5], [.17, 1.47]], f: 1.97, r: -1.95, wz: 1.25, wr: .31, mz: .95, pb: [1.2, .45] },
  sedan: { W: 1.74, body: [[-2.2, .32], [2.1, .3], [2.17, .5], [2.12, .76], [1.25, .93], [-1.55, .98], [-2.12, .96], [-2.22, .72]], glass: [[1.22, .92], [.35, 1.4], [-.95, 1.42], [-1.57, .97]], roof: [[.37, 1.39], [-.95, 1.41], [-.99, 1.47], [.33, 1.45]], f: 2.17, r: -2.22, wz: 1.4, wr: .32, mz: 1.1, pb: [1.18, .45] },
  suv: { W: 1.82, body: [[-2.25, .42], [2.2, .42], [2.27, .62], [2.22, .98], [1.45, 1.12], [-2.18, 1.14], [-2.28, .9]], glass: [[1.42, 1.1], [.75, 1.62], [-2.05, 1.66], [-2.17, 1.12]], roof: [[.77, 1.61], [-2.05, 1.65], [-2.08, 1.72], [.73, 1.68]], f: 2.27, r: -2.28, wz: 1.45, wr: .38, mz: 1.25, pb: [1.38, .52] },
};
const carTplLite = {}, carTpl = {}, TPL_PAINT = 0x7f7f7e;
function cloneVeh(src) { // copy a vehicle model (sharing its geometry) with its own tail-light material and suspension nodes
  const ud = src.userData; src.userData = {}; const g = src.clone(true); src.userData = ud; const bi = src.children.indexOf(ud.body); const body = g.children[bi], tail = ud.tail.clone();
  body.traverse(o => { if (o.material === ud.tail) o.material = tail; });
  const wheels = ud.wheels.map(w => { const steer = g.children[src.children.indexOf(w.steer)]; return { steer, spin: steer.children[0], r: w.r, front: w.front }; });
  g.userData = { tail, body, wheels }; return g; }
function makeCar(col, type) {
  const T = carTpl[type] ||= makeCarModel(TPL_PAINT, type), g = cloneVeh(T), pm = paintMat(TPL_PAINT), pc = paintMat(col);
  g.traverse(o => { if (o.material === pm) o.material = pc; }); return g;
}
function makeCarModel(col, type, lite) { // lite: the plainer version for the many parked copies
  const P = CARS[type], W = P.W, k = kit();
  addP(k, col, part(prof(P.body, W, .06), 0, 0, 0, col));
  k.glass.push(part(prof(P.glass, W - .14, .03), 0, 0, 0, 0xffffff));
  addP(k, col, part(prof(P.roof, W - .1, .03), 0, 0, 0, col));
  addP(k, col, box(W - .12, P.pb[1], .1, 0, P.pb[0], -.3, col));
  k.trim.push(rbox(W + .03, .2, .2, 0, .42, P.f - .06, 0x1d1d1d, .05), rbox(W + .03, .2, .2, 0, .42, P.r + .06, 0x1d1d1d, .05), box(W * .46, .13, .04, 0, .66, P.f, 0x0e0e0e), box(W + .04, .1, P.f - P.r - 1.4, 0, .34, (P.f + P.r) / 2, 0x111111));
  for (const s of [1, -1]) {
    k.head.push(rbox(.36, .13, .08, s * (W / 2 - .3), .73, P.f - .03, 0, .03)); k.tail.push(rbox(.32, .14, .06, s * (W / 2 - .26), .8, P.r + .03, 0, .03)); k.amber.push(box(.08, .06, .05, s * (W / 2 - .04), .7, P.f - .1, 0));
    if (!lite) k.chrome.push(rbox(.4, .16, .05, s * (W / 2 - .3), .73, P.f - .06, 0, .03), part(new THREE.TorusGeometry(.042, .008, 6, 14), s * (W / 2 - .37), .73, P.f + .012, 0), part(new THREE.TorusGeometry(.042, .008, 6, 14), s * (W / 2 - .22), .73, P.f + .012, 0)); // lamp bezel and twin reflectors
    k.amber.push(box(.08, .1, .012, s * (W / 2 - .39), .8, P.r - .004, 0)); k.trim.push(box(.07, .1, .012, s * (W / 2 - .17), .8, P.r - .004, 0xf0f0f0)); // indicator and reversing lamp in the tail cluster
    const g0 = P.glass[0], g3 = P.glass[3], mz = (g0[0] + g3[0]) / 2, yb = Math.min(g0[1], g3[1]); if (lite) { addP(k, col, box(.14, .1, .18, s * (W / 2 + .07), P.pb[0] - .12, P.mz, col)); addWheel(k, s * (W / 2 - .1), P.wr, P.wz, P.wr, .22); addWheel(k, s * (W / 2 - .1), P.wr, -P.wz, P.wr, .22); continue; }
    k.chrome.push(box(.012, .02, g0[0] - g3[0], s * (W / 2 + .004), yb - .03, mz, 0)); // chrome belt line under the windows
    k.trim.push(box(.02, (P.glass[1][1] + P.glass[2][1]) / 2 - yb - .04, .09, s * (W / 2 - .064), ((P.glass[1][1] + P.glass[2][1]) / 2 + yb) / 2, mz, 0x111111)); // B pillar
    for (const zz of [g0[0] - .04, mz, g3[0] + .12]) k.trim.push(box(.01, yb - .46, .012, s * (W / 2 + .003), (yb + .4) / 2, zz, 0x161616)); // door shut lines
    k.chrome.push(box(.022, .03, .12, s * (W / 2 + .01), yb - .1, mz + .16, 0), box(.022, .03, .12, s * (W / 2 + .01), yb - .1, g3[0] + .34, 0)); // door handles
    for (const zz of [P.wz, -P.wz]) k.trim.push(part(new THREE.TorusGeometry(P.wr + .05, .035, 6, 18, Math.PI), s * (W / 2 - .005), P.wr, zz, 0x141414, 0, Math.PI / 2, 0)); // wheel arch lining
    addP(k, col, rbox(.16, .11, .2, s * (W / 2 + .07), P.pb[0] - .12, P.mz, col, .03));
    addWheel(k, s * (W / 2 - .1), P.wr, P.wz, P.wr, .22); addWheel(k, s * (W / 2 - .1), P.wr, -P.wz, P.wr, .22);
  }
  k.trim.push(box(.5, .12, .02, 0, .46, P.f + .05, 0xf2f2ee), box(.5, .12, .02, 0, .62, P.r - .05, 0xf2f2ee));
  if (!lite) k.chrome.push(box(W * .44, .014, .02, 0, .63, P.f + .022, 0), box(W * .44, .014, .02, 0, .69, P.f + .022, 0), cyl(.035, .035, .16, -(W / 2 - .4), .3, P.r + .02, 0, Math.PI / 2, 0, 0, 10)); // grille slats, exhaust
  const g0 = P.glass[0]; k.trim.push(box(.48, .012, .02, -.2, g0[1] + .03, g0[0] + .02, 0x0a0a0a, 0, .15), box(.44, .012, .02, .24, g0[1] + .03, g0[0] + .02, 0x0a0a0a, 0, .1)); // wipers
  const g = assemble(k); g.add(blob(W + .6, P.f - P.r + .8)); return g;
}
// ---------- curved panels shared by the auto and bus models ----------
const flipG = (g) => { if (g.index) g = g.toNonIndexed(); for (const nm of Object.keys(g.attributes)) { const at = g.attributes[nm], a = at.array, n = at.itemSize; for (let t = 0; t < at.count; t += 3) for (let j = 0; j < n; j++) { const i1 = (t + 1) * n + j, i2 = (t + 2) * n + j, v = a[i1]; a[i1] = a[i2]; a[i2] = v; } } const nr = g.attributes.normal.array; for (let i = 0; i < nr.length; i++) nr[i] = -nr[i]; return g; }; // seen from the other side
function archRoof(chord, rise, len, yTop, z, seg = 12) { // a gently curved roof along z: returns [outer, inner] geometries (inner faces down, for the lining)
  const R = (chord * chord / 4 + rise * rise) / (2 * rise), th = 2 * Math.asin(chord / 2 / R), mk = (r) => new THREE.CylinderGeometry(r, r, len, seg, 1, true, Math.PI - th / 2, th).rotateX(Math.PI / 2).translate(0, yTop - R, z);
  return [mk(R), flipG(mk(R - .012))]; }
function archCap(chord, rise, yEdge, bottom, depth, z) { // an end panel: flat bottom, straight sides, curved top following archRoof
  const R = (chord * chord / 4 + rise * rise) / (2 * rise), hw = chord / 2, a = Math.asin(hw / R), cy = yEdge + rise - R, sh = new THREE.Shape();
  sh.moveTo(-hw, bottom); sh.lineTo(hw, bottom); sh.lineTo(hw, yEdge); sh.absarc(0, cy, R, Math.PI / 2 - a, Math.PI / 2 + a, false); sh.closePath();
  return new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, z - depth / 2); }
function archPanel(zc, z0, z1, R, yc, y0, y1, x, d = .05) { // a body side panel with a round wheel arch cut out of it, in the plane x = const
  const sh = new THREE.Shape();
  if (z0 <= zc - R) { sh.moveTo(z0, y0); sh.lineTo(zc - R, y0); sh.lineTo(zc - R, yc); sh.absarc(zc, yc, R, Math.PI, 0, true); }
  else { const a = Math.acos((z0 - zc) / R); sh.moveTo(z0, yc + Math.sin(a) * R); sh.absarc(zc, yc, R, a, 0, true); }
  sh.lineTo(zc + R, y0); sh.lineTo(z1, y0); sh.lineTo(z1, y1); sh.lineTo(z0, y1); sh.closePath();
  return new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false, curveSegments: 14 }).rotateY(-Math.PI / 2).translate(x + (x > 0 ? d : 0), 0, 0); }
// the auto's shared body: rounded rear tub, mudguards, a curved canvas top with its back panel and little rear window, and the fittings every auto has
function autoShell(k, blk, yel) {
  addP(k, blk, part(prof([[-1.12, .3], [.75, .3], [.8, .82], [-.92, .95], [-1.14, .86], [-1.2, .6]], 1.36, .08), 0, 0, 0, blk)); // rear tub
  for (const s of [1, -1]) { addP(k, blk, part(new THREE.TorusGeometry(.34, .05, 6, 14, Math.PI), s * .66, .27, -.8, blk, 0, Math.PI / 2, 0)); k.trim.push(box(.06, .16, .5, s * .7, .33, -.36, 0x1a1a1a)); } // rear mudguards, footboard edges
  addP(k, blk, part(new THREE.TorusGeometry(.32, .04, 6, 12, Math.PI * .8), 0, .27, 1.05, blk, 0, Math.PI / 2, Math.PI * .1)); // front mudguard
  const [top, lin] = archRoof(1.5, .16, 2.32, 2.1, -.07); addP(k, yel, part(top, 0, 0, 0, yel)); k.trim.push(part(lin, 0, 0, 0, 0x1a1a1a)); // curved canvas top, dark lining inside
  addP(k, yel, part(archCap(1.44, .15, 1.95, .9, .06, -1.2), 0, 0, 0, yel)); addP(k, yel, part(archCap(1.44, .15, 1.95, 1.7, .04, 1.08), 0, 0, 0, yel)); k.glass.push(rbox(.52, .2, .03, 0, 1.52, -1.235, 0, .03)); // back panel with the little rear window
  for (const s of [1, -1]) { k.trim.push(cyl(.018, .018, 2.32, s * .745, 1.94, -.07, 0x111111, Math.PI / 2, 0, 0, 6)); k.chrome.push(cyl(.022, .022, .64, s * .68, 1.66, 1.0, 0), cyl(.022, .022, 1.16, s * .7, 1.41, -.15, 0), cyl(.014, .014, .7, s * .69, 1.2, -.55, 0, Math.PI / 2, 0, 0, 6)); } // canvas piping, roof stays, grab rails
  k.trim.push(box(.9, .05, .12, 0, 1.74, 1.12, 0x111111, .2)); // sun visor over the windscreen
  k.chrome.push(rbox(.5, .04, .05, 0, .5, 1.37, 0, .02), cyl(.03, .05, .09, .25, .92, 1.3, 0, Math.PI / 2, 0, 0, 10)); // nose guard, horn
  for (let i = 0; i < 4; i++) for (const s of [1, -1]) k.trim.push(box(.02, .03, .3, s * .69, .6 + i * .06, -.85, 0x0a0a0a)); // engine air vents
  k.chrome.push(cyl(.04, .04, .32, -.45, .3, -1.1, 0, Math.PI / 2, 0, 0, 10)); // silencer
  for (const s of [1, -1]) { k.amber.push(box(.06, .06, .04, s * .38, 1.0, 1.33, 0)); k.chrome.push(cyl(.01, .01, .3, s * .5, 1.55, 1.15, 0, 0, 0, s * .8), box(.1, .07, .02, s * .62, 1.66, 1.17, 0)); k.tail.push(cyl(.06, .06, .03, s * .52, .72, -1.19, 0, Math.PI / 2, 0, 0, 12)); } // indicators, mirrors, round tail lamps
}
const autoTpl = {};
// ---------- goods lorries, water tankers, mini goods trucks and school vans (one model per variant, shared by copies) ----------
const heavyTpl = {};
function lorryCab(k, W, col, zf) { // a flat-nosed truck cab: painted front with a coloured top band, big windscreen, black bumper and grille
  addP(k, col, rbox(W, 1.55, 1.9, 0, 1.78, zf - .95, col, .1));
  k.glass.push(box(W - .26, .66, .04, 0, 2.18, zf + .01, 0), box(.03, .52, .8, W / 2 + .005, 2.15, zf - .7, 0), box(.03, .52, .8, -W / 2 - .005, 2.15, zf - .7, 0));
  k.trim.push(box(W + .02, .16, .05, 0, 2.62, zf + .02, 0xd6141e), box(W + .02, .1, .05, 0, 2.5, zf + .02, 0xf5c400), box(W + .14, .12, .55, 0, 2.6, zf - .25, 0x1d1d1d)); // painted band and sun visor
  k.trim.push(box(W + .08, .32, .2, 0, .66, zf + .04, 0x1a1a1a), box(1.1, .42, .04, 0, 1.2, zf + .03, 0x2a2a2a), box(W - .1, .16, .04, 0, .95, zf + .03, 0xe8e8e8));
  for (const s of [1, -1]) { k.head.push(rbox(.3, .2, .06, s * (W / 2 - .3), 1.02, zf + .04, 0, .04)); k.amber.push(box(.12, .1, .05, s * (W / 2 - .06), 1.02, zf + .03, 0)); k.chrome.push(box(.05, .32, .2, s * (W / 2 + .16), 2.05, zf - .2, 0)); } } // mirrors
function makeHeavy(kind, variant) {
  const key = kind + variant; if (!heavyTpl[key]) {
    const k = kit(); let g;
    if (kind === 'lorry' || kind === 'tanker') {
      const W = 2.3, cab = [0xf0a000, 0x1f4fa0, 0xc8102e, 0x2b6b4f, 0xe8e2d0][variant % 5]; lorryCab(k, W, cab, 3.8);
      k.trim.push(box(1.1, .26, 7.2, 0, .78, -.2, 0x1a1a1a));
      if (kind === 'lorry') { const wood = [0x7a4b2a, 0x1f4fa0, 0x8a5a2a, 0x3a5f8a][variant % 4], tarp = variant % 3 === 0 ? null : [0x2f6fa8, 0x3d5a2a, 0xb5651d][variant % 3];
        k.trim.push(box(W, .14, 5.3, 0, 1.06, -1.0, 0x5a3a22)); for (const s of [1, -1]) addP(k, wood, box(.08, 1.25, 5.3, s * (W / 2 - .04), 1.76, -1.0, wood));
        addP(k, wood, box(W, 1.7, .08, 0, 1.92, 1.66, wood)); addP(k, wood, box(W, 1.25, .08, 0, 1.76, -3.62, wood));
        for (let z = -3.2; z < 1.6; z += 1.1) for (const s of [1, -1]) k.trim.push(box(.1, 1.27, .08, s * (W / 2 - .02), 1.76, z, 0x2a2a2a)); // side stakes
        if (tarp) k.trim.push(rbox(W - .02, .55, 5.2, 0, 2.62, -1.0, tarp, .22)); }
      else { const tc = [0xeef1f3, 0xd8dde2, 0x9fb7cc][variant % 3]; addP(k, tc, cyl(1.0, 1.0, 5.1, 0, 2.05, -1.05, tc, Math.PI / 2, 0, 0, 20));
        for (const z of [-3.2, -1.05, 1.1]) k.trim.push(cyl(1.03, 1.03, .22, 0, 2.05, z, 0x1f4f9e, Math.PI / 2, 0, 0, 20));
        k.trim.push(box(.5, .14, .5, 0, 3.1, -1.05, 0x6b6f73), box(W - .3, .3, 5.0, 0, 1.12, -1.05, 0x2a2a2a)); }
      for (const s of [1, -1]) { k.tail.push(rbox(.22, .16, .05, s * .95, .9, -3.68, 0, .03)); addWheel(k, s * (W / 2 - .2), .5, 2.7, .5, .32); addWheel(k, s * (W / 2 - .2), .5, -1.55, .5, .32, true); addWheel(k, s * (W / 2 - .2), .5, -2.75, .5, .32, true);
        k.trim.push(box(.04, .45, .5, s * (W / 2 - .2), .62, -3.35, 0x111111)); } // mud flaps
      g = assemble(k); g.add(blob(W + .6, 8));
      if (kind === 'tanker') for (const s of [1, -1]) sidePlate(g, 'DRINKING WATER', 2.6, .42, s * 1.02, 2.05, -1.05, '#1f4f9e', '#ffffff', s < 0);
    } else if (kind === 'mini') { // small goods carrier: compact cab, open load bed with low sides
      const W = 1.5, cab = [0xf2f2ee, 0xd6141e, 0x1f4fa0, 0xf0a000][variant % 4]; addP(k, cab, rbox(W, 1.2, 1.15, 0, 1.08, 1.35, cab, .1));
      k.glass.push(box(W - .2, .5, .04, 0, 1.35, 1.93, 0)); k.trim.push(box(W + .04, .22, .14, 0, .5, 1.95, 0x1a1a1a), box(W, .12, 3.0, 0, .56, -.2, 0x1a1a1a));
      k.trim.push(box(W, .1, 2.15, 0, .72, -.55, 0x6b6f73)); for (const s of [1, -1]) k.trim.push(box(.05, .42, 2.15, s * (W / 2 - .03), .98, -.55, 0x8d9195)); k.trim.push(box(W, .42, .05, 0, .98, -1.62, 0x8d9195), box(W, .55, .05, 0, 1.05, .52, 0x8d9195));
      if (variant % 2) k.trim.push(box(W - .2, .5, 1.5, 0, 1.45, -.6, [0x3d7a3a, 0xe0a030][variant % 2 ? 0 : 1])); // a load of vegetables or sacks
      for (const s of [1, -1]) { k.head.push(rbox(.2, .13, .05, s * (W / 2 - .2), .82, 1.95, 0, .03)); k.tail.push(rbox(.14, .12, .05, s * (W / 2 - .12), .75, -1.66, 0, .03)); addWheel(k, s * (W / 2 - .12), .3, 1.25, .3, .18); addWheel(k, s * (W / 2 - .12), .3, -.95, .3, .18); }
      g = assemble(k); g.add(blob(W + .5, 4.2));
    } else { // school van: yellow, window band, SCHOOL VAN boards on both sides and the back
      const W = 1.6, Y = 0xf5c400; addP(k, Y, rbox(W, 1.42, 3.9, 0, 1.08, 0, Y, .14)); k.glass.push(box(W + .01, .48, 2.6, 0, 1.4, -.25, 0), box(W - .2, .55, .04, 0, 1.38, 1.95, 0));
      k.trim.push(box(W + .03, .2, .16, 0, .48, 1.96, 0x1a1a1a), box(W + .03, .2, .16, 0, .48, -1.96, 0x1a1a1a), box(W + .02, .06, 3.92, 0, .92, 0, 0x7a2f2a));
      for (const s of [1, -1]) { k.head.push(rbox(.26, .14, .05, s * (W / 2 - .25), .78, 1.97, 0, .03)); k.tail.push(rbox(.14, .24, .05, s * (W / 2 - .1), .95, -1.97, 0, .03)); addWheel(k, s * (W / 2 - .1), .3, 1.25, .3, .2); addWheel(k, s * (W / 2 - .1), .3, -1.25, .3, .2); }
      g = assemble(k); g.add(blob(W + .5, 4.4));
      for (const s of [1, -1]) sidePlate(g, 'SCHOOL VAN', 1.7, .26, s * (W / 2 + .01), .72, -.2, '#f5c400', '#7a2f2a', s < 0);
      const bk = new THREE.Mesh(new THREE.PlaneGeometry(1.1, .26), new THREE.MeshBasicMaterial({ map: textTex([['SCHOOL VAN', 64, 82]], 512, 128, '#f5c400', '#7a2f2a') })); bk.position.set(0, 1.0, -1.97); bk.rotation.y = Math.PI; g.add(bk); }
    heavyTpl[key] = g; }
  return cloneVeh(heavyTpl[key]); }
function makeAuto() { const sk = pick([0x6b4a32, 0x8d5a3b, 0x4e3524]); return cloneVeh(autoTpl[sk] ||= makeAutoModel(sk)); }
function makeAutoModel(sk) {
  const k = kit(), blk = 0x141414, yel = 0xf2c200, kh = 0xb89c68;
  autoShell(k, blk, yel);
  addP(k, blk, part(prof([[.7, .3], [1.32, .36], [1.39, .78], [1.3, 1.02], [.9, 1.02], [.82, .7]], .94, .06), 0, 0, 0, blk)); addP(k, yel, part(prof([[1.3, 1.0], [1.37, .9], [1.39, .78], [1.36, .7], [1.2, .7]], .96, .03), 0, 0, 0, yel)); // nose with its yellow band
  k.glass.push(slab(1.3, 1.03, 1.13, 1.7, .02, .86, 0)); for (const s of [1, -1]) k.trim.push(slab(1.3, 1.02, 1.12, 1.72, .04, .04, 0x111111).translate(s * .44, 0, 0)); // windscreen and frame
  k.trim.push(box(1.22, .16, .52, 0, .98, -.65, 0x6d1515), box(1.22, .5, .12, 0, 1.25, -.92, 0x6d1515), box(.06, .45, .06, 0, 1.16, .8, 0x222222), box(.72, .04, .04, 0, 1.38, .74, 0x222222));
  k.trim.push(box(.36, .5, .24, 0, 1.4, .35, kh), box(.2, .22, .2, 0, 1.78, .37, sk), box(.22, .07, .22, 0, 1.91, .36, 0x111111), box(.1, .45, .1, .2, 1.4, .58, kh, -1.1), box(.1, .45, .1, -.2, 1.4, .58, kh, -1.1));
  k.head.push(cyl(.09, .09, .06, 0, 1.13, 1.37, 0, Math.PI / 2, 0, 0, 14)); k.chrome.push(cyl(.11, .11, .03, 0, 1.13, 1.34, 0, Math.PI / 2, 0, 0, 14));
  k.trim.push(box(.42, .12, .02, 0, .52, -1.18, 0xf2f2ee));
  addWheel(k, 0, .27, 1.05, .27, .14, true); addWheel(k, .62, .27, -.8, .27, .16); addWheel(k, -.62, .27, -.8, .27, .16);
  const g = assemble(k); g.add(blob(1.7, 3.0)); return g;
}
function makeScooter(col) {
  const k = kit(), sk = pick([0x6b4a32, 0x8d5a3b, 0x4e3524]), sh = pick([0xffffff, 0x2266aa, 0xc23b22, 0x2f8f5b, 0xe8c547, 0x777777]), hel = pick([0x111111, 0xd21f1f, 0xf2f2f2, 0x1f4fa0]);
  addP(k, col, part(prof([[-.75, .3], [.35, .3], [.5, .55], [.62, 1.0], [.52, 1.05], [.36, .6], [-.05, .58], [-.55, .74], [-.85, .62]], .34, .05), 0, 0, 0, col));
  k.trim.push(rbox(.3, .1, .62, 0, .8, -.35, 0x111111, .04)); k.chrome.push(cyl(.02, .02, .64, 0, 1.12, .58, 0, 0, 0, Math.PI / 2), cyl(.025, .025, .45, 0, .85, .62, 0, -.3));
  k.head.push(cyl(.07, .07, .05, 0, 1.0, .66, 0, Math.PI / 2)); k.tail.push(box(.1, .06, .04, 0, .74, -.86, 0));
  addWheel(k, 0, .24, .62, .24, .1, true); addWheel(k, 0, .24, -.55, .24, .12, true);
  k.trim.push(box(.4, .58, .24, 0, 1.3, -.3, sh), box(.2, .22, .2, 0, 1.68, -.28, sk), box(.14, .46, .14, .14, .95, -.05, 0x2c2c3a, 1.2), box(.14, .4, .14, -.14, .95, -.05, 0x2c2c3a, 1.2), box(.12, .4, .12, .14, .65, .15, 0x2c2c3a), box(.12, .4, .12, -.14, .65, .15, 0x2c2c3a), box(.09, .48, .09, .24, 1.3, .05, sh, -1.0), box(.09, .48, .09, -.24, 1.3, .05, sh, -1.0));
  addP(k, hel, part(new THREE.SphereGeometry(.16, 14, 10), 0, 1.79, -.28, hel)); k.glass.push(box(.24, .1, .03, 0, 1.76, -.13, 0));
  const g = assemble(k); g.add(blob(.8, 2.0)); return g;
}
// ---------- the vehicles you drive: detailed bodies with see-through glass and a cabin to sit in ----------
const clearMat = new THREE.MeshPhysicalMaterial({ color: 0xa8bfcc, transparent: true, opacity: .2, roughness: .04, metalness: .1, depthWrite: false });
const slab = (z0, y0, z1, y1, t, w, c) => part(prof([[z0, y0], [z1, y1], [z1 - t, y1], [z0 - t, y0]], w, Math.min(.01, w / 4)), 0, 0, 0, c); // a thin slanted panel between two edge points (side view)
const plateNo = () => 'KL 01 ' + 'ABCDEFGHJKLMNPRSTU'[Math.floor(Math.random() * 18)] + 'ABCDEFGHJKLMNPRSTU'[Math.floor(Math.random() * 18)] + ' ' + (1000 + Math.floor(Math.random() * 9000));
function plate(par, txt, x, y, z, back, yellow, w = .52) { // Kerala number plate: white for private cars, yellow for autos, lorries and buses
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * .22), new THREE.MeshStandardMaterial({ map: textTex([[txt, 74, 70]], 512, 112, yellow ? '#f2c200' : '#f4f4f0', '#111111'), roughness: .5 }));
  m.position.set(x, y, z); if (back) m.rotation.y = Math.PI; par.add(m); return m; }
function finishP(k, clear, extra) { // assemble a player vehicle: its own glass layer, and the moving parts added to the body
  const g = assemble(k); g.add(blob(extra.bw, extra.bl));
  if (clear.length) { const m = new THREE.Mesh(mergeGeometries(clear.map(q => { if (q.attributes.uv) q.deleteAttribute('uv'); return q; })), clearMat); m.renderOrder = 2; g.userData.body.add(m); }
  return g; }
function piece(list, pos, rot) { // a small separate model (a steering wheel, handlebars, a rider) that can move by itself
  const k = kit(); list(k); const g = assemble(k); const n = new THREE.Group(); n.position.set(...pos); if (rot) n.rotation.set(...rot); const inner = g.userData.body; g.remove(inner); n.add(inner); return n; }
function rider(k, x, y, z, shirt, helmet, sit = true) { // a seated person: legs forward, hands reaching for the controls
  const sk = pick([0x6b4a32, 0x8d5a3b, 0x4e3524]), tr = pick([0x2c2c3a, 0x3b3b3b, 0x5a4a3a, 0x1f2f4f]);
  k.trim.push(rbox(.38, .55, .24, x, y + .32, z, shirt, .08), box(.13, .38, .13, x + .12, y + .02, z + .2, tr, 1.35), box(.13, .38, .13, x - .12, y + .02, z + .2, tr, 1.35), box(.12, .4, .12, x + .12, y - .2, z + .38, tr), box(.12, .4, .12, x - .12, y - .2, z + .38, tr));
  k.trim.push(box(.09, .42, .09, x + .23, y + .38, z + .18, shirt, -1.05), box(.09, .42, .09, x - .23, y + .38, z + .18, shirt, -1.05), box(.11, .11, .09, x, y + .67, z, sk));
  if (helmet !== undefined) { addP(k, helmet, part(new THREE.SphereGeometry(.15, 16, 12), x, y + .82, z, helmet)); k.glass.push(box(.24, .1, .03, x, y + .8, z + .14, 0)); }
  else { k.trim.push(part(new THREE.SphereGeometry(.11, 14, 10), x, y + .8, z, sk), part(new THREE.SphereGeometry(.115, 14, 10, 0, 6.3, 0, 1.4), x, y + .83, z - .01, 0x141210)); } }

// a car or SUV: painted shell (sill, bonnet, boot, doors, pillars, roof), clear glass, dashboard with dials, steering wheel, seats and trims inside
function playerCar(o) {
  const { W, f, r, sill, fl, b0, b1, rf, wb, wt, rt, rb, rby, hf, wr, wz, bz, cz, col } = o, k = kit(), clear = [], IN = 0x2b2927, SEAT = o.seat, dx = -W * .21, hw = W / 2;
  const rr = r + .42, F = f + .045, R = r - .045; // the rounded body edge sits ~5 cm out from the profile // the back of the rear seats: the boot starts here
  addP(k, col, part(prof([[r + .03, sill], [f - .06, sill], [f, sill + .2], [f - .01, fl + .03], [r, fl + .03]], W, .05), 0, 0, 0, col));
  addP(k, col, part(prof([[wb - .02, fl], [f - .02, fl], [f, hf - .2], [f - .07, hf], [wb + .1, b0 + .01], [wb - .02, b0]], W, .05), 0, 0, 0, col)); // bonnet
  addP(k, col, part(prof([[r + .01, fl], [rr, fl], [rr, b1], [rb, rby], [r + .02, rby - .12]], W, .05), 0, 0, 0, col)); // boot / tailgate
  for (const s of [1, -1]) {
    addP(k, col, part(prof([[rr, fl], [wb, fl], [wb, b0], [rr, b1]], .06, .02), s * (hw - .03), 0, 0, col)); // doors
    addP(k, col, part(prof([[wb, b0], [wt, rf], [wt - .1, rf], [wb - .12, b0]], .06, .02), s * (hw - .05), 0, 0, col)); // A pillar
    addP(k, col, box(.06, rf - b0, .1, s * (hw - .05), (rf + b0) / 2, bz, col)); // B pillar
    addP(k, col, part(prof([[cz, b0 + (b1 - b0) * (wb - cz) / (wb - rr)], [rt + .18, rf], [rt, rf], [rb, rby], [rr, b1]], .06, .02), s * (hw - .05), 0, 0, col)); // C pillar
    clear.push(part(prof([[wb - .08, b0 + .02], [wt - .06, rf - .03], [rt + .1, rf - .03], [cz, b0 + (b1 - b0) * (wb - cz) / (wb - rr) + .02]], .02, .005), s * (hw - .04), 0, 0, 0xffffff)); // side windows
    k.trim.push(box(.012, b0 - fl - .04, .012, s * (hw + .002), (b0 + fl) / 2, wb - .06, 0x161616), box(.012, b0 - fl - .04, .012, s * (hw + .002), (b0 + fl) / 2, bz - .05, 0x161616), box(.012, b1 - fl - .04, .012, s * (hw + .002), (b1 + fl) / 2, rr + .05, 0x161616)); // door shut lines
    k.trim.push(box(.012, .012, wb - rr, s * (hw + .002), fl + .05, (wb + rr) / 2, 0x161616)); // sill line
    k.chrome.push(box(.025, .035, .13, s * (hw + .012), b0 - .11, bz - .2, 0), box(.025, .035, .13, s * (hw + .012), b0 - .11, rr + .32, 0)); // door handles
    addP(k, col, rbox(.1, .11, .18, s * (hw + .1), b0 + .1, wb - .16, col, .03)); k.trim.push(box(.12, .04, .05, s * (hw + .04), b0 + .06, wb - .12, 0x161616)); k.chrome.push(box(.08, .08, .01, s * (hw + .11), b0 + .1, wb - .255, 0)); // wing mirrors
    k.amber.push(box(.05, .03, .1, s * (hw + .14), b0 + .1, wb - .12, 0)); // indicator repeaters on the mirrors
    k.head.push(rbox(.4, .13, .1, s * (hw - .32), hf - .1, F - .06, 0, .03)); k.amber.push(box(.12, .06, .06, s * (hw - .08), hf - .1, F - .08, 0)); // headlamps
    k.chrome.push(rbox(.44, .16, .06, s * (hw - .32), hf - .1, F - .1, 0, .03), part(new THREE.TorusGeometry(.045, .009, 6, 16), s * (hw - .42), hf - .1, F - .006, 0), part(new THREE.TorusGeometry(.045, .009, 6, 16), s * (hw - .25), hf - .1, F - .006, 0)); // bezel and projector rings
    k.amber.push(box(.09, .1, .012, s * (hw - .34), rby - .1, R - .012, 0)); // indicator in the tail cluster
    k.trim.push(cyl(.05, .05, .03, s * (hw - .28), sill + .14, F + .005, 0xdedede, Math.PI / 2, 0, 0, 12)); // fog lamps
    k.tail.push(rbox(.34, .16, .07, s * (hw - .22), rby - .1, R + .03, 0, .03)); k.trim.push(box(.1, .06, .02, s * (hw - .22), rby - .21, R + .02, 0xf2f2f2)); // tail and reversing lamps
    for (const z of [wz, -wz]) { addWheel(k, s * (hw - .1), wr, z, wr, .22); k.trim.push(part(new THREE.TorusGeometry(wr + .05, .035, 6, 18, Math.PI), s * (hw - .005), wr, z, 0x141414, 0, Math.PI / 2, 0)); } // wheels and arch lining
  }
  addP(k, col, rbox(W - .06, .06, wt - rt + .08, 0, rf + .02, (wt + rt) / 2, col, .03)); // roof
  if (o.rails) for (const s of [1, -1]) k.chrome.push(box(.04, .05, wt - rt - .2, s * (hw - .12), rf + .09, (wt + rt) / 2, 0));
  clear.push(slab(wb, b0, wt, rf, .025, W - .14, 0xffffff), slab(rb, rby, rt, rf, -.025, W - .14, 0xffffff)); // windscreen and rear window
  k.trim.push(rbox(W + .04, .22, .22, 0, sill + .1, F - .06, 0x1d1d1d, .05), rbox(W + .04, .22, .22, 0, sill + .1, R + .06, 0x1d1d1d, .05)); // bumpers
  k.trim.push(rbox(W * .5, .15, .05, 0, hf - .15, F + .005, 0x0d0d0d, .03), box(W * .62, .12, .04, 0, sill + .16, F + .03, 0x0d0d0d)); k.chrome.push(box(W * .5, .02, .02, 0, hf - .07, f, 0)); // grille, air dam, chrome strip
  k.trim.push(box(.5, .012, .02, -.18, b0 + .03, wb + .05, 0x0a0a0a, 0, .15), box(.45, .012, .02, .25, b0 + .03, wb + .05, 0x0a0a0a, 0, .1)); // wipers
  k.chrome.push(cyl(.035, .04, .16, -(hw - .45), sill + .06, R + .04, 0, Math.PI / 2, 0, 0, 12)); k.trim.push(cyl(.025, .025, .17, -(hw - .45), sill + .06, R + .04, 0x0a0a0a, Math.PI / 2, 0, 0, 10), rbox(.05, .06, .16, 0, rf + .05, rt + .2, 0x141414, .02)); // exhaust, roof aerial
  if (o.spoiler) addP(k, col, rbox(W - .3, .04, .18, 0, rf + .02, rt - .05, col, .02));
  // inside
  k.trim.push(box(W - .12, .03, wb - rr, 0, fl + .015, (wb + rr) / 2, 0x1f1f1f)); // floor and carpet
  k.trim.push(box(W - .14, .02, wt - rt, 0, rf - .015, (wt + rt) / 2, 0xcbc4b5)); // headliner
  for (const s of [1, -1]) k.trim.push(box(.025, b0 - fl - .08, wb - rr - .06, s * (hw - .075), (b0 + fl) / 2 + .03, (wb + rr) / 2, IN), box(.08, .04, .5, s * (hw - .11), fl + (b0 - fl) * .55, bz + .25, 0x3c3935), box(.08, .04, .45, s * (hw - .11), fl + (b0 - fl) * .55, rr + .3, 0x3c3935)); // door cards and armrests
  addP(k, 0x2a2826, part(prof([[wb - .04, b0 - .02], [wb - .42, b0 + .03], [wb - .5, b0 - .24], [wb - .3, fl + .2], [wb - .04, fl + .12]], W - .16, .03), 0, 0, 0, 0x2a2826)); // dashboard
  k.trim.push(box(W - .3, .012, .04, 0, b0 - .1, wb - .47, 0x8a7a60)); // trim strip across the dash
  k.trim.push(rbox(.38, .11, .14, dx, b0 + .06, wb - .48, 0x121212, .03)); for (const s of [1, -1]) { k.trim.push(cyl(.058, .058, .01, dx + s * .085, b0 + .045, wb - .556, 0xdfe3e6, Math.PI / 2 + .25, 0, 0, 20)); k.tail.push(box(.006, .045, .004, dx + s * .085, b0 + .055, wb - .562, 0, .25, 0, s * .6)); } // instrument cluster: two dials, red needles
  k.trim.push(box(.24, .15, .02, .02, b0 - .05, wb - .505, 0x0b1117)); // centre screen
  for (const x of [-W * .38, -.12, .14, W * .38]) k.trim.push(box(.12, .05, .02, x, b0 - .16, wb - .5, 0x0c0c0c)); // AC vents
  k.trim.push(box(.22, .26, .62, 0, fl + .13, wb - .88, 0x222222), cyl(.012, .012, .2, 0, fl + .33, wb - .78, 0x777777, -.2), part(new THREE.SphereGeometry(.035, 10, 8), 0, fl + .43, wb - .8, 0x161616), box(.04, .05, .25, .07, fl + .29, wb - 1.15, 0x161616, .2)); // console, gear lever, handbrake
  k.trim.push(box(.36, .03, .02, -dx, b0 - .26, wb - .44, 0x3a3631), box(.42, .14, .02, -dx, b0 - .18, wb - .51, 0x302c28)); // glovebox
  k.trim.push(box(.07, .1, .02, dx - .07, fl + .14, wb - .38, 0x333333, -.6), box(.07, .1, .02, dx + .07, fl + .14, wb - .38, 0x333333, -.6), box(.09, .1, .02, dx + .02, fl + .14, wb - .38, 0x333333, -.6)); // pedals
  k.trim.push(box(.2, .06, .02, 0, rf - .08, wt - .14, 0x111111), box(.34, .012, .15, dx, rf - .03, wt - .12, 0xcbc4b5), box(.34, .012, .15, -dx, rf - .03, wt - .12, 0xcbc4b5)); k.chrome.push(box(.18, .045, .005, 0, rf - .08, wt - .151, 0)); // mirror and sun visors
  for (const x of [dx, -dx]) { const sz = bz - .05; // front seats: cushion, backrest leaning back, headrest, rails
    k.trim.push(rbox(.48, .12, .5, x, fl + .18, sz + .05, SEAT, .04), box(.48, .62, .12, x, fl + .54, sz - .27, SEAT, -.18), rbox(.26, .17, .09, x, fl + .94, sz - .35, SEAT, .03), box(.03, .03, .5, x - .2, fl + .07, sz, 0x555555), box(.03, .03, .5, x + .2, fl + .07, sz, 0x555555)); }
  k.trim.push(rbox(W - .3, .12, .46, 0, fl + .18, rr + .34, SEAT, .04), box(W - .3, .56, .11, 0, fl + .5, rr + .08, SEAT, -.2), rbox(.24, .14, .08, -W * .26, fl + .84, rr + .02, SEAT, .03), rbox(.24, .14, .08, W * .26, fl + .84, rr + .02, SEAT, .03)); // rear bench
  if (o.taxi) { // a taxi: roof sign, a blue band along each side, a fare meter on the dash
    addP(k, 0x1a1a1a, box(.56, .04, .26, 0, rf + .02, (wt + rt) / 2, 0x1a1a1a)); addP(k, 0xf2c200, rbox(.52, .17, .22, 0, rf + .125, (wt + rt) / 2, 0xf2c200, .03));
    for (const s of [1, -1]) addP(k, 0x1d3f8f, box(.012, .07, f - r - .5, s * (hw + .025), fl + .2, (f + r) / 2, 0x1d3f8f));
    k.trim.push(rbox(.17, .07, .1, -dx, b0 + .05, wb - .5, 0x111111, .015)); k.tail.push(box(.12, .035, .006, -dx, b0 + .055, wb - .445, 0)); }
  const g = finishP(k, clear, { bw: W + .6, bl: f - r + .8 }), B = g.userData.body;
  if (o.taxi) for (const s of [1, -1]) { const t = new THREE.Mesh(new THREE.PlaneGeometry(.44, .11), new THREE.MeshBasicMaterial({ map: textTex([['TAXI', 74, 64]], 256, 64, '#f2c200', '#111111') })); t.position.set(0, rf + .13, (wt + rt) / 2 + s * .111); if (s < 0) t.rotation.y = Math.PI; B.add(t); }
  B.add(g.userData.sw = piece(q => { q.trim.push(part(new THREE.TorusGeometry(.18, .022, 8, 28), 0, 0, 0, 0x161616), box(.3, .035, .03, 0, -.02, 0, 0x1c1c1c), box(.035, .14, .03, 0, -.09, 0, 0x1c1c1c), cyl(.06, .06, .05, 0, 0, 0, 0x202020, Math.PI / 2, 0, 0, 14)); }, [dx, b0 - .05, wb - .64], [-.42, 0, 0])); // the steering wheel (turns with the steering)
  k.trim.length = 0; const col2 = piece(q => q.trim.push(cyl(.03, .03, .3, 0, 0, 0, 0x1a1a1a, Math.PI / 2 - .42)), [dx, b0 - .1, wb - .52]); B.add(col2);
  B.add(g.userData.rider = piece(q => rider(q, dx, fl + .2, bz - .22, pick([0xffffff, 0x2266aa, 0x777777, 0x8a2a2a])), [0, 0, 0]));
  plate(B, plateNo(), 0, sill + .26, F + .01, false, o.taxi); plate(B, plateNo(), 0, rby - .3, R - .005, true, o.taxi); // a taxi carries the yellow commercial plates
  return g; }

function playerAuto() { // the Kerala autorickshaw: black body, yellow canvas top, open sides, handlebar, fare meter, bench seat behind
  const k = kit(), clear = [], blk = 0x141414, yel = 0xf2c200;
  autoShell(k, blk, yel); // rear tub, mudguards, canvas top and fittings
  addP(k, blk, part(prof([[.7, .3], [1.32, .36], [1.39, .78], [1.3, 1.02], [.9, 1.02], [.82, .7]], .94, .06), 0, 0, 0, blk)); // the nose, up to the dashboard
  addP(k, yel, part(prof([[1.3, 1.0], [1.37, .9], [1.39, .78], [1.36, .7], [1.2, .7]], .96, .03), 0, 0, 0, yel)); // yellow nose band
  clear.push(slab(1.3, 1.03, 1.13, 1.7, .02, .86, 0xffffff)); // windscreen
  for (const s of [1, -1]) k.trim.push(slab(1.3, 1.02, 1.12, 1.72, .04, .04, 0x111111).translate(s * .44, 0, 0)); // windscreen frame
  for (const s of [1, -1]) k.trim.push(cyl(.06, .06, 1.2, s * .72, 1.76, -.55, 0x2a2a2a, Math.PI / 2)); // rolled-up side curtains
  k.trim.push(rbox(1.22, .16, .52, 0, .98, -.65, 0x6d1515, .04), rbox(1.22, .5, .12, 0, 1.25, -.92, 0x6d1515, .04)); k.chrome.push(cyl(.015, .015, 1.15, 0, 1.55, -.95, 0, 0, 0, Math.PI / 2)); // passenger bench and grab rail
  k.trim.push(rbox(.5, .12, .36, 0, 1.08, .3, 0x2a1d14, .04), box(.5, .3, .06, 0, 1.25, .1, 0x2a1d14), box(.08, .55, .08, 0, .78, .32, 0x222222)); // driver's seat
  k.trim.push(box(.8, .26, .05, 0, 1.0, .88, 0x1c1c1c, .3)); k.trim.push(box(.1, .02, .02, -.3, 1.09, .86, 0x0a0a0a)); // dashboard panel
  addP(k, 0xdedcd2, rbox(.24, .14, .1, .3, 1.22, .86, 0xdedcd2, .02)); k.tail.push(box(.16, .05, .012, .3, 1.24, .805, 0)); // fare meter with red digits
  k.trim.push(cyl(.06, .06, .02, -.12, 1.16, .84, 0xe2e2e2, Math.PI / 2 + .3, 0, 0, 18)); // speedometer
  k.head.push(cyl(.09, .09, .06, 0, 1.13, 1.37, 0, Math.PI / 2, 0, 0, 14)); k.chrome.push(cyl(.11, .11, .03, 0, 1.13, 1.34, 0, Math.PI / 2, 0, 0, 14));
  k.trim.push(box(.06, .5, .06, 0, .7, 1.25, 0x222222, -.3)); k.chrome.push(cyl(.025, .025, .35, 0, .45, 1.2, 0, -.2)); k.trim.push(box(.36, .3, .02, 0, .45, -1.2, 0x111111)); // fork, front suspension, mud flap
  addWheel(k, 0, .27, 1.05, .27, .14, true); addWheel(k, .62, .27, -.8, .27, .16); addWheel(k, -.62, .27, -.8, .27, .16);
  k.trim.push(cyl(.27, .27, .12, 0, 1.15, -1.3, 0x111111, Math.PI / 2, 0, 0, 18)); k.chrome.push(cyl(.15, .15, .125, 0, 1.15, -1.3, 0, Math.PI / 2, 0, 0, 14)); // spare wheel on the back
  const g = finishP(k, clear, { bw: 1.7, bl: 3.0 }), B = g.userData.body;
  B.add(g.userData.bar = piece(q => { q.chrome.push(cyl(.02, .02, .7, 0, 0, 0, 0, 0, 0, Math.PI / 2)); q.trim.push(cyl(.03, .03, .13, .32, 0, 0, 0x111111, 0, 0, Math.PI / 2), cyl(.03, .03, .13, -.32, 0, 0, 0x111111, 0, 0, Math.PI / 2), cyl(.025, .025, .25, 0, -.12, .02, 0x222222, .3)); }, [0, 1.3, .7]));
  B.add(g.userData.rider = piece(q => rider(q, 0, 1.1, .32, pick([0xb89c68, 0xe8e2d0, 0x2266aa])), [0, 0, 0]));
  plate(B, plateNo(), 0, .5, 1.395, false, true, .36); plate(B, plateNo(), 0, .95, -1.24, true, true, .42);
  return g; }

function playerScooter() { // a scooter: body panels, apron with headlamp, handlebar with mirrors and speedometer, seat, grab rail, silencer
  const k = kit(), col = 0xb3121b;
  addP(k, col, part(prof([[-.75, .32], [.3, .32], [.42, .5], [-.05, .52], [-.55, .66], [-.85, .6]], .36, .05), 0, 0, 0, col)); // rear body
  addP(k, col, part(prof([[.3, .32], [.52, .34], [.66, .98], [.52, 1.04], [.42, .55]], .4, .05), 0, 0, 0, col)); // apron
  k.trim.push(box(.34, .03, .45, 0, .34, .08, 0x111111), rbox(.32, .1, .62, 0, .79, -.36, 0x111111, .04)); // footboard and seat
  k.chrome.push(cyl(.015, .015, .4, 0, .78, -.72, 0, Math.PI / 2), cyl(.04, .03, .45, .18, .32, -.55, 0, Math.PI / 2)); // grab rail, silencer
  addP(k, col, rbox(.16, .06, .4, 0, .52, .62, col, .03)); // front mudguard
  k.head.push(rbox(.14, .1, .04, 0, .9, .64, 0, .02)); k.tail.push(box(.12, .05, .04, 0, .74, -.87, 0));
  for (const s of [1, -1]) { k.amber.push(box(.05, .035, .04, s * .16, .94, .58, 0), box(.05, .035, .04, s * .13, .72, -.85, 0)); }
  k.chrome.push(cyl(.022, .022, .42, .05, .5, .6, 0, -.3), cyl(.022, .022, .42, -.05, .5, .6, 0, -.3)); // fork
  addWheel(k, 0, .24, .62, .24, .1, true); addWheel(k, 0, .24, -.55, .24, .12, true);
  const g = finishP(k, [], { bw: .8, bl: 2.0 }), B = g.userData.body;
  B.add(g.userData.bar = piece(q => { addP(q, col, rbox(.36, .1, .16, 0, 0, 0, col, .04)); q.trim.push(cyl(.026, .026, .14, .25, 0, -.03, 0x111111, 0, 0, Math.PI / 2), cyl(.026, .026, .14, -.25, 0, -.03, 0x111111, 0, 0, Math.PI / 2), cyl(.055, .055, .01, 0, .05, -.06, 0xe2e2e2, -.6, 0, 0, 18));
    for (const s of [1, -1]) q.chrome.push(cyl(.008, .008, .28, s * .17, .14, -.02, 0, 0, 0, -s * .3), box(.09, .06, .015, s * .22, .27, -.02, 0)); q.tail.push(box(.004, .04, .003, 0, .055, -.066, 0, -.6)); }, [0, 1.08, .52]));
  B.add(g.userData.rider = piece(q => rider(q, 0, .82, -.28, pick([0xffffff, 0x2266aa, 0x2f8f5b, 0x777777]), pick([0x111111, 0xd21f1f, 0xf2f2f2])), [0, 0, 0]));
  plate(B, plateNo(), 0, .6, -.89, true, false, .26);
  return g; }

function playerLorry() { // a goods lorry: cab you can sit in (dashboard, big flat wheel, gear stick), wooden body behind
  const k = kit(), clear = [], W = 2.3, hw = W / 2, cab = 0xf0a000, zf = 3.8, zb = 1.95, fl = 1.2, b0 = 1.9, rf = 2.6;
  addP(k, cab, rbox(W, b0 - .9, zf - zb, 0, (b0 + .9) / 2, (zf + zb) / 2, cab, .08)); // lower cab (dashboard height)
  addP(k, cab, rbox(W, .08, zf - zb + .02, 0, rf, (zf + zb) / 2, cab, .03)); addP(k, cab, box(W, rf - b0, .07, 0, (rf + b0) / 2, zb + .035, cab)); // roof and back wall
  for (const s of [1, -1]) { addP(k, cab, box(.07, rf - b0, .12, s * (hw - .035), (rf + b0) / 2, zf - .06, cab)); addP(k, cab, box(.07, rf - b0, .1, s * (hw - .035), (rf + b0) / 2, zb + .7, cab));
    clear.push(box(.02, rf - b0 - .06, zf - zb - .9, s * (hw - .03), (rf + b0) / 2, (zf + zb + .7) / 2 + .18, 0xffffff)); } // pillars and door windows
  clear.push(box(W - .16, rf - b0 - .06, .02, 0, (rf + b0) / 2, zf - .03, 0xffffff)); // windscreen
  k.trim.push(box(W + .02, .16, .05, 0, 2.66, zf + .02, 0xd6141e), box(W + .14, .12, .55, 0, 2.72, zf - .25, 0x1d1d1d)); // painted band, sun visor
  k.trim.push(box(W + .08, .32, .2, 0, .66, zf + .04, 0x1a1a1a), box(1.1, .42, .04, 0, 1.2, zf + .03, 0x2a2a2a), box(W - .1, .16, .04, 0, .95, zf + .03, 0xe8e8e8)); // bumper, grille
  for (const s of [1, -1]) { k.head.push(rbox(.3, .2, .06, s * (hw - .3), 1.02, zf + .04, 0, .04)); k.amber.push(box(.12, .1, .05, s * (hw - .06), 1.02, zf + .03, 0)); k.chrome.push(box(.05, .4, .22, s * (hw + .25), 2.15, zf - .2, 0), box(.3, .03, .03, s * (hw + .1), 2.3, zf - .2, 0), box(.3, .03, .03, s * (hw + .1), 2.0, zf - .2, 0)); // mirrors on arms
    k.trim.push(box(.3, .06, .4, s * (hw + .1), .7, zf - .6, 0x333333)); k.chrome.push(box(.02, .05, .2, s * (hw + .01), 1.5, zb + .9, 0)); } // step, door handle
  k.trim.push(box(W - .14, .03, zf - zb - .1, 0, fl, (zf + zb) / 2, 0x2a2a2a), box(W - .14, .02, zf - zb - .1, 0, rf - .05, (zf + zb) / 2, 0xbdb6a6)); // cab floor, headliner
  k.trim.push(box(W - .16, .3, .45, 0, b0 - .1, zf - .3, 0x2b2b2b), box(.5, .1, .1, -.55, b0 + .06, zf - .5, 0x121212), cyl(.035, .035, .45, -.55, b0 + .03, 3.42, 0x1a1a1a, -1.0 + Math.PI / 2)); // dashboard, cluster
  for (const s of [1, -1]) k.trim.push(cyl(.06, .06, .01, -.55 + s * .12, b0 + .06, zf - .556, 0xe2e2e2, Math.PI / 2 + .4, 0, 0, 18));
  k.trim.push(rbox(.55, .14, .5, -.55, fl + .35, 2.85, 0x3a2e24, .04), box(.55, .6, .1, -.55, fl + .7, 2.55, 0x3a2e24, -.12), rbox(.9, .14, .5, .45, fl + .35, 2.85, 0x3a2e24, .04), box(.9, .6, .1, .45, fl + .7, 2.55, 0x3a2e24, -.12), box(.3, .3, .3, -.55, fl + .15, 2.85, 0x222222)); // seats
  k.trim.push(cyl(.015, .015, .6, -.15, fl + .3, 3.2, 0x666666, -.35), part(new THREE.SphereGeometry(.04, 10, 8), -.15, fl + .58, 3.1, 0x111111)); // gear stick
  k.trim.push(box(1.1, .26, 7.2, 0, .78, -.2, 0x1a1a1a)); // chassis
  const wood = 0x7a4b2a; k.trim.push(box(W, .14, 5.3, 0, 1.06, -1.0, 0x5a3a22)); for (const s of [1, -1]) addP(k, wood, box(.08, 1.25, 5.3, s * (hw - .04), 1.76, -1.0, wood));
  addP(k, wood, box(W, 1.7, .08, 0, 1.92, 1.66, wood)); addP(k, wood, box(W, 1.25, .08, 0, 1.76, -3.62, wood));
  for (let z = -3.2; z < 1.6; z += 1.1) for (const s of [1, -1]) k.trim.push(box(.1, 1.27, .08, s * (hw - .02), 1.76, z, 0x2a2a2a));
  k.trim.push(rbox(W - .02, .55, 5.2, 0, 2.62, -1.0, 0x2f6fa8, .22));
  for (const s of [1, -1]) { k.tail.push(rbox(.22, .16, .05, s * .95, .9, -3.68, 0, .03)); addWheel(k, s * (hw - .2), .5, 2.7, .5, .32); addWheel(k, s * (hw - .2), .5, -1.55, .5, .32, true); addWheel(k, s * (hw - .2), .5, -2.75, .5, .32, true); k.trim.push(box(.04, .45, .5, s * (hw - .2), .62, -3.35, 0x111111)); }
  const g = finishP(k, clear, { bw: W + .6, bl: 8 }), B = g.userData.body;
  B.add(g.userData.sw = piece(q => q.trim.push(part(new THREE.TorusGeometry(.24, .025, 8, 28), 0, 0, 0, 0x161616), box(.44, .04, .03, 0, 0, 0, 0x1c1c1c), cyl(.07, .07, .05, 0, 0, 0, 0x202020, Math.PI / 2, 0, 0, 14)), [-.55, b0 + .18, 3.2], [-1.0, 0, 0]));
  B.add(g.userData.rider = piece(q => rider(q, -.55, fl + .4, 2.68, 0xe8e2d0), [0, 0, 0]));
  plate(B, plateNo(), 0, .45, zf + .15, false, true); plate(B, plateNo(), 0, 1.15, -3.67, true, true); return g; }
const BUSLIV = [[0xc8102e, 0xf5c400, 0xf6efe0], [0x1f5fa8, 0xf2f2f2, 0x1f5fa8], [0x1d7f3f, 0xf3efe0, 0xf5c400], [0xe36a12, 0xf7f2e8, 0x6b2b0a], [0x5b2d8e, 0xf2f2f2, 0xf5c400]];
const DESTS = [['തമ്പാനൂർ', 'THAMPANOOR'], ['കോവളം', 'KOVALAM'], ['കഴക്കൂട്ടം', 'KAZHAKOOTTAM'], ['പേരൂർക്കട', 'PEROORKADA'], ['മെഡിക്കൽ കോളേജ്', 'MEDICAL COLLEGE'], ['വിഴിഞ്ഞം', 'VIZHINJAM']];
const destMats = [];
function destMat(i) { if (!destMats[i]) { const t = textTex([[DESTS[i][0], 60, 52], [DESTS[i][1], 34, 108]], 512, 128, '#0b0b0b', '#ffb300'); destMats[i] = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: .4 }); } return destMats[i]; }
function busExterior(k, [a, b, c], player) {
  // body below the windows: the upper band runs the full length; below it the lower band stops at round wheel arches
  const WZ = [3.7, -3.4], AR = .62, Y1 = 1.12, dz = player ? [2.45, 3.4] : null, segs = [[-5.5, -3.4 - .72], [-3.4 + .72, player ? 2.45 : 3.7 - .72], [3.7 + .72, 5.5]];
  if (player) { addP(k, a, rbox(2.5, .66, 7.95, 0, 1.42, -1.525, a, .07)); addP(k, a, rbox(2.5, .66, 2.1, 0, 1.42, 4.45, a, .07)); addP(k, a, box(.04, 1.4, 1.0, -1.23, 1.05, 2.9, a)); }
  else addP(k, a, rbox(2.5, .66, 11, 0, 1.42, 0, a, .07));
  for (const [z0, z1] of segs) { addP(k, a, rbox(2.5, .8, z1 - z0, 0, .75, (z0 + z1) / 2, a, .05)); addP(k, c, box(2.53, .07, z1 - z0 - .02, 0, .66, (z0 + z1) / 2, c)); }
  for (const zc of WZ) for (const sd of [1, -1]) { const z0 = player && zc > 0 && sd > 0 ? 3.4 : zc - .72; addP(k, a, part(archPanel(zc, z0, zc + .72, AR, .52, .35, Y1 + .02, sd * 1.2), 0, 0, 0, a));
    k.trim.push(part(new THREE.TorusGeometry(AR, .035, 6, 16, Math.PI), sd * 1.235, .52, zc, 0x111111, 0, Math.PI / 2, 0), box(.42, .78, 1.42, sd * .62, .76, zc, 0x101010)); } // arch lip and the dark wheelhouse
  for (const zc of WZ) k.trim.push(box(.84, .78, 1.42, 0, .76, zc, 0x101010));
  addP(k, c, box(2.53, .14, 11.03, 0, 1.6, 0, c));
  addP(k, b, rbox(2.5, .56, 11, 0, 2.94, 0, b, .06));
  { const [top] = archRoof(2.5, .2, 10.9, 3.42, 0, 20), cr = 0xdcd9d2; addP(k, cr, part(top, 0, 0, 0, cr)); addP(k, cr, part(archCap(2.5, .2, 3.22, 3.1, .04, 5.47), 0, 0, 0, cr)); addP(k, cr, part(archCap(2.5, .2, 3.22, 3.1, .04, -5.47), 0, 0, 0, cr)); } // curved roof with its end caps
  for (const sd of [1, -1]) { k.trim.push(box(.03, .03, 11, sd * 1.265, 3.2, 0, 0x2a2a2a), box(.02, .025, 10.9, sd * 1.262, 1.69, 0, 0x111111), box(.02, .025, 10.9, sd * 1.262, 2.67, 0, 0x111111)); // rain gutter, window rubbers
    for (const [z0, z1] of sd > 0 && player ? [[-5.3, 2.35], [3.5, 5.3]] : [[-5.3, 5.3]]) k.trim.push(cyl(.055, .055, z1 - z0, sd * 1.29, 2.6, (z0 + z1) / 2, 0x3e3b2c, Math.PI / 2, 0, 0, 8)); // rolled-up rain shutters over the windows
    for (const z of [-1.6, 1.4]) if (!(player && sd > 0 && z > 1)) k.amber.push(box(.03, .06, .14, sd * 1.255, .95, z, 0)); // side marker lamps
    k.trim.push(box(.03, .1, .5, sd * 1.255, .5, -5.2, 0xb01010)); } // rear reflectors
  for (let z = -5.3; z <= 5.35; z += 1.06) for (const x of [1.235, -1.235]) if (!(player && x > 0 && z > 2.3 && z < 3.5)) addP(k, b, box(.05, .96, .1, x, 2.18, z, b));
  if (!player) k.glass.push(box(2.44, .96, 10.85, 0, 2.18, 0, 0));
  k.trim.push(box(.07, .96, .07, 0, 2.18, 5.49, 0x161616), box(.09, .98, .09, 1.21, 2.18, 5.45, 0x161616), box(.09, .98, .09, -1.21, 2.18, 5.45, 0x161616), box(2.4, .06, .07, 0, 1.71, 5.49, 0x161616), box(2.4, .06, .07, 0, 2.65, 5.49, 0x161616));
  k.trim.push(box(2.0, .34, .05, 0, 1.08, 5.52, 0x1a1a1a));
  for (let y = .96; y < 1.22; y += .07) k.chrome.push(box(1.9, .02, .03, 0, y, 5.55, 0));
  k.chrome.push(rbox(2.58, .26, .18, 0, .5, 5.57, 0, .06), rbox(2.58, .26, .18, 0, .5, -5.57, 0, .06));
  for (const s of [1, -1]) {
    k.head.push(cyl(.13, .13, .06, s * .92, .88, 5.54, 0, Math.PI / 2, 0, 0, 16), cyl(.1, .1, .06, s * .62, .88, 5.54, 0, Math.PI / 2, 0, 0, 16));
    k.chrome.push(cyl(.15, .15, .04, s * .92, .88, 5.52, 0, Math.PI / 2, 0, 0, 16));
    k.amber.push(box(.14, .1, .05, s * 1.12, 1.12, 5.53, 0), box(.12, .1, .05, s * 1.12, 1.02, -5.53, 0));
    k.tail.push(box(.22, .16, .05, s * .95, .95, -5.53, 0), box(.22, .16, .05, s * .95, 1.2, -5.53, 0));
    for (const z of [3.7, -3.4]) k.trim.push(box(.3, .42, .03, s * 1.1, .42, z - .74, 0x111111)); // mud flaps
    k.chrome.push(cyl(.028, .028, 7.2, s * 1.08, 3.52, -.6, 0, Math.PI / 2, 0, 0, 6));
    for (const z of [-4.1, -.6, 2.9]) k.chrome.push(cyl(.02, .02, .22, s * 1.08, 3.42, z, 0, 0, 0, 0, 6));
    if (!player) k.trim.push(box(.36, .04, .04, s * 1.42, 2.62, 5.45, 0x222222, 0, s * .35), box(.06, .46, .26, s * 1.6, 2.25, 5.58, 0x141414));
  }
  for (let z = -4.1; z <= 3; z += 1.0) k.chrome.push(cyl(.022, .022, 2.16, 0, 3.52, z, 0, 0, 0, Math.PI / 2, 6));
  for (const x of [-.95, -.6]) k.chrome.push(cyl(.02, .02, 2.95, x, 2.05, -5.6, 0, 0, 0, 0, 6));
  for (let y = .9; y < 3.5; y += .33) k.chrome.push(cyl(.016, .016, .35, -.775, y, -5.6, 0, 0, 0, Math.PI / 2, 6));
  k.trim.push(box(.55, .15, .02, 0, .74, 5.56, 0xf2f2ee), box(.55, .15, .02, 0, 1.32, -5.56, 0xf2f2ee), box(2.3, .5, .03, 0, 2.2, -5.535, 0x1c262d));
  for (let y = .72; y < 1.08; y += .07) k.trim.push(box(1.0, .03, .02, 0, y, -5.56, 0x0c0c0c)); // engine grille at the back
  k.trim.push(box(.9, .02, .03, -.5, 1.75, 5.52, 0x0a0a0a, 0, 0, .12), box(.9, .02, .03, .5, 1.75, 5.52, 0x0a0a0a, 0, 0, -.12), box(2.44, .14, .2, 0, 2.7, 5.45, 0x161616)); // big wipers, visor over the windscreen
}
const busTpl = new Map();
function makeBus(liv) { // one model per livery; each bus gets its own destination board
  let T = busTpl.get(liv); if (!T) busTpl.set(liv, T = makeBusModel(liv));
  const g = cloneVeh(T), dm = destMat(Math.floor(rnd() * DESTS.length)); g.children.forEach(o => { if (destMats.includes(o.material)) o.material = dm; }); return g;
}
function makeBusModel(liv) {
  const k = kit(); busExterior(k, liv, false);
  for (const [z, w] of [[3.7, .3], [-3.4, .42]]) for (const s of [1, -1]) addWheel(k, s * 1.06, .52, z, .52, w);
  const g = assemble(k); const dm = destMat(Math.floor(rnd() * DESTS.length));
  const fd = new THREE.Mesh(new THREE.PlaneGeometry(1.9, .42), dm); fd.position.set(0, 2.95, 5.535); g.add(fd);
  const rd = fd.clone(); rd.position.z = -5.535; rd.rotation.y = Math.PI; g.add(rd);
  g.add(blob(3.4, 12.4)); return g;
}
const vehicles = [];
// suspension & wheels: nose dives under braking, squats when pulling away, leans out of turns, bobs on the road
function animVeh(o, mesh, speed, h, dt, kind) {
  const ud = mesh.userData; if (!ud.body) return;
  if (!ud.beam && kind !== 'cow' && kind !== 'bicycle') { const L = o.len || 4.5, two = kind === 'scooter' ? 1.3 : kind === 'auto' ? 1.8 : 2.3; ud.beam = beamMesh(two * 1.25, kind === 'scooter' ? 9 : 15, L / 2 + (kind === 'scooter' ? 4.5 : 7.5)); mesh.add(ud.beam); }
  const acc = (speed - (o.pv ?? speed)) / Math.max(dt, 1e-3); o.pv = speed; o.acc = (o.acc || 0) + (acc - (o.acc || 0)) * Math.min(1, dt * 5);
  const yr = wrapA(h - (o.ph_ ?? h)) / Math.max(dt, 1e-3); o.ph_ = h; o.yr = (o.yr || 0) + (yr - (o.yr || 0)) * Math.min(1, dt * 6);
  const lat = speed * o.yr, soft = kind === 'bus' ? 1.4 : kind === 'auto' ? 1.6 : 1;
  { const w = kind === 'bus' ? 6 : 8.5, K = w * w, Cd = 2 * .42 * w, pT = clamp(-o.acc * .01 * soft, -.055, .055), h2 = Math.min(dt, .04); o.pitch = o.pitch || 0; o.pV = (o.pV || 0) + (K * (pT - o.pitch) - Cd * (o.pV || 0)) * h2; o.pitch += o.pV * h2; } // springs: it dives, squats and settles
  o.dist = (o.dist || 0) + speed * dt;
  if (kind === 'scooter') { mesh.rotation.z = (mesh.rotation.z || 0) + (clamp(-lat * .09, -.45, .45) - mesh.rotation.z) * Math.min(1, dt * 5); ud.body.rotation.x = o.pitch * .5; }
  else { const w = kind === 'bus' ? 5.5 : 8, rT = clamp(lat * .013 * soft, -.07, .07), h2 = Math.min(dt, .04); o.roll = o.roll || 0; o.rV = (o.rV || 0) + (w * w * (rT - o.roll) - 2 * .4 * w * (o.rV || 0)) * h2; o.roll += o.rV * h2; ud.body.rotation.set(o.pitch, 0, o.roll); }
  ud.body.position.y = Math.sin(o.dist * 1.7) * .012 * Math.min(1, speed / 6) + Math.sin(o.dist * .53 + 1) * .008 * Math.min(1, speed / 6);
  const wb = kind === 'bus' ? 7.1 : kind === 'auto' ? 1.85 : kind === 'scooter' ? 1.17 : 2.7, st = clamp(Math.atan(wb * o.yr / Math.max(speed, 1.5)), -.55, .55);
  for (const w of ud.wheels) { w.spin.rotation.x += speed * dt / w.r; if (w.front) w.steer.rotation.y += (st - w.steer.rotation.y) * Math.min(1, dt * 8); }
}
function buildTraffic() {
  // links → network
  links = D.links.map(([a, b, ow, w, f]) => { const p = V(f); return { a, b, ow, w: Math.max(w, ow ? 8 : 7), p, c: cumul(p) }; }).filter(l => l.c[l.c.length - 1] > 2);
  jAdj = [];
  links.forEach((l, i) => { l.len = l.c[l.c.length - 1]; (jAdj[l.a] ||= []).push({ i, dir: 1 }); if (!l.ow) (jAdj[l.b] ||= []).push({ i, dir: -1 }); });
  const types = [];
  for (let i = 0; i < 8; i++) types.push('bus'); for (let i = 0; i < 22; i++) types.push('car'); for (let i = 0; i < 18; i++) types.push('auto'); for (let i = 0; i < 14; i++) types.push('scooter');
  for (let i = 0; i < 4; i++) types.push('lorry'); for (let i = 0; i < 2; i++) types.push('tanker'); for (let i = 0; i < 4; i++) types.push('mini'); for (let i = 0; i < 3; i++) types.push('schoolvan'); for (let i = 0; i < 2; i++) types.push('ambulance');
  if (busyXZ().some(sp => sp.x > bounds[0] && sp.x < bounds[2] && sp.z > bounds[1] && sp.z < bounds[3])) { for (let i = 0; i < 8; i++) types.push('car'); for (let i = 0; i < 9; i++) types.push('auto'); for (let i = 0; i < 10; i++) types.push('scooter'); } // busy spots draw more traffic
  types.push(...rareTypes()); // the vehicles only some places have
  const carCols = [0xffffff, 0xd9d9d9, 0x9aa3ab, 0x1f1f1f, 0xb3121b, 0x1f4fa0, 0x8b8b8b, 0xe8e2d0, 0x5a2a2a, 0x2b6b4f];
  const long = links.filter(l => l.len > 25);
  for (const t of types) {
    let mesh, len, hw, vmax;
    let priv = false; if (t === 'bus') { const lv = pick(BUSLIV); priv = lv !== BUSLIV[0]; mesh = makeBus(lv); len = 11; hw = 1.25; vmax = priv ? 11.5 : 10; }
    else if (t === 'car') { const ty = pick(['hatch', 'hatch', 'sedan', 'suv']); mesh = makeCar(pick(carCols), ty); len = ty === 'hatch' ? 3.9 : 4.5; hw = .9; vmax = 12; }
    else if (t === 'auto') { mesh = makeAuto(); len = 2.6; hw = .7; vmax = 8.5; }
    else if (t === 'lorry' || t === 'tanker') { mesh = makeHeavy(t, Math.floor(rnd() * 12)); len = 7.7; hw = 1.2; vmax = 9; }
    else if (t === 'mini') { mesh = makeHeavy('mini', Math.floor(rnd() * 8)); len = 3.9; hw = .78; vmax = 10; }
    else if (t === 'schoolvan') { mesh = makeHeavy('van', 0); len = 3.95; hw = .82; vmax = 10.5; }
    else if (RARE[t]) { mesh = t === 'elelorry' ? makeEleLorry() : makeRare(t); [len, hw, vmax] = RARE[t]; }
    else if (t === 'ambulance') { const a = makeAmbulance(); mesh = a.mesh; mesh.userData.flash = a.flash; len = 5.4; hw = 1; vmax = 13; }
    else { mesh = makeScooter(pick([0xe8e2d6, 0x2b2b2b, 0x1f4fa0, 0xb3121b, 0x7a7a7a, 0xc9c9c9])); len = 1.8; hw = .4; vmax = 11; }
    const v = { t, mesh, len, hw, priv, vmax: vmax * (.8 + rnd() * .35), speed: 0, x: 0, z: 0, h: 0, stuck: 0, ghost: 0, heavy: t === 'lorry' || t === 'tanker' || t === 'decker' || t === 'elelorry' || t === 'trailer', wb: t === 'lorry' || t === 'tanker' || t === 'elelorry' ? 4.3 : t === 'decker' ? 6.6 : t === 'trailer' ? 6.3 : t === 'shuttle' ? 3.7 : t === 'jeep' || t === 'amby' || t === 'fishvan' ? 2.4 : t === 'mini' || t === 'schoolvan' ? 2.5 : t === 'ambulance' ? 3.2 : 0, onCall: t === 'ambulance' && rnd() < .6 };
    let tries = 0;
    do { const l = pick(long); v.link = links.indexOf(l); v.dir = l.ow ? 1 : (rnd() < .5 ? 1 : -1); v.s = rnd() * l.len; placeVeh(v, 0); tries++; }
    while (tries < 30 && (Math.hypot(v.x - route[0][0], v.z - route[0][1]) < 40 || vehicles.some(o => Math.hypot(o.x - v.x, o.z - v.z) < 14)));
    v.h = v.th; mesh.position.set(v.x, 0, v.z); mesh.rotation.y = v.h;
    root.add(mesh); vehicles.push(v);
  }
}
// the middle of the vehicle's own (left) lane, measured from the road's centre line: never on a painted lane line
// (wide two-way roads have two lanes each way, dashed at a quarter of the width; one-way roads of 7 m and more have two lanes, dashed down the middle)
function laneBase(l) { return l.ow ? (l.w >= 7 ? l.w / 4 : Math.min(1, l.w / 2 - 1.2)) : l.w >= 12 ? l.w * .375 : Math.min(l.w * .25, 3); }
function laneOff(l, v) { const b = laneBase(l), edge = l.w / 2 - (v.hw || .9) - .35; // scooters and autos keep further left, where there is room
  return Math.max(b, Math.min(b + (v.t === 'scooter' || v.t === 'auto' ? .7 : v.t === 'cow' || v.t === 'cart' ? 1.4 : 0), edge)); }
function placeVeh(v, dt) {
  const l = links[v.link], u = v.dir > 0 ? v.s : l.len - v.s;
  let [x, z, tx, tz] = along(l.p, l.c, u); if (v.dir < 0) { tx = -tx; tz = -tz; }
  const off = laneOff(l, v) + (v.yo || 0) + (v.ov || 0);
  v.x = x + tz * off; v.z = z - tx * off; v.th = Math.atan2(tx, tz);
}
function lanePoint(v, s) { // a point on the vehicle's lane s metres along, running on into the next road if already chosen
  let l = links[v.link], dir = v.dir, ss = s;
  if (ss > l.len && v.next) { ss -= l.len; dir = v.next.dir; l = links[v.next.i]; }
  ss = clamp(ss, 0, l.len); const u = dir > 0 ? ss : l.len - ss;
  let [x, z, tx, tz] = along(l.p, l.c, u); if (dir < 0) { tx = -tx; tz = -tz; }
  const off = laneOff(l, v) + (v.yo || 0) + (v.ov || 0);
  let px = x + tz * off, pz = z - tx * off;
  const F = (l.fit ||= fitLink(l))[dir > 0 ? 0 : 1]; // keep inside the real carriageway: the traffic network's widths are only rough
  if (F) { const k = clamp(u / 10, 0, F.length / 3 - 1.001), i = Math.floor(k), f = k - i, a = i * 3, b = a + 3;
    if (F[a + 2] > 0 && F[b + 2] > 0) { const cx = F[a] + (F[b] - F[a]) * f, cz = F[a + 1] + (F[b + 1] - F[a + 1]) * f, hwR = F[a + 2] + (F[b + 2] - F[a + 2]) * f, nx = tz, nz = -tx;
      const d = (px - cx) * nx + (pz - cz) * nz, lim = Math.max(0, hwR - (v.hw || .9) - .3), dc = clamp(d, -lim, lim); if (dc !== d) { px += nx * (dc - d); pz += nz * (dc - d); } } }
  return [px, pz];
}
// for each direction of a link, every 10 m: the centre and half-width of the real road its lane lies on (or 0 where none fits)
let roadGrid = null;
function fitLink(l) {
  if (!roadGrid) { roadGrid = new Map(); roadsP.forEach((r, ri) => { for (let k = 0; k + 1 < r.p.length; k++) { const a = r.p[k], b = r.p[k + 1];
      for (let gx = Math.floor(Math.min(a[0], b[0]) / 25); gx <= Math.floor(Math.max(a[0], b[0]) / 25); gx++) for (let gz = Math.floor(Math.min(a[1], b[1]) / 25); gz <= Math.floor(Math.max(a[1], b[1]) / 25); gz++) { const key = gx * 100003 + gz; let c = roadGrid.get(key); if (!c) roadGrid.set(key, c = []); c.push(ri, k); } } }); }
  const out = [];
  for (const dir of [1, -1]) { const n = Math.floor(l.len / 10) + 2, F = new Float32Array(n * 3), base = laneBase(l);
    for (let i = 0; i < n; i++) { const u = Math.min(l.len, i * 10); let [x, z, tx, tz] = along(l.p, l.c, u); if (dir < 0) { tx = -tx; tz = -tz; } const px = x + tz * base, pz = z - tx * base;
      let best = null; const gx0 = Math.floor(px / 25), gz0 = Math.floor(pz / 25);
      for (let gx = gx0 - 1; gx <= gx0 + 1; gx++) for (let gz = gz0 - 1; gz <= gz0 + 1; gz++) { const c = roadGrid.get(gx * 100003 + gz); if (!c) continue;
        for (let q = 0; q < c.length; q += 2) { const r = roadsP[c[q]], a = r.p[c[q + 1]], b = r.p[c[q + 1] + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < .5) continue;
          if (Math.abs((dx * tx + dz * tz) / L) < .8) continue; // only roads running the same way as the lane
          const t = clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / (L * L), 0, 1), cx = a[0] + dx * t, cz = a[1] + dz * t, d = Math.hypot(px - cx, pz - cz);
          if (d < 9 && (!best || d < best.d)) best = { d, cx, cz, hw: r.w / 2 }; } }
      if (best) { F[i * 3] = best.cx; F[i * 3 + 1] = best.cz; F[i * 3 + 2] = best.hw; } }
    out.push(F); }
  return out; }
function chooseNext(v) {
  const l = links[v.link], j = v.dir > 0 ? l.b : l.a;
  let opts = (jAdj[j] || []).filter(o => o.i !== v.link);
  if (!opts.length) return null; // a dead end of the traffic network (the map's edge, or the end of a mapped road): no turning round on the spot
  { const gentle = opts.filter(o => turnAngle(v, o) < 2.5); if (gentle.length) opts = gentle; } // no hairpin back the way it came while there is a proper way on
  const wsum = opts.reduce((s, o) => s + links[o.i].w, 0); let r = rnd() * wsum, ch = opts[0];
  for (const o of opts) { r -= links[o.i].w; if (r <= 0) { ch = o; break; } }
  return ch;
}
function turnAngle(v, ch) { // how sharp is the turn from the end of this link into the next one
  const a = links[v.link], b = links[ch.i], pa = a.p, pb = b.p;
  const e0 = v.dir > 0 ? [pa[pa.length - 2], pa[pa.length - 1]] : [pa[1], pa[0]], s0 = ch.dir > 0 ? [pb[0], pb[1]] : [pb[pb.length - 1], pb[pb.length - 2]];
  return Math.abs(wrapA(Math.atan2(e0[1][0] - e0[0][0], e0[1][1] - e0[0][1]) - Math.atan2(s0[1][0] - s0[0][0], s0[1][1] - s0[0][1])));
}
function nextLink(v) {
  if (v.next) { const ch = v.next, l = links[v.link]; v.next = null; v.s -= l.len; v.link = ch.i; v.dir = ch.dir; v.s = clamp(v.s, 0, links[ch.i].len); return; }
  const l = links[v.link], j = v.dir > 0 ? l.b : l.a;
  let opts = (jAdj[j] || []).filter(o => o.i !== v.link);
  if (!opts.length) { v.s = l.len - .05; v.dead = true; return; } // a dead end: it stops there (and goes elsewhere once nobody is looking) instead of spinning round over the kerb or turning the wrong way up a one-way road
  const wsum = opts.reduce((s, o) => s + links[o.i].w, 0); let r = rnd() * wsum, ch = opts[0];
  for (const o of opts) { r -= links[o.i].w; if (r <= 0) { ch = o; break; } }
  v.s -= l.len; v.link = ch.i; v.dir = ch.dir; v.s = clamp(v.s, 0, links[ch.i].len);
}
// oriented-rectangle overlap (separating axis test) between two vehicles
function obbHit(a, b, pad = .25) {
  const dx = b.x - a.x, dz = b.z - a.z; if (dx * dx + dz * dz > 225) return false;
  const ax = [Math.sin(a.h), Math.cos(a.h)], ay = [ax[1], -ax[0]], bx = [Math.sin(b.h), Math.cos(b.h)], by = [bx[1], -bx[0]];
  const ea = [a.len / 2 + pad, a.hw + pad], eb = [b.len / 2, b.hw];
  for (const ax2 of [ax, ay, bx, by]) {
    const d = Math.abs(dx * ax2[0] + dz * ax2[1]);
    const ra = ea[0] * Math.abs(ax[0] * ax2[0] + ax[1] * ax2[1]) + ea[1] * Math.abs(ay[0] * ax2[0] + ay[1] * ax2[1]);
    const rb = eb[0] * Math.abs(bx[0] * ax2[0] + bx[1] * ax2[1]) + eb[1] * Math.abs(by[0] * ax2[0] + by[1] * ax2[1]);
    if (d > ra + rb) return false;
  }
  return true;
}
function respawnVeh(v) {
  const long = links.filter(l => l.len > 25);
  const sp = busyHere.find(q => Math.hypot(q.x - bus.x, q.z - bus.z) < q.r + 600), near = sp && rnd() < .6 ? long.filter(l => { const m = l.p[l.p.length >> 1]; return Math.hypot(m[0] - sp.x, m[1] - sp.z) < sp.r + 120; }) : null; // near a busy spot, much of the traffic heads there
  for (let t = 0; t < 40; t++) { const l = near && near.length && t < 25 ? pick(near) : pick(long); v.link = links.indexOf(l); v.dir = l.ow ? 1 : (rnd() < .5 ? 1 : -1); v.s = rnd() * l.len; placeVeh(v, 0); v.h = v.th;
    if (Math.hypot(v.x - bus.x, v.z - bus.z) > (near && t < 25 ? 70 : 150) && !vehicles.some(o => o !== v && obbHit(v, o, 1.5))) break; }
  v.speed = 0; v.stuck = 0; v.dead = false; v.ov = v.ovT = 0; v.passing = null; v.blockT = 0; v.ex = v.ez = 0; v.rx = v.rz = undefined; v.bx = undefined; v.rh = v.h; v.next = null; v.mesh.position.set(v.x, 0, v.z); v.mesh.rotation.y = v.h;
}
// overlap test on what is actually drawn (vehicles show a smoothed pose slightly off their lane point)
const poseOf = (o) => o.rx !== undefined ? { x: o.rx, z: o.rz, h: o.rh, len: o.len, hw: o.hw } : o;
const hitR = (a, b, pad) => obbHit(poseOf(a), poseOf(b), pad);
// ---------- spatial grids and view tests: each NPC looks only at what is near it, and far or unseen ones are updated less often ----------
function makeGrid(cs) { const m = new Map(), K = (i, j) => (i + 4096) * 8192 + j + 4096; return {
  clear() { for (const a of m.values()) a.length = 0; },
  add(o, x, z) { const k = K(Math.floor(x / cs), Math.floor(z / cs)); let a = m.get(k); if (!a) m.set(k, a = []); a.push(o); },
  near(x, z, r, out) { out.length = 0; const i0 = Math.floor((x - r) / cs), i1 = Math.floor((x + r) / cs), j0 = Math.floor((z - r) / cs), j1 = Math.floor((z + r) / cs);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = m.get(K(i, j)); if (a) for (let n = 0; n < a.length; n++) out.push(a[n]); } return out; } }; }
const vehGrid = makeGrid(16), pedGrid = makeGrid(12), vehGridP = makeGrid(8), _nb = [], _nb2 = [], _nb3 = [];
const viewFr = new THREE.Frustum(), _pmV = new THREE.Matrix4(), _sph = new THREE.Sphere();
let lodFrame = 0;
function updateViewFrustum() { camera.updateMatrixWorld(); _pmV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); viewFr.setFromProjectionMatrix(_pmV); lodFrame++; }
function inView(x, z, r = 6) { _sph.center.set(x * S, 0, z * S); _sph.radius = r * S + 2 * S; return viewFr.intersectsSphere(_sph); } // scene units are the world scaled by S
function updateTraffic(dtF) {
  updateViewFrustum(); const dt = dtF;
  const all = vehicles.concat([{ x: bus.x, z: bus.z, h: bus.h, len: VP.len + .1, hw: VP.hw + .05, isBus: true }], specials.map(sp => ({ x: sp.x, z: sp.z, h: sp.h, len: sp.len, hw: 1, speed: sp.v })), blockers.filter(b => b.on));
  vehGrid.clear(); for (const o of all) { const Q = poseOf(o); vehGrid.add(o, Q.x, Q.z); }
  pedGrid.clear(); for (const p of peds) if (p.mode !== 'hide' && !p.inBus) pedGrid.add(p, p.x, p.z);
  for (const v of vehicles) {
    if (v.sleep) { if (!v.away) { v.away = true; v.mesh.visible = false; v.x = v.rx = 1e5 + v.len * 50; v.z = v.rz = 1e5; v.speed = 0; } continue; }
    if (v.away) { v.away = false; v.mesh.visible = true; respawnVeh(v); }
    // far away and out of sight: the same driving, worked out every third frame (with the time that has passed), and no wheel or body animation
    const dB = Math.hypot((v.rx ?? v.x) - bus.x, (v.rz ?? v.z) - bus.z), seen = dB < 60 || inView(v.rx ?? v.x, v.rz ?? v.z, v.len), lod = !seen && dB > 160;
    v.lodDt = (v.lodDt || 0) + dtF; if (lod && (lodFrame + (v.i3 ??= Math.floor(rnd() * 3))) % 3) continue;
    const dt = Math.min(v.lodDt, .15); v.lodDt = 0;
    const P = poseOf(v), fx = Math.sin(P.h), fz = Math.cos(P.h); let block = false, behind = null;
    for (const o of vehGrid.near(P.x, P.z, 32, _nb)) { if (o === v) continue; const Q = poseOf(o), dx = Q.x - P.x, dz = Q.z - P.z; if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue; if (o.face && fx * o.face[0] + fz * o.face[1] < .3) continue; // a gate only stops traffic heading for the track
      const al = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx), gap = (v.len + o.len) / 2 + 2 + v.speed * .9;
      if (al > 0 && al < gap && lat < (v.hw + o.hw + .5)) { block = true; behind = o; break; } }
    // something solid (pole, mast, parked object) right in front: stop
    if (!block) for (const a of [v.len / 2 + 1, v.len / 2 + 2.5 + v.speed * .5]) if (obsAt(P.x + fx * a, P.z + fz * a, v.hw * .7)) { block = true; break; }
    const sb = specials.length ? specialBehind(v.x, v.z, v.h) : null; v.yielding = !!sb;
    v.yo = (v.yo || 0) + ((sb ? 2.2 : v.halt ? 1.1 : 0) - (v.yo || 0)) * Math.min(1, dt * 1.5);
    const lk = links[v.link], line = sigAhead(lk, v.link, v.dir, v.s, v.speed, v.len / 2 + .3);
    v.queued = line !== null || (behind && (behind.queued || behind.isBus && bus.doorOpen));
    for (const p of pedGrid.near(P.x, P.z, 13, _nb2)) { if (p.mode === 'hide' || p.inBus) continue; const dx = p.x - P.x, dz = p.z - P.z; if (Math.abs(dx) > 12 || Math.abs(dz) > 12) continue; const al = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx); if (al > 0 && al < v.len / 2 + 3 && lat < v.hw + .4) { block = true; break; } }
    v.wildB = false; if (!block) for (const a of wild) { if (!a.onRd) continue; const dx = a.x - P.x, dz = a.z - P.z; if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue; const al = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx); if (al > 0 && al < v.len / 2 + a.len / 2 + (a.t === 'elephant' ? 14 : 4) + v.speed && lat < v.hw + a.hw + 1.2) { block = true; v.wildB = true; break; } } // wild animals on the road: everyone stops and waits, well back from elephants
    // overtaking: only past a vehicle that is really stopped (not queuing at a signal), on a straight stretch away from junctions,
    // with the overtaking lane and the oncoming traffic clear for a long way; stay out until well past, then drift back left
    const rx_ = -Math.cos(P.h), rz_ = Math.sin(P.h); // right of travel (the overtaking side in Kerala)
    const laneClear = (right, ahead, back) => { const px = P.x + rx_ * right, pz = P.z + rz_ * right;
      for (const o of all) { if (o === v) continue; const Q = poseOf(o), dx = Q.x - px, dz = Q.z - pz; if (Math.abs(dx) > 90 || Math.abs(dz) > 90) continue;
        const al = dx * fx + dz * fz, lt = Math.abs(dx * fz - dz * fx), oncoming = Q.h !== undefined && Math.cos(Q.h - P.h) < -.3;
        if (lt < v.hw + (o.hw || 1) + .7 && al > -back - (o.len || 4) / 2 && al < ahead + (oncoming ? 45 + (o.speed || 0) * 4 : 0)) return false; }
      for (let t = 2; t < ahead; t += 4) if (obsAt(px + fx * t, pz + fz * t, .8) || inBuilding(px + fx * t, pz + fz * t)) return false;
      return onRoad(px + fx * ahead * .5, pz + fz * ahead * .5, -.5, false); };
    const straight = () => { const l = links[v.link], s0 = v.dir > 0 ? v.s : l.len - v.s, s1 = clamp(s0 + v.dir * 45, 0, l.len);
      const [, , ax, az] = along(l.p, l.c, s0), [, , bx, bz] = along(l.p, l.c, s1); return Math.abs(wrapA(Math.atan2(ax, az) - Math.atan2(bx, bz))) < .2; };
    if (block && behind && !behind.isBus && !behind.queued && (behind.speed || 0) < .5 && line === null && !sb && !lk.ow && lk.w >= 8 && v.s > 15 && lk.len - v.s > 55 && (v.ovT || 0) === 0) {
      v.blockT = (v.blockT || 0) + dt;
      if (v.blockT > (v.t === 'bus' || v.heavy ? 5 : 3)) { const sh = Math.min(3.2, Math.max(2.6, (behind.hw || 1) + v.hw + 1));
        if (straight() && laneClear(sh, behind.len + 35, v.len)) { v.ovT = -sh; v.ovTime = 0; v.passing = behind; } } }
    else if (!block) v.blockT = 0;
    if (v.ovT) { v.ovTime += dt; const ps = v.passing, PQ = ps ? poseOf(ps) : null, past = !PQ || ((PQ.x - P.x) * fx + (PQ.z - P.z) * fz) < -(v.len + (ps.len || 4)) / 2 - 6;
      if (v.ovTime > 2 && past && laneClear(v.ov, 10, v.len + 6)) { v.ovT = 0; v.passing = null; } // well past and the left lane is free: move back
      else if (v.ovTime > 25) { v.ovT = 0; v.passing = null; } }
    v.ov = (v.ov || 0) + clamp((v.ovT || 0) - (v.ov || 0), -dt * .8, dt * .8); // drift across smoothly, never a snap
    if (Math.abs(v.ov) < .02 && !v.ovT) v.ov = 0;
    let target = block ? 0 : v.vmax;
    if (v.jack) target = 0; // someone is getting in: pull up
    if (v.dead) { target = 0; if (farFromView(v.rx ?? v.x, v.rz ?? v.z) || v.stuck > 20) { respawnVeh(v); continue; } }
    if (v.ovT && Math.abs(v.ov - v.ovT) > .6) target = Math.min(target, 4); // ease out into the other lane
    if (v.ovT && Math.abs(v.ov - v.ovT) <= .6 && !block) target = Math.min(v.vmax, 9); // pass at a sensible speed
    const toEnd = lk.len - v.s; if (toEnd < 25) { if (v.next === undefined || v.next === null) { v.next = chooseNext(v); v.turn = v.next ? turnAngle(v, v.next) : 0; }
      if (!v.next) target = Math.min(target, Math.max(0, (toEnd - 1.5) * .6)); // nowhere to go on from here: ease to a stop at the end
      if (v.turn > .3) target = Math.min(target, v.t === 'bus' || v.heavy ? Math.max(2.2, 6 - v.turn * 3) + toEnd * .15 : Math.max(3.2, 9 - v.turn * 4.5) + toEnd * .25); }
    // autos and private buses pull over without warning to pick someone up
    if (!v.halt && (v.t === 'auto' || v.priv) && !block && line === null && !sb && lk.w >= 7 && lk.len - v.s > 30 && v.s > 10 && rnd() < dt * (v.priv ? .012 : .008)) v.halt = (v.priv ? 7 : 4) + rnd() * 8;
    if (v.halt) { target = Math.min(target, Math.abs(v.yo - 1.1) < .3 ? 0 : 3); if (v.speed < .3) { v.halt -= dt; v.stuck = 0; } if (v.halt <= 0) v.halt = 0; }
    target *= (1 - rainAmt * .3) * peakFactor; // everyone drives slower in the rain and in the worst of the rush hour
    if (block && v.t !== 'cow' && v.t !== 'cart' && !v.halt && !v.wildB && !(behind && behind.quiet) && (v.honkT = (v.honkT || 0) + dt) > 2.5 + (v.i7 ??= rnd() * 4)) { v.honkT = 0; v.i7 = rnd() * 5; aiHorn(v.x, v.z, v.t === 'bus'); }
    { const cau = sigCaution(lk, v.link, v.dir, v.s); if (cau) target = Math.min(target, cau); }
    if (v.hitT > 0) { v.hitT -= dt; target = 0; } if (sb) target = Math.min(target, 2.5); if (line !== null) target = Math.min(target, Math.sqrt(2 * 4 * Math.max(0, line - .5)));
    const dv = clamp(target - v.speed, (v.t === 'bus' || v.heavy ? -5 : -8) * dt, (v.t === 'bus' ? 1.2 : v.heavy ? 1.0 : v.t === 'scooter' ? 2.8 : 2) * dt); v.speed += dv;
    v.mesh.userData.tail.emissiveIntensity = (dv < -.5 * dt || v.speed < .3) ? 2.4 : tailIdle;
    if (v.speed < .3 && !v.queued) { v.stuck += dt; if ((v.stuck > 12 && Math.hypot(v.x - bus.x, v.z - bus.z) > 60) || v.stuck > 25) { respawnVeh(v); continue; } } else v.stuck = 0;
    const save = [v.s, v.link, v.dir, v.x, v.z, v.h], rs = [v.rx, v.rz, v.rh, v.fx, v.fz, v.bx, v.bz];
    { const gap = v.rx === undefined ? 0 : Math.hypot(v.x - v.rx, v.z - v.rz), ahd = v.rx === undefined ? 1 : (v.x - v.rx) * Math.sin(v.rh) + (v.z - v.rz) * Math.cos(v.rh); v.s += v.speed * dt * (ahd > 0 ? clamp(1 - (gap - 1.2) / 2.5, 0, 1) : 1.3); } // the lane spot waits for the vehicle, so it never runs off ahead and drags it over the kerb
    if (v.s >= links[v.link].len) nextLink(v);
    placeVeh(v, dt);
    // smooth the pose: absorb the jump when switching roads and let the heading follow the actual path
    if (v.link !== save[1] || v.dir !== save[2]) { v.ex = (v.ex || 0) + (save[3] + Math.sin(save[5]) * v.speed * dt) - v.x; v.ez = (v.ez || 0) + (save[4] + Math.cos(save[5]) * v.speed * dt) - v.z; }
    const k = Math.exp(-dt * 1.8); v.ex = (v.ex || 0) * k; v.ez = (v.ez || 0) * k;
    v.h += wrapA(v.th - v.h) * Math.min(1, dt * 3.2);
    // real steering: a bicycle model. The rear axle only ever rolls forward along the body, the front wheels steer
    // towards a point a little ahead on the lane (pure pursuit), with a steering lock and a steering speed, so nothing slides sideways or creeps backwards
    const wb = v.wb || (v.wb = v.t === 'bus' ? 6.2 : v.t === 'auto' ? 1.9 : v.t === 'scooter' ? 1.2 : 2.6);
    const wasKn = !!v.kn; v.hold = v.dead;
    driveBicycle(v, v.x, v.z, v.th, (ds) => lanePoint(v, v.s + ds), dt);
    if (wasKn && !v.kn && Math.abs(wrapA(v.rh - v.th)) > .6) v.dead = true; // knocked crooked across the road: it stays put (the driver shaken) and is replaced out of sight, never driving off sideways to find its lane
    let rx = v.rx, rz = v.rz;
    // never drive into anything: if the drawn pose now overlaps a vehicle it did not overlap before, undo this step and stop
    if (!v.kn && rs && rs[0] !== undefined) for (const o of vehGrid.near(rx, rz, 17, _nb3)) { if (o === v) continue; const Q = poseOf(o); if (Math.abs(Q.x - rx) > 15 || Math.abs(Q.z - rz) > 15) continue;
      if (!hitR(v, o, .1)) continue; const now = [v.rx, v.rz, v.rh]; [v.rx, v.rz, v.rh] = rs; const before = hitR(v, o, .1), d0 = Math.hypot(Q.x - rs[0], Q.z - rs[1]); [v.rx, v.rz, v.rh] = now; if (before && Math.hypot(Q.x - v.rx, Q.z - v.rz) >= d0 - .01) continue; // already touching: only moving apart is allowed
      [v.rx, v.rz, v.rh, v.fx, v.fz, v.bx, v.bz] = rs; [v.s, v.link, v.dir, v.x, v.z, v.h] = save; v.speed = 0; rx = v.rx; rz = v.rz; break; }
    const shx = Math.sin(v.rh), shz = Math.cos(v.rh), ey0 = CROSS.length ? elevAt(rx, rz, shx, shz) : 0, ey = v.ey === undefined || Math.abs(ey0 - v.ey) > 2.5 ? ey0 : v.ey + (ey0 - v.ey) * Math.min(1, dt * 7); v.ey = ey; v.mesh.position.set(rx, ey, rz); v.mesh.rotation.y = v.rh; /* the body turns with the car (this was lost inside a comment: every car kept the heading it was spawned with). ey is eased, so small steps where ramps overlap don't jolt */
    v.mesh.rotation.x = ey > 0 || v.mesh.rotation.x ? -Math.atan2(elevAt(rx + shx * v.len / 2, rz + shz * v.len / 2, shx, shz) - elevAt(rx - shx * v.len / 2, rz - shz * v.len / 2, shx, shz), v.len) : 0;
    if (seen) animVeh(v, v.mesh, v.speed, v.rh, dt, v.heavy ? 'bus' : v.t); else { v.pv = undefined; v.ph_ = undefined; } // unseen: no wheels or springs to move (restarting cleanly when it comes into view)
    if (v.onCall && v.mesh.userData.flash) { v.fl = (v.fl || 0) + dt; const on = Math.floor(v.fl * 6) % 2; v.mesh.userData.flash.forEach((m, k) => m.emissiveIntensity = (k % 2 === on) ? 6 : .1); } // on a call: lights flashing
  }
}

// ---------- road-over-rail bridges: where a main road crosses the railway it climbs onto an overbridge ----------
const CROSS = []; const BR_H = 7.0, BR_SPAN = 16, BR_RAMP = 140; // ~5% average grade, at most ~7.5%, like the real overbridge approaches
function segX(a, b, c, d) { const r = [b[0] - a[0], b[1] - a[1]], q = [d[0] - c[0], d[1] - c[1]], den = r[0] * q[1] - r[1] * q[0]; if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den; return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + r[0] * t, a[1] + r[1] * t] : null; }
const MAINT = ['trunk', 'primary', 'secondary', 'primary_link', 'secondary_link', 'tertiary'];
// follow the crossing road (whatever OSM way it continues on) for `dist` metres, so the ramp bends with the road
function traceRoad(x, z, tx, tz, dist, segs) {
  const out = []; for (let s = 4; s <= dist; s += 4) {
    let nx = x + tx * 4, nz = z + tz * 4, best = null;
    for (const [a, b] of segs) { const ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez); if (L < .1) continue; const ux = ex / L, uz = ez / L, dt = ux * tx + uz * tz; if (Math.abs(dt) < .82) continue;
      if (Math.abs(nx - a[0]) > L + 8 && Math.abs(nx - b[0]) > L + 8) continue;
      const t = clamp(((nx - a[0]) * ux + (nz - a[1]) * uz), 0, L), px = a[0] + ux * t, pz = a[1] + uz * t, d = Math.hypot(nx - px, nz - pz);
      if (d < 4.5 && (!best || d < best.d)) best = { d, px, pz, ux: ux * Math.sign(dt), uz: uz * Math.sign(dt) }; }
    if (best) { const k = .6; nx += (best.px - nx) * k; nz += (best.pz - nz) * k; tx = tx * .6 + best.ux * .4; tz = tz * .6 + best.uz * .4; const l = Math.hypot(tx, tz); tx /= l; tz /= l; }
    x = nx; z = nz; out.push([x, z, s]); }
  return out;
}
function computeCrossings() {
  const rails = D.rails.map(V), segs = [];
  for (const r of D.roads) { if (r[2] || !MAINT.includes(D.types[r[0]])) continue; const p = V(r[5]); for (let i = 0; i < p.length - 1; i++) segs.push([p[i], p[i + 1]]); }
  for (const r of D.roads) {
    const tn = D.types[r[0]]; if (r[2] || !MAINT.includes(tn)) continue;
    const p = V(r[5]);
    for (let i = 0; i < p.length - 1; i++) for (const rl of rails) for (let j = 0; j < rl.length - 1; j++) {
      const x = segX(p[i], p[i + 1], rl[j], rl[j + 1]); if (!x) continue;
      const L0 = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) || 1, tx0 = (p[i + 1][0] - p[i][0]) / L0, tz0 = (p[i + 1][1] - p[i][1]) / L0;
      if (CROSS.some(c => { const dx = x[0] - c.x, dz = x[1] - c.z; return Math.abs(dx * c.tz - dz * c.tx) < 3 && Math.abs(dx * c.tx + dz * c.tz) < 25 && Math.abs(tx0 * c.tx + tz0 * c.tz) > .9; })) continue; // one deck per carriageway (it may span several tracks)
      const L = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) || 1, tx = (p[i + 1][0] - p[i][0]) / L, tz = (p[i + 1][1] - p[i][1]) / L;
      const fw = traceRoad(x[0], x[1], tx, tz, BR_SPAN + BR_RAMP + 12, segs), bw = traceRoad(x[0], x[1], -tx, -tz, BR_SPAN + BR_RAMP + 12, segs);
      const cl = [...bw.reverse().map(q => [q[0], q[1], -q[2]]), [x[0], x[1], 0], ...fw];
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const q of cl) { x0 = Math.min(x0, q[0]); z0 = Math.min(z0, q[1]); x1 = Math.max(x1, q[0]); z1 = Math.max(z1, q[1]); }
      CROSS.push({ main: true, x: x[0], z: x[1], tx, tz, w: roadW(tn, r[3], r[1]), cl, bb: [x0 - 15, z0 - 15, x1 + 15, z1 + 15], hAt: s => BR_H * rampE(s), open: s => Math.abs(s) < BR_SPAN + 1 });
    }
  }
  junctionDecks(segs); junctionDecks(segs, true); flyDecks();
}
// roads that meet a bridge up on the deck (a junction at the crest) get their own deck: a flat slab between carriageways,
// or a ramp from the junction down to the ground along the road (and beyond, along whatever road it continues on)
function deckFoot(x, z, list) { let best = null; for (const c of list) { if (x < c.bb[0] || x > c.bb[2] || z < c.bb[1] || z > c.bb[3]) continue; const o = onDeck(c, x, z); if (!o || o.d > c.w / 2 + 1.75 || (c.main && c.open(o.s))) continue; const h = c.hAt(o.s); if (h > 1 && (!best || h > best.h)) best = { c, h, o }; } return best; } // a road under the open span passes beneath
function bbOf(cl, m) { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const q of cl) { x0 = Math.min(x0, q[0]); z0 = Math.min(z0, q[1]); x1 = Math.max(x1, q[0]); z1 = Math.max(z1, q[1]); } return [x0 - m, z0 - m, x1 + m, z1 + m]; }
function junctionDecks(segs, pass2) {
  const mains = CROSS.filter(c => !c.fly); if (!mains.length) return;
  for (const r of D.roads) { if (r[2]) continue; const tn = D.types[r[0]]; if (tn === 'service' || tn === 'footway' || tn === 'path') continue;
    const p = V(r[5]), w = roadW(tn, r[3], r[1]), sm = [];
    for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); const n = Math.max(1, Math.ceil(L / 2)); for (let k = 0; k < n; k++) sm.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
    sm.push(p[p.length - 1]); if (sm.length < 2) continue;
    const ft = sm.map(q => deckFoot(q[0], q[1], mains)); if (!ft.some(Boolean)) continue;
    const dirAt = i => { const a = sm[Math.max(0, i - 1)], b = sm[Math.min(sm.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
    const along_ = f => { const [ux, uz] = dirAt(f.i); return Math.abs(ux * f.o.ux + uz * f.o.uz); };
    // stretches running across a deck (not along it) get a slab of their own, so traffic turning across the bridge stays up on it
    if (!pass2) for (let i = 0; i < sm.length; i++) { if (!ft[i] || along_({ ...ft[i], i }) >= .5) continue; let j = i; while (j + 1 < sm.length && ft[j + 1] && along_({ ...ft[j + 1], i: j + 1 }) < .5) j++;
      const a0 = Math.max(0, i - 1), b0 = Math.min(sm.length - 1, j + 1), pts = sm.slice(a0, b0 + 1), h = Math.min(...ft.slice(i, j + 1).map(f => f.h)); i = j; if (pts.length < 2) continue;
      let acc = 0; const cl = pts.map((q, k) => { if (k) acc += Math.hypot(q[0] - pts[k - 1][0], q[1] - pts[k - 1][1]); return [q[0], q[1], acc]; });
      CROSS.push({ plate: true, w, cl, bb: bbOf(cl, 15), hAt: () => h, open: () => true }); }
    if (ft.every(Boolean)) continue;
    for (let i = 0; i < sm.length; i++) { if (ft[i]) continue; let j = i; while (j + 1 < sm.length && !ft[j + 1]) j++;
      const A = i > 0 ? { ...ft[i - 1], i: i - 1 } : null, B = j < sm.length - 1 ? { ...ft[j + 1], i: j + 1 } : null; i = j;
      if (pass2 && !(A && B)) continue; // the second pass only bridges gaps between decks
      if (!pass2 && A && along_(A) > .75) continue; if (!pass2 && B && along_(B) > .75) continue; // the bridge's own road running off its ramp
      if (A && B) { if (pass2 && Math.abs(A.h - B.h) > 2) continue; const pts = sm.slice(A.i, B.i + 1); let acc = 0; const cl = pts.map((q, k) => { if (k) acc += Math.hypot(q[0] - pts[k - 1][0], q[1] - pts[k - 1][1]); return [q[0], q[1], acc]; });
        const hA = A.h, hB = B.h, Lp = acc || 1; CROSS.push({ plate: true, w, cl, bb: bbOf(cl, 15), hAt: s => hA + (hB - hA) * clamp(s / Lp, 0, 1), open: () => true }); continue; } // sloping evenly from one deck to the other
      const J = A || B; if (J.h < 1) continue; const h0 = J.h, R = Math.max(45, BR_RAMP * h0 / BR_H);
      const pts = A ? sm.slice(A.i) : sm.slice(0, B.i + 1).reverse(); let acc = 0; const cl = pts.map((q, k) => { if (k) acc += Math.hypot(q[0] - pts[k - 1][0], q[1] - pts[k - 1][1]); return [q[0], q[1], acc]; });
      if (acc < R + 6) { const q = pts[pts.length - 1], q0 = pts[Math.max(0, pts.length - 4)], L = Math.hypot(q[0] - q0[0], q[1] - q0[1]) || 1; for (const t of traceRoad(q[0], q[1], (q[0] - q0[0]) / L, (q[1] - q0[1]) / L, R + 6 - acc, segs)) cl.push([t[0], t[1], acc + t[2]]); }
      const cut = cl.findIndex(q => q[2] > R + 4); if (cut > 1) cl.length = cut;
      CROSS.push({ branch: true, w, cl, bb: bbOf(cl, 15), hAt: s => s <= 0 ? h0 : s >= R ? 0 : h0 * smooth(1 - s / R), open: () => false });
    }
  }
}
// mapped flyovers: drawn by the road builder; listed here so traffic, people and the bus ride on their decks too
function flyDecks() {
  const ends = new Map(); for (const r of D.roads) if (r[2]) { const p = V(r[5]); for (const q of [p[0], p[p.length - 1]]) { const k = Math.round(q[0]) + ',' + Math.round(q[1]); ends.set(k, (ends.get(k) || 0) + 1); } }
  for (const r of D.roads) { if (!r[2]) continue; const p = V(r[5]), c = cumul(p), L = c[c.length - 1], tn = D.types[r[0]];
    const hAt = flyHeight(D.roads.indexOf(r));
    const cl = p.map((q, i) => [q[0], q[1], c[i]]); CROSS.push({ fly: true, w: roadW(tn, r[3], r[1]), cl, bb: bbOf(cl, 15), hAt: s => s < 0 || s > L ? 0 : hAt(s), open: () => true }); }
}
const smooth = (t) => t * t * (3 - 2 * t);
const rampE = (s) => { s = Math.abs(s); return s < BR_SPAN ? 1 : s < BR_SPAN + BR_RAMP ? smooth(1 - (s - BR_SPAN) / BR_RAMP) : 0; };
// where (x,z) sits on a bridge's centreline: signed distance along it, distance off it, and the direction there
function onDeck(c, x, z) {
  let best = null; const cl = c.cl;
  for (let i = 0; i < cl.length - 1; i++) { const a = cl[i], b = cl[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez) || 1, ux = ex / L, uz = ez / L;
    const t0 = (x - a[0]) * ux + (z - a[1]) * uz, t = clamp(t0, 0, L), d = Math.hypot(x - a[0] - ux * t, z - a[1] - uz * t);
    if (!best || d < best.d) best = { d, s: a[2] + (b[2] - a[2]) * t / L, ux, uz, past: (i === 0 && t0 < 0) || (i === cl.length - 2 && t0 > L) }; }
  return best;
}
// height of the road surface: only along the bridge road itself (pass a heading to make side roads and cross traffic stay on the ground)
function elevAt(x, z, hx, hz, fly = false) { // fly: also ride mapped flyovers (only the player's bus can drive onto one)
  let h = 0, bd = -1, bdist = 1e9; // with a heading, where decks overlap follow the one running most nearly the same way (then the nearest)
  for (const c of CROSS) { if (x < c.bb[0] || x > c.bb[2] || z < c.bb[1] || z > c.bb[3]) continue;
    const o = onDeck(c, x, z); if (!o || o.d > c.w / 2 + 3.3) continue;
    if (hx !== undefined && Math.abs(hx * o.ux + hz * o.uz) < (c.fly ? .85 : c.open(o.s) ? .75 : .5)) continue; // roads crossing beneath a flyover or the span stay down; traffic turning at a deck junction stays up
    if (c.fly && (!fly || o.d > c.w / 2 + .6)) continue;
    if (c.plate && o.past) continue; // a slab between decks counts only along its own length
    const e = c.hAt(o.s); if (hx === undefined) { h = Math.max(h, e); continue; }
    const dt = Math.abs(hx * o.ux + hz * o.uz); if (dt > bd + .05 || (dt > bd - .05 && o.d < bdist)) { h = e; bd = Math.max(bd, dt); bdist = o.d; } }
  return h;
}
const concreteTex = canvasTex(256, 128, (x, w, h) => {
  x.fillStyle = '#b9b4a8'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) { const g = 150 + Math.random() * 60 | 0; x.fillStyle = `rgba(${g},${g - 4},${g - 12},.25)`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  x.strokeStyle = 'rgba(70,66,60,.35)'; x.lineWidth = 2; for (let k = 0; k <= 4; k++) { x.beginPath(); x.moveTo(k * 64, 0); x.lineTo(k * 64, h); x.stroke(); } // panel joints every 3 m
  for (let k = 0; k < 7; k++) { const sx = Math.random() * w, sw = 6 + Math.random() * 18, g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(60,55,45,.0)'); g.addColorStop(.25, 'rgba(60,55,45,.28)'); g.addColorStop(1, 'rgba(60,55,45,.05)'); x.fillStyle = g; x.fillRect(sx, 0, sw, h); } // rain streaks
  x.fillStyle = 'rgba(40,60,30,.25)'; for (let k = 0; k < 40; k++) x.fillRect(Math.random() * w, h - 10 - Math.random() * 14, 4 + Math.random() * 10, 14); // moss at the foot
  x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(0, 0, w, 5); // coping shadow
});
concreteTex.wrapS = concreteTex.wrapT = THREE.RepeatWrapping;
let bridgeOpen = 0;
function buildBridges() { // decks, footways, parapets, retaining walls, girders, piers and street lights for every crossing
  if (!CROSS.some(c => !c.fly)) return;
  const cw = new GB(true), g = new GB(), white = C(0xffffff), shade = C(0xd8d3c8), kerbY = C(0xf2c200), kerbK = C(0x1d1d1d), walkC = C(0xa9a397), soffit = C(0x8d8a83), lamps = [];
  const decks = CROSS.filter(c => !c.fly);
  const onOtherDeck = (c, x, z) => CROSS.some(c2 => c2 !== c && x >= c2.bb[0] - 2 && x <= c2.bb[2] + 2 && z >= c2.bb[1] - 2 && z <= c2.bb[3] + 2 && (() => { const o = onDeck(c2, x, z); return o && !o.past && o.d < c2.w / 2 + .8; })()); // a post there would stand in another deck's lanes
  const joined = (c, x, z) => decks.some(c2 => c2 !== c && x >= c2.bb[0] && x <= c2.bb[2] && z >= c2.bb[1] && z <= c2.bb[3] && (() => { const o = onDeck(c2, x, z); return o && o.d < c2.w / 2 + 1.6 && c2.hAt(o.s) > .6; })()); // inside another deck: leave the edge open
  for (const c of decks) {
    const cl = c.cl, hw = c.w / 2;
    for (let i = 0; i < cl.length - 1; i++) {
      const a = cl[i], b = cl[i + 1], ea = c.hAt(a[2]), eb = c.hAt(b[2]); if (ea < .2 && eb < .2) continue;
      const ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez) || 1, ux = ex / L, uz = ez / L, nx = -uz, nz = ux;
      const P = (q, o, y) => [q[0] + nx * o, y, q[1] + nz * o];
      const span = c.open(a[2]) && c.open(b[2]);
      for (const sd of [-1, 1]) {
        const k0 = sd * hw, k1 = sd * (hw + 1.5), k2 = sd * (hw + 1.75), A = [a, ea], B = [b, eb];
        { const qa = P(a, k1, 0), qb = P(b, k1, 0); if (joined(c, qa[0], qa[2]) || joined(c, qb[0], qb[2])) continue; }
        // where this edge would stand on another carriageway low enough to hit (ramp feet beside the other carriageway, deck junctions), leave it open
        if (Math.min(ea, eb) < 4.6) { let onLane = false; for (const t of [0, .25, .5, .75, 1]) for (const k of [k0 + sd * .3, k1, k2]) { const X = a[0] + ex * t + nx * k, Z = a[1] + ez * t + nz * k; if (onCarriage(X, Z, -.3) || joined(c, X, Z)) onLane = true; } if (onLane) { bridgeOpen++; continue; } }
        // raised footway with a painted kerb
        g.quad(P(a, k0, ea + .22), P(b, k0, eb + .22), P(b, k1, eb + .22), P(a, k1, ea + .22), walkC, 0, 0, 0, 0, true);
        g.vquad(P(a, k0, ea), P(b, k0, eb), P(b, k0, eb + .22), P(a, k0, ea + .22), (i % 2 ? kerbY : kerbK), (i % 2 ? kerbY : kerbK));
        // parapet: inner face, coping, outer face (concrete texture, u along the road, v up)
        const u0 = a[2] / 3, u1 = b[2] / 3;
        cw.vquad(P(a, k1, ea + .22), P(b, k1, eb + .22), P(b, k1, eb + 1.1), P(a, k1, ea + 1.1), white, white, [u0, (ea + .22) / 2.6], [u1, (eb + .22) / 2.6], [u1, (eb + 1.1) / 2.6], [u0, (ea + 1.1) / 2.6]);
        cw.quad(P(a, k1, ea + 1.1), P(b, k1, eb + 1.1), P(b, k2, eb + 1.1), P(a, k2, ea + 1.1), shade, [u0, 1], [u1, 1], [u1, 1], [u0, 1], true);
        const foot = span ? Math.min(ea, eb) - 1.4 : 0; // over the tracks only the deck edge; on the ramps a solid retaining wall to the ground
        { const ya = span ? ea - 1.4 : 0, yb = span ? eb - 1.4 : 0; cw.vquad(P(a, k2, ya), P(b, k2, yb), P(b, k2, eb + 1.1), P(a, k2, ea + 1.1), shade, white, [u0, ya / 2.6], [u1, yb / 2.6], [u1, (eb + 1.1) / 2.6], [u0, (ea + 1.1) / 2.6]); }
        { const q = P(a, k2, 0); if (Math.max(ea, eb) > .5 && !onCarriage(q[0], q[2], .4) && !onOtherDeck(c, q[0], q[2])) addObs(q[0], q[2], .3); } // never a post standing in a lane (roads passing beneath the span)
        if (i % 7 === 0 && Math.max(ea, eb) > 1.2) lamps.push([...P(a, sd * (hw + 1.25), ea + .22), Math.atan2(nx * -sd, nz * -sd)]);
      }
      // the deck underneath the span: a thick slab with three girders, so it reads as a bridge from below
      if (span) { g.quad(P(a, -hw - 1.75, ea - 1.4), P(b, -hw - 1.75, eb - 1.4), P(b, hw + 1.75, eb - 1.4), P(a, hw + 1.75, ea - 1.4), soffit);
        for (const o of [-hw * .6, 0, hw * .6]) for (const sd of [-1, 1]) g.vquad(P(a, o + sd * .35, ea - 2.2), P(b, o + sd * .35, eb - 2.2), P(b, o + sd * .35, eb - 1.4), P(a, o + sd * .35, ea - 1.4), soffit, soffit); }
    }
    // piers at both ends of the span (outside the tracks) with a cross-head beam
    if (c.main) for (const sgn of [-1, 1]) { const s = sgn * (BR_SPAN - 1.2); let q = cl[0]; for (const pt of cl) if (Math.abs(pt[2] - s) < Math.abs(q[2] - s)) q = pt;
      const o = onDeck(c, q[0], q[1]), nx = -o.uz, nz = o.ux, top = BR_H - 2.2;
      for (const l of [-hw * .6, 0, hw * .6]) { const x = q[0] + nx * l, z = q[1] + nz * l, w = .55; const Q = (dx, y, dz) => [x + dx, y, z + dz];
        for (const [p0, p1] of [[[-w, -w], [w, -w]], [[w, -w], [w, w]], [[w, w], [-w, w]], [[-w, w], [-w, -w]]]) cw.vquad(Q(p0[0], 0, p0[1]), Q(p1[0], 0, p1[1]), Q(p1[0], top, p1[1]), Q(p0[0], top, p0[1]), shade, white, [0, 0], [.4, 0], [.4, .9], [0, .9]); }
      const P2 = (l, y, d) => [q[0] + nx * l + o.ux * d, y, q[1] + nz * l + o.uz * d];
      for (const [d0, d1] of [[-.7, .7]]) { cw.vquad(P2(-hw - 1.6, top - .9, d0), P2(hw + 1.6, top - .9, d0), P2(hw + 1.6, top, d0), P2(-hw - 1.6, top, d0), shade, white, [0, .5], [3, .5], [3, .9], [0, .9]);
        cw.vquad(P2(hw + 1.6, top - .9, d1), P2(-hw - 1.6, top - .9, d1), P2(-hw - 1.6, top, d1), P2(hw + 1.6, top, d1), shade, white, [0, .5], [3, .5], [3, .9], [0, .9]); } }
  }
  const wm = new THREE.Mesh(cw.geo(), std({ map: concreteTex, vertexColors: true, roughness: .95, metalness: 0, envMapIntensity: .3, side: THREE.DoubleSide })); wm.castShadow = wm.receiveShadow = true; root.add(wm);
  const m = new THREE.Mesh(g.geo(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.castShadow = m.receiveShadow = true; root.add(m);
  // street lights along the bridge parapets
  const lampG = mergeGeometries([new THREE.CylinderGeometry(.07, .1, 7, 6).translate(0, 3.5, 0), new THREE.BoxGeometry(.08, .08, 1.6).translate(0, 6.9, .75), new THREE.BoxGeometry(.28, .12, .55).translate(0, 6.85, 1.5)]);
  const li = new THREE.InstancedMesh(lampG, new THREE.MeshLambertMaterial({ color: 0x7d8286 }), Math.max(1, lamps.length)); li.count = lamps.length;
  const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), e = new THREE.Euler();
  lamps.forEach(([x, y, z, h], k) => li.setMatrixAt(k, m4.compose(new THREE.Vector3(x, y, z), qq.setFromEuler(e.set(0, h, 0)), new THREE.Vector3(1, 1, 1)))); li.castShadow = true; root.add(li);
}

// ---------- railway: ballast, sleepers, steel rails, overhead electric masts, Thampanoor station and passing trains ----------
const trackTex = canvasTex(64, 64, (x, w, h) => { x.fillStyle = '#7d7468'; x.fillRect(0, 0, w, h); for (let i = 0; i < 260; i++) { x.fillStyle = pick(['#6b6359', '#8f877b', '#5e574f', '#9a9184']); x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  x.fillStyle = '#5a4b3c'; x.fillRect(18, 2, 28, 60); x.fillStyle = '#4a3d31'; x.fillRect(18, 2, 28, 4); });
trackTex.wrapS = trackTex.wrapT = THREE.RepeatWrapping;
let train = null;
function clipToBounds(p) { const out = []; let cur = []; for (const q of p) { if (q[0] > bounds[0] + 3 && q[0] < bounds[2] - 3 && q[1] > bounds[1] + 3 && q[1] < bounds[3] - 3) cur.push(q); else { if (cur.length > 1) out.push(cur); cur = []; } } if (cur.length > 1) out.push(cur); return out; }
function buildRailway() {
  const bal = new GB(true), steel = new GB(), masts = [], wires = [];
  const ballastC = C(0x8a8174), side = C(0x6d665c), railC = C(0x6b6660), railTop = C(0xcfd0cc);
  const lines = D.rails.map(V).flatMap(clipToBounds);
  for (const p of lines) {
    const c = cumul(p), L = c[c.length - 1];
    for (let s = 0; s < L - .2; s += 4) {
      const s1 = Math.min(L, s + 4), [x0, z0, tx0, tz0] = along(p, c, s), [x1, z1, tx1, tz1] = along(p, c, s1);
      const P = (o, y, e) => e ? [x1 - tz1 * o, y, z1 + tx1 * o] : [x0 - tz0 * o, y, z0 + tx0 * o];
      bal.quad(P(-1.45, .32, 0), P(1.45, .32, 0), P(1.45, .32, 1), P(-1.45, .32, 1), C(0xffffff), [0, s / .7], [1, s / .7], [1, s1 / .7], [0, s1 / .7], true);
      for (const sd of [-1, 1]) bal.vquad(P(sd * 2.1, .01, 0), P(sd * 2.1, .01, 1), P(sd * 1.45, .32, 1), P(sd * 1.45, .32, 0), side, ballastC, [0, 0], [0, 0], [0, 0], [0, 0]);
      for (const sd of [-.76, .76]) { steel.quad(P(sd - .04, .5, 0), P(sd + .04, .5, 0), P(sd + .04, .5, 1), P(sd - .04, .5, 1), railTop, 0, 0, 0, 0, true);
        steel.vquad(P(sd - .04, .32, 0), P(sd - .04, .32, 1), P(sd - .04, .5, 1), P(sd - .04, .5, 0), railC, railC); steel.vquad(P(sd + .04, .32, 1), P(sd + .04, .32, 0), P(sd + .04, .5, 0), P(sd + .04, .5, 1), railC, railC); }
    }
    // overhead line masts every 45 m on longer lines (none right under the bridges)
    if (L > 150) { let prev = null;
      for (let s = 10; s < L; s += 45) { const [x, z, tx, tz] = along(p, c, s), mx = x - tz * 3.1, mz = z + tx * 3.1;
        if (CROSS.some(k => Math.hypot(k.x - x, k.z - z) < 22) || inBuilding(mx, mz) || onRoad(mx, mz, .3, false)) { prev = null; continue; }
        masts.push([mx, mz, Math.atan2(tx, tz)]); addObs(mx, mz, .3);
        if (prev) wires.push(prev[0], 5.0, prev[1], x, 5.0, z, prev[0], 6.1, prev[1], x, 6.1, z); prev = [x, z]; } }
  }
  const bm = new THREE.Mesh(bal.geo(), new THREE.MeshLambertMaterial({ map: trackTex, vertexColors: true })); bm.receiveShadow = true; root.add(bm);
  const sm = new THREE.Mesh(steel.geo(), std({ vertexColors: true, roughness: .35, metalness: .8, envMapIntensity: .8 })); root.add(sm);
  const mastG = mergeGeometries([new THREE.BoxGeometry(.28, 7, .2).translate(0, 3.5, 0), new THREE.BoxGeometry(.1, .1, 3.4).translate(0, 6.3, 1.6).rotateY(0), new THREE.BoxGeometry(.08, .08, 3.2).translate(0, 5.2, 1.6), new THREE.CylinderGeometry(.06, .06, .35, 6).translate(0, 5.6, 3.05)]);
  const mi = new THREE.InstancedMesh(mastG, new THREE.MeshLambertMaterial({ color: 0x8e9396 }), Math.max(1, masts.length)); mi.count = masts.length;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  masts.forEach(([x, z, h], i) => mi.setMatrixAt(i, m4.compose(new THREE.Vector3(x, 0, z), q.setFromEuler(e.set(0, h + Math.PI / 2, 0)), new THREE.Vector3(1, 1, 1))));
  mi.castShadow = true; root.add(mi);
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)); root.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x333333, transparent: true, opacity: .7 })));
  buildStation(lines); buildTrain(lines);
}
// a heritage façade texture: arched arcade on the ground floor, arched windows with shutters above (4 bays × 2 floors = 14 m × 11 m)
function arcadeTex(wall, trim, shutter) {
  return canvasTex(512, 256, (x, w, h) => {
    x.fillStyle = wall; x.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * .05})`; x.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
    x.fillStyle = trim; x.fillRect(0, 0, w, 10); x.fillRect(0, 118, w, 12); x.fillRect(0, 246, w, 10);
    for (let b = 0; b < 4; b++) { const ox = b * 128;
      x.fillStyle = trim; x.fillRect(ox, 130, 16, 116); x.fillRect(ox + 112, 130, 16, 116);
      x.fillStyle = trim; x.beginPath(); x.moveTo(ox + 22, 246); x.lineTo(ox + 22, 182); x.arc(ox + 64, 182, 42, Math.PI, 0); x.lineTo(ox + 106, 246); x.fill();
      x.fillStyle = '#2b2622'; x.beginPath(); x.moveTo(ox + 28, 246); x.lineTo(ox + 28, 184); x.arc(ox + 64, 184, 36, Math.PI, 0); x.lineTo(ox + 100, 246); x.fill();
      x.fillStyle = trim; x.beginPath(); x.moveTo(ox + 38, 106); x.lineTo(ox + 38, 50); x.arc(ox + 64, 50, 26, Math.PI, 0); x.lineTo(ox + 90, 106); x.fill();
      x.fillStyle = shutter; x.beginPath(); x.moveTo(ox + 43, 104); x.lineTo(ox + 43, 52); x.arc(ox + 64, 52, 21, Math.PI, 0); x.lineTo(ox + 85, 104); x.fill();
      x.fillStyle = 'rgba(0,0,0,.35)'; for (let k = 0; k < 9; k++) x.fillRect(ox + 44, 58 + k * 5.4, 40, 1.5); x.fillRect(ox + 63, 40, 2, 64);
      x.fillStyle = 'rgba(60,50,40,.25)'; for (let k = 0; k < 3; k++) x.fillRect(ox + 40 + Math.random() * 45, 107, 3, 8 + Math.random() * 14);
    }
  });
}
const clockTex = canvasTex(128, 128, (x) => { x.fillStyle = '#f4efe2'; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.fill(); x.strokeStyle = '#2b2b2b'; x.lineWidth = 6; x.stroke();
  for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283; x.fillStyle = '#222'; x.fillRect(64 + Math.sin(a) * 48 - 3, 64 - Math.cos(a) * 48 - 3, 6, 6); }
  x.lineWidth = 6; x.beginPath(); x.moveTo(64, 64); x.lineTo(64, 28); x.stroke(); x.lineWidth = 4; x.beginPath(); x.moveTo(64, 64); x.lineTo(92, 74); x.stroke(); });
// a two-storey heritage building on a footprint: arcaded walls, cornice, tiled roof, entrance portico with pediment, optional clock tower and name board
function heritage(p, o) {
  const H = o.H || 11, walls = new GB(true), g = new GB(); const n = p.length;
  let A = area(p); if (A > 0) p = p.slice().reverse(); A = Math.abs(A);
  const tex = arcadeTex(o.wall, o.trim, o.shutter || '#3d6b4a'); tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const white = C(0xffffff), plinth = C(o.plinth || 0x6d6258); let u = 0;
  for (let i = 0; i < n; i++) { const a = p[i], c = p[(i + 1) % n], L = Math.hypot(c[0] - a[0], c[1] - a[1]), u0 = u / 14, u1 = (u + L) / 14;
    walls.vquad([a[0], .8, a[1]], [c[0], .8, c[1]], [c[0], H, c[1]], [a[0], H, a[1]], white, white, [u0, .8 / H * 0 + .07], [u1, .07], [u1, 1], [u0, 1]);
    g.vquad([a[0], 0, a[1]], [c[0], 0, c[1]], [c[0], .8, c[1]], [a[0], .8, a[1]], plinth, plinth);
    const nx = -(c[1] - a[1]) / (L || 1), nz = (c[0] - a[0]) / (L || 1), tr = C(o.trimHex || 0xefe4cc);
    g.quad([a[0], H, a[1]], [c[0], H, c[1]], [c[0] + nx * .45, H + .05, c[1] + nz * .45], [a[0] + nx * .45, H + .05, a[1] + nz * .45], tr); // cornice
    g.vquad([a[0] + nx * .45, H - .35, a[1] + nz * .45], [c[0] + nx * .45, H - .35, c[1] + nz * .45], [c[0] + nx * .45, H + .05, c[1] + nz * .45], [a[0] + nx * .45, H + .05, a[1] + nz * .45], tr, tr);
    u += L; }
  const ob = obbOf(p), rect = A / ((ob.u1 - ob.u0) * (ob.v1 - ob.v0)), rc = C(o.roof || 0xa8482a);
  if (rect > .7) keralaRoof(g, ob, H + .4, rc, false);
  else { // tiled roof skirt round the edge with a terrace inside (courtyard buildings)
    const tri = THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q[0], q[1])), []); for (const [a, b, c] of tri) g.tri([p[a][0], H + .1, p[a][1]], [p[b][0], H + .1, p[b][1]], [p[c][0], H + .1, p[c][1]], C(0x9c988f), 0, 0, 0, true);
    for (let i = 0; i < n; i++) { const a = p[i], c = p[(i + 1) % n], L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, nx = -(c[1] - a[1]) / L, nz = (c[0] - a[0]) / L;
      for (let k = 0; k < 3; k++) { const t0 = k / 3, t1 = (k + 1) / 3, o0 = .9 - 3.4 * t0, o1 = .9 - 3.4 * t1, y0 = H - .1 + 2 * t0, y1 = H - .1 + 2 * t1, cc = rc.clone().multiplyScalar(k % 2 ? 1.05 : .93);
        g.quad([a[0] + nx * o0, y0, a[1] + nz * o0], [c[0] + nx * o0, y0, c[1] + nz * o0], [c[0] + nx * o1, y1, c[1] + nz * o1], [a[0] + nx * o1, y1, a[1] + nz * o1], cc); } } }
  // entrance on the wall that faces the nearest road
  let best = null; for (let i = 0; i < n; i++) { const a = p[i], c = p[(i + 1) % n], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 10) continue; const nx = -(c[1] - a[1]) / L, nz = (c[0] - a[0]) / L, mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
    for (const d of [6, 12, 20, 30]) if (onRoad(mx + nx * d, mz + nz * d, 1)) { if (!best || d < best.d || (d === best.d && L > best.L)) best = { d, L, mx, mz, nx, nz, tx: (c[0] - a[0]) / L, tz: (c[1] - a[1]) / L }; break; } }
  if (best) { const { mx, mz, nx, nz, tx, tz } = best, pw = 9, dp = 4.2, P = (s, d, y) => [mx + tx * s + nx * d, y, mz + tz * s + nz * d], tr = C(o.trimHex || 0xefe4cc);
    g.quad(P(-pw / 2, 0, .8), P(pw / 2, 0, .8), P(pw / 2, dp, .8), P(-pw / 2, dp, .8), plinth, 0, 0, 0, 0, true);
    for (const s of [-pw / 2 + .4, -1.4, 1.4, pw / 2 - .4]) { const w = .28; for (const [a0, b0] of [[[-w, -w], [w, -w]], [[w, -w], [w, w]], [[w, w], [-w, w]], [[-w, w], [-w, -w]]]) g.vquad(P(s + a0[0], dp - .4 + a0[1], .8), P(s + b0[0], dp - .4 + b0[1], .8), P(s + b0[0], dp - .4 + b0[1], H - 1.2), P(s + a0[0], dp - .4 + a0[1], H - 1.2), tr, tr); }
    g.quad(P(-pw / 2 - .3, -.1, H - 1.2), P(pw / 2 + .3, -.1, H - 1.2), P(pw / 2 + .3, dp + .3, H - 1.2), P(-pw / 2 - .3, dp + .3, H - 1.2), tr); // entablature
    g.vquad(P(-pw / 2 - .3, dp + .3, H - 2), P(pw / 2 + .3, dp + .3, H - 2), P(pw / 2 + .3, dp + .3, H - 1.2), P(-pw / 2 - .3, dp + .3, H - 1.2), tr, tr);
    g.tri(P(-pw / 2 - .3, dp + .3, H - 1.2), P(pw / 2 + .3, dp + .3, H - 1.2), P(0, dp + .3, H + 1.6), tr); g.tri(P(-pw / 2 - .3, -.1, H - 1.2), P(pw / 2 + .3, -.1, H - 1.2), P(0, -.1, H + 1.6), tr); // pediment
    for (const sd of [-1, 1]) g.quad(P(sd * (pw / 2 + .5), -.2, H - 1.3), P(sd * (pw / 2 + .5), dp + .5, H - 1.3), P(0, dp + .5, H + 1.75), P(0, -.2, H + 1.75), rc);
    if (o.tower) { const tw = 2.6, th = H + 9; for (const [a0, b0] of [[[-tw, -tw], [tw, -tw]], [[tw, -tw], [tw, tw]], [[tw, tw], [-tw, tw]], [[-tw, tw], [-tw, -tw]]]) walls.vquad(P(a0[0], a0[1] - tw - .5, H), P(b0[0], b0[1] - tw - .5, H), P(b0[0], b0[1] - tw - .5, th), P(a0[0], a0[1] - tw - .5, th), white, white, [0, .5], [.37, .5], [.37, 1], [0, 1]);
      const ap = P(0, -tw - .5, th + 4.5); for (const [a0, b0] of [[[-tw - .4, -tw - .4], [tw + .4, -tw - .4]], [[tw + .4, -tw - .4], [tw + .4, tw + .4]], [[tw + .4, tw + .4], [-tw - .4, tw + .4]], [[-tw - .4, tw + .4], [-tw - .4, -tw - .4]]]) g.tri(P(a0[0], a0[1] - tw - .5, th), P(b0[0], b0[1] - tw - .5, th), ap, rc, 0, 0, 0, true);
      for (const [s, d, ry] of [[0, .02, 0]]) { const cm = new THREE.Mesh(new THREE.CircleGeometry(1.3, 24), new THREE.MeshBasicMaterial({ map: clockTex })); const [cx, cy, cz] = P(0, .02, th - 2.2); cm.position.set(cx, cy, cz); cm.rotation.y = Math.atan2(nx, nz); root.add(cm); } }
    if (o.name) { const sign = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.3), new THREE.MeshBasicMaterial({ map: textTex([[o.ml, 44, 50], [o.name.toUpperCase(), 30, 100]], 512, 128, o.signBg || '#7a1d12', '#ffe9b0') }));
      const [sx, sy, sz] = P(0, dp + .32, H - 1.6); sign.position.set(sx, sy, sz); sign.rotation.y = Math.atan2(nx, nz); root.add(sign); } }
  const wm = new THREE.Mesh(walls.geo(), std({ map: tex, vertexColors: true, roughness: .9, metalness: 0, envMapIntensity: .3 })); wm.castShadow = wm.receiveShadow = true; root.add(wm);
  const gm = new THREE.Mesh(g.geo(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); gm.castShadow = gm.receiveShadow = true; root.add(gm);
}
const HERITAGE = [ // matched to the real footprints next to OpenStreetMap labels
  { label: 'University College', R: 45, name: 'University College', ml: 'യൂണിവേഴ്സിറ്റി കോളേജ്', wall: '#b4573c', trim: '#f1e6cf', trimHex: 0xf1e6cf, tower: true },
  { label: 'Kerala University', R: 45, name: 'University of Kerala', ml: 'കേരള സർവകലാശാല', wall: '#a9533b', trim: '#efe2c8', trimHex: 0xefe2c8 },
  { at: [-255, 196], R: 45, name: 'Govt. Ayurveda College', ml: 'ഗവ. ആയുർവേദ കോളേജ്', wall: '#efe3c4', trim: '#fbf7ec', trimHex: 0xfbf7ec, shutter: '#2f5d7a', signBg: '#1d4f2c' },
];
function pickHeritage() { // which footprints get the custom models (skipped by the generic builder)
  const skip = new Map();
  for (const hspec of HERITAGE) { const lab = hspec.label ? D.labels.find(l => l[0] === hspec.label) : null, pt = lab ? [lab[1], lab[2]] : hspec.at; if (!pt) continue;
    let bi = -1, bA = 0; D.buildings.forEach((b, i) => { const f = b[3]; let cx = 0, cz = 0; for (let k = 0; k < f.length; k += 2) { cx += f[k]; cz += f[k + 1]; } cx /= f.length / 2; cz /= f.length / 2;
      if (Math.hypot(cx - pt[0], cz - pt[1]) < hspec.R) { const A = Math.abs(area(V(f))); if (A > bA) { bA = A; bi = i; } } });
    if (bi >= 0) skip.set(bi, hspec); }
  return skip;
}
// ---------- famous places, modelled on their real OpenStreetMap footprints ----------
function solidPoly(p) { bPolys.push(p); hashPoly(bPolys.length - 1, p); }
function polyWalls(g, p, y0, y1, cb, ct) { for (let i = 0; i < p.length; i++) { const a = p[i], c = p[(i + 1) % p.length]; g.vquad([a[0], y0, a[1]], [c[0], y0, c[1]], [c[0], y1, c[1]], [a[0], y1, a[1]], cb, ct || cb); } }
function polyCap(g, p, y, col) { const tri = THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q[0], q[1])), []); for (const [a, b, c] of tri) g.tri([p[a][0], y, p[a][1]], [p[b][0], y, p[b][1]], [p[c][0], y, p[c][1]], col, 0, 0, 0, true); }
function ccw(p) { return area(p) > 0 ? p.slice().reverse() : p.slice(); } // same winding as the generic buildings
function outward(p, i) { const a = p[i], c = p[(i + 1) % p.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; let nx = -(c[1] - a[1]) / L, nz = (c[0] - a[0]) / L; const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2; if (pip(mx + nx * .3, mz + nz * .3, p)) { nx = -nx; nz = -nz; } return { a, c, L, nx, nz, mx, mz, tx: (c[0] - a[0]) / L, tz: (c[1] - a[1]) / L }; }
function roadFace(p, minL = 8) { let best = null; for (let i = 0; i < p.length; i++) { const e = outward(p, i); if (e.L < minL) continue; for (const d of [4, 8, 14, 22, 32, 45]) if (onRoad(e.mx + e.nx * d, e.mz + e.nz * d, 0, false)) { const sc = d - e.L * .15; if (!best || sc < best.sc) best = { ...e, sc, d }; break; } } return best; }
function boardMesh(lines, w, h, bg, fg) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: textTex(lines, 1024, Math.round(1024 * h / w), bg, fg) })); return m; }
function faceBoard(e, lines, w, h, y, bg, fg, out = .25) { const m = boardMesh(lines, w, h, bg, fg); m.position.set(e.mx + e.nx * out, y, e.mz + e.nz * out); m.rotation.y = Math.atan2(e.nx, e.nz); root.add(m); return m; }

// Thampanoor KSRTC Central Bus Station: a five-storey concrete-and-glass terminal over open bus bays
function buildTerminal() {
  const p0 = D.lm2 && D.lm2.terminal; if (!p0) return; const p = ccw(p0);
  const g = new GB(), glass = new GB(), H = 22, conc = C(0xe8e5de), concD = C(0xb9b5ac), dark = C(0x2a2d30), red = C(0xc8102e), gl = C(0x3f7690), glT = C(0x6fa2b8);
  polyWalls(g, p, 0, .5, concD); polyWalls(g, p, .5, 5.2, dark, C(0x45494c)); // the ground floor reads as deep, shaded bus bays
  for (let f = 0; f < 4; f++) { const y = 5.2 + f * 4.2; polyWalls(g, p, y, y + 1.2, conc, conc); polyWalls(glass, p, y + 1.2, y + 4.2, gl, glT); }
  polyWalls(g, p, H - .2, H + 1.1, red, red); polyCap(g, p, H + 1.1, C(0x9d9a92)); // red parapet band of KSRTC
  for (let i = 0; i < p.length; i++) { const e = outward(p, i); if (e.L < 6) continue; const n = Math.floor(e.L / 6); // columns at the bus bays, glass fins on the upper floors
    for (let k = 0; k <= n; k++) { const t = k / Math.max(1, n), x = e.a[0] + (e.c[0] - e.a[0]) * t + e.nx * .3, z = e.a[1] + (e.c[1] - e.a[1]) * t + e.nz * .3;
      g.vquad([x - e.tx * .35, 0, z - e.tz * .35], [x + e.tx * .35, 0, z + e.tz * .35], [x + e.tx * .35, 5.2, z + e.tz * .35], [x - e.tx * .35, 5.2, z - e.tz * .35], concD, conc);
      if (k % 2 === 0) g.vquad([x - e.tx * .12, 5.2, z - e.tz * .12], [x + e.tx * .12, 5.2, z + e.tz * .12], [x + e.tx * .12, H, z + e.tz * .12], [x - e.tx * .12, H, z - e.tz * .12], conc, conc); } }
  const m = new THREE.Mesh(g.geo(), vcDS); m.castShadow = m.receiveShadow = true; root.add(m);
  const gm = new THREE.Mesh(glass.geo(), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .35, metalness: .25 })); envMats.push([gm.material, .6]); root.add(gm);
  solidPoly(p);
  const e = roadFace(p, 20); if (e) {
    faceBoard(e, [['കെ.എസ്.ആർ.ടി.സി. സെൻട്രൽ ബസ് സ്റ്റേഷൻ, തമ്പാനൂർ', 58, 70], ['KSRTC CENTRAL BUS STATION · THAMPANOOR', 50, 170]], Math.min(34, e.L * .8), 3.4, H - 2.4, '#c8102e', '#ffffff', .3);
    // bus bays along that face: a platform canopy and KSRTC buses waiting nose-in
    const P = (s, d, y) => [e.mx + e.tx * s + e.nx * d, y, e.mz + e.tz * s + e.nz * d], cg = new GB(), cc = C(0xd7d3ca), cp = C(0x6b6f73);
    cg.quad(P(-e.L * .4, 0, 4.6), P(e.L * .4, 0, 4.6), P(e.L * .4, 5.5, 4.2), P(-e.L * .4, 5.5, 4.2), cc);
    for (let s = -e.L * .4; s <= e.L * .4 + .1; s += 7) cg.vquad(P(s - .15, 5.2, 0), P(s + .15, 5.2, 0), P(s + .15, 5.2, 4.3), P(s - .15, 5.2, 4.3), cp, cp);
    root.add(new THREE.Mesh(cg.geo(), vcDS));
    for (let s = -e.L * .35; s <= e.L * .35; s += 4.2) { const [bx, , bz] = P(s, 12, 0), [fx, , fz] = P(s, 6.5, 0);
      if (onCarriage(bx, bz, 1.5) || onCarriage(fx, fz, 1.5) || inBuilding(bx, bz)) continue;
      const b = makeBus(BUSLIV[0]); b.position.set((bx + fx) / 2, 0, (bz + fz) / 2); b.rotation.y = Math.atan2(-e.nx, -e.nz); root.add(b);
      for (const t of [-4, 0, 4]) addObs((bx + fx) / 2 - e.nx * t, (bz + fz) / 2 - e.nz * t, 1.3); } } }

// Sree Padmanabhaswamy Temple: the seven-tier east gopuram facing the Padmatheertham tank, and the stone compound wall behind it
function buildGopuram(parts) {
  const [x, z] = D.lm.gopuram, stone = [0xbcae90, 0xae9f80], base = 0x8e877b, gold = 0xe0b23c;
  let W = 28, Dp = 16, y = 0; // W runs north-south (the broad face looks east over the tank), Dp east-west
  parts.push(box(Dp + 2, 1.2, W + 2, x, .6, z, 0x7d776c)); // granite plinth
  parts.push(box(Dp, 7.6, W, x, 1.2 + 3.8, z, base)); y = 8.8;
  for (const sd of [-1, 1]) for (let k = -5; k <= 5; k++) parts.push(box(.5, 6.8, .7, x + sd * (Dp / 2 + .2), 4.8, z + k * 2.4, 0x9c9588)); // pilasters
  parts.push(box(.6, 7.2, 5.6, x + Dp / 2 + .05, 4.8, z, 0x2b2119), box(.3, 6.4, 4.6, x + Dp / 2 + .3, 4.4, z, 0x6b3f22)); // doorway and its teak doors
  parts.push(box(Dp + 1.4, .7, W + 1.4, x, y - .2, z, 0xc9bc9f));
  for (let t = 0; t < 7; t++) { const h = 3.1, w1 = W - 2.6, d1 = Dp - 1.2, col = stone[t % 2];
    const tg = new THREE.CylinderGeometry( // a tapered tier: a square frustum scaled to the tier
      .5 * Math.SQRT2 * .92, .5 * Math.SQRT2, 1, 4, 1).rotateY(Math.PI / 4); tg.scale(Dp, h, W); parts.push(part(tg, x, y + h / 2, z, col));
    parts.push(box(Dp * .92 + .9, .35, W * .92 + .9, x, y + h, z, 0x8f8268)); // cornice
    // little shrine roofs (kudus) along the east and west faces, corner pavilions
    const n = Math.max(3, Math.round(W * .92 / 2.6)); for (let k = 0; k < n; k++) { const zz = z - W * .46 + (k + .5) * W * .92 / n; for (const sd of [-1, 1]) { parts.push(box(1.1, .9, 1.3, x + sd * Dp * .44, y + h + .6, zz, 0xc7b894)); parts.push(part(new THREE.CylinderGeometry(.55, .55, 1.3, 8, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), x + sd * Dp * .44, y + h + 1.05, zz, 0xb7a682)); } }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(box(1.4, 1.2, 1.4, x + sx * Dp * .44, y + h + .75, z + sz * W * .44, 0xd0c19c), cyl(0, .8, .9, x + sx * Dp * .44, y + h + 1.8, z + sz * W * .44, 0xb7a682, 0, Math.PI / 4, 0, 4));
    for (const sd of [-1, 1]) for (let k = -2; k <= 2; k++) parts.push(box(.4, h * .8, .9, x + sd * Dp * .47, y + h * .45, z + k * W * .17, 0x9d8f72)); // niches with figures (dark recesses)
    y += h; W = w1; Dp = d1; }
  // the crowning barrel roof (shala) with seven golden kalasams
  const sh = new THREE.CylinderGeometry(Dp * .42, Dp * .42, W + .6, 16, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2); sh.scale(1, .9, 1); parts.push(part(sh, x, y + .3, z, 0xc2b08a));
  for (const sd of [-1, 1]) parts.push(part(new THREE.CircleGeometry(Dp * .42, 16, 0, Math.PI).rotateY(sd > 0 ? 0 : Math.PI), x, y + .3, z + sd * (W / 2 + .31), 0xa89676));
  for (let k = -3; k <= 3; k++) { const zz = z + k * W / 7.6; parts.push(cyl(.35, .55, .5, x, y + Dp * .38 + .5, zz, gold, 0, 0, 0, 10), part(new THREE.SphereGeometry(.42, 10, 6), x, y + Dp * .38 + 1.0, zz, gold), cyl(0, .16, 1.1, x, y + Dp * .38 + 1.7, zz, gold, 0, 0, 0, 8)); }
  // the gold-clad flag mast (dhwajasthambham) just inside, and the compound wall
  parts.push(cyl(.45, .6, 24, x - 22, 12, z, gold, 0, 0, 0, 12), box(1.6, 1.2, 1.6, x - 22, .6, z, 0x8e877b));
  const wall = [], step = 4, x0 = x - 6, x1 = x - 186, z0 = z - 92, z1 = z + 92;
  const seg = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / step); for (let k = 0; k < n; k++) { const t0 = k / n, t1 = (k + 1) / n, px = ax + (bx - ax) * (t0 + t1) / 2, pz = az + (bz - az) * (t0 + t1) / 2;
    if (onRoad(px, pz, 1.4, false) || inBuilding(px, pz) || (Math.abs(px - x) < 12 && Math.abs(pz - z) < 16)) continue; wall.push([ax + (bx - ax) * t0, az + (bz - az) * t0, ax + (bx - ax) * t1, az + (bz - az) * t1]); } };
  seg(x0, z0, x1, z0); seg(x1, z0, x1, z1); seg(x1, z1, x0, z1); seg(x0, z1, x0, z + 15); seg(x0, z - 15, x0, z0);
  const wg = new GB(), sw = C(0xcdbf9f), swD = C(0x9b8f77), lime = C(0xf2eee4);
  for (const [ax, az, bx, bz] of wall) { const L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L * .7, nz = (bx - ax) / L * .7;
    wg.vquad([ax - nx, 0, az - nz], [bx - nx, 0, bz - nz], [bx - nx, 5.5, bz - nz], [ax - nx, 5.5, az - nz], swD, sw); wg.vquad([bx + nx, 0, bz + nz], [ax + nx, 0, az + nz], [ax + nx, 5.5, az + nz], [bx + nx, 5.5, bz + nz], swD, sw);
    wg.quad([ax - nx, 5.5, az - nz], [bx - nx, 5.5, bz - nz], [bx + nx, 5.5, bz + nz], [ax + nx, 5.5, az + nz], lime); addObs((ax + bx) / 2, (az + bz) / 2, .8); }
  if (wg.p.length) { const m = new THREE.Mesh(wg.geo(), vcDS); m.castShadow = m.receiveShadow = true; root.add(m); }
  // evening: rows of oil lamps glow along the gopuram base
  const lampG = new THREE.InstancedMesh(new THREE.SphereGeometry(.13, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffb347 }), 60), mt = new THREE.Matrix4(); let n = 0;
  for (let k = 0; k < 30; k++) for (const yy of [1.6, 2.4]) mt.makeTranslation(x + 16 / 2 + .6, yy, z - 14 + k * 28 / 29), lampG.setMatrixAt(n++, mt);
  templeLamps = lampG; lampG.visible = false; root.add(lampG); }
let templeLamps = null;

// Napier Museum (1880): Indo-Saracenic, banded red-and-cream brick under steep Kerala tiled roofs with gables and turrets
function buildNapier() {
  const p0 = D.lm2 && D.lm2.napier; if (!p0) return; const p = ccw(p0), H = 8.5;
  const tex = canvasTex(256, 256, (c, w, h) => { const bands = ['#9f3a26', '#e9d6a8', '#9f3a26', '#3b2418', '#9f3a26', '#e9d6a8', '#b0482f'];
    bands.forEach((b, i) => { c.fillStyle = b; c.fillRect(0, i * h / bands.length, w, h / bands.length + 1); });
    c.fillStyle = '#e9d6a8'; for (let k = 0; k < 8; k++) { c.beginPath(); c.moveTo(k * 32, h * .43); c.lineTo(k * 32 + 16, h * .37); c.lineTo(k * 32 + 32, h * .43); c.fill(); } // chevrons
    c.fillStyle = '#2a1a12'; c.fillRect(w * .32, h * .52, w * .36, h * .4); c.beginPath(); c.arc(w * .5, h * .52, w * .18, Math.PI, 0); c.fill(); // arched window
    c.fillStyle = '#e9d6a8'; c.fillRect(w * .3, h * .92, w * .4, h * .05); });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const walls = new GB(true), g = new GB(), white = C(0xffffff); let u = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], c = p[(i + 1) % p.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    walls.vquad([a[0], .6, a[1]], [c[0], .6, c[1]], [c[0], H, c[1]], [a[0], H, a[1]], white, white, [u / 5, 0], [(u + L) / 5, 0], [(u + L) / 5, 1], [u / 5, 1]); u += L; }
  polyWalls(g, p, 0, .6, C(0x6d6258));
  const ob = obbOf(p); keralaRoof(g, ob, H + .3, C(0x8f3b22), false);
  // corner turrets with pointed tiled caps, and a taller entrance tower with a carved gable
  const cu = (ob.u0 + ob.u1) / 2, cv = (ob.v0 + ob.v1) / 2;
  for (const [uu, vv] of [[ob.u0, ob.v0], [ob.u0, ob.v1], [ob.u1, ob.v0], [ob.u1, ob.v1]]) { const [tx, tz] = ob.W(cu + (uu - cu) * .97, cv + (vv - cv) * .97), parts = [];
    parts.push(cyl(1.6, 1.8, H + 4, tx, (H + 4) / 2, tz, 0xa8432e, 0, 0, 0, 8), cyl(2.1, 2.1, .4, tx, H + 4, tz, 0xe9d6a8, 0, 0, 0, 8), cyl(0, 2.3, 4.2, tx, H + 6.3, tz, 0x7d3220, 0, 0, 0, 8), cyl(.05, .12, 1.4, tx, H + 9, tz, 0xd4af37));
    root.add(model(parts)); }
  const e = roadFace(p, 10); if (e) { const parts = []; // local: x along the face, z out of it
    parts.push(box(9, H + 7, 6, 0, (H + 7) / 2, 0, 0xa8432e)); const roof = new THREE.ConeGeometry(6.4, 7, 4).rotateY(Math.PI / 4); roof.scale(1, 1, .75); parts.push(part(roof, 0, H + 10.5, 0, 0x7d3220));
    parts.push(box(9.4, .5, 6.4, 0, H + 7, 0, 0xe9d6a8), box(9.2, .35, 6.2, 0, H + 3, 0, 0x3b2418), box(3.4, 5, .3, 0, 2.5, 3.05, 0x2a1a12));
    const tm = model(parts); tm.position.set(e.mx + e.nx * 2.5, 0, e.mz + e.nz * 2.5); tm.rotation.y = Math.atan2(e.nx, e.nz); root.add(tm);
    addObs(e.mx + e.nx * 2.5, e.mz + e.nz * 2.5, 3.5);
    faceBoard(e, [['നേപ്പിയർ മ്യൂസിയം', 58, 70], ['NAPIER MUSEUM', 56, 170]], 7, 1.6, 3.4, '#5b2e1a', '#ffe9b0', 2.5 + 3.3); }
  const wm = new THREE.Mesh(walls.geo(), std({ map: tex, vertexColors: true, roughness: .9, metalness: 0, envMapIntensity: .3 })); wm.castShadow = wm.receiveShadow = true; root.add(wm);
  const gm = new THREE.Mesh(g.geo(), vcDS); gm.castShadow = gm.receiveShadow = true; root.add(gm); solidPoly(p); }

// the zoo: paddocks with deer, zebra, giraffe, rhino and big cats, hippos in the lake and egrets wheeling over it
const zooAnimals = []; let zooBirds = null, zooC = null;
function animalModel(kind) {
  const g = new THREE.Group(), M = (c) => new THREE.MeshLambertMaterial({ color: c }), add = (geo, c, x, y, z) => { const m = new THREE.Mesh(geo, M(c)); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  const S = { deer: [1.4, .55, .9, .45, 0xa86b34, 0x5a3a1c], zebra: [2.1, .8, 1.3, .6, 0xf2f2ee, 0x1a1a1a], giraffe: [2.0, .8, 2.6, .55, 0xd9a44a, 0x7a4a1c], rhino: [3.2, 1.5, 1.0, 1.4, 0x8a8580, 0x6a655f], tiger: [2.0, .65, .9, .55, 0xd9822b, 0x1a1a1a], lion: [2.0, .7, .95, .6, 0xc9a060, 0x7a5220], hippo: [3.4, 1.6, .7, 1.5, 0x7d6a6a, 0x5d4a4a], elephant: [3.6, 2.0, 1.6, 1.9, 0x8a8783, 0x6b6864] }[kind];
  const [L, Hb, leg, W, c1, c2] = S; const body = add(new THREE.BoxGeometry(W, Hb, L), c1, 0, leg + Hb / 2, 0);
  if (kind === 'zebra' || kind === 'tiger') for (let k = -3; k <= 3; k++) add(new THREE.BoxGeometry(W + .02, Hb * .9, .12), c2, 0, leg + Hb / 2, k * L / 8);
  const legs = []; for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const lg = new THREE.Group(); lg.position.set(sx * W * .32, leg, sz * L * .36); const m = new THREE.Mesh(new THREE.BoxGeometry(W * .22, leg, W * .22).translate(0, -leg / 2, 0), M(c2)); lg.add(m); g.add(lg); legs.push(lg); }
  const neck = new THREE.Group(); neck.position.set(0, leg + Hb * .8, L / 2 - .1); g.add(neck);
  const nl = kind === 'giraffe' ? 2.4 : kind === 'deer' ? .7 : kind === 'zebra' ? .8 : .35;
  const nm = new THREE.Mesh(new THREE.BoxGeometry(W * .35, nl, W * .4).translate(0, nl / 2, 0), M(c1)); nm.rotation.x = kind === 'giraffe' ? .25 : .7; neck.add(nm);
  const head = new THREE.Mesh(new THREE.BoxGeometry(W * .45, W * .45, W * .8), M(kind === 'lion' ? 0x8a5a24 : c1)); head.position.set(0, nl * Math.cos(nm.rotation.x), nl * Math.sin(nm.rotation.x) + W * .25); neck.add(head);
  if (kind === 'lion') { const mane = new THREE.Mesh(new THREE.SphereGeometry(W * .55, 8, 6), M(0x6b4218)); mane.position.copy(head.position).add(new THREE.Vector3(0, 0, -W * .2)); neck.add(mane); }
  if (kind === 'deer') for (const sx of [-1, 1]) { const an = new THREE.Mesh(new THREE.CylinderGeometry(.02, .04, .6, 4), M(0x4a3420)); an.position.copy(head.position).add(new THREE.Vector3(sx * .12, .35, -.05)); an.rotation.z = sx * .4; neck.add(an); }
  if (kind === 'rhino') { const h = new THREE.Mesh(new THREE.ConeGeometry(.15, .5, 6), M(0xb9b2a5)); h.position.copy(head.position).add(new THREE.Vector3(0, .35, .3)); neck.add(h); }
  if (kind === 'elephant') { const tr = new THREE.Mesh(new THREE.CylinderGeometry(.12, .22, 1.6, 6), M(c1)); tr.position.copy(head.position).add(new THREE.Vector3(0, -.8, .55)); neck.add(tr); for (const sx of [-1, 1]) { const ear = new THREE.Mesh(new THREE.BoxGeometry(.1, 1.1, .9), M(c2)); ear.position.copy(head.position).add(new THREE.Vector3(sx * .55, 0, -.2)); neck.add(ear); } }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(.08, .08, L * .35).translate(0, 0, -L * .17), M(c2)); tail.position.set(0, leg + Hb * .8, -L / 2); tail.rotation.x = .9; g.add(tail);
  g.userData = { legs, neck, tail, len: L }; return g; }
function buildZoo() {
  const Z = D.lm2 && D.lm2.zoo; if (!Z) return; const zp = ccw(Z);
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const q of zp) { x0 = Math.min(x0, q[0]); z0 = Math.min(z0, q[1]); x1 = Math.max(x1, q[0]); z1 = Math.max(z1, q[1]); }
  zooC = [(x0 + x1) / 2, (z0 + z1) / 2];
  const lake = D.lm2.zooLake ? ccw(D.lm2.zooLake) : null, inLake = (x, z) => lake && pip(x, z, lake);
  const ok = (x, z, r) => pip(x, z, zp) && !inLake(x, z) && !onRoad(x, z, r, true) && !inBuilding(x, z) && [[r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dz]) => pip(x + dx, z + dz, zp) && !onRoad(x + dx, z + dz, 1, true) && !inBuilding(x + dx, z + dz) && !inLake(x + dx, z + dz));
  // paddocks: spread out over the open ground of the zoo
  const pads = [], kinds = ['deer', 'zebra', 'giraffe', 'rhino', 'tiger', 'lion', 'deer', 'elephant'];
  if (D.lm2.catFamily) pads.push({ x: D.lm2.catFamily[0], z: D.lm2.catFamily[1], r: 11, kind: 'tiger', forced: true });
  seed = 9090; for (let tr = 0; tr < 600 && pads.length < 8; tr++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0), r = 10 + rnd() * 6;
    if (!ok(x, z, r) || pads.some(q => Math.hypot(q.x - x, q.z - z) < q.r + r + 8)) continue; pads.push({ x, z, r, kind: kinds[pads.length % kinds.length] }); }
  const fg = new GB(), post = C(0x5a4a3a), rail = C(0x8a7a62), moat = C(0x3b6b5a);
  for (const pd of pads) { const n = Math.max(16, Math.round(pd.r * 2.2));
    for (let k = 0; k < n; k++) { const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2, P = (a, y, rr = pd.r) => [pd.x + Math.cos(a) * rr, y, pd.z + Math.sin(a) * rr];
      if (pd.kind === 'tiger' || pd.kind === 'lion') { fg.quad(P(a0, .02, pd.r - 1.6), P(a1, .02, pd.r - 1.6), P(a1, .02, pd.r), P(a0, .02, pd.r), moat); fg.vquad(P(a0, 0, pd.r), P(a1, 0, pd.r), P(a1, 2.6, pd.r), P(a0, 2.6, pd.r), C(0x9b8f77), C(0xcdbf9f)); continue; } // a moat and a stone wall for the big cats
      fg.vquad(P(a0, 0), P(a1, 0), P(a1, .12), P(a0, .12), post, post);
      for (const y of [.55, 1.05]) fg.vquad(P(a0, y), P(a1, y), P(a1, y + .08), P(a0, y + .08), rail, rail);
      const [px, , pz] = P(a0, 0); fg.vquad([px - .06, 0, pz], [px + .06, 0, pz], [px + .06, 1.25, pz], [px - .06, 1.25, pz], post, post); }
    const cnt = { deer: 5, zebra: 3, giraffe: 2, rhino: 1, tiger: 2, lion: 2, elephant: 1 }[pd.kind];
    for (let k = 0; k < cnt; k++) { const m = animalModel(pd.kind), a = rnd() * Math.PI * 2, rr = rnd() * (pd.r - 3.5); const an = { m, pd, x: pd.x + Math.cos(a) * rr, z: pd.z + Math.sin(a) * rr, h: rnd() * 6.28, tx: 0, tz: 0, wait: rnd() * 4, ph: rnd() * 6, sp: pd.kind === 'tiger' || pd.kind === 'lion' ? 1.4 : pd.kind === 'deer' ? 1.2 : .8 };
      an.tx = an.x; an.tz = an.z; m.position.set(an.x, 0, an.z); root.add(m); zooAnimals.push(an); } }
  const fm = new THREE.Mesh(fg.geo(), vcDS); fm.receiveShadow = true; root.add(fm);
  for (const pd of pads) addObs(pd.x, pd.z, 0.01);
  // hippos wallowing in the lake
  if (lake) { let cx = 0, cz = 0; lake.forEach(q => { cx += q[0]; cz += q[1]; }); cx /= lake.length; cz /= lake.length;
    for (let k = 0; k < 3; k++) { const m = animalModel('hippo'), hx = cx + (k - 1) * 5, hz = cz + (k % 2) * 4; if (!pip(hx, hz, lake)) continue; m.position.set(hx, -1.2, hz); m.rotation.y = k * 2; root.add(m); zooAnimals.push({ m, hippo: true, x: hx, z: hz, ph: k * 2.1 }); }
    // egrets: a flock circling low over the water
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, .25, -.55, 0, -.1, 0, 0, -.15, 0, 0, .25, 0, 0, -.15, .55, 0, -.1], 3)); bg.computeVertexNormals();
    zooBirds = new THREE.InstancedMesh(bg, new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }), 14); zooBirds.userData = { cx, cz }; root.add(zooBirds); }
  // the entrance gate with its name board, on the side nearest a road
  const e = roadFace(zp, 12); if (e) { const P = (s, d, y) => [e.mx + e.tx * s + e.nx * d, y, e.mz + e.tz * s + e.nz * d], parts = [];
    for (const s of [-5, 5]) { const [px, , pz] = P(s, 1, 0); parts.push(box(1.6, 6.5, 1.6, px, 3.25, pz, 0xd8cbb0), cyl(0, 1.3, 1.6, px, 7.3, pz, 0x8f3b22, 0, Math.PI / 4, 0, 4)); }
    const [gx, , gz] = P(0, 1, 0); root.add(model(parts));
    const lt = new THREE.Mesh(new THREE.BoxGeometry(11.6, 1.4, 1.2), new THREE.MeshLambertMaterial({ color: 0xd8cbb0 })); lt.position.set(gx, 6.2, gz); lt.rotation.y = Math.atan2(e.nx, e.nz); root.add(lt);
    const bd = boardMesh([['തിരുവനന്തപുരം മൃഗശാല', 60, 70], ['THIRUVANANTHAPURAM ZOO', 56, 170]], 9, 1.9, '#1f5130', '#fff4c2'); bd.position.set(gx + e.nx * .7, 6.2, gz + e.nz * .7); bd.rotation.y = Math.atan2(e.nx, e.nz); root.add(bd);
    for (const s of [-5, 5]) addObs(...P(s, 1, 0).filter((_, i) => i !== 1), .9); } }
function updateZoo(dt, tNow) {
  if (!zooC || Math.min(Math.hypot(zooC[0] - bus.x, zooC[1] - bus.z), Math.hypot(zooC[0] - camWorld().x, zooC[1] - camWorld().z)) > 650) return;
  for (const a of zooAnimals) { const ud = a.m.userData;
    if (a.hippo) { a.m.position.y = -1.15 + Math.sin(tNow * .8 + a.ph) * .08; a.m.rotation.y += Math.sin(tNow * .2 + a.ph) * dt * .1; continue; }
    const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz);
    if (d < .3) { a.wait -= dt; if (a.wait <= 0) { const ang = rnd() * Math.PI * 2, rr = rnd() * (a.pd.r - 3.5); a.tx = a.pd.x + Math.cos(ang) * rr; a.tz = a.pd.z + Math.sin(ang) * rr; a.wait = 2 + rnd() * 7; } }
    const moving = d >= .3, want = Math.atan2(dx, dz); if (moving) { a.h += wrapA(want - a.h) * Math.min(1, dt * 2.5); const v = a.sp * Math.max(0, Math.cos(wrapA(want - a.h))); a.x += Math.sin(a.h) * v * dt; a.z += Math.cos(a.h) * v * dt; a.ph += v * dt * 4; }
    a.m.position.set(a.x, 0, a.z); a.m.rotation.y = a.h;
    ud.legs.forEach((l, i) => l.rotation.x = moving ? Math.sin(a.ph + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * .45 : 0);
    ud.neck.rotation.x = moving ? 0 : .35 + Math.sin(tNow * .7 + a.ph) * .25; // grazing when standing
    ud.tail.rotation.z = Math.sin(tNow * 3 + a.ph) * .4; }
  if (zooBirds) { const { cx, cz } = zooBirds.userData, mt = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    for (let i = 0; i < zooBirds.count; i++) { const a = tNow * .25 + i * .45, r = 22 + (i % 4) * 5, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, y = 7 + Math.sin(tNow + i) * 1.5, fl = Math.sin(tNow * 9 + i) * .5 + .7;
      q.setFromEuler(new THREE.Euler(0, a + Math.PI, 0)); sc.set(fl * 1.1, 1, 1.1); mt.compose(new THREE.Vector3(x, y, z), q, sc); zooBirds.setMatrixAt(i, mt); }
    zooBirds.instanceMatrix.needsUpdate = true; } }

// palaces and museums: Kanakakunnu Palace, Kuthira Malika, the Natural History Museum and the Niyamasabha
function buildPalaces() {
  const L2 = D.lm2 || {}, H = (k, o) => { if (L2[k]) { const p = ccw(L2[k]); solidPoly(p); heritage(p, o); } };
  H('kanakakunnu', { H: 10, wall: '#f4f0e6', trim: '#ffffff', trimHex: 0xffffff, roof: 0x9e4128, shutter: '#2f5d7a', name: 'Kanakakunnu Palace', ml: 'കനകക്കുന്ന് കൊട്ടാരം', signBg: '#5b2e1a' });
  H('kuthira', { H: 8, wall: '#efe7d6', trim: '#5a3a22', trimHex: 0x6b4428, roof: 0x8f3b22, shutter: '#5a3a22', name: 'Kuthira Malika Palace Museum', ml: 'കുതിരമാളിക', signBg: '#5b2e1a' });
  H('natHist', { H: 9, wall: '#b4573c', trim: '#f1e6cf', trimHex: 0xf1e6cf, roof: 0x8f3b22, name: 'Natural History Museum', ml: 'പ്രകൃതി ചരിത്ര മ്യൂസിയം', signBg: '#5b2e1a' });
  H('reptile', { H: 5, wall: '#cfd8b0', trim: '#f4f1e6', trimHex: 0xf4f1e6, roof: 0x7d3220, name: 'Reptile House', ml: 'ഉരഗ ഭവനം', signBg: '#1f5130' });
  H('assembly', { H: 18, wall: '#efe6d2', trim: '#fffaf0', trimHex: 0xfffaf0, roof: 0x9c4a2e, tower: true, name: 'Kerala Legislative Assembly · Niyamasabha', ml: 'കേരള നിയമസഭ', signBg: '#173a6b' }); }
function buildAeroGround(pg, fill) {
  const A = D.aero; A.apron.forEach(f => fill(f, .036, C(0x9b9a93)));
  const strip = (w, f, y, col) => { const p = V(f); for (let i = 0; i + 1 < p.length; i++) { const a = p[i], b = p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * w / 2, nz = (b[0] - a[0]) / L * w / 2;
    pg.quad([a[0] - nx, y, a[1] - nz], [b[0] - nx, y, b[1] - nz], [b[0] + nx, y, b[1] + nz], [a[0] + nx, y, a[1] + nz], col); } };
  const dash = (f, w, y, col, on, off) => { const p = V(f), c = cumul(p), L = c[c.length - 1]; for (let s0 = 10; s0 + on < L - 10; s0 += on + off) { const [x, z, tx, tz] = along(p, c, s0 + on / 2), nx = -tz * w / 2, nz = tx * w / 2, hx = tx * on / 2, hz = tz * on / 2;
    pg.quad([x - hx - nx, y, z - hz - nz], [x + hx - nx, y, z + hz - nz], [x + hx + nx, y, z + hz + nz], [x - hx + nx, y, z - hz + nz], col); } };
  for (const [w, f] of A.taxiway) { strip(w, f, .038, C(0x5b5e60)); dash(f, .5, .041, C(0xf2c230), 6, 0.01); }
  for (const [w, f] of A.runway) { strip(w, f, .04, C(0x3b3e41)); strip(w - 2, f, .041, C(0x45484b)); dash(f, 1, .043, C(0xffffff), 30, 20);
    const p = V(f), c = cumul(p), L = c[c.length - 1]; // threshold bars at both ends
    for (const s0 of [12, L - 12]) { const [x, z, tx, tz] = along(p, c, s0); for (let k = -6; k <= 6; k++) { if (!k) continue; const ox = -tz * k * w / 15, oz = tx * k * w / 15;
      pg.quad([x + ox - tx * 15 - tz * .9, .043, z + oz - tz * 15 + tx * .9], [x + ox + tx * 15 - tz * .9, .043, z + oz + tz * 15 + tx * .9], [x + ox + tx * 15 + tz * .9, .043, z + oz + tz * 15 - tx * .9], [x + ox - tx * 15 + tz * .9, .043, z + oz - tz * 15 - tx * .9], C(0xffffff)); } } }
}
function planeModel(col = 0x1f4fa0) { // a generic twin-engine airliner, ~38 m long (no airline's livery)
  const W = 0xf4f5f6, G = 0xb9bcc0, parts = [];
  parts.push(cyl(2, 2, 30, 0, 4, 0, W, Math.PI / 2, 0, 0, 14), cyl(0, 2, 5, 0, 4, 17.5, W, Math.PI / 2, 0, 0, 14), cyl(2, .5, 7, 0, 4.6, -18.5, W, Math.PI / 2, 0, 0, 12));
  parts.push(box(4.06, .55, 29, 0, 3.6, 0, col), box(4.08, .25, 29, 0, 4.7, 0, 0x22303a)); // cheat line and the row of windows
  parts.push(box(34, .45, 5.5, 0, 2.9, 1.5, G), box(12, .3, 3, 0, 5.2, -19.5, G), box(.45, 7, 4.8, 0, 8.4, -19.3, col));
  for (const sx of [-6.2, 6.2]) parts.push(cyl(1.15, 1.15, 3.8, sx, 2.1, 3.4, 0xd8dade, Math.PI / 2, 0, 0, 12), cyl(.8, .8, .2, sx, 2.1, 5.35, 0x2a2d30, Math.PI / 2, 0, 0, 12));
  for (const [x, z] of [[0, 13], [-2.6, 0], [2.6, 0]]) parts.push(cyl(.18, .18, 2.2, x, 1.1, z, 0x555a5f), cyl(.55, .55, .45, x, .55, z, 0x1a1a1a, 0, 0, Math.PI / 2, 10));
  return model(parts);
}
let airT = 0, airPlane = null, airRW = null;
function buildAirport() {
  const A = D.aero; if (!A || !A.runway.length) return;
  seed = 4242; const cols = [0x1f4fa0, 0xc8102e, 0x0b6e4f, 0xe8a20c, 0x5a2a6b];
  A.stand.forEach((q, i) => { if (i % 2 || q.length < 4) return; const [x0, z0, x1, z1] = q; let h = Math.hypot(x1 - x0, z1 - z0) > 2 ? Math.atan2(x1 - x0, z1 - z0) : rnd() * 6.28;
    if (inBuilding(x0, z0) || onRoad(x0, z0, 8, false)) return; const m = planeModel(pick(cols)); m.position.set(x0, 0, z0); m.rotation.y = h; root.add(m);
    for (const k of [-15, -7, 0, 7, 14]) addObs(x0 + Math.sin(h) * k, z0 + Math.cos(h) * k, 2.4); });
  let best = null; for (const [w, f] of A.runway) { const p = V(f), c = cumul(p); if (!best || c[c.length - 1] > best.L) best = { p, c, L: c[c.length - 1] }; }
  if (best && best.L > 1200) { airRW = best; airPlane = planeModel(0x1f4fa0); airPlane.visible = false; root.add(airPlane); }
}
function updateAirport(dt) { // every couple of minutes a plane rolls down the runway and climbs out over the sea
  if (!airPlane) return; airT = (airT + dt) % 150; const { p, c, L } = airRW, roll = airT - 20;
  if (roll < 0 || Math.hypot(p[0][0] - bus.x, p[0][1] - bus.z) > 4500) { airPlane.visible = false; return; }
  const s = Math.min(.5 * 2.2 * roll * roll, 1e5), sR = L * .55; let x, z, tx, tz;
  if (s <= L) [x, z, tx, tz] = along(p, c, s); else { const [ex, ez, etx, etz] = along(p, c, L); tx = etx; tz = etz; x = ex + tx * (s - L); z = ez + tz * (s - L); }
  if (s > 9000) { airPlane.visible = false; return; }
  const climb = Math.max(0, s - sR), y = climb * Math.tan(7 * Math.PI / 180), pitch = climb > 0 ? Math.min(.16, climb / 300) : 0;
  airPlane.visible = true; airPlane.position.set(x, y, z); airPlane.rotation.set(0, Math.atan2(tx, tz), 0); airPlane.rotateX(-pitch);
}
function buildFamous() { buildAirport(); buildTerminal(); buildNapier(); buildZoo(); buildPalaces(); }
// Thampanoor (Trivandrum Central): a long two-storey station building beside the tracks with a clock tower, platform and canopy
function buildStation(lines) {
  const st = D.lm.station; if (!st) return; let best = null;
  for (const p of lines) { const c = cumul(p); for (let s = 0; s < c[c.length - 1]; s += 5) { const [x, z] = along(p, c, s), d = Math.hypot(x - st[0], z - st[1]); if (!best || d < best.d) best = { d, p, c, s }; } }
  if (!best || best.d > 60) return;
  const [x, z, tx, tz] = along(best.p, best.c, best.s); let nx = tz, nz = -tx; if (nz > 0) { nx = -nx; nz = -nz; } // north side, towards the bus stand
  const g = new GB(), slab = C(0xa39e93), canopy = C(0x6d7478), pillar = C(0x3d4a55);
  const P = (s, d, y) => [x + tx * s + nx * d, y, z + tz * s + nz * d];
  g.quad(P(-70, 2.3, .95), P(70, 2.3, .95), P(70, 8, .95), P(-70, 8, .95), slab, 0, 0, 0, 0, true); g.vquad(P(-70, 2.3, 0), P(70, 2.3, 0), P(70, 2.3, .95), P(-70, 2.3, .95), C(0xf2c200), C(0xf2c200));
  for (let s = -66; s <= 66; s += 8) for (const d of [3.6, 6.8]) { const w = .15; g.vquad(P(s - w, d, .95), P(s + w, d, .95), P(s + w, d, 5.2), P(s - w, d, 5.2), pillar, pillar); }
  g.quad(P(-68, 2, 5.4), P(68, 2, 5.4), P(68, 5.2, 5.0), P(-68, 5.2, 5.0), canopy); g.quad(P(-68, 5.2, 5.0), P(68, 5.2, 5.0), P(68, 8.4, 5.4), P(-68, 8.4, 5.4), canopy);
  const m = new THREE.Mesh(g.geo(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.castShadow = m.receiveShadow = true; root.add(m);
  const real = D.lm2 && D.lm2.station ? ccw(D.lm2.station) : null; // the real station building outline from OpenStreetMap
  const poly = real || [P(-55, 9, 0), P(55, 9, 0), P(55, 25, 0), P(-55, 25, 0)].map(q => [q[0], q[2]]);
  if (!real && poly.some(q => onRoad(q[0], q[1], 0, false))) return;
  bPolys.push(poly); hashPoly(bPolys.length - 1, poly);
  for (const s0 of [-45, 0, 45]) { const [bx, , bz] = P(s0, 4.6, 0), bd = boardMesh([['തിരുവനന്തപുരം സെൻട്രൽ', 60, 70], ['THIRUVANANTHAPURAM CENTRAL', 52, 170]], 5.2, 1.3, '#f5c400', '#111111'); // the yellow Indian Railways platform boards
    bd.position.set(bx, 3.1, bz); bd.rotation.y = Math.atan2(tx, tz) + Math.PI / 2; root.add(bd); const bk = bd.clone(); bk.rotation.y += Math.PI; bk.position.y = 3.1; root.add(bk); }
  heritage(poly, { H: real ? 12.5 : 10, wall: '#c9a77c', trim: '#f6eedb', trimHex: 0xf6eedb, roof: 0xa34a2c, tower: true, name: 'Trivandrum Central', ml: 'തിരുവനന്തപുരം സെൻട്രൽ', signBg: '#173a6b', shutter: '#6b3a2a' });
  for (let s = -50; s <= 50; s += 25) addObs(...P(s, 5.2, 0).filter((_, i) => i !== 1), .4);
}
// a train: electric loco + coaches running in and out of the station
function makeTrainCars(nC, blue = 0x1f4c8f, band = 0xf0e8d2) { // an electric loco and nC coaches
  const cars = [], loco = (() => { const k = kit(), red = 0xb8261e, cream = 0xefe6cf;
    addP(k, red, rbox(3.0, 3.4, 17, 0, 2.55, 0, red, .25)); addP(k, cream, box(3.04, .5, 17.1, 0, 2.3, 0, cream)); k.glass.push(box(2.4, .9, .05, 0, 3.4, 8.52, 0), box(2.4, .9, .05, 0, 3.4, -8.52, 0));
    k.trim.push(box(2.6, .6, 16, 0, .6, 0, 0x222222), box(1.6, .5, 4, 0, 4.45, -3, 0x333333)); k.head.push(cyl(.18, .18, .1, 0, 4.0, 8.55, 0, Math.PI / 2)); k.tail.push(box(.25, .2, .05, .9, 1.3, -8.53, 0), box(.25, .2, .05, -.9, 1.3, -8.53, 0));
    for (const z of [-6, -4.6, 4.6, 6]) for (const sd of [1, -1]) addWheel(k, sd * .76, .5, z, .5, .12);
    const g = assemble(k); g.add(blob(3.6, 17.5)); return g; })();
  cars.push(loco);
  for (let i = 0; i < nC; i++) { const k = kit();
    addP(k, blue, rbox(3.1, 3.3, 18.5, 0, 2.5, 0, blue, .2)); addP(k, band, box(3.14, .7, 18.2, 0, 2.7, 0, band)); for (let w = -8; w <= 8; w += 1.6) k.glass.push(box(3.16, .5, .9, 0, 2.75, w, 0));
    k.trim.push(box(2.6, .5, 17.5, 0, .6, 0, 0x222222), box(3.0, .12, 18.3, 0, 4.2, 0, 0x8f8f8f)); for (const z of [-7.2, -5.6, 5.6, 7.2]) for (const sd of [1, -1]) addWheel(k, sd * .76, .48, z, .48, .12);
    const g = assemble(k); g.add(blob(3.6, 19)); cars.push(g); }
  return cars;
}
function buildTrain(lines) {
  let best = null; for (const p of lines) { const c = cumul(p), L = c[c.length - 1]; if (L < 300) continue; const crosses = CROSS.some(k => p.some(q => Math.hypot(q[0] - k.x, q[1] - k.z) < 120)); const sc = L + (crosses ? 2000 : 0); if (!best || sc > best.sc) best = { p, c, L, sc }; }
  if (!best) return;
  const cars = makeTrainCars(5);
  cars.forEach(c => { c.visible = false; root.add(c); });
  const st = D.lm.station || best.p[best.p.length >> 1]; let stS = 0, bd = 1e9; // where along the line the station platform is
  for (let k = 0; k + 1 < best.p.length; k++) { const a = best.p[k], b = best.p[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = clamp(((st[0] - a[0]) * dx + (st[1] - a[1]) * dz) / L2, 0, 1), d = Math.hypot(a[0] + dx * t - st[0], a[1] + dz * t - st[1]); if (d < bd) { bd = d; stS = best.c[k] + t * Math.sqrt(L2); } }
  const gap = 19.2; stS = clamp(stS, Math.min(best.L / 2, 60), Math.max(best.L / 2, best.L - 60));
  train = { ...best, cars, gap, dIn: 1, stS, farS: -gap * 6 - 10, stopS: stS, s: 0, v: 0, state: 'wait', t: 15, st: cars.map(() => ({})) };
}
function updateTrain(dt) {
  if (!train) return; const T = train;
  if (T.state === 'wait') { T.t -= dt; if (T.t > 0) return; T.dIn = -T.dIn; T.farS = T.dIn > 0 ? -T.gap * 6 - 10 : T.L + T.gap * 6 + 10; T.stopS = T.stS; // each train comes from the other end: it stops at the platform and carries on, loco first, the way it came in
    T.state = 'in'; T.s = T.farS; T.v = 13; T.cars.forEach(c => c.visible = true); trainHorn(); }
  let tv = 13;
  if (T.state === 'in') { const rem = (T.stopS - T.s) * T.dIn; tv = Math.min(13, Math.sqrt(Math.max(0, 2 * .7 * rem))); if (rem < .6 && T.v < .25) { T.state = 'dwell'; T.t = 25 + rnd() * 15; } }
  else if (T.state === 'dwell') { tv = 0; T.t -= dt; if (T.t <= 0) { T.state = 'out'; trainHorn(); } }
  else tv = 11; // pulls out forwards, never backwards
  T.v += clamp(tv - T.v, -1.3 * dt, .6 * dt); T.v = Math.max(0, T.v); T.s += T.dIn * T.v * dt;
  T.cars.forEach((c, i) => { const s2 = T.s - T.dIn * i * T.gap; if (s2 < -12 || s2 > T.L + 12) { c.visible = false; return; } c.visible = true;
    const [x, z, tx, tz] = along(T.p, T.c, clamp(s2, 0, T.L)), h = Math.atan2(tx * T.dIn, tz * T.dIn); c.position.set(x, .5, z); c.rotation.y = h; animVeh(T.st[i], c, T.v, h, dt, 'bus'); });
  if (T.state === 'out' && (T.dIn > 0 ? T.s - T.gap * 6 > T.L + 12 : T.s + T.gap * 6 < -12)) { T.state = 'wait'; T.t = 45 + rnd() * 45; T.cars.forEach(c => c.visible = false); }
}
function trainHorn() {
  if (!ac || muted) return; const g = ac.createGain(); g.gain.value = 0; g.connect(ac.destination); const t = ac.currentTime;
  for (const f of [311, 370]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; o.connect(lp).connect(g); o.start(t); o.stop(t + 2.6); }
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.035, t + .15); g.gain.setValueAtTime(.035, t + 1.0); g.gain.linearRampToValueAtTime(0, t + 1.1); g.gain.linearRampToValueAtTime(.035, t + 1.3); g.gain.linearRampToValueAtTime(0, t + 2.5);
}

const glowTex = canvasTex(128, 128, (c, w, h) => { const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.35, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
const beamTex = canvasTex(64, 128, (c, w, h) => { for (let y = 0; y < h; y++) { const f = y / h, a = Math.pow(1 - f, .8) * Math.min(1, f * 6); const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(.5, `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, h - 1 - y, w, 1); } });
const poolMat = new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffdca6, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true });
const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, color: 0xfff1cf, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true });
const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
function beamMesh(w, len, z0) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len).rotateX(-Math.PI / 2).translate(0, .25, z0), beamMat); m.renderOrder = 2; return m; } // in front of a vehicle, on the road
let adMat = null; const streetLamps = []; const lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xfff3d6, emissive: 0xffd9a0, emissiveIntensity: 0 });
// ---------- Trivandrum streetscape: medians with bollards and twin-arm lights, lane markings, zebra crossings,
// guard rails, parked two-wheelers, rooftop hoardings and big banyan trees ----------
const roofSpots = [];
// distance from a carriageway edge to the next carriageway on that side (a median), or null
function medianGap(P, hw) { for (let o = hw + .4; o <= hw + 12; o += .6) { const q = P(o, 0, 0); if (onRoad(q[0], q[2], 0, false)) return o - hw; if (inBuilding(q[0], q[2])) return null; } return null; }
const segP = (r, side, s0, s1) => { const [x0, z0, tx0, tz0] = along(r.p, r.c, s0), [x1, z1, tx1, tz1] = along(r.p, r.c, s1);
  return (o, y, end) => end ? [x1 - tz1 * o * side, y, z1 + tx1 * o * side] : [x0 - tz0 * o * side, y, z0 + tx0 * o * side]; };
const AD_NAMES = [['കൈരളി സിൽക്സ്', 'KAIRALI SILKS · WEDDING COLLECTION', '#b3123a', '#ffe7a3'], ['അനന്ത ജ്വല്ലേഴ്സ്', 'ANANTHA JEWELLERS', '#5a1470', '#ffd76a'],
  ['പത്മനാഭ മൊബൈൽസ്', 'PADMANABHA MOBILES · BIG SALE', '#0f5fae', '#ffffff'], ['കോവളം ബീച്ച് റിസോർട്ട്', 'KOVALAM BEACH RESORT', '#0b8a7a', '#fff6d5'],
  ['ശ്രീ ലക്ഷ്മി ടെക്സ്റ്റൈൽസ്', 'SREE LAKSHMI TEXTILES', '#e0561b', '#ffffff'], ['വിഴിഞ്ഞം ബിൽഡേഴ്സ്', 'VIZHINJAM BUILDERS · FLATS', '#1d2f4f', '#f3c64a']];
const adTex = canvasTex(1024, 512, (x) => {
  AD_NAMES.forEach(([ml, en, bg, fg], k) => { const ox = (k % 3) * 341, oy = Math.floor(k / 3) * 256;
    const g = x.createLinearGradient(ox, oy, ox + 341, oy + 256); g.addColorStop(0, bg); g.addColorStop(1, '#000'); x.fillStyle = bg; x.fillRect(ox, oy, 341, 256); x.globalAlpha = .35; x.fillStyle = g; x.fillRect(ox, oy, 341, 256); x.globalAlpha = 1;
    x.fillStyle = 'rgba(255,255,255,.18)'; x.beginPath(); x.arc(ox + 270, oy + 90, 70, 0, 7); x.fill(); // a "product" shape
    x.fillStyle = fg; x.textAlign = 'left'; x.textBaseline = 'middle'; x.font = '800 44px "Baloo Chettan 2", sans-serif'; x.fillText(ml, ox + 18, oy + 90, 300);
    x.font = '700 22px sans-serif'; x.fillText(en, ox + 18, oy + 160, 305); x.fillStyle = 'rgba(255,255,255,.85)'; x.font = '600 16px sans-serif'; x.fillText('0471 2 ' + (300000 + k * 13579), ox + 18, oy + 215);
    x.strokeStyle = '#ddd'; x.lineWidth = 6; x.strokeRect(ox + 3, oy + 3, 335, 250); });
});
let scapeKit = null;
function makeScapeKit() {
  const arm = (sd) => { const g = []; for (let k = 0; k < 6; k++) { const t0 = k / 6, t1 = (k + 1) / 6, x0 = sd * 2.2 * t0, x1 = sd * 2.2 * t1, y0 = 9.4 + Math.sin(t0 * Math.PI * .5) * .6, y1 = 9.4 + Math.sin(t1 * Math.PI * .5) * .6, L = Math.hypot(x1 - x0, y1 - y0);
    g.push(new THREE.CylinderGeometry(.05, .05, L, 5).rotateZ(-Math.atan2(x1 - x0, y1 - y0)).translate((x0 + x1) / 2, (y0 + y1) / 2, 0)); } g.push(new THREE.BoxGeometry(.6, .12, .26).translate(sd * 2.35, 9.95, 0)); return g; };
  const poleG = mergeGeometries([new THREE.CylinderGeometry(.09, .16, 9.6, 8).translate(0, 4.8, 0), new THREE.CylinderGeometry(.22, .24, .5, 8).translate(0, .25, 0), ...arm(1), ...arm(-1)]);
  const bikeG = mergeGeometries([box(.32, .32, 1.05, 0, .52, 0, 0xffffff), box(.3, .12, .55, 0, .78, -.15, 0x1a1a1a), box(.3, .5, .12, 0, .72, .48, 0xffffff), box(.55, .04, .04, 0, 1.0, .46, 0x333333),
    new THREE.TorusGeometry(.22, .07, 6, 12).rotateY(Math.PI / 2).translate(0, .26, .5), new THREE.TorusGeometry(.22, .07, 6, 12).rotateY(Math.PI / 2).translate(0, .26, -.48)].map(g => g.index ? g.toNonIndexed() : g).map(g => { if (!g.attributes.color) { const n = g.attributes.position.count, c = new Float32Array(n * 3).fill(.12); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); } return g; }));
  return { boll: mergeGeometries([cyl(.075, .085, .5, 0, .25, 0, 0x2f8f3a), cyl(.076, .076, .16, 0, .58, 0, 0xf4f4f0), cyl(.075, .075, .24, 0, .78, 0, 0x2f8f3a), cyl(.05, .07, .05, 0, .92, 0, 0x2f8f3a)]), pole: poleG, poleM: new THREE.MeshStandardMaterial({ color: 0xb9bec2, roughness: .45, metalness: .6 }), head: mergeGeometries([new THREE.BoxGeometry(.5, .05, .2).translate(2.35, 9.87, 0), new THREE.BoxGeometry(.5, .05, .2).translate(-2.35, 9.87, 0)]), bike: bikeG, bikeM: new THREE.MeshLambertMaterial({ vertexColors: true }),
    paintM: new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }) };
}
const lampReg = new Map(); // median lamps already placed, with the tile that owns each, so neighbouring tiles never double up
function lampOK(x, z, k) { const ci = Math.floor(x / 16), cj = Math.floor(z / 16); let mine = false;
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const l of lampReg.get(i + ',' + j) || []) { const d = Math.hypot(l[0] - x, l[1] - z); if (d < .5 && l[2] === k) mine = true; else if (d < 16) return false; }
  if (!mine) { const key = ci + ',' + cj; if (!lampReg.has(key)) lampReg.set(key, []); lampReg.get(key).push([x, z, k]); addObs(x, z, .3); } return true; }
function scapeTile(t, out, first) { // kerbed medians, edge lines, lane dashes, guard rails, bollards, median lamps and parked bikes of one tile
  const K = scapeKit ||= makeScapeKit();
  const gb = new GB(), paint = new GB(), white = C(0xf2efe6), kerbB = C(0x1c1c1c), kerbW = C(0xf1efe8), medTop = C(0x8d8a7f), grass = C(0x5f8f3a);
  const bollards = [], lamps = [], rails = [], bikes = [];
  const nearRoute = () => true; // every main road gets its street furniture, not only the bus route
  for (const ri of t.roads) { const r = roadsP[ri];
    if (r.br || r.cls > 1) continue; seed = tseed(t.k, ri, 4242); const L = r.c[r.c.length - 1], [mx, mz] = along(r.p, r.c, L / 2);
    const hw = r.w / 2, yR = [.16, .13][r.cls], step = 3;
    for (const side of [1, -1]) {
      let lastBike = -99;
      for (let s = 0; s < L - .5; s += step) {
        if (!own(t, r, s)) continue;
        const s1 = Math.min(L, s + step), P = segP(r, side, s, s1), q0 = P(hw, 0, 0);
        const [, , htx, htz] = along(r.p, r.c, s), elev = elevAt(q0[0], q0[2], htx, htz);
        const mouth = (() => { const a = P(hw + .7, 0, 0), b = P(hw + .7, 0, 1); return onRoad(a[0], a[2], 0, false) || onRoad(b[0], b[2], 0, false); })();
        if (elev > .15) { // up on a bridge: only the edge line, lifted onto the deck
          const E = q => [q[0], q[1] + elevAt(q[0], q[2], htx, htz), q[2]];
          if (!mouth) paint.quad(E(P(hw - .38, yR + .015, 0)), E(P(hw - .24, yR + .015, 0)), E(P(hw - .24, yR + .015, 1)), E(P(hw - .38, yR + .015, 1)), white, 0, 0, 0, 0, true);
          continue; }
        // solid white edge line (broken at side-road mouths)
        if (!mouth) paint.quad(P(hw - .38, yR + .015, 0), P(hw - .24, yR + .015, 0), P(hw - .24, yR + .015, 1), P(hw - .38, yR + .015, 1), white, 0, 0, 0, 0, true);
        // median on the inner side of a divided carriageway (the right side of a one-way road)
        if (r.ow && side === 1) { const g = medianGap(P, hw);
          const mwT = g === null ? 0 : Math.max(.35, g / 2 + .02), clearMed = g !== null && [0, 1].every(e => [.15, mwT * .5, mwT].every(o => { const q = P(hw + o, 0, e); return !onCarriage(q[0], q[2], .05); }));
          if (g !== null && g < 12 && clearMed) { const mw = mwT, H = (o, y, t) => { const a = P(o, y, 0), b = P(o, y, 1); return [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t]; };
            for (const [t0, t1, k] of [[0, .5, 0], [.5, 1, 1]]) { const col = ((Math.floor(s / step) * 2 + k) % 2) ? kerbW : kerbB; gb.vquad(H(hw, yR, t0), H(hw, yR, t1), H(hw, .42, t1), H(hw, .42, t0), col, col); gb.quad(H(hw, .42, t0), H(hw + .2, .42, t0), H(hw + .2, .42, t1), H(hw, .42, t1), col, 0, 0, 0, 0, true); }
            gb.quad(P(hw + .2, .42, 0), P(hw + mw, .42, 0), P(hw + mw, .42, 1), P(hw + .2, .42, 1), mw > 1.2 ? grass : medTop, 0, 0, 0, 0, true);
            if (nearRoute(q0[0], q0[2], 140)) { const b = P(hw + .32, .42, 0); bollards.push([b[0], b[2]]); }
            if (s % 33 < step && nearRoute(q0[0], q0[2], 200)) { const c = P(hw + mw, .42, 0), [, , tx, tz] = along(r.p, r.c, s); if (!lamps.some(l => Math.hypot(l[0] - c[0], l[1] - c[2]) < 16) && lampOK(c[0], c[2], t.k)) lamps.push([c[0], c[2], Math.atan2(tx, tz)]); }
            continue; } }
        // pedestrian guard rails at the kerb for 45 m before signal junctions
        if (!mouth && signals.some(sg => Math.hypot(sg.x - q0[0], sg.z - q0[2]) < 45 && Math.hypot(sg.x - q0[0], sg.z - q0[2]) > 12)) { const a = P(hw + .3, .36, 0), b = P(hw + .3, .36, 1); if (!inBuilding(a[0], a[2])) rails.push([a, b, Math.floor(s / step)]); }
        // two-wheelers parked in front of shops, angled to the kerb
        if (!mouth && s - lastBike > 2 && nearRoute(q0[0], q0[2], 130) && rnd() < .3) { for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) { const t = rnd(), a = P(hw + 2.5 + rnd() * .3, 0, 0), b = P(hw + 2.5, 0, 1), x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t;
          if (!inBuilding(x, z) && !onRoad(x, z, .2, false) && !inBuilding(x + (b[0] - a[0]) * .3, z + (b[2] - a[2]) * .3)) { const [, , tx, tz] = along(r.p, r.c, s); bikes.push([x, z, Math.atan2(tx, tz) + side * (Math.PI / 2 + .5)]); } } lastBike = s; }
      }
    }
    // lane dashes: one-way roads wide enough for two lanes, and wide two-way roads
    if (r.w >= 7 && (r.ow || r.w >= 12)) for (let s = 3; s < L - 4; s += 9) { const [x, z, tx, tz] = along(r.p, r.c, s);
      if (!own(t, r, s)) continue; for (const o of r.ow ? [0] : [-r.w / 4, r.w / 4]) { const cx = x - tz * o, cz = z + tx * o, nx = -tz * .07, nz = tx * .07, y = yR + .016, e0 = elevAt(cx, cz, tx, tz), e1 = elevAt(cx + tx * 3, cz + tz * 3, tx, tz); // lifted onto a deck where there is one
        paint.quad([cx + nx, y + e0, cz + nz], [cx - nx, y + e0, cz - nz], [cx - nx + tx * 3, y + e1, cz - nz + tz * 3], [cx + nx + tx * 3, y + e1, cz + nz + tz * 3], white, 0, 0, 0, 0, true); } }
  }
  if (gb.p.length) { const m = new THREE.Mesh(gb.geo(), vcDS); m.receiveShadow = true; out.push(m); }
  if (paint.p.length) out.push(new THREE.Mesh(paint.geo(), K.paintM));
  // guard rails: black/white striped posts with two rails
  if (rails.length) { const rg = new GB(); for (const [a, b, k] of rails) { const col = k % 2 ? kerbW : kerbB;
      for (const [y0, y1] of [[.55, .62], [.95, 1.02]]) rg.vquad([a[0], a[1] + y0, a[2]], [b[0], b[1] + y0, b[2]], [b[0], b[1] + y1, b[2]], [a[0], a[1] + y1, a[2]], kerbW, kerbW);
      for (let t = 0; t < 1; t += .5) { const x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t, w = .04; for (const [dy0, dy1, c] of [[0, .35, col], [.35, .7, col === kerbW ? kerbB : kerbW], [.7, 1.05, col]]) { rg.vquad([x - w, a[1] + dy0, z], [x + w, a[1] + dy0, z], [x + w, a[1] + dy1, z], [x - w, a[1] + dy1, z], c, c); rg.vquad([x, a[1] + dy0, z - w], [x, a[1] + dy0, z + w], [x, a[1] + dy1, z + w], [x, a[1] + dy1, z - w], c, c); } } }
    const rm = new THREE.Mesh(rg.geo(), vcDS); rm.castShadow = true; out.push(rm); }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  const inst = (geo, mat, list, y, sc) => { const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length)); im.count = list.length; list.forEach((p, k) => im.setMatrixAt(k, m4.compose(new THREE.Vector3(p[0], typeof y === 'function' ? y(p) : y, p[1]), q.setFromEuler(e.set(0, p[2] || 0, 0)), sc ? sc(p) : one))); im.castShadow = true; if (list.length) out.push(im); return im; };
  inst(K.boll, vcMat, bollards, .42);
  inst(K.pole, K.poleM, lamps, .42); inst(K.head, lampHeadMat, lamps, .42); { const pl = inst(poolGeo, poolMat, lamps, .26); for (let k = 0; k < lamps.length; k++) pl.setMatrixAt(k, m4.compose(new THREE.Vector3(lamps[k][0], .26, lamps[k][1]), q.identity(), new THREE.Vector3(28, 1, 28))); pl.renderOrder = 2; pl.instanceMatrix.needsUpdate = true; }
  const bim = inst(K.bike, K.bikeM, bikes, 0), BC = [0xc0392b, 0x1f3a93, 0xf2f2f2, 0x111111, 0x7f8c8d, 0xe67e22, 0x16a085, 0xf1c40f];
  bikes.forEach((b, k) => { bim.setColorAt(k, C(pick(BC))); if (first) addObs(b[0], b[1], .45, 'M'); });
}
function buildStreetscape() {
  const paint = new GB(), white = C(0xf2efe6);
  // zebra crossings just beyond each signal's stop lines
  for (const sg of signals) for (const [i] of sg.groups) { const l = links[i], jx = sg.x, jz = sg.z, near0 = Math.hypot(l.p[0][0] - jx, l.p[0][1] - jz) < Math.hypot(l.p[l.p.length - 1][0] - jx, l.p[l.p.length - 1][1] - jz);
    const a = near0 ? l.p[0] : l.p[l.p.length - 1], b = near0 ? l.p[1] : l.p[l.p.length - 2]; let dx = a[0] - b[0], dz = a[1] - b[1]; const LL = Math.hypot(dx, dz) || 1; dx /= LL; dz /= LL;
    const back = Math.min(9, l.len * .8), nx = dz, nz = -dx, hw = l.w / 2, y = .205, ox = a[0] - dx * back, oz = a[1] - dz * back;
    if (back < 4.5) continue; // too short a stretch for a crossing
    for (let u = -hw + .2; u < hw - .3; u += 1) { const P = (uu, v) => [ox + nx * uu + dx * v, y, oz + nz * uu + dz * v]; paint.quad(P(u, .8), P(u + .55, .8), P(u + .55, 3.8), P(u, 3.8), white, 0, 0, 0, 0, true); }
    (sg.zebras ||= []).push({ i, g: sg.groups.get(i), ox, oz, dx, dz, nx, nz, hw, n: 0 }); }
  const pm = new THREE.Mesh(paint.geo(), new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); root.add(pm);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  const inst = (geo, mat, list, y, sc) => { const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length)); im.count = list.length; list.forEach((p, k) => im.setMatrixAt(k, m4.compose(new THREE.Vector3(p[0], typeof y === 'function' ? y(p) : y, p[1]), q.setFromEuler(e.set(0, p[2] || 0, 0)), sc ? sc(p) : one))); im.castShadow = true; root.add(im); return im; };
  // rooftop hoardings on lattice frames, facing the route
  if (roofSpots.length) { const fr = new GB(), bd = new GB(true), steel = C(0x5d6266), wh = C(0xffffff);
    for (const sp of roofSpots) { const pr = project(sp.cx, sp.cz), [rx, rz] = along(route, rcum, pr.s); let best = null;
      for (let i = 0; i < sp.p.length; i++) { const a = sp.p[i], c = sp.p[(i + 1) % sp.p.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 6) continue; const nx = (c[1] - a[1]) / L, nz = -(c[0] - a[0]) / L, mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
        const f = ((rx - mx) * nx + (rz - mz) * nz) / (Math.hypot(rx - mx, rz - mz) || 1), outward = ((mx + nx) - sp.cx) ** 2 + ((mz + nz) - sp.cz) ** 2 > (mx - sp.cx) ** 2 + (mz - sp.cz) ** 2;
        const sc = (outward ? f : -f); if (!best || sc > best.sc) best = { sc, a, c, L, nx: outward ? nx : -nx, nz: outward ? nz : -nz }; }
      if (!best || best.sc < .3) continue;
      const W = Math.min(10, best.L - 1), ex = (best.c[0] - best.a[0]) / best.L, ez = (best.c[1] - best.a[1]) / best.L, mx = (best.a[0] + best.c[0]) / 2 - best.nx * 1.2, mz = (best.a[1] + best.c[1]) / 2 - best.nz * 1.2;
      const y0 = sp.H + 1.6, y1 = y0 + W * .42, P = (u, y, d = 0) => [mx + ex * u - best.nx * d, y, mz + ez * u - best.nz * d], k = Math.floor(rnd() * 6), u0 = (k % 3) / 3, v0 = 1 - Math.floor(k / 3) / 2;
      bd.vquad(P(-W / 2, y0), P(W / 2, y0), P(W / 2, y1), P(-W / 2, y1), wh, wh, [u0, v0 - .5], [u0 + 1 / 3, v0 - .5], [u0 + 1 / 3, v0], [u0, v0]);
      fr.vquad(P(W / 2, y0, .08), P(-W / 2, y0, .08), P(-W / 2, y1, .08), P(W / 2, y1, .08), steel, steel);
      for (let u = -W / 2 + .3; u <= W / 2; u += W / 3) for (const d of [.15, 1.4]) { const w = .06; fr.vquad(P(u - w, sp.H, d), P(u + w, sp.H, d), P(u + w, y1 - .1, d), P(u - w, y1 - .1, d), steel, steel); }
      for (let u = -W / 2 + .3; u <= W / 2; u += W / 3) for (let y = sp.H + .3; y < y1; y += 1.2) fr.vquad(P(u - .03, y, .15), P(u + .03, y, .15), P(u + .03, y + 1.1, 1.4), P(u - .03, y + 1.1, 1.4), steel, steel);
      fr.quad(P(-W / 2, y0 - .25, -.05), P(W / 2, y0 - .25, -.05), P(W / 2, y0 - .25, .9), P(-W / 2, y0 - .25, .9), steel); // catwalk
    }
    root.add(new THREE.Mesh(fr.geo(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    const am = new THREE.Mesh(bd.geo(), new THREE.MeshStandardMaterial({ map: adTex, roughness: .6, emissive: 0xffffff, emissiveMap: adTex, emissiveIntensity: 0 })); am.castShadow = true; root.add(am); adMat = am.material; }
  // big banyan trees: buttressed trunk, a wide dark canopy and aerial roots hanging to the ground
  const ban = []; seed = 5151;
  for (let tries = 0; tries < 900 && ban.length < 14; tries++) { const s = rnd() * RLEN, [x, z, tx, tz] = along(route, rcum, s), sd = rnd() < .5 ? 1 : -1, o = 9 + rnd() * 14, px = x - tz * o * sd, pz = z + tx * o * sd;
    if (onRoad(px, pz, 4, true) || inBuilding(px, pz) || obsAt(px, pz, 5) || ban.some(b => Math.hypot(b[0] - px, b[1] - pz) < 40)) continue;
    let ok = true; for (let a = 0; a < 6.28; a += .8) if (inBuilding(px + Math.sin(a) * 5, pz + Math.cos(a) * 5)) { ok = false; break; } if (!ok) continue;
    ban.push([px, pz, rnd() * 6]); addObs(px, pz, 2.2); }
  if (ban.length) { const parts = []; seed = 77;
    for (let k = 0; k < 6; k++) { const a = k / 6 * 6.28, r = .5; parts.push(new THREE.CylinderGeometry(.35, .7, 5.5, 6).translate(Math.sin(a) * r, 2.75, Math.cos(a) * r)); }
    parts.push(new THREE.CylinderGeometry(.9, 1.4, 6, 8).translate(0, 3, 0));
    for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28; parts.push(new THREE.CylinderGeometry(.18, .32, 5, 5).rotateZ(.9).rotateY(a).translate(Math.sin(a) * 2.2, 6.6, Math.cos(a) * 2.2)); }
    for (let k = 0; k < 34; k++) { const a = rnd() * 6.28, rr = 2 + rnd() * 6, h = 4 + rnd() * 3.5; parts.push(new THREE.CylinderGeometry(.025 + rnd() * .04, .04 + rnd() * .05, h, 4).translate(Math.sin(a) * rr, h / 2, Math.cos(a) * rr)); }
    const wood = mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g));
    inst(wood, new THREE.MeshLambertMaterial({ color: 0x5a4a3a }), ban, 0);
    const blobs = []; for (let k = 0; k < 16; k++) { const a = rnd() * 6.28, rr = rnd() * 6.5, s = 2.6 + rnd() * 2.2; blobs.push(new THREE.IcosahedronGeometry(s, 1).scale(1, .62, 1).translate(Math.sin(a) * rr, 8.4 + rnd() * 2.2, Math.cos(a) * rr)); }
    const canopy = mergeGeometries(blobs.map(g => g.index ? g.toNonIndexed() : g)); const cp = canopy.attributes.position; for (let i = 0; i < cp.count; i++) cp.setXYZ(i, cp.getX(i) + (rnd() - .5) * .5, cp.getY(i) + (rnd() - .5) * .4, cp.getZ(i) + (rnd() - .5) * .5); canopy.computeVertexNormals();
    const cim = inst(canopy, new THREE.MeshLambertMaterial({ color: 0x3f6b2e, flatShading: true }), ban, 0); cim.receiveShadow = true; }
}
// ---------- city life: monsoon weather, honking, sudden stops, traffic police, tea stalls, flex banners and bunting, street dogs and cows ----------
const WX = [{ n: 'Clear', r: 0 }, { n: 'Rain', r: .55 }, { n: 'Monsoon', r: 1 }, { n: 'Auto weather', r: -1 }]; let wxIdx = 0, rainAmt = 0, rainSys = null, puddles = null, roadMat = null, lightning = 0, rainNoise = null;
function buildRain() {
  const N = 4000, pos = new Float32Array(N * 6);
  for (let i = 0; i < N; i++) { const x = (Math.random() - .5) * 6, y = Math.random() * 4, z = (Math.random() - .5) * 6; pos.set([x, y, z, x + .01, y - .09, z], i * 6); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  rainSys = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xcfd8e0, transparent: true, opacity: 0 })); rainSys.frustumCulled = false; scene.add(rainSys);
  // waterlogged patches along the kerbs: dark mirror-like puddles that only show in the rain
  const pts = []; seed = 2468; for (const r of roadsP) { if (r.cls > 2 || r.br) continue; const L = r.c[r.c.length - 1]; for (let s = 6; s < L; s += 14 + rnd() * 30) { const [x, z, tx, tz] = along(r.p, r.c, s), sd = rnd() < .5 ? 1 : -1, o = r.w / 2 - .6 - rnd() * .8; if (project(x, z).d > 200 || elevAt(x, z) > .1) continue; pts.push([x - tz * o * sd, z + tx * o * sd, rnd() * 6, .7 + rnd() * 1.6, r.cls]); } }
  const pg = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2);
  puddles = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0x1c2228, roughness: .04, metalness: .9, transparent: true, opacity: 0, depthWrite: false }), Math.max(1, pts.length)); puddles.count = pts.length;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  pts.forEach(([x, z, a, s, cls], k) => puddles.setMatrixAt(k, m4.compose(new THREE.Vector3(x, [.18, .15, .12][cls] + .01, z), q.setFromEuler(e.set(0, a, 0)), new THREE.Vector3(s * 1.4, 1, s)))); puddles.renderOrder = 2; root.add(puddles); envMats.push([puddles.material, 1.5]);
}
function setWeather(i) { wxIdx = i; $('bWx').textContent = WX[i].n; toast(['Clear skies', 'Rain', 'Kerala monsoon: heavy rain, roads waterlogged, traffic slows', 'Weather changes by itself: showers come and go'][i]); if (i === 3) wxAuto.t = 0; }
function updateWeather(dt) {
  let tgt = WX[wxIdx].r < 0 ? wxAuto.r : WX[wxIdx].r; if (TERR && wxIdx !== 0) tgt = Math.max(tgt, hillShower(dt)); rainAmt += clamp(tgt - rainAmt, -dt * .25, dt * .25);
  if (!rainSys) return;
  rainSys.material.opacity = rainAmt * .55; rainSys.visible = rainAmt > .01;
  if (rainSys.visible) { rainSys.position.copy(camera.position); if (TERR) rainSys.position.y -= terrH(camera.position.x / S, camera.position.z / S) * S; const p = rainSys.geometry.attributes.position, a = p.array, fall = (1.6 + rainAmt) * dt * 3, n = Math.floor(p.count / 2 * Math.max(.15, rainAmt));
    for (let i = 0; i < p.count / 2; i++) { const k = i * 6; if (i > n) { a[k + 1] = a[k + 4] = -99; continue; } a[k + 1] -= fall; a[k + 4] -= fall; if (a[k + 4] < -2.5) { const y = 1.5 + Math.random() * 1.5; a[k + 1] = y; a[k + 4] = y - .09 - rainAmt * .05; } } p.needsUpdate = true; }
  puddles.material.opacity = Math.min(.85, rainAmt * 1.1);
  if (roadMat) roadMat.color.setScalar(1 - rainAmt * .32); // wet asphalt goes dark
  const T = { sky: LT.sky.getHex(), si: LT.si, hi: LT.hi }, grey = new THREE.Color(T.sky).lerp(new THREE.Color(0x7d858c), rainAmt * (tIdx === 2 ? .2 : .75));
  scene.background.copy(grey); scene.fog.color.copy(grey); scene.fog.near = 120 - rainAmt * 90; scene.fog.far = 520 - rainAmt * 330;
  if (TERR) { const alt = terrH(bus.x, bus.z) + TERR.base, h = hourNow(), tf = h < 5 ? .85 : h < 9 ? 1 : h < 11 ? 1 - (h - 9) * .27 : h < 15 ? .46 : h < 17 ? .46 + (h - 15) * .27 : h < 21 ? 1 : .85, // hill mist: thickest at dawn and from late afternoon, thinner around midday
      m = Math.min(1, clamp((alt - 250) / 450, 0, 1) * tf * (1 + rainAmt * .4) * (1 + Math.sin(performance.now() / 9000) * .12));
    if (m > 0) { const mc = new THREE.Color(0xdfe5e6).multiplyScalar(LT.si > .3 ? 1 : .35); scene.background.lerp(mc, m); scene.fog.color.lerp(mc, m); const far = Math.exp(Math.log(scene.fog.far) * (1 - m) + Math.log(14) * m); scene.fog.far = far; scene.fog.near = Math.min(scene.fog.near, far * .08); } }
  sun.intensity = T.si * (1 - rainAmt * .6);
  if (TERR) { const f = forestAt(bus.x, bus.z); forestDim += (f - forestDim) * Math.min(1, dt); sun.intensity *= 1 - forestDim * .6; scene.fog.color.multiplyScalar(1 - forestDim * .3); scene.background.multiplyScalar(1 - forestDim * .2); }
  if (rainAmt > .8 && Math.random() < dt * .04) lightning = .25; if (lightning > 0) { lightning -= dt; hemi.intensity = T.hi + (lightning > .12 || lightning < .05 ? 2.2 : 0); if (lightning <= 0) hemi.intensity = T.hi; if (lightning > .24) setTimeout(() => thunder(), 600 + Math.random() * 1500); }
  if (ac && !muted) { if (!rainNoise) rainNoise = noiseSrc(1800, .7); rainNoise.g.gain.value = rainAmt * .05; }
  if (bus.wipers) { const on = rainAmt > .1, t = performance.now() / 1000 * (rainAmt > .7 ? 2.2 : 1.3); bus.wipers.forEach((w, k) => w.rotation.z = (k ? 1 : -1) * (Math.PI / 2 - .12) - (on ? (k ? 1 : -1) * (1 - Math.cos(t * Math.PI)) * .9 : 0)); }
}
function noiseSrc(freq, q) { const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; const g = ac.createGain(); g.gain.value = 0; s.connect(f).connect(g).connect(ac.destination); s.start(); return { s, f, g }; }
function hiss() { if (!ac || muted) return; const n = noiseSrc(3500, .5), t = ac.currentTime; n.g.gain.setValueAtTime(.09, t); n.g.gain.exponentialRampToValueAtTime(.001, t + .9); n.s.stop(t + 1); } // air brakes releasing
function thunder() { if (!ac || muted) return; const n = noiseSrc(90, .6), t = ac.currentTime; n.g.gain.setValueAtTime(.0, t); n.g.gain.linearRampToValueAtTime(.25, t + .2); n.g.gain.exponentialRampToValueAtTime(.001, t + 3.5); n.s.stop(t + 3.6); }
let hornGap = 0;
function aiHorn(x, z, big) { if (!ac || muted || hornGap > 0) return; const d = Math.hypot(x - camWorld().x, z - camWorld().z); if (d > 70) return; hornGap = .6 + Math.random() * 1.2;
  const g = ac.createGain(), t = ac.currentTime, v = .05 * (1 - d / 70); g.connect(ac.destination); const f = big ? [330, 415] : [480 + Math.random() * 120, 600 + Math.random() * 150]; const dur = .15 + Math.random() * .35, rep = Math.random() < .4 ? 2 : 1;
  for (let r = 0; r < rep; r++) for (const fr of f) { const o = ac.createOscillator(); o.type = 'square'; o.frequency.value = fr; o.connect(g); o.start(t + r * (dur + .08)); o.stop(t + r * (dur + .08) + dur); }
  g.gain.value = v; }
const camWorld = () => ({ x: camera.position.x / S, z: camera.position.z / S });
// a traffic policeman under the usual striped umbrella kiosk at the busiest junction, waving traffic through
let police = null; const polices = [];
function buildPolice() { // at the busiest signals, and at big junctions with no signal at all, where the policeman is the signal
  const picks = [], far = (x, z) => picks.every(q => Math.hypot(q.x - x, q.z - z) > 300);
  const st = signals.find(s => s.name === 'Statue'); if (st) picks.push(st);
  for (const sg of [...signals].sort((a, b) => b.groups.size - a.groups.size)) if (picks.length < 4 && sg.groups.size >= 4 && far(sg.x, sg.z)) picks.push(sg);
  const ends = new Map(); links.forEach(l => { for (const [j, q] of [[l.a, l.p[0]], [l.b, l.p[l.p.length - 1]]]) { const e = ends.get(j) || { x: q[0], z: q[1], n: 0, wide: 0 }; e.n++; if (l.w >= 8) e.wide++; ends.set(j, e); } });
  const open = [...ends.values()].filter(e => e.n >= 4 && e.wide >= 2 && signals.every(s => Math.hypot(s.x - e.x, s.z - e.z) > 150)).sort((a, b) => b.wide - a.wide || b.n - a.n);
  let k = 0; for (const e of open) if (k < 4 && far(e.x, e.z)) { picks.push({ x: e.x, z: e.z, name: 'junction' }); k++; }
  for (const sg of picks) placePolice(sg);
}
function placePolice(sg) {
  let spot = null; for (let r = 7; r < 22 && !spot; r += 1.5) for (let a = 0; a < 6.28; a += .35) { const x = sg.x + Math.sin(a) * r, z = sg.z + Math.cos(a) * r; if (!onRoad(x, z, .6, false) && onRoad(x, z, 0, true) && !inBuilding(x, z) && !obsAt(x, z, .8)) { spot = [x, z]; break; } }
  if (!spot) return; const g = new THREE.Group(); g.position.set(spot[0], .3, spot[1]);
  const parts = [cyl(.55, .6, .35, 0, .17, 0, 0xf2f2ee), cyl(.56, .56, .08, 0, .38, 0, 0xc8102e), cyl(.035, .035, 2.6, 0, 1.6, 0, 0x777777)];
  for (let k = 0; k < 8; k++) { const a0 = k / 8 * 6.283, a1 = (k + 1) / 8 * 6.283, gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute([0, 2.95, 0, Math.sin(a0) * 1.1, 2.55, Math.cos(a0) * 1.1, Math.sin(a1) * 1.1, 2.55, Math.cos(a1) * 1.1], 3)); parts.push(part(gg, 0, 0, 0, k % 2 ? 0xf2f2ee : 0xc8102e)); }
  const m = new THREE.Mesh(mergeGeometries(parts.map(p => { if (p.attributes.uv) p.deleteAttribute('uv'); if (p.attributes.normal) p.deleteAttribute('normal'); return p; })), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.geometry.computeVertexNormals(); m.castShadow = true; g.add(m); root.add(g); addObs(spot[0], spot[1], .7, 'M');
  const p = freePed(); if (!p) return; p.mode = 'police'; p.x = spot[0]; p.z = spot[1]; p.y = .68; p.h = 0; p.umb = false; p.bag = false; p.phone = false; p.skirt = false; p.police = true; p.sg = sg;
  const kh = C(0xa8905a); pedIM.torso.setColorAt(p.i, kh); pedIM.hips.setColorAt(p.i, kh); pedIM.hair.setColorAt(p.i, C(0x1a1410)); for (const k of [0, 1]) { pedIM.thigh.setColorAt(p.i * 2 + k, kh); pedIM.shin.setColorAt(p.i * 2 + k, kh); pedIM.uarm.setColorAt(p.i * 2 + k, kh); pedIM.foot.setColorAt(p.i * 2 + k, C(0x111111)); }
  for (const k in pedIM) if (pedIM[k].instanceColor) pedIM[k].instanceColor.needsUpdate = true; police ||= p; polices.push(p);
}
// people waiting at the kerb by each zebra near the bus, who walk across when that road has the red (and hurry if it turns green on them)
const crossers = []; let crossT = 0;
function updateCrossers(dt) {
  if ((crossT -= dt) > 0) return; crossT = 1;
  const hr = hourNow(), want = nightFlash ? 0 : hr > 6.5 && hr < 21.5 ? 2 + (hr > 8 && hr < 19 ? 1 : 0) : hr > 5.5 && hr < 23 ? 1 : 0;
  for (let k = crossers.length - 1; k >= 0; k--) { const p = crossers[k], w = p.xw; if (p.xs === 'walk') continue;
    if (Math.hypot(w.sig.x - bus.x, w.sig.z - bus.z) > 330 || w.zb.n > want) { p.mode = 'hide'; w.zb.n--; crossers.splice(k, 1); } }
  for (const sg of signals) { if (!sg.zebras || Math.hypot(sg.x - bus.x, sg.z - bus.z) > 260) continue;
    for (const zb of sg.zebras) { if (zb.bad) continue;
      while (zb.n < want && crossers.length < 48) { const side = rnd() < .5 ? -1 : 1, v = 1.3 + rnd() * 2;
        let at = null; for (const o of [.9, .5]) { const u = side * (zb.hw + o), x = zb.ox + zb.nx * u + zb.dx * v, z = zb.oz + zb.nz * u + zb.dz * v; if (!inBuilding(x, z) && !obsAt(x, z, .3)) { at = [x, z]; break; } }
        if (!at) { zb.bad = true; break; } const p = freePed(); if (!p) return;
        p.mode = 'xing'; p.xs = 'wait'; p.xw = { sig: sg, g: zb.g, zb, side, v, o: Math.hypot(at[0] - zb.ox - zb.dx * v, at[1] - zb.oz - zb.dz * v) - zb.hw };
        p.x = at[0]; p.z = at[1]; p.y = 0; p.v = 0; p.wt = 1 + rnd() * 3; p.umb = hr > 11 && hr < 15 && rnd() < .3; p.phone = rnd() < .2; p.bag = rnd() < .4; p.gone = false;
        p.h = Math.atan2(-zb.nx * side, -zb.nz * side); zb.n++; crossers.push(p); } } }
}
function stepCrosser(p, dt) { // returns true while walking
  const w = p.xw, zb = w.zb, st = sigState(w.sig, w.g);
  if (p.xs === 'wait') { p.v = 0; p.h = Math.atan2(-zb.nx * w.side, -zb.nz * w.side);
    if (st === 'r') { if ((p.wt -= dt) <= 0) { p.xs = 'walk'; p.sp = 1.05 + rnd() * .5; } } else p.wt = .6 + rnd() * 2.6; return false; }
  const u = -w.side * (zb.hw + w.o), tx = zb.ox + zb.nx * u + zb.dx * w.v, tz = zb.oz + zb.nz * u + zb.dz * w.v, dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
  if (d < .12) { p.x = tx; p.z = tz; w.side = -w.side; p.xs = 'wait'; p.wt = 1e9; p.v = 0; return false; } // over: wait on this side for the next red
  const sp = st === 'r' ? p.sp : 2.2; p.v = sp; p.h = Math.atan2(dx, dz); const k = Math.min(1, sp * dt / d); p.x += dx * k; p.z += dz * k; return true;
}
// small tea stalls (glass jars of snacks, a boiling urn, a bench) with people standing around holding glasses
const teaTex = textTex([['ചായക്കട', 54, 46], ['TEA · SNACKS', 26, 98]], 256, 128, '#c8102e', '#fff3c4');
function buildTeaStalls() {
  const spots = []; seed = 3333;
  for (const st of stops) { search: for (const d of [9, -9, 14, -14, 20, -20, 26, -26]) for (const f of [2.5, 3.5, 4.5, 6, 7.5]) { const x = st.x + st.tx * d + Math.sin(st.h) * f, z = st.z + st.tz * d + Math.cos(st.h) * f; if (onRoad(x, z, .6, true) || inBuilding(x, z) || obsAt(x, z, 1.8) || spots.some(s => Math.hypot(s[0] - x, s[1] - z) < 25)) continue; let ok = true; for (const [ax, az] of [[1.4, 1], [-1.4, 1], [1.4, -1], [-1.4, -1]]) if (inBuilding(x + ax, z + az) || onRoad(x + ax, z + az, 0, false)) ok = false; if (ok) { spots.push([x, z, st.h + Math.PI]); break search; } } }
  const tarp = 0x1f5fa8, wood = 0x7a5232;
  const geo = mergeGeometries([box(2.2, .95, .9, 0, .48, .3, wood), box(2.24, .06, .94, 0, .98, .3, 0x5a3b24), ...[-.7, -.35, 0, .35, .7].map(x => cyl(.12, .12, .3, x, 1.16, .35, 0xd9c79a)), cyl(.16, .16, .42, .9, 1.2, .1, 0xb8b8b8),
    ...[[-1.1, -.5], [1.1, -.5], [-1.1, .75], [1.1, .75]].map(([x, z]) => cyl(.04, .04, 2.3, x, 1.15, z, 0x555555)), box(2.6, .05, 1.8, 0, 2.32, .15, tarp, .12), box(1.6, .08, .35, 0, .42, 1.6, wood), box(.08, .42, .3, -.7, .21, 1.6, wood), box(.08, .42, .3, .7, .21, 1.6, wood)]);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const im = new THREE.InstancedMesh(geo, vcMat, Math.max(1, spots.length)); im.count = spots.length; im.castShadow = true;
  spots.forEach(([x, z, h], k) => { im.setMatrixAt(k, m4.compose(new THREE.Vector3(x, 0, z), q.setFromEuler(e.set(0, h, 0)), new THREE.Vector3(1, 1, 1))); addObs(x, z, 1.4, 'M');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, .8), new THREE.MeshStandardMaterial({ map: teaTex, emissiveMap: teaTex, emissive: 0xffffff, emissiveIntensity: .15 })); sign.position.set(x + Math.sin(h) * .78, 2.05, z + Math.cos(h) * .78); sign.rotation.y = h; root.add(sign); tea.signs.push(sign);
    for (let c = 0; c < 2 + Math.floor(rnd() * 2); c++) { const p = freePed(); if (!p) break; const a = h + (rnd() - .5) * 1.6, r = 1.6 + rnd() * .8; p.mode = 'idle'; tea.people.push(p); p.x = x + Math.sin(a) * r; p.z = z + Math.cos(a) * r; p.y = 0; p.h = Math.atan2(x - p.x, z - p.z) + (rnd() - .5) * .8; p.phone = true; p.umb = false; p.chat = rnd() * 6; } });
  root.add(im);
}
// political / festival flex boards at junction corners and coloured bunting strung across MG Road
const flexTex = canvasTex(1024, 512, (x) => {
  const D2 = [['ഹൃദയപൂർവ്വം സ്വാഗതം', 'A HEARTY WELCOME', '#b71c1c', '#ffeb3b'], ['ഓണാശംസകൾ', 'HAPPY ONAM', '#f9a825', '#4a148c'], ['ക്രിസ്മസ് ആശംസകൾ', 'MERRY CHRISTMAS', '#1b5e20', '#ffffff'],
    ['ഉത്സവം 2026', 'TEMPLE FESTIVAL · ALL WELCOME', '#e65100', '#fff8e1'], ['കേരളപ്പിറവി', 'KERALA PIRAVI · NOV 1', '#0d47a1', '#ffeb3b'], ['സാംസ്കാരിക സന്ധ്യ', 'CULTURAL EVENING · STATUE', '#880e4f', '#ffffff']];
  D2.forEach(([ml, en, bg, fg], k) => { const ox = (k % 3) * 341, oy = Math.floor(k / 3) * 256; x.fillStyle = bg; x.fillRect(ox, oy, 341, 256);
    for (let i = 0; i < 18; i++) { x.fillStyle = `hsla(${Math.random() * 360},90%,60%,.35)`; x.beginPath(); x.arc(ox + Math.random() * 341, oy + Math.random() * 256, 6 + Math.random() * 18, 0, 7); x.fill(); }
    x.fillStyle = 'rgba(255,255,255,.2)'; x.beginPath(); x.arc(ox + 60, oy + 128, 48, 0, 7); x.fill(); x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '800 40px "Baloo Chettan 2", sans-serif'; x.fillText(ml, ox + 200, oy + 100, 260); x.font = '700 20px sans-serif'; x.fillText(en, ox + 200, oy + 165, 270); });
});
function buildFlexAndBunting() {
  const fr = new GB(), bd = new GB(true), bamboo = C(0xb59b62), wh = C(0xffffff); seed = 8642;
  for (const sg of signals) for (let n = 0; n < 2; n++) { let spot = null; for (let t = 0; t < 40 && !spot; t++) { const a = rnd() * 6.28, r = 10 + rnd() * 14, x = sg.x + Math.sin(a) * r, z = sg.z + Math.cos(a) * r; if (!onRoad(x, z, 2.2, true) && !inBuilding(x, z) && !inBuilding(x + 2, z) && !inBuilding(x - 2, z) && !obsAt(x, z, 2)) spot = [x, z]; }
    if (!spot) continue; const h = Math.atan2(sg.x - spot[0], sg.z - spot[1]), ex = Math.cos(h), ez = -Math.sin(h), P = (u, y) => [spot[0] + ex * u, y, spot[1] + ez * u], k = Math.floor(rnd() * 6), u0 = (k % 3) / 3, v0 = 1 - Math.floor(k / 3) / 2;
    bd.vquad(P(-1.8, 1.4), P(1.8, 1.4), P(1.8, 3.8), P(-1.8, 3.8), wh, wh, [u0, v0 - .5], [u0 + 1 / 3, v0 - .5], [u0 + 1 / 3, v0], [u0, v0]); bd.vquad(P(1.8, 1.4), P(-1.8, 1.4), P(-1.8, 3.8), P(1.8, 3.8), wh, wh, [u0 + 1 / 3, v0 - .5], [u0, v0 - .5], [u0, v0], [u0 + 1 / 3, v0]);
    for (const u of [-1.85, 1.85]) { const [x, , z] = P(u, 0), w = .05; fr.vquad([x - w, 0, z], [x + w, 0, z], [x + w, 4, z], [x - w, 4, z], bamboo, bamboo); fr.vquad([x, 0, z - w], [x, 0, z + w], [x, 4, z + w], [x, 4, z - w], bamboo, bamboo); } addObs(spot[0], spot[1], 1.9, 'M'); }
  const fm = new THREE.Mesh(bd.geo(), new THREE.MeshLambertMaterial({ map: flexTex })); fm.castShadow = true; root.add(fm); root.add(new THREE.Mesh(fr.geo(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  // bunting: little triangular flags on a sagging string, across both carriageways
  const bg = new GB(), cols = [0xe53935, 0xfdd835, 0x43a047, 0x1e88e5, 0xfb8c00, 0xffffff, 0x8e24aa].map(c => C(c));
  for (const s of [RLEN * .55, RLEN * .62, RLEN * .7, RLEN * .86, RLEN * .9]) { const [ax, az, atx, atz] = alongD(s, 1), [bx, bz, btx, btz] = alongD(s, -1); const A = [ax + atz * 7, az - atx * 7], B = [bx + btz * 7, bz - btx * 7], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L > 45) continue;
    const ux = (B[0] - A[0]) / L, uz = (B[1] - A[1]) / L, Y = (t) => 6.8 - Math.sin(t * Math.PI) * 1.1; let k = 0;
    for (let d = .3; d < L - .5; d += .55, k++) { const t0 = d / L, t1 = (d + .4) / L, tm = (d + .2) / L, p0 = [A[0] + ux * d, Y(t0), A[1] + uz * d], p1 = [A[0] + ux * (d + .4), Y(t1), A[1] + uz * (d + .4)], pm = [A[0] + ux * (d + .2), Y(tm) - .45, A[1] + uz * (d + .2)]; bg.tri(p0, p1, pm, cols[k % cols.length]); }
    for (const [x, z] of [A, B]) if (!onRoad(x, z, .2, false)) { const w = .06; bg.vquad([x - w, 0, z], [x + w, 0, z], [x + w, 7, z], [x - w, 7, z], C(0x666666), C(0x666666)); } }
  root.add(new THREE.Mesh(bg.geo(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
}
// ---------- festivals at every temple, church and mosque; stalls, crowds and roadside parking at the busy spots ----------
// a crowd figure: legs, body and arms in one colour (mundu, saree, shirt), head in another; the crowd shuffles a little in a shader
const crowdT = { value: 0 }; let crowdSets = [], festPts = null, festStars = null;
function crowdMat(bob) { const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = sh => { sh.uniforms.uT = crowdT; sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    vec4 w_ = instanceMatrix * vec4(0., 0., 0., 1.); float p_ = w_.x * 1.7 + w_.z * 2.3;
    transformed.y += abs(sin(uT * ${bob.toFixed(2)} + p_)) * ${bob > 4 ? '.09' : '.025'} * step(.9, position.y); transformed.x += sin(uT * .7 + p_) * .03 * position.y;`); }; return m; }
let crowdKit = null;
function makeCrowdKit() {
  const W = 0xffffff, sk = 0xffffff;
  const cloth = mergeGeometries([cyl(.17, .14, .62, 0, 1.12, 0, W, 0, 0, 0, 6), cyl(.15, .2, .8, 0, .42, 0, W, 0, 0, 0, 6), cyl(.045, .04, .55, .21, 1.05, 0, W, 0, 0, .12, 4), cyl(.045, .04, .55, -.21, 1.05, 0, W, 0, 0, -.12, 4)]);
  const head = mergeGeometries([part(new THREE.SphereGeometry(.11, 6, 4), 0, 1.58, 0, sk), cyl(.04, .04, .1, 0, 1.46, 0, sk, 0, 0, 0, 4)]);
  const hair = part(new THREE.SphereGeometry(.118, 6, 3, 0, Math.PI * 2, 0, Math.PI * .5), 0, 1.6, -.01, 0x161210);
  const drum = mergeGeometries([cyl(.2, .2, .55, 0, .95, .3, 0xb5452a, Math.PI / 2, 0, 0, 8), cyl(.205, .205, .05, 0, .95, .58, 0xe9e2cc, Math.PI / 2, 0, 0, 8), cyl(.205, .205, .05, 0, .95, .02, 0xe9e2cc, Math.PI / 2, 0, 0, 8)]);
  return { cloth, head: mergeGeometries([head, hair]), drum, mat: crowdMat(1.2), matFast: crowdMat(9) };
}
// people as instanced figures; list: [x, z, h, clothColour]; when: hours they are out
function addCrowd(list, when, fast = false, drums = false) {
  if (!list.length) return; const K = crowdKit ||= makeCrowdKit(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const body = new THREE.InstancedMesh(K.cloth, fast ? K.matFast : K.mat, list.length), head = new THREE.InstancedMesh(K.head, fast ? K.matFast : K.mat, list.length), dr = drums ? new THREE.InstancedMesh(K.drum, fast ? K.matFast : K.mat, list.length) : null;
  list.forEach(([x, z, h, col], i) => { const s = .9 + (i * 7919 % 13) / 60; m.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, h, 0)), sc.set(s, s, s)); body.setMatrixAt(i, m); head.setMatrixAt(i, m); if (dr) dr.setMatrixAt(i, m);
    body.setColorAt(i, C(col)); head.setColorAt(i, C(SKIN[i % SKIN.length]).multiplyScalar(1.25)); });
  for (const im of [body, head, dr]) if (im) { im.castShadow = true; im.userData.keep = true; root.add(im); crowdSets.push({ im, when }); }
}
const CLOTH = [0xf8f6ee, 0xf3ecd6, 0xc0392b, 0x16a085, 0xf39c12, 0x8e44ad, 0x2980b9, 0xe84393, 0x2f6fb0, 0x27ae60, 0xf1c40f, 0x34495e, 0xd35400, 0xecf0f1, 0x7fb3d5];
const freeSpot = (x, z, m = .6) => !inBuilding(x, z) && !onRoad(x, z, m, false) && !onDeckRoad(x, z, 1) && !inWaterAt(x, z);
function deepWaterAt(x, z) { // ponds, lakes, the sea, and the rivers and canals (not drains); never on a road or a bridge deck
  if (onRoad(x, z, 0, true) || elevAt(x, z) > .4) return false; if (inWaterAt(x, z)) return true;
  for (const [w, f] of D.wlines || []) { if (w < 3) continue; const p = f._p ||= V(f); for (let k = 0; k + 1 < p.length; k++) { const a = p[k], b = p[k + 1]; if (Math.min(a[0], b[0]) - w > x || Math.max(a[0], b[0]) + w < x || Math.min(a[1], b[1]) - w > z || Math.max(a[1], b[1]) + w < z) continue; if (segD(x, z, a, b) < w / 2 - .5) return true; } }
  return false;
}
function inWaterAt(x, z) { for (const p of waterPolys()) if (x > p.bb[0] && x < p.bb[2] && z > p.bb[1] && z < p.bb[3] && pip(x, z, p.p)) return true; return false; }
let _wp = null; function waterPolys() { return _wp ||= [...D.water, ...(D.sea || [])].map(V).map(p => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const q of p) { a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[0]); d = Math.max(d, q[1]); } return { p, bb: [a, b, c, d] }; }); }
function scatter(cx, cz, r0, r1, n, test = freeSpot) { const out = []; for (let k = 0; k < n * 6 && out.length < n; k++) { const a = rnd() * 6.283, r = r0 + Math.sqrt(rnd()) * (r1 - r0), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; if (test(x, z) && !out.some(o => Math.abs(o[0] - x) < .55 && Math.abs(o[1] - z) < .55)) out.push([x, z]); } return out; }
// the side of a footprint that faces the nearest road: [x, z, facing angle] just outside it
function frontOf(p, cx, cz) { let best = null; for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283, dx = Math.sin(a), dz = Math.cos(a); for (let d = 4; d < 60; d += 2) { const x = cx + dx * d, z = cz + dz * d; if (inBuilding(x, z)) continue; if (onRoad(x, z, 0, false)) { if (!best || d < best[3]) best = [x, z, a, d]; break; } } } return best; }
let _feg = null; function festEleGeo() { // a temple elephant with its golden nettipattam, a mahout and a silk parasol above
  if (_feg) return _feg; const gold = 0xd4a017, grey = 0x5d5a57;
  return _feg = mergeGeometries([part(new THREE.SphereGeometry(1, 10, 7).scale(.95, 1.05, 1.7), 0, 2.05, 0, grey), part(new THREE.SphereGeometry(.7, 8, 6).scale(.9, 1, .9), 0, 2.6, 1.55, grey),
      cyl(.22, .1, 1.7, 0, 1.6, 2.1, grey, .25), ...[[.55, .9], [-.55, .9], [.55, -.9], [-.55, -.9]].map(([x, z]) => cyl(.26, .28, 1.4, x, .7, z, grey)), box(.08, 1.0, .8, .72, 2.55, 1.3, 0x6b6763), box(.08, 1.0, .8, -.72, 2.55, 1.3, 0x6b6763),
      box(.9, 1.3, .06, 0, 2.55, 2.1, gold, -.2), cyl(.06, .06, .6, .3, 2.0, 2.2, 0xf2f0e6, 1.2), cyl(.06, .06, .6, -.3, 2.0, 2.2, 0xf2f0e6, 1.2), box(1.9, .12, 1.6, 0, 3.05, -.1, 0xb71c1c),
      box(.36, .6, .3, 0, 3.4, .5, 0xf8f6ee), part(new THREE.SphereGeometry(.12, 6, 4), 0, 3.85, .5, 0x6e4630), cyl(.03, .03, 1.6, 0, 4.0, -.3, 0x8a6a3a), cyl(.05, .75, .5, 0, 4.9, -.3, 0xc62828, 0, 0, 0, 12), cyl(.75, .75, .14, 0, 4.6, -.3, gold, 0, 0, 0, 12)]);
}
function buildFestivals() {
  const pts = [], pcol = [], stars = [], deco = new GB(), elephants = [], drummers = [], tCrowd = [], cCrowd = [], mCrowd = [], mFew = [];
  const bulbs = (ax, ay, az, bx, by, bz, cols, sag = 1.2) => { const L = Math.hypot(bx - ax, bz - az, by - ay), n = Math.max(2, Math.floor(L / .9)); for (let k = 0; k <= n; k++) { const t = k / n; pts.push(ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t); const c = C(cols[k % cols.length]); pcol.push(c.r, c.g, c.b); } };
  const post = (x, z, h, col, r = .08) => { deco.vquad([x - r, 0, z], [x + r, 0, z], [x + r, h, z], [x - r, h, z], col, col); deco.vquad([x, 0, z - r], [x, 0, z + r], [x, h, z + r], [x, h, z - r], col, col); };
  const arch = (x, z, a, w, col1, col2, fringe) => { const ex = Math.cos(a), ez = -Math.sin(a), A = [x - ex * w / 2, z - ez * w / 2], B = [x + ex * w / 2, z + ez * w / 2];
    post(A[0], A[1], 4.4, C(0xb59b62), .12); post(B[0], B[1], 4.4, C(0xb59b62), .12);
    deco.vquad([A[0], 4.0, A[1]], [B[0], 4.0, B[1]], [B[0], 4.6, B[1]], [A[0], 4.6, A[1]], C(col1), C(col2));
    for (let u = .2; u < w; u += .35) { const fx = A[0] + ex * u, fz = A[1] + ez * u, c = C(fringe[Math.floor(u / .35) % fringe.length]); deco.tri([fx - ex * .15, 4.0, fz - ez * .15], [fx + ex * .15, 4.0, fz + ez * .15], [fx, 3.3 - (u * 7 % 3) * .12, fz], c, 0, 0, 0, true); }
    bulbs(A[0], 4.6, A[1], B[0], 4.6, B[1], [0xffd54f, 0xff7043, 0xffffff], .05); addObs(A[0], A[1], .2, 'M'); addObs(B[0], B[1], .2, 'M'); };
  let nT = 0, nC = 0, nM = 0;
  for (const b of D.buildings) { const kind = b[1]; if (kind < 1 || kind > 3) continue; const p = V(b[3]); if (p.length < 3) continue;
    let cx = 0, cz = 0; p.forEach(q => { cx += q[0]; cz += q[1]; }); cx /= p.length; cz /= p.length; const A = Math.abs(area(p)), R = Math.sqrt(A / Math.PI), H = Math.max(b[0], 6);
    seed = tseed(Math.round(cx), Math.round(cz), 6061); const fr = frontOf(p, cx, cz);
    const cols = kind === 1 ? [0xffd54f, 0xff7043, 0xffee58, 0xff5252, 0xffffff] : kind === 2 ? [0xffffff, 0xffeb3b, 0x40c4ff, 0xff5252, 0x69f0ae] : [0x00e676, 0xffffff, 0x00c853, 0xffffff];
    // strings of bulbs from the top down to the ground all round
    const nS = Math.min(12, 5 + Math.floor(R / 3));
    for (let k = 0; k < nS; k++) { const a = k / nS * 6.283 + rnd() * .2, r = R + 4 + rnd() * 3, gx = cx + Math.sin(a) * r, gz = cz + Math.cos(a) * r; if (inBuilding(gx, gz) || onRoad(gx, gz, .3, false)) continue; bulbs(cx + Math.sin(a) * R * .45, H + (kind === 2 ? 2 : .8), cz + Math.cos(a) * R * .45, gx, 2.2, gz, cols, .8); post(gx, gz, 2.3, C(0x6b6f73), .04); }
    if (!fr) continue; const [fx, fz, fa] = fr, ax = fx + (cx - fx) * .35, az = fz + (cz - fz) * .35, toB = Math.atan2(cx - fx, cz - fz);
    if (kind === 1) { nT++; // temple: a thoranam of tender coconut leaves at the gate, the flag mast, chenda melam and, at the bigger temples, caparisoned elephants
      if (freeSpot(ax, az, .3)) arch(ax, az, toB, 5.5, 0xc62828, 0xffb300, [0xd4e157, 0xc0ca33, 0xf9a825, 0xd4e157]);
      const mx = fx + (cx - fx) * .6 + Math.cos(toB) * 3, mz = fz + (cz - fz) * .6 - Math.sin(toB) * 3; if (A > 120 && freeSpot(mx, mz, .3)) { for (let y = 0; y < 13; y += 1.3) deco.vquad([mx - .16, y, mz], [mx + .16, y, mz], [mx + .14, y + 1.2, mz], [mx - .14, y + 1.2, mz], C(0xd4a017), C(0xf0c040)), deco.vquad([mx, y, mz - .16], [mx, y, mz + .16], [mx, y + 1.2, mz + .14], [mx, y + 1.2, mz - .14], C(0xb8860b), C(0xe0b030)); addObs(mx, mz, .3); }
      if (A > 90 || rnd() < .5) { // the melam: two rows of drummers facing each other in front of the temple
        const n = 6 + Math.floor(rnd() * 6), ex = Math.cos(toB), ez = -Math.sin(toB), bx = ax - Math.sin(toB) * 4, bz = az - Math.cos(toB) * 4;
        for (let k = 0; k < n; k++) { const row = k % 2 ? 1 : -1, u = (Math.floor(k / 2) - n / 4) * .8, x = bx + ex * u + Math.sin(toB) * row * 1.1, z = bz + ez * u + Math.cos(toB) * row * 1.1; if (freeSpot(x, z, .3)) drummers.push([x, z, toB + (row > 0 ? Math.PI : 0) + Math.PI / 2 * 0, 0xf8f6ee]); }
        if (A > 220 || rnd() < .25) for (let k = 0; k < (A > 500 ? 3 : 1); k++) { const x = bx - Math.sin(toB) * (4 + k * 0) + ex * (k - (A > 500 ? 1 : 0)) * 3.4, z = bz - Math.cos(toB) * 4 + ez * (k - (A > 500 ? 1 : 0)) * 3.4; if (freeSpot(x, z, 1.5)) { elephants.push([x, z, toB]); addObs(x, z, 1.4); } }
        for (const [x, z] of scatter(bx, bz, 3, 11, 18 + Math.floor(R))) tCrowd.push([x, z, Math.atan2(bx - x, bz - z), pick(CLOTH)]); } }
    else if (kind === 2) { nC++; // church: big star lanterns, an arch with festoons, the feast crowd
      if (freeSpot(ax, az, .3)) arch(ax, az, toB, 6, 0xffffff, 0x1565c0, [0xffeb3b, 0xffffff, 0x42a5f5]);
      for (let k = 0; k < 3; k++) { const a = toB + Math.PI + (k - 1) * .5, x = cx + Math.sin(a) * (R + 1), z = cz + Math.cos(a) * (R + 1); stars.push([x, H + 1.5 + k % 2, z, a, [0xff1744, 0xffea00, 0xffffff][k]]); }
      for (const [x, z] of scatter(ax, az, 1.5, 9, 14 + Math.floor(R * .8))) cCrowd.push([x, z, Math.atan2(cx - x, cz - z), pick(CLOTH)]); }
    else { nM++; // mosque: green and white lights, green flags; men in white gather at prayer time
      for (let k = 0; k < 6; k++) { const u = (k - 2.5) * 1.6, x = ax + Math.cos(toB) * u, z = az - Math.sin(toB) * u; if (!freeSpot(x, z, .3)) continue; post(x, z, 3.2, C(0x8a8a8a), .03); deco.tri([x, 3.2, z], [x, 2.6, z], [x + Math.sin(toB + 1.57) * .9, 2.9, z + Math.cos(toB + 1.57) * .9], C(k % 2 ? 0x00a651 : 0xffffff), 0, 0, 0, true); }
      const ppl = scatter(ax, az, 1, 8, 16 + Math.floor(R)); ppl.forEach(([x, z], i) => (i % 4 ? mCrowd : mFew).push([x, z, Math.atan2(cx - x, cz - z), i % 5 ? 0xf8f6ee : pick([0xf8f6ee, 0x2c3e50, 0x7fb3d5])])); } }
  if (pts.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(pcol, 3));
    festPts = new THREE.Points(g, new THREE.PointsMaterial({ size: .024, vertexColors: true, toneMapped: false, transparent: true, opacity: .95 })); festPts.userData.keep = true; root.add(festPts); }
  if (deco.p.length) { const m = new THREE.Mesh(deco.geo(), vcDS); m.castShadow = true; root.add(m); }
  if (stars.length) { const sh = new THREE.Shape(); for (let k = 0; k < 10; k++) { const r = k % 2 ? .45 : 1.1, a = k / 10 * 6.283; k ? sh.lineTo(Math.sin(a) * r, Math.cos(a) * r) : sh.moveTo(Math.sin(a) * r, Math.cos(a) * r); }
    const sg = new THREE.ExtrudeGeometry(sh, { depth: .3, bevelEnabled: false }).translate(0, 0, -.15); festStars = new THREE.InstancedMesh(sg, new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: .2 }), stars.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(); stars.forEach(([x, y, z, a, c], i) => { festStars.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(0, a, 0)), new THREE.Vector3(1, 1, 1))); festStars.setColorAt(i, C(c)); });
    festStars.userData.keep = true; root.add(festStars); }
  if (elephants.length) { const gold = 0xd4a017, grey = 0x5d5a57; // a temple elephant with its golden nettipattam, a mahout and a silk parasol above
    const g = festEleGeo();
    const im = new THREE.InstancedMesh(g, crowdMat(1.0), elephants.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    elephants.forEach(([x, z, a], i) => im.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0, z), q.setFromEuler(e.set(0, a + Math.PI, 0)), new THREE.Vector3(1, 1, 1)))); im.castShadow = true; im.userData.keep = true; root.add(im); crowdSets.push({ im, when: [6, 22.5] }); }
  addCrowd(drummers, [6, 22.5], true, true); addCrowd(tCrowd, [5.5, 22.5]); addCrowd(cCrowd, [6, 21.5]); addCrowd(mCrowd, [[12.2, 14.2], [17.8, 20.2], [5, 6.2]]); addCrowd(mFew, [5, 22]);
  console.info('festivals', { temples: nT, churches: nC, mosques: nM, bulbs: pts.length / 3, elephants: elephants.length, drummers: drummers.length });
}
// busy spots: beaches, the museum, the temple, the station, the mall — stalls along the road, a big crowd, and vehicles parked all along the roadside
const BUSY = [['Shanghumugham Beach', 8.4795, 76.9118, 420, 1], ['Kovalam Beach', 8.3850, 76.9782, 520, 1], ['Veli', 8.5106, 76.8880, 300, 1], ['Valiyathura Pier', 8.4706, 76.9185, 250, 1], ['Vizhinjam', 8.3790, 76.9905, 260, 1],
  ['Napier Museum', 8.5085, 76.9545, 260, 0], ['Padmanabhaswamy Temple', 8.4831, 76.9452, 300, 0], ['Thampanoor', 8.4878, 76.9519, 220, 0], ['Lulu Mall', 8.5140, 76.8995, 260, 0], ['Akkulam', 8.5211, 76.9068, 220, 0], ['Palayam', 8.5040, 76.9506, 200, 0]];
const busyXZ = () => BUSY.map(([n, lat, lon, r, beach]) => ({ n, x: (lon - 76.949) * 111320 * Math.cos(8.4935 * Math.PI / 180), z: -(lat - 8.4935) * 110574, r, beach }));
let busyHere = [];
function buildBusySpots() {
  busyHere = busyXZ().filter(s => s.x > bounds[0] && s.x < bounds[2] && s.z > bounds[1] && s.z < bounds[3]);
  // stretches of beach beside a road also count, wherever they are
  for (const f of D.sand || []) { const p = V(f); let cx = 0, cz = 0; p.forEach(q => { cx += q[0]; cz += q[1]; }); cx /= p.length; cz /= p.length; if (busyHere.some(s => Math.hypot(s.x - cx, s.z - cz) < s.r + 200)) continue;
    const nr = p.find(([x, z]) => onRoad(x, z, 40, false)); if (nr && Math.abs(area(p)) > 4000 && busyHere.length < 8) busyHere.push({ n: 'beach', x: nr[0], z: nr[1], r: 200, beach: 1 }); }
  if (!busyHere.length) return;
  const stalls = [], parked = [], cars = [], crowd = [], eve = [], pgrid = new Set(), pk = (x, z) => Math.round(x / 1.1) + ',' + Math.round(z / 1.1);
  for (const s of busyHere) { seed = tseed(Math.round(s.x), Math.round(s.z), 7070); const nBike0 = parked.length;
    // walk the roads inside the spot: stalls on one shoulder, vehicles parked nose to tail on both
    for (const r of roadsP) { if (r.br || r.cls > 2) continue; const L = r.c[r.c.length - 1];
      for (let d = 2; d < L - 2; d += 2.2) { const [x, z, tx, tz] = along(r.p, r.c, d); if (Math.hypot(x - s.x, z - s.z) > s.r) continue;
        for (const sd of [-1, 1]) { const o = r.w / 2 + .9, px = x - tz * o * sd, pz = z + tx * o * sd, h = Math.atan2(tx, tz); if (!freeSpot(px, pz, .2)) continue; const roll = rnd();
          if (roll < .5) { if (parked.length - nBike0 > 220 || Math.hypot(px - s.x, pz - s.z) > s.r * .75 || pgrid.has(pk(px, pz))) continue; pgrid.add(pk(px, pz)); parked.push([px, pz, h + (rnd() < .5 ? 1.25 : -1.25) + (rnd() - .5) * .3, pick([0xc0392b, 0x1f3a93, 0xf2f2f2, 0x111111, 0x7f8c8d, 0xe67e22, 0x16a085])]); } // scooters and bikes, slanted to the kerb
          else if (roll < .6 && cars.length < 28) { const o2 = r.w / 2 + 1.3, cx = x - tz * o2 * sd, cz = z + tx * o2 * sd; if (freeSpot(cx, cz, .1) && !onCarriage(cx, cz, .9) && !onCarriage(cx + tx * 2, cz + tz * 2, .9) && !onCarriage(cx - tx * 2, cz - tz * 2, .9) && !cars.some(q => Math.hypot(q[0] - cx, q[1] - cz) < 5) && !pgrid.has(pk(cx, cz))) cars.push([cx, cz, h + (sd > 0 ? 0 : Math.PI), rnd() < .45 ? 'auto' : 'car']); }
          else if (roll < .72 && stalls.length < 70) { const o3 = r.w / 2 + 2.6, sx = x - tz * o3 * sd, sz = z + tx * o3 * sd; if (freeSpot(sx, sz, .4) && !stalls.some(q => Math.hypot(q[0] - sx, q[1] - sz) < 4)) stalls.push([sx, sz, h + (sd > 0 ? Math.PI / 2 : -Math.PI / 2), s.beach ? Math.floor(rnd() * 5) : [0, 1, 3, 4][Math.floor(rnd() * 4)]]); } } } }
    // the crowd: on the sand and open ground of a beach, round the stalls elsewhere
    const n = s.beach ? 260 : 140, test = (x, z) => freeSpot(x, z, 1);
    scatter(s.x, s.z, 0, s.r * .8, n, test).forEach(([x, z], i) => (i % 3 ? crowd : eve).push([x, z, rnd() * 6.28, pick(CLOTH)]));
    for (const st of stalls) for (let k = 0; k < 2; k++) { const a = st[2] + (rnd() - .5) * 1.6, x = st[0] + Math.sin(a) * (1.8 + rnd()), z = st[1] + Math.cos(a) * (1.8 + rnd()); if (freeSpot(x, z, .3)) crowd.push([x, z, a + Math.PI, pick(CLOTH)]); } }
  // stall kinds: 0 snacks (bajji, peanuts) under a beach umbrella, 1 tender coconuts, 2 ice cream cart, 3 balloons and toys, 4 bangles and trinkets
  const umb = (c1, c2) => [...Array(8)].map((_, k) => part(new THREE.ConeGeometry(1.25, .5, 8, 1, true, k / 8 * 6.283, 6.283 / 8), 0, 2.45, 0, k % 2 ? c1 : c2));
  const KINDS = [mergeGeometries([box(1.4, .85, .8, 0, .45, 0, 0x8d5a34), box(1.2, .35, .6, 0, 1.05, 0, 0xdfe8ea), cyl(.03, .03, 2.4, 0, 1.2, 0, 0x777777), ...umb(0xd32f2f, 0xffeb3b), box(.9, .06, .4, 0, .92, .1, 0xe0a030)]),
    mergeGeometries([...[...Array(14)].map((_, k) => part(new THREE.SphereGeometry(.2, 6, 4), (k % 5 - 2) * .32, .2 + Math.floor(k / 5) * .28, (k % 2) * .2, 0x7cb342)), box(.6, .5, .5, 1.0, .25, 0, 0x6d4c41), cyl(.03, .03, 2.4, .9, 1.2, -.4, 0x777777), ...umb(0x2e7d32, 0xffffff)]),
    mergeGeometries([box(1.2, .9, .7, 0, .65, 0, 0xffffff), box(1.22, .25, .72, 0, 1.15, 0, 0xec407a), cyl(.25, .25, .06, .45, .25, .36, 0x222222, Math.PI / 2, 0, 0, 10), cyl(.25, .25, .06, -.45, .25, .36, 0x222222, Math.PI / 2, 0, 0, 10), cyl(.03, .03, 2.3, 0, 1.2, 0, 0x777777), ...umb(0xec407a, 0xffffff)]),
    mergeGeometries([cyl(.03, .03, 2.6, 0, 1.3, 0, 0x8a6a3a), ...[...Array(12)].map((_, k) => part(new THREE.SphereGeometry(.22, 6, 4).scale(1, 1.2, 1), Math.cos(k) * .45, 2.5 + (k % 3) * .3, Math.sin(k) * .45, [0xff1744, 0xffea00, 0x00e5ff, 0x76ff03, 0xd500f9, 0xff9100][k % 6])), box(1.0, .7, .6, .9, .35, 0, 0x5d4037)]),
    mergeGeometries([box(1.8, .8, .9, 0, .4, 0, 0x6d4c41), ...[...Array(10)].map((_, k) => cyl(.08, .08, .04, (k % 5 - 2) * .3, .84, (Math.floor(k / 5) - .5) * .3, [0xffd600, 0xff1744, 0x2979ff, 0x00e676, 0xff4081][k % 5], 0, 0, 0, 8)), box(2.2, .05, 1.5, 0, 2.2, 0, 0x1f5fa8, .1), ...[[-1, -.6], [1, -.6], [-1, .6], [1, .6]].map(([x, z]) => cyl(.03, .03, 2.2, x, 1.1, z, 0x555555))])];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  KINDS.forEach((g, k) => { const list = stalls.filter(s => s[3] === k); if (!list.length) return; const im = new THREE.InstancedMesh(g, vcMat, list.length); list.forEach(([x, z, h], i) => { im.setMatrixAt(i, m.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, h, 0)), one)); addObs(x, z, .9, 'M'); }); im.castShadow = true; root.add(im); });
  if (parked.length) { const K = scapeKit ||= makeScapeKit(), im = new THREE.InstancedMesh(K.bike, K.bikeM, parked.length); parked.forEach(([x, z, h, c], i) => { im.setMatrixAt(i, m.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, h, 0)), one)); im.setColorAt(i, C(c)); addObs(x, z, .45, 'M'); }); im.castShadow = true; root.add(im); }
  const carCols = [0xffffff, 0xd9d9d9, 0x9aa3ab, 0x1f1f1f, 0xb3121b, 0x1f4fa0, 0xe8e2d0];
  for (const [x, z, h, t] of cars) { const g = t === 'auto' ? makeAuto() : makeCar(pick(carCols), pick(['hatch', 'hatch', 'sedan', 'suv'])); g.position.set(x, 0, z); g.rotation.y = h; root.add(g); addObs(x, z, t === 'auto' ? 1.1 : 1.6, 'C'); parkable(x, z, h, t === 'auto' ? 'auto' : 'car', () => { root.remove(g); dropObs(x, z, 1.7); }, null, g); }
  addCrowd(crowd, [6, 22]); addCrowd(eve, [[16, 21.5], [6.5, 9]]);
  console.info('busy spots', busyHere.map(s => s.n), { stalls: stalls.length, bikes: parked.length, cars: cars.length, people: crowd.length + eve.length });
}
// ---------- every kind of place looks like itself: ambulances and visitors at hospitals, pupils and school vans at opening and closing time,
// flower stalls, footwear and devotees at temples, buses and passengers at the bus stand, stalls and shoppers at the market ----------
function themeOf(name, kind, sub) {
  const n = name || '';
  if (/fire (and rescue )?station|fire ?force|fire & rescue/i.test(n)) return 'fire';
  if (/police station/i.test(n)) return 'police';
  if (/railway station|rly station|railway/i.test(n)) return 'rail';
  if (/bus (station|stand|terminal|depot)|ksrtc/i.test(n)) return 'busst';
  if (/market|chantha|chanta/i.test(n)) return 'market';
  if (/hospital|medical college/i.test(n)) return 'hospital';
  if (/clinic|health cent|dispensary|\bphc\b/i.test(n)) return 'clinic';
  if (/college|university|polytechnic|engineering/i.test(n)) return 'college';
  if (/school|vidyalaya/i.test(n)) return 'school';
  if (/cinema|theatre|theater|talkies/i.test(n)) return 'cinema';
  if (kind === 1) return 'temple'; if (kind === 2) return 'church'; if (kind === 3) return 'mosque';
  return { 1: 'school', 2: 'college', 3: 'hospital', 5: 'hotel', 6: 'office', 8: 'cinema' }[sub] || null;
}
const themeVeh = []; let themeVT = 0, themeStats = null, ambTpl = null, polTpl = null, fireTpl = null, themeKit = null;
function makeFireEngine() {
  if (!fireTpl) { const k = kit(), W = 2.3, col = 0xc8102e; lorryCab(k, W, col, 3.3);
    addP(k, col, rbox(W, 1.9, 4.9, 0, 1.75, -.9, col, .1)); k.trim.push(box(W + .02, .14, 4.9, 0, 1.3, -.9, 0xf2f2f2), box(1.1, .3, 6.9, 0, .62, .05, 0x1a1a1a));
    for (const s of [1, -1]) k.chrome.push(box(.07, .07, 5.6, s * .32, 2.95, -.7, 0)); for (let z = -3.3; z < 2; z += .45) k.chrome.push(box(.64, .05, .05, 0, 2.95, z, 0));
    for (const s of [1, -1]) { addWheel(k, s * (W / 2 - .15), .5, 2.3, .5, .32); addWheel(k, s * (W / 2 - .15), .5, -2.4, .5, .32); }
    fireTpl = assemble(k); fireTpl.add(blob(W + .6, 7.6)); lightBar(fireTpl, 2.7, 2.6, 1.4, [0xff1020, 0xff1020, 0xff1020]); }
  return fireTpl.clone(); }
function makeThemeKit() { // the small things that make a place: all in local space, facing +z (the road)
  const sph = (r, x, y, z, c, sy = 1) => part(new THREE.SphereGeometry(r, 6, 4).scale(1, sy, 1), x, y, z, c);
  const canopy = (col) => [box(2.1, .06, 1.4, 0, 2.15, 0, col, .06), ...[[-1, -.65], [1, -.65], [-1, .65], [1, .65]].map(([x, z]) => cyl(.03, .03, 2.15, x, 1.07, z, 0x555555))];
  const FL = [0xffc107, 0xff7a00, 0xf5f5f0, 0xd81b60, 0xffc107];
  const flower = mergeGeometries([box(1.6, .8, .8, 0, .4, 0, 0x7a4b2a), ...[...Array(12)].map((_, k) => sph(.15, (k % 6 - 2.5) * .26, .88, (Math.floor(k / 6) - .5) * .3, FL[k % 5], .6)),
    ...[...Array(7)].map((_, k) => cyl(.045, .045, .9, (k - 3) * .26, 1.62, .55, FL[k % 5], 0, 0, 0, 5)), ...canopy(0x1f5fa8)]);
  const VG = [0xd32f2f, 0x4caf50, 0x8e3a59, 0xf2c12e, 0xef6c00, 0x7cb342];
  const veg = mergeGeometries([box(1.9, .75, .95, 0, .37, 0, 0x8d6e4a), ...[...Array(8)].map((_, k) => sph(.3, (k % 4 - 1.5) * .45, .85, (Math.floor(k / 4) - .5) * .4, VG[k % 6], .45)),
    box(.5, .4, .4, 1.25, .2, .3, 0x6d4c41), ...canopy(0xe65100)]);
  const fish = mergeGeometries([box(1.3, .35, .9, 0, .17, 0, 0x5d4037), ...[[-.35, 0], [.35, 0]].map(([x, z]) => cyl(.38, .3, .18, x, .44, z, 0xb0b6ba, 0, 0, 0, 12)),
    ...[...Array(10)].map((_, k) => box(.26, .05, .07, (k < 5 ? -.35 : .35) + ((k % 5) - 2) * .04, .55, ((k % 5) - 2) * .09, 0x8fa9b8, 0, k, 0)), cyl(.35, .3, .2, .9, .1, .5, 0x2a6fb0, 0, 0, 0, 10), ...canopy(0x2e7d32)]);
  const FW = [0x1a1a1a, 0x5d4037, 0x8d6e63, 0xc62828, 0x1565c0, 0xf5f5f5, 0x2e7d32];
  const shoes = mergeGeometries([...Array(18)].map((_, k) => box(.11, .05, .27, ((k * 37) % 14 - 7) * .1, .03 + (k % 3) * .02, ((k * 53) % 9 - 4) * .1, FW[k % 7], 0, k * 1.3, 0)));
  const hsign = mergeGeometries([box(.1, 2.6, .1, 0, 1.3, 0, 0x7a7a7a), box(.9, .9, .06, 0, 2.5, 0, 0x1f5fa8), box(.12, .6, .07, -.22, 2.5, .01, 0xffffff), box(.12, .6, .07, .22, 2.5, .01, 0xffffff), box(.44, .12, .07, 0, 2.5, .01, 0xffffff)]);
  const shelter = mergeGeometries([box(9, .12, 3.2, 0, 3.1, 0, 0x9aa3a8, .08), ...[-4.2, -1.4, 1.4, 4.2].map(x => cyl(.1, .1, 3.1, x, 1.55, -1.3, 0x6b6f73)), box(8.4, .1, .5, 0, .5, -1.0, 0x8a6a3a), ...[-3.5, 0, 3.5].map(x => box(.08, .5, .4, x, .25, -1.0, 0x555555))]);
  return { flower, veg, fish, shoes, hsign, shelter };
}
function buildPlaceThemes() {
  const T = themeKit ||= makeThemeKit(), inst = { flower: [], veg: [], fish: [], shoes: [], hsign: [], shelter: [] }, groups = new Map(), bikeSets = new Map(), vehs = [];
  const crowd = (when) => { let g = groups.get(when); if (!g) groups.set(when, g = []); return g; };
  const anchors = [];
  for (const b of D.buildings) { const kind = b[1], sub = b[4] || 0; let th = themeOf(b[5], kind, sub); if (!th) continue; const p = V(b[3]); if (p.length < 3) continue;
    let cx = 0, cz = 0; p.forEach(q => { cx += q[0]; cz += q[1]; }); cx /= p.length; cz /= p.length; if (cx < bounds[0] || cx > bounds[2] || cz < bounds[1] || cz > bounds[3]) continue;
    const A = Math.abs(area(p)), min = { school: 120, college: 200, hospital: 150, office: 250, hotel: 200, cinema: 150 }[th] || 30; if (A < min) { if (th !== 'hospital') continue; th = 'clinic'; }
    anchors.push({ th, p, cx, cz, A }); }
  for (const [en, x, z] of D.labels || []) { const th = themeOf(en, 0, 0); if (th) anchors.push({ th, p: null, cx: x, cz: z, A: 400 }); }
  for (const [en, , x, z] of D.places || []) { const th = themeOf(en, 0, 0); if (th && th !== 'school' && th !== 'college') anchors.push({ th, p: null, cx: x, cz: z, A: 400 }); }
  const PRI = ['hospital', 'fire', 'police', 'busst', 'rail', 'school', 'market', 'temple', 'mosque', 'church', 'clinic', 'college', 'cinema', 'office', 'hotel'];
  anchors.sort((a, b) => PRI.indexOf(a.th) - PRI.indexOf(b.th) || b.A - a.A);
  const CAP = { hospital: 10, clinic: 14, school: 34, college: 12, office: 14, hotel: 10, cinema: 8, police: 8, fire: 3, rail: 3, busst: 5, market: 8, temple: 40, church: 24, mosque: 24 }, cnt = {}, used = [];
  let nVeh = 0; const VCAP = 64;
  let here = null; // the road the current place fronts: parked vehicles line up along it where they stand, not along a straight line off one segment
  const clearOfLanes = (x, z, h, r) => { const fx = Math.sin(h), fz = Math.cos(h); for (const a of [-r * .85, 0, r * .85]) if (onCarriage(x + fx * a, z + fz * a, .35)) return false; return true; };
  const park = (mk, x, z, h, r, when) => { if (nVeh >= VCAP || !isFinite(x) || !freeSpot(x, z, .2) || vehs.some(q => Math.hypot(q[0] - x, q[1] - z) < r + q[2])) return false;
    if (here) { const q = roadSegsNear(x, z, 25, 6).find(c => c.ri === here.ri); if (q) h += wrapA(Math.atan2(q.tx, q.tz) - here.hR); } // turn with the road's bend at this spot
    if (!clearOfLanes(x, z, h, r)) return false; // never standing in a carriageway (this road's, or another's at a junction)
    const g = mk(); g.position.set(x, 0, z); g.rotation.y = h; root.add(g); addObs(x, z, r, 'C'); vehs.push([x, z, r, (mk.name || String(mk).replace(/[^a-zA-Z]/g, '').slice(0, 24))]); nVeh++; themeVeh.push({ g, x, z, when });
    { const tv = themeVeh[themeVeh.length - 1], src = (mk.name || '') + String(mk), k = /makeBus/.test(src) ? 'bus' : /makeAuto/.test(src) ? 'auto' : /FireEngine/.test(src) ? 'lorry' : /Heavy|Ambulance/.test(src) ? 'suv' : 'car'; parkable(x, z, h, k, () => { tv.taken = true; tv.g.visible = false; dropObs(x, z, r + .2); }, () => tv.g.visible, tv.g); }
    return true; };
  const bikes = (when, x, z, h) => { if (!isFinite(x) || !freeSpot(x, z, .1) || onCarriage(x, z, .3)) return; let L = bikeSets.get(when); if (!L) bikeSets.set(when, L = []); L.push([x, z, h, pick([0xc0392b, 0x1f3a93, 0xf2f2f2, 0x111111, 0x7f8c8d, 0xe67e22])]); };
  const ppl = (x, z, r0, r1, n, col, when, lx, lz) => { for (const [px, pz] of scatter(x, z, r0, r1, n, (qx, qz) => freeSpot(qx, qz, .5))) crowd(when).push([px, pz, lx === undefined ? rnd() * 6.28 : Math.atan2(lx - px, lz - pz), typeof col === 'function' ? col() : col]); };
  const put = (k, x, z, h, r = .9) => { if (!isFinite(x) || !freeSpot(x, z, .3) || onCarriage(x, z, .3) || inst[k].some(q => Math.hypot(q[0] - x, q[1] - z) < 2.2)) return false; inst[k].push([x, z, h]); if (r) addObs(x, z, r, 'M'); return true; };
  // when each crowd is out (hours of the game clock; some only on school days, Fridays or Sundays)
  const W = { day: [6.5, 21.5], night: [[21.5, 24], [0, 6.5]], all: [0, 24], schoolGate: h => !isSunday() && ((h > 8.2 && h < 9.5) || (h > 15.4 && h < 16.6)), schoolIn: h => !isSunday() && h >= 9.5 && h <= 15.4,
    college: h => !isSunday() && h > 8.5 && h < 17.2, office: h => !isSunday() && h > 9.8 && h < 17.2, temple: [[5, 11], [17, 20.5]], sunday: h => isSunday() && h > 7 && h < 11, friday: h => CLOCK.day === 5 && h > 12.2 && h < 14.2,
    shows: [[10.6, 11.2], [13.6, 14.2], [17.6, 18.3], [20.6, 21.3]], cineDay: [10, 23.5], market: [[6, 12], [16, 20.5]], station: [4.5, 23.5] };
  const SAREE = [0xf3ecd6, 0xf8f6ee, 0xd81b60, 0xf39c12, 0x8e44ad, 0xc0392b, 0x16a085], n0 = {};
  for (const a of anchors) { const th = a.th; if ((cnt[th] || 0) >= CAP[th] || used.some(u => u.th === th && Math.hypot(u.x - a.cx, u.z - a.cz) < (th === 'hospital' || th === 'college' ? 150 : 70))) continue;
    let fx, fz; if (a.p) { const fr = frontOf(a.p, a.cx, a.cz); if (!fr) continue; fx = fr[0]; fz = fr[1]; } else { const s = roadSegsNear(a.cx, a.cz, 80, 1)[0]; if (!s) continue; fx = s.px; fz = s.pz; }
    const S = roadSegsNear(fx, fz, 15, 1)[0]; if (!S || roadsP[S.ri].br) continue; const rw = roadsP[S.ri].w, tx = S.tx, tz = S.tz;
    let nx = -tz, nz = tx; if (nx * (a.cx - S.px) + nz * (a.cz - S.pz) < 0) { nx = -nx; nz = -nz; }
    const RR = roadsP[S.ri], RL = RR.c[RR.c.length - 1], sS = RR.c[S.k] + Math.hypot(S.px - RR.p[S.k][0], S.pz - RR.p[S.k][1]);
    const at = (u, o) => { const ss = sS + u; if (ss < 2 || ss > RL - 2) return [NaN, NaN]; // past the end of this road (into a junction or another road): no spot
      const [x, z, qx, qz] = along(RR.p, RR.c, ss); let mx = -qz, mz = qx; if (mx * nx + mz * nz < 0) { mx = -mx; mz = -mz; } return [x + mx * (rw / 2 + o), z + mz * (rw / 2 + o)]; };
    const hR = Math.atan2(tx, tz), hOut = Math.atan2(-nx, -nz), [gx, gz] = at(0, 3); here = { ri: S.ri, hR };
    const near = (mk, u, o, h, r, when) => { for (const du of [0, 3, -3, 6, -6, 10, -10, 15, -15, 21, -21]) for (const doff of [0, 2.5, 5.5]) if (park(mk, ...at(u + du, o + doff), h, r, when)) return true; return false; };
    const lx = a.p ? a.cx : gx + nx * 20, lz = a.p ? a.cz : gz + nz * 20, R = Math.sqrt(a.A / Math.PI);
    seed = tseed(Math.round(a.cx), Math.round(a.cz), 9191); cnt[th] = (cnt[th] || 0) + 1; used.push({ th, x: a.cx, z: a.cz, gx, gz, h: hOut });
    if (th === 'hospital' || th === 'clinic') { const big = th === 'hospital';
      put('hsign', ...at(big ? -4 : -2.5, 1.2), hOut, .2);
      if (big) { for (let k = 0; k < (a.A > 3000 ? 3 : a.A > 1000 ? 2 : 1); k++) near(() => (ambTpl ||= makeAmbulance().mesh).clone(), 5 + k * 6.4, 1.45, hR, 2.4);
        for (let k = 0; k < 4; k++) near(makeAuto, -8 - k * 3.2, 1.25, hR + Math.PI, 1.2); }
      else near(makeAuto, -6, 1.25, hR + Math.PI, 1.2);
      ppl(gx, gz, .5, big ? 8 : 3.5, big ? 26 : 6, () => pick(CLOTH), W.day, lx, lz);
      ppl(gx, gz, .5, 5, big ? 5 : 1, () => pick([0xffffff, 0xffffff, 0x9fd3e6]), W.all, lx, lz);
      if (big) ppl(gx, gz, .5, 4, 6, () => pick(CLOTH), W.night, lx, lz); }
    else if (th === 'school') { const uni = pick([0x1f3a93, 0x7b1f2b, 0x2e6b3a, 0x5a3d8a, 0x3b6fb6]), col = () => rnd() < .55 ? uni : 0xf4f4f4;
      ppl(gx, gz, .5, 8, 18 + Math.min(22, a.A / 60), col, W.schoolGate, lx, lz);
      if (a.p) ppl(a.cx, a.cz, R + 2, R + 14, 12, col, W.schoolIn);
      for (let k = 0; k < (a.A > 900 ? 3 : 1); k++) near(() => makeHeavy('van', 0), 6 + k * 5.2, 1.5, hR, 1.9, W.schoolGate);
      for (let k = 0; k < 6; k++) bikes(W.schoolGate, ...at(-5 - k * 1.1, 1.0), hR + 1.3); }
    else if (th === 'college') { ppl(gx, gz, .5, 9, 18, () => pick(CLOTH), W.college, lx, lz); for (let k = 0; k < 16; k++) bikes(W.college, ...at(-4 - k * 1.05, 1.0), hR + 1.3); }
    else if (th === 'office') { ppl(gx, gz, .5, 5, 10, () => pick(CLOTH), W.office, lx, lz); park(() => makeCar(0xf4f4f2, 'sedan'), ...at(6, 1.4), hR, 1.8, W.office); for (let k = 0; k < 8; k++) bikes(W.office, ...at(-4 - k * 1.05, 1.0), hR + 1.3); }
    else if (th === 'hotel') { park(() => makeCar(pick([0xffffff, 0x1f1f1f, 0x9aa3ab]), pick(['sedan', 'suv'])), ...at(5, 1.4), hR, 1.8); ppl(gx, gz, .3, 1.5, 1, 0x7b1f2b, W.all, lx, lz); ppl(gx, gz, 1, 5, 5, () => pick(CLOTH), W.day); }
    else if (th === 'cinema') { ppl(gx, gz, .5, 9, 40, () => pick(CLOTH), W.shows, lx, lz); for (let k = 0; k < 20; k++) bikes(W.cineDay, ...at(-4 - k * 1.05, 1.0), hR + 1.3); }
    else if (th === 'police') { near(() => (polTpl ||= makePolice().mesh).clone(), 6, 1.45, hR, 2.2); ppl(gx, gz, .5, 3, 3, 0xb8985a, W.all, gx + tx, gz + tz); ppl(gx, gz, 1, 4, 3, () => pick(CLOTH), W.day, lx, lz); }
    else if (th === 'fire') { const [x, z] = at(0, 5.5); if (!park(makeFireEngine, x, z, hOut, 2.6)) near(makeFireEngine, 6, 1.6, hR, 2.6); ppl(gx, gz, .5, 4, 3, 0x2b3a55, W.all); }
    else if (th === 'rail' || th === 'busst') { const bus = th === 'busst';
      if (bus) { for (let k = 0; k < 4; k++) near(() => makeBus(BUSLIV[k % 2 ? 0 : Math.floor(rnd() * BUSLIV.length)]), 9 + k * 12.5, 2.0, hR, 3.4); put('shelter', ...at(-6, 3.2), hOut, 0); }
      for (let k = 0; k < (bus ? 4 : 8); k++) near(makeAuto, -12 - k * 3.2, 1.25, hR + Math.PI, 1.2);
      ppl(gx, gz, .5, 10, bus ? 40 : 46, () => pick(CLOTH), W.station, lx, lz); ppl(gx, gz, .5, 8, 10, () => pick(CLOTH), W.night);
      for (let k = 0; k < 14; k++) bikes(W.all, ...at(-3 - k * 1.05, 1.0), hR + 1.3); }
    else if (th === 'market') { let ns = 0; for (let u = -14; u <= 14 && ns < 9; u += 3.2) { const [x, z] = at(u, 2.3); if (put(rnd() < .3 ? 'fish' : 'veg', x, z, hOut)) { ns++; if (freeSpot(x + nx * 1.4, z + nz * 1.4, .3)) crowd(W.market).push([x + nx * 1.4, z + nz * 1.4, hOut, pick(SAREE)]); } }
      ppl(...at(0, 3.5), .5, 12, 40, () => pick(CLOTH), W.market); for (let k = 0; k < 10; k++) bikes(W.day, ...at(-16 - k * 1.05, 1.0), hR + 1.3); }
    else if (th === 'temple' || th === 'mosque' || th === 'church') {
      if (th !== 'church') { const sx = gx + (lx - gx) * .25, sz = gz + (lz - gz) * .25; if (!inBuilding(sx, sz) && !onRoad(sx, sz, .3, false)) inst.shoes.push([sx, sz, hOut]); }
      if (th === 'temple') { put('flower', ...at(-4.2, 2.3), hOut); if (a.A > 150) put('flower', ...at(4.2, 2.3), hOut);
        const qn = 8 + Math.min(10, Math.floor(a.A / 40)); for (let k = 0; k < qn; k++) { const t = .15 + k / qn * .6, x = gx + (lx - gx) * t + tx * (k % 2) * .35, z = gz + (lz - gz) * t + tz * (k % 2) * .35; if (freeSpot(x, z, .3)) crowd(W.temple).push([x, z, Math.atan2(lx - gx, lz - gz), pick(SAREE)]); } }
      if (th === 'mosque') ppl(gx, gz, .5, 9, 30, () => rnd() < .8 ? 0xf8f6ee : pick([0x2c3e50, 0x7fb3d5]), W.friday, lx, lz);
      if (th === 'church') ppl(gx, gz, .5, 9, 30, () => pick(SAREE.concat(CLOTH)), W.sunday, lx, lz); } }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  for (const k in inst) { const L = inst[k]; if (!L.length) continue; const im = new THREE.InstancedMesh(T[k], vcMat, L.length); L.forEach(([x, z, h], i) => im.setMatrixAt(i, m.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, h, 0)), one))); im.castShadow = k !== 'shoes'; im.userData.keep = true; root.add(im); }
  for (const [when, L] of bikeSets) { const K = scapeKit ||= makeScapeKit(), im = new THREE.InstancedMesh(K.bike, K.bikeM, L.length); L.forEach(([x, z, h, c], i) => { im.setMatrixAt(i, m.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, h, 0)), one)); im.setColorAt(i, C(c)); }); im.castShadow = true; im.userData.keep = true; root.add(im); crowdSets.push({ im, when }); }
  for (const [when, L] of groups) addCrowd(L, when);
  themeStats = { cnt, used, vehicles: nVeh, vehs }; console.info('place themes', cnt, { vehicles: nVeh, people: [...groups.values()].reduce((s, L) => s + L.length, 0) });
}
function updateFest(dt) {
  crowdT.value += dt; const h = hourNow(); const on = w => typeof w === 'function' ? w(h) : Array.isArray(w[0]) ? w.some(([a, b]) => h >= a && h < b) : h >= w[0] && h < w[1];
  for (const c of crowdSets) c.im.visible = on(c.when);
  if ((themeVT -= dt) < 0) { themeVT = .5; { const R = 212 + 330 * PERF.near[PERF.lvl]; for (const c of farChunks) c.im.visible = Math.abs(c.x - bus.x) < R && Math.abs(c.z - bus.z) < R; } for (const t of themeVeh) t.g.visible = !t.taken && Math.abs(t.x - bus.x) < 350 * PERF.near[PERF.lvl] && Math.abs(t.z - bus.z) < 350 * PERF.near[PERF.lvl] && (!t.when || on(t.when)); } // parked vehicles at the places: only those near you are drawn
  const night = h < 6.3 || h > 18.2; if (festPts) { festPts.material.color.setScalar(night ? 1.15 : .8); festPts.material.size = (night ? .32 : .24) * S; /* points are not scaled with the miniature root */ } if (festStars) festStars.material.emissiveIntensity = night ? 1.6 : .2;
}
// street dogs napping on the footpaths and at the road edge (the bus steers round them), and cows ambling along the roadside
const dogs = [];
function makeDog(col) { const parts = [box(.26, .22, .62, 0, .36, 0, col), box(.18, .18, .24, 0, .52, .38, col), box(.12, .09, .14, 0, .48, .55, col), box(.05, .1, .04, .06, .64, .34, col), box(.05, .1, .04, -.06, .64, .34, col), cyl(.025, .02, .3, 0, .48, -.38, col, -.9)];
  for (const [x, z] of [[.09, .22], [-.09, .22], [.09, -.22], [-.09, -.22]]) parts.push(cyl(.035, .03, .28, x, .14, z, col)); return new THREE.Mesh(mergeGeometries(parts), vcMat); }
function makeSleepingDog(col) { return new THREE.Mesh(mergeGeometries([box(.3, .16, .6, 0, .09, 0, col), box(.18, .14, .22, .08, .08, .38, col, 0, .4), cyl(.025, .02, .3, .1, .05, -.38, col, Math.PI / 2, 0, .4), box(.12, .06, .3, .18, .04, .1, col)]), vcMat); }
function makeCow() { const k = kit(), wh = 0xe9e4d8, br = 0x8a6a4a; addP(k, wh, rbox(.62, .62, 1.55, 0, 1.05, 0, wh, .2)); addP(k, br, rbox(.64, .4, .5, 0, 1.15, -.3, br, .15));
  addP(k, wh, rbox(.3, .34, .5, 0, 1.25, .98, wh, .1)); addP(k, br, box(.2, .16, .14, 0, 1.12, 1.25, 0x3a2a20)); k.trim.push(cyl(.025, .02, .22, .12, 1.48, .92, 0x3a3a3a, -.4, 0, -.5), cyl(.025, .02, .22, -.12, 1.48, .92, 0x3a3a3a, -.4, 0, .5), cyl(.02, .02, .7, 0, .85, -.82, 0x8a6a4a, .3), box(.22, .25, .3, 0, 1.4, .3, 0xe9e4d8));
  for (const [x, z] of [[.2, .55], [-.2, .55], [.2, -.55], [-.2, -.55]]) k.trim.push(cyl(.06, .05, .78, x, .39, z, 0xe9e4d8)); const g = assemble(k); g.add(blob(.9, 1.9)); return g; }
function buildAnimals() {
  seed = 1357; const DC = [0xb07a3c, 0xd9c29a, 0x2b2420, 0x8a5a2b, 0xe8e0d0];
  for (let k = 0; k < 18; k++) { const r = pick(roadsP.filter(r => !r.br && r.cls < 3)), L = r.c[r.c.length - 1], s = rnd() * L, [x, z, tx, tz] = along(r.p, r.c, s); if (project(x, z).d > 160) continue;
    const onEdge = false, sd = rnd() < .5 ? 1 : -1, o = onEdge ? r.w / 2 - .35 : r.w / 2 + 1 + rnd() * .6, px = x - tz * o * sd, pz = z + tx * o * sd; if (inBuilding(px, pz) || elevAt(px, pz) > .1) continue;
    const sleeping = onEdge || rnd() < .6, m = sleeping ? makeSleepingDog(pick(DC)) : makeDog(pick(DC)); m.position.set(px, (onEdge ? [.16, .13, .1][r.cls] : .36), pz); m.rotation.y = Math.atan2(tx, tz) + (rnd() - .5) * 2; m.castShadow = true; root.add(m);
    if (onEdge) addObs(px, pz, .5, 'A'); dogs.push({ m, sleeping, t: rnd() * 6, x: px, z: pz }); }
  // cows join the traffic model as very slow road users, so vehicles queue and overtake them like the real thing
  const long = links.filter(l => l.len > 60 && !l.ow);
  for (let k = 0; k < 3; k++) { const mesh = makeCow(), v = { t: 'cow', mesh, len: 1.9, hw: .4, vmax: .45, speed: 0, x: 0, z: 0, h: 0, stuck: 0, ghost: 0 };
    for (let tries = 0; tries < 40; tries++) { const l = pick(long); v.link = links.indexOf(l); v.dir = rnd() < .5 ? 1 : -1; v.s = rnd() * l.len; placeVeh(v, 0); if (project(v.x, v.z).d < 150 && !vehicles.some(o => Math.hypot(o.x - v.x, o.z - v.z) < 10)) break; }
    v.h = v.th; mesh.position.set(v.x, 0, v.z); root.add(mesh); vehicles.push(v); }
}
function updateLife(dt) {
  hornGap -= dt; updateWeather(dt);
  for (const police of polices) police.h = Math.atan2(police.sg.x - police.x, police.sg.z - police.z) + Math.sin((police.idle || 0) * .25 + police.i) * 1.3; // turns to wave each arm of the junction through
  for (const d of dogs) { d.t += dt; if (d.sleeping) d.m.scale.y = 1 + Math.sin(d.t * 1.6) * .04; else d.m.rotation.y += Math.sin(d.t * .4) * dt * .3; }
  updateWild(dt);
}
// ---------- the forest's own: wild elephants, gaur, sambar, spotted deer, wild boar, bonnet macaques and peafowl (hill areas only) ----------
// Herds graze in the forest within sight of the road. Elephants now and then walk out and cross, and may stand on the road for a while:
// traffic stops and waits for them, and so should you. A horn near them, or a bump, earns a trumpet and a short charge.
const wild = [], herds = []; let wildT = 0, wildMeetT = 90, wildSolid = [];
const WILD = { // length, half width, walking and running speed (m/s), mass for collisions (a car is 1.2)
  elephant: { len: 3.6, hw: .9, walk: .9, run: 3.2, mass: 4.5, solid: true }, gaur: { len: 2.8, hw: .6, walk: .8, run: 5, mass: 1, solid: true },
  sambar: { len: 2, hw: .4, walk: .9, run: 7, mass: .25, solid: true }, chital: { len: 1.4, hw: .3, walk: .9, run: 8, mass: .08, solid: true },
  boar: { len: 1.3, hw: .35, walk: 1, run: 5.5, mass: .1, solid: true }, macaque: { len: .5, hw: .2, walk: 1.2, run: 4, mass: .02 }, peafowl: { len: .9, hw: .2, walk: .7, run: 3, mass: .02 } };
function wildModel(kind, young, male) {
  const g = new THREE.Group(), P = (geos) => { const m = new THREE.Mesh(mergeGeometries(geos), vcMat); m.castShadow = kind === 'elephant' || kind === 'gaur'; return m; };
  const sph = (r, x, y, z, c, sx = 1, sy = 1, sz = 1) => part(new THREE.SphereGeometry(r, 8, 6).scale(sx, sy, sz), x, y, z, c);
  const legs = [], ud = { legs }; let body = [], H = 1, W = 1, L = 1, LEG = 1, legC, legR = .1, hipZ = .35, foot = null;
  const leg = (x, z, parts) => { const lg = new THREE.Group(); lg.position.set(x, LEG, z); lg.add(P(parts)); g.add(lg); legs.push(lg); };
  const eyes = []; // a pale glint in the headlights at night
  if (kind === 'elephant') { const c = 0x6b5a52, d = 0x574a44; LEG = 1.45; // dusted with red earth, as they are here
    body.push(sph(1, 0, 2.05, 0, c, .78, .82, 1.5), sph(.62, 0, 2.55, -.2, c, .9, .7, 1.2), sph(.55, 0, 1.6, .2, d, .9, .6, 1.2));
    const head = new THREE.Group(); head.position.set(0, 2.45, 1.35); g.add(head); ud.head = head;
    const hp = [sph(.62, 0, .05, .35, c, .95, 1, .9), sph(.3, .2, .55, .3, c), sph(.3, -.2, .55, .3, c), sph(.2, 0, -.35, .75, d, 1, 1.2, .9)];
    if (male) for (const sx of [-1, 1]) hp.push(cyl(.02, .07, .9, sx * .24, -.55, .95, 0xf1ead8, -1.1, 0, 0, 6));
    head.add(P(hp));
    ud.ears = [-1, 1].map(sx => { const e = new THREE.Group(); e.position.set(sx * .5, .15, .25); e.add(P([box(.07, .8, .62, sx * .05, -.15, -.28, d)])); head.add(e); return e; });
    const tr = new THREE.Group(); tr.position.set(0, -.3, .85); head.add(tr); tr.add(P([cyl(.14, .2, .8, 0, -.4, 0, c, 0, 0, 0, 7)]));
    const tr2 = new THREE.Group(); tr2.position.set(0, -.8, 0); tr.add(tr2); tr2.add(P([cyl(.08, .14, .8, 0, -.4, 0, c, 0, 0, 0, 7)])); ud.trunk = [tr, tr2];
    eyes.push([.42, .2, .62], [-.42, .2, .62]); ud.eyeHost = head;
    for (const [x, z] of [[.42, .85], [-.42, .85], [.42, -.85], [-.42, -.85]]) leg(x, z, [cyl(.26, .3, LEG, 0, -LEG / 2, 0, c, 0, 0, 0, 8), cyl(.32, .32, .12, 0, -LEG + .06, 0, d, 0, 0, 0, 8)]);
    ud.tail = new THREE.Group(); ud.tail.position.set(0, 2.3, -1.45); ud.tail.add(P([cyl(.03, .05, 1.1, 0, -.55, 0, d, 0, 0, 0, 5)])); g.add(ud.tail); }
  else if (kind === 'gaur') { const c = 0x2e2420, t = 0xb58a55; LEG = .85; // near black, with white stockings and a pale brow
    body.push(sph(.9, 0, 1.35, 0, c, .62, .62, 1.4), sph(.55, 0, 1.8, .45, c, .8, .7, 1)); // the hump over the shoulders
    const head = new THREE.Group(); head.position.set(0, 1.45, 1.3); g.add(head); ud.head = head;
    head.add(P([box(.42, .45, .6, 0, -.05, .25, c, .5), box(.36, .2, .3, 0, .18, .1, t), cyl(.04, .07, .55, .3, .2, .05, 0xd8cfb8, 0, 0, -1.1, 5), cyl(.04, .07, .55, -.3, .2, .05, 0xd8cfb8, 0, 0, 1.1, 5)]));
    eyes.push([.2, .05, .4], [-.2, .05, .4]); ud.eyeHost = head;
    for (const [x, z] of [[.28, .75], [-.28, .75], [.28, -.75], [-.28, -.75]]) leg(x, z, [cyl(.09, .12, LEG * .55, 0, -LEG * .27, 0, c, 0, 0, 0, 6), cyl(.07, .08, LEG * .45, 0, -LEG * .78, 0, 0xe8e0cc, 0, 0, 0, 6)]);
    ud.tail = new THREE.Group(); ud.tail.position.set(0, 1.6, -1.2); ud.tail.add(P([cyl(.025, .03, .7, 0, -.35, 0, c, 0, 0, 0, 4)])); g.add(ud.tail); }
  else if (kind === 'sambar' || kind === 'chital') { const sam = kind === 'sambar', c = sam ? 0x5a4332 : 0xb5652b, s = sam ? 1 : .72; LEG = .8 * s;
    body.push(sph(.55 * s, 0, LEG + .35 * s, 0, c, .62, .7, 1.45));
    if (!sam) for (let k = 0; k < 14; k++) body.push(sph(.045, (k % 2 ? 1 : -1) * .2, LEG + .35 + (k % 3) * .08, -.45 + k * .07, 0xf4eee0)); // the white spots
    const neck = new THREE.Group(); neck.position.set(0, LEG + .45 * s, .6 * s); g.add(neck); ud.head = neck;
    const np = [cyl(.09 * s, .13 * s, .6 * s, 0, .25 * s, .12 * s, c, .5, 0, 0, 6), box(.18 * s, .2 * s, .38 * s, 0, .55 * s, .35 * s, c, .3), box(.1 * s, .14 * s, .06, .09 * s, .68 * s, .2 * s, c), box(.1 * s, .14 * s, .06, -.09 * s, .68 * s, .2 * s, c)];
    if (male) for (const sx of [-1, 1]) np.push(cyl(.015, .03, .6 * s, sx * .1 * s, .95 * s, .25 * s, 0x6a5238, -.2, 0, sx * -.35, 4), cyl(.012, .02, .25 * s, sx * .2 * s, 1.05 * s, .38 * s, 0x6a5238, .9, 0, sx * -.3, 4));
    neck.add(P(np)); eyes.push([.08 * s, .6 * s, .45 * s], [-.08 * s, .6 * s, .45 * s]); ud.eyeHost = neck;
    for (const [x, z] of [[.13, .45], [-.13, .45], [.13, -.45], [-.13, -.45]]) leg(x * s, z * s, [cyl(.035 * s, .05 * s, LEG, 0, -LEG / 2, 0, c, 0, 0, 0, 5)]);
    ud.tail = new THREE.Group(); ud.tail.position.set(0, LEG + .5 * s, -.75 * s); ud.tail.add(P([box(.08, .22 * s, .05, 0, -.1 * s, 0, sam ? 0x2a1d14 : 0xf4eee0)])); g.add(ud.tail); }
  else if (kind === 'boar') { const c = young ? 0x8a6a48 : 0x3a3430; LEG = .38;
    body.push(sph(.45, 0, .68, 0, c, .72, .82, 1.45), sph(.3, 0, .95, .25, 0x2a2521, .7, .6, 1.2)); // the bristly mane
    if (young) for (let k = -2; k <= 2; k++) body.push(box(.5, .06, .62, 0, .62 + k * .07, 0, 0xcfb38a));
    const head = new THREE.Group(); head.position.set(0, .68, .6); g.add(head); ud.head = head;
    head.add(P([cyl(.12, .28, .5, 0, -.05, .2, c, Math.PI / 2 + .3, 0, 0, 6), cyl(.02, .025, .16, .1, -.12, .42, 0xf1ead8, -.6, 0, 0, 4), cyl(.02, .025, .16, -.1, -.12, .42, 0xf1ead8, -.6, 0, 0, 4)]));
    eyes.push([.12, .05, .15], [-.12, .05, .15]); ud.eyeHost = head;
    for (const [x, z] of [[.15, .4], [-.15, .4], [.15, -.4], [-.15, -.4]]) leg(x, z, [cyl(.04, .05, LEG, 0, -LEG / 2, 0, 0x2a2521, 0, 0, 0, 5)]);
    ud.tail = new THREE.Group(); ud.tail.position.set(0, .8, -.62); ud.tail.add(P([cyl(.012, .015, .25, 0, -.12, 0, c, 0, 0, 0, 4)])); g.add(ud.tail); }
  else if (kind === 'macaque') { const c = 0x8c7a62, f = 0xd9b8a0; LEG = .12; // sitting up, as they do on the parapets
    body.push(sph(.16, 0, .3, 0, c, 1, 1.3, .9));
    const head = new THREE.Group(); head.position.set(0, .56, .03); g.add(head); ud.head = head;
    head.add(P([sph(.1, 0, 0, 0, c), sph(.07, 0, -.01, .07, f, 1, .9, .6), sph(.08, 0, .07, -.01, 0x6a5a48, 1.1, .4, 1)])); // the parted cap of hair
    eyes.push([.035, .01, .11], [-.035, .01, .11]); ud.eyeHost = head;
    for (const [x, z] of [[.1, .1], [-.1, .1]]) leg(x, z, [cyl(.03, .03, .22, 0, -.06, .05, c, 1.2, 0, 0, 4)]);
    ud.tail = new THREE.Group(); ud.tail.position.set(0, .18, -.13); ud.tail.add(P([cyl(.015, .02, .5, 0, -.2, -.1, c, -.5, 0, 0, 4)])); g.add(ud.tail); }
  else { const hen = !male, c = hen ? 0x7a6650 : 0x1b4fa0; LEG = .3; // peafowl: the cock's blue neck and long green train, the hen in brown
    body.push(sph(.2, 0, .5, 0, hen ? 0x8a7660 : 0x2a4a6a, .8, .8, 1.3));
    if (!hen) { const tr = [box(.3, .04, 1.2, 0, .42, -.75, 0x2f6b3a, -.12)]; for (let k = 0; k < 7; k++) tr.push(sph(.035, (k % 2 - .5) * .14, .45, -.4 - k * .14, 0x1a3f8a)); body.push(...tr); }
    const head = new THREE.Group(); head.position.set(0, .6, .2); g.add(head); ud.head = head;
    head.add(P([cyl(.04, .06, .35, 0, .15, .02, c, .2, 0, 0, 5), sph(.055, 0, .34, .06, c), cyl(.003, .006, .09, 0, .43, .05, c, 0, 0, 0, 3), cyl(.01, .02, .06, 0, .33, .12, 0xb8a27a, Math.PI / 2, 0, 0, 4)]));
    eyes.push([.03, .35, .09], [-.03, .35, .09]); ud.eyeHost = head;
    for (const [x, z] of [[.06, .02], [-.06, .02]]) leg(x, z, [cyl(.012, .015, LEG, 0, -LEG / 2, 0, 0x8a7a68, 0, 0, 0, 4)]);
    ud.tail = new THREE.Group(); g.add(ud.tail); }
  g.add(P(body));
  if (eyes.length && ud.eyeHost) { const em = new THREE.Mesh(mergeGeometries(eyes.map(([x, y, z]) => new THREE.SphereGeometry(kind === 'elephant' ? .05 : .03, 5, 4).translate(x, y, z))), wildEyeMat); ud.eyeHost.add(em); }
  g.scale.setScalar((kind === 'macaque' ? 1.3 : kind === 'peafowl' ? 1.15 : 1) * (young ? (kind === 'elephant' || kind === 'boar' ? .5 : .65) : 1)); // the small ones a touch larger, so they read at driving distance
  g.userData = ud; return g; }
const wildEyeMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
function buildWild() {
  if (!TERR) return; seed = tseed(Math.round(bounds[0]), Math.round(bounds[1]), 777);
  const alt = (x, z) => terrH(x, z) + TERR.base, clear = (x, z) => !inBuilding(x, z) && !inWaterAt(x, z) && !onRoad(x, z, 1.5, true);
  // spots in the forest within sight of a road: near the roads the game has on this map
  const spots = (dMin, dMax, aMin, aMax, forest) => { const out = []; for (let k = 0; k < 400 && out.length < 60; k++) { const r = pick(roadsP.filter(r => !r.br && r.cls < 3)); if (!r) break; const L = r.c[r.c.length - 1]; if (L < 30) continue;
      const [x, z, tx, tz] = along(r.p, r.c, rnd() * L), sd = rnd() < .5 ? 1 : -1, o = r.w / 2 + dMin + rnd() * (dMax - dMin), px = x - tz * o * sd, pz = z + tx * o * sd, a = alt(px, pz);
      if (a < aMin || a > aMax || !clear(px, pz) || (forest && forestAt(px, pz) < forest)) continue; out.push([px, pz, r, sd]); } return out; };
  const herd = (kind, n, at, opts = {}) => { if (!at) return; const [cx, cz] = at, H = { kind, cx, cz, m: [], state: 'graze', t: 20 + rnd() * 60, R: opts.R || 8 };
    for (let k = 0; k < n; k++) { const young = opts.young && k > 0 && rnd() < opts.young, male = opts.male ? (k === 0 ? rnd() < opts.male : rnd() < opts.male * .3) : rnd() < .5;
      const m = wildModel(kind, young, male), P = WILD[kind], a = { t: kind, m, H, x: cx + (rnd() - .5) * H.R, z: cz + (rnd() - .5) * H.R, h: rnd() * 6.28, tx: 0, tz: 0, wait: rnd() * 5, ph: rnd() * 6, len: P.len * (young ? .55 : 1), hw: P.hw * (young ? .55 : 1), v: 0, wild: true, young, male, state: 'graze' };
      if (!clear(a.x, a.z)) { a.x = cx; a.z = cz; } a.tx = a.x; a.tz = a.z; m.position.set(a.x, 0, a.z); m.rotation.y = a.h; root.add(m); wild.push(a); H.m.push(a); }
    herds.push(H); return H; };
  if (TERR.lowland) { herd('peafowl', 2, pick(spots(4, 25, 2, 200, 0)), { male: .5, R: 6 }); herd('peafowl', 1, pick(spots(4, 25, 2, 200, 0)), { male: .5, R: 6 }); return; } // the coast: peafowl in the gardens, nothing bigger
  const fs = spots(10, 60, 250, 1300, .2), ls = spots(6, 40, 60, 700, 0), top = spots(2.5, 4.5, 450, 1300, 0);
  for (let k = 0; k < 3; k++) herd('elephant', 2 + Math.floor(rnd() * 4), pick(fs), { young: .45, male: .35, R: 12 });
  for (let k = 0; k < 3; k++) herd('gaur', 3 + Math.floor(rnd() * 4), pick(fs), { young: .3, male: .4, R: 10 });
  for (let k = 0; k < 4; k++) herd('sambar', 1 + Math.floor(rnd() * 3), pick(fs), { male: .5, R: 8 });
  for (let k = 0; k < 2; k++) herd('chital', 4 + Math.floor(rnd() * 6), pick(ls), { young: .3, male: .4, R: 12 });
  for (let k = 0; k < 3; k++) herd('boar', 3 + Math.floor(rnd() * 4), pick(ls), { young: .6, R: 7 });
  for (let k = 0; k < 4; k++) herd('peafowl', 1 + Math.floor(rnd() * 3), pick(spots(4, 25, 60, 450, 0)), { male: .5, R: 6 });
  // bonnet macaques: troops along the parapets and road edges up on the hill
  for (let k = 0; k < 5; k++) { const s = pick(top); if (!s) break; const H = herd('macaque', 5 + Math.floor(rnd() * 7), s, { young: .35, R: 5 }); if (!H) continue; H.edge = s;
    const [, , r, sd] = s; H.m.forEach((a, i) => { const L = r.c[r.c.length - 1], [x, z, tx, tz] = along(r.p, r.c, clamp(rnd() * L, 0, L)), near = Math.hypot(x - s[0], z - s[1]) < 200; if (!near) return; const o = r.w / 2 + .5 + rnd() * .8; a.x = x - tz * o * sd + (rnd() - .5) * 6; a.z = z + tx * o * sd + (rnd() - .5) * 6; a.tx = a.x; a.tz = a.z; }); }
  console.info('wild', herds.map(h => h.kind + ' ' + h.m.length).join(', '));
}
// the nearest road ahead of you (about d metres on along your road), for meeting animals on it
function roadAhead(d) { const S0 = roadSegsNear(bus.x, bus.z, 15, 1)[0]; if (!S0) return null; const r = roadsP[S0.ri], dir = Math.sign(Math.sin(bus.h) * S0.tx + Math.cos(bus.h) * S0.tz) || 1;
  const s0 = r.c[S0.k] + Math.hypot(S0.px - r.p[S0.k][0], S0.pz - r.p[S0.k][1]), s = s0 + dir * d, L = r.c[r.c.length - 1]; if (s < 10 || s > L - 10) return null; const [x, z, tx, tz] = along(r.p, r.c, s); return { r, x, z, tx, tz }; }
function wildSound(kind, x, z) { if (!ac || muted) return; const d = Math.hypot(x - camWorld().x, z - camWorld().z); if (d > 220) return; const t = ac.currentTime, g = ac.createGain(), v = .09 * (1 - d / 220); g.connect(ac.destination);
  if (kind === 'trumpet') { const o = ac.createOscillator(), f = ac.createBiquadFilter(), lfo = ac.createOscillator(), lg = ac.createGain(); o.type = 'sawtooth'; f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 2; lfo.frequency.value = 23; lg.gain.value = 40; lfo.connect(lg); lg.connect(o.frequency);
    o.frequency.setValueAtTime(380, t); o.frequency.linearRampToValueAtTime(820, t + .25); o.frequency.linearRampToValueAtTime(700, t + 1.1); o.frequency.linearRampToValueAtTime(520, t + 1.5);
    o.connect(f); f.connect(g); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v * 1.6, t + .12); g.gain.linearRampToValueAtTime(v, t + 1.1); g.gain.linearRampToValueAtTime(0, t + 1.6); o.start(t); lfo.start(t); o.stop(t + 1.7); lfo.stop(t + 1.7); }
  else if (kind === 'peacock') { for (const [st, f0, f1] of [[0, 620, 1150], [.42, 1100, 700]]) { const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(f0, t + st); o.frequency.linearRampToValueAtTime(f1, t + st + .3); o.connect(g); o.start(t + st); o.stop(t + st + .34); }
    g.gain.setValueAtTime(v * .7, t); g.gain.linearRampToValueAtTime(0, t + .8); }
  else if (kind === 'bark') { const o = ac.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(180, t + .18); o.connect(g); g.gain.setValueAtTime(v * .6, t); g.gain.exponentialRampToValueAtTime(.0005, t + .2); o.start(t); o.stop(t + .22); } // a sambar's alarm call
}
function wildHorn() { for (const a of wild) if (a.t === 'elephant' && !a.young && Math.hypot(a.x - bus.x, a.z - bus.z) < 60 && a.state !== 'charge') { angerWild(a); break; } }
function angerWild(a) { a.state = 'charge'; a.wait = 2.2; a.h = Math.atan2(bus.x - a.x, bus.z - a.z); wildSound('trumpet', a.x, a.z); if (a.H) a.H.t = Math.max(a.H.t, 25); }
function updateWild(dt) {
  if (!wild.length) return; const tNow = performance.now() / 1000, hr = hourNow(), night = hr < 6 || hr > 18.6, cam = camWorld();
  wildEyeMat.color.setHex(night ? 0xd8e8c8 : 0x1a1a1a);
  // now and then, a herd waits beside the road ahead of you: elephants most often, at dawn, dusk and at night more than at noon
  if ((wildMeetT -= dt) < 0) { wildMeetT = 150 + rnd() * 200;
    const R = Math.abs(bus.v) > 3 ? roadAhead(260 + rnd() * 80) : null, pool = herds.filter(h => ['elephant', 'gaur', 'boar', 'sambar'].includes(h.kind) && h.state === 'graze' && Math.hypot(h.cx - cam.x, h.cz - cam.z) > 250);
    const H = pool.length ? (rnd() < (night || hr < 8 || hr > 16.5 ? .7 : .5) && pool.find(h => h.kind === 'elephant')) || pick(pool) : null;
    if (R && H && forestAt(R.x, R.z) > .15 && terrH(R.x, R.z) + TERR.base > 200) { const sd = rnd() < .5 ? 1 : -1, o = R.r.w / 2 + 18, px = R.x - R.tz * o * sd, pz = R.z + R.tx * o * sd;
      if (!inBuilding(px, pz)) { H.cx = px; H.cz = pz; H.m.forEach((a, i) => { a.x = px + (rnd() - .5) * 8 - R.tz * sd * i * 1.5; a.z = pz + (rnd() - .5) * 8 + R.tx * sd * i * 1.5; a.tx = a.x; a.tz = a.z; a.state = 'graze'; });
        H.state = 'wait'; H.road = { x: R.x, z: R.z, nx: -R.tz * sd, nz: R.tx * sd, tx: R.tx, tz: R.tz, w: R.r.w }; } } }
  if ((wildT += dt) > .5) { wildT = 0; wildSolid = wild.filter(a => WILD[a.t].solid && Math.abs(a.x - bus.x) < 25 && Math.abs(a.z - bus.z) < 25);
    for (const a of wild) { const d = Math.hypot(a.x - cam.x, a.z - cam.z); a.m.visible = d < 420 * PERF.near[PERF.lvl]; a.near = d < 260; a.onRd = a.near && onRoad(a.x, a.z, .8, false); } }
  for (const H of herds) { H.t -= dt; const near = H.m.some(a => a.near);
    if (H.state === 'wait' && Math.hypot(H.cx - bus.x, H.cz - bus.z) < 120) startCross(H);
    else if (H.state === 'graze' && H.t < 0 && near && H.kind !== 'macaque' && H.kind !== 'peafowl') { H.t = 60 + rnd() * 120; if (rnd() < (H.kind === 'elephant' ? .55 : .3)) startCross(H); }
    if (H.state === 'cross' || H.state === 'linger') stepCross(H, dt);
    if (H.kind === 'peafowl' && near && rnd() < dt * .04) wildSound('peacock', H.cx, H.cz); }
  for (const a of wild) { if (!a.near) continue; const P = WILD[a.t], ud = a.m.userData, db = Math.hypot(a.x - bus.x, a.z - bus.z);
    // a bump: the big ones stand their ground and trumpet, the rest bolt
    if (a.crashT && a.crashT !== a.seenCrash) { a.seenCrash = a.crashT; if (a.t === 'elephant' && !a.young) angerWild(a); else if (a.t === 'gaur') { a.state = 'charge'; a.wait = 1.2; a.h = Math.atan2(bus.x - a.x, bus.z - a.z); } else flee(a); }
    // shy ones bolt from a fast vehicle close by; macaques just hop aside
    if (a.state !== 'flee' && a.state !== 'charge' && db < (a.t === 'macaque' || a.t === 'peafowl' ? 7 : a.t === 'elephant' ? 0 : a.t === 'gaur' ? 14 : 28) && Math.abs(bus.v) > (a.t === 'macaque' ? 2 : 4)) { flee(a); if (a.t === 'sambar' && rnd() < .5) wildSound('bark', a.x, a.z); }
    let moving = false, sp = P.walk;
    if (a.state === 'charge') { a.wait -= dt; sp = P.run * .7; moving = a.wait > 1; if (moving) { a.x += Math.sin(a.h) * sp * dt; a.z += Math.cos(a.h) * sp * dt; } if (a.wait <= 0) { a.state = a.H.state === 'graze' || a.H.state === 'wait' ? 'graze' : 'follow'; a.tx = a.x; a.tz = a.z; } }
    else if (a.state === 'flee') { a.wait -= dt; sp = P.run; moving = true; a.x += Math.sin(a.h) * sp * dt; a.z += Math.cos(a.h) * sp * dt; if (inBuilding(a.x, a.z)) a.h += Math.PI / 2; if (a.wait <= 0) { a.state = 'graze'; a.tx = a.x; a.tz = a.z; a.H.cx = a.x; a.H.cz = a.z; } }
    else { if (a.state === 'graze') { const dx = a.tx - a.x, dz = a.tz - a.z; if (Math.hypot(dx, dz) < .3) { a.wait -= dt; if (a.wait <= 0) { const ang = rnd() * 6.28, rr = rnd() * a.H.R; a.tx = a.H.cx + Math.cos(ang) * rr; a.tz = a.H.cz + Math.sin(ang) * rr; if (a.H.state === 'graze' && onRoad(a.tx, a.tz, 1, false)) { a.tx = a.x; a.tz = a.z; } a.wait = 3 + rnd() * 9; } } sp = P.walk * .6; }
      const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz); if (d > .3) { moving = true; const want = Math.atan2(dx, dz); a.h += wrapA(want - a.h) * Math.min(1, dt * 2); const v = Math.min(d, sp * (a.state === 'follow' && d > 6 ? 1.6 : 1)) * Math.max(0, Math.cos(wrapA(want - a.h))); a.x += Math.sin(a.h) * v * dt; a.z += Math.cos(a.h) * v * dt; } }
    a.ph += (moving ? sp * (a.t === 'elephant' ? 1.6 : 3.2) : 0) * dt / (a.young ? .6 : 1);
    a.m.position.set(a.x, 0, a.z); a.m.rotation.y = a.h;
    const sw = a.t === 'macaque' || a.t === 'peafowl' ? .5 : a.t === 'elephant' ? .32 : .5;
    ud.legs.forEach((l, i) => l.rotation.x = moving ? Math.sin(a.ph + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * sw : 0);
    if (ud.head) ud.head.rotation.x = moving ? (a.state === 'charge' ? -.25 : 0) : (a.t === 'elephant' || a.t === 'macaque' ? 0 : .6 + Math.sin(tNow * .7 + a.ph) * .3); // grazing when standing
    if (a.t === 'macaque' && !moving) a.m.position.y = 0;
    if (ud.trunk) { const s = Math.sin(tNow * .9 + a.ph); ud.trunk[0].rotation.x = a.state === 'charge' ? -.9 : moving ? .15 * s : .25 + .35 * Math.max(0, Math.sin(tNow * .4 + a.ph)); ud.trunk[1].rotation.x = a.state === 'charge' ? -.6 : .2 + .25 * s; ud.trunk[0].rotation.z = .12 * Math.sin(tNow * .6 + a.ph); }
    if (ud.ears) { const f = a.state === 'charge' ? .9 : .25 + .2 * Math.sin(tNow * 2.2 + a.ph); ud.ears.forEach((e, k) => e.rotation.y = (k ? -1 : 1) * f); }
    if (ud.tail) ud.tail.rotation.z = Math.sin(tNow * 2.6 + a.ph) * .35; }
}
function flee(a) { a.state = 'flee'; a.wait = 2.5 + rnd() * 2; const aw = Math.atan2(a.x - bus.x, a.z - bus.z); a.h = aw + (rnd() - .5) * .8; }
function startCross(H) { // the herd walks out across the road, the big ones first, the young ones in the middle
  if (!H.road) { const S0 = roadSegsNear(H.cx, H.cz, 90, 1)[0]; if (!S0) { H.state = 'graze'; return; } const r = roadsP[S0.ri]; let nx = S0.px - H.cx, nz = S0.pz - H.cz; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; H.road = { x: S0.px, z: S0.pz, nx, nz, tx: S0.tx, tz: S0.tz, w: r.w }; }
  const R = H.road, far = R.w / 2 + 14 + rnd() * 10; let ex = R.x + R.nx * far, ez = R.z + R.nz * far; if (inBuilding(ex, ez) || inWaterAt(ex, ez)) { ex = R.x - R.nx * far; ez = R.z - R.nz * far; }
  H.path = [[R.x - R.nx * (R.w / 2 + 3), R.z - R.nz * (R.w / 2 + 3)], [R.x, R.z], [ex, ez]]; H.state = 'cross'; H.leg = 0;
  H.linger = H.kind === 'elephant' ? (rnd() < .6 ? 15 + rnd() * 40 : 0) : H.kind === 'gaur' ? (rnd() < .3 ? 8 + rnd() * 12 : 0) : 0; // elephants often stop on the road to feed on the verge
  H.m.sort((p, q) => (q.young ? 0 : 1) - (p.young ? 0 : 1)); H.m.forEach((a, i) => { if (a.state !== 'flee' && a.state !== 'charge') a.state = 'follow'; a.slot = i; }); }
function stepCross(H, dt) {
  const R = H.road, lead = H.m[0]; if (!lead) return;
  if (H.state === 'linger') { H.linger -= dt; H.m.forEach((a, i) => { if (a.state !== 'follow') return; const dx = a.tx - a.x, dz = a.tz - a.z; if (Math.hypot(dx, dz) < .4 && rnd() < dt * .3) { const s = (rnd() - .5) * 10, o = (rnd() - .5) * (R.w + 4); a.tx = R.x + R.tx * s + R.nx * o; a.tz = R.z + R.tz * s + R.nz * o; } });
    if (H.linger <= 0) { H.state = 'cross'; H.leg = 2; } return; }
  const [px, pz] = H.path[H.leg]; if (Math.hypot(lead.x - px, lead.z - pz) < 1.5) { if (H.leg === 1 && H.linger > 0) { H.state = 'linger'; H.m.forEach(a => { a.tx = a.x; a.tz = a.z; }); return; } if (H.leg < 2) H.leg++; else { H.state = 'graze'; H.cx = px; H.cz = pz; H.road = null; H.t = 90 + rnd() * 120; H.m.forEach(a => { if (a.state === 'follow') { a.state = 'graze'; a.tx = a.x; a.tz = a.z; a.wait = rnd() * 4; } }); return; } }
  const [qx, qz] = H.path[H.leg], bx = qx - R.nx * 0, bz = qz; H.m.forEach((a, i) => { if (a.state !== 'follow') return; if (i === 0) { a.tx = qx; a.tz = qz; return; } const f = H.m[i - 1]; const back = a.young ? 1.6 : (WILD[H.kind].len + 1.2); const hx = Math.sin(f.h), hz = Math.cos(f.h); a.tx = f.x - hx * back + (i % 2 ? .6 : -.6); a.tz = f.z - hz * back; }); }
// ---------- road life: railway gates at the level crossings and the trains through them, roadworks, temple and Onam processions,
// what each neighbourhood is like, and cars parked the way they are in Kerala ----------
const blockers = [], dynObs = []; // things on the road that traffic queues behind (gates, roadworks, processions), and that you can run into
let SEASON = 0; // 0: an ordinary time of the year; 1: Onam (pookalams, lights, arches and the Onam procession)
let lcross = [], thruTrains = [], procs = [], procT = 45, bellT = 0, lifeKit = null, areaTags = new Set(), temples = [], onamPts = null, seaPts = [], seaT = 0, waveNode = null;
const lifeMatV = new THREE.MeshLambertMaterial({ vertexColors: true });
function instAll(geo, mat, list, y = 0, cast = true) { // one instanced mesh for [x, z, heading, scale?, colour?] items
  if (!list.length) return null; const im = new THREE.InstancedMesh(geo, mat, list.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  list.forEach((it, i) => { const s = it[3] || 1; im.setMatrixAt(i, m.compose(v.set(it[0], y, it[1]), q.setFromEuler(e.set(0, it[2], 0)), sc.set(s, s, s))); if (it[4] !== undefined) im.setColorAt(i, C(it[4])); });
  im.castShadow = cast; im.receiveShadow = true; im.userData.keep = true; root.add(im); return im; }
const farChunks = []; // parked copies, drawn only near you
function farCull(im, l) { if (!im || !l.length) return; let x = 0, z = 0; for (const it of l) { x += it[0]; z += it[1]; } farChunks.push({ im, x: x / l.length, z: z / l.length }); }
function instChunks(geo, mat, list, size = 900, y = 0, cast = true) { // the same, cut into blocks so what is out of view is not drawn
  const g = new Map(); for (const it of list) { const k = Math.floor(it[0] / size) + ',' + Math.floor(it[1] / size); if (!g.has(k)) g.set(k, []); g.get(k).push(it); }
  const out = []; for (const l of g.values()) out.push([instAll(geo, mat, l, y, cast), l]); return out; }
const geoOf = (list) => mergeGeometries(list.map(g => { if (g.attributes.uv) g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }));
function bakeVeh(T, instHex) { // a vehicle model flattened into one geometry (its paint of colour instHex, if given, into a second one to colour per copy)
  T.updateMatrixWorld(true); const rest = [], paint = [];
  T.traverse(o => { if (!o.isMesh || o.material === shadowMat) return; if (o.parent?.isLOD && o !== o.parent.levels[o.parent.levels.length - 1].object) return; /* parked copies get the cheap wheels */ const g = o.geometry.clone().applyMatrix4(o.matrixWorld); if (g.attributes.uv) g.deleteAttribute('uv');
    const mt = o.material, isPaint = instHex !== undefined && mt.color && mt.color.getHex() === instHex && !mt.vertexColors;
    if (!g.attributes.color || isPaint || !mt.vertexColors) { const c = isPaint ? new THREE.Color(1, 1, 1) : mt === glassMat ? C(0x1c262e) : mt.emissive && mt !== glassMat && mt.color ? mt.color.clone().multiplyScalar(.8) : (mt.color || C(0x777777)).clone(), n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
    (isPaint ? paint : rest).push(g.index ? g.toNonIndexed() : g); });
  return { paint: paint.length ? mergeGeometries(paint) : null, rest: mergeGeometries(rest) }; }
function makeLifeKit() {
  const stripes = (L, y, w, a, b) => { const out = []; for (let u = 0, k = 0; u < L; u += .6, k++) out.push(box(w, w, Math.min(.6, L - u), 0, y, u + Math.min(.6, L - u) / 2, k % 2 ? b : a)); return out; };
  const post = geoOf([box(.5, .12, .5, 0, .06, 0, 0x777777), box(.3, 1.15, .3, 0, .6, 0, 0xf2f2f2), box(.34, .14, .34, 0, 1.22, 0, 0xc62828)]);
  const hut = geoOf([box(2.2, 2.3, 2.2, 0, 1.15, 0, 0xefe9dc), part(new THREE.CylinderGeometry(0, 1.85, .9, 4), 0, 2.75, 0, 0xa4432b, 0, Math.PI / 4, 0), box(.7, 1.5, .04, 0, .75, 1.11, 0x4d6b3a), box(.7, .5, .04, 0, 1.45, -1.11, 0x2c3a44), box(.04, .5, .7, 1.11, 1.45, 0, 0x2c3a44), box(.04, .5, .7, -1.11, 1.45, 0, 0x2c3a44), box(.4, .4, .4, .75, 2.6, .75, 0xd9d3c4)]);
  const drum = geoOf([cyl(.3, .32, .12, 0, .06, 0, 0x1a1a1a, 0, 0, 0, 10), ...[0, 1, 2, 3].map(k => cyl(.28 - k * .012, .29 - k * .012, .2, 0, .22 + k * .2, 0, k % 2 ? 0xf5f5f0 : 0xf26b1d, 0, 0, 0, 10))]);
  const mound = geoOf([part(new THREE.SphereGeometry(1, 7, 5).scale(1.6, .5, 1.1), 0, 0, 0, 0xa8532e), part(new THREE.SphereGeometry(.6, 6, 4).scale(1, .6, 1), .7, .2, .3, 0x9a4a28)]);
  const pipe = geoOf([cyl(.42, .42, 5.6, 0, .42, 0, 0x3b4a57, Math.PI / 2, 0, 0, 12), cyl(.3, .3, 5.62, 0, .42, 0, 0x1a1d20, Math.PI / 2, 0, 0, 12)]);
  const jcb = (() => { const Y = 0xf2b705, K = 0x222222, g = [box(2.1, 1.0, 3.4, 0, 1.05, 0, Y), box(1.4, 1.4, 1.4, 0, 2.2, -.5, Y), box(1.42, .7, 1.3, 0, 2.35, -.5, 0x2a3640), box(1.9, .5, .5, 0, 1.3, 2.05, Y), box(2.3, .9, .5, 0, .6, 2.45, 0x6b6f73),
    box(.28, .28, 2.6, 0, 2.0, -2.6, Y, -.5), box(.24, .24, 2.0, 0, 1.55, -4.2, Y, .9), box(.9, .6, .6, 0, .55, -4.75, 0x5b5f63), box(.2, .8, .2, 0, 3.0, -.0, K)];
    for (const [x, z, r] of [[1.0, 1.1, .6], [-1.0, 1.1, .6], [1.0, -1.2, .75], [-1.0, -1.2, .75]]) g.push(cyl(r, r, .4, x, r, z, K, 0, 0, Math.PI / 2, 12), cyl(r * .45, r * .45, .42, x, r, z, Y, 0, 0, Math.PI / 2, 8));
    return geoOf(g); })();
  const flag = geoOf([cyl(.02, .02, 1.1, .32, 1.35, .15, 0x8a6a3a), box(.02, .32, .45, .32, 1.75, .38, 0xd32f2f)]);
  const helmet = geoOf([part(new THREE.SphereGeometry(.13, 6, 3, 0, Math.PI * 2, 0, Math.PI * .5), 0, 1.62, 0, 0xf5c400), box(.3, .02, .3, 0, 1.62, .02, 0xf5c400)]);
  const vest = geoOf([cyl(.18, .16, .5, 0, 1.15, 0, 0xff7a00, 0, 0, 0, 6), box(.37, .05, .37, 0, 1.15, 0, 0xe0e0e0)]);
  // the sea: a vallam (the long wooden fishing canoe) drawn up on the sand, nets hung on poles to dry, fish drying on mats
  const vallam = (c1, c2) => geoOf([box(1.3, .55, 6.4, 0, .45, 0, c1), part(new THREE.CylinderGeometry(0, .65, 1.8, 4).scale(1, 1, .42), 0, .45, 4.1, c1, Math.PI / 2, Math.PI / 4, 0), part(new THREE.CylinderGeometry(0, .65, 1.8, 4).scale(1, 1, .42), 0, .45, -4.1, c1, -Math.PI / 2, Math.PI / 4, 0),
    box(1.34, .12, 6.5, 0, .68, 0, c2), box(1.1, .08, 6.0, 0, .73, 0, 0x5a3c22), ...[-2, 0, 2].map(z => box(1.2, .06, .18, 0, .78, z, 0x6e4b2c)), box(.35, .55, .4, 0, .95, -3.2, 0x2c2c2c), box(.08, .6, .08, 0, .45, -3.55, 0x444444)]);
  const boats = [vallam(0x6b4a2b, 0x1f5fa8), vallam(0x2a6fb0, 0xf2f2f0), vallam(0x5d4030, 0xc62828), vallam(0xe8e2d0, 0x2e7d32)];
  const netRack = geoOf([cyl(.05, .05, 2.2, -2.2, 1.1, 0, 0x8a6a3a), cyl(.05, .05, 2.2, 2.2, 1.1, 0, 0x8a6a3a), cyl(.03, .03, 4.5, 0, 2.15, 0, 0x8a6a3a, 0, 0, Math.PI / 2), box(4.4, 1.6, .03, 0, 1.35, .05, 0x2f4f3f, .12), box(4.4, .05, .06, 0, .56, .15, 0xd0a030)]);
  const fishMat = geoOf([box(2.6, .02, 1.6, 0, .02, 0, 0x2a6fb0), ...[...Array(14)].map((_, k) => box(.22, .03, .06, (k % 7 - 3) * .33, .04, (Math.floor(k / 7) - .5) * .6, 0xc9d3d8, 0, k * .7, 0))]);
  // the hills: rubber sheets hung on a bamboo line to dry, and a stack of firewood
  const rubber = geoOf([cyl(.05, .05, 2.0, -1.8, 1.0, 0, 0x9c8550), cyl(.05, .05, 2.0, 1.8, 1.0, 0, 0x9c8550), cyl(.03, .03, 3.7, 0, 1.9, 0, 0x9c8550, 0, 0, Math.PI / 2), ...[...Array(7)].map((_, k) => box(.42, .85, .02, -1.5 + k * .5, 1.45, 0, k % 3 ? 0xd9c79a : 0xb7925a))]);
  const wood = geoOf([...[...Array(12)].map((_, k) => cyl(.09, .09, 1.2, (k % 4 - 1.5) * .2, .1 + Math.floor(k / 4) * .18, 0, 0x7a5232, 0, 0, Math.PI / 2, 6)), box(.9, .05, 1.3, 0, .62, 0, 0x5a6a4a, .1)]);
  // the market: a push cart of bananas or vegetables, and sacks piled by a shop
  const cart = (load) => geoOf([box(1.1, .08, 2.0, 0, .75, 0, 0x7a4b2a), box(1.1, .25, .05, 0, .9, 1.0, 0x7a4b2a), box(1.1, .25, .05, 0, .9, -1.0, 0x7a4b2a), cyl(.35, .35, .06, .6, .35, .3, 0x333333, 0, 0, Math.PI / 2, 10), cyl(.35, .35, .06, -.6, .35, .3, 0x333333, 0, 0, Math.PI / 2, 10), cyl(.03, .03, .9, .35, .3, -1.35, 0x6b6b6b, .6), cyl(.03, .03, .9, -.35, .3, -1.35, 0x6b6b6b, .6),
    ...[...Array(10)].map((_, k) => part(new THREE.SphereGeometry(.2, 5, 3).scale(1.6, .7, 1), (k % 3 - 1) * .3, .95 + Math.floor(k / 5) * .16, (k % 5 - 2) * .35, load[k % load.length]))]);
  const carts = [cart([0xf2d13a, 0xe6c02a, 0x9bb83a]), cart([0x3f8f3a, 0xc62828, 0x8e3a59, 0xef6c00])];
  const sacks = geoOf([...[...Array(7)].map((_, k) => part(new THREE.SphereGeometry(.32, 6, 4).scale(1, .75, 1.3), (k % 3 - 1) * .62, .26 + Math.floor(k / 3) * .42, 0, k % 2 ? 0xd8cfb0 : 0xcabf9c))]);
  const sackHead = geoOf([part(new THREE.SphereGeometry(.26, 6, 4).scale(1.1, .65, 1.35), 0, 1.86, 0, 0xd8cfb0)]);
  // Onam: pookalams (flower carpets) of rings and petals
  const pooka = (cols, R) => { const g = []; const n = cols.length; for (let k = 0; k < n; k++) { const r1 = R * (1 - k / n), r0 = R * (1 - (k + 1) / n); g.push(part(new THREE.RingGeometry(Math.max(.001, r0), r1, 28).rotateX(-Math.PI / 2), 0, .03 + k * .004, 0, cols[k])); }
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283; g.push(part(new THREE.CircleGeometry(R * .16, 8).scale(1, 2.1, 1).rotateZ(0).rotateX(-Math.PI / 2).rotateY(a), Math.sin(a) * R * .55, .07, Math.cos(a) * R * .55, cols[(k + 2) % n])); }
    g.push(part(new THREE.CircleGeometry(R * .14, 12).rotateX(-Math.PI / 2), 0, .075, 0, 0xffffff)); return geoOf(g); };
  const pookalams = [pooka([0xffb300, 0xff6f00, 0xd50000, 0xfff176, 0x7b1fa2, 0xffffff, 0x2e7d32], .9), pooka([0xd50000, 0xffeb3b, 0xffffff, 0xff9800, 0x6a1b9a, 0xf48fb1], .9), pooka([0xff6f00, 0xffffff, 0xc2185b, 0xffeb3b, 0x388e3c, 0xd50000, 0xffb300, 0x7b1fa2], 1.6)];
  // a lamp plate for the thalappoli, a tiger-stripe belt and face for the pulikali, and Maveli's crown, belly and umbrella
  const stripes5 = geoOf([...[0, 1, 2, 3].map(k => cyl(.19 - k * .005, .19 - k * .005, .05, 0, .7 + k * .22, 0, 0x111111, 0, 0, 0, 8)), part(new THREE.SphereGeometry(.24, 7, 5).scale(1, .9, 1.1), 0, 1.0, .08, 0xf2a900), box(.02, .08, .2, .12, 1.58, .09, 0x111111), box(.02, .08, .2, -.12, 1.58, .09, 0x111111)]);
  const maveli = geoOf([part(new THREE.SphereGeometry(.42, 8, 6).scale(1, .95, 1.05), 0, 1.0, .12, 0xf1d9a7), cyl(.2, .14, .45, 0, 1.95, 0, 0xe0b000, 0, 0, 0, 8), part(new THREE.SphereGeometry(.08, 6, 4), 0, 2.2, 0, 0xd50000), box(.5, .35, .04, 0, 1.2, .5, 0xd4a017),
    cyl(.02, .02, 1.6, .45, 1.9, 0, 0x8a6a3a), part(new THREE.CylinderGeometry(.05, .85, .35, 12), .45, 2.75, 0, 0xd50000), cyl(.86, .86, .08, .45, 2.6, 0, 0xd4a017, 0, 0, 0, 12), box(.7, .45, .06, 0, .55, .2, 0xf8f6ee)]);
  const floatG = geoOf([box(2.4, .9, 5.2, 0, .95, 0, 0xf2f2ee), box(2.6, .12, 5.4, 0, 1.45, 0, 0xd4a017), ...[...Array(26)].map((_, k) => part(new THREE.SphereGeometry(.2, 5, 3), (k % 2 ? 1.25 : -1.25), 1.2 + (k % 3) * .15, -2.5 + Math.floor(k / 2) * .4, [0xffb300, 0xd50000, 0xffffff, 0xff6f00][k % 4])),
    ...[-1.1, 1.1].flatMap(x => [-2.3, 2.3].map(z => cyl(.05, .05, 2.2, x, 2.55, z, 0xd4a017))), box(2.6, .1, 5.0, 0, 3.65, 0, 0xc62828), ...[...Array(12)].map((_, k) => box(.2, .45, .02, -1.2 + (k % 6) * .48, 3.35, k < 6 ? 2.5 : -2.5, [0xffeb3b, 0xd50000, 0x2e7d32][k % 3])),
    // a Kathakali figure on the float: green face, tall crown, the wide white skirt
    part(new THREE.ConeGeometry(.9, 1.3, 12), 0, 2.15, 0, 0xf8f6ee), cyl(.28, .32, .6, 0, 3.05, 0, 0xc62828, 0, 0, 0, 8), part(new THREE.SphereGeometry(.2, 7, 5), 0, 3.5, .02, 0x2e9d4a), part(new THREE.CylinderGeometry(.12, .34, .55, 10), 0, 3.95, -.03, 0xd4a017), part(new THREE.SphereGeometry(.36, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, .6, .2), 0, 3.6, -.15, 0xd4a017),
    ...[[1.0, 1.9], [-1.0, 1.9], [1.0, -1.9], [-1.0, -1.9]].map(([x, z]) => cyl(.45, .45, .35, x, .45, z, 0x1a1a1a, 0, 0, Math.PI / 2, 12)), box(2.2, 1.3, 1.2, 0, 1.2, 3.2, 0xf2f2ee), box(2.0, .5, .04, 0, 1.55, 3.81, 0x2a3640)]);
  const lamp = geoOf([cyl(.13, .09, .04, 0, 1.05, .32, 0xd4a017, 0, 0, 0, 10), part(new THREE.SphereGeometry(.05, 5, 3).scale(1, 1.6, 1), 0, 1.12, .32, 0xffe08a)]);
  const umbrella = geoOf([cyl(.02, .02, 1.2, 0, 2.0, 0, 0x8a6a3a), part(new THREE.CylinderGeometry(.04, .55, .28, 10), 0, 2.65, 0, 0xd50000), cyl(.56, .56, .05, 0, 2.52, 0, 0xd4a017, 0, 0, 0, 10)]);
  return { post, hut, drum, mound, pipe, jcb, flag, helmet, vest, boats, netRack, fishMat, rubber, wood, carts, sacks, sackHead, pookalams, stripes5, maveli, floatG, lamp, umbrella, stripes };
}
const lcSignTex = canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#fff'; c.beginPath(); c.moveTo(w / 2, 8); c.lineTo(w - 8, h - 14); c.lineTo(8, h - 14); c.closePath(); c.fill(); c.lineWidth = 11; c.strokeStyle = '#c62828'; c.stroke();
  c.fillStyle = '#111'; for (let k = 0; k < 5; k++) c.fillRect(34 + k * 13, 58, 6, 40); c.fillRect(28, 66, 72, 6); c.fillRect(28, 84, 72, 6); });
function signGeo(tex, wd, ht, y) { return { geo: geoOf([cyl(.04, .04, y, 0, y / 2, -.03, 0x8d9195)]), face: new THREE.Mesh(new THREE.PlaneGeometry(wd, ht).translate(0, y + ht / 2 - .1, 0), new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: .4, side: THREE.DoubleSide })) }; }
function roadLifeSetup() { // everything here is laid once the roads are swept clear, so none of it is taken away as clutter
  buildCoast();
  const K = lifeKit ||= makeLifeKit(); seed = tseed(Math.round(bounds[0]), Math.round(bounds[1]), 5150);
  // what sort of place this is, from its name, the names on its map and what it has
  const names = [REGION.name, ...(D.places || []).map(p => p[0]), ...(D.labels || []).map(l => l[0])].join(' | ').toLowerCase();
  if ((D.sea || []).length || (TERR && TERR.lowland && TERR.lo + TERR.base < .5)) areaTags.add('sea');
  if (/kovalam|varkala|shanghumugham|poovar|kappil|papanasam|samudra|lighthouse/.test(names)) areaTags.add('tourist');
  if ((D.sea || []).length && /thura|thope|vizhinjam|valiyathura|vettukad|poonthura|anchuthengu|perumathura|pozhiyoor|adimalathura|kochuveli|fish|kadappuram|kadalpuram/.test(names)) areaTags.add('fishing');
  if (TERR && !TERR.lowland) areaTags.add('hill');
  if (/chalai|market|chantha|bazaar|chanda/.test(names)) areaTags.add('market');
  if (/technopark|kazhakkoottam|kaniyapuram|infosys|technocity|infopark/.test(names)) areaTags.add('it');
  const cityCore = REGIONS.findIndex(r => r.id === REGION.id) < 75; if (!cityCore) areaTags.add('rural');
  temples = []; for (const b of D.buildings) { if (b[1] !== 1) continue; const p = V(b[3]); if (p.length < 3) continue; let cx = 0, cz = 0; p.forEach(q => { cx += q[0]; cz += q[1]; }); temples.push([cx / p.length, cz / p.length, Math.abs(area(p))]); }
  { const b = $('bSeason'); if (b) { b.textContent = 'Season: ' + (SEASON ? 'Onam' : 'ordinary'); b.classList.toggle('on', !!SEASON); } }
  buildLevelCrossings(K); buildRoadworks(K); buildParking(); buildIdentity(K); if (SEASON === 1) buildOnam(K);
  console.info('road life', { tags: [...areaTags], crossings: lcross.length, trains: thruTrains.length, blockers: blockers.length, season: SEASON });
}
// -- level crossings: where a smaller road crosses the railway on the level, a gatekeeper's lifting booms close for every train
function buildLevelCrossings(K) {
  const lines = D.rails.map(V).flatMap(clipToBounds).filter(p => p.length > 1); if (!lines.length) return;
  const found = [], lineUse = new Map(), gm = [];
  for (const r of D.roads) { const tn = D.types[r[0]]; if (r[2] || MAINT.includes(tn) || tn === 'service') continue; const p = V(r[5]);
    const cls = tn === 'unclassified' ? 1 : 2; let w = roadW(tn, r[3], r[1]); if (TERR) w = Math.min(w, [6.8, 5.2, 4.2, 3.5][cls]);
    for (let i = 0; i + 1 < p.length; i++) for (const rl of lines) for (let j = 0; j + 1 < rl.length; j++) { const x = segX(p[i], p[i + 1], rl[j], rl[j + 1]); if (!x) continue;
      if (found.some(f => Math.hypot(f.x - x[0], f.z - x[1]) < 25) || onDeckRoad(x[0], x[1], 1) || x[0] < bounds[0] + 30 || x[0] > bounds[2] - 30 || x[1] < bounds[1] + 30 || x[1] > bounds[3] - 30) continue;
      const L = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) || 1, tx = (p[i + 1][0] - p[i][0]) / L, tz = (p[i + 1][1] - p[i][1]) / L;
      const RL = Math.hypot(rl[j + 1][0] - rl[j][0], rl[j + 1][1] - rl[j][1]) || 1, rx = (rl[j + 1][0] - rl[j][0]) / RL, rz = (rl[j + 1][1] - rl[j][1]) / RL, sn = Math.max(.35, Math.abs(tx * rz - tz * rx));
      const X = { x: x[0], z: x[1], tx, tz, w, g: Math.min(14, 5.5 / sn + 2.5), a: Math.PI / 2 * .94, need: false, hold: 0, arms: [], blk: [], obs: [], proj: new Map() };
      found.push(X); lineUse.set(rl, (lineUse.get(rl) || 0) + 1); } }
  if (!found.length) return;
  const armMat = lifeMatV;
  for (const X of found) {
    for (const k of [1, -1]) { // one boom each side of the track, across the whole road
      const cx = X.x - X.tx * X.g * k, cz = X.z - X.tz * X.g * k, fx = X.tx * k, fz = X.tz * k; // fx, fz: the way traffic here heads for the track
      const lx = fz, lz = -fx, px = cx + lx * (X.w / 2 + .7), pz = cz + lz * (X.w / 2 + .7), L = X.w + 1.0;
      const grp = new THREE.Group(); grp.position.set(px, 0, pz); grp.rotation.y = Math.atan2(-lx, -lz); // local +z across the road
      grp.add(new THREE.Mesh(K.post, lifeMatV)); const piv = new THREE.Group(); piv.position.y = 1.02; grp.add(piv);
      const arm = new THREE.Mesh(geoOf([...K.stripes(L, 0, .1, 0xd50000, 0xf5f5f0), box(.26, .34, .5, 0, -.02, -.4, 0x333333), ...[...Array(Math.floor(L / .9))].map((_, u) => box(.02, .5, .02, 0, -.3, .45 + u * .9, 0x8d9195))]), armMat);
      arm.castShadow = true; piv.add(arm); piv.rotation.x = -X.a; grp.children[0].castShadow = true; root.add(grp); X.arms.push(piv); addObs(px, pz, .3, 'M');
      X.blk.push({ x: cx, z: cz, h: Math.atan2(fx, fz), len: .8, hw: X.w / 2, speed: 0, queued: true, quiet: true, face: [fx, fz], on: false });
      for (let u = -X.w / 2; u <= X.w / 2; u += .8) X.obs.push({ x: cx - lx * u, z: cz - lz * u, r: .3, kind: 'M', on: false });
      // the warning sign 40 m before the crossing, on the left
      const sx = X.x - fx * (X.g + 40) + lx * (X.w / 2 + 1.2), sz = X.z - fz * (X.g + 40) + lz * (X.w / 2 + 1.2);
      if (freeSpot(sx, sz, .2)) gm.push([sx, sz, Math.atan2(-fx, -fz)]); }
    // the gatekeeper's hut on one corner
    const hx = X.x + X.tz * (X.w / 2 + 3.2) - X.tx * (X.g + 2.5), hz = X.z - X.tx * (X.w / 2 + 3.2) - X.tz * (X.g + 2.5);
    if (freeSpot(hx, hz, .5) && !inBuilding(hx + 1.2, hz + 1.2) && !inBuilding(hx - 1.2, hz - 1.2)) { const m = new THREE.Mesh(K.hut, lifeMatV); m.position.set(hx, 0, hz); m.rotation.y = Math.atan2(X.tx, X.tz); m.castShadow = true; root.add(m); addObs(hx, hz, 1.3, 'H'); }
    blockers.push(...X.blk); dynObs.push(...X.obs); }
  if (gm.length) { const sg = signGeo(lcSignTex, .9, .8, 2.1); instAll(sg.geo, lifeMatV, gm); instAll(sg.face.geometry, sg.face.material, gm, 0, false); gm.forEach(([x, z]) => addObs(x, z, .15, 'M')); }
  lcross = found;
  // through trains on the lines that have level crossings (the station train keeps its own line)
  const same = (a, b) => a.length === b.length && a[0][0] === b[0][0] && a[0][1] === b[0][1], used = [...lineUse.keys()].filter(p => !train || !same(p, train.p)).map(p => ({ p, c: cumul(p) })).map(o => ({ ...o, L: o.c[o.c.length - 1] })).filter(o => o.L > 250).sort((a, b) => b.L - a.L).slice(0, 2);
  const livery = [[0x1f4c8f, 0xf0e8d2], [0x8b2a1e, 0xe9dcc0], [0x2c5d3f, 0xf2e6c8]];
  used.forEach((o, i) => { const lv = livery[(i + Math.floor(rnd() * 3)) % 3], n = 5 + Math.floor(rnd() * 4), cars = makeTrainCars(n, lv[0], lv[1]); cars.forEach(c => { c.visible = false; root.add(c); });
    thruTrains.push({ ...o, cars, gap: 19.2, len: (n + 1) * 19.2, dir: rnd() < .5 ? 1 : -1, s: 0, v: 15 + rnd() * 4, state: 'wait', t: 20 + rnd() * 60 + i * 50, st: cars.map(() => ({})), honked: new Set() }); });
  for (const X of lcross) for (const T of [...thruTrains, ...(train ? [train] : [])]) { let best = 1e9, bs = 0; for (let i = 0; i + 1 < T.p.length; i++) { const a = T.p[i], b = T.p[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], LL = dx * dx + dz * dz || 1, t = clamp(((X.x - a[0]) * dx + (X.z - a[1]) * dz) / LL, 0, 1), d = Math.hypot(a[0] + dx * t - X.x, a[1] + dz * t - X.z); if (d < best) { best = d; bs = T.c[i] + t * Math.sqrt(LL); } } if (best < 14) X.proj.set(T, bs); }
}
function trainSpan(T) { // where a train is on its line: the ends, which way it is going, and whether it is moving
  if (T === train) { if (T.state === 'wait') return null; const n = T.cars.length, a = T.s, b = T.s - T.dIn * (n - 1) * T.gap, dir = Math.sign(T.v || 0) * T.dIn; return { lo: Math.min(a, b) - 9, hi: Math.max(a, b) + 9, dir, moving: Math.abs(T.v) > .3 }; }
  if (T.state !== 'run') return null; const a = T.s + T.dir * 9, b = T.s - T.dir * (T.len - 9); return { lo: Math.min(a, b), hi: Math.max(a, b), dir: T.dir, moving: true }; }
function updateThruTrains(dt) {
  for (const T of thruTrains) {
    if (T.state === 'wait') { T.t -= dt; if (T.t > 0) continue; T.state = 'run'; T.dir = -T.dir; T.s = T.dir > 0 ? -60 : T.L + 60; T.honked.clear(); }
    T.s += T.dir * T.v * dt;
    T.cars.forEach((c, i) => { const s2 = T.s - T.dir * i * T.gap; if (s2 < -12 || s2 > T.L + 12) { c.visible = false; return; } c.visible = true;
      const [x, z, tx, tz] = along(T.p, T.c, clamp(s2, 0, T.L)), h = Math.atan2(tx * T.dir, tz * T.dir); c.position.set(x, .5, z); c.rotation.y = h; animVeh(T.st[i], c, T.v, h, dt, 'bus'); });
    for (const X of lcross) { const k = X.proj.get(T); if (k === undefined || T.honked.has(X)) continue; const ahead = (k - T.s) * T.dir; if (ahead > 0 && ahead < 180) { T.honked.add(X); const [fx, fz] = along(T.p, T.c, clamp(T.s, 0, T.L)); if (Math.hypot(fx - bus.x, fz - bus.z) < 500) trainHorn(); } }
    if (T.dir > 0 ? T.s - T.len > T.L + 30 : T.s + T.len < -30) { T.state = 'wait'; T.t = 110 + rnd() * 160; T.cars.forEach(c => c.visible = false); } }
  let ring = false;
  for (const X of lcross) { let need = false;
    for (const [T, k] of X.proj) { const sp = trainSpan(T); if (!sp) continue; if (k > sp.lo - 10 && k < sp.hi + 10) { need = true; break; }
      if (sp.moving) { const lead = sp.dir > 0 ? sp.hi : sp.lo, ahead = (k - lead) * sp.dir; if (ahead > 0 && ahead < 430) { need = true; break; } } }
    if (need) X.hold = 4; else if (X.hold > 0) X.hold -= dt;
    const shut = need || X.hold > 0, tgt = shut ? 0 : Math.PI / 2 * .94; X.a += clamp(tgt - X.a, -.32 * dt, .4 * dt);
    if (shut && X.a > .02 && Math.hypot(X.x - bus.x, X.z - bus.z) < 170) ring = true; if (shut && Math.hypot(X.x - bus.x, X.z - bus.z) < 60 && X.a < .05 && need) ring = true;
    for (const p of X.arms) p.rotation.x = -X.a;
    const on = shut || X.a < 1.2; for (const b of X.blk) b.on = on; for (const o of X.obs) o.on = X.a < .55; }
  if (ring && (bellT -= dt) < 0) { bellT = .55; gateBell(); } }
function gateBell() { if (!ac || muted) return; const t = ac.currentTime, o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.value = 1320; o2.type = 'sine'; o2.frequency.value = 2640; o.connect(g); o2.connect(g); g.connect(ac.destination);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.028, t + .005); g.gain.exponentialRampToValueAtTime(.0008, t + .45); o.start(t); o2.start(t); o.stop(t + .5); o2.stop(t + .5); }
// -- roadworks: a lane dug up for a water main (pipes, red earth, a JCB), drums along it, a flagman, and the traffic going round
function buildRoadworks(K) {
  if (TERR && !TERR.lowland) return; seed = tseed(Math.round(bounds[0]), Math.round(bounds[1]), 7373);
  const cand = links.map((l, i) => ({ l, i })).filter(({ l }) => !l.ow && l.w >= 8 && l.len > 190), sites = [], drums = [], mounds = [], pipes = [], jcbs = [], flags = [], crew = [], boards = [], gb = new GB();
  for (let n = 0, tries = 0; n < Math.min(3, 1 + Math.floor(rnd() * 3)) && tries < 60; tries++) { const { l, i } = pick(cand) || {}; if (!l) break; const s = 80 + rnd() * (l.len - 180);
    const [x, z, tx, tz] = along(l.p, l.c, s), [, , ax, az] = along(l.p, l.c, s - 30), [, , bx, bz] = along(l.p, l.c, s + 35); if (Math.abs(wrapA(Math.atan2(ax, az) - Math.atan2(bx, bz))) > .12) continue;
    if (sites.some(q => Math.hypot(q.x - x, q.z - z) < 500) || lcross.some(X => Math.hypot(X.x - x, X.z - z) < 120) || onDeckRoad(x, z, 2) || (busyHere || []).some(q => Math.hypot(q.x - x, q.z - z) < q.r)) continue;
    const dir = rnd() < .5 ? 1 : -1, v = { link: i, dir, s: dir > 0 ? s : l.len - s, t: 'car', hw: .9, len: 4 }; placeVeh(v, 0);
    const fx = Math.sin(v.th), fz = Math.cos(v.th), lx = fz, lz = -fx, L = 22; // lx, lz: towards the road edge (the left of travel)
    sites.push({ x: v.x, z: v.z }); n++;
    blockers.push({ x: v.x, z: v.z, h: v.th, len: L, hw: 1.3, speed: 0, queued: false, quiet: false, on: true });
    const P = (a, o) => [v.x + fx * a + lx * o, v.z + fz * a + lz * o];
    // the trench and the dug lane: dark earth, the cut edge
    const q = [P(-L / 2, -1.6), P(L / 2, -1.6), P(L / 2, l.w / 2 - laneOff(l, v) + .2), P(-L / 2, l.w / 2 - laneOff(l, v) + .2)];
    const y0 = .19; gb.quad([q[0][0], y0, q[0][1]], [q[1][0], y0, q[1][1]], [q[2][0], y0, q[2][1]], [q[3][0], y0, q[3][1]], C(0x8a4a2a), 0, 0, 0, 0, true);
    const t0 = P(-L / 2 + 1, -.2), t1 = P(L / 2 - 1, -.2), t2 = P(L / 2 - 1, .7), t3 = P(-L / 2 + 1, .7); gb.quad([t0[0], y0 + .01, t0[1]], [t1[0], y0 + .01, t1[1]], [t2[0], y0 + .01, t2[1]], [t3[0], y0 + .01, t3[1]], C(0x2e1d14), 0, 0, 0, 0, true);
    for (let a = -L / 2; a <= L / 2; a += 2.2) { const [px, pz] = P(a, -1.75); drums.push([px, pz, v.th]); dynObs.push({ x: px, z: pz, r: .32, kind: 'M', on: true }); }
    for (const o of [-1.1, -.2, .7]) { const [px, pz] = P(-L / 2 - .6, o); drums.push([px, pz, v.th]); dynObs.push({ x: px, z: pz, r: .32, kind: 'M', on: true }); }
    for (let a = -L / 2 + 3; a < L / 2 - 2; a += 5.5) { const [px, pz] = P(a, 1.5 + rnd() * .3); mounds.push([px, pz, v.th + rnd() * .6, .8 + rnd() * .4]); }
    { const [px, pz] = P(L / 2 + 4, .9); pipes.push([px, pz, v.th]); const [qx, qz] = P(L / 2 + 4.2, 1.9); pipes.push([qx, qz, v.th + .04]); }
    { const [px, pz] = P(2, .8); jcbs.push([px, pz, v.th + Math.PI + .3]); }
    { const [px, pz] = P(-L / 2 - 6, -1.2); flags.push([px, pz, v.th + Math.PI]); crew.push([px, pz, v.th + Math.PI, 0xff7a00]); }
    for (const a of [-5, 0, 6]) { const [px, pz] = P(a, 1.0 + rnd() * .6); crew.push([px, pz, v.th + rnd() * 6.28, pick([0xff7a00, 0xf2f2ee, 0x2f6fb0])]); }
    { const [px, pz] = P(-L / 2 - 30, 2.2 + (l.w / 2 - laneOff(l, v)) * .4); if (freeSpot(px, pz, .1) || onRoad(px, pz, 0, true)) boards.push([px, pz, v.th + Math.PI]); }
    for (const [a, o, r] of [[2, .8, 2.2], [L / 2 + 4, 1.4, 1.4]]) { const [px, pz] = P(a, o); addObs(px, pz, r, 'H'); } }
  if (!sites.length) return;
  const gm = new THREE.Mesh(gb.geo(), vcDS); gm.receiveShadow = true; root.add(gm);
  instAll(K.drum, lifeMatV, drums); instAll(K.mound, lifeMatV, mounds); instAll(K.pipe, lifeMatV, pipes); instAll(K.jcb, lifeMatV, jcbs);
  addCrowd(crew, [7.5, 18.5]); instAll(K.flag, lifeMatV, flags); const hm = instAll(K.helmet, lifeMatV, crew.map(c => c.slice(0, 3))); if (hm) crowdSets.push({ im: hm, when: [7.5, 18.5] });
  if (boards.length) { const tex = textTex([['ROAD WORK AHEAD', 54, 62], ['റോഡ് പണി നടക്കുന്നു', 46, 116]], 512, 150, '#f5c400', '#111111'), sg = signGeo(tex, 1.5, .45, 1.7); instAll(sg.geo, lifeMatV, boards); instAll(sg.face.geometry, sg.face.material, boards, 0, false); boards.forEach(([x, z]) => addObs(x, z, .15, 'M')); }
}
// -- processions: a temple's evening procession (chenda drummers, caparisoned elephants, women with lamps) and, at Onam, the
// Onam procession (pulikali tigers, Maveli, a float with a Kathakali figure); they walk along the left lane and traffic waits behind
function procPath(li, dir, s0, want) { // follow the roads on from a point, keeping as straight as possible
  const pts = []; let l = links[li], d = dir, u = s0, total = 0, guard = 0, prevH = null;
  while (total < want && guard++ < 30) { const off = laneOff(l, { t: 'car', hw: .9 }) + .3, L = l.len;
    for (let s = u; s <= L; s += 3) { let [x, z, tx, tz] = along(l.p, l.c, d > 0 ? s : L - s); if (d < 0) { tx = -tx; tz = -tz; } pts.push([x + tz * off, z - tx * off]); prevH = Math.atan2(tx, tz); }
    total += L - u; const end = d > 0 ? l.b : l.a, opts = (jAdj[end] || []).filter(o => o.i !== links.indexOf(l)); if (!opts.length) break;
    let best = null, bd = 9; for (const o of opts) { const m = links[o.i], [, , tx, tz] = along(m.p, m.c, o.dir > 0 ? 2 : m.len - 2), h = Math.atan2(tx * o.dir, tz * o.dir), dd = Math.abs(wrapA(h - prevH)); if (dd < bd) { bd = dd; best = o; } }
    if (!best || bd > 1.1) break; l = links[best.i]; d = best.dir; u = 0; }
  return pts.length > 3 ? pts : null; }
function startProcession(onam) {
  const h = hourNow(), K = lifeKit ||= makeLifeKit(), CK = crowdKit ||= makeCrowdKit();
  // where: near a temple within reach (the temple's own procession), or for Onam on a main road near you
  let best = null;
  for (let tries = 0; tries < 50 && !best; tries++) { const l = pick(links), li = links.indexOf(l); if (!l || l.len < 60 || (onam ? l.w < 8 : l.w > 11)) continue; const s = rnd() * l.len, [x, z] = along(l.p, l.c, s), d = Math.hypot(x - bus.x, z - bus.z);
    if (d < 120 || d > 480) continue; if (!onam && !temples.some(t => Math.hypot(t[0] - x, t[1] - z) < 250)) continue; if (lcross.some(X => Math.hypot(X.x - x, X.z - z) < 80)) continue; best = { li, s, dir: l.ow ? 1 : (rnd() < .5 ? 1 : -1) }; }
  if (!best) return false;
  const path = procPath(best.li, best.dir, best.dir > 0 ? best.s : links[best.li].len - best.s, 900); if (!path) return false;
  const mem = []; let s = 0; const add = (kind, n, rows, step, col, lat = .65) => { for (let k = 0; k < n; k++) { const r = rows > 1 ? (k % rows) - (rows - 1) / 2 : 0; mem.push({ kind, s, lat: r * lat * 2 + (rnd() - .5) * .15, col: typeof col === 'function' ? col(k) : col }); if (rows < 2 || k % rows === rows - 1) s += step; } };
  const setM = () => pick([0xf3ecd6, 0xf8f6ee, 0xf3ecd6, 0xecd9a8]), men = () => pick([0xf8f6ee, 0xf8f6ee, 0xc0392b, 0x2f6fb0, 0xf1c40f]);
  if (onam) { add('walk', 2, 2, 1.5, 0xf8f6ee); add('drum', 10, 2, .95, 0xf8f6ee); s += 2; add('maveli', 1, 1, 3.5, 0xf1d9a7); add('tiger', 8, 2, 1.6, 0xf2a900, .8); s += 1.5; add('float', 1, 1, 8, 0xffffff); add('lamp', 12, 2, .9, setM); add('walk', 14, 3, .9, men, .55); }
  else { add('walk', 2, 2, 1.4, 0xf8f6ee); add('drum', 12, 2, .9, 0xf8f6ee); s += 2; const ne = temples.some(t => t[2] > 400) && rnd() < .7 ? 3 : 1; for (let k = 0; k < ne; k++) { add('ele', 1, 1, 7.5, 0); } add('umb', 4, 2, 1.2, men); add('lamp', 14, 2, .85, setM); add('walk', 12, 3, .9, men, .55); }
  const n = kind => mem.filter(m => m.kind === kind).length, people = mem.filter(m => ['walk', 'drum', 'lamp', 'tiger', 'umb'].includes(m.kind));
  const P = { path, c: cumul(path), head: s + 2, v: onam ? .75 : .65, mem, len: s, onam, objs: [], blk: [], obs: [], t: 0 };
  P.L = P.c[P.c.length - 1];
  const mk = (geo, mat, cnt) => { if (!cnt) return null; const im = new THREE.InstancedMesh(geo, mat, cnt); im.castShadow = true; im.frustumCulled = false; im.userData.keep = true; root.add(im); P.objs.push(im); return im; };
  P.body = mk(CK.cloth, CK.mat, people.length); P.headM = mk(CK.head, CK.mat, people.length); P.drums = mk(CK.drum, CK.matFast, n('drum')); P.lamps = mk(K.lamp, lifeMatV, n('lamp')); P.tig = mk(K.stripes5, lifeMatV, n('tiger')); P.umb = mk(K.umbrella, lifeMatV, n('umb'));
  P.ele = mk(festEleGeo(), crowdMat(1.0), n('ele')); P.mav = mk(K.maveli, lifeMatV, n('maveli')); P.flt = mk(K.floatG, lifeMatV, n('float'));
  people.forEach((m, i) => { P.body.setColorAt(i, C(m.kind === 'tiger' ? 0xf2a900 : m.col)); P.headM.setColorAt(i, C(m.kind === 'tiger' ? 0xf2a900 : SKIN[i % SKIN.length]).multiplyScalar(1.25)); });
  if (n('lamp')) { P.glow = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n('lamp') * 3), 3)), new THREE.PointsMaterial({ size: .05, color: 0xffc760, toneMapped: false, transparent: true, opacity: .95 })); P.glow.frustumCulled = false; root.add(P.glow); P.objs.push(P.glow); }
  for (let a = 0; a < P.len; a += 11) P.blk.push({ x: 0, z: 0, h: 0, len: 11, hw: 1.5, speed: P.v, queued: true, quiet: true, on: true, pa: a });
  for (const m of mem) if (m.kind === 'ele' || m.kind === 'float' || m.kind === 'maveli') P.obs.push({ x: 0, z: 0, r: m.kind === 'maveli' ? .6 : 1.6, kind: 'A', on: true, m }); for (let a = 0; a < P.len; a += 3) P.obs.push({ x: 0, z: 0, r: .8, kind: 'A', on: true, pa: a });
  blockers.push(...P.blk); dynObs.push(...P.obs); procs.push(P); placeProc(P, 0); return true; }
function placeProc(P, dt) {
  P.head += P.v * dt; P.t += dt; const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), ct = {};
  const at = (s, lat) => { const [x, z, tx, tz] = along(P.path, P.c, clamp(s, 0, P.L)); return [x + tz * lat, z - tx * lat, Math.atan2(tx, tz)]; };
  let pi = 0; const gl = P.glow && P.glow.geometry.attributes.position;
  for (const m of P.mem) { const sway = Math.sin(P.t * 2.2 + m.s) * .06, [x, z, h] = at(P.head - m.s, m.lat + sway * (m.kind === 'ele' ? 2 : 1));
    m4.compose(v.set(x, 0, z), q.setFromEuler(e.set(0, h + (m.kind === 'ele' ? sway * .5 : m.kind === 'drum' ? (m.lat > 0 ? -.5 : .5) : 0), 0)), one); m.x = x; m.z = z;
    if (m.kind === 'ele') P.ele.setMatrixAt(ct.e = (ct.e ?? -1) + 1, m4); else if (m.kind === 'float') P.flt.setMatrixAt(0, m4); else if (m.kind === 'maveli') P.mav.setMatrixAt(0, m4);
    else { P.body.setMatrixAt(pi, m4); P.headM.setMatrixAt(pi, m4); pi++;
      if (m.kind === 'drum') P.drums.setMatrixAt(ct.d = (ct.d ?? -1) + 1, m4); if (m.kind === 'tiger') P.tig.setMatrixAt(ct.t = (ct.t ?? -1) + 1, m4); if (m.kind === 'umb') P.umb.setMatrixAt(ct.u = (ct.u ?? -1) + 1, m4);
      if (m.kind === 'lamp') { const k = ct.l = (ct.l ?? -1) + 1; P.lamps.setMatrixAt(k, m4); if (gl) gl.setXYZ(k, x + Math.sin(h) * .32, 1.15, z + Math.cos(h) * .32); } } }
  for (const im of P.objs) if (im.isInstancedMesh) im.instanceMatrix.needsUpdate = true; if (gl) gl.needsUpdate = true; if (P.glow) P.glow.visible = curEm > .2;
  for (const b of P.blk) { const [x, z, h] = at(P.head - b.pa - 5.5, 0); b.x = x; b.z = z; b.h = h; }
  for (const o of P.obs) { if (o.m) { o.x = o.m.x; o.z = o.m.z; } else { const [x, z] = at(P.head - o.pa, 0); o.x = x; o.z = z; } } }
function endProc(P) { for (const o of P.objs) { root.remove(o); } for (const b of P.blk) blockers.splice(blockers.indexOf(b), 1); for (const o of P.obs) dynObs.splice(dynObs.indexOf(o), 1); procs.splice(procs.indexOf(P), 1); }
function updateProcessions(dt) {
  const h = hourNow(), onamTime = SEASON === 1 && h > 15.5 && h < 21.5, templeTime = (h > 17.3 && h < 21.8) || (h > 6 && h < 8.2);
  for (const P of [...procs]) { placeProc(P, dt); const [hx, hz] = along(P.path, P.c, clamp(P.head - P.len / 2, 0, P.L)), d = Math.hypot(hx - bus.x, hz - bus.z);
    if (P.head - P.len > P.L - 1 || d > 750) endProc(P);
    else if (d < 110 && !muted && ac && (P.beat = (P.beat || 0) - dt) < 0) { P.beat = P.onam ? .28 : .21; chenda(clamp(1 - d / 110, 0, 1)); } }
  if (TERR && !TERR.lowland) return;
  if ((procT -= dt) < 0) { procT = 30; if (!procs.length && (onamTime || (templeTime && temples.length)) && rnd() < (onamTime ? .5 : .22)) { if (startProcession(onamTime)) procT = 240 + rnd() * 200; } } }
let noiseBuf = null;
function chenda(vol) { // one stroke of the chenda: a dry crack on the rim and the boom of the skin
  const t = ac.currentTime; noiseBuf ||= (() => { const b = ac.createBuffer(1, ac.sampleRate * .2, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ac.sampleRate * .025)); return b; })();
  const n = ac.createBufferSource(); n.buffer = noiseBuf; const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500 + Math.random() * 900; bp.Q.value = 1.2; const g = ac.createGain(); g.gain.value = .05 * vol * (Math.random() < .3 ? 1.5 : 1); n.connect(bp).connect(g).connect(ac.destination); n.start(t);
  if (Math.random() < .35) { const o = ac.createOscillator(), g2 = ac.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(70, t + .18); g2.gain.setValueAtTime(.06 * vol, t); g2.gain.exponentialRampToValueAtTime(.001, t + .22); o.connect(g2).connect(ac.destination); o.start(t); o.stop(t + .25); } }
// -- what each neighbourhood is like: the fishing villages' boats and nets, rubber sheets drying in the hills, the market's push carts and sacks
function buildIdentity(K) {
  seed = tseed(Math.round(bounds[0]), Math.round(bounds[1]), 9191);
  if (areaTags.has('fishing') || areaTags.has('sea')) { // boats drawn up on the sand above the waterline
    const boats = K.boats.map(() => []), nets = [], mats = [];
    const sea = (D.sea || []).map(V); seaPts = [];
    for (const p of sea) for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let u = 0; u < L; u += 40) { const x = a[0] + (b[0] - a[0]) * u / L, z = a[1] + (b[1] - a[1]) * u / L; if (x > bounds[0] && x < bounds[2] && z > bounds[1] && z < bounds[3] && !onRoad(x, z, 0, false)) seaPts.push([x, z]); } }
    if (areaTags.has('fishing')) for (const p of sea) for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue; const tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L;
      for (let u = rnd() * 14; u < L; u += 9 + rnd() * 14) { const x0 = a[0] + tx * u, z0 = a[1] + tz * u; if (x0 < bounds[0] + 20 || x0 > bounds[2] - 20 || z0 < bounds[1] + 20 || z0 > bounds[3] - 20) continue;
        for (const sd of [1, -1]) { const d = 16 + rnd() * 14, x = x0 + tz * d * sd, z = z0 - tx * d * sd; if (inWaterAt(x, z) || !freeSpot(x, z, 2) || inBuilding(x + tx * 4, z + tz * 4) || inBuilding(x - tx * 4, z - tz * 4)) continue;
          if (TERR && terrH(x, z) + TERR.base > 3.5) continue; const r = rnd(); if (r < .7) { boats[Math.floor(rnd() * boats.length)].push([x, z, Math.atan2(tz * sd, -tx * sd) + (rnd() - .5) * .3]); addObs(x, z, .9, 'H'); }
          else if (r < .85) { nets.push([x, z, Math.atan2(tx, tz)]); addObs(x, z, .3, 'M'); } else mats.push([x, z, Math.atan2(tx, tz) + rnd()]); break; } } }
    boats.forEach((l, i) => instAll(K.boats[i], lifeMatV, l)); instAll(K.netRack, lifeMatV, nets); instAll(K.fishMat, lifeMatV, mats, 0, false); }
  if (areaTags.has('hill') || areaTags.has('rural')) { const rub = [], wd = []; let n = 0;
    for (const b of D.buildings) { if (b[1] !== 0 || n > 90) continue; const p = V(b[3]); if (p.length < 3 || rnd() > (areaTags.has('hill') ? .25 : .07)) continue; let cx = 0, cz = 0; p.forEach(q => { cx += q[0]; cz += q[1]; }); cx /= p.length; cz /= p.length;
      if (TERR && terrH(cx, cz) + TERR.base > 650) continue; const fr = frontOf(p, cx, cz); if (!fr) continue; const bx = cx + (cx - fr[0]) * .9, bz = cz + (cz - fr[1]) * .9; // behind the house
      if (!freeSpot(bx, bz, 1) || inBuilding(bx, bz)) continue; (rnd() < .6 ? rub : wd).push([bx, bz, rnd() * 6.28]); addObs(bx, bz, .6, 'M'); n++; }
    instAll(K.rubber, lifeMatV, rub); instAll(K.wood, lifeMatV, wd); }
  if (areaTags.has('market')) { const at = [...(D.labels || []), ...(D.places || []).map(p => [p[0], p[2], p[3]])].filter(l => /chalai|market|chantha|bazaar|chanda/i.test(l[0])).map(l => [l[1], l[2]]);
    const carts = K.carts.map(() => []), sacks = [], porters = [];
    for (const r of roadsP) { if (r.br || r.cls === 0) continue; const L = r.c[r.c.length - 1];
      for (let s = 6; s < L - 6; s += 7 + rnd() * 9) { const [x, z, tx, tz] = along(r.p, r.c, s); if (!at.some(([ax, az]) => Math.hypot(ax - x, az - z) < 260)) continue; const sd = rnd() < .5 ? 1 : -1, o = r.w / 2 + .9, px = x + tz * o * sd, pz = z - tx * o * sd;
        if (!freeSpot(px, pz, .3) || inBuilding(px, pz)) continue; const k = rnd(); if (k < .35) { carts[Math.floor(rnd() * carts.length)].push([px, pz, Math.atan2(tx, tz) + (rnd() < .5 ? 0 : Math.PI)]); addObs(px, pz, .8, 'M'); }
        else if (k < .7) { sacks.push([px, pz, Math.atan2(tx, tz)]); addObs(px, pz, .7, 'M'); } else porters.push([px, pz, Math.atan2(tx, tz) + (rnd() < .5 ? 0 : Math.PI), pick([0xf8f6ee, 0xc0392b, 0x2f6fb0, 0x7f8c8d])]); } }
    carts.forEach((l, i) => instAll(K.carts[i], lifeMatV, l)); instAll(K.sacks, lifeMatV, sacks); addCrowd(porters, [6, 20]); const sh = instAll(K.sackHead, lifeMatV, porters.map(c => c.slice(0, 3))); if (sh) crowdSets.push({ im: sh, when: [6, 20] }); }
}
function updateWaves(dt) { // the sea heard from the shore: surf rising and falling, louder the nearer the water
  if (!seaPts.length || !ac) return; if ((seaT -= dt) > 0) return; seaT = .5;
  let d = 1e9; for (const [x, z] of seaPts) { const dd = Math.abs(x - bus.x) + Math.abs(z - bus.z); if (dd < d) d = dd; }
  if (!waveNode) { const len = ac.sampleRate * 4, b = ac.createBuffer(1, len, ac.sampleRate), c = b.getChannelData(0); let l = 0; for (let i = 0; i < len; i++) { l = l * .985 + (Math.random() * 2 - 1) * .015; c[i] = l * 6; }
    const src = ac.createBufferSource(); src.buffer = b; src.loop = true; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; const g = ac.createGain(); g.gain.value = 0; const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = .11; lg.gain.value = .35;
    lfo.connect(lg).connect(g.gain); src.connect(lp).connect(g).connect(ac.destination); src.start(); lfo.start(); waveNode = { g, base: 0 }; }
  const want = muted ? 0 : clamp(1 - d / 320, 0, 1) * .5; waveNode.g.gain.setTargetAtTime(want * .7, ac.currentTime, 1.2); }
// -- parking: cars on the soft verge of the side streets (never at junctions, bus stops or crossings), cars inside house gates,
// autos waiting nose to tail at the stands by the busier junctions
function buildParking() {
  seed = tseed(Math.round(bounds[0]), Math.round(bounds[1]), 3131);
  const cols = [0xffffff, 0xd9d9d9, 0x9aa3ab, 0x1f1f1f, 0xb3121b, 0x1f4fa0, 0x8b8b8b, 0xe8e2d0, 0x5a2a2a, 0x2b6b4f, 0xffffff, 0xc0c0c0];
  const types = ['hatch', 'sedan', 'suv'], sets = types.map(() => []), autos = [], taken = [];
  const urban = !areaTags.has('rural') && !areaTags.has('hill'), stopsXZ = (D.stops || []).map(s => [s[1], s[2]]);
  const nearJ = (r, s, L) => s < 16 || s > L - 16;
  const clearOf = (x, z, r) => !taken.some(q => Math.abs(q[0] - x) < r + 2.6 && Math.abs(q[1] - z) < r + 2.6 && Math.hypot(q[0] - x, q[1] - z) < r + q[2]) && !stopsXZ.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 25)
    && !lcross.some(X => Math.hypot(X.x - x, X.z - z) < 45) && !blockers.some(b => Math.hypot(b.x - x, b.z - z) < (b.len || 1) / 2 + 12);
  const put = (ti, x, z, h) => { sets[ti].push([x, z, h, 1, pick(cols)]); taken.push([x, z, 2.4]); const fx = Math.sin(h), fz = Math.cos(h); addObs(x + fx * 1.2, z + fz * 1.2, .8, 'C'); addObs(x - fx * 1.2, z - fz * 1.2, .8, 'C'); };
  if (!(TERR && !TERR.lowland)) for (const r of roadsP) { if (r.br || r.cls === 0 || r.cls === 3 || r.w < 5.5) continue; const L = r.c[r.c.length - 1]; if (L < 40) continue;
    const gapM = urban ? (r.cls === 2 ? 38 : 60) : 170;
    for (const sd of [1, -1]) for (let s = 16 + rnd() * gapM; s < L - 16; s += gapM * (.5 + rnd())) { if (nearJ(r, s, L)) continue; const [x, z, tx, tz] = along(r.p, r.c, s), o = Math.max(r.w, 7) / 2 + .45, px = x + tz * o * sd, pz = z - tx * o * sd;
      const h = Math.atan2(tx, tz) + (sd > 0 ? 0 : Math.PI); // on the left, facing the way traffic goes on that side
      if (!clearOf(px, pz, 2.4) || inBuilding(px, pz) || inBuilding(px + tz * 1.2 * sd, pz - tx * 1.2 * sd) || inWaterAt(px, pz) || onDeckRoad(px, pz, 2)) continue;
      let bad = false; for (const a of [-2.4, 0, 2.4]) { const qx = px + Math.sin(h) * a, qz = pz + Math.cos(h) * a; if (inBuilding(qx, qz) || obsAt(qx, qz, .6) || onCarriage(qx, qz, .2)) { bad = true; break; } } if (bad) continue; // ends of the car clear of every lane, a bend's included
      put(Math.floor(rnd() * 3), px, pz, h + (rnd() - .5) * .05); } }
  // cars inside the gates of the bigger houses
  let nH = 0; for (const b of D.buildings) { if (b[1] !== 0 || nH > 160) continue; const p = V(b[3]); if (p.length < 3) continue; const A = Math.abs(area(p)); if (A < 110 || rnd() > (urban ? .22 : .1)) continue;
    let cx = 0, cz = 0; p.forEach(q => { cx += q[0]; cz += q[1]; }); cx /= p.length; cz /= p.length; const fr = frontOf(p, cx, cz); if (!fr) continue; const [fx, fz] = fr, dx = fx - cx, dz = fz - cz, dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl;
    const px = fx + ux * 2.6, pz = fz + uz * 2.6; if (!freeSpot(px, pz, 1.2) || inBuilding(px + ux * 2.4, pz + uz * 2.4) || onRoad(px + ux * 2.6, pz + uz * 2.6, 0, false) || !clearOf(px, pz, 2.4)) continue;
    put(Math.floor(rnd() * 3), px, pz, Math.atan2(-ux, -uz) + (rnd() < .5 ? 0 : Math.PI)); nH++; }
  // auto stands: at the busier junctions, a few autos nose to tail on the left, their drivers by them
  const drivers = []; if (!(TERR && !TERR.lowland)) { const jn = jAdj.map((a, i) => ({ i, a })).filter(o => o.a && o.a.length >= 3), picked = [];
    for (const { a } of jn) { if (picked.length > (urban ? 14 : 4) || rnd() > .35) continue; const o = a[0], l = links[o.i]; if (l.len < 45 || l.w < 7) continue; const s0 = 18;
      let [x, z, tx, tz] = along(l.p, l.c, o.dir > 0 ? s0 : l.len - s0); if (o.dir < 0) { tx = -tx; tz = -tz; } if (picked.some(([qx, qz]) => Math.hypot(qx - x, qz - z) < 250)) continue;
      const off = l.w / 2 + .2, n = 3 + Math.floor(rnd() * 4); let ok = 0; // on the left of traffic coming to the junction: (tx, tz) points away from it
      for (let k = 0; k < n; k++) { const px = x + tx * k * 2.9 - tz * off, pz = z + tz * k * 2.9 + tx * off; if (!clearOf(px, pz, 1.5) || inBuilding(px, pz) || obsAt(px, pz, .5)) break;
        autos.push([px, pz, Math.atan2(-tx, -tz)]); taken.push([px, pz, 1.5]); addObs(px, pz, .9, 'C'); ok++; if (k < 3 && rnd() < .7) drivers.push([px - tz * 1.0, pz + tx * 1.0, rnd() * 6.28, pick([0xa8b6c2, 0x9fb0bf, 0xc8c2b0])]); }
      if (ok) picked.push([x, z]); } }
  types.forEach((ty, i) => { if (!sets[i].length) return; const T = carTplLite[ty] ||= makeCarModel(TPL_PAINT, ty, true), g = bakeVeh(T, TPL_PAINT), pm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .35, metalness: .3 }), rm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .2 });
    const pc = g.paint ? instChunks(g.paint, pm, sets[i], 300) : [], rc = instChunks(g.rest, rm, sets[i].map(q => q.slice(0, 4)), 300); for (const [im, l] of pc.concat(rc)) farCull(im, l); // the same items in the same order: chunk j, copy n is the same car in both
    rc.forEach(([im, l], j) => l.forEach((it, n) => parkable(it[0], it[1], it[2], ty === 'suv' ? 'suv' : 'car', () => { hideInst(im, n); if (pc[j]) hideInst(pc[j][0], n); dropObs(it[0], it[1], 2.3); }))); });
  if (autos.length) { const sk = 0x6b4a32, g = bakeVeh(autoTpl[sk] ||= makeAutoModel(sk)); instChunks(g.rest, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .15 }), autos, 300).forEach(([im, l]) => (farCull(im, l), l).forEach((it, n) => parkable(it[0], it[1], it[2], 'auto', () => { hideInst(im, n); dropObs(it[0], it[1], 1.2); }))); addCrowd(drivers, [6, 22]); }
}
// -- Onam: pookalams in front of houses, shops and temples, strings of lights along the main roads, greeting arches over them
function buildOnam(K) {
  seed = tseed(Math.round(bounds[0]), Math.round(bounds[1]), 808); const pk = K.pookalams.map(() => []); let n = 0;
  for (const b of D.buildings) { if (n > 260) break; const kind = b[1]; if (rnd() > (kind === 1 ? 1 : .12)) continue; const p = V(b[3]); if (p.length < 3) continue; let cx = 0, cz = 0; p.forEach(q => { cx += q[0]; cz += q[1]; }); cx /= p.length; cz /= p.length;
    const fr = frontOf(p, cx, cz); if (!fr) continue; const big = kind === 1 || Math.abs(area(p)) > 400, px = fr[0] + (fr[0] - cx) / (Math.hypot(fr[0] - cx, fr[1] - cz) || 1) * (big ? 2.2 : 1.3), pz = fr[1] + (fr[1] - cz) / (Math.hypot(fr[0] - cx, fr[1] - cz) || 1) * (big ? 2.2 : 1.3);
    if (!freeSpot(px, pz, big ? 1.8 : 1) || inBuilding(px, pz)) continue; pk[big ? 2 : Math.floor(rnd() * 2)].push([px, pz, rnd() * 6.28]); n++; }
  pk.forEach((l, i) => instAll(K.pookalams[i], lifeMatV, l, 0, false));
  if (TERR && !TERR.lowland) return; const pts = [], cl = []; const LC = [0xffd54f, 0xff7043, 0x40c4ff, 0x69f0ae, 0xffffff, 0xe040fb].map(h => C(h));
  let arches = 0; const ag = new GB();
  for (const r of roadsP) { if (r.br || r.cls > 1) continue; const L = r.c[r.c.length - 1];
    for (const sd of [1, -1]) for (let s = 0; s < L; s += .9) { const [x, z, tx, tz] = along(r.p, r.c, s), o = r.w / 2 + 1.2, f = (s % 14) / 14, y = 5.6 - Math.sin(f * Math.PI) * 1.1; pts.push(x + tz * o * sd, y, z - tx * o * sd); const c = LC[Math.floor(s / .9) % LC.length]; cl.push(c.r, c.g, c.b); }
    if (arches < 3 && r.cls === 0 && L > 120 && rnd() < .25) { const s = L / 2, [x, z, tx, tz] = along(r.p, r.c, s), o = r.w / 2 + 1.0, A = [x + tz * o, z - tx * o], B = [x - tz * o, z + tx * o];
      if (freeSpot(A[0], A[1], .3) && freeSpot(B[0], B[1], .3)) { arches++; for (const P0 of [A, B]) { ag.vquad([P0[0] - .2, 0, P0[1]], [P0[0] + .2, 0, P0[1]], [P0[0] + .2, 6.6, P0[1]], [P0[0] - .2, 6.6, P0[1]], C(0xd4a017), C(0xd4a017)); ag.vquad([P0[0], 0, P0[1] - .2], [P0[0], 0, P0[1] + .2], [P0[0], 6.6, P0[1] + .2], [P0[0], 6.6, P0[1] - .2], C(0xd4a017), C(0xd4a017)); addObs(P0[0], P0[1], .3, 'H'); }
        const tex = textTex([['ഓണാശംസകൾ', 70, 78], ['HAPPY ONAM', 40, 128]], 512, 150, '#b71c1c', '#ffd54f'), wd = Math.hypot(B[0] - A[0], B[1] - A[1]), m = new THREE.Mesh(new THREE.PlaneGeometry(wd, 1.5), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
        m.position.set((A[0] + B[0]) / 2, 6.0, (A[1] + B[1]) / 2); m.rotation.y = Math.atan2(tx, tz); root.add(m); } } }
  if (ag.p.length) root.add(new THREE.Mesh(ag.geo(), vcDS));
  if (pts.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3)); onamPts = new THREE.Points(g, new THREE.PointsMaterial({ size: .022, vertexColors: true, toneMapped: false, transparent: true, opacity: .95 })); onamPts.userData.keep = true; root.add(onamPts); }
}
function setSeason(s) { if (s === SEASON) return; switchRegion(REGION, Object.assign(tripState(), { go: 1, ssn: s })); }
function updateRoadLife(dt) { waveT.value += dt; updateThruTrains(dt); updateProcessions(dt); updateWaves(dt); if (onamPts) onamPts.visible = curEm > .2; }
// -- vehicles you only meet in some places: open jeeps in the hills, fish vans on the coast, the KSRTC open-top double-decker on the
// city sights run, company shuttles round the IT parks, the old Ambassador, a lorry taking a temple elephant, a bullock cart, container trucks
const rareTpl = {};
function makeRare(t) { if (rareTpl[t]) return cloneVeh(rareTpl[t]); const k = kit(); let g;
  if (t === 'jeep') { const W = 1.6, col = pick([0x3d4f2f, 0xf2f2ee, 0x1f4fa0, 0x7a1f1f]); addP(k, col, rbox(W, .7, 3.7, 0, .78, 0, col, .06)); addP(k, col, box(W - .1, .3, 1.3, 0, 1.2, 1.15, col));
    k.glass.push(box(W - .2, .5, .04, 0, 1.6, .45, 0)); k.trim.push(box(W - .1, .06, .06, 0, 1.87, .45, 0x222222), box(.06, 1.0, .06, W / 2 - .06, 1.6, -1.1, 0x222222), box(.06, 1.0, .06, -W / 2 + .06, 1.6, -1.1, 0x222222), box(W - .1, .06, .06, 0, 2.1, -1.1, 0x222222),
      box(W + .06, .2, .2, 0, .5, 1.88, 0x1a1a1a), box(W + .06, .2, .16, 0, .5, -1.88, 0x1a1a1a), box(W - .2, .5, 1.6, 0, 1.6, -.45, 0xb8a27a), cyl(.34, .34, .2, 0, 1.05, -1.98, 0x171717, Math.PI / 2, 0, 0, 14));
    for (const s of [1, -1]) { k.head.push(cyl(.11, .11, .05, s * .5, 1.05, 1.86, 0, Math.PI / 2)); k.tail.push(box(.12, .12, .04, s * (W / 2 - .12), .8, -1.86, 0)); addWheel(k, s * (W / 2 - .05), .36, 1.2, .36, .24); addWheel(k, s * (W / 2 - .05), .36, -1.15, .36, .24); }
    g = assemble(k); g.add(blob(W + .5, 4.1)); }
  else if (t === 'fishvan') { const W = 1.5, cab = 0xf2f2ee; addP(k, cab, rbox(W, 1.2, 1.15, 0, 1.08, 1.35, cab, .1)); k.glass.push(box(W - .2, .5, .04, 0, 1.35, 1.93, 0)); k.trim.push(box(W + .04, .22, .14, 0, .5, 1.95, 0x1a1a1a), box(W, .12, 3.0, 0, .56, -.2, 0x1a1a1a));
    addP(k, 0xe9eef0, rbox(W + .04, 1.35, 2.3, 0, 1.36, -.55, 0xe9eef0, .05)); k.trim.push(box(W + .06, .18, 2.32, 0, 1.2, -.55, 0x1f7fb5), box(W + .06, .06, 2.32, 0, 1.5, -.55, 0x1f7fb5), box(.4, .02, .5, 0, .55, -1.8, 0x3a6f8f));
    for (const s of [1, -1]) { k.head.push(rbox(.2, .13, .05, s * (W / 2 - .2), .82, 1.95, 0, .03)); k.tail.push(rbox(.14, .12, .05, s * (W / 2 - .12), .75, -1.7, 0, .03)); addWheel(k, s * (W / 2 - .12), .3, 1.25, .3, .18); addWheel(k, s * (W / 2 - .12), .3, -.95, .3, .18); }
    g = assemble(k); g.add(blob(W + .5, 4.2)); }
  else if (t === 'decker') { const W = 2.5, R = 0xc62828, Y = 0xf2c200; addP(k, R, rbox(W, 2.3, 10.2, 0, 1.55, 0, R, .14)); k.glass.push(box(W + .02, .8, 8.6, 0, 1.75, -.2, 0), box(W - .3, 1.0, .04, 0, 1.7, 5.11, 0));
    addP(k, R, box(W, .9, 10.0, 0, 3.15, -.05, R)); k.trim.push(box(W + .03, .14, 10.1, 0, 2.72, 0, Y), box(W + .03, .1, 10.0, 0, 3.62, -.05, 0xe0e0e0), box(W + .04, .24, .2, 0, .5, 5.12, 0x1a1a1a), box(W + .04, .24, .2, 0, .5, -5.12, 0x1a1a1a));
    for (let z = -4.6; z <= 4.6; z += 1.15) for (const s of [1, -1]) k.chrome.push(box(.04, .7, .04, s * (W / 2 - .03), 3.95, z, 0)); for (const s of [1, -1]) k.chrome.push(box(.05, .05, 9.6, s * (W / 2 - .03), 4.3, 0, 0)); k.chrome.push(box(W, .05, .05, 0, 4.3, 4.8, 0), box(W, .05, .05, 0, 4.3, -4.8, 0));
    for (let z = -3.8; z <= 3.6; z += 1.0) k.trim.push(box(W - .5, .5, .4, 0, 3.85, z, 0x2f4f7f)); // the seats up top, open to the sky
    for (const s of [1, -1]) { k.head.push(rbox(.34, .2, .06, s * (W / 2 - .35), .95, 5.13, 0, .04)); k.tail.push(rbox(.24, .3, .06, s * (W / 2 - .2), 1.0, -5.13, 0, .04)); addWheel(k, s * (W / 2 - .2), .52, 3.5, .52, .32); addWheel(k, s * (W / 2 - .2), .52, -3.1, .52, .32, true); }
    g = assemble(k); g.add(blob(W + .6, 10.6)); for (const s of [1, -1]) sidePlate(g, 'CITY TOUR', 3.2, .5, s * (W / 2 + .02), 2.35, -.2, '#f2c200', '#8e0000', s < 0); }
  else if (t === 'shuttle') { const W = 1.9, col = 0xf4f4f2; addP(k, col, rbox(W, 2.1, 5.8, 0, 1.4, 0, col, .16)); k.glass.push(box(W + .02, .62, 4.2, 0, 1.85, -.4, 0), box(W - .25, .8, .04, 0, 1.75, 2.91, 0));
    k.trim.push(box(W + .03, .16, 5.82, 0, 1.2, 0, pick([0x1f7fb5, 0x2e7d32, 0x6a1b9a, 0xe65100])), box(W + .04, .22, .18, 0, .5, 2.92, 0x1a1a1a), box(W + .04, .22, .18, 0, .5, -2.92, 0x1a1a1a));
    for (const s of [1, -1]) { k.head.push(rbox(.3, .16, .05, s * (W / 2 - .3), .85, 2.93, 0, .04)); k.tail.push(rbox(.16, .3, .05, s * (W / 2 - .12), 1.0, -2.93, 0, .04)); addWheel(k, s * (W / 2 - .12), .36, 1.9, .36, .24); addWheel(k, s * (W / 2 - .12), .36, -1.8, .36, .24); }
    g = assemble(k); g.add(blob(W + .5, 6.2)); }
  else if (t === 'amby') { const W = 1.66, col = pick([0xf4f1e8, 0xf4f1e8, 0x141414, 0x6e7f5a]); addP(k, col, rbox(W, .68, 4.3, 0, .68, 0, col, .22)); addP(k, col, rbox(W - .14, .56, 2.2, 0, 1.22, -.25, col, .2)); addP(k, col, rbox(W - .3, .2, 1.1, 0, 1.0, 1.55, col, .12));
    k.glass.push(box(W - .12, .38, 2.1, 0, 1.24, -.25, 0)); k.chrome.push(rbox(W + .06, .16, .16, 0, .5, 2.15, 0, .05), rbox(W + .06, .16, .16, 0, .5, -2.15, 0, .05), box(.6, .3, .04, 0, .78, 2.16, 0));
    for (const s of [1, -1]) { k.head.push(cyl(.13, .13, .05, s * .55, .82, 2.15, 0, Math.PI / 2, 0, 0, 12)); k.tail.push(box(.14, .22, .04, s * (W / 2 - .14), .8, -2.16, 0)); addWheel(k, s * (W / 2 - .08), .33, 1.35, .33, .2); addWheel(k, s * (W / 2 - .08), .33, -1.3, .33, .2); }
    g = assemble(k); g.add(blob(W + .5, 4.7)); }
  else if (t === 'cart') { const Wd = 0x8a5a2a; k.trim.push(box(1.5, .1, 2.6, 0, 1.0, -.8, Wd), box(1.5, .4, .06, 0, 1.2, .5, Wd), box(1.5, .4, .06, 0, 1.2, -2.1, Wd), box(.08, .08, 2.4, .2, .95, 1.6, Wd), box(.08, .08, 2.4, -.2, .95, 1.6, Wd), box(1.7, .06, .08, 0, 1.1, 2.6, Wd),
      part(new THREE.CylinderGeometry(.9, .9, 2.4, 10, 1, true, -Math.PI / 2, Math.PI), 0, 1.25, -.8, 0x7a6a45, Math.PI / 2, 0, 0)); // the curved thatch hood
    for (const x of [-.55, .55]) k.trim.push(part(new THREE.SphereGeometry(.5, 8, 6).scale(.75, .8, 1.5), x, 1.15, 3.6, 0xf0ece2), part(new THREE.SphereGeometry(.24, 6, 5), x, 1.35, 4.5, 0xe8e2d6), cyl(.03, .02, .35, x + .12, 1.65, 4.45, 0x5a4a3a, 0, 0, -.5), cyl(.03, .02, .35, x - .12, 1.65, 4.45, 0x5a4a3a, 0, 0, .5),
      ...[[.2, 3.2], [-.2, 3.2], [.2, 4.0], [-.2, 4.0]].map(([dx, z]) => cyl(.08, .07, .85, x + dx, .42, z, 0xe8e2d6)));
    for (const s of [1, -1]) addWheel(k, s * .85, .75, -.6, .75, .12); g = assemble(k); g.add(blob(2.0, 5.8)); }
  else if (t === 'trailer') { const W = 2.45, cab = pick([0x1f4fa0, 0xc8102e, 0xf2f2ee]); lorryCab(k, W, cab, 4.6); k.trim.push(box(1.1, .26, 8.6, 0, .78, -.4, 0x1a1a1a), box(W, .2, 6.2, 0, 1.08, -1.6, 0x333333));
    const cc = pick([0x1f7fb5, 0xb3121b, 0x2e7d32, 0xe65100, 0x5d4037]); addP(k, cc, box(W, 2.45, 6.1, 0, 2.42, -1.6, cc)); for (let z = -4.5; z <= 1.3; z += .3) k.trim.push(box(W + .02, 2.3, .04, 0, 2.42, z, 0x000000));
    for (const s of [1, -1]) { k.tail.push(rbox(.22, .16, .05, s * .95, .9, -4.72, 0, .03)); addWheel(k, s * (W / 2 - .2), .5, 3.5, .5, .32); for (const z of [-2.8, -3.9]) addWheel(k, s * (W / 2 - .2), .5, z, .5, .32, true); }
    g = assemble(k); g.add(blob(W + .6, 9.8)); }
  rareTpl[t] = g; return cloneVeh(g); }
function makeEleLorry() { const g = makeHeavy('lorry', 3), e = new THREE.Mesh(festEleGeo(), lifeMatV); e.scale.setScalar(.82); e.position.set(0, 1.12, -1.0); e.castShadow = true; g.userData.body.add(e); return g; }
const RARE = { jeep: [3.9, .82, 11], fishvan: [3.95, .78, 12.5], decker: [10.4, 1.25, 8.5], shuttle: [5.8, .95, 11.5], amby: [4.3, .85, 10], elelorry: [7.7, 1.2, 7.5], cart: [5.6, .8, 2.0], trailer: [9.4, 1.25, 8] };
function rareTypes() { // which of them this area has
  const names = [REGION.name, ...(D.places || []).map(p => p[0]), ...(D.labels || []).map(l => l[0])].join(' | ').toLowerCase(), out = [], city = REGIONS.findIndex(r => r.id === REGION.id) < 75;
  if (TERR && !TERR.lowland) out.push('jeep', 'jeep', 'jeep', 'jeep');
  if ((D.sea || []).length) out.push('fishvan', 'fishvan');
  if (/east fort|thampanoor|palayam|museum|kowdiar|vellayambalam|kovalam|shanghumugham|statue|secretariat/.test(names)) out.push('decker');
  if (/technopark|kazhakkoottam|kaniyapuram|technocity|infosys/.test(names)) out.push('shuttle', 'shuttle', 'shuttle');
  if (city) out.push('amby'); if (/thampanoor|east fort|chalai|pettah/.test(names)) out.push('amby');
  if (D.buildings.filter(b => b[1] === 1).length >= 4) out.push('elelorry');
  if (!city || /neyyattinkara|balaramapuram|vizhinjam|kattakada|vellarada/.test(names)) out.push('cart');
  if (/vizhinjam|port/.test(names)) out.push('trailer', 'trailer');
  return out; }


// ---------- the coast: a beach and breaking surf along every mapped shore, and the open sea on past the edge of the map ----------
const waveT = { value: 0 };
function buildCoast() {
  if (!(D.sea || []).length) return;
  const [bx0, bz0, bx1, bz1] = D.box || bounds, onB = q => Math.abs(q[0] - bx0) < 2 ? 0 : Math.abs(q[1] - bz0) < 2 ? 1 : Math.abs(q[0] - bx1) < 2 ? 2 : Math.abs(q[1] - bz1) < 2 ? 3 : -1;
  const chains = [], ext = { p: [], quad(a, b, c, d) { this.p.push(...a, ...b, ...c, ...a, ...c, ...d); } }, seaC = C(0x2a6d95), FAR = 30000, OUT = [[-1, 0], [0, -1], [1, 0], [0, 1]];
  for (const f of D.sea) { const p = V(f); if (p.length < 3) continue; const n = p.length; let ch = null;
    for (let i = 0; i < n; i++) { const a = p[i], b = p[(i + 1) % n], sa = onB(a), sb = onB(b);
      if (sa >= 0 && sa === sb) { // along the edge of the map: the sea carries on out beyond it
        const [ox, oz] = OUT[sa]; ext.quad([a[0], .045, a[1]], [b[0], .045, b[1]], [b[0] + ox * FAR, .045, b[1] + oz * FAR], [a[0] + ox * FAR, .045, a[1] + oz * FAR]);
        if (ch) { chains.push(ch); ch = null; } continue; }
      if (!ch) ch = { p, pts: [a] }; ch.pts.push(b); }
    if (ch) chains.push(ch);
    for (const [cx, cz, sx, sz] of [[bx0, bz0, -1, -1], [bx1, bz0, 1, -1], [bx1, bz1, 1, 1], [bx0, bz1, -1, 1]]) if (p.some(q => Math.abs(q[0] - cx) < 2 && Math.abs(q[1] - cz) < 2)) // a corner of the map in the sea
      ext.quad([cx, .045, cz], [cx + sx * FAR, .045, cz], [cx + sx * FAR, .045, cz + sz * FAR], [cx, .045, cz + sz * FAR]); }
  if (ext.p.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(ext.p, 3)); g.computeVertexNormals(); for (let i = 1; i < ext.p.length; i += 3) g.attributes.normal.array[i] = 1, g.attributes.normal.array[i - 1] = g.attributes.normal.array[i + 1] = 0;
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: seaC, side: THREE.DoubleSide })); m.receiveShadow = true; m.frustumCulled = false; root.add(m); }
  // the shore itself: on the city's flat ground a strip of sand out over the sea's edge (the mapped line is the high-water mark), then the surf
  const sand = new GB(), sC = C(0xe6d3a0), wC = C(0xb9a57a), SW = TERR ? 0 : 20, pos = [], sd = [], idx = [];
  for (const ch of chains) { const q = ch.pts; if (q.length < 2) continue;
    let L = 0; for (let i = 1; i < q.length; i++) L += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]); if (L < 30) continue;
    const mx = (q[0][0] + q[1][0]) / 2, mz = (q[0][1] + q[1][1]) / 2, l0 = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) || 1, nx0 = -(q[1][1] - q[0][1]) / l0, nz0 = (q[1][0] - q[0][0]) / l0;
    const sg = pip(mx + nx0 * 3, mz + nz0 * 3, ch.p) ? 1 : -1; // which side is the sea
    const N = q.map((_, i) => { const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l * sg, (b[0] - a[0]) / l * sg]; });
    const off = (i, o) => [q[i][0] + N[i][0] * o, q[i][1] + N[i][1] * o];
    let u = 0; const base = pos.length / 3, rows = [0, 6, 16, 34, 60];
    for (let i = 0; i < q.length; i++) { if (i) u += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
      if (SW && i) { const A0 = off(i - 1, 0), B0 = off(i, 0), A1 = off(i - 1, SW - 5), B1 = off(i, SW - 5), A2 = off(i - 1, SW), B2 = off(i, SW);
        sand.quad([A0[0], .05, A0[1]], [B0[0], .05, B0[1]], [B1[0], .05, B1[1]], [A1[0], .05, A1[1]], sC, 0, 0, 0, 0, true);
        sand.quad([A1[0], .05, A1[1]], [B1[0], .05, B1[1]], [B2[0], .05, B2[1]], [A2[0], .05, A2[1]], wC, 0, 0, 0, 0, true); } // wet sand where the waves run up
      for (const r of rows) { const [x, z] = off(i, SW - 4 + r); pos.push(x, .12, z); sd.push(u, r); } }
    for (let i = 0; i + 1 < q.length; i++) for (let r = 0; r + 1 < rows.length; r++) { const a = base + i * rows.length + r, b = a + rows.length; idx.push(a, b, a + 1, a + 1, b, b + 1); } }
  if (sand.p.length) { const m = new THREE.Mesh(sand.geo(), vcDS); m.receiveShadow = true; root.add(m); }
  if (!idx.length) return;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('sd', new THREE.Float32BufferAttribute(sd, 2)); g.setIndex(idx);
  const mt = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  mt.onBeforeCompile = sh => { sh.uniforms.uT = waveT;
    sh.vertexShader = 'attribute vec2 sd; varying vec2 vSd;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSd = sd;');
    sh.fragmentShader = 'uniform float uT; varying vec2 vSd;\n' + sh.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', `vec4 diffuseColor = vec4( diffuse, opacity );
      float v = vSd.y, u = vSd.x, wob = sin(u * .045 + uT * .3) * 2.5 + sin(u * .13 - uT * .5) * 1.2;
      float ph = (v + wob) / 13. + uT * .16, bnd = fract(ph), crest = smoothstep(.0, .035, bnd) * (1. - smoothstep(.035, .16, bnd)) * smoothstep(-.4, .7, sin(u * .06 + floor(ph) * 1.7) + .6 * sin(u * .19 - floor(ph) * 2.3));
      float sw = 4. + 3.5 * (.5 + .5 * sin(uT * .9 + u * .02)), swash = 1. - smoothstep(sw - 2.5, sw, v);
      float a = crest * .55 * (1. - smoothstep(14., 52., v)) * smoothstep(1., 5., v) + swash * .7 * smoothstep(0., 1.5, v);
      diffuseColor.a = clamp(a, 0., .9); diffuseColor.rgb = mix(vec3(.62, .8, .86), vec3(1.), clamp(a * 1.4, 0., 1.));`); };
  const m = new THREE.Mesh(g, mt); m.renderOrder = 2; root.add(m);
}

// ---------- taxi / auto service: an optional side job, on and off at any time (J). Requests come in while you drive about;
// accept one (Y) or let it go (X), pick the passenger up where they wait, take them where they are going, and the fare is yours ----------
const rp = a => a[Math.floor(Math.random() * a.length)]; // not the seeded pick: requests should differ every drive
const TAXI_FARE = { auto: { base: 30, km: 15, min: 40 }, car: { base: 50, km: 20, min: 70 } };
const taxi = { on: false, job: null, offer: null, t: 10, earned: 0, trips: 0, msg: '', msgT: 0, uiT: 0 };
const taxiKind = () => VP.k === 'auto' ? 'auto' : VP.k === 'taxi' ? 'car' : null; // only the working vehicles: the autorickshaw and the taxi car, never your own car
const taxiFare = (kind, m) => { const f = TAXI_FARE[kind]; return Math.round(Math.max(f.min, f.base + m / 1000 * f.km)); };
const HUB = /station|stand|hospital|medical|college|university|market|junction|temple|church|mosque|mall|beach|office|secretariat|school|park|stadium|airport|technopark|museum|zoo|fort|palace|lake|cinema|hotel|bank|court/i;
let taxiFig = null; // the passenger: waiting, walking to the vehicle, riding, walking away
function taxiPerson() {
  const CK = crowdKit ||= makeCrowdKit(), g = new THREE.Group(), woman = Math.random() < .45;
  const W = 0xffffff, cm = new THREE.MeshLambertMaterial({ vertexColors: true, color: rp(woman ? SAREE : SHIRT) }), sm = new THREE.MeshLambertMaterial({ vertexColors: true, color: rp(SKIN) });
  g.add(new THREE.Mesh(taxiPerson.body ||= mergeGeometries([cyl(.17, .14, .62, 0, 1.12, 0, W, 0, 0, 0, 6), cyl(.15, .2, .8, 0, .42, 0, W, 0, 0, 0, 6), cyl(.045, .04, .55, -.21, 1.05, 0, W, 0, 0, -.12, 4)]), cm)); // one arm stays down
  g.add(new THREE.Mesh(CK.head, sm));
  const arm = new THREE.Group(); arm.position.set(.2, 1.36, 0); g.add(arm); // the other arm, from the shoulder: it waves you down
  arm.add(new THREE.Mesh(taxiPerson.arm ||= cyl(.045, .04, .55, 0, .27, 0, W, 0, 0, 0, 4), cm), new THREE.Mesh(taxiPerson.hand ||= part(new THREE.SphereGeometry(.05, 6, 4), 0, .57, 0, W), sm));
  arm.rotation.z = Math.PI - .12; g.userData.arm = arm;
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return g; }
function taxiFigAt(x, z, h) { if (!taxiFig) { taxiFig = { g: taxiPerson(), mode: 'wait', t: 0 }; } const f = taxiFig; if (f.g.parent !== root) { f.g.removeFromParent(); root.add(f.g); }
  f.x = x; f.z = z; f.h = h; f.g.scale.set(1, 1, 1); f.g.position.set(x, elevAt(x, z), z); f.g.rotation.set(0, h, 0); return f; }
function taxiFigRemove() { if (taxiFig) { taxiFig.g.removeFromParent(); taxiFig = null; } }
function taxiSeat() { const f = taxiFig; if (!f) return; f.g.removeFromParent(); f.mode = 'ride'; if (f.g.userData.arm) f.g.userData.arm.rotation.set(0, 0, Math.PI - .12);
  if (VP.k === 'auto') { busG.add(f.g); f.g.position.set(0, .3, -.5); f.g.rotation.set(0, 0, 0); f.g.scale.set(.95, .66, .95); } } // on the auto's back bench; in a car they are out of sight inside
function taxiSide(d) { const rx = Math.cos(bus.h), rz = -Math.sin(bus.h); return [bus.x - rx * d, bus.z - rz * d]; } // the kerb side (traffic keeps left)
function taxiSay(s, t = 5) { taxi.msg = s; taxi.msgT = t; taxiUI(); }
function taxiUI() {
  const el = $('taxi'); if (!el) return; const j = taxi.job, o = taxi.offer;
  el.hidden = !taxi.on; if (!taxi.on) return; $('txBtns').hidden = !o;
  let h = '';
  if (o) h = `<b>${o.kind === 'auto' ? 'Auto' : 'Taxi'} request</b><div>Waiting ${/^near |^the /.test(o.pname) ? o.pname.replace(/^the /, 'at the ') : 'at ' + o.pname}</div><div>To ${o.dname}</div><div>About ${fmtDist(o.est)} · ₹${o.fare}</div>`;
  else if (j && j.stage !== 'ride') h = `<b>Pick up</b><div>${j.pname}</div><div>${fmtDist(Math.hypot(j.px - bus.x, j.pz - bus.z))} away · stop beside them</div>`;
  else if (j) { const done = Math.max(0, (bus.odo || 0) - j.odo0); h = `<b>To ${j.dname}</b><div>Ride ${fmtDist(done)} · ₹${j.fare}</div><div>${fmtDist(Math.hypot(j.dx - bus.x, j.dz - bus.z))} to go</div>`; }
  else if (taxi.msgT > 0) h = taxi.msg; else if (!taxiKind()) h = 'Taxi service on · take the auto or the taxi for requests'; else h = 'Waiting for a request…';
  if (!o) h += `<small>Taxi earnings ₹${taxi.earned} · ${taxi.trips} trip${taxi.trips === 1 ? '' : 's'}</small>`;
  $('txBody').innerHTML = h; }
function setTaxi(on) {
  taxi.on = on; if (!on) { if (taxi.job) taxiCancel(''); taxi.offer = null; }
  if (on && !taxiKind() && !taxi.job) setVehicle('taxi'); // the service is for the working vehicles: turning it on in the bus or your own car takes the taxi
  taxi.t = 3 + Math.random() * 5; const b = $('bTaxi'); if (b) { b.textContent = 'Taxi service: ' + (on ? 'on' : 'off'); b.classList.toggle('on', on); }
  taxi.msgT = 0; if (on) taxiSay('Taxi service on · waiting for a request', 4); taxiUI(); }
const STANDRX = /bus (stand|station|terminal|depot|stop)|ksrtc|railway station|rly station/i;
function taxiOffer() { // most requests come from people getting off a bus or a train (bus stops, bus stands, stations); the rest from anywhere nearby
  const kind = taxiKind(); if (!kind) return false; const [a, b, c, d] = bounds, M = 80, rMax = kind === 'auto' ? 1200 : 1700;
  const ok = (x, z) => { const r = Math.hypot(x - bus.x, z - bus.z); return x > a + M && x < c - M && z > b + M && z < d - M && r > 180 && r < rMax; };
  const placeNear = (x, z) => { let bp = null, bd = 400; for (const q of navIdx) { if (q.far || q.k === 'Road') continue; const dd = Math.hypot(q.x - x, q.z - z); if (dd < bd) { bd = dd; bp = q; } } return bp; };
  const stands = [], seen = [];
  for (const st of D.stops || []) { const [nm, x, z] = st; if (!ok(x, z) || seen.some(q => Math.hypot(q[0] - x, q[1] - z) < 60)) continue; seen.push([x, z]); // the real bus stops (one shelter each side of the road)
    let en = String(nm || '').split(';')[0].trim(); if (!en || /^unknown$/i.test(en)) { const pn = placeNear(x, z); en = pn ? pn.en : ''; }
    stands.push({ en, x, z, label: en ? (/stop|stand|junction|jn\b/i.test(en) ? en : en + ' bus stop') : 'the bus stop', r: 30 }); }
  for (const q of navIdx) if (!q.far && STANDRX.test(q.en) && !/temple|kshetr|church|mosque|masjid|shop|hotel|restaurant|road|street|lane|\brd\b|nagar/i.test(q.en) && ok(q.x, q.z)) for (let k = 0; k < 3; k++) stands.push({ en: q.en, x: q.x, z: q.z, label: q.en, r: 140 }); // bus stands and stations: the busiest of all
  const near = navIdx.filter(q => !q.far && q.k !== 'Road' && ok(q.x, q.z)).map(q => ({ en: q.en, x: q.x, z: q.z, label: 'near ' + q.en, r: 140 }));
  if (!stands.length && !near.length) return false;
  for (let tries = 0; tries < 12; tries++) { const q = rp(stands.length && (!near.length || Math.random() < .7) ? stands : near);
    const s = roadSegsNear(q.x, q.z, q.r, 6).find(s => { const r = roadsP[s.ri]; return r.cls < 3 && !r.br; }); if (!s) continue;
    const r = roadsP[s.ri], off = Math.max(r.w, 6) / 2 + 1.2, sd = (q.x - s.px) * s.tz - (q.z - s.pz) * s.tx >= 0 ? 1 : -1; // on the kerb on the side the stop or place is
    const px = s.px + s.tz * off * sd, pz = s.pz - s.tx * off * sd;
    const pool = (CITY ? CITY.places.map(p => ({ en: p[0], x: p[2], z: p[3] })) : navIdx).filter(p => { if (!p.en || p.en.length < 4 || /^(sree |sri |the )?(temple|church|mosque|masjid|school|hospital|junction|shop|office|bus stop|park|market)s?$/i.test(p.en)) return false; const dd = Math.hypot(p.x - px, p.z - pz); return p.en !== q.en && dd > (kind === 'auto' ? 900 : 1500) && dd < (kind === 'auto' ? 7000 : 13000); });
    if (!pool.length) continue; const hubs = pool.filter(p => HUB.test(p.en)), D2 = rp(hubs.length && Math.random() < .75 ? hubs : pool);
    const est = Math.hypot(D2.x - px, D2.z - pz) * 1.3; // the ride itself: the road is about a third longer than the straight line
    taxi.offer = { kind, px, pz, ph: Math.atan2(-s.tz * sd, s.tx * sd), pname: q.label, dx: D2.x, dz: D2.z, dname: D2.en, est, fare: taxiFare(kind, est), ttl: 22 };
    taxiChime(); taxiUI(); return true; }
  return false; }
function taxiChime() { if (!ac || muted) return; const t = ac.currentTime; for (const [f, d] of [[880, 0], [1320, .14]]) { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(.06, t + d + .02); g.gain.exponentialRampToValueAtTime(.001, t + d + .3); o.connect(g).connect(ac.destination); o.start(t + d); o.stop(t + d + .32); } }
function taxiAccept() { const o = taxi.offer; if (!o) return; taxi.offer = null;
  taxi.job = { kind: o.kind, veh: VP.k, stage: 'pick', px: o.px, pz: o.pz, ph: o.ph, pname: o.pname, dx: o.dx, dz: o.dz, dname: o.dname, est: o.est, fare: o.fare, odo0: 0 };
  navTo(o.px, o.pz, 'Passenger ' + o.pname); taxiFigAt(o.px, o.pz, o.ph).mode = 'wait'; taxiUI(); }
function taxiReject() { if (!taxi.offer) return; taxi.offer = null; taxi.t = 8 + Math.random() * 14; taxiUI(); }
function taxiCancel(why) { // the booking is dropped: no route, and a passenger already aboard gets out here
  const j = taxi.job; if (!j) return; taxi.job = null; if (nav) clearNav();
  if (taxiFig) { if (taxiFig.mode === 'ride') { const [x, z] = taxiSide(2.2); taxiFigAt(x, z, bus.h + Math.PI / 2); } taxiFig.mode = 'leave'; taxiFig.t = 0; }
  taxi.t = 20 + Math.random() * 20; if (why) taxiSay(why, 4); else taxiUI(); }
function updateTaxi(dt) {
  if (taxi.msgT > 0 && (taxi.msgT -= dt) <= 0) taxiUI();
  const f = taxiFig; if (f && f.g.parent === root) { // the passenger on foot
    if (f.mode === 'wait') { f.t += dt; const dd = Math.hypot(bus.x - f.x, bus.z - f.z), arm = f.g.userData.arm; f.g.rotation.y = Math.atan2(bus.x - f.x, bus.z - f.z); f.g.position.y = elevAt(f.x, f.z);
      if (arm) { const want = dd < 120 ? 1 : 0; f.wv = (f.wv || 0) + (want - (f.wv || 0)) * Math.min(1, dt * 4); arm.rotation.z = (Math.PI - .12) * (1 - f.wv) + (-.35 + Math.sin(f.t * 9) * .32) * f.wv; arm.rotation.x = -.15 * f.wv; } } // sees you coming: arm up, waving
    else if (f.mode === 'walk' || f.mode === 'leave') { f.t += dt; const [tx, tz] = f.mode === 'walk' ? taxiSide(1.2) : [f.x + Math.sin(f.h) * 3, f.z + Math.cos(f.h) * 3], dx = tx - f.x, dz = tz - f.z, L = Math.hypot(dx, dz);
      if (f.mode === 'walk' && (L < .5 || f.t > 6)) { taxiSeat(); startRide(); }
      else if (f.mode === 'leave' && f.t > 5) taxiFigRemove();
      else if (L > .05) { const sp = Math.min(L, 1.3 * dt); f.x += dx / L * sp; f.z += dz / L * sp; if (f.mode === 'walk') f.h = Math.atan2(dx, dz); f.g.position.set(f.x, elevAt(f.x, f.z) + Math.abs(Math.sin(f.t * 7)) * .03, f.z); f.g.rotation.y = f.h; } } }
  if (!taxi.on) return;
  const kind = taxiKind();
  if (taxi.offer) { if ((taxi.offer.ttl -= dt) < 0 || !kind || kind !== taxi.offer.kind) { taxi.offer = null; taxi.t = 8 + Math.random() * 12; taxiUI(); } }
  const j = taxi.job;
  if (!j && !taxi.offer) { if (kind && !bus.broken && (taxi.t -= dt) < 0) { if (!taxiOffer()) taxi.t = 8; } }
  if (j) {
    if (j.veh !== VP.k) { taxiCancel('Ride cancelled: you changed vehicle'); return; }
    const v = Math.abs(bus.v);
    if (j.stage === 'pick') { const d = Math.hypot(j.px - bus.x, j.pz - bus.z);
      if (!taxiFig && d < 700 && j.px > bounds[0] && j.px < bounds[2] && j.pz > bounds[1] && j.pz < bounds[3]) taxiFigAt(j.px, j.pz, j.ph).mode = 'wait'; // back in the passenger's area
      if (d < 16 && v < 1.2 && taxiFig && taxiFig.mode === 'wait') { j.stage = 'board'; taxiFig.mode = 'walk'; taxiFig.t = 0; const a = taxiFig.g.userData.arm; if (a) a.rotation.set(0, 0, Math.PI - .12); }
      if (!nav && d > 30) navTo(j.px, j.pz, 'Passenger ' + j.pname); }
    else if (j.stage === 'board') { if (v > 2.5 && taxiFig) { j.stage = 'pick'; taxiFigAt(taxiFig.x, taxiFig.z, taxiFig.h).mode = 'wait'; } } // drove off before they got in
    else if (j.stage === 'ride') { const d = Math.hypot(j.dx - bus.x, j.dz - bus.z);
      if (d < 45 && v < 1.5) taxiDrop();
      else if (!nav && d > 60) navTo(j.dx, j.dz, j.dname); } }
  if ((taxi.uiT -= dt) < 0) { taxi.uiT = .3; if (taxi.job || taxi.offer) taxiUI(); } }
function startRide() { const j = taxi.job; if (!j) return; j.stage = 'ride'; j.odo0 = bus.odo || 0;
  if (navTo(j.dx, j.dz, j.dname) && nav) { j.road = nav.len + (nav.extra || 0); j.fare = taxiFare(j.kind, j.road); } // the fare by the road distance, fixed when the meter starts
  taxiUI(); }
function taxiDrop() { const j = taxi.job; if (!j) return; taxi.job = null; if (nav) clearNav();
  const [x, z] = taxiSide(2.2); taxiFigAt(x, z, bus.h + Math.PI / 2).mode = 'leave'; taxiFig.t = 0;
  bus.fare += j.fare; taxi.earned += j.fare; taxi.trips++; const km = Math.max(j.road || 0, (bus.odo || 0) - j.odo0);
  taxiChime(); taxi.t = 6 + Math.random() * 12; taxiSay(`<b>Paid ₹${j.fare}</b><div>${j.dname} · ${fmtDist(km)}</div>`, 6); }
function taxiRestore(s) { // carried over an area change
  if (!s) return; taxi.earned = s.e || 0; taxi.trips = s.n || 0; setTaxi(!!s.on); taxi.msgT = 0;
  const j = s.j; if (!j || j.veh !== VP.k) { taxiUI(); return; } taxi.job = j;
  if (j.stage === 'ride') { taxiFig = { g: taxiPerson(), mode: 'ride', t: 0 }; if (VP.k === 'auto') { busG.add(taxiFig.g); taxiFig.g.position.set(0, .3, -.5); taxiFig.g.scale.set(.95, .66, .95); } j.odo0 = (bus.odo || 0) - (j.done || 0); }
  else j.stage = 'pick';
  taxiUI(); }
// your money, always on screen like a game's cash counter: it rolls up when you are paid, with the amount shown under it for a moment
const CASH = { shown: null, pop: 0 };
function cashHud(dt = .1) {
  if (CASH.shown === null) CASH.shown = bus.fare;
  const d = bus.fare - CASH.shown;
  if (d > 0 && CASH.pop <= 0 && !CASH.from) { CASH.from = CASH.shown; $('cashP').textContent = '+₹' + d.toLocaleString('en-IN'); $('cashP').classList.add('on'); CASH.pop = 3.5; }
  if (d !== 0) CASH.shown = d > 0 ? Math.min(bus.fare, CASH.shown + Math.max(1, d * Math.min(1, (dt || .1) * 3))) : bus.fare;
  if (CASH.pop > 0 && (CASH.pop -= dt || .1) <= 0) { $('cashP').classList.remove('on'); CASH.from = 0; }
  $('cashV').textContent = '₹' + Math.round(CASH.shown).toLocaleString('en-IN'); }
const taxiState = () => taxi.on || taxi.earned ? { on: taxi.on ? 1 : 0, e: taxi.earned, n: taxi.trips, j: taxi.job ? Object.assign({}, taxi.job, { done: Math.max(0, (bus.odo || 0) - taxi.job.odo0) }) : undefined } : undefined;
// ---------- traffic signals at the real MG Road junctions ----------
const OSM_SIG = [['Signal', 8.42939, 77.03518], ['Signal', 8.42905, 77.03549], ['Signal', 8.43167, 77.03112], ['Signal', 8.43204, 77.03090], ['Pallichal', 8.44128, 77.01861], ['Pallichal', 8.44165, 77.01833], ['Signal', 8.40606, 76.97687], ['Signal', 8.53378, 76.88239], ['Museum Junction', 8.50910, 76.95671], ['Ambalamukku Junction', 8.53156, 76.96161], ['Pattom', 8.51865, 76.94230], ['Peroorkada Junction', 8.53698, 76.96651], ['Charachira', 8.51380, 76.94622], ['Bakery Junction', 8.50559, 76.95159], ['PMG', 8.50873, 76.95226], ['PMG', 8.50947, 76.94903], ['PMG', 8.50833, 76.95002], ['Vellayambalam', 8.51136, 76.96230], ['Signal', 8.50859, 76.95317], ['Thekkumood', 8.50938, 76.94108], ['Paruthippara', 8.53482, 76.94243], ['Peroorkada Junction', 8.53760, 76.96662], ['Kowdiar Junction', 8.52220, 76.96065], ['Vellayambalam', 8.51032, 76.96070], ['Ulloor', 8.53010, 76.92892], ['Palayam', 8.50404, 76.95105], ['Chenthitta Signal', 8.48456, 76.95499], ['Vazhuthacaud Jn.', 8.50096, 76.95891], ['Pazhavangadi', 8.48464, 76.94767], ['Panavila', 8.49738, 76.95522], ['South Fort', 8.47910, 76.94749], ['Jagathy', 8.49430, 76.96449], ['Chakkai Junction', 8.49191, 76.92277], ['Pulimoodu', 8.49492, 76.94796], ['Signal', 8.49858, 76.94858], ['Palayam', 8.50219, 76.94993], ['Kaithamukku', 8.48993, 76.94128], ['Signal', 8.49968, 76.94448], ['Kaithamukku', 8.48948, 76.94132], ['Eachankkal Junction', 8.48007, 76.93455], ['Kaithamukku', 8.48959, 76.94088], ['Kairali Nagar', 8.47975, 76.93405], ['Signal', 8.44948, 76.94841], ['Statue Junction', 8.49766, 76.94845], ['Thiruvananthapuram', 8.48814, 76.94761], ['Vazhuthacaud', 8.50198, 76.95953], ['Kaimanam', 8.47327, 76.97746], ['Karamana', 8.48199, 76.96633], ['Signal', 8.49941, 76.94400], ['Pravachambalam', 8.44845, 77.01230], ['Signal', 8.45432, 77.00315], ['vellayani jn', 8.45748, 77.00004], ['vellayani jn', 8.45784, 76.99940], ['Pappanamcode', 8.46974, 76.98179]]; // traffic signals mapped in OpenStreetMap (© OpenStreetMap contributors), one entry per junction
const SIGJ = [['East Fort', 8.48317, 76.94748], ['Overbridge', 8.48941, 76.94738], ['Ayurveda College', 8.49096, 76.94711], ['Pulimoodu', 8.49492, 76.94805], ['Statue', 8.49766, 76.94845], ['Spencer Junction', 8.50053, 76.94933], ['Palayam', 8.50398, 76.95108]];
const signals = [], sigOfJ = new Map();
const CYC = 36; // MG Road green 15 s, amber 3, all-red 1.5, cross street green 12, amber 3, all-red 1.5
// late at night (11 PM to 5 AM) the junctions go to flashing: amber on the main road, red on the side roads
let nightFlash = false;
function sigState(sig, g) { if (nightFlash) return g === 0 ? 'fa' : 'fr'; const t = sig.t % CYC; if (g === 0) return t < 15 ? 'g' : t < 18 ? 'a' : 'r'; return t >= 19.5 && t < 31.5 ? 'g' : t >= 31.5 && t < 34.5 ? 'a' : 'r'; }
// arrow lamps (left / straight / right), the countdown display and the signal pole with its mast arm and camera
const ARROWS = [0, 1, 2].map(k => canvasTex(64, 64, (x) => { x.fillStyle = '#050505'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#ffffff'; x.save(); x.translate(32, 32); x.rotate([-Math.PI / 2, 0, Math.PI / 2][k]);
  x.beginPath(); x.moveTo(0, -24); x.lineTo(17, -4); x.lineTo(7, -4); x.lineTo(7, 22); x.lineTo(-7, 22); x.lineTo(-7, -4); x.lineTo(-17, -4); x.closePath(); x.fill(); x.restore(); }));
const arrowDisc = new THREE.CircleGeometry(.15, 16), cdPlane = new THREE.PlaneGeometry(.46, .3);
function sigPoleGeo(arm) {
  const Y = 0xe2b21c, K = 0x161616, parts = [cyl(.11, .13, 6.7, 0, 3.35, 0, Y)];
  for (let y = .1; y < 1.4; y += .4) parts.push(cyl(.135, .135, .2, 0, y, 0, K)); // black and yellow bands at the foot
  parts.push(box(Math.abs(arm) + .2, .14, .14, arm / 2, 6.45, 0, Y), cyl(.03, .03, Math.hypot(arm * .6, 1), arm * .3, 6.05, 0, Y, 0, 0, -Math.atan2(arm * .6, 1))); // mast arm with a brace
  parts.push(box(.44, 1.2, .3, arm, 5.65, .05, K), box(.6, 1.36, .03, arm, 5.65, -.12, K), box(.04, .3, .04, arm, 6.35, 0, K)); // overhead head + backboard + hanger
  for (const y of [6.0, 5.65, 5.3]) parts.push(box(.34, .05, .2, arm, y + .17, .26, K));
  parts.push(box(.44, .82, .3, 0, 3.57, .1, K), box(.58, .96, .03, 0, 3.57, -.07, K)); for (const y of [3.75, 3.4]) parts.push(box(.34, .05, .2, 0, y + .17, .3, K)); // near-side head
  parts.push(box(1.16, .42, .26, 0, 2.95, .09, K), box(.56, .38, .2, 0, 4.42, .14, K)); // arrow row, countdown housing
  parts.push(box(.06, .3, .06, 0, 6.85, 0, 0x333333), box(.16, .14, .34, 0, 7.02, .08, 0xeeeeee), cyl(.05, .05, .06, 0, 7.02, .27, 0x111111, Math.PI / 2)); // AI traffic camera on top
  return mergeGeometries(parts);
}
function buildSignals() {
  const [LAT0, LON0] = D.origin, KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KZ = 110574;
  const jp = [], jl = [];
  links.forEach((l, i) => { for (const [j, end] of [[l.a, 0], [l.b, 1]]) { jp[j] = end ? l.p[l.p.length - 1] : l.p[0]; (jl[j] ||= []).push({ i, end }); } });
  const poleG = mergeGeometries([cyl(.09, .11, 4.2, 0, 2.1, 0, 0x3a3a3a), box(.42, 1.15, .32, 0, 3.6, .12, 0x161616), box(.5, 1.25, .04, 0, 3.6, -.06, 0x0c0c0c), box(.42, .04, .3, 0, 3.98, .3, 0x161616), box(.42, .04, .3, 0, 3.63, .3, 0x161616), box(.42, .04, .3, 0, 3.28, .3, 0x161616)].map(g => { g.deleteAttribute('uv'); return g; }));
  const lamp = new THREE.SphereGeometry(.12, 12, 8);
  const lines = new GB();
  const cand = [...SIGJ, ...OSM_SIG].map(([n, la, lo]) => [n, (lo - LON0) * KX, -(la - LAT0) * KZ]).filter(([, x, z]) => x > bounds[0] && x < bounds[2] && z > bounds[1] && z < bounds[3]);
  const labelNear = (x, z) => { let b = null, bd = 160; for (const l of D.labels || []) { const d = Math.hypot(l[1] - x, l[2] - z); if (d < bd) { bd = d; b = l[0]; } } return b || 'Junction'; };
  jp.forEach((q, j) => { if (!q || jl[j].length < 3) return; const wide = jl[j].filter(e => links[e.i].w >= 9.5).length; if (wide < 3) return;
    if (cand.some(c => Math.hypot(c[1] - q[0], c[2] - q[1]) < 260)) return; cand.push([labelNear(q[0], q[1]), q[0], q[1], true]); });
  for (const [name, x, z] of cand) {
    let best = -1, bd = 45;
    jp.forEach((q, j) => { if (!q || jl[j].length < 3) return; const d = Math.hypot(q[0] - x, q[1] - z); if (d < bd) { bd = d; best = j; } });
    if (best < 0 || sigOfJ.has(best)) continue;
    const pr = project(...jp[best]); const [, , tx, tz] = along(route, rcum, pr.s);
    const mk = (c) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: .05, roughness: .3 });
    const sig = { name, j: best, x: jp[best][0], z: jp[best][1], s: pr.s, onRoute: pr.d < 20, t: rnd() * CYC, groups: new Map(), mats: [0, 1].map(() => ({ r: mk(0xff2010), a: mk(0xffa000), g: mk(0x20ff60) })), prev: null };
    // a real junction of divided roads is several map nodes a few metres apart: treat them as one signal
    const cl = []; jp.forEach((q, j) => { if (q && jl[j].length >= 2 && !sigOfJ.has(j) && Math.hypot(q[0] - jp[best][0], q[1] - jp[best][1]) < 30) cl.push(j); });
    sig.internal = new Set(); const approaches = [];
    for (const j of cl) for (const e of jl[j]) { const l = links[e.i], other = e.end ? l.a : l.b; if (cl.includes(other)) { sig.internal.add(e.i); continue; } approaches.push(e); }
    for (const { i, end } of approaches) {
      const l = links[i], p = l.p, a = end ? p[p.length - 1] : p[0], b = end ? p[p.length - 2] : p[1];
      let dx = a[0] - b[0], dz = a[1] - b[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L; // travel direction into the junction
      const g = Math.abs(dx * tx + dz * tz) > .6 ? 0 : 1; sig.groups.set(i, g);
      if (end === 0 && l.ow) continue; // one-way street leaving the junction: no signal head
      // the pole stands on the kerb (pushed outward until it is clear of every carriageway), facing the oncoming traffic
      const back = Math.min(9, l.len * .8); let off = 0, px, pz, side = 1, found = false;
      search: for (const sd of [1, -1]) for (const bk of [back, back + 3, back + 6, Math.max(3, back - 3)]) for (let o = l.w / 2 + .6; o < l.w / 2 + 7; o += .4) { // left kerb first, else the median / right kerb
        const x = a[0] - dx * bk + dz * o * sd, z = a[1] - dz * bk - dx * o * sd; if (inBuilding(x, z)) break; if (!onRoad(x, z, .45, false)) { px = x; pz = z; off = o; side = sd; found = true; break search; } }
      if (!found || (sig.poles || []).some(q => Math.hypot(q[0] - px, q[1] - pz) < 3)) continue;
      const arm = clamp(off - laneBase(l) + (l.ow ? l.w / 4 : 0), 2.5, 6.5); // reach out over the middle of the incoming lanes
      const pole = new THREE.Group(); pole.position.set(px, .3, pz); pole.rotation.y = Math.atan2(-dx, -dz);
      const pm = new THREE.Mesh(sigPoleGeo(arm * side), vcMat); pm.castShadow = true; pole.add(pm);
      [['r', 6.0], ['a', 5.65], ['g', 5.3]].forEach(([k, y]) => { const m = new THREE.Mesh(lamp, sig.mats[g][k]); m.position.set(arm * side, y, .2); pole.add(m); }); // overhead head
      [['r', 3.75], ['a', 3.4]].forEach(([k, y]) => { const m = new THREE.Mesh(lamp, sig.mats[g][k]); m.position.set(0, y, .3); pole.add(m); }); // near-side head
      sig.arrows ||= [0, 1].map(() => ARROWS.map(t => new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0x30ff70, emissiveMap: t, map: t, emissiveIntensity: .05, roughness: .4 })));
      [-.36, 0, .36].forEach((x, k) => { const m = new THREE.Mesh(arrowDisc, sig.arrows[g][k]); m.position.set(x, 2.95, .25); pole.add(m); });
      sig.cd ||= [0, 1].map(() => { const cv = document.createElement('canvas'); cv.width = 64; cv.height = 40; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; return { cv, x: cv.getContext('2d'), tex, last: -1, mat: new THREE.MeshBasicMaterial({ map: tex }) }; });
      { const m = new THREE.Mesh(cdPlane, sig.cd[g].mat); m.position.set(0, 4.42, .26); pole.add(m); }
      root.add(pole); addObs(px, pz, .3); (sig.poles ||= []).push([Math.round(px), Math.round(pz), g]);
      // white stop line across the incoming lanes
      const sx = a[0] - dx * (back + .2), sz = a[1] - dz * (back + .2), hw = l.ow ? l.w / 2 : l.w / 2, y = .2;
      const nx = dz, nz = -dx; // left of incoming traffic
      const P = (u, v) => [sx + nx * u + dx * v, y, sz + nz * u + dz * v];
      lines.quad(P(0, 0), P(hw, 0), P(hw, .4), P(0, .4), C(0xf2efe6), 0, 0, 0, 0, true);
    }
    signals.push(sig); for (const j of cl) sigOfJ.set(j, sig);
  }
  root.add(new THREE.Mesh(lines.geo(), new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2 })));
}
function updateSignals(dt) {
  for (const sig of signals) {
    sig.t += dt;
    if (Math.abs(sig.x - bus.x) > 500 || Math.abs(sig.z - bus.z) > 500) continue;
    const blink = Math.floor(performance.now() / 550) % 2 === 0;
    for (const g of [0, 1]) { const st0 = sigState(sig, g), st = st0 === 'fa' ? (blink ? 'a' : '-') : st0 === 'fr' ? (blink ? 'r' : '-') : st0, m = sig.mats[g]; for (const k of ['r', 'a', 'g']) { m[k].emissiveIntensity = st === k ? 4 : .04; m[k].color.setHex(st === k ? 0x333333 : 0x111111); }
      if (sig.arrows) for (const am of sig.arrows[g]) am.emissiveIntensity = st === 'g' ? 3.5 : .04;
      if (sig.cd) { const t = sig.t % CYC, left = nightFlash ? 0 : g === 0 ? (t < 15 ? 15 - t : t < 18 ? 0 : CYC - t) : (t >= 19.5 && t < 31.5 ? 31.5 - t : t >= 31.5 && t < 34.5 ? 0 : (t < 19.5 ? 19.5 - t : CYC - t + 19.5)), n = Math.ceil(left), c = sig.cd[g];
        if (n !== c.last) { c.last = n; const x = c.x; x.fillStyle = '#050505'; x.fillRect(0, 0, 64, 40); if (n > 0) { x.fillStyle = st === 'g' ? '#3dff6e' : '#ff2a1a'; x.font = 'bold 32px monospace'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(n).padStart(2, '0'), 32, 22); } c.tex.needsUpdate = true; } } }
  }
}
// distance to the stop line ahead for a vehicle on a link, and whether it must stop there
function sigCaution(l, li, dir, s) { // flashing signals: slow down (amber) or creep through (red) instead of waiting
  if (!nightFlash) return 0; const sig = sigOfJ.get(dir > 0 ? l.b : l.a); if (!sig || sig.internal?.has(li)) return 0;
  const toLine = l.len - s - Math.min(9, l.len * .8) + 1.5; if (toLine < -3 || toLine > 30) return 0;
  return (sig.groups.get(li) ?? 1) === 0 ? 5 : 2.2;
}
function sigAhead(l, li, dir, s, speed, half = 2) {
  const sig = sigOfJ.get(dir > 0 ? l.b : l.a); if (!sig || sig.internal?.has(li)) return null;
  const st = sigState(sig, sig.groups.get(li) ?? 1), toLine = l.len - s - Math.min(9, l.len * .8) - half;
  if (st === 'g' || st === 'fa' || st === 'fr' || toLine < -1 || toLine > 35) return null;
  if (st === 'a' && toLine < speed * speed / 8) return null; // too close to stop on amber: go
  return toLine;
}

// ---------- police, ambulance and the minister's convoy (they come down MG Road with lights and sirens) ----------
const specials = []; let specT = 25, sirenOsc = null, specToast = 0;
const flashMat = (c) => new THREE.MeshStandardMaterial({ color: 0x222222, emissive: c, emissiveIntensity: .1, roughness: .2 });
function lightBar(g, y, z, w, cols) { const ms = cols.map(flashMat); ms.forEach((m, k) => { const b = new THREE.Mesh(new RoundedBoxGeometry(w / cols.length - .02, .14, .26, 2, .04), m); b.position.set((k - (cols.length - 1) / 2) * w / cols.length, y, z); g.add(b); }); return ms; }
function sidePlate(g, txt, w, h, x, y, z, bg, fg, flip) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: textTex([[txt, 64, 82]], 512, 128, bg, fg), transparent: false })); m.position.set(x, y, z); m.rotation.y = flip ? -Math.PI / 2 : Math.PI / 2; g.add(m); }
function makePolice() {
  const g = makeCar(0xf4f4f2, 'suv');
  const k = kit(); k.trim.push(box(1.86, .16, 3.6, 0, .82, 0, 0x1c3f94), box(1.86, .06, 3.6, 0, .93, 0, 0xc8102e), box(1.3, .06, .9, 0, 1.75, -.3, 0x111111)); g.add(assemble(k));
  for (const s of [1, -1]) sidePlate(g, 'KERALA POLICE', 1.8, .3, s * .93, 1.22, -.2, '#ffffff', '#1c3f94', s < 0);
  return { mesh: g, flash: lightBar(g, 1.86, -.3, 1.2, [0xff1020, 0xff1020, 0x1050ff, 0x1050ff]), len: 4.6, vmax: 17, kind: 'police' };
}
function makeAmbulance() {
  const k = kit(), W = 1.95, col = 0xf6f6f4;
  addP(k, col, rbox(W, 1.95, 3.6, 0, 1.45, -.75, col, .12)); addP(k, col, rbox(W, 1.05, 1.5, 0, .98, 1.75, col, .1));
  k.glass.push(rbox(W - .1, .62, .9, 0, 1.68, 1.55, 0, .08)); for (const s of [1, -1]) k.glass.push(box(.02, .55, .8, s * (W / 2 + .005), 1.68, 1.35, 0));
  k.trim.push(box(W + .02, .22, 5.1, 0, 1.12, 0, 0xd6141e), box(W + .02, .3, .25, 0, .48, 2.55, 0x1a1a1a), box(W + .02, .3, .25, 0, .48, -2.6, 0x1a1a1a), box(W + .04, .14, 5.0, 0, .45, 0, 0x151515));
  for (const s of [1, -1]) { k.head.push(rbox(.34, .18, .06, s * .72, .82, 2.5, 0, .04)); k.tail.push(rbox(.2, .4, .05, s * .86, 1.3, -2.58, 0, .03)); addWheel(k, s * (W / 2 - .12), .38, 1.6, .38, .24); addWheel(k, s * (W / 2 - .12), .38, -1.6, .38, .24); }
  const g = assemble(k); g.add(blob(W + .6, 5.6));
  for (const s of [1, -1]) sidePlate(g, 'AMBULANCE  108', 2.4, .42, s * (W / 2 + .01), 1.6, -.9, '#ffffff', '#d6141e', s < 0);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(1.4, .3), new THREE.MeshBasicMaterial({ map: textTex([['ECNALUBMA', 70, 84]], 512, 128, '#ffffff', '#d6141e') })); back.position.set(0, 2.05, 2.56); g.add(back);
  return { mesh: g, flash: lightBar(g, 2.5, .9, 1.6, [0xff1020, 0x1050ff, 0xff1020]), len: 5.4, vmax: 16, kind: 'ambulance' };
}
const flagTex = canvasTex(96, 64, (x) => { x.fillStyle = '#ff9933'; x.fillRect(0, 0, 96, 21); x.fillStyle = '#fff'; x.fillRect(0, 21, 96, 22); x.fillStyle = '#138808'; x.fillRect(0, 43, 96, 21); x.strokeStyle = '#000080'; x.lineWidth = 2; x.beginPath(); x.arc(48, 32, 8, 0, 7); x.stroke(); });
function makeVIP() {
  const g = makeCar(0xffffff, 'suv');
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.015, .015, .7), chromeMat); pole.position.set(.82, 1.35, 2.0); g.add(pole);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(.45, .3), new THREE.MeshBasicMaterial({ map: flagTex, side: THREE.DoubleSide })); flag.position.set(.82, 1.55, 1.76); flag.rotation.y = Math.PI / 2; g.add(flag);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(.55, .14), new THREE.MeshBasicMaterial({ map: textTex([['KL-01 STATE 1', 64, 84]], 512, 128, '#fff', '#111') })); plate.position.set(0, .62, 2.3); g.add(plate);
  const fl = flashMat(0xff2010), bc = new THREE.Mesh(new THREE.SphereGeometry(.11, 12, 8, 0, 6.3, 0, 1.6), fl); bc.position.set(.35, 1.72, .4); g.add(bc);
  return { mesh: g, flash: [fl], len: 4.6, vmax: 15, kind: 'vip', flag };
}
function spawnSpecial() {
  const bs = projectD(bus.x, bus.z, bus.rdir).s, r = rnd(), dir = bus.rdir, s0 = clamp(bs - dir * 220, 0, RLEN);
  const start = (Math.abs(s0 - bs) < 80) ? (dir > 0 ? RLEN : 0) : s0, d = (start === RLEN) ? -1 : start === 0 && dir < 0 ? 1 : dir;
  const list = r < .38 ? [makePolice()] : r < .72 ? [makeAmbulance()] : [makePolice(), makeVIP(), makePolice()];
  list.forEach((sp, k) => { Object.assign(sp, { s: start - d * k * 12, dir: d, v: 12, ph: rnd() * 6, x: 0, z: 0, h: 0 }); root.add(sp.mesh); specials.push(sp); });
  const what = list.length > 1 ? 'The minister’s convoy is coming' : list[0].kind === 'ambulance' ? 'Ambulance coming with siren' : 'Police jeep coming with siren';
  toast(`${what} — ${d === bus.rdir ? 'pull over to the left and let it pass' : 'on the other side of the road'}`);
}
function sirenOn(on, kind) {
  if (!ac || muted) return;
  if (on && !sirenOsc) { const g = ac.createGain(); g.gain.value = 0; g.connect(ac.destination); const o = ac.createOscillator(); o.type = 'triangle'; o.connect(g); o.start(); sirenOsc = { o, g }; }
  if (!on && sirenOsc) { sirenOsc.o.stop(); sirenOsc = null; }
}
function updateSpecials(dt) {
  specT -= dt; if (specT <= 0 && !specials.length) { specT = 70 + rnd() * 60; spawnSpecial(); }
  let nearest = 1e9, nk = '';
  for (let i = specials.length - 1; i >= 0; i--) {
    const sp = specials[i];
    if (sp.s < -5 || sp.s > RLEN + 5) { root.remove(sp.mesh); specials.splice(i, 1); continue; }
    // slow down behind anything in the way: the player's bus, traffic, or the car ahead in the convoy
    const fx = Math.sin(sp.h), fz = Math.cos(sp.h); let lim = sp.vmax;
    const chk = (ox, oz, ol, ov) => { const dx = ox - sp.x, dz = oz - sp.z, al = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx); if (al > 0 && al < 18 + sp.v && lat < 2.1) lim = Math.min(lim, Math.max(ov, (al - (sp.len + ol) / 2 - 2) * .9)); };
    chk(bus.x, bus.z, 11, Math.abs(bus.v));
    for (const o of specials) if (o !== sp && o.dir === sp.dir) chk(o.x, o.z, o.len, o.v);
    for (const v of vehicles) if (Math.abs(v.x - sp.x) < 30 && Math.abs(v.z - sp.z) < 30) chk(v.x, v.z, v.len, v.speed);
    lim = Math.max(lim, 0);
    sp.v += clamp(lim - sp.v, -9 * dt, 3 * dt); sp.s += sp.dir * sp.v * dt;
    const [x, z, tx0, tz0] = alongD(clamp(sp.s, 0, RLEN), sp.dir), tx = tx0 * sp.dir, tz = tz0 * sp.dir, off = .9;
    sp.x = x + tz * off; sp.z = z - tx * off; const th = Math.atan2(tx, tz); sp.h = sp.h ? sp.h + wrapA(th - sp.h) * Math.min(1, dt * 6) : th;
    const sx_ = Math.sin(sp.h), sz_ = Math.cos(sp.h); sp.mesh.position.set(sp.x, elevAt(sp.x, sp.z, sx_, sz_), sp.z); sp.mesh.rotation.y = sp.h;
    sp.mesh.rotation.x = -Math.atan2(elevAt(sp.x + sx_ * 2.3, sp.z + sz_ * 2.3, sx_, sz_) - elevAt(sp.x - sx_ * 2.3, sp.z - sz_ * 2.3, sx_, sz_), 4.6); animVeh(sp, sp.mesh, sp.v, sp.h, dt, sp.kind === 'ambulance' ? 'bus' : 'car');
    sp.ph += dt; const on = Math.floor(sp.ph * 6) % 2;
    sp.flash.forEach((m, k) => m.emissiveIntensity = sp.kind === 'vip' ? (Math.sin(sp.ph * 9) > 0 ? 5 : .2) : ((k < sp.flash.length / 2) === !!on ? 6 : .1));
    if (sp.flag) sp.flag.rotation.y = Math.PI / 2 + Math.sin(sp.ph * 14) * .25;
    const db = Math.hypot(sp.x - bus.x, sp.z - bus.z); if (db < nearest && sp.kind !== 'vip') { nearest = db; nk = sp.kind; }
    // nag the player if they are blocking an emergency vehicle
    if (!bus.auto && sp.dir === bus.rdir && sp.kind !== 'vip' && sp.v < 4 && db < 22 && (specToast -= dt) < 0) { specToast = 6; toast('Pull over to the left and let it pass!'); bus.rating = Math.max(1, bus.rating - .1); }
  }
  // two-tone siren, louder as it comes closer
  if (nearest < 260) { sirenOn(true); if (sirenOsc) { const t = performance.now() / 1000, f = nk === 'ambulance' ? (Math.floor(t * 1.6) % 2 ? 960 : 770) : 650 + 350 * Math.abs(Math.sin(t * 2.2)); sirenOsc.o.frequency.setTargetAtTime(f, ac.currentTime, .02); sirenOsc.g.gain.setTargetAtTime(.05 * (1 - nearest / 260), ac.currentTime, .1); } }
  else sirenOn(false);
}
// is a convoy/emergency vehicle coming up behind this position & heading?
function specialBehind(x, z, h, range = 70) {
  const fx = Math.sin(h), fz = Math.cos(h);
  for (const sp of specials) { const dx = sp.x - x, dz = sp.z - z, al = dx * fx + dz * fz; if (al < 0 && al > -range && Math.abs(dx * fz - dz * fx) < 6 && Math.sin(sp.h) * fx + Math.cos(sp.h) * fz > .6) return sp; }
  return null;
}

// ---------- pedestrians & passengers (instanced) ----------
const NPED = 300, WALKERS = 160; const peds = [], pedsByRoute = new Map(); let pedIM = {};
const SKIN = [0x5a3a26, 0x6e4630, 0x8a5a3c, 0x7a4e34, 0x9a6a48, 0x4a2f20];
const SHIRT = [0xffffff, 0x2f6fb0, 0xd9d2c0, 0x7fb3d5, 0xc0392b, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xecf0f1, 0x34495e, 0xe67e22, 0x16a085];
const SAREE = [0xc0392b, 0x16a085, 0xf39c12, 0x8e44ad, 0x2980b9, 0xd35400, 0x27ae60, 0xe84393, 0xf5e6c4];
const LOWER = [0xf8f6ee, 0xf3ecd6, 0x2c3e50, 0x34495e, 0x1b2631, 0x5d4037];
// seats (two per bench, both sides of the aisle) and standing places holding the rail
const SEATS = [], riders = [];
for (let z = -4.8; z < 1.8; z += .95) for (const x of [.5, .92, -.5, -.92]) SEATS.push({ x, z: z + .05, sit: true, by: null });
for (let k = 0; k < 9; k++) SEATS.push({ x: 0, z: -4.4 + k * .62, sit: false, by: null });
const CAP = SEATS.length;
function buildPeds() {
  const mk = (g, n) => { const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0xffffff }), n); m.castShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; root.add(m); return m; };
  const torsoG = new THREE.CylinderGeometry(.19, .15, .56, 10, 1).scale(1, 1, .62); torsoG.translate(0, .28, 0); // waist at 0, shoulders at .56
  const headG = mergeGeometries([new THREE.SphereGeometry(.105, 12, 9).scale(.92, 1.08, 1).translate(0, .17, .01), new THREE.CylinderGeometry(.045, .05, .1, 6).translate(0, .05, 0)]);
  const limb = (r0, r1, L) => new THREE.CylinderGeometry(r0, r1, L, 7).translate(0, -L / 2, 0);
  pedIM = {
    torso: mk(torsoG, NPED), head: mk(headG, NPED), hair: mk(new THREE.SphereGeometry(.115, 10, 7, 0, Math.PI * 2, 0, Math.PI * .55).scale(1, 1.05, 1.08), NPED),
    hips: mk(new THREE.CylinderGeometry(.155, .15, .16, 10).scale(1, 1, .7).translate(0, -.06, 0), NPED),
    thigh: mk(limb(.075, .058, .44), NPED * 2), shin: mk(limb(.056, .04, .44), NPED * 2), foot: mk(new THREE.BoxGeometry(.085, .05, .22).translate(0, -.025, .05), NPED * 2),
    uarm: mk(limb(.048, .04, .29), NPED * 2), farm: mk(mergeGeometries([limb(.038, .03, .25), new THREE.SphereGeometry(.04, 6, 5).translate(0, -.27, 0)]), NPED * 2),
    skirt: mk(new THREE.CylinderGeometry(.17, .25, 1, 10, 1, true).translate(0, -.5, 0), NPED), bun: mk(new THREE.SphereGeometry(.07, 8, 6), NPED),
    umb: mk(mergeGeometries([new THREE.CylinderGeometry(.012, .012, .85, 5).translate(0, .42, 0), new THREE.ConeGeometry(.52, .26, 8, 1, true).translate(0, .95, 0), new THREE.TorusGeometry(.03, .01, 4, 8, Math.PI).rotateY(Math.PI / 2).translate(0, -.02, .03)]), NPED),
    bag: mk(new THREE.BoxGeometry(.09, .22, .26).translate(0, -.1, 0), NPED),
  };
  pedIM.umb.material.side = THREE.DoubleSide;
  pedIM.skirt.material.side = THREE.DoubleSide;
  const walkRoads = roadsP.filter(r => !r.br && r.cls < 3 && r.c[r.c.length - 1] > 30 && !/flyover|underpass|\bupas\b|over ?bridge|bypass/i.test(r.name || '')); // nobody strolls along a flyover or an underpass
  seed = 4242;
  for (let i = 0; i < NPED; i++) {
    const woman = rnd() < .48, saree = woman && rnd() < .55, mundu = !woman && rnd() < .38, skirt = woman || mundu;
    const p = { i, mode: 'walk', x: 0, y: 0, z: 0, h: 0, speed: .95 + rnd() * .55, ph: rnd() * 6, skirt, woman, stop: null, t: 0, sc: (woman ? .9 : .96) + rnd() * .1, fat: .92 + rnd() * .2 };
    const sk = C(pick(SKIN)), top = C(saree ? pick(SAREE) : woman ? pick([...SAREE, 0xf5e6c4, 0x7fb3d5]) : pick(SHIRT)), low = C(saree ? top.getHex() : mundu ? pick([0xf8f6ee, 0xf3ecd6, 0xf8f6ee]) : woman ? pick([0x3a5a8a, 0xf8f6ee, 0x2c3e50, 0xc0392b]) : pick(LOWER));
    p.umb = rnd() < .16; p.bag = !p.umb && rnd() < .28; p.phone = rnd() < .3;
    pedIM.umb.setColorAt(i, C(pick([0x141414, 0x141414, 0x1c2a4a, 0x6b1b3a, 0x2f5d3a]))); pedIM.bag.setColorAt(i, C(pick([0x5a3b24, 0x1d1d1d, 0x7a2e2e, 0x2d4a6b, 0xc9a66b])));
    p.legC = skirt ? sk : low; p.lowC = low; p.tall = mundu ? .72 : 1; // a mundu ends higher, a saree reaches the ankle
    pedIM.torso.setColorAt(i, top); pedIM.head.setColorAt(i, sk); pedIM.hair.setColorAt(i, C(!woman && rnd() < .2 ? 0x8a8a8a : 0x161210)); pedIM.bun.setColorAt(i, C(0x161210)); pedIM.skirt.setColorAt(i, low); pedIM.hips.setColorAt(i, low);
    const sleeve = saree || woman && rnd() < .5 ? sk : top;
    for (const k of [0, 1]) { pedIM.thigh.setColorAt(i * 2 + k, p.legC); pedIM.shin.setColorAt(i * 2 + k, skirt ? sk : low); pedIM.foot.setColorAt(i * 2 + k, C(pick([0x3b2a1e, 0x1a1a1a, 0x6b4a32, 0x8a7a6a]))); pedIM.uarm.setColorAt(i * 2 + k, rnd() < .7 && !saree ? top : sleeve); pedIM.farm.setColorAt(i * 2 + k, sk); }
    if (i < WALKERS) { const r = pick(walkRoads), side = rnd() < .5 ? -1 : 1, L = r.c[r.c.length - 1]; p.r = r; p.off = side * (r.cls < 2 ? r.w / 2 + .9 + rnd() * .7 : r.w / 2 - .15 - rnd() * .2); /* the footpath, or on a lane with none the very edge of the tarmac */ p.dir = rnd() < .5 ? 1 : -1; p.s0 = 10 + rnd() * (L - 20); p.s1 = Math.min(L - 10, p.s0 + 40 + rnd() * 120); if (p.s1 - p.s0 < 8) p.s0 = Math.max(10, p.s1 - 8); p.s = p.s0 + rnd() * (p.s1 - p.s0); } /* the walk turns round short of the road's ends: those are junctions, in the middle of the crossing road */
    else p.mode = 'hide';
    peds.push(p);
  }
  // some walk in twos: same road, same pace, side by side
  for (let i = 1; i < WALKERS; i += 2) if (rnd() < .3) { const p = peds[i], q = peds[i - 1]; p.pair = q; p.r = q.r; p.dir = q.dir; p.s0 = q.s0; p.s1 = q.s1; p.s = q.s; p.off = q.off; p.pairOff = (q.off > 0 ? -1 : 1) * .62; p.ph = q.ph + .4; p.speed = q.speed; }
  // school students in uniform (white shirt, navy) with school bags, and joggers in sports clothes
  for (let i = 0; i < WALKERS; i++) { const p = peds[i]; if (p.pair || peds.some(q => q.pair === p)) continue; const r = rnd();
    if (r < .14) { p.kind = 'student'; p.umb = false; p.bag = true; p.phone = false; p.sc *= .88; const W = C(0xf4f6f8), N = C(0x1d2a5a); pedIM.torso.setColorAt(i, W); pedIM.hips.setColorAt(i, N); pedIM.skirt.setColorAt(i, N); pedIM.bag.setColorAt(i, C(pick([0x1d4fa0, 0xc0392b, 0x2d2d2d, 0x6a1b9a])));
      for (const k of [0, 1]) { if (!p.skirt) { pedIM.thigh.setColorAt(i * 2 + k, N); pedIM.shin.setColorAt(i * 2 + k, N); } pedIM.foot.setColorAt(i * 2 + k, C(0x111111)); } p.legC = p.skirt ? p.legC : N; }
    else if (r < .2 && !p.skirt) { p.kind = 'jogger'; p.umb = p.bag = p.phone = false; p.speed = 2.3 + rnd() * .6; const T2 = C(pick([0xff5722, 0x00bcd4, 0x8bc34a, 0xffeb3b, 0xe91e63])), K = C(0x1b1b1b); pedIM.torso.setColorAt(i, T2); pedIM.hips.setColorAt(i, K);
      for (const k of [0, 1]) { pedIM.thigh.setColorAt(i * 2 + k, K); pedIM.shin.setColorAt(i * 2 + k, C(0x5a3a28)); pedIM.foot.setColorAt(i * 2 + k, C(0xf2f2f2)); pedIM.uarm.setColorAt(i * 2 + k, T2); } } }
  for (const k in pedIM) if (pedIM[k].instanceColor) pedIM[k].instanceColor.needsUpdate = true;
  stops.forEach(st => spawnWaiting(st, 2 + Math.floor(rnd() * 4)));
}
function setLegs(p, c) { for (const k of [0, 1]) pedIM.thigh.setColorAt(p.i * 2 + k, c); pedIM.thigh.instanceColor.needsUpdate = true; }
function freePed() { return peds.find(p => p.mode === 'hide' && p.i >= WALKERS); }
const stopsAhead = (st) => stops.filter(s => s.dir === st.dir && (s.s - st.s) * st.dir > 5).sort((a, b) => (a.s - b.s) * st.dir);
function spawnWaiting(st, n) {
  if (!stopsAhead(st).length) return; // nobody waits at the last stop of a direction
  for (let k = 0; k < n; k++) { const p = freePed(); if (!p) return; const used = st.wait.length, a = clamp((used % 5 - 2) * 1.15 + (rnd() - .5) * .4, -2.8, 2.8); // each one has their own spot
    p.mode = 'wait'; p.stop = st; p.inBus = false; p.y = 0; const f = .8 + rnd() * 1.2; p.x = st.x + st.tx * a + Math.sin(st.h) * f; p.z = st.z + st.tz * a + Math.cos(st.h) * f; p.home = [p.x, p.z]; p.h = st.h + (rnd() - .5) * .8; st.wait.push(p); }
}
function L2W(lx, lz) { const c = Math.cos(bus.h), s = Math.sin(bus.h); return [bus.x + lx * c + lz * s, bus.z - lx * s + lz * c]; }
function enterBus(p) {
  const free = SEATS.filter(q => !q.by); const st = p.stop;
  if (!free.length || !st) { p.mode = 'return'; return; }
  const seats = free.filter(q => q.sit); const spot = seats.length ? pick(seats) : pick(free); spot.by = p; p.spot = spot;
  const ahead = stopsAhead(st); p.dest = pick(ahead.length > 2 ? ahead.slice(0, ahead.length) : ahead); p.dir = st.dir;
  const fare = 10 + 2 * ahead.indexOf(p.dest);
  st.wait = st.wait.filter(q => q !== p); p.stop = null;
  bus.fare += fare; riders.push(p); p.inBus = true; p.mode = 'inside'; p.lx = 1.55; p.lz = 2.9;
  p.wp = [[.9, 2.9], [0, 2.9], [0, spot.z + (spot.sit ? .35 : 0)], [spot.x, spot.z]];
  toast(`Ticket to ${p.dest.name} · ₹${fare}`);
}
function startExit(p, k) { p.mode = 'exiting'; p.delay = k * .8; if (p.spot.sit) setLegs(p, p.legC); p.wp = [[0, p.spot.z], [0, 2.9], [.95, 2.9], [1.6, 2.9]]; }
function stepLocal(p, dt, sp) { // walk along local waypoints inside the bus
  const w = p.wp[0]; if (!w) return true;
  const dx = w[0] - p.lx, dz = w[1] - p.lz, d = Math.hypot(dx, dz);
  if (d < .05) { p.wp.shift(); return !p.wp.length; }
  const st = Math.min(d, sp * dt); p.lx += dx / d * st; p.lz += dz / d * st; p.lh = Math.atan2(dx, dz); return false;
}
const _m = new THREE.Matrix4(), _l = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _e = new THREE.Euler(), _zero = new THREE.Matrix4().makeScale(0, 0, 0);
// a simple skeleton: pelvis → thighs → shins → feet, chest → upper arms → forearms, neck → head
const _r = new THREE.Matrix4(), _qq = new THREE.Quaternion();
function posePed(p, moving, sit, rail) {
  const i = p.i, S = p.sc, f = p.fat, ph = p.ph;
  const a = moving ? clamp((p.gait ?? 1.3) / 1.3, .25, 1.15) : 0; // stride size follows walking speed
  const bob = moving ? (Math.abs(Math.cos(ph)) - .5) * .045 * a : 0; // highest over the standing leg, lowest with both feet down
  const sway = moving ? Math.sin(ph) * .028 * a : Math.sin((p.idle || 0) * .9 + i) * .012; // weight shifts onto the standing leg
  const pyaw = moving ? Math.sin(ph) * .16 * a : 0, syaw = -pyaw * .8; // hips swing with the legs, shoulders counter-rotate
  let hipY = .9 * S + bob - (moving ? .015 * a : 0) - (p.hurt && moving ? Math.max(0, Math.sin(ph)) * .07 : 0);
  if (sit) hipY = .47;
  _m.compose(_v.set(p.x, p.y || 0, p.z), _q.setFromEuler(_e.set(p.fall || 0, p.h, 0, 'YXZ')), _s.set(1, 1, 1));
  const put = (im, idx, x, y, z, rx, rz, sx, sy, sz, ry = 0) => { _l.compose(_v.set(x, y, z), _qq.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(sx, sy, sz)); im.setMatrixAt(idx, _l.premultiply(_m)); };
  const lean = (moving ? .04 + .05 * a : sit ? -.08 : (p.phone ? .06 : 0)) + (p.hurt ? .22 : 0); // bent over when hurt
  // pelvis & torso
  put(pedIM.hips, i, sway, hipY, 0, 0, sway * .6, f * S, S, f * S, pyaw);
  put(pedIM.torso, i, sway, hipY, 0, lean, -sway * .5, f * S, S, f * S, syaw);
  const shY = hipY + .56 * S * Math.cos(lean), shZ = .56 * S * Math.sin(lean);
  const look = (p.look || 0) + (!moving && !sit && !p.phone ? Math.sin((p.idle || 0) * .37 + i * 1.7) * .55 * (Math.sin((p.idle || 0) * .11 + i) > .2 ? 1 : 0) : 0);
  const nod = p.phone && !moving ? .45 : rail ? -.1 : -lean * .4; // eyes level while walking, down at a phone
  put(pedIM.head, i, sway, shY, shZ + .01, nod, 0, S, S, S, look - syaw * .6);
  const hy = Math.sin(look - syaw * .6), hc = Math.cos(look - syaw * .6);
  put(pedIM.hair, i, sway - .005 * hy, shY + .19 * S, shZ - .005 * hc, -.25 + nod * .5, 0, S * 1.02, p.woman ? S * 1.05 : S * .95, S * (p.woman ? 1.12 : 1), look - syaw * .6);
  if (p.woman) put(pedIM.bun, i, sway - .13 * S * hy, shY + .14 * S, shZ - .13 * S * hc, 0, 0, S, S * 1.2, S); else pedIM.bun.setMatrixAt(i, _zero);
  // legs: hip joints turn with the pelvis; heel strike, roll over the foot, push off with the toes
  for (const k of [0, 1]) {
    const sd = k ? -1 : 1, lp = ph + k * Math.PI, hr = sd * .085 * f * S, hx = hr * Math.cos(pyaw) + sway, hz = -hr * Math.sin(pyaw);
    let th, kn, fp;
    if (sit) { th = -1.5; kn = 1.45; fp = 0; }
    else if (moving) {
      const sn = Math.sin(lp), cs = Math.cos(lp), swing = cs > 0; // swing phase while this foot is in the air
      th = -.44 * a * sn;
      kn = swing ? 1.05 * a * Math.pow(Math.max(0, Math.sin(lp + .9)), 1.3) + .06 : .1 + .14 * a * Math.max(0, -Math.sin(lp * 2)); // swing knee bends a lot, stance knee takes the load
      fp = sn > .75 ? -.28 * a : sn < -.6 ? .45 * a * (-sn - .6) / .4 : 0; // toes up at heel strike, heel up at push-off
    }
    else { th = 0; kn = .03 + (k ? Math.max(0, Math.sin((p.idle || 0) * .5 + i)) * .14 : 0); fp = 0; }
    const Lt = .44 * S, Ls = .44 * S;
    put(pedIM.thigh, i * 2 + k, hx, hipY - .04, hz, th, 0, f, S, f);
    const kx = hx, ky = hipY - .04 - Lt * Math.cos(th), kz = hz - Lt * Math.sin(th), sa = th + kn;
    put(pedIM.shin, i * 2 + k, kx, ky, kz, sa, 0, 1, S, 1);
    const ax = kx, ay = ky - Ls * Math.cos(sa), az = kz - Ls * Math.sin(sa);
    put(pedIM.foot, i * 2 + k, ax, ay, az, sit ? 0 : clamp(-sa + fp, -.8, .8), 0, S, S, S, pyaw * .5);
  }
  // arms swing opposite to the legs from shoulders that counter-rotate; a held umbrella, phone or bag keeps one arm still
  let hand = null;
  for (const k of [0, 1]) {
    const sd = k ? -1 : 1, lp = ph + k * Math.PI;
    let ua = moving ? .36 * a * Math.sin(lp) : .03, fa = moving ? -.2 - .3 * a * Math.max(0, -Math.sin(lp)) : -.12, rz = sd * .08;
    if (sit) { ua = -.45; fa = -1.25; rz = sd * .05; }
    if (rail && k === 0) { ua = -2.85; fa = -.2; rz = .1; }
    if (p.police) { const t = (p.idle || 0); if (k === 0) { ua = -1.55; fa = Math.sin(t * 2.4) * .9 - .2; rz = .35 + Math.sin(t * 2.4) * .15; } else { ua = -1.3 + Math.sin(t * .7) * .25; fa = -.1; rz = -.6; } }
    if (!sit && !rail && k === 1 && p.umb) { ua = -.38; fa = -1.15; rz = -.12; }
    if (!sit && !rail && k === 1 && p.phone && !moving) { ua = -.25; fa = -1.55; rz = .25; }
    if (!sit && !rail && k === 0 && p.bag) { ua = .02 + (moving ? .05 * Math.sin(lp) : 0); fa = -.15; rz = .22; }
    const sr = sd * .215 * f * S, sx = sr * Math.cos(syaw) + sway, sy = shY - .04, sz = shZ - sr * Math.sin(syaw);
    put(pedIM.uarm, i * 2 + k, sx, sy, sz, ua, rz, 1, S, 1);
    const L = .29 * S, ex = sx + Math.sin(rz) * L, ey = sy - L * Math.cos(ua) * Math.cos(rz), ez = sz - L * Math.sin(ua);
    put(pedIM.farm, i * 2 + k, ex, ey, ez, ua + fa, rz, 1, S, 1);
    if (k === 1) { const L2 = .27 * S; hand = [ex + Math.sin(rz) * L2, ey - L2 * Math.cos(ua + fa) * Math.cos(rz), ez - L2 * Math.sin(ua + fa)]; }
  }
  // accessories
  if (p.umb && !sit && !rail && !p.inBus) put(pedIM.umb, i, hand[0], hand[1] - .05, hand[2], moving ? -.06 : 0, sway * .5, 1, 1, 1); else pedIM.umb.setMatrixAt(i, _zero);
  if (p.bag && !sit && !p.inBus) put(pedIM.bag, i, .25 * f * S + sway, hipY + .02, .02, 0, 0, S, S, S, pyaw * .5); else pedIM.bag.setMatrixAt(i, _zero);
  // mundu / saree / skirt hangs from the waist and flutters with the stride
  if (p.skirt && !sit) put(pedIM.skirt, i, sway, hipY + .02, 0, moving ? Math.sin(ph * 2) * .03 * a : 0, 0, f * S * (1 + .1 * a * Math.abs(Math.sin(ph))), (hipY - .06) * p.tall, f * S * .85, pyaw * .7);
  else pedIM.skirt.setMatrixAt(i, _zero);
}
function updatePeds(dtF) {
  const door = L2W(1.85, 2.9);
  vehGridP.clear(); for (const v of vehicles) if (!v.away) vehGridP.add(v, v.rx ?? v.x, v.rz ?? v.z);
  const byR = pedsByRoute; for (const a of byR.values()) a.length = 0; for (const q of peds) if (q.mode === 'walk') { let a = byR.get(q.r); if (!a) byR.set(q.r, a = []); a.push(q); }
  for (const p of peds) {
    const i = p.i;
    // walkers far away and out of sight: the same walk, worked out every third frame
    p.lodDt = (p.lodDt || 0) + dtF; if (p.mode === 'walk' && !p.hidden) { const dB = Math.hypot(p.x - bus.x, p.z - bus.z); if (dB > 90 && !inView(p.x, p.z, 2) && (lodFrame + p.i) % 3) continue; }
    const dt = Math.min(p.lodDt, .15); p.lodDt = 0;
    if (p.mode === 'hide' || p.gone) { if (!p.hidden) { for (const k of ['torso', 'head', 'hair', 'skirt', 'hips', 'bun', 'umb', 'bag']) pedIM[k].setMatrixAt(i, _zero); for (const k of [0, 1]) for (const n of ['thigh', 'shin', 'foot', 'uarm', 'farm']) pedIM[n].setMatrixAt(i * 2 + k, _zero); p.hidden = true; } continue; }
    p.hidden = false;
    let moving = false, sit = false, rail = false;
    if (p.mode === 'walk') {
      const bc = Math.cos(bus.h), bsn = Math.sin(bus.h), bdx = p.x - bus.x, bdz = p.z - bus.z, inFoot = Math.abs(bdx * bc - bdz * bsn) < 1.8 && Math.abs(bdx * bsn + bdz * bc) < 6.2;
      let nearBus = !inFoot && Math.hypot(bdx, bdz) < 7.5;
      if (!nearBus) for (const v of vehGridP.near(p.x, p.z, 7, _nb)) { const dx = (v.rx ?? v.x) - p.x, dz = (v.rz ?? v.z) - p.z; if (Math.abs(dx) < 6 && Math.abs(dz) < 6 && dx * dx + dz * dz < (v.len / 2 + 2.2) ** 2) { nearBus = true; break; } }
      if (!nearBus) for (const v of specials) if (Math.hypot(v.x - p.x, v.z - p.z) < 5) { nearBus = true; break; }
      const onCarriage = onRoad(p.x, p.z, -.2, false); if (onCarriage) nearBus = false; // never freeze in a traffic lane: keep going and clear it
      const L = p.s1, lead = p.pair && p.pair.mode === 'walk' ? p.pair : null;
      let want = nearBus ? 0 : p.speed * (onCarriage ? 1.3 : 1);
      if (lead) { p.dir = lead.dir; want = nearBus ? 0 : Math.max(0, lead.v + clamp((lead.s - p.s) * p.dir + .3, -.4, .4)); }
      else if (p.pause > 0) { p.pause -= dt; want = 0; } // stopped to look at a shop, a phone, the view…
      else if (rnd() < dt * .012 && !onCarriage) p.pause = 2 + rnd() * 6;
      const rem = p.dir > 0 ? p.s1 - p.s : p.s - p.s0; if (!lead) want = Math.min(want, .25 + Math.sqrt(2 * .7 * Math.max(0, rem)));
      p.v = (p.v || 0) + clamp(want - (p.v || 0), -2.5 * dt, 1.1 * dt);
      p.s += p.dir * p.v * dt;
      if (!lead && rem < .05 && p.v < .35) { p.dir = -p.dir; p.v = 0; p.turnT = .9; } // turn round at the end of the walk, on the spot
      p.s = clamp(p.s, p.s0, p.s1);
      // keep right of people coming the other way, drift a little like real walkers
      let side = 0; if (!lead) for (const q of byR.get(p.r) || peds) { if (q === p || q.r !== p.r || q.mode !== 'walk' || q.pair === p) continue; const ds = (q.s - p.s) * p.dir; if (ds > 0 && ds < 4.5 && Math.abs(q.off - p.off - (q.lat || 0) + (p.lat || 0)) < .7) { side = q.dir !== p.dir ? .6 : (ds < 1.6 ? .55 : 0); break; } }
      if (lead) side = lead.lat || 0;
      p.lat = (p.lat || 0) + ((side * -Math.sign(p.off) * (p.dir > 0 ? 1 : -1) * 0 + side * (p.off > 0 ? -1 : 1)) - (p.lat || 0)) * Math.min(1, dt * 1.5);
      const wob = Math.sin(p.s * .21 + p.i) * .06, [x, z, tx, tz] = along(p.r.p, p.r.c, p.s), sg = p.off < 0 ? -1 : 1;
      let o = p.off + p.lat + wob + (p.pairOff || 0);
      if ((p.pchk = (p.pchk || 0) - dt) <= 0) { p.pchk = .35 + rnd() * .2; let add = 0; // out of the traffic: where this spot is inside some carriageway (another road's, a junction, the other half of a dual carriageway), step out to its edge
        for (const e of [0, .4, .8, 1.3, 1.8, 2.4, 3, 3.8]) { const oo = o + sg * e; if (carriageDist(x - tz * oo, z + tx * oo, 5) > -.2) { add = e; break; } add = -1; }
        p.pushT = add < 0 ? (p.pushT || 0) * .5 : add; } // nowhere clear (crossing the mouth of a side road): keep going straight over
      p.push = (p.push || 0) + ((p.pushT || 0) - (p.push || 0)) * Math.min(1, dt * 2.5); o += sg * p.push;
      p.x = x - tz * o; p.z = z + tx * o;
      p.y = (p.r.cls < 2 && !onRoad(p.x, p.z, .1, false) ? (p.r.cls ? .33 : .36) : 0) + elevAt(p.x, p.z, tx, tz);
      const th = Math.atan2(tx * p.dir, tz * p.dir); p.turnT = Math.max(0, (p.turnT || 0) - dt);
      p.h += wrapA(th - p.h) * Math.min(1, dt * (p.turnT > 0 ? 3.5 : 6)); // the body turns, it doesn't flip
      moving = p.v > .05 || p.turnT > 0; p.look = p.pause > 0 ? Math.sin(p.pause * 1.3) * .6 : 0;
    } else if (p.mode === 'board' || p.mode === 'return') {
      if (p.mode === 'board' && (!bus.doorOpen || Math.abs(bus.v) > .5)) p.mode = 'return';
      const tg = p.mode === 'board' ? door : p.home, dx = tg[0] - p.x, dz = tg[1] - p.z, d = Math.hypot(dx, dz);
      if (d < .45) { if (p.mode === 'board') enterBus(p); else { p.mode = 'wait'; p.h = p.stop ? p.stop.h : p.h; } }
      else { p.x += dx / d * 1.6 * dt; p.z += dz / d * 1.6 * dt; p.h = Math.atan2(dx, dz); moving = true; }
    } else if (p.mode === 'inside' || p.mode === 'ride' || p.mode === 'exiting') {
      if (p.mode === 'inside') { moving = true; if (stepLocal(p, dt, 1.5)) { p.mode = 'ride'; if (p.spot.sit) setLegs(p, p.lowC); } }
      else if (p.mode === 'ride') { p.lx = p.spot.x; p.lz = p.spot.z; p.lh = 0; sit = p.spot.sit; rail = !sit; }
      else if (p.delay > 0) { p.delay -= dt; sit = p.spot.sit && p.wp.length === 4; }
      else { moving = true; if (stepLocal(p, dt, 1.5)) { // stepped off the bus
        p.spot.by = null; riders.splice(riders.indexOf(p), 1); p.inBus = false; p.y = 0; bus.delivered = (bus.delivered || 0) + 1; bus.rating = Math.min(5, bus.rating + .02);
        const [x, z] = L2W(1.9, 2.9); p.x = x; p.z = z; p.h = bus.h + Math.PI / 2; p.h2 = bus.h + (rnd() < .5 ? 0 : Math.PI); p.mode = 'leave'; p.t = 0; continue; } }
      if (p.inBus) { const [x, z] = L2W(p.lx, p.lz); p.x = x; p.z = z; p.h = bus.h + (p.lh || 0); p.y = sit ? .43 : p.lx > 1.15 ? .42 : .83; }
    } else if (p.mode === 'down') { p.t += dt; // falls in .35 s, lies 3 s, gets up over 1 s
      p.fall = (p.t < .35 ? p.t / .35 : p.t < 3.35 ? 1 : Math.max(0, 1 - (p.t - 3.35))) * 1.45 * p.fallDir; p.y = Math.abs(p.fall) * .1;
      if (p.t > 4.4) { p.fall = 0; p.y = 0; p.mode = 'leave'; p.hurt = true; p.t = 2.6; p.h2 = Math.atan2(p.x - (p.hitX ?? bus.x), p.z - (p.hitZ ?? bus.z)); } // gets up hurt and limps off, away from the road
    } else if (p.mode === 'xing') { moving = stepCrosser(p, dt);
    } else if (p.mode === 'leave') {
      p.t += dt; if (p.t > 2.5) p.h = p.h2; const lsp = p.hurt ? .5 + Math.abs(Math.sin(p.ph * .5)) * .25 : 1.3; p.v = lsp; p.x += Math.sin(p.h) * lsp * dt; p.z += Math.cos(p.h) * lsp * dt; moving = true; if (p.t > (p.hurt ? 20 : 14)) { p.mode = 'hide'; p.hurt = false; }
    }
    { const vv = p.mode === 'walk' || p.mode === 'xing' || p.hurt ? Math.max(p.v || 0, p.turnT > 0 ? .5 : 0) : moving ? 1.4 : 0; p.gait = vv; // the stride follows the ground speed, so the feet never slide
      if (moving) p.ph += dt * vv / (1.45 * p.sc) * Math.PI * 2; else p.idle = (p.idle || 0) + dt; }
    posePed(p, moving, sit, rail);
  }
  for (const k in pedIM) pedIM[k].instanceMatrix.needsUpdate = true;
}

// ---------- the player's bus ----------
const bus = { rating: 5, delivered: 0, hand: 0, yaw: 0, roll: 0, dmg: 0, broken: false, x: 0, z: 0, h: 0, v: 0, steer: 0, door: 0, doorOpen: false, pax: 0, fare: 0, auto: false, rdir: 1, dwell: 0, served: new Set(), shake: 0, turn: 0 };
let busG, busWheels = [], doorPanel, headL, busGlass, busBeam = null;
// the vehicles you can drive: size (for crashes, people and cameras), wheelbase (turning), top speed and pull
const VEHS = [
  { k: 'bus', name: 'KSRTC bus', st: [.6, 1.3, 1.3, .012, 3.4, 4.5], mass: 12, ic: '🚌', len: 11.1, hw: 1.25, wb: 6.2, vmax: 30, acc: 3.6, cam: [6.5, -17, 2, 8] },
  { k: 'car', name: 'Car', st: [.62, 3.4, 4.2, .0045, 8.5, 9], mass: 1.1, ic: '🚗', len: 3.9, hw: .9, wb: 2.5, vmax: 45, acc: 6, cam: [3.2, -8.5, 1.1, 6], eye: [-.36, 1.24, -.4], make: () => playerCar({ W: 1.7, f: 1.95, r: -1.95, sill: .3, fl: .42, b0: .92, b1: .98, rf: 1.46, wb: 1.0, wt: .2, rt: -1.42, rb: -1.85, rby: .98, hf: .76, wr: .31, wz: 1.25, bz: -.18, cz: -1.2, col: 0xd9d9d9, seat: 0x3b3632, spoiler: true }) },
  { k: 'taxi', name: 'Taxi', st: [.62, 3.4, 4.2, .0045, 8.5, 9], mass: 1.1, ic: '🚕', len: 3.9, hw: .9, wb: 2.5, vmax: 45, acc: 6, cam: [3.2, -8.5, 1.1, 6], eye: [-.36, 1.24, -.4], make: () => playerCar({ W: 1.7, f: 1.95, r: -1.95, sill: .3, fl: .42, b0: .92, b1: .98, rf: 1.46, wb: 1.0, wt: .2, rt: -1.42, rb: -1.85, rby: .98, hf: .76, wr: .31, wz: 1.25, bz: -.18, cz: -1.2, col: 0xf4f4f0, seat: 0x2c2a28, taxi: true }) },
  { k: 'suv', name: 'SUV / jeep', st: [.6, 3, 3.6, .005, 7.6, 8], mass: 1.8, ic: '🚙', len: 4.5, hw: .95, wb: 2.75, vmax: 42, acc: 5.2, cam: [3.6, -9.5, 1.3, 6], eye: [-.38, 1.4, -.1], make: () => playerCar({ W: 1.82, f: 2.27, r: -2.28, sill: .42, fl: .56, b0: 1.1, b1: 1.14, rf: 1.68, wb: 1.42, wt: .75, rt: -2.05, rb: -2.2, rby: 1.12, hf: 1.0, wr: .38, wz: 1.45, bz: .1, cz: -1.25, col: 0x1f3a5f, seat: 0x2c2a28, rails: true }) },
  { k: 'auto', name: 'Autorickshaw', st: [.72, 3.6, 4.6, .011, 5.2, 9], mass: 0.45, ic: '🛺', len: 2.6, hw: .7, wb: 1.85, vmax: 19, acc: 3.4, cam: [2.8, -7, 1, 5], eye: [0, 1.72, .28], make: () => playerAuto() },
  { k: 'scooter', name: 'Bike / scooter', st: [.7, 4.2, 5.2, .006, 8.8, 10], mass: 0.2, ic: '🛵', len: 1.9, hw: .4, wb: 1.2, vmax: 36, acc: 6.2, cam: [2.4, -6, 1, 5], eye: [0, 1.62, -.2], make: () => playerScooter() },
  { k: 'lorry', name: 'Lorry', st: [.6, 1.5, 1.7, .01, 4, 5], mass: 10, ic: '🚚', len: 7.7, hw: 1.2, wb: 4.6, vmax: 27, acc: 2.8, cam: [5.5, -15, 2, 8], eye: [-.55, 2.36, 2.6], make: () => playerLorry() }];
let VP = VEHS[0], pvMesh = null, busKids = null;
// models of your vehicles are kept and reused, never rebuilt on each switch (building one takes 10-40 ms, and the old one's GPU buffers would linger)
const vehPool = {}, POOLMAX = 2;
let sharedGeos = null;
function freeModel(m) { sharedGeos ||= new Set([...wheelGeos.values(), ...lowWheels.values()]); // dispose of what only this model owns
  m.traverse(o => { if (o.geometry && !sharedGeos.has(o.geometry)) o.geometry.dispose(); const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []; for (const x of ms) if (x.userData?.own) x.dispose(); }); }
function poolModel(m) { if (!m) return; const k = m.userData.mk; if (!k) { m.traverse(o => { const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []; for (const x of ms) if (x.userData?.own) x.dispose(); }); return; } // a traffic or parked vehicle's copy: only its own paint to free
  const a = vehPool[k] ||= []; if (a.includes(m)) return; if (a.length < POOLMAX) a.push(m); else freeModel(m); }
function newModel(v) { const a = vehPool[v.k]; if (a && a.length) return a.pop(); const m = v.make(); m.userData.mk = v.k; return m; }
function setVehicle(k, keep, mesh) { // mesh: this model instead of a new one (your own car again, or the very vehicle you got into) // keep: the vehicle is put exactly where bus.x, bus.z say (getting into one, or out on foot)
  const v = k === 'foot' ? FOOTV : VEHS.find(q => q.k === k) || VEHS[0], was = VP;
  if (!busKids) busKids = busG.children.filter(o => o !== headL && o !== headL.target && o !== busBeam && !decals.includes(o));
  const dm = bus.dmgBy ||= {}; dm[VP.k] = [bus.dmg, bus.broken]; [bus.dmg, bus.broken] = dm[v.k] || [0, false]; drawDamage(); // each vehicle keeps its own damage
  if (bus.doorOpen) setDoor(false);
  if (pvMesh) { busG.remove(pvMesh); if (!leftVehs.some(L => L.pv === pvMesh) && pvMesh !== mesh) poolModel(pvMesh); pvMesh = null; }
  for (const o of busKids.concat(decals)) o.visible = v.k === 'bus'; // the bus's dents and cracks go with it
  if (v.make) { pvMesh = mesh || newModel(v); pvMesh.traverse(o => { if (o.isMesh) o.castShadow = o.material !== clearMat && !(o.material && o.material.map); }); busG.add(pvMesh); }
  VP = v; setLights(lightMode); if (bus.susp) bus.susp.y = null; // the new body starts resting on its springs
  $('stopbox').style.display = v.k === 'bus' ? '' : 'none'; $('bDoor').style.display = v.k === 'bus' ? '' : 'none';
  document.querySelectorAll('#vehs button').forEach(b => b.classList.toggle('on', b.dataset.k === v.k));
  if (!keep && busHits(bus.x, bus.z, bus.h)) placeOnNearestRoad(); // a bigger vehicle may not fit where the small one stood
  if (!!v.foot !== !!was.foot) footMode(!!v.foot);
}
function buildBus() {
  busG = new THREE.Group(); root.add(busG);
  const liv = BUSLIV[0];
  const ek = kit(); busExterior(ek, liv, true); bus.tailMat = tailBase.clone(); const ext = assemble(ek, bus.tailMat); busG.add(ext); busG.add(blob(3.4, 12.4));
  bus.ind = [1, -1].map(s => { const m = new THREE.Mesh(new THREE.BoxGeometry(.06, .12, .2), amberMat.clone()); m.position.set(s * 1.27, 1.12, 4.9); busG.add(m); const r = m.clone(); r.material = m.material; r.position.z = -4.9; busG.add(r); return m.material; });
  const gm = new THREE.MeshPhysicalMaterial({ color: 0x8fb1c2, transparent: true, opacity: .22, roughness: .03, metalness: .2, depthWrite: false }); envMats.push([gm, 1.6]);
  busGlass = new THREE.Mesh(new THREE.BoxGeometry(2.46, .95, 10.9), gm);
  busGlass.position.y = 2.18; busG.add(busGlass);
  // interior: floor, seats, driver cabin (right-hand drive), rails
  const ins = [box(2.36, .1, 10.8, 0, .78, 0, 0x5b5148), box(2.36, .06, 10.8, 0, 3.17, 0, 0xe8e4da)];
  for (let z = -4.8; z < 1.8; z += .95) { for (const x of [.72, -.72]) { ins.push(box(.85, .12, .5, x, 1.25, z, 0x8e2f2a), box(.85, .55, .1, x, 1.55, z - .25, 0x8e2f2a), box(.08, .45, .08, x, 1.0, z, 0x666666)); } }
  ins.push(cyl(.03, .03, 9, .5, 2.9, -.5, 0xbfbfbf, Math.PI / 2), cyl(.03, .03, 9, -.5, 2.9, -.5, 0xbfbfbf, Math.PI / 2), box(.04, 2.2, .04, .9, 1.9, 2.3, 0xbfbfbf));
  busG.add(model(ins));
  buildCockpit(liv);
  doorPanel = model([box(.06, 2.2, 1.0, 0, 0, 0, liv[0]), box(.07, .7, .8, 0, .45, 0, 0x2c3a44)]); doorPanel.position.set(1.27, 1.55, 2.9); busG.add(doorPanel);
  // destination boards (front & rear)
  const dest = textTex([['പാളയം', 66, 52], ['PALAYAM · 12', 34, 108]], 512, 128, '#111', '#ffb300');
  const fm = new THREE.MeshStandardMaterial({ map: dest, emissiveMap: dest, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: .4 });
  const fd = new THREE.Mesh(new THREE.PlaneGeometry(1.9, .45), fm); fd.position.set(0, 2.95, 5.53); busG.add(fd);
  const rd = fd.clone(); rd.position.set(0, 2.95, -5.53); rd.rotation.y = Math.PI; busG.add(rd);
  bus.destMat = fm; bus.dest = dest;
  const side = new THREE.Mesh(new THREE.PlaneGeometry(3.2, .4), new THREE.MeshLambertMaterial({ map: textTex([['CITY BUS · East Fort ⇄ Palayam', 40, 32]], 640, 64, '#f5c400', '#7a0018') }));
  side.position.set(1.262, 2.95, -1.5); side.rotation.y = Math.PI / 2; busG.add(side);
  const side2 = side.clone(); side2.position.x = -1.262; side2.rotation.y = -Math.PI / 2; busG.add(side2);
  // wheels that spin and steer
  for (const [x, z, ww] of [[1.06, 3.7, .3], [-1.06, 3.7, .3], [1.06, -3.4, .42], [-1.06, -3.4, .42]]) {
    const piv = new THREE.Group(); piv.position.set(x, .52, z); const wk = kit(); addWheel(wk, 0, 0, 0, .52, ww, true); const w = assemble(wk); piv.add(w); busG.add(piv); busWheels.push({ piv, w, front: z > 0 });
  }
  headL = new THREE.SpotLight(0xfff2cc, 0, 9, .62, .6, 0); /* decay 0: even light over the beam's reach (fading out at its end), so a wall right in front isn't blown out white */ headL.position.set(0, 1, 5.6); headL.target.position.set(0, -1, 30); busG.add(headL, headL.target); /* fades out about 55 m ahead (world units are miniature) */
  busBeam = beamMesh(3.6, 26, 17); busG.add(busBeam); // the beam's pool on the road, for the far end the spotlight's falloff doesn't reach
  busG.traverse(o => { if (o.isMesh && o !== busGlass) o.castShadow = true; });
  // start at East Fort, facing north along MG Road
  resetBus(0);
}
function buildCockpit(liv) {
  const cream = 0xe3ddcf, dark = 0x2b2926, P = [];
  // inner skin so the cabin is closed when seen from inside
  P.push(box(.04, .92, 11, -1.2, 1.26, 0, cream), box(.04, .92, 7.9, 1.2, 1.26, -1.5, cream), box(.04, .92, 2.05, 1.2, 1.26, 4.45, cream));
  P.push(box(.04, .5, 11, -1.2, 2.93, 0, 0xd9d4c8), box(.04, .5, 11, 1.2, 2.93, 0, 0xd9d4c8), box(2.36, .5, .04, 0, 2.93, 5.44, 0x24221f), box(2.36, .92, .04, 0, 1.26, 5.44, dark));
  // dashboard: shelf under the windscreen, fascia facing the driver, binnacle in front of the wheel
  P.push(box(2.34, .08, .62, 0, 1.70, 5.12, 0x34312d), box(2.34, .42, .05, 0, 1.47, 4.82, 0x3a3631), box(.74, .3, .3, -.72, 1.84, 5.04, 0x1d1c1a));
  P.push(box(.5, .02, .3, .55, 1.75, 5.1, 0x6b5a3c)); // papers / ticket rack on the dash
  // engine cover beside the driver, with cushion
  P.push(box(.8, .5, 1.15, -.02, 1.03, 4.75, 0x5c574f), box(.78, .06, 1.1, -.02, 1.31, 4.75, 0x7a2a26));
  // gear lever and handbrake
  P.push(cyl(.014, .014, .5, -.28, 1.55, 4.4, 0x9a9a9a, -.25), part(new THREE.SphereGeometry(.045, 10, 8), -.28, 1.79, 4.34, 0x111111));
  P.push(box(.05, .35, .05, -1.02, 1.3, 4.3, 0x555555, -.4), box(.08, .08, .14, -1.02, 1.46, 4.22, 0xb31b1b));
  // driver's seat (right-hand drive)
  P.push(box(.56, .12, .52, -.72, 1.28, 3.86, 0x2f2f33), box(.56, .78, .1, -.72, 1.72, 3.56, 0x2f2f33, -.12), box(.3, .2, .08, -.72, 2.2, 3.5, 0x2f2f33, -.12), box(.1, .4, .1, -.72, 1.02, 3.86, 0x555555));
  // floor pedals
  P.push(box(.1, .03, .2, -.92, .95, 4.95, 0x222222, -.6), box(.12, .03, .22, -.68, .95, 4.95, 0x222222, -.6), box(.1, .03, .2, -.48, .95, 4.95, 0x222222, -.6));
  // rear-view mirror on the header with a small jasmine garland
  P.push(box(.04, .12, .04, 0, 2.66, 5.38, 0x222222), box(.42, .12, .03, 0, 2.56, 5.36, 0x1a1a1a));
  for (let k = 0; k < 9; k++) { const a = (k / 8 - .5) * 2.4; P.push(part(new THREE.SphereGeometry(.022, 6, 4), Math.sin(a) * .18, 2.46 - Math.cos(a) * .1, 5.34, k % 2 ? 0xf6f0dc : 0xf2a100)); }
  // outside: side mirrors and arms
  for (const sx of [1, -1]) P.push(box(.36, .04, .04, sx * 1.42, 2.62, 5.45, 0x222222, 0, sx * .35), box(.04, .5, .04, sx * 1.58, 2.4, 5.55, 0x222222), box(.06, .46, .26, sx * 1.6, 2.25, 5.58, 0x141414));
  busG.add(model(P));
  const mirrorFace = new THREE.MeshLambertMaterial({ color: 0x9fb4c4, emissive: 0x334455 });
  for (const sx of [1, -1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(.22, .4), mirrorFace); m.position.set(sx * 1.565, 2.25, 5.58); m.rotation.y = sx > 0 ? -Math.PI / 2 - .5 : Math.PI / 2 + .5; m.rotation.y = Math.PI + (sx > 0 ? -.45 : .45); busG.add(m); }
  // wipers resting on the windscreen
  bus.wipers = [-1, 1].map(k => { const g = new THREE.Group(); g.position.set(k * .95 + .15, 1.78, 5.545); g.add(model([box(.018, .8, .02, 0, .4, 0, 0x111111)])); busG.add(g); return g; });
  // instrument cluster with live needles
  const dial = canvasTex(512, 256, (x, w, h) => {
    x.fillStyle = '#121212'; x.fillRect(0, 0, w, h);
    const gauge = (cx, max, step, lbl) => {
      x.fillStyle = '#050505'; x.beginPath(); x.arc(cx, 128, 112, 0, 7); x.fill(); x.strokeStyle = '#777'; x.lineWidth = 4; x.stroke();
      x.fillStyle = '#eee'; x.strokeStyle = '#eee'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '700 20px system-ui';
      for (let v = 0; v <= max; v += step / 2) { const a = (225 - 270 * v / max) * Math.PI / 180, big = (v / step) % 1 === 0; x.lineWidth = big ? 4 : 2;
        x.beginPath(); x.moveTo(cx + Math.cos(a) * 104, 128 - Math.sin(a) * 104); x.lineTo(cx + Math.cos(a) * (big ? 86 : 94), 128 - Math.sin(a) * (big ? 86 : 94)); x.stroke();
        if (big) x.fillText(String(v), cx + Math.cos(a) * 68, 128 - Math.sin(a) * 68); }
      x.font = '600 15px system-ui'; x.fillStyle = '#ffb300'; x.fillText(lbl, cx, 178);
    };
    gauge(128, 80, 20, 'km/h'); gauge(384, 4, 1, 'rpm ×1000');
    x.fillStyle = '#1aff6a'; x.beginPath(); x.arc(256, 40, 9, 0, 7); x.fill(); x.fillStyle = '#ff3b30'; x.beginPath(); x.arc(256, 216, 7, 0, 7); x.fill();
  });
  const cl = new THREE.Group(); cl.position.set(-.72, 1.9, 4.86); cl.rotation.set(.45, Math.PI, 0); busG.add(cl);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(.6, .3), new THREE.MeshBasicMaterial({ map: dial, color: 0xdddddd })); cl.add(face);
  const nd = (x) => { const m = new THREE.Mesh(new THREE.BoxGeometry(.006, .1, .004).translate(0, .045, 0), new THREE.MeshBasicMaterial({ color: 0xff5a1f })); m.position.set(x, 0, .004); cl.add(m); return m; };
  bus.needle = nd(-.15); bus.tacho = nd(.15);
  // steering wheel: tilted column, rim, three spokes, hub
  const sg = new THREE.Group(); sg.position.set(-.72, 1.9, 4.55); sg.rotation.x = .85; busG.add(sg);
  sg.add(model([cyl(.035, .045, .6, 0, 0, .3, 0x1a1a1a, Math.PI / 2), cyl(.09, .09, .12, 0, 0, .58, 0x222222, Math.PI / 2)]));
  const spin = new THREE.Group(); sg.add(spin); bus.swSpin = spin;
  const rim = new THREE.TorusGeometry(.27, .027, 8, 32); const sp = [part(rim, 0, 0, 0, 0x151515), cyl(.07, .07, .05, 0, 0, .01, 0x2a2a2a, Math.PI / 2), box(.06, .02, .02, 0, 0, -.018, 0xb88a2a)];
  for (const a of [-Math.PI / 2, Math.PI * .06, Math.PI * .94]) sp.push(box(.035, .22, .018, Math.cos(a) * .15, Math.sin(a) * .15, 0, 0x202020, 0, 0, a - Math.PI / 2));
  spin.add(model(sp));
  bus.eye = new THREE.Vector3(-.72, 2.28, 3.92);
}
// ---------- damage: dents, scrapes, cracked glass, smoke ----------
const dentTex = canvasTex(128, 128, (x) => {
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(20,18,16,.75)'); g.addColorStop(.55, 'rgba(60,55,50,.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); x.strokeStyle = 'rgba(200,200,200,.75)'; x.lineWidth = 2;
  for (let i = 0; i < 9; i++) { x.beginPath(); const y = 30 + Math.random() * 68; x.moveTo(14 + Math.random() * 20, y); x.lineTo(90 + Math.random() * 28, y + (Math.random() - .5) * 26); x.stroke(); }
});
const crackTex = canvasTex(256, 256, (x) => {
  x.clearRect(0, 0, 256, 256); x.strokeStyle = 'rgba(235,245,255,.95)'; x.lineWidth = 1.6; const cx = 128, cy = 128;
  for (let i = 0; i < 14; i++) { let a = i / 14 * Math.PI * 2 + Math.random() * .3, r = 0, px = cx, py = cy; x.beginPath(); x.moveTo(px, py);
    while (r < 125) { r += 10 + Math.random() * 18; a += (Math.random() - .5) * .5; px = cx + Math.cos(a) * r; py = cy + Math.sin(a) * r; x.lineTo(px, py); } x.stroke(); }
  for (const r of [18, 42, 75]) { x.beginPath(); for (let k = 0; k <= 14; k++) { const a = k / 14 * Math.PI * 2, rr = r * (.8 + Math.random() * .4); k ? x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr) : x.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } x.stroke(); }
});
const decals = [], smoke = [];
const dentMat = new THREE.MeshLambertMaterial({ map: dentTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const crackMat = new THREE.MeshBasicMaterial({ map: crackTex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
const smokeMat = new THREE.MeshBasicMaterial({ color: 0x3a3a3a, transparent: true, opacity: .5, depthWrite: false });
const smokeGeo = new THREE.IcosahedronGeometry(.5, 0);
function addDecal(mat, w, h, x, y, z, ry) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.y = ry; m.rotation.z = rnd() * 6.28; busG.add(m); decals.push(m);
  if (decals.length > 24) { const o = decals.shift(); busG.remove(o); o.geometry.dispose(); }
}
function damage(sp, hit) {
  if (riders.length) bus.rating = Math.max(1, bus.rating - Math.min(.5, sp * .04));
  const amt = hit.k === 'e' ? 0 : Math.min(45, sp * (hit.k === 'p' ? .9 : hit.k === 'v' ? 2.6 : hit.k === 'o' ? OBK[hit.ok] ?? 3 : hit.k === 'w' ? 3.2 : 3.4));
  bus.dmg = Math.min(100, bus.dmg + amt);
  if (VP.k !== 'bus') return; // dents and cracks are drawn on the bus body
  const { lx, lz } = hit, sz = .5 + Math.min(1.1, sp * .07);
  const y = .7 + rnd() * .9;
  if (lz > 5.2) { addDecal(dentMat, sz, sz, clamp(lx, -1.1, 1.1), y, 5.56, 0); if (sp > 3 || bus.dmg > 30) addDecal(crackMat, .9 + sp * .05, .8, clamp(lx, -.9, .9) * .8, 2.15, 5.555, 0); }
  else if (lz < -5.2) addDecal(dentMat, sz, sz, clamp(lx, -1.1, 1.1), y, -5.56, Math.PI);
  else { const side = lx >= 0 ? 1 : -1; addDecal(dentMat, sz * 1.6, sz, side * 1.262, y, clamp(lz, -5.2, 5.2), side * Math.PI / 2); if (bus.dmg > 45 && rnd() < .6) addDecal(crackMat, .8, .8, side * 1.258, 2.18, clamp(lz + (rnd() - .5), -5, 5), side * Math.PI / 2); }
  const what = { v: 'another vehicle', o: 'an obstacle', b: 'a building', e: 'the edge of the map', w: 'the bridge wall' }[hit.k];
  if (bus.dmg >= 100 && !bus.broken) { bus.broken = true; toast('The bus has broken down. Press R or Reset bus to repair it'); }
  else toast(`Crash into ${what}! Damage ${Math.round(bus.dmg)}%`);
  drawDamage();
}
function drawDamage() {
  const d = Math.round(bus.dmg); $('dmg').textContent = bus.broken ? d + '% · broken down, R to repair' : d + '%'; $('dmgbar').style.width = d + '%';
  $('dmgbar').style.background = d < 35 ? '#3fbf6a' : d < 70 ? '#f5b800' : '#e23b2e';
}
function updateDamageFx(dt) {
  if (bus.dmg > 55 && smoke.length < 26 && rnd() < dt * (bus.dmg / 12)) {
    const m = new THREE.Mesh(smokeGeo, smokeMat.clone()); const p = W(rnd() - .5, 1.9, 5.3); m.position.copy(p).multiplyScalar(1 / S); m.userData.t = 0; m.material.color.setHex(bus.dmg > 85 ? 0x222222 : 0x6a6a6a); root.add(m); smoke.push(m);
  }
  for (let i = smoke.length - 1; i >= 0; i--) { const m = smoke[i]; m.userData.t += dt; const t = m.userData.t; m.position.y += dt * 1.6; m.position.x += dt * .4; m.scale.setScalar(1 + t * 1.8); m.material.opacity = Math.max(0, .5 - t * .2);
    if (t > 2.5) { root.remove(m); m.material.dispose(); smoke.splice(i, 1); } }
}
function repairBus() {
  for (const m of decals) { busG.remove(m); m.geometry.dispose(); } decals.length = 0;
  bus.dmg = 0; bus.broken = false; bus.sunk = false; bus.sink = 0; drawDamage();
  if (bus.doorOpen) setDoor(false);
  placeOnNearestRoad();
}
function placeOnNearestRoad() { // the bus is put on the nearest clear spot of a proper road (not a lane or a flyover deck), in the left lane, facing the way it was nearly facing
  if (bus.susp) bus.susp.y = null;
  let best = null; const cands = []; const hx = Math.sin(bus.h), hz = Math.cos(bus.h);
  for (const pass of [2, 3]) { for (const r of roadsP) { if (r.br || r.cls > pass || r.w < 4.5) continue;
      for (let i = 0; i + 1 < r.p.length; i++) { const a = r.p[i], b = r.p[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz; if (L2 < 1) continue;
        const t = clamp(((bus.x - a[0]) * dx + (bus.z - a[1]) * dz) / L2, .05, .95), px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(px - bus.x, pz - bus.z);
        if (d > 220 || elevAt(px, pz) > .2) continue;
        const L = Math.sqrt(L2); let tx = dx / L, tz = dz / L; if (!r.ow && tx * hx + tz * hz < 0) { tx = -tx; tz = -tz; } // one-way roads only the legal way
        const off = r.ow ? 0 : laneBase(r), x = px + tz * off, z = pz - tx * off;
        if (!inBuilding(x, z)) cands.push({ d, x, z, h: Math.atan2(tx, tz) });
        for (const k of [-7, 7]) { const t2 = t + k / L; if (t2 > .02 && t2 < .98) { const qx = a[0] + dx * t2 + tz * off, qz = a[1] + dz * t2 - tx * off; cands.push({ d: Math.hypot(qx - bus.x, qz - bus.z), x: qx, z: qz, h: Math.atan2(tx, tz) }); } } } }
    cands.sort((p, q) => p.d - q.d); for (const c of cands.slice(0, 400)) if (!inBuilding(c.x, c.z) && !busHits(c.x, c.z, c.h) && !pedNear(c.x, c.z, c.h, 1) && !pedNear(c.x, c.z, c.h, 1, -1)) { best = c; break; }
    if (best && best.d < 80) break; cands.length = 0; }
  if (best) Object.assign(bus, { x: best.x, z: best.z, h: best.h }); else resetBus(clamp(projectD(bus.x, bus.z, bus.rdir).s, 0, RLEN));
  Object.assign(bus, { v: 0, steer: 0, hand: 0, yaw: 0, roll: 0 });
}
function resetBus(s) {
  const [x, z, tx, tz] = alongD(s, bus.rdir), d = bus.rdir;
  const off = 2.4; bus.x = x + tz * off * d; bus.z = z - tx * off * d; bus.h = Math.atan2(tx * d, tz * d); bus.v = 0; bus.steer = 0; bus.hand = 0; bus.yaw = 0; bus.spin = 0; bus.roll = 0; bus.sunk = false; bus.sink = 0;
}
function busDoorWorld() { const lx = 1.6, lz = 2.9, c = Math.cos(bus.h), s = Math.sin(bus.h); return [bus.x + lx * c + lz * s, bus.z - lx * s + lz * c]; }
// people in or just ahead of the bus's footprint (not the ones stepping on/off at the door)
function sideOut(p, h, x, z, extra) { const c = Math.cos(h), s = Math.sin(h), dx = p.x - x, dz = p.z - z, lx = dx * c - dz * s, sd = lx >= 0 ? 1 : -1, need = VP.hw + .35 + extra - Math.abs(lx); p.x += c * sd * need; p.z -= s * sd * need; return sd; }
function stepAside(p, h, x, z) { sideOut(p, h, x, z, .35); } // a slow bus: the person hops out of the way
function knockPed(p, sp, h, x, z) { // a fast bus: the person is thrown to the side, lies there a moment, then gets up and goes on
  if (p.mode === 'police' || p.mode === 'down') return; const sd = sideOut(p, h, x, z, .6 + Math.min(1.5, sp * .12));
  p.prevMode = p.mode; p.mode = 'down'; p.t = 0; p.hitX = x; p.hitZ = z; p.fallDir = -1; p.h = h + sd * Math.PI / 2; p.v = 0; p.umb = false; p.phone = false;
}
function pedNear(x, z, h, ahead, dir = 1) {
  const c = Math.cos(h), s = Math.sin(h);
  for (const p of peds) {
    if (p.mode === 'hide' || p.inBus || p.mode === 'board' || p.mode === 'return' || p.mode === 'down' || p.mode === 'police' || (p.mode === 'leave' && p.t < 4)) continue;
    const dx = p.x - x, dz = p.z - z; if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const hl = VP.len / 2 + .35, lz0 = Math.min(1, VP.len / 4); if (Math.abs(lx) < VP.hw + .35 && (dir > 0 ? lz > lz0 && lz < hl + ahead : lz < -lz0 && lz > -hl - ahead)) return p;
  }
  return null;
}
let pedWarn = 0;
// nearest vehicle ahead in the bus's path: { gap (bumper to bumper, m), v (its speed) }
function leadVehicle(range = 45) {
  const c = Math.cos(bus.h), s = Math.sin(bus.h); let best = null;
  const test = (ox, oz, len, hw, v) => { const dx = ox - bus.x, dz = oz - bus.z; if (Math.abs(dx) > range || Math.abs(dz) > range) return;
    const lx = dx * c - dz * s, lz = dx * s + dz * c, gap = lz - 5.6 - len / 2;
    const reach = 1.3 + hw + .4 + Math.max(0, lz) * Math.abs(bus.yaw) * .5; // look into the curve when turning
    if (lz > 0 && gap < range && Math.abs(lx - lz * lz * bus.yaw / Math.max(2, Math.abs(bus.v)) * .5) < reach && (!best || gap < best.gap)) best = { gap, v, o: cur }; };
  let cur = null;
  for (const v of vehicles) { cur = v; const Q = poseOf(v); test(Q.x, Q.z, v.len, v.hw, v.speed); } cur = null;
  for (const sp of specials) test(sp.x, sp.z, sp.len, 1, sp.v);
  return best;
}
let closeWarn = 0;
// is the bus's lane, shifted sideways by off, free of traffic from t0 to t1 metres ahead (oncoming traffic counts further out)?
function laneVehFree(s0, off, t0, t1) {
  const d = bus.rdir, fx = Math.sin(bus.h), fz = Math.cos(bus.h);
  for (let t = t0; t <= t1; t += 3) { const [x, z, tx, tz] = alongD(clamp(s0 + t * d, 0, RLEN), d), px = x + tz * d * (2.4 + off), pz = z - tx * d * (2.4 + off);
    for (const v0 of vehicles.concat(specials)) { const v = poseOf(v0), dx = v.x - px, dz = v.z - pz; if (Math.abs(dx) > 14 || Math.abs(dz) > 14) continue; if (Math.hypot(dx, dz) < (v.len || 4.6) / 2 + 1.6) return false; } }
  for (const v0 of vehicles.concat(specials)) { const v = poseOf(v0), hv = v.h, dx = v.x - bus.x, dz = v.z - bus.z, al = dx * fx + dz * fz; if (al < 0 || al > t1 + 40) continue;
    const [x, z, tx, tz] = alongD(clamp(s0 + al * d, 0, RLEN), d), px = x + tz * d * (2.4 + off), pz = z - tx * d * (2.4 + off);
    if (Math.cos(hv - bus.h) < -.3 && Math.hypot(v.x - px, v.z - pz) < 2.6) return false; }
  return true;
}
let busSoft = false;
function busHits(x, z, h) {
  const c = Math.cos(h), s = Math.sin(h), walls = CROSS.filter(k => (k.fly || k.main) && x > k.bb[0] - 12 && x < k.bb[2] + 12 && z > k.bb[1] - 12 && z < k.bb[3] + 12), nearDeck = walls.length > 0;
  const e0 = nearDeck ? elevAt(x, z, s, c, true) : 0;
  const wallAt = (wx, wz) => { // only where a barrier is really drawn: mapped flyovers and the main overbridges
    for (const k of walls) { const o = onDeck(k, wx, wz); if (!o || o.past) continue; const hh = k.hAt(o.s), oc = onDeck(k, x, z), onIt = oc && !oc.past && oc.d < k.w / 2 && Math.abs(k.hAt(oc.s) - e0) < 1;
      if (o.d < k.w / 2 - .1 && hh - e0 > 1.6 && hh - e0 < 4.6 && !onIt && Math.abs(s * o.ux + c * o.uz) < .85) return true; // the side of a ramp, too low to pass under
      if (o.d > k.w / 2 + .05 && o.d < k.w / 2 + 1.2 && onIt && hh > 2.2 && e0 - elevAt(wx, wz, s, c, true) > 1.6) return true; } // the crash barrier at the deck edge
    return false; };
  const HW = VP.hw - .05, HL = VP.len / 2 - .15;
  for (const [lx, lz] of [[HW, HL], [-HW, HL], [HW, -HL], [-HW, -HL], [HW, 0], [-HW, 0], [0, HL + .1], [HW, HL / 2], [-HW, HL / 2], [HW, -HL / 2], [-HW, -HL / 2]]) {
    const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c;
    if (inBuilding(wx, wz)) return { k: 'b', lx, lz };
    if (nearDeck && wallAt(wx, wz)) return { k: 'w', lx, lz };
    if (wx < bounds[0] + 2 || wx > bounds[2] - 2 || wz < bounds[1] + 2 || wz > bounds[3] - 2) return { k: 'e', lx, lz };
  }
  const loc = (ox, oz) => { const dx = ox - x, dz = oz - z; return [dx * c - dz * s, dx * s + dz * c]; };
  const me = { x, z, h, len: VP.len, hw: VP.hw };
  for (const v0 of vehicles.concat(specials, locals, wildSolid)) { if (v0.local && v0.ri < 0) continue; const v = poseOf(v0); if (Math.abs(v.x - x) > 15 || Math.abs(v.z - z) > 15) continue;
    if (obbHit(me, { x: v.x, z: v.z, h: v.h, len: v.len || 4.6, hw: v.hw || 1 }, 0)) { const [lx, lz] = loc(v.x, v.z); return { k: 'v', veh: v0, vh: v.h, lx: clamp(lx, -VP.hw, VP.hw), lz: clamp(lz, -VP.len / 2, VP.len / 2) }; } }
  const ci = Math.floor(x / BCELL), cj = Math.floor(z / BCELL);
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const [ox, oz, r, kind] of oHash.get(hk(i, j)) || []) {
    const [lx, lz] = loc(ox, oz); if (Math.abs(lx) < VP.hw + r && Math.abs(lz) < VP.len / 2 + r) { if (kind === 'S') { busSoft = true; continue; } return { k: 'o', ok: kind || 'H', ox, oz, r, lx: clamp(lx, -VP.hw, VP.hw), lz: clamp(lz, -VP.len / 2, VP.len / 2) }; }
  }
  for (const o of dynObs) { if (!o.on || Math.abs(o.x - x) > 12 || Math.abs(o.z - z) > 12) continue; const [lx, lz] = loc(o.x, o.z); // gate booms, roadworks drums, processions
    if (Math.abs(lx) < VP.hw + o.r && Math.abs(lz) < VP.len / 2 + o.r) return { k: 'o', ok: o.kind, ox: o.x, oz: o.z, r: o.r, lx: clamp(lx, -VP.hw, VP.hw), lz: clamp(lz, -VP.len / 2, VP.len / 2) }; }
  return null;
}
const keys = {}; const touch = { l: 0, r: 0, g: 0, b: 0 };
function nextStopInfo(ps) {
  const list = stops.filter(s => s.dir === bus.rdir); if (bus.rdir < 0) list.reverse();
  for (const st of list) { const ds = (st.s - ps) * bus.rdir; if (ds > -6 && !bus.served.has(st.key)) return { st, ds }; }
  return null;
}
function updateBus(dt) {
  let thr = 0, brk = 0, st = 0;
  const pr = projectD(bus.x, bus.z, bus.rdir);
  const ns = nextStopInfo(pr.s);
  if (bus.auto) {
    if (bus.turn > 0) { // terminal U-turn
      bus.turn -= dt; bus.h += Math.PI / 4 * dt; bus.v = 2; const f = 1 - bus.turn / 4;
      if (bus.turn <= 0) { resetBus(bus.rdir > 0 ? 0 : RLEN); resetBus(clamp(pr.s, 0, RLEN)); }
    } else {
      const look = 12 + Math.abs(bus.v) * 1.1;
      const [tx0, tz0, ttx, ttz] = alongD(clamp(pr.s + look * bus.rdir, 0, RLEN), bus.rdir);
      const sbB = specials.length ? specialBehind(bus.x, bus.z, bus.h, 90) : null; bus.yo = (bus.yo || 0) + ((sbB ? 1.8 : 0) - (bus.yo || 0)) * Math.min(1, dt * 1.2);
      // look ahead for obstacles in the lane: steer round them if the space beside is clear, else brake and wait
      const base = bus.yo, blk = laneBlocked(pr.s, base + (bus.ao || 0), 6, 34);
      if (blk !== null) { let found = null; for (const c of [-1.6, -2.6, -3.4]) if (laneBlocked(pr.s, base + c, 4, blk + 14) === null) { found = c; break; } bus.aoT = found ?? (bus.ao || 0); bus.obsStop = found === null ? blk : null; }
      else { bus.obsStop = null; if (!bus.passing && laneBlocked(pr.s, base, 4, 20) === null) bus.aoT = 0; }
      // overtake a stopped vehicle (not one queuing at a signal) when the lane to the right is clear
      const ld = leadVehicle(30);
      if (ld && ld.o && ld.v < .5 && ld.gap < 16 && !ld.o.queued && Math.abs(bus.v) < 1.5 && !bus.doorOpen) bus.leadWait = (bus.leadWait || 0) + dt; else bus.leadWait = 0;
      if (bus.leadWait > 2.5 && !bus.passing) for (const c of [-3, -3.6]) if (laneVehFree(pr.s, base + c, -4, ld.gap + ld.o.len + 12) && laneBlocked(pr.s, base + c, 4, ld.gap + 20) === null) { bus.aoT = c; bus.passing = true; bus.passT = 0; toast('Overtaking'); break; }
      if (bus.passing) { bus.passT += dt; if (bus.passT > 3 && laneVehFree(pr.s, base, -9, 10) && laneBlocked(pr.s, base, 4, 20) === null) { bus.passing = false; bus.aoT = 0; } }
      bus.ao = (bus.ao || 0) + ((bus.aoT || 0) - (bus.ao || 0)) * Math.min(1, dt * .9);
      const d = bus.rdir, off = 2.4 + bus.yo + bus.ao, gx = tx0 + ttz * d * off, gz = tz0 - ttx * d * off;
      const want = Math.atan2(gx - bus.x, gz - bus.z); st = clamp(wrapA(want - bus.h) * 1.7, -1, 1);
      let target = sbB ? 3 : 12;
      const [, , ax, az] = alongD(clamp(pr.s + 25 * d, 0, RLEN), d); const [, , bx, bz] = alongD(pr.s, d);
      const bend = Math.abs(wrapA(Math.atan2(ax, az) - Math.atan2(bx, bz))); target = Math.min(target, 12 - bend * 9);
      if (ns) {
        const off = riders.filter(p => p.dest === ns.st && p.mode === 'ride').length, wait = ns.st.wait.filter(p => p.mode === 'wait').length;
        const need = off > 0 || (wait > 0 && riders.length < CAP);
        if (!need) { if (ns.ds < 3) bus.served.add(ns.st.key); }
        else if (!bus.doorOpen) { const stopAt = ns.ds - 1; if (stopAt < 45) bus.indL = .5; target = Math.min(target, Math.max(0, Math.sqrt(Math.max(0, 2 * 1.6 * stopAt))));
          if (stopAt < 2.5 && Math.abs(bus.v) < .4) { setDoor(true); bus.dwell = 0; target = 0; } }
      }
      { const hd = humpAhead(bus.x, bus.z, Math.sin(bus.h), Math.cos(bus.h), 40); if (hd !== null) target = Math.min(target, 2.5 + Math.max(0, hd - 8) * .35); } // ease over speed humps
      if (pedNear(bus.x, bus.z, bus.h, 3 + bus.v * bus.v / 4)) target = 0; // brake for people crossing
      if (bus.obsStop != null) { target = Math.min(target, Math.sqrt(2 * 2.5 * Math.max(0, bus.obsStop - 7.5))); // something solid ahead and no way round
        if (Math.abs(bus.v) < .2 && (bus.obsWait = (bus.obsWait || 0) + dt) > 8) { bus.obsWait = 0; resetBus(clamp(pr.s + (bus.obsStop + 10) * bus.rdir, 0, RLEN)); toast('Autopilot found a clear path'); } } else bus.obsWait = 0;
      if (Math.abs(bus.ao || 0) > .3 && !bus.passing) target = Math.min(target, 5); // creep past the obstacle
      if (bus.passing) target = Math.min(target, Math.abs((bus.ao || 0) - bus.aoT) > .8 ? 3.5 : 8);
      const lead = leadVehicle(); if (lead) target = Math.min(target, Math.max(0, Math.sqrt(2 * 2.2 * Math.max(0, lead.gap - 3)) + Math.min(lead.v, 12) * .6 - 1)); // keep a safe gap
      if (bus.doorOpen) { bus.dwell += dt; target = 0;
        const busy = peds.some(p => p.mode === 'board' || p.mode === 'inside' || p.mode === 'exiting');
        if ((bus.dwell > 3 && !busy) || bus.dwell > 25) { setDoor(false); } }
      const endDist = bus.rdir > 0 ? RLEN - pr.s : pr.s;
      if (!ns && endDist < 12) { target = 0; if (Math.abs(bus.v) < .3) { bus.rdir = -bus.rdir; bus.served.clear(); bus.turn = 4; toast(bus.rdir > 0 ? 'Turning back towards Palayam' : 'Turning back towards East Fort'); setDest(); } }
      const fx = Math.sin(bus.h), fz = Math.cos(bus.h);
      for (const v of vehicles) { const dx = v.x - bus.x, dz = v.z - bus.z; if (Math.abs(dx) > 30 || Math.abs(dz) > 30) continue; const al = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx); if (al > 0 && al < 9 + v.len / 2 + bus.v * 1.1 && lat < 2.4) target = 0; }
      for (const p of peds) { if (p.mode !== 'walk') continue; const dx = p.x - bus.x, dz = p.z - bus.z; if (Math.abs(dx) > 12 || Math.abs(dz) > 12) continue; const al = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx); if (al > 0 && al < 9 && lat < 1.8) target = 0; }
      for (const sg of signals) { if (!sg.onRoute) continue; const dsl = (sg.s - pr.s) * bus.rdir - 11, stt = sigState(sg, 0);
        if ((stt === 'fa' || stt === 'fr') && dsl > -4 && dsl < 30) target = Math.min(target, stt === 'fa' ? 5 : 2.2);
        else if (stt !== 'g' && dsl > -2 && dsl < 45 && !(stt === 'a' && dsl < bus.v * bus.v / 6)) target = Math.min(target, Math.sqrt(2 * 2.5 * Math.max(0, dsl))); }
      if (bus.doorOpen) target = 0;
      target *= 1 - rainAmt * .25; if (bus.v < target) thr = clamp((target - bus.v) * .6, 0, 1); else brk = clamp((bus.v - target) * .5, 0, 1);
    }
  } else {
    thr = (keys.KeyW || keys.ArrowUp || touch.g) && !bus.broken && !bus.sunk ? 1 : 0; brk = (keys.KeyS || keys.ArrowDown || touch.b) ? 1 : 0;
    st = ((keys.KeyA || keys.ArrowLeft || touch.l) ? 1 : 0) - ((keys.KeyD || keys.ArrowRight || touch.r) ? 1 : 0);
    if (keys.Space) { bus.v *= Math.pow(.05, dt); }
    if (FOOT.exitReq) { thr = 0; brk = 1; } // F at speed: pull up, then get out
  }
  if (bus.turn > 0 && bus.auto) { /* handled above */ }
  else {
    if (bus.doorOpen) { bus.v *= Math.pow(.01, dt); thr = 0; }
    if (bus.susp?.air) { thr = 0; brk = 0; } // wheels off the ground: nothing to push or brake against
    if (thr) { if (bus.v < -.2) bus.v += 7 * dt; else bus.v += VP.acc * thr * dt * (1 - bus.v / (VP.vmax * (1 - bus.dmg / 160))); } // tops out near 90 km/h
    if (brk) { if (bus.v > .2) bus.v -= 7 * brk * dt; else if (!bus.auto) bus.v = Math.max(-4, bus.v - 2 * dt); else bus.v = Math.max(0, bus.v - 7 * dt); }
    if (!thr && !brk) bus.v -= Math.sign(bus.v) * Math.min(Math.abs(bus.v), (.35 + Math.abs(bus.v) * .03) * dt);
    if (!bus.sunk) { const fx = Math.sin(bus.h), fz = Math.cos(bus.h), ha = VP.wb / 2 + .2; // gravity along the slope: hills, flyover ramps and bridge approaches
      const gr = TERR ? (terrH(bus.x + fx * 2, bus.z + fz * 2) - terrH(bus.x - fx * 2, bus.z - fz * 2)) / 4 : 0; bus.grade = gr;
      const gR = (elevAt(bus.x + fx * ha, bus.z + fz * ha, fx, fz, true) - elevAt(bus.x - fx * ha, bus.z - fz * ha, fx, fz, true)) / (2 * ha), G = gr + clamp(gR, -.3, .3);
      const held = (brk && Math.abs(bus.v) < .5) || keys.Space || (Math.abs(G) < .04 && Math.abs(bus.v) < .3); // brakes, the handbrake, or too gentle a slope to start rolling
      if (!held && !bus.susp?.air) bus.v -= 9.8 * G * dt * .85; }
    // 1. hands on the wheel: keys move the wheel gradually, so a tap gives a small correction and holding gives full lock
    if (!bus.auto) {
      const back = st === 0 || Math.sign(st) !== Math.sign(bus.hand);
      const R = VP.st[1], rate = st === 0 ? R * 1.6 + Math.abs(bus.v) * .08 : back ? R * 2.2 : R; // self-centres when released, faster at speed; light vehicles steer quicker
      bus.hand += clamp(st - bus.hand, -rate * dt, rate * dt);
    } else bus.hand = clamp(st, -1, 1);
    // 2. less lock at speed, like a real heavy bus
    const spd = Math.abs(bus.v), maxSt = VP.st[0] / (1 + spd * spd * VP.st[3]);
    let tgt = bus.hand * maxSt;
    if (bus.dmg > 40) tgt += (Math.sin(performance.now() / 1400) * .01 + .012) * (bus.dmg / 100); // bent steering pulls a little
    // 3. the road wheels follow at a limited rate, slower at speed
    const slew = (bus.auto ? Math.max(1.6, VP.st[2]) : VP.st[2]) / (1 + spd * .05);
    bus.steer += clamp(tgt - bus.steer, -slew * dt, slew * dt);
    // 4. turning rate limited by tyre grip, with a little body inertia
    let yawT = bus.susp?.air ? bus.yaw : bus.v / VP.wb * Math.tan(bus.steer);
    const hb = keys.Space && spd > 4 && !bus.auto, grip = VP.st[4] * (hb ? .55 : 1) * (1 - rainAmt * .25) * clamp(1 + (bus.susp?.p || 0) * 3, .82, 1.2); /* weight on the front wheels under braking turns the car in, lifting off them under power pushes it wide */ // the handbrake locks the rear wheels: less grip, the back steps out
    bus.skid = hb ? 1 : 0; if (spd > .5) { const lim = grip / spd, over = Math.abs(yawT) - lim; if (over > .05 * lim) bus.skid = Math.max(bus.skid, clamp(over / lim * 3, 0, 1)); if (over > 0) { yawT = Math.sign(yawT) * lim; bus.v -= Math.sign(bus.v) * Math.min(spd, over * spd * .35 * dt); } } // past the tyres' grip: the vehicle runs wide and scrubs speed
    if (hb) bus.spin = clamp((bus.spin || 0) + bus.steer * spd * .22 * dt * Math.sign(bus.v), -1.4, 1.4); // a handbrake turn
    bus.yaw += (yawT - bus.yaw) * Math.min(1, dt * VP.st[5]);
    bus.spin = (bus.spin || 0) * Math.pow(.08, dt); const nh = bus.h + (bus.yaw + bus.spin) * dt;
    const nx = bus.x + Math.sin(nh) * bus.v * dt, nz = bus.z + Math.cos(nh) * bus.v * dt;
    busSoft = false; const hit = busHits(nx, nz, nh);
    if (busSoft && Math.abs(bus.v) > 1.5) bus.v *= 1 - Math.min(.5, dt * 2.2); // pushing through bushes and hedges
    if (hit && bus.auto) { bus.autoStuck = (bus.autoStuck || 0) + dt; if (bus.autoStuck > 4) { bus.autoStuck = 0; resetBus(clamp(pr.s + 12 * bus.rdir, 0, RLEN)); toast('Autopilot found a clear path'); } } else bus.autoStuck = 0;
    pedWarn -= dt; closeWarn -= dt;
    if (bus.v > 4 && closeWarn < 0) { const ld = leadVehicle(30); if (ld && ld.gap < (bus.v - ld.v) * 1.6 + 2) { closeWarn = 3; toast('Brake! Vehicle ahead'); } }
    const stuckIn = hit && busHits(bus.x, bus.z, bus.h); // already overlapping something (a car pulled into the bus, a bad spawn): let it drive out
    const pp = !hit || stuckIn ? pedNear(nx, nz, nh, .4, Math.sign(bus.v)) : null;
    if (pp && Math.abs(bus.v) > .05) { const sp = Math.abs(bus.v);
      if (sp > 2.2) { knockPed(pp, sp, nh, nx, nz); bus.shake = .15 + Math.min(.3, sp * .03); thud(); damage(sp, { k: 'p', lx: 0, lz: VP.len / 2 * Math.sign(bus.v) }); bus.rating = Math.max(1, bus.rating - .6); bus.v *= .55; }
      else { stepAside(pp, nh, nx, nz); bus.v *= .6; }
      bus.x = nx; bus.z = nz; bus.h = nh;
    }
    else if (stuckIn) { bus.x = nx; bus.z = nz; bus.h = nh; bus.v = clamp(bus.v, -2, 2); }
    else if (hit) { // the crash follows what was hit: the push back along the contact's normal, a scrape along it, a spin from an off-centre blow
      const c = Math.cos(nh), sn = Math.sin(nh), cx = nx + hit.lx * c + hit.lz * sn, cz = nz - hit.lx * sn + hit.lz * c; // the contact point on the body
      let gx = 0, gz = 0; // normal: from what was hit towards the vehicle
      if (hit.k === 'o') { gx = cx - hit.ox; gz = cz - hit.oz; }
      else if (hit.k === 'v') { const o = poseOf(hit.veh); gx = nx - o.x; gz = nz - o.z; }
      else { for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2, px = cx + Math.sin(a) * 1.6, pz = cz + Math.cos(a) * 1.6; if (!inBuilding(px, pz) && !(hit.k === 'w' && busHits(px, pz, nh))) { gx += Math.sin(a); gz += Math.cos(a); } } }
      let gl = Math.hypot(gx, gz); if (gl < 1e-3) { gx = -Math.sin(nh) * Math.sign(bus.v || 1); gz = -Math.cos(nh) * Math.sign(bus.v || 1); gl = 1; } gx /= gl; gz /= gl;
      let ovx = 0, ovz = 0; if (hit.k === 'v') { const o = hit.veh, ov = o.speed ?? o.v ?? 0, oh = hit.vh ?? o.h; ovx = Math.sin(oh) * ov; ovz = Math.cos(oh) * ov; }
      const vx = Math.sin(nh) * bus.v - ovx, vz = Math.cos(nh) * bus.v - ovz, vn = vx * gx + vz * gz, impact0 = Math.max(0, -vn); let impact = impact0; // closing speed along the normal
      const kind = hit.k === 'o' ? hit.ok : hit.k, E = { H: .22, C: .3, M: .12, A: .08, b: .2, w: .3, v: .35, e: .1 }[kind] ?? .2, F = kind === 'M' || kind === 'A' ? .7 : .82; // bounce, and scrape friction
      const min = kind === 'M' || kind === 'A' ? 2 : 1.2;
      let rx, rz, dmgK = 1;
      if (hit.k === 'v') { // two vehicles: the impulse is shared by weight, so a lorry shoves a car aside and a car bounces off a bus
        const o = hit.veh, m1 = VP.mass, m2 = massOf(o), J = 1.25 * impact / (1 / m1 + 1 / m2), mu = m1 * m2 / (m1 + m2), tX = vx - vn * gx, tZ = vz - vn * gz, fr = .35;
        rx = vx + ovx + gx * J / m1 - tX * fr * mu / m1; rz = vz + ovz + gz * J / m1 - tZ * fr * mu / m1;
        const Q = poseOf(o), r2x = cx - Q.x, r2z = cz - Q.z, w = clamp(-(r2z * gx - r2x * gz) * J / m2 * .12 / Math.max(1, (o.len || 4) * .4), -2.5, 2.5);
        const kx = ovx - gx * J / m2 + tX * fr * mu / m2, kz = ovz - gz * J / m2 + tZ * fr * mu / m2;
        if (o.speed !== undefined) { o.speed = 0; if (impact > .5) o.kn = { vx: kx, vz: kz, w, t: .4 }; } else if (o.v !== undefined) o.v = Math.max(0, o.v - impact * m1 / (m1 + m2));
        const fresh = !(o.crashT > performance.now() - 700); o.crashT = performance.now(); if (!fresh) { impact *= .25; } // one crash counts once, not on every touching frame
        const hurt = impact * m1 / (m1 + m2) * 2; o.dmg = (o.dmg || 0) + hurt; o.hitT = Math.max(o.hitT || 0, o.dmg > 30 ? 45 : 3 + hurt * .5); // a badly damaged car stays where it is
        if (hurt > 1.5 && fresh) dentOn(o, Q, cx, cz, hurt);
        dmgK = clamp(2 * m2 / (m1 + m2), .15, 1.6); }
      else { const tx = (vx - vn * gx) * F, tz = (vz - vn * gz) * F; rx = tx + gx * impact * E + ovx; rz = tz + gz * impact * E + ovz; } // the velocity after the hit
      if (impact > min) { bus.shake = .2 + Math.min(.5, impact * .04 * Math.min(1.5, dmgK)) * (kind === 'M' ? .6 : 1); thud(); damage(impact * dmgK, hit); }
      const hx = Math.sin(bus.h), hz = Math.cos(bus.h); bus.v = rx * hx + rz * hz;
      const rxw = cx - nx, rzw = cz - nz; bus.spin = clamp((bus.spin || 0) + (rzw * gx - rxw * gz) * impact * .09 / Math.max(1.5, VP.len * .45), -1.6, 1.6); // an off-centre blow turns the vehicle
      if (impact < Math.hypot(vx, vz) * .75 && Math.abs(bus.v) > 1) { const want = Math.atan2(rx * Math.sign(bus.v), rz * Math.sign(bus.v)), d = wrapA(want - bus.h); bus.h += clamp(d, -.06, .06); } // a glancing hit: the vehicle swings along the wall
      for (const f of [1, .5]) { const px = bus.x + rx * dt * f + gx * .04, pz = bus.z + rz * dt * f + gz * .04; if (!busHits(px, pz, bus.h)) { bus.x = px; bus.z = pz; break; } } // and slides along it
    }
    else { bus.x = nx; bus.z = nz; bus.h = nh; }
  }
  // which way are we going along the route? (manual driving can turn round anywhere)
  if (!bus.auto && Math.abs(bus.v) > 1 && pr.d < 30) { const [, , tx, tz] = along(route, rcum, pr.s), dot = (Math.sin(bus.h) * tx + Math.cos(bus.h) * tz) * Math.sign(bus.v);
    const nd = dot > .4 ? 1 : dot < -.4 ? -1 : bus.rdir; if (nd !== bus.rdir) { bus.rdir = nd; bus.served.clear(); setDest(); toast(nd > 0 ? 'Now heading to Palayam' : 'Now heading to East Fort'); } }
  // stops: alighting first, then boarding
  for (const s of stops) {
    const d = Math.hypot(s.x - bus.x, s.z - bus.z), near = d < 22 && s.dir === bus.rdir;
    if (near && bus.doorOpen && Math.abs(bus.v) < .6) {
      if (!s.opened) { s.opened = true; s.rung = false; bus.served.add(s.key); let k = 0;
        for (const p of riders) if (p.mode === 'ride' && p.dest === s) startExit(p, k++);
        if (k) toast(`${k} passenger${k > 1 ? 's' : ''} getting off at ${s.name}`); }
      if (!riders.some(p => p.mode === 'exiting' && p.dest === s)) {
        let room = CAP - riders.length - peds.filter(q => q.mode === 'board').length;
        for (const p of s.wait) if (p.mode === 'wait' && room > 0) { p.mode = 'board'; p.t = 0; room--; }
      }
    }
    if (d > 30) { s.opened = false; s.timer += dt; const dem = dayProf(hourNow(), DEMAND) * (isSunday() ? .7 : 1); if (s.timer > 25 / Math.max(.15, dem) && s.wait.length < 2 + Math.round(dem * 3) && d > 80) { s.timer = 0; const n = Math.round((1 + rnd() * 3) * dem); if (n > 0) spawnWaiting(s, n); } }
  }
  // traffic lights on the route: warn when running a red
  let sigTxt = '';
  for (const sg of signals) { if (!sg.onRoute) continue; const ds = (sg.s - pr.s) * bus.rdir, stt = sigState(sg, 0);
    if (sg.prev !== null && sg.prev > 0 && ds <= 0 && pr.d < 25 && stt === 'r' && Math.abs(bus.v) > 2 && !bus.auto) { bus.rating = Math.max(1, bus.rating - .4); toast(`You ran a red light at ${sg.name}!`); thud(); }
    sg.prev = ds; if (ds > 0 && ds < 160 && !sigTxt) sigTxt = `${sg.name} signal ${{ g: 'green', a: 'amber', r: 'red', fa: 'flashing amber · go slow', fr: 'flashing red · stop, then go' }[stt]} · ${Math.round(ds)} m`; }
  $('sigst').textContent = sigTxt; $('sigst').dataset.s = sigTxt.includes('flashing') ? 'a' : sigTxt.includes('red') ? 'r' : sigTxt.includes('amber') ? 'a' : 'g';
  // passengers whose stop we drove past will get off at the next one
  const missed = {};
  for (const p of riders) if (p.mode === 'ride' && p.dir === bus.rdir && pr.d < 40 && (p.dest.s - pr.s) * bus.rdir < -25) {
    const nx = stopsAhead(p.dest)[0]; if (!nx) continue; missed[p.dest.name] = (missed[p.dest.name] || 0) + 1; p.dest = nx; }
  for (const n in missed) { bus.rating = Math.max(1, bus.rating - .3); toast(`Missed ${n}! ${missed[n]} passenger${missed[n] > 1 ? 's' : ''} will get off at the next stop`); }
  if (ns && !bus.doorOpen) { const off = riders.some(p => p.dest === ns.st && p.mode === 'ride'); if (off && ns.ds < 220 && !ns.st.rung) { ns.st.rung = true; bell(); toast(`Stop requested: ${ns.st.name}`); } }
  bus.door += ((bus.doorOpen ? 1 : 0) - bus.door) * Math.min(1, dt * 4);
  // visuals
  busG.position.set(bus.x, 0, bus.z); busG.rotation.y = bus.h;
  const bAcc = (bus.v - (bus.pv ?? bus.v)) / Math.max(dt, 1e-3); bus.pv = bus.v; bus.acc = (bus.acc || 0) + (bAcc - (bus.acc || 0)) * Math.min(1, dt * 4);
  bus.odo = (bus.odo || 0) + Math.abs(bus.v) * dt; const sv = Math.min(1, Math.abs(bus.v) / 6);
  const fh = Math.sin(bus.h), fc = Math.cos(bus.h), hF = humpAt(bus.x + fh * 3.5, bus.z + fc * 3.5), hB = humpAt(bus.x - fh * 3.4, bus.z - fc * 3.4);
  const crossed = (key, x, z) => { const p = bus[key + 'p'] || [x, z], d = Math.hypot(x - p[0], z - p[1]); bus[key + 'p'] = [x, z]; if (d > 6) return 0; let m = 0; for (let k = 0, n = Math.ceil(d / .25); k <= n; k++) m = Math.max(m, humpAt(p[0] + (x - p[0]) * k / Math.max(n, 1), p[1] + (z - p[1]) * k / Math.max(n, 1))); return m; }; // the whole path since the last frame, so a slow frame cannot skip a hump
  const cF = crossed('hf', bus.x + fh * 3.5, bus.z + fc * 3.5), cB = crossed('hb', bus.x - fh * 3.4, bus.z - fc * 3.4);
  for (const [hh, key] of [[cF, 'hf'], [cB, 'hb']]) { if (hh > .05 && !bus[key]) { const sp = Math.abs(bus.v); bus.jolt = Math.min(.16, .03 + sp * .012); if (sp > 3) bus.shake = Math.min(.45, sp * .035); if (sp > 1.5) blip(55, .18, 'triangle', .12);
      if (key === 'hf' && sp > 6.5 && !bus.auto) { toast(`Speed hump! Slow down (${Math.round(sp * 3.6)} km/h)`); if (riders.length) bus.rating = Math.max(1, bus.rating - .15); } } bus[key] = hh > .05; }
  bus.jolt = Math.max(0, (bus.jolt || 0) - dt * .5); bus.joltT = (bus.joltT || 0) + dt * 22;
  // suspension: a spring and damper at each corner. The body is pushed by the road under each wheel, pitched by braking (nose dives) and accelerating
  // (tail squats), and leans out in a bend; it overshoots and settles. Springs only push: gravity alone pulls it down, so fast over a crest, a hump
  // or off a kerb the wheels leave the road (no grip up there) and it lands with a thump
  const SP = bus.susp ||= { p: 0, pv: 0, r: 0, rv: 0, y: null, yv: 0, air: false };
  const heavy = VP.k === 'bus' || VP.k === 'lorry', w0 = heavy ? 6.2 : VP.k === 'scooter' ? 12 : VP.k === 'auto' ? 8 : 9.5, K = w0 * w0, Cd = 2 * (heavy ? .32 : .4) * w0;
  const ha = VP.wb / 2 + .15, tw = Math.min(VP.hw * .85, .85), lx = Math.cos(bus.h), lz = -Math.sin(bus.h);
  const gAt = (a, sd) => { const x = bus.x + fh * a + lx * tw * sd, z = bus.z + fc * a + lz * tw * sd; return elevAt(x, z, fh, fc, true) + humpAt(x, z); };
  const eFL = gAt(ha, 1), eFR = gAt(ha, -1), eRL = gAt(-ha, 1), eRR = gAt(-ha, -1), yRoad = (eFL + eFR + eRL + eRR) / 4;
  const pRoad = -Math.atan2((eFL + eFR - eRL - eRR) / 2, 2 * ha), rRoad = VP.k === 'scooter' ? 0 : Math.atan2((eFL + eRL - eFR - eRR) / 2, 2 * tw);
  const pT = pRoad + clamp(-bus.acc * (heavy ? .012 : .0075), -.055, .055), rT = rRoad + (VP.k === 'scooter' ? 0 : clamp(-(bus.yaw + (bus.spin || 0)) * Math.abs(bus.v) * (heavy ? .016 : .0095), -.075, .075));
  const sub = Math.max(1, Math.ceil(dt / .01)), h2 = dt / sub; if (SP.y === null || Math.abs(SP.y - yRoad) > 3) { SP.y = yRoad; SP.yv = 0; }
  let landV = 0;
  for (let i = 0; i < sub; i++) { // small steps, so stiff springs stay steady on a slow frame
    SP.pv += (K * (pT - SP.p) - Cd * SP.pv) * h2; SP.p += SP.pv * h2; SP.rv += (K * (rT - SP.r) - Cd * SP.rv) * h2; SP.r += SP.rv * h2;
    const gap = SP.y - yRoad; let a = K * -gap - Cd * SP.yv; if (gap > .015) a = -9.8; else a = Math.max(a, -9.8); // off the ground: falling
    SP.yv += a * h2; SP.y += SP.yv * h2; if (SP.y < yRoad - .25) { if (SP.yv < -2.2) landV = Math.max(landV, -SP.yv); SP.y = yRoad - .25; SP.yv = Math.max(SP.yv, 0); } }
  const wasAir = SP.air; SP.air = SP.y - yRoad > .05; if (wasAir && !SP.air && SP.yv < -2) landV = Math.max(landV, -SP.yv);
  if (landV > 2.2) { bus.shake = Math.min(.6, landV * .08); thud(); if (landV > 5) damage(landV * 1.5, { k: 'e', lx: 0, lz: 0 }); }
  busG.rotation.order = 'YXZ'; busG.rotation.z = SP.r + (bus.sink || 0) * (bus.sinkR || 0); busG.rotation.x = SP.p + (bus.sink || 0) * .18 - (TERR ? Math.atan(bus.grade || 0) : 0); // nose down as it sinks
  if ((bus.wT = (bus.wT || 0) - dt) < 0) { bus.wT = .15; if (!bus.sunk && deepWaterAt(bus.x, bus.z)) { bus.sunk = true; bus.sinkR = (Math.random() - .5) * .5; splash(); } }
  if (bus.sunk) { bus.sink = Math.min(1, (bus.sink || 0) + dt * .45); bus.v *= Math.pow(.03, dt); bus.auto = false; } else bus.sink = Math.max(0, (bus.sink || 0) - dt * 2);
  busG.position.y = -(bus.sink || 0) * Math.min(2.2, VP.k === 'bus' || VP.k === 'lorry' ? 2.2 : 1.4) + SP.y + (Math.sin(bus.odo * 1.3) * .012 + Math.sin(bus.odo * .41 + 2) * .008) * sv * (SP.air ? 0 : 1); skidFx(dt);
  doorPanel.position.z = 2.9 - bus.door * 1.05; doorPanel.position.x = 1.27 + bus.door * .04;
  for (const w of busWheels) { w.w.rotation.x += bus.v / .52 * dt; if (w.front) w.piv.rotation.y = bus.steer; }
  if (pvMesh) { const ud = pvMesh.userData; for (const w of ud.wheels || []) { w.spin.rotation.x += bus.v * dt / w.r; if (w.front) w.steer.rotation.y = bus.steer; }
    if (ud.sw) ud.sw.children[0].rotation.z = -bus.steer * 2.6; if (ud.bar) ud.bar.rotation.y = bus.steer * .8; if (ud.rider) ud.rider.visible = camMode !== 1;
    if (VP.k === 'scooter') pvMesh.rotation.z += (clamp(-bus.v * bus.yaw * .09, -.45, .45) - pvMesh.rotation.z) * Math.min(1, dt * 5); }
  bus.swSpin.rotation.z = -bus.steer * 7;
  bus.needle.rotation.z = THREE.MathUtils.degToRad(225 - 270 * clamp(Math.abs(bus.v) * 3.6 / 80, 0, 1)) - Math.PI / 2;
  bus.tacho.rotation.z = THREE.MathUtils.degToRad(225 - 270 * clamp(.12 + Math.abs(bus.v) / 20 + (keys.KeyW || touch.g ? .12 : 0), 0, 1)) - Math.PI / 2;
  bus.tailMat.emissiveIntensity = (brk > .05 || (bus.v < .3 && bus.v > -.3)) ? 2.6 : tailIdle;
  const blink = Math.floor(performance.now() / 380) % 2 === 0; const leftOn = bus.hand > .3 || bus.indL > 0, rightOn = bus.hand < -.3 || bus.indR > 0 || bus.passing;
  bus.indL = Math.max(0, (bus.indL || 0) - dt); bus.indR = Math.max(0, (bus.indR || 0) - dt);
  bus.ind[0].emissiveIntensity = leftOn && blink ? 3 : .15; bus.ind[1].emissiveIntensity = rightOn && blink ? 3 : .15;
  if ((leftOn || rightOn) && blink !== bus.lastBlink) blip(blink ? 1800 : 1400, .03, 'square', .015); bus.lastBlink = blink;
  bus.wipers.forEach((w, k) => w.rotation.z = (k ? 1 : -1) * (Math.PI / 2 - .12));
  updateDamageFx(dt);
  busG.updateMatrixWorld(true);
  // HUD
  $('kmh').textContent = Math.round(Math.abs(bus.v) * 3.6);
  const n2 = nextStopInfo(pr.s);
  if (n2) $('nstop').innerHTML = `${esc(n2.st.ml)} <i>${Math.max(0, Math.round(n2.ds))} m</i>`; else $('nstop').textContent = bus.rdir > 0 ? 'Palayam — terminus' : 'East Fort — terminus';
  $('stoplabel').textContent = n2 ? `Next stop · ${n2.st.name}` : 'End of route';
  nextStopRef = n2 ? n2.st : null;
  if (stopPin) { const st = nextStopRef, dd = st ? Math.hypot(st.x - bus.x, st.z - bus.z) : 1e9; stopPin.visible = !!st && dd < 700 && dd > 14 && !bus.doorOpen;
    if (stopPin.visible) { stopPin.position.set(st.x, 9.5 + Math.sin(performance.now() / 400) * .5, st.z); stopPin.rotation.y += dt * 1.5; const k = clamp(dd / 120, 1, 3); stopPin.scale.setScalar(k); } }
  const offN = n2 ? riders.filter(p => p.dest === n2.st && p.mode === 'ride').length : 0, waitN = n2 ? n2.st.wait.filter(p => p.mode === 'wait').length : 0;
  $('doorst').textContent = bus.doorOpen ? 'Doors open — passengers getting on and off' : pr.d > 35 ? 'Off route — press R to return' : (offN ? `Stop requested · ${offN} getting off` : 'No one getting off') + (waitN ? ` · ${waitN} waiting` : '');
  $('doorst').classList.toggle('req', offN > 0 && !bus.doorOpen);
  $('pax').textContent = `${riders.length}/${CAP}`; $('fare').textContent = '₹' + bus.fare; cashHud(dt); $('rate').textContent = '★ ' + bus.rating.toFixed(1);
  bus.ps = pr.s; bus.pd = pr.d;
}
// skids: tyre marks left on the road, smoke from the tyres and a screech, while the tyres slide (past their grip, or on the handbrake)
let skidIM = null, skidN = 0, smokeP = [], skidSnd = null, skidAcc = 0, smokeAcc = 0;
function skidFx(dt) { const k = bus.skid || 0, sp = Math.abs(bus.v), on = k > .15 && sp > 3 && !bus.susp?.air && !VP.foot;
  if (!skidIM) { const m = new THREE.MeshBasicMaterial({ color: 0x101010, transparent: true, opacity: .42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    skidIM = new THREE.InstancedMesh(new THREE.PlaneGeometry(.2, .42).rotateX(-Math.PI / 2), m, 700); skidIM.frustumCulled = false; skidIM.renderOrder = 1; const z = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < 700; i++) skidIM.setMatrixAt(i, z); root.add(skidIM);
    const tx = canvasTex(64, 64, (c, w, h) => { const gr = c.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(235,235,235,.9)'); gr.addColorStop(1, 'rgba(235,235,235,0)'); c.fillStyle = gr; c.fillRect(0, 0, w, h); });
    for (let i = 0; i < 36; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false, opacity: 0 })); s.visible = false; root.add(s); smokeP.push({ s, t: 9 }); } }
  const ha = VP.wb / 2, tw = VP.hw * .8, fh = Math.sin(bus.h), fc = Math.cos(bus.h), lx = Math.cos(bus.h), lz = -Math.sin(bus.h);
  const wheels = VP.k === 'scooter' ? [[-ha, 0]] : [[-ha, 1], [-ha, -1]];
  if (on) { skidAcc += sp * dt; const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), bus.h + (bus.spin || 0) * .3), V3 = new THREE.Vector3(), S3 = new THREE.Vector3(1, 1, 1);
    while (skidAcc > .32) { skidAcc -= .32; for (const [a, sd] of wheels) { const x = bus.x + fh * a + lx * tw * sd, z = bus.z + fc * a + lz * tw * sd; skidIM.setMatrixAt(skidN, M4.compose(V3.set(x, elevAt(x, z, fh, fc, true) + .03, z), Q, S3)); skidN = (skidN + 1) % 700; } }
    skidIM.instanceMatrix.needsUpdate = true;
    if ((smokeAcc += dt * k * Math.min(1, sp / 8)) > .07) { smokeAcc = 0; for (const [a, sd] of wheels) { const P = smokeP.find(q => q.t > 1.6); if (!P) break; const x = bus.x + fh * a + lx * tw * sd, z = bus.z + fc * a + lz * tw * sd; P.t = 0; P.x = x; P.z = z; P.y = elevAt(x, z, fh, fc, true) + .3; P.s.visible = true; } } }
  for (const P of smokeP) { if (P.t > 1.6) { if (P.s.visible) P.s.visible = false; continue; } P.t += dt; const u = P.t / 1.6; P.s.position.set(P.x, P.y + u * 1.2, P.z); P.s.scale.setScalar(.6 + u * 2.6); P.s.material.opacity = .45 * (1 - u); }
  if (ac && !muted) { if (!skidSnd) { skidSnd = noiseSrc(2100, 7); } skidSnd.g.gain.setTargetAtTime(on ? .045 * Math.min(1, k + .3) * Math.min(1, sp / 10) : 0, ac.currentTime, .05); skidSnd.f.frequency.setTargetAtTime(1700 + Math.min(900, sp * 40), ac.currentTime, .1); }
  else if (skidSnd && muted) skidSnd.g.gain.value = 0; }
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function setDoor(o) { if (o && VP.k !== 'bus') return; if (o && Math.abs(bus.v) > .8) { toast('Stop the bus before opening the doors'); return; } if (!o && bus.doorOpen) bus.indR = 4; bus.doorOpen = o; $('bDoor').classList.toggle('on', o); if (o) bell(); }
function setDest() {
  const t = bus.rdir > 0 ? [['പാളയം', 66, 52], ['PALAYAM · 12', 34, 108]] : [['കിഴക്കേകോട്ട', 60, 52], ['EAST FORT · 12', 34, 108]];
  const nt = textTex(t, 512, 128, '#111', '#ffb300'); bus.destMat.map = nt; bus.destMat.emissiveMap = nt; bus.destMat.needsUpdate = true;
}

// ---------- on foot: F gets you out of the vehicle to walk and run about the city; F by any vehicle standing near gets you in ----------
const FOOTV = { k: 'foot', name: 'On foot', ic: '🚶', foot: true, len: .5, hw: .26, mass: .08, wb: 1, vmax: 6, acc: 0, st: [0, 0, 0, 0, 1, 1], cam: [1.4, -3.6, 1.5, 2], make: () => footRig() };
const FOOT = { h: 0, sp: 0, dir: 0, y: 0, vy: 0, air: false, land: 0, stam: 1, tired: false, yaw: 0, pitch: .24, cd: 3.6, ph: 0, run: 0, sitW: 0, jb: 0, anim: null, busy: null, mIdle: 9, far: false, exitReq: false, lastStep: 0, blend: 0, drag: null, fxT: 0 };
const WALK_V = 1.75, RUN_V = 5.2; // m/s: an easy walk, and a sprint
const leftVehs = [], footFx = [], parkedVeh = []; // vehicles you left standing; drivers walking off; the parked vehicles you can get into
const TRAFK = { bus: 'bus', decker: 'bus', car: 'car', mini: 'car', taxi: 'taxi', auto: 'auto', scooter: 'scooter', lorry: 'lorry', tanker: 'lorry', elelorry: 'lorry', schoolvan: 'suv', ambulance: 'suv', amby: 'suv' };
const VDIM = k => { const v = VEHS.find(q => q.k === k) || VEHS[1]; return { len: v.len, hw: v.hw }; };
const seatZ = k => k === 'bus' ? 3.86 : (VEHS.find(q => q.k === k)?.eye?.[2] ?? 0); // how far forward the driver sits
let footRigG = null;
function footRig() { if (footRigG) return footRigG; // a sculpted person: shaped limbs and body, a face, hands with fingers, a checked half-sleeve shirt, trousers and shoes
  const V2 = THREE.Vector2, g = new THREE.Group();
  const SM = (hex, r = .62, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: hex, roughness: r, metalness: 0 }, o));
  const shirtTex = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#3f6fa8'; c.fillRect(0, 0, w, h); // a Kerala check: blue with lighter and darker threads
    for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? 'rgba(18,40,78,.55)' : 'rgba(210,225,240,.35)'; c.fillRect(i * 32 + 10, 0, i % 2 ? 7 : 3, h); c.fillRect(0, i * 32 + 10, w, i % 2 ? 7 : 3); }
    for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(${Math.random() < .5 ? '255,255,255' : '0,0,0'},.05)`; c.fillRect(Math.random() * w, Math.random() * h, 1, 2); } });
  shirtTex.wrapS = shirtTex.wrapT = THREE.RepeatWrapping; shirtTex.repeat.set(3, 2);
  const M = { skin: SM(0x8a5636, .55), lip: SM(0x5e3322, .5), shirt: SM(0xffffff, .85, { map: shirtTex }), pant: SM(0x2f333b, .9), belt: SM(0x2a1d14, .45), buckle: SM(0xb8b2a2, .3, { metalness: .8 }),
    hair: SM(0x0e0b0a, .5), eyeW: SM(0xece6dc, .3), iris: SM(0x1f130c, .2), shoe: SM(0x2b1e17, .38), sole: SM(0x141414, .8), btn: SM(0xe8e4da, .4) };
  const P = (par, x, y, z) => { const p = new THREE.Group(); p.position.set(x, y, z); par.add(p); return p; };
  const add = (par, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz); m.castShadow = true; par.add(m); return m; };
  const lathe = (prof, seg = 16) => new THREE.LatheGeometry(prof.map(([r, y]) => new V2(Math.max(r, .0005), y)), seg); // radius against height, closed at both ends
  const sph = (r, ws = 14, hs = 10) => new THREE.SphereGeometry(r, ws, hs);
  const cap = (r, l, rs = 10) => new THREE.CapsuleGeometry(r, l, 4, rs);
  const body = P(g, 0, 0, 0), hips = P(body, 0, .95, 0);
  // pelvis in the trousers (the shirt is worn out over them)
  add(hips, lathe([[0, -.12], [.1, -.11], [.145, -.05], [.152, .02], [.15, .07], [0, .075]]), M.pant, 0, 0, 0, 1.08, 1, .7);
  // chest: the back of the waist up to the shoulders, broader than deep, in the shirt
  const chest = P(hips, 0, .06, 0);
  add(chest, lathe([[0, -.125], [.166, -.13], [.165, -.06], [.155, .02], [.15, .08], [.163, .2], [.178, .32], [.18, .4], [.165, .47], [.12, .52], [.05, .545], [0, .55]], 20), M.shirt, 0, 0, 0, 1.18, 1, .7);
  for (let k = 0; k < 4; k++) { const y = .1 + k * .105; add(chest, sph(.006, 6, 4), M.btn, 0, y, (y < .3 ? .152 : .173) * .7 + .011); } // buttons down the front
  add(chest, new THREE.TorusGeometry(.058, .016, 6, 16), M.shirt, 0, .535, .006, 1.15, 1, 1, Math.PI / 2 - .25); // the collar
  add(chest, new THREE.BoxGeometry(.07, .075, .006), M.shirt, .075, .33, .128, 1, 1, 1, -.12); // the pocket
  const neck = P(chest, 0, .55, 0); add(neck, lathe([[.047, -.03], [.043, .04], [.046, .085]], 12), M.skin);
  const head = P(neck, 0, .08, .005), hc = .105;
  { const hg = sph(.1, 28, 20), pa = hg.attributes.position; // skull and face: a taller oval with a narrower jaw and a chin
    for (let i = 0; i < pa.count; i++) { let x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i); const low = Math.max(0, -y / .1); x *= .9 * (1 - low * .28); z *= 1.0 - low * .1; if (z > 0 && y < -.03) z += low * .012; y *= 1.16; pa.setXYZ(i, x, y, z); }
    hg.computeVertexNormals(); add(head, hg, M.skin, 0, hc, 0); }
  for (const sd of [1, -1]) { // eyes, brows, ears
    add(head, sph(.0135, 10, 8), M.eyeW, sd * .031, hc + .018, .083); add(head, sph(.0075, 8, 6), M.iris, sd * .031, hc + .018, .094);
    add(head, new THREE.BoxGeometry(.032, .0065, .01), M.hair, sd * .032, hc + .043, .088, 1, 1, 1, 0, 0, -sd * .12);
    add(head, sph(.022, 8, 8), M.skin, sd * .089, hc + .005, -.005, .42, 1, .72); }
  add(head, new THREE.ConeGeometry(.014, .042, 7), M.skin, 0, hc - .004, .1, 1, 1, .75, .35); // nose
  add(head, new THREE.BoxGeometry(.036, .007, .01), M.lip, 0, hc - .05, .088); add(head, new THREE.BoxGeometry(.05, .011, .012), M.hair, 0, hc - .034, .094, 1, 1, 1, 0, 0, 0); // mouth and moustache
  add(head, new THREE.SphereGeometry(.104, 24, 12, 0, Math.PI * 2, 0, Math.PI * .5), M.hair, 0, hc + .034, -.008, .95, 1.02, 1.04, .12); // hair, short and combed
  add(head, new THREE.SphereGeometry(.104, 20, 10, 0, Math.PI * 2, 0, Math.PI * .5), M.hair, 0, hc + .004, -.02, .97, 1.1, 1.05, .55); // down to the nape at the back
  // arms: sleeve to the elbow, then forearm, wrist, a hand with a thumb and four fingers
  const arm = sd => { const sh = P(chest, sd * .2, .47, -.005);
    add(sh, sph(.05, 12, 10), M.shirt, -sd * .008, -.008, 0, 1, .9, .95);
    add(sh, lathe([[.0, .0], [.058, -.01], [.056, -.1], [.053, -.19], [0, -.19]]), M.shirt); add(sh, lathe([[0, -.02], [.043, -.03], [.04, -.18], [.036, -.27], [0, -.29]], 12), M.skin);
    const el = P(sh, 0, -.275, 0); add(el, lathe([[0, .02], [.036, .0], [.037, -.06], [.031, -.17], [.024, -.24], [0, -.25]], 12), M.skin);
    const wr = P(el, 0, -.245, 0); add(wr, cap(.022, .045), M.skin, 0, -.045, .002, 1.25, 1, .55);
    for (let k = 0; k < 4; k++) add(wr, cap(.0075, .045 - Math.abs(k - 1.5) * .006, 6), M.skin, (k - 1.5) * .0115 * -sd, -.1, .006, 1, 1, 1, .25, 0, 0);
    add(wr, cap(.008, .035, 6), M.skin, -sd * .026, -.06, .018, 1, 1, 1, .5, 0, sd * .5); return { sh, el, wr }; };
  // legs: trousers over thigh and calf, a shoe with a sole
  const leg = sd => { const hp = P(hips, sd * .088, -.06, 0);
    add(hp, lathe([[0, .04], [.085, .02], [.084, -.08], [.074, -.24], [.062, -.38], [.061, -.45], [0, -.47]], 14), M.pant);
    const kn = P(hp, 0, -.44, 0); add(kn, lathe([[0, .0], [.054, -.01], [.06, -.09], [.055, -.2], [.047, -.33], [.046, -.41], [0, -.42]], 14), M.pant);
    const an = P(kn, 0, -.41, 0); add(an, cap(.043, .15, 12), M.shoe, 0, -.028, .045, 1.05, .62, 1, Math.PI / 2); add(an, new THREE.BoxGeometry(.088, .016, .245), M.sole, 0, -.052, .045); return { hp, kn, an }; };
  g.userData.rig = { body, hips, chest, neck, head, aL: arm(1), aR: arm(-1), lL: leg(1), lR: leg(-1) };
  const sh = blob(.75, .75); sh.position.y = .03; sh.castShadow = false; g.add(sh); return footRigG = g; }
// the walk and the run: heel to toe, knees and hips working, the pelvis tilting and swaying, arms swinging against the legs, the head held steady;
// standing, the weight shifts from foot to foot; a crouch for the jump and the landing
function poseFoot(dt) { const R = footRigG?.userData.rig; if (!R) return; const f = FOOT, t = performance.now() / 1000;
  const mv = clamp(f.sp / 1.3, 0, 1), run = f.run * mv, s = Math.sin(f.ph), c = Math.cos(f.ph), idle = 1 - mv;
  const A = (.44 + run * .45) * mv, K = (.55 + run * .85) * mv, AR = (.3 + run * .5) * mv;
  let hL = -s * A, hR = s * A, kL = K * Math.max(0, c) + .06 + run * .22 + idle * .04, kR = K * Math.max(0, -c) + .06 + run * .22 + idle * .04, sL = s * AR, sR = -s * AR, eL = -(.2 + run * 1.15 + mv * .1), eR = eL;
  const ws = Math.sin(t * .55) * idle; hL += ws * .04; hR -= ws * .04; kL += Math.max(0, -ws) * .12; kR += Math.max(0, ws) * .12; // weight from one foot to the other
  f.jb += ((f.air ? 1 : 0) - f.jb) * Math.min(1, dt * 12); const j = f.jb;
  hL += (-.75 - hL) * j; hR += (.2 - hR) * j; kL += (1.2 - kL) * j; kR += (.55 - kR) * j; sL += (-.55 - sL) * j; sR += (-.35 - sR) * j; eL += (-.9 - eL) * j; eR += (-.9 - eR) * j;
  const w = f.sitW; hL += (-1.45 - hL) * w; hR += (-1.45 - hR) * w; kL += (1.5 - kL) * w; kR += (1.5 - kR) * w; sL += (-.6 - sL) * w; sR += (-.6 - sR) * w;
  const tired = f.tired && f.sp < .3 ? 1 : 0; f.tw = (f.tw || 0) + (tired - (f.tw || 0)) * Math.min(1, dt * 3);
  R.lL.hp.rotation.x = hL; R.lR.hp.rotation.x = hR; R.lL.kn.rotation.x = kL; R.lR.kn.rotation.x = kR;
  // feet: flat on the ground while they carry weight, toes down as they swing through, up at the heel strike
  const foot = (h, k, sw) => clamp(-(h + k) * (1 - j * .6) + (sw > 0 ? -sw * .35 * mv : 0) + Math.max(0, -h) * .25 * mv * (1 - run * .5), -.9, .9);
  R.lL.an.rotation.x = foot(hL, kL, Math.max(0, c)); R.lR.an.rotation.x = foot(hR, kR, Math.max(0, -c));
  R.aL.sh.rotation.x = sL; R.aR.sh.rotation.x = sR; R.aL.el.rotation.x = eL; R.aR.el.rotation.x = eR; R.aL.sh.rotation.z = .07 + j * .3 + idle * .02; R.aR.sh.rotation.z = -.07 - j * .3 - idle * .02;
  R.aL.wr.rotation.x = -.1 - run * .2; R.aR.wr.rotation.x = -.1 - run * .2; R.aL.wr.rotation.y = .3; R.aR.wr.rotation.y = -.3; // palms turned in
  const breath = Math.sin(t * (1.9 + f.tw * 4)) * (.012 + f.tw * .04);
  R.chest.rotation.x = .02 + run * .22 + f.tw * .45 + breath - f.land * .3; R.chest.rotation.y = -s * .14 * mv; R.chest.rotation.z = -c * .03 * mv;
  R.hips.rotation.y = s * .11 * mv; R.hips.rotation.z = c * .045 * mv + ws * .03; R.hips.position.x = s * .018 * mv * (1 - run) + ws * .02; // the pelvis dips and sways over the foot that carries it
  R.neck.rotation.y = -(R.chest.rotation.y + R.hips.rotation.y) * .85; R.neck.rotation.x = -run * .12 - R.chest.rotation.x * .5; // eyes stay on where you're going
  R.head.rotation.x = -f.tw * .25 + Math.sin(t * .37) * .03 * idle; R.head.rotation.y = Math.sin(t * .23) * .15 * idle;
  R.body.position.y = (.022 + run * .05) * mv * (Math.abs(c) - .5) * 2 - f.land * .22 - f.tw * .05 - w * .35 - idle * Math.abs(ws) * .008; f.land = Math.max(0, f.land - dt * 1.6); }
let stepBuf = null;
function stepSnd(vol, f0) { if (!ac || muted) return; if (!stepBuf) { const n = Math.floor(ac.sampleRate * .09); stepBuf = ac.createBuffer(1, n, ac.sampleRate); const d = stepBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); }
  const s = ac.createBufferSource(); s.buffer = stepBuf; s.playbackRate.value = .8 + Math.random() * .4; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = f0; const g = ac.createGain(); g.gain.value = vol; s.connect(f).connect(g).connect(ac.destination); s.start(); }
const footSurf = () => onRoad(bus.x, bus.z, 0, true) ? 2400 : 1100; // a hard tap on tarmac and paving, a duller one on earth and grass
// where a person can stand: not in a building, a wall, a tree, a vehicle or deep water, on the map, and no big step up
function footBlocked(x, z) { return !!busHits(x, z, FOOT.h) || deepWaterAt(x, z) || elevAt(x, z) - FOOT.y > .5 && !FOOT.air; }
function moveFoot(dx, dz) { const x = bus.x, z = bus.z; if (footBlocked(x, z)) { bus.x += dx; bus.z += dz; return true; } // already standing in something (a vehicle pulled up on you): walk out of it
  for (const [ax, az] of [[dx, dz], [dx, 0], [0, dz]]) { if (!ax && !az) continue; if (!footBlocked(x + ax, z + az)) { bus.x = x + ax; bus.z = z + az; return ax === dx && az === dz; } } return false; }
function footSpotFree(x, z, ignore) { // room to stand at a vehicle's door: buildings, walls, trees, water and other vehicles count, the parked car itself does not
  for (const [ox, oz] of [[.22, 0], [-.22, 0], [0, .22], [0, -.22], [0, 0]]) if (inBuilding(x + ox, z + oz)) return false;
  if (deepWaterAt(x, z) || x < bounds[0] + 2 || x > bounds[2] - 2 || z < bounds[1] + 2 || z > bounds[3] - 2) return false;
  const ci = Math.floor(x / BCELL), cj = Math.floor(z / BCELL);
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const [ox, oz, r, kind] of oHash.get(hk(i, j)) || []) if (kind !== 'S' && kind !== 'C' && Math.hypot(ox - x, oz - z) < r + .22) return false;
  for (const v0 of vehicles.concat(locals, specials)) { if (v0 === ignore || (v0.local && v0.ri < 0)) continue; const v = poseOf(v0); if (Math.abs(v.x - x) > 12 || Math.abs(v.z - z) > 12) continue; if (obbHit({ x, z, h: 0, len: .44, hw: .22 }, { x: v.x, z: v.z, h: v.h, len: v.len || 4.6, hw: v.hw || 1 }, 0)) return false; }
  for (const L of leftVehs) if (L !== ignore && obbHit({ x, z, h: 0, len: .44, hw: .22 }, L, 0)) return false;
  return true; }
function doorSpots(c) { const h = c.h, fx = Math.sin(h), fz = Math.cos(h), rx = -Math.cos(h), rz = Math.sin(h), lz = c.k === 'scooter' || c.k === 'auto' ? 0 : seatZ(c.k), o = c.hw + .42;
  return [1, -1].map(sd => ({ sd, x: c.x + rx * o * sd + fx * lz, z: c.z + rz * o * sd + fz * lz, ix: c.x + rx * (c.hw - .45) * sd + fx * lz, iz: c.z + rz * (c.hw - .45) * sd + fz * lz })); } // the driver's door (right-hand drive) first, then the far one
function footCands() { const out = [], X = bus.x, Z = bus.z, near = (x, z) => Math.abs(x - X) < 10 && Math.abs(z - Z) < 10;
  for (const L of leftVehs) if (near(L.x, L.z)) out.push({ x: L.x, z: L.z, h: L.h, k: L.k, len: L.len, hw: L.hw, src: 'own', o: L });
  for (const v of vehicles) { const k = TRAFK[v.t]; if (!k || v.away || v.sleep || !v.mesh?.visible || v.kn || v.dead) continue; const Q = poseOf(v); if (!near(Q.x, Q.z) || (v.speed || 0) > 1.2) continue; out.push({ x: Q.x, z: Q.z, h: Q.h, k, len: v.len, hw: v.hw || VDIM(k).hw, src: 'traf', o: v }); }
  for (const v of locals) { const k = TRAFK[v.t]; if (!k || v.ri < 0 || !v.mesh?.visible || !near(v.x, v.z) || (v.speed || 0) > 1.2) continue; out.push({ x: v.x, z: v.z, h: v.h, k, len: v.len, hw: v.hw || VDIM(k).hw, src: 'loc', o: v }); }
  for (const P of parkedVeh) if (!P.gone && near(P.x, P.z) && (!P.vis || P.vis())) out.push({ x: P.x, z: P.z, h: P.h, k: P.k, len: P.len, hw: P.hw, src: 'park', o: P });
  return out; }
function lineClear(ax, az, bx, bz) { const d = Math.hypot(bx - ax, bz - az); for (let t = .3; t < d; t += .35) if (inBuilding(ax + (bx - ax) * t / d, az + (bz - az) * t / d)) return false; return true; }
function footTryEnter() { let best = null;
  for (const c of footCands()) for (const d of doorSpots(c)) { const dist = Math.hypot(d.x - bus.x, d.z - bus.z); if (dist > 6.5 || (best && dist >= best.dist)) continue;
    if (!footSpotFree(d.x, d.z, c.o) || !lineClear(bus.x, bus.z, d.x, d.z)) continue; best = { c, d, dist }; }
  if (!best) return false; const { c, d } = best; c.o.jack = c.src === 'traf' || c.src === 'loc';
  FOOT.busy = { c, d, t: 0, stage: 'go', x0: c.x, z0: c.z }; return true; }
function footStepBusy(dt) { const b = FOOT.busy, f = FOOT, c = b.c; b.t += dt;
  if (c.src === 'traf' || c.src === 'loc') { const Q = c.src === 'traf' ? poseOf(c.o) : c.o; if (Math.hypot(Q.x - b.x0, Q.z - b.z0) > 1.5 || (c.o.away) || (c.src === 'loc' && c.o.ri < 0)) { footCancel(); return; } }
  if (b.stage === 'go') { const dx = b.d.x - bus.x, dz = b.d.z - bus.z, L = Math.hypot(dx, dz);
    if (L < .12 || b.t > 5) { b.stage = 'in'; b.t = 0; b.sx = bus.x; b.sz = bus.z; b.sh = f.h; return; }
    const v = Math.min(L / dt, WALK_V * (L > 2.5 ? 1.5 : 1)); f.sp += (v - f.sp) * Math.min(1, dt * 8); f.run = L > 2.5 ? Math.min(1, f.run + dt * 2) : Math.max(0, f.run - dt * 3);
    f.h += wrapA(Math.atan2(dx, dz) - f.h) * Math.min(1, dt * 12); const st = Math.min(L, f.sp * dt); bus.x += dx / L * st; bus.z += dz / L * st; return; }
  // getting in: turn to the door, duck and slide onto the seat
  const D = c.k === 'scooter' ? .5 : c.k === 'bus' || c.k === 'lorry' ? .75 : .6, u = clamp(b.t / D, 0, 1), e = u * u * (3 - 2 * u); f.sp = 0; f.run = 0;
  const faceIn = c.k === 'scooter' ? c.h : Math.atan2(b.d.ix - b.d.x, b.d.iz - b.d.z); f.h = b.sh + wrapA(faceIn - b.sh) * Math.min(1, e * 2.2);
  const k2 = clamp((u - .35) / .65, 0, 1); bus.x = b.sx + (b.d.ix - b.sx) * k2; bus.z = b.sz + (b.d.iz - b.sz) * k2; f.sitW = c.k === 'scooter' ? k2 * .6 : k2; f.y += c.k === 'bus' || c.k === 'lorry' ? k2 * .9 * dt / D : 0;
  if (u >= 1) footTakeOver(c); }
function footCancel() { const b = FOOT.busy; if (b && b.c.o) b.c.o.jack = false; FOOT.busy = null; FOOT.sitW = 0; }
function driverOut(c) { // the driver of the vehicle you get into climbs out the far side and walks off along the road
  const g = taxiPerson(), rx = -Math.cos(c.h), rz = Math.sin(c.h), x = c.x - rx * (c.hw + .45), z = c.z - rz * (c.hw + .45); root.add(g); g.position.set(x, elevAt(x, z), z);
  footFx.push({ g, x, z, h: Math.atan2(-rx, -rz), rh: c.h + (Math.random() < .5 ? 0 : Math.PI), t: 0 }); }
function footTakeOver(c) { const f = FOOT; f.busy = null; f.sitW = 0;
  let dmg = [0, false], mesh = null;
  if (c.src === 'own') { dmg = c.o.dmg; mesh = c.o.pv; removeLeft(c.o); }
  else if (c.src === 'traf') { c.o.jack = false; dmg = [Math.min(60, c.o.dmg || 0), false]; mesh = c.k === 'bus' ? null : modelOf(c.o.mesh); driverOut(c); respawnVeh(c.o); }
  else if (c.src === 'loc') { c.o.jack = false; mesh = c.k === 'bus' ? null : modelOf(c.o.mesh); driverOut(c); c.o.ri = -1; c.o.mesh.visible = false; c.o.retry = 20; }
  else { mesh = c.k === 'bus' ? null : modelOf(c.o.g); c.o.take(); }
  if (bus.auto) toggleAuto(); Object.assign(bus, { x: c.x, z: c.z, h: c.h, v: 0, yaw: 0, spin: 0, steer: 0, hand: 0 });
  setVehicle(c.k, true, mesh); [bus.dmg, bus.broken] = dmg; drawDamage();
  busG.position.set(bus.x, 0, bus.z); busG.rotation.set(0, bus.h, 0); busG.updateMatrixWorld(true); }
function cloneVis(o, skip, ownMat) { if (skip.has(o) || !o.visible || o.isLight) return null; const ud = o.userData; o.userData = {}; const c = o.clone(false); o.userData = ud; // not its live links (wheels, rider): a still copy
  if (ownMat && c.material) { c.material = Array.isArray(c.material) ? c.material.map(m => m.clone()) : c.material.clone(); for (const m of Array.isArray(c.material) ? c.material : [c.material]) m.userData.own = true; } // its own paint, whatever happens to the original's
  for (const ch of o.children) { const cc = cloneVis(ch, skip, ownMat); if (cc) c.add(cc); } return c; }
function modelOf(o) { if (!o) return null; const was = o.visible; o.visible = true; const c = cloneVis(o, new Set(), true); o.visible = was; c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); return c; } // a parked or passing vehicle's own model, to drive
function leaveVehicle() { // your vehicle stays where you left it: drawn, solid, and traffic waits behind it
  const skip = new Set([headL, headL.target, busBeam]); if (pvMesh?.userData.rider) skip.add(pvMesh.userData.rider); if (taxiFig?.g) skip.add(taxiFig.g);
  const g = cloneVis(busG, skip); root.add(g); g.position.copy(busG.position); g.rotation.copy(busG.rotation);
  const L = { g, pv: pvMesh, x: bus.x, z: bus.z, h: bus.h, k: VP.k, len: VP.len, hw: VP.hw, dmg: [bus.dmg, bus.broken], obs: [], blk: null }, fx = Math.sin(bus.h), fz = Math.cos(bus.h), n = Math.max(1, Math.round(VP.len / (VP.hw * 2)));
  for (let i = 0; i < n; i++) { const a = n === 1 ? 0 : (i / (n - 1) - .5) * (VP.len - VP.hw * 2); const o = { x: bus.x + fx * a, z: bus.z + fz * a, r: VP.hw + .05, kind: 'C', on: true }; L.obs.push(o); dynObs.push(o); }
  L.blk = { x: bus.x, z: bus.z, h: bus.h, len: VP.len, hw: VP.hw, speed: 0, queued: false, quiet: true, on: true }; blockers.push(L.blk);
  leftVehs.push(L); while (leftVehs.length > 3) removeLeft(leftVehs[0], true); return L; }
function removeLeft(L, drop) { root.remove(L.g); if (drop) poolModel(L.pv); // cleared for good (too many, or far behind): its model goes back to the pool or is freed
  for (const o of L.obs) dynObs.splice(dynObs.indexOf(o), 1); blockers.splice(blockers.indexOf(L.blk), 1); leftVehs.splice(leftVehs.indexOf(L), 1); }
function footExit() { if (VP.foot || switching) return; if (bus.auto) toggleAuto(); if (Math.abs(bus.v) > .6) { FOOT.exitReq = true; return; } doExit(); }
function doExit() { FOOT.exitReq = false;
  if (elevAt(bus.x, bus.z, Math.sin(bus.h), Math.cos(bus.h), true) > .6 || bus.sunk) return false; // not out onto a flyover deck or into water
  const h = bus.h, fx = Math.sin(h), fz = Math.cos(h), rx = -Math.cos(h), rz = Math.sin(h), lz = VP.k === 'scooter' || VP.k === 'auto' ? 0 : seatZ(VP.k), o = VP.hw + .45, hl = VP.len / 2 + .5;
  const spots = [[rx * o + fx * lz, rz * o + fz * lz, 1], [-rx * o + fx * lz, -rz * o + fz * lz, -1], [-fx * hl, -fz * hl, 0], [fx * hl, fz * hl, 0]];
  let sp = null; for (const [ox, oz, sd] of spots) { const x = bus.x + ox, z = bus.z + oz; if (footSpotFree(x, z) && lineClear(bus.x, bus.z, x, z)) { sp = { x, z, sd }; break; } }
  if (!sp) return false; // no room to open a door: stay in
  if (VP.k === 'bus' && riders.length) { for (const p of riders) { p.inBus = false; p.mode = 'hide'; } riders.length = 0; } // the passengers get off with you
  const L = leaveVehicle(), ix = bus.x + (sp.sd ? rx * (VP.hw - .45) * sp.sd + fx * lz : (sp.x - bus.x) * .55), iz = bus.z + (sp.sd ? rz * (VP.hw - .45) * sp.sd + fz * lz : (sp.z - bus.z) * .55);
  const f = FOOT; f.yaw = h; f.pitch = .24; f.cd = 3.6; f.mIdle = 9; f.blend = 0;
  bus.x = ix; bus.z = iz; bus.v = 0; setVehicle('foot', true);
  f.h = sp.sd ? Math.atan2(sp.x - ix, sp.z - iz) : h; f.y = elevAt(sp.x, sp.z) + (L.k === 'bus' || L.k === 'lorry' ? .9 : 0);
  f.sitW = L.k === 'scooter' ? .6 : 1; f.anim = { t: 0, d: L.k === 'scooter' ? .4 : .6, ax: ix, az: iz, bx: sp.x, bz: sp.z, ay: f.y, sw: f.sitW }; return true; }
// built and compiled while the loading screen is up, so the first time you get out or switch vehicle doesn't stall: one model of each
// vehicle goes into the pool, and the person on foot; every material they use gets its shader compiled now
function warmUp() { try {
  const g = new THREE.Group(); for (const v of VEHS) if (v.make && v.k !== VP.k) g.add(newModel(v));
  const rig = footRig(), rigWas = rig.parent, rigVis = rig.visible; g.add(rig); rig.visible = true; g.position.copy(busG.position); root.add(g);
  renderer.compile(scene, camera);
  root.remove(g); rig.visible = rigVis; if (rigWas) rigWas.add(rig); else g.remove(rig); for (const m of g.children.slice()) { g.remove(m); poolModel(m); }
} catch (e) { console.warn('warm-up', e); } }
function footMode(on) { camBlendStart(.7); const st = $('stam'); if (st) st.hidden = !on; document.body.classList.toggle('onfoot', on); if (!on) { FOOT.anim = null; FOOT.busy = null; FOOT.sitW = 0; if (document.pointerLockElement) document.exitPointerLock(); }
  else { FOOT.y = elevAt(bus.x, bus.z); FOOT.air = false; FOOT.vy = 0; FOOT.sp = 0; FOOT.h = bus.h; FOOT.yaw = bus.h; } if (engG) engG.gain.value = 0; }
function footKey() { if (VP.foot) { if (FOOT.busy) footCancel(); else if (!FOOT.anim) footTryEnter(); } else footExit(); }
function updateFoot(dt) { const f = FOOT;
  if (f.anim) { const a = f.anim; a.t += dt; const u = clamp(a.t / a.d, 0, 1), e = u * u * (3 - 2 * u); bus.x = a.ax + (a.bx - a.ax) * e; bus.z = a.az + (a.bz - a.az) * e; f.sitW = a.sw * (1 - clamp(u * 1.6, 0, 1)); f.sp = 0;
    const g = elevAt(bus.x, bus.z); f.y = a.ay + (g - a.ay) * e; if (u >= 1) { f.anim = null; f.sitW = 0; f.y = g; } }
  else if (f.busy) footStepBusy(dt);
  else {
    const fw = (keys.KeyW || keys.ArrowUp || touch.g ? 1 : 0) - (keys.KeyS || keys.ArrowDown || touch.b ? 1 : 0), sd = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    if (touch.l || touch.r) { f.yaw += ((touch.l ? 1 : 0) - (touch.r ? 1 : 0)) * 1.9 * dt; }
    const cy = f.yaw, dx0 = fw * Math.sin(cy) - sd * Math.cos(cy), dz0 = fw * Math.cos(cy) + sd * Math.sin(cy), want = Math.hypot(dx0, dz0) > .1; // the way to go, as the camera looks
    const shift = keys.ShiftLeft || keys.ShiftRight, running = want && shift && !f.tired;
    if (running && f.sp > 2.4) { f.stam = Math.max(0, f.stam - dt / 7.5); if (f.stam <= 0) f.tired = true; } // a sprint lasts about seven seconds
    else if (!(running && f.sp > 1.9)) { f.stam = Math.min(1, f.stam + dt * (f.sp < .2 ? .16 : .1)); if (f.tired && f.stam > .45) f.tired = false; } // and comes back at a walk, quicker standing still
    if (!f.air) { const vT = !want ? 0 : running ? RUN_V : WALK_V * (f.tired ? .85 : 1), a = vT > f.sp ? (running ? 6.5 : 5) : 9; f.sp += clamp(vT - f.sp, -a * dt, a * dt);
      f.run += ((running && f.sp > 2 ? 1 : 0) - f.run) * Math.min(1, dt * 4);
      if (want) { f.dir = Math.atan2(dx0, dz0); const d = wrapA(f.dir - f.h); f.h += d * Math.min(1, dt * (Math.abs(d) > 2.4 ? 14 : 9)); if (Math.abs(d) > 1.6) f.sp *= 1 - Math.min(.9, dt * 4); } } // a sharp turn round slows you
    if (f.sp > .01) { const ok = moveFoot(Math.sin(f.h) * f.sp * dt, Math.cos(f.h) * f.sp * dt); if (!ok) f.sp *= 1 - Math.min(1, dt * 6); }
    if (keys.Space && !f.air && !f.jumpHeld && f.land < .1) { f.air = true; f.vy = 3.3 + f.run * .6; stepSnd(.05, 900); } f.jumpHeld = !!keys.Space;
    // others on foot: you don't walk through each other; someone you walk into steps aside
    const now = performance.now();
    for (const p of peds) { if (p.mode === 'hide' || p.inBus || p.mode === 'down' || p.mode === 'police') continue; const dx = p.x - bus.x, dz = p.z - bus.z; if (Math.abs(dx) > .9 || Math.abs(dz) > .9) continue;
      const d = Math.hypot(dx, dz); if (d < .56 && d > 1e-3) { const k = .56 - d, nx = bus.x - dx / d * k, nz = bus.z - dz / d * k; if (!footBlocked(nx, nz)) { bus.x = nx; bus.z = nz; }
        if (f.sp > .5 && !(p.avT > now) && Math.cos(Math.atan2(dx, dz) - f.h) > .3) { p.avT = now + 1500; stepAside(p, f.h, bus.x, bus.z); } } }
  }
  // up and down: the jump, the kerbs and slopes underfoot
  const gnd = elevAt(bus.x, bus.z);
  if (f.air) { f.y += f.vy * dt; f.vy -= 9.8 * dt; if (f.y <= gnd && f.vy < 0) { f.y = gnd; f.air = false; f.land = .35 + Math.min(.3, -f.vy * .04); stepSnd(.1, footSurf() * .6); } }
  else if (!f.anim && !(f.busy && f.busy.stage === 'in')) f.y += (gnd - f.y) * Math.min(1, dt * 14);
  // the stride: one cycle is two steps; a footfall at each half
  f.ph += f.sp / (1.45 + f.run * 1.3) * Math.PI * 2 * dt; const stN = Math.floor(f.ph / Math.PI);
  if (stN !== f.lastStep) { f.lastStep = stN; if (f.sp > .35 && !f.air) stepSnd((.025 + f.run * .04) * (rainAmt > .2 ? 1.3 : 1), footSurf() * (rainAmt > .2 ? 1.4 : 1)); }
  bus.h = f.h; bus.v = 0; busG.position.set(bus.x, f.y, bus.z); busG.rotation.set(0, f.h, 0); poseFoot(dt); busG.updateMatrixWorld(true);
  const sb = $('stamI'); if (sb) { sb.style.width = (f.stam * 100).toFixed(1) + '%'; $('stam').classList.toggle('tired', f.tired); $('stam').classList.toggle('full', f.stam > .999 && !f.tired); }
  $('kmh').textContent = Math.round(f.sp * 3.6); $('fare').textContent = '₹' + bus.fare; cashHud(dt); }
function updateFootFx(dt) { // every frame, in a vehicle or out: the stop-then-get-out, drivers walking off, vehicles left far behind
  if (FOOT.exitReq && !VP.foot) { if (Math.abs(bus.v) < .5) doExit(); }
  for (let i = footFx.length - 1; i >= 0; i--) { const p = footFx[i]; p.t += dt; if (p.t > 1.4) { const ax = p.x + Math.sin(p.rh) * 1.2, az = p.z + Math.cos(p.rh) * 1.2; if (p.h !== p.rh) p.h += wrapA(p.rh - p.h) * Math.min(1, dt * 4); if (inBuilding(ax, az) || onCarriage(ax, az, -.3)) p.rh += Math.PI * .5; }
    const nx = p.x + Math.sin(p.h) * 1.3 * dt, nz = p.z + Math.cos(p.h) * 1.3 * dt; if (!inBuilding(nx, nz)) { p.x = nx; p.z = nz; }
    p.g.position.set(p.x, elevAt(p.x, p.z) + Math.abs(Math.sin(p.t * 7)) * .03, p.z); p.g.rotation.y = p.h;
    if (p.t > 30 || (p.t > 4 && farFromView(p.x, p.z))) { root.remove(p.g); footFx.splice(i, 1); } }
  if ((FOOT.fxT -= dt) < 0) { FOOT.fxT = 1; for (const L of leftVehs.slice()) if (Math.hypot(L.x - bus.x, L.z - bus.z) > 420 && farFromView(L.x, L.z)) removeLeft(L, true); } }
function footCam(dt) { const f = FOOT; f.mIdle += dt; f.blend = Math.min(1, f.blend + dt * 1.4);
  if (f.mIdle > 1.8 && f.sp > .9 && !f.anim && !f.busy) { const d = wrapA(f.h - f.yaw); if (Math.abs(d) < 1.9) f.yaw += d * Math.min(1, dt * .8); } // the camera drifts round behind you as you walk
  const want = 3.5 + f.run * .9 + (f.far ? 2.6 : 0) + (f.busy || f.anim ? .8 : 0), tx = bus.x, tz = bus.z, ty = f.y + 1.55 - f.sitW * .35;
  const cp = Math.cos(f.pitch), ux = -Math.sin(f.yaw) * cp, uz = -Math.cos(f.yaw) * cp, uy = Math.sin(f.pitch);
  let D = want; for (let t = .35; t <= want + .3; t += .2) { const x = tx + ux * t, z = tz + uz * t; if (inBuilding(x, z)) { D = Math.max(.45, t - .4); break; } } // a wall behind you pulls the camera in, never through it
  f.cd = D < f.cd ? D : f.cd + (D - f.cd) * Math.min(1, dt * 2.2);
  const cy = Math.max(ty + uy * f.cd, elevAt(tx + ux * f.cd, tz + uz * f.cd) + .35), k = f.blend < 1 ? 1 - Math.exp(-dt * (2.5 + f.blend * 14)) : 1;
  camPos.lerp(worldV(tx + ux * f.cd, cy, tz + uz * f.cd), k); camLook.lerp(worldV(tx, ty, tz), f.blend < 1 ? 1 - Math.exp(-dt * (4 + f.blend * 14)) : 1);
  camera.position.copy(camPos); camera.lookAt(camLook); }
function footLook(mx, my) { FOOT.yaw -= mx * .0032; FOOT.pitch = clamp(FOOT.pitch + my * .0026, -.3, 1.15); FOOT.mIdle = 0; }
renderer.domElement.addEventListener('pointerdown', e => { if (!VP.foot || camMode > 3) return; FOOT.drag = { x: e.clientX, y: e.clientY };
  if (e.pointerType === 'mouse' && !document.pointerLockElement) { try { const r = renderer.domElement.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) {} } });
addEventListener('pointermove', e => { if (!VP.foot || camMode > 3) return; if (document.pointerLockElement === renderer.domElement) footLook(e.movementX, e.movementY);
  else if (FOOT.drag && e.buttons) { footLook(e.clientX - FOOT.drag.x, e.clientY - FOOT.drag.y); FOOT.drag.x = e.clientX; FOOT.drag.y = e.clientY; } });
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => { FOOT.drag = null; });
function hideInst(im, n) { im.setMatrixAt(n, new THREE.Matrix4().makeScale(0, 0, 0)); im.instanceMatrix.needsUpdate = true; }
function dropObs(x, z, R) { const ci = Math.floor(x / BCELL), cj = Math.floor(z / BCELL); // a parked vehicle driven away no longer stands in the way
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) { const l = oHash.get(hk(i, j)); if (!l) continue; for (let n = l.length - 1; n >= 0; n--) if (l[n][3] === 'C' && Math.hypot(l[n][0] - x, l[n][1] - z) < R) l.splice(n, 1); } }
function parkable(x, z, h, k, take, vis, g) { const d = VDIM(k); parkedVeh.push({ x, z, h, k, g, len: d.len, hw: d.hw, take() { this.gone = true; take(); }, vis }); }

// ---------- cameras ----------
const CAMS = ['Chase', 'Driver', 'Passenger', 'Cinematic', 'Drone', 'Top view', 'Free'];
let camMode = 0, tilt = true, tiltAuto = true, showLabels = true, labels = [], camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), droneA = 0, cineIdx = -1, cinePts = [];
const controls = new OrbitControls(camera, renderer.domElement); controls.enabled = false; controls.enableDamping = true; controls.maxPolarAngle = 1.45;
function W(lx, ly, lz) { return new THREE.Vector3(lx, ly, lz).applyMatrix4(busG.matrixWorld); }
const worldV = (x, y, z) => new THREE.Vector3(x * S, y * S, z * S);
const look = { yaw: 0, pitch: 0, drag: false, idle: 0, t: 0, px: 0, py: 0 };
renderer.domElement.addEventListener('pointerdown', e => { if (camMode !== 1 && camMode !== 2) return; look.drag = true; look.px = e.clientX; look.py = e.clientY; renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointermove', e => { if (!look.drag) return; look.yaw = clamp(look.yaw - (e.clientX - look.px) * .005, -2.4, 2.4); look.pitch = clamp(look.pitch - (e.clientY - look.py) * .004, -.7, .6); look.px = e.clientX; look.py = e.clientY; look.idle = 0; });
for (const ev of ['pointerup', 'pointercancel']) renderer.domElement.addEventListener(ev, () => { look.drag = false; look.idle = 0; });
// camera changes glide: the new view takes over from wherever the camera was, over about half a second
const CB = { t: 0, dur: .6, p: new THREE.Vector3(), q: new THREE.Quaternion() };
function camBlendStart(dur = .6) { if (!REGION || camMode === 6) return; CB.p.copy(camera.position); CB.q.copy(camera.quaternion); CB.t = 1; CB.dur = dur; }
function camBlendApply(dt) { if (CB.t <= 0) return; if (camMode === 6) { CB.t = 0; return; } CB.t = Math.max(0, CB.t - Math.min(dt, .05) / CB.dur); const e = CB.t * CB.t * (3 - 2 * CB.t);
  camera.position.lerp(CB.p, e); camera.quaternion.slerp(CB.q, e); }
function setCam(i) {
  if (i !== camMode) camBlendStart();
  look.yaw = look.pitch = 0;
  camMode = i; controls.enabled = i === 6;
  [...$('cams').children].forEach((b, k) => b.classList.toggle('on', k === i));
  camera.fov = i === 1 ? 70 : i === 2 ? 66 : i === 3 ? 42 : 55; camera.updateProjectionMatrix();
  if (i === 6) { controls.target.copy(worldV(bus.x, 0, bus.z)); camera.position.copy(worldV(bus.x + 120, 160, bus.z + 160)); }
  if (i === 0 || i === 4 || i === 5) camPos.copy(camera.position);
  cineIdx = -1; labels.forEach(l => l.visible = showLabels && i >= 4);
  toast(CAMS[i] + ' camera');
}
let camSnap = false; // after a change of area: the camera starts where it was, no swoop in
function updateCamera(dt) {
  if (camSnap) { camSnap = false; CB.t = 0; busG.updateMatrixWorld(true); dt = 10; camPos.copy(camera.position); }
  const shake = bus.shake > 0 ? (bus.shake -= dt, (Math.random() - .5) * .04) : 0;
  const bp = worldV(bus.x, 0, bus.z);
  if (VP.foot && camMode <= 3) footCam(dt);
  else if (camMode === 0) {
    const want = W(0, VP.cam[0], VP.cam[1]), look = W(0, VP.cam[2], VP.cam[3]);
    camPos.lerp(want, 1 - Math.exp(-dt * 3)); camLook.lerp(look, 1 - Math.exp(-dt * 5)); camera.position.copy(camPos); camera.position.y += shake; camera.lookAt(camLook);
  } else if (camMode === 1 || camMode === 2) {
    if (!look.drag) { look.idle += dt; if (look.idle > 1.5) { look.yaw *= Math.pow(.15, dt); look.pitch *= Math.pow(.15, dt); } }
    look.t += dt * Math.abs(bus.v);
    const bob = Math.sin(look.t * 1.7) * .006 * Math.min(1, Math.abs(bus.v) / 5), lean = -bus.steer * Math.abs(bus.v) * .006;
    const e = VP.eye ? (camMode === 2 ? (VP.eye[0] ? new THREE.Vector3(-VP.eye[0] * (VP.k === 'lorry' ? 1.6 : 1), VP.eye[1] - .03, VP.eye[2]) : new THREE.Vector3(.25, VP.eye[1] - (VP.k === 'auto' ? .35 : -.02), VP.eye[2] - (VP.k === 'auto' ? 1.1 : .45))) : new THREE.Vector3(...VP.eye)) : camMode === 1 ? bus.eye : new THREE.Vector3(.62, 2.05, -1.6);
    const yaw = look.yaw + (camMode === 1 ? bus.steer * .45 : 1.15), pit = look.pitch + (camMode === 1 ? -.1 : -.06);
    const ex = e.x + lean, ey = e.y + bob + shake * .4;
    camera.position.copy(W(ex, ey, e.z));
    camera.lookAt(W(ex + Math.sin(yaw) * Math.cos(pit) * 10, ey + Math.sin(pit) * 10, e.z + Math.cos(yaw) * Math.cos(pit) * 10));
  }
  else if (camMode === 3) {
    if (bus.pd > 40) { setCam(0); return; }
    const want = cinePts.findIndex(c => (c.s - bus.ps) * bus.rdir > 15);
    if (cineIdx < 0 || (cinePts[cineIdx].s - bus.ps) * bus.rdir < -35) { cineIdx = want >= 0 ? want : 0; }
    const c = cinePts[cineIdx]; camera.position.copy(worldV(c.x, c.y, c.z)); camLook.lerp(W(0, 1.8, 0), Math.min(1, dt * 5)); camera.lookAt(camLook);
  } else if (camMode === 4) {
    droneA += dt * .12; const want = worldV(bus.x + Math.cos(droneA) * 85, 60, bus.z + Math.sin(droneA) * 85);
    camPos.lerp(want, Math.min(1, dt * 2)); camera.position.copy(camPos); camera.lookAt(bp);
  } else if (camMode === 5) {
    const want = worldV(bus.x, 230, bus.z + 120); camPos.lerp(want, Math.min(1, dt * 2)); camera.position.copy(camPos); camera.lookAt(bp);
  } else { controls.update(); }
  if (TERR && camMode !== 6) { camera.position.y += terrH(bus.x, bus.z) * S; const cg = terrH(camera.position.x / S, camera.position.z / S) * S + .12; if (camera.position.y < cg) camera.position.y = cg; } // up the hills with the vehicle, never inside a slope
  // keep the sun's shadow box around what we look at
  const aerial = camMode >= 4; const R = aerial ? 70 : 26;
  const sc = sun.shadow.camera; if (sc.right !== R) { sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.updateProjectionMatrix(); }
  const tgt = camMode === 6 ? controls.target : bp;
  sun.target.position.copy(tgt); sun.position.copy(tgt).add(sunDir); if (TERR) { const ty = terrH(tgt.x / S, tgt.z / S) * S; sun.target.position.y += ty; sun.position.y += ty; }
  const tsOn = tilt && (tiltAuto ? aerial : true);
  tsPass.uniforms.amount.value += ((tsOn ? 1 : 0) - tsPass.uniforms.amount.value) * Math.min(1, dt * 4);
}
function buildCine() {
  for (let s = 30; s < RLEN; s += 110) { const [x, z, tx, tz] = along(route, rcum, s), side = (Math.floor(s / 110) % 2) ? 1 : -1, off = side * 11;
    let px = x + tz * off, pz = z - tx * off; if (inBuilding(px, pz)) { px = x + tz * off * .6; pz = z - tx * off * .6; }
    cinePts.push({ s, x: px, y: rnd() < .5 ? 1.6 : 9, z: pz }); }
}
function buildLabels() {
  for (const [name, x, z] of D.labels) {
    const t = canvasTex(512, 96, (c, w, h) => { c.font = '800 46px "Baloo Chettan 2", sans-serif'; const tw = Math.min(w - 10, c.measureText(name).width + 40); c.fillStyle = 'rgba(14,30,22,.85)'; c.beginPath(); c.roundRect((w - tw) / 2, 10, tw, 76, 38); c.fill(); c.fillStyle = '#fff8e6'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(name, w / 2, 50, w - 40); });
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); sp.scale.set(120, 22.5, 1); sp.position.set(x, 55, z); sp.renderOrder = 10; sp.visible = false; root.add(sp); labels.push(sp);
  }
  for (const [en, ml, x, z, kind] of D.places || []) { if (kind === 1 || D.labels.some(l => l[0].toLowerCase() === en.toLowerCase() || Math.hypot(l[1] - x, l[2] - z) < 120)) continue; // neighbourhood names, smaller and lower
    const name = ml || en, t = canvasTex(384, 72, (c, w, h) => { c.font = '800 34px "Baloo Chettan 2", sans-serif'; const tw = Math.min(w - 8, c.measureText(name).width + 30); c.fillStyle = 'rgba(40,30,12,.78)'; c.beginPath(); c.roundRect((w - tw) / 2, 8, tw, 56, 28); c.fill(); c.fillStyle = '#ffe9b0'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(name, w / 2, 37, w - 24); });
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); sp.scale.set(80, 15, 1); sp.position.set(x, 38, z); sp.renderOrder = 10; sp.visible = false; root.add(sp); labels.push(sp); }
}

// ---------- post-processing: Unreal-style bloom, miniature "toy lens", filmic output ----------
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio(), { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), .55, .45, .97); composer.addPass(bloom);
const tsPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, res: { value: new THREE.Vector2(innerWidth, innerHeight) }, amount: { value: 0 }, focus: { value: .52 } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform vec2 res;uniform float amount,focus;varying vec2 vUv;
  void main(){float b=clamp(abs(vUv.y-focus)*2.6-.28,0.,1.)*amount;vec4 c=vec4(0.);
  for(int i=0;i<16;i++){float a=float(i)*2.39996;float r=sqrt(float(i)+.5)/4.;vec2 o=vec2(cos(a),sin(a))*r*b*9./res;c+=texture2D(tDiffuse,vUv+o);}
  c/=16.;float l=dot(c.rgb,vec3(.299,.587,.114));c.rgb=max(mix(vec3(l),c.rgb,1.+.22*amount),vec3(0.));gl_FragColor=c;}`
});
composer.addPass(tsPass); composer.addPass(new OutputPass());
function sizeRT() { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight); tsPass.uniforms.res.value.set(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio()); }

// ---------- automatic cut-back: when frames get slow, thin out what matters least, and bring it back when smooth ----------
// Each level adds to the one before. What goes first is what you notice least: distant traffic and walkers (they leave only out of
// sight), then parked vehicles and animals far off, then shadow updates, the glow, the tilt-shift blur, and last the picture's sharpness.
const PERF = { lvl: 0, t: 0, frames: [], slowT: 0, fastT: 0, lockT: 0, lastDown: -1e9, base: renderer.getPixelRatio(), shadowN: 0,
  traffic: [1, .75, .6, .5, .45, .38], walk: [1, .8, .6, .5, .45, .4], near: [1, .8, .65, .55, .5, .45], shadowEvery: [1, 1, 2, 3, 4, 6] };
function perfFrame(ms) { // called every frame with the real time since the last one
  if (document.hidden || gamePaused() || switching) { PERF.frames.length = 0; return; }
  if (gfx) return; // a fixed graphics setting: no automatic changes
  const F = PERF.frames; F.push(ms); if (F.length > 90) F.shift(); if ((PERF.t += ms) < 500 || F.length < 20) return; PERF.t = 0;
  const med = F.slice().sort((a, b) => a - b)[F.length >> 1]; // the median ignores a single stall (a tab switch, a garbage collection)
  const now = performance.now(); PERF.lockT -= .5;
  if (med > 38) { PERF.slowT += .5; PERF.fastT = 0; } else if (med < 22) { PERF.fastT += .5; PERF.slowT = 0; } else { PERF.slowT = Math.max(0, PERF.slowT - .5); PERF.fastT = 0; }
  if (PERF.slowT >= 2.5 && PERF.lvl < 5) { if (now - PERF.lastUp < 12000) PERF.lockT = 90; setPerf(PERF.lvl + 1); PERF.slowT = 0; PERF.lastDown = now; F.length = 0; }
  else if (PERF.fastT >= 8 && PERF.lvl > 0 && PERF.lockT <= 0) { setPerf(PERF.lvl - 1); PERF.fastT = 0; PERF.lastUp = now; F.length = 0; } // a step back up that soon turns slow again holds off trying for a while
}
// graphics setting: Auto lets the game lower and raise quality by itself; High, Medium and Low hold one level
const GFX = ['Auto', 'High', 'Medium', 'Low'], GFXLVL = [null, 0, 2, 4]; let gfx = 0; try { gfx = Math.max(0, GFX.indexOf(localStorage.getItem('citylife-gfx') || 'Auto')); } catch (e) {}
function setGfx(i) { gfx = i; try { localStorage.setItem('citylife-gfx', GFX[i]); } catch (e) {} const b = $('bGfx'); if (b) b.textContent = 'Graphics: ' + GFX[i]; if (GFXLVL[i] !== null) setPerf(GFXLVL[i]); PERF.frames.length = 0; PERF.slowT = PERF.fastT = 0; }
// performance readout: frame rate, frame time, how long the game's own work and the drawing take each frame, memory, draw calls and triangles
const PM = { on: false, n: 0, ms: 0, worst: 0, js: 0, gpu: 0, t: 0, calls: 0, tris: 0 };
function perfReadout(frameMs, jsMs, drawMs) { if (!PM.on) return; PM.n++; PM.ms += frameMs; PM.worst = Math.max(PM.worst, frameMs); PM.js += jsMs; PM.gpu += drawMs; PM.calls = renderer.info.render.calls; PM.tris = renderer.info.render.triangles;
  if ((PM.t += frameMs) < 500) return; const n = PM.n || 1, mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB' : 'n/a', el = $('perfbox');
  if (el) el.textContent = `${Math.round(1000 / (PM.ms / n))} FPS · ${(PM.ms / n).toFixed(1)} ms (worst ${PM.worst.toFixed(0)})\nGame logic ${(PM.js / n).toFixed(1)} ms · drawing ${(PM.gpu / n).toFixed(1)} ms\nMemory ${mem} · ${PM.calls} draw calls · ${(PM.tris / 1e6).toFixed(2)}M triangles\nQuality ${GFX[gfx]}${gfx ? '' : ' (level ' + PERF.lvl + ')'} · traffic ${vehicles.filter(v => !v.away).length} · people ${peds.filter(p => p.mode !== 'hide' && !p.gone).length}`;
  PM.n = PM.ms = PM.js = PM.gpu = PM.t = PM.worst = 0; }
function togglePerf() { PM.on = !PM.on; const el = $('perfbox'); if (el) el.hidden = !PM.on; $('bPerf')?.classList.toggle('on', PM.on); }
function setPerf(l) { const was = PERF.lvl; PERF.lvl = l = clamp(l, 0, 5); if (l === was) return;
  bloom.enabled = l < 3;
  const pr = l >= 5 ? Math.min(PERF.base, 1) * .7 : l >= 4 ? Math.min(PERF.base, 1) * .85 : PERF.base; if (Math.abs(renderer.getPixelRatio() - pr) > .01) { renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight); sizeRT(); }
  renderer.shadowMap.autoUpdate = PERF.shadowEvery[l] === 1; renderer.shadowMap.needsUpdate = true;
  console.info('performance level', l); }
function perfShadows() { const k = PERF.shadowEvery[PERF.lvl]; if (k > 1 && ++PERF.shadowN % k === 0) renderer.shadowMap.needsUpdate = true; }
// ---------- time of day ----------
const TIMES = [
  { n: 'Day', sky: 0xcfe0d4, sun: 0xfff0d0, si: 2.6, hi: 1.3, hs: 0xd9ecff, em: 0, dir: [60, 90, 40] },
  { n: 'Evening', sky: 0xf2b98a, sun: 0xffa060, si: 1.6, hi: .8, hs: 0xffd2b0, em: .45, dir: [-90, 35, 30] },
  { n: 'Night', sky: 0x0d1a33, sun: 0x8fa8ff, si: .25, hi: .22, hs: 0x5a6a9a, em: 1, dir: [30, 80, -50] },
];
let tIdx = 0; const sunDir = new THREE.Vector3();

// ---------- the city clock: a running day that drives the light, the traffic, the buses, the crowds and the shops ----------
const CLOCK = { min: 7 * 60 + 30, day: 1 }; // Monday 07:30
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const RATES = [[0, 'Paused'], [1 / 60, 'Real time'], [1, '1 min/s'], [5, '5 min/s'], [20, '20 min/s']]; let rateIdx = 2;
const PERIODS = [[0, 'Midnight · quiet streets, night buses'], [5, 'Early morning · walkers, first buses'], [7, 'Morning rush · offices and schools'], [10, 'Late morning · shops, banks, offices'],
  [12, 'Lunch rush'], [14, 'Afternoon'], [15.5, 'Schools closing'], [16.5, 'Evening rush · heading home'], [19.5, 'Evening · shopping, cinema, restaurants'], [21, 'Night · late buses'], [23, 'Late night · quiet streets']];
const JUMPS = [5.5, 8, 12.5, 15.75, 18.25, 20, 23.5];
const hourNow = () => CLOCK.min / 60;
const isSunday = () => CLOCK.day === 0;
function dayProf(h, pts) { // piecewise-linear daily profile [[hour, value]...]
  for (let i = 0; i < pts.length - 1; i++) if (h >= pts[i][0] && h <= pts[i + 1][0]) { const t = (h - pts[i][0]) / (pts[i + 1][0] - pts[i][0] || 1); return pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t; }
  return pts[pts.length - 1][1];
}
const TRAFFIC = [[0, .18], [5, .2], [6, .45], [7.5, .85], [8.5, 1], [10, 1], [10.5, .72], [12, .78], [14, .78], [15, .7], [16.5, .9], [17.5, 1], [19.5, 1], [20.5, .7], [22, .45], [23.5, .25], [24, .18]];
const BUSES = [[0, .25], [5, .3], [5.7, .7], [7, 1], [21, 1], [22.5, .45], [24, .25]];
const WALK = [[0, .06], [5, .1], [6, .35], [7.5, .85], [10, .75], [12, .85], [14, .7], [16.5, .95], [20.5, 1], [21.5, .5], [23, .15], [24, .06]];
const DEMAND = [[0, .1], [5, .2], [6.5, .7], [7.5, 1.6], [9.5, 1.5], [10.5, .8], [15.5, .9], [16.5, 1.5], [19.5, 1.3], [21, .6], [22.5, .2], [24, .1]];
const LIGHT = { // light keyframes: night → dawn → day → dusk → night
  night: { sky: 0x142544, sun: 0x9fb4ff, si: .5, hi: .62, hs: 0x7f92c4, em: 1 }, dawn: { sky: 0xe9b99a, sun: 0xffb27a, si: 1.3, hi: .8, hs: 0xffd9c4, em: .35 },
  day: { sky: 0xcfe0d4, sun: 0xfff0d0, si: 2.6, hi: 1.3, hs: 0xd9ecff, em: 0 }, dusk: { sky: 0xf2b98a, sun: 0xffa060, si: 1.6, hi: .8, hs: 0xffd2b0, em: .45 } };
const LKF = [[0, 'night'], [5.2, 'night'], [6.1, 'dawn'], [7.2, 'day'], [17.0, 'day'], [18.2, 'dusk'], [19.2, 'night'], [24, 'night']];
const LT = { sky: new THREE.Color(), sun: new THREE.Color(), hs: new THREE.Color(), si: 1, hi: 1, em: 0 };
let lastPeriod = -1, clockAcc = 9, wxAuto = { t: 0, r: 0 };
function lightAt(h) {
  let i = 0; while (i < LKF.length - 2 && h > LKF[i + 1][0]) i++;
  const [h0, a] = LKF[i], [h1, b] = LKF[i + 1], t = clamp((h - h0) / (h1 - h0 || 1), 0, 1), A = LIGHT[a], B = LIGHT[b], s = t * t * (3 - 2 * t);
  LT.sky.setHex(A.sky).lerp(new THREE.Color(B.sky), s); LT.sun.setHex(A.sun).lerp(new THREE.Color(B.sun), s); LT.hs.setHex(A.hs).lerp(new THREE.Color(B.hs), s);
  LT.si = A.si + (B.si - A.si) * s; LT.hi = A.hi + (B.hi - A.hi) * s; LT.em = A.em + (B.em - A.em) * s; return LT;
}
function applyClock(force) {
  const h = hourNow(), L = lightAt(h);
  // the sun rises in the east (+x), passes a little to the south (+z) at noon, sets in the west; at night the moon light comes from a fixed direction
  const a = (h - 6) / 12 * Math.PI; if (h > 5.6 && h < 18.6) sunDir.set(Math.cos(a) * 100, Math.max(8, Math.sin(a) * 110), 28).normalize().multiplyScalar(40); else sunDir.set(30, 80, -50).normalize().multiplyScalar(40);
  document.body.style.background = '#' + L.sky.getHexString(); // sky, fog and sun strength are blended with the weather every frame in updateWeather
  sun.color.copy(L.sun); if (lightning <= 0) hemi.intensity = L.hi; hemi.color.copy(L.hs);
  const em = L.em; tIdx = em > .7 ? 2 : em > .15 ? 1 : 0;
  if (bldMat) { bldMat.emissiveIntensity = em * .6; shopMat.emissiveIntensity = em * .55 * (h > 8 && h < 21.5 ? 1 : .25); if (shopMat2) shopMat2.emissiveIntensity = shopMat.emissiveIntensity; bulbMat.emissiveIntensity = em * 2; }
  curEm = em; setLights(lightMode); lampHeadMat.emissiveIntensity = clamp((em - .15) / .6, 0, 1) * 3.2; poolMat.opacity = clamp((em - .15) / .6, 0, 1); beamMat.opacity = clamp((em - .1) / .6, 0, 1) * .75; if (adMat) adMat.emissiveIntensity = em * .16;
  scene.environment = ENVS[tIdx]; const ei = 1 - em * .75; for (const [m, b] of envMats) m.envMapIntensity = b * ei;
  headMat.emissiveIntensity = .3 + em * 2.9; tailIdle = .3 + em * .9; bloom.strength = .15 + em * .5; // by day almost none: sunlit white walls should not glow
  // how many vehicles, buses and walkers are out at this hour (Sunday is quieter, fewer buses)
  const sun_ = isSunday() ? .65 : 1, tr = dayProf(h, TRAFFIC) * sun_ * PERF.traffic[PERF.lvl], bu = dayProf(h, BUSES) * (isSunday() ? .7 : 1) * Math.max(.6, PERF.traffic[PERF.lvl]), wk = dayProf(h, WALK) * (isSunday() ? .8 : 1) * PERF.walk[PERF.lvl]; // the cut-back thins traffic and walkers (buses least), only out of sight
  vehicles.forEach(v => { v.rank ??= rnd(); const want = v.t === 'cow' ? !(h > 6.5 && h < 18) : v.t === 'ambulance' ? false : v.t === 'schoolvan' ? isSunday() || !((h > 7.2 && h < 9.6) || (h > 15.2 && h < 17.6)) : v.t === 'decker' ? !(h > 9 && h < 20) : v.t === 'shuttle' ? isSunday() || !((h > 7.5 && h < 10.5) || (h > 16.5 && h < 21)) : v.t === 'elelorry' ? !((h > 5.5 && h < 9.5) || (h > 16 && h < 19.5)) : v.t === 'cart' ? !(h > 7 && h < 17) : v.t === 'fishvan' ? !((h > 4.5 && h < 11) || (h > 15 && h < 19)) : v.rank > (v.t === 'bus' ? bu : tr); /* ambulances run round the clock, school vans in school hours */ if (want !== !!v.sleep && (force || farFromView(v.rx ?? v.x, v.rz ?? v.z))) v.sleep = want; });
  for (const p of peds) { if (p.i >= WALKERS || !p.r || p.mode !== 'walk') continue; p.rank ??= rnd();
    const q = p.pair && peds.includes(p.pair) ? p.pair : p; // a pair goes out together
    let on = p.kind === 'student' ? !isSunday() && ((h > 7.4 && h < 9.4) || (h > 15.4 && h < 17.2)) : p.kind === 'jogger' ? (h > 5.2 && h < 7.6) || (h > 17.5 && h < 19) : (q.rank ?? p.rank) < wk;
    if (on === !!p.gone && (force || farFromView(p.x, p.z))) p.gone = !on; }
  for (const police of polices) police.gone = !(h > 8 && h < 20); // the policeman's shift
  tea.open = h > 5.5 && h < 22; for (const p of tea.people) p.gone = !tea.open; for (const m of tea.signs) m.material.emissiveIntensity = tea.open ? .15 + em * 1.2 : 0;
  nightFlash = h >= 23 || h < 5;
  peakFactor = 1 - .18 * clamp((tr - .85) / .15, 0, 1); // the heaviest rush hours crawl a bit
  // the clock line in the corner, and a note when the city's mood changes
  const hh = Math.floor(CLOCK.min / 60) % 24, mm = Math.floor(CLOCK.min % 60), ap = hh < 12 ? 'AM' : 'PM', h12 = ((hh + 11) % 12) + 1;
  $('clk').textContent = `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${ap}`; $('clkd').textContent = DAYS[CLOCK.day];
  let pi = 0; for (let i = 0; i < PERIODS.length; i++) if (h >= PERIODS[i][0]) pi = i; $('clkp').textContent = PERIODS[pi][1]; $('bTime').textContent = PERIODS[pi][1].split(' · ')[0];
  if (pi !== lastPeriod) { if (lastPeriod >= 0 && !force) toast(`${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${ap} · ${PERIODS[pi][1]}`); lastPeriod = pi; }
}
let peakFactor = 1; const tea = { open: true, people: [], signs: [] };
const farFromView = (x, z) => { const c = camWorld(); return Math.hypot(x - c.x, z - c.z) > 90 && Math.hypot(x - bus.x, z - bus.z) > 70; };
function updateClock(dt) {
  CLOCK.min += dt * RATES[rateIdx][0]; if (CLOCK.min >= 1440) { CLOCK.min -= 1440; CLOCK.day = (CLOCK.day + 1) % 7; toast(`${DAYS[CLOCK.day]} morning`); }
  // weather that changes by itself: showers come and go, heavier in the afternoon as in the Kerala monsoon
  if (WX[wxIdx].r < 0) { wxAuto.t -= dt * RATES[rateIdx][0]; if (wxAuto.t <= 0) { const h = hourNow(), aft = h > 13 && h < 19 ? .25 : 0, r = rnd(); wxAuto.r = r < .55 - aft ? 0 : r < .8 - aft * .5 ? .55 : 1; wxAuto.t = 25 + rnd() * 70; if (wxAuto.r > .5) toast('A sudden heavy shower!'); } }
  if ((clockAcc += dt) > .25) { clockAcc = 0; applyClock(false); }
}
function jumpClock() { const h = hourNow(); const nx = JUMPS.find(j => j > h + .05) ?? JUMPS[0]; if (nx <= h) { CLOCK.day = (CLOCK.day + 1) % 7; } CLOCK.min = nx * 60; applyClock(true); toast(`${$('clk').textContent} · ${$('clkp').textContent}`); }
function cycleRate() { rateIdx = (rateIdx + 1) % RATES.length; $('bRate').textContent = RATES[rateIdx][1]; toast(`Clock: ${RATES[rateIdx][1]}`); }

// ---------- sound ----------
let ac, eng, engG, muted = false, horn = null;
function audio() {
  if (ac || muted) return; try { ac = new AudioContext(); } catch { return; }
  eng = ac.createOscillator(); eng.type = 'sawtooth'; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; engG = ac.createGain(); engG.gain.value = .03;
  eng.connect(lp).connect(engG).connect(ac.destination); eng.start();
}
function hornOn(on) {
  if (on) wildHorn();
  if (!ac || muted) return;
  if (on && !horn) { const g = ac.createGain(); g.gain.value = .07; g.connect(ac.destination); horn = [392, 494].map(f => { const o = ac.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(g); o.start(); return o; }); horn.g = g; }
  if (!on && horn) { horn.forEach(o => o.stop()); horn = null; }
}
function blip(f, d, type = 'sine', vol = .08) { if (!ac || muted) return; const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, ac.currentTime); g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + d); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + d); }
const bell = () => { blip(1320, .5); setTimeout(() => blip(1320, .5), 180); };
const thud = () => blip(70, .3, 'triangle', .2);
const splash = () => { blip(110, .6, 'sawtooth', .12); setTimeout(() => blip(60, 1.2, 'triangle', .18), 120); setTimeout(() => blip(45, 1.6, 'sine', .14), 500); };
let toastT;
function toast(t) { } // no pop-up messages over the view: the ride speaks through the dashboard, sounds and the world itself

// ---------- minimap ----------
let mapImg, mapK = .5;
function buildMinimap() {
  const [x0, z0, x1, z1] = bounds; mapImg = document.createElement('canvas'); mapImg.width = Math.ceil((x1 - x0) * mapK); mapImg.height = Math.ceil((z1 - z0) * mapK);
  const c = mapImg.getContext('2d'); c.fillStyle = '#6d8b4c'; c.fillRect(0, 0, mapImg.width, mapImg.height);
  const P = (q) => [(q[0] - x0) * mapK, (q[1] - z0) * mapK];
  const poly = (list, col) => { c.fillStyle = col; for (const f of list || []) { const p = V(f); if (p.length < 3) continue; c.beginPath(); p.forEach((q, i) => { const [x, y] = P(q); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.closePath(); c.fill(); } };
  poly(D.sand, '#e4d3a2'); poly(D.sea, '#2f7fb0'); poly(D.water, '#4a93c2'); // the sea, backwaters, lakes, ponds and the wide rivers
  c.strokeStyle = '#4a93c2'; c.lineCap = c.lineJoin = 'round'; for (const [w, f] of D.wlines || []) { if (w < 3) continue; const p = V(f); c.lineWidth = Math.max(1.2, w * mapK); c.beginPath(); p.forEach((q, i) => { const [x, y] = P(q); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); } // streams and canals
  c.fillStyle = '#d8cdb8'; for (const p of bPolys) { c.beginPath(); p.forEach((q, i) => { const [x, y] = P(q); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.fill(); }
  c.lineCap = c.lineJoin = 'round';
  for (const r of roadsP) { c.strokeStyle = r.cls === 0 ? '#fff6d6' : '#f4f1ea'; c.lineWidth = Math.max(1.5, r.w * mapK); c.beginPath(); r.p.forEach((q, i) => { const [x, y] = P(q); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); }
  c.strokeStyle = '#c8102e'; c.lineWidth = 3; c.globalAlpha = .75; c.beginPath(); route.forEach((q, i) => { const [x, y] = P(q); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); c.beginPath(); routeS.forEach((q, i) => { const [x, y] = P(q); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); c.globalAlpha = 1;
  for (const s of stops) { const [x, y] = P([s.x, s.z]); c.fillStyle = '#0d5c3c'; c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.stroke(); }
}
function drawMinimap() {
  const cv = $('mini'), c = cv.getContext('2d'), W2 = cv.width, span = 520 * mapK, [x0, z0] = bounds;
  const bx = (bus.x - x0) * mapK, bz = (bus.z - z0) * mapK;
  c.fillStyle = '#5f7a4a'; c.fillRect(0, 0, W2, W2);
  c.save(); c.scale(W2 / span, W2 / span); c.translate(-bx + span / 2, -bz + span / 2); c.drawImage(mapImg, 0, 0);
  c.fillStyle = '#ffb300'; for (const v of vehicles) { c.fillRect((v.x - x0) * mapK - 1.5, (v.z - z0) * mapK - 1.5, 3, 3); }
  c.font = '13px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; for (const q of navIdx) if (q.ic && Math.abs(q.x - bus.x) < 280 && Math.abs(q.z - bus.z) < 280) { const x = (q.x - x0) * mapK, y = (q.z - z0) * mapK; c.fillStyle = 'rgba(255,255,255,.9)'; c.beginPath(); c.arc(x, y, 8, 0, 7); c.fill(); c.fillText(q.ic, x, y + 1); }
  c.textAlign = 'start'; c.textBaseline = 'alphabetic';
  drawNavOn(c, q => [(q[0] - x0) * mapK, (q[1] - z0) * mapK], 3.5);
  if (nextStopRef) { c.fillStyle = '#ffc400'; c.strokeStyle = '#0d5c3c'; c.lineWidth = 3; c.beginPath(); c.arc((nextStopRef.x - x0) * mapK, (nextStopRef.z - z0) * mapK, 7, 0, Math.PI * 2); c.fill(); c.stroke(); }
  c.restore();
  if (nextStopRef) { const dx = (nextStopRef.x - bus.x) * mapK, dz = (nextStopRef.z - bus.z) * mapK, r = W2 / 2 - 12, k = (span / 2) / Math.max(Math.abs(dx), Math.abs(dz), 1);
    if (k < 1) { c.save(); c.translate(W2 / 2, W2 / 2); c.scale(W2 / span, W2 / span); const ex = dx * k * .92, ez = dz * k * .92; c.fillStyle = '#ffc400'; c.strokeStyle = '#0d5c3c'; c.lineWidth = 3; c.beginPath(); c.arc(ex, ez, 8, 0, Math.PI * 2); c.fill(); c.stroke(); c.restore(); } } // off the minimap: a dot on its edge, pointing to the stop
  c.save(); c.translate(W2 / 2, W2 / 2); c.rotate(-bus.h + Math.PI); c.fillStyle = '#c8102e'; c.strokeStyle = '#fff'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, -16); c.lineTo(10, 12); c.lineTo(-10, 12); c.closePath(); c.fill(); c.stroke(); c.restore();
  c.fillStyle = '#fff'; c.font = '700 22px system-ui'; c.fillText('N', 12, 28);
}

// ---------- map and directions: pick a place (search or tap the map), the best road route is found (one-way streets respected),
// drawn on the road, the minimap and the big map, with turn arrows and distances like a phone's navigation; it reroutes after a wrong turn ----------
let nav = null; // { dest, pts, cum, len, man, idx, off }
const navLine = new THREE.MeshBasicMaterial({ color: 0x2f86ff, side: THREE.DoubleSide, transparent: true, opacity: .62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
let navMesh = null, navIdx = [], CITY = null; // CITY: the places and main roads of the whole city (regions/city.json)
// what kind of place a name is, as a map icon
const ICONS = [[/fire (and rescue )?station|fire ?force/i, '🚒', 'Fire station'], [/police/i, '👮', 'Police'], [/beach|kadappuram|kadal/i, '🏖', 'Beach'], [/airport|terminal/i, '✈️', 'Airport'], [/railway|rly|train/i, '🚉', 'Railway station'], [/bus (stand|station|depot|terminal)|ksrtc/i, '🚌', 'Bus station'],
  [/temple|kshetr|ambalam|devi|siva|vishnu|bhagavathi|sree .*nada/i, '🛕', 'Temple'], [/church|cathedral|basilica|chapel|pally(?!.*masjid)/i, '⛪', 'Church'], [/mosque|masjid|juma|dargah/i, '🕌', 'Mosque'],
  [/hospital|clinic|medical|health|dispensary/i, '🏥', 'Hospital'], [/university|college|institute|academy|polytechnic/i, '🎓', 'College'], [/school|vidyalaya/i, '🏫', 'School'], [/cinema|theatre|theater|talkies/i, '🎬', 'Cinema'], [/hotel|resort|residency/i, '🏨', 'Hotel'], [/library/i, '📚', 'Library'], [/petrol|fuel|filling station/i, '⛽', 'Fuel'], [/museum|gallery|planetarium/i, '🏛', 'Museum'],
  [/zoo/i, '🦒', 'Zoo'], [/stadium|sports|ground/i, '🏟', 'Stadium'], [/palace|fort|kottaram/i, '🏰', 'Palace / fort'], [/mall|plaza|shopping/i, '🛍', 'Mall'], [/market|chantha/i, '🛒', 'Market'],
  [/park|garden|lake|kayal|akkulam|veli/i, '🌳', 'Park / lake'], [/secretariat|assembly|office|bhavan|court|collectorate/i, '🏢', 'Office'], [/bank/i, '🏦', 'Bank'], [/post office/i, '✉️', 'Post office'], [/pier|harbour|port/i, '⚓', 'Harbour']];
const SUBICON = { 1: ['🏫', 'School'], 2: ['🎓', 'College'], 3: ['🏥', 'Hospital'], 5: ['🏨', 'Hotel'], 6: ['🏢', 'Office'], 7: ['🏟', 'Stadium'], 8: ['🎬', 'Cinema'] }, KINDICON = { 1: ['🛕', 'Temple'], 2: ['⛪', 'Church'], 3: ['🕌', 'Mosque'] };
const RING = { Hospital: '#e53935', Temple: '#ff9800', Church: '#90caf9', Mosque: '#43a047', School: '#42a5f5', College: '#5c6bc0', Police: '#1e3a8a', 'Fire station': '#d32f2f', Beach: '#26c6da', 'Bus station': '#f5b800', 'Railway station': '#f5b800', Airport: '#f5b800', Market: '#8d6e63', Cinema: '#ab47bc', Hotel: '#ec407a', 'Park / lake': '#66bb6a', Museum: '#bcaaa4', Office: '#90a4ae' };
const iconOf = en => { for (const [re, ic, k] of ICONS) if (re.test(en)) return [ic, k]; return null; };
function addCityPlaces() { // the rest of the city: places beyond this area, for search, teleport and directions
  if (!CITY) return; const KIND = ['Place', 'Junction', 'Place', 'Town', 'Landmark'], key = q => q.en.toLowerCase().replace(/[^a-z]/g, '');
  const have = new Map(); for (const q of navIdx) { const k = key(q); (have.get(k) || have.set(k, []).get(k)).push(q); }
  for (const [en, ml, x, z, kd] of CITY.places) { const k = en.toLowerCase().replace(/[^a-z]/g, ''); if ((have.get(k) || []).some(q => Math.abs(q.x - x) < 500 && Math.abs(q.z - z) < 500)) continue;
    const io = kd === 4 ? iconOf(en) : null; navIdx.push({ en, ml: ml || '', x, z, k: io ? io[1] : KIND[kd] || 'Place', ic: io ? io[0] : '', far: true }); } }
function buildNavIndex() { // every name a driver might look for in this area
  const seen = new Set(), add = (en, ml, x, z, k, ic) => { if (!en || x < bounds[0] || x > bounds[2] || z < bounds[1] || z > bounds[3]) return; const key = en.toLowerCase(); if (seen.has(key)) return; seen.add(key);
    const io = ic ? [ic, k] : k === 'Shop' || k === 'Road' ? null : iconOf(en); navIdx.push({ en, ml: ml || '', x, z, k: io && k !== 'Town' && k !== 'Junction' ? io[1] : k, ic: io ? io[0] : '' }); };
  for (const b of busyXZ()) add(b.n, '', b.x, b.z, b.beach ? 'Beach' : 'Landmark', b.beach ? '🏖' : '');
  { let k = 0; for (const f of D.sand || []) { const p = V(f); let a = 0, cx = 0, cz = 0; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length], c = q[0] * r[1] - r[0] * q[1]; a += c; cx += (q[0] + r[0]) * c; cz += (q[1] + r[1]) * c; } if (Math.abs(a) < 6000) continue;
      cx /= 3 * a; cz /= 3 * a; let nm = null, nd = 1500; for (const b of busyXZ()) if (b.beach) { const d = Math.hypot(b.x - cx, b.z - cz); if (d < nd) { nd = d; nm = b.n; } }
      if (nm && navIdx.some(q => q.en === nm && Math.hypot(q.x - cx, q.z - cz) < 700)) continue; add(nm ? nm + ' (' + ++k + ')' : 'Beach ' + ++k, '', cx, cz, 'Beach', '🏖'); } }
  if (D.aero) { const f = (D.aero.runway || [])[0]; if (f) { const p = V(Array.isArray(f[1]) ? f[1] : f); if (p.length) { let x = 0, z = 0; p.forEach(q => { x += q[0]; z += q[1]; }); add('Thiruvananthapuram International Airport', 'തിരുവനന്തപുരം അന്താരാഷ്ട്ര വിമാനത്താവളം', x / p.length, z / p.length, 'Airport', '✈️'); } } }
  for (const [en, ml, x, z, kind] of D.places || []) add(en, ml, x, z, kind === 1 ? 'Junction' : kind === 3 ? 'Town' : 'Place');
  for (const [en, x, z] of D.labels || []) add(en, '', x, z, 'Landmark');
  for (const b of D.buildings || []) if (b[5]) { const f = b[3]; let sx = 0, sz = 0; for (let i = 0; i < f.length; i += 2) { sx += f[i]; sz += f[i + 1]; } const io = iconOf(b[5]) || SUBICON[b[4]] || KINDICON[b[1]]; add(b[5], b[6], sx / (f.length / 2), sz / (f.length / 2), io ? io[1] : 'Building', io ? io[0] : ''); }
  for (const [en, ml, kind, x, z] of D.shops || []) add(en, ml, x, z, 'Shop');
  for (const r of roadsP) if (r.name) { const m = r.p[Math.floor(r.p.length / 2)]; add(r.name, r.ml, m[0], m[1], 'Road'); }
}
// the road graph for directions: every road of the area (lanes too), joined where roads share a map node; one-way roads one way only
let RG = null;
function roadGraph() {
  if (RG) return RG;
  const id = new Map(), X = [], Z = [], adj = [], key = q => Math.round(q[0] * 10) + ',' + Math.round(q[1] * 10);
  const node = q => { const k = key(q); let i = id.get(k); if (i === undefined) { i = X.length; id.set(k, i); X.push(q[0]); Z.push(q[1]); adj.push([]); } return i; };
  roadsP.forEach(r => { const f = r.cls === 3 ? 1.4 : r.cls === 2 ? 1.15 : 1; let a = node(r.p[0]); // lanes and service roads cost a little more, as a driver would choose
    for (let k = 1; k < r.p.length; k++) { const b = node(r.p[k]); if (a !== b) { const w = Math.hypot(X[b] - X[a], Z[b] - Z[a]) * f; adj[a].push(b, w); if (!r.ow) adj[b].push(a, w); } a = b; } });
  { // the map data sometimes leaves a road's end a few metres short of the road it meets: join loose ends to the nearest road within 6 m
    const owner = new Int32Array(X.length).fill(-1), grid = new Map(), gk = (x, z) => Math.floor(x / 6) * 100003 + Math.floor(z / 6);
    roadsP.forEach((r, ri) => { for (const q of r.p) { const i = id.get(key(q)); if (owner[i] < 0) owner[i] = ri; } });
    for (let i = 0; i < X.length; i++) { const k = gk(X[i], Z[i]); (grid.get(k) || grid.set(k, []).get(k)).push(i); }
    const deg = adj.map(() => 0); adj.forEach((a, i) => { for (let k = 0; k < a.length; k += 2) { deg[i]++; deg[a[k]]++; } });
    roadsP.forEach((r, ri) => { for (const q of [r.p[0], r.p[r.p.length - 1]]) { const i = id.get(key(q)); if (deg[i] > 2) continue; let best = -1, bd = 6;
      const gx = Math.floor(X[i] / 6), gz = Math.floor(Z[i] / 6); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of grid.get((gx + a) * 100003 + gz + b) || []) { if (j === i || owner[j] === ri) continue; const d = Math.hypot(X[j] - X[i], Z[j] - Z[i]); if (d < bd) { bd = d; best = j; } }
      if (best >= 0) { adj[i].push(best, bd + 1); adj[best].push(i, bd + 1); } } }); }
  return RG = { X, Z, adj, key, id };
}
function roadSegsNear(x, z, maxD, n) { // the n nearest roads (one point on each), nearest first
  const per = new Map();
  roadsP.forEach((r, ri) => { for (let k = 0; k + 1 < r.p.length; k++) { const a = r.p[k], b = r.p[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz; if (L2 < .01) continue;
    const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L2, 0, 1), px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(px - x, pz - z);
    if (d < maxD && (!per.has(ri) || d < per.get(ri).d)) { const L = Math.sqrt(L2); per.set(ri, { ri, k, d, px, pz, tx: dx / L, tz: dz / L }); } } });
  return [...per.values()].sort((a, b) => a.d - b.d).slice(0, n);
}
function startSeg() { const c = roadSegsNear(bus.x, bus.z, 80, 4); return c.find(q => roadsP[q.ri].cls < 3 && q.d < 20) || c[0]; }
function findRoute(dx, dz) { // the nearest road to the destination may be cut off at the area's edge: try the next ones
  const S = startSeg(); if (!S) return null;
  for (const E of roadSegsNear(dx, dz, 400, 8)) { const r = routeTo(S, E); if (r) return r; }
  return null;
}
function routeToward(dx, dz) { // as far as the roads of this area go towards a place beyond it: the reachable point that leaves the least way to go
  const S = startSeg(); if (!S) return null;
  const G = roadGraph(), N = G.X.length, nid = q => G.id.get(G.key(q)), rs = roadsP[S.ri], sa = nid(rs.p[S.k]), sb = nid(rs.p[S.k + 1]);
  const fwd = S.tx * Math.sin(bus.h) + S.tz * Math.cos(bus.h) >= 0, dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N), heap = [];
  const push = (i, d, p) => { if (d >= dist[i]) return; dist[i] = d; prev[i] = p; heap.push([d, i]); let c = heap.length - 1; while (c) { const q = (c - 1) >> 1; if (heap[q][0] <= heap[c][0]) break; [heap[q], heap[c]] = [heap[c], heap[q]]; c = q; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const a = 2 * c + 1, b = a + 1; let m = c; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  if (sb !== undefined) push(sb, Math.hypot(G.X[sb] - S.px, G.Z[sb] - S.pz) + (fwd ? 0 : 60), -2);
  if (sa !== undefined && !rs.ow) push(sa, Math.hypot(G.X[sa] - S.px, G.Z[sa] - S.pz) + (fwd ? 60 : 0), -2);
  let best = -1, bs = Infinity;
  while (heap.length) { const [d, i] = pop(); if (done[i]) continue; done[i] = 1; const sc = d * .25 + Math.hypot(G.X[i] - dx, G.Z[i] - dz); if (sc < bs) { bs = sc; best = i; }
    const a = G.adj[i]; for (let k = 0; k < a.length; k += 2) push(a[k], d + a[k + 1], i); }
  if (best < 0) return null;
  const chain = []; for (let i = best; i >= 0; i = prev[i]) chain.push([G.X[i], G.Z[i]]); chain.reverse();
  const pts = [[S.px, S.pz]]; for (const q of chain) if (Math.hypot(q[0] - pts[pts.length - 1][0], q[1] - pts[pts.length - 1][1]) > .3) pts.push(q);
  return pts.length > 1 ? pts : null; }
function routeTo(S, E) {
  const G = roadGraph(), N = G.X.length, nid = q => G.id.get(G.key(q));
  const rs = roadsP[S.ri], re = roadsP[E.ri], sa = nid(rs.p[S.k]), sb = nid(rs.p[S.k + 1]), ea = nid(re.p[E.k]), eb = nid(re.p[E.k + 1]);
  const fwd = S.tx * Math.sin(bus.h) + S.tz * Math.cos(bus.h) >= 0, D_ = (i, x, z) => Math.hypot(G.X[i] - x, G.Z[i] - z);
  if (S.ri === E.ri && S.k === E.k) { const ahead = (E.px - S.px) * S.tx + (E.pz - S.pz) * S.tz >= 0; if (ahead ? true : !rs.ow) return [[S.px, S.pz], [E.px, E.pz]]; }
  const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), heap = [];
  const push = (i, d, p) => { if (d >= dist[i]) return; dist[i] = d; prev[i] = p; heap.push(d, i); let c = heap.length / 2 - 1; while (c) { const q = (c - 1) >> 1; if (heap[q * 2] <= heap[c * 2]) break; for (const o of [0, 1]) { const t = heap[q * 2 + o]; heap[q * 2 + o] = heap[c * 2 + o]; heap[c * 2 + o] = t; } c = q; } };
  const pop = () => { const d = heap[0], i = heap[1], ld = heap.pop(), li = heap.pop(); if (heap.length) { heap[1] = ld; heap[0] = li; let c = 0; const n = heap.length / 2;
      for (;;) { const a = 2 * c + 1, b = a + 1; let m = c; if (a < n && heap[a * 2] < heap[m * 2]) m = a; if (b < n && heap[b * 2] < heap[m * 2]) m = b; if (m === c) break; for (const o of [0, 1]) { const t = heap[m * 2 + o]; heap[m * 2 + o] = heap[c * 2 + o]; heap[c * 2 + o] = t; } c = m; } }
    return [d, i]; };
  if (sb !== undefined) push(sb, D_(sb, S.px, S.pz) + (fwd ? 0 : 60), -2); // along the road's direction; turning round costs a little
  if (sa !== undefined && !rs.ow) push(sa, D_(sa, S.px, S.pz) + (fwd ? 60 : 0), -2);
  let best = Infinity, bestEnd = -1;
  while (heap.length) { const [d, i] = pop(); if (d > dist[i]) continue; if (d >= best) break;
    if (i === ea) { const t = d + D_(ea, E.px, E.pz); if (t < best) { best = t; bestEnd = i; } }
    if (i === eb && !re.ow) { const t = d + D_(eb, E.px, E.pz); if (t < best) { best = t; bestEnd = i; } }
    const a = G.adj[i]; for (let k = 0; k < a.length; k += 2) push(a[k], d + a[k + 1], i); }
  if (bestEnd < 0) return null;
  const chain = []; for (let i = bestEnd; i >= 0; i = prev[i]) chain.push([G.X[i], G.Z[i]]); chain.reverse();
  const pts = [[S.px, S.pz], ...chain, [E.px, E.pz]], clean = [pts[0]];
  for (const q of pts) if (Math.hypot(q[0] - clean[clean.length - 1][0], q[1] - clean[clean.length - 1][1]) > .3) clean.push(q);
  return clean;
}
function nameAt(x, z) { let b = null, bd = 16; for (const r of roadsP) { if (!r.name) continue; for (let k = 0; k + 1 < r.p.length; k++) { const d = segD(x, z, r.p[k], r.p[k + 1]); if (d < bd) { bd = d; b = r; } } } return b; }
function maneuvers(pts, cum) {
  const at = s => { s = clamp(s, 0, cum[cum.length - 1]); let k = 1; while (k < cum.length - 1 && cum[k] < s) k++; const f = (s - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1); return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f]; };
  const hd = (s0, s1) => { const a = at(s0), b = at(s1); return Math.atan2(b[0] - a[0], b[1] - a[1]); };
  const raw = []; for (let k = 1; k < pts.length - 1; k++) { const s = cum[k], dA = wrapA(hd(s, s + 9) - hd(s - 9, s)); if (Math.abs(dA) > .3) raw.push({ s, a: dA }); }
  const out = []; for (const r of raw) { const last = out[out.length - 1]; if (last && r.s - last.s0 < 30) { last.a = wrapA(hd(last.s0 + 0, r.s + 12) - hd(last.s0 - 12, last.s0)); last.s1 = r.s; } else out.push({ s0: r.s, s1: r.s, a: r.a }); }
  const L = cum[cum.length - 1], man = [];
  for (const m of out) { const A = Math.abs(m.a); if (A < .55 || m.s0 < 6) continue; const side = m.a > 0 ? 'left' : 'right';
    const type = A > 2.5 ? 'uturn' : A > 1.05 ? side : 'slight ' + side; const [x, z] = at(m.s1 + 18), r = nameAt(x, z);
    man.push({ s: m.s0, type, road: r ? r.name : '', roadMl: r ? r.ml : '' }); }
  man.push({ s: L, type: 'arrive', road: '' });
  return man;
}
function navTarget(x, z) { // a destination beyond this area: the point where the way to it leaves the area (the next area is built before the bus gets there)
  const m = 60, [a, b, c, d] = bounds; if (x > a + m && x < c - m && z > b + m && z < d - m) return null;
  const dx = x - bus.x, dz = z - bus.z; let t = 1; for (const [p, q, lo, hi] of [[bus.x, dx, a + m, c - m], [bus.z, dz, b + m, d - m]]) { if (q > 0) t = Math.min(t, (hi - p) / q); else if (q < 0) t = Math.min(t, (lo - p) / q); }
  t = Math.max(0, t); return [bus.x + dx * t, bus.z + dz * t]; }
function navTo(x, z, name) {
  let via = navTarget(x, z), pts = via ? routeToward(x, z) : findRoute(x, z); if (!pts && !via) { pts = routeToward(x, z); via = !!pts; } // no way to it on this area's roads: get as close as they go
  if (!pts) { $('bmInfo').textContent = 'No road route to there from here'; return false; }
  const cum = cumul(pts), end = pts[pts.length - 1], extra = via ? Math.hypot(x - end[0], z - end[1]) * 1.3 : 0;
  nav = { dest: { x, z, name: name || 'Dropped pin' }, pts, cum, len: cum[cum.length - 1], man: maneuvers(pts, cum), idx: 0, off: 0, arrived: 0, via: !!via, extra, t0: performance.now() };
  if (via) nav.man[nav.man.length - 1] = { ...nav.man[nav.man.length - 1], type: 'straight' };
  drawNavLine(); $('bmInfo').textContent = `${nav.dest.name} · ${fmtDist(nav.len + nav.extra)} · ${Math.max(1, Math.round((nav.len + nav.extra) / 7 / 60))} min`; $('nav').hidden = false; updateNav(0, true); return true;
}
function clearNav() { nav = null; if (navMesh) { root.remove(navMesh); navMesh.geometry.dispose(); navMesh = null; } $('nav').hidden = true; $('bmInfo').textContent = ''; }
function drawNavLine() {
  if (navMesh) { root.remove(navMesh); navMesh.geometry.dispose(); }
  const p = nav.pts, pos = [], idx = [], w = .9;
  for (let k = 0; k < p.length; k++) { const a = p[Math.max(0, k - 1)], b = p[Math.min(p.length - 1, k + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * w, nz = (b[0] - a[0]) / L * w, y = elevAt(p[k][0], p[k][1]) + .3;
    pos.push(p[k][0] + nx, y, p[k][1] + nz, p[k][0] - nx, y, p[k][1] - nz); if (k) { const o = (k - 1) * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  navMesh = new THREE.Mesh(g, navLine); navMesh.renderOrder = 3; navMesh.frustumCulled = false; root.add(navMesh);
}
const fmtDist = m => m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1) + ' km' : (m > 100 ? Math.round(m / 50) * 50 : Math.max(5, Math.round(m / 10) * 10)) + ' m';
const ARROW = { left: '⬅', right: '➡', 'slight left': '⬉', 'slight right': '⬈', uturn: '↶', arrive: '⚑', straight: '⬆' };
let navT = 0;
function updateNav(dt, force) {
  if (!nav || (!force && (navT += dt) < .25)) return; navT = 0;
  const p = nav.pts, c = nav.cum; let bi = nav.idx, bd = 1e9, bs = 0;
  for (let k = Math.max(0, nav.idx - 6); k < Math.min(p.length - 1, nav.idx + 80); k++) { const a = p[k], b = p[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = clamp(((bus.x - a[0]) * dx + (bus.z - a[1]) * dz) / L2, 0, 1), d = Math.hypot(a[0] + dx * t - bus.x, a[1] + dz * t - bus.z);
    if (d < bd) { bd = d; bi = k; bs = c[k] + t * Math.sqrt(L2); } }
  nav.idx = bi; nav.off = bd > 30 ? nav.off + .25 : 0;
  if (nav.off > 2) { const d = nav.dest; if (!navTo(d.x, d.z, d.name)) clearNav(); return; } // a wrong turn: find a new way
  const left = nav.len - bs, m = nav.man.find(q => q.s > bs + 3) || nav.man[nav.man.length - 1], toM = Math.max(0, m.s - bs);
  if (nav.via && left < 60 && !force && performance.now() - nav.t0 > 3000) { const d = nav.dest; if (!navTo(d.x, d.z, d.name)) clearNav(); return; } // near the edge of the area: the way carries on from here
  if (nav.via && left < 18) { const far = Math.hypot(nav.dest.x - bus.x, nav.dest.z - bus.z), b = Math.atan2(nav.dest.x - bus.x, nav.dest.z - bus.z) - bus.h, a = Math.atan2(Math.sin(b), Math.cos(b)); // the roads here go no closer: point the way
    $('navA').textContent = Math.abs(a) < .5 ? ARROW.straight : a > 0 ? ARROW.left : ARROW.right; $('navD').textContent = fmtDist(far); $('navT').textContent = 'Head towards ' + nav.dest.name; $('navR').textContent = ''; return; }
  if (left < 18) { if (!nav.arrived) nav.arrived = performance.now(); $('navA').textContent = '⚑'; $('navD').textContent = 'You have arrived'; $('navT').textContent = nav.dest.name; $('navR').textContent = '';
    if (performance.now() - nav.arrived > 8000) clearNav(); return; }
  $('navA').textContent = toM > 600 && m.type !== 'arrive' ? ARROW.straight : ARROW[m.type] || ARROW.straight;
  $('navD').textContent = fmtDist(toM);
  const onto = m.road ? (m.roadMl ? ` onto ${m.road} (${m.roadMl})` : ` onto ${m.road}`) : '';
  $('navT').textContent = m.type === 'arrive' ? nav.dest.name : toM > 600 ? 'Continue straight' + (nameAt(bus.x, bus.z)?.name ? ' on ' + nameAt(bus.x, bus.z).name : '') : m.type === 'uturn' ? 'Make a U-turn' + onto : `Turn ${m.type}` + onto;
  $('navR').textContent = `${fmtDist(left + nav.extra)} · ${Math.max(1, Math.round((left + nav.extra) / 7 / 60))} min to ${nav.dest.name}`;
}
function drawNavOn(c, P, lw) { // the route and the destination pin, on the minimap or the big map
  if (!nav) return; c.save(); c.strokeStyle = '#1a73e8'; c.lineWidth = lw; c.lineCap = c.lineJoin = 'round'; c.beginPath();
  for (let k = Math.max(0, nav.idx); k < nav.pts.length; k++) { const [x, y] = P(k === nav.idx ? [bus.x, bus.z] : nav.pts[k]); k === nav.idx ? c.moveTo(x, y) : c.lineTo(x, y); } c.stroke();
  if (nav.via) { const e = P(nav.pts[nav.pts.length - 1]), f = P([nav.dest.x, nav.dest.z]); c.setLineDash([lw * 1.2, lw * 1.4]); c.beginPath(); c.moveTo(e[0], e[1]); c.lineTo(f[0], f[1]); c.stroke(); c.setLineDash([]); }
  const [x, y] = P([nav.dest.x, nav.dest.z]); c.fillStyle = '#e53935'; c.strokeStyle = '#fff'; c.lineWidth = lw * .45; c.beginPath(); c.arc(x, y - lw * 2.2, lw * 1.4, Math.PI * .85, Math.PI * .15); c.lineTo(x, y); c.closePath(); c.fill(); c.stroke(); c.restore();
}
// the big map: drag to move, wheel or pinch to zoom, tap a spot or a search result to go there
const BM = { cx: 0, cz: 0, sc: 1, ptr: new Map(), moved: 0, t0: 0, pinch: 0 };
function openMap() { const m = $('bigmap'); m.hidden = false; BM.sel = null; $('bmArea').textContent = REGION.name; $('mres').hidden = true; updateCard(); for (const k in keys) keys[k] = false; toggleMenu(false); BM.cx = bus.x; BM.cz = bus.z; BM.sc = Math.min(innerWidth, innerHeight) / 900; sizeBM(); drawBigMap(); $('mq').value = ''; }
function closeMap() { $('bigmap').hidden = true; $('mq').blur(); }
function sizeBM() { const cv = $('bm'), r = devicePixelRatio || 1; cv.width = innerWidth * r; cv.height = innerHeight * r; }
function drawBigMap() {
  if ($('bigmap').hidden) return; const cv = $('bm'), c = cv.getContext('2d'), r = devicePixelRatio || 1, W = cv.width, H = cv.height, [x0, z0] = bounds;
  const P = q => [((q[0] - BM.cx) * BM.sc) * r + W / 2, ((q[1] - BM.cz) * BM.sc) * r + H / 2];
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#5f7a4a'; c.fillRect(0, 0, W, H);
  if (CITY) { const path = (f, i0) => { c.beginPath(); for (let i = i0; i + 1 < f.length; i += 2) { const x = (f[i] - BM.cx) * BM.sc * r + W / 2, y = (f[i + 1] - BM.cz) * BM.sc * r + H / 2; i === i0 ? c.moveTo(x, y) : c.lineTo(x, y); } };
    if (CITY.ocean) { c.fillStyle = '#2f7fb0'; path(CITY.ocean, 0); c.closePath(); c.fill(); } // the Arabian Sea, all along the coast and out to the horizon
    for (const f of CITY.water || []) { c.fillStyle = ['#2f7fb0', '#4a93c2', '#e4d3a2'][f[0]]; path(f, 1); c.closePath(); c.fill(); }
    c.strokeStyle = '#4a93c2'; c.lineCap = c.lineJoin = 'round'; for (const f of CITY.rivers || []) { c.lineWidth = Math.max(1, f[0] * BM.sc * r); path(f, 1); c.stroke(); } }
  if (CITY) { c.lineCap = c.lineJoin = 'round'; for (const cls of [2, 1, 0]) { if (cls === 2 && BM.sc < .06) continue; c.strokeStyle = ['#f6c343', '#fbfaf3', 'rgba(251,250,243,.75)'][cls]; c.lineWidth = Math.max(1, [5, 3.2, 2][cls] * Math.min(1.6, BM.sc * 3)) * r; c.beginPath();
      for (const rd of CITY.roads) { if (rd[0] !== cls) continue; for (let i = 1; i < rd.length; i += 2) { const x = (rd[i] - BM.cx) * BM.sc * r + W / 2, y = (rd[i + 1] - BM.cz) * BM.sc * r + H / 2; i === 1 ? c.moveTo(x, y) : c.lineTo(x, y); } } c.stroke(); } }
  c.setTransform(BM.sc / mapK * r, 0, 0, BM.sc / mapK * r, (x0 - BM.cx) * BM.sc * r + W / 2, (z0 - BM.cz) * BM.sc * r + H / 2); c.imageSmoothingEnabled = true; c.drawImage(mapImg, 0, 0); c.setTransform(1, 0, 0, 1, 0, 0);
  drawNavOn(c, P, 6 * r);
  c.textAlign = 'center'; c.textBaseline = 'middle'; const placed = [], free = (x0, y0, x1, y1) => { for (const q of placed) if (x0 < q[2] && x1 > q[0] && y0 < q[3] && y1 > q[1]) return false; placed.push([x0, y0, x1, y1]); return true; };
  const TOP = { Town: 0, Beach: 1, Airport: 1, 'Railway station': 1, 'Bus station': 2, Place: 3, Junction: 6, Landmark: 5, Road: 9, Shop: 9 };
  const cand = navIdx.filter(q => (TOP[q.k] ?? 4) < 9 && !(q.k === 'Junction' && BM.sc < .35)).map(q => ({ q, p: (TOP[q.k] ?? (q.ic ? 4 : 5)) + (q.far ? .5 : 0) })).sort((a, b) => a.p - b.p);
  for (const { q } of cand) { const [x, y] = P([q.x, q.z]); if (x < -60 || y < -30 || x > W + 60 || y > H + 30) continue;
    const town = q.k === 'Town', fs = (town ? 15 : q.k === 'Place' ? 12.5 : 11.5) * r, label = town ? q.en.toUpperCase() : q.en; c.font = `${town ? 900 : 700} ${fs}px system-ui`;
    const tw = c.measureText(label).width, ic = q.ic ? 11 * r : 0, ly = ic ? y + ic + fs * .7 : y;
    if (ic) { if (!free(x - ic, y - ic, x + ic, y + ic)) continue; c.fillStyle = 'rgba(8,14,16,.85)'; c.beginPath(); c.arc(x, y, ic, 0, 7); c.fill(); c.strokeStyle = RING[q.k] || '#f5b800'; c.lineWidth = 2 * r; c.stroke(); c.font = `${13 * r}px system-ui`; c.fillStyle = '#fff'; c.fillText(q.ic, x, y + r); c.font = `700 ${fs}px system-ui`; }
    if (!free(x - tw / 2 - 3 * r, ly - fs * .6, x + tw / 2 + 3 * r, ly + fs * .6)) continue;
    c.lineWidth = 3.5 * r; c.strokeStyle = 'rgba(0,0,0,.75)'; c.fillStyle = town ? '#f5b800' : '#fff'; c.strokeText(label, x, ly); c.fillText(label, x, ly); }
  c.textBaseline = 'alphabetic';
  if (BM.sel && !(nav && nav.dest.x === BM.sel.x && nav.dest.z === BM.sel.z)) { const [x, y] = P([BM.sel.x, BM.sel.z]), l = 6 * r; c.save(); c.fillStyle = '#f5b800'; c.strokeStyle = '#111'; c.lineWidth = 2.5 * r; c.beginPath(); c.arc(x, y - l * 2.2, l * 1.4, Math.PI * .85, Math.PI * .15); c.lineTo(x, y); c.closePath(); c.fill(); c.stroke(); c.restore(); }
  const [bx, by] = P([bus.x, bus.z]); c.save(); c.translate(bx, by); c.rotate(-bus.h + Math.PI); c.fillStyle = '#c8102e'; c.strokeStyle = '#fff'; c.lineWidth = 3 * r; c.beginPath(); c.moveTo(0, -14 * r); c.lineTo(9 * r, 10 * r); c.lineTo(-9 * r, 10 * r); c.closePath(); c.fill(); c.stroke(); c.restore();
}
function bmPick(x, z, name) { BM.sel = { x, z, name }; $('mres').hidden = true; $('mq').blur(); updateCard(); }
function updateCard() { // the card at the bottom of the map: the chosen place (Directions, Teleport), or the current route (Clear route)
  const card = $('bmCard'), sel = BM.sel; card.hidden = !sel && !nav; if (card.hidden) return;
  const onRoute = nav && (!sel || (Math.abs(nav.dest.x - sel.x) < 1 && Math.abs(nav.dest.z - sel.z) < 1));
  $('bmName').textContent = sel ? sel.name : nav.dest.name;
  $('bmInfo').textContent = onRoute ? `Route · ${fmtDist(nav.len + nav.extra)} · ${Math.max(1, Math.round((nav.len + nav.extra) / 7 / 60))} min` : `${fmtDist(Math.hypot(sel.x - bus.x, sel.z - bus.z))} away`;
  $('bmGo').hidden = $('bmTp').hidden = !sel || onRoute; $('bmClr').hidden = !nav; }
function teleport(x, z) { // go straight there: in this area the vehicle is moved; elsewhere that area is built around the spot
  closeMap(); const r = regionAt(x, z); if (!r) return;
  if (r.id === REGION.id) { spawnAt(x, z); if (busHits(bus.x, bus.z, bus.h)) placeOnNearestRoad(); bus.v = 0; camSnap = true; return; }
  switchRegion(r, tripState({ r: r.id, x, z, v: 0, go: 1, nav: undefined })); }
function listPlaces(q) {
  const box = $('mres'); box.textContent = ''; q = q.trim().toLowerCase(); box.hidden = !q; if (!q) return;
  const hits = (q ? navIdx.filter(p => p.en.toLowerCase().includes(q) || p.ml.includes(q) || p.k.toLowerCase().includes(q)) : navIdx.filter(p => p.ic || p.k === 'Town' || p.k === 'Place'))
    .map(p => ({ p, d: Math.hypot(p.x - bus.x, p.z - bus.z), pre: q && p.en.toLowerCase().startsWith(q) ? 0 : 1 })).sort((a, b) => a.pre - b.pre || a.d - b.d).slice(0, 12);
  for (const { p, d } of hits) { const b = document.createElement('button'); b.innerHTML = `<b></b><span></span>`; b.firstChild.textContent = (p.ic ? p.ic + ' ' : '') + p.en + (p.ml ? ' · ' + p.ml : ''); b.lastChild.textContent = `${p.k} · ${fmtDist(d)}`;
    b.onclick = () => { bmPick(p.x, p.z, p.en); BM.cx = (p.x + bus.x) / 2; BM.cz = (p.z + bus.z) / 2; BM.sc = clamp(Math.min(innerWidth, innerHeight) * .7 / Math.max(80, Math.hypot(p.x - bus.x, p.z - bus.z)), .02, 2); drawBigMap(); }; box.appendChild(b); }
}
function initMapUI() {
  const cv = $('bm');
  $('bMap').onclick = () => $('bigmap').hidden ? openMap() : closeMap(); $('mapbox').onclick = openMap;
  $('bmX').onclick = closeMap; $('bmGo').onclick = () => { if (BM.sel && navTo(BM.sel.x, BM.sel.z, BM.sel.name)) closeMap(); else updateCard(); }; $('bmTp').onclick = () => { if (BM.sel) teleport(BM.sel.x, BM.sel.z); }; $('bmClr').onclick = () => { clearNav(); updateCard(); drawBigMap(); }; $('navX').onclick = clearNav;
  $('mq').oninput = e => listPlaces(e.target.value); $('mq').onkeydown = e => { if (e.key === 'Escape') closeMap(); if (e.key === 'Enter') $('mres').firstChild?.click(); e.stopPropagation(); };
  addEventListener('resize', () => { if (!$('bigmap').hidden) { sizeBM(); drawBigMap(); } });
  const zoom = k => { BM.sc = clamp(BM.sc * k, .02, 6); drawBigMap(); }; $('bmZin').onclick = () => zoom(1.6); $('bmZout').onclick = () => zoom(1 / 1.6); $('bmMe').onclick = () => { BM.cx = bus.x; BM.cz = bus.z; drawBigMap(); };
  cv.addEventListener('wheel', e => { e.preventDefault(); const k = Math.exp(-e.deltaY * .0015), wx = BM.cx + (e.clientX - innerWidth / 2) / BM.sc, wz = BM.cz + (e.clientY - innerHeight / 2) / BM.sc; BM.sc = clamp(BM.sc * k, .02, 6); BM.cx = wx - (e.clientX - innerWidth / 2) / BM.sc; BM.cz = wz - (e.clientY - innerHeight / 2) / BM.sc; drawBigMap(); }, { passive: false });
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); BM.ptr.set(e.pointerId, [e.clientX, e.clientY]); if (BM.ptr.size === 1) { BM.moved = 0; BM.t0 = performance.now(); } BM.pinch = 0; });
  cv.addEventListener('pointermove', e => { const o = BM.ptr.get(e.pointerId); if (!o) return; const nw = [e.clientX, e.clientY];
    if (BM.ptr.size === 1) { BM.cx -= (nw[0] - o[0]) / BM.sc; BM.cz -= (nw[1] - o[1]) / BM.sc; BM.moved += Math.hypot(nw[0] - o[0], nw[1] - o[1]); }
    else { const [a, b] = [...BM.ptr.values()], d0 = Math.hypot(a[0] - b[0], a[1] - b[1]); BM.ptr.set(e.pointerId, nw); const [a2, b2] = [...BM.ptr.values()], d1 = Math.hypot(a2[0] - b2[0], a2[1] - b2[1]); if (d0 > 0) BM.sc = clamp(BM.sc * d1 / d0, .02, 6); BM.moved += 99; }
    BM.ptr.set(e.pointerId, nw); drawBigMap(); });
  const up = e => { if (!BM.ptr.has(e.pointerId)) return; const single = BM.ptr.size === 1; BM.ptr.delete(e.pointerId);
    if (single && BM.moved < 8 && performance.now() - BM.t0 < 500) { const x = BM.cx + (e.clientX - innerWidth / 2) / BM.sc, z = BM.cz + (e.clientY - innerHeight / 2) / BM.sc;
      let nm = null, nd = 14 / BM.sc, at = null; for (const q of navIdx) { const d = Math.hypot(q.x - x, q.z - z); if (d < nd) { nd = d; nm = q.en; at = q; } } bmPick(at ? at.x : x, at ? at.z : z, nm || 'Dropped pin'); drawBigMap(); } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
}

// ---------- input ----------
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return; if (switching) { keys[e.code] = true; return; } // held keys still count once the next area is up
  if (!$('bigmap').hidden) { if (e.code === 'Escape' || e.code === 'KeyG' || e.code === 'KeyM') { e.preventDefault(); closeMap(); } return; } // the big map is open: no driving
  if ((e.code === 'KeyG' || e.code === 'KeyM') && !e.repeat && !$('menu').classList.contains('open')) { openMap(); return; }
  if (e.code === 'Escape' || e.code === 'Tab') { e.preventDefault(); if (!e.repeat) toggleMenu(); return; }
  if ($('menu').classList.contains('open')) { // the menu is open: the keys move through it, nothing drives
    const inList = document.activeElement?.parentElement?.id === 'pmList' || !$('pmBody').contains(document.activeElement);
    if (e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); if (inList) { pmSelect(pmSel - 1); pmItems()[pmSel].focus(); } }
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); if (inList) { pmSelect(pmSel + 1); pmItems()[pmSel].focus(); } }
    else if ((e.code === 'Enter' || e.code === 'ArrowRight') && inList) { e.preventDefault(); pmSelect(pmSel, true); }
    else if ((e.code === 'ArrowLeft' || e.code === 'Backspace') && !inList) { e.preventDefault(); pmItems()[pmSel].focus(); }
    return; }
  audio(); keys[e.code] = true;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'KeyF') { footKey(); return; }
  if (VP.foot && ['KeyV', 'KeyE', 'KeyP', 'KeyR', 'KeyH', 'KeyJ'].includes(e.code)) return; // nothing to drive on foot
  if (VP.foot && e.code === 'KeyC') { if (camMode <= 3 && !FOOT.far) FOOT.far = true; else if (camMode <= 3) { FOOT.far = false; setCam(4); } else if (camMode === 4) setCam(5); else setCam(0); return; } // near, further back, drone, top view
  if (e.code === 'KeyC') setCam((camMode + 1) % CAMS.length);
  if (e.code === 'Backquote' && !e.repeat) togglePerf();
  if (/^Digit[1-7]$/.test(e.code)) setCam(+e.code.slice(5) - 1);
  if (e.code === 'KeyE') setDoor(!bus.doorOpen);
  if (e.code === 'KeyP') toggleAuto();
  if (e.code === 'KeyN') jumpClock();
  if (e.code === 'KeyB') cycleRate();
  if (e.code === 'KeyT') toggleTilt();
  if (e.code === 'KeyL' && !e.repeat) setLights((lightMode + 1) % 3);
  if (e.code === 'KeyO') toggleLabels();
  if (e.code === 'KeyU') { muted = !muted; if (ac) muted ? ac.suspend() : ac.resume(); toast(muted ? 'Sound off' : 'Sound on'); }
  if (e.code === 'KeyR') repairBus();
  if (e.code === 'KeyV') setVehicle(VEHS[(VEHS.indexOf(VP) + 1) % VEHS.length].k);
  if (e.code === 'KeyJ' && !e.repeat) setTaxi(!taxi.on);
  if (e.code === 'KeyY') taxiAccept();
  if (e.code === 'KeyX') taxiReject();
  if (e.code === 'KeyK') setWeather((wxIdx + 1) % 3);
  if (e.code === 'KeyH') hornOn(true);
});
addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyH') hornOn(false); });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; hornOn(false); });
function toggleAuto() { bus.auto = !bus.auto; $('bAuto').classList.toggle('on', bus.auto); if (bus.auto) { bus.served.clear(); const pr = projectD(bus.x, bus.z, bus.rdir); if (pr.d > 20) resetBus(pr.s); } toast(bus.auto ? 'Autopilot on — sit back and enjoy the ride' : 'You are driving'); }
function toggleTilt() { if (tiltAuto) { tiltAuto = false; tilt = true; } else if (tilt) tilt = false; else { tiltAuto = true; tilt = true; } $('bTilt').textContent = tiltAuto ? 'Toy lens: auto' : tilt ? 'Toy lens: on' : 'Toy lens: off'; $('bTilt').classList.toggle('on', tilt && !tiltAuto); }
// your own headlights: L goes on (dipped) -> bright (main beam, reaching further and aimed higher) -> off -> on; they show from dusk
let lightMode = 1, curEm = 0;
function setLights(m) { lightMode = m; if (!headL || !VP) return; const hi = m === 2, on = m > 0 && !VP.foot, y0 = VP.k === 'scooter' ? 1.1 : 1;
  headL.position.set(0, y0, VP.len / 2); headL.target.position.set(0, hi ? -.35 : -1.2, VP.len / 2 + 25);
  headL.distance = hi ? 14 : 8; headL.angle = hi ? .5 : .62; headL.intensity = on ? curEm * (hi ? 6 : 4.5) : 0;
  busBeam.visible = on; busBeam.position.z = VP.len / 2 + 11.5 - 17; busBeam.scale.set(clamp(VP.hw / 1.25, .45, 1), 1, hi ? 1.35 : 1);
  const b = $('bLights'); if (b) { b.textContent = 'Lights: ' + ['off', 'on', 'bright'][m]; b.classList.toggle('on', on); } }
function toggleLabels() { showLabels = !showLabels; labels.forEach(l => l.visible = showLabels && camMode >= 4); $('bLbl').classList.toggle('on', showLabels); }
$('bAuto').onclick = () => { audio(); if (!VP.foot) toggleAuto(); };
$('bReset').onclick = () => { audio(); if (!VP.foot) repairBus(); };
$('bFresh').onclick = () => { const b = $('bFresh'); if (b.dataset.arm) { startOver(); return; } b.dataset.arm = 1; b.textContent = 'Tap again: clear your saved place, damage and fares'; b.classList.add('on'); setTimeout(() => { delete b.dataset.arm; b.textContent = 'Start over'; b.classList.remove('on'); }, 3500); }; // two taps, so a slip doesn't wipe your progress
$('bLights').onclick = () => setLights((lightMode + 1) % 3);
$('bGfx').onclick = () => setGfx((gfx + 1) % GFX.length); $('bPerf').onclick = togglePerf;
$('bTaxi').onclick = () => { if (!VP.foot) setTaxi(!taxi.on); }; $('tf').onclick = () => { audio(); footKey(); }; $('txY').onclick = taxiAccept; $('txN').onclick = taxiReject;
$('bDoor').onclick = () => { audio(); setDoor(!bus.doorOpen); };
$('bTime').onclick = jumpClock; $('bRate').onclick = cycleRate;
$('bWx').onclick = () => setWeather((wxIdx + 1) % 3);
$('bSeason').onclick = () => setSeason(SEASON ? 0 : 1);
// the pause menu: a list of sections on the left, the chosen one's options on the right; the game stands still while it is open
let pmSel = 0;
const pmItems = () => [...$('pmList').children];
function pmSelect(i, open) { const it = pmItems(); pmSel = (i + it.length) % it.length; it.forEach((b, k) => b.classList.toggle('sel', k === pmSel)); const sec = it[pmSel].dataset.sec;
  if (sec) document.querySelectorAll('#pmBody section').forEach(x => x.classList.toggle('on', x.dataset.sec === sec));
  if (open) { const go = it[pmSel].dataset.go; if (go === 'resume') toggleMenu(false); else if (go === 'map') openMap(); else { const b = document.querySelector('#pmBody section.on button'); b?.focus(); } } }
function pmInfoText() { $('pmInfo').textContent = [REGION.name || '', $('clk').textContent + ' ' + $('clkd').textContent, VP.name, 'Damage ' + Math.round(bus.dmg) + '%'].filter(Boolean).join('  ·  '); }
function toggleMenu(open) { if (open !== false && !$('bigmap').hidden) closeMap(); const m = $('menu'), o = open ?? !m.classList.contains('open'); if (o === m.classList.contains('open')) return; m.classList.toggle('open', o); $('bMenu').setAttribute('aria-expanded', o); $('bMenu').textContent = o ? '✕' : '☰';
  if (o) { if (document.pointerLockElement) document.exitPointerLock(); for (const k in keys) keys[k] = false; touch.l = touch.r = touch.g = touch.b = 0; pmSelect(0); if (!document.querySelector('#pmBody section.on')) document.querySelector('#pmBody section').classList.add('on'); pmInfoText(); pmItems()[0].focus({ preventScroll: true }); } }
pmItems().forEach((b, i) => { b.onmouseenter = () => pmSelect(i); b.onclick = () => { audio(); pmSelect(i, true); }; });
const gamePaused = () => $('menu').classList.contains('open') || !$('bigmap').hidden;
$('bMenu').onclick = () => toggleMenu(); $('stage').addEventListener('pointerdown', () => toggleMenu(false));
$('bTilt').onclick = toggleTilt; $('bLbl').onclick = toggleLabels;
VEHS.forEach(v => { const b = document.createElement('button'); b.textContent = v.ic + ' ' + v.name; b.dataset.k = v.k; b.onclick = () => { audio(); setVehicle(v.k); }; $('vehs').appendChild(b); });
CAMS.forEach((n, i) => { const b = document.createElement('button'); b.textContent = n; b.onclick = () => { audio(); setCam(i); }; $('cams').appendChild(b); });
for (const [id, k] of [['tl', 'l'], ['tr', 'r'], ['tg', 'g'], ['tb', 'b']]) { const el = $(id); el.addEventListener('pointerdown', e => { e.preventDefault(); audio(); touch[k] = 1; el.setPointerCapture(e.pointerId); }); for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, () => touch[k] = 0); }
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); sizeRT(); });

// ---------- boot ----------
function keepAdded(fn) { const n0 = root.children.length; fn(); for (let i = n0; i < root.children.length; i++) root.children[i].userData.keep = true; }
// ---------- changing area in place: everything built for one area is taken down, and its state set back to how a fresh page has it ----------
let areaBase = null, AREA0 = null; // the scene as it was before any area was built; the starting state of you, on foot, and the taxi work
const resOf = (o, set) => o.traverse(q => { if (q.geometry) set.add(q.geometry); // the geometry, materials and textures an object draws with
  for (const m of [].concat(q.material || [])) { set.add(m); for (const k in m) if (m[k]?.isTexture) set.add(m[k]); if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k].value; if (v?.isTexture) set.add(v); else if (Array.isArray(v)) v.forEach(x => x?.isTexture && set.add(x)); } } });
function resetArea() {
  if (VP.foot) footMode(false); if (pvMesh) { pvMesh.removeFromParent(); poolModel(pvMesh); pvMesh = null; } // your vehicle's model goes back to the pool, to be used again
  while (leftVehs.length) removeLeft(leftVehs[0], true); taxiFigRemove(); clearNav(); if (sirenOsc) sirenOn(false);
  const old = new Set();
  for (const [base, par] of [[areaBase.root, root], [areaBase.scene, scene]]) for (const o of par.children.slice()) if (!base.has(o)) { resOf(o, old); o.traverse(q => { if (q.isInstancedMesh || q.isLight) q.dispose?.(); }); o.removeFromParent(); }
  if (TERR) { old.add(terrU.uTerrT.value[0]); terrU.uTerrT.value[0] = null; terrU.uTerrN.value.z = 0; } TERR = null;
  KEEP_ARRAYS = true; GEOS.length = 0; D = null; _wp = null; seaGrid = null; roadGrid = null; RG = null; forestGrid = null; localEnds = null; mapImg = null;
  stops = []; links = []; jAdj = []; roadsP = []; routeS = []; bHash.clear(); bPolys.length = 0; oHash.clear(); rHash.clear(); flyEnds.clear(); lampReg.clear(); tiles.clear(); tileQ = []; tileT = 0;
  forestDim = 0; showerT = 60; showerOn = 0; showerAmt = 0; hillGroundMat = null; pillarsMoved = 0; flyProf = null; bldMoved = bldDropped = 0;
  stopPin = null; nextStopRef = null; HUMPS.length = 0; humpHash.clear(); locals.length = 0; SIGNS.length = 0; signT = 0; vehicles.length = 0;
  CROSS.length = 0; bridgeOpen = 0; train = null; templeLamps = null; zooAnimals.length = 0; zooBirds = null; zooC = null; airT = 0; airPlane = null; airRW = null;
  adMat = null; streetLamps.length = 0; roofSpots.length = 0; rainSys = null; puddles = null; roadMat = null; lightning = 0;
  police = null; polices.length = 0; crossers.length = 0; crossT = 0; crowdSets = []; festPts = null; festStars = null; busyHere = [];
  themeVeh.length = 0; themeVT = 0; themeStats = null; dogs.length = 0; wild.length = 0; herds.length = 0; wildT = 0; wildMeetT = 90; wildSolid = [];
  blockers.length = 0; dynObs.length = 0; lcross = []; thruTrains = []; procs = []; procT = 45; bellT = 0; areaTags = new Set(); temples = []; onamPts = null; seaPts = []; seaT = 0;
  farChunks.length = 0; signals.length = 0; sigOfJ.clear(); specials.length = 0; specT = 25; peds.length = 0; pedsByRoute.clear(); pedIM = {}; riders.length = 0;
  busG = null; busWheels = []; doorPanel = headL = busGlass = undefined; busBeam = null; busKids = null; decals.length = 0; smoke.length = 0;
  skidIM = null; skidN = 0; smokeP = []; footFx.length = 0; parkedVeh.length = 0; labels = []; cinePts = []; cineIdx = -1; navIdx = []; tea.people.length = 0; tea.signs.length = 0;
  for (const [o, o0] of [[bus, AREA0.bus], [FOOT, AREA0.FOOT], [taxi, AREA0.taxi]]) { for (const k in o) delete o[k]; Object.assign(o, structuredClone(o0)); }
  VP = VEHS[0]; camSnap = false; CB.t = 0;
  return old;
}
function disposeUnused(old) { // after the new area is built: free what the old one used and the new one does not (shared models, materials and textures stay)
  const keep = new Set(ENVS); resOf(scene, keep); for (const a of Object.values(vehPool)) for (const m of a) resOf(m, keep); if (footRigG) resOf(footRigG, keep);
  for (const m of Object.values(matCache)) keep.add(m); for (const [m] of envMats) if (m.userData.perm) keep.add(m);
  let n = 0; for (const x of old) if (x && !keep.has(x)) { x.dispose(); if (x.isMaterial) x.userData.gone = true; n++; }
  for (let i = envMats.length - 1; i >= 0; i--) if (envMats[i][0].userData.gone) envMats.splice(i, 1);
  return n; }
async function start(saved) {
  const dog = setTimeout(() => { const m = $('loadmsg'); if ($('load') && m && !/Could not/.test(m.textContent)) m.textContent += ' (this is taking very long: reload the page; if it keeps happening, the browser may be short of memory or graphics power)'; }, 45000);
  renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); const m = $('loadmsg'); if (m) m.textContent = 'Could not start: the graphics card stopped (WebGL context lost). Reload the page.'; }, { once: true });
  try {
    setLoad('Loading the map of Thiruvananthapuram…', .05);
    const trip = readTrip(); if (trip) saved = Object.assign({}, saved || {}, trip); else if (!saved || saved.x === undefined) { const sv = readSave(); if (sv) saved = Object.assign({}, saved || {}, sv); } SEASON = saved && saved.ssn ? 1 : 0;
    REGIONS = window.TRIV_REGIONS ? TRIV_REGIONS.index : await (await fetch('regions/index.json?v=' + BUILD, { cache: 'no-cache' })).json();
    CITY = window.TRIV_REGIONS ? TRIV_REGIONS.city : await fetch('regions/city.json?v=' + BUILD, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);
    await document.fonts.load('800 40px "Baloo Chettan 2"', 'പാളയം').catch(() => {});
    areaBase = { root: new Set(root.children), scene: new Set(scene.children) }; AREA0 = { bus: structuredClone(bus), FOOT: structuredClone(FOOT), taxi: structuredClone(taxi) }; for (const [m] of envMats) m.userData.perm = true; // what stays when the area changes
    initMapUI(); toggleTilt(); toggleTilt(); toggleTilt();
    await buildArea(saved);
    window.claude?.hot?.snapshot?.(() => tripState());
    setInterval(writeSave, 5000); addEventListener('pagehide', writeSave); document.addEventListener('visibilitychange', () => { if (document.hidden) writeSave(); }); // keep progress
    setLoad('Ready', 1); setTimeout(() => { const l = $('load'); l.classList.add('gone'); setTimeout(() => l.remove(), 450); }, 250); // fade the loading screen out
    loop();
  } catch (err) { console.error(err); $('loadmsg').textContent = 'Could not start: ' + err.message; }
  clearTimeout(dog);
}
async function buildArea(saved) { // everything one area of the city is made of, and where you are in it: run at the start, and again (after resetArea) on each change of area
  let rid = saved && REGIONS.some(r => r.id === saved.r) ? saved.r : null;
  if (saved && saved.x !== undefined) { const at = regionAt(saved.x, saved.z); if (at && at.id !== rid) rid = at.id; } // a trip saved with an older map: the area that really holds the spot
  if (!rid && saved && saved.x !== undefined) rid = regionAt(saved.x, saved.z)?.id;
  if (!rid) { saved = null; rid = (REGIONS.find(r => r.name === 'East Fort') || REGIONS[0]).id; }
  REGION = REGIONS.find(r => r.id === rid);
  if ($('loadh')) $('loadh').textContent = REGION.name; setLoad(`Loading ${REGION.name}…`, .08);
  D = await loadRegionData(rid); setupTerrain(); // each area of the city is its own map file; the single-file version carries them all inside
  route = V(D.route); rcum = cumul(route); RLEN = rcum[rcum.length - 1]; routeS = V(D.routeS);
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const r of D.roads) { const f = r[5]; for (let i = 0; i < f.length; i += 2) { x0 = Math.min(x0, f[i]); x1 = Math.max(x1, f[i]); z0 = Math.min(z0, f[i + 1]); z1 = Math.max(z1, f[i + 1]); } }
  bounds = D.box ? D.box.slice() : [x0 - 10, z0 - 10, x1 + 10, z1 + 10]; // the wall stands on these edges
  setLoad('Laying the roads…', .15); await frame(); keepAdded(() => { if (!TERR) buildGround(); buildRoads(); if (TERR) buildGround(); buildWaterWalls(); }); // on the hills the ground is laid after the roads, to tuck it under them
  setLoad(`Raising ${D.buildings.length.toLocaleString()} buildings and shops…`, .3); await frame(); buildBuildings(); indexRoadTiles(); buildBridges(); buildRailway();
  setLoad('Building landmarks…', .5); await frame(); buildLandmarks(); buildFamous(); buildStops();
  setLoad('Planting coconut palms…', .6); await frame(); buildGreenery();
  setLoad('Starting traffic and people…', .8); await frame(); buildBus(); buildTraffic(); keepAdded(buildSignals); buildStreetscape(); buildPeds(); buildRain(); buildPolice(); buildTeaStalls(); buildFlexAndBunting(); buildAnimals(); buildWild(); buildFestivals(); buildBusySpots(); buildPlaceThemes(); buildCine(); buildLabels(); buildStreetSigns(); buildHumps(); buildLocals(); buildMinimap(); buildNavIndex(); addCityPlaces(); if (saved?.nav) navTo(...saved.nav);
  { setLoad('Checking every road is clear…', .95); await frame(); const dyn = new Set([busG, rainSys, puddles, ...Object.values(pedIM), ...vehicles.map(v => v.mesh), ...specials.map(v => v.mesh), ...wild.map(a => a.m)].filter(Boolean)); if (train) for (const k in train) if (train[k]?.isObject3D) dyn.add(train[k]);
    const tSw = performance.now(), sw = sweepRoads(dyn), nSplit = splitStatic(dyn); console.info("road sweep", sw, Math.round(performance.now() - tSw) + " ms", 'split', nSplit, 'tiles', tiles.size); freeGeoArrays(); }
  roadLifeSetup();
  applyClock(true); sizeRT();
  if (!saved || saved.x === undefined) { // a fresh start: at East Fort, or in the middle of the area
    const c = D.region ? D.region.cell : [0, 0, 0, 0], ef = REGION.name === 'East Fort' ? PLACES[0] : null;
    if (ef) spawnNear((ef[2] - 76.949) * 111320 * Math.cos(8.4935 * Math.PI / 180), -(ef[1] - 8.4935) * 110574); else spawnNear((c[0] + c[2]) / 2, (c[1] + c[3]) / 2); }
  if (saved && saved.go) { spawnAt(saved.x, saved.z); if (saved.clk) { CLOCK.min = saved.clk[0]; CLOCK.day = saved.clk[1]; } }
  else if (saved && saved.x !== undefined) { Object.assign(bus, { x: saved.x, z: saved.z, h: saved.h, v: saved.v || 0, fare: saved.fare || 0, rdir: saved.rdir || 1 }); if (saved.clk) { CLOCK.min = saved.clk[0]; CLOCK.day = saved.clk[1]; rateIdx = saved.clk[2] ?? rateIdx; $('bRate').textContent = RATES[rateIdx][1]; applyClock(true); } if (saved.auto) toggleAuto(); setDest(); }
  if (saved?.dmg) bus.dmgBy = Object.assign({}, saved.dmg, { [VP.k]: saved.dmg[VP.k] || [0, false] }); if (saved?.fare) bus.fare = saved.fare; setVehicle(saved?.veh || 'bus'); taxiRestore(saved?.taxi); /* money goes with you on a teleport too */ if (saved?.x !== undefined) camSnap = true;
  camera.position.copy(worldV(bus.x, 40, bus.z - 60)); camPos.copy(camera.position);
  setCam(saved?.cam ?? 0);
  $('area').textContent = REGION.name; try { sessionStorage.removeItem('triv-shot'); } catch (e) {}
  { // send every scenery piece to the GPU once, so the JavaScript copies of its vertices can be freed; afterwards only nearby tiles are drawn
    const fc = []; for (const t of tiles.values()) t.detail.visible = t.mid.visible = true; root.traverse(o => { if (o.userData.tile && o.frustumCulled) { o.frustumCulled = false; fc.push(o); } });
    renderer.render(scene, camera); fc.forEach(o => o.frustumCulled = true); }
  setLoad('Building the streets around the bus…', .97); await frame(); updateTiles(0, true); for (const t of tileQ.slice()) if (t.d < 150) while (!stepTile(t, Infinity)); updateTiles(0, true); // the rest stream in while you play
  setLoad('Getting everything ready…', .99); await frame(); warmUp(); setGfx(gfx);
}
let last = performance.now(), mmT = 0;
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now(), dt = Math.min(.05, (now - last) / 1000); perfFrame(now - last); last = now;
  if (switching) { last = now; return; } // the area is being changed: the loading screen is up
  if (gamePaused()) { if (engG) engG.gain.value = 0; if ((mmT += dt) > .1) { mmT = 0; drawBigMap(); if ($('menu').classList.contains('open')) pmInfoText(); } composer.render(0); return; } // paused: the world stands still until the menu or map is closed
  const jsT0 = performance.now(); renderer.info.reset();
  windU.value += dt; updateClock(dt); updateTiles(dt); pumpTiles(PERF.lvl >= 3 ? 3 : 5); updateLife(dt); updateTrain(dt); updateRoadLife(dt); updateTaxi(dt); updateSignals(dt); updateSpecials(dt); if (VP.foot) updateFoot(dt); else updateBus(dt); updateFootFx(dt); updateTraffic(dt); updateLocals(dt); updateZoo(dt, performance.now() / 1000); updateAirport(dt); updateFest(dt); updateCrossers(dt); checkRegion(dt); if (templeLamps) { const hh = hourNow() % 24; templeLamps.visible = hh > 18.2 || hh < 5.8; } updateSigns(dt); updatePeds(dt); updateCamera(dt); camBlendApply(dt);
  if (eng && VP.foot) engG.gain.value = 0; else if (eng) { // a 5-speed gearbox: revs climb in each gear, drop on the upshift
    const sp = Math.abs(bus.v), TOP = [0, 3, 6.5, 11, 16.5, 99].map(t => t * VP.vmax / 25); let g = bus.gear || 1; if (sp > TOP[g] && g < 5) { g++; bus.shift = .35; } else if (g > 1 && sp < TOP[g - 1] * .8) g--; bus.gear = g; bus.shift = Math.max(0, (bus.shift || 0) - dt);
    const lo = TOP[g - 1], hi = Math.min(TOP[g], VP.vmax), rev = clamp((sp - lo) / (hi - lo || 1), 0, 1); const thr = keys.KeyW || touch.g || (bus.auto && bus.v > .3 && bus.acc > 0);
    eng.frequency.value = 34 + rev * 46 + (thr ? 8 : 0) - (bus.shift > 0 ? 14 : 0); engG.gain.value = muted || bus.sunk ? 0 : .022 + rev * .012 + (thr ? .006 : 0); }
  { const was = bus.pv2 ?? 0; bus.acc = (bus.v - was) / Math.max(dt, 1e-3); if (was > 1.5 && Math.abs(bus.v) < .25) hiss(); bus.pv2 = bus.v; }
  updateNav(dt);
  if ((mmT += dt) > .1) { mmT = 0; drawMinimap(); drawBigMap(); }
  tsPass.enabled = tsPass.uniforms.amount.value > .01 && PERF.lvl < 4; perfShadows();
  const drT0 = performance.now(); composer.render(dt); const drT1 = performance.now(); perfReadout(now - (PM.last ?? now), drT0 - jsT0, drT1 - drT0); PM.last = now;
}
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
