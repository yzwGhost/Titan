import './style.css';
import * as THREE from 'three';
import { CFG } from './config';
import { Stage } from './core/Stage';
import { createMaterials } from './render/materials';
import { Batcher } from './world/Batcher';
import { buildBase } from './world/base';
import { buildEngine } from './world/engine';
import { buildSite } from './world/site';
import {
  SnowSystem,
  WindSystem,
  SteamSystem,
  SparkSystem,
  GlowPoints,
  fixedEmitter,
  sharedPointUniforms,
  gustEnvelope,
  type SparkEmitter,
} from './systems/particles';
import { BeaconSystem, CoreSystem } from './systems/lights';
import { CraneSystem } from './systems/cranes';
import { TrafficSystem, WorkerSystem } from './systems/traffic';

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
  const stage = new Stage(canvas);
  // hidden QA views (no UI): ?view=cutaway | engine | top
  const params = new URLSearchParams(location.search);
  const t0 = Number.parseFloat(params.get('t0') ?? '0') || 0;
  {
    const view = params.get('view');
    const D = THREE.MathUtils.degToRad;
    if (view === 'cutaway') stage.rig.setView(D(20), D(16), 122, [12, -14, 120]);
    else if (view === 'engine') stage.rig.setView(D(45), D(26), 165, [0, 32, 0]);
    else if (view === 'top') stage.rig.setView(D(45), D(80), 470, [0, 0, 0]);
    else if (view === 'front') stage.rig.setView(D(0), D(12), 150, [0, -8, 112]);
    else if (view === 'gap') stage.rig.setView(D(215), D(26), 100, [-6, 46, -14]);
    else if (view === 'back') stage.rig.setView(D(225), D(30), 400, [0, 0, 0]);
    else if (view === 'crown') stage.rig.setView(D(35), D(52), 82, [0, 49, 0]);
    else {
      // fit the full square base on narrower viewports by pulling the camera back a little
      const aspect = Math.max(0.6, window.innerWidth / Math.max(1, window.innerHeight));
      const fit = Math.max(1, Math.min(1.65, 1.6 / aspect));
      stage.rig.radius = CFG.camera.radius * fit;
      stage.rig.radiusGoal = stage.rig.radius;
      stage.setViewShift(0.2);
    }
  }
  const mats = createMaterials(stage.renderer);
  const batcher = new Batcher();

  // ---- static world ----
  const base = buildBase(batcher, mats);
  const engine = buildEngine(batcher, mats, stage.scene);
  const site = buildSite(batcher, mats, stage.scene);
  batcher.finalize(stage.scene);

  // warm practical lights (zone centres)
  for (const wl of site.warmLights) stage.addWarmLight(wl.x, wl.y, wl.z, wl.intensity, wl.distance);

  // ---- dynamic systems ----
  const sparkEmitters: SparkEmitter[] = site.sparks.map((s) => fixedEmitter(s));
  // welding sparks at three fixed-column joints
  for (const [deg, period, phase] of [
    [45, 14, 0.4],
    [135, 17, 6.2],
    [225, 12, 9.1],
  ] as Array<[number, number, number]>) {
    const a = THREE.MathUtils.degToRad(deg);
    sparkEmitters.push(
      fixedEmitter(
        { x: Math.sin(a) * 43.0 * CFG.engine.scale, y: 23.9 * CFG.engine.scale, z: Math.cos(a) * 43.0 * CFG.engine.scale, period, phase, burst: 22 },
        0.9,
        6.0,
        1.0,
      ),
    );
  }
  // engine crown gap welding sparks
  sparkEmitters.push(
    fixedEmitter(
      { x: engine.liftSeat.x, y: engine.liftSeat.y + 4, z: engine.liftSeat.z, period: 9, phase: 2.0, burst: 26 },
      1.4,
      7.0,
      1.15,
    ),
  );

  const cranes = new CraneSystem(stage.scene, mats, site, engine, sparkEmitters);
  const traffic = new TrafficSystem(stage.scene, mats);
  const workers = new WorkerSystem(stage.scene, mats);

  // particles
  const center = new THREE.Vector3();
  const snow = new SnowSystem(stage.scene, CFG.budget.snowCount);
  const wind = new WindSystem(stage.scene, CFG.budget.windCount);
  const steamEmitters = [...engine.steamVents, ...site.steamVents];
  new SteamSystem(stage.scene, steamEmitters, CFG.budget.steamCount);
  const sparks = new SparkSystem(stage.scene, sparkEmitters, CFG.budget.sparkCount);
  new GlowPoints(stage.scene, [...engine.glows, ...site.glows, ...rimGlowSpecs(base.rimLamps)]);
  const beacons = new BeaconSystem(stage.scene, [...engine.beacons, ...site.beacons]);
  const core = new CoreSystem(stage.scene, engine);

  stage.finalize();

  const updatePointScale = () => {
    const size = new THREE.Vector2();
    stage.renderer.getDrawingBufferSize(size);
    sharedPointUniforms.uPxScale.value =
      size.y / (2 * Math.tan(THREE.MathUtils.degToRad(stage.rig.camera.fov / 2)));
  };
  updatePointScale();
  window.addEventListener('resize', () => updatePointScale());

  // ---- frame loop ----
  stage.start((time, dt) => {
    const T = time + t0;
    sharedPointUniforms.uTime.value = T;
    updatePointScale();

    cranes.update(T);
    traffic.update(T, dt);
    workers.update(T);

    const env = core.update(T, dt);
    beacons.update(T, env);

    const gust = gustEnvelope(T);
    center.set(stage.rig.target.x, 0, stage.rig.target.z);
    snow.update(gust, center);
    wind.update(gust, center);

    stage.scene.updateMatrixWorld(true);
    sparks.update(T);
  });

  // debug handle for QA (not UI)
  (window as unknown as { __diorama?: unknown }).__diorama = {
    stage,
    cranes,
    traffic,
    workers,
    sparks,
    beacons,
    core,
    rig: stage.rig,
    THREE,
  };
  if (params.has('qa')) {
    setTimeout(() => console.log('DIORAMA_STATS', JSON.stringify(stage.stats)), 4500);
  }
}

function rimGlowSpecs(lamps: Array<[number, number, number, string]>) {
  return lamps.map(([x, y, z]) => ({ x, y, z, color: 'warm' as const, size: 2.6 }));
}

try {
  boot();
} catch (err) {
  console.error('Diorama failed to start:', err);
}
