// Scene props (parked cars, cones...) from data/scene/objects.json, plus an in-browser editor (E key).
import * as THREE from 'three';

function carMesh(color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.55, 1.8), new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, metalness: 0.3, clearcoat: 0.8 }));
  body.position.y = 0.55; g.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.6, 1.65), new THREE.MeshPhysicalMaterial({ color: 0x1a2430, roughness: 0.15, metalness: 0.4 }));
  cabin.position.set(-0.2, 1.1, 0); g.add(cabin);
  const wm = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
  for (const [x, z] of [[1.4, 0.95], [1.4, -0.95], [-1.4, 0.95], [-1.4, -0.95]]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 16), wm); w.rotation.x = Math.PI / 2; w.position.set(x, 0.32, z); g.add(w);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
function coneMesh() {
  const m = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.5, 12), new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.7 }));
  m.position.y = 0.25; m.castShadow = true; return m;
}
function containerMesh(color) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(6, 2.6, 2.4), new THREE.MeshStandardMaterial({ color: color || 0x3f5a8a, roughness: 0.8, metalness: 0.3 }));
  m.position.y = 1.3; m.castShadow = true; m.receiveShadow = true; return m;
}
function treeMesh() {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 2.5, 8), new THREE.MeshStandardMaterial({ color: 0x5a3b22, roughness: 0.9 })); trunk.position.y = 1.25; g.add(trunk);
  const crown = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 8), new THREE.MeshStandardMaterial({ color: 0x2f5a25, roughness: 0.95 })); crown.position.y = 4; crown.scale.y = 1.3; g.add(crown);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

export const PROP_TYPES = {
  car: { label: '승용차', build: (o) => carMesh(o.color || '#cccccc') },
  cone: { label: '러버콘', build: () => coneMesh() },
  container: { label: '컨테이너', build: (o) => containerMesh(o.color) },
  tree: { label: '나무', build: () => treeMesh() },
};

export class Props {
  constructor(scene, frame, terrain) {
    this.scene = scene; this.frame = frame; this.terrain = terrain;
    this.group = new THREE.Group(); this.group.name = 'props'; scene.add(this.group);
    this.items = []; // {data, mesh}
  }
  async load(url) {
    const res = await fetch(url, { cache: 'no-cache' });
    const json = await res.json();
    this.setAll(json.objects || []);
  }
  setAll(list) {
    for (const it of this.items) this.group.remove(it.mesh);
    this.items = [];
    for (const o of list) this.add(o);
  }
  add(o) {
    const t = PROP_TYPES[o.type]; if (!t) return null;
    const mesh = t.build(o);
    const it = { data: { ...o }, mesh };
    this.place(it);
    this.group.add(mesh); this.items.push(it);
    return it;
  }
  place(it) {
    const p = this.frame.toLocal(it.data.lat, it.data.lon);
    it.mesh.position.set(p.x, this.terrain.heightAt(p.x, p.z), p.z);
    it.mesh.rotation.y = -(it.data.heading || 0) * Math.PI / 180 + Math.PI / 2;
  }
  moveTo(it, x, z) { const ll = this.frame.toLatLon(x, z); it.data.lat = +ll.lat.toFixed(7); it.data.lon = +ll.lon.toFixed(7); this.place(it); }
  rotate(it, deg) { it.data.heading = ((it.data.heading || 0) + deg + 360) % 360; this.place(it); }
  remove(it) { this.group.remove(it.mesh); this.items = this.items.filter((x) => x !== it); }
  exportJSON() {
    return JSON.stringify({ _comment: '활주로 주변 가변 조형물. 브라우저에서 E 키로 편집 모드 → 내보내기 → 이 파일에 붙여넣기. 좌표는 위경도, heading은 북 기준 시계방향 도.', objects: this.items.map((i) => i.data) }, null, 2);
  }
  /** Collision check for the aircraft: returns true if point is inside any prop's rough box. */
  hits(pos) {
    for (const it of this.items) {
      const m = it.mesh; const d = pos.clone().sub(m.position);
      const r = it.data.type === 'car' ? 2.3 : it.data.type === 'container' ? 3.2 : it.data.type === 'tree' ? 2.2 : 0.3;
      const h = it.data.type === 'car' ? 1.5 : it.data.type === 'container' ? 2.6 : it.data.type === 'tree' ? 6.5 : 0.5;
      if (Math.abs(d.x) < r && Math.abs(d.z) < r && d.y > -0.2 && d.y < h) return true;
    }
    return false;
  }
}

/** Editor: click to place/select, drag to move, Q/E rotate, Delete remove, export to textarea. */
export class PropEditor {
  constructor(props, camera, dom, terrain, ui) {
    this.props = props; this.camera = camera; this.dom = dom; this.terrain = terrain; this.ui = ui;
    this.enabled = false; this.selected = null; this.type = 'car'; this.color = '#cccccc';
    this.ray = new THREE.Raycaster(); this.mouse = new THREE.Vector2(); this.dragging = false;
    this.marker = new THREE.Mesh(new THREE.RingGeometry(2.4, 2.7, 32), new THREE.MeshBasicMaterial({ color: 0xffd36b, side: THREE.DoubleSide, depthTest: false })); this.marker.rotation.x = -Math.PI / 2; this.marker.visible = false; props.scene.add(this.marker);
    dom.addEventListener('pointerdown', (e) => this.onDown(e));
    dom.addEventListener('pointermove', (e) => this.onMove(e));
    dom.addEventListener('pointerup', () => { this.dragging = false; });
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || !this.selected) return;
      if (e.code === 'KeyQ') this.props.rotate(this.selected, -5);
      if (e.code === 'KeyE' && e.shiftKey) this.props.rotate(this.selected, 5);
      if (e.code === 'Delete' || e.code === 'Backspace') { this.props.remove(this.selected); this.select(null); }
      this.sync();
    });
  }
  setEnabled(v) { this.enabled = v; this.marker.visible = v && !!this.selected; if (!v) this.select(null); this.ui.onEditorToggle(v); }
  select(it) { this.selected = it; this.marker.visible = !!it; this.sync(); }
  sync() { if (this.selected) { this.marker.position.copy(this.selected.mesh.position).add(new THREE.Vector3(0, 0.1, 0)); } this.ui.onSelection(this.selected); }
  groundHit(e) {
    const r = this.dom.getBoundingClientRect();
    this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.mouse, this.camera);
    const hits = this.ray.intersectObjects(this.terrain.group.children, false);
    return hits[0] ? hits[0].point : null;
  }
  onDown(e) {
    if (!this.enabled || e.button !== 0) return;
    // pick prop first
    this.ray.setFromCamera(this.mouse, this.camera);
    const r = this.dom.getBoundingClientRect();
    this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.mouse, this.camera);
    const meshes = this.props.items.map((i) => i.mesh);
    const hit = this.ray.intersectObjects(meshes, true)[0];
    if (hit) {
      let obj = hit.object; while (obj.parent && !meshes.includes(obj)) obj = obj.parent;
      this.select(this.props.items.find((i) => i.mesh === obj)); this.dragging = true; return;
    }
    const p = this.groundHit(e); if (!p) return;
    if (e.shiftKey || !this.selected) {
      const ll = this.props.frame.toLatLon(p.x, p.z);
      const it = this.props.add({ type: this.type, lat: +ll.lat.toFixed(7), lon: +ll.lon.toFixed(7), heading: 0, ...(this.type === 'car' || this.type === 'container' ? { color: this.color } : {}) });
      this.select(it);
    } else this.select(null);
  }
  onMove(e) {
    if (!this.enabled || !this.dragging || !this.selected) return;
    const p = this.groundHit(e); if (!p) return;
    this.props.moveTo(this.selected, p.x, p.z); this.sync();
  }
}
