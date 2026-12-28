// Runway decal: a thin strip draped slightly above the terrain between two lat/lon ends, with a procedural asphalt texture.
import * as THREE from 'three';

function asphaltTexture() {
  const N = 512; const c = document.createElement('canvas'); c.width = N; c.height = N; const g = c.getContext('2d');
  g.fillStyle = '#6b6b66'; g.fillRect(0, 0, N, N);
  const img = g.getImageData(0, 0, N, N); const d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 36; d[i] += n; d[i + 1] += n; d[i + 2] += n - 4; }
  g.putImageData(img, 0, 0);
  // centre dashes along v (texture repeats along the runway length)
  g.fillStyle = '#e8e4d8'; for (let y = 0; y < N; y += 128) g.fillRect(N / 2 - 6, y + 20, 12, 70);
  // edge lines
  g.fillRect(8, 0, 6, N); g.fillRect(N - 14, 0, 6, N);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function buildRunway(frame, terrain, rw) {
  const a = frame.toLocal(rw.sw.lat, rw.sw.lon), b = frame.toLocal(rw.ne.lat, rw.ne.lon);
  const dx = b.x - a.x, dz = b.z - a.z; const len = Math.hypot(dx, dz); const w = rw.width || 8;
  const segs = Math.ceil(len / 4);
  const geo = new THREE.PlaneGeometry(w, len, 2, segs); geo.rotateX(-Math.PI / 2);
  const ang = Math.atan2(dx, dz); // rotation about y so local +z (length) points from a to b
  const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
  const pos = geo.attributes.position;
  const rot = new THREE.Matrix4().makeRotationY(ang);
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3(pos.getX(i), 0, pos.getZ(i)).applyMatrix4(rot);
    pos.setXYZ(i, v.x, terrain.heightAt(v.x + cx, v.z + cz) + 0.06, v.z);
  }
  geo.computeVertexNormals();
  const tex = asphaltTexture(); tex.repeat.set(1, len / 12);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(geo, mat); mesh.position.set(cx, 0, cz); mesh.receiveShadow = true; mesh.name = 'runway';
  return { mesh, center: new THREE.Vector3(cx, 0, cz), heading: (Math.atan2(dx, -dz) + 2 * Math.PI) % (2 * Math.PI), length: len, start: new THREE.Vector3(a.x, 0, a.z), end: new THREE.Vector3(b.x, 0, b.z) };
}
