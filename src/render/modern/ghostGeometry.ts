import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  Vector3,
  type Material,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import type { ModelRegistry } from "./modelRegistry.js";

/** How bright a part of Pip is, so that the ghost keeps its face. */
function shadesOf(source: BufferGeometry, material: Material): number[] {
  const tint = new Color(1, 1, 1);
  if ("color" in material && material.color instanceof Color) {
    tint.copy(material.color);
  }
  const colors = material.vertexColors ? source.getAttribute("color") : null;
  const color = new Color();
  return Array.from(
    { length: source.getAttribute("position").count },
    (_, i) => {
      color.copy(tint);
      if (colors !== null) {
        color.r *= colors.getX(i);
        color.g *= colors.getY(i);
        color.b *= colors.getZ(i);
      }
      return Math.sqrt(0.3 * color.r + 0.59 * color.g + 0.11 * color.b);
    },
  );
}

/**
 * Pip as one mesh for the ghost. It has no colours, only light and dark parts.
 */
export function buildGhostGeometry(
  models: Pick<ModelRegistry, "createInstance">,
): BufferGeometry {
  const pip = models.createInstance("pip");
  pip.castModel?.pose({ lid: 1 });
  pip.root.updateMatrixWorld(true);
  const parts: BufferGeometry[] = [];
  const point = new Vector3();
  pip.root.traverseVisible((object) => {
    if (!(object instanceof Mesh)) {
      return;
    }
    const mesh = object as Mesh;
    const material = [mesh.material].flat()[0];
    if (material === undefined) {
      return;
    }
    const source =
      mesh.geometry.index === null
        ? mesh.geometry.clone()
        : mesh.geometry.toNonIndexed();
    const position = source.getAttribute("position");
    const places: number[] = [];
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      places.push(point.x, point.y, point.z);
    }
    const part = new BufferGeometry();
    part.setAttribute("position", new Float32BufferAttribute(places, 3));
    if (!source.hasAttribute("normal")) {
      source.computeVertexNormals();
    }
    const normal = source.getAttribute("normal");
    const directions: number[] = [];
    for (let i = 0; i < normal.count; i += 1) {
      point.fromBufferAttribute(normal, i).transformDirection(mesh.matrixWorld);
      directions.push(point.x, point.y, point.z);
    }
    part.setAttribute("normal", new Float32BufferAttribute(directions, 3));
    part.setAttribute(
      "ghostShade",
      new Float32BufferAttribute(shadesOf(source, material), 1),
    );
    source.dispose();
    parts.push(part);
  });
  // A custom model may have nothing to draw.
  const whole =
    parts.length > 0 ? mergeGeometries(parts, false) : new BufferGeometry();
  for (const part of parts) {
    part.dispose();
  }
  pip.dispose();
  return whole;
}
