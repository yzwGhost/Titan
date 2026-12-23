import * as THREE from 'three';
import { CFG } from '../config';
import type { MaterialLib } from '../render/materials';
import { createVehicle, type VehicleKind, type VehicleRig } from '../world/machines';
import { FRAMES, GATE_R, Zone, zonePoint } from '../world/site';

const TAU = Math.PI * 2;
const DEG = THREE.MathUtils.degToRad;

function fract(x: number): number {
  return x - Math.floor(x);
}

function ease(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

function ringCurve(radius: number, clockwise: boolean): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const n = 32;
  for (let i = 0; i < n; i++) {
    const a = (clockwise ? -1 : 1) * (i / n) * TAU;
    pts.push(new THREE.Vector3(Math.sin(a) * radius, 0.075, Math.cos(a) * radius));
  }
  return new THREE.CatmullRomCurve3(pts, true, 'centripetal');
}

/** point on the SE diagonal at radius r with a lateral offset (positive = left of outward) */
function seDiag(r: number, lat: number, y = 0.075): THREE.Vector3 {
  const inv = Math.SQRT1_2;
  return new THREE.Vector3(r * inv + lat * inv, y, r * inv - lat * inv);
}

function gateLoop(): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const out = [92, 98, 104, 110, GATE_R - 6, GATE_R - 2].filter((r, i, arr) => i === 0 || r > arr[i - 1] + 0.5);
  for (const r of out) pts.push(seDiag(r, -1.15));
  pts.push(seDiag(GATE_R - 0.7, -0.45));
  pts.push(seDiag(GATE_R + 0.4, 0));
  pts.push(seDiag(GATE_R - 0.7, 0.45));
  for (const r of [...out].reverse()) pts.push(seDiag(r, 1.15));
  for (let i = 1; i <= 20; i++) {
    const a = DEG(45 - (i / 20) * 360);
    pts.push(new THREE.Vector3(Math.sin(a) * 86.4, 0.075, Math.cos(a) * 86.4));
  }
  return new THREE.CatmullRomCurve3(pts, true, 'centripetal');
}

/** 1:200 support vehicles are tiny (about 100-200m real length) */
const VEHICLE_SCALE = 0.11;

interface VehicleSpec {
  rig: VehicleRig;
  curve: THREE.CatmullRomCurve3;
  len: number;
  period: number;
  pause0: number;
  stopU: number;
  pauseStop: number;
  phase: number;
  wheelR: number;
  prevU: number;
  wheelAngle: number;
}

interface FuelSpec {
  rig: VehicleRig;
  curve: THREE.CatmullRomCurve3;
  period: number;
  phase: number;
  wheelAngle: number;
}

export class TrafficSystem {
  private vehicles: VehicleSpec[] = [];
  private fuel: FuelSpec[] = [];

  constructor(scene: THREE.Scene, m: MaterialLib, bridgeCurves: THREE.CatmullRomCurve3[]) {
    const laneA = ringCurve(81.6, false);
    const laneB = ringCurve(86.4, true);
    const loop = gateLoop();
    const prep = (rig: VehicleRig, scale: number) => {
      rig.group.scale.setScalar(scale);
      rig.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      scene.add(rig.group);
    };
    const add = (
      kind: VehicleKind,
      curve: THREE.CatmullRomCurve3,
      opts: {
        cargo?: 'ring' | 'beams' | 'boxes';
        period: number;
        phase: number;
        pause0: number;
        stopU: number;
        pauseStop: number;
        wheelR?: number;
      },
    ) => {
      const rig = createVehicle(m, kind, opts.cargo ? { cargo: opts.cargo } : undefined);
      prep(rig, VEHICLE_SCALE);
      this.vehicles.push({
        rig,
        curve,
        len: curve.getLength(),
        period: opts.period,
        pause0: opts.pause0,
        stopU: opts.stopU,
        pauseStop: opts.pauseStop,
        phase: opts.phase,
        wheelR: opts.wheelR ?? 0.7 * VEHICLE_SCALE,
        prevU: 0,
        wheelAngle: 0,
      });
    };

    // lane A (inner lane, counter-clockwise)
    add('flatbed', laneA, { cargo: 'beams', period: 108, phase: 0.1, pause0: 4, stopU: 0.45, pauseStop: 4 });
    add('mixer', laneA, { period: 108, phase: 0.43, pause0: 4, stopU: 0.45, pauseStop: 4 });
    add('pickup', laneA, { period: 108, phase: 0.76, pause0: 4, stopU: 0.45, pauseStop: 4 });
    // lane B (outer lane, clockwise)
    add('flatbed', laneB, { cargo: 'boxes', period: 116, phase: 0.15, pause0: 4, stopU: 0.55, pauseStop: 5 });
    add('crawler', laneB, { period: 116, phase: 0.52, pause0: 4, stopU: 0.55, pauseStop: 5 });
    // supply truck: leaves the SE gate, circles the ring, returns
    add('supply', loop, { period: 172, phase: 0.0, pause0: 7, stopU: 0.5, pauseStop: 6 });

    // fuel transporters shuttling on the three viaducts (2 per bridge)
    bridgeCurves.forEach((curve, i) => {
      for (let j = 0; j < 2; j++) {
        const rig = createVehicle(m, 'supply');
        prep(rig, VEHICLE_SCALE * 1.06);
        // warm marker on the fuel rig
        const tag = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 1.2), m.orange);
        tag.position.set(0, 2.6, -1.4);
        rig.group.add(tag);
        this.fuel.push({
          rig,
          curve,
          period: 44 + i * 7 + j * 9,
          phase: i * 0.31 + j * 0.48,
          wheelAngle: 0,
        });
      }
    });
  }

  update(time: number, dt: number): void {
    for (const s of this.vehicles) {
      const tt = ((time + s.phase * s.period) % s.period + s.period) % s.period;
      let u = 0;
      let moving = false;
      if (tt >= s.pause0) {
        const travel = s.period - s.pause0 - s.pauseStop;
        const t = tt - s.pause0;
        const t1 = travel * s.stopU;
        if (t < t1) {
          u = ease(t / t1) * s.stopU;
          moving = true;
        } else if (t < t1 + s.pauseStop) {
          u = s.stopU;
          moving = false;
        } else {
          u = s.stopU + ease((t - t1 - s.pauseStop) / (travel - t1)) * (1 - s.stopU);
          moving = true;
        }
      }
      u = Math.min(0.9999, Math.max(0, u));
      const pos = s.curve.getPointAt(u);
      const tan = s.curve.getTangentAt(u);
      s.rig.group.position.copy(pos);
      s.rig.group.rotation.y = Math.atan2(tan.x, tan.z);

      let du = u - s.prevU;
      if (du < -0.5) du += 1;
      if (du > 0.5) du -= 1;
      s.prevU = u;
      const dist = du * s.len;
      s.wheelAngle -= dist / s.wheelR;
      for (const w of s.rig.wheels) w.rotation.x = s.wheelAngle;
      if (s.rig.drum && moving) s.rig.drum.rotateZ(dt * 0.65);
    }

    // fuel transporters ping-pong between the outer approach and the tower terminal
    for (const f of this.fuel) {
      const raw = fract(time / f.period + f.phase);
      const outbound = raw < 0.46;
      const dwell = raw >= 0.46 && raw < 0.54;
      let u = 1;
      if (outbound) u = ease(raw / 0.46);
      else if (!dwell) u = 1 - ease((raw - 0.54) / 0.46);
      u = Math.min(0.985, Math.max(0.015, u));
      const pos = f.curve.getPointAt(u);
      const tan = f.curve.getTangentAt(u);
      f.rig.group.position.copy(pos);
      const sign = outbound ? 1 : -1;
      f.rig.group.rotation.y = Math.atan2(tan.x * sign, tan.z * sign);
      f.wheelAngle -= dt * (dwell ? 0 : 14);
      for (const w of f.rig.wheels) w.rotation.x = f.wheelAngle;
    }
  }
}

// ---------------------------------------------------------------------------
// engineering mechs / inspection robots (replace human workers at 1:200 scale)
// ---------------------------------------------------------------------------

interface MechDef {
  type: 'walk' | 'stand';
  pts?: THREE.Vector3[];
  cum?: number[];
  total?: number;
  speed?: number;
  offset?: number;
  pos?: THREE.Vector3;
  heading?: number;
  body: string;
  accent: string;
}

const MECH_BODIES = ['#d96a2b', '#e8b52e', '#dfe7ec', '#5f8fb0', '#d96a2b', '#9aa7b0'];
const MECH_ACCENTS = ['#ffb46b', '#ffd27a', '#7fd4ff', '#ffb46b', '#ffd27a'];

function samplePolyline(pts: THREE.Vector3[], cum: number[], d: number, outPos: THREE.Vector3, outDir: THREE.Vector3): void {
  const total = cum[cum.length - 1];
  const dd = Math.min(Math.max(d, 0), total);
  let i = 0;
  while (i < cum.length - 2 && cum[i + 1] < dd) i++;
  const segLen = Math.max(1e-5, cum[i + 1] - cum[i]);
  const k = (dd - cum[i]) / segLen;
  outPos.lerpVectors(pts[i], pts[i + 1], k);
  outDir.copy(pts[i + 1]).sub(pts[i]).normalize();
}

/** 0.4-0.6m tall engineering mechs / inspection robots walking the support base, ring wall and bridge heads. */
export class MechSystem {
  private defs: MechDef[] = [];
  private torso!: THREE.InstancedMesh;
  private head!: THREE.InstancedMesh;
  private lamp!: THREE.InstancedMesh;
  private legL!: THREE.InstancedMesh;
  private legR!: THREE.InstancedMesh;
  private armL!: THREE.InstancedMesh;
  private armR!: THREE.InstancedMesh;
  private count = 0;

  constructor(scene: THREE.Scene, m: MaterialLib) {
    this.defs = this.buildDefs();
    this.count = this.defs.length;
    const gm = m.gradientMap;
    const mkMat = (color: string) => new THREE.MeshToonMaterial({ color: new THREE.Color(color), gradientMap: gm });
    const bodyMat = mkMat('#ffffff');
    const headMat = mkMat('#3b434b');
    const legMat = mkMat('#2f363c');
    const armMat = mkMat('#4a545c');
    const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.05, 0.5), toneMapped: false });

    const torsoGeo = new THREE.BoxGeometry(0.2, 0.2, 0.15);
    const headGeo = new THREE.BoxGeometry(0.14, 0.1, 0.13);
    const lampGeo = new THREE.BoxGeometry(0.09, 0.04, 0.02);
    const legGeo = new THREE.BoxGeometry(0.06, 0.18, 0.08);
    legGeo.translate(0, -0.09, 0);
    const armGeo = new THREE.BoxGeometry(0.05, 0.17, 0.06);
    armGeo.translate(0, -0.085, 0);

    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geo, mat, this.count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      mesh.userData.noPrepass = true;
      scene.add(mesh);
      return mesh;
    };
    this.torso = mk(torsoGeo, bodyMat);
    this.head = mk(headGeo, headMat);
    this.lamp = mk(lampGeo, lampMat);
    this.legL = mk(legGeo, legMat);
    this.legR = mk(legGeo, legMat);
    this.armL = mk(armGeo, armMat);
    this.armR = mk(armGeo, armMat);
    const col = new THREE.Color();
    this.defs.forEach((d, i) => {
      this.torso.setColorAt(i, col.set(d.body));
      this.lamp.setColorAt(i, col.set(d.accent));
    });
    for (const mesh of [this.torso]) {
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private walkZone(zone: Zone, pairs: Array<[number, number]>, speed: number, offset: number, y: number, index: number): MechDef {
    const pts = pairs.map(([lx, lz]) => new THREE.Vector3(...zonePoint(zone, lx, y, lz)));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    return {
      type: 'walk',
      pts,
      cum,
      total: cum[cum.length - 1],
      speed,
      offset,
      body: MECH_BODIES[index % MECH_BODIES.length],
      accent: MECH_ACCENTS[index % MECH_ACCENTS.length],
    };
  }

  private walkWorld(pts: THREE.Vector3[], speed: number, offset: number, index: number): MechDef {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    return {
      type: 'walk',
      pts,
      cum,
      total: cum[cum.length - 1],
      speed,
      offset,
      body: MECH_BODIES[index % MECH_BODIES.length],
      accent: MECH_ACCENTS[index % MECH_ACCENTS.length],
    };
  }

  private standWorld(pos: [number, number, number], heading: number, index: number): MechDef {
    return {
      type: 'stand',
      pos: new THREE.Vector3(...pos),
      heading,
      body: MECH_BODIES[index % MECH_BODIES.length],
      accent: MECH_ACCENTS[index % MECH_ACCENTS.length],
    };
  }

  private buildDefs(): MechDef[] {
    const SW = FRAMES.SW;
    const SE = FRAMES.SE;
    const NE = FRAMES.NE;
    const NW = FRAMES.NW;
    const defs: MechDef[] = [];
    let i = 0;
    const push = (d: MechDef) => defs.push(d);

    // support-base walkways (paths are auto-shrunk with the zones)
    push(this.walkZone(SW, [[-22, -4.2], [22, -4.2]], 0.52, 0, 0.13, i++));
    push(this.walkZone(SW, [[-22, -4.2], [22, -4.2]], 0.5, 14, 0.13, i++));
    push(this.walkZone(SW, [[24, 2], [24, 22]], 0.46, 3, 0.13, i++));
    push(this.walkZone(SW, [[-23.2, 9], [-23.2, 26]], 0.44, 5, 0.13, i++));
    push(this.walkZone(SE, [[-5.9, 2], [-5.9, 34]], 0.54, 2, 0.09, i++));
    push(this.walkZone(SE, [[6.3, 1], [6.3, 36]], 0.48, 9, 0.09, i++));
    push(this.walkZone(SE, [[-4.6, 46], [-4.6, 30]], 0.46, 4, 0.09, i++));
    push(this.walkZone(NE, [[-17, 14.2], [17, 14.2]], 0.5, 3, 0.13, i++));
    push(this.walkZone(NE, [[22.5, 8], [22.5, 24]], 0.46, 1, 0.13, i++));
    push(this.walkZone(NE, [[-18, 3.2], [-2, 3.2]], 0.46, 2, 0.13, i++));
    push(this.walkZone(NW, [[-24, 8.6], [-9, 8.6]], 0.48, 0, 0.13, i++));
    push(this.walkZone(NW, [[8.5, 6], [8.5, 22]], 0.46, 4, 0.13, i++));
    push(this.walkZone(NW, [[-4, 18], [-12, 28]], 0.42, 2, 0.13, i++));
    // ring-wall top walkway arcs between the crane / stair quadrants
    const S = CFG.engine.scale;
    const wallR = 64.0 * S;
    const wallY = 1.8 + 0.035;
    const arc = (a0: number, a1: number): THREE.Vector3[] => {
      const n = 5;
      const arr: THREE.Vector3[] = [];
      for (let k = 0; k < n; k++) {
        const a = DEG(a0 + ((a1 - a0) * k) / (n - 1));
        arr.push(new THREE.Vector3(Math.sin(a) * wallR, wallY, Math.cos(a) * wallR));
      }
      return arr;
    };
    push(this.walkWorld(arc(38, 93), 0.55, 0, i++));
    push(this.walkWorld(arc(128, 183), 0.52, 5, i++));
    push(this.walkWorld(arc(243, 281), 0.5, 2, i++));
    push(this.walkWorld(arc(325, 374), 0.52, 6, i++));
    // mechs stationed on the three viaduct terminal heads (deck top at -2.5)
    for (const [ad, heading] of [
      [45, DEG(45 + 180)],
      [180, DEG(180 + 180)],
      [270, DEG(270 + 180)],
    ] as Array<[number, number]>) {
      const a = DEG(ad);
      const rr = 38.9;
      push(this.standWorld([Math.sin(a) * rr + 0.5, -2.48, Math.cos(a) * rr + 0.3], heading, i++));
    }
    return defs.slice(0, CFG.budget.workers);
  }

  update(time: number): void {
    const pos = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const qx = new THREE.Quaternion();
    const qy = new THREE.Quaternion();
    const m4 = new THREE.Matrix4();
    const scl = new THREE.Vector3(1, 1, 1);
    const pivot = new THREE.Vector3();
    const X = new THREE.Vector3(1, 0, 0);
    const Y = new THREE.Vector3(0, 1, 0);
    const torsoOff = new THREE.Vector3(0, 0.31, 0);
    const headOff = new THREE.Vector3(0, 0.49, 0.01);
    const lampOff = new THREE.Vector3(0, 0.49, 0.075);

    for (let i = 0; i < this.count; i++) {
      const d = this.defs[i];
      let heading = 0;
      let bob = 0;
      let swing = 0;
      let moving = false;
      if (d.type === 'walk' && d.pts && d.cum && d.total) {
        const L = d.total;
        const s = ((time * (d.speed ?? 0.5) + (d.offset ?? 0)) % (2 * L) + 2 * L) % (2 * L);
        const dpos = s <= L ? s : 2 * L - s;
        samplePolyline(d.pts, d.cum, dpos, pos, dir);
        const sign = s <= L ? 1 : -1;
        heading = Math.atan2(dir.x * sign, dir.z * sign);
        moving = true;
        const ph = time * 8.5 + (d.offset ?? 0) * 1.7;
        bob = Math.abs(Math.sin(ph)) * 0.012;
        swing = Math.sin(ph) * 0.5;
      } else if (d.pos) {
        pos.copy(d.pos);
        heading = d.heading ?? 0;
        bob = 0.004 + 0.004 * Math.sin(time * 0.8 + i * 1.7);
        swing = 0;
      } else {
        continue;
      }
      qy.setFromAxisAngle(Y, heading);
      const baseY = pos.y + bob;
      // torso / head / lamp
      q.copy(qy);
      m4.compose(pivot.set(pos.x, baseY, pos.z).add(torsoOff), q, scl);
      this.torso.setMatrixAt(i, m4);
      m4.compose(pivot.set(pos.x, baseY, pos.z).add(headOff), q, scl);
      this.head.setMatrixAt(i, m4);
      m4.compose(pivot.set(pos.x, baseY, pos.z).add(lampOff), q, scl);
      this.lamp.setMatrixAt(i, m4);
      // legs (pivot at hip y = 0.21)
      const swL = moving ? swing : 0;
      const swR = moving ? -swing : 0;
      pivot.set(pos.x, baseY + 0.21, pos.z);
      qx.setFromAxisAngle(X, swL * 0.45);
      q.copy(qy).multiply(qx);
      m4.compose(pivot, q, scl);
      this.legL.setMatrixAt(i, m4);
      qx.setFromAxisAngle(X, swR * 0.45);
      q.copy(qy).multiply(qx);
      m4.compose(pivot, q, scl);
      this.legR.setMatrixAt(i, m4);
      // arms (pivot at shoulder y = 0.41)
      const shoulder = new THREE.Vector3();
      shoulder.set(pos.x, baseY + 0.41, pos.z);
      const perp = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));
      const armLs = shoulder.clone().addScaledVector(perp, -0.13);
      const armRs = shoulder.clone().addScaledVector(perp, 0.13);
      qx.setFromAxisAngle(X, moving ? swR * 0.35 : Math.sin(time * 0.9 + i) * 0.08);
      q.copy(qy).multiply(qx);
      m4.compose(armLs, q, scl);
      this.armL.setMatrixAt(i, m4);
      qx.setFromAxisAngle(X, moving ? swL * 0.35 : Math.cos(time * 0.8 + i) * 0.08);
      q.copy(qy).multiply(qx);
      m4.compose(armRs, q, scl);
      this.armR.setMatrixAt(i, m4);
    }
    for (const mesh of [this.torso, this.head, this.lamp, this.legL, this.legR, this.armL, this.armR]) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
