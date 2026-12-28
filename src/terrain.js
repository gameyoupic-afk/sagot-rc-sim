// Terrain: Terrarium elevation tiles (AWS) + Esri World Imagery, quadtree of tile meshes in the local frame.
// Zoom per ring: innerZoom within innerRadius, midZoom to radius, outerZoom beyond (to radius*1.3).
import * as THREE from 'three';
import { tileAt, tileBounds } from './geo.js';

const ELEV_URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const IMG_URL = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
const CACHE = 'sagot-tiles-v1';

async function cachedFetch(url) {
  if (!('caches' in window)) return fetch(url);
  const cache = await caches.open(CACHE);
  const hit = await cache.match(url);
  if (hit) return hit;
  const res = await fetch(url, { mode: 'cors' });
  if (res.ok) cache.put(url, res.clone()).catch(() => {});
  return res;
}

async function loadBitmap(url) {
  const res = await cachedFetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return createImageBitmap(await res.blob());
}

/** Elevation field: one mosaic of Terrarium tiles at a fixed zoom covering the area. */
export class Elevation {
  constructor(frame, centerLat, centerLon, halfSize, zoom) {
    this.frame = frame;
    this.zoom = zoom;
    const n = 2 ** zoom;
    // tile range covering the square
    const dLat = halfSize / frame.ky, dLon = halfSize / frame.kx;
    const t0 = tileAt(centerLat + dLat, centerLon - dLon, zoom);
    const t1 = tileAt(centerLat - dLat, centerLon + dLon, zoom);
    this.x0 = t0.x; this.y0 = t0.y; this.nx = t1.x - t0.x + 1; this.ny = t1.y - t0.y + 1;
    this.w = this.nx * 256; this.h = this.ny * 256;
    this.data = new Float32Array(this.w * this.h);
    const b0 = tileBounds(this.x0, this.y0, zoom), b1 = tileBounds(this.x0 + this.nx - 1, this.y0 + this.ny - 1, zoom);
    this.west = b0.west; this.north = b0.north; this.east = b1.east; this.south = b1.south;
    this.n = n;
    this.min = 0; this.max = 0;
  }
  async load(onProgress) {
    const jobs = [];
    let done = 0, total = this.nx * this.ny;
    for (let j = 0; j < this.ny; j++) for (let i = 0; i < this.nx; i++) {
      jobs.push(loadBitmap(ELEV_URL(this.zoom, this.x0 + i, this.y0 + j)).then((bmp) => {
        const c = new OffscreenCanvas(256, 256); const g = c.getContext('2d');
        g.drawImage(bmp, 0, 0); const px = g.getImageData(0, 0, 256, 256).data;
        for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
          const k = (y * 256 + x) * 4;
          let h = px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768;
          if (h < 0) h = 0; // sea: clamp to 0 (coast)
          this.data[(j * 256 + y) * this.w + i * 256 + x] = h;
        }
        done++; onProgress && onProgress(done / total);
      }).catch((e) => { console.warn('elev tile failed', e); done++; onProgress && onProgress(done / total); }));
    }
    await Promise.all(jobs);
    let mn = 1e9, mx = -1e9; for (const v of this.data) { if (v < mn) mn = v; if (v > mx) mx = v; }
    this.min = mn; this.max = mx;
  }
  /** Bilinear height at lat/lon (metres). */
  heightAtLatLon(lat, lon) {
    const u = ((lon - this.west) / (this.east - this.west)) * this.w - 0.5;
    // mercator y
    const my = (l) => Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360));
    const v = ((my(this.north) - my(lat)) / (my(this.north) - my(this.south))) * this.h - 0.5;
    const x0 = Math.max(0, Math.min(this.w - 2, Math.floor(u))), y0 = Math.max(0, Math.min(this.h - 2, Math.floor(v)));
    const fx = Math.max(0, Math.min(1, u - x0)), fy = Math.max(0, Math.min(1, v - y0));
    const d = this.data, w = this.w;
    const a = d[y0 * w + x0], b = d[y0 * w + x0 + 1], c = d[(y0 + 1) * w + x0], e = d[(y0 + 1) * w + x0 + 1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
  }
  /** Height at scene x,z. */
  heightAt(x, z) {
    const ll = this.frame.toLatLon(x, z);
    return this.heightAtLatLon(ll.lat, ll.lon);
  }
}

/** Builds a tile mesh (PlaneGeometry in XZ) with heights from elevation and imagery texture. */
function buildTile(frame, elev, x, y, z, segs, material) {
  const b = tileBounds(x, y, z);
  const nw = frame.toLocal(b.north, b.west), se = frame.toLocal(b.south, b.east);
  const w = se.x - nw.x, h = se.z - nw.z;
  const geo = new THREE.PlaneGeometry(w, h, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const cx = (nw.x + se.x) / 2, cz = (nw.z + se.z) / 2;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i) + cx, pz = pos.getZ(i) + cz;
    pos.setY(i, elev.heightAt(px, pz));
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(cx, 0, cz);
  mesh.receiveShadow = true;
  mesh.userData.tile = { x, y, z };
  return mesh;
}

/** Shader patch: blend tiled detail (grass/dirt noise + normal) near the camera over the satellite colour. */
function makeTileMaterial(detail, detailNormal, near) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: detail };
    shader.uniforms.uDetailN = { value: detailNormal };
    shader.uniforms.uNear = { value: near };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform sampler2D uDetail;\nuniform sampler2D uDetailN;\nuniform float uNear;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float dist = distance(vWPos, cameraPosition);
        float f = 1.0 - smoothstep(uNear * 0.5, uNear, dist);
        if (f > 0.001) {
          vec3 d1 = texture2D(uDetail, vWPos.xz * 0.35).rgb;
          vec3 d2 = texture2D(uDetail, vWPos.xz * 0.06).rgb;
          float lum = (d1.r * 0.6 + d2.r * 0.4);
          diffuseColor.rgb *= mix(1.0, 0.55 + lum * 0.9, f);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float dist2 = distance(vWPos, cameraPosition);
          float f2 = 1.0 - smoothstep(uNear * 0.5, uNear, dist2);
          if (f2 > 0.001) {
            vec3 n1 = texture2D(uDetailN, vWPos.xz * 0.35).xyz * 2.0 - 1.0;
            vec3 n2 = texture2D(uDetailN, vWPos.xz * 0.06).xyz * 2.0 - 1.0;
            vec3 dn = normalize(vec3(n1.x + n2.x * 0.5, 3.0, n1.y + n2.y * 0.5));
            normal = normalize(mix(normal, normalize(vec3(normal.x + dn.x * 0.6, normal.y, normal.z + dn.z * 0.6)), f2));
          }
        }`);
  };
  return mat;
}

/** Procedural grass/dirt detail textures (albedo-lum + normal), generated on a canvas. */
function makeDetailTextures() {
  const N = 256;
  const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
  const img = g.createImageData(N, N); const d = img.data;
  const h = new Float32Array(N * N);
  // value noise, 3 octaves
  const rnd = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const smooth = (x, y, p) => { const xi = Math.floor(x / p) % (N / p), yi = Math.floor(y / p) % (N / p); const fx = (x % p) / p, fy = (y % p) / p; const n = N / p;
    const a = rnd(xi, yi), b = rnd((xi + 1) % n, yi), cc = rnd(xi, (yi + 1) % n), e = rnd((xi + 1) % n, (yi + 1) % n);
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); return (a * (1 - sx) + b * sx) * (1 - sy) + (cc * (1 - sx) + e * sx) * sy; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = smooth(x, y, 64) * 0.5 + smooth(x, y, 16) * 0.3 + smooth(x, y, 4) * 0.2;
    h[y * N + x] = v;
    const k = (y * N + x) * 4; const l = Math.floor(90 + v * 165); d[k] = l; d[k + 1] = l; d[k + 2] = l; d[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const albedo = new THREE.CanvasTexture(c); albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping; albedo.colorSpace = THREE.NoColorSpace;
  const cn = document.createElement('canvas'); cn.width = cn.height = N; const gn = cn.getContext('2d');
  const imn = gn.createImageData(N, N); const dn = imn.data;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)], dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
    const k = (y * N + x) * 4; dn[k] = Math.floor(128 - dx * 400); dn[k + 1] = Math.floor(128 - dy * 400); dn[k + 2] = 255; dn[k + 3] = 255;
  }
  gn.putImageData(imn, 0, 0);
  const normal = new THREE.CanvasTexture(cn); normal.wrapS = normal.wrapT = THREE.RepeatWrapping; normal.colorSpace = THREE.NoColorSpace;
  return { albedo, normal };
}

export class Terrain {
  /**
   * @param {LocalFrame} frame
   * @param {object} site  data/site/*.json
   */
  constructor(frame, site, renderer) {
    this.frame = frame; this.site = site; this.renderer = renderer;
    this.group = new THREE.Group(); this.group.name = 'terrain';
    this.elev = null;
    this.tiles = new Map();
    const det = makeDetailTextures();
    this.material = makeTileMaterial(det.albedo, det.normal, 120);
    this.loaded = 0; this.total = 0;
  }

  async load(onProgress) {
    const { pilot, radius_m, imagery } = this.site;
    const half = radius_m * 1.4;
    this.elev = new Elevation(this.frame, pilot.lat, pilot.lon, half, imagery.outerZoom);
    await this.elev.load((p) => onProgress && onProgress('표고', p));
    // Quadtree: iterate outerZoom tiles, subdivide by distance.
    const plan = [];
    const dLat = half / this.frame.ky, dLon = half / this.frame.kx;
    const t0 = tileAt(pilot.lat + dLat, pilot.lon - dLon, imagery.outerZoom);
    const t1 = tileAt(pilot.lat - dLat, pilot.lon + dLon, imagery.outerZoom);
    const distToTile = (x, y, z) => {
      const b = tileBounds(x, y, z); const nw = this.frame.toLocal(b.north, b.west), se = this.frame.toLocal(b.south, b.east);
      const cx = Math.max(nw.x, Math.min(se.x, 0)), cz = Math.max(nw.z, Math.min(se.z, 0));
      return Math.hypot(cx, cz);
    };
    const visit = (x, y, z) => {
      const d = distToTile(x, y, z);
      let target = imagery.outerZoom;
      if (d < radius_m) target = imagery.midZoom;
      if (d < imagery.innerRadius_m) target = imagery.innerZoom;
      if (z >= target) { plan.push({ x, y, z, d }); return; }
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) visit(x * 2 + i, y * 2 + j, z + 1);
    };
    for (let y = t0.y; y <= t1.y; y++) for (let x = t0.x; x <= t1.x; x++) visit(x, y, imagery.outerZoom);
    plan.sort((a, b) => a.d - b.d);
    this.total = plan.length; this.loaded = 0;
    const segsFor = (z) => (z >= 18 ? 8 : z >= 16 ? 16 : 48);
    // Build geometry immediately (grey), textures stream in.
    const loader = new THREE.TextureLoader(); loader.setCrossOrigin('anonymous');
    const queue = plan.slice();
    const worker = async () => {
      while (queue.length) {
        const t = queue.shift();
        const mat = this.material.clone();
        mat.color.set(0x5a6a4a);
        const mesh = buildTile(this.frame, this.elev, t.x, t.y, t.z, segsFor(t.z), mat);
        this.group.add(mesh);
        this.tiles.set(`${t.z}/${t.x}/${t.y}`, mesh);
        try {
          const bmp = await loadBitmap(IMG_URL(t.z, t.x, t.y));
          const tex = new THREE.CanvasTexture(bmp);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
          tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
          mat.map = tex; mat.color.set(0xffffff); mat.needsUpdate = true;
        } catch (e) { console.warn('imagery failed', t, e); }
        this.loaded++; onProgress && onProgress('위성영상', this.loaded / this.total);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
  }

  heightAt(x, z) { return this.elev ? this.elev.heightAt(x, z) : 0; }
}
