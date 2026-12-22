import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';

/** Renders view-space normals + depth of the solid scene into its own target. */
export class DepthNormalPass extends Pass {
  readonly target: THREE.WebGLRenderTarget;
  readonly normalMaterial = new THREE.MeshNormalMaterial({ side: THREE.FrontSide });
  excluded: THREE.Object3D[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {
    super();
    this.needsSwap = false;
    this.target = new THREE.WebGLRenderTarget(2, 2, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.target.texture.name = 'diorama.normal';
    this.target.texture.colorSpace = THREE.NoColorSpace;
    this.target.depthTexture = new THREE.DepthTexture(2, 2);
    this.target.depthTexture.minFilter = THREE.NearestFilter;
    this.target.depthTexture.magFilter = THREE.NearestFilter;
    this.target.depthTexture.format = THREE.DepthFormat;
    this.target.depthTexture.type = THREE.UnsignedIntType;
  }

  override setSize(width: number, height: number): void {
    this.target.setSize(Math.max(2, width), Math.max(2, height));
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, _read: THREE.WebGLRenderTarget): void {
    const scene = this.scene;
    const camera = this.camera;
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevBg = scene.background;
    const prevFog = scene.fog;
    const prevOverride = scene.overrideMaterial;
    const saved = this.excluded.map((o) => o.visible);

    scene.background = null;
    scene.fog = null;
    scene.overrideMaterial = this.normalMaterial;
    for (const o of this.excluded) o.visible = false;

    renderer.autoClear = true;
    renderer.setRenderTarget(this.target);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    for (let i = 0; i < this.excluded.length; i++) this.excluded[i].visible = saved[i];
    scene.overrideMaterial = prevOverride;
    scene.background = prevBg;
    scene.fog = prevFog;
    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
  }

  override dispose(): void {
    this.target.dispose();
    this.normalMaterial.dispose();
  }
}

const FS_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  }
`;

const SSAO_SHADER = {
  name: 'DioramaSSAO',
  uniforms: {
    tDiffuse: { value: null },
    tNormal: { value: null },
    tDepth: { value: null },
    uProj: { value: new THREE.Matrix4() },
    uProjInv: { value: new THREE.Matrix4() },
    uRes: { value: new THREE.Vector2(2, 2) },
    uRadius: { value: 2.6 },
    uIntensity: { value: 1.25 },
    uBias: { value: 0.1 },
    uStrength: { value: 0.72 },
  },
  vertexShader: FS_VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tNormal;
    uniform sampler2D tDepth;
    uniform mat4 uProj;
    uniform mat4 uProjInv;
    uniform vec2 uRes;
    uniform float uRadius;
    uniform float uIntensity;
    uniform float uBias;
    uniform float uStrength;
    varying vec2 vUv;

    vec3 viewPos( vec2 uv, float d ) {
      vec4 clip = vec4( uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 );
      vec4 v = uProjInv * clip;
      return v.xyz / v.w;
    }
    float hash( vec2 p ) {
      return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
    }

    void main() {
      vec4 base = texture2D( tDiffuse, vUv );
      float d0 = texture2D( tDepth, vUv ).x;
      if ( d0 >= 0.99999 ) {
        gl_FragColor = base;
        return;
      }
      vec3 p0 = viewPos( vUv, d0 );
      vec3 n = normalize( texture2D( tNormal, vUv ).xyz * 2.0 - 1.0 );
      float rnd = hash( gl_FragCoord.xy );
      vec3 up = abs( n.z ) < 0.95 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
      vec3 T = normalize( cross( up, n ) );
      vec3 B = cross( n, T );

      float occ = 0.0;
      const int SAMPLES = 12;
      for ( int i = 0; i < SAMPLES; i ++ ) {
        float fi = float( i );
        float ang = rnd * 6.2831853 + fi * 2.3999632;
        float rad = sqrt( ( fi + 0.5 ) / float( SAMPLES ) );
        float z = sqrt( max( 0.0, 1.0 - rad * rad ) );
        vec3 k = T * ( cos( ang ) * rad ) + B * ( sin( ang ) * rad ) + n * z;
        float jitter = hash( gl_FragCoord.xy + fi * 7.31 );
        float scale = mix( 0.4, 1.35, jitter );
        vec3 sp = p0 + k * uRadius * scale;
        vec4 clip = uProj * vec4( sp, 1.0 );
        vec2 suv = clip.xy / clip.w * 0.5 + 0.5;
        if ( suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0 ) continue;
        float sd = texture2D( tDepth, suv ).x;
        if ( sd >= 0.99999 ) continue;
        vec3 gp = viewPos( suv, sd );
        float range = smoothstep( 0.0, 1.0, uRadius * scale / max( abs( p0.z - gp.z ), 0.0001 ) );
        float blocked = gp.z >= sp.z + uBias ? 1.0 : 0.0;
        occ += blocked * range;
      }
      float ao = clamp( 1.0 - ( occ / float( SAMPLES ) ) * uIntensity, 0.0, 1.0 );
      ao = mix( 1.0, ao, uStrength );
      gl_FragColor = vec4( base.rgb * ao, base.a );
    }
  `,
};

const INK_SHADER = {
  name: 'DioramaInk',
  uniforms: {
    tDiffuse: { value: null },
    tNormal: { value: null },
    tDepth: { value: null },
    uProjInv: { value: new THREE.Matrix4() },
    uRes: { value: new THREE.Vector2(2, 2) },
    uStrength: { value: 0.58 },
    uInkColor: { value: new THREE.Color('#1c2933') },
  },
  vertexShader: FS_VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tNormal;
    uniform sampler2D tDepth;
    uniform mat4 uProjInv;
    uniform vec2 uRes;
    uniform float uStrength;
    uniform vec3 uInkColor;
    varying vec2 vUv;

    vec3 viewPos( vec2 uv, float d ) {
      vec4 clip = vec4( uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 );
      vec4 v = uProjInv * clip;
      return v.xyz / v.w;
    }

    void main() {
      vec4 base = texture2D( tDiffuse, vUv );
      float d0 = texture2D( tDepth, vUv ).x;
      if ( d0 >= 0.99999 ) {
        gl_FragColor = base;
        return;
      }
      vec3 p0 = viewPos( vUv, d0 );
      vec3 n0 = normalize( texture2D( tNormal, vUv ).xyz * 2.0 - 1.0 );
      vec2 px = 1.0 / uRes;
      float edge = 0.0;
      for ( int i = 0; i < 4; i ++ ) {
        vec2 o = ( i == 0 ) ? vec2( px.x, 0.0 ) : ( i == 1 ) ? vec2( -px.x, 0.0 ) : ( i == 2 ) ? vec2( 0.0, px.y ) : vec2( 0.0, -px.y );
        vec2 uv1 = vUv + o * 1.15;
        float d1 = texture2D( tDepth, uv1 ).x;
        if ( d1 >= 0.99999 ) {
          edge = 1.0;
          continue;
        }
        vec3 n1 = normalize( texture2D( tNormal, uv1 ).xyz * 2.0 - 1.0 );
        vec3 p1 = viewPos( uv1, d1 );
        float nd = 1.0 - clamp( dot( n0, n1 ), 0.0, 1.0 );
        float rel = abs( p1.z - p0.z ) / max( abs( p0.z ), 1.0 );
        float ne = smoothstep( 0.25, 0.6, nd );
        float de = smoothstep( 0.004, 0.011, rel );
        edge = max( edge, max( ne, de ) );
      }
      edge *= mix( 1.0, 0.55, smoothstep( 380.0, 700.0, abs( p0.z ) ) );
      vec3 col = mix( base.rgb, uInkColor, clamp( edge, 0.0, 1.0 ) * uStrength );
      gl_FragColor = vec4( col, base.a );
    }
  `,
};

export interface PostPipeline {
  composer: EffectComposer;
  depthPass: DepthNormalPass;
  ssaoPass: ShaderPass;
  inkPass: ShaderPass;
  bloomPass: UnrealBloomPass;
  setExcluded(objects: THREE.Object3D[]): void;
  resize(width: number, height: number, pixelRatio: number): void;
  setAOEnabled(on: boolean): void;
}

export function createPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  pixelRatio: number,
): PostPipeline {
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);

  composer.addPass(new RenderPass(scene, camera));

  const depthPass = new DepthNormalPass(scene, camera);
  composer.addPass(depthPass);

  const ssaoPass = new ShaderPass(SSAO_SHADER);
  ssaoPass.uniforms.uProj.value = camera.projectionMatrix;
  ssaoPass.uniforms.uProjInv.value = camera.projectionMatrixInverse;
  ssaoPass.uniforms.tNormal.value = depthPass.target.texture;
  ssaoPass.uniforms.tDepth.value = depthPass.target.depthTexture;
  ssaoPass.uniforms.uRes.value.set(width * pixelRatio, height * pixelRatio);
  composer.addPass(ssaoPass);

  const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.24, 0.5, 1.1);
  composer.addPass(bloomPass);

  const inkPass = new ShaderPass(INK_SHADER);
  inkPass.uniforms.uProjInv.value = camera.projectionMatrixInverse;
  inkPass.uniforms.tNormal.value = depthPass.target.texture;
  inkPass.uniforms.tDepth.value = depthPass.target.depthTexture;
  inkPass.uniforms.uRes.value.set(width * pixelRatio, height * pixelRatio);
  composer.addPass(inkPass);

  composer.addPass(new OutputPass());
  composer.addPass(new SMAAPass());

  return {
    composer,
    depthPass,
    ssaoPass,
    inkPass,
    bloomPass,
    setExcluded(objects: THREE.Object3D[]) {
      depthPass.excluded = objects;
    },
    resize(w: number, h: number, pr: number) {
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      ssaoPass.uniforms.uRes.value.set(w * pr, h * pr);
      inkPass.uniforms.uRes.value.set(w * pr, h * pr);
    },
    setAOEnabled(on: boolean) {
      ssaoPass.enabled = on;
    },
  };
}
