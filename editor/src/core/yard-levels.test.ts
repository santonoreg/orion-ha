// The ground of a plot with heights (yard-levels.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {yardGround, yardPieces} from './yard-levels.ts';
import {validYard} from './yard.ts';
import type {Point, Yard, YardBed} from './types.ts';

const square = (x: number, y: number, side: number): Point[] => [
  [x, y],
  [x + side, y],
  [x + side, y + side],
  [x, y + side],
];
const plot = (...beds: YardBed[]): Yard => ({
  boundary: square(0, 0, 10),
  surface: 'grass',
  fences: ['none', 'none', 'none', 'none'],
  height: 1,
  stonePosts: false,
  gates: [],
  beds,
  plants: [],
});
const plain = new THREE.MeshBasicMaterial();
const ground = (yard: Yard, basement = 0): THREE.Group => {
  const made = yardGround(yard, () => plain, basement);
  assert.ok(made);
  return new THREE.Group().add(...made);
};
/** What is hit first looking straight down at a place: its height; undefined: nothing. */
const heightAt = (group: THREE.Group, [x, y]: Point): number | undefined => {
  group.updateMatrixWorld(true);
  const down = new THREE.Raycaster(new THREE.Vector3(x, 20, -y), new THREE.Vector3(0, -1, 0));
  return down.intersectObject(group, true)[0]?.point.y;
};
const near = (a: number | undefined, b: number): void =>
  assert.ok(a !== undefined && Math.abs(a - b) < 0.03, `${a} ${b}`);

test('a plot with no heights and no opening stays flat', () => {
  assert.equal(yardPieces(plot({polygon: square(1, 1, 2), surface: 'tile'})), null);
  assert.equal(
    yardGround(plot(), () => plain, 2.5),
    null,
  );
});

test('each patch lies at its height, the later over the earlier, and an opening is a hole', () => {
  const group = ground(
    plot(
      {polygon: square(1, 1, 4), surface: 'tile', level: -1},
      {polygon: square(2, 2, 1), surface: 'stone', level: 0.5},
      {polygon: square(7, 7, 2), surface: 'opening', level: -0.5},
    ),
  );
  near(heightAt(group, [9.5, 5]), 0);
  near(heightAt(group, [4, 4]), -1);
  near(heightAt(group, [2.5, 2.5]), 0.5);
  assert.equal(heightAt(group, [8, 8]), undefined);
});

test('walls stand between the heights and face the lower side', () => {
  const group = ground(plot({polygon: square(4, 4, 2), surface: 'tile', level: -2}));
  group.updateMatrixWorld(true);
  // from inside the pit its wall is met; looked at from behind, through the ground, it is not
  const look = (from: THREE.Vector3, to: THREE.Vector3): number =>
    new THREE.Raycaster(from, to).intersectObject(group, true).length;
  assert.equal(look(new THREE.Vector3(5, -1, -5), new THREE.Vector3(1, 0, 0)), 1);
  assert.equal(look(new THREE.Vector3(8, -1, -5), new THREE.Vector3(-1, 0, 0)), 1);
});

test('the block of earth goes down past the basement', () => {
  const group = ground(plot({polygon: square(4, 4, 2), surface: 'tile', level: -1}), 2.5);
  const box = new THREE.Box3().setFromObject(group);
  assert.ok(box.min.y < -2.5 && box.min.y > -3.2);
  assert.ok(Math.abs(box.max.x - 10) < 1e-6 && Math.abs(box.max.z) < 1e-6);
});

test('a height that is no height is refused', () => {
  const bed = {polygon: square(4, 4, 2), surface: 'tile'};
  assert.ok(validYard(plot({...bed, level: -1.5})));
  assert.ok(!validYard(plot({...bed, level: 40})));
  assert.ok(!validYard(plot({...bed, level: '1' as unknown as number})));
});
