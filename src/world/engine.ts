import * as THREE from 'three';
import { Batcher, trs } from './Batcher';
import { CFG } from '../config';
import type { MaterialLib } from '../render/materials';
import { createBeamTexture, createPulseTexture } from '../render/textures';
import type { BeaconSpec, GlowSpec, SteamSpec } from './types';

export interface CraneSlot {
  azimuth: number;
  radius: number;
  height: number;
  jib: number;
  kind: 'plate' | 'steel' | 'bucket' | 'beam';
  phase: number;
}

/** Four towers around the apron (kept clear of the diagonal road spokes). */
export const CRANE_SLOTS: CraneSlot[] = [
  { azimuth: THREE.MathUtils.degToRad(20), radius: 75.0, height: 84, jib: 47, kind: 'steel', phase: 0.12 },
  { azimuth: THREE.MathUtils.degToRad(110), radius: 75.0, height: 88, jib: 49, kind: 'bucket', phase: 0.46 },
  { azimuth: THREE.MathUtils.degToRad(200), radius: 75.0, height: 98, jib: 54, kind: 'plate', phase: 0.0 },
  { azimuth: THREE.MathUtils.degToRad(290), radius: 75.0, height: 82, jib: 46, kind: 'beam', phase: 0.72 },
];

export interface EngineHandles {
  coreWallMat: THREE.MeshBasicMaterial;
  bladeMat: THREE.MeshBasicMaterial;
  coreLightPos: THREE.Vector3;
  steamVents: SteamSpec[];
  pulseMats: Array<{ mat: THREE.MeshBasicMaterial; speed: number }>;
  hoistCage: THREE.Group;
  haloMat: THREE.MeshBasicMaterial;
  liftSeat: THREE.Vector3;
  glows: GlowSpec[];
  beacons: BeaconSpec[];
}

const E = CFG.engine;
const TAU = Math.PI * 2;
const DEG = THREE.MathUtils.degToRad;

/** Thick ring-sector segment in XZ (theta from +Z toward +X), extruded upward from baseY. */
export function arcExtrudeGeometry(
  rIn: number,
  rOut: number,
  thetaStart: number,
  span: number,
  baseY: number,
  height: number,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const a0 = thetaStart - Math.PI / 2;
  const a1 = thetaStart + span - Math.PI / 2;
  shape.absarc(0, 0, rOut, a0, a1, false);
  shape.absarc(0, 0, rIn, a1, a0, true);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 10, steps: 1 });
  geo.applyMatrix4(new THREE.Matrix4().makeTranslation(0, baseY, 0).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)));
  return geo;
}

function addArcBars(
  b: Batcher,
  mat: THREE.Material,
  radius: number,
  y: number,
  a0: number,
  a1: number,
  count: number,
  t: number,
  sag = 0,
): void {
  for (let i = 0; i < count; i++) {
    const t0 = a0 + ((a1 - a0) * i) / count;
    const t1 = a0 + ((a1 - a0) * (i + 1)) / count;
    b.bar(mat, Math.sin(t0) * radius, y, Math.cos(t0) * radius, Math.sin(t1) * radius, y + sag, Math.cos(t1) * radius, t);
  }
}

/** Point on a circle of radius r at azimuth a. */
function P(a: number, r: number, y: number): [number, number, number] {
  return [Math.sin(a) * r, y, Math.cos(a) * r];
}

/** Horizontal cylinder along the radial direction at azimuth a. */
function radialCyl(b: Batcher, mat: THREE.Material, radius: number, len: number, r: number, y: number, a: number, seg = 16): void {
  const geo = new THREE.CylinderGeometry(radius, radius, len, seg);
  geo.rotateZ(Math.PI / 2);
  const [x, wy, z] = P(a, r, y);
  b.add(mat, geo, trs(x, wy, z, 0, a - Math.PI / 2, 0));
  geo.dispose();
}

/** Horizontal cylinder along the tangential direction at azimuth a. */
function tangentCyl(b: Batcher, mat: THREE.Material, radius: number, len: number, r: number, y: number, a: number, seg = 16): void {
  const geo = new THREE.CylinderGeometry(radius, radius, len, seg);
  geo.rotateZ(Math.PI / 2);
  const [x, wy, z] = P(a, r, y);
  b.add(mat, geo, trs(x, wy, z, 0, a, 0));
  geo.dispose();
}

function buildApron(b: Batcher, m: MaterialLib, glows: GlowSpec[]): void {
  // circular construction apron
  b.cyl(m.concreteWet, 62, 62.4, 0.5, 0, 0.0, 0, 96);
  b.cyl(m.concreteDark, 62.2, 62.2, 0.35, 0, 0.18, 0, 96, 0, 0, 0, true);
  b.torus(m.steelDark, 62.25, 0.3, 0, 0.28, 0, Math.PI / 2, 0, 0, TAU, 6, 96);
  // radial paving strips
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU + TAU / 48;
    const [x, y, z] = P(a, 57.2, 0.3);
    b.box(i % 3 === 0 ? m.concreteDark : m.concrete, 1.5, 0.1, 9.4, x, y, z, a);
    b.box(i % 6 === 0 ? m.yellow : m.steelDark, 0.5, 0.16, 2.8, x, y + 0.05, z, a);
  }
  // outer service lights along the apron rim
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + 0.12;
    const [x, y, z] = P(a, 61.2, 0.9);
    b.cyl(m.steelDark, 0.14, 0.2, 1.4, x, y, z, 8);
    b.sphere(m.amberLamp, 0.18, x, y + 0.8, z, 1, 1, 1, 8, 6);
    glows.push({ x, y: y + 0.8, z, color: 'amber', size: 2.4 });
  }

  // footing piers + radial buttress footings under the 12 fixed columns
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const [fx, , fz] = P(a, 45.6, 0);
    b.box(m.concreteDark, 10.4, 2.2, 12.2, fx, 1.35, fz, a);
    b.box(m.concrete, 8.4, 0.9, 10.2, fx, 2.9, fz, a);
    const [px2, , pz2] = P(a, 44.8, 0);
    b.box(m.concreteDark, 6.6, 2.6, 6.6, px2, 4.65, pz2, a);
    b.box(m.hazard, 8.0, 0.5, 0.95, px2, 5.2, pz2, a);
    const [hx, , hz] = P(a, 49.6, 0);
    b.box(m.hazard, 8.6, 0.55, 0.95, hx, 2.3, hz, a);
    // anchor bolts
    for (const su of [-3.3, 3.3]) {
      for (const sd of [-4.2, 4.2]) {
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const lx = su;
        const lz = sd;
        const x = fx + lx * ca + lz * sa;
        const z = fz - lx * sa + lz * ca;
        b.cyl(m.rust, 0.3, 0.3, 1.1, x, 2.55, z, 8);
      }
    }
    // drain / conduit nearby
    const [dx, , dz] = P(a + 0.09, 50.5, 0);
    b.box(m.steelDark, 1.0, 0.4, 2.6, dx, 0.45, dz, a + 0.09);
    b.box(m.energyWindow, 0.5, 0.1, 1.8, dx, 0.68, dz, a + 0.09);
  }

  // 4 concrete stairways from ring road up to the apron
  for (const [ad, count] of [
    [45, 3],
    [135, 3],
    [225, 3],
    [315, 3],
  ] as Array<[number, number]>) {
    const a = DEG(ad);
    for (let s = 0; s < count; s++) {
      const rr = 63.2 + s * 1.25;
      const [x, y, z] = P(a, rr, 0.42 + (count - s) * 0.22);
      b.box(m.concrete, 9, 0.34, 1.4, x, y - 0.2, z, a);
    }
    for (const side of [-1, 1]) {
      const [x, y, z] = P(a, 65.2, 1.8);
      b.bar(m.steelLight, x + Math.cos(a) * 4.5 * side, y, z - Math.sin(a) * 4.5 * side, x + Math.cos(a) * 4.5 * side, y, z - Math.sin(a) * 4.5 * side, 0.12);
    }
  }

  // equipment staged on the apron (crates, cable reels, gas bottles)
  const rnd = seeded(91);
  for (let i = 0; i < 14; i++) {
    const a = rnd() * TAU;
    const rr = 54.5 + rnd() * 5.5;
    if (Math.abs(Math.sin(a * 4)) < 0.3) continue; // keep stair paths legible
    const [x, , z] = P(a, rr, 0);
    const kind = Math.floor(rnd() * 3);
    if (kind === 0) {
      b.box(rnd() > 0.5 ? m.steelBlue : m.orange, 2.6, 1.7, 1.8, x, 1.2, z, a + (rnd() - 0.5));
      b.box(m.snow, 2.4, 0.12, 1.6, x, 2.1, z, a);
    } else if (kind === 1) {
      b.cyl(m.steelDark, 0.95, 0.95, 0.7, x, 0.75, z, 14, 0, rnd() * 3, Math.PI / 2);
      b.cyl(m.steelDark, 0.95, 0.95, 0.7, x + 0.8, 0.75, z + 0.4, 14, 0, rnd() * 3, Math.PI / 2);
    } else {
      for (let k = 0; k < 3; k++) b.cyl(m.rust, 0.3, 0.3, 1.5, x + k * 0.7, 1.08, z + (k % 2) * 0.4, 8);
    }
  }
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildTerraces(b: Batcher, m: MaterialLib, glows: GlowSpec[]): void {
  // stepped circular base
  b.cyl(m.concreteDark, 52, 52.3, 2.35, 0, 1.43, 0, 96);
  b.cyl(m.concrete, 47, 47.2, 2.6, 0, 3.9, 0, 96);
  b.cyl(m.concreteDark, 42, 42.3, 2.8, 0, 6.6, 0, 96);
  b.cyl(m.steelBlue, 36.2, 36.8, 3.0, 0, 9.5, 0, 96);
  // steel rims / drip edges
  for (const [r, y] of [
    [52.05, 2.62],
    [47.05, 5.2],
    [42.15, 8.02],
    [36.55, 11.0],
  ] as Array<[number, number]>) {
    b.torus(m.steelDark, r, 0.26, 0, y, 0, Math.PI / 2, 0, 0, TAU, 6, 96);
  }
  // outer yellow marker blocks on the first tier
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    const [x, , z] = P(a, 52.15, 1.4);
    if (i % 2 === 0) b.box(m.yellow, 2.4, 0.65, 0.35, x, 1.45, z, a);
    else b.box(m.steelDark, 1.0, 1.3, 0.9, x, 1.55, z, a);
  }
  // vertical ribs on the third tier
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU;
    const [x, , z] = P(a, 42.35, 6.65);
    b.box(m.concrete, 1.1, 2.4, 0.55, x, 6.65, z, a);
  }
  // radial stiffeners + brackets on the fourth tier
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU + TAU / 48;
    const [x, , z] = P(a, 39.3, 10.3);
    b.box(m.steelDark, 1.2, 1.4, 6.0, x, 10.2, z, a);
    const [px, , pz] = P(a, 41.6, 9.45);
    b.box(m.steel, 0.9, 0.7, 0.9, px, 9.45, pz, a);
  }
  // small work lights tucked along the second tier
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + 0.2;
    const [x, , z] = P(a, 47.4, 5.6);
    b.box(m.steelDark, 0.5, 0.6, 0.5, x, 5.45, z, a);
    b.sphere(m.warmLamp, 0.2, x, 5.9, z, 1, 1, 1, 8, 6);
    glows.push({ x, y: 5.9, z, color: 'warm', size: 2.6 });
  }

  // big steel base collar between tier 4 and the drum
  b.cyl(m.steelDark, 31, 36, 2.4, 0, 12.1, 0, 96);
  b.cyl(m.steel, 31.2, 31.2, 0.9, 0, 13.4, 0, 96, 0, 0, 0, true);
  // safety railing around tier 2 top
  addArcBars(b, m.steelLight, 46.5, 6.0, 0, TAU, 72, 0.12);
  addArcBars(b, m.steelLight, 46.5, 5.65, 0, TAU, 72, 0.09);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    const [x, , z] = P(a, 46.5, 5.2);
    b.bar(m.steelLight, x, 5.2, z, x, 6.05, z, 0.1);
  }
  // safety railing on the top of tier 4
  addArcBars(b, m.steel, 36.1, 12.0, 0, TAU, 64, 0.14);
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * TAU;
    const [x, , z] = P(a, 36.1, 11.0);
    b.bar(m.steel, x, 11.0, z, x, 12.0, z, 0.12);
  }
}

function buildFixedColumns(b: Batcher, m: MaterialLib, glows: GlowSpec[], beacons: BeaconSpec[]): void {
  const baseR = 44.8;
  const topR = 29.8;
  const baseY = 5.5;
  const topY = 31.0;
  const tiltLen = Math.hypot(baseR - topR, topY - baseY);
  const tilt = Math.atan2(baseR - topR, topY - baseY); // angle from vertical

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const group = new THREE.Group();
    // column axis from base point to top point
    const p0 = new THREE.Vector3(...P(a, baseR, baseY));
    const p1 = new THREE.Vector3(...P(a, topR, topY));
    const mid = p0.clone().add(p1).multiplyScalar(0.5);
    const dir = p1.clone().sub(p0).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);

    const cb = new Batcher();
    // main barrel: noticeably heavier, slightly tapered (foot r=4.0, head r=3.2 before root scale)
    const rAt = (t: number) => 3.6 - 0.8 * t;
    cb.cyl(m.column, 3.2, 4.0, tiltLen, 0, 0, 0, 28);
    // segmented casing bands
    for (const t of [-0.42, -0.3, -0.16, -0.02, 0.12, 0.26, 0.4]) {
      const rr = rAt(t) + 0.14;
      cb.cyl(m.steelDark, rr, rr + 0.05, tiltLen * 0.045, 0, t * tiltLen, 0, 28);
    }
    {
      const ry = rAt(-0.22) + 0.12;
      cb.cyl(m.yellow, ry - 0.04, ry + 0.08, tiltLen * 0.085, 0, -0.22 * tiltLen, 0, 28, 0, 0, 0, true);
    }
    {
      const rh = rAt(0.34) + 0.14;
      cb.cyl(m.hazard, rh - 0.04, rh + 0.08, tiltLen * 0.055, 0, 0.34 * tiltLen, 0, 28, 0, 0, 0, true);
    }
    // outer armor ribs
    for (let k = 0; k < 10; k++) {
      const ka = (k / 10) * TAU;
      const rr = 3.66;
      cb.box(m.steelLight, 0.42, tiltLen * 0.86, 0.44, Math.cos(ka) * rr, 0, Math.sin(ka) * rr, -ka + Math.PI / 2);
    }
    // ladder rungs along the outer face (+Z)
    for (let t = -0.38; t <= 0.38; t += 0.045) {
      cb.box(m.steelLight, 1.35, 0.12, 0.14, 0, t * tiltLen, 4.0);
    }
    cb.box(m.steelLight, 0.15, tiltLen * 0.8, 0.16, -0.68, 0, 4.02);
    cb.box(m.steelLight, 0.15, tiltLen * 0.8, 0.16, 0.68, 0, 4.02);
    // top hinge bracket + pin
    cb.box(m.steelDark, 8.2, 3.4, 6.8, 0, tiltLen * 0.5 + 0.8, 0);
    cb.cyl(m.steelDark, 1.9, 1.9, 8.8, 0, tiltLen * 0.5 + 2.2, 0, 22, 0, 0, Math.PI / 2);
    cb.cyl(m.steelLight, 0.85, 0.85, 9.2, 0, tiltLen * 0.5 + 2.2, 0, 18, 0, 0, Math.PI / 2);
    // bottom hinge
    cb.box(m.steelDark, 8.6, 2.8, 7.2, 0, -tiltLen * 0.5 + 1.2, 0);
    cb.cyl(m.steelLight, 1.35, 1.35, 9.4, 0, -tiltLen * 0.5 + 1.5, 0, 18, 0, 0, Math.PI / 2);
    // mid maintenance platform ring (larger catwalk to match the thicker barrel)
    const platY = -tiltLen * 0.06;
    cb.cyl(m.steelDark, 5.1, 5.1, 0.26, 0, platY, 0, 28, 0, 0, 0, true);
    cb.torus(m.steelDark, 5.1, 0.2, 0, platY, 0, Math.PI / 2, 0, 0, TAU, 6, 32);
    cb.torus(m.steelLight, 5.1, 0.085, 0, platY + 1.15, 0, Math.PI / 2, 0, 0, TAU, 5, 32);
    for (let k = 0; k < 14; k++) {
      const ka = (k / 14) * TAU;
      cb.bar(m.steelLight, Math.sin(ka) * 5.1, platY, Math.cos(ka) * 5.1, Math.sin(ka) * 5.1, platY + 1.15, Math.cos(ka) * 5.1, 0.085);
    }
    cb.box(m.yellow, 3.6, 0.42, 0.34, 0, platY + 0.42, 4.93);
    // warning lantern on the outer shoulder
    cb.sphere(m.amberLamp, 0.32, 0, -tiltLen * 0.2, 4.15, 1, 1, 1, 10, 7);

    const meshes = cb.finalize(group);
    for (const mesh of meshes) mesh.matrixAutoUpdate = false;
    group.position.copy(mid);
    group.quaternion.copy(q);
    group.rotateY(-a); // keep the ladder face pointing outward
    group.updateMatrixWorld(true);
    // bake into the global batcher by transforming geometry? Simpler: add to scene later via caller.
    // Here we hand the completed group back through the engine's scene:
    (group.userData as { __dynamic?: boolean }).__dynamic = true;
    columnGroups.push(group);

    // world-space hydraulic struts from the column shoulder to the drum
    const [sx, sy, sz] = P(a, topR - 2.4, topY - 5.5);
    const [dx, dy, dz] = P(a + 0.08, 25.2, 33.6);
    b.bar(m.steelLight, sx, sy, sz, dx, dy, dz, 0.85);
    b.bar(m.steelDark, sx + 0.8, sy - 0.8, sz - 0.5, dx, dy + 0.6, dz, 0.5);
    b.box(m.steelDark, 3.0, 2.4, 3.0, dx, dy, dz, a);
    b.box(m.steelDark, 3.2, 2.2, 3.2, sx, sy, sz, a);
    const [bx2, by2, bz2] = P(a, 26.3, 15.0);
    const [cx2, cy2, cz2] = P(a, 30.4, 27.4);
    b.bar(m.steelDark, bx2, by2, bz2, cx2, cy2, cz2, 0.6);
    // beacon on the top hinge
    const [px, py, pz] = P(a, topR, topY + 3.6);
    if (i % 2 === 0) {
      b.sphere(m.redLamp, 0.28, px, py, pz, 1, 1, 1, 8, 6);
      b.bar(m.steelDark, px, topY + 1.5, pz, px, py, pz, 0.16);
      beacons.push({ x: px, y: py, z: pz, group: 'aviation' });
    }
    // small work light on the catwalk
    const [lx, ly, lz] = P(a, topR + 5.6, baseY + (topY - baseY) * 0.46);
    glows.push({ x: lx, y: ly, z: lz, color: 'warm', size: 2.2 });
    void tilt;
  }
}

const columnGroups: THREE.Group[] = [];

function buildDrum(b: Batcher, m: MaterialLib, glows: GlowSpec[]): void {
  // drum body
  b.cyl(m.panel, 25.6, 27.2, 27.0, 0, 26.5, 0, 80);
  // heavy bands
  const bands: Array<[number, number, boolean]> = [
    [14.0, 1.3, false],
    [18.4, 1.0, false],
    [22.8, 1.1, true],
    [27.2, 1.0, false],
    [31.6, 1.1, true],
    [36.0, 1.0, false],
    [39.2, 1.4, false],
  ];
  for (const [y, h, yellow] of bands) {
    const r = 27.2 - ((y - 13) / 27) * 1.6 + 0.4;
    b.cyl(yellow ? m.yellow : m.steelDark, r, r, h, 0, y, 0, 80, 0, 0, 0, true);
    if (yellow) b.cyl(m.steelDark, r + 0.05, r + 0.05, 0.2, 0, y + h / 2 + 0.12, 0, 80, 0, 0, 0, true);
  }
  // vertical ribs
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + 0.05;
    const [x, , z] = P(a, 26.5, 26.5);
    b.box(m.steelDark, 1.25, 26.8, 1.35, x, 26.5, z, a);
    const [x2, , z2] = P(a, 27.05, 26.5);
    b.box(m.steelLight, 0.45, 25.8, 0.35, x2, 26.5, z2, a);
  }
  // service panels and louver band
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * TAU + 0.02;
    const y = i % 2 === 0 ? 16.6 : 20.4;
    const [x, , z] = P(a, 27.0, y + 1.3);
    b.box(m.steelBlue, 2.6, 2.6, 0.36, x, y + 1.3, z, a);
    b.box(m.steelDark, 3.0, 0.28, 0.5, x, y + 2.75, z, a);
    if (i % 4 === 0) {
      b.sphere(m.warmLamp, 0.17, Math.sin(a) * 27.4, y + 0.4, Math.cos(a) * 27.4, 1, 1, 1, 8, 6);
      const [gx, gy, gz] = P(a, 27.6, y + 0.4);
      glows.push({ x: gx, y: gy, z: gz, color: 'warm', size: 2.2 });
    }
  }
  // louver slats around y=24.6
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    const [x, , z] = P(a, 26.9, 25.0);
    b.box(m.steelLight, 1.8, 0.22, 0.4, x, 25.0, z, a, );
  }
  // 8 servo/arm housings around the upper drum
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + TAU / 16;
    const [x, , z] = P(a, 29.4, 35.4);
    b.box(m.steelBlue, 5.8, 6.6, 7.0, x, 35.2, z, a);
    b.box(m.steelDark, 6.3, 1.2, 7.5, x, 32.2, z, a);
    b.box(m.steelDark, 6.1, 1.0, 7.3, x, 38.6, z, a);
    const [hx, , hz] = P(a, 33.8, 35.4);
    tangentCyl(b, m.steelDark, 2.0, 5.4, 33.8, 35.4, a);
    b.cyl(m.steelLight, 0.8, 0.8, 5.8, hx, 35.4, hz, 14, 0, a, Math.PI / 2);
    const [hx2, , hz2] = P(a, 33.4, 39.8);
    b.box(m.yellow, 4.2, 0.5, 4.2, hx2, 39.6, hz2, a);
  }
  // glowing vent slits on the drum
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + TAU / 32;
    const [x, , z] = P(a, 27.25, 29.6);
    b.box(m.energyWindow, 1.5, 0.35, 0.28, x, 29.6, z, a);
  }
}

function buildCollarAndCrown(
  b: Batcher,
  m: MaterialLib,
  scene: THREE.Object3D,
  glows: GlowSpec[],
  beacons: BeaconSpec[],
): {
  coreWallMat: THREE.MeshBasicMaterial;
  bladeMat: THREE.MeshBasicMaterial;
  haloMat: THREE.MeshBasicMaterial;
} {
  // collar ring 40..45.8
  b.cyl(m.steelBlue, 30.2, 29.2, 5.2, 0, 42.8, 0, 96);
  b.cyl(m.steelDark, 30.6, 30.6, 0.9, 0, 40.6, 0, 96, 0, 0, 0, true);
  b.cyl(m.steelDark, 30.7, 30.7, 0.8, 0, 45.4, 0, 96, 0, 0, 0, true);
  b.cyl(m.yellow, 30.45, 30.45, 0.6, 0, 43.4, 0, 96, 0, 0, 0, true);
  // collar support brackets from the drum
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU + 0.05;
    const p0 = P(a, 26.2, 37.6);
    const p1 = P(a, 30.0, 40.7);
    b.bar(m.steelDark, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.6);
    const [x, , z] = P(a, 30.5, 41.8);
    b.box(m.steel, 1.0, 1.8, 0.6, x, 41.8, z, a);
  }
  // walkway deck + railing on top of collar
  b.ring(m.steelDark, 27.0, 32.4, 0, 46.0, 0, 0, TAU, 96);
  addArcBars(b, m.steelLight, 32.1, 47.75, 0, TAU, 96, 0.12);
  addArcBars(b, m.steelLight, 32.1, 47.1, 0, TAU, 96, 0.09);
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    const [x, , z] = P(a, 32.1, 46.0);
    b.bar(m.steelLight, x, 46.0, z, x, 47.8, z, 0.1);
    if (i % 6 === 0) {
      b.box(m.yellow, 1.5, 0.32, 0.28, Math.sin(a) * 31.6, 46.3, Math.cos(a) * 31.6, a);
      if (i % 12 === 0) {
        const [gx, gy, gz] = P(a, 32.3, 48.2);
        b.sphere(m.warmLamp, 0.22, gx, gy, gz, 1, 1, 1, 8, 6);
        glows.push({ x: gx, y: gy, z: gz, color: 'warm', size: 3.0 });
      }
    }
  }
  // collar base crown wall
  b.cyl(m.steelDark, 28.3, 28.3, 4.6, 0, 48.4, 0, 96);

  // --- crown plates (24, some missing / under construction) ---
  const plates = 24;
  const span = TAU / plates;
  // the gap faces the main tower crane at azimuth ~200° (kept on the crane side so it can reach)
  const missing = new Set([11, 12, 13, 14]);
  const halfBuilt = new Set([10, 15]);
  const baseY = 50.6;
  const fullH = 15.4;
  for (let i = 0; i < plates; i++) {
    const start = i * span + 0.02;
    const h = missing.has(i) ? 0 : halfBuilt.has(i) ? 7.0 : fullH;
    if (h <= 0) continue;
    const s = span - 0.04;
    const geo = arcExtrudeGeometry(25.3, 28.5, start, s, baseY, h);
    b.add(m.steelBlue, geo);
    geo.dispose();
    // top flange
    const g2 = arcExtrudeGeometry(25.1, 28.8, start, s, baseY + h - 0.55, 0.55);
    b.add(m.steelDark, g2);
    g2.dispose();
    // outer vertical ribs
    for (const k of [0.12, 0.5, 0.88]) {
      const a = start + s * k;
      const [x, , z] = P(a, 28.7, baseY + h / 2);
      b.box(m.steelDark, 0.95, h * 0.94, 0.75, x, baseY + h / 2, z, a);
    }
    // inner luminous coating edge? outer panel strip
    const aMid = start + s * 0.5;
    const [px, , pz] = P(aMid, 28.62, baseY + h * 0.52);
    b.box(m.panel, 2.0, h * 0.55, 0.22, px, baseY + h * 0.52, pz, aMid);
    // hazard top blocks on installed full plates
    if (h > fullH - 0.1) {
      const [hx, , hz] = P(aMid, 28.6, baseY + h - 0.2);
      b.box(m.yellow, 1.2, 0.35, 0.35, hx, baseY + h - 0.2, hz, aMid);
    }
    // lifting lug on top
    const [lx, , lz] = P(start + s * 0.5, 27.0, baseY + h + 0.5);
    b.box(m.steelDark, 1.0, 1.2, 0.6, lx, baseY + h + 0.5, lz, start + s * 0.5);
  }
  // inner crown support ring
  b.cyl(m.steelDark, 24.9, 25.3, 1.0, 0, 64.6, 0, 96, 0, 0, 0, true);

  // --- luminous core cavity ---
  const coreWallMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.25, 0.7, 1.25),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  coreWallMat.userData.baseColor = [0.55, 1.3, 2.0];
  // inner wall of the crown with blue glow
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(25.15, 25.15, 14.6, 80, 1, true), coreWallMat);
  wall.position.y = 57.4;
  wall.userData.noPrepass = true;
  wall.castShadow = false;
  wall.receiveShadow = false;
  scene.add(wall);
  // dark ribs on the inner glow wall, just inside it
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * TAU + 0.03;
    const [x, , z] = P(a, 25.05, 57.2);
    b.box(m.steelDark, 0.55, 14.2, 0.28, x, 57.2, z, a);
  }
  // glowing ring inlays on the inner wall
  for (const y of [51.2, 56.4, 62.6]) {
    const geo = new THREE.TorusGeometry(25.0, 0.16, 6, 96);
    const mesh = new THREE.Mesh(geo, coreWallMat);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.y = y;
    mesh.userData.noPrepass = true;
    scene.add(mesh);
  }

  // core support disc below the blades
  b.cyl(m.steelDark, 24.6, 24.6, 0.9, 0, 56.7, 0, 96);
  b.cyl(m.dark, 22.5, 22.5, 0.4, 0, 57.3, 0, 96);

  // 12 radial luminous blades + steel frames
  const bladeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 1.0, 1.45), toneMapped: false });
  bladeMat.userData.baseColor = [1.0, 1.7, 2.2];
  const bladeGeo = new THREE.BoxGeometry(2.7, 0.55, 17.6);
  const frameGeo = new THREE.BoxGeometry(0.42, 0.35, 17.2);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    const [x, , z] = P(a, 12.3, E.coreY);
    blade.position.set(x, E.coreY, z);
    blade.rotation.y = a;
    blade.userData.noPrepass = true;
    blade.castShadow = false;
    scene.add(blade);
    for (const off of [-1.2, 1.2]) {
      const rib = new THREE.Mesh(frameGeo, m.steelDark);
      const [fx, , fz] = P(a, 12.3, E.coreY + 0.38);
      const tx = Math.cos(a) * off;
      const tz = -Math.sin(a) * off;
      rib.position.set(fx + tx, E.coreY + 0.38, fz + tz);
      rib.rotation.y = a;
      rib.castShadow = true;
      scene.add(rib);
    }
    // outer blade-end cap
    const [cx, , cz] = P(a, 21.4, E.coreY + 0.15);
    b.box(m.steelDark, 3.2, 1.4, 1.4, cx, E.coreY + 0.15, cz, a);
  }
  // central hub
  b.cyl(m.steelDark, 3.7, 4.4, 2.6, 0, E.coreY + 0.4, 0, 32);
  b.cyl(m.steelLight, 2.2, 2.6, 1.2, 0, E.coreY + 2.1, 0, 24);
  b.cyl(m.steelDark, 1.0, 1.4, 2.2, 0, E.coreY + 3.2, 0, 16);
  const hubGlow = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.22, 6, 32), bladeMat);
  hubGlow.rotation.x = Math.PI / 2;
  hubGlow.position.y = E.coreY + 2.0;
  hubGlow.userData.noPrepass = true;
  scene.add(hubGlow);

  // halo above the core (visible only during tests)
  const haloMat = new THREE.MeshBasicMaterial({
    map: createBeamTexture(),
    color: new THREE.Color(0.35, 0.95, 1.7),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const halo = new THREE.Mesh(new THREE.CylinderGeometry(11, 22, 17, 40, 1, true), haloMat);
  halo.position.y = 66.5;
  halo.renderOrder = 5;
  halo.userData.noPrepass = true;
  halo.castShadow = false;
  scene.add(halo);

  // --- temporary scaffolding inside the crown gap (az 22°..68°) ---
  const gapA0 = DEG(161);
  const gapA1 = DEG(229);
  const scafR = 29.6;
  for (const da of [0, 0.5, 1]) {
    const a = gapA0 + (gapA1 - gapA0) * da;
    for (const dr of [-1.4, 1.4]) {
      const [x, , z] = P(a, scafR + dr, 0);
      b.bar(m.steelLight, x, 46.2, z, x, 70.5, z, 0.2);
    }
    for (let y = 47.4; y <= 70; y += 3.8) {
      const p0 = P(a, scafR - 1.4, y);
      const p1 = P(a, scafR + 1.4, y);
      b.bar(m.steelLight, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.13);
    }
  }
  for (let k = 0; k < 5; k++) {
    const y = 50.2 + k * 4.2;
    const p0 = P(gapA0, scafR, y);
    const p1 = P(gapA1, scafR, y);
    const mid0 = P((gapA0 + gapA1) / 2, scafR, y);
    b.bar(m.steelLight, p0[0], p0[1], p0[2], mid0[0], mid0[1], mid0[2], 0.14);
    b.bar(m.steelLight, mid0[0], mid0[1], mid0[2], p1[0], p1[1], p1[2], 0.14);
    // planks on alternate lifts
    if (k % 2 === 0) {
      for (let s = 0; s < 5; s++) {
        const aa = gapA0 + ((gapA1 - gapA0) * (s + 0.5)) / 5;
        const [x, , z] = P(aa, scafR, 0);
        b.box(m.steelDark, 0.8, 0.12, 3.4, x, y + 0.12, z, aa);
      }
    }
  }
  for (const da of [0.12, 0.88]) {
    const a = gapA0 + (gapA1 - gapA0) * da;
    const p0 = P(a, scafR, 47);
    const p1 = P(a + 0.11, scafR, 55);
    b.bar(m.yellow, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.1);
  }
  // work lamps in the gap
  for (const [da, y] of [
    [0.18, 53.4],
    [0.82, 59.4],
    [0.5, 66.4],
  ] as Array<[number, number]>) {
    const a = gapA0 + (gapA1 - gapA0) * da;
    const [x, , z] = P(a, scafR - 1.2, 0);
    b.box(m.steelDark, 0.5, 0.5, 0.5, x, y, z, a);
    b.sphere(m.amberLamp, 0.22, x, y - 0.4, z, 1, 1, 1, 8, 6);
    glows.push({ x, y: y - 0.4, z, color: 'amber', size: 3.0 });
  }
  // core test beacons (synced to the test cycle)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + TAU / 16;
    const [x, y, z] = P(a, 28.9, 48.2);
    b.sphere(m.blueLamp, 0.24, x, y, z, 1, 1, 1, 8, 6);
    beacons.push({ x, y, z, group: 'core' });
    glows.push({ x, y, z, color: 'blue', size: 2.6 });
  }
  return { coreWallMat, bladeMat, haloMat };
}

function buildPulsePipes(m: MaterialLib, scene: THREE.Object3D): Array<{ mat: THREE.MeshBasicMaterial; speed: number }> {
  const result: Array<{ mat: THREE.MeshBasicMaterial; speed: number }> = [];
  const defs: Array<{ deg: number; y0: number; y1: number; r: number; speed: number }> = [
    { deg: 100, y0: 13.5, y1: 39.2, r: 28.2, speed: 0.14 },
    { deg: 170, y0: 13.5, y1: 39.2, r: 28.0, speed: 0.11 },
    { deg: 245, y0: 13.5, y1: 39.2, r: 28.2, speed: 0.17 },
    { deg: 325, y0: 13.5, y1: 39.2, r: 28.0, speed: 0.12 },
  ];
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i];
    const a = DEG(d.deg);
    const tex = createPulseTexture(i + 1);
    const len = d.y1 - d.y0;
    tex.repeat.set(1, Math.max(1, Math.round(len / 7)));
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      color: new THREE.Color(0.7, 1.5, 2.2),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const geo = new THREE.CylinderGeometry(0.22, 0.22, len, 12, 1, true);
    const mesh = new THREE.Mesh(geo, mat);
    const [x, , z] = P(a, d.r, 0);
    mesh.position.set(x, (d.y0 + d.y1) / 2, z);
    mesh.userData.noPrepass = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 4;
    scene.add(mesh);
    result.push({ mat, speed: d.speed });
  }
  // pulsing strips along two fixed columns (world-space tilted cylinders)
  for (const [idx, speed] of [
    [0, 0.13],
    [4, 0.16],
  ] as Array<[number, number]>) {
    const a = (idx / 12) * TAU;
    const p0 = new THREE.Vector3(...P(a, 44.6, 6.0));
    const p1 = new THREE.Vector3(...P(a, 30.0, 30.26));
    const dir = p1.clone().sub(p0);
    const len = dir.length();
    const tex = createPulseTexture(20 + idx);
    tex.repeat.set(1, Math.max(1, Math.round(len / 6)));
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      color: new THREE.Color(0.7, 1.5, 2.2),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const geo = new THREE.CylinderGeometry(0.2, 0.2, len, 10, 1, true);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(p0).lerp(p1, 0.5);
    // offset outward from the column axis
    mesh.position.x += Math.sin(a) * 2.9;
    mesh.position.z += Math.cos(a) * 2.9;
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    mesh.userData.noPrepass = true;
    mesh.castShadow = false;
    scene.add(mesh);
    result.push({ mat, speed });
  }
  return result;
}

function buildHoist(m: MaterialLib, scene: THREE.Object3D): THREE.Group {
  const cb = new Batcher();
  cb.box(m.yellow, 2.6, 3.0, 2.4, 0, 1.5, 0);
  cb.box(m.steelDark, 2.76, 0.32, 2.56, 0, 3.05, 0);
  cb.box(m.steelDark, 2.76, 0.3, 2.56, 0, 0.15, 0);
  cb.box(m.glass, 2.66, 1.35, 0.08, 0, 1.95, 1.21);
  cb.box(m.steelDark, 0.08, 1.5, 0.14, 0, 1.95, 1.23);
  cb.box(m.warmLamp, 0.38, 0.26, 0.1, 0, 3.35, 1.1);
  cb.box(m.hazard, 2.7, 0.36, 2.5, 0, 0.72, 0);
  const cage = new THREE.Group();
  const meshes = cb.finalize(cage);
  for (const mesh of meshes) mesh.matrixAutoUpdate = false;
  scene.add(cage);
  return cage;
}

export function buildEngine(worldBatch: Batcher, m: MaterialLib, scene: THREE.Scene): EngineHandles {
  const S = CFG.engine.scale;
  const root = new THREE.Group();
  root.name = 'engine';
  root.scale.setScalar(S);
  scene.add(root);
  const eb = new Batcher();
  const glows: GlowSpec[] = [];
  const beacons: BeaconSpec[] = [];
  const steamVents: SteamSpec[] = [];
  const padGlows: GlowSpec[] = [];
  const padBeacons: BeaconSpec[] = [];

  columnGroups.length = 0;
  buildApron(eb, m, glows);
  buildTerraces(eb, m, glows);
  buildFixedColumns(eb, m, glows, beacons);
  buildDrum(eb, m, glows);
  const core = buildCollarAndCrown(eb, m, root, glows, beacons);
  for (const g of columnGroups) root.add(g);

  // temporary vent stacks on the collar (steam during tests)
  for (const [deg, h] of [
    [140, 5.2],
    [235, 4.0],
    [345, 4.6],
  ] as Array<[number, number]>) {
    const a = DEG(deg);
    const [x, , z] = P(a, 29.6, 0);
    eb.cyl(m.steelDark, 0.5, 0.7, h, x, 46.0 + h / 2, z, 14);
    eb.cyl(m.steel, 0.66, 0.66, 0.5, x, 46.0 + h - 0.2, z, 14);
    eb.torus(m.yellow, 0.6, 0.08, x, 46.0 + h * 0.55, z, Math.PI / 2, 0, 0);
    steamVents.push({ x, y: 46.0 + h + 0.3, z, spread: 1.0, rise: 7.5, rate: 0.55 });
  }

  // hoist mast (rail + cage) on the drum at azimuth 66 deg
  const ha = DEG(66);
  const hr = 31.6;
  const [hx, , hz] = P(ha, hr, 0);
  for (const off of [-0.5, 0.5]) {
    eb.bar(m.steelLight, hx + Math.cos(ha) * off, 2.4, hz - Math.sin(ha) * off, hx + Math.cos(ha) * off, 66, hz - Math.sin(ha) * off, 0.16);
  }
  for (let y = 4; y <= 66; y += 3.2) {
    eb.bar(m.steelLight, hx - Math.cos(ha) * 0.5, y, hz + Math.sin(ha) * 0.5, hx + Math.cos(ha) * 0.5, y, hz - Math.sin(ha) * 0.5, 0.12);
    eb.bar(m.steelDark, hx, y, hz, Math.sin(ha) * 27.4, y, Math.cos(ha) * 27.4, 0.14);
  }
  const hoistCage = buildHoist(m, root);
  hoistCage.position.set(hx, 22, hz);
  hoistCage.rotation.y = ha;

  // crane pads (world space, outside the scaled engine root)
  for (const slot of CRANE_SLOTS) {
    const [x, , z] = P(slot.azimuth, slot.radius, 0);
    worldBatch.box(m.concreteDark, 8.6, 0.75, 8.6, x, 0.37, z, slot.azimuth);
    worldBatch.box(m.hazard, 8.9, 0.16, 0.85, x, 0.82, z, slot.azimuth);
    worldBatch.box(m.hazard, 0.85, 0.16, 8.9, x, 0.82, z, slot.azimuth);
    for (const [ox, oz] of [
      [-3.3, -3.3],
      [3.3, -3.3],
      [-3.3, 3.3],
      [3.3, 3.3],
    ] as Array<[number, number]>) {
      const ca = Math.cos(slot.azimuth);
      const sa = Math.sin(slot.azimuth);
      const wx = x + ox * ca + oz * sa;
      const wz = z - ox * sa + oz * ca;
      worldBatch.sphere(m.amberLamp, 0.26, wx, 1.05, wz, 1, 1, 1, 8, 6);
      padGlows.push({ x: wx, y: 1.05, z: wz, color: 'amber', size: 2.4 });
    }
  }

  // work light masts on the apron edge, lighting the columns
  for (const deg of [50, 140, 230, 320]) {
    const a = DEG(deg);
    const [x, , z] = P(a, 60.2, 0);
    eb.cyl(m.steelDark, 0.22, 0.32, 13, x, 6.7, z, 10);
    eb.box(m.steelDark, 1.6, 0.35, 0.9, x, 13.3, z, a);
    const [lx, ly, lz] = P(a, 59.6, 12.95);
    eb.box(m.warmLamp, 1.2, 0.25, 0.3, lx, ly, lz, a);
    glows.push({ x: lx, y: ly, z: lz, color: 'warm', size: 5.5 });
    beacons.push({ x, y: 14.1, z, group: 'amber' });
    eb.sphere(m.amberLamp, 0.2, x, 14.1, z, 1, 1, 1, 8, 6);
  }

  // lift seat for the crane carrying the missing crown plate
  const seatA = DEG(195);
  const liftSeat = new THREE.Vector3(...P(seatA, 28.2, 51.0)).multiplyScalar(S);

  const pulseMats = buildPulsePipes(m, root);
  eb.finalize(root);

  // handles live in world space; scale every local-space position
  for (const g of glows) {
    g.x *= S;
    g.y *= S;
    g.z *= S;
    g.size *= S;
  }
  for (const bcn of beacons) {
    bcn.x *= S;
    bcn.y *= S;
    bcn.z *= S;
  }
  for (const v of steamVents) {
    v.x *= S;
    v.y *= S;
    v.z *= S;
    v.spread *= S;
    v.rise *= S;
  }
  glows.push(...padGlows);
  beacons.push(...padBeacons);

  return {
    coreWallMat: core.coreWallMat,
    bladeMat: core.bladeMat,
    coreLightPos: new THREE.Vector3(0, 60, 0).multiplyScalar(S),
    steamVents,
    pulseMats,
    hoistCage,
    haloMat: core.haloMat,
    liftSeat,
    glows,
    beacons,
  };
}
