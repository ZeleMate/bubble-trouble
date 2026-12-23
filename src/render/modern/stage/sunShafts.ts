import { CircleGeometry, Mesh, PlaneGeometry } from "three";
import type { CameraPose } from "../cameraPlanner.js";
import {
  aimGodRay,
  planCathedralEnvironment,
  type PlannedGodRay3d,
} from "../environmentPlanner.js";
import type { Stage, StageLook, StageView } from "./stage.js";

/** Height of the water surface. */
const SURFACE_HEIGHT = 22.5;
/**
 * Snell's window is straight above a diver and moves along with them. The low camera only
 * sees up to 26 degrees above the horizon, so the window is drawn this far ahead instead.
 */
const WINDOW_DISTANCE = 62;
const MAX_SHAFTS = 8;

/** The bright window in the water surface, and the shafts of light that fall from it. */
export class SunShafts implements StageView {
  private readonly window: Mesh;
  private readonly shafts: readonly Mesh[];
  private rays: readonly PlannedGodRay3d[] = [];

  constructor({ scene, materials }: Stage) {
    this.window = new Mesh(
      new CircleGeometry(38, 40).rotateX(Math.PI / 2),
      materials.snellsWindowCanopy,
    );
    this.window.name = "cathedral_overhead_canopy";
    this.window.position.set(0, SURFACE_HEIGHT, 0);
    const sheet = new PlaneGeometry(1, 1);
    this.shafts = Array.from({ length: MAX_SHAFTS }, (_, i) => {
      const shaft = new Mesh(sheet, materials.godRayCurtain);
      shaft.name = `cathedral_god_ray_${String(i)}`;
      return shaft;
    });
    scene.add(this.window, ...this.shafts);
  }

  dress({ palette, isHigh }: StageLook): void {
    this.rays = planCathedralEnvironment(palette.theme).godRays;
    this.window.visible = isHigh;
    for (const [i, shaft] of this.shafts.entries()) {
      const ray = this.rays[i];
      shaft.visible = isHigh && ray !== undefined;
      if (ray !== undefined) shaft.position.set(ray.x, ray.y, ray.z);
    }
  }

  /** Keep the window ahead of the viewer, and the shafts facing them. */
  aim({ position, lookAt }: CameraPose): void {
    const dx = lookAt.x - position.x;
    const dz = lookAt.z - position.z;
    const length = Math.hypot(dx, dz) || 1;
    const ahead = { x: dx / length, z: dz / length };
    this.window.position.set(
      position.x + ahead.x * WINDOW_DISTANCE,
      SURFACE_HEIGHT,
      position.z + ahead.z * WINDOW_DISTANCE,
    );
    for (const [i, shaft] of this.shafts.entries()) {
      const ray = this.rays[i];
      if (ray === undefined) continue;
      const { yaw, lean, opening } = aimGodRay(ray, position, ahead);
      shaft.rotation.set(0, yaw, -lean);
      shaft.scale.set(Math.max(0.001, ray.width * opening), ray.height, 1);
    }
  }
}
