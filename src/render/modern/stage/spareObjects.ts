import type { Material, Object3D, Scene } from "three";

/** Objects that are made when they are first needed. Later they wait, hidden, for the next time. */
export class SpareObjects<
  T extends Object3D & { readonly material: Material },
> {
  private readonly scene: Scene;
  private readonly make: () => T;
  private readonly max: number;
  private readonly made: T[] = [];

  constructor(scene: Scene, max: number, make: () => T) {
    this.scene = scene;
    this.max = max;
    this.make = make;
  }

  /** Show one object for each of these, as far as there may be so many. */
  show<S>(specs: readonly S[], place: (object: T, spec: S) => void): void {
    for (const [i, spec] of specs.slice(0, this.max).entries()) {
      const object = this.made[i] ?? this.add();
      object.visible = true;
      place(object, spec);
    }
    for (const spare of this.made.slice(specs.length)) {
      spare.visible = false;
    }
  }

  /** The first of them, for a rehearsal. */
  first(): T {
    return this.made[0] ?? this.add();
  }

  dispose(): void {
    for (const object of this.made) object.material.dispose();
  }

  private add(): T {
    const object = this.make();
    object.visible = false;
    this.scene.add(object);
    this.made.push(object);
    return object;
  }
}
