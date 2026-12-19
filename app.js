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
camera.position.set(3.6, 2.9, 5.9);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.72, 0);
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
const TREE_SRC = { a: './models/tree-a.glb', b: './models/tree-b.glb', c: './models/tree-c.glb', d: './models/tree-d.glb' };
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
  lightMode: 'steady', scale: 1, snowFall: true, giftOpen: false,
  animal: 'dog'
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

// ---------------- 视频同款：光粒子圣诞树（主体粒子 + 两条反向旋绕螺旋 + 雪地粒子 + 顶星光晕） ----------------
const PT = (() => {
  const tiersM = [[0.62, 0.46, 0.30, 0.78], [0.56, 0.79, 0.27, 1.06], [0.49, 1.07, 0.235, 1.32],
                  [0.41, 1.33, 0.20, 1.55], [0.335, 1.56, 0.165, 1.735], [0.265, 1.745, 0.11, 1.86]];
  const surfM = (z) => {
    for (const [R, b, r, t] of tiersM) if (z >= b && z <= t) return R + (r - R) * (z - b) / (t - b);
    if (z < tiersM[0][1]) return tiersM[0][0];
    let prev = tiersM[tiersM.length - 1][2];
    for (const [R, b, r, t] of tiersM) if (z > t) prev = r;
    return prev;
  };
  const group = new THREE.Group();
  group.visible = false;
  world.add(group);

  const makeCloud = (pos, col, size) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.PointsMaterial({ size, vertexColors: true, transparent: true, opacity: 0.95,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    return p;
  };

  // 1) 主体粒子：沿六层轮廓撒的光点（形成树形）
  const NB = 4200;
  const bodyPos = new Float32Array(NB * 3), bodyCol = new Float32Array(NB * 3);
  const bodyPhase = new Float32Array(NB), bodyZ = new Float32Array(NB);
  for (let i = 0; i < NB; i++) {
    const k = Math.floor(Math.random() * 6);
    const [R, b, r, t] = tiersM[k];
    const f = Math.random();
    const z = b + (t - b) * f;
    let rr = R + (r - R) * f;
    rr *= (Math.random() < 0.22) ? (0.35 + Math.random() * 0.6) : (0.93 + Math.random() * 0.09);
    const a = Math.random() * Math.PI * 2;
    bodyPos[i * 3] = Math.cos(a) * rr;
    bodyPos[i * 3 + 1] = z + (Math.random() - 0.5) * 0.025;
    bodyPos[i * 3 + 2] = Math.sin(a) * rr;
    bodyPhase[i] = Math.random() * Math.PI * 2;
    bodyZ[i] = z / 1.9;
  }
  const body = makeCloud(bodyPos, bodyCol, 0.015);
  group.add(body);

  // 2) 两条螺旋旋绕的光带
  const NR = 650;
  const mkRibbon = (phase, turns) => {
    const pos = new Float32Array(NR * 3), col = new Float32Array(NR * 3);
    const ph = new Float32Array(NR), zz = new Float32Array(NR);
    for (let i = 0; i < NR; i++) {
      const t = i / (NR - 1);
      const z = 0.06 + 1.80 * t;
      const rr = surfM(z) + 0.035 + (Math.random() - 0.5) * 0.02;
      const a = turns * 2 * Math.PI * t + phase;
      pos[i * 3] = Math.cos(a) * rr;
      pos[i * 3 + 1] = z + (Math.random() - 0.5) * 0.02;
      pos[i * 3 + 2] = Math.sin(a) * rr;
      ph[i] = Math.random() * Math.PI * 2;
      zz[i] = t;
    }
    const p = makeCloud(pos, col, 0.040);
    p.userData = { ph, zz, col };
    group.add(p);
    return p;
  };
  const ribbonA = mkRibbon(0, 3.4);
  const ribbonB = mkRibbon(Math.PI, 3.4);

  // 3) 地面积雪光粒
  const NG = 1500;
  const gPos = new Float32Array(NG * 3), gCol = new Float32Array(NG * 3), gPh = new Float32Array(NG);
  for (let i = 0; i < NG; i++) {
    const rr = Math.sqrt(Math.random()) * 1.6, a = Math.random() * Math.PI * 2;
    gPos[i * 3] = Math.cos(a) * rr;
    gPos[i * 3 + 1] = 0.01 + Math.random() * 0.03 + (rr < 0.85 ? 0.02 : 0);
    gPos[i * 3 + 2] = Math.sin(a) * rr;
    gPh[i] = Math.random() * Math.PI * 2;
  }
  const groundP = makeCloud(gPos, gCol, 0.020);
  group.add(groundP);

  // 4) 顶星 + 光晕
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? 0.135 : 0.055;
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  shape.closePath();
  const starGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
  starGeo.translate(0, 0, -0.02);
  const starMesh = new THREE.Mesh(starGeo, new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
  starMesh.position.set(0, 1.99, 0);
  group.add(starMesh);

  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c2 = cv.getContext('2d');
  const gr = c2.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,246,200,1)');
  gr.addColorStop(0.25, 'rgba(255,238,170,0.55)');
  gr.addColorStop(1, 'rgba(255,230,150,0)');
  c2.fillStyle = gr;
  c2.fillRect(0, 0, 128, 128);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(cv), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false
  }));
  halo.scale.set(0.62, 0.62, 1);
  halo.position.set(0, 1.99, 0);
  group.add(halo);

  const update = (t, dt, lightMode) => {
    let m = 1;
    if (lightMode === 'off') m = 0.12;
    else if (lightMode === 'breathe') m = 0.55 + 0.45 * Math.sin(t * 2);

    // 主体
    for (let i = 0; i < NB; i++) {
      let v = 0.72 * m * (0.22 + 0.78 * Math.pow(Math.abs(Math.sin(t * 2.4 + bodyPhase[i])), 2));
      if (lightMode === 'flow') v *= 0.35 + 0.65 * Math.pow(Math.max(0, Math.sin(t * 3 - bodyZ[i] * 6)), 2);
      if (lightMode === 'alt') v *= ((Math.floor(bodyZ[i] * 6) % 2) === 0) === (Math.sin(t * 5) > 0) ? 1 : 0.25;
      bodyCol[i * 3] = v * 0.55; bodyCol[i * 3 + 1] = v * 1.0; bodyCol[i * 3 + 2] = v * 0.82;
    }
    body.geometry.attributes.color.needsUpdate = true;

    // 两条螺旋
    [ribbonA, ribbonB].forEach((rb, idx) => {
      const { ph, zz, col } = rb.userData;
      for (let i = 0; i < NR; i++) {
        let v = 1.15 * m * (0.32 + 0.68 * Math.pow(Math.abs(Math.sin(t * 3.2 + ph[i])), 2));
        if (lightMode === 'flow') v *= 0.35 + 0.65 * Math.pow(Math.max(0, Math.sin(t * 4 - zz[i] * 7 + idx * Math.PI)), 2);
        if (lightMode === 'alt') v *= (idx === 0) === (Math.sin(t * 5) > 0) ? 1 : 0.2;
        col[i * 3] = v * 0.65; col[i * 3 + 1] = v * 1.0; col[i * 3 + 2] = v * 0.88;
      }
      rb.geometry.attributes.color.needsUpdate = true;
    });

    // 雪地
    for (let i = 0; i < NG; i++) {
      const v = 0.55 * m * (0.25 + 0.75 * Math.pow(Math.abs(Math.sin(t * 2.0 + gPh[i])), 2));
      gCol[i * 3] = v * 0.70; gCol[i * 3 + 1] = v * 0.95; gCol[i * 3 + 2] = v * 0.92;
    }
    groundP.geometry.attributes.color.needsUpdate = true;

    // 动效：整体缓慢自转 + 两条螺旋反向旋绕
    group.rotation.y += dt * 0.18;
    ribbonA.rotation.y += dt * 0.95;
    ribbonB.rotation.y -= dt * 0.95;
    halo.material.opacity = 0.75 + 0.25 * Math.sin(t * 2.2);
  };
  return { group, update };
})();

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
  if (key === 'manual') {
    ['balls', 'lights', 'flakes', 'snowmen', 'gifts'].forEach((k) => { state[k] = true; });
  } else {
    if (key !== 'e') {
      try { await loadTreeVariant(key); } catch (err) { return; }
    }
    ['balls', 'lights', 'flakes', 'snowmen', 'gifts'].forEach((k) => { state[k] = false; });
  }
  applyState();
}

// ---------------- 雪地小动物（小狗/小猫/狐狸/兔子/企鹅，带动画） ----------------
const ANIMAL_SRC = {
  dog: { url: './models/animals/shiba.glb', label: '柴犬' },
  cat: { url: './models/animals/cat.glb', label: '小猫' },
  fox: { url: './models/animals/fox.glb', label: '狐狸' },
  rabbit: { url: './models/animals/rabbit.glb', label: '兔子' },
  penguin: { url: './models/animals/penguin.glb', label: '企鹅' }
};
const animalHolder = new THREE.Group();
world.add(animalHolder);
const animalCache = {};
function loadAnimal(key) {
  return new Promise((resolve, reject) => {
    if (animalCache[key]) { resolve(animalCache[key]); return; }
    if (!ANIMAL_SRC[key]) { reject(new Error('unknown animal')); return; }
    hint.textContent = '正在加载小动物…';
    loader.load(ANIMAL_SRC[key].url, (gltf) => {
      const g = gltf.scene;
      // 归一化高度 0.46m，脚底贴地
      let box = new THREE.Box3().setFromObject(g);
      const size = new THREE.Vector3(); box.getSize(size);
      const sc = 0.62 / Math.max(size.x || 1, size.y || 1, size.z || 1);
      g.scale.setScalar(sc);
      box.setFromObject(g);
      g.position.y -= box.min.y;
      g.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = false;
        o.frustumCulled = false;
      });
      const wrap = new THREE.Group();
      wrap.add(g);
      wrap.position.set(0.88, 0, 0.64);
      wrap.rotation.y = -0.55;
      wrap.visible = false;
      animalHolder.add(wrap);
      let mixer = null;
      if (gltf.animations && gltf.animations.length) {
        mixer = new THREE.AnimationMixer(g);
        const clips = gltf.animations;
        const clip = clips.find((c) => /sit/i.test(c.name)) || clips.find((c) => /idle/i.test(c.name)) ||
                     clips.find((c) => /stand/i.test(c.name)) || clips[0];
        const act = mixer.clipAction(clip);
        act.play();
      }
      const rec = { wrap, mixer, clips: gltf.animations.map((c) => c.name) };
      animalCache[key] = rec;
      if (state.animal === key) { wrap.visible = true; }
      hint.textContent = '单指拖动或点 ⟲⟳ 旋转 · 下方开关加挂件 · 点「放到实景」进 AR';
      resolve(rec);
    }, undefined, (e) => {
      hint.textContent = '小动物加载失败';
      console.error(e);
      reject(e);
    });
  });
}
async function selectAnimal(key) {
  state.animal = key;
  if (key) {
    try { await loadAnimal(key); } catch (err) { state.animal = 'none'; applyState(); return; }
  }
  applyState();
}
const rowAnimals = document.getElementById('row-animals');
const animalDefs = [['none', '无']].concat(Object.keys(ANIMAL_SRC).map((k) => [k, ANIMAL_SRC[k].label]));
const animalBtns = {};
for (const [key, label] of animalDefs) {
  animalBtns[key] = chip(rowAnimals, label, () => selectAnimal(key));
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
const dogLink = document.createElement('a');
dogLink.href = './dog.html';
dogLink.textContent = '🐶 宠物乐园';
dogLink.className = 'chip';
dogLink.style.textDecoration = 'none';
rowExtra.appendChild(arBtn);
rowExtra.appendChild(dogLink);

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
  PT.group.visible = (state.tree === 'e');
  for (const k of Object.keys(animalCache)) animalCache[k].wrap.visible = (state.animal === k);
  for (const [key] of animalDefs) if (animalBtns[key]) animalBtns[key].classList.toggle('act', state.animal === key);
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
  if (state.tree === 'e') PT.update(t, dt, state.lightMode);
  if (state.animal !== 'none' && animalCache[state.animal] && animalCache[state.animal].mixer) {
    animalCache[state.animal].mixer.update(dt);
  }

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
if (state.animal !== 'none') loadAnimal(state.animal).then(applyState).catch(() => {});
window.__xmas = { state, groups, scene, renderer, camera, applyState, animalCache, selectAnimal, THREE };
