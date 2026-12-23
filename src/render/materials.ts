import * as THREE from 'three';
import { CFG } from '../config';
import {
  createConcreteTexture,
  createCityFacadeTextures,
  createFacadeTextures,
  createGradientMap,
  createHazardTexture,
  createPanelTexture,
  createRoadTexture,
  createRockTexture,
  createSnowNormalMap,
  createSnowTexture,
} from './textures';

export interface ToonOptions {
  color: string;
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  normalScale?: number;
  gradientMap?: THREE.DataTexture;
  emissive?: string;
  emissiveMap?: THREE.Texture;
  emissiveIntensity?: number;
  env?: number;
  rim?: number;
  side?: THREE.Side;
}

export const toonShared = {
  uEnvTop: { value: new THREE.Color('#d6e6f4') },
  uEnvBottom: { value: new THREE.Color('#4e6274') },
  uRimColor: { value: new THREE.Color('#e8f4ff') },
};

const TOON_CACHE_KEY = 'diorama-toon-v4';

export function makeToon(opts: ToonOptions): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: new THREE.Color(opts.color),
    map: opts.map ?? null,
    normalMap: opts.normalMap ?? null,
    gradientMap: opts.gradientMap ?? null,
    emissive: new THREE.Color(opts.emissive ?? '#000000'),
    emissiveMap: opts.emissiveMap ?? null,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    side: opts.side ?? THREE.FrontSide,
  });
  if (opts.normalMap) {
    mat.normalScale.set(opts.normalScale ?? 0.5, opts.normalScale ?? 0.5);
  }
  const envStrength = opts.env ?? 0.06;
  const rimStrength = opts.rim ?? 0.18;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uEnvTop = toonShared.uEnvTop;
    shader.uniforms.uEnvBottom = toonShared.uEnvBottom;
    shader.uniforms.uRimColor = toonShared.uRimColor;
    shader.uniforms.uEnvStrength = { value: envStrength };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        /* glsl */ `
        uniform vec3 uEnvTop;
        uniform vec3 uEnvBottom;
        uniform vec3 uRimColor;
        uniform float uEnvStrength;
        uniform float uRimStrength;
        void main() {`,
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        /* glsl */ `
        vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
        {
          vec3 tN = normalize( normal );
          float tRim = pow( 1.0 - clamp( tN.z, 0.0, 1.0 ), 3.0 );
          vec3 tR = reflect( vec3( 0.0, 0.0, -1.0 ), tN );
          float tSky = smoothstep( -0.25, 0.8, tR.y );
          vec3 tEnv = mix( uEnvBottom, uEnvTop, tSky );
          float tBand = smoothstep( 0.72, 0.8, tSky ) * smoothstep( 0.25, 0.65, tR.z );
          outgoingLight += tEnv * uEnvStrength * ( 1.0 + tBand * 0.9 );
          outgoingLight += uRimColor * tRim * uRimStrength;
        }`,
      );
  };
  mat.customProgramCacheKey = () => TOON_CACHE_KEY;
  return mat;
}

function glow(r: number, g: number, b: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false });
  m.userData.baseColor = [r, g, b];
  return m;
}

export interface MaterialLib {
  snow: THREE.MeshToonMaterial;
  snowShade: THREE.MeshToonMaterial;
  ice: THREE.MeshToonMaterial;
  frozenSoil: THREE.MeshToonMaterial;
  soilDark: THREE.MeshToonMaterial;
  gravel: THREE.MeshToonMaterial;
  weatheredRock: THREE.MeshToonMaterial;
  bedrock: THREE.MeshToonMaterial;
  rockLoose: THREE.MeshToonMaterial;
  concrete: THREE.MeshToonMaterial;
  concreteDark: THREE.MeshToonMaterial;
  concreteWet: THREE.MeshToonMaterial;
  concreteBack: THREE.MeshToonMaterial;
  panel: THREE.MeshToonMaterial;
  steel: THREE.MeshToonMaterial;
  steelDark: THREE.MeshToonMaterial;
  steelLight: THREE.MeshToonMaterial;
  steelBlue: THREE.MeshToonMaterial;
  steelBlueBack: THREE.MeshToonMaterial;
  petal: THREE.MeshToonMaterial;
  column: THREE.MeshToonMaterial;
  armor: THREE.MeshToonMaterial;
  armorBack: THREE.MeshToonMaterial;
  hub: THREE.MeshToonMaterial;
  hubBack: THREE.MeshToonMaterial;
  olive: THREE.MeshToonMaterial;
  chrome: THREE.MeshToonMaterial;
  nozzle: THREE.MeshToonMaterial;
  trim: THREE.MeshToonMaterial;
  rust: THREE.MeshToonMaterial;
  yellow: THREE.MeshToonMaterial;
  orange: THREE.MeshToonMaterial;
  red: THREE.MeshToonMaterial;
  white: THREE.MeshToonMaterial;
  road: THREE.MeshToonMaterial;
  rut: THREE.MeshToonMaterial;
  rubber: THREE.MeshToonMaterial;
  glass: THREE.MeshToonMaterial;
  hazard: THREE.MeshToonMaterial;
  cable: THREE.MeshToonMaterial;
  dark: THREE.MeshToonMaterial;
  facadeA: THREE.MeshToonMaterial;
  facadeB: THREE.MeshToonMaterial;
  facadeC: THREE.MeshToonMaterial;
  cityA: THREE.MeshToonMaterial;
  cityB: THREE.MeshToonMaterial;
  cityC: THREE.MeshToonMaterial;
  coreGlow: THREE.MeshBasicMaterial;
  bladeGlow: THREE.MeshBasicMaterial;
  energyWindow: THREE.MeshBasicMaterial;
  warmWindow: THREE.MeshBasicMaterial;
  warmLamp: THREE.MeshBasicMaterial;
  blueLamp: THREE.MeshBasicMaterial;
  redLamp: THREE.MeshBasicMaterial;
  amberLamp: THREE.MeshBasicMaterial;
  gradientMap: THREE.DataTexture;
}

/** Builds a small procedural environment map for metal reflections. */
function buildEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(50, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize( position );
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        float h = clamp( vDir.y * 0.5 + 0.5, 0.0, 1.0 );
        vec3 sky = mix( vec3(0.62, 0.72, 0.82 ), vec3(0.92, 0.97, 1.0 ), smoothstep( 0.45, 1.0, h ) );
        vec3 c = mix( vec3( 0.33, 0.4, 0.47 ), sky, smoothstep( 0.35, 0.55, h ) );
        float sun = pow( max( dot( normalize( vDir ), normalize( vec3( -0.45, 0.72, 0.52 ) ) ), 0.0 ), 18.0 );
        c += vec3( 1.0, 0.88, 0.72 ) * sun * 1.6;
        gl_FragColor = vec4( c, 1.0 );
      }`,
  });
  envScene.add(new THREE.Mesh(geo, mat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.02);
  pmrem.dispose();
  geo.dispose();
  mat.dispose();
  return rt.texture;
}

export function createMaterials(renderer: THREE.WebGLRenderer): MaterialLib {
  const gm = createGradientMap();
  const snowTex = createSnowTexture();
  snowTex.repeat.set(5, 5);
  const snowNormal = createSnowNormalMap();
  snowNormal.repeat.set(10, 10);
  const concreteTex = createConcreteTexture(3, 0.14, true);
  const concreteDarkTex = createConcreteTexture(9, 0.18, true);
  const rockTex = createRockTexture(11);
  const rockTex2 = createRockTexture(23);
  const panelTex = createPanelTexture();
  const hazardTex = createHazardTexture();
  const roadTex = createRoadTexture();
  const facA = createFacadeTextures(3, 0.5, '#9aa4ab');
  const facB = createFacadeTextures(8, 0.42, '#8794a0');
  const facC = createFacadeTextures(15, 0.62, '#a8b0b4');
  const cityTexA = createCityFacadeTextures(31, 0.36, '#334853');
  const cityTexB = createCityFacadeTextures(37, 0.27, '#2a3f4a');
  const cityTexC = createCityFacadeTextures(43, 0.45, '#3c515d');
  buildEnvironment(renderer);
  const T = (o: ToonOptions) => makeToon({ gradientMap: gm, ...o });

  return {
    snow: T({ color: '#dde8ef', map: snowTex, normalMap: snowNormal, normalScale: 0.55, env: 0.08, rim: 0.2 }),
    snowShade: T({ color: '#b9cbda', map: snowTex, normalMap: snowNormal, normalScale: 0.4, env: 0.05, rim: 0.15 }),
    ice: T({ color: CFG.colors.ice, env: 0.45, rim: 0.55, emissive: '#16323f', emissiveIntensity: 0.3 }),
    frozenSoil: T({ color: '#6d665d', map: concreteDarkTex, env: 0.03, rim: 0.08 }),
    soilDark: T({ color: '#53575b', map: concreteDarkTex, env: 0.02, rim: 0.06 }),
    gravel: T({ color: '#99958b', map: concreteTex, env: 0.03, rim: 0.08 }),
    weatheredRock: T({ color: '#838c93', map: rockTex, env: 0.04, rim: 0.1 }),
    bedrock: T({ color: '#4b5865', map: rockTex2, env: 0.06, rim: 0.12 }),
    rockLoose: T({ color: '#5c6771', map: rockTex, env: 0.05, rim: 0.14 }),
    concrete: T({ color: '#b2b9be', map: concreteTex, env: 0.04, rim: 0.12 }),
    concreteDark: T({ color: '#7c858c', map: concreteDarkTex, env: 0.04, rim: 0.12 }),
    concreteWet: T({ color: '#68737c', map: concreteDarkTex, env: 0.1, rim: 0.15 }),
    concreteBack: T({ color: '#77828b', map: concreteDarkTex, env: 0.04, rim: 0.1, side: THREE.DoubleSide }),
    panel: T({ color: '#7c8790', map: panelTex, env: 0.32, rim: 0.3 }),
    steel: T({ color: CFG.colors.steel, env: 0.38, rim: 0.35 }),
    steelDark: T({ color: CFG.colors.steelDark, env: 0.3, rim: 0.28 }),
    steelLight: T({ color: CFG.colors.steelLight, env: 0.45, rim: 0.4 }),
    steelBlue: T({ color: '#5a7084', env: 0.35, rim: 0.35 }),
    steelBlueBack: T({ color: '#5a7084', env: 0.35, rim: 0.35, side: THREE.DoubleSide }),
    petal: T({ color: '#8a9aa9', map: panelTex, env: 0.38, rim: 0.4, side: THREE.DoubleSide }),
    column: T({ color: '#8b959d', map: panelTex, env: 0.4, rim: 0.4 }),
    armor: T({ color: '#8b959d', map: panelTex, env: 0.34, rim: 0.36 }),
    armorBack: T({ color: '#8b959d', map: panelTex, env: 0.34, rim: 0.36, side: THREE.DoubleSide }),
    hub: T({ color: '#364652', map: panelTex, env: 0.12, rim: 0.16 }),
    hubBack: T({ color: '#364652', map: panelTex, env: 0.12, rim: 0.16, side: THREE.DoubleSide }),
    olive: T({ color: '#6b7a58', map: panelTex, env: 0.16, rim: 0.2 }),
    chrome: T({ color: '#c9d0d6', env: 0.85, rim: 0.75 }),
    nozzle: T({ color: '#4b4a47', map: panelTex, env: 0.18, rim: 0.2 }),
    trim: T({ color: '#75857b', map: panelTex, env: 0.28, rim: 0.28 }),
    rust: T({ color: '#8a5c40', map: concreteDarkTex, env: 0.12, rim: 0.18 }),
    yellow: T({ color: CFG.colors.yellow, env: 0.18, rim: 0.22 }),
    orange: T({ color: CFG.colors.orange, env: 0.2, rim: 0.24 }),
    red: T({ color: '#b64230', env: 0.2, rim: 0.22 }),
    white: T({ color: '#e6ebee', env: 0.1, rim: 0.18 }),
    road: T({ color: '#5d6a75', map: roadTex, env: 0.06, rim: 0.1 }),
    rut: T({ color: '#3e4b56', map: roadTex, env: 0.05, rim: 0.08 }),
    rubber: T({ color: '#23282d', env: 0.08, rim: 0.12 }),
    glass: T({ color: '#263945', env: 0.95, rim: 0.85, emissive: '#122631', emissiveIntensity: 0.5 }),
    hazard: T({ color: '#ffffff', map: hazardTex, env: 0.1, rim: 0.15, side: THREE.DoubleSide }),
    cable: T({ color: '#2f363c', env: 0.12, rim: 0.15 }),
    dark: T({ color: '#1d2328', env: 0.05, rim: 0.08 }),
    facadeA: T({ color: '#ffffff', map: facA.map, emissive: CFG.colors.warm, emissiveMap: facA.emissiveMap, emissiveIntensity: 2.0, env: 0.05, rim: 0.1 }),
    facadeB: T({ color: '#ffffff', map: facB.map, emissive: CFG.colors.warm, emissiveMap: facB.emissiveMap, emissiveIntensity: 1.8, env: 0.05, rim: 0.1 }),
    facadeC: T({ color: '#ffffff', map: facC.map, emissive: CFG.colors.warm, emissiveMap: facC.emissiveMap, emissiveIntensity: 2.2, env: 0.05, rim: 0.1 }),
    cityA: T({ color: '#ffffff', map: cityTexA.map, emissive: '#ffc078', emissiveMap: cityTexA.emissiveMap, emissiveIntensity: 1.0, env: 0.08, rim: 0.16 }),
    cityB: T({ color: '#ffffff', map: cityTexB.map, emissive: '#ffc078', emissiveMap: cityTexB.emissiveMap, emissiveIntensity: 0.85, env: 0.08, rim: 0.16 }),
    cityC: T({ color: '#ffffff', map: cityTexC.map, emissive: '#ffc078', emissiveMap: cityTexC.emissiveMap, emissiveIntensity: 1.15, env: 0.08, rim: 0.16 }),
    coreGlow: glow(0.55, 1.35, 1.95),
    bladeGlow: glow(0.9, 1.5, 1.95),
    energyWindow: glow(0.4, 1.0, 1.55),
    warmWindow: glow(1.5, 0.85, 0.42),
    warmLamp: glow(1.8, 1.05, 0.5),
    blueLamp: glow(0.45, 1.25, 2.1),
    redLamp: glow(2.0, 0.3, 0.2),
    amberLamp: glow(2.0, 1.15, 0.22),
    gradientMap: gm,
  };
}
