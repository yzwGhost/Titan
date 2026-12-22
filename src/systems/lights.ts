import * as THREE from 'three';
import { CFG } from '../config';
import type { BeaconSpec } from '../world/types';
import type { EngineHandles } from '../world/engine';

const BEACON_STYLE: Record<BeaconSpec['group'], { base: [number, number, number]; period: number }> = {
  aviation: { base: [3.0, 0.45, 0.28], period: 1.7 },
  amber: { base: [3.2, 1.8, 0.3], period: 0.95 },
  hazard: { base: [3.0, 2.4, 0.3], period: 1.3 },
  core: { base: [0.8, 2.4, 4.2], period: 1.0 },
};

/** Grouped blinking lamps (aviation red, amber, hazard, core-synced blue). */
export class BeaconSystem {
  private groups = new Map<BeaconSpec['group'], { mat: THREE.MeshBasicMaterial; base: [number, number, number]; period: number }>();

  constructor(scene: THREE.Scene, specs: BeaconSpec[]) {
    const byGroup = new Map<BeaconSpec['group'], BeaconSpec[]>();
    for (const s of specs) {
      const arr = byGroup.get(s.group) ?? [];
      arr.push(s);
      byGroup.set(s.group, arr);
    }
    const geo = new THREE.SphereGeometry(0.27, 10, 7);
    for (const [group, list] of byGroup) {
      const style = BEACON_STYLE[group];
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(...style.base), toneMapped: false });
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      const m4 = new THREE.Matrix4();
      list.forEach((s, i) => {
        m4.makeTranslation(s.x, s.y, s.z);
        mesh.setMatrixAt(i, m4);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData.noPrepass = true;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.groups.set(group, { mat, base: style.base, period: style.period });
    }
  }

  update(time: number, coreEnv: number): void {
    for (const [group, g] of this.groups) {
      let level: number;
      if (group === 'core') {
        level = 0.07 + 0.93 * coreEnv;
      } else {
        const c = (((time % g.period) + g.period) % g.period) / g.period;
        if (group === 'hazard') {
          level = c < 0.12 || (c > 0.24 && c < 0.36) ? 1 : 0.05;
        } else {
          const duty = group === 'aviation' ? 0.28 : 0.5;
          level = c < duty ? 1 : 0.05;
        }
      }
      g.mat.color.setRGB(g.base[0] * level, g.base[1] * level, g.base[2] * level);
    }
  }
}

/** Core test cycle, pipe pulses, hoist and core light. */
export class CoreSystem {
  private coreLight: THREE.PointLight;
  private pulseSpeed: number[];

  constructor(
    scene: THREE.Scene,
    private readonly engine: EngineHandles,
  ) {
    this.coreLight = new THREE.PointLight(new THREE.Color('#86d8ff'), 0, 180, 2);
    this.coreLight.position.copy(engine.coreLightPos);
    this.coreLight.position.y = 74 * CFG.engine.scale;
    scene.add(this.coreLight);
    this.pulseSpeed = engine.pulseMats.map((p) => p.speed);
  }

  static envelope(time: number): number {
    const period = CFG.timing.corePeriod;
    const c = ((time % period) + period) % period;
    const ramp = 2.6;
    const hold = 5.4;
    const decay = 3.4;
    if (c < ramp) return THREE.MathUtils.smoothstep(c / ramp, 0, 1) * (1 + 0.08 * Math.sin(c * 5.0));
    if (c < ramp + hold) return 1 + 0.07 * Math.sin((c - ramp) * 4.2) + 0.03 * Math.sin((c - ramp) * 11.0);
    if (c < ramp + hold + decay) {
      const k = 1 - (c - ramp - hold) / decay;
      return k * k * (3 - 2 * k) * 0.8;
    }
    return 0;
  }

  update(time: number, dt: number): number {
    const env = CoreSystem.envelope(time);
    const e = this.engine;
    const wb = e.coreWallMat.userData.baseColor as [number, number, number];
    const bb = e.bladeMat.userData.baseColor as [number, number, number];
    const wallK = 0.55 + env * 0.8;
    e.coreWallMat.color.setRGB(wb[0] * wallK, wb[1] * wallK, wb[2] * wallK);
    const bladeK = 0.75 + env * 0.7;
    e.bladeMat.color.setRGB(bb[0] * bladeK, bb[1] * bladeK, bb[2] * bladeK);
    const flick = 0.94 + 0.06 * Math.sin(time * 9.3);
    e.haloMat.opacity = env * frac(0.3 * flick);
    this.coreLight.intensity = 40 + env * 650;
    // construction hoist shuttles between the collar and the crown
    e.hoistCage.position.y = 35 + 15 * Math.sin((time * Math.PI * 2) / 46 - Math.PI / 2);
    // pipeline pulses
    for (let i = 0; i < e.pulseMats.length; i++) {
      const map = e.pulseMats[i].mat.map;
      if (map) map.offset.y -= this.pulseSpeed[i] * dt;
    }
    return env;
  }
}

function frac(v: number): number {
  return v - Math.floor(v);
}
