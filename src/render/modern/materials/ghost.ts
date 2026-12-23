import { Color, DoubleSide } from "three";
import {
  abs,
  attribute,
  dot,
  mix,
  normalView,
  positionGeometry,
  positionLocal,
  positionViewDirection,
  sin,
  smoothstep,
  uniform,
  vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { disposeAll, type MaterialFamily } from "./family.js";

/** Blue for the player's own ghost, and the green of an old terminal for the Agent's. */
const GHOST_TINTS: Readonly<
  Record<
    "player" | "agent",
    Readonly<Record<"body" | "rim", readonly [number, number, number]>>
  >
> = {
  player: { body: [0.06, 0.36, 1], rim: [0.62, 0.92, 1] },
  agent: { body: [0.03, 0.62, 0.12], rim: [0.7, 1, 0.55] },
};

export interface GhostParts {
  readonly ghostPip: MeshBasicNodeMaterial;
  /** Fills only the depth, see `createGhost`. */
  readonly ghostDepth: MeshBasicNodeMaterial;
  /** Whose ghost it is, how visible it is, how far its tail swings and where in the swing it is. */
  setGhost(
    opacity: number,
    sway: number,
    phase: number,
    byAgent: boolean,
  ): void;
}

/**
 * Ghost Pip: see-through light, blue or green. An unseen copy fills the depth first, so that only
 * the front of the body shows and not every part inside it.
 */
export function createGhost(): MaterialFamily<GhostParts> {
  const opacity = uniform(0);
  const sway = uniform(0);
  const phase = uniform(0);
  const bodyTint = uniform(new Color(...GHOST_TINTS.player.body));
  const rimTint = uniform(new Color(...GHOST_TINTS.player.rim));
  // The back half swings from side to side, like the tail of the real one.
  const ghostPosition = positionLocal.add(
    vec3(
      sin(positionGeometry.z.mul(5).add(phase))
        .mul(smoothstep(0.05, -0.45, positionGeometry.z))
        .mul(sway),
      0,
      0,
    ),
  );
  const ghostDepth = new MeshBasicNodeMaterial({
    transparent: true,
    colorWrite: false,
    // Fins are single sheets, seen from both sides.
    side: DoubleSide,
    forceSinglePass: true,
  });
  ghostDepth.name = "GhostDepthMaterial";
  ghostDepth.positionNode = ghostPosition;
  const ghostPip = new MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
  });
  ghostPip.name = "GhostPipMaterial";
  ghostPip.positionNode = ghostPosition;
  const ghostRim = smoothstep(
    0.3,
    1,
    abs(dot(normalView, positionViewDirection)).oneMinus(),
  );
  const ghostShade = attribute("ghostShade", "float");
  const ghostTint = mix(
    mix(vec3(0.005, 0.01, 0.06), bodyTint, smoothstep(0.2, 0.55, ghostShade)),
    vec3(0.9, 0.98, 1),
    smoothstep(0.8, 1, ghostShade),
  );
  ghostPip.colorNode = mix(ghostTint, rimTint, ghostRim.mul(0.8));
  ghostPip.opacityNode = ghostRim.mul(0.25).add(0.6).mul(opacity);

  return {
    parts: {
      ghostPip,
      ghostDepth,
      setGhost(newOpacity, newSway, newPhase, byAgent) {
        const { body, rim } = GHOST_TINTS[byAgent ? "agent" : "player"];
        bodyTint.value.setRGB(...body);
        rimTint.value.setRGB(...rim);
        opacity.value = newOpacity;
        sway.value = newSway;
        phase.value = newPhase;
      },
    },
    dispose() {
      disposeAll([ghostPip, ghostDepth]);
    },
  };
}
