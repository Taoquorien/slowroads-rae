import { url } from "../assets/Assets";

/**
 * The original's sound tables and mix constants.
 *
 * Evidence:
 * - car sound table `zs` (`DevMidlineGenerator.7013ef99.js:3910-4025`) and
 *   constants `Ct = 2, Yo = 0.65, md = 0.15, vd = 0.7, wd = 0.2, xd = 0.3,
 *   Sd = 0.3` (4026-4030);
 * - bike sound table `ac` (`9272-9293`) and constants `oc = 0.8, dr = 1.2,
 *   rc = 0.15, nc = 0.7, lc = 0.5, hc = 0.8, dc = 0.3` (9294-9301);
 * - surface order `Ht` / `hs` (`3910`): the ground-state index `s` selects
 *   `tarmac`, `gravel` or `ice`;
 * - the autodrive chimes (`conifers.26f84295.js:24889-24891`).
 *
 * The reconstruction's loader keys its audio nodes by `src + "_" + key`; the
 * vehicle controllers keep the original's `vc.name` keys (`Coupe`, `Coach`,
 * `DriftCoupe`, `bike`) so the URLs, queueing and cache shape match.
 */

export type SurfaceSoundName = "tarmac" | "gravel" | "ice";

/** Recovered `hs` (3910). */
export const SURFACE_SOUND_NAMES: readonly SurfaceSoundName[] = ["tarmac", "gravel", "ice"];

export interface SurfaceSoundPair {
  readonly ext: string;
  readonly int: string;
}

export interface VehicleSoundSet {
  readonly engine: string;
  readonly boost: string;
  readonly brake: string;
  readonly roll: Record<SurfaceSoundName, SurfaceSoundPair>;
  readonly skid: Record<SurfaceSoundName, SurfaceSoundPair>;
  readonly hit: readonly SurfaceSoundPair[];
  readonly scrape: SurfaceSoundPair;
  readonly suspension: string;
}

// Recovered asset URL constants (`3911-4009`).
const motor02 = url("audio/motor_02.796b0d49.mp3");
const motor01 = url("audio/motor_01.5c7ff2f7.mp3");
const brake = url("audio/brake.fe62943d.mp3");
const suspension = url("audio/suspension.1c4c4b73.mp3");
const rollTarmac = { ext: url("audio/roll_tarmac_01.946ae363.mp3"), int: url("audio/roll_tarmac_int.e8cc8d26.mp3") };
const rollGravel = { ext: url("audio/roll_gravel.81af40f4.mp3"), int: url("audio/roll_gravel_int.c7b362d0.mp3") };
const rollIce = { ext: url("audio/roll_ice.e358f630.mp3"), int: url("audio/roll_ice_int.66845f3c.mp3") };
const skidTarmac = { ext: url("audio/skid_tarmac.2e809198.mp3"), int: url("audio/skid_tarmac_int.98007200.mp3") };
const skidWet = { ext: url("audio/skid_wet.b41804bd.mp3"), int: url("audio/skid_wet_int.2f3a8990.mp3") };
const hits: readonly SurfaceSoundPair[] = [
  { ext: url("audio/hit_01.9e9c259f.mp3"), int: url("audio/hit_01_int.c2f91a7b.mp3") },
  { ext: url("audio/hit_02.69c75a35.mp3"), int: url("audio/hit_02_int.44f13e76.mp3") },
  { ext: url("audio/hit_03.28674fc6.mp3"), int: url("audio/hit_03_int.00b2a132.mp3") },
];
const scrape = { ext: url("audio/scrape_metal.417cfe49.mp3"), int: url("audio/scrape_metal_int.76a3645c.mp3") };

/**
 * Recovered `zs`. `skid.gravel` really does reuse the gravel roll samples
 * (`Ei` / `Ni`), and the car's `roll.ice` uses the dedicated ice rolls.
 */
export const CAR_SOUND_SET: VehicleSoundSet = {
  engine: motor02,
  boost: motor02,
  brake,
  roll: { tarmac: rollTarmac, gravel: rollGravel, ice: rollIce },
  skid: { tarmac: skidTarmac, gravel: rollGravel, ice: skidWet },
  hit: hits,
  scrape,
  suspension,
};

/**
 * Recovered `ac`: the bike uses `motor_01` for both engine layers and the
 * gravel roll samples for its ice roll; its skid table is the car's.
 */
export const BIKE_SOUND_SET: VehicleSoundSet = {
  engine: motor01,
  boost: motor01,
  brake,
  roll: { tarmac: rollTarmac, gravel: rollGravel, ice: rollGravel },
  skid: { tarmac: skidTarmac, gravel: rollGravel, ice: skidWet },
  hit: hits,
  scrape,
  suspension,
};

/** Recovered car audio constants (`4026-4030`). */
export const CAR_AUDIO = {
  /** `Ct`: positional rolloff factor. */
  rolloff: 2,
  /** `Yo`: engine gain constant (`updateEngine`). */
  engineGain: 0.65,
  /** `md`: brake gain (`updateBrakes`). */
  brakeGain: 0.15,
  /** `vd`: boost gain, read only by the dead `updateBoost`. */
  boostGain: 0.7,
  /** `wd`: suspension gain (`updateWheels`). */
  suspensionGain: 0.2,
  /** `xd`: tyre roll gain (`updateWheels`). */
  rollGain: 0.3,
  /** `Sd`: skid gain (`updateWheels`). */
  skidGain: 0.3,
} as const;

/** Recovered bike audio constants (`9294-9301`). */
export const BIKE_AUDIO = {
  /** `oc`: positional rolloff factor. */
  rolloff: 0.8,
  /** `dr`: engine gain constant (`updateEngine`). */
  engineGain: 1.2,
  /** `rc`: brake gain (`updateBrakes`). */
  brakeGain: 0.15,
  /** `nc`: boost gain, read only by the dead `updateBoost`. */
  boostGain: 0.7,
  /** `lc`: suspension gain (`updateWheels`). */
  suspensionGain: 0.5,
  /** `hc`: tyre roll gain (`updateWheels`). */
  rollGain: 0.8,
  /** `dc`: skid gain (`updateWheels`). */
  skidGain: 0.3,
} as const;

/** Recovered `Hn` (`conifers.26f84295.js:24889-24891`): the autodrive chimes. */
export const AUDIO_CHIMES = {
  autoOn: { src: url("audio/auto_on.da4fbe10.mp3"), vol: 0.8 },
  autoOff: { src: url("audio/auto_off.dc550416.mp3"), vol: 0.8 },
} as const;
