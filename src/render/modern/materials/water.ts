import { Color, Vector3, type Texture } from "three";
import {
  mix,
  positionWorld,
  sin,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
} from "three/tsl";
import type { Node, UniformNode } from "three/webgpu";
import { CAUSTIC_PEAK } from "../causticTexture.js";
import { characterFill } from "../palette3d.js";
import { RIPPLE_COLS, RIPPLE_ROWS } from "../rippleField.js";
import { createArenaPicture } from "./arenaPicture.js";
import type { MaterialFamily, MaterialLook } from "./family.js";
import { insideArena, onFloor } from "./shading.js";

/** How far ripples bend the net of sunlight, in tiles. */
const RIPPLE_BEND = 0.8;
/** How much brighter the light under a crest gets. */
const RIPPLE_LIGHT = 1.5;
/** How much darker it gets under a hollow. Far below 1, or the light would turn negative. */
const RIPPLE_SHADE = 0.4;
/** How brightly a crest glints on the dark stone of the Arena. */
const RIPPLE_GLINT = 0.5;

export interface WaterParts {
  /** Light of the sun after the waves have focused it, for `DirectionalLight.colorNode`. */
  readonly sunlight: Node<"vec3">;
  /** `direction` points from the scene to the sun. */
  setSunlight(color: Color, intensity: number, direction: Vector3): void;
  /** Show a new state of the water over the Arena, as `RippleField` paints it. */
  setRipples(texels: Uint8Array): void;
}

/** The sea that everything stands in: its clock, its light and its waves. */
export interface Water extends MaterialFamily<WaterParts> {
  /** Seconds, also when the player wants less motion. */
  readonly time: Node<"float">;
  /** Seconds, or 0 when the player wants less motion. */
  readonly flow: Node<"float">;
  readonly sunRadiance: UniformNode<"color">;
  /** Points to the sun. */
  readonly sunDirection: UniformNode<"vec3">;
  /** What the sunlight of the biome lacks for true colours. */
  readonly characterFill: UniformNode<"vec3">;
  /** Colour of the surface as it shows from below. */
  readonly surfaceColor: UniformNode<"color">;
  /** Slope of the water over the Arena in x and y, and its height in z. */
  readonly ripple: Node<"vec3">;
  /** Light of the crests themselves, which dark stone needs. */
  readonly rippleGlint: Node<"vec3">;
  /** The net of bright lines that waves focus sunlight into. Its mean is 1. */
  readonly causticsAt: (place: Node<"vec2">) => Node<"vec3">;
  /** From 0 to 1, how much fine detail to show. Without it the shader leaves the detail out. */
  readonly detail: Node<"float"> | undefined;
  tick(elapsedSec: number, suppressMotion: boolean): void;
}

/**
 * Waves focus sunlight into a net of bright lines, projected along the light, so the net falls
 * on everything the sun reaches and bends over whatever it hits.
 */
export function createWater(
  { palette, preset }: MaterialLook,
  caustics: Texture | undefined,
): Water {
  const time = uniform(0);
  const motion = uniform(1);
  const flow = time.mul(motion);
  const causticTint = uniform(new Color(palette.causticTint));
  const causticIntensity = uniform(palette.causticIntensity);
  const causticArenaGain = uniform(palette.causticArenaGain);
  const causticOuterGain = uniform(palette.causticOuterGain);
  const layers: number = preset.causticLayers;
  const causticLayers = uniform(layers);
  const surfaceColor = uniform(new Color(palette.canopyColor));
  const fill = uniform(new Vector3(...characterFill(palette)));
  const sunRadiance = uniform(new Color(1, 1, 1));
  const sunDirection = uniform(new Vector3(0.4, 0.85, 0.3).normalize());

  const causticsAt = (place: Node<"vec2">): Node<"vec3"> =>
    caustics === undefined
      ? vec3(1, 1, 1)
      : texture(caustics, place).rgb.mul(CAUSTIC_PEAK);
  const detail = layers >= 2 ? smoothstep(1.2, 1.8, causticLayers) : undefined;

  const calmPlane = vec2(positionWorld.x, positionWorld.z).sub(
    vec2(sunDirection.x, sunDirection.z).mul(
      positionWorld.y.div(sunDirection.y),
    ),
  );
  // Whatever moves in the Arena stirs the water, which bends the net and draws its own lines.
  // The picture starts out as flat water.
  const ripples = createArenaPicture("ripples", RIPPLE_COLS, RIPPLE_ROWS, 128);
  const ripple = ripples
    .at(calmPlane)
    .xyz.mul(255 / 127)
    .sub(128 / 127)
    .mul(insideArena)
    // On Pip and the Bubbles the hollow they make would look like dirt.
    .mul(onFloor);
  const plane = calmPlane.add(ripple.xy.mul(RIPPLE_BEND));
  /** Slow bending of the net, so it looks alive instead of sliding past. */
  const wobble = (at: Node<"vec2">, phase: number): Node<"vec2"> =>
    vec2(
      sin(at.y.mul(1.1).add(flow.mul(0.9)).add(phase)),
      sin(
        at.x
          .mul(1.3)
          .sub(flow.mul(0.76))
          .add(phase * 1.7),
      ),
    ).mul(0.16);
  // The stone of the Arena is dark, so there the crests need some light of their own.
  const crest = smoothstep(0.02, 0.6, ripple.z);
  const rippleGlint = mix(
    vec3(0.1, 0.55, 0.6),
    vec3(0.5, 0.95, 1).mul(causticTint),
    crest,
  )
    .mul(crest)
    .mul(sunRadiance.g.mul(0.12).add(0.2))
    .mul(RIPPLE_GLINT);
  const netA = causticsAt(
    plane
      .add(wobble(plane, 0))
      .mul(0.2)
      .add(vec2(flow.mul(0.011), flow.mul(0.007))),
  );
  const netB = causticsAt(
    vec2(
      plane.x.mul(0.78).sub(plane.y.mul(0.62)),
      plane.x.mul(0.62).add(plane.y.mul(0.78)),
    )
      .add(wobble(plane, 2.4))
      .mul(0.155)
      .sub(vec2(flow.mul(0.008), flow.mul(0.012))),
  );
  // The net stays faint on the Arena floor, where it must not hide a threat.
  const netStrength = causticIntensity.mul(
    mix(causticOuterGain, causticArenaGain, insideArena),
  );
  const net =
    detail === undefined ? netA : mix(netA, netA.add(netB).mul(0.5), detail);
  const sunlight = net
    .mul(causticTint)
    .sub(1)
    .mul(netStrength)
    .add(ripple.z.max(0).mul(RIPPLE_LIGHT))
    .add(ripple.z.min(0).mul(RIPPLE_SHADE))
    .add(1)
    .mul(sunRadiance);

  return {
    time,
    flow,
    sunRadiance,
    sunDirection,
    characterFill: fill,
    surfaceColor,
    ripple,
    rippleGlint,
    causticsAt,
    detail,
    tick(elapsedSec, suppressMotion) {
      time.value = elapsedSec;
      motion.value = suppressMotion ? 0 : 1;
    },
    parts: {
      sunlight,
      setSunlight(color, intensity, direction) {
        sunRadiance.value.copy(color).multiplyScalar(intensity);
        sunDirection.value.copy(direction).normalize();
      },
      setRipples(texels) {
        ripples.paint(texels);
      },
    },
    retune(look) {
      causticTint.value.set(look.palette.causticTint);
      causticIntensity.value = look.palette.causticIntensity;
      causticArenaGain.value = look.palette.causticArenaGain;
      causticOuterGain.value = look.palette.causticOuterGain;
      causticLayers.value = look.preset.causticLayers;
      surfaceColor.value.set(look.palette.canopyColor);
      fill.value.set(...characterFill(look.palette));
    },
    dispose() {
      ripples.dispose();
    },
  };
}
