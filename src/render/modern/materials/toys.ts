import { Color, DoubleSide } from "three";
import {
  abs,
  atan,
  attribute,
  clamp,
  diffuseColor,
  dot,
  exp,
  float,
  fract,
  length,
  max,
  mix,
  normalGeometry,
  normalView,
  positionLocal,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec3,
} from "three/tsl";
import {
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  type Node,
} from "three/webgpu";
import {
  BOUNCE_RING_TUBE,
  CORD_BURNS,
  MINE_TURN,
  RING_COLORS,
} from "../toyModels.js";
import {
  disposeAll,
  type MaterialFamily,
  type MaterialLook,
} from "./family.js";
import { createFireballMaterial } from "./fireball.js";
import { facing, tintNode } from "./shading.js";
import type { Water } from "./water.js";

export interface ToyParts {
  /** Billows of a blast. Reads the instance attribute `puff`: heat, erosion, seed. */
  readonly fireball: MeshBasicNodeMaterial;
  /** Small air bubbles, in the colour of the instance. */
  readonly airBead: MeshBasicNodeMaterial;
  /** Stars, shell splinters and embers that glow in the colour of the instance. */
  readonly toyGlow: MeshStandardNodeMaterial;
  /**
   * All parts of a mine. `userData.burnt` of a mesh says how much of its fuse is gone: the spark
   * eats the cord first, then fire runs down the seams of the hull.
   */
  readonly mine: MeshStandardNodeMaterial;
  /**
   * Rings of a Bounce Bubble, in the colour of the Bounce Tier in `userData.tier`. At a
   * `userData.loose` of 1 a ring has worn away to nothing.
   */
  readonly bounceRing: MeshStandardNodeMaterial;
  /** Small parts that glow in the colour of the biome. */
  readonly biolumEmissive: MeshStandardNodeMaterial;
}

/** The things that Bubbles carry, and what is left of them after a blast. */
export function createToys(
  { palette }: MaterialLook,
  water: Water,
): MaterialFamily<ToyParts> {
  const glowColor = uniform(new Color(palette.spawnerGlow));
  const biolumEmissive = new MeshStandardNodeMaterial({
    color: palette.spawnerGlow,
    roughness: 0.25,
    metalness: 0.15,
  });
  biolumEmissive.name = "BiolumEmissiveMaterial";
  const biolumPulse = sin(water.time.mul(3.4)).mul(0.25).add(1.15);
  biolumEmissive.emissiveNode = glowColor.mul(biolumPulse);

  const fireball = createFireballMaterial(water.time);
  const airBead = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
  });
  airBead.name = "AirBeadMaterial";
  const beadRim = smoothstep(0.25, 0.95, facing.oneMinus());
  const beadGlint = smoothstep(
    0.86,
    0.94,
    dot(normalView, vec3(-0.42, 0.62, 0.66)),
  );
  airBead.colorNode = vec3(1, 1, 1)
    .mul(beadRim.mul(0.75).add(0.5))
    .add(beadGlint);
  airBead.opacityNode = max(beadRim.mul(0.8).add(0.24), beadGlint);

  const toyGlow = new MeshStandardNodeMaterial({
    color: "#ffffff",
    roughness: 0.32,
    metalness: 0,
    side: DoubleSide,
  });
  toyGlow.name = "ToyGlowMaterial";
  toyGlow.emissiveNode = diffuseColor.rgb.mul(0.75);

  const mine = createMineMaterial(water);
  const bounceRing = createBounceRingMaterial(water);
  const parts = {
    fireball,
    airBead,
    toyGlow,
    mine,
    bounceRing,
    biolumEmissive,
  };
  return {
    parts,
    retune(look) {
      glowColor.value.set(look.palette.spawnerGlow);
      biolumEmissive.color.set(look.palette.spawnerGlow);
    },
    dispose() {
      disposeAll(Object.values(parts));
    },
  };
}

function createMineMaterial({
  flow,
  characterFill,
}: Water): MeshStandardNodeMaterial {
  const vertexTint = attribute<"vec3">("color", "vec3");
  const minePart = attribute<"vec3">("minePart", "vec3");
  const burnt = ofMesh("burnt");
  const onHull = smoothstep(0.05, 0.15, minePart.x).oneMinus();
  const hullPoint = normalGeometry;
  // Seams run from pole to pole, 60 degrees apart. The band hides where they cross the middle.
  const seamGap = abs(sin(atan(hullPoint.z, hullPoint.x).add(MINE_TURN).mul(3)))
    .mul(length(hullPoint.xz))
    .div(3);
  const seam = smoothstep(0.012, 0.034, seamGap).oneMinus().mul(onHull);
  const seamHaze = exp(seamGap.mul(-9)).mul(onHull);
  // The fire starts under the collar once the cord is gone and reaches the bottom with the blast.
  const seamsBurnt = clamp(burnt.sub(CORD_BURNS).div(1 - CORD_BURNS), 0, 1);
  const fireFront = hullPoint.y
    .oneMinus()
    .mul(0.5)
    .sub(seamsBurnt.mul(1.12).sub(0.06));
  const onFire = smoothstep(-0.05, 0.03, fireFront).oneMinus();
  const fireHead = exp(abs(fireFront).mul(-16)).mul(
    smoothstep(0, 0.05, seamsBurnt),
  );
  const flicker = sin(flow.mul(17).add(hullPoint.y.mul(6)))
    .mul(0.14)
    .add(0.86);
  const aboutToBlow = smoothstep(0.62, 1, burnt).mul(
    sin(flow.mul(24)).mul(0.5).add(0.5),
  );
  const mine = new MeshStandardNodeMaterial({ color: "#ffffff" });
  mine.name = "MineMaterial";
  // The hull turns red-hot down to the fire, darkest next to the seams, which sets them off.
  const lacquer = vertexTint
    .mul(seam.mul(0.55).oneMinus())
    .mul(
      mix(
        vec3(1, 1, 1),
        vec3(1, 0.54, 0.36).mul(exp(seamGap.mul(-9)).mul(0.6).oneMinus()),
        onFire.mul(onHull).mul(smoothstep(0, 0.05, seamsBurnt)),
      ),
    );
  mine.colorNode = lacquer;
  mine.metalnessNode = smoothstep(0.5, 1, minePart.x).mul(0.9);
  mine.roughnessNode = mix(float(0.7), float(0.22), max(onHull, minePart.x));
  mine.emissiveNode = lacquer
    .mul(characterFill.add(onHull.mul(0.24)).add(minePart.y))
    .add(
      vec3(3, 0.85, 0.08).mul(
        seam.mul(1.5).add(seamHaze.mul(0.32)).mul(onFire).mul(flicker),
      ),
    )
    .add(vec3(2.4, 1.5, 0.5).mul(seamHaze.mul(fireHead)))
    .add(vec3(0.5, 0.13, 0.02).mul(onHull).mul(aboutToBlow));
  mine.maskNode = minePart.z.lessThanEqual(
    max(burnt.div(CORD_BURNS).oneMinus(), -0.5),
  );
  return mine;
}

function createBounceRingMaterial({ flow }: Water): MeshStandardNodeMaterial {
  const loose = ofMesh("loose");
  // A bright bead runs around each ring and pulls a tail of light behind it.
  const runner = pow(fract(uv().x.sub(flow.mul(0.55))), 5);
  const bounceRing = new MeshStandardNodeMaterial({
    color: "#ffffff",
    roughness: 0.3,
    metalness: 0,
  });
  bounceRing.name = "BounceRingMaterial";
  const ringTier = ofMesh("tier");
  const ringTint = mix(
    mix(
      tintNode(new Color(RING_COLORS[1])),
      tintNode(new Color(RING_COLORS[2])),
      clamp(ringTier.sub(1), 0, 1),
    ),
    tintNode(new Color(RING_COLORS[3])),
    clamp(ringTier.sub(2), 0, 1),
  );
  bounceRing.colorNode = ringTint;
  bounceRing.emissiveNode = ringTint.mul(
    runner.mul(2.4).add(0.28).add(loose.mul(1.6)),
  );
  bounceRing.positionNode = positionLocal.sub(
    normalGeometry.mul(loose.mul(BOUNCE_RING_TUBE)),
  );
  return bounceRing;
}

/** A number in the `userData` of the mesh that is drawn, so that all can share a material. */
function ofMesh(key: string): Node<"float"> {
  return uniform(0).onObjectUpdate(({ object }) => {
    const value: unknown = object?.userData[key];
    return typeof value === "number" ? value : 0;
  });
}
