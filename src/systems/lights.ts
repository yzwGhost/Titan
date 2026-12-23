import * as THREE from 'three';
import type { BeaconSpec } from '../world/types';
import type { EngineHandles } from '../world/engine';
import { FlameSystem, sampleEngineCycle } from './flame';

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

/** Periodic engine startup: burner heat, crown wall glow, hoist, pipe pulses and the flame column. */
export class CoreSystem {
  private coreLight: THREE.PointLight;
  private pulseSpeed: number[];
  private flame: FlameSystem;
  private ember: [number, number, number];
  private hot: [number, number, number];
  private bladeBase: [number, number, number];

  constructor(
    scene: THREE.Scene,
    private readonly engine: EngineHandles,
  ) {
    this.coreLight = new THREE.PointLight(new THREE.Color('#9fdcff'), 0, 140, 2);
    this.coreLight.position.copy(engine.coreLightPos);
    scene.add(this.coreLight);
    this.flame = new FlameSystem(scene, engine);
    this.pulseSpeed = engine.pulseMats.map((p) => p.speed);
    this.ember = (engine.burnerMat.userData.ember as [number, number, number]) ?? [1.15, 0.18, 0.04];
    this.hot = (engine.burnerMat.userData.hot as [number, number, number]) ?? [2.0, 2.5, 3.3];
    this.bladeBase = (engine.bladeMat.userData.baseColor as [number, number, number]) ?? [0.95, 1.55, 2.1];
  }

  update(time: number, dt: number): number {
    const cycle = sampleEngineCycle(time);
    const e = this.engine;
    const flick = 0.94 + 0.06 * Math.sin(time * 15.7) * Math.sin(time * 6.3 + 1.1);
    const heatK = Math.min(1, cycle.heat);

    // burner bores: red ember at rest, searing blue-white at full heat
    const kB = (0.55 + 0.45 * heatK) * flick;
    e.burnerMat.color.setRGB(
      (this.ember[0] + (this.hot[0] - this.ember[0]) * heatK) * kB,
      (this.ember[1] + (this.hot[1] - this.ember[1]) * heatK) * kB,
      (this.ember[2] + (this.hot[2] - this.ember[2]) * heatK) * kB,
    );

    // crown inner wall heat sheet: orange during preheat, blue-white during the burn
    e.wallGlowMat.opacity = Math.min(1, cycle.heat * (0.42 + 0.18 * flick) + cycle.flame * 0.16);
    e.wallGlowMat.color.setRGB(
      1.65 + (0.85 - 1.65) * cycle.flame,
      0.62 + (1.1 - 0.62) * cycle.flame,
      0.24 + (1.7 - 0.24) * cycle.flame,
    );

    // hub rings and accent lights
    const bk = 0.16 + heatK * 0.75 + cycle.flame * 0.45;
    e.bladeMat.color.setRGB(
      this.bladeBase[0] * bk * flick,
      this.bladeBase[1] * bk * flick,
      this.bladeBase[2] * bk * flick,
    );

    // blue-white core light washes warm then cold with the flame
    this.coreLight.color.setRGB(1.0 - 0.35 * cycle.flame, 0.72 + 0.1 * cycle.flame, 0.5 + 0.45 * cycle.flame);
    this.coreLight.intensity = cycle.heat * 150 + cycle.flame * 430;

    // construction hoist shuttles along the mid drum between shoulder and collar
    e.hoistCage.position.y = 22.3 + 0.55 * Math.sin((time * Math.PI * 2) / 46 - Math.PI / 2);

    // pipeline pulse speed picks up while the engine is running
    const pulseK = 1 + cycle.heat * 1.6 + cycle.flame * 1.2;
    for (let i = 0; i < e.pulseMats.length; i++) {
      const map = e.pulseMats[i].mat.map;
      if (map) map.offset.y -= this.pulseSpeed[i] * dt * pulseK;
    }

    this.flame.update(time, cycle);
    return Math.max(cycle.heat, cycle.flame * 0.8);
  }
}
