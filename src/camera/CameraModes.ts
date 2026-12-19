import { Vector3 } from "three";

/**
 * Camera modes recovered from the original.
 *
 * Evidence:
 * - `J` (`DevMidlineGenerator.7013ef99.js:129-232`): the five modes every
 *   vehicle starts from.
 * - `yt.cameras` (9263-9271): the Coupe's overrides — every mode gets its own
 *   `posOffset` (measured from the rear axle, x forward, y up, z to the right).
 * - `Hr` and `Hd` (`nodes/3.da2ad8c8.js:243-260`): the controller's fallback
 *   mode (never reached, all five names resolve) and the cinecam's start offset.
 *
 * `posOffset` is turned into a `Vector3` when the mode is selected
 * (`onCameraModeChanged`); it is an array on the vehicle's tables and a
 * `Vector3` on the fallback.
 */

export interface CameraMode {
  pitch: { near: number; far: number };
  yOffset: { near: number; far: number };
  posOffset: [number, number, number];
  range: { min: number; near: number; far: number; max: number };
  farSpeed: number;
  smoothFactor: number;
  rollFactor: number;
  nearPlane: number;
  /** -1: free yaw. */
  yawLimit: number;
  minPitch: number;
  maxPitch: number;
  fovFactor: number;
  hasCollisions?: boolean;
  isInterior?: boolean;
  hideVehicle?: boolean;
  /** The camera cannot be orbited or zoomed. */
  static?: boolean;
  invertDrag?: boolean;
  firstPerson?: boolean;
}

/** Recovered `J`. */
export const BASE_CAMERA_MODES = {
  Chase: {
    pitch: { near: 0.25, far: 0.15 },
    yOffset: { near: 1, far: 1.3 },
    posOffset: [1.4, 0, 0],
    range: { min: -1, near: 4, far: 4.75, max: 45 },
    farSpeed: 45,
    smoothFactor: 1.5,
    rollFactor: 0,
    nearPlane: 0.3,
    yawLimit: -1,
    minPitch: -0.25,
    maxPitch: 1.3,
    fovFactor: 0.4,
    hasCollisions: true,
  },
  ChaseFar: {
    pitch: { near: 0.2, far: 0.1 },
    yOffset: { near: 1.2, far: 2.4 },
    posOffset: [0, 0, 0],
    range: { min: -3, near: 6, far: 9, max: 41 },
    farSpeed: 45,
    smoothFactor: 1.25,
    rollFactor: 0,
    nearPlane: 0.5,
    yawLimit: -1,
    minPitch: -0.2,
    maxPitch: 1.37,
    fovFactor: 0.3,
    hasCollisions: true,
  },
  FirstPerson: {
    pitch: { near: 0, far: 0 },
    yOffset: { near: 0.7, far: 0.7 },
    posOffset: [0, 1, 0],
    range: { min: 0, near: 0.75, far: 0.75, max: 0 },
    farSpeed: 45,
    smoothFactor: 0,
    isInterior: true,
    nearPlane: 0.05,
    rollFactor: 0.5,
    yawLimit: 1,
    minPitch: -0.6,
    maxPitch: 0.6,
    fovFactor: 0,
  },
  Bonnet: {
    pitch: { near: -0, far: -0 },
    yOffset: { near: 0.7, far: 0.7 },
    posOffset: [0.75, 0.75, 0],
    range: { min: 0, near: 0.75, far: 0.75, max: 0 },
    farSpeed: 45,
    smoothFactor: 0.3,
    rollFactor: 1,
    nearPlane: 0.1,
    yawLimit: 0,
    minPitch: 0,
    maxPitch: 0,
    fovFactor: 0.2,
    static: true,
  },
  Bumper: {
    pitch: { near: -0, far: -0 },
    yOffset: { near: 0.7, far: 0.7 },
    posOffset: [1, 0.5, 0],
    range: { min: 0, near: 0, far: 0, max: 0 },
    farSpeed: 45,
    smoothFactor: 0.3,
    hideVehicle: true,
    rollFactor: 1,
    nearPlane: 0.25,
    yawLimit: 0,
    minPitch: 0,
    maxPitch: 0,
    fovFactor: 0.2,
    static: true,
  },
} satisfies Record<string, CameraMode>;

/** Recovered `yt.cameras`: the Coupe's table. */
export const COUPE_CAMERA_MODES: Record<string, CameraMode> = {
  ...BASE_CAMERA_MODES,
  Chase: { ...BASE_CAMERA_MODES.Chase, posOffset: [1.4, 0, 0] },
  ChaseFar: { ...BASE_CAMERA_MODES.ChaseFar, posOffset: [1.4, 0, 0] },
  FirstPerson: { ...BASE_CAMERA_MODES.FirstPerson, posOffset: [1.36, 1.07, 0.32] },
  Bonnet: { ...BASE_CAMERA_MODES.Bonnet, posOffset: [3.2, 0.45, 0] },
  Bumper: { ...BASE_CAMERA_MODES.Bumper, posOffset: [3.4, 0.2, 0] },
};

/** Recovered `Vr` (`nodes/3.da2ad8c8.js:242`): the C key's cycle order. */
export const CAMERA_MODE_NAMES = ["Chase", "ChaseFar", "FirstPerson", "Bonnet", "Bumper"] as const;

/** Recovered `Hr` (`nodes/3.da2ad8c8.js:243-260`). */
export const DEFAULT_CAMERA_MODE: CameraMode = {
  pitch: { near: 0.25, far: 0.15 },
  yOffset: { near: 1, far: 2 },
  posOffset: [0, 0, 0],
  range: { min: 2, near: 7, far: 10, max: 50 },
  hasCollisions: false,
  farSpeed: 45,
  smoothFactor: 1.25,
  nearPlane: 0.35,
  yawLimit: 0,
  minPitch: 0,
  maxPitch: 1.57,
  invertDrag: false,
  firstPerson: false,
  rollFactor: 0,
  fovFactor: 0,
};

/** Recovered `Hd`: where the cinecam starts, in the car's frame. */
export const CINECAM_START_OFFSET = new Vector3(-4, 3, 0);

/** Recovered `zd`: the cinecam's vertical field of view. */
export const CINECAM_FOV = 68;
