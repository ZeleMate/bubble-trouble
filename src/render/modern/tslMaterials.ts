import {
  createArenaStone,
  type ArenaStoneParts,
} from "./materials/arenaStone.js";
import { createCaldera, type CalderaParts } from "./materials/caldera.js";
import { createCameraRay, type CameraRay } from "./materials/cameraRay.js";
import { createCast, type CastParts } from "./materials/cast.js";
import { createCurrents, type CurrentParts } from "./materials/currents.js";
import { disposeAll, type MaterialLook } from "./materials/family.js";
import {
  createFloorSigns,
  type FloorSignParts,
} from "./materials/floorSigns.js";
import { createGhost, type GhostParts } from "./materials/ghost.js";
import { createPearls, type PearlParts } from "./materials/pearls.js";
import { createReef, type ReefParts } from "./materials/reef.js";
import { createReefPulses, type ReefPulses } from "./materials/reefPulses.js";
import { createToys, type ToyParts } from "./materials/toys.js";
import { createWater, type WaterParts } from "./materials/water.js";
import {
  createWaterSurface,
  type WaterSurfaceParts,
} from "./materials/waterSurface.js";
import { createWildlife, type WildlifeParts } from "./materials/wildlife.js";
import type { ModernThemePalette, QualityPresetConfig } from "./palette3d.js";
import type { ProceduralPbrTextureSet } from "./proceduralTextures.js";

export type { AimTint } from "./materials/floorSigns.js";

/**
 * All materials that Modern makes itself, for WebGPU and its WebGL2 fallback. They stand in the
 * same water: one clock, one sun and one set of waves drive every shader.
 */
export interface SharedTslMaterials
  extends
    WaterParts,
    PearlParts,
    ArenaStoneParts,
    ToyParts,
    CurrentParts,
    ReefParts,
    WildlifeParts,
    WaterSurfaceParts,
    FloorSignParts,
    GhostParts,
    CastParts,
    CalderaParts {
  /** Bubbles and walls between these two points fade, so that Pip stays in view. */
  readonly setCameraRayTargets: CameraRay["aim"];
  readonly setReefPulses: ReefPulses["set"];
  update(
    elapsedSec: number,
    palette: ModernThemePalette,
    preset: QualityPresetConfig,
    suppressMotion?: boolean,
  ): void;
  dispose(): void;
}

/** Without `textures` the stone is smooth and the sunlight even. */
export function createSharedTslMaterials(
  palette: ModernThemePalette,
  preset: QualityPresetConfig,
  textures?: ProceduralPbrTextureSet,
): SharedTslMaterials {
  const look: MaterialLook = { palette, preset };
  const water = createWater(look, textures?.caustics);
  const pulses = createReefPulses();
  const ray = createCameraRay();

  const pearls = createPearls(look, water, ray);
  const stone = createArenaStone(water, ray, pulses, textures);
  const toys = createToys(look, water);
  const currents = createCurrents(look, water);
  const reef = createReef(look, water, pulses, textures);
  const wildlife = createWildlife(water);
  const surface = createWaterSurface(look, water, ray);
  const signs = createFloorSigns(water);
  const ghost = createGhost();
  const cast = createCast(look, water);
  const caldera = createCaldera(water);
  const families = [
    water,
    pearls,
    stone,
    toys,
    currents,
    reef,
    wildlife,
    surface,
    signs,
    ghost,
    cast,
    caldera,
  ];

  return {
    ...water.parts,
    ...pearls.parts,
    ...stone.parts,
    ...toys.parts,
    ...currents.parts,
    ...reef.parts,
    ...wildlife.parts,
    ...surface.parts,
    ...signs.parts,
    ...ghost.parts,
    ...cast.parts,
    ...caldera.parts,
    setCameraRayTargets: ray.aim,
    setReefPulses: pulses.set,
    update(elapsedSec, newPalette, newPreset, suppressMotion = false) {
      water.tick(elapsedSec, suppressMotion);
      for (const family of families) {
        family.retune?.({ palette: newPalette, preset: newPreset });
      }
    },
    dispose() {
      disposeAll(families);
    },
  };
}
