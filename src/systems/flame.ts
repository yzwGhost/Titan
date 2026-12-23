import * as THREE from 'three';
import { CFG } from '../config';
import { createGlowMap } from '../render/textures';
import { sharedPointUniforms } from './particles';
import type { EngineHandles } from '../world/engine';

/** Sampled state of the periodic engine ignition cycle. All values are 0..1. */
export interface EngineCycle {
  /** preheat / thermal glow of the top array */
  heat: number;
  /** main exhaust flame column intensity */
  flame: number;
  /** short radial snow blast at ignition */
  blast: number;
  /** brief ignition flash / shock ring */
  launch: number;
  /** white steam venting around the crown */
  steam: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smooth01(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/** Deterministic periodic engine startup: idle → preheat → burn → decay. */
export function sampleEngineCycle(time: number): EngineCycle {
  const { enginePeriod: T, engineWarm: warm, engineBurn: burn, engineDecay: decay } = CFG.timing;
  const idle = T - warm - burn - decay;
  const c = ((time % T) + T) % T;
  if (c < idle) return { heat: 0, flame: 0, blast: 0, launch: 0, steam: 0 };
  if (c < idle + warm) {
    const u = (c - idle) / warm;
    const e = smooth01(u);
    return {
      heat: clamp01(e * 0.85 * (1 + 0.03 * Math.sin(u * 17))),
      flame: 0,
      blast: 0,
      launch: 0,
      steam: smooth01(u * 1.15) * 0.45,
    };
  }
  if (c < idle + warm + burn) {
    const u = (c - idle - warm) / burn;
    const rise = smooth01(u / 0.04);
    const flick = 0.92 + 0.08 * Math.sin(u * 74.0) * Math.sin(u * 39.0 + 1.3);
    return {
      heat: 0.85 + 0.15 * smooth01(u / 0.05),
      flame: rise * flick,
      blast: Math.exp(-u * burn * 1.15),
      launch: rise * (1 - smooth01((u - 0.06) / 0.32)),
      steam: 0.45 + 0.55 * smooth01(u / 0.12) * (1 - smooth01((u - 0.82) / 0.18)),
    };
  }
  const u = (c - idle - warm - burn) / decay;
  return {
    heat: clamp01((1 - smooth01(u)) * (1 - 0.15 * smooth01(u / 0.35))),
    flame: clamp01(1 - smooth01(u / 0.62)) * (0.92 + 0.08 * Math.sin(u * 33)),
    blast: 0,
    launch: 0,
    steam: 0.45 * (1 - smooth01(u)),
  };
}

const SHELL_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uHeight;
  uniform float uBottom;
  uniform float uTop;
  uniform float uSway;
  uniform float uSeed;
  varying float vH;
  varying vec2 vUv;
  void main() {
    vec3 p = position;
    float h = p.y + 0.5;
    float prof = mix(uBottom, uTop, pow(h, 0.72));
    prof *= 1.0 + 0.06 * sin(uTime * 5.0 + h * 22.0 + uSeed * 3.0) * h;
    p.x *= prof;
    p.z *= prof;
    p.y = h * uHeight;
    float sw = uSway * pow(h, 1.6);
    p.x += sin(uTime * 2.1 + h * 6.0 + uSeed) * sw;
    p.z += cos(uTime * 1.7 + h * 5.0 + uSeed * 1.7) * sw;
    vH = h;
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const SHELL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFlame;
  uniform float uOpacity;
  uniform float uSeed;
  uniform float uLayer;
  varying float vH;
  varying vec2 vUv;
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = p * 2.03 + 11.7;
      a *= 0.5;
    }
    return v;
  }
  void main() {
    float h = clamp(vH, 0.0, 1.0);
    vec2 q = vec2(vUv.x * 6.0 + uSeed * 11.0, h * 5.5 - uTime * (1.1 + uSeed * 0.35));
    float n = fbm(q + vec2(0.0, -uTime * 0.35));
    float n2 = fbm(q * 2.3 + vec2(7.1 + uSeed, -uTime * 0.8));
    float body = n * 0.68 + n2 * 0.32;
    float cut = 0.68 + 0.30 * body;
    float topFade = 1.0 - smoothstep(cut, cut + 0.12, h);
    float baseFade = smoothstep(0.0, 0.04, h);
    float side = 0.62 + 0.38 * smoothstep(0.25, 0.75, body);
    float a = side * topFade * baseFade;
    a = smoothstep(0.10, 0.78, a) * (0.64 + 0.36 * body);
    vec3 col;
    if (uLayer < 0.5) {
      col = mix(vec3(1.18, 0.28, 0.035), vec3(0.82, 0.095, 0.015), smoothstep(0.05, 0.8, h));
      col += vec3(0.35, 0.16, 0.035) * pow(body, 3.0);
    } else if (uLayer < 1.5) {
      col = mix(vec3(1.72, 0.74, 0.12), vec3(1.32, 0.28, 0.04), smoothstep(0.1, 0.85, h));
      col += vec3(0.38, 0.22, 0.06) * body;
    } else if (uLayer < 2.5) {
      col = mix(vec3(0.46, 0.98, 2.05), vec3(1.35, 1.42, 1.5), smoothstep(0.0, 0.45, h));
      col = mix(col, vec3(1.5, 0.72, 0.22), smoothstep(0.6, 1.0, h));
      col += vec3(0.45, 0.52, 0.6) * pow(body, 2.0);
    } else {
      col = mix(vec3(1.55, 1.75, 1.95), vec3(2.05, 1.9, 1.55), smoothstep(0.0, 0.55, h));
    }
    gl_FragColor = vec4(col, a * uOpacity * uFlame);
  }
`;

const EMBER_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPxScale;
  uniform float uFlame;
  uniform float uRadius;
  uniform float uHeight;
  attribute vec4 aSeed;
  attribute float aRand;
  varying float vAlpha;
  varying float vAge;
  void main() {
    float age = fract(uTime * (0.045 + aSeed.w * 0.055) + aSeed.z);
    float rise = age * uHeight * (0.35 + aSeed.w * 0.65);
    float spread = uRadius * (0.12 + aSeed.x * 0.36) * (1.0 + age * 1.9);
    float ang = aSeed.y + uTime * 0.25 * (0.5 + aRand);
    vec3 p = vec3(sin(ang) * spread, 4.0 + rise, cos(ang) * spread);
    p.x += sin(uTime * 2.3 + aRand * 31.0 + age * 10.0) * (1.5 + age * 4.5);
    p.z += cos(uTime * 1.9 + aRand * 23.0 + age * 8.0) * (1.5 + age * 4.5);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = (1.1 + aRand * 3.2) * uPxScale / max(-mv.z, 0.1);
    gl_PointSize = clamp(size, 1.0, 34.0);
    vAge = age;
    vAlpha = smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.55, 1.0, age)) * uFlame;
  }
`;

const EMBER_FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vAge;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    float a = smoothstep(0.5, 0.05, d) * vAlpha * 0.8;
    if (a < 0.01) discard;
    vec3 col = mix(vec3(3.2, 2.4, 1.2), vec3(2.2, 0.55, 0.12), smoothstep(0.1, 0.8, vAge));
    gl_FragColor = vec4(col, a);
  }
`;

const BLAST_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPxScale;
  uniform float uBlast;
  uniform float uRadius;
  attribute vec4 aSeed;
  attribute float aRand;
  varying float vAlpha;
  void main() {
    float age = fract(uTime * (0.65 + aSeed.w * 0.35) + aSeed.z);
    float ang = aSeed.y;
    float elev = mix(0.15, 1.05, aSeed.x);
    float speed = uRadius * (2.2 + aSeed.w * 3.2);
    vec3 dir = vec3(sin(ang) * cos(elev), sin(elev), cos(ang) * cos(elev));
    vec3 origin = vec3(sin(ang), 0.0, cos(ang)) * uRadius * (0.72 + 0.25 * aRand);
    origin.y = -4.0 + aRand * 8.0;
    vec3 p = origin + dir * (age * speed);
    p.y -= age * age * 55.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = (0.45 + aRand * 1.3) * uPxScale / max(-mv.z, 0.1);
    gl_PointSize = clamp(size, 1.0, 22.0);
    vAlpha = uBlast * smoothstep(0.0, 0.06, age) * (1.0 - smoothstep(0.55, 1.0, age));
  }
`;

const BLAST_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float a = smoothstep(0.5, 0.12, length(c)) * vAlpha * 0.85;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.86, 0.93, 1.0), a);
  }
`;

const STEAM_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPxScale;
  uniform float uSteam;
  uniform float uRadius;
  attribute vec4 aSeed;
  attribute float aRand;
  varying float vAlpha;
  void main() {
    float age = fract(uTime * (0.05 + aSeed.w * 0.05) + aSeed.z);
    float ang = aSeed.y + age * 0.35;
    float rad = uRadius * (0.35 + aSeed.x * 0.85) * (1.0 + age * 0.5);
    vec3 p = vec3(sin(ang) * rad, -6.0 + age * (40.0 + aRand * 55.0), cos(ang) * rad);
    p.x += age * age * 18.0;
    p.z += age * age * 8.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = (5.0 + age * 16.0 + aRand * 4.0) * uPxScale / max(-mv.z, 0.1);
    gl_PointSize = clamp(size, 2.0, 220.0);
    vAlpha = uSteam * smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.5, 1.0, age));
  }
`;

const STEAM_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float a = smoothstep(0.5, 0.08, length(c)) * vAlpha * 0.34;
    if (a < 0.006) discard;
    gl_FragColor = vec4(vec3(0.93, 0.96, 0.98), a);
  }
`;

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Plasma column, sparks, snow blast, steam, flashes and colored lights for the engine startup. */
export class FlameSystem {
  private readonly group = new THREE.Group();
  private readonly uTime = { value: 0 };
  private readonly uFlame = { value: 0 };
  private readonly uBlast = { value: 0 };
  private readonly uSteam = { value: 0 };
  private readonly shells: THREE.Mesh[] = [];
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly shock: THREE.Mesh;
  private readonly auraMat: THREE.SpriteMaterial;
  private readonly flareMat: THREE.SpriteMaterial;
  private readonly aura: THREE.Sprite;
  private readonly flare: THREE.Sprite;
  private readonly baseLight: THREE.PointLight;
  private readonly midLight: THREE.PointLight;
  private readonly blueLight: THREE.PointLight;
  private readonly embers: THREE.Points;
  private readonly blast: THREE.Points;
  private readonly steam: THREE.Points;
  private readonly radius: number;

  constructor(scene: THREE.Scene, engine: EngineHandles) {
    const R = engine.flameRadius;
    this.radius = R;
    this.group.position.copy(engine.flameBase);
    this.group.name = 'engine-flame';
    scene.add(this.group);

    const layers: Array<{ height: number; bottom: number; top: number; opacity: number; seed: number; layer: number; sway: number; additive?: boolean }> = [
      { height: 140, bottom: 0.68, top: 1.48, opacity: 0.10, seed: 0.05, layer: 0, sway: 5, additive: true },
      { height: 132, bottom: 0.58, top: 1.32, opacity: 0.88, seed: 0.11, layer: 0, sway: 4.5 },
      { height: 108, bottom: 0.34, top: 0.86, opacity: 0.85, seed: 0.37, layer: 1, sway: 3.4 },
      { height: 84, bottom: 0.16, top: 0.42, opacity: 0.80, seed: 0.71, layer: 2, sway: 2.2 },
      { height: 64, bottom: 0.055, top: 0.16, opacity: 0.75, seed: 0.93, layer: 3, sway: 1.3 },
    ];
    const shellGeo = new THREE.CylinderGeometry(1, 1, 1, 64, 40, true);
    for (let li = 0; li < layers.length; li++) {
      const s = layers[li];
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: this.uTime,
          uFlame: this.uFlame,
          uHeight: { value: s.height },
          uBottom: { value: R * s.bottom },
          uTop: { value: R * s.top },
          uSway: { value: s.sway },
          uOpacity: { value: s.opacity },
          uSeed: { value: s.seed },
          uLayer: { value: s.layer },
        },
        vertexShader: SHELL_VERT,
        fragmentShader: SHELL_FRAG,
        transparent: true,
        depthWrite: false,
        blending: s.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(shellGeo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 11 + li;
      mesh.userData.noPrepass = true;
      mesh.visible = false;
      this.group.add(mesh);
      this.shells.push(mesh);
    }

    // ignition shock ring around the crown
    this.ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.0, 1.5, 0.9),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.shock = new THREE.Mesh(new THREE.RingGeometry(R * 0.8, R * 1.02, 96), this.ringMat);
    this.shock.rotation.x = -Math.PI / 2;
    this.shock.position.y = 3.0;
    this.shock.renderOrder = 11;
    this.shock.userData.noPrepass = true;
    this.shock.visible = false;
    this.group.add(this.shock);

    // soft additive halo sprites
    const glowTex = createGlowMap();
    this.auraMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(1.5, 0.95, 0.45),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.aura = new THREE.Sprite(this.auraMat);
    this.aura.position.set(0, 10, 0);
    this.aura.scale.setScalar(R * 7);
    this.aura.renderOrder = 10;
    this.aura.userData.noPrepass = true;
    this.group.add(this.aura);
    this.flareMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(2.2, 2.8, 3.4),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.flare = new THREE.Sprite(this.flareMat);
    this.flare.position.set(0, 6, 0);
    this.flare.scale.setScalar(R * 2.2);
    this.flare.renderOrder = 11;
    this.flare.userData.noPrepass = true;
    this.group.add(this.flare);

    // dynamic lights
    this.baseLight = new THREE.PointLight(new THREE.Color('#ffad66'), 0, R * 16, 2);
    this.baseLight.position.set(0, 10, 0);
    this.midLight = new THREE.PointLight(new THREE.Color('#ffe2b0'), 0, R * 26, 2);
    this.midLight.position.set(0, 130, 0);
    this.blueLight = new THREE.PointLight(new THREE.Color('#8fd8ff'), 0, R * 8, 2);
    this.blueLight.position.set(0, 16, 0);
    this.group.add(this.baseLight, this.midLight, this.blueLight);

    // embers rising through the exhaust
    const emberCount = 800;
    const eg = new THREE.BufferGeometry();
    const ePos = new Float32Array(emberCount * 3);
    const eSeed = new Float32Array(emberCount * 4);
    const eRand = new Float32Array(emberCount);
    const rnd1 = seeded(401);
    for (let i = 0; i < emberCount; i++) {
      eSeed[i * 4] = rnd1();
      eSeed[i * 4 + 1] = rnd1() * Math.PI * 2;
      eSeed[i * 4 + 2] = rnd1();
      eSeed[i * 4 + 3] = rnd1();
      eRand[i] = rnd1();
    }
    eg.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
    eg.setAttribute('aSeed', new THREE.BufferAttribute(eSeed, 4));
    eg.setAttribute('aRand', new THREE.BufferAttribute(eRand, 1));
    const emberMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.uTime,
        uPxScale: sharedPointUniforms.uPxScale,
        uFlame: this.uFlame,
        uRadius: { value: R },
        uHeight: { value: 110 },
      },
      vertexShader: EMBER_VERT,
      fragmentShader: EMBER_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.embers = new THREE.Points(eg, emberMat);
    this.embers.frustumCulled = false;
    this.embers.renderOrder = 13;
    this.embers.userData.noPrepass = true;
    this.embers.visible = false;
    this.group.add(this.embers);

    // radial snow / ice shards blown outward at ignition
    const blastCount = 520;
    const bg = new THREE.BufferGeometry();
    const bPos = new Float32Array(blastCount * 3);
    const bSeed = new Float32Array(blastCount * 4);
    const bRand = new Float32Array(blastCount);
    const rnd2 = seeded(733);
    for (let i = 0; i < blastCount; i++) {
      bSeed[i * 4] = rnd2();
      bSeed[i * 4 + 1] = rnd2() * Math.PI * 2;
      bSeed[i * 4 + 2] = rnd2();
      bSeed[i * 4 + 3] = rnd2();
      bRand[i] = rnd2();
    }
    bg.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    bg.setAttribute('aSeed', new THREE.BufferAttribute(bSeed, 4));
    bg.setAttribute('aRand', new THREE.BufferAttribute(bRand, 1));
    const blastMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.uTime,
        uPxScale: sharedPointUniforms.uPxScale,
        uBlast: this.uBlast,
        uRadius: { value: R },
      },
      vertexShader: BLAST_VERT,
      fragmentShader: BLAST_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.blast = new THREE.Points(bg, blastMat);
    this.blast.frustumCulled = false;
    this.blast.renderOrder = 13;
    this.blast.userData.noPrepass = true;
    this.blast.visible = false;
    this.group.add(this.blast);

    // warm steam venting around the ring during startup
    const steamCount = 320;
    const sg = new THREE.BufferGeometry();
    const sPos = new Float32Array(steamCount * 3);
    const sSeed = new Float32Array(steamCount * 4);
    const sRand = new Float32Array(steamCount);
    const rnd3 = seeded(977);
    for (let i = 0; i < steamCount; i++) {
      sSeed[i * 4] = rnd3();
      sSeed[i * 4 + 1] = rnd3() * Math.PI * 2;
      sSeed[i * 4 + 2] = rnd3();
      sSeed[i * 4 + 3] = rnd3();
      sRand[i] = rnd3();
    }
    sg.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    sg.setAttribute('aSeed', new THREE.BufferAttribute(sSeed, 4));
    sg.setAttribute('aRand', new THREE.BufferAttribute(sRand, 1));
    const steamMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.uTime,
        uPxScale: sharedPointUniforms.uPxScale,
        uSteam: this.uSteam,
        uRadius: { value: R },
      },
      vertexShader: STEAM_VERT,
      fragmentShader: STEAM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.steam = new THREE.Points(sg, steamMat);
    this.steam.frustumCulled = false;
    this.steam.renderOrder = 13;
    this.steam.userData.noPrepass = true;
    this.steam.visible = false;
    this.group.add(this.steam);
  }

  update(time: number, cycle: EngineCycle): void {
    const { heat, flame, blast, launch, steam } = cycle;
    this.uTime.value = time;
    this.uFlame.value = flame;
    this.uBlast.value = blast;
    this.uSteam.value = steam;

    const flamesOn = flame > 0.004;
    for (const s of this.shells) s.visible = flamesOn;
    this.embers.visible = flamesOn;
    const blastOn = blast > 0.012;
    this.blast.visible = blastOn;
    this.steam.visible = steam > 0.01;
    this.shock.visible = launch > 0.01;

    const flick = 1 + 0.05 * Math.sin(time * 23.0) * Math.sin(time * 9.1);
    this.uFlame.value = clamp01(flame * flick);

    // expanding shock ring
    const k = 1 - launch;
    this.shock.scale.setScalar(1 + k * 2.4);
    this.ringMat.opacity = launch * 0.65;

    // halos
    this.auraMat.opacity = clamp01(heat * 0.07 + flame * 0.075) * flick;
    this.auraMat.color.setRGB(1.35 + flame * 0.15, 0.52 + flame * 0.18, 0.16 + flame * 0.24);
    this.aura.scale.setScalar(this.radius * (3.6 + flame * 1.4));
    this.flareMat.opacity = flame * 0.45;
    this.flare.scale.setScalar(this.radius * (1.8 + flame * 1.0));

    // lights: preheat is orange-red, full burn washes to blue-white
    const warm = [1.0, 0.52, 0.22] as const;
    const cool = [0.82, 0.9, 1.0] as const;
    const mix = flame;
    this.baseLight.color.setRGB(warm[0] + (cool[0] - warm[0]) * mix, warm[1] + (cool[1] - warm[1]) * mix, warm[2] + (cool[2] - warm[2]) * mix);
    this.baseLight.intensity = heat * 2600 + flame * 6800;
    this.midLight.intensity = flame * 16000;
    this.blueLight.intensity = heat * 380 + flame * 1100;
    this.blueLight.color.setRGB(0.55 + flame * 0.25, 0.82 + flame * 0.08, 1.0);
  }
}
