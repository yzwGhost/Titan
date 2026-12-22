import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();
const _euler = new THREE.Euler();

/** Compose a TRS matrix (rotations in XYZ order, radians). */
export function trs(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Matrix4 {
  _pos.set(x, y, z);
  _euler.set(rx, ry, rz, 'XYZ');
  _quat.setFromEuler(_euler);
  _scl.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_pos, _quat, _scl);
}

/**
 * Collects geometry per material and bakes it into a handful of merged
 * meshes. Everything added is in the coordinate space of the target group.
 */
export class Batcher {
  private buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private noCast = new Set<THREE.Material>();
  private noReceive = new Set<THREE.Material>();

  readonly unitBox = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  readonly unitSphere = new THREE.SphereGeometry(1, 14, 10).toNonIndexed();

  setShadowFlags(mat: THREE.Material, cast: boolean, receive: boolean): void {
    if (!cast) this.noCast.add(mat);
    if (!receive) this.noReceive.add(mat);
  }

  add(mat: THREE.Material, geometry: THREE.BufferGeometry, matrix?: THREE.Matrix4): void {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (matrix) g.applyMatrix4(matrix);
    let list = this.buckets.get(mat);
    if (!list) {
      list = [];
      this.buckets.set(mat, list);
    }
    list.push(g);
  }

  box(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): void {
    this.add(mat, this.unitBox, trs(x, y, z, 0, ry, 0, w, h, d));
  }

  boxR(
    mat: THREE.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    this.add(mat, this.unitBox, trs(x, y, z, rx, ry, rz, w, h, d));
  }

  cyl(
    mat: THREE.Material,
    rTop: number,
    rBot: number,
    h: number,
    x: number,
    y: number,
    z: number,
    seg = 16,
    rx = 0,
    ry = 0,
    rz = 0,
    open = false,
  ): void {
    const geo = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
    this.add(mat, geo, trs(x, y, z, rx, ry, rz));
    geo.dispose();
  }

  sphere(
    mat: THREE.Material,
    r: number,
    x: number,
    y: number,
    z: number,
    sx = 1,
    sy = 1,
    sz = 1,
    ws = 12,
    hs = 8,
  ): void {
    const geo = ws === 14 && hs === 10 ? this.unitSphere : new THREE.SphereGeometry(1, ws, hs).toNonIndexed();
    this.add(mat, geo, trs(x, y, z, 0, 0, 0, r * sx, r * sy, r * sz));
  }

  cone(
    mat: THREE.Material,
    r: number,
    h: number,
    x: number,
    y: number,
    z: number,
    seg = 12,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    const geo = new THREE.ConeGeometry(r, h, seg);
    this.add(mat, geo, trs(x, y, z, rx, ry, rz));
    geo.dispose();
  }

  torus(
    mat: THREE.Material,
    R: number,
    tube: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    arc = Math.PI * 2,
    radialSeg = 6,
    tubularSeg = 48,
  ): void {
    const geo = new THREE.TorusGeometry(R, tube, radialSeg, tubularSeg, arc);
    this.add(mat, geo, trs(x, y, z, rx, ry, rz));
    geo.dispose();
  }

  /** Flat ring lying on the ground. */
  ring(
    mat: THREE.Material,
    rInner: number,
    rOuter: number,
    x: number,
    y: number,
    z: number,
    thetaStart = 0,
    thetaLength = Math.PI * 2,
    seg = 72,
  ): void {
    const geo = new THREE.RingGeometry(rInner, rOuter, seg, 1, thetaStart, thetaLength);
    this.add(mat, geo, trs(x, y, z, -Math.PI / 2, 0, 0));
    geo.dispose();
  }

  groundPlane(mat: THREE.Material, w: number, d: number, x: number, y: number, z: number, ry = 0): void {
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    this.add(mat, geo, trs(x, y, z, 0, ry, 0));
    geo.dispose();
  }

  /** Box/strut spanning two points, aligned along its length. */
  bar(
    mat: THREE.Material,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    t: number,
    t2 = t,
  ): void {
    const dir = new THREE.Vector3(bx - ax, by - ay, bz - az);
    const len = dir.length();
    if (len < 1e-5) return;
    dir.divideScalar(len);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    const mid = new THREE.Vector3((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(len, t, t2));
    this.add(mat, this.unitBox, m);
  }

  /** Inclined slab spanning two points; width is horizontal. */
  slab(
    mat: THREE.Material,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    width: number,
    thick: number,
  ): void {
    const zAxis = new THREE.Vector3(bx - ax, by - ay, bz - az);
    const len = zAxis.length();
    if (len < 1e-5) return;
    zAxis.divideScalar(len);
    const up = new THREE.Vector3(0, 1, 0);
    const xAxis = new THREE.Vector3().crossVectors(up, zAxis);
    if (xAxis.lengthSq() < 1e-6) xAxis.set(1, 0, 0);
    xAxis.normalize();
    const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
    const m = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
    m.scale(new THREE.Vector3(width, thick, len));
    m.setPosition((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    this.add(mat, this.unitBox, m);
  }

  tube(mat: THREE.Material, points: THREE.Vector3[], radius: number, tubularSeg = 24, radialSeg = 6, closed = false): void {
    const curve = new THREE.CatmullRomCurve3(points, closed);
    const geo = new THREE.TubeGeometry(curve, tubularSeg, radius, radialSeg, closed);
    this.add(mat, geo);
    geo.dispose();
  }

  /** Box whose side faces repeat a facade tile every tileW x tileH metres. */
  facadeBox(
    mat: THREE.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    ry: number,
    tileW: number,
    tileH: number,
  ): void {
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const face = Math.floor(i / 4);
      let su: number;
      if (face === 0 || face === 1) su = d / tileW;
      else su = w / tileW;
      const sv = (face === 2 || face === 3 ? d : h) / tileH;
      uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    }
    uv.needsUpdate = true;
    this.add(mat, geo, trs(x, y, z, 0, ry, 0));
    geo.dispose();
  }

  disc(
    mat: THREE.Material,
    radius: number,
    x: number,
    y: number,
    z: number,
    axis: 'x' | 'y' | 'z' | 'x-' | 'z-',
    seg = 24,
  ): void {
    const geo = new THREE.CircleGeometry(radius, seg);
    if (axis === 'y') geo.rotateX(-Math.PI / 2);
    else if (axis === 'x') geo.rotateY(Math.PI / 2);
    else if (axis === 'x-') geo.rotateY(-Math.PI / 2);
    else if (axis === 'z-') geo.rotateY(Math.PI);
    this.add(mat, geo, trs(x, y, z));
    geo.dispose();
  }

  /** Merge all buckets into meshes and add them to the target. */
  finalize(target: THREE.Object3D): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    for (const [mat, list] of this.buckets) {
      if (list.length === 0) continue;
      const merged = mergeGeometries(list, false);
      if (!merged) {
        console.warn('Batcher: merge failed for', mat.name || mat.type);
        continue;
      }
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = !this.noCast.has(mat);
      mesh.receiveShadow = !this.noReceive.has(mat);
      mesh.name = `batch-${mat.name || mat.type}`;
      mesh.matrixAutoUpdate = false;
      target.add(mesh);
      meshes.push(mesh);
      for (const g of list) g.dispose();
    }
    this.buckets.clear();
    return meshes;
  }
}
