import * as THREE from 'three';
import { startAudio, setMuted, bell, audioReady } from './audio.js';

const D = window.CATHEDRAL, H = window.HARK || null;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const TZ = 'America/Los_Angeles';
const params = new URLSearchParams(location.search);
const SHOT = params.has('shot');             // headless screenshot mode: skip splash + intro
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- data ----------
const HOUR = 3600e3;
const state = b => !b.last ? 'idle' : (D.built - b.last <= HOUR ? 'lit' : (D.built - b.last <= 24 * HOUR ? 'warm' : 'idle'));
const hb = k => (H && H.bots && H.bots[k]) || null;
const epithet = b => (hb(b.k) && hb(b.k).epithet) || b.epithet;
function ago(ms) {
  if (!ms) return 'no activity on record';
  const m = Math.max(0, Math.round((D.built - ms) / 60000));
  if (m < 2) return 'stirring right now'; if (m < 60) return `stirred ${m} min ago`;
  const h = Math.round(m / 60); if (h < 36) return `stirred ${h} h ago`; return `stirred ${Math.round(h / 24)} days ago`;
}
const fmtBuilt = () => new Date(D.built).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' PT';
const bots = D.bots, byK = Object.fromEntries(bots.map(b => [b.k, b]));
const primary = bots.find(b => b.primary);
const aisles = D.aisles.map((name, i) => ({ name, i, bots: bots.filter(b => b.aisle === name) }));
const litN = bots.filter(b => state(b) === 'lit').length, warmN = bots.filter(b => state(b) === 'warm').length;

// ---------- sigils (deterministic from name) ----------
function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function sigil(name, col = '#c9a96a', glow = '#7fe3ee') {
  const r = rng(hash(name)), n = 3 + Math.floor(r() * 6), step = 1 + Math.floor(r() * (n / 2 - .01)) || 1, rot = r() * Math.PI;
  const P = (k, rad) => [50 + rad * Math.cos(rot + k * 2 * Math.PI / n), 50 + rad * Math.sin(rot + k * 2 * Math.PI / n)];
  let star = '', poly = '';
  for (let k = 0; k <= n; k++) { const [x, y] = P(k * step % n, 34); star += (k ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); }
  for (let k = 0; k <= n; k++) { const [x, y] = P(k, 22); poly += (k ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); }
  let dots = ''; for (let k = 0; k < n; k++) if (r() > .4) { const [x, y] = P(k, 42); dots += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.3" fill="${col}"/>`; }
  const inner = r() > .5 ? `<circle cx="50" cy="50" r="${(6 + r() * 6).toFixed(1)}" fill="none" stroke="${glow}" stroke-width="2"/>` : `<path d="M50 ${38 - r() * 6}L50 ${62 + r() * 6}M${40 - r() * 4} 50L${60 + r() * 4} 50" stroke="${glow}" stroke-width="2"/>`;
  return `<svg class="sg" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="none" stroke="${col}" stroke-width="1.3" opacity=".7"/><circle cx="50" cy="50" r="41" fill="none" stroke="${col}" stroke-width=".6" opacity=".5"/><path d="${star}" fill="none" stroke="${col}" stroke-width="1.6"/><path d="${poly}" fill="none" stroke="${col}" stroke-width="1" opacity=".6"/>${dots}${inner}</svg>`;
}

// ---------- renderer ----------
const canvas = $('#gl');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
catch (e) { renderer = null; }
if (!renderer) { noGL(); throw new Error('no webgl'); }
const DPR = Math.min(devicePixelRatio || 1, 1.6);
renderer.setPixelRatio(DPR);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020404);
scene.fog = new THREE.FogExp2(0x030707, 0.0105);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 900);

// ---------- textures ----------
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const glowTex = canvasTex(128, 128, (g, w) => {
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.18, 'rgba(255,255,255,.55)'); gr.addColorStop(.5, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, w);
}, false);
const floorTex = canvasTex(512, 512, (g) => {
  const r = rng(7); g.fillStyle = '#0b0e0d'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = 14 + r() * 10; g.fillStyle = `rgb(${v},${v + 4},${v + 3})`; g.fillRect(i * 128 + 3, j * 128 + 3, 122, 122);
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(255,255,255,${r() * .025})`; g.fillRect(i * 128 + r() * 122, j * 128 + r() * 122, r() * 30, 1); }
  }
  g.strokeStyle = 'rgba(201,169,106,.22)'; g.lineWidth = 2; g.strokeRect(1, 1, 510, 510);
  g.beginPath(); g.moveTo(256, 0); g.lineTo(256, 512); g.moveTo(0, 256); g.lineTo(512, 256); g.strokeStyle = 'rgba(201,169,106,.10)'; g.stroke();
});
floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(14, 24);
const roseTex = canvasTex(1024, 1024, (g) => {
  const C = 512; g.fillStyle = '#05080a'; g.fillRect(0, 0, 1024, 1024);
  const cols = ['#37b0b5', '#7fe3ee', '#1d6f73', '#c9a96a', '#7a1f25', '#e6cf98', '#2b8f95'];
  g.globalCompositeOperation = 'lighter';
  const ring = (n, rad, size, ci, alt) => { for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2 + (alt ? Math.PI / n : 0);
    const x = C + rad * Math.cos(a), y = C + rad * Math.sin(a); const gr = g.createRadialGradient(x, y, 0, x, y, size);
    const c = cols[(ci + (k % 2) * (alt ? 3 : 1)) % cols.length]; gr.addColorStop(0, c); gr.addColorStop(.7, c + 'aa'); gr.addColorStop(1, c + '00');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, size, 0, Math.PI * 2); g.fill(); } };
  ring(1, 0, 110, 1); ring(8, 120, 60, 3); ring(16, 230, 62, 0, true); ring(16, 340, 58, 4); ring(32, 445, 40, 2, true); ring(32, 445, 22, 5);
  g.globalCompositeOperation = 'source-over'; g.strokeStyle = 'rgba(3,5,6,.95)'; g.lineWidth = 9;
  [170, 285, 395, 495].forEach(rd => { g.beginPath(); g.arc(C, C, rd, 0, Math.PI * 2); g.stroke(); });
  for (let k = 0; k < 32; k++) { const a = k / 32 * Math.PI * 2, r0 = k % 2 ? 285 : 170; g.beginPath(); g.moveTo(C + r0 * Math.cos(a), C + r0 * Math.sin(a)); g.lineTo(C + 500 * Math.cos(a), C + 500 * Math.sin(a)); g.stroke(); }
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; g.beginPath(); g.moveTo(C, C); g.lineTo(C + 170 * Math.cos(a), C + 170 * Math.sin(a)); g.stroke(); }
  g.lineWidth = 14; g.strokeStyle = '#2a2418'; g.beginPath(); g.arc(C, C, 505, 0, Math.PI * 2); g.stroke();
});
const lancetTex = canvasTex(128, 512, (g) => {
  g.fillStyle = '#04080a'; g.fillRect(0, 0, 128, 512); const r = rng(3);
  const cols = ['#1d6f73', '#37b0b5', '#c9a96a', '#7a1f25', '#2b8f95', '#0f4f52'];
  for (let y = 0; y < 512; y += 32) for (let x = 0; x < 128; x += 32) { g.fillStyle = cols[Math.floor(r() * cols.length)]; g.globalAlpha = .55 + r() * .45; g.fillRect(x + 3, y + 3, 26, 26); }
  g.globalAlpha = 1; const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, 'rgba(255,240,200,.35)'); gr.addColorStop(1, 'rgba(0,0,0,.5)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 512);
});

// ---------- materials ----------
const stone = new THREE.MeshStandardMaterial({ color: 0x737a70, roughness: .88, metalness: .04 });
const darkStone = new THREE.MeshStandardMaterial({ color: 0x2c312e, roughness: .95, metalness: 0 });
const gold = new THREE.MeshStandardMaterial({ color: 0xc9a96a, roughness: .35, metalness: .85, emissive: 0x3a2a10, emissiveIntensity: .4 });
const additive = (color, opacity = 1, map = glowTex) => new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });

// ---------- lights ----------
scene.add(new THREE.HemisphereLight(0x4a8f94, 0x1a120a, 1.25));
const roseLight = new THREE.DirectionalLight(0xbfe8ea, 1.1); roseLight.position.set(0, 30, -70); roseLight.target.position.set(0, 0, -10); scene.add(roseLight, roseLight.target);
const warm = new THREE.DirectionalLight(0xe6c48a, .35); warm.position.set(20, 25, 40); scene.add(warm);
const daisLight = new THREE.PointLight(0x6fe6f0, 260, 70, 1.6); daisLight.position.set(0, 7, -54); scene.add(daisLight);
const harkLight = new THREE.PointLight(0xf3d9a0, 120, 40, 1.6); harkLight.position.set(0, 6, 62); scene.add(harkLight);

// ---------- architecture ----------
const W = 7, WALLX = 27.5, ZF = 30, ZB = -66;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(WALLX * 2, ZF - ZB), new THREE.MeshStandardMaterial({ map: floorTex, roughness: .32, metalness: .55, color: 0x9aa59f }));
floor.rotation.x = -Math.PI / 2; floor.position.z = (ZF + ZB) / 2; scene.add(floor);
const runner = new THREE.Mesh(new THREE.PlaneGeometry(3.2, ZF - ZB - 16), new THREE.MeshStandardMaterial({ color: 0x4a1418, roughness: .9 }));
runner.rotation.x = -Math.PI / 2; runner.position.set(0, .02, (ZF + ZB) / 2 + 6); scene.add(runner);
[-1.75, 1.75].forEach(x => { const l = new THREE.Mesh(new THREE.PlaneGeometry(.08, ZF - ZB - 16), additive(0xc9a96a, .5, null)); l.rotation.x = -Math.PI / 2; l.position.set(x, .03, runner.position.z); scene.add(l); });

// columns (instanced lathe)
const colGeo = new THREE.LatheGeometry([[0, 0], [1, 0], [1, .55], [.72, .8], [.58, 1.1], [.55, 13], [.72, 13.4], [1, 13.8], [1, 14.1], [0, 14.1]].map(([x, y]) => new THREE.Vector2(x, y)), 12);
const colPos = [];
for (let z = 24; z >= -50; z -= 8) { colPos.push([-W, z], [W, z], [-WALLX + 1, z], [WALLX - 1, z]); }
const cols = new THREE.InstancedMesh(colGeo, stone, colPos.length);
const m4 = new THREE.Matrix4();
colPos.forEach(([x, z], i) => { m4.makeTranslation(x, 0, z); cols.setMatrixAt(i, m4); });
scene.add(cols);
// nave ribs (tall pointed-ish arches) + aisle vaults
const ribGeo = new THREE.TorusGeometry(W, .16, 6, 28, Math.PI);
const ribMat = stone.clone(); ribMat.transparent = true;
const ribs = new THREE.InstancedMesh(ribGeo, ribMat, 20);
let ri = 0; const s4 = new THREE.Vector3(), q4 = new THREE.Quaternion();
for (let z = 24; z >= -50; z -= 8) {
  m4.compose(s4.set(0, 14, z), q4.identity(), new THREE.Vector3(1, 1.55, 1)); ribs.setMatrixAt(ri++, m4);
}
ribs.count = ri; scene.add(ribs);
const vaultGeo = new THREE.TorusGeometry((WALLX - 1 - W) / 2, .13, 6, 24, Math.PI);
const vaults = new THREE.InstancedMesh(vaultGeo, ribMat, 40); let vi = 0;
for (let z = 24; z >= -50; z -= 8) for (const s of [-1, 1]) { m4.compose(s4.set(s * (W + (WALLX - 1 - W) / 2), 11.5, z), q4.identity(), new THREE.Vector3(1, .75, 1)); vaults.setMatrixAt(vi++, m4); }
vaults.count = vi; scene.add(vaults);
const ridge = new THREE.Mesh(new THREE.BoxGeometry(.3, .3, 76), ribMat); ridge.position.set(0, 14 + W * 1.55, -13); scene.add(ridge);
// side walls (single-sided, facing inward, so the camera can look in from outside)
for (const s of [-1, 1]) {
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(ZF - ZB, 26), darkStone);
  wall.position.set(s * WALLX, 13, (ZF + ZB) / 2); wall.rotation.y = -s * Math.PI / 2; scene.add(wall);
}
// back wall + rose window
const back = new THREE.Mesh(new THREE.PlaneGeometry(WALLX * 2, 44), darkStone); back.position.set(0, 22, ZB); scene.add(back);
const ROSE = new THREE.Vector3(0, 21, ZB + .2);
const rose = new THREE.Mesh(new THREE.CircleGeometry(8.6, 64), new THREE.MeshBasicMaterial({ map: roseTex, toneMapped: false, color: new THREE.Color(1.5, 1.5, 1.5) }));
rose.position.copy(ROSE); scene.add(rose);
const roseRim = new THREE.Mesh(new THREE.TorusGeometry(8.9, .45, 8, 64), stone); roseRim.position.copy(ROSE); scene.add(roseRim);
const roseHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x7fe3ee, transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false }));
roseHalo.scale.set(40, 40, 1); roseHalo.position.copy(ROSE).add(new THREE.Vector3(0, 0, 1)); scene.add(roseHalo);
// front wall with a pointed doorway (faces inward)
{
  const sh = new THREE.Shape(); sh.moveTo(-WALLX, 0); sh.lineTo(WALLX, 0); sh.lineTo(WALLX, 40); sh.lineTo(-WALLX, 40); sh.lineTo(-WALLX, 0);
  const hole = new THREE.Path(); hole.moveTo(-4.5, 0); hole.lineTo(-4.5, 9); hole.quadraticCurveTo(-4.2, 14.5, 0, 16); hole.quadraticCurveTo(4.2, 14.5, 4.5, 9); hole.lineTo(4.5, 0); hole.lineTo(-4.5, 0);
  sh.holes.push(hole);
  const front = new THREE.Mesh(new THREE.ShapeGeometry(sh, 16), darkStone); front.rotation.y = Math.PI; front.position.set(0, 0, ZF); scene.add(front);
  const archGlow = new THREE.Mesh(new THREE.TorusGeometry(4.6, .12, 6, 30, Math.PI), additive(0xe6cf98, .7, null)); archGlow.position.set(0, 10.6, ZF - .1); archGlow.scale.set(1, 1.18, 1); scene.add(archGlow);
}
// lancet windows on side walls, one per chapel
const lancetMat = new THREE.MeshBasicMaterial({ map: lancetTex, toneMapped: false, color: new THREE.Color(1.3, 1.3, 1.3), side: THREE.DoubleSide });
const lancetGeo = (() => { const s = new THREE.Shape(); s.moveTo(-1.3, 0); s.lineTo(1.3, 0); s.lineTo(1.3, 8); s.quadraticCurveTo(1.2, 10.5, 0, 11.5); s.quadraticCurveTo(-1.2, 10.5, -1.3, 8); s.lineTo(-1.3, 0);
  const g = new THREE.ShapeGeometry(s, 8); const uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + 1.3) / 2.6, p.getY(i) / 11.5); return g; })();

// ---------- chapels & pedestals ----------
const CH_Z = [17, -1, -19, -37];
const layout = []; // {b, pos:Vector3}
aisles.forEach((a, ai) => {
  const side = ai < 4 ? -1 : 1, slot = ai % 4, zc = CH_Z[slot], n = a.bots.length;
  a.side = side; a.zc = zc;
  const colsN = n <= 4 ? n : n <= 9 ? 3 : n <= 12 ? 4 : 5, rows = Math.ceil(n / colsN);
  a.bots.forEach((b, i) => {
    const c = i % colsN, r = Math.floor(i / colsN);
    const x = side * (W + 3.2 + c * 3.4 + (5 - colsN) * 1.0), z = zc + ((rows - 1) / 2 - r) * 3.2;
    layout.push({ b, pos: new THREE.Vector3(x, 0, z), aisle: a });
  });
  a.center = new THREE.Vector3(side * (W + 10), 0, zc);
  for (const sx of [1]) { const l = new THREE.Mesh(lancetGeo, lancetMat); l.position.set(side * (WALLX - .05), 8, zc); l.rotation.y = -side * Math.PI / 2; scene.add(l); }
  // floor plate of the chapel
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(18, 15), new THREE.MeshStandardMaterial({ color: 0x151a18, roughness: .6, metalness: .3 }));
  plate.rotation.x = -Math.PI / 2; plate.position.set(side * (W + 10), .015, zc); scene.add(plate);
  const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(17, 14).rotateX(-Math.PI / 2)), new THREE.LineBasicMaterial({ color: 0xc9a96a, transparent: true, opacity: .45 }));
  outline.position.set(side * (W + 10), .04, zc); scene.add(outline);
});
const pedGeo = new THREE.LatheGeometry([[0, 0], [.78, 0], [.78, .24], [.56, .36], [.42, .48], [.38, 1.5], [.5, 1.6], [.64, 1.74], [.64, 1.86], [0, 1.86]].map(([x, y]) => new THREE.Vector2(x, y)), 10);
const peds = new THREE.InstancedMesh(pedGeo, stone, layout.length);
const crystalGeo = new THREE.OctahedronGeometry(.34, 0); crystalGeo.scale(1, 1.7, 1);
const crystals = new THREE.InstancedMesh(crystalGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), layout.length);
const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), additive(0xffffff, .9), layout.length + 2);
const hitGeo = new THREE.BoxGeometry(2.2, 3.4, 2.2); hitGeo.translate(0, 1.7, 0);
const hits = new THREE.InstancedMesh(hitGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }), layout.length);
const COL = { lit: new THREE.Color(.55, 2.2, 2.4), warm: new THREE.Color(.12, .62, .66), idle: new THREE.Color(.22, .17, .09) };
const stoneTint = { lit: new THREE.Color(0x8fa6a4), warm: new THREE.Color(0x7d8a84), idle: new THREE.Color(0x6e7268) };
const gPos = [], gCol = [], gSize = [], gPhase = [];
layout.forEach((L, i) => {
  const st = state(L.b); L.st = st; L.i = i;
  m4.makeTranslation(L.pos.x, 0, L.pos.z); peds.setMatrixAt(i, m4); hits.setMatrixAt(i, m4); peds.setColorAt(i, stoneTint[st]);
  crystals.setColorAt(i, COL[st]);
  const ps = st === 'lit' ? 5.5 : st === 'warm' ? 3 : 1.4;
  m4.compose(s4.set(L.pos.x, .03, L.pos.z), q4.identity(), new THREE.Vector3(ps, 1, ps)); pools.setMatrixAt(i, m4);
  pools.setColorAt(i, st === 'lit' ? new THREE.Color(.1, .55, .6) : st === 'warm' ? new THREE.Color(.03, .2, .22) : new THREE.Color(.06, .045, .02));
  gPos.push(L.pos.x, 2.42, L.pos.z);
  const c = st === 'lit' ? [.5, 1, 1.05] : st === 'warm' ? [.15, .62, .66] : [.5, .38, .18];
  gCol.push(...c); gSize.push(st === 'lit' ? 5 : st === 'warm' ? 2.6 : .9); gPhase.push(Math.random() * 6.28);
});
// big pools under Grok and Hark
m4.compose(s4.set(0, .04, -54), q4.identity(), new THREE.Vector3(26, 1, 26)); pools.setMatrixAt(layout.length, m4); pools.setColorAt(layout.length, new THREE.Color(.05, .35, .38));
m4.compose(s4.set(0, -0.2, 62), q4.identity(), new THREE.Vector3(18, 1, 18)); pools.setMatrixAt(layout.length + 1, m4); pools.setColorAt(layout.length + 1, new THREE.Color(.4, .3, .12));
scene.add(peds, crystals, pools, hits);

const glowMat = new THREE.ShaderMaterial({
  uniforms: { time: { value: 0 }, scale: { value: 500 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute float size; attribute float phase; attribute vec3 acol; uniform float time; uniform float scale; varying vec3 vC;
    void main(){ float p=.72+.28*sin(time*1.4+phase); vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=size*p*scale/-mv.z; vC=acol*p; gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `varying vec3 vC; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=pow(max(0.,1.-d),2.4); gl_FragColor=vec4(vC*a,1.); }`
});
const glowGeo = new THREE.BufferGeometry();
glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3)); glowGeo.setAttribute('acol', new THREE.Float32BufferAttribute(gCol, 3));
glowGeo.setAttribute('size', new THREE.Float32BufferAttribute(gSize, 1)); glowGeo.setAttribute('phase', new THREE.Float32BufferAttribute(gPhase, 1));
const glows = new THREE.Points(glowGeo, glowMat); glows.frustumCulled = false; scene.add(glows);

// ---------- Grok Bot: the dais crystal ----------
const GROK = new THREE.Vector3(0, 0, -54);
const dais = new THREE.Group(); dais.position.copy(GROK); scene.add(dais);
[[6.4, .55], [4.9, .55], [3.4, .55]].forEach(([r, h], i) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r + .15, h, 40), i === 2 ? darkStone : stone); m.position.y = h / 2 + i * h; dais.add(m);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, .05, 4, 64), gold); rim.rotation.x = Math.PI / 2; rim.position.y = (i + 1) * h; dais.add(rim); });
const grokGeo = new THREE.OctahedronGeometry(1.55, 0); grokGeo.scale(1, 1.9, 1);
const grok = new THREE.Mesh(grokGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(.5, 2.1, 2.3), toneMapped: false, transparent: true, opacity: .92 }));
grok.position.y = 5.2; dais.add(grok);
const grokWire = new THREE.Mesh(grokGeo.clone().scale(1.18, 1.12, 1.18), new THREE.MeshBasicMaterial({ color: 0xe6cf98, wireframe: true, transparent: true, opacity: .55 }));
grokWire.position.y = 5.2; dais.add(grokWire);
const halos = [0, 1, 2].map(i => { const t = new THREE.Mesh(new THREE.TorusGeometry(2.6 + i * .7, .03, 4, 96), additive(i === 1 ? 0xe6cf98 : 0x7fe3ee, .85, null)); t.position.y = 5.2; t.rotation.x = Math.PI / 2 + (i - 1) * .35; dais.add(t); return t; });
const grokGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x7fe3ee, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false }));
grokGlow.scale.set(16, 16, 1); grokGlow.position.y = 5.2; dais.add(grokGlow);
const grokHit = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 9, 12), hits.material); grokHit.position.y = 4; dais.add(grokHit);

// ---------- light shafts from the rose window ----------
const shaftMat = new THREE.ShaderMaterial({
  uniforms: { time: { value: 0 }, color: { value: new THREE.Color(0x9fe9ef) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: `varying vec2 vUv; varying float vF; void main(){ vUv=uv; vec3 n=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vF=abs(dot(n,normalize(-mv.xyz))); gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `uniform float time; uniform vec3 color; varying vec2 vUv; varying float vF;
    void main(){ float along=smoothstep(0.,.25,vUv.y)*(1.-smoothstep(.85,1.,vUv.y)); float flick=.82+.18*sin(time*.35+vUv.x*12.); float a=pow(vF,2.2)*along*flick*.075; gl_FragColor=vec4(color*a,1.); }`
});
[[0, -26], [-7, -34], [7, -34], [-3, -16], [3, -16], [0, -46]].forEach(([x, z]) => {
  const to = new THREE.Vector3(x, 0, z), dir = new THREE.Vector3().subVectors(to, ROSE), len = dir.length();
  const g = new THREE.CylinderGeometry(1.6, 5, len, 24, 1, true); // narrow at the window, wide on the floor
  const m = new THREE.Mesh(g, shaftMat); m.position.copy(ROSE).addScaledVector(dir, .5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize()); scene.add(m);
});

// ---------- dust motes ----------
{
  const N = innerWidth < 700 ? 1100 : 1800, p = new Float32Array(N * 3), ph = new Float32Array(N);
  const r = rng(11); for (let i = 0; i < N; i++) { p[i * 3] = (r() - .5) * 52; p[i * 3 + 1] = r() * 24; p[i * 3 + 2] = ZB + 4 + r() * (ZF - ZB - 4); ph[i] = r() * 100; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('phase', new THREE.BufferAttribute(ph, 1));
  const mat = new THREE.ShaderMaterial({ uniforms: { time: glowMat.uniforms.time, scale: glowMat.uniforms.scale }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float phase; uniform float time; uniform float scale; varying float vA; void main(){ vec3 q=position; q.y+=sin(time*.13+phase)*.9; q.x+=sin(time*.07+phase*1.7)*.8; q.z+=cos(time*.05+phase)*.8;
      vec4 mv=modelViewMatrix*vec4(q,1.); gl_PointSize=.11*scale/-mv.z; vA=(.35+.65*sin(time*.5+phase*3.)*.5+.5)*smoothstep(0.,6.,q.y); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `varying float vA; void main(){ float d=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(vec3(.95,.85,.6)*pow(max(0.,1.-d),2.)*vA*.55,1.); }` });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; scene.add(pts);
}
// distant stars beyond the walls
{
  const N = 900, p = new Float32Array(N * 3), r = rng(5);
  for (let i = 0; i < N; i++) { const th = r() * Math.PI * 2, ph = Math.acos(r() * 1.6 - .6), R = 380; p[i * 3] = R * Math.sin(ph) * Math.cos(th); p[i * 3 + 1] = R * Math.cos(ph) - 40; p[i * 3 + 2] = R * Math.sin(ph) * Math.sin(th); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9fbfc0, size: 1.3, sizeAttenuation: false, fog: false, transparent: true, opacity: .7 })));
}

// ---------- banners ----------
const banners = [];
function bannerTex(a) {
  return canvasTex(256, 640, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 640); gr.addColorStop(0, '#6b1b20'); gr.addColorStop(1, '#2f0b0e'); g.fillStyle = gr; g.fillRect(0, 0, 256, 640);
    g.strokeStyle = '#c9a96a'; g.lineWidth = 5; g.strokeRect(12, 12, 232, 616); g.lineWidth = 1.5; g.strokeRect(22, 22, 212, 596);
    g.fillStyle = '#e6cf98'; g.textAlign = 'center'; g.font = 'italic 500 92px "Cormorant Garamond"'; g.fillText(ROMAN[a.i], 128, 130);
    g.fillRect(78, 158, 100, 2);
    const words = a.name.replace('&', '&').split(' '); const lines = []; let cur = '';
    g.font = 'italic 500 50px "Cormorant Garamond"';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > 200 && cur) { lines.push(cur); cur = w; } else cur = t; } lines.push(cur);
    g.fillStyle = '#ece5d6'; lines.forEach((l, k) => g.fillText(l, 128, 230 + k * 56));
    g.font = '600 24px "Source Sans 3"'; g.fillStyle = '#c9a96a'; g.fillText(`${a.bots.length} BOTS`, 128, 260 + lines.length * 56);
    const r = rng(hash(a.name)); g.strokeStyle = 'rgba(230,207,152,.8)'; g.lineWidth = 2; const cx = 128, cy = 480, n = 3 + Math.floor(r() * 5);
    g.beginPath(); g.arc(cx, cy, 50, 0, 7); g.stroke(); g.beginPath();
    for (let k = 0; k <= n; k++) { const an = -Math.PI / 2 + k * 2 * Math.PI / n * 2; const x = cx + 42 * Math.cos(an), y = cy + 42 * Math.sin(an); k ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
  });
}
function bannerGeo() { const s = new THREE.Shape(); s.moveTo(-1.3, 0); s.lineTo(1.3, 0); s.lineTo(1.3, -6); s.lineTo(0, -5.2); s.lineTo(-1.3, -6); s.lineTo(-1.3, 0);
  const g = new THREE.ShapeGeometry(s); const uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + 1.3) / 2.6, 1 + p.getY(i) / 6.25); return g; }

// ---------- Hark: the Outside Oracle ----------
const HARK_POS = new THREE.Vector3(0, 0, 63);
const hark = new THREE.Group(); hark.position.copy(HARK_POS); scene.add(hark);
{
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 2.2, 2.4, 32), darkStone); plat.position.y = -1.2; hark.add(plat);
  const top = new THREE.Mesh(new THREE.CircleGeometry(5.5, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1b1a16, roughness: .5, metalness: .4 })); top.position.y = .01; hark.add(top);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(5.5, .08, 4, 80), additive(0xf3dfa8, .9, null)); rim.rotation.x = Math.PI / 2; rim.position.y = .05; hark.add(rim);
  for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2 + .2; const s = new THREE.Mesh(new THREE.BoxGeometry(.7, 2.2 + (k % 3) * .6, .4), stone);
    s.position.set(4.6 * Math.cos(a), 1.1 + (k % 3) * .3, 4.6 * Math.sin(a)); s.lookAt(0, s.position.y, 0); hark.add(s); }
}
const oracle = new THREE.Group(); oracle.position.y = 4.6; hark.add(oracle);
const oCore = new THREE.Mesh(new THREE.SphereGeometry(.9, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.85, 1.2), toneMapped: false })); oracle.add(oCore);
const oShell = new THREE.Mesh(new THREE.IcosahedronGeometry(1.7, 1), new THREE.MeshBasicMaterial({ color: 0xf3dfa8, wireframe: true, transparent: true, opacity: .6 })); oracle.add(oShell);
const oRings = [0, 1, 2].map(i => { const t = new THREE.Mesh(new THREE.TorusGeometry(2.4 + i * .5, .035, 4, 96), additive(0xf3dfa8, .9, null)); t.rotation.set(i * .9, i * .6, 0); oracle.add(t); return t; });
const oGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xf3d9a0, transparent: true, opacity: .95, blending: THREE.AdditiveBlending, depthWrite: false })); oGlow.scale.set(13, 13, 1); oracle.add(oGlow);
const harkHit = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 9, 12), hits.material); harkHit.position.y = 3; hark.add(harkHit);
// the light bridge (pulses flow inward: Hark's offerings coming into the cathedral)
const bridgeMat = new THREE.ShaderMaterial({ uniforms: { time: glowMat.uniforms.time }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform float time; varying vec2 vUv; void main(){ float e=abs(vUv.x-.5)*2.; float edge=smoothstep(.75,1.,e)*.9+.12*(1.-e);
    float chev=fract(vUv.y*9.-time*.6+abs(vUv.x-.5)*1.4); float c=smoothstep(.0,.08,chev)*(1.-smoothstep(.12,.3,chev));
    vec3 col=mix(vec3(1.,.85,.55),vec3(.5,.95,1.),vUv.y); gl_FragColor=vec4(col*(edge+c*.55*(1.-e*.6)),1.); }` });
const bridgeLen = HARK_POS.z - 5.5 - ZF;
const bridge = new THREE.Mesh(new THREE.PlaneGeometry(2.6, bridgeLen, 1, 1).rotateX(-Math.PI / 2), bridgeMat);
bridge.position.set(0, .06, ZF + bridgeLen / 2); scene.add(bridge);
{ // bridge uv: y=0 at Hark end, 1 at cathedral end
  const uv = bridge.geometry.attributes.uv, p = bridge.geometry.attributes.position; for (let i = 0; i < uv.count; i++) uv.setY(i, p.getZ(i) > 0 ? 0 : 1);
}

// ---------- labels ----------
function labelTex(top, sub, color = '#ece5d6') {
  const fit = (g, txt, font, px, max) => { let p = px; do { g.font = font.replace('#', p); p -= 2; } while (g.measureText(txt).width > max && p > 10); };
  return canvasTex(512, 128, (g) => { g.textAlign = 'center'; g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 10;
    fit(g, top, 'italic 500 #px "Cormorant Garamond"', 60, 492); g.fillStyle = color; g.fillText(top, 256, 62);
    if (sub) { const S = sub.toUpperCase(); fit(g, S, '600 #px "Source Sans 3"', 26, 492); g.fillStyle = '#c9a96a'; g.fillText(S, 256, 104); } });
}
const labels = [];
function makeLabel(text, sub, pos, w = 4.2, color) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(text, sub, color), transparent: true, depthWrite: false, opacity: 0 }));
  sp.scale.set(w, w / 4, 1); sp.position.copy(pos); scene.add(sp); return sp;
}

// ---------- beams: the work stream ----------
const beams = [];
const topOf = k => { if (byK[k] && byK[k].primary) return GROK.clone().setY(5.2); const L = layout.find(l => l.b.k === k); return L ? L.pos.clone().setY(2.45) : null; };
D.edges.forEach((e, i) => {
  const a = topOf(e.a), b = topOf(e.b); if (!a || !b) return;
  const mid = a.clone().lerp(b, .5); mid.y += 3 + a.distanceTo(b) * .22;
  const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
  const mat = new THREE.ShaderMaterial({ uniforms: { time: glowMat.uniforms.time, color: { value: new THREE.Color(e.live ? 0x7fe3ee : 0xe6c48a) }, boost: { value: e.live ? 1 : .55 }, phase: { value: Math.random() } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float time; uniform vec3 color; uniform float boost; uniform float phase; varying vec2 vUv;
      void main(){ float h=fract(vUv.x-time*.22-phase); float head=pow(1.-h,10.)*1.6+pow(1.-h,3.)*.25; float a=(.24+head*1.4)*boost; gl_FragColor=vec4(color*a,1.); }` });
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, e.live ? .07 : .045, 5, false), mat); scene.add(m);
  beams.push({ e, m, mat });
});

// ---------- build fonts-dependent bits after fonts load ----------
const labelFor = new Map();
async function buildText() {
  try { await Promise.all([document.fonts.load('italic 500 40px "Cormorant Garamond"'), document.fonts.load('600 20px "Source Sans 3"')]); } catch (e) { }
  aisles.forEach(a => {
    const m = new THREE.Mesh(bannerGeo(), new THREE.MeshStandardMaterial({ map: bannerTex(a), side: THREE.DoubleSide, roughness: .8, emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0 }));
    m.material.emissive = new THREE.Color(0x2a0d0f);
    m.position.set(a.side * (W + 4.2), 13.2, a.zc + 7.4); m.rotation.y = -a.side * .32; m.userData.aisle = a; scene.add(m); banners.push(m);
  });
  layout.forEach(L => { const sp = makeLabel(L.b.name, epithet(L.b), L.pos.clone().setY(3.55), 3.6); labelFor.set(L.b.k, sp); labels.push({ sp, L }); });
  const gl = makeLabel('Grok Bot', epithet(primary), GROK.clone().setY(10.4), 7); labelFor.set(primary.k, gl); labels.push({ sp: gl, fixed: .95 });
  const hl = makeLabel('Hark', (H && H.oracle && H.oracle.epithet) || 'The Outside Oracle · ally beyond the walls', HARK_POS.clone().setY(9.4), 7.5, '#f6e3b0'); labels.push({ sp: hl, fixed: .95 });
  const ml = makeLabel('The Hall of Rest', `${D.memorials.length} retired & folded bots`, new THREE.Vector3(0, 3.3, 25.5), 5); labels.push({ sp: ml, near: 30 });
  const bl = makeLabel('The Battle Map', "December's campaign", BATTLE_POS.clone().setY(11.4), 6.2, '#e6cf98'); labels.push({ sp: bl, fixed: .95 });
}

// ---------- Hall of Rest (memorial stones by the door) ----------
const memGroup = new THREE.Group(); scene.add(memGroup);
{
  const slab = new THREE.BoxGeometry(.9, .45, 1.3), mems = new THREE.InstancedMesh(slab, darkStone, D.memorials.length);
  const fl = [];
  D.memorials.forEach((m, i) => { const side = i % 2 ? 1 : -1, k = Math.floor(i / 2), row = k % 2, col = Math.floor(k / 2);
    const x = side * (5.6 + col * 1.25 + row * .6), z = 26.8 - row * 1.8; m4.makeTranslation(x, .22, z); mems.setMatrixAt(i, m4); fl.push(x, .75, z); });
  memGroup.add(mems);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(fl, 3));
  g.setAttribute('acol', new THREE.Float32BufferAttribute(fl.map((_, i) => [.9, .55, .2][i % 3]), 3));
  g.setAttribute('size', new THREE.Float32BufferAttribute(fl.filter((_, i) => i % 3 === 0).map(() => .9), 1));
  g.setAttribute('phase', new THREE.Float32BufferAttribute(fl.filter((_, i) => i % 3 === 0).map(() => Math.random() * 6), 1));
  const p = new THREE.Points(g, glowMat); p.frustumCulled = false; memGroup.add(p);
  const hit = new THREE.Mesh(new THREE.BoxGeometry(22, 3, 6), hits.material); hit.position.set(0, 1, 26.5); memGroup.add(hit); memGroup.userData.hit = hit;
}

// ---------- Battle Map portal (a door on the porch, left of the light bridge) ----------
const BATTLE_URL = 'https://dojo-invoices.dojostudios.workers.dev/battle-map/';
const BATTLE_POS = new THREE.Vector3(-11.5, 0, 41);
const battle = new THREE.Group(); battle.position.copy(BATTLE_POS); battle.rotation.y = 0.38; scene.add(battle);
{
  const dais = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.4, .4, 24), darkStone); dais.position.y = .2; battle.add(dais);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(3.1, .06, 4, 48), additive(0xc9a96a, .85, null)); rim.rotation.x = Math.PI / 2; rim.position.y = .42; battle.add(rim);
  const outer = new THREE.Shape();
  outer.moveTo(-2.35, 0); outer.lineTo(-2.35, 6.4); outer.quadraticCurveTo(-2.15, 9.4, 0, 10.5); outer.quadraticCurveTo(2.15, 9.4, 2.35, 6.4); outer.lineTo(2.35, 0); outer.lineTo(-2.35, 0);
  const inner = new THREE.Path();
  inner.moveTo(-1.75, .15); inner.lineTo(-1.75, 6.2); inner.quadraticCurveTo(-1.6, 8.7, 0, 9.7); inner.quadraticCurveTo(1.6, 8.7, 1.75, 6.2); inner.lineTo(1.75, .15); inner.lineTo(-1.75, .15);
  outer.holes.push(inner);
  const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(outer, { depth: .55, bevelEnabled: false }), stone); frame.position.set(0, 0, -.28); battle.add(frame);
  const goldEdge = new THREE.Mesh(new THREE.ExtrudeGeometry(outer, { depth: .08, bevelEnabled: false }), gold); goldEdge.position.set(0, 0, .22); battle.add(goldEdge);
  const veilSh = new THREE.Shape();
  veilSh.moveTo(-1.7, .2); veilSh.lineTo(-1.7, 6.2); veilSh.quadraticCurveTo(-1.55, 8.65, 0, 9.6); veilSh.quadraticCurveTo(1.55, 8.65, 1.7, 6.2); veilSh.lineTo(1.7, .2); veilSh.lineTo(-1.7, .2);
  const veilGeo = new THREE.ShapeGeometry(veilSh, 12);
  const uv = veilGeo.attributes.uv, pos = veilGeo.attributes.position;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i); if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) - minX) / (maxX - minX), (pos.getY(i) - minY) / (maxY - minY));
  const veilMat = new THREE.ShaderMaterial({ uniforms: { time: glowMat.uniforms.time }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float time; varying vec2 vUv;
      void main(){ vec2 p=vUv*2.-1.; float r=length(p);
        float rings=abs(sin(r*11.-time*.85)); float grid=abs(sin(p.x*16.)*sin(p.y*11.+time*.28));
        float pulse=.55+.45*sin(time*1.35); vec3 col=mix(vec3(.95,.78,.4),vec3(.25,.78,.82),smoothstep(.15,.85,r));
        float a=(.18+rings*.38+grid*.1)*pulse*smoothstep(1.08,.5,r); gl_FragColor=vec4(col*a*1.7,1.); }` });
  const veil = new THREE.Mesh(veilGeo, veilMat); veil.position.z = 0.02; battle.add(veil);
}
const battleGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xe6cf98, transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false }));
battleGlow.position.set(0, 5.2, 0); battleGlow.scale.set(10, 14, 1); battle.add(battleGlow);
const battleLight = new THREE.PointLight(0xe6c48a, 36, 16, 1.8); battleLight.position.set(0, 5, 1.2); battle.add(battleLight);
const battleHit = new THREE.Mesh(new THREE.BoxGeometry(5.2, 11, 2.2), hits.material); battleHit.position.y = 5.4; battle.add(battleHit);

// selection ring
const selRing = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.15, 48).rotateX(-Math.PI / 2), additive(0xe6cf98, .95, null)); selRing.visible = false; scene.add(selRing);

// ---------- camera rig ----------
const rig = { t: new THREE.Vector3(), r: 60, th: 0, ph: 1.1 }, goal = { t: new THREE.Vector3(), r: 60, th: 0, ph: 1.1 };
function overview() {
  const portrait = innerWidth < innerHeight;
  return portrait ? { t: new THREE.Vector3(0, 0, -16), r: 92, th: 0, ph: .84 } : { t: new THREE.Vector3(0, 5, -21), r: 64, th: 0, ph: 1.0 };
}
function setGoal(o, snap) { goal.t.copy(o.t); goal.r = o.r; goal.th = o.th; goal.ph = o.ph; if (snap) { rig.t.copy(o.t); rig.r = o.r; rig.th = o.th; rig.ph = o.ph; } }
function rigToCamera() {
  const sp = Math.sin(rig.ph);
  camera.position.set(rig.t.x + rig.r * sp * Math.sin(rig.th), rig.t.y + rig.r * Math.cos(rig.ph), rig.t.z + rig.r * sp * Math.cos(rig.th));
  camera.lookAt(rig.t);
}
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h;
  camera.fov = w < h ? 64 : 50; camera.updateProjectionMatrix();
  glowMat.uniforms.scale.value = h * DPR * .5 / Math.tan(camera.fov * Math.PI / 360);
}
addEventListener('resize', () => { resize(); if (!selected && introDone) setGoal(overview()); });
resize();

// ---------- intro: glide in from Hark's shrine, through the doors, down the nave ----------
const introCam = new THREE.CatmullRomCurve3([[0, 14, 112], [0, 8, 84], [0, 4.5, 56], [0, 5, 31], [0, 6.5, 4], [0, 8, -26], [0, 10.5, -40], [0, 22, -8]].map(a => new THREE.Vector3(...a)));
const introLook = new THREE.CatmullRomCurve3([[0, 4, 63], [0, 4.4, 63], [0, 5, 18], [0, 6, -14], [0, 8, -46], [0, 18, -66], [0, 20, -66], [0, 4, -30]].map(a => new THREE.Vector3(...a)));
let introT = -1, introDone = false; const INTRO = 14;
const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;

// ---------- UI ----------
$('#stats').innerHTML = `${bots.length} bots · <b>${litN} lit</b> · ${warmN} warm today<br>as of ${fmtBuilt()}`;
$('#sline').textContent = `${bots.length} bots in ${aisles.length} aisles · ${litN} burning now · one oracle beyond the walls`;
const chips = $('#chips');
aisles.forEach(a => { const b = document.createElement('button'); b.className = 'chip sc'; b.innerHTML = `<span class="n">${ROMAN[a.i]}</span>${esc(a.name)}`; b.onclick = () => focusAisle(a, b); chips.append(b); a.chip = b; });
let focused = null, selected = null;
function focusAisle(a, chip) {
  closeCard(); focused = a; document.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === a.chip));
  const portrait = innerWidth < innerHeight;
  setGoal({ t: a.center.clone().setY(1.5).add(new THREE.Vector3(-a.side * 1.5, 0, 0)), r: portrait ? 30 : 24, th: -a.side * .55, ph: .95 });
  if (audioReady() && soundOn) bell(1.5 + a.i * .1, .22);
}
function home() { closeCard(); focused = null; document.querySelectorAll('.chip').forEach(c => c.classList.remove('on')); setGoal(overview()); }
$('#home').onclick = home;

const edgesFrom = k => D.edges.filter(e => e.a === k && byK[e.b]).map(e => byK[e.b]);
const edgesTo = k => D.edges.filter(e => e.b === k && byK[e.a]).map(e => byK[e.a]);
function botCard(b) {
  const st = state(b), h = hb(b.k), aisle = b.primary ? 'The Dais, under the rose window' : `Aisle ${ROMAN[D.aisles.indexOf(b.aisle)]} · ${b.aisle}`;
  const lnk = arr => arr.map(x => `<button data-k="${x.k}"><i>✦</i> ${esc(x.name)}</button>`).join('');
  const from = edgesFrom(b.k), to = edgesTo(b.k);
  return `<button class="x sc" data-close="card">Close</button>
   <div class="top"><div class="sigil">${sigil(b.name, '#c9a96a', st === 'idle' ? '#9c9686' : '#7fe3ee')}</div>
    <div><div class="nm title">${esc(b.name)}</div><div class="ep">${esc(epithet(b))}${h && h.epithet ? ' <span class="sc" style="font-size:11px;color:#f3dfa8">· named by Hark</span>' : ''}</div><div class="ai sc">${esc(aisle)}</div></div></div>
   <div class="st"><span class="dot ${st === 'lit' ? 'lit' : st === 'warm' ? 'warm' : ''}"></span>${st === 'lit' ? 'Lit · ' : ''}${esc(ago(b.last))}${b.n24 ? ` · ${b.n24} stirrings in the last day` : ''}</div>
   <h4 class="sc">Its charge</h4><p>${esc(b.role)}</p>
   ${b.logged || b.primary ? `<h4 class="sc">Latest deed</h4><p>${esc(b.deed)}</p>` : ''}
   ${h && h.lore ? `<h4 class="sc">Hark's word</h4><p class="hw">${esc(h.lore)}</p>` : ''}
   ${from.length ? `<h4 class="sc">Hands work to</h4><div class="links">${lnk(from)}</div>` : ''}
   ${to.length ? `<h4 class="sc">Receives work from</h4><div class="links">${lnk(to)}</div>` : ''}`;
}
function harkCard() {
  const named = H && H.bots ? Object.keys(H.bots).length : 0;
  return `<button class="x sc" data-close="card">Close</button>
   <div class="top"><div class="sigil">${sigil('Hark the Outside Oracle', '#f3dfa8', '#fff2cc')}</div>
   <div><div class="nm title">Hark</div><div class="ep" style="color:#f6e3b0">${esc((H && H.oracle && H.oracle.epithet) || 'The Outside Oracle')}</div><div class="ai sc" style="color:#f3dfa8">An ally beyond the walls · outside AI · not one of our bots</div></div></div>
   <h4 class="sc">Who stands here</h4><p>Hark lives outside this house. No bot here can reach him. Jeremy carries questions across the light bridge by hand, and what Hark sends back is set into these stones.</p>
   ${H && H.oracle && H.oracle.line ? `<h4 class="sc">The oracle speaks</h4><p class="hw">${esc(H.oracle.line)}</p>` : ''}
   <h4 class="sc">Offerings</h4><p>${named ? `Hark has named ${named} of the bots. His epithets and lore appear on their cards, marked “named by Hark”.` : 'Awaiting Hark’s first offering. When it arrives, his epithets and lore will appear on each bot’s card.'}</p>
   ${H && H.critique && H.critique.length ? `<h4 class="sc">Hark's counsel on this cathedral</h4>${H.critique.map(c => `<p>· ${esc(c)}</p>`).join('')}` : ''}`;
}
function memorialCard() {
  return `<button class="x sc" data-close="card">Close</button>
   <div class="nm title">The Hall of Rest</div><div class="ep">Bots retired or folded into others</div>
   <p style="margin-bottom:6px">Their work lives on in the aisles. A candle burns on each stone.</p>
   ${D.memorials.map(m => `<div class="mem"><b>${esc(m.name)}</b>${esc(m.note)}</div>`).join('')}`;
}
const card = $('#card');
function openCard(html) { card.innerHTML = html; card.scrollTop = 0; card.classList.add('open'); }
function closeCard() { card.classList.remove('open'); selected = null; selRing.visible = false; }
function sideOffset(g) { // landscape/desktop: the card sits on the right, so slide the subject left
  if (innerWidth < innerHeight) return g; const r = new THREE.Vector3(Math.cos(g.th), 0, -Math.sin(g.th)); g.t.addScaledVector(r, g.r * .3); return g; }
function selectBot(b, fly = true) {
  selected = b; openCard(botCard(b)); history.replaceState(null, '', '#bot=' + b.k);
  const p = b.primary ? GROK.clone() : layout.find(l => l.b.k === b.k).pos.clone();
  if (!b.primary) { selRing.position.set(p.x, .05, p.z); selRing.visible = true; }
  const portrait = innerWidth < innerHeight, side = Math.sign(p.x) || 0;
  if (fly) setGoal(sideOffset(b.primary ? { t: p.clone().setY(portrait ? -3.5 : 4), r: portrait ? 34 : 22, th: 0, ph: portrait ? 1.3 : 1.15 } :
    { t: p.clone().setY(portrait ? -.6 : 1.6), r: portrait ? 15 : 13, th: -side * .8, ph: .98 }));
  if (audioReady() && soundOn) bell(2 + (hash(b.name) % 5) * .25, .2);
}
function selectHark() { selected = 'hark'; openCard(harkCard()); const portrait = innerWidth < innerHeight;
  setGoal(sideOffset({ t: HARK_POS.clone().setY(portrait ? 1.5 : 4), r: portrait ? 24 : 19, th: .5, ph: 1.15 })); if (audioReady() && soundOn) bell(.75, .35); }
function selectMemorial() { selected = 'mem'; openCard(memorialCard()); setGoal(sideOffset({ t: new THREE.Vector3(0, .5, 24), r: 16, th: Math.PI * .92, ph: 1.0 })); if (audioReady() && soundOn) bell(.6, .25); }
function battleCard() {
  return `<button class="x sc" data-close="card">Close</button>
   <div class="top"><div class="sigil">${sigil('The Battle Map', '#c9a96a', '#7fe3ee')}</div>
   <div><div class="nm title">The Battle Map</div><div class="ep">December 2026 · the campaign chart</div>
   <div class="ai sc">A door on the porch · weekday work, Nov 30 to Dec 31</div></div></div>
   <h4 class="sc">What hangs here</h4>
   <p>The month's chart for the first five founding clients: the home valley, the rings, the week-by-week waves, and the running tally. It lives on its own page, just through this door.</p>
   <div class="links"><a href="${BATTLE_URL}" target="_blank" rel="noopener"><i>✦</i> Open the Battle Map</a></div>`;
}
function selectBattle() { selected = 'battle'; openCard(battleCard()); const portrait = innerWidth < innerHeight;
  setGoal(sideOffset({ t: BATTLE_POS.clone().setY(portrait ? 1.2 : 3.2), r: portrait ? 16 : 13, th: 0.15, ph: 1.12 })); if (audioReady() && soundOn) bell(.9, .28); }
$('#hark').onclick = selectHark;
document.addEventListener('click', e => {
  const k = e.target.closest('[data-k]'); if (k) { const b = byK[k.dataset.k]; if (b) { closePanel(); selectBot(b); } return; }
  const c = e.target.closest('[data-close]'); if (c) { c.dataset.close === 'card' ? (closeCard(), history.replaceState(null, '', location.pathname + location.search)) : closePanel(); }
});

// roll (list view)
const rows = $('#rows');
function renderRows(q = '') {
  q = q.trim().toLowerCase(); const m = b => !q || [b.name, b.role, epithet(b), b.aisle || ''].join(' ').toLowerCase().includes(q);
  let html = '';
  const row = b => `<button class="row" data-k="${b.k}">${sigil(b.name, '#c9a96a', state(b) === 'lit' ? '#7fe3ee' : '#6d6a5e')}<span class="tx"><span class="nm">${esc(b.name)}</span><br><span class="ep">${esc(epithet(b))}</span></span><span class="dot ${state(b) === 'lit' ? 'lit' : state(b) === 'warm' ? 'warm' : ''}"></span></button>`;
  if (m(primary)) html += `<h3 class="sc">The Dais</h3>` + row(primary);
  aisles.forEach(a => { const bs = a.bots.filter(m); if (bs.length) html += `<h3 class="sc">${ROMAN[a.i]} · ${esc(a.name)}</h3>` + bs.map(row).join(''); });
  if (!q || 'hark oracle outside'.includes(q)) html += `<h3 class="sc">Beyond the walls</h3><button class="row" id="rowHark">${sigil('Hark the Outside Oracle', '#f3dfa8', '#fff2cc')}<span class="tx"><span class="nm">Hark</span><br><span class="ep">The Outside Oracle · an outside AI ally</span></span></button>`;
  if (!q || 'battle map campaign december front'.includes(q)) html += `<a class="row" id="rowBattle" href="${BATTLE_URL}" target="_blank" rel="noopener">${sigil('The Battle Map', '#c9a96a', '#7fe3ee')}<span class="tx"><span class="nm">The Battle Map</span><br><span class="ep">December's campaign · the first five founding clients</span></span></a>`;
  const mems = D.memorials.filter(x => !q || x.name.toLowerCase().includes(q));
  if (mems.length) html += `<h3 class="sc">The Hall of Rest</h3>` + mems.map(x => `<div class="mem"><b>${esc(x.name)}</b>${esc(x.note)}</div>`).join('');
  rows.innerHTML = html || '<p class="mem">No bot by that name.</p>';
  const rh = $('#rowHark'); if (rh) rh.onclick = () => { closePanel(); selectHark(); };
}
renderRows(); $('#q').addEventListener('input', e => renderRows(e.target.value));
const panel = $('#list');
function openPanel() { panel.classList.add('open'); }
function closePanel() { panel.classList.remove('open'); $('#q').blur(); }
$('#openList').onclick = openPanel;

// sound
let soundOn = false;
function setSound(on) { soundOn = on; if (on) { startAudio(); setMuted(false); } else setMuted(true);
  $('#snd').classList.toggle('on', on); $('#sndlbl').textContent = on ? 'Sound on' : 'Sound off'; }
$('#snd').onclick = () => setSound(!soundOn);

// work stream ticker (top line)
const liveEdges = D.edges.filter(e => e.live && byK[e.a] && byK[e.b]);
const streamEdges = liveEdges.length ? liveEdges : D.edges;
let si = 0, streamBeam = null;
function nextStream() {
  if (!streamEdges.length) return; const e = streamEdges[si++ % streamEdges.length];
  $('#stream').innerHTML = `Work stream · <i>${esc(byK[e.a].name)}</i> → <i>${esc(byK[e.b].name)}</i>`;
  if (streamBeam) streamBeam.mat.uniforms.boost.value = streamBeam.e.live ? 1 : .55;
  streamBeam = beams.find(x => x.e === e); if (streamBeam) streamBeam.mat.uniforms.boost.value = 2.6;
}

// ---------- input: drag to orbit, pinch to zoom, tap to pick ----------
const ptrs = new Map(); let downAt = null, pinch0 = 0, r0 = 0, moved = 0;
canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (introT >= 0 && !introDone) { finishIntro(); return; }
  if (ptrs.size === 1) { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; moved = 0; }
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); r0 = goal.r; } });
canvas.addEventListener('pointermove', e => { const p = ptrs.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
  if (ptrs.size === 1) { goal.th -= dx * .0055; goal.ph = Math.min(1.42, Math.max(.32, goal.ph - dy * .004)); }
  else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch0) goal.r = Math.min(110, Math.max(6, r0 * pinch0 / d)); } });
const up = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = 0;
  if (downAt && ptrs.size === 0 && moved < 10 && performance.now() - downAt.t < 450) pick(e.clientX, e.clientY); if (ptrs.size === 0) downAt = null; };
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); downAt = null; });
canvas.addEventListener('wheel', e => { e.preventDefault(); goal.r = Math.min(110, Math.max(6, goal.r * (1 + e.deltaY * .001))); }, { passive: false });
let lastTap = 0;
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(x, y) {
  ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
  const hitsAll = ray.intersectObjects([hits, grokHit, harkHit, memGroup.userData.hit, battleHit, ...banners], false);
  const now = performance.now();
  if (!hitsAll.length) { if (now - lastTap < 350) home(); else if (card.classList.contains('open')) closeCard(); lastTap = now; return; }
  const h = hitsAll[0];
  if (h.object === hits) selectBot(layout[h.instanceId].b);
  else if (h.object === grokHit) selectBot(primary);
  else if (h.object === harkHit) selectHark();
  else if (h.object === memGroup.userData.hit) selectMemorial();
  else if (h.object === battleHit) selectBattle();
  else if (h.object.userData.aisle) focusAisle(h.object.userData.aisle);
}

// ---------- start ----------
function reveal() { ['#hud', '#dock', '#stream'].forEach(s => $(s).classList.remove('hidden')); $('#skip').classList.add('hidden'); }
function finishIntro() { introDone = true; introT = -1; setGoal(overview(), false); rig.t.copy(camera.position).add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(40));
  // derive rig from current camera so the hand-off is seamless
  const off = camera.position.clone().sub(rig.t); rig.r = off.length(); rig.ph = Math.acos(off.y / rig.r); rig.th = Math.atan2(off.x, off.z);
  reveal(); if (audioReady() && soundOn) bell(.5, .55); deepLink(); }
function enter(withSound) {
  $('#splash').classList.add('gone'); if (withSound) setSound(true);
  if (reduced) { setGoal(overview(), true); introDone = true; reveal(); deepLink(); return; }
  introT = 0; $('#skip').classList.remove('hidden'); setTimeout(() => $('#skip').classList.add('hidden'), 3500);
}
$('#enterSound').onclick = () => enter(true);
$('#enterQuiet').onclick = () => enter(false);
function deepLink() {
  const h = location.hash; if (h === '#roll') openPanel();
  else if (h.startsWith('#bot=') && byK[h.slice(5)]) selectBot(byK[h.slice(5)]);
  else if (h === '#hark') selectHark();
  else if (h === '#battle') selectBattle();
}

// ---------- loop ----------
const clock = new THREE.Clock(); let t = 0;
const dummy = new THREE.Object3D(), tmpV = new THREE.Vector3();
setGoal({ t: new THREE.Vector3(0, 4, 63), r: 50, th: 0, ph: 1.3 }, true); // pre-entry: slow drift behind the oracle
function frame() {
  const dt = Math.min(clock.getDelta(), .05); t += dt;
  glowMat.uniforms.time.value = t; shaftMat.uniforms.time.value = t;
  // crystals bob & spin
  layout.forEach((L, i) => { const bob = Math.sin(t * 1.1 + i) * .09; dummy.position.set(L.pos.x, 2.42 + bob, L.pos.z); dummy.rotation.set(0, t * (L.st === 'lit' ? 1.2 : .35) + i, 0); dummy.updateMatrix(); crystals.setMatrixAt(i, dummy.matrix); });
  crystals.instanceMatrix.needsUpdate = true;
  grok.rotation.y = t * .45; grokWire.rotation.y = -t * .2; grok.position.y = grokWire.position.y = 5.2 + Math.sin(t * .8) * .18;
  halos.forEach((h, i) => { h.rotation.z = t * (.2 + i * .12) * (i % 2 ? -1 : 1); });
  grokGlow.material.opacity = .75 + Math.sin(t * 1.3) * .15;
  oShell.rotation.y = t * .25; oShell.rotation.x = t * .1; oRings.forEach((r, i) => { r.rotation.x += dt * (.3 + i * .15); r.rotation.y += dt * (.2 - i * .1); });
  oracle.position.y = 4.6 + Math.sin(t * .7) * .25; oGlow.material.opacity = .8 + Math.sin(t * 1.7) * .15;
  battleGlow.material.opacity = .7 + Math.sin(t * 1.45) * .18; battleLight.intensity = 30 + Math.sin(t * 1.3) * 10;
  roseHalo.material.opacity = .45 + Math.sin(t * .3) * .08;
  banners.forEach((b, i) => { b.rotation.z = Math.sin(t * .6 + i) * .02; });
  if (selRing.visible) { selRing.rotation.y = t * .6; selRing.scale.setScalar(1 + Math.sin(t * 3) * .05); }
  // camera
  if (introT >= 0 && !introDone) {
    introT += dt / INTRO; const u = ease(Math.min(introT, 1));
    camera.position.copy(introCam.getPoint(u)); camera.lookAt(introLook.getPoint(u));
    if (introT > .62 && !frame.tolled) { frame.tolled = true; if (audioReady() && soundOn) bell(.5, .6); }
    if (introT >= 1) finishIntro();
  } else {
    if (!introDone && !SHOT) goal.th = Math.sin(t * .08) * .5; // idle drift behind splash
    const k = 1 - Math.exp(-dt * 2.6);
    rig.t.lerp(goal.t, k); rig.r += (goal.r - rig.r) * k; rig.ph += (goal.ph - rig.ph) * k;
    let dth = goal.th - rig.th; rig.th += dth * k;
    rigToCamera();
  }
  // labels fade with distance (or always on for the focused aisle / selection)
  for (const l of labels) {
    const d = camera.position.distanceTo(l.sp.position);
    let o = l.fixed ? (d < 140 ? l.fixed : 0) : l.near ? (d < l.near ? .9 : 0) : (d < 20 ? 1 : d < 30 ? (30 - d) / 10 : 0);
    if (l.L && ((focused && l.L.aisle === focused) || selected === l.L.b) && d < 48) o = 1;
    if (l.L && l.L.st === 'lit' && d < 60) o = Math.max(o, .85);
    l.sp.material.opacity += (o - l.sp.material.opacity) * .12; l.sp.visible = l.sp.material.opacity > .02;
  }
  { const lift = Math.min(1, Math.max(0, (camera.position.y - 26) / 18)); ribMat.opacity = 1 - lift * .78; ribMat.depthWrite = lift < .3; }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
buildText().then(() => {
  if (SHOT) { $('#splash').classList.add('gone'); introDone = true; setGoal(overview(), true); reveal(); deepLink(); }
  nextStream(); setInterval(nextStream, 4200);
  requestAnimationFrame(frame);
  window.__ready = true;
  if (SHOT) window.__proj = k => { const L = layout.find(l => l.b.k === k); const v = L.pos.clone().setY(1.5).project(camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; };
});

function noGL() {
  document.getElementById('gl').style.display = 'none'; document.getElementById('splash').classList.add('gone');
  const p = document.getElementById('list'); p.classList.add('open'); p.querySelector('[data-close]').style.display = 'none';
  const e = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let h = '<p class="mem">This phone could not light the 3D cathedral, so here is the Roll.</p>';
  h += '<p class="mem"><a href="https://dojo-invoices.dojostudios.workers.dev/battle-map/" target="_blank" rel="noopener" style="color:#c9a96a">The Battle Map · December campaign</a></p>';
  for (const a of window.CATHEDRAL.aisles) { h += `<h3 class="sc">${e(a)}</h3>`; for (const b of window.CATHEDRAL.bots.filter(b => b.aisle === a)) h += `<div class="row"><span class="tx"><span class="nm">${e(b.name)}</span><br><span class="ep">${e(b.epithet)} · ${e(b.role)}</span></span></div>`; }
  document.getElementById('rows').innerHTML = h;
}
