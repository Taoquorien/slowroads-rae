import {
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
} from "three";
import type { Camera, Texture } from "three";
import { AtmosphereFog, assignSceneFog } from "./Atmosphere";
import { createCloudMaterial } from "./CloudMaterial";
import type { CloudMaterialHandles } from "./CloudMaterial";
import { getEnvironmentPreset } from "./Presets";
import type { EnvironmentPreset } from "./Presets";
import { Snow, loadSnowSprite } from "./Snow";
import type { SnowVehicle } from "./Snow";

/** What the scene manager needs from the vehicle (`P` in the original). */
export interface EnvironmentVehicle extends SnowVehicle {
  /** Recovered `Ec.setHeadlightIntensity`. */
  setHeadlightIntensity(intensity: number): void;
}
import { Stars } from "./Stars";

/** Recovered `E_1.seaLevel = 0` for the Earth (Hills) scene. */
const WATER_LEVEL = 0;

/**
 * Graphics-dependent values the scene manager reads from `bI()`
 * (`DevMidlineGenerator.7013ef99.js:23458-23492`).
 */
export interface EnvironmentOptions {
  /** `G_1.detail`: the cloud layer is hidden at detail 0. */
  detail: number;
  /** `bR` — `tileSize * 2`. */
  viewDistance: number;
  /** `cA` — the cloud layer's altitude. */
  cloudAltitude: number;
  /** `bL` — `max(viewDistance * 2, cloudAltitude * 12)`: the layer's width. */
  cloudRange: number;
  /** `c8` — `max(20, cloudRange / 400)`: plane segments per side. */
  cloudSegments: number;
  /** `cG` — `detail > 2` switches the fog ramp to exponential-squared. */
  exp2Fog: boolean;
  /** `maps.clouds`; without it the layer stays hidden. */
  cloudMap: Texture | null;
  /** Recovered `os` (`noise_finer`): the snow shader's drift noise; without it there is no snowfall. */
  snowNoise: Texture | null;
}

/** The reference capture's settings (Medium detail, view distance 1). */
const DEFAULT_OPTIONS: EnvironmentOptions = {
  detail: 1,
  viewDistance: 960,
  cloudAltitude: 300,
  cloudRange: 3600,
  cloudSegments: 20,
  exp2Fog: false,
  cloudMap: null,
  snowNoise: null,
};

/**
 * Sky, fog, sun, ambient light and water.
 *
 * Evidence: the original scene manager (`SettingsManager.a31845d6.js`) builds
 * the sky as a huge camera-child plane with a fog-enabled basic material, and
 * paints it entirely through the custom fog chunks:
 *
 * ```js
 * this.sky = new D0(new z2(1, 1, 1, 1), rs);
 * this.sky.scale.set(1e6, 1e5, 1e5);
 * this.sky.renderOrder = -10;
 * this.sky.frustumCulled = false;
 * this.sky.position.z = -bR + 0.1;   // updateSky(); bR = view distance
 * ```
 *
 * The plane sits one decimetre inside the far plane, so every pixel is fully
 * fogged and the angular `fogColor` -> `fogColorB` blend becomes the sky
 * gradient. The sun is a DirectionalLight positioned ten metres above the car
 * and targeted at it (straight down); the hemisphere light reuses the sun
 * colour with a black ground colour, and the ambient light uses the preset's
 * blue-grey ambient colour.
 *
 * The cloud layer is the recovered `this.clouds` mesh
 * (`SettingsManager.a31845d6.js:15622-15628, 16001-16002`): a plane the size
 * of `cloudRange`, rotated flat, drawn right after the sky. It follows the
 * camera in x/z at `cloudAltitude`, and its shader uniforms get the camera
 * position and a time that advances by `dt * 2`.
 */
export class Environment {
  /** The live preset; `applyPreset` replaces it. */
  preset: EnvironmentPreset;
  /** The scene's fog object; a style change installs a new one (`updateSky`). */
  fog: AtmosphereFog;
  readonly sun: DirectionalLight;
  readonly sky: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly clouds: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly cloudUniforms: CloudMaterialHandles | null;
  /** `be && X.detail > 0`: the cloud layer's visibility above water. */
  private cloudsVisible: boolean;
  private readonly cloudAltitude: number;
  private readonly scene: Scene;
  private readonly viewDistance: number;
  private readonly detail: number;
  private readonly cameraWorld = new Vector3();
  private readonly stars: Stars;
  private readonly snow: Snow | null;
  /** Recovered `A3.appTime`: drives the snowfall. */
  private appTime = 0;
  private readonly hemi: HemisphereLight;
  private readonly ambient: AmbientLight;
  private readonly sunTarget = new Object3D();
  private readonly sunOffset: Vector3;

  constructor(
    scene: Scene,
    preset: EnvironmentPreset = getEnvironmentPreset("summer", "day", "clear"),
    options: Partial<EnvironmentOptions> = {},
  ) {
    const settings: EnvironmentOptions = { ...DEFAULT_OPTIONS, ...options };
    this.preset = preset;
    this.scene = scene;
    this.viewDistance = settings.viewDistance;
    this.detail = settings.detail;
    this.sunOffset = new Vector3(...preset.sunOffset);
    // The constructor installs the recovered fog chunks and uniforms.
    this.fog = new AtmosphereFog({
      colorA: preset.fogColA,
      colorB: preset.fogColB,
      colorC: preset.fogColC,
      nearFactor: preset.fogNearFactor,
      farFactor: preset.fogFarFactor,
      hazeHeight: preset.hazeHeight,
      hazeIntensity: preset.hazeIntensity,
      viewDistance: settings.viewDistance,
      exp2: settings.exp2Fog,
      underwater: preset.waterUnderwater,
      waterBody: preset.waterBody,
    });
    assignSceneFog(scene, this.fog);
    scene.background = null;

    this.sky = new Mesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({ color: 0xffffff, fog: true, toneMapped: true }),
    );
    this.sky.name = "sky";
    this.sky.scale.set(1e6, 1e5, 1);
    this.sky.position.z = -(settings.viewDistance - 0.1);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;

    // `bK = clouds.hasClouds !== false`, shown while `detail > 0`. The
    // shader needs the map, so a missing texture keeps the layer hidden.
    this.cloudAltitude = settings.cloudAltitude;
    this.cloudUniforms = settings.cloudMap
      ? createCloudMaterial(settings.cloudMap, preset.clouds, settings.cloudAltitude)
      : null;
    this.clouds = new Mesh(
      new PlaneGeometry(1, 1, Math.round(settings.cloudSegments), Math.round(settings.cloudSegments)),
      this.cloudUniforms?.material ?? new MeshBasicMaterial(),
    );
    this.clouds.name = "clouds";
    this.clouds.scale.set(settings.cloudRange, settings.cloudRange, 1);
    this.clouds.frustumCulled = false;
    this.clouds.rotation.x = Math.PI / 2;
    this.clouds.renderOrder = -9;
    this.cloudsVisible = preset.clouds.hasClouds !== false && settings.detail > 0 && this.cloudUniforms !== null;
    this.clouds.visible = this.cloudsVisible;
    scene.add(this.clouds);

    this.hemi = new HemisphereLight(preset.sunColor, 0x000000, preset.ambientIntensity);
    scene.add(this.hemi);
    this.ambient = new AmbientLight(preset.ambientColor, preset.ambientIntensity);
    scene.add(this.ambient);

    this.sun = new DirectionalLight(preset.sunColor, preset.sunIntensity);
    this.sun.position.copy(this.sunOffset);
    // `sunLight.target = V_2` (the vehicle); with `sunOffset (0, 10, 0)` the
    // light direction is straight down.
    this.sun.target = this.sunTarget;
    scene.add(this.sunTarget);
    this.sun.castShadow = true;
    // Evidence: recovered uniforms `shadowMapSize 512`, `shadowBias 0`,
    // `shadowNormalBias 0`, `shadowRadius 5`. The orthographic shadow camera is
    // `vehicle.shadowMapSize = wheelBase * 1.5` (~4 m) with near 0.5 / far 50
    // (`SettingsManager.a31845d6.js:15704-15714`, `DevMidlineGenerator.7013ef99.js:6265-6266`); it
    // exists to shadow the car, not the landscape.
    const shadowExtent = 2.65 * 1.5;
    this.sun.shadow.mapSize.set(512, 512);
    this.sun.shadow.camera.near = 0.5;
    this.sun.shadow.camera.far = 50;
    this.sun.shadow.camera.left = -shadowExtent;
    this.sun.shadow.camera.right = shadowExtent;
    this.sun.shadow.camera.top = shadowExtent;
    this.sun.shadow.camera.bottom = -shadowExtent;
    this.sun.shadow.bias = 0;
    this.sun.shadow.normalBias = 0;
    this.sun.shadow.radius = 5;
    scene.add(this.sun);

    // The sea is drawn per terrain tile by the recovered sea material
    // (`SeaMaterial`), not by a scene-wide plane.

    // Recovered `this.stars = new T9(4e3, 2, y6)`, shown while the preset has a
    // `stars` block (`zt = !!i.stars`).
    this.stars = new Stars(4000, 2, preset.stars);
    this.stars.container.visible = preset.stars !== null;
    scene.add(this.stars.container);

    // Recovered `this.snow = new $8(hs, os)`, shown while the preset has a
    // `snow` block (`L4 = !!i.snow`).
    this.snow = settings.snowNoise ? new Snow(loadSnowSprite(), settings.snowNoise) : null;
    if (this.snow) {
      this.snow.container.visible = preset.snow !== null;
      if (preset.snow) this.snow.setConfig(preset.snow);
      scene.add(this.snow.container);
    }
  }

  /**
   * Recovered `updateSky()` / `onSceneSettingsChanged()`
   * (`SettingsManager.a31845d6.js:15504-15571`): a live style change re-lights
   * the scene, installs a new fog object, repositions the sky plane and
   * re-configures the stars, the snowfall and the cloud layer — without
   * rebuilding anything.
   */
  applyPreset(preset: EnvironmentPreset): void {
    this.preset = preset;
    this.sunOffset.fromArray(preset.sunOffset);
    this.sun.color.setHex(preset.sunColor);
    this.sun.intensity = preset.sunIntensity;
    // `hemiLight.groundColor.lerpColors(ambLight.color, sunLight.color, 0.25)`
    // followed by `setHex(0)`: the ground colour is always black.
    this.hemi.color.setHex(preset.sunColor);
    this.hemi.groundColor.setHex(0x000000);
    this.hemi.intensity = preset.ambientIntensity;
    this.ambient.color.setHex(preset.ambientColor);
    this.ambient.intensity = preset.ambientIntensity;
    this.sky.position.z = -(this.viewDistance - 0.1);
    this.sky.updateMatrixWorld();
    this.fog = new AtmosphereFog({
      colorA: preset.fogColA,
      colorB: preset.fogColB,
      colorC: preset.fogColC,
      nearFactor: preset.fogNearFactor,
      farFactor: preset.fogFarFactor,
      hazeHeight: preset.hazeHeight,
      hazeIntensity: preset.hazeIntensity,
      viewDistance: this.viewDistance,
      exp2: this.fog.isFogExp2,
      underwater: preset.waterUnderwater,
      waterBody: preset.waterBody,
    });
    assignSceneFog(this.scene, this.fog);

    // `stars.container.visible = zt; zt && stars.setConfig(y6)`.
    this.stars.container.visible = preset.stars !== null;
    if (preset.stars) this.stars.setConfig(preset.stars);
    // `snow.container.visible = L4; L4 && snow.setConfig(C6)`.
    if (this.snow) {
      this.snow.container.visible = preset.snow !== null;
      if (preset.snow) this.snow.setConfig(preset.snow);
    }
    // `clouds.visible = be && X.detail > 0`.
    this.cloudsVisible = preset.clouds.hasClouds !== false && this.detail > 0 && this.cloudUniforms !== null;
    this.clouds.visible = this.cloudsVisible;
    if (this.cloudUniforms) {
      const uniforms = this.cloudUniforms.uniforms;
      uniforms.highlight.value.setHex(preset.clouds.highlight);
      uniforms.lowlight.value.setHex(preset.clouds.lowlight);
      uniforms.shelfHeight0.value = preset.clouds.shelfHeight0;
      uniforms.shelfHeight1.value = preset.clouds.shelfHeight1;
      uniforms.skyScale0.value = preset.clouds.skyScale0;
      uniforms.skyScale1.value = preset.clouds.skyScale1;
      uniforms.mode.value = preset.clouds.mode;
    }
  }

  /**
   * Parent the sky plane to the camera, exactly like the recovered manager
   * (`camera.add(sky)`), which keeps the gradient fixed to the view direction.
   */
  attachCamera(camera: PerspectiveCamera): void {
    camera.add(this.sky);
    this.sky.updateMatrixWorld();
  }

  get waterLevel(): number {
    return WATER_LEVEL;
  }

  get exposure(): number {
    return this.preset.exposure;
  }

  dispose(): void {
    if (this.scene.fog === (this.fog as unknown as Scene["fog"])) this.scene.fog = null;
    this.sun.parent?.remove(this.sun);
    this.sunTarget.parent?.remove(this.sunTarget);
    this.hemi.parent?.remove(this.hemi);
    this.ambient.parent?.remove(this.ambient);
    this.sun.dispose();
    this.hemi.dispose();
    this.ambient.dispose();
    this.sky.parent?.remove(this.sky);
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.clouds.parent?.remove(this.clouds);
    this.clouds.geometry.dispose();
    this.clouds.material.dispose();
    this.stars.container.parent?.remove(this.stars.container);
    this.stars.dispose();
    if (this.snow) {
      this.snow.container.parent?.remove(this.snow.container);
      this.snow.dispose();
    }
  }

  /**
   * Keep the (vertical) sun and its shadow frustum centred on the car, and
   * move the cloud layer, the star dome and the snowfall with the camera.
   *
   * The fog follows the camera height (`SettingsManager.a31845d6.js:16032-16067`):
   * inside a height-haze layer its ramp closes in, and below the water line
   * (`updateFog`, `16097-16124`) the sky objects are hidden, the headlights go
   * to full power and the sun fades with depth.
   */
  update(focus: Vector3, dt = 0, camera?: Camera, vehicle?: EnvironmentVehicle): void {
    this.sunTarget.position.copy(focus);
    this.sunTarget.updateMatrixWorld();
    this.sun.position.copy(focus).add(this.sunOffset);
    if (!camera) return;
    camera.getWorldPosition(this.cameraWorld);
    this.appTime += dt;

    const wasUnderwater = this.fog.underwater;
    this.fog.update(this.cameraWorld.y);
    if (this.fog.underwater) {
      if (!wasUnderwater) {
        this.clouds.visible = false;
        this.stars.container.visible = false;
        if (this.snow) this.snow.container.visible = false;
      }
      vehicle?.setHeadlightIntensity(500);
      this.sun.intensity = this.preset.sunIntensity * (1 - this.fog.depthFactor);
    } else if (wasUnderwater) {
      this.clouds.visible = this.cloudsVisible;
      this.stars.container.visible = this.preset.stars !== null;
      if (this.snow) this.snow.container.visible = this.preset.snow !== null;
      vehicle?.setHeadlightIntensity(this.preset.headlightIntensity);
      this.sun.intensity = this.preset.sunIntensity;
    }

    this.stars.update(this.cameraWorld);
    if (this.snow && vehicle) this.snow.update(camera, this.appTime, vehicle);
    if (!this.clouds.visible || !this.cloudUniforms) return;
    this.clouds.position.copy(this.cameraWorld);
    this.clouds.position.y = this.cloudAltitude;
    this.cloudUniforms.uniforms.camPos.value.copy(this.cameraWorld);
    this.cloudUniforms.uniforms.time.value += dt * 2;
  }
}
