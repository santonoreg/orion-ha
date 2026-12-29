// An exterior wall on the camera's side fades away to show the rooms and comes back as the home is turned, instead of vanishing
// and appearing at once. What is left of it, a see-through wall, is ghost-wall.ts. A wall may also stay part of the way there: as
// see-through as the dashboard's slider has it.
//
// Only a frame's drawing knows of it. While something fades its materials are changed for see-through copies (dress), and put
// back once the frame is drawn, so the rest of the view (the rooms' light mask, the occlusion, a tap) never meets a copy, and a
// home that stands still is drawn exactly as without the fade.
import * as THREE from 'three';
import {copySurfaceHooks} from './card/room-light-mask.ts';

/** How fast it goes: the share of the way left that is covered in a second falls as e^(-rate): quick at first, soft at the end. */
const FADE_RATE = 7;
/** This little of the way left is the end of it. */
const FADE_END_SHARE = 0.0015;
/** A frame that came later than this does not make the fade jump. */
const LONGEST_STEP_SECONDS = 0.05;
/** How much of a quiet frame making the shaders ready may take, ms. */
const READY_WORK_MS = 5;
/** The share of a thing shown after `seconds` more on its way to `wanted`, both 0 (gone) to 1 (whole). */
export function fadeStep(share: number, wanted: number, seconds: number): number {
  const step = 1 - Math.exp(-FADE_RATE * Math.min(LONGEST_STEP_SECONDS, Math.max(0, seconds)));
  const next = share + (wanted - share) * step;
  return Math.abs(wanted - next) < FADE_END_SHARE ? wanted : next;
}

/** A mesh, a line or a sprite: what three.js draws with a material. */
type Drawn = THREE.Object3D & {material?: THREE.Material | THREE.Material[]; geometry?: THREE.BufferGeometry};

/** Something that fades: a group of the scene, and what is drawn apart from it but goes with it. */
interface FadingPart {
  object: THREE.Object3D;
  /** How much of it is there, 0 to 1. */
  share: number;
  /** How much of it there is to be, 0 to 1. */
  wanted: number;
  /** The last sync it was asked for in: one missing since then starts anew, with no fade. */
  sync: number;
  hanging: () => THREE.Object3D[];
}

/** A material's see-through copy. */
interface FadeCopy {
  material: THREE.Material;
  sourceVersion: number;
}

/** The copies of one material: as many as things in it fade at once, each its own share. */
interface CopiesOf {
  copies: FadeCopy[];
  drop: () => void;
}

/** Whether its own opacity fades it: a shader of ours may not read one. */
const canFade = (material: THREE.Material): boolean => !(material as THREE.ShaderMaterial).isShaderMaterial;

function fadeCopyOf(source: THREE.Material): FadeCopy {
  const material = source.clone();
  material.transparent = true;
  // The source's own surface, without the rooms' light mask it is covered with: the mask covers whatever is drawn in the scene,
  // the copy too, as the copy's first frame is drawn.
  if (canFade(source)) copySurfaceHooks(source, material);
  return {material, sourceVersion: source.version};
}

/** The materials' copies, kept: a program is compiled once, not at every turn of the home. */
class FadeCopies {
  private readonly bySource = new Map<THREE.Material, CopiesOf>();
  private readonly taken = new Map<THREE.Material, number>();

  /** A new frame: every copy is free again. */
  free(): void {
    this.taken.clear();
  }

  /** A copy of `source` nobody has taken this frame, as the source looks now. */
  take(source: THREE.Material): FadeCopy {
    let kept = this.bySource.get(source);
    if (!kept) {
      const drop = (): void => this.drop(source);
      kept = {copies: [], drop};
      this.bySource.set(source, kept);
      source.addEventListener('dispose', drop);
    }
    const index = this.taken.get(source) ?? 0;
    this.taken.set(source, index + 1);
    const known = kept.copies[index];
    if (!known) {
      const made = fadeCopyOf(source);
      kept.copies.push(made);
      return made;
    }
    known.material.copy(source);
    known.material.transparent = true;
    if (known.sourceVersion !== source.version) {
      known.sourceVersion = source.version;
      known.material.needsUpdate = true;
    }
    return known;
  }

  private drop(source: THREE.Material): void {
    const kept = this.bySource.get(source);
    if (!kept) return;
    source.removeEventListener('dispose', kept.drop);
    for (const {material} of kept.copies) material.dispose();
    this.bySource.delete(source);
  }

  dispose(): void {
    for (const source of [...this.bySource.keys()]) this.drop(source);
  }
}

/** What the fades need of the view. */
export interface FadesHost {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  /** A thing that casts a shadow started to go or to come, or is there or gone at once. */
  shadowsChanged(): void;
}

export interface ShowOptions {
  /** With no fade: the home is seen another way now (from outside), or the user wants no motion. */
  instant?: boolean;
  /** What is drawn apart from it but goes with it: a wall's lamps and readings. */
  hanging?: () => THREE.Object3D[];
}

/** What three.js gives a scene's hook besides the view: nothing of it is used (room-light-mask.ts). */
const NONE = null as never;

/** Less of a thing than this casts no shadow and lets a tap through to what is behind it. */
const SOLID_SHARE = 0.5;
const isSolid = (share: number): boolean => share >= SOLID_SHARE;

const NOTHING_HANGS = (): THREE.Object3D[] => [];

export class WallFades {
  private readonly parts = new WeakMap<THREE.Object3D, FadingPart>();
  private readonly moving = new Set<FadingPart>();
  /** What stands still part of the way there. */
  private readonly held = new Set<FadingPart>();
  /** The parts of the last sync: those the shaders are made ready for (prepare). */
  private current: FadingPart[] = [];
  private toPrepare: FadingPart[] = [];
  /** The materials made ready since the last time all were asked for. */
  private readonly prepared = new Set<THREE.Material>();
  private preparedFor = '';
  /** How many programs there were once all was ready: more of them, and another light or material came since. */
  private readyWith = -1;
  private readonly copies = new FadeCopies();
  /** The own materials of what is dressed now. */
  private readonly own = new Map<THREE.Object3D, THREE.Material | THREE.Material[]>();
  private readonly nothing = new THREE.MeshBasicMaterial({visible: false});
  private readonly readBefore = new WeakSet<object>();
  private sync = 0;
  private readonly host: FadesHost;

  constructor(host: FadesHost) {
    this.host = host;
  }

  /** Whether anything is on its way. */
  get busy(): boolean {
    return this.moving.size > 0;
  }

  /** What hides and what does not is asked anew (show, for each thing that can hide). */
  startSync(): void {
    this.sync += 1;
    this.current = [];
  }

  /** Shows a thing, hides it, or shows a share of it, 0 to 1. → how much of it is shown now, 0 to 1. */
  show(object: THREE.Object3D, shown: boolean | number, options: ShowOptions = {}): number {
    const wanted = Number(shown);
    const known = this.parts.get(object);
    const isNew = !known || known.sync < this.sync - 1;
    const part: FadingPart =
      known ??
      ({
        object,
        share: 0,
        wanted,
        sync: 0,
        hanging: NOTHING_HANGS,
      } satisfies FadingPart);
    this.parts.set(object, part);
    this.current.push(part);
    part.sync = this.sync;
    part.hanging = options.hanging ?? NOTHING_HANGS;
    const turned = part.wanted !== wanted;
    const wasSolid = isSolid(part.wanted);
    part.wanted = wanted;
    if (isNew || options.instant || (turned && !this.busy && !this.isReady())) {
      part.share = wanted;
      this.moving.delete(part);
      if (object.visible !== wanted > 0 || wasSolid !== isSolid(wanted)) this.host.shadowsChanged();
    } else if (turned) {
      this.moving.add(part);
      this.host.shadowsChanged();
    }
    this.hold(part);
    object.visible = part.share > 0 || this.moving.has(part);
    return part.share;
  }

  /** A thing that is where it goes, part of the way there, is drawn see-through in every frame. */
  private hold(part: FadingPart): void {
    if (!this.moving.has(part) && part.share > 0 && part.share < 1) this.held.add(part);
    else this.held.delete(part);
  }

  /** Whether a thing is fading away or mostly see-through: it takes no tap. */
  isLeaving(object: THREE.Object3D): boolean {
    const part = this.parts.get(object);
    return !!part && !isSolid(part.wanted) && (this.moving.has(part) || this.held.has(part));
  }

  /** The things on their way go on. → whether there were any (the frame is drawn). */
  step(seconds: number): boolean {
    if (!this.moving.size) return false;
    for (const part of this.moving) {
      const {wanted} = part;
      part.share = fadeStep(part.share, wanted, seconds);
      // gone from the home meanwhile (the walls were built again)
      const isGone = part.sync !== this.sync;
      if (part.share !== wanted && !isGone) continue;
      this.end(part);
    }
    return true;
  }

  /** All that is on its way is where it goes: for a picture taken now. */
  finish(): void {
    for (const part of this.moving) this.end(part);
  }

  private end(part: FadingPart): void {
    part.share = part.wanted;
    part.object.visible = part.wanted > 0;
    this.moving.delete(part);
    this.hold(part);
  }

  /** A thing's own material (the first of several), in a frame it is dressed for too. */
  ownMaterialOf(thing: THREE.Mesh): THREE.Material {
    return [this.own.get(thing) ?? thing.material].flat()[0];
  }

  /** The things on their way or part of the way there made ready for one frame. → puts them back as they were. */
  dress(): () => void {
    // gone from the home meanwhile (the walls were built again)
    for (const part of this.held) if (part.sync !== this.sync) this.held.delete(part);
    if (!this.moving.size && !this.held.size) return () => {};
    const undo: Array<() => void> = [];
    this.copies.free();
    for (const part of [...this.moving, ...this.held]) this.dressPart(part, undo);
    return () => {
      for (const back of undo) back();
    };
  }

  private dressPart(part: FadingPart, undo: Array<() => void>): void {
    const taken = new Map<THREE.Material, THREE.Material>();
    const fadedOf = (source: THREE.Material): THREE.Material => {
      if (!canFade(source)) return part.share > 0.5 ? source : this.nothing;
      const copy = taken.get(source) ?? this.copies.take(source).material;
      taken.set(source, copy);
      copy.opacity = source.opacity * part.share;
      return copy;
    };
    for (const root of [part.object, ...part.hanging()]) {
      eachDrawn(root, thing => {
        const material = thing.material!; // eachDrawn gives things with one only
        const {castShadow} = thing;
        this.own.set(thing, material);
        undo.push(() => {
          thing.material = material;
          thing.castShadow = castShadow;
          this.own.delete(thing);
        });
        thing.material = Array.isArray(material) ? material.map(fadedOf) : fadedOf(material);
        // its shadow is there as it starts to come, and gone as it starts to go: the shadow map is drawn once for a fade
        thing.castShadow = castShadow && isSolid(part.wanted);
      });
    }
  }

  private programCount(): number {
    return this.host.renderer.info.programs?.length ?? 0;
  }

  /** Whether everything can fade with no wait for a shader. Until then things vanish and appear at once: no frame is held up. */
  private isReady(): boolean {
    return this.readyWith === this.programCount();
  }

  /**
   * The shaders of the copies compiled ahead, a little at each call: compiled at the first turn they would hold its frames
   * up. To be called in quiet frames; `home`: what stands in it now, another one is made ready anew.
   */
  prepare(home: string): void {
    if (this.busy) return;
    const wanted = (): string => `${home}|${this.programCount()}`;
    if (this.preparedFor !== wanted()) {
      // the walls last in the list are the first taken from it
      this.toPrepare = [...this.current].reverse();
      this.prepared.clear();
    }
    const until = performance.now() + READY_WORK_MS;
    let part = this.toPrepare.pop();
    while (part) {
      this.preparePart(part);
      if (performance.now() > until) break;
      part = this.toPrepare.pop();
    }
    this.preparedFor = wanted();
    if (this.toPrepare.length || this.isReady()) return;
    if (this.readPrograms(until)) this.readyWith = this.programCount();
  }

  private preparePart(part: FadingPart): void {
    const {renderer, scene, camera} = this.host;
    const undo: Array<() => void> = [];
    this.copies.free();
    // a list of the things alone, not their groups: compile() counts a group's lights a second time
    const things = new THREE.Group();
    const taken = new Map<THREE.Material, THREE.Material>();
    const copyOf = (source: THREE.Material): THREE.Material => {
      const copy = taken.get(source) ?? this.copies.take(source).material;
      taken.set(source, copy);
      return copy;
    };
    for (const root of [part.object, ...part.hanging()]) {
      const {visible} = root;
      undo.push(() => {
        root.visible = visible;
      });
      root.visible = true;
      eachDrawn(root, thing => {
        const material = thing.material!; // eachDrawn gives things with one only
        const own = [material].flat();
        if (!own.every(canFade) || own.every(each => this.prepared.has(each))) return;
        for (const each of own) this.prepared.add(each);
        this.own.set(thing, material);
        undo.push(() => {
          thing.material = material;
          this.own.delete(thing);
        });
        thing.material = Array.isArray(material) ? material.map(copyOf) : copyOf(material);
        things.children.push(thing);
      });
    }
    if (things.children.length) {
      // what a frame's drawing starts with: the rooms' light mask covers the copies
      scene.onBeforeRender(renderer, scene, camera, NONE, NONE, NONE);
      renderer.compile(things, camera, scene);
      // and what it ends with: the drawing order puts the things back (depth-order.ts)
      scene.onAfterRender(renderer, scene, camera, NONE, NONE, NONE);
    }
    for (const back of undo) back();
  }

  /**
   * Asks the compiled programs for their uniforms, which three.js does as it first draws with one, waiting for the GPU.
   * → whether all have been asked.
   */
  private readPrograms(until: number): boolean {
    for (const program of this.host.renderer.info.programs ?? []) {
      if (this.readBefore.has(program)) continue;
      const compiled = program as THREE.WebGLProgram & {isReady(): boolean};
      if (!compiled.isReady() || performance.now() > until) return false;
      program.getUniforms();
      program.getAttributes();
      this.readBefore.add(program);
    }
    return true;
  }

  dispose(): void {
    this.finish();
    this.copies.dispose();
    this.nothing.dispose();
  }
}

/** Every mesh, line and sprite drawn in `root`, hidden ones and what is under them left out. */
function eachDrawn(root: THREE.Object3D, each: (thing: Drawn) => void): void {
  if (!root.visible) return;
  if ((root as Drawn).material) each(root as Drawn);
  for (const child of root.children) eachDrawn(child, each);
}
