// Aircraft visual models. 'procedural' builds an F3A-pattern-style airframe from primitives sized by the params;
// 'gltf' loads a file. Returns a THREE.Group whose +x is nose, +y up, +z right wing, origin at CG.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const val = (p) => (p && typeof p === 'object' && 'value' in p ? p.value : p);

function mat(color, rough = 0.35) {
  return new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: 0.05, clearcoat: 0.9, clearcoatRoughness: 0.15, envMapIntensity: 1.2 });
}

/** Tapered wing panel: root chord cr, tip chord ct, half-span s, thickness t. Extends along +z from x-centre. */
function wingPanel(cr, ct, s, t, material, sweepLE = 0) {
  const shapeTop = [];
  // simple airfoil-ish cross-section via extruded box with rounded LE: approximate with a scaled box geometry per span station
  const geo = new THREE.BufferGeometry();
  const N = 10; // chord stations
  const verts = [], idx = [];
  const sect = (z, chord, xLead) => {
    const ring = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N; const x = xLead - u * chord; // from LE back
      const th = t * chord * (1 - Math.pow(2 * u - 1, 2)) * (u < 0.3 ? 0.95 + 0.17 * u : 1); // symmetric thickness distribution
      ring.push([x, th / 2, z], [x, -th / 2, z]);
    }
    return ring;
  };
  const stations = 6;
  const rings = [];
  for (let j = 0; j <= stations; j++) {
    const f = j / stations, z = f * s, chord = cr + (ct - cr) * f, xLead = cr * 0.25 - sweepLE * f - (chord - cr) * 0.25;
    rings.push(sect(z, chord, xLead));
  }
  for (const r of rings) for (const v of r) verts.push(...v);
  const per = rings[0].length;
  for (let j = 0; j < stations; j++) for (let i = 0; i < per - 2; i += 2) {
    const a = j * per + i, b = a + 2, c = a + per, d = c + 2; // top surface
    idx.push(a, c, b, b, c, d);
    const a2 = a + 1, b2 = b + 1, c2 = c + 1, d2 = d + 1; // bottom
    idx.push(a2, b2, c2, b2, d2, c2);
  }
  // tip cap
  const last = stations * per;
  for (let i = 0; i < per - 2; i += 2) idx.push(last + i, last + i + 1, last + i + 2, last + i + 2, last + i + 1, last + i + 3);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, material); m.castShadow = true; m.receiveShadow = true;
  return m;
}

export function buildProcedural(params, spec) {
  const g = params.geometry;
  const b = val(g.wing_span_m), S = val(g.wing_area_m2), L = val(g.length_m);
  const liv = spec.livery || {};
  const base = mat(liv.base || '#f2f2f2'), accent = mat(liv.accent || '#d7262b'), accent2 = mat(liv.accent2 || '#1b3f9c'), dark = mat(liv.bottom || '#222', 0.5);
  const root = new THREE.Group();
  const cgx = 0; // origin at CG

  // Fuselage: lofted boxes (nose, mid, tail boom) along x. Nose at +x.
  const fus = new THREE.Group();
  // smooth lathed body: profile (x along fuselage, r radius), nose at +x
  const prof = [[0.5, 0.012], [0.47, 0.04], [0.42, 0.055], [0.34, 0.064], [0.22, 0.07], [0.08, 0.07], [-0.06, 0.067], [-0.2, 0.058], [-0.36, 0.045], [-0.52, 0.032], [-0.68, 0.02], [-0.8, 0.012], [-0.82, 0.004]];
  const lathe = new THREE.LatheGeometry(prof.map(([x, r]) => new THREE.Vector2(r, x)), 28);
  lathe.rotateZ(-Math.PI / 2); // axis y -> x
  lathe.scale(1, 1.2, 0.95); // slightly taller than wide, like a pattern fuselage
  const body = new THREE.Mesh(lathe, base); fus.add(body);
  // cheek/turtle-deck accent line
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.06), accent2); deck.position.set(-0.2, 0.06, 0); deck.scale.set(1, 1, 1); fus.add(deck);
  const belly = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.03, 0.05), accent); belly.position.set(0.1, -0.07, 0); fus.add(belly);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.09, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x334455, roughness: 0.1, metalness: 0.2, transmission: 0.3, transparent: true, opacity: 0.85 }));
  canopy.scale.set(2.2, 0.9, 0.62); canopy.position.set(0.04, 0.07, 0); fus.add(canopy);
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.0225, 0.07, 16), accent); spinner.rotation.z = -Math.PI / 2; spinner.position.x = 0.5; fus.add(spinner);
  fus.children.forEach((c) => { c.castShadow = true; c.receiveShadow = true; });
  root.add(fus);

  // Wing: pattern planform: root chord from S and span, taper 0.6
  const cr = (2 * S / b) / (1 + 0.6), ct = cr * 0.6;
  const wingR = wingPanel(cr, ct, b / 2, 0.13, base, 0.04); wingR.position.set(cgx + cr * 0.05, -0.01, 0);
  const wingL = wingR.clone(); wingL.scale.z = -1;
  root.add(wingR, wingL);
  // accent stripes on wing (thin decals)
  for (const sgn of [1, -1]) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(cr * 0.5, 0.004, b * 0.2), sgn > 0 ? accent : accent2);
    st.position.set(cgx - cr * 0.12, 0.012, sgn * b * 0.3); root.add(st);
    const stb = new THREE.Mesh(new THREE.BoxGeometry(cr * 0.5, 0.004, b * 0.2), dark);
    stb.position.set(cgx - cr * 0.12, -0.016, sgn * b * 0.3); root.add(stb);
  }
  // Tail
  const hs = wingPanel(0.17, 0.11, 0.23, 0.1, accent2, 0.03); hs.position.set(-0.72, 0.01, 0); const hsL = hs.clone(); hsL.scale.z = -1; root.add(hs, hsL);
  const vs = wingPanel(0.2, 0.09, 0.2, 0.1, accent, 0.09); vs.rotation.x = -Math.PI / 2; vs.position.set(-0.7, 0.02, 0); root.add(vs);
  // Gear
  const legMat = mat('#111', 0.6);
  for (const sgn of [1, -1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.17, 0.008), legMat); leg.position.set(0.06, -0.1, sgn * 0.08); leg.rotation.x = sgn * 0.35; root.add(leg);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 14), legMat); wheel.rotation.x = Math.PI / 2; wheel.position.set(0.06, -0.185, sgn * 0.115); root.add(wheel);
    const pant = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 8), accent); pant.scale.set(1.5, 1, 0.5); pant.position.set(0.06, -0.165, sgn * 0.11); root.add(pant);
  }
  const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.01, 10), legMat); tw.rotation.x = Math.PI / 2; tw.position.set(-0.78, -0.07, 0); root.add(tw);
  // Prop disc (spinning blur) + static blades
  const prop = new THREE.Group(); prop.position.x = 0.47;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.3, 0.022), legMat); prop.add(blade);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.152, 32), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.0, side: THREE.DoubleSide })); disc.rotation.y = Math.PI / 2; prop.add(disc);
  root.add(prop);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.userData.prop = prop; root.userData.propDisc = disc; root.userData.propBlade = blade;
  root.userData.surfaces = {}; // control surface animation hooks (added later for glTF models)
  return root;
}

export async function loadModel(params, spec) {
  if (spec.type === 'gltf') {
    const gltf = await new GLTFLoader().loadAsync(spec.url);
    const g = gltf.scene;
    const upgraded = new Map();
    g.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      // 도장면: 클리어코트가 있는 물리 재질로 승격 (버텍스 컬러 도색 유지)
      const m0 = o.material;
      if (m0 && m0.isMeshStandardMaterial && !m0.transparent) {
        if (!upgraded.has(m0)) {
          const pm = new THREE.MeshPhysicalMaterial({ color: m0.color, map: m0.map, vertexColors: m0.vertexColors, metalness: m0.metalness, roughness: m0.roughness, side: m0.side, name: m0.name });
          pm.clearcoat = 0.7; pm.clearcoatRoughness = 0.12; pm.envMapIntensity = 1.2; pm.roughness = Math.max(0.25, m0.roughness);
          upgraded.set(m0, pm);
        }
        o.material = upgraded.get(m0);
      } else if (m0 && m0.transparent) { m0.depthWrite = false; m0.envMapIntensity = 1.5; }
    });
    // 좌표계 맞춤: 래퍼 그룹에 회전/오프셋/스케일 적용 (부품 로컬축은 그대로 유지)
    const wrap = new THREE.Group(); wrap.add(g);
    if (spec.rotation_deg) g.rotation.set(...spec.rotation_deg.map((d) => (d * Math.PI) / 180));
    if (spec.offset) g.position.set(...spec.offset);
    if (spec.scale) g.scale.setScalar(spec.scale);
    const P = spec.parts || {};
    const find = (n) => (n ? g.getObjectByName(n) : null);
    wrap.userData.prop = find(P.prop || 'prop');
    wrap.userData.surfaces = { ail_l: find(P.ail_l || 'ail_l'), ail_r: find(P.ail_r || 'ail_r'), elev: find(P.elev || 'elev'), rud: find(P.rud || 'rud') };
    wrap.userData.wheels = (P.wheels || ['wheel_l', 'wheel_r']).map(find).filter(Boolean);
    // 프롭 블러 디스크 (회전수 높을 때 반투명)
    if (wrap.userData.prop) {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.15, 32), new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
      disc.position.z = 0.012; wrap.userData.prop.add(disc); wrap.userData.propDisc = disc;
    }
    return wrap;
  }
  return buildProcedural(params, spec);
}

/** Per-frame visual update: prop spin/blur, control surfaces, wheels. */
export function animateModel(model, rpmFrac, dt, inp, rates, speed) {
  const u = model.userData; const p = u.prop; if (!p) return;
  if (u.propBlade) { // procedural model: prop axis = x
    p.rotation.x += rpmFrac * 300 * dt;
    u.propDisc.material.opacity = Math.min(0.35, rpmFrac * 0.5);
    u.propBlade.visible = rpmFrac < 0.15;
    return;
  }
  // glTF model: prop spins about its local z (glTF nose axis)
  p.rotation.z += rpmFrac * 300 * dt;
  if (u.propDisc) u.propDisc.material.opacity = Math.min(0.3, Math.max(0, rpmFrac - 0.1) * 0.5);
  if (inp && rates && u.surfaces) {
    const d2r = Math.PI / 180;
    const a = inp.ail * (rates.ail || 15) * d2r, e = inp.ele * (rates.ele || 15) * d2r, r = inp.rud * (rates.rud || 30) * d2r;
    const S = u.surfaces;
    if (S.ail_r) S.ail_r.rotation.x = a;      // 오른쪽 에일러론 뒷전 위로 = 우측 롤
    if (S.ail_l) S.ail_l.rotation.x = -a;
    if (S.elev) S.elev.rotation.x = e;         // 뒷전 위로 = 기수 들림
    if (S.rud) S.rud.rotation.y = r;           // 뒷전 오른쪽 = 우측 요
  }
  if (u.wheels && speed !== undefined) for (const w of u.wheels) w.rotation.x -= (speed / 0.028) * dt;
}
