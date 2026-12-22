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
  /** Emissive bore liner of the burner cells (ember → blue-white during startup). */
  burnerMat: THREE.MeshBasicMaterial;
  /** Additive heat glow sheet on the inner crown wall. */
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
  /** World-space origin and radius of the exhaust column. */
  flameBase: THREE.Vector3;
  flameRadius: number;
  /** World-space mounting point for the collar service robot. */
  collarSeat: THREE.Vector3;
  /** Scale of the upper crown assembly relative to the wide base. */
  topScale: number;
  /** World-space height of the crown top. */
  topY: number;
}

const E = CFG.engine;
const TAU = Math.PI * 2;
const DEG = THREE.MathUtils.degToRad;

/** Scale of the upper collar/crown assembly relative to the wide base. */
const TOP_S = 0.52;
/** Engine-local Y where the upper collar meets the tower shoulder. */
const SHOULDER_Y = 33.0;
/** Upper-assembly group offset so its collar bottom (y=40.2) lands on the shoulder. */
const TOP_Y = SHOULDER_Y - 40.2 * TOP_S;
/** Engine-local depth of the open pit floor: the engine body sits below ground. */
const PIT_FLOOR = -19.5;
/** Transform an upper-assembly point into engine-local space. */
function topPoint(x: number, y: number, z: number): [number, number, number] {
  return [x * TOP_S, TOP_Y + y * TOP_S, z * TOP_S];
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
  // coping ring around the pit mouth at ground level (the inside is open)
  const R_IN = 59.0;
  const R_OUT = 60.9;
  b.ring(m.concreteDark, R_IN, R_OUT, 0, 0.32, 0, 0, TAU, 96);
  b.ring(m.concreteWet, R_IN + 0.45, R_OUT - 0.45, 0, 0.36, 0, 0, TAU, 96);
  b.torus(m.steelDark, R_OUT, 0.26, 0, 0.34, 0, Math.PI / 2, 0, 0, TAU, 6, 96);
  b.cyl(m.steelDark, R_OUT, R_OUT, 0.55, 0, 0.1, 0, 96, 0, 0, 0, true);
  b.cyl(m.concreteBack, R_IN, R_IN, 0.55, 0, 0.1, 0, 96, 0, 0, 0, true);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    const [x, , z] = P(a, (R_IN + R_OUT) / 2, 0);
    b.box(i % 3 === 0 ? m.yellow : m.steelDark, 0.45, 0.07, 0.95, x, 0.38, z, a);
  }
  // service lamps mounted on the rim wall
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + 0.12;
    const [x, , z] = P(a, 60.7, 0);
    b.cyl(m.steelDark, 0.12, 0.16, 0.9, x, 4.3, z, 8);
    b.sphere(m.amberLamp, 0.17, x, 4.85, z, 1, 1, 1, 8, 6);
    glows.push({ x, y: 4.85, z, color: 'amber', size: 2.2 });
  }
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------------- wide base + buttresses + tower ----------------

/** Wide continuous conical base shell, rim wall, dark wedge bays and bay machinery. */
/** Open outer rim with exposed ground-level plant (no shell, no trusses, no columns). */
function buildBase(b: Batcher, m: MaterialLib, glows: GlowSpec[], beacons: BeaconSpec[]): void {
  // outer containment rim (open cylinder; the interior stays hollow)
  b.cyl(m.steelDark, 60.6, 60.8, 3.6, 0, 2.0, 0, 96, 0, 0, 0, true);
  b.torus(m.steel, 60.7, 0.45, 0, 3.85, 0, Math.PI / 2, 0, 0, TAU, 8, 96);
  b.cyl(m.yellow, 60.5, 60.5, 0.5, 0, 2.9, 0, 96, 0, 0, 0, true);
  b.cyl(m.steelDark, 60.9, 60.9, 0.35, 0, 0.42, 0, 96, 0, 0, 0, true);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    const [x, , z] = P(a, 60.85, 0);
    b.box(i % 3 === 0 ? m.steel : m.steelDark, 0.6, 2.6, 0.45, x, 1.9, z, a);
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + 0.1;
    const [x, , z] = P(a, 61.05, 0);
    b.sphere(m.amberLamp, 0.18, x, 4.25, z, 1, 1, 1, 8, 6);
    glows.push({ x, y: 4.25, z, color: 'amber', size: 2.2 });
    if (i % 4 === 0) beacons.push({ x, y: 4.4, z, group: 'amber' });
  }
  // open gate portals in the rim, one per bay
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + TAU / 16;
    for (const side of [-0.075, 0.075]) {
      const [px, , pz] = P(a + side, 60.9, 0);
      b.box(m.steelDark, 0.9, 5.2, 1.0, px, 2.8, pz, a + side);
    }
    const [gx, , gz] = P(a, 60.9, 3.2);
    b.box(m.steel, 4.8, 0.8, 1.0, gx, 5.4, gz, a);
  }

  // ---------- deep pit lining and floor (engine body sits below ground) ----------
  const pitH = 0.35 - PIT_FLOOR;
  b.cyl(m.concreteBack, 60.5, 60.5, pitH, 0, PIT_FLOOR + pitH / 2, 0, 96, 0, 0, 0, true);
  b.cyl(m.concreteDark, 60.5, 60.5, 0.8, 0, PIT_FLOOR - 0.4, 0, 96);
  b.torus(m.steelDark, 60.35, 0.3, 0, PIT_FLOOR + 0.15, 0, Math.PI / 2, 0, 0, TAU, 6, 96);
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * TAU;
    const [x, , z] = P(a, 60.35, 0);
    b.box(m.steelDark, 0.38, pitH - 0.6, 0.45, x, PIT_FLOOR + pitH / 2, z, a);
  }
  for (const yy of [PIT_FLOOR + 5.0, PIT_FLOOR + 10.0, PIT_FLOOR + 15.0]) {
    b.torus(m.steelDark, 60.3, 0.28, 0, yy, 0, Math.PI / 2, 0, 0, TAU, 6, 96);
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + 0.1;
    const [x, , z] = P(a, 60.0, 0);
    b.box(m.warmLamp, 0.9, 0.16, 0.18, x, PIT_FLOOR + 8.0, z, a);
    glows.push({ x, y: PIT_FLOOR + 8.0, z, color: 'warm', size: 2.4 });
  }

  // plant resting on the pit floor, visible through the open bays
  const g0 = PIT_FLOOR + 0.02;
  for (let bay = 0; bay < 8; bay++) {
    const center = (bay / 8) * TAU + TAU / 16;
    // outer cluster near the rim
    {
      const [x, , z] = P(center, 51.6, 0);
      b.box(m.concreteDark, 4.6, 0.4, 4.0, x, g0 + 0.2, z, center);
      b.box(m.steelDark, 3.2, 1.8, 2.6, x, g0 + 1.3, z, center);
      b.box(m.steel, 3.5, 0.28, 2.9, x, g0 + 2.34, z, center);
      const [tx, , tz] = P(center + 0.075, 51.4, 0);
      b.cyl(m.rust, 0.95, 1.1, 2.7, tx, g0 + 1.65, tz, 14);
      const [tx2, , tz2] = P(center - 0.07, 51.8, 0);
      b.cyl(m.steelBlue, 0.78, 0.92, 2.1, tx2, g0 + 1.35, tz2, 14);
    }
    // mid cluster
    {
      const [x, , z] = P(center, 38.6, 0);
      b.box(m.concreteDark, 4.2, 0.4, 3.6, x, g0 + 0.2, z, center);
      b.box(m.orange, 2.6, 1.8, 2.2, x, g0 + 1.3, z, center);
      b.box(m.steelDark, 2.9, 0.26, 2.5, x, g0 + 2.33, z, center);
      const [tx, , tz] = P(center + 0.06, 38.2, 0);
      b.cyl(m.steelDark, 0.85, 1.05, 2.4, tx, g0 + 1.5, tz, 12);
    }
    // inner cluster beside the launch tube
    {
      const [x, , z] = P(center, 29.4, 0);
      b.box(m.steelBlue, 2.8, 2.0, 2.4, x, g0 + 1.2, z, center);
      b.box(m.yellow, 2.9, 0.35, 2.5, x, g0 + 2.38, z, center);
    }
    // low ground conduits running across the bay
    for (const side of [-0.03, 0.03]) {
      const a = center + side;
      const [cx, , cz] = P(a, 44.0, 0);
      b.box(m.steelDark, 0.5, 0.3, 18.0, cx, g0 + 0.2, cz, a);
      const [dx, , dz] = P(a, 30.5, 0);
      b.box(m.rust, 0.36, 0.26, 6.0, dx, g0 + 0.18, dz, a);
    }
    // floor work lamps on short posts
    for (const [degOff, rr] of [[-0.13, 54.0], [0.12, 45.5], [-0.1, 36.0], [0.11, 28.5]] as Array<[number, number]>) {
      const a = center + degOff;
      const [x, , z] = P(a, rr, 0);
      b.cyl(m.steelDark, 0.14, 0.2, 3.0, x, g0 + 1.5, z, 8);
      b.box(m.steelDark, 0.5, 0.45, 0.5, x, g0 + 3.1, z, a);
      b.sphere(m.warmLamp, 0.16, x, g0 + 3.45, z, 1, 1, 1, 8, 6);
      glows.push({ x, y: g0 + 3.45, z, color: 'warm', size: 2.2 });
    }
  }
}

/** Eight massive sloping buttress legs from the rim up to the tower shoulder. */
function buildButtresses(b: Batcher, m: MaterialLib, glows: GlowSpec[], beacons: BeaconSpec[]): void {
  const legSlab = (
    mat: THREE.Material,
    r0: number, y0: number, r1: number, y1: number, a: number,
    width: number, thick: number, normalOffset = 0,
  ): void => {
    const [ax, ay, az] = P(a, r0, y0);
    const [bx, by, bz] = P(a, r1, y1);
    const dir = new THREE.Vector3(bx - ax, by - ay, bz - az).normalize();
    const xAxis = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
    const n = new THREE.Vector3().crossVectors(dir, xAxis).normalize();
    const ox = n.x * normalOffset, oy = n.y * normalOffset, oz = n.z * normalOffset;
    b.slab(mat, ax + ox, ay + oy, az + oz, bx + ox, by + oy, bz + oz, width, thick);
  };

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;

    // massive concrete foot straddling the rim
    const [fx, , fz] = P(a, 57.0, 0);
    b.box(m.concreteDark, 11.6, 2.6, 10.0, fx, 1.55, fz, a);
    b.box(m.concrete, 10.6, 2.2, 9.0, fx, 3.9, fz, a);
    // deep abutment reaching the pit floor under the foot
    const abutH = 0.25 - PIT_FLOOR;
    b.box(m.concreteDark, 11.0, abutH, 9.6, fx, PIT_FLOOR + abutH / 2, fz, a);
    const [ibx, , ibz] = P(a, 52.1, 0);
    b.box(m.steel, 1.3, abutH * 0.9, 0.5, ibx, PIT_FLOOR + abutH * 0.5, ibz, a);
    b.box(m.hazard, 7.6, 0.6, 0.5, ibx, PIT_FLOOR + abutH * 0.72, ibz, a);
    const [hx, , hz] = P(a, 61.3, 0);
    b.box(m.hazard, 9.0, 0.55, 0.9, hx, 4.15, hz, a);
    for (const off of [-4.0, -1.4, 1.4, 4.0]) {
      for (const rr of [53.6, 60.4]) {
        const [bx, , bz] = P(a, rr, 0);
        b.cyl(m.rust, 0.34, 0.34, 1.0, bx + Math.cos(a) * off, 4.9, bz - Math.sin(a) * off, 8);
      }
    }
    // steel pier above the foot
    const [px, , pz] = P(a, 55.8, 0);
    b.box(m.steelBlue, 8.6, 6.6, 8.2, px, 8.3, pz, a);
    b.box(m.steelDark, 9.2, 1.0, 8.8, px, 12.1, pz, a);
    b.box(m.yellow, 8.8, 0.45, 8.4, px, 9.5, pz, a);
    for (const side of [-1, 1]) {
      const [sx, , sz] = P(a + side * 0.012, 55.6, 0);
      b.box(m.steelDark, 1.0, 4.6, 7.2, sx, 8.0, sz, a);
    }

    // main sloping leg: three heavy segments
    legSlab(m.steelBlue, 54.6, 13.0, 42.5, 20.8, a, 10.8, 6.2);
    legSlab(m.steel, 42.5, 20.8, 31.0, 27.2, a, 8.8, 5.2);
    legSlab(m.steelBlue, 31.0, 27.2, 25.0, 31.0, a, 7.0, 4.4);
    // outer flying brace under the leg
    legSlab(m.steelDark, 59.2, 8.0, 42.5, 20.8, a, 4.2, 3.2);
    legSlab(m.steelDark, 42.5, 20.8, 33.5, 25.0, a, 3.2, 2.8);
    // top deck plates following the leg
    legSlab(m.steelDark, 54.4, 13.2, 42.7, 21.0, a, 6.4, 0.5, 3.35);
    legSlab(m.steelDark, 42.4, 20.9, 31.2, 27.3, a, 5.6, 0.45, 2.85);
    legSlab(m.steelDark, 30.9, 27.3, 25.2, 31.0, a, 4.6, 0.4, 2.45);
    // armor cuffs
    for (const [r0, y0, r1, y1, w, th] of [
      [53.0, 13.9, 50.6, 15.3, 11.4, 6.8],
      [47.6, 17.5, 45.2, 18.8, 11.4, 6.8],
      [40.2, 22.2, 37.8, 23.6, 9.4, 5.8],
      [34.6, 25.4, 32.2, 26.7, 9.4, 5.8],
      [29.4, 28.1, 27.0, 29.5, 7.6, 5.0],
    ] as Array<[number, number, number, number, number, number]>) {
      legSlab(m.steelDark, r0, y0, r1, y1, a, w, th);
    }
    // twin guard rails along the upper deck of the leg
    for (const side of [-1, 1]) {
      const off = side * 2.4;
      for (const [r0, deck0, r1, deck1] of [
        [53.2, 17.6, 44.0, 23.5],
        [41.5, 24.35, 32.8, 29.05],
      ] as Array<[number, number, number, number]>) {
        const [ax, , az] = P(a, r0, 0);
        const [bx, , bz] = P(a, r1, 0);
        const tx = Math.cos(a) * off, tz = -Math.sin(a) * off;
        b.bar(m.steelLight, ax + tx, deck0 + 1.2, az + tz, bx + tx, deck1 + 1.2, bz + tz, 0.16);
        for (const t of [0.08, 0.38, 0.68, 0.96]) {
          const x = ax + (bx - ax) * t + tx, y = deck0 + (deck1 - deck0) * t, z = az + (bz - az) * t + tz;
          b.bar(m.steelLight, x, y, z, x, y + 1.2, z, 0.11);
        }
      }
    }
    // ladder rungs climbing the deck line
    for (let k = 0; k < 16; k++) {
      const t = (k + 0.5) / 16;
      const r = 53.0 + (38.0 - 53.0) * t;
      const y = 17.45 + (26.25 - 17.45) * t;
      const [lx, , lz] = P(a, r, 0);
      b.bar(m.yellow, lx - Math.cos(a) * 1.2, y + 0.08, lz + Math.sin(a) * 1.2, lx + Math.cos(a) * 1.2, y + 0.08, lz - Math.sin(a) * 1.2, 0.16);
    }
    // giant shoulder bracket merging into the tower
    const [bx2, , bz2] = P(a, 25.2, 0);
    b.box(m.steelDark, 7.6, 6.0, 11.2, bx2, 29.4, bz2, a);
    b.box(m.steelBlue, 6.2, 3.6, 8.4, bx2, 31.0, bz2, a);
    b.box(m.yellow, 7.0, 0.45, 10.4, bx2, 27.0, bz2, a);
    const [wx, , wz] = P(a, 34.0, 0);
    b.box(m.hazard, 9.2, 0.55, 0.8, wx, 25.4, wz, a);

    // shoulder beacon
    const [qx, , qz] = P(a, 29.8, 0);
    b.bar(m.steelDark, qx, 32.2, qz, qx, 35.4, qz, 0.2);
    b.sphere(m.redLamp, 0.32, qx, 35.6, qz, 1, 1, 1, 10, 7);
    if (i % 2 === 0) beacons.push({ x: qx, y: 35.6, z: qz, group: 'aviation' });
    for (const [rr, yy] of [
      [48.0, 24.0],
      [38.0, 30.0],
    ] as Array<[number, number]>) {
      const [lx, , lz] = P(a, rr, 0);
      glows.push({ x: lx, y: yy, z: lz, color: 'warm', size: 2.6 });
    }
  }
}

/** Tower shoulder ring, neck cladding and the pylons framing the crown base. */
/** Continuous central launch tube, constant width from the base floor to the tower shoulder. */
function buildLaunchCore(b: Batcher, m: MaterialLib, glows: GlowSpec[]): void {
  const baseY = PIT_FLOOR;
  const topY = 24.5;
  const shaftR = 21.6;
  const shaftBase = baseY + 2.55;
  const shaftH = topY - shaftBase;

  // flared pedestal and gusset feet on the apron floor
  b.cyl(m.concreteDark, 24.0, 25.0, 1.5, 0, baseY + 0.75, 0, 72);
  b.cyl(m.steelDark, 22.6, 23.0, 1.05, 0, baseY + 2.0, 0, 72);
  b.torus(m.steel, 22.7, 0.32, 0, baseY + 2.62, 0, Math.PI / 2, 0, 0, TAU, 8, 96);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + TAU / 16;
    const [x, , z] = P(a, 23.6, 0);
    b.box(m.steelDark, 3.0, 3.2, 3.6, x, baseY + 1.6, z, a);
    b.box(m.yellow, 2.4, 0.34, 0.5, x, baseY + 2.9, z, a);
  }
  // main shaft: straight, constant radius
  b.cyl(m.steelBlue, shaftR, shaftR, shaftH, 0, shaftBase + shaftH / 2, 0, 96);
  // darker cladding panels around the shaft
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU + TAU / 48;
    for (const [t0, t1] of [[0.05, 0.45], [0.55, 0.95]] as Array<[number, number]>) {
      const y0 = shaftBase + shaftH * t0, y1 = shaftBase + shaftH * t1;
      const [x, , z] = P(a, shaftR + 0.12, 0);
      b.box(m.steelDark, 2.6, y1 - y0, 0.3, x, (y0 + y1) / 2, z, a);
    }
  }
  // heavy circumferential bands spread along the full buried + exposed height
  for (let k = 1; k <= 10; k++) {
    const yy = shaftBase + (shaftH * k) / 11;
    b.cyl(m.steelDark, shaftR + 0.3, shaftR + 0.3, 0.55, 0, yy, 0, 96, 0, 0, 0, true);
  }
  // glowing energy slits around the launch tube
  for (let k = 0; k < 8; k++) {
    const yy = shaftBase + (shaftH * (k + 0.5)) / 8;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU + TAU / 48;
      const [x, , z] = P(a, shaftR + 0.34, yy);
      b.box(m.energyWindow, 0.8, 0.28, 0.16, x, yy, z, a);
    }
  }
  // service galleries ringing the shaft
  for (const frac of [0.22, 0.42, 0.62, 0.82]) {
    const yy = shaftBase + shaftH * frac;
    const floor = arcExtrudeGeometry(shaftR + 0.35, shaftR + 2.35, 0, TAU, yy, 0.16);
    b.add(m.steelDark, floor);
    floor.dispose();
    b.torus(m.steelLight, shaftR + 2.3, 0.07, 0, yy + 1.05, 0, Math.PI / 2, 0, 0, TAU, 5, 96);
    b.torus(m.steel, shaftR + 2.3, 0.05, 0, yy + 0.55, 0, Math.PI / 2, 0, 0, TAU, 5, 96);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU + TAU / 48;
      const [px, , pz] = P(a, shaftR + 2.3, 0);
      b.bar(m.steelLight, px, yy + 0.16, pz, px, yy + 1.08, pz, 0.06);
      if (i % 3 === 0) {
        const [gx, , gz] = P(a, shaftR + 2.0, 0);
        b.sphere(m.warmLamp, 0.14, gx, yy + 1.15, gz, 1, 1, 1, 8, 6);
        glows.push({ x: gx, y: yy + 1.15, z: gz, color: 'warm', size: 2.2 });
      }
    }
  }
  // vertical service pipes climbing the tube
  for (const [deg, mat, thick] of [[28, m.steelDark, 0.32], [118, m.rust, 0.26], [208, m.steelDark, 0.3], [298, m.rust, 0.24]] as Array<[number, THREE.Material, number]>) {
    const a = DEG(deg);
    const p0 = P(a, shaftR + 0.5, shaftBase + 0.4);
    const p1 = P(a, shaftR + 0.5, topY - 0.6);
    b.bar(mat, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], thick);
  }
  // top collar meeting the tower shoulder
  b.cyl(m.steelDark, shaftR + 1.2, shaftR + 1.2, 1.3, 0, topY - 0.65, 0, 96);
  b.torus(m.steel, shaftR + 1.3, 0.28, 0, topY - 1.0, 0, Math.PI / 2, 0, 0, TAU, 8, 96);
}
function buildTower(b: Batcher, m: MaterialLib, glows: GlowSpec[], beacons: BeaconSpec[]): void {
  b.cyl(m.steelDark, 19.6, 21.7, 4.6, 0, 26.8, 0, 96);
  b.cyl(m.steelBlue, 18.6, 19.6, 4.0, 0, 31.0, 0, 96);
  b.cyl(m.steelDark, 18.5, 18.9, 0.7, 0, 33.15, 0, 96, 0, 0, 0, true);
  b.torus(m.steel, 18.7, 0.4, 0, 33.35, 0, Math.PI / 2, 0, 0, TAU, 8, 96);
  b.cyl(m.yellow, 19.75, 19.75, 0.5, 0, 29.35, 0, 96, 0, 0, 0, true);
  b.cyl(m.steelDark, 20.5, 20.5, 0.8, 0, 27.4, 0, 96, 0, 0, 0, true);
  b.cyl(m.yellow, 19.35, 19.35, 0.5, 0, 30.5, 0, 96, 0, 0, 0, true);
  // vertical ribs around shoulder and neck
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU + 0.03;
    const [x, , z] = P(a, 21.0, 0);
    b.box(m.steelDark, 0.75, 4.2, 0.9, x, 26.8, z, a);
    const [x2, , z2] = P(a + 0.065, 19.55, 0);
    b.box(m.steel, 0.45, 3.4, 0.55, x2, 31.0, z2, a + 0.065);
  }
  // eight pylons framing the crown base
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + TAU / 16;
    const [x, , z] = P(a, 19.6, 0);
    b.box(m.steelBlue, 3.0, 9.5, 4.2, x, 34.4, z, a);
    b.box(m.steelDark, 3.4, 1.1, 4.6, x, 30.6, z, a);
    b.box(m.steelDark, 3.2, 0.9, 4.4, x, 38.6, z, a);
    b.box(m.steelLight, 0.5, 7.2, 0.5, x, 34.5, z, a);
    const [fx, , fz] = P(a, 21.8, 0);
    b.box(m.steelDark, 1.6, 6.4, 0.5, fx, 34.4, fz, a);
    b.box(m.yellow, 2.4, 0.7, 0.55, fx, 32.0, fz, a);
    b.sphere(m.warmLamp, 0.2, x, 39.5, z, 1, 1, 1, 8, 6);
    glows.push({ x, y: 39.5, z, color: 'warm', size: 2.6 });
  }
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * TAU + 0.04;
    const [x, , z] = P(a, 20.8, 0);
    b.box(m.steel, 2.2, 1.8, 0.5, x, 26.4, z, a);
    if (i % 4 === 0) {
      const [gx, , gz] = P(a, 21.1, 0);
      b.sphere(m.warmLamp, 0.16, gx, 25.6, gz, 1, 1, 1, 8, 6);
      glows.push({ x: gx, y: 25.6, z: gz, color: 'warm', size: 2.1 });
    }
  }
  for (const ad of [40, 130, 220, 310]) {
    const a = DEG(ad);
    const [x, , z] = P(a, 20.7, 0);
    b.cyl(m.steelDark, 0.18, 0.28, 7.0, x, 29.6, z, 8);
    b.box(m.steelDark, 0.9, 0.35, 0.5, x, 33.1, z, a);
    b.sphere(m.redLamp, 0.16, x, 33.4, z, 1, 1, 1, 8, 6);
    beacons.push({ x, y: 33.4, z, group: 'aviation' });
  }
}

function buildCollarAndCrown(
  b: Batcher,
  m: MaterialLib,
  scene: THREE.Object3D,
  glows: GlowSpec[],
  beacons: BeaconSpec[],
): {
  burnerMat: THREE.MeshBasicMaterial;
  wallGlowMat: THREE.MeshBasicMaterial;
  bladeMat: THREE.MeshBasicMaterial;
} {
  // ---------- collar ring + walkway deck ----------
  b.cyl(m.steelBlue, 30.2, 29.2, 5.2, 0, 42.8, 0, 96);
  b.cyl(m.steelDark, 30.6, 30.6, 0.9, 0, 40.6, 0, 96, 0, 0, 0, true);
  b.cyl(m.steelDark, 30.7, 30.7, 0.8, 0, 45.4, 0, 96, 0, 0, 0, true);
  b.cyl(m.yellow, 30.45, 30.45, 0.6, 0, 43.4, 0, 96, 0, 0, 0, true);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU + 0.05;
    const p0 = P(a, 26.2, 37.6);
    const p1 = P(a, 30.0, 40.7);
    b.bar(m.steelDark, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.6);
    const [x, , z] = P(a, 30.5, 41.8);
    b.box(m.steel, 1.0, 1.8, 0.6, x, 41.8, z, a);
  }
  b.ring(m.steelDark, 28.8, 33.2, 0, 46.0, 0, 0, TAU, 96);
  b.torus(m.steel, 33.15, 0.18, 0, 46.0, 0, Math.PI / 2, 0, 0, TAU, 6, 96);
  b.torus(m.steelDark, 29.0, 0.3, 0, 46.15, 0, Math.PI / 2, 0, 0, TAU, 6, 96);

  // yellow lattice gantry wrapped around the base of the crown
  const gantryR = 33.0;
  const gantryIn = 30.1;
  const gantryBot = 46.4;
  const gantryTop = 49.2;
  for (let i = 0; i < 24; i++) {
    const a0 = (i / 24) * TAU;
    const a1 = ((i + 1) / 24) * TAU;
    const [px, , pz] = P(a0, gantryR, 0);
    const [ix, , iz] = P(a0, gantryIn, 0);
    const [nx, , nz] = P(a1, gantryR, 0);
    b.bar(m.yellow, px, gantryBot, pz, px, gantryTop, pz, 0.17);
    b.bar(m.yellow, ix, gantryTop, iz, px, gantryTop, pz, 0.16);
    b.bar(m.yellow, ix, gantryBot, iz, px, gantryBot, pz, 0.15);
    b.bar(m.yellow, px, gantryBot, pz, nx, gantryTop, nz, 0.12);
    b.bar(m.yellow, px, gantryTop, pz, nx, gantryTop, nz, 0.16);
  }
  addArcBars(b, m.steelLight, 33.05, 50.1, 0, TAU, 96, 0.07);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    const [x, , z] = P(a, 33.05, 0);
    b.bar(m.steelLight, x, 49.2, z, x, 50.1, z, 0.08);
  }

  // ---------- recessed deck under the crown ----------
  const FLOOR = 55.7;
  b.cyl(m.steelDark, 25.75, 25.75, 1.5, 0, 54.95, 0, 96);
  b.cyl(m.dark, 25.5, 25.5, 0.24, 0, FLOOR - 0.12, 0, 96);
  b.torus(m.steel, 25.72, 0.28, 0, FLOOR, 0, Math.PI / 2, 0, 0, TAU, 8, 96);

  // skirt connecting the deck to the crown wall
  b.cyl(m.steelDark, 28.4, 28.4, 3.3, 0, 47.65, 0, 96);
  b.cyl(m.steelBlue, 28.7, 28.7, 1.2, 0, 48.5, 0, 96, 0, 0, 0, true);

  // ---------- complete crown wall: 24 ribbed panels ----------
  const plates = 24;
  const spanP = TAU / plates;
  const crownBase = 49.0;
  const crownTop = 67.4;
  const fullH = crownTop - crownBase;
  for (let i = 0; i < plates; i++) {
    const start = i * spanP + 0.012;
    const s = spanP - 0.024;
    const geo = arcExtrudeGeometry(25.9, 28.9, start, s, crownBase, fullH);
    b.add(m.steelBlue, geo);
    geo.dispose();
    const g2 = arcExtrudeGeometry(28.9, 29.22, start + s * 0.14, s * 0.72, crownBase + 2.1, fullH - 4.2);
    b.add(m.steelDark, g2);
    g2.dispose();
    const g3 = arcExtrudeGeometry(25.72, 29.1, start, s, crownTop - 0.65, 0.65);
    b.add(m.steelDark, g3);
    g3.dispose();
    const g4 = arcExtrudeGeometry(25.76, 26.15, start, s, crownBase, 0.55);
    b.add(m.trim, g4);
    g4.dispose();
    for (const frac of [0.03, 0.5, 0.97]) {
      const a = start + s * frac;
      const [x, , z] = P(a, 29.15, 0);
      b.box(m.steelDark, 0.55, fullH - 1.5, 0.72, x, crownBase + fullH * 0.5, z, a);
      const [ix, , iz] = P(a, 25.8, 0);
      b.box(m.steel, 0.42, fullH - 2.2, 0.5, ix, crownBase + fullH * 0.5, iz, a);
    }
  }
  b.cyl(m.steelDark, 29.35, 29.35, 0.85, 0, crownBase + 1.7, 0, 96, 0, 0, 0, true);
  b.cyl(m.rust, 29.16, 29.16, 1.3, 0, crownBase + fullH * 0.45, 0, 96, 0, 0, 0, true);
  b.cyl(m.steelDark, 29.3, 29.3, 0.55, 0, crownTop - 1.15, 0, 96, 0, 0, 0, true);
  b.torus(m.steel, 28.95, 0.32, 0, crownTop + 0.05, 0, Math.PI / 2, 0, 0, TAU, 8, 96);

  // static inner wall face with dark ribs
  const innerH = crownTop - FLOOR - 0.2;
  b.cyl(m.steelBlueBack, 25.78, 25.78, innerH, 0, FLOOR + innerH / 2, 0, 96, 0, 0, 0, true);
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * TAU + 0.02;
    const [ix, , iz] = P(a, 25.64, 0);
    b.box(m.steelDark, 0.42, innerH - 0.5, 0.34, ix, FLOOR + innerH / 2, iz, a);
  }

  // additive heat-glow sheet just inside the inner wall
  const wallGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.5, 0.55, 0.22),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.BackSide,
    toneMapped: false,
  });
  const wallGlow = new THREE.Mesh(new THREE.CylinderGeometry(25.58, 25.58, innerH - 0.8, 96, 1, true), wallGlowMat);
  wallGlow.position.y = FLOOR + innerH / 2;
  wallGlow.renderOrder = 3;
  wallGlow.userData.noPrepass = true;
  wallGlow.castShadow = false;
  wallGlow.receiveShadow = false;
  scene.add(wallGlow);

  // ---------- burner array: 8 wedge sectors x 14 cells ----------
  const burnerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.15, 0.18, 0.04),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  burnerMat.userData.ember = [1.15, 0.18, 0.04];
  burnerMat.userData.hot = [2.0, 2.5, 3.3];
  const bladeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.75, 1.05), toneMapped: false });
  bladeMat.userData.baseColor = [0.95, 1.55, 2.1];
  const rnd = seeded(2027);

  const addBurner = (x: number, z: number, y0: number, scl: number, variant: number): void => {
    const h = (2.45 + rnd() * 0.5) * scl;
    b.cyl(m.steelDark, 1.32 * scl, 1.5 * scl, 0.3, x, y0 + 0.15, z, 14);
    b.cyl(m.column, 0.98 * scl, 1.14 * scl, h, x, y0 + 0.3 + h / 2, z, 14, 0, 0, 0, true);
    b.cyl(variant % 3 === 0 ? m.rust : m.steelDark, 1.045 * scl, 1.085 * scl, 0.22, x, y0 + 0.3 + h * 0.3, z, 14, 0, 0, 0, true);
    b.cyl(m.steel, 1.02 * scl, 1.045 * scl, 0.16, x, y0 + 0.3 + h * 0.76, z, 14, 0, 0, 0, true);
    b.cyl(m.rust, 1.0 * scl, 1.0 * scl, 0.18, x, y0 + 0.3 + h, z, 14, 0, 0, 0, true);
    const linerH = h - 0.06;
    const liner = new THREE.CylinderGeometry(0.82 * scl, 0.86 * scl, linerH, 14, 1, true);
    b.add(burnerMat, liner, trs(x, y0 + 0.32 + linerH / 2, z));
    liner.dispose();
    b.disc(burnerMat, 0.82 * scl, x, y0 + 0.85, z, 'y', 14);
    b.torus(m.steelLight, 1.02 * scl, 0.13 * scl, x, y0 + 0.3 + h, z, Math.PI / 2, 0, 0, TAU, 6, 16);
    for (let k = 0; k < 4; k++) {
      const ka = (k / 4) * TAU + 0.35;
      b.box(m.steelDark, 0.16, h * 0.76, 0.2, x + Math.cos(ka) * 1.11 * scl, y0 + 0.3 + h * 0.48, z + Math.sin(ka) * 1.11 * scl, -ka);
    }
  };

  const sectors = 8;
  const sectorSpan = TAU / sectors;
  const angGap = DEG(1.8);
  const rows = [
    { r: 9.0, n: 2, tierH: 0.8, scl: 0.94 },
    { r: 12.8, n: 3, tierH: 1.25, scl: 0.98 },
    { r: 16.4, n: 4, tierH: 1.85, scl: 1.0 },
    { r: 20.0, n: 5, tierH: 2.45, scl: 1.03 },
  ];
  const tiers: Array<[number, number, number]> = [
    [5.4, 11.3, 0.8],
    [11.3, 14.9, 1.25],
    [14.9, 18.6, 1.85],
    [18.6, 25.5, 2.45],
  ];
  for (let i = 0; i < sectors; i++) {
    const baseA = i * sectorSpan;
    const center = baseA + sectorSpan * 0.5;
    const s0 = baseA + angGap;
    const sSpan = sectorSpan - angGap * 2;
    for (let t = 0; t < tiers.length; t++) {
      const [r0, r1, h] = tiers[t];
      const geo = arcExtrudeGeometry(r0, r1, s0, sSpan, FLOOR, h);
      b.add(t % 2 === 0 ? m.panel : m.steelBlue, geo);
      geo.dispose();
      const gEdge = arcExtrudeGeometry(r1 - 0.42, r1 - 0.08, s0, sSpan, FLOOR + h, 0.1);
      b.add(m.steelDark, gEdge);
      gEdge.dispose();
    }
    for (const side of [0, 1]) {
      const aEdge = s0 + sSpan * side;
      for (let t = 0; t < tiers.length; t++) {
        const [r0, r1, h] = tiers[t];
        const [ex, , ez] = P(aEdge, (r0 + r1) / 2, 0);
        b.box(m.steelDark, 0.55, 0.34, r1 - r0, ex, FLOOR + h + 0.12, ez, aEdge);
      }
    }
    rows.forEach((row, ri) => {
      const pitch = 2.7;
      for (let k = 0; k < row.n; k++) {
        const off = (k - (row.n - 1) / 2) * pitch;
        const a = center + off / row.r;
        const [x, , z] = P(a, row.r, 0);
        addBurner(x, z, FLOOR + row.tierH, row.scl * (0.96 + rnd() * 0.07), i * 7 + ri * 5 + k);
      }
    });
    addArcBars(b, m.steelDark, 10.95, FLOOR + 1.08, s0 + 0.02, s0 + sSpan - 0.02, 4, 0.24);
    addArcBars(b, m.rust, 14.7, FLOOR + 1.58, s0 + 0.02, s0 + sSpan - 0.02, 4, 0.2);
    addArcBars(b, m.steelDark, 18.3, FLOOR + 2.2, s0 + 0.02, s0 + sSpan - 0.02, 4, 0.22);
    for (const rr of [22.2, 23.4, 24.2]) {
      const [px, , pz] = P(center + (rr - 23.2) * 0.07, rr, 0);
      b.cyl(m.steelDark, 0.13, 0.13, 1.7, px, FLOOR + 2.45 + 0.9, pz, 8);
    }
  }

  // radial divider walls with green-grey trim caps
  for (let i = 0; i < sectors; i++) {
    const a = i * sectorSpan;
    const wallBot = FLOOR - 0.3;
    const wallTop = 62.7;
    const rMid = 15.4;
    const len = 19.6;
    const [x, , z] = P(a, rMid, 0);
    b.box(m.steel, 0.95, wallTop - wallBot, len, x, (wallTop + wallBot) / 2, z, a);
    for (const side of [-1, 1]) {
      const [sx, , sz] = P(a + side * 0.012, rMid, 0);
      b.box(m.steelDark, 0.5, wallTop - wallBot - 0.9, len - 0.8, sx, (wallTop + wallBot) / 2 + 0.05, sz, a);
    }
    b.box(m.trim, 1.5, 0.46, len + 0.25, x, wallTop + 0.22, z, a);
    b.box(m.steelDark, 2.0, 0.24, len + 0.4, x, wallTop - 0.16, z, a);
    b.box(m.steelDark, 1.8, 0.42, len, x, wallBot + 0.2, z, a);
    for (const rr of [7.0, 10.6, 14.2, 17.8, 21.4, 24.6]) {
      const [rx, , rz] = P(a, rr, 0);
      b.box(m.steelDark, 1.42, wallTop - wallBot - 0.6, 0.36, rx, (wallTop + wallBot) / 2, rz, a);
      b.box(m.trim, 1.54, 0.24, 0.5, rx, wallTop + 0.46, rz, a);
    }
  }

  // ---------- central machinery hub ----------
  b.cyl(m.steelDark, 5.6, 5.6, 1.3, 0, FLOOR + 0.65, 0, 48);
  b.torus(m.steel, 5.42, 0.22, 0, FLOOR + 1.32, 0, Math.PI / 2, 0, 0, TAU, 8, 64);
  b.torus(m.trim, 5.05, 0.16, 0, FLOOR + 1.58, 0, Math.PI / 2, 0, 0, TAU, 6, 64);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + TAU / 16;
    const [x, , z] = P(a, 4.05, 0);
    b.box(m.steel, 1.5, 1.5, 1.05, x, FLOOR + 1.9, z, a);
    b.cyl(m.steelLight, 0.42, 0.52, 1.1, x, FLOOR + 3.05, z, 12);
    b.sphere(m.steelDark, 0.5, x, FLOOR + 2.5, z, 1, 1, 1, 10, 7);
    const [x2, , z2] = P(a, 5.55, 0);
    b.bar(m.rust, x, FLOOR + 2.0, z, x2, FLOOR + 1.35, z2, 0.28);
  }
  b.cyl(m.steel, 3.0, 3.5, 2.6, 0, FLOOR + 2.55, 0, 40);
  b.cyl(m.steelDark, 2.35, 3.0, 1.25, 0, FLOOR + 4.47, 0, 36);
  b.torus(m.steelLight, 2.5, 0.2, 0, FLOOR + 3.85, 0, Math.PI / 2, 0, 0, TAU, 8, 48);
  b.cyl(m.steelLight, 1.25, 1.65, 1.7, 0, FLOOR + 5.65, 0, 24);
  b.cyl(m.steelDark, 1.7, 1.7, 0.35, 0, FLOOR + 4.85, 0, 24);
  b.torus(m.steel, 1.55, 0.2, 0, FLOOR + 6.15, 0, Math.PI / 2, 0, 0, TAU, 8, 32);
  b.cyl(burnerMat, 1.05, 1.25, 0.5, 0, FLOOR + 6.45, 0, 24);
  b.torus(m.steelLight, 1.32, 0.15, 0, FLOOR + 6.72, 0, Math.PI / 2, 0, 0, TAU, 8, 32);
  const hubGlow = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.16, 8, 64), bladeMat);
  hubGlow.rotation.x = Math.PI / 2;
  hubGlow.position.y = FLOOR + 3.1;
  hubGlow.userData.noPrepass = true;
  hubGlow.castShadow = false;
  hubGlow.receiveShadow = false;
  scene.add(hubGlow);
  const hubGlow2 = new THREE.Mesh(new THREE.TorusGeometry(5.0, 0.1, 6, 64), bladeMat);
  hubGlow2.rotation.x = Math.PI / 2;
  hubGlow2.position.y = FLOOR + 1.9;
  hubGlow2.userData.noPrepass = true;
  hubGlow2.castShadow = false;
  hubGlow2.receiveShadow = false;
  scene.add(hubGlow2);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + 0.1;
    const [x, , z] = P(a, 2.75, 0);
    b.cyl(m.steelDark, 0.15, 0.15, 2.2, x, FLOOR + 2.4, z, 8);
  }

  // core-synced blue lamps around the outer crown wall
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + TAU / 16;
    const [x, y, z] = P(a, 29.35, 62.2);
    b.sphere(m.blueLamp, 0.24, x, y, z, 1, 1, 1, 8, 6);
    beacons.push({ x, y, z, group: 'core' });
    glows.push({ x, y, z, color: 'blue', size: 2.4 });
  }
  return { burnerMat, wallGlowMat, bladeMat };
}

function buildPulsePipes(m: MaterialLib, scene: THREE.Object3D): Array<{ mat: THREE.MeshBasicMaterial; speed: number }> {
  const result: Array<{ mat: THREE.MeshBasicMaterial; speed: number }> = [];

  const makePulse = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    radius: number,
    seed: number,
    speed: number,
    vertical = false,
  ): void => {
    const dir = p1.clone().sub(p0);
    const len = dir.length();
    const tex = createPulseTexture(seed);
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
    const geo = new THREE.CylinderGeometry(radius, radius, len, 10, 1, true);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(p0).lerp(p1, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    mesh.userData.noPrepass = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 4;
    void vertical;
    scene.add(mesh);
    result.push({ mat, speed });
  };

  // pulsing conduits running up four of the main buttress legs
  const legs: Array<{ deg: number; speed: number }> = [
    { deg: 20, speed: 0.13 },
    { deg: 110, speed: 0.16 },
    { deg: 200, speed: 0.11 },
    { deg: 290, speed: 0.15 },
  ];
  for (let i = 0; i < legs.length; i++) {
    const a = DEG(legs[i].deg);
    makePulse(new THREE.Vector3(...P(a, 51.8, 18.4)), new THREE.Vector3(...P(a, 43.6, 23.75)), 0.24, 1 + i * 2, legs[i].speed);
    makePulse(new THREE.Vector3(...P(a, 40.8, 24.95)), new THREE.Vector3(...P(a, 32.4, 29.3)), 0.22, 2 + i * 2, legs[i].speed);
  }

  // two vertical pulse conduits on the tower neck
  for (let i = 0; i < 2; i++) {
    const a = i === 0 ? DEG(68) : DEG(248);
    makePulse(new THREE.Vector3(...P(a, 20.9, 29.0)), new THREE.Vector3(...P(a, 20.9, 33.0)), 0.18, 20 + i, 0.12 + i * 0.03, true);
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

  buildApron(eb, m, glows);
  buildBase(eb, m, glows, beacons);
  buildLaunchCore(eb, m, glows);
  buildButtresses(eb, m, glows, beacons);
  buildTower(eb, m, glows, beacons);

  // upper collar / crown / burner array, scaled down onto the tower shoulder
  const topBatch = new Batcher();
  const upper = new THREE.Group();
  upper.name = 'engine-upper';
  const topGlows: GlowSpec[] = [];
  const topBeacons: BeaconSpec[] = [];
  const core = buildCollarAndCrown(topBatch, m, upper, topGlows, topBeacons);
  topBatch.finalize(upper);
  upper.position.set(0, TOP_Y, 0);
  upper.scale.setScalar(TOP_S);
  root.add(upper);
  for (const g of topGlows) {
    const [x, y, z] = topPoint(g.x, g.y, g.z);
    glows.push({ x, y, z, color: g.color, size: g.size * TOP_S });
  }
  for (const bcn of topBeacons) {
    const [x, y, z] = topPoint(bcn.x, bcn.y, bcn.z);
    beacons.push({ x, y, z, group: bcn.group });
  }

  // vent stacks on the upper collar (mapped through the upper-group transform)
  for (const [deg, h] of [
    [140, 5.2],
    [235, 4.0],
    [345, 4.6],
  ] as Array<[number, number]>) {
    const a = DEG(deg);
    const [x0, , z0] = P(a, 29.6, 0);
    const [x, , z] = topPoint(x0, 0, z0);
    const baseY = TOP_Y + 46.0 * TOP_S;
    const vh = h * TOP_S;
    eb.cyl(m.steelDark, 0.5 * TOP_S, 0.7 * TOP_S, vh, x, baseY + vh / 2, z, 12);
    eb.cyl(m.steel, 0.66 * TOP_S, 0.66 * TOP_S, 0.5 * TOP_S, x, baseY + vh - 0.2 * TOP_S, z, 12);
    eb.torus(m.yellow, 0.6 * TOP_S, 0.08 * TOP_S, x, baseY + vh * 0.55, z, Math.PI / 2, 0, 0, TAU, 5, 10);
    steamVents.push({ x, y: baseY + vh + 0.3 * TOP_S, z, spread: 1.0 * TOP_S, rise: 7.5 * TOP_S, rate: 0.55 });
  }

  // construction hoist running beside the upper crown
  const ha = DEG(66);
  const hr = 22.4;
  const [hx, , hz] = P(ha, hr, 0);
  const hTop = 44.5;
  for (const off of [-0.5, 0.5]) {
    eb.bar(m.steelLight, hx + Math.cos(ha) * off, 3.4, hz - Math.sin(ha) * off, hx + Math.cos(ha) * off, hTop, hz - Math.sin(ha) * off, 0.16);
  }
  for (let y = 6; y <= hTop; y += 3.2) {
    eb.bar(m.steelLight, hx - Math.cos(ha) * 0.5, y, hz + Math.sin(ha) * 0.5, hx + Math.cos(ha) * 0.5, y, hz - Math.sin(ha) * 0.5, 0.12);
    eb.bar(m.steelDark, hx, y, hz, Math.sin(ha) * 20.8, y, Math.cos(ha) * 20.8, 0.14);
  }
  const hoistCage = buildHoist(m, root);
  hoistCage.position.set(hx, 30, hz);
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

  // work light masts on the outer rim
  for (const deg of [50, 140, 230, 320]) {
    const a = DEG(deg);
    const [x, , z] = P(a, 61.3, 0);
    eb.cyl(m.steelDark, 0.2, 0.3, 9.5, x, 5.0, z, 10);
    eb.box(m.steelDark, 1.4, 0.32, 0.8, x, 9.8, z, a);
    const [lx, ly, lz] = P(a, 60.8, 9.55);
    eb.box(m.warmLamp, 1.1, 0.24, 0.3, lx, ly, lz, a);
    glows.push({ x: lx, y: ly, z: lz, color: 'warm', size: 4.4 });
    beacons.push({ x, y: 10.25, z, group: 'amber' });
    eb.sphere(m.amberLamp, 0.18, x, 10.25, z, 1, 1, 1, 8, 6);
  }

  // crane lift seat and the collar robot mount (upper-assembly coordinates mapped down)
  const seatA = DEG(195);
  const [sx, sy, sz] = P(seatA, 28.2, 67.5);
  const [tsx, tsy, tsz] = topPoint(sx, sy, sz);
  const liftSeat = new THREE.Vector3(tsx * S, tsy * S, tsz * S);
  const [cx0, , cz0] = P(DEG(168), 32.2, 0);
  const collarSeat = new THREE.Vector3(cx0 * TOP_S * S, (TOP_Y + 46.02 * TOP_S) * S, cz0 * TOP_S * S);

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

  const topY = (TOP_Y + 67.4 * TOP_S) * S;
  return {
    burnerMat: core.burnerMat,
    wallGlowMat: core.wallGlowMat,
    bladeMat: core.bladeMat,
    coreLightPos: new THREE.Vector3(0, TOP_Y + 60 * TOP_S, 0).multiplyScalar(S),
    steamVents,
    pulseMats,
    hoistCage,
    liftSeat,
    glows,
    beacons,
    flameBase: new THREE.Vector3(0, TOP_Y + 59.0 * TOP_S, 0).multiplyScalar(S),
    flameRadius: 25.6 * TOP_S * S,
    collarSeat,
    topScale: TOP_S,
    topY,
  };
}
