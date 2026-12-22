import * as THREE from 'three';
import { Batcher } from './Batcher';
import type { MaterialLib } from '../render/materials';
import { arcExtrudeGeometry, type CraneSlot } from './engine';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function localGroup(build: (b: Batcher) => void): THREE.Group {
  const g = new THREE.Group();
  const b = new Batcher();
  build(b);
  b.finalize(g);
  return g;
}

function latticeMast(b: Batcher, mat: THREE.Material, w: number, y0: number, y1: number, bay: number): void {
  const h = w / 2;
  const corners: Array<[number, number]> = [
    [h, h],
    [-h, h],
    [-h, -h],
    [h, -h],
  ];
  for (const [cx, cz] of corners) b.bar(mat, cx, y0, cz, cx, y1, cz, 0.22);
  let level = 0;
  for (let y = y0; y < y1 - 0.01; y += bay) {
    const yn = Math.min(y + bay, y1);
    for (let i = 0; i < 4; i++) {
      const [ax, az] = corners[i];
      const [bx, bz] = corners[(i + 1) % 4];
      b.bar(mat, ax, yn, az, bx, yn, bz, 0.13);
      if (level % 2 === 0) b.bar(mat, ax, y, az, bx, yn, bz, 0.11);
      else b.bar(mat, bx, y, bz, ax, yn, az, 0.11);
    }
    level++;
  }
}

function latticeJib(b: Batcher, mat: THREE.Material, length: number, yBottom: number, yTop: number, halfWidth: number, bay: number): void {
  b.bar(mat, -halfWidth, yBottom, 0.8, -halfWidth, yBottom, length, 0.2);
  b.bar(mat, halfWidth, yBottom, 0.8, halfWidth, yBottom, length, 0.2);
  b.bar(mat, 0, yTop, 0.8, 0, yTop, length, 0.22);
  let level = 0;
  for (let z = 0.8; z < length; z += bay) {
    const zn = Math.min(z + bay, length);
    b.bar(mat, -halfWidth, yBottom, zn, 0, yTop, zn, 0.1);
    b.bar(mat, halfWidth, yBottom, zn, 0, yTop, zn, 0.1);
    b.bar(mat, -halfWidth, yBottom, zn, halfWidth, yBottom, zn, 0.11);
    if (level % 2 === 0) {
      b.bar(mat, -halfWidth, yBottom, z, 0, yTop, zn, 0.1);
      b.bar(mat, halfWidth, yBottom, zn, 0, yTop, z, 0.1);
    } else {
      b.bar(mat, halfWidth, yBottom, z, 0, yTop, zn, 0.1);
      b.bar(mat, -halfWidth, yBottom, zn, 0, yTop, z, 0.1);
    }
    level++;
  }
}

export interface CraneLoad {
  group: THREE.Group;
  /** half extent used for planning the hook height */
  drop: number;
}

/** Cargo hanging from a hook, built relative to the hook origin. */
export function createCraneLoad(m: MaterialLib, kind: CraneSlot['kind']): CraneLoad {
  const g = new THREE.Group();
  if (kind === 'plate') {
    // one crown constraint plate (sector of the crown ring), hanging on a spreader
    const span = Math.PI / 12 - 0.04;
    const height = 6.0;
    const rMid = 26.9;
    const geo = arcExtrudeGeometry(25.3, 28.5, Math.PI - span / 2, span, -height / 2, height);
    geo.translate(0, 0, rMid);
    const mesh = new THREE.Mesh(geo, m.steelBlue);
    mesh.position.y = -height / 2 - 1.4;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    const sb = new Batcher();
    sb.box(m.yellow, 6.4, 0.35, 0.55, 0, -1.05, 0);
    sb.box(m.steelDark, 0.45, 0.55, 0.75, 0, -0.85, 0);
    for (const sx of [-2.7, 2.7]) {
      sb.bar(m.steelDark, sx, -1.2, 0, sx * 0.55, -height - 1.0, -1.0, 0.09);
      sb.bar(m.steelDark, 0, -0.3, 0, sx, -1.05, 0, 0.1);
    }
    for (const k of [0.25, 0.75]) {
      const th = Math.PI - span / 2 + span * k;
      for (const yy of [-height / 2 - 1.4 + 1.5, height / 2 - 1.4 - 1.5]) {
        sb.box(m.steelDark, 0.9, 0.75, 0.75, Math.sin(th) * 28.7, yy, Math.cos(th) * 28.7 + rMid, th);
      }
    }
    sb.finalize(g);
    return { group: g, drop: height + 1.4 };
  }
  if (kind === 'bucket') {
    const b = new Batcher();
    b.cyl(m.steel, 1.15, 0.7, 2.4, 0, -2.6, 0, 18);
    b.cyl(m.steelDark, 1.25, 1.25, 0.25, 0, -1.4, 0, 18);
    b.cyl(m.orange, 0.9, 0.55, 1.0, 0, -4.1, 0, 16);
    b.box(m.yellow, 2.6, 0.25, 0.4, 0, -1.25, 0);
    for (const sx of [-1.2, 1.2]) b.bar(m.steelDark, 0, -0.1, 0, sx, -1.25, 0, 0.08);
    b.bar(m.steelDark, 0, -0.1, 0, 0, -1.35, 0, 0.12);
    b.finalize(g);
    return { group: g, drop: 4.7 };
  }
  const b = new Batcher();
  const beamMat = kind === 'steel' ? m.rust : m.steelDark;
  for (let i = 0; i < 3; i++) b.box(beamMat, 0.5, 0.5, 11, (i - 1) * 0.7, -2.1 - (i % 2) * 0.5, 0);
  b.box(m.yellow, 6.2, 0.22, 0.9, 0, -1.35, 0);
  for (const sx of [-2.5, 2.5]) {
    b.bar(m.steelDark, sx, -1.35, 0, sx * 0.4, -2.05, 0.6, 0.07);
    b.bar(m.steelDark, sx, -1.35, 0, sx * 0.4, -2.05, -0.6, 0.07);
  }
  b.bar(m.steelDark, 0, -0.1, 0, 0, -1.35, 0, 0.12);
  b.finalize(g);
  return { group: g, drop: 2.6 };
}

export interface TowerCraneRig {
  group: THREE.Group;
  slew: THREE.Group;
  trolley: THREE.Group;
  hook: THREE.Group;
  cable: THREE.Mesh;
  jibLength: number;
  height: number;
  kind: CraneSlot['kind'];
  load: CraneLoad;
}

export function createTowerCrane(
  m: MaterialLib,
  opts: { height: number; jib: number; kind: CraneSlot['kind']; color: 'yellow' | 'white' | 'steel'; loadScale?: number },
): TowerCraneRig {
  const { height, jib, kind, color } = opts;
  const group = new THREE.Group();
  const mastMat = color === 'yellow' ? m.yellow : color === 'white' ? m.white : m.steelLight;

  const base = new Batcher();
  base.box(m.concreteDark, 4.9, 0.9, 4.9, 0, 0.45, 0);
  base.box(m.steelDark, 2.8, 1.0, 2.8, 0, 1.35, 0);
  latticeMast(base, mastMat, 1.9, 1.6, height, 4);
  for (let y = 4; y < height - 2; y += 2.4) base.box(m.steelDark, 0.5, 0.12, 0.12, 1.08, y, 0.35);
  base.finalize(group);

  const slew = new THREE.Group();
  slew.position.y = height;
  const ub = new Batcher();
  ub.cyl(m.steelDark, 1.45, 1.45, 1.1, 0, 0.0, 0, 20);
  ub.cyl(m.yellow, 1.6, 1.6, 0.25, 0, 0.6, 0, 20);
  ub.box(m.white, 2.2, 2.3, 2.6, 2.15, 1.55, 2.2);
  ub.box(m.glass, 0.08, 1.25, 2.0, 3.28, 1.85, 2.2);
  ub.box(m.glass, 1.5, 1.2, 0.08, 2.15, 1.85, 3.52);
  ub.box(m.steelDark, 2.45, 0.18, 2.85, 2.15, 2.78, 2.2);
  ub.box(m.steelDark, 0.7, 0.65, 0.9, 2.15, 0.5, 1.5);
  latticeJib(ub, mastMat, jib, 0.85, 1.95, 0.78, 3.0);
  ub.box(m.yellow, 1.0, 0.8, 1.6, 0, 0.8, 0.4);
  ub.box(m.steelDark, 0.55, 0.08, jib - 3, 0.55, 1.05, jib / 2 + 1);
  ub.box(m.hazard, 1.7, 0.5, 0.25, 0, 0.9, jib - 0.6);
  const lc = Math.max(11, jib * 0.3);
  for (const sx of [-0.78, 0.78]) {
    ub.bar(mastMat, sx, 0.85, -0.5, sx, 0.85, -lc, 0.2);
    ub.bar(mastMat, sx, 1.7, -0.5, sx, 1.7, -lc, 0.14);
  }
  for (let z = -1; z > -lc; z -= 2.6) {
    ub.bar(mastMat, -0.78, 0.85, z, -0.78, 1.7, z, 0.1);
    ub.bar(mastMat, 0.78, 0.85, z, 0.78, 1.7, z, 0.1);
    ub.bar(mastMat, -0.78, 1.7, z, 0.78, 1.7, z, 0.1);
    if (z - 2.6 > -lc) ub.bar(mastMat, -0.78, 0.85, z, 0.78, 1.7, z - 2.6, 0.09);
  }
  ub.box(m.steelDark, 2.2, 0.14, lc - 1, 0, 1.55, -lc / 2 - 0.3);
  for (let i = 0; i < 3; i++) ub.box(m.concrete, 2.6, 2.5, 1.65, 0, 0.15, -lc + 1.1 + i * 1.72);
  ub.box(m.hazard, 2.7, 0.3, 0.2, 0, 1.45, -lc + 0.25);
  const apex = [0, 5.3, 0.2] as const;
  ub.bar(mastMat, -0.78, 1.95, 0.4, apex[0], apex[1], apex[2], 0.2);
  ub.bar(mastMat, 0.78, 1.95, 0.4, apex[0], apex[1], apex[2], 0.2);
  ub.bar(m.steelDark, apex[0], apex[1], apex[2], 0, 1.95, jib * 0.48, 0.085);
  ub.bar(m.steelDark, apex[0], apex[1], apex[2], 0, 1.95, jib * 0.82, 0.085);
  ub.bar(m.steelDark, apex[0], apex[1], apex[2], 0, 1.7, -lc + 0.7, 0.085);
  ub.sphere(m.redLamp, 0.28, apex[0], apex[1] + 0.15, apex[2], 1, 1, 1, 8, 6);
  for (const z of [6, jib * 0.55]) ub.box(m.warmLamp, 0.5, 0.22, 0.3, 0, 0.6, z);
  ub.finalize(slew);

  const trolley = new THREE.Group();
  trolley.position.set(0, 0.25, 6);
  const tb = new Batcher();
  tb.box(m.steelDark, 1.9, 0.45, 1.5, 0, 0, 0);
  tb.cyl(m.steelLight, 0.28, 0.28, 1.9, 0, 0.18, 0.35, 10, 0, 0, Math.PI / 2);
  tb.cyl(m.steelLight, 0.28, 0.28, 1.9, 0, 0.18, -0.35, 10, 0, 0, Math.PI / 2);
  tb.box(m.yellow, 2.0, 0.18, 0.25, 0, -0.3, 0.65);
  tb.finalize(trolley);

  const cableGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 6);
  cableGeo.translate(0, -0.5, 0);
  const cable = new THREE.Mesh(cableGeo, m.steelDark);
  cable.position.set(0, -0.25, 0);
  cable.castShadow = true;
  trolley.add(cable);

  const hook = new THREE.Group();
  hook.position.set(0, -10, 0);
  const hb = new Batcher();
  hb.box(m.yellow, 1.15, 1.15, 0.8, 0, -0.55, 0);
  hb.cyl(m.steelLight, 0.36, 0.36, 1.25, 0, -0.45, 0, 12, 0, 0, Math.PI / 2);
  hb.box(m.steelDark, 0.8, 0.25, 0.9, 0, -1.25, 0);
  hb.cyl(m.steel, 0.1, 0.16, 1.0, 0, -1.8, 0, 8);
  hb.torus(m.steel, 0.42, 0.1, 0, -2.6, 0, 0, 0, 0, Math.PI * 1.5, 6, 14);
  hb.finalize(hook);
  const load = createCraneLoad(m, kind);
  if (kind === 'plate' && opts.loadScale) load.group.scale.setScalar(opts.loadScale);
  load.group.position.y = -2.9;
  hook.add(load.group);
  trolley.add(hook);

  slew.add(trolley);
  group.add(slew);
  return { group, slew, trolley, hook, cable, jibLength: jib, height, kind, load };
}

export interface GantryRig {
  group: THREE.Group;
  bridge: THREE.Group;
  trolley: THREE.Group;
  hook: THREE.Group;
  cable: THREE.Mesh;
  span: number;
  railHalf: number;
}

/** Rail-mounted gantry crane. Local frame: rails along X at z=±span/2; bridge spans Z. */
export function createGantryCrane(m: MaterialLib, opts: { span: number; railHalf: number; height: number }): GantryRig {
  const { span, railHalf, height } = opts;
  const group = new THREE.Group();
  const bridge = new THREE.Group();
  const b = new Batcher();
  const hz = span / 2;
  for (const sx of [-2.4, 2.4]) {
    for (const sz of [-hz, hz]) {
      b.box(m.yellow, 0.85, height - 1.6, 0.85, sx, 1.5 + (height - 1.6) / 2, sz);
      b.box(m.steelDark, 1.5, 0.85, 3.2, sx, 1.25, sz);
      b.cyl(m.steelDark, 0.45, 0.45, 1.7, sx, 0.85, sz - 1.0, 12, 0, 0, Math.PI / 2);
      b.cyl(m.steelDark, 0.45, 0.45, 1.7, sx, 0.85, sz + 1.0, 12, 0, 0, Math.PI / 2);
      b.box(m.hazard, 1.1, 0.35, 1.1, sx, 2.0, sz);
    }
  }
  for (const sz of [-hz, hz]) {
    b.bar(m.yellow, -2.4, height * 0.55, sz, 2.4, 1.9, sz, 0.25);
    b.bar(m.yellow, 2.4, height * 0.55, sz, -2.4, 1.9, sz, 0.25);
    b.bar(m.yellow, -2.4, 2.1, sz, 2.4, 2.1, sz, 0.38);
    b.bar(m.yellow, -2.4, height - 1.4, sz, 2.4, height - 1.4, sz, 0.45);
  }
  for (const sx of [-1.2, 1.2]) {
    b.box(m.steelBlue, 1.0, 1.5, span + 3.2, sx, height, 0);
    b.box(m.steelDark, 1.15, 0.25, span + 3.4, sx, height + 0.85, 0);
  }
  for (let z = -hz; z <= hz + 0.01; z += span / 5) b.bar(m.steelDark, -1.2, height - 0.6, z, 1.2, height - 0.6, z, 0.28);
  b.box(m.steelDark, 0.75, 0.1, span + 1.5, 2.0, height + 0.9, 0);
  b.box(m.white, 2.0, 2.1, 2.3, 1.9, height - 2.6, hz - 2.2);
  b.box(m.glass, 0.08, 1.0, 1.7, 2.94, height - 2.5, hz - 2.0);
  b.box(m.glass, 1.5, 1.0, 0.08, 1.9, height - 2.5, hz - 1.06);
  b.box(m.cable, 0.16, 0.16, span, -2.45, height - 1.2, 0);
  for (const ez of [-hz - 1.4, hz + 1.4]) {
    b.box(m.hazard, 2.8, 0.8, 0.3, 0, height + 1.2, ez);
    b.sphere(m.amberLamp, 0.25, 0, height + 1.9, ez, 1, 1, 1, 8, 6);
  }
  b.finalize(bridge);

  const trolley = new THREE.Group();
  trolley.position.set(0, height + 1.2, 0);
  const tb = new Batcher();
  tb.box(m.steelDark, 2.6, 0.65, 2.2, 0, 0.1, 0);
  tb.box(m.yellow, 2.8, 0.22, 2.4, 0, 0.5, 0);
  tb.cyl(m.steelLight, 0.35, 0.35, 2.8, 0, -0.35, 0.55, 10, 0, 0, Math.PI / 2);
  tb.cyl(m.steelLight, 0.35, 0.35, 2.8, 0, -0.35, -0.55, 10, 0, 0, Math.PI / 2);
  tb.box(m.warmLamp, 1.6, 0.18, 0.25, 0, 0.75, 1.25);
  tb.finalize(trolley);

  const cableGeo = new THREE.CylinderGeometry(0.06, 0.06, 1, 6);
  cableGeo.translate(0, -0.5, 0);
  const cable = new THREE.Mesh(cableGeo, m.steelDark);
  cable.position.set(0, -0.55, 0.9);
  cable.castShadow = true;
  trolley.add(cable);

  const hook = new THREE.Group();
  hook.position.set(0, -6, 0.9);
  const hb = new Batcher();
  hb.box(m.yellow, 1.2, 1.2, 0.8, 0, -0.6, 0);
  hb.box(m.steelDark, 0.85, 0.25, 0.9, 0, -1.35, 0);
  hb.torus(m.steel, 0.4, 0.1, 0, -2.1, 0, 0, 0, 0, Math.PI * 1.5, 6, 14);
  hb.box(m.steel, 0.5, 1.5, 0.5, 0, -3.4, 0);
  hb.box(m.steel, 4.4, 0.55, 0.55, 0, -4.0, 0);
  hb.box(m.rust, 4.0, 0.45, 0.45, 0.1, -4.55, 0.15);
  for (const sx of [-2.0, 2.0]) hb.bar(m.steelDark, 0, -1.7, 0, sx, -3.75, 0, 0.06);
  hb.finalize(hook);
  trolley.add(hook);
  bridge.add(trolley);
  group.add(bridge);
  return { group, bridge, trolley, hook, cable, span, railHalf };
}

export interface CrawlerRig {
  group: THREE.Group;
  boom: THREE.Group;
  hook: THREE.Group;
  cable: THREE.Mesh;
  boomLength: number;
}

export function createCrawlerCrane(m: MaterialLib, opts: { boomLength: number }): CrawlerRig {
  const { boomLength } = opts;
  const group = new THREE.Group();
  const b = new Batcher();
  for (const sx of [-2.75, 2.75]) {
    b.box(m.rubber, 1.5, 1.5, 8.2, sx, 0.95, 0);
    b.box(m.steelDark, 1.65, 0.35, 7.0, sx, 1.78, 0);
    for (let z = -3.2; z <= 3.2; z += 1.28) {
      b.cyl(m.steelDark, 0.72, 0.72, 1.7, sx, 0.95, z, 14, 0, 0, Math.PI / 2);
      b.cyl(m.steelLight, 0.32, 0.32, 1.74, sx, 0.95, z, 10, 0, 0, Math.PI / 2);
    }
  }
  b.cyl(m.steelDark, 2.6, 2.6, 0.9, 0, 2.35, 0, 20);
  b.box(m.orange, 5.4, 2.2, 6.4, 0, 3.7, -0.4);
  b.box(m.steelDark, 5.6, 0.35, 6.6, 0, 4.95, -0.4);
  b.box(m.white, 2.1, 2.1, 2.2, 2.9, 4.2, 1.6);
  b.box(m.glass, 0.08, 1.15, 1.6, 3.97, 4.35, 1.6);
  b.box(m.glass, 1.7, 1.15, 0.08, 2.9, 4.35, 2.72);
  for (let i = 0; i < 4; i++) b.box(m.concrete, 3.6, 0.62, 1.3, 0, 2.9 + i * 0.7, -4.4);
  b.box(m.hazard, 5.4, 0.45, 0.25, 0, 3.1, -2.8);
  b.cyl(m.steelDark, 0.22, 0.22, 1.8, -1.8, 5.9, -2.6, 10);
  b.sphere(m.amberLamp, 0.22, -1.8, 6.95, -2.6, 1, 1, 1, 8, 6);
  b.box(m.steelDark, 2.4, 1.6, 1.6, 0, 5.4, 1.4);
  b.bar(m.steelDark, -1.3, 5.6, 0.6, 0, 10.2, -0.6, 0.25);
  b.bar(m.steelDark, 1.3, 5.6, 0.6, 0, 10.2, -0.6, 0.25);
  b.box(m.yellow, 0.8, 0.7, 0.8, 0, 10.3, -0.6);
  for (let i = 0; i < 3; i++) b.box(m.steelDark, 2.4, 0.32, 2.4, -3.9, 0.2, 6.2 + i * 2.7);
  b.finalize(group);

  const boom = new THREE.Group();
  boom.position.set(0, 5.9, 1.6);
  const bb = new Batcher();
  latticeMast(bb, m.orange, 1.5, 0, boomLength, 3.2);
  bb.box(m.steel, 0.6, 1.6, 0.6, 0, boomLength + 0.2, 0);
  bb.cyl(m.steelLight, 0.55, 0.55, 0.9, 0, boomLength + 0.6, 0, 14, Math.PI / 2, 0, 0);
  bb.box(m.hazard, 1.75, 0.7, 1.75, 0, 1.2, 0);
  bb.box(m.warmLamp, 0.7, 0.3, 0.4, 0, boomLength - 2.0, 1.0);
  bb.finalize(boom);

  const cableGeo = new THREE.CylinderGeometry(0.06, 0.06, 1, 6);
  cableGeo.translate(0, -0.5, 0);
  const cable = new THREE.Mesh(cableGeo, m.steelDark);
  cable.position.set(0, boomLength + 0.2, 0);
  cable.castShadow = true;
  boom.add(cable);

  const hook = new THREE.Group();
  hook.position.set(0, boomLength - 5, 0);
  const hb = new Batcher();
  hb.box(m.yellow, 1.2, 1.2, 0.9, 0, 0, 0);
  hb.torus(m.steel, 0.42, 0.1, 0, -0.9, 0, 0, 0, 0, Math.PI * 1.5, 6, 14);
  hb.box(m.steelDark, 7.0, 0.7, 0.7, 0, -3.0, 0);
  hb.box(m.steelDark, 0.7, 0.7, 7.0, 0, -3.0, 0);
  hb.box(m.steelBlue, 6.2, 0.6, 2.0, 0, -3.7, 0);
  for (const [sx, sz] of [
    [-3.0, -2.6],
    [3.0, -2.6],
    [-3.0, 2.6],
    [3.0, 2.6],
  ] as Array<[number, number]>) {
    hb.bar(m.steelDark, 0, -1.1, 0, sx * 0.6, -2.6, sz * 0.4, 0.06);
  }
  hb.finalize(hook);
  boom.add(hook);
  group.add(boom);
  return { group, boom, hook, cable, boomLength };
}

export interface RobotArmRig {
  group: THREE.Group;
  turret: THREE.Group;
  shoulder: THREE.Group;
  elbow: THREE.Group;
  tip: THREE.Object3D;
}

/** Small articulated welding arm; its torch tip is an Object3D for spark emitters. */
export function createRobotArm(m: MaterialLib): RobotArmRig {
  const group = new THREE.Group();
  const base = new Batcher();
  base.cyl(m.concreteDark, 2.2, 2.6, 0.5, 0, 0.25, 0, 18);
  base.cyl(m.steelDark, 1.5, 1.8, 1.5, 0, 1.25, 0, 18);
  base.finalize(group);

  const turret = new THREE.Group();
  turret.position.y = 2.0;
  const tb = new Batcher();
  tb.box(m.orange, 2.2, 1.5, 2.4, 0, 0.75, 0);
  tb.box(m.steelDark, 1.6, 0.5, 1.6, 0, 1.6, 0.2);
  tb.box(m.yellow, 2.3, 0.25, 2.5, 0, 1.35, 0);
  tb.box(m.glass, 0.9, 0.45, 0.08, -0.55, 0.9, 1.22);
  tb.finalize(turret);

  const shoulder = new THREE.Group();
  shoulder.position.set(0, 1.7, 0.4);
  const sb = new Batcher();
  sb.cyl(m.steelDark, 0.55, 0.55, 1.6, 0, 0, 0, 14, 0, 0, Math.PI / 2);
  sb.box(m.orange, 0.85, 0.85, 5.2, 0, 0.25, 2.6);
  sb.box(m.steelDark, 1.0, 0.3, 4.6, 0, 0.72, 2.6);
  sb.box(m.hazard, 0.9, 0.4, 0.5, 0, 0.55, 4.9);
  sb.finalize(shoulder);

  const elbow = new THREE.Group();
  elbow.position.set(0, 0.25, 5.2);
  const eb = new Batcher();
  eb.cyl(m.steelDark, 0.5, 0.5, 1.4, 0, 0, 0, 14, 0, 0, Math.PI / 2);
  eb.box(m.orange, 0.65, 0.65, 4.0, 0, -0.05, 2.0);
  eb.box(m.steelLight, 0.35, 0.35, 0.35, 0, -0.05, 4.1);
  eb.finalize(elbow);

  const tip = new THREE.Object3D();
  tip.position.set(0, -0.05, 4.2);
  const torch = new Batcher();
  torch.cyl(m.steelDark, 0.12, 0.2, 1.1, 0, -0.55, 4.25, 8);
  torch.cyl(m.steelLight, 0.24, 0.3, 0.4, 0, -0.15, 4.22, 10);
  const torchMesh = torch.finalize(elbow);
  void torchMesh;

  elbow.add(tip);
  shoulder.add(elbow);
  turret.add(shoulder);
  group.add(turret);
  return { group, turret, shoulder, elbow, tip };
}

export type VehicleKind = 'flatbed' | 'mixer' | 'supply' | 'crawler' | 'pickup';

export interface VehicleRig {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  drum?: THREE.Object3D;
  length: number;
  width: number;
  height: number;
}

function addWheel(parent: THREE.Group, m: MaterialLib, radius: number, width: number, x: number, y: number, z: number): THREE.Mesh {
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 16);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, m.rubber);
  tire.position.set(x, y, z);
  tire.castShadow = true;
  const hubGeo = new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, width + 0.08, 10);
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, m.steelLight);
  tire.add(hub);
  parent.add(tire);
  return tire;
}

/** Vehicles face +Z; `wheels` spin around their local X axis. */
export function createVehicle(m: MaterialLib, kind: VehicleKind, opts?: { cargo?: 'ring' | 'beams' | 'boxes' }): VehicleRig {
  const group = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  const b = new Batcher();
  let length = 10;
  let width = 3;
  let height = 3.8;
  let drum: THREE.Mesh | undefined;

  if (kind === 'flatbed') {
    length = 13.5;
    width = 3.2;
    b.box(m.steelDark, 2.7, 0.45, 12.4, 0, 1.35, 0);
    b.box(m.steelDark, 2.9, 0.3, 2.6, 0, 1.55, 4.6);
    b.box(m.orange, 2.95, 2.35, 2.7, 0, 2.75, 4.55);
    b.box(m.white, 2.99, 0.35, 2.74, 0, 3.7, 4.45);
    b.box(m.glass, 2.55, 1.05, 0.08, 0, 3.0, 5.92);
    b.box(m.glass, 0.08, 0.95, 1.6, 1.49, 3.05, 4.75);
    b.box(m.glass, 0.08, 0.95, 1.6, -1.49, 3.05, 4.75);
    b.box(m.steelDark, 3.05, 0.45, 0.4, 0, 1.65, 6.0);
    b.box(m.steelDark, 0.35, 0.5, 0.35, 1.35, 3.95, 5.2);
    b.box(m.steelDark, 0.35, 0.5, 0.35, -1.35, 3.95, 5.2);
    b.sphere(m.amberLamp, 0.2, 0, 4.2, 4.1, 1, 1, 1, 8, 6);
    b.box(m.steelBlue, 3.05, 0.3, 9.0, 0, 1.85, -1.7);
    b.box(m.hazard, 3.1, 0.5, 0.22, 0, 1.85, -6.22);
    for (const sx of [-1.5, 1.5]) {
      b.box(m.yellow, 0.18, 0.65, 8.6, sx, 2.2, -1.7);
      for (let z = -5.8; z < 2.6; z += 2.1) b.box(m.steelDark, 0.24, 0.95, 0.24, sx, 2.2, z);
    }
    for (const sx of [-1.05, 1.05]) {
      b.box(m.warmLamp, 0.45, 0.28, 0.12, sx, 2.1, 5.94);
      b.box(m.redLamp, 0.35, 0.25, 0.1, sx, 1.8, -6.28);
    }
    const cargo = opts?.cargo ?? 'beams';
    if (cargo === 'ring') {
      const span = Math.PI / 6;
      const geo = arcExtrudeGeometry(6.2, 7.6, Math.PI - span / 2, span, -3.4, 3.4);
      geo.translate(0, 2.3, 6.9);
      const mesh = new THREE.Mesh(geo, m.concrete);
      mesh.position.z = -1.8;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      b.box(m.rust, 2.2, 0.4, 0.5, 0, 2.2, -1.2);
      b.box(m.rust, 2.2, 0.4, 0.5, 0, 2.2, -3.6);
    } else if (cargo === 'boxes') {
      b.box(m.concrete, 2.3, 1.4, 2.6, -0.2, 2.75, -3.9);
      b.box(m.steelBlue, 2.5, 1.0, 3.1, 0, 2.55, 0.0);
      b.box(m.snow, 2.5, 0.18, 3.0, 0, 3.1, 0.0);
      b.box(m.yellow, 1.2, 0.8, 1.6, 0.5, 2.5, -5.2);
    } else {
      for (let i = 0; i < 3; i++) b.box(i === 1 ? m.rust : m.steelDark, 2.4, 0.42, 8.2, 0, 2.25 + i * 0.44, -1.7 + (i % 2) * 0.25);
    }
    for (const z of [-4.6, -2.8, 2.6, 4.85]) {
      wheels.push(addWheel(group, m, 0.72, 0.62, -1.42, 0.72, z));
      wheels.push(addWheel(group, m, 0.72, 0.62, 1.42, 0.72, z));
    }
  } else if (kind === 'mixer') {
    length = 10.5;
    width = 3.05;
    b.box(m.steelDark, 2.6, 0.45, 9.6, 0, 1.35, 0);
    b.box(m.orange, 2.85, 2.2, 2.4, 0, 2.6, 3.7);
    b.box(m.glass, 2.5, 1.0, 0.08, 0, 2.85, 4.93);
    b.box(m.glass, 0.08, 0.9, 1.4, 1.43, 2.9, 3.85);
    b.box(m.glass, 0.08, 0.9, 1.4, -1.43, 2.9, 3.85);
    b.box(m.steelDark, 2.95, 0.4, 0.35, 0, 1.6, 5.05);
    b.sphere(m.amberLamp, 0.2, 0, 3.95, 3.2, 1, 1, 1, 8, 6);
    b.box(m.steelBlue, 2.8, 0.25, 6.2, 0, 1.8, -1.6);
    b.box(m.steelDark, 2.7, 2.4, 0.4, 0, 2.9, 1.9);
    b.box(m.steelDark, 2.5, 1.6, 0.4, 0, 2.5, -4.9);
    b.cyl(m.steel, 0.42, 0.42, 0.5, 0.85, 2.2, -3.6, 10, Math.PI / 2, 0, 0);
    b.cyl(m.steel, 0.42, 0.42, 0.5, -0.85, 2.2, -3.6, 10, Math.PI / 2, 0, 0);
    b.box(m.warmLamp, 0.4, 0.26, 0.12, -0.95, 2.05, 4.92);
    b.box(m.warmLamp, 0.4, 0.26, 0.12, 0.95, 2.05, 4.92);
    b.box(m.redLamp, 0.3, 0.22, 0.1, -1.0, 1.9, -5.25);
    b.box(m.redLamp, 0.3, 0.22, 0.1, 1.0, 1.9, -5.25);
    for (const z of [-3.4, 2.9]) {
      wheels.push(addWheel(group, m, 0.7, 0.65, -1.38, 0.7, z));
      wheels.push(addWheel(group, m, 0.7, 0.65, 1.38, 0.7, z));
    }
    const drumGeo = new THREE.CylinderGeometry(1.15, 1.55, 5.6, 18, 1, false);
    drumGeo.rotateX(Math.PI / 2);
    const drumMesh = new THREE.Mesh(drumGeo, m.orange);
    drumMesh.position.set(0, 3.6, -1.5);
    drumMesh.rotation.x = -0.16;
    drumMesh.castShadow = true;
    group.add(drumMesh);
    for (const zz of [-1.8, 0.0, 1.8]) {
      const rr = 1.35 - 0.0714 * zz + 0.055;
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, 0.55, 18, 1, true), m.steelLight);
      stripe.rotation.x = Math.PI / 2;
      stripe.position.set(0, 0, zz);
      drumMesh.add(stripe);
    }
    b.box(m.steelDark, 1.3, 0.5, 2.0, 0, 2.3, -5.4);
    b.box(m.yellow, 1.4, 0.25, 0.7, 0, 2.15, -6.2);
    drum = drumMesh;
  } else if (kind === 'supply') {
    length = 9.6;
    width = 2.95;
    b.box(m.steelDark, 2.5, 0.45, 8.9, 0, 1.3, 0);
    b.box(m.steelBlue, 2.85, 2.0, 2.2, 0, 2.45, 3.5);
    b.box(m.glass, 2.5, 0.95, 0.08, 0, 2.75, 4.62);
    b.box(m.glass, 0.08, 0.8, 1.3, 1.43, 2.75, 3.6);
    b.box(m.glass, 0.08, 0.8, 1.3, -1.43, 2.75, 3.6);
    b.box(m.steelDark, 2.95, 0.4, 0.35, 0, 1.6, 4.72);
    b.sphere(m.amberLamp, 0.2, 0, 3.7, 3.0, 1, 1, 1, 8, 6);
    b.box(m.white, 2.9, 2.7, 5.9, 0, 2.95, -1.35);
    b.box(m.steelBlue, 2.96, 0.5, 5.96, 0, 1.9, -1.35);
    b.box(m.snow, 2.86, 0.2, 5.8, 0, 4.4, -1.35);
    b.box(m.hazard, 2.8, 0.4, 0.14, 0, 2.0, -4.36);
    for (let z = -3.9; z <= 1.2; z += 1.3) {
      b.box(m.steelDark, 0.08, 2.55, 0.16, 1.47, 2.95, z);
      b.box(m.steelDark, 0.08, 2.55, 0.16, -1.47, 2.95, z);
    }
    for (const sx of [-0.95, 0.95]) {
      b.box(m.warmLamp, 0.4, 0.26, 0.12, sx, 1.95, 4.62);
      b.box(m.redLamp, 0.3, 0.22, 0.1, sx, 1.9, -4.42);
    }
    for (const z of [-2.9, 2.8]) {
      wheels.push(addWheel(group, m, 0.66, 0.6, -1.36, 0.66, z));
      wheels.push(addWheel(group, m, 0.66, 0.6, 1.36, 0.66, z));
    }
  } else if (kind === 'crawler') {
    length = 8.2;
    width = 3.0;
    for (const sx of [-1.25, 1.25]) {
      b.box(m.rubber, 0.95, 1.05, 5.6, sx, 1.0, 0);
      b.box(m.steelDark, 1.05, 0.25, 5.0, sx, 1.58, 0);
      for (let z = -2.2; z <= 2.2; z += 1.1) {
        b.cyl(m.steelDark, 0.48, 0.48, 1.08, sx, 0.95, z, 12, 0, 0, Math.PI / 2);
        b.cyl(m.steelLight, 0.2, 0.2, 1.1, sx, 0.95, z, 8, 0, 0, Math.PI / 2);
      }
    }
    b.box(m.steelDark, 2.4, 0.5, 5.2, 0, 1.7, 0);
    b.box(m.orange, 2.7, 2.1, 2.9, 0, 2.9, 1.2);
    b.box(m.white, 2.74, 0.28, 2.94, 0, 3.85, 1.2);
    b.box(m.glass, 2.25, 1.0, 0.08, 0, 3.12, 2.67);
    b.box(m.glass, 0.08, 0.9, 1.3, 1.37, 3.12, 1.35);
    b.box(m.glass, 0.08, 0.9, 1.3, -1.37, 3.12, 1.35);
    b.box(m.steelDark, 1.0, 1.5, 1.0, 0, 4.1, 0.6);
    b.sphere(m.amberLamp, 0.2, 0, 4.95, 0.6, 1, 1, 1, 8, 6);
    b.box(m.steelBlue, 2.6, 0.3, 2.6, 0, 2.0, -2.2);
    b.box(m.yellow, 2.6, 0.55, 0.18, 0, 2.25, -3.5);
    b.box(m.orange, 1.7, 1.1, 1.7, 0, 2.7, -2.3);
    b.box(m.snow, 1.72, 0.15, 1.72, 0, 3.3, -2.3);
    for (const sx of [-0.9, 0.9]) {
      b.box(m.warmLamp, 0.36, 0.24, 0.12, sx, 2.25, 2.66);
      b.box(m.redLamp, 0.28, 0.2, 0.1, sx, 2.0, -3.52);
    }
    b.boxR(m.yellow, 3.2, 1.25, 0.25, 0, 1.15, 3.1, -0.45, 0, 0);
    b.box(m.steelDark, 1.8, 0.35, 0.6, 0, 1.25, 2.75);
  } else {
    length = 5.6;
    width = 2.3;
    b.box(m.steelDark, 1.9, 0.4, 5.2, 0, 1.05, 0);
    b.box(m.steelBlue, 2.1, 1.35, 2.4, 0, 1.9, 0.8);
    b.box(m.glass, 1.85, 0.75, 0.08, 0, 2.05, 2.02);
    b.box(m.glass, 0.08, 0.65, 1.15, 1.06, 2.05, 0.95);
    b.box(m.glass, 0.08, 0.65, 1.15, -1.06, 2.05, 0.95);
    b.box(m.steelBlue, 2.05, 0.6, 2.15, 0, 1.65, -1.5);
    b.box(m.steelDark, 2.1, 0.14, 0.14, 0, 2.0, -0.55);
    b.box(m.orange, 0.35, 0.28, 0.18, 0, 2.6, 0.4);
    b.sphere(m.amberLamp, 0.17, 0, 2.75, 0.4, 1, 1, 1, 8, 6);
    b.box(m.snow, 1.8, 0.14, 2.0, 0, 2.0, -1.5);
    for (const sx of [-0.8, 0.8]) {
      b.box(m.warmLamp, 0.32, 0.22, 0.1, sx, 1.7, 2.79);
      b.box(m.redLamp, 0.25, 0.18, 0.1, sx, 1.6, -2.62);
    }
    for (const z of [-1.55, 1.7]) {
      wheels.push(addWheel(group, m, 0.52, 0.45, -1.02, 0.52, z));
      wheels.push(addWheel(group, m, 0.52, 0.45, 1.02, 0.52, z));
    }
  }
  b.finalize(group);
  return { group, wheels, drum, length, width, height };
}

export interface WorkerGeometries {
  body: THREE.BufferGeometry;
  face: THREE.BufferGeometry;
  helmet: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
}

/** Stylised workers: torso, helmeted head and one hip-pivoting leg. */
export function createWorkerGeometries(m: MaterialLib): WorkerGeometries {
  const extract = (obj: THREE.Group): THREE.BufferGeometry => {
    const parts = obj.children.map((c) => {
      const g = (c as THREE.Mesh).geometry;
      return g.index ? g.toNonIndexed() : g.clone();
    });
    const geo = mergeGeometries(parts, false)!;
    geo.computeBoundingSphere();
    return geo;
  };
  const bodyG = localGroup((b) => {
    b.box(m.white, 0.6, 0.72, 0.36, 0, 1.22, 0);
    b.box(m.dark, 0.64, 0.16, 0.4, 0, 0.88, 0);
    b.box(m.white, 0.2, 0.7, 0.24, -0.4, 1.2, 0);
    b.box(m.white, 0.2, 0.7, 0.24, 0.4, 1.2, 0);
    b.box(m.orange, 0.42, 0.14, 0.38, 0, 1.52, 0);
  });
  const faceG = localGroup((b) => {
    b.sphere(m.steelLight, 0.16, 0, 1.76, 0, 0.95, 1.05, 0.95, 10, 7);
  });
  const helmetG = localGroup((b) => {
    b.sphere(m.yellow, 0.21, 0, 1.84, 0, 1, 0.75, 1, 10, 6);
    b.box(m.yellow, 0.34, 0.06, 0.32, 0, 1.8, 0.08);
  });
  const legG = localGroup((b) => {
    b.box(m.dark, 0.22, 0.82, 0.26, 0, -0.41, 0);
    b.box(m.rubber, 0.25, 0.16, 0.38, 0, -0.86, 0.05);
  });
  return { body: extract(bodyG), face: extract(faceG), helmet: extract(helmetG), leg: extract(legG) };
}
