import { Mesh } from "three";
import { buildGhostGeometry } from "../ghostGeometry.js";
import { Headings } from "./headings.js";
import type { Rehearsal } from "./rehearsal.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

/** After blasts and sparks, which its depth would cut holes in, and before score labels. */
const RENDER_ORDER = 1.5;
/** There is never more than one. */
const GHOST = 0;

/** The see-through Pip of an earlier Run. */
export class GhostView implements StageView {
  private readonly stage: Stage;
  private readonly mesh: Mesh;
  private readonly headings = new Headings();
  private swimPhase = 0;

  constructor(stage: Stage) {
    this.stage = stage;
    const { scene, materials, models } = stage;
    this.mesh = new Mesh(buildGhostGeometry(models), materials.ghostPip);
    this.mesh.name = "ghost_pip";
    this.mesh.visible = false;
    this.mesh.renderOrder = RENDER_ORDER + 0.1;
    const depth = new Mesh(this.mesh.geometry, materials.ghostDepth);
    depth.renderOrder = RENDER_ORDER;
    // The rehearsal builds its shader out of sight.
    depth.frustumCulled = false;
    this.mesh.add(depth);
    scene.add(this.mesh);
  }

  sync({ plan: { ghost, suppressMotion }, dtSec }: StageFrame): void {
    const { mesh } = this;
    mesh.visible = ghost !== null;
    if (ghost === null) {
      this.headings.keepOnly(() => false);
      return;
    }
    if (!suppressMotion) {
      this.swimPhase += dtSec * (ghost.moving ? 13 : 3.5);
    }
    mesh.position.set(
      ghost.x,
      suppressMotion ? 0 : 0.04 + Math.sin(this.swimPhase * 0.4) * 0.03,
      ghost.z,
    );
    mesh.rotation.y = this.headings.ease(
      GHOST,
      ghost.yaw,
      dtSec,
      suppressMotion,
    );
    this.stage.materials.setGhost(
      ghost.opacity,
      suppressMotion ? 0 : ghost.moving ? 0.1 : 0.03,
      this.swimPhase,
      ghost.byAgent,
    );
  }

  rehearse(rehearsal: Rehearsal): void {
    rehearsal.object(this.mesh);
  }
}
