import { Color, DoubleSide, Vector2 } from "three";
import {
  abs,
  cos,
  diffuseColor,
  dot,
  float,
  mix,
  normalWorld,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import { MeshStandardNodeMaterial } from "three/webgpu";
import type { ProceduralPbrTextureSet } from "../proceduralTextures.js";
import {
  disposeAll,
  type MaterialFamily,
  type MaterialLook,
} from "./family.js";
import type { ReefPulses } from "./reefPulses.js";
import { facing } from "./shading.js";
import type { Water } from "./water.js";

export interface ReefParts {
  /** Rock, ruins and stony corals: vertex colours times the instance tint. */
  readonly reefSolid: MeshStandardNodeMaterial;
  /** Thin and soft growth that moves in the current and lets light through. */
  readonly reefFlora: MeshStandardNodeMaterial;
  readonly seabedSand: MeshStandardNodeMaterial;
}

/** The living reef around the Arena and the ground that it grows on. */
export function createReef(
  { palette }: MaterialLook,
  { flow, sunRadiance, sunDirection, causticsAt }: Water,
  pulses: ReefPulses,
  textures: ProceduralPbrTextureSet | undefined,
): MaterialFamily<ReefParts> {
  // Shape, shading and glow are sculpted into the vertices (see `meshSketch.ts`);
  // the shader adds stone grain, a soft veil of water light on edges, and the biome's glow.
  const reefGlow = uniform(palette.reefGlow);
  const waterLight = uniform(new Color(palette.waterZenith));
  const velvet = pow(facing.oneMinus(), 3.0).mul(0.11);
  const ownColor = diffuseColor.rgb;
  const glowPulse = sin(
    flow.mul(1.1).add(positionWorld.x.mul(0.7)).add(positionWorld.z.mul(0.5)),
  )
    .mul(0.22)
    .add(0.9);
  const shine = ownColor
    .mul(uv().x.mul(reefGlow).mul(glowPulse))
    .add(pulses.glow.mul(ownColor.mul(1.5).add(0.05)));

  const reefSolid = new MeshStandardNodeMaterial({
    color: "#ffffff",
    vertexColors: true,
    roughness: 0.86,
    metalness: 0,
  });
  reefSolid.name = "ReefSolidMaterial";
  if (textures !== undefined) {
    const grain = textures.coralStone.map;
    const fromAbove = texture(
      grain,
      vec2(positionWorld.x, positionWorld.z).mul(0.42),
    ).g;
    const fromSide = texture(
      grain,
      vec2(positionWorld.x.add(positionWorld.z.mul(0.83)), positionWorld.y).mul(
        0.42,
      ),
    ).g;
    const isTop = smoothstep(0.45, 0.8, abs(normalWorld.y));
    reefSolid.colorNode = vec3(
      mix(fromSide, fromAbove, isTop).sub(0.62).mul(1.15).add(1),
    );
  }
  reefSolid.emissiveNode = shine
    .add(waterLight.mul(velvet))
    .add(ownColor.mul(0.05));

  // Everything soft bends with one slow wave that travels across the reef.
  const reefFlora = new MeshStandardNodeMaterial({
    color: "#ffffff",
    vertexColors: true,
    roughness: 0.7,
    metalness: 0,
    side: DoubleSide,
  });
  reefFlora.name = "ReefFloraMaterial";
  const wave = flow
    .mul(1.15)
    .add(positionLocal.x.mul(0.42))
    .add(positionLocal.z.mul(0.31));
  const lift = positionLocal.y.mul(0.55);
  reefFlora.positionNode = positionLocal.add(
    vec3(
      sin(wave.sub(lift)).add(sin(wave.mul(2.3).sub(lift.mul(1.6))).mul(0.3)),
      float(0),
      cos(wave.mul(0.83).sub(lift)).mul(0.7),
    )
      .mul(uv().y)
      .add(pulses.push.mul(uv().y.mul(2.6))),
  );
  // Sunlight from behind shows through a leaf.
  const throughLeaf = dot(normalWorld, sunDirection).negate().clamp(0, 1);
  reefFlora.emissiveNode = shine
    .add(ownColor.mul(sunRadiance).mul(throughLeaf.mul(0.12).add(0.035)))
    .add(waterLight.mul(velvet.mul(0.6)));

  const seabedSand = new MeshStandardNodeMaterial({
    color: palette.seabed,
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
  });
  seabedSand.name = "SeabedSandMaterial";
  seabedSand.normalScale = new Vector2(0.8, 0.8);
  // Around the volcano the ground has split open. The cracks have the shape of a caustic
  // net that stands still, and glow in some places more than in others.
  const lava = uniform(lavaOf(palette));
  const ground = vec2(positionWorld.x, positionWorld.z);
  const crack = smoothstep(
    1.5,
    3.6,
    causticsAt(
      ground
        .mul(0.085)
        .add(vec2(sin(ground.y.mul(0.9)), sin(ground.x.mul(0.8))).mul(0.018)),
    ).g,
  );
  const heat = sin(ground.x.mul(0.31).add(flow.mul(0.35)))
    .mul(sin(ground.y.mul(0.37).sub(flow.mul(0.28))))
    .mul(0.45)
    .add(0.6);
  seabedSand.emissiveNode = mix(
    vec3(1.0, 0.16, 0.02),
    vec3(1.0, 0.62, 0.18),
    crack.mul(heat),
  )
    .mul(crack.mul(heat).mul(lava).mul(2.4))
    .add(pulses.glow.mul(0.22));
  if (textures !== undefined) {
    seabedSand.map = textures.sand.map;
    seabedSand.normalMap = textures.sand.normalMap;
  }

  const parts = { reefSolid, reefFlora, seabedSand };
  return {
    parts,
    retune(look) {
      reefGlow.value = look.palette.reefGlow;
      waterLight.value.set(look.palette.waterZenith);
      seabedSand.color.set(look.palette.seabed);
      lava.value = lavaOf(look.palette);
    },
    dispose() {
      disposeAll(Object.values(parts));
    },
  };
}

/** Lava only shows through the ground around the volcano. */
function lavaOf(palette: MaterialLook["palette"]): number {
  return palette.theme === "showcase_volcanic" ? 1 : 0;
}
