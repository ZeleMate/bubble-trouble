import { PointLight, Scene } from "three";
import { describe, expect, it } from "vitest";
import {
  SteadyRimLight,
  SteadySkyLight,
  SteadySunLight,
  createArenaLighting,
} from "../../src/render/modern/arenaLighting.js";

describe("arena lighting", () => {
  it("keeps the same shaders when lights switch on and off, from the first one on", () => {
    const scene = new Scene();
    const lighting = createArenaLighting(scene);
    const node = lighting.getNode(scene);
    const keyWith = (count: number): number => {
      node.setLights(Array.from({ length: count }, () => new PointLight()));
      return node.customCacheKey();
    };
    const dark = keyWith(0);
    expect(keyWith(1)).toBe(dark);
    expect(keyWith(13)).toBe(dark);
    expect(keyWith(0)).toBe(dark);
    expect(lighting.getNode(scene)).toBe(node);
  });

  it("leaves the sun, sky and rim light to the usual shader code", () => {
    const scene = new Scene();
    const node = createArenaLighting(scene).getNode(scene);
    const steady = [
      new SteadySunLight(),
      new SteadySkyLight(),
      new SteadyRimLight(),
    ];
    node.setLights([...steady, new PointLight()]);
    expect(node.getBuiltinLights()).toEqual(steady);
  });
});
