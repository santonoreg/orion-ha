import test from 'node:test';
import assert from 'node:assert/strict';
import {facesApart, hasFacadeWalls} from './wall-faces.ts';
import {prism} from './plan-shapes.ts';
import type {PlacedOpening, Room} from './types.ts';

const room = (over: Partial<Room> = {}): Room => ({
  id: 'r',
  name: 'Room',
  polygon: [
    [0, 0],
    [4, 0],
    [4, 3],
    [0, 3],
  ],
  ...over,
});
// the wall along the room's bottom side, 0.3 m thick, cut in two by a window from 1 to 2 m
const wall = (from: number, to: number) =>
  prism(
    [
      [
        [
          [from, -0.3],
          [to, -0.3],
          [to, 0],
          [from, 0],
          [from, -0.3],
        ],
      ],
    ],
    0.9,
    2.1,
  );
const window = {kind: 'window', room: 'r', a: [1, -0.15], b: [2, -0.15]} as unknown as PlacedOpening;
/** How many faces (two triangles each) of the wall take each material. */
const faces = (geometry: ReturnType<typeof wall>): Record<number, number> =>
  Object.fromEntries(
    geometry!.groups.filter(g => g.materialIndex).map(({materialIndex, count}) => [materialIndex, count / 6]),
  );

test('wall faces: a face into the room is inside, the others are outside by the way they look', () => {
  // 1 inside, 2 S, 3 E, 4 N, 5 W
  assert.deepEqual(faces(facesApart(wall(0, 4), [room()], [])), {1: 1, 2: 1, 3: 1, 5: 1});
});

test("wall faces: a window's lining is inside", () => {
  assert.deepEqual(faces(facesApart(wall(0, 1), [room()], [window])), {1: 2, 2: 1, 5: 1});
});

test("wall faces: a balcony's walls are the facade's until they have a finish of their own", () => {
  const balcony = room({rail: [1, null, null, null]});
  assert.equal(hasFacadeWalls(balcony), true);
  assert.deepEqual(faces(facesApart(wall(0, 4), [balcony], [])), {2: 1, 3: 1, 4: 1, 5: 1});
  assert.equal(hasFacadeWalls({...balcony, wall: 'brick'}), false);
});

test('wall faces: no triangle is lost or doubled', () => {
  const before = wall(0, 4)!;
  const after = facesApart(wall(0, 4), [room()], [])!;
  const corners = (geometry: typeof before): string[] => {
    const {array} = geometry.getAttribute('position');
    return Array.from({length: array.length / 9}, (_, i) => array.slice(i * 9, i * 9 + 9).join()).sort();
  };
  assert.deepEqual(corners(after), corners(before));
});
