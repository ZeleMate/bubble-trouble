import { DoubleSide, type MeshStandardMaterial } from "three";
import {
  attribute,
  clamp,
  diffuseColor,
  materialEmissive,
  materialOpacity,
  float,
  max,
  mix,
  normalWorld,
  pow,
  smoothstep,
  uniform,
  uv,
  vec3,
} from "three/tsl";
import {
  MeshSSSNodeMaterial,
  MeshStandardNodeMaterial,
  type Node,
} from "three/webgpu";
import {
  disposeAll,
  type MaterialFamily,
  type MaterialLook,
} from "./family.js";
import { facing } from "./shading.js";
import type { Water } from "./water.js";

export interface CastParts {
  /** Thin fins of Pip and the Enemies, which light shines through. */
  readonly finGossamerSss: MeshStandardNodeMaterial;
  /** Spines that glow towards the tip. `uv().y` runs from 0 at the base to 1 at the tip. */
  readonly urchinSpineSss: MeshStandardNodeMaterial;
  readonly krakenVolcanicMantle: MeshStandardNodeMaterial;
  /**
   * Let Pip or an Enemy bring their own light: an edge in its own colour and a little of that colour
   * all over, or eyes that stay white in coloured water.
   */
  lightCharacter(material: MeshStandardMaterial, part: "body" | "eye"): void;
  /** Dark skin, horn or rock of the Kraken in the look of `source`, with a lit outline. */
  createKrakenHide(source: MeshStandardMaterial): MeshStandardNodeMaterial;
  /** Brightness of the lava in the veins of the Kraken. */
  setKrakenHeat(heat: number): void;
}

/** What Pip, the Enemies and the Kraken wear. */
export function createCast(
  { preset }: MaterialLook,
  { characterFill }: Water,
): MaterialFamily<CastParts> {
  // Light only shines through skin on High.
  const highQuality = preset.quality === "high";
  const fins = createFinMaterial(highQuality);
  const spines = createSpineMaterial(highQuality);

  const krakenVolcanicMantle = new MeshStandardNodeMaterial({
    color: "#ffffff",
    vertexColors: true,
    roughness: 0.38,
    metalness: 0.24,
  });
  krakenVolcanicMantle.name = "KrakenVolcanicMantleMaterial";
  const vertexColor = attribute("color", "vec3");
  const krakenHeat = uniform(1);
  // Light from the surface catches the outline, most of all from above. Without it the dark
  // body melts into the dark stone.
  const krakenOutline = smoothstep(0.22, 0.85, facing.oneMinus())
    .mul(normalWorld.y.mul(0.35).add(0.65))
    .mul(vec3(0.8, 0.44, 0.98));
  // One node for every hide, so that they all share a shader.
  const krakenHideLight = materialEmissive.add(krakenOutline);
  krakenVolcanicMantle.colorNode = clamp(vertexColor, vec3(0.0), vec3(1.0));
  krakenVolcanicMantle.emissiveNode = max(
    vertexColor.sub(vec3(0.75, 0.6, 0.55)),
    vec3(0.0),
  )
    .mul(krakenHeat.mul(1.25))
    .add(krakenOutline);

  // One node per part for the whole cast, so that they share shaders.
  const characterEdge = smoothstep(0.35, 0.9, facing.oneMinus()).mul(
    normalWorld.y.mul(0.35).add(0.65),
  );
  // An invisible Pip fades to violet without a light in orange. It flashes back on while they
  // blink at the end, to warn that they will be seen.
  const solid = smoothstep(0.58, 0.7, materialOpacity);
  const characterLight = {
    body: materialEmissive.add(
      diffuseColor.rgb
        .mul(characterFill)
        .add(mix(diffuseColor.rgb, vec3(1.0), 0.12).mul(characterEdge.mul(0.7)))
        .mul(solid),
    ),
    eye: materialEmissive.add(
      diffuseColor.rgb.mul(characterFill.add(0.15)).mul(solid),
    ),
  };

  return {
    parts: {
      finGossamerSss: fins,
      urchinSpineSss: spines,
      krakenVolcanicMantle,
      lightCharacter(material, part) {
        // three.js takes the node over into the node material that it builds from this one.
        const lit: MeshStandardMaterial & { emissiveNode?: Node | null } =
          material;
        lit.emissiveNode = characterLight[part];
        // It doesn't look at the node when it shares shaders between ordinary materials.
        lit.customProgramCacheKey = () => `character_${part}`;
      },
      createKrakenHide(source) {
        const hide = new MeshStandardNodeMaterial({
          color: source.color,
          vertexColors: source.vertexColors,
          roughness: source.roughness,
          metalness: source.metalness,
          emissive: source.emissive,
          emissiveIntensity: source.emissiveIntensity,
        });
        hide.name = "KrakenHideMaterial";
        hide.emissiveNode = krakenHideLight;
        return hide;
      },
      setKrakenHeat(heat) {
        krakenHeat.value = heat;
      },
    },
    dispose() {
      disposeAll([fins, spines, krakenVolcanicMantle]);
    },
  };
}

function createFinMaterial(highQuality: boolean): MeshStandardNodeMaterial {
  const look = {
    color: "#ffffff",
    vertexColors: true,
    emissive: "#FF8432",
    emissiveIntensity: 0.34,
    metalness: 0.04,
    side: DoubleSide,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
  };
  const fins = highQuality
    ? letLightThrough(new MeshSSSNodeMaterial({ ...look, roughness: 0.26 }), {
        color: vec3(1.0, 0.56, 0.24),
        distortion: 0.22,
        power: 2.2,
        scale: 0.55,
      })
    : new MeshStandardNodeMaterial({ ...look, roughness: 0.3 });
  fins.name = "FinGossamerSSSMaterial";
  return fins;
}

function createSpineMaterial(highQuality: boolean): MeshStandardNodeMaterial {
  const color = "#22192E";
  const spines = highQuality
    ? letLightThrough(
        new MeshSSSNodeMaterial({ color, roughness: 0.34, metalness: 0.16 }),
        {
          color: vec3(1.0, 0.29, 0.43),
          distortion: 0.16,
          power: 2.8,
          scale: 0.35,
        },
      )
    : new MeshStandardNodeMaterial({ color, roughness: 0.38, metalness: 0.14 });
  spines.name = "UrchinSpineSSSMaterial";
  const tipGlow = pow(clamp(uv().y, 0.0, 1.0), 2.1);
  spines.emissiveNode = mix(
    vec3(0.08, 0.04, 0.12),
    vec3(1.0, 0.34, 0.42),
    tipGlow,
  ).mul(tipGlow.mul(1.45).add(0.15));
  return spines;
}

function letLightThrough(
  material: MeshSSSNodeMaterial,
  light: {
    readonly color: Node<"vec3">;
    readonly distortion: number;
    readonly power: number;
    readonly scale: number;
  },
): MeshSSSNodeMaterial {
  material.thicknessColorNode = light.color;
  material.thicknessDistortionNode = float(light.distortion);
  material.thicknessAttenuationNode = float(0.5);
  material.thicknessPowerNode = float(light.power);
  material.thicknessScaleNode = float(light.scale);
  return material;
}
