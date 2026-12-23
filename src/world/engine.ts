import * as THREE from 'three';
import { Batcher, trs } from './Batcher';
import { CFG } from '../config';
import type { MaterialLib } from '../render/materials';
import { createPulseTexture } from '../render/textures';
import type { BeaconSpec, GlowSpec, SteamSpec } from './types';

const TAU = Math.PI * 2;
const DEG = THREE.MathUtils.degToRad;

export interface CraneSlot {
  azimuth: number;
  radius: number;
  height: number;
  jib: number;
  kind: 'plate' | 'steel' | 'bucket' | 'beam';
  phase: number;
}

/** Four giant construction cranes standing outside the ring road (5-8m tall = 1-1.6km real). */
export const CRANE_SLOTS: CraneSlot[] = [
  { azimuth: DEG(20), radius: 94.5, height: 6.2, jib: 4.8, kind: 'steel', phase: 0.12 },
  { azimuth: DEG(110), radius: 94.5, height: 6.8, jib: 5.0, kind: 'bucket', phase: 0.46 },
  { azimuth: DEG(200), radius: 94.5, height: 7.6, jib: 5.6, kind: 'plate', phase: 0.0 },
  { azimuth: DEG(290), radius: 94.5, height: 5.8, jib: 4.5, kind: 'beam', phase: 0.72 },
];

/** Three fuel viaducts riding bay centre-lines so they never touch the ribs. */
export const BRIDGE_SLOTS: Array<{ azimuth: number }> = [
  { azimuth: DEG(45) },
  { azimuth: DEG(180) },
  { azimuth: DEG(270) },
];

export interface EngineHandles {
  /** Emissive burner cells of the dish and its inner rim lining. */
  burnerMat: THREE.MeshBasicMaterial;
  /** Additive heat glow sheet on the inner rim wall. */
  wallGlowMat: THREE.MeshBasicMaterial;
  /** Emissive hub rings and accent lights. */
  bladeMat: THREE.MeshBasicMaterial;
  coreLightPos: THREE.Vector3;
  steamVents: SteamSpec[];
  pulseMats: Array<{ mat: THREE.MeshBasicMaterial; speed: number }>;
  hoistCage: THREE.Group;
  liftSeat: THREE.Vector3;
  glows: GlowSpec[];
  beacons: BeaconSpec[];
  /** World-space origin and radius of the exhaust column rising from the top dish. */
  flameBase: THREE.Vector3;
  flameRadius: number;
  /** World-space mounting point for the shoulder service robot. */
  collarSeat: THREE.Vector3;
  /** Scale of the upper assembly (kept at 1). */
  topScale: number;
  /** World-space height of the crown top. */
  topY: number;
  /** Curves (outer -> terminal) of the three fuel viaducts for the transport rigs. */
  bridgeCurves: THREE.CatmullRomCurve3[];
}

// Local (pre-XZ-scale) radii; all Y values are world metres (root scale is (S, 1, S)).
const RING_IN = 61.8;
const RING_OUT = 66.2;
const WALL_TOP = 1.8;
const PIT_Y = -10.0;
const RIB_N = 8;
const RIB_OUT_R = 61.6;
const RIB_OUT_Y = -4.95;
const RIB_IN_R = 31.0;
const RIB_IN_Y = 19.0;

const ribAngle = (i: number) => TAU / 16 + (i * TAU) / RIB_N;
const bayAngle = (i: number) => (i * TAU) / RIB_N;

// hourglass plan-form of the ribs: wide hub, pinched waist, flaring clawed foot
const RIB_WIDTH_KEYS: Array<[number, number]> = [
  [0.0, 9.3],
  [0.14, 8.7],
  [0.36, 6.0],
  [0.5, 5.0],
  [0.62, 5.4],
  [0.8, 7.4],
  [0.92, 9.2],
  [1.0, 10.2],
];
function ribWidthAtT(t: number): number {
  for (let i = 0; i < RIB_WIDTH_KEYS.length - 1; i++) {
    const [t0, v0] = RIB_WIDTH_KEYS[i];
    const [t1, v1] = RIB_WIDTH_KEYS[i + 1];
    if (t <= t1) {
      const s = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
      const e = s * s * (3 - 2 * s);
      return v0 + (v1 - v0) * e;
    }
  }
  return RIB_WIDTH_KEYS[RIB_WIDTH_KEYS.length - 1][1];
}
const ribYAtR = (r: number) => RIB_OUT_Y + ((RIB_OUT_R - r) / (RIB_OUT_R - RIB_IN_R)) * (RIB_IN_Y - RIB_OUT_Y);

// viaduct profile in world metres
const BRIDGE_W = 1.8;
const BRIDGE_TERM_R = 38.5;
function bridgeDeckY(r: number): number {
  if (r >= 86) return 0.4 + ((100 - r) / 14) * 4.2;
  if (r >= 74) return 4.6;
  if (r >= BRIDGE_TERM_R) return 4.6 - (74 - r) * 0.2;
  return -2.5;
}

function P(a: number, r: number, y: number): [number, number, number] {
  return [Math.sin(a) * r, y, Math.cos(a) * r];
}

/** point at azimuth a, radius r, height y, offset sideways along the tangent */
function PT(a: number, r: number, y: number, off: number): [number, number, number] {
  return [Math.sin(a) * r + Math.cos(a) * off, y, Math.cos(a) * r - Math.sin(a) * off];
}

function mulberry(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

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
  geo.applyMatrix4(
    new THREE.Matrix4().makeTranslation(0, baseY, 0).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)),
  );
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

function addArcTorus(b: Batcher, mat: THREE.Material, radius: number, tube: number, y: number): void {
  b.torus(mat, radius, tube, 0, y, 0, Math.PI / 2, 0, 0, TAU, 6, 96);
}

// ---------------------------------------------------------------------------
// ring wall, pit floor
// ---------------------------------------------------------------------------

function buildRingWall(b: Batcher, m: MaterialLib, glows: GlowSpec[], beacons: BeaconSpec[]): void {
  // outer mass and 10m deep underground retaining wall
  // open-ended so the wall never caps the pit; the walkway ring closes the top rim
  b.cyl(m.concreteDark, RING_OUT, RING_OUT + 0.2, 12.2, 0, (WALL_TOP - 10.4) / 2, 0, 96, 0, 0, 0, true);
  b.cyl(m.concreteBack, RING_IN, RING_IN, 11.8, 0, (WALL_TOP + PIT_Y) / 2, 0, 96, 0, 0, 0, true);
  // top walkway deck
  b.ring(m.concrete, RING_IN + 0.05, RING_OUT + 0.05, 0, WALL_TOP + 0.02, 0, 0, TAU, 96);
  // vertical ribs and yellow markers on the inner pit wall
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU + 0.02;
    const [x, , z] = P(a, RING_IN - 0.25, 0);
    b.box(i % 3 === 0 ? m.steel : m.steelDark, 0.85, 11.0, 0.8, x, (WALL_TOP + PIT_Y) / 2, z, a);
    if (i % 6 === 0) {
      const [yx, , yz] = P(a, RING_IN - 0.75, -0.4);
      b.box(m.yellow, 1.7, 0.55, 0.55, yx, -0.4, yz, a);
    }
  }
  // yellow/steel edge blocks on the rim
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    b.box(i % 2 === 0 ? m.yellow : m.steelDark, 1.5, 0.24, 0.42, Math.sin(a) * (RING_IN + 0.55), WALL_TOP + 0.16, Math.cos(a) * (RING_IN + 0.55), a);
    if (i % 3 === 0) {
      b.box(m.hazard, 2.0, 0.26, 0.3, Math.sin(a) * (RING_OUT - 0.3), WALL_TOP + 0.16, Math.cos(a) * (RING_OUT - 0.3), a);
    }
  }
  // inner and outer railings
  for (const [rr, n] of [
    [RING_IN + 0.35, 96],
    [RING_OUT - 0.3, 96],
  ] as Array<[number, number]>) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      b.bar(m.steelLight, Math.sin(a) * rr, WALL_TOP, Math.cos(a) * rr, Math.sin(a) * rr, WALL_TOP + 0.95, Math.cos(a) * rr, 0.1);
    }
    addArcBars(b, m.steelLight, rr, WALL_TOP + 0.97, 0, TAU, 96, 0.1);
    addArcBars(b, m.steelLight, rr, WALL_TOP + 0.5, 0, TAU, 96, 0.075);
  }
  // luminous marker lamps around the rim
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + 0.15;
    const [x, y, z] = P(a, RING_OUT - 0.15, WALL_TOP + 1.1);
    b.box(m.steelDark, 0.42, 0.4, 0.42, x, WALL_TOP + 0.98, z);
    b.sphere(m.warmLamp, 0.2, x, y, z, 1, 1, 1, 8, 6);
    glows.push({ x, y, z, color: 'warm', size: 2.4 });
    if (i % 3 === 0) beacons.push({ x, y, z, group: 'amber' });
  }
  // access stairs outside the wall at the four main axes
  for (const ad of [0, 90, 180, 270]) {
    const a = DEG(ad);
    const steps = 6;
    for (let s = 0; s < steps; s++) {
      const rr = 68.6 - s * 0.48;
      const yy = 0.2 + s * 0.27;
      const [sx, , sz] = P(a, rr, 0);
      b.box(s >= 4 ? m.hazard : m.concrete, 4.8, 0.28, 0.75, sx, yy, sz, a);
    }
    for (const side of [-1, 1]) {
      const p0 = PT(a, 68.8, 0.9, side * 2.2);
      const p1 = PT(a, 66.1, 2.45, side * 2.2);
      b.bar(m.steelLight, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.1);
      for (const t of [0.1, 0.5, 0.9]) {
        const px = p0[0] + (p1[0] - p0[0]) * t;
        const py = p0[1] + (p1[1] - p0[1]) * t;
        const pz = p0[2] + (p1[2] - p0[2]) * t;
        b.bar(m.steelLight, px, py - 0.9, pz, px, py, pz, 0.08);
      }
    }
    const [bx, , bz] = P(a, 68.2, 0);
    b.box(m.concrete, 5.6, 0.22, 2.0, bx, 0.06, bz, a);
  }
}

function buildPitFloor(b: Batcher, m: MaterialLib): void {
  // outer shelf + deeper central sump under the city / tower base
  b.cyl(m.concreteWet, RING_IN + 0.1, RING_IN + 0.1, 0.6, 0, PIT_Y - 0.3, 0, 96);
  b.cyl(m.steelDark, 48.5, 48.5, 0.5, 0, PIT_Y - 0.45, 0, 96, 0, 0, 0, true);
  b.cyl(m.concreteDark, 48.2, 48.2, 0.5, 0, PIT_Y - 0.25, 0, 96);
  // radial floor joints
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU + 0.04;
    const [x, , z] = P(a, 54.5, 0);
    b.box(m.steelDark, 0.35, 0.14, 14.5, x, PIT_Y + 0.02, z, a);
  }
  // drainage / utility ring trenches
  addArcBars(b, m.steelDark, 58.4, PIT_Y + 0.14, 0, TAU, 96, 0.5, 0);
  addArcBars(b, m.steelDark, 34.0, PIT_Y + 0.14, 0, TAU, 72, 0.55, 0);
  addArcBars(b, m.energyWindow, 58.4, PIT_Y + 0.18, 0.08, 0.08 + TAU * 0.12, 12, 0.14);
  addArcBars(b, m.energyWindow, 58.4, PIT_Y + 0.18, TAU * 0.4, TAU * 0.52, 12, 0.14);
}

// ---------------------------------------------------------------------------
// radial ribs (curved hourglass armour shell, foot bearing on the deep wall)
// ---------------------------------------------------------------------------

function addRib(b: Batcher, m: MaterialLib, a: number, rng: () => number, glows: GlowSpec[]): void {
  const rOut = RIB_OUT_R;
  const yOut = RIB_OUT_Y;
  const rIn = RIB_IN_R;
  const yIn = RIB_IN_Y;
  const yBase = PIT_Y;
  const NT = 16;

  const rAt = (t: number) => rOut + (rIn - rOut) * t;
  const yAt = (t: number) => yOut + (yIn - yOut) * t;
  const wAtT = ribWidthAtT;

  // ---- lofted faceted armour shell ----
  const sec: Array<[number, number]> = [
    [-1.07, -1],
    [-1.0, -0.28],
    [-0.52, 0.8],
    [0, 1.32],
    [0.52, 0.8],
    [1.0, -0.28],
    [1.07, -1],
  ];
  const ringPt = (t: number, j: number): [number, number, number] => {
    const w = wAtT(t);
    const yTop = yAt(t);
    const r = rAt(t);
    const [of, dy] = sec[j];
    const y = dy === -1 ? yBase : yTop + dy;
    return PT(a, r, y, of * w);
  };
  const rings: Array<Array<[number, number, number]>> = [];
  for (let i = 0; i <= NT; i++) {
    const t = i / NT;
    const rr: Array<[number, number, number]> = [];
    for (let j = 0; j < sec.length; j++) rr.push(ringPt(t, j));
    rings.push(rr);
  }
  const pos: number[] = [];
  const uvs: number[] = [];
  const pushTri = (p: [number, number, number], q: [number, number, number], s: [number, number, number]) => {
    pos.push(p[0], p[1], p[2], q[0], q[1], q[2], s[0], s[1], s[2]);
    uvs.push(
      (p[0] + p[2]) * 0.05,
      p[1] * 0.05,
      (q[0] + q[2]) * 0.05,
      q[1] * 0.05,
      (s[0] + s[2]) * 0.05,
      s[1] * 0.05,
    );
  };
  for (let i = 0; i < NT; i++) {
    for (let j = 0; j < sec.length - 1; j++) {
      const A = rings[i][j];
      const B = rings[i][j + 1];
      const C = rings[i + 1][j + 1];
      const D = rings[i + 1][j];
      pushTri(A, B, C);
      pushTri(A, C, D);
    }
  }
  for (const idx of [0, NT]) {
    const rr = rings[idx];
    pushTri(rr[0], rr[3], rr[sec.length - 1]);
  }
  const shellGeo = new THREE.BufferGeometry();
  shellGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  shellGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  shellGeo.computeVertexNormals();
  b.add(m.armorBack, shellGeo);
  shellGeo.dispose();

  // armour seam ridges along both shoulder creases + highlight lips on the outer edge
  const seam: Array<{ L: [number, number, number]; R: [number, number, number] }> = [];
  for (let i = 1; i < NT; i++) {
    const t = i / NT;
    const w = wAtT(t);
    const yTop = yAt(t);
    const r = rAt(t);
    seam.push({
      L: PT(a, r, yTop + 0.34, 0.78 * w),
      R: PT(a, r, yTop + 0.34, -0.78 * w),
    });
  }
  for (let i = 0; i < seam.length - 1; i++) {
    const p = seam[i];
    const q = seam[i + 1];
    b.bar(m.steelDark, p.L[0], p.L[1], p.L[2], q.L[0], q.L[1], q.L[2], 0.34, 0.28);
    b.bar(m.steelDark, p.R[0], p.R[1], p.R[2], q.R[0], q.R[1], q.R[2], 0.34, 0.28);
    const tA = (i + 1) / NT;
    const tB = (i + 2) / NT;
    for (const side of [-1, 1]) {
      const pa = PT(a, rAt(tA), yAt(tA) - 0.1, side * wAtT(tA) * 0.965);
      const pb = PT(a, rAt(tB), yAt(tB) - 0.1, side * wAtT(tB) * 0.965);
      b.bar(m.steel, pa[0], pa[1], pa[2], pb[0], pb[1], pb[2], 0.28, 0.24);
    }
  }

  // ---- dark machinery spine with rounded covers (skips the pad zone) ----
  const spineSeg = (t0: number, t1: number, width: number, thick: number, up: number, mat: THREE.Material) => {
    const A = PT(a, rAt(t0), yAt(t0) + up, 0);
    const B = PT(a, rAt(t1), yAt(t1) + up, 0);
    b.slab(mat, A[0], A[1], A[2], B[0], B[1], B[2], width, thick);
  };
  spineSeg(0.04, 0.3, 2.1, 0.55, 1.38, m.steelDark);
  spineSeg(0.56, 0.93, 2.2, 0.58, 1.38, m.steelDark);
  spineSeg(0.06, 0.28, 1.3, 0.18, 1.72, m.steel);
  spineSeg(0.6, 0.76, 1.35, 0.2, 1.74, m.steelBlue);
  spineSeg(0.79, 0.9, 1.35, 0.2, 1.74, m.steelBlue);
  for (const t of [0.1, 0.17, 0.24, 0.6, 0.68, 0.76, 0.84, 0.9]) {
    const c = PT(a, rAt(t), yAt(t) + 1.7, 0);
    b.box(m.steelDark, 2.3, 0.26, 0.4, c[0], c[1], c[2], a);
  }
  for (const [t, w, h, d] of [
    [0.16, 1.9, 0.44, 2.8],
    [0.66, 2.0, 0.52, 3.3],
    [0.84, 1.8, 0.42, 2.5],
  ] as Array<[number, number, number, number]>) {
    const c = PT(a, rAt(t), yAt(t) + 1.62 + h / 2, 0);
    b.box(m.steelDark, w, h, d, c[0], c[1], c[2], a);
    b.box(m.steelBlue, w * 0.72, 0.14, d * 0.72, c[0], c[1] + h / 2 + 0.07, c[2], a);
  }

  // ---- signature oval shield pad at the lower-middle of the spine ----
  {
    const t = 0.42;
    const r = rAt(t);
    const yc = yAt(t) + 1.66;
    const c = P(a, r, yc);
    const pad = new THREE.CylinderGeometry(1, 1, 0.8, 36);
    b.add(m.steelDark, pad, trs(c[0], c[1], c[2], 0, a, 0, 4.85, 1, 6.4));
    pad.dispose();
    const rim = new THREE.CylinderGeometry(1, 1, 0.28, 36);
    b.add(m.steelDark, rim, trs(c[0], c[1] + 0.5, c[2], 0, a, 0, 4.1, 1, 5.5));
    rim.dispose();
    const hatch = new THREE.CylinderGeometry(1, 1, 0.26, 24);
    b.add(m.steel, hatch, trs(c[0], c[1] + 0.78, c[2], 0, a, 0, 1.85, 1, 2.75));
    hatch.dispose();
    b.box(m.yellow, 1.65, 0.2, 0.38, c[0], c[1] + 0.96, c[2], a);
    for (const off of [-5.1, 5.1]) {
      const cc = PT(a, r, yc + 0.25, off);
      b.sphere(m.warmLamp, 0.16, cc[0], cc[1], cc[2], 1, 1, 1, 8, 6);
      glows.push({ x: cc[0], y: cc[1], z: cc[2], color: 'warm', size: 1.6 });
    }
  }

  // ---- three rounded claw lobes gripping the deep retaining wall ----
  for (const [lf, rShift, sx, sy, sz] of [
    [-0.6, 0.7, 2.4, 1.7, 2.9],
    [0.0, 1.15, 2.7, 1.9, 2.6],
    [0.6, 0.7, 2.4, 1.7, 2.9],
  ] as Array<[number, number, number, number, number]>) {
    const w = wAtT(0.04) * lf;
    const r = rOut + rShift;
    const c = PT(a, r, yOut - 0.1, w);
    const g = new THREE.SphereGeometry(1, 16, 12);
    b.add(m.armor, g, trs(c[0], c[1], c[2], 0, a, 0, sx, sy, sz));
    g.dispose();
    const c2 = PT(a, r - 0.8, yOut + sy * 0.56, w * 0.95);
    b.sphere(m.snow, 1, c2[0], c2[1], c2[2], 1.2, 0.2, 1.45, 10, 6);
  }
  for (const side of [-1, 1]) {
    const c = PT(a, rOut - 2.2, yOut + 0.55, side * (wAtT(0.08) - 0.4));
    b.box(m.yellow, 0.5, 0.3, 1.8, c[0], c[1], c[2], a);
  }

  // ---- snow caught in the shoulder creases ----
  for (let k = 0; k < 4; k++) {
    const t = 0.08 + k * 0.11 + rng() * 0.03;
    const side = k % 2 === 0 ? 1 : -1;
    const c = PT(a, rAt(t), yAt(t) + 0.6, side * wAtT(t) * 0.52);
    b.sphere(m.snow, 1, c[0], c[1], c[2], 1.2 + rng() * 0.8, 0.16, 0.55 + rng() * 0.35, 10, 6);
  }
}

// ---------------------------------------------------------------------------
// pointed connecting arches between neighbouring ribs
// ---------------------------------------------------------------------------

function addArch(b: Batcher, m: MaterialLib, bay: number, rng: () => number, glows: GlowSpec[]): void {
  // Thick pointed-arch web bridging the hub ends of two neighbouring ribs, right under the shoulder ring.
  const rIn = 33.6;
  const rOut = 37.6;
  const half = 0.172; // rad each side of the bay centre (embeds into the rib flanks)
  const STEPS = 22;
  const yBot = (u: number) => 4.8 + (14.3 - 4.8) * (1 - Math.pow(Math.min(1, u), 2.1));
  const yTop = (u: number) => yBot(u) + 1.5 + 2.6 * (1 - Math.pow(Math.min(1, u), 1.8));

  const pos: number[] = [];
  const uvs: number[] = [];
  const pushTri = (p: [number, number, number], q: [number, number, number], s: [number, number, number]) => {
    pos.push(p[0], p[1], p[2], q[0], q[1], q[2], s[0], s[1], s[2]);
    uvs.push(p[0] * 0.06, p[1] * 0.06, q[0] * 0.06, q[1] * 0.06, s[0] * 0.06, s[1] * 0.06);
  };
  const ringAt = (i: number): Array<[number, number, number]> => {
    const phi = -half + (2 * half * i) / STEPS;
    const u = Math.abs(phi) / half;
    const ang = bay + phi;
    const yb = yBot(u);
    const yt = yTop(u);
    return [
      [Math.sin(ang) * rIn, yb, Math.cos(ang) * rIn],
      [Math.sin(ang) * rOut, yb, Math.cos(ang) * rOut],
      [Math.sin(ang) * rOut, yt, Math.cos(ang) * rOut],
      [Math.sin(ang) * rIn, yt, Math.cos(ang) * rIn],
    ];
  };
  const prev = ringAt(0);
  for (let i = 1; i <= STEPS; i++) {
    const cur = ringAt(i);
    for (let j = 0; j < 4; j++) {
      const j2 = (j + 1) % 4;
      const A = prev[j];
      const B = prev[j2];
      const C = cur[j2];
      const D = cur[j];
      pushTri(A, B, C);
      pushTri(A, C, D);
    }
    prev.splice(0, 4, ...cur);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geo.computeVertexNormals();
  b.add(m.armorBack, geo);
  geo.dispose();

  const rMid = (rIn + rOut) / 2;
  // extrados ridge + soffit edge + armour seams on the outer face
  for (let i = 0; i < 12; i++) {
    const phi0 = -half * 0.9 + (half * 1.8 * i) / 12;
    const phi1 = -half * 0.9 + (half * 1.8 * (i + 1)) / 12;
    const y0 = yTop(Math.abs(phi0) / half) + 0.08;
    const y1 = yTop(Math.abs(phi1) / half) + 0.08;
    b.bar(m.steelDark, Math.sin(bay + phi0) * rMid, y0, Math.cos(bay + phi0) * rMid, Math.sin(bay + phi1) * rMid, y1, Math.cos(bay + phi1) * rMid, 0.42, 0.3);
  }
  for (let i = 0; i < 12; i++) {
    const phi0 = -half * 0.88 + (half * 1.76 * i) / 12;
    const phi1 = -half * 0.88 + (half * 1.76 * (i + 1)) / 12;
    const y0 = yBot(Math.abs(phi0) / half) - 0.06;
    const y1 = yBot(Math.abs(phi1) / half) - 0.06;
    b.bar(m.steel, Math.sin(bay + phi0) * rOut, y0, Math.cos(bay + phi0) * rOut, Math.sin(bay + phi1) * rOut, y1, Math.cos(bay + phi1) * rOut, 0.34, 0.26);
    b.bar(m.steelDark, Math.sin(bay + phi0) * rIn, y0, Math.cos(bay + phi0) * rIn, Math.sin(bay + phi1) * rIn, y1, Math.cos(bay + phi1) * rIn, 0.3, 0.24);
  }
  for (const f of [-0.62, -0.32, 0, 0.32, 0.62]) {
    const ang = bay + f * half;
    const u = Math.abs(f);
    const yb = yBot(u);
    const yt = yTop(u);
    b.bar(m.steelDark, Math.sin(ang) * (rOut + 0.06), yb + 0.15, Math.cos(ang) * (rOut + 0.06), Math.sin(ang) * (rOut + 0.06), yt - 0.12, Math.cos(ang) * (rOut + 0.06), 0.28, 0.24);
  }
  // yellow crown marker + snow on the extrados
  {
    const [x, z] = P(bay, rMid, 0);
    const crownTop = yTop(0);
    b.box(m.yellow, 1.7, 0.3, 2.9, x, crownTop + 0.2, z, bay);
    for (const off of [-0.07, 0.0, 0.07]) {
      const [sx, , sz] = P(bay + off, rMid, 0);
      b.sphere(m.snow, 1, sx, crownTop + 0.26 + rng() * 0.05, sz, 1.5, 0.16, 2.0, 10, 6);
    }
    // warm lamp under the soffit apex
    const [lx, , lz] = P(bay, rMid + 1.2, 0);
    const lampY = yBot(0) - 0.18;
    b.sphere(m.warmLamp, 0.17, lx, lampY, lz, 1, 1, 1, 8, 6);
    glows.push({ x: lx, y: lampY, z: lz, color: 'warm', size: 2.0 });
  }
  // armoured springing blocks where the arch meets each rib flank
  for (const side of [-1, 1]) {
    const [x, , z] = PT(bay, rMid, 0, side * half * rMid);
    b.box(m.steelDark, 1.5, 2.6, 4.4, x, 5.6, z, bay);
    const [x2, , z2] = PT(bay, rMid, 0, side * half * rMid * 0.98);
    b.box(m.steelBlue, 1.7, 0.5, 4.6, x2, 7.0, z2, bay);
    const [x3, , z3] = PT(bay, rMid, 0, side * half * rMid * 0.98);
    b.box(m.hazard, 1.6, 0.35, 0.7, x3, 5.9, z3, bay);
  }
  // a pair of short vertical brace ribs under the haunches
  for (const side of [-1, 1]) {
    const ang = bay + side * half * 0.55;
    const yb = yBot(0.55);
    b.bar(m.steelDark, Math.sin(ang) * rMid, yb - 0.1, Math.cos(ang) * rMid, Math.sin(ang) * rMid, yb + 1.6, Math.cos(ang) * rMid, 0.3, 0.28);
  }
}

// ---------------------------------------------------------------------------
// central tower (flattened to the approved 1:200 vertical table)
// ---------------------------------------------------------------------------

function buildTower(
  b: Batcher,
  m: MaterialLib,
  root: THREE.Object3D,
  glows: GlowSpec[],
  beacons: BeaconSpec[],
): { burnerMat: THREE.MeshBasicMaterial; wallGlowMat: THREE.MeshBasicMaterial; bladeMat: THREE.MeshBasicMaterial } {
  const baseBot = PIT_Y;
  const baseTop = 19.0;
  // base drum from pit floor to the shoulder ring
  b.cyl(m.panel, 26.2, 27.2, baseTop - baseBot, 0, (baseBot + baseTop) / 2, 0, 80);
  for (const y of [-7.4, -3.6, 0.4, 4.4, 8.6, 12.8, 16.4, 18.3]) {
    const rr = 27.2 + ((y - baseBot) / (baseTop - baseBot)) * -0.9 + 0.35;
    b.cyl(m.steelDark, rr, rr, 0.65, 0, y, 0, 80, 0, 0, 0, true);
  }
  for (const y of [6.5, 14.8]) {
    const rr = 27.2 + ((y - baseBot) / (baseTop - baseBot)) * -0.9 + 0.38;
    b.cyl(m.yellow, rr, rr, 0.5, 0, y, 0, 80, 0, 0, 0, true);
  }
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * TAU + 0.06;
    const [x, , z] = P(a, 26.75, 0);
    b.box(m.steelDark, 1.15, 28.0, 1.1, x, 4.5, z, a);
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU + 0.02;
    const y = i % 2 === 0 ? 1.2 : 8.8;
    const [x, , z] = P(a, 27.05, y);
    b.box(m.steelBlue, 2.5, 2.0, 0.36, x, y, z, a);
    if (i % 3 === 0) {
      const [gx, , gz] = P(a, 27.5, y + 1.0);
      b.sphere(m.warmLamp, 0.15, gx, y + 1.0, gz, 1, 1, 1, 8, 6);
      glows.push({ x: gx, y: y + 1.0, z: gz, color: 'warm', size: 1.4 });
    }
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + TAU / 32;
    const [x, , z] = P(a, 27.08, 11.4);
    b.box(m.energyWindow, 2.1, 0.26, 0.26, x, 11.4, z, a);
  }

  // 8 portal doors at bay centres (45 deg multiples), incl. fuel ports at 180 / 270
  for (let i = 0; i < 8; i++) {
    const a = bayAngle(i);
    const [dx, , dz] = P(a, 27.15, 0);
    b.box(m.dark, 5.2, 6.2, 0.8, dx, -0.4, dz, a);
    for (const side of [-2.95, 2.95]) {
      const c = PT(a, 27.55, -0.3, side);
      b.box(m.yellow, 0.8, 6.8, 1.0, c[0], c[1], c[2], a);
    }
    const lc = P(a, 27.55, 3.25);
    b.box(m.yellow, 6.8, 0.7, 1.05, lc[0], lc[1], lc[2], a);
    const hz = P(a, 27.9, 2.45);
    b.box(m.hazard, 6.6, 0.36, 0.32, hz[0], hz[1], hz[2], a);
    const cw = P(a, 28.0, 4.5);
    b.box(m.steelDark, 6.8, 0.24, 1.5, cw[0], cw[1], cw[2], a);
    b.bar(m.steelLight, ...(PT(a, 28.7, 5.35, 3.3) as [number, number, number]), ...(PT(a, 28.7, 5.35, -3.3) as [number, number, number]), 0.08);
    for (const side of [-3.3, 0, 3.3]) {
      const c = PT(a, 28.7, 4.6, side);
      b.bar(m.steelLight, c[0], c[1], c[2], c[0], c[1] + 0.78, c[2], 0.07);
    }
    for (const side of [-2.3, 2.3]) {
      const c = PT(a, 29.1, 4.95, side);
      b.sphere(m.warmLamp, 0.15, c[0], c[1], c[2], 1, 1, 1, 8, 6);
      glows.push({ x: c[0], y: c[1], z: c[2], color: 'warm', size: 1.6 });
    }
  }

  // 4 heavy servo pods at 0/90/180/270 below the shoulder
  for (const ad of [0, 90, 180, 270]) {
    const a = DEG(ad);
    const [x, , z] = P(a, 30.0, 15.0);
    b.box(m.steelBlue, 6.4, 3.6, 7.0, x, 15.0, z, a);
    b.box(m.steelDark, 6.9, 0.6, 7.5, x, 12.9, z, a);
    b.box(m.steelDark, 6.7, 0.55, 7.3, x, 17.0, z, a);
    const hg = new THREE.CylinderGeometry(1.8, 1.8, 5.2, 20);
    hg.rotateZ(Math.PI / 2);
    const [hx, hy, hz] = P(a, 34.3, 15.5);
    b.add(m.steelDark, hg, trs(hx, hy, hz, 0, a, 0));
    hg.dispose();
    const hg2 = new THREE.CylinderGeometry(0.85, 0.85, 5.7, 14);
    hg2.rotateZ(Math.PI / 2);
    b.add(m.steelLight, hg2, trs(hx, hy, hz, 0, a, 0));
    hg2.dispose();
    const yl = P(a, 33.6, 17.4);
    b.box(m.yellow, 4.2, 0.35, 4.2, yl[0], yl[1], yl[2], a);
  }

  // shoulder ring 19.0..21.6
  {
    const bot = 19.0;
    const top = 21.6;
    const h = top - bot;
    const mid = (bot + top) / 2;
    b.cyl(m.steelBlue, 34.4, 32.6, h, 0, mid, 0, 96);
    b.cyl(m.steelDark, 34.65, 34.65, 0.42, 0, bot + 0.3, 0, 96, 0, 0, 0, true);
    b.cyl(m.yellow, 34.55, 34.55, 0.34, 0, bot + 1.35, 0, 96, 0, 0, 0, true);
    b.cyl(m.steelDark, 34.5, 34.5, 0.4, 0, top - 0.25, 0, 96, 0, 0, 0, true);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU + 0.05;
      const p0 = P(a, 26.6, bot - 1.1);
      const p1 = P(a, 34.0, bot + 0.15);
      b.bar(m.steelDark, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.55);
    }
    b.ring(m.steelDark, 26.2, 34.85, 0, top + 0.05, 0, 0, TAU, 96);
    addArcTorus(b, m.steel, 34.6, 0.2, top - 0.05);
    const railR = 34.35;
    for (let i = 0; i < 80; i++) {
      const a = (i / 80) * TAU;
      b.bar(m.steelLight, Math.sin(a) * railR, top + 0.05, Math.cos(a) * railR, Math.sin(a) * railR, top + 1.0, Math.cos(a) * railR, 0.09);
    }
    addArcBars(b, m.steelLight, railR, top + 1.02, 0, TAU, 96, 0.1);
    addArcBars(b, m.steelLight, railR, top + 0.55, 0, TAU, 96, 0.08);
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * TAU;
      b.box(i % 2 === 0 ? m.yellow : m.steelDark, 1.7, 0.26, 0.26, Math.sin(a) * (railR - 0.25), top + 0.2, Math.cos(a) * (railR - 0.25), a);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + 0.26;
      const [x, y, z] = P(a, 34.75, top + 1.3);
      b.sphere(m.warmLamp, 0.18, x, y, z, 1, 1, 1, 8, 6);
      glows.push({ x, y, z, color: 'warm', size: 1.8 });
      if (i % 3 === 0) beacons.push({ x, y, z, group: 'amber' });
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.55;
      const [x, , z] = P(a, 31.2, top + 0.45);
      b.box(i % 2 === 0 ? m.steelBlue : m.orange, 2.2, 0.6, 1.5, x, top + 0.45, z, a);
      b.box(m.snow, 2.0, 0.07, 1.3, x, top + 0.78, z, a);
    }
  }

  // mid drum 21.6..24.6
  {
    const bot = 21.6;
    const top = 24.6;
    const h = top - bot;
    const mid = (bot + top) / 2;
    b.cyl(m.panel, 26.4, 27.4, h, 0, mid, 0, 80);
    for (const [y, mat, hh] of [
      [bot + 0.3, m.steelDark, 0.42],
      [bot + 1.1, m.steelDark, 0.35],
      [(bot + top) / 2, m.yellow, 0.32],
      [top - 0.75, m.steelDark, 0.38],
      [top - 0.22, m.steelDark, 0.36],
    ] as Array<[number, THREE.Material, number]>) {
      const rr = 27.4 + ((y - bot) / h) * -1.0 + 0.3;
      b.cyl(mat, rr, rr, hh, 0, y, 0, 80, 0, 0, 0, true);
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + 0.06;
      const [x, , z] = P(a, 26.85, 0);
      b.box(m.steelDark, 1.05, 2.8, 1.0, x, mid, z, a);
    }
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * TAU + 0.03;
      const y = i % 2 === 0 ? bot + 0.85 : top - 0.85;
      const [x, , z] = P(a, 27.1, y);
      b.box(m.steelBlue, 2.2, 0.9, 0.34, x, y, z, a);
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + TAU / 32;
      const [x, , z] = P(a, 27.25, mid - 0.1);
      b.box(m.energyWindow, 1.7, 0.26, 0.26, x, mid - 0.1, z, a);
    }
  }

  // 4 wing-like buttress fins at 0/90/180/270
  const wingShape = new THREE.Shape();
  const wingPts: Array<[number, number]> = [
    [33.4, 19.3],
    [37.4, 19.3],
    [37.0, 22.2],
    [34.8, 25.2],
    [32.0, 27.8],
    [29.4, 29.6],
    [29.1, 30.3],
    [25.7, 30.3],
    [25.9, 29.0],
    [27.9, 26.2],
    [29.9, 23.4],
    [31.6, 20.8],
  ];
  wingPts.forEach(([r, y], i) => {
    if (i === 0) wingShape.moveTo(r, y);
    else wingShape.lineTo(r, y);
  });
  wingShape.closePath();
  for (const ad of [0, 90, 180, 270]) {
    const a = DEG(ad);
    const geo = new THREE.ExtrudeGeometry(wingShape, { depth: 5.4, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.16, bevelSegments: 1, curveSegments: 1 });
    geo.translate(0, 0, -2.7);
    const Rv = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const Up = new THREE.Vector3(0, 1, 0);
    const Tv = new THREE.Vector3().crossVectors(Rv, Up).normalize();
    b.add(m.steelBlue, geo, new THREE.Matrix4().makeBasis(Rv, Up, Tv));
    geo.dispose();
    const [px, , pz] = P(a, 26.0, 30.5);
    b.box(m.yellow, 2.6, 0.5, 5.7, px, 30.5, pz, a);
    const [sx, , sz] = P(a, 35.6, 23.6);
    b.box(m.hazard, 1.0, 1.8, 5.6, sx, 23.6, sz, a);
    for (const [r, y] of [
      [36.7, 23.6],
      [34.3, 26.0],
      [32.0, 28.0],
      [29.7, 29.8],
    ] as Array<[number, number]>) {
      const c = P(a, r, y);
      b.box(m.steelDark, 1.1, 1.0, 5.75, c[0], y, c[2], a);
    }
    const [mx, , mz] = P(a, 25.9, 0);
    b.bar(m.steelDark, mx, 30.2, mz, mx, 31.2, mz, 0.14);
    const bx = P(a, 25.9, 31.4);
    b.sphere(m.redLamp, 0.22, bx[0], bx[1], bx[2], 1, 1, 1, 8, 6);
    beacons.push({ x: bx[0], y: bx[1], z: bx[2], group: 'aviation' });
    for (const off of [-2.9, 2.9]) {
      const c = PT(a, 35.2, 23.8, off);
      b.box(m.steelDark, 3.5, 2.4, 0.22, c[0], c[1], c[2], a);
    }
  }

  // collar ring 24.6..26.0
  {
    const bot = 24.6;
    const top = 26.0;
    const h = top - bot;
    const mid = (bot + top) / 2;
    b.cyl(m.steelBlue, 31.4, 29.8, h, 0, mid, 0, 96);
    b.cyl(m.steelDark, 31.65, 31.65, 0.35, 0, bot + 0.25, 0, 96, 0, 0, 0, true);
    b.cyl(m.yellow, 31.5, 31.5, 0.3, 0, bot + 0.85, 0, 96, 0, 0, 0, true);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU + 0.04;
      const p0 = P(a, 26.8, bot - 1.9);
      const p1 = P(a, 31.0, bot + 0.15);
      b.bar(m.steelDark, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.5);
    }
    b.ring(m.steelDark, 23.6, 31.85, 0, top + 0.05, 0, 0, TAU, 96);
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * TAU;
      b.bar(m.steelLight, Math.sin(a) * 31.4, top + 0.05, Math.cos(a) * 31.4, Math.sin(a) * 31.4, top + 0.95, Math.cos(a) * 31.4, 0.08);
    }
    addArcBars(b, m.steelLight, 31.4, top + 0.97, 0, TAU, 96, 0.09);
    addArcBars(b, m.steelLight, 31.4, top + 0.52, 0, TAU, 96, 0.075);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.4;
      const [x, y, z] = P(a, 31.65, top + 1.2);
      b.sphere(m.warmLamp, 0.17, x, y, z, 1, 1, 1, 8, 6);
      glows.push({ x, y, z, color: 'warm', size: 1.7 });
    }
  }

  // ---- top cap drum 26.0..29.0 ----
  {
    const bot = 26.0;
    const top = 29.0;
    const h = top - bot;
    const mid = (bot + top) / 2;
    // open-ended top: the cap wall wraps the recessed dish
    b.cyl(m.white, 23.3, 23.9, h, 0, mid, 0, 80, 0, 0, 0, true);
    for (const [y, mat, hh] of [
      [bot + 0.25, m.steelDark, 0.4],
      [bot + 0.7, m.yellow, 0.28],
      [bot + 1.95, m.steelDark, 0.35],
      [top - 0.25, m.steelDark, 0.4],
    ] as Array<[number, THREE.Material, number]>) {
      const rr = 23.9 + ((y - bot) / h) * -0.6 + 0.3;
      b.cyl(mat, rr, rr, hh, 0, y, 0, 80, 0, 0, 0, true);
    }
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU + 0.03;
      const [x, , z] = P(a, 23.72, 0);
      b.box(m.steelLight, 0.55, 2.8, 0.34, x, mid, z, a);
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + TAU / 32;
      const [x, , z] = P(a, 23.68, 27.35);
      b.box(m.glass, 0.85, 1.1, 0.22, x, 27.35, z, a);
      if (i % 2 === 0) {
        const [yx, , yz] = P(a, 23.75, 28.35);
        b.box(m.yellow, 1.3, 0.46, 0.3, yx, 28.35, yz, a);
      }
    }
  }

  // ---- top rim (24 segmented wall blocks) 29.0..30.15 ----
  const rimBot = 29.0;
  const rimH = 1.15;
  const rimTop = rimBot + rimH;
  const rimSeg = TAU / 24;
  for (let i = 0; i < 24; i++) {
    const geo = arcExtrudeGeometry(20.4, 24.2, i * rimSeg + 0.005, rimSeg - 0.01, rimBot, rimH);
    b.add(m.white, geo);
    geo.dispose();
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.2;
    const [x, , z] = P(a, 22.3, rimTop + 0.07);
    b.box(i % 2 === 0 ? m.yellow : m.hazard, 3.2, 0.2, 1.2, x, rimTop + 0.07, z, a);
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU + 0.05;
    const [x, , z] = P(a, 20.55, rimBot + rimH / 2);
    b.box(m.steelDark, 0.34, rimH - 0.15, 0.28, x, rimBot + rimH / 2, z, a);
  }
  for (const [ad, rr, w] of [
    [28, 22.2, 3.6],
    [142, 22.6, 2.8],
    [258, 21.9, 3.0],
  ] as Array<[number, number, number]>) {
    const a = DEG(ad);
    const [x, , z] = P(a, rr, rimTop + 0.16);
    b.sphere(m.snow, 1, x, rimTop + 0.16, z, w, 0.24, 1.5, 12, 6);
  }

  // ---- dish / burner materials ----
  const burnerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.45, 0.85, 1.25),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  burnerMat.userData.ember = [0.55, 1.0, 1.55];
  burnerMat.userData.hot = [2.0, 2.5, 3.3];
  const wallGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.65, 0.62, 0.24),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const bladeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.75, 1.05), toneMapped: false });
  bladeMat.userData.baseColor = [0.95, 1.55, 2.1];
  b.setShadowFlags(burnerMat, false, false);
  b.setShadowFlags(bladeMat, false, false);

  const linerH = rimH - 0.2;
  const lining = new THREE.Mesh(new THREE.CylinderGeometry(20.55, 20.55, linerH, 80, 1, true), burnerMat);
  lining.position.y = rimBot + rimH / 2;
  lining.userData.noPrepass = true;
  lining.castShadow = false;
  root.add(lining);
  for (const yy of [rimBot + 0.15, rimBot + rimH / 2, rimTop - 0.15]) {
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(20.45, 0.09, 6, 96), burnerMat);
    ringMesh.rotation.x = Math.PI / 2;
    ringMesh.position.y = yy;
    ringMesh.userData.noPrepass = true;
    root.add(ringMesh);
  }
  const glowSheet = new THREE.Mesh(new THREE.CylinderGeometry(20.32, 20.32, linerH - 0.1, 80, 1, true), wallGlowMat);
  glowSheet.position.y = rimBot + rimH / 2;
  glowSheet.renderOrder = 5;
  glowSheet.userData.noPrepass = true;
  glowSheet.castShadow = false;
  root.add(glowSheet);

  const dishY = rimBot - 0.05;
  b.cyl(m.steelDark, 20.6, 20.6, 0.5, 0, dishY - 0.25, 0, 72);
  const bands: Array<[number, number]> = [
    [5.6, 10.6],
    [11.3, 15.7],
    [16.4, 19.7],
  ];
  for (const [r0, r1] of bands) {
    for (let k = 0; k < 24; k++) {
      const th = (k / 24) * TAU + 0.014;
      const geo = new THREE.RingGeometry(r0, r1, 4, 1, th, TAU / 24 - 0.028);
      b.add(burnerMat, geo, trs(0, dishY + 0.08, 0, -Math.PI / 2, 0, 0));
      geo.dispose();
    }
  }
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * TAU;
    const [x, , z] = P(a, 12.6, dishY + 0.2);
    b.box(m.steelDark, 0.28, 0.2, 15.2, x, dishY + 0.2, z, a);
  }
  for (const rr of [10.85, 15.95, 19.9]) addArcTorus(b, m.steelDark, rr, 0.14, dishY + 0.2);
  b.cyl(m.steelDark, 5.4, 5.6, 1.0, 0, dishY + 0.55, 0, 36);
  b.cyl(m.steelLight, 3.4, 3.8, 0.5, 0, dishY + 1.05, 0, 28);
  const hubGlow = new THREE.Mesh(new THREE.TorusGeometry(4.15, 0.2, 6, 40), bladeMat);
  hubGlow.rotation.x = Math.PI / 2;
  hubGlow.position.y = dishY + 1.25;
  hubGlow.userData.noPrepass = true;
  root.add(hubGlow);
  const hubGlow2 = new THREE.Mesh(new THREE.TorusGeometry(5.5, 0.08, 6, 48), bladeMat);
  hubGlow2.rotation.x = Math.PI / 2;
  hubGlow2.position.y = dishY + 0.95;
  hubGlow2.userData.noPrepass = true;
  root.add(hubGlow2);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.4;
    const [ax, , az] = P(a, 24.25, rimBot + 0.7);
    b.box(bladeMat, 0.9, 0.24, 0.3, ax, rimBot + 0.7, az, a);
    const [cx, , cz] = P(a + 0.1, 31.7, 25.55);
    b.box(bladeMat, 1.3, 0.22, 0.25, cx, 25.55, cz, a);
  }
  b.cyl(m.steelDark, 0.55, 0.75, 0.6, 0, dishY + 1.45, 0, 12);
  b.sphere(m.redLamp, 0.2, 0, dishY + 1.85, 0, 1, 1, 1, 8, 6);
  beacons.push({ x: 0, y: dishY + 1.85, z: 0, group: 'aviation' });
  for (const [ad, rr] of [
    [12, 18.2],
    [98, 19.0],
    [205, 17.6],
    [300, 18.8],
  ] as Array<[number, number]>) {
    const a = DEG(ad);
    const [x, , z] = P(a, rr, dishY + 0.12);
    b.sphere(m.snow, 1, x, dishY + 0.12, z, 1.6, 0.13, 0.85, 10, 6);
  }

  return { burnerMat, wallGlowMat, bladeMat };
}

// ---------------------------------------------------------------------------
// pit-bottom city (only at the bottom of the pit, around the launch tube)
// ---------------------------------------------------------------------------

function buildCity(cb: Batcher, m: MaterialLib, rng: () => number, glows: GlowSpec[]): number {
  const S = CFG.engine.scale;
  const mats = [m.cityA, m.cityB, m.cityC];
  let landmarks = 0;
  let towers = 0;
  for (let k = 0; k < 8; k++) {
    const bay = bayAngle(k);
    const bridged = k === 1 || k === 4 || k === 6;
    for (let ring = 0; ring < 7; ring++) {
      const rl = 33.4 + ring * 3.25;
      const rw = rl * S;
      const t = Math.min(1, Math.max(0, (RIB_OUT_R - rl) / (RIB_OUT_R - RIB_IN_R)));
      const w = ribWidthAtT(t);
      const ribHalf = Math.atan(w / rl) + 0.055;
      const allowed = Math.PI / 8 - ribHalf;
      if (allowed < 0.05) continue;
      const corridor = bridged ? 1.75 / rw : 0;
      const segs: Array<[number, number]> = corridor > 0 ? [[corridor, allowed], [-allowed, -corridor]] : [[-allowed, allowed]];
      for (const [p0, p1] of segs) {
        if (p1 - p0 < 0.035) continue;
        const arcLen = (p1 - p0) * rw;
        const n = Math.max(1, Math.floor(arcLen / 2.75));
        for (let i = 0; i < n; i++) {
          if (rng() < 0.1) continue;
          const phi = p0 + (p1 - p0) * ((i + 0.5 + (rng() - 0.5) * 0.45) / n);
          const rr = rw + (rng() - 0.5) * 1.4;
          const ang = bay + phi;
          const x = Math.sin(ang) * rr;
          const z = Math.cos(ang) * rr;
          const wF = 0.5 + rng() * 0.8;
          const dF = 0.5 + rng() * 0.8;
          if (arcLen / n < (wF + dF) * 0.52) continue;
          let h = 1.1 + Math.pow(rng(), 1.5) * 3.3;
          const landmark = landmarks < 22 && ring >= 2 && ring <= 5 && rng() < 0.11;
          if (landmark) {
            h = 4.9 + rng() * 1.5;
            landmarks++;
          }
          const mat = mats[Math.floor(rng() * 3)];
          const ry = ang + (rng() < 0.45 ? Math.PI / 2 : 0) + (rng() - 0.5) * 0.3;
          towers++;
          cb.box(m.concreteDark, wF + 0.18, 0.2, dF + 0.18, x, PIT_Y + 0.1, z, ry);
          cb.box(mat, wF, h, dF, x, PIT_Y + 0.2 + h / 2, z, ry);
          const topY = PIT_Y + 0.2 + h;
          cb.box(m.snow, wF * 0.93, 0.07, dF * 0.93, x, topY + 0.035, z, ry);
          if (landmark) {
            cb.box(mat, wF * 0.62, h * 0.3, dF * 0.62, x, topY + h * 0.15, z, ry);
            cb.box(m.snow, wF * 0.58, 0.07, dF * 0.58, x, topY + h * 0.3 + 0.035, z, ry);
            const s2 = rng() < 0.5 ? 0.4 : 0.3;
            cb.box(mat, wF * s2, h * 0.16, dF * s2, x, topY + h * 0.3 + h * 0.08, z, ry);
            cb.cyl(m.steelLight, 0.04, 0.07, 0.85, x, topY + h * 0.3 + h * 0.16 + 0.5, z, 6);
          } else if (rng() < 0.45) {
            cb.box(m.steelDark, wF * 0.36, 0.14 + rng() * 0.1, dF * 0.36, x, topY + 0.13, z, ry);
          }
          if (rng() < 0.09) glows.push({ x, y: PIT_Y + 0.5, z, color: rng() < 0.3 ? 'blue' : 'warm', size: 1.0 });
        }
      }
    }
  }
  return towers;
}

// ---------------------------------------------------------------------------
// three fuel viaducts (cross the ring wall top, ride bay centres, never touch ribs)
// ---------------------------------------------------------------------------

function buildBridges(
  bb: Batcher,
  m: MaterialLib,
  rng: () => number,
  glows: GlowSpec[],
  beacons: BeaconSpec[],
): THREE.CatmullRomCurve3[] {
  const curves: THREE.CatmullRomCurve3[] = [];
  for (const slot of BRIDGE_SLOTS) {
    const az = slot.azimuth;
    const rs = [100, 96, 92, 88, 86, 83, 79, 76, 74, 69, 63, 57, 51, 46, 41, 38.5];
    // deck, road surface, edge beams, parapets & underside girder as segmented slabs
    for (let i = 0; i < rs.length - 1; i++) {
      const ra = rs[i];
      const rb = rs[i + 1];
      const ya = bridgeDeckY(ra);
      const yb = bridgeDeckY(rb);
      const A = P(az, ra, ya);
      const B = P(az, rb, yb);
      bb.slab(m.concrete, A[0], A[1] - 0.13, A[2], B[0], B[1] - 0.13, B[2], BRIDGE_W, 0.26);
      bb.slab(m.road, A[0], A[1] + 0.02, A[2], B[0], B[1] + 0.02, B[2], 1.5, 0.05);
      bb.slab(m.steelDark, A[0], A[1] - 0.36, A[2], B[0], B[1] - 0.36, B[2], 1.0, 0.24);
      // yellow centre dashes
      if (i % 2 === 0) {
        const rm = (ra + rb) / 2;
        const ym = (ya + yb) / 2;
        const c = P(az, rm, ym + 0.06);
        bb.box(m.yellow, 0.14, 0.03, Math.min(1.4, Math.abs(ra - rb) * 0.45), c[0], c[1], c[2], az);
      }
      // parapets + posts
      for (const side of [-1, 1]) {
        const off = side * (BRIDGE_W / 2 - 0.06);
        const oa = PT(az, ra, ya + 0.32, side * (BRIDGE_W / 2 - 0.05));
        const ob = PT(az, rb, yb + 0.32, side * (BRIDGE_W / 2 - 0.05));
        bb.bar(m.steelLight, oa[0], oa[1], oa[2], ob[0], ob[1], ob[2], 0.07);
        const ma = PT(az, ra, ya + 0.16, off);
        const mb = PT(az, rb, yb + 0.16, off);
        bb.bar(m.steelLight, ma[0], ma[1], ma[2], mb[0], mb[1], mb[2], 0.05);
        const ga = PT(az, ra, ya - 0.16, off);
        const gb = PT(az, rb, yb - 0.06, off);
        bb.slab(m.steelBlue, ga[0], ga[1], ga[2], gb[0], gb[1], gb[2], 0.12, 0.28);
      }
    }
    // posts & lamps
    for (const rr of [96, 88, 80, 72, 64, 56, 48, 41, 38.5]) {
      const y = bridgeDeckY(rr);
      for (const side of [-1, 1]) {
        const c = PT(az, rr, y + 0.24, side * (BRIDGE_W / 2 - 0.06));
        bb.bar(m.steelDark, c[0], c[1] - 0.6, c[2], c[0], c[1] + 0.25, c[2], 0.065);
        if ((rr === 96 || rr === 88 || rr === 80 || rr === 72 || rr === 56 || rr === 41) && side === 1) {
          const l = PT(az, rr, y + 0.62, side * (BRIDGE_W / 2 - 0.06));
          bb.sphere(m.warmLamp, 0.1, l[0], l[1], l[2], 1, 1, 1, 8, 6);
          glows.push({ x: l[0], y: l[1], z: l[2], color: 'warm', size: 1.3 });
        }
      }
    }
    // abutment + piers (all on the bay centre-line, upper pit floor / snow)
    for (const rr of [93, 69, 57, 46, 40]) {
      const deck = bridgeDeckY(rr);
      const yTop = deck - 0.42;
      const yBot = rr > 83 ? 0 : PIT_Y;
      const c = P(az, rr, 0);
      const h = Math.max(0.2, yTop - yBot);
      bb.box(m.concrete, 0.62, h, 0.62, c[0], yBot + h / 2, c[2], az + (rr % 2 === 0 ? 0 : 0));
      bb.box(m.steelDark, 1.15, 0.16, 0.85, c[0], yTop - 0.02, c[2], az);
      bb.box(m.yellow, 0.66, 0.3, 0.66, c[0], yBot + 0.45, c[2], az);
    }
    // terminal platform (r 38.5) with parapets & enclosed 1.4m fuel gallery to the tower port
    {
      const y = -2.5;
      const c = P(az, 38.6, y - 0.2);
      bb.box(m.concrete, 2.9, 0.22, 2.5, c[0], c[1], c[2], az);
      bb.box(m.road, 2.6, 0.05, 2.2, c[0], y + 0.03, c[2], az);
      for (const side of [-1, 1]) {
        const p = PT(az, 38.6, y + 0.4, side * 1.38);
        bb.box(m.steelLight, 0.08, 0.5, 2.4, p[0], p[1], p[2], az);
        const l = PT(az, 38.9, y + 0.95, side * 1.3);
        bb.sphere(m.warmLamp, 0.1, l[0], l[1], l[2], 1, 1, 1, 8, 6);
        glows.push({ x: l[0], y: l[1], z: l[2], color: 'warm', size: 1.4 });
      }
      // 1.4m wide enclosed fuel gallery from platform (38.5) to tower base port (31.7)
      const rA = 38.9;
      const rB = 31.6;
      const rM = (rA + rB) / 2;
      const gm = P(az, rM, y - 0.15);
      bb.box(m.steelBlue, 1.4, 0.9, rA - rB, gm[0], y - 0.25, gm[2], az);
      bb.box(m.steelLight, 1.5, 0.14, rA - rB + 0.2, gm[0], y + 0.27, gm[2], az);
      bb.box(m.glass, 1.42, 0.28, rA - rB - 0.7, gm[0], y + 0.02, gm[2], az);
      for (const rr of [37.2, 33.4]) {
        const c2 = P(az, rr, 0);
        bb.box(m.steelDark, 1.5, 0.5, 0.5, c2[0], y - 0.8, c2[2], az);
      }
    }
    // vehicle path curve
    const pts: THREE.Vector3[] = [];
    for (const rr of [96, 92, 88, 84, 80, 76, 72, 68, 63, 58, 53, 48, 43, 39.6, 39.0]) {
      const [x, , z] = P(az, rr, 0);
      pts.push(new THREE.Vector3(x, bridgeDeckY(rr) + 0.03, z));
    }
    curves.push(new THREE.CatmullRomCurve3(pts, false, 'centripetal'));
    void rng;
    void beacons;
  }
  return curves;
}

// ---------------------------------------------------------------------------
// pulse pipes, hoist
// ---------------------------------------------------------------------------

function buildPulsePipes(m: MaterialLib, scene: THREE.Scene, glowsCount: number): Array<{ mat: THREE.MeshBasicMaterial; speed: number }> {
  const S = CFG.engine.scale;
  const result: Array<{ mat: THREE.MeshBasicMaterial; speed: number }> = [];
  const mkMat = (seed: number, len: number) => {
    const tex = createPulseTexture(seed);
    tex.repeat.set(1, Math.max(1, Math.round(len / 2.4)));
    return new THREE.MeshBasicMaterial({
      map: tex,
      color: new THREE.Color(0.7, 1.5, 2.2),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
  };
  // vertical strips on the mid drum
  for (let i = 0; i < 4; i++) {
    const a = DEG(60 + i * 90);
    const len = 2.7;
    const mat = mkMat(i + 1, len);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, len, 10, 1, true), mat);
    const [x, , z] = P(a, 28.05 * S, 0);
    mesh.position.set(x, 23.1, z);
    mesh.userData.noPrepass = true;
    mesh.castShadow = false;
    mesh.renderOrder = 4;
    scene.add(mesh);
    result.push({ mat, speed: 0.12 + i * 0.018 });
  }
  // strips running up two ribs along the shoulder creases
  for (const [idx, a, speed] of [
    [0, ribAngle(0), 0.14],
    [4, ribAngle(4), 0.11],
  ] as Array<[number, number, number]>) {
    const rA = 52.0;
    const rB = 36.0;
    const yA = ribYAtR(rA) + 1.55;
    const yB = ribYAtR(rB) + 1.55;
    const wA = ribWidthAtT((RIB_OUT_R - rA) / (RIB_OUT_R - RIB_IN_R));
    const wB = ribWidthAtT((RIB_OUT_R - rB) / (RIB_OUT_R - RIB_IN_R));
    const p0 = new THREE.Vector3(...PT(a, rA, yA, 0.45 * wA)).multiply(new THREE.Vector3(S, 1, S));
    const p1 = new THREE.Vector3(...PT(a, rB, yB, 0.45 * wB)).multiply(new THREE.Vector3(S, 1, S));
    const dir = p1.clone().sub(p0);
    const len = dir.length();
    const mat = mkMat(20 + idx, len);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, len, 10, 1, true), mat);
    mesh.position.copy(p0).lerp(p1, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.userData.noPrepass = true;
    mesh.castShadow = false;
    mesh.renderOrder = 4;
    scene.add(mesh);
    result.push({ mat, speed });
  }
  void glowsCount;
  return result;
}

function buildHoist(m: MaterialLib, root: THREE.Object3D): THREE.Group {
  const cb = new Batcher();
  cb.box(m.yellow, 0.5, 0.55, 0.45, 0, 0.275, 0);
  cb.box(m.steelDark, 0.54, 0.06, 0.49, 0, 0.57, 0);
  cb.box(m.steelDark, 0.54, 0.06, 0.49, 0, 0.03, 0);
  cb.box(m.glass, 0.52, 0.25, 0.04, 0, 0.36, 0.23);
  cb.box(m.warmLamp, 0.12, 0.05, 0.04, 0, 0.63, 0.21);
  cb.box(m.hazard, 0.52, 0.08, 0.47, 0, 0.15, 0);
  const cage = new THREE.Group();
  const meshes = cb.finalize(cage);
  for (const mesh of meshes) mesh.matrixAutoUpdate = false;
  root.add(cage);
  return cage;
}

// ---------------------------------------------------------------------------
// buildEngine
// ---------------------------------------------------------------------------

export function buildEngine(worldBatch: Batcher, m: MaterialLib, scene: THREE.Scene): EngineHandles {
  const S = CFG.engine.scale;
  const root = new THREE.Group();
  root.name = 'engine';
  root.scale.set(S, 1, S);
  scene.add(root);
  const eb = new Batcher();
  const localGlows: GlowSpec[] = [];
  const localBeacons: BeaconSpec[] = [];
  const steamVents: SteamSpec[] = [];
  const rng = mulberry(20261223);

  buildPitFloor(eb, m);
  buildRingWall(eb, m, localGlows, localBeacons);
  for (let i = 0; i < RIB_N; i++) addRib(eb, m, ribAngle(i), rng, localGlows);
  for (let i = 0; i < RIB_N; i++) addArch(eb, m, bayAngle(i), rng, localGlows);

  const core = buildTower(eb, m, root, localGlows, localBeacons);

  // annular tie beam under the shoulder tying the arch webs together (open, so the arches stay open below)
  eb.cyl(m.steelBlue, 34.2, 34.2, 1.0, 0, 18.35, 0, 96, 0, 0, 0, true);
  eb.torus(m.steelDark, 34.25, 0.13, 0, 18.88, 0, Math.PI / 2, 0, 0, TAU, 6, 96);
  eb.torus(m.yellow, 34.25, 0.09, 0, 18.3, 0, Math.PI / 2, 0, 0, TAU, 6, 96);
  eb.torus(m.steel, 34.25, 0.12, 0, 17.82, 0, Math.PI / 2, 0, 0, TAU, 6, 96);

  // temporary vent stacks on the collar
  for (const deg of [140, 235, 345]) {
    const a = DEG(deg);
    const h = 2.0;
    const [x, , z] = P(a, 29.6, 0);
    eb.cyl(m.steelDark, 0.42, 0.58, h, x, 26.05 + h / 2, z, 14);
    eb.cyl(m.steel, 0.55, 0.55, 0.28, x, 26.05 + h - 0.1, z, 14);
    eb.torus(m.yellow, 0.5, 0.06, x, 26.05 + h * 0.55, z, Math.PI / 2, 0, 0);
    steamVents.push({ x, y: 26.05 + h + 0.15, z, spread: 0.5, rise: 3.4, rate: 0.55 });
  }

  // construction hoist mast on the mid drum (az 68 deg)
  const ha = DEG(68);
  const hr = 28.6;
  const [hx, , hz] = P(ha, hr, 0);
  for (const off of [-0.26, 0.26]) {
    eb.bar(m.steelLight, hx + Math.cos(ha) * off, 21.7, hz - Math.sin(ha) * off, hx + Math.cos(ha) * off, 24.55, hz - Math.sin(ha) * off, 0.09);
  }
  for (let y = 21.9; y <= 24.5; y += 0.65) {
    eb.bar(m.steelLight, hx - Math.cos(ha) * 0.26, y, hz + Math.sin(ha) * 0.26, hx + Math.cos(ha) * 0.26, y, hz - Math.sin(ha) * 0.26, 0.07);
    eb.bar(m.steelDark, hx, y, hz, Math.sin(ha) * 27.5, y, Math.cos(ha) * 27.5, 0.08);
  }
  const hoistCage = buildHoist(m, root);
  hoistCage.position.set(hx, 22.2, hz);
  hoistCage.rotation.y = ha;

  // giant construction crane pads outside the ring road (world space)
  for (const slot of CRANE_SLOTS) {
    const [x, , z] = P(slot.azimuth, slot.radius, 0);
    worldBatch.box(m.concreteDark, 1.9, 0.14, 1.9, x, 0.07, z, slot.azimuth);
    worldBatch.box(m.hazard, 2.0, 0.05, 0.22, x, 0.15, z, slot.azimuth);
    worldBatch.box(m.hazard, 0.22, 0.05, 2.0, x, 0.15, z, slot.azimuth);
    for (const [ox, oz] of [
      [-0.75, -0.75],
      [0.75, -0.75],
      [-0.75, 0.75],
      [0.75, 0.75],
    ] as Array<[number, number]>) {
      const ca = Math.cos(slot.azimuth);
      const sa = Math.sin(slot.azimuth);
      const wx = x + ox * ca + oz * sa;
      const wz = z - ox * sa + oz * ca;
      worldBatch.sphere(m.amberLamp, 0.07, wx, 0.22, wz, 1, 1, 1, 8, 6);
      localGlows.push({ x: wx / S, y: 0.22, z: wz / S, color: 'amber', size: 0.8 });
    }
  }

  // work-light masts on the ring wall, one per quadrant
  for (const deg of [22.5, 112.5, 202.5, 292.5]) {
    const a = DEG(deg);
    const [x, , z] = P(a, 65.0, 0);
    eb.cyl(m.steelDark, 0.16, 0.24, 3.4, x, WALL_TOP + 1.7, z, 10);
    eb.box(m.steelDark, 1.2, 0.24, 0.7, x, WALL_TOP + 3.4, z, a);
    const [lx, ly, lz] = P(a, 64.25, WALL_TOP + 3.25);
    eb.box(m.warmLamp, 0.85, 0.18, 0.24, lx, ly, lz, a);
    localGlows.push({ x: lx, y: ly, z: lz, color: 'warm', size: 3.6 });
    const [bx, by, bz] = P(a, 65.0, WALL_TOP + 3.7);
    localBeacons.push({ x: bx, y: by, z: bz, group: 'amber' });
    eb.sphere(m.amberLamp, 0.14, bx, by, bz, 1, 1, 1, 8, 6);
  }

  // pit-bottom city (only inside the pit, around the launch tube)
  const cb = new Batcher();
  const cityGlows: GlowSpec[] = [];
  buildCity(cb, m, rng, cityGlows);
  // a touch of steam rising out of the city streets
  for (const [deg, rr] of [
    [60, 48],
    [200, 52],
    [300, 46],
  ] as Array<[number, number]>) {
    const a = DEG(deg);
    const [x, , z] = P(a, rr, 0);
    steamVents.push({ x: x * S, y: PIT_Y + 0.8, z: z * S, spread: 2.4, rise: 7.0, rate: 0.28 });
  }

  // bridges (world space)
  const bb = new Batcher();
  const bridgeGlows: GlowSpec[] = [];
  const bridgeBeacons: BeaconSpec[] = [];
  const bridgeCurves = buildBridges(bb, m, rng, bridgeGlows, bridgeBeacons);

  // engine pulse pipes & handles
  const pulseMats = buildPulsePipes(m, scene, 0);
  eb.finalize(root);
  cb.finalize(scene);
  bb.finalize(scene);

  // convert local engine specs to world space (x,z scale, y world, size world)
  for (const g of localGlows) {
    g.x *= S;
    g.z *= S;
  }
  for (const bcn of localBeacons) {
    bcn.x *= S;
    bcn.z *= S;
  }
  for (const v of steamVents) {
    if (v.x === 0 && v.z === 0) {
      // already world (city vents were pre-scaled) -- nothing to do
    } else {
      // collar vents are local coords
    }
  }
  // collar vents were pushed with local x/z: scale only those that match local magnitude (< 20m)
  for (const v of steamVents) {
    const d = Math.hypot(v.x, v.z);
    if (d > 0 && d < 31) {
      v.x *= S;
      v.z *= S;
    }
  }

  const seatA = DEG(200);
  const liftSeat = new THREE.Vector3(Math.sin(seatA) * 33.5 * S, 22.0, Math.cos(seatA) * 33.5 * S);
  const collarSeat = new THREE.Vector3(Math.sin(DEG(168)) * 29.5 * S, 21.7, Math.cos(DEG(168)) * 29.5 * S);

  const glows: GlowSpec[] = [...localGlows, ...cityGlows, ...bridgeGlows];
  const beacons: BeaconSpec[] = [...localBeacons, ...bridgeBeacons];

  return {
    burnerMat: core.burnerMat,
    wallGlowMat: core.wallGlowMat,
    bladeMat: core.bladeMat,
    coreLightPos: new THREE.Vector3(0, 31.6, 0),
    steamVents,
    pulseMats,
    hoistCage,
    liftSeat,
    glows,
    beacons,
    flameBase: new THREE.Vector3(0, 29.1, 0),
    flameRadius: 20.2 * S,
    collarSeat,
    topScale: 1,
    topY: 30.15,
    bridgeCurves,
  };
}
