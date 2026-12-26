// The weather round the home in the plain view: a sky behind it (clouds, the sun, stars and the moon), rain and snow in the air
// beside it, a fog over it. It moves by itself, so it is drawn over the home's kept picture (moving-layer.ts) and costs a few
// draw calls. Inside the walls nothing falls: the rooms are seen because their walls are see-through, not because it is open.
// The Sky island has weather of its own (island/).
import * as THREE from 'three';
import type {MultiPolygon} from './types.ts';

/** What of the weather is seen, each 0 to 1. */
export interface SkyWeather {
  clouds: number;
  rain: number;
  snow: number;
  fog: number;
  wind: number;
  storm: number;
}

const CALM: SkyWeather = {clouds: 0, rain: 0, snow: 0, fog: 0, wind: 0.2, storm: 0};
// Home Assistant's conditions. Day or night is the view's own: a provider may still say clear-night in the morning.
const CONDITIONS: Record<string, Partial<SkyWeather>> = {
  sunny: {},
  'clear-night': {},
  partlycloudy: {clouds: 0.55},
  cloudy: {clouds: 0.9},
  fog: {clouds: 0.7, fog: 1, wind: 0.1},
  windy: {clouds: 0.25, wind: 1},
  'windy-variant': {clouds: 0.7, wind: 1},
  rainy: {clouds: 0.9, rain: 0.55, wind: 0.35},
  pouring: {clouds: 1, rain: 1, wind: 0.6},
  lightning: {clouds: 1, wind: 0.6, storm: 1},
  'lightning-rainy': {clouds: 1, rain: 0.85, wind: 0.7, storm: 1},
  snowy: {clouds: 0.8, snow: 0.8},
  'snowy-rainy': {clouds: 0.9, rain: 0.35, snow: 0.45, wind: 0.35},
  hail: {clouds: 1, rain: 0.3, snow: 0.6, wind: 0.6},
};

/** The sky of a Home Assistant condition; null: none is known (no weather, or it is unavailable), and the plain background stays. */
export function skyOf(condition: string | null | undefined): SkyWeather | null {
  const known = condition && Object.hasOwn(CONDITIONS, condition) ? CONDITIONS[condition] : null;
  return known ? {...CALM, ...known} : null;
}

/** A part of the ground under a roof, or where rooms are seen from above, metres: nothing falls on it. */
export interface DryPlace {
  left: number;
  right: number;
  back: number;
  front: number;
}

/** Where a floor's outline stands in the 3D (the plan's y is minus z), `dx` metres aside. */
export function dryPlaceOf(footprint: MultiPolygon, dx = 0): DryPlace | null {
  const corners = footprint.flat(2);
  if (!corners.length) return null;
  const across = corners.map(([x]) => x + dx);
  const deep = corners.map(([, y]) => 0 - y);
  return {
    left: Math.min(...across),
    right: Math.max(...across),
    back: Math.min(...deep),
    front: Math.max(...deep),
  };
}

const isDry = (x: number, z: number, places: DryPlace[], margin: number): boolean =>
  places.some(
    ({left, right, back, front}) =>
      x > left - margin && x < right + margin && z > back - margin && z < front + margin,
  );

/** So many places round the home, [x, z] each, none of them on a dry one. */
export function placesRound(
  home: DryPlace[],
  count: number,
  margin: number,
  random: () => number = Math.random,
): [number, number][] {
  const left = Math.min(...home.map(place => place.left));
  const right = Math.max(...home.map(place => place.right));
  const back = Math.min(...home.map(place => place.back));
  const front = Math.max(...home.map(place => place.front));
  const reach = FALL_REACH_METRES + Math.hypot(right - left, front - back) / 2;
  const places: [number, number][] = [];
  while (places.length < count) {
    const angle = random() * 2 * Math.PI;
    const far = Math.sqrt(random()) * reach;
    const x = (left + right) / 2 + far * Math.cos(angle);
    const z = (back + front) / 2 + far * Math.sin(angle);
    if (!isDry(x, z, home, margin)) places.push([x, z]);
  }
  return places;
}

/** The rain and the snow go this far past the home on every side, and start this high over its walls. */
const FALL_REACH_METRES = 7;
const FALL_OVER_HOME_METRES = 5;
const DROPS = 950;
const FLAKES = 650;
/** Kept off the walls: the wind blows them aside as they fall. */
const DROP_MARGIN_METRES = 0.35;
const FLAKE_MARGIN_METRES = 0.55;

/** How often the picture changes: rain needs more than clouds do. */
const FALLING_FRAME_MS = 41;
const DRIFTING_FRAME_MS = 83;
/** A change of the weather takes about this long to show. */
const CHANGE_SECONDS = 1.5;
/** A flash lights the clouds up softly, and seldom. */
const FLASH_SECONDS = 0.7;
const FLASH_PAUSE_SECONDS: [number, number] = [7, 16];
const LONGEST_STEP_SECONDS = 0.1;

const screenVertex = 'varying vec2 vU;void main(){vU=uv;gl_Position=vec4(position.xy,1.,1.);}';
const noise = `
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float valueNoise(vec2 p) {
    vec2 cell = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(hash(cell), hash(cell + vec2(1, 0)), f.x),
      mix(hash(cell + vec2(0, 1)), hash(cell + vec2(1, 1)), f.x), f.y);
  }
  float billow(vec2 p) {
    float sum = 0., share = .5;
    for (int i = 0; i < 4; i++) {
      sum += share * valueNoise(p);
      p = p * 2.03 + vec2(17.1, 9.2);
      share *= .5;
    }
    return sum / .9375;
  }`;

// The colours are the screen's own (sRGB), as the backdrop's are after its conversion; the sky fades out towards the platform.
const skyFragment = `
  uniform float time, drift, aspect, low, night, dark, clouds, wet, flash, ratio, shown;
  varying vec2 vU;
  ${noise}
  float stars(vec2 pixel, float size, float share) {
    vec2 cell = floor(pixel / size);
    float seed = hash(cell);
    if (seed > share) return 0.;
    vec2 at = (cell + .15 + .7 * vec2(hash(cell + 7.7), hash(cell + 3.1))) * size;
    float radius = .55 + .85 * hash(cell + 1.9);
    float twinkle = .62 + .38 * sin(time * (.7 + 1.8 * hash(cell + 5.3)) + 40. * seed);
    float away = length(pixel - at);
    return twinkle * (smoothstep(radius + .6, radius - .4, away) + .16 * smoothstep(5. * radius, 0., away));
  }
  void main() {
    // the part of the picture no panel covers: the texts below the home have no stars behind them
    vec2 at = vec2(vU.x, (vU.y - low) / (1. - low));
    float up = smoothstep(.12, 1., at.y);
    float day = 1. - night;
    vec3 clear = mix(mix(vec3(.47, .69, .93), vec3(.13, .25, .42), dark), vec3(.05, .09, .2), night);
    vec3 heavy = mix(mix(vec3(.6, .67, .75), vec3(.2, .25, .32), dark), vec3(.09, .12, .19), night);
    vec3 colour = mix(clear, heavy, clouds);
    float cover = mix(.7 * up, .3 + .55 * up, max(clouds * .8, wet));
    // the sun or the moon, high on the left: the side the panels leave free
    vec2 body = (at - vec2(.09, .9)) * vec2(aspect, 1.) / min(aspect, 1.);
    float away = length(body);
    float hidden = 1. - smoothstep(.25, .95, clouds);
    float sunLight = day * hidden * (smoothstep(.052, .046, away) + .5 * exp(-9. * away) + .05 * exp(-2.5 * away));
    colour = mix(colour, vec3(1., .86, .5), clamp(sunLight, 0., 1.));
    cover = max(cover, clamp(sunLight, 0., 1.));
    float moon = smoothstep(.042, .038, away) * smoothstep(.034, .042, length(body - vec2(.02, .012)));
    float moonLight = night * hidden * (moon + .16 * exp(-11. * away));
    colour = mix(colour, vec3(.93, .95, 1.), clamp(moonLight, 0., 1.));
    cover = max(cover, clamp(moonLight, 0., 1.));
    vec2 pixel = gl_FragCoord.xy / ratio;
    float starLight = night * (stars(pixel, 34., .42) + .7 * stars(pixel + 91., 19., .22));
    starLight *= smoothstep(.02, .3, at.y) * (1. - .9 * smoothstep(.3, 1., clouds));
    colour = mix(colour, vec3(.9, .94, 1.), clamp(starLight, 0., 1.));
    cover = max(cover, clamp(starLight, 0., 1.));
    vec2 place = vec2(at.x * aspect, at.y) * vec2(2.1, 4.2) - vec2(drift, 0.);
    float thickness = billow(place + .35 * billow(place * .7 + time * .01));
    float edge = mix(.6, .3, clouds);
    float cloud = smoothstep(edge, edge + .26, thickness) * smoothstep(.2, .62, at.y) * smoothstep(0., .15, clouds);
    float lit = clamp(.5 + 2.6 * (thickness - billow(place + vec2(-.12, .22))), 0., 1.);
    vec3 bright = mix(mix(vec3(1.), vec3(.5, .56, .65), dark), vec3(.34, .4, .53), night);
    vec3 shade = mix(mix(vec3(.72, .78, .86), vec3(.28, .33, .41), dark), vec3(.12, .15, .23), night);
    vec3 cloudColour = mix(shade, bright, lit) * (1. - .22 * wet);
    cloudColour += flash * vec3(.5, .55, .7) * (.4 + thickness);
    colour = mix(colour, cloudColour, cloud) + flash * .12;
    cover = mix(cover, .94, cloud);
    gl_FragColor = vec4(colour + (hash(gl_FragCoord.xy) - .5) / 255., cover * shown * smoothstep(-.04, .12, at.y));
  }`;

const fogFragment = `
  uniform float time, aspect, low, night, dark, fog;
  varying vec2 vU;
  ${noise}
  void main() {
    vec2 at = vec2(vU.x, (vU.y - low) / (1. - low));
    vec2 place = vec2(at.x * aspect, at.y) * vec2(1.3, 3.);
    float bank = billow(place - vec2(time * .035, 0.)) * .6 + billow(place * 1.7 + vec2(time * .022, 4.)) * .4;
    vec3 colour = mix(mix(vec3(.86, .89, .92), vec3(.46, .51, .58), dark), vec3(.3, .35, .44), night);
    gl_FragColor = vec4(colour, fog * smoothstep(-.05, .15, at.y) * (.08 + .36 * smoothstep(.3, .75, bank)));
  }`;

// One quad for a drop, drawn as many times as there are: from its head to its tail on the screen, so many pixels wide.
const fallingUniforms = `
  attribute vec4 place;
  uniform float time, bottom, top, slant;
  uniform vec2 screen;
  varying vec2 vAcross;
  varying float vFade;`;
// nothing falls over the texts below the home
const aboveTexts = `float aboveTexts() {
    return low > 0. ? smoothstep(low, low + .05, gl_FragCoord.y / ratio / screen.y) : 1.;
  }`;
const rainVertex = `
  ${fallingUniforms}
  void main() {
    float height = top - bottom;
    float fallen = mod(place.z * height + time * (8.5 + 3. * place.w), height);
    float streak = .32 + .3 * place.w;
    vec3 head = vec3(place.x + slant * (fallen - height), top - fallen, place.y);
    vec3 tail = head + vec3(-slant * streak, streak, 0.);
    vec4 from = projectionMatrix * viewMatrix * vec4(head, 1.);
    vec4 to = projectionMatrix * viewMatrix * vec4(tail, 1.);
    vec2 along = normalize((to.xy - from.xy) * screen + vec2(0., 1e-5));
    gl_Position = mix(from, to, position.y);
    gl_Position.xy += vec2(-along.y, along.x) * position.x * (.75 + .5 * place.w) * 2. / screen;
    vAcross = position.xy;
    vFade = smoothstep(0., .8, height - fallen) * smoothstep(0., 1.5, fallen);
  }`;
const rainFragment = `
  uniform vec3 colour;
  uniform float strength, low, ratio;
  uniform vec2 screen;
  varying vec2 vAcross;
  varying float vFade;
  ${aboveTexts}
  void main() {
    gl_FragColor = vec4(colour, strength * vFade * aboveTexts() * (1. - vAcross.y) * (1. - .6 * abs(vAcross.x)));
  }`;
const snowVertex = `
  ${fallingUniforms}
  void main() {
    float height = top - bottom;
    float fallen = mod(place.z * height + time * (.7 + .5 * place.w), height);
    vec3 at = vec3(place.x + slant * (fallen - height), top - fallen, place.y);
    at.xz += .16 * vec2(sin(time * .9 + 40. * place.z), cos(time * .7 + 23. * place.w));
    gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
    vec2 corner = vec2(position.x, position.y * 2. - 1.);
    gl_Position.xy += corner * (1.1 + 1.7 * place.w) * 2. / screen;
    vAcross = corner;
    vFade = smoothstep(0., .4, height - fallen) * smoothstep(0., 1.5, fallen);
  }`;
const snowFragment = `
  uniform vec3 colour;
  uniform float strength, low, ratio;
  uniform vec2 screen;
  varying vec2 vAcross;
  varying float vFade;
  ${aboveTexts}
  void main() {
    gl_FragColor = vec4(colour, strength * vFade * aboveTexts() * smoothstep(1., .35, length(vAcross)));
  }`;

const RAIN_COLOURS = {
  day: new THREE.Color(0.3, 0.41, 0.54),
  dark: new THREE.Color(0.68, 0.78, 0.92),
};
const SNOW_COLOUR = new THREE.Color(1, 1, 1);

type Uniforms = Record<string, THREE.IUniform>;

/** After the plain background and before the platform the home stands on. */
const SKY_ORDER = -999;
const FALLING_ORDER = 900;
const FOG_ORDER = 901;
/** Drawn wherever the camera looks: whatever is see-through may be before it (moving-layer.ts mayCover). */
const EVERYWHERE = new THREE.Box3(new THREE.Vector3(-1e3, -1e3, -1e3), new THREE.Vector3(1e3, 1e3, 1e3));

function meshOf(geometry: THREE.BufferGeometry, material: THREE.Material, order: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  geometry.boundingBox = EVERYWHERE.clone();
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  mesh.raycast = () => {};
  return mesh;
}

function fallingGeometry(places: [number, number][]): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const values = places.flatMap(([x, z]) => [x, z, Math.random(), Math.random()]);
  geometry.setAttribute('place', new THREE.InstancedBufferAttribute(new Float32Array(values), 4));
  geometry.boundingBox = EVERYWHERE.clone();
  return geometry;
}

const between = ([from, to]: [number, number]): number => from + (to - from) * Math.random();

export class WeatherSky {
  readonly group = new THREE.Group();
  private readonly uniforms: Uniforms = {
    time: {value: 0},
    drift: {value: 0},
    aspect: {value: 1},
    low: {value: 0},
    ratio: {value: 1},
    screen: {value: new THREE.Vector2(1, 1)},
    night: {value: 0},
    dark: {value: 0},
    clouds: {value: 0},
    wet: {value: 0},
    fog: {value: 0},
    flash: {value: 0},
    shown: {value: 0},
    bottom: {value: 0},
    top: {value: 8},
    slant: {value: 0},
  };
  private readonly sky: THREE.Mesh;
  private readonly fog: THREE.Mesh;
  private readonly rain: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly snow: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private wanted: SkyWeather | null = null;
  /** What is shown now, on its way to what is wanted. */
  private now: SkyWeather = {...CALM};
  private isWantedNight = false;
  private isDarkTheme = false;
  private home: DryPlace[] = [];
  private homeKey = '';
  private nextFlash = 0;
  private flashedAt = -Infinity;
  private steppedAt = 0;

  constructor() {
    const screen = new THREE.PlaneGeometry(2, 2);
    const see = {transparent: true, depthWrite: false, toneMapped: false, uniforms: this.uniforms};
    this.sky = meshOf(
      screen,
      new THREE.ShaderMaterial({...see, vertexShader: screenVertex, fragmentShader: skyFragment}),
      SKY_ORDER,
    );
    this.fog = meshOf(
      screen,
      new THREE.ShaderMaterial({
        ...see,
        depthTest: false,
        vertexShader: screenVertex,
        fragmentShader: fogFragment,
      }),
      FOG_ORDER,
    );
    const falling = (vertexShader: string, fragmentShader: string) => {
      const uniforms = {...this.uniforms, colour: {value: new THREE.Color()}, strength: {value: 0}};
      const material = new THREE.ShaderMaterial({
        ...see,
        side: THREE.DoubleSide,
        uniforms,
        vertexShader,
        fragmentShader,
      });
      return meshOf(fallingGeometry([]), material, FALLING_ORDER) as WeatherSky['rain'];
    };
    this.rain = falling(rainVertex, rainFragment);
    this.snow = falling(snowVertex, snowFragment);
    this.group.add(this.sky, this.rain, this.snow, this.fog);
    this.group.visible = false;
  }

  /** The weather to show; null: the plain background. */
  setWeather(weather: SkyWeather | null): boolean {
    if (JSON.stringify(weather) === JSON.stringify(this.wanted)) return false;
    this.wanted = weather;
    // the clouds gather and clear before the eyes; the first sky of all is there at once
    if (weather && !this.uniforms.shown.value) this.now = {...weather};
    return true;
  }

  setLight(isNight: boolean, isDarkTheme: boolean): void {
    this.isWantedNight = isNight;
    this.isDarkTheme = isDarkTheme;
  }

  /** Where the floors stand, the ground's height and how high the walls go. */
  setHome(home: DryPlace[], ground: number, top: number): void {
    const key = JSON.stringify([home, ground, top]);
    if (key === this.homeKey) return;
    this.homeKey = key;
    this.home = home;
    this.uniforms.bottom.value = ground;
    this.uniforms.top.value = top + FALL_OVER_HOME_METRES;
    for (const mesh of [this.rain, this.snow]) {
      mesh.geometry.dispose();
      mesh.geometry = fallingGeometry([]);
    }
  }

  /** Whether there is anything to draw: a sky, or one fading out. */
  get isShown(): boolean {
    return !!this.wanted || this.uniforms.shown.value > 0;
  }

  /** Whether it is time for the next picture of it. */
  isDue(now: number, drawnAt: number): boolean {
    const isFalling = this.now.rain > 0 || this.now.snow > 0 || this.now.storm > 0;
    const isChanging = this.uniforms.shown.value !== (this.wanted ? 1 : 0);
    return now - drawnAt >= (isFalling || isChanging ? FALLING_FRAME_MS : DRIFTING_FRAME_MS);
  }

  /** How much of the picture the panels cover at the bottom, 0 to 1: the sky ends over them. */
  setCovered(bottom: number): void {
    this.uniforms.low.value = Math.min(0.9, Math.max(0, bottom));
  }

  /** The next picture. `still`: nothing moves, and a change shows at once (reduced motion). */
  step(now: number, size: THREE.Vector2, ratio: number, still: boolean): void {
    const {uniforms} = this;
    const seconds = Math.min(LONGEST_STEP_SECONDS, Math.max(0, (now - this.steppedAt) / 1000));
    this.steppedAt = now;
    const share = still ? 1 : Math.min(1, seconds / CHANGE_SECONDS);
    const towards = (from: number, to: number): number =>
      Math.abs(to - from) <= share ? to : from + Math.sign(to - from) * share;
    const goal = this.wanted ?? this.now;
    for (const part of Object.keys(CALM) as (keyof SkyWeather)[])
      this.now[part] = towards(this.now[part], goal[part]);
    const {clouds, rain, snow, fog, wind, storm} = this.now;
    uniforms.shown.value = towards(uniforms.shown.value, this.wanted ? 1 : 0);
    uniforms.night.value = towards(uniforms.night.value, this.isWantedNight ? 1 : 0);
    uniforms.dark.value = this.isDarkTheme ? 1 : 0;
    uniforms.clouds.value = clouds;
    uniforms.wet.value = Math.max(rain, 0.6 * snow);
    uniforms.fog.value = fog * uniforms.shown.value;
    uniforms.slant.value = 0.05 + 0.16 * wind;
    uniforms.aspect.value = size.x / Math.max(1, size.y * (1 - uniforms.low.value));
    uniforms.ratio.value = ratio;
    // in the page's pixels: a drop is as wide on any screen
    uniforms.screen.value.copy(size).divideScalar(ratio);
    if (!still) {
      uniforms.time.value += seconds;
      uniforms.drift.value += seconds * (0.02 + 0.09 * wind);
    }
    uniforms.flash.value = still ? 0 : storm * this.flashNow(uniforms.time.value);
    this.fog.visible = fog > 0;
    const isBrightDay = uniforms.night.value < 0.5 && !this.isDarkTheme;
    this.fall(
      this.rain,
      rain,
      DROPS,
      DROP_MARGIN_METRES,
      isBrightDay ? RAIN_COLOURS.day : RAIN_COLOURS.dark,
      0.75,
    );
    this.fall(this.snow, snow, FLAKES, FLAKE_MARGIN_METRES, SNOW_COLOUR, 0.95);
  }

  private fall(
    mesh: WeatherSky['rain'],
    amount: number,
    most: number,
    margin: number,
    colour: THREE.Color,
    strength: number,
  ): void {
    mesh.visible = amount > 0 && this.home.length > 0;
    if (!mesh.visible) return;
    if (!mesh.geometry.getAttribute('place').count) {
      mesh.geometry.dispose();
      mesh.geometry = fallingGeometry(placesRound(this.home, most, margin));
    }
    mesh.geometry.instanceCount = Math.ceil(most * amount);
    mesh.material.uniforms.colour.value.copy(colour);
    mesh.material.uniforms.strength.value = strength * this.uniforms.shown.value;
  }

  /** How bright a flash is at this moment: up at once, away softly. */
  private flashNow(time: number): number {
    if (!this.nextFlash) this.nextFlash = time + between(FLASH_PAUSE_SECONDS) / 2;
    if (time >= this.nextFlash) {
      this.flashedAt = time;
      this.nextFlash = time + between(FLASH_PAUSE_SECONDS);
    }
    const passed = (time - this.flashedAt) / FLASH_SECONDS;
    return passed >= 1 ? 0 : (1 - passed) ** 2;
  }

  dispose(): void {
    for (const mesh of [this.sky, this.fog, this.rain, this.snow]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }
}
