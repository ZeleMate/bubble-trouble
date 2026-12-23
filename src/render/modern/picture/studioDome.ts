import {
  BackSide,
  BufferAttribute,
  Color,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
} from "three";
import { smoothRamp } from "../meshSketch.js";
import type { ModernThemePalette } from "../palette3d.js";

/**
 * What shiny things reflect: water that brightens towards a rippled window of daylight overhead,
 * dark reef along the horizon, and sand that throws warm light back up.
 */
export function createStudioDome(
  palette: ModernThemePalette,
): Mesh<SphereGeometry, MeshBasicMaterial> {
  const zenith = new Color(palette.iblZenithColor);
  const horizon = new Color(palette.iblHorizonColor);
  const nadir = new Color(palette.iblNadirColor);
  const sand = new Color(palette.seabed);
  const warm = new Color(palette.iblWarmBounceColor);
  const cool = new Color(palette.iblCoolBounceColor);

  const dome = new SphereGeometry(20, 96, 64);
  const position = dome.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const color = new Color();
  const mark = new Color();
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i) / 20;
    const y = position.getY(i) / 20;
    const z = position.getZ(i) / 20;
    if (y >= 0) {
      color.lerpColors(horizon, zenith, smoothRamp(0.05, 0.85, y) * 0.75);
      const ripple = surfaceRipple(x * 7, z * 7);
      const window = smoothRamp(0.74, 0.88, y + (ripple - 0.5) * 0.12);
      color.lerp(mark.copy(zenith).multiplyScalar(2.6 + ripple * 2.2), window);
      const angle = Math.atan2(z, x);
      const reef =
        0.1 +
        0.09 * Math.sin(angle * 5 + 1) +
        0.06 * Math.sin(angle * 11) +
        0.03 * Math.sin(angle * 23);
      color.lerp(mark.copy(nadir).multiplyScalar(0.8), y < reef ? 0.75 : 0);
      // Lamps and lit coral show as soft spots left and right.
      const glow = smoothRamp(
        0.32,
        0.02,
        Math.hypot(Math.abs(x) - 0.96, y - 0.14),
      );
      color.lerp(mark.copy(warm).multiplyScalar(1.7), glow);
      const chill = smoothRamp(
        0.36,
        0.02,
        Math.hypot(Math.abs(z) - 0.95, y - 0.24),
      );
      color.lerp(mark.copy(cool).multiplyScalar(1.2), chill * 0.8);
    } else {
      color.lerpColors(nadir, sand, smoothRamp(0.05, 0.6, -y) * 0.42);
    }
    color.toArray(colors, i * 3);
  }
  dome.setAttribute("color", new BufferAttribute(colors, 3));
  const material = new MeshBasicMaterial({
    vertexColors: true,
    side: BackSide,
  });
  return new Mesh(dome, material);
}

/** Height of a ripple in the reflected water surface, from 0 to 1. */
function surfaceRipple(x: number, z: number): number {
  return (
    0.5 +
    0.25 * Math.sin(x * 1.9 + Math.sin(z * 1.3) * 1.6) +
    0.25 * Math.sin(z * 2.3 + Math.sin(x * 1.1) * 1.9)
  );
}
