import * as THREE from 'three';
import { Batcher } from './Batcher';
import type { MaterialLib } from '../render/materials';
import { arcExtrudeGeometry } from './engine';
import {
  createCrawlerCrane,
  createGantryCrane,
  createRobotArm,
  createVehicle,
  type CrawlerRig,
  type GantryRig,
  type RobotArmRig,
  type VehicleRig,
} from './machines';
import type { BeaconSpec, GlowSpec, SparkSpec, SteamSpec } from './types';

const TAU = Math.PI * 2;
const DEG = THREE.MathUtils.degToRad;

/** Local frame of a corner work zone: +Z points radially outward from the engine. */
export class Zone {
  constructor(
    readonly ox: number,
    readonly oz: number,
    readonly ry: number,
  ) {}
  world(lx: number, lz: number): [number, number] {
    const c = Math.cos(this.ry);
    const s = Math.sin(this.ry);
    return [this.ox + lx * c + lz * s, this.oz - lx * s + lz * c];
  }
  yaw(lry = 0): number {
    return this.ry + lry;
  }
  point(lx: number, y: number, lz: number): [number, number, number] {
    const [x, z] = this.world(lx, lz);
    return [x, y, z];
  }
  group(g: THREE.Object3D, lx: number, y: number, lz: number, lry = 0): void {
    const [x, z] = this.world(lx, lz);
    g.position.set(x, y, z);
    g.rotation.y = this.yaw(lry);
  }
  box(b: Batcher, mat: THREE.Material, w: number, h: number, d: number, lx: number, y: number, lz: number, lry = 0): void {
    const [x, z] = this.world(lx, lz);
    b.box(mat, w, h, d, x, y, z, this.yaw(lry));
  }
  boxR(
    b: Batcher,
    mat: THREE.Material,
    w: number,
    h: number,
    d: number,
    lx: number,
    y: number,
    lz: number,
    rx = 0,
    lry = 0,
    rz = 0,
  ): void {
    const [x, z] = this.world(lx, lz);
    b.boxR(mat, w, h, d, x, y, z, rx, this.yaw(lry), rz);
  }
  cyl(
    b: Batcher,
    mat: THREE.Material,
    rTop: number,
    rBot: number,
    h: number,
    lx: number,
    y: number,
    lz: number,
    seg = 16,
  ): void {
    const [x, z] = this.world(lx, lz);
    b.cyl(mat, rTop, rBot, h, x, y, z, seg);
  }
}

export const FRAMES = {
  SE: new Zone(72.12, 72.12, Math.PI / 4),
  SW: new Zone(-72.12, 72.12, -Math.PI / 4),
  NE: new Zone(72.12, -72.12, (3 * Math.PI) / 4),
  NW: new Zone(-72.12, -72.12, (-3 * Math.PI) / 4),
};

/** Uniform 1:200 support-base scale applied about each corner zone centre. */
export const ZONE_SCALE = 0.4;
/** World radius of the scaled SE gate gantry (local z = 51 in the SE zone). */
export const GATE_R = 102 + 51 * ZONE_SCALE;

/** Transform a zone-local point into the scaled support-base world position. */
export function zoneWorld(z: Zone, lx: number, lz: number): [number, number] {
  const [x, zz] = z.world(lx, lz);
  return [z.ox + (x - z.ox) * ZONE_SCALE, z.oz + (zz - z.oz) * ZONE_SCALE];
}

export function zonePoint(z: Zone, lx: number, y: number, lz: number): [number, number, number] {
  const [x, zz] = zoneWorld(z, lx, lz);
  return [x, y * ZONE_SCALE, zz];
}

export interface SiteHandles {
  gantry: GantryRig;
  gantryZone: Zone;
  crawler: CrawlerRig;
  crawlerZone: Zone;
  robots: RobotArmRig[];
  steamVents: SteamSpec[];
  glows: GlowSpec[];
  beacons: BeaconSpec[];
  sparks: SparkSpec[];
  warmLights: Array<{ x: number; y: number; z: number; intensity: number; distance: number }>;
}

// ---------- reusable prop builders ----------

function addLightPole(
  b: Batcher,
  m: MaterialLib,
  z: Zone,
  lx: number,
  lz: number,
  glows: GlowSpec[],
  lry = 0,
  height = 7.4,
  color: 'warm' | 'blue' = 'warm',
): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry);
  b.box(m.concreteDark, 0.7, 0.35, 0.7, x, 0.18, wz, yaw);
  b.cyl(m.steelDark, 0.13, 0.22, height, x, height / 2, wz, 8);
  const ax = x + Math.sin(yaw) * 0.9;
  const az = wz + Math.cos(yaw) * 0.9;
  b.bar(m.steelDark, x, height - 0.1, wz, ax, height + 0.15, az, 0.14);
  b.box(m.steelDark, 0.85, 0.22, 0.5, ax, height + 0.05, az, yaw);
  b.sphere(color === 'warm' ? m.warmLamp : m.blueLamp, 0.24, ax, height - 0.08, az, 1, 1, 1, 8, 6);
  glows.push({ x: ax, y: height - 0.08, z: az, color, size: 4.2 });
  if (color === 'warm') {
    b.box(m.steelDark, 0.5, 0.5, 0.4, x, height * 0.45, wz, yaw);
  }
}

function addFence(b: Batcher, m: MaterialLib, z: Zone, ax: number, az: number, bx: number, bz: number, h = 2.3): void {
  const [x0, z0] = z.world(ax, az);
  const [x1, z1] = z.world(bx, bz);
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(len / 3.6));
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const x = x0 + (x1 - x0) * k;
    const zz = z0 + (z1 - z0) * k;
    b.box(m.steelLight, 0.14, h, 0.14, x, h / 2 + 0.08, zz);
    if (i % 3 === 0) b.box(m.concreteDark, 0.55, 0.25, 0.55, x, 0.14, zz);
  }
  for (const yy of [0.45, 1.15, h + 0.02]) b.bar(m.steelLight, x0, yy, z0, x1, yy, z1, 0.09);
  // safety boards at intervals
  for (let i = 0; i < n; i++) {
    if (i % 3 === 1) {
      const k = (i + 0.5) / n;
      const x = x0 + (x1 - x0) * k;
      const zz = z0 + (z1 - z0) * k;
      const a = Math.atan2(x1 - x0, z1 - z0);
      b.box(m.steelDark, 0.08, 0.55, 2.4, x, 1.5, zz, a);
    }
  }
}

function addContainer(
  b: Batcher,
  m: MaterialLib,
  z: Zone,
  lx: number,
  lz: number,
  yBase: number,
  mat: THREE.Material,
  lry = 0,
  snow = true,
): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry);
  b.box(mat, 6.0, 2.6, 2.5, x, yBase + 1.3, wz, yaw);
  // corrugation ribs along the long sides
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  for (let i = -2; i <= 2; i++) {
    for (const side of [-1.27, 1.27]) {
      const off = i * 1.12;
      const px = x + off * c + side * s;
      const pz = wz - off * s + side * c;
      b.box(off % 2 === 0 ? m.steelDark : mat, 0.22, 2.3, 0.08, px, yBase + 1.3, pz, yaw);
    }
  }
  // doors at one end
  b.box(m.steelDark, 0.08, 2.3, 2.3, x + 3.02 * s, yBase + 1.3, wz + 3.02 * c, yaw);
  b.box(m.steelLight, 0.1, 2.2, 0.14, x + 3.08 * s, yBase + 1.3, wz + 3.08 * c, yaw);
  if (snow) b.box(m.snow, 5.9, 0.18, 2.4, x, yBase + 2.68, wz, yaw);
  for (const [ox, oz] of [
    [-2.8, -1.05],
    [2.8, -1.05],
    [-2.8, 1.05],
    [2.8, 1.05],
  ] as Array<[number, number]>) {
    b.box(m.steelDark, 0.26, 0.26, 0.26, x + ox * c + oz * s, yBase + 2.55, wz - ox * s + oz * c, yaw);
  }
}

function addModular(
  b: Batcher,
  m: MaterialLib,
  z: Zone,
  lx: number,
  lz: number,
  w: number,
  d: number,
  floors: number,
  facade: THREE.Material,
  glows: GlowSpec[],
  opts: { lry?: number; roofVents?: number; canopy?: boolean; lampColor?: 'warm' } = {},
): void {
  const lry = opts.lry ?? 0;
  const h = floors * 3.05 + 0.7;
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry);
  b.box(m.concreteDark, w + 1.0, 0.7, d + 1.0, x, 0.35, wz, yaw);
  b.box(m.concreteDark, w + 1.4, 0.35, d + 2.0, x, 0.15, wz, yaw);
  b.facadeBox(facade, w, floors * 3.05, d, x, 0.7 + (floors * 3.05) / 2, wz, yaw, 12, 12.8);
  // parapet + roof slab + snow
  b.box(m.concreteDark, w + 0.5, 0.45, d + 0.5, x, h + 0.2, wz, yaw);
  b.box(m.snow, w + 0.2, 0.16, d * 0.86, x, h + 0.5, wz, yaw);
  // rooftop equipment
  const spots: Array<[number, number]> = [
    [-w * 0.26, 0],
    [w * 0.22, -d * 0.12],
  ];
  for (let i = 0; i < Math.min(2, Math.max(1, floors - 1)); i++) {
    const [ox, oz] = spots[i];
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const px = x + ox * c + oz * s;
    const pz = wz - ox * s + oz * c;
    b.box(m.steelLight, 2.6, 1.1, 1.7, px, h + 0.85, pz, yaw);
    b.cyl(m.steelDark, 0.55, 0.55, 0.22, px, h + 1.5, pz, 12);
    b.box(m.steelDark, 1.0, 0.8, 1.0, px + 2.2 * c, h + 0.75, pz - 2.2 * s, yaw);
  }
  if (opts.roofVents) {
    for (let i = 0; i < opts.roofVents; i++) {
      const ox = (i - (opts.roofVents - 1) / 2) * 3.4;
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const px = x + ox * c + 1.0 * s;
      const pz = wz - ox * s + 1.0 * c;
      b.cyl(m.steelDark, 0.32, 0.4, 1.3, px, h + 1.0, pz, 10);
      b.cyl(m.steel, 0.5, 0.42, 0.3, px, h + 1.75, pz, 10);
    }
  }
  // entrance canopy on the front (-Z) side
  if (opts.canopy !== false) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const zoff = -d / 2 - 1.25;
    const px = x + zoff * s;
    const pz = wz + zoff * c;
    b.box(m.steelBlue, Math.min(w * 0.45, 6.4), 0.22, 2.7, px, 2.95, pz, yaw);
    b.box(m.steelDark, Math.min(w * 0.45, 6.4) - 0.3, 0.12, 2.5, px, 3.1, pz, yaw);
    for (const off of [-Math.min(w * 0.45, 6.4) / 2 + 0.3, Math.min(w * 0.45, 6.4) / 2 - 0.3]) {
      b.box(m.steelDark, 0.16, 2.7, 0.16, px + off * c, 1.55, pz - off * s, yaw);
    }
    // door glow
    b.box(m.warmWindow, 1.8, 1.9, 0.1, px + 0.2, 1.75, pz - 1.1 * c, yaw);
    b.sphere(m.warmLamp, 0.2, px + 0.2, 2.75, pz - 1.15 * c, 1, 1, 1, 8, 6);
    glows.push({ x: px + 0.2, y: 2.75, z: pz - 1.15 * c, color: 'warm', size: 3.4 });
  }
  // external stair / ladder at one gable
  const c2 = Math.cos(yaw);
  const s2 = Math.sin(yaw);
  const sx = x + (w / 2 + 0.5) * c2 - (d / 2 - 1) * s2;
  const sz = wz - (w / 2 + 0.5) * s2 - (d / 2 - 1) * c2;
  for (let yy = 0.8; yy < h; yy += 1.2) b.box(m.steelLight, 0.12, 0.1, 1.6, sx, yy, sz, yaw);
  b.bar(m.steelLight, sx - 0.7 * c2, 0, sz + 0.7 * s2, sx - 0.7 * c2, h + 0.6, sz + 0.7 * s2, 0.1);
  b.bar(m.steelLight, sx + 0.7 * c2, 0, sz - 0.7 * s2, sx + 0.7 * c2, h + 0.6, sz - 0.7 * s2, 0.1);
}

function addVerticalTank(
  b: Batcher,
  m: MaterialLib,
  z: Zone,
  lx: number,
  lz: number,
  r: number,
  h: number,
  mat: THREE.Material,
  opts: { label?: 'hazard' | 'yellow'; ladder?: boolean } = {},
): void {
  const [x, , wz] = z.point(lx, 0, lz);
  b.cyl(m.concreteDark, r + 0.7, r + 1.0, 0.5, x, 0.25, wz, 24);
  b.cyl(mat, r, r, h, x, 0.5 + h / 2, wz, 24);
  b.sphere(mat, r, x, 0.5 + h, wz, 1, 0.35, 1, 24, 10);
  // bands
  for (const yy of [0.5 + h * 0.18, 0.5 + h * 0.52, 0.5 + h * 0.86]) {
    b.cyl(m.steelDark, r + 0.08, r + 0.08, 0.32, x, yy, wz, 24, 0, 0, 0, true);
  }
  if (opts.label === 'hazard') b.cyl(m.yellow, r + 0.1, r + 0.1, 1.1, x, 0.5 + h * 0.74, wz, 24, 0, 0, 0, true);
  // snow cap
  b.sphere(m.snow, r * 0.78, x, 0.5 + h + r * 0.3, wz, 1, 0.22, 1, 16, 6);
  // ladder + top rail
  if (opts.ladder !== false) {
    const la = z.yaw(0.6);
    for (const off of [-0.3, 0.3]) {
      const px = x + Math.cos(la) * off - Math.sin(la) * 0.0;
      const pz = wz - Math.sin(la) * off;
      b.bar(m.steelLight, x + Math.cos(la) * off + Math.sin(la) * (r + 0.15), 0.8, wz - Math.sin(la) * off + Math.cos(la) * (r + 0.15), x + Math.cos(la) * off + Math.sin(la) * (r + 0.15), 0.5 + h + 0.4, wz - Math.sin(la) * off + Math.cos(la) * (r + 0.15), 0.08);
    }
    for (let yy = 1.2; yy < 0.5 + h; yy += 1.1) {
      b.box(m.steelLight, 0.7, 0.07, 0.08, x + Math.sin(la) * (r + 0.16), yy, wz + Math.cos(la) * (r + 0.16), la);
    }
    b.torus(m.steelLight, r * 0.86, 0.06, x, 0.5 + h + 0.35, wz, Math.PI / 2, 0, 0, TAU, 5, 24);
  }
  // top nozzle
  b.cyl(m.steelDark, 0.35, 0.5, 0.9, x, 0.5 + h + r * 0.42, wz, 12);
  // base pipes
  b.tube(m.steelDark, [new THREE.Vector3(x + r * 0.7, 0.9, wz), new THREE.Vector3(x + r * 0.7, 0.8, wz + r * 0.9), new THREE.Vector3(x + r * 0.9, 0.8, wz + r * 1.6)], 0.2, 12, 6);
}

function addSilo(
  b: Batcher,
  m: MaterialLib,
  z: Zone,
  lx: number,
  lz: number,
  h: number,
  steam: SteamSpec[],
): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const r = 2.7;
  // legs
  for (const [ox, oz] of [
    [-2.2, -2.2],
    [2.2, -2.2],
    [-2.2, 2.2],
    [2.2, 2.2],
  ] as Array<[number, number]>) {
    b.box(m.steelDark, 0.38, 6.0, 0.38, x + ox, 3.0, wz + oz);
    b.bar(m.steelDark, x + ox, 1.2, wz + oz, x - ox, 5.4, wz - oz, 0.16);
  }
  b.cyl(m.steelDark, r * 0.92, r * 1.02, 0.5, x, 6.25, wz, 24);
  // hopper
  b.cyl(m.steel, r * 0.55, r * 0.95, 2.6, x, 5.0, wz, 24);
  // body
  b.cyl(m.white, r, r, h, x, 6.5 + h / 2, wz, 24);
  b.cyl(m.steelLight, r + 0.06, r + 0.06, 0.35, x, 6.5 + h * 0.32, wz, 24, 0, 0, 0, true);
  b.cyl(m.steelLight, r + 0.06, r + 0.06, 0.35, x, 6.5 + h * 0.68, wz, 24, 0, 0, 0, true);
  b.cyl(m.yellow, r + 0.07, r + 0.07, 0.8, x, 6.5 + h * 0.9, wz, 24, 0, 0, 0, true);
  // cone roof + vent
  b.cyl(m.steel, r * 0.2, r, 1.6, x, 6.5 + h + 0.8, wz, 24);
  b.cyl(m.steelDark, 0.32, 0.45, 1.6, x, 6.5 + h + 2.3, wz, 10);
  b.cyl(m.steel, 0.65, 0.45, 0.35, x, 6.5 + h + 3.1, wz, 10);
  // ladder + pipe
  b.bar(m.steelLight, x + r + 0.2, 1.0, wz, x + r + 0.2, 6.5 + h, wz, 0.1);
  b.bar(m.steelDark, x - r - 0.2, 1.2, wz, x - r - 0.2, 6.5 + h * 0.6, wz, 0.24);
  steam.push({ x, y: 6.5 + h + 3.4, z: wz, spread: 0.6, rise: 6.5, rate: 0.35 });
}

function addStack(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, r: number, h: number, steam: SteamSpec[]): void {
  const [x, , wz] = z.point(lx, 0, lz);
  b.cyl(m.concreteDark, r + 0.5, r + 0.7, 1.2, x, 0.6, wz, 18);
  b.cyl(m.steelDark, r * 0.72, r, h, x, 1.2 + h / 2, wz, 18);
  b.cyl(m.steel, r * 0.78 + 0.08, r * 0.78 + 0.08, 0.6, x, 1.2 + h - 0.5, wz, 18);
  b.cyl(m.yellow, r * 0.75 + 0.14, r * 0.77 + 0.14, 1.4, x, 1.2 + h - 2.2, wz, 18, 0, 0, 0, true);
  b.cyl(m.red, r * 0.74 + 0.15, r * 0.745 + 0.15, 1.0, x, 1.2 + h - 4.0, wz, 18, 0, 0, 0, true);
  // brackets and ladder
  for (let i = 0; i < 4; i++) {
    const yy = 3 + i * (h / 5);
    b.cyl(m.steelDark, r + 0.15, r + 0.15, 0.25, x, yy, wz, 18);
  }
  b.bar(m.steelLight, x + r + 0.25, 1.2, wz, x + r * 0.75 + 0.25, 1.2 + h - 1, wz, 0.08);
  steam.push({ x, y: 1.2 + h + 0.3, z: wz, spread: 0.8, rise: 9.5, rate: 0.5 });
}

function addTransformer(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, lry = 0): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry);
  b.box(m.concrete, 5.4, 0.5, 3.6, x, 0.25, wz, yaw);
  b.box(m.steelDark, 4.2, 3.2, 2.6, x, 2.1, wz, yaw);
  b.box(m.steelBlue, 4.4, 0.35, 2.8, x, 3.85, wz, yaw);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  for (let i = -3; i <= 3; i++) {
    for (const side of [-1.42, 1.42]) {
      const px = x + i * 0.52 * c + side * s;
      const pz = wz - i * 0.52 * s + side * c;
      b.box(m.steelLight, 0.16, 2.8, 0.34, px, 2.05, pz, yaw);
    }
  }
  // bushings
  for (const ox of [-1.2, 0, 1.2]) {
    const px = x + ox * c;
    const pz = wz - ox * s;
    b.cyl(m.steelLight, 0.12, 0.2, 1.0, px, 4.5, pz, 10);
    for (let k = 0; k < 3; k++) b.torus(m.white, 0.22 - k * 0.03, 0.06, px, 4.2 + k * 0.26, pz, Math.PI / 2, 0, 0, TAU, 5, 14);
  }
  // cone hazard labels on front
  b.box(m.yellow, 1.2, 0.6, 0.06, x + 1.42 * c, 2.6, wz - 1.42 * s, yaw);
  b.box(m.yellow, 1.2, 0.6, 0.06, x - 1.42 * c, 2.6, wz + 1.42 * s, yaw);
  b.box(m.hazard, 4.6, 0.28, 3.0, x, 0.62, wz, yaw);
}

function addLNGSphere(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, r: number): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const cy = r + 2.4;
  for (const [ox, oz] of [
    [-r * 0.55, -r * 0.55],
    [r * 0.55, -r * 0.55],
    [-r * 0.55, r * 0.55],
    [r * 0.55, r * 0.55],
  ] as Array<[number, number]>) {
    b.box(m.steelDark, 0.45, cy, 0.45, x + ox, cy / 2, wz + oz);
  }
  b.cyl(m.concreteDark, r + 1.1, r + 1.3, 0.4, x, 0.2, wz, 28);
  b.sphere(m.white, r, x, cy, wz, 1, 1, 1, 28, 18);
  b.torus(m.steelLight, r * 1.005, 0.12, x, cy, wz, Math.PI / 2, 0, 0, TAU, 6, 40);
  b.torus(m.steelLight, r * 1.005, 0.12, x, cy, wz, 0, 0, 0, TAU, 6, 40);
  // snow cap
  b.sphere(m.snow, r * 0.7, x, cy + r * 0.62, wz, 1.25, 0.3, 1.25, 16, 8);
  // top nozzle + relief pipe
  b.cyl(m.steelDark, 0.38, 0.5, 1.4, x, cy + r + 0.5, wz, 12);
  b.tube(m.steelDark, [new THREE.Vector3(x + r * 0.7, cy + r * 0.7, wz), new THREE.Vector3(x + r * 1.15, cy + r * 0.35, wz + 0.5), new THREE.Vector3(x + r * 1.15, 0.9, wz + 0.5)], 0.22, 14, 6);
  // ladder
  b.bar(m.steelLight, x - r - 0.15, 0.9, wz, x - r - 0.15, cy + r * 0.75, wz, 0.08);
  b.torus(m.steelLight, r * 0.96, 0.07, x, cy + r * 0.6, wz, 0, 0, 0, Math.PI * 0.5, 5, 24);
}

function addChiller(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, lry = 0): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry);
  b.box(m.concrete, 4.6, 0.4, 3.4, x, 0.2, wz, yaw);
  b.box(m.steelBlue, 4.0, 2.4, 2.8, x, 1.6, wz, yaw);
  b.box(m.steelDark, 4.1, 0.25, 2.9, x, 2.85, wz, yaw);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  for (const ox of [-1.0, 1.0]) {
    const px = x + ox * c;
    const pz = wz - ox * s;
    b.torus(m.steelDark, 0.85, 0.14, px, 2.98, pz, Math.PI / 2, 0, 0, TAU, 6, 20);
    b.cyl(m.steelDark, 0.24, 0.24, 0.4, px, 3.05, pz, 10);
    b.cyl(m.steelLight, 0.8, 0.8, 0.06, px, 2.99, pz, 16);
  }
  for (const ox of [-1.2, 1.2]) {
    const px = x + ox * c + 1.45 * s;
    const pz = wz - ox * s + 1.45 * c;
    b.box(m.steelDark, 1.5, 1.6, 0.12, px, 1.5, pz, yaw);
  }
  b.box(m.snow, 3.6, 0.12, 2.4, x, 3.08, wz, yaw);
}

function addAggregatePile(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, r: number, h: number, mat: THREE.Material): void {
  const [x, , wz] = z.point(lx, 0, lz);
  b.cone(mat, r, h, x, h / 2 + 0.05, wz, 18);
  b.cyl(mat, r * 0.22, r * 0.28, 0.4, x, h, wz, 14);
  // snow cap
  b.cone(m.snow, r * 0.4, h * 0.34, x, h * 0.86, wz, 14);
  b.sphere(m.snow, r * 0.24, x, h * 1.02, wz, 1, 0.3, 1, 14, 6);
  // little spill piles
  for (const [ox, oz, rr] of [
    [r * 0.8, r * 0.4, r * 0.25],
    [-r * 0.7, r * 0.55, r * 0.2],
  ] as Array<[number, number, number]>) {
    b.cone(mat, rr, rr * 0.8, x + ox, rr * 0.4, wz + oz, 10);
  }
}

function addExcavator(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, lry = 0): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry);
  b.box(m.rubber, 3.0, 0.9, 4.6, x, 0.75, wz, yaw);
  b.box(m.steelDark, 3.2, 0.35, 4.9, x, 1.3, wz, yaw);
  for (const oz of [-1.4, 0, 1.4]) {
    const px = x + Math.sin(yaw) * oz;
    const pz = wz + Math.cos(yaw) * oz;
    b.cyl(m.steelDark, 0.55, 0.55, 1.75, px, 1.75, pz, 12, 0, 0, Math.PI / 2);
  }
  b.cyl(m.steelDark, 1.35, 1.5, 0.5, x, 2.15, wz, 16);
  b.box(m.orange, 2.6, 1.7, 3.1, x, 3.1, wz, yaw);
  b.box(m.yellow, 2.7, 0.3, 3.2, x, 4.05, wz, yaw);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // cab on the +X side
  b.box(m.white, 1.15, 1.6, 1.9, x + 1.55 * c + 0.2 * s, 3.35, wz - 1.55 * s + 0.2 * c, yaw);
  b.box(m.glass, 0.08, 1.0, 1.4, x + 2.13 * c + 0.2 * s, 3.5, wz - 2.13 * s + 0.2 * c, yaw);
  // boom (toward +Z)
  const bx0 = x + 0.6 * s;
  const bz0 = wz + 0.6 * c;
  const shoulder = new THREE.Vector3(bx0, 3.4, bz0);
  const elbow = new THREE.Vector3(x + 4.2 * s + 0.6 * s, 6.2, wz + 4.2 * c + 0.6 * c);
  const wrist = new THREE.Vector3(x + 7.6 * s + 0.6 * s, 3.4, wz + 7.6 * c + 0.6 * c);
  b.bar(m.orange, shoulder.x, shoulder.y, shoulder.z, elbow.x, elbow.y, elbow.z, 0.65);
  b.bar(m.orange, elbow.x, elbow.y, elbow.z, wrist.x, wrist.y, wrist.z, 0.5);
  b.cyl(m.steelDark, 0.5, 0.5, 0.3, shoulder.x, shoulder.y, shoulder.z, 12, Math.PI / 2, yaw, 0);
  b.cyl(m.steelLight, 0.45, 0.45, 0.85, shoulder.x + 0.7 * s, 4.1, shoulder.z + 0.7 * c, 10, 0, 0, Math.PI / 2);
  // bucket
  b.boxR(m.steelDark, 1.9, 1.4, 1.5, wrist.x + 0.3 * s, wrist.y - 0.9, wrist.z + 0.3 * c, 0.5, yaw, 0);
  b.box(m.hazard, 1.9, 0.3, 1.55, wrist.x + 0.4 * s, wrist.y - 0.25, wrist.z + 0.4 * c, yaw);
  b.sphere(m.amberLamp, 0.2, x, 4.4, wz, 1, 1, 1, 8, 6);
}

function addBulldozer(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, lry = 0): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry);
  b.box(m.rubber, 2.6, 1.0, 4.2, x, 0.8, wz, yaw);
  b.box(m.steelDark, 2.8, 0.35, 4.4, x, 1.4, wz, yaw);
  b.box(m.yellow, 2.5, 1.7, 2.7, x, 2.6, wz - 0.2, yaw);
  b.box(m.glass, 2.0, 0.95, 0.8, x, 2.9, wz - 0.2, yaw);
  b.box(m.steelDark, 2.7, 0.3, 2.9, x, 3.55, wz - 0.2, yaw);
  b.cyl(m.steelDark, 0.2, 0.26, 1.2, x + 0.8, 4.1, wz - 1.0, 8);
  // blade in front (+Z)
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  b.boxR(m.steelDark, 3.6, 1.3, 0.35, x + 2.85 * s, 1.55, wz + 2.85 * c, -0.35, yaw, 0);
  b.box(m.yellow, 3.65, 0.28, 0.4, x + 3.15 * s, 2.1, wz + 3.15 * c, yaw);
  for (const off of [-1.1, 1.1]) b.bar(m.steelDark, x + off * c + 1.8 * s, 1.6, wz - off * s + 1.8 * c, x + off * c + 2.8 * s, 1.7, wz - off * s + 2.8 * c, 0.24);
  b.box(m.snow, 2.4, 0.14, 2.5, x, 3.75, wz - 0.2, yaw);
}

function addBeamRack(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, length: number, mat: THREE.Material, stack = 2, lry = 0): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // A-frame supports
  for (const oz of [-length / 2 + 1.2, 0, length / 2 - 1.2]) {
    for (const side of [-1.1, 1.1]) {
      const px = x + side * c + oz * s;
      const pz = wz - side * s + oz * c;
      b.bar(m.yellow, px, 0.1, pz, px + (side > 0 ? -0.25 : 0.25) * c, 2.1, pz, 0.16);
    }
    b.bar(m.yellow, x - 1.1 * c + oz * s, 1.9, wz + 1.1 * s + oz * c, x + 1.1 * c + oz * s, 1.9, wz - 1.1 * s + oz * c, 0.18);
  }
  for (let k = 0; k < stack; k++) {
    const yy = 1.0 + k * 0.62;
    for (const off of [-0.6, 0, 0.6]) {
      b.box(mat, 0.42, 0.5, length, x + off * c + (k % 2) * 0.15 * s, yy, wz - off * s + (k % 2) * 0.15 * c, yaw);
    }
  }
  if (stack > 0) b.box(m.snow, 1.7, 0.1, length * 0.94, x, 1.0 + stack * 0.62 + 0.15, wz, yaw);
}

function addSlabStack(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, w: number, d: number, count: number, lry = 0): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry);
  for (let i = 0; i < count; i++) {
    b.box(i % 2 === 0 ? m.concrete : m.concreteDark, w, 0.42, d, x + (i % 2) * 0.12, 0.55 + i * 0.46, wz, yaw);
  }
  b.box(m.rust, 0.3, 0.25, d * 0.8, x, 0.86 + count * 0.46, wz, yaw);
  b.box(m.snow, w * 0.92, 0.1, d * 0.9, x, 1.0 + count * 0.46, wz, yaw);
}

function addRingSegments(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, count: number, lry = 0): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry) - Math.PI / 2;
  const span = 1.15;
  const h = 3.0;
  for (let i = 0; i < count; i++) {
    const geo = arcExtrudeGeometry(9.2, 11.8, -span / 2, span, 0, h);
    // arc was built around the origin facing +Z; recentre on its mid-chord
    geo.translate(0, 0.1 + i * (h + 0.25), -10.5);
    const mat4 = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0, wz);
    b.add(m.concrete, geo, mat4);
    geo.dispose();
  }
  // lifting lugs
  b.box(m.rust, 1.2, 1.6, 1.8, x - 1.0, 0.9, wz - 0.4, z.yaw(lry));
  b.box(m.steelDark, 0.85, 0.6, 2.2, x + 1.6, 0.4, wz + 0.5, z.yaw(lry));
  b.sphere(m.snow, 1, x, 0.4 + count * (h + 0.25), wz, 4.5, 0.3, 2.6, 12, 6);
}

function addRebarBundle(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, length: number, lry = 0, yBase = 0): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  for (const off of [-0.9, 0.9]) {
    b.box(m.rust, 1.1, 0.28, 0.3, x + off * c, 0.25, wz - off * s, yaw);
  }
  for (let i = 0; i < 6; i++) {
    const row = i < 3 ? 0 : 1;
    const col = i % 3;
    const ox = (col - 1) * 0.28 + (row ? 0.14 : 0);
    for (const yy of [0.55 + row * 0.5, 0.8 + row * 0.5]) {
      b.bar(m.rust, x + ox * c + (yy - 0.55) * s, yBase + yy, wz - ox * s + (yy - 0.55) * c, x + ox * c + (yy - 0.55) * s, yBase + yy, wz - ox * s + (yy - 0.55) * c, 0.1);
    }
  }
  // long rebar rods (use long thin boxes)
  for (let k = 0; k < 7; k++) {
    const ox = ((k % 4) - 1.5) * 0.28;
    const oy = Math.floor(k / 4) * 0.32;
    b.box(m.rust, 0.12, 0.12, length, x + ox * c, 0.95 + oy + yBase, wz - ox * s, yaw + (k % 2 ? 0.02 : -0.02));
  }
  b.box(m.yellow, 0.2, 0.5, 1.2, x, 1.0 + yBase, wz + length * 0.18, yaw);
}

function addPipeStack(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, r: number, length: number, lry = 0): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry);
  // pipes lie along local X
  const rows = [
    [-r, 0.05 + r, 0],
    [0, 0.05 + r, 0],
    [r, 0.05 + r, 0],
    [-r / 2, 0.05 + r + r * 1.7, 0],
    [r / 2, 0.05 + r + r * 1.7, 0],
  ];
  for (let i = 0; i < rows.length; i++) {
    const [ox, oy] = rows[i];
    const mat = i % 3 === 0 ? m.rust : i % 3 === 1 ? m.steelBlue : m.steelDark;
    const geo = new THREE.CylinderGeometry(r, r, length, 18);
    geo.rotateZ(Math.PI / 2);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    b.add(mat, geo, new THREE.Matrix4().makeRotationY(yaw).setPosition(x + ox * c, oy, wz - ox * s));
    geo.dispose();
    // dark inner disc at each open end
    for (const end of [-1, 1]) {
      const ex = x + ox * c + (end * (length / 2 + 0.01)) * c;
      const ez = wz - ox * s - (end * (length / 2 + 0.01)) * s;
      const g2 = new THREE.CircleGeometry(r * 0.85, 18);
      g2.rotateY(end > 0 ? Math.PI / 2 : -Math.PI / 2);
      b.add(m.dark, g2, new THREE.Matrix4().makeRotationY(yaw).setPosition(ex, oy, ez));
      g2.dispose();
    }
  }
  for (const ox of [-length * 0.3, length * 0.3]) {
    b.box(m.rust, 0.35, 0.25, 2.9 * r, x + ox * Math.cos(yaw), 0.2, wz - ox * Math.sin(yaw), yaw);
  }
  b.sphere(m.snow, r * 0.8, x, rows[rows.length - 1][1] + r * 0.9, wz, length / (r * 1.6), 0.22, 1.1, 14, 6);
}

function addCrateStack(b: Batcher, m: MaterialLib, z: Zone, lx: number, lz: number, lry = 0): void {
  const [x, , wz] = z.point(lx, 0, lz);
  const yaw = z.yaw(lry);
  const mats = [m.orange, m.steelBlue, m.yellow, m.steelLight];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const layout: Array<[number, number, number, number, number, number]> = [
    [-1.2, 0.7, 0.6, 0, 1.5, 1.4],
    [0.7, 1.5, 0.8, 0, 1.6, 1.3],
    [-0.4, 2.3, 0.7, 0.5, 1.3, 1.2],
    [1.6, 0.6, 0.7, -0.8, 1.1, 1.1],
  ];
  layout.forEach(([ox, oy, oz, lry2, w, d], i) => {
    b.box(mats[i % mats.length], w, 1.1, d, x + ox * c + oz * s, oy, wz - ox * s + oz * c, yaw + lry2);
  });
  b.box(m.snow, 1.8, 0.1, 1.6, x, 2.98, wz, yaw);
}

function addBarriers(b: Batcher, m: MaterialLib, z: Zone, a: [number, number], c: [number, number], count: number): void {
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const lx = a[0] + (c[0] - a[0]) * t;
    const lz = a[1] + (c[1] - a[1]) * t;
    const [x, , wz] = z.point(lx, 0, lz);
    const yaw = Math.atan2(c[0] - a[0], c[1] - a[1]) + z.ry;
    b.box(m.concrete, 0.7, 1.0, 2.6, x, 0.5, wz, yaw);
    b.box(m.yellow, 0.74, 0.3, 2.2, x, 1.08, wz, yaw);
    b.box(m.hazard, 0.78, 0.14, 0.6, x, 1.26, wz, yaw);
  }
}

function addRuts(b: Batcher, m: MaterialLib, z: Zone, lx: number, width: number, len: number, lzCenter: number, lry = 0): void {
  z.box(b, m.rut, width, 0.02, len, lx, 0.085, lzCenter, lry);
  z.box(b, m.rut, width, 0.02, len, lx + 0.95, 0.085, lzCenter, lry);
}

// ---------- zone content ----------

function buildRoads(b: Batcher, m: MaterialLib, glows: GlowSpec[], beacons: BeaconSpec[]): void {
  // ring road + ruts + dashed centre line + snow berms
  b.ring(m.road, 79, 89, 0, 0.05, 0, 0, TAU, 96);
  b.ring(m.rut, 81.2, 82.05, 0, 0.063, 0, 0, TAU, 96);
  b.ring(m.rut, 85.95, 86.8, 0, 0.063, 0, 0, TAU, 96);
  for (let i = 0; i < 110; i++) {
    const a = (i / 110) * TAU;
    b.box(m.snowShade, 1.7, 0.025, 0.22, Math.sin(a) * 84, 0.07, Math.cos(a) * 84, a);
  }
  b.torus(m.snow, 78.55, 0.45, 0, 0.18, 0, Math.PI / 2, 0, 0, TAU, 6, 96);
  b.torus(m.snow, 89.5, 0.48, 0, 0.2, 0, Math.PI / 2, 0, 0, TAU, 6, 96);

  // guide markers along the ring
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU;
    if (i % 9 === 0) continue; // leave the four diagonal spokes open
    for (const [r, color] of [
      [78.7, 'blue'],
      [89.3, 'blue'],
    ] as Array<[number, string]>) {
      const x = Math.sin(a) * r;
      const zz = Math.cos(a) * r;
      b.box(m.steelDark, 0.22, 0.9, 0.22, x, 0.45, zz, a);
      b.sphere(color === 'blue' ? m.blueLamp : m.warmLamp, 0.13, x, 0.95, zz, 1, 1, 1, 8, 6);
      glows.push({ x, y: 0.95, z: zz, color: 'blue', size: 1.8 });
    }
  }

  // ring street lamps
  for (let i = 0; i < 12; i++) {
    const a = DEG(22.5 + i * 30);
    const r = 91.8;
    const x = Math.sin(a) * r;
    const zz = Math.cos(a) * r;
    const yaw = a + Math.PI;
    b.box(m.concreteDark, 0.75, 0.38, 0.75, x, 0.2, zz, yaw);
    b.cyl(m.steelDark, 0.14, 0.24, 8.2, x, 4.1, zz, 8);
    const ax = x + Math.sin(yaw) * 1.4;
    const az = zz + Math.cos(yaw) * 1.4;
    b.bar(m.steelDark, x, 8.05, zz, ax, 8.25, az, 0.14);
    b.box(m.steelDark, 0.95, 0.22, 0.5, ax, 8.2, az, yaw);
    b.sphere(m.warmLamp, 0.24, ax, 8.02, az, 1, 1, 1, 8, 6);
    glows.push({ x: ax, y: 8.02, z: az, color: 'warm', size: 4.6 });
  }

  // SW / NE / NW short spokes
  for (const z of [FRAMES.SW, FRAMES.NE, FRAMES.NW]) {
    z.box(b, m.road, 8.0, 0.06, 10.4, 0, 0.05, -7.5);
    for (const lx of [-1.9, 0.95]) z.box(b, m.rut, 0.82, 0.02, 10.4, lx, 0.086, -7.5);
    for (const lx of [-4.5, 4.5]) z.box(b, m.snow, 0.9, 0.3, 10.4, lx, 0.16, -7.5);
    for (let k = 0; k < 3; k++) z.box(b, m.snowShade, 1.7, 0.025, 0.22, 0, 0.09, -11.3 + k * 3.2);
  }

  // SE main road up to the scaled gate
  const se = FRAMES.SE;
  se.box(b, m.road, 10.0, 0.06, 38.5, 0, 0.05, 3.2);
  for (const lx of [-3.5, -2.0, 2.0, 3.5]) se.box(b, m.rut, 0.85, 0.02, 38.5, lx, 0.086, 3.2);
  for (const lx of [-5.5, 5.5]) se.box(b, m.snow, 1.0, 0.34, 38.5, lx, 0.18, 3.2);
  for (let k = 0; k < 11; k++) se.box(b, m.snowShade, 1.8, 0.025, 0.22, 0, 0.09, -13.8 + k * 3.4);
  // edge marker posts
  for (let k = 0; k < 6; k++) {
    for (const lx of [-5.0, 5.0]) {
      const [x, y, zz] = se.point(lx, 0, -13.4 + k * 6.5);
      b.box(m.steelDark, 0.22, 0.9, 0.22, x, 0.45, zz, se.yaw(0));
      b.sphere(k % 2 === 0 ? m.blueLamp : m.amberLamp, 0.13, x, 0.97, zz, 1, 1, 1, 8, 6);
      glows.push({ x, y: 0.97, z: zz, color: k % 2 === 0 ? 'blue' : 'amber', size: 1.7 });
      if (k % 3 === 1) beacons.push({ x, y: 0.97, z: zz, group: 'amber' });
    }
  }
}

function buildSW(b: Batcher, m: MaterialLib, scene: THREE.Scene, glows: GlowSpec[], beacons: BeaconSpec[], steam: SteamSpec[], sparks: SparkSpec[]): void {
  const z = FRAMES.SW;
  // aprons
  z.box(b, m.concreteWet, 25, 0.1, 32, -16, 0.06, 15);
  z.box(b, m.concreteWet, 22, 0.1, 30, 15.5, 0.06, 11);
  // buildings
  addModular(b, m, z, -16, 6, 20, 8, 2, m.facadeA, glows, { canopy: true });
  addModular(b, m, z, -17, 19, 20, 8, 3, m.facadeB, glows, { canopy: true, roofVents: 2 });
  addModular(b, m, z, -14, 30.5, 14, 7, 1, m.facadeC, glows, { canopy: true });
  // kiosk
  addContainer(b, m, z, -6.4, -4.2, 0.1, m.steelBlue);
  z.box(b, m.warmWindow, 1.5, 0.9, 0.08, -6.4 + 0.78, 1.8, -4.2 - 0.3, 0.6);
  addLightPole(b, m, z, -7.2, -6.2, glows, 0, 5.5);
  // substation yard (right side)
  z.box(b, m.concreteWet, 19, 0.12, 12, 15, 0.07, 6.5);
  addTransformer(b, m, z, 10.5, 4.2, 0);
  addTransformer(b, m, z, 18.5, 4.2, 0);
  // busbar gantry over transformers
  for (const lx of [7.0, 22.0]) {
    for (const lz of [1.6, 8.4]) {
      const [x, , wz] = z.point(lx, 0, lz);
      b.box(m.steelLight, 0.35, 6.6, 0.35, x, 3.3, wz);
      b.box(m.concrete, 0.9, 0.4, 0.9, x, 0.2, wz);
      for (let k = 0; k < 3; k++) b.cyl(m.white, 0.1, 0.16, 0.7, x, 6.75 + k * 0.0, wz, 8);
    }
  }
  for (const lz of [1.6, 8.4]) {
    const [x, , wz] = z.point(14.5, 0, lz);
    b.box(m.steelLight, 15.4, 0.3, 0.3, x, 6.6, wz, z.yaw(0) + Math.PI / 2);
    for (let k = 0; k < 5; k++) {
      const [ix, , iz] = z.point(8 + k * 3.2, 0, lz);
      b.cyl(m.white, 0.08, 0.14, 0.8, ix, 6.2, iz, 8);
    }
  }
  addFence(b, m, z, 5.5, 0.4, 23.5, 0.4);
  addFence(b, m, z, 23.5, 0.4, 23.5, 12.2);
  addFence(b, m, z, 5.5, 12.2, 12.0, 12.2);
  addFence(b, m, z, 19.0, 12.2, 23.5, 12.2);
  // battery containers
  addContainer(b, m, z, 9.5, 15.2, 0.1, m.steelLight);
  addContainer(b, m, z, 9.5, 18.3, 0.1, m.white);
  addContainer(b, m, z, 9.5, 16.75, 2.9, m.steelLight);
  // chillers
  addChiller(b, m, z, 18.0, 15.0);
  addChiller(b, m, z, 22.4, 15.0, 0);
  // exhaust stacks
  addStack(b, m, z, 19.5, 21.2, 1.2, 15.5, steam);
  addStack(b, m, z, 24.6, 19.0, 1.0, 12.0, steam);
  // LNG spheres
  addLNGSphere(b, m, z, 7.5, 24.5, 3.0);
  addLNGSphere(b, m, z, 14.6, 25.0, 3.0);
  // pipe rack linking LNG, stacks, chillers
  const rackA = z.point(12.0, 2.0, 21.5);
  const rackB = z.point(23.3, 2.0, 16.2);
  for (const [a, c] of [
    [rackA, z.point(12.0, 2.0, 16.3)],
    [z.point(12.0, 2.0, 16.3), rackB],
  ] as Array<[[number, number, number], [number, number, number]]>) {
    b.tube(m.steelDark, [new THREE.Vector3(...a), new THREE.Vector3((a[0] + c[0]) / 2, 2.3, (a[2] + c[2]) / 2), new THREE.Vector3(...c)], 0.24, 12, 6);
    b.box(m.steelLight, 0.16, 2.2, 0.16, (a[0] + c[0]) / 2, 1.1, (a[2] + c[2]) / 2);
  }
  // fences & gate
  addFence(b, m, z, -27, -7.2, -5.2, -7.2);
  addFence(b, m, z, 5.2, -7.2, 27, -7.2);
  addFence(b, m, z, -27, -7.2, -27, 16);
  addFence(b, m, z, 27, -7.2, 27, 10);
  for (const lx of [-5.1, 5.1]) {
    z.box(b, m.concrete, 0.7, 4.4, 0.7, lx, 2.2, -7.2);
    z.box(b, m.hazard, 0.8, 0.5, 0.8, lx, 4.5, -7.2);
    const [x, y, wz] = z.point(lx, 4.9, -7.2);
    b.sphere(m.amberLamp, 0.2, x, y, wz, 1, 1, 1, 8, 6);
    glows.push({ x, y, z: wz, color: 'amber', size: 2.6 });
    beacons.push({ x, y, z: wz, group: 'amber' });
  }
  // lamps
  addLightPole(b, m, z, -5.8, 0, glows, Math.PI / 2);
  addLightPole(b, m, z, 5.8, 2, glows, -Math.PI / 2);
  addLightPole(b, m, z, 5.8, 12, glows, -Math.PI / 2);
  addLightPole(b, m, z, -5.8, 12, glows, Math.PI / 2);
  addLightPole(b, m, z, -5.8, 25.5, glows, Math.PI / 2);
  addLightPole(b, m, z, 22.5, 25.5, glows, -Math.PI / 2);
  addBarriers(b, m, z, [-4.4, -2], [-4.4, 8], 3);
  addBarriers(b, m, z, [4.4, 20], [4.4, 30], 3);

  // parked pickup near offices
  const pickup = createVehicle(m, 'pickup');
  z.group(pickup.group, 3.4, 0.05, 4.5, 0.1);
  scene.add(pickup.group);
  sparks.push({ x: z.point(19.5, 12, 21.2)[0], y: 14, z: z.point(19.5, 12, 21.2)[2], period: 17, phase: 4, burst: 6 });
}

function buildSE(b: Batcher, m: MaterialLib, scene: THREE.Scene, glows: GlowSpec[], beacons: BeaconSpec[], steam: SteamSpec[]): void {
  const z = FRAMES.SE;
  // gate gantry across the main road at local z=44
  const gz = 51;
  for (const lx of [-6.0, 6.0]) {
    z.box(b, m.steelLight, 0.9, 8.4, 0.9, lx, 4.2, gz);
    z.box(b, m.concrete, 1.8, 0.6, 1.8, lx, 0.3, gz);
    z.box(b, m.hazard, 0.95, 1.4, 0.95, lx, 1.2, gz);
  }
  z.box(b, m.steelBlue, 13.2, 1.1, 1.0, 0, 8.4, gz);
  z.box(b, m.hazard, 12.4, 0.55, 1.05, 0, 8.4, gz);
  z.box(b, m.steelDark, 13.4, 0.25, 1.25, 0, 9.05, gz);
  {
    const [x, y, wz] = z.point(0, 7.75, gz);
    b.sphere(m.warmLamp, 0.32, x, y, wz, 1, 1, 1, 10, 7);
    glows.push({ x, y, z: wz, color: 'warm', size: 5.5 });
    z.box(b, m.warmLamp, 4.5, 0.25, 0.4, 0, 7.75, gz);
  }
  for (const lx of [-5.4, 5.4]) {
    const [x, y, wz] = z.point(lx, 9.45, gz);
    b.cyl(m.steelDark, 0.1, 0.14, 0.7, x, 9.35, wz, 8);
    b.sphere(m.amberLamp, 0.22, x, y, wz, 1, 1, 1, 8, 6);
    glows.push({ x, y, z: wz, color: 'amber', size: 3.2 });
    beacons.push({ x, y, z: wz, group: 'amber' });
  }
  // guard kiosk
  addContainer(b, m, z, 8.6, 47.0, 0.1, m.steelBlue, 0, true);
  z.box(b, m.warmWindow, 1.6, 0.9, 0.1, 8.6, 1.9, 47.0 - 1.27, 0);
  addLightPole(b, m, z, 5.9, 44.5, glows, -Math.PI / 2, 6.0);
  // left side: container yard
  addContainer(b, m, z, -12, 2.5, 0.1, m.orange);
  addContainer(b, m, z, -12, 2.5, 2.85, m.steelBlue);
  addContainer(b, m, z, -19.2, 2.5, 0.1, m.steelBlue);
  addContainer(b, m, z, -12.2, 6.0, 0.1, m.yellow);
  addContainer(b, m, z, -19.4, 6.0, 0.1, m.white);
  addContainer(b, m, z, -19.4, 6.0, 2.85, m.red);
  addContainer(b, m, z, -10.8, 30.8, 0.1, m.steelBlue, Math.PI / 2);
  // parked trucks
  const flatbed = createVehicle(m, 'flatbed', { cargo: 'ring' });
  z.group(flatbed.group, -17.0, 0.06, 16.5, 0);
  scene.add(flatbed.group);
  const mixer = createVehicle(m, 'mixer');
  z.group(mixer.group, -9.8, 0.06, 22.0, 0.05);
  scene.add(mixer.group);
  const crawler = createVehicle(m, 'crawler');
  z.group(crawler.group, -22.8, 0.06, 14.0, -0.25);
  scene.add(crawler.group);
  const pickup = createVehicle(m, 'pickup');
  z.group(pickup.group, 7.4, 0.06, 31.0, 0);
  scene.add(pickup.group);
  // crates & pallets
  addCrateStack(b, m, z, -24.0, 22.0);
  addCrateStack(b, m, z, -8.6, 36.5, 0.3);
  addSlabStack(b, m, z, -22.5, 27.5, 5, 3, 3);
  // right side: fuel depot
  z.box(b, m.concreteWet, 18, 0.12, 12, 15.4, 0.06, 4.6);
  addVerticalTank(b, m, z, 11.2, 4.4, 2.7, 8.4, m.white, { label: 'hazard', ladder: true });
  addVerticalTank(b, m, z, 18.4, 4.4, 2.7, 8.4, m.white, { label: 'hazard', ladder: true });
  // bund wall
  for (const [w, d, lx, lz] of [
    [17.6, 0.4, 14.8, -1.0],
    [17.6, 0.4, 14.8, 10.2],
    [0.4, 11.6, 6.0, 4.6],
    [0.4, 11.6, 23.6, 4.6],
  ] as Array<[number, number, number, number]>) z.box(b, m.concrete, w, 1.0, d, lx, 0.5, lz);
  // pipes from tanks to canopy
  b.tube(m.steelDark, [new THREE.Vector3(...z.point(14.5, 0.9, 7.4)), new THREE.Vector3(...z.point(14.5, 1.2, 11.0)), new THREE.Vector3(...z.point(14.5, 3.6, 13.8))], 0.22, 16, 6);
  b.tube(m.steelDark, [new THREE.Vector3(...z.point(16.4, 0.9, 7.4)), new THREE.Vector3(...z.point(16.4, 1.2, 11.0)), new THREE.Vector3(...z.point(16.4, 3.6, 13.8))], 0.22, 16, 6);
  // pump canopy
  for (const lx of [11.8, 19.0]) {
    for (const lz of [13.4, 17.2]) z.box(b, m.steelBlue, 0.45, 5.2, 0.45, lx, 2.6, lz);
  }
  z.box(b, m.steelBlue, 9.2, 0.55, 5.6, 15.4, 5.45, 15.3);
  z.box(b, m.snow, 9.0, 0.16, 5.4, 15.4, 5.8, 15.3);
  z.box(b, m.hazard, 9.25, 0.5, 0.16, 15.4, 5.45, 12.48);
  z.box(b, m.hazard, 9.25, 0.5, 0.16, 15.4, 5.45, 18.12);
  for (const lx of [13.6, 17.2]) {
    z.box(b, m.concrete, 1.3, 0.5, 3.0, lx, 0.25, 15.3);
    z.box(b, m.yellow, 0.8, 1.5, 0.9, lx, 1.2, 15.3);
    z.box(b, m.steelDark, 0.5, 0.5, 0.6, lx, 2.15, 15.3);
    const [x, y, wz] = z.point(lx, 5.15, 15.3);
    b.box(m.warmLamp, 1.2, 0.16, 0.35, x, y, wz, z.yaw(0));
    glows.push({ x, y, z: wz, color: 'warm', size: 3.8 });
  }
  // warehouse
  addModular(b, m, z, 16.0, 24.6, 14, 9, 2, m.facadeB, glows, { canopy: true, roofVents: 2 });
  // container office near gate
  addContainer(b, m, z, 9.0, 34.2, 0.1, m.white);
  z.box(b, m.warmWindow, 2.0, 1.0, 0.09, 9.0, 1.95, 34.2 - 1.27, 0);
  addLightPole(b, m, z, -5.9, 2, glows, Math.PI / 2, 7.2);
  addLightPole(b, m, z, 5.9, 12, glows, -Math.PI / 2, 7.2);
  addLightPole(b, m, z, -5.9, 24, glows, Math.PI / 2, 7.2);
  addLightPole(b, m, z, 5.9, 33, glows, -Math.PI / 2, 7.2);
  addLightPole(b, m, z, -5.9, 38, glows, Math.PI / 2, 7.2);
  // fences
  addFence(b, m, z, -25.5, -6.6, -5.3, -6.6);
  addFence(b, m, z, 5.3, -6.6, 25.5, -6.6);
  addFence(b, m, z, -25.5, -6.6, -25.5, 24);
  addFence(b, m, z, 25.5, -6.6, 25.5, -2.0);
  addBarriers(b, m, z, [5.0, 4], [5.0, 34], 6);
  addBarriers(b, m, z, [-5.0, 8], [-5.0, 34], 5);
  void steam;
}

function buildNE(b: Batcher, m: MaterialLib, scene: THREE.Scene, glows: GlowSpec[], beacons: BeaconSpec[], steam: SteamSpec[]): { gantry: GantryRig } {
  const z = FRAMES.NE;
  // yard apron
  z.box(b, m.concreteWet, 46, 0.1, 30, 0, 0.06, 14.5);
  // gantry rails
  for (const lz of [5, 23]) {
    z.box(b, m.concreteDark, 42, 0.45, 1.4, 0, 0.22, lz);
    z.box(b, m.steelLight, 42, 0.2, 0.5, 0, 0.58, lz);
    z.box(b, m.hazard, 1.2, 0.4, 1.6, 20.2, 0.25, lz);
    z.box(b, m.hazard, 1.2, 0.4, 1.6, -20.2, 0.25, lz);
  }
  // gantry crane rig
  const gantry = createGantryCrane(m, { span: 18, railHalf: 18.6, height: 15 });
  z.group(gantry.group, 0, 0.0, 14, 0);
  gantry.group.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  scene.add(gantry.group);

  // precast crown-plate / ring segment stacks under the gantry
  addRingSegments(b, m, z, -12, 10.5, 2, 0.1);
  addRingSegments(b, m, z, -6.5, 17.5, 3, 0.3);
  addRingSegments(b, m, z, 4.5, 9.5, 2, -0.15);
  addRingSegments(b, m, z, -17, 17, 1, 0.5);
  addSlabStack(b, m, z, 8.0, 15.5, 6, 3.2, 4, 0.1);
  addSlabStack(b, m, z, -1.5, 21.5, 5, 2.6, 3, -0.1);
  addBeamRack(b, m, z, -16, 21.5, 11, m.steel, 2, 0.05);
  addCrateStack(b, m, z, 16.5, 9.0, 0.2);
  addCrateStack(b, m, z, -20.0, 8.5, -0.2);

  // batching plant
  addSilo(b, m, z, 6.8, 36.0, 12.5, steam);
  addSilo(b, m, z, 12.8, 37.0, 12.5, steam);
  addSilo(b, m, z, 18.2, 33.6, 10.0, steam);
  // batching tower
  {
    const [x, , wz] = z.point(12.4, 0, 27.4);
    z.box(b, m.concreteDark, 9.6, 0.6, 9.6, 12.4, 0.3, 27.4);
    for (const [ox, oz] of [
      [-4.2, -4.2],
      [4.2, -4.2],
      [-4.2, 4.2],
      [4.2, 4.2],
    ] as Array<[number, number]>) z.box(b, m.steelLight, 0.55, 15.5, 0.55, 12.4 + ox, 8.0, 27.4 + oz);
    z.box(b, m.steelBlue, 8.8, 4.2, 8.8, 12.4, 6.4, 27.4);
    z.box(b, m.steelBlue, 8.8, 3.8, 8.8, 12.4, 13.4, 27.4);
    z.box(b, m.steelDark, 9.2, 1.2, 9.2, 12.4, 9.3, 27.4);
    z.box(b, m.yellow, 9.0, 0.5, 9.0, 12.4, 15.5, 27.4);
    for (const [oy, lx] of [
      [2.0, -4.5],
      [8.2, 4.5],
      [12.0, -4.5],
    ] as Array<[number, number]>) {
      z.box(b, m.steelDark, 0.2, 0.12, 2.4, 12.4 + lx, 6.2 + oy, 27.4 - 4.3, 0);
      z.box(b, m.warmLamp, 0.2, 0.15, 0.3, 12.4 + lx, 5.9 + oy, 27.4 - 4.5, 0);
    }
    // roof hopper + filter stack
    z.box(b, m.steelDark, 6.2, 2.4, 6.2, 12.4, 16.6, 27.4);
    z.boxR(b, m.steel, 3.6, 1.8, 3.6, 12.4, 18.4, 27.4, 0.35, 0.4, 0);
    z.cyl(b, m.steelDark, 0.5, 0.7, 4.6, 12.4, 19.2, 27.4, 14);
    z.cyl(b, m.steel, 0.8, 0.7, 0.4, 12.4, 21.6, 27.4, 14);
    const [sx, , sz] = z.point(12.4, 0, 27.4);
    steam.push({ x: sx, y: 21.9, z: sz, spread: 0.8, rise: 8.5, rate: 0.55 });
    // conveyor to aggregate pile
    const a = z.point(12.4, 13.0, 22.8);
    const c = z.point(2.0, 4.0, 34.0);
    b.slab(m.steelBlue, a[0], a[1], a[2], c[0], c[1], c[2], 2.0, 0.42);
    for (const side of [-1, 1]) {
      const off = 1.1;
      const aSide = z.point(12.4 + off, 13.6, 22.8);
      const cSide = z.point(2.0 + off, 4.6, 34.0);
      b.bar(m.steelLight, aSide[0], aSide[1], aSide[2], cSide[0], cSide[1], cSide[2], 0.14);
    }
    // stairs / ladder
    for (let yy = 0.8; yy < 15.5; yy += 1.1) z.box(b, m.steelLight, 0.14, 0.1, 1.8, 17.30, yy, 25.5, 0);
    void x;
    void wz;
  }
  // aggregate piles + loader
  addAggregatePile(b, m, z, 1.2, 35.0, 4.4, 4.2, m.gravel);
  addAggregatePile(b, m, z, 9.0, 41.5, 2.6, 2.4, m.soilDark);
  // parked mixer under the batching tower
  const mixer = createVehicle(m, 'mixer');
  z.group(mixer.group, 12.4, 0.06, 21.4, Math.PI);
  scene.add(mixer.group);
  // kiosk, containers, fences, lamps
  addContainer(b, m, z, -14, 1.4, 0.1, m.orange);
  addContainer(b, m, z, -20.3, 1.4, 0.1, m.steelBlue);
  addContainer(b, m, z, -20.3, 1.4, 2.85, m.white);
  addContainer(b, m, z, -9.0, 4.2, 0.1, m.yellow, 0.3);
  addContainer(b, m, z, 7.0, -4.0, 0.1, m.steelBlue);
  z.box(b, m.warmWindow, 1.4, 0.85, 0.08, 7.0, 1.85, -5.2, 0);
  addLightPole(b, m, z, -5.8, 0, glows, Math.PI / 2);
  addLightPole(b, m, z, 5.8, 8, glows, -Math.PI / 2);
  addLightPole(b, m, z, 5.8, 22, glows, -Math.PI / 2);
  addLightPole(b, m, z, 4.4, 41, glows, -Math.PI / 2, 7.2);
  addFence(b, m, z, -25.5, -6.4, -5.4, -6.4);
  addFence(b, m, z, 5.4, -6.4, 24.0, -6.4);
  addFence(b, m, z, -25.5, -6.4, -25.5, 4.0);
  addFence(b, m, z, 24.0, -6.4, 24.0, 1.0);
  addBarriers(b, m, z, [5.2, 0], [5.2, 6], 2);
  // beacons on silo tops
  for (const [lx, lz, y] of [
    [6.8, 36, 22.9],
    [12.8, 37, 22.9],
    [18.2, 33.6, 20.2],
  ] as Array<[number, number, number]>) {
    const [x, , wz] = z.point(lx, 0, lz);
    b.sphere(m.redLamp, 0.25, x, y + 0.3, wz, 1, 1, 1, 8, 6);
    beacons.push({ x, y: y + 0.3, z: wz, group: 'aviation' });
  }
  return { gantry };
}

function buildNW(
  b: Batcher,
  m: MaterialLib,
  scene: THREE.Scene,
  glows: GlowSpec[],
  beacons: BeaconSpec[],
  steam: SteamSpec[],
  sparks: SparkSpec[],
): { crawler: CrawlerRig } {
  const z = FRAMES.NW;
  // apron patches
  z.box(b, m.concreteWet, 40, 0.1, 26, 0, 0.06, 12);
  // crawler crane
  const crawler = createCrawlerCrane(m, { boomLength: 40 });
  z.group(crawler.group, -13.0, 0.06, 9.0, Math.PI);
  crawler.group.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  crawler.boom.rotation.x = 0.62;
  scene.add(crawler.group);
  // boom pendant cables (drawn dynamically? static approximation from crane body to boom top handled by system)
  // aggregate piles
  addAggregatePile(b, m, z, -20.0, 22.0, 7.2, 5.6, m.soilDark);
  addAggregatePile(b, m, z, -9.2, 30.0, 6.0, 4.8, m.gravel);
  addAggregatePile(b, m, z, 1.2, 34.5, 5.0, 4.0, m.weatheredRock);
  // excavators & dozer
  addExcavator(b, m, z, -11.5, 22.5, 1.05);
  addExcavator(b, m, z, 5.8, 31.5, -0.55);
  addBulldozer(b, m, z, -0.8, 25.0, -0.35);
  // steel racks / beams
  addBeamRack(b, m, z, 13.5, 4.5, 12, m.steelDark, 3, 0);
  addBeamRack(b, m, z, 13.5, 12.5, 12, m.rust, 2, 0);
  addBeamRack(b, m, z, -21.0, 9.0, 10, m.steel, 2, 0.05);
  // pipe stack
  addPipeStack(b, m, z, -21.5, 3.2, 1.25, 9.5, 0);
  addPipeStack(b, m, z, -13.0, 2.2, 0.9, 8.0, 0.04);
  // rebar bundles & processing shed
  addRebarBundle(b, m, z, 20.0, 19.5, 9, 0);
  addRebarBundle(b, m, z, 21.2, 23.5, 8, 0.03);
  addRebarBundle(b, m, z, 8.0, 23.5, 9, 0.02);
  {
    // open-front rebar shed at local (8, 24)
    const [x, , wz] = z.point(10.2, 0, 26.6);
    const yaw = z.yaw(0);
    for (const [ox, oz] of [
      [-6, -2.6],
      [6, -2.6],
      [-6, 2.6],
      [6, 2.6],
    ] as Array<[number, number]>) {
      z.box(b, m.steelLight, 0.32, 5.4, 0.32, 10.2 + ox, 2.7, 26.6 + oz);
    }
    b.boxR(m.steelBlue, 13.2, 0.3, 6.4, x, 5.65, wz, 0, yaw, 0.1);
    z.box(b, m.snow, 13.0, 0.14, 6.0, x, 6.02, wz, yaw);
    z.box(b, m.hazard, 12.4, 0.5, 0.12, x, 5.35, wz + 3.1 * Math.cos(yaw), yaw);
    // cutting machine + rebar inside
    z.box(b, m.orange, 2.2, 1.6, 1.6, 12.0, 0.9, 26.8);
    z.box(b, m.steelDark, 0.5, 0.9, 0.5, 12.0, 2.1, 26.8);
    for (let k = 0; k < 5; k++) z.box(b, m.rust, 8.4, 0.09, 0.09, 7.0, 0.55 + (k % 2) * 0.13, 25.2 + k * 0.34, 0.02);
    const [lx, y, lz] = z.point(9.0, 5.0, 28.6);
    b.sphere(m.warmLamp, 0.22, lx, y, lz, 1, 1, 1, 8, 6);
    glows.push({ x: lx, y, z: lz, color: 'warm', size: 3.0 });
  }
  // containers and crates
  addContainer(b, m, z, -21.5, 14.0, 0.1, m.orange, 0);
  addContainer(b, m, z, -21.5, 14.0, 2.85, m.steelBlue, 0.03);
  addContainer(b, m, z, -8.5, 5.0, 0.1, m.steelBlue, 0.2);
  addCrateStack(b, m, z, -3.0, 3.0, 0.1);
  addCrateStack(b, m, z, 17.0, 29.0, -0.2);
  addSlabStack(b, m, z, -18.5, 30.0, 5, 3, 3, 0.15);
  // parked support truck & crawler
  const supply = createVehicle(m, 'supply');
  z.group(supply.group, 4.4, 0.06, 20.0, 1.2);
  scene.add(supply.group);
  const crawlerV = createVehicle(m, 'crawler');
  z.group(crawlerV.group, -3.2, 0.06, 12.0, -0.6);
  scene.add(crawlerV.group);
  // lamps, fences, barriers
  addLightPole(b, m, z, 5.8, 0.5, glows, -Math.PI / 2, 7.2);
  addLightPole(b, m, z, -5.8, 9.5, glows, Math.PI / 2);
  addLightPole(b, m, z, 5.8, 17.5, glows, -Math.PI / 2);
  addLightPole(b, m, z, -5.8, 28.5, glows, Math.PI / 2);
  addFence(b, m, z, -25.5, -6.4, -5.4, -6.4);
  addFence(b, m, z, 5.4, -6.4, 22.0, -6.4);
  addFence(b, m, z, -25.5, -6.4, -25.5, 0.5);
  addBarriers(b, m, z, [5.0, 4], [5.0, 16], 3);
  // aviation beacon on crawler boom top (approx; also dynamic light added by system)
  const [bx, , bz] = z.point(-13, 0, 9);
  beacons.push({ x: bx, y: 36, z: bz, group: 'aviation' });
  // fixed sparks: a welder working on the rebar shed steel frame
  const [sx, , sz] = z.point(5.6, 0, 26.6);
  sparks.push({ x: sx, y: 5.2, z: sz, period: 11, phase: 2, burst: 16 });
  void steam;
  return { crawler };
}

/** Builds all static world content and the movable yard rigs. */
function transformNewSpecs(
  glows: GlowSpec[],
  beacons: BeaconSpec[],
  steam: SteamSpec[],
  sparks: SparkSpec[],
  start: { g: number; b: number; s: number; k: number },
  cx: number,
  cz: number,
): void {
  const s = ZONE_SCALE;
  const mapXZ = (it: { x: number; y: number; z: number }) => {
    it.x = cx + (it.x - cx) * s;
    it.z = cz + (it.z - cz) * s;
    it.y *= s;
  };
  for (let i = start.g; i < glows.length; i++) {
    const it = glows[i];
    mapXZ(it);
    it.size *= s;
  }
  for (let i = start.b; i < beacons.length; i++) mapXZ(beacons[i]);
  for (let i = start.s; i < steam.length; i++) {
    const it = steam[i];
    mapXZ(it);
    it.spread *= s;
    it.rise *= s;
  }
  for (let i = start.k; i < sparks.length; i++) mapXZ(sparks[i]);
}

function scaleRigIntoGroup(obj: THREE.Object3D, cx: number, cz: number): void {
  const s = ZONE_SCALE;
  obj.position.set(cx + (obj.position.x - cx) * s, obj.position.y * s, cz + (obj.position.z - cz) * s);
  obj.scale.multiplyScalar(s);
}

export function buildSite(b: Batcher, m: MaterialLib, scene: THREE.Scene): SiteHandles {
  const glows: GlowSpec[] = [];
  const beacons: BeaconSpec[] = [];
  const steam: SteamSpec[] = [];
  const sparks: SparkSpec[] = [];
  const warmLights: SiteHandles['warmLights'] = [];

  // Roads stay at their world layout; each support zone is built into its own
  // batcher and uniformly shrunk about its centre to the 1:200 model scale.
  buildRoads(b, m, glows, beacons);

  const runZone = <T>(center: Zone, build: (zb: Batcher) => T): T => {
    const zb = new Batcher();
    const start = { g: glows.length, b: beacons.length, s: steam.length, k: sparks.length };
    const sceneBefore = scene.children.length;
    const res = build(zb);
    const sceneAfter = scene.children.length;
    const group = new THREE.Group();
    zb.finalize(group);
    group.scale.setScalar(ZONE_SCALE);
    group.position.set(center.ox * (1 - ZONE_SCALE), 0, center.oz * (1 - ZONE_SCALE));
    for (let i = sceneBefore; i < sceneAfter; i++) scaleRigIntoGroup(scene.children[i], center.ox, center.oz);
    scene.add(group);
    transformNewSpecs(glows, beacons, steam, sparks, start, center.ox, center.oz);
    return res;
  };

  runZone(FRAMES.SW, (zb) => buildSW(zb, m, scene, glows, beacons, steam, sparks));
  runZone(FRAMES.SE, (zb) => buildSE(zb, m, scene, glows, beacons, steam));
  const { gantry } = runZone(FRAMES.NE, (zb) => buildNE(zb, m, scene, glows, beacons, steam));
  const { crawler } = runZone(FRAMES.NW, (zb) => buildNW(zb, m, scene, glows, beacons, steam, sparks));

  // yard robots: one on the NE precast yard, one in the SW energy yard
  const robots: RobotArmRig[] = [];
  for (const [zone, lx, lz, lry] of [
    [FRAMES.NE, -9.5, 11.5, 1.9],
    [FRAMES.SW, 13.0, 12.8, -1.2],
  ] as Array<[Zone, number, number, number]>) {
    const rig = createRobotArm(m);
    const [x, y, z] = zonePoint(zone, lx, 0.12, lz);
    rig.group.position.set(x, y, z);
    rig.group.rotation.y = zone.yaw(lry);
    rig.group.scale.setScalar(ZONE_SCALE);
    scene.add(rig.group);
    robots.push(rig);
  }

  // warm point lights at the scaled zone centres
  for (const [z, lx, lz] of [
    [FRAMES.SW, -8, 6],
    [FRAMES.SE, 4, 30],
    [FRAMES.NE, 2, 10],
    [FRAMES.NW, 4, 10],
  ] as Array<[Zone, number, number]>) {
    const [x, y, zz] = zonePoint(z, lx, 12, lz);
    warmLights.push({ x, y, z: zz, intensity: 34, distance: 20 });
  }

  return { gantry, gantryZone: FRAMES.NE, crawler, crawlerZone: FRAMES.NW, robots, steamVents: steam, glows, beacons, sparks, warmLights };
}
