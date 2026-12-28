import * as THREE from 'three';
import { LocalFrame, headingDistance } from './geo.js';
import { Terrain } from './terrain.js';
import { Environment } from './sky.js';
import { FlightModel } from './physics.js';
import { Input } from './input.js';
import { loadModel, animateModel } from './model.js';
import { CameraRig } from './camera.js';
import { Props, PropEditor, PROP_TYPES } from './props.js';
import { buildRunway } from './runway.js';
import { Vegetation } from './vegetation.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const $ = (id) => document.getElementById(id);
const PREFS = 'sagot-prefs-v1';
const prefs = Object.assign({ aircraft: null, time: 14, wind: 0, windDir: 225, quality: 'medium', autoZoom: true, zoomGain: 1 }, JSON.parse(localStorage.getItem(PREFS) || '{}'));
const savePrefs = () => localStorage.setItem(PREFS, JSON.stringify(prefs));

// ---------- renderer / scene ----------
const canvas = $('world');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.55;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 12000);
// post-processing: render -> (bloom) -> SMAA -> output (tonemap + sRGB)
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.18, 0.6, 0.92);
const smaaPass = new SMAAPass(innerWidth, innerHeight);
const outputPass = new OutputPass();
composer.addPass(renderPass); composer.addPass(bloomPass); composer.addPass(smaaPass); composer.addPass(outputPass);
let usePost = true;
function applyQuality(q) {
  const pr = q === 'high' ? Math.min(2, devicePixelRatio) : q === 'medium' ? Math.min(1.5, devicePixelRatio) : 1;
  renderer.setPixelRatio(pr); composer.setPixelRatio(pr);
  usePost = q !== 'low'; bloomPass.enabled = q === 'high'; bloomPass.strength = 0.18;
  renderer.shadowMap.enabled = true;
  resize();
}
function resize() { renderer.setSize(innerWidth, innerHeight, false); composer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize(); applyQuality(prefs.quality);

// ---------- loading ----------
const setLoad = (text, p) => { $('load-text').textContent = text; $('load-bar').style.width = `${Math.round(p * 100)}%`; };

async function boot() {
  setLoad('비행장 정보', 0.02);
  const site = await (await fetch('./data/site/sagot.json')).json();
  const registry = await (await fetch('./data/aircraft/index.json')).json();
  $('attribution').textContent = site.attribution;
  const frame = new LocalFrame(site.pilot.lat, site.pilot.lon);

  setLoad('표고 데이터', 0.05);
  const terrain = new Terrain(frame, site, renderer);
  scene.add(terrain.group);
  const env = new Environment(scene, renderer, site.pilot.lat, site.pilot.lon);
  env.setTime(prefs.time);
  await terrain.load((what, p) => setLoad(what, what === '표고' ? 0.05 + p * 0.25 : 0.3 + p * 0.65));

  // runway + props
  const rw = buildRunway(frame, terrain, site.runway); scene.add(rw.mesh);
  const props = new Props(scene, frame, terrain);
  await props.load('./data/scene/objects.json');
  setLoad('식생 배치', 0.97);
  await new Promise((r) => setTimeout(r, 30));
  const veg = new Vegetation(scene, terrain, site, rw);
  veg.build({ grassRadius: prefs.quality === 'low' ? 60 : 140, grassDensity: prefs.quality === 'high' ? 1.3 : 1.0 });
  terrain.releasePixels();

  // pilot
  const pilotPos = new THREE.Vector3(0, terrain.heightAt(0, 0) + site.pilot.eyeHeight, 0);
  const rig = new CameraRig(camera, pilotPos);
  rig.autoZoom = prefs.autoZoom; rig.zoomGain = prefs.zoomGain;
  const pilotFig = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 1.2, 4, 8), new THREE.MeshStandardMaterial({ color: 0x2a3a5a })); pilotFig.position.set(0, terrain.heightAt(0, 0) + 0.8, 0); pilotFig.castShadow = true; scene.add(pilotFig);

  // aircraft
  const input = new Input();
  let ac = null; // {entry, params, model, fm}
  async function loadAircraft(id) {
    const entry = registry.aircraft.find((a) => a.id === id) || registry.aircraft[0];
    const params = await (await fetch('./' + entry.params)).json();
    const model = await loadModel(params, entry.model);
    if (ac) scene.remove(ac.model);
    scene.add(model);
    const fm = new FlightModel(params, (x, z) => terrain.heightAt(x, z));
    ac = { entry, params, model, fm };
    $('s-aircraft-name').textContent = entry.name;
    prefs.aircraft = entry.id; savePrefs();
    resetAircraft();
  }
  function resetAircraft() {
    // start at the runway's SW threshold + 15 m, facing NE along the runway
    const dir = new THREE.Vector3(Math.sin(rw.heading), 0, -Math.cos(rw.heading));
    const start = rw.start.clone().addScaledVector(dir, 20);
    ac.fm.reset(start, rw.heading);
    rig.smoothTarget.copy(start);
    $('crash').classList.add('hidden');
  }
  await loadAircraft(prefs.aircraft || registry.default);

  // wind
  const wind = new THREE.Vector3();
  function setWind() { const s = prefs.wind, d = prefs.windDir * Math.PI / 180; wind.set(-Math.sin(d) * s, 0, Math.cos(d) * s); /* wind FROM direction d */ }
  setWind();

  // ---------- UI: settings ----------
  const settings = $('settings');
  let paused = false;
  function openSettings(v) { paused = v; settings.classList.toggle('hidden', !v); if (v) refreshInputUI(); }
  $('s-close').onclick = () => openSettings(false); $('s-resume').onclick = () => openSettings(false); $('b-settings').onclick = () => openSettings(true);
  for (const t of document.querySelectorAll('.tab')) t.onclick = () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === t.dataset.tab));
  };
  const selAc = $('s-aircraft'); registry.aircraft.forEach((a) => { const o = document.createElement('option'); o.value = a.id; o.textContent = a.name; selAc.appendChild(o); }); selAc.value = ac.entry.id;
  selAc.onchange = () => loadAircraft(selAc.value);
  $('s-time-sel').value = String(prefs.time); $('s-time-sel').onchange = (e) => { prefs.time = +e.target.value; env.setTime(prefs.time); savePrefs(); };
  $('s-wind').value = String(prefs.wind); $('s-wind').onchange = (e) => { prefs.wind = +e.target.value; setWind(); savePrefs(); };
  $('s-wind-dir').value = String(prefs.windDir); $('s-wind-dir').onchange = (e) => { prefs.windDir = +e.target.value; setWind(); savePrefs(); };
  $('s-quality').value = prefs.quality; $('s-quality').onchange = (e) => { prefs.quality = e.target.value; applyQuality(prefs.quality); savePrefs(); };
  $('s-zoom').value = prefs.autoZoom ? '1' : '0'; $('s-zoom').onchange = (e) => { prefs.autoZoom = e.target.value === '1'; rig.autoZoom = prefs.autoZoom; savePrefs(); };
  $('s-zoom-gain').value = prefs.zoomGain; $('s-zoom-gain').oninput = (e) => { prefs.zoomGain = +e.target.value; rig.zoomGain = prefs.zoomGain; savePrefs(); };
  // input tab
  const cfg = input.cfg;
  $('s-source').value = cfg.source; $('s-source').onchange = (e) => { cfg.source = e.target.value; input.save(); };
  $('s-devtype').value = cfg.transmitter ? 'tx' : 'pad'; $('s-devtype').onchange = (e) => { cfg.transmitter = e.target.value === 'tx'; input.save(); };
  $('s-mode').value = String(cfg.mode); $('s-mode').onchange = (e) => { cfg.mode = +e.target.value; input.save(); };
  for (const ch of ['ail', 'ele', 'thr', 'rud']) {
    $('inv-' + ch).checked = cfg.axes[ch].invert;
    $('inv-' + ch).onchange = (e) => { cfg.axes[ch].invert = e.target.checked; input.save(); };
  }
  for (const b of document.querySelectorAll('[data-cal]')) b.onclick = () => {
    const ch = b.dataset.cal; const pad = input.pad(); if (!pad) { b.textContent = '장치 없음'; setTimeout(() => (b.textContent = '감지'), 1200); return; }
    const base = [...pad.axes]; b.textContent = '움직이세요…';
    const t0 = performance.now();
    const poll = () => { const r = input.detectAxis(base); if (r) { cfg.axes[ch].axis = r.axis; input.save(); b.textContent = '감지'; refreshInputUI(); return; } if (performance.now() - t0 < 5000) requestAnimationFrame(poll); else b.textContent = '감지'; };
    poll();
  };
  const rateMap = { 'r-ail': ['rates', 'ail', '°'], 'r-ele': ['rates', 'ele', '°'], 'r-rud': ['rates', 'rud', '°'] };
  for (const id in rateMap) { const [k, ch, u] = rateMap[id]; $(id).value = cfg[k][ch]; $(id + '-v').textContent = cfg[k][ch] + u; $(id).oninput = (e) => { cfg[k][ch] = +e.target.value; $(id + '-v').textContent = cfg[k][ch] + u; input.save(); }; }
  $('r-expo').value = cfg.expo.ail; $('r-expo-v').textContent = Math.round(cfg.expo.ail * 100) + '%';
  $('r-expo').oninput = (e) => { const v = +e.target.value; cfg.expo.ail = cfg.expo.ele = v; cfg.expo.rud = Math.min(0.7, v + 0.2); $('r-expo-v').textContent = Math.round(v * 100) + '%'; input.save(); };
  function refreshInputUI() {
    const pad = input.pad();
    $('s-pad').textContent = pad ? pad.id.slice(0, 40) : '없음';
    for (const ch of ['ail', 'ele', 'thr', 'rud']) $('cal-' + ch).textContent = '축 ' + cfg.axes[ch].axis;
    const ax = $('axes'); ax.innerHTML = '';
    if (pad) pad.axes.forEach((v, i) => { const d = document.createElement('div'); d.className = 'ax'; d.innerHTML = `축 ${i}<div><i style="left:${(v + 1) * 50}%"></i></div>`; ax.appendChild(d); });
  }

  // ---------- UI: editor ----------
  const editorPanel = $('editor');
  const edUI = {
    onEditorToggle: (v) => { editorPanel.classList.toggle('hidden', !v); rig.mode = v ? 'free' : 'pilot'; if (v) { rig.free.target.copy(rw.center).setY(terrain.heightAt(rw.center.x, rw.center.z)); rig.free.dist = 120; rig.free.yaw = rw.heading + Math.PI; } },
    onSelection: (it) => { $('ed-sel').textContent = it ? `${PROP_TYPES[it.data.type].label} (${it.data.lat.toFixed(5)}, ${it.data.lon.toFixed(5)})` : '없음'; if (it) { $('ed-heading').value = it.data.heading || 0; $('ed-heading-v').textContent = `${it.data.heading || 0}°`; } },
  };
  const editor = new PropEditor(props, camera, canvas, terrain, edUI);
  for (const k in PROP_TYPES) { const o = document.createElement('option'); o.value = k; o.textContent = PROP_TYPES[k].label; $('ed-type').appendChild(o); }
  $('ed-type').onchange = (e) => (editor.type = e.target.value);
  $('ed-color').oninput = (e) => { editor.color = e.target.value; if (editor.selected && editor.selected.data.color !== undefined) { editor.selected.data.color = e.target.value; const it = editor.selected; props.remove(it); editor.select(props.add(it.data)); } };
  $('ed-heading').oninput = (e) => { if (editor.selected) { editor.selected.data.heading = +e.target.value; props.place(editor.selected); $('ed-heading-v').textContent = `${e.target.value}°`; editor.sync(); } };
  $('ed-export').onclick = () => { $('ed-json').value = props.exportJSON(); $('ed-json').select(); navigator.clipboard?.writeText($('ed-json').value); $('h-msg').textContent = 'JSON을 클립보드에 복사했습니다. data/scene/objects.json 에 붙여넣으세요.'; };
  $('ed-close').onclick = () => editor.setEnabled(false);
  $('b-editor').onclick = () => editor.setEnabled(!editor.enabled);
  // free camera orbit controls (editor): right-drag orbit, wheel zoom, middle/left-drag on empty pans
  let orb = null;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => { if (rig.mode === 'free' && e.button === 2) orb = { x: e.clientX, y: e.clientY }; });
  addEventListener('pointerup', () => (orb = null));
  addEventListener('pointermove', (e) => { if (orb) { rig.free.yaw -= (e.clientX - orb.x) * 0.005; rig.free.pitch = THREE.MathUtils.clamp(rig.free.pitch - (e.clientY - orb.y) * 0.004, -1.4, -0.05); orb = { x: e.clientX, y: e.clientY }; } });
  canvas.addEventListener('wheel', (e) => { if (rig.mode === 'free') rig.free.dist = THREE.MathUtils.clamp(rig.free.dist * (1 + Math.sign(e.deltaY) * 0.12), 8, 600); }, { passive: true });

  $('b-reset').onclick = resetAircraft; $('b-cam').onclick = () => rig.toggle();

  // ---------- loop ----------
  $('load').classList.add('fade');
  let last = performance.now(), acc = 0, fpsT = 0, frames = 0, frameNo = 0;
  const FIX = 1 / 240;
  const rates = { ail: 0, ele: 0, rud: 0 };
  const fullThrows = () => { const t = ac.params.controls.throws_pattern_deg; return { ail: t.aileron.high, ele: t.elevator.high, rud: t.rudder.high }; };
  function tick(now) {
    requestAnimationFrame(tick);
    let dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (input.takeEvent('reset')) resetAircraft();
    if (input.takeEvent('camera')) rig.toggle();
    if (input.takeEvent('pause')) paused = !paused;
    if (input.takeEvent('editor')) editor.setEnabled(!editor.enabled);
    if (input.takeEvent('settings')) openSettings(settings.classList.contains('hidden'));
    const inp = input.update(dt);
    const fm = ac.fm;
    if (!paused && !editor.enabled) {
      acc += dt;
      const r = input.rates(fullThrows()); rates.ail = r.ail; rates.ele = r.ele; rates.rud = r.rud;
      // gusts: light turbulence proportional to wind
      const gust = wind.clone().multiplyScalar(1 + 0.25 * Math.sin(now * 0.0013) * Math.sin(now * 0.0037));
      gust.y = prefs.wind * 0.15 * Math.sin(now * 0.0021 + fm.pos.x * 0.05);
      while (acc >= FIX) { fm.step(FIX, inp, rates, gust); acc -= FIX; }
      if (!fm.crashed && props.hits(fm.pos)) { fm.crashed = true; fm.vel.multiplyScalar(0.1); }
      if (fm.crashed) $('crash').classList.remove('hidden');
    }
    // visuals
    ac.model.position.copy(fm.pos); ac.model.quaternion.copy(fm.q);
    animateModel(ac.model, fm.rpmFrac, dt);
    env.followShadow(fm.pos);
    env.update(now / 1000); terrain.update(now / 1000); veg.update(now / 1000);
    rig.update(dt, fm.pos, fm.q, fm.vel);
    // HUD
    frames++; if (now - fpsT > 500) { $('h-fps').textContent = Math.round((frames * 1000) / (now - fpsT)); fpsT = now; frames = 0; }
    $('h-speed').textContent = Math.round(fm.vel.length() * 3.6);
    $('h-alt').textContent = Math.max(0, fm.agl).toFixed(1);
    $('h-dist').textContent = Math.round(fm.pos.distanceTo(pilotPos));
    $('h-thr').style.height = `${Math.round(inp.thr * 100)}%`;
    $('h-input').textContent = input.active === 'transmitter' ? '송신기' : input.active === 'gamepad' ? '게임패드' : '키보드';
    $('h-cam').textContent = rig.mode === 'pilot' ? '조종사 시점' : rig.mode === 'chase' ? '추적 시점' : '편집 시점';
    const m2 = input.cfg.mode === 2;
    const lx = m2 ? inp.rud : inp.rud, ly = m2 ? inp.thr * 2 - 1 : inp.ele, rx = inp.ail, ry = m2 ? inp.ele : inp.thr * 2 - 1;
    $('st-l').style.transform = `translate(${lx * 22}px, ${-ly * 22}px)`; $('st-r').style.transform = `translate(${rx * 22}px, ${ry * 22}px)`;
    $('s-time').textContent = `${String(Math.floor(fm.time / 60)).padStart(2, '0')}:${String(Math.floor(fm.time % 60)).padStart(2, '0')}`;
    if (usePost) composer.render(); else renderer.render(scene, camera);
    // Terrain materials set up on the very first frame sample a broken shadow map (large false shadow facets).
    // Re-initialising them a few frames later (needsUpdate) fixes it.
    frameNo++; if (frameNo === 2) veg.trees.forEach((t) => (t.castShadow = true));
  }
  requestAnimationFrame(tick);
  const refreshTerrain = () => terrain.group.children.forEach((t) => (t.material.needsUpdate = true));
  for (const ms of [800, 2500, 6000, 15000]) setTimeout(refreshTerrain, ms);
  rig.onModeChange = refreshTerrain;
  window.__sim = { get ac() { return ac; }, input, rig, env, terrain, props, veg, resetAircraft, rw, pilotPos };
}

boot().catch((e) => { console.error(e); setLoad('오류: ' + e.message, 0); });
