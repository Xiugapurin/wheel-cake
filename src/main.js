import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { CameraRig } from './core/camera.js';
import { StationRig } from './touch/views.js';
import { Hud } from './touch/hud.js';
import { Settings } from './settings/panel.js';
import { Touch } from './touch/index.js';
import { initMaterials, loadEnvironment, texturesReady } from './core/materials.js';
import { buildGrill } from './grill.js';
import { buildTools } from './tools.js';
import { buildStall } from './stall/index.js';
import { Steam, Tweens } from './fx.js';
import { Sound } from './audio.js';
import { Game } from './game.js';
import { Batter } from './batter.js';
import { CuttingStation, spawnCake } from './cutting.js';
import { initCakeAssets } from './cake.js';
import { LAYOUT } from './layout.js';
import { GRILL, flavorsOwned } from './config.js';
import { jobStats, runThrough } from './core/jobs.js';
import { skinStats } from './filling/pile.js';
import { Store } from './shop/store.js';
import { Service } from './service/index.js';
import { judge, lookAt } from './service/orders.js';
import { followPaint } from './shop/paint.js';
import { clock as paintClock } from './shop/finish.js';
import { Shop } from './shop/panel.js';

const canvas = document.getElementById('c');
const params = new URLSearchParams(location.search);
const fingers = matchMedia('(pointer: coarse)').matches;
document.documentElement.classList.toggle('touch', fingers);
const quality = params.get('q') ?? (fingers ? 'phone' : 'high');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot') });
// Past 1.5 the extra pixels are hard to see through grain, bloom and SMAA but cost ~1.8× the fill.
const maxRatio = Math.min(window.devicePixelRatio, quality === 'low' ? 1 : 1.5);
let ratio = params.has('ratio') ? Number(params.get('ratio')) : maxRatio;
// Frames per second to render at; 0 renders on every display refresh and never idles.
const fpsCap = Number(params.get('fps') ?? 60);
const IDLE_FPS = 30;
renderer.setPixelRatio(ratio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;   // tone mapping happens in OutputPass
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07080b);
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.03, 120);

const bar = document.querySelector('#bar i');
const M = initMaterials(renderer, (p) => { bar.style.width = `${Math.round(p * 100)}%`; }, quality === 'phone');

// --- world ---
const grill = buildGrill(M);
scene.add(grill.root);
const stall = buildStall({ M, scene, renderer, grill });
const toolset = buildTools(M, scene);
initCakeAssets();

// --- lights: warm practicals under the awning; the baked environment only fills ---
const gc = new THREE.Vector3().fromArray(GRILL.center);
const bulbs = stall.bulbs.length ? stall.bulbs : [new THREE.Vector3(gc.x + 0.2, LAYOUT.canopy.underside - 0.25, gc.z + 0.2)];
// The bulb closest to the grill is the shadow-casting key; the rest are cheap fills.
const sorted = [...bulbs].sort((a, b) => a.distanceToSquared(gc) - b.distanceToSquared(gc));
const key = new THREE.SpotLight(0xffe6c8, 3.2, 7, 1.05, 0.8, 1.6);
key.position.copy(sorted[0]); key.position.y -= 0.05;
key.target.position.set(gc.x, gc.y - 0.1, gc.z);
key.castShadow = true;
key.shadow.mapSize.setScalar(quality === 'phone' ? 1024 : 2048);
key.shadow.camera.near = 0.2; key.shadow.camera.far = 4.5;
key.shadow.bias = -0.0002; key.shadow.normalBias = 0.003; key.shadow.radius = 4;
scene.add(key, key.target);
// Two fills stand in for the remaining bulbs: per-pixel light count is the main shading cost.
const rest = sorted.slice(1);
const fills = rest.length >= 2 ? [rest.reduce((a, b) => (a.x < b.x ? a : b)), rest.reduce((a, b) => (a.x > b.x ? a : b))] : rest;
for (const p of fills) {
  const l = new THREE.PointLight(0xffc98f, 4.2, 7, 1.7);
  l.position.copy(p); l.position.y -= 0.05;
  scene.add(l);
}
const lamp = new THREE.SpotLight(0xff9a5c, 1.4, 2, 0.75, 0.8, 1.6);
lamp.position.fromArray(LAYOUT.lamp.pos); lamp.position.y -= 0.04;
lamp.target.position.set(LAYOUT.tray.center[0], LAYOUT.tray.center[1], LAYOUT.tray.center[2]);
scene.add(lamp, lamp.target);
// Warm LED strip under the customer-side sign.
for (const x of [-0.02]) {
  const l = new THREE.PointLight(0xffb870, 2.0, 4.5, 1.7);
  l.position.set(x, 1.62, -0.52);
  scene.add(l);
}
const hemi = new THREE.HemisphereLight(0x4a5670, 0x3a2c20, 0.6);
scene.add(hemi);
scene.environmentIntensity = 0.4;

// --- camera ---
const orbit = {
  nearTarget: new THREE.Vector3(gc.x + 0.1, gc.y + 0.08, gc.z - 0.03),
  farTarget: new THREE.Vector3(-0.05, 1.2, 0),
  ceiling: LAYOUT.camera.ceiling,
};
const hud = fingers ? new Hud() : null;
const rig = fingers ? new StationRig(camera, canvas, hud.stage, orbit) : new CameraRig(camera, canvas, orbit);

// --- post ---
const size = renderer.getDrawingBufferSize(new THREE.Vector2());
const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(size.x, size.y), samples: Number(params.get('msaa') ?? 0) });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
let gtao = null, aoHold = false, aoValid = false;
if (quality === 'high' && !params.has('noao')) {
  // Ambient occlusion is low-frequency: computing it at reduced resolution costs a
  // fraction of the fill rate and is indistinguishable after its own denoise.
  const aoScale = Number(params.get('ao') ?? 0.5);
  gtao = new GTAOPass(scene, camera, Math.round(size.x * aoScale), Math.round(size.y * aoScale));
  const setSize = gtao.setSize.bind(gtao);
  gtao.setSize = (w, h) => { aoValid = false; setSize(Math.round(w * aoScale), Math.round(h * aoScale)); };
  // Reuse the beauty pass's depth instead of drawing the whole scene a second time.
  gtao.setGBuffer(composer.renderTarget2.depthTexture);
  gtao.updateGtaoMaterial({ radius: 0.09, distanceExponent: 1.4, thickness: 1.2, scale: 1.15, samples: 8 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 6 });
  composer.addPass(gtao);
  // Multiply the AO straight into the beauty buffer (same result as the stock copy-then-blend,
  // minus a full-resolution copy), and keep the last AO while the view and scene are still.
  // Without the swap the composer's buffers alternate between frames, so depth is taken
  // from whichever one the scene was just drawn into.
  gtao.output = GTAOPass.OUTPUT.Off;
  gtao.needsSwap = false;
  const computeAO = gtao.render.bind(gtao);
  gtao.render = (r, writeBuffer, readBuffer) => {
    if (!aoHold || !aoValid) {
      gtao.gtaoMaterial.uniforms.tDepth.value = gtao.pdMaterial.uniforms.tDepth.value = readBuffer.depthTexture;
      computeAO(r, writeBuffer, readBuffer);
      aoValid = true;
    }
    gtao.blendMaterial.uniforms.intensity.value = gtao.blendIntensity;
    gtao.blendMaterial.uniforms.tDiffuse.value = gtao.pdRenderTarget.texture;
    gtao._renderPass(r, gtao.blendMaterial, readBuffer);
  };
}
const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.12, 0.5, 3.0);
composer.addPass(bloom);
const output = new OutputPass();
composer.addPass(output);
// Lens finish: soft vignette and a little sensor grain, applied after tone mapping.
const lens = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec2 d = vUv - 0.5;
      c *= mix(1.0, 0.62, smoothstep(0.25, 0.95, dot(d, d) * 2.2));
      c += (hash(gl_FragCoord.xy) - 0.5) * 0.022;
      gl_FragColor = vec4(c, 1.0);
    }`,
});
// Morphological AA on the tone-mapped image is far cheaper at high pixel density than
// a multisampled half-float target.
if (!params.has('nosmaa')) composer.addPass(new SMAAPass());
composer.addPass(lens);
renderer.toneMapping = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping }[params.get('tm') ?? 'aces'];   // read by OutputPass
renderer.toneMappingExposure = 1.15;

const steam = new Steam(scene);
const tweens = new Tweens();
const sound = new Sound();
const batter = new Batter(renderer, grill.root);
batter.setBubbleTexture(initCakeAssets().tex.bubble);
const cutting = new CuttingStation({ M, scene, renderer });
const store = new Store();
// Shaders depend on what they draw into, so new models are compiled as the composer will draw them.
const prepare = async (object) => {
  const was = renderer.getRenderTarget();
  renderer.setRenderTarget(composer.renderTarget1);
  const done = renderer.compileAsync(object, camera, scene);
  renderer.setRenderTarget(was);
  object.traverse((o) => { if (o.material?.map) renderer.initTexture(o.material.map); });
  await done.catch(() => {});
};
const service = new Service({ M, scene, store, prepare, phone: fingers });
followPaint(store);
const game = new Game({ M, scene, camera, rig, dom: canvas, grill, toolset, steam, sound, tweens, pans: stall.pans, batter, cutting, store, service });
// The gauges go in after the ambient occlusion and the glow, either of which would shift their colours
// towards those of the next level, with the scene's own depth so that whatever is held over the grill
// still hides them.
game.gauges.mesh.layers.set(1);
composer.insertPass({
  enabled: true, needsSwap: false, setSize() {}, dispose() {},
  render(r, writeBuffer, readBuffer) {
    const { autoClear } = r, { mask } = camera.layers;
    r.autoClear = false; camera.layers.set(1);
    r.setRenderTarget(readBuffer); r.render(game.gauges.mesh, camera);
    r.autoClear = autoClear; camera.layers.mask = mask;
  },
}, composer.passes.indexOf(bloom) + 1);
if (fingers) game.touch = new Touch(game, hud);
const stock = () => {
  const owned = flavorsOwned(store);
  stall.stock(owned);
  if (fingers) rig.setTubs(owned);
  game.clearance = null;
};
stock();
store.on(({ bought }) => { if (bought?.startsWith('flavor:')) stock(); });
// Before the shop, which would open on a B typed into the password.
game.settings = new Settings({ game, store, parent: hud?.corner });
game.shop = new Shop({ game, store, renderer, parent: hud?.el });

// Trade resolution for frame rate: step the pixel ratio down when frames run long
// and back up when there is headroom.
let slow = 0, fast = 0, ratioCap = maxRatio;
const minRatio = fingers ? 1 : 0.8;
let before = 0, hold = 0;
function adaptResolution(f) {
  if (params.has('shot') || params.has('ratio') || hold-- > 0) return;
  const target = fpsCap || 60;
  slow = f < target * 0.83 ? slow + 1 : 0; fast = f > target * 0.95 ? fast + 1 : 0;
  let next = ratio;
  if (slow >= 2 && ratio > minRatio) {
    if (ratio === maxRatio) before = f;
    // Remember that this ratio was too much, so the climb back up stops short of it.
    ratioCap = Math.max(minRatio, ratio - 0.1);
    next = Math.max(minRatio, ratio - 0.25);
  } else if (fingers && slow >= 2 && ratio < maxRatio && f < before * 1.15) {
    // A phone saving power caps the frame rate whatever is drawn, so the picture was blurred for nothing.
    next = ratioCap = maxRatio; hold = 120;
  } else if (fast >= 8 && ratio < ratioCap) next = Math.min(ratioCap, ratio + 0.1);
  if (next === ratio) return;
  ratio = next; slow = fast = 0;
  renderer.setPixelRatio(ratio);
  composer.setPixelRatio(ratio);
  composer.setSize(window.innerWidth, window.innerHeight);
}

// Tiny parts add shadow draw calls without visibly changing the shadow.
function trimShadowCasters(root) {
  const box = new THREE.Box3(), size = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || !o.castShadow || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).getSize(size);
    if (Math.max(size.x, size.y, size.z) < 0.02) o.castShadow = false;
  });
}

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  if (fingers) rig.resize();
  camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.setSize(w, h); composer.setSize(w, h);
});

// Shadow-casting state that can change from frame to frame: each caster's transform chain,
// visibility and vertex edits. Parts tagged ambientMotion (swaying bulbs, valance) are left
// out and their shadows refreshed on a timer instead, since they never stop moving.
function casterHash(o, w = 1) {
  if (!o.visible || o.userData.ambientMotion) return 0;
  let h = 0;
  for (let i = 0; i < o.children.length; i++) h += casterHash(o.children[i], w * 1.0001 + i * 1e-3);
  const caster = o.castShadow && (o.isMesh || o.isPoints || o.isLine);
  if (!caster && h === 0) return 0;
  const p = o.position, q = o.quaternion, k = o.scale;
  h += w * (p.x + 1.3 * p.y + 1.7 * p.z + 2.1 * q.x + 2.3 * q.y + 2.9 * q.z + 3.1 * q.w + 3.7 * k.x + 4.1 * k.y + 4.3 * k.z + 1);
  if (caster) {
    const pos = o.geometry?.attributes.position;
    h += w * ((pos?.version ?? 0) + (o.instanceMatrix?.version ?? 0) + (o.count ?? 0));
    // Joints that only bend a skin have no caster below them.
    if (o.isSkinnedMesh) for (const { quaternion: b } of o.skeleton.bones) h += w * (2.1 * b.x + 2.3 * b.y + 2.9 * b.z + 3.1 * b.w);
  }
  return h;
}
const SHADOW_REFRESH = 0.1;
let casters = NaN, shadowAt = -Infinity;

const viewSeen = new THREE.Matrix4();
const viewMoved = () => {
  camera.updateMatrixWorld();
  const e = camera.matrixWorld.elements, moved = e.some((v, i) => Math.abs(v - viewSeen.elements[i]) > 1e-6);
  viewSeen.copy(camera.matrixWorld);
  return moved;
};

// Idle: nothing the player can see is being driven — no input for a moment, the view has
// settled, and no tween, batter, ooze or shadow caster is moving. Steam, flames and neon
// still animate, just at IDLE_FPS. Any input ends it on the next display refresh.
let idle = false, calm = 0, lastInput = performance.now();
const wake = () => { lastInput = performance.now(); idle = false; calm = 0; };
for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'keydown', 'keyup', 'wheel']) window.addEventListener(ev, wake, { capture: true, passive: true });

const timer = new THREE.Timer();
timer.connect(document);
let frames = 0, fpsT = 0, fps = 0, idleInWindow = false, lastTick = -Infinity;
function tick(t) {
  requestAnimationFrame(tick);
  if (fpsCap > 0) {
    const interval = 1000 / (idle ? IDLE_FPS : fpsCap), since = t - lastTick;
    // Refresh timestamps jitter; a strict test would drop every other frame at 60 Hz.
    if (since < interval - 2) return;
    lastTick = since < 2 * interval ? lastTick + interval : t;
  }
  frame();
}
function frame() {
  timer.update();
  const dt = Math.min(0.05, timer.getDelta());
  const now = timer.getElapsed();
  rig.update(dt);
  tweens.update(dt);
  game.update(dt);
  grill.update(now);
  stall.update?.(dt, now, camera);
  if (rebake?.next().done) rebake = null;
  steam.update(dt, renderer);
  lens.uniforms.uTime.value = now % 10; paintClock.value = now;

  const h = casterHash(scene), moved = Math.abs(h - casters) > 1e-7 || Number.isNaN(casters);
  casters = h;
  if (moved || now - shadowAt >= SHADOW_REFRESH) { renderer.shadowMap.needsUpdate = true; shadowAt = now; }
  const turned = viewMoved();
  // AO is low-frequency: with the view and casters still, batter or ooze creeping under it
  // can be followed at half rate, and an idle scene needs none at all.
  aoHold = !turned && !moved && (idle || !aoHold);
  composer.render(dt);

  const still = !turned && !moved && !tweens.list.length && batter.idle && !cutting.ooze.active && !game.acting && !service.throws.active && !service.loot.active;
  calm = fpsCap > 0 && still && performance.now() - lastInput > 1500 ? calm + dt : 0;
  idle = calm > 0.5;
  idleInWindow ||= idle;

  frames++; fpsT += dt;
  if (fpsT >= 1) {
    fps = frames / fpsT; frames = 0; fpsT = 0;
    // A window spent partly idle says nothing about how fast frames can be drawn.
    if (idleInWindow) slow = fast = 0; else adaptResolution(fps);
    idleInWindow = false;
  }
}

// Reflections come from the stall itself: capture it once into a cube map so metals
// mirror the bulbs, sign and awning instead of an unrelated HDRI.
let localEnv = null;
function* bakeLocalEnvironment(hdri) {
  const cubeRT = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
  const cubeCam = new THREE.CubeCamera(0.12, 80, cubeRT);
  cubeCam.position.set(gc.x + 0.1, gc.y + 0.28, gc.z);
  cubeCam.coordinateSystem = renderer.coordinateSystem; cubeCam.updateCoordinateSystem(); cubeCam.updateMatrixWorld();
  const hidden = [grill.root, game.dyn, steam.points, game.gauges.mesh, ...Object.values(toolset.tools).map((t) => t.holder), toolset.oilCup, toolset.dish, ...service.movable, service.bag.group];
  const lit = hdri?.env ?? scene.environment, pmrem = new THREE.PMREMGenerator(renderer);
  try {
    for (let face = 0; face < 6; face++) {
      const seen = hidden.filter((o) => o.visible), { background, backgroundIntensity, environment, environmentIntensity } = scene;
      for (const o of seen) o.visible = false;
      scene.environment = lit;
      if (hdri) Object.assign(scene, { background: hdri.hdr, backgroundIntensity: 0.7, environmentIntensity: 0.3 });
      renderer.setRenderTarget(cubeRT, face);
      renderer.render(scene, cubeCam.children[face]);
      renderer.setRenderTarget(null);
      Object.assign(scene, { background, backgroundIntensity, environment, environmentIntensity });
      for (const o of seen) o.visible = true;
      yield;
    }
    const was = localEnv;
    localEnv = pmrem.fromCubemap(cubeRT.texture);
    scene.environment = localEnv.texture;
    was?.dispose();
  } finally { pmrem.dispose(); cubeRT.dispose(); }
}
// New colours overhead and around the grill show in its metal too. One face of the cube a frame.
let rebake = null, bakeAgain = () => {};
store.on(({ paint }) => { if (paint && paint !== 'grill' && paint !== 'pot') bakeAgain(); });

const cover = document.getElementById('loading');
// Shows one button on the cover and waits for it.
function tapped(text) {
  const b = document.getElementById('start');
  b.textContent = text;
  cover.classList.add('ask');
  return new Promise((res) => b.addEventListener('click', () => { cover.classList.remove('ask'); res(); }, { once: true }));
}
// A phone short of memory takes the picture away for good; what was on the grill goes with it.
if (fingers) canvas.addEventListener('webglcontextlost', async () => {
  cover.classList.remove('hide');
  await tapped('畫面中斷了，重新載入');
  location.reload();
});

window.__game = game;
window.__dbg = { scene, camera, rig, renderer, composer, stall, grill, batter, cutting, service, setOrder: (o) => service.setOrder(o), judge: (order, cakes) => judge(order, cakes.map(lookAt)), spawnCake: (o) => spawnCake(game, o), get fps() { return fps; }, get idle() { return idle; }, jobStats, skinStats, THREE };

(async () => {
  let hdri = null;
  try { hdri = await loadEnvironment(renderer, scene); } catch (e) { console.warn('environment failed', e); }
  await texturesReady();
  await service.load();
  scene.updateMatrixWorld(true);
  trimShadowCasters(scene);
  runThrough(bakeLocalEnvironment(hdri));
  bakeAgain = () => { rebake?.return(); rebake = bakeLocalEnvironment(hdri); };
  // Compile everything before the first visible frame so the reveal does not hitch.
  try { await renderer.compileAsync(scene, camera); } catch { /* fall back to lazy compile */ }
  renderer.shadowMap.autoUpdate = false;
  bar.style.width = '100%';
  if (fingers) { await tapped('開始'); game.touch.begin(); }
  requestAnimationFrame(tick);
  setTimeout(() => cover.classList.add('hide'), 350);
  window.__ready = true;
})();
