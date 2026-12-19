/**
 * Steering smoothers recovered from the original.
 *
 * Evidence (`DevMidlineGenerator.7013ef99.js`):
 * - `Qo` (3880-3935) is the "soft" smoother, selected by the default setting
 *   `softSteer: 1`; `bi` (3936-3975) is the quick one.
 * - `updateKeySteerSmoother` (3487-3495) feeds the key smoother
 *   `baseInterval = tuning.steerInterval` (1.6 s), `sensitivity = steerSpeed²`
 *   (1) and `recenterSensitivity = recenterSpeed²` (1.2² = 1.44).
 * - `updateKeys` (3626-3633) calls it once per frame with the frame time and
 *   the raw key axis `signal.Left - signal.Right`.
 * - `updateMouseSteerSmoother` (3496-3498) and `updateGamepadSteerSmoother`
 *   (3506-3508) give the quick smoother `baseInterval = (smoothing * 2)²`.
 */

/** What the input manager needs from either smoother. */
export interface Smoother {
  /** 1 soft, 0 quick. */
  readonly type: number;
  baseInterval: number;
  sensitivity: number;
  recenterSensitivity: number;
  current: number;
  update(target: number, dt: number): number;
}

/** Recovered `Qo`: the soft key-steer smoother. */
export class SteerSmoother implements Smoother {
  /** `type` — 1 soft, 0 quick. */
  readonly type = 1;
  interval = 1;
  baseInterval: number;
  sensitivity = 1;
  recenterSensitivity = 1;
  current = 0;
  timer = 0;
  origin = 0;
  target = 0;
  hasInput = false;
  /** Unset until the first key press, exactly as in the original. */
  private timeLerp: number | undefined = undefined;

  constructor(baseInterval = 1) {
    this.baseInterval = baseInterval;
  }

  update(target: number, dt: number): number {
    if (target != 0 && (!this.hasInput || target != this.target)) {
      this.hasInput = true;
      this.origin = this.current;
      this.target = target;
      this.interval = Math.min(1, Math.abs(this.current - this.target)) * this.baseInterval;
      if (Math.sign(target) !== Math.sign(this.current)) {
        this.interval *= 1 / Math.abs(target - this.current);
      }
      this.timer = 0;
      this.timeLerp = 0;
    } else if (this.hasInput && target == 0) {
      this.timer = 0;
      this.hasInput = false;
      this.origin = this.current;
      this.target = 0;
      this.interval = Math.abs(this.current - this.target) * this.baseInterval;
      this.timeLerp = 0;
    }
    if (this.hasInput) dt *= this.sensitivity;
    else dt *= this.recenterSensitivity;
    dt *= 0.75;
    // `undefined < 1` is false, so nothing moves before the first key press.
    if (this.timeLerp !== undefined && this.timeLerp < 1) {
      this.timer += dt;
      this.timeLerp = Math.min(1, this.timer / this.interval);
      const squareLerp = Math.sqrt(this.timeLerp);
      const lerp = this.smoothLerp(squareLerp);
      this.current = this.origin * lerp + this.target * (1 - lerp);
    }
    return this.current;
  }

  private smoothLerp(i: number): number {
    i = Math.min(1, i);
    return -1 * (3 - i * 2) * i * i + 1;
  }
}

/**
 * Recovered `bi` (3936-3975): the quick smoother. It is the key smoother when
 * `softSteer` is off and sticky steer is on, and it always smooths the mouse
 * and gamepad axes.
 *
 * `update` moves `current` towards the target by a fraction `a` of the gap
 * per frame: `min(1, dt * 6 / interval) * temper`, where `temper` shrinks as
 * the axis approaches full lock (unless it is crossing zero or returning to
 * centre, where it stays 1).
 */
export class QuickSmoother implements Smoother {
  readonly type = 0;
  interval = 1;
  baseInterval: number;
  sensitivity = 1;
  recenterSensitivity = 1;
  current = 0;
  dir = 1;
  temper = 1;
  a = 0;

  constructor(baseInterval = 1) {
    this.baseInterval = baseInterval;
  }

  update(target: number, dt: number): number {
    this.dir = target < 0 ? -1 : 1;
    this.temper = 1 - Math.abs(this.current);
    if ((this.dir < 0 && this.current > 0) || (this.dir > 0 && this.current < 0)) this.temper = 1;
    if (target == 0) {
      this.interval = this.baseInterval;
      this.temper = 1;
      dt *= this.recenterSensitivity;
    } else {
      dt *= this.sensitivity * 0.4;
      this.interval = this.baseInterval;
    }
    this.a = this.temper == 0 ? 0 : Math.min(1, (dt * 6) / this.interval) * this.temper;
    this.current = this.current * (1 - this.a) + target * this.a;
    return this.current;
  }
}
