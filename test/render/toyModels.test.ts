import { Color, Group, Mesh, Vector3, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import {
  buildDynamite,
  CORD_BURNS,
  MINE_TURN,
  mineSparkPoint,
} from "../../src/render/modern/toyModels.js";

const makeSubGroup = (name: string, parent: Object3D): Group => {
  const group = new Group();
  group.name = name;
  parent.add(group);
  return group;
};

describe("models of Dynamite", () => {
  it.each(["dynamite_std", "dynamite_super"] as const)(
    "keeps the horns of %s off the seams that show the time left",
    (id) => {
      const hull = buildDynamite(id, makeSubGroup).getObjectByName("mine_hull");
      if (!(hull instanceof Mesh)) {
        throw new Error("Expected a hull");
      }
      const { attributes } = (hull as Mesh).geometry;
      const { position, color, minePart } = attributes;
      if (
        position === undefined ||
        color === undefined ||
        minePart === undefined
      ) {
        throw new Error("Expected a painted hull");
      }
      const ember = new Color("#FF9A3C");
      let tips = 0;
      for (let i = 0; i < position.count; i += 1) {
        if (minePart.getY(i) > 0 && Math.abs(color.getY(i) - ember.g) < 0.001) {
          tips += 1;
          const around =
            Math.atan2(position.getZ(i), position.getX(i)) + MINE_TURN;
          const turns = around / (Math.PI / 3);
          expect(Math.abs(turns - Math.round(turns))).toBeGreaterThan(0.3);
        }
      }
      expect(tips).toBeGreaterThan(0);
    },
  );

  it("moves the spark down the cord, and then keeps it at the collar", () => {
    const at = (burnt: number): Vector3 =>
      mineSparkPoint("dynamite_std", burnt, new Vector3());
    expect(at(0).y).toBeGreaterThan(at(CORD_BURNS / 2).y);
    expect(at(CORD_BURNS / 2).y).toBeGreaterThan(at(CORD_BURNS).y);
    expect(at(1)).toEqual(at(CORD_BURNS));
  });
});
