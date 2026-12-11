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

function bubble(x, y, size, dx, dy, t) {
  const b = document.createElement('span');
  b.className = 'bubble';
  b.style.left = x + 'px'; b.style.top = y + 'px';
  b.style.width = b.style.height = size + 'px';
  b.style.setProperty('--dx', dx + 'px'); b.style.setProperty('--dy', dy + 'px'); b.style.setProperty('--t', t + 's');
  stage.appendChild(b);
  setTimeout(() => b.remove(), t * 1000 + 100);
}

// the memory "splashes" out of the pendant: bubbles + a little school of fish
function splash(x, y) {
  for (let i = 0; i < 22; i++) {
    const a = Math.random() * Math.PI * 2, d = 60 + Math.random() * 150;
    setTimeout(() => bubble(x, y, 8 + Math.random() * 26, Math.cos(a) * d, Math.sin(a) * d - 140 - Math.random() * 120, 2 + Math.random()), Math.random() * 400);
  }
  const kinds = ['fishR', 'fishB', 'fishY', 'fishR', 'fishB', 'fishY', 'fishR'];
  kinds.forEach((k, i) => {
    const a = (i / kinds.length) * Math.PI * 2 + Math.random() * 0.5, d = 170 + Math.random() * 120;
    const f = document.createElement('div');
    f.className = 'fish';
    f.innerHTML = `<svg viewBox="0 0 64 36"><use href="#${k}"/></svg>`;
    f.style.left = x + 'px'; f.style.top = y + 'px';
    f.style.width = 30 + Math.random() * 22 + 'px';
    f.style.setProperty('--dx', Math.cos(a) * d + 'px'); f.style.setProperty('--dy', Math.sin(a) * d + 'px');
    f.style.setProperty('--a', (a * 180 / Math.PI + 180) + 'deg'); // fish art faces left
    f.style.animationDelay = 0.1 + Math.random() * 0.3 + 's';
    stage.appendChild(f);
    setTimeout(() => f.remove(), 3000);
  });
}

// while the memory is showing, bubbles keep drifting up from the pendant
const center = { x: 0, y: 0 };
setInterval(() => {
  if (!shown || document.hidden) return;
  bubble(center.x + (Math.random() - 0.5) * 120, center.y, 6 + Math.random() * 14, (Math.random() - 0.5) * 60, -220 - Math.random() * 200, 3 + Math.random() * 1.5);
}, 450);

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
      center.x = pts.reduce((a, p) => a + p.x, 0) / 4; center.y = pts.reduce((a, p) => a + p.y, 0) / 4;
      if (!shown && streak >= 3 && splatReady) {
        shown = true;
        splash(center.x, center.y);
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
