import {
  BoxGeometry,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  TorusGeometry,
  type BufferGeometry,
} from "three";
import { ARENA_WORLD_DEPTH, ARENA_WORLD_WIDTH } from "../cameraPlanner.js";
import { computeFlagstoneVariation } from "../environmentPlanner.js";
import type { ModelId } from "../modelManifest.js";
import type { ModelRegistry } from "../modelRegistry.js";
import type { ModernThemePalette } from "../palette3d.js";
import { bakeModelGeometry } from "../models/objectResources.js";
import type { ProceduralPbrTextureSet } from "../proceduralTextures.js";
import type { ModernScenePlan } from "../vfxPlanner3d.js";
import { InstanceBatch } from "./instanceBatch.js";
import type { Rehearsal } from "./rehearsal.js";
import type { Stage, StageFrame, StageLook, StageView } from "./stage.js";

const MAX_TILES = 195;
const MAX_WALLS = 260;
const MAX_SPAWNERS = 16;

/** A model as one geometry, for a batch. A custom one that can't be baked gives `fallback`. */
export function bakedGeometry(
  models: ModelRegistry,
  id: ModelId,
  fallback: BufferGeometry,
): BufferGeometry {
  const instance = models.createInstance(id);
  const baked = bakeModelGeometry(instance.root);
  instance.dispose();
  if (baked === null) return fallback;
  fallback.dispose();
  return baked;
}

/** The slab under the floor tiles, seen as the gaps between them. */
class Bedrock {
  private readonly material = new MeshStandardMaterial({ roughness: 0.9 });
  private readonly textures: ProceduralPbrTextureSet;

  constructor({ scene, textures }: Stage) {
    this.textures = textures;
    const slab = new Mesh(
      new BoxGeometry(ARENA_WORLD_WIDTH, 0.35, ARENA_WORLD_DEPTH),
      this.material,
    );
    slab.name = "seabed_slab";
    slab.position.set(0, -0.215, 0);
    slab.receiveShadow = true;
    scene.add(slab);
  }

  dress({ theme, bedrock }: ModernThemePalette): void {
    const { material } = this;
    const { volcanicBasalt, sand } = this.textures;
    const isVolcanic = theme === "showcase_volcanic";
    const { map, normalMap, roughnessMap } = isVolcanic ? volcanicBasalt : sand;
    material.color.set(bedrock);
    material.map = map;
    material.normalMap = normalMap;
    material.roughnessMap = roughnessMap;
    material.emissiveMap = isVolcanic ? volcanicBasalt.emissiveMap : null;
    material.emissive.set(isVolcanic ? "#ff7a33" : "#000000");
    material.emissiveIntensity = isVolcanic ? 1.15 : 0;
    material.needsUpdate = true;
  }
}

/** Everything of the Arena that never moves: floor, walls, Currents and ammo spawners. */
export class ArenaStone implements StageView {
  private readonly bedrock: Bedrock;
  private readonly floor: InstanceBatch;
  private readonly outerWalls: InstanceBatch;
  private readonly innerWalls: InstanceBatch;
  private readonly currents: InstanceBatch;
  private readonly spawners: InstanceBatch;
  /** The tiles that lie here. The planner makes new ones only for other walls. */
  private laid: ModernScenePlan["floorTiles"] | null = null;

  constructor(stage: Stage) {
    const { scene, materials, models } = stage;
    this.bedrock = new Bedrock(stage);
    this.floor = new InstanceBatch(scene, {
      name: "instanced_floor_tiles",
      geometry: bakedGeometry(
        models,
        "tile_floor",
        new BoxGeometry(0.9, 0.04, 0.9),
      ),
      material: materials.reefCausticsFloor,
      max: MAX_TILES,
      tinted: true,
      receiveShadow: true,
    });
    this.outerWalls = new InstanceBatch(scene, {
      name: "instanced_outer_walls",
      geometry: bakedGeometry(
        models,
        "tile_wall_outer",
        new BoxGeometry(0.9, 0.24, 0.9),
      ),
      material: materials.reefCausticsWall,
      max: MAX_WALLS,
      tinted: true,
      castShadow: true,
      receiveShadow: true,
    });
    this.innerWalls = new InstanceBatch(scene, {
      name: "instanced_inner_walls",
      geometry: bakedGeometry(
        models,
        "tile_wall_inner",
        new BoxGeometry(0.86, 0.68, 0.86),
      ),
      material: materials.reefCausticsInnerWall,
      max: MAX_WALLS,
      tinted: true,
      castShadow: true,
      receiveShadow: true,
    });
    this.currents = new InstanceBatch(scene, {
      name: "instanced_currents",
      geometry: bakedGeometry(
        models,
        "current_ribbon",
        new PlaneGeometry(0.84, 0.84),
      ),
      material: materials.currentFlow,
      max: MAX_TILES,
    });
    this.spawners = new InstanceBatch(scene, {
      name: "instanced_spawners",
      geometry: bakedGeometry(
        models,
        "ammo_spawner",
        new TorusGeometry(0.34, 0.06, 6, 16),
      ),
      material: materials.biolumEmissive,
      max: MAX_SPAWNERS,
      receiveShadow: true,
    });
  }

  dress({ palette }: StageLook): void {
    this.bedrock.dress(palette);
    this.laid = null;
  }

  sync({ plan, palette }: StageFrame): void {
    if (this.laid !== plan.floorTiles) {
      this.laid = plan.floorTiles;
      this.layStone(plan, palette);
    }
    this.currents.fill(plan.currents, ({ x, y, z, yaw }) => ({ x, y, z, yaw }));
    this.spawners.fill(plan.ammoSpawners, ({ x, y, z, pulse }) => {
      const size = 0.92 + pulse * 0.14;
      return { x, y, z, scale: [size, 1, size] };
    });
  }

  rehearse(rehearsal: Rehearsal): void {
    for (const batch of [
      this.floor,
      this.outerWalls,
      this.innerWalls,
      this.currents,
      this.spawners,
    ]) {
      rehearsal.batch(batch);
    }
  }

  private layStone(plan: ModernScenePlan, palette: ModernThemePalette): void {
    this.floor.fill(plan.floorTiles, ({ x, z, checker }) => {
      const { dy, rx, yaw, rz } = computeFlagstoneVariation(x, z);
      return {
        x,
        y: dy,
        z,
        pitch: rx,
        yaw,
        roll: rz,
        color: checker === 0 ? palette.floorPrimary : palette.floorAlt,
      };
    });
    this.outerWalls.fill(plan.outerWalls, ({ x, z }) => ({
      x,
      y: 0,
      z,
      color: palette.wallOuter,
    }));
    this.innerWalls.fill(plan.innerWalls, ({ x, z }) => ({
      x,
      y: 0,
      z,
      color: palette.wallInner,
    }));
  }
}
