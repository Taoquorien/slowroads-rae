import { OdometerMode, gameplaySettings } from "../config/ControlSettings";
import { profileSettings } from "../config/ProfileSettings";
import type { RoadPath } from "../road/RoadPath";

/**
 * The distance readout (`Rl`) and the profile accumulators behind it.
 *
 * Evidence (`nodes/3.da2ad8c8.js`):
 * - `updateUI` (1133-1137): TOTAL shows `(qe.totalDist + qe.sr1Distance) / 1e3`
 *   km; ROAD shows `(Ee.vehicleNode.i - Ee.initIndex) / 100 +
 *   Ve.accumulatedDistance`. `Ee.initIndex` is never assigned (it stays 0,
 *   `DevMidlineGenerator.7013ef99.js:2630`) and `Ve.accumulatedDistance` is
 *   only ever written as 0 (`Nd`, 5442; the hash parser, 5501; 5591), so ROAD
 *   is the vehicle's midline index in kilometres.
 * - `onVehicleNodeChanged` (6807-6822): every time the vehicle's road node
 *   advances, the span since the last check (`* 10` m) is added to
 *   `autodriveDist` or `manualDist`, and `totalDist` is their sum.
 * - `onSceneReady` (6835-6849): the journey starts at the share code's
 *   `startNode`.
 * - `onMinutePassed` (6797-6805, a 60 s interval): while moving, the elapsed
 *   time (capped at 61 s) is added to `autodriveTime` or `manualTime`.
 * - `onCheckJourney` (6824-6827): the longest and furthest single drives.
 *
 * The dash screen's odometer reads the same store as the HUD (`eo`, exported
 * from the Dev chunk as `f`; `DevMidlineGenerator.7013ef99.js:7878`).
 */
export class Odometer {
  /** `Rl`: the distance in kilometres. */
  value = 0;
  private lastVehicleIndexCheck = 0;
  private driveStartIndex = 0;
  private driveTimer = 0;
  private lastTimeCheck = Date.now();
  private minuteTimer: number | null = null;

  constructor(
    private road: RoadPath,
    private readonly isAutodrive: () => boolean,
    private readonly getSpeed: () => number,
  ) {}

  /** The world was rebuilt in place: the readout follows the new road. */
  setRoad(road: RoadPath): void {
    this.road = road;
  }

  /** Recovered `onSceneReady`'s journey setup (6835-6849) and the interval. */
  start(): void {
    const startNode = this.road.config.startNode;
    this.driveStartIndex = startNode;
    this.driveTimer = 0;
    this.lastVehicleIndexCheck = startNode;
    this.lastTimeCheck = Date.now();
    if (this.minuteTimer === null) this.minuteTimer = window.setInterval(this.onMinutePassed, 60_000);
    this.update();
  }

  /** Recovered `onVehicleNodeChanged` (6807-6822). */
  onVehicleNodeChanged(): void {
    const span = (this.road.vehicleNode.i - this.lastVehicleIndexCheck) * 10;
    if (this.isAutodrive()) {
      profileSettings.set("autodriveDist", profileSettings.get("autodriveDist") + span);
    } else {
      profileSettings.set("manualDist", profileSettings.get("manualDist") + span);
    }
    profileSettings.set("totalDist", profileSettings.get("manualDist") + profileSettings.get("autodriveDist"));
    this.onCheckJourney();
    this.lastVehicleIndexCheck = this.road.vehicleNode.i;
  }

  /** Recovered `onMinutePassed` (6797-6805). */
  readonly onMinutePassed = (): void => {
    const elapsed = Math.min(61e4, Date.now() - this.lastTimeCheck);
    if (this.getSpeed() > 0) {
      if (this.isAutodrive()) {
        profileSettings.set("autodriveTime", profileSettings.get("autodriveTime") + elapsed);
      } else {
        profileSettings.set("manualTime", profileSettings.get("manualTime") + elapsed);
      }
      profileSettings.set("totalTime", profileSettings.get("autodriveTime") + profileSettings.get("manualTime"));
      this.driveTimer += elapsed;
    }
    this.lastTimeCheck = Date.now();
  };

  /** Recovered `onCheckJourney` (6824-6827) and `onBeforeUnload`. */
  onCheckJourney(): void {
    const distance = (this.lastVehicleIndexCheck - this.driveStartIndex) * 10;
    if (this.driveTimer > profileSettings.get("longestDrive")) {
      profileSettings.set("longestDrive", this.driveTimer);
    }
    if (distance > profileSettings.get("furthestDrive")) {
      profileSettings.set("furthestDrive", distance);
    }
  }

  /** Recovered `updateUI`'s odometer half (1133-1137). */
  update(): void {
    this.value =
      gameplaySettings.get("odomMode") === OdometerMode.Total
        ? (profileSettings.get("totalDist") + profileSettings.get("sr1Distance")) / 1e3
        : this.road.vehicleNode.i / 100;
  }

  dispose(): void {
    if (this.minuteTimer !== null) window.clearInterval(this.minuteTimer);
    this.minuteTimer = null;
    this.onCheckJourney();
  }
}
