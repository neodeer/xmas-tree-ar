import * as THREE from 'three';
import { GLTFLoader } from './vendor/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from './vendor/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from './vendor/jsm/environments/RoomEnvironment.js';
import { mergeVertices } from './vendor/jsm/utils/BufferGeometryUtils.js';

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

const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.05, 120);
camera.position.set(3.9, 1.95, 4.9);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 1.08, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 1.0;
controls.maxDistance = 16;
controls.maxPolarAngle = Math.PI * 0.495;
controls.update();

// 灯光
scene.add(new THREE.HemisphereLight(0xbcd4ff, 0x101a14, 0.85));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
sun.position.set(3.5, 6, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -3.2; sun.shadow.camera.right = 3.2;
sun.shadow.camera.top = 3.6;  sun.shadow.camera.bottom = -0.5;
sun.shadow.camera.near = 0.5; sun.shadow.camera.far = 20;
sun.shadow.bias = -0.0008;
scene.add(sun);
const rim = new THREE.DirectionalLight(0x88aaff, 0.7);
rim.position.set(-4, 3, -3);
scene.add(rim);

// 地面（仅网页预览用；AR 里隐藏）
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(7, 64),
  new THREE.MeshStandardMaterial({ color: 0x0d1727, roughness: 1, metalness: 0 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// ---------------- 模型世界 ----------------
const world = new THREE.Group();
scene.add(world);

const MODELS = {
  tree:      './models/tree.glb',
  balls:     './models/balls.glb',
  lights:    './models/lights.glb',
  flakes:    './models/flakes.glb',
  snowmen:   './models/snowmen.glb',
  gifts:     './models/gifts.glb',
  giftsOpen: './models/gifts-open.glb'
};
const groups = {};
const TREE_SRC = { a: './models/tree-a.glb', b: './models/tree-b.glb', c: './models/tree-c.glb', d: './models/tree-d.glb', e: './models/tree-e.glb' };
const treeVariants = {};       // a/b/c/d -> 已加载的 Group
let emGroups = [];             // [{ name, mats }] 自发光材质分组（按名字），随模型变化重建

function rebuildEmissive() {
  const map = new Map();
  world.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of ms) {
      if (!m || !m.emissive) continue;
      if (m.emissive.r + m.emissive.g + m.emissive.b <= 0.01) continue;
      if (!map.has(m.name)) map.set(m.name, []);
      if (!map.get(m.name).includes(m)) map.get(m.name).push(m);
      if (!m.userData.baseEmissive) m.userData.baseEmissive = m.emissive.clone();
    }
  });
  emGroups = [...map.entries()].map(([name, mats]) => ({ name, mats }));
}

const state = {
  tree: 'manual',
  balls: true, lights: true, flakes: true, snowmen: true, gifts: true,
  lightMode: 'steady', scale: 1, snowFall: true, giftOpen: false
};

const loader = new GLTFLoader();
let pending = Object.keys(MODELS).length;
const hint = document.getElementById('hintText');
hint.textContent = '加载模型…';

for (const [key, url] of Object.entries(MODELS)) {
  loader.load(url, (gltf) => {
    const g = gltf.scene;
    if (key === 'tree') {
      // 平滑法线：让锥面/枝簇更柔和自然
      g.traverse((o) => {
        if (!o.isMesh) return;
        try {
          const gg = o.geometry.index ? o.geometry : mergeVertices(o.geometry, 1e-4);
          gg.computeVertexNormals();
          o.geometry = gg;
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) if (m) { m.flatShading = false; m.needsUpdate = true; }
        } catch (e) { /* 忽略，保持原法线 */ }
      });
    }
    g.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = false;
    });
    groups[key] = g;
    world.add(g);
    rebuildEmissive();
    if (--pending === 0) {
      hint.textContent = '单指拖动或点 ⟲⟳ 旋转 · 下方开关加挂件 · 点「放到实景」进 AR';
      resetHintTimer();
      applyState();
    }
  }, undefined, (e) => {
    hint.textContent = '模型 ' + key + ' 加载失败';
    console.error('load fail', key, e);
    if (--pending === 0) applyState();
  });
}

// ---------------- 雪花粒子 ----------------
const SNOW_N = 420;
const snowPos = new Float32Array(SNOW_N * 3);
const snowVel = new Float32Array(SNOW_N);
for (let i = 0; i < SNOW_N; i++) {
  const r = Math.sqrt(Math.random()) * 2.6;
  const a = Math.random() * Math.PI * 2;
  snowPos[i * 3]     = Math.cos(a) * r;
  snowPos[i * 3 + 1] = Math.random() * 4.2;
  snowPos[i * 3 + 2] = Math.sin(a) * r;
  snowVel[i] = 0.18 + Math.random() * 0.32;
}
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({
  color: 0xffffff, size: 0.022, transparent: true, opacity: 0.9,
  depthWrite: false, sizeAttenuation: true
}));
snow.frustumCulled = false;
world.add(snow);

function updateSnow(dt, t) {
  const p = snowGeo.attributes.position.array;
  for (let i = 0; i < SNOW_N; i++) {
    p[i * 3 + 1] -= snowVel[i] * dt;
    p[i * 3]     += Math.sin(t * 0.6 + i) * 0.05 * dt;
    if (p[i * 3 + 1] < -0.05) p[i * 3 + 1] += 4.2;
  }
  snowGeo.attributes.position.needsUpdate = true;
}

// ---------------- 视频同款树：闪光粒子 ----------------
const SPK_N = 700;
const spkPos = new Float32Array(SPK_N * 3);
const spkPhase = new Float32Array(SPK_N);
const spkCol = new Float32Array(SPK_N * 3);
for (let i = 0; i < SPK_N; i++) {
  const z = Math.random() * 2.15;
  let maxR = Math.max(0.12, 0.66 * (1 - z / 2.12));
  if (z < 0.4) maxR = 0.95;
  const r = Math.pow(Math.random(), 0.7) * maxR;
  const a = Math.random() * Math.PI * 2;
  spkPos[i * 3] = Math.cos(a) * r;
  spkPos[i * 3 + 1] = z + 0.02;
  spkPos[i * 3 + 2] = Math.sin(a) * r;
  spkPhase[i] = Math.random() * Math.PI * 2;
}
const spkGeo = new THREE.BufferGeometry();
spkGeo.setAttribute('position', new THREE.BufferAttribute(spkPos, 3));
spkGeo.setAttribute('color', new THREE.BufferAttribute(spkCol, 3));
const sparkles = new THREE.Points(spkGeo, new THREE.PointsMaterial({
  size: 0.032, vertexColors: true, transparent: true, opacity: 0.95,
  depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true
}));
sparkles.visible = false;
sparkles.frustumCulled = false;
world.add(sparkles);

function updateSparkles(t) {
  const c = spkGeo.attributes.color.array;
  for (let i = 0; i < SPK_N; i++) {
    const v = 0.22 + 0.78 * Math.pow(Math.abs(Math.sin(t * 2.6 + spkPhase[i])), 2);
    c[i * 3] = v * 0.82; c[i * 3 + 1] = v; c[i * 3 + 2] = v * 0.94;
  }
  spkGeo.attributes.color.needsUpdate = true;
}

// ---------------- 灯光闪烁 ----------------
function setAllEmissive(fn) {
  emGroups.forEach((grp, idx) => {
    const base = grp.mats[0].userData.baseEmissive;
    const res = fn(idx, grp.name, base);
    for (const m of grp.mats) {
      if (res.i !== undefined) m.emissiveIntensity = res.i;
      if (res.color) m.emissive.copy(res.color);
    }
  });
}

function updateLights(t) {
  switch (state.lightMode) {
    case 'off':
      setAllEmissive(() => ({ i: 0 }));
      break;
    case 'steady':
      setAllEmissive((i, n, base) => ({ i: n === 'star' ? 2.0 : 1.9, color: base }));
      break;
    case 'breathe': {
      const k = 0.5 + 0.5 * Math.sin(t * 2.0);
      setAllEmissive((i, n, base) => ({ i: 0.25 + 2.3 * k, color: base }));
      break;
    }
    case 'alt': {
      const on = Math.sin(t * 5.0) > 0;
      setAllEmissive((i, n, base) => {
        if (n === 'star' || n === 'spark') return { i: 1.9, color: base };
        const lit = (i % 2 === 0) === on;
        return { i: lit ? 2.2 : 0.15, color: base };
      });
      break;
    }
    case 'flow': {
      setAllEmissive((i, n, base) => {
        if (n === 'star' || n === 'spark') return { i: 1.6, color: base };
        const s = Math.max(0, Math.sin(t * 3.2 - i * 1.15));
        return { i: 0.15 + 2.2 * Math.pow(s, 4), color: base };
      });
      break;
    }
    case 'rainbow': {
      const c = new THREE.Color();
      setAllEmissive((i, n, base) => {
        if (n === 'star') return { i: 1.9, color: base };
        const h = ((t * 0.08) + i / 5) % 1;
        c.setHSL(h, 1.0, 0.55);
        return { i: 2.0, color: c.clone() };
      });
      break;
    }
    case 'twinkle': {
      setAllEmissive((i, n, base) => {
        if (n === 'star' || n === 'spark') return { i: 1.4 + 0.8 * Math.sin(t * 3.1), color: base };
        const a = Math.sin(t * (2.6 + i * 0.53) + i * 1.9);
        const b = Math.sin(t * (7.3 + i * 0.31) + i * 3.7);
        const v = Math.max(0, Math.abs(a * b));
        return { i: 0.15 + 2.4 * Math.pow(v, 0.6), color: base };
      });
      break;
    }
  }
}

// ---------------- 开关 / 按钮 ----------------
const rowToggles = document.getElementById('row-toggles');
const rowModes = document.getElementById('row-modes');
const rowScales = document.getElementById('row-scales');
const rowExtra = document.getElementById('row-extra');

function chip(parent, text, onClick) {
  const b = document.createElement('button');
  b.className = 'chip';
  b.textContent = text;
  b.addEventListener('click', () => onClick(b));
  parent.appendChild(b);
  return b;
}

const toggleDefs = [
  ['balls', '彩球'], ['lights', '灯串'], ['flakes', '雪花片'], ['snowmen', '雪人'], ['gifts', '礼盒']
];
const toggleBtns = {};
for (const [key, label] of toggleDefs) {
  toggleBtns[key] = chip(rowToggles, label, () => {
    state[key] = !state[key];
    applyState();
  });
}

const rowTree = document.getElementById('row-tree');
const treeDefs = [['manual', '手工款'], ['a', 'A 写实'], ['b', 'B 装饰'], ['c', 'C 雪树'], ['d', 'D 经典'], ['e', '视频同款']];
const treeBtns = {};
for (const [key, label] of treeDefs) {
  treeBtns[key] = chip(rowTree, label, () => selectTree(key));
}
function loadTreeVariant(key) {
  return new Promise((resolve, reject) => {
    if (treeVariants[key]) { resolve(treeVariants[key]); return; }
    if (!TREE_SRC[key]) { reject(new Error('unknown tree')); return; }
    hint.textContent = '正在加载 ' + key.toUpperCase() + ' 款树…';
    loader.load(TREE_SRC[key], (gltf) => {
      const g = gltf.scene;
      g.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true; o.receiveShadow = false;
          if (key === 'a') {
            // A 款原模型无贴图，统一压成深针叶绿，避免偏亮发白
            const ms = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of ms) if (m && m.color) { m.color.setRGB(0.012, 0.055, 0.018); m.roughness = 0.9; m.needsUpdate = true; }
          }
        }
      });
      g.visible = (state.tree === key);
      treeVariants[key] = g;
      world.add(g);
      rebuildEmissive();
      hint.textContent = '单指拖动或点 ⟲⟳ 旋转 · 下方开关加挂件 · 点「放到实景」进 AR';
      resolve(g);
    }, undefined, (e) => {
      hint.textContent = key.toUpperCase() + ' 款树加载失败';
      console.error(e);
      reject(e);
    });
  });
}
async function selectTree(key) {
  state.tree = key;
  if (key !== 'manual') {
    try { await loadTreeVariant(key); } catch (err) { return; }
    ['balls', 'lights', 'flakes', 'snowmen', 'gifts'].forEach((k) => { state[k] = false; });
  } else {
    ['balls', 'lights', 'flakes', 'snowmen', 'gifts'].forEach((k) => { state[k] = true; });
  }
  applyState();
}

const modeDefs = [
  ['off', '关'], ['steady', '常亮'], ['breathe', '呼吸'], ['alt', '交替'],
  ['flow', '流水'], ['rainbow', '彩虹'], ['twinkle', '闪烁']
];
const modeBtns = {};
for (const [key, label] of modeDefs) {
  modeBtns[key] = chip(rowModes, label, () => {
    state.lightMode = key;
    applyState();
  });
}

const scaleSteps = [0.5, 0.75, 1, 1.5, 2];
const scaleBtns = {};
for (const s of scaleSteps) {
  scaleBtns[s] = chip(rowScales, s + '×', () => {
    state.scale = s;
    applyState();
  });
}

chip(rowExtra, '⟲ 左转', () => { world.rotation.y += Math.PI / 12; });
chip(rowExtra, '⟳ 右转', () => { world.rotation.y -= Math.PI / 12; });
const snowBtn = chip(rowExtra, '❄ 飘雪', () => {
  state.snowFall = !state.snowFall;
  applyState();
});
const giftBtn = chip(rowExtra, '🎁 开礼物', () => {
  state.giftOpen = !state.giftOpen;
  applyState();
});
const arBtn = document.createElement('button');
arBtn.id = 'arBtn';
arBtn.textContent = '📷 放到实景';
arBtn.className = 'dim';
rowExtra.appendChild(arBtn);

function applyState() {
  for (const [key] of toggleDefs) {
    if (toggleBtns[key]) toggleBtns[key].classList.toggle('on', state[key]);
  }
  for (const [key] of modeDefs) {
    if (modeBtns[key]) modeBtns[key].classList.toggle('act', state.lightMode === key);
  }
  for (const s of scaleSteps) {
    scaleBtns[s].classList.toggle('act', state.scale === s);
  }
  snowBtn.classList.toggle('on', state.snowFall);
  giftBtn.classList.toggle('on', state.giftOpen);

  if (groups.balls)   groups.balls.visible = state.balls;
  if (groups.lights)  groups.lights.visible = state.lights;
  if (groups.flakes)  groups.flakes.visible = state.flakes;
  if (groups.snowmen) groups.snowmen.visible = state.snowmen;
  if (groups.gifts)     groups.gifts.visible = state.gifts && !state.giftOpen;
  if (groups.giftsOpen) groups.giftsOpen.visible = state.gifts && state.giftOpen;

  if (groups.tree) groups.tree.visible = (state.tree === 'manual');
  for (const k of Object.keys(treeVariants)) treeVariants[k].visible = (state.tree === k);
  for (const [key] of treeDefs) treeBtns[key].classList.toggle('act', state.tree === key);

  snow.visible = state.snowFall;
  sparkles.visible = (state.tree === 'e');
  world.scale.setScalar(state.scale);
}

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
checkAR().then(ok => { if (ok) arBtn.classList.remove('dim'); });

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

  updateLights(t);
  if (state.snowFall) updateSnow(dt, t);
  if (state.tree === 'e') updateSparkles(t);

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

// 顶部提示：点 ✕ 关闭，8 秒自动淡出
const hintWrap = document.getElementById('hint');
const hintText = document.getElementById('hintText');
const hintClose = document.getElementById('hintClose');
let hintTimer = null;
function resetHintTimer() {
  clearTimeout(hintTimer);
  hintWrap.classList.remove('hide');
  hintTimer = setTimeout(() => hintWrap.classList.add('hide'), 8000);
}
hintClose.addEventListener('click', () => { clearTimeout(hintTimer); hintWrap.classList.add('hide'); });
resetHintTimer();

// 底部面板可收起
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

applyState();
window.__xmas = { state, groups, scene, renderer, camera, applyState };
