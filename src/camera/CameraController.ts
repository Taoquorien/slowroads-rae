import { Euler, Group, PerspectiveCamera, Vector3 } from "three";
import { cameraState, gameplaySettings, mouseSettings } from "../config/ControlSettings";
import { graphicsSettings } from "../config/GraphicsSettings";
import type { InputManager } from "../input/InputManager";
import type { VehicleInputManager } from "../input/VehicleInputManager";
import type { Vehicle } from "../vehicle/Vehicle";
import {
  CAMERA_MODE_NAMES,
  CINECAM_FOV,
  CINECAM_START_OFFSET,
  COUPE_CAMERA_MODES,
  DEFAULT_CAMERA_MODE,
} from "./CameraModes";
import type { CameraMode } from "./CameraModes";

/**
 * Camera controller — the recovered `Fd` (`nodes/3.da2ad8c8.js:264-875`).
 *
 * The scene graph is the original's: a `container` holds a `cameraWrapper` that
 * carries the orbit orientation (`orientation`, Euler "YXZ": x = downward
 * pitch, y = yaw, z = roll) and is pushed `-uDist` along its own +Z; the camera
 * is a child of the wrapper turned by PI about Y, so it looks along the
 * wrapper's +Z. In the cinecam the camera is re-parented onto the container and
 * flies on its own.
 *
 * The controller is driven by three things:
 * - the vehicle node (`H`): speed, heading, pitch, roll, motion direction and
 *   the reset event;
 * - the vehicle input manager (`pe`): `CameraMode` / `ToggleCinecam` listeners,
 *   the per-frame `signal` (camera keys, cinecam fly keys) and the DOM input
 *   manager (`Le`) for drag, wheel and pointer lock;
 * - the settings stores: "Graphics" (`verticalFov`, `fovEffectStrength`,
 *   `cameraSmoothing`, `motionDirBlend`, `steerDirBlend`), "Gameplay"
 *   (`cameraMode`, `hideUI`, `touchscreen`, `seatPosition`, `seatHeight`,
 *   `driverSide`) and "Camera" (`isCinecam`, `isInterior`).
 *
 * `motionDirBlend` and `steerDirBlend` are 0 by default, so the chase camera
 * follows the car's heading and never its motion direction; the blend terms
 * are ported as written. `cameraUseMotionDir` / `cameraUseSteerDir` are never
 * read by the original, and the Dev scene's `un` (`bs`, false) never disables
 * the field-of-view effect, so neither appears here.
 */

const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

/**
 * Cinecam smoothing (`Ti`, `Zi`, `ws`, `Cl`): module-level in the original and
 * only changed by the Tab key. The position follows the target with weight
 * `Zi` per frame, the height with the much smaller `ws`.
 */
let cineLerp = 0.95;
let cineLerpB = 1 - cineLerp;
let cineVertical = cineLerpB / 4;
let cineVerticalB = 1 - cineVertical;

const noop = (): void => {};

export interface CameraControllerOptions {
  /** The page's main element (`#main`): the pointer-lock target. */
  dom: HTMLElement;
  /** The game canvas; in the cinecam a click on the UI layer `#ui-fixed` locks the pointer. */
  canvas: HTMLElement;
  vehicle: Vehicle;
  /** `Le`. */
  input: InputManager;
  /** `pe`. */
  inputs: VehicleInputManager;
  /** `Tr.getXZ(x, z, Ee.vehicleNode)`. */
  terrainHeight: (x: number, z: number) => number;
  /** `Tr.getXZ(x, z)`. */
  rawTerrainHeight: (x: number, z: number) => number;
}

export class CameraController {
  readonly container = new Group();
  readonly cameraWrapper = new Group();
  readonly camera: PerspectiveCamera;
  /** `Ae.worldPos`: where the camera ended up at the end of the last update. */
  readonly worldPos = new Vector3();
  /** `Ae.fwd`: the negated wrapper forward axis. */
  readonly fwd = new Vector3();
  /**
   * `Mr(fov, far, aspect)`'s vector: the distance to the far plane along the
   * view axis. The original writes it on every field-of-view change and never
   * reads it.
   */
  /**
   * Recovered `an` (`new B3(0)`, `SettingsManager.a31845d6.js:399-402`): `setFov`
   * writes the far plane's reach at the frame's edge into it and nothing ever
   * reads it.
   */
  readonly farReach = { value: 0 };
  seatPosition = 0;
  seatHeight = 0;
  readonly orientation = new Euler(0, 0, 0, "YXZ");
  readonly vCenter = new Vector3();
  readonly camFwd = new Vector3();
  uLerpA = 0;
  uLerpB = 0;
  uDist = 0;
  uSmoothA = 0;
  uSmoothB = 0;
  uSmoothC = 0;
  uSmoothD = 0;
  w = 1;
  h = 1;
  driverSide = 1;
  mode: CameraMode = DEFAULT_CAMERA_MODE;
  minGroundPitch = 0;
  groundContact = false;
  vehicleYaw = 0;
  vehiclePitch = 0;
  readonly vehicleTargets = { x: 0, y: 0, z: 0 };
  userYaw = 0;
  userYawTarget = 0;
  userPitch = 0;
  userPitchTarget = 0;
  userSmooth = 0.8;
  userSmoothA = 1 - this.userSmooth;
  userZoom = 0;
  userZoomTarget = 0;
  groundPitch = 0;
  dragSense = 2.5;
  readonly tppDragSense = 2;
  readonly fppDragSense = 0.8;
  readonly yawSense = 3;
  readonly pitchSense = 2;
  isCinecam = false;
  readonly cinecam = {
    targetPos: new Vector3(),
    targetRot: new Vector3(),
    uiWasHidden: false,
    baseSpeed: 120,
    boostFactor: 2,
    speed: 20,
    verticalSpeed: 20,
    smoothMode: false,
    sense: 0.001,
    zoomSense: 4,
    targetZoom: 1,
    curZoom: 1,
    maxZoom: Math.sqrt(8),
    minZoom: Math.sqrt(0.75),
    dx: 0,
    dz: 0,
    useVehicleSpeed: false,
    useVehicleHeading: false,
  };
  profileGeneration = 0;
  tHeading = 0;
  tDif = 0;
  mHeading = 0;
  smoothSpeed = 0;
  isRotated = false;
  fovTarget = 0;
  fovLerped = 0;
  /** `fi.value >= 1`: the game has finished loading. */
  loaded = false;
  /** `hadMouseControl`: "use mouse" was on before the cinecam turned it off. */
  private hadMouseControl = false;

  private readonly resetBound = (): void => this.reset();
  private readonly refreshSettingsBound = (): void => this.refreshSettings();
  private readonly setFovBound = (fov: number): void => this.setFov(fov);
  private readonly setFovEffectStrengthBound = (strength: number): void => this.setFovEffectStrength(strength);
  private readonly onCameraModeChangedBound = (): void => this.onCameraModeChanged();
  private readonly onToggleUIBound = (): void => this.onToggleUI();
  private readonly onTouchscreenBound = (): void => this.setSize(this.w, this.h);
  private readonly onSeatPosChangedBound = (): void => this.onSeatPosChanged();
  private readonly onDriverSideBound = (): void => this.onDriverSide();
  private readonly onNextCameraModeBound = (): void => this.onNextCameraMode();
  private readonly onCinecamChangedBound = (): void => this.onCinecamChanged();
  private readonly lockChangeAlertBound = (): void => this.lockChangeAlert();
  private readonly onMouseMoveBound = (event: MouseEvent): void => this.onMouseMove(event);

  constructor(private readonly options: CameraControllerOptions) {
    this.camera = new PerspectiveCamera(graphicsSettings.get("verticalFov"), 1, 0.35, 1e4);
    this.cameraWrapper.add(this.camera);
    this.camera.zoom = 1;
    this.camera.updateProjectionMatrix();
    this.camera.rotation.y = Math.PI;
    this.container.add(this.cameraWrapper);
    this.container.rotation.order = "ZYX";
    this.camera.rotation.order = "ZYX";

    this.options.vehicle.addResetListener(this.resetBound);
    graphicsSettings.addListener("verticalFov", this.setFovBound);
    graphicsSettings.addListener("fovEffectStrength", this.setFovEffectStrengthBound);
    gameplaySettings.addListener("cameraMode", this.onCameraModeChangedBound);
    gameplaySettings.addListener("hideUI", this.onToggleUIBound);
    gameplaySettings.addListener("touchscreen", this.onTouchscreenBound);
    gameplaySettings.addListener("seatPosition", this.onSeatPosChangedBound);
    gameplaySettings.addListener("seatHeight", this.onSeatPosChangedBound);
    gameplaySettings.addListener("driverSide", this.onDriverSideBound);
    cameraState.set("isCinecam", false);
    this.options.inputs.addListener("CameraMode", this.onNextCameraModeBound);
    this.options.inputs.addListener("ToggleCinecam", this.onCinecamChangedBound);
  }

  /**
   * Recovered `init` (355-361). The original adds the audio listener to the
   * camera here; the reconstruction's `AudioManager.updateScene` syncs the
   * listener to this camera after every render instead.
   */
  init(): void {
    this.reset();
  }

  dispose(): void {
    this.options.vehicle.removeResetListener(this.resetBound);
    graphicsSettings.removeListener("verticalFov", this.setFovBound);
    graphicsSettings.removeListener("fovEffectStrength", this.setFovEffectStrengthBound);
    gameplaySettings.removeListener("cameraMode", this.onCameraModeChangedBound);
    gameplaySettings.removeListener("hideUI", this.onToggleUIBound);
    gameplaySettings.removeListener("touchscreen", this.onTouchscreenBound);
    gameplaySettings.removeListener("seatPosition", this.onSeatPosChangedBound);
    gameplaySettings.removeListener("seatHeight", this.onSeatPosChangedBound);
    gameplaySettings.removeListener("driverSide", this.onDriverSideBound);
    this.options.inputs.removeListener("CameraMode", this.onNextCameraModeBound);
    this.options.inputs.removeListener("ToggleCinecam", this.onCinecamChangedBound);
    document.removeEventListener("pointerlockchange", this.lockChangeAlertBound);
    document.removeEventListener("mousemove", this.onMouseMoveBound);
    this.options.dom.onclick = null;
  }

  /**
   * Recovered `refreshSettings` (364-378). The profile generation store never
   * changes in the reconstruction, so only the forced call (the game reaching
   * its loaded state, `fi == 1`) does anything — exactly as in the original.
   */
  refreshSettings(force = false): void {
    if (!force) return;
    this.profileGeneration++;
    this.setFov(graphicsSettings.get("verticalFov"));
    // The original passes `verticalFov` where the strength belongs; it is
    // never 0, so the call does nothing.
    this.setFovEffectStrength(graphicsSettings.get("verticalFov"));
    this.onCameraModeChanged();
    this.onToggleUI();
    this.setSize(this.w, this.h);
    this.onSeatPosChanged();
    this.onDriverSide();
    if (this.isCinecam) this.onCinecamChanged();
  }

  /** The game has finished loading (`fi.value == 1`). */
  setLoaded(): void {
    this.loaded = true;
    this.refreshSettings(true);
  }

  /** Recovered `reset` (379-407). */
  reset(): void {
    const vehicle = this.options.vehicle;
    let e = 0;
    if (!Number.isNaN(this.vehicleYaw + this.vehicleTargets.y)) e = this.vehicleTargets.y - this.vehicleYaw;
    e %= TAU;
    this.smoothSpeed = vehicle.speed;
    this.uLerpA = this.smoothLerp(vehicle.speed / this.mode.farSpeed);
    this.uLerpB = 1 - this.uLerpA;
    this.vehicleTargets.x =
      this.mode.pitch.near * this.uLerpA + this.mode.pitch.far * this.uLerpB - vehicle.pitchAngle;
    this.vehiclePitch = this.vehicleTargets.x;
    this.vehicleTargets.y = vehicle.originalHeading + HALF_PI;
    this.vehicleYaw = this.vehicleTargets.y;
    this.vehicleTargets.y -= e;
    this.vehicleTargets.z = 0;
    if (this.mode.rollFactor) this.vehicleTargets.z = vehicle.rollAngle * this.mode.rollFactor;
    this.orientation.x = this.vehiclePitch;
    this.orientation.y = this.vehicleYaw;
    this.orientation.z = this.vehicleTargets.z;
    this.updateVehicleVisibility();
    this.updateFov(true);
    this.updateNear();
    if (this.loaded) this.update(0.1);
    this.orientation.x -= this.groundPitch;
    this.groundPitch = 0;
    this.camera.updateProjectionMatrix();
  }

  /** Recovered `updateVehicleVisibility` (408-410). */
  updateVehicleVisibility(): void {
    this.options.vehicle.group.visible = !this.mode.hideVehicle || cameraState.get("isCinecam");
  }

  /** Recovered `handleInput` (411-490). */
  private handleInput(e: number): void {
    const signal = this.options.inputs.signal;
    const dom = this.options.input;
    if (signal.CameraLeft > 0 || signal.CameraRight > 0) {
      const delta = (signal.CameraLeft - signal.CameraRight) * this.yawSense * e;
      if (this.mode.isInterior) this.userYawTarget += delta * 0.5;
      else this.userYawTarget += delta;
    }
    if (signal.CameraUp > 0 || signal.CameraDown > 0) {
      const delta = (signal.CameraDown - signal.CameraUp) * this.pitchSense * e;
      if (this.mode.isInterior) this.userPitchTarget += delta * 0.3;
      else this.userPitchTarget += delta;
      this.userPitchTarget = Math.min(
        Math.max(this.mode.minPitch + this.minGroundPitch, this.userPitchTarget),
        this.mode.maxPitch,
      );
    }
    if (dom.drag.x != 0 && (this.userYawTarget !== 0 || Math.abs(dom.drag.x) > 0.003)) {
      if (!this.mode.static) document.body.style.cursor = "grabbing";
      if (this.mode.isInterior) this.userYawTarget += dom.drag.x * this.yawSense * this.dragSense;
      else this.userYawTarget -= dom.drag.x * this.yawSense * this.dragSense;
    }
    if (this.userYawTarget < -Math.PI) {
      this.userYawTarget += TAU;
      this.userYaw += TAU;
    } else if (this.userYawTarget > Math.PI) {
      this.userYawTarget -= TAU;
      this.userYaw -= TAU;
    }
    if (dom.drag.y != 0 && (this.userPitchTarget !== 0 || Math.abs(dom.drag.y) > 0.005)) {
      if (!this.mode.static) document.body.style.cursor = "grabbing";
      if (this.mode.isInterior) this.userPitchTarget -= dom.drag.y * this.pitchSense * this.dragSense;
      else this.userPitchTarget += dom.drag.y * this.pitchSense * this.dragSense;
      this.userPitchTarget = Math.min(
        Math.max(this.mode.minPitch + this.minGroundPitch, this.userPitchTarget),
        this.mode.maxPitch,
      );
    }
    if (dom.mouseEnabled && dom.scroll !== 0 && dom.scrollLock == "cam") {
      this.userZoomTarget +=
        dom.scrollDelta *
        Math.max(
          0.1,
          Math.sqrt(
            (this.userZoomTarget - this.mode.range.min) / (this.mode.range.max - this.mode.range.min),
          ) * 3,
        );
      this.userZoomTarget = Math.min(
        Math.max(this.mode.range.min, this.userZoomTarget),
        this.mode.range.max,
      );
    }
    if (this.mode.yawLimit >= 0) {
      this.userYawTarget = Math.min(Math.max(-this.mode.yawLimit, this.userYawTarget), this.mode.yawLimit);
    }
    this.userYaw = this.userYaw * this.userSmooth + this.userYawTarget * this.userSmoothA;
    this.userPitch = this.userPitch * this.userSmooth + this.userPitchTarget * this.userSmoothA;
    this.userZoom = this.userZoom * this.userSmooth + this.userZoomTarget * this.userSmoothA;
  }

  /** Recovered `update` (491-590). */
  update(e: number): void {
    if (!this.loaded) return;
    if (cameraState.get("isCinecam")) {
      this.updateCinecam(e);
      return;
    }
    if (!mouseSettings.get("useMouse")) this.handleInput(e);
    if (this.mode.isInterior) {
      this.updateFirstPerson();
      return;
    }
    const vehicle = this.options.vehicle;
    this.smoothSpeed = this.smoothSpeed * 0.9 + vehicle.speed * 0.1;
    this.uLerpA = this.smoothLerp(this.smoothSpeed / this.mode.farSpeed);
    this.uLerpB = 1 - this.uLerpA;
    this.uSmoothA = Math.min(e / (graphicsSettings.get("cameraSmoothing") * this.mode.smoothFactor), 1);
    this.uSmoothC = this.uSmoothA / 2;
    this.uSmoothB = 1 - this.uSmoothA;
    this.uSmoothD = 1 - this.uSmoothC;
    this.vCenter
      .set(this.mode.posOffset[0], this.mode.posOffset[1], this.mode.posOffset[2] * this.driverSide)
      .applyQuaternion(vehicle.quaternion)
      .add(vehicle.position);
    this.vCenter.y += this.mode.yOffset.near * this.uLerpA + this.mode.yOffset.far * this.uLerpB;
    this.cameraWrapper.position.copy(this.vCenter);

    this.tHeading = vehicle.originalHeading + HALF_PI;
    if (this.tHeading > Math.PI) this.tHeading -= TAU;
    this.mHeading = Math.atan2(vehicle.motionDir.z, -vehicle.motionDir.x) - HALF_PI;
    if (this.mHeading < -Math.PI) this.mHeading += TAU;
    let t = this.mHeading - this.tHeading;
    if (t < -Math.PI) t += TAU;
    else if (t > Math.PI) t -= TAU;
    const motionDirBlend = graphicsSettings.get("motionDirBlend");
    const steerDirBlend = graphicsSettings.get("steerDirBlend");
    if (vehicle.speed < 2) {
      if (vehicle.speed > 1) {
        const i = (vehicle.speed - 1) * motionDirBlend;
        this.tHeading = this.mHeading * i + (1 - i) * this.tHeading;
        this.tHeading -= t * steerDirBlend * (vehicle.speed - 1);
      }
    } else {
      this.tHeading -= t * steerDirBlend;
      this.tHeading = this.tHeading * (1 - motionDirBlend) + motionDirBlend * this.mHeading;
    }

    this.tDif = this.tHeading - this.vehicleTargets.y;
    if (this.tDif < -Math.PI) {
      this.vehicleTargets.y -= TAU;
      this.vehicleYaw -= TAU;
    } else if (this.tDif > Math.PI) {
      this.vehicleTargets.y += TAU;
      this.vehicleYaw += TAU;
    }
    this.vehicleTargets.y = this.tHeading;
    this.vehicleYaw = this.vehicleTargets.y * this.uSmoothA + this.vehicleYaw * this.uSmoothB;
    this.vehicleTargets.x =
      this.mode.pitch.near * this.uLerpA + this.mode.pitch.far * this.uLerpB - vehicle.pitchAngle;
    this.vehiclePitch = this.vehicleTargets.x * this.uSmoothC + this.vehiclePitch * this.uSmoothD;
    this.vehicleTargets.z = vehicle.rollAngle * this.mode.rollFactor;
    this.orientation.z = this.vehicleTargets.z * this.uSmoothA + this.orientation.z * this.uSmoothB;
    this.orientation.x = this.vehiclePitch + this.userPitch;
    this.orientation.y = this.vehicleYaw + this.userYaw;
    this.uDist =
      this.mode.range.near * this.uLerpA + this.mode.range.far * this.uLerpB + this.userZoom;

    if (this.mode.hasCollisions) {
      // The ground under the camera's previous position, relative to the
      // centre the camera orbits: `Tr.getXZ(Ae.worldPos.x, Ae.worldPos.z, Ee.vehicleNode)`.
      const l =
        this.options.terrainHeight(this.worldPos.x, this.worldPos.z) - this.vCenter.y + 1 + this.uDist / 10;
      this.minGroundPitch = Math.atan(l / this.uDist);
      this.groundContact = false;
      if (this.orientation.x < this.minGroundPitch) {
        this.groundContact = true;
        this.groundPitch = this.groundPitch * 0.9 + 0.1 * (this.minGroundPitch - this.orientation.x);
      } else {
        this.groundPitch *= 0.9;
      }
      this.orientation.x += this.groundPitch;
    }
    this.updateWrapperState();
    this.cameraWrapper.position.add(this.camFwd.multiplyScalar(-this.uDist));
    this.cameraWrapper.getWorldDirection(this.camFwd);
    if (!this.isCinecam && graphicsSettings.get("fovEffectStrength") > 0) this.updateFov();
    this.updateCamState();
  }

  /** Recovered `updateCinecam` (591-693). */
  private updateCinecam(e: number): void {
    const cam = this.cinecam;
    const signal = this.options.inputs.signal;
    const key = this.options.input.key;
    const vehicle = this.options.vehicle;
    const camera = this.camera;
    cam.dx = Math.cos(-camera.rotation.y - Math.PI / 2);
    cam.dz = Math.sin(-camera.rotation.y - Math.PI / 2);
    if (cam.useVehicleHeading) {
      cam.dx = Math.cos(-vehicle.originalHeading);
      cam.dz = Math.sin(-vehicle.originalHeading);
    }
    const ground = this.options.rawTerrainHeight(this.worldPos.x, this.worldPos.z);
    let l = (this.worldPos.y - ground) / 100;
    if (l < 0.01) l = 0.01;
    if (l > 1) l = 1;
    if (key.Digit1) {
      cam.baseSpeed /= 2;
      key.Digit1 = false;
      cam.useVehicleSpeed = false;
    } else if (key.Digit3) {
      cam.baseSpeed *= 2;
      key.Digit3 = false;
      cam.useVehicleSpeed = false;
    } else if (key.CapsLock) {
      key.CapsLock = false;
      cam.useVehicleSpeed = !cam.useVehicleSpeed;
    } else if (key.Tab) {
      key.Tab = false;
      cam.smoothMode = !cam.smoothMode;
      cineLerp = cam.smoothMode ? 0.95 : 0.8;
      cineLerpB = 1 - cineLerp;
      cineVertical = cineLerpB / 2;
      cineVerticalB = 1 - cineVertical;
    }
    if (cam.useVehicleSpeed) {
      cam.baseSpeed = vehicle.speed;
      cam.speed = cam.baseSpeed;
    } else {
      cam.speed = Math.max(0.1, l) * cam.baseSpeed;
    }
    cam.verticalSpeed = cam.smoothMode ? cam.speed / 2 : cam.speed;
    if (signal.Boost) cam.speed *= cam.boostFactor;

    let a = 0;
    let r = 0;
    if (signal.Forward) {
      a = cam.dx;
      r = cam.dz;
    }
    if (signal.Backward) {
      a -= cam.dx;
      r -= cam.dz;
    }
    if (signal.Left) {
      if (cam.useVehicleHeading) {
        a += cam.dz * 0.4;
        r -= cam.dx * 0.4;
      } else {
        a += cam.dz;
        r -= cam.dx;
      }
    }
    if (signal.Right) {
      if (cam.useVehicleHeading) {
        a -= cam.dz * 0.4;
        r += cam.dx * 0.4;
      } else {
        a -= cam.dz;
        r += cam.dx;
      }
    }
    const o = Math.sqrt(a * a + r * r);
    if (o > 0) {
      a = a / o;
      r = r / o;
      cam.targetPos.x += a * e * cam.speed;
      cam.targetPos.z += r * e * cam.speed;
    }
    if (signal.CinecamUp) cam.targetPos.y += e * cam.verticalSpeed;
    if (signal.CinecamDown) cam.targetPos.y -= e * cam.verticalSpeed;
    camera.rotation.x = camera.rotation.x * cineLerp + cam.targetRot.x * cineLerpB;
    camera.rotation.y = camera.rotation.y * cineLerp + cam.targetRot.y * cineLerpB;
    // `pe.signal.CameraZoom` does not exist, so this block runs every frame.
    cam.targetZoom -= cam.zoomSense * e * signal.CinecamZoom;
    cam.targetZoom = Math.max(Math.min(cam.maxZoom, cam.targetZoom), cam.minZoom);
    cam.curZoom = cam.curZoom * 0.95 + cam.targetZoom * 0.05;
    if (cam.curZoom != camera.zoom) {
      camera.zoom = cam.curZoom * cam.curZoom;
      camera.near = 0.1 + (camera.zoom - 0.75);
      camera.updateProjectionMatrix();
    }
    camera.position.x = camera.position.x * cineLerp + cam.targetPos.x * cineLerpB;
    if (cam.useVehicleHeading) {
      camera.position.y = camera.position.y * cineVerticalB + (vehicle.position.y + cam.targetPos.y) * cineVertical;
    } else {
      camera.position.y = camera.position.y * cineVerticalB + cam.targetPos.y * cineVertical;
    }
    camera.position.z = camera.position.z * cineLerp + cam.targetPos.z * cineLerpB;
    this.updateWrapperState();
    this.updateCamState();
  }

  /** Recovered `updateFirstPerson` (694-724). */
  private updateFirstPerson(): void {
    const vehicle = this.options.vehicle;
    this.vCenter
      .set(
        this.mode.posOffset[0] + this.seatPosition,
        this.mode.posOffset[1] + this.seatHeight,
        this.mode.posOffset[2] * this.driverSide - vehicle.rollAngle * this.mode.rollFactor * 0.5,
      )
      .applyQuaternion(vehicle.quaternion)
      .add(vehicle.position);
    this.cameraWrapper.position.copy(this.vCenter);
    this.tHeading = vehicle.originalHeading + HALF_PI;
    this.tDif = this.tHeading - this.vehicleTargets.y;
    if (this.tDif < -Math.PI) {
      this.vehicleTargets.y -= TAU;
      this.vehicleYaw -= TAU;
    } else if (this.tDif > Math.PI) {
      this.vehicleTargets.y += TAU;
      this.vehicleYaw += TAU;
    }
    this.vehicleTargets.y = this.tHeading;
    this.vehicleTargets.x = -vehicle.pitchAngle + this.mode.pitch.near;
    this.vehicleYaw = this.vehicleTargets.y * 0.2 + this.vehicleYaw * 0.8;
    this.vehiclePitch = this.vehicleTargets.x * 0.1 + this.vehiclePitch * 0.9;
    this.orientation.x = this.vehiclePitch + this.userPitch;
    this.orientation.y = this.vehicleYaw + this.userYaw;
    this.orientation.z = this.orientation.z * 0.9 + vehicle.rollAngle * this.mode.rollFactor * 0.1;
    this.updateWrapperState();
    this.updateCamState();
  }

  /** Recovered `updateWrapperState` (725-728). */
  private updateWrapperState(): void {
    this.cameraWrapper.setRotationFromEuler(this.orientation);
    this.cameraWrapper.getWorldDirection(this.camFwd);
  }

  /** Recovered `updateCamState` (729-735). */
  private updateCamState(): void {
    this.fwd.copy(this.camFwd).normalize().negate();
    this.camera.updateMatrixWorld();
    this.worldPos.setFromMatrixPosition(this.camera.matrixWorld);
  }

  /** Recovered `setSize` (736-747). */
  setSize(e: number, t: number): void {
    this.w = e;
    this.h = t;
    if (e < t && gameplaySettings.get("touchscreen")) {
      this.camera.rotation.z = -Math.PI / 2;
      this.isRotated = true;
    } else {
      this.isRotated = false;
      this.camera.rotation.z = 0;
    }
    this.camera.aspect = e / t;
    this.camera.updateProjectionMatrix();
  }

  /** `Y.far = Math.max(viewDistance, cloud plane scale)`. */
  setFarPlane(far: number): void {
    this.camera.far = far;
    this.camera.updateProjectionMatrix();
  }

  /** Recovered `setFovEffectStrength` (748-750). */
  setFovEffectStrength(strength: number): void {
    if (strength == 0) this.setFov(graphicsSettings.get("verticalFov"));
  }

  /** Recovered `updateFov` (751-765). */
  updateFov(immediate = false): void {
    if (graphicsSettings.get("fovEffectStrength") == 0) {
      this.fovLerped = 0;
    } else {
      const vehicle = this.options.vehicle;
      this.fovTarget =
        (1 - this.smoothLerp(vehicle.speedLerp)) * vehicle.physics.tuning.topSpeed * this.mode.fovFactor;
      this.fovLerped = immediate ? this.fovTarget : this.fovLerped * 0.95 + this.fovTarget * 0.05;
    }
    this.setFov(graphicsSettings.get("verticalFov") + this.fovLerped * graphicsSettings.get("fovEffectStrength"));
  }

  /** Recovered `setFov` (766-780). */
  setFov(fov: number): void {
    let e = fov;
    if (this.camera.aspect < 1) {
      // Portrait: keep the horizontal field of view the vertical one gives in
      // landscape.
      e *= D2R;
      e = 2 * Math.atan(Math.tan(e / 2) / this.camera.aspect);
      e *= R2D;
      this.farReach.value = this.camera.far / Math.cos(((e * D2R) / 2) * (1 / this.camera.aspect));
    } else {
      this.farReach.value = this.camera.far / Math.cos(((e * D2R) / 2) * this.camera.aspect);
    }
    this.camera.fov = e;
    this.updateNear();
    this.camera.updateProjectionMatrix();
  }

  /** Recovered `updateNear` (781-787). */
  updateNear(): void {
    this.camera.near = this.mode.isInterior
      ? this.mode.nearPlane + (100 - this.camera.fov) / 1e3
      : this.mode.nearPlane + (100 - this.camera.fov) / 200;
  }

  /** Recovered `onToggleUI` (788-792). */
  onToggleUI(): void {
    if (this.isCinecam && !gameplaySettings.get("hideUI")) this.exitPointerLock();
    if (gameplaySettings.get("hideUI") && this.isCinecam) this.requestPointerLock();
  }

  /** Recovered `onCinecamChanged` (793-849). */
  onCinecamChanged(): void {
    const camera = this.camera;
    const vehicle = this.options.vehicle;
    this.isCinecam = !this.isCinecam;
    cameraState.set("isCinecam", this.isCinecam);
    if (this.isCinecam) {
      this.hadMouseControl = mouseSettings.get("useMouse");
      mouseSettings.set("useMouse", false);
    } else if (this.hadMouseControl) {
      mouseSettings.set("useMouse", true);
    }
    if (this.isCinecam) {
      this.setFov(CINECAM_FOV);
      this.cameraWrapper.remove(camera);
      this.container.add(camera);
      this.cinecam.uiWasHidden = gameplaySettings.get("hideUI");
      gameplaySettings.set("hideUI", true);
      this.cinecam.curZoom = 1;
      this.cinecam.targetZoom = 1;
      this.cinecam.targetPos.copy(CINECAM_START_OFFSET).applyQuaternion(vehicle.quaternion).add(vehicle.position);
      this.cinecam.targetRot.x = -0.25;
      this.cinecam.targetRot.y = vehicle.originalHeading - 1.57;
      this.cinecam.useVehicleSpeed = false;
      this.cinecam.useVehicleHeading = false;
      camera.position.copy(this.cinecam.targetPos);
      camera.rotation.x = this.cinecam.targetRot.x;
      camera.rotation.y = this.cinecam.targetRot.y;
      // The original's click target is `#ui-fixed`, the layer over the canvas
      // (`e.target.id == "ui-fixed"`, nodes/3.da2ad8c8.js:795). With the HUD
      // hidden in the cinecam, the UI layer itself is the event target.
      this.options.dom.onclick = (event: MouseEvent) => {
        const target = event.target;
        if (target === this.options.canvas || target === this.options.dom || (target as HTMLElement).id === "ui-fixed") {
          this.requestPointerLock();
        }
      };
      document.addEventListener("pointerlockchange", this.lockChangeAlertBound, false);
    } else {
      this.setFov(graphicsSettings.get("verticalFov"));
      if (!this.cinecam.uiWasHidden) gameplaySettings.set("hideUI", false);
      this.exitPointerLock();
      this.options.dom.onclick = noop;
      document.removeEventListener("pointerlockchange", this.lockChangeAlertBound);
      document.removeEventListener("mousemove", this.onMouseMoveBound);
      this.container.remove(camera);
      this.cameraWrapper.add(camera);
      camera.zoom = 1;
      camera.updateProjectionMatrix();
      camera.position.set(0, 0, 0);
      camera.rotation.set(0, Math.PI, 0);
      this.reset();
    }
    this.updateVehicleVisibility();
  }

  /** Recovered `lockChangeAlert` (850-857). */
  private lockChangeAlert(): void {
    const dom = this.options.dom;
    const locked =
      document.pointerLockElement === dom ||
      (document as unknown as { mozPointerLockElement?: Element | null }).mozPointerLockElement === dom;
    if (locked) document.addEventListener("mousemove", this.onMouseMoveBound, false);
    else document.removeEventListener("mousemove", this.onMouseMoveBound, false);
  }

  /** Recovered `onMouseMove` (858-863). */
  private onMouseMove(event: MouseEvent): void {
    this.cinecam.targetRot.y -= (event.movementX * this.cinecam.sense) / this.cinecam.curZoom;
    this.cinecam.targetRot.x -= (event.movementY * this.cinecam.sense * this.camera.aspect) / this.cinecam.curZoom;
  }

  /** Recovered `onCameraModeChanged` (864-885). */
  onCameraModeChanged(): void {
    const name = CAMERA_MODE_NAMES[gameplaySettings.get("cameraMode")];
    const selected = name ? COUPE_CAMERA_MODES[name] : undefined;
    this.mode = selected ? { ...selected } : { ...DEFAULT_CAMERA_MODE };
    if (this.mode.isInterior) {
      cameraState.set("isInterior", true);
      this.dragSense = this.fppDragSense;
    } else {
      cameraState.set("isInterior", false);
      this.dragSense = this.tppDragSense;
    }
    if (this.mode.firstPerson) this.dragSense = this.fppDragSense;
    if (this.mode.invertDrag) this.dragSense *= -1;
    if (this.mode.range.max) this.options.input.lockScroll("cam");
    else this.options.input.unlockScroll("cam");
    this.updateFov();
    this.updateNear();
    this.camera.updateProjectionMatrix();
    this.reset();
  }

  /** Recovered `onVehicleChanged` (886-888). */
  onVehicleChanged(): void {
    this.onCameraModeChanged();
  }

  /** Recovered `onSeatPosChanged` (889-893). */
  onSeatPosChanged(): void {
    this.seatHeight = (gameplaySettings.get("seatHeight") - 0.5) * 0.1;
    this.seatPosition = (gameplaySettings.get("seatPosition") - 0.5) * 0.2;
  }

  /** Recovered `onDriverSide` (894-896): Right = 1, Left = -1, Auto = 3. */
  onDriverSide(): void {
    this.driverSide = gameplaySettings.get("driverSide") * 2 - 1;
  }

  /** Recovered `onNextCameraMode` (897-913): the first press recentres the camera. */
  onNextCameraMode(): void {
    if (cameraState.get("isCinecam")) return;
    if (this.userPitchTarget !== 0 || this.userYawTarget !== 0 || this.userZoomTarget !== 0) {
      this.userPitchTarget = 0;
      this.userYawTarget = 0;
      this.userZoomTarget = 0;
      return;
    }
    gameplaySettings.set("cameraMode", (gameplaySettings.get("cameraMode") + 1) % CAMERA_MODE_NAMES.length);
  }

  /** Recovered `smoothLerp` (914-916). */
  smoothLerp(e: number): number {
    const t = Math.min(1, e);
    return -1 * (3 - t * 2) * t * t + 1;
  }

  private requestPointerLock(): void {
    const dom = this.options.dom as HTMLElement & { mozRequestPointerLock?: () => Promise<void> | void };
    try {
      // A lock requested outside a user gesture is refused; the original lets
      // the rejection surface, this swallows it.
      const result = dom.requestPointerLock?.() ?? dom.mozRequestPointerLock?.();
      if (result && typeof (result as Promise<void>).catch === "function") {
        (result as Promise<void>).catch(noop);
      }
    } catch {
      // Pointer lock is unavailable.
    }
  }

  private exitPointerLock(): void {
    const doc = document as Document & { mozExitPointerLock?: () => void };
    if (typeof doc.exitPointerLock === "function") doc.exitPointerLock();
    else doc.mozExitPointerLock?.();
  }
}
