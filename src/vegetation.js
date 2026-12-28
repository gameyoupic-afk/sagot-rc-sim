// Vegetation: instanced grass tufts near the pilot and instanced trees placed from imagery colour (dark green = forest).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };

function grassTexture() {
  const W = 128, H = 128; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  for (let i = 0; i < 26; i++) {
    const x0 = 8 + Math.random() * (W - 16), h = 50 + Math.random() * 70, lean = (Math.random() - 0.5) * 40, w = 2 + Math.random() * 3;
    const shade = 70 + Math.random() * 70;
    const s = Math.floor(shade + 90); g.strokeStyle = `rgb(${s},${s},${s})`; g.lineWidth = w; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x0, H); g.quadraticCurveTo(x0 + lean * 0.3, H - h * 0.6, x0 + lean, H - h); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

function windMaterial(base) {
  base.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 }; shader.uniforms.uFadeStart = { value: 45 }; shader.uniforms.uFadeEnd = { value: 110 }; base.userData.shader = shader;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uFadeStart; uniform float uFadeEnd;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec4 wp = instanceMatrix * vec4(position, 1.0);
          float sway = sin(uTime * 1.7 + wp.x * 0.35 + wp.z * 0.21) * 0.5 + sin(uTime * 2.9 + wp.z * 0.5) * 0.25;
          float k = max(0.0, uv.y);
          transformed.x += sway * 0.12 * k * k;
          transformed.z += sway * 0.05 * k * k;
          float dcam = distance(wp.xyz, cameraPosition);
          float fade = 1.0 - smoothstep(uFadeStart, uFadeEnd, dcam);
          transformed.y *= fade; // shrink into the ground with distance
        }`);
  };
  return base;
}

export class Vegetation {
  constructor(scene, terrain, site, runway) {
    this.scene = scene; this.terrain = terrain; this.site = site; this.rw = runway;
    this.group = new THREE.Group(); this.group.name = 'vegetation'; scene.add(this.group);
    this.materials = [];
  }

  /** Distance from point to the runway centre line segment, metres. */
  runwayDist(x, z) {
    const a = this.rw.start, b = this.rw.end; const abx = b.x - a.x, abz = b.z - a.z; const l2 = abx * abx + abz * abz;
    let t = ((x - a.x) * abx + (z - a.z) * abz) / l2; t = Math.max(0, Math.min(1, t));
    return Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t));
  }

  build(opts = {}) {
    this.buildGrass(opts.grassRadius ?? 140, opts.grassDensity ?? 1.0);
    this.buildTrees(opts.treeRadius ?? 1600, opts.treeMax ?? 24000);
  }

  buildGrass(radius, density) {
    const T = this.terrain;
    const quad = new THREE.PlaneGeometry(0.42, 0.32); quad.translate(0, 0.155, 0);
    const q2 = quad.clone().rotateY(Math.PI / 2);
    const q3 = quad.clone().rotateY(Math.PI / 4), q4 = quad.clone().rotateY(-Math.PI / 4);
    const geo = mergeGeometries([quad, q2, q3, q4]);
    const mat = windMaterial(new THREE.MeshStandardMaterial({ map: grassTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 }));
    this.materials.push(mat);
    const pts = [];
    const step = 0.95 / Math.sqrt(density);
    for (let z = -radius; z <= radius; z += step) for (let x = -radius; x <= radius; x += step) {
      const jx = x + (hash(x, z) - 0.5) * step, jz = z + (hash(z, x) - 0.5) * step;
      const d = Math.hypot(jx, jz); if (d > radius) continue;
      if (this.runwayDist(jx, jz) < (this.rw.width || 8) / 2 + 1.2) continue;
      if (d < 1.2) continue; // pilot spot
      const c = T.colorAt(jx, jz); if (!c) continue;
      const [r, g, b] = c; const lum = (r + g + b) / 3;
      const green = g - Math.max(r, b);
      if (lum > 165 || lum < 40) continue; // bare/asphalt/water
      const p = green > 4 ? 1 : green > -14 ? 0.55 : 0.12; // dense on green, sparse on dry fields
      if (hash(jx * 3.1, jz * 7.7) > p * Math.min(1, 1.6 - d / radius)) continue;
      pts.push({ x: jx, z: jz, c, s: 0.6 + hash(jz, jx * 2) * 0.7 });
    }
    const mesh = new THREE.InstancedMesh(geo, mat, pts.length);
    const m = new THREE.Matrix4(), col = new THREE.Color();
    pts.forEach((p, i) => {
      const y = T.heightAt(p.x, p.z);
      m.makeRotationY(hash(p.x, p.z) * Math.PI).setPosition(p.x, y - 0.02, p.z); m.scale(new THREE.Vector3(p.s, p.s, p.s));
      mesh.setMatrixAt(i, m);
      // tint toward the imagery colour so grass matches the ground
      col.setRGB(p.c[0] / 255, p.c[1] / 255, p.c[2] / 255).convertSRGBToLinear();
      const hsl = {}; col.getHSL(hsl); col.setHSL(hsl.h + (hash(p.x, p.z) - 0.5) * 0.03, Math.min(1, hsl.s * 1.15 + 0.08), Math.min(0.5, hsl.l * 1.25 + 0.06));
      mesh.setColorAt(i, col);
    });
    mesh.receiveShadow = true; mesh.castShadow = false; mesh.frustumCulled = false;
    this.group.add(mesh); this.grass = mesh;
    return pts.length;
  }

  buildTrees(radius, max) {
    const T = this.terrain;
    // geometry: trunk + 3 stacked cones, merged; foliage uses vertex colours so one material suffices
    const trunk = new THREE.CylinderGeometry(0.12, 0.22, 1.6, 6); trunk.translate(0, 0.8, 0);
    const c1 = new THREE.ConeGeometry(1.9, 3.2, 7); c1.translate(0, 2.6, 0);
    const c2 = new THREE.ConeGeometry(1.5, 2.8, 7); c2.translate(0, 4.2, 0);
    const c3 = new THREE.ConeGeometry(1.0, 2.4, 7); c3.translate(0, 5.6, 0);
    const paint = (g, r, gg, b) => { const n = g.attributes.position.count; const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = r; a[i * 3 + 1] = gg; a[i * 3 + 2] = b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); };
    paint(trunk, 0.30, 0.2, 0.13); paint(c1, 0.95, 0.95, 0.95); paint(c2, 1.0, 1.0, 1.0); paint(c3, 1.05, 1.05, 1.05);
    const geo = mergeGeometries([trunk, c1, c2, c3].map((g) => g.toNonIndexed()));
    // broadleaf variant: trunk + 2 squashed spheres
    const s1 = new THREE.IcosahedronGeometry(2.0, 1); s1.scale(1, 0.8, 1); s1.translate(0, 3.4, 0);
    const s2 = new THREE.IcosahedronGeometry(1.4, 1); s2.translate(0.6, 4.6, 0.3);
    const trunk2 = trunk.clone(); trunk2.scale(1.2, 1.6, 1.2);
    paint(trunk2, 0.30, 0.2, 0.13); paint(s1, 0.95, 0.95, 0.95); paint(s2, 1.05, 1.05, 1.05);
    const geoB = mergeGeometries([trunk2, s1, s2].map((g) => (g.index ? g.toNonIndexed() : g)));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, flatShading: true });
    const pts = [];
    const step = 5.5;
    for (let z = -radius; z <= radius; z += step) for (let x = -radius; x <= radius; x += step) {
      const jx = x + (hash(x + 9, z) - 0.5) * step, jz = z + (hash(z, x + 9) - 0.5) * step;
      const d = Math.hypot(jx, jz); if (d > radius) continue;
      if (this.runwayDist(jx, jz) < 22) continue;
      if (d < 40) continue;
      const c = T.colorAt(jx, jz); if (!c) continue;
      const [r, g, b] = c; const lum = (r + g + b) / 3;
      const green = g - Math.max(r, b);
      // forest canopy in orthoimagery: darkish and clearly green
      if (!(green > 6 && lum < 108 && lum > 28)) continue;
      const p = 0.62 * (lum < 85 ? 1 : 0.6);
      if (hash(jx * 1.7, jz * 2.3) > p) continue;
      pts.push({ x: jx, z: jz, c, s: 0.9 + hash(jz * 5, jx) * 1.1, kind: hash(jx * 0.3, jz * 0.9) < 0.45 ? 1 : 0 });
      if (pts.length >= max) break;
    }
    const conif = pts.filter((p) => p.kind === 0), broad = pts.filter((p) => p.kind === 1);
    const make = (g, list) => {
      const mesh = new THREE.InstancedMesh(g, mat, Math.max(1, list.length));
      const m = new THREE.Matrix4(), col = new THREE.Color();
      list.forEach((p, i) => {
        const y = T.heightAt(p.x, p.z);
        m.makeRotationY(hash(p.x, p.z) * 6.28).setPosition(p.x, y - 0.1, p.z); m.scale(new THREE.Vector3(p.s, p.s * (0.9 + hash(p.x, p.z + 1) * 0.5), p.s));
        mesh.setMatrixAt(i, m);
        col.setRGB(p.c[0] / 255, p.c[1] / 255, p.c[2] / 255).convertSRGBToLinear();
        const hsl = {}; col.getHSL(hsl); const vh = hash(p.x * 1.3, p.z * 0.7); col.setHSL(0.25 + (hsl.h - 0.25) * 0.4 + (vh - 0.5) * 0.05, Math.min(0.6, hsl.s * 0.7 + 0.2), 0.10 + Math.min(0.1, hsl.l * 0.4) + vh * 0.07);
        mesh.setColorAt(i, col);
      });
      mesh.count = list.length; mesh.castShadow = false; mesh.receiveShadow = true; // castShadow enabled after the first frame (see main.js): the very first shadow pass renders garbage otherwise
      mesh.computeBoundingSphere();
      this.group.add(mesh); return mesh;
    };
    this.trees = [make(geo, conif), make(geoB, broad)];
    return pts.length;
  }

  update(t) { for (const m of this.materials) { const s = m.userData.shader; if (s) s.uniforms.uTime.value = t; } }
}
