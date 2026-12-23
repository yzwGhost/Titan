import * as THREE from 'three';
import { Batcher, trs } from './Batcher';
import type { MaterialLib } from '../render/materials';
import { fbm, mulberry32 } from '../render/textures';
import { CFG } from '../config';

type Side = 0 | 1 | 2 | 3; // 0 south(+Z), 1 east(+X), 2 north(-Z), 3 west(-X)
const HALF = CFG.base.half;
const DEPTH = CFG.base.depth;
const WIN_U = 45;
const WIN_TOP = -0.9;
const WIN_BOTTOM = -29.2;
const WIN_OUT = 95.2;
/** The side-section geometry was authored against a 100 m half-width; scale its depth axis with the base. */
const OUT_S = HALF / 100;
/** Radius of the circular excavation opening for the engine pit (world metres). */
const PIT_OPENING_R = 71.8;

export function sideToWorld(side: Side, u: number, y: number, out: number): [number, number, number] {
  const o = out * OUT_S;
  switch (side) {
    case 0:
      return [u, y, o];
    case 1:
      return [o, y, u];
    case 2:
      return [u, y, -o];
    default:
      return [-o, y, u];
  }
}

function sideBox(
  b: Batcher,
  mat: THREE.Material,
  side: Side,
  du: number,
  dy: number,
  dOut: number,
  u: number,
  y: number,
  out: number,
): void {
  const o = out * OUT_S;
  const d = dOut * OUT_S;
  if (side === 0) b.box(mat, du, dy, d, u, y, o);
  else if (side === 1) b.box(mat, d, dy, du, o, y, u);
  else if (side === 2) b.box(mat, du, dy, d, u, y, -o);
  else b.box(mat, d, dy, du, -o, y, u);
}

function sideSphere(
  b: Batcher,
  mat: THREE.Material,
  side: Side,
  su: number,
  sy: number,
  so: number,
  u: number,
  y: number,
  out: number,
): void {
  const [x, wy, z] = sideToWorld(side, u, y, out);
  const soScaled = so * OUT_S;
  if (side === 0 || side === 2) b.sphere(mat, 1, x, wy, z, su, sy, soScaled);
  else b.sphere(mat, 1, x, wy, z, soScaled, sy, su);
}

function sideCyl(
  b: Batcher,
  mat: THREE.Material,
  side: Side,
  axis: 'u' | 'y' | 'out',
  radius: number,
  length: number,
  u: number,
  y: number,
  out: number,
  seg = 16,
  radiusTop = radius,
): void {
  const [x, wy, z] = sideToWorld(side, u, y, out);
  if (axis === 'y') {
    b.cyl(mat, radiusTop, radius, length, x, wy, z, seg);
    return;
  }
  const L = axis === 'out' ? length * OUT_S : length;
  if (side === 0 || side === 2) {
    if (axis === 'u') b.cyl(mat, radiusTop, radius, L, x, wy, z, seg, 0, 0, Math.PI / 2);
    else b.cyl(mat, radiusTop, radius, L, x, wy, z, seg, Math.PI / 2, 0, 0);
  } else {
    if (axis === 'u') b.cyl(mat, radiusTop, radius, L, x, wy, z, seg, Math.PI / 2, 0, 0);
    else b.cyl(mat, radiusTop, radius, L, x, wy, z, seg, 0, 0, Math.PI / 2);
  }
}

function sideTorus(
  b: Batcher,
  mat: THREE.Material,
  side: Side,
  along: 'u' | 'out' | 'y',
  R: number,
  tube: number,
  u: number,
  y: number,
  out: number,
): void {
  const [x, wy, z] = sideToWorld(side, u, y, out);
  if (along === 'y') {
    b.torus(mat, R, tube, x, wy, z, Math.PI / 2, 0, 0, Math.PI * 2, 6, 22);
    return;
  }
  const axisX = (along === 'u' && (side === 0 || side === 2)) || (along === 'out' && (side === 1 || side === 3));
  b.torus(mat, R, tube, x, wy, z, 0, axisX ? Math.PI / 2 : 0, 0, Math.PI * 2, 6, 22);
}

interface LayerDef {
  top: number;
  bottom: number;
  mat: keyof MaterialLib;
  out: number;
  thick: number;
}

const LAYERS: LayerDef[] = [
  { top: -0.15, bottom: WIN_TOP, mat: 'snowShade', out: 99.95, thick: 1.4 },
  { top: WIN_TOP, bottom: -7.0, mat: 'frozenSoil', out: 99.86, thick: 1.5 },
  { top: -7.0, bottom: -13.5, mat: 'gravel', out: 99.72, thick: 1.7 },
  { top: -13.5, bottom: -21.0, mat: 'weatheredRock', out: 99.92, thick: 1.5 },
  { top: -21.0, bottom: WIN_BOTTOM, mat: 'bedrock', out: 99.84, thick: 1.5 },
  { top: WIN_BOTTOM, bottom: -DEPTH, mat: 'bedrock', out: 99.96, thick: 1.5 },
];

function buildStrata(b: Batcher, m: MaterialLib): void {
  const rnd = mulberry32(20261222);
  const sides: Side[] = [0, 1, 2, 3];
  for (const side of sides) {
    const hasWindow = side === 0 || side === 1;
    for (const layer of LAYERS) {
      const fullyInWindow = hasWindow && layer.top <= WIN_TOP + 0.01 && layer.bottom >= WIN_BOTTOM - 0.01;
      const spans: Array<[number, number]> = fullyInWindow
        ? [
            [-HALF, -WIN_U],
            [-WIN_U, WIN_U],
            [WIN_U, HALF],
          ]
        : [[-HALF, HALF]];

      for (const [a, c] of spans) {
        const recessed = fullyInWindow && a === -WIN_U;
        const cuts = recessed ? 3 : Math.max(1, Math.round((c - a) / 24));
        let prev = a;
        for (let i = 1; i <= cuts; i++) {
          const next = i === cuts ? c : a + ((c - a) * i) / cuts;
          const uc = (prev + next) / 2;
          const du = next - prev;
          const baseOut = recessed ? WIN_OUT + 0.02 : layer.out + (rnd() - 0.5) * 0.12;
          const thick = recessed ? 2.4 : layer.thick + rnd() * 0.3;
          const yT = layer.top + (i === 1 ? 0 : (rnd() - 0.5) * 0.04);
          const yB = layer.bottom + (i === cuts ? 0 : (rnd() - 0.5) * 0.06);
          sideBox(b, m[layer.mat] as THREE.Material, side, du + 0.04, yT - yB, thick, uc, (yT + yB) / 2, baseOut - thick / 2);
          prev = next;
        }
      }
    }
  }
}

function buildCore(b: Batcher, m: MaterialLib): void {
  // the bedrock mass stops below the 10m deep engine pit so the excavation stays open
  const coreTop = -11.5;
  const coreBottom = -DEPTH;
  const coreH = coreTop - coreBottom;
  b.box(m.bedrock, HALF * 2 - 14, coreH, HALF * 2 - 14, 0, (coreTop + coreBottom) / 2, 0);
}

function buildCutaway(b: Batcher, m: MaterialLib, S: Side): void {
  const ubox = (mat: THREE.Material, du: number, dy: number, dOut: number, u: number, y: number, out: number) =>
    sideBox(b, mat, S, du, dy, dOut, u, y, out);
  const ucyl = (
    mat: THREE.Material,
    axis: 'u' | 'y' | 'out',
    radius: number,
    length: number,
    u: number,
    y: number,
    out: number,
    seg = 18,
  ) => sideCyl(b, mat, S, axis, radius, length, u, y, out, seg);
  const utorus = (mat: THREE.Material, along: 'u' | 'out' | 'y', R: number, tube: number, u: number, y: number, out: number) =>
    sideTorus(b, mat, S, along, R, tube, u, y, out);
  const bar = (mat: THREE.Material, a: [number, number, number], c: [number, number, number], t: number, t2 = t) => {
    const p = sideToWorld(S, a[0], a[1], a[2]);
    const q = sideToWorld(S, c[0], c[1], c[2]);
    b.bar(mat, p[0], p[1], p[2], q[0], q[1], q[2], t, t2);
  };
  const world = (u: number, y: number, out: number) => sideToWorld(S, u, y, out);
  const facing = (mat: THREE.Material, radius: number, u: number, y: number, out: number) => {
    const [x, wy, z] = world(u, y, out);
    b.disc(mat, radius, x, wy, z, S === 0 ? 'z' : 'x');
  };

  // window frame
  const winH = WIN_TOP - WIN_BOTTOM;
  const winMid = (WIN_TOP + WIN_BOTTOM) / 2;
  for (const su of [-1, 1]) {
    ubox(m.concreteDark, 0.7, winH, 4.9, su * (WIN_U + 0.35), winMid, 97.65);
    ubox(m.steelDark, 0.38, winH, 0.4, su * (WIN_U - 0.05), winMid, 99.95);
  }
  ubox(m.steelDark, 90, 0.38, 0.4, 0, WIN_TOP - 0.1, 99.95);
  ubox(m.steelDark, 90, 0.38, 0.4, 0, WIN_BOTTOM + 0.1, 99.95);
  ubox(m.soilDark, 90.4, 0.76, 5.7, 0, (WIN_TOP - 0.14) / 2, 95.78);
  ubox(m.bedrock, 90.4, 0.82, 5.7, 0, (WIN_BOTTOM - DEPTH) / 2, 95.78);

  // raft slab
  ubox(m.concreteDark, 80, 2.85, 3.0, 0, -2.33, 96.7);
  ubox(m.concreteWet, 80.4, 0.28, 3.05, 0, -0.95, 96.72);
  for (const ry of [-3.4, -2.35, -1.35]) ucyl(m.rust, 'u', 0.075, 78, 0, ry, 98.24, 6);
  for (let u = -37.5; u <= 37.5; u += 3.75) {
    for (const ry of [-3.35, -1.4]) ucyl(m.rust, 'out', 0.11, 0.22, u, ry, 98.3, 8);
  }

  // bored piles
  for (const pu of [-36, -28, -20, -12, -4, 4, 12, 20, 28, 36]) {
    ucyl(m.concrete, 'y', 1.28, 24.6, pu, -16.8, 96.4, 20);
    ubox(m.concreteDark, 3.5, 0.95, 3.6, pu, -4.2, 96.5);
    ucyl(m.rust, 'y', 1.36, 0.75, pu, -5.5, 96.4, 20);
    ucyl(m.rust, 'y', 1.36, 0.9, pu, -28.1, 96.4, 20);
    ubox(m.steelDark, 2.0, 0.35, 2.0, pu, -28.95, 96.4);
    ucyl(m.bedrock, 'y', 1.62, 1.2, pu, -28.3, 96.4, 20);
  }

  // composite support columns
  const colU = [-24, -8, 8, 24];
  for (const cu of colU) {
    ubox(m.concreteDark, 2.35, 24.9, 2.5, cu, -16.5, 96.25);
    for (const du of [-1, 1]) {
      for (const dOut of [-1, 1]) ubox(m.steel, 0.42, 25.2, 0.42, cu + du * 1.18, -16.45, 96.25 + dOut * 1.2);
    }
    for (let y = -5.0; y >= -28.5; y -= 3.25) ubox(m.steelDark, 2.9, 0.32, 3.0, cu, y, 96.25);
    ubox(m.steelDark, 3.6, 0.42, 3.4, cu, -28.95, 96.35);
    for (const du of [-1.25, 1.25]) {
      for (const dOut of [-1.1, 1.1]) ucyl(m.steelLight, 'y', 0.14, 1.3, cu + du, -29.45, 96.35 + dOut, 8);
    }
    ubox(m.hazard, 2.72, 0.7, 2.86, cu, -6.6, 96.25);
  }
  bar(m.steelDark, [-22.6, -21.0, 96.1], [-9.6, -28.4, 96.1], 0.55);
  bar(m.steelDark, [-9.4, -21.0, 96.1], [-22.6, -28.4, 96.1], 0.55);
  bar(m.steelDark, [9.4, -21.0, 96.1], [22.6, -28.4, 96.1], 0.55);
  bar(m.steelDark, [22.6, -21.0, 96.1], [9.4, -28.4, 96.1], 0.55);
  bar(m.steel, [-7.0, -26.2, 96.2], [7.0, -26.2, 96.2], 0.5);
  bar(m.steelDark, [-22.6, -12.6, 96.1], [-9.6, -18.6, 96.1], 0.45);
  bar(m.steelDark, [-9.4, -12.6, 96.1], [-22.6, -18.6, 96.1], 0.45);
  bar(m.steelDark, [9.4, -12.6, 96.1], [22.6, -18.6, 96.1], 0.45);
  bar(m.steelDark, [22.6, -12.6, 96.1], [9.4, -18.6, 96.1], 0.45);

  // utility gallery: energy mains + coolant line
  ubox(m.steelDark, 89, 0.32, 2.3, 0, -8.72, 96.75);
  for (let u = -42; u <= 42; u += 7) {
    bar(m.steelDark, [u, -8.9, 95.6], [u, -8.9, 97.9], 0.3);
    bar(m.steelDark, [u, -8.9, 95.8], [u, -8.2, 95.8], 0.3);
  }
  ucyl(m.steelBlue, 'u', 0.64, 89, 0, -6.55, 97.15, 22);
  ucyl(m.steelBlue, 'u', 0.5, 89, 0, -7.72, 97.3, 20);
  for (let u = -42; u <= 42; u += 7) {
    utorus(m.steelDark, 'u', 0.7, 0.12, u, -6.55, 97.15);
    utorus(m.steelDark, 'u', 0.56, 0.1, u, -7.72, 97.3);
  }
  ucyl(m.energyWindow, 'u', 0.12, 86, 0, -6.72, 97.78, 8);
  ucyl(m.energyWindow, 'u', 0.1, 86, 0, -7.9, 97.8, 8);
  for (const ru of [-31.5, -15.5, 0, 15.5, 31.5]) {
    ucyl(m.steelDark, 'y', 0.34, 2.9, ru, -5.15, 97.15, 14);
    utorus(m.steel, 'y', 0.42, 0.09, ru, -3.95, 97.15);
    ucyl(m.energyWindow, 'y', 0.23, 0.16, ru, -3.78, 97.15, 12);
  }
  for (const su of [-25, -3, 21, 39]) {
    ucyl(m.steelBlue, 'out', 0.58, 3.7, su, -6.55, 97.05, 18);
    utorus(m.steelDark, 'out', 0.66, 0.12, su, -6.55, 98.82);
    facing(m.energyWindow, 0.46, su, -6.55, 98.86);
    ucyl(m.steelDark, 'out', 0.45, 2.6, su + 4.5, -7.72, 97.6, 16);
    facing(m.energyWindow, 0.32, su + 4.5, -7.72, 98.9);
  }

  // cable tunnel
  ubox(m.dark, 86, 4.4, 0.4, 0, -10.9, 95.55);
  for (const ty of [-9.9, -10.8, -11.7]) {
    ubox(m.steelDark, 86, 0.16, 1.0, 0, ty, 96.25);
    ubox(m.steelLight, 86, 0.08, 0.12, 0, ty + 0.2, 96.72);
  }
  for (let u = -40; u <= 40; u += 8) ubox(m.steelDark, 0.18, 3.6, 0.18, u, -10.9, 96.72);
  const cableColors: Array<[keyof MaterialLib, number, number, number]> = [
    ['cable', 0.2, -9.62, 96.42],
    ['cable', 0.16, -9.78, 96.62],
    ['orange', 0.13, -9.5, 96.82],
    ['steelDark', 0.19, -10.52, 96.46],
    ['red', 0.12, -10.58, 96.7],
    ['cable', 0.15, -10.66, 96.86],
    ['yellow', 0.1, -11.4, 96.52],
    ['cable', 0.17, -11.48, 96.76],
  ];
  for (const [matKey, r, y, out] of cableColors) ucyl(m[matKey] as THREE.Material, 'u', r, 88, 0, y, out, 8);
  for (const ju of [-34, -14, 6, 26, 40]) {
    ubox(m.steel, 1.5, 1.9, 0.7, ju, -10.6, 97.15);
    ubox(m.steelDark, 1.7, 0.18, 0.8, ju, -9.62, 97.17);
    ubox(m.energyWindow, 0.24, 0.24, 0.1, ju + 0.38, -10.0, 97.53);
    ubox(m.amberLamp, 0.16, 0.16, 0.1, ju - 0.34, -10.0, 97.53);
  }

  // tie-back anchors
  for (const su of [-1, 1]) {
    for (const ay of [-17.0, -21.5, -26.0]) {
      bar(m.steel, [su * 44.8, ay, 96.4], [su * 35.2, ay - 1.5, 96.4], 0.3);
      ubox(m.steelDark, 1.6, 1.6, 0.5, su * 35.2, ay - 1.5, 96.4);
      utorus(m.steelDark, 'u', 0.42, 0.12, su * 44.5, ay, 96.4);
    }
  }
  // deep cooling-main gallery between the cable tunnel and the bedrock
  ubox(m.steelDark, 89, 0.3, 2.2, 0, -25.6, 96.8);
  for (let u = -42; u <= 42; u += 7) {
    bar(m.steelDark, [u, -25.8, 95.6], [u, -25.8, 97.95], 0.3);
    bar(m.steelDark, [u, -25.8, 95.8], [u, -24.95, 95.8], 0.3);
  }
  ucyl(m.steelBlue, 'u', 0.56, 89, 0, -23.95, 97.15, 20);
  ucyl(m.steelDark, 'u', 0.42, 89, 0, -24.85, 97.25, 18);
  for (let u = -40; u <= 40; u += 8) utorus(m.steelDark, 'u', 0.62, 0.11, u, -23.95, 97.15);
  ucyl(m.energyWindow, 'u', 0.1, 86, 0, -24.1, 97.74, 8);
  for (const su of [-28, 6, 34]) {
    ucyl(m.steelBlue, 'out', 0.5, 3.4, su, -23.95, 97.1, 16);
    facing(m.energyWindow, 0.38, su, -23.95, 98.86);
  }
  ucyl(m.steelDark, 'u', 0.28, 89, 0, -28.5, 96.6, 12);
  ucyl(m.steel, 'u', 0.16, 89, 0, -27.8, 96.9, 10);
  for (let u = -38; u <= 38; u += 12) ubox(m.steelDark, 0.4, 1.0, 1.4, u, -28.45, 96.0);

  const rnd = mulberry32(S * 77 + 13);
  for (let i = 0; i < 10; i++) {
    const u = -40 + rnd() * 80;
    sideSphere(b, m.ice, S, 1 + rnd() * 2.2, 0.25 + rnd() * 0.3, 0.4 + rnd() * 0.5, u, -28.85 + rnd() * 0.2, 95.9 + rnd() * 1.6);
  }
}

function buildRearInfrastructure(b: Batcher, m: MaterialLib, S: Side): void {
  const rnd = mulberry32(S * 131 + 5);
  const face = 100.12;
  for (const [u, y, r] of [
    [-52, -6.8, 1.05],
    [-43, -7.9, 0.8],
    [14, -6.3, 1.15],
    [28, -8.4, 0.75],
    [62, -7.1, 0.9],
  ] as Array<[number, number, number]>) {
    sideCyl(b, m.steelDark, S, 'out', r, 0.7, u, y, face - 0.15, 20);
    sideTorus(b, m.steel, S, 'out', r * 1.06, 0.13, u, y, face + 0.2);
    const [x, wy, z] = sideToWorld(S, u, y, face + 0.22);
    b.disc(m.energyWindow, r * 0.68, x, wy, z, S === 2 ? 'z-' : 'x-');
  }
  const cu = S === 2 ? -22 : 40;
  sideBox(b, m.concreteDark, S, 2.2, 14, 0.6, cu, -8.5, face - 0.1);
  for (let i = 0; i < 4; i++) sideBox(b, m.steel, S, 2.6, 0.5, 0.7, cu, -3.5 - i * 3.4, face + 0.1);
  sideBox(b, m.amberLamp, S, 0.3, 0.3, 0.15, cu + 0.7, -11.2, face + 0.5);
  sideCyl(b, m.cable, S, 'y', 0.14, 13, cu - 0.5, -8.5, face + 0.3, 8);
  for (let i = 0; i < 3; i++) {
    const u = -30 + i * 30 + rnd() * 8;
    const y = -14.5 - i * 1.2;
    const a = sideToWorld(S, u, y, face - 0.2);
    const c = sideToWorld(S, u + 1.5, y + 1.2, face + 2.0);
    b.bar(m.steel, a[0], a[1], a[2], c[0], c[1], c[2], 0.24);
    b.box(m.steelDark, 1.1, 1.1, 0.25, c[0], c[1], c[2]);
  }
}

function buildNaturalDetail(b: Batcher, m: MaterialLib): void {
  const rnd = mulberry32(778899);
  for (const side of [0, 1, 2, 3] as Side[]) {
    for (let i = 0; i < 16; i++) {
      const u = -(HALF - 4) + rnd() * (HALF - 4) * 2;
      const y = -1.5 - rnd() * 3.4;
      sideSphere(b, m.ice, side, 1.6 + rnd() * 3.2, 0.22 + rnd() * 0.3, 0.3, u, y, 99.95);
    }
    for (let i = 0; i < 30; i++) {
      const u = -(HALF - 3) + rnd() * (HALF - 3) * 2;
      const y = -8.6 - rnd() * 15.0;
      const r = 0.4 + rnd() * 0.8;
      const mat = rnd() > 0.5 ? m.rockLoose : m.bedrock;
      const geo = new THREE.DodecahedronGeometry(r, 0);
      const p = sideToWorld(side, u, y, 99.86 + rnd() * 0.1);
      b.add(mat, geo, trs(p[0], p[1], p[2], rnd() * 3, rnd() * 3, rnd() * 3, 1.2, 0.8, 0.45));
      geo.dispose();
    }
    for (let i = 0; i < 6; i++) {
      const u = -HALF * 0.9 + rnd() * HALF * 1.8;
      const y = -23.0 - rnd() * 5.2;
      sideBox(b, m.soilDark, side, 3 + rnd() * 6, 0.14 + rnd() * 0.16, 0.16, u, y, 99.86);
    }
    for (let u = -(HALF - 1); u < HALF - 1; ) {
      const step = 2.6 + rnd() * 3.2;
      const y = -0.18 + rnd() * 0.24;
      sideSphere(b, rnd() > 0.35 ? m.snow : m.snowShade, side, step * 0.78, 0.42 + rnd() * 0.42, 0.85 + rnd() * 0.7, u + step / 2, y, 100.05 + rnd() * 0.3);
      u += step;
    }
    for (let i = 0; i < 30; i++) {
      const u = -(HALF - 3) + rnd() * (HALF - 3) * 2;
      const len = 0.6 + rnd() * 1.9;
      const p = sideToWorld(side, u, -0.3 - len / 2 - rnd() * 0.2, 100.2 + rnd() * 0.25);
      b.cone(m.ice, 0.09 + rnd() * 0.09, len, p[0], p[1], p[2], 6, Math.PI, 0, 0);
    }
  }

  const outcrops: Array<[number, number, number, number, number, number, number]> = [
    [-112, -22, 9, 5, 6.6, 0.2, 1],
    [-114, 14, 6, 3.1, 4.8, 0.7, 1],
    [112, -19, 9.6, 5.8, 6.2, 0.4, 1],
    [114, 12, 5.5, 2.9, 4.6, 0.1, 1],
    [-19, 113, 7.8, 4.6, 6.2, 0.3, 1],
    [17, 115, 5.0, 2.6, 5.3, 0.9, 1],
    [-14, -114, 8.4, 5.3, 6.0, 0.5, 1],
    [19, -113, 5.8, 3.4, 4.8, 0.2, 1],
  ];
  for (const [x, z, sx, sy, sz, yaw] of outcrops) {
    b.add(m.weatheredRock, new THREE.DodecahedronGeometry(1, 0), trs(x, 0.15, z, 0.2, yaw, 0.1, sx, sy, sz));
    b.sphere(m.snow, 1, x - 0.4, sy * 0.55, z, sx * 0.72, sy * 0.35, sz * 0.7, 10, 6);
    for (let k = 0; k < 3; k++) {
      const a = rnd() * Math.PI * 2;
      b.add(
        m.rockLoose,
        new THREE.DodecahedronGeometry(1, 0),
        trs(x + Math.cos(a) * sx * 0.7, 0.2, z + Math.sin(a) * sz * 0.65, rnd(), rnd() * 3, rnd(), 0.7 + rnd() * 0.8, 0.5 + rnd() * 0.5, 0.7 + rnd() * 0.7),
      );
    }
  }
  for (let i = 0; i < 46; i++) {
    const side = (i % 4) as Side;
    const u = (rnd() - 0.5) * (HALF * 2 - 10);
    if (Math.abs(u) > 0.68 * HALF) continue;
    const out = (0.84 + rnd() * 0.12) * HALF;
    const [x, , z] = sideToWorld(side, u, 0, out / OUT_S);
    if (Math.abs(x) > HALF - 4 || Math.abs(z) > HALF - 4) continue;
    const r = Math.hypot(x, z);
    if (r < 0.76 * HALF || r > 0.97 * HALF) continue;
    const p = sideToWorld(side, u, 0.05, out / OUT_S);
    b.add(m.snow, b.unitSphere, trs(p[0], -0.3, p[2], 0, rnd() * Math.PI, 0, 3.5 + rnd() * 5.5, 0.22 + rnd() * 0.3, 2.5 + rnd() * 4));
  }
}

function buildSnowTop(b: Batcher, m: MaterialLib): void {
  const geo = new THREE.PlaneGeometry(HALF * 2, HALF * 2, 200, 200);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const edge = Math.max(Math.abs(x), Math.abs(z));
    const band = THREE.MathUtils.smoothstep(edge, 0.78 * HALF, 0.98 * HALF);
    const bumps = (fbm(x * 0.07 + 10, z * 0.07 + 3, 3, 19) - 0.5) * 0.2;
    const fine = (fbm(x * 0.35, z * 0.35, 2, 23) - 0.5) * 0.04;
    pos.setY(i, -0.055 + band * Math.max(0, bumps) + fine);
  }
  // remove triangles over the engine pit opening
  const idx = geo.index!;
  const keep: number[] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i), b2 = idx.getX(i + 1), c = idx.getX(i + 2);
    const cx = (pos.getX(a) + pos.getX(b2) + pos.getX(c)) / 3;
    const cz = (pos.getZ(a) + pos.getZ(b2) + pos.getZ(c)) / 3;
    if (Math.hypot(cx, cz) < PIT_OPENING_R) continue;
    keep.push(a, b2, c);
  }
  geo.setIndex(keep);
  geo.computeVertexNormals();
  b.add(m.snow, geo);
  geo.dispose();
}

export interface BaseHandles {
  rimLamps: Array<[number, number, number, string]>;
}

export function buildBase(b: Batcher, m: MaterialLib): BaseHandles {
  buildCore(b, m);
  buildStrata(b, m);
  buildSnowTop(b, m);
  buildCutaway(b, m, 0);
  buildCutaway(b, m, 1);
  buildRearInfrastructure(b, m, 2);
  buildRearInfrastructure(b, m, 3);
  buildNaturalDetail(b, m);

  const rimLamps: Array<[number, number, number, string]> = [];
  for (const side of [0, 1] as Side[]) {
    for (const u of [-WIN_U + 2.5, WIN_U - 2.5]) {
      const [x, y, z] = sideToWorld(side, u, WIN_TOP - 1.2, 99.25);
      b.box(m.steelDark, 0.5, 0.7, 0.7, x, y, z);
      const [lx, ly, lz] = sideToWorld(side, u, WIN_TOP - 1.55, 99.6);
      b.sphere(m.warmLamp, 0.2, lx, ly, lz, 1, 1, 1, 10, 7);
      rimLamps.push([lx, ly, lz, CFG.colors.warm]);
    }
  }
  return { rimLamps };
}
