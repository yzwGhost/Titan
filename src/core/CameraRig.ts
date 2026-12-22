import * as THREE from 'three';
import { CFG } from '../config';

interface PointerInfo {
  x: number;
  y: number;
  type: string;
}

const _right = new THREE.Vector3();
const _offset = new THREE.Vector3();

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function damp(current: number, goal: number, lambda: number, dt: number): number {
  return THREE.MathUtils.lerp(current, goal, 1 - Math.exp(-lambda * dt));
}

/**
 * Orbit rig: damped rotation inertia, pan inertia and smooth zoom.
 * Left drag rotates, right/middle/shift+left drag pans, wheel or pinch zooms.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3(...CFG.camera.target);
  readonly targetGoal = new THREE.Vector3(...CFG.camera.target);

  theta: number = CFG.camera.azimuth;
  elevation: number = CFG.camera.elevation;
  radius: number = CFG.camera.radius;
  radiusGoal: number = CFG.camera.radius;

  private thetaVel = 0;
  private elevationVel = 0;
  private readonly panVel = new THREE.Vector3();

  private pointers = new Map<number, PointerInfo>();
  private mode: 'none' | 'rotate' | 'pan' | 'touch' = 'none';
  private lastX = 0;
  private lastY = 0;
  private lastT = 0;
  private pinchDist = 0;
  private pinchMidX = 0;
  private pinchMidY = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.camera = new THREE.PerspectiveCamera(CFG.camera.fov, 1, 0.8, 1600);
    this.camera.position.set(0, 0, 1);
    this.bind();
    this.update(0.016);
  }

  private bind(): void {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    c.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    try {
      this.canvas.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
    this.canvas.classList.add('dragging');

    if (this.pointers.size >= 2) {
      this.mode = 'touch';
      this.syncPinch();
    } else {
      const pan = e.button === 1 || e.button === 2 || e.shiftKey;
      this.mode = pan ? 'pan' : 'rotate';
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.lastT = performance.now();
      this.thetaVel = 0;
      this.elevationVel = 0;
      this.panVel.set(0, 0, 0);
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;

    if (this.mode === 'touch' && this.pointers.size >= 2) {
      const pts = [...this.pointers.values()];
      const a = pts[0];
      const b = pts[1];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      if (this.pinchDist > 0) {
        const ratio = dist / this.pinchDist;
        this.radiusGoal = clamp(this.radiusGoal / ratio, CFG.camera.minRadius, CFG.camera.maxRadius);
        this.panBy(midX - this.pinchMidX, midY - this.pinchMidY);
      }
      this.pinchDist = dist;
      this.pinchMidX = midX;
      this.pinchMidY = midY;
      return;
    }

    const now = performance.now();
    const dt = Math.max(1, now - this.lastT) / 1000;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.lastT = now;

    if (this.mode === 'rotate') {
      const k = 0.0042;
      const dTheta = -dx * k;
      const dEl = dy * 0.0036;
      this.theta += dTheta;
      const prevEl = this.elevation;
      this.elevation = clamp(this.elevation + dEl, CFG.camera.minElevation, CFG.camera.maxElevation);
      const appliedEl = (this.elevation - prevEl) / dt;
      this.thetaVel = THREE.MathUtils.lerp(this.thetaVel, dTheta / dt, 0.35);
      this.elevationVel = THREE.MathUtils.lerp(this.elevationVel, appliedEl, 0.35);
    } else if (this.mode === 'pan') {
      const before = this.targetGoal.clone();
      this.panBy(dx, dy);
      const applied = this.targetGoal.clone().sub(before).divideScalar(dt);
      this.panVel.lerp(applied, 0.3);
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    try {
      this.canvas.releasePointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
    if (this.pointers.size === 0) {
      this.mode = 'none';
      this.canvas.classList.remove('dragging');
      this.thetaVel = clamp(this.thetaVel, -2.2, 2.2);
      this.elevationVel = clamp(this.elevationVel, -1.0, 1.0);
      this.panVel.clampLength(0, 90);
    } else if (this.pointers.size === 1) {
      const p = [...this.pointers.values()][0];
      this.mode = 'rotate';
      this.lastX = p.x;
      this.lastY = p.y;
      this.lastT = performance.now();
      this.thetaVel = 0;
      this.elevationVel = 0;
      this.panVel.set(0, 0, 0);
    }
  };

  private syncPinch(): void {
    const pts = [...this.pointers.values()];
    if (pts.length < 2) return;
    const a = pts[0];
    const b = pts[1];
    this.pinchDist = Math.hypot(b.x - a.x, b.y - a.y);
    this.pinchMidX = (a.x + b.x) / 2;
    this.pinchMidY = (a.y + b.y) / 2;
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 32;
    else if (e.deltaMode === 2) dy *= 320;
    this.radiusGoal = clamp(this.radiusGoal * Math.exp(dy * 0.0009), CFG.camera.minRadius, CFG.camera.maxRadius);
  };

  private panBy(dx: number, dy: number): void {
    const vh = this.canvas.clientHeight || window.innerHeight || 1;
    const worldPerPx = (2 * this.radius * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / vh;
    _right.setFromMatrixColumn(this.camera.matrixWorld, 0);
    _right.y = 0;
    if (_right.lengthSq() < 1e-6) _right.set(1, 0, 0);
    _right.normalize();
    this.targetGoal.addScaledVector(_right, -dx * worldPerPx);
    this.targetGoal.y += dy * worldPerPx;
    this.clampTarget();
  }

  private clampTarget(): void {
    this.targetGoal.x = clamp(this.targetGoal.x, -124, 124);
    this.targetGoal.z = clamp(this.targetGoal.z, -124, 124);
    this.targetGoal.y = clamp(this.targetGoal.y, -24, 100);
  }

  update(dt: number): void {
    const step = Math.min(Math.max(dt, 0), 0.05);

    if (this.mode === 'none' || this.pointers.size === 0) {
      const decay = Math.exp(-3.6 * step);
      if (Math.abs(this.thetaVel) > 1e-4) {
        this.theta += this.thetaVel * step;
        this.thetaVel *= decay;
      }
      if (Math.abs(this.elevationVel) > 1e-4) {
        this.elevation = clamp(
          this.elevation + this.elevationVel * step,
          CFG.camera.minElevation,
          CFG.camera.maxElevation,
        );
        this.elevationVel *= decay;
      }
      if (this.panVel.lengthSq() > 1e-5) {
        this.targetGoal.addScaledVector(this.panVel, step);
        this.clampTarget();
        this.panVel.multiplyScalar(Math.exp(-4.5 * step));
      }
    }

    this.radius = damp(this.radius, this.radiusGoal, 6.5, step);
    this.target.lerp(this.targetGoal, 1 - Math.exp(-11 * step));

    const cosEl = Math.cos(this.elevation);
    _offset.set(
      cosEl * Math.sin(this.theta) * this.radius,
      Math.sin(this.elevation) * this.radius,
      cosEl * Math.cos(this.theta) * this.radius,
    );
    this.camera.position.copy(this.target).add(_offset);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  setView(theta: number, elevation: number, radius: number, target: [number, number, number]): void {
    this.theta = theta;
    this.elevation = elevation;
    this.radius = radius;
    this.radiusGoal = radius;
    this.target.set(...target);
    this.targetGoal.set(...target);
    this.thetaVel = 0;
    this.elevationVel = 0;
    this.panVel.set(0, 0, 0);
    this.update(0.016);
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
