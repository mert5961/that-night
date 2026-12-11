import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { CONFIG } from './config.js';

const AR = window.AR, POS = window.POS; // classic scripts from /vendor
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const TEST_SRC = params.get('src'); // e.g. ?src=dev/pendant.jpg to test without a camera

const $ = (id) => document.getElementById(id);
const stage = $('stage');
let facing = params.get('cam') || CONFIG.facingMode;

// ---------- three + spark ----------
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x000000, 0);
stage.appendChild(renderer.domElement);
renderer.domElement.id = 'gl';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 2000);
scene.add(new SparkRenderer({ renderer }));

const anchor = new THREE.Group(); // follows the pendant
anchor.matrixAutoUpdate = false;
anchor.visible = false;
scene.add(anchor);

const holder = new THREE.Group(); // scene placement relative to the pendant
holder.position.fromArray(CONFIG.sceneOffset);
holder.scale.setScalar(Number(params.get('w') || CONFIG.sceneWidth) / 2.4); // ~2.4 m wide at the couple
anchor.add(holder);

const splat = new SplatMesh({ url: CONFIG.splatUrl });
splat.quaternion.set(1, 0, 0, 0); // OpenCV (y down, z fwd) -> three (y up, z back)
const [px, py, pz] = CONFIG.splatPivot;
splat.position.set(-px, py, pz);
splat.opacity = 0;
holder.add(splat);
let splatReady = false;
splat.initialized.then(() => { splatReady = true; $('loading').classList.add('done'); });

// ---------- detection ----------
const detector = new AR.Detector({ dictionaryName: CONFIG.dictionary, maxHammingDistance: 1 });
const detCanvas = document.createElement('canvas');
const detCtx = detCanvas.getContext('2d', { willReadFrequently: true });
const dbg = $('dbg'), dbgCtx = dbg.getContext('2d');

let src = null; // { el, w, h, mirror }
let view = { w: 1, h: 1, s: 1, ox: 0, oy: 0, f: 1 };

function layout() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  dbg.width = w; dbg.height = h;
  if (!src) return;
  const s = Math.max(w / src.w, h / src.h); // object-fit: cover
  const fVideo = (CONFIG.focal ?? 0.75) * Math.max(src.w, src.h);
  view = { w, h, s, ox: (w - src.w * s) / 2, oy: (h - src.h * s) / 2, f: fVideo * s };
  camera.aspect = w / h;
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(h / 2 / view.f));
  camera.updateProjectionMatrix();
}
addEventListener('resize', layout);

function detect() {
  const long = 800;
  const k = Math.min(1, long / Math.max(src.w, src.h));
  const dw = Math.round(src.w * k), dh = Math.round(src.h * k);
  if (detCanvas.width !== dw) { detCanvas.width = dw; detCanvas.height = dh; }
  detCtx.drawImage(src.el, 0, 0, dw, dh);
  const markers = detector.detect(detCtx.getImageData(0, 0, dw, dh));
  const m = markers.find((mk) => mk.id === CONFIG.markerId);
  if (!m) return null;
  // video px -> screen px (cover + optional selfie mirror)
  let pts = m.corners.map((c) => {
    let x = c.x / k, y = c.y / k;
    if (src.mirror) x = src.w - x;
    return { x: x * view.s + view.ox, y: y * view.s + view.oy };
  });
  if (src.mirror) pts = [pts[1], pts[0], pts[3], pts[2]]; // keep TL,TR,BR,BL order
  return pts;
}

const posit = { f: 0, p: null };
const F = new THREE.Matrix4().makeScale(1, 1, -1);
function poseFromCorners(pts) {
  if (posit.f !== view.f) { posit.p = new POS.Posit(1, view.f); posit.f = view.f; }
  const pose = posit.p.pose(pts.map((p) => ({ x: p.x - view.w / 2, y: view.h / 2 - p.y })));
  const R = pose.bestRotation, t = pose.bestTranslation;
  const M = new THREE.Matrix4().set(
    R[0][0], R[0][1], R[0][2], t[0],
    R[1][0], R[1][1], R[1][2], t[1],
    R[2][0], R[2][1], R[2][2], t[2],
    0, 0, 0, 1);
  return F.clone().multiply(M).multiply(F); // posit cam (z fwd) -> three cam (z back)
}

// ---------- smoothing / visibility ----------
const cur = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(1, 1, 1), init: false };
const tgt = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
let streak = 0, lastSeen = -1e9, shown = false, fade = 0, everShown = false;

function updatePose(M, now) {
  M.decompose(tgt.p, tgt.q, tgt.s);
  if (!cur.init || now - lastSeen > 700) { cur.p.copy(tgt.p); cur.q.copy(tgt.q); cur.init = true; }
  lastSeen = now;
}

function hearts(x, y) {
  const glyphs = ['❤', '♥', '✦', '❣', '✧'];
  for (let i = 0; i < 18; i++) {
    const h = document.createElement('span');
    h.className = 'heart';
    h.textContent = glyphs[i % glyphs.length];
    const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * 160;
    h.style.left = x + 'px'; h.style.top = y + 'px';
    h.style.setProperty('--dx', Math.cos(a) * d + 'px');
    h.style.setProperty('--dy', Math.sin(a) * d - 60 + 'px');
    h.style.setProperty('--r', (Math.random() * 80 - 40) + 'deg');
    h.style.fontSize = 14 + Math.random() * 18 + 'px';
    h.style.animationDelay = Math.random() * 0.25 + 's';
    stage.appendChild(h);
    setTimeout(() => h.remove(), 2200);
  }
}

let frames = 0, fpsT = performance.now(), fps = 0, detMs = 0;
function tick(now) {
  if (src && src.w) {
    const t0 = performance.now();
    const pts = detect();
    detMs = detMs * 0.9 + (performance.now() - t0) * 0.1;
    if (pts) {
      streak++;
      updatePose(poseFromCorners(pts), now);
      if (DEBUG) drawCorners(pts);
      if (!shown && streak >= 3 && splatReady) {
        shown = true;
        const cx = pts.reduce((a, p) => a + p.x, 0) / 4, cy = pts.reduce((a, p) => a + p.y, 0) / 4;
        if (!everShown) hearts(cx, cy);
        everShown = true;
        document.body.classList.add('found');
      }
    } else {
      streak = 0;
      if (DEBUG) dbgCtx.clearRect(0, 0, dbg.width, dbg.height);
      if (shown && now - lastSeen > 600) { shown = false; document.body.classList.remove('found'); }
    }
  }
  // test mode: wobble the scene to preview the 3D parallax a real tilt gives
  if (TEST_SRC && params.has('wobble')) { holder.rotation.y = Math.sin(now / 900) * 0.3; holder.rotation.x = Math.sin(now / 1300) * 0.12; }
  // smooth towards target
  cur.p.lerp(tgt.p, 0.35);
  cur.q.slerp(tgt.q, 0.3);
  anchor.matrix.compose(cur.p, cur.q, cur.s);
  fade += ((shown ? 1 : 0) - fade) * (shown ? 0.06 : 0.12);
  splat.opacity = fade;
  anchor.visible = fade > 0.01;
  renderer.render(scene, camera);

  frames++;
  if (now - fpsT > 1000) { fps = frames; frames = 0; fpsT = now; if (DEBUG) $('stats').textContent = `${fps} fps · detect ${detMs.toFixed(1)} ms · ${src?.w}×${src?.h}`; }
  requestAnimationFrame(tick);
}

function drawCorners(pts) {
  dbgCtx.clearRect(0, 0, dbg.width, dbg.height);
  dbgCtx.strokeStyle = '#ff4d8d'; dbgCtx.lineWidth = 3; dbgCtx.beginPath();
  pts.forEach((p, i) => (i ? dbgCtx.lineTo(p.x, p.y) : dbgCtx.moveTo(p.x, p.y)));
  dbgCtx.closePath(); dbgCtx.stroke();
  dbgCtx.fillStyle = '#fff'; dbgCtx.fillRect(pts[0].x - 4, pts[0].y - 4, 8, 8);
}

// ---------- camera / source ----------
const video = $('video'), still = $('still');
let stream = null;

async function startCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  video.srcObject = stream;
  await video.play();
  const mirror = facing === 'user';
  video.classList.toggle('mirror', mirror);
  src = { el: video, w: video.videoWidth, h: video.videoHeight, mirror };
  layout();
}

async function startStill(url) {
  still.src = url; await still.decode();
  still.hidden = false; video.hidden = true;
  src = { el: still, w: still.naturalWidth, h: still.naturalHeight, mirror: false };
  layout();
}

$('title').textContent = CONFIG.title;
$('message').textContent = CONFIG.message;
if (DEBUG) document.body.classList.add('debug');

$('start').addEventListener('click', async () => {
  $('intro').classList.add('gone');
  try {
    if (TEST_SRC) await startStill(TEST_SRC); else await startCamera();
  } catch (e) {
    $('hint').textContent = 'Kamera açılamadı: ' + e.message;
  }
});
$('flip').addEventListener('click', async () => {
  facing = facing === 'user' ? 'environment' : 'user';
  if (!TEST_SRC) await startCamera().catch(() => {});
});

layout();
requestAnimationFrame(tick);
