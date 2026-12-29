// Which of a wall's faces look into a room and which out of the home: the two have finishes of their own (scene.ts). A wall is
// one solid through its thickness, so its faces are told apart by what lies in front of each.

import * as THREE from 'three';
import {pointIn} from './geometry.ts';
import {openToSky} from './overhang.ts';
import type {FacadeSideId, PlacedOpening, Point, Room} from './types.ts';

/** The materials' order of a wall drawn by facesApart: its top, its faces inside, then those outside by the way they look. */
export const OUTSIDE_FACES: readonly FacadeSideId[] = ['S', 'E', 'N', 'W'];
const INSIDE_FACE = 1;
const FIRST_OUTSIDE_FACE = 2;

/** How far in front of a face it is looked what lies there, metres. */
const LOOK_AHEAD = 0.09;
/** A face this near the middle line of an opening is the opening's lining, metres. */
const LINING_REACH = 0.25;

/** The side a face looking this way on the plan is on. */
function sideLooked([x, y]: Point): FacadeSideId {
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'E' : 'W';
  return y > 0 ? 'N' : 'S';
}

/** Whether a point is inside an opening, by its line on the plan. */
function isInOpening([x, y]: Point, {a, b}: PlacedOpening): boolean {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.hypot(dx, dy);
  if (!length) return false;
  const along = ((x - a[0]) * dx + (y - a[1]) * dy) / length;
  const across = Math.abs((x - a[0]) * dy - (y - a[1]) * dx) / length;
  return along > 0 && along < length && across < LINING_REACH;
}

/** A balcony's or a terrace's walls are the facade's, unless its walls have a finish of their own. */
export const hasFacadeWalls = (room: Room): boolean =>
  openToSky(room) && !room.wall && !(room.wf ?? []).some(Boolean);

/**
 * A wall's solid (plan-shapes.ts prism: its lids, then its sides) with its sides sorted into those inside the home, windows'
 * and doors' linings too, and those outside, one part for each way they look: the materials' order is the top, inside, then OUTSIDE_FACES.
 */
export function facesApart<Geometry extends THREE.BufferGeometry>(
  geometry: Geometry | null,
  rooms: Room[],
  openings: PlacedOpening[],
): Geometry | null {
  const sides = geometry?.groups.find(group => group.materialIndex === 1);
  if (!geometry || !sides) return geometry;
  const indoors = rooms.filter(room => !room.solid && !hasFacadeWalls(room));
  const places = geometry.getAttribute('position');
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  const triangle = new THREE.Triangle();
  const normal = new THREE.Vector3();
  const partOf = (first: number): number => {
    corners.forEach((corner, index) => corner.fromBufferAttribute(places, first + index));
    triangle.set(...corners).getNormal(normal);
    // the middle of the face's length: its two triangles, halves of one rectangle, share it
    const xs = corners.map(corner => corner.x);
    const zs = corners.map(corner => corner.z);
    const at: Point = [
      (Math.min(...xs) + Math.max(...xs)) / 2 + normal.x * LOOK_AHEAD,
      -((Math.min(...zs) + Math.max(...zs)) / 2 + normal.z * LOOK_AHEAD),
    ];
    if (indoors.some(room => pointIn(at, room.polygon))) return INSIDE_FACE;
    if (openings.some(opening => isInOpening(at, opening))) return INSIDE_FACE;
    return FIRST_OUTSIDE_FACE + OUTSIDE_FACES.indexOf(sideLooked([normal.x, -normal.z]));
  };
  const parts: number[][] = Array.from({length: FIRST_OUTSIDE_FACE + OUTSIDE_FACES.length}, () => []);
  for (let first = sides.start; first + 2 < sides.start + sides.count; first += 3)
    parts[partOf(first)].push(first);
  for (const attribute of Object.values(geometry.attributes)) {
    const {array, itemSize} = attribute;
    const before = array.slice();
    let at = sides.start * itemSize;
    for (const first of parts.flat()) {
      array.set(before.subarray(first * itemSize, (first + 3) * itemSize), at);
      at += 3 * itemSize;
    }
  }
  const lids = geometry.groups.filter(group => group !== sides);
  geometry.clearGroups();
  for (const {start, count, materialIndex} of lids) geometry.addGroup(start, count, materialIndex);
  let start = sides.start;
  parts.forEach((faces, part) => {
    if (faces.length) geometry.addGroup(start, faces.length * 3, part);
    start += faces.length * 3;
  });
  return geometry;
}
