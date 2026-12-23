import { Mesh, MeshBasicMaterial, TorusGeometry, type Object3D } from "three";

/** A ring around a model at floor height, which shows what the model alone doesn't. */
export function createStatusRing(
  root: Object3D,
  height: number,
): Mesh<TorusGeometry, MeshBasicMaterial> {
  const ring = new Mesh(
    new TorusGeometry(0.41, 0.032, 6, 18),
    new MeshBasicMaterial({ color: "#ffffff", transparent: true }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = height;
  ring.visible = false;
  root.add(ring);
  return ring;
}
