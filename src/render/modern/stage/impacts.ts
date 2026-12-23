import {
  AdditiveBlending,
  Color,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Sprite,
  SpriteMaterial,
} from "three";
import {
  createImpactStarTexture,
  createScorchTexture,
  createShockRingTexture,
} from "../impactArt.js";
import type { PlannedCaptureFlash3d } from "../vfxPlanner3d.js";
import type { Rehearsal } from "./rehearsal.js";
import { SpareObjects } from "./spareObjects.js";
import type { Stage, StageFrame, StageView } from "./stage.js";

/** For each kind. */
const MAX_FLASHES = 12;
const SOOT = "#080A12";

type FlatMark = Mesh<PlaneGeometry, MeshBasicMaterial>;

const ember = new Color();

function place(
  object: Mesh | Sprite,
  { x, y, z, scale }: PlannedCaptureFlash3d,
): void {
  object.position.set(x, y, z);
  object.scale.setScalar(scale);
}

/** What a hit leaves for a moment: rings and soot on the floor, and a white star. */
export class Impacts implements StageView {
  private readonly art = {
    ring: createShockRingTexture(),
    star: createImpactStarTexture(),
    scorch: createScorchTexture(),
  };
  private readonly rings: SpareObjects<FlatMark>;
  private readonly scorches: SpareObjects<FlatMark>;
  private readonly stars: SpareObjects<Sprite>;

  constructor({ scene }: Stage) {
    const ring = new PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2);
    this.rings = new SpareObjects(scene, MAX_FLASHES, () => {
      const mesh = new Mesh(
        ring,
        new MeshBasicMaterial({
          map: this.art.ring,
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
        }),
      );
      mesh.name = "vfx_capture_ring";
      return mesh;
    });
    const scorch = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.scorches = new SpareObjects(scene, MAX_FLASHES, () => {
      const mesh = new Mesh(
        scorch,
        new MeshBasicMaterial({
          map: this.art.scorch,
          transparent: true,
          depthWrite: false,
        }),
      );
      mesh.name = "vfx_blast_scorch";
      return mesh;
    });
    this.stars = new SpareObjects(scene, MAX_FLASHES, () => {
      const sprite = new Sprite(
        new SpriteMaterial({
          map: this.art.star,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      sprite.name = "vfx_white_burst";
      sprite.renderOrder = 2;
      return sprite;
    });
  }

  sync({ plan: { captureFlashes } }: StageFrame): void {
    this.rings.show(
      captureFlashes.filter(
        ({ kind }) =>
          kind === "capture_ring" ||
          kind === "shockwave" ||
          kind === "frost_sweep",
      ),
      (ring, flash) => {
        place(ring, flash);
        ring.material.color.set(flash.color);
        ring.material.opacity = flash.opacity;
      },
    );
    this.scorches.show(
      captureFlashes.filter(({ kind }) => kind === "scorch"),
      (scorch, flash) => {
        place(scorch, flash);
        // It glows for a moment, then only soot is left.
        scorch.material.color
          .set(SOOT)
          .lerp(ember.set(flash.color), flash.glow);
        scorch.material.opacity = flash.opacity;
      },
    );
    this.stars.show(
      captureFlashes.filter(({ kind }) => kind === "white_burst"),
      (star, flash) => {
        place(star, flash);
        star.scale.setScalar(flash.scale * 1.5);
        star.material.rotation = flash.x * 1.7 + flash.z * 2.3;
        star.material.color.set(flash.color);
        star.material.opacity = Math.min(1, flash.opacity * 2.2);
      },
    );
  }

  rehearse(rehearsal: Rehearsal): void {
    for (const spares of [this.rings, this.scorches, this.stars]) {
      rehearsal.object(spares.first());
    }
  }

  dispose(): void {
    for (const spares of [this.rings, this.scorches, this.stars]) {
      spares.dispose();
    }
    for (const texture of Object.values(this.art)) texture.dispose();
  }
}
