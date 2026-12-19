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
const hint = document.getElementById('hintText');
hint.textContent = '正在加载小狗…';

let mixer = null;
let dogModel = null;
let dogHead = new THREE.Vector3(0, 0.62, 0);
const actions = {};
const ACT_ORDER = ['standing', 'sitting', 'rollover', 'play_dead', 'shake'];
let currentAction = null;
let baseAct = 'sitting';
let busy = false;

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
  dogModel = g;
  const dbox = new THREE.Box3().setFromObject(g);
  dogHead = new THREE.Vector3((dbox.min.x + dbox.max.x) / 2, dbox.max.y * 0.92, (dbox.min.z + dbox.max.z) / 2);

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
  actBtns[key] = chip(rowActs, actLabels[key], () => { if (busy) return; baseAct = key; playAct(key); });
}


// ---------------- 表情粒子（爱心/星星/庆祝） ----------------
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

// ---------------- 宠物互动 ----------------
function petOnce() {
  if (busy) return;
  stats.mood = clamp(stats.mood + 8, 0, 100);
  stats.bond = clamp(stats.bond + 4, 0, 100);
  updateHud();
  spawnEmoji('❤️', dogHead, 5);
  playAct('shake');
  setTimeout(() => { if (!busy) playAct(baseAct); }, 1100);
}

let feeding = false;
function feedOnce() {
  if (busy || feeding) return;
  feeding = true;
  stats.food = clamp(stats.food + 26, 0, 100);
  stats.mood = clamp(stats.mood + 6, 0, 100);
  stats.bond = clamp(stats.bond + 3, 0, 100);
  updateHud();
  fillBowl();
  bowlGroup.visible = true;
  playAct('standing');

  let n = 0;
  const iv = setInterval(() => {
    const k = kibbleList.pop();
    if (k) bowlGroup.remove(k);
    n++;
    if (n % 4 === 0) spawnEmoji('✨', dogHead, 1);
    if (!kibbleList.length) clearInterval(iv);
  }, 170);
  const eatMs = KIBBLE_N * 170 + 250;
  setTimeout(() => {
    spawnEmoji('❤️', dogHead, 3);
    playAct(baseAct);
    setTimeout(() => { bowlGroup.visible = false; feeding = false; }, 1100);
  }, eatMs);
}

function performOnce() {
  if (busy) return;
  busy = true;
  stats.mood = clamp(stats.mood + 12, 0, 100);
  stats.bond = clamp(stats.bond + 8, 0, 100);
  stats.food = clamp(stats.food - 4, 0, 100);
  updateHud();
  const seq = [['standing', 950], ['shake', 950], ['rollover', 1600], ['play_dead', 1500], ['sitting', 1100]];
  let i = 0;
  const step = () => {
    if (i >= seq.length) {
      busy = false;
      playAct(baseAct);
      return;
    }
    const [k, d] = seq[i++];
    playAct(k);
    spawnEmoji(k === 'rollover' || k === 'play_dead' ? '🎉' : '⭐', dogHead, 2);
    setTimeout(step, d);
  };
  step();
}

const rowPlay = document.getElementById('row-play');
chip(rowPlay, '🤚 摸摸', petOnce).classList.add('big');
chip(rowPlay, '🍖 喂食', feedOnce).classList.add('big2');
chip(rowPlay, '🎪 表演', performOnce).classList.add('big3');

// 直接点小狗也能摸
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downPos = null;
canvas.addEventListener('pointerdown', (e) => { downPos = { x: e.clientX, y: e.clientY, t: performance.now() }; });
canvas.addEventListener('pointerup', (e) => {
  if (!downPos) return;
  const dx = e.clientX - downPos.x, dy = e.clientY - downPos.y;
  const moved = Math.hypot(dx, dy), dtms = performance.now() - downPos.t;
  downPos = null;
  if (moved > 9 || dtms > 500 || !dogModel) return;
  pointer.x = (e.clientX / innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObject(dogModel, true);
  if (hits.length) petOnce();
});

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

let hudAcc = 0;
let last = performance.now();
renderer.setAnimationLoop((time, frame) => {
  const t = time / 1000;
  const dt = Math.min(0.05, (time - last) / 1000);
  last = time;

  if (mixer) mixer.update(dt);
  if (state.snowFall) updateSnow(dt, t);
  updateFx(dt);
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

window.__dog = { state, world, actions, playAct, camera, renderer, scene, THREE };
