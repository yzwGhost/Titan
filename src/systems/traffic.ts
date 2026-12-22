import * as THREE from 'three';
import { CFG } from '../config';
import type { MaterialLib } from '../render/materials';
import { createVehicle, createWorkerGeometries, type VehicleKind, type VehicleRig } from '../world/machines';
import { FRAMES, Zone } from '../world/site';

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

function gateLoop(): THREE.CatmullRomCurve3 {
  const se = FRAMES.SE;
  const pts: THREE.Vector3[] = [];
  const add = (lx: number, lz: number) => {
    const [x, z] = se.world(lx, lz);
    pts.push(new THREE.Vector3(x, 0.075, z));
  };
  for (const z of [61, 48, 35, 22]) add(1.8, z);
  for (let i = 0; i <= 16; i++) {
    // clockwise loop on the outer lane, starting from the SE diagonal
    const a = DEG(45 - (i / 16) * 360);
    pts.push(new THREE.Vector3(Math.sin(a) * 86.4, 0.075, Math.cos(a) * 86.4));
  }
  for (const z of [22, 35, 48]) add(-1.8, z);
  return new THREE.CatmullRomCurve3(pts, true, 'centripetal');
}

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

export class TrafficSystem {
  private vehicles: VehicleSpec[] = [];

  constructor(scene: THREE.Scene, m: MaterialLib) {
    const laneA = ringCurve(81.6, false);
    const laneB = ringCurve(86.4, true);
    const loop = gateLoop();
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
      rig.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      scene.add(rig.group);
      this.vehicles.push({
        rig,
        curve,
        len: curve.getLength(),
        period: opts.period,
        pause0: opts.pause0,
        stopU: opts.stopU,
        pauseStop: opts.pauseStop,
        phase: opts.phase,
        wheelR: opts.wheelR ?? 0.7,
        prevU: 0,
        wheelAngle: 0,
      });
    };

    // lane A (inner lane, counter-clockwise): evenly spaced around the ring
    add('flatbed', laneA, { cargo: 'beams', period: 108, phase: 0.1, pause0: 4, stopU: 0.45, pauseStop: 4 });
    add('mixer', laneA, { period: 108, phase: 0.43, pause0: 4, stopU: 0.45, pauseStop: 4 });
    add('pickup', laneA, { period: 108, phase: 0.76, pause0: 4, stopU: 0.45, pauseStop: 4 });
    // lane B (outer lane, clockwise)
    add('flatbed', laneB, { cargo: 'boxes', period: 116, phase: 0.15, pause0: 4, stopU: 0.55, pauseStop: 5 });
    add('crawler', laneB, { period: 116, phase: 0.52, pause0: 4, stopU: 0.55, pauseStop: 5 });
    // supply truck: leaves the SE gate, circles the ring, returns
    add('supply', loop, { period: 172, phase: 0.0, pause0: 7, stopU: 0.5, pauseStop: 6 });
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
  }
}

interface WorkerDef {
  type: 'walk' | 'stand';
  pts?: THREE.Vector3[];
  cum?: number[];
  total?: number;
  speed?: number;
  offset?: number;
  pos?: THREE.Vector3;
  heading?: number;
  vest: string;
  helmet: string;
}

const VESTS = ['#d96a2b', '#e8b52e', '#dfe7ec', '#5f8fb0', '#d96a2b', '#e8b52e'];
const HELMETS = ['#e8b52e', '#eef2f4', '#d2672c', '#e8b52e', '#f0f3f5'];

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

/** Walking and standing site workers, drawn as instanced body parts. */
export class WorkerSystem {
  private defs: WorkerDef[] = [];
  private body!: THREE.InstancedMesh;
  private face!: THREE.InstancedMesh;
  private helmet!: THREE.InstancedMesh;
  private legL!: THREE.InstancedMesh;
  private legR!: THREE.InstancedMesh;
  private count = 0;

  constructor(scene: THREE.Scene, m: MaterialLib) {
    this.defs = this.buildDefs();
    this.count = this.defs.length;
    const geos = createWorkerGeometries(m);
    const gm = m.gradientMap;
    const mkMat = (color: string) => {
      const mat = new THREE.MeshToonMaterial({ color: new THREE.Color(color), gradientMap: gm });
      return mat;
    };
    const bodyMat = mkMat('#ffffff');
    const faceMat = mkMat('#c89a7c');
    const helmetMat = mkMat('#ffffff');
    const legMat = mkMat('#3b434b');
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
    this.body = mk(geos.body, bodyMat);
    this.face = mk(geos.face, faceMat);
    this.helmet = mk(geos.helmet, helmetMat);
    this.legL = mk(geos.leg, legMat);
    this.legR = mk(geos.leg, legMat);
    const col = new THREE.Color();
    this.defs.forEach((d, i) => {
      this.body.setColorAt(i, col.set(d.vest));
      this.helmet.setColorAt(i, col.set(d.helmet));
    });
    for (const mesh of [this.body, this.helmet]) {
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private walk(zone: Zone, pairs: Array<[number, number]>, speed: number, offset: number, y: number, index: number): WorkerDef {
    const pts = pairs.map(([lx, lz]) => {
      const [x, z] = zone.world(lx, lz);
      return new THREE.Vector3(x, y, z);
    });
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    return {
      type: 'walk',
      pts,
      cum,
      total: cum[cum.length - 1],
      speed,
      offset,
      vest: VESTS[index % VESTS.length],
      helmet: HELMETS[index % HELMETS.length],
    };
  }

  private stand(zone: Zone, lx: number, lz: number, localYaw: number, y: number, index: number): WorkerDef {
    const [x, z] = zone.world(lx, lz);
    return {
      type: 'stand',
      pos: new THREE.Vector3(x, y, z),
      heading: zone.yaw(localYaw),
      vest: VESTS[index % VESTS.length],
      helmet: HELMETS[index % HELMETS.length],
    };
  }

  private buildDefs(): WorkerDef[] {
    const SW = FRAMES.SW;
    const SE = FRAMES.SE;
    const NE = FRAMES.NE;
    const NW = FRAMES.NW;
    const engine = new Zone(0, 0, 0);
    const defs: WorkerDef[] = [];
    let i = 0;
    const push = (d: WorkerDef) => defs.push(d);

    // SW camp & energy yard
    push(this.walk(SW, [[-22, -4.2], [22, -4.2]], 1.35, 0, 0.13, i++));
    push(this.walk(SW, [[-22, -4.2], [22, -4.2]], 1.3, 26, 0.13, i++));
    push(this.walk(SW, [[24, 2], [24, 22]], 1.2, 5, 0.13, i++));
    push(this.walk(SW, [[-23.2, 9], [-23.2, 26]], 1.15, 8, 0.13, i++));
    push(this.stand(SW, 6.2, -5.4, 0, 0.13, i++));
    push(this.stand(SW, 13.6, 9.4, -2.2, 0.13, i++));
    // SE logistics gate
    push(this.walk(SE, [[-5.9, 2], [-5.9, 34]], 1.4, 3, 0.09, i++));
    push(this.walk(SE, [[6.3, 1], [6.3, 36]], 1.25, 18, 0.09, i++));
    push(this.walk(SE, [[-4.6, 46], [-4.6, 30]], 1.2, 7, 0.09, i++));
    push(this.stand(SE, 7.1, 48.6, 2.4, 0.13, i++));
    push(this.stand(SE, 13.6, 18.8, 0, 0.13, i++));
    // NE precast yard & batching plant
    push(this.walk(NE, [[-17, 14.2], [17, 14.2]], 1.3, 6, 0.13, i++));
    push(this.walk(NE, [[22.5, 8], [22.5, 24]], 1.2, 2, 0.13, i++));
    push(this.walk(NE, [[-18, 3.2], [-2, 3.2]], 1.2, 3, 0.13, i++));
    push(this.stand(NE, 13.8, 23.2, 0, 0.13, i++));
    push(this.stand(NE, 10.2, 34.6, 2.8, 0.13, i++));
    // NW stockyard & heavy plant
    push(this.walk(NW, [[-24, 8.6], [-9, 8.6]], 1.25, 0, 0.13, i++));
    push(this.walk(NW, [[8.5, 6], [8.5, 22]], 1.2, 9, 0.13, i++));
    push(this.walk(NW, [[-4, 18], [-12, 28]], 1.1, 4, 0.13, i++));
    push(this.stand(NW, 10.5, 29.2, 2.5, 0.12, i++));
    push(this.stand(NW, -10.6, 24.6, 0.4, 0.12, i++));
    // engine apron arcs between cranes
    const arc = (a0: number, a1: number, r: number): Array<[number, number]> => {
      const n = 5;
      const arr: Array<[number, number]> = [];
      for (let k = 0; k < n; k++) {
        const a = DEG(a0 + ((a1 - a0) * k) / (n - 1));
        arr.push([Math.sin(a) * r, Math.cos(a) * r]);
      }
      return arr;
    };
    const apronR = 56.8 * 1.16;
    const apronY = 0.25 * 1.16 + 0.04;
    push(this.walk(engine, arc(38, 93, apronR), 1.35, 0, apronY, i++));
    push(this.walk(engine, arc(128, 183, apronR), 1.3, 9, apronY, i++));
    push(this.walk(engine, arc(243, 281, apronR), 1.25, 4, apronY, i++));
    push(this.walk(engine, arc(325, 14, apronR), 1.3, 12, apronY, i++));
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
    const hip = new THREE.Vector3();
    const X = new THREE.Vector3(1, 0, 0);
    const Y = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < this.count; i++) {
      const d = this.defs[i];
      let heading = 0;
      let bob = 0;
      let swing = 0;
      let moving = false;
      if (d.type === 'walk' && d.pts && d.cum && d.total) {
        const L = d.total;
        const s = ((time * (d.speed ?? 1.2) + (d.offset ?? 0)) % (2 * L) + 2 * L) % (2 * L);
        const dpos = s <= L ? s : 2 * L - s;
        samplePolyline(d.pts, d.cum, dpos, pos, dir);
        const sign = s <= L ? 1 : -1;
        heading = Math.atan2(dir.x * sign, dir.z * sign);
        moving = true;
        const ph = time * 6.2 + (d.offset ?? 0) * 1.7;
        bob = Math.abs(Math.sin(ph)) * 0.045;
        swing = Math.sin(ph) * 0.55;
      } else if (d.pos) {
        pos.copy(d.pos);
        heading = d.heading ?? 0;
        bob = 0.012 + 0.012 * Math.sin(time * 0.8 + i * 1.7);
        swing = 0;
      } else {
        continue;
      }
      // whole-body matrix
      qy.setFromAxisAngle(Y, heading);
      q.copy(qy);
      m4.compose(pos.clone().setY(pos.y + bob), q, scl);
      this.body.setMatrixAt(i, m4);
      this.face.setMatrixAt(i, m4);
      this.helmet.setMatrixAt(i, m4);
      // legs pivot at the hip
      const swingL = moving ? swing : 0;
      const swingR = moving ? -swing : 0;
      hip.set(pos.x, pos.y + 0.88, pos.z);
      qx.setFromAxisAngle(X, swingL);
      q.copy(qy).multiply(qx);
      m4.compose(hip, q, scl);
      this.legL.setMatrixAt(i, m4);
      qx.setFromAxisAngle(X, swingR);
      q.copy(qy).multiply(qx);
      m4.compose(hip, q, scl);
      this.legR.setMatrixAt(i, m4);
    }
    for (const mesh of [this.body, this.face, this.helmet, this.legL, this.legR]) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
