// The level of the ground round a home with a basement, seen from outside: a see-through plane at the foot of its ground floor,
// so what is under it reads as underground.

import * as THREE from 'three';

/** How far past the home the plane goes on, metres. */
const REACH_METRES = 4.5;
/** The share of the reach over which it fades out to nothing at its edge. */
const FADE_SHARE = 0.35;
const EARTH_COLOUR = 0x7f9268;
const EARTH_OPACITY = 0.55;
const FADE_PIXELS = 128;

/** An opacity map: full over the home, fading out towards every edge. `inner`: the home's share of the plane, across and deep. */
function fadeMap(inner: [number, number]): THREE.DataTexture {
  const data = new Uint8Array(FADE_PIXELS * FADE_PIXELS * 4);
  // how far a place is into the rim round the home, 0 at the home and 1 at the plane's edge
  const rim = (pixel: number, share: number): number => {
    const across = Math.abs(((pixel + 0.5) / FADE_PIXELS) * 2 - 1);
    return Math.max(0, (across - share) / (1 - share));
  };
  for (let y = 0; y < FADE_PIXELS; y++)
    for (let x = 0; x < FADE_PIXELS; x++) {
      const out = Math.min(1, Math.hypot(rim(x, inner[0]), rim(y, inner[1])));
      const left = 1 - THREE.MathUtils.smoothstep(out, 1 - FADE_SHARE, 1);
      data.fill(Math.round(left * 255), (y * FADE_PIXELS + x) * 4, (y * FADE_PIXELS + x) * 4 + 4);
    }
  const texture = new THREE.DataTexture(data, FADE_PIXELS, FADE_PIXELS);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** The plane round a home whose floors take up this box, at this height. */
export function earthPlane(home: THREE.Box3, height: number): THREE.Mesh {
  const size = home.getSize(new THREE.Vector3());
  const middle = home.getCenter(new THREE.Vector3());
  const [across, deep] = [size.x + 2 * REACH_METRES, size.z + 2 * REACH_METRES];
  const material = new THREE.MeshStandardMaterial({
    color: EARTH_COLOUR,
    roughness: 1,
    transparent: true,
    opacity: EARTH_OPACITY,
    alphaMap: fadeMap([size.x / across, size.z / deep]),
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(across, deep), material);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(middle.x, height, middle.z);
  plane.receiveShadow = true;
  // a tap goes through it to the home
  plane.raycast = () => {};
  return plane;
}

export function disposeEarth(plane: THREE.Mesh): void {
  const material = plane.material as THREE.MeshStandardMaterial;
  material.alphaMap?.dispose();
  material.dispose();
  plane.geometry.dispose();
}
