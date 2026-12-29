// The home as a glTF file (.glb), for Blender and other 3D programs: metres, y up, a node for each floor and each thing in it.
// The view's own drawing (its light, shadows, marks and see-through copies) stays behind.

import * as THREE from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';

/** A part of the home with a name of its own in the file. */
export interface ExportPart {
  name: string;
  objects: THREE.Object3D[];
}

const isMesh = (object: THREE.Object3D): object is THREE.Mesh => object instanceof THREE.Mesh;

/** What the view shows about the home and is not of it: glows, marks, a wall's see-through copy. */
function isOfTheView(object: THREE.Object3D): boolean {
  return !object.visible || !!object.userData.ghost || object instanceof THREE.Light;
}

/** The materials of the file, one for each of the view's: what glTF knows of it. */
class PlainMaterials {
  private readonly bySource = new Map<THREE.Material, THREE.MeshStandardMaterial | null>();

  /** The file's material for the view's own; null: it draws a light or a mark, not a thing. */
  of(source: THREE.Material): THREE.MeshStandardMaterial | null {
    const known = this.bySource.get(source);
    if (known !== undefined) return known;
    const made = this.make(source);
    this.bySource.set(source, made);
    return made;
  }

  private make(source: THREE.Material): THREE.MeshStandardMaterial | null {
    if (!source.visible || source.blending !== THREE.NormalBlending || !source.depthTest) return null;
    const isStandard = source instanceof THREE.MeshStandardMaterial;
    if (!isStandard && !(source instanceof THREE.MeshBasicMaterial)) return null;
    const plain = new THREE.MeshStandardMaterial({
      color: source.color,
      map: source.map,
      transparent: source.transparent,
      opacity: source.opacity,
      alphaTest: source.alphaTest,
      side: source.side,
      vertexColors: source.vertexColors,
      roughness: isStandard ? source.roughness : 1,
      metalness: isStandard ? source.metalness : 0,
    });
    plain.name = source.name || `#${source.color.getHexString()}`;
    return plain;
  }

  dispose(): void {
    for (const material of this.bySource.values()) material?.dispose();
  }
}

/** The mesh as the file has it; null: nothing of it is drawn as a thing. */
function plainMesh(source: THREE.Mesh, materials: PlainMaterials): THREE.Mesh | null {
  const sources = Array.isArray(source.material) ? source.material : [source.material];
  const plain = sources.map(material => materials.of(material));
  if (!source.geometry.getAttribute('position') || plain.every(material => !material)) return null;
  // the detail drawn now is a range of the geometry's indices: its own copy, as the view goes on changing it
  const geometry = new THREE.BufferGeometry();
  const names = ['position', 'normal', 'uv', ...(sources.some(own => own.vertexColors) ? ['color'] : [])];
  for (const name of names) {
    const attribute = source.geometry.getAttribute(name);
    if (attribute) geometry.setAttribute(name, attribute);
  }
  geometry.setIndex(source.geometry.index);
  geometry.setDrawRange(source.geometry.drawRange.start, source.geometry.drawRange.count);
  if (!Array.isArray(source.material)) return new THREE.Mesh(geometry, plain[0]!);
  const kept = source.geometry.groups.filter(group => group.count > 0 && plain[group.materialIndex ?? 0]);
  if (!kept.length) return null;
  for (const {start, count, materialIndex} of kept) geometry.addGroup(start, count, materialIndex);
  return new THREE.Mesh(
    geometry,
    plain.map(material => material ?? plain.find(Boolean)!),
  );
}

function plainCopy(source: THREE.Object3D, materials: PlainMaterials): THREE.Object3D | null {
  if (isOfTheView(source)) return null;
  const mesh = isMesh(source) ? plainMesh(source, materials) : null;
  const children = source.children.flatMap(child => plainCopy(child, materials) ?? []);
  if (!mesh && !children.length) return null;
  const copy = mesh ?? new THREE.Group();
  copy.name = source.userData.exportName ?? source.name;
  source.updateMatrix();
  source.matrix.decompose(copy.position, copy.quaternion, copy.scale);
  if (children.length) copy.add(...children);
  return copy;
}

/**
 * The home's parts as a scene of plain meshes: what the file is written from. `groundFloorY`: how high the ground floor's floor
 * is in the view, where the top floor's is 0; in the file the ground floor's is.
 */
export function plainHome(
  parts: ExportPart[],
  groundFloorY = 0,
  materials = new PlainMaterials(),
): THREE.Scene {
  const home = new THREE.Scene();
  home.name = 'Home';
  for (const {name, objects} of parts) {
    const part = new THREE.Group();
    part.name = name;
    part.position.y = -groundFloorY;
    for (const object of objects) {
      const copy = plainCopy(object, materials);
      if (copy) part.add(copy);
    }
    if (part.children.length) home.add(part);
  }
  return home;
}

/** The home's parts as the bytes of a .glb file. */
export async function homeGlb(parts: ExportPart[], groundFloorY: number): Promise<ArrayBuffer> {
  const materials = new PlainMaterials();
  try {
    const written = await new GLTFExporter().parseAsync(plainHome(parts, groundFloorY, materials), {
      binary: true,
    });
    if (!(written instanceof ArrayBuffer)) throw new Error('glTF: no binary file');
    return written;
  } finally {
    materials.dispose();
  }
}
