// The walls fading away and coming back as the home is turned (wall-fade.ts), without a GPU: what is shown when, what a frame
// draws with and that everything is put back; and the see-through wall left of one (ghost-wall.ts).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {drawInOrder} from './depth-order.ts';
import {GhostWall} from './ghost-wall.ts';
import {WallFades, fadeStep} from './wall-fade.ts';

const WALL_HEIGHT = 2.7;
const FRAME_SECONDS = 1 / 60;

/** A wall of two bands, as geometry.ts cuts one at a window: under its sill and over its head. */
function wall(): {group: THREE.Group; low: THREE.Mesh; high: THREE.Mesh; paint: THREE.Material} {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial();
  const band = (bottom: number, top: number): THREE.Mesh => {
    const geometry = new THREE.BoxGeometry(3, top - bottom, 0.2);
    geometry.translate(0, (bottom + top) / 2, 0);
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material[]>(geometry, [paint, paint]);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  return {group, low: band(0, 0.9), high: band(2.1, WALL_HEIGHT), paint};
}

/** The fades, with what they tell the view: how many times the shadows changed. */
function fadesWithShadows(): {fades: WallFades; shadows: {changes: number}} {
  const shadows = {changes: 0};
  // no GPU: no programs, nothing to wait for
  const renderer = {info: {programs: []}, compile: () => {}} as unknown as THREE.WebGLRenderer;
  const fades = new WallFades({
    renderer,
    scene: new THREE.Scene(),
    camera: new THREE.OrthographicCamera(),
    shadowsChanged: () => {
      shadows.changes += 1;
    },
  });
  fades.prepare('a home');
  return {fades, shadows};
}

function sync(fades: WallFades, group: THREE.Object3D, shown: boolean, instant = false): number {
  fades.startSync();
  return fades.show(group, shown, {instant});
}

test('a step goes a share of the way left, ends at the end and does not jump after a late frame', () => {
  const first = fadeStep(1, 0, FRAME_SECONDS);
  const second = fadeStep(first, 0, FRAME_SECONDS);
  assert.ok(first < 1 && second < first);
  assert.ok(1 - first > first - second, 'quick at first, softer after');
  assert.equal(fadeStep(0.001, 0, FRAME_SECONDS), 0);
  assert.equal(fadeStep(1, 0, 5), fadeStep(1, 0, 0.05));
});

test('a wall is as it should be at once when the home is first drawn, and fades when the view turns', () => {
  const {fades, shadows} = fadesWithShadows();
  const {group} = wall();
  assert.equal(sync(fades, group, false), 0);
  assert.equal(group.visible, false);
  assert.equal(fades.busy, false);
  sync(fades, group, true);
  assert.equal(fades.busy, true);
  assert.equal(group.visible, true);
  assert.equal(shadows.changes, 2, 'hidden at first, then on its way');
  let frames = 0;
  while (fades.step(FRAME_SECONDS)) {
    sync(fades, group, true);
    frames += 1;
  }
  assert.ok(frames > 20 && frames < 90, `${frames} frames: under a second and a half`);
  assert.equal(sync(fades, group, true), 1);
  assert.equal(shadows.changes, 2, 'the shadow map is drawn once a fade');
});

test('a wall on its way out takes no tap and is hidden at the end', () => {
  const {fades} = fadesWithShadows();
  const {group} = wall();
  sync(fades, group, true);
  sync(fades, group, false);
  assert.equal(fades.isLeaving(group), true);
  fades.step(FRAME_SECONDS);
  assert.equal(group.visible, true);
  fades.finish();
  assert.equal(fades.isLeaving(group), false);
  assert.equal(group.visible, false);
  assert.equal(sync(fades, group, false), 0);
});

test('seen another way, or shown again after it was away, the home is as it is at once', () => {
  const {fades} = fadesWithShadows();
  const {group} = wall();
  sync(fades, group, true);
  assert.equal(sync(fades, group, false, true), 0);
  assert.equal(fades.busy, false);
  // another floor was shown for a while
  fades.startSync();
  fades.startSync();
  assert.equal(sync(fades, group, true), 1);
  assert.equal(fades.busy, false);
});

test('a frame draws the wall see-through and everything is put back after it', () => {
  const {fades} = fadesWithShadows();
  const {group, low, high, paint} = wall();
  sync(fades, group, true);
  sync(fades, group, false);
  let share = 1;
  while (fades.step(FRAME_SECONDS)) {
    share = sync(fades, group, false);
    if (share < 0.6) break;
  }
  const own = [low.material, high.material];
  const undress = fades.dress();
  const [top, sides] = low.material as THREE.Material[];
  assert.notEqual(sides, paint);
  assert.equal(top, sides, 'one copy of one paint');
  assert.equal(sides.transparent, true);
  assert.equal(sides.opacity, share);
  assert.equal(low.castShadow, false, 'its shadow goes as it starts to');
  assert.equal(fades.ownMaterialOf(low), paint, 'its own is known while it is changed');
  undress();
  assert.deepEqual([low.material, high.material], own);
  assert.equal(low.castShadow, true);
  assert.deepEqual([paint.transparent, paint.opacity], [false, 1]);
});

test('two walls on their way at once fade each by its own share, with one program', () => {
  const {fades} = fadesWithShadows();
  const first = wall();
  const second = wall();
  second.group.traverse(part => {
    if (part instanceof THREE.Mesh) part.material = [first.paint, first.paint];
  });
  const both = (shownSecond: boolean): void => {
    fades.startSync();
    fades.show(first.group, false);
    fades.show(second.group, shownSecond);
  };
  fades.startSync();
  fades.show(first.group, true);
  fades.show(second.group, true);
  both(true);
  for (let i = 0; i < 12; i++) {
    fades.step(FRAME_SECONDS);
    both(true);
  }
  both(false);
  for (let i = 0; i < 16; i++) {
    fades.step(FRAME_SECONDS);
    both(false);
  }
  const undress = fades.dress();
  const [, firstPaint] = first.low.material as THREE.Material[];
  const [, secondPaint] = second.low.material as THREE.Material[];
  assert.notEqual(firstPaint.opacity, secondPaint.opacity);
  assert.equal(firstPaint.customProgramCacheKey(), secondPaint.customProgramCacheKey());
  undress();
});

test('what hangs on a wall goes with it', () => {
  const {fades} = fadesWithShadows();
  const {group} = wall();
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({opacity: 0.8, transparent: true}));
  halo.position.y = 2;
  const hanging = {hanging: () => [halo]};
  fades.startSync();
  fades.show(group, true, hanging);
  fades.startSync();
  fades.show(group, false, hanging);
  for (let i = 0; i < 12; i++) {
    fades.step(FRAME_SECONDS);
    fades.startSync();
    fades.show(group, false, hanging);
  }
  const own = halo.material;
  const undress = fades.dress();
  assert.ok(halo.material.opacity < 0.4, 'fainter than its own 0.8');
  undress();
  assert.equal(halo.material, own);
});

test("a faded copy keeps what a material changes in three.js's shader itself", () => {
  const {fades} = fadesWithShadows();
  const {group, low} = wall();
  const wood = new THREE.MeshPhysicalMaterial();
  wood.onBeforeCompile = () => {};
  wood.customProgramCacheKey = () => 'wood';
  low.material = wood;
  sync(fades, group, true);
  sync(fades, group, false);
  fades.step(FRAME_SECONDS);
  const undress = fades.dress();
  const faded = low.material as THREE.Material;
  undress();
  assert.equal(faded.onBeforeCompile, wood.onBeforeCompile);
  assert.equal(faded.customProgramCacheKey(), 'wood');
});

test('what is left of a wall is its outer face and its top, in one layer', () => {
  const box = (bottom: number, top: number): THREE.BufferGeometry =>
    new THREE.BoxGeometry(3, top - bottom, 0.2).translate(0, (bottom + top) / 2, 0);
  const paint = new THREE.MeshStandardMaterial({color: 0xeeeeee});
  const cap = new THREE.MeshStandardMaterial({color: 0x111111});
  const bands = [
    {geometry: box(0, 0.9), isTop: false},
    {geometry: null, isTop: false},
    {geometry: box(0.9, WALL_HEIGHT), isTop: true},
  ];
  const ghost = new GhostWall(bands, new THREE.Vector3(0, 0, 1), paint, cap);
  assert.equal(ghost.group.visible, false, 'the wall itself stands there');
  const [face, top] = ghost.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
  assert.equal(face.geometry.getAttribute('position').count, 2 * 6, "each band's outer face");
  assert.equal(top.geometry.getAttribute('position').count, 6, 'not where one band stands on another');
  ghost.show(1);
  assert.equal(ghost.group.visible, true);
  assert.ok(face.material.opacity > 0 && face.material.opacity < 0.5);
  assert.equal(face.material.color.getHex(), 0xeeeeee);
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 0.5, 5), new THREE.Vector3(0, 0, -1));
  assert.equal(ray.intersectObject(ghost.group).length, 0, 'a tap goes through it');
});

test('until its shaders are ready a wall goes at once, as nothing may hold a turn up', () => {
  const programs: Array<{isReady: () => boolean; getUniforms: () => void; getAttributes: () => void}> = [];
  let isCompiled = false;
  const compile = (): void => {
    programs.push({isReady: () => isCompiled, getUniforms: () => {}, getAttributes: () => {}});
  };
  const renderer = {info: {programs}, compile} as unknown as THREE.WebGLRenderer;
  const fades = new WallFades({
    renderer,
    scene: new THREE.Scene(),
    camera: new THREE.OrthographicCamera(),
    shadowsChanged: () => {},
  });
  const {group, low, paint} = wall();
  sync(fades, group, true);
  fades.prepare('a home');
  assert.equal(programs.length, 1);
  assert.deepEqual(low.material, [paint, paint], 'put back after its copy is compiled');
  assert.equal(sync(fades, group, false), 0, 'still compiling');
  isCompiled = true;
  fades.prepare('a home');
  sync(fades, group, true);
  assert.equal(fades.busy, true, 'ready');
  fades.finish();
  // a lamp's new material was compiled since: the light the walls are drawn in may be another
  compile();
  assert.equal(sync(fades, group, false), 0);
  assert.equal(fades.busy, false);
});

test('making the shaders ready leaves a wall where it stands, with a place in the order by its own paint', () => {
  const programs: unknown[] = [];
  const renderer = {info: {programs}, compile: () => {}} as unknown as THREE.WebGLRenderer;
  const scene = new THREE.Scene();
  const fades = new WallFades({
    renderer,
    scene,
    camera: new THREE.OrthographicCamera(),
    shadowsChanged: () => {},
  });
  const {group, low, paint} = wall();
  scene.add(group);
  const paintsAskedFor: THREE.Material[] = [];
  drawInOrder(scene, mesh => {
    paintsAskedFor.push(fades.ownMaterialOf(mesh));
    return 3;
  });
  scene.updateMatrixWorld(true);
  const stands = [...low.matrixWorld.elements];
  sync(fades, group, true);
  fades.prepare('a home');
  assert.deepEqual(paintsAskedFor, [paint, paint]);
  assert.deepEqual([...low.matrixWorld.elements], stands);
});
