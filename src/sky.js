// Sky, sun, environment lighting, fog, cloud layer. Sun position from local time (approximate solar model).
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

const CLOUD_VERT = /* glsl */`
  varying vec3 vWorld;
  void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const CLOUD_FRAG = /* glsl */`
  uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uCover; uniform vec3 uFog; uniform float uFogDist;
  varying vec3 vWorld;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 6; i++){ v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return v; }
  void main(){
    vec2 p = vWorld.xz * 0.00045 + vec2(uTime * 0.004, uTime * 0.0015);
    float n = fbm(p);
    float macro = fbm(p * 0.18 + 3.1);
    float v = n * 0.75 + macro * 0.45;
    float th = 1.05 - uCover;
    float d = smoothstep(th, th + 0.14, v);
    if (d < 0.01) discard;
    float n2 = fbm(p + uSunDir.xz * 0.02);
    float lit = clamp(1.0 - (n2 - n) * 6.0, 0.35, 1.0);
    vec3 col = mix(vec3(0.55,0.6,0.7), vec3(1.0), lit) * uSunColor;
    float dist = distance(vWorld.xz, cameraPosition.xz);
    float fog = 1.0 - exp(-dist / uFogDist);
    col = mix(col, uFog, fog);
    float alpha = d * (1.0 - fog * 0.95);
    gl_FragColor = vec4(col, alpha * 0.9);
  }`;

export class Environment {
  constructor(scene, renderer, lat, lon) {
    this.scene = scene; this.renderer = renderer; this.lat = lat; this.lon = lon;
    this.sky = new Sky(); this.sky.scale.setScalar(20000); scene.add(this.sky);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 3.0; u.rayleigh.value = 2.2; u.mieCoefficient.value = 0.0045; u.mieDirectionalG.value = 0.82;

    this.sun = new THREE.DirectionalLight(0xffffff, 3.0);
    this.sun.castShadow = true;
    const s = this.sun.shadow; s.mapSize.set(4096, 4096); s.bias = -0.0003; s.normalBias = 0.06; s.radius = 2;
    const cam = s.camera; cam.near = 1; cam.far = 1400; cam.left = cam.bottom = -240; cam.right = cam.top = 240;
    scene.add(this.sun); scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xa9c8ee, 0x6a6a44, 0.7); scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(0xc9d6e2, 0.00011);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();

    this.cloudMat = new THREE.ShaderMaterial({
      vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color(1, 1, 1) }, uCover: { value: 0.38 }, uFog: { value: new THREE.Color(0xc9d6e2) }, uFogDist: { value: 6000 } },
    });
    this.clouds = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), this.cloudMat);
    this.clouds.rotation.x = -Math.PI / 2; this.clouds.position.y = 1600; this.clouds.frustumCulled = false;
    scene.add(this.clouds);
    this.setTime(14.0);
  }

  set cloudCover(v) { this.cloudMat.uniforms.uCover.value = v; }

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
    this.sun.intensity = 0.5 + 6.0 * Math.pow(e, 0.55);
    const warm = new THREE.Color().setHSL(0.08, 0.75, 0.55);
    this.sun.color.copy(warm).lerp(new THREE.Color(0xfff4e6), Math.min(1, e * 2.5));
    this.hemi.intensity = 0.5 + 0.9 * e;
    this.scene.fog.color.setRGB(0.70 + 0.14 * e, 0.76 + 0.1 * e, 0.84 + 0.04 * e);
    this.cloudMat.uniforms.uSunDir.value.copy(dir);
    this.cloudMat.uniforms.uSunColor.value.copy(this.sun.color).multiplyScalar(0.55 + 0.45 * Math.min(1, e * 2));
    this.cloudMat.uniforms.uFog.value.copy(this.scene.fog.color);
    this.envScene.add(this.sky);
    const rt = this.pmrem.fromScene(this.envScene, 0, 1, 20000);
    this.scene.add(this.sky);
    if (this.scene.environment) this.scene.environment.dispose();
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.8;
  }

  update(t) { this.cloudMat.uniforms.uTime.value = t; }

  /** Keep the shadow frustum centred on the aircraft so ground shadows stay crisp. */
  followShadow(target) {
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(this.sunDir, 600);
  }
}
