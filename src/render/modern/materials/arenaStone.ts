import { Vector2 } from "three";
import {
  diffuseColor,
  materialColor,
  max,
  mix,
  positionWorld,
  reflectVector,
  smoothstep,
  vec3,
} from "three/tsl";
import { MeshStandardNodeMaterial, type Node } from "three/webgpu";
import {
  BOUNCE_ALBEDO,
  GLOW_COLS,
  GLOW_ROWS,
  STONE_YIELD,
} from "../arenaGlow.js";
import {
  MIRROR_ABOVE,
  MIRROR_COLS,
  MIRROR_GLANCING,
  MIRROR_HEIGHT,
  MIRROR_ROWS,
} from "../arenaMirror.js";
import type { ProceduralPbrTextureSet } from "../proceduralTextures.js";
import { createArenaPicture } from "./arenaPicture.js";
import type { CameraRay } from "./cameraRay.js";
import { disposeAll, type MaterialFamily } from "./family.js";
import type { ReefPulses } from "./reefPulses.js";
import { brightness, facing, insideArena, onFloor } from "./shading.js";
import type { Water } from "./water.js";

export interface ArenaStoneParts {
  readonly reefCausticsFloor: MeshStandardNodeMaterial;
  readonly reefCausticsWall: MeshStandardNodeMaterial;
  readonly reefCausticsInnerWall: MeshStandardNodeMaterial;
  /** Show new coloured light on the stone, as `ArenaGlow` paints it. */
  setStoneGlow(texels: Uint8Array): void;
  /** Show new bodies in the polished floor, as `ArenaMirror` paints them. */
  setFloorMirror(texels: Uint8Array): void;
}

/** Cut stone of the Arena, which takes on the light around it. Its caustics come with the sunlight. */
export function createArenaStone(
  { ripple, rippleGlint }: Water,
  ray: CameraRay,
  pulses: ReefPulses,
  textures: ProceduralPbrTextureSet | undefined,
): MaterialFamily<ArenaStoneParts> {
  // Light that glowing things cast on the stone around them.
  const glowPicture = createArenaPicture("stone-glow", GLOW_COLS, GLOW_ROWS, 0);
  const stoneGlow = glowPicture.at(positionWorld.xz);
  const glowReach = smoothstep(0, 0.9, positionWorld.y)
    .oneMinus()
    .mul(insideArena);
  const bounceLight = stoneGlow.rgb.mul(glowReach);
  // It takes the place of the stone's own colour, since the two would add up to grey.
  const stoneShare = max(max(stoneGlow.r, stoneGlow.g), stoneGlow.b)
    .mul(glowReach)
    .mul(STONE_YIELD)
    .oneMinus();

  // The wet floor mirrors what stands on it: follow the view ray from the stone up to the
  // height of a Bubble's middle, and look there in a picture of the Arena from above.
  const mirrorPicture = createArenaPicture(
    "floor-mirror",
    MIRROR_COLS,
    MIRROR_ROWS,
    0,
  );
  const mirrorStep = reflectVector.xz
    // Never as far as a whole tile, or it would see what stands behind an inner wall.
    .div(reflectVector.y.max(0.45))
    .mul(MIRROR_HEIGHT)
    .add(ripple.xy.mul(0.5));
  const mirrored = mirrorPicture
    .at(positionWorld.xz.add(mirrorStep))
    .rgb.mul(mix(MIRROR_GLANCING, MIRROR_ABOVE, smoothstep(0.2, 0.7, facing)))
    .mul(insideArena)
    .mul(onFloor);

  /** Both hues, but no brighter than the brighter one, so that Bubbles still stand out. */
  const brighterOf = (a: Node<"vec3">, b: Node<"vec3">): Node<"vec3"> => {
    const both = max(a, b);
    return both.mul(
      max(brightness(a), brightness(b)).div(brightness(both).max(1e-5)),
    );
  };

  // The material stays pure white, so that `InstancedMesh.instanceColor` gives each tile its exact
  // colour.
  const buildArenaStone = (
    roughness: number,
    name: string,
    isFloor = false,
  ): MeshStandardNodeMaterial => {
    const mat = new MeshStandardNodeMaterial({
      color: "#ffffff",
      vertexColors: true,
      roughness,
      metalness: 0,
    });
    mat.name = name;
    // Without alpha, or the walls would turn see-through.
    mat.colorNode = materialColor.rgb.mul(stoneShare);
    const bounced = diffuseColor.rgb.add(BOUNCE_ALBEDO).mul(bounceLight);
    // Mostly the light of the water itself: a pure tint would turn teal stone to mud.
    mat.emissiveNode = pulses.light
      .mul(vec3(0.02, 0.17, 0.2))
      .add(pulses.glow.mul(0.05))
      .add(rippleGlint)
      .add(isFloor ? brighterOf(bounced, mirrored) : bounced);
    return mat;
  };

  const floor = buildArenaStone(0.72, "ReefCausticsMaterial_Floor", true);
  const wall = buildArenaStone(0.58, "ReefCausticsMaterial_Wall");
  wall.transparent = true;
  wall.opacityNode = ray.fade;
  const innerWall = buildArenaStone(0.58, "ReefCausticsMaterial_InnerWall");
  innerWall.transparent = true;
  innerWall.opacityNode = ray.fade;
  if (textures !== undefined) {
    // The floor is cut stone in every biome, so threats never lie on a busy pattern.
    wearStone(floor, textures.flagstone, 0.65);
    wearStone(wall, textures.coralStone, 0.75);
    wearStone(innerWall, textures.coralStone, 0.75);
  }

  return {
    parts: {
      reefCausticsFloor: floor,
      reefCausticsWall: wall,
      reefCausticsInnerWall: innerWall,
      setStoneGlow(texels) {
        glowPicture.paint(texels);
      },
      setFloorMirror(texels) {
        mirrorPicture.paint(texels);
      },
    },
    dispose() {
      disposeAll([floor, wall, innerWall, glowPicture, mirrorPicture]);
    },
  };
}

function wearStone(
  material: MeshStandardNodeMaterial,
  maps: ProceduralPbrTextureSet["flagstone"],
  relief: number,
): void {
  material.map = maps.map;
  material.normalMap = maps.normalMap;
  material.roughnessMap = maps.roughnessMap;
  // The map alone says how rough each spot is.
  material.roughness = 1.0;
  material.normalScale = new Vector2(relief, relief);
}
