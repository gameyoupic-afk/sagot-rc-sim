// Generic 6-DOF fixed-wing flight model driven by an aircraft parameter JSON (see data/aircraft/*.json).
// Body frame: x forward (nose), y up, z right. World frame: Three.js (x east, y up, z south).
import * as THREE from 'three';

const RHO = 1.225, G = 9.81;
const val = (p) => (p && typeof p === 'object' && 'value' in p ? p.value : p);

export class FlightModel {
  constructor(params, groundFn) {
    this.p = params; this.groundAt = groundFn;
    const a = params.aero, g = params.geometry, pr = params.propulsion, c = params.controls;
    this.m = val(params.mass);
    const I = params.inertia_kgm2;
    this.I = new THREE.Vector3(I.Ixx, I.Izz, I.Iyy); // body y = yaw axis (Izz), body z = pitch axis (Iyy)
    this.S = val(g.wing_area_m2); this.b = val(g.wing_span_m); this.c = val(g.mean_chord_m);
    this.AR = this.b * this.b / this.S;
    this.k = {
      CLa: val(a.CL_alpha_per_rad), CLmax: val(a.CL_max), aStall: val(a.alpha_stall_deg) * Math.PI / 180,
      CD0: val(a.CD0), e: val(a.oswald_e), CLde: val(a.CL_delta_elevator_per_rad),
      Cma: val(a.Cm_alpha_per_rad), Cmq: val(a.Cm_q), Cmde: val(a.Cm_delta_e_per_rad),
      Clda: val(a.Cl_delta_a_per_rad), Clp: val(a.Cl_p), Clb: val(a.Cl_beta),
      Cnb: val(a.Cn_beta), Cnr: val(a.Cn_r), Cndr: val(a.Cn_delta_r_per_rad),
      CYb: val(a.CY_beta), CYdr: val(a.CY_delta_r_per_rad),
    };
    this.Tstatic = val(pr.static_thrust_gf_full) * G / 1000;
    this.Vpitch = params.performance_est.pitch_speed_ms;
    this.servoRate = (60 / (val(c.servo.speed_s_per_60deg) || 0.1)) * Math.PI / 180; // rad/s
    const gp = params.gear || {};
    this.gear = {
      // contact points in body frame (x fwd, y up, z right): mains ahead of CG, tailwheel behind.
      pts: (gp.contact_points || [[0.06, -0.19, -0.11], [0.06, -0.19, 0.11], [-0.78, -0.07, 0]]).map((v) => new THREE.Vector3(...v)),
      kSpring: 900, kDamp: 40, muRoll: 0.03, muSide: 0.9, muBrake: 0.5,
      // non-gear contact points (wingtips, nose, fin top): touching these at speed is a crash
      hull: (gp.hull_points || [[0, -0.02, -0.6], [0, -0.02, 0.6], [0.5, -0.03, 0], [-0.75, 0.2, 0]]).map((v) => new THREE.Vector3(...v)),
    };
    this.reset(new THREE.Vector3(), 0);
  }

  reset(pos, headingRad) {
    this.pos = pos.clone();
    this.vel = new THREE.Vector3();
    // body x (nose) toward heading: heading 0 = north = world -z
    this.q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2 - headingRad);
    this.w = new THREE.Vector3();
    this.surf = { ail: 0, ele: 0, rud: 0 };
    this.throttle = 0; this.rpmFrac = 0;
    this.airspeed = 0; this.alpha = 0; this.beta = 0; this.onGround = true; this.crashed = false;
    this.time = 0;
    const h = this.groundAt(this.pos.x, this.pos.z);
    this.pos.y = h + 0.22;
    this.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.12)); // tail-down stance
  }

  /** input: {ail, ele, rud: -1..1, thr: 0..1, brake: 0..1}; rates: {ail, ele, rud} max deflection deg */
  step(dt, input, rates, wind = new THREE.Vector3()) {
    const k = this.k;
    const cmd = { ail: input.ail * rates.ail * Math.PI / 180, ele: input.ele * rates.ele * Math.PI / 180, rud: input.rud * rates.rud * Math.PI / 180 };
    for (const s of ['ail', 'ele', 'rud']) {
      const d = cmd[s] - this.surf[s], mx = this.servoRate * dt;
      this.surf[s] += Math.max(-mx, Math.min(mx, d));
    }
    this.throttle = input.thr;
    this.rpmFrac += (this.throttle - this.rpmFrac) * Math.min(1, dt * 8);

    const qInv = this.q.clone().invert();
    const vB = this.vel.clone().sub(wind).applyQuaternion(qInv); // body airspeed
    const V = vB.length();
    const washV = Math.sqrt(Math.max(0, V * V + this.rpmFrac * this.Vpitch * this.Vpitch * 0.25));
    this.airspeed = V;
    const alpha = Math.atan2(-vB.y, Math.max(0.5, vB.x));
    const beta = Math.asin(Math.max(-1, Math.min(1, vB.z / Math.max(0.5, V))));
    this.alpha = alpha; this.beta = beta;

    const qd = 0.5 * RHO * V * V;
    const washGain = (0.5 * RHO * washV * washV) / Math.max(qd, 1e-3); // control authority boost from propwash
    const ctl = Math.min(washGain, 1 + 8 / Math.max(V, 1)); // bounded

    let CL;
    const aAbs = Math.abs(alpha);
    if (aAbs < k.aStall) CL = k.CLa * alpha;
    else { const sgn = Math.sign(alpha); const post = Math.sin(2 * aAbs) * 0.9; const blend = Math.min(1, (aAbs - k.aStall) / 0.12); CL = sgn * (k.CLmax * (1 - blend) + post * blend); }
    CL += -k.CLde * this.surf.ele * 0.3; // surf.ele: positive = up elevator (stick back)
    const CD = k.CD0 + CL * CL / (Math.PI * k.e * this.AR) + 0.8 * Math.pow(Math.sin(aAbs), 2) + 0.03 * Math.abs(this.surf.ail) + 0.02 * Math.abs(this.surf.rud);
    const CY = k.CYb * beta + k.CYdr * this.surf.rud;

    const L = qd * this.S * CL, D = qd * this.S * CD, Y = qd * this.S * CY;
    const ca = Math.cos(alpha), sa = Math.sin(alpha);
    const Fb = new THREE.Vector3(-D * ca + L * sa, L * ca + D * sa, Y);
    const T = this.Tstatic * this.rpmFrac * Math.max(0.15, 1 - 0.65 * (Math.max(0, vB.x) / this.Vpitch));
    Fb.x += T;

    // body rates: p about x (roll), pitch about z (right wing), yaw about y (up). Aero yaw r positive nose-right = -w.y
    const p = this.w.x, qq = this.w.z, r = -this.w.y;
    const V2 = Math.max(V, 2);
    const pHat = p * this.b / (2 * V2), qHat = qq * this.c / (2 * V2), rHat = r * this.b / (2 * V2);
    const Cl = k.Clda * this.surf.ail * ctl * 0.25 + k.Clp * pHat + k.Clb * beta - 0.05 * rHat;
    const Cm = k.Cma * alpha + k.Cmq * qHat + (-k.Cmde) * this.surf.ele * ctl * 0.22;
    const Cn = k.Cnb * beta + k.Cnr * rHat + k.Cndr * this.surf.rud * ctl * 0.3 - 0.02 * pHat;
    const qdM = Math.max(qd, 0.5 * RHO * 9); // keep some damping authority at rest
    const Mb = new THREE.Vector3(qdM * this.S * this.b * Cl, -qdM * this.S * this.b * Cn, qdM * this.S * this.c * Cm);
    Mb.x -= 0.006 * T; Mb.y -= 0.0006 * T * (1 - Math.min(1, V / 12)); // prop torque reaction (left roll) / slight left yaw at low speed

    const Fw = Fb.clone().applyQuaternion(this.q);
    Fw.y -= this.m * G;

    this.onGround = false;
    const brake = input.brake || 0;
    for (const cp of this.gear.pts) {
      const rArm = cp.clone().applyQuaternion(this.q);
      const wp = rArm.clone().add(this.pos);
      const gh = this.groundAt(wp.x, wp.z);
      const pen = gh - wp.y;
      if (pen > 0) {
        this.onGround = true;
        const vp = this.vel.clone().add(this.w.clone().applyQuaternion(this.q).cross(rArm));
        const fn = Math.max(0, this.gear.kSpring * pen - this.gear.kDamp * vp.y);
        const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(this.q); fwd.y = 0; fwd.normalize();
        if (cp.x < -0.3) fwd.applyAxisAngle(new THREE.Vector3(0, 1, 0), -this.surf.rud * 0.8); // steerable tailwheel
        const side = new THREE.Vector3(0, 1, 0).cross(fwd).normalize();
        const vF = vp.dot(fwd), vS = vp.dot(side);
        const mu = this.gear.muRoll + brake * this.gear.muBrake;
        const fF = -Math.sign(vF) * Math.min(Math.abs(vF) * this.m * 4, fn * mu);
        const fS = -Math.sign(vS) * Math.min(Math.abs(vS) * this.m * 6, fn * this.gear.muSide);
        const Fc = new THREE.Vector3(0, fn, 0).addScaledVector(fwd, fF).addScaledVector(side, fS);
        Fw.add(Fc);
        Mb.add(rArm.clone().cross(Fc).applyQuaternion(qInv));
        if (fn > this.m * G * 8 || vp.y < -6) this.crashed = true;
      }
    }
    for (const cp of this.gear.hull) {
      const rArm = cp.clone().applyQuaternion(this.q);
      const wp = rArm.clone().add(this.pos);
      const pen = this.groundAt(wp.x, wp.z) - wp.y;
      if (pen > 0) {
        const vp = this.vel.clone().add(this.w.clone().applyQuaternion(this.q).cross(rArm));
        const fn = Math.max(0, 600 * pen - 30 * vp.y);
        const Fc = new THREE.Vector3(0, fn, 0).addScaledVector(new THREE.Vector3(vp.x, 0, vp.z), -Math.min(this.m * 3, fn * 0.6 / Math.max(0.2, Math.hypot(vp.x, vp.z))));
        Fw.add(Fc); Mb.add(rArm.clone().cross(Fc).applyQuaternion(qInv));
        if (this.vel.length() > 3.5 || pen > 0.08) this.crashed = true;
      }
    }
    const gcg = this.groundAt(this.pos.x, this.pos.z);
    if (this.pos.y < gcg + 0.05) { this.crashed = true; this.pos.y = gcg + 0.05; if (this.vel.y < 0) this.vel.y = 0; this.vel.multiplyScalar(0.9); this.w.multiplyScalar(0.8); }

    this.vel.addScaledVector(Fw, dt / this.m);
    this.pos.addScaledVector(this.vel, dt);
    const I = this.I;
    const wd = new THREE.Vector3(
      (Mb.x - (I.z - I.y) * this.w.y * this.w.z) / I.x,
      (Mb.y - (I.x - I.z) * this.w.z * this.w.x) / I.y,
      (Mb.z - (I.y - I.x) * this.w.x * this.w.y) / I.z,
    );
    this.w.addScaledVector(wd, dt);
    if (this.onGround) this.w.multiplyScalar(1 - 2.5 * dt);
    const dq = new THREE.Quaternion(this.w.x * dt / 2, this.w.y * dt / 2, this.w.z * dt / 2, 1).normalize();
    this.q.multiply(dq).normalize();
    this.time += dt;
  }

  get agl() { return this.pos.y - this.groundAt(this.pos.x, this.pos.z); }
}
