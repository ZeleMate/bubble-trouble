import {
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Vector3,
  type Material,
} from "three";
import { vec3 } from "three/tsl";
import { type ModernThemePalette } from "../../src/render/modern/palette3d.js";
import {
  type AimTint,
  type SharedTslMaterials,
} from "../../src/render/modern/tslMaterials.js";
import type { ModernRenderBackend } from "../../src/render/modern/webgpuPipeline.js";

export function createFakeMaterials(): {
  /** How often the water has moved. */
  ripples: { count: number };
  glow: { peak: number; pearlPeak: number };
  mirror: { peak: number };
  /** The colour of the way of a pushed Bubble. */
  aim: { tint: AimTint | null };
  ghost: { opacity: number; byAgent: boolean };
  /** Materials of characters that bring their own light. */
  lit: Set<Material>;
  /** The point that Bubbles and walls must not hide. */
  inView: Vector3;
  materials: SharedTslMaterials;
  isDisposed: () => boolean;
  getUpdateCount: () => number;
} {
  let disposed = false;
  let updates = 0;
  const ripples = { count: 0 };
  const glow = { peak: 0, pearlPeak: 0 };
  const mirror = { peak: 0 };
  const lit = new Set<Material>();
  const aim: { tint: AimTint | null } = { tint: null };
  const ghost = { opacity: 0, byAgent: false };
  const bubbleTiers = {
    0: new MeshPhysicalMaterial({
      color: "#E8F7FF",
      transparent: true,
    }) as never,
    1: new MeshPhysicalMaterial({
      color: "#3FA9F5",
      transparent: true,
    }) as never,
    2: new MeshPhysicalMaterial({
      color: "#B66CFF",
      transparent: true,
    }) as never,
    3: new MeshPhysicalMaterial({
      color: "#FFBE2E",
      transparent: true,
    }) as never,
  };
  const floor = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const wall = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const innerWall = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const reefSolid = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const reefFlora = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const seabedSand = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const toyGlow = new MeshStandardMaterial({ color: "#ffffff" }) as never;
  const airBead = new MeshBasicMaterial({ color: "#ffffff" }) as never;
  const canopy = new MeshBasicMaterial({ color: "#ffffff" }) as never;
  const godRay = new MeshBasicMaterial({ color: "#ffffff" }) as never;
  const current = new MeshBasicMaterial({ color: "#74F2FF" }) as never;
  const biolum = new MeshStandardMaterial({ color: "#38F2D6" }) as never;
  const aimThread = new MeshBasicMaterial({ color: "#6BF4FF" }) as never;
  const ghostPip = new MeshBasicMaterial({ color: "#8CD8FF" }) as never;
  const ghostDepth = new MeshBasicMaterial() as never;
  const aimTargetRipple = new MeshBasicMaterial({ color: "#6BF4FF" }) as never;
  const telegraphFissure = new MeshBasicMaterial({ color: "#FF4D29" }) as never;
  const finGossamerSss = new MeshStandardMaterial({
    color: "#FFD280",
  }) as never;
  const urchinSpineSss = new MeshStandardMaterial({
    color: "#22192E",
  }) as never;
  const krakenVolcanicMantle = new MeshStandardMaterial({
    color: "#ffffff",
    vertexColors: true,
  }) as never;
  const magmaCaldera = new MeshBasicMaterial({ color: "#FF5A1F" }) as never;

  const inView = new Vector3();

  const materials: SharedTslMaterials = {
    trappedShell: bubbleTiers[0],
    incubatingShell: bubbleTiers[1],
    getBubbleTierMaterial(remainingBounces) {
      if (remainingBounces >= 3) return bubbleTiers[3];
      if (remainingBounces === 2) return bubbleTiers[2];
      if (remainingBounces === 1) return bubbleTiers[1];
      return bubbleTiers[0];
    },
    reefCausticsFloor: floor,
    reefCausticsWall: wall,
    reefCausticsInnerWall: innerWall,
    sunlight: vec3(1, 1, 1),
    reefSolid,
    reefFlora,
    seabedSand,
    planktonGlow: airBead,
    fireball: toyGlow,
    airBead,
    toyGlow,
    mine: toyGlow,
    bounceRing: toyGlow,
    snellsWindowCanopy: canopy,
    godRayCurtain: godRay,
    mantaGlide: reefSolid,
    fishSwim: reefSolid,
    aimThread,
    ghostPip,
    ghostDepth,
    aimTargetRipple,
    telegraphFissure,
    finGossamerSss,
    urchinSpineSss,
    krakenVolcanicMantle,
    magmaCaldera,
    currentFlow: current,
    biolumEmissive: biolum,
    setCameraRayTargets: (_camera, pip) => {
      inView.set(pip.x, pip.y, pip.z);
    },
    setAimTint: (tint) => {
      aim.tint = tint;
    },
    setGhost: (opacity, _sway, _phase, byAgent) => {
      ghost.opacity = opacity;
      ghost.byAgent = byAgent;
    },
    setReefPulses: () => undefined,
    setRipples: () => {
      ripples.count += 1;
    },
    setStoneGlow: (texels) => {
      glow.peak = Math.max(...texels);
    },
    lightCharacter: (material) => {
      lit.add(material);
    },
    createKrakenHide: () => krakenVolcanicMantle,
    setKrakenHeat: () => undefined,
    setFloorMirror: (texels) => {
      mirror.peak = Math.max(...texels);
    },
    setPearlGlow: (texels) => {
      glow.pearlPeak = Math.max(...texels);
    },
    setSunlight: () => undefined,
    update: () => {
      updates += 1;
    },
    dispose: () => {
      disposed = true;
      for (const m of Object.values(bubbleTiers)) {
        (m as unknown as MeshPhysicalMaterial).dispose();
      }
      (floor as unknown as MeshStandardMaterial).dispose();
      (wall as unknown as MeshStandardMaterial).dispose();
      (innerWall as unknown as MeshStandardMaterial).dispose();
      (reefSolid as unknown as MeshStandardMaterial).dispose();
      (reefFlora as unknown as MeshStandardMaterial).dispose();
      (seabedSand as unknown as MeshStandardMaterial).dispose();
      (toyGlow as unknown as MeshStandardMaterial).dispose();
      (airBead as unknown as MeshBasicMaterial).dispose();
      (canopy as unknown as MeshBasicMaterial).dispose();
      (godRay as unknown as MeshBasicMaterial).dispose();
      (aimThread as unknown as MeshBasicMaterial).dispose();
      (aimTargetRipple as unknown as MeshBasicMaterial).dispose();
      (telegraphFissure as unknown as MeshBasicMaterial).dispose();
      (finGossamerSss as unknown as MeshStandardMaterial).dispose();
      (urchinSpineSss as unknown as MeshStandardMaterial).dispose();
      (krakenVolcanicMantle as unknown as MeshStandardMaterial).dispose();
      (magmaCaldera as unknown as MeshBasicMaterial).dispose();
      (current as unknown as MeshBasicMaterial).dispose();
      (biolum as unknown as MeshStandardMaterial).dispose();
    },
  };

  return {
    ripples,
    glow,
    mirror,
    lit,
    inView,
    aim,
    ghost,
    materials,
    isDisposed: () => disposed,
    getUpdateCount: () => updates,
  };
}

/** Smallest buffer inspectGlbBuffer() accepts: a header and an empty JSON chunk. */
export function encodeEmptyGlb(): ArrayBuffer {
  const buffer = new ArrayBuffer(24);
  const view = new DataView(buffer);
  [0x46546c67, 2, 24, 4, 0x4e4f534a].forEach((word, i) => {
    view.setUint32(i * 4, word, true);
  });
  new Uint8Array(buffer, 20).set(new TextEncoder().encode("{}  "));
  return buffer;
}

export function createFakeBackend(
  doc: Document,
  isWebGLFallback = false,
): {
  backend: ModernRenderBackend;
  calls: {
    render: number;
    applyOptions: number;
    setSize: number;
    dispose: number;
  };
  envThemes: ModernThemePalette["theme"][];
  /** How many waves bend each picture. */
  waterBends: number[];
  /** Whether bubbles hide each picture. */
  dives: boolean[];
} {
  const canvas = doc.createElement("canvas");
  const calls = { render: 0, applyOptions: 0, setSize: 0, dispose: 0 };
  const envThemes: ModernThemePalette["theme"][] = [];
  const waterBends: number[] = [];
  const dives: boolean[] = [];

  const backend: ModernRenderBackend = {
    canvas,
    isWebGLFallback,
    maxAnisotropy: 8,
    applyOptions: () => {
      calls.applyOptions += 1;
    },
    setEnvironmentTheme: (palette) => {
      envThemes.push(palette.theme);
    },
    setWaterBends: (bends) => {
      waterBends.push(bends.length);
    },
    setDive: (curtain) => {
      dives.push(curtain !== null);
    },
    render: () => {
      calls.render += 1;
    },
    setSize: () => {
      calls.setSize += 1;
    },
    dispose: () => {
      calls.dispose += 1;
      canvas.remove();
    },
  };

  return { backend, calls, envThemes, waterBends, dives };
}
