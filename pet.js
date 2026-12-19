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

// 世界组：宠物 + 飘雪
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

// ---------------- 宠物配置 ----------------
const PETS = {
  dog: {
    label: '柴犬', url: './models/animals/shiba.glb', rotY: 0.8, maxDim: 0.95, targetY: 0.36,
    clips: { standing: 'standing', sitting: 'sitting', rollover: 'rollover', play_dead: 'play_dead', shake: 'shake' },
    actLabels: { standing: '站立', sitting: '坐下', rollover: '打滚', play_dead: '装死', shake: '抖毛' },
    base: 'sitting', faceOffset: 0
  },
  cat: {
    label: '小猫', url: './models/animals/cat.glb', rotY: -1.4, maxDim: 0.62, targetY: 0.22,
    clips: { walk: 'take' },
    actLabels: { walk: '散步' },
    base: 'walk', faceOffset: 0
  }
};

const state = { pet: 'dog', act: 'sitting', snowFall: true, coat: 0, bath: false };
const COATS = [
  ['原色', 0xffffff], ['奶白', 0xfff1dc], ['焦糖', 0xd9a15b], ['灰蓝', 0x9fb6d9], ['樱花粉', 0xffc7d9]
];

const stats = { mood: 68, food: 52, bond: 22 };
const barMood = document.getElementById('barMood');
const barFood = document.getElementById('barFood');
const barBond = document.getElementById('barBond');
function updateHud() {
  barMood.style.width = Math.round(stats.mood) + '%';
  barFood.style.width = Math.round(stats.food) + '%';
  barBond.style.width = Math.round(stats.bond) + '%';
}
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

// ---------------- 宠物加载与切换 ----------------
const pets = {};          // key -> { root, model, mixer, actions, head, materials }
let current = null;       // 当前激活的宠物记录
let currentAction = null;
let baseAct = 'sitting';
let busy = false;
const loader = new GLTFLoader();
const hint = document.getElementById('hintText');
hint.textContent = '正在加载宠物…';

function loadPet(key) {
  return new Promise((resolve, reject) => {
    if (pets[key]) { resolve(pets[key]); return; }
    const cfg = PETS[key];
    loader.load(cfg.url, (gltf) => {
      const g = gltf.scene;
      let box = new THREE.Box3().setFromObject(g);
      const size = new THREE.Vector3(); box.getSize(size);
      const sc = cfg.maxDim / Math.max(size.x || 1, size.y || 1, size.z || 1);
      g.scale.setScalar(sc);
      box.setFromObject(g);
      g.position.y -= box.min.y;
      g.rotation.y = cfg.rotY;
      const mats = [];
      g.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) if (m && m.color) mats.push(m);
      });
      const root = new THREE.Group();
      root.add(g);
      root.visible = false;
      world.add(root);

      const mixer = new THREE.AnimationMixer(g);
      const actions = {};
      for (const [key2, needle] of Object.entries(cfg.clips)) {
        const clip = gltf.animations.find((c) => c.name.toLowerCase().includes(needle));
        if (clip) actions[key2] = mixer.clipAction(clip);
      }
      const dbox = new THREE.Box3().setFromObject(g);
      const head = new THREE.Vector3((dbox.min.x + dbox.max.x) / 2, dbox.max.y * 0.92, (dbox.min.z + dbox.max.z) / 2);

      const rec = { key, root, model: g, mixer, actions, head, headBase: head.clone(), mats, cfg };
      pets[key] = rec;
      hint.textContent = '点点它摸摸 · 试试喂食/表演/洗澡/遛弯 · 点「放到实景」进 AR';
      resetHintTimer();
      resolve(rec);
    }, undefined, (err) => {
      hint.textContent = '宠物模型加载失败';
      console.error(err);
      reject(err);
    });
  });
}

function applyCoat(rec) {
  const hex = COATS[state.coat][1];
  for (const m of rec.mats) m.color.setHex(hex);
}

function rebuildActChips(rec) {
  rowActs.innerHTML = '<span class="lbl">动作</span>';
  for (const k of Object.keys(rec.actions)) {
    actBtns[k] = chip(rowActs, rec.cfg.actLabels[k] || k, () => {
      if (busy) return;
      baseAct = k;
      playAct(k);
    });
  }
  for (const k in actBtns) actBtns[k].classList.remove('act');
  if (actBtns[baseAct]) actBtns[baseAct].classList.add('act');
}

async function selectPet(key) {
  if (busy) return;
  let rec;
  try { rec = await loadPet(key); } catch (e) { return; }
  for (const k in pets) pets[k].root.visible = (k === key);
  current = rec;
  state.pet = key;
  baseAct = rec.cfg.base;
  currentAction = null;
  applyCoat(rec);
  rebuildActChips(rec);
  controls.target.set(0, (rec.cfg.targetY || 0.36), 0);
  resetPositions();
  playAct(baseAct, 0);
  for (const k in petBtns) petBtns[k].classList.toggle('act', k === key);
}

function playAct(key, fade = 0.3) {
  if (!current || !current.actions[key]) return;
  const next = current.actions[key];
  if (currentAction && currentAction !== next) currentAction.fadeOut(fade);
  next.reset().fadeIn(fade).play();
  currentAction = next;
  state.act = key;
  for (const k in actBtns) if (actBtns[k]) actBtns[k].classList.toggle('act', k === key);
}

// ---------------- 表情粒子 ----------------
const emojiTexCache = {};
function emojiTex(ch) {
  if (emojiTexCache[ch]) return emojiTexCache[ch];
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  c.font = '96px "Segoe UI Emoji","Apple Color Emoji",sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(ch, 64, 68);
  const t = new THREE.CanvasTexture(cv);
  emojiTexCache[ch] = t;
  return t;
}
const fxSprites = [];
function spawnEmoji(ch, pos, count) {
  for (let i = 0; i < count; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: emojiTex(ch), transparent: true, depthWrite: false, opacity: 1 }));
    const base = 0.075 + Math.random() * 0.045;
    sp.scale.set(base, base, 1);
    sp.position.set(pos.x + (Math.random() - 0.5) * 0.26, pos.y + (Math.random() - 0.5) * 0.12, pos.z + (Math.random() - 0.5) * 0.26);
    sp.userData = { life: 1.0 + Math.random() * 0.45, vy: 0.20 + Math.random() * 0.14, vx: (Math.random() - 0.5) * 0.1, base };
    world.add(sp);
    fxSprites.push(sp);
  }
}
function updateFx(dt) {
  for (let i = fxSprites.length - 1; i >= 0; i--) {
    const sp = fxSprites[i];
    const u = sp.userData;
    u.life -= dt;
    sp.position.y += u.vy * dt;
    sp.position.x += u.vx * dt;
    sp.material.opacity = clamp(u.life / 0.5, 0, 1);
    const k = 0.75 + 0.25 * clamp(u.life, 0, 1);
    sp.scale.set(u.base * k, u.base * k, 1);
    if (u.life <= 0) {
      world.remove(sp);
      sp.material.dispose();
      fxSprites.splice(i, 1);
    }
  }
}

// ---------------- 食盆 + 狗粮 ----------------
const bowlGroup = new THREE.Group();
bowlGroup.visible = false;
bowlGroup.position.set(0.28, 0.0, 0.40);
bowlGroup.rotation.y = 0.8;
{
  const bowlMat = new THREE.MeshStandardMaterial({ color: 0xcf4a3c, roughness: 0.35, metalness: 0.1, side: THREE.DoubleSide });
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.078, 0.055, 32, 1, true), bowlMat);
  bowl.position.y = 0.028; bowl.castShadow = true;
  bowlGroup.add(bowl);
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.078, 32), new THREE.MeshStandardMaterial({ color: 0xcf4a3c, roughness: 0.4 }));
  bottom.rotation.x = -Math.PI / 2; bottom.position.y = 0.002;
  bowlGroup.add(bottom);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.011, 12, 40), new THREE.MeshStandardMaterial({ color: 0xffe6c2, roughness: 0.3, metalness: 0.2 }));
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.055;
  bowlGroup.add(rim);
}
world.add(bowlGroup);
const KIBBLE_N = 14;
const kibbleGeo = new THREE.SphereGeometry(0.018, 10, 8);
const kibbleMat = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.85 });
const kibbleList = [];
function fillBowl() {
  for (const k of kibbleList) bowlGroup.remove(k);
  kibbleList.length = 0;
  for (let i = 0; i < KIBBLE_N; i++) {
    const k = new THREE.Mesh(kibbleGeo, kibbleMat);
    const r = Math.sqrt(Math.random()) * 0.072, a = Math.random() * Math.PI * 2;
    k.position.set(Math.cos(a) * r, 0.036 + Math.random() * 0.018, Math.sin(a) * r);
    k.castShadow = true;
    bowlGroup.add(k);
    kibbleList.push(k);
  }
}

// ---------------- 泡泡（洗澡） ----------------
const bubbles = [];
const bubbleGeo = new THREE.SphereGeometry(0.045, 12, 10);
const bubbleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 0.0, transparent: true, opacity: 0.62 });
const bubbleGroup = new THREE.Group();
bubbleGroup.visible = false;
world.add(bubbleGroup);
function spawnBubbles() {
  for (const b of bubbles) bubbleGroup.remove(b);
  bubbles.length = 0;
  for (let i = 0; i < 46; i++) {
    const m = new THREE.Mesh(bubbleGeo, bubbleMat.clone());
    const a = Math.random() * Math.PI * 2;
    const r = 0.10 + Math.random() * 0.34;
    m.position.set(Math.cos(a) * r, 0.05 + Math.random() * 0.55, Math.sin(a) * r);
    const s = 0.55 + Math.random() * 0.9;
    m.scale.setScalar(s);
    m.userData = { ph: Math.random() * Math.PI * 2, sp: 0.25 + Math.random() * 0.35, base: s };
    bubbleGroup.add(m);
    bubbles.push(m);
  }
  bubbleGroup.visible = true;
}
function updateBubbles(dt, t) {
  if (!bubbleGroup.visible) return;
  for (const b of bubbles) {
    b.position.y += b.userData.sp * dt * 0.35;
    b.material.opacity = 0.35 + 0.3 * Math.sin(t * 4 + b.userData.ph);
    if (b.position.y > 0.95) b.position.y = 0.04;
  }
}

// ---------------- 遛弯轨迹 ----------------
let walkAnim = null;
function resetPositions() {
  if (current) {
    current.root.position.set(0, 0, 0);
    current.root.rotation.y = 0;
    current.head.copy(current.headBase);
  }
  walkAnim = null;
}

// ---------------- 宠物互动 ----------------
function petOnce() {
  if (busy || !current) return;
  stats.mood = clamp(stats.mood + 8, 0, 100);
  stats.bond = clamp(stats.bond + 4, 0, 100);
  updateHud();
  spawnEmoji('❤️', current.head, 5);
  if (current.actions.shake) {
    playAct('shake');
    setTimeout(() => { if (!busy) playAct(baseAct); }, 1100);
  } else {
    const k = baseAct;
    playAct(k);
    setTimeout(() => { if (!busy) playAct(k); }, 600);
  }
}

let feeding = false;
function feedOnce() {
  if (busy || feeding || !current) return;
  feeding = true;
  stats.food = clamp(stats.food + 26, 0, 100);
  stats.mood = clamp(stats.mood + 6, 0, 100);
  stats.bond = clamp(stats.bond + 3, 0, 100);
  updateHud();
  fillBowl();
  bowlGroup.visible = true;
  const prevBase = baseAct;
  if (current.actions.standing) playAct('standing');

  let n = 0;
  const iv = setInterval(() => {
    const k = kibbleList.pop();
    if (k) bowlGroup.remove(k);
    n++;
    if (n % 4 === 0) spawnEmoji('✨', current.head, 1);
    if (!kibbleList.length) clearInterval(iv);
  }, 170);
  const eatMs = KIBBLE_N * 170 + 250;
  setTimeout(() => {
    spawnEmoji('❤️', current.head, 3);
    playAct(prevBase);
    setTimeout(() => { bowlGroup.visible = false; feeding = false; }, 1100);
  }, eatMs);
}

function performOnce() {
  if (busy || !current) return;
  busy = true;
  stats.mood = clamp(stats.mood + 12, 0, 100);
  stats.bond = clamp(stats.bond + 8, 0, 100);
  stats.food = clamp(stats.food - 4, 0, 100);
  updateHud();
  const isDog = current.key === 'dog';
  const seq = isDog
    ? [['standing', 950], ['shake', 950], ['rollover', 1600], ['play_dead', 1500], ['sitting', 1100]]
    : [['walk', 600]];
  if (!isDog) {
    // 猫：绕圈走秀
    startWalk(5.5, true);
    return;
  }
  let i = 0;
  const step = () => {
    if (i >= seq.length) {
      busy = false;
      playAct(baseAct);
      return;
    }
    const [k, d] = seq[i++];
    playAct(k);
    spawnEmoji(k === 'rollover' || k === 'play_dead' ? '🎉' : '⭐', current.head, 2);
    setTimeout(step, d);
  };
  step();
}

function startWalk(duration, showy) {
  if (!current) return;
  busy = true;
  const rec = current;
  const prevBase = baseAct;
  playAct('walk');
  walkAnim = { rec, t: 0, dur: duration, prevBase, showy };
}

function bathOnce() {
  if (busy || state.bath || !current) return;
  state.bath = true;
  stats.mood = clamp(stats.mood + 10, 0, 100);
  stats.bond = clamp(stats.bond + 6, 0, 100);
  stats.food = clamp(stats.food - 2, 0, 100);
  updateHud();
  spawnBubbles();
  spawnEmoji('🫧', current.head, 3);
  const prevBase = baseAct;
  if (current.actions.shake) playAct('shake');
  setTimeout(() => {
    // 抖干
    if (current && current.actions.shake) playAct('shake');
    spawnEmoji('✨', current.head, 3);
    setTimeout(() => {
      bubbleGroup.visible = false;
      state.bath = false;
      if (!busy) playAct(baseAct);
    }, 1000);
  }, 1800);
  setTimeout(() => { if (!busy) playAct(prevBase); }, 3200);
}

function coatOnce() {
  if (!current) return;
  state.coat = (state.coat + 1) % COATS.length;
  applyCoat(current);
  stats.mood = clamp(stats.mood + 3, 0, 100);
  stats.bond = clamp(stats.bond + 2, 0, 100);
  updateHud();
  coatBtn.textContent = '🎨 ' + COATS[state.coat][0];
  coatBtn.classList.add('act');
  spawnEmoji('✨', current.head, 2);
}

// ---------------- 面板 ----------------
function chip(parent, text, onClick) {
  const b = document.createElement('button');
  b.className = 'chip';
  b.textContent = text;
  b.addEventListener('click', () => onClick(b));
  parent.appendChild(b);
  return b;
}

const rowPet = document.getElementById('row-pet');
const petBtns = {};
for (const key of Object.keys(PETS)) {
  petBtns[key] = chip(rowPet, (key === 'dog' ? '🐶 ' : '🐱 ') + PETS[key].label, () => selectPet(key));
}

const rowPlay = document.getElementById('row-play');
chip(rowPlay, '🤚 摸摸', petOnce).classList.add('big');
chip(rowPlay, '🍖 喂食', feedOnce).classList.add('big2');
chip(rowPlay, '🎪 表演', performOnce).classList.add('big3');
chip(rowPlay, '🛁 洗澡', bathOnce).classList.add('big');
chip(rowPlay, '🦮 遛弯', () => { if (busy) return; stats.mood = clamp(stats.mood + 12, 0, 100); stats.bond = clamp(stats.bond + 7, 0, 100); stats.food = clamp(stats.food - 6, 0, 100); updateHud(); startWalk(6.5, false); }).classList.add('big2');
const coatBtn = chip(rowPlay, '🎨 原色', coatOnce);
coatBtn.classList.add('big3');

const rowActs = document.getElementById('row-acts');
const actBtns = {};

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

// 直接点宠物也能摸
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downPos = null;
canvas.addEventListener('pointerdown', (e) => { downPos = { x: e.clientX, y: e.clientY, t: performance.now() }; });
canvas.addEventListener('pointerup', (e) => {
  if (!downPos || !current) return;
  const dx = e.clientX - downPos.x, dy = e.clientY - downPos.y;
  const moved = Math.hypot(dx, dy), dtms = performance.now() - downPos.t;
  downPos = null;
  if (moved > 9 || dtms > 500) return;
  pointer.x = (e.clientX / innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObject(current.model, true);
  if (hits.length) petOnce();
});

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

let hudAcc = 0;
let last = performance.now();
renderer.setAnimationLoop((time, frame) => {
  const t = time / 1000;
  const dt = Math.min(0.05, (time - last) / 1000);
  last = time;

  for (const k in pets) if (pets[k].root.visible) pets[k].mixer.update(dt);
  if (state.snowFall) updateSnow(dt, t);
  updateFx(dt);
  updateBubbles(dt, t);

  // 遛弯：绕圈走
  if (walkAnim && current) {
    const w = walkAnim;
    w.t += dt;
    const p = clamp(w.t / w.dur, 0, 1);
    const a = p * Math.PI * 2;
    const A = 0.34, B = 0.20;
    const x = A * Math.sin(a), z = -B * (1 - Math.cos(a)); // 小椭圆圈，始终留在画面里
    w.rec.root.position.set(x, 0, z);
    // 朝向运动方向
    const dx = A * Math.cos(a), dz = -B * Math.sin(a);
    w.rec.root.rotation.y = Math.atan2(dz, -dx) - w.rec.cfg.rotY;
    w.rec.head.set(w.rec.headBase.x + x, w.rec.headBase.y, w.rec.headBase.z + z);
    if (w.showy && Math.random() < dt * 4) spawnEmoji('⭐', w.rec.head, 1);
    else if (!w.showy && Math.random() < dt * 3) spawnEmoji('🐾', w.rec.head, 1);
    if (p >= 1) {
      walkAnim = null;
      w.rec.root.position.set(0, 0, 0);
      w.rec.root.rotation.y = 0;
      w.rec.head.copy(w.rec.headBase);
      busy = false;
      playAct(w.prevBase);
    }
  }

  stats.food = clamp(stats.food - dt * 0.35, 0, 100);
  stats.mood = clamp(stats.mood - dt * 0.12, 0, 100);
  hudAcc += dt;
  if (hudAcc > 0.5) { hudAcc = 0; updateHud(); }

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

// 启动
updateHud();
selectPet('dog');
window.__pet = { state, pets, get current() { return current; }, selectPet, playAct, petOnce, feedOnce, performOnce, bathOnce, coatOnce, startWalk, camera, renderer, scene, THREE };
