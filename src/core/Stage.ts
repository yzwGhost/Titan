import * as THREE from 'three';
import { CFG } from '../config';
import { CameraRig } from './CameraRig';
import { createPipeline, type PostPipeline } from '../render/post';

export interface FrameStats {
  fps: number;
  calls: number;
  triangles: number;
  dpr: number;
  ao: boolean;
}

function makeBackgroundTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, CFG.colors.backgroundTop);
  g.addColorStop(0.5, CFG.colors.backgroundMid);
  g.addColorStop(1, CFG.colors.backgroundBottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Renderer, scene, lights, post pipeline and frame loop with adaptive quality. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly pipeline: PostPipeline;
  readonly sun: THREE.DirectionalLight;

  private width = 1;
  private height = 1;
  private dprCap: number;
  private dpr: number;
  private aoEnabled = true;
  private emaMs = 16;
  private frameCount = 0;
  private lowWindows = 0;
  private lastRaiseFrame = 0;
  private running = false;
  private lastNow = 0;
  private elapsed = 0;
  private raf = 0;
  private updateFn: ((time: number, dt: number) => void) | null = null;
  private fps = 60;
  private fpsFrames = 0;
  private fpsTime = 0;
  private viewShift = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const isTouch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
    const cores = navigator.hardwareConcurrency ?? 8;
    const lowPower = isTouch || cores <= 4;
    this.dprCap = Math.min(window.devicePixelRatio || 1, lowPower ? 1.25 : 1.75);
    this.dpr = this.dprCap;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0xcdd9e3, 1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;

    this.scene.background = makeBackgroundTexture();
    this.scene.fog = new THREE.FogExp2(new THREE.Color(CFG.colors.fog), 0.00036);

    this.rig = new CameraRig(canvas);
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.rig.resize(this.width, this.height);

    const hemi = new THREE.HemisphereLight(new THREE.Color('#e9f2fa'), new THREE.Color('#8ea2b5'), 0.62);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(new THREE.Color('#fff5e8'), 2.55);
    sun.position.set(-150, 230, 130);
    sun.target.position.set(0, 18, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.camera.left = -195;
    sun.shadow.camera.right = 195;
    sun.shadow.camera.top = 195;
    sun.shadow.camera.bottom = -195;
    sun.shadow.camera.near = 30;
    sun.shadow.camera.far = 660;
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.55;
    sun.shadow.radius = 2.2;
    this.scene.add(sun, sun.target);
    this.sun = sun;

    const fill = new THREE.DirectionalLight(new THREE.Color('#b9d4ee'), 0.34);
    fill.position.set(140, 90, -130);
    this.scene.add(fill);

    // soft fill aimed at the south / east cut faces so the section reads at the default angle
    const cutFill = new THREE.DirectionalLight(new THREE.Color('#d3e4f4'), 1.02);
    cutFill.position.set(160, 78, 140);
    this.scene.add(cutFill);
    const cutFill2 = new THREE.DirectionalLight(new THREE.Color('#d3e4f4'), 0.55);
    cutFill2.position.set(70, 55, 165);
    this.scene.add(cutFill2);

    this.pipeline = createPipeline(this.renderer, this.scene, this.rig.camera, this.width, this.height, this.dpr);
    if (lowPower) {
      this.aoEnabled = false;
      this.pipeline.setAOEnabled(false);
    }
    this.applySize();
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.lastNow = performance.now();
    });
  }

  /** Exclude objects flagged `userData.noPrepass` from AO and ink prepass. */
  finalize(): void {
    const excluded: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (o.userData && o.userData.noPrepass) excluded.push(o);
    });
    this.pipeline.setExcluded(excluded);
  }

  addWarmLight(x: number, y: number, z: number, intensity = 520, distance = 55, color = '#ffb066'): THREE.PointLight {
    const l = new THREE.PointLight(new THREE.Color(color), intensity, distance, 2);
    l.position.set(x, y, z);
    this.scene.add(l);
    return l;
  }

  private onResize = (): void => {
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.rig.resize(this.width, this.height);
    this.applySize();
  };

  private applySize(): void {
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.pipeline.resize(this.width, this.height, this.dpr);
    this.applyViewOffset();
  }

  /** Shift the rendered image vertically without moving the orbit pivot (NDC, + moves content up). */
  setViewShift(shiftNdc: number): void {
    this.viewShift = shiftNdc;
    this.applyViewOffset();
  }

  private applyViewOffset(): void {
    const cam = this.rig.camera;
    if (Math.abs(this.viewShift) > 1e-5) {
      cam.setViewOffset(this.width, this.height, 0, this.viewShift * (this.height / 2), this.width, this.height);
    } else {
      cam.clearViewOffset();
    }
    cam.updateProjectionMatrix();
  }

  private setDpr(next: number): void {
    const clamped = Math.max(0.7, Math.min(this.dprCap, next));
    if (Math.abs(clamped - this.dpr) < 0.02) return;
    this.dpr = clamped;
    this.applySize();
  }

  start(update: (time: number, dt: number) => void): void {
    this.updateFn = update;
    this.running = true;
    this.lastNow = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(tick);
      let dt = (now - this.lastNow) / 1000;
      this.lastNow = now;
      if (!(dt > 0)) dt = 0.016;
      dt = Math.min(dt, 0.05);
      this.elapsed += dt;

      this.updateFn?.(this.elapsed, dt);
      this.rig.update(dt);
      this.render();
      this.adapt(dt);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private render(): void {
    this.renderer.info.reset();
    this.renderer.shadowMap.needsUpdate = true;
    this.pipeline.composer.render();
  }

  private adapt(dt: number): void {
    const ms = dt * 1000;
    this.emaMs = this.emaMs * 0.94 + ms * 0.06;
    this.fpsFrames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.fps = this.fpsFrames / this.fpsTime;
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }
    this.frameCount++;
    if (this.frameCount < 120 || this.frameCount % 120 !== 0) return;

    if (this.emaMs > 25) {
      this.lowWindows++;
      if (this.lowWindows >= 2 && this.aoEnabled && this.emaMs > 30) {
        this.aoEnabled = false;
        this.pipeline.setAOEnabled(false);
      }
      if (this.lowWindows >= 2) {
        this.setDpr(this.dpr - 0.18);
        this.lowWindows = 0;
      }
    } else if (this.emaMs < 14.5 && this.dpr < this.dprCap && this.frameCount - this.lastRaiseFrame > 720) {
      this.lastRaiseFrame = this.frameCount;
      this.setDpr(this.dpr + 0.1);
      this.lowWindows = 0;
    } else {
      this.lowWindows = 0;
    }
  }

  get stats(): FrameStats {
    const info = this.renderer.info;
    return {
      fps: Math.round(this.fps),
      calls: info.render.calls,
      triangles: info.render.triangles,
      dpr: Number(this.dpr.toFixed(2)),
      ao: this.aoEnabled,
    };
  }

  get time(): number {
    return this.elapsed;
  }

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    this.pipeline.composer.dispose();
    this.renderer.dispose();
  }
}
