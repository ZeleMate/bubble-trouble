import {
  BoxGeometry,
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Scene,
  Vector3,
} from "three";
import { describe, expect, it, vi } from "vitest";
import type { ModelId } from "../../src/render/modern/modelManifest.js";
import type { ModelInstance } from "../../src/render/modern/modelRegistry.js";
import {
  BUBBLE_RADIUS,
  BubbleRolls,
} from "../../src/render/modern/stage/bubbleRolls.js";
import { Headings } from "../../src/render/modern/stage/headings.js";
import { InstanceBatch } from "../../src/render/modern/stage/instanceBatch.js";
import { ModelPool } from "../../src/render/modern/stage/modelPool.js";
import { Rehearsal } from "../../src/render/modern/stage/rehearsal.js";
import { SpareObjects } from "../../src/render/modern/stage/spareObjects.js";
import type { Stage } from "../../src/render/modern/stage/stage.js";

function createBatch(
  scene: Scene,
  options: { readonly tinted?: boolean; readonly hideWhenEmpty?: boolean } = {},
): InstanceBatch {
  return new InstanceBatch(scene, {
    name: "batch",
    geometry: new BoxGeometry(),
    material: new MeshBasicMaterial(),
    max: 2,
    ...options,
  });
}

function placeOf(batch: InstanceBatch, index: number) {
  const matrix = new Matrix4();
  const position = new Vector3();
  const scale = new Vector3();
  batch.mesh.getMatrixAt(index, matrix);
  matrix.decompose(position, new Quaternion(), scale);
  return { position: position.toArray(), scale: scale.toArray() };
}

describe("InstanceBatch", () => {
  it("shows one copy per item, up to its room", () => {
    const batch = createBatch(new Scene());
    batch.fill([1, 2, 3], (x) => ({ x, y: 0, z: 0, scale: [1, x, 1] }));
    expect(batch.mesh.count).toBe(2);
    expect(placeOf(batch, 1)).toEqual({
      position: [2, 0, 0],
      scale: [1, 2, 1],
    });
    batch.fill([7], (x) => ({ x, y: 0, z: 0, scale: 0.5 }));
    expect(batch.mesh.count).toBe(1);
    expect(placeOf(batch, 0)).toEqual({
      position: [7, 0, 0],
      scale: [0.5, 0.5, 0.5],
    });
  });

  it("gives every copy its own colour", () => {
    const batch = createBatch(new Scene(), { tinted: true });
    batch.fill(["#ff0000", "#00ff00"], (color) => ({
      x: 0,
      y: 0,
      z: 0,
      color,
    }));
    const color = new Color();
    batch.mesh.getColorAt(1, color);
    expect(color.getHexString()).toBe("00ff00");
  });

  it("only hides an empty batch if it was asked to", () => {
    const scene = new Scene();
    const shown = createBatch(scene);
    const hidden = createBatch(scene, { hideWhenEmpty: true });
    shown.commit();
    hidden.commit();
    expect([shown.mesh.visible, hidden.mesh.visible]).toEqual([true, false]);
    hidden.fill([0], () => ({ x: 0, y: 0, z: 0 }));
    expect(hidden.mesh.visible).toBe(true);
  });
});

describe("SpareObjects", () => {
  it("makes objects when they are needed and hides the ones that are not", () => {
    const scene = new Scene();
    const material = new MeshBasicMaterial();
    const dispose = vi.spyOn(material, "dispose");
    const spares = new SpareObjects(
      scene,
      2,
      () => new Mesh(new BoxGeometry(), material),
    );
    const show = (places: readonly number[]): boolean[] => {
      spares.show(places, (mesh, x) => mesh.position.setX(x));
      return scene.children.map((child) => child.visible);
    };
    expect(show([])).toEqual([]);
    expect(show([4, 5, 6])).toEqual([true, true]);
    expect(show([8])).toEqual([true, false]);
    expect(scene.children[0]?.position.x).toBe(8);
    expect(spares.first()).toBe(scene.children[0]);
    spares.dispose();
    expect(dispose).toHaveBeenCalledTimes(2);
  });
});

describe("ModelPool", () => {
  function createPool() {
    const built: ModelId[] = [];
    const disposed: ModelId[] = [];
    const scene = new Scene();
    const models = {
      load: () => Promise.resolve({ overriddenCount: 0, warnings: [] }),
      dispose: () => undefined,
      createInstance: (modelId: ModelId): ModelInstance => {
        built.push(modelId);
        const root = new Group();
        return {
          modelId,
          root,
          isOverride: false,
          clips: [],
          subGroups: {
            body: null,
            limbs: null,
            telegraph: null,
            armorPlates: null,
            eyes: null,
            tentacles: null,
          },
          dispose: () => {
            root.removeFromParent();
            disposed.push(modelId);
          },
        };
      },
    };
    const pool = new ModelPool(
      { scene, models } as unknown as Stage,
      (instance) => ({ instance, dispose: () => undefined }),
    );
    return { pool, built, disposed, scene };
  }

  it("gives a parked model to the next of its kind", () => {
    const { pool, built } = createPool();
    const first = pool.use(1, "jewel");
    pool.endFrame();
    expect(pool.use(1, "jewel")).toBe(first);
    pool.endFrame();
    pool.endFrame();
    expect(first.instance.root.visible).toBe(false);
    expect(pool.use(2, "jewel")).toBe(first);
    expect(first.instance.root.visible).toBe(true);
    expect(built).toEqual(["jewel"]);
  });

  it("changes the model of an entity that turns into something else", () => {
    const { pool, built } = createPool();
    const mine = pool.use(1, "dynamite_std");
    pool.endFrame();
    const jewel = pool.use(1, "jewel");
    expect(jewel).not.toBe(mine);
    expect(mine.instance.root.visible).toBe(false);
    pool.endFrame();
    expect(jewel.instance.root.visible).toBe(true);
    expect(built).toEqual(["dynamite_std", "jewel"]);
  });

  it("doesn't park without end, and frees everything at last", () => {
    const { pool, disposed, scene } = createPool();
    for (let id = 0; id < 10; id += 1) pool.use(id, "jewel");
    pool.endFrame();
    pool.endFrame();
    expect(disposed).toHaveLength(2);
    pool.use(1, "jewel");
    pool.dispose();
    expect(disposed).toHaveLength(10);
    expect(scene.children).toEqual([]);
  });

  it("parks what it has rehearsed", () => {
    const { pool, built, scene } = createPool();
    const rehearsal = new Rehearsal(scene);
    const [jewel] = pool.rehearse(rehearsal, ["jewel"]);
    let wasVisible = false;
    rehearsal.run(() => {
      wasVisible = jewel?.instance.root.visible ?? false;
    });
    expect(wasVisible).toBe(true);
    expect(jewel?.instance.root.visible).toBe(false);
    expect(jewel?.instance.root.scale.x).toBe(1);
    expect(pool.use(1, "jewel")).toBe(jewel);
    expect(built).toEqual(["jewel"]);
  });
});

describe("Rehearsal", () => {
  it("shows everything once and puts it back", () => {
    const scene = new Scene();
    const empty = createBatch(scene, { hideWhenEmpty: true });
    const full = createBatch(scene);
    full.fill([5], (x) => ({ x, y: 0, z: 0 }));
    const object = new Group();
    object.position.set(1, 2, 3);
    object.visible = false;
    const rehearsal = new Rehearsal(scene);
    rehearsal.batch(empty);
    rehearsal.batch(full);
    rehearsal.object(object);
    rehearsal.material(new BoxGeometry(), new MeshBasicMaterial());
    const standIn = scene.children.at(-1);
    const seen: unknown[] = [];
    rehearsal.run(() => {
      seen.push(empty.mesh.count, object.visible, standIn?.visible);
    });
    expect(seen).toEqual([1, true, true]);
    expect(empty.isEmpty).toBe(true);
    expect(placeOf(full, 0).position).toEqual([5, 0, 0]);
    expect(object.visible).toBe(false);
    expect(object.position.toArray()).toEqual([1, 2, 3]);
    expect(standIn?.visible).toBe(false);
  });
});

describe("BubbleRolls", () => {
  const at = (x: number) => ({ entityId: 1, x, z: 0 });

  it("turns a Bubble once round for each circumference that it rolls", () => {
    const rolls = new BubbleRolls();
    const start = rolls.follow(at(0), false).clone();
    const quarter = (Math.PI * BUBBLE_RADIUS) / 2;
    const quarterTurn = rolls.follow(at(quarter), false).clone();
    expect(start.angleTo(quarterTurn)).toBeCloseTo(Math.PI / 2);
    for (const i of [2, 3, 4]) rolls.follow(at(quarter * i), false);
    const end = rolls.follow(at(quarter * 4), false);
    expect(start.angleTo(end)).toBeCloseTo(0);
  });

  it("doesn't roll over a jump or with motion off, and forgets who left", () => {
    const rolls = new BubbleRolls();
    const start = rolls.follow(at(0), false).clone();
    expect(rolls.follow(at(5), false).angleTo(start)).toBeCloseTo(0);
    expect(rolls.follow(at(5.5), true).angleTo(start)).toBeCloseTo(0);
    expect(rolls.follow(at(6), false).angleTo(start)).toBeGreaterThan(0.5);
    rolls.endFrame();
    rolls.endFrame();
    expect(rolls.follow(at(7), false).angleTo(start)).toBeCloseTo(0);
  });
});

describe("Headings", () => {
  it("swings an actor round over some frames, unless it is new or must snap", () => {
    const headings = new Headings();
    expect(headings.ease(1, 1, 0.016, false)).toBe(1);
    const next = headings.ease(1, 2, 0.016, false);
    expect(next).toBeGreaterThan(1);
    expect(next).toBeLessThan(2);
    expect(headings.ease(1, 2, 0.016, true)).toBe(2);
    headings.keepOnly((actor) => actor !== 1);
    expect(headings.ease(1, 0, 0.016, false)).toBe(0);
  });
});
