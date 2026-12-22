import * as THREE from 'three';
import { CFG } from '../config';
import { CRANE_SLOTS, type EngineHandles } from '../world/engine';
import type { MaterialLib } from '../render/materials';
import { createRobotArm, createTowerCrane, type CrawlerRig, type GantryRig, type RobotArmRig, type TowerCraneRig } from '../world/machines';
import type { SiteHandles } from '../world/site';
import type { SparkEmitter } from './particles';

const DEG = THREE.MathUtils.degToRad;
const TAU = Math.PI * 2;

function fract(x: number): number {
  return x - Math.floor(x);
}

/** Smooth ease-in-out (quintic smootherstep). */
function ease(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function seg(u: number, a: number, b: number): number {
  return ease((u - a) / (b - a));
}

/** Piecewise crane cycle: hold → slew out → lower → hold → raise → slew back → hold. */
function craneCycle(u: number, restT: number, workT: number, restL: number, workL: number): { k: number; t: number; l: number; busy: boolean } {
  if (u < 0.08) return { k: 0, t: restT, l: restL, busy: false };
  if (u < 0.30) {
    const p = seg(u, 0.08, 0.30);
    return { k: p, t: restT + (workT - restT) * p, l: restL, busy: true };
  }
  if (u < 0.48) {
    const p = seg(u, 0.30, 0.48);
    return { k: 1, t: workT, l: restL + (workL - restL) * p, busy: true };
  }
  if (u < 0.56) return { k: 1, t: workT, l: workL, busy: true };
  if (u < 0.72) {
    const p = seg(u, 0.56, 0.72);
    return { k: 1, t: workT, l: workL + (restL - workL) * p, busy: true };
  }
  if (u < 0.94) {
    const p = seg(u, 0.72, 0.94);
    return { k: 1 - p, t: workT + (restT - workT) * p, l: restL, busy: true };
  }
  return { k: 0, t: restT, l: restL, busy: false };
}

interface CraneAnim {
  rig: TowerCraneRig;
  restYaw: number;
  workYaw: number;
  restT: number;
  workT: number;
  restL: number;
  workL: number;
  period: number;
  phase: number;
  sway: number;
}

export class CraneSystem {
  private anims: CraneAnim[] = [];
  private robots: RobotArmRig[] = [];
  private gantryZone: SiteHandles['gantryZone'];
  private crawlerZone: SiteHandles['crawlerZone'];

  constructor(
    scene: THREE.Scene,
    m: MaterialLib,
    private readonly site: SiteHandles,
    engine: EngineHandles,
    sparkEmitters: SparkEmitter[],
  ) {
    this.gantryZone = site.gantryZone;
    this.crawlerZone = site.crawlerZone;
    const gantry: GantryRig = site.gantry;
    const crawler: CrawlerRig = site.crawler;

    CRANE_SLOTS.forEach((slot, i) => {
      const S = CFG.engine.scale;
      const color = i === 2 ? 'yellow' : i === 1 ? 'white' : 'yellow';
      const rig = createTowerCrane(m, { height: slot.height, jib: slot.jib, kind: slot.kind, color, loadScale: S });
      const x = Math.sin(slot.azimuth) * slot.radius;
      const z = Math.cos(slot.azimuth) * slot.radius;
      rig.group.position.set(x, 0.82, z);
      rig.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      scene.add(rig.group);
      const isPlate = slot.kind === 'plate';
      const period = isPlate ? 110 : slot.kind === 'steel' ? 96 : slot.kind === 'bucket' ? 84 : 104;
      const restYaw = slot.azimuth + (i % 2 === 0 ? 0.65 : -0.6);
      const anim: CraneAnim = {
        rig,
        restYaw,
        workYaw: slot.azimuth + Math.PI,
        restT: isPlate ? 6 : 8,
        workT: isPlate ? slot.radius - 26.9 * S : Math.min(slot.jib - 5, 31 + i * 1.2),
        restL: isPlate ? 2.5 : 4,
        workL: isPlate ? slot.height - 1.83 - 67.6 * S : 12 + i * 0.6,
        period,
        phase: slot.phase,
        sway: 0.7 + i * 0.13,
      };
      this.anims.push(anim);

      if (isPlate) {
        // welding sparks while the crown plate is being fitted
        sparkEmitters.push({
          getPos(out) {
            out.copy(engine.liftSeat);
            out.y += 6.5 * S;
          },
          period,
          phase: period * (slot.phase - 0.5),
          burst: 56,
          spread: 2.6,
          speed: 8.5,
          life: 1.35,
        });
      }
    });

    // gantry & crawler poses are driven here
    void gantry;
    void crawler;

    // a third welding robot on the engine collar facing the gap
    const collarRobot = createRobotArm(m);
    const a = DEG(168);
    const RS = CFG.engine.scale;
    collarRobot.group.position.set(Math.sin(a) * 32.2 * RS, 46.02 * RS, Math.cos(a) * 32.2 * RS);
    collarRobot.group.rotation.y = a + Math.PI;
    collarRobot.group.scale.setScalar(0.85 * RS);
    scene.add(collarRobot.group);
    this.robots.push(collarRobot, ...site.robots);

    this.robots.forEach((rig, i) => {
      rig.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      const period = 9.5 + (i % 3) * 2.3;
      sparkEmitters.push({
        getPos(out) {
          rig.tip.getWorldPosition(out);
        },
        period,
        phase: i * 2.7 + 1.2,
        burst: 20,
        spread: 0.55,
        speed: 4.8,
        life: 0.85,
      });
    });
  }

  update(time: number): void {
    for (const c of this.anims) {
      const u = fract(time / c.period + c.phase);
      const p = craneCycle(u, c.restT, c.workT, c.restL, c.workL);
      const yaw = c.restYaw + (c.workYaw - c.restYaw) * p.k;
      c.rig.slew.rotation.y = yaw;
      c.rig.trolley.position.z = p.t;
      c.rig.cable.scale.y = p.l;
      c.rig.hook.position.y = -p.l;
      c.rig.hook.rotation.x = Math.sin(time * 0.8 + c.phase * 6) * 0.009 * c.sway;
      c.rig.hook.rotation.z = Math.cos(time * 0.66 + c.phase * 5) * 0.007 * c.sway;
    }

    // gantry crane: slow traverse with a periodic hoist
    const g = this.site.gantry;
    const gx = Math.sin((time * TAU) / 92) * (g.railHalf - 3.6);
    g.bridge.position.x = gx;
    g.trolley.position.z = Math.sin((time * TAU) / 58 + 0.7) * 5.4;
    const gL = 8.5 + 3.6 * (0.5 - 0.5 * Math.cos((time * TAU) / 46));
    g.cable.scale.y = gL;
    g.hook.position.y = -gL;
    g.hook.rotation.x = Math.sin(time * 0.9) * 0.012;
    g.hook.rotation.z = Math.cos(time * 0.7) * 0.01;

    // crawler crane: luffing boom + hoist
    const cr = this.site.crawler;
    cr.boom.rotation.x = 0.6 + 0.09 * Math.sin((time * TAU) / 76);
    cr.boom.rotation.z = 0.03 * Math.sin((time * TAU) / 93 + 1.1);
    const cL = 17 + 7.5 * (0.5 + 0.5 * Math.sin((time * TAU) / 52 + 1.3));
    cr.cable.scale.y = cL;
    cr.hook.position.y = cr.boomLength - cL;
    cr.hook.rotation.z = Math.sin(time * 0.75) * 0.012;

    // welding robots: gentle reach / touch / retract loops
    this.robots.forEach((rig, i) => {
      const t = time * 0.62 + i * 1.9;
      rig.turret.rotation.y = Math.sin(t * 0.55) * 0.42 + Math.sin(t * 0.21 + 1.0) * 0.18;
      rig.shoulder.rotation.x = 0.34 + 0.22 * Math.sin(t) + 0.06 * Math.sin(t * 2.7);
      rig.elbow.rotation.x = -0.82 + 0.3 * Math.sin(t * 1.2 + 0.8);
    });
  }
}
