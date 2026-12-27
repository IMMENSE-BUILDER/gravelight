import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Joins meshes that share a material and never move relative to `root`, so they cost one draw call. */
export function fuse(root: THREE.Object3D, keep: readonly THREE.Object3D[] = []): void {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert(), sets = new Map<THREE.Material, THREE.Mesh[]>();
  const visit = (o: THREE.Object3D): void => {
    if (keep.includes(o)) return;
    if (o instanceof THREE.Mesh && o.geometry.attributes.bake) sets.set(o.material as THREE.Material, [...(sets.get(o.material as THREE.Material) ?? []), o]);
    o.children.forEach(visit);
  };
  root.children.forEach(visit);
  for (const [mat, list] of sets) {
    if (list.length < 2) continue;
    const parts = list.map((m) => (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(inverse.clone().multiply(m.matrixWorld)));
    const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
    mesh.castShadow = list[0].castShadow;
    for (const p of parts) p.dispose();
    for (const m of list) { m.removeFromParent(); m.geometry.dispose(); }
    root.add(mesh);
  }
}
