// Sky, sun, environment lighting, fog. Sun position from local time (approximate solar model).
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

export class Environment {
  constructor(scene, renderer, lat, lon) {
    this.scene = scene; this.renderer = renderer; this.lat = lat; this.lon = lon;
    this.sky = new Sky(); this.sky.scale.setScalar(20000); scene.add(this.sky);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 3; u.rayleigh.value = 1.1; u.mieCoefficient.value = 0.003; u.mieDirectionalG.value = 0.8;

    this.sun = new THREE.DirectionalLight(0xffffff, 3.0);
    this.sun.castShadow = true;
    const s = this.sun.shadow; s.mapSize.set(4096, 4096); s.bias = -0.0004; s.normalBias = 0.05;
    const cam = s.camera; cam.near = 1; cam.far = 1200; cam.left = cam.bottom = -260; cam.right = cam.top = 260;
    scene.add(this.sun); scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x55603a, 0.6); scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(0xc9d6e2, 0.00013);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.setTime(14.0); // 14:00 default
  }

  /** hours: local solar-ish time 0..24, day of year approx. */
  setTime(hours, dayOfYear = 150) {
    this.hours = hours;
    const decl = 23.44 * Math.sin(((2 * Math.PI) / 365) * (dayOfYear - 81)) * (Math.PI / 180);
    const ha = ((hours - 12) * 15) * (Math.PI / 180);
    const lat = this.lat * (Math.PI / 180);
    const sinEl = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
    const el = Math.asin(sinEl);
    const cosAz = (Math.sin(decl) - Math.sin(lat) * sinEl) / (Math.cos(lat) * Math.cos(el));
    let az = Math.acos(Math.max(-1, Math.min(1, cosAz))); if (ha > 0) az = 2 * Math.PI - az; // from north, clockwise
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    this.sunDir = dir;
    this.sky.material.uniforms.sunPosition.value.copy(dir);
    this.sun.position.copy(dir).multiplyScalar(600);
    const e = Math.max(0, Math.sin(el));
    this.sun.intensity = 0.3 + 3.2 * Math.pow(e, 0.6);
    this.sun.color.setHSL(0.09, 0.5, 0.5 + 0.5 * Math.min(1, e * 3)).lerp(new THREE.Color(0xffffff), Math.min(1, e * 2));
    this.hemi.intensity = 0.25 + 0.5 * e;
    this.scene.fog.color.setRGB(0.72 + 0.1 * e, 0.78 + 0.08 * e, 0.86);
    // environment map from sky for PBR reflections
    this.envScene.add(this.sky);
    const rt = this.pmrem.fromScene(this.envScene, 0, 1, 20000);
    this.scene.add(this.sky);
    if (this.scene.environment) this.scene.environment.dispose();
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.5;
  }

  /** Keep the shadow frustum centred on the aircraft so ground shadows stay crisp. */
  followShadow(target) {
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(this.sunDir, 600);
  }
}
