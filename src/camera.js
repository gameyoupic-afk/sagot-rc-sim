// Cameras: fixed pilot view with auto-track and auto-zoom (RealFlight style), chase cam, and free editor orbit.
import * as THREE from 'three';

export class CameraRig {
  constructor(camera, pilotPos) {
    this.camera = camera; this.pilot = pilotPos.clone();
    this.mode = 'pilot'; // pilot | chase | free
    this.zoomMin = 6, this.zoomMax = 55; // fov degrees
    this.autoZoom = true; this.zoomGain = 1.0;
    this.smoothTarget = new THREE.Vector3();
    this.free = { yaw: 0, pitch: -0.3, dist: 40, target: new THREE.Vector3() };
  }
  toggle() {
    if (this.onModeChange) setTimeout(this.onModeChange, 50); this.mode = this.mode === 'pilot' ? 'chase' : 'pilot'; }
  update(dt, aircraftPos, aircraftQuat, aircraftVel) {
    const cam = this.camera;
    if (this.mode === 'pilot') {
      cam.position.copy(this.pilot);
      // smooth tracking: lag a little like a human head
      this.smoothTarget.lerp(aircraftPos, Math.min(1, dt * 9));
      cam.lookAt(this.smoothTarget);
      const d = cam.position.distanceTo(aircraftPos);
      // keep aircraft an apparent size: fov = k / d, clamped
      const want = this.autoZoom ? THREE.MathUtils.clamp((1600 / Math.max(d, 1)) / this.zoomGain, this.zoomMin, this.zoomMax) : this.zoomMax;
      cam.fov += (want - cam.fov) * Math.min(1, dt * 4);
      cam.updateProjectionMatrix();
    } else if (this.mode === 'chase') {
      const back = new THREE.Vector3(-1, 0.3, 0).applyQuaternion(aircraftQuat).normalize();
      const desired = aircraftPos.clone().addScaledVector(back, 4.5).add(new THREE.Vector3(0, 0.8, 0));
      cam.position.lerp(desired, Math.min(1, dt * 5));
      cam.lookAt(aircraftPos);
      cam.fov += (50 - cam.fov) * Math.min(1, dt * 4); cam.updateProjectionMatrix();
    } else {
      const f = this.free;
      const off = new THREE.Vector3(Math.cos(f.pitch) * Math.sin(f.yaw), Math.sin(-f.pitch), Math.cos(f.pitch) * Math.cos(f.yaw)).multiplyScalar(f.dist);
      cam.position.copy(f.target).add(off); cam.lookAt(f.target);
      cam.fov += (50 - cam.fov) * Math.min(1, dt * 4); cam.updateProjectionMatrix();
    }
  }
}
