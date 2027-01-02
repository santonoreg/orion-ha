// The ground of a plot whose patches have heights of their own: each patch takes its place out of the ground under it, the ground
// stands up to the lower pieces in walls, and the whole plot is a block of earth down past its lowest piece.
import * as THREE from 'three';
import pc from 'polygon-clipping';
import {closed, toShapes} from './plan-shapes.ts';
import {OPENING, insideLot} from './yard.ts';
import type {MultiPolygon, Point, Yard} from './types.ts';

/** The plot's own ground lies this much under the floors of the house, as a flat plot's does. */
const GROUND_METRES = -0.026;
/** How far the block of earth goes on under the lowest piece. */
const EARTH_UNDER_METRES = 0.35;
/** How finely an edge is looked along for what lies beside it, and how far from it. */
const STEP_METRES = 0.05;
const BESIDE_METRES = 0.012;
const wallMaterial = new THREE.MeshStandardMaterial({color: 0xe6e0cf, roughness: 0.95});
const earthMaterial = new THREE.MeshStandardMaterial({color: 0x8a7358, roughness: 1});

interface Piece {
  shape: MultiPolygon;
  surface: string;
  level: number;
}

/** Upright faces gathered in one geometry, facing out of the higher piece. */
class Walls {
  private readonly corners: number[] = [];
  private readonly normals: number[] = [];
  add([ax, ay]: Point, [bx, by]: Point, bottom: number, top: number): void {
    const length = Math.hypot(bx - ax, by - ay);
    // polygon-clipping's outer rings turn left and its holes right: the piece is always on the left, and its wall faces right
    const [nx, nz] = [(by - ay) / length, (bx - ax) / length];
    const [a0, b0] = [[ax, bottom, -ay] as const, [bx, bottom, -by] as const];
    const [a1, b1] = [[ax, top, -ay] as const, [bx, top, -by] as const];
    for (const corner of [a0, b0, b1, a0, b1, a1]) {
      this.corners.push(...corner);
      this.normals.push(nx, 0, nz);
    }
  }
  mesh(material: THREE.Material): THREE.Mesh | null {
    if (!this.corners.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.corners, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

const cut = (shape: MultiPolygon, away: MultiPolygon): MultiPolygon =>
  // with nothing to take away too: its rings then turn the way the walls count on
  away.length ? pc.difference(shape, away) : pc.union(shape);

/** The plot's ground in pieces, each later patch over the earlier ones; null: a flat plot with no opening. */
export function yardPieces(yard: Yard): Piece[] | null {
  if (!yard.beds.some(bed => bed.level || bed.surface === OPENING)) return null;
  const layers: Piece[] = [
    {shape: [[closed(yard.boundary)]], surface: yard.surface, level: 0},
    ...yard.beds.map(bed => ({
      shape: [[closed(bed.polygon)]],
      surface: bed.surface,
      level: bed.level ?? 0,
    })),
  ];
  return layers
    .map((piece, i) => ({
      ...piece,
      shape: cut(
        piece.shape,
        layers.slice(i + 1).flatMap(l => l.shape),
      ),
    }))
    .filter(piece => piece.shape.length);
}

/** The level of the topmost layer at a place; null: outside the plot. */
function levelAt(yard: Yard, place: Point): number | null {
  if (!insideLot(place, yard.boundary)) return null;
  return yard.beds.findLast(bed => insideLot(place, bed.polygon))?.level ?? 0;
}

/** The ground in 3D, its block of earth past a basement so deep; null: a flat plot, drawn as it always was. */
export function yardGround(
  yard: Yard,
  finish: (surface: string) => THREE.Material,
  basement: number,
): THREE.Object3D[] | null {
  const pieces = yardPieces(yard);
  if (!pieces) return null;
  const made: THREE.Object3D[] = [];
  const walls = new Walls();
  const earth = new Walls();
  const foot = Math.min(-basement, ...pieces.map(piece => piece.level)) - EARTH_UNDER_METRES;
  for (const piece of pieces) {
    for (const ring of piece.shape.flat())
      for (let i = 0; i + 1 < ring.length; i++)
        edgeWalls(yard, ring[i], ring[i + 1], piece.level, (from, to, beside) => {
          if (beside === null) earth.add(from, to, foot, piece.level + GROUND_METRES);
          else if (beside < piece.level)
            walls.add(from, to, beside + GROUND_METRES, piece.level + GROUND_METRES);
        });
  }
  // one mesh for each surface, whatever its pieces' heights
  for (const surface of new Set(pieces.map(piece => piece.surface))) {
    if (surface === OPENING) continue;
    const mesh = new THREE.Mesh(
      groundGeometry(pieces.filter(piece => piece.surface === surface)),
      finish(surface),
    );
    mesh.receiveShadow = true;
    made.push(mesh);
  }
  for (const mesh of [walls.mesh(wallMaterial), earth.mesh(earthMaterial)]) if (mesh) made.push(mesh);
  return made;
}

/** The runs of an edge with the same level beside them. */
function edgeWalls(
  yard: Yard,
  a: Point,
  b: Point,
  level: number,
  wall: (from: Point, to: Point, beside: number | null) => void,
): void {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < 1e-6) return;
  const steps = Math.max(1, Math.round(length / STEP_METRES));
  const at = (f: number, aside = 0): Point => [
    a[0] + (b[0] - a[0]) * f + ((b[1] - a[1]) / length) * aside,
    a[1] + (b[1] - a[1]) * f - ((b[0] - a[0]) / length) * aside,
  ];
  let start = 0;
  let beside = levelAt(yard, at(0.5 / steps, BESIDE_METRES));
  for (let i = 1; i <= steps; i++) {
    const next = i < steps ? levelAt(yard, at((i + 0.5) / steps, BESIDE_METRES)) : undefined;
    if (next === beside) continue;
    if (beside !== level) wall(at(start / steps), at(i / steps), beside);
    start = i;
    beside = next ?? null;
  }
}

/** The pieces' tops as one geometry, their pictures laid along the plan's metres. */
function groundGeometry(pieces: Piece[]): THREE.BufferGeometry {
  const corners: number[] = [];
  const places: number[] = [];
  for (const piece of pieces) {
    const flat = new THREE.ShapeGeometry(toShapes(piece.shape));
    const position = flat.getAttribute('position');
    for (const index of flat.index!.array) {
      const [x, y] = [position.getX(index), position.getY(index)];
      corners.push(x, piece.level + GROUND_METRES, -y);
      places.push(x, y);
    }
    flat.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(places, 2));
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      places.flatMap((_, i) => (i % 2 ? [] : [0, 1, 0])),
      3,
    ),
  );
  return geometry;
}
