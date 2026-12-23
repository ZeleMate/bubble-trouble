import { DataTexture, LinearFilter, RGBAFormat } from "three";
import { texture, vec2 } from "three/tsl";
import type { Node, TextureNode } from "three/webgpu";
import { ARENA_HEIGHT, ARENA_WIDTH } from "../../../sim/index.js";

/** A small picture of the whole Arena, seen from above, that is painted again while playing. */
export interface ArenaPicture {
  /** What the picture shows at a place in the world, given as x and z. */
  at(place: Node<"vec2">): TextureNode;
  paint(texels: Uint8Array): void;
  dispose(): void;
}

/** Until it is painted for the first time, all bytes of the picture are `fill`. */
export function createArenaPicture(
  name: string,
  cols: number,
  rows: number,
  fill: number,
): ArenaPicture {
  const data = new Uint8Array(cols * rows * 4).fill(fill);
  const map = new DataTexture(data, cols, rows, RGBAFormat);
  map.name = name;
  map.magFilter = LinearFilter;
  map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return {
    at: (place) =>
      texture(map, place.div(vec2(ARENA_WIDTH, ARENA_HEIGHT)).add(0.5)),
    paint(texels) {
      data.set(texels);
      map.needsUpdate = true;
    },
    dispose() {
      map.dispose();
    },
  };
}
