import type { ActiveCaptureFlash3d } from "../vfx/vfxState.js";
import type {
  PlannedCaptureFlash3d,
  PlannedScorePopup3d,
} from "./plannedScene.js";
import type { SceneContext } from "./sceneContext.js";

export function planScorePopups({
  vfx,
  still,
}: SceneContext): PlannedScorePopup3d[] {
  if (still) return [];
  return vfx.scorePopups.map((popup) => {
    const { x, y, z, points, color, ageSec, durationSec } = popup;
    const progress = Math.min(1, ageSec / Math.max(0.01, durationSec));
    return {
      x,
      y: y + progress * 0.72,
      z,
      points,
      label: popup.label ?? String(Math.max(0, Math.round(points))),
      emphasis: popup.emphasis ?? "normal",
      color,
      progress,
      pop:
        Math.min(1, 0.3 + ageSec * 14) +
        0.55 * Math.exp(-ageSec * 11) * Math.sin(ageSec * 26),
    };
  });
}

function flashShape(
  kind: ActiveCaptureFlash3d["kind"],
  progress: number,
): { readonly scale: number; readonly opacity: number } {
  switch (kind) {
    case "white_burst":
      // An impact star: it snaps open and is gone before it can hide anything.
      return {
        scale: 0.9 + Math.min(1, progress * 3.2) * 0.75,
        opacity: Math.max(0.1, 1 - progress),
      };
    case "capture_ring":
      return {
        scale: 0.35 + (1 - (1 - progress) ** 2.4) * 0.95,
        opacity: Math.max(0.1, 1 - progress),
      };
    case "shockwave":
      return {
        scale: 0.4 + (1 - (1 - progress) ** 2.6) * 2.3,
        opacity: Math.max(0.03, (1 - progress) ** 1.4),
      };
    case "scorch":
      return {
        scale: 1,
        opacity: Math.max(0.03, Math.min(1, (1 - progress) * 1.7) * 0.62),
      };
    case "frost_sweep":
      return {
        scale: 0.8 + progress * 6.5,
        opacity: Math.max(0.04, (1 - progress) * 0.72),
      };
  }
}

export function planCaptureFlashes({
  vfx,
  still,
}: SceneContext): PlannedCaptureFlash3d[] {
  if (still) return [];
  return vfx.captureFlashes.map((flash) => {
    const { x, y, z, kind, color, ageSec, durationSec, size = 1 } = flash;
    const progress = Math.min(1, ageSec / Math.max(0.01, durationSec));
    const { scale, opacity } = flashShape(kind, progress);
    return {
      x,
      y,
      z,
      kind,
      scale: scale * size,
      opacity,
      color,
      glow: kind === "scorch" ? Math.max(0, 1 - progress * 3.5) ** 2 : 1,
    };
  });
}
