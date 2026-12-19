import { Vector3 } from "three";
import { audioSettings } from "../config/AudioSettings";
import { cameraState } from "../config/ControlSettings";
import type { AudioContainer, PositionalAudio } from "./AudioManager";
import { BIKE_AUDIO, BIKE_SOUND_SET, CAR_AUDIO, CAR_SOUND_SET, SURFACE_SOUND_NAMES } from "./SoundSets";
import type { SurfaceSoundPair, SurfaceSoundName, VehicleSoundSet } from "./SoundSets";

/**
 * The per-vehicle audio controllers of the original: `Xa` (all cars,
 * `DevMidlineGenerator.7013ef99.js:4031-4574`) and `cc extends Xa` (the bike,
 * `9302-9539`).
 *
 * The shared half of `Xa` lives in `VehicleAudioController` (sounds table,
 * positional loading, interior/exterior switching, collision scrape/hit,
 * suspend and destroy); `CarAudioController` is the rest of `Xa` and
 * `BikeAudioController` is `cc`. Each controller is built with its vehicle
 * controller (`vc` in the original) and the audio manager `De` (`wg` in
 * `conifers.26f84295.js`), and registers its positional nodes in the vehicle
 * node's audio container (`n.audioObj`).
 *
 * Two original quirks are kept on purpose:
 * - the car's `loadWheelSounds` passes `c.roll?.[surface]` / `g.roll?.[surface]`
 *   as the existing sound for the skid slots (`4474`, `4484`), and the bike
 *   does the same (`9499`, `9508`);
 * - the bike's ground-contact factor uses `wR.shockFactor` twice
 *   (`Math.max(wR.shockFactor, wR.shockFactor)`, `9421`).
 * The dead `updateBoost` method (`4168-4188`, `9443-9455`) is never called in
 * the original and is left out; the constants it alone read (`vd`, `nc`) are
 * kept in `SoundSets.ts` for the record.
 */

export interface VehicleAudioHost {
  readonly name: string;
  readonly inputs: { readonly accel: number };
  readonly speed: number;
  readonly collisionPos: Vector3;
  readonly collisionStrength: number;
  readonly didCollide: boolean;
  readonly collisionsDisabled: boolean;
}

export interface AudioWheelState {
  readonly i: number;
  readonly groundState: { readonly s: number };
  readonly speed: number;
  readonly lonDirDot: number;
  readonly latDirDot: number;
  readonly downforce: number;
  readonly slip: number;
  readonly locked: boolean;
  readonly shockFactor: number;
  readonly shockVel: number;
}

/** What the car controller (`Xa`) reads from `Oi`/`ua`. */
export interface CarAudioHost extends VehicleAudioHost {
  readonly metrics: { readonly wheelBase: number; readonly axleWidth: number };
  readonly tuning: {
    readonly speedFactor: number;
    readonly accel: number;
    readonly topSpeed: number;
    readonly engineRateFactor: number;
    readonly engineVolFactor: number;
    readonly engineBoostFactor: number;
  };
  /** The controller's own `speedLerp` (the node's is `ClassicVehicle.speedLerp`). */
  readonly controllerSpeedLerp: number;
  readonly hasBoost: boolean;
  readonly isAirborne: boolean;
  readonly braking: boolean;
  readonly softBraking: boolean;
  readonly brakeLerp: number;
  readonly powerLerp: number;
  readonly wheels: readonly AudioWheelState[];
}

/** What the bike controller (`cc`) reads from `Fi`/`di`. */
export interface BikeAudioHost extends VehicleAudioHost {
  readonly metrics: { readonly wheelBase: number; readonly wheelRadius: number };
  readonly tuning: {
    readonly speedFactor: number;
    readonly accel: number;
    readonly topSpeed: number;
  };
  /** The controller's own `speedLerp` (the node's is `BikePhysics.speedLerp`). */
  readonly controllerSpeedLerp: number;
  readonly direction: number;
  readonly hasBoost: boolean;
  readonly isAirborne: boolean;
  readonly braking: boolean;
  readonly softBraking: boolean;
  readonly brakeLerp: number;
  readonly powerLerp: number;
  readonly wheelF: AudioWheelState;
  readonly wheelR: AudioWheelState;
}

/** The audio manager surface the controllers use (`De` / `wg`). */
export interface VehicleAudioManager {
  readonly hasInit: boolean;
  readonly appTime: number;
  getPositionalAudio(
    src: string,
    callback: (audio: PositionalAudio) => void,
    existing?: PositionalAudio | null,
    key?: string,
  ): void;
  addInitListener(listener: () => void): void;
}

type EngineName = "engine" | "boost" | "brake";
type SoundSlotKind = "roll" | "skid";

interface WheelSoundSlots {
  roll?: (PositionalAudio | null)[];
  skid?: (PositionalAudio | null)[];
  sus?: PositionalAudio | null;
}

interface SoundState {
  engine: PositionalAudio | null;
  boost: PositionalAudio | null;
  brake: PositionalAudio | null;
  wheels: WheelSoundSlots[];
  hits: (PositionalAudio | null)[];
  scrape: PositionalAudio | null;
}

interface WheelSoundSources {
  readonly roll: Record<SurfaceSoundName, SurfaceSoundPair>;
  readonly skid: Record<SurfaceSoundName, SurfaceSoundPair>;
  readonly sus: string;
}

function createSoundState(): SoundState {
  return {
    engine: null,
    boost: null,
    brake: null,
    wheels: [{ roll: [], skid: [], sus: null }],
    hits: [],
    scrape: null,
  };
}

/** The original `ie` state object of the bike's wheel mix (`9397-9441`), shared module-wide. */
const bikeWheelState = { sus: 0, lat: 0, speed: 0, wheelVol: 0, contact: 0, surface: 0 };

export abstract class VehicleAudioController<T extends VehicleAudioHost> {
  protected sounds: SoundState = createSoundState();
  protected readonly interiorSounds: SoundState = createSoundState();
  protected readonly exteriorSounds: SoundState = createSoundState();
  protected interiorVol = 1;
  protected ready = false;
  protected readonly inputs: T["inputs"];
  protected vol = 0;
  protected decel = false;
  protected lerpTarget = 2;
  protected speedTarget = 0;
  protected t1 = 0;
  protected accelPower = 0;
  protected engineRate = 0;
  protected boostV = 0;
  protected boostA = 0;
  protected brakeT = 0;
  protected readonly tls = [0, 0, 0, 0];
  protected readonly tss = [0, 0, 0, 0];
  protected readonly surfaces = [0, 0, 0, 0];
  protected tl = 0;
  protected maxAud = 0;
  protected coll = false;
  protected hitIndex = 0;
  protected lastScrape = 0;
  protected loadStatus = { count: 0, loaded: 0 };
  protected readonly positions: {
    wheelBase: number;
    axleWidth: number;
    wheels: Array<{ x: number; z: number }>;
  } = { wheelBase: 0, axleWidth: 0, wheels: [] };
  protected loadIndex = 0;
  /** `this.container = n.audioObj`; set when the controller is built. */
  protected readonly container: AudioContainer;
  /** Recovered `this.update`, swapped from the null update to the live one. */
  update: (dt: number) => void;
  private readonly onInteriorChangedBound: (isInterior: boolean) => void;

  constructor(
    protected readonly vc: T,
    protected readonly manager: VehicleAudioManager,
    container: AudioContainer,
    protected readonly soundSet: VehicleSoundSet,
  ) {
    this.container = container;
    this.inputs = this.vc.inputs;
    this.onInteriorChangedBound = (isInterior: boolean) => this.onInteriorChanged(isInterior);
    cameraState.addListener("isInterior", this.onInteriorChangedBound);
    this.update = this.updateNull;
  }

  /** Recovered `updateNull() {}`. */
  updateNull(): void {}

  /** Recovered `reset()`. */
  reset(): void {
    this.vol = 0;
    this.lerpTarget = 2;
  }

  /** Recovered `destroy()`; `loadIndex++` invalidates loads still in flight. */
  destroy(): void {
    cameraState.removeListener("isInterior", this.onInteriorChangedBound);
    this.loadIndex++;
    if (this.container) {
      for (const child of this.container.children) {
        if (child.type === "Audio") child.setVolumeStoppable(0);
      }
      this.container.clear();
    }
  }

  /** The car audio setting store `Me` (`audioSettings`), coerced like the original's arithmetic does. */
  protected setting(key: "engine" | "brakes" | "roll" | "skid" | "collisions"): number {
    return Number(audioSettings.get(key));
  }

  /** Recovered `smoothstep(i)` (`4571-4573`). */
  protected smoothstep(i: number): number {
    return -1 * (3 - i * 2) * i * i + 1;
  }

  abstract init(): void;
  protected abstract updateLive(dt: number): void;

  /** Recovered `loadSound(i, e, s)` (`4308-4347`). */
  protected loadSound(src: string, name: EngineName, key: string): void {
    this.loadStatus.count++;
    const loadIndex = this.loadIndex;
    const existing = this.sounds[name];
    this.manager.getPositionalAudio(
      src,
      (sound) => {
        if (loadIndex !== this.loadIndex) return;
        if (this.sounds[name]) {
          this.interiorSounds[name]?.stop();
          this.interiorSounds[name]?.removeFromParent();
          this.exteriorSounds[name]?.stop();
          this.exteriorSounds[name]?.removeFromParent();
        }
        this.interiorSounds[name] = sound;
        this.exteriorSounds[name] = sound;
        if (name === "engine" || (name as string) === "engine2") {
          sound.setLoop(true);
          sound.setLoopStart(0.1);
          sound.setLoopEnd((sound.buffer?.duration ?? 0) - 0.1);
          sound.setRefDistance(this.positions.wheelBase * 2);
          sound.setRolloffFactor(CAR_AUDIO.rolloff);
          sound.position.set(this.positions.wheelBase, 0.4, 0);
          sound.setVolume(0);
          sound.play();
        }
        if (name === "brake" || name === "boost") {
          sound.setLoop(true);
          sound.setLoopStart(0.1);
          sound.setLoopEnd((sound.buffer?.duration ?? 0) - 0.1);
          sound.setRefDistance(this.positions.wheelBase * 2);
          sound.setRolloffFactor(CAR_AUDIO.rolloff);
          sound.position.set(this.positions.wheelBase / 2, 0.4, 0);
          sound.setVolume(0);
          sound.play();
        }
        sound.name = name;
        this.container.add(sound);
        this.onSoundLoaded();
      },
      existing,
      key,
    );
  }

  /** Recovered `loadWorldSounds(i, e, s)` (`4348-4397`). */
  protected loadWorldSounds(hits: readonly SurfaceSoundPair[], scrape: SurfaceSoundPair, key: string): void {
    for (let index = 0; index < hits.length; index++) {
      const hit = hits[index];
      if (hit) this.loadHit(hit, index, key);
    }
    const loadIndex = this.loadIndex;
    this.loadStatus.count++;
    this.manager.getPositionalAudio(
      scrape.ext,
      (sound) => {
        if (loadIndex !== this.loadIndex) return;
        if (this.exteriorSounds.scrape) {
          this.exteriorSounds.scrape.stop();
          this.container.remove(this.exteriorSounds.scrape);
        }
        this.exteriorSounds.scrape = sound;
        sound.setLoop(true);
        sound.setLoopStart(0.1);
        sound.setLoopEnd((sound.buffer?.duration ?? 0) - 0.1);
        sound.setVolumeStoppable(0);
        sound.setRefDistance(8);
        sound.setRolloffFactor(CAR_AUDIO.rolloff);
        sound.name = "scrape_ext";
        sound.position.set(2, 0.5, 0);
        this.container.add(sound);
        this.onSoundLoaded();
      },
      this.exteriorSounds.scrape,
      key,
    );
    this.loadStatus.count++;
    this.manager.getPositionalAudio(
      scrape.int,
      (sound) => {
        if (loadIndex !== this.loadIndex) return;
        if (this.interiorSounds.scrape) {
          this.interiorSounds.scrape.stop();
          this.container.remove(this.interiorSounds.scrape);
        }
        this.interiorSounds.scrape = sound;
        sound.setLoop(true);
        sound.setLoopStart(0.1);
        sound.setLoopEnd((sound.buffer?.duration ?? 0) - 0.1);
        sound.setVolumeStoppable(0);
        sound.setRefDistance(8);
        sound.setRolloffFactor(CAR_AUDIO.rolloff);
        sound.name = "scrape_int";
        sound.position.set(2, 0.5, 0);
        this.container.add(sound);
        this.onSoundLoaded();
      },
      this.interiorSounds.scrape,
      key,
    );
  }

  /** Recovered `loadHit(i, e, s)` (`4398-4438`). */
  protected loadHit(pair: SurfaceSoundPair, index: number, key: string): void {
    const loadIndex = this.loadIndex;
    this.loadStatus.count++;
    this.manager.getPositionalAudio(
      pair.ext,
      (sound) => {
        if (loadIndex !== this.loadIndex) return;
        this.exteriorSounds.hits[index] = sound;
        sound.setRefDistance(5);
        sound.setRolloffFactor(CAR_AUDIO.rolloff * 3);
        sound.setVolumeStoppable(0);
        this.container.add(sound);
        sound.onEnded = () => {
          sound.stop();
        };
        sound.name = "hit_ext_" + index;
        this.onSoundLoaded();
      },
      this.exteriorSounds.hits[index] ?? null,
      key,
    );
    this.loadStatus.count++;
    this.manager.getPositionalAudio(
      pair.int,
      (sound) => {
        if (loadIndex !== this.loadIndex) return;
        this.interiorSounds.hits[index] = sound;
        sound.setRefDistance(5);
        sound.setRolloffFactor(CAR_AUDIO.rolloff * 3);
        sound.setVolumeStoppable(0);
        this.container.add(sound);
        sound.onEnded = () => {
          sound.stop();
        };
        sound.name = "hit_int_" + index;
        this.onSoundLoaded();
      },
      this.interiorSounds.hits[index] ?? null,
      key,
    );
  }

  /** Recovered `onWheelSoundLoaded(i, e, s, a, t, r = 0)` (`4516-4532`). */
  protected onWheelSoundLoaded(
    sound: PositionalAudio,
    slots: WheelSoundSlots,
    kind: SoundSlotKind,
    surfaceIndex: number,
    position: { x: number; z: number },
    offset = 0,
  ): void {
    const list = (slots[kind] ??= []);
    const previous = list[surfaceIndex];
    if (previous) {
      previous.stop();
      previous.removeFromParent();
      delete list[surfaceIndex];
    }
    sound.setLoop(true);
    sound.setLoopStart(0.1);
    sound.setLoopEnd((sound.buffer?.duration ?? 0) - 0.1);
    sound.setVolumeStoppable(0);
    sound.setRefDistance(this.positions.wheelBase * 2);
    sound.setRolloffFactor(CAR_AUDIO.rolloff);
    sound.offset = offset * (sound.buffer?.duration ?? 0);
    sound.name = kind + "_" + surfaceIndex;
    sound.position.x = position.x;
    sound.position.z = position.z;
    this.container.add(sound);
    list[surfaceIndex] = sound;
    this.onSoundLoaded();
  }

  /** Recovered `onSoundLoaded()` (`4533-4546`). */
  protected onSoundLoaded(): void {
    if (this.ready) return;
    this.loadStatus.loaded++;
    if (this.loadStatus.loaded >= this.loadStatus.count) {
      this.ready = true;
      this.sounds = cameraState.get("isInterior") ? this.interiorSounds : this.exteriorSounds;
      if (this.manager.hasInit) this.update = this.updateLive;
      else
        this.manager.addInitListener(() => {
          this.update = this.updateLive;
        });
    }
  }

  /** Recovered `onInteriorChanged(i)` (`4547-4554`). */
  protected onInteriorChanged(isInterior: boolean): void {
    this.interiorVol = isInterior ? 0.5 : 1;
    if (this.ready) {
      this.suspendInteriorExterior();
      this.sounds = isInterior ? this.interiorSounds : this.exteriorSounds;
    }
  }

  /** Recovered `suspend()` (`4555-4561`). */
  suspend(): void {
    if (!this.ready) return;
    this.suspendInteriorExterior();
    this.sounds.engine?.setVolumeStoppable(0);
    this.sounds.boost?.setVolumeStoppable(0);
    this.sounds.brake?.setVolumeStoppable(0);
  }

  /** Recovered `suspendInteriorExterior()` (`4562-4570`). */
  protected suspendInteriorExterior(): void {
    for (const hit of this.sounds.hits) hit?.setVolumeStoppable(0);
    this.sounds.scrape?.setVolumeStoppable(0);
    for (const wheel of this.sounds.wheels) {
      for (const node of wheel.roll ?? []) node?.setVolumeStoppable(0);
      for (const node of wheel.skid ?? []) node?.setVolumeStoppable(0);
      wheel.sus?.setVolumeStoppable(0);
    }
  }

  /** Recovered `updateCollisions()` (`4245-4272`). */
  protected updateCollisions(): void {
    if (this.vc.didCollide && !this.vc.collisionsDisabled) {
      if (this.coll) {
        const scrape = this.sounds.scrape;
        if (!scrape) return;
        scrape.position.copy(this.vc.collisionPos);
        if (this.vc.speed > 1) {
          scrape.setVolumeStoppable(
            Math.min(1, this.vc.collisionStrength * 2) * this.setting("collisions"),
          );
        } else {
          scrape.setVolumeStoppable(
            Math.min(1, this.vc.collisionStrength * 2 * this.vc.speed) * this.setting("collisions"),
          );
        }
        if (!scrape.isPlaying) scrape.play();
        this.lastScrape = this.manager.appTime;
      } else {
        this.coll = true;
        const hitSound = this.sounds.hits[this.hitIndex];
        if (hitSound && !hitSound.isPlaying) {
          hitSound.position.copy(this.vc.collisionPos);
          hitSound.detune = Math.random() * -1200 + 600;
          hitSound.setVolume(Math.min(1, this.vc.collisionStrength * 0.3) * this.setting("collisions"));
          hitSound.play();
        }
        this.hitIndex = (this.hitIndex + 1) % 2;
      }
    } else if (this.coll && this.manager.appTime - this.lastScrape > 0.1) {
      this.coll = false;
      this.sounds.scrape?.setVolumeStoppable(0);
    }
  }

  /** The original's cleanup loop in `init` over a wheels sound list (`4287-4298`). */
  protected clearWheelSounds(wheels: WheelSoundSlots[]): void {
    for (const wheel of wheels) {
      for (const key of Object.keys(wheel) as (keyof WheelSoundSlots)[]) {
        const value = wheel[key];
        if (Array.isArray(value)) {
          if (value.length) {
            for (const sound of value) {
              if (sound) {
                sound.stop();
                sound.removeFromParent();
              }
            }
          }
        } else if (value) {
          value.stop();
          value.removeFromParent();
        }
      }
    }
    wheels.length = 0;
  }
}

/** `Xa`'s car-specific half: engine, brake and four-wheel mix. */
export class CarAudioController extends VehicleAudioController<CarAudioHost> {
  constructor(vc: CarAudioHost, manager: VehicleAudioManager, container: AudioContainer) {
    super(vc, manager, container, CAR_SOUND_SET);
  }

  /** Recovered `Xa.init()` (`4273-4307`). */
  init(): void {
    this.loadIndex++;
    this.update = this.updateNull;
    this.ready = false;
    this.loadStatus = { count: 0, loaded: 0 };
    this.positions.wheelBase = this.vc.metrics.wheelBase;
    this.positions.axleWidth = this.vc.metrics.axleWidth;
    // `Oi.prepMetrics` (`6259-6264`): the wheel positions the original puts on `layout.wheels`.
    const wheelBase = this.vc.metrics.wheelBase;
    const half = this.vc.metrics.axleWidth / 2;
    this.positions.wheels = [
      { x: wheelBase, z: -half },
      { x: wheelBase, z: half },
      { x: 0, z: -half },
      { x: 0, z: half },
    ];
    const set = this.soundSet;
    this.loadSound(set.engine, "engine", this.vc.name);
    this.loadSound(set.boost, "boost", this.vc.name);
    this.loadSound(set.brake, "brake", this.vc.name);
    this.loadWorldSounds(set.hit, set.scrape, this.vc.name);
    this.clearWheelSounds(this.exteriorSounds.wheels);
    this.clearWheelSounds(this.interiorSounds.wheels);
    for (let index = 0; index < this.positions.wheels.length; index++) {
      const wheel = this.positions.wheels[index];
      if (!wheel) continue;
      this.loadWheelSounds(
        index,
        wheel,
        { roll: set.roll, skid: set.skid, sus: set.suspension },
        this.vc.name + "_wheel_" + index,
      );
    }
    this.lerpTarget = 0;
    this.speedTarget = 0;
  }

  /** Recovered `Xa.updateLive(i)` (`4111-4116`). */
  protected updateLive(dt: number): void {
    this.updateEngine(dt, this.vc.inputs);
    this.updateBrakes();
    this.updateWheels(dt, this.vc.wheels);
    this.updateCollisions();
  }

  /** Recovered `Xa.updateEngine(i, e)` (`4117-4167`). */
  private updateEngine(dt: number, inputs: CarAudioHost["inputs"]): void {
    const engine = this.sounds.engine;
    if (!engine) return;
    const boost = this.sounds.boost;
    if (!boost) return;
    // The original also evaluates `this.vc.powerLerp * 0.8` and
    // `e.accel < 0 && n.direction > 0` here; both values are discarded.
    this.accelPower = 0.4 + (Math.abs(inputs.accel) / (this.vc.tuning.speedFactor * this.vc.tuning.accel)) * 0.6;
    if (this.vc.hasBoost && inputs.accel != 0) this.boostV = this.boostV * 0.9 + 0.1;
    else this.boostV *= 0.95;
    this.boostA = this.boostV * (1 - this.vc.controllerSpeedLerp * 0.5);
    this.speedTarget = Math.min(this.vc.speed, this.vc.tuning.topSpeed + 10) / 15 + 1;
    this.lerpTarget = this.lerpTarget * 0.95 + this.speedTarget * 0.05;
    if (inputs.accel != 0) {
      if (this.decel) {
        this.vol += 0.2;
        this.decel = false;
      }
      this.vol += dt * 2;
      this.vol = Math.min(1, this.vol, this.accelPower);
      this.engineRate = 0.15 + this.lerpTarget * 0.5;
      this.engineRate *= this.vc.tuning.engineRateFactor;
      engine.setPlaybackRate(this.engineRate + this.boostA * 0.1);
      this.t1 = (1 - this.smoothstep(this.vol)) * CAR_AUDIO.engineGain;
      let t = this.t1 * this.interiorVol * this.setting("engine") + this.boostA * 0.2;
      t *= this.vc.tuning.engineVolFactor;
      engine.setVolume(t * (1 - this.vc.controllerSpeedLerp * 0.15));
      boost.setPlaybackRate(this.engineRate * this.vc.tuning.engineBoostFactor + this.boostA * 0.5);
      boost.setVolume(t * (0.5 - 0.4 * this.vc.controllerSpeedLerp + this.boostA * 0.2));
    } else if (this.vol > 0) {
      if (this.decel == false) this.lerpTarget -= 0.05;
      this.decel = true;
      this.vol -= dt;
      this.vol = Math.max(0, this.vol);
      this.t1 = this.vol * CAR_AUDIO.engineGain;
      let t = this.t1 * this.interiorVol * this.setting("engine") + this.boostA * 0.2;
      engine.setVolume(t * (1 - this.vc.controllerSpeedLerp * 0.15));
      boost.setPlaybackRate(this.engineRate * this.vc.tuning.engineBoostFactor + this.boostA * 0.4);
      boost.setVolume(t * (0.5 - 0.3 * this.vc.controllerSpeedLerp + this.boostA * 0.2));
    } else {
      engine.setVolume(0);
      boost.setVolume(0);
    }
  }

  /** Recovered `Xa.updateBrakes()` (`4189-4201`). */
  private updateBrakes(): void {
    const brake = this.sounds.brake;
    if (!this.vc.braking || this.vc.isAirborne || this.vc.softBraking) {
      brake?.setVolumeStoppable(0);
      return;
    }
    if (!brake) return;
    const frontLeft = this.vc.wheels[2]?.downforce ?? 0;
    const frontRight = this.vc.wheels[3]?.downforce ?? 0;
    const i = (frontLeft + frontRight) / 2;
    this.brakeT = this.brakeT * 0.9 + 0.1 * Math.min(i, Math.max(0, (this.vc.speed - 20) / 20));
    brake.setPlaybackRate(1);
    brake.setVolumeStoppable(
      this.brakeT * CAR_AUDIO.brakeGain * this.vc.brakeLerp * this.interiorVol * this.setting("brakes"),
    );
  }

  /** Recovered `Xa.updateWheels(i, e)` (`4202-4244`); the first argument is unused. */
  private updateWheels(_dt: number, wheels: readonly AudioWheelState[]): void {
    const s = Math.max(0, Math.min(1, this.vc.controllerSpeedLerp - 0.01)) * CAR_AUDIO.rollGain * this.setting("roll");
    for (const t of wheels) {
      if (t.i >= this.sounds.wheels.length) break;
      const a = this.sounds.wheels[t.i];
      if (!a) continue;
      this.maxAud = 0;
      const r = 0.05;
      if (t.slip > r) this.maxAud = (Math.abs(t.latDirDot) - r) / (1 - r);
      if (t.locked) {
        this.maxAud = Math.max(this.maxAud, Math.min(1, (Math.abs(t.lonDirDot * t.speed) - 2) / 4));
      }
      if (t.shockFactor == 0) this.maxAud = 0;
      this.tl = this.tls[t.i] ?? 0;
      if (this.maxAud > 0) this.tl = this.tl * 0.95 + 0.05 * this.maxAud;
      else this.tl = this.tl * 0.8;
      if (t.shockFactor < 0.25) this.tl *= t.shockFactor * 4;
      const surface = t.groundState.s;
      const previousSurface = this.surfaces[t.i] ?? 0;
      if (previousSurface != surface) {
        a.skid?.[previousSurface]?.setVolumeStoppable(0);
        a.roll?.[previousSurface]?.setVolumeStoppable(0);
        this.surfaces[t.i] = surface;
      }
      const roll = a.roll?.[surface];
      const skid = a.skid?.[surface];
      if (!roll) continue;
      if (!roll.isPlaying) {
        roll.play();
        skid?.play();
      }
      if (t.shockFactor == 0) roll.setVolume(0.01);
      else roll.setVolume(s);
      roll.setPlaybackRate(0.6 + this.vc.controllerSpeedLerp * 0.4);
      skid?.setVolume(CAR_AUDIO.skidGain * this.tl * this.setting("skid"));
      this.tls[t.i] = this.tl;
      let c = this.tss[t.i] ?? 0;
      let g = -t.shockVel;
      if (g < 1.5) {
        this.tl = 0;
      } else {
        g = (g - 1.5) ** 2;
        this.tl = Math.max(Math.min(1, g), c);
      }
      if (this.tl > c) c = this.tl;
      else c = c * 0.8;
      this.tss[t.i] = c;
      if (t.i < 2) a.sus?.setVolume(c * CAR_AUDIO.suspensionGain * this.interiorVol * this.setting("roll"));
      else a.sus?.setVolume(0);
    }
  }

  /** Recovered `Xa.loadWheelSounds(i, e, s, a)` (`4439-4515`). */
  private loadWheelSounds(
    index: number,
    position: { x: number; z: number },
    sources: WheelSoundSources,
    key: string,
  ): void {
    const loadIndex = this.loadIndex;
    const offset = Math.random() * 0.15 + 0.2 * index;
    const exterior = (this.exteriorSounds.wheels[index] ?? {}) as WheelSoundSlots;
    const interior = (this.interiorSounds.wheels[index] ?? {}) as WheelSoundSlots;
    for (let surface = 0; surface < SURFACE_SOUND_NAMES.length; surface++) {
      const surfaceName = SURFACE_SOUND_NAMES[surface];
      if (!surfaceName) continue;
      const rollPair = sources.roll[surfaceName];
      const skidPair = sources.skid[surfaceName];
      this.loadStatus.count++;
      this.manager.getPositionalAudio(
        rollPair.ext,
        (sound) => {
          if (loadIndex === this.loadIndex) this.onWheelSoundLoaded(sound, exterior, "roll", surface, position, offset);
        },
        exterior.roll?.[surface] ?? null,
        key + "_roll_ext_" + surfaceName,
      );
      this.loadStatus.count++;
      this.manager.getPositionalAudio(
        rollPair.int,
        (sound) => {
          if (loadIndex === this.loadIndex) this.onWheelSoundLoaded(sound, interior, "roll", surface, position, offset);
        },
        interior.roll?.[surface] ?? null,
        key + "_roll_int_" + surfaceName,
      );
      this.loadStatus.count++;
      this.manager.getPositionalAudio(
        skidPair.ext,
        (sound) => {
          if (loadIndex === this.loadIndex) this.onWheelSoundLoaded(sound, exterior, "skid", surface, position, offset);
        },
        // Original bug kept: the existing skid slot is read from `roll` (`4474`).
        exterior.roll?.[surface] ?? null,
        key + "_skid_ext_" + surfaceName,
      );
      this.loadStatus.count++;
      this.manager.getPositionalAudio(
        skidPair.int,
        (sound) => {
          if (loadIndex === this.loadIndex) this.onWheelSoundLoaded(sound, interior, "skid", surface, position, offset);
        },
        // Original bug kept: the existing skid slot is read from `roll` (`4484`).
        interior.roll?.[surface] ?? null,
        key + "_skid_int_" + surfaceName,
      );
    }
    this.loadStatus.count++;
    this.manager.getPositionalAudio(
      sources.sus,
      (sound) => {
        if (loadIndex !== this.loadIndex) return;
        if (exterior.sus) {
          exterior.sus.stop();
          exterior.sus.removeFromParent();
          delete exterior.sus;
        }
        exterior.sus = sound;
        interior.sus = sound;
        sound.setLoop(true);
        sound.setLoopStart(0.1);
        sound.setLoopEnd((sound.buffer?.duration ?? 0) - 0.1);
        sound.setRefDistance(this.positions.axleWidth * 0.64);
        sound.setRolloffFactor(CAR_AUDIO.rolloff);
        sound.setVolumeStoppable(0);
        sound.offset = offset * (sound.buffer?.duration ?? 0);
        sound.detune = Math.random() * -400;
        sound.name = "sus";
        sound.position.x = position.x;
        sound.position.z = position.z;
        this.container.add(sound);
        this.onSoundLoaded();
      },
      exterior.sus ?? null,
      key,
    );
    this.exteriorSounds.wheels[index] = exterior;
    this.interiorSounds.wheels[index] = interior;
  }
}

/** `cc`: the bike's two-wheel audio, extending the shared controller. */
export class BikeAudioController extends VehicleAudioController<BikeAudioHost> {
  private wheelSurface = 0;
  private wheelSoundFactor = 0;
  private wF!: AudioWheelState;
  private wR!: AudioWheelState;

  constructor(vc: BikeAudioHost, manager: VehicleAudioManager, container: AudioContainer) {
    super(vc, manager, container, BIKE_SOUND_SET);
  }

  /** Recovered `cc.init()` (`9314-9347`). */
  init(): void {
    this.loadIndex++;
    this.update = this.updateNull;
    this.ready = false;
    this.loadStatus = { count: 0, loaded: 0 };
    this.positions.wheelBase = this.vc.metrics.wheelBase;
    const set = this.soundSet;
    this.loadSound(set.engine, "engine", this.vc.name);
    this.loadSound(set.boost, "boost", this.vc.name);
    this.loadSound(set.brake, "brake", this.vc.name);
    this.loadWorldSounds(set.hit, set.scrape, this.vc.name);
    this.clearWheelSounds(this.exteriorSounds.wheels);
    this.clearWheelSounds(this.interiorSounds.wheels);
    this.loadWheelSounds(
      new Vector3(this.vc.metrics.wheelBase, this.vc.metrics.wheelRadius, 0),
      { roll: set.roll, skid: set.skid, sus: set.suspension },
      this.vc.name + "_wheel",
    );
    this.lerpTarget = 0;
    this.speedTarget = 0;
    this.wF = this.vc.wheelF;
    this.wR = this.vc.wheelR;
  }

  /** Recovered `cc.updateLive(e)` (`9348-9353`). */
  protected updateLive(dt: number): void {
    this.updateEngine(dt, this.vc.inputs);
    this.updateBrakes();
    this.updateWheels(dt);
    this.updateCollisions();
  }

  /** Recovered `cc.updateEngine(e, s)` (`9354-9396`). */
  private updateEngine(dt: number, inputs: BikeAudioHost["inputs"]): void {
    const engine = this.sounds.engine;
    if (!engine) return;
    const boost = this.sounds.boost;
    if (!boost) return;
    const speedLerp = this.vc.controllerSpeedLerp;
    // The original also evaluates `this.vc.powerLerp * 0.8` and
    // `s.accel < 0 && n.direction > 0` here; both values are discarded.
    this.accelPower = 0.4 + (Math.abs(inputs.accel) / (this.vc.tuning.speedFactor * this.vc.tuning.accel)) * 0.6;
    if (this.vc.hasBoost && inputs.accel != 0) this.boostV = this.boostV * 0.9 + 0.1;
    else this.boostV *= 0.95;
    this.boostA = this.boostV * (1 - speedLerp * 0.5);
    this.speedTarget = Math.min(this.vc.speed, this.vc.tuning.topSpeed + 10) / 15 + 1.5;
    this.lerpTarget = this.lerpTarget * 0.95 + this.speedTarget * 0.05;
    if (inputs.accel != 0 && Math.sign(inputs.accel) == this.vc.direction) {
      if (this.decel) {
        this.vol += 0.2;
        this.decel = false;
      }
      this.vol += dt * 2;
      this.vol = Math.min(1, this.vol, this.accelPower);
      this.engineRate = 0.1 + this.lerpTarget * 0.7;
      engine.setPlaybackRate(this.engineRate + this.boostA * 0.2);
      this.t1 = (1 - this.smoothstep(this.vol)) * BIKE_AUDIO.engineGain;
      const r = this.t1 * this.interiorVol * this.setting("engine") + this.boostA * 0.2;
      engine.setVolume(r * (1 - speedLerp * 0.5));
      boost.setPlaybackRate(this.engineRate * 1.4 + this.boostA * 0.5);
      boost.setVolume(r * (0.5 - 0.3 * speedLerp + this.boostA * 0.2));
    } else if (this.vol > 0) {
      if (this.decel == false) this.lerpTarget -= 0.05;
      this.decel = true;
      this.vol -= dt;
      this.vol = Math.max(0, this.vol);
      this.t1 = this.vol * BIKE_AUDIO.engineGain;
      const r = this.t1 * this.interiorVol * this.setting("engine") + this.boostA * 0.2;
      engine.setVolume(r * (1 - speedLerp * 0.5));
      boost.setPlaybackRate(this.engineRate * 1.4 + this.boostA * 0.4);
      boost.setVolume(r * (0.5 - 0.3 * speedLerp + this.boostA * 0.2));
    } else {
      engine.setVolume(0);
      boost.setVolume(0);
    }
  }

  /** Recovered `cc.updateBrakes()` (`9456-9467`). */
  private updateBrakes(): void {
    const brake = this.sounds.brake;
    if (!this.vc.braking || this.vc.isAirborne || this.vc.softBraking) {
      brake?.setVolumeStoppable(0);
      return;
    }
    if (!brake) return;
    this.brakeT = this.brakeT * 0.9 + 0.1 * Math.min(1, Math.max(0, (this.vc.speed - 30) / 40));
    brake.setPlaybackRate(1);
    brake.setVolumeStoppable(
      this.brakeT * BIKE_AUDIO.brakeGain * this.vc.brakeLerp * this.interiorVol * this.setting("brakes"),
    );
  }

  /** Recovered `cc.updateWheels(e)` (`9397-9442`); the argument is unused. */
  private updateWheels(_dt: number): void {
    const speedLerp = this.vc.controllerSpeedLerp;
    const s = Math.max(0, Math.min(1, speedLerp - 0.01)) * BIKE_AUDIO.rollGain * this.setting("roll");
    const a = this.sounds.wheels[0];
    if (!a) return;
    const wR = this.wR;
    const wF = this.wF;
    const ie = bikeWheelState;
    ie.lat = Math.max(Math.abs(wR.latDirDot), Math.abs(wF.latDirDot));
    ie.speed = Math.max(wR.speed, wF.speed);
    ie.wheelVol = Math.max(0, Math.min(1, ((Math.abs(ie.lat) - 0.05) * ie.speed - 2) / 4));
    if (wR.locked && wR.shockFactor > 0.1) {
      ie.wheelVol = Math.max(ie.wheelVol, Math.min(1, (Math.abs(wR.lonDirDot * wR.speed) - 2) / 4));
    }
    if (ie.wheelVol > 0) this.wheelSoundFactor = this.wheelSoundFactor * 0.95 + 0.05 * ie.wheelVol;
    else this.wheelSoundFactor = this.wheelSoundFactor * 0.8;
    // Original bug kept: the rear wheel's shock factor is used twice (`9421`).
    ie.contact = Math.min(1, Math.max(wR.shockFactor, wR.shockFactor) * 4);
    this.wheelSoundFactor *= ie.contact;
    ie.surface = wR.groundState.s;
    if (this.wheelSurface != ie.surface) {
      a.skid?.[this.wheelSurface]?.setVolumeStoppable(0);
      a.roll?.[this.wheelSurface]?.setVolumeStoppable(0);
      this.wheelSurface = ie.surface;
    }
    const roll = a.roll?.[ie.surface];
    const skid = a.skid?.[ie.surface];
    if (!roll) return;
    if (!roll.isPlaying) {
      roll.play();
      skid?.play();
    }
    if (ie.contact == 0) roll.setVolume(0.01);
    else roll.setVolume(s);
    skid?.setVolume(BIKE_AUDIO.skidGain * this.wheelSoundFactor * this.setting("skid"));
    const t = Math.max(Math.abs(wR.shockVel), Math.abs(wF.shockVel));
    if (t < 0.5) {
      ie.sus *= 0.8;
    } else {
      const r = Math.min(1, (t - 0.5) * 2);
      if (r > ie.sus) ie.sus = ie.sus * 0.5 + 0.5 * r;
    }
    a.sus?.setVolume(ie.sus * BIKE_AUDIO.suspensionGain * this.interiorVol * this.setting("roll"));
  }

  /** Recovered `cc.loadWheelSounds(e, s, a)` (`9468-9538`). */
  private loadWheelSounds(position: Vector3, sources: WheelSoundSources, key: string): void {
    const loadIndex = this.loadIndex;
    const exterior = (this.exteriorSounds.wheels[0] ?? {}) as WheelSoundSlots;
    const interior = (this.interiorSounds.wheels[0] ?? {}) as WheelSoundSlots;
    for (let surface = 0; surface < SURFACE_SOUND_NAMES.length; surface++) {
      const surfaceName = SURFACE_SOUND_NAMES[surface];
      if (!surfaceName) continue;
      const rollPair = sources.roll[surfaceName];
      const skidPair = sources.skid[surfaceName];
      this.loadStatus.count++;
      this.manager.getPositionalAudio(
        rollPair.ext,
        (sound) => {
          if (loadIndex === this.loadIndex) this.onWheelSoundLoaded(sound, exterior, "roll", surface, position);
        },
        exterior.roll?.[surface] ?? null,
        key + "_roll_ext_" + surfaceName,
      );
      this.loadStatus.count++;
      this.manager.getPositionalAudio(
        rollPair.int,
        (sound) => {
          if (loadIndex === this.loadIndex) this.onWheelSoundLoaded(sound, interior, "roll", surface, position);
        },
        interior.roll?.[surface] ?? null,
        key + "_roll_int_" + surfaceName,
      );
      this.loadStatus.count++;
      this.manager.getPositionalAudio(
        skidPair.ext,
        (sound) => {
          if (loadIndex === this.loadIndex) this.onWheelSoundLoaded(sound, exterior, "skid", surface, position);
        },
        // Original bug kept: the existing skid slot is read from `roll` (`9499`).
        exterior.roll?.[surface] ?? null,
        key + "_skid_ext_" + surfaceName,
      );
      this.loadStatus.count++;
      this.manager.getPositionalAudio(
        skidPair.int,
        (sound) => {
          if (loadIndex === this.loadIndex) this.onWheelSoundLoaded(sound, interior, "skid", surface, position);
        },
        // Original bug kept: the existing skid slot is read from `roll` (`9508`).
        interior.roll?.[surface] ?? null,
        key + "_skid_int_" + surfaceName,
      );
    }
    this.loadStatus.count++;
    this.manager.getPositionalAudio(
      sources.sus,
      (sound) => {
        if (loadIndex !== this.loadIndex) return;
        if (exterior.sus) {
          exterior.sus.stop();
          exterior.sus.removeFromParent();
          delete exterior.sus;
        }
        exterior.sus = sound;
        interior.sus = sound;
        sound.setLoop(true);
        sound.setLoopStart(0.1);
        sound.setLoopEnd((sound.buffer?.duration ?? 0) - 0.1);
        sound.setRefDistance(0.5);
        sound.setRolloffFactor(BIKE_AUDIO.rolloff);
        sound.setVolumeStoppable(0);
        sound.detune = Math.random() * -400;
        sound.name = "sus";
        sound.position.x = position.x;
        sound.position.z = position.z;
        this.container.add(sound);
        this.onSoundLoaded();
      },
      exterior.sus ?? null,
      key,
    );
    this.exteriorSounds.wheels[0] = exterior;
    this.interiorSounds.wheels[0] = interior;
  }
}
