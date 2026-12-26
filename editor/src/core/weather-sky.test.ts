// The weather round the home in the plain view (weather-sky.ts), without a GPU: what each condition shows, that nothing falls
// where the home stands, how it changes, and when it is drawn.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {WeatherSky, dryPlaceOf, placesRound, skyOf} from './weather-sky.ts';

const SIZE = new THREE.Vector2(780, 700);
const HOME = dryPlaceOf([
  [
    [
      [0, 0],
      [8, 0],
      [8, 6],
      [0, 6],
      [0, 0],
    ],
  ],
])!;
const FRAME_MS = 50;

function partsOf(sky: WeatherSky): Record<'sky' | 'rain' | 'snow' | 'fog', THREE.Mesh> {
  const [behind, rain, snow, fog] = sky.group.children as THREE.Mesh[];
  return {sky: behind, rain, snow, fog};
}
const uniformsOf = (sky: WeatherSky): Record<string, THREE.IUniform> =>
  (partsOf(sky).sky.material as THREE.ShaderMaterial).uniforms;

/** Steps the sky for so many seconds; the moment it ends at, ms. */
function run(sky: WeatherSky, seconds: number, from = 0): number {
  let now = from;
  for (; now < from + seconds * 1000; now += FRAME_MS) sky.step(now, SIZE, 1, false);
  return now;
}

test('each condition of Home Assistant shows its own weather; an unknown one leaves the plain background', () => {
  assert.equal(skyOf('sunny')!.clouds, 0);
  assert.ok(skyOf('pouring')!.rain > skyOf('rainy')!.rain);
  assert.ok(skyOf('snowy')!.snow > 0 && !skyOf('snowy')!.rain);
  assert.equal(skyOf('fog')!.fog, 1);
  assert.equal(skyOf('lightning')!.storm, 1);
  assert.equal(skyOf('lightning')!.rain, 0);
  for (const unknown of [undefined, null, '', 'unavailable', 'unknown', 'exceptional', 'toString'])
    assert.equal(skyOf(unknown), null);
});

test('nothing falls where a floor stands, and it falls on every side of the home', () => {
  const aside = dryPlaceOf(
    [
      [
        [
          [0, 0],
          [4, 0],
          [4, 4],
          [0, 0],
        ],
      ],
    ],
    12,
  )!;
  assert.deepEqual([aside.left, aside.right, aside.back, aside.front], [12, 16, -4, 0]);
  const places = placesRound([HOME, aside], 500, 0.3);
  assert.equal(places.length, 500);
  for (const {left, right, back, front} of [HOME, aside])
    assert.ok(!places.some(([x, z]) => x > left && x < right && z > back && z < front));
  assert.ok(places.some(([x]) => x < 0) && places.some(([x]) => x > 16));
  assert.ok(places.some(([, z]) => z > 0) && places.some(([, z]) => z < -6));
  assert.equal(dryPlaceOf([]), null);
});

test('rain comes with its condition and goes, bit by bit, with it', () => {
  const sky = new WeatherSky();
  sky.setHome([HOME], -0.2, 2.8);
  const {rain, snow, fog} = partsOf(sky);
  assert.equal(sky.isShown, false);
  assert.equal(sky.setWeather(skyOf('rainy')), true);
  assert.equal(sky.setWeather(skyOf('rainy')), false, 'the same weather is no news');
  let now = run(sky, 2);
  assert.equal(uniformsOf(sky).shown.value, 1);
  assert.deepEqual([rain.visible, snow.visible, fog.visible], [true, false, false]);
  sky.setWeather(skyOf('sunny'));
  sky.step(now + FRAME_MS, SIZE, 1, false);
  assert.equal(rain.visible, true, 'not gone at once');
  now = run(sky, 2, now);
  assert.equal(rain.visible, false);
  sky.setWeather(null);
  assert.equal(sky.isShown, true, 'fading out');
  run(sky, 2, now);
  assert.equal(sky.isShown, false);
});

test('with reduced motion the weather is a still picture, there at once', () => {
  const sky = new WeatherSky();
  sky.setHome([HOME], 0, 2.8);
  sky.setLight(true, false);
  sky.setWeather(skyOf('snowy'));
  sky.step(1000, SIZE, 2, true);
  sky.step(2000, SIZE, 2, true);
  const {time, drift, shown, night} = uniformsOf(sky);
  assert.deepEqual([time.value, drift.value, shown.value, night.value], [0, 0, 1, 1]);
  assert.equal(partsOf(sky).snow.visible, true);
});

test('clouds are drawn less often than rain, and a lightning flash is soft and seldom', () => {
  const sky = new WeatherSky();
  sky.setHome([HOME], 0, 2.8);
  sky.setWeather(skyOf('cloudy'));
  run(sky, 2);
  assert.equal(sky.isDue(1050, 1000), false);
  assert.equal(sky.isDue(1090, 1000), true);
  sky.setWeather(skyOf('lightning-rainy'));
  let now = run(sky, 3, 5000);
  assert.equal(sky.isDue(1050, 1000), true);
  let flashes = 0;
  let last = 0;
  for (const end = now + 60_000; now < end; now += FRAME_MS) {
    sky.step(now, SIZE, 1, false);
    const flash = uniformsOf(sky).flash.value;
    assert.ok(flash >= 0 && flash <= 1);
    if (flash > last) flashes++;
    last = flash;
  }
  assert.ok(flashes >= 3 && flashes <= 9, String(flashes));
});

test('a tap goes through the weather', () => {
  const sky = new WeatherSky();
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
  assert.equal(ray.intersectObject(sky.group).length, 0);
});
