import * as THREE from 'three';
import { GLTFLoader } from './vendor/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from './vendor/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from './vendor/jsm/environments/RoomEnvironment.js';

// ---------------- 基础三件套 ----------------
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.02, 60);
camera.position.set(1.42, 1.02, 2.18);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.36, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 0.5;
controls.maxDistance = 6;
controls.maxPolarAngle = Math.PI * 0.495;
controls.update();

// 灯光
scene.add(new THREE.HemisphereLight(0xbcd4ff, 0x101a14, 0.9));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
sun.position.set(2.2, 3.6, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -1.6; sun.shadow.camera.right = 1.6;
sun.shadow.camera.top = 1.6; sun.shadow.camera.bottom = -1.6;
sun.shadow.camera.near = 0.1; sun.shadow.camera.far = 12;
sun.shadow.bias = -0.0006;
scene.add(sun);
const fill = new THREE.DirectionalLight(0x9fc0ff, 0.55);
fill.position.set(-2.5, 1.6, -1.5);
scene.add(fill);

// 雪地
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(3.4, 72),
  new THREE.MeshStandardMaterial({ color: 0xcfdcec, roughness: 0.92, metalness: 0.0 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// 世界组：小狗 + 飘雪
const world = new THREE.Group();
scene.add(world);

// ---------------- 飘雪 ----------------
const SNOW_N = 900;
const snowPos = new Float32Array(SNOW_N * 3);
const snowVel = new Float32Array(SNOW_N);
const snowPh = new Float32Array(SNOW_N);
for (let i = 0; i < SNOW_N; i++) {
  const r = Math.sqrt(Math.random()) * 2.1, a = Math.random() * Math.PI * 2;
  snowPos[i * 3] = Math.cos(a) * r;
  snowPos[i * 3 + 1] = Math.random() * 2.6;
  snowPos[i * 3 + 2] = Math.sin(a) * r;
  snowVel[i] = 0.10 + Math.random() * 0.22;
  snowPh[i] = Math.random() * Math.PI * 2;
}
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({
  color: 0xffffff, size: 0.018, transparent: true, opacity: 0.9, depthWrite: false, sizeAttenuation: true
}));
snow.frustumCulled = false;
world.add(snow);
function updateSnow(dt, t) {
  for (let i = 0; i < SNOW_N; i++) {
    snowPos[i * 3 + 1] -= snowVel[i] * dt;
    snowPos[i * 3] += Math.sin(t * 0.7 + snowPh[i]) * dt * 0.05;
    if (snowPos[i * 3 + 1] < 0) {
      const r = Math.sqrt(Math.random()) * 2.1, a = Math.random() * Math.PI * 2;
      snowPos[i * 3] = Math.cos(a) * r;
      snowPos[i * 3 + 1] = 2.6;
      snowPos[i * 3 + 2] = Math.sin(a) * r;
    }
  }
  snowGeo.attributes.position.needsUpdate = true;
}

// ---------------- 加载柴犬 ----------------
const state = { act: 'sitting', snowFall: true };
const hint = document.getElementById('hintText');
hint.textContent = '正在加载小狗…';

let mixer = null;
const actions = {};
const ACT_ORDER = ['standing', 'sitting', 'rollover', 'play_dead', 'shake'];
let currentAction = null;

function playAct(key, fade = 0.3) {
  const next = actions[key];
  if (!next) return;
  if (currentAction && currentAction !== next) currentAction.fadeOut(fade);
  next.reset().fadeIn(fade).play();
  currentAction = next;
  state.act = key;
  for (const k in actBtns) actBtns[k].classList.toggle('act', k === key);
}

const loader = new GLTFLoader();
loader.load('./models/animals/shiba.glb', (gltf) => {
  const g = gltf.scene;
  // 归一化：最长边 0.95m，脚底贴地
  let box = new THREE.Box3().setFromObject(g);
  const size = new THREE.Vector3(); box.getSize(size);
  const sc = 0.95 / Math.max(size.x || 1, size.y || 1, size.z || 1);
  g.scale.setScalar(sc);
  box.setFromObject(g);
  g.position.y -= box.min.y;
  g.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false; }
  });
  g.rotation.y = 0.8;
  world.add(g);

  mixer = new THREE.AnimationMixer(g);
  for (const key of ACT_ORDER) {
    const clip = gltf.animations.find((c) => c.name.toLowerCase().includes(key));
    if (clip) actions[key] = mixer.clipAction(clip);
  }
  playAct(state.act, 0);
  hint.textContent = '单指拖动旋转 · 下方切换动作 · 点「放到实景」进 AR';
  resetHintTimer();
}, undefined, (err) => {
  hint.textContent = '小狗模型加载失败';
  console.error(err);
});

// ---------------- 面板 ----------------
function chip(parent, text, onClick) {
  const b = document.createElement('button');
  b.className = 'chip';
  b.textContent = text;
  b.addEventListener('click', () => onClick(b));
  parent.appendChild(b);
  return b;
}

const rowActs = document.getElementById('row-acts');
const actLabels = {
  standing: '站立', sitting: '坐下', rollover: '打滚', play_dead: '装死', shake: '抖毛'
};
const actBtns = {};
for (const key of ACT_ORDER) {
  actBtns[key] = chip(rowActs, actLabels[key], () => playAct(key));
}

const rowExtra = document.getElementById('row-extra');
chip(rowExtra, '⟲ 左转', () => { world.rotation.y += Math.PI / 12; });
chip(rowExtra, '⟳ 右转', () => { world.rotation.y -= Math.PI / 12; });
const snowBtn = chip(rowExtra, '❄ 飘雪', () => {
  state.snowFall = !state.snowFall;
  snow.visible = state.snowFall;
  snowBtn.classList.toggle('on', state.snowFall);
});
snowBtn.classList.add('on');
const arBtn = document.createElement('button');
arBtn.id = 'arBtn';
arBtn.textContent = '📷 放到实景';
arBtn.className = 'dim';
rowExtra.appendChild(arBtn);
const treeLink = document.createElement('a');
treeLink.href = './index.html';
treeLink.textContent = '🎄 回圣诞树';
treeLink.className = 'chip';
treeLink.style.textDecoration = 'none';
rowExtra.appendChild(treeLink);

// ---------------- WebXR AR ----------------
let hitTestSource = null;
let lastHit = null;
const reticle = new THREE.Mesh(
  new THREE.RingGeometry(0.10, 0.13, 48),
  new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
);
reticle.rotation.x = -Math.PI / 2;
reticle.visible = false;
reticle.matrixAutoUpdate = false;
scene.add(reticle);
const noteEl = document.getElementById('reticleNote');

const controller = renderer.xr.getController(0);
controller.addEventListener('select', () => {
  if (lastHit) {
    world.position.copy(lastHit);
    world.visible = true;
    reticle.visible = false;
    noteEl.style.display = 'none';
  }
});
scene.add(controller);

async function checkAR() {
  if (!navigator.xr) return false;
  try { return await navigator.xr.isSessionSupported('immersive-ar'); }
  catch (e) { return false; }
}
checkAR().then((ok) => { if (ok) arBtn.classList.remove('dim'); });

arBtn.addEventListener('click', async () => {
  if (!(await checkAR())) {
    alert('这台设备/浏览器不支持手机 AR。请用安卓 Chrome 打开（需支持 ARCore），并且页面必须是 HTTPS。');
    return;
  }
  try {
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay'],
      domOverlay: { root: document.body }
    });
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);
    const viewerSpace = await session.requestReferenceSpace('viewer');
    hitTestSource = await session.requestHitTestSource({ space: viewerSpace });

    ground.visible = false;
    controls.enabled = false;
    world.visible = false;
    noteEl.style.display = 'block';

    session.addEventListener('end', () => {
      hitTestSource = null;
      reticle.visible = false;
      ground.visible = true;
      controls.enabled = true;
      world.visible = true;
      noteEl.style.display = 'none';
    });
  } catch (err) {
    console.error(err);
    alert('进入 AR 失败：' + (err && err.message ? err.message : err));
  }
});

// ---------------- 主循环 ----------------
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);

let last = performance.now();
renderer.setAnimationLoop((time, frame) => {
  const t = time / 1000;
  const dt = Math.min(0.05, (time - last) / 1000);
  last = time;

  if (mixer) mixer.update(dt);
  if (state.snowFall) updateSnow(dt, t);

  if (renderer.xr.isPresenting) {
    if (frame && hitTestSource) {
      const refSpace = renderer.xr.getReferenceSpace();
      const hits = frame.getHitTestResults(hitTestSource);
      if (hits.length) {
        const pose = hits[0].getPose(refSpace);
        reticle.visible = true;
        reticle.matrix.fromArray(pose.transform.matrix);
        lastHit = new THREE.Vector3().setFromMatrixPosition(reticle.matrix);
      } else {
        reticle.visible = false;
      }
    }
  } else {
    controls.update();
  }

  renderer.render(scene, camera);
});

// 顶部提示：可关闭 + 8 秒自动淡出
const hintWrap = document.getElementById('hint');
const hintClose = document.getElementById('hintClose');
let hintTimer = null;
function resetHintTimer() {
  clearTimeout(hintTimer);
  hintWrap.classList.remove('hide');
  hintTimer = setTimeout(() => hintWrap.classList.add('hide'), 8000);
}
hintClose.addEventListener('click', () => { clearTimeout(hintTimer); hintWrap.classList.add('hide'); });

// 面板可收起
const panelEl = document.getElementById('panel');
const foldBtn = document.getElementById('foldBtn');
foldBtn.addEventListener('click', () => {
  const collapsed = panelEl.classList.toggle('collapsed');
  foldBtn.textContent = collapsed ? '展开 ▴' : '收起 ▾';
});

// 帮助层
const helpEl = document.getElementById('help');
document.getElementById('helpBtn').addEventListener('click', () => helpEl.classList.add('show'));
document.getElementById('helpClose').addEventListener('click', () => helpEl.classList.remove('show'));

window.__dog = { state, world, actions, playAct, camera, renderer, scene, THREE };
