// What is left to see of an exterior wall on the camera's side while the home is looked into: its outer face alone, see-through,
// with a stronger line along its top. One layer of it, whatever bands the wall is cut into, so it is as clear everywhere.
import * as THREE from 'three';

/** How much of the wall's colour is laid over the rooms behind it, and of its top's. */
const FACE_OPACITY = 0.16;
const TOP_OPACITY = 0.55;
/** A face turned this way or more is the wall's outer one (or its top): the cosine between them. */
const FACES_OUT = 0.5;

/** A part of a wall: a prism, and whether it goes up to the wall's top. */
export interface GhostBand {
  geometry: THREE.BufferGeometry | null;
  isTop: boolean;
}

/** The corners of the triangles of `geometry` turned `way`, three numbers each. */
function facesTurned(geometry: THREE.BufferGeometry, way: THREE.Vector3): number[] {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const places = flat.getAttribute('position');
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  const triangle = new THREE.Triangle();
  const normal = new THREE.Vector3();
  const found: number[] = [];
  for (let first = 0; first + 2 < places.count; first += 3) {
    corners.forEach((corner, index) => corner.fromBufferAttribute(places, first + index));
    triangle.set(...corners).getNormal(normal);
    if (normal.dot(way) > FACES_OUT) for (const corner of corners) found.push(corner.x, corner.y, corner.z);
  }
  if (flat !== geometry) flat.dispose();
  return found;
}

const UP = new THREE.Vector3(0, 1, 0);

/** The see-through wall. Its group goes where the wall's does; its geometries go with whoever clears that group. */
export class GhostWall {
  readonly group = new THREE.Group();
  private readonly face: THREE.MeshBasicMaterial;
  private readonly top: THREE.MeshBasicMaterial;
  private readonly wall: THREE.MeshStandardMaterial;
  private readonly cap: THREE.MeshStandardMaterial;

  /** `out`: the way the wall faces, out of the home. `wall`, `cap`: the materials of the wall and of its top. */
  constructor(
    bands: GhostBand[],
    out: THREE.Vector3,
    wall: THREE.MeshStandardMaterial,
    cap: THREE.MeshStandardMaterial,
  ) {
    this.wall = wall;
    this.cap = cap;
    // not lit: a lamp behind a wall that is hardly there would make a bright sheet of it
    const seeThrough = {transparent: true, depthWrite: false};
    this.face = new THREE.MeshBasicMaterial(seeThrough);
    this.top = new THREE.MeshBasicMaterial(seeThrough);
    // the thing that stands for a wall already counted: the light worked out inside and the taps pass it by
    this.group.userData.ghost = true;
    const solid = bands.filter(band => band.geometry !== null);
    this.add(
      solid.flatMap(({geometry}) => facesTurned(geometry!, out)),
      this.face,
    );
    this.add(
      solid.filter(band => band.isTop).flatMap(({geometry}) => facesTurned(geometry!, UP)),
      this.top,
    );
    this.show(0);
  }

  private add(corners: number[], material: THREE.Material): void {
    if (!corners.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.raycast = () => {};
    // the floor's own: its material goes as the floor is cleared
    mesh.userData.own = true;
    this.group.add(mesh);
  }

  /** `share`: 0, the wall itself stands there, to 1, only this is left of it. */
  show(share: number): void {
    this.group.visible = share > 0;
    this.face.opacity = FACE_OPACITY * share;
    this.top.opacity = TOP_OPACITY * share;
    this.face.color.copy(this.wall.color);
    this.top.color.copy(this.cap.color);
  }
}
