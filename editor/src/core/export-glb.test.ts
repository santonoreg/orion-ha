import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {plainHome} from './export-glb.ts';

const box = (material: THREE.Material | THREE.Material[]): THREE.Mesh =>
  new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
const names = (object: THREE.Object3D): string[] => object.children.map(child => child.name);

test('3D model file: a node for each floor, its things by their names, where they stand', () => {
  const chair = new THREE.Group();
  chair.userData.exportName = 'Chair';
  chair.position.set(1, 0, 2);
  chair.add(box(new THREE.MeshStandardMaterial({color: 0xff0000})));
  const home = plainHome([
    {name: 'Upstairs', objects: [chair]},
    {name: 'Roof', objects: []},
  ]);
  assert.deepEqual(names(home), ['Upstairs'], 'a part with nothing in it is left out');
  assert.deepEqual(names(home.children[0]), ['Chair']);
  assert.deepEqual(home.children[0].children[0].position.toArray(), [1, 0, 2]);
});

test("3D model file: the view's own glows, hidden things and see-through copies of walls stay out", () => {
  const hidden = box(new THREE.MeshStandardMaterial());
  hidden.visible = false;
  const glow = box(new THREE.MeshBasicMaterial({blending: THREE.AdditiveBlending}));
  const ghost = new THREE.Group().add(box(new THREE.MeshBasicMaterial()));
  ghost.userData.ghost = true;
  assert.deepEqual(
    plainHome([{name: 'Floor', objects: [hidden, glow, ghost, new THREE.PointLight()]}]).children,
    [],
  );
});

test('3D model file: only the detail drawn is in it, each face with its own material', () => {
  const mesh = box(
    Array.from({length: 6}, (_, side) => new THREE.MeshStandardMaterial({color: side, roughness: 0.4})),
  );
  const [copy] = plainHome([{name: 'Floor', objects: [mesh]}]).children[0].children as THREE.Mesh[];
  assert.equal(copy.geometry.groups.length, 6);
  assert.deepEqual(
    (copy.material as THREE.MeshStandardMaterial[]).map(material => material.color.getHex()),
    [0, 1, 2, 3, 4, 5],
  );
  mesh.geometry.setDrawRange(0, 12);
  const [part] = plainHome([{name: 'Floor', objects: [mesh]}]).children[0].children as THREE.Mesh[];
  mesh.geometry.setDrawRange(0, 36);
  assert.equal(part.geometry.drawRange.count, 12, "the view's next change of detail does not reach the file");
});

test("3D model file: the ground floor's floor is at height 0", () => {
  const upstairs = {name: 'Upstairs', objects: [box(new THREE.MeshStandardMaterial())]};
  assert.equal(plainHome([upstairs], -2.9).children[0].position.y, 2.9);
});
