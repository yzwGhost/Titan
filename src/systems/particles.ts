import * as THREE from 'three';
import { CFG } from '../config';
import { createGlowMap } from '../render/textures';
import type { GlowSpec, SparkSpec, SteamSpec } from '../world/types';

/** Shared uniforms: time in seconds and pixels-per-radian scale for point sprites. */
export const sharedPointUniforms = {
  uTime: { value: 0 },
  uPxScale: { value: 1200 },
};

function rand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Falling snow flakes wrapped in a box that follows the camera target. */
export class SnowSystem {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene, count: number) {
    const rnd = rand(11);
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count * 3);
    const r = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      seed[i * 3] = rnd();
      seed[i * 3 + 1] = rnd();
      seed[i * 3 + 2] = rnd();
      r[i] = rnd();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(r, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedPointUniforms.uTime,
        uPxScale: sharedPointUniforms.uPxScale,
        uCenter: { value: new THREE.Vector3() },
        uGust: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uPxScale;
        uniform float uGust;
        uniform vec3 uCenter;
        attribute vec3 aSeed;
        attribute float aRand;
        varying float vAlpha;
        void main() {
          vec3 range = vec3(210.0, 76.0, 210.0);
          float sp = 2.0 + aRand * 2.4;
          vec3 p;
          p.x = mod( aSeed.x * range.x + uTime * ( 0.9 + aRand * 0.6 ) + uGust * 9.0, range.x ) - range.x * 0.5 + uCenter.x;
          p.z = mod( aSeed.z * range.z + uTime * ( 0.4 + aRand * 0.4 ), range.z ) - range.z * 0.5 + uCenter.z;
          p.y = mod( aSeed.y * range.y - uTime * sp * ( 1.0 + uGust * 0.8 ), range.y ) - range.y * 0.5 + 36.0;
          p.x += sin( uTime * 0.6 + aRand * 24.0 ) * 0.9;
          p.z += cos( uTime * 0.5 + aRand * 17.0 ) * 0.8;
          vec4 mv = modelViewMatrix * vec4( p, 1.0 );
          gl_Position = projectionMatrix * mv;
          float size = ( 0.085 + aRand * 0.11 ) * uPxScale / max( -mv.z, 0.1 );
          gl_PointSize = clamp( size, 1.25, 6.5 );
          vAlpha = 0.92;
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep( 0.5, 0.12, length( c ) ) * vAlpha;
          if ( a < 0.02 ) discard;
          gl_FragColor = vec4( vec3( 0.94, 0.975, 1.0 ), a );
        }`,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.userData.noPrepass = true;
    this.points.renderOrder = 7;
    scene.add(this.points);
  }

  update(gust: number, center: THREE.Vector3): void {
    this.mat.uniforms.uGust.value = gust;
    this.mat.uniforms.uCenter.value.copy(center);
  }
}

/** Low, fast snow mist that sweeps over the base during a gust. */
export class WindSystem {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene, count: number) {
    const rnd = rand(23);
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count * 3);
    const r = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      seed[i * 3] = rnd();
      seed[i * 3 + 1] = rnd();
      seed[i * 3 + 2] = rnd();
      r[i] = rnd();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(r, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedPointUniforms.uTime,
        uPxScale: sharedPointUniforms.uPxScale,
        uCenter: { value: new THREE.Vector3() },
        uGust: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uPxScale;
        uniform float uGust;
        uniform vec3 uCenter;
        attribute vec3 aSeed;
        attribute float aRand;
        varying float vAlpha;
        void main() {
          vec3 range = vec3(260.0, 4.0, 260.0);
          float sp = 20.0 + aRand * 14.0;
          float wx = mod( aSeed.x * range.x + uTime * sp, range.x );
          float wz = mod( aSeed.z * range.z + uTime * sp * 0.33, range.z );
          vec3 p;
          p.x = wx - range.x * 0.5 + uCenter.x;
          p.z = wz - range.z * 0.5 + uCenter.z;
          p.y = 0.3 + aSeed.y * 2.8 + sin( uTime * 3.0 + aRand * 30.0 ) * 0.3;
          float fadeX = smoothstep( 0.5, 0.34, abs( wx / range.x - 0.5 ) );
          float fadeZ = smoothstep( 0.5, 0.34, abs( wz / range.z - 0.5 ) );
          vAlpha = uGust * fadeX * fadeZ * ( 0.05 + aRand * 0.09 ) * smoothstep( 0.3, 1.2, p.y );
          vec4 mv = modelViewMatrix * vec4( p, 1.0 );
          gl_Position = projectionMatrix * mv;
          float size = ( 3.2 + aRand * 5.0 ) * uPxScale / max( -mv.z, 0.1 );
          gl_PointSize = clamp( size, 2.0, 90.0 );
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep( 0.5, 0.05, length( c ) ) * vAlpha;
          if ( a < 0.004 ) discard;
          gl_FragColor = vec4( vec3( 0.92, 0.96, 1.0 ), a );
        }`,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.userData.noPrepass = true;
    this.points.renderOrder = 6;
    scene.add(this.points);
  }

  update(gust: number, center: THREE.Vector3): void {
    this.mat.uniforms.uGust.value = gust;
    this.mat.uniforms.uCenter.value.copy(center);
    this.points.visible = gust > 0.002;
  }
}

/** White steam puffs from stacks and vents, animated entirely in the shader. */
export class SteamSystem {
  readonly points: THREE.Points;

  constructor(scene: THREE.Scene, emitters: SteamSpec[], count: number) {
    const rnd = rand(31);
    const totalRate = emitters.reduce((a, e) => a + e.rate, 0) || 1;
    const origins: number[] = [];
    const offsets: number[] = [];
    const params: number[] = []; // x: phase, y: rate, z: rise, w: size
    for (const e of emitters) {
      const n = Math.max(6, Math.round((count * e.rate) / totalRate));
      for (let i = 0; i < n; i++) {
        const a = rnd() * Math.PI * 2;
        const rad = Math.sqrt(rnd()) * e.spread * 0.9;
        origins.push(e.x, e.y, e.z);
        offsets.push(Math.cos(a) * rad, 0, Math.sin(a) * rad);
        params.push(rnd(), 0.09 + rnd() * 0.045, e.rise * (0.8 + rnd() * 0.4), 1.0 + e.spread * 0.55);
      }
    }
    const n = params.length / 4;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(origins), 3));
    geo.setAttribute('aOffset', new THREE.BufferAttribute(new Float32Array(offsets), 3));
    geo.setAttribute('aParam', new THREE.BufferAttribute(new Float32Array(params), 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedPointUniforms.uTime,
        uPxScale: sharedPointUniforms.uPxScale,
        uGust: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uPxScale;
        uniform float uGust;
        attribute vec3 aOffset;
        attribute vec4 aParam;
        varying float vAlpha;
        void main() {
          float age = fract( uTime * aParam.y + aParam.x );
          vec3 p = position + aOffset * ( 0.5 + age * 2.4 );
          p.y += aParam.z * age * ( 1.0 - 0.22 * age );
          p.x += age * age * ( 5.0 + uGust * 8.0 );
          p.z += age * age * 2.0;
          vec4 mv = modelViewMatrix * vec4( p, 1.0 );
          gl_Position = projectionMatrix * mv;
          float worldSize = ( 0.9 + age * 3.6 ) * aParam.w;
          gl_PointSize = clamp( worldSize * uPxScale / max( -mv.z, 0.1 ), 1.5, 190.0 );
          vAlpha = smoothstep( 0.0, 0.12, age ) * ( 1.0 - smoothstep( 0.45, 1.0, age ) ) * 0.5;
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length( c );
          float a = smoothstep( 0.5, 0.08, d ) * vAlpha;
          if ( a < 0.006 ) discard;
          gl_FragColor = vec4( vec3( 0.93, 0.96, 0.98 ), a );
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.userData.noPrepass = true;
    this.points.renderOrder = 7;
    scene.add(this.points);
    void n;
  }
}

export interface SparkEmitter {
  /** fill `out` with the current world-space origin of the burst */
  getPos(out: THREE.Vector3): void;
  period: number;
  phase: number;
  burst: number;
  spread: number;
  speed: number;
  life: number;
}

/** Helper for fixed-position spark emitters. */
export function fixedEmitter(spec: SparkSpec, spread = 1.2, speed = 6.5, life = 1.1): SparkEmitter {
  return {
    getPos(out) {
      out.set(spec.x, spec.y, spec.z);
    },
    period: spec.period,
    phase: spec.phase,
    burst: spec.burst,
    spread,
    speed,
    life,
  };
}

/** Orange welding sparks with a tiny gravity bounce, pooled and GPU-animated. */
export class SparkSystem {
  readonly points: THREE.Points;
  private posAttr: THREE.BufferAttribute;
  private velAttr: THREE.BufferAttribute;
  private startAttr: THREE.BufferAttribute;
  private lifeAttr: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;
  private cursor = 0;
  private cycles: number[] = [];
  private readonly count: number;
  private tmp = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    private readonly emitters: SparkEmitter[],
    count: number,
  ) {
    this.count = count;
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const start = new Float32Array(count).fill(-1000);
    const life = new Float32Array(count).fill(1);
    const size = new Float32Array(count).fill(0.3);
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(pos, 3);
    this.velAttr = new THREE.BufferAttribute(vel, 3);
    this.startAttr = new THREE.BufferAttribute(start, 1);
    this.lifeAttr = new THREE.BufferAttribute(life, 1);
    this.sizeAttr = new THREE.BufferAttribute(size, 1);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('aVel', this.velAttr);
    geo.setAttribute('aStart', this.startAttr);
    geo.setAttribute('aLife', this.lifeAttr);
    geo.setAttribute('aSize', this.sizeAttr);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedPointUniforms.uTime,
        uPxScale: sharedPointUniforms.uPxScale,
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uPxScale;
        attribute vec3 aVel;
        attribute float aStart;
        attribute float aLife;
        attribute float aSize;
        varying float vAge;
        varying float vAlpha;
        void main() {
          float t = uTime - aStart;
          float age = t / aLife;
          if ( t < 0.0 || age > 1.0 ) {
            gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
            gl_PointSize = 0.0;
            vAge = 1.0;
            vAlpha = 0.0;
            return;
          }
          vec3 p = position + aVel * t + vec3( 0.0, -9.8 * t * t * 0.5, 0.0 );
          if ( p.y < 0.55 ) p.y = 0.55 + ( 0.55 - p.y ) * 0.3;
          vec4 mv = modelViewMatrix * vec4( p, 1.0 );
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp( aSize * ( 1.0 - age * 0.55 ) * uPxScale / max( -mv.z, 0.1 ), 1.1, 7.0 );
          vAge = age;
          vAlpha = 1.0 - age * age;
        }`,
      fragmentShader: /* glsl */ `
        varying float vAge;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length( c );
          float a = smoothstep( 0.5, 0.08, d ) * vAlpha;
          if ( a < 0.01 ) discard;
          vec3 col = mix( vec3( 2.4, 1.9, 1.0 ), vec3( 2.4, 0.65, 0.12 ), clamp( vAge * 1.4, 0.0, 1.0 ) );
          gl_FragColor = vec4( col, a );
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.userData.noPrepass = true;
    this.points.renderOrder = 9;
    scene.add(this.points);
  }

  private spawn(e: SparkEmitter, now: number): void {
    e.getPos(this.tmp);
    const n = e.burst;
    const rnd = Math.random;
    const pos = this.posAttr.array as Float32Array;
    const vel = this.velAttr.array as Float32Array;
    const start = this.startAttr.array as Float32Array;
    const life = this.lifeAttr.array as Float32Array;
    const size = this.sizeAttr.array as Float32Array;
    for (let k = 0; k < n; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.count;
      pos[i * 3] = this.tmp.x + (rnd() - 0.5) * e.spread;
      pos[i * 3 + 1] = this.tmp.y + (rnd() - 0.5) * e.spread * 0.4;
      pos[i * 3 + 2] = this.tmp.z + (rnd() - 0.5) * e.spread;
      const ang = rnd() * Math.PI * 2;
      const sp = e.speed * (0.25 + rnd() * 0.85);
      const up = e.speed * (0.45 + rnd() * 0.9);
      vel[i * 3] = Math.cos(ang) * sp * (0.4 + rnd() * 0.6);
      vel[i * 3 + 1] = up;
      vel[i * 3 + 2] = Math.sin(ang) * sp * (0.4 + rnd() * 0.6);
      start[i] = now + rnd() * 0.18;
      life[i] = e.life * (0.45 + rnd() * 0.8);
      size[i] = 0.16 + rnd() * 0.2;
    }
    this.posAttr.needsUpdate = true;
    this.velAttr.needsUpdate = true;
    this.startAttr.needsUpdate = true;
    this.lifeAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
  }

  /** Call after the scene transforms have been updated. */
  update(time: number): void {
    for (let i = 0; i < this.emitters.length; i++) {
      const e = this.emitters[i];
      const cyc = Math.floor((time + e.phase) / e.period);
      if (this.cycles[i] === undefined) {
        this.cycles[i] = cyc;
      } else if (cyc !== this.cycles[i]) {
        this.cycles[i] = cyc;
        this.spawn(e, time);
      }
    }
  }
}

const GLOW_COLORS: Record<GlowSpec['color'], [number, number, number]> = {
  warm: [1.5, 0.85, 0.42],
  blue: [0.32, 0.9, 1.65],
  amber: [1.5, 0.92, 0.22],
  red: [1.6, 0.28, 0.2],
  white: [1.2, 1.35, 1.5],
};

/** Additive halo sprites around every lamp, all in one draw call. */
export class GlowPoints {
  readonly points: THREE.Points;

  constructor(scene: THREE.Scene, specs: GlowSpec[]) {
    const n = specs.length;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    specs.forEach((s, i) => {
      pos[i * 3] = s.x;
      pos[i * 3 + 1] = s.y;
      pos[i * 3 + 2] = s.z;
      const c = GLOW_COLORS[s.color];
      col[i * 3] = c[0];
      col[i * 3 + 1] = c[1];
      col[i * 3 + 2] = c[2];
      size[i] = s.size * 1.55;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uPxScale: sharedPointUniforms.uPxScale,
        uMap: { value: createGlowMap() },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uPxScale;
        attribute vec3 aColor;
        attribute float aSize;
        varying vec3 vColor;
        void main() {
          vec4 mv = modelViewMatrix * vec4( position, 1.0 );
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp( aSize * uPxScale / max( -mv.z, 0.1 ), 2.0, 260.0 );
          vColor = aColor;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec3 vColor;
        void main() {
          float a = texture2D( uMap, gl_PointCoord ).a;
          gl_FragColor = vec4( vColor, a * 0.42 );
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.userData.noPrepass = true;
    this.points.renderOrder = 8;
    scene.add(this.points);
  }
}

/** Gust envelope in [0,1] repeating every windPeriod seconds. */
export function gustEnvelope(t: number): number {
  const c = ((t % CFG.timing.windPeriod) + CFG.timing.windPeriod) % CFG.timing.windPeriod;
  const d = CFG.timing.windDuration;
  if (c > d) return 0;
  const x = c / d;
  return Math.sin(x * Math.PI) ** 1.5;
}
