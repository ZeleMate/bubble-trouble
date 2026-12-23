import {
  Group,
  Mesh,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";

/** Named parts of a model that the views move on their own. An override may lack some. */
export interface ModelSubGroups {
  readonly body: Group | null;
  readonly limbs: Group | null;
  readonly telegraph: Group | null;
  readonly armorPlates: Group | null;
  readonly eyes: Group | null;
  readonly tentacles: Group | null;
}

export function findModelSubGroups(root: Object3D): ModelSubGroups {
  const findGroup = (name: string): Group | null => {
    const found = root.getObjectByName(name);
    return found instanceof Group ? found : null;
  };
  return {
    body: findGroup("body"),
    limbs: findGroup("limbs"),
    telegraph: findGroup("telegraph"),
    armorPlates: findGroup("armor_plates"),
    eyes: findGroup("eyes"),
    tentacles: findGroup("tentacles"),
  };
}

export function addGroup(name: string, parent: Group): Group {
  const group = new Group();
  group.name = name;
  parent.add(group);
  return group;
}

export interface Placement {
  readonly name?: string;
  readonly at?: readonly [x: number, y: number, z: number];
  /** Turned around x, y and z, in radians. */
  readonly turn?: readonly [x: number, y: number, z: number];
  /** `none` for light and glass, `caught` for what lies flat on the floor. */
  readonly shadow?: "cast" | "caught" | "none";
}

/** Solid parts throw and catch shadows, unless `shadow` says otherwise. */
export function addMesh(
  parent: Object3D,
  geometry: BufferGeometry,
  material: Material,
  { name = "", at = [0, 0, 0], turn = [0, 0, 0], shadow = "cast" }: Placement,
): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(...at);
  mesh.rotation.set(...turn);
  mesh.castShadow = shadow === "cast";
  mesh.receiveShadow = shadow !== "none";
  parent.add(mesh);
  return mesh;
}
