import {
  DoubleSide,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Material,
} from "three";
import type { CastMaterialFactory, CastSurface } from "../../cast/index.js";
import type { SharedCastModelId } from "./sharedCast.js";

const CHARACTER_MODEL_IDS: ReadonlySet<SharedCastModelId> =
  new Set<SharedCastModelId>([
    "pip",
    "drift_urchin",
    "pinch_crab",
    "ink_squid",
    "volt_jelly",
  ]);

/** What a surface of Pip or an Enemy is, for the light that it brings along. */
type CharacterPart = "body" | "eye" | "glint";

/** Fins and glowing parts have a light of their own already. */
const CHARACTER_PARTS: Readonly<
  Partial<Record<CastSurface["role"], CharacterPart>>
> = {
  skin: "body",
  shell: "body",
  spine: "body",
  bubble: "body",
  eye: "eye",
  glint: "glint",
};

/**
 * Turn a renderer-neutral `CastSurface` into a Modern PBR material tailored for WebGPU/WebGL2
 * lighting, backlit translucent fins, clearcoat shells, and selective HDR bloom.
 */
export function createModernCastMaterialFactory(
  modelId: SharedCastModelId,
): CastMaterialFactory {
  const create = createPlainCastMaterialFactory(modelId);
  if (!CHARACTER_MODEL_IDS.has(modelId)) {
    return create;
  }
  return (surface) => {
    const material = create(surface);
    material.userData.characterPart = CHARACTER_PARTS[surface.role];
    return material;
  };
}

function createPlainCastMaterialFactory(
  modelId: SharedCastModelId,
): CastMaterialFactory {
  return (surface: CastSurface): Material => {
    const opacity = surface.opacity ?? 1;
    const isTranslucent = opacity < 1;
    const baseColor = surface.vertexColors === true ? "#ffffff" : surface.color;
    const vertexColors = surface.vertexColors === true;

    if (surface.role === "glint") {
      return new MeshBasicMaterial({
        color: baseColor,
        vertexColors,
        ...(isTranslucent ? { transparent: true, opacity } : {}),
      });
    }

    if (surface.role === "glow") {
      const mat = new MeshStandardMaterial({
        color: baseColor,
        vertexColors,
        roughness: 0.2,
        metalness: 0.04,
        emissive: surface.vertexColors === true ? "#ff7a1c" : surface.color,
        emissiveIntensity: modelId === "abyssal_kraken" ? 1.65 : 1.35,
        ...(isTranslucent
          ? { transparent: true, opacity, depthWrite: false }
          : {}),
      });
      return mat;
    }

    if (surface.role === "fin") {
      const mat = new MeshStandardMaterial({
        color: baseColor,
        vertexColors,
        roughness: 0.26,
        metalness: 0.04,
        emissive: surface.color,
        emissiveIntensity: 0.32,
        transparent: true,
        opacity: 0.84,
        depthWrite: false,
        side: DoubleSide,
      });
      mat.userData.gossamerFin = true;
      return mat;
    }

    if (surface.role === "eye") {
      const isMoltenEye =
        modelId === "abyssal_kraken" &&
        (surface.color === "#ffbe28" || surface.color === "#ffe038");
      return new MeshStandardMaterial({
        color: baseColor,
        vertexColors,
        roughness: 0.1,
        metalness: 0.06,
        ...(isMoltenEye
          ? { emissive: "#ff9e18", emissiveIntensity: 1.25 }
          : {}),
      });
    }

    if (surface.role === "shell") {
      if (modelId === "pinch_crab") {
        return new MeshPhysicalMaterial({
          color: baseColor,
          vertexColors,
          roughness: 0.24,
          metalness: 0.12,
          clearcoat: 0.72,
          clearcoatRoughness: 0.16,
        });
      }
      const isGoldTrim =
        modelId === "abyssal_kraken" &&
        surface.color.toLowerCase() === "#d49a3a";
      const mat = new MeshStandardMaterial({
        color: baseColor,
        vertexColors,
        roughness: isGoldTrim ? 0.28 : 0.38,
        metalness: isGoldTrim ? 0.88 : 0.24,
      });
      if (isGoldTrim) {
        mat.userData.bronzeMap = true;
      } else if (modelId === "abyssal_kraken" && !vertexColors) {
        mat.userData.volcanicMap = true;
      }
      if (modelId === "abyssal_kraken" && !isGoldTrim) {
        mat.userData.krakenHide = true;
      }
      return mat;
    }

    if (surface.role === "spine") {
      const isUrchin = modelId === "drift_urchin";
      const mat = new MeshStandardMaterial({
        color: baseColor,
        vertexColors,
        roughness: isUrchin ? 0.24 : 0.3,
        metalness: isUrchin ? 0.14 : 0.24,
        ...(isUrchin ? { emissive: "#7c1248", emissiveIntensity: 0.34 } : {}),
      });
      mat.userData.krakenHide = modelId === "abyssal_kraken";
      return mat;
    }

    // Default: "skin" or "bubble"
    const mat = new MeshStandardMaterial({
      color: baseColor,
      vertexColors,
      roughness: Math.max(0.14, 0.56 - surface.gloss * 0.38),
      metalness: 0.06,
      ...(isTranslucent
        ? {
            transparent: true,
            opacity,
            depthWrite: false,
            side: DoubleSide,
            emissive: surface.color,
            emissiveIntensity: 0.35,
          }
        : modelId === "pip"
          ? { emissive: "#5e2900", emissiveIntensity: 0.16 }
          : modelId === "ink_squid"
            ? { emissive: "#38d8ff", emissiveIntensity: 0.18 }
            : {}),
    });
    mat.userData.krakenHide =
      (modelId === "abyssal_kraken" || modelId === "kraken_tentacle") &&
      !isTranslucent;
    return mat;
  };
}
