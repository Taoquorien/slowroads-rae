import { Clock, Matrix4, Quaternion, Vector3 } from "three";
import type { Camera, Object3D } from "three";
import { audioSettings } from "../config/AudioSettings";
import { autodrive } from "../config/LiveState";
import type { GameLoop } from "../core/GameLoop";
import { AUDIO_CHIMES } from "./SoundSets";

/**
 * The original's audio layer: `Ji` (the base audio node), `ug` (positional
 * audio), `cg` (the listener) and `wg` (the manager singleton), recovered from
 * `conifers.26f84295.js:23865-25020`.
 *
 * The reconstruction keeps the same node graph, scheduling and caching:
 * - a node's `gain` connects to the listener's input (`gain` on the master
 *   listener, which connects to the context destination);
 * - a positional node routes its source through an HRTF `PannerNode` into its
 *   own `gain`, and its panner is moved from the attached container's world
 *   matrix every frame while it plays;
 * - `setVolumeStoppable(value)` starts the node when a positive volume is set
 *   and pauses it when the volume reaches zero;
 * - `getAudio` caches by `src + "_" + key`, while `getPositionalAudio` only
 *   checks that cache and otherwise builds a fresh node per request — the
 *   original never fills the cache with positional nodes;
 * - requests made before `init()` are queued and drained in the original's
 *   order, followed by the init listeners.
 *
 * `AudioManager` replaces the earlier simplified sample-layer manager: the
 * vehicle controllers (`VehicleAudio.ts`), the world loops and the autodrive
 * chimes now all drive their own nodes through this layer, exactly as the
 * original's `Xa` / `cc` / scene audio code does.
 */

/** The listener (`cg`): master gain, and the Web Audio listener pose. */
export class AudioListenerNode {
  readonly type = "AudioListener";
  readonly context: AudioContext;
  readonly gain: GainNode;
  /** Seconds between two matrix updates (`timeDelta`, used to ramp the pose). */
  timeDelta = 0;
  private readonly clock = new Clock();

  constructor(context: AudioContext) {
    this.context = context;
    this.gain = context.createGain();
    this.gain.connect(context.destination);
  }

  getInput(): AudioNode {
    return this.gain;
  }

  getMasterVolume(): number {
    return this.gain.gain.value;
  }

  /** Recovered `cg.setMasterVolume`: a 10 ms approach to the new level. */
  setMasterVolume(value: number): this {
    this.gain.gain.setTargetAtTime(value, this.context.currentTime, 0.01);
    return this;
  }

  /**
   * Recovered `cg.updateMatrixWorld`: ramps the Web Audio listener to the
   * camera's world pose (`forward` is the camera's -Z axis, `up` the default
   * listener up `(0, 1, 0)`).
   */
  updateMatrixWorld(camera: Camera): void {
    const t = this.context.listener;
    this.timeDelta = this.clock.getDelta();
    camera.updateMatrixWorld();
    camera.matrixWorld.decompose(listenerPos, listenerQuat, listenerScale);
    listenerForward.set(0, 0, -1).applyQuaternion(listenerQuat);
    if (t.positionX) {
      const s = this.context.currentTime + this.timeDelta;
      t.positionX.linearRampToValueAtTime(listenerPos.x, s);
      t.positionY.linearRampToValueAtTime(listenerPos.y, s);
      t.positionZ.linearRampToValueAtTime(listenerPos.z, s);
      t.forwardX.linearRampToValueAtTime(listenerForward.x, s);
      t.forwardY.linearRampToValueAtTime(listenerForward.y, s);
      t.forwardZ.linearRampToValueAtTime(listenerForward.z, s);
      t.upX.linearRampToValueAtTime(0, s);
      t.upY.linearRampToValueAtTime(1, s);
      t.upZ.linearRampToValueAtTime(0, s);
    } else {
      // Older Web Audio implementations expose only the deprecated setters.
      const legacy = t as unknown as {
        setPosition(x: number, y: number, z: number): void;
        setOrientation(fx: number, fy: number, fz: number, ux: number, uy: number, uz: number): void;
      };
      legacy.setPosition(listenerPos.x, listenerPos.y, listenerPos.z);
      legacy.setOrientation(listenerForward.x, listenerForward.y, listenerForward.z, 0, 1, 0);
    }
  }
}

const listenerPos = new Vector3();
const listenerQuat = new Quaternion();
const listenerScale = new Vector3();
const listenerForward = new Vector3();

/**
 * The container the original's audio controllers add their nodes to (`n.audioObj`
 * in `DevMidlineGenerator`: an `Object3D` child of the vehicle node). Keeping
 * a plain child list here leaves the Web Audio nodes out of the rendered scene
 * graph while still giving the positional nodes their parent world matrix.
 */
export class AudioContainer {
  readonly children: LoopAudio[] = [];

  constructor(readonly parent: Object3D) {}

  get matrixWorld(): Matrix4 {
    return this.parent.matrixWorld;
  }

  add<T extends LoopAudio>(child: T): T {
    if (child.parent !== this) {
      child.removeFromParent();
      child.parent = this;
      this.children.push(child);
    }
    return child;
  }

  remove(child: LoopAudio): this {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    if (child.parent === this) child.parent = null;
    return this;
  }

  clear(): this {
    for (const child of this.children) child.parent = null;
    this.children.length = 0;
    return this;
  }
}

/**
 * Recovered `Ji` (`conifers.26f84295.js:23938-24166`) with the patched `stop`
 * and `setVolumeStoppable` (`24868-24888`). The fields the vehicle
 * controllers assign directly (`detune`, `offset`, `onEnded`, `name`, ...) are
 * public, exactly as they are on the original object.
 */
export class LoopAudio {
  readonly type = "Audio";
  /** The original's `userData`; the world loops tag a node with its sample URL. */
  readonly userData: { id?: string } = {};
  readonly context: AudioContext;
  readonly gain: GainNode;
  autoplay = false;
  buffer: AudioBuffer | null = null;
  detune = 0;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  offset = 0;
  duration: number | undefined = undefined;
  playbackRate = 1;
  isPlaying = false;
  hasPlaybackControl = true;
  source: AudioBufferSourceNode | null = null;
  sourceType = "empty";
  _startedAt = 0;
  _progress = 0;
  _connected = false;
  name = "";
  parent: AudioContainer | null = null;
  /** `onEnded` is an own property on the hit sounds, like the original's. */
  onEnded: () => void = () => {
    this.isPlaying = false;
  };

  constructor(readonly listener: AudioListenerNode) {
    this.context = listener.context;
    this.gain = this.context.createGain();
    this.gain.connect(listener.getInput());
  }

  getOutput(): AudioNode {
    return this.gain;
  }

  setBuffer(buffer: AudioBuffer): this {
    this.buffer = buffer;
    this.sourceType = "buffer";
    if (this.autoplay) this.play();
    return this;
  }

  play(delay = 0): this | undefined {
    if (this.isPlaying === true) {
      console.warn("THREE.Audio: Audio is already playing.");
      return;
    }
    if (this.hasPlaybackControl === false) {
      console.warn("THREE.Audio: this Audio has no playback control.");
      return;
    }
    this._startedAt = this.context.currentTime + delay;
    const source = this.context.createBufferSource();
    source.buffer = this.buffer;
    source.loop = this.loop;
    source.loopStart = this.loopStart;
    source.loopEnd = this.loopEnd;
    source.onended = this.onEnded.bind(this);
    source.start(this._startedAt, this._progress + this.offset, this.duration);
    this.isPlaying = true;
    this.source = source;
    this.setDetune(this.detune);
    this.setPlaybackRate(this.playbackRate);
    this.connect();
    return this;
  }

  pause(): this {
    if (this.hasPlaybackControl === false) {
      console.warn("THREE.Audio: this Audio has no playback control.");
      return this;
    }
    if (this.isPlaying === true) {
      this._progress += Math.max(this.context.currentTime - this._startedAt, 0) * this.playbackRate;
      if (this.loop === true) {
        this._progress = this._progress % (this.duration || this.buffer?.duration || 0);
      }
      this.source?.stop();
      if (this.source) this.source.onended = null;
      this.isPlaying = false;
    }
    return this;
  }

  /** Recovered `Ji.prototype.stop` (`conifers.26f84295.js:24868-24880`). */
  stop(): this {
    if (this.hasPlaybackControl === false) {
      console.warn("THREE.Audio: this Audio has no playback control.");
      return this;
    }
    this._progress = 0;
    if (this.source !== null) {
      try {
        this.source.stop();
      } catch {
        // The source was never started or has already ended.
      }
      this.source.onended = null;
    }
    this.isPlaying = false;
    return this;
  }

  connect(): this {
    this.source?.connect(this.getOutput());
    this._connected = true;
    return this;
  }

  disconnect(): this {
    this.source?.disconnect(this.getOutput());
    this._connected = false;
    return this;
  }

  setDetune(value: number): this | undefined {
    this.detune = value;
    if (this.source && this.source.detune !== undefined) {
      if (this.isPlaying === true) {
        this.source.detune.setTargetAtTime(this.detune, this.context.currentTime, 0.01);
      }
      return this;
    }
    return undefined;
  }

  getDetune(): number {
    return this.detune;
  }

  setPlaybackRate(value: number): this {
    if (this.hasPlaybackControl === false) {
      console.warn("THREE.Audio: this Audio has no playback control.");
      return this;
    }
    this.playbackRate = value;
    if (this.isPlaying === true && this.source) {
      this.source.playbackRate.setTargetAtTime(this.playbackRate, this.context.currentTime, 0.01);
    }
    return this;
  }

  getPlaybackRate(): number {
    return this.playbackRate;
  }

  getLoop(): boolean {
    if (this.hasPlaybackControl === false) {
      console.warn("THREE.Audio: this Audio has no playback control.");
      return false;
    }
    return this.loop;
  }

  setLoop(value: boolean): this {
    if (this.hasPlaybackControl === false) {
      console.warn("THREE.Audio: this Audio has no playback control.");
      return this;
    }
    this.loop = value;
    if (this.isPlaying === true && this.source) this.source.loop = this.loop;
    return this;
  }

  setLoopStart(value: number): this {
    this.loopStart = value;
    return this;
  }

  setLoopEnd(value: number): this {
    this.loopEnd = value;
    return this;
  }

  getVolume(): number {
    return this.gain.gain.value;
  }

  /** Recovered `setVolume`: a 10 ms approach to the new gain. */
  setVolume(value: number): this {
    this.gain.gain.setTargetAtTime(value, this.context.currentTime, 0.01);
    return this;
  }

  /** Recovered `Ji.prototype.setVolumeStoppable` (`24881-24888`). */
  setVolumeStoppable(value: number): this {
    this.gain.gain.setTargetAtTime(value, this.context.currentTime + 0.01, 0.01);
    if (!this.isPlaying && value > 0) this.play();
    else if (this.isPlaying && value == 0) this.pause();
    return this;
  }

  removeFromParent(): this {
    if (this.parent) this.parent.remove(this);
    return this;
  }

  /** The reconstruction's teardown helper; the original lets the nodes be collected. */
  dispose(): this {
    this.stop();
    this.source?.disconnect();
    this.gain.disconnect();
    if (this.parent) this.removeFromParent();
    return this;
  }
}

/**
 * Recovered `ug` (`conifers.26f84295.js:24168-24234`): an HRTF panner feeding
 * the node's gain, positioned from its parent container's world matrix.
 */
export class PositionalAudio extends LoopAudio {
  readonly panner: PannerNode;
  readonly position = new Vector3();

  constructor(listener: AudioListenerNode) {
    super(listener);
    this.panner = this.context.createPanner();
    this.panner.panningModel = "HRTF";
    this.panner.connect(this.gain);
  }

  getOutput(): AudioNode {
    return this.panner;
  }

  connect(): this {
    super.connect();
    this.panner.connect(this.gain);
    return this;
  }

  disconnect(): this {
    super.disconnect();
    this.panner.disconnect(this.gain);
    return this;
  }

  getRefDistance(): number {
    return this.panner.refDistance;
  }

  setRefDistance(value: number): this {
    this.panner.refDistance = value;
    return this;
  }

  getRolloffFactor(): number {
    return this.panner.rolloffFactor;
  }

  setRolloffFactor(value: number): this {
    this.panner.rolloffFactor = value;
    return this;
  }

  getDistanceModel(): DistanceModelType {
    return this.panner.distanceModel;
  }

  setDistanceModel(value: DistanceModelType): this {
    this.panner.distanceModel = value;
    return this;
  }

  getMaxDistance(): number {
    return this.panner.maxDistance;
  }

  setMaxDistance(value: number): this {
    this.panner.maxDistance = value;
    return this;
  }

  setDirectionalCone(coneInnerAngle: number, coneOuterAngle: number, coneOuterGain: number): this {
    this.panner.coneInnerAngle = coneInnerAngle;
    this.panner.coneOuterAngle = coneOuterAngle;
    this.panner.coneOuterGain = coneOuterGain;
    return this;
  }

  /**
   * Recovered `ug.updateMatrixWorld` (`24196-24234`): the world matrix is the
   * container's world matrix times this node's local position, and the panner
   * faces the container's local +Z axis. Silent or stopped nodes are skipped.
   */
  updateMatrixWorld(): void {
    if (this.hasPlaybackControl === true && this.isPlaying === false) return;
    const parentMatrix = this.parent ? this.parent.matrixWorld : null;
    if (parentMatrix) {
      parentMatrix.decompose(pannerPos, pannerQuat, pannerScale);
      pannerWorldPos.copy(this.position).applyMatrix4(parentMatrix);
    } else {
      pannerQuat.identity();
      pannerWorldPos.copy(this.position);
    }
    pannerForward.set(0, 0, 1).applyQuaternion(pannerQuat);
    const t = this.panner;
    if (t.positionX) {
      const n = this.context.currentTime + this.listener.timeDelta;
      t.positionX.linearRampToValueAtTime(pannerWorldPos.x, n);
      t.positionY.linearRampToValueAtTime(pannerWorldPos.y, n);
      t.positionZ.linearRampToValueAtTime(pannerWorldPos.z, n);
      t.orientationX.linearRampToValueAtTime(pannerForward.x, n);
      t.orientationY.linearRampToValueAtTime(pannerForward.y, n);
      t.orientationZ.linearRampToValueAtTime(pannerForward.z, n);
    } else {
      const legacy = t as unknown as {
        setPosition(x: number, y: number, z: number): void;
        setOrientation(x: number, y: number, z: number): void;
      };
      legacy.setPosition(pannerWorldPos.x, pannerWorldPos.y, pannerWorldPos.z);
      legacy.setOrientation(pannerForward.x, pannerForward.y, pannerForward.z);
    }
  }

  dispose(): this {
    super.dispose();
    this.panner.disconnect();
    return this;
  }
}

const pannerPos = new Vector3();
const pannerQuat = new Quaternion();
const pannerScale = new Vector3();
const pannerWorldPos = new Vector3();
const pannerForward = new Vector3();

interface Chime {
  readonly src: string;
  readonly vol: number;
  sound: LoopAudio | null;
}

/**
 * Recovered `wg` (`conifers.26f84295.js:24890-25020`): the audio manager
 * singleton. `master` is the listener's master level (silent while the ticker
 * is paused or hidden, faded in over a second after the context starts), the
 * two autodrive chimes play on every `autodrive` change, and the request
 * queues drain on `init()`.
 */
export class AudioManager {
  private listener: AudioListenerNode | null = null;
  /** Recovered `hasInit`. */
  hasInit = false;
  private cannotInit = false;
  private muted = false;
  /** Recovered `prevLevel`: the master level remembered by `mute()`. */
  private prevLevel = 0.5;
  private wasMuted = false;
  private ticker: GameLoop | null = null;
  private fadeCounter = 0;
  private readonly fadeTime = 1;
  private readonly initQueue: [string, (audio: LoopAudio) => void, string][] = [];
  private readonly initQueuePositional: [string, (audio: LoopAudio) => void, PositionalAudio | null, string][] = [];
  private readonly initListeners: Array<() => void> = [];
  /** Recovered `Vn`: the non-positional audio objects handed out, by `src + "_" + key`. */
  private readonly audioCache = new Map<string, LoopAudio>();
  /** Decoded buffers by URL; the browser's HTTP cache does the same for the original's XHR loader. */
  private readonly buffers = new Map<string, AudioBuffer>();
  /** Every positional node created, so the frame update can ramp their panners like the scene graph. */
  private readonly positionalNodes = new Set<PositionalAudio>();
  private readonly chimes: Record<"autoOn" | "autoOff", Chime> = {
    autoOn: { ...AUDIO_CHIMES.autoOn, sound: null },
    autoOff: { ...AUDIO_CHIMES.autoOff, sound: null },
  };

  /** `mt.appTime`: the ticker's clock, which the collision scrape timer reads. */
  get appTime(): number {
    return this.ticker?.elapsed ?? 0;
  }

  get context(): AudioContext | null {
    return this.listener?.context ?? null;
  }

  /**
   * Recovered `init()` (`24910-24950`): the original's input manager calls it
   * on the first key press; the application wires it to `InputManager.onFirstGesture`.
   */
  init(): void {
    if (this.hasInit || this.cannotInit) return;
    let ctx: AudioContext;
    try {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) {
        this.cannotInit = true;
        return;
      }
      ctx = new Ctor();
    } catch (error) {
      console.warn("Audio unavailable", error);
      this.cannotInit = true;
      return;
    }
    const listener = new AudioListenerNode(ctx);
    this.listener = listener;
    this.ticker?.addStateListener(this.onTickerState);
    this.ticker?.addBlurListener(this.onTickerState);
    listener.setMasterVolume(this.masterLevel());
    audioSettings.addListener("master", this.onLevelChanged);
    autodrive.addListener(this.onAutodriveChanged);
    if (ctx.state !== "running") void ctx.resume();
    listener.setMasterVolume(0);
    this.fadeCounter = 0;
    this.ticker?.addListener(this.fadeIn);
    for (const chime of Object.values(this.chimes)) this.loadChime(chime);
    this.hasInit = true;
    const queued = this.initQueue.splice(0);
    for (const [src, callback, key] of queued) this.getAudio(src, callback, key);
    const queuedPositional = this.initQueuePositional.splice(0);
    for (const [src, callback, existing, key] of queuedPositional) this.requestPositional(src, callback, existing, key);
    const listeners = this.initListeners.splice(0);
    for (const listenerCallback of listeners) listenerCallback();
  }

  /** Recovered `mute()`: remembers the current master level and sets it to 0. */
  mute(): void {
    if (this.muted) return;
    this.muted = true;
    this.prevLevel = this.masterLevel();
    audioSettings.set("master", 0);
  }

  /** Recovered `unmute()`: restores the master level remembered by `mute()`. */
  unmute(): void {
    if (!this.muted) return;
    this.muted = false;
    audioSettings.set("master", this.prevLevel);
  }

  /** Recovered `toggleMute()`: while paused it flips `wasMuted` instead. */
  toggleMute(): void {
    if (this.ticker?.paused) this.wasMuted = !this.wasMuted;
    else if (this.muted) this.unmute();
    else this.mute();
  }

  /** Recovered `addInitListener`. */
  addInitListener(listener: () => void): void {
    this.initListeners.push(listener);
  }

  /**
   * Recovered `bindTicker`: the manager follows the ticker's pause/blur state
   * and its frames drive the fade-in. (The original reaches the ticker through
   * `un`; the reconstruction passes it in.)
   */
  bindTicker(loop: GameLoop): void {
    this.ticker = loop;
    if (this.hasInit) {
      loop.addStateListener(this.onTickerState);
      loop.addBlurListener(this.onTickerState);
      loop.addListener(this.fadeIn);
    }
  }

  private masterLevel(): number {
    return Number(audioSettings.get("master"));
  }

  /** Recovered `onLevelChanged` (`24896-24899`): applied at once unless the ticker is paused. */
  private readonly onLevelChanged = (level: number | string): void => {
    this.muted = level == 0;
    if (!this.ticker?.paused) this.listener?.setMasterVolume(Number(level));
  };

  /** Recovered `onTickerState` (`24900-24908`): silent while paused or hidden. */
  private readonly onTickerState = (): void => {
    const ticker = this.ticker;
    if (!ticker || !this.listener) return;
    if (ticker.paused || ticker.isBlurred) {
      this.wasMuted = this.muted;
      this.listener.setMasterVolume(0);
    } else if (!this.wasMuted) {
      this.listener.setMasterVolume(this.masterLevel());
    }
  };

  /** Recovered `fadeIn` (`24951-24960`): `min(master, t / 1 s)`, squared. */
  private readonly fadeIn = (dt: number): void => {
    if (!this.listener) return;
    this.fadeCounter += dt;
    let level = Math.min(this.masterLevel(), this.fadeCounter / this.fadeTime);
    level *= level;
    this.listener.setMasterVolume(level);
    if (this.fadeCounter / this.fadeTime >= 1) this.ticker?.removeListener(this.fadeIn);
  };

  /** Recovered: `Eg.addListener(t => t ? this.play("autoOn") : this.play("autoOff"))`. */
  private readonly onAutodriveChanged = (active: boolean): void => {
    active ? this.play("autoOn") : this.play("autoOff");
  };

  /** Recovered `play(e)` (`24961-24966`): restarts a chime when it is already playing. */
  play(name: "autoOn" | "autoOff"): void {
    const chime = this.chimes[name];
    if (chime.sound) {
      if (chime.sound.isPlaying) chime.sound.stop();
      chime.sound.play();
    }
  }

  /** Recovered `loadAudio(e)` (`24966-24971`). */
  private loadChime(chime: Chime): void {
    if (!this.listener) return;
    const audio = new LoopAudio(this.listener);
    void this.loadBuffer(chime.src, (buffer) => {
      audio.setBuffer(buffer);
      chime.sound = audio;
      if (chime.vol) audio.setVolume(chime.vol);
    });
  }

  /**
   * Recovered `getAudio(e, t, n = "")` (`24972-24988`): a shared loop by
   * `src + "_" + key`, created on first use.
   */
  getAudio(src: string, callback: (audio: LoopAudio) => void, key = ""): void {
    if (!this.hasInit) {
      this.initQueue.push([src, callback, key]);
      return;
    }
    const listener = this.listener;
    if (!listener) return;
    const cacheKey = src + "_" + key;
    const cached = this.audioCache.get(cacheKey);
    if (cached) {
      callback(cached);
      return;
    }
    const audio = new LoopAudio(listener);
    void this.loadBuffer(src, (buffer) => {
      const hit = this.audioCache.get(cacheKey);
      if (hit) {
        callback(hit);
        return;
      }
      audio.setBuffer(buffer);
      this.audioCache.set(cacheKey, audio);
      callback(audio);
    });
  }

  /**
   * Recovered `getPositionalAudio(e, t, n = null, s = "")` (`24989-25005`):
   * a fresh `ug` unless the shared cache already holds `src + "_" + key`.
   */
  getPositionalAudio(
    src: string,
    callback: (audio: PositionalAudio) => void,
    existing: PositionalAudio | null = null,
    key = "",
  ): void {
    this.requestPositional(src, (audio) => callback(audio as PositionalAudio), existing, key);
  }

  private requestPositional(
    src: string,
    callback: (audio: LoopAudio) => void,
    existing: PositionalAudio | null,
    key: string,
  ): void {
    if (!this.hasInit) {
      this.initQueuePositional.push([src, callback, existing, key]);
      return;
    }
    const listener = this.listener;
    if (!listener) return;
    const cacheKey = src + "_" + key;
    const cached = this.audioCache.get(cacheKey);
    if (cached) {
      callback(cached);
      return;
    }
    let node = existing;
    if (node == null) {
      node = new PositionalAudio(listener);
      this.positionalNodes.add(node);
    } else {
      this.positionalNodes.add(node);
    }
    (node.panner as unknown as { src: string }).src = src;
    void this.loadBuffer(src, (buffer) => {
      node.setBuffer(buffer);
      callback(node);
    });
  }

  /**
   * The loader: fetch and decode; one decoded buffer per URL is reused (the
   * original's `AudioLoader` refetches, but the browser HTTP cache serves the
   * same bytes, and an `AudioBuffer` is immutable). A failed load is reported
   * and never calls back, like the original's loader error path.
   */
  private async loadBuffer(src: string, callback: (buffer: AudioBuffer) => void): Promise<void> {
    const ctx = this.listener?.context;
    if (!ctx) return;
    let buffer = this.buffers.get(src);
    if (!buffer) {
      try {
        const response = await fetch(src);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.arrayBuffer();
        buffer = await ctx.decodeAudioData(data);
        this.buffers.set(src, buffer);
      } catch (error) {
        console.warn(`Audio sample unavailable: ${src}`, error);
        return;
      }
    }
    // The context may have been closed by teardown while decoding.
    if (this.listener?.context !== ctx) return;
    callback(buffer);
  }

  /**
   * Called from the render pass after the scene's matrices are current (the
   * original's listener and panners update inside `scene.updateMatrixWorld`
   * during `WebGLRenderer.render`). Ramps the listener to the camera pose and
   * every attached positional node to its container's world transform.
   */
  updateScene(camera: Camera): void {
    if (!this.listener) return;
    this.listener.updateMatrixWorld(camera);
    for (const node of this.positionalNodes) {
      if (node.parent) node.updateMatrixWorld();
    }
  }

  dispose(): void {
    audioSettings.removeListener("master", this.onLevelChanged);
    autodrive.removeListener(this.onAutodriveChanged);
    if (this.ticker) {
      this.ticker.removeStateListener(this.onTickerState);
      this.ticker.removeBlurListener(this.onTickerState);
      this.ticker.removeListener(this.fadeIn);
    }
    this.ticker = null;
    this.initQueue.length = 0;
    this.initQueuePositional.length = 0;
    this.initListeners.length = 0;
    for (const audio of this.audioCache.values()) audio.dispose();
    this.audioCache.clear();
    for (const node of this.positionalNodes) node.dispose();
    this.positionalNodes.clear();
    for (const chime of Object.values(this.chimes)) {
      chime.sound?.dispose();
      chime.sound = null;
    }
    const context = this.listener?.context ?? null;
    this.listener?.gain.disconnect();
    this.listener = null;
    this.hasInit = false;
    this.cannotInit = false;
    this.buffers.clear();
    if (context && context.state !== "closed") void context.close().catch(() => {});
  }
}
